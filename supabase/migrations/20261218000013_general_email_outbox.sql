-- General transactional email delivery log with bounded retries and
-- dead-lettering (issue #20). The password-event outbox
-- (20261204000035_password_security_email_outbox.sql) stays as-is: it carries
-- security-sensitive payload constraints this general log does not need.
--
-- Flow: an app server action queues a row (queue_email_delivery) and sends
-- immediately through the provider; the outcome is recorded
-- (record_email_delivery_sent/failed). Failed rows retry with capped
-- exponential backoff via the process-email-outbox cron (lease → send →
-- record), and become dead after max_attempts or a permanent failure.
create table public.email_deliveries (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default clock_timestamp(),
  updated_at timestamptz not null default clock_timestamp(),
  category text not null check (length(category) between 1 and 40),
  template text not null check (template ~ '^[a-z0-9][a-z0-9_-]{0,63}$'),
  recipient text not null check (recipient ~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'),
  payload jsonb not null default '{}'::jsonb check (jsonb_typeof(payload) = 'object'),
  state text not null default 'queued'
    check (state in ('queued', 'sending', 'sent', 'retrying', 'dead')),
  attempts integer not null default 0 check (attempts between 0 and 20),
  max_attempts integer not null default 5 check (max_attempts between 1 and 20),
  next_attempt_at timestamptz not null default clock_timestamp(),
  lease_token uuid,
  leased_at timestamptz,
  sent_at timestamptz,
  provider_message_id text check (provider_message_id is null or length(provider_message_id) <= 200),
  last_error text check (last_error is null or length(last_error) <= 500),
  queued_by uuid references auth.users(id) on delete set null
);
create index email_deliveries_due_idx on public.email_deliveries (next_attempt_at, created_at)
  where state in ('queued', 'retrying', 'sending');
create index email_deliveries_state_idx on public.email_deliveries (state, created_at);
alter table public.email_deliveries enable row level security;
revoke all on public.email_deliveries from public, anon, authenticated, service_role;

-- Queue one transactional message. Callers send immediately after queueing
-- and record the outcome; the cron only retries rows left in 'retrying'.
create or replace function public.queue_email_delivery(
  p_category text,
  p_template text,
  p_recipient text,
  p_payload jsonb default '{}'::jsonb,
  p_max_attempts integer default 5
)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  new_id uuid;
  actor_id uuid := (select auth.uid());
begin
  if auth.role() = 'service_role' then
    actor_id := null;
  elsif auth.role() is distinct from 'authenticated'
     or actor_id is null
     or not exists (
       select 1 from auth.users u join public.profiles pr on pr.id = u.id
       where u.id = actor_id and u.email_confirmed_at is not null
         and pr.account_status = 'active'
     ) then
    raise exception 'Email queueing is not authorized'
      using errcode = '42501';
  end if;

  if p_category is null or length(p_category) not between 1 and 40
     or p_template is null or p_template !~ '^[a-z0-9][a-z0-9_-]{0,63}$'
     or p_recipient is null or p_recipient !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' then
    raise exception 'Invalid email delivery details'
      using errcode = '22023';
  end if;
  if p_max_attempts is null or p_max_attempts not between 1 and 20 then
    raise exception 'Max attempts must be between 1 and 20'
      using errcode = '22023';
  end if;

  insert into public.email_deliveries (category, template, recipient, payload, max_attempts, queued_by)
  values (p_category, p_template, p_recipient, coalesce(p_payload, '{}'::jsonb), p_max_attempts, actor_id)
  returning id into new_id;
  return new_id;
end;
$$;
revoke all on function public.queue_email_delivery(text, text, text, jsonb, integer) from public, anon;
grant execute on function public.queue_email_delivery(text, text, text, jsonb, integer) to authenticated, service_role;

-- Lease due retrying rows for the cron worker. 'queued' rows are owned by the
-- inline send path and are not re-driven here.
create or replace function public.lease_email_deliveries(
  p_batch integer default 10,
  p_lease_seconds integer default 300
)
returns table (
  id uuid, category text, template text, recipient text,
  payload jsonb, attempts integer, max_attempts integer, lease_token uuid
)
language plpgsql security definer set search_path = '' as $$
begin
  if auth.role() is distinct from 'service_role' then
    raise exception 'Email queueing is not authorized'
      using errcode = '42501';
  end if;
  if p_batch is null or p_batch not between 1 and 50
     or p_lease_seconds is null or p_lease_seconds not between 10 and 3600 then
    raise exception 'Invalid lease parameters'
      using errcode = '22023';
  end if;

  return query
  with due as (
    select d.id
    from public.email_deliveries d
    where d.state = 'retrying'
      and d.next_attempt_at <= clock_timestamp()
      and (d.lease_token is null or d.leased_at < clock_timestamp() - make_interval(secs => p_lease_seconds))
    order by d.next_attempt_at, d.created_at
    limit p_batch
    for update skip locked
  )
  update public.email_deliveries d
  set state = 'sending',
      lease_token = gen_random_uuid(),
      leased_at = clock_timestamp(),
      updated_at = clock_timestamp()
  from due
  where d.id = due.id
  returning d.id, d.category, d.template, d.recipient, d.payload, d.attempts, d.max_attempts, d.lease_token;
end;
$$;
revoke all on function public.lease_email_deliveries(integer, integer) from public, anon, authenticated;
grant execute on function public.lease_email_deliveries(integer, integer) to service_role;

create or replace function public.record_email_delivery_sent(
  p_id uuid,
  p_provider_message_id text default null,
  p_token uuid default null
)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  actor_id uuid := (select auth.uid());
  updated_count integer;
begin
  if auth.role() is distinct from 'service_role' and auth.role() is distinct from 'authenticated' then
    raise exception 'Email queueing is not authorized'
      using errcode = '42501';
  end if;

  update public.email_deliveries
  set state = 'sent',
      sent_at = clock_timestamp(),
      updated_at = clock_timestamp(),
      lease_token = null,
      leased_at = null,
      provider_message_id = nullif(left(coalesce(p_provider_message_id, ''), 200), ''),
      last_error = null
  where id = p_id
    and state in ('queued', 'sending', 'retrying')
    and (
      auth.role() = 'service_role'
      or queued_by = actor_id
    )
    and (
      p_token is null and state <> 'sending'
      or p_token is not null and lease_token = p_token
    );
  get diagnostics updated_count = row_count;
  return updated_count = 1;
end;
$$;
revoke all on function public.record_email_delivery_sent(uuid, text, uuid) from public, anon;
grant execute on function public.record_email_delivery_sent(uuid, text, uuid) to authenticated, service_role;

create or replace function public.record_email_delivery_failed(
  p_id uuid,
  p_error text default null,
  p_permanent boolean default false,
  p_token uuid default null
)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  actor_id uuid := (select auth.uid());
  updated_count integer;
begin
  if auth.role() is distinct from 'service_role' and auth.role() is distinct from 'authenticated' then
    raise exception 'Email queueing is not authorized'
      using errcode = '42501';
  end if;

  update public.email_deliveries
  set attempts = attempts + 1,
      state = case
        when coalesce(p_permanent, false) or attempts + 1 >= max_attempts then 'dead'
        else 'retrying'
      end,
      next_attempt_at = clock_timestamp() + least(interval '3600 seconds', make_interval(secs => 30 * power(2, attempts))),
      updated_at = clock_timestamp(),
      lease_token = null,
      leased_at = null,
      last_error = left(coalesce(p_error, 'delivery failed'), 500)
  where id = p_id
    and state in ('queued', 'sending', 'retrying')
    and (
      auth.role() = 'service_role'
      or queued_by = actor_id
    )
    and (
      p_token is null and state <> 'sending'
      or p_token is not null and lease_token = p_token
    );
  get diagnostics updated_count = row_count;
  return updated_count = 1;
end;
$$;
revoke all on function public.record_email_delivery_failed(uuid, text, boolean, uuid) from public, anon;
grant execute on function public.record_email_delivery_failed(uuid, text, boolean, uuid) to authenticated, service_role;

-- Admin delivery log (audit/settings surface).
create or replace function public.list_email_deliveries(
  p_state text default null,
  p_limit integer default 50
)
returns table (
  id uuid, created_at timestamptz, category text, template text, recipient text,
  state text, attempts integer, max_attempts integer, sent_at timestamptz,
  provider_message_id text, last_error text
)
language plpgsql security definer set search_path = '' as $$
begin
  if auth.role() is distinct from 'authenticated'
     or (select auth.uid()) is null
     or not (public.has_permission('audit.read') or public.has_permission('settings.manage')) then
    raise exception 'Delivery log permission is required'
      using errcode = '42501';
  end if;
  if p_limit is null or p_limit not between 1 and 200 then
    raise exception 'Delivery log limit must be between 1 and 200'
      using errcode = '22023';
  end if;
  if p_state is not null and p_state not in ('queued', 'sending', 'sent', 'retrying', 'dead') then
    raise exception 'Invalid delivery state filter'
      using errcode = '22023';
  end if;

  return query
  select d.id, d.created_at, d.category, d.template, d.recipient,
         d.state, d.attempts, d.max_attempts, d.sent_at,
         d.provider_message_id, d.last_error
  from public.email_deliveries d
  where p_state is null or d.state = p_state
  order by d.created_at desc
  limit p_limit;
end;
$$;
revoke all on function public.list_email_deliveries(text, integer) from public, anon, service_role;
grant execute on function public.list_email_deliveries(text, integer) to authenticated;

-- Operational retention: delivery logs are kept 90 days.
create or replace function public.run_email_delivery_retention()
returns integer language plpgsql security definer set search_path = '' as $$
declare
  removed integer;
begin
  if auth.role() is distinct from 'service_role' then
    raise exception 'Email queueing is not authorized'
      using errcode = '42501';
  end if;
  delete from public.email_deliveries
  where created_at < clock_timestamp() - interval '90 days'
    and state in ('sent', 'dead');
  get diagnostics removed = row_count;
  return removed;
end;
$$;
revoke all on function public.run_email_delivery_retention() from public, anon, authenticated;
grant execute on function public.run_email_delivery_retention() to service_role;

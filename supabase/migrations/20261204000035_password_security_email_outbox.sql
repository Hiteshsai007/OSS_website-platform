-- An explicitly enabled, password-event-only outbox. No email address, token,
-- audit payload, IP or other credential is persisted in this table.
-- This does not cover Auth paths that do not emit user_updated_password.
create table public.password_security_email_settings (
  singleton boolean primary key default true check (singleton),
  collection_enabled boolean not null default false
);
insert into public.password_security_email_settings(singleton) values (true);
alter table public.password_security_email_settings enable row level security;
revoke all on public.password_security_email_settings from public, anon, authenticated, service_role;
grant select, update (collection_enabled) on public.password_security_email_settings to service_role;

create table public.password_security_email_outbox (
  id uuid primary key default gen_random_uuid(),
  source_event_id uuid not null unique,
  user_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default clock_timestamp(),
  state text not null default 'pending' check (state in ('pending', 'leased', 'accepted', 'failed')),
  attempts integer not null default 0 check (attempts >= 0),
  next_attempt_at timestamptz not null default clock_timestamp(),
  lease_token uuid,
  lease_until timestamptz,
  accepted_at timestamptz,
  first_attempt_at timestamptz,
  payload_fingerprint text check (payload_fingerprint is null or payload_fingerprint ~ '^[0-9a-f]{64}$'),
  send_generation integer not null default 0 check (send_generation >= 0),
  failure_code text check (failure_code is null or failure_code in ('unavailable_recipient', 'provider_failure', 'retry_window_expired', 'payload_changed'))
);
create index password_security_email_due_idx on public.password_security_email_outbox (next_attempt_at, created_at) where state in ('pending', 'leased');
create index password_security_email_user_idx on public.password_security_email_outbox (user_id);
alter table public.password_security_email_outbox enable row level security;
revoke all on public.password_security_email_outbox from public, anon, authenticated, service_role;

-- The pre-existing in-app Auth trigger also needs to synchronize with
-- anonymization. Otherwise an in-flight Auth action could recreate a private
-- notice after the deletion workflow has erased the user's notifications.
create or replace function public.notify_auth_password_update()
returns trigger language plpgsql security definer set search_path = '' as $$
declare recipient uuid;
begin
  if new.payload ->> 'action' is distinct from 'user_updated_password'
    or coalesce(new.payload ->> 'actor_id', '') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then return new; end if;
  recipient := (new.payload ->> 'actor_id')::uuid;
  perform 1 from public.profiles p where p.id = recipient and p.account_status <> 'deleted' for share;
  if not found then return new; end if;
  insert into public.notifications (user_id, category, title, body, href, priority)
  values (recipient, 'security', 'Account password changed',
    'Your account password was changed. If you did not authorize this, reset your password and contact the club team.',
    '/dashboard/settings', 'critical');
  return new;
end;
$$;
revoke all on function public.notify_auth_password_update() from public, anon, authenticated;

create function public.queue_password_security_email() returns trigger
language plpgsql security definer set search_path = '' as $$
declare recipient uuid;
begin
  if new.payload ->> 'action' is distinct from 'user_updated_password'
    or coalesce(new.payload ->> 'actor_id', '') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then return new; end if;
  perform 1 from public.password_security_email_settings s where s.singleton and s.collection_enabled for share;
  if not found then return new; end if;
  recipient := (new.payload ->> 'actor_id')::uuid;
  perform 1 from public.profiles p where p.id = recipient and p.account_status <> 'deleted' for share;
  if not found then return new; end if;
  insert into public.password_security_email_outbox(source_event_id, user_id)
    values (new.id, recipient) on conflict (source_event_id) do nothing;
  return new;
end;
$$;
revoke all on function public.queue_password_security_email() from public, anon, authenticated;
create trigger queue_password_security_email after insert on auth.audit_log_entries
for each row execute function public.queue_password_security_email();

create function public.purge_password_security_emails() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.password_security_email_outbox where user_id = new.id;
  return new;
end;
$$;
revoke all on function public.purge_password_security_emails() from public, anon, authenticated;
-- Pausing collection retains all jobs and revokes leases. An HTTP request
-- already in flight cannot be recalled; retries use the same idempotency key.
create function public.pause_password_security_email_leases() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if not new.collection_enabled then
    update public.password_security_email_outbox set state = 'pending', lease_token = null, lease_until = null,
      next_attempt_at = clock_timestamp() where state = 'leased';
  end if;
  return new;
end;
$$;
revoke all on function public.pause_password_security_email_leases() from public, anon, authenticated;
create trigger pause_password_security_email_leases after update of collection_enabled on public.password_security_email_settings
for each row execute function public.pause_password_security_email_leases();
create trigger purge_password_security_emails_on_deletion after update of account_status on public.profiles
for each row when (new.account_status = 'deleted' and old.account_status is distinct from new.account_status)
execute function public.purge_password_security_emails();

-- Lease a bounded batch; a crashed worker leaves rows retryable after expiry.
-- The worker must prepare the recipient again immediately before sending.
create function public.claim_password_security_emails()
returns table (job_id uuid, token uuid)
language plpgsql security definer set search_path = '' as $$
begin
  if auth.role() is distinct from 'service_role' then raise exception 'Service role required' using errcode = '42501'; end if;
  perform 1 from public.password_security_email_settings s where s.singleton and s.collection_enabled for share;
  if not found then raise exception 'Password email collection is disabled' using errcode = '55000'; end if;
  -- Crashed workers cannot consume retry attempts forever.
  update public.password_security_email_outbox o set state = 'failed', failure_code = 'provider_failure', lease_token = null, lease_until = null
  where o.id in (select q.id from public.password_security_email_outbox q
    where q.attempts >= 10 and (q.state = 'pending' or (q.state = 'leased' and q.lease_until <= clock_timestamp()))
    order by q.created_at for update skip locked limit 100);
  delete from public.password_security_email_outbox o where o.id in (
    select q.id from public.password_security_email_outbox q
    where q.state = 'accepted' and q.accepted_at < clock_timestamp() - interval '90 days'
    order by q.accepted_at limit 500
  );
  return query
    with candidates as (
      select o.id from public.password_security_email_outbox o
      where o.attempts < 10 and ((o.state = 'pending' and o.next_attempt_at <= clock_timestamp())
         or (o.state = 'leased' and o.lease_until <= clock_timestamp()))
      order by o.created_at, o.id for update skip locked limit 10
    ), leased as (
      update public.password_security_email_outbox o
      set state = 'leased', lease_token = gen_random_uuid(), lease_until = clock_timestamp() + interval '2 minutes', attempts = o.attempts + 1
      from candidates c where o.id = c.id returning o.id, o.lease_token
    ) select l.id, l.lease_token from leased l;
end;
$$;

create function public.prepare_security_email_recipient(target_job uuid, target_token uuid)
returns table (recipient_email text)
language plpgsql security definer set search_path = '' as $$
begin
  if auth.role() is distinct from 'service_role' then raise exception 'Service role required' using errcode = '42501'; end if;
  return query select u.email::text
    from public.password_security_email_outbox o
    join public.password_security_email_settings s on s.singleton and s.collection_enabled
    join auth.users u on u.id = o.user_id
    join public.profiles p on p.id = o.user_id
    where o.id = target_job and o.state = 'leased' and o.lease_token = target_token
      and o.lease_until > clock_timestamp() and p.account_status <> 'deleted'
      and u.email_confirmed_at is not null and nullif(btrim(u.email), '') is not null;
end;
$$;

-- Mark the beginning of a provider attempt before making the HTTP request.
-- A keyed fingerprint binds retries to the identical payload without storing
-- the address. Stop before Resend's documented 24-hour idempotency expiry.
create function public.begin_password_security_email_attempt(target_job uuid, target_token uuid, fingerprint text)
returns table (result text, generation integer)
language plpgsql security definer set search_path = '' as $$
declare item public.password_security_email_outbox%rowtype;
begin
  if auth.role() is distinct from 'service_role' then raise exception 'Service role required' using errcode = '42501'; end if;
  if fingerprint is null or fingerprint !~ '^[0-9a-f]{64}$' then raise exception 'Invalid fingerprint' using errcode = '22023'; end if;
  perform 1 from public.password_security_email_settings s where s.singleton and s.collection_enabled for share;
  if not found then return query select 'stale'::text, null::integer; return; end if;
  select * into item from public.password_security_email_outbox o
  where o.id = target_job and o.state = 'leased' and o.lease_token = target_token and o.lease_until > clock_timestamp() for update;
  if not found then return query select 'stale'::text, null::integer; return; end if;
  if item.first_attempt_at is not null and item.first_attempt_at <= clock_timestamp() - interval '23 hours' then
    update public.password_security_email_outbox set state = 'failed', failure_code = 'retry_window_expired', lease_token = null, lease_until = null where id = item.id;
    return query select 'needs_review'::text, item.send_generation; return;
  end if;
  if item.payload_fingerprint is not null and item.payload_fingerprint <> fingerprint then
    update public.password_security_email_outbox set state = 'failed', failure_code = 'payload_changed', lease_token = null, lease_until = null where id = item.id;
    return query select 'needs_review'::text, item.send_generation; return;
  end if;
  update public.password_security_email_outbox set first_attempt_at = coalesce(first_attempt_at, clock_timestamp()), payload_fingerprint = coalesce(payload_fingerprint, fingerprint) where id = item.id;
  return query select 'ready'::text, item.send_generation;
end;
$$;
revoke all on function public.begin_password_security_email_attempt(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.begin_password_security_email_attempt(uuid, uuid, text) to service_role;

-- Requeuing a terminal failure can duplicate a previously accepted email.
-- This service-only operation requires an explicit acknowledgement and leaves
-- an audit trail. It cannot retry leased, pending, or accepted jobs.
create function public.retry_failed_password_security_email(target_job uuid, acknowledge_possible_duplicate boolean)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  if auth.role() is distinct from 'service_role' then raise exception 'Service role required' using errcode = '42501'; end if;
  if acknowledge_possible_duplicate is distinct from true then raise exception 'Duplicate delivery risk must be acknowledged' using errcode = '22023'; end if;
  update public.password_security_email_outbox set state = 'pending', attempts = 0, next_attempt_at = clock_timestamp(),
    lease_token = null, lease_until = null, failure_code = null, first_attempt_at = null, payload_fingerprint = null,
    send_generation = send_generation + 1
  where id = target_job and state = 'failed';
  if not found then return false; end if;
  insert into public.audit_logs(action, target_type, target_id, metadata)
  values ('password_security_email.retry_requested', 'password_security_email_job', target_job::text, '{"duplicate_risk_acknowledged":true}'::jsonb);
  return true;
end;
$$;
revoke all on function public.retry_failed_password_security_email(uuid, boolean) from public, anon, authenticated;
grant execute on function public.retry_failed_password_security_email(uuid, boolean) to service_role;

-- Provider acceptance is not delivery. Failures have exponential bounded retry,
-- then remain visible as failed for operator action rather than disappearing.
create function public.finish_password_security_email(target_job uuid, target_token uuid, accepted boolean, failure text default null)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  if auth.role() is distinct from 'service_role' then raise exception 'Service role required' using errcode = '42501'; end if;
  if accepted is null or (not accepted and (failure is null or failure not in ('unavailable_recipient', 'provider_failure'))) then
    raise exception 'Invalid outcome' using errcode = '22023';
  end if;
  update public.password_security_email_outbox o set
    state = case when accepted then 'accepted' when o.attempts >= 10 then 'failed' else 'pending' end,
    accepted_at = case when accepted then clock_timestamp() else null end,
    failure_code = case when accepted then null else failure end,
    next_attempt_at = case when accepted then o.next_attempt_at else clock_timestamp() + make_interval(secs => least(21600, 60 * power(2, least(o.attempts - 1, 9))::integer)) end,
    lease_token = null, lease_until = null
  where o.id = target_job and o.state = 'leased' and o.lease_token = target_token and o.lease_until > clock_timestamp()
    and (not accepted or o.first_attempt_at is not null);
  return found;
end;
$$;
revoke all on function public.claim_password_security_emails() from public, anon, authenticated;
revoke all on function public.prepare_security_email_recipient(uuid, uuid) from public, anon, authenticated;
revoke all on function public.finish_password_security_email(uuid, uuid, boolean, text) from public, anon, authenticated;
grant execute on function public.claim_password_security_emails() to service_role;
grant execute on function public.prepare_security_email_recipient(uuid, uuid) to service_role;
grant execute on function public.finish_password_security_email(uuid, uuid, boolean, text) to service_role;

-- Aggregate-only health for the worker; no addresses, user IDs or event data.
create function public.password_security_email_health()
returns table (failed_count bigint, overdue_count bigint)
language plpgsql security definer set search_path = '' as $$
begin
  if auth.role() is distinct from 'service_role' then raise exception 'Service role required' using errcode = '42501'; end if;
  return query select count(*) filter (where o.state = 'failed'),
    count(*) filter (where o.state in ('pending', 'leased') and o.created_at < clock_timestamp() - interval '15 minutes')
    from public.password_security_email_outbox o;
end;
$$;
revoke all on function public.password_security_email_health() from public, anon, authenticated;
grant execute on function public.password_security_email_health() to service_role;

alter table public.github_webhook_events
  add column source text not null default 'webhook'
    check (source in ('webhook', 'reconciliation'));

create table public.github_sync_state (
  sync_name text primary key check (sync_name = 'github_reconcile'),
  last_started_at timestamptz,
  last_success_at timestamptz,
  last_error_at timestamptz,
  last_error_code text check (last_error_code is null or last_error_code ~ '^[A-Za-z0-9_-]{1,64}$'),
  last_duration_ms integer check (last_duration_ms is null or last_duration_ms >= 0),
  repository_count integer not null default 0 check (repository_count >= 0),
  work_item_count integer not null default 0 check (work_item_count >= 0),
  rate_limit_remaining integer check (rate_limit_remaining is null or rate_limit_remaining >= 0),
  rate_limit_reset_at timestamptz,
  updated_at timestamptz not null default now()
);

insert into public.github_sync_state (sync_name)
values ('github_reconcile')
on conflict (sync_name) do nothing;

create table public.github_webhook_failures (
  delivery_id text primary key check (length(delivery_id) between 1 and 128),
  event_name text not null check (event_name ~ '^[a-z_]{1,64}$'),
  failure_code text not null check (failure_code ~ '^[A-Za-z0-9_-]{1,64}$'),
  attempt_count integer not null default 1 check (attempt_count > 0),
  first_failed_at timestamptz not null default now(),
  last_failed_at timestamptz not null default now()
);

create index github_webhook_failures_last_failed_idx
  on public.github_webhook_failures (last_failed_at desc);

alter table public.github_sync_state enable row level security;
alter table public.github_webhook_failures enable row level security;

revoke all on public.github_sync_state, public.github_webhook_failures from anon, authenticated;
grant select, insert, update on public.github_sync_state to service_role;
grant select on public.github_webhook_failures to service_role;

create or replace function public.record_github_webhook_failure(
  p_delivery_id text,
  p_event_name text,
  p_failure_code text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.role() is distinct from 'service_role' then
    raise exception 'service role required' using errcode = '42501';
  end if;
  if p_delivery_id is null or length(p_delivery_id) not between 1 and 128
    or p_event_name is null or p_event_name !~ '^[a-z_]{1,64}$'
    or p_failure_code is null or p_failure_code !~ '^[A-Za-z0-9_-]{1,64}$' then
    raise exception 'invalid webhook failure metadata' using errcode = '22023';
  end if;

  insert into public.github_webhook_failures (
    delivery_id, event_name, failure_code
  ) values (
    p_delivery_id, p_event_name, p_failure_code
  )
  on conflict (delivery_id) do update set
    event_name = excluded.event_name,
    failure_code = excluded.failure_code,
    attempt_count = public.github_webhook_failures.attempt_count + 1,
    last_failed_at = now();
end;
$$;

create or replace function public.clear_github_webhook_failure(p_delivery_id text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.role() is distinct from 'service_role' then
    raise exception 'service role required' using errcode = '42501';
  end if;
  if p_delivery_id is null or length(p_delivery_id) not between 1 and 128 then
    raise exception 'invalid delivery id' using errcode = '22023';
  end if;

  delete from public.github_webhook_failures
  where delivery_id = p_delivery_id;
end;
$$;

create or replace function public.process_github_repository_reconciliation(
  p_delivery_id text,
  p_repository jsonb
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  processed boolean;
begin
  if auth.role() is distinct from 'service_role' then
    raise exception 'service role required' using errcode = '42501';
  end if;

  processed := public.process_github_webhook_delivery(
    p_delivery_id,
    'repository',
    'edited',
    p_repository
  );

  if processed then
    update public.github_webhook_events
    set source = 'reconciliation'
    where delivery_id = p_delivery_id;
  end if;

  return processed;
end;
$$;

create or replace function public.process_github_activity_reconciliation(
  p_delivery_id text,
  p_event_name text,
  p_repository jsonb,
  p_issue jsonb,
  p_pull_request jsonb,
  p_review jsonb
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  processed boolean;
begin
  if auth.role() is distinct from 'service_role' then
    raise exception 'service role required' using errcode = '42501';
  end if;

  processed := public.process_github_activity_delivery(
    p_delivery_id,
    p_event_name,
    'reconcile',
    p_repository,
    p_issue,
    p_pull_request,
    p_review
  );

  if processed then
    update public.github_webhook_events
    set source = 'reconciliation'
    where delivery_id = p_delivery_id;
  end if;

  return processed;
end;
$$;

revoke all on function public.record_github_webhook_failure(text, text, text)
  from public, anon, authenticated;
revoke all on function public.clear_github_webhook_failure(text)
  from public, anon, authenticated;
revoke all on function public.process_github_repository_reconciliation(text, jsonb)
  from public, anon, authenticated;
revoke all on function public.process_github_activity_reconciliation(text, text, jsonb, jsonb, jsonb, jsonb)
  from public, anon, authenticated;

grant execute on function public.record_github_webhook_failure(text, text, text) to service_role;
grant execute on function public.clear_github_webhook_failure(text) to service_role;
grant execute on function public.process_github_repository_reconciliation(text, jsonb) to service_role;
grant execute on function public.process_github_activity_reconciliation(text, text, jsonb, jsonb, jsonb, jsonb)
  to service_role;

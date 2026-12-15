-- Platform-wide background job queue, execution history, and health (Issue #34)
-- ---------------------------------------------------------------------------
-- PRD §23 "durable queue patterns" and §30.2: every scheduled workload gets
-- idempotent unit-of-work jobs with attempt history, bounded retries with
-- exponential backoff, dead-letter handling, crash-safe lock reclaim, and
-- permission-gated health visibility.
--
-- Also ships the two remaining platform job types on top of the queue:
--   * event reminders  — in-app reminders to registrants 24h before an event
--   * scheduled content — flips due scheduled announcements to published
-- Email-delivery queue unification stays with issue #20 (its outboxes adopt
-- this queue), analytics aggregation with issue #33.

-- =====================================================================
-- 1. Permissions
-- =====================================================================
insert into public.permissions (key, description) values
  ('jobs.view', 'View background job health and history'),
  ('jobs.manage', 'Retry and manage background jobs')
on conflict (key) do nothing;

insert into public.role_permissions (role_id, permission_id)
select r.id, p.id
from public.roles r
join public.permissions p on p.key in ('jobs.view', 'jobs.manage')
where r.key = 'president'
on conflict do nothing;

insert into public.role_permissions (role_id, permission_id)
select r.id, p.id
from public.roles r
join public.permissions p on p.key in ('jobs.view', 'jobs.manage')
where r.key = 'vice_president'
on conflict do nothing;

insert into public.role_permissions (role_id, permission_id)
select r.id, p.id
from public.roles r
join public.permissions p on p.key = 'jobs.view'
where r.key = 'secretary'
on conflict do nothing;

-- =====================================================================
-- 2. Queue tables
-- =====================================================================
create table public.background_jobs (
  id uuid primary key default gen_random_uuid(),
  job_type text not null
    check (job_type = lower(job_type) and job_type ~ '^[a-z0-9]+([._-][a-z0-9]+)*$' and char_length(job_type) between 2 and 60),
  dedupe_key text check (dedupe_key is null or char_length(dedupe_key) between 1 and 200),
  payload jsonb not null default '{}'::jsonb,
  status text not null default 'pending'
    check (status in ('pending', 'running', 'succeeded', 'failed', 'dead')),
  attempts integer not null default 0 check (attempts >= 0),
  max_attempts integer not null default 5 check (max_attempts between 1 and 20),
  run_after timestamptz not null default now(),
  locked_at timestamptz,
  last_error text,
  result jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  finished_at timestamptz
);

-- At most one active job per (job_type, dedupe_key): idempotent enqueue.
create unique index background_jobs_active_dedupe_idx
  on public.background_jobs (job_type, dedupe_key)
  where dedupe_key is not null and status in ('pending', 'running', 'failed');

create index background_jobs_claim_idx
  on public.background_jobs (job_type, run_after)
  where status in ('pending', 'failed');

create index background_jobs_stale_idx
  on public.background_jobs (locked_at)
  where status = 'running';

create table public.background_job_attempts (
  id bigint generated always as identity primary key,
  job_id uuid not null references public.background_jobs(id) on delete cascade,
  attempt_number integer not null check (attempt_number >= 1),
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  outcome text check (outcome in ('succeeded', 'failed')),
  error text
);

create index background_job_attempts_job_idx
  on public.background_job_attempts (job_id, attempt_number);

alter table public.background_jobs enable row level security;
alter table public.background_job_attempts enable row level security;
revoke all on public.background_jobs, public.background_job_attempts from anon, authenticated;

-- =====================================================================
-- 3. Event reminder dispatch ledger (idempotency per event/user/kind)
-- =====================================================================
create table public.event_reminder_dispatches (
  id bigint generated always as identity primary key,
  event_id uuid not null references public.events(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  kind text not null default 'day_before'
    check (kind in ('day_before')),
  dispatched_at timestamptz not null default now(),
  notified_at timestamptz,
  unique (event_id, user_id, kind)
);

alter table public.event_reminder_dispatches enable row level security;
revoke all on public.event_reminder_dispatches from anon, authenticated;

-- =====================================================================
-- 4. Queue RPCs
-- =====================================================================
create or replace function public.has_active_jobs_permission(required_permission text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.has_permission(required_permission)
    and exists (
      select 1
      from public.profiles p
      where p.id = (select auth.uid())
        and p.account_status not in ('suspended', 'deleted')
    );
$$;

revoke all on function public.has_active_jobs_permission(text) from public;
grant execute on function public.has_active_jobs_permission(text) to authenticated;

-- Idempotent enqueue: one active job per (job_type, dedupe_key).
create or replace function public.enqueue_background_job(
  p_job_type text,
  p_dedupe_key text default null,
  p_payload jsonb default '{}'::jsonb,
  p_run_after timestamptz default now(),
  p_max_attempts integer default 5
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  existing_id uuid;
  new_id uuid;
begin
  if p_job_type is null or p_job_type !~ '^[a-z0-9]+([._-][a-z0-9]+)*$' or char_length(p_job_type) not between 2 and 60 then
    raise exception 'Provide a valid job type' using errcode = '22023';
  end if;
  if coalesce(p_max_attempts, 5) not between 1 and 20 then
    raise exception 'Choose between 1 and 20 maximum attempts' using errcode = '22023';
  end if;

  if p_dedupe_key is not null then
    select j.id into existing_id
    from public.background_jobs j
    where j.job_type = p_job_type
      and j.dedupe_key = p_dedupe_key
      and j.status in ('pending', 'running', 'failed')
    limit 1;
    if existing_id is not null then
      return existing_id;
    end if;
  end if;

  insert into public.background_jobs (job_type, dedupe_key, payload, run_after, max_attempts)
  values (p_job_type, p_dedupe_key, coalesce(p_payload, '{}'::jsonb), coalesce(p_run_after, now()), coalesce(p_max_attempts, 5))
  returning id into new_id;
  return new_id;
exception
  when unique_violation then
    -- Concurrent enqueue of the same dedupe key: return the winner.
    select j.id into existing_id
    from public.background_jobs j
    where j.job_type = p_job_type
      and j.dedupe_key = p_dedupe_key
      and j.status in ('pending', 'running', 'failed')
    limit 1;
    return coalesce(existing_id, new_id);
end;
$$;

revoke all on function public.enqueue_background_job(text, text, jsonb, timestamptz, integer) from public;
grant execute on function public.enqueue_background_job(text, text, jsonb, timestamptz, integer) to service_role;

-- Atomic claim with stale-lock reclaim and attempt recording.
create or replace function public.claim_background_job(
  p_job_type text,
  p_lock_seconds integer default 300
)
returns setof public.background_jobs
language plpgsql
security definer
set search_path = ''
as $$
declare
  lock_ttl interval := make_interval(secs => greatest(30, coalesce(p_lock_seconds, 300)));
begin
  -- Crash recovery: a running job whose lock expired is requeued as a failed
  -- attempt instead of being lost.
  update public.background_jobs
  set status = 'failed',
      run_after = now(),
      locked_at = null,
      last_error = 'Lock expired before completion',
      updated_at = now()
  where job_type = p_job_type
    and status = 'running'
    and locked_at is not null
    and locked_at < now() - lock_ttl;

  return query
  with claimed as (
    update public.background_jobs j
    set status = 'running',
        locked_at = now(),
        attempts = j.attempts + 1,
        updated_at = now()
    where j.id = (
      select b.id
      from public.background_jobs b
      where b.job_type = p_job_type
        and b.status in ('pending', 'failed')
        and b.run_after <= now()
      order by b.run_after asc, b.created_at asc
      limit 1
      for update skip locked
    )
    returning j.*
  ), recorded as (
    insert into public.background_job_attempts (job_id, attempt_number)
    select c.id, c.attempts
    from claimed c
  )
  select * from claimed;
end;
$$;

revoke all on function public.claim_background_job(text, integer) from public;
grant execute on function public.claim_background_job(text, integer) to service_role;

create or replace function public.complete_background_job(
  p_job_id uuid,
  p_result jsonb default '{}'::jsonb
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  affected integer;
begin
  update public.background_jobs
  set status = 'succeeded',
      locked_at = null,
      result = coalesce(p_result, '{}'::jsonb),
      last_error = null,
      finished_at = now(),
      updated_at = now()
  where id = p_job_id
    and status = 'running';
  get diagnostics affected = row_count;

  update public.background_job_attempts
  set finished_at = now(),
      outcome = 'succeeded'
  where job_id = p_job_id
    and finished_at is null;

  return affected > 0;
end;
$$;

revoke all on function public.complete_background_job(uuid, jsonb) from public;
grant execute on function public.complete_background_job(uuid, jsonb) to service_role;

-- Bounded retries with exponential backoff; exhaustion dead-letters the job.
create or replace function public.fail_background_job(
  p_job_id uuid,
  p_error text,
  p_retry_delay_seconds integer default 60
)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  job_row public.background_jobs%rowtype;
  next_status text;
  backoff_seconds integer;
  error_text text := left(btrim(coalesce(p_error, 'Job failed')), 2000);
begin
  select * into job_row
  from public.background_jobs
  where id = p_job_id
  for update;
  if not found then
    raise exception 'Background job not found' using errcode = '22023';
  end if;
  if job_row.status not in ('running', 'pending', 'failed') then
    return job_row.status;
  end if;

  if job_row.attempts >= job_row.max_attempts then
    next_status := 'dead';
  else
    next_status := 'failed';
    backoff_seconds := least(
      3600,
      greatest(1, coalesce(p_retry_delay_seconds, 60)) * power(2, greatest(0, job_row.attempts - 1))
    );
  end if;

  update public.background_jobs
  set status = next_status,
      locked_at = null,
      last_error = error_text,
      run_after = case when next_status = 'dead' then run_after else now() + make_interval(secs => backoff_seconds) end,
      finished_at = case when next_status = 'dead' then now() else null end,
      updated_at = now()
  where id = p_job_id;

  update public.background_job_attempts
  set finished_at = now(),
      outcome = 'failed',
      error = error_text
  where job_id = p_job_id
    and finished_at is null;

  return next_status;
end;
$$;

revoke all on function public.fail_background_job(uuid, text, integer) from public;
grant execute on function public.fail_background_job(uuid, text, integer) to service_role;

-- =====================================================================
-- 5. Permission-gated admin visibility
-- =====================================================================
create or replace function public.get_background_jobs_health()
returns table (
  job_type text,
  pending_count bigint,
  running_count bigint,
  succeeded_count bigint,
  failed_count bigint,
  dead_count bigint,
  last_succeeded_at timestamptz,
  last_failed_at timestamptz,
  oldest_pending_run_after timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.has_active_jobs_permission('jobs.view') then
    raise exception 'Job health permission is required'
      using errcode = '42501';
  end if;

  return query
  select
    j.job_type,
    count(*) filter (where j.status = 'pending') as pending_count,
    count(*) filter (where j.status = 'running') as running_count,
    count(*) filter (where j.status = 'succeeded') as succeeded_count,
    count(*) filter (where j.status = 'failed') as failed_count,
    count(*) filter (where j.status = 'dead') as dead_count,
    max(j.finished_at) filter (where j.status = 'succeeded') as last_succeeded_at,
    max(j.updated_at) filter (where j.status in ('failed', 'dead')) as last_failed_at,
    min(j.run_after) filter (where j.status = 'pending') as oldest_pending_run_after
  from public.background_jobs j
  group by j.job_type
  order by j.job_type;
end;
$$;

revoke all on function public.get_background_jobs_health() from public;
grant execute on function public.get_background_jobs_health() to authenticated;

create or replace function public.list_background_jobs(
  p_job_type text default null,
  p_status text default null,
  p_limit integer default 50
)
returns table (
  id uuid,
  job_type text,
  dedupe_key text,
  status text,
  attempts integer,
  max_attempts integer,
  run_after timestamptz,
  locked_at timestamptz,
  last_error text,
  created_at timestamptz,
  updated_at timestamptz,
  finished_at timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  safe_limit integer := least(200, greatest(1, coalesce(p_limit, 50)));
begin
  if not public.has_active_jobs_permission('jobs.view') then
    raise exception 'Job health permission is required'
      using errcode = '42501';
  end if;
  if p_status is not null and p_status not in ('pending', 'running', 'succeeded', 'failed', 'dead') then
    raise exception 'Invalid job status filter' using errcode = '22023';
  end if;

  return query
  select
    j.id,
    j.job_type,
    j.dedupe_key,
    j.status,
    j.attempts,
    j.max_attempts,
    j.run_after,
    j.locked_at,
    j.last_error,
    j.created_at,
    j.updated_at,
    j.finished_at
  from public.background_jobs j
  where (p_job_type is null or j.job_type = p_job_type)
    and (p_status is null or j.status = p_status)
  order by j.updated_at desc, j.created_at desc
  limit safe_limit;
end;
$$;

revoke all on function public.list_background_jobs(text, text, integer) from public;
grant execute on function public.list_background_jobs(text, text, integer) to authenticated;

-- Manual retry of failed/dead jobs; bounded retry applies afresh.
create or replace function public.retry_background_job(p_job_id uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  affected integer;
begin
  if not public.has_active_jobs_permission('jobs.manage') then
    raise exception 'Job management permission is required'
      using errcode = '42501';
  end if;

  update public.background_jobs
  set status = 'pending',
      attempts = 0,
      run_after = now(),
      locked_at = null,
      last_error = null,
      finished_at = null,
      updated_at = now()
  where id = p_job_id
    and status in ('failed', 'dead');
  get diagnostics affected = row_count;
  return affected > 0;
end;
$$;

revoke all on function public.retry_background_job(uuid) from public;
grant execute on function public.retry_background_job(uuid) to authenticated;

-- =====================================================================
-- 6. Job type: scheduled content publishing
-- =====================================================================
create or replace function public.publish_due_scheduled_content()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  published_count integer;
begin
  update public.announcements
  set status = 'published',
      published_at = coalesce(published_at, scheduled_at, now()),
      updated_at = now()
  where status = 'scheduled'
    and scheduled_at is not null
    and scheduled_at <= now();
  get diagnostics published_count = row_count;
  return published_count;
end;
$$;

revoke all on function public.publish_due_scheduled_content() from public;
grant execute on function public.publish_due_scheduled_content() to service_role;

-- =====================================================================
-- 7. Job type: event reminders (24h before start, once per registrant)
-- =====================================================================
create or replace function public.process_event_reminders()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  reminder record;
  dispatched integer := 0;
  total_dispatched integer := 0;
begin
  for reminder in
    select e.id as event_id, e.title as event_title, e.slug as event_slug, e.starts_at
    from public.events e
    where e.status = 'published'
      and e.starts_at > now()
      and e.starts_at <= now() + interval '24 hours'
  loop
    insert into public.event_reminder_dispatches (event_id, user_id, kind)
    select reminder.event_id, r.user_id, 'day_before'
    from public.event_registrations r
    where r.event_id = reminder.event_id
      and r.status in ('registered', 'approved')
    on conflict (event_id, user_id, kind) do nothing;

    -- Notify exactly the not-yet-notified dispatch rows (idempotent per
    -- user/event), honoring each user's in-app preference for the events
    -- category; then mark every dispatch row processed so opted-out users
    -- are not retried forever and re-runs stay no-ops.
    insert into public.notifications (user_id, category, title, body, href, priority)
    select
      d.user_id,
      'events',
      'Upcoming event: ' || left(reminder.event_title, 120),
      'Your event starts in less than 24 hours.',
      '/events/' || reminder.event_slug,
      'important'
    from public.event_reminder_dispatches d
    where d.event_id = reminder.event_id
      and d.kind = 'day_before'
      and d.notified_at is null
      and coalesce(
        (
          select preference.in_app_enabled
          from public.notification_preferences preference
          where preference.user_id = d.user_id
            and preference.category = 'events'
        ),
        true
      );
    get diagnostics dispatched = row_count;
    total_dispatched := total_dispatched + dispatched;

    update public.event_reminder_dispatches d
    set notified_at = now()
    where d.event_id = reminder.event_id
      and d.kind = 'day_before'
      and d.notified_at is null;
  end loop;

  return total_dispatched;
end;
$$;

revoke all on function public.process_event_reminders() from public;
grant execute on function public.process_event_reminders() to service_role;

-- Issue #33: permissioned platform analytics and scheduled reports
-- (PRD §29.1–29.3). Aggregates only — no underlying private records leave
-- these functions; sensitive exports are audited.

-- =====================================================================
-- 1. Aggregate summary (analytics.view) with historical comparison
-- =====================================================================
create or replace function public.get_analytics_summary(
  p_start date default null,
  p_end date default null
)
returns table (
  category text,
  metric text,
  value bigint,
  previous_value bigint
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  window_end date := coalesce(p_end, current_date);
  window_start date := coalesce(p_start, window_end - interval '29 days');
  window_days integer := (window_end - window_start) + 1;
  previous_start date := window_start - window_days;
  previous_end date := window_start - 1;
begin
  if window_start > window_end then
    raise exception 'The start date must not be after the end date'
      using errcode = '22023';
  end if;
  -- Service callers (scheduled reports) have no session identity; every
  -- direct call comes from an authenticated session and is gated.
  if (select auth.uid()) is not null
     and not public.has_active_jobs_permission('analytics.view') then
    raise exception 'Analytics permission is required'
      using errcode = '42501';
  end if;

  return query
  with current_window as (
    select * from (values
      ('users', 'registered_users',
        (select count(*) from public.profiles)),
      ('users', 'new_users',
        (select count(*) from public.profiles p
         where p.created_at::date between window_start and window_end)),
      ('users', 'active_members',
        (select count(*) from public.memberships m
         where m.status = 'active')),
      ('memberships', 'memberships_started',
        (select count(*) from public.memberships m
         where m.started_at::date between window_start and window_end)),
      ('memberships', 'memberships_expired',
        (select count(*) from public.memberships m
         where m.status in ('expired', 'alumni'))),
      ('contributions', 'contribution_requests',
        (select count(*) from public.contribution_requests c
         where c.created_at::date between window_start and window_end)),
      ('contributions', 'contributions_approved',
        (select count(*) from public.contribution_requests c
         where c.status = 'approved'
           and c.created_at::date between window_start and window_end)),
      ('projects', 'projects_open',
        (select count(*) from public.projects pr
         where pr.status in ('planning', 'active', 'on_hold'))),
      ('projects', 'projects_created',
        (select count(*) from public.projects pr
         where pr.created_at::date between window_start and window_end)),
      ('events', 'events_hosted',
        (select count(*) from public.events e
         where e.status = 'published'
           and e.starts_at::date between window_start and window_end)),
      ('events', 'event_registrations',
        (select count(*) from public.event_registrations r
         where r.registered_at::date between window_start and window_end)),
      ('recruitment', 'applications_received',
        (select count(*) from public.recruitment_applications a
         where a.created_at::date between window_start and window_end)),
      ('recruitment', 'applications_approved',
        (select count(*) from public.recruitment_applications a
         where a.status in ('approved', 'accepted')
           and a.created_at::date between window_start and window_end)),
      ('community', 'community_posts',
        (select count(*) from public.community_posts cp
         where cp.created_at::date between window_start and window_end)),
      ('operations', 'jobs_succeeded',
        (select count(*) from public.background_jobs j
         where j.status = 'succeeded'
           and j.updated_at::date between window_start and window_end)),
      ('operations', 'jobs_failed_or_dead',
        (select count(*) from public.background_jobs j
         where j.status in ('failed', 'dead')
           and j.updated_at::date between window_start and window_end))
    ) as m(category, metric, value)
  ), previous_window as (
    select * from (values
      ('users', 'registered_users',
        (select count(*) from public.profiles p
         where p.created_at::date <= previous_end)),
      ('users', 'new_users',
        (select count(*) from public.profiles p
         where p.created_at::date between previous_start and previous_end)),
      ('users', 'active_members',
        (select count(*) from public.memberships m
         where m.status = 'active'
           and m.started_at::date <= previous_end)),
      ('memberships', 'memberships_started',
        (select count(*) from public.memberships m
         where m.started_at::date between previous_start and previous_end)),
      ('memberships', 'memberships_expired',
        (select count(*) from public.memberships m
         where m.status in ('expired', 'alumni')
           and m.started_at::date <= previous_end)),
      ('contributions', 'contribution_requests',
        (select count(*) from public.contribution_requests c
         where c.created_at::date between previous_start and previous_end)),
      ('contributions', 'contributions_approved',
        (select count(*) from public.contribution_requests c
         where c.status = 'approved'
           and c.created_at::date between previous_start and previous_end)),
      ('projects', 'projects_open',
        (select count(*) from public.projects pr
         where pr.status in ('planning', 'active', 'on_hold')
           and pr.created_at::date <= previous_end)),
      ('projects', 'projects_created',
        (select count(*) from public.projects pr
         where pr.created_at::date between previous_start and previous_end)),
      ('events', 'events_hosted',
        (select count(*) from public.events e
         where e.status = 'published'
           and e.starts_at::date between previous_start and previous_end)),
      ('events', 'event_registrations',
        (select count(*) from public.event_registrations r
         where r.registered_at::date between previous_start and previous_end)),
      ('recruitment', 'applications_received',
        (select count(*) from public.recruitment_applications a
         where a.created_at::date between previous_start and previous_end)),
      ('recruitment', 'applications_approved',
        (select count(*) from public.recruitment_applications a
         where a.status in ('approved', 'accepted')
           and a.created_at::date between previous_start and previous_end)),
      ('community', 'community_posts',
        (select count(*) from public.community_posts cp
         where cp.created_at::date between previous_start and previous_end)),
      ('operations', 'jobs_succeeded',
        (select count(*) from public.background_jobs j
         where j.status = 'succeeded'
           and j.updated_at::date between previous_start and previous_end)),
      ('operations', 'jobs_failed_or_dead',
        (select count(*) from public.background_jobs j
         where j.status in ('failed', 'dead')
           and j.updated_at::date between previous_start and previous_end))
    ) as m(category, metric, value)
  )
  select
    c.category,
    c.metric,
    c.value,
    p.value as previous_value
  from current_window c
  join previous_window p using (category, metric)
  order by c.category, c.metric;
end;
$$;

revoke all on function public.get_analytics_summary(date, date) from public;
grant execute on function public.get_analytics_summary(date, date) to authenticated, service_role;

-- =====================================================================
-- 2. Category breakdown (analytics.view)
-- =====================================================================
create or replace function public.get_analytics_breakdown(
  p_category text,
  p_start date default null,
  p_end date default null
)
returns table (bucket text, value bigint)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  window_end date := coalesce(p_end, current_date);
  window_start date := coalesce(p_start, window_end - interval '29 days');
begin
  if not public.has_active_jobs_permission('analytics.view') then
    raise exception 'Analytics permission is required'
      using errcode = '42501';
  end if;
  if window_start > window_end then
    raise exception 'The start date must not be after the end date'
      using errcode = '22023';
  end if;

  case p_category
    when 'memberships' then
      return query
      select m.status, count(*)
      from public.memberships m
      where m.started_at::date <= window_end
      group by m.status order by m.status;
    when 'recruitment' then
      return query
      select a.status, count(*)
      from public.recruitment_applications a
      where a.created_at::date between window_start and window_end
      group by a.status order by a.status;
    when 'contributions' then
      return query
      select c.status, count(*)
      from public.contribution_requests c
      where c.created_at::date between window_start and window_end
      group by c.status order by c.status;
    when 'events' then
      return query
      select e.status, count(*)
      from public.events e
      where e.starts_at::date between window_start and window_end
      group by e.status order by e.status;
    else
      raise exception 'Unknown analytics category'
        using errcode = '22023';
  end case;
end;
$$;

revoke all on function public.get_analytics_breakdown(text, date, date) from public;
grant execute on function public.get_analytics_breakdown(text, date, date) to authenticated;

-- =====================================================================
-- 3. Approved aggregate-only public metrics (no private records)
-- =====================================================================
create or replace function public.get_public_analytics()
returns table (metric text, value bigint)
language sql
stable
security definer
set search_path = ''
as $$
  select * from (values
    ('projects_total',
      (select count(*) from public.projects)),
    ('events_hosted_total',
      (select count(*) from public.events e where e.status = 'published')),
    ('contributions_approved_total',
      (select count(*) from public.contribution_requests c where c.status = 'approved'))
  ) as m(metric, value);
$$;

revoke all on function public.get_public_analytics() from public;
grant execute on function public.get_public_analytics() to anon, authenticated;

-- =====================================================================
-- 4. Audited CSV exports
-- =====================================================================
create table public.analytics_export_log (
  id bigint generated always as identity primary key,
  actor_id uuid not null references auth.users(id) on delete cascade,
  report_kind text not null
    check (char_length(btrim(report_kind)) between 1 and 60),
  filters jsonb not null default '{}'::jsonb
    check (jsonb_typeof(filters) = 'object'),
  row_count integer not null check (row_count >= 0),
  created_at timestamptz not null default now()
);

create index analytics_export_log_actor_idx
  on public.analytics_export_log (actor_id, created_at desc);

alter table public.analytics_export_log enable row level security;
revoke all on public.analytics_export_log from anon, authenticated;

create or replace function public.log_analytics_export(
  p_report_kind text,
  p_filters jsonb default '{}'::jsonb,
  p_row_count integer default 0
)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  new_id bigint;
begin
  if not public.has_active_jobs_permission('analytics.view') then
    raise exception 'Analytics permission is required'
      using errcode = '42501';
  end if;
  if p_report_kind is null or p_row_count is null or p_row_count < 0 then
    raise exception 'Provide a report kind and a valid row count'
      using errcode = '22023';
  end if;
  insert into public.analytics_export_log (actor_id, report_kind, filters, row_count)
  values ((select auth.uid()), btrim(p_report_kind),
          coalesce(p_filters, '{}'::jsonb), p_row_count)
  returning id into new_id;
  return new_id;
end;
$$;

revoke all on function public.log_analytics_export(text, jsonb, integer) from public;
grant execute on function public.log_analytics_export(text, jsonb, integer) to authenticated;

create or replace function public.list_analytics_exports(p_limit integer default 50)
returns table (
  id bigint,
  actor_id uuid,
  report_kind text,
  filters jsonb,
  row_count integer,
  created_at timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.has_active_jobs_permission('audit.read') then
    raise exception 'Audit log permission is required'
      using errcode = '42501';
  end if;
  return query
  select e.id, e.actor_id, e.report_kind, e.filters, e.row_count, e.created_at
  from public.analytics_export_log e
  order by e.created_at desc, e.id desc
  limit least(200, greatest(1, coalesce(p_limit, 50)));
end;
$$;

revoke all on function public.list_analytics_exports(integer) from public;
grant execute on function public.list_analytics_exports(integer) to authenticated;

-- =====================================================================
-- 5. Scheduled report snapshots (durable queue from #34 drives these)
-- =====================================================================
create table public.analytics_reports (
  id bigint generated always as identity primary key,
  kind text not null default 'weekly_platform'
    check (kind in ('weekly_platform')),
  period_start date not null,
  period_end date not null,
  payload jsonb not null default '{}'::jsonb
    check (jsonb_typeof(payload) = 'object'),
  generated_at timestamptz not null default now(),
  unique (kind, period_start)
);

alter table public.analytics_reports enable row level security;
revoke all on public.analytics_reports from anon, authenticated;

create or replace function public.generate_scheduled_analytics_report(
  p_period_start date default null,
  p_period_end date default null
)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  report_end date := coalesce(p_period_end, current_date - 1);
  report_start date := coalesce(p_period_start, report_end - interval '6 days');
  summary_payload jsonb;
  report_id bigint;
begin
  if report_start > report_end then
    raise exception 'The start date must not be after the end date'
      using errcode = '22023';
  end if;

  select coalesce(jsonb_agg(
    jsonb_build_object(
      'category', s.category,
      'metric', s.metric,
      'value', s.value,
      'previous_value', s.previous_value
    ) order by s.category, s.metric
  ), '[]'::jsonb)
  into summary_payload
  from public.get_analytics_summary(report_start, report_end) s;

  insert into public.analytics_reports (kind, period_start, period_end, payload)
  values ('weekly_platform', report_start, report_end,
          jsonb_build_object('summary', summary_payload))
  on conflict (kind, period_start) do update
    set period_end = excluded.period_end,
        payload = excluded.payload,
        generated_at = now()
  returning id into report_id;
  return report_id;
end;
$$;

revoke all on function public.generate_scheduled_analytics_report(date, date) from public;
grant execute on function public.generate_scheduled_analytics_report(date, date) to service_role;

create or replace function public.list_analytics_reports(p_limit integer default 12)
returns table (
  id bigint,
  kind text,
  period_start date,
  period_end date,
  payload jsonb,
  generated_at timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.has_active_jobs_permission('analytics.view') then
    raise exception 'Analytics permission is required'
      using errcode = '42501';
  end if;
  return query
  select r.id, r.kind, r.period_start, r.period_end, r.payload, r.generated_at
  from public.analytics_reports r
  order by r.period_start desc, r.id desc
  limit least(52, greatest(1, coalesce(p_limit, 12)));
end;
$$;

revoke all on function public.list_analytics_reports(integer) from public;
grant execute on function public.list_analytics_reports(integer) to authenticated;

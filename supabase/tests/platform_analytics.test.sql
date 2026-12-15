-- Platform analytics: permissioned aggregates with historical comparison,
-- category breakdowns, aggregate-only public metrics, audited CSV exports,
-- and idempotent scheduled report snapshots (Issue #33, PRD §29).
begin;
\ir helpers/rbac-fixtures.inc

select plan(28);

-- =====================================================================
-- Fixtures (window 2026-03-02..2026-03-31; previous window starts 2026-01-31)
--   ...001 admin (president -> analytics.view + audit.read)
--   ...002 plain registered user (no permissions)
-- =====================================================================
insert into auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at
) values
  (
    '88000000-0000-0000-0000-000000000001',
    '00000000-0000-0000-0000-000000000000',
    'authenticated', 'authenticated', 'analytics-admin@example.test',
    crypt('temporary-test-password', gen_salt('bf')), now(),
    '{"provider":"email","providers":["email"]}', '{"full_name":"Analytics Admin"}', now(), now()
  ),
  (
    '88000000-0000-0000-0000-000000000002',
    '00000000-0000-0000-0000-000000000000',
    'authenticated', 'authenticated', 'analytics-plain@example.test',
    crypt('temporary-test-password', gen_salt('bf')), now(),
    '{"provider":"email","providers":["email"]}', '{"full_name":"Plain User"}', now(), now()
  ),
  (
    '88000000-0000-0000-0000-000000000003',
    '00000000-0000-0000-0000-000000000000',
    'authenticated', 'authenticated', 'analytics-applicant@example.test',
    crypt('temporary-test-password', gen_salt('bf')), now(),
    '{"provider":"email","providers":["email"]}', '{"full_name":"Applicant User"}', now(), now()
  );

insert into public.memberships (user_id, status, started_at)
values
  ('88000000-0000-0000-0000-000000000001', 'active', now()),
  ('88000000-0000-0000-0000-000000000002', 'active', '2026-03-05 10:00:00+00');

insert into public.leadership_assignments (user_id, role_id)
select '88000000-0000-0000-0000-000000000001', id
from public.roles
where key = 'president';

insert into public.projects (slug, title, summary, status, source, created_at)
values
  ('analytics-a', 'Analytics A', 'Fixture project A', 'active', 'approved_external', '2026-03-10 09:00:00+00'),
  ('analytics-b', 'Analytics B', 'Fixture project B', 'active', 'approved_external', '2026-03-12 09:00:00+00'),
  ('analytics-c', 'Analytics C', 'Fixture project C', 'active', 'approved_external', '2026-02-15 09:00:00+00');

insert into public.events (slug, title, summary, starts_at, ends_at, status, registration_opens_at, created_by)
values
  ('analytics-event', 'Analytics Event', 'Fixture event',
   '2026-03-20 10:00:00+00', '2026-03-20 12:00:00+00', 'published',
   '2026-03-01 00:00:00+00', null);

insert into public.event_registrations (event_id, user_id, status, registered_at)
select e.id, u.user_id::uuid, 'registered', '2026-03-21 10:00:00+00'
from public.events e
cross join (values
  ('88000000-0000-0000-0000-000000000001'),
  ('88000000-0000-0000-0000-000000000002')
) as u(user_id)
where e.slug = 'analytics-event';

insert into public.recruitment_cycles (name, opens_on, closes_on, status)
values ('Analytics cycle', '2026-03-01', '2026-03-31', 'open');

insert into public.recruitment_applications
  (cycle_id, applicant_id, applicant_name, applicant_email, applicant_type,
   phone, skills, interests, projects, experience,
   reason_for_joining, intended_contribution, preferred_team, availability,
   status, created_at)
select c.id, '88000000-0000-0000-0000-000000000003', 'Applicant User', 'analytics-applicant@example.test',
       'external',
       '5550100', 'SQL', 'Analytics', 'Fixture projects', 'Fixture experience',
       'Fixture reason for joining', 'Fixture intended contribution', 'Platform',
       'Fixture availability',
       'submitted', '2026-03-15 10:00:00+00'
from public.recruitment_cycles c
where c.name = 'Analytics cycle';

insert into public.github_work_items
  (github_item_id, github_repository_id, item_number, item_type, title, html_url, state,
   created_at, updated_at)
values (990001, 99001, 1, 'issue', 'Fixture item', 'https://github.com/example/repo/issues/1', 'open',
        '2026-03-12 09:00:00+00', '2026-03-12 09:00:00+00');

insert into public.contribution_requests
  (project_id, github_item_id, requester_id, github_username,
   project_title, repository_full_name, issue_number, issue_title, issue_url,
   status, created_at)
select p.id, 990001, '88000000-0000-0000-0000-000000000002', 'plainuser',
       p.title, 'example/repo', 1, 'Fixture item', 'https://github.com/example/repo/issues/1',
       'approved', '2026-03-12 10:00:00+00'
from public.projects p
where p.slug = 'analytics-a';

-- =====================================================================
-- 1. Scheduled report snapshots (idempotent per period)
-- =====================================================================
select ok(
  public.generate_scheduled_analytics_report('2026-03-02', '2026-03-31') is not null,
  'the scheduled report generator snapshots the summary'
);
select is(
  public.generate_scheduled_analytics_report('2026-03-02', '2026-03-31'),
  (select r.id from public.analytics_reports r where r.period_start = '2026-03-02'),
  're-running the generator is idempotent per period'
);

-- =====================================================================
-- 2. Permission gates for users without analytics.view
-- =====================================================================
select pg_temp.prepare_rbac_fixture();
select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"88000000-0000-0000-0000-000000000002","role":"authenticated","aal":"aal2"}',
  true
);
set local role authenticated;
select throws_ok(
  'select public.get_analytics_summary()',
  '42501',
  'Analytics permission is required',
  'the analytics summary is closed to users without analytics.view'
);
select throws_ok(
  $$select public.get_analytics_breakdown('memberships')$$,
  '42501',
  'Analytics permission is required',
  'breakdowns are closed to users without analytics.view'
);
select throws_ok(
  $$select public.log_analytics_export('platform_summary', '{}', 1)$$,
  '42501',
  'Analytics permission is required',
  'export auditing is closed to users without analytics.view'
);
select throws_ok(
  'select public.list_analytics_exports(5)',
  '42501',
  'Audit log permission is required',
  'the export audit trail is closed to users without audit.read'
);
select throws_ok(
  'select public.list_analytics_reports(5)',
  '42501',
  'Analytics permission is required',
  'report history is closed to users without analytics.view'
);

-- =====================================================================
-- 3. Aggregates with historical comparison (analytics.view)
-- =====================================================================
reset role;
select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"88000000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal2"}',
  true
);
set local role authenticated;
select ok(
  (select count(*) > 0 from public.get_analytics_summary('2026-03-02', '2026-03-31')),
  'analytics.view holders can read the summary'
);
select is(
  (select s.value from public.get_analytics_summary('2026-03-02', '2026-03-31') s
   where s.category = 'projects' and s.metric = 'projects_created'),
  2::bigint,
  'projects created inside the window are counted'
);
select is(
  (select s.previous_value from public.get_analytics_summary('2026-03-02', '2026-03-31') s
   where s.category = 'projects' and s.metric = 'projects_created'),
  1::bigint,
  'the preceding window is compared for historical context'
);
select cmp_ok(
  (select s.value from public.get_analytics_summary('2026-03-02', '2026-03-31') s
   where s.category = 'projects' and s.metric = 'projects_open'),
  '>=',
  3::bigint,
  'open projects are reported'
);
select is(
  (select s.value from public.get_analytics_summary('2026-03-02', '2026-03-31') s
   where s.category = 'memberships' and s.metric = 'memberships_started'),
  1::bigint,
  'membership starts inside the window are counted'
);
select is(
  (select s.value from public.get_analytics_summary('2026-03-02', '2026-03-31') s
   where s.category = 'events' and s.metric = 'events_hosted'),
  1::bigint,
  'published events inside the window are counted'
);
select is(
  (select s.value from public.get_analytics_summary('2026-03-02', '2026-03-31') s
   where s.category = 'events' and s.metric = 'event_registrations'),
  2::bigint,
  'event registrations inside the window are counted'
);
select is(
  (select s.value from public.get_analytics_summary('2026-03-02', '2026-03-31') s
   where s.category = 'recruitment' and s.metric = 'applications_received'),
  1::bigint,
  'recruitment applications inside the window are counted'
);
select is(
  (select s.value from public.get_analytics_summary('2026-03-02', '2026-03-31') s
   where s.category = 'contributions' and s.metric = 'contributions_approved'),
  1::bigint,
  'approved contributions inside the window are counted'
);
select is(
  (select s.value from public.get_analytics_summary('2026-03-02', '2026-03-31') s
   where s.category = 'operations' and s.metric = 'jobs_failed_or_dead'),
  0::bigint,
  'failed and dead background jobs are reported'
);
select is(
  (select count(*)::integer from public.get_analytics_summary('2026-03-02', '2026-03-31') s
   where s.category = 'community' and s.metric = 'community_posts'),
  1,
  'the community activity metric is present'
);
select throws_ok(
  $$select public.get_analytics_summary('2026-03-31', '2026-03-02')$$,
  '22023',
  'The start date must not be after the end date',
  'the summary rejects inverted date windows'
);
select cmp_ok(
  (select s.value from public.get_analytics_breakdown('memberships', '2026-03-02', '2026-03-31') s
   where s.bucket = 'active'),
  '>=',
  1::bigint,
  'membership breakdown buckets carry counts'
);
select is(
  (select s.value from public.get_analytics_breakdown('contributions', '2026-03-02', '2026-03-31') s
   where s.bucket = 'approved'),
  1::bigint,
  'contribution breakdown buckets carry counts'
);
select throws_ok(
  $$select public.get_analytics_breakdown('bogus')$$,
  '22023',
  'Unknown analytics category',
  'unknown breakdown categories are rejected'
);
select ok(
  public.log_analytics_export('platform_summary', '{"start":"2026-03-02"}', 3) is not null,
  'exports are audited before download'
);
select is(
  (select count(*)::integer from public.list_analytics_exports(10) e
   where e.report_kind = 'platform_summary'),
  1,
  'the export audit trail records the export'
);
select is(
  (select count(*)::integer from public.list_analytics_reports(12) r
   where r.period_start = '2026-03-02'),
  1,
  'report history surfaces the generated snapshot'
);

-- =====================================================================
-- 4. Aggregate-only public metrics
-- =====================================================================
reset role;
set local role anon;
select is(
  (select count(*)::integer from public.get_public_analytics()),
  3,
  'the public metrics expose exactly the approved aggregate set'
);
select cmp_ok(
  (select v.value from public.get_public_analytics() v where v.metric = 'projects_total'),
  '>=',
  3::bigint,
  'public project totals are aggregated'
);
select is(
  (select v.value from public.get_public_analytics() v where v.metric = 'contributions_approved_total'),
  1::bigint,
  'public contribution totals are aggregated'
);

reset role;
select * from finish();
rollback;

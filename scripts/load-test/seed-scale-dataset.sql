-- Synthetic 5,000-User Scale Dataset Seeder (PRD Section 35.5 / Issue #84)
--
-- SAFETY GUARD:
--   Only execute against local or dedicated staging databases. Never run on production.
--   Usage:
--     psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -v allow_loadtest_seed=true -f scripts/load-test/seed-scale-dataset.sql
--
-- Teardown:
--     psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f scripts/load-test/cleanup-scale-dataset.sql

\if :{?allow_loadtest_seed}
\else
  \echo 'ERROR: Pass -v allow_loadtest_seed=true to confirm this is a non-production database.'
  \quit 1
\endif

begin;

-- 1. Seed 5,000 verified synthetic users (@loadtest.ossclub.invalid)
with nums as (
  select generate_series(1, 5000) as n
)
insert into auth.users (
  id,
  instance_id,
  aud,
  role,
  email,
  encrypted_password,
  email_confirmed_at,
  raw_app_meta_data,
  raw_user_meta_data,
  created_at,
  updated_at
)
select
  ('99000000-0000-4000-8000-' || lpad(to_hex(n), 12, '0'))::uuid,
  '00000000-0000-0000-0000-000000000000',
  'authenticated',
  'authenticated',
  'loadtest-user-' || n || '@loadtest.ossclub.invalid',
  'loadtest-placeholder-hash',
  now() - ((n % 180) || ' days')::interval,
  '{"provider":"email","providers":["email"]}'::jsonb,
  jsonb_build_object('full_name', 'Loadtest User ' || n),
  now() - ((n % 180) || ' days')::interval,
  now()
from nums
on conflict (id) do nothing;

-- Ensure profiles have searchable display_name, bio, and active status
with nums as (
  select generate_series(1, 5000) as n
)
update public.profiles p
set
  display_name = 'Loadtest Contributor ' || nums.n,
  bio = 'Synthetic scale validation profile for open source contributor testing #' || nums.n,
  profile_visibility = case when nums.n % 5 = 0 then 'members' else 'public' end,
  account_status = 'active'
from nums
where p.id = ('99000000-0000-4000-8000-' || lpad(to_hex(nums.n), 12, '0'))::uuid;

-- 2. Seed 1,500 active club memberships (30% of 5,000 users) + 250 alumni
with nums as (
  select generate_series(1, 1750) as n
)
insert into public.memberships (user_id, status, started_at, expires_at)
select
  ('99000000-0000-4000-8000-' || lpad(to_hex(n), 12, '0'))::uuid,
  case when n <= 1500 then 'active' else 'alumni' end,
  now() - interval '90 days',
  case when n <= 1500 then now() + interval '275 days' else null end
from nums
on conflict (user_id) do nothing;

-- 3. Seed 50 public GitHub repositories & linked projects
with nums as (
  select generate_series(1, 50) as n
)
insert into public.github_repositories (
  github_repository_id,
  owner_login,
  name,
  full_name,
  repository_url,
  description,
  language,
  stargazers_count,
  forks_count,
  open_issues_count,
  is_private,
  is_archived,
  github_updated_at
)
select
  990000 + n,
  'oss-club',
  'loadtest-repo-' || n,
  'oss-club/loadtest-repo-' || n,
  'https://github.com/oss-club/loadtest-repo-' || n,
  'Synthetic open source benchmark repository #' || n,
  (array['TypeScript', 'Python', 'Rust', 'Go', 'PostgreSQL'])[(n % 5) + 1],
  n * 3,
  n,
  15,
  false,
  false,
  now() - (n || ' hours')::interval
from nums
on conflict (github_repository_id) do nothing;

with nums as (
  select generate_series(1, 50) as n
)
insert into public.projects (
  id,
  slug,
  title,
  summary,
  description,
  category,
  technologies,
  status,
  visibility,
  source,
  repository_url,
  github_repository_id
)
select
  ('99100000-0000-4000-8000-' || lpad(to_hex(n), 12, '0'))::uuid,
  'loadtest-project-' || n,
  'Loadtest Open Source Project ' || n,
  'Synthetic scale-test project for directory and search benchmarks #' || n,
  'Scale validation project covering TypeScript, PostgreSQL, infrastructure, and developer tools.',
  (array['developer_tools', 'web_platform', 'ai_ml', 'infrastructure', 'education'])[(n % 5) + 1],
  array['TypeScript', 'PostgreSQL', 'Next.js'],
  'active',
  'public',
  'github_org',
  'https://github.com/oss-club/loadtest-repo-' || n,
  990000 + n
from nums
on conflict (id) do nothing;

-- 4. Seed 2,500 GitHub work items (1,500 open issues + 1,000 pull requests across the 50 repos)
with nums as (
  select generate_series(1, 2500) as n
)
insert into public.github_work_items (
  github_item_id,
  github_repository_id,
  item_number,
  item_type,
  title,
  html_url,
  state,
  author_login,
  labels,
  is_draft,
  is_merged,
  merged_at,
  created_at,
  updated_at
)
select
  9950000 + n,
  990000 + ((n - 1) % 50) + 1,
  ((n - 1) / 50) + 1,
  case when n <= 1500 then 'issue' else 'pull_request' end,
  case
    when n <= 1500 then 'Loadtest issue #' || n || ': improve open source contributor workflow'
    else 'Loadtest PR #' || n || ': optimize TypeScript and PostgreSQL query path'
  end,
  'https://github.com/oss-club/loadtest-repo-' || (((n - 1) % 50) + 1)
    || case when n <= 1500 then '/issues/' else '/pull/' end
    || (((n - 1) / 50) + 1),
  case when n <= 1500 or n > 2000 then 'open' else 'closed' end,
  'loadtest-author-' || ((n % 200) + 1),
  case when n <= 1500 then array['good first issue', 'loadtest'] else array['loadtest'] end,
  false,
  (n > 1500 and n <= 2000),
  case when n > 1500 and n <= 2000 then now() - ((n % 30) || ' days')::interval else null end,
  now() - ((n % 60) || ' days')::interval,
  now() - ((n % 14) || ' days')::interval
from nums
on conflict (github_item_id) do nothing;

-- 5. Seed 25 published upcoming events including dedicated concurrency/waitlist benchmark events
insert into public.events (
  id,
  slug,
  title,
  summary,
  description,
  starts_at,
  ends_at,
  location,
  format,
  eligibility,
  status,
  capacity,
  waitlist_enabled,
  approval_required,
  registration_opens_at
) values
  (
    '99200000-0000-4000-8000-000000000001',
    'loadtest-contention-waitlist',
    'Loadtest Contention Workshop (Waitlist Enabled)',
    'Dedicated synthetic event for verifying concurrent registration capacity and waitlist ordering.',
    'Capacity = 25 seats with waitlist enabled. Used by k6 event_registration_contention scenario.',
    now() + interval '14 days',
    now() + interval '14 days' + interval '2 hours',
    'SVIT Main Auditorium',
    'hybrid',
    'public',
    'published',
    25,
    true,
    false,
    now() - interval '1 day'
  ),
  (
    '99200000-0000-4000-8000-000000000002',
    'loadtest-contention-strict',
    'Loadtest Contention Lab (Strict Capacity)',
    'Dedicated synthetic event verifying hard capacity cap rejection without waitlist.',
    'Capacity = 20 seats with waitlist disabled. Used to verify zero oversubscription.',
    now() + interval '15 days',
    now() + interval '15 days' + interval '2 hours',
    'Lab 301',
    'in_person',
    'public',
    'published',
    20,
    false,
    false,
    now() - interval '1 day'
  )
on conflict (id) do nothing;

with nums as (
  select generate_series(3, 25) as n
)
insert into public.events (
  id,
  slug,
  title,
  summary,
  description,
  starts_at,
  ends_at,
  location,
  format,
  eligibility,
  status,
  capacity,
  waitlist_enabled,
  approval_required,
  registration_opens_at
)
select
  ('99200000-0000-4000-8000-' || lpad(to_hex(n), 12, '0'))::uuid,
  'loadtest-workshop-' || n,
  'Loadtest Open Source Workshop #' || n,
  'Synthetic workshop event for calendar, directory, and search scale validation.',
  'Hands-on workshop covering GitHub pull requests, PostgreSQL indexing, and open-source governance.',
  now() + (n || ' days')::interval,
  now() + (n || ' days')::interval + interval '2 hours',
  'Campus Innovation Hub',
  (array['in_person', 'online', 'hybrid'])[(n % 3) + 1],
  'public',
  'published',
  100,
  true,
  false,
  now() - interval '1 day'
from nums
on conflict (id) do nothing;

commit;

-- Refresh planner statistics after bulk load
analyze public.profiles;
analyze public.memberships;
analyze public.projects;
analyze public.github_repositories;
analyze public.github_work_items;
analyze public.events;
analyze public.event_registrations;

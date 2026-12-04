-- Repeatable PostgreSQL query-plan and latency measurement script for global search (#30).
-- Run against a local or staging Supabase Postgres instance:
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f scripts/db/measure-search-performance.sql

\timing on

-- 1. Confirm all seven GIN full-text search indexes are present.
select tablename, indexname, indexdef
from pg_indexes
where schemaname = 'public'
  and indexname like '%search_document_idx'
order by tablename, indexname;

-- 2. Verify GIN index eligibility on each searchable table in an isolated transaction.
--    enable_seqscan = off is scoped strictly to this block and rolled back before RPC timing.
begin;

set local enable_seqscan = off;

explain (analyze, buffers)
select id, title
from public.projects
where search_document @@ websearch_to_tsquery('simple', 'open source')
limit 20;

explain (analyze, buffers)
select github_repository_id, full_name
from public.github_repositories
where search_document @@ websearch_to_tsquery('simple', 'typescript')
limit 20;

explain (analyze, buffers)
select github_item_id, title
from public.github_work_items
where search_document @@ websearch_to_tsquery('simple', 'issue')
limit 20;

explain (analyze, buffers)
select id, title
from public.events
where search_document @@ websearch_to_tsquery('simple', 'workshop')
limit 20;

explain (analyze, buffers)
select id, title
from public.project_discussion_channels
where search_document @@ websearch_to_tsquery('simple', 'general')
limit 20;

explain (analyze, buffers)
select id
from public.project_discussion_posts
where search_document @@ websearch_to_tsquery('simple', 'update')
limit 20;

explain (analyze, buffers)
select id, display_name
from public.profiles
where search_document @@ websearch_to_tsquery('simple', 'contributor')
limit 20;

rollback;

-- 3. Measure end-to-end RPC timings under default planner settings as anonymous caller.
begin;

set local role anon;
select set_config('request.jwt.claims', '{"role":"anon"}', true);

explain (analyze, buffers)
select *
from public.search_platform('open source', null, 20, 0);

explain (analyze, buffers)
select *
from public.search_platform_facets('open source');

rollback;

-- 4. Measure end-to-end RPC timings under default planner settings as an authorized project member
--    (exercises the project discussion channel + post branches alongside all public entities).
begin;

insert into auth.users (id, email, email_confirmed_at)
values ('89690000-0000-0000-0000-000000000001', 'perf-member@example.com', now())
on conflict (id) do nothing;

insert into public.memberships (user_id, status)
values ('89690000-0000-0000-0000-000000000001', 'active')
on conflict (user_id) do nothing;

insert into public.projects (
  id, slug, title, summary, description, category, technologies, status, visibility, source
)
values (
  '33690000-0000-0000-0000-000000000001',
  'perf-benchmark-project',
  'Perf Benchmark Project',
  'Benchmarking discussion search latency',
  'Seeded inside rolled-back transaction',
  'infrastructure',
  array['postgresql'],
  'active',
  'members',
  'approved_external'
)
on conflict (id) do nothing;

insert into public.project_members (project_id, user_id, role, status)
values (
  '33690000-0000-0000-0000-000000000001',
  '89690000-0000-0000-0000-000000000001',
  'lead',
  'active'
)
on conflict do nothing;

insert into public.project_discussion_channels (id, project_id, slug, title, description, is_default)
values (
  '44690000-0000-0000-0000-000000000001',
  '33690000-0000-0000-0000-000000000001',
  'perf-search-channel',
  'Perf Benchmark Channel',
  'Channel for measuring discussion search',
  false
)
on conflict (id) do nothing;

insert into public.project_discussion_posts (id, channel_id, author_id, body_markdown)
values (
  '55690000-0000-0000-0000-000000000001',
  '44690000-0000-0000-0000-000000000001',
  '89690000-0000-0000-0000-000000000001',
  'Benchmarking discussion search execution time with default planner settings.'
)
on conflict (id) do nothing;

set local role authenticated;
select set_config(
  'request.jwt.claims',
  '{"sub":"89690000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal1"}',
  true
);

explain (analyze, buffers)
select *
from public.search_platform('benchmark', null, 20, 0);

explain (analyze, buffers)
select *
from public.search_platform_facets('benchmark');

rollback;

-- Repeatable PostgreSQL query-plan and latency measurement script for global search (#30).
-- Run against a local or staging Supabase Postgres instance:
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f scripts/db/measure-search-performance.sql

\timing on

-- Confirm all seven GIN full-text search indexes are present.
select tablename, indexname, indexdef
from pg_indexes
where schemaname = 'public'
  and indexname like '%search_document_idx'
order by tablename, indexname;

-- Measure per-table GIN index scans with EXPLAIN (ANALYZE, BUFFERS).
-- On small seeded datasets PostgreSQL may prefer sequential scans; use
-- SET LOCAL enable_seqscan = off inside a transaction to verify index compatibility.
begin;

set local enable_seqscan = off;
set local role anon;
select set_config('request.jwt.claims', '{"role":"anon"}', true);

explain (analyze, buffers)
select id, title, ts_rank_cd(search_document, websearch_to_tsquery('simple', 'open source'), 32) as rank
from public.projects
where search_document @@ websearch_to_tsquery('simple', 'open source')
order by rank desc
limit 20;

explain (analyze, buffers)
select github_repository_id, full_name
from public.github_repositories
where search_document @@ websearch_to_tsquery('simple', 'typescript')
  and not is_private
  and removed_at is null
limit 20;

explain (analyze, buffers)
select github_item_id, title
from public.github_work_items
where search_document @@ websearch_to_tsquery('simple', 'issue')
  and item_type = 'issue'
  and not is_deleted
limit 20;

explain (analyze, buffers)
select id, title
from public.events
where search_document @@ websearch_to_tsquery('simple', 'workshop')
  and status = 'published'
limit 20;

explain (analyze, buffers)
select id, display_name
from public.profiles
where search_document @@ websearch_to_tsquery('simple', 'contributor')
  and account_status = 'active'
  and profile_visibility = 'public'
limit 20;

-- Measure end-to-end unified RPC and facet-counting calls as anonymous caller.
explain (analyze, buffers)
select *
from public.search_platform('open source', null, 20, 0);

explain (analyze, buffers)
select *
from public.search_platform_facets('open source');

rollback;

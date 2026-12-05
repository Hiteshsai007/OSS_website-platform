-- Teardown Script for Synthetic 5,000-User Scale Dataset (Issue #84)
-- Safely removes ONLY synthetic loadtest fixtures created by seed-scale-dataset.sql.
--
-- Usage:
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f scripts/load-test/cleanup-scale-dataset.sql

begin;

delete from public.event_registrations
where event_id in (
  select id from public.events where slug like 'loadtest-%'
);

delete from public.events
where slug like 'loadtest-%';

delete from public.github_work_items
where github_item_id between 9950001 and 9952500;

delete from public.projects
where slug like 'loadtest-project-%';

delete from public.github_repositories
where github_repository_id between 990001 and 990050;

delete from auth.users
where email like 'loadtest-user-%@loadtest.ossclub.invalid';

commit;

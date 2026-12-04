begin;

select plan(34);

-- 1. Verify GIN search indexes exist across all searchable tables.
select ok(
  exists (
    select 1 from pg_indexes
    where schemaname = 'public'
      and tablename = 'projects'
      and indexname = 'projects_search_document_idx'
      and indexdef ilike '%using gin%'
  ),
  'projects has a GIN search_document index'
);

select ok(
  exists (
    select 1 from pg_indexes
    where schemaname = 'public'
      and tablename = 'github_repositories'
      and indexname = 'github_repositories_search_document_idx'
      and indexdef ilike '%using gin%'
  ),
  'github_repositories has a GIN search_document index'
);

select ok(
  exists (
    select 1 from pg_indexes
    where schemaname = 'public'
      and tablename = 'github_work_items'
      and indexname = 'github_work_items_search_document_idx'
      and indexdef ilike '%using gin%'
  ),
  'github_work_items has a GIN search_document index'
);

select ok(
  exists (
    select 1 from pg_indexes
    where schemaname = 'public'
      and tablename = 'events'
      and indexname = 'events_search_document_idx'
      and indexdef ilike '%using gin%'
  ),
  'events has a GIN search_document index'
);

select ok(
  exists (
    select 1 from pg_indexes
    where schemaname = 'public'
      and tablename = 'project_discussion_channels'
      and indexname = 'project_discussion_channels_search_document_idx'
      and indexdef ilike '%using gin%'
  ),
  'project_discussion_channels has a GIN search_document index'
);

select ok(
  exists (
    select 1 from pg_indexes
    where schemaname = 'public'
      and tablename = 'project_discussion_posts'
      and indexname = 'project_discussion_posts_search_document_idx'
      and indexdef ilike '%using gin%'
  ),
  'project_discussion_posts has a GIN search_document index'
);

select ok(
  exists (
    select 1 from pg_indexes
    where schemaname = 'public'
      and tablename = 'profiles'
      and indexname = 'profiles_search_document_idx'
      and indexdef ilike '%using gin%'
  ),
  'profiles has a GIN search_document index'
);

-- 2. Verify RPC execution privileges.
select ok(
  has_function_privilege('anon', 'public.search_platform(text, text[], integer, integer)', 'EXECUTE')
  and has_function_privilege('authenticated', 'public.search_platform(text, text[], integer, integer)', 'EXECUTE'),
  'anon and authenticated clients can call search_platform'
);

select ok(
  has_function_privilege('anon', 'public.search_platform_facets(text)', 'EXECUTE')
  and has_function_privilege('authenticated', 'public.search_platform_facets(text)', 'EXECUTE'),
  'anon and authenticated clients can call search_platform_facets'
);

-- 3. Seed users, memberships, projects, repositories, issues, events, discussions, and profiles.
insert into auth.users (id, email, email_confirmed_at)
values
  ('89600000-0000-0000-0000-000000000001', 'search-public@example.com', now()),
  ('89600000-0000-0000-0000-000000000002', 'search-registered@example.com', now()),
  ('89600000-0000-0000-0000-000000000003', 'search-club-member@example.com', now()),
  ('89600000-0000-0000-0000-000000000004', 'search-project-member@example.com', now()),
  ('89600000-0000-0000-0000-000000000005', 'search-suspended@example.com', now())
on conflict (id) do nothing;

update public.profiles
set display_name = 'Public Zephyrsearch Contributor',
    username = 'zephyr_public',
    bio = 'Builds open-source tools for zephyrsearch',
    profile_visibility = 'public',
    account_status = 'active'
where id = '89600000-0000-0000-0000-000000000001';

-- Registered user has a PRIVATE profile with the search token (must never appear even to self).
update public.profiles
set display_name = 'Private Zephyrsearch Owner',
    username = 'zephyr_private',
    bio = 'Private bio mentioning zephyrsearch',
    profile_visibility = 'private',
    account_status = 'active'
where id = '89600000-0000-0000-0000-000000000002';

-- Active club member has a MEMBERS-ONLY profile.
update public.profiles
set display_name = 'Member Zephyrsearch Maintainer',
    username = 'zephyr_member',
    bio = 'Club member maintaining zephyrsearch',
    profile_visibility = 'members',
    account_status = 'active'
where id = '89600000-0000-0000-0000-000000000003';

update public.profiles
set display_name = 'Project Lead Neutral',
    username = 'proj_lead_neutral',
    bio = 'Coordinates project workspace',
    profile_visibility = 'private',
    account_status = 'active'
where id = '89600000-0000-0000-0000-000000000004';

-- Suspended user has a public profile (must never appear).
update public.profiles
set display_name = 'Suspended Zephyrsearch Account',
    username = 'zephyr_suspended',
    bio = 'Suspended account mentioning zephyrsearch',
    profile_visibility = 'public',
    account_status = 'suspended'
where id = '89600000-0000-0000-0000-000000000005';

-- Active club memberships for users 3 and 4.
insert into public.memberships (user_id, status)
values
  ('89600000-0000-0000-0000-000000000003', 'active'),
  ('89600000-0000-0000-0000-000000000004', 'active');

-- Projects: public, registered, members, learning_resources (excluded), plus rank-test pair.
insert into public.projects (
  id, slug, title, summary, description, category, technologies, status, visibility, source,
  repository_url, github_repository_id
)
values
  (
    '33600000-0000-0000-0000-000000000001',
    'zephyr-public-app',
    'Zephyrsearch Public Portal',
    'Public project for zephyrsearch indexing',
    'Public description',
    'web',
    array['typescript', 'postgresql'],
    'active',
    'public',
    'github_org',
    'https://github.com/Open-Source-Software-Club/zephyr-public-app',
    9600001
  ),
  (
    '33600000-0000-0000-0000-000000000002',
    'zephyr-registered-cli',
    'Zephyrsearch Registered CLI',
    'Signed-in project for zephyrsearch testing',
    'Registered description',
    'tooling',
    array['rust'],
    'active',
    'registered',
    'github_org',
    'https://github.com/Open-Source-Software-Club/zephyr-registered-cli',
    9600002
  ),
  (
    '33600000-0000-0000-0000-000000000003',
    'zephyr-members-core',
    'Zephyrsearch Members Core',
    'Members-only project for zephyrsearch workspace',
    'Members description',
    'infrastructure',
    array['go'],
    'active',
    'members',
    'github_org',
    'https://github.com/Open-Source-Software-Club/zephyr-members-core',
    9600003
  ),
  (
    '33600000-0000-0000-0000-000000000004',
    'zephyr-learning-guide',
    'Zephyrsearch Learning Guide',
    'Learning resources category must be excluded',
    'Excluded tutorial',
    'learning_resources',
    array['markdown'],
    'active',
    'public',
    'approved_external',
    'https://github.com/Open-Source-Software-Club/zephyr-learning-guide',
    null
  ),
  (
    '33600000-0000-0000-0000-000000000005',
    'zephyr-private-repo-host',
    'Host Project Without Token',
    'Links a private repository',
    'No search term here',
    'web',
    array['sql'],
    'active',
    'public',
    'github_org',
    'https://github.com/Open-Source-Software-Club/zephyr-private-repo',
    9600004
  ),
  (
    '33600000-0000-0000-0000-000000000006',
    'zephyr-removed-repo-host',
    'Removed Repo Host Project',
    'Links a removed repository',
    'No search term here',
    'web',
    array['sql'],
    'active',
    'public',
    'github_org',
    'https://github.com/Open-Source-Software-Club/zephyr-removed-repo',
    9600005
  ),
  (
    '33600000-0000-0000-0000-000000000007',
    'rank-title-match',
    'Nebularank Engine',
    'Weighted ranking test',
    'Standard summary',
    'web',
    array['typescript'],
    'active',
    'public',
    'approved_external',
    'https://github.com/Open-Source-Software-Club/rank-title-match',
    null
  ),
  (
    '33600000-0000-0000-0000-000000000008',
    'rank-description-match',
    'General Club Toolkit',
    'Utility suite',
    'Mentions nebularank only in the long description body text for lower weight comparison.',
    'web',
    array['typescript'],
    'active',
    'public',
    'approved_external',
    'https://github.com/Open-Source-Software-Club/rank-description-match',
    null
  );

-- User 4 is an active member of the members-only project.
insert into public.project_members (project_id, user_id, role, status)
values ('33600000-0000-0000-0000-000000000003', '89600000-0000-0000-0000-000000000004', 'lead', 'active');

-- Repositories: public, registered-linked, members-linked, private (excluded), removed (excluded).
insert into public.github_repositories (
  github_repository_id, owner_login, name, full_name, repository_url,
  description, language, stargazers_count, forks_count, open_issues_count,
  is_private, is_archived, github_updated_at, removed_at
)
values
  (
    9600001, 'Open-Source-Software-Club', 'zephyr-public-app',
    'Open-Source-Software-Club/zephyr-public-app',
    'https://github.com/Open-Source-Software-Club/zephyr-public-app',
    'Public repository for zephyrsearch', 'TypeScript', 12, 3, 1, false, false, now(), null
  ),
  (
    9600002, 'Open-Source-Software-Club', 'zephyr-registered-cli',
    'Open-Source-Software-Club/zephyr-registered-cli',
    'https://github.com/Open-Source-Software-Club/zephyr-registered-cli',
    'Registered repository for zephyrsearch', 'Rust', 8, 1, 1, false, false, now(), null
  ),
  (
    9600003, 'Open-Source-Software-Club', 'zephyr-members-core',
    'Open-Source-Software-Club/zephyr-members-core',
    'https://github.com/Open-Source-Software-Club/zephyr-members-core',
    'Members repository for zephyrsearch', 'Go', 5, 0, 1, false, false, now(), null
  ),
  (
    9600004, 'Open-Source-Software-Club', 'zephyr-private-repo',
    'Open-Source-Software-Club/zephyr-private-repo',
    'https://github.com/Open-Source-Software-Club/zephyr-private-repo',
    'Private repository with zephyrsearch secret', 'Python', 0, 0, 0, true, false, now(), null
  ),
  (
    9600005, 'Open-Source-Software-Club', 'zephyr-removed-repo',
    'Open-Source-Software-Club/zephyr-removed-repo',
    'https://github.com/Open-Source-Software-Club/zephyr-removed-repo',
    'Removed repository with zephyrsearch', 'Python', 0, 0, 0, false, false, now(), now()
  );

-- GitHub work items: public issue, registered issue, members issue, deleted issue, PR (excluded).
insert into public.github_work_items (
  github_item_id, github_repository_id, item_number, item_type, title, html_url,
  state, author_login, labels, created_at, updated_at, is_deleted
)
values
  (
    9610001, 9600001, 10, 'issue', 'Add zephyrsearch pagination tests',
    'https://github.com/Open-Source-Software-Club/zephyr-public-app/issues/10',
    'open', 'alice', array['good-first-issue'], now(), now(), false
  ),
  (
    9610002, 9600002, 11, 'issue', 'Registered zephyrsearch CLI flags',
    'https://github.com/Open-Source-Software-Club/zephyr-registered-cli/issues/11',
    'open', 'bob', array['enhancement'], now(), now(), false
  ),
  (
    9610003, 9600003, 12, 'issue', 'Members zephyrsearch cache tuning',
    'https://github.com/Open-Source-Software-Club/zephyr-members-core/issues/12',
    'open', 'carol', array['performance'], now(), now(), false
  ),
  (
    9610004, 9600001, 13, 'issue', 'Deleted zephyrsearch issue',
    'https://github.com/Open-Source-Software-Club/zephyr-public-app/issues/13',
    'closed', 'alice', array['bug'], now(), now(), true
  ),
  (
    9610005, 9600001, 14, 'pull_request', 'PR for zephyrsearch refactor',
    'https://github.com/Open-Source-Software-Club/zephyr-public-app/pull/14',
    'open', 'alice', array['refactor'], now(), now(), false
  );

-- Events: published, draft (excluded), cancelled (excluded).
insert into public.events (
  id, slug, title, summary, description, starts_at, ends_at, location, format, eligibility, status
)
values
  (
    '22600000-0000-0000-0000-000000000001',
    'zephyrsearch-workshop',
    'Zephyrsearch Indexing Workshop',
    'Hands-on PostgreSQL FTS session',
    'Covers GIN indexes and ranking',
    now() + interval '5 days',
    now() + interval '5 days 2 hours',
    'SVIT Auditorium',
    'in_person',
    'public',
    'published'
  ),
  (
    '22600000-0000-0000-0000-000000000002',
    'zephyrsearch-draft-event',
    'Zephyrsearch Draft Session',
    'Unpublished draft must not appear',
    'Hidden draft',
    now() + interval '6 days',
    now() + interval '6 days 2 hours',
    'Lab 1',
    'in_person',
    'public',
    'draft'
  ),
  (
    '22600000-0000-0000-0000-000000000003',
    'zephyrsearch-cancelled-event',
    'Zephyrsearch Cancelled Session',
    'Cancelled event must not appear',
    'Cancelled',
    now() + interval '7 days',
    now() + interval '7 days 2 hours',
    'Lab 2',
    'online',
    'public',
    'cancelled'
  );

-- Project discussions on members-only project (channel + post).
insert into public.project_discussion_channels (id, project_id, slug, title, description, is_default)
values (
  '44600000-0000-0000-0000-000000000001',
  '33600000-0000-0000-0000-000000000003',
  'zephyr-architecture',
  'Zephyrsearch Architecture',
  'Internal project architecture thread',
  false
);

insert into public.project_discussion_posts (id, channel_id, author_id, body_markdown)
values (
  '55600000-0000-0000-0000-000000000001',
  '44600000-0000-0000-0000-000000000001',
  '89600000-0000-0000-0000-000000000004',
  'Reviewing zephyrsearch benchmark timings for the members workspace.'
);

-- 4. Anonymous search: sees ONLY public, active, non-deleted, non-learning-resources records.
set local role anon;
select set_config('request.jwt.claims', '{"role":"anon"}', true);

select results_eq(
  $$select entity_type, entity_id
    from public.search_platform('zephyrsearch', null, 50, 0)
    order by entity_type, entity_id$$,
  $$values
    ('contributor'::text, '89600000-0000-0000-0000-000000000001'::text),
    ('event'::text, '22600000-0000-0000-0000-000000000001'::text),
    ('issue'::text, '9610001'::text),
    ('project'::text, '33600000-0000-0000-0000-000000000001'::text),
    ('repository'::text, '9600001'::text)$$,
  'anonymous search returns only public approved records across all public entity types'
);

select results_eq(
  $$select entity_type, match_count
    from public.search_platform_facets('zephyrsearch')
    order by entity_type$$,
  $$values
    ('contributor'::text, 1::bigint),
    ('discussion'::text, 0::bigint),
    ('event'::text, 1::bigint),
    ('issue'::text, 1::bigint),
    ('project'::text, 1::bigint),
    ('repository'::text, 1::bigint)$$,
  'anonymous search_platform_facets reports exact counts with zero discussions'
);

select is(
  (select count(*) from public.search_platform('zephyrsearch', array['discussion'], 20, 0)),
  0::bigint,
  'anonymous users never receive project discussion results'
);

select is(
  (select count(*) from public.search_platform('zephyrsearch', array['learning_resources'], 20, 0)),
  0::bigint,
  'learning_resources category filter returns zero results'
);

select is(
  (select count(*) from public.search_platform('   ', null, 20, 0)),
  0::bigint,
  'blank queries return zero results'
);

select is(
  (select count(*) from public.search_platform('--- !!!', null, 20, 0)),
  0::bigint,
  'punctuation-only queries return zero results safely'
);

-- Ranking check: title match (weight A) outranks description-only match (weight C).
select results_eq(
  $$select entity_id
    from public.search_platform('nebularank', array['project'], 10, 0)$$,
  $$values
    ('33600000-0000-0000-0000-000000000007'::text),
    ('33600000-0000-0000-0000-000000000008'::text)$$,
  'weighted ranking places title matches ahead of description-only matches'
);

-- Pagination check: limit/offset slices deterministically while preserving total_count.
select is(
  (select count(*) from public.search_platform('zephyrsearch', null, 2, 0)),
  2::bigint,
  'page_limit bounds returned rows per page'
);

select is(
  (select total_count from public.search_platform('zephyrsearch', null, 2, 0) limit 1),
  5::bigint,
  'total_count reports full matching result count across pages'
);

select is(
  (select count(*) from public.search_platform('zephyrsearch', null, 2, 4)),
  1::bigint,
  'page_offset returns trailing partial page cleanly'
);

-- 5. Registered non-member search (user 2, who owns a private profile).
reset role;
set local role authenticated;
select set_config(
  'request.jwt.claims',
  '{"sub":"89600000-0000-0000-0000-000000000002","role":"authenticated","aal":"aal1"}',
  true
);

select results_eq(
  $$select entity_type, entity_id
    from public.search_platform('zephyrsearch', null, 50, 0)
    order by entity_type, entity_id$$,
  $$values
    ('contributor'::text, '89600000-0000-0000-0000-000000000001'::text),
    ('event'::text, '22600000-0000-0000-0000-000000000001'::text),
    ('issue'::text, '9610001'::text),
    ('issue'::text, '9610002'::text),
    ('project'::text, '33600000-0000-0000-0000-000000000001'::text),
    ('project'::text, '33600000-0000-0000-0000-000000000002'::text),
    ('repository'::text, '9600001'::text),
    ('repository'::text, '9600002'::text)$$,
  'registered non-member sees public and registered content but no members-only, discussion, or private records'
);

-- 6. Active club member (user 3, NOT a member of the members-only project).
reset role;
set local role authenticated;
select set_config(
  'request.jwt.claims',
  '{"sub":"89600000-0000-0000-0000-000000000003","role":"authenticated","aal":"aal1"}',
  true
);

select results_eq(
  $$select entity_type, entity_id
    from public.search_platform('zephyrsearch', null, 50, 0)
    order by entity_type, entity_id$$,
  $$values
    ('contributor'::text, '89600000-0000-0000-0000-000000000001'::text),
    ('contributor'::text, '89600000-0000-0000-0000-000000000003'::text),
    ('event'::text, '22600000-0000-0000-0000-000000000001'::text),
    ('issue'::text, '9610001'::text),
    ('issue'::text, '9610002'::text),
    ('project'::text, '33600000-0000-0000-0000-000000000001'::text),
    ('project'::text, '33600000-0000-0000-0000-000000000002'::text),
    ('repository'::text, '9600001'::text),
    ('repository'::text, '9600002'::text)$$,
  'active club member additionally sees members-visible contributor profiles without leaking private project workspaces'
);

-- 7. Active project member (user 4, active club member + lead of members-only project).
reset role;
set local role authenticated;
select set_config(
  'request.jwt.claims',
  '{"sub":"89600000-0000-0000-0000-000000000004","role":"authenticated","aal":"aal1"}',
  true
);

select results_eq(
  $$select entity_type, entity_id
    from public.search_platform('zephyrsearch', null, 50, 0)
    order by entity_type, entity_id$$,
  $$values
    ('contributor'::text, '89600000-0000-0000-0000-000000000001'::text),
    ('contributor'::text, '89600000-0000-0000-0000-000000000003'::text),
    ('discussion'::text, 'channel:44600000-0000-0000-0000-000000000001'::text),
    ('discussion'::text, 'post:55600000-0000-0000-0000-000000000001'::text),
    ('event'::text, '22600000-0000-0000-0000-000000000001'::text),
    ('issue'::text, '9610001'::text),
    ('issue'::text, '9610002'::text),
    ('issue'::text, '9610003'::text),
    ('project'::text, '33600000-0000-0000-0000-000000000001'::text),
    ('project'::text, '33600000-0000-0000-0000-000000000002'::text),
    ('project'::text, '33600000-0000-0000-0000-000000000003'::text),
    ('repository'::text, '9600001'::text),
    ('repository'::text, '9600002'::text),
    ('repository'::text, '9600003'::text)$$,
  'active project member sees authorized members-only project, repo, issue, and discussions while still excluding private/draft/deleted/learning-resources rows'
);

select results_eq(
  $$select entity_type, match_count
    from public.search_platform_facets('zephyrsearch')
    order by entity_type$$,
  $$values
    ('contributor'::text, 2::bigint),
    ('discussion'::text, 2::bigint),
    ('event'::text, 1::bigint),
    ('issue'::text, 3::bigint),
    ('project'::text, 3::bigint),
    ('repository'::text, 3::bigint)$$,
  'project member facets match visible counts across all six entity types'
);

-- 8. Entity-type filtering returns only requested entity types.
select results_eq(
  $$select entity_type, entity_id
    from public.search_platform('zephyrsearch', array['discussion'], 50, 0)
    order by entity_id$$,
  $$values
    ('discussion'::text, 'channel:44600000-0000-0000-0000-000000000001'::text),
    ('discussion'::text, 'post:55600000-0000-0000-0000-000000000001'::text)$$,
  'entity_types filter scopes results strictly to the requested category'
);

-- 9. Verify discussion post and contributor hrefs point directly to the matched content.
select is(
  (select href
   from public.search_platform('zephyrsearch', array['discussion'], 10, 0)
   where entity_id = 'post:55600000-0000-0000-0000-000000000001'),
  '/dashboard/projects/33600000-0000-0000-0000-000000000003/discussions/zephyr-architecture?post=55600000-0000-0000-0000-000000000001#post-55600000-0000-0000-0000-000000000001',
  'discussion post search results link directly to the matched post in its channel'
);

select is(
  (select href
   from public.search_platform('zephyrsearch', array['contributor'], 10, 0)
   where entity_id = '89600000-0000-0000-0000-000000000003'),
  '/contributors/89600000-0000-0000-0000-000000000003',
  'contributor search results link directly to the matched contributor profile route'
);

-- 10. Trigger updates github_work_items.search_document on title edit.
reset role;
select set_config('request.jwt.claims', '', true);

update public.github_work_items
set title = 'Renamed quasarindex issue'
where github_item_id = 9610001;

set local role anon;
select set_config('request.jwt.claims', '{"role":"anon"}', true);

select results_eq(
  $$select entity_id
    from public.search_platform('quasarindex', array['issue'], 10, 0)$$,
  $$values ('9610001'::text)$$,
  'updating a GitHub issue title immediately updates its search_document via trigger'
);

-- 11. Verify PostgreSQL query planner uses all seven GIN indexes with visibility predicates
-- matching search_platform's SECURITY DEFINER execution under anon and authenticated claims.
reset role;
select set_config('request.jwt.claims', '{"role":"anon"}', true);
set local enable_seqscan = off;

create or replace function pg_temp.plan_uses_index(sql_text text, expected_index text)
returns boolean
language plpgsql
as $$
declare
  plan_json jsonb;
begin
  execute 'explain (analyze, format json) ' || sql_text into plan_json;
  return plan_json::text like '%' || expected_index || '%';
end;
$$;

select ok(
  pg_temp.plan_uses_index(
    $$select p.id from public.projects p where p.search_document @@ websearch_to_tsquery('simple', 'zephyrsearch') and p.visibility = 'public'$$,
    'projects_search_document_idx'
  ),
  'EXPLAIN ANALYZE confirms projects FTS with visibility filter uses projects_search_document_idx GIN index'
);

select ok(
  pg_temp.plan_uses_index(
    $$select r.github_repository_id from public.github_repositories r join public.projects p on p.github_repository_id = r.github_repository_id where r.search_document @@ websearch_to_tsquery('simple', 'zephyrsearch') and not r.is_private and r.removed_at is null and p.visibility = 'public'$$,
    'github_repositories_search_document_idx'
  ),
  'EXPLAIN ANALYZE confirms repositories FTS with visibility filter uses github_repositories_search_document_idx GIN index'
);

select ok(
  pg_temp.plan_uses_index(
    $$select i.github_item_id from public.github_work_items i join public.github_repositories r on r.github_repository_id = i.github_repository_id join public.projects p on p.github_repository_id = r.github_repository_id where i.search_document @@ websearch_to_tsquery('simple', 'quasarindex') and i.item_type = 'issue' and not i.is_deleted and not r.is_private and r.removed_at is null and p.visibility = 'public'$$,
    'github_work_items_search_document_idx'
  ),
  'EXPLAIN ANALYZE confirms GitHub issues FTS with visibility filter uses github_work_items_search_document_idx GIN index'
);

select ok(
  pg_temp.plan_uses_index(
    $$select e.id from public.events e where e.search_document @@ websearch_to_tsquery('simple', 'zephyrsearch') and e.status = 'published'$$,
    'events_search_document_idx'
  ),
  'EXPLAIN ANALYZE confirms events FTS with published filter uses events_search_document_idx GIN index'
);

select ok(
  pg_temp.plan_uses_index(
    $$select pr.id from public.profiles pr where pr.search_document @@ websearch_to_tsquery('simple', 'zephyrsearch') and pr.account_status = 'active' and pr.profile_visibility = 'public'$$,
    'profiles_search_document_idx'
  ),
  'EXPLAIN ANALYZE confirms contributor profiles FTS with visibility filter uses profiles_search_document_idx GIN index'
);

select set_config(
  'request.jwt.claims',
  '{"sub":"89600000-0000-0000-0000-000000000004","role":"authenticated","aal":"aal1"}',
  true
);

select ok(
  pg_temp.plan_uses_index(
    $$select c.id from public.project_discussion_channels c join public.projects p on p.id = c.project_id where c.search_document @@ websearch_to_tsquery('simple', 'zephyrsearch') and public.can_access_project_tasks(p.id)$$,
    'project_discussion_channels_search_document_idx'
  ),
  'EXPLAIN ANALYZE confirms discussion channels FTS with project-member guard uses project_discussion_channels_search_document_idx GIN index'
);

select ok(
  pg_temp.plan_uses_index(
    $$select post.id from public.project_discussion_posts post join public.project_discussion_channels c on c.id = post.channel_id join public.projects p on p.id = c.project_id where post.search_document @@ websearch_to_tsquery('simple', 'zephyrsearch') and public.can_access_project_tasks(p.id)$$,
    'project_discussion_posts_search_document_idx'
  ),
  'EXPLAIN ANALYZE confirms discussion posts FTS with project-member guard uses project_discussion_posts_search_document_idx GIN index'
);

select * from finish();

rollback;

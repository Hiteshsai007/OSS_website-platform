begin;
\ir helpers/rbac-fixtures.inc
select plan(15);

insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
values
  ('af000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'activity-member@example.test', '', now(), '{}', '{}', now(), now()),
  ('af000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'activity-outsider@example.test', '', now(), '{}', '{}', now(), now()),
  ('af000000-0000-0000-0000-000000000003', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'activity-manager@example.test', '', now(), '{}', '{}', now(), now());

insert into public.projects (id, slug, title, summary, category, status, source, visibility, github_repository_id)
values
  ('af100000-0000-0000-0000-000000000001', 'activity-public', 'Public Activity', 'Public repository activity tests', 'tools', 'active', 'approved_external', 'public', 87101),
  ('af100000-0000-0000-0000-000000000002', 'activity-registered', 'Registered Activity', 'Registered repository activity tests', 'tools', 'active', 'approved_external', 'registered', null),
  ('af100000-0000-0000-0000-000000000003', 'activity-members', 'Members Activity', 'Members repository activity tests', 'tools', 'active', 'approved_external', 'members', null);
insert into public.project_members (project_id, user_id, role, status) values
  ('af100000-0000-0000-0000-000000000003', 'af000000-0000-0000-0000-000000000001', 'contributor', 'active'),
  ('af100000-0000-0000-0000-000000000003', 'af000000-0000-0000-0000-000000000002', 'contributor', 'left');
insert into public.leadership_assignments (user_id, role_id)
select 'af000000-0000-0000-0000-000000000003', id from public.roles where key = 'tech_lead';

insert into public.user_permissions (user_id, permission_id, effect)
select 'af000000-0000-0000-0000-000000000003', id, 'grant' from public.permissions where key = 'projects.manage';

-- 87103 intentionally has no github_repositories row; linking through the API
-- does not require one. 87104 is inactive, 87105/106 have conflicting privacy metadata.
insert into public.project_repositories (project_id, github_repository_id, owner_login, name, full_name, slug, is_active, is_private)
select case when n = 7 then 'af100000-0000-0000-0000-000000000002'::uuid
            when n = 8 then 'af100000-0000-0000-0000-000000000003'::uuid
            else 'af100000-0000-0000-0000-000000000001'::uuid end,
       87100 + n, 'activity-test', 'repo-' || n, 'activity-test/repo-' || n,
       'repo-' || n, n <> 4, n = 5
from generate_series(2, 9) n;
insert into public.github_repositories (github_repository_id, owner_login, name, full_name, repository_url, stargazers_count, forks_count, open_issues_count, is_private, is_archived, github_updated_at)
select 87100 + n, 'activity-test', 'repo-' || n, 'activity-test/repo-' || n,
       'https://github.com/activity-test/repo-' || n, 0, 0, 0, n = 6, false, now()
from generate_series(1, 9) n where n <> 3;
insert into public.github_work_items (github_item_id, github_repository_id, item_number, item_type, title, html_url, state, created_at, updated_at, is_deleted)
select 87200 + n, 87100 + n, 1, 'pull_request', 'Test PR',
       'https://github.com/activity-test/repo-' || n || '/pull/1', 'open', now(), now(), n = 9
from generate_series(1, 9) n;

set local role anon;
select pg_temp.test_set_claims('request.jwt.claims', '{"role":"anon"}', true);
select is((select array_agg(github_repository_id order by github_repository_id) from public.github_work_items where github_repository_id between 87101 and 87109), array[87101,87102,87103]::bigint[], 'anon sees public primary and active secondary activity, including without metadata');
select is((select array_agg(github_repository_id order by github_repository_id) from public.github_repositories where github_repository_id between 87101 and 87109), array[87101,87102,87109]::bigint[], 'anon sees only public active linked repository metadata');
select ok(not public.can_read_linked_github_repository(null), 'null repository id is rejected');
select ok(not public.can_read_linked_github_repository(87104), 'inactive secondary is hidden');
select ok(not public.can_read_linked_github_repository(87105), 'private project repository metadata blocks activity');
select ok(not public.can_read_linked_github_repository(87106), 'private GitHub metadata blocks activity even when hidden by RLS');

reset role;
select pg_temp.prepare_rbac_fixture();
set local role authenticated;
select pg_temp.test_set_claims('request.jwt.claims', '{"sub":"af000000-0000-0000-0000-000000000002","role":"authenticated","aal":"aal1"}', true);
select is((select array_agg(github_repository_id order by github_repository_id) from public.github_work_items where github_repository_id between 87101 and 87109), array[87101,87102,87103,87107]::bigint[], 'registered non-member sees registered but not members-only activity');
select is((select array_agg(github_repository_id order by github_repository_id) from public.github_repositories where github_repository_id between 87101 and 87109), array[87101,87102,87107,87109]::bigint[], 'registered non-member sees registered repository metadata');
select ok(not public.can_read_linked_github_repository(87108), 'inactive project membership does not grant access');

select pg_temp.test_set_claims('request.jwt.claims', '{"sub":"af000000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal1"}', true);
select is((select array_agg(github_repository_id order by github_repository_id) from public.github_work_items where github_repository_id between 87101 and 87109), array[87101,87102,87103,87107,87108]::bigint[], 'active member sees members-only activity');
select is((select array_agg(github_repository_id order by github_repository_id) from public.github_repositories where github_repository_id between 87101 and 87109), array[87101,87102,87107,87108,87109]::bigint[], 'active member sees members-only metadata');
select is((select count(*) from public.github_work_items where github_repository_id = 87109), 0::bigint, 'deleted activity remains hidden');
select is((select count(*) from public.github_work_items where github_repository_id in (87105,87106)), 0::bigint, 'private activity remains hidden from non-managers');

select pg_temp.test_set_claims('request.jwt.claims', '{"sub":"af000000-0000-0000-0000-000000000003","role":"authenticated","aal":"aal2"}', true);
select is((select count(*) from public.github_work_items where github_repository_id between 87101 and 87109), 9::bigint, 'manager policy still grants access to all work items');
select is((select count(*) from public.github_repositories where github_repository_id between 87101 and 87109), 8::bigint, 'manager policy still grants access to repository metadata');
select * from finish();
rollback;

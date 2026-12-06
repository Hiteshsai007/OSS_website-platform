begin;
\ir helpers/rbac-fixtures.inc
select plan(36);

insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
select ('aa100000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid,
 '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
 'rbac-' || n || '@example.test', '', now(), '{}', '{}', now(), now()
from generate_series(1,9) n;

insert into public.leadership_assignments (user_id, role_id)
select ('aa100000-0000-0000-0000-' || lpad(v.n::text, 12, '0'))::uuid, r.id
from (values (1,'president'), (2,'vice_president'), (3,'vice_president'), (4,'secretary'),
             (5,'joint_secretary'), (6,'tech_lead'), (7,'faculty_coordinator'), (8,'tech_lead'), (8,'secretary')) v(n,role_key)
join public.roles r on r.key = v.role_key;
insert into public.memberships (user_id, status, started_at)
values ('aa100000-0000-0000-0000-000000000001', 'active', now());
insert into public.projects (id, slug, title, summary, source, visibility)
values ('aa200000-0000-0000-0000-000000000001', 'rbac-project-a', 'Project A', 'Project A', 'approved_external', 'members'),
       ('aa200000-0000-0000-0000-000000000002', 'rbac-project-b', 'Project B', 'Project B', 'approved_external', 'members');
-- A historical override must not elevate an otherwise unprivileged user.
insert into public.user_permissions (user_id, permission_id, effect)
select 'aa100000-0000-0000-0000-000000000007', id, 'grant' from public.permissions where key = 'users.manage';

update auth.users set raw_user_meta_data = '{"role":"president"}'::jsonb where id = 'aa100000-0000-0000-0000-000000000009';
select pg_temp.prepare_rbac_fixture();
set local role authenticated;
select pg_temp.test_set_claims('request.jwt.claims', '{"sub":"aa100000-0000-0000-0000-000000000009","role":"authenticated","aal":"aal2"}', true);
select is(public.current_platform_role(), 'member', 'missing assignment defaults to member despite client metadata');
select ok(not public.has_permission('roles.manage') and not public.has_permission('admin.access'), 'client-controlled role metadata cannot grant access');
select pg_temp.test_set_claims('request.jwt.claims', '{"sub":"aa100000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal2"}', true);
select is(public.current_platform_role(), 'president', 'president role is preserved');
select ok(public.has_permission('roles.manage') and public.has_permission('settings.manage') and public.has_permission('projects.manage'), 'president has role, settings and project permissions');
select throws_ok($$select public.assign_leadership_role('aa100000-0000-0000-0000-000000000001','tech_lead')$$, '42501', 'You cannot assign a leadership role to yourself', 'president cannot self assign');
select throws_ok($$select public.set_user_permission('aa100000-0000-0000-0000-000000000007','users.manage',true)$$, '42501', 'Individual permission overrides are disabled; assign a supported role instead', 'overrides cannot bypass roles');
select lives_ok($$select public.assign_leadership_role('aa100000-0000-0000-0000-000000000009','tech_lead')$$, 'president can appoint another tech lead');

select pg_temp.test_set_claims('request.jwt.claims', '{"sub":"aa100000-0000-0000-0000-000000000002","role":"authenticated","aal":"aal2"}', true);
select is(public.current_platform_role(), 'vice_president', 'first vice president role');
select ok(public.has_permission('events.manage') and public.has_permission('projects.manage') and public.has_permission('recruitment.manage'), 'vice president has operational access');
select ok(not public.has_permission('roles.manage') and not public.has_permission('leadership.assign') and not public.has_permission('settings.manage'), 'vice president cannot manage roles or settings');
select set_config('test.vp_permissions', (select string_agg(key, ',' order by key) from public.permissions where public.has_permission(key)), true);
select throws_ok($$select public.assign_leadership_role('aa100000-0000-0000-0000-000000000009','president')$$, '42501', 'Leadership assignment permission is required', 'vice president cannot assign a role');
select throws_ok($$select public.update_membership_lifecycle_settings(2, array[7])$$, '42501', 'Platform settings permission is required', 'vice president cannot change global membership policy');
select throws_ok($$select public.set_managed_membership_status((select id from public.memberships where user_id = 'aa100000-0000-0000-0000-000000000001'), 'suspended', 'test')$$, '42501', 'A President must change membership status for users with leadership roles', 'vice president cannot demote president via membership workflow');
select throws_ok($$update public.leadership_assignments set revoked_at = now() where user_id = 'aa100000-0000-0000-0000-000000000001'$$, '42501', null, 'direct assignment mutation is blocked');

select pg_temp.test_set_claims('request.jwt.claims', '{"sub":"aa100000-0000-0000-0000-000000000003","role":"authenticated","aal":"aal2"}', true);
select is(public.current_platform_role(), 'vice_president', 'second vice president role');
select is((select string_agg(key, ',' order by key) from public.permissions where public.has_permission(key)), current_setting('test.vp_permissions'), 'both vice presidents have identical permission sets');
select ok(public.has_permission('events.manage') and public.has_permission('projects.manage') and not public.has_permission('leadership.assign'), 'vice presidents share the same permissions');

select pg_temp.test_set_claims('request.jwt.claims', '{"sub":"aa100000-0000-0000-0000-000000000004","role":"authenticated","aal":"aal2"}', true);
select ok(public.has_permission('events.manage') and public.has_permission('announcements.manage') and public.has_permission('recruitment.manage'), 'secretary has operational permissions');
select ok(not public.has_permission('settings.manage') and not public.has_permission('roles.manage') and not public.has_permission('projects.manage'), 'secretary cannot manage global settings, roles or projects');
select pg_temp.test_set_claims('request.jwt.claims', '{"sub":"aa100000-0000-0000-0000-000000000005","role":"authenticated","aal":"aal2"}', true);
select ok(public.has_permission('events.manage') and public.has_permission('announcements.manage'), 'joint secretary assists events and announcements');
select ok(not public.has_permission('roles.manage') and not public.has_permission('settings.manage') and not public.has_permission('projects.manage'), 'joint secretary has no global settings, role or project management');

select pg_temp.test_set_claims('request.jwt.claims', '{"sub":"aa100000-0000-0000-0000-000000000006","role":"authenticated","aal":"aal2"}', true);
select ok(public.has_permission('projects.manage') and public.has_permission('issues.edit_any'), 'tech lead has global project and issue management');
select is((select count(*) from public.projects where slug in ('rbac-project-a','rbac-project-b')), 2::bigint, 'tech lead can view all club projects without project membership');
select lives_ok($$update public.projects set title = 'Managed project' where slug in ('rbac-project-a','rbac-project-b')$$, 'tech lead can manage multiple unrelated projects');
select is((select count(*) from public.projects where slug in ('rbac-project-a','rbac-project-b') and title = 'Managed project'), 2::bigint, 'both unrelated project updates took effect');
select ok(not public.has_permission('roles.manage') and not public.has_permission('events.manage') and not public.has_permission('settings.manage'), 'tech lead lacks administrative operations');
select pg_temp.test_set_claims('request.jwt.claims', '{"sub":"aa100000-0000-0000-0000-000000000008","role":"authenticated","aal":"aal2"}', true);
select is(public.current_platform_role(), 'secretary', 'highest role wins when assignments overlap');
select ok(not public.has_permission('projects.manage') and public.has_permission('events.manage'), 'lower assignments do not augment highest role');

select pg_temp.test_set_claims('request.jwt.claims', '{"sub":"aa100000-0000-0000-0000-000000000007","role":"authenticated","aal":"aal2"}', true);
select is(public.current_platform_role(), 'member', 'unsupported role falls back to member');
select ok(not public.has_permission('users.manage') and not public.has_permission('admin.access'), 'legacy grant cannot elevate unsupported role');
select throws_ok($$insert into public.user_permissions (user_id, permission_id) select auth.uid(), id from public.permissions where key = 'roles.manage'$$, '42501', null, 'member cannot modify permissions directly');
select pg_temp.test_set_claims('request.jwt.claims', '{"sub":"aa100000-0000-0000-0000-000000000009","role":"authenticated","aal":"aal2"}', true);
select is(public.current_platform_role(), 'tech_lead', 'role assignment applies without a new token');

reset role;
select pg_temp.test_set_claims('request.jwt.claims', '{"role":"service_role"}', true);
update public.leadership_assignments set revoked_at = now() where user_id = 'aa100000-0000-0000-0000-000000000009' and revoked_at is null;
set local role authenticated;
select pg_temp.test_set_claims('request.jwt.claims', '{"sub":"aa100000-0000-0000-0000-000000000009","role":"authenticated","aal":"aal2"}', true);
select is(public.current_platform_role(), 'member', 'revocation immediately falls back to member');
select ok(not public.has_permission('projects.manage') and not public.has_permission('admin.access'), 'revocation immediately removes elevated permissions');
select throws_ok($$select * from public.list_admin_users()$$, '42501', 'User governance permission is required', 'member cannot access admin data through an RPC');
reset role;
set local role anon;
select pg_temp.test_set_claims('request.jwt.claims', '{"role":"anon"}', true);
select throws_ok($$select * from public.list_admin_users()$$, '42501', null, 'anonymous callers cannot access admin data');
select * from finish();
rollback;

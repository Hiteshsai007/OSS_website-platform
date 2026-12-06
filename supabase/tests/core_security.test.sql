begin;
\ir helpers/rbac-fixtures.inc

select plan(36);

insert into auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at
) values
  (
    '10000000-0000-0000-0000-000000000001',
    '00000000-0000-0000-0000-000000000000',
    'authenticated', 'authenticated', 'president@example.test',
    crypt('temporary-test-password', gen_salt('bf')), now(),
    '{"provider":"email","providers":["email"]}', '{"full_name":"Test President"}', now(), now()
  ),
  (
    '10000000-0000-0000-0000-000000000002',
    '00000000-0000-0000-0000-000000000000',
    'authenticated', 'authenticated', 'visitor@example.test',
    crypt('temporary-test-password', gen_salt('bf')), now(),
    '{"provider":"email","providers":["email"]}', '{"full_name":"Test Visitor"}', now(), now()
  ),
  (
    '10000000-0000-0000-0000-000000000003',
    '00000000-0000-0000-0000-000000000000',
    'authenticated', 'authenticated', 'member@example.test',
    crypt('temporary-test-password', gen_salt('bf')), now(),
    '{"provider":"email","providers":["email"]}', '{"full_name":"Test Member"}', now(), now()
  );

update public.profiles set profile_visibility = 'private'
where id = '10000000-0000-0000-0000-000000000002';

update public.profiles set profile_visibility = 'members'
where id in ('10000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000003');

insert into public.memberships (user_id, status, started_at, expires_at)
values
  ('10000000-0000-0000-0000-000000000001', 'active', now(), null),
  ('10000000-0000-0000-0000-000000000003', 'expired', now() - interval '2 days', now() - interval '1 day');

insert into public.leadership_assignments (user_id, role_id)
select '10000000-0000-0000-0000-000000000001', id
from public.roles
where key = 'president';

insert into public.projects (
  id, slug, title, summary, description, category, technologies, status,
  visibility, source, repository_url, github_repository_id
) values
  (
    '20000000-0000-0000-0000-000000000001', 'public-project', 'Public project',
    'Public summary', 'Public description', 'web', array['typescript', 'nextjs'],
    'active', 'public', 'github_org', 'https://github.com/example/public-project', 1001
  ),
  (
    '20000000-0000-0000-0000-000000000002', 'registered-project', 'Registered project',
    'Registered summary', 'Registered description', 'tools', array['python'],
    'planning', 'registered', 'approved_external', null, null
  ),
  (
    '20000000-0000-0000-0000-000000000003', 'members-project', 'Members project',
    'Members summary', 'Members description', 'systems', array['rust'],
    'on_hold', 'members', 'approved_external', null, null
  );

insert into public.project_members (project_id, user_id, role)
values (
  '20000000-0000-0000-0000-000000000003',
  '10000000-0000-0000-0000-000000000003',
  'contributor'
);

select ok(
  (select search_document @@ plainto_tsquery('simple', 'typescript')
   from public.projects where slug = 'public-project'),
  'project search vector includes technology metadata'
);

select pg_temp.prepare_rbac_fixture();
set local role authenticated;
select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"10000000-0000-0000-0000-000000000002","role":"authenticated","aal":"aal1"}',
  true
);

select is(
  (select count(*) from public.projects where slug in ('public-project', 'registered-project', 'members-project')),
  2::bigint,
  'authenticated visitor sees public and registered projects only'
);

select is(
  (select count(*) from public.project_members),
  0::bigint,
  'authenticated visitor cannot read another users project membership'
);

reset role;
set local role anon;
select is(
  (select count(*) from public.projects where slug in ('public-project', 'registered-project', 'members-project')),
  1::bigint,
  'anonymous visitor sees public projects only'
);

select throws_ok(
  $$insert into public.projects (slug, title, summary, source)
    values ('unauthorized-project', 'Unauthorized', 'Not allowed', 'approved_external')$$,
  '42501',
  'permission denied for table projects',
  'anonymous visitor cannot create projects'
);

select throws_ok(
  $$select * from public.project_members$$,
  '42501',
  'permission denied for table project_members',
  'anonymous visitor cannot read project memberships'
);

reset role;
set local role authenticated;
select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"10000000-0000-0000-0000-000000000002","role":"authenticated","aal":"aal1"}',
  true
);

select is(
  (select count(*) from public.profiles where id = '10000000-0000-0000-0000-000000000001'),
  0::bigint,
  'non-member cannot read another member-only profile'
);

select is(
  (select count(*) from public.profiles where id = '10000000-0000-0000-0000-000000000002'),
  1::bigint,
  'user can read their own private profile'
);

select is(
  (select count(*) from public.profiles where id = '10000000-0000-0000-0000-000000000003'),
  0::bigint,
  'non-member cannot read a members-only profile'
);

select is(
  public.is_active_member('10000000-0000-0000-0000-000000000001'),
  false,
  'membership helper cannot reveal another user membership'
);

select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"10000000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal1"}',
  true
);

select is(
  (select count(*) from public.profiles where id = '10000000-0000-0000-0000-000000000003'),
  1::bigint,
  'active member can read a members-only profile'
);

select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"10000000-0000-0000-0000-000000000003","role":"authenticated","aal":"aal1"}',
  true
);

select is(
  (select count(*) from public.projects where slug in ('public-project', 'registered-project', 'members-project')),
  3::bigint,
  'project member can see the members-only project'
);

select is(
  (select count(*) from public.project_members),
  1::bigint,
  'project member can read their own project membership'
);

select is(
  (select count(*) from public.profiles where id = '10000000-0000-0000-0000-000000000001'),
  0::bigint,
  'expired member without a grace period cannot read members-only profiles'
);

select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"10000000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal1"}',
  true
);

select is(
  public.has_permission('admin.access'),
  false,
  'privileged permission is denied at assurance level one'
);

select is(
  public.requires_mfa(),
  true,
  'privileged account is required to enroll in MFA'
);

select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"10000000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal2"}',
  true
);

select is(
  public.has_permission('admin.access'),
  true,
  'assigned president receives permissions at assurance level two'
);

select is(
  (select count(*) from public.projects where slug in ('public-project', 'registered-project', 'members-project')),
  3::bigint,
  'project administrator can read projects at assurance level two'
);

select lives_ok(
  $$insert into public.projects (slug, title, summary, source)
    values ('managed-test-project', 'Managed Test Project', 'Created by a project administrator', 'approved_external')$$,
  'project administrator can create approved external projects'
);

select lives_ok(
  $$update public.projects set status = 'archived' where slug = 'managed-test-project'$$,
  'project administrator can archive a project'
);

select throws_ok(
  $$update public.projects set github_stars = 123 where slug = 'public-project'$$,
  '42501',
  'permission denied for table projects',
  'project administrator cannot edit GitHub-synchronized statistics'
);

select throws_ok(
  $$update public.projects set repository_url = 'https://github.com/example/changed'
    where slug = 'public-project'$$,
  '42501',
  'GitHub-managed repository URLs can only be changed by synchronization',
  'project administrator cannot rewrite a GitHub-managed repository URL'
);

select ok(
  not has_table_privilege('authenticated', 'public.projects', 'DELETE'),
  'project administrators cannot permanently delete projects'
);

reset role;
set local role service_role;
select pg_temp.test_set_claims('request.jwt.claims', '{"role":"service_role"}', true);

select lives_ok(
  $$update public.projects
    set repository_url = 'https://github.com/example/synced-project'
    where slug = 'public-project'$$,
  'trusted synchronization can update GitHub-managed repository URLs'
);

reset role;
set local role authenticated;

select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"10000000-0000-0000-0000-000000000002","role":"authenticated","aal":"aal1"}',
  true
);

select is(
  public.requires_mfa(),
  false,
  'unprivileged account is not required to enroll in MFA'
);

select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"10000000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal2"}',
  true
);

select throws_ok(
  $$select public.set_user_permission(
    '10000000-0000-0000-0000-000000000002',
    'users.read',
    true
  )$$, '42501', 'Individual permission overrides are disabled; assign a supported role instead',
  'individual grants cannot bypass role permissions'
);

select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"10000000-0000-0000-0000-000000000002","role":"authenticated","aal":"aal2"}',
  true
);

select is(
  public.has_permission('users.read'),
  false,
  'individual permission grant does not elevate a member'
);

select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"10000000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal2"}',
  true
);

select throws_ok(
  $$select public.set_user_permission(
    '10000000-0000-0000-0000-000000000002',
    'users.read',
    false
  )$$, '42501', 'Individual permission overrides are disabled; assign a supported role instead',
  'individual denies cannot override role permissions'
);

select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"10000000-0000-0000-0000-000000000002","role":"authenticated","aal":"aal2"}',
  true
);

select is(
  public.has_permission('users.read'),
  false,
  'individual permission revocation takes effect'
);

select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"10000000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal2"}',
  true
);

select throws_ok(
  $$select public.set_user_permission(
    auth.uid(),
    'settings.manage',
    true
  )$$,
  '42501',
  'Individual permission overrides are disabled; assign a supported role instead',
  'administrator cannot grant a permission to themselves'
);

select lives_ok(
  $$update public.profiles set display_name = 'Updated Name' where id = '10000000-0000-0000-0000-000000000001'$$,
  'user can update allowed profile fields'
);

select lives_ok(
  $$update public.profiles
    set bio = 'Open-source contributor',
        profile_visibility = 'private',
        leaderboard_visible = false,
        linkedin_url = 'https://www.linkedin.com/in/test-user',
        portfolio_url = 'https://example.test/portfolio',
        skills = array['TypeScript', 'PostgreSQL']
    where id = auth.uid()$$,
  'user can update public profile and privacy preferences'
);

select throws_ok(
  $$update public.profiles set student_verified_at = now() where id = '10000000-0000-0000-0000-000000000001'$$,
  '42501',
  'permission denied for table profiles',
  'user cannot assign student verification'
);

select throws_ok(
  $$insert into public.user_permissions (user_id, permission_id)
    select auth.uid(), id from public.permissions where key = 'settings.manage'$$,
  '42501',
  'permission denied for table user_permissions',
  'user cannot grant a permission to themselves'
);

select throws_ok(
  $$update public.memberships set status = 'approved' where user_id = auth.uid()$$,
  '42501',
  'permission denied for table memberships',
  'user cannot change their own membership status'
);

select throws_ok(
  $$update public.notification_preferences
    set email_enabled = false, in_app_enabled = false
    where user_id = auth.uid() and category = 'security'$$,
  '23514',
  'new row for relation "notification_preferences" violates check constraint "notification_preferences_check"',
  'security notifications cannot be disabled'
);

select * from finish();
rollback;

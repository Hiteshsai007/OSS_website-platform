begin;
\ir helpers/rbac-fixtures.inc

select plan(23);

insert into auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at
) values
  (
    '31000000-0000-0000-0000-000000000001',
    '00000000-0000-0000-0000-000000000000',
    'authenticated', 'authenticated', 'gov-president@example.test',
    crypt('temporary-test-password', gen_salt('bf')), now(),
    '{"provider":"email","providers":["email"]}', '{"full_name":"Gov President"}', now(), now()
  ),
  (
    '31000000-0000-0000-0000-000000000002',
    '00000000-0000-0000-0000-000000000000',
    'authenticated', 'authenticated', 'gov-faculty@example.test',
    crypt('temporary-test-password', gen_salt('bf')), now(),
    '{"provider":"email","providers":["email"]}', '{"full_name":"Gov Faculty"}', now(), now()
  ),
  (
    '31000000-0000-0000-0000-000000000003',
    '00000000-0000-0000-0000-000000000000',
    'authenticated', 'authenticated', 'gov-member@example.test',
    crypt('temporary-test-password', gen_salt('bf')), now(),
    '{"provider":"email","providers":["email"]}', '{"full_name":"Gov Member"}', now(), now()
  ),
  (
    '31000000-0000-0000-0000-000000000004',
    '00000000-0000-0000-0000-000000000000',
    'authenticated', 'authenticated', 'gov-unverified@example.test',
    crypt('temporary-test-password', gen_salt('bf')), null,
    '{"provider":"email","providers":["email"]}', '{"full_name":"Gov Unverified"}', now(), now()
  );

insert into public.leadership_assignments (user_id, role_id)
select '31000000-0000-0000-0000-000000000001', id
from public.roles
where key = 'president';

insert into public.user_permissions (user_id, permission_id, effect)
select '31000000-0000-0000-0000-000000000002', id, 'grant' from public.permissions where key = 'audit.read';
insert into public.user_permissions (user_id, permission_id, effect, revoked_at)
select '31000000-0000-0000-0000-000000000003', id, 'deny', now() from public.permissions where key = 'users.read';

select ok(
  not has_function_privilege('anon', 'public.list_admin_users()', 'EXECUTE'),
  'anonymous visitors cannot call admin user listing'
);

select ok(
  not has_function_privilege('anon', 'public.assign_leadership_role(uuid, text)', 'EXECUTE'),
  'anonymous visitors cannot call leadership assignment'
);

select pg_temp.prepare_rbac_fixture();
set local role authenticated;
select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"31000000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal1"}',
  true
);

select throws_ok(
  $$select * from public.list_admin_users()$$,
  '42501',
  'User governance permission is required',
  'president cannot list users at assurance level one'
);

select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"31000000-0000-0000-0000-000000000003","role":"authenticated","aal":"aal2"}',
  true
);

select throws_ok(
  $$select public.assign_leadership_role('31000000-0000-0000-0000-000000000002', 'faculty_coordinator')$$,
  '42501',
  'Leadership assignment permission is required',
  'unprivileged member cannot assign leadership roles'
);

select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"31000000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal2"}',
  true
);

select ok(
  (select count(*) >= 4 from public.list_admin_users()),
  'president can list user accounts at assurance level two'
);

select is(
  (select cardinality(permissions) from public.list_governance_roles() where role_key = 'faculty_coordinator'),
  0,
  'faculty coordinator starts with no default role permissions'
);

select throws_ok(
  $$select public.assign_leadership_role('31000000-0000-0000-0000-000000000001', 'tech_lead')$$,
  '42501',
  'You cannot assign a leadership role to yourself',
  'president cannot assign a leadership role to themselves'
);

select throws_ok(
  $$select public.assign_leadership_role('31000000-0000-0000-0000-000000000002', 'member')$$,
  '22023',
  'Choose a leadership role; use membership management for club member status',
  'general member role cannot be assigned through leadership governance'
);

select throws_ok(
  $$select public.assign_leadership_role('31000000-0000-0000-0000-000000000004', 'tech_lead')$$,
  '22023',
  'Target user must exist and have a verified email address',
  'unverified users cannot receive leadership designations'
);

select lives_ok(
  $$select public.assign_leadership_role('31000000-0000-0000-0000-000000000002', 'faculty_coordinator')$$,
  'president can assign faculty coordinator role to a verified user'
);

select throws_ok(
  $$select public.assign_leadership_role('31000000-0000-0000-0000-000000000002', 'faculty_coordinator')$$,
  '22023',
  'This user already holds that active leadership role',
  'duplicate active leadership assignments are rejected'
);

select throws_ok(
  $$select public.set_user_permission('31000000-0000-0000-0000-000000000002', 'audit.read', true)$$,
  '42501', 'Individual permission overrides are disabled; assign a supported role instead',
  'overrides cannot grant faculty coordinator elevated permissions'
);

select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"31000000-0000-0000-0000-000000000002","role":"authenticated","aal":"aal2"}',
  true
);

select throws_ok(
  $$select * from public.list_audit_logs(50, 'leadership_assignments')$$,
  '42501', 'Audit-log read permission is required',
  'faculty coordinator cannot view leadership audit logs'
);

select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"31000000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal2"}',
  true
);

select throws_ok(
  $$select public.clear_user_permission_override('31000000-0000-0000-0000-000000000002', 'audit.read')$$,
  '42501', 'Individual permission overrides are retained for audit and cannot be changed',
  'historical overrides remain unchanged'
);

select is((select count(*) from public.list_permission_override_history()), 2::bigint,
  'historical view includes active and revoked overrides');
select is((select count(*) from public.list_permission_override_history() where permission_key = 'users.read' and revoked_at is not null), 1::bigint,
  'historical view identifies revoked overrides');
select is((select count(*) from public.list_permission_override_history() where permission_key = 'audit.read' and effect = 'grant' and revoked_at is null), 1::bigint,
  'rejected clear preserves the existing override');


select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"31000000-0000-0000-0000-000000000002","role":"authenticated","aal":"aal2"}',
  true
);

select throws_ok(
  $$select * from public.list_audit_logs(50, null)$$,
  '42501',
  'Audit-log read permission is required',
  'cleared oversight permission revokes audit log access'
);

select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"31000000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal2"}',
  true
);

select lives_ok(
  $$select public.revoke_leadership_role(assignment_id)
    from public.list_leadership_assignments()
    where user_id = '31000000-0000-0000-0000-000000000002'
      and role_key = 'faculty_coordinator'
      and revoked_at is null$$,
  'president can revoke an active leadership assignment'
);

select is(
  (select count(*) from public.list_leadership_assignments()
   where user_id = '31000000-0000-0000-0000-000000000002'
     and role_key = 'faculty_coordinator'
     and revoked_at is not null),
  1::bigint,
  'revoked leadership assignments remain in historical records'
);

select lives_ok(
  $$select public.assign_leadership_role('31000000-0000-0000-0000-000000000003', 'president')$$,
  'president can appoint another president for handover'
);

select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"31000000-0000-0000-0000-000000000003","role":"authenticated","aal":"aal2"}',
  true
);

select lives_ok(
  $$select public.revoke_leadership_role(assignment_id)
    from public.list_leadership_assignments()
    where user_id = '31000000-0000-0000-0000-000000000001'
      and role_key = 'president'
      and revoked_at is null$$,
  'new president can complete handover by revoking previous president'
);

select throws_ok(
  $$select public.revoke_leadership_role(assignment_id)
    from public.list_leadership_assignments()
    where user_id = '31000000-0000-0000-0000-000000000003'
      and role_key = 'president'
      and revoked_at is null$$,
  '42501',
  'You cannot revoke your own leadership assignment',
  'remaining president cannot revoke themselves'
);

reset role;
select * from finish();
rollback;

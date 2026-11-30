begin;

select plan(20);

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

set local role authenticated;
select set_config(
  'request.jwt.claims',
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

select set_config(
  'request.jwt.claims',
  '{"sub":"10000000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal1"}',
  true
);

select is(
  (select count(*) from public.profiles where id = '10000000-0000-0000-0000-000000000003'),
  1::bigint,
  'active member can read a members-only profile'
);

select set_config(
  'request.jwt.claims',
  '{"sub":"10000000-0000-0000-0000-000000000003","role":"authenticated","aal":"aal1"}',
  true
);

select is(
  (select count(*) from public.profiles where id = '10000000-0000-0000-0000-000000000001'),
  0::bigint,
  'expired member without a grace period cannot read members-only profiles'
);

select set_config(
  'request.jwt.claims',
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

select set_config(
  'request.jwt.claims',
  '{"sub":"10000000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal2"}',
  true
);

select is(
  public.has_permission('admin.access'),
  true,
  'assigned president receives permissions at assurance level two'
);

select set_config(
  'request.jwt.claims',
  '{"sub":"10000000-0000-0000-0000-000000000002","role":"authenticated","aal":"aal1"}',
  true
);

select is(
  public.requires_mfa(),
  false,
  'unprivileged account is not required to enroll in MFA'
);

select set_config(
  'request.jwt.claims',
  '{"sub":"10000000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal2"}',
  true
);

select lives_ok(
  $$select public.set_user_permission(
    '10000000-0000-0000-0000-000000000002',
    'users.read',
    true
  )$$,
  'president can grant an individual permission'
);

select set_config(
  'request.jwt.claims',
  '{"sub":"10000000-0000-0000-0000-000000000002","role":"authenticated","aal":"aal2"}',
  true
);

select is(
  public.has_permission('users.read'),
  true,
  'individual permission grant takes effect'
);

select set_config(
  'request.jwt.claims',
  '{"sub":"10000000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal2"}',
  true
);

select lives_ok(
  $$select public.set_user_permission(
    '10000000-0000-0000-0000-000000000002',
    'users.read',
    false
  )$$,
  'president can revoke an individual permission'
);

select set_config(
  'request.jwt.claims',
  '{"sub":"10000000-0000-0000-0000-000000000002","role":"authenticated","aal":"aal2"}',
  true
);

select is(
  public.has_permission('users.read'),
  false,
  'individual permission revocation takes effect'
);

select set_config(
  'request.jwt.claims',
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
  'Permission change is not authorized',
  'administrator cannot grant a permission to themselves'
);

select lives_ok(
  $$update public.profiles set display_name = 'Updated Name' where id = '10000000-0000-0000-0000-000000000001'$$,
  'user can update allowed profile fields'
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

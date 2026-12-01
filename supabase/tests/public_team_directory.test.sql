begin;

select plan(9);

insert into auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at
) values
  (
    '89200000-0000-0000-0000-000000000001',
    '00000000-0000-0000-0000-000000000000',
    'authenticated', 'authenticated', 'public-president@example.test',
    crypt('temporary-test-password', gen_salt('bf')), now(),
    '{"provider":"email","providers":["email"]}', '{"full_name":"Public President"}', now(), now()
  ),
  (
    '89200000-0000-0000-0000-000000000002',
    '00000000-0000-0000-0000-000000000000',
    'authenticated', 'authenticated', 'private-secretary@example.test',
    crypt('temporary-test-password', gen_salt('bf')), now(),
    '{"provider":"email","providers":["email"]}', '{"full_name":"Private Secretary"}', now(), now()
  ),
  (
    '89200000-0000-0000-0000-000000000003',
    '00000000-0000-0000-0000-000000000000',
    'authenticated', 'authenticated', 'public-member@example.test',
    crypt('temporary-test-password', gen_salt('bf')), now(),
    '{"provider":"email","providers":["email"]}', '{"full_name":"Public Member"}', now(), now()
  ),
  (
    '89200000-0000-0000-0000-000000000004',
    '00000000-0000-0000-0000-000000000000',
    'authenticated', 'authenticated', 'revoked-tech-lead@example.test',
    crypt('temporary-test-password', gen_salt('bf')), now(),
    '{"provider":"email","providers":["email"]}', '{"full_name":"Revoked Tech Lead"}', now(), now()
  );

update public.profiles
set display_name = 'Public President', profile_visibility = 'public'
where id = '89200000-0000-0000-0000-000000000001';

update public.profiles
set display_name = 'Private Secretary', profile_visibility = 'private'
where id = '89200000-0000-0000-0000-000000000002';

update public.profiles
set display_name = 'Public Member', profile_visibility = 'public'
where id = '89200000-0000-0000-0000-000000000003';

update public.profiles
set display_name = 'Revoked Tech Lead', profile_visibility = 'public'
where id = '89200000-0000-0000-0000-000000000004';

insert into public.leadership_assignments (user_id, role_id)
select '89200000-0000-0000-0000-000000000001', id
from public.roles
where key = 'president';

insert into public.leadership_assignments (user_id, role_id)
select '89200000-0000-0000-0000-000000000002', id
from public.roles
where key = 'secretary';

insert into public.leadership_assignments (user_id, role_id)
select '89200000-0000-0000-0000-000000000003', id
from public.roles
where key = 'member';

insert into public.leadership_assignments (user_id, role_id, assigned_at, revoked_at)
select '89200000-0000-0000-0000-000000000004', id, now() - interval '1 day', now()
from public.roles
where key = 'tech_lead';

insert into public.leadership_assignments (user_id, role_id)
select null, id
from public.roles
where key = 'faculty_coordinator';

select ok(
  has_function_privilege('anon', 'public.list_public_team_members()', 'EXECUTE'),
  'anonymous visitors can call the restricted public team function'
);

select ok(
  has_function_privilege('authenticated', 'public.list_public_team_members()', 'EXECUTE'),
  'authenticated users can call the restricted public team function'
);

set local role anon;

select throws_ok(
  $$select * from public.leadership_assignments$$,
  '42501',
  'permission denied for function has_permission',
  'anonymous visitors cannot read leadership assignments directly'
);

select is(
  (select count(*) from public.list_public_team_members()),
  1::bigint,
  'only active leadership assignments with public profiles are listed'
);

select is(
  (select count(*) from public.list_public_team_members() where role_key = 'president' and display_name = 'Public President'),
  1::bigint,
  'public leadership profile and assigned role are included'
);

select is(
  (select count(*) from public.list_public_team_members() where display_name = 'Private Secretary'),
  0::bigint,
  'private profiles are omitted from the public team directory'
);

select is(
  (select count(*) from public.list_public_team_members() where role_key = 'member'),
  0::bigint,
  'general member roles are not presented as leadership'
);

select is(
  (select count(*) from public.list_public_team_members() where display_name = 'Revoked Tech Lead'),
  0::bigint,
  'revoked leadership assignments are omitted'
);

select is(
  (select count(*) from public.list_public_team_members() where role_key = 'faculty_coordinator'),
  0::bigint,
  'unassigned leadership roles are omitted'
);

reset role;
rollback;

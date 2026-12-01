begin;

select plan(9);

insert into auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at
) values
  (
    '89000000-0000-0000-0000-000000000001',
    '00000000-0000-0000-0000-000000000000',
    'authenticated', 'authenticated', 'public-lead@example.test',
    crypt('temporary-test-password', gen_salt('bf')), now(),
    '{"provider":"email","providers":["email"]}', '{"full_name":"Public Lead"}', now(), now()
  ),
  (
    '89000000-0000-0000-0000-000000000002',
    '00000000-0000-0000-0000-000000000000',
    'authenticated', 'authenticated', 'public-maintainer@example.test',
    crypt('temporary-test-password', gen_salt('bf')), now(),
    '{"provider":"email","providers":["email"]}', '{"full_name":"Public Maintainer"}', now(), now()
  ),
  (
    '89000000-0000-0000-0000-000000000003',
    '00000000-0000-0000-0000-000000000000',
    'authenticated', 'authenticated', 'private-maintainer@example.test',
    crypt('temporary-test-password', gen_salt('bf')), now(),
    '{"provider":"email","providers":["email"]}', '{"full_name":"Private Maintainer"}', now(), now()
  ),
  (
    '89000000-0000-0000-0000-000000000004',
    '00000000-0000-0000-0000-000000000000',
    'authenticated', 'authenticated', 'public-contributor@example.test',
    crypt('temporary-test-password', gen_salt('bf')), now(),
    '{"provider":"email","providers":["email"]}', '{"full_name":"Public Contributor"}', now(), now()
  ),
  (
    '89000000-0000-0000-0000-000000000005',
    '00000000-0000-0000-0000-000000000000',
    'authenticated', 'authenticated', 'private-project-lead@example.test',
    crypt('temporary-test-password', gen_salt('bf')), now(),
    '{"provider":"email","providers":["email"]}', '{"full_name":"Private Project Lead"}', now(), now()
  );

update public.profiles
set display_name = 'Public Lead', profile_visibility = 'public'
where id = '89000000-0000-0000-0000-000000000001';

update public.profiles
set display_name = 'Public Maintainer', profile_visibility = 'public'
where id = '89000000-0000-0000-0000-000000000002';

update public.profiles
set display_name = 'Private Maintainer', profile_visibility = 'private'
where id = '89000000-0000-0000-0000-000000000003';

update public.profiles
set display_name = 'Public Contributor', profile_visibility = 'public'
where id = '89000000-0000-0000-0000-000000000004';

update public.profiles
set display_name = 'Private Project Lead', profile_visibility = 'public'
where id = '89000000-0000-0000-0000-000000000005';

insert into public.projects (id, slug, title, summary, category, source, status, visibility)
values
  (
    '89100000-0000-0000-0000-000000000001',
    'public-maintainers-test',
    'Public maintainers test',
    'A public project used to test the maintainer directory.',
    'tools',
    'approved_external',
    'active',
    'public'
  ),
  (
    '89100000-0000-0000-0000-000000000002',
    'private-maintainers-test',
    'Private maintainers test',
    'A members-only project used to test maintainer privacy.',
    'tools',
    'approved_external',
    'active',
    'members'
  );

insert into public.project_members (project_id, user_id, role, status)
values
  (
    '89100000-0000-0000-0000-000000000001',
    '89000000-0000-0000-0000-000000000001',
    'lead',
    'active'
  ),
  (
    '89100000-0000-0000-0000-000000000001',
    '89000000-0000-0000-0000-000000000002',
    'maintainer',
    'active'
  ),
  (
    '89100000-0000-0000-0000-000000000001',
    '89000000-0000-0000-0000-000000000003',
    'maintainer',
    'active'
  ),
  (
    '89100000-0000-0000-0000-000000000001',
    '89000000-0000-0000-0000-000000000004',
    'contributor',
    'active'
  ),
  (
    '89100000-0000-0000-0000-000000000002',
    '89000000-0000-0000-0000-000000000005',
    'lead',
    'active'
  );

select ok(
  has_function_privilege('anon', 'public.list_public_project_maintainers(uuid)', 'EXECUTE'),
  'anonymous visitors can call the restricted public maintainer function'
);

select ok(
  has_function_privilege('authenticated', 'public.list_public_project_maintainers(uuid)', 'EXECUTE'),
  'authenticated users can call the restricted public maintainer function'
);

select ok(
  not has_table_privilege('anon', 'public.project_members', 'SELECT'),
  'anonymous visitors still cannot read project membership rows directly'
);

set local role anon;

select is(
  (select count(*) from public.list_public_project_maintainers('89100000-0000-0000-0000-000000000001')),
  2::bigint,
  'public projects return active leads and maintainers with public profiles only'
);

select is(
  (select count(*) from public.list_public_project_maintainers('89100000-0000-0000-0000-000000000001') where role = 'lead'),
  1::bigint,
  'public project leads are included'
);

select is(
  (select count(*) from public.list_public_project_maintainers('89100000-0000-0000-0000-000000000001') where role = 'maintainer'),
  1::bigint,
  'public project maintainers are included'
);

select is(
  (select count(*) from public.list_public_project_maintainers('89100000-0000-0000-0000-000000000001') where display_name = 'Private Maintainer'),
  0::bigint,
  'members with private profiles are omitted'
);

select is(
  (select count(*) from public.list_public_project_maintainers('89100000-0000-0000-0000-000000000001') where display_name = 'Public Contributor'),
  0::bigint,
  'contributors are not presented as maintainers'
);

select is(
  (select count(*) from public.list_public_project_maintainers('89100000-0000-0000-0000-000000000002')),
  0::bigint,
  'members-only projects do not disclose their maintainers'
);

reset role;
rollback;

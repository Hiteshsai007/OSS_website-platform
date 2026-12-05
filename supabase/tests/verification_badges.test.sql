begin;

select plan(20);

-- =====================================================================
-- Seed test users covering every verification badge combination
-- =====================================================================
insert into auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at
) values
  (
    '87000000-0000-4000-8000-000000000001',
    '00000000-0000-0000-0000-000000000000',
    'authenticated', 'authenticated', 'vb-ext-gh@example.test',
    crypt('temporary-test-password', gen_salt('bf')), now(),
    '{"provider":"email","providers":["email"]}', '{"full_name":"External GitHub Contributor"}', now(), now()
  ),
  (
    '87000000-0000-4000-8000-000000000002',
    '00000000-0000-0000-0000-000000000000',
    'authenticated', 'authenticated', 'vb-active-member@example.test',
    crypt('temporary-test-password', gen_salt('bf')), now(),
    '{"provider":"email","providers":["email"]}', '{"full_name":"Active Member Only"}', now(), now()
  ),
  (
    '87000000-0000-4000-8000-000000000003',
    '00000000-0000-0000-0000-000000000000',
    'authenticated', 'authenticated', 'vb-alumni-gh@example.test',
    crypt('temporary-test-password', gen_salt('bf')), now(),
    '{"provider":"email","providers":["email"]}', '{"full_name":"Alumni GitHub Verified"}', now(), now()
  ),
  (
    '87000000-0000-4000-8000-000000000004',
    '00000000-0000-0000-0000-000000000000',
    'authenticated', 'authenticated', 'vb-transition@example.test',
    crypt('temporary-test-password', gen_salt('bf')), now(),
    '{"provider":"email","providers":["email"]}', '{"full_name":"Transitioning Member"}', now(), now()
  ),
  (
    '87000000-0000-4000-8000-000000000005',
    '00000000-0000-0000-0000-000000000000',
    'authenticated', 'authenticated', 'vb-private-gh@example.test',
    crypt('temporary-test-password', gen_salt('bf')), now(),
    '{"provider":"email","providers":["email"]}', '{"full_name":"Private GitHub User"}', now(), now()
  );

update public.profiles
set display_name = 'External GitHub Contributor', username = 'vb_ext_gh',
    profile_visibility = 'public', account_status = 'active',
    github_verified_at = now() - interval '10 days'
where id = '87000000-0000-4000-8000-000000000001';

update public.profiles
set display_name = 'Active Member Only', username = 'vb_active_member',
    profile_visibility = 'public', account_status = 'active',
    github_verified_at = null
where id = '87000000-0000-4000-8000-000000000002';

update public.profiles
set display_name = 'Alumni GitHub Verified', username = 'vb_alumni_gh',
    profile_visibility = 'public', account_status = 'active',
    github_verified_at = now() - interval '30 days'
where id = '87000000-0000-4000-8000-000000000003';

update public.profiles
set display_name = 'Transitioning Member', username = 'vb_transition',
    profile_visibility = 'public', account_status = 'active',
    github_verified_at = now() - interval '20 days'
where id = '87000000-0000-4000-8000-000000000004';

update public.profiles
set display_name = 'Private GitHub User', username = 'vb_private_gh',
    profile_visibility = 'private', account_status = 'active',
    github_verified_at = now() - interval '5 days'
where id = '87000000-0000-4000-8000-000000000005';

-- Link GitHub accounts for external contributor, alumni, transitioning member, and private user
insert into public.github_accounts (
  user_id, github_account_id, username, profile_url, verified_at, disconnected_at
) values
  ('87000000-0000-4000-8000-000000000001', 87000001, 'ext-gh-handle', 'https://github.com/ext-gh-handle', now() - interval '10 days', null),
  ('87000000-0000-4000-8000-000000000003', 87000003, 'alumni-gh-handle', 'https://github.com/alumni-gh-handle', now() - interval '30 days', null),
  ('87000000-0000-4000-8000-000000000004', 87000004, 'transition-gh-handle', 'https://github.com/transition-gh-handle', now() - interval '20 days', null),
  ('87000000-0000-4000-8000-000000000005', 87000005, 'secret-private-gh', 'https://github.com/secret-private-gh', now() - interval '5 days', null);

-- Seed memberships: active (no GH), alumni (with GH), active transitioning (with GH)
insert into public.memberships (user_id, status, started_at, expires_at) values
  ('87000000-0000-4000-8000-000000000002', 'active', now() - interval '30 days', now() + interval '180 days'),
  ('87000000-0000-4000-8000-000000000003', 'alumni', now() - interval '400 days', now() - interval '30 days'),
  ('87000000-0000-4000-8000-000000000004', 'active', now() - interval '30 days', now() + interval '180 days');

-- Seed public project & project_members
insert into public.projects (
  id, slug, title, summary, description, category, status, visibility, source,
  repository_url, github_repository_id
) values (
  '87100000-0000-4000-8000-000000000001',
  'vb-test-project',
  'Verification Badges Test Project',
  'Public test project for contributor verification badges.',
  'Public test project for verifying independent badges on project contributor listings.',
  'developer_tools',
  'active',
  'public',
  'github_org',
  'https://github.com/oss-club/vb-test-project',
  87100001
);

insert into public.project_members (project_id, user_id, role, status) values
  ('87100000-0000-4000-8000-000000000001', '87000000-0000-4000-8000-000000000002', 'lead', 'active'),
  ('87100000-0000-4000-8000-000000000001', '87000000-0000-4000-8000-000000000001', 'contributor', 'active'),
  ('87100000-0000-4000-8000-000000000001', '87000000-0000-4000-8000-000000000003', 'maintainer', 'active'),
  ('87100000-0000-4000-8000-000000000001', '87000000-0000-4000-8000-000000000005', 'contributor', 'active');

-- =====================================================================
-- 1. Independent badge resolution for anon callers
-- =====================================================================
set local role anon;
select set_config('request.jwt.claims', '{}', true);

select is(
  (
    select github_verified::text || ':' || membership_badge || ':' || coalesce(github_username, '')
    from public.get_public_verification_badges(array['87000000-0000-4000-8000-000000000001'::uuid])
  ),
  'true:none:ext-gh-handle',
  'external GitHub-verified contributor has github_verified=true and membership_badge=none'
);

select is(
  (
    select github_verified::text || ':' || membership_badge || ':' || coalesce(github_username, '')
    from public.get_public_verification_badges(array['87000000-0000-4000-8000-000000000002'::uuid])
  ),
  'false:member:',
  'active club member without GitHub has github_verified=false and membership_badge=member'
);

select is(
  (
    select github_verified::text || ':' || membership_badge || ':' || coalesce(github_username, '')
    from public.get_public_verification_badges(array['87000000-0000-4000-8000-000000000003'::uuid])
  ),
  'true:alumni:alumni-gh-handle',
  'alumni with GitHub retains github_verified=true and displays membership_badge=alumni'
);

select is(
  (
    select github_verified::text || ':' || membership_badge
    from public.get_public_verification_badges(array['87000000-0000-4000-8000-000000000004'::uuid])
  ),
  'true:member',
  'active member with GitHub displays both github_verified=true and membership_badge=member'
);

select is(
  (
    select github_verified::text || ':' || coalesce(github_username, 'REDACTED')
    from public.get_public_verification_badges(array['87000000-0000-4000-8000-000000000005'::uuid])
  ),
  'true:REDACTED',
  'private profile never leaks github_username on get_public_verification_badges while keeping github_verified accurate'
);

-- Project contributors RPC returns leads, maintainers, and contributors with independent badges and omits private profiles
select is(
  (
    select array_agg(user_id order by case role when 'lead' then 0 when 'maintainer' then 1 else 2 end)
    from public.list_public_project_contributors('87100000-0000-4000-8000-000000000001')
  ),
  array[
    '87000000-0000-4000-8000-000000000002'::uuid,
    '87000000-0000-4000-8000-000000000003'::uuid,
    '87000000-0000-4000-8000-000000000001'::uuid
  ],
  'list_public_project_contributors returns lead, maintainer, and contributor and excludes private profile'
);

select is(
  (
    select github_verified::text || ':' || membership_badge
    from public.list_public_project_contributors('87100000-0000-4000-8000-000000000001')
    where user_id = '87000000-0000-4000-8000-000000000001'
  ),
  'true:none',
  'project contributor listing displays independent GitHub Verified badge for external contributor'
);

select is(
  (
    select github_verified::text || ':' || membership_badge
    from public.list_public_project_contributors('87100000-0000-4000-8000-000000000001')
    where user_id = '87000000-0000-4000-8000-000000000003'
  ),
  'true:alumni',
  'project contributor listing displays Alumni and GitHub Verified for alumni maintainer'
);

-- =====================================================================
-- 2. Immediate deactivation on EXPIRED transition (even with grace_until)
-- =====================================================================
reset role;
update public.memberships
set status = 'expired',
    expires_at = now() - interval '1 day',
    grace_until = now() + interval '7 days'
where user_id = '87000000-0000-4000-8000-000000000004';

set local role anon;
select set_config('request.jwt.claims', '{}', true);

select is(
  (
    select github_verified::text || ':' || membership_badge
    from public.get_public_verification_badges(array['87000000-0000-4000-8000-000000000004'::uuid])
  ),
  'true:none',
  'expired membership immediately removes active member badge while keeping GitHub Verified'
);

select is(
  (select is_active_club_member from public.get_contributor_public_profile('vb_transition')),
  false,
  'get_contributor_public_profile immediately returns is_active_club_member=false when membership is expired'
);

select is(
  (
    select is_oss_club_member
    from public.list_community_member_directory(null, null, 'all', 50, 0)
    where user_id = '87000000-0000-4000-8000-000000000004'
  ),
  false,
  'list_community_member_directory immediately returns is_oss_club_member=false when membership is expired'
);

-- =====================================================================
-- 3. Immediate deactivation on SUSPENDED transition + zero public leak
-- =====================================================================
reset role;
update public.memberships
set status = 'suspended',
    expires_at = now() + interval '180 days',
    grace_until = null
where user_id = '87000000-0000-4000-8000-000000000004';

set local role anon;
select set_config('request.jwt.claims', '{}', true);

select is(
  (
    select github_verified::text || ':' || membership_badge
    from public.get_public_verification_badges(array['87000000-0000-4000-8000-000000000004'::uuid])
  ),
  'true:none',
  'suspended membership collapses to membership_badge=none (never leaking suspended) while keeping GitHub Verified'
);

select is(
  position('suspended' in (select row_to_json(r)::text from public.get_public_verification_badges(array['87000000-0000-4000-8000-000000000004'::uuid]) r)),
  0,
  'public verification badge payload never contains the string suspended'
);

select is(
  (select is_active_club_member from public.get_contributor_public_profile('vb_transition')),
  false,
  'get_contributor_public_profile returns is_active_club_member=false for suspended membership'
);

-- =====================================================================
-- 4. Immediate deactivation on REVOKED transition + zero public leak
-- =====================================================================
reset role;
update public.memberships
set status = 'revoked'
where user_id = '87000000-0000-4000-8000-000000000004';

set local role anon;
select set_config('request.jwt.claims', '{}', true);

select is(
  (
    select github_verified::text || ':' || membership_badge
    from public.get_public_verification_badges(array['87000000-0000-4000-8000-000000000004'::uuid])
  ),
  'true:none',
  'revoked membership collapses to membership_badge=none (never leaking revoked) while keeping GitHub Verified'
);

select is(
  position('revoked' in (select row_to_json(r)::text from public.get_public_verification_badges(array['87000000-0000-4000-8000-000000000004'::uuid]) r)),
  0,
  'public verification badge payload never contains the string revoked'
);

-- =====================================================================
-- 5. Active membership whose expires_at timestamp is already in the past
-- =====================================================================
reset role;
update public.memberships
set status = 'active',
    expires_at = now() - interval '1 minute'
where user_id = '87000000-0000-4000-8000-000000000004';

set local role anon;
select set_config('request.jwt.claims', '{}', true);

select is(
  (
    select membership_badge
    from public.get_public_verification_badges(array['87000000-0000-4000-8000-000000000004'::uuid])
  ),
  'none',
  'active membership past expires_at immediately stops showing active member badge'
);

-- =====================================================================
-- 6. Privilege hygiene on internal helpers and public RPCs
-- =====================================================================
select ok(
  not has_function_privilege('anon', 'public.internal_resolve_public_membership_badge(uuid)', 'execute')
  and not has_function_privilege('authenticated', 'public.internal_resolve_public_membership_badge(uuid)', 'execute')
  and not has_function_privilege('anon', 'public.internal_is_github_verified(uuid)', 'execute')
  and not has_function_privilege('authenticated', 'public.internal_is_github_verified(uuid)', 'execute'),
  'internal verification badge helpers are not directly executable by anon or authenticated'
);

select ok(
  has_function_privilege('anon', 'public.get_public_verification_badges(uuid[])', 'execute')
  and has_function_privilege('authenticated', 'public.get_public_verification_badges(uuid[])', 'execute'),
  'anon and authenticated can execute get_public_verification_badges'
);

select ok(
  has_function_privilege('anon', 'public.list_public_project_contributors(uuid)', 'execute')
  and has_function_privilege('authenticated', 'public.list_public_project_contributors(uuid)', 'execute'),
  'anon and authenticated can execute list_public_project_contributors'
);

select * from finish();
rollback;

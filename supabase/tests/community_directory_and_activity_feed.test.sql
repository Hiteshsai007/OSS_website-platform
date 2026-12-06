begin;
\ir helpers/rbac-fixtures.inc

select plan(35);

-- =====================================================================
-- Seed test users covering all directory/feed visibility & moderation tiers
-- =====================================================================
insert into auth.users (
  id, instance_id, aud, role, email, phone, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at
) values
  (
    '80000000-0000-4000-8000-000000000001',
    '00000000-0000-0000-0000-000000000000',
    'authenticated', 'authenticated', 'dir-mod@example.test', '+919000000101',
    crypt('temporary-test-password', gen_salt('bf')), now(),
    '{"provider":"email","providers":["email"]}', '{"full_name":"Directory Moderator"}', now(), now()
  ),
  (
    '80000000-0000-4000-8000-000000000002',
    '00000000-0000-0000-0000-000000000000',
    'authenticated', 'authenticated', 'ada-secret-email@example.test', '+919888888802',
    crypt('temporary-test-password', gen_salt('bf')), now(),
    '{"provider":"email","providers":["email"]}', '{"full_name":"Ada PublicMember"}', now(), now()
  ),
  (
    '80000000-0000-4000-8000-000000000003',
    '00000000-0000-0000-0000-000000000000',
    'authenticated', 'authenticated', 'nadia-alumni@example.test', null,
    crypt('temporary-test-password', gen_salt('bf')), now(),
    '{"provider":"email","providers":["email"]}', '{"full_name":"Nadia Alumni"}', now(), now()
  ),
  (
    '80000000-0000-4000-8000-000000000004',
    '00000000-0000-0000-0000-000000000000',
    'authenticated', 'authenticated', 'grace-members@example.test', null,
    crypt('temporary-test-password', gen_salt('bf')), now(),
    '{"provider":"email","providers":["email"]}', '{"full_name":"Grace MembersOnly"}', now(), now()
  ),
  (
    '80000000-0000-4000-8000-000000000005',
    '00000000-0000-0000-0000-000000000000',
    'authenticated', 'authenticated', 'linus-private@example.test', null,
    crypt('temporary-test-password', gen_salt('bf')), now(),
    '{"provider":"email","providers":["email"]}', '{"full_name":"Linus Private"}', now(), now()
  ),
  (
    '80000000-0000-4000-8000-000000000006',
    '00000000-0000-0000-0000-000000000000',
    'authenticated', 'authenticated', 'maya-limited@example.test', null,
    crypt('temporary-test-password', gen_salt('bf')), now(),
    '{"provider":"email","providers":["email"]}', '{"full_name":"Maya Limited"}', now(), now()
  ),
  (
    '80000000-0000-4000-8000-000000000007',
    '00000000-0000-0000-0000-000000000000',
    'authenticated', 'authenticated', 'omar-hidden@example.test', null,
    crypt('temporary-test-password', gen_salt('bf')), now(),
    '{"provider":"email","providers":["email"]}', '{"full_name":"Omar Hidden"}', now(), now()
  ),
  (
    '80000000-0000-4000-8000-000000000008',
    '00000000-0000-0000-0000-000000000000',
    'authenticated', 'authenticated', 'priya-suppressed@example.test', null,
    crypt('temporary-test-password', gen_salt('bf')), now(),
    '{"provider":"email","providers":["email"]}', '{"full_name":"Priya Suppressed"}', now(), now()
  ),
  (
    '80000000-0000-4000-8000-000000000009',
    '00000000-0000-0000-0000-000000000000',
    'authenticated', 'authenticated', 'ravi-redacted@example.test', null,
    crypt('temporary-test-password', gen_salt('bf')), now(),
    '{"provider":"email","providers":["email"]}', '{"full_name":"Ravi Redacted"}', now(), now()
  ),
  (
    '80000000-0000-4000-8000-000000000010',
    '00000000-0000-0000-0000-000000000000',
    'authenticated', 'authenticated', 'zara-suspended@example.test', null,
    crypt('temporary-test-password', gen_salt('bf')), now(),
    '{"provider":"email","providers":["email"]}', '{"full_name":"Zara Suspended"}', now(), now()
  ),
  (
    '80000000-0000-4000-8000-000000000011',
    '00000000-0000-0000-0000-000000000000',
    'authenticated', 'authenticated', 'reg-viewer@example.test', null,
    crypt('temporary-test-password', gen_salt('bf')), now(),
    '{"provider":"email","providers":["email"]}', '{"full_name":"Reg Viewer"}', now(), now()
  ),
  (
    '80000000-0000-4000-8000-000000000012',
    '00000000-0000-0000-0000-000000000000',
    'authenticated', 'authenticated', 'unconfirmed-viewer@example.test', null,
    crypt('temporary-test-password', gen_salt('bf')), null,
    '{"provider":"email","providers":["email"]}', '{"full_name":"Unconfirmed Viewer"}', now(), now()
  ),
  (
    '80000000-0000-4000-8000-000000000013',
    '00000000-0000-0000-0000-000000000000',
    'authenticated', 'authenticated', 'member-viewer@example.test', null,
    crypt('temporary-test-password', gen_salt('bf')), now(),
    '{"provider":"email","providers":["email"]}', '{"full_name":"Active Member Viewer"}', now(), now()
  ),
  (
    '80000000-0000-4000-8000-000000000014',
    '00000000-0000-0000-0000-000000000000',
    'authenticated', 'authenticated', 'team-viewer@example.test', null,
    crypt('temporary-test-password', gen_salt('bf')), now(),
    '{"provider":"email","providers":["email"]}', '{"full_name":"Project Team Viewer"}', now(), now()
  );

-- Configure profiles
update public.profiles
set display_name = 'Directory Moderator',
    username = 'dir_mod',
    profile_visibility = 'private',
    account_status = 'active'
where id = '80000000-0000-4000-8000-000000000001';

update public.profiles
set display_name = 'Ada PublicMember',
    username = 'ada_dir_pub',
    bio = 'Systems contributor maintaining Rust CLI tooling.',
    skills = array['Rust', 'PostgreSQL'],
    profile_visibility = 'public',
    account_status = 'active',
    github_verified_at = now()
where id = '80000000-0000-4000-8000-000000000002';

update public.profiles
set display_name = 'Nadia Alumni',
    username = 'nadia_dir_alumni',
    bio = 'Former OSS Club lead and mentor.',
    skills = array['TypeScript', 'Rust'],
    profile_visibility = 'public',
    account_status = 'active'
where id = '80000000-0000-4000-8000-000000000003';

update public.profiles
set display_name = 'Grace MembersOnly',
    username = 'grace_dir_members',
    bio = 'Cloud infrastructure maintainer.',
    skills = array['Kubernetes'],
    profile_visibility = 'members',
    account_status = 'active'
where id = '80000000-0000-4000-8000-000000000004';

update public.profiles
set display_name = 'Linus Private',
    username = 'linus_dir_private',
    bio = 'Private bio never exposed.',
    skills = array['SecretPrivateSkill'],
    profile_visibility = 'private',
    account_status = 'active'
where id = '80000000-0000-4000-8000-000000000005';

update public.profiles
set display_name = 'Maya Limited',
    username = 'maya_dir_limited',
    bio = 'Temporarily restricted to members only.',
    skills = array['LimitedSkill'],
    profile_visibility = 'public',
    account_status = 'active'
where id = '80000000-0000-4000-8000-000000000006';

update public.profiles
set display_name = 'Omar Hidden',
    username = 'omar_dir_hidden',
    bio = 'Profile hidden by moderation.',
    skills = array['HiddenSkill'],
    profile_visibility = 'public',
    account_status = 'active'
where id = '80000000-0000-4000-8000-000000000007';

update public.profiles
set display_name = 'Priya Suppressed',
    username = 'priya_dir_suppressed',
    bio = 'Suppressed from directory.',
    skills = array['SuppressedSkill'],
    profile_visibility = 'public',
    account_status = 'active'
where id = '80000000-0000-4000-8000-000000000008';

update public.profiles
set display_name = 'Ravi Redacted',
    username = 'ravi_dir_redacted',
    bio = 'SecretRedactedBioToken',
    avatar_url = 'https://cdn.example.org/redacted-avatar.png',
    skills = array['RedactedSkillToken'],
    profile_visibility = 'public',
    account_status = 'active'
where id = '80000000-0000-4000-8000-000000000009';

update public.profiles
set display_name = 'Zara Suspended',
    username = 'zara_dir_suspended',
    bio = 'Suspended account.',
    skills = array['SuspendedSkill'],
    profile_visibility = 'public',
    account_status = 'suspended'
where id = '80000000-0000-4000-8000-000000000010';

update public.profiles
set profile_visibility = 'private', account_status = 'active'
where id in (
  '80000000-0000-4000-8000-000000000011',
  '80000000-0000-4000-8000-000000000012',
  '80000000-0000-4000-8000-000000000013',
  '80000000-0000-4000-8000-000000000014'
);

-- Seed memberships & moderator role
insert into public.memberships (user_id, status, started_at, expires_at) values
  ('80000000-0000-4000-8000-000000000001', 'active', now() - interval '30 days', now() + interval '180 days'),
  ('80000000-0000-4000-8000-000000000002', 'active', now() - interval '30 days', now() + interval '180 days'),
  ('80000000-0000-4000-8000-000000000003', 'alumni', now() - interval '400 days', now() - interval '30 days'),
  ('80000000-0000-4000-8000-000000000004', 'active', now() - interval '30 days', now() + interval '180 days'),
  ('80000000-0000-4000-8000-000000000005', 'active', now() - interval '30 days', now() + interval '180 days'),
  ('80000000-0000-4000-8000-000000000013', 'active', now() - interval '30 days', now() + interval '180 days');

insert into public.leadership_assignments (user_id, role_id)
values (
  '80000000-0000-4000-8000-000000000001',
  (select id from public.roles where key = 'president')
);

-- Seed active GitHub account for Ada
insert into public.github_accounts (
  user_id, github_account_id, username, profile_url, verified_at
) values (
  '80000000-0000-4000-8000-000000000002',
  80000002,
  'ada-github-handle',
  'https://github.com/ada-github-handle',
  now()
);

-- Seed active moderation restrictions: limit_to_members, hide_profile, redact_fields
-- (suppress_directory is applied below via the supported apply_profile_moderation_action RPC)
insert into public.profile_moderation_actions (
  id, target_user_id, action_type, redacted_fields, reason, user_notice, moderator_id
) values
  (
    '81000000-0000-4000-8000-000000000001',
    '80000000-0000-4000-8000-000000000006',
    'limit_to_members', '{}'::text[],
    'Limited to club members pending profile review.',
    'Your profile is temporarily visible to club members only.',
    '80000000-0000-4000-8000-000000000001'
  ),
  (
    '81000000-0000-4000-8000-000000000002',
    '80000000-0000-4000-8000-000000000007',
    'hide_profile', '{}'::text[],
    'Hidden profile due to code of conduct violation.',
    'Your profile has been temporarily hidden.',
    '80000000-0000-4000-8000-000000000001'
  ),
  (
    '81000000-0000-4000-8000-000000000004',
    '80000000-0000-4000-8000-000000000009',
    'redact_fields', array['bio', 'skills', 'avatar']::text[],
    'Redacted promotional bio, skills, and avatar.',
    'Selected profile fields were redacted pending cleanup.',
    '80000000-0000-4000-8000-000000000001'
  );

insert into public.profile_visibility_restrictions (
  user_id, moderation_action_id, restriction_type, redacted_fields, status
) values
  (
    '80000000-0000-4000-8000-000000000006',
    '81000000-0000-4000-8000-000000000001',
    'limit_to_members', '{}'::text[], 'active'
  ),
  (
    '80000000-0000-4000-8000-000000000007',
    '81000000-0000-4000-8000-000000000002',
    'hide_profile', '{}'::text[], 'active'
  ),
  (
    '80000000-0000-4000-8000-000000000009',
    '81000000-0000-4000-8000-000000000004',
    'redact_fields', array['bio', 'skills', 'avatar']::text[], 'active'
  );

-- Seed community posts across public, registered, members, and collaboration channels
insert into public.community_posts (
  id, channel_id, author_id, post_type, title, body_markdown, moderation_status, created_at
) values
  (
    '82000000-0000-4000-8000-000000000001',
    (select id from public.community_channels where slug = 'welcome'),
    '80000000-0000-4000-8000-000000000002',
    'discussion',
    'Public Welcome Thread',
    'Welcome to the open-source club community.',
    'visible',
    now() - interval '50 minutes'
  ),
  (
    '82000000-0000-4000-8000-000000000002',
    (select id from public.community_channels where slug = 'welcome'),
    '80000000-0000-4000-8000-000000000002',
    'discussion',
    'Hidden Moderation Thread',
    'This thread was hidden by moderation.',
    'hidden',
    now() - interval '45 minutes'
  ),
  (
    '82000000-0000-4000-8000-000000000003',
    (select id from public.community_channels where slug = 'contributors'),
    '80000000-0000-4000-8000-000000000005',
    'discussion',
    'Registered Contributor Sync',
    'Planning next sprint issues with private author.',
    'visible',
    now() - interval '40 minutes'
  ),
  (
    '82000000-0000-4000-8000-000000000004',
    (select id from public.community_channels where slug = 'members-lounge'),
    '80000000-0000-4000-8000-000000000004',
    'discussion',
    'Members Lounge Retreat',
    'Internal planning for active OSS Club members.',
    'visible',
    now() - interval '35 minutes'
  ),
  (
    '82000000-0000-4000-8000-000000000005',
    (select id from public.community_channels where slug = 'collaboration'),
    '80000000-0000-4000-8000-000000000002',
    'discussion',
    'Seeking Rust CLI Co-Maintainers',
    'Looking for two contributors to pair on release tooling.',
    'visible',
    now() - interval '30 minutes'
  );

-- Seed projects across public, registered, members (private team), and archived
insert into public.projects (
  id, slug, title, summary, description, category, technologies, status, visibility,
  source, repository_url, github_repository_id, created_at
) values
  (
    '83000000-0000-4000-8000-000000000001',
    'dir-public-project',
    'Public OSS Toolkit',
    'Public developer toolkit for club workshops.',
    'Public project details.',
    'tooling',
    array['Rust'],
    'active',
    'public',
    'github_org',
    'https://github.com/oss-club/dir-public-project',
    83000001,
    now() - interval '25 minutes'
  ),
  (
    '83000000-0000-4000-8000-000000000002',
    'dir-registered-project',
    'Registered Contributor Sandbox',
    'Sandbox for verified registered contributors.',
    'Registered project details.',
    'web',
    array['TypeScript'],
    'active',
    'registered',
    'github_org',
    'https://github.com/oss-club/dir-registered-project',
    83000002,
    now() - interval '20 minutes'
  ),
  (
    '83000000-0000-4000-8000-000000000003',
    'dir-private-team-project',
    'Confidential Project Team Alpha',
    'Only visible to active members of this project team.',
    'Confidential project details.',
    'infra',
    array['Go'],
    'active',
    'members',
    'github_org',
    'https://github.com/oss-club/dir-private-team-project',
    83000003,
    now() - interval '15 minutes'
  ),
  (
    '83000000-0000-4000-8000-000000000004',
    'dir-archived-project',
    'Archived Legacy Project',
    'Archived projects do not appear in activity feed.',
    'Archived.',
    'other',
    array['C'],
    'archived',
    'public',
    'github_org',
    'https://github.com/oss-club/dir-archived-project',
    83000004,
    now() - interval '10 minutes'
  );

insert into public.project_members (project_id, user_id, role, status) values
  (
    '83000000-0000-4000-8000-000000000003',
    '80000000-0000-4000-8000-000000000014',
    'maintainer',
    'active'
  );

-- Seed achievement definition & user milestones
insert into public.achievement_definitions (
  id, slug, title, description, category, award_source, criteria_summary,
  badge_icon, badge_tone, default_visibility, is_active
) values (
  '84000000-0000-4000-8000-000000000001',
  'dir-first-release-milestone',
  'First Release Milestone',
  'Shipped a production release for an OSS Club repository.',
  'milestone',
  'manual',
  'Verified release tag merged and deployed.',
  'trophy',
  'success',
  'public',
  true
);

insert into public.user_achievements (
  id, achievement_id, user_id, award_source, awarded_at, description,
  visibility, issuer_id, issuer_label, status, revoked_at, revocation_reason
) values
  (
    '85000000-0000-4000-8000-000000000001',
    '84000000-0000-4000-8000-000000000001',
    '80000000-0000-4000-8000-000000000002',
    'manual',
    now() - interval '9 minutes',
    'Ada shipped v1.0 of the public CLI.',
    'public',
    '80000000-0000-4000-8000-000000000001',
    'OSS Club Leadership',
    'active',
    null,
    null
  ),
  (
    '85000000-0000-4000-8000-000000000002',
    '84000000-0000-4000-8000-000000000001',
    '80000000-0000-4000-8000-000000000004',
    'manual',
    now() - interval '8 minutes',
    'Grace completed the members-only cluster migration.',
    'members',
    '80000000-0000-4000-8000-000000000001',
    'OSS Club Leadership',
    'active',
    null,
    null
  ),
  (
    '85000000-0000-4000-8000-000000000003',
    '84000000-0000-4000-8000-000000000001',
    '80000000-0000-4000-8000-000000000005',
    'manual',
    now() - interval '7 minutes',
    'Milestone for private profile must never leak.',
    'public',
    '80000000-0000-4000-8000-000000000001',
    'OSS Club Leadership',
    'active',
    null,
    null
  ),
  (
    '85000000-0000-4000-8000-000000000004',
    '84000000-0000-4000-8000-000000000001',
    '80000000-0000-4000-8000-000000000003',
    'manual',
    now() - interval '6 minutes',
    'Revoked milestone must never appear.',
    'public',
    '80000000-0000-4000-8000-000000000001',
    'OSS Club Leadership',
    'revoked',
    now() - interval '5 minutes',
    'Issued in error'
  ),
  (
    '85000000-0000-4000-8000-000000000005',
    '84000000-0000-4000-8000-000000000001',
    '80000000-0000-4000-8000-000000000008',
    'manual',
    now() - interval '4 minutes',
    'Suppressed account milestone must never appear.',
    'public',
    '80000000-0000-4000-8000-000000000001',
    'OSS Club Leadership',
    'active',
    null,
    null
  );

-- =====================================================================
-- 1. Seeded collaboration channel & suppress_directory moderation RPC flow
-- =====================================================================
select ok(
  exists (
    select 1 from public.community_channels
    where slug = 'collaboration' and visibility = 'public' and is_archived = false
  ),
  'collaboration channel is seeded as public and active'
);

select pg_temp.prepare_rbac_fixture();
set local role authenticated;
select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"80000000-0000-4000-8000-000000000001","role":"authenticated","aal":"aal2"}',
  true
);

select ok(
  public.apply_profile_moderation_action(
    '80000000-0000-4000-8000-000000000008',
    'suppress_directory',
    'Suppressed from community directory listings pending review.',
    'Your profile is temporarily suppressed from the community directory.',
    null,
    '{}'::text[],
    48
  ) is not null,
  'apply_profile_moderation_action creates a suppress_directory restriction end-to-end'
);

-- =====================================================================
-- 2. Anonymous Member Directory visibility & redaction tests
-- =====================================================================
reset role;
set local role anon;
select pg_temp.test_set_claims('request.jwt.claims', '{}', true);

select is(
  (
    select array_agg(user_id order by user_id)
    from public.list_community_member_directory(null, null, 'all', 50, 0)
    where user_id::text like '80000000-0000-4000-8000-%'
  ),
  array[
    '80000000-0000-4000-8000-000000000002'::uuid,
    '80000000-0000-4000-8000-000000000003'::uuid,
    '80000000-0000-4000-8000-000000000009'::uuid
  ],
  'anon directory lists only active public unrestricted profiles (excludes members-only, private, limit_to_members, hide_profile, suppress_directory, suspended)'
);

select is(
  (
    select bio is null and avatar_url is null and cardinality(skills) = 0
    from public.list_community_member_directory(null, null, 'all', 50, 0)
    where user_id = '80000000-0000-4000-8000-000000000009'
  ),
  true,
  'redacted bio, avatar, and skills are stripped from directory output'
);

select is(
  (
    select count(*)::int
    from public.list_community_member_directory('SecretRedactedBioToken', null, 'all', 50, 0)
  ),
  0,
  'search query cannot infer or match redacted bio text'
);

select is(
  (
    select count(*)::int
    from public.list_community_member_directory(null, 'RedactedSkillToken', 'all', 50, 0)
  ),
  0,
  'skill filter cannot infer or match redacted skills'
);

select is(
  (
    select count(*)::int
    from public.list_community_directory_skills(60)
    where skill in ('Kubernetes', 'SecretPrivateSkill', 'LimitedSkill', 'HiddenSkill', 'SuppressedSkill', 'RedactedSkillToken', 'SuspendedSkill')
  ),
  0,
  'anon directory skills facet never leaks members-only, private, restricted, suppressed, redacted, or suspended skills'
);

select is(
  (
    select count(*)::int
    from public.list_community_member_directory(null, null, 'oss_member', 50, 0)
    where user_id = '80000000-0000-4000-8000-000000000002'
  ),
  1,
  'oss_member badge filter returns public active OSS Club member'
);

select is(
  (
    select count(*)::int
    from public.list_community_member_directory(null, null, 'alumni', 50, 0)
    where user_id = '80000000-0000-4000-8000-000000000003'
  ),
  1,
  'alumni badge filter returns public alumni profile'
);

select is(
  (
    select count(*)::int
    from public.list_community_member_directory(null, null, 'github_verified', 50, 0)
    where user_id = '80000000-0000-4000-8000-000000000002'
  ),
  1,
  'github_verified badge filter returns verified GitHub contributor'
);

select is(
  (
    select count(*)::int
    from public.list_community_member_directory(null, 'Rust', 'all', 50, 0)
    where user_id::text like '80000000-0000-4000-8000-%'
  ),
  2,
  'skill filter matches public contributors with Rust skill'
);

select is(
  (
    select count(*)::int
    from public.list_community_member_directory('ada-github-handle', null, 'all', 50, 0)
    where user_id = '80000000-0000-4000-8000-000000000002'
  ),
  1,
  'search query matches public GitHub handle'
);

select throws_ok(
  $$select * from public.list_community_member_directory(null, null, 'invalid_badge', 24, 0)$$,
  '22023',
  null,
  'invalid directory badge filter raises 22023'
);

-- =====================================================================
-- 3. Anonymous Community Activity Feed visibility tests
-- =====================================================================
select ok(
  exists (
    select 1 from public.list_community_activity_feed('all', 50, 0)
    where item_id = 'post:82000000-0000-4000-8000-000000000001'
  ),
  'anon activity feed includes public visible discussion'
);

select ok(
  exists (
    select 1 from public.list_community_activity_feed('collaboration', 50, 0)
    where item_id = 'collab:82000000-0000-4000-8000-000000000005'
  ),
  'anon activity feed includes public collaboration request'
);

select ok(
  exists (
    select 1 from public.list_community_activity_feed('projects', 50, 0)
    where item_id = 'project:83000000-0000-4000-8000-000000000001'
  ),
  'anon activity feed includes public active project'
);

select ok(
  exists (
    select 1 from public.list_community_activity_feed('milestones', 50, 0)
    where item_id = 'milestone:85000000-0000-4000-8000-000000000001'
  ),
  'anon activity feed includes public active milestone for public profile'
);

select is(
  (
    select count(*)::int
    from public.list_community_activity_feed('all', 50, 0)
    where item_id in (
      'post:82000000-0000-4000-8000-000000000002',
      'post:82000000-0000-4000-8000-000000000003',
      'post:82000000-0000-4000-8000-000000000004',
      'project:83000000-0000-4000-8000-000000000002',
      'project:83000000-0000-4000-8000-000000000003',
      'project:83000000-0000-4000-8000-000000000004',
      'milestone:85000000-0000-4000-8000-000000000002',
      'milestone:85000000-0000-4000-8000-000000000003',
      'milestone:85000000-0000-4000-8000-000000000004',
      'milestone:85000000-0000-4000-8000-000000000005'
    )
  ),
  0,
  'anon activity feed excludes hidden posts, registered/members channels, registered/private/archived projects, and members/private/revoked/suppressed milestones'
);

select throws_ok(
  $$select * from public.list_community_activity_feed('invalid_category', 20, 0)$$,
  '22023',
  null,
  'invalid activity feed category raises 22023'
);

-- =====================================================================
-- 4. Unconfirmed authenticated user is treated strictly as public-only
-- =====================================================================
set local role authenticated;
select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"80000000-0000-4000-8000-000000000012","role":"authenticated"}',
  true
);

select is(
  (
    select count(*)::int
    from public.list_community_activity_feed('all', 50, 0)
    where item_id in (
      'post:82000000-0000-4000-8000-000000000003',
      'project:83000000-0000-4000-8000-000000000002'
    )
  ),
  0,
  'unconfirmed authenticated user cannot see registered-only posts or projects'
);

-- =====================================================================
-- 5. Verified registered non-member tests
-- =====================================================================
select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"80000000-0000-4000-8000-000000000011","role":"authenticated"}',
  true
);

select is(
  (
    select count(*)::int
    from public.list_community_member_directory(null, null, 'all', 50, 0)
    where user_id in (
      '80000000-0000-4000-8000-000000000004',
      '80000000-0000-4000-8000-000000000006'
    )
  ),
  0,
  'registered non-member cannot see members-only or limit_to_members directory profiles'
);

select ok(
  exists (
    select 1 from public.list_community_activity_feed('discussions', 50, 0)
    where item_id = 'post:82000000-0000-4000-8000-000000000003'
  ),
  'verified registered user sees registered-visibility discussion'
);

select is(
  (
    select actor_user_id is null and actor_display_name = 'Community member' and actor_username is null
    from public.list_community_activity_feed('discussions', 50, 0)
    where item_id = 'post:82000000-0000-4000-8000-000000000003'
  ),
  true,
  'private author identity is anonymized in registered discussion feed item'
);

select ok(
  exists (
    select 1 from public.list_community_activity_feed('projects', 50, 0)
    where item_id = 'project:83000000-0000-4000-8000-000000000002'
  ),
  'verified registered user sees registered-visibility project'
);

select is(
  (
    select count(*)::int
    from public.list_community_activity_feed('all', 50, 0)
    where item_id in (
      'post:82000000-0000-4000-8000-000000000004',
      'project:83000000-0000-4000-8000-000000000003',
      'milestone:85000000-0000-4000-8000-000000000002'
    )
  ),
  0,
  'registered non-member cannot see members-only channel, private project, or members-only milestone'
);

-- =====================================================================
-- 6. Active club member (NOT on private project team) tests
-- =====================================================================
select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"80000000-0000-4000-8000-000000000013","role":"authenticated"}',
  true
);

select is(
  (
    select array_agg(user_id order by user_id)
    from public.list_community_member_directory(null, null, 'all', 50, 0)
    where user_id::text like '80000000-0000-4000-8000-%'
  ),
  array[
    '80000000-0000-4000-8000-000000000002'::uuid,
    '80000000-0000-4000-8000-000000000003'::uuid,
    '80000000-0000-4000-8000-000000000004'::uuid,
    '80000000-0000-4000-8000-000000000006'::uuid,
    '80000000-0000-4000-8000-000000000009'::uuid
  ],
  'active club member sees public, members-only, and limit_to_members profiles while still excluding private, hide_profile, suppress_directory, and suspended'
);

select is(
  (
    select effective_visibility
    from public.list_community_member_directory(null, null, 'all', 50, 0)
    where user_id = '80000000-0000-4000-8000-000000000006'
  ),
  'members',
  'limit_to_members profile reports effective_visibility = members to active club members'
);

select ok(
  exists (
    select 1 from public.list_community_directory_skills(60)
    where skill = 'Kubernetes'
  ),
  'active club member sees skills from members-only profiles in directory skill facets'
);

select is(
  (
    select count(*)::int
    from public.list_community_directory_skills(60)
    where skill in ('SecretPrivateSkill', 'HiddenSkill', 'SuppressedSkill', 'RedactedSkillToken', 'SuspendedSkill')
  ),
  0,
  'active club member still never sees private, hidden, suppressed, redacted, or suspended skills'
);

select ok(
  exists (
    select 1 from public.list_community_activity_feed('discussions', 50, 0)
    where item_id = 'post:82000000-0000-4000-8000-000000000004'
      and actor_user_id = '80000000-0000-4000-8000-000000000004'
  ),
  'active club member sees members-lounge discussion with members-only author attribution'
);

select ok(
  exists (
    select 1 from public.list_community_activity_feed('milestones', 50, 0)
    where item_id = 'milestone:85000000-0000-4000-8000-000000000002'
      and visibility = 'members'
  ),
  'active club member sees members-only milestone'
);

select is(
  (
    select count(*)::int
    from public.list_community_activity_feed('all', 50, 0)
    where item_id in (
      'project:83000000-0000-4000-8000-000000000003',
      'milestone:85000000-0000-4000-8000-000000000003',
      'milestone:85000000-0000-4000-8000-000000000004',
      'milestone:85000000-0000-4000-8000-000000000005'
    )
  ),
  0,
  'active club member NOT on private project team cannot see private project, private profile milestone, revoked milestone, or suppressed milestone'
);

-- =====================================================================
-- 7. Active project team member sees their private project in feed
-- =====================================================================
select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"80000000-0000-4000-8000-000000000014","role":"authenticated"}',
  true
);

select ok(
  exists (
    select 1 from public.list_community_activity_feed('projects', 50, 0)
    where item_id = 'project:83000000-0000-4000-8000-000000000003'
      and visibility = 'members'
  ),
  'active project team member sees their private project in the activity feed'
);

-- =====================================================================
-- 8. Verify collaboration channel items do not duplicate in discussions category
-- =====================================================================
select is(
  (
    select count(*)::int
    from public.list_community_activity_feed('discussions', 50, 0)
    where item_id in (
      'post:82000000-0000-4000-8000-000000000005',
      'collab:82000000-0000-4000-8000-000000000005'
    )
  ),
  0,
  'collaboration channel posts appear only in collaboration/all categories, not duplicated in discussions'
);

-- =====================================================================
-- 9. Verify directory RPC signature never returns email, phone, or attendance columns
-- =====================================================================
select is(
  (
    select count(*)::int
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    cross join lateral unnest(coalesce(p.proargnames, '{}'::text[])) as arg(name)
    where n.nspname = 'public'
      and p.proname = 'list_community_member_directory'
      and lower(arg.name) ~ '(email|phone|attendance)'
  ),
  0,
  'list_community_member_directory RPC signature never exposes email, phone, or attendance fields'
);

select * from finish();
rollback;

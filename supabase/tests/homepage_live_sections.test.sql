begin;
\ir helpers/rbac-fixtures.inc

select plan(17);

-- =====================================================================
-- Seed test users
-- =====================================================================
insert into auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at
) values
  (
    '86000000-0000-4000-8000-000000000001',
    '00000000-0000-0000-0000-000000000000',
    'authenticated', 'authenticated', 'hp-admin@example.test',
    crypt('temporary-test-password', gen_salt('bf')), now(),
    '{"provider":"email","providers":["email"]}', '{"full_name":"Homepage Admin"}', now(), now()
  ),
  (
    '86000000-0000-4000-8000-000000000002',
    '00000000-0000-0000-0000-000000000000',
    'authenticated', 'authenticated', 'hp-pub-top@example.test',
    crypt('temporary-test-password', gen_salt('bf')), now(),
    '{"provider":"email","providers":["email"]}', '{"full_name":"Ada PublicTop"}', now(), now()
  ),
  (
    '86000000-0000-4000-8000-000000000003',
    '00000000-0000-0000-0000-000000000000',
    'authenticated', 'authenticated', 'hp-pub-second@example.test',
    crypt('temporary-test-password', gen_salt('bf')), now(),
    '{"provider":"email","providers":["email"]}', '{"full_name":"Nadia PublicSecond"}', now(), now()
  ),
  (
    '86000000-0000-4000-8000-000000000004',
    '00000000-0000-0000-0000-000000000000',
    'authenticated', 'authenticated', 'hp-optout@example.test',
    crypt('temporary-test-password', gen_salt('bf')), now(),
    '{"provider":"email","providers":["email"]}', '{"full_name":"Grace OptOut"}', now(), now()
  ),
  (
    '86000000-0000-4000-8000-000000000005',
    '00000000-0000-0000-0000-000000000000',
    'authenticated', 'authenticated', 'hp-suppressed@example.test',
    crypt('temporary-test-password', gen_salt('bf')), now(),
    '{"provider":"email","providers":["email"]}', '{"full_name":"Priya Suppressed"}', now(), now()
  ),
  (
    '86000000-0000-4000-8000-000000000006',
    '00000000-0000-0000-0000-000000000000',
    'authenticated', 'authenticated', 'hp-private@example.test',
    crypt('temporary-test-password', gen_salt('bf')), now(),
    '{"provider":"email","providers":["email"]}', '{"full_name":"Linus Private"}', now(), now()
  );

update public.profiles
set display_name = 'Homepage Admin', username = 'hp_admin',
    profile_visibility = 'private', account_status = 'active', leaderboard_visible = false
where id = '86000000-0000-4000-8000-000000000001';

update public.profiles
set display_name = 'Ada PublicTop', username = 'hp_ada_top',
    profile_visibility = 'public', account_status = 'active', leaderboard_visible = true
where id = '86000000-0000-4000-8000-000000000002';

update public.profiles
set display_name = 'Nadia PublicSecond', username = 'hp_nadia_second',
    profile_visibility = 'public', account_status = 'active', leaderboard_visible = true
where id = '86000000-0000-4000-8000-000000000003';

update public.profiles
set display_name = 'Grace OptOut', username = 'hp_grace_optout',
    profile_visibility = 'public', account_status = 'active', leaderboard_visible = false
where id = '86000000-0000-4000-8000-000000000004';

update public.profiles
set display_name = 'Priya Suppressed', username = 'hp_priya_suppressed',
    profile_visibility = 'public', account_status = 'active', leaderboard_visible = true
where id = '86000000-0000-4000-8000-000000000005';

update public.profiles
set display_name = 'Linus Private', username = 'hp_linus_private',
    profile_visibility = 'private', account_status = 'active', leaderboard_visible = true
where id = '86000000-0000-4000-8000-000000000006';

insert into public.memberships (user_id, status, started_at, expires_at) values
  ('86000000-0000-4000-8000-000000000001', 'active', now() - interval '30 days', now() + interval '180 days'),
  ('86000000-0000-4000-8000-000000000002', 'active', now() - interval '30 days', now() + interval '180 days');

insert into public.leadership_assignments (user_id, role_id)
values (
  '86000000-0000-4000-8000-000000000001',
  (select id from public.roles where key = 'president')
);

-- Suppress Priya via moderation restriction
insert into public.profile_moderation_actions (
  id, target_user_id, action_type, redacted_fields, reason, user_notice, moderator_id
) values (
  '86100000-0000-4000-8000-000000000001',
  '86000000-0000-4000-8000-000000000005',
  'suppress_directory', '{}'::text[],
  'Suppressed from public directory and homepage recognition.',
  'Your profile is temporarily suppressed from public listings.',
  '86000000-0000-4000-8000-000000000001'
);

insert into public.profile_visibility_restrictions (
  user_id, moderation_action_id, restriction_type, redacted_fields, status
) values (
  '86000000-0000-4000-8000-000000000005',
  '86100000-0000-4000-8000-000000000001',
  'suppress_directory', '{}'::text[], 'active'
);

-- Seed announcements (public pinned, public recent, members-only, draft, expired)
insert into public.announcements (
  id, title, summary, body, audience, sensitivity, status, pinned, published_at, expires_at, created_by
) values
  (
    '86200000-0000-4000-8000-000000000001',
    'Winter Sprint Kickoff',
    'Join the Winter Open Source Sprint across all club repositories.',
    'Full schedule and onboarding tasks are published on the community portal.',
    'public', 'routine', 'published', true, now() - interval '2 hours', null,
    '86000000-0000-4000-8000-000000000001'
  ),
  (
    '86200000-0000-4000-8000-000000000002',
    'Release Notes v2.0',
    'Community member directory and live feeds are now available.',
    'Explore contributor profiles and verified milestones directly on the site.',
    'public', 'routine', 'published', false, now() - interval '1 hour', null,
    '86000000-0000-4000-8000-000000000001'
  ),
  (
    '86200000-0000-4000-8000-000000000003',
    'Members Only Internal Notice',
    'Internal notice restricted to active OSS Club members only.',
    'This notice must never appear on the public homepage.',
    'members', 'routine', 'published', true, now() - interval '30 minutes', null,
    '86000000-0000-4000-8000-000000000001'
  ),
  (
    '86200000-0000-4000-8000-000000000004',
    'Draft Announcement Unpublished',
    'Unpublished draft announcement pending leadership review.',
    'Draft announcements must never appear on the public homepage.',
    'public', 'routine', 'draft', true, null, null,
    '86000000-0000-4000-8000-000000000001'
  ),
  (
    '86200000-0000-4000-8000-000000000005',
    'Expired Public Notice',
    'Expired public notice whose expiry timestamp is in the past.',
    'Expired announcements must never appear on the public homepage.',
    'public', 'routine', 'published', true, now() - interval '3 days', now() - interval '1 hour',
    '86000000-0000-4000-8000-000000000001'
  );

-- Seed published all-time leaderboard snapshot & entries
update public.leaderboard_snapshots
set status = 'superseded'
where period_type = 'all_time' and period_key = 'all-time' and status = 'published';

insert into public.leaderboard_snapshots (
  id, period_type, period_key, period_label, status, total_scored_contributors, public_contributors
) values (
  '86300000-0000-4000-8000-000000000001',
  'all_time', 'all-time', 'All Time', 'published', 5, 5
);

insert into public.leaderboard_snapshot_entries (
  snapshot_id, user_id, rank, is_publicly_ranked, entry_visibility,
  display_name_snapshot, username_snapshot, total_points, merged_pr_points, pr_review_points, verified_activity_count
) values
  ('86300000-0000-4000-8000-000000000001', '86000000-0000-4000-8000-000000000004', 1, true, 'public', 'Grace OptOut', 'hp_grace_optout', 500, 300, 200, 10),
  ('86300000-0000-4000-8000-000000000001', '86000000-0000-4000-8000-000000000005', 2, true, 'public', 'Priya Suppressed', 'hp_priya_suppressed', 400, 250, 150, 8),
  ('86300000-0000-4000-8000-000000000001', '86000000-0000-4000-8000-000000000002', 3, true, 'public', 'Ada PublicTop', 'hp_ada_top', 320, 200, 120, 7),
  ('86300000-0000-4000-8000-000000000001', '86000000-0000-4000-8000-000000000006', 4, true, 'public', 'Linus Private', 'hp_linus_private', 280, 180, 100, 6),
  ('86300000-0000-4000-8000-000000000001', '86000000-0000-4000-8000-000000000003', 5, true, 'public', 'Nadia PublicSecond', 'hp_nadia_second', 210, 150, 60, 5);

-- Seed achievement definition & user awards
insert into public.achievement_definitions (
  id, slug, title, description, category, award_source, criteria_summary,
  badge_icon, badge_tone, default_visibility, is_active
) values (
  '86400000-0000-4000-8000-000000000001',
  'hp-open-source-champion',
  'Open Source Champion',
  'Recognized for sustained contributions across OSS Club repositories.',
  'code', 'manual', 'Merged multiple reviewed pull requests.',
  'trophy', 'success', 'public', true
);

insert into public.user_achievements (
  id, achievement_id, user_id, award_source, awarded_at, description,
  visibility, issuer_id, issuer_label, status, revoked_at, revocation_reason
) values
  (
    '86500000-0000-4000-8000-000000000001',
    '86400000-0000-4000-8000-000000000001',
    '86000000-0000-4000-8000-000000000002',
    'manual', now() - interval '10 minutes',
    'Ada delivered the core release pipeline.',
    'public', '86000000-0000-4000-8000-000000000001', 'OSS Leadership', 'active', null, null
  ),
  (
    '86500000-0000-4000-8000-000000000002',
    '86400000-0000-4000-8000-000000000001',
    '86000000-0000-4000-8000-000000000003',
    'manual', now() - interval '9 minutes',
    'Members-only award must not appear on homepage.',
    'members', '86000000-0000-4000-8000-000000000001', 'OSS Leadership', 'active', null, null
  ),
  (
    '86500000-0000-4000-8000-000000000003',
    '86400000-0000-4000-8000-000000000001',
    '86000000-0000-4000-8000-000000000005',
    'manual', now() - interval '8 minutes',
    'Suppressed profile award must not appear on homepage.',
    'public', '86000000-0000-4000-8000-000000000001', 'OSS Leadership', 'active', null, null
  ),
  (
    '86500000-0000-4000-8000-000000000004',
    '86400000-0000-4000-8000-000000000001',
    '86000000-0000-4000-8000-000000000006',
    'manual', now() - interval '7 minutes',
    'Private profile award must not appear on homepage.',
    'public', '86000000-0000-4000-8000-000000000001', 'OSS Leadership', 'active', null, null
  ),
  (
    '86500000-0000-4000-8000-000000000005',
    '86400000-0000-4000-8000-000000000001',
    '86000000-0000-4000-8000-000000000004',
    'manual', now() - interval '6 minutes',
    'Revoked award must not appear on homepage.',
    'public', '86000000-0000-4000-8000-000000000001', 'OSS Leadership', 'revoked', now() - interval '5 minutes', 'Revoked for test'
  );

-- =====================================================================
-- 1. Anonymous caller verification
-- =====================================================================
set local role anon;
select pg_temp.test_set_claims('request.jwt.claims', '{}', true);

select is(
  (
    select array_agg(announcement_id order by pinned desc, published_at desc)
    from public.list_homepage_public_announcements(10)
    where announcement_id::text like '86200000-0000-4000-8000-%'
  ),
  array[
    '86200000-0000-4000-8000-000000000001'::uuid,
    '86200000-0000-4000-8000-000000000002'::uuid
  ],
  'anon homepage announcements return pinned public notice first and exclude members/draft/expired notices'
);

select is(
  (
    select array_agg(user_id order by public_rank asc)
    from public.list_homepage_public_leaderboard(10)
    where user_id::text like '86000000-0000-4000-8000-%'
  ),
  array[
    '86000000-0000-4000-8000-000000000002'::uuid,
    '86000000-0000-4000-8000-000000000003'::uuid
  ],
  'anon homepage leaderboard returns only opted-in active public unrestricted contributors'
);

select is(
  (
    select array_agg(public_rank order by public_rank asc)
    from public.list_homepage_public_leaderboard(10)
    where user_id::text like '86000000-0000-4000-8000-%'
  ),
  array[1, 2],
  'homepage leaderboard re-computes contiguous public_rank after filtering opted-out and suppressed entries'
);

select is(
  (
    select array_agg(award_id)
    from public.list_homepage_public_achievements(10)
    where award_id::text like '86500000-0000-4000-8000-%'
  ),
  array['86500000-0000-4000-8000-000000000001'::uuid],
  'anon homepage achievements return only active public awards for unrestricted public profiles'
);

-- =====================================================================
-- 2. Authenticated President / active member STILL sees strictly public homepage data
-- =====================================================================
select pg_temp.prepare_rbac_fixture();
set local role authenticated;
select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"86000000-0000-4000-8000-000000000001","role":"authenticated","aal":"aal2"}',
  true
);

select is(
  (
    select count(*)::int
    from public.list_homepage_public_announcements(10)
    where announcement_id in (
      '86200000-0000-4000-8000-000000000003',
      '86200000-0000-4000-8000-000000000004',
      '86200000-0000-4000-8000-000000000005'
    )
  ),
  0,
  'authenticated president viewing homepage never leaks members-only, draft, or expired announcements'
);

select is(
  (
    select count(*)::int
    from public.list_homepage_public_leaderboard(10)
    where user_id in (
      '86000000-0000-4000-8000-000000000004',
      '86000000-0000-4000-8000-000000000005',
      '86000000-0000-4000-8000-000000000006'
    )
  ),
  0,
  'authenticated president viewing homepage never leaks opted-out, suppressed, or private leaderboard entries'
);

select is(
  (
    select count(*)::int
    from public.list_homepage_public_achievements(10)
    where award_id in (
      '86500000-0000-4000-8000-000000000002',
      '86500000-0000-4000-8000-000000000003',
      '86500000-0000-4000-8000-000000000004',
      '86500000-0000-4000-8000-000000000005'
    )
  ),
  0,
  'authenticated president viewing homepage never leaks members-only, suppressed, private, or revoked achievements'
);

-- =====================================================================
-- 3. CMS save_homepage_content_version featured_event_ids validation
-- =====================================================================
select ok(
  public.save_homepage_content_version(
    jsonb_build_object(
      'hero_title', 'Build in the open.',
      'hero_emphasis', 'Grow together.',
      'hero_description', 'Test homepage description.',
      'hero_primary_label', 'Explore projects',
      'hero_primary_href', '/projects',
      'hero_secondary_label', 'Find your place',
      'hero_secondary_href', '/join',
      'hero_image_url', null,
      'hero_image_alt', '',
      'projects_heading', 'Featured projects',
      'projects_link_label', 'Browse all projects',
      'projects_link_href', '/projects',
      'activity_heading', 'Recent open-source activity',
      'activity_description', 'Public issues and pull requests.',
      'activity_link_label', 'Explore repositories',
      'activity_link_href', '/projects',
      'events_heading', 'Upcoming events',
      'events_link_label', 'View all events',
      'events_link_href', '/events',
      'announcements_heading', 'Club announcements',
      'announcements_description', 'Public club updates.',
      'pathways_heading', 'Find a way to take part',
      'pathways_description', 'Ways to get involved.',
      'about_heading', 'Open source is better together',
      'about_description', 'About OSS Club.',
      'team_heading', 'Meet the core team',
      'team_description', 'Club leads.',
      'leaderboard_heading', 'Contributor recognition',
      'leaderboard_description', 'Top contributors.',
      'sponsors_heading', 'Our partners',
      'sponsors_description', 'Approved sponsors.',
      'achievements_heading', 'Community achievements',
      'achievements_description', 'Verified badges.',
      'community_heading', 'A community built by showing up',
      'community_description', 'Community details.',
      'cta_heading', 'Your next idea can start here.',
      'cta_description', 'Create an account.',
      'cta_primary_label', 'Create an account',
      'cta_primary_href', '/register',
      'cta_secondary_label', 'How membership works',
      'cta_secondary_href', '/join',
      'featured_event_ids', jsonb_build_array(
        '86600000-0000-4000-8000-000000000001',
        '86600000-0000-4000-8000-000000000002'
      ),
      'sections', jsonb_build_array(
        jsonb_build_object('key', 'featured_projects', 'enabled', true, 'order', 1),
        jsonb_build_object('key', 'github_activity', 'enabled', true, 'order', 2),
        jsonb_build_object('key', 'upcoming_events', 'enabled', true, 'order', 3),
        jsonb_build_object('key', 'announcements', 'enabled', true, 'order', 4),
        jsonb_build_object('key', 'pathways', 'enabled', true, 'order', 5),
        jsonb_build_object('key', 'about', 'enabled', true, 'order', 6),
        jsonb_build_object('key', 'team', 'enabled', true, 'order', 7),
        jsonb_build_object('key', 'leaderboard', 'enabled', true, 'order', 8),
        jsonb_build_object('key', 'sponsors', 'enabled', true, 'order', 9),
        jsonb_build_object('key', 'achievements', 'enabled', true, 'order', 10),
        jsonb_build_object('key', 'community', 'enabled', true, 'order', 11),
        jsonb_build_object('key', 'cta', 'enabled', true, 'order', 12)
      )
    ),
    'draft',
    null
  ) is not null,
  'save_homepage_content_version accepts valid featured_event_ids array'
);

select throws_ok(
  $$select public.save_homepage_content_version(
    jsonb_build_object(
      'hero_title', 'Build in the open.',
      'hero_emphasis', 'Grow together.',
      'hero_description', 'Test homepage description.',
      'hero_primary_label', 'Explore projects',
      'hero_primary_href', '/projects',
      'hero_secondary_label', 'Find your place',
      'hero_secondary_href', '/join',
      'hero_image_url', null,
      'hero_image_alt', '',
      'projects_heading', 'Featured projects',
      'projects_link_label', 'Browse all projects',
      'projects_link_href', '/projects',
      'activity_heading', 'Recent open-source activity',
      'activity_description', 'Public issues and pull requests.',
      'activity_link_label', 'Explore repositories',
      'activity_link_href', '/projects',
      'events_heading', 'Upcoming events',
      'events_link_label', 'View all events',
      'events_link_href', '/events',
      'announcements_heading', 'Club announcements',
      'announcements_description', 'Public club updates.',
      'pathways_heading', 'Find a way to take part',
      'pathways_description', 'Ways to get involved.',
      'about_heading', 'Open source is better together',
      'about_description', 'About OSS Club.',
      'team_heading', 'Meet the core team',
      'team_description', 'Club leads.',
      'leaderboard_heading', 'Contributor recognition',
      'leaderboard_description', 'Top contributors.',
      'sponsors_heading', 'Our partners',
      'sponsors_description', 'Approved sponsors.',
      'achievements_heading', 'Community achievements',
      'achievements_description', 'Verified badges.',
      'community_heading', 'A community built by showing up',
      'community_description', 'Community details.',
      'cta_heading', 'Your next idea can start here.',
      'cta_description', 'Create an account.',
      'cta_primary_label', 'Create an account',
      'cta_primary_href', '/register',
      'cta_secondary_label', 'How membership works',
      'cta_secondary_href', '/join',
      'featured_event_ids', jsonb_build_array('not-a-uuid'),
      'sections', jsonb_build_array(
        jsonb_build_object('key', 'featured_projects', 'enabled', true, 'order', 1),
        jsonb_build_object('key', 'github_activity', 'enabled', true, 'order', 2),
        jsonb_build_object('key', 'upcoming_events', 'enabled', true, 'order', 3),
        jsonb_build_object('key', 'announcements', 'enabled', true, 'order', 4),
        jsonb_build_object('key', 'pathways', 'enabled', true, 'order', 5),
        jsonb_build_object('key', 'about', 'enabled', true, 'order', 6),
        jsonb_build_object('key', 'team', 'enabled', true, 'order', 7),
        jsonb_build_object('key', 'leaderboard', 'enabled', true, 'order', 8),
        jsonb_build_object('key', 'sponsors', 'enabled', true, 'order', 9),
        jsonb_build_object('key', 'achievements', 'enabled', true, 'order', 10),
        jsonb_build_object('key', 'community', 'enabled', true, 'order', 11),
        jsonb_build_object('key', 'cta', 'enabled', true, 'order', 12)
      )
    ),
    'draft',
    null
  )$$,
  '22023',
  null,
  'save_homepage_content_version rejects non-UUID featured_event_ids'
);

select throws_ok(
  $$select public.save_homepage_content_version(
    jsonb_build_object(
      'hero_title', 'Build in the open.',
      'hero_emphasis', 'Grow together.',
      'hero_description', 'Test homepage description.',
      'hero_primary_label', 'Explore projects',
      'hero_primary_href', '/projects',
      'hero_secondary_label', 'Find your place',
      'hero_secondary_href', '/join',
      'hero_image_url', null,
      'hero_image_alt', '',
      'projects_heading', 'Featured projects',
      'projects_link_label', 'Browse all projects',
      'projects_link_href', '/projects',
      'activity_heading', 'Recent open-source activity',
      'activity_description', 'Public issues and pull requests.',
      'activity_link_label', 'Explore repositories',
      'activity_link_href', '/projects',
      'events_heading', 'Upcoming events',
      'events_link_label', 'View all events',
      'events_link_href', '/events',
      'announcements_heading', 'Club announcements',
      'announcements_description', 'Public club updates.',
      'pathways_heading', 'Find a way to take part',
      'pathways_description', 'Ways to get involved.',
      'about_heading', 'Open source is better together',
      'about_description', 'About OSS Club.',
      'team_heading', 'Meet the core team',
      'team_description', 'Club leads.',
      'leaderboard_heading', 'Contributor recognition',
      'leaderboard_description', 'Top contributors.',
      'sponsors_heading', 'Our partners',
      'sponsors_description', 'Approved sponsors.',
      'achievements_heading', 'Community achievements',
      'achievements_description', 'Verified badges.',
      'community_heading', 'A community built by showing up',
      'community_description', 'Community details.',
      'cta_heading', 'Your next idea can start here.',
      'cta_description', 'Create an account.',
      'cta_primary_label', 'Create an account',
      'cta_primary_href', '/register',
      'cta_secondary_label', 'How membership works',
      'cta_secondary_href', '/join',
      'featured_event_ids', jsonb_build_array(
        '86600000-0000-4000-8000-000000000001',
        '86600000-0000-4000-8000-000000000001'
      ),
      'sections', jsonb_build_array(
        jsonb_build_object('key', 'featured_projects', 'enabled', true, 'order', 1),
        jsonb_build_object('key', 'github_activity', 'enabled', true, 'order', 2),
        jsonb_build_object('key', 'upcoming_events', 'enabled', true, 'order', 3),
        jsonb_build_object('key', 'announcements', 'enabled', true, 'order', 4),
        jsonb_build_object('key', 'pathways', 'enabled', true, 'order', 5),
        jsonb_build_object('key', 'about', 'enabled', true, 'order', 6),
        jsonb_build_object('key', 'team', 'enabled', true, 'order', 7),
        jsonb_build_object('key', 'leaderboard', 'enabled', true, 'order', 8),
        jsonb_build_object('key', 'sponsors', 'enabled', true, 'order', 9),
        jsonb_build_object('key', 'achievements', 'enabled', true, 'order', 10),
        jsonb_build_object('key', 'community', 'enabled', true, 'order', 11),
        jsonb_build_object('key', 'cta', 'enabled', true, 'order', 12)
      )
    ),
    'draft',
    null
  )$$,
  '22023',
  null,
  'save_homepage_content_version rejects duplicate featured_event_ids'
);

select throws_ok(
  $$select public.save_homepage_content_version(
    jsonb_build_object(
      'hero_title', 'Build in the open.',
      'hero_emphasis', 'Grow together.',
      'hero_description', 'Test homepage description.',
      'hero_primary_label', 'Explore projects',
      'hero_primary_href', '/projects',
      'hero_secondary_label', 'Find your place',
      'hero_secondary_href', '/join',
      'hero_image_url', null,
      'hero_image_alt', '',
      'projects_heading', 'Featured projects',
      'projects_link_label', 'Browse all projects',
      'projects_link_href', '/projects',
      'activity_heading', 'Recent open-source activity',
      'activity_description', 'Public issues and pull requests.',
      'activity_link_label', 'Explore repositories',
      'activity_link_href', '/projects',
      'events_heading', 'Upcoming events',
      'events_link_label', 'View all events',
      'events_link_href', '/events',
      'announcements_heading', 'Club announcements',
      'announcements_description', 'Public club updates.',
      'pathways_heading', 'Find a way to take part',
      'pathways_description', 'Ways to get involved.',
      'about_heading', 'Open source is better together',
      'about_description', 'About OSS Club.',
      'team_heading', 'Meet the core team',
      'team_description', 'Club leads.',
      'leaderboard_heading', 'Contributor recognition',
      'leaderboard_description', 'Top contributors.',
      'sponsors_heading', 'Our partners',
      'sponsors_description', 'Approved sponsors.',
      'achievements_heading', 'Community achievements',
      'achievements_description', 'Verified badges.',
      'community_heading', 'A community built by showing up',
      'community_description', 'Community details.',
      'cta_heading', 'Your next idea can start here.',
      'cta_description', 'Create an account.',
      'cta_primary_label', 'Create an account',
      'cta_primary_href', '/register',
      'cta_secondary_label', 'How membership works',
      'cta_secondary_href', '/join',
      'featured_event_ids', jsonb_build_array(
        '86600000-0000-4000-8000-000000000001',
        '86600000-0000-4000-8000-000000000002',
        '86600000-0000-4000-8000-000000000003',
        '86600000-0000-4000-8000-000000000004',
        '86600000-0000-4000-8000-000000000005',
        '86600000-0000-4000-8000-000000000006',
        '86600000-0000-4000-8000-000000000007'
      ),
      'sections', jsonb_build_array(
        jsonb_build_object('key', 'featured_projects', 'enabled', true, 'order', 1),
        jsonb_build_object('key', 'github_activity', 'enabled', true, 'order', 2),
        jsonb_build_object('key', 'upcoming_events', 'enabled', true, 'order', 3),
        jsonb_build_object('key', 'announcements', 'enabled', true, 'order', 4),
        jsonb_build_object('key', 'pathways', 'enabled', true, 'order', 5),
        jsonb_build_object('key', 'about', 'enabled', true, 'order', 6),
        jsonb_build_object('key', 'team', 'enabled', true, 'order', 7),
        jsonb_build_object('key', 'leaderboard', 'enabled', true, 'order', 8),
        jsonb_build_object('key', 'sponsors', 'enabled', true, 'order', 9),
        jsonb_build_object('key', 'achievements', 'enabled', true, 'order', 10),
        jsonb_build_object('key', 'community', 'enabled', true, 'order', 11),
        jsonb_build_object('key', 'cta', 'enabled', true, 'order', 12)
      )
    ),
    'draft',
    null
  )$$,
  '22023',
  null,
  'save_homepage_content_version rejects more than 6 featured_event_ids'
);

-- =====================================================================
-- 4. Verify live visibility updates take effect immediately on homepage
-- =====================================================================
reset role;
update public.profiles
set leaderboard_visible = false
where id = '86000000-0000-4000-8000-000000000002';

set local role anon;
select pg_temp.test_set_claims('request.jwt.claims', '{}', true);

select is(
  (
    select array_agg(user_id order by public_rank asc)
    from public.list_homepage_public_leaderboard(10)
    where user_id::text like '86000000-0000-4000-8000-%'
  ),
  array['86000000-0000-4000-8000-000000000003'::uuid],
  'opting out removes contributor from homepage leaderboard immediately without waiting for snapshot rebuild'
);

select is(
  (
    select public_rank
    from public.list_homepage_public_leaderboard(10)
    where user_id = '86000000-0000-4000-8000-000000000003'
  ),
  1,
  'remaining opted-in public contributor becomes public_rank 1 immediately'
);

-- =====================================================================
-- 5. Verify hide_profile and limit_to_members also exclude from homepage achievements
-- =====================================================================
reset role;
insert into public.profile_moderation_actions (
  id, target_user_id, action_type, redacted_fields, reason, user_notice, moderator_id
) values (
  '86100000-0000-4000-8000-000000000002',
  '86000000-0000-4000-8000-000000000002',
  'limit_to_members', '{}'::text[],
  'Temporarily limited to club members.',
  'Your profile is temporarily limited to club members.',
  '86000000-0000-4000-8000-000000000001'
);

insert into public.profile_visibility_restrictions (
  user_id, moderation_action_id, restriction_type, redacted_fields, status
) values (
  '86000000-0000-4000-8000-000000000002',
  '86100000-0000-4000-8000-000000000002',
  'limit_to_members', '{}'::text[], 'active'
);

set local role anon;
select pg_temp.test_set_claims('request.jwt.claims', '{}', true);

select is(
  (
    select count(*)::int
    from public.list_homepage_public_achievements(10)
    where award_id = '86500000-0000-4000-8000-000000000001'
  ),
  0,
  'applying limit_to_members immediately excludes recipient awards from homepage achievements'
);

-- =====================================================================
-- 6. Verify sponsors RPC excludes unapproved and inactive sponsors
-- =====================================================================
reset role;
insert into public.sponsor_tiers (id, name, slug, display_order, is_active, is_approved)
values ('86700000-0000-4000-8000-000000000001', 'Gold Partner', 'hp-gold-partner', 1, true, true);

insert into public.sponsors (
  id, tier_id, organization_name, slug, website_url, public_description,
  approved_benefits, sponsorship_status, is_approved_public
) values
  (
    '86800000-0000-4000-8000-000000000001',
    '86700000-0000-4000-8000-000000000001',
    'Approved Active Partner',
    'hp-approved-active',
    'https://partner.example.org',
    'Supports student workshops.',
    array['Workshop Support'],
    'active',
    true
  ),
  (
    '86800000-0000-4000-8000-000000000002',
    '86700000-0000-4000-8000-000000000001',
    'Unapproved Sponsor',
    'hp-unapproved-sponsor',
    'https://unapproved.example.org',
    'Not approved for public display.',
    '{}'::text[],
    'active',
    false
  ),
  (
    '86800000-0000-4000-8000-000000000003',
    '86700000-0000-4000-8000-000000000001',
    'Inactive Sponsor',
    'hp-inactive-sponsor',
    'https://inactive.example.org',
    'Former sponsor.',
    '{}'::text[],
    'inactive',
    true
  );

set local role anon;
select pg_temp.test_set_claims('request.jwt.claims', '{}', true);

select is(
  (
    select array_agg(sponsor_id)
    from public.list_public_sponsors()
    where sponsor_id::text like '86800000-0000-4000-8000-%'
  ),
  array['86800000-0000-4000-8000-000000000001'::uuid],
  'homepage sponsors RPC returns only approved active/renewal_due sponsors and excludes unapproved or archived sponsors'
);

-- =====================================================================
-- 7. Verify function execute grants
-- =====================================================================
select ok(
  has_function_privilege('anon', 'public.list_homepage_public_announcements(integer)', 'execute')
  and has_function_privilege('anon', 'public.list_homepage_public_leaderboard(integer)', 'execute')
  and has_function_privilege('anon', 'public.list_homepage_public_achievements(integer)', 'execute'),
  'anon has execute permission on all three homepage public section RPCs'
);

select ok(
  has_function_privilege('authenticated', 'public.list_homepage_public_announcements(integer)', 'execute')
  and has_function_privilege('authenticated', 'public.list_homepage_public_leaderboard(integer)', 'execute')
  and has_function_privilege('authenticated', 'public.list_homepage_public_achievements(integer)', 'execute'),
  'authenticated has execute permission on all three homepage public section RPCs'
);

select * from finish();
rollback;

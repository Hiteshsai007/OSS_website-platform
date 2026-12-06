begin;
\ir helpers/rbac-fixtures.inc

select plan(13);

insert into auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at
) values (
  '15000000-0000-0000-0000-000000000001',
  '00000000-0000-0000-0000-000000000000',
  'authenticated', 'authenticated', 'homepage-manager@example.test',
  crypt('temporary-test-password', gen_salt('bf')), now(),
  '{"provider":"email","providers":["email"]}', '{"full_name":"Homepage Manager"}', now(), now()
), (
  '15000000-0000-0000-0000-000000000002',
  '00000000-0000-0000-0000-000000000000',
  'authenticated', 'authenticated', 'homepage-visitor@example.test',
  crypt('temporary-test-password', gen_salt('bf')), now(),
  '{"provider":"email","providers":["email"]}', '{"full_name":"Homepage Visitor"}', now(), now()
);

insert into public.leadership_assignments (user_id, role_id)
select '15000000-0000-0000-0000-000000000001', id
from public.roles
where key = 'president';

select ok(
  not has_table_privilege('anon', 'public.homepage_content_versions', 'SELECT'),
  'anonymous visitors cannot read draft revisions directly'
);
select ok(
  not has_function_privilege('anon', 'public.list_homepage_content_versions()', 'EXECUTE'),
  'anonymous visitors cannot list homepage revisions'
);
select is(
  public.get_public_homepage_content(),
  null::jsonb,
  'the public reader has no content until a revision is published'
);

select pg_temp.prepare_rbac_fixture();
set local role authenticated;
select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"15000000-0000-0000-0000-000000000002","role":"authenticated","aal":"aal2"}',
  true
);
select throws_ok(
  $$select * from public.list_homepage_content_versions()$$,
  '42501',
  'Homepage content management permission is required',
  'authenticated visitors without the permission cannot read revision history'
);
select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"15000000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal2"}',
  true
);
select ok(
  public.has_permission('content.manage'),
  'authorized officers receive homepage content management permission'
);

select lives_ok(
  $$select public.save_homepage_content_version(
    jsonb_build_object(
      'hero_title', 'Build in the open.',
      'hero_emphasis', 'Grow together.',
      'hero_description', 'Join the community.',
      'hero_primary_label', 'Projects',
      'hero_primary_href', '/projects',
      'hero_secondary_label', 'Join',
      'hero_secondary_href', '/join',
      'hero_image_url', null,
      'hero_image_alt', '',
      'projects_heading', 'Featured projects',
      'projects_link_label', 'Browse all projects',
      'projects_link_href', '/projects',
      'activity_heading', 'Open-source activity',
      'activity_description', 'Recent activity.',
      'activity_link_label', 'Repositories',
      'activity_link_href', '/projects',
      'events_heading', 'Upcoming events',
      'events_link_label', 'All events',
      'events_link_href', '/events',
      'announcements_heading', 'Announcements',
      'announcements_description', 'No current announcements.',
      'pathways_heading', 'Get involved',
      'pathways_description', 'Choose a way to take part.',
      'about_heading', 'About the club',
      'about_description', 'Students learn and build in the open.',
      'team_heading', 'Core team',
      'team_description', 'The public roster will be published when confirmed.',
      'leaderboard_heading', 'Contributor recognition',
      'leaderboard_description', 'Opt-in rankings will be available later.',
      'sponsors_heading', 'Sponsors and partners',
      'sponsors_description', 'Confirmed partners will appear here.',
      'achievements_heading', 'Achievements',
      'achievements_description', 'Verified achievements will appear here.',
      'community_heading', 'Community',
      'community_description', 'Learn and build together.',
      'cta_heading', 'Start here',
      'cta_description', 'Join the club.',
      'cta_primary_label', 'Register',
      'cta_primary_href', '/register',
      'cta_secondary_label', 'Membership',
      'cta_secondary_href', '/join',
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
  'homepage managers can save a draft revision'
);
select is(
  (select count(*) from public.list_homepage_content_versions()),
  1::bigint,
  'the revision history lists saved drafts'
);
select throws_ok(
  $$select public.save_homepage_content_version(
    '{"sections":[]}'::jsonb,
    'draft',
    null
  )$$,
  '22023',
  'Homepage content has an invalid shape',
  'database validation rejects malformed homepage content'
);
select throws_ok(
  $$select public.save_homepage_content_version(
    public.get_homepage_content_version(
      (select id from public.list_homepage_content_versions() limit 1)
    ),
    'schedule',
    now() - interval '1 minute'
  )$$,
  '22023',
  'Choose a future schedule time within one year',
  'the database rejects schedule times in the past'
);

select lives_ok(
  $$select public.save_homepage_content_version(
    public.get_homepage_content_version(
      (select id from public.list_homepage_content_versions() limit 1)
    ),
    'publish',
    null
  )$$,
  'homepage managers can publish a validated revision'
);
select is(
  public.get_public_homepage_content() ->> 'hero_title',
  'Build in the open.',
  'public visitors receive the latest published content'
);
select lives_ok(
  $$select public.save_homepage_content_version(
    public.get_homepage_content_version(
      (select id from public.list_homepage_content_versions() limit 1)
    ),
    'schedule',
    now() + interval '1 day'
  )$$,
  'homepage managers can schedule a future revision'
);
select is(
  public.get_public_homepage_content() ->> 'hero_title',
  'Build in the open.',
  'a future scheduled revision does not replace the current public content early'
);

select * from finish();
rollback;

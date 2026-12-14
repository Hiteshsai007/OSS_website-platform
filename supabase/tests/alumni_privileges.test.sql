-- Alumni privileges (Issue #18 PR-B): alumni channel access, alumni event
-- eligibility, alumni directory view, and privilege-boundary regressions.
begin;
\ir helpers/rbac-fixtures.inc

select plan(32);

-- =====================================================================
-- Fixtures
--   ...001 alumni #1 (profile visibility 'members')
--   ...002 active member
--   ...003 registered non-member
--   ...004 moderator (president -> community.moderate) + active member
--   ...005 alumni #2 (profile visibility 'public', skills, audit transition)
--   ...006 alumni with suspended account
-- =====================================================================
insert into auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at
) values
  (
    '77000000-0000-0000-0000-000000000001',
    '00000000-0000-0000-0000-000000000000',
    'authenticated', 'authenticated', 'alumni-one@example.test',
    crypt('temporary-test-password', gen_salt('bf')), now(),
    '{"provider":"email","providers":["email"]}', '{"full_name":"Nadia Alumni"}', now(), now()
  ),
  (
    '77000000-0000-0000-0000-000000000002',
    '00000000-0000-0000-0000-000000000000',
    'authenticated', 'authenticated', 'active-member@example.test',
    crypt('temporary-test-password', gen_salt('bf')), now(),
    '{"provider":"email","providers":["email"]}', '{"full_name":"Active Member"}', now(), now()
  ),
  (
    '77000000-0000-0000-0000-000000000003',
    '00000000-0000-0000-0000-000000000000',
    'authenticated', 'authenticated', 'registered-user@example.test',
    crypt('temporary-test-password', gen_salt('bf')), now(),
    '{"provider":"email","providers":["email"]}', '{"full_name":"Registered User"}', now(), now()
  ),
  (
    '77000000-0000-0000-0000-000000000004',
    '00000000-0000-0000-0000-000000000000',
    'authenticated', 'authenticated', 'moderator-user@example.test',
    crypt('temporary-test-password', gen_salt('bf')), now(),
    '{"provider":"email","providers":["email"]}', '{"full_name":"Moderator User"}', now(), now()
  ),
  (
    '77000000-0000-0000-0000-000000000005',
    '00000000-0000-0000-0000-000000000000',
    'authenticated', 'authenticated', 'alumni-two@example.test',
    crypt('temporary-test-password', gen_salt('bf')), now(),
    '{"provider":"email","providers":["email"]}', '{"full_name":"Priya Alumni"}', now(), now()
  ),
  (
    '77000000-0000-0000-0000-000000000006',
    '00000000-0000-0000-0000-000000000000',
    'authenticated', 'authenticated', 'alumni-suspended@example.test',
    crypt('temporary-test-password', gen_salt('bf')), now(),
    '{"provider":"email","providers":["email"]}', '{"full_name":"Suspended Alumni"}', now(), now()
  );

update public.profiles
set display_name = 'Nadia Alumni',
    profile_visibility = 'members',
    skills = array['react']::text[]
where id = '77000000-0000-0000-0000-000000000001';

update public.profiles
set display_name = 'Active Member',
    profile_visibility = 'public'
where id = '77000000-0000-0000-0000-000000000002';

update public.profiles
set display_name = 'Registered User',
    profile_visibility = 'public'
where id = '77000000-0000-0000-0000-000000000003';

update public.profiles
set display_name = 'Moderator User',
    profile_visibility = 'public'
where id = '77000000-0000-0000-0000-000000000004';

update public.profiles
set display_name = 'Priya Alumni',
    profile_visibility = 'public',
    skills = array['kubernetes']::text[]
where id = '77000000-0000-0000-0000-000000000005';

update public.profiles
set display_name = 'Suspended Alumni',
    account_status = 'suspended'
where id = '77000000-0000-0000-0000-000000000006';

insert into public.memberships (user_id, status, started_at)
values
  ('77000000-0000-0000-0000-000000000001', 'alumni', now() - interval '3 years'),
  ('77000000-0000-0000-0000-000000000002', 'active', now()),
  ('77000000-0000-0000-0000-000000000004', 'active', now()),
  ('77000000-0000-0000-0000-000000000005', 'alumni', now() - interval '2 years'),
  ('77000000-0000-0000-0000-000000000006', 'alumni', now() - interval '1 year');

insert into public.leadership_assignments (user_id, role_id)
select '77000000-0000-0000-0000-000000000004', id
from public.roles
where key = 'president';

-- Distinctive alumni transition timestamp for alumni #2 (membership_ended_at source)
insert into public.audit_logs (actor_id, action, target_type, target_id, metadata, created_at)
select
  '77000000-0000-0000-0000-000000000004',
  'memberships.status_changed',
  'memberships',
  m.id::text,
  '{"previous_status":"active","new_status":"alumni","reason":"graduated"}'::jsonb,
  '2026-05-01 00:00:00+00'
from public.memberships m
where m.user_id = '77000000-0000-0000-0000-000000000005';

insert into public.community_channels (slug, title, description, visibility, created_by)
values ('alumni-network', 'Alumni Network', 'Alumni-only channel', 'alumni', null);

insert into public.events (slug, title, summary, starts_at, ends_at, status, eligibility, registration_opens_at, created_by)
values
  ('alumni-reunion', 'Alumni Reunion', 'Annual alumni meetup', now() + interval '30 days', now() + interval '31 days', 'published', 'alumni', now() - interval '1 hour', null),
  ('members-gala', 'Members Gala', 'Members-only gala', now() + interval '40 days', now() + interval '41 days', 'published', 'members', now() - interval '1 hour', null);

insert into public.community_posts (channel_id, author_id, post_type, title, body_markdown)
select id, '77000000-0000-0000-0000-000000000001', 'discussion', 'Alumni kickoff', 'Welcome back alumni'
from public.community_channels where slug = 'alumni-network';

select set_config('test.alumni_channel_id', (select id::text from public.community_channels where slug = 'alumni-network'), true);
select set_config('test.alumni_event_id', (select id::text from public.events where slug = 'alumni-reunion'), true);
select set_config('test.members_event_id', (select id::text from public.events where slug = 'members-gala'), true);

select pg_temp.prepare_rbac_fixture();

-- =====================================================================
-- 1. is_alumni_member: alumni marker, session binding, account guard
-- =====================================================================
select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"77000000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal2"}',
  true
);
set local role authenticated;
select is(public.is_alumni_member('77000000-0000-0000-0000-000000000001'), true, 'alumni member is recognized as alumni');

reset role;
select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"77000000-0000-0000-0000-000000000002","role":"authenticated","aal":"aal2"}',
  true
);
set local role authenticated;
select is(public.is_alumni_member('77000000-0000-0000-0000-000000000002'), false, 'active member is not alumni');
select is(public.is_alumni_member('77000000-0000-0000-0000-000000000001'), false, 'is_alumni_member is session-bound to the caller');

reset role;
select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"77000000-0000-0000-0000-000000000006","role":"authenticated","aal":"aal2"}',
  true
);
set local role authenticated;
select is(public.is_alumni_member('77000000-0000-0000-0000-000000000006'), false, 'suspended alumni account is not alumni');

-- =====================================================================
-- 2. Alumni channel visibility
-- =====================================================================
reset role;
select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"77000000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal2"}',
  true
);
set local role authenticated;
select is(public.can_read_community_channel('alumni', false), true, 'alumni can read alumni channel');
select is(public.can_read_community_channel('alumni', true), false, 'nobody reads archived alumni channel');
select is(public.can_read_community_channel('members', false), false, 'alumni does not read members channel');

reset role;
select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"77000000-0000-0000-0000-000000000002","role":"authenticated","aal":"aal2"}',
  true
);
set local role authenticated;
select is(public.can_read_community_channel('alumni', false), false, 'active member cannot read alumni channel');
select is(public.can_read_community_channel('members', false), true, 'active member still reads members channel');

reset role;
select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"77000000-0000-0000-0000-000000000003","role":"authenticated","aal":"aal2"}',
  true
);
set local role authenticated;
select is(public.can_read_community_channel('alumni', false), false, 'registered non-member cannot read alumni channel');

reset role;
select pg_temp.test_set_claims('request.jwt.claims', '', true);
set local role anon;
select is(public.can_read_community_channel('alumni', false), false, 'anon cannot read alumni channel');

reset role;
select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"77000000-0000-0000-0000-000000000004","role":"authenticated","aal":"aal2"}',
  true
);
set local role authenticated;
select is(public.can_read_community_channel('alumni', false), true, 'moderator with MFA can read alumni channel');

-- =====================================================================
-- 3. Alumni channel posting
-- =====================================================================
reset role;
select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"77000000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal2"}',
  true
);
set local role authenticated;
select is(public.can_post_in_community_channel(current_setting('test.alumni_channel_id')::uuid), true, 'alumni can post in alumni channel');

reset role;
select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"77000000-0000-0000-0000-000000000002","role":"authenticated","aal":"aal2"}',
  true
);
set local role authenticated;
select is(public.can_post_in_community_channel(current_setting('test.alumni_channel_id')::uuid), false, 'active member cannot post in alumni channel');

-- =====================================================================
-- 4. Channel admin accepts alumni visibility and rejects invalid values
-- =====================================================================
reset role;
select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"77000000-0000-0000-0000-000000000004","role":"authenticated","aal":"aal2"}',
  true
);
set local role authenticated;
select ok(
  public.upsert_community_channel(
    null, 'alumni-announcements', 'Alumni Announcements', 'Alumni announcements',
    'alumni', 'discussion', null, false, false, 0
  ) is not null,
  'moderator can create alumni channel via upsert_community_channel'
);
select throws_ok(
  $$select public.upsert_community_channel(
      null, 'bad-visibility', 'Bad Visibility', 'Invalid',
      'bogus', 'discussion', null, false, false, 0
    )$$,
  '22023',
  'Invalid channel visibility',
  'upsert_community_channel rejects unknown visibility values'
);

-- =====================================================================
-- 5. Alumni event eligibility
-- =====================================================================
reset role;
select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"77000000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal2"}',
  true
);
set local role authenticated;
select ok(
  public.register_for_event(current_setting('test.alumni_event_id')::uuid) is not null,
  'alumni can register for alumni-eligible event'
);
select throws_ok(
  $$select public.register_for_event(current_setting('test.members_event_id')::uuid)$$,
  '42501',
  'This event is open to active club members only',
  'alumni cannot register for members-only event'
);

reset role;
select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"77000000-0000-0000-0000-000000000002","role":"authenticated","aal":"aal2"}',
  true
);
set local role authenticated;
select throws_ok(
  $$select public.register_for_event(current_setting('test.alumni_event_id')::uuid)$$,
  '42501',
  'This event is open to alumni only',
  'active member cannot register for alumni-only event'
);

-- =====================================================================
-- 6. Alumni directory view
-- =====================================================================
reset role;
select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"77000000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal2"}',
  true
);
set local role authenticated;
select is(
  (select count(*)::integer from public.list_alumni_directory()),
  2,
  'alumni viewer sees both alumni profiles'
);
select is(
  (select membership_ended_at from public.list_alumni_directory() where user_id = '77000000-0000-0000-0000-000000000005'),
  '2026-05-01 00:00:00+00'::timestamptz,
  'membership_ended_at reflects the recorded alumni transition'
);
select is(
  (select count(*)::integer from public.list_alumni_directory(p_skill => 'kubernetes')),
  1,
  'skill filter narrows the alumni directory'
);
select is(
  (select count(*)::integer from public.list_alumni_directory(p_query => 'Nadia')),
  1,
  'query filter narrows the alumni directory'
);

reset role;
select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"77000000-0000-0000-0000-000000000003","role":"authenticated","aal":"aal2"}',
  true
);
set local role authenticated;
select is(
  (select count(*)::integer from public.list_alumni_directory()),
  1,
  'registered viewer only sees public-visibility alumni'
);
select is(
  (select user_id from public.list_alumni_directory()),
  '77000000-0000-0000-0000-000000000005'::uuid,
  'registered viewer sees the public-visibility alumni profile'
);

reset role;
select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"77000000-0000-0000-0000-000000000002","role":"authenticated","aal":"aal2"}',
  true
);
set local role authenticated;
select is(
  (select count(*)::integer from public.list_alumni_directory()),
  2,
  'active member viewer sees the full alumni directory'
);
select is(
  (select count(*)::integer from public.list_alumni_directory() where user_id = '77000000-0000-0000-0000-000000000006'),
  0,
  'suspended alumni account is excluded from the alumni directory'
);
select is(
  (select count(*)::integer from public.list_alumni_directory() where user_id = '77000000-0000-0000-0000-000000000002'),
  0,
  'active member is excluded from the alumni directory'
);

reset role;
select pg_temp.test_set_claims('request.jwt.claims', '', true);
set local role anon;
select throws_ok(
  'select public.list_alumni_directory()',
  '42501',
  'permission denied for function list_alumni_directory',
  'anon cannot call the alumni directory'
);

-- =====================================================================
-- 7. Activity feed carries alumni-channel posts to alumni only
-- =====================================================================
reset role;
select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"77000000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal2"}',
  true
);
set local role authenticated;
select is(
  (select count(*)::integer from public.list_community_activity_feed('discussions', 50, 0) where title = 'Alumni kickoff'),
  1,
  'alumni viewer sees alumni-channel post in the activity feed'
);

reset role;
select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"77000000-0000-0000-0000-000000000002","role":"authenticated","aal":"aal2"}',
  true
);
set local role authenticated;
select is(
  (select count(*)::integer from public.list_community_activity_feed('discussions', 50, 0) where title = 'Alumni kickoff'),
  0,
  'active member does not see alumni-channel post in the activity feed'
);

-- =====================================================================
-- 8. Alumni lose active-membership privileges (PRD §15.3 boundary)
-- =====================================================================
reset role;
select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"77000000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal2"}',
  true
);
set local role authenticated;
select is(public.is_active_member('77000000-0000-0000-0000-000000000001'), false, 'alumni is not an active member');

reset role;
select * from finish();
rollback;

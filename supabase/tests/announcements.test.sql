begin;
\ir helpers/rbac-fixtures.inc

select plan(20);

insert into auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at
) values
  (
    '51000000-0000-0000-0000-000000000001',
    '00000000-0000-0000-0000-000000000000',
    'authenticated', 'authenticated', 'ann-president@example.test',
    crypt('temporary-test-password', gen_salt('bf')), now(),
    '{"provider":"email","providers":["email"]}', '{"full_name":"Ann President"}', now(), now()
  ),
  (
    '51000000-0000-0000-0000-000000000002',
    '00000000-0000-0000-0000-000000000000',
    'authenticated', 'authenticated', 'ann-secretary@example.test',
    crypt('temporary-test-password', gen_salt('bf')), now(),
    '{"provider":"email","providers":["email"]}', '{"full_name":"Ann Secretary"}', now(), now()
  ),
  (
    '51000000-0000-0000-0000-000000000003',
    '00000000-0000-0000-0000-000000000000',
    'authenticated', 'authenticated', 'ann-member@example.test',
    crypt('temporary-test-password', gen_salt('bf')), now(),
    '{"provider":"email","providers":["email"]}', '{"full_name":"Ann Member"}', now(), now()
  ),
  (
    '51000000-0000-0000-0000-000000000004',
    '00000000-0000-0000-0000-000000000000',
    'authenticated', 'authenticated', 'ann-alumni@example.test',
    crypt('temporary-test-password', gen_salt('bf')), now(),
    '{"provider":"email","providers":["email"]}', '{"full_name":"Ann Alumni"}', now(), now()
  );

insert into public.leadership_assignments (user_id, role_id)
select '51000000-0000-0000-0000-000000000001', id from public.roles where key = 'president';

insert into public.leadership_assignments (user_id, role_id)
select '51000000-0000-0000-0000-000000000002', id from public.roles where key = 'secretary';

insert into public.memberships (user_id, status, started_at, expires_at)
values
  ('51000000-0000-0000-0000-000000000003', 'active', now(), null),
  ('51000000-0000-0000-0000-000000000004', 'alumni', now() - interval '1 year', now() - interval '1 day');

select ok(
  not has_function_privilege('anon', 'public.list_admin_announcements()', 'EXECUTE'),
  'anonymous visitors cannot list admin announcements'
);

select pg_temp.prepare_rbac_fixture();
set local role authenticated;
select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"51000000-0000-0000-0000-000000000002","role":"authenticated","aal":"aal2"}',
  true
);

select is(
  public.publish_announcement(
    public.save_announcement(
      null,
      'Routine club update',
      'Weekly open-source sync on Friday.',
      'Join us in the CS seminar hall for project demos and issue triage.',
      'public',
      'routine',
      null
    ),
    null
  ),
  'published',
  'secretary can publish a routine announcement directly'
);

select is(
  public.publish_announcement(
    public.save_announcement(
      null,
      'Sensitive policy update',
      'Important governance notice for club members.',
      'Updated club election schedule requires presidential approval before publication.',
      'members',
      'sensitive',
      null
    ),
    null
  ),
  'pending_approval',
  'sensitive announcements from secretary require presidential approval'
);

select throws_ok(
  $$select public.approve_announcement(announcement_id)
    from public.list_admin_announcements()
    where title = 'Sensitive policy update'$$,
  '42501',
  'Announcement approval permission is required',
  'secretary cannot approve a sensitive announcement'
);

select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"51000000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal2"}',
  true
);

select is(
  public.approve_announcement(announcement_id),
  'published',
  'president can approve and publish a sensitive announcement'
)
from public.list_admin_announcements()
where title = 'Sensitive policy update';

select is(
  public.publish_announcement(
    public.save_announcement(
      null,
      'Self approval check',
      'A sensitive announcement for approval checks.',
      'The author must not be able to approve this announcement alone.',
      'members',
      'sensitive',
      null
    ),
    null
  ),
  'pending_approval',
  'authors cannot publish their own sensitive announcements directly'
);

select throws_ok(
  $$select public.approve_announcement(announcement_id)
    from public.list_admin_announcements()
    where title = 'Self approval check'$$,
  '42501',
  'Announcement authors cannot approve their own announcements',
  'authors cannot approve their own sensitive announcements'
);

select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"51000000-0000-0000-0000-000000000002","role":"authenticated","aal":"aal2"}',
  true
);

select set_config(
  'tests.scheduled_id',
  public.save_announcement(
    null,
    'Scheduled sensitive update',
    'A scheduled announcement for edit checks.',
    'This sensitive content must be reviewed again after editing.',
    'members',
    'sensitive',
    null
  )::text,
  true
);

select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"51000000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal2"}',
  true
);

select is(
  public.publish_announcement(current_setting('tests.scheduled_id')::uuid, now() + interval '1 day'),
  'scheduled',
  'president can schedule another author''s sensitive announcement'
);

select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"51000000-0000-0000-0000-000000000002","role":"authenticated","aal":"aal2"}',
  true
);

select public.save_announcement(
  current_setting('tests.scheduled_id')::uuid,
  'Edited scheduled sensitive update',
  'The scheduled announcement has changed.',
  'Changing sensitive content must clear the prior approval.',
  'members',
  'sensitive',
  null
);

select is(
  (select status from public.list_admin_announcements() where announcement_id = current_setting('tests.scheduled_id')::uuid),
  'pending_approval',
  'editing scheduled sensitive content requires approval again'
);

select is(
  (select approved_by_name from public.list_admin_announcements() where announcement_id = current_setting('tests.scheduled_id')::uuid),
  null::text,
  'editing scheduled sensitive content clears approval'
);

reset role;
update public.announcements
set expires_at = now() - interval '1 minute'
where id = current_setting('tests.scheduled_id')::uuid;
set local role authenticated;
select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"51000000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal2"}',
  true
);

select throws_ok(
  $$select public.approve_announcement(current_setting('tests.scheduled_id')::uuid)$$,
  '22023',
  'Expired announcements cannot be approved',
  'expired sensitive announcements return an actionable approval error'
);

select is(
  public.publish_announcement(
    public.save_announcement(
      null,
      'Alumni meetup',
      'Annual alumni networking session.',
      'Details for graduated OSS Club alumni.',
      'alumni',
      'routine',
      null
    ),
    null
  ),
  'published',
  'president can publish an alumni-only announcement'
);

select is(
  public.toggle_announcement_pin(announcement_id, true),
  true,
  'authorized manager can pin an announcement'
)
from public.list_admin_announcements()
where title = 'Routine club update';

reset role;
set local role anon;

select is(
  (select count(*) from public.list_visible_announcements(20)),
  1::bigint,
  'anonymous visitor sees only public published announcements'
);

reset role;
set local role authenticated;
select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"51000000-0000-0000-0000-000000000003","role":"authenticated","aal":"aal1"}',
  true
);

select is(
  (select count(*) from public.list_visible_announcements(20)),
  2::bigint,
  'active member sees public and member-only announcements'
);

select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"51000000-0000-0000-0000-000000000004","role":"authenticated","aal":"aal1"}',
  true
);

select is(
  (select count(*) from public.list_visible_announcements(20)),
  2::bigint,
  'alumni user sees public and alumni-only announcements'
);

select is(
  (select count(*) from public.list_visible_announcements(20) where title = 'Sensitive policy update'),
  0::bigint,
  'alumni user does not see members-only announcements'
);

select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"51000000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal2"}',
  true
);

select is(
  (select revision_count from public.list_admin_announcements() where title = 'Routine club update'),
  1::bigint,
  'saving an announcement records a revision'
);

select lives_ok(
  $$select public.archive_announcement(announcement_id)
    from public.list_admin_announcements()
    where title = 'Routine club update'$$,
  'authorized manager can archive an announcement'
);

reset role;
set local role anon;

select is(
  (select count(*) from public.list_visible_announcements(20)),
  0::bigint,
  'archived announcements are hidden from public view'
);

reset role;
select * from finish();
rollback;

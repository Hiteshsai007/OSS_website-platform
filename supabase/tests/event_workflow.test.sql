begin;
\ir helpers/rbac-fixtures.inc

select plan(32);

insert into auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at
) values
  (
    '12000000-0000-0000-0000-000000000001',
    '00000000-0000-0000-0000-000000000000',
    'authenticated', 'authenticated', 'event-manager@example.test',
    crypt('temporary-test-password', gen_salt('bf')), now(),
    '{"provider":"email","providers":["email"]}', '{"full_name":"Event Manager"}', now(), now()
  ),
  (
    '12000000-0000-0000-0000-000000000002',
    '00000000-0000-0000-0000-000000000000',
    'authenticated', 'authenticated', 'attendee@example.test',
    crypt('temporary-test-password', gen_salt('bf')), now(),
    '{"provider":"email","providers":["email"]}', '{"full_name":"Attendee"}', now(), now()
  ),
  (
    '12000000-0000-0000-0000-000000000003',
    '00000000-0000-0000-0000-000000000000',
    'authenticated', 'authenticated', 'member@example.test',
    crypt('temporary-test-password', gen_salt('bf')), now(),
    '{"provider":"email","providers":["email"]}', '{"full_name":"Club Member"}', now(), now()
  ),
  (
    '12000000-0000-0000-0000-000000000004',
    '00000000-0000-0000-0000-000000000000',
    'authenticated', 'authenticated', 'unverified@example.test',
    crypt('temporary-test-password', gen_salt('bf')), null,
    '{"provider":"email","providers":["email"]}', '{"full_name":"Unverified"}', now(), now()
  );

insert into public.memberships (user_id, status, started_at)
values ('12000000-0000-0000-0000-000000000003', 'active', now());

insert into public.leadership_assignments (user_id, role_id)
select '12000000-0000-0000-0000-000000000001', id
from public.roles
where key = 'president';

insert into public.events (
  id, slug, title, summary, starts_at, ends_at, eligibility, status,
  capacity, waitlist_enabled, registration_opens_at, registration_closes_at
) values
  (
    '22000000-0000-0000-0000-000000000001',
    'open-workshop', 'Open Workshop', 'A public workshop.',
    now() + interval '1 day', now() + interval '1 day 2 hours', 'public', 'published',
    1, true, now() - interval '1 hour', now() + interval '12 hours'
  ),
  (
    '22000000-0000-0000-0000-000000000002',
    'member-meetup', 'Member Meetup', 'An active-member event.',
    now() + interval '2 days', now() + interval '2 days 2 hours', 'members', 'published',
    null, false, now() - interval '1 hour', now() + interval '1 day'
  ),
  (
    '22000000-0000-0000-0000-000000000003',
    'draft-event', 'Draft Event', 'An unpublished event.',
    now() + interval '3 days', now() + interval '3 days 2 hours', 'public', 'draft',
    null, false, now() - interval '1 hour', now() + interval '2 days'
  );

set local role anon;
select is(
  (select count(*) from public.events),
  2::bigint,
  'anonymous visitors see published events only'
);
select ok(
  not has_table_privilege('anon', 'public.event_registrations', 'SELECT'),
  'anonymous visitors cannot read registration records'
);

reset role;
select pg_temp.prepare_rbac_fixture();
set local role authenticated;
select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"12000000-0000-0000-0000-000000000002","role":"authenticated","aal":"aal1"}',
  true
);

select is(
  (select count(*) from public.events where status = 'draft'),
  0::bigint,
  'attendees cannot see draft events'
);
select ok(
  not public.has_permission('events.manage'),
  'attendees do not have event management permission'
);
select ok(
  not has_table_privilege('authenticated', 'public.event_registrations', 'INSERT'),
  'attendees cannot directly create registration records'
);
select lives_ok(
  $$select public.register_for_event('22000000-0000-0000-0000-000000000001')$$,
  'a verified attendee can register for a published public event'
);
select is(
  (select status from public.event_registrations
   where event_id = '22000000-0000-0000-0000-000000000001'
     and user_id = '12000000-0000-0000-0000-000000000002'),
  'registered',
  'instant registration is confirmed'
);
select is(
  public.register_for_event('22000000-0000-0000-0000-000000000001'),
  (select id from public.event_registrations
   where event_id = '22000000-0000-0000-0000-000000000001'
     and user_id = '12000000-0000-0000-0000-000000000002'),
  'retries return the existing registration'
);

select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"12000000-0000-0000-0000-000000000003","role":"authenticated","aal":"aal1"}',
  true
);
select lives_ok(
  $$select public.register_for_event('22000000-0000-0000-0000-000000000001')$$,
  'a second attendee can join a full event waitlist'
);
select is(
  (select status from public.event_registrations
   where event_id = '22000000-0000-0000-0000-000000000001'
     and user_id = '12000000-0000-0000-0000-000000000003'),
  'waitlisted',
  'full event registration is waitlisted when enabled'
);

select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"12000000-0000-0000-0000-000000000002","role":"authenticated","aal":"aal1"}',
  true
);
select lives_ok(
  $$select public.cancel_event_registration('22000000-0000-0000-0000-000000000001')$$,
  'an attendee can cancel before the event starts'
);
reset role;
select is(
  (select status from public.event_registrations
   where event_id = '22000000-0000-0000-0000-000000000001'
     and user_id = '12000000-0000-0000-0000-000000000003'),
  'registered',
  'cancellation promotes the earliest waitlisted attendee'
);
set local role authenticated;
select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"12000000-0000-0000-0000-000000000002","role":"authenticated","aal":"aal1"}',
  true
);
select lives_ok(
  $$select public.register_for_event('22000000-0000-0000-0000-000000000001')$$,
  'an attendee can register again after cancelling'
);
select is(
  (select status from public.event_registrations
   where event_id = '22000000-0000-0000-0000-000000000001'
     and user_id = '12000000-0000-0000-0000-000000000002'),
  'waitlisted',
  'a re-registering attendee joins the waitlist when the promoted seat is filled'
);
select throws_ok(
  $$select public.register_for_event('22000000-0000-0000-0000-000000000002')$$,
  '42501',
  'This event is open to active club members only',
  'non-members cannot register for members-only events'
);

select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"12000000-0000-0000-0000-000000000003","role":"authenticated","aal":"aal1"}',
  true
);
select lives_ok(
  $$select public.register_for_event('22000000-0000-0000-0000-000000000002')$$,
  'active members can register for members-only events'
);
select is(
  (select status from public.event_registrations
   where event_id = '22000000-0000-0000-0000-000000000002'
     and user_id = '12000000-0000-0000-0000-000000000003'),
  'registered',
  'member registration is confirmed'
);

select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"12000000-0000-0000-0000-000000000004","role":"authenticated","aal":"aal1"}',
  true
);
select throws_ok(
  $$select public.register_for_event('22000000-0000-0000-0000-000000000001')$$,
  '42501',
  'Verify your email address before registering',
  'unverified accounts cannot register'
);

select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"12000000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal2"}',
  true
);
select ok(
  public.has_permission('events.manage'),
  'authorized officers have event management permission'
);
select is(
  (select count(*) from public.events where status = 'draft'),
  1::bigint,
  'event managers can see unpublished events'
);
select lives_ok(
  $$insert into public.events (
      id, slug, title, summary, starts_at, ends_at, status, created_by
    ) values (
      '22000000-0000-0000-0000-000000000004',
      'managed-event', 'Managed Event', 'An event created by an authorized manager.',
      now() + interval '4 days', now() + interval '4 days 2 hours',
      'draft', auth.uid()
    )$$,
  'authorized event managers can create draft events'
);
select lives_ok(
  $$update public.events set status = 'published'
    where id = '22000000-0000-0000-0000-000000000004'$$,
  'authorized event managers can publish draft events'
);
select is(
  (select status from public.events where id = '22000000-0000-0000-0000-000000000004'),
  'published',
  'event publication status is updated'
);

reset role;
insert into public.events (
  id, slug, title, summary, starts_at, ends_at, eligibility, status,
  registration_opens_at, registration_closes_at
) values
  (
    '22000000-0000-0000-0000-000000000005',
    'finished-event', 'Finished Event', 'An event ready for attendance.',
    now() - interval '3 days', now() - interval '2 days', 'public', 'completed',
    now() - interval '5 days', now() - interval '4 days'
  ),
  (
    '22000000-0000-0000-0000-000000000006',
    'future-attendance-event', 'Future Event', 'An event not yet ready for attendance.',
    now() + interval '1 day', now() + interval '1 day 2 hours', 'public', 'published',
    now() - interval '1 hour', now() + interval '12 hours'
  );
insert into public.event_registrations (id, event_id, user_id, status)
values
  (
    '32000000-0000-0000-0000-000000000001',
    '22000000-0000-0000-0000-000000000005',
    '12000000-0000-0000-0000-000000000002',
    'registered'
  ),
  (
    '32000000-0000-0000-0000-000000000002',
    '22000000-0000-0000-0000-000000000005',
    '12000000-0000-0000-0000-000000000003',
    'pending_approval'
  ),
  (
    '32000000-0000-0000-0000-000000000003',
    '22000000-0000-0000-0000-000000000006',
    '12000000-0000-0000-0000-000000000002',
    'registered'
  );
set local role authenticated;
select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"12000000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal2"}',
  true
);
select lives_ok(
  $$select public.mark_event_attendance(
    '22000000-0000-0000-0000-000000000005',
    '32000000-0000-0000-0000-000000000001',
    'attended'
  )$$,
  'an authorized manager can record attendance after an event ends'
);
select is(
  (select status from public.event_registrations
   where id = '32000000-0000-0000-0000-000000000001'),
  'attended',
  'attendance status is saved'
);
reset role;
select is(
  (select count(*) from public.notifications
   where user_id = '12000000-0000-0000-0000-000000000002'
     and category = 'attendance'),
  1::bigint,
  'recording attendance creates an in-app notification'
);
set local role authenticated;
select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"12000000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal2"}',
  true
);
select lives_ok(
  $$select public.mark_event_attendance(
    '22000000-0000-0000-0000-000000000005',
    '32000000-0000-0000-0000-000000000001',
    'absent'
  )$$,
  'an authorized manager can correct an attendance decision'
);
select is(
  (select status from public.event_registrations
   where id = '32000000-0000-0000-0000-000000000001'),
  'absent',
  'corrected attendance status is saved'
);
select throws_ok(
  $$select public.mark_event_attendance(
    '22000000-0000-0000-0000-000000000005',
    '32000000-0000-0000-0000-000000000002',
    'attended'
  )$$,
  '22023',
  'Only confirmed registrations can be marked for attendance',
  'pending registrations cannot be marked for attendance'
);
select throws_ok(
  $$select public.mark_event_attendance(
    '22000000-0000-0000-0000-000000000006',
    '32000000-0000-0000-0000-000000000003',
    'attended'
  )$$,
  '22023',
  'Attendance can only be recorded after the event ends',
  'attendance cannot be recorded before an event ends'
);
select throws_ok(
  $$select public.mark_event_attendance(
    '22000000-0000-0000-0000-000000000005',
    '32000000-0000-0000-0000-000000000001',
    'registered'
  )$$,
  '22023',
  'Attendance status must be attended or absent',
  'the RPC rejects non-attendance statuses'
);
select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"12000000-0000-0000-0000-000000000002","role":"authenticated","aal":"aal1"}',
  true
);
select throws_ok(
  $$select public.mark_event_attendance(
    '22000000-0000-0000-0000-000000000005',
    '32000000-0000-0000-0000-000000000001',
    'attended'
  )$$,
  '42501',
  'Event-management permission is required',
  'attendees cannot change attendance'
);

select * from finish();
rollback;

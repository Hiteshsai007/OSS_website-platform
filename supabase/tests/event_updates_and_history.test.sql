begin;
\ir helpers/rbac-fixtures.inc

select plan(32);

insert into auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at
) values
  (
    '89500000-0000-0000-0000-000000000001',
    '00000000-0000-0000-0000-000000000000',
    'authenticated', 'authenticated', 'ops-manager@example.test',
    crypt('temporary-test-password', gen_salt('bf')), now(),
    '{"provider":"email","providers":["email"]}', '{"full_name":"Event Manager"}', now(), now()
  ),
  (
    '89500000-0000-0000-0000-000000000002',
    '00000000-0000-0000-0000-000000000000',
    'authenticated', 'authenticated', 'ops-registered@example.test',
    crypt('temporary-test-password', gen_salt('bf')), now(),
    '{"provider":"email","providers":["email"]}', '{"full_name":"Registered Attendee"}', now(), now()
  ),
  (
    '89500000-0000-0000-0000-000000000003',
    '00000000-0000-0000-0000-000000000000',
    'authenticated', 'authenticated', 'ops-waitlisted@example.test',
    crypt('temporary-test-password', gen_salt('bf')), now(),
    '{"provider":"email","providers":["email"]}', '{"full_name":"Waitlisted Attendee"}', now(), now()
  ),
  (
    '89500000-0000-0000-0000-000000000004',
    '00000000-0000-0000-0000-000000000000',
    'authenticated', 'authenticated', 'ops-opted-out@example.test',
    crypt('temporary-test-password', gen_salt('bf')), now(),
    '{"provider":"email","providers":["email"]}', '{"full_name":"Opted Out Attendee"}', now(), now()
  ),
  (
    '89500000-0000-0000-0000-000000000005',
    '00000000-0000-0000-0000-000000000000',
    'authenticated', 'authenticated', 'ops-cancelled@example.test',
    crypt('temporary-test-password', gen_salt('bf')), now(),
    '{"provider":"email","providers":["email"]}', '{"full_name":"Cancelled Attendee"}', now(), now()
  );

insert into public.leadership_assignments (user_id, role_id)
select '89500000-0000-0000-0000-000000000001', id
from public.roles
where key = 'president';

insert into public.notification_preferences (user_id, category, in_app_enabled)
values
  ('89500000-0000-0000-0000-000000000002', 'events', true),
  ('89500000-0000-0000-0000-000000000003', 'events', true),
  ('89500000-0000-0000-0000-000000000004', 'events', false),
  ('89500000-0000-0000-0000-000000000005', 'events', true)
on conflict (user_id, category)
do update set in_app_enabled = excluded.in_app_enabled;

insert into public.events (
  id, slug, title, summary, starts_at, ends_at, location, status,
  capacity, waitlist_enabled, registration_opens_at
) values
  (
    '22500000-0000-0000-0000-000000000001',
    'ops-published-event', 'OSS Summit', 'A published community event.',
    now() + interval '5 days', now() + interval '5 days 2 hours',
    'Main Auditorium', 'published', 10, true, now() - interval '1 hour'
  ),
  (
    '22500000-0000-0000-0000-000000000002',
    'ops-draft-event', 'Draft Workshop', 'An unpublished event.',
    now() + interval '6 days', now() + interval '6 days 2 hours',
    'Lab 101', 'draft', 10, false, now() - interval '1 hour'
  ),
  (
    '22500000-0000-0000-0000-000000000003',
    'ops-finished-event', 'Completed Sprint', 'A finished event for attendance history.',
    now() - interval '3 days', now() - interval '2 days',
    'Seminar Hall', 'completed', 10, false, now() - interval '5 days'
  );

insert into public.event_registrations (id, event_id, user_id, status)
values
  (
    '32500000-0000-0000-0000-000000000001',
    '22500000-0000-0000-0000-000000000001',
    '89500000-0000-0000-0000-000000000002',
    'registered'
  ),
  (
    '32500000-0000-0000-0000-000000000002',
    '22500000-0000-0000-0000-000000000001',
    '89500000-0000-0000-0000-000000000003',
    'waitlisted'
  ),
  (
    '32500000-0000-0000-0000-000000000003',
    '22500000-0000-0000-0000-000000000001',
    '89500000-0000-0000-0000-000000000004',
    'approved'
  ),
  (
    '32500000-0000-0000-0000-000000000004',
    '22500000-0000-0000-0000-000000000001',
    '89500000-0000-0000-0000-000000000005',
    'cancelled'
  ),
  (
    '32500000-0000-0000-0000-000000000005',
    '22500000-0000-0000-0000-000000000002',
    '89500000-0000-0000-0000-000000000002',
    'registered'
  ),
  (
    '32500000-0000-0000-0000-000000000006',
    '22500000-0000-0000-0000-000000000003',
    '89500000-0000-0000-0000-000000000002',
    'approved'
  );

-- 1-6: Table and RPC privilege boundaries
select ok(
  not has_table_privilege('anon', 'public.event_registration_status_history', 'SELECT'),
  'anonymous clients cannot read registration status history'
);

select ok(
  not has_table_privilege('authenticated', 'public.event_registration_status_history', 'INSERT'),
  'authenticated clients cannot insert directly into status history'
);

select ok(
  not has_table_privilege('authenticated', 'public.event_registration_status_history', 'UPDATE'),
  'authenticated clients cannot update status history'
);

select ok(
  not has_table_privilege('authenticated', 'public.event_registration_status_history', 'DELETE'),
  'authenticated clients cannot delete status history'
);

select ok(
  not has_function_privilege('anon', 'public.list_event_registration_status_history(uuid, timestamptz, bigint, integer)', 'EXECUTE'),
  'anonymous clients cannot call list_event_registration_status_history'
);

select ok(
  has_function_privilege('authenticated', 'public.list_event_registration_status_history(uuid, timestamptz, bigint, integer)', 'EXECUTE'),
  'authenticated clients can invoke the permission-checked history RPC'
);

-- 7: Append-only trigger protection
select throws_ok(
  $$update public.event_registration_status_history
    set to_status = 'attended'
    where registration_id = '32500000-0000-0000-0000-000000000006'$$,
  '42501',
  'Event registration status history is append-only',
  'status history rows cannot be updated after creation'
);

select throws_ok(
  $$update public.event_registration_status_history
    set actor_id = null
    where registration_id = '32500000-0000-0000-0000-000000000006'$$,
  '42501',
  'Event registration status history is append-only',
  'actor_id cannot be cleared while the actor account still exists'
);

-- 8: Initial status history row on registration insert
select is(
  (select count(*)
   from public.event_registration_status_history
   where registration_id = '32500000-0000-0000-0000-000000000006'
     and from_status is null
     and to_status = 'approved'),
  1::bigint,
  'creating a registration records an initial status history entry'
);

-- 9-11: Attendance updates record timestamped history transitions with actor
select pg_temp.prepare_rbac_fixture();
set local role authenticated;
select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"89500000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal2"}',
  true
);

select public.mark_event_attendance(
  '22500000-0000-0000-0000-000000000003',
  '32500000-0000-0000-0000-000000000006',
  'attended'
);

select public.mark_event_attendance(
  '22500000-0000-0000-0000-000000000003',
  '32500000-0000-0000-0000-000000000006',
  'absent'
);

reset role;

select is(
  (select count(*)
   from public.event_registration_status_history
   where registration_id = '32500000-0000-0000-0000-000000000006'
     and from_status = 'approved'
     and to_status = 'attended'
     and actor_id = '89500000-0000-0000-0000-000000000001'),
  1::bigint,
  'marking attendance records an approved-to-attended transition with the organizer actor'
);

select is(
  (select count(*)
   from public.event_registration_status_history
   where registration_id = '32500000-0000-0000-0000-000000000006'
     and from_status = 'attended'
     and to_status = 'absent'
     and actor_id = '89500000-0000-0000-0000-000000000001'),
  1::bigint,
  'correcting attendance records an attended-to-absent transition with the organizer actor'
);

select is(
  (select count(*)
   from public.event_registration_status_history
   where registration_id = '32500000-0000-0000-0000-000000000006'),
  3::bigint,
  'all status transitions are retained for the registration'
);

-- 12-17: RLS and AAL2 enforcement on reading status history
set local role authenticated;
select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"89500000-0000-0000-0000-000000000002","role":"authenticated","aal":"aal1"}',
  true
);

select is(
  (select count(*) from public.event_registration_status_history),
  0::bigint,
  'non-organizer attendees cannot read status history directly under RLS'
);

select throws_ok(
  $$select * from public.list_event_registration_status_history('22500000-0000-0000-0000-000000000003')$$,
  '42501',
  'Event-management permission is required',
  'non-organizer attendees cannot call list_event_registration_status_history'
);

select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"89500000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal1"}',
  true
);

select is(
  (select count(*) from public.event_registration_status_history),
  0::bigint,
  'organizers without AAL2 MFA cannot read status history directly'
);

select throws_ok(
  $$select * from public.list_event_registration_status_history('22500000-0000-0000-0000-000000000003')$$,
  '42501',
  'Event-management permission is required',
  'organizers without AAL2 MFA cannot call list_event_registration_status_history'
);

select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"89500000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal2"}',
  true
);

select is(
  (select count(*)
   from public.event_registration_status_history
   where event_id = '22500000-0000-0000-0000-000000000003'),
  3::bigint,
  'AAL2 organizers can read status history directly under RLS'
);

select is(
  (select count(*)
   from public.list_event_registration_status_history('22500000-0000-0000-0000-000000000003')
   where actor_display_name = 'Event Manager'),
  2::bigint,
  'AAL2 organizers receive actor display names from list_event_registration_status_history'
);

select is(
  (select count(*)
   from public.list_event_registration_status_history(
     '22500000-0000-0000-0000-000000000003',
     (select created_at
      from public.list_event_registration_status_history('22500000-0000-0000-0000-000000000003')
      limit 1),
     (select id
      from public.list_event_registration_status_history('22500000-0000-0000-0000-000000000003')
      limit 1)
   )),
  2::bigint,
  'cursor pagination returns only strictly older history rows without repeating the cursor row'
);

-- 18-27: Notification fan-out on draft edits, reschedule, location change, and cancellation
update public.events
set starts_at = starts_at + interval '1 day',
    ends_at = ends_at + interval '1 day',
    location = 'Lab 202'
where id = '22500000-0000-0000-0000-000000000002';

reset role;
select is(
  (select location from public.events where id = '22500000-0000-0000-0000-000000000002'),
  'Lab 202',
  'draft event update persisted before verifying zero notifications'
);

select is(
  (select count(*)
   from public.notifications
   where category = 'events'
     and title <> 'Event registration received'
     and user_id in (
       '89500000-0000-0000-0000-000000000002',
       '89500000-0000-0000-0000-000000000003',
       '89500000-0000-0000-0000-000000000004',
       '89500000-0000-0000-0000-000000000005'
     )),
  0::bigint,
  'editing schedule or location on a draft event sends no notifications'
);

set local role authenticated;
select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"89500000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal2"}',
  true
);

update public.events
set title = 'OSS Summit 2026'
where id = '22500000-0000-0000-0000-000000000001';

reset role;
select is(
  (select count(*)
   from public.notifications
   where category = 'events'
     and title <> 'Event registration received'
     and user_id in (
       '89500000-0000-0000-0000-000000000002',
       '89500000-0000-0000-0000-000000000003'
     )),
  0::bigint,
  'updating only the event title sends no operational notifications'
);

set local role authenticated;
select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"89500000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal2"}',
  true
);

update public.events
set starts_at = starts_at + interval '2 hours',
    ends_at = ends_at + interval '2 hours'
where id = '22500000-0000-0000-0000-000000000001';

reset role;
select results_eq(
  $$select user_id
    from public.notifications
    where category = 'events'
      and title = 'Event rescheduled'
      and href = '/dashboard/events'
    order by user_id$$,
  $$values
    ('89500000-0000-0000-0000-000000000002'::uuid),
    ('89500000-0000-0000-0000-000000000003'::uuid)$$,
  'rescheduling a published event notifies each affected opted-in registrant once'
);

select is(
  (select count(*)
   from public.notifications
   where category = 'events'
     and user_id = '89500000-0000-0000-0000-000000000004'),
  0::bigint,
  'rescheduling respects an attendee opt-out for event notifications'
);

select is(
  (select count(*)
   from public.notifications
   where category = 'events'
     and user_id = '89500000-0000-0000-0000-000000000005'),
  0::bigint,
  'rescheduling does not notify cancelled registrants'
);

set local role authenticated;
select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"89500000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal2"}',
  true
);

update public.events
set location = 'Innovation Center Room 3'
where id = '22500000-0000-0000-0000-000000000001';

reset role;
select results_eq(
  $$select user_id
    from public.notifications
    where category = 'events'
      and title = 'Event location updated'
      and body like '%Innovation Center Room 3%'
    order by user_id$$,
  $$values
    ('89500000-0000-0000-0000-000000000002'::uuid),
    ('89500000-0000-0000-0000-000000000003'::uuid)$$,
  'updating an event location notifies each affected opted-in registrant once with the new location'
);

set local role authenticated;
select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"89500000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal2"}',
  true
);

update public.events
set ends_at = ends_at + interval '1 hour',
    location = 'Online Stream'
where id = '22500000-0000-0000-0000-000000000001';

reset role;
select results_eq(
  $$select user_id
    from public.notifications
    where category = 'events'
      and title = 'Event schedule and location updated'
    order by user_id$$,
  $$values
    ('89500000-0000-0000-0000-000000000002'::uuid),
    ('89500000-0000-0000-0000-000000000003'::uuid)$$,
  'changing both schedule and location sends one combined notification to each affected registrant'
);

set local role authenticated;
select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"89500000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal2"}',
  true
);

update public.events
set status = 'cancelled'
where id = '22500000-0000-0000-0000-000000000001';

reset role;
select results_eq(
  $$select user_id
    from public.notifications
    where category = 'events'
      and title = 'Event cancelled'
      and href = '/dashboard/events'
    order by user_id$$,
  $$values
    ('89500000-0000-0000-0000-000000000002'::uuid),
    ('89500000-0000-0000-0000-000000000003'::uuid)$$,
  'cancelling an event notifies each affected opted-in registrant once'
);

select is(
  (select count(*)
   from public.notifications
   where category = 'events'
     and title <> 'Event registration received'
     and user_id in (
       '89500000-0000-0000-0000-000000000004',
       '89500000-0000-0000-0000-000000000005'
     )),
  0::bigint,
  'cancellation respects notification opt-outs and excludes inactive registrants'
);

set local role authenticated;
select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"89500000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal2"}',
  true
);

update public.events
set location = 'Archived Venue'
where id = '22500000-0000-0000-0000-000000000001';

reset role;
select is(
  (select location from public.events where id = '22500000-0000-0000-0000-000000000001'),
  'Archived Venue',
  'already-cancelled event update persisted before verifying zero additional notifications'
);

select is(
  (select count(*)
   from public.notifications
   where category = 'events'
     and title <> 'Event registration received'
     and user_id in (
       '89500000-0000-0000-0000-000000000002',
       '89500000-0000-0000-0000-000000000003'
     )),
  8::bigint,
  'editing an already-cancelled event sends no additional notifications'
);

-- 29: Deleting an organizer account succeeds and clears actor_id while retaining history
select pg_temp.test_set_claims('request.jwt.claims', '', true);
delete from auth.users
where id = '89500000-0000-0000-0000-000000000001';

select is(
  (select count(*)
   from public.event_registration_status_history
   where registration_id = '32500000-0000-0000-0000-000000000006'
     and from_status in ('approved', 'attended')
     and actor_id is null),
  2::bigint,
  'deleting an organizer clears actor_id via ON DELETE SET NULL while preserving history rows'
);

select * from finish();
rollback;

begin;
\ir helpers/rbac-fixtures.inc

select plan(25);

insert into auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at
) values
  (
    '89400000-0000-0000-0000-000000000001',
    '00000000-0000-0000-0000-000000000000',
    'authenticated', 'authenticated', 'review-manager@example.test',
    crypt('temporary-test-password', gen_salt('bf')), now(),
    '{"provider":"email","providers":["email"]}', '{"full_name":"Event Manager"}', now(), now()
  ),
  (
    '89400000-0000-0000-0000-000000000002',
    '00000000-0000-0000-0000-000000000000',
    'authenticated', 'authenticated', 'review-attendee@example.test',
    crypt('temporary-test-password', gen_salt('bf')), now(),
    '{"provider":"email","providers":["email"]}', '{"full_name":"Review Attendee"}', now(), now()
  ),
  (
    '89400000-0000-0000-0000-000000000003',
    '00000000-0000-0000-0000-000000000000',
    'authenticated', 'authenticated', 'waitlisted-attendee@example.test',
    crypt('temporary-test-password', gen_salt('bf')), now(),
    '{"provider":"email","providers":["email"]}', '{"full_name":"Waitlisted Attendee"}', now(), now()
  ),
  (
    '89400000-0000-0000-0000-000000000004',
    '00000000-0000-0000-0000-000000000000',
    'authenticated', 'authenticated', 'unprivileged-attendee@example.test',
    crypt('temporary-test-password', gen_salt('bf')), now(),
    '{"provider":"email","providers":["email"]}', '{"full_name":"Unprivileged Attendee"}', now(), now()
  );

insert into public.leadership_assignments (user_id, role_id)
select '89400000-0000-0000-0000-000000000001', id
from public.roles
where key = 'president';

insert into public.notification_preferences (user_id, category, in_app_enabled)
values
  ('89400000-0000-0000-0000-000000000002', 'events', true),
  ('89400000-0000-0000-0000-000000000003', 'events', true),
  ('89400000-0000-0000-0000-000000000004', 'events', false)
on conflict (user_id, category)
do update set in_app_enabled = excluded.in_app_enabled;

insert into public.events (
  id, slug, title, summary, starts_at, ends_at, status, capacity,
  waitlist_enabled, approval_required, registration_opens_at
) values
  (
    '22400000-0000-0000-0000-000000000001',
    'approval-event', 'Approval Event', 'An event requiring registration approval.',
    now() + interval '2 days', now() + interval '2 days 2 hours', 'published',
    2, true, true, now() - interval '1 hour'
  ),
  (
    '22400000-0000-0000-0000-000000000002',
    'waitlist-review-event', 'Waitlist Review Event', 'A capacity-limited event with manual approval.',
    now() + interval '3 days', now() + interval '3 days 2 hours', 'published',
    1, true, true, now() - interval '1 hour'
  ),
  (
    '22400000-0000-0000-0000-000000000003',
    'starting-event', 'Starting Event', 'An event at its start time.',
    now(), now() + interval '2 hours', 'published',
    1, true, true, now() - interval '1 hour'
  ),
  (
    '22400000-0000-0000-0000-000000000004',
    'cancelled-review-event', 'Cancelled Event', 'A cancelled event.',
    now() + interval '2 days', now() + interval '2 days 2 hours', 'cancelled',
    1, true, true, now() - interval '1 hour'
  ),
  (
    '22400000-0000-0000-0000-000000000005',
    'unlimited-review-event', 'Unlimited Event', 'Approval was disabled after registrations arrived.',
    now() + interval '2 days', now() + interval '2 days 2 hours', 'published',
    null, true, false, now() - interval '1 hour'
  ),
  (
    '22400000-0000-0000-0000-000000000006',
    'full-review-event', 'Full Event', 'Another registration occupies the only place.',
    now() + interval '2 days', now() + interval '2 days 2 hours', 'published',
    1, true, true, now() - interval '1 hour'
  ),
  (
    '22400000-0000-0000-0000-000000000007',
    'waitlist-disabled-event', 'Waitlist Disabled Event', 'The waitlist was disabled after registrations arrived.',
    now() + interval '2 days', now() + interval '2 days 2 hours', 'published',
    1, false, true, now() - interval '1 hour'
  );

insert into public.event_registrations (id, event_id, user_id, status)
values
  (
    '32400000-0000-0000-0000-000000000001',
    '22400000-0000-0000-0000-000000000001',
    '89400000-0000-0000-0000-000000000002',
    'pending_approval'
  ),
  (
    '32400000-0000-0000-0000-000000000002',
    '22400000-0000-0000-0000-000000000002',
    '89400000-0000-0000-0000-000000000002',
    'pending_approval'
  ),
  (
    '32400000-0000-0000-0000-000000000003',
    '22400000-0000-0000-0000-000000000002',
    '89400000-0000-0000-0000-000000000003',
    'waitlisted'
  ),
  (
    '32400000-0000-0000-0000-000000000004',
    '22400000-0000-0000-0000-000000000002',
    '89400000-0000-0000-0000-000000000004',
    'waitlisted'
  ),
  (
    '32400000-0000-0000-0000-000000000005',
    '22400000-0000-0000-0000-000000000006',
    '89400000-0000-0000-0000-000000000003',
    'approved'
  );

-- The newest waitlisted candidate has the lowest ID, so time must take priority over ID.
insert into public.event_registrations (id, event_id, user_id, status, registered_at)
values (
  '32400000-0000-0000-0000-000000000000',
  '22400000-0000-0000-0000-000000000002',
  '89400000-0000-0000-0000-000000000001',
  'waitlisted',
  now() + interval '1 minute'
);

-- An opted-out attendee has pending requests on each of the boundary-case events.
insert into public.event_registrations (event_id, user_id, status)
select id, '89400000-0000-0000-0000-000000000004', 'pending_approval'
from public.events
where slug in (
  'starting-event', 'cancelled-review-event', 'unlimited-review-event',
  'full-review-event', 'waitlist-disabled-event'
);

-- Seed the same candidate across the three promotion scenarios.
insert into public.event_registrations (event_id, user_id, status)
select id, '89400000-0000-0000-0000-000000000001', 'waitlisted'
from public.events
where slug in ('unlimited-review-event', 'full-review-event', 'waitlist-disabled-event');

select ok(
  has_function_privilege('authenticated', 'public.review_event_registration(uuid, uuid, text)', 'EXECUTE'),
  'authenticated clients can call the permission-checked review function'
);

select ok(
  not has_function_privilege('anon', 'public.review_event_registration(uuid, uuid, text)', 'EXECUTE'),
  'anonymous clients cannot call the review function'
);

select ok(
  not has_table_privilege('authenticated', 'public.event_registrations', 'UPDATE'),
  'clients cannot bypass review and attendance functions with direct updates'
);

select pg_temp.prepare_rbac_fixture();
set local role authenticated;
select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"89400000-0000-0000-0000-000000000004","role":"authenticated","aal":"aal1"}',
  true
);

select throws_ok(
  $$select public.review_event_registration(
      '22400000-0000-0000-0000-000000000001',
      '32400000-0000-0000-0000-000000000001',
      'approve'
    )$$,
  '42501',
  'Event-management permission is required',
  'attendees cannot approve registrations'
);

select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"89400000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal2"}',
  true
);

select throws_ok(
  $$select public.review_event_registration(
      '22400000-0000-0000-0000-000000000001',
      '32400000-0000-0000-0000-000000000001',
      null
    )$$,
  '22023',
  'Registration decision must be approve or reject',
  'a null decision cannot change a registration'
);

select throws_ok(
  $$select public.review_event_registration(
      '22400000-0000-0000-0000-000000000099',
      '32400000-0000-0000-0000-000000000001',
      'approve'
    )$$,
  '22023',
  'Event was not found',
  'an unknown event is rejected'
);

select throws_ok(
  $$select public.review_event_registration(
      '22400000-0000-0000-0000-000000000001',
      '32400000-0000-0000-0000-000000000002',
      'approve'
    )$$,
  '22023',
  'Event registration was not found',
  'a pending registration from a different event cannot be reviewed'
);

select throws_ok(
  $$select public.review_event_registration(event_id, id, 'approve')
    from public.event_registrations
    where event_id = '22400000-0000-0000-0000-000000000003'$$,
  '22023',
  'Registrations can only be reviewed before a non-cancelled event starts',
  'a pending registration cannot be reviewed at the exact event start time'
);

select throws_ok(
  $$select public.review_event_registration(event_id, id, 'reject')
    from public.event_registrations
    where event_id = '22400000-0000-0000-0000-000000000004'$$,
  '22023',
  'Registrations can only be reviewed before a non-cancelled event starts',
  'a future event cannot be reviewed after it is cancelled'
);

select is(
  public.review_event_registration(
    '22400000-0000-0000-0000-000000000001',
    '32400000-0000-0000-0000-000000000001',
    'approve'
  ),
  'approved',
  'event managers can approve pending registrations'
);

select is(
  (select reviewed_by from public.event_registrations where id = '32400000-0000-0000-0000-000000000001'),
  '89400000-0000-0000-0000-000000000001'::uuid,
  'approval records the reviewing manager'
);

select ok(
  (select reviewed_at is not null from public.event_registrations where id = '32400000-0000-0000-0000-000000000001'),
  'approval records its review timestamp'
);

select throws_ok(
  $$select public.review_event_registration(
      '22400000-0000-0000-0000-000000000001',
      '32400000-0000-0000-0000-000000000001',
      'reject'
    )$$,
  '22023',
  'Only pending registrations can be reviewed',
  'review decisions cannot be repeated'
);

select is(
  public.review_event_registration(
    '22400000-0000-0000-0000-000000000002',
    '32400000-0000-0000-0000-000000000002',
    'reject'
  ),
  'rejected',
  'event managers can reject pending registrations'
);

select is(
  (select status from public.event_registrations where id = '32400000-0000-0000-0000-000000000003'),
  'pending_approval',
  'rejection breaks a tie in registration time by promoting the lower ID into the approval queue'
);

select is(
  (select status from public.event_registrations where id = '32400000-0000-0000-0000-000000000004'),
  'waitlisted',
  'rejection only promotes one candidate when two waitlisted registrations have the same timestamp'
);

select is(
  (select status from public.event_registrations where id = '32400000-0000-0000-0000-000000000000'),
  'waitlisted',
  'a lower registration ID cannot move a newer candidate ahead of earlier candidates'
);

select is(
  public.review_event_registration(event_id, id, 'reject'),
  'rejected',
  'the pending request can still be rejected after approval is disabled'
)
from public.event_registrations
where event_id = '22400000-0000-0000-0000-000000000005' and status = 'pending_approval';

select is(
  public.review_event_registration(event_id, id, 'reject'),
  'rejected',
  'the pending request can be rejected even if the event remains at capacity'
)
from public.event_registrations
where event_id = '22400000-0000-0000-0000-000000000006' and status = 'pending_approval';

select is(
  public.review_event_registration(event_id, id, 'reject'),
  'rejected',
  'the pending request can be rejected when the waitlist is disabled'
)
from public.event_registrations
where event_id = '22400000-0000-0000-0000-000000000007' and status = 'pending_approval';

select results_eq(
  $$select status from public.event_registrations
    where user_id = '89400000-0000-0000-0000-000000000001'
      and event_id in (
        '22400000-0000-0000-0000-000000000005',
        '22400000-0000-0000-0000-000000000006',
        '22400000-0000-0000-0000-000000000007'
      )
    order by event_id$$,
  $$values ('registered'::text), ('waitlisted'), ('waitlisted')$$,
  'promotion registers the candidate directly when approval is off, and skips full events and disabled waitlists'
);

reset role;

select is(
  (select count(*) from public.notifications
   where user_id = '89400000-0000-0000-0000-000000000002'
     and category = 'events'
     and title <> 'Event registration received'),
  2::bigint,
  'approval and rejection notify the affected attendee'
);

select is(
  (select count(*) from public.notifications
   where user_id = '89400000-0000-0000-0000-000000000003'
     and category = 'events'
     and title <> 'Event registration received'),
  1::bigint,
  'waitlist promotion creates a notification for the promoted attendee'
);

select is(
  (select count(*) from public.notifications
   where user_id = '89400000-0000-0000-0000-000000000004'
     and category = 'events'
     and title <> 'Event registration received'),
  0::bigint,
  'review decisions do not notify an attendee who opted out'
);

select is(
  (select count(*) from public.event_registrations
   where event_id in ('22400000-0000-0000-0000-000000000003', '22400000-0000-0000-0000-000000000004')
     and status = 'pending_approval'),
  2::bigint,
  'failed review attempts leave the starting and cancelled event requests pending'
);

select * from finish();
rollback;

begin;

select plan(12);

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
  ('89400000-0000-0000-0000-000000000003', 'events', true)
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
  );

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

set local role authenticated;
select set_config(
  'request.jwt.claims',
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

select set_config(
  'request.jwt.claims',
  '{"sub":"89400000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal2"}',
  true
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
  'rejection promotes the earliest waitlisted person into the approval queue'
);

reset role;

select is(
  (select count(*) from public.notifications
   where user_id = '89400000-0000-0000-0000-000000000002'
     and category = 'events'),
  2::bigint,
  'approval and rejection notify the affected attendee'
);

select is(
  (select count(*) from public.notifications
   where user_id = '89400000-0000-0000-0000-000000000003'
     and category = 'events'),
  1::bigint,
  'waitlist promotion creates a notification for the promoted attendee'
);

select * from finish();
rollback;

begin;
\ir helpers/rbac-fixtures.inc

select plan(41);

-- Seed test users: manager, member attendee, non-member participant, and another member
insert into auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at
) values
  (
    '54000000-0000-0000-0000-000000000001',
    '00000000-0000-0000-0000-000000000000',
    'authenticated', 'authenticated', 'engagement-manager@example.test',
    crypt('temporary-test-password', gen_salt('bf')), now(),
    '{"provider":"email","providers":["email"]}', '{"full_name":"Event Lead"}', now(), now()
  ),
  (
    '54000000-0000-0000-0000-000000000002',
    '00000000-0000-0000-0000-000000000000',
    'authenticated', 'authenticated', 'active-member@example.test',
    crypt('temporary-test-password', gen_salt('bf')), now(),
    '{"provider":"email","providers":["email"]}', '{"full_name":"Active Member"}', now(), now()
  ),
  (
    '54000000-0000-0000-0000-000000000003',
    '00000000-0000-0000-0000-000000000000',
    'authenticated', 'authenticated', 'public-guest@example.test',
    crypt('temporary-test-password', gen_salt('bf')), now(),
    '{"provider":"email","providers":["email"]}', '{"full_name":"Public Guest"}', now(), now()
  ),
  (
    '54000000-0000-0000-0000-000000000004',
    '00000000-0000-0000-0000-000000000000',
    'authenticated', 'authenticated', 'second-attendee@example.test',
    crypt('temporary-test-password', gen_salt('bf')), now(),
    '{"provider":"email","providers":["email"]}', '{"full_name":"Second Attendee"}', now(), now()
  );

insert into public.memberships (user_id, status, started_at)
values ('54000000-0000-0000-0000-000000000002', 'active', now());

insert into public.leadership_assignments (user_id, role_id)
select '54000000-0000-0000-0000-000000000001', id
from public.roles
where key = 'president';

insert into public.events (
  id, slug, title, summary, starts_at, ends_at, eligibility, status,
  registration_opens_at, registration_closes_at
) values
  (
    '64000000-0000-0000-0000-000000000001',
    'spring-hackathon', 'Spring Hackathon', 'Public completed hackathon.',
    now() - interval '3 days', now() - interval '2 days', 'public', 'completed',
    now() - interval '10 days', now() - interval '4 days'
  ),
  (
    '64000000-0000-0000-0000-000000000002',
    'members-retreat', 'Members Retreat', 'Members-only completed retreat.',
    now() - interval '2 days', now() - interval '1 day', 'members', 'completed',
    now() - interval '10 days', now() - interval '3 days'
  );

insert into public.event_registrations (event_id, user_id, status)
values
  ('64000000-0000-0000-0000-000000000001', '54000000-0000-0000-0000-000000000002', 'attended'),
  ('64000000-0000-0000-0000-000000000001', '54000000-0000-0000-0000-000000000004', 'attended');

-- 1. Private storage bucket check
select is(
  (select public from storage.buckets where id = 'event-gallery-media'),
  false,
  'event-gallery-media storage bucket is private'
);

-- 2. MFA enforcement on organizer RPCs (AAL1 manager must fail)
select pg_temp.prepare_rbac_fixture();
set local role authenticated;
select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"54000000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal1"}',
  true
);

select throws_ok(
  $$select public.upsert_event_feedback_form(
    '64000000-0000-0000-0000-000000000001',
    true, true, 'attendees_only', 'Share your thoughts', '[]'::jsonb, null
  )$$,
  '42501',
  null,
  'manager without AAL2 MFA cannot configure feedback forms'
);

-- 3. Upgrade manager to AAL2 and configure feedback form with rating, multiple choice, and text questions
select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"54000000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal2"}',
  true
);

select lives_ok(
  $$select public.upsert_event_feedback_form(
    '64000000-0000-0000-0000-000000000001',
    true,
    true,
    'attendees_only',
    'Tell us how Spring Hackathon went!',
    '[
      {"id":"pace","label":"Session pace","type":"rating","required":true},
      {"id":"track","label":"Favorite track","type":"multiple_choice","required":true,"options":["Web","Systems","AI"]},
      {"id":"ideas","label":"Next event ideas","type":"text","required":false}
    ]'::jsonb,
    null
  )$$,
  'AAL2 event manager can configure a feedback form'
);

-- 4. Create public, members, and archived gallery albums
select lives_ok(
  $$select public.upsert_event_gallery_album(
    null, '64000000-0000-0000-0000-000000000001',
    'Public Highlights', 'Verified photos', 'public', 0, false
  )$$,
  'AAL2 event manager can create a public gallery album'
);

select lives_ok(
  $$select public.upsert_event_gallery_album(
    null, '64000000-0000-0000-0000-000000000001',
    'Members Backstage', 'Active members only', 'members', 1, false
  )$$,
  'AAL2 event manager can create a members-only gallery album'
);

select lives_ok(
  $$select public.upsert_event_gallery_album(
    null, '64000000-0000-0000-0000-000000000001',
    'Archived Album', 'Hidden from public', 'public', 2, true
  )$$,
  'AAL2 event manager can create an archived album'
);

-- Insert photos with different consent/visibility states
select lives_ok(
  $$select public.create_event_gallery_photo(
    '64000000-0000-0000-0000-000000000001',
    (select id from public.event_gallery_albums where title = 'Public Highlights' limit 1),
    'events/64000000-0000-0000-0000-000000000001/00000000-0000-0000-0000-000000000001/00000000-0000-0000-0000-000000000011.jpg',
    'image/jpeg', 204800,
    'Opening keynote', 'Audience watching the opening keynote', 'Club Media',
    'verified', 'Signed release form', 'public', 0
  )$$,
  'manager can register a consent-verified public photo'
);

select lives_ok(
  $$select public.create_event_gallery_photo(
    '64000000-0000-0000-0000-000000000001',
    (select id from public.event_gallery_albums where title = 'Public Highlights' limit 1),
    'events/64000000-0000-0000-0000-000000000001/00000000-0000-0000-0000-000000000001/00000000-0000-0000-0000-000000000012.png',
    'image/png', 102400,
    'Unverified group shot', 'Participants working at tables', 'Club Media',
    'pending', 'Awaiting consent check', 'public', 1
  )$$,
  'manager can register a consent-pending photo'
);

select lives_ok(
  $$select public.create_event_gallery_photo(
    '64000000-0000-0000-0000-000000000001',
    (select id from public.event_gallery_albums where title = 'Members Backstage' limit 1),
    'events/64000000-0000-0000-0000-000000000001/00000000-0000-0000-0000-000000000002/00000000-0000-0000-0000-000000000013.webp',
    'image/webp', 150000,
    'Members dinner', 'Club members during post-event dinner', 'Club Media',
    'verified', 'Member consent verified', 'members', 0
  )$$,
  'manager can register a members-only verified photo'
);

select lives_ok(
  $$select public.create_event_gallery_photo(
    '64000000-0000-0000-0000-000000000001',
    (select id from public.event_gallery_albums where title = 'Archived Album' limit 1),
    'events/64000000-0000-0000-0000-000000000001/00000000-0000-0000-0000-000000000003/00000000-0000-0000-0000-000000000014.jpg',
    'image/jpeg', 90000,
    'Archived photo', 'Photo inside an archived album', 'Club Media',
    'verified', 'Verified', 'public', 0
  )$$,
  'manager can register a photo inside an archived album'
);

-- 5. Verify anonymous visitor visibility rules
reset role;
set local role anon;

select is(
  (select count(*) from public.events where id = '64000000-0000-0000-0000-000000000001'),
  1::bigint,
  'anonymous visitors can view completed events'
);

select is(
  (select count(*) from public.event_gallery_photos where event_id = '64000000-0000-0000-0000-000000000001'),
  1::bigint,
  'anonymous visitors see ONLY active, consent-verified, public photos in non-archived public albums'
);

select ok(
  not has_table_privilege('anon', 'public.event_feedback_submissions', 'SELECT'),
  'anonymous visitors cannot read feedback submissions'
);

select ok(
  not has_table_privilege('anon', 'public.event_feedback_receipts', 'SELECT'),
  'anonymous visitors cannot read feedback receipts'
);

select ok(
  not has_column_privilege('anon', 'public.event_gallery_photos', 'consent_notes', 'SELECT'),
  'anonymous visitors cannot read internal consent_notes column'
);

select ok(
  not has_column_privilege('authenticated', 'public.event_gallery_photos', 'consent_notes', 'SELECT'),
  'authenticated users cannot read internal consent_notes column directly'
);

select ok(
  not has_column_privilege('anon', 'public.event_gallery_photos', 'storage_path', 'SELECT'),
  'anonymous visitors cannot read internal storage_path column'
);

-- 6. Audience restriction: non-attendee guest is blocked from attendees_only feedback
reset role;
set local role authenticated;
select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"54000000-0000-0000-0000-000000000003","role":"authenticated","aal":"aal1"}',
  true
);

select throws_ok(
  $$select public.submit_event_feedback(
    '64000000-0000-0000-0000-000000000001',
    true, 5, '{"pace":5,"track":"Web"}'::jsonb, 'Loved it!'
  )$$,
  '42501',
  null,
  'non-attendee cannot submit feedback to an attendees_only event form'
);

select is(
  (select count(*) from public.event_gallery_photos where event_id = '64000000-0000-0000-0000-000000000001'),
  1::bigint,
  'non-member authenticated user cannot see members-only gallery photos'
);

-- 7. Active member attendee sees both public and members-only verified photos
select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"54000000-0000-0000-0000-000000000002","role":"authenticated","aal":"aal1"}',
  true
);

select is(
  (select count(*) from public.event_gallery_photos where event_id = '64000000-0000-0000-0000-000000000001'),
  2::bigint,
  'active club member sees verified public and members-only photos (excluding pending & archived)'
);

-- 8. Anonymous feedback privacy & duplicate prevention
select lives_ok(
  $$select public.submit_event_feedback(
    '64000000-0000-0000-0000-000000000001',
    true, 5, '{"pace":5,"track":"Systems","ideas":"More Rust workshops"}'::jsonb,
    'Anonymous feedback text'
  )$$,
  'verified attendee can submit anonymous feedback'
);

select throws_ok(
  $$select public.submit_event_feedback(
    '64000000-0000-0000-0000-000000000001',
    false, 4, '{"pace":4,"track":"Web"}'::jsonb,
    'Attempting duplicate submission'
  )$$,
  '23505',
  null,
  'duplicate feedback submission by the same user is rejected even when switching anonymity'
);

select is(
  (select count(*) from public.event_feedback_receipts where event_id = '64000000-0000-0000-0000-000000000001'),
  1::bigint,
  'participant can see their own feedback receipt'
);

-- 9. Second attendee submits identified feedback
select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"54000000-0000-0000-0000-000000000004","role":"authenticated","aal":"aal1"}',
  true
);

select lives_ok(
  $$select public.submit_event_feedback(
    '64000000-0000-0000-0000-000000000001',
    false, 4, '{"pace":4,"track":"AI"}'::jsonb,
    'Identified feedback text'
  )$$,
  'second attendee can submit identified feedback'
);

select is(
  (select count(*) from public.event_feedback_submissions where event_id = '64000000-0000-0000-0000-000000000001'),
  1::bigint,
  'participant can read only their own identified submission and not anonymous/other submissions'
);

-- 10. Event manager verifies anonymous privacy (respondent_id IS NULL and receipts table unreadable)
select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"54000000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal2"}',
  true
);

select is(
  (select count(*) from public.event_feedback_submissions
   where event_id = '64000000-0000-0000-0000-000000000001'
     and is_anonymous = true
     and respondent_id is null),
  1::bigint,
  'anonymous feedback submission stores strictly NULL respondent_id'
);

select is(
  (select count(*) from public.event_feedback_receipts
   where event_id = '64000000-0000-0000-0000-000000000001'),
  0::bigint,
  'event managers cannot read participant feedback receipts to deanonymize submissions'
);

select is(
  (select (public.get_event_feedback_summary('64000000-0000-0000-0000-000000000001')->>'total_responses')::integer),
  2,
  'organizer feedback summary aggregates anonymous and identified responses accurately'
);

-- 11. Two participants file requests on the same photo; one escalates to consent_withdrawn which immediately hides photo
select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"54000000-0000-0000-0000-000000000002","role":"authenticated","aal":"aal1"}',
  true
);

select lives_ok(
  $$select public.submit_event_photo_removal_request(
    (select id from public.event_gallery_photos where caption = 'Opening keynote' limit 1),
    'archive_request',
    'Second participant requests archiving this keynote photo.'
  )$$,
  'second participant can submit a concurrent archive request on the same visible photo'
);

select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"54000000-0000-0000-0000-000000000003","role":"authenticated","aal":"aal1"}',
  true
);

select lives_ok(
  $$select public.submit_event_photo_removal_request(
    (select id from public.event_gallery_photos where caption = 'Opening keynote' limit 1),
    'archive_request',
    'Please consider archiving this photo after the event.'
  )$$,
  'signed-in visitor can submit an initial archive request for a visible photo'
);

select lives_ok(
  $$select public.submit_event_photo_removal_request(
    (select id from public.event_gallery_photos where caption = 'Opening keynote' limit 1),
    'consent_withdrawn',
    'I am in the front row and withdraw photo consent immediately.'
  )$$,
  'participant with a pending archive_request can escalate it to immediate consent_withdrawn'
);

-- Immediately check anon visibility: public photo must now be hidden!
reset role;
set local role anon;

select is(
  (select count(*) from public.event_gallery_photos where event_id = '64000000-0000-0000-0000-000000000001'),
  0::bigint,
  'consent withdrawal immediately hides the photo from public view pending organizer review'
);

-- 12. Organizer resolves removal request with approved_removed, verifies removal is terminal, marks storage deleted, and checks audit trail
reset role;
set local role authenticated;
select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"54000000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal2"}',
  true
);

select lives_ok(
  $$select public.resolve_event_photo_removal_request(
    (select id from public.event_photo_removal_requests
     where status = 'pending' and requester_id = '54000000-0000-0000-0000-000000000003' limit 1),
    'approved_removed',
    'Removed per participant consent withdrawal.',
    false
  )$$,
  'AAL2 event manager can resolve a photo removal request'
);

select is(
  (select status from public.event_gallery_photos where caption = 'Opening keynote' limit 1),
  'removed',
  'approved_removed transitions the photo status to removed'
);

select lives_ok(
  $$select public.resolve_event_photo_removal_request(
    (select id from public.event_photo_removal_requests
     where status = 'pending' and requester_id = '54000000-0000-0000-0000-000000000002' limit 1),
    'approved_archived',
    'Already permanently removed by prior consent withdrawal.',
    false
  )$$,
  'organizer can resolve a second pending request on the already-removed photo'
);

select is(
  (select status from public.event_gallery_photos where caption = 'Opening keynote' limit 1),
  'removed',
  'resolving a later request as approved_archived does not undo permanent removal'
);

select throws_ok(
  $$select public.update_event_gallery_photo(
    (select id from public.event_gallery_photos where caption = 'Opening keynote' limit 1),
    (select id from public.event_gallery_albums where title = 'Public Highlights' limit 1),
    'Opening keynote', 'Audience watching the opening keynote', 'Club Media',
    0, 'verified', 'Attempt restore', 'public', 'active', null
  )$$,
  '22023',
  null,
  'update_event_gallery_photo rejects restoring a permanently removed photo'
);

select lives_ok(
  $$select public.mark_event_gallery_photo_storage_deleted(
    (select id from public.event_gallery_photos where caption = 'Opening keynote' limit 1)
  )$$,
  'AAL2 event manager can record durable storage purge confirmation for removed photo'
);

select ok(
  (select storage_deleted_at is not null
   from public.list_managed_event_gallery_photos('64000000-0000-0000-0000-000000000001')
   where caption = 'Opening keynote' limit 1),
  'storage_deleted_at is recorded and readable via organizer-only list_managed_event_gallery_photos RPC'
);

select ok(
  exists (
    select 1 from public.audit_logs
    where action = 'event_photo_removal_request.resolved'
      and actor_id = '54000000-0000-0000-0000-000000000001'
  ),
  'photo removal resolution is recorded in audit_logs'
);

-- 13. Hard-deleting a user who submitted identified feedback succeeds via ON DELETE SET NULL
reset role;
select lives_ok(
  $$delete from auth.users where id = '54000000-0000-0000-0000-000000000004'$$,
  'hard-deleting a user with identified feedback succeeds cleanly without violating check constraints'
);

select * from finish();

rollback;

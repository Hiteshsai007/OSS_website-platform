-- Background job queue: idempotent enqueue, atomic claim, bounded retries,
-- dead-letter handling, permission-gated health, and the scheduled-content
-- and event-reminder job types (Issue #34).
begin;
\ir helpers/rbac-fixtures.inc

select plan(31);

-- =====================================================================
-- Fixtures
--   ...001 admin (president -> jobs.view + jobs.manage)
--   ...002 plain registered user (no permissions)
--   ...003 registered event attendee (reminder recipient)
--   ...004 attendee with events in-app notifications disabled
--   ...005 attendee with cancelled registration
-- =====================================================================
insert into auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at
) values
  (
    '88000000-0000-0000-0000-000000000001',
    '00000000-0000-0000-0000-000000000000',
    'authenticated', 'authenticated', 'jobs-admin@example.test',
    crypt('temporary-test-password', gen_salt('bf')), now(),
    '{"provider":"email","providers":["email"]}', '{"full_name":"Jobs Admin"}', now(), now()
  ),
  (
    '88000000-0000-0000-0000-000000000002',
    '00000000-0000-0000-0000-000000000000',
    'authenticated', 'authenticated', 'jobs-plain@example.test',
    crypt('temporary-test-password', gen_salt('bf')), now(),
    '{"provider":"email","providers":["email"]}', '{"full_name":"Plain User"}', now(), now()
  ),
  (
    '88000000-0000-0000-0000-000000000003',
    '00000000-0000-0000-0000-000000000000',
    'authenticated', 'authenticated', 'attendee-on@example.test',
    crypt('temporary-test-password', gen_salt('bf')), now(),
    '{"provider":"email","providers":["email"]}', '{"full_name":"Attendee On"}', now(), now()
  ),
  (
    '88000000-0000-0000-0000-000000000004',
    '00000000-0000-0000-0000-000000000000',
    'authenticated', 'authenticated', 'attendee-off@example.test',
    crypt('temporary-test-password', gen_salt('bf')), now(),
    '{"provider":"email","providers":["email"]}', '{"full_name":"Attendee Off"}', now(), now()
  ),
  (
    '88000000-0000-0000-0000-000000000005',
    '00000000-0000-0000-0000-000000000000',
    'authenticated', 'authenticated', 'attendee-cancelled@example.test',
    crypt('temporary-test-password', gen_salt('bf')), now(),
    '{"provider":"email","providers":["email"]}', '{"full_name":"Attendee Cancelled"}', now(), now()
  );

insert into public.memberships (user_id, status, started_at)
values ('88000000-0000-0000-0000-000000000001', 'active', now());

insert into public.leadership_assignments (user_id, role_id)
select '88000000-0000-0000-0000-000000000001', id
from public.roles
where key = 'president';

insert into public.notification_preferences (user_id, category, in_app_enabled)
values ('88000000-0000-0000-0000-000000000004', 'events', false)
on conflict (user_id, category)
do update set in_app_enabled = excluded.in_app_enabled;

insert into public.notification_preferences (user_id, category, in_app_enabled)
values ('88000000-0000-0000-0000-000000000005', 'events', true)
on conflict (user_id, category)
do update set in_app_enabled = excluded.in_app_enabled;

-- =====================================================================
-- 1. Queue semantics
-- =====================================================================
select ok(
  public.enqueue_background_job('unit_test_queue', 'first', '{"n":1}') is not null,
  'enqueue_background_job creates a job'
);
select is(
  public.enqueue_background_job('unit_test_queue', 'first'),
  public.enqueue_background_job('unit_test_queue', 'first', '{"n":2}'),
  'enqueue is idempotent per job type and dedupe key'
);
select isnt(
  public.enqueue_background_job('unit_test_queue', null),
  public.enqueue_background_job('unit_test_queue', null),
  'jobs without a dedupe key are never deduplicated'
);
select throws_ok(
  $$select public.enqueue_background_job('Bad Type!')$$,
  '22023',
  'Provide a valid job type',
  'enqueue rejects invalid job types'
);

select is(
  (select j.status from public.claim_background_job('unit_test_queue') j),
  'running',
  'claim_background_job atomically claims the oldest runnable job'
);
select is(
  (select j.attempts from public.claim_background_job('unit_test_queue') j limit 1),
  1,
  'claim records the attempt'
);
select is(
  (select count(*)::integer from public.background_job_attempts a
   join public.background_jobs j on j.id = a.job_id
   where j.job_type = 'unit_test_queue'),
  2,
  'each claim appends an attempt history row'
);

-- Enqueue a job that is not yet runnable.
select public.enqueue_background_job('unit_test_future', 'later', '{}', now() + interval '1 day');
select is(
  (select count(*)::integer from public.claim_background_job('unit_test_future')),
  0,
  'claim skips jobs whose run_after is in the future'
);

-- Complete the first claimed job (currently running).
select ok(
  public.complete_background_job(
    (select id from public.background_jobs where job_type = 'unit_test_queue' and status = 'running' order by created_at limit 1),
    '{"done":true}'
  ),
  'complete_background_job marks the running job succeeded'
);
select is(
  (select a.outcome from public.background_job_attempts a
   join public.background_jobs j on j.id = a.job_id
   where j.job_type = 'unit_test_queue' and a.finished_at is not null
   order by a.attempt_number desc limit 1),
  'succeeded',
  'completion closes the attempt with a succeeded outcome'
);

-- Bounded retries with backoff, then dead-letter.
select public.enqueue_background_job('unit_test_retry', 'retry-me', '{}', now(), 2);
select is(
  public.fail_background_job(
    (select id from public.claim_background_job('unit_test_retry')),
    'boom one',
    30
  ),
  'failed',
  'a failed attempt below the cap requeues the job'
);
select ok(
  (select j.run_after > now() from public.background_jobs j where j.job_type = 'unit_test_retry'),
  'a failed job is backed off into the future'
);
-- Simulate the backoff window elapsing before the retried attempt.
update public.background_jobs
set run_after = now()
where job_type = 'unit_test_retry';
select is(
  public.fail_background_job(
    (select id from public.claim_background_job('unit_test_retry')),
    'boom two',
    30
  ),
  'dead',
  'exhausting max_attempts dead-letters the job'
);
select is(
  (select j.last_error from public.background_jobs j where j.job_type = 'unit_test_retry'),
  'boom two',
  'dead-lettered jobs retain the last error'
);

-- Stale lock reclaim: a running job with an expired lock is re-claimed.
select public.enqueue_background_job('unit_test_stale', 'stale', '{}', now(), 5);
select public.claim_background_job('unit_test_stale', 30);
update public.background_jobs
set locked_at = now() - interval '2 minutes'
where job_type = 'unit_test_stale';
select is(
  (select j.attempts from public.claim_background_job('unit_test_stale', 30) j),
  2,
  'stale running jobs are reclaimed with a recorded retry'
);

-- =====================================================================
-- 2. Permission-gated admin visibility
-- =====================================================================
select pg_temp.prepare_rbac_fixture();
select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"88000000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal2"}',
  true
);
set local role authenticated;
select is(
  (select count(*)::integer from public.get_background_jobs_health() h where h.job_type = 'unit_test_queue'),
  1,
  'jobs.view holders can read job health'
);
select ok(
  public.retry_background_job(
    (select j.id from public.list_background_jobs(p_job_type => 'unit_test_retry') j where j.status = 'dead')
  ),
  'jobs.manage holders can retry dead-lettered jobs'
);
select is(
  (select j.status from public.list_background_jobs(p_job_type => 'unit_test_retry') j),
  'pending',
  'retry resets the job to pending with fresh attempts'
);
select is(
  (select count(*)::integer from public.list_background_jobs(p_status => 'pending') j where j.job_type = 'unit_test_retry'),
  1,
  'list_background_jobs surfaces the retried job as pending'
);
select throws_ok(
  $$select public.list_background_jobs(p_status => 'bogus')$$,
  '22023',
  'Invalid job status filter',
  'list_background_jobs rejects unknown status filters'
);

reset role;
select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"88000000-0000-0000-0000-000000000002","role":"authenticated","aal":"aal2"}',
  true
);
set local role authenticated;
select throws_ok(
  'select public.get_background_jobs_health()',
  '42501',
  'Job health permission is required',
  'job health is closed to users without jobs.view'
);
select throws_ok(
  $$select public.retry_background_job('88000000-0000-0000-0000-0000000000ff')$$,
  '42501',
  'Job management permission is required',
  'job retry is closed to users without jobs.manage'
);

-- =====================================================================
-- 3. Scheduled content publishing
-- =====================================================================
reset role;
insert into public.announcements (title, summary, body, audience, status, scheduled_at, created_by)
values
  ('Due scheduled post', 'This one is due now', 'Body of the due scheduled post.', 'public', 'scheduled', now() - interval '1 hour', null),
  ('Future scheduled post', 'This one is not due', 'Body of the future scheduled post.', 'public', 'scheduled', now() + interval '2 days', null);

select is(public.publish_due_scheduled_content(), 1, 'publish_due_scheduled_content publishes only due announcements');
select is(
  (select a.status from public.announcements a where a.title = 'Due scheduled post'),
  'published',
  'the due announcement flips to published'
);
select ok(
  (select a.published_at is not null from public.announcements a where a.title = 'Due scheduled post'),
  'the published announcement records published_at'
);
select is(
  (select a.status from public.announcements a where a.title = 'Future scheduled post'),
  'scheduled',
  'future scheduled announcements are untouched'
);

-- =====================================================================
-- 4. Event reminders
-- =====================================================================
insert into public.events (slug, title, summary, starts_at, ends_at, status, registration_opens_at, created_by)
values
  ('remind-me', 'Remind Me Summit', 'Starts soon', now() + interval '12 hours', now() + interval '14 hours', 'published', now() - interval '1 day', null),
  ('far-out', 'Far Out Conf', 'Starts later', now() + interval '3 days', now() + interval '3 days 2 hours', 'published', now() - interval '1 day', null),
  ('past-event', 'Past Event', 'Already started', now() - interval '2 days', now() - interval '1 day', 'published', now() - interval '3 days', null);

insert into public.event_registrations (event_id, user_id, status)
select e.id, u.user_id::uuid, u.status
from public.events e
cross join (values
  ('88000000-0000-0000-0000-000000000003', 'registered'),
  ('88000000-0000-0000-0000-000000000004', 'approved'),
  ('88000000-0000-0000-0000-000000000005', 'cancelled')
) as u(user_id, status)
where e.slug in ('remind-me', 'far-out', 'past-event');

select is(public.process_event_reminders(), 1, 'reminders dispatch once per eligible registrant');
select is(
  (select count(*)::integer from public.notifications n where n.category = 'events' and n.title like 'Upcoming event:%' and n.user_id = '88000000-0000-0000-0000-000000000003'),
  1,
  'the eligible registrant receives exactly one reminder'
);
select is(
  (select count(*)::integer from public.notifications n where n.category = 'events' and n.title like 'Upcoming event:%' and n.user_id = '88000000-0000-0000-0000-000000000004'),
  0,
  'registrants who disabled events notifications are not notified'
);
select is(
  (select count(*)::integer from public.notifications n where n.category = 'events' and n.title like 'Upcoming event:%' and n.user_id = '88000000-0000-0000-0000-000000000005'),
  0,
  'cancelled registrations receive no reminder'
);
select is(public.process_event_reminders(), 0, 're-running the reminder sweep is idempotent');

reset role;
select * from finish();
rollback;

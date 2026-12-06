begin;
\ir helpers/rbac-fixtures.inc

select plan(38);

-- 1. Verify privileges on retention tables and RPCs.
select ok(
  not has_function_privilege('anon', 'public.update_data_retention_policy(text, integer, boolean)', 'EXECUTE')
  and not has_function_privilege('anon', 'public.execute_data_retention_job(boolean, text)', 'EXECUTE')
  and not has_function_privilege('anon', 'public.list_data_retention_overview()', 'EXECUTE'),
  'anonymous users cannot execute retention policy or retention job RPCs'
);

select ok(
  has_function_privilege('service_role', 'public.execute_data_retention_job(boolean, text)', 'EXECUTE')
  and has_function_privilege('authenticated', 'public.execute_data_retention_job(boolean, text)', 'EXECUTE'),
  'service_role and authenticated can invoke execute_data_retention_job (guarded inside function)'
);

select ok(
  not has_table_privilege('authenticated', 'public.data_retention_policies', 'INSERT')
  and not has_table_privilege('authenticated', 'public.data_retention_policies', 'UPDATE')
  and not has_table_privilege('authenticated', 'public.data_retention_policies', 'DELETE')
  and not has_table_privilege('authenticated', 'public.data_retention_job_runs', 'INSERT')
  and not has_table_privilege('authenticated', 'public.data_retention_job_runs', 'DELETE'),
  'authenticated users cannot directly mutate retention policies or job runs'
);

select is(
  (select count(*) from public.data_retention_policies),
  6::bigint,
  'all 6 category-based retention policies are seeded by default'
);

-- 2. Seed active admin, suspended admin, regular member, and second member.
insert into auth.users (id, email, email_confirmed_at)
values
  ('89800000-0000-0000-0000-000000000001', 'ret-admin@example.com', now()),
  ('89800000-0000-0000-0000-000000000002', 'ret-suspended-admin@example.com', now()),
  ('89800000-0000-0000-0000-000000000003', 'ret-member@example.com', now()),
  ('89800000-0000-0000-0000-000000000004', 'ret-applicant-2@example.com', now())
on conflict (id) do nothing;

insert into public.leadership_assignments (user_id, role_id)
select '89800000-0000-0000-0000-000000000001', id from public.roles where key = 'vice_president';

insert into public.leadership_assignments (user_id, role_id)
select '89800000-0000-0000-0000-000000000002', id from public.roles where key = 'vice_president';

insert into public.user_permissions (user_id, permission_id, effect)
select u.id, p.id, 'grant'
from (values
  ('89800000-0000-0000-0000-000000000001'::uuid),
  ('89800000-0000-0000-0000-000000000002'::uuid)
) as u(id)
cross join public.permissions p
where p.key = 'users.manage'
on conflict (user_id, permission_id) do update set revoked_at = null, effect = 'grant';

select pg_temp.prepare_rbac_fixture();
update public.profiles
set account_status = 'suspended'
where id = '89800000-0000-0000-0000-000000000002';

-- 3. Authorization checks: regular member, AAL1 admin, and suspended AAL2 admin are blocked.
select pg_temp.prepare_rbac_fixture();
set local role authenticated;
select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"89800000-0000-0000-0000-000000000003","role":"authenticated","aal":"aal1"}',
  true
);

select is(
  (select count(*) from public.data_retention_policies),
  0::bigint,
  'regular members cannot read retention policies via RLS'
);

select throws_ok(
  $$select public.update_data_retention_policy('read_notifications', 60, true)$$,
  '42501',
  'User-management permission with MFA is required',
  'regular members cannot update retention policies'
);

select throws_ok(
  $$select public.execute_data_retention_job(true, 'manual_admin')$$,
  '42501',
  'Retention job execution requires service role or active AAL2 user-management permission',
  'regular members cannot execute retention jobs'
);

select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"89800000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal1"}',
  true
);

select throws_ok(
  $$select public.list_data_retention_overview()$$,
  '42501',
  'User-management permission with MFA is required',
  'AAL1 admin cannot read retention overview'
);

select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"89800000-0000-0000-0000-000000000002","role":"authenticated","aal":"aal2"}',
  true
);
select is(public.current_platform_role(), 'vice_president', 'suspended retention manager retains a bound role for the status-gate test');


select throws_ok(
  $$select public.execute_data_retention_job(false, 'manual_admin')$$,
  '42501',
  'Retention job execution requires service role or active AAL2 user-management permission',
  'suspended AAL2 admin cannot execute retention jobs'
);

-- 4. Active AAL2 admin validates bounds and updates retention policy with audit trail.
select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"89800000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal2"}',
  true
);

select throws_ok(
  $$select public.update_data_retention_policy('read_notifications', 3, true)$$,
  '22023',
  'Retention window must be between 7 and 3650 days',
  'retention window below 7 days is rejected'
);

select throws_ok(
  $$select public.update_data_retention_policy('unknown_category', 90, true)$$,
  '22023',
  'Unknown retention policy category',
  'unknown retention category is rejected'
);

select lives_ok(
  $$select public.update_data_retention_policy('read_notifications', 45, true)$$,
  'active AAL2 admin can update a retention policy window'
);

reset role;
select is(
  (select retention_days from public.data_retention_policies where category = 'read_notifications'),
  45,
  'updated retention_days persists on data_retention_policies'
);

select ok(
  exists (
    select 1 from public.audit_logs
    where actor_id = '89800000-0000-0000-0000-000000000001'
      and action = 'privacy.retention_policy_updated'
      and target_id = 'read_notifications'
  ),
  'updating a retention policy writes a privacy.retention_policy_updated audit log'
);

-- 5. Seed old & recent records across all 6 categories + institutional records that must be preserved.
-- (a) Notifications: 1 old read (60d), 1 old unread (60d), 1 recent read (10d)
insert into public.notifications (id, user_id, category, title, body, created_at, read_at)
values
  ('10800000-0000-0000-0000-000000000001', '89800000-0000-0000-0000-000000000003', 'events', 'Old read', 'Should delete', now() - interval '70 days', now() - interval '60 days'),
  ('10800000-0000-0000-0000-000000000002', '89800000-0000-0000-0000-000000000003', 'events', 'Old unread', 'Must stay', now() - interval '70 days', null),
  ('10800000-0000-0000-0000-000000000003', '89800000-0000-0000-0000-000000000003', 'events', 'Recent read', 'Must stay', now() - interval '15 days', now() - interval '10 days');

-- (b) Contact inquiries: 1 old closed (400d) whose sender spoofed name = 'Redacted Inquiry', 1 old open (400d)
insert into public.contact_inquiries (id, name, email, subject, message, status, created_at, updated_at)
values
  ('20800000-0000-0000-0000-000000000001', 'Redacted Inquiry', 'closed@example.com', 'Old closed', 'Please keep this private after closing.', 'closed', now() - interval '410 days', now() - interval '400 days'),
  ('20800000-0000-0000-0000-000000000002', 'Open Sender', 'open@example.com', 'Still open', 'Still waiting on maintainer reply.', 'open', now() - interval '410 days', now() - interval '400 days');

-- (c) Auth rate limits: 1 stale unlocked (45d), 1 actively locked (45d)
insert into public.auth_rate_limits (key, attempts, window_started_at, locked_until, updated_at)
values
  ('ret-stale-bucket', 2, now() - interval '45 days', null, now() - interval '45 days'),
  ('ret-locked-bucket', 5, now() - interval '45 days', now() + interval '1 hour', now() - interval '45 days');

-- (d) Closed privacy requests (including null reason with resolution_notes, and spoofed replacement text) vs open request
insert into public.account_deletion_requests (id, user_id, reason, resolution_notes, status, requested_at, processed_at, reviewed_by)
values
  ('30800000-0000-0000-0000-000000000001', '89800000-0000-0000-0000-000000000003', null, 'Closed after verifying member@example.com', 'cancelled', now() - interval '410 days', now() - interval '400 days', '89800000-0000-0000-0000-000000000001');

insert into public.data_correction_requests (id, user_id, category, field_name, current_value, requested_value, reason, status, resolution_notes, reviewed_by, requested_at, resolved_at)
values
  ('40800000-0000-0000-0000-000000000001', '89800000-0000-0000-0000-000000000003', 'profile', 'Bio', 'Old bio PII', 'New bio PII', '[Redacted under retention policy]', 'resolved', 'Updated phone 9999999999', '89800000-0000-0000-0000-000000000001', now() - interval '410 days', now() - interval '400 days'),
  ('40800000-0000-0000-0000-000000000002', '89800000-0000-0000-0000-000000000003', 'profile', 'Bio', 'Pending old', 'Pending new', 'Still pending review', 'pending', null, null, now() - interval '410 days', null);

-- (e) Disconnected identities (200d) vs active identity
insert into public.linked_accounts (id, user_id, provider, provider_user_id, provider_username, linked_at, disconnected_at)
values
  ('50800000-0000-0000-0000-000000000001', '89800000-0000-0000-0000-000000000003', 'google', 'old-disc-g-1', 'old-user', now() - interval '300 days', now() - interval '200 days'),
  ('50800000-0000-0000-0000-000000000002', '89800000-0000-0000-0000-000000000003', 'google', 'active-g-1', 'active-user', now() - interval '250 days', null);

insert into public.github_accounts (id, user_id, github_account_id, username, profile_url, verified_at, disconnected_at)
values
  ('51800000-0000-0000-0000-000000000001', '89800000-0000-0000-0000-000000000003', 9803001, 'old-gh', 'https://github.com/old-gh', now() - interval '300 days', now() - interval '200 days');

-- (f) Recruitment applications: 1 old rejected SVIT student (400d) with resume_path, 1 old selected (400d)
insert into public.recruitment_cycles (id, name, opens_on, closes_on, status, created_by)
values ('60800000-0000-0000-0000-000000000001', 'Retention Test Cycle 2025', current_date - 450, current_date - 420, 'closed', '89800000-0000-0000-0000-000000000001');

insert into public.recruitment_applications (
  id, cycle_id, applicant_id, applicant_name, applicant_email, applicant_type,
  student_id, branch, academic_year, semester, phone, github_url, linkedin_url,
  skills, interests, projects, experience, reason_for_joining, intended_contribution,
  resume_path, preferred_team, availability, interview_details, status, decided_by, decided_at
)
values
  (
    '61800000-0000-0000-0000-000000000001',
    '60800000-0000-0000-0000-000000000001',
    '89800000-0000-0000-0000-000000000003',
    'Rejected Student',
    'rejected@svit.ac.in',
    'svit_student',
    '1VA23CS001',
    'CSE',
    '2nd Year',
    '4th',
    '9876543210',
    'https://github.com/rejected-student',
    'https://linkedin.com/in/rejected-student',
    'TypeScript',
    'OSS',
    'CLI tool',
    '1 year',
    'I want to learn open source development.',
    'I plan to contribute PRs weekly.',
    '89800000-0000-0000-0000-000000000003/60800000-0000-0000-0000-000000000001/11111111-1111-4111-8111-111111111111.pdf',
    'Core Tech',
    '10 hrs/week',
    'Call +91-9876543210 at 4pm Friday',
    'rejected',
    '89800000-0000-0000-0000-000000000001',
    now() - interval '400 days'
  ),
  (
    '61800000-0000-0000-0000-000000000002',
    '60800000-0000-0000-0000-000000000001',
    '89800000-0000-0000-0000-000000000004',
    'Selected Student',
    'selected@svit.ac.in',
    'svit_student',
    '1VA23CS002',
    'CSE',
    '2nd Year',
    '4th',
    '9876543211',
    'https://github.com/selected-student',
    null,
    'Rust',
    'Systems',
    'Compiler',
    '2 years',
    'I want to mentor juniors in open source.',
    'I will maintain club repositories.',
    null,
    'Core Tech',
    '12 hrs/week',
    'Selected panel notes',
    'selected',
    '89800000-0000-0000-0000-000000000001',
    now() - interval '400 days'
  );

-- (g) Institutional certificate (> 2 years old) that must NEVER be deleted or anonymized.
insert into public.events (
  id, slug, title, summary, starts_at, ends_at, location, format, eligibility, status
)
values (
  '70800000-0000-0000-0000-000000000001',
  'retention-cert-event',
  'Retention Cert Event',
  'Event with institutional certificate',
  now() - interval '800 days',
  now() - interval '799 days',
  'Hall A',
  'in_person',
  'public',
  'completed'
);

insert into public.event_registrations (id, event_id, user_id, status)
values (
  '71800000-0000-0000-0000-000000000001',
  '70800000-0000-0000-0000-000000000001',
  '89800000-0000-0000-0000-000000000003',
  'attended'
);

insert into public.certificates (
  id, certificate_number, event_id, registration_id, user_id,
  participant_name, event_title, event_starts_at, template_snapshot, status, issued_by, issued_at
)
values (
  '72800000-0000-0000-0000-000000000001',
  'OSSC-2024-RET-0001',
  '70800000-0000-0000-0000-000000000001',
  '71800000-0000-0000-0000-000000000001',
  '89800000-0000-0000-0000-000000000003',
  'Preserved Member',
  'Retention Cert Event',
  now() - interval '800 days',
  '{"title":"Certificate"}'::jsonb,
  'issued',
  '89800000-0000-0000-0000-000000000001',
  now() - interval '798 days'
);

-- 6. Dry-run as service_role counts all eligible rows without mutating any data.
set local role service_role;
select pg_temp.test_set_claims('request.jwt.claims', '{"role":"service_role"}', true);

select is(
  (select (public.execute_data_retention_job(true, 'scheduled_cron') ->> 'total_affected')::integer),
  8,
  'dry-run retention job reports exact total eligible count (1 notif + 1 inquiry + 1 rate limit + 2 privacy reqs + 2 identities + 1 application = 8)'
);

reset role;
select is(
  (select count(*) from public.notifications where id = '10800000-0000-0000-0000-000000000001'),
  1::bigint,
  'dry-run does not delete eligible notifications'
);

select is(
  (select email from public.contact_inquiries where id = '20800000-0000-0000-0000-000000000001'),
  'closed@example.com',
  'dry-run does not anonymize eligible contact inquiries'
);

-- 7. Live run as service_role processes all 6 enabled categories and preserves exceptions.
set local role service_role;
select pg_temp.test_set_claims('request.jwt.claims', '{"role":"service_role"}', true);

select is(
  (select (public.execute_data_retention_job(false, 'scheduled_cron') ->> 'total_affected')::integer),
  8,
  'live retention job executes across all 6 categories and affects 8 records'
);

reset role;
select is(
  (select count(*) from public.notifications where id = '10800000-0000-0000-0000-000000000001'),
  0::bigint,
  'old read notification is deleted'
);

select is(
  (select count(*) from public.notifications where id in ('10800000-0000-0000-0000-000000000002', '10800000-0000-0000-0000-000000000003')),
  2::bigint,
  'unread and recent read notifications are preserved'
);

select ok(
  exists (
    select 1 from public.contact_inquiries
    where id = '20800000-0000-0000-0000-000000000001'
      and name = 'Redacted Inquiry'
      and email like 'redacted-%@redacted.invalid'
      and message = '[Redacted under data retention policy]'
      and redacted_at is not null
  ),
  'old closed contact inquiry is anonymized even when sender spoofed replacement name'
);

select is(
  (select name from public.contact_inquiries where id = '20800000-0000-0000-0000-000000000002'),
  'Open Sender',
  'old open contact inquiry is preserved'
);

select ok(
  not exists (select 1 from public.auth_rate_limits where key = 'ret-stale-bucket')
  and exists (select 1 from public.auth_rate_limits where key = 'ret-locked-bucket'),
  'stale unlocked rate limit is purged while actively locked bucket is preserved'
);

select ok(
  exists (
    select 1 from public.account_deletion_requests
    where id = '30800000-0000-0000-0000-000000000001'
      and reason is null
      and resolution_notes is null
      and redacted_at is not null
  )
  and exists (
    select 1 from public.data_correction_requests
    where id = '40800000-0000-0000-0000-000000000001'
      and current_value is null
      and requested_value = '[Redacted under retention policy]'
      and resolution_notes is null
      and redacted_at is not null
  )
  and exists (
    select 1 from public.data_correction_requests
    where id = '40800000-0000-0000-0000-000000000002'
      and reason = 'Still pending review'
      and redacted_at is null
  ),
  'closed privacy requests clear resolution_notes and spoofed replacement text while pending requests are preserved'
);

select ok(
  not exists (select 1 from public.linked_accounts where id = '50800000-0000-0000-0000-000000000001')
  and not exists (select 1 from public.github_accounts where id = '51800000-0000-0000-0000-000000000001')
  and exists (select 1 from public.linked_accounts where id = '50800000-0000-0000-0000-000000000002'),
  'old disconnected identities are purged while active identities are preserved'
);

select ok(
  exists (
    select 1 from public.recruitment_applications
    where id = '61800000-0000-0000-0000-000000000001'
      and applicant_name = 'Redacted Applicant'
      and applicant_email like 'redacted-%@redacted.invalid'
      and student_id = 'REDACTED'
      and resume_path is null
      and interview_details is null
      and redacted_at is not null
  )
  and exists (
    select 1 from public.recruitment_applications
    where id = '61800000-0000-0000-0000-000000000002'
      and applicant_name = 'Selected Student'
      and interview_details = 'Selected panel notes'
      and redacted_at is null
  ),
  'old rejected SVIT recruitment application is anonymized including interview_details while selected application is preserved'
);

select ok(
  exists (
    select 1 from public.certificates
    where certificate_number = 'OSSC-2024-RET-0001'
      and participant_name = 'Preserved Member'
  ),
  'institutional certificates are never altered or deleted by retention jobs'
);

select ok(
  exists (
    select 1 from public.audit_logs
    where action = 'privacy.retention_job_executed'
      and metadata ->> 'trigger_source' = 'scheduled_cron'
      and (metadata ->> 'dry_run')::boolean = false
  ),
  'live retention job writes a privacy.retention_job_executed audit log'
);

-- 8. Second run by active AAL2 admin is idempotent (0 affected) and records manual_admin.
set local role authenticated;
select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"89800000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal2"}',
  true
);

select is(
  (select (public.execute_data_retention_job(false, 'manual_admin') ->> 'total_affected')::integer),
  0,
  're-running retention job is idempotent and reports 0 affected rows'
);

-- Unconfirmed resume deletion remains in the durable queue for retry until acknowledged.
select is(
  (select jsonb_array_length(public.execute_data_retention_job(false, 'manual_admin') -> 'pending_resume_paths')),
  1,
  'unconfirmed resume storage deletion stays queued for retry across runs'
);

select is(
  (select (public.list_data_retention_overview() ->> 'pending_storage_deletions')::integer),
  1,
  'retention overview reports pending uncleaned storage deletions before acknowledgement'
);

select is(
  public.mark_retention_storage_deleted(
    'recruitment-resumes',
    array['89800000-0000-0000-0000-000000000003/60800000-0000-0000-0000-000000000001/11111111-1111-4111-8111-111111111111.pdf']
  ),
  1,
  'active AAL2 admin can acknowledge confirmed storage deletion'
);

select is(
  (select jsonb_array_length(public.execute_data_retention_job(false, 'manual_admin') -> 'pending_resume_paths')),
  0,
  'acknowledged resume deletion is removed from pending_resume_paths'
);

-- Disabling a category skips old rows in that category.
select lives_ok(
  $$select public.update_data_retention_policy('read_notifications', 45, false)$$,
  'active AAL2 admin can disable a retention category'
);

reset role;
insert into public.notifications (id, user_id, category, title, body, created_at, read_at)
values (
  '10800000-0000-0000-0000-000000000099',
  '89800000-0000-0000-0000-000000000003',
  'events',
  'Disabled category notice',
  'Must remain because category is disabled',
  now() - interval '90 days',
  now() - interval '80 days'
);

set local role service_role;
select pg_temp.test_set_claims('request.jwt.claims', '{"role":"service_role"}', true);

select is(
  (select (public.execute_data_retention_job(false, 'scheduled_cron') -> 'categories' -> 'read_notifications' ->> 'affected')::integer),
  0,
  'disabled retention category reports 0 affected'
);

reset role;
select is(
  (select count(*) from public.notifications where id = '10800000-0000-0000-0000-000000000099'),
  1::bigint,
  'disabled retention category leaves old records untouched'
);

select is(
  (select count(*) from public.data_retention_job_runs),
  6::bigint,
  'every dry-run and live execution records a data_retention_job_runs audit entry'
);

select * from finish();

rollback;

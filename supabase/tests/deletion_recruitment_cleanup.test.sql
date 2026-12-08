begin;
select no_plan();

insert into auth.users (
  id, email, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at
) values
  ('f8100000-0000-0000-0000-000000000001', 'selected-applicant@example.test', now(), '{}', '{"full_name":"Selected Applicant"}', now(), now()),
  ('f8100000-0000-0000-0000-000000000002', 'scheduled-applicant@example.test', now(), '{}', '{"full_name":"Scheduled Applicant"}', now(), now()),
  ('f8100000-0000-0000-0000-000000000003', 'reviewer-decision@example.test', now(), '{}', '{"full_name":"Recruitment Lead"}', now(), now());

insert into public.recruitment_cycles (id, name, opens_on, closes_on, status) values
  ('f8200000-0000-0000-0000-000000000001', 'Autumn Cohort', date '2026-08-01', date '2026-09-01', 'closed'),
  ('f8200000-0000-0000-0000-000000000002', 'Spring Cohort', date '2026-10-01', date '2026-11-01', 'closed');

-- Insert applications as an active verified applicant before soft/hard deletion.
insert into public.recruitment_applications (
  id, cycle_id, applicant_id, applicant_name, applicant_email, applicant_type,
  student_id, branch, academic_year, semester, phone, github_url, linkedin_url,
  skills, interests, projects, experience, reason_for_joining, intended_contribution,
  resume_path, preferred_team, availability, status, decided_by, decided_at
) values (
  'f8300000-0000-0000-0000-000000000001',
  'f8200000-0000-0000-0000-000000000001',
  'f8100000-0000-0000-0000-000000000001',
  'Selected Applicant',
  'selected-applicant@example.test',
  'svit_student',
  '1VA24CS099',
  'Computer Science',
  '2nd Year',
  '4th Semester',
  '+919876543210',
  'https://github.com/selected-applicant',
  'https://linkedin.com/in/selected-applicant',
  'TypeScript, PostgreSQL',
  'Systems engineering',
  'Built campus tooling',
  '2 hackathons',
  'Contribute to open-source club tooling and mentor peers.',
  'Maintain backend APIs and review student pull requests.',
  'f8100000-0000-0000-0000-000000000001/f8200000-0000-0000-0000-000000000001/11111111-1111-4111-8111-111111111111.pdf',
  'Platform Engineering',
  '6 hours/week',
  'selected',
  'f8100000-0000-0000-0000-000000000003',
  now() - interval '10 days'
);

insert into public.recruitment_applications (
  id, cycle_id, applicant_id, applicant_name, applicant_email, applicant_type,
  phone, skills, interests, projects, experience, reason_for_joining, intended_contribution,
  resume_path, preferred_team, availability, status, interview_at, interview_details
) values (
  'f8300000-0000-0000-0000-000000000002',
  'f8200000-0000-0000-0000-000000000002',
  'f8100000-0000-0000-0000-000000000002',
  'Scheduled Applicant',
  'scheduled-applicant@example.test',
  'external',
  '+919812345678',
  'Rust, Linux',
  'Security automation',
  'CLI security tools',
  'Open-source contributor',
  'Collaborate with SVIT builders on security workflows.',
  'Help maintain CI security checks and documentation.',
  'f8100000-0000-0000-0000-000000000002/f8200000-0000-0000-0000-000000000002/22222222-2222-4222-8222-222222222222.pdf',
  'Security',
  '5 hours/week',
  'interview_scheduled',
  now() + interval '2 days',
  'Meet link and candidate personal phone notes'
);

insert into public.recruitment_evaluations (
  application_id, reviewer_id, technical_score, problem_solving_score,
  communication_score, teamwork_score, initiative_score, availability_score, notes
) values (
  'f8300000-0000-0000-0000-000000000001',
  'f8100000-0000-0000-0000-000000000003',
  5, 5, 4, 5, 5, 4,
  'Strong candidate notes containing personal context'
);

insert into public.recruitment_application_history (
  application_id, actor_id, event_type, from_status, to_status, note
) values (
  'f8300000-0000-0000-0000-000000000001',
  'f8100000-0000-0000-0000-000000000003',
  'status_changed',
  'interview_completed',
  'selected',
  'Selected with personal phone confirmation'
);

select ok(
  not has_function_privilege('authenticated', 'public.purge_deleted_account_recruitment_records()', 'EXECUTE'),
  'recruitment deletion cleanup trigger function is not client-callable'
);

select ok(
  not has_function_privilege('anon', 'public.list_pending_retention_storage_deletions(text)', 'EXECUTE'),
  'anonymous callers cannot list pending storage deletion paths'
);

-- Soft-delete the selected applicant (matches process_account_deletion_request behavior).
update public.profiles
set account_status = 'deleted'
where id = 'f8100000-0000-0000-0000-000000000001';

select is(
  (select applicant_name from public.recruitment_applications where id = 'f8300000-0000-0000-0000-000000000001'),
  'Redacted Applicant',
  'soft-deleting a selected applicant anonymizes recruitment application PII immediately'
);

select is(
  (select resume_path from public.recruitment_applications where id = 'f8300000-0000-0000-0000-000000000001'),
  null,
  'soft-deleting an applicant clears resume_path on the application row'
);

select ok(
  (select redacted_at is not null from public.recruitment_applications where id = 'f8300000-0000-0000-0000-000000000001'),
  'soft-deleting an applicant stamps redacted_at'
);

select is(
  (select count(*) from public.data_retention_storage_deletions
   where bucket_id = 'recruitment-resumes'
     and object_path = 'f8100000-0000-0000-0000-000000000001/f8200000-0000-0000-0000-000000000001/11111111-1111-4111-8111-111111111111.pdf'
     and deleted_at is null),
  1::bigint,
  'soft-deleting an applicant queues their private resume for storage deletion'
);

select is(
  (select notes from public.recruitment_evaluations where application_id = 'f8300000-0000-0000-0000-000000000001'),
  '',
  'soft-deleting an applicant clears evaluator free-text notes'
);

select is(
  (select note from public.recruitment_application_history where application_id = 'f8300000-0000-0000-0000-000000000001'),
  '',
  'soft-deleting an applicant clears recruitment history free-text notes'
);

-- Also verify interview_scheduled check constraint compatibility on soft-deletion, then hard-deletion.
savepoint interview_scheduled_soft_delete;
update public.profiles
set account_status = 'deleted'
where id = 'f8100000-0000-0000-0000-000000000002';

select is(
  (select interview_details from public.recruitment_applications where id = 'f8300000-0000-0000-0000-000000000002'),
  '[Redacted]',
  'soft-deleting an interview_scheduled applicant redacts interview_details without violating check constraints'
);
rollback to savepoint interview_scheduled_soft_delete;

-- Hard-deleting auth.users queues resume deletion before ON DELETE CASCADE removes the application row.
delete from auth.users
where id = 'f8100000-0000-0000-0000-000000000002';

select is(
  (select count(*) from public.data_retention_storage_deletions
   where bucket_id = 'recruitment-resumes'
     and object_path = 'f8100000-0000-0000-0000-000000000002/f8200000-0000-0000-0000-000000000002/22222222-2222-4222-8222-222222222222.pdf'
     and deleted_at is null),
  1::bigint,
  'hard-deleting auth.users queues private resume deletion before cascade removal'
);

-- Verify legal hold on rejected_recruitment_applications withholds active-profile
-- queued resumes while still allowing deleted/hard-deleted account resume cleanup.
insert into public.data_retention_storage_deletions (bucket_id, object_path)
values (
  'recruitment-resumes',
  'f8100000-0000-0000-0000-000000000003/f8200000-0000-0000-0000-000000000001/33333333-3333-4333-8333-333333333333.pdf'
);

update public.data_retention_policies
set enabled = false
where category = 'rejected_recruitment_applications';

set local role service_role;
select set_config('request.jwt.claims', '{"role":"service_role"}', true);

select ok(
  not (
    (public.execute_data_retention_job(false, 'scheduled_cron') -> 'pending_resume_paths')
    ? 'f8100000-0000-0000-0000-000000000003/f8200000-0000-0000-0000-000000000001/33333333-3333-4333-8333-333333333333.pdf'
  ),
  'disabling rejected_recruitment_applications under legal hold withholds non-deleted user resumes from deletion'
);

select ok(
  not (
    'f8100000-0000-0000-0000-000000000003/f8200000-0000-0000-0000-000000000001/33333333-3333-4333-8333-333333333333.pdf'
    = any(public.list_pending_retention_storage_deletions('recruitment-resumes'))
  )
  and (
    'f8100000-0000-0000-0000-000000000001/f8200000-0000-0000-0000-000000000001/11111111-1111-4111-8111-111111111111.pdf'
    = any(public.list_pending_retention_storage_deletions('recruitment-resumes'))
  ),
  'list_pending_retention_storage_deletions excludes held active-user resumes while returning deleted-account resumes'
);

reset role;

select * from finish();
rollback;

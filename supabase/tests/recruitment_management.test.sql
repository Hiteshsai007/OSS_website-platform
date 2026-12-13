begin;
\ir helpers/rbac-fixtures.inc

select plan(56);

insert into auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at
) values
  (
    '21000000-0000-0000-0000-000000000001',
    '00000000-0000-0000-0000-000000000000',
    'authenticated', 'authenticated', 'recruitment-president@example.test',
    crypt('temporary-test-password', gen_salt('bf')), now(),
    '{"provider":"email","providers":["email"]}', '{"full_name":"Test President"}', now(), now()
  ),
  (
    '21000000-0000-0000-0000-000000000002',
    '00000000-0000-0000-0000-000000000000',
    'authenticated', 'authenticated', 'recruitment-reviewer@example.test',
    crypt('temporary-test-password', gen_salt('bf')), now(),
    '{"provider":"email","providers":["email"]}', '{"full_name":"Test Reviewer"}', now(), now()
  ),
  (
    '21000000-0000-0000-0000-000000000003',
    '00000000-0000-0000-0000-000000000000',
    'authenticated', 'authenticated', 'recruitment-viewer@example.test',
    crypt('temporary-test-password', gen_salt('bf')), now(),
    '{"provider":"email","providers":["email"]}', '{"full_name":"Test Viewer"}', now(), now()
  ),
  (
    '21000000-0000-0000-0000-000000000004',
    '00000000-0000-0000-0000-000000000000',
    'authenticated', 'authenticated', 'recruitment-applicant@example.test',
    crypt('temporary-test-password', gen_salt('bf')), now(),
    '{"provider":"email","providers":["email"]}', '{"full_name":"Test Applicant"}', now(), now()
  ),
  (
    '21000000-0000-0000-0000-000000000005',
    '00000000-0000-0000-0000-000000000000',
    'authenticated', 'authenticated', 'recruitment-external@example.test',
    crypt('temporary-test-password', gen_salt('bf')), now(),
    '{"provider":"email","providers":["email"]}', '{"full_name":"External Applicant"}', now(), now()
  );

insert into public.leadership_assignments (user_id, role_id)
select '21000000-0000-0000-0000-000000000001', id
from public.roles
where key = 'president';

insert into public.leadership_assignments (user_id, role_id)
select '21000000-0000-0000-0000-000000000002', id
from public.roles
where key = 'secretary';

insert into public.recruitment_cycles (
  id, name, opens_on, closes_on, status, created_by
) values (
  '22000000-0000-0000-0000-000000000001',
  'Current recruitment cycle',
  current_date,
  current_date + 30,
  'open',
  '21000000-0000-0000-0000-000000000001'
);

insert into public.notification_preferences (user_id, category, in_app_enabled)
values ('21000000-0000-0000-0000-000000000005', 'recruitment', false)
on conflict (user_id, category) do update
set in_app_enabled = excluded.in_app_enabled;

select ok(
  not has_table_privilege('authenticated', 'public.recruitment_applications', 'SELECT'),
  'authenticated users cannot read recruitment application records directly'
);

select ok(
  not has_function_privilege('anon', 'public.list_recruitment_applications(uuid)', 'EXECUTE'),
  'anonymous users cannot execute the private application-list RPC'
);

select ok(
  not (select bucket.public from storage.buckets bucket where bucket.id = 'recruitment-resumes'),
  'recruitment resumes use a private storage bucket'
);

select pg_temp.prepare_rbac_fixture();
set local role authenticated;
select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"21000000-0000-0000-0000-000000000003","role":"authenticated","aal":"aal2"}',
  true
);

select throws_ok(
  $$select public.create_recruitment_cycle('Unauthorized cycle', current_date, current_date + 7)$$,
  '42501',
  'Recruitment-management permission is required',
  'users without recruitment permission cannot create cycles'
);

select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"21000000-0000-0000-0000-000000000002","role":"authenticated","aal":"aal2"}',
  true
);

select lives_ok(
  $$select public.create_recruitment_cycle('Future recruitment cycle', current_date + 5, current_date + 20)$$,
  'recruitment managers can create a dated cycle'
);

select is(
  (select count(*) from public.get_open_recruitment_cycle()),
  1::bigint,
  'verified applicants can see the open cycle without seeing applications'
);

select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"21000000-0000-0000-0000-000000000004","role":"authenticated","aal":"aal1"}',
  true
);

select throws_ok(
  $$select public.submit_recruitment_application(
    '22000000-0000-0000-0000-000000000001',
    'Unverified Applicant', 'external', '', '', '', '', '+1 555 555 0100',
    '', '', 'TypeScript', 'Open source', 'A sample project', 'Volunteer work',
    'I want to learn and contribute to open source.',
    'I can contribute to frontend features and documentation.',
    null, 'Web development', 'Weekday evenings'
  )$$,
  '22023',
  'Complete the security verification and try again',
  'the write boundary rejects applications that skip the verified server path'
);
select pg_temp.test_issue_form_grant('recruitment', '21000000-0000-0000-0000-000000000004'::uuid);
select throws_ok(
  $$select public.submit_recruitment_application(
    '22000000-0000-0000-0000-000000000001',
    'Test Applicant', 'svit_student', '', '', '', '', '+91 98765 43210',
    '', '', 'TypeScript', 'Open source', 'A sample project', 'Student project',
    'I want to learn and contribute to open source.',
    'I can contribute to frontend features and documentation.',
    '', 'Web development', 'Weekday evenings'
  )$$,
  '22023',
  'Application details are invalid',
  'SVIT applicants must provide student details'
);

select pg_temp.test_issue_form_grant('recruitment', '21000000-0000-0000-0000-000000000004'::uuid);
select lives_ok(
  $$select public.submit_recruitment_application(
    '22000000-0000-0000-0000-000000000001',
    'Test Applicant', 'svit_student', '1SV23CS001', 'Computer Science',
    'Third year', 'Fifth semester', '+91 98765 43210',
    'https://github.com/applicant', 'https://linkedin.com/in/applicant',
    'TypeScript, React', 'Developer tooling', 'A sample project',
    'Student project experience', 'I want to learn and contribute to open source.',
    'I can contribute to frontend features and documentation.',
    '21000000-0000-0000-0000-000000000004/22000000-0000-0000-0000-000000000001/23000000-0000-0000-0000-000000000001.pdf',
    'Web development', 'Weekday evenings'
  )$$,
  'a verified SVIT applicant can submit an application'
);

select ok(
  not public.can_delete_recruitment_resume(
    '21000000-0000-0000-0000-000000000004/22000000-0000-0000-0000-000000000001/23000000-0000-0000-0000-000000000001.pdf'
  ),
  'applicants cannot delete a resume after it is attached to an application'
);

select pg_temp.test_issue_form_grant('recruitment', '21000000-0000-0000-0000-000000000004'::uuid);
select throws_ok(
  $$select public.submit_recruitment_application(
    '22000000-0000-0000-0000-000000000001',
    'Test Applicant', 'svit_student', '1SV23CS001', 'Computer Science',
    'Third year', 'Fifth semester', '+91 98765 43210',
    'https://github.com/applicant', '', 'TypeScript, React', 'Developer tooling',
    'A sample project', 'Student project experience',
    'I want to learn and contribute to open source.',
    'I can contribute to frontend features and documentation.',
    null, 'Web development', 'Weekday evenings'
  )$$,
  '22023',
  'You have already applied for this recruitment cycle',
  'an applicant cannot submit duplicate applications in a cycle'
);

select is(
  (select status
   from public.get_my_recruitment_application('22000000-0000-0000-0000-000000000001')),
  'submitted',
  'applicants can view their own application status'
);

select is(
  (select count(*) from public.get_my_recruitment_applications()),
  1::bigint,
  'applicants can view their own application history across cycles'
);

select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"21000000-0000-0000-0000-000000000005","role":"authenticated","aal":"aal1"}',
  true
);

select pg_temp.test_issue_form_grant('recruitment', '21000000-0000-0000-0000-000000000005'::uuid);
select lives_ok(
  $$select public.submit_recruitment_application(
    '22000000-0000-0000-0000-000000000001',
    'External Applicant', 'external', '', '', '', '', '+1 555 555 0100',
    '', '', 'Design, writing', 'Community building', 'A community website',
    'Volunteer experience', 'I want to help more people contribute.',
    'I can help with onboarding and documentation.',
    null, 'Community', 'Evenings and weekends'
  )$$,
  'external applicants can apply without SVIT-only fields'
);

select is(
  (select count(*)
   from public.notifications
   where user_id = '21000000-0000-0000-0000-000000000005'
     and category = 'recruitment'),
  0::bigint,
  'application notifications respect the in-app preference'
);

select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"21000000-0000-0000-0000-000000000003","role":"authenticated","aal":"aal2"}',
  true
);

select throws_ok(
  $$select * from public.list_recruitment_applications(
    '22000000-0000-0000-0000-000000000001'
  )$$,
  '42501',
  'Recruitment-management permission is required',
  'non-managers cannot view applicant data'
);

select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"21000000-0000-0000-0000-000000000002","role":"authenticated","aal":"aal2"}',
  true
);

select is(
  (select applicant_email
   from public.list_recruitment_applications('22000000-0000-0000-0000-000000000001')
   where applicant_email = 'recruitment-applicant@example.test'),
  'recruitment-applicant@example.test',
  'authorized reviewers can read applicant details'
);

select is(
  (select resume_path
   from public.list_recruitment_applications('22000000-0000-0000-0000-000000000001')
   where applicant_email = 'recruitment-applicant@example.test'),
  '21000000-0000-0000-0000-000000000004/22000000-0000-0000-0000-000000000001/23000000-0000-0000-0000-000000000001.pdf',
  'authorized staff receive only the private storage path for a resume'
);

select throws_ok(
  $$select public.assign_recruitment_reviewer(
    (select application_id
     from public.list_recruitment_applications('22000000-0000-0000-0000-000000000001')
     where applicant_email = 'recruitment-applicant@example.test'),
    '21000000-0000-0000-0000-000000000003',
    ''
  )$$,
  '22023',
  'The selected reviewer is not authorized to review applications',
  'reviewers must hold a recruitment permission'
);

-- Candidate eligibility follows GitHub-bound roles, without requiring that a
-- candidate be signed in while another manager assigns them.
reset role;
select set_config('request.jwt.claims', '{"role":"service_role"}', true);
delete from public.rbac_github_sessions where user_id='21000000-0000-0000-0000-000000000002';
set local role authenticated;
select pg_temp.test_set_claims('request.jwt.claims', '{"sub":"21000000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal2"}', true);
select is((select count(*) from public.list_recruitment_reviewers() where user_id='21000000-0000-0000-0000-000000000002'), 1::bigint,
  'verified GitHub-bound reviewer is listed without an active role session');
select is((select can_make_final_decision from public.list_recruitment_reviewers() where user_id='21000000-0000-0000-0000-000000000002'), false,
  'secretary is correctly shown without final-decision permission');
reset role;
select pg_temp.prepare_rbac_fixture();
select set_config('request.jwt.claims', '{"role":"service_role"}', true);
delete from public.rbac_assignment_github where assignment_id in
  (select id from public.leadership_assignments where user_id='21000000-0000-0000-0000-000000000002');
set local role authenticated;
select pg_temp.test_set_claims('request.jwt.claims', '{"sub":"21000000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal2"}', true);
select is((select count(*) from public.list_recruitment_reviewers() where user_id='21000000-0000-0000-0000-000000000002'), 0::bigint,
  'unbound historical leadership is excluded from reviewer list');
select throws_ok($$select public.assign_recruitment_reviewer(
  (select application_id from public.list_recruitment_applications('22000000-0000-0000-0000-000000000001') where applicant_email='recruitment-applicant@example.test'),
  '21000000-0000-0000-0000-000000000002', '')$$,
  '22023', 'The selected reviewer is not authorized to review applications', 'unbound reviewer cannot be assigned');
reset role;
select pg_temp.prepare_rbac_fixture();
select set_config('request.jwt.claims', '{"role":"service_role"}', true);
update public.github_accounts set disconnected_at=now() where user_id='21000000-0000-0000-0000-000000000002';
set local role authenticated;
select pg_temp.test_set_claims('request.jwt.claims', '{"sub":"21000000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal2"}', true);
select is((select count(*) from public.list_recruitment_reviewers() where user_id='21000000-0000-0000-0000-000000000002'), 0::bigint,
  'disconnected GitHub reviewer is excluded from list');
select throws_ok($$select public.assign_recruitment_reviewer(
  (select application_id from public.list_recruitment_applications('22000000-0000-0000-0000-000000000001') where applicant_email='recruitment-applicant@example.test'),
  '21000000-0000-0000-0000-000000000002', '')$$,
  '22023', 'The selected reviewer is not authorized to review applications', 'disconnected GitHub reviewer cannot be assigned');
reset role;
select set_config('request.jwt.claims', '{"role":"service_role"}', true);
update public.github_accounts set disconnected_at=null where user_id='21000000-0000-0000-0000-000000000002';
update auth.identities set provider_id='999999999' where user_id='21000000-0000-0000-0000-000000000002' and provider='github';
set local role authenticated;
select pg_temp.test_set_claims('request.jwt.claims', '{"sub":"21000000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal2"}', true);
select is((select count(*) from public.list_recruitment_reviewers() where user_id='21000000-0000-0000-0000-000000000002'), 0::bigint,
  'mismatched authentication identity is excluded');
select throws_ok($$select public.assign_recruitment_reviewer(
  (select application_id from public.list_recruitment_applications('22000000-0000-0000-0000-000000000001') where applicant_email='recruitment-applicant@example.test'),
  '21000000-0000-0000-0000-000000000002', '')$$,
  '22023', 'The selected reviewer is not authorized to review applications', 'mismatched authentication identity cannot be assigned');
reset role;
select set_config('request.jwt.claims', '{"role":"service_role"}', true);
update auth.identities set provider_id=(select github_account_id::text from public.github_accounts where user_id='21000000-0000-0000-0000-000000000002') where user_id='21000000-0000-0000-0000-000000000002' and provider='github';
insert into public.leadership_assignments (user_id, role_id)
select '21000000-0000-0000-0000-000000000002', id from public.roles where key='vice_president';
delete from public.rbac_assignment_github where assignment_id in
  (select a.id from public.leadership_assignments a join public.roles r on r.id=a.role_id where a.user_id='21000000-0000-0000-0000-000000000002' and r.key='vice_president');
set local role authenticated;
select pg_temp.test_set_claims('request.jwt.claims', '{"sub":"21000000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal2"}', true);
select is((select count(*) from public.list_recruitment_reviewers() where user_id='21000000-0000-0000-0000-000000000002'), 1::bigint,
  'bound secretary remains eligible despite an unbound higher designation');
select is((select can_make_final_decision from public.list_recruitment_reviewers() where user_id='21000000-0000-0000-0000-000000000002'), false,
  'unbound higher role cannot add final-decision permission');
reset role;
select pg_temp.prepare_rbac_fixture();
set local role authenticated;
select pg_temp.test_set_claims('request.jwt.claims', '{"sub":"21000000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal2"}', true);
select is((select can_make_final_decision from public.list_recruitment_reviewers() where user_id='21000000-0000-0000-0000-000000000002'), true,
  'highest bound vice president grants final-decision permission');
reset role;
select set_config('request.jwt.claims', '{"role":"service_role"}', true);
update public.leadership_assignments set revoked_at=now() where user_id='21000000-0000-0000-0000-000000000002'
  and role_id=(select id from public.roles where key='vice_president');
set local role authenticated;
select pg_temp.test_set_claims('request.jwt.claims', '{"sub":"21000000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal2"}', true);
select is((select can_make_final_decision from public.list_recruitment_reviewers() where user_id='21000000-0000-0000-0000-000000000002'), false,
  'revoked higher role does not confer final-decision permission');
select is((select count(*) from public.list_recruitment_reviewers() where user_id='21000000-0000-0000-0000-000000000002'), 1::bigint,
  'remaining bound secretary stays eligible after higher role revocation');

-- Suspended role holders are neither suggested nor assignable.
reset role;
select set_config('request.jwt.claims', '{"role":"service_role"}', true);
update public.profiles set account_status='suspended' where id='21000000-0000-0000-0000-000000000002';
set local role authenticated;
select pg_temp.test_set_claims('request.jwt.claims', '{"sub":"21000000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal2"}', true);
select is((select count(*) from public.list_recruitment_reviewers() where user_id='21000000-0000-0000-0000-000000000002'), 0::bigint,
  'suspended reviewer is excluded from the selection list');
select throws_ok($$select public.assign_recruitment_reviewer(
  (select application_id from public.list_recruitment_applications('22000000-0000-0000-0000-000000000001') where applicant_email='recruitment-applicant@example.test'),
  '21000000-0000-0000-0000-000000000002', '')$$,
  '22023', 'The selected reviewer is not authorized to review applications', 'suspended reviewer cannot be assigned');
reset role;
select set_config('request.jwt.claims', '{"role":"service_role"}', true);
update public.profiles set account_status='active' where id='21000000-0000-0000-0000-000000000002';
set local role authenticated;
select pg_temp.test_set_claims('request.jwt.claims', '{"sub":"21000000-0000-0000-0000-000000000002","role":"authenticated","aal":"aal2"}', true);

select lives_ok(
  $$select public.assign_recruitment_reviewer(
    (select application_id
     from public.list_recruitment_applications('22000000-0000-0000-0000-000000000001')
     where applicant_email = 'recruitment-applicant@example.test'),
    '21000000-0000-0000-0000-000000000002',
    'Assign for first review'
  )$$,
  'recruitment managers can assign an authorized reviewer'
);

select is(
  (select count(*)
   from public.notifications
   where user_id = '21000000-0000-0000-0000-000000000002'
     and category = 'recruitment'
     and title = 'Application assigned for review'),
  1::bigint,
  'reviewer assignments generate preference-aware in-app notifications'
);

select lives_ok(
  $$select public.review_recruitment_application(
    (select application_id
     from public.list_recruitment_applications('22000000-0000-0000-0000-000000000001')
     where applicant_email = 'recruitment-applicant@example.test'),
    'initial_screening'
  )$$,
  'reviewers can move submitted applications into screening'
);

select lives_ok(
  $$select public.review_recruitment_application(
    (select application_id
     from public.list_recruitment_applications('22000000-0000-0000-0000-000000000001')
     where applicant_email = 'recruitment-applicant@example.test'),
    'shortlisted'
  )$$,
  'screened applications can be shortlisted'
);

select throws_ok(
  $$select public.review_recruitment_application(
    (select application_id
     from public.list_recruitment_applications('22000000-0000-0000-0000-000000000001')
     where applicant_email = 'recruitment-applicant@example.test'),
    'interview_scheduled'
  )$$,
  '22023',
  'Assign a reviewer and provide a future interview time and details before scheduling',
  'interviews require an assigned reviewer, time and details'
);

select lives_ok(
  $$select public.review_recruitment_application(
    (select application_id
     from public.list_recruitment_applications('22000000-0000-0000-0000-000000000001')
     where applicant_email = 'recruitment-applicant@example.test'),
    'interview_scheduled',
    now() + interval '1 day',
    'Interview room 2'
  )$$,
  'authorized managers can schedule interviews'
);

select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"21000000-0000-0000-0000-000000000004","role":"authenticated","aal":"aal1"}',
  true
);

select is(
  (select interview_details
   from public.get_my_recruitment_application('22000000-0000-0000-0000-000000000001')),
  'Interview room 2',
  'applicants can see their own interview details'
);

select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"21000000-0000-0000-0000-000000000002","role":"authenticated","aal":"aal2"}',
  true
);

select throws_ok(
  $$select public.review_recruitment_application(
    (select application_id
     from public.list_recruitment_applications('22000000-0000-0000-0000-000000000001')
     where applicant_email = 'recruitment-applicant@example.test'),
    'interview_completed'
  )$$,
  '22023',
  'The application cannot move from its current status to the selected status',
  'an interview cannot be completed without a submitted evaluation'
);

select lives_ok(
  $$select public.submit_recruitment_evaluation(
    (select application_id
     from public.list_recruitment_applications('22000000-0000-0000-0000-000000000001')
     where applicant_email = 'recruitment-applicant@example.test'),
    '{"technical":5,"problem_solving":4,"communication":4,"teamwork":5,"initiative":4,"availability":3}'::jsonb,
    null,
    'Strong problem-solving and collaboration.'
  )$$,
  'the assigned reviewer can submit a scored evaluation'
);

select is(
  (select jsonb_array_length(evaluations)
   from public.list_recruitment_applications('22000000-0000-0000-0000-000000000001')
   where applicant_email = 'recruitment-applicant@example.test'),
  1,
  'authorized reviewers can see evaluation records'
);

select lives_ok(
  $$select public.review_recruitment_application(
    (select application_id
     from public.list_recruitment_applications('22000000-0000-0000-0000-000000000001')
     where applicant_email = 'recruitment-applicant@example.test'),
    'interview_completed'
  )$$,
  'an evaluated interview can be marked complete'
);

select throws_ok(
  $$select public.review_recruitment_application(
    (select application_id
     from public.list_recruitment_applications('22000000-0000-0000-0000-000000000001')
     where applicant_email = 'recruitment-applicant@example.test'),
    'selected'
  )$$,
  '42501',
  'Final recruitment-decision permission is required',
  'reviewers cannot make final decisions without decision permission'
);

select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"21000000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal2"}',
  true
);

select ok(
  public.has_permission('recruitment.decide'),
  'the president role has final recruitment-decision permission'
);

select lives_ok(
  $$select public.approve_recruitment_membership(
    (select application_id
     from public.list_recruitment_applications('22000000-0000-0000-0000-000000000001')
     where applicant_email = 'recruitment-applicant@example.test'),
    current_date + 365
  )$$,
  'authorized decision makers can select an applicant after the interview'
);

select is(
  (select status
   from public.list_recruitment_applications('22000000-0000-0000-0000-000000000001')
   where applicant_email = 'recruitment-applicant@example.test'),
  'selected',
  'the final decision is visible to authorized recruitment staff'
);

select is(
  (select jsonb_array_length(history)
   from public.list_recruitment_applications('22000000-0000-0000-0000-000000000001')
   where applicant_email = 'recruitment-applicant@example.test'),
  8,
  'submission, assignment, stages and evaluation are retained in history'
);

select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"21000000-0000-0000-0000-000000000002","role":"authenticated","aal":"aal2"}',
  true
);

select throws_ok(
  $$select public.set_recruitment_cycle_status(
    (select cycle_id
     from public.list_recruitment_cycles()
     where name = 'Future recruitment cycle'),
    'open'
  )$$,
  '22023',
  'The cycle can only be opened within its configured date range',
  'a future cycle cannot be opened early'
);

select lives_ok(
  $$select public.create_recruitment_cycle('Second current cycle', current_date, current_date + 5)$$,
  'managers can prepare a second cycle without opening it'
);

select throws_ok(
  $$select public.set_recruitment_cycle_status(
    (select cycle_id
     from public.list_recruitment_cycles()
     where name = 'Second current cycle'),
    'open'
  )$$,
  '22023',
  'Close the current recruitment cycle before opening another',
  'only one recruitment cycle can accept applications at a time'
);

reset role;
select set_config('request.jwt.claims', '{"role":"service_role"}', true);
delete from public.rbac_github_sessions where user_id='21000000-0000-0000-0000-000000000002';
set local role authenticated;
select pg_temp.test_set_claims('request.jwt.claims', '{"sub":"21000000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal2"}', true);
select lives_ok($$select public.assign_recruitment_reviewer(
  (select application_id from public.list_recruitment_applications('22000000-0000-0000-0000-000000000001') where applicant_email='recruitment-external@example.test'),
  '21000000-0000-0000-0000-000000000002', '')$$,
  'a GitHub-bound reviewer can be assigned while signed out');
select ok(not has_function_privilege('authenticated', 'public.rbac_github_eligible_role(uuid)', 'EXECUTE'),
  'the prospective role helper is not exposed to clients');
select set_config('test.assigned_application', (select application_id::text from public.list_recruitment_applications('22000000-0000-0000-0000-000000000001') where applicant_email='recruitment-external@example.test'), true);
select pg_temp.test_set_claims('request.jwt.claims', '{"sub":"21000000-0000-0000-0000-000000000002","role":"authenticated","aal":"aal2"}', true);
select throws_ok($$select public.submit_recruitment_evaluation(current_setting('test.assigned_application')::uuid, '{"technical":5,"problem_solving":5,"communication":5,"teamwork":5,"initiative":5,"availability":5}'::jsonb, null, '')$$,
  '42501', 'Recruitment-management permission is required', 'assignment does not grant review access without a verified GitHub session');

select * from finish();
rollback;

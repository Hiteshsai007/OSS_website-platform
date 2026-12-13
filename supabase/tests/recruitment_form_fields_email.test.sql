begin;
\ir helpers/rbac-fixtures.inc

select no_plan();

insert into auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at
) values
  (
    '66000000-0000-0000-0000-000000000001',
    '00000000-0000-0000-0000-000000000000',
    'authenticated', 'authenticated', 'ff-recruiter@example.test',
    crypt('temporary-test-password', gen_salt('bf')), now(),
    '{"provider":"email","providers":["email"]}', '{"full_name":"FF Recruiter"}', now(), now()
  ),
  (
    '66000000-0000-0000-0000-000000000002',
    '00000000-0000-0000-0000-000000000000',
    'authenticated', 'authenticated', 'ff-applicant-one@example.test',
    crypt('temporary-test-password', gen_salt('bf')), now(),
    '{"provider":"email","providers":["email"]}', '{"full_name":"FF Applicant One"}', now(), now()
  ),
  (
    '66000000-0000-0000-0000-000000000003',
    '00000000-0000-0000-0000-000000000000',
    'authenticated', 'authenticated', 'ff-applicant-two@example.test',
    crypt('temporary-test-password', gen_salt('bf')), now(),
    '{"provider":"email","providers":["email"]}', '{"full_name":"FF Applicant Two"}', now(), now()
  ),
  (
    '66000000-0000-0000-0000-000000000004',
    '00000000-0000-0000-0000-000000000000',
    'authenticated', 'authenticated', 'ff-applicant-three@example.test',
    crypt('temporary-test-password', gen_salt('bf')), now(),
    '{"provider":"email","providers":["email"]}', '{"full_name":"FF Applicant Three"}', now(), now()
  );

insert into public.leadership_assignments (user_id, role_id)
select user_id, id
from public.roles
join (values
  ('66000000-0000-0000-0000-000000000001'::uuid)
) as leaders(user_id) on true
where key = 'president';

insert into public.recruitment_cycles (id, name, opens_on, closes_on, status, created_by)
values
  (
    '23710000-0000-0000-0000-000000000001',
    'Form fields cycle', current_date - 1, current_date + 30, 'open',
    '66000000-0000-0000-0000-000000000001'
  );

insert into public.recruitment_applications (
  id, cycle_id, applicant_id, applicant_name, applicant_email, applicant_type,
  phone, skills, interests, projects, experience, reason_for_joining,
  intended_contribution, preferred_team, availability, status, assigned_reviewer_id
) values
  (
    '33710000-0000-0000-0000-000000000002',
    '23710000-0000-0000-0000-000000000001',
    '66000000-0000-0000-0000-000000000003',
    'FF Applicant Two', 'ff-applicant-two@example.test', 'external',
    '+1 555 555 0200', 'TypeScript', 'Open source', 'Sample project', 'Volunteer work',
    'I want to learn and contribute to open source.',
    'I can contribute to frontend features and documentation.',
    'Web development', 'Weekday evenings', 'shortlisted',
    '66000000-0000-0000-0000-000000000001'
  ),
  (
    '33710000-0000-0000-0000-000000000003',
    '23710000-0000-0000-0000-000000000001',
    '66000000-0000-0000-0000-000000000004',
    'FF Applicant Three', 'ff-applicant-three@example.test', 'external',
    '+1 555 555 0201', 'Rust', 'Systems', 'Sample project two', 'Internship',
    'I want to build reliable systems with the club.',
    'I can contribute to tooling and infrastructure.',
    'Platform', 'Weekends', 'shortlisted',
    '66000000-0000-0000-0000-000000000001'
  );

-- =====================================================================
-- Configurable application form fields
-- =====================================================================

select is(
  (select count(*)::int
   from jsonb_array_elements(public.get_recruitment_form_fields('23710000-0000-0000-0000-000000000001')) field_row),
  0,
  'cycles without configured questions keep the fixed application form'
);

select pg_temp.prepare_rbac_fixture();
set local role authenticated;

select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"66000000-0000-0000-0000-000000000002","role":"authenticated","aal":"aal1"}',
  true
);

select throws_ok(
  $$select public.replace_recruitment_form_fields(
      '23710000-0000-0000-0000-000000000001',
      '[{"field_key":"portfolio_link","label":"Portfolio link","field_type":"text","required":false,"position":1}]'::jsonb
    )$$,
  '42501',
  'Recruitment-management permission is required',
  'applicants cannot configure the application form'
);

select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"66000000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal2"}',
  true
);

select is(
  (select public.replace_recruitment_form_fields(
    '23710000-0000-0000-0000-000000000001',
    '[
      {"field_key":"portfolio_link","label":"Portfolio link","field_type":"text","required":false,"position":1},
      {"field_key":"open_source_goal","label":"Open source goal","field_type":"textarea","required":true,"position":2}
    ]'::jsonb
  )),
  2,
  'recruitment managers can configure per-cycle application questions'
);

select throws_ok(
  $$select public.replace_recruitment_form_fields(
      '23710000-0000-0000-0000-000000000001',
      '[{"field_key":"portfolio_link","label":"Portfolio link","field_type":"url","required":false,"position":1}]'::jsonb
    )$$,
  '22023',
  'Form field types must be text or textarea',
  'unsupported question types are rejected'
);

select throws_ok(
  $$select public.replace_recruitment_form_fields(
      '23710000-0000-0000-0000-000000000001',
      '[
        {"field_key":"portfolio_link","label":"Portfolio link","field_type":"text","required":false,"position":1},
        {"field_key":"portfolio_link","label":"Duplicate","field_type":"text","required":false,"position":2}
      ]'::jsonb
    )$$,
  '22023',
  'Form field keys and positions must be unique',
  'duplicate question keys are rejected'
);

-- Applicants answer the configured questions through the regular submission.
-- Failed submissions roll the statement back, so one verified-path grant
-- covers the rejected attempts and the successful application.
select pg_temp.test_issue_form_grant('recruitment', '66000000-0000-0000-0000-000000000002'::uuid);

select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"66000000-0000-0000-0000-000000000002","role":"authenticated","aal":"aal1"}',
  true
);

select throws_ok(
  $$select public.submit_recruitment_application(
    '23710000-0000-0000-0000-000000000001',
    'FF Applicant One', 'external', '', '', '', '',
    '+1 555 555 0202', '', '',
    'TypeScript', 'Open source', 'Sample project', 'Volunteer work',
    'I want to learn and contribute to open source.',
    'I can contribute to frontend features and documentation.',
    '', 'Web development', 'Weekday evenings',
    '{"portfolio_link":"https://github.com/ff-one"}'::jsonb
  )$$,
  '22023',
  'Answer every required custom application question',
  'required custom questions must be answered'
);

select throws_ok(
  $$select public.submit_recruitment_application(
    '23710000-0000-0000-0000-000000000001',
    'FF Applicant One', 'external', '', '', '', '',
    '+1 555 555 0202', '', '',
    'TypeScript', 'Open source', 'Sample project', 'Volunteer work',
    'I want to learn and contribute to open source.',
    'I can contribute to frontend features and documentation.',
    '', 'Web development', 'Weekday evenings',
    '{"open_source_goal":"Build tooling.","hidden_field":"sneaky"}'::jsonb
  )$$,
  '22023',
  'Custom answers must use the configured application questions',
  'answers outside the configured questions are rejected'
);

select throws_ok(
  $$select public.submit_recruitment_application(
    '23710000-0000-0000-0000-000000000001',
    'FF Applicant One', 'external', '', '', '', '',
    '+1 555 555 0202', '', '',
    'TypeScript', 'Open source', 'Sample project', 'Volunteer work',
    'I want to learn and contribute to open source.',
    'I can contribute to frontend features and documentation.',
    '', 'Web development', 'Weekday evenings',
    jsonb_build_object('portfolio_link', repeat('a', 301), 'open_source_goal', 'Build tooling.')
  )$$,
  '22023',
  'Custom application answers must be text within the allowed length',
  'overlong single-line answers are rejected'
);

select lives_ok(
  $$select public.submit_recruitment_application(
    '23710000-0000-0000-0000-000000000001',
    'FF Applicant One', 'external', '', '', '', '',
    '+1 555 555 0202', '', '',
    'TypeScript', 'Open source', 'Sample project', 'Volunteer work',
    'I want to learn and contribute to open source.',
    'I can contribute to frontend features and documentation.',
    '', 'Web development', 'Weekday evenings',
    '{"portfolio_link":"https://github.com/ff-one","open_source_goal":"Build tooling."}'::jsonb
  )$$,
  'valid applications include the configured answers'
);

reset role;

select is(
  (select application.custom_answers ->> 'open_source_goal'
   from public.recruitment_applications application
   where application.applicant_id = '66000000-0000-0000-0000-000000000002'),
  'Build tooling.',
  'configured answers are stored on the application'
);

set local role authenticated;

select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"66000000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal2"}',
  true
);

select is(
  (select application.custom_answers ->> 'portfolio_link'
   from public.list_recruitment_applications('23710000-0000-0000-0000-000000000001') application
   where application.applicant_id = '66000000-0000-0000-0000-000000000002'),
  'https://github.com/ff-one',
  'the application listing surfaces the configured answers'
);

-- =====================================================================
-- Interview-scheduling email outbox
-- =====================================================================

reset role;

select is(
  (select collection_enabled from public.recruitment_interview_email_settings),
  false,
  'interview email collection defaults to off'
);

set local role authenticated;

select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"66000000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal2"}',
  true
);

select lives_ok(
  $$select public.review_recruitment_application(
    '33710000-0000-0000-0000-000000000002',
    'interview_scheduled',
    now() + interval '2 days',
    'https://meet.example.test/ff-room-two',
    ''
  )$$,
  'a recruiter can schedule the interview'
);

reset role;

select is(
  (select count(*) from public.recruitment_interview_email_outbox),
  0::bigint,
  'disabled collection queues no interview email jobs'
);

set local role service_role;
select set_config('request.jwt.claims', '{"role":"service_role"}', true);
update public.recruitment_interview_email_settings set collection_enabled = true where singleton;
reset role;

set local role authenticated;

select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"66000000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal2"}',
  true
);

select lives_ok(
  $$select public.review_recruitment_application(
    '33710000-0000-0000-0000-000000000003',
    'interview_scheduled',
    now() + interval '3 days',
    'https://meet.example.test/ff-room-three',
    ''
  )$$,
  'a recruiter can schedule a second interview'
);

reset role;

select is(
  (select count(*) from public.recruitment_interview_email_outbox where state = 'pending'),
  1::bigint,
  'enabled collection queues one job per scheduled interview'
);

set local role authenticated;

select throws_ok(
  $$select * from public.recruitment_interview_email_outbox$$,
  '42501', null,
  'users cannot access the private interview email outbox'
);

select throws_ok(
  $$select public.claim_recruitment_interview_emails()$$,
  '42501', null,
  'users cannot claim interview email jobs'
);

reset role;

create temp table leases (job_id uuid, token uuid);
grant select, insert, delete on leases to service_role;
set local role service_role;
select set_config('request.jwt.claims', '{"role":"service_role"}', true);
insert into leases select * from public.claim_recruitment_interview_emails();

select is((select count(*) from leases), 1::bigint, 'the worker claims the queued job');
select is((select count(*) from public.claim_recruitment_interview_emails()), 0::bigint, 'leased jobs are not claimed twice');

select is(
  (select p.recipient_email
   from leases l cross join lateral public.prepare_recruitment_interview_recipient(l.job_id, l.token) p),
  'ff-applicant-three@example.test',
  'the worker receives the applicant address immediately before sending'
);

select is(
  (select p.interview_details
   from leases l cross join lateral public.prepare_recruitment_interview_recipient(l.job_id, l.token) p),
  'https://meet.example.test/ff-room-three',
  'the worker receives the interview details immediately before sending'
);

select is(
  (select count(*) from leases l cross join lateral public.prepare_recruitment_interview_recipient(l.job_id, gen_random_uuid()) p),
  0::bigint,
  'a wrong lease token cannot access the recipient'
);

select is(
  (select result from leases l cross join lateral public.begin_recruitment_interview_email_attempt(l.job_id, l.token, repeat('a', 64))),
  'ready',
  'provider attempts record a stable fingerprint before sending'
);

select ok(
  (select public.finish_recruitment_interview_email(l.job_id, l.token, true, null) from leases l),
  'provider acceptance is recorded'
);

reset role;

select is(
  (select count(*) from public.recruitment_interview_email_outbox where state = 'accepted'),
  1::bigint,
  'the accepted job is closed'
);

set local role service_role;
select set_config('request.jwt.claims', '{"role":"service_role"}', true);

select is(
  (select failed_count from public.recruitment_interview_email_health()),
  0::bigint,
  'health reports no failures after acceptance'
);

reset role;

insert into public.recruitment_interview_email_outbox (source_event_id, application_id, applicant_id)
values (
  900001,
  '33710000-0000-0000-0000-000000000003',
  '66000000-0000-0000-0000-000000000004'
);

set local role service_role;
select set_config('request.jwt.claims', '{"role":"service_role"}', true);
update public.recruitment_interview_email_settings set collection_enabled = false where singleton;

select throws_ok(
  $$select * from public.claim_recruitment_interview_emails()$$,
  '55000', null,
  'a disabled worker cannot claim jobs'
);

reset role;

select is(
  (select count(*) from public.recruitment_interview_email_outbox where state = 'pending'),
  1::bigint,
  'disabling collection preserves undelivered jobs'
);

set local role service_role;
select set_config('request.jwt.claims', '{"role":"service_role"}', true);
update public.recruitment_interview_email_settings set collection_enabled = true where singleton;
delete from leases;
insert into leases select * from public.claim_recruitment_interview_emails();

select is((select count(*) from leases), 1::bigint, 'the preserved job is claimable again');

update public.recruitment_interview_email_settings set collection_enabled = false where singleton;

reset role;

select is(
  (select count(*) from public.recruitment_interview_email_outbox where state = 'leased'),
  0::bigint,
  'disabling collection revokes outstanding leases'
);

update public.profiles set account_status = 'deleted'
where id = '66000000-0000-0000-0000-000000000004';

select is(
  (select count(*) from public.recruitment_interview_email_outbox),
  0::bigint,
  'soft deletion purges the applicant email metadata'
);

select * from finish();
rollback;

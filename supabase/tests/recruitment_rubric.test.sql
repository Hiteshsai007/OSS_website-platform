begin;
\ir helpers/rbac-fixtures.inc

select plan(17);

insert into auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at
) values
  (
    '56000000-0000-0000-0000-000000000001',
    '00000000-0000-0000-0000-000000000000',
    'authenticated', 'authenticated', 'rr-recruiter@example.test',
    crypt('temporary-test-password', gen_salt('bf')), now(),
    '{"provider":"email","providers":["email"]}', '{"full_name":"RR Recruiter"}', now(), now()
  ),
  (
    '56000000-0000-0000-0000-000000000002',
    '00000000-0000-0000-0000-000000000000',
    'authenticated', 'authenticated', 'rr-reviewer@example.test',
    crypt('temporary-test-password', gen_salt('bf')), now(),
    '{"provider":"email","providers":["email"]}', '{"full_name":"RR Reviewer"}', now(), now()
  ),
  (
    '56000000-0000-0000-0000-000000000003',
    '00000000-0000-0000-0000-000000000000',
    'authenticated', 'authenticated', 'rr-applicant-one@example.test',
    crypt('temporary-test-password', gen_salt('bf')), now(),
    '{"provider":"email","providers":["email"]}', '{"full_name":"RR Applicant One"}', now(), now()
  ),
  (
    '56000000-0000-0000-0000-000000000004',
    '00000000-0000-0000-0000-000000000000',
    'authenticated', 'authenticated', 'rr-applicant-two@example.test',
    crypt('temporary-test-password', gen_salt('bf')), now(),
    '{"provider":"email","providers":["email"]}', '{"full_name":"RR Applicant Two"}', now(), now()
  ),
  (
    '56000000-0000-0000-0000-000000000005',
    '00000000-0000-0000-0000-000000000000',
    'authenticated', 'authenticated', 'rr-applicant-three@example.test',
    crypt('temporary-test-password', gen_salt('bf')), now(),
    '{"provider":"email","providers":["email"]}', '{"full_name":"RR Applicant Three"}', now(), now()
  );

insert into public.leadership_assignments (user_id, role_id)
select user_id, id
from public.roles
join (values
  ('56000000-0000-0000-0000-000000000001'::uuid),
  ('56000000-0000-0000-0000-000000000002'::uuid)
) as leaders(user_id) on true
where key = 'president';

insert into public.recruitment_cycles (id, name, opens_on, closes_on, status, created_by)
values
  (
    '22710000-0000-0000-0000-000000000001',
    'Rubric cycle', current_date, current_date + 30, 'open',
    '56000000-0000-0000-0000-000000000001'
  ),
  (
    '22710000-0000-0000-0000-000000000002',
    'Legacy rubric cycle', current_date, current_date + 30, 'draft',
    '56000000-0000-0000-0000-000000000001'
  );

insert into public.recruitment_applications (
  id, cycle_id, applicant_id, applicant_name, applicant_email, applicant_type,
  phone, skills, interests, projects, experience, reason_for_joining,
  intended_contribution, preferred_team, availability, status, assigned_reviewer_id
) values
  (
    '32710000-0000-0000-0000-000000000001',
    '22710000-0000-0000-0000-000000000001',
    '56000000-0000-0000-0000-000000000003',
    'RR Applicant One', 'rr-applicant-one@example.test', 'external',
    '+1 555 555 0100', 'TypeScript', 'Open source', 'Sample project', 'Volunteer work',
    'I want to learn and contribute to open source.',
    'I can contribute to frontend features and documentation.',
    'Web development', 'Weekday evenings', 'shortlisted',
    '56000000-0000-0000-0000-000000000001'
  ),
  (
    '32710000-0000-0000-0000-000000000002',
    '22710000-0000-0000-0000-000000000001',
    '56000000-0000-0000-0000-000000000004',
    'RR Applicant Two', 'rr-applicant-two@example.test', 'external',
    '+1 555 555 0101', 'Rust', 'Systems', 'Sample project two', 'Internship',
    'I want to build reliable systems with the club.',
    'I can contribute to tooling and infrastructure.',
    'Platform', 'Weekends', 'shortlisted',
    '56000000-0000-0000-0000-000000000002'
  ),
  (
    '32710000-0000-0000-0000-000000000003',
    '22710000-0000-0000-0000-000000000002',
    '56000000-0000-0000-0000-000000000005',
    'RR Applicant Three', 'rr-applicant-three@example.test', 'external',
    '+1 555 555 0100', 'TypeScript', 'Open source', 'Sample project', 'Volunteer work',
    'I want to learn and contribute to open source.',
    'I can contribute to frontend features and documentation.',
    'Web development', 'Weekday evenings', 'shortlisted',
    '56000000-0000-0000-0000-000000000001'
  );

-- =====================================================================
-- Default rubric and rubric configuration
-- =====================================================================

select is(
  (select count(*)::int
   from jsonb_array_elements(public.get_recruitment_rubric('22710000-0000-0000-0000-000000000001')) dimension),
  6,
  'cycles without a configured rubric fall back to the six default dimensions'
);

select pg_temp.prepare_rbac_fixture();
set local role authenticated;

select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"56000000-0000-0000-0000-000000000003","role":"authenticated","aal":"aal1"}',
  true
);

select throws_ok(
  $$select public.replace_recruitment_rubric(
      '22710000-0000-0000-0000-000000000001',
      '[{"dimension_key":"portfolio","label":"Portfolio","position":1}]'::jsonb
    )$$,
  '42501',
  'Recruitment-management permission is required',
  'applicants cannot configure the evaluation rubric'
);

select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"56000000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal2"}',
  true
);

select is(
  (select public.replace_recruitment_rubric(
    '22710000-0000-0000-0000-000000000001',
    '[
      {"dimension_key":"portfolio","label":"Portfolio","position":1},
      {"dimension_key":"culture_fit","label":"Culture fit","position":2},
      {"dimension_key":"teamwork","label":"Teamwork","position":3}
    ]'::jsonb
  )),
  3,
  'recruitment managers can replace the rubric with custom dimensions'
);

select throws_ok(
  $$select public.replace_recruitment_rubric(
      '22710000-0000-0000-0000-000000000001',
      '[{"dimension_key":"Bad Key!","label":"Bad","position":1}]'::jsonb
    )$$,
  '22023',
  'Rubric dimension keys must be lowercase identifiers',
  'malformed rubric dimension keys are rejected'
);

-- =====================================================================
-- Evaluation against the configured rubric
-- =====================================================================

select throws_ok(
  $$select public.submit_recruitment_evaluation(
      '32710000-0000-0000-0000-000000000001',
      '{"portfolio":4,"culture_fit":5}'::jsonb, null, ''
    )$$,
  '22023',
  'Score every rubric dimension before submitting the evaluation',
  'evaluations must score every configured dimension'
);

select throws_ok(
  $$select public.submit_recruitment_evaluation(
      '32710000-0000-0000-0000-000000000001',
      '{"portfolio":4,"culture_fit":5,"teamwork":4,"technical":3}'::jsonb, null, ''
    )$$,
  '22023',
  'Scores must use the configured rubric dimensions',
  'scores outside the configured rubric are rejected'
);

select throws_ok(
  $$select public.submit_recruitment_evaluation(
      '32710000-0000-0000-0000-000000000001',
      '{"portfolio":6,"culture_fit":5,"teamwork":4}'::jsonb, null, ''
    )$$,
  '22023',
  'Evaluation scores must be between 1 and 5 and notes must be no longer than 2,000 characters',
  'out-of-range scores are rejected'
);

select throws_ok(
  $$select public.submit_recruitment_evaluation(
      '32710000-0000-0000-0000-000000000001',
      '{"portfolio":4,"culture_fit":5,"teamwork":4}'::jsonb, 'maybe', ''
    )$$,
  '22023',
  'Choose a supported recommendation',
  'unsupported recommendations are rejected'
);

select lives_ok(
  $$select public.submit_recruitment_evaluation(
      '32710000-0000-0000-0000-000000000001',
      '{"portfolio":4,"culture_fit":5,"teamwork":4}'::jsonb, 'strongly_recommended',
      'Strong portfolio and collaboration.'
    )$$,
  'the assigned reviewer can evaluate against a custom rubric with a recommendation'
);

select is(
  (select (application.evaluations -> 0 -> 'scores') #>> '{portfolio}'
   from public.list_recruitment_applications('22710000-0000-0000-0000-000000000001') application
   where application.application_id = '32710000-0000-0000-0000-000000000001'),
  '4',
  'the application listing surfaces the rubric-keyed scores'
);

select is(
  (select application.evaluations -> 0 ->> 'recommendation'
   from public.list_recruitment_applications('22710000-0000-0000-0000-000000000001') application
   where application.application_id = '32710000-0000-0000-0000-000000000001'),
  'strongly_recommended',
  'the application listing surfaces the explicit recommendation'
);

select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"56000000-0000-0000-0000-000000000002","role":"authenticated","aal":"aal2"}',
  true
);

select lives_ok(
  $$select public.submit_recruitment_evaluation(
      '32710000-0000-0000-0000-000000000002',
      '{"portfolio":5,"culture_fit":5,"teamwork":5}'::jsonb, 'recommended', ''
    )$$,
  'a second reviewer can evaluate the same cycle against the custom rubric'
);

-- =====================================================================
-- Aggregate ranking
-- =====================================================================

select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"56000000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal2"}',
  true
);

select ok(
  (select (public.rank_recruitment_applications('22710000-0000-0000-0000-000000000001') -> 0) #>> '{application_id}'
      = '32710000-0000-0000-0000-000000000002'
    and (public.rank_recruitment_applications('22710000-0000-0000-0000-000000000001') -> 0) #>> '{average_score}'
      = '5.00'
    and (public.rank_recruitment_applications('22710000-0000-0000-0000-000000000001') -> 1) #>> '{average_score}'
      = '4.33'),
  'the ranking orders applicants by average score across reviewers'
);

select is(
  (select (public.rank_recruitment_applications('22710000-0000-0000-0000-000000000001') -> 1) -> 'recommendations' ->> 'strongly_recommended'),
  '1',
  'the ranking aggregates explicit recommendations per applicant'
);

-- =====================================================================
-- Legacy bridge and guards
-- =====================================================================

select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"56000000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal2"}',
  true
);

select lives_ok(
  $$select public.submit_recruitment_evaluation(
      '32710000-0000-0000-0000-000000000003',
      '{"technical":5,"problem_solving":4,"communication":4,"teamwork":5,"initiative":4,"availability":3}'::jsonb,
      null, ''
    )$$,
  'default-rubric cycles keep accepting the six built-in dimensions'
);

reset role;

select is(
  (select evaluation.technical_score::int
   from public.recruitment_evaluations evaluation
   where evaluation.application_id = '32710000-0000-0000-0000-000000000003'),
  5,
  'default-rubric scores still bridge into the legacy score columns'
);

set local role authenticated;

select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"56000000-0000-0000-0000-000000000003","role":"authenticated","aal":"aal1"}',
  true
);

select throws_ok(
  $$select public.rank_recruitment_applications('22710000-0000-0000-0000-000000000001')$$,
  '42501',
  'Recruitment-management permission is required',
  'applicants cannot read the aggregate ranking'
);

reset role;
select * from finish();
rollback;

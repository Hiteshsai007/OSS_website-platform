begin;
\ir helpers/rbac-fixtures.inc

select plan(26);

insert into auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at
) values
  (
    '55000000-0000-0000-0000-000000000001',
    '00000000-0000-0000-0000-000000000000',
    'authenticated', 'authenticated', 'ce-president@example.test',
    crypt('temporary-test-password', gen_salt('bf')), now(),
    '{"provider":"email","providers":["email"]}', '{"full_name":"CE President"}', now(), now()
  ),
  (
    '55000000-0000-0000-0000-000000000002',
    '00000000-0000-0000-0000-000000000000',
    'authenticated', 'authenticated', 'ce-participant@example.test',
    crypt('temporary-test-password', gen_salt('bf')), now(),
    '{"provider":"email","providers":["email"]}', '{"full_name":"CE Participant"}', now(), now()
  ),
  (
    '55000000-0000-0000-0000-000000000003',
    '00000000-0000-0000-0000-000000000000',
    'authenticated', 'authenticated', 'ce-stranger@example.test',
    crypt('temporary-test-password', gen_salt('bf')), now(),
    '{"provider":"email","providers":["email"]}', '{"full_name":"CE Stranger"}', now(), now()
  );

insert into public.leadership_assignments (user_id, role_id)
select '55000000-0000-0000-0000-000000000001', id from public.roles where key = 'president';

insert into public.events (id, slug, title, summary, starts_at, ends_at, status)
values
  (
    '22610000-0000-0000-0000-000000000001',
    'eligibility-completed-event', 'Eligibility Completed Event', 'An event with full conditions.',
    now() - interval '3 hours', now() - interval '1 hour', 'completed'
  ),
  (
    '22610000-0000-0000-0000-000000000002',
    'eligibility-upcoming-event', 'Eligibility Upcoming Event', 'An event that has not ended.',
    now() + interval '1 hour', now() + interval '3 hours', 'published'
  );

insert into public.event_registrations (id, event_id, user_id, status)
values
  ('32610000-0000-0000-0000-000000000001', '22610000-0000-0000-0000-000000000001', '55000000-0000-0000-0000-000000000002', 'registered'),
  ('32610000-0000-0000-0000-000000000002', '22610000-0000-0000-0000-000000000002', '55000000-0000-0000-0000-000000000002', 'registered');

insert into public.certificate_templates (
  id, event_id, signatory_name, signatory_title,
  eligibility_conditions, eligibility_parameters
) values
  (
    '62610000-0000-0000-0000-000000000001',
    '22610000-0000-0000-0000-000000000001',
    'Test Signatory', 'Test Signatory Title',
    array['attendance', 'registration_approval', 'feedback_submission', 'participation_duration', 'assessment_completion']::text[],
    '{"min_attended_minutes": 45}'::jsonb
  ),
  (
    '62610000-0000-0000-0000-000000000002',
    '22610000-0000-0000-0000-000000000002',
    'Test Signatory', 'Test Signatory Title',
    array['attendance']::text[],
    '{}'::jsonb
  );

-- =====================================================================
-- Privilege guards
-- =====================================================================

select ok(
  has_function_privilege('authenticated', 'public.certificate_eligibility_report(uuid, uuid)', 'EXECUTE')
    and has_function_privilege('service_role', 'public.certificate_eligibility_report(uuid, uuid)', 'EXECUTE')
    and not has_function_privilege('anon', 'public.certificate_eligibility_report(uuid, uuid)', 'EXECUTE'),
  'the eligibility report is reachable for participants and organizers only'
);

select ok(
  not has_function_privilege('authenticated', 'public.internal_certificate_eligibility(uuid, uuid)', 'EXECUTE')
    and not has_function_privilege('anon', 'public.internal_certificate_eligibility(uuid, uuid)', 'EXECUTE'),
  'the shared eligibility evaluator stays internal'
);

select pg_temp.prepare_rbac_fixture();
set local role authenticated;

-- =====================================================================
-- Every unmet condition at once
-- =====================================================================

select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"55000000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal2"}',
  true
);

select is(
  (select count(*)::int
   from jsonb_array_elements(
     public.certificate_eligibility_report(
       '22610000-0000-0000-0000-000000000001',
       '32610000-0000-0000-0000-000000000001'
     )
   ) entry
   where (entry ->> 'satisfied') = 'false'
     and entry ->> 'condition_code' in (
       'attendance', 'registration_approval', 'feedback_submission',
       'participation_duration', 'assessment_completion'
     )),
  5,
  'the pre-check lists every unmet condition at once, not just the first'
);

select is(
  (select entry ->> 'message'
   from jsonb_array_elements(
     public.certificate_eligibility_report(
       '22610000-0000-0000-0000-000000000001',
       '32610000-0000-0000-0000-000000000001'
     )
   ) entry
   where entry ->> 'condition_code' = 'participation_duration'),
  'Participant participation duration has not been recorded for this certificate',
  'an unrecorded participation window explains itself'
);

select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"55000000-0000-0000-0000-000000000002","role":"authenticated","aal":"aal1"}',
  true
);

select is(
  (select count(*)::int
   from jsonb_array_elements(
     public.certificate_eligibility_report(
       '22610000-0000-0000-0000-000000000001',
       '32610000-0000-0000-0000-000000000001'
     )
   ) entry
   where (entry ->> 'satisfied') = 'false'),
  5,
  'participants can run their own pre-check'
);

select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"55000000-0000-0000-0000-000000000003","role":"authenticated","aal":"aal1"}',
  true
);

select throws_ok(
  $$select public.certificate_eligibility_report(
      '22610000-0000-0000-0000-000000000001',
      '32610000-0000-0000-0000-000000000001'
    )$$,
  '42501',
  'Certificate eligibility is available to the participant and event organizers',
  'strangers cannot read another participant eligibility report'
);

-- =====================================================================
-- Issuance raises the first unmet condition with unchanged wording
-- =====================================================================

select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"55000000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal2"}',
  true
);

select throws_ok(
  $$select public.issue_event_certificate(
      '22610000-0000-0000-0000-000000000001',
      '32610000-0000-0000-0000-000000000001'
    )$$,
  '22023',
  'Participant must be marked attended to receive this certificate',
  'issuance first names the unmet attendance condition'
);

reset role;
update public.event_registrations
set status = 'attended'
where id = '32610000-0000-0000-0000-000000000001';
set local role authenticated;

select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"55000000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal2"}',
  true
);

select is(
  (select entry ->> 'satisfied'
   from jsonb_array_elements(
     public.certificate_eligibility_report(
       '22610000-0000-0000-0000-000000000001',
       '32610000-0000-0000-0000-000000000001'
     )
   ) entry
   where entry ->> 'condition_code' = 'attendance'),
  'true',
  'a recorded attendance satisfies the attendance condition'
);

select throws_ok(
  $$select public.issue_event_certificate(
      '22610000-0000-0000-0000-000000000001',
      '32610000-0000-0000-0000-000000000001'
    )$$,
  '22023',
  'Participant registration has not been approved by an organizer',
  'issuance next names the unmet approval condition'
);

reset role;
update public.event_registrations
set reviewed_by = '55000000-0000-0000-0000-000000000001', reviewed_at = now()
where id = '32610000-0000-0000-0000-000000000001';
set local role authenticated;

select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"55000000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal2"}',
  true
);

select throws_ok(
  $$select public.issue_event_certificate(
      '22610000-0000-0000-0000-000000000001',
      '32610000-0000-0000-0000-000000000001'
    )$$,
  '22023',
  'Participant has not submitted the event feedback required for this certificate',
  'issuance names the unmet feedback-submission condition'
);

reset role;
insert into public.event_feedback_submissions (event_id, respondent_id, overall_rating, answers, written_feedback)
values ('22610000-0000-0000-0000-000000000001', '55000000-0000-0000-0000-000000000002', 5, '{}'::jsonb, 'Great session');
set local role authenticated;

select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"55000000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal2"}',
  true
);

select throws_ok(
  $$select public.issue_event_certificate(
      '22610000-0000-0000-0000-000000000001',
      '32610000-0000-0000-0000-000000000001'
    )$$,
  '22023',
  'Participant participation duration has not been recorded for this certificate',
  'issuance names the unrecorded participation duration'
);

select public.record_event_participation(
  '22610000-0000-0000-0000-000000000001',
  '32610000-0000-0000-0000-000000000001',
  now() - interval '3 hours',
  now() - interval '2 hours 30 minutes',
  null
);

select throws_ok(
  $$select public.issue_event_certificate(
      '22610000-0000-0000-0000-000000000001',
      '32610000-0000-0000-0000-000000000001'
    )$$,
  '22023',
  'Participant participation duration of 30 minutes is below the required 45 minutes',
  'a short participation window explains the shortfall'
);

select is(
  (select entry ->> 'message'
   from jsonb_array_elements(
     public.certificate_eligibility_report(
       '22610000-0000-0000-0000-000000000001',
       '32610000-0000-0000-0000-000000000001'
     )
   ) entry
   where entry ->> 'condition_code' = 'participation_duration'),
  'Participant participation duration of 30 minutes is below the required 45 minutes',
  'the pre-check reports the same shortfall with the numbers'
);

select public.record_event_participation(
  '22610000-0000-0000-0000-000000000001',
  '32610000-0000-0000-0000-000000000001',
  now() - interval '3 hours',
  now() - interval '2 hours 30 minutes',
  true
);

select is(
  (select entry ->> 'satisfied'
   from jsonb_array_elements(
     public.certificate_eligibility_report(
       '22610000-0000-0000-0000-000000000001',
       '32610000-0000-0000-0000-000000000001'
     )
   ) entry
   where entry ->> 'condition_code' = 'assessment_completion'),
  'true',
  'organizer-verified required work satisfies the assessment condition'
);

select throws_ok(
  $$select public.issue_event_certificate(
      '22610000-0000-0000-0000-000000000001',
      '32610000-0000-0000-0000-000000000001'
    )$$,
  '22023',
  'Participant participation duration of 30 minutes is below the required 45 minutes',
  'issuance stays blocked while the duration shortfall remains'
);

select public.record_event_participation(
  '22610000-0000-0000-0000-000000000001',
  '32610000-0000-0000-0000-000000000001',
  now() - interval '3 hours',
  now() - interval '2 hours 10 minutes',
  true
);

select lives_ok(
  $$select public.issue_event_certificate(
      '22610000-0000-0000-0000-000000000001',
      '32610000-0000-0000-0000-000000000001'
    )$$,
  'issuance succeeds once every configured condition is met'
);

select is(
  (select count(*)::int
   from public.certificates certificates
   where certificates.registration_id = '32610000-0000-0000-0000-000000000001'
     and certificates.status = 'issued'
     and certificates.template_snapshot -> 'eligibility_parameters' ->> 'min_attended_minutes' = '45'),
  1,
  'the issued certificate snapshot records the configured duration threshold'
);

select is(
  (select entry ->> 'message'
   from jsonb_array_elements(
     public.certificate_eligibility_report(
       '22610000-0000-0000-0000-000000000001',
       '32610000-0000-0000-0000-000000000001'
     )
   ) entry
   where entry ->> 'condition_code' = 'duplicate_certificate'),
  'An active certificate already exists for this participant',
  'the pre-check explains why a second certificate cannot be issued'
);

-- =====================================================================
-- Guards and condition scoping
-- =====================================================================

select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"55000000-0000-0000-0000-000000000002","role":"authenticated","aal":"aal1"}',
  true
);

select throws_ok(
  $$select public.record_event_participation(
      '22610000-0000-0000-0000-000000000001',
      '32610000-0000-0000-0000-000000000001',
      null, null, null
    )$$,
  '42501',
  'Event-management permission is required',
  'participants cannot record their own participation'
);

select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"55000000-0000-0000-0000-000000000002","role":"authenticated","aal":"aal1"}',
  true
);

select is(
  (select entry ->> 'message'
   from jsonb_array_elements(
     public.certificate_eligibility_report(
       '22610000-0000-0000-0000-000000000002',
       '32610000-0000-0000-0000-000000000002'
     )
   ) entry
   where entry ->> 'condition_code' = 'event_completed'),
  'Certificates can only be issued after a non-cancelled event ends',
  'the pre-check explains that the event has not ended yet'
);

select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"55000000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal2"}',
  true
);

select throws_ok(
  $$select public.issue_event_certificate(
      '22610000-0000-0000-0000-000000000002',
      '32610000-0000-0000-0000-000000000002'
    )$$,
  '22023',
  'Certificates can only be issued after a non-cancelled event ends',
  'issuance keeps the not-ended message first'
);

select is(
  (select count(*)::int
   from jsonb_array_elements(
     public.certificate_eligibility_report(
       '22610000-0000-0000-0000-000000000002',
       '32610000-0000-0000-0000-000000000002'
     )
   ) entry
   where entry ->> 'condition_code' in (
     'attendance', 'registration_approval', 'feedback_submission',
     'participation_duration', 'assessment_completion'
   )),
  1,
  'only configured conditions appear in the pre-check'
);

-- =====================================================================
-- Batch report and participation guards
-- =====================================================================

select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"55000000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal2"}',
  true
);

select ok(
  (select public.certificate_eligibility_reports('22610000-0000-0000-0000-000000000001')
     ? '32610000-0000-0000-0000-000000000001'),
  'the batch report covers every registration of the event'
);

select throws_ok(
  $$select public.record_event_participation(
      '22610000-0000-0000-0000-000000000001',
      '32610000-0000-0000-0000-000000000001',
      null,
      now() - interval '2 hours',
      null
    )$$,
  '22023',
  'Check-in is required when a check-out time is supplied',
  'a check-out without a check-in is rejected with a clear message'
);

select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"55000000-0000-0000-0000-000000000002","role":"authenticated","aal":"aal1"}',
  true
);

select throws_ok(
  $$select public.certificate_eligibility_reports('22610000-0000-0000-0000-000000000001')$$,
  '42501',
  'Event-management permission is required',
  'participants cannot load batch reports for other registrations'
);

reset role;

select throws_ok(
  $$update public.certificate_templates
    set eligibility_parameters = '{"min_attended_minutes": 45.5}'::jsonb
    where id = '62610000-0000-0000-0000-000000000002'$$,
  '23514',
  null,
  'fractional minimum durations are rejected at the database level'
);

select * from finish();
rollback;

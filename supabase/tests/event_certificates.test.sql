begin;
\ir helpers/rbac-fixtures.inc

select plan(28);

insert into auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at
) values
  (
    '89410000-0000-0000-0000-000000000001',
    '00000000-0000-0000-0000-000000000000',
    'authenticated', 'authenticated', 'certificate-manager@example.test',
    crypt('temporary-test-password', gen_salt('bf')), now(),
    '{"provider":"email","providers":["email"]}', '{"full_name":"Certificate Manager"}', now(), now()
  ),
  (
    '89410000-0000-0000-0000-000000000002',
    '00000000-0000-0000-0000-000000000000',
    'authenticated', 'authenticated', 'certificate-attendee@example.test',
    crypt('temporary-test-password', gen_salt('bf')), now(),
    '{"provider":"email","providers":["email"]}', '{"full_name":"Certificate Attendee"}', now(), now()
  ),
  (
    '89410000-0000-0000-0000-000000000003',
    '00000000-0000-0000-0000-000000000000',
    'authenticated', 'authenticated', 'certificate-stranger@example.test',
    crypt('temporary-test-password', gen_salt('bf')), now(),
    '{"provider":"email","providers":["email"]}', '{"full_name":"Certificate Stranger"}', now(), now()
  ),
  (
    '89410000-0000-0000-0000-000000000004',
    '00000000-0000-0000-0000-000000000000',
    'authenticated', 'authenticated', 'certificate-nonattendee@example.test',
    crypt('temporary-test-password', gen_salt('bf')), now(),
    '{"provider":"email","providers":["email"]}', '{"full_name":"Certificate Nonattendee"}', now(), now()
  );

insert into public.leadership_assignments (user_id, role_id)
select '89410000-0000-0000-0000-000000000001', id
from public.roles
where key = 'president';

insert into public.events (
  id, slug, title, summary, starts_at, ends_at, status
) values (
  '22410000-0000-0000-0000-000000000001',
  'certificate-event', 'Certificate Event', 'An event with issued certificates.',
  now() - interval '3 hours', now() - interval '1 hour', 'completed'
);

insert into public.event_registrations (
  id, event_id, user_id, status, reviewed_by, reviewed_at
) values
  (
    '32410000-0000-0000-0000-000000000001',
    '22410000-0000-0000-0000-000000000001',
    '89410000-0000-0000-0000-000000000002',
    'attended',
    '89410000-0000-0000-0000-000000000001',
    now() - interval '2 hours'
  ),
  (
    '32410000-0000-0000-0000-000000000002',
    '22410000-0000-0000-0000-000000000001',
    '89410000-0000-0000-0000-000000000003',
    'attended',
    null,
    null
  ),
  (
    '32410000-0000-0000-0000-000000000003',
    '22410000-0000-0000-0000-000000000001',
    '89410000-0000-0000-0000-000000000004',
    'registered',
    null,
    null
  );

insert into public.certificate_templates (
  event_id, title, issuer_name, signatory_name, signatory_title, eligibility_conditions
) values (
  '22410000-0000-0000-0000-000000000001',
  'Certificate of Participation', 'Open Source Software Club',
  'Club President', 'President', array['attendance', 'registration_approval']::text[]
);

insert into public.events (
  id, slug, title, summary, starts_at, ends_at, status
) values (
  '22410000-0000-0000-0000-000000000002',
  'unsigned-certificate-event', 'Unsigned Certificate Event', 'Legacy template missing signatory details.',
  now() - interval '3 hours', now() - interval '1 hour', 'completed'
);

insert into public.event_registrations (
  id, event_id, user_id, status, reviewed_by, reviewed_at
) values (
  '32410000-0000-0000-0000-000000000004',
  '22410000-0000-0000-0000-000000000002',
  '89410000-0000-0000-0000-000000000002',
  'attended',
  '89410000-0000-0000-0000-000000000001',
  now() - interval '2 hours'
);

insert into public.certificate_templates (
  event_id, title, issuer_name, signatory_name, signatory_title, eligibility_conditions
) values (
  '22410000-0000-0000-0000-000000000002',
  'Certificate of Participation', 'Open Source Software Club',
  E' \t\n ', 'President, Open Source Software Club', array['attendance']::text[]
);

insert into public.certificates (
  id, certificate_number, event_id, registration_id, user_id,
  participant_name, event_title, event_starts_at, template_snapshot, issued_by
) values (
  '42410000-0000-0000-0000-000000000099',
  'OSS-2025-00000000000000000000000000000099',
  '22410000-0000-0000-0000-000000000002',
  '32410000-0000-0000-0000-000000000003',
  '89410000-0000-0000-0000-000000000004',
  'Legacy Attendee',
  'Unsigned Certificate Event',
  now() - interval '3 hours',
  '{"title":"Certificate of Participation","issuer_name":"Open Source Software Club","signatory_name":"","signatory_title":"","accent_color":"#2da44e","eligibility_conditions":["attendance"]}'::jsonb,
  '89410000-0000-0000-0000-000000000001'
);

select ok(
  has_function_privilege('authenticated', 'public.issue_event_certificate(uuid, uuid)', 'EXECUTE'),
  'authenticated clients can request permission-checked certificate issuance'
);

select ok(
  not has_function_privilege('anon', 'public.issue_event_certificate(uuid, uuid)', 'EXECUTE'),
  'anonymous clients cannot issue certificates'
);

select ok(
  not has_table_privilege('anon', 'public.certificates', 'SELECT'),
  'anonymous clients cannot read certificate records directly'
);

select ok(
  not has_table_privilege('anon', 'public.certificate_templates', 'SELECT')
  and not has_table_privilege('anon', 'public.certificate_history', 'SELECT'),
  'anonymous clients cannot read certificate templates or history directly'
);

select ok(
  not has_table_privilege('authenticated', 'public.certificates', 'INSERT')
  and not has_table_privilege('authenticated', 'public.certificates', 'UPDATE'),
  'authenticated clients cannot bypass the issuance and revocation functions'
);

select ok(
  has_function_privilege('anon', 'public.verify_event_certificate(uuid)', 'EXECUTE'),
  'public visitors can verify an opaque certificate identifier'
);

select pg_temp.prepare_rbac_fixture();
set local role authenticated;
select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"89410000-0000-0000-0000-000000000003","role":"authenticated","aal":"aal1"}',
  true
);

select throws_ok(
  $$select public.issue_event_certificate(
      '22410000-0000-0000-0000-000000000001',
      '32410000-0000-0000-0000-000000000001'
    )$$,
  '42501',
  'Event-management permission is required',
  'attendees cannot issue certificates'
);

select is(
  (select count(*) from public.certificate_templates
   where event_id = '22410000-0000-0000-0000-000000000001'),
  0::bigint,
  'unprivileged attendees cannot read certificate templates'
);

select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"89410000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal2"}',
  true
);

select is(
  (select count(*) from public.certificate_templates
   where event_id = '22410000-0000-0000-0000-000000000001'),
  1::bigint,
  'event managers can read certificate templates'
);

select ok(
  public.issue_event_certificate(
    '22410000-0000-0000-0000-000000000001',
    '32410000-0000-0000-0000-000000000001'
  ) is not null,
  'event managers can issue a certificate to an eligible attendee'
);

select is(
  (select count(*) from public.certificate_history
   where event_id = '22410000-0000-0000-0000-000000000001'
     and action = 'issued'),
  1::bigint,
  'issuance is recorded in certificate history'
);

select throws_ok(
  $$select public.issue_event_certificate(
      '22410000-0000-0000-0000-000000000001',
      '32410000-0000-0000-0000-000000000001'
    )$$,
  '23505',
  'An active certificate already exists for this participant',
  'duplicate active certificates are prevented'
);

select throws_ok(
  $$select public.issue_event_certificate(
      '22410000-0000-0000-0000-000000000002',
      '32410000-0000-0000-0000-000000000004'
    )$$,
  '22023',
  'Configure official signatory name and title on the certificate template before issuing certificates',
  'direct RPC callers cannot issue certificates when template signatory_name contains only whitespace'
);

update public.certificate_templates
set signatory_name = 'B V HITESH SAI',
    signatory_title = E'\t\r\n'
where event_id = '22410000-0000-0000-0000-000000000002';

select throws_ok(
  $$select public.issue_event_certificate(
      '22410000-0000-0000-0000-000000000002',
      '32410000-0000-0000-0000-000000000004'
    )$$,
  '22023',
  'Configure official signatory name and title on the certificate template before issuing certificates',
  'direct RPC callers cannot issue certificates when template signatory_title contains only whitespace'
);

reset role;

select is(
  (select status from public.verify_event_certificate('42410000-0000-0000-0000-000000000099')),
  'issued',
  'legacy certificate snapshots without signatory details remain verifiable'
);

set local role authenticated;
select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"89410000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal2"}',
  true
);

select throws_ok(
  $$select public.issue_event_certificate(
      '22410000-0000-0000-0000-000000000001',
      '32410000-0000-0000-0000-000000000002'
    )$$,
  '22023',
  'Participant registration has not been approved by an organizer',
  'attended participants without required organizer approval cannot receive certificates'
);

select throws_ok(
  $$select public.issue_event_certificate(
      '22410000-0000-0000-0000-000000000001',
      '32410000-0000-0000-0000-000000000003'
    )$$,
  '22023',
  'Participant must be marked attended to receive this certificate',
  'participants without required attendance cannot receive certificates'
);

select is(
  (select count(*) from public.certificates
   where registration_id = '32410000-0000-0000-0000-000000000001'
     and status = 'issued'),
  1::bigint,
  'an eligible attendee has one active certificate'
);

reset role;

select is(
  (select status from public.verify_event_certificate(
    (select id from public.certificates where registration_id = '32410000-0000-0000-0000-000000000001')
  )),
  'issued',
  'public verification reports a valid issued certificate'
);

set local role authenticated;
select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"89410000-0000-0000-0000-000000000002","role":"authenticated","aal":"aal1"}',
  true
);

select is(
  (select count(*) from public.certificates
   where registration_id = '32410000-0000-0000-0000-000000000001'),
  1::bigint,
  'certificate owners can read their own certificate'
);

select is(
  (select count(*) from public.certificate_history
   where certificate_id = (
     select id from public.certificates
     where registration_id = '32410000-0000-0000-0000-000000000001'
   )),
  1::bigint,
  'certificate owners can read their issuance history'
);

select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"89410000-0000-0000-0000-000000000003","role":"authenticated","aal":"aal1"}',
  true
);

select is(
  (select count(*) from public.certificates
   where registration_id = '32410000-0000-0000-0000-000000000001'),
  0::bigint,
  'other attendees cannot read another person certificate'
);

select is(
  (select count(*) from public.certificate_history
   where event_id = '22410000-0000-0000-0000-000000000001'),
  0::bigint,
  'other attendees cannot read another person certificate history'
);

select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"89410000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal2"}',
  true
);

select lives_ok(
  $$select public.revoke_event_certificate(
      (select id from public.certificates where registration_id = '32410000-0000-0000-0000-000000000001'),
      'Attendance was recorded incorrectly'
    )$$,
  'event managers can revoke an issued certificate with a reason'
);

select is(
  (select status from public.certificates
   where registration_id = '32410000-0000-0000-0000-000000000001'),
  'revoked',
  'revocation updates the certificate status'
);

select is(
  (select count(*) from public.certificate_history
   where event_id = '22410000-0000-0000-0000-000000000001'
     and action = 'revoked'
     and reason = 'Attendance was recorded incorrectly'),
  1::bigint,
  'revocation reason and history are retained'
);

select is(
  (select count(*) from public.certificate_history
   where event_id = '22410000-0000-0000-0000-000000000001'),
  2::bigint,
  'event managers can review the full certificate history'
);

reset role;

select is(
  (select status from public.verify_event_certificate(
    (select id from public.certificates where registration_id = '32410000-0000-0000-0000-000000000001')
  )),
  'revoked',
  'public verification reports a revoked certificate'
);

select * from finish();
rollback;

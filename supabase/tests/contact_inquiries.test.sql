begin;
\ir helpers/rbac-fixtures.inc

select plan(18);

insert into auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at
) values (
  '13000000-0000-0000-0000-000000000001',
  '00000000-0000-0000-0000-000000000000',
  'authenticated', 'authenticated', 'contact-manager@example.test',
  crypt('temporary-test-password', gen_salt('bf')), now(),
  '{"provider":"email","providers":["email"]}', '{"full_name":"Contact Manager"}', now(), now()
);

insert into public.leadership_assignments (user_id, role_id)
select '13000000-0000-0000-0000-000000000001', id
from public.roles
where key = 'president';

select ok(
  not has_table_privilege('anon', 'public.contact_inquiries', 'SELECT'),
  'anonymous visitors cannot read contact inquiries directly'
);
select ok(
  not has_table_privilege('anon', 'public.contact_inquiries', 'INSERT'),
  'anonymous visitors cannot write contact inquiries directly'
);

set local role anon;
select throws_ok(
  $$select public.submit_contact_inquiry(
    'Website visitor',
    'visitor@example.test',
    'First contact',
    'This call carries no server verification grant.'
  )$$,
  '22023',
  'Complete the security verification and try again',
  'the write boundary rejects submissions that skip the verified server path'
);
select ok(
  not has_function_privilege('anon', 'public.issue_form_submission_grant(text,uuid)', 'EXECUTE'),
  'anonymous callers cannot issue form submission grants'
);
select ok(
  not has_function_privilege('authenticated', 'public.issue_form_submission_grant(text,uuid)', 'EXECUTE'),
  'authenticated callers cannot issue form submission grants'
);
select ok(
  has_function_privilege('service_role', 'public.issue_form_submission_grant(text,uuid)', 'EXECUTE'),
  'only the trusted server path can issue form submission grants'
);
select ok(
  not has_table_privilege('anon', 'public.form_submission_grants', 'INSERT'),
  'form submission grants cannot be minted by direct table writes'
);
select pg_temp.test_issue_form_grant('contact', null);
select lives_ok(
  $$select public.submit_contact_inquiry(
    'Website visitor',
    'visitor@example.test',
    'Website question',
    'I would like to learn more about the club.'
  )$$,
  'the public submission function accepts a valid inquiry'
);
select throws_ok(
  $$select public.submit_contact_inquiry(
    'Website visitor',
    'visitor@example.test',
    'Reused proof',
    'This submission tries to reuse a consumed verification grant.'
  )$$,
  '22023',
  'Complete the security verification and try again',
  'each verified submission consumes exactly one grant'
);
select pg_temp.test_issue_form_grant('contact', null);
select throws_ok(
  $$select public.submit_contact_inquiry(
    'Website visitor',
    'visitor@example.test',
    'Injected subject' || chr(10) || 'with a second line',
    'This message should be rejected.'
  )$$,
  '22023',
  'Enter a single-line subject using 3 to 150 characters',
  'the contact form rejects line breaks in email subjects'
);
select pg_temp.test_issue_form_grant('contact', null);
select lives_ok(
  $$select public.submit_contact_inquiry(
    'Website visitor',
    'visitor@example.test',
    'A second question',
    'I have another question for the club.'
  )$$,
  'the public form allows a second inquiry within the rate window'
);
select pg_temp.test_issue_form_grant('contact', null);
select lives_ok(
  $$select public.submit_contact_inquiry(
    'Website visitor',
    'visitor@example.test',
    'A third question',
    'This is the final inquiry allowed in this hour.'
  )$$,
  'the public form allows up to three inquiries in one hour'
);
select pg_temp.test_issue_form_grant('contact', null);
select throws_ok(
  $$select public.submit_contact_inquiry(
    'Website visitor',
    'visitor@example.test',
    'Too many questions',
    'This inquiry should be rate limited.'
  )$$,
  '22023',
  'Too many inquiries have been sent recently',
  'the public form rate limits repeated submissions by email'
);
select ok(
  not has_function_privilege('anon', 'public.list_contact_inquiries()', 'EXECUTE'),
  'anonymous visitors cannot list private inquiries'
);

reset role;
select pg_temp.prepare_rbac_fixture();
set local role authenticated;
select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"13000000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal2"}',
  true
);
select ok(
  public.has_permission('contact.manage'),
  'authorized officers have contact management permission'
);
select is(
  (select count(*) from public.list_contact_inquiries()),
  3::bigint,
  'contact managers can list private inquiry records'
);
select lives_ok(
  $$select public.update_contact_inquiry_status(
    (select inquiry_id from public.list_contact_inquiries() limit 1),
    'closed'
  )$$,
  'contact managers can close an inquiry'
);
select is(
  (select status from public.list_contact_inquiries() limit 1),
  'closed',
  'inquiry status changes are visible to authorized managers'
);

select * from finish();
rollback;

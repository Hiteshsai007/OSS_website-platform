begin;
\ir helpers/rbac-fixtures.inc

select plan(18);

insert into auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at
) values
  (
    '76000000-0000-0000-0000-000000000001',
    '00000000-0000-0000-0000-000000000000',
    'authenticated', 'authenticated', 'mp-manager@example.test',
    crypt('temporary-test-password', gen_salt('bf')), now(),
    '{"provider":"email","providers":["email"]}', '{"full_name":"MP Manager"}', now(), now()
  ),
  (
    '76000000-0000-0000-0000-000000000002',
    '00000000-0000-0000-0000-000000000000',
    'authenticated', 'authenticated', 'mp-member@example.test',
    crypt('temporary-test-password', gen_salt('bf')), now(),
    '{"provider":"email","providers":["email"]}', '{"full_name":"MP Member"}', now(), now()
  ),
  (
    '76000000-0000-0000-0000-000000000003',
    '00000000-0000-0000-0000-000000000000',
    'authenticated', 'authenticated', 'mp-applicant@example.test',
    crypt('temporary-test-password', gen_salt('bf')), now(),
    '{"provider":"email","providers":["email"]}', '{"full_name":"MP Applicant"}', now(), now()
  ),
  (
    '76000000-0000-0000-0000-000000000004',
    '00000000-0000-0000-0000-000000000000',
    'authenticated', 'authenticated', 'mp-outsider@example.test',
    crypt('temporary-test-password', gen_salt('bf')), now(),
    '{"provider":"email","providers":["email"]}', '{"full_name":"MP Outsider"}', now(), now()
  );

insert into public.leadership_assignments (user_id, role_id)
select user_id, id
from public.roles
join (values
  ('76000000-0000-0000-0000-000000000001'::uuid)
) as leaders(user_id) on true
where key = 'president';

insert into public.memberships (id, user_id, status, started_at, expires_at)
values (
  '36000000-0000-0000-0000-000000000001',
  '76000000-0000-0000-0000-000000000002',
  'expired', '2026-07-01T00:00:00+00', '2027-07-01T00:00:00+00'
);

insert into public.membership_renewal_requests (id, membership_id, user_id, status)
values (
  '36000000-0000-0000-0000-000000000002',
  '36000000-0000-0000-0000-000000000001',
  '76000000-0000-0000-0000-000000000002',
  'pending'
);

insert into public.recruitment_cycles (id, name, opens_on, closes_on, status, created_by)
values (
  '25600000-0000-0000-0000-000000000001',
  'Period policy cycle', current_date - 1, current_date + 30, 'open',
  '76000000-0000-0000-0000-000000000001'
);

insert into public.recruitment_applications (
  id, cycle_id, applicant_id, applicant_name, applicant_email, applicant_type,
  phone, skills, interests, projects, experience, reason_for_joining,
  intended_contribution, preferred_team, availability, status
) values (
  '36000000-0000-0000-0000-000000000003',
  '25600000-0000-0000-0000-000000000001',
  '76000000-0000-0000-0000-000000000003',
  'MP Applicant', 'mp-applicant@example.test', 'external',
  '+1 555 555 0300', 'TypeScript', 'Open source', 'Sample project', 'Volunteer work',
  'I want to learn and contribute to open source.',
  'I can contribute to frontend features and documentation.',
  'Web development', 'Weekday evenings', 'shortlisted'
);

-- =====================================================================
-- Policy defaults and rolling computation
-- =====================================================================

select is(
  (select count(*)::int from public.membership_lifecycle_settings settings where settings.singleton),
  0,
  'the policy row is created on the first settings save'
);

select is(
  public.compute_membership_expiration(),
  public.compute_membership_expiration(current_date),
  'the policy computation defaults to a start date of today'
);

select is(
  public.compute_membership_expiration('2027-01-31'::date),
  '2028-01-30'::date,
  'rolling terms expire one day before the same date next term'
);

select pg_temp.prepare_rbac_fixture();
set local role authenticated;

select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"76000000-0000-0000-0000-000000000004","role":"authenticated","aal":"aal2"}',
  true
);

select throws_ok(
  $$select public.update_membership_lifecycle_settings(3, array[7], 'rolling', 12, null, null)$$,
  '42501',
  'Platform settings permission is required',
  'non-managers cannot change the membership period policy'
);

select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"76000000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal2"}',
  true
);

select is(
  public.update_membership_lifecycle_settings(3, array[7], 'academic_period', 6, 7, 31),
  true,
  'settings managers can configure an academic-period renewal policy'
);

reset role;

select is(
  (select settings.renewal_model || '|' || settings.default_term_months
        || '|' || settings.academic_period_expires_month
        || '|' || settings.academic_period_expires_day
   from public.membership_lifecycle_settings settings where singleton),
  'academic_period|6|7|31',
  'the configured period policy is stored on the settings singleton'
);

-- =====================================================================
-- Academic-period computation
-- =====================================================================

select is(
  public.compute_membership_expiration('2027-01-15'::date),
  '2027-07-31'::date,
  'academic periods end on the configured expiry date'
);

select is(
  public.compute_membership_expiration('2027-08-01'::date),
  '2028-07-31'::date,
  'starts after the anchor date roll to the next academic period'
);

select is(
  public.compute_membership_expiration('2027-07-31'::date),
  '2028-07-31'::date,
  'starting exactly on the anchor date rolls to the next period'
);

-- =====================================================================
-- Policy validation
-- =====================================================================

set local role authenticated;

select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"76000000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal2"}',
  true
);

select throws_ok(
  $$select public.update_membership_lifecycle_settings(3, array[7], 'academic_period', 6, null, null)$$,
  '22023',
  'Set the academic period expiry month and day',
  'academic-period policies need an expiry date'
);

select throws_ok(
  $$select public.update_membership_lifecycle_settings(3, array[7], 'rolling', 0, null, null)$$,
  '22023',
  'Choose a default membership term between 1 and 60 months',
  'out-of-range default terms are rejected'
);

select throws_ok(
  $$select public.update_membership_lifecycle_settings(3, array[7], 'rolling', 12, 7, 31)$$,
  '22023',
  'Clear the academic period expiry date when using rolling renewal',
  'rolling policies cannot keep academic expiry dates'
);

-- =====================================================================
-- Expiry dates fall back to the policy
-- =====================================================================

select lives_ok(
  $$select public.approve_recruitment_membership(
    '36000000-0000-0000-0000-000000000003'::uuid, null::date, 'Welcome.'
  )$$,
  'recruitment approvals can omit the expiration date'
);

reset role;

select is(
  (select (membership.expires_at at time zone 'UTC')::date - 1
   from public.memberships membership
   where membership.user_id = '76000000-0000-0000-0000-000000000003'),
  public.compute_membership_expiration(current_date),
  'recruitment activations default to the configured period policy'
);

set local role authenticated;

select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"76000000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal2"}',
  true
);

select lives_ok(
  $$select public.review_membership_renewal(
    '36000000-0000-0000-0000-000000000002'::uuid, 'approve', null, 'Renewed under policy.'
  )$$,
  'renewal approvals can omit the new expiration date'
);

reset role;

select is(
  (select (membership.expires_at at time zone 'UTC')::date - 1
   from public.memberships membership
   where membership.id = '36000000-0000-0000-0000-000000000001'),
  public.compute_membership_expiration(greatest(current_date, '2027-06-30'::date)),
  'renewal approvals default to the configured period policy'
);

set local role authenticated;

select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"76000000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal2"}',
  true
);

select is(
  public.update_membership_lifecycle_settings(3, array[7], 'academic_period', 12, 2, 31),
  true,
  'month-end anchors are configurable'
);

select is(
  public.compute_membership_expiration('2027-01-01'::date),
  '2027-02-28'::date,
  'day-of-month anchors clamp to the month end'
);

select * from finish();
rollback;

begin;
\ir helpers/rbac-fixtures.inc

select plan(22);

insert into auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at
) values
  (
    '11000000-0000-0000-0000-000000000001',
    '00000000-0000-0000-0000-000000000000',
    'authenticated', 'authenticated', 'president@example.test',
    crypt('temporary-test-password', gen_salt('bf')), now(),
    '{"provider":"email","providers":["email"]}', '{"full_name":"Test President"}', now(), now()
  ),
  (
    '11000000-0000-0000-0000-000000000002',
    '00000000-0000-0000-0000-000000000000',
    'authenticated', 'authenticated', 'invited@example.test',
    crypt('temporary-test-password', gen_salt('bf')), now(),
    '{"provider":"email","providers":["email"]}', '{"full_name":"Invited Member"}', now(), now()
  ),
  (
    '11000000-0000-0000-0000-000000000003',
    '00000000-0000-0000-0000-000000000000',
    'authenticated', 'authenticated', 'other@example.test',
    crypt('temporary-test-password', gen_salt('bf')), now(),
    '{"provider":"email","providers":["email"]}', '{"full_name":"Other User"}', now(), now()
  ),
  (
    '11000000-0000-0000-0000-000000000004',
    '00000000-0000-0000-0000-000000000000',
    'authenticated', 'authenticated', 'viewer@example.test',
    crypt('temporary-test-password', gen_salt('bf')), now(),
    '{"provider":"email","providers":["email"]}', '{"full_name":"Test Viewer"}', now(), now()
  );

insert into public.leadership_assignments (user_id, role_id)
select '11000000-0000-0000-0000-000000000001', id
from public.roles
where key = 'president';

select ok(
  not has_table_privilege('authenticated', 'public.membership_invitations', 'SELECT'),
  'authenticated users cannot read invitation token hashes directly'
);

select pg_temp.prepare_rbac_fixture();
set local role authenticated;
select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"11000000-0000-0000-0000-000000000004","role":"authenticated","aal":"aal2"}',
  true
);

select throws_ok(
  $$select public.create_membership_invitation(
    'invited@example.test',
    repeat('a', 64),
    now() + interval '7 days'
  )$$,
  '42501',
  'Membership management permission is required',
  'a non-manager cannot create invitations'
);

select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"11000000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal2"}',
  true
);

select lives_ok(
  $$select public.create_membership_invitation(
    'Invited@Example.Test',
    repeat('a', 64),
    now() + interval '7 days'
  )$$,
  'membership manager can create an invitation with a hashed token'
);

select is(
  (select email from public.list_membership_invitations() where status = 'pending' limit 1),
  'invited@example.test',
  'invitation email is normalized before it is stored'
);

select throws_ok(
  $$select public.accept_membership_invitation(repeat('a', 64))$$,
  '42501',
  'Sign in with the email address that received this invitation',
  'a different authenticated email cannot accept the invitation'
);

select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"11000000-0000-0000-0000-000000000002","role":"authenticated","aal":"aal1"}',
  true
);

select lives_ok(
  $$select public.accept_membership_invitation(repeat('a', 64))$$,
  'the invited user can accept the invitation'
);

select is(
  public.accept_membership_invitation(repeat('a', 64)),
  (select id from public.memberships where user_id = auth.uid()),
  'retrying acceptance returns the existing membership idempotently'
);

select is(
  (select status from public.memberships where user_id = auth.uid()),
  'pending',
  'acceptance creates a pending membership request'
);

select is(
  (select count(*) from public.notifications where user_id = auth.uid() and category = 'membership'),
  1::bigint,
  'acceptance creates an in-app membership notification'
);

set local role authenticated;
select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"11000000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal2"}',
  true
);

select lives_ok(
  $$select public.review_membership_request(
    (select id from public.memberships where user_id = '11000000-0000-0000-0000-000000000002'),
    'approve',
    current_date + 30
  )$$,
  'membership manager can approve a pending request with an explicit expiry date'
);

select is(
  (select status from public.memberships where user_id = '11000000-0000-0000-0000-000000000002'),
  'active',
  'approval activates membership'
);

select is(
  (select expires_at from public.memberships where user_id = '11000000-0000-0000-0000-000000000002'),
  ((current_date + 31)::timestamp at time zone 'UTC'),
  'membership remains active through the selected UTC expiration date'
);

select is(
  (select count(*) from public.membership_history
   where user_id = '11000000-0000-0000-0000-000000000002'),
  2::bigint,
  'acceptance and approval are recorded in membership history'
);

reset role;
insert into public.memberships (user_id, status)
values ('11000000-0000-0000-0000-000000000001', 'pending');

set local role authenticated;
select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"11000000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal2"}',
  true
);

select throws_ok(
  $$select public.review_membership_request(
    (select id from public.memberships where user_id = auth.uid()),
    'approve',
    current_date + 30
  )$$,
  '42501',
  'You cannot review your own membership request',
  'an administrator cannot approve their own membership request'
);

select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"11000000-0000-0000-0000-000000000004","role":"authenticated","aal":"aal2"}',
  true
);

select throws_ok(
  $$select * from public.list_membership_requests()$$,
  '42501',
  'Membership management permission is required',
  'membership request lists require manager permission'
);

select throws_ok(
  $$select public.review_membership_request(
    (select id from public.memberships where user_id = '11000000-0000-0000-0000-000000000002'),
    'approve',
    current_date + 30
  )$$,
  '42501',
  'Membership management permission is required',
  'membership review requires manager permission'
);

select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"11000000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal2"}',
  true
);

select lives_ok(
  $$select public.create_membership_invitation(
    'other@example.test',
    repeat('b', 64),
    now() + interval '7 days'
  )$$,
  'manager can invite a second applicant'
);

select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"11000000-0000-0000-0000-000000000003","role":"authenticated","aal":"aal1"}',
  true
);

select lives_ok(
  $$select public.accept_membership_invitation(repeat('b', 64))$$,
  'second invited user can accept their invitation'
);

select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"11000000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal2"}',
  true
);

select lives_ok(
  $$select public.review_membership_request(
    (select id from public.memberships where user_id = '11000000-0000-0000-0000-000000000003'),
    'reject',
    null
  )$$,
  'membership manager can decline a pending request'
);

select is(
  (select status from public.memberships where user_id = '11000000-0000-0000-0000-000000000003'),
  'rejected',
  'declined request is recorded as rejected'
);

reset role;
insert into public.membership_invitations (
  email, token_hash, invited_by, status, expires_at
) values (
  'other@example.test',
  repeat('c', 64),
  '11000000-0000-0000-0000-000000000001',
  'pending',
  now() - interval '1 minute'
);

set local role authenticated;
select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"11000000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal2"}',
  true
);

select is(
  (select count(*) from public.list_membership_invitations()
   where email = 'other@example.test' and status = 'expired'),
  1::bigint,
  'expired invitations are marked expired when administrators list invitations'
);

set local role authenticated;
select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"11000000-0000-0000-0000-000000000003","role":"authenticated","aal":"aal1"}',
  true
);

select throws_ok(
  $$select public.accept_membership_invitation(repeat('c', 64))$$,
  '22023',
  'Invitation has expired or is no longer available',
  'expired invitations cannot be accepted'
);

select * from finish();
rollback;

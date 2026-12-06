begin;
\ir helpers/rbac-fixtures.inc

select plan(50);

insert into auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at
) values
  (
    '85000000-0000-0000-0000-000000000001',
    '00000000-0000-0000-0000-000000000000',
    'authenticated', 'authenticated', 'lifecycle-manager@example.test',
    crypt('temporary-test-password', gen_salt('bf')), now(),
    '{"provider":"email","providers":["email"]}', '{"full_name":"Lifecycle Manager"}', now(), now()
  ),
  (
    '85000000-0000-0000-0000-000000000002',
    '00000000-0000-0000-0000-000000000000',
    'authenticated', 'authenticated', 'lifecycle-member@example.test',
    crypt('temporary-test-password', gen_salt('bf')), now(),
    '{"provider":"email","providers":["email"]}', '{"full_name":"Lifecycle Member"}', now(), now()
  ),
  (
    '85000000-0000-0000-0000-000000000003',
    '00000000-0000-0000-0000-000000000000',
    'authenticated', 'authenticated', 'lifecycle-overdue@example.test',
    crypt('temporary-test-password', gen_salt('bf')), now(),
    '{"provider":"email","providers":["email"]}', '{"full_name":"Overdue Member"}', now(), now()
  ),
  (
    '85000000-0000-0000-0000-000000000004',
    '00000000-0000-0000-0000-000000000000',
    'authenticated', 'authenticated', 'lifecycle-grace@example.test',
    crypt('temporary-test-password', gen_salt('bf')), now(),
    '{"provider":"email","providers":["email"]}', '{"full_name":"Grace Member"}', now(), now()
  ),
  (
    '85000000-0000-0000-0000-000000000005',
    '00000000-0000-0000-0000-000000000000',
    'authenticated', 'authenticated', 'lifecycle-outsider@example.test',
    crypt('temporary-test-password', gen_salt('bf')), now(),
    '{"provider":"email","providers":["email"]}', '{"full_name":"Lifecycle Outsider"}', now(), now()
  );

insert into public.leadership_assignments (user_id, role_id)
select member.user_id, role.id
from (values
  ('85000000-0000-0000-0000-000000000001'::uuid, 'president'::text),
  ('85000000-0000-0000-0000-000000000003'::uuid, 'tech_lead'::text),
  ('85000000-0000-0000-0000-000000000004'::uuid, 'tech_lead'::text)
) as member(user_id, role_key)
join public.roles role on role.key = member.role_key;

insert into public.user_permissions (user_id, permission_id, granted_by, effect)
select
  '85000000-0000-0000-0000-000000000003',
  permission.id,
  '85000000-0000-0000-0000-000000000001',
  'grant'
from public.permissions permission
where permission.key = 'analytics.view';

insert into public.memberships (user_id, status, started_at, expires_at)
values
  (
    '85000000-0000-0000-0000-000000000001',
    'active',
    now() - interval '100 days',
    ((current_date + 12)::timestamp at time zone 'UTC')
  ),
  (
    '85000000-0000-0000-0000-000000000002',
    'active',
    now() - interval '100 days',
    ((current_date + 8)::timestamp at time zone 'UTC')
  ),
  (
    '85000000-0000-0000-0000-000000000003',
    'active',
    now() - interval '100 days',
    now() - interval '3 days'
  ),
  (
    '85000000-0000-0000-0000-000000000004',
    'active',
    now() - interval '100 days',
    now() - interval '1 day'
  );

select ok(
  not has_table_privilege('authenticated', 'public.membership_lifecycle_settings', 'SELECT'),
  'members cannot read lifecycle policy settings directly'
);

set local role service_role;
select pg_temp.test_set_claims('request.jwt.claims', '{"role":"service_role"}', true);
select throws_ok(
  $$select public.process_membership_lifecycle()$$,
  '22023',
  'Membership lifecycle policy has not been configured',
  'scheduled expiry processing refuses to run without an approved policy'
);

reset role;
select pg_temp.prepare_rbac_fixture();
set local role authenticated;
select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"85000000-0000-0000-0000-000000000005","role":"authenticated","aal":"aal2"}',
  true
);
select throws_ok(
  $$select public.update_membership_lifecycle_settings(3, array[7, 14])$$,
  '42501',
  'Platform settings permission is required',
  'only the President can configure expiry rules'
);

set local role authenticated;
select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"85000000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal2"}',
  true
);

select lives_ok(
  $$select public.update_membership_lifecycle_settings(3, array[14, 7])$$,
  'membership managers can configure grace and reminder periods'
);

select is(
  (select grace_period_days from public.get_membership_lifecycle_settings()),
  3,
  'configured grace period is available to membership managers'
);

select is(
  (select expiry_reminder_days from public.get_membership_lifecycle_settings()),
  array[7, 14],
  'reminder offsets are stored in sorted order'
);

select is(
  (select count(*) from public.audit_logs
   where actor_id = '85000000-0000-0000-0000-000000000001'
     and action = 'membership_lifecycle_settings.updated'),
  1::bigint,
  'lifecycle policy changes are audited'
);

select throws_ok(
  $$select public.update_membership_lifecycle_settings(3, array[7, 7])$$,
  '22023',
  'Expiry reminder offsets must be unique',
  'duplicate reminder offsets are rejected'
);

select is(
  (select count(*) from public.list_managed_memberships()),
  4::bigint,
  'membership managers can inspect current and expired accounts'
);

reset role;
set local role authenticated;
select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"85000000-0000-0000-0000-000000000002","role":"authenticated","aal":"aal1"}',
  true
);

select lives_ok(
  $$select public.request_membership_renewal('Continuing club work this year.')$$,
  'members can submit a renewal request'
);

select is(
  (select count(*) from public.membership_renewal_requests
   where user_id = auth.uid() and status = 'pending'),
  1::bigint,
  'members can see their own pending renewal request'
);

select throws_ok(
  $$select public.request_membership_renewal('Duplicate request')$$,
  '22023',
  'A renewal request is already awaiting review',
  'members cannot create duplicate pending renewal requests'
);

select throws_ok(
  $$select * from public.list_membership_renewal_requests()$$,
  '42501',
  'Membership management permission is required',
  'ordinary members cannot list renewal requests'
);

select is(
  (select count(*) from public.membership_renewal_requests
   where user_id = '85000000-0000-0000-0000-000000000002'),
  1::bigint,
  'renewal request owners can read their request'
);

reset role;
set local role authenticated;
select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"85000000-0000-0000-0000-000000000005","role":"authenticated","aal":"aal1"}',
  true
);

select is(
  (select count(*) from public.membership_renewal_requests),
  0::bigint,
  'other members cannot read private renewal requests'
);

reset role;
set local role authenticated;
select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"85000000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal1"}',
  true
);

select throws_ok(
  $$select * from public.get_membership_lifecycle_settings()$$,
  '42501',
  'Membership management permission is required',
  'membership management still requires AAL2'
);

set local role authenticated;
select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"85000000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal2"}',
  true
);

select is(
  (select count(*) from public.notifications
   where user_id = auth.uid() and title = 'Membership renewal requested'),
  1::bigint,
  'membership managers are notified of renewal requests'
);

reset role;
set local role service_role;
select pg_temp.test_set_claims('request.jwt.claims', '{"role":"service_role"}', true);

select lives_ok(
  $$select public.process_membership_lifecycle()$$,
  'scheduled processing creates expiry reminders and applies membership transitions'
);

select is(
  (select public.process_membership_lifecycle() ->> 'expiry_reminder_notifications'),
  '0',
  'running lifecycle processing again does not duplicate reminders'
);

select is(
  (select count(*) from public.notifications
   where user_id = '85000000-0000-0000-0000-000000000002'
     and title = 'Membership expiry reminder'),
  1::bigint,
  'expiry reminders are sent once on configured dates'
);

select is(
  (select count(*) from public.membership_lifecycle_notices
   where user_id = '85000000-0000-0000-0000-000000000001'
     and notice_type = 'expiry_reminder'
     and reminder_days = 14),
  1::bigint,
  'missed reminder dates are caught up within the configured reminder window'
);

select is(
  (select status from public.memberships where user_id = '85000000-0000-0000-0000-000000000003'),
  'suspended',
  'members overdue beyond the grace period are suspended'
);

select is(
  (select status from public.memberships where user_id = '85000000-0000-0000-0000-000000000004'),
  'expired',
  'members retain expired status while their configured grace period remains'
);

reset role;
set local role authenticated;
select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"85000000-0000-0000-0000-000000000004","role":"authenticated","aal":"aal1"}',
  true
);

select ok(
  public.is_active_member(auth.uid()),
  'members retain member access during the configured grace period'
);

reset role;
select is(
  (select count(*) from public.leadership_assignments a join public.roles r on r.id = a.role_id
   where a.user_id = '85000000-0000-0000-0000-000000000003' and a.revoked_at is null and r.key = 'tech_lead'),
  1::bigint,
  'expiry suspension retains the active tech lead assignment'
);
set local role authenticated;
select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"85000000-0000-0000-0000-000000000003","role":"authenticated","aal":"aal2"}',
  true
);

select ok(
  public.has_permission('projects.manage'),
  'expiry does not silently revoke a leadership role'
);

select is(
  (select count(*) from public.user_permissions
   where user_id = auth.uid() and revoked_at is null),
  1::bigint,
  'expiry retains legacy override records for audit'
);

select is(
  (select count(*) from public.membership_history
   where user_id = auth.uid()),
  3::bigint,
  'expiry and grace-end status transitions are retained in history'
);

reset role;
set local role authenticated;
select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"85000000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal2"}',
  true
);

select lives_ok(
  $$select public.review_membership_renewal(
    (select id from public.membership_renewal_requests
     where user_id = '85000000-0000-0000-0000-000000000002' and status = 'pending'),
    'approve',
    current_date + 60,
    'Renewal approved.'
  )$$,
  'membership managers can approve renewals with an extended last-active date'
);

select is(
  (select status from public.memberships where user_id = '85000000-0000-0000-0000-000000000002'),
  'active',
  'approved renewal restores active membership'
);

select is(
  (select expires_at from public.memberships where user_id = '85000000-0000-0000-0000-000000000002'),
  ((current_date + 61)::timestamp at time zone 'UTC'),
  'renewal date is stored as the exclusive UTC expiry boundary'
);

select is(
  (select status from public.membership_renewal_requests
   where user_id = '85000000-0000-0000-0000-000000000002'),
  'approved',
  'renewal decisions are retained'
);

reset role;
set local role authenticated;
select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"85000000-0000-0000-0000-000000000004","role":"authenticated","aal":"aal1"}',
  true
);

select lives_ok(
  $$select public.request_membership_renewal('Requesting a renewal during grace.')$$,
  'expired members can request renewal during grace'
);

reset role;
set local role authenticated;
select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"85000000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal2"}',
  true
);

select lives_ok(
  $$select public.review_membership_renewal(
    (select id from public.membership_renewal_requests
     where user_id = '85000000-0000-0000-0000-000000000004' and status = 'pending'),
    'reject',
    null,
    'Please contact the membership committee.'
  )$$,
  'membership managers can reject renewal requests with an explanation'
);

select is(
  (select status from public.memberships where user_id = '85000000-0000-0000-0000-000000000004'),
  'expired',
  'declining renewal does not restore expired membership'
);

reset role;
update public.memberships
set grace_until = now() - interval '1 minute'
where user_id = '85000000-0000-0000-0000-000000000004';

set local role service_role;
select pg_temp.test_set_claims('request.jwt.claims', '{"role":"service_role"}', true);
select lives_ok(
  $$select public.process_membership_lifecycle()$$,
  'scheduled processing suspends members when their grace period ends'
);

select is(
  (select status from public.memberships where user_id = '85000000-0000-0000-0000-000000000004'),
  'suspended',
  'grace-end processing suspends the membership'
);

select is(
  (select suspension_reason from public.memberships where user_id = '85000000-0000-0000-0000-000000000004'),
  'expiry',
  'automated expiry suspension is distinguished from manual suspension'
);

reset role;
set local role authenticated;
select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"85000000-0000-0000-0000-000000000004","role":"authenticated","aal":"aal1"}',
  true
);
select ok(
  not public.is_active_member(auth.uid()),
  'membership access ends after the grace period'
);

reset role;
set local role authenticated;
select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"85000000-0000-0000-0000-000000000004","role":"authenticated","aal":"aal1"}',
  true
);

select lives_ok(
  $$select public.request_membership_renewal('Requesting a renewal after expiry suspension.')$$,
  'expiry-suspended members can request renewal'
);

reset role;
set local role authenticated;
select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"85000000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal2"}',
  true
);

select lives_ok(
  $$select public.review_membership_renewal(
    (select id from public.membership_renewal_requests
     where user_id = '85000000-0000-0000-0000-000000000004' and status = 'pending'),
    'approve',
    current_date + 40,
    ''
  )$$,
  'approved renewals can restore an expiry-suspended member'
);

select is(
  (select status from public.memberships where user_id = '85000000-0000-0000-0000-000000000004'),
  'active',
  'renewal restores membership from expiry suspension'
);

select is(
  (select suspension_reason from public.memberships where user_id = '85000000-0000-0000-0000-000000000004'),
  null,
  'renewal clears the expiry suspension reason'
);

select lives_ok(
  $$select public.request_membership_renewal('Manager self-review protection test.')$$,
  'a membership manager can request their own renewal'
);

select throws_ok(
  $$select public.review_membership_renewal(
    (select id from public.membership_renewal_requests
     where user_id = auth.uid() and status = 'pending'),
    'approve',
    current_date + 60,
    ''
  )$$,
  '42501',
  'You cannot review your own renewal request',
  'membership managers cannot review their own renewals'
);

reset role;
insert into public.leadership_assignments (user_id, role_id)
select '85000000-0000-0000-0000-000000000002', id
from public.roles
where key = 'tech_lead';

set local role authenticated;
select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"85000000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal2"}',
  true
);

select lives_ok(
  $$select public.set_managed_membership_status(
    (select id from public.memberships where user_id = '85000000-0000-0000-0000-000000000002'),
    'alumni',
    'Graduated and moved to alumni status.'
  )$$,
  'membership managers can transition members to alumni with a reason'
);

select is(
  (select status from public.memberships where user_id = '85000000-0000-0000-0000-000000000002'),
  'alumni',
  'alumni status is retained on the membership'
);

select is(
  (select count(*) from public.leadership_assignments
   where user_id = '85000000-0000-0000-0000-000000000002' and revoked_at is null),
  0::bigint,
  'alumni transition revokes active leadership assignments'
);

select is(
  (select count(*) from public.audit_logs
   where action = 'memberships.status_changed'
     and target_id = (select id::text from public.memberships
                      where user_id = '85000000-0000-0000-0000-000000000002')
     and metadata ->> 'reason' = 'Graduated and moved to alumni status.'),
  1::bigint,
  'manual membership status changes retain the required audit reason'
);

select throws_ok(
  $$select public.set_managed_membership_status(
    (select id from public.memberships where user_id = auth.uid()),
    'suspended',
    'Self-suspension attempt.'
  )$$,
  '42501',
  'You cannot change your own membership status',
  'membership managers cannot change their own status'
);

select * from finish();
rollback;

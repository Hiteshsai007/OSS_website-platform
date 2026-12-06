begin;
\ir helpers/rbac-fixtures.inc

select plan(56);

-- 1. Verify function execute privileges.
select ok(
  not has_function_privilege('anon', 'public.export_my_personal_data()', 'EXECUTE')
  and has_function_privilege('authenticated', 'public.export_my_personal_data()', 'EXECUTE'),
  'only authenticated users can invoke export_my_personal_data'
);

select ok(
  not has_function_privilege('anon', 'public.submit_data_correction_request(text, text, text, text, text)', 'EXECUTE')
  and has_function_privilege('authenticated', 'public.submit_data_correction_request(text, text, text, text, text)', 'EXECUTE'),
  'only authenticated users can invoke submit_data_correction_request'
);

select ok(
  not has_function_privilege('anon', 'public.process_account_deletion_request(uuid, text, text)', 'EXECUTE')
  and not has_function_privilege('anon', 'public.review_data_correction_request(uuid, text, text)', 'EXECUTE'),
  'anonymous callers cannot invoke admin privacy processing RPCs'
);

select ok(
  not has_table_privilege('authenticated', 'public.data_correction_requests', 'INSERT')
  and not has_table_privilege('authenticated', 'public.data_correction_requests', 'UPDATE')
  and not has_table_privilege('authenticated', 'public.data_correction_requests', 'DELETE'),
  'authenticated users cannot directly write to data_correction_requests outside RPCs'
);

-- 2. Seed admin, member, second user, unverified user, suspended manager, and sole president.
insert into auth.users (id, email, email_confirmed_at)
values
  ('89700000-0000-0000-0000-000000000001', 'privacy-admin@example.com', now()),
  ('89700000-0000-0000-0000-000000000002', 'privacy-member@example.com', now()),
  ('89700000-0000-0000-0000-000000000003', 'privacy-other@example.com', now()),
  ('89700000-0000-0000-0000-000000000004', 'privacy-unverified@example.com', null),
  ('89700000-0000-0000-0000-000000000005', 'privacy-suspended@example.com', now()),
  ('89700000-0000-0000-0000-000000000006', 'privacy-president@example.com', now())
on conflict (id) do nothing;

-- Grant users.manage permission to privacy-admin AND suspended user 0005
-- (to verify suspended managers are blocked at the DB layer even with AAL2).
insert into public.leadership_assignments (user_id, role_id)
select '89700000-0000-0000-0000-000000000001', id from public.roles where key = 'vice_president';

insert into public.leadership_assignments (user_id, role_id)
select '89700000-0000-0000-0000-000000000005', id from public.roles where key = 'vice_president';

insert into public.user_permissions (user_id, permission_id, effect)
select u.id, p.id, 'grant'
from (values
  ('89700000-0000-0000-0000-000000000001'::uuid),
  ('89700000-0000-0000-0000-000000000005'::uuid)
) as u(id)
cross join public.permissions p
where p.key = 'users.manage'
on conflict (user_id, permission_id) do update set revoked_at = null, effect = 'grant';

-- Seed an active auth.sessions row for privacy-member to verify session revocation on deletion.
insert into auth.sessions (id, user_id, created_at, updated_at)
values (
  '99700000-0000-0000-0000-000000000002',
  '89700000-0000-0000-0000-000000000002',
  now(),
  now()
);

update public.profiles
set display_name = 'Privacy Test Member',
    username = 'privacy_member',
    bio = 'Member bio with personal details',
    linkedin_url = 'https://linkedin.com/in/privacy-member',
    portfolio_url = 'https://privacy-member.example.com',
    skills = array['typescript', 'sql'],
    profile_visibility = 'public',
    leaderboard_visible = true,
    account_status = 'active'
where id = '89700000-0000-0000-0000-000000000002';

update public.profiles
set display_name = 'Other Secret User',
    username = 'other_secret_user',
    bio = 'Must never leak into another user export',
    account_status = 'active'
where id = '89700000-0000-0000-0000-000000000003';

select pg_temp.prepare_rbac_fixture();
update public.profiles
set display_name = 'Suspended User',
    account_status = 'suspended'
where id = '89700000-0000-0000-0000-000000000005';

-- Seed linked account, GitHub account, membership, project, discussion post, event, registration, certificate, and notification.
insert into public.linked_accounts (user_id, provider, provider_user_id, provider_username, provider_email)
values (
  '89700000-0000-0000-0000-000000000002',
  'github',
  'gh-privacy-9702',
  'privacy-member-gh',
  'privacy-member@example.com'
);

insert into public.github_accounts (user_id, github_account_id, username, profile_url, avatar_url)
values (
  '89700000-0000-0000-0000-000000000002',
  9702001,
  'privacy-member-gh',
  'https://github.com/privacy-member-gh',
  'https://avatars.githubusercontent.com/u/9702001'
);

-- Enroll a verified MFA factor for privacy-other to verify AAL2 enforcement at the DB layer.
insert into auth.mfa_factors (id, user_id, friendly_name, factor_type, status, created_at, updated_at)
values (
  '77700000-0000-0000-0000-000000000003',
  '89700000-0000-0000-0000-000000000003',
  'Authenticator App',
  'totp',
  'verified',
  now(),
  now()
);

insert into public.memberships (user_id, status, started_at, expires_at, grace_until)
values
  (
    '89700000-0000-0000-0000-000000000002',
    'expired',
    now() - interval '1 year',
    now() - interval '1 day',
    now() + interval '14 days'
  ),
  (
    '89700000-0000-0000-0000-000000000003',
    'active',
    now() - interval '10 days',
    now() + interval '1 year',
    null
  );

insert into public.projects (
  id, slug, title, summary, category, status, visibility, source
)
values (
  '33700000-0000-0000-0000-000000000001',
  'privacy-audit-project',
  'Privacy Audit Project',
  'Project for testing export and anonymization',
  'web',
  'active',
  'public',
  'approved_external'
);

insert into public.project_members (project_id, user_id, role, status)
values ('33700000-0000-0000-0000-000000000001', '89700000-0000-0000-0000-000000000002', 'contributor', 'active');

insert into public.project_discussion_posts (id, channel_id, author_id, body_markdown)
select
  '55700000-0000-0000-0000-000000000001',
  c.id,
  '89700000-0000-0000-0000-000000000002',
  'Shared technical discussion preserved after author anonymization.'
from public.project_discussion_channels c
where c.project_id = '33700000-0000-0000-0000-000000000001'
limit 1;

insert into public.events (
  id, slug, title, summary, starts_at, ends_at, location, format, eligibility, status
)
values (
  '22700000-0000-0000-0000-000000000001',
  'privacy-test-workshop',
  'Privacy Test Workshop',
  'Workshop for certificate retention check',
  now() - interval '2 days',
  now() - interval '1 day',
  'Auditorium',
  'in_person',
  'public',
  'published'
);

insert into public.event_registrations (id, event_id, user_id, status)
values (
  '44700000-0000-0000-0000-000000000001',
  '22700000-0000-0000-0000-000000000001',
  '89700000-0000-0000-0000-000000000002',
  'attended'
);

insert into public.certificates (
  id, certificate_number, event_id, registration_id, user_id,
  participant_name, event_title, event_starts_at, template_snapshot, status, issued_by
)
values (
  '66700000-0000-0000-0000-000000000001',
  'OSSC-2026-PRIV-0001',
  '22700000-0000-0000-0000-000000000001',
  '44700000-0000-0000-0000-000000000001',
  '89700000-0000-0000-0000-000000000002',
  'Privacy Test Member',
  'Privacy Test Workshop',
  now() - interval '2 days',
  '{"title":"Certificate of Participation"}'::jsonb,
  'issued',
  '89700000-0000-0000-0000-000000000001'
);

insert into public.notifications (user_id, category, title, body, href)
values
  ('89700000-0000-0000-0000-000000000002', 'events', 'Personal notice', 'Member notice body', '/dashboard/events'),
  ('89700000-0000-0000-0000-000000000003', 'events', 'Other user notice', 'Secret other body', '/dashboard/events');

-- 3. Unverified and suspended users cannot export personal data.
select pg_temp.prepare_rbac_fixture();
set local role authenticated;
select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"89700000-0000-0000-0000-000000000004","role":"authenticated","aal":"aal1"}',
  true
);

select throws_ok(
  $$select public.export_my_personal_data()$$,
  '42501',
  'Email verification is required before exporting personal data',
  'unverified users cannot export personal data'
);

select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"89700000-0000-0000-0000-000000000005","role":"authenticated","aal":"aal1"}',
  true
);

select throws_ok(
  $$select public.export_my_personal_data()$$,
  '42501',
  'Data export is unavailable for suspended or deleted accounts',
  'suspended accounts cannot export personal data'
);

-- 3b. MFA-enrolled users must satisfy AAL2 even on direct database RPC calls.
select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"89700000-0000-0000-0000-000000000003","role":"authenticated","aal":"aal1"}',
  true
);

select throws_ok(
  $$select public.export_my_personal_data()$$,
  '42501',
  'Two-factor authentication is required before exporting personal data',
  'MFA-enrolled users cannot export personal data with an AAL1 session'
);

select throws_ok(
  $$select public.submit_data_correction_request(
      'profile',
      'Display Name',
      'Other Secret User',
      'Other Updated',
      'Attempting correction without MFA step-up.'
    )$$,
  '42501',
  'Two-factor authentication is required to submit a correction request',
  'MFA-enrolled users cannot submit correction requests with an AAL1 session'
);

select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"89700000-0000-0000-0000-000000000003","role":"authenticated","aal":"aal2"}',
  true
);

select is(
  (select (public.export_my_personal_data() -> 'account' ->> 'email')),
  'privacy-other@example.com',
  'MFA-enrolled users can export personal data after completing AAL2'
);

-- 4. Verified member exports strictly their own records and logs an audit event.
select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"89700000-0000-0000-0000-000000000002","role":"authenticated","aal":"aal1"}',
  true
);

select is(
  (select (public.export_my_personal_data() -> 'account' ->> 'email')),
  'privacy-member@example.com',
  'export_my_personal_data returns the authenticated user account details'
);

select is(
  (select jsonb_array_length(public.export_my_personal_data() -> 'certificates')),
  1,
  'export_my_personal_data includes the caller certificates'
);

select is(
  (select (public.export_my_personal_data() -> 'achievements' ->> 'available')),
  'false',
  'export_my_personal_data transparently marks achievements unavailable'
);

select ok(
  (select public.export_my_personal_data()::text not like '%Other Secret User%'
   and public.export_my_personal_data()::text not like '%Secret other body%'),
  'export_my_personal_data never includes another user records'
);

reset role;
select ok(
  exists (
    select 1
    from public.audit_logs
    where actor_id = '89700000-0000-0000-0000-000000000002'
      and action = 'privacy.data_exported'
      and target_id = '89700000-0000-0000-0000-000000000002'
  ),
  'export_my_personal_data writes a privacy.data_exported audit log'
);

-- 5. Verified user submits a data correction request; other users cannot read it.
set local role authenticated;
select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"89700000-0000-0000-0000-000000000002","role":"authenticated","aal":"aal1"}',
  true
);

select lives_ok(
  $$select public.submit_data_correction_request(
      'certificates',
      'Participant Name',
      'Privacy Test Member',
      'Privacy Corrected Member',
      'My certificate spells my middle initial incorrectly.'
    )$$,
  'verified user can submit a data correction request'
);

select is(
  (select count(*) from public.data_correction_requests where user_id = '89700000-0000-0000-0000-000000000002'),
  1::bigint,
  'owner can read their own data correction request'
);

select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"89700000-0000-0000-0000-000000000003","role":"authenticated","aal":"aal1"}',
  true
);

select is(
  (select count(*) from public.data_correction_requests),
  0::bigint,
  'other users cannot read another user correction requests via RLS'
);

-- 6. Admin requires AAL2 MFA to list or review privacy requests and cannot self-review.
select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"89700000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal1"}',
  true
);

select throws_ok(
  $$select * from public.list_admin_data_correction_requests()$$,
  '42501',
  'User-management permission with MFA is required',
  'admin at AAL1 cannot list data correction requests'
);

select throws_ok(
  $$select * from public.list_admin_account_deletion_requests()$$,
  '42501',
  'User-management permission with MFA is required',
  'admin at AAL1 cannot list account deletion requests'
);

-- Admin submits their own correction request to test separation of duties.
select lives_ok(
  $$select public.submit_data_correction_request(
      'profile',
      'Display Name',
      'Admin',
      'Admin Updated',
      'Testing separation of duties on self-review.'
    )$$,
  'admin can submit their own correction request'
);

select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"89700000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal2"}',
  true
);

select throws_ok(
  $$select public.review_data_correction_request(
      (select id from public.data_correction_requests where user_id = '89700000-0000-0000-0000-000000000001' limit 1),
      'resolved',
      'Self approval attempt'
    )$$,
  '42501',
  'Administrators cannot review their own data correction requests',
  'administrators cannot review their own data correction requests'
);

select throws_ok(
  $$select public.review_data_correction_request(
      (select id from public.data_correction_requests where user_id = '89700000-0000-0000-0000-000000000002' limit 1),
      'resolved',
      '   '
    )$$,
  '22023',
  'Resolution notes are required when resolving or rejecting a request',
  'resolving a correction request requires non-empty resolution notes'
);

select lives_ok(
  $$select public.review_data_correction_request(
      (select id from public.data_correction_requests where user_id = '89700000-0000-0000-0000-000000000002' limit 1),
      'resolved',
      'Updated record after verification.'
    )$$,
  'AAL2 administrator can resolve another user correction request'
);

reset role;
select is(
  (select status from public.data_correction_requests where user_id = '89700000-0000-0000-0000-000000000002' limit 1),
  'resolved',
  'resolved correction request persists resolved status'
);

select ok(
  exists (
    select 1
    from public.notifications
    where user_id = '89700000-0000-0000-0000-000000000002'
      and category = 'security'
      and title = 'Data correction request resolved'
  ),
  'resolving a correction request notifies the requester'
);

-- Verify clearing reviewed_by (as ON DELETE SET NULL does if a reviewer is hard-deleted) succeeds on closed requests.
select lives_ok(
  $$update public.data_correction_requests
    set reviewed_by = null
    where user_id = '89700000-0000-0000-0000-000000000002'
      and status = 'resolved'$$,
  'clearing reviewed_by on a resolved correction request succeeds (ON DELETE SET NULL safe)'
);

-- Suspended manager with users.manage + AAL2 is still blocked from privacy admin queues & actions.
set local role authenticated;
select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"89700000-0000-0000-0000-000000000005","role":"authenticated","aal":"aal2"}',
  true
);
select is(public.current_platform_role(), 'vice_president', 'suspended manager retains the bound role for the status-gate test');


select throws_ok(
  $$select * from public.list_admin_account_deletion_requests()$$,
  '42501',
  'User-management permission with MFA is required',
  'suspended managers are blocked from listing account deletion requests even with AAL2'
);

select throws_ok(
  $$select * from public.list_admin_data_correction_requests()$$,
  '42501',
  'User-management permission with MFA is required',
  'suspended managers are blocked from listing data correction requests even with AAL2'
);
reset role;

-- 7. Account deletion cancel restores active status; completion anonymizes PII while preserving institutional records.
set local role authenticated;
select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"89700000-0000-0000-0000-000000000002","role":"authenticated","aal":"aal1"}',
  true
);

select lives_ok(
  $$select public.request_account_deletion('Accidental click')$$,
  'member can submit an account deletion request'
);

select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"89700000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal1"}',
  true
);

select throws_ok(
  $$select public.process_account_deletion_request(
      (select id from public.account_deletion_requests where user_id = '89700000-0000-0000-0000-000000000002' and status = 'pending'),
      'cancel',
      'AAL1 attempt'
    )$$,
  '42501',
  'User-management permission with MFA is required',
  'AAL1 admin cannot process account deletion requests'
);

select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"89700000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal2"}',
  true
);

select lives_ok(
  $$select public.process_account_deletion_request(
      (select id from public.account_deletion_requests where user_id = '89700000-0000-0000-0000-000000000002' and status = 'pending'),
      'cancel',
      'User asked to keep account active'
    )$$,
  'AAL2 admin can cancel a pending account deletion request'
);

reset role;
select is(
  (select account_status from public.profiles where id = '89700000-0000-0000-0000-000000000002'),
  'active',
  'cancelling a deletion request restores account_status to active'
);

-- Member submits a second deletion request and AAL2 admin completes anonymization.
set local role authenticated;
select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"89700000-0000-0000-0000-000000000002","role":"authenticated","aal":"aal1"}',
  true
);

select lives_ok(
  $$select public.request_account_deletion('Graduated from SVIT')$$,
  'member can submit a fresh account deletion request after cancellation'
);

select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"89700000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal2"}',
  true
);

select lives_ok(
  $$select public.process_account_deletion_request(
      (select id from public.account_deletion_requests where user_id = '89700000-0000-0000-0000-000000000002' and status = 'pending'),
      'complete',
      'Verified user request and anonymized PII'
    )$$,
  'AAL2 admin can complete account deletion anonymization'
);

reset role;
select ok(
  exists (
    select 1
    from public.profiles
    where id = '89700000-0000-0000-0000-000000000002'
      and display_name = 'Deleted User'
      and username is null
      and bio is null
      and linkedin_url is null
      and portfolio_url is null
      and skills = '{}'::text[]
      and profile_visibility = 'private'
      and leaderboard_visible = false
      and account_status = 'deleted'
  ),
  'completed deletion anonymizes profile PII and marks account deleted'
);

select ok(
  exists (
    select 1
    from public.linked_accounts
    where user_id = '89700000-0000-0000-0000-000000000002'
      and disconnected_at is not null
      and provider_username is null
      and provider_email is null
  ),
  'completed deletion disconnects and scrubs linked account PII'
);

select ok(
  exists (
    select 1
    from public.github_accounts
    where user_id = '89700000-0000-0000-0000-000000000002'
      and disconnected_at is not null
      and username like 'deleted-%'
      and profile_url = 'https://github.com/deleted'
      and avatar_url is null
  ),
  'completed deletion disconnects and scrubs GitHub account username and profile URL'
);

select ok(
  exists (
    select 1
    from public.memberships
    where user_id = '89700000-0000-0000-0000-000000000002'
      and status = 'revoked'
      and grace_until is null
  ),
  'completed deletion revokes expired grace-period membership and clears grace_until'
);

select is(
  (select count(*) from auth.sessions where user_id = '89700000-0000-0000-0000-000000000002'),
  0::bigint,
  'completed deletion revokes active auth.sessions rows atomically'
);

select ok(
  (select banned_until > now() from auth.users where id = '89700000-0000-0000-0000-000000000002'),
  'completed deletion bans the auth user from signing back in'
);

select is(
  (select status from public.project_members
   where project_id = '33700000-0000-0000-0000-000000000001'
     and user_id = '89700000-0000-0000-0000-000000000002'),
  'left',
  'completed deletion removes active project membership'
);

select is(
  (select count(*) from public.notifications where user_id = '89700000-0000-0000-0000-000000000002'),
  0::bigint,
  'completed deletion clears personal notifications'
);

select is(
  (select count(*) from public.certificates where certificate_number = 'OSSC-2026-PRIV-0001'),
  1::bigint,
  'completed deletion preserves issued institutional certificates'
);

select is(
  (select count(*) from public.project_discussion_posts where id = '55700000-0000-0000-0000-000000000001'),
  1::bigint,
  'completed deletion preserves shared project discussion history'
);

select ok(
  exists (
    select 1
    from public.audit_logs
    where actor_id = '89700000-0000-0000-0000-000000000001'
      and action = 'account.deletion_completed'
      and metadata ->> 'target_user_id' = '89700000-0000-0000-0000-000000000002'
  ),
  'completed deletion writes an account.deletion_completed audit log'
);

-- Deleted user can no longer export personal data.
set local role authenticated;
select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"89700000-0000-0000-0000-000000000002","role":"authenticated","aal":"aal1"}',
  true
);

select throws_ok(
  $$select public.export_my_personal_data()$$,
  '42501',
  'Data export is unavailable for suspended or deleted accounts',
  'deleted accounts are blocked from future personal data exports'
);

-- Deleted account owner cannot undo anonymization or restore public visibility via direct UPDATE.
update public.profiles
set display_name = 'Restored Name',
    bio = 'Attempted restore',
    profile_visibility = 'public'
where id = '89700000-0000-0000-0000-000000000002';

reset role;
select ok(
  exists (
    select 1
    from public.profiles
    where id = '89700000-0000-0000-0000-000000000002'
      and display_name = 'Deleted User'
      and bio is null
      and profile_visibility = 'private'
      and account_status = 'deleted'
  ),
  'deleted accounts cannot undo anonymization or restore public visibility via direct profile updates'
);

-- Deleted account cannot recreate active identity links in linked_accounts or github_accounts.
select throws_ok(
  $$insert into public.linked_accounts (user_id, provider, provider_user_id, provider_username)
    values ('89700000-0000-0000-0000-000000000002', 'google', 'g-restored-9702', 'restored')$$,
  '42501',
  'Identity links cannot be created or activated for suspended or deleted accounts',
  'deleted accounts cannot recreate active linked_accounts rows'
);

select throws_ok(
  $$insert into public.github_accounts (user_id, github_account_id, username, profile_url)
    values ('89700000-0000-0000-0000-000000000002', 9702999, 'restored-gh', 'https://github.com/restored-gh')$$,
  '42501',
  'Identity links cannot be created or activated for suspended or deleted accounts',
  'deleted accounts cannot recreate active github_accounts rows'
);

-- Deleted account is never considered an active member even with a valid token.
set local role authenticated;
select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"89700000-0000-0000-0000-000000000002","role":"authenticated","aal":"aal1"}',
  true
);

select is(
  public.is_active_member('89700000-0000-0000-0000-000000000002'),
  false,
  'is_active_member returns false for deleted accounts'
);

-- 8. Sole active President cannot be deleted without leadership handover.
reset role;
select pg_temp.test_set_claims('request.jwt.claims', '{"role":"service_role"}', true);
update public.leadership_assignments la
set revoked_at = now()
from public.roles r
where r.id = la.role_id
  and r.key = 'president'
  and la.revoked_at is null;

insert into public.leadership_assignments (user_id, role_id)
select '89700000-0000-0000-0000-000000000006', id
from public.roles
where key = 'president';

set local role authenticated;
select pg_temp.test_set_claims('request.jwt.claims', '{"sub":"89700000-0000-0000-0000-000000000006","role":"authenticated","aal":"aal1"}', true);
select is(public.current_platform_role(), 'member', 'unbound historical President has only Member access');
select lives_ok($$select public.request_account_deletion('Unbound historical designation')$$, 'unbound historical President may request deletion');
reset role;
select set_config('request.jwt.claims', '{"role":"service_role"}', true);
delete from public.account_deletion_requests where user_id='89700000-0000-0000-0000-000000000006';
update public.profiles set account_status='active' where id='89700000-0000-0000-0000-000000000006';
select pg_temp.prepare_rbac_fixture();
set local role authenticated;
select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"89700000-0000-0000-0000-000000000006","role":"authenticated","aal":"aal1"}',
  true
);

select is(public.current_platform_role(), 'president', 'sole President fixture is bound to a verified GitHub session');

select throws_ok(
  $$select public.request_account_deletion('Stepping down without handover')$$,
  '22023', 'Assign another active President before requesting account deletion',
  'sole president must hand over before requesting deletion'
);

reset role;
select ok(
  (select account_status = 'active' from public.profiles where id = '89700000-0000-0000-0000-000000000006')
  and not exists (select 1 from public.account_deletion_requests where user_id = '89700000-0000-0000-0000-000000000006' and status = 'pending'),
  'rejected deletion creates no request and preserves the active President'
);

select * from finish();

rollback;

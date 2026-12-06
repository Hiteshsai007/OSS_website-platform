begin;
\ir helpers/rbac-fixtures.inc
select plan(25);

insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
select ('db000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid,
 '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
 'review-' || n || '@example.test', '', now(), '{}', '{}', now(), now()
from generate_series(1,4) n;
insert into public.leadership_assignments (user_id, role_id)
select ('db000000-0000-0000-0000-' || lpad(v.n::text, 12, '0'))::uuid, r.id
from (values (1,'president'),(2,'president'),(3,'vice_president'),(4,'tech_lead')) v(n,role_key)
join public.roles r on r.key = v.role_key;
insert into public.memberships (user_id,status,started_at)
values ('db000000-0000-0000-0000-000000000004','active',now());
select pg_temp.prepare_rbac_fixture();
-- Test-only SECURITY DEFINER simulates backend profile operations while keeping
-- the caller's authenticated JWT, as used by deletion workflows.
create function pg_temp.restrict_test_profile(target uuid) returns void language plpgsql security definer set search_path = '' as $$
begin
  update public.profiles set account_status = 'restricted' where id = target;
end;
$$;

select ok(public.rbac_has_other_eligible_president('db000000-0000-0000-0000-000000000001'), 'verified active replacement counts');
select set_config('request.jwt.claims', '{"role":"service_role"}', true);
update public.profiles set account_status='suspended' where id='db000000-0000-0000-0000-000000000002';
select ok(not public.rbac_has_other_eligible_president('db000000-0000-0000-0000-000000000001'), 'suspended replacement does not count');
set local role authenticated;
select pg_temp.test_set_claims('request.jwt.claims','{"sub":"db000000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal2"}',true);
select throws_ok($$select public.request_account_deletion('step down')$$, '22023', 'Assign another active President before requesting account deletion', 'sole eligible President cannot request deletion');
reset role;
select is((select account_status from public.profiles where id='db000000-0000-0000-0000-000000000001'), 'active', 'rejected request leaves President active');
select is((select count(*) from public.account_deletion_requests where user_id='db000000-0000-0000-0000-000000000001'), 0::bigint, 'rejected request leaves no deletion record');
select set_config('request.jwt.claims', '{"role":"service_role"}', true);
update public.profiles set account_status='active' where id='db000000-0000-0000-0000-000000000002';
update auth.users set email_confirmed_at=null where id='db000000-0000-0000-0000-000000000002';
select ok(not public.rbac_has_other_eligible_president('db000000-0000-0000-0000-000000000001'), 'unverified replacement does not count');
update auth.users set email_confirmed_at=now() where id='db000000-0000-0000-0000-000000000002';
update public.github_accounts set disconnected_at=now() where user_id='db000000-0000-0000-0000-000000000002';
select ok(not public.rbac_has_other_eligible_president('db000000-0000-0000-0000-000000000001'), 'disconnected GitHub replacement does not count');
update public.github_accounts set disconnected_at=null where user_id='db000000-0000-0000-0000-000000000002';
set local role authenticated;
select pg_temp.test_set_claims('request.jwt.claims','{"sub":"db000000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal2"}',true);
select lives_ok($$select public.request_account_deletion('step down')$$, 'deletion request allowed after eligible handover');
select is(public.current_platform_role(), 'president', 'assignment remains while deletion is pending');
select ok(not public.has_permission('admin.access'), 'pending deletion removes operational access');
select pg_temp.test_set_claims('request.jwt.claims','{"sub":"db000000-0000-0000-0000-000000000003","role":"authenticated","aal":"aal2"}',true);
select throws_ok($$select public.process_account_deletion_request((select id from public.account_deletion_requests where user_id='db000000-0000-0000-0000-000000000001'), 'cancel', 'test')$$,
  '42501', 'A President must cancel deletion for a President account', 'vice president cannot restore a bound President account');
reset role;
select is((select status from public.account_deletion_requests where user_id='db000000-0000-0000-0000-000000000001'), 'pending', 'rejected cancellation leaves request pending');
set local role authenticated;
select pg_temp.test_set_claims('request.jwt.claims','{"sub":"db000000-0000-0000-0000-000000000002","role":"authenticated","aal":"aal2"}',true);
select lives_ok($$select public.process_account_deletion_request((select id from public.account_deletion_requests where user_id='db000000-0000-0000-0000-000000000001'), 'cancel', 'handover cancelled')$$, 'other President can cancel the request');
select pg_temp.test_set_claims('request.jwt.claims','{"sub":"db000000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal2"}',true);
select ok(public.has_permission('leadership.assign'), 'cancellation restores President authorization');
select lives_ok($$select pg_temp.restrict_test_profile('db000000-0000-0000-0000-000000000002')$$, 'President may restrict another if a President remains');
select pg_temp.test_set_claims('request.jwt.claims','{"sub":"db000000-0000-0000-0000-000000000002","role":"authenticated","aal":"aal2"}',true);
select throws_ok($$select pg_temp.restrict_test_profile('db000000-0000-0000-0000-000000000001')$$, '42501', 'President accounts require another President to authorize restrictions', 'restricted President cannot restrict the remaining active President');
reset role;
select is((select account_status from public.profiles where id='db000000-0000-0000-0000-000000000001'), 'active', 'remaining President is active');
select set_config('request.jwt.claims', '{"role":"service_role"}', true);
update public.profiles set account_status='active' where id='db000000-0000-0000-0000-000000000002';
set local role authenticated;
select pg_temp.test_set_claims('request.jwt.claims','{"sub":"db000000-0000-0000-0000-000000000003","role":"authenticated","aal":"aal2"}',true);
select throws_ok($$select public.set_managed_membership_status((select id from public.memberships where user_id='db000000-0000-0000-0000-000000000004'), 'suspended', 'test')$$, '42501', 'A President must change membership status for users with leadership roles', 'vice president gets explicit rejection before suspending a Tech Lead');
reset role;
select is((select status from public.memberships where user_id='db000000-0000-0000-0000-000000000004'), 'active', 'membership remains active');
select is((select count(*) from public.leadership_assignments where user_id='db000000-0000-0000-0000-000000000004' and revoked_at is null), 1::bigint, 'leadership assignment remains active');
select set_config('request.jwt.claims', '{"role":"service_role"}', true);
insert into public.account_deletion_requests(user_id,status,reason) values ('db000000-0000-0000-0000-000000000004','pending','test');
update public.profiles set account_status='deletion_pending', display_name='Original Name' where id='db000000-0000-0000-0000-000000000004';
set local role authenticated;
select pg_temp.test_set_claims('request.jwt.claims','{"sub":"db000000-0000-0000-0000-000000000003","role":"authenticated","aal":"aal2"}',true);
select throws_ok($$select public.process_account_deletion_request((select id from public.account_deletion_requests where user_id='db000000-0000-0000-0000-000000000004'), 'complete', 'test')$$, '42501', 'A President must complete deletion for users with leadership roles', 'vice president cannot complete leadership deletion');
reset role;
select is((select status from public.account_deletion_requests where user_id='db000000-0000-0000-0000-000000000004'), 'pending', 'request remains pending after rejection');
select is((select display_name from public.profiles where id='db000000-0000-0000-0000-000000000004'), 'Original Name', 'rejected completion performs no anonymization');
set local role authenticated;
select pg_temp.test_set_claims('request.jwt.claims','{"sub":"db000000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal2"}',true);
select lives_ok($$select public.process_account_deletion_request((select id from public.account_deletion_requests where user_id='db000000-0000-0000-0000-000000000004'), 'complete', 'approved')$$, 'President can complete the leadership deletion');
reset role;
select is((select account_status from public.profiles where id='db000000-0000-0000-0000-000000000004'), 'deleted', 'President completion anonymizes account');
select * from finish();
rollback;

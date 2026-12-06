begin;
\ir helpers/rbac-fixtures.inc
select no_plan();
insert into auth.users (id, email, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
select ('f6000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid,
       'renewal-scope-' || n || '@example.test', now(), '{}', '{}', now(), now()
from generate_series(1, 6) n;
insert into public.leadership_assignments (user_id, role_id)
select ('f6000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid, r.id
from generate_series(1, 5) n join public.roles r on r.key = 'president';
select pg_temp.prepare_rbac_fixture();
-- 1 eligible, 2 opted out, 3 disconnected, 4 suspended, 5 unverified, 6 member.
update public.notification_preferences set in_app_enabled = false where user_id = 'f6000000-0000-0000-0000-000000000002' and category = 'membership';
update public.github_accounts set disconnected_at = now() where user_id = 'f6000000-0000-0000-0000-000000000003';
update public.profiles set account_status = 'suspended' where id = 'f6000000-0000-0000-0000-000000000004';
update auth.users set email_confirmed_at = null where id = 'f6000000-0000-0000-0000-000000000005';
insert into public.memberships (user_id, status, started_at, expires_at)
values ('f6000000-0000-0000-0000-000000000006', 'active', now() - interval '1 year', now() + interval '5 days');
set local role authenticated;
select pg_temp.test_set_claims('request.jwt.claims', '{"sub":"f6000000-0000-0000-0000-000000000006","role":"authenticated","aal":"aal1"}', true);
select lives_ok($$select public.request_membership_renewal('Test renewal request')$$, 'member can submit renewal');
reset role;
select is((select count(*) from public.notifications where title = 'Membership renewal requested'), 1::bigint, 'only eligible opted-in manager is notified');
select is((select required_permission from public.notifications where title = 'Membership renewal requested'), 'memberships.manage', 'reviewer notice is permission-scoped');
select is((select priority from public.notifications where title = 'Membership renewal requested'), 'important', 'reviewer notice is important');
update public.profiles set account_status = 'suspended' where id = 'f6000000-0000-0000-0000-000000000006';
set local role authenticated;
select pg_temp.test_set_claims('request.jwt.claims', '{"sub":"f6000000-0000-0000-0000-000000000006","role":"authenticated","aal":"aal1"}', true);
select throws_ok($$select public.request_membership_renewal('Another request')$$, '42501', null, 'suspended profile cannot create renewal requests');
reset role;
update public.profiles set account_status = 'active' where id = 'f6000000-0000-0000-0000-000000000006';
update auth.users set email_confirmed_at = null where id = 'f6000000-0000-0000-0000-000000000006';
set local role authenticated;
select throws_ok($$select public.request_membership_renewal('Another request')$$, '42501', null, 'unverified account cannot create renewal requests');
reset role;
set local role authenticated;
select pg_temp.test_set_claims('request.jwt.claims', '{"sub":"f6000000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal1"}', true);
select is((select count(*) from public.notifications where title = 'Membership renewal requested'), 0::bigint, 'manager cannot read notice without MFA');
select pg_temp.test_set_claims('request.jwt.claims', '{"sub":"f6000000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal2"}', true);
select is((select count(*) from public.notifications where title = 'Membership renewal requested'), 1::bigint, 'manager can read notice with valid session and MFA');
select ok((public.export_my_personal_data() -> 'notifications')::text like '%Membership renewal requested%', 'authorized manager can export the notice');
reset role;
select set_config('request.jwt.claims', '{"role":"service_role"}', true);
update public.leadership_assignments set revoked_at = now() where user_id = 'f6000000-0000-0000-0000-000000000001';
set local role authenticated;
select pg_temp.test_set_claims('request.jwt.claims', '{"sub":"f6000000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal2"}', true);
select is((select count(*) from public.notifications where title = 'Membership renewal requested'), 0::bigint, 'revoked manager loses access to old notice');
select ok((public.export_my_personal_data() -> 'notifications')::text not like '%Membership renewal requested%', 'export respects revoked membership management access');
reset role;
select * from finish();
rollback;

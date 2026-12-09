begin;
\ir helpers/rbac-fixtures.inc
select plan(20);

-- Fixture accounts: 1 President, 2 Vice President, 3 Secretary, 4 Joint
-- Secretary, 5 Tech Lead, 6 member, 7 Faculty Coordinator, 8 revoked President,
-- 9 unverified President, 10 suspended President.
insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
select ('ac100000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid,
 '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
 'entry-' || n || '@example.test', '', now(), '{}', '{}', now(), now()
from generate_series(1,10) n;

insert into public.leadership_assignments (user_id, role_id)
select ('ac100000-0000-0000-0000-' || lpad(v.n::text, 12, '0'))::uuid, r.id
from (values (1,'president'), (2,'vice_president'), (3,'secretary'),
             (4,'joint_secretary'), (5,'tech_lead'), (8,'president'),
             (9,'president'), (10,'president')) v(n, role_key)
join public.roles r on r.key = v.role_key;

select pg_temp.prepare_rbac_fixture();

-- Account-state variants applied after the identity fixture has been built.
reset role;
select set_config('request.jwt.claims', '{"role":"service_role"}', true);
update public.leadership_assignments set revoked_at = now(), revoked_by = 'ac100000-0000-0000-0000-000000000001'
where user_id = 'ac100000-0000-0000-0000-000000000008' and revoked_at is null;
update auth.users set email_confirmed_at = null where id = 'ac100000-0000-0000-0000-000000000009';
update public.profiles set account_status = 'suspended' where id = 'ac100000-0000-0000-0000-000000000010';

-- 1. An ordinary member is never offered the entry point.
set local role authenticated;
select pg_temp.test_set_claims('request.jwt.claims', '{"sub":"ac100000-0000-0000-0000-000000000006","role":"authenticated","aal":"aal1"}', true);
select is(public.admin_entry_available(), false, 'member is not offered the Admin entry point');
select is(public.has_permission('admin.access'), false, 'member still cannot enter Admin');

-- 2. Faculty Coordinator keeps its zero-permission designation.
select pg_temp.test_set_claims('request.jwt.claims', '{"sub":"ac100000-0000-0000-0000-000000000007","role":"authenticated","aal":"aal2"}', true);
select is(public.admin_entry_available(), false, 'unassigned Faculty Coordinator designation is not offered');
select is(public.requires_mfa(), false, 'unsupported designation is not treated as privileged');

-- 3. Each eligible role is offered the entry point before MFA step-up.
select pg_temp.test_set_claims('request.jwt.claims', '{"sub":"ac100000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal1"}', true);
select is(public.admin_entry_available(), true, 'President is offered the entry point at AAL1');
select is(public.has_permission('admin.access'), false, 'President still needs AAL2 to enter');

select pg_temp.test_set_claims('request.jwt.claims', '{"sub":"ac100000-0000-0000-0000-000000000002","role":"authenticated","aal":"aal1"}', true);
select is(public.admin_entry_available(), true, 'Vice President is offered the entry point at AAL1');
select is(public.has_permission('admin.access'), false, 'Vice President still needs AAL2 to enter');

select pg_temp.test_set_claims('request.jwt.claims', '{"sub":"ac100000-0000-0000-0000-000000000003","role":"authenticated","aal":"aal1"}', true);
select is(public.admin_entry_available(), true, 'Secretary is offered the entry point at AAL1');
select is(public.requires_mfa(), true, 'Secretary is a privileged role requiring step-up');

select pg_temp.test_set_claims('request.jwt.claims', '{"sub":"ac100000-0000-0000-0000-000000000004","role":"authenticated","aal":"aal1"}', true);
select is(public.admin_entry_available(), true, 'Joint Secretary is offered the entry point at AAL1');

select pg_temp.test_set_claims('request.jwt.claims', '{"sub":"ac100000-0000-0000-0000-000000000005","role":"authenticated","aal":"aal1"}', true);
select is(public.admin_entry_available(), true, 'Tech Lead is offered the entry point at AAL1');

-- 4. After step-up the entry point is still offered and access is granted.
select pg_temp.test_set_claims('request.jwt.claims', '{"sub":"ac100000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal2"}', true);
select is(public.admin_entry_available(), true, 'President keeps the entry point at AAL2');
select is(public.has_permission('admin.access'), true, 'President can enter at AAL2');

-- 5. Revoked, unverified and suspended holders lose the entry point entirely.
select pg_temp.test_set_claims('request.jwt.claims', '{"sub":"ac100000-0000-0000-0000-000000000008","role":"authenticated","aal":"aal1"}', true);
select is(public.admin_entry_available(), false, 'revoked role removes the entry point');

select pg_temp.test_set_claims('request.jwt.claims', '{"sub":"ac100000-0000-0000-0000-000000000009","role":"authenticated","aal":"aal1"}', true);
select is(public.admin_entry_available(), false, 'unverified email removes the entry point');

select pg_temp.test_set_claims('request.jwt.claims', '{"sub":"ac100000-0000-0000-0000-000000000010","role":"authenticated","aal":"aal1"}', true);
select is(public.admin_entry_available(), false, 'suspended account removes the entry point');

-- 6. The same account on a non-GitHub session gets nothing, and session
--    metadata claiming a GitHub provider cannot manufacture the entry point.
reset role;
insert into auth.sessions (id, user_id, created_at, updated_at)
values ('ac200000-0000-0000-0000-000000000003', 'ac100000-0000-0000-0000-000000000003', now(), now());
set local role authenticated;
-- Set raw claims here: the shared helper forces session_id = sub, which cannot
-- express "the account is eligible but this particular session is not GitHub".
select set_config('request.jwt.claims', '{"sub":"ac100000-0000-0000-0000-000000000003","session_id":"ac200000-0000-0000-0000-000000000003","role":"authenticated","aal":"aal2","app_metadata":{"provider":"github"}}', true);
select is(public.admin_entry_available(), false, 'an email or Google session on an eligible account is not offered');
select is(public.has_permission('admin.access'), false, 'provider metadata alone cannot grant entry');

-- 7. The helper is not reachable without an authenticated session.
reset role;
set local role anon;
select set_config('request.jwt.claims', '{"role":"anon"}', true);
select throws_ok($$select public.admin_entry_available()$$, '42501', null, 'anonymous callers cannot query the entry point');

select * from finish();
rollback;

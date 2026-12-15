begin;
\ir helpers/rbac-fixtures.inc
select plan(16);

insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
select ('ee100000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid,
 '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
 'override-' || n || '@example.test', '', now(), '{}', '{}', now(), now()
from generate_series(1,4) n;

insert into public.leadership_assignments (user_id, role_id)
select ('ee100000-0000-0000-0000-' || lpad(v.n::text, 12, '0'))::uuid, r.id
from (values (1,'president'), (2,'vice_president'), (3,'faculty_coordinator')) v(n,role_key)
join public.roles r on r.key = v.role_key;
insert into public.memberships (user_id, status, started_at)
values ('ee100000-0000-0000-0000-000000000001', 'active', now());

select pg_temp.prepare_rbac_fixture();
set local role authenticated;

-- Only holders of permissions.grant may write overrides, and never their own.
select pg_temp.test_set_claims('request.jwt.claims', '{"sub":"ee100000-0000-0000-0000-000000000004","role":"authenticated","aal":"aal2"}', true);
select throws_ok($$select public.set_user_permission('ee100000-0000-0000-0000-000000000004','events.manage',true)$$, '42501', 'Permission change is not authorized', 'plain member cannot grant overrides');
select throws_ok($$select public.clear_user_permission_override('ee100000-0000-0000-0000-000000000004','events.manage')$$, '42501', 'Permission change is not authorized', 'plain member cannot clear overrides');

select pg_temp.test_set_claims('request.jwt.claims', '{"sub":"ee100000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal2"}', true);
select throws_ok($$select public.set_user_permission('ee100000-0000-0000-0000-000000000001','settings.manage',true)$$, '42501', 'Permission change is not authorized', 'president cannot grant a permission to themselves');
select throws_ok($$select public.set_user_permission('ee100000-0000-0000-0000-000000000004','not.a.permission',true)$$, '22023', 'Unknown permission', 'unknown permission keys are rejected');

-- A grant supplements the role matrix and reaches a plain member.
select lives_ok($$select public.set_user_permission('ee100000-0000-0000-0000-000000000004','events.manage',true)$$, 'president may grant an individual permission');
select pg_temp.test_set_claims('request.jwt.claims', '{"sub":"ee100000-0000-0000-0000-000000000004","role":"authenticated","aal":"aal2"}', true);
select ok(public.has_permission('events.manage'), 'explicit grant gives a member the permission');
select ok(not public.has_permission('projects.manage'), 'permissions without an override stay unavailable');
select pg_temp.test_set_claims('request.jwt.claims', '{"sub":"ee100000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal2"}', true);
select ok(
  (select count(*) from public.list_audit_logs(50, 'user_permissions')
   where target_id like 'ee100000-0000-0000-0000-000000000004:%') >= 1,
  'permission override changes are audited'
);

-- Override-granted permissions require MFA like leadership roles do.
select pg_temp.test_set_claims('request.jwt.claims', '{"sub":"ee100000-0000-0000-0000-000000000004","role":"authenticated","aal":"aal1"}', true);
select ok(not public.has_permission('events.manage') and public.requires_mfa(), 'override-granted permission requires MFA');

-- A deny revokes a role-matrix permission without changing the designation.
select pg_temp.test_set_claims('request.jwt.claims', '{"sub":"ee100000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal2"}', true);
select lives_ok($$select public.set_user_permission('ee100000-0000-0000-0000-000000000002','events.manage',false)$$, 'president may deny an individual permission');
select pg_temp.test_set_claims('request.jwt.claims', '{"sub":"ee100000-0000-0000-0000-000000000002","role":"authenticated","aal":"aal2"}', true);
select ok(not public.has_permission('events.manage') and public.has_permission('memberships.manage'), 'deny overrides the role matrix without touching the designation');

-- Faculty Coordinator access flows only through explicit grants.
select pg_temp.test_set_claims('request.jwt.claims', '{"sub":"ee100000-0000-0000-0000-000000000003","role":"authenticated","aal":"aal2"}', true);
select ok(not public.has_permission('memberships.manage'), 'faculty coordinator has no default elevated access');
select pg_temp.test_set_claims('request.jwt.claims', '{"sub":"ee100000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal2"}', true);
select lives_ok($$select public.set_user_permission('ee100000-0000-0000-0000-000000000003','memberships.manage',true)$$, 'president may grant faculty coordinator explicit access');
select pg_temp.test_set_claims('request.jwt.claims', '{"sub":"ee100000-0000-0000-0000-000000000003","role":"authenticated","aal":"aal2"}', true);
select ok(public.has_permission('memberships.manage'), 'explicit grant gives faculty coordinator the permission');

-- Clearing an override restores the role-matrix verdict and is audited.
select pg_temp.test_set_claims('request.jwt.claims', '{"sub":"ee100000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal2"}', true);
select lives_ok($$select public.clear_user_permission_override('ee100000-0000-0000-0000-000000000003','memberships.manage')$$, 'president may clear an override');
select throws_ok($$select public.clear_user_permission_override('ee100000-0000-0000-0000-000000000003','memberships.manage')$$, '22023', 'No active permission override exists for that user', 'clearing twice reports the missing override');

select * from finish();
rollback;

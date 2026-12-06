begin;
\ir helpers/rbac-fixtures.inc
select no_plan();
insert into auth.users (id, email, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
values
  ('dd000000-0000-0000-0000-000000000001', 'scope-president@example.test', now(), '{}', '{}', now(), now()),
  ('dd000000-0000-0000-0000-000000000002', 'scope-other@example.test', now(), '{}', '{}', now(), now());
insert into public.leadership_assignments (user_id, role_id)
select 'dd000000-0000-0000-0000-000000000001', id from public.roles where key = 'president';
select pg_temp.prepare_rbac_fixture();
insert into public.notifications (id, user_id, category, title, body, required_permission)
values
  ('de000000-0000-0000-0000-000000000001', 'dd000000-0000-0000-0000-000000000001', 'projects', 'Scoped notice', 'Private review activity', 'projects.manage'),
  ('de000000-0000-0000-0000-000000000002', 'dd000000-0000-0000-0000-000000000001', 'membership', 'Personal notice', 'Own activity', null),
  ('de000000-0000-0000-0000-000000000003', 'dd000000-0000-0000-0000-000000000002', 'projects', 'Other notice', 'Other user', null);

set local role authenticated;
select pg_temp.test_set_claims('request.jwt.claims', '{"sub":"dd000000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal1"}', true);
select is((select count(*) from public.notifications where title = 'Scoped notice'), 0::bigint, 'scoped notice requires MFA');
select is((select count(*) from public.notifications where title = 'Personal notice'), 1::bigint, 'personal notices remain visible without staff permission');
select pg_temp.test_set_claims('request.jwt.claims', '{"sub":"dd000000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal2"}', true);
select is((select count(*) from public.notifications where title = 'Scoped notice'), 1::bigint, 'authorized president sees scoped notice');
select is((select count(*) from public.notifications where title = 'Other notice'), 0::bigint, 'permission scope does not bypass notification ownership');
select lives_ok($$update public.notifications set read_at = now() where title = 'Scoped notice'$$, 'authorized recipient can mark the scoped notice read');
reset role;
select set_config('request.jwt.claims', '{"role":"service_role"}', true);
update public.leadership_assignments set revoked_at = now() where user_id = 'dd000000-0000-0000-0000-000000000001';
set local role authenticated;
select pg_temp.test_set_claims('request.jwt.claims', '{"sub":"dd000000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal2"}', true);
select is((select count(*) from public.notifications where title = 'Scoped notice'), 0::bigint, 'revoked role cannot read old staff notices');
select is((select count(*) from public.notifications where title = 'Personal notice'), 1::bigint, 'revoked role still sees own personal notices');
with changed as (update public.notifications set read_at = null where id = 'de000000-0000-0000-0000-000000000001' returning id) select is((select count(*) from changed), 0::bigint, 'revoked role cannot update a hidden staff notice');
reset role;
select * from finish();
rollback;

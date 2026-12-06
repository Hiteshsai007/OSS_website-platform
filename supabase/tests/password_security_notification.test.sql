begin;
select no_plan();
insert into auth.users (id, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at) values
  ('f1000000-0000-0000-0000-000000000001', 'password-notice-owner@example.test', crypt('old-test-password', gen_salt('bf')), now(), '{}', '{}', now(), now()),
  ('f1000000-0000-0000-0000-000000000002', 'password-notice-other@example.test', crypt('other-test-password', gen_salt('bf')), now(), '{}', '{}', now(), now()),
  ('f1000000-0000-0000-0000-000000000003', 'password-notice-unverified@example.test', null, null, '{}', '{}', now(), now());
select is((select count(*) from public.notifications where title = 'Account password changed'), 0::bigint, 'account creation does not generate a password notice');
select ok(not has_function_privilege('authenticated', 'public.notify_auth_password_update()', 'EXECUTE'), 'clients cannot invoke the security trigger');
select ok(not has_table_privilege('authenticated', 'auth.audit_log_entries', 'INSERT'), 'clients cannot forge Auth audit events');
update auth.users set encrypted_password = crypt('rehash-test-password', gen_salt('bf')) where id = 'f1000000-0000-0000-0000-000000000001';
select is((select count(*) from public.notifications where title = 'Account password changed'), 0::bigint, 'a raw hash update alone does not generate a false password-change alert');
insert into auth.audit_log_entries (id, payload, created_at, ip_address) values
  (gen_random_uuid(), '{"action":"login","actor_id":"f1000000-0000-0000-0000-000000000001"}', now(), ''),
  (gen_random_uuid(), '{"action":"user_modified","actor_id":"f1000000-0000-0000-0000-000000000001"}', now(), ''),
  (gen_random_uuid(), '{"action":"user_updated_password","actor_id":"not-a-uuid"}', now(), ''),
  (gen_random_uuid(), '{"action":"user_updated_password","actor_id":"f1000000-0000-0000-0000-000000000099"}', now(), '');
select is((select count(*) from public.notifications where title = 'Account password changed'), 0::bigint, 'unrelated and malformed Auth events do not produce notices');

set local role supabase_auth_admin;
select lives_ok($$insert into auth.audit_log_entries (id, payload, created_at, ip_address) values (gen_random_uuid(), '{"action":"user_updated_password","actor_id":"f1000000-0000-0000-0000-000000000001","actor_username":"password-notice-owner@example.test"}', now(), '')$$, 'Auth can create its explicit password event and notice transactionally');
reset role;
select is((select count(*) from public.notifications where title = 'Account password changed'), 1::bigint, 'one password event creates exactly one notice');
select is((select priority from public.notifications where title = 'Account password changed'), 'critical', 'password-change notice is explicitly critical');
select is((select category from public.notifications where title = 'Account password changed'), 'security', 'password-change notice is a security notice');
select ok(not exists (select 1 from public.notifications where title = 'Account password changed' and (body like '%old-test-password%' or body like '%rehash-test-password%' or body like '%password-notice-owner@example.test%')), 'notice does not include credentials or email');
select throws_ok($$update public.notification_preferences set in_app_enabled = false where user_id = 'f1000000-0000-0000-0000-000000000001' and category = 'security'$$, '23514', null, 'security in-app preference cannot be disabled');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"f1000000-0000-0000-0000-000000000002","role":"authenticated","aal":"aal1"}', true);
select is((select count(*) from public.notifications where title = 'Account password changed'), 0::bigint, 'other accounts cannot read the security notice');
select set_config('request.jwt.claims', '{"sub":"f1000000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal1"}', true);
select is((select count(*) from public.notifications where title = 'Account password changed' and priority = 'critical'), 1::bigint, 'affected account can read its own critical notice');
reset role;

savepoint failed_change;
insert into auth.audit_log_entries (id, payload, created_at, ip_address) values (gen_random_uuid(), '{"action":"user_updated_password","actor_id":"f1000000-0000-0000-0000-000000000001"}', now(), '');
rollback to savepoint failed_change;
select is((select count(*) from public.notifications where title = 'Account password changed'), 1::bigint, 'rolling back an Auth event also rolls back its notice');
insert into auth.audit_log_entries (id, payload, created_at, ip_address) values (gen_random_uuid(), '{"action":"user_updated_password","actor_id":"f1000000-0000-0000-0000-000000000003"}', now(), '');
select is((select count(*) from public.notifications where user_id = 'f1000000-0000-0000-0000-000000000003' and title = 'Account password changed'), 1::bigint, 'an unverified account retains a notice until it can sign in');
select * from finish();
rollback;

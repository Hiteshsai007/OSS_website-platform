begin;
\ir helpers/rbac-fixtures.inc
select no_plan();
insert into auth.users (id, email, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at) values
  ('f3000000-0000-0000-0000-000000000001', 'export-scoped-president@example.test', now(), '{}', '{}', now(), now()),
  ('f3000000-0000-0000-0000-000000000002', 'export-scoped-other@example.test', now(), '{}', '{}', now(), now());
insert into public.leadership_assignments (user_id, role_id) select 'f3000000-0000-0000-0000-000000000001', id from public.roles where key = 'president';
select pg_temp.prepare_rbac_fixture();
insert into public.notification_outreach_consent (user_id, public_events, public_announcements, membership_opportunities) values
  ('f3000000-0000-0000-0000-000000000001', true, false, false),
  ('f3000000-0000-0000-0000-000000000002', false, true, true);
insert into public.notifications (user_id, category, title, body, required_permission, required_role, priority) values
  ('f3000000-0000-0000-0000-000000000001', 'projects', 'Export scoped project', 'Only project reviewers', 'projects.manage', null, 'important'),
  ('f3000000-0000-0000-0000-000000000001', 'events', 'Export president digest', 'Only presidents', 'events.manage', 'president', 'informational'),
  ('f3000000-0000-0000-0000-000000000001', 'security', 'Export personal', 'Own activity', null, null, 'critical'),
  ('f3000000-0000-0000-0000-000000000002', 'security', 'Other user secret', 'Another account only', null, null, 'critical');
select ok(not has_function_privilege('authenticated', 'public.export_my_personal_data_unscoped_internal()', 'EXECUTE'), 'unfiltered legacy export is not directly callable');
select ok(not has_function_privilege('anon', 'public.export_my_personal_data()', 'EXECUTE'), 'anonymous users cannot call the wrapped export');
set local role authenticated;
select pg_temp.test_set_claims('request.jwt.claims', '{"sub":"f3000000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal1"}', true);
select ok(public.export_my_personal_data()::text not like '%Export scoped project%' and public.export_my_personal_data()::text not like '%Export president digest%', 'export does not bypass MFA required for scoped notices');
select ok(public.export_my_personal_data()::text like '%Export personal%', 'ordinary personal notices remain exportable');
select is(public.export_my_personal_data() -> 'notification_outreach_consent' ->> 'public_events', 'true', 'export includes own outreach consent');
select is(public.export_my_personal_data() -> 'notification_outreach_consent' ->> 'membership_opportunities', 'false', 'export excludes another account consent');
select ok(public.export_my_personal_data()::text not like '%Other user secret%', 'export excludes another account notifications');
select ok(public.export_my_personal_data()::text like '%"priority": "critical"%', 'export includes explicit notification priority');
select pg_temp.test_set_claims('request.jwt.claims', '{"sub":"f3000000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal2"}', true);
select ok(public.export_my_personal_data()::text like '%Export scoped project%' and public.export_my_personal_data()::text like '%Export president digest%', 'authorized president can export both scoped notices');
reset role;
select set_config('request.jwt.claims', '{"role":"service_role"}', true);
update public.leadership_assignments set revoked_at = now() where user_id = 'f3000000-0000-0000-0000-000000000001';
insert into public.leadership_assignments (user_id, role_id) select 'f3000000-0000-0000-0000-000000000001', id from public.roles where key = 'vice_president';
select pg_temp.prepare_rbac_fixture();
set local role authenticated;
select pg_temp.test_set_claims('request.jwt.claims', '{"sub":"f3000000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal2"}', true);
select ok(public.export_my_personal_data()::text like '%Export scoped project%' and public.export_my_personal_data()::text not like '%Export president digest%', 'demotion hides president-only notices despite retained project and event permissions');
reset role;
select set_config('request.jwt.claims', '{"role":"service_role"}', true);
update public.leadership_assignments set revoked_at = now() where user_id = 'f3000000-0000-0000-0000-000000000001' and revoked_at is null;
set local role authenticated;
select pg_temp.test_set_claims('request.jwt.claims', '{"sub":"f3000000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal2"}', true);
select ok(public.export_my_personal_data()::text not like '%Export scoped project%' and public.export_my_personal_data()::text not like '%Export president digest%' and public.export_my_personal_data()::text like '%Export personal%', 'revoked staff access hides old scoped notices but retains personal data');
reset role;
delete from public.notification_outreach_consent where user_id = 'f3000000-0000-0000-0000-000000000002';
set local role authenticated;
select pg_temp.test_set_claims('request.jwt.claims', '{"sub":"f3000000-0000-0000-0000-000000000002","role":"authenticated","aal":"aal1"}', true);
select is(public.export_my_personal_data() -> 'notification_outreach_consent' ->> 'saved', 'false', 'missing consent row is explicitly represented as unsaved');
select is(public.export_my_personal_data() -> 'notification_outreach_consent' ->> 'public_events', 'false', 'missing consent remains opted out in export');
reset role;
select * from finish();
rollback;

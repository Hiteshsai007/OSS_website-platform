begin;
\ir helpers/rbac-fixtures.inc
select no_plan();
insert into auth.users (id, email, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
values
  ('df000000-0000-0000-0000-000000000001', 'digest-president@example.test', now(), '{}', '{}', now(), now()),
  ('df000000-0000-0000-0000-000000000002', 'digest-applicant@example.test', now(), '{}', '{}', now(), now()),
  ('df000000-0000-0000-0000-000000000003', 'digest-another@example.test', now(), '{}', '{}', now(), now()),
  ('df000000-0000-0000-0000-000000000004', 'digest-opted-out@example.test', now(), '{}', '{}', now(), now());
insert into public.leadership_assignments (user_id, role_id)
select t.user_id::uuid, r.id from (values ('df000000-0000-0000-0000-000000000001'), ('df000000-0000-0000-0000-000000000004')) t(user_id) join public.roles r on r.key = 'president';
select pg_temp.prepare_rbac_fixture();
insert into public.notification_preferences (user_id, category, in_app_enabled) values ('df000000-0000-0000-0000-000000000004', 'events', false) on conflict (user_id, category) do update set in_app_enabled = false;
insert into public.events (id, slug, title, summary, starts_at, ends_at, status)
values ('d1000000-0000-0000-0000-000000000001', 'digest-event', 'Event', 'Summary', now() + interval '10 days', now() + interval '11 days', 'published');
select is((select collection_enabled from public.president_event_digest_settings), false, 'digest collection defaults to disabled');
set local role authenticated;
select throws_ok($$select * from public.president_event_digest_settings$$, '42501', null, 'ordinary users cannot access collection settings');
reset role;
insert into public.event_registrations (id, event_id, user_id, status)
values ('d2000000-0000-0000-0000-000000000004', 'd1000000-0000-0000-0000-000000000001', 'df000000-0000-0000-0000-000000000002', 'registered');
select is((select count(*) from public.president_event_digest_receipts), 0::bigint, 'no receipt is collected while disabled');
delete from public.event_registrations where id = 'd2000000-0000-0000-0000-000000000004';
set local role service_role;
update public.president_event_digest_settings set collection_enabled = true where singleton;
reset role;
insert into public.event_registrations (id, event_id, user_id, status)
values
  ('d2000000-0000-0000-0000-000000000001', 'd1000000-0000-0000-0000-000000000001', 'df000000-0000-0000-0000-000000000002', 'registered'),
  ('d2000000-0000-0000-0000-000000000002', 'd1000000-0000-0000-0000-000000000001', 'df000000-0000-0000-0000-000000000003', 'pending_approval'),
  ('d2000000-0000-0000-0000-000000000003', 'd1000000-0000-0000-0000-000000000001', 'df000000-0000-0000-0000-000000000001', 'registered');
select is((select count(*) from public.president_event_digest_receipts), 2::bigint, 'two external registrations queued, own registration excluded');
select is((select count(*) from public.president_event_digest_receipts where recipient_id = 'df000000-0000-0000-0000-000000000004'), 0::bigint, 'opted-out president receives no queued events');
select is((select digest_day from public.president_event_digest_receipts limit 1), ((clock_timestamp() at time zone 'Asia/Kolkata' - interval '18 hours')::date + 1), 'registration falls in the next 18:00 IST bucket');
update public.event_registrations set status = 'approved' where id = 'd2000000-0000-0000-0000-000000000002';
select is((select count(*) from public.president_event_digest_receipts), 2::bigint, 'approval of existing registration is not counted as another registration');
set local role authenticated;
select pg_temp.test_set_claims('request.jwt.claims', '{"sub":"df000000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal2"}', true);
select throws_ok($$select * from public.president_event_digest_receipts$$, '42501', null, 'staff cannot access private digest queue');
select throws_ok($$select public.process_president_event_digests()$$, '42501', null, 'staff cannot invoke service digest processor');
reset role;
-- Force one completed local day without depending on the CI clock. The other
-- receipt stays in the future bucket until the next scenario.
update public.president_event_digest_receipts set digest_day = (clock_timestamp() at time zone 'Asia/Kolkata')::date - 1
where registration_id = 'd2000000-0000-0000-0000-000000000001';
set local role service_role;
select set_config('request.jwt.claims', '{"role":"service_role"}', true);
select is(public.process_president_event_digests(), 1, 'due registration creates one in-app digest');
select is(public.process_president_event_digests(), 0, 'retry is idempotent');
reset role;
select is((select count(*) from public.notifications where title = 'Daily event registration summary'), 1::bigint, 'one digest notification is stored');
select is((select priority from public.notifications where title = 'Daily event registration summary'), 'informational', 'routine event digest is informational');
select is((select count(*) from public.president_event_digest_receipts where processed_at is null), 1::bigint, 'future bucket remains queued');
-- A receipt committed after the initial processor's snapshot must be included
-- in the same summary on retry, without a second inbox row.
update public.notifications set read_at = now() where title = 'Daily event registration summary';
insert into public.president_event_digest_receipts (recipient_id, registration_id, digest_day)
values ('df000000-0000-0000-0000-000000000001', 'd2000000-0000-0000-0000-000000000004', (clock_timestamp() at time zone 'Asia/Kolkata')::date - 1);
set local role service_role;
select set_config('request.jwt.claims', '{"role":"service_role"}', true);
select is(public.process_president_event_digests(), 0, 'late receipt updates the existing digest rather than creating another');
select is(public.process_president_event_digests(), 0, 'retry after late receipt remains idempotent');
reset role;
select is((select registration_count from public.president_event_digest_runs), 2::bigint, 'late receipt increases the stored count exactly once');
select is((select count(*) from public.notifications where title = 'Daily event registration summary' and body like '2 event registration activity%' and read_at is null), 1::bigint, 'late update corrects the existing digest and makes it unread');
select is((select count(*) from public.president_event_digest_receipts where processed_at is null), 1::bigint, 'only the future receipt remains pending after retry');

-- An opted-out recipient's late item must be discarded, not replayed after opt-in.
insert into public.president_event_digest_receipts (recipient_id, registration_id, digest_day)
values ('df000000-0000-0000-0000-000000000001', 'd2000000-0000-0000-0000-000000000005', (clock_timestamp() at time zone 'Asia/Kolkata')::date - 1);
update public.notification_preferences set in_app_enabled = false where user_id = 'df000000-0000-0000-0000-000000000001' and category = 'events';
set local role service_role;
select is(public.process_president_event_digests(), 0, 'late receipt is discarded when recipient opts out');
reset role;
update public.notification_preferences set in_app_enabled = true where user_id = 'df000000-0000-0000-0000-000000000001' and category = 'events';
set local role service_role;
select is(public.process_president_event_digests(), 0, 'opted-out receipt is not replayed after opting back in');
reset role;
select is((select registration_count from public.president_event_digest_runs), 2::bigint, 'opted-out late receipt does not alter the digest count');
-- Both permissions used by the read policies are required prospectively and at
-- processing time; a role name alone cannot authorize an unseen notice.
select ok(not has_function_privilege('authenticated', 'public.president_event_digest_eligible(uuid)', 'EXECUTE'), 'recipient eligibility helper is private');
create temporary table digest_test_event_grant as
select rp.* from public.role_permissions rp join public.roles r on r.id = rp.role_id
join public.permissions p on p.id = rp.permission_id where r.key = 'president' and p.key = 'events.manage';
delete from public.role_permissions where (role_id, permission_id) in (select role_id, permission_id from digest_test_event_grant);
insert into public.events (id, slug, title, summary, starts_at, ends_at, status)
values ('d1000000-0000-0000-0000-000000000002', 'digest-permission-event', 'Event', 'Summary', now() + interval '10 days', now() + interval '11 days', 'published');
insert into public.event_registrations (id, event_id, user_id, status)
values ('d2000000-0000-0000-0000-000000000007', 'd1000000-0000-0000-0000-000000000002', 'df000000-0000-0000-0000-000000000002', 'registered');
select is((select count(*) from public.president_event_digest_receipts where registration_id = 'd2000000-0000-0000-0000-000000000007'), 0::bigint, 'no digest receipt is queued without events.manage');
insert into public.president_event_digest_receipts (recipient_id, registration_id, digest_day)
values ('df000000-0000-0000-0000-000000000001', 'd2000000-0000-0000-0000-000000000008', (clock_timestamp() at time zone 'Asia/Kolkata')::date - 1);
set local role service_role;
select is(public.process_president_event_digests(), 0, 'a queued receipt is discarded if events.manage was revoked');
reset role;
insert into public.role_permissions select * from digest_test_event_grant;
select is((select registration_count from public.president_event_digest_runs), 2::bigint, 'permission-ineligible receipt does not change the summary');
create temporary table digest_test_admin_grant as
select rp.* from public.role_permissions rp join public.roles r on r.id = rp.role_id
join public.permissions p on p.id = rp.permission_id where r.key = 'president' and p.key = 'admin.access';
delete from public.role_permissions where (role_id, permission_id) in (select role_id, permission_id from digest_test_admin_grant);
select ok(not public.president_event_digest_eligible('df000000-0000-0000-0000-000000000001'), 'admin.access is required for prospective eligibility');
insert into public.role_permissions select * from digest_test_admin_grant;
set local role authenticated;
select pg_temp.test_set_claims('request.jwt.claims', '{"sub":"df000000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal2"}', true);
select is((select count(*) from public.notifications where title = 'Daily event registration summary'), 1::bigint, 'authorized president sees digest');
reset role;
select set_config('request.jwt.claims', '{"role":"service_role"}', true);
update public.president_event_digest_receipts set digest_day = (clock_timestamp() at time zone 'Asia/Kolkata')::date - 2 where processed_at is null;
update public.leadership_assignments set revoked_at = now() where user_id = 'df000000-0000-0000-0000-000000000001';
insert into public.leadership_assignments (user_id, role_id)
select 'df000000-0000-0000-0000-000000000001', id from public.roles where key = 'vice_president';
select pg_temp.prepare_rbac_fixture();
set local role service_role;
select is(public.process_president_event_digests(), 0, 'demoted recipient does not receive queued digest');
reset role;
set local role authenticated;
select pg_temp.test_set_claims('request.jwt.claims', '{"sub":"df000000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal2"}', true);
select ok(public.has_permission('events.manage'), 'vice president still has general event-management permission');
select is((select count(*) from public.notifications where title = 'Daily event registration summary'), 0::bigint, 'president-only digest is hidden after demotion despite events permission');
reset role;
select is((select count(*) from public.president_event_digest_receipts where processed_at is null), 0::bigint, 'ineligible queued events are discarded, not replayed later');
-- Deleted summaries must not be recreated by a later commit.
select set_config('request.jwt.claims', '{"role":"service_role"}', true);
update public.leadership_assignments set revoked_at = now() where user_id = 'df000000-0000-0000-0000-000000000001' and revoked_at is null;
insert into public.leadership_assignments (user_id, role_id)
select 'df000000-0000-0000-0000-000000000001', id from public.roles where key = 'president';
select pg_temp.prepare_rbac_fixture();
delete from public.notifications where title = 'Daily event registration summary';
insert into public.president_event_digest_receipts (recipient_id, registration_id, digest_day)
values ('df000000-0000-0000-0000-000000000001', 'd2000000-0000-0000-0000-000000000006', (clock_timestamp() at time zone 'Asia/Kolkata')::date - 1);
set local role service_role;
select set_config('request.jwt.claims', '{"role":"service_role"}', true);
select is(public.process_president_event_digests(), 0, 'late receipt does not resurrect a deleted digest');
reset role;
select is((select count(*) from public.notifications where title = 'Daily event registration summary'), 0::bigint, 'deleted digest remains deleted');
insert into public.president_event_digest_receipts (recipient_id, registration_id, digest_day)
values ('df000000-0000-0000-0000-000000000001', 'd2000000-0000-0000-0000-000000000099', current_date);
set local role service_role;
update public.president_event_digest_settings set collection_enabled = false where singleton;
select throws_ok($$select public.process_president_event_digests()$$, '55000', null, 'processor reports disabled collection rather than silently succeeding');
reset role;
select is((select count(*) from public.president_event_digest_receipts), 0::bigint, 'disabling collection removes stored receipts');
select * from finish();
rollback;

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
select is((select count(*) from public.president_event_digest_receipts where processed_at is null), 1::bigint, 'future bucket remains queued');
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
select * from finish();
rollback;

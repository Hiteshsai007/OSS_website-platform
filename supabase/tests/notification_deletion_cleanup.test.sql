begin;
select no_plan();
insert into auth.users (id, email, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at) values
  ('f5000000-0000-0000-0000-000000000001', 'delete-notification-one@example.test', now(), '{}', '{}', now(), now()),
  ('f5000000-0000-0000-0000-000000000002', 'delete-notification-two@example.test', now(), '{}', '{}', now(), now()),
  ('f5000000-0000-0000-0000-000000000003', 'delete-notification-three@example.test', now(), '{}', '{}', now(), now());
insert into public.notification_outreach_consent (user_id, public_events) values
  ('f5000000-0000-0000-0000-000000000001', true),
  ('f5000000-0000-0000-0000-000000000002', true),
  ('f5000000-0000-0000-0000-000000000003', true);
insert into public.events (id, slug, title, summary, starts_at, ends_at, status)
values ('f6000000-0000-0000-0000-000000000001', 'notification-delete-test', 'Event', 'Summary', now() + interval '10 days', now() + interval '11 days', 'published');
insert into public.event_registrations (id, event_id, user_id, status) values
  ('f7000000-0000-0000-0000-000000000001', 'f6000000-0000-0000-0000-000000000001', 'f5000000-0000-0000-0000-000000000001', 'registered'),
  ('f7000000-0000-0000-0000-000000000002', 'f6000000-0000-0000-0000-000000000001', 'f5000000-0000-0000-0000-000000000002', 'registered'),
  ('f7000000-0000-0000-0000-000000000003', 'f6000000-0000-0000-0000-000000000001', 'f5000000-0000-0000-0000-000000000003', 'registered');
insert into public.president_event_digest_receipts (recipient_id, registration_id, digest_day) values
  ('f5000000-0000-0000-0000-000000000001', 'f7000000-0000-0000-0000-000000000002', current_date),
  ('f5000000-0000-0000-0000-000000000002', 'f7000000-0000-0000-0000-000000000001', current_date),
  ('f5000000-0000-0000-0000-000000000002', 'f7000000-0000-0000-0000-000000000003', current_date),
  ('f5000000-0000-0000-0000-000000000003', 'f7000000-0000-0000-0000-000000000002', current_date);
insert into public.president_event_digest_runs (recipient_id, digest_day, registration_count) values
  ('f5000000-0000-0000-0000-000000000001', current_date, 1),
  ('f5000000-0000-0000-0000-000000000002', current_date, 1);
select ok(not has_function_privilege('authenticated', 'public.purge_deleted_account_notification_metadata()', 'EXECUTE'), 'cleanup trigger is not client-callable');
update public.profiles set account_status = 'suspended' where id = 'f5000000-0000-0000-0000-000000000001';
select is((select count(*) from public.notification_outreach_consent where user_id = 'f5000000-0000-0000-0000-000000000001'), 1::bigint, 'suspension alone does not erase user choices');
savepoint deletion_rolled_back;
update public.profiles set account_status = 'deleted' where id = 'f5000000-0000-0000-0000-000000000001';
rollback to savepoint deletion_rolled_back;
select is((select count(*) from public.notification_outreach_consent where user_id = 'f5000000-0000-0000-0000-000000000001'), 1::bigint, 'rolled-back deletion preserves consent');
select is((select count(*) from public.president_event_digest_receipts), 4::bigint, 'rolled-back deletion preserves receipts');
update public.profiles set account_status = 'deleted' where id = 'f5000000-0000-0000-0000-000000000001';
select is((select count(*) from public.notification_outreach_consent where user_id = 'f5000000-0000-0000-0000-000000000001'), 0::bigint, 'soft-deletion removes outreach choices even while Auth row remains');
select is((select count(*) from auth.users where id = 'f5000000-0000-0000-0000-000000000001'), 1::bigint, 'soft-deletion test retains the Auth row');
select is((select count(*) from public.president_event_digest_receipts where recipient_id = 'f5000000-0000-0000-0000-000000000001' or registration_id = 'f7000000-0000-0000-0000-000000000001'), 0::bigint, 'soft-deletion removes receipts about and for the account');
select is((select count(*) from public.president_event_digest_runs where recipient_id = 'f5000000-0000-0000-0000-000000000001'), 0::bigint, 'soft-deletion removes recipient digest runs');
select is((select count(*) from public.president_event_digest_receipts), 2::bigint, 'unrelated receipts are preserved');
select is((select count(*) from public.president_event_digest_runs), 1::bigint, 'unrelated digest runs are preserved');
select is((select count(*) from public.notification_outreach_consent), 2::bigint, 'unrelated consent is preserved');

delete from auth.users where id = 'f5000000-0000-0000-0000-000000000003';
select is((select count(*) from public.president_event_digest_receipts where recipient_id = 'f5000000-0000-0000-0000-000000000003' or registration_id = 'f7000000-0000-0000-0000-000000000003'), 0::bigint, 'hard deletion also removes recipient and registrant receipts');
select is((select count(*) from public.notification_outreach_consent where user_id = 'f5000000-0000-0000-0000-000000000003'), 0::bigint, 'hard deletion removes consent');
select is((select count(*) from public.notification_outreach_consent where user_id = 'f5000000-0000-0000-0000-000000000002'), 1::bigint, 'hard deletion does not erase other users consent');
select * from finish();
rollback;

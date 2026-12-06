begin;
select no_plan();
insert into auth.users (id, email, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
values ('f8000000-0000-0000-0000-000000000001', 'outbox-owner@example.test', now(), '{}', '{}', now(), now()),
       ('f8000000-0000-0000-0000-000000000002', 'outbox-unverified@example.test', null, '{}', '{}', now(), now());
select is((select collection_enabled from public.password_security_email_settings), false, 'email collection defaults to off');
insert into auth.audit_log_entries (id, payload, created_at, ip_address) values
  ('f9000000-0000-0000-0000-000000000001', '{"action":"user_updated_password","actor_id":"f8000000-0000-0000-0000-000000000001"}', now(), '');
select is((select count(*) from public.password_security_email_outbox), 0::bigint, 'disabled collection stores no email jobs');
set local role authenticated;
select throws_ok($$select * from public.password_security_email_outbox$$, '42501', null, 'users cannot access private email outbox');
select throws_ok($$select public.claim_password_security_emails()$$, '42501', null, 'users cannot claim security email jobs');
reset role;
set local role service_role;
update public.password_security_email_settings set collection_enabled = true where singleton;
reset role;
insert into auth.audit_log_entries (id, payload, created_at, ip_address) values
  ('f9000000-0000-0000-0000-000000000002', '{"action":"login","actor_id":"f8000000-0000-0000-0000-000000000001"}', now(), ''),
  ('f9000000-0000-0000-0000-000000000003', '{"action":"user_updated_password","actor_id":"bad"}', now(), ''),
  ('f9000000-0000-0000-0000-000000000004', '{"action":"user_updated_password","actor_id":"f8000000-0000-0000-0000-000000000001"}', now(), ''),
  ('f9000000-0000-0000-0000-000000000005', '{"action":"user_updated_password","actor_id":"f8000000-0000-0000-0000-000000000002"}', now(), '');
select is((select count(*) from public.password_security_email_outbox), 2::bigint, 'only well-formed password events are queued');
create temp table leases (job_id uuid, token uuid);
grant select, insert, delete on leases to service_role;
set local role service_role;
select set_config('request.jwt.claims', '{"role":"service_role"}', true);
insert into leases select * from public.claim_password_security_emails();
select is((select count(*) from leases), 2::bigint, 'both jobs claimed');
select is((select count(*) from public.claim_password_security_emails()), 0::bigint, 'leased jobs are not claimed twice');
reset role;
select is((select count(*) from leases l cross join lateral public.prepare_security_email_recipient(l.job_id, l.token) p), 1::bigint, 'only verified address is available to worker');
select is((select count(*) from leases l cross join lateral public.prepare_security_email_recipient(l.job_id, gen_random_uuid()) p), 0::bigint, 'wrong lease token cannot access address');
create temp table accepted_jobs as select l.job_id from leases l cross join lateral public.prepare_security_email_recipient(l.job_id, l.token);
grant select on accepted_jobs to service_role;
set local role service_role;
select is((select result from accepted_jobs j join leases l using (job_id) cross join lateral public.begin_password_security_email_attempt(l.job_id, l.token, repeat('a', 64))), 'ready', 'provider attempt records stable fingerprint before sending');
select ok((select public.finish_password_security_email(l.job_id, l.token, true, null) from leases l join public.prepare_security_email_recipient(l.job_id, l.token) p on true), 'provider acceptance recorded');
select ok((select public.finish_password_security_email(l.job_id, l.token, false, 'unavailable_recipient') from leases l where l.job_id <> (select job_id from accepted_jobs)), 'missing recipient scheduled for retry');
reset role;
select is((select count(*) from public.password_security_email_outbox where state = 'accepted'), 1::bigint, 'one job accepted');
select is((select count(*) from public.password_security_email_outbox where state = 'pending' and failure_code = 'unavailable_recipient' and next_attempt_at > clock_timestamp()), 1::bigint, 'missing recipient retried later');
select is((select count(*) from public.password_security_email_outbox where state = 'leased'), 0::bigint, 'leases cleared after completion');
update public.profiles set account_status = 'deleted' where id = 'f8000000-0000-0000-0000-000000000001';
select is((select count(*) from public.password_security_email_outbox), 1::bigint, 'soft deletion removes email metadata');
delete from public.notifications where user_id = 'f8000000-0000-0000-0000-000000000001';
insert into auth.audit_log_entries (id, payload, created_at, ip_address) values
  ('f9000000-0000-0000-0000-000000000006', '{"action":"user_updated_password","actor_id":"f8000000-0000-0000-0000-000000000001"}', now(), '');
select is((select count(*) from public.password_security_email_outbox where user_id = 'f8000000-0000-0000-0000-000000000001'), 0::bigint, 'deleted account cannot receive a late email job');
select is((select count(*) from public.notifications where user_id = 'f8000000-0000-0000-0000-000000000001'), 0::bigint, 'deleted account cannot receive a late in-app notice');
set local role service_role;
update public.password_security_email_settings set collection_enabled = false where singleton;
select throws_ok($$select * from public.claim_password_security_emails()$$, '55000', null, 'disabled worker cannot claim jobs');
reset role;
select is((select count(*) from public.password_security_email_outbox), 1::bigint, 'disabling collection preserves undelivered jobs');
-- Bring the pending job due; a pause should invalidate its outstanding lease
-- while preserving it for later resumption.
update public.password_security_email_outbox set next_attempt_at = now() - interval '1 second';
set local role service_role;
update public.password_security_email_settings set collection_enabled = true where singleton;
delete from leases;
insert into leases select * from public.claim_password_security_emails();
update public.password_security_email_settings set collection_enabled = false where singleton;
select is((select count(*) from leases l cross join lateral public.prepare_security_email_recipient(l.job_id, l.token)), 0::bigint, 'pausing revokes existing leases');
reset role;
select is((select count(*) from public.password_security_email_outbox where state = 'pending'), 1::bigint, 'paused lease returns to pending');
-- A pause can revoke the final lease: it must never become attempt 11.
update public.password_security_email_outbox set attempts = 10 where state = 'pending';
set local role service_role;
update public.password_security_email_settings set collection_enabled = true where singleton;
select is((select count(*) from public.claim_password_security_emails()), 0::bigint, 'exhausted pending job is not leased again');
reset role;
select is((select state from public.password_security_email_outbox), 'failed', 'exhausted pending job becomes visible as failed');
-- Start a fresh retry cycle to continue testing other recovery paths.
set local role service_role;
select ok(public.retry_failed_password_security_email((select job_id from leases limit 1), true), 'operator can recover exhausted job');
reset role;
-- Retry fingerprint changes and expired windows need human review, not an
-- automatic request that may duplicate an earlier provider acceptance.
set local role service_role;
update public.password_security_email_settings set collection_enabled = true where singleton;
delete from leases;
insert into leases select * from public.claim_password_security_emails();
select is((select result from leases l cross join lateral public.begin_password_security_email_attempt(l.job_id, l.token, repeat('a', 64))), 'ready', 'first attempt begins');
select is((select result from leases l cross join lateral public.begin_password_security_email_attempt(l.job_id, l.token, repeat('b', 64))), 'needs_review', 'changed payload is not sent automatically');
select throws_ok($$select public.retry_failed_password_security_email((select job_id from leases limit 1), false)$$, '22023', null, 'manual retry requires acknowledgement of duplicate risk');
select ok((select public.retry_failed_password_security_email(l.job_id, true) from leases l), 'trusted operator can requeue a failed job');
reset role;
select is((select count(*) from public.audit_logs where action = 'password_security_email.retry_requested'), 2::bigint, 'manual retry is audited');
select is((select send_generation from public.password_security_email_outbox), 2, 'manual retry uses a new provider key generation');
set local role service_role;
delete from leases;
insert into leases select * from public.claim_password_security_emails();
select is((select result from leases l cross join lateral public.begin_password_security_email_attempt(l.job_id, l.token, repeat('c', 64))), 'ready', 'requeued job starts its new attempt');
reset role;
update public.password_security_email_outbox set first_attempt_at = now() - interval '24 hours';
set local role service_role;
select is((select result from leases l cross join lateral public.begin_password_security_email_attempt(l.job_id, l.token, repeat('c', 64))), 'needs_review', 'expired idempotency window prevents resend');
reset role;
select is((select failure_code from public.password_security_email_outbox), 'retry_window_expired', 'expired job remains visible for investigation');
set local role authenticated;
select throws_ok($$select public.retry_failed_password_security_email(gen_random_uuid(), true)$$, '42501', null, 'ordinary users cannot requeue security email');
reset role;
select * from finish();
rollback;

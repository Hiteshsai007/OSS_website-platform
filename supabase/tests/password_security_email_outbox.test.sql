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
grant select, insert on leases to service_role;
set local role service_role;
select set_config('request.jwt.claims', '{"role":"service_role"}', true);
insert into leases select * from public.claim_password_security_emails();
select is((select count(*) from leases), 2::bigint, 'both jobs claimed');
select is((select count(*) from public.claim_password_security_emails()), 0::bigint, 'leased jobs are not claimed twice');
reset role;
select is((select count(*) from leases l cross join lateral public.prepare_password_security_email(l.job_id, l.token) p), 1::bigint, 'only verified address is available to worker');
select is((select count(*) from leases l cross join lateral public.prepare_password_security_email(l.job_id, gen_random_uuid()) p), 0::bigint, 'wrong lease token cannot access address');
create temp table accepted_jobs as select l.job_id from leases l cross join lateral public.prepare_password_security_email(l.job_id, l.token);
grant select on accepted_jobs to service_role;
set local role service_role;
select ok((select public.finish_password_security_email(l.job_id, l.token, true, null) from leases l join public.prepare_password_security_email(l.job_id, l.token) p on true), 'provider acceptance recorded');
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
select is((select count(*) from public.password_security_email_outbox), 0::bigint, 'disabling collection purges jobs');
select * from finish();
rollback;

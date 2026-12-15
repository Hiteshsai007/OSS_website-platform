begin;
\ir helpers/rbac-fixtures.inc
select plan(16);

insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
values
  ('ed100000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'mail-president@example.test', '', now(), '{}', '{}', now(), now()),
  ('ed100000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'mail-member@example.test', '', now(), '{}', '{}', now(), now());
insert into public.leadership_assignments (user_id, role_id)
select 'ed100000-0000-0000-0000-000000000001', id from public.roles where key = 'president';

select pg_temp.prepare_rbac_fixture();
set local role authenticated;

-- Queueing is available to active signed-in users and rejects bad input.
select pg_temp.test_set_claims('request.jwt.claims', '{"sub":"ed100000-0000-0000-0000-000000000002","role":"authenticated","aal":"aal2"}', true);
select ok(
  public.queue_email_delivery('contact', 'contact_inquiry', 'ops@example.test', '{"subject":"Hello"}'::jsonb) is not null,
  'member may queue a transactional email'
);
select set_config('test.ops_id', public.queue_email_delivery('contact', 'contact_inquiry', 'ops@example.test', '{"subject":"Hello"}'::jsonb)::text, true);
select throws_ok($$select public.queue_email_delivery('contact', 'Bad Template', 'ops@example.test', '{}'::jsonb)$$, '22023', 'Invalid email delivery details', 'template format is validated');
select throws_ok($$select public.queue_email_delivery('contact', 'contact_inquiry', 'not-an-email', '{}'::jsonb)$$, '22023', 'Invalid email delivery details', 'recipient is validated');
select throws_ok($$select public.queue_email_delivery('contact', 'contact_inquiry', 'ops@example.test', '{}'::jsonb, 99)$$, '22023', 'Max attempts must be between 1 and 20', 'max attempts is bounded');

-- The queued row is owned by the caller and can be marked sent.
select ok(
  public.record_email_delivery_sent(current_setting('test.ops_id')::uuid, 'msg-1'),
  'owner may record a successful send'
);
select pg_temp.test_set_claims('request.jwt.claims', '{"sub":"ed100000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal2"}', true);
select ok(
  (select d.state = 'sent' and d.provider_message_id = 'msg-1'
   from public.list_email_deliveries() d where d.id = current_setting('test.ops_id')::uuid),
  'sent rows record the provider message id'
);

-- Failures retry with backoff and dead-letter at the attempt limit.
select pg_temp.test_set_claims('request.jwt.claims', '{"sub":"ed100000-0000-0000-0000-000000000002","role":"authenticated","aal":"aal2"}', true);
select set_config('test.invite_id', public.queue_email_delivery('membership', 'membership_invitation', 'invitee@example.test', '{}'::jsonb, 2)::text, true);
select ok(
  public.record_email_delivery_failed(current_setting('test.invite_id')::uuid, 'provider failure'),
  'first failure is recorded'
);
select pg_temp.test_set_claims('request.jwt.claims', '{"sub":"ed100000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal2"}', true);
select ok(
  (select d.state = 'retrying' and d.attempts = 1 and d.last_error = 'provider failure'
   from public.list_email_deliveries() d where d.id = current_setting('test.invite_id')::uuid),
  'failed delivery retries with the error preserved'
);
select pg_temp.test_set_claims('request.jwt.claims', '{"sub":"ed100000-0000-0000-0000-000000000002","role":"authenticated","aal":"aal2"}', true);
select ok(
  public.record_email_delivery_failed(current_setting('test.invite_id')::uuid, 'provider failure'),
  'second failure is recorded'
);
select pg_temp.test_set_claims('request.jwt.claims', '{"sub":"ed100000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal2"}', true);
select ok(
  (select d.state = 'dead' and d.attempts = 2
   from public.list_email_deliveries() d where d.id = current_setting('test.invite_id')::uuid),
  'delivery dead-letters at the attempt limit'
);

-- Permanent failures dead-letter immediately.
select pg_temp.test_set_claims('request.jwt.claims', '{"sub":"ed100000-0000-0000-0000-000000000002","role":"authenticated","aal":"aal2"}', true);
select set_config('test.blocked_id', public.queue_email_delivery('contact', 'contact_inquiry', 'blocked@example.test', '{}'::jsonb)::text, true);
select ok(
  public.record_email_delivery_failed(current_setting('test.blocked_id')::uuid, 'mailbox does not exist', true),
  'permanent failure is recorded'
);
select pg_temp.test_set_claims('request.jwt.claims', '{"sub":"ed100000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal2"}', true);
select ok(
  (select d.state = 'dead' and d.attempts = 1
   from public.list_email_deliveries() d where d.id = current_setting('test.blocked_id')::uuid),
  'permanent failure dead-letters immediately'
);

-- Direct table access stays blocked; the admin log is permission gated.
select pg_temp.test_set_claims('request.jwt.claims', '{"sub":"ed100000-0000-0000-0000-000000000002","role":"authenticated","aal":"aal2"}', true);
select throws_ok($$insert into public.email_deliveries (category, template, recipient) values ('contact', 'x', 'a@b.co')$$, '42501', 'permission denied for table email_deliveries', 'members cannot write the delivery table directly');
select throws_ok($$select * from public.list_email_deliveries()$$, '42501', 'Delivery log permission is required', 'delivery log requires audit or settings permission');

-- Health counters for monitoring are service-role only (issue #36).
select throws_ok($$select * from public.email_delivery_health()$$, '42501', 'permission denied for function email_delivery_health', 'delivery health is service-role only');
reset role;
select pg_temp.test_set_claims('request.jwt.claims', '{"role":"service_role"}', true);
select lives_ok($$select count(*) from public.email_delivery_health()$$, 'service role may read delivery health counters');
set local role authenticated;

select * from finish();
rollback;

begin;
select no_plan();
insert into auth.users (id, email, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
values
  ('d3000000-0000-0000-0000-000000000001', 'event-confirm-one@example.test', now(), '{}', '{}', now(), now()),
  ('d3000000-0000-0000-0000-000000000002', 'event-confirm-two@example.test', now(), '{}', '{}', now(), now()),
  ('d3000000-0000-0000-0000-000000000003', 'event-confirm-unverified@example.test', null, '{}', '{}', now(), now()),
  ('d3000000-0000-0000-0000-000000000004', 'event-confirm-suspended@example.test', now(), '{}', '{}', now(), now());
insert into public.events (id, slug, title, summary, starts_at, ends_at, status, capacity, waitlist_enabled)
values ('d4000000-0000-0000-0000-000000000001', 'event-confirmation-test', 'Event', 'Summary', now() + interval '10 days', now() + interval '11 days', 'published', 1, true);
select ok(not has_function_privilege('authenticated', 'public.notify_event_registration_confirmation()', 'EXECUTE'), 'confirmation trigger cannot be called directly');
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"d3000000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal1"}', true);
select lives_ok($$select public.register_for_event('d4000000-0000-0000-0000-000000000001')$$, 'first user registers');
select lives_ok($$select public.register_for_event('d4000000-0000-0000-0000-000000000001')$$, 'repeating registration is idempotent');
reset role;
select is((select count(*) from public.notifications where user_id = 'd3000000-0000-0000-0000-000000000001' and title = 'Event registration received'), 1::bigint, 'first registration creates one confirmation');
select is((select body from public.notifications where user_id = 'd3000000-0000-0000-0000-000000000001' and title = 'Event registration received'), 'Your event registration is confirmed.', 'confirmation reflects registration state');
select is((select priority from public.notifications where user_id = 'd3000000-0000-0000-0000-000000000001' and title = 'Event registration received'), 'informational', 'registration confirmation is informational');
update public.notification_preferences set in_app_enabled = false where user_id = 'd3000000-0000-0000-0000-000000000002' and category = 'events';
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"d3000000-0000-0000-0000-000000000002","role":"authenticated","aal":"aal1"}', true);
select lives_ok($$select public.register_for_event('d4000000-0000-0000-0000-000000000001')$$, 'second user joins waitlist');
reset role;
select is((select count(*) from public.notifications where user_id = 'd3000000-0000-0000-0000-000000000002' and title = 'Event registration received'), 0::bigint, 'confirmation respects events opt-out');
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"d3000000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal1"}', true);
select lives_ok($$select public.cancel_event_registration('d4000000-0000-0000-0000-000000000001')$$, 'first user cancels');
select lives_ok($$select public.register_for_event('d4000000-0000-0000-0000-000000000001')$$, 'first user can re-register on waitlist');
reset role;
select is((select count(*) from public.notifications where user_id = 'd3000000-0000-0000-0000-000000000001' and title = 'Event registration received'), 2::bigint, 're-registration creates a new confirmation');
select is((select count(*) from public.notifications where user_id = 'd3000000-0000-0000-0000-000000000001' and title = 'Event registration received' and body = 'Your event registration is on the waitlist.'), 1::bigint, 'waitlist confirmation reflects actual state');
-- Confirmations are personal and cannot be read by a different authenticated user.
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"d3000000-0000-0000-0000-000000000002","role":"authenticated","aal":"aal1"}', true);
select is((select count(*) from public.notifications where user_id = 'd3000000-0000-0000-0000-000000000001' and title = 'Event registration received'), 0::bigint, 'another user cannot read the confirmation');
reset role;

-- Directly seed transitions in addition to exercising the registration RPC.
insert into public.events (id, slug, title, summary, starts_at, ends_at, status, approval_required)
values ('d4000000-0000-0000-0000-000000000002', 'event-confirmation-approval', 'Approval Event', 'Summary', now() + interval '12 days', now() + interval '13 days', 'published', true);
insert into public.event_registrations (event_id, user_id, status)
values ('d4000000-0000-0000-0000-000000000002', 'd3000000-0000-0000-0000-000000000001', 'pending_approval');
select is((select count(*) from public.notifications where user_id = 'd3000000-0000-0000-0000-000000000001' and title = 'Event registration received' and body = 'Your event registration is awaiting approval.'), 1::bigint, 'pending approval gets an accurate confirmation');
update public.event_registrations set status = 'approved' where event_id = 'd4000000-0000-0000-0000-000000000002' and user_id = 'd3000000-0000-0000-0000-000000000001';
update public.event_registrations set status = 'registered' where event_id = 'd4000000-0000-0000-0000-000000000001' and user_id = 'd3000000-0000-0000-0000-000000000001';
select is((select count(*) from public.notifications where user_id = 'd3000000-0000-0000-0000-000000000001' and title = 'Event registration received'), 3::bigint, 'approval and waitlist promotion do not create new confirmations');

update public.profiles set account_status = 'suspended' where id = 'd3000000-0000-0000-0000-000000000004';
insert into public.event_registrations (event_id, user_id, status) values
  ('d4000000-0000-0000-0000-000000000002', 'd3000000-0000-0000-0000-000000000003', 'pending_approval'),
  ('d4000000-0000-0000-0000-000000000002', 'd3000000-0000-0000-0000-000000000004', 'pending_approval');
select is((select count(*) from public.notifications where user_id in ('d3000000-0000-0000-0000-000000000003', 'd3000000-0000-0000-0000-000000000004') and title = 'Event registration received'), 0::bigint, 'unverified and suspended accounts receive no confirmation');
-- Even with a still-valid Auth row, anonymized accounts cannot create or
-- recover registrations after deletion.
reset role;
update public.profiles set account_status = 'deleted' where id = 'd3000000-0000-0000-0000-000000000001';
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"d3000000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal1"}', true);
select throws_ok($$select public.register_for_event('d4000000-0000-0000-0000-000000000001')$$, '42501', null, 'deleted user cannot register even with a valid Auth row');
reset role;
select * from finish();
rollback;

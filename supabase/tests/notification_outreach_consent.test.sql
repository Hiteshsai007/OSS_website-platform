begin;
select no_plan();
insert into auth.users (id, email, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
values
  ('dc000000-0000-0000-0000-000000000001', 'outreach-one@example.test', now(), '{}', '{}', now(), now()),
  ('dc000000-0000-0000-0000-000000000002', 'outreach-two@example.test', now(), '{}', '{}', now(), now());

set local role anon;
select throws_ok($$select * from public.notification_outreach_consent$$, '42501', null, 'anonymous visitors cannot read consent records');
reset role;
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"dc000000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal1"}', true);
select is((select count(*) from public.notification_outreach_consent), 0::bigint, 'new user has no opt-in record');
-- Match PostgREST's merge-duplicates upsert, including user_id in the SET list.
select lives_ok($$insert into public.notification_outreach_consent (user_id, public_events, public_announcements, membership_opportunities) values (auth.uid(), true, false, false) on conflict (user_id) do update set user_id = excluded.user_id, public_events = excluded.public_events, public_announcements = excluded.public_announcements, membership_opportunities = excluded.membership_opportunities$$, 'first upsert succeeds with column-level grants');
select lives_ok($$insert into public.notification_outreach_consent (user_id, public_events, public_announcements, membership_opportunities) values (auth.uid(), false, true, false) on conflict (user_id) do update set user_id = excluded.user_id, public_events = excluded.public_events, public_announcements = excluded.public_announcements, membership_opportunities = excluded.membership_opportunities$$, 'repeat upsert succeeds and can withdraw consent');
select is((select public_events from public.notification_outreach_consent), false, 'upsert withdrawal is saved');
select throws_ok($$update public.notification_outreach_consent set user_id = 'dc000000-0000-0000-0000-000000000002' where user_id = auth.uid()$$, '42501', null, 'owner checks prevent transferring an upserted row');
select lives_ok($$update public.notification_outreach_consent set public_events = true, public_announcements = false where user_id = auth.uid()$$, 'user can opt in to public events');
select is((select public_events from public.notification_outreach_consent), true, 'chosen consent is stored');
select is((select public_announcements from public.notification_outreach_consent), false, 'other choices default to opt-out');
select is((select membership_opportunities from public.notification_outreach_consent), false, 'membership outreach defaults to opt-out');
select lives_ok($$update public.notification_outreach_consent set public_events = false where user_id = auth.uid()$$, 'user can withdraw consent');
select is((select public_events from public.notification_outreach_consent), false, 'withdrawal is stored');
select throws_ok($$insert into public.notification_outreach_consent (user_id, public_events) values ('dc000000-0000-0000-0000-000000000002', true)$$, '42501', null, 'user cannot opt another account in');
select set_config('request.jwt.claims', '{"sub":"dc000000-0000-0000-0000-000000000002","role":"authenticated","aal":"aal1"}', true);
select is((select count(*) from public.notification_outreach_consent), 0::bigint, 'user cannot see another account consent');
select lives_ok($$insert into public.notification_outreach_consent (user_id, public_announcements) values (auth.uid(), true)$$, 'second user can set own consent');
reset role;
update public.profiles set account_status = 'suspended' where id = 'dc000000-0000-0000-0000-000000000002';
set local role authenticated;
select throws_ok($$update public.notification_outreach_consent set membership_opportunities = true where user_id = auth.uid()$$, '42501', null, 'suspended account cannot change consent');
reset role;
select * from finish();
rollback;

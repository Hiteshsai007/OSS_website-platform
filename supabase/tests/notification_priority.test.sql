begin;
select no_plan();
insert into auth.users (id, email, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
values ('ee000000-0000-0000-0000-000000000001', 'notification-priority@example.test', now(), '{}', '{}', now(), now());
insert into public.notifications (id, user_id, category, title, body, priority) values
  ('ef000000-0000-0000-0000-000000000001', 'ee000000-0000-0000-0000-000000000001', 'security', 'Legacy notice', 'Body', null),
  ('ef000000-0000-0000-0000-000000000002', 'ee000000-0000-0000-0000-000000000001', 'security', 'Explicit critical notice', 'Body', 'critical'),
  ('ef000000-0000-0000-0000-000000000003', 'ee000000-0000-0000-0000-000000000001', 'projects', 'Explicit important notice', 'Body', 'important'),
  ('ef000000-0000-0000-0000-000000000004', 'ee000000-0000-0000-0000-000000000001', 'events', 'Explicit informational notice', 'Body', 'informational');
select is((select priority from public.notifications where title = 'Legacy notice'), null::text, 'unaudited legacy notifications remain unclassified even in security category');
select throws_ok($$insert into public.notifications (user_id, category, title, body, priority) values ('ee000000-0000-0000-0000-000000000001', 'events', 'Bad priority', 'Body', 'urgent')$$, '23514', null, 'invalid priority cannot be stored');
select ok(not has_column_privilege('authenticated', 'public.notifications', 'priority', 'UPDATE'), 'recipients cannot change a priority');
select ok(not has_table_privilege('authenticated', 'public.notifications', 'INSERT'), 'clients cannot forge priority notices');
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"ee000000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal1"}', true);
select is((select count(*) from public.notifications where priority in ('critical', 'important', 'informational')), 3::bigint, 'owners can read explicit priorities');
select throws_ok($$update public.notifications set priority = 'critical' where id = 'ef000000-0000-0000-0000-000000000003'$$, '42501', null, 'recipients cannot overwrite their priority via update');
reset role;
select * from finish();
rollback;

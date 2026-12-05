begin;

select plan(12);

-- =====================================================================
-- Seed test users (UUID prefix 79000000-...)
-- =====================================================================
insert into auth.users (
  id, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at
) values
  ('79000000-0000-0000-0000-000000000001', 'notif.alice@svit.edu.in', 'encrypted', now(), '{}'::jsonb, '{"display_name":"Notif Alice"}'::jsonb, now(), now()),
  ('79000000-0000-0000-0000-000000000002', 'notif.bob@svit.edu.in', 'encrypted', now(), '{}'::jsonb, '{"display_name":"Notif Bob"}'::jsonb, now(), now());

insert into public.notifications (id, user_id, category, title, body, href, read_at) values
  (
    '79100000-0000-0000-0000-000000000001',
    '79000000-0000-0000-0000-000000000001',
    'projects',
    'Alice unread notice',
    'You were added to a project.',
    '/dashboard/projects',
    null
  ),
  (
    '79100000-0000-0000-0000-000000000002',
    '79000000-0000-0000-0000-000000000002',
    'security',
    'Bob private security notice',
    'Sensitive notice belonging strictly to Bob.',
    '/dashboard/security',
    null
  );

-- =====================================================================
-- 1-3. Realtime publication, replica identity, and unread partial index
-- =====================================================================
select ok(
  not exists (select 1 from pg_publication where pubname = 'supabase_realtime')
  or exists (
    select 1
    from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'notifications'
  ),
  '1. public.notifications is registered in supabase_realtime publication when publication exists'
);

select is(
  (select relreplident::text from pg_class where oid = 'public.notifications'::regclass),
  'f',
  '2. public.notifications uses REPLICA IDENTITY FULL for Realtime change payloads'
);

select ok(
  exists (
    select 1
    from pg_indexes
    where schemaname = 'public'
      and tablename = 'notifications'
      and indexname = 'notifications_user_unread_idx'
  ),
  '3. Partial unread notifications index exists'
);

-- =====================================================================
-- 4. Anon has zero access to public.notifications
-- =====================================================================
set local role anon;
select throws_ok(
  $$select count(*) from public.notifications$$,
  '42501',
  null,
  '4. Anon cannot SELECT from public.notifications'
);

-- =====================================================================
-- 5-12. Strict owner-only RLS isolation & column-level update enforcement
-- =====================================================================
reset role;
set local role authenticated;
select set_config('request.jwt.claims', json_build_object('sub', '79000000-0000-0000-0000-000000000001', 'role', 'authenticated', 'aal', 'aal1')::text, true);

select is(
  (select count(*)::integer from public.notifications),
  1,
  '5. Alice sees only her own notifications via RLS'
);

select is(
  (select count(*)::integer from public.notifications where id = '79100000-0000-0000-0000-000000000002'),
  0,
  '6. Alice cannot read Bob notification even by exact UUID'
);

select lives_ok(
  $$update public.notifications set read_at = now() where id = '79100000-0000-0000-0000-000000000001'$$,
  '7. Alice can mark her own notification as read'
);

select throws_ok(
  $$update public.notifications set title = 'Tampered title' where id = '79100000-0000-0000-0000-000000000001'$$,
  '42501',
  null,
  '8. Authenticated user cannot tamper with notification title column'
);

select throws_ok(
  $$insert into public.notifications (user_id, category, title, body) values ('79000000-0000-0000-0000-000000000002', 'projects', 'Spoofed', 'Body')$$,
  '42501',
  null,
  '9. Authenticated user cannot directly INSERT notifications'
);

select throws_ok(
  $$delete from public.notifications where id = '79100000-0000-0000-0000-000000000001'$$,
  '42501',
  null,
  '10. Authenticated user cannot DELETE notifications directly'
);

-- Attempt cross-user read_at update: RLS filters out Bob's row so 0 rows affected
update public.notifications
set read_at = now()
where id = '79100000-0000-0000-0000-000000000002';

reset role;
select ok(
  (select read_at is null from public.notifications where id = '79100000-0000-0000-0000-000000000002'),
  '11. Alice cannot mark Bob notification as read'
);

select ok(
  (select read_at is not null from public.notifications where id = '79100000-0000-0000-0000-000000000001'),
  '12. Alice own notification read_at persisted'
);

select * from finish();

rollback;

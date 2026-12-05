begin;

select plan(16);

-- 1-6. Verify critical PRD 35.5 scale indexes exist across hot query paths
select has_index(
  'public', 'events', 'events_public_schedule_idx',
  'Published event schedule partial index exists for /events and homepage'
);

select has_index(
  'public', 'github_work_items', 'github_work_items_repository_type_state_idx',
  'Composite repository/type/state index exists for /contribute and PR tracking'
);

select has_index(
  'public', 'contribution_requests', 'contribution_requests_requester_updated_idx',
  'Requester + updated_at index exists for /dashboard/contributions'
);

select has_index(
  'public', 'contribution_score_events', 'contribution_score_events_user_occurred_idx',
  'User + occurred_at index exists for verified score aggregation'
);

select has_index(
  'public', 'projects', 'projects_search_document_idx',
  'GIN full-text search index exists on projects'
);

select has_index(
  'public', 'profiles', 'profiles_search_document_idx',
  'GIN full-text search index exists on profiles'
);

-- 7. Verify register_for_event serializes concurrent registrations via FOR UPDATE row lock
select ok(
  pg_get_functiondef('public.register_for_event(uuid)'::regprocedure) ~* 'from public\.events[\s\S]*for update',
  'register_for_event acquires a FOR UPDATE row lock on public.events to serialize concurrent registrations'
);

-- Seed 12 verified users to test transactional capacity & waitlist integrity
with nums as (
  select generate_series(1, 12) as n
)
insert into auth.users (
  id, instance_id, aud, role, email, encrypted_password,
  email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at
)
select
  ('89000000-0000-4000-8000-' || lpad(to_hex(n), 12, '0'))::uuid,
  '00000000-0000-0000-0000-000000000000',
  'authenticated',
  'authenticated',
  'scale-cap-user-' || n || '@ossclub.example',
  'hashed',
  now(),
  '{"provider":"email","providers":["email"]}'::jsonb,
  jsonb_build_object('full_name', 'Scale User ' || n),
  now(),
  now()
from nums;

-- Seed 2 events:
--   A: capacity = 5, waitlist_enabled = true
--   B: capacity = 3, waitlist_enabled = false
insert into public.events (
  id, slug, title, summary, description, starts_at, ends_at,
  location, format, eligibility, status, capacity, waitlist_enabled, approval_required,
  registration_opens_at
) values
  (
    '89100000-0000-4000-8000-000000000001',
    'scale-cap-waitlist-event',
    'Scale Capacity Waitlist Event',
    'Verifies exact seat limit and waitlisting under contention.',
    'Capacity = 5, waitlist_enabled = true.',
    now() + interval '10 days',
    now() + interval '10 days' + interval '2 hours',
    'Main Hall', 'in_person', 'public', 'published', 5, true, false,
    now() - interval '1 hour'
  ),
  (
    '89100000-0000-4000-8000-000000000002',
    'scale-cap-strict-event',
    'Scale Capacity Strict Event',
    'Verifies strict rejection once full when waitlist is disabled.',
    'Capacity = 3, waitlist_enabled = false.',
    now() + interval '11 days',
    now() + interval '11 days' + interval '2 hours',
    'Room 101', 'in_person', 'public', 'published', 3, false, false,
    now() - interval '1 hour'
  );

-- 7. Register all 12 verified users against waitlist event (capacity = 5)
set local role authenticated;

do $$
declare
  i integer;
  uid text;
begin
  for i in 1..12 loop
    uid := '89000000-0000-4000-8000-' || lpad(to_hex(i), 12, '0');
    perform set_config(
      'request.jwt.claims',
      json_build_object('sub', uid, 'role', 'authenticated', 'aal', 'aal1')::text,
      true
    );
    perform public.register_for_event('89100000-0000-4000-8000-000000000001'::uuid);
  end loop;
end;
$$;

-- Re-register user #1 to prove idempotency (must not consume another seat or alter status)
select set_config(
  'request.jwt.claims',
  '{"sub":"89000000-0000-4000-8000-000000000001","role":"authenticated","aal":"aal1"}',
  true
);
select lives_ok(
  $$select public.register_for_event('89100000-0000-4000-8000-000000000001'::uuid)$$,
  'Repeat registration by an already-registered user is idempotent'
);

-- Inspect counts as superuser
reset role;

select is(
  (
    select count(*)::integer
    from public.event_registrations
    where event_id = '89100000-0000-4000-8000-000000000001'
      and status = 'registered'
  ),
  5,
  'Waitlist event holds exact capacity (5 registered seats, zero oversubscription)'
);

select is(
  (
    select count(*)::integer
    from public.event_registrations
    where event_id = '89100000-0000-4000-8000-000000000001'
      and status = 'waitlisted'
  ),
  7,
  'Overflow 7 registrations automatically placed on waitlist'
);

select is(
  (
    select count(*)::integer
    from public.event_registrations
    where event_id = '89100000-0000-4000-8000-000000000001'
  ),
  12,
  'Total unique registrations equals exact 12 distinct users'
);

-- Verify strict capacity event (capacity = 3, waitlist_enabled = false)
set local role authenticated;

do $$
declare
  i integer;
  uid text;
begin
  for i in 1..3 loop
    uid := '89000000-0000-4000-8000-' || lpad(to_hex(i), 12, '0');
    perform set_config(
      'request.jwt.claims',
      json_build_object('sub', uid, 'role', 'authenticated', 'aal', 'aal1')::text,
      true
    );
    perform public.register_for_event('89100000-0000-4000-8000-000000000002'::uuid);
  end loop;
end;
$$;

-- User #4 must be rejected cleanly with SQLSTATE 22023 when full and waitlist is disabled
select set_config(
  'request.jwt.claims',
  '{"sub":"89000000-0000-4000-8000-000000000004","role":"authenticated","aal":"aal1"}',
  true
);

select throws_ok(
  $$select public.register_for_event('89100000-0000-4000-8000-000000000002'::uuid)$$,
  '22023',
  'This event has reached its registration capacity',
  '4th user is rejected when strict capacity event (capacity=3) is full'
);

-- Verify cancelling user #1 on strict event frees a seat for user #4
select set_config(
  'request.jwt.claims',
  '{"sub":"89000000-0000-4000-8000-000000000001","role":"authenticated","aal":"aal1"}',
  true
);
select lives_ok(
  $$select public.cancel_event_registration('89100000-0000-4000-8000-000000000002'::uuid)$$,
  'User #1 can cancel registration on strict capacity event'
);

select set_config(
  'request.jwt.claims',
  '{"sub":"89000000-0000-4000-8000-000000000004","role":"authenticated","aal":"aal1"}',
  true
);
select lives_ok(
  $$select public.register_for_event('89100000-0000-4000-8000-000000000002'::uuid)$$,
  'User #4 claims the freed seat immediately after user #1 cancels'
);

reset role;

select is(
  (
    select count(*)::integer
    from public.event_registrations
    where event_id = '89100000-0000-4000-8000-000000000002'
      and status = 'registered'
  ),
  3,
  'Strict capacity event maintains exact active seat count (3) after cancellation and replacement'
);

select is(
  (
    select count(*)::integer
    from public.event_registrations
    where event_id = '89100000-0000-4000-8000-000000000002'
      and status = 'waitlisted'
  ),
  0,
  'Strict capacity event never creates waitlisted rows when waitlist_enabled=false'
);

select * from finish();

rollback;

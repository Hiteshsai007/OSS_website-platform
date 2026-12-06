begin;
\ir helpers/rbac-fixtures.inc
select plan(14);

create or replace function pg_temp.create_sponsor_test_user(target_email text)
returns uuid
language plpgsql
as $$
declare
  new_id uuid := gen_random_uuid();
begin
  insert into auth.users (id, email, raw_user_meta_data, aud, role, email_confirmed_at)
  values (new_id, target_email, jsonb_build_object('full_name', split_part(target_email, '@', 1)), 'authenticated', 'authenticated', now());

  return new_id;
end;
$$;

do $$
declare
  manager_id uuid := pg_temp.create_sponsor_test_user('sponsor-manager@example.com');
  outsider_id uuid := pg_temp.create_sponsor_test_user('outsider-sp@example.com');
  manager_role_id smallint;
  tier_id uuid;
  sponsor_id uuid;
  comm_id uuid;
begin
  select id into manager_role_id from public.roles where key = 'president';
  insert into public.leadership_assignments (user_id, role_id)
  values (manager_id, manager_role_id);

  perform pg_temp.prepare_rbac_fixture();
  perform pg_temp.test_set_claims('request.jwt.claims', json_build_object('role', 'authenticated', 'sub', manager_id::text, 'aal', 'aal2')::text, true);
  perform set_config('role', 'authenticated', true);

  tier_id := public.upsert_sponsor_tier(
    null,
    'Gold Partner',
    'gold-partner',
    'Annual flagship sponsorship',
    array['Logo on website', 'Workshop co-host'],
    '$2,500 / year',
    1,
    true,
    true,
    false,
    true
  );

  sponsor_id := public.upsert_sponsor(
    null,
    tier_id,
    'OpenInfra Corp',
    'openinfra-corp',
    'https://openinfra.example.com',
    'https://openinfra.example.com/logo.png',
    'Supports open-source infrastructure workshops.',
    array['Logo on website'],
    'Alex Private',
    'alex@openinfra.example.com',
    '+1-555-0199',
    'Confidential renewal margin note'
  );

  perform public.update_sponsor_pipeline(
    sponsor_id,
    'accepted',
    'active',
    current_date + 365,
    manager_id,
    'Signed annual agreement'
  );

  comm_id := public.add_sponsor_communication(
    sponsor_id,
    'call',
    'Confirmed logo placement and Q1 workshop date.',
    current_date + 30
  );

  perform set_config('tests.tier_id', tier_id::text, true);
  perform set_config('tests.sponsor_id', sponsor_id::text, true);
  perform set_config('tests.comm_id', comm_id::text, true);
  perform set_config('tests.manager_id', manager_id::text, true);
  perform set_config('tests.outsider_id', outsider_id::text, true);
end;
$$;

-- 1-2: RLS enabled on sponsor tables
select ok((select relrowsecurity from pg_class where oid = 'public.sponsor_tiers'::regclass), 'sponsor_tiers has RLS enabled');
select ok((select relrowsecurity from pg_class where oid = 'public.sponsors'::regclass), 'sponsors has RLS enabled');

-- 3: Unapproved sponsor is hidden from public directory
set local role anon;
select is((select count(*)::int from public.list_public_sponsors()), 0, 'unapproved sponsor is hidden from anon');

-- 4: Approved active tier is visible publicly
select is((select count(*)::int from public.list_public_sponsor_tiers()), 1, 'approved active non-custom tier is visible to anon');

-- 5-6: Outsider cannot call admin RPCs or read sponsors table directly
select pg_temp.test_set_claims('request.jwt.claims', json_build_object('role', 'authenticated', 'sub', current_setting('tests.outsider_id'), 'aal', 'aal2')::text, true);
select pg_temp.prepare_rbac_fixture();
set local role authenticated;
select throws_ok('select * from public.list_admin_sponsors()', 'Insufficient permissions to view sponsor records.', 'outsider blocked from admin sponsors');
select is((select count(*)::int from public.sponsors), 0, 'outsider sees 0 rows in sponsors via RLS');

-- 7-9: Sponsor manager approves public listing and public RPC shows only safe fields
select pg_temp.test_set_claims('request.jwt.claims', json_build_object('role', 'authenticated', 'sub', current_setting('tests.manager_id'), 'aal', 'aal2')::text, true);
select lives_ok(
  format('select public.set_sponsor_public_approval(%L::uuid, true)', current_setting('tests.sponsor_id')),
  'sponsor manager can approve sponsor for public display'
);
select is((select count(*)::int from public.list_sponsor_communications(current_setting('tests.sponsor_id')::uuid)), 2, 'handover and call communications recorded');

set local role anon;
select is((select count(*)::int from public.list_public_sponsors()), 1, 'approved active sponsor appears in public directory');

-- 10: Public RPC does not expose private contact columns
select ok(
  (select (to_jsonb(row) ?| array['private_contact_name', 'private_contact_email', 'private_contact_phone', 'internal_notes']) is false
     and (to_jsonb(row) ->> 'organization_name') = 'OpenInfra Corp'
   from public.list_public_sponsors() row limit 1),
  'public sponsor RPC returns only approved public fields'
);

select pg_temp.test_set_claims('request.jwt.claims', json_build_object('role', 'authenticated', 'sub', current_setting('tests.manager_id'), 'aal', 'aal2')::text, true);
set local role authenticated;
select public.upsert_sponsor(
  current_setting('tests.sponsor_id')::uuid,
  current_setting('tests.tier_id')::uuid,
  'OpenInfra Corporation',
  'openinfra-corp',
  'https://openinfra.example.com',
  'https://openinfra.example.com/logo.png',
  'Updated public description.',
  array['Logo on website'],
  'Alex Private',
  'alex@openinfra.example.com',
  '+1-555-0199',
  'Confidential renewal margin note'
);
set local role anon;
select is((select count(*)::int from public.list_public_sponsors()), 0, 'editing a public sponsor clears approval');

set local role authenticated;
select public.update_sponsor_pipeline(current_setting('tests.sponsor_id')::uuid, 'accepted', 'active', current_date + 365, null, 'Stage updated');
select is((select assigned_rep_id from public.list_admin_sponsors() where sponsor_id = current_setting('tests.sponsor_id')::uuid), current_setting('tests.manager_id')::uuid, 'pipeline updates preserve the assigned representative');

-- 11-12: Unapproving hides sponsor immediately and audit log records approval
select pg_temp.test_set_claims('request.jwt.claims', json_build_object('role', 'authenticated', 'sub', current_setting('tests.manager_id'), 'aal', 'aal2')::text, true);
set local role authenticated;
select lives_ok(
  format('select public.set_sponsor_public_approval(%L::uuid, false)', current_setting('tests.sponsor_id')),
  'sponsor manager can unapprove sponsor'
);
set local role anon;
select is((select count(*)::int from public.list_public_sponsors()), 0, 'unapproved sponsor disappears from public directory');

select * from finish();
rollback;

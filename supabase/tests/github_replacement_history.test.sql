begin;
\ir helpers/rbac-fixtures.inc
select plan(12);

insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
values
  ('ee100000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'replace-member@example.test', '', now(), '{}', '{}', now(), now()),
  ('ee100000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'replace-other@example.test', '', now(), '{}', '{}', now(), now());
insert into auth.identities (id, user_id, provider, provider_id, identity_data, created_at, updated_at)
values
  ('ee1d0000-0000-0000-0000-000000000001', 'ee100000-0000-0000-0000-000000000001', 'github', '555555', '{"user_name":"old-handle"}'::jsonb, now(), now());

select pg_temp.prepare_rbac_fixture();
set local role authenticated;

-- Recording a replacement captures the old identity identifiers (issue #42).
select pg_temp.test_set_claims('request.jwt.claims', '{"sub":"ee100000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal2"}', true);
select ok(
  public.record_github_account_replacement('555555', 'old-handle') is not null,
  'member may record a replacement with the old identity'
);
select throws_ok($$select public.record_github_account_replacement('not-numeric', 'old-handle')$$, '22023', 'Invalid GitHub identity details', 'provider id format is validated');
select throws_ok($$select public.record_github_account_replacement('777777', 'stranger')$$, '22023', 'GitHub identity is not linked to this account', 'unlinked identities are refused');
select ok(
  (select r.old_provider_id = '555555' and r.old_login = 'old-handle' and r.status = 'pending_link'
   from public.github_account_replacements r
   where r.user_id = 'ee100000-0000-0000-0000-000000000001'),
  'the mapping row preserves the old identity'
);

-- Completing records the new identifiers and notifies the user (security).
select ok(
  public.complete_github_account_replacement('666666', 'new-handle'),
  'completion records the new identity'
);
select ok(
  (select r.new_provider_id = '666666' and r.new_login = 'new-handle' and r.status = 'completed' and r.completed_at is not null
   from public.github_account_replacements r
   where r.user_id = 'ee100000-0000-0000-0000-000000000001'),
  'the mapping row preserves the new identity'
);
select ok(
  (select count(*) = 1
   from public.notifications n
   where n.user_id = 'ee100000-0000-0000-0000-000000000001'
     and n.category = 'security' and n.title = 'GitHub account replaced'),
  'the user receives a security notification'
);
select is(
  (select t.provider_id from public.github_identity_at('ee100000-0000-0000-0000-000000000001', clock_timestamp() + interval '1 second') t),
  '666666',
  'activity after the replacement is attributed to the new identity'
);
select is(
  (select t.provider_id from public.github_identity_at('ee100000-0000-0000-0000-000000000001', clock_timestamp() - interval '1 hour') t),
  '555555',
  'activity before the replacement is attributed to the old identity'
);
select ok(
  not public.complete_github_account_replacement('777777', 'again'),
  'completion without a pending replacement is a no-op'
);

-- Other members cannot touch the history; non-roles cannot call the RPCs.
select pg_temp.test_set_claims('request.jwt.claims', '{"sub":"ee100000-0000-0000-0000-000000000002","role":"authenticated","aal":"aal2"}', true);
select ok(
  not public.complete_github_account_replacement('666666', 'hijack'),
  'another member cannot complete someone else replacement'
);
reset role;
select pg_temp.test_set_claims('request.jwt.claims', '{"role":"anon"}', true);
select throws_ok($$select public.record_github_account_replacement('555555', 'x')$$, '42501', 'Replacement recording is not authorized', 'replacement recording is authenticated-only');

select * from finish();
rollback;

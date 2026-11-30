begin;

select plan(34);

insert into auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at
) values
  (
    '71000000-0000-0000-0000-000000000001',
    '00000000-0000-0000-0000-000000000000',
    'authenticated', 'authenticated', 'github-link-owner@example.test',
    crypt('temporary-test-password', gen_salt('bf')), now(),
    '{"provider":"email","providers":["email"]}', '{"full_name":"GitHub Owner"}', now(), now()
  ),
  (
    '71000000-0000-0000-0000-000000000002',
    '00000000-0000-0000-0000-000000000000',
    'authenticated', 'authenticated', 'github-link-conflict@example.test',
    crypt('temporary-test-password', gen_salt('bf')), now(),
    '{"provider":"email","providers":["email"]}', '{"full_name":"GitHub Conflict"}', now(), now()
  ),
  (
    '71000000-0000-0000-0000-000000000003',
    '00000000-0000-0000-0000-000000000000',
    'authenticated', 'authenticated', 'github-link-unverified@example.test',
    crypt('temporary-test-password', gen_salt('bf')), null,
    '{"provider":"email","providers":["email"]}', '{"full_name":"Unverified GitHub User"}', now(), now()
  ),
  (
    '71000000-0000-0000-0000-000000000004',
    '00000000-0000-0000-0000-000000000000',
    'authenticated', 'authenticated', 'github-link-existing@example.test',
    crypt('temporary-test-password', gen_salt('bf')), now(),
    '{"provider":"email","providers":["email"]}', '{"full_name":"Existing GitHub Owner"}', now(), now()
  ),
  (
    '71000000-0000-0000-0000-000000000005',
    '00000000-0000-0000-0000-000000000000',
    'authenticated', 'authenticated', 'github-link-no-identity@example.test',
    crypt('temporary-test-password', gen_salt('bf')), now(),
    '{"provider":"email","providers":["email"]}', '{"full_name":"No GitHub Identity"}', now(), now()
  );

insert into auth.identities (
  user_id, provider_id, identity_data, provider, created_at, updated_at
) values
  (
    '71000000-0000-0000-0000-000000000001',
    '91001',
    '{"provider_id":"91001","user_name":"old-handle","avatar_url":"https://avatars.githubusercontent.com/u/91001"}',
    'github', now(), now()
  ),
  (
    '71000000-0000-0000-0000-000000000002',
    '92002',
    '{"provider_id":"92002","login":"conflict-handle"}',
    'github', now(), now()
  ),
  (
    '71000000-0000-0000-0000-000000000003',
    '93003',
    '{"provider_id":"93003","user_name":"unverified-handle"}',
    'github', now(), now()
  );

insert into public.github_accounts (
  user_id, github_account_id, username, profile_url
) values (
  '71000000-0000-0000-0000-000000000004',
  92002,
  'existing-owner',
  'https://github.com/existing-owner'
);

insert into public.linked_accounts (
  user_id, provider, provider_user_id, provider_username
) values (
  '71000000-0000-0000-0000-000000000004',
  'github',
  '92002',
  'existing-owner'
);

select ok(
  not has_function_privilege('anon', 'public.sync_github_account_identity()', 'EXECUTE'),
  'anonymous users cannot synchronize a GitHub identity'
);
select ok(
  not has_function_privilege('anon', 'public.disconnect_github_account()', 'EXECUTE'),
  'anonymous users cannot disconnect a GitHub identity'
);
select ok(
  not has_table_privilege('authenticated', 'public.github_accounts', 'INSERT'),
  'authenticated users cannot write GitHub account records directly'
);

set local role authenticated;
select set_config(
  'request.jwt.claims',
  jsonb_build_object(
    'sub', '71000000-0000-0000-0000-000000000001',
    'role', 'authenticated',
    'aal', 'aal1',
    'auth_time', floor(extract(epoch from now()))::bigint
  )::text,
  true
);
select lives_ok(
  $$select public.sync_github_account_identity()$$,
  'a verified user can sync their own OAuth identity'
);
select is(
  (select count(*) from public.github_accounts where user_id = auth.uid() and disconnected_at is null),
  1::bigint,
  'sync creates one active GitHub account record'
);
select is(
  (select github_account_id from public.github_accounts where user_id = auth.uid() and disconnected_at is null),
  91001::bigint,
  'sync uses the stable provider ID from auth.identities'
);
select is(
  (select username from public.github_accounts where user_id = auth.uid() and disconnected_at is null),
  'old-handle',
  'sync reads the public username from trusted provider metadata'
);
select is(
  (select profile_url from public.github_accounts where user_id = auth.uid() and disconnected_at is null),
  'https://github.com/old-handle',
  'sync derives the profile URL from the validated username'
);
select is(
  (select avatar_url from public.github_accounts where user_id = auth.uid() and disconnected_at is null),
  'https://avatars.githubusercontent.com/u/91001',
  'sync retains only a secure provider avatar URL'
);
select ok(
  (select github_verified_at is not null from public.profiles where id = auth.uid()),
  'sync updates the independent GitHub verification indicator'
);
select is(
  (select count(*) from public.linked_accounts where user_id = auth.uid() and provider = 'github' and disconnected_at is null),
  1::bigint,
  'sync also maintains the generic linked-account record'
);
select lives_ok(
  $$select public.sync_github_account_identity()$$,
  'sync is safe to repeat for an already linked identity'
);
select is(
  (select count(*) from public.github_accounts where user_id = auth.uid() and disconnected_at is null),
  1::bigint,
  'repeated sync does not create duplicate active account records'
);

select set_config(
  'request.jwt.claims',
  '{"sub":"71000000-0000-0000-0000-000000000002","role":"authenticated","aal":"aal1"}',
  true
);
select is(
  (select count(*) from public.github_accounts where user_id = '71000000-0000-0000-0000-000000000001'),
  0::bigint,
  'users cannot read another platform account GitHub records'
);
select throws_ok(
  $$select public.sync_github_account_identity()$$,
  '23505',
  'This GitHub account is already linked to another platform account',
  'one active GitHub identity cannot be linked to two platform accounts'
);

select set_config(
  'request.jwt.claims',
  '{"sub":"71000000-0000-0000-0000-000000000003","role":"authenticated","aal":"aal1"}',
  true
);
select throws_ok(
  $$select public.sync_github_account_identity()$$,
  '42501',
  'Verify your email address before linking a GitHub account',
  'unverified users cannot link GitHub identities'
);

select set_config(
  'request.jwt.claims',
  '{"sub":"71000000-0000-0000-0000-000000000005","role":"authenticated","aal":"aal1"}',
  true
);
select throws_ok(
  $$select public.sync_github_account_identity()$$,
  '22023',
  'Authorize a GitHub identity before linking this account',
  'the sync RPC cannot accept a client-supplied GitHub identity'
);

reset role;
update auth.identities
set provider_id = '91002',
    identity_data = '{"provider_id":"91002","user_name":"new-handle"}'
where user_id = '71000000-0000-0000-0000-000000000001'
  and provider = 'github';

set local role authenticated;
select set_config(
  'request.jwt.claims',
  '{"sub":"71000000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal1"}',
  true
);
select throws_ok(
  $$select public.disconnect_github_account()$$,
  '42501',
  'Reauthenticate within the last 10 minutes before disconnecting GitHub',
  'disconnect requires a recent authenticated session'
);
select set_config(
  'request.jwt.claims',
  jsonb_build_object(
    'sub', '71000000-0000-0000-0000-000000000001',
    'role', 'authenticated',
    'aal', 'aal1',
    'auth_time', floor(extract(epoch from now()))::bigint
  )::text,
  true
);
select throws_ok(
  $$select public.disconnect_github_account()$$,
  '22023',
  'Unlink the GitHub identity before disconnecting this account',
  'database records cannot be disconnected while the auth identity remains linked'
);
select throws_ok(
  $$select public.sync_github_account_identity()$$,
  '22023',
  'Disconnect the current GitHub account before linking a different one',
  'a new identity cannot silently replace the active GitHub account'
);

reset role;
delete from auth.identities
where user_id = '71000000-0000-0000-0000-000000000001'
  and provider = 'github';

set local role authenticated;
select set_config(
  'request.jwt.claims',
  jsonb_build_object(
    'sub', '71000000-0000-0000-0000-000000000001',
    'role', 'authenticated',
    'aal', 'aal1',
    'auth_time', floor(extract(epoch from now()))::bigint
  )::text,
  true
);
select lives_ok(
  $$select public.disconnect_github_account()$$,
  'a user can disconnect an OAuth identity after unlinking it'
);
select ok(
  (select disconnected_at is not null from public.github_accounts where user_id = auth.uid()),
  'disconnect preserves the account record and timestamps it'
);
select ok(
  (select github_verified_at is null from public.profiles where id = auth.uid()),
  'disconnect clears only the GitHub verification indicator'
);
select ok(
  (select disconnected_at is not null from public.linked_accounts where user_id = auth.uid() and provider = 'github'),
  'disconnect closes the matching generic linked-account record'
);

reset role;
insert into auth.identities (
  user_id, provider_id, identity_data, provider, created_at, updated_at
) values (
  '71000000-0000-0000-0000-000000000001',
  '91001',
  '{"provider_id":"91001","user_name":"old-handle"}',
  'github', now(), now()
);

set local role authenticated;
select set_config(
  'request.jwt.claims',
  jsonb_build_object(
    'sub', '71000000-0000-0000-0000-000000000001',
    'role', 'authenticated',
    'aal', 'aal1',
    'auth_time', floor(extract(epoch from now()))::bigint
  )::text,
  true
);
select lives_ok(
  $$select public.sync_github_account_identity()$$,
  'a user can securely reconnect a previously verified GitHub identity'
);
select is(
  (select count(*) from public.github_accounts where user_id = auth.uid()),
  2::bigint,
  'reconnection creates a new account record instead of rewriting history'
);
select is(
  (select count(*) from public.github_accounts where user_id = auth.uid() and disconnected_at is not null),
  1::bigint,
  'the prior disconnected identity remains in account history'
);
select is(
  (select count(*) from public.github_accounts where user_id = auth.uid() and disconnected_at is null),
  1::bigint,
  'reconnection leaves exactly one active identity'
);

reset role;
delete from auth.identities
where user_id = '71000000-0000-0000-0000-000000000001'
  and provider = 'github';

set local role authenticated;
select set_config(
  'request.jwt.claims',
  jsonb_build_object(
    'sub', '71000000-0000-0000-0000-000000000001',
    'role', 'authenticated',
    'aal', 'aal1',
    'auth_time', floor(extract(epoch from now()))::bigint
  )::text,
  true
);
select lives_ok(
  $$select public.disconnect_github_account()$$,
  'an existing identity can be disconnected before account replacement'
);

reset role;
insert into auth.identities (
  user_id, provider_id, identity_data, provider, created_at, updated_at
) values (
  '71000000-0000-0000-0000-000000000001',
  '91002',
  '{"provider_id":"91002","user_name":"new-handle"}',
  'github', now(), now()
);

set local role authenticated;
select set_config(
  'request.jwt.claims',
  '{"sub":"71000000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal1"}',
  true
);
select lives_ok(
  $$select public.sync_github_account_identity()$$,
  'a replacement identity can be linked after explicit disconnection'
);
select is(
  (select github_account_id from public.github_accounts where user_id = auth.uid() and disconnected_at is null),
  91002::bigint,
  'future account activity is attributed to the newly linked stable ID'
);
select is(
  (select count(*) from public.notifications
    where user_id = auth.uid() and category = 'github' and title = 'GitHub account changed'),
  1::bigint,
  'replacing a GitHub account creates an in-app notification'
);
select is(
  (select count(*) from public.github_accounts where user_id = auth.uid()),
  3::bigint,
  'replacement preserves every prior account record'
);
select is(
  (select count(*) from public.github_accounts where user_id = auth.uid() and disconnected_at is not null),
  2::bigint,
  'replacement retains both historical disconnection records'
);

select * from finish();
rollback;

begin;

select plan(12);

insert into auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at
) values
  (
    '90000000-0000-0000-0000-000000000001',
    '00000000-0000-0000-0000-000000000000',
    'authenticated', 'authenticated', 'repo-maintainer@example.test',
    crypt('PLACEHOLDER_TEST_PWD', gen_salt('bf')), now(),
    '{"provider":"email","providers":["email"]}', '{"full_name":"Repo Maintainer"}', now(), now()
  ),
  (
    '90000000-0000-0000-0000-000000000002',
    '00000000-0000-0000-0000-000000000000',
    'authenticated', 'authenticated', 'repo-contributor@example.test',
    crypt('PLACEHOLDER_TEST_PWD', gen_salt('bf')), now(),
    '{"provider":"email","providers":["email"]}', '{"full_name":"Repo Contributor"}', now(), now()
  ),
  (
    '90000000-0000-0000-0000-000000000003',
    '00000000-0000-0000-0000-000000000000',
    'authenticated', 'authenticated', 'repo-outsider@example.test',
    crypt('PLACEHOLDER_TEST_PWD', gen_salt('bf')), now(),
    '{"provider":"email","providers":["email"]}', '{"full_name":"Repo Outsider"}', now(), now()
  );

insert into public.projects (
  id, slug, title, summary, category, source, github_repository_id, repository_url, status, visibility
) values (
  '91000000-0000-0000-0000-000000000001',
  'issue-tracker-public-project',
  'Issue Tracker Public Project',
  'Public OSS repository for testing issue tracker RLS.',
  'tools',
  'github_org',
  99112233,
  'https://github.com/oss-club/issue-tracker-test',
  'active',
  'public'
);

insert into public.project_members (project_id, user_id, role, status) values
  ('91000000-0000-0000-0000-000000000001', '90000000-0000-0000-0000-000000000001', 'maintainer', 'active'),
  ('91000000-0000-0000-0000-000000000001', '90000000-0000-0000-0000-000000000002', 'contributor', 'active');

insert into public.project_repositories (
  id, project_id, github_repository_id, owner_login, name, full_name, slug, html_url, is_primary
) values (
  '92000000-0000-0000-0000-000000000001',
  '91000000-0000-0000-0000-000000000001',
  99112233,
  'oss-club',
  'issue-tracker-test',
  'oss-club/issue-tracker-test',
  'issue-tracker-test',
  'https://github.com/oss-club/issue-tracker-test',
  true
);

select is(
  (select count(*) from public.issue_workflows where repository_id = '92000000-0000-0000-0000-000000000001'),
  1::bigint,
  'inserting a project repository bootstraps a default workflow'
);

select is(
  (select count(*) from public.issue_boards where repository_id = '92000000-0000-0000-0000-000000000001'),
  1::bigint,
  'inserting a project repository bootstraps a default board'
);

insert into public.github_user_authorizations (
  user_id, github_account_id, github_username, access_token_encrypted, scopes
) values (
  '90000000-0000-0000-0000-000000000001',
  881122,
  'maintainer-gh',
  'v1:encrypted:placeholder-ciphertext-payload',
  array['repo']::text[]
);

insert into public.issues (
  id, project_id, repository_id, issue_number, title, body, issue_type, status_key, github_state,
  severity, priority, reporter_user_id, is_confidential, sync_state
) values
  (
    '93000000-0000-0000-0000-000000000001',
    '91000000-0000-0000-0000-000000000001',
    '92000000-0000-0000-0000-000000000001',
    1,
    'Public issue one',
    'Public details',
    'bug',
    'open',
    'open',
    'high',
    'P1',
    '90000000-0000-0000-0000-000000000002',
    false,
    'synced'
  ),
  (
    '93000000-0000-0000-0000-000000000002',
    '91000000-0000-0000-0000-000000000001',
    '92000000-0000-0000-0000-000000000001',
    2,
    'Confidential security issue',
    'Sensitive report',
    'bug',
    'open',
    'open',
    'critical',
    'P0',
    '90000000-0000-0000-0000-000000000002',
    true,
    'local_only'
  );

insert into public.issue_comments (
  id, issue_id, author_user_id, body, is_internal, sync_state
) values
  (
    '94000000-0000-0000-0000-000000000001',
    '93000000-0000-0000-0000-000000000001',
    '90000000-0000-0000-0000-000000000001',
    'Public triage note',
    false,
    'synced'
  ),
  (
    '94000000-0000-0000-0000-000000000002',
    '93000000-0000-0000-0000-000000000001',
    '90000000-0000-0000-0000-000000000001',
    'Internal maintainer-only triage note',
    true,
    'local_only'
  );

insert into public.issue_relationships (
  source_issue_id, target_issue_id, relationship_type, created_by
) values (
  '93000000-0000-0000-0000-000000000001',
  '93000000-0000-0000-0000-000000000002',
  'blocks',
  '90000000-0000-0000-0000-000000000001'
);

select throws_ok(
  $$insert into public.issue_relationships (source_issue_id, target_issue_id, relationship_type)
    values ('93000000-0000-0000-0000-000000000002', '93000000-0000-0000-0000-000000000001', 'blocks')$$,
  '22023',
  'Circular issue relationship detected for blocks',
  'relationship trigger rejects cyclic blocking dependencies'
);

-- Anonymous role checks
set local role anon;
select is(
  (select count(*) from public.issues where repository_id = '92000000-0000-0000-0000-000000000001'),
  1::bigint,
  'anon sees public non-confidential issues'
);

select is(
  (select count(*) from public.issue_comments where issue_id = '93000000-0000-0000-0000-000000000001'),
  1::bigint,
  'anon cannot see internal comments'
);

select throws_ok(
  $$select * from public.github_user_authorizations$$,
  '42501',
  null,
  'anon cannot read github_user_authorizations'
);

select throws_ok(
  $$select * from public.github_sync_jobs$$,
  '42501',
  null,
  'anon cannot read github_sync_jobs'
);

-- Authenticated outsider checks
reset role;
set local role authenticated;
select set_config(
  'request.jwt.claims',
  '{"sub":"90000000-0000-0000-0000-000000000003","role":"authenticated","aal":"aal1"}',
  true
);

select is(
  (select count(*) from public.issues where repository_id = '92000000-0000-0000-0000-000000000001'),
  1::bigint,
  'outsider does not see confidential issues'
);

select is(
  (select count(*) from public.github_user_authorizations),
  0::bigint,
  'outsider cannot see another user github authorization metadata'
);

select throws_ok(
  $$select access_token_encrypted from public.github_user_authorizations$$,
  '42501',
  null,
  'authenticated clients cannot select encrypted token columns'
);

-- Authenticated maintainer checks
reset role;
set local role authenticated;
select set_config(
  'request.jwt.claims',
  '{"sub":"90000000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal1"}',
  true
);

select is(
  (select count(*) from public.issues where repository_id = '92000000-0000-0000-0000-000000000001'),
  2::bigint,
  'project maintainer sees confidential issues'
);

select is(
  (select count(*) from public.issue_comments where issue_id = '93000000-0000-0000-0000-000000000001'),
  2::bigint,
  'project maintainer sees internal comments'
);

select is(
  (select count(*) from public.github_user_authorizations where user_id = '90000000-0000-0000-0000-000000000001'),
  1::bigint,
  'owner can read safe columns of own github authorization'
);

reset role;
select * from finish();

rollback;

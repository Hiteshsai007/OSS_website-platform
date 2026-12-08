begin;

select plan(30);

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

insert into public.issue_watchers (issue_id, user_id) values
  ('93000000-0000-0000-0000-000000000001', '90000000-0000-0000-0000-000000000001'),
  ('93000000-0000-0000-0000-000000000001', '90000000-0000-0000-0000-000000000002'),
  ('93000000-0000-0000-0000-000000000002', '90000000-0000-0000-0000-000000000001');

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

select is(
  public.get_issue_watcher_count('93000000-0000-0000-0000-000000000001'),
  2,
  'watcher count RPC returns total watchers across users for readable issue'
);

select is(
  public.get_issue_watcher_count('93000000-0000-0000-0000-000000000002'),
  1,
  'maintainer sees watcher count on confidential issue'
);

-- Outsider cannot see confidential watcher count or forge comment metadata
reset role;
set local role authenticated;
select set_config(
  'request.jwt.claims',
  '{"sub":"90000000-0000-0000-0000-000000000003","role":"authenticated","aal":"aal1"}',
  true
);

select is(
  public.get_issue_watcher_count('93000000-0000-0000-0000-000000000002'),
  0,
  'outsider receives 0 watcher count for confidential issue'
);

select throws_ok(
  $$insert into public.issue_comments (issue_id, author_user_id, author_github_login, body, sync_state)
    values ('93000000-0000-0000-0000-000000000001', '90000000-0000-0000-0000-000000000003', 'maintainer-gh', 'Forged comment', 'local_only')$$,
  '42501',
  'Authenticated clients cannot set server-owned comment metadata',
  'authenticated user cannot forge author_github_login on direct comment insert'
);

select throws_ok(
  $$insert into public.issue_comments (issue_id, author_user_id, body, github_comment_id, sync_state)
    values ('93000000-0000-0000-0000-000000000001', '90000000-0000-0000-0000-000000000003', 'Forged sync', 999111, 'synced')$$,
  '42501',
  'Authenticated clients cannot set server-owned comment metadata',
  'authenticated user cannot set github_comment_id or synced state directly'
);

-- Contributor/reporter cannot bypass maintainer controls on direct issue update
reset role;
set local role authenticated;
select set_config(
  'request.jwt.claims',
  '{"sub":"90000000-0000-0000-0000-000000000002","role":"authenticated","aal":"aal1"}',
  true
);

select throws_ok(
  $$update public.issues set is_confidential = true, priority = 'P0' where id = '93000000-0000-0000-0000-000000000001'$$,
  '42501',
  'Only project maintainers may modify restricted issue fields',
  'reporter cannot modify confidential or triage fields directly via Supabase update'
);

select throws_ok(
  $$update public.issues set github_status = 'In review' where id = '93000000-0000-0000-0000-000000000001'$$,
  '42501',
  'Only project maintainers may modify restricted issue fields',
  'reporter cannot change GitHub status directly'
);

select throws_ok(
  $$update public.issues set github_status_category = 'started' where id = '93000000-0000-0000-0000-000000000001'$$,
  '42501',
  'Only project maintainers may modify restricted issue fields',
  'reporter cannot change GitHub status category directly'
);

select throws_ok(
  $$update public.issues set github_status_checked_at = now() where id = '93000000-0000-0000-0000-000000000001'$$,
  '42501',
  'Only project maintainers may modify restricted issue fields',
  'reporter cannot change GitHub status check time directly'
);

select throws_ok(
  $$insert into public.issues (
      project_id, repository_id, issue_number, title, body, reporter_user_id, github_status
    ) values (
      '91000000-0000-0000-0000-000000000001',
      '92000000-0000-0000-0000-000000000001',
      3,
      'Forged GitHub status',
      '',
      '90000000-0000-0000-0000-000000000002',
      'Done'
    )$$,
  '42501',
  'Only project maintainers may set privileged issue fields on creation',
  'reporter cannot insert a GitHub status directly'
);

select throws_ok(
  $$insert into public.issues (
      project_id, repository_id, issue_number, title, body, reporter_user_id, github_status_category
    ) values (
      '91000000-0000-0000-0000-000000000001',
      '92000000-0000-0000-0000-000000000001',
      3,
      'Forged GitHub status category',
      '',
      '90000000-0000-0000-0000-000000000002',
      'completed'
    )$$,
  '42501',
  'Only project maintainers may set privileged issue fields on creation',
  'reporter cannot insert a GitHub status category directly'
);

select throws_ok(
  $$insert into public.issues (
      project_id, repository_id, issue_number, title, body, reporter_user_id, github_status_checked_at
    ) values (
      '91000000-0000-0000-0000-000000000001',
      '92000000-0000-0000-0000-000000000001',
      3,
      'Forged GitHub status check time',
      '',
      '90000000-0000-0000-0000-000000000002',
      now()
    )$$,
  '42501',
  'Only project maintainers may set privileged issue fields on creation',
  'reporter cannot insert a GitHub status check time directly'
);

reset role;
set local role authenticated;
select set_config(
  'request.jwt.claims',
  '{"sub":"90000000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal1"}',
  true
);
update public.issues
set github_status = 'Todo', github_status_category = 'planned', github_status_checked_at = now()
where id = '93000000-0000-0000-0000-000000000001';
select is(
  (select github_status from public.issues where id = '93000000-0000-0000-0000-000000000001'),
  'Todo'::text,
  'project maintainers can write GitHub status fields'
);

-- Non-maintainer cannot publish shared saved filters
select throws_ok(
  $$insert into public.issue_saved_filters (repository_id, owner_user_id, name, visibility, filter_spec)
    values ('92000000-0000-0000-0000-000000000001', '90000000-0000-0000-0000-000000000002', 'Public Hijack', 'public', '{}'::jsonb)$$,
  '42501',
  null,
  'non-maintainer cannot insert public saved filter directly'
);

-- Outsider cannot add reaction to confidential issue they cannot view
reset role;
set local role authenticated;
select set_config(
  'request.jwt.claims',
  '{"sub":"90000000-0000-0000-0000-000000000003","role":"authenticated","aal":"aal1"}',
  true
);

select throws_ok(
  $$insert into public.issue_reactions (target_type, issue_id, user_id, emoji)
    values ('issue', '93000000-0000-0000-0000-000000000002', '90000000-0000-0000-0000-000000000003', '+1')$$,
  '42501',
  null,
  'outsider cannot insert reaction on confidential issue'
);

-- Maintainer cannot flip project_repositories.is_private directly via Supabase update
reset role;
set local role authenticated;
select set_config(
  'request.jwt.claims',
  '{"sub":"90000000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal1"}',
  true
);

select throws_ok(
  $$update public.project_repositories set is_private = true where id = '92000000-0000-0000-0000-000000000001'$$,
  '42501',
  'GitHub repository privacy and sync metadata are server-managed',
  'maintainer cannot mutate is_private directly via Supabase update'
);

select throws_ok(
  $$insert into public.project_repositories (project_id, owner_login, name, full_name, slug)
    values ('91000000-0000-0000-0000-000000000001', 'other', 'private-repo', 'other/private-repo', 'private-repo')$$,
  '42501',
  'Linking project repositories requires server-side GitHub verification',
  'maintainer cannot insert project_repositories directly bypassing server verification'
);

-- Authenticated clients cannot forge attachment rows directly
select throws_ok(
  $$insert into public.issue_attachments (issue_id, uploader_user_id, file_name, mime_type, byte_size, checksum_sha256, storage_path, scan_status)
    values ('93000000-0000-0000-0000-000000000002', '90000000-0000-0000-0000-000000000001', 'fake.txt', 'text/plain', 10, repeat('a', 64), 'issues/fake.txt', 'clean')$$,
  '42501',
  null,
  'authenticated clients cannot directly insert issue_attachments rows'
);

-- Reporter cannot directly attach labels via issue_label_links
reset role;
insert into public.issue_labels (id, repository_id, name, color)
values ('95000000-0000-0000-0000-000000000001', '92000000-0000-0000-0000-000000000001', 'triage', '#2563eb');

set local role authenticated;
select set_config(
  'request.jwt.claims',
  '{"sub":"90000000-0000-0000-0000-000000000002","role":"authenticated","aal":"aal1"}',
  true
);

select throws_ok(
  $$insert into public.issue_label_links (issue_id, label_id)
    values ('93000000-0000-0000-0000-000000000001', '95000000-0000-0000-0000-000000000001')$$,
  '42501',
  null,
  'non-maintainer reporter cannot directly insert issue_label_links'
);

-- Confidential issue assignee (not reporter or maintainer) can read clean attachments via can_view_issue()
reset role;
update public.issues
set assignee_user_id = '90000000-0000-0000-0000-000000000003'
where id = '93000000-0000-0000-0000-000000000002';

insert into public.issue_attachments (
  id, issue_id, uploader_user_id, file_name, mime_type, byte_size, checksum_sha256, storage_path, scan_status
)
values (
  '96000000-0000-0000-0000-000000000001',
  '93000000-0000-0000-0000-000000000002',
  '90000000-0000-0000-0000-000000000001',
  'poc.txt',
  'text/plain',
  42,
  repeat('b', 64),
  'issues/93000000-0000-0000-0000-000000000002/poc.txt',
  'clean'
);

set local role authenticated;
select set_config(
  'request.jwt.claims',
  '{"sub":"90000000-0000-0000-0000-000000000003","role":"authenticated","aal":"aal1"}',
  true
);

select is(
  (select count(*)::integer from public.issue_attachments where id = '96000000-0000-0000-0000-000000000001'),
  1,
  'confidential issue assignee (distinct from reporter and maintainer) can read clean attachments'
);

reset role;
select * from finish();

rollback;

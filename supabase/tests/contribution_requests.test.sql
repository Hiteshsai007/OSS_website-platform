begin;

select plan(36);

insert into auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at
) values
  (
    '60000000-0000-0000-0000-000000000001',
    '00000000-0000-0000-0000-000000000000',
    'authenticated', 'authenticated', 'contribution-lead@example.test',
    crypt('temporary-test-password', gen_salt('bf')), now(),
    '{"provider":"email","providers":["email"]}', '{"full_name":"Project Lead"}', now(), now()
  ),
  (
    '60000000-0000-0000-0000-000000000002',
    '00000000-0000-0000-0000-000000000000',
    'authenticated', 'authenticated', 'contribution-author@example.test',
    crypt('temporary-test-password', gen_salt('bf')), now(),
    '{"provider":"email","providers":["email"]}', '{"full_name":"Contributor"}', now(), now()
  ),
  (
    '60000000-0000-0000-0000-000000000003',
    '00000000-0000-0000-0000-000000000000',
    'authenticated', 'authenticated', 'contribution-maintainer@example.test',
    crypt('temporary-test-password', gen_salt('bf')), now(),
    '{"provider":"email","providers":["email"]}', '{"full_name":"Project Maintainer"}', now(), now()
  ),
  (
    '60000000-0000-0000-0000-000000000004',
    '00000000-0000-0000-0000-000000000000',
    'authenticated', 'authenticated', 'contribution-outsider@example.test',
    crypt('temporary-test-password', gen_salt('bf')), now(),
    '{"provider":"email","providers":["email"]}', '{"full_name":"Outsider"}', now(), now()
  ),
  (
    '60000000-0000-0000-0000-000000000005',
    '00000000-0000-0000-0000-000000000000',
    'authenticated', 'authenticated', 'contribution-member@example.test',
    crypt('temporary-test-password', gen_salt('bf')), now(),
    '{"provider":"email","providers":["email"]}', '{"full_name":"Project Member"}', now(), now()
  ),
  (
    '60000000-0000-0000-0000-000000000006',
    '00000000-0000-0000-0000-000000000000',
    'authenticated', 'authenticated', 'contribution-unverified@example.test',
    crypt('temporary-test-password', gen_salt('bf')), null,
    '{"provider":"email","providers":["email"]}', '{"full_name":"Unverified Contributor"}', now(), now()
  );

insert into public.github_accounts (
  id, user_id, github_account_id, username, profile_url
) values (
  '63000000-0000-0000-0000-000000000001',
  '60000000-0000-0000-0000-000000000002',
  93001,
  'verified-contributor',
  'https://github.com/verified-contributor'
);

insert into public.github_repositories (
  github_repository_id, owner_login, name, full_name, repository_url, description,
  language, stargazers_count, forks_count, open_issues_count,
  is_private, is_archived, github_updated_at
) values
  (7001, 'oss-club', 'public-project', 'oss-club/public-project', 'https://github.com/oss-club/public-project', null, 'TypeScript', 0, 0, 4, false, false, now()),
  (7002, 'oss-club', 'members-project', 'oss-club/members-project', 'https://github.com/oss-club/members-project', null, 'Python', 0, 0, 1, false, false, now());

insert into public.projects (
  id, slug, title, summary, category, technologies, status, visibility,
  source, repository_url, github_repository_id
) values
  (
    '61000000-0000-0000-0000-000000000001',
    'public-project', 'Public Project', 'A public project for contribution tests.',
    'web', array['typescript'], 'active', 'public', 'github_org',
    'https://github.com/oss-club/public-project', 7001
  ),
  (
    '61000000-0000-0000-0000-000000000002',
    'members-project', 'Members Project', 'A members-only project for contribution tests.',
    'tools', array['python'], 'active', 'members', 'github_org',
    'https://github.com/oss-club/members-project', 7002
  );

insert into public.project_members (project_id, user_id, role, status) values
  ('61000000-0000-0000-0000-000000000001', '60000000-0000-0000-0000-000000000001', 'lead', 'active'),
  ('61000000-0000-0000-0000-000000000001', '60000000-0000-0000-0000-000000000003', 'maintainer', 'active'),
  ('61000000-0000-0000-0000-000000000001', '60000000-0000-0000-0000-000000000005', 'contributor', 'active'),
  ('61000000-0000-0000-0000-000000000002', '60000000-0000-0000-0000-000000000005', 'contributor', 'active');

insert into public.github_work_items (
  github_item_id, github_repository_id, item_number, item_type, title, html_url,
  state, author_login, labels, created_at, updated_at
) values
  (8001, 7001, 1, 'issue', 'Add a search filter', 'https://github.com/oss-club/public-project/issues/1', 'open', 'maintainer', array['good first issue'], now(), now()),
  (8002, 7001, 2, 'issue', 'Document the API', 'https://github.com/oss-club/public-project/issues/2', 'open', 'maintainer', '{}', now(), now()),
  (8003, 7001, 3, 'issue', 'Improve error handling', 'https://github.com/oss-club/public-project/issues/3', 'open', 'maintainer', '{}', now(), now()),
  (8004, 7001, 4, 'issue', 'Add integration coverage', 'https://github.com/oss-club/public-project/issues/4', 'open', 'maintainer', '{}', now(), now()),
  (8005, 7001, 5, 'issue', 'Resolve an old bug', 'https://github.com/oss-club/public-project/issues/5', 'closed', 'maintainer', '{}', now(), now()),
  (8006, 7001, 6, 'pull_request', 'An open pull request', 'https://github.com/oss-club/public-project/pull/6', 'open', 'contributor', '{}', now(), now()),
  (8007, 7002, 7, 'issue', 'Members-only issue', 'https://github.com/oss-club/members-project/issues/7', 'open', 'maintainer', '{}', now(), now());

select ok(
  not has_table_privilege('authenticated', 'public.contribution_requests', 'INSERT'),
  'authenticated users cannot bypass request RPC validation'
);
select ok(
  has_table_privilege('anon', 'public.open_contribution_issues', 'SELECT'),
  'anonymous visitors can query the filtered issue directory'
);

set local role anon;
select is(
  (select count(*) from public.open_contribution_issues),
  4::bigint,
  'public issue discovery excludes closed issues, pull requests, and members-only projects'
);
reset role;

set local role authenticated;
select set_config(
  'request.jwt.claims',
  '{"sub":"60000000-0000-0000-0000-000000000002","role":"authenticated","aal":"aal1"}',
  true
);
select is(
  (select count(*) from public.open_contribution_issues),
  4::bigint,
  'registered users see only contribution issues allowed by project visibility'
);
select is(
  public.submit_contribution_request(
    '61000000-0000-0000-0000-000000000001',
    8001,
    'contributor-handle',
    'I can implement and test the filter.'
  ) is not null,
  true,
  'verified users can submit a request for an open issue'
);
select is(
  (select status from public.contribution_requests where requester_id = auth.uid() and github_item_id = 8001),
  'submitted',
  'new requests start in submitted status'
);
select is(
  (select github_username from public.contribution_requests where requester_id = auth.uid() and github_item_id = 8001),
  'verified-contributor',
  'a verified GitHub username overrides a self-reported handle'
);
select is(
  (select github_account_record_id from public.contribution_requests where requester_id = auth.uid() and github_item_id = 8001),
  '63000000-0000-0000-0000-000000000001'::uuid,
  'a contribution request retains the linked account record for historical attribution'
);
select is(
  (select count(*) from public.contribution_request_history h
    join public.contribution_requests r on r.id = h.request_id
    where r.requester_id = auth.uid() and r.github_item_id = 8001),
  1::bigint,
  'submission creates its initial status-history entry'
);
select throws_ok(
  $$select public.submit_contribution_request(
    '61000000-0000-0000-0000-000000000001', 8001, 'contributor-handle', ''
  )$$,
  '23505',
  'duplicate key value violates unique constraint "contribution_requests_one_active_per_requester_idx"',
  'a requester cannot create duplicate active requests for one issue'
);
select throws_ok(
  $$select public.submit_contribution_request(
    '61000000-0000-0000-0000-000000000002', 8007, 'contributor-handle', ''
  )$$,
  '22023',
  'This issue is no longer available for contribution requests',
  'users cannot request an issue from a project they cannot access'
);
select throws_ok(
  $$select public.submit_contribution_request(
    '61000000-0000-0000-0000-000000000001', 8005, 'contributor-handle', ''
  )$$,
  '22023',
  'This issue is no longer available for contribution requests',
  'closed issues cannot be requested'
);
select throws_ok(
  $$select public.submit_contribution_request(
    '61000000-0000-0000-0000-000000000001', 8002, 'not a valid handle', ''
  )$$,
  '22023',
  'Enter a valid GitHub username',
  'submission validates GitHub usernames'
);
select is(
  (select count(*) from public.contribution_requests),
  1::bigint,
  'requesters cannot read requests belonging to other users'
);
select set_config(
  'request.jwt.claims',
  '{"sub":"60000000-0000-0000-0000-000000000006","role":"authenticated","aal":"aal1"}',
  true
);
select throws_ok(
  $$select public.submit_contribution_request(
    '61000000-0000-0000-0000-000000000001', 8002, 'unverified-handle', ''
  )$$,
  '42501',
  'Verify your email address before requesting an issue',
  'unverified users cannot submit requests directly through the database API'
);
reset role;

insert into public.contribution_requests (
  id, project_id, github_item_id, requester_id, github_username,
  project_title, repository_full_name, issue_number, issue_title, issue_url
) values (
  '62000000-0000-0000-0000-000000000001',
  '61000000-0000-0000-0000-000000000001',
  8003,
  '60000000-0000-0000-0000-000000000002',
  'contributor-handle',
  'Public Project', 'oss-club/public-project', 3, 'Improve error handling',
  'https://github.com/oss-club/public-project/issues/3'
);
insert into public.contribution_request_history (request_id, actor_id, to_status)
values (
  '62000000-0000-0000-0000-000000000001',
  '60000000-0000-0000-0000-000000000002',
  'submitted'
);

set local role authenticated;
select set_config(
  'request.jwt.claims',
  '{"sub":"60000000-0000-0000-0000-000000000004","role":"authenticated","aal":"aal2"}',
  true
);
select is(
  (select count(*) from public.contribution_requests),
  0::bigint,
  'unrelated users cannot read private contribution requests'
);
select throws_ok(
  $$select public.transition_contribution_request(
    '62000000-0000-0000-0000-000000000001', 'under_review', null
  )$$,
  '42501',
  'Active project maintainers with MFA are required to review contribution requests',
  'non-maintainers cannot review requests even with MFA'
);
reset role;

set local role authenticated;
select set_config(
  'request.jwt.claims',
  '{"sub":"60000000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal1"}',
  true
);
select throws_ok(
  $$select public.transition_contribution_request(
    '62000000-0000-0000-0000-000000000001', 'under_review', null
  )$$,
  '42501',
  'Active project maintainers with MFA are required to review contribution requests',
  'project leads must satisfy MFA before reviewing requests'
);
reset role;

set local role authenticated;
select set_config(
  'request.jwt.claims',
  '{"sub":"60000000-0000-0000-0000-000000000003","role":"authenticated","aal":"aal2"}',
  true
);
select is(
  public.transition_contribution_request(
    (select id from public.contribution_requests where github_item_id = 8001), 'under_review', 'Review started.'
  ) is not null,
  true,
  'active project maintainers can move a request into review'
);
select is(
  public.transition_contribution_request(
    (select id from public.contribution_requests where github_item_id = 8001), 'approved', 'Looks good.'
  ) is not null,
  true,
  'active project maintainers can approve requests under review'
);
select is(
  (select status from public.contribution_requests where github_item_id = 8001),
  'approved',
  'approval is recorded as a platform status'
);
select ok(
  (select decided_at is not null and reviewed_by = auth.uid()
    from public.contribution_requests where github_item_id = 8001),
  'approval stores reviewer and decision timestamps'
);
select is(
  (select count(*) from public.contribution_request_history h
    join public.contribution_requests r on r.id = h.request_id
    where r.github_item_id = 8001),
  3::bigint,
  'each submission and review transition is recorded'
);
select throws_ok(
  $$select public.transition_contribution_request(
    (select id from public.contribution_requests where github_item_id = 8001), 'rejected', 'No.'
  )$$,
  '22023',
  'Only requests under review can be rejected',
  'terminal requests cannot be reviewed again'
);
select throws_ok(
  $$select public.transition_contribution_request(
    (select id from public.contribution_requests where github_item_id = 8001), 'withdrawn', null
  )$$,
  '42501',
  'Only the requester can withdraw this request',
  'maintainers cannot withdraw a request on behalf of its requester'
);

reset role;
set local role authenticated;
select set_config(
  'request.jwt.claims',
  '{"sub":"60000000-0000-0000-0000-000000000002","role":"authenticated","aal":"aal1"}',
  true
);
select throws_ok(
  $$select public.transition_contribution_request(
    (select id from public.contribution_requests where github_item_id = 8001), 'withdrawn', null
  )$$,
  '22023',
  'Only submitted or in-review requests can be withdrawn',
  'requesters cannot withdraw an already approved request'
);
select lives_ok(
  $$select public.submit_contribution_request(
    '61000000-0000-0000-0000-000000000001', 8002, 'contributor-handle', 'I can document this.'
  )$$,
  'requesters can submit a request for a separate open issue'
);
select lives_ok(
  $$select public.transition_contribution_request(
    (select id from public.contribution_requests where github_item_id = 8002), 'withdrawn', null
  )$$,
  'requesters can withdraw a submitted request'
);
select is(
  (select status from public.contribution_requests where github_item_id = 8002),
  'withdrawn',
  'withdrawal is recorded as a terminal status'
);
select ok(
  (select withdrawn_at is not null from public.contribution_requests where github_item_id = 8002),
  'withdrawal stores its timestamp'
);
select is(
  (select count(*) from public.contribution_request_history h
    join public.contribution_requests r on r.id = h.request_id
    where r.github_item_id = 8002),
  2::bigint,
  'withdrawal appends a history entry'
);

set local role authenticated;
select set_config(
  'request.jwt.claims',
  '{"sub":"60000000-0000-0000-0000-000000000003","role":"authenticated","aal":"aal2"}',
  true
);
select lives_ok(
  $$select public.transition_contribution_request(
    '62000000-0000-0000-0000-000000000001', 'under_review', null
  )$$,
  'maintainers can review another users request'
);
select throws_ok(
  $$select public.transition_contribution_request(
    '62000000-0000-0000-0000-000000000001', 'rejected', null
  )$$,
  '22023',
  'Add a reason before rejecting a request',
  'rejection requires explanatory notes'
);
select lives_ok(
  $$select public.transition_contribution_request(
    '62000000-0000-0000-0000-000000000001', 'rejected', 'Please add reproduction steps.'
  )$$,
  'maintainers can reject a request with feedback'
);

reset role;
insert into public.contribution_requests (
  id, project_id, github_item_id, requester_id, github_username,
  project_title, repository_full_name, issue_number, issue_title, issue_url
) values (
  '62000000-0000-0000-0000-000000000002',
  '61000000-0000-0000-0000-000000000001',
  8004,
  '60000000-0000-0000-0000-000000000004',
  'outsider-handle',
  'Public Project', 'oss-club/public-project', 4, 'Add integration coverage',
  'https://github.com/oss-club/public-project/issues/4'
);

set local role authenticated;
select set_config(
  'request.jwt.claims',
  '{"sub":"60000000-0000-0000-0000-000000000003","role":"authenticated","aal":"aal2"}',
  true
);
select lives_ok(
  $$select public.transition_contribution_request(
    '62000000-0000-0000-0000-000000000002', 'expired', 'Issue is no longer being worked on.'
  )$$,
  'maintainers can expire stale requests'
);
select ok(
  (select expired_at is not null
    from public.contribution_requests
    where id = '62000000-0000-0000-0000-000000000002'),
  'expiration stores its timestamp'
);

select * from finish();
rollback;

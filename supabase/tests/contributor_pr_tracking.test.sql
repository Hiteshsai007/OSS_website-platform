begin;

select plan(24);

-- Test users:
--   1. Verified contributor (Alice) - member of private project
--   2. Verified outsider (Bob) - NOT a member of private project
--   3. Verified bystander (Cara) - separate GitHub handle, should never see Alice's PRs
insert into auth.users (
  id, instance_id, aud, role, email, encrypted_password,
  email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at
) values
  (
    '88000000-0000-4000-8000-000000000001',
    '00000000-0000-0000-0000-000000000000',
    'authenticated', 'authenticated', 'pr-alice@ossclub.example', 'hashed',
    now(), '{"provider":"email","providers":["email"]}'::jsonb, '{"full_name":"Alice PR"}'::jsonb, now(), now()
  ),
  (
    '88000000-0000-4000-8000-000000000002',
    '00000000-0000-4000-8000-000000000000',
    'authenticated', 'authenticated', 'pr-bob@ossclub.example', 'hashed',
    now(), '{"provider":"email","providers":["email"]}'::jsonb, '{"full_name":"Bob PR"}'::jsonb, now(), now()
  ),
  (
    '88000000-0000-4000-8000-000000000003',
    '00000000-0000-0000-0000-000000000000',
    'authenticated', 'authenticated', 'pr-cara@ossclub.example', 'hashed',
    now(), '{"provider":"email","providers":["email"]}'::jsonb, '{"full_name":"Cara PR"}'::jsonb, now(), now()
  );

update public.profiles
set display_name = 'Alice PR', account_status = 'active'
where id = '88000000-0000-4000-8000-000000000001';

update public.profiles
set display_name = 'Bob PR', account_status = 'active'
where id = '88000000-0000-4000-8000-000000000002';

update public.profiles
set display_name = 'Cara PR', account_status = 'active'
where id = '88000000-0000-4000-8000-000000000003';

-- Verified GitHub accounts (note column name: github_account_id)
insert into public.github_accounts (user_id, github_account_id, username, profile_url, verified_at) values
  ('88000000-0000-4000-8000-000000000001', 881001, 'alice-pr', 'https://github.com/alice-pr', now() - interval '30 days'),
  ('88000000-0000-4000-8000-000000000002', 881002, 'bob-pr', 'https://github.com/bob-pr', now() - interval '30 days'),
  ('88000000-0000-4000-8000-000000000003', 881003, 'cara-pr', 'https://github.com/cara-pr', now() - interval '30 days');

-- Repositories: 1 primary public, 1 private, 1 additional public repo linked via project_repositories
insert into public.github_repositories (
  github_repository_id, owner_login, name, full_name, repository_url,
  description, language, stargazers_count, forks_count, open_issues_count,
  is_private, is_archived, github_updated_at
) values
  (
    882001, 'oss-club', 'pr-public-repo', 'oss-club/pr-public-repo',
    'https://github.com/oss-club/pr-public-repo', 'Public test repo', 'TypeScript',
    10, 2, 3, false, false, now()
  ),
  (
    882002, 'oss-club', 'pr-private-repo', 'oss-club/pr-private-repo',
    'https://github.com/oss-club/pr-private-repo', 'Private test repo', 'TypeScript',
    0, 0, 1, true, false, now()
  ),
  (
    882003, 'oss-club', 'pr-public-extra-repo', 'oss-club/pr-public-extra-repo',
    'https://github.com/oss-club/pr-public-extra-repo', 'Additional repo for public project', 'TypeScript',
    4, 1, 2, false, false, now()
  );

-- Projects linked to primary repos
insert into public.projects (
  id, slug, title, summary, description, category, status, visibility, source,
  repository_url, github_repository_id
) values
  (
    '88300000-0000-4000-8000-000000000001',
    'pr-public-project',
    'PR Public Project',
    'Public project for PR status tracking.',
    'Public project used to verify PR review states and recognition linkage.',
    'developer_tools', 'active', 'public', 'github_org',
    'https://github.com/oss-club/pr-public-repo', 882001
  ),
  (
    '88300000-0000-4000-8000-000000000002',
    'pr-private-project',
    'PR Private Project',
    'Private project for member-only PR tracking.',
    'Private project used to verify strict private-repo isolation.',
    'developer_tools', 'active', 'members', 'github_org',
    'https://github.com/oss-club/pr-private-repo', 882002
  );

-- Attach additional repository 882003 to PR Public Project via project_repositories
insert into public.project_repositories (
  project_id, github_repository_id, owner_login, name, full_name, slug, html_url, is_primary, is_private, is_active
) values (
  '88300000-0000-4000-8000-000000000001',
  882003,
  'oss-club',
  'pr-public-extra-repo',
  'oss-club/pr-public-extra-repo',
  'pr-public-extra-repo',
  'https://github.com/oss-club/pr-public-extra-repo',
  false,
  false,
  true
);

-- Alice is an active member of the private project; Bob is NOT
insert into public.project_members (project_id, user_id, role, status) values
  ('88300000-0000-4000-8000-000000000002', '88000000-0000-4000-8000-000000000001', 'contributor', 'active');

-- Issue + Contribution request for Alice on public repo (#10)
insert into public.github_work_items (
  github_item_id, github_repository_id, item_number, item_type, title, html_url,
  state, author_login, created_at, updated_at
) values (
  884010, 882001, 10, 'issue', 'Add contributor PR tracker',
  'https://github.com/oss-club/pr-public-repo/issues/10',
  'open', 'maintainer-x', now() - interval '10 days', now() - interval '9 days'
);

insert into public.contribution_requests (
  id, project_id, github_item_id, requester_id, github_username,
  project_title, repository_full_name, issue_number, issue_title, issue_url, status
) values (
  '88500000-0000-4000-8000-000000000001',
  '88300000-0000-4000-8000-000000000001',
  884010,
  '88000000-0000-4000-8000-000000000001',
  'alice-pr',
  'PR Public Project',
  'oss-club/pr-public-repo',
  10,
  'Add contributor PR tracker',
  'https://github.com/oss-club/pr-public-repo/issues/10',
  'approved'
);

-- Alice's PRs covering all 6 states + multi-reviewer precedence + additional repo + private repo:
insert into public.github_work_items (
  github_item_id, github_repository_id, item_number, item_type, title, html_url,
  state, author_login, is_draft, is_merged, merged_at, closed_at,
  review_state, reviewer_login, reviewed_at, created_at, updated_at
) values
  (
    884101, 882001, 101, 'pull_request', 'WIP: initial setup',
    'https://github.com/oss-club/pr-public-repo/pull/101',
    'open', 'alice-pr', true, false, null, null,
    null, null, null, now() - interval '6 days', now() - interval '6 days'
  ),
  (
    884102, 882001, 102, 'pull_request', 'Refactor loader helpers',
    'https://github.com/oss-club/pr-public-repo/pull/102',
    'open', 'alice-pr', false, false, null, null,
    null, null, null, now() - interval '5 days', now() - interval '5 days'
  ),
  (
    -- Reviewer A requested changes; Reviewer B later approved -> overall status MUST remain changes_requested!
    884103, 882001, 103, 'pull_request', 'Fix edge-case validation',
    'https://github.com/oss-club/pr-public-repo/pull/103',
    'open', 'alice-pr', false, false, null, null,
    'approved', 'reviewer-b', now() - interval '3 days', now() - interval '4 days', now() - interval '3 days'
  ),
  (
    884104, 882001, 104, 'pull_request', 'Implement PR tracker for #10',
    'https://github.com/oss-club/pr-public-repo/pull/104',
    'open', 'alice-pr', false, false, null, null,
    'approved', 'lead-reviewer', now() - interval '3 days', now() - interval '3 days', now() - interval '3 days'
  ),
  (
    884105, 882001, 105, 'pull_request', 'Ship verified score card',
    'https://github.com/oss-club/pr-public-repo/pull/105',
    'closed', 'alice-pr', false, true, now() - interval '2 days', now() - interval '2 days',
    'approved', 'lead-reviewer', now() - interval '2 days', now() - interval '2 days', now() - interval '2 days'
  ),
  (
    884106, 882001, 106, 'pull_request', 'Superseded experiment',
    'https://github.com/oss-club/pr-public-repo/pull/106',
    'closed', 'alice-pr', false, false, null, now() - interval '1 day',
    null, null, null, now() - interval '2 days', now() - interval '1 day'
  ),
  (
    884107, 882001, 107, 'pull_request', 'Recently merged docs fix',
    'https://github.com/oss-club/pr-public-repo/pull/107',
    'closed', 'alice-pr', false, true, now() - interval '2 hours', now() - interval '2 hours',
    'approved', 'lead-reviewer', now() - interval '3 hours', now() - interval '5 hours', now() - interval '2 hours'
  ),
  (
    884108, 882002, 108, 'pull_request', 'Private internal tooling update',
    'https://github.com/oss-club/pr-private-repo/pull/108',
    'closed', 'alice-pr', false, true, now() - interval '1 hour', now() - interval '1 hour',
    'approved', 'lead-reviewer', now() - interval '2 hours', now() - interval '3 hours', now() - interval '1 hour'
  ),
  (
    884109, 882003, 109, 'pull_request', 'Additional repo CLI helper',
    'https://github.com/oss-club/pr-public-extra-repo/pull/109',
    'open', 'alice-pr', false, false, null, null,
    null, null, null, now() - interval '1 hour', now() - interval '1 hour'
  ),
  (
    884201, 882002, 201, 'pull_request', 'Bob private repo PR',
    'https://github.com/oss-club/pr-private-repo/pull/201',
    'open', 'bob-pr', false, false, null, null,
    null, null, null, now() - interval '1 hour', now() - interval '1 hour'
  );

-- Durable PR review rows:
--   PR #102: commented by reviewer-two -> in_review
--   PR #103: changes_requested by reviewer-a, later approved by reviewer-b -> overall still changes_requested
insert into public.github_pr_reviews (
  github_item_id, github_repository_id, item_number, reviewer_login, review_state, reviewed_at
) values
  (884102, 882001, 102, 'reviewer-two', 'commented', now() - interval '4 days'),
  (884103, 882001, 103, 'reviewer-a', 'changes_requested', now() - interval '4 days'),
  (884103, 882001, 103, 'reviewer-b', 'approved', now() - interval '3 days')
on conflict (github_item_id, reviewer_login_lower) do update set
  review_state = excluded.review_state,
  reviewed_at = excluded.reviewed_at;

-- Verified score event for PR #105 (+30 pts)
insert into public.contribution_score_events (
  user_id, source_type, source_ref, title, source_url, points_base, points_awarded, occurred_at
) values (
  '88000000-0000-4000-8000-000000000001',
  'merged_pr',
  'gh_pr:884105',
  'Ship verified score card',
  'https://github.com/oss-club/pr-public-repo/pull/105',
  30,
  30,
  now() - interval '2 days'
);

-- 1-2. Privilege hygiene
select ok(
  not has_function_privilege('anon', 'public.list_my_contributor_pull_requests(integer, text, boolean)', 'EXECUTE'),
  'anon cannot execute list_my_contributor_pull_requests'
);

select ok(
  has_function_privilege('authenticated', 'public.list_my_contributor_pull_requests(integer, text, boolean)', 'EXECUTE'),
  'authenticated can execute list_my_contributor_pull_requests'
);

-- Act as Alice (verified authenticated user)
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"88000000-0000-4000-8000-000000000001","role":"authenticated","aal":"aal1"}', true);

-- 3. Alice with include_private = true sees all 9 authorized PRs (7 primary public + 1 additional public + 1 private)
select is(
  (select count(*)::integer from public.list_my_contributor_pull_requests(50, 'all', true)),
  9,
  'Alice sees 8 public PRs (including additional project_repositories repo) + 1 private PR when include_private=true'
);

-- 4. Alice with include_private = false sees ONLY her 8 public PRs
select is(
  (select count(*)::integer from public.list_my_contributor_pull_requests(50, 'all', false)),
  8,
  'include_private=false excludes private repository PRs even for authorized project members'
);

-- 5. Additional repository PR (#109) resolves to PR Public Project
select is(
  (select project_slug from public.list_my_contributor_pull_requests(50, 'all', true) where github_item_id = 884109),
  'pr-public-project',
  'Additional repository attached via project_repositories resolves to its project'
);

-- 6-12. Verify all 6 derived PR states + multi-reviewer changes_requested precedence
select is(
  (select pr_status from public.list_my_contributor_pull_requests(50, 'all', true) where github_item_id = 884101),
  'open',
  'PR #101 with no reviews is open'
);

select is(
  (select pr_status from public.list_my_contributor_pull_requests(50, 'all', true) where github_item_id = 884102),
  'in_review',
  'PR #102 with commented github_pr_reviews entry is in_review'
);

select is(
  (select latest_reviewer_login from public.list_my_contributor_pull_requests(50, 'all', true) where github_item_id = 884102),
  'reviewer-two',
  'PR #102 surfaces latest_reviewer_login from github_pr_reviews'
);

select is(
  (select pr_status from public.list_my_contributor_pull_requests(50, 'all', true) where github_item_id = 884103),
  'changes_requested',
  'PR #103 remains changes_requested even when a second reviewer later approves'
);

select is(
  (select latest_reviewer_login from public.list_my_contributor_pull_requests(50, 'all', true) where github_item_id = 884103),
  'reviewer-b',
  'PR #103 still reports the most recent reviewer independently of overall status'
);

select is(
  (select pr_status from public.list_my_contributor_pull_requests(50, 'all', true) where github_item_id = 884104),
  'approved',
  'PR #104 with approved review is approved'
);

select is(
  (select pr_status from public.list_my_contributor_pull_requests(50, 'all', true) where github_item_id = 884105),
  'merged',
  'PR #105 with is_merged=true is merged'
);

select is(
  (select pr_status from public.list_my_contributor_pull_requests(50, 'all', true) where github_item_id = 884106),
  'closed',
  'PR #106 closed without merge is closed'
);

-- 14-16. Linked contribution request matches ONLY PRs that explicitly reference #10
select is(
  (select linked_issue_number from public.list_my_contributor_pull_requests(50, 'all', true) where github_item_id = 884104),
  10,
  'PR #104 referencing #10 links to Alice approved contribution request for issue #10'
);

select is(
  (select linked_request_status from public.list_my_contributor_pull_requests(50, 'all', true) where github_item_id = 884104),
  'approved',
  'PR #104 exposes linked contribution request status'
);

select is(
  (select linked_request_id from public.list_my_contributor_pull_requests(50, 'all', true) where github_item_id = 884101),
  null::uuid,
  'Unrelated PR #101 without #10 reference does not falsely link to issue #10 request'
);

-- 17-20. Recognition linkage statuses
select is(
  (select recognition_status from public.list_my_contributor_pull_requests(50, 'all', true) where github_item_id = 884105),
  'counted',
  'PR #105 backed by contribution_score_events has recognition_status = counted'
);

select is(
  (select recognition_points from public.list_my_contributor_pull_requests(50, 'all', true) where github_item_id = 884105),
  30,
  'PR #105 surfaces exact awarded recognition points (30)'
);

select is(
  (select recognition_status from public.list_my_contributor_pull_requests(50, 'all', true) where github_item_id = 884107),
  'pending_recalculation',
  'Recently merged public PR #107 without score event yet reports pending_recalculation'
);

select is(
  (select recognition_status from public.list_my_contributor_pull_requests(50, 'all', true) where github_item_id = 884108),
  'private_repo_ineligible',
  'Merged private repo PR #108 reports private_repo_ineligible'
);

-- 21. Status filter works
select is(
  (select count(*)::integer from public.list_my_contributor_pull_requests(50, 'changes_requested', true)),
  1,
  'status filter returns only matching pull requests'
);

-- 22. Unauthorized user (Bob) is NOT a member of private project -> cannot see private repo PR
select set_config('request.jwt.claims', '{"sub":"88000000-0000-4000-8000-000000000002","role":"authenticated","aal":"aal1"}', true);

select is(
  (select count(*)::integer from public.list_my_contributor_pull_requests(50, 'all', true)),
  0,
  'Unauthorized non-member cannot view private repository PRs'
);

-- 23. Cross-user isolation: Cara cannot see any of Alice PRs
select set_config('request.jwt.claims', '{"sub":"88000000-0000-4000-8000-000000000003","role":"authenticated","aal":"aal1"}', true);

select is(
  (select count(*)::integer from public.list_my_contributor_pull_requests(50, 'all', true)),
  0,
  'Separate authenticated user sees zero PRs authored by other contributors'
);

-- 24. Invalid status filter raises 22023
select throws_ok(
  $$select * from public.list_my_contributor_pull_requests(50, 'invalid_status', true)$$,
  '22023',
  'Invalid pull request status filter',
  'Invalid status filter raises SQLSTATE 22023'
);

select * from finish();

rollback;

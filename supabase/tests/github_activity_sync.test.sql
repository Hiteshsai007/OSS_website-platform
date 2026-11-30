begin;

select plan(23);

insert into public.projects (
  id, slug, title, summary, category, status, source, repository_url, github_repository_id
) values (
  '70000000-0000-0000-0000-000000000001',
  'activity-sample',
  'Activity Sample',
  'A repository used by GitHub activity sync tests.',
  'tools',
  'active',
  'github_org',
  'https://github.com/oss-club/sample',
  12345
);

select ok(
  not has_function_privilege(
    'anon',
    'public.process_github_activity_delivery(text,text,text,jsonb,jsonb,jsonb,jsonb)',
    'EXECUTE'
  ),
  'anonymous callers cannot execute activity processing'
);
select ok(
  not has_function_privilege(
    'authenticated',
    'public.process_github_activity_delivery(text,text,text,jsonb,jsonb,jsonb,jsonb)',
    'EXECUTE'
  ),
  'authenticated callers cannot execute activity processing'
);
select ok(
  has_function_privilege(
    'service_role',
    'public.process_github_activity_delivery(text,text,text,jsonb,jsonb,jsonb,jsonb)',
    'EXECUTE'
  ),
  'service role can execute activity processing'
);
select ok(
  not has_table_privilege('anon', 'public.github_webhook_events', 'SELECT'),
  'anonymous callers cannot inspect webhook deliveries'
);

set local role service_role;
select set_config('request.jwt.claims', '{"role":"service_role"}', true);

select lives_ok(
  $$insert into public.github_repositories (
    github_repository_id, owner_login, name, full_name, repository_url,
    description, language, stargazers_count, forks_count, open_issues_count,
    is_private, is_archived, github_updated_at
  ) values (
    12345, 'oss-club', 'sample', 'oss-club/sample',
    'https://github.com/oss-club/sample', 'Sample repo', 'TypeScript',
    5, 1, 2, false, false, '2026-11-30T12:00:00Z'
  )$$,
  'repository metadata is available for activity processing'
);
select lives_ok(
  $$select public.process_github_activity_delivery(
    'activity-issue-opened',
    'issues',
    'opened',
    '{"id":12345}'::jsonb,
    '{
      "id": 22345,
      "number": 7,
      "title": "Add accessible search",
      "html_url": "https://github.com/oss-club/sample/issues/7",
      "state": "open",
      "user": {"login": "contributor"},
      "labels": [{"name": "good first issue"}],
      "created_at": "2026-11-28T12:00:00Z",
      "updated_at": "2026-11-29T12:00:00Z",
      "closed_at": null
    }'::jsonb,
    null,
    null
  )$$,
  'opened issue events create a cached work item'
);
select is(
  (select count(*) from public.github_work_items where github_item_id = 22345),
  1::bigint,
  'issue events create one stable GitHub item'
);
select is(
  (select labels from public.github_work_items where github_item_id = 22345),
  array['good first issue']::text[],
  'issue labels are synchronized'
);
select is(
  public.process_github_activity_delivery(
    'activity-issue-opened',
    'issues',
    'opened',
    '{"id":12345}'::jsonb,
    null,
    null,
    null
  ),
  false,
  'duplicate activity deliveries are idempotent'
);
select lives_ok(
  $$select public.process_github_activity_delivery(
    'activity-issue-closed',
    'issues',
    'closed',
    '{"id":12345}'::jsonb,
    '{
      "id": 22345,
      "number": 7,
      "title": "Add accessible search",
      "html_url": "https://github.com/oss-club/sample/issues/7",
      "state": "closed",
      "user": {"login": "contributor"},
      "labels": [{"name": "good first issue"}],
      "created_at": "2026-11-28T12:00:00Z",
      "updated_at": "2026-11-30T12:00:00Z",
      "closed_at": "2026-11-30T12:00:00Z"
    }'::jsonb,
    null,
    null
  )$$,
  'closed issue events update the cached state'
);
select is(
  (select state from public.github_work_items where github_item_id = 22345),
  'closed',
  'latest issue state is stored'
);
select lives_ok(
  $$select public.process_github_activity_delivery(
    'activity-issue-stale',
    'issues',
    'reopened',
    '{"id":12345}'::jsonb,
    '{
      "id": 22345,
      "number": 7,
      "title": "Add accessible search",
      "html_url": "https://github.com/oss-club/sample/issues/7",
      "state": "open",
      "user": {"login": "contributor"},
      "labels": [],
      "created_at": "2026-11-28T12:00:00Z",
      "updated_at": "2026-11-29T12:00:00Z",
      "closed_at": null
    }'::jsonb,
    null,
    null
  )$$,
  'stale issue deliveries are safely accepted'
);
select is(
  (select state from public.github_work_items where github_item_id = 22345),
  'closed',
  'out-of-order webhooks do not revert newer issue state'
);
select lives_ok(
  $$select public.process_github_activity_delivery(
    'activity-pr-opened',
    'pull_request',
    'opened',
    '{"id":12345}'::jsonb,
    null,
    '{
      "id": 33445,
      "number": 8,
      "title": "Implement accessible search",
      "html_url": "https://github.com/oss-club/sample/pull/8",
      "state": "open",
      "user": {"login": "contributor"},
      "labels": [],
      "created_at": "2026-11-28T12:00:00Z",
      "updated_at": "2026-11-30T12:00:00Z",
      "closed_at": null,
      "draft": true,
      "merged": false,
      "merged_at": null
    }'::jsonb,
    null
  )$$,
  'pull request events create cached reviewable work items'
);
select is(
  (select is_draft from public.github_work_items where github_item_id = 33445),
  true,
  'draft status is synchronized'
);
select lives_ok(
  $$select public.process_github_activity_delivery(
    'activity-pr-review',
    'pull_request_review',
    'submitted',
    '{"id":12345}'::jsonb,
    null,
    '{
      "id": 33445,
      "number": 8,
      "title": "Implement accessible search",
      "html_url": "https://github.com/oss-club/sample/pull/8",
      "state": "open",
      "user": {"login": "contributor"},
      "labels": [],
      "created_at": "2026-11-28T12:00:00Z",
      "updated_at": "2026-11-30T12:00:00Z",
      "closed_at": null,
      "draft": false,
      "merged": false,
      "merged_at": null
    }'::jsonb,
    '{
      "state": "changes_requested",
      "submitted_at": "2026-11-30T13:00:00Z",
      "user": {"login": "reviewer"}
    }'::jsonb
  )$$,
  'pull request reviews update review status'
);
select is(
  (select review_state from public.github_work_items where github_item_id = 33445),
  'changes_requested',
  'latest review state is stored'
);
select is(
  (select reviewer_login from public.github_work_items where github_item_id = 33445),
  'reviewer',
  'reviewer attribution is stored'
);
select lives_ok(
  $$select public.process_github_activity_delivery(
    'activity-pr-merged',
    'pull_request',
    'closed',
    '{"id":12345}'::jsonb,
    null,
    '{
      "id": 33445,
      "number": 8,
      "title": "Implement accessible search",
      "html_url": "https://github.com/oss-club/sample/pull/8",
      "state": "closed",
      "user": {"login": "contributor"},
      "labels": [],
      "created_at": "2026-11-28T12:00:00Z",
      "updated_at": "2026-11-30T14:00:00Z",
      "closed_at": "2026-11-30T14:00:00Z",
      "draft": false,
      "merged": true,
      "merged_at": "2026-11-30T14:00:00Z"
    }'::jsonb,
    null
  )$$,
  'merged pull request events update contribution state'
);
select is(
  (select is_merged from public.github_work_items where github_item_id = 33445),
  true,
  'merged status is synchronized'
);
select is(
  (select merged_at from public.github_work_items where github_item_id = 33445),
  '2026-11-30T14:00:00Z'::timestamptz,
  'merge timestamp is preserved'
);
select lives_ok(
  $$select public.process_github_activity_delivery(
    'activity-unlinked-issue',
    'issues',
    'opened',
    '{"id":99999}'::jsonb,
    '{
      "id": 44556,
      "number": 1,
      "title": "Unlinked issue",
      "html_url": "https://github.com/oss-club/unlinked/issues/1",
      "state": "open",
      "user": null,
      "labels": [],
      "created_at": "2026-11-29T12:00:00Z",
      "updated_at": "2026-11-30T12:00:00Z",
      "closed_at": null
    }'::jsonb,
    null,
    null
  )$$,
  'unlinked repository activity can be cached'
);

reset role;
set local role anon;
select set_config('request.jwt.claims', '{"role":"anon"}', true);
select is(
  (select count(*) from public.github_work_items),
  2::bigint,
  'public readers see activity only for linked public repositories'
);

select * from finish();
rollback;

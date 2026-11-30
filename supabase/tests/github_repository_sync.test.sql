begin;

select plan(15);

insert into public.projects (
  id, slug, title, summary, category, status, source, repository_url, github_repository_id
) values (
  '60000000-0000-0000-0000-000000000001',
  'sample-repository',
  'Sample Repository',
  'A repository used by the GitHub sync tests.',
  'tools',
  'active',
  'github_org',
  'https://github.com/oss-club/sample',
  12345
), (
  '60000000-0000-0000-0000-000000000002',
  'private-sample',
  'Private Sample',
  'A private repository used by the GitHub sync tests.',
  'tools',
  'active',
  'github_org',
  'https://github.com/oss-club/private-sample',
  55555
);

select ok(
  not has_function_privilege(
    'anon',
    'public.process_github_webhook_delivery(text,text,text,jsonb)',
    'EXECUTE'
  ),
  'anonymous callers cannot execute webhook processing'
);
select ok(
  not has_function_privilege(
    'authenticated',
    'public.process_github_webhook_delivery(text,text,text,jsonb)',
    'EXECUTE'
  ),
  'authenticated callers cannot execute webhook processing'
);
select ok(
  has_function_privilege(
    'service_role',
    'public.process_github_webhook_delivery(text,text,text,jsonb)',
    'EXECUTE'
  ),
  'service role can execute webhook processing'
);
select ok(
  not has_table_privilege('anon', 'public.github_webhook_events', 'SELECT'),
  'anonymous callers cannot inspect webhook delivery records'
);

set local role service_role;
select set_config('request.jwt.claims', '{"role":"service_role"}', true);

select lives_ok(
  $$select public.process_github_webhook_delivery(
    'delivery-1',
    'repository',
    'created',
    '{
      "id": 12345,
      "name": "sample",
      "full_name": "oss-club/sample",
      "html_url": "https://github.com/oss-club/sample",
      "description": "A synchronized description",
      "language": "TypeScript",
      "stargazers_count": 8,
      "forks_count": 3,
      "open_issues_count": 4,
      "private": false,
      "archived": false,
      "pushed_at": "2026-11-29T12:30:00Z",
      "updated_at": "2026-11-30T12:30:00Z",
      "owner": {"login": "oss-club"}
    }'::jsonb
  )$$,
  'a repository webhook synchronizes metadata'
);
select is(
  (select count(*) from public.github_repositories where github_repository_id = 12345),
  1::bigint,
  'repository metadata is stored once'
);
select is(
  (select full_name from public.github_repositories where github_repository_id = 12345),
  'oss-club/sample',
  'repository identity is synchronized'
);
select is(
  (select github_stars from public.projects where github_repository_id = 12345),
  8,
  'linked project statistics update from GitHub'
);
select is(
  (select repository_url from public.projects where github_repository_id = 12345),
  'https://github.com/oss-club/sample',
  'linked project URL follows GitHub metadata'
);
select is(
  public.process_github_webhook_delivery(
    'delivery-1',
    'repository',
    'created',
    null
  ),
  false,
  'duplicate delivery IDs are idempotent'
);
select lives_ok(
  $$select public.process_github_webhook_delivery(
    'delivery-2',
    'issues',
    'opened',
    null
  )$$,
  'unsupported event types are recorded without repository updates'
);
select is(
  (select outcome from public.github_webhook_events where delivery_id = 'delivery-2'),
  'ignored',
  'unsupported event outcome is explicit'
);
select lives_ok(
  $$select public.process_github_webhook_delivery(
    'delivery-3',
    'repository',
    'created',
    '{
      "id": 98765,
      "name": "unlinked",
      "full_name": "oss-club/unlinked",
      "html_url": "https://github.com/oss-club/unlinked",
      "description": null,
      "language": null,
      "stargazers_count": 0,
      "forks_count": 0,
      "open_issues_count": 0,
      "private": false,
      "archived": false,
      "pushed_at": null,
      "updated_at": "2026-11-30T12:30:00Z",
      "owner": {"login": "oss-club"}
    }'::jsonb
  )$$,
  'unlinked repository metadata can be synchronized'
);
select lives_ok(
  $$select public.process_github_webhook_delivery(
    'delivery-4',
    'repository',
    'created',
    '{
      "id": 55555,
      "name": "private-sample",
      "full_name": "oss-club/private-sample",
      "html_url": "https://github.com/oss-club/private-sample",
      "description": null,
      "language": null,
      "stargazers_count": 0,
      "forks_count": 0,
      "open_issues_count": 0,
      "private": true,
      "archived": false,
      "pushed_at": null,
      "updated_at": "2026-11-30T12:30:00Z",
      "owner": {"login": "oss-club"}
    }'::jsonb
  )$$,
  'private repository metadata can be synchronized'
);

reset role;
set local role anon;
select set_config('request.jwt.claims', '{"role":"anon"}', true);
select is(
  (select count(*) from public.github_repositories),
  1::bigint,
  'anonymous readers see only public repositories linked to visible projects'
);

select * from finish();
rollback;

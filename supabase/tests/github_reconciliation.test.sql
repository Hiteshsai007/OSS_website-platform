begin;

select plan(14);

select ok(
  not has_function_privilege(
    'anon',
    'public.record_github_webhook_failure(text,text,text)',
    'EXECUTE'
  ),
  'anonymous callers cannot record webhook failures'
);
select ok(
  not has_function_privilege(
    'authenticated',
    'public.clear_github_webhook_failure(text)',
    'EXECUTE'
  ),
  'authenticated callers cannot clear webhook failures'
);
select ok(
  has_function_privilege(
    'service_role',
    'public.process_github_repository_reconciliation(text,jsonb)',
    'EXECUTE'
  ),
  'service role can run repository reconciliation'
);
select ok(
  not has_table_privilege('anon', 'public.github_webhook_failures', 'SELECT'),
  'anonymous callers cannot inspect webhook failure records'
);

set local role service_role;
select set_config('request.jwt.claims', '{"role":"service_role"}', true);

select lives_ok(
  $$select public.record_github_webhook_failure('failed-delivery', 'issues', 'rpc_error')$$,
  'first webhook failure is recorded'
);
select lives_ok(
  $$select public.record_github_webhook_failure('failed-delivery', 'issues', 'timeout')$$,
  'a repeated webhook failure updates its record'
);
select is(
  (select count(*) from public.github_webhook_failures where delivery_id = 'failed-delivery'),
  1::bigint,
  'repeated failures retain one delivery record'
);
select is(
  (select attempt_count from public.github_webhook_failures where delivery_id = 'failed-delivery'),
  2,
  'repeated failures increment the attempt count'
);
select is(
  (select failure_code from public.github_webhook_failures where delivery_id = 'failed-delivery'),
  'timeout',
  'the latest failure code is retained'
);
select lives_ok(
  $$select public.clear_github_webhook_failure('failed-delivery')$$,
  'successful webhook processing clears its failure record'
);
select is(
  (select count(*) from public.github_webhook_failures where delivery_id = 'failed-delivery'),
  0::bigint,
  'cleared webhook failure is removed'
);
select is(
  public.process_github_repository_reconciliation(
    'reconcile-repository-12345',
    '{
      "id": 12345,
      "name": "sample",
      "full_name": "oss-club/sample",
      "html_url": "https://github.com/oss-club/sample",
      "description": null,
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
  ),
  true,
  'the repository snapshot is processed'
);
select is(
  public.process_github_repository_reconciliation(
    'reconcile-repository-12345',
    null
  ),
  false,
  'repeated reconciliation delivery IDs are idempotent'
);
select is(
  (select source from public.github_webhook_events where delivery_id = 'reconcile-repository-12345'),
  'reconciliation',
  'reconciliation events are distinguished from webhooks'
);

select * from finish();
rollback;

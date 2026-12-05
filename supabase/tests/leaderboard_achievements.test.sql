begin;
select plan(22);

-- Seed test users (leader, alice, bob, opted_out_carol, member_only_dave)
insert into auth.users (
  id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at
) values
  ('71000000-0000-0000-0000-000000000001', 'authenticated', 'authenticated', 'leader-rec@example.edu', 'x', now(), '{}'::jsonb, '{"full_name":"Leader One"}'::jsonb, now(), now()),
  ('71000000-0000-0000-0000-000000000002', 'authenticated', 'authenticated', 'alice-rec@example.edu', 'x', now(), '{}'::jsonb, '{"full_name":"Alice Builder"}'::jsonb, now(), now()),
  ('71000000-0000-0000-0000-000000000003', 'authenticated', 'authenticated', 'bob-rec@example.edu', 'x', now(), '{}'::jsonb, '{"full_name":"Bob Reviewer"}'::jsonb, now(), now()),
  ('71000000-0000-0000-0000-000000000004', 'authenticated', 'authenticated', 'carol-rec@example.edu', 'x', now(), '{}'::jsonb, '{"full_name":"Carol Private"}'::jsonb, now(), now()),
  ('71000000-0000-0000-0000-000000000005', 'authenticated', 'authenticated', 'dave-rec@example.edu', 'x', now(), '{}'::jsonb, '{"full_name":"Dave Member"}'::jsonb, now(), now());

update public.profiles
set display_name = 'Alice Builder', username = 'alice_dev', profile_visibility = 'public', leaderboard_visible = true, account_status = 'active'
where id = '71000000-0000-0000-0000-000000000002';

update public.profiles
set display_name = 'Bob Reviewer', username = 'bob_rev', profile_visibility = 'public', leaderboard_visible = true, account_status = 'active'
where id = '71000000-0000-0000-0000-000000000003';

update public.profiles
set display_name = 'Carol Private', username = 'carol_optout', profile_visibility = 'public', leaderboard_visible = false, account_status = 'active'
where id = '71000000-0000-0000-0000-000000000004';

update public.profiles
set display_name = 'Dave Member', username = 'dave_mem', profile_visibility = 'members', leaderboard_visible = true, account_status = 'active'
where id = '71000000-0000-0000-0000-000000000005';

-- Grant leader permissions
insert into public.user_permissions (user_id, permission_id, granted_by)
select '71000000-0000-0000-0000-000000000001', id, '71000000-0000-0000-0000-000000000001'
from public.permissions
where key in ('achievements.manage', 'leaderboard.manage')
on conflict do nothing;

-- Make Bob an active club member for members-only visibility assertions
insert into public.memberships (user_id, status, approved_at)
values ('71000000-0000-0000-0000-000000000003', 'active', now());

-- Link GitHub accounts, including an identity swap scenario on handle 'swapper_gh'
-- Alice held 'swapper_gh' until 2026-11-15, then disconnected; Bob linked 'swapper_gh' on 2026-11-20.
insert into public.github_accounts (user_id, github_account_id, username, profile_url, verified_at, disconnected_at) values
  ('71000000-0000-0000-0000-000000000002', 990001, 'swapper_gh', 'https://github.com/swapper_gh', '2026-10-01T00:00:00Z', '2026-11-15T00:00:00Z'),
  ('71000000-0000-0000-0000-000000000002', 990002, 'alice_new', 'https://github.com/alice_new', '2026-11-16T00:00:00Z', null),
  ('71000000-0000-0000-0000-000000000003', 990003, 'swapper_gh', 'https://github.com/swapper_gh', '2026-11-20T00:00:00Z', null),
  ('71000000-0000-0000-0000-000000000004', 990004, 'carol_gh', 'https://github.com/carol_gh', '2026-10-01T00:00:00Z', null),
  ('71000000-0000-0000-0000-000000000005', 990005, 'dave_gh', 'https://github.com/dave_gh', '2026-10-01T00:00:00Z', null);

-- Seed a public synced GitHub repository
insert into public.github_repositories (
  github_repository_id, owner_login, name, full_name, repository_url,
  stargazers_count, forks_count, open_issues_count, is_private, is_archived, github_updated_at
) values (
  880001, 'oss-club', 'core-platform', 'oss-club/core-platform', 'https://github.com/oss-club/core-platform',
  10, 2, 3, false, false, now()
);

-- Seed GitHub work items:
-- 1) Pre-swap PR by swapper_gh (2026-11-10 -> must belong to Alice, 30 pts)
-- 2) 4 PRs by alice_new on the same UTC day (2026-12-01 -> 3 earn 30 pts = 90 pts, 4th capped at 0 pts!)
-- 3) Self-review by alice_new on own PR (must be ignored!)
-- 4) Post-swap PR by swapper_gh (2026-12-02 -> must belong to Bob, 30 pts) + non-self review by bob on alice's PR (12 pts)
-- 5) PR by Carol (opted out, 30 pts) and Dave (members-only, 30 pts)
insert into public.github_work_items (
  github_item_id, github_repository_id, item_number, item_type, title, html_url, state,
  author_login, is_merged, merged_at, review_state, reviewer_login, reviewed_at, created_at, updated_at
) values
  (881001, 880001, 1, 'pull_request', 'Pre-swap PR', 'https://github.com/oss-club/core-platform/pull/1', 'closed', 'swapper_gh', true, '2026-11-10T10:00:00Z', null, null, null, '2026-11-09T10:00:00Z', '2026-11-10T10:00:00Z'),
  (881002, 880001, 2, 'pull_request', 'Same day PR 1', 'https://github.com/oss-club/core-platform/pull/2', 'closed', 'alice_new', true, '2026-12-01T01:00:00Z', 'approved', 'alice_new', '2026-12-01T01:05:00Z', '2026-12-01T00:00:00Z', '2026-12-01T01:05:00Z'),
  (881003, 880001, 3, 'pull_request', 'Same day PR 2', 'https://github.com/oss-club/core-platform/pull/3', 'closed', 'alice_new', true, '2026-12-01T02:00:00Z', 'approved', 'swapper_gh', '2026-12-01T02:10:00Z', '2026-12-01T00:00:00Z', '2026-12-01T02:10:00Z'),
  (881004, 880001, 4, 'pull_request', 'Same day PR 3', 'https://github.com/oss-club/core-platform/pull/4', 'closed', 'alice_new', true, '2026-12-01T03:00:00Z', null, null, null, '2026-12-01T00:00:00Z', '2026-12-01T03:00:00Z'),
  (881005, 880001, 5, 'pull_request', 'Same day PR 4 (capped)', 'https://github.com/oss-club/core-platform/pull/5', 'closed', 'alice_new', true, '2026-12-01T04:00:00Z', null, null, null, '2026-12-01T00:00:00Z', '2026-12-01T04:00:00Z'),
  (881006, 880001, 6, 'pull_request', 'Post-swap PR', 'https://github.com/oss-club/core-platform/pull/6', 'closed', 'swapper_gh', true, '2026-12-02T10:00:00Z', null, null, null, '2026-12-02T09:00:00Z', '2026-12-02T10:00:00Z'),
  (881007, 880001, 7, 'pull_request', 'Carol Opted Out PR', 'https://github.com/oss-club/core-platform/pull/7', 'closed', 'carol_gh', true, '2026-12-02T11:00:00Z', null, null, null, '2026-12-02T10:00:00Z', '2026-12-02T11:00:00Z'),
  (881008, 880001, 8, 'pull_request', 'Dave Members Only PR', 'https://github.com/oss-club/core-platform/pull/8', 'closed', 'dave_gh', true, '2026-12-02T12:00:00Z', null, null, null, '2026-12-02T11:00:00Z', '2026-12-02T12:00:00Z');

-- Run scheduled recalculation as service_role for reference date 2026-12-04
set local role service_role;
select set_config('request.jwt.claims', '{"role":"service_role"}', true);

select public.recalculate_contribution_scores_and_snapshots('2026-12-04T12:00:00Z', 'scheduled_cron');

reset role;

-- 1. Pre-swap PR attributed strictly to Alice, not Bob
select is(
  (select user_id from public.contribution_score_events where source_type = 'merged_pr' and source_ref = 'gh_pr:881001'),
  '71000000-0000-0000-0000-000000000002'::uuid,
  'pre-disconnect GitHub PR stays attributed to prior account holder (Alice)'
);

-- 2. Post-swap PR attributed strictly to Bob
select is(
  (select user_id from public.contribution_score_events where source_type = 'merged_pr' and source_ref = 'gh_pr:881006'),
  '71000000-0000-0000-0000-000000000003'::uuid,
  'post-disconnect GitHub PR attributed to new active account holder (Bob)'
);

-- 3. Self-review on PR #2 was NOT scored
select is(
  (select count(*)::integer from public.contribution_score_events where source_type = 'pr_review' and source_ref = 'gh_review:881002:alice_new'),
  0,
  'self-review on own pull request earns no score event'
);

-- 4. Peer review on PR #3 earned Bob 12 points
select is(
  (select points_awarded from public.contribution_score_events where source_type = 'pr_review' and source_ref = 'gh_review:881003:swapper_gh'),
  12,
  'peer review by Bob earns 12 points'
);

-- 5. Daily UTC cap enforces 0 points on 4th same-day merged PR for Alice
select is(
  (select points_awarded from public.contribution_score_events where source_type = 'merged_pr' and source_ref = 'gh_pr:881005'),
  0,
  '4th same-day merged PR is capped at 0 points'
);

select is(
  (select cap_reason from public.contribution_score_events where source_type = 'merged_pr' and source_ref = 'gh_pr:881005'),
  'daily_category_cap',
  'capped event records transparent daily_category_cap reason'
);

-- 6. All-time, monthly (2026-12), and yearly (2026) published snapshots exist
select is(
  (select count(*)::integer from public.leaderboard_snapshots where status = 'published' and period_key in ('all-time', '2026-12', '2026')),
  3,
  'recalculation publishes all_time, monthly, and yearly snapshots'
);

-- 7. Alice's all-time total = 30 (Nov PR) + 90 (3 Dec PRs) = 120 pts; monthly 2026-12 total = 90 pts
select is(
  (select e.total_points
   from public.leaderboard_snapshot_entries e
   join public.leaderboard_snapshots s on s.id = e.snapshot_id
   where s.period_key = 'all-time' and s.status = 'published' and e.user_id = '71000000-0000-0000-0000-000000000002'),
  120,
  'Alice all-time snapshot total equals 120 verified points'
);

select is(
  (select e.total_points
   from public.leaderboard_snapshot_entries e
   join public.leaderboard_snapshots s on s.id = e.snapshot_id
   where s.period_key = '2026-12' and s.status = 'published' and e.user_id = '71000000-0000-0000-0000-000000000002'),
  90,
  'Alice monthly 2026-12 snapshot total equals 90 verified points'
);

-- 8. Automated achievements issued for Alice (first-merged-pr + century-contributor)
select is(
  (select count(*)::integer
   from public.user_achievements ua
   join public.achievement_definitions ad on ad.id = ua.achievement_id
   where ua.user_id = '71000000-0000-0000-0000-000000000002'
     and ad.slug in ('first-merged-pr', 'century-contributor')
     and ua.status = 'active'),
  2,
  'automated achievements first-merged-pr and century-contributor awarded to Alice'
);

-- 9. Re-running recalculation supersedes prior snapshots without duplicating score events or achievements
set local role service_role;
select set_config('request.jwt.claims', '{"role":"service_role"}', true);
select public.recalculate_contribution_scores_and_snapshots('2026-12-04T13:00:00Z', 'scheduled_cron');
reset role;

select is(
  (select count(*)::integer from public.leaderboard_snapshots where period_key = 'all-time' and status = 'superseded'),
  1,
  'recalculation preserves prior all-time snapshot as superseded historical record'
);

-- 10. Anonymous RLS visibility: sees Alice & Bob ONLY (Carol opted out; Dave is members-only)
set local role anon;
select is(
  (select count(*)::integer
   from public.leaderboard_snapshot_entries e
   join public.leaderboard_snapshots s on s.id = e.snapshot_id
   where s.period_key = 'all-time' and s.status = 'published'),
  2,
  'anon sees only public opted-in contributors on leaderboard'
);
reset role;

-- 11. Active member (Bob) sees Alice, Bob, AND members-only Dave (still NOT opted-out Carol)
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"71000000-0000-0000-0000-000000000003","role":"authenticated","aal":"aal1"}', true);
select is(
  (select count(*)::integer
   from public.leaderboard_snapshot_entries e
   join public.leaderboard_snapshots s on s.id = e.snapshot_id
   where s.period_key = 'all-time' and s.status = 'published'),
  3,
  'active member sees public and members-only ranked entries but never opted-out users'
);
reset role;

-- 12. Opted-out user (Carol) still reads her own private snapshot entry and score events
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"71000000-0000-0000-0000-000000000004","role":"authenticated","aal":"aal1"}', true);
select is(
  (select e.total_points
   from public.leaderboard_snapshot_entries e
   join public.leaderboard_snapshots s on s.id = e.snapshot_id
   where s.period_key = 'all-time' and s.status = 'published' and e.user_id = '71000000-0000-0000-0000-000000000004'),
  30,
  'opted-out contributor retains private snapshot score history'
);
reset role;

-- 13. Live opt-out: Alice flips leaderboard_visible = false -> anon immediately loses visibility even before next snapshot
update public.profiles
set leaderboard_visible = false
where id = '71000000-0000-0000-0000-000000000002';

set local role anon;
select is(
  (select count(*)::integer
   from public.leaderboard_snapshot_entries e
   join public.leaderboard_snapshots s on s.id = e.snapshot_id
   where s.period_key = 'all-time' and s.status = 'published' and e.user_id = '71000000-0000-0000-0000-000000000002'),
  0,
  'toggling leaderboard_visible=false immediately hides user from already-published snapshots'
);
reset role;

-- 14. Admin manual achievement security: AAL1 leader is rejected
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"71000000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal1"}', true);
select throws_ok(
  $$select public.award_manual_achievement(
      (select id from public.achievement_definitions where slug = 'community-mentor'),
      '71000000-0000-0000-0000-000000000005'::uuid,
      'Great mentorship in sprint.',
      'https://github.com/oss-club/core-platform/pull/8',
      'public'
    )$$,
  '42501',
  null,
  'AAL1 manager cannot award manual achievements'
);
reset role;

-- 15. AAL2 leader awards manual achievement to members-only Dave -> visibility capped to 'members'
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"71000000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal2"}', true);
select lives_ok(
  $$select public.award_manual_achievement(
      (select id from public.achievement_definitions where slug = 'community-mentor'),
      '71000000-0000-0000-0000-000000000005'::uuid,
      'Great mentorship in sprint.',
      'https://github.com/oss-club/core-platform/pull/8',
      'public'
    )$$,
  'AAL2 manager with achievements.manage can award manual achievements'
);
reset role;

select is(
  (select ua.visibility
   from public.user_achievements ua
   join public.achievement_definitions ad on ad.id = ua.achievement_id
   where ad.slug = 'community-mentor' and ua.user_id = '71000000-0000-0000-0000-000000000005'),
  'members',
  'manual achievement visibility is capped to recipient profile_visibility'
);

-- 16. Recipient (Alice) can set her automated achievement to private -> hidden from anon
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"71000000-0000-0000-0000-000000000002","role":"authenticated","aal":"aal1"}', true);
select lives_ok(
  $$select public.set_user_achievement_visibility(
      (select ua.id from public.user_achievements ua
       join public.achievement_definitions ad on ad.id = ua.achievement_id
       where ad.slug = 'first-merged-pr' and ua.user_id = '71000000-0000-0000-0000-000000000002'),
      'private'
    )$$,
  'recipient can change own achievement visibility to private'
);
reset role;

set local role anon;
select is(
  (select count(*)::integer
   from public.user_achievements ua
   join public.achievement_definitions ad on ad.id = ua.achievement_id
   where ad.slug = 'first-merged-pr' and ua.user_id = '71000000-0000-0000-0000-000000000002'),
  0,
  'private user achievement is hidden from anon'
);
reset role;

-- 17. AAL2 manager revokes manual achievement with reason -> status='revoked', hidden from active members, audited
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"71000000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal2"}', true);
select lives_ok(
  $$select public.revoke_user_achievement(
      (select ua.id from public.user_achievements ua
       join public.achievement_definitions ad on ad.id = ua.achievement_id
       where ad.slug = 'community-mentor' and ua.user_id = '71000000-0000-0000-0000-000000000005'),
      'Issued in error to wrong cohort'
    )$$,
  'AAL2 manager can revoke achievement with mandatory reason'
);
reset role;

select is(
  (select count(*)::integer from public.audit_logs where action in ('leaderboard.recalculated', 'user_achievement.awarded', 'user_achievement.revoked')),
  4,
  'recalculations, manual awards, and revocations are recorded in audit_logs'
);

select * from finish();
rollback;

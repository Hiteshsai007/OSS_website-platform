begin;
\ir helpers/rbac-fixtures.inc
select plan(39);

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
insert into public.leadership_assignments (user_id, role_id)
select '71000000-0000-0000-0000-000000000001', id from public.roles where key = 'vice_president';

insert into public.user_permissions (user_id, permission_id, granted_by)
select '71000000-0000-0000-0000-000000000001', id, '71000000-0000-0000-0000-000000000001'
from public.permissions
where key in ('achievements.manage', 'leaderboard.manage')
on conflict do nothing;

-- Make Bob an active club member for members-only visibility assertions
insert into public.memberships (user_id, status, approved_at)
values ('71000000-0000-0000-0000-000000000003', 'active', now());

-- Link GitHub accounts, including an identity swap scenario on handle 'swapper_gh':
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
-- 1) Pre-swap PR by swapper_gh (2026-11-10 -> Alice, 30 pts)
-- 1b) Gap-window PR by swapper_gh (2026-11-18 -> between Alice disconnect Nov 15 & Bob link Nov 20 -> MUST NOT BE SCORED!)
-- 2) 4 PRs by alice_new on same UTC day (2026-12-01 -> 3 earn 30 pts = 90 pts, 4th capped at 0 pts; total 5 verified merges for Alice!)
-- 3) Self-review by alice_new on PR #2 (must be ignored!)
-- 4) Multi-reviewer on PR #3: Bob reviews first, then Dave reviews overwriting github_work_items.reviewer_login -> BOTH must earn 12 pts!
-- 5) Post-swap PR by swapper_gh (2026-12-02 -> Bob, 30 pts)
-- 6) PR by Carol (opted out, 30 pts) and Dave (members-only, 30 pts)
insert into public.github_work_items (
  github_item_id, github_repository_id, item_number, item_type, title, html_url, state,
  author_login, is_merged, merged_at, review_state, reviewer_login, reviewed_at, created_at, updated_at
) values
  (881001, 880001, 1, 'pull_request', 'Pre-swap PR', 'https://github.com/oss-club/core-platform/pull/1', 'closed', 'swapper_gh', true, '2026-11-10T10:00:00Z', null, null, null, '2026-11-09T10:00:00Z', '2026-11-10T10:00:00Z'),
  (881099, 880001, 99, 'pull_request', 'Gap-window PR', 'https://github.com/oss-club/core-platform/pull/99', 'closed', 'swapper_gh', true, '2026-11-18T10:00:00Z', null, null, null, '2026-11-17T10:00:00Z', '2026-11-18T10:00:00Z'),
  (881002, 880001, 2, 'pull_request', 'Same day PR 1', 'https://github.com/oss-club/core-platform/pull/2', 'closed', 'alice_new', true, '2026-12-01T01:00:00Z', 'approved', 'alice_new', '2026-12-01T01:05:00Z', '2026-12-01T00:00:00Z', '2026-12-01T01:05:00Z'),
  (881003, 880001, 3, 'pull_request', 'Same day PR 2', 'https://github.com/oss-club/core-platform/pull/3', 'closed', 'alice_new', true, '2026-12-01T02:00:00Z', 'approved', 'swapper_gh', '2026-12-01T02:10:00Z', '2026-12-01T00:00:00Z', '2026-12-01T02:10:00Z'),
  (881004, 880001, 4, 'pull_request', 'Same day PR 3', 'https://github.com/oss-club/core-platform/pull/4', 'closed', 'alice_new', true, '2026-12-01T03:00:00Z', null, null, null, '2026-12-01T00:00:00Z', '2026-12-01T03:00:00Z'),
  (881005, 880001, 5, 'pull_request', 'Same day PR 4 (capped)', 'https://github.com/oss-club/core-platform/pull/5', 'closed', 'alice_new', true, '2026-12-01T04:00:00Z', null, null, null, '2026-12-01T00:00:00Z', '2026-12-01T04:00:00Z'),
  (881006, 880001, 6, 'pull_request', 'Post-swap PR', 'https://github.com/oss-club/core-platform/pull/6', 'closed', 'swapper_gh', true, '2026-12-02T10:00:00Z', null, null, null, '2026-12-02T09:00:00Z', '2026-12-02T10:00:00Z'),
  (881007, 880001, 7, 'pull_request', 'Carol Opted Out PR', 'https://github.com/oss-club/core-platform/pull/7', 'closed', 'carol_gh', true, '2026-12-02T11:00:00Z', null, null, null, '2026-12-02T10:00:00Z', '2026-12-02T11:00:00Z'),
  (881008, 880001, 8, 'pull_request', 'Dave Members Only PR', 'https://github.com/oss-club/core-platform/pull/8', 'closed', 'dave_gh', true, '2026-12-02T12:00:00Z', null, null, null, '2026-12-02T11:00:00Z', '2026-12-02T12:00:00Z');

-- Simulate a second reviewer (Dave) reviewing PR #3 BEFORE daily recalculation runs, overwriting github_work_items.reviewer_login
update public.github_work_items
set reviewer_login = 'dave_gh',
    review_state = 'approved',
    reviewed_at = '2026-12-01T02:25:00Z',
    updated_at = '2026-12-01T02:25:00Z'
where github_item_id = 881003;

-- Seed two events and verified attendance for Bob (one will be corrected to absent, one event will be cancelled)
insert into public.events (
  id, slug, title, summary, starts_at, ends_at, status, registration_opens_at
) values
  ('72000000-0000-0000-0000-000000000001', 'dec-workshop-rec', 'December Workshop', 'Hands-on session', '2026-12-02T14:00:00Z', '2026-12-02T16:00:00Z', 'published', '2026-11-20T00:00:00Z'),
  ('72000000-0000-0000-0000-000000000002', 'dec-sprint-cancel', 'Sprint To Cancel', 'Will be cancelled', '2026-12-03T14:00:00Z', '2026-12-03T16:00:00Z', 'published', '2026-11-20T00:00:00Z');

insert into public.event_registrations (id, event_id, user_id, status, updated_at) values
  ('73000000-0000-0000-0000-000000000001', '72000000-0000-0000-0000-000000000001', '71000000-0000-0000-0000-000000000003', 'attended', '2026-12-02T15:00:00Z'),
  ('73000000-0000-0000-0000-000000000002', '72000000-0000-0000-0000-000000000002', '71000000-0000-0000-0000-000000000003', 'attended', '2026-12-03T15:00:00Z');

-- Run scheduled recalculation as service_role for reference date 2026-12-04
set local role service_role;
select pg_temp.test_set_claims('request.jwt.claims', '{"role":"service_role"}', true);
select public.recalculate_contribution_scores_and_snapshots('2026-12-04T12:00:00Z', 'scheduled_cron');
reset role;

-- 1. Pre-swap PR attributed strictly to Alice
select is(
  (select user_id from public.contribution_score_events where source_type = 'merged_pr' and source_ref = 'gh_pr:881001'),
  '71000000-0000-0000-0000-000000000002'::uuid,
  'pre-disconnect GitHub PR stays attributed to prior account holder (Alice)'
);

-- 2. Gap-window PR (Nov 18) is NOT attributed to Bob OR Alice
select is(
  (select count(*)::integer from public.contribution_score_events where source_type = 'merged_pr' and source_ref = 'gh_pr:881099'),
  0,
  'PR merged during unverified transfer gap window is never credited to new or old holder'
);

-- 3. Post-swap PR attributed strictly to Bob
select is(
  (select user_id from public.contribution_score_events where source_type = 'merged_pr' and source_ref = 'gh_pr:881006'),
  '71000000-0000-0000-0000-000000000003'::uuid,
  'post-disconnect GitHub PR attributed to new active account holder (Bob)'
);

-- 4. Self-review on PR #2 was NOT scored
select is(
  (select count(*)::integer from public.contribution_score_events where source_type = 'pr_review' and source_ref = 'gh_review:881002:alice_new'),
  0,
  'self-review on own pull request earns no score event'
);

-- 5 & 6. BOTH Bob AND Dave receive 12 points for reviewing PR #3 even though Dave overwrote github_work_items.reviewer_login
select is(
  (select points_awarded from public.contribution_score_events where source_type = 'pr_review' and source_ref = 'gh_review:881003:swapper_gh'),
  12,
  'earlier peer review by Bob is preserved in github_pr_reviews and earns 12 points'
);

select is(
  (select points_awarded from public.contribution_score_events where source_type = 'pr_review' and source_ref = 'gh_review:881003:dave_gh'),
  12,
  'subsequent peer review by Dave also earns 12 points'
);

-- 7 & 8. Daily UTC cap enforces 0 points on 4th same-day merged PR for Alice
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

-- 9. All-time, monthly (2026-12), and yearly (2026) published snapshots exist (plus 2026-11 affected by pre-swap PR!)
select is(
  (select count(*)::integer from public.leaderboard_snapshots where status = 'published' and period_key in ('all-time', '2026-12', '2026')),
  3,
  'recalculation publishes all_time, monthly, and yearly snapshots'
);

-- 10 & 11. Alice's all-time total = 30 (Nov PR) + 90 (3 Dec PRs) = 120 pts; monthly 2026-12 total = 90 pts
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

-- 12. Automated achievements issued for Alice: first-merged-pr, century-contributor, AND open-source-builder (5 verified merges including daily-capped 4th!)
select is(
  (select count(*)::integer
   from public.user_achievements ua
   join public.achievement_definitions ad on ad.id = ua.achievement_id
   where ua.user_id = '71000000-0000-0000-0000-000000000002'
     and ad.slug in ('first-merged-pr', 'open-source-builder', 'century-contributor')
     and ua.status = 'active'),
  3,
  'automated achievements first-merged-pr, open-source-builder (5 verified merges), and century-contributor awarded to Alice'
);

-- 13 & 14. Attendance correction (attended -> absent) and event cancellation revoke points on recalculation
update public.event_registrations
set status = 'absent'
where id = '73000000-0000-0000-0000-000000000001';

update public.events
set status = 'cancelled'
where id = '72000000-0000-0000-0000-000000000002';

set local role service_role;
select pg_temp.test_set_claims('request.jwt.claims', '{"role":"service_role"}', true);
select public.recalculate_contribution_scores_and_snapshots('2026-12-04T13:00:00Z', 'scheduled_cron');
reset role;

select is(
  (select count(*)::integer
   from public.contribution_score_events
   where source_type = 'event_attendance'
     and user_id = '71000000-0000-0000-0000-000000000003'
     and points_awarded = 0
     and cap_reason = 'source_revoked'),
  2,
  'corrected attendance and cancelled event zero out previously awarded attendance points'
);

select is(
  (select count(*)::integer from public.leaderboard_snapshots where period_key = 'all-time' and status = 'superseded'),
  1,
  'recalculation preserves prior all-time snapshot as superseded historical record'
);

-- 15 & 16. Late Dec 31 activity ingested on Jan 1 refreshes closed 2026-12 and 2026 snapshots cleanly
insert into public.github_work_items (
  github_item_id, github_repository_id, item_number, item_type, title, html_url, state,
  author_login, is_merged, merged_at, created_at, updated_at
) values (
  881050, 880001, 50, 'pull_request', 'New Years Eve PR', 'https://github.com/oss-club/core-platform/pull/50',
  'closed', 'swapper_gh', true, '2026-12-31T23:30:00Z', '2026-12-31T20:00:00Z', '2026-12-31T23:30:00Z'
);

set local role service_role;
select pg_temp.test_set_claims('request.jwt.claims', '{"role":"service_role"}', true);
select public.recalculate_contribution_scores_and_snapshots('2027-01-01T02:15:00Z', 'scheduled_cron');
reset role;

select is(
  (select e.total_points
   from public.leaderboard_snapshot_entries e
   join public.leaderboard_snapshots s on s.id = e.snapshot_id
   where s.period_key = '2026-12' and s.status = 'published' and e.user_id = '71000000-0000-0000-0000-000000000003'),
  72,
  'late Dec 31 PR ingested on Jan 1 refreshes closed 2026-12 snapshot (30 + 12 + 30 = 72 pts)'
);

select is(
  (select e.total_points
   from public.leaderboard_snapshot_entries e
   join public.leaderboard_snapshots s on s.id = e.snapshot_id
   where s.period_key = '2026' and s.status = 'published' and e.user_id = '71000000-0000-0000-0000-000000000003'),
  72,
  'late Dec 31 PR ingested on Jan 1 refreshes closed 2026 yearly snapshot'
);

-- 17. Anonymous RLS visibility: sees Alice & Bob ONLY (Carol opted out; Dave is members-only)
set local role anon;
select is(
  (select array_agg(e.user_id order by e.user_id)
   from public.leaderboard_snapshot_entries e
   join public.leaderboard_snapshots s on s.id = e.snapshot_id
   where s.period_key = 'all-time' and s.status = 'published'),
  array['71000000-0000-0000-0000-000000000002'::uuid, '71000000-0000-0000-0000-000000000003'::uuid],
  'anon sees strictly public opted-in contributors (Alice and Bob)'
);
reset role;

-- 18. Active member (Bob) sees Alice, Bob, AND members-only Dave (explicitly NOT opted-out Carol)
select pg_temp.prepare_rbac_fixture();
set local role authenticated;
select pg_temp.test_set_claims('request.jwt.claims', '{"sub":"71000000-0000-0000-0000-000000000003","role":"authenticated","aal":"aal1"}', true);
select is(
  (select array_agg(e.user_id order by e.user_id)
   from public.leaderboard_snapshot_entries e
   join public.leaderboard_snapshots s on s.id = e.snapshot_id
   where s.period_key = 'all-time' and s.status = 'published'),
  array[
    '71000000-0000-0000-0000-000000000002'::uuid,
    '71000000-0000-0000-0000-000000000003'::uuid,
    '71000000-0000-0000-0000-000000000005'::uuid
  ],
  'active member sees exact set {Alice, Bob, Dave} and never opted-out Carol'
);
reset role;

-- 19. Opted-out user (Carol) still reads her own private snapshot entry and lifetime RPC summary
set local role authenticated;
select pg_temp.test_set_claims('request.jwt.claims', '{"sub":"71000000-0000-0000-0000-000000000004","role":"authenticated","aal":"aal1"}', true);
select is(
  (select e.total_points
   from public.leaderboard_snapshot_entries e
   join public.leaderboard_snapshots s on s.id = e.snapshot_id
   where s.period_key = 'all-time' and s.status = 'published' and e.user_id = '71000000-0000-0000-0000-000000000004'),
  30,
  'opted-out contributor retains private snapshot score history'
);

select is(
  (select (public.get_my_contribution_score_summary()->>'total_points')::integer),
  30,
  'get_my_contribution_score_summary returns exact lifetime total points for caller'
);
reset role;

-- 20. Live opt-out: Alice flips leaderboard_visible = false -> anon immediately loses visibility even before next snapshot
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

-- 21. Admin manual achievement security: AAL1 leader is rejected
set local role authenticated;
select pg_temp.test_set_claims('request.jwt.claims', '{"sub":"71000000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal1"}', true);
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

-- 22. Malformed HTTPS evidence URL is rejected at RPC boundary
set local role authenticated;
select pg_temp.test_set_claims('request.jwt.claims', '{"sub":"71000000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal2"}', true);
select throws_ok(
  $$select public.award_manual_achievement(
      (select id from public.achievement_definitions where slug = 'community-mentor'),
      '71000000-0000-0000-0000-000000000005'::uuid,
      'Great mentorship in sprint.',
      'https://[',
      'public'
    )$$,
  '22023',
  null,
  'malformed HTTPS evidence URL is rejected at RPC boundary'
);
reset role;

-- 23 & 24. AAL2 leader awards manual achievement to members-only Dave -> visibility capped to 'members'
set local role authenticated;
select pg_temp.test_set_claims('request.jwt.claims', '{"sub":"71000000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal2"}', true);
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

-- 25 & 26. Dave sets his manual award to private, then manager reissues -> private visibility is PRESERVED
set local role authenticated;
select pg_temp.test_set_claims('request.jwt.claims', '{"sub":"71000000-0000-0000-0000-000000000005","role":"authenticated","aal":"aal1"}', true);
select lives_ok(
  $$select public.set_user_achievement_visibility(
      (select ua.id from public.user_achievements ua
       join public.achievement_definitions ad on ad.id = ua.achievement_id
       where ad.slug = 'community-mentor' and ua.user_id = '71000000-0000-0000-0000-000000000005'),
      'private'
    )$$,
  'recipient can set manual achievement visibility to private'
);
reset role;

set local role authenticated;
select pg_temp.test_set_claims('request.jwt.claims', '{"sub":"71000000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal2"}', true);
select public.award_manual_achievement(
  (select id from public.achievement_definitions where slug = 'community-mentor'),
  '71000000-0000-0000-0000-000000000005'::uuid,
  'Updated mentorship note.',
  'https://github.com/oss-club/core-platform/pull/8',
  'public'
);
reset role;

select is(
  (select ua.visibility
   from public.user_achievements ua
   join public.achievement_definitions ad on ad.id = ua.achievement_id
   where ad.slug = 'community-mentor' and ua.user_id = '71000000-0000-0000-0000-000000000005'),
  'private',
  'reissuing an active manual achievement preserves recipient private visibility'
);

-- 27 & 28. Recipient (Alice) can set her automated achievement to private -> hidden from anon
set local role authenticated;
select pg_temp.test_set_claims('request.jwt.claims', '{"sub":"71000000-0000-0000-0000-000000000002","role":"authenticated","aal":"aal1"}', true);
select lives_ok(
  $$select public.set_user_achievement_visibility(
      (select ua.id from public.user_achievements ua
       join public.achievement_definitions ad on ad.id = ua.achievement_id
       where ad.slug = 'first-merged-pr' and ua.user_id = '71000000-0000-0000-0000-000000000002'),
      'private'
    )$$,
  'recipient can change own automated achievement visibility to private'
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

-- 29 & 30. AAL2 manager revokes manual achievement with reason -> status='revoked', audited
set local role authenticated;
select pg_temp.test_set_claims('request.jwt.claims', '{"sub":"71000000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal2"}', true);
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
  6,
  'recalculations (3), manual awards (2), and revocations (1) are recorded in audit_logs'
);

-- 31. Verify faculty_coordinator still has zero default role permissions (governance invariant)
select is(
  (select count(*)::integer
   from public.role_permissions rp
   join public.roles r on r.id = rp.role_id
   where r.key = 'faculty_coordinator'),
  0,
  'faculty_coordinator retains zero default role permissions'
);

-- 32. Restoring corrected attendance (absent -> attended) regains 8 points without losing owner
update public.event_registrations
set status = 'attended'
where id = '73000000-0000-0000-0000-000000000001';

-- Seed a completed project task for Bob, score it, then clear assignee_id (simulating project departure)
insert into public.projects (id, slug, title, summary, status, visibility, source)
values ('74000000-0000-0000-0000-000000000001', 'score-test-proj', 'Score Test Project', 'Testing completed task credit', 'active', 'public', 'approved_external');

insert into public.project_members (project_id, user_id, role, status)
values ('74000000-0000-0000-0000-000000000001', '71000000-0000-0000-0000-000000000003', 'contributor', 'active');

insert into public.project_tasks (id, project_id, title, status, assignee_id, completed_at)
values ('75000000-0000-0000-0000-000000000001', '74000000-0000-0000-0000-000000000001', 'Finished Task', 'done', '71000000-0000-0000-0000-000000000003', '2026-12-03T10:00:00Z');

-- Dismiss Dave's review on PR #3 and soft-delete Alice's daily-capped PR #5
update public.github_work_items
set reviewer_login = 'dave_gh',
    review_state = 'dismissed',
    reviewed_at = '2026-12-04T05:00:00Z',
    updated_at = '2026-12-04T05:00:00Z'
where github_item_id = 881003;

update public.github_work_items
set is_deleted = true
where github_item_id = 881005;

-- Deliver an out-of-order earlier review by Carol on PR #3 via process_github_activity_delivery
set local role service_role;
select pg_temp.test_set_claims('request.jwt.claims', '{"role":"service_role"}', true);
select public.process_github_activity_delivery(
  'deliv-out-of-order-review-1',
  'pull_request_review',
  'submitted',
  '{"id": 880001}'::jsonb,
  null,
  '{"id": 881003, "number": 3, "title": "Same day PR 2", "html_url": "https://github.com/oss-club/core-platform/pull/3", "state": "closed", "user": {"login": "alice_new"}, "created_at": "2026-12-01T00:00:00Z", "updated_at": "2026-12-01T02:15:00Z"}'::jsonb,
  '{"state": "approved", "submitted_at": "2026-12-01T02:15:00Z", "user": {"login": "carol_gh"}}'::jsonb
);
select public.recalculate_contribution_scores_and_snapshots('2027-01-01T03:00:00Z', 'scheduled_cron');
reset role;

-- Clear assignee_id on completed task (simulating member leaving project) and re-run recalculation
update public.project_tasks
set assignee_id = null
where id = '75000000-0000-0000-0000-000000000001';

set local role service_role;
select pg_temp.test_set_claims('request.jwt.claims', '{"role":"service_role"}', true);
select public.recalculate_contribution_scores_and_snapshots('2027-01-01T04:00:00Z', 'scheduled_cron');
reset role;

select is(
  (select points_awarded from public.contribution_score_events where source_type = 'event_attendance' and source_ref = 'event_att:73000000-0000-0000-0000-000000000001'),
  8,
  'corrected attendance restored from absent back to attended regains its 8 points'
);

select is(
  (select cap_reason from public.contribution_score_events where source_type = 'pr_review' and source_ref = 'gh_review:881003:dave_gh'),
  'source_revoked',
  'dismissed PR review updates github_pr_reviews and revokes previously awarded review points'
);

select is(
  (select points_awarded from public.contribution_score_events where source_type = 'pr_review' and source_ref = 'gh_review:881003:carol_gh'),
  12,
  'out-of-order earlier review delivered via process_github_activity_delivery is preserved and scored'
);

select is(
  (select cap_reason from public.contribution_score_events where source_type = 'merged_pr' and source_ref = 'gh_pr:881005'),
  'source_revoked',
  'deleted daily-capped 0-point PR transitions to source_revoked so revoked work cannot count for badges'
);

select is(
  (select points_awarded from public.contribution_score_events where source_type = 'completed_project_task' and source_ref = 'task:75000000-0000-0000-0000-000000000001'),
  10,
  'clearing assignee_id on a completed task when leaving a project preserves earned task credit'
);

-- Deactivate first-merged-pr definition -> recipient Alice can still read it via RLS
update public.achievement_definitions
set is_active = false
where slug = 'first-merged-pr';

set local role authenticated;
select pg_temp.test_set_claims('request.jwt.claims', '{"sub":"71000000-0000-0000-0000-000000000002","role":"authenticated","aal":"aal1"}', true);
select is(
  (select count(*)::integer from public.achievement_definitions where slug = 'first-merged-pr'),
  1,
  'deactivating an achievement definition still lets recipients read definitions for their earned badges'
);
reset role;

-- Viewer-scoped achievement counts RPC respects RLS
set local role anon;
select ok(
  exists (
    select 1
    from public.get_visible_achievement_award_counts() c
    join public.achievement_definitions ad on ad.id = c.achievement_id
    where ad.slug = 'century-contributor'
      and c.award_count >= 1
  ),
  'get_visible_achievement_award_counts returns viewer-scoped active award totals'
);
reset role;

select * from finish();
rollback;

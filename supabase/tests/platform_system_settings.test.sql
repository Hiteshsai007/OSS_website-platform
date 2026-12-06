begin;
\ir helpers/rbac-fixtures.inc

select plan(40);

-- =====================================================================
-- Seed test users (UUID prefix 77000000-...)
-- 01 = Active President
-- 02 = Vice President (even with explicit settings.manage override, must remain denied!)
-- 03 = Revoked / Former President
-- 04 = Verified Active Member (Contributor / Author)
-- 05 = Unverified Email President (edge case)
-- =====================================================================
insert into auth.users (
  id, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at
) values
  ('77000000-0000-0000-0000-000000000001', 'settings.pres@svit.edu.in', 'encrypted', now(), '{}'::jsonb, '{"display_name":"Settings President"}'::jsonb, now(), now()),
  ('77000000-0000-0000-0000-000000000002', 'settings.vp@svit.edu.in', 'encrypted', now(), '{}'::jsonb, '{"display_name":"Settings VP"}'::jsonb, now(), now()),
  ('77000000-0000-0000-0000-000000000003', 'settings.former.pres@svit.edu.in', 'encrypted', now(), '{}'::jsonb, '{"display_name":"Former President"}'::jsonb, now(), now()),
  ('77000000-0000-0000-0000-000000000004', 'settings.member@svit.edu.in', 'encrypted', now(), '{}'::jsonb, '{"display_name":"Settings Member"}'::jsonb, now(), now()),
  ('77000000-0000-0000-0000-000000000005', 'settings.unverified.pres@svit.edu.in', 'encrypted', null, '{}'::jsonb, '{"display_name":"Unverified President"}'::jsonb, now(), now());

update public.profiles
set display_name = 'Settings President', profile_visibility = 'public'
where id = '77000000-0000-0000-0000-000000000001';

update public.profiles
set display_name = 'Settings Member', profile_visibility = 'public', leaderboard_visible = true
where id = '77000000-0000-0000-0000-000000000004';

insert into public.memberships (user_id, status, started_at, expires_at) values
  ('77000000-0000-0000-0000-000000000001', 'active', now() - interval '30 days', now() + interval '180 days'),
  ('77000000-0000-0000-0000-000000000002', 'active', now() - interval '30 days', now() + interval '180 days'),
  ('77000000-0000-0000-0000-000000000004', 'active', now() - interval '30 days', now() + interval '180 days')
on conflict (user_id) do update set status = 'active', expires_at = now() + interval '180 days';

-- Assign leadership roles
insert into public.leadership_assignments (user_id, role_id, assigned_by, assigned_at, revoked_at)
select '77000000-0000-0000-0000-000000000001', id, '77000000-0000-0000-0000-000000000001', now() - interval '10 days', null
from public.roles where key = 'president';

insert into public.leadership_assignments (user_id, role_id, assigned_by, assigned_at, revoked_at)
select '77000000-0000-0000-0000-000000000002', id, '77000000-0000-0000-0000-000000000001', now() - interval '10 days', null
from public.roles where key = 'vice_president';

insert into public.leadership_assignments (user_id, role_id, assigned_by, assigned_at, revoked_at)
select '77000000-0000-0000-0000-000000000003', id, '77000000-0000-0000-0000-000000000001', now() - interval '90 days', now() - interval '5 days'
from public.roles where key = 'president';

insert into public.leadership_assignments (user_id, role_id, assigned_by, assigned_at, revoked_at)
select '77000000-0000-0000-0000-000000000005', id, '77000000-0000-0000-0000-000000000001', now() - interval '10 days', null
from public.roles where key = 'president';

-- Even if VP receives an explicit settings.manage override, PRD 4.2 reserves platform settings to the President
insert into public.user_permissions (user_id, permission_id, effect, granted_by)
select '77000000-0000-0000-0000-000000000002', id, 'grant', '77000000-0000-0000-0000-000000000001'
from public.permissions where key = 'settings.manage';

-- =====================================================================
-- 1-4. Seeded defaults & public vs internal isolation
-- =====================================================================
select is(
  (select count(*)::integer from public.system_settings),
  6,
  '1. All 6 default PRD platform settings are seeded'
);

set local role anon;
select is(
  (select count(*)::integer from public.get_public_platform_settings()),
  5,
  '2. Anon get_public_platform_settings returns only the 5 public settings'
);

select ok(
  not exists (
    select 1 from public.get_public_platform_settings() where key = 'security.adaptive_captcha'
  ),
  '3. Public settings allowlist never exposes internal security.adaptive_captcha'
);

select throws_ok(
  $$select * from public.system_settings$$,
  '42501',
  null,
  '4. Anon cannot query system_settings table directly'
);

-- =====================================================================
-- 5-12. Strict President + AAL2 MFA authorization boundaries
-- =====================================================================
select throws_ok(
  $$select public.internal_get_system_setting('security.adaptive_captcha')$$,
  '42501',
  null,
  '5. Anon cannot call internal_get_system_setting'
);

reset role;
select pg_temp.prepare_rbac_fixture();
set local role authenticated;
select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"77000000-0000-0000-0000-000000000004","role":"authenticated","aal":"aal2"}',
  true
);
select is(
  (select count(*)::integer from public.system_settings),
  0,
  '6. Regular authenticated member sees 0 rows in system_settings via RLS'
);

select throws_ok(
  $$select * from public.list_platform_settings()$$,
  '42501',
  null,
  '7. Regular authenticated member cannot call list_platform_settings'
);

-- Vice President with AAL2 MFA AND explicit settings.manage override still rejected (President-only per PRD 4.2)
select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"77000000-0000-0000-0000-000000000002","role":"authenticated","aal":"aal2"}',
  true
);
select throws_ok(
  $$select * from public.update_platform_setting('operations.public_registration', '{"enabled":false,"disabled_message":"Paused"}'::jsonb, 1, 'VP attempting change')$$,
  '42501',
  null,
  '8. Vice President cannot update platform settings even with AAL2 MFA and settings.manage override'
);

-- Former/revoked President with AAL2 MFA rejected
select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"77000000-0000-0000-0000-000000000003","role":"authenticated","aal":"aal2"}',
  true
);
select throws_ok(
  $$select * from public.list_platform_settings()$$,
  '42501',
  null,
  '9. Revoked former President cannot access platform settings'
);

-- Active President at AAL1 (without MFA) rejected
select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"77000000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal1"}',
  true
);
select throws_ok(
  $$select * from public.list_platform_settings()$$,
  '42501',
  null,
  '10. Active President without AAL2 MFA is denied platform settings access'
);

-- Unverified-email President at AAL2 rejected
select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"77000000-0000-0000-0000-000000000005","role":"authenticated","aal":"aal2"}',
  true
);
select throws_ok(
  $$select * from public.list_platform_settings()$$,
  '42501',
  null,
  '11. Unverified-email President is denied platform settings access'
);

-- Active verified President at AAL2 succeeds!
select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"77000000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal2"}',
  true
);
select is(
  (select count(*)::integer from public.list_platform_settings()),
  6,
  '12. Active verified President with AAL2 MFA lists all 6 platform settings'
);

-- Direct SQL UPDATE on system_settings still blocked for authenticated (must use RPC)
select throws_ok(
  $$update public.system_settings set version = 99 where key = 'operations.public_registration'$$,
  '42501',
  null,
  '13. Direct UPDATE on system_settings is revoked even for the President'
);

-- =====================================================================
-- 14-23. Strict schema validation, optimistic locking, history & audit
-- =====================================================================
select throws_ok(
  $$select * from public.update_platform_setting('scoring.weights', '{"merged_pr":30,"pr_review":12,"approved_contribution_request":15,"completed_project_task":10,"event_attendance":8,"event_certificate":10,"raw_commits":5}'::jsonb, 1, 'Attempting to add raw commits')$$,
  '22023',
  null,
  '14. Rejects scoring.weights payloads containing raw_commits or extra keys'
);

select throws_ok(
  $$select * from public.update_platform_setting('scoring.weights', '{"merged_pr":101,"pr_review":12,"approved_contribution_request":15,"completed_project_task":10,"event_attendance":8,"event_certificate":10}'::jsonb, 1, 'Out of range weight')$$,
  '22023',
  null,
  '15. Rejects out-of-range scoring weights (> 100)'
);

select throws_ok(
  $$select * from public.update_platform_setting('operations.maintenance_notice', '{"enabled":true,"severity":"warning","message":"   ","link_url":null}'::jsonb, 1, 'Empty maintenance notice')$$,
  '22023',
  null,
  '16. Rejects enabled maintenance notice with blank message'
);

select throws_ok(
  $$select * from public.update_platform_setting('operations.maintenance_notice', '{"enabled":true,"severity":"info","message":"Planned downtime","link_url":"javascript:alert(1)"}'::jsonb, 1, 'XSS link attempt')$$,
  '22023',
  null,
  '17. Rejects unsafe javascript: URLs in maintenance_notice link_url'
);

select throws_ok(
  $$select * from public.update_platform_setting('operations.maintenance_notice', '{"enabled":true,"severity":"info","message":"Planned downtime","link_url":"//evil.example/phish"}'::jsonb, 1, 'Protocol-relative link attempt')$$,
  '22023',
  null,
  '18. Rejects protocol-relative // URLs in maintenance_notice link_url'
);

select throws_ok(
  $$select * from public.update_platform_setting('operations.public_registration', '{"enabled":false,"disabled_message":"Paused for audit."}'::jsonb, 1, 'no')$$,
  '22023',
  null,
  '19. Rejects change reasons shorter than 5 characters'
);

-- Valid update increments version, writes history, and writes audit_logs
select is(
  (select version from public.update_platform_setting(
    'operations.public_registration',
    '{"enabled":false,"disabled_message":"Registration paused for semester rollover."}'::jsonb,
    1,
    'Pause public signups during semester rollover maintenance'
  )),
  2,
  '20. Valid President update increments setting version to 2'
);

-- Stale optimistic lock version is rejected with 40001
select throws_ok(
  $$select * from public.update_platform_setting('operations.public_registration', '{"enabled":true,"disabled_message":"Reopened."}'::jsonb, 1, 'Stale version write')$$,
  '40001',
  null,
  '21. Optimistic version check rejects stale expected_version with 40001'
);

-- No-op update is rejected
select throws_ok(
  $$select * from public.update_platform_setting('operations.public_registration', '{"enabled":false,"disabled_message":"Registration paused for semester rollover."}'::jsonb, 2, 'No-op duplicate update')$$,
  '22023',
  null,
  '22. Rejects unchanged no-op setting updates'
);

-- Updating internal security.adaptive_captcha writes history but redacts raw values from audit_logs
select is(
  (select version from public.update_platform_setting(
    'security.adaptive_captcha',
    '{"mode":"adaptive","failure_threshold":4,"window_minutes":20}'::jsonb,
    1,
    'Switch Turnstile to adaptive threshold during low-risk window'
  )),
  2,
  '23. President can update internal security.adaptive_captcha setting'
);

reset role;
select ok(
  exists (
    select 1 from public.audit_logs
    where action = 'platform_setting.updated'
      and target_type = 'system_setting'
      and target_id = 'security.adaptive_captcha'
      and metadata ->> 'new_value' is null
      and (metadata ->> 'new_version')::integer = 2
  ),
  '24. Audit log records security setting mutation without leaking internal threshold values'
);

select is(
  (select count(*)::integer from public.system_settings_history),
  2,
  '25. system_settings_history recorded both versioned updates'
);

-- Immutability of system_settings_history (even for superuser/service_role)
select throws_ok(
  $$delete from public.system_settings_history$$,
  '42501',
  null,
  '26. system_settings_history trigger prevents deleting audit history'
);

-- =====================================================================
-- 27-30. Live wiring: community.edit_window_policy (PRD 12.3)
-- =====================================================================
set local role authenticated;
select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"77000000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal2"}',
  true
);

select is(
  (select version from public.update_platform_setting(
    'community.edit_window_policy',
    '{"default_minutes":10,"apply_as_cap":true}'::jsonb,
    1,
    'Tighten default community edit window to 10 minutes with global cap'
  )),
  2,
  '27. President updates community.edit_window_policy to 10 minutes with global cap'
);

-- Creating a new channel with NULL edit_window_minutes inherits configured default (10 min)
select set_config(
  'test.settings_ch_id',
  public.upsert_community_channel(
    null,
    'settings-policy-test',
    'Settings Policy Channel',
    'Verifies platform edit window policy inheritance.',
    'public',
    'discussion',
    null,
    false,
    false,
    99
  )::text,
  true
);

reset role;
select is(
  (select edit_window_minutes from public.community_channels where id = current_setting('test.settings_ch_id')::uuid),
  10,
  '28. New community channel with NULL edit_window_minutes inherits configured default (10 min)'
);

-- Even on a channel configured with 60 minutes, apply_as_cap=true enforces the 10-minute global ceiling
update public.community_channels
set edit_window_minutes = 60
where id = current_setting('test.settings_ch_id')::uuid;

set local role authenticated;
select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"77000000-0000-0000-0000-000000000004","role":"authenticated","aal":"aal1"}',
  true
);
select set_config(
  'test.settings_post_id',
  public.create_community_post(
    current_setting('test.settings_ch_id')::uuid,
    'discussion',
    'Testing global edit window cap',
    'Initial post body for cap check.'
  )::text,
  true
);

-- Age post to 15 minutes old (> 10 min global cap, < 60 min channel setting)
reset role;
update public.community_posts
set created_at = now() - interval '15 minutes'
where id = current_setting('test.settings_post_id')::uuid;

set local role authenticated;
select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"77000000-0000-0000-0000-000000000004","role":"authenticated","aal":"aal1"}',
  true
);
select throws_ok(
  format(
    $$select public.edit_community_post(%L::uuid, 'Late edit', 'Should be blocked by 10-min cap')$$,
    current_setting('test.settings_post_id')
  ),
  '42501',
  null,
  '29. Global edit_window_policy cap blocks post edits past 10 minutes even when channel window is 60'
);

-- =====================================================================
-- 30-32. Live wiring: scoring.weights & scoring.daily_caps (PRD 13.4)
-- =====================================================================
select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"77000000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal2"}',
  true
);
select is(
  (select version from public.update_platform_setting(
    'scoring.weights',
    '{"merged_pr":40,"pr_review":15,"approved_contribution_request":20,"completed_project_task":12,"event_attendance":25,"event_certificate":18}'::jsonb,
    1,
    'Boost verified event attendance weight to 25 points for semester kickoff'
  )),
  2,
  '30. President updates scoring.weights cleanly'
);

select is(
  (select version from public.update_platform_setting(
    'scoring.daily_caps',
    '{"merged_pr":3,"pr_review":5,"approved_contribution_request":3,"completed_project_task":4,"event_attendance":1,"event_certificate":2}'::jsonb,
    1,
    'Cap event_attendance at 1 scored event per UTC day'
  )),
  2,
  '31. President updates scoring.daily_caps cleanly'
);

-- Seed two attended events on the same UTC day for member 04; recalculation should award 25 pts to first and cap second at 0
reset role;
insert into public.events (id, slug, title, summary, description, starts_at, ends_at, location, status) values
  ('77200000-0000-0000-0000-000000000001', 'settings-score-evt-1', 'Settings Score Event 1', 'Weight check summary 1.', 'Weight check event 1.', now() - interval '2 hours', now() - interval '1 hour', 'SVIT Lab', 'published'),
  ('77200000-0000-0000-0000-000000000002', 'settings-score-evt-2', 'Settings Score Event 2', 'Weight check summary 2.', 'Weight check event 2.', now() - interval '90 minutes', now() - interval '30 minutes', 'SVIT Lab', 'published');

insert into public.event_registrations (id, event_id, user_id, status) values
  ('77300000-0000-0000-0000-000000000001', '77200000-0000-0000-0000-000000000001', '77000000-0000-0000-0000-000000000004', 'attended'),
  ('77300000-0000-0000-0000-000000000002', '77200000-0000-0000-0000-000000000002', '77000000-0000-0000-0000-000000000004', 'attended');

set local role service_role;
select pg_temp.test_set_claims('request.jwt.claims', '{"role":"service_role"}', true);
select public.recalculate_contribution_scores_and_snapshots(now(), 'scheduled_cron');

reset role;
select is(
  (
    select coalesce(sum(points_awarded), 0)::integer
    from public.contribution_score_events
    where user_id = '77000000-0000-0000-0000-000000000004'
      and source_type = 'event_attendance'
  ),
  25,
  '32. Recalculation applies updated scoring.weights (25 pts) and scoring.daily_caps (1/day cap)'
);

-- =====================================================================
-- 33-34. Re-applying updated scoring policy to ALREADY-scored events
-- =====================================================================
set local role authenticated;
select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"77000000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal2"}',
  true
);
select is(
  (select version from public.update_platform_setting(
    'scoring.weights',
    '{"merged_pr":40,"pr_review":15,"approved_contribution_request":20,"completed_project_task":12,"event_attendance":14,"event_certificate":18}'::jsonb,
    2,
    'Adjust attendance weight to 14 points mid-semester'
  )),
  3,
  '33. President lowers event_attendance weight to 14'
);

select is(
  (select version from public.update_platform_setting(
    'scoring.daily_caps',
    '{"merged_pr":3,"pr_review":5,"approved_contribution_request":3,"completed_project_task":4,"event_attendance":2,"event_certificate":2}'::jsonb,
    2,
    'Raise event_attendance daily cap back to 2 per day'
  )),
  3,
  '34. President raises event_attendance daily cap to 2'
);

reset role;
set local role service_role;
select pg_temp.test_set_claims('request.jwt.claims', '{"role":"service_role"}', true);
select public.recalculate_contribution_scores_and_snapshots(now(), 'scheduled_cron');

reset role;
select is(
  (
    select coalesce(sum(points_awarded), 0)::integer
    from public.contribution_score_events
    where user_id = '77000000-0000-0000-0000-000000000004'
      and source_type = 'event_attendance'
  ),
  28,
  '35. Recalculation re-applies updated weights (14) and daily cap (2/day = 28 pts) to already-scored events'
);

-- =====================================================================
-- 36. upsert_community_channel inherits community.edit_window_policy default when null
-- =====================================================================
set local role authenticated;
select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"77000000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal2"}',
  true
);
select set_config(
  'test.default_window_channel_id',
  public.upsert_community_channel(
    null,
    'settings-default-window-ch',
    'Default Window Channel',
    'Inherits configured default window when null.',
    'public',
    'discussion',
    null,
    false,
    false,
    10
  )::text,
  true
);

select is(
  (
    select c.edit_window_minutes
    from public.community_channels c
    where c.id = current_setting('test.default_window_channel_id')::uuid
  ),
  10,
  '36. upsert_community_channel inherits platform community.edit_window_policy default_minutes (10) when null'
);

-- =====================================================================
-- 37-38. Database-level signup pause blocks direct auth.users insert & audit allowlist accepts blocked event
-- =====================================================================
reset role;
select lives_ok(
  $$select public.record_auth_audit_event('auth.register.blocked_by_platform_setting', 'system_setting', 'operations.public_registration', '{"source":"test"}'::jsonb, null)$$,
  '37. record_auth_audit_event accepts auth.register.blocked_by_platform_setting'
);

select throws_ok(
  $$
    insert into auth.users (
      id, email, encrypted_password,
      email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at
    ) values (
      '77000000-0000-0000-0000-000000000099',
      'blocked.direct.signup@svit.edu.in',
      'encrypted',
      now(),
      '{}'::jsonb,
      '{"display_name":"Blocked Direct Signup"}'::jsonb,
      now(),
      now()
    )
  $$,
  '42501',
  null,
  '38. Direct auth.users insert is rejected by handle_new_user when operations.public_registration is paused'
);

-- =====================================================================
-- 39-40. Whitespace-only operational messages and null expected_version are rejected
-- =====================================================================
set local role authenticated;
select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"77000000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal2"}',
  true
);

select throws_ok(
  $$select * from public.update_platform_setting('operations.public_registration', '{"enabled":false,"disabled_message":"\t\n  "}'::jsonb, 2, 'Reject whitespace-only pause message')$$,
  '22023',
  null,
  '39. Tab/newline-only disabled_message is rejected by validate_platform_setting_value'
);

select throws_ok(
  $$select * from public.update_platform_setting('operations.public_registration', '{"enabled":true,"disabled_message":"Reopened cleanly."}'::jsonb, null, 'Reject missing expected_version')$$,
  '22023',
  null,
  '40. NULL expected_version is rejected to prevent bypassing optimistic concurrency'
);

select * from finish();

rollback;

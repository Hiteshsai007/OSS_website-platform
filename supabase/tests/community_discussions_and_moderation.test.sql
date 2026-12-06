begin;
\ir helpers/rbac-fixtures.inc

select plan(51);

-- Seed test users:
-- 1: Moderator A (president -> has community.moderate)
-- 2: Moderator B (vice_president -> has community.moderate, different person for appeal review)
-- 3: Active club member
-- 4: Verified registered non-member user
-- 5: Second verified non-member (reporter)
insert into auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at
) values
  (
    '56000000-0000-0000-0000-000000000001',
    '00000000-0000-0000-0000-000000000000',
    'authenticated', 'authenticated', 'mod-alpha@example.test',
    crypt('temporary-test-password', gen_salt('bf')), now(),
    '{"provider":"email","providers":["email"]}', '{"full_name":"Moderator Alpha"}', now(), now()
  ),
  (
    '56000000-0000-0000-0000-000000000002',
    '00000000-0000-0000-0000-000000000000',
    'authenticated', 'authenticated', 'mod-beta@example.test',
    crypt('temporary-test-password', gen_salt('bf')), now(),
    '{"provider":"email","providers":["email"]}', '{"full_name":"Moderator Beta"}', now(), now()
  ),
  (
    '56000000-0000-0000-0000-000000000003',
    '00000000-0000-0000-0000-000000000000',
    'authenticated', 'authenticated', 'club-member@example.test',
    crypt('temporary-test-password', gen_salt('bf')), now(),
    '{"provider":"email","providers":["email"]}', '{"full_name":"Club Member"}', now(), now()
  ),
  (
    '56000000-0000-0000-0000-000000000004',
    '00000000-0000-0000-0000-000000000000',
    'authenticated', 'authenticated', 'registered-user@example.test',
    crypt('temporary-test-password', gen_salt('bf')), now(),
    '{"provider":"email","providers":["email"]}', '{"full_name":"Registered Contributor"}', now(), now()
  ),
  (
    '56000000-0000-0000-0000-000000000005',
    '00000000-0000-0000-0000-000000000000',
    'authenticated', 'authenticated', 'community-reporter@example.test',
    crypt('temporary-test-password', gen_salt('bf')), now(),
    '{"provider":"email","providers":["email"]}', '{"full_name":"Community Reporter"}', now(), now()
  );

insert into public.memberships (user_id, status, started_at)
values
  ('56000000-0000-0000-0000-000000000003', 'active', now()),
  ('56000000-0000-0000-0000-000000000002', 'active', now());

insert into public.leadership_assignments (user_id, role_id)
select '56000000-0000-0000-0000-000000000001', id
from public.roles
where key = 'president';

insert into public.leadership_assignments (user_id, role_id)
select '56000000-0000-0000-0000-000000000002', id
from public.roles
where key = 'vice_president';

-- Capture seeded members-only channel UUID in a transaction-local custom GUC (readable by all roles)
select set_config(
  'test.members_channel_id',
  (select id::text from public.community_channels where slug = 'members-lounge'),
  true
);

-- =========================================================================
-- 1. Channel visibility & column privilege security
-- =========================================================================
set local role anon;
select pg_temp.test_set_claims('request.jwt.claims', '{}', true);

select is(
  (select count(*)::integer from public.community_channels where visibility in ('registered', 'members')),
  0,
  '1. Anonymous visitors cannot see registered or members-only community channels'
);

select ok(
  (select count(*) >= 2 from public.community_channels where visibility = 'public'),
  '2. Anonymous visitors can read seeded public community channels'
);

select is(
  has_column_privilege('anon', 'public.community_posts', 'moderation_reason', 'SELECT'),
  false,
  '3. Anonymous role has no SELECT privilege on community_posts.moderation_reason'
);

select is(
  has_column_privilege('authenticated', 'public.community_reports', 'investigation_notes', 'SELECT'),
  false,
  '4. Authenticated role has no direct SELECT privilege on community_reports.investigation_notes'
);

select is(
  has_column_privilege('authenticated', 'public.community_reports', 'evidence_snapshot', 'SELECT'),
  false,
  '5. Authenticated role has no direct SELECT privilege on community_reports.evidence_snapshot'
);

select is(
  has_column_privilege('authenticated', 'public.community_moderation_actions', 'reason', 'SELECT'),
  false,
  '6. Authenticated role has no direct SELECT privilege on community_moderation_actions.reason'
);

select is(
  has_column_privilege('authenticated', 'public.community_moderation_actions', 'moderator_id', 'SELECT'),
  false,
  '7. Authenticated role has no direct SELECT privilege on community_moderation_actions.moderator_id'
);

-- Registered non-member user sees public + registered, NOT members
reset role;
select pg_temp.prepare_rbac_fixture();
set local role authenticated;
select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"56000000-0000-0000-0000-000000000004","role":"authenticated","aal":"aal1"}',
  true
);

select ok(
  exists(select 1 from public.community_channels where slug = 'contributors' and visibility = 'registered'),
  '8. Verified registered user can read registered-user channels'
);

select is(
  (select count(*)::integer from public.community_channels where visibility = 'members'),
  0,
  '9. Registered non-member cannot read members-only channels'
);

select throws_ok(
  $$select public.create_community_post(
      current_setting('test.members_channel_id')::uuid,
      'discussion',
      'Unauthorized member post',
      'Trying to bypass membership restriction'
    )$$,
  '42501',
  null,
  '10. Registered non-member is blocked from posting in members-only channel even with exact UUID'
);

-- Active club member CAN read and post in members-only channel
select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"56000000-0000-0000-0000-000000000003","role":"authenticated","aal":"aal1"}',
  true
);

select ok(
  exists(select 1 from public.community_channels where slug = 'members-lounge' and visibility = 'members'),
  '11. Active club member can read members-only channel'
);

select lives_ok(
  $$select set_config(
      'test.member_post_id',
      public.create_community_post(
        (select id from public.community_channels where slug = 'members-lounge'),
        'discussion',
        'Members planning thread',
        repeat('Long discussion context. ', 200) || 'Tail evidence marker beyond 4000 chars.',
        array['56000000-0000-0000-0000-000000000002'::uuid]
      )::text,
      true
    )$$,
  '12. Active club member can create a post in members-only channel mentioning another active member'
);

-- Verify mentioning ANOTHER active member in a members-only channel actually delivers a notification
reset role;
select ok(
  exists(
    select 1
    from public.notifications
    where user_id = '56000000-0000-0000-0000-000000000002'
      and category = 'community'
      and body ilike '%Members planning thread%'
  ),
  '12b. Mentioning another active member in a members-only channel delivers notification'
);

-- Verify >15 mentions is rejected server-side
set local role authenticated;
select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"56000000-0000-0000-0000-000000000003","role":"authenticated","aal":"aal1"}',
  true
);

select throws_ok(
  $$select public.create_community_post(
      (select id from public.community_channels where slug = 'welcome'),
      'discussion',
      'Mention flood attempt',
      'Trying to mention 16 users',
      array(select gen_random_uuid() from generate_series(1, 16))
    )$$,
  '22023',
  null,
  '12c. Passing more than 15 mention recipients is rejected server-side'
);

-- Verify non-member still cannot read the members-only post
select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"56000000-0000-0000-0000-000000000004","role":"authenticated","aal":"aal1"}',
  true
);

select is(
  (select count(*)::integer from public.community_posts where id = current_setting('test.member_post_id')::uuid),
  0,
  '13. Non-member cannot read posts from members-only channels'
);

-- =========================================================================
-- 2. Q&A question, @mentions, notifications, threaded comments, edit history & window
-- =========================================================================
select lives_ok(
  $$select set_config(
      'test.qa_post_id',
      public.create_community_post(
        (select id from public.community_channels where slug = 'help-qa'),
        'discussion',
        'How do I rebase cleanly in Git?',
        'Asking @clubmember for best practices on interactive rebase.',
        array['56000000-0000-0000-0000-000000000003'::uuid]
      )::text,
      true
    )$$,
  '14. Registered user can post a Q&A question with @mention'
);

select is(
  (select post_type from public.community_posts where id = current_setting('test.qa_post_id')::uuid),
  'question',
  '15. Q&A channels enforce question post_type automatically'
);

-- Check mentioned member received a community notification
reset role;
select ok(
  exists(
    select 1
    from public.notifications
    where user_id = '56000000-0000-0000-0000-000000000003'
      and category = 'community'
      and title ilike '%mentioned%'
  ),
  '16. Mentioned user receives a community in-app notification'
);

-- Post author edits within edit window -> edit history snapshot recorded
set local role authenticated;
select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"56000000-0000-0000-0000-000000000004","role":"authenticated","aal":"aal1"}',
  true
);

select lives_ok(
  $$select public.edit_community_post(
      current_setting('test.qa_post_id')::uuid,
      'How do I rebase cleanly in Git without losing commits?',
      'Updated question body with context.',
      '{}'::uuid[]
    )$$,
  '17. Author can edit post within channel edit window'
);

select is(
  (select count(*)::integer from public.community_edit_history where target_id = current_setting('test.qa_post_id')::uuid),
  1,
  '18. Post edit records prior revision in community_edit_history'
);

-- Active member posts top-level answer & nested reply; 3rd-level reply rejected
select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"56000000-0000-0000-0000-000000000003","role":"authenticated","aal":"aal1"}',
  true
);

select lives_ok(
  $$select set_config(
      'test.qa_answer_id',
      public.create_community_comment(
        current_setting('test.qa_post_id')::uuid,
        null,
        'Run `git fetch origin` then `git rebase origin/main` and use `git reflog` if needed.',
        '{}'::uuid[]
      )::text,
      true
    )$$,
  '19. Member can post a top-level Q&A answer'
);

select lives_ok(
  $$select set_config(
      'test.nested_reply_id',
      public.create_community_comment(
        current_setting('test.qa_post_id')::uuid,
        current_setting('test.qa_answer_id')::uuid,
        'Thanks, reflog is a lifesaver!',
        '{}'::uuid[]
      )::text,
      true
    )$$,
  '20. Second-level threaded reply succeeds'
);

select throws_ok(
  $$select public.create_community_comment(
      current_setting('test.qa_post_id')::uuid,
      current_setting('test.nested_reply_id')::uuid,
      'Trying 3rd level nesting',
      '{}'::uuid[]
    )$$,
  '22023',
  null,
  '21. Third-level comment nesting is rejected'
);

-- Non-author cannot accept answer; question author CAN accept answer
select throws_ok(
  $$select public.accept_community_qa_answer(
      current_setting('test.qa_post_id')::uuid,
      current_setting('test.qa_answer_id')::uuid
    )$$,
  '42501',
  null,
  '22. Non-author non-moderator cannot mark an accepted Q&A answer'
);

select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"56000000-0000-0000-0000-000000000004","role":"authenticated","aal":"aal1"}',
  true
);

select lives_ok(
  $$select public.accept_community_qa_answer(
      current_setting('test.qa_post_id')::uuid,
      current_setting('test.qa_answer_id')::uuid
    )$$,
  '23. Question author can accept a Q&A answer'
);

-- Simulate expired edit window -> author edit rejected
reset role;
update public.community_posts
set created_at = now() - interval '3 hours'
where id = current_setting('test.qa_post_id')::uuid;

set local role authenticated;
select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"56000000-0000-0000-0000-000000000004","role":"authenticated","aal":"aal1"}',
  true
);

select throws_ok(
  $$select public.edit_community_post(
      current_setting('test.qa_post_id')::uuid,
      'Late edit attempt',
      'Trying to edit after window closed',
      '{}'::uuid[]
    )$$,
  '42501',
  null,
  '24. Editing a post after the channel edit window expires is rejected'
);

-- =========================================================================
-- 3. Report intake & strict report privacy
-- =========================================================================
-- Author cannot report their own post
select throws_ok(
  $$select public.submit_community_report(
      'post',
      current_setting('test.qa_post_id')::uuid,
      'spam',
      'Trying to report my own post should fail'
    )$$,
  '22023',
  null,
  '25. Authors cannot submit reports against their own posts'
);

-- Another verified user reports the post for misinformation
select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"56000000-0000-0000-0000-000000000005","role":"authenticated","aal":"aal1"}',
  true
);

select lives_ok(
  $$select set_config(
      'test.report_id',
      public.submit_community_report(
        'post',
        current_setting('test.qa_post_id')::uuid,
        'misinformation',
        'Contains inaccurate command advice that could confuse newcomers.'
      )::text,
      true
    )$$,
  '26. Verified community member can submit a private report'
);

select throws_ok(
  $$select public.submit_community_report(
      'post',
      current_setting('test.qa_post_id')::uuid,
      'spam',
      'Duplicate open report against same target should fail'
    )$$,
  '23505',
  null,
  '27. Duplicate open report by the same reporter for the same target is rejected'
);

-- Reporter sees their own report, reported author sees ZERO reports
select is(
  (select count(*)::integer from public.community_reports where id = current_setting('test.report_id')::uuid),
  1,
  '28. Reporter can view the status of their own submitted report'
);

select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"56000000-0000-0000-0000-000000000004","role":"authenticated","aal":"aal1"}',
  true
);

select is(
  (select count(*)::integer from public.community_reports),
  0,
  '29. Reported author cannot view reports submitted against their content'
);

select throws_ok(
  $$select * from public.list_community_reports_for_moderation()$$,
  '42501',
  null,
  '30. Non-moderator is blocked from listing the moderation report queue'
);

-- =========================================================================
-- 4. Moderation permissions, AAL2 MFA gate, mute enforcement & user notices
-- =========================================================================
-- Moderator A WITHOUT MFA (aal1) is blocked from enforcement actions
select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"56000000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal1"}',
  true
);

select throws_ok(
  $$select public.apply_community_moderation_action(
      'post',
      current_setting('test.qa_post_id')::uuid,
      'hide_content',
      'Needs MFA check',
      'Hidden pending review',
      current_setting('test.report_id')::uuid,
      null
    )$$,
  '42501',
  null,
  '31. Moderator without AAL2 MFA cannot apply moderation enforcement actions'
);

-- Moderator A WITH AAL2 MFA hides the post and resolves linked report
select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"56000000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal2"}',
  true
);

select ok(
  (select count(*) >= 1 from public.list_community_reports_for_moderation()),
  '32. Moderator can list private reports with captured evidence snapshot'
);

select lives_ok(
  $$select set_config(
      'test.hide_action_id',
      public.apply_community_moderation_action(
        'post',
        current_setting('test.qa_post_id')::uuid,
        'hide_content',
        'Verified technical inaccuracy reported by community.',
        'Your post was temporarily hidden while we verify the guidance. You may submit an appeal.',
        current_setting('test.report_id')::uuid,
        null
      )::text,
      true
    )$$,
  '33. AAL2 moderator can hide reported content and resolve linked report'
);

-- Also apply a 24-hour mute to test posting restriction + overturn lift
select lives_ok(
  $$select set_config(
      'test.mute_action_id',
      public.apply_community_moderation_action(
        'user',
        '56000000-0000-0000-0000-000000000004',
        'mute_user',
        'Temporary posting cooldown during review.',
        'Your posting access is muted for 24 hours. You may appeal this decision.',
        null,
        24
      )::text,
      true
    )$$,
  '34. AAL2 moderator can issue a time-bounded community mute'
);

-- Hidden post disappears from public readers AND muted user cannot post
reset role;
set local role anon;
select pg_temp.test_set_claims('request.jwt.claims', '{}', true);

select is(
  (select count(*)::integer from public.community_posts where id = current_setting('test.qa_post_id')::uuid),
  0,
  '35. Hidden post is no longer visible to anonymous visitors'
);

reset role;
set local role authenticated;
select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"56000000-0000-0000-0000-000000000004","role":"authenticated","aal":"aal1"}',
  true
);

select throws_ok(
  $$select public.create_community_post(
      (select id from public.community_channels where slug = 'welcome'),
      'discussion',
      'Muted user attempt',
      'Should be blocked while muted'
    )$$,
  '42501',
  null,
  '36. Muted user is blocked from creating new community posts'
);

-- Affected user sees their moderation notice and submits an appeal for the hidden post & mute
select ok(
  exists(
    select 1
    from public.community_moderation_actions
    where id = current_setting('test.hide_action_id')::uuid
  ),
  '37. Affected user can read their own moderation notice'
);

select lives_ok(
  $$select set_config(
      'test.hide_appeal_id',
      public.submit_community_appeal(
        current_setting('test.hide_action_id')::uuid,
        'The post was asking a genuine question and did not give harmful advice.'
      )::text,
      true
    )$$,
  '38. Affected user can submit an appeal against a moderation action'
);

select lives_ok(
  $$select set_config(
      'test.mute_appeal_id',
      public.submit_community_appeal(
        current_setting('test.mute_action_id')::uuid,
        'Requesting independent review of the 24-hour posting mute.'
      )::text,
      true
    )$$,
  '39. Affected user can submit an appeal against a mute restriction'
);

-- =========================================================================
-- 5. Appeal escalation & strict reviewer separation (DIFFERENT moderator)
-- =========================================================================
-- Original Moderator A (even with AAL2!) is REJECTED from reviewing their own decision
select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"56000000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal2"}',
  true
);

select throws_ok(
  $$select public.review_community_appeal(
      current_setting('test.hide_appeal_id')::uuid,
      'upheld',
      'Original moderator trying to review own decision'
    )$$,
  '42501',
  null,
  '40. Original moderator is strictly blocked from reviewing an appeal of their own action'
);

-- Different Moderator B WITH AAL2 overturns BOTH appeals -> post restored + mute lifted!
select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"56000000-0000-0000-0000-000000000002","role":"authenticated","aal":"aal2"}',
  true
);

select lives_ok(
  $$select public.review_community_appeal(
      current_setting('test.hide_appeal_id')::uuid,
      'overturned',
      'Independent review confirmed the question was asked in good faith; post restored.'
    ),
    public.review_community_appeal(
      current_setting('test.mute_appeal_id')::uuid,
      'overturned',
      'Independent review lifted the temporary mute.'
    )$$,
  '41. Different AAL2 moderator can overturn appeals and automatically reverse enforcement'
);

-- Verify post is visible again, mute is lifted, and hard-deleting original moderator does not violate constraints
reset role;
select ok(
  (select moderation_status = 'visible' from public.community_posts where id = current_setting('test.qa_post_id')::uuid)
  and not exists(
    select 1
    from public.community_user_restrictions
    where user_id = '56000000-0000-0000-0000-000000000004'
      and status = 'active'
  ),
  '42. Overturned appeals restore hidden content to visible and lift active user mute'
);

-- Verify suspended question author cannot modify accepted Q&A answer on their own visible question
update public.profiles
set account_status = 'suspended'
where id = '56000000-0000-0000-0000-000000000004';

set local role authenticated;
select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"56000000-0000-0000-0000-000000000004","role":"authenticated","aal":"aal1"}',
  true
);

select throws_ok(
  $$select public.accept_community_qa_answer(
      current_setting('test.qa_post_id')::uuid,
      null
    )$$,
  '42501',
  null,
  '42a. Suspended question author cannot modify accepted Q&A answer'
);

reset role;
update public.profiles
set account_status = 'active'
where id = '56000000-0000-0000-0000-000000000004';

-- Verify report captures FULL >4000-char body AND overturning an older hide appeal does NOT undo a newer removal!
set local role authenticated;
select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"56000000-0000-0000-0000-000000000002","role":"authenticated","aal":"aal2"}',
  true
);

select set_config(
  'test.long_report_id',
  public.submit_community_report(
    'post',
    current_setting('test.member_post_id')::uuid,
    'other',
    'Testing full evidence capture beyond 4000 characters.'
  )::text,
  true
);

select ok(
  (
    select (evidence_snapshot->>'body_markdown') like '%Tail evidence marker beyond 4000 chars.%'
    from public.list_community_reports_for_moderation(50, 0)
    where id = current_setting('test.long_report_id')::uuid
  ),
  '42b. Report evidence_snapshot preserves full post body past 4,000 characters'
);

-- Hide member_post -> author appeals hide -> Mod A removes member_post -> Mod B overturns OLDER hide -> post MUST stay removed!
select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"56000000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal2"}',
  true
);
select set_config(
  'test.older_hide_id',
  public.apply_community_moderation_action(
    'post',
    current_setting('test.member_post_id')::uuid,
    'hide_content',
    'Initial hide action',
    'Hidden temporarily pending review.',
    null,
    null
  )::text,
  true
);

select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"56000000-0000-0000-0000-000000000003","role":"authenticated","aal":"aal1"}',
  true
);
select set_config(
  'test.older_hide_appeal_id',
  public.submit_community_appeal(
    current_setting('test.older_hide_id')::uuid,
    'Appealing the initial hide action before subsequent removal.'
  )::text,
  true
);

select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"56000000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal2"}',
  true
);
select public.apply_community_moderation_action(
  'post',
  current_setting('test.member_post_id')::uuid,
  'remove_content',
  'Subsequent independent removal for policy violation.',
  'Your post has been removed for a separate policy violation.',
  null,
  null
);

select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"56000000-0000-0000-0000-000000000002","role":"authenticated","aal":"aal2"}',
  true
);
select public.review_community_appeal(
  current_setting('test.older_hide_appeal_id')::uuid,
  'overturned',
  'Overturning earlier hide action only.'
);

reset role;
select is(
  (select moderation_status from public.community_posts where id = current_setting('test.member_post_id')::uuid),
  'removed',
  '42c. Overturning an older hide appeal does not undo a newer independent removal action'
);

-- 42d. Suspended moderator with active AAL2 session is blocked from private report queue
select pg_temp.test_set_claims('request.jwt.claims', '{"role":"service_role"}', true);
update public.profiles
set account_status = 'suspended'
where id = '56000000-0000-0000-0000-000000000001';

set local role authenticated;
select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"56000000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal2"}',
  true
);
select throws_ok(
  $$select * from public.list_community_reports_for_moderation()$$,
  '42501',
  null,
  '42d. Suspended moderator with AAL2 MFA cannot read private moderation reports'
);

reset role;
update public.profiles
set account_status = 'active'
where id = '56000000-0000-0000-0000-000000000001';

-- 42e. Server-side @username resolution delivers mention notification to a private profile
update public.profiles
set username = 'private_dev', profile_visibility = 'private'
where id = '56000000-0000-0000-0000-000000000005';

delete from public.notifications where user_id = '56000000-0000-0000-0000-000000000005';

set local role authenticated;
select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"56000000-0000-0000-0000-000000000004","role":"authenticated","aal":"aal1"}',
  true
);
select public.create_community_post(
  (select id from public.community_channels where slug = 'welcome'),
  'discussion',
  'Mentioning private profile user',
  'Hello @private_dev, thanks for your help!',
  '{}'::uuid[]
);

reset role;
select is(
  (
    select count(*)::integer
    from public.notifications
    where user_id = '56000000-0000-0000-0000-000000000005'
      and category = 'community'
      and title = 'You were mentioned in a community discussion'
  ),
  1,
  '42e. Private-profile user receives mention notification via server-side @username resolution'
);

-- 42f. Reserved route slug ("appeals") is rejected when creating a channel
set local role authenticated;
select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"56000000-0000-0000-0000-000000000002","role":"authenticated","aal":"aal2"}',
  true
);
select throws_ok(
  $$select public.upsert_community_channel(null, 'appeals', 'Appeals', 'Conflicts with route', 'public', 'discussion', 30, false, false, 10)$$,
  '22023',
  null,
  '42f. Reserved channel slug "appeals" is rejected by upsert_community_channel'
);

reset role;
select pg_temp.test_set_claims('request.jwt.claims', '{"role":"service_role"}', true);
select lives_ok(
  $$delete from auth.users where id = '56000000-0000-0000-0000-000000000001'$$,
  '43. Hard-deleting a moderator from auth.users preserves history via ON DELETE SET NULL without constraint errors'
);

select * from finish();

rollback;

begin;
\ir helpers/rbac-fixtures.inc

select plan(28);

insert into auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at
) values
  (
    '71000000-0000-0000-0000-000000000001',
    '00000000-0000-0000-0000-000000000000',
    'authenticated', 'authenticated', 'discussion-lead@example.test',
    crypt('temporary-test-password', gen_salt('bf')), now(),
    '{"provider":"email","providers":["email"]}', '{"full_name":"Discussion Lead"}', now(), now()
  ),
  (
    '71000000-0000-0000-0000-000000000002',
    '00000000-0000-0000-0000-000000000000',
    'authenticated', 'authenticated', 'discussion-member@example.test',
    crypt('temporary-test-password', gen_salt('bf')), now(),
    '{"provider":"email","providers":["email"]}', '{"full_name":"Discussion Member"}', now(), now()
  ),
  (
    '71000000-0000-0000-0000-000000000003',
    '00000000-0000-0000-0000-000000000000',
    'authenticated', 'authenticated', 'discussion-outsider@example.test',
    crypt('temporary-test-password', gen_salt('bf')), now(),
    '{"provider":"email","providers":["email"]}', '{"full_name":"Discussion Outsider"}', now(), now()
  ),
  (
    '71000000-0000-0000-0000-000000000004',
    '00000000-0000-0000-0000-000000000000',
    'authenticated', 'authenticated', 'discussion-manager@example.test',
    crypt('temporary-test-password', gen_salt('bf')), now(),
    '{"provider":"email","providers":["email"]}', '{"full_name":"Discussion Manager"}', now(), now()
  );

insert into public.projects (
  id, slug, title, summary, category, source, status, visibility
) values (
  '72000000-0000-0000-0000-000000000001',
  'discussion-workflow-test',
  'Discussion Workflow Test',
  'A project used to verify discussion permissions.',
  'tools',
  'approved_external',
  'active',
  'members'
);

insert into public.project_members (project_id, user_id, role, status)
values
  (
    '72000000-0000-0000-0000-000000000001',
    '71000000-0000-0000-0000-000000000001',
    'lead',
    'active'
  ),
  (
    '72000000-0000-0000-0000-000000000001',
    '71000000-0000-0000-0000-000000000002',
    'contributor',
    'active'
  );

insert into public.leadership_assignments (user_id, role_id)
select '71000000-0000-0000-0000-000000000004', id
from public.roles
where key = 'president';

select ok(
  not has_table_privilege('anon', 'public.project_discussion_posts', 'SELECT'),
  'anonymous visitors have no project discussion access'
);

set local role anon;
select throws_ok(
  $$select * from public.project_discussion_posts$$,
  '42501',
  'permission denied for table project_discussion_posts',
  'anonymous visitors cannot read discussion messages'
);

reset role;
select pg_temp.prepare_rbac_fixture();
set local role authenticated;
select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"71000000-0000-0000-0000-000000000002","role":"authenticated","aal":"aal1"}',
  true
);

select is(
  (
    select count(*)
    from public.project_discussion_channels
    where project_id = '72000000-0000-0000-0000-000000000001'
      and slug = 'general'
      and is_default
  ),
  1::bigint,
  'every project receives a default general channel'
);

select is(
  (select count(*) from public.project_discussion_channels),
  1::bigint,
  'active project members can read their channels'
);

select throws_ok(
  $$insert into public.project_discussion_posts (channel_id, author_id, body_markdown)
    select id, auth.uid(), 'Direct insert should be denied.'
    from public.project_discussion_channels
    where slug = 'general'$$,
  '42501',
  'permission denied for table project_discussion_posts',
  'members must use the validated discussion post function'
);

select throws_ok(
  $$select public.create_project_discussion_channel(
    '72000000-0000-0000-0000-000000000001',
    'help',
    'Help',
    ''
  )$$,
  '42501',
  'Project-lead or project-management access is required',
  'only project leads and managers can create channels'
);

reset role;
set local role authenticated;
select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"71000000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal1"}',
  true
);

select lives_ok(
  $$select public.create_project_discussion_channel(
    '72000000-0000-0000-0000-000000000001',
    'help',
    'Help',
    'Ask project setup questions.'
  )$$,
  'project leads can create discussion channels'
);

select is(
  (select count(*) from public.project_discussion_channels where project_id = '72000000-0000-0000-0000-000000000001'),
  2::bigint,
  'new channels are visible to project members'
);

select set_config(
  'test.discussion_channel_id',
  (select id::text from public.project_discussion_channels where slug = 'general'),
  true
);

reset role;
set local role authenticated;
select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"71000000-0000-0000-0000-000000000003","role":"authenticated","aal":"aal1"}',
  true
);

select is(
  (select count(*) from public.project_discussion_channels),
  0::bigint,
  'non-members cannot discover project discussion channels'
);

select throws_ok(
  $$select public.post_project_discussion_message(
    current_setting('test.discussion_channel_id')::uuid,
    'A post from outside the team.',
    '{}'::uuid[]
  )$$,
  '42501',
  'Active project membership is required to post',
  'non-members cannot post in project discussions'
);

reset role;
set local role authenticated;
select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"71000000-0000-0000-0000-000000000002","role":"authenticated","aal":"aal1"}',
  true
);

select lives_ok(
  $$select public.post_project_discussion_message(
    (select id from public.project_discussion_channels where slug = 'general'),
    E'Please review the new setup steps.\\n\\n`pnpm test` covers the workflow. @{71000000-0000-0000-0000-000000000001}',
    array['71000000-0000-0000-0000-000000000001']::uuid[]
  )$$,
  'project members can post Markdown and mention active teammates'
);

select set_config(
  'test.discussion_post_id',
  (
    select id::text
    from public.project_discussion_posts
    where body_markdown like 'Please review the new setup steps.%'
  ),
  true
);

select is(
  (
    select count(*)
    from public.project_discussion_mentions
    where post_id = current_setting('test.discussion_post_id')::uuid
      and user_id = '71000000-0000-0000-0000-000000000001'
  ),
  1::bigint,
  'discussion mentions are stored for the selected project member'
);

select is(
  (
    select count(*)
    from public.project_discussion_history
    where post_id = current_setting('test.discussion_post_id')::uuid
      and action = 'posted'
      and actor_id = auth.uid()
  ),
  1::bigint,
  'new discussion messages are recorded in activity history'
);

select throws_ok(
  $$select public.post_project_discussion_message(
    (select id from public.project_discussion_channels where slug = 'general'),
    'Attempt to mention a user outside the project.',
    array['71000000-0000-0000-0000-000000000003']::uuid[]
  )$$,
  '22023',
  'Mentions must reference active members of this project',
  'mentions cannot target users outside the project'
);

select lives_ok(
  $$select public.edit_project_discussion_message(
    current_setting('test.discussion_post_id')::uuid,
    'Updated setup steps with a link: [contributing](https://example.test/contributing).',
    array['71000000-0000-0000-0000-000000000001']::uuid[]
  )$$,
  'authors can edit their own discussion message'
);

select ok(
  (
    select edited_at is not null
    from public.project_discussion_posts
    where id = current_setting('test.discussion_post_id')::uuid
  ),
  'edited discussion messages record their edit time'
);

select is(
  (
    select count(*)
    from public.project_discussion_history
    where post_id = current_setting('test.discussion_post_id')::uuid
  ),
  2::bigint,
  'message edits are appended to discussion history'
);

select is(
  (select count(*) from public.notifications where user_id = auth.uid() and title = 'You were mentioned in a project discussion'),
  0::bigint,
  'authors are not notified about their own mentions'
);

reset role;
set local role authenticated;
select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"71000000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal1"}',
  true
);

select is(
  (select count(*) from public.notifications where user_id = auth.uid() and title = 'You were mentioned in a project discussion'),
  1::bigint,
  'mentioned members receive an in-app notification'
);

update public.notification_preferences
set in_app_enabled = false
where user_id = auth.uid()
  and category = 'projects';

select is(
  (select in_app_enabled from public.notification_preferences where user_id = auth.uid() and category = 'projects'),
  false,
  'members can disable project notifications'
);

reset role;
set local role authenticated;
select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"71000000-0000-0000-0000-000000000002","role":"authenticated","aal":"aal1"}',
  true
);

select lives_ok(
  $$select public.post_project_discussion_message(
    (select id from public.project_discussion_channels where slug = 'general'),
    'A follow-up for @{71000000-0000-0000-0000-000000000001}.',
    array['71000000-0000-0000-0000-000000000001']::uuid[]
  )$$,
  'messages can mention members who opted out of in-app notifications'
);

reset role;
set local role authenticated;
select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"71000000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal1"}',
  true
);

select is(
  (select count(*) from public.notifications where user_id = auth.uid() and title = 'You were mentioned in a project discussion'),
  1::bigint,
  'disabled in-app preferences suppress new mention notifications'
);

select lives_ok(
  $$select public.post_project_discussion_message(
    (select id from public.project_discussion_channels where slug = 'general'),
    'A note from the project lead.',
    '{}'::uuid[]
  )$$,
  'project leads can post discussion messages'
);

select set_config(
  'test.lead_post_id',
  (
    select id::text
    from public.project_discussion_posts
    where body_markdown = 'A note from the project lead.'
  ),
  true
);

reset role;
set local role authenticated;
select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"71000000-0000-0000-0000-000000000002","role":"authenticated","aal":"aal1"}',
  true
);

select throws_ok(
  $$select public.edit_project_discussion_message(
    current_setting('test.lead_post_id')::uuid,
    'Unauthorized edit.',
    '{}'::uuid[]
  )$$,
  '42501',
  'Only the author or a project lead can edit this message',
  'members cannot edit another members message'
);

reset role;
set local role authenticated;
select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"71000000-0000-0000-0000-000000000004","role":"authenticated","aal":"aal1"}',
  true
);

select throws_ok(
  $$select public.create_project_discussion_channel(
    '72000000-0000-0000-0000-000000000001',
    'manager',
    'Manager',
    ''
  )$$,
  '42501',
  'Project-lead or project-management access is required',
  'project management actions require MFA'
);

select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"71000000-0000-0000-0000-000000000004","role":"authenticated","aal":"aal2"}',
  true
);

select lives_ok(
  $$select public.edit_project_discussion_message(
    current_setting('test.lead_post_id')::uuid,
    'An approved manager edit.',
    '{}'::uuid[]
  )$$,
  'AAL2 project managers can moderate project messages'
);

reset role;
update public.projects
set status = 'archived'
where id = '72000000-0000-0000-0000-000000000001';

set local role authenticated;
select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"71000000-0000-0000-0000-000000000002","role":"authenticated","aal":"aal1"}',
  true
);

select throws_ok(
  $$select public.post_project_discussion_message(
    (select id from public.project_discussion_channels where slug = 'general'),
    'This project is archived.',
    '{}'::uuid[]
  )$$,
  '22023',
  'Archived project discussions are read-only',
  'archived projects reject new discussion messages'
);

select is(
  (select count(*) from public.project_discussion_posts),
  3::bigint,
  'archived project discussion history remains readable to active members'
);

select * from finish();
rollback;

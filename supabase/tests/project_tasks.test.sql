begin;
\ir helpers/rbac-fixtures.inc

select plan(33);

insert into auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at
) values
  (
    '60000000-0000-0000-0000-000000000001',
    '00000000-0000-0000-0000-000000000000',
    'authenticated', 'authenticated', 'task-lead@example.test',
    crypt('temporary-test-password', gen_salt('bf')), now(),
    '{"provider":"email","providers":["email"]}', '{"full_name":"Task Lead"}', now(), now()
  ),
  (
    '60000000-0000-0000-0000-000000000002',
    '00000000-0000-0000-0000-000000000000',
    'authenticated', 'authenticated', 'task-member@example.test',
    crypt('temporary-test-password', gen_salt('bf')), now(),
    '{"provider":"email","providers":["email"]}', '{"full_name":"Task Member"}', now(), now()
  ),
  (
    '60000000-0000-0000-0000-000000000003',
    '00000000-0000-0000-0000-000000000000',
    'authenticated', 'authenticated', 'task-outsider@example.test',
    crypt('temporary-test-password', gen_salt('bf')), now(),
    '{"provider":"email","providers":["email"]}', '{"full_name":"Task Outsider"}', now(), now()
  ),
  (
    '60000000-0000-0000-0000-000000000004',
    '00000000-0000-0000-0000-000000000000',
    'authenticated', 'authenticated', 'task-candidate@example.test',
    crypt('temporary-test-password', gen_salt('bf')), now(),
    '{"provider":"email","providers":["email"]}', '{"full_name":"Task Candidate"}', now(), now()
  ),
  (
    '60000000-0000-0000-0000-000000000005',
    '00000000-0000-0000-0000-000000000000',
    'authenticated', 'authenticated', 'task-manager@example.test',
    crypt('temporary-test-password', gen_salt('bf')), now(),
    '{"provider":"email","providers":["email"]}', '{"full_name":"Task Manager"}', now(), now()
  );

insert into public.projects (
  id, slug, title, summary, category, source, status, visibility
) values (
  '70000000-0000-0000-0000-000000000001',
  'task-workflow-test',
  'Task Workflow Test',
  'A project used to verify task board access.',
  'tools',
  'approved_external',
  'active',
  'members'
);

insert into public.project_members (project_id, user_id, role, status)
values
  (
    '70000000-0000-0000-0000-000000000001',
    '60000000-0000-0000-0000-000000000001',
    'lead',
    'active'
  ),
  (
    '70000000-0000-0000-0000-000000000001',
    '60000000-0000-0000-0000-000000000002',
    'contributor',
    'active'
  );

insert into public.leadership_assignments (user_id, role_id)
select '60000000-0000-0000-0000-000000000005', id
from public.roles
where key = 'president';

select ok(
  not has_table_privilege('anon', 'public.project_tasks', 'SELECT'),
  'anonymous visitors have no project task access'
);

set local role anon;
select throws_ok(
  $$select * from public.project_tasks$$,
  '42501',
  'permission denied for table project_tasks',
  'anonymous visitors cannot read project tasks'
);

reset role;
select pg_temp.prepare_rbac_fixture();
set local role authenticated;
select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"60000000-0000-0000-0000-000000000003","role":"authenticated","aal":"aal1"}',
  true
);

select is(
  (select count(*) from public.project_tasks),
  0::bigint,
  'unrelated users cannot read project tasks'
);

select throws_ok(
  $$select public.add_project_member(
    '70000000-0000-0000-0000-000000000001',
    '60000000-0000-0000-0000-000000000003',
    'contributor'
  )$$,
  '42501',
  'Project-management permission is required',
  'project membership changes require project-management permission'
);

reset role;
set local role authenticated;
select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"60000000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal1"}',
  true
);

select lives_ok(
  $$insert into public.project_tasks (
    project_id, title, description, status, priority, assignee_id, labels, created_by
  ) values (
    '70000000-0000-0000-0000-000000000001',
    'Prepare the release checklist',
    'Review the release steps with the team.',
    'backlog',
    'high',
    '60000000-0000-0000-0000-000000000002',
    array['release', 'documentation'],
    auth.uid()
  )$$,
  'project leads can create tasks and assign active project members'
);

select set_config(
  'test.project_task_id',
  (select id::text from public.project_tasks where title = 'Prepare the release checklist'),
  true
);

select is(
  (
    select count(*)
    from public.project_task_status_history h
    join public.project_tasks t on t.id = h.task_id
    where t.title = 'Prepare the release checklist'
      and h.from_status is null
      and h.to_status = 'backlog'
  ),
  1::bigint,
  'task creation records its initial status'
);

select is(
  (select count(*) from public.project_members where project_id = '70000000-0000-0000-0000-000000000001'),
  2::bigint,
  'active project members can see their project team'
);

reset role;
set local role authenticated;
select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"60000000-0000-0000-0000-000000000002","role":"authenticated","aal":"aal1"}',
  true
);

select is(
  (select count(*) from public.project_tasks where title = 'Prepare the release checklist'),
  1::bigint,
  'active project members can read project tasks'
);

select lives_ok(
  $$update public.project_tasks
    set status = 'in_progress'
    where title = 'Prepare the release checklist'$$,
  'assignees can update their task status'
);

select is(
  (
    select count(*)
    from public.project_task_status_history h
    join public.project_tasks t on t.id = h.task_id
    where t.title = 'Prepare the release checklist'
  ),
  2::bigint,
  'task status changes are recorded in history'
);

select lives_ok(
  $$update public.project_tasks
    set status = 'done'
    where title = 'Prepare the release checklist'$$,
  'assignees can complete their task'
);

select ok(
  (
    select completed_at is not null
    from public.project_tasks
    where title = 'Prepare the release checklist'
  ),
  'completed tasks receive a completion timestamp'
);

select throws_ok(
  $$update public.project_tasks
    set assignee_id = '60000000-0000-0000-0000-000000000003'
    where title = 'Prepare the release checklist'$$,
  '22023',
  'Assignee must be an active member of this project',
  'assignees cannot reassign tasks'
);

select lives_ok(
  $$insert into public.project_task_comments (task_id, author_id, body)
    select id, auth.uid(), 'I finished the release checklist.'
    from public.project_tasks
    where title = 'Prepare the release checklist'$$,
  'project members can comment on tasks'
);

select is(
  (select count(*) from public.notifications where user_id = auth.uid() and title = 'Task assigned to you'),
  1::bigint,
  'assignees receive an in-app notification when assigned'
);

reset role;
set local role authenticated;
select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"60000000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal1"}',
  true
);

select lives_ok(
  $$insert into public.project_task_comments (task_id, author_id, body)
    select id, auth.uid(), 'The checklist is ready for review.'
    from public.project_tasks
    where title = 'Prepare the release checklist'$$,
  'project leads can comment on tasks'
);

reset role;
set local role authenticated;
select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"60000000-0000-0000-0000-000000000002","role":"authenticated","aal":"aal1"}',
  true
);

select is(
  (select count(*) from public.notifications where user_id = auth.uid() and title = 'New task comment'),
  1::bigint,
  'task assignees are notified about teammate comments'
);

reset role;
set local role authenticated;
select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"60000000-0000-0000-0000-000000000003","role":"authenticated","aal":"aal1"}',
  true
);

select is(
  (select count(*) from public.project_tasks),
  0::bigint,
  'task visibility is isolated from non-members'
);

select is(
  (select count(*) from public.project_task_comments),
  0::bigint,
  'task comments are isolated from non-members'
);

select throws_ok(
  $$insert into public.project_task_comments (task_id, author_id, body)
    values (
      current_setting('test.project_task_id')::uuid,
      auth.uid(),
      'Unauthorized comment'
    )$$,
  '42501',
  null,
  'non-members cannot comment on project tasks'
);

select throws_ok(
  $$insert into public.project_tasks (project_id, title, created_by)
    values (
      '70000000-0000-0000-0000-000000000001',
      'Unauthorized task',
      auth.uid()
    )$$,
  '42501',
  null,
  'non-members cannot create project tasks'
);

reset role;
set local role authenticated;
select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"60000000-0000-0000-0000-000000000005","role":"authenticated","aal":"aal1"}',
  true
);

select throws_ok(
  $$select public.add_project_member(
    '70000000-0000-0000-0000-000000000001',
    '60000000-0000-0000-0000-000000000004',
    'contributor'
  )$$,
  '42501',
  'Project-management permission is required',
  'project management requires a second authentication factor'
);

select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"60000000-0000-0000-0000-000000000005","role":"authenticated","aal":"aal2"}',
  true
);

select lives_ok(
  $$select public.add_project_member(
    '70000000-0000-0000-0000-000000000001',
    '60000000-0000-0000-0000-000000000004',
    'contributor'
  )$$,
  'project managers can add verified project members'
);

select is(
  (
    select role
    from public.project_members
    where project_id = '70000000-0000-0000-0000-000000000001'
      and user_id = '60000000-0000-0000-0000-000000000004'
  ),
  'contributor',
  'new members receive the requested role'
);

select lives_ok(
  $$select public.set_project_member_role(
    '70000000-0000-0000-0000-000000000001',
    '60000000-0000-0000-0000-000000000004',
    'maintainer'
  )$$,
  'project managers can change project member roles'
);

select is(
  (
    select role
    from public.project_members
    where project_id = '70000000-0000-0000-0000-000000000001'
      and user_id = '60000000-0000-0000-0000-000000000004'
  ),
  'maintainer',
  'role changes are persisted'
);

select lives_ok(
  $$update public.project_tasks
    set assignee_id = '60000000-0000-0000-0000-000000000004'
    where title = 'Prepare the release checklist'$$,
  'project managers can assign tasks to active members'
);

select lives_ok(
  $$select public.remove_project_member(
    '70000000-0000-0000-0000-000000000001',
    '60000000-0000-0000-0000-000000000004'
  )$$,
  'project managers can remove project members without deleting history'
);

select is(
  (
    select status
    from public.project_members
    where project_id = '70000000-0000-0000-0000-000000000001'
      and user_id = '60000000-0000-0000-0000-000000000004'
  ),
  'left',
  'removed members retain a left status'
);

select is(
  (
    select assignee_id
    from public.project_tasks
    where title = 'Prepare the release checklist'
  ),
  null::uuid,
  'removing a member clears their task assignments'
);

reset role;
update public.projects
set status = 'archived'
where id = '70000000-0000-0000-0000-000000000001';

set local role authenticated;
select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"60000000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal1"}',
  true
);

select lives_ok(
  $$update public.project_tasks
    set status = 'in_progress'
    where title = 'Prepare the release checklist'$$,
  'archived task updates are rejected by row-level security'
);

select is(
  (
    select status
    from public.project_tasks
    where title = 'Prepare the release checklist'
  ),
  'done',
  'archived project tasks remain unchanged'
);

select throws_ok(
  $$insert into public.project_task_comments (task_id, author_id, body)
    select id, auth.uid(), 'Late comment'
    from public.project_tasks
    where title = 'Prepare the release checklist'$$,
  '42501',
  null,
  'archived project tasks are read-only'
);

select * from finish();
rollback;

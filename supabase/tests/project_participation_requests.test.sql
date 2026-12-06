begin;
\ir helpers/rbac-fixtures.inc

select plan(38);

-- =====================================================================
-- Seed test users (UUID prefix 78000000-...)
-- 01 = Project Lead (verified, active member, lead on public & private projects)
-- 02 = Project Maintainer (verified, active member, maintainer on public project)
-- 03 = Contributor Applicant A (verified, active club member)
-- 04 = Contributor Applicant B (verified, active club member, formerly 'left' member)
-- 05 = Unverified User (email_confirmed_at is null)
-- 06 = Project Manager Admin (projects.manage permission via technical_lead role)
-- 07 = Unrelated Authenticated User (no role on projects)
-- =====================================================================
insert into auth.users (
  id, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at
) values
  ('78000000-0000-0000-0000-000000000001', 'part.lead@svit.edu.in', 'encrypted', now(), '{}'::jsonb, '{"display_name":"Lead Alice"}'::jsonb, now(), now()),
  ('78000000-0000-0000-0000-000000000002', 'part.maint@svit.edu.in', 'encrypted', now(), '{}'::jsonb, '{"display_name":"Maintainer Bob"}'::jsonb, now(), now()),
  ('78000000-0000-0000-0000-000000000003', 'part.app.a@svit.edu.in', 'encrypted', now(), '{}'::jsonb, '{"display_name":"Applicant Cara"}'::jsonb, now(), now()),
  ('78000000-0000-0000-0000-000000000004', 'part.app.b@svit.edu.in', 'encrypted', now(), '{}'::jsonb, '{"display_name":"Applicant Dan"}'::jsonb, now(), now()),
  ('78000000-0000-0000-0000-000000000005', 'part.unver@svit.edu.in', 'encrypted', null, '{}'::jsonb, '{"display_name":"Unverified Eve"}'::jsonb, now(), now()),
  ('78000000-0000-0000-0000-000000000006', 'part.mgr@svit.edu.in', 'encrypted', now(), '{}'::jsonb, '{"display_name":"Manager Frank"}'::jsonb, now(), now()),
  ('78000000-0000-0000-0000-000000000007', 'part.other@svit.edu.in', 'encrypted', now(), '{}'::jsonb, '{"display_name":"Other Grace"}'::jsonb, now(), now());

update public.profiles set display_name = 'Lead Alice' where id = '78000000-0000-0000-0000-000000000001';
update public.profiles set display_name = 'Maintainer Bob' where id = '78000000-0000-0000-0000-000000000002';
update public.profiles set display_name = 'Applicant Cara' where id = '78000000-0000-0000-0000-000000000003';
update public.profiles set display_name = 'Applicant Dan' where id = '78000000-0000-0000-0000-000000000004';
update public.profiles set display_name = 'Manager Frank' where id = '78000000-0000-0000-0000-000000000006';

-- Grant projects.manage explicitly to Manager Frank (user 06)
insert into public.leadership_assignments (user_id, role_id)
select '78000000-0000-0000-0000-000000000006', id from public.roles where key = 'tech_lead';

insert into public.user_permissions (user_id, permission_id, effect, granted_by)
select '78000000-0000-0000-0000-000000000006', id, 'grant', '78000000-0000-0000-0000-000000000006'
from public.permissions where key = 'projects.manage';

-- Opt Maintainer Bob OUT of in-app 'projects' notifications to verify preference handling
insert into public.notification_preferences (user_id, category, in_app_enabled, email_enabled)
values ('78000000-0000-0000-0000-000000000002', 'projects', false, false)
on conflict (user_id, category) do update set in_app_enabled = false;

-- Seed test projects
insert into public.projects (
  id, slug, title, summary, description, category, status, visibility, source
) values
  (
    '78100000-0000-0000-0000-000000000001',
    'part-public-active',
    'Participation Public Active',
    'An active public project accepting contributors.',
    'Full description of active public project.',
    'web',
    'active',
    'public',
    'approved_external'
  ),
  (
    '78100000-0000-0000-0000-000000000002',
    'part-registered-planning',
    'Participation Registered Planning',
    'A registered-only planning project.',
    'Full description of registered planning project.',
    'tooling',
    'planning',
    'registered',
    'approved_external'
  ),
  (
    '78100000-0000-0000-0000-000000000003',
    'part-private-members',
    'Participation Private Members',
    'A private members-only project.',
    'Full description of private project.',
    'infrastructure',
    'active',
    'members',
    'approved_external'
  ),
  (
    '78100000-0000-0000-0000-000000000004',
    'part-public-archived',
    'Participation Archived',
    'An archived project.',
    'Archived project description.',
    'web',
    'archived',
    'public',
    'approved_external'
  );

-- Seed project memberships
insert into public.project_members (project_id, user_id, role, status) values
  ('78100000-0000-0000-0000-000000000001', '78000000-0000-0000-0000-000000000001', 'lead', 'active'),
  ('78100000-0000-0000-0000-000000000001', '78000000-0000-0000-0000-000000000002', 'maintainer', 'active'),
  ('78100000-0000-0000-0000-000000000001', '78000000-0000-0000-0000-000000000004', 'contributor', 'left'),
  ('78100000-0000-0000-0000-000000000003', '78000000-0000-0000-0000-000000000001', 'lead', 'active');

-- =====================================================================
-- 1-3. Anonymous and unverified boundaries + direct table write revocation
-- =====================================================================
set local role anon;
select throws_ok(
  $$select public.submit_project_participation_request('78100000-0000-0000-0000-000000000001', 'contributor', 'I would love to contribute TypeScript tests and UI polish.')$$,
  '42501',
  null,
  '1. Anon cannot execute submit_project_participation_request'
);

reset role;
select pg_temp.prepare_rbac_fixture();
set local role authenticated;
select pg_temp.test_set_claims('request.jwt.claims', json_build_object('sub', '78000000-0000-0000-0000-000000000005', 'role', 'authenticated', 'aal', 'aal1')::text, true);

select throws_ok(
  $$select public.submit_project_participation_request('78100000-0000-0000-0000-000000000001', 'contributor', 'I would love to contribute TypeScript tests and UI polish.')$$,
  '42501',
  null,
  '2. Unverified email user cannot submit participation request'
);

select pg_temp.test_set_claims('request.jwt.claims', json_build_object('sub', '78000000-0000-0000-0000-000000000003', 'role', 'authenticated', 'aal', 'aal1')::text, true);

select throws_ok(
  $$insert into public.project_participation_requests (project_id, user_id, motivation) values ('78100000-0000-0000-0000-000000000001', '78000000-0000-0000-0000-000000000003', 'Bypassing RPC direct insert attempt text here.')$$,
  '42501',
  null,
  '3. Authenticated user cannot directly INSERT into project_participation_requests'
);

-- =====================================================================
-- 4-7. Project visibility, status, active-member, and validation guards
-- =====================================================================
select throws_ok(
  $$select public.submit_project_participation_request('78100000-0000-0000-0000-000000000003', 'contributor', 'Trying to request access to a private members-only project.')$$,
  '42501',
  'Project not found or not accepting participation requests',
  '4. Non-member requesting private (visibility=members) project fails with non-enumerating error'
);

select throws_ok(
  $$select public.submit_project_participation_request('78100000-0000-0000-0000-999999999999', 'contributor', 'Requesting a nonexistent project UUID should match private error.')$$,
  '42501',
  'Project not found or not accepting participation requests',
  '5. Nonexistent project UUID returns exact same error as private project (no enumeration)'
);

select throws_ok(
  $$select public.submit_project_participation_request('78100000-0000-0000-0000-000000000004', 'contributor', 'Trying to request participation on an archived project.')$$,
  '22023',
  'Project not found or not accepting participation requests',
  '6. Archived project rejects participation requests'
);

select throws_ok(
  $$select public.submit_project_participation_request('78100000-0000-0000-0000-000000000001', 'contributor', 'Too short')$$,
  '22023',
  null,
  '7. Short motivation (<20 chars) is rejected'
);

select throws_ok(
  $$select public.submit_project_participation_request('78100000-0000-0000-0000-000000000001', 'contributor', 'Valid motivation with an unsafe javascript portfolio link.', array['TypeScript'], '5h/week', 'javascript:alert(1)')$$,
  '22023',
  null,
  '8. Non-https portfolio URL is rejected'
);

-- Active member (Lead Alice) cannot request participation on their own active project
select pg_temp.test_set_claims('request.jwt.claims', json_build_object('sub', '78000000-0000-0000-0000-000000000001', 'role', 'authenticated', 'aal', 'aal1')::text, true);
select throws_ok(
  $$select public.submit_project_participation_request('78100000-0000-0000-0000-000000000001', 'contributor', 'I am already an active lead on this project and should be blocked.')$$,
  '23505',
  null,
  '9. Active project member cannot submit a participation request'
);

-- =====================================================================
-- 10-16. Valid submission, duplicate guard, history, notifications, RLS isolation
-- =====================================================================
select pg_temp.test_set_claims('request.jwt.claims', json_build_object('sub', '78000000-0000-0000-0000-000000000003', 'role', 'authenticated', 'aal', 'aal1')::text, true);

select lives_ok(
  $$select public.submit_project_participation_request(
      '78100000-0000-0000-0000-000000000001',
      'maintainer',
      'I have built PostgreSQL schemas and Next.js dashboards and would love to help maintain this project.',
      array['TypeScript', 'PostgreSQL', 'TypeScript'],
      '6 hours/week',
      'https://github.com/applicant-cara'
    )$$,
  '10. Verified contributor submits participation request to active public project'
);

select lives_ok(
  $$select public.submit_project_participation_request(
      '78100000-0000-0000-0000-000000000002',
      'contributor',
      'Excited to join this registered-only planning project and help shape initial architecture.'
    )$$,
  '11. Verified contributor submits participation request to registered planning project'
);

select throws_ok(
  $$select public.submit_project_participation_request(
      '78100000-0000-0000-0000-000000000001',
      'contributor',
      'Duplicate active participation request for the same project must fail.'
    )$$,
  '23505',
  null,
  '12. Duplicate active participation request is blocked'
);

select is(
  (select count(*)::integer from public.list_my_project_participation_requests()),
  2,
  '13. Applicant can list their own participation requests via RPC'
);

reset role;
select is(
  (select count(*)::integer
   from public.project_participation_request_history h
   join public.project_participation_requests r on r.id = h.request_id
   where r.project_id = '78100000-0000-0000-0000-000000000001'
     and r.user_id = '78000000-0000-0000-0000-000000000003'
     and h.from_status is null
     and h.to_status = 'submitted'),
  1,
  '14. Initial submitted status history entry is recorded'
);

select is(
  (select count(*)::integer
   from public.notifications
   where user_id = '78000000-0000-0000-0000-000000000001'
     and category = 'projects'
     and href = '/dashboard/projects/78100000-0000-0000-0000-000000000001/requests'
     and title = 'New project participation request'),
  1,
  '15. Project lead with default preferences receives in-app notification on request submission'
);

select is(
  (select count(*)::integer
   from public.notifications
   where user_id = '78000000-0000-0000-0000-000000000002'
     and category = 'projects'
     and href = '/dashboard/projects/78100000-0000-0000-0000-000000000001/requests'),
  0,
  '16. Maintainer who disabled in-app projects notifications does NOT receive notification'
);

-- Capture Cara's active request ID to prove an attacker who knows the UUID still cannot withdraw it
select set_config(
  'app.test_cara_req_id',
  (select id::text from public.project_participation_requests
   where project_id = '78100000-0000-0000-0000-000000000001'
     and user_id = '78000000-0000-0000-0000-000000000003'
     and status = 'submitted'),
  true
);

-- Unrelated authenticated user cannot see Applicant Cara's request via RLS
set local role authenticated;
select pg_temp.test_set_claims('request.jwt.claims', json_build_object('sub', '78000000-0000-0000-0000-000000000007', 'role', 'authenticated', 'aal', 'aal2')::text, true);

select is(
  (select count(*)::integer from public.project_participation_requests),
  0,
  '17. Unrelated user cannot view other users participation requests'
);

select throws_ok(
  $$select public.withdraw_project_participation_request(
      current_setting('app.test_cara_req_id')::uuid,
      1
    )$$,
  '42501',
  null,
  '18. Unrelated user knowing request UUID cannot withdraw another users request'
);

-- =====================================================================
-- 19-22. Withdrawal optimistic locking + re-application
-- =====================================================================
select pg_temp.test_set_claims('request.jwt.claims', json_build_object('sub', '78000000-0000-0000-0000-000000000003', 'role', 'authenticated', 'aal', 'aal1')::text, true);

select throws_ok(
  $$select public.withdraw_project_participation_request(
      (select id from public.project_participation_requests
       where project_id = '78100000-0000-0000-0000-000000000001'
         and user_id = '78000000-0000-0000-0000-000000000003'
         and status = 'submitted'),
      999
    )$$,
  '40001',
  null,
  '19. Withdraw with stale expected_version fails with 40001'
);

select lives_ok(
  $$select public.withdraw_project_participation_request(
      (select id from public.project_participation_requests
       where project_id = '78100000-0000-0000-0000-000000000001'
         and user_id = '78000000-0000-0000-0000-000000000003'
         and status = 'submitted'),
      1,
      'Need to finish exams first.'
    )$$,
  '20. Applicant withdraws their own submitted request'
);

select lives_ok(
  $$select public.submit_project_participation_request(
      '78100000-0000-0000-0000-000000000001',
      'maintainer',
      'Exams are done now! Ready to contribute TypeScript and PostgreSQL PRs regularly.'
    )$$,
  '21. Applicant can re-apply after withdrawing previous request'
);

-- =====================================================================
-- 22-27. Reviewer authorization, MFA (aal2), role escalation guard, self-review
-- =====================================================================
-- Lead Alice WITHOUT aal2 MFA
select pg_temp.test_set_claims('request.jwt.claims', json_build_object('sub', '78000000-0000-0000-0000-000000000001', 'role', 'authenticated', 'aal', 'aal1')::text, true);

select is(
  public.has_project_participation_review_role('78100000-0000-0000-0000-000000000001'),
  true,
  '22. Project lead has_project_participation_review_role returns true at aal1'
);

select is(
  public.can_review_project_participation('78100000-0000-0000-0000-000000000001'),
  false,
  '23. Project lead can_review_project_participation returns false without aal2 MFA'
);

select throws_ok(
  $$select * from public.list_project_participation_requests_for_review('78100000-0000-0000-0000-000000000001')$$,
  '42501',
  null,
  '24. Reviewer queue RPC rejects reviewers without aal2 MFA'
);

-- Maintainer Bob WITH aal2 MFA: can mark under_review, cannot grant 'maintainer' role
select pg_temp.test_set_claims('request.jwt.claims', json_build_object('sub', '78000000-0000-0000-0000-000000000002', 'role', 'authenticated', 'aal', 'aal2')::text, true);

select is(
  public.can_assign_project_maintainer_role('78100000-0000-0000-0000-000000000001'),
  false,
  '25. Maintainer cannot assign maintainer role'
);

select lives_ok(
  $$select public.review_project_participation_request(
      (select id from public.project_participation_requests
       where project_id = '78100000-0000-0000-0000-000000000001'
         and user_id = '78000000-0000-0000-0000-000000000003'
         and status = 'submitted'),
      'under_review',
      1,
      'Reviewing skills and prior contributions.'
    )$$,
  '26. Maintainer with aal2 can mark submitted request under_review'
);

select throws_ok(
  $$select public.review_project_participation_request(
      (select id from public.project_participation_requests
       where project_id = '78100000-0000-0000-0000-000000000001'
         and user_id = '78000000-0000-0000-0000-000000000003'
         and status = 'under_review'),
      'approved',
      2,
      'Attempting to grant maintainer role.',
      'maintainer'
    )$$,
  '42501',
  null,
  '27. Maintainer is blocked from approving with assigned_role = maintainer'
);

-- =====================================================================
-- 28-31. Rejection requires notes, self-review blocked, approval grants membership
-- =====================================================================
-- Lead Alice WITH aal2 MFA
select pg_temp.test_set_claims('request.jwt.claims', json_build_object('sub', '78000000-0000-0000-0000-000000000001', 'role', 'authenticated', 'aal', 'aal2')::text, true);

select throws_ok(
  $$select public.review_project_participation_request(
      (select id from public.project_participation_requests
       where project_id = '78100000-0000-0000-0000-000000000001'
         and user_id = '78000000-0000-0000-0000-000000000003'
         and status = 'under_review'),
      'rejected',
      2,
      'no'
    )$$,
  '22023',
  null,
  '28. Rejection with short review_notes (<5 chars) is rejected'
);

select lives_ok(
  $$select public.review_project_participation_request(
      (select id from public.project_participation_requests
       where project_id = '78100000-0000-0000-0000-000000000001'
         and user_id = '78000000-0000-0000-0000-000000000003'
         and status = 'under_review'),
      'rejected',
      2,
      'Please land two starter PRs first and re-apply for maintainer.'
    )$$,
  '29. Project lead with aal2 rejects request with detailed feedback'
);

-- Applicant Cara re-applies after rejection; Lead Alice approves as maintainer
select pg_temp.test_set_claims('request.jwt.claims', json_build_object('sub', '78000000-0000-0000-0000-000000000003', 'role', 'authenticated', 'aal', 'aal1')::text, true);
select lives_ok(
  $$select public.submit_project_participation_request(
      '78100000-0000-0000-0000-000000000001',
      'maintainer',
      'Merged three starter PRs and ready to co-maintain the codebase.'
    )$$,
  '30. Applicant can re-apply after rejection'
);

select pg_temp.test_set_claims('request.jwt.claims', json_build_object('sub', '78000000-0000-0000-0000-000000000001', 'role', 'authenticated', 'aal', 'aal2')::text, true);
select lives_ok(
  $$select public.review_project_participation_request(
      (select id from public.project_participation_requests
       where project_id = '78100000-0000-0000-0000-000000000001'
         and user_id = '78000000-0000-0000-0000-000000000003'
         and status = 'submitted'),
      'approved',
      1,
      'Welcome to the team as maintainer!',
      'maintainer'
    )$$,
  '31. Project lead with aal2 approves request with assigned_role = maintainer'
);

reset role;
select is(
  (select role || ':' || status
   from public.project_members
   where project_id = '78100000-0000-0000-0000-000000000001'
     and user_id = '78000000-0000-0000-0000-000000000003'),
  'maintainer:active',
  '32. Approval atomically creates active project_members record with assigned role'
);

select is(
  (select count(*)::integer
   from public.notifications
   where user_id = '78000000-0000-0000-0000-000000000003'
     and category = 'projects'
     and title in ('Project participation approved', 'Project participation request update')),
  2,
  '33. Applicant receives notifications for rejection and approval decisions'
);

-- =====================================================================
-- 34-35. Former ('left') member reactivation on approval + self-review guard
-- =====================================================================
set local role authenticated;
select pg_temp.test_set_claims('request.jwt.claims', json_build_object('sub', '78000000-0000-0000-0000-000000000004', 'role', 'authenticated', 'aal', 'aal1')::text, true);
select public.submit_project_participation_request(
  '78100000-0000-0000-0000-000000000001',
  'contributor',
  'Returning contributor ready to pick up documentation and frontend tasks again.'
);

-- Manager Frank (projects.manage) with aal2 approves Dan -> reactivates left membership
select pg_temp.test_set_claims('request.jwt.claims', json_build_object('sub', '78000000-0000-0000-0000-000000000006', 'role', 'authenticated', 'aal', 'aal2')::text, true);
select lives_ok(
  $$select public.review_project_participation_request(
      (select id from public.project_participation_requests
       where project_id = '78100000-0000-0000-0000-000000000001'
         and user_id = '78000000-0000-0000-0000-000000000004'
         and status = 'submitted'),
      'approved',
      1,
      'Welcome back!'
    )$$,
  '34. Project manager with projects.manage and aal2 approves returning contributor'
);

reset role;
select is(
  (select status
   from public.project_members
   where project_id = '78100000-0000-0000-0000-000000000001'
     and user_id = '78000000-0000-0000-0000-000000000004'),
  'active',
  '35. Former left project member is atomically reactivated to active status on approval'
);

-- Self-review guard: Manager Frank submits request for project 2, then tries to self-approve
set local role authenticated;
select pg_temp.test_set_claims('request.jwt.claims', json_build_object('sub', '78000000-0000-0000-0000-000000000006', 'role', 'authenticated', 'aal', 'aal2')::text, true);
select public.submit_project_participation_request(
  '78100000-0000-0000-0000-000000000002',
  'contributor',
  'Manager Frank submitting a request and attempting to self-approve it.'
);

select throws_ok(
  $$select public.review_project_participation_request(
      (select id from public.project_participation_requests
       where project_id = '78100000-0000-0000-0000-000000000002'
         and user_id = '78000000-0000-0000-0000-000000000006'
         and status = 'submitted'),
      'approved',
      1,
      'Self approval attempt'
    )$$,
  '42501',
  null,
  '36. Reviewer cannot approve their own participation request'
);

-- =====================================================================
-- 37-38. Approval cannot overwrite/demote an applicant manually added as active member
-- =====================================================================
reset role;
-- Suppose Cara had an open request on project 2, then was manually added as active maintainer
insert into public.project_members (project_id, user_id, role, status)
values ('78100000-0000-0000-0000-000000000002', '78000000-0000-0000-0000-000000000003', 'maintainer', 'active');

set local role authenticated;
select pg_temp.test_set_claims('request.jwt.claims', json_build_object('sub', '78000000-0000-0000-0000-000000000006', 'role', 'authenticated', 'aal', 'aal2')::text, true);

select throws_ok(
  $$select public.review_project_participation_request(
      (select id from public.project_participation_requests
       where project_id = '78100000-0000-0000-0000-000000000002'
         and user_id = '78000000-0000-0000-0000-000000000003'
         and status = 'submitted'),
      'approved',
      1,
      'Old request approval attempt',
      'contributor'
    )$$,
  '23505',
  null,
  '37. Approving older request for already-active member fails with 23505 instead of demoting role'
);

reset role;
select is(
  (select role
   from public.project_members
   where project_id = '78100000-0000-0000-0000-000000000002'
     and user_id = '78000000-0000-0000-0000-000000000003'),
  'maintainer',
  '38. Existing active maintainer role remains preserved'
);

select * from finish();

rollback;

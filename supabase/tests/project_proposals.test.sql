begin;
\ir helpers/rbac-fixtures.inc

select plan(25);

insert into auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at
) values
  (
    '40000000-0000-0000-0000-000000000001',
    '00000000-0000-0000-0000-000000000000',
    'authenticated', 'authenticated', 'proposal-owner@example.test',
    crypt('temporary-test-password', gen_salt('bf')), now(),
    '{"provider":"email","providers":["email"]}', '{"full_name":"Proposal Owner"}', now(), now()
  ),
  (
    '40000000-0000-0000-0000-000000000002',
    '00000000-0000-0000-0000-000000000000',
    'authenticated', 'authenticated', 'proposal-author@example.test',
    crypt('temporary-test-password', gen_salt('bf')), now(),
    '{"provider":"email","providers":["email"]}', '{"full_name":"Proposal Author"}', now(), now()
  ),
  (
    '40000000-0000-0000-0000-000000000003',
    '00000000-0000-0000-0000-000000000000',
    'authenticated', 'authenticated', 'proposal-manager@example.test',
    crypt('temporary-test-password', gen_salt('bf')), now(),
    '{"provider":"email","providers":["email"]}', '{"full_name":"Proposal Manager"}', now(), now()
  );

insert into public.leadership_assignments (user_id, role_id)
select '40000000-0000-0000-0000-000000000003', id
from public.roles
where key = 'president';

insert into public.project_proposals (
  id, proposer_id, title, short_description, problem_statement, proposed_solution,
  objectives, expected_outcomes, technologies, domain, timeline, milestones,
  required_skills, proposed_team, repository_url, supporting_documentation_url,
  visibility, submission_rationale, status
) values (
  '50000000-0000-0000-0000-000000000001',
  '40000000-0000-0000-0000-000000000002',
  'Community Transliteration Lab',
  'Build an open transliteration toolkit.',
  'Current tools do not support community language datasets.',
  'Create a maintainable open-source transliteration library.',
  array['Publish a reusable library'],
  'Community members can process text with documented tools.',
  array['typescript', 'postgresql'],
  'web',
  'Ten weeks',
  array['Collect requirements', 'Release an initial version'],
  array['TypeScript', 'Testing'],
  array['proposal-author'],
  'https://github.com/example/transliteration-lab',
  'https://example.test/project-brief',
  'members',
  'This proposal supports accessible language technology.',
  'submitted'
);

select ok(
  not has_table_privilege('anon', 'public.project_proposals', 'SELECT'),
  'anonymous visitors have no project proposal table access'
);

set local role anon;
select throws_ok(
  $$select * from public.project_proposals$$,
  '42501',
  'permission denied for table project_proposals',
  'anonymous visitors cannot read proposals'
);

reset role;
select pg_temp.prepare_rbac_fixture();
set local role authenticated;
select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"40000000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal1"}',
  true
);

select is(
  (select count(*) from public.project_proposals),
  0::bigint,
  'users cannot read other peoples proposals'
);

select lives_ok(
  $$insert into public.project_proposals (proposer_id, title)
    values (auth.uid(), 'My project draft')$$,
  'registered users can create their own draft'
);

select is(
  (select count(*) from public.project_proposals),
  1::bigint,
  'users can read their own draft'
);

select lives_ok(
  $$update public.project_proposals
    set status = 'submitted',
        short_description = 'A useful project summary',
        problem_statement = 'A real problem to solve.',
        proposed_solution = 'Build a practical open solution.',
        objectives = array['Publish an initial release'],
        expected_outcomes = 'A useful community project.',
        technologies = array['typescript'],
        timeline = 'Eight weeks',
        milestones = array['Prototype', 'Release'],
        required_skills = array['TypeScript'],
        proposed_team = array['Solo'],
        submission_rationale = 'This can help the wider community.'
    where title = 'My project draft'$$,
  'owners can submit a complete draft'
);

select lives_ok(
  $$update public.project_proposals set status = 'approved'
    where title = 'My project draft'$$,
  'owner update of a submitted proposal does not raise an error'
);

select is(
  (select status from public.project_proposals where title = 'My project draft'),
  'submitted',
  'owners cannot approve their submitted proposals'
);

select is(
  (select count(*) from public.project_proposals
   where proposer_id = '40000000-0000-0000-0000-000000000002'),
  0::bigint,
  'users cannot read another proposers submission'
);

select ok(
  not has_table_privilege('authenticated', 'public.project_proposals', 'DELETE'),
  'authenticated users cannot permanently delete proposals'
);

reset role;
set local role authenticated;
select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"40000000-0000-0000-0000-000000000003","role":"authenticated","aal":"aal1"}',
  true
);

select throws_ok(
  $$select public.review_project_proposal(
    '50000000-0000-0000-0000-000000000001',
    'under_review',
    null
  )$$,
  '42501',
  'Project-management permission is required',
  'project review requires AAL2'
);

select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"40000000-0000-0000-0000-000000000003","role":"authenticated","aal":"aal2"}',
  true
);

select is(
  (select count(*) from public.project_proposals),
  2::bigint,
  'project managers can review proposals from all users'
);

select throws_ok(
  $$select public.review_project_proposal(
    '50000000-0000-0000-0000-000000000001',
    'approved',
    null
  )$$,
  '22023',
  'Proposal must be under review before it can be approved or rejected',
  'submitted proposals cannot skip the review stage'
);

select lives_ok(
  $$select public.review_project_proposal(
    '50000000-0000-0000-0000-000000000001',
    'under_review',
    null
  )$$,
  'project managers can start proposal review'
);

select lives_ok(
  $$select public.review_project_proposal(
    '50000000-0000-0000-0000-000000000001',
    'approved',
    'Approved for planning.'
  )$$,
  'project managers can approve a proposal under review'
);

select is(
  (select status from public.project_proposals
   where id = '50000000-0000-0000-0000-000000000001'),
  'approved',
  'approval updates the proposal lifecycle'
);

select ok(
  exists (
    select 1
    from public.project_proposals proposal
    join public.projects project on project.id = proposal.project_id
    where proposal.id = '50000000-0000-0000-0000-000000000001'
      and project.source = 'approved_external'
      and project.status = 'planning'
      and project.category = 'web'
      and project.visibility = 'members'
      and project.repository_url = 'https://github.com/example/transliteration-lab'
      and project.docs_url = 'https://example.test/project-brief'
  ),
  'approval atomically creates a project with proposal metadata'
);

select ok(
  exists (
    select 1
    from public.project_proposals proposal
    join public.projects project on project.id = proposal.project_id
    where proposal.id = '50000000-0000-0000-0000-000000000001'
      and position('Current tools do not support community language datasets.' in project.description) > 0
      and position('Community members can process text with documented tools.' in project.description) > 0
      and position('proposal-author' in project.description) = 0
      and position('This proposal supports accessible language technology.' in project.description) = 0
  ),
  'approved project preserves proposal problem and outcome details'
);

select is(
  (select count(*) from public.project_members
   where project_id = (
     select project_id from public.project_proposals
     where id = '50000000-0000-0000-0000-000000000001'
   )),
  0::bigint,
  'approval does not automatically grant project membership'
);

reset role;
set local role authenticated;
select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"40000000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal1"}',
  true
);

select is(
  (select count(*) from public.projects where title = 'Community Transliteration Lab'),
  0::bigint,
  'member-only approved projects stay hidden from unrelated users'
);

reset role;
set local role authenticated;
select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"40000000-0000-0000-0000-000000000003","role":"authenticated","aal":"aal2"}',
  true
);

select lives_ok(
  $$select public.review_project_proposal(
    (select id from public.project_proposals where title = 'My project draft'),
    'under_review',
    null
  )$$,
  'a submitted proposal can be moved into review'
);

select throws_ok(
  $$select public.review_project_proposal(
    (select id from public.project_proposals where title = 'My project draft'),
    'rejected',
    null
  )$$,
  '22023',
  'A reason is required when rejecting a proposal',
  'rejection requires reviewer feedback'
);

select lives_ok(
  $$select public.review_project_proposal(
    (select id from public.project_proposals where title = 'My project draft'),
    'rejected',
    'Please revise the project scope and resubmit through the club process.'
  )$$,
  'project managers can reject proposals with feedback'
);

reset role;
set local role authenticated;
select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"40000000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal1"}',
  true
);

select is(
  (select status from public.project_proposals where title = 'My project draft'),
  'rejected',
  'proposers can see the final status of their proposal'
);

select is(
  (select review_notes from public.project_proposals where title = 'My project draft'),
  'Please revise the project scope and resubmit through the club process.',
  'proposers can read reviewer feedback on their own proposal'
);

select * from finish();
rollback;

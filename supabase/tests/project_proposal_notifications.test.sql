begin;
select plan(17);

-- 1 president, 2 opted out, 3 suspended, 4 unverified, 5 unbound,
-- 6 applicant, 7 eligible president who also submits a proposal.
insert into auth.users (id, email, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
select ('ea000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid,
       'proposal-notify-' || n || '@example.test',
       case when n = 4 then null else now() end, '{}'::jsonb, '{}'::jsonb, now(), now()
from generate_series(1, 7) n;

insert into auth.identities(user_id, provider, provider_id, identity_data, created_at, updated_at)
select ('ea000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid, 'github',
       (950000000 + n)::text, '{}'::jsonb, now(), now()
from generate_series(1, 7) n where n <> 5 and n <> 6;
insert into public.github_accounts(user_id, github_account_id, username, profile_url)
select ('ea000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid,
       950000000 + n, 'proposal-notify-' || n, 'https://github.com/proposal-notify-' || n
from generate_series(1, 7) n where n <> 5 and n <> 6;
insert into public.leadership_assignments(user_id, role_id)
select ('ea000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid, r.id
from generate_series(1, 7) n join public.roles r on r.key = 'president'
where n <> 6;
update public.profiles set account_status = 'suspended' where id = 'ea000000-0000-0000-0000-000000000003';
insert into public.notification_preferences (user_id, category, in_app_enabled, email_enabled)
values ('ea000000-0000-0000-0000-000000000002', 'projects', false, false)
on conflict (user_id, category) do update set in_app_enabled = false;

select ok(not has_function_privilege('authenticated', 'public.notify_project_proposal_submission()', 'EXECUTE'), 'trigger function is not callable by authenticated users');
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"ea000000-0000-0000-0000-000000000006","role":"authenticated","aal":"aal1"}', true);
select lives_ok($$insert into public.project_proposals (
  proposer_id, title, short_description, problem_statement, proposed_solution,
  objectives, expected_outcomes, technologies, timeline, milestones, required_skills,
  proposed_team, submission_rationale, status
) values (
  auth.uid(), 'Private proposal', 'Summary', 'Problem', 'Solution',
  array['Objective'], 'Outcome', array['SQL'], 'One month', array['Milestone'], array['SQL'],
  array['Team'], 'Rationale', 'submitted'
)$$, 'applicant can submit a proposal directly');
reset role;
select is((select count(*) from public.notifications where user_id = 'ea000000-0000-0000-0000-000000000001' and title = 'New project proposal' and category = 'projects' and href = (select '/admin/projects/proposals/' || id::text from public.project_proposals where title = 'Private proposal')), 1::bigint, 'eligible president receives a linked notification without an active session');
select is((select count(*) from public.notifications where user_id in ('ea000000-0000-0000-0000-000000000002', 'ea000000-0000-0000-0000-000000000003', 'ea000000-0000-0000-0000-000000000004', 'ea000000-0000-0000-0000-000000000005') and title = 'New project proposal'), 0::bigint, 'opted-out, suspended, unverified and unbound accounts are excluded');
select is((select count(*) from public.notifications where user_id = 'ea000000-0000-0000-0000-000000000006' and title = 'New project proposal'), 0::bigint, 'applicant does not receive a reviewer notice');
select is((select required_permission from public.notifications where user_id = 'ea000000-0000-0000-0000-000000000001' and title = 'New project proposal'), 'projects.manage', 'review notice is permission-scoped');
select is((select body from public.notifications where user_id = 'ea000000-0000-0000-0000-000000000001' and title = 'New project proposal'), 'A project proposal has been submitted for review.', 'notification body does not expose proposal details');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"ea000000-0000-0000-0000-000000000006","role":"authenticated","aal":"aal1"}', true);
select lives_ok($$insert into public.project_proposals (proposer_id, title) values (auth.uid(), 'Draft')$$, 'applicant can save a draft');
reset role;
select is((select count(*) from public.notifications where href = (select '/admin/projects/proposals/' || id::text from public.project_proposals where title = 'Draft')), 0::bigint, 'draft creates no notification');
set local role authenticated;
select lives_ok($$update public.project_proposals set status = 'submitted', short_description = 'Summary', problem_statement = 'Problem', proposed_solution = 'Solution', objectives = array['Objective'], expected_outcomes = 'Outcome', technologies = array['SQL'], timeline = 'One month', milestones = array['Milestone'], required_skills = array['SQL'], proposed_team = array['Team'], submission_rationale = 'Rationale' where title = 'Draft'$$, 'applicant submits the draft');
reset role;
select is((select count(*) from public.notifications where user_id = 'ea000000-0000-0000-0000-000000000001' and href = (select '/admin/projects/proposals/' || id::text from public.project_proposals where title = 'Draft')), 1::bigint, 'draft-to-submitted sends one notification');
update public.project_proposals set status = 'submitted' where title = 'Draft';
select is((select count(*) from public.notifications where user_id = 'ea000000-0000-0000-0000-000000000001' and href = (select '/admin/projects/proposals/' || id::text from public.project_proposals where title = 'Draft')), 1::bigint, 'repeated submitted status does not notify again');
update public.project_proposals set status = 'under_review', reviewed_by = 'ea000000-0000-0000-0000-000000000001', reviewed_at = now() where title = 'Draft';
select is((select count(*) from public.notifications where user_id = 'ea000000-0000-0000-0000-000000000001' and href = (select '/admin/projects/proposals/' || id::text from public.project_proposals where title = 'Draft')), 1::bigint, 'entering review does not send a submission notification');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"ea000000-0000-0000-0000-000000000007","role":"authenticated","aal":"aal1"}', true);
select lives_ok($$insert into public.project_proposals (
  proposer_id, title, short_description, problem_statement, proposed_solution,
  objectives, expected_outcomes, technologies, timeline, milestones, required_skills,
  proposed_team, submission_rationale, status
) values (
  auth.uid(), 'Manager proposal', 'Summary', 'Problem', 'Solution',
  array['Objective'], 'Outcome', array['SQL'], 'One month', array['Milestone'], array['SQL'],
  array['Team'], 'Rationale', 'submitted'
)$$, 'eligible manager can submit a proposal');
reset role;
select is((select count(*) from public.notifications where user_id = 'ea000000-0000-0000-0000-000000000007' and href = (select '/admin/projects/proposals/' || id::text from public.project_proposals where title = 'Manager proposal')), 0::bigint, 'manager is not notified as reviewer of own proposal');
select is((select count(*) from public.notifications where user_id = 'ea000000-0000-0000-0000-000000000001' and href = (select '/admin/projects/proposals/' || id::text from public.project_proposals where title = 'Manager proposal')), 1::bigint, 'other eligible managers still receive notification');

select ok(not exists (select 1 from public.notifications where title = 'New project proposal' and priority is distinct from 'important'), 'proposal reviewer notices have important priority');
select * from finish();
rollback;

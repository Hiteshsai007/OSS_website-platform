begin;
select no_plan();

-- 01: unbound higher Secretary + bound Tech Lead; 02: disconnected GitHub;
-- 03: suspended; 04: unverified email; 05: unbound Tech Lead;
-- 06: bound Secretary + bound Tech Lead (highest role has no projects.manage);
-- 07: opted out; 08: eligible Tech Lead with no sign-in session;
-- 09: applicant; 10: project-scoped lead.
insert into auth.users (id, email, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
select ('fa000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid,
       'project-notify-' || n || '@example.test',
       case when n = 4 then null else now() end, '{}'::jsonb, '{}'::jsonb, now(), now()
from generate_series(1, 10) n;

-- Historical assignments predate GitHub links and are deliberately unbound.
insert into public.leadership_assignments(user_id, role_id)
select ('fa000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid, r.id
from (values (1, 'secretary'), (5, 'tech_lead')) as assignments(n, role_key)
join public.roles r on r.key = assignments.role_key;

insert into auth.identities(user_id, provider, provider_id, identity_data, created_at, updated_at)
select ('fa000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid, 'github',
       (940000000 + n)::text, '{}'::jsonb, now(), now()
from generate_series(1, 8) n where n <> 5;
insert into public.github_accounts(user_id, github_account_id, username, profile_url)
select ('fa000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid,
       940000000 + n, 'project-notify-' || n, 'https://github.com/project-notify-' || n
from generate_series(1, 8) n where n <> 5;

-- The binding trigger binds these new roles to the verified GitHub identities.
insert into public.leadership_assignments(user_id, role_id)
select ('fa000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid, r.id
from (values (1, 'tech_lead'), (2, 'tech_lead'), (3, 'tech_lead'),
             (4, 'tech_lead'), (6, 'secretary'), (6, 'tech_lead'),
             (7, 'tech_lead'), (8, 'tech_lead')) as assignments(n, role_key)
join public.roles r on r.key = assignments.role_key;
update public.github_accounts set disconnected_at = now() where user_id = 'fa000000-0000-0000-0000-000000000002';
update public.profiles set account_status = 'suspended' where id = 'fa000000-0000-0000-0000-000000000003';
insert into public.notification_preferences (user_id, category, in_app_enabled, email_enabled)
values ('fa000000-0000-0000-0000-000000000007', 'projects', false, false)
on conflict (user_id, category) do update set in_app_enabled = false;

insert into public.projects (id, slug, title, summary, description, category, status, visibility, source) values
 ('fb000000-0000-0000-0000-000000000001', 'notify-no-lead', 'No lead project', 'Summary', 'Description', 'web', 'active', 'public', 'approved_external'),
 ('fb000000-0000-0000-0000-000000000002', 'notify-has-lead', 'Lead project', 'Summary', 'Description', 'web', 'active', 'public', 'approved_external'),
 ('fb000000-0000-0000-0000-000000000003', 'notify-actor', 'Actor project', 'Summary', 'Description', 'web', 'active', 'public', 'approved_external'),
 ('fb000000-0000-0000-0000-000000000004', 'notify-unverified-lead', 'Unverified lead project', 'Summary', 'Description', 'web', 'active', 'public', 'approved_external');
insert into public.project_members(project_id, user_id, role, status)
values ('fb000000-0000-0000-0000-000000000002', 'fa000000-0000-0000-0000-000000000010', 'lead', 'active'),
       ('fb000000-0000-0000-0000-000000000004', 'fa000000-0000-0000-0000-000000000004', 'lead', 'active'),
       ('fb000000-0000-0000-0000-000000000002', 'fa000000-0000-0000-0000-000000000001', 'maintainer', 'active');

select is(public.rbac_effective_role('fa000000-0000-0000-0000-000000000001'), 'secretary', 'historical role is higher than the bound role');
select is(public.rbac_github_eligible_role('fa000000-0000-0000-0000-000000000001'), 'tech_lead', 'prospective effective role ignores unbound higher assignment');
select is(public.rbac_github_eligible_role('fa000000-0000-0000-0000-000000000006'), 'secretary', 'highest bound role wins instead of a union of grants');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"fa000000-0000-0000-0000-000000000009","role":"authenticated","aal":"aal1"}', true);
select lives_ok($$select public.submit_project_participation_request('fb000000-0000-0000-0000-000000000001', 'contributor', 'I would like to help build and test this project.')$$, 'applicant submits to a project with no lead');
select lives_ok($$select public.submit_project_participation_request('fb000000-0000-0000-0000-000000000002', 'contributor', 'I would like to help build and test this project.')$$, 'applicant submits to a project with a lead');
select lives_ok($$select public.submit_project_participation_request('fb000000-0000-0000-0000-000000000004', 'contributor', 'I would like to help build and test this project.')$$, 'applicant submits to project with an unverified lead');
reset role;

select is((select count(*) from public.notifications where user_id = 'fa000000-0000-0000-0000-000000000001' and title = 'New project participation request' and href = '/dashboard/projects/fb000000-0000-0000-0000-000000000001/requests'), 1::bigint, 'bound Tech Lead receives fallback despite an unbound higher role');
select is((select count(*) from public.notifications where user_id = 'fa000000-0000-0000-0000-000000000008' and title = 'New project participation request' and href = '/dashboard/projects/fb000000-0000-0000-0000-000000000001/requests'), 1::bigint, 'prospectively eligible manager need not have an active session');
select is((select count(*) from public.notifications where user_id in ('fa000000-0000-0000-0000-000000000002', 'fa000000-0000-0000-0000-000000000003', 'fa000000-0000-0000-0000-000000000004', 'fa000000-0000-0000-0000-000000000005', 'fa000000-0000-0000-0000-000000000006', 'fa000000-0000-0000-0000-000000000007') and title = 'New project participation request' and href = '/dashboard/projects/fb000000-0000-0000-0000-000000000001/requests'), 0::bigint, 'disconnected, suspended, unverified, unbound, higher non-manager and opted-out users receive no fallback');
select is((select count(*) from public.notifications where user_id = 'fa000000-0000-0000-0000-000000000010' and title = 'New project participation request' and href = '/dashboard/projects/fb000000-0000-0000-0000-000000000002/requests'), 1::bigint, 'project-scoped lead is notified');
select is((select count(*) from public.notifications where user_id = 'fa000000-0000-0000-0000-000000000001' and title = 'New project participation request' and href = '/dashboard/projects/fb000000-0000-0000-0000-000000000002/requests'), 1::bigint, 'overlapping global and project reviewer receives exactly one notice');
select is((select count(*) from public.notifications where user_id = 'fa000000-0000-0000-0000-000000000008' and title = 'New project participation request' and href = '/dashboard/projects/fb000000-0000-0000-0000-000000000002/requests'), 1::bigint, 'global-only reviewer receives notice even when a project lead exists');

select is((select count(*) from public.notifications where user_id = 'fa000000-0000-0000-0000-000000000004' and title = 'New project participation request' and href like '%000000000004/requests'), 0::bigint, 'unverified project lead receives no reviewer notice');
select is((select count(*) from public.notifications where user_id = 'fa000000-0000-0000-0000-000000000001' and title = 'New project participation request' and href like '%000000000004/requests'), 1::bigint, 'eligible global reviewer is notified even when a lead is unverified');
select is((select priority from public.notifications where user_id = 'fa000000-0000-0000-0000-000000000010' and title = 'New project participation request'), 'important', 'project reviewer notice is important');
-- A malformed historical notice must fail closed, not leak to its owner.
insert into public.notifications (user_id, category, title, body, href) values
 ('fa000000-0000-0000-0000-000000000010', 'projects', 'New project participation request', 'Malformed private notice', '/dashboard/projects/not-a-uuid/requests'),
 ('fa000000-0000-0000-0000-000000000010', 'projects', 'New project participation request', 'Other project private notice', '/dashboard/projects/FB000000-0000-0000-0000-000000000001/requests'),
 ('fa000000-0000-0000-0000-000000000010', 'projects', 'Personal notice', 'Personal notice visible', '/dashboard/projects');
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"fa000000-0000-0000-0000-000000000010","role":"authenticated","aal":"aal1"}', true);
select is((select count(*) from public.notifications where title = 'New project participation request'), 0::bigint, 'lead cannot view reviewer details without MFA');
select is((select count(*) from public.notifications where title = 'Personal notice'), 1::bigint, 'personal notice remains visible without reviewer MFA');
select set_config('request.jwt.claims', '{"sub":"fa000000-0000-0000-0000-000000000010","role":"authenticated","aal":"aal2"}', true);
select is((select count(*) from public.notifications where title = 'New project participation request'), 1::bigint, 'authorized lead can view only correctly scoped reviewer notice');
select ok((public.export_my_personal_data() -> 'notifications')::text like '%Lead project%' and (public.export_my_personal_data() -> 'notifications')::text not like '%Malformed private notice%' and (public.export_my_personal_data() -> 'notifications')::text not like '%Other project private notice%', 'export includes authorized notice but rejects malformed and unrelated project scopes');
select throws_ok($$update public.notifications set priority = 'critical' where title = 'Personal notice'$$, '42501', null, 'recipient cannot forge priority');
reset role;
update public.project_members set role = 'contributor' where project_id = 'fb000000-0000-0000-0000-000000000002' and user_id = 'fa000000-0000-0000-0000-000000000010';
set local role authenticated;
select is((select count(*) from public.notifications where title = 'New project participation request'), 0::bigint, 'former lead loses access to existing reviewer notice');
select ok((public.export_my_personal_data() -> 'notifications')::text not like '%Lead project%' and (public.export_my_personal_data() -> 'notifications')::text like '%Personal notice visible%', 'export applies the same current project authorization');
select lives_ok($$update public.notifications set read_at = now() where title = 'New project participation request'$$, 'former lead cannot update hidden notice');
reset role;
select is((select count(*) from public.notifications where user_id = 'fa000000-0000-0000-0000-000000000010' and title = 'New project participation request' and read_at is not null), 0::bigint, 'hidden notice was not modified');
update public.project_members set role = 'lead' where project_id = 'fb000000-0000-0000-0000-000000000002' and user_id = 'fa000000-0000-0000-0000-000000000010';
update public.profiles set account_status = 'suspended' where id = 'fa000000-0000-0000-0000-000000000010';
set local role authenticated;
select is((select count(*) from public.notifications where title = 'New project participation request'), 0::bigint, 'suspension hides previously received reviewer notice');
reset role;
update public.profiles set account_status = 'active' where id = 'fa000000-0000-0000-0000-000000000010';
update auth.users set email_confirmed_at = null where id = 'fa000000-0000-0000-0000-000000000010';
set local role authenticated;
select is((select count(*) from public.notifications where title = 'New project participation request'), 0::bigint, 'loss of verified email hides previously received reviewer notice');
reset role;

-- Actual review still requires a registered GitHub session and AAL2.
insert into auth.sessions(id, user_id, created_at, updated_at) values ('fc000000-0000-0000-0000-000000000001', 'fa000000-0000-0000-0000-000000000001', now(), now());
insert into public.rbac_github_sessions(session_id, user_id, github_account_id) values ('fc000000-0000-0000-0000-000000000001', 'fa000000-0000-0000-0000-000000000001', 940000001);
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"fa000000-0000-0000-0000-000000000001","session_id":"fc000000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal1"}', true);
select ok(not public.can_review_project_participation('fb000000-0000-0000-0000-000000000001'), 'notification eligibility does not bypass MFA');
select set_config('request.jwt.claims', '{"sub":"fa000000-0000-0000-0000-000000000001","session_id":"fc000000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal2"}', true);
select ok(public.can_review_project_participation('fb000000-0000-0000-0000-000000000001'), 'same bound Tech Lead can review with a verified GitHub session and MFA');
-- Give this caller AAL2 so the rejection tests the missing GitHub session,
-- rather than passing solely because MFA is absent.
select set_config('request.jwt.claims', '{"sub":"fa000000-0000-0000-0000-000000000008","role":"authenticated","aal":"aal2"}', true);
select ok(not public.can_review_project_participation('fb000000-0000-0000-0000-000000000001'), 'prospective eligibility does not grant review without a GitHub session');
select lives_ok($$select public.submit_project_participation_request('fb000000-0000-0000-0000-000000000003', 'contributor', 'I would like to help build and test this project.')$$, 'eligible manager may submit a request as an ordinary user');
reset role;
select is((select count(*) from public.notifications where user_id = 'fa000000-0000-0000-0000-000000000008' and title = 'New project participation request' and href = '/dashboard/projects/fb000000-0000-0000-0000-000000000003/requests'), 0::bigint, 'applicant is not notified as their own reviewer');

select * from finish();
rollback;

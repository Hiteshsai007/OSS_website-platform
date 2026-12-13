begin;
\ir helpers/rbac-fixtures.inc
select no_plan();
-- President, Secretary, opted-out Secretary, suspended President, unverified
-- President, unbound President, disconnected President, applicant, applicant
-- who is President, and Tech Lead (not a recruitment manager).
insert into auth.users (id, email, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
select ('da000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid,
       'membership-reviewer-' || n || '@example.test',
       case when n = 5 then null else now() end, '{}'::jsonb, '{}'::jsonb, now(), now()
from generate_series(1, 10) n;
insert into auth.identities(user_id, provider, provider_id, identity_data, created_at, updated_at)
select ('da000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid, 'github',
       (960000000 + n)::text, '{}'::jsonb, now(), now()
from generate_series(1, 10) n where n not in (6, 8);
insert into public.github_accounts(user_id, github_account_id, username, profile_url)
select ('da000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid,
       960000000 + n, 'membership-reviewer-' || n, 'https://github.com/membership-reviewer-' || n
from generate_series(1, 10) n where n not in (6, 8);
insert into public.leadership_assignments(user_id, role_id)
select ('da000000-0000-0000-0000-' || lpad(t.n::text, 12, '0'))::uuid, r.id
from (values (1, 'president'), (2, 'secretary'), (3, 'secretary'), (4, 'president'),
  (5, 'president'), (6, 'president'), (7, 'president'), (9, 'president'), (10, 'tech_lead')) t(n, role_key)
join public.roles r on r.key = t.role_key;
update public.github_accounts set disconnected_at = now() where user_id = 'da000000-0000-0000-0000-000000000007';
update public.profiles set account_status = 'suspended' where id = 'da000000-0000-0000-0000-000000000004';
insert into public.notification_preferences(user_id, category, in_app_enabled, email_enabled)
values ('da000000-0000-0000-0000-000000000003', 'recruitment', false, false)
on conflict (user_id, category) do update set in_app_enabled = false;

create function pg_temp.submit_application(cycle uuid) returns uuid language sql as $$
  select pg_temp.test_issue_form_grant('recruitment', (select auth.uid()));
  select public.submit_recruitment_application(cycle, 'Test Applicant', 'external', '', '', '', '',
    '+1 555 555 0100', '', '', 'Testing', 'Open source', 'A project', 'Volunteer experience',
    'I want to contribute to the club.', 'I can help with testing and documentation.', null, 'Technology', 'Weekends');
$$;
select ok(not has_function_privilege('authenticated', 'public.notify_membership_application_reviewers()', 'EXECUTE'), 'notification trigger cannot be called directly');
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"da000000-0000-0000-0000-000000000008","role":"authenticated","aal":"aal1"}', true);
select lives_ok($$select pg_temp.submit_application((select cycle_id from public.get_membership_recruitment_intake()))$$, 'applicant submits to the membership intake');
reset role;
select is((select count(*) from public.notifications where user_id = 'da000000-0000-0000-0000-000000000001' and title = 'New membership application' and category = 'recruitment'), 1::bigint, 'eligible president is notified without an active session');
select is((select count(*) from public.notifications where user_id = 'da000000-0000-0000-0000-000000000002' and title = 'New membership application'), 1::bigint, 'eligible secretary is notified');
select is((select count(*) from public.notifications where user_id in ('da000000-0000-0000-0000-000000000003', 'da000000-0000-0000-0000-000000000004', 'da000000-0000-0000-0000-000000000005', 'da000000-0000-0000-0000-000000000006', 'da000000-0000-0000-0000-000000000007', 'da000000-0000-0000-0000-000000000010') and title = 'New membership application'), 0::bigint, 'opted-out, suspended, unverified, unbound, disconnected, and non-manager accounts are excluded');
select is((select count(*) from public.notifications where user_id = 'da000000-0000-0000-0000-000000000008' and title = 'Recruitment application received'), 1::bigint, 'existing applicant confirmation remains');
select is((select href from public.notifications where user_id = 'da000000-0000-0000-0000-000000000001' and title = 'New membership application'), (select '/admin/recruitment?cycle=' || id::text from public.recruitment_cycles where membership_intake), 'notification links to the correct review queue');
select is((select required_permission from public.notifications where user_id = 'da000000-0000-0000-0000-000000000001' and title = 'New membership application'), 'recruitment.manage', 'review notice is permission-scoped');
select is((select priority from public.notifications where user_id = 'da000000-0000-0000-0000-000000000001' and title = 'New membership application'), 'important', 'membership reviewer notice has important priority');
select is((select body from public.notifications where user_id = 'da000000-0000-0000-0000-000000000001' and title = 'New membership application'), 'A membership application has been submitted for review.', 'notification does not disclose applicant details');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"da000000-0000-0000-0000-000000000009","role":"authenticated","aal":"aal1"}', true);
select lives_ok($$select pg_temp.submit_application((select cycle_id from public.get_membership_recruitment_intake()))$$, 'eligible manager submits an application');
reset role;
select is((select count(*) from public.notifications where user_id = 'da000000-0000-0000-0000-000000000009' and title = 'New membership application'), 1::bigint, 'applicant-manager receives the earlier application notice but not a self-review notice');
select is((select count(*) from public.notifications where user_id = 'da000000-0000-0000-0000-000000000001' and title = 'New membership application'), 2::bigint, 'other reviewers receive both submissions');

insert into public.recruitment_cycles(id, name, opens_on, closes_on, status)
values ('db000000-0000-0000-0000-000000000001', 'Legacy cycle', current_date, current_date + 30, 'open');
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"da000000-0000-0000-0000-000000000010","role":"authenticated","aal":"aal1"}', true);
select lives_ok($$select pg_temp.submit_application('db000000-0000-0000-0000-000000000001')$$, 'legacy-cycle application is still accepted');
reset role;
select is((select count(*) from public.notifications where user_id = 'da000000-0000-0000-0000-000000000001' and title = 'New membership application'), 2::bigint, 'legacy cycle does not create a membership-intake notification');
select * from finish();
rollback;

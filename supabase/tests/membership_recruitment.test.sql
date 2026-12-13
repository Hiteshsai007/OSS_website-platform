begin;
\ir helpers/rbac-fixtures.inc
select no_plan();

insert into auth.users (id, email, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
select ('ab000000-0000-0000-0000-' || lpad(n::text,12,'0'))::uuid, 'membership-applicant-' || n || '@example.test', now(), '{}', '{}', now(), now()
from generate_series(1, 7) n;
insert into public.leadership_assignments (user_id, role_id)
select ('ab000000-0000-0000-0000-' || lpad(n::text,12,'0'))::uuid, r.id
from (values (1,'president'),(2,'secretary')) t(n, role_key) join public.roles r on r.key=t.role_key;
select pg_temp.prepare_rbac_fixture();

create function pg_temp.application_for(target uuid) returns uuid language sql security definer set search_path = '' as $$
  select id from public.recruitment_applications where applicant_id=target order by created_at desc, id desc limit 1;
$$;
create function pg_temp.apply_for_membership() returns uuid language sql as $$
  select pg_temp.test_issue_form_grant('recruitment', (select auth.uid()));
  select public.submit_recruitment_application(
    (select cycle_id from public.get_membership_recruitment_intake()),
    'Example Applicant', 'external', '', '', '', '', '+1 555 555 0100', '', '',
    'Testing', 'Open source', 'Test project', 'Volunteer experience',
    'I would like to contribute to the club.', 'I can help with testing and documentation.',
    null, 'Technology', 'Weekends');
$$;

set local role anon;
select throws_ok($$select * from public.get_membership_recruitment_intake()$$, '42501', null, 'anonymous users cannot view applicant eligibility');
select throws_ok($$select * from public.get_my_recruitment_application_history()$$, '42501', null, 'anonymous users cannot view application history');
select throws_ok($$select * from public.get_my_membership_recruitment_progress()$$, '42501', null, 'anonymous users cannot view applicant progress');
reset role;
set local role authenticated;
select pg_temp.test_set_claims('request.jwt.claims','{"sub":"ab000000-0000-0000-0000-000000000003","role":"authenticated","aal":"aal1"}',true);
select ok((select can_apply from public.get_membership_recruitment_intake()), 'continuous intake is available without opening a cycle');
select lives_ok($$select pg_temp.apply_for_membership()$$, 'verified applicant may apply');
select throws_ok($$select pg_temp.apply_for_membership()$$, '22023', 'You have already applied for this recruitment cycle', 'second active application is rejected');
select is((select status from public.get_my_membership_recruitment_progress()), 'submitted', 'applicant sees submitted status');
select ok((select 'submitted' = any(visited_statuses) from public.get_my_membership_recruitment_progress()), 'applicant sees submitted stage history');
select ok(not has_table_privilege('authenticated', 'public.recruitment_application_history', 'SELECT'), 'applicant cannot directly read private reviewer history');
select is((select count(*) from public.recruitment_progress_signals), 1::bigint, 'applicant sees only their own progress signal');
select is((select count(*) from public.memberships where user_id='ab000000-0000-0000-0000-000000000003'), 0::bigint, 'submitting does not create membership');

select pg_temp.test_set_claims('request.jwt.claims','{"sub":"ab000000-0000-0000-0000-000000000002","role":"authenticated","aal":"aal2"}',true);
select lives_ok($$select public.review_recruitment_application(pg_temp.application_for('ab000000-0000-0000-0000-000000000003'), 'initial_screening', null, null, 'Private reviewer note')$$, 'authorized manager starts review and records private note');
select throws_ok($$select public.review_recruitment_application(pg_temp.application_for('ab000000-0000-0000-0000-000000000003'), 'rejected')$$, '42501', 'Final recruitment-decision permission is required', 'manager without decision permission cannot reject');
select throws_ok($$select public.allow_membership_reapplication(pg_temp.application_for('ab000000-0000-0000-0000-000000000003'))$$, '42501', null, 'manager without decision permission cannot grant reapplication');

select pg_temp.test_set_claims('request.jwt.claims','{"sub":"ab000000-0000-0000-0000-000000000003","role":"authenticated","aal":"aal1"}',true);
select is((select status from public.get_my_membership_recruitment_progress()), 'initial_screening', 'applicant sees review status');
select ok((select 'initial_screening' = any(visited_statuses) from public.get_my_membership_recruitment_progress()), 'progress includes actual visited stages');
select ok(position('Private reviewer note' in (select row_to_json(p)::text from public.get_my_membership_recruitment_progress() p)) = 0, 'applicant progress never exposes internal note');
select throws_ok($$select public.allow_membership_reapplication(pg_temp.application_for('ab000000-0000-0000-0000-000000000003'))$$, '42501', null, 'applicant cannot permit own reapplication');

select pg_temp.test_set_claims('request.jwt.claims','{"sub":"ab000000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal2"}',true);
select lives_ok($$select public.review_recruitment_application(pg_temp.application_for('ab000000-0000-0000-0000-000000000003'), 'rejected', null, null, 'Private final note')$$, 'authorized decision maker rejects');
select pg_temp.test_set_claims('request.jwt.claims','{"sub":"ab000000-0000-0000-0000-000000000003","role":"authenticated","aal":"aal1"}',true);
select throws_ok($$select pg_temp.apply_for_membership()$$, '22023', 'An administrator must allow you to apply again', 'rejected applicant cannot reapply without permission');
select ok(not (select can_apply from public.get_membership_recruitment_intake()), 'eligibility explains that reapplication is blocked');
select pg_temp.test_set_claims('request.jwt.claims','{"sub":"ab000000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal2"}',true);
select lives_ok($$select public.allow_membership_reapplication(pg_temp.application_for('ab000000-0000-0000-0000-000000000003'))$$, 'decision maker can grant one reapplication');
select pg_temp.test_set_claims('request.jwt.claims','{"sub":"ab000000-0000-0000-0000-000000000003","role":"authenticated","aal":"aal1"}',true);
select ok((select can_apply from public.get_membership_recruitment_intake()), 'reapplication grant is visible only to applicant');
select lives_ok($$select pg_temp.apply_for_membership()$$, 'granted applicant can submit again in the same continuous intake');
select throws_ok($$select pg_temp.apply_for_membership()$$, '22023', 'You have already applied for this recruitment cycle', 'reapplication grant does not permit multiple active applications');
select is((select count(*) from public.get_my_recruitment_applications()), 2::bigint, 'past rejected application remains in history');
select pg_temp.test_set_claims('request.jwt.claims','{"sub":"ab000000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal2"}',true);
select lives_ok($$select public.review_recruitment_application(pg_temp.application_for('ab000000-0000-0000-0000-000000000003'), 'rejected')$$, 'second application can be rejected');
select pg_temp.test_set_claims('request.jwt.claims','{"sub":"ab000000-0000-0000-0000-000000000003","role":"authenticated","aal":"aal1"}',true);
select throws_ok($$select pg_temp.apply_for_membership()$$, '22023', 'An administrator must allow you to apply again', 'a consumed permission cannot be reused after another rejection');

select pg_temp.test_set_claims('request.jwt.claims','{"sub":"ab000000-0000-0000-0000-000000000004","role":"authenticated","aal":"aal1"}',true);
select lives_ok($$select pg_temp.apply_for_membership()$$, 'second user applies');
select is((select count(*) from public.recruitment_progress_signals), 1::bigint, 'applicant cannot read another user progress signal even when it exists');
reset role;
insert into public.recruitment_cycles(id, name, opens_on, closes_on, status) values
  ('ac000000-0000-0000-0000-000000000001', 'Legacy cycle', current_date, current_date + 30, 'open');
set local role authenticated;
select pg_temp.test_set_claims('request.jwt.claims','{"sub":"ab000000-0000-0000-0000-000000000004","role":"authenticated","aal":"aal1"}',true);
select pg_temp.test_issue_form_grant('recruitment', 'ab000000-0000-0000-0000-000000000004');
select throws_ok($$select public.submit_recruitment_application('ac000000-0000-0000-0000-000000000001',
  'Example Applicant', 'external', '', '', '', '', '+1 555 555 0100', '', '',
  'Testing', 'Open source', 'Test project', 'Volunteer experience',
  'I would like to contribute to the club.', 'I can help with testing and documentation.',
  null, 'Technology', 'Weekends')$$, '22023', 'You have already applied for this recruitment cycle',
  'active application prevents submission through a different legacy cycle');
select pg_temp.test_set_claims('request.jwt.claims','{"sub":"ab000000-0000-0000-0000-000000000002","role":"authenticated","aal":"aal2"}',true);
select lives_ok($$select public.review_recruitment_application(pg_temp.application_for('ab000000-0000-0000-0000-000000000004'), 'initial_screening')$$, 'manager starts second review');
select lives_ok($$select public.review_recruitment_application(pg_temp.application_for('ab000000-0000-0000-0000-000000000004'), 'shortlisted')$$, 'manager shortlists applicant');
select throws_ok($$select public.approve_recruitment_membership(pg_temp.application_for('ab000000-0000-0000-0000-000000000004'), current_date+365)$$, '42501', null, 'reviewer without final decision and membership permission cannot approve');
select pg_temp.test_set_claims('request.jwt.claims','{"sub":"ab000000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal2"}',true);
select throws_ok($$select public.review_recruitment_application(pg_temp.application_for('ab000000-0000-0000-0000-000000000004'), 'selected')$$, '22023', 'Choose a membership expiration date later than today', 'old decision RPC cannot bypass expiry and membership activation');
select throws_ok($$select public.approve_recruitment_membership(pg_temp.application_for('ab000000-0000-0000-0000-000000000004'), current_date)$$, '22023', null, 'approval requires a future expiration date');
select throws_ok($$select public.approve_recruitment_membership(pg_temp.application_for('ab000000-0000-0000-0000-000000000004'), 'infinity'::date)$$, '22023', null, 'approval RPC rejects infinite expiry');
reset role;
update public.recruitment_applications set membership_expiration_date = 'infinity'::date where applicant_id = 'ab000000-0000-0000-0000-000000000004';
set local role authenticated;
select throws_ok($$select public.review_recruitment_application(pg_temp.application_for('ab000000-0000-0000-0000-000000000004'), 'selected')$$, '22023', 'Choose a membership expiration date later than today', 'activation trigger also rejects infinite expiry');
reset role;
update public.recruitment_applications set membership_expiration_date = null where applicant_id = 'ab000000-0000-0000-0000-000000000004';
set local role authenticated;
select lives_ok($$select public.approve_recruitment_membership(pg_temp.application_for('ab000000-0000-0000-0000-000000000004'), current_date+365, 'Private approval note')$$, 'decision maker may approve a shortlisted applicant without interview');
reset role;
select is((select status from public.memberships where user_id='ab000000-0000-0000-0000-000000000004'), 'active', 'approval creates active membership');
select is((select expires_at from public.memberships where user_id='ab000000-0000-0000-0000-000000000004'), ((current_date+366)::timestamp at time zone 'UTC'), 'membership expires after the chosen last active date');
select is((select count(*) from public.membership_history where user_id='ab000000-0000-0000-0000-000000000004' and new_status='active'), 1::bigint, 'approval records membership history');
select ok(exists(select 1 from public.audit_logs where action='membership.recruitment_approved' and actor_id='ab000000-0000-0000-0000-000000000001'), 'approval records audit event');
select ok(exists(select 1 from public.notifications where user_id='ab000000-0000-0000-0000-000000000004' and title='Recruitment decision available'), 'applicant receives a notification for approval');
set local role authenticated;
select pg_temp.test_set_claims('request.jwt.claims','{"sub":"ab000000-0000-0000-0000-000000000004","role":"authenticated","aal":"aal1"}',true);
select is((select status from public.get_my_membership_recruitment_progress()), 'selected', 'approved applicant sees selection');
select ok(not (select 'interview_scheduled' = any(visited_statuses) from public.get_my_membership_recruitment_progress()), 'optional skipped interview is not presented as completed');
select ok(public.is_active_member('ab000000-0000-0000-0000-000000000004'), 'approved applicant receives existing member-only access');
select ok(not public.has_permission('admin.access'), 'official membership does not grant administrative access');
select throws_ok($$select pg_temp.apply_for_membership()$$, '22023', null, 'active member cannot submit another application');

-- A restriction imposed after submission must win over a later approval.
select pg_temp.test_set_claims('request.jwt.claims','{"sub":"ab000000-0000-0000-0000-000000000005","role":"authenticated","aal":"aal1"}',true);
select lives_ok($$select pg_temp.apply_for_membership()$$, 'third user applies');
select pg_temp.test_set_claims('request.jwt.claims','{"sub":"ab000000-0000-0000-0000-000000000002","role":"authenticated","aal":"aal2"}',true);
select lives_ok($$select public.review_recruitment_application(pg_temp.application_for('ab000000-0000-0000-0000-000000000005'), 'initial_screening')$$, 'manager starts third review');
select lives_ok($$select public.review_recruitment_application(pg_temp.application_for('ab000000-0000-0000-0000-000000000005'), 'shortlisted')$$, 'manager shortlists third user');
reset role;
insert into public.memberships(user_id, status) values ('ab000000-0000-0000-0000-000000000005', 'suspended');
set local role authenticated;
select pg_temp.test_set_claims('request.jwt.claims','{"sub":"ab000000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal2"}',true);
select throws_ok($$select public.approve_recruitment_membership(pg_temp.application_for('ab000000-0000-0000-0000-000000000005'), current_date+365)$$, '22023', 'Existing membership cannot be activated through recruitment', 'approval cannot override a suspension');
reset role;
select is((select status from public.memberships where user_id='ab000000-0000-0000-0000-000000000005'), 'suspended', 'suspension is preserved');
select is((select status from public.recruitment_applications where applicant_id='ab000000-0000-0000-0000-000000000005'), 'shortlisted', 'failed activation rolls back selection');
update public.memberships set status='revoked' where user_id='ab000000-0000-0000-0000-000000000005';
set local role authenticated;
select pg_temp.test_set_claims('request.jwt.claims','{"sub":"ab000000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal2"}',true);
select throws_ok($$select public.approve_recruitment_membership(pg_temp.application_for('ab000000-0000-0000-0000-000000000005'), current_date+365)$$, '22023', 'Existing membership cannot be activated through recruitment', 'approval cannot override a revocation');
reset role;
select is((select status from public.memberships where user_id='ab000000-0000-0000-0000-000000000005'), 'revoked', 'revocation is preserved');
-- A privileged decision-maker cannot activate their own membership.
set local role authenticated;
select pg_temp.test_set_claims('request.jwt.claims','{"sub":"ab000000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal2"}',true);
select lives_ok($$select pg_temp.apply_for_membership()$$, 'decision maker may submit an application');
select lives_ok($$select public.review_recruitment_application(pg_temp.application_for('ab000000-0000-0000-0000-000000000001'), 'initial_screening')$$, 'self application can enter screening');
select lives_ok($$select public.review_recruitment_application(pg_temp.application_for('ab000000-0000-0000-0000-000000000001'), 'shortlisted')$$, 'self application can be shortlisted');
select throws_ok($$select public.approve_recruitment_membership(pg_temp.application_for('ab000000-0000-0000-0000-000000000001'), current_date+365)$$, '42501', 'You cannot approve your own application', 'decision maker cannot approve their own application');
reset role;
select ok(exists(select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='recruitment_progress_signals'), 'private progress signals are published for realtime');

-- Legacy data could contain applications in different cycles. Prefer an open
-- application over a newer final decision without exposing other applications.
update public.recruitment_applications
set status = 'submitted', decided_by = null, decided_at = null, created_at = now() - interval '1 day'
where id = (select id from public.recruitment_applications where applicant_id = 'ab000000-0000-0000-0000-000000000003' order by id limit 1);
set local role authenticated;
select pg_temp.test_set_claims('request.jwt.claims','{"sub":"ab000000-0000-0000-0000-000000000003","role":"authenticated","aal":"aal1"}',true);
select is((select status from public.get_my_membership_recruitment_progress()), 'submitted', 'older non-final application takes precedence over newer rejected application');
select ok(not (select can_apply from public.get_membership_recruitment_intake()), 'active application also prevents intake');
reset role;
update public.profiles set account_status = 'suspended' where id = 'ab000000-0000-0000-0000-000000000003';
set local role authenticated;
select ok(not (select can_apply from public.get_membership_recruitment_intake()), 'suspended account receives a restricted intake state');
select ok(position('not currently eligible' in (select reason from public.get_membership_recruitment_intake())) > 0, 'restricted intake explains that applications are disabled');
select is((select count(*) from public.get_my_recruitment_application_history()), 2::bigint, 'restricted user can still see own application history');
select is((select count(distinct application_id) from public.get_my_recruitment_application_history()), 2::bigint, 'repeat applications have distinct stable identifiers');
reset role;

-- Newer legacy cycles must not displace the permanent intake from staff lists.
insert into public.recruitment_cycles (name, opens_on, closes_on, status, created_at)
select 'Historical cycle ' || n, current_date, current_date + 30, 'draft', now() + make_interval(secs => n)
from generate_series(1, 51) n;
set local role authenticated;
select pg_temp.test_set_claims('request.jwt.claims','{"sub":"ab000000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal2"}',true);
select is((select count(*) from public.list_recruitment_cycles()), 51::bigint, 'manager sees 50 recent historical cycles and permanent intake');
select ok(exists(select 1 from public.list_recruitment_cycles() where cycle_id = (select cycle_id from public.get_membership_recruitment_intake())), 'permanent intake remains visible beyond 50 newer cycles');
select ok(exists(select 1 from public.list_recruitment_cycles() where name = 'Historical cycle 2'), 'explicit recent historical cycle remains selectable');
reset role;
select ok(position('for share of p' in lower(pg_get_functiondef('public.activate_membership_on_recruitment_approval()'::regprocedure))) > 0, 'approval locks applicant profile against concurrent status changes');

select * from finish();
rollback;

begin;
\ir helpers/rbac-fixtures.inc

select plan(47);

-- Seed test users:
-- 1: Moderator A (president -> profiles.moderate)
-- 2: Moderator B (vice_president -> profiles.moderate, independent appeal reviewer)
-- 3: Public contributor (active club member, tech_lead, verified GitHub, public project lead, issued + revoked cert)
-- 4: Members-only contributor (active club member)
-- 5: Private contributor (private profile)
-- 6: Verified registered non-member (reporter)
insert into auth.users (
  id, instance_id, aud, role, email, phone, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at
) values
  (
    '67000000-0000-0000-0000-000000000001',
    '00000000-0000-0000-0000-000000000000',
    'authenticated', 'authenticated', 'prof-mod-a@example.test', '+919000000001',
    crypt('temporary-test-password', gen_salt('bf')), now(),
    '{"provider":"email","providers":["email"]}', '{"full_name":"Profile Mod A"}', now(), now()
  ),
  (
    '67000000-0000-0000-0000-000000000002',
    '00000000-0000-0000-0000-000000000000',
    'authenticated', 'authenticated', 'prof-mod-b@example.test', '+919000000002',
    crypt('temporary-test-password', gen_salt('bf')), now(),
    '{"provider":"email","providers":["email"]}', '{"full_name":"Profile Mod B"}', now(), now()
  ),
  (
    '67000000-0000-0000-0000-000000000003',
    '00000000-0000-0000-0000-000000000000',
    'authenticated', 'authenticated', 'public-contrib-secret@example.test', '+919888888888',
    crypt('temporary-test-password', gen_salt('bf')), now(),
    '{"provider":"email","providers":["email"]}', '{"full_name":"Ada Contributor"}', now(), now()
  ),
  (
    '67000000-0000-0000-0000-000000000004',
    '00000000-0000-0000-0000-000000000000',
    'authenticated', 'authenticated', 'members-contrib@example.test', null,
    crypt('temporary-test-password', gen_salt('bf')), now(),
    '{"provider":"email","providers":["email"]}', '{"full_name":"Grace MemberOnly"}', now(), now()
  ),
  (
    '67000000-0000-0000-0000-000000000005',
    '00000000-0000-0000-0000-000000000000',
    'authenticated', 'authenticated', 'private-contrib@example.test', null,
    crypt('temporary-test-password', gen_salt('bf')), now(),
    '{"provider":"email","providers":["email"]}', '{"full_name":"Linus Private"}', now(), now()
  ),
  (
    '67000000-0000-0000-0000-000000000006',
    '00000000-0000-0000-0000-000000000000',
    'authenticated', 'authenticated', 'verified-nonmember@example.test', null,
    crypt('temporary-test-password', gen_salt('bf')), now(),
    '{"provider":"email","providers":["email"]}', '{"full_name":"Sam NonMember"}', now(), now()
  );

update public.profiles
set display_name = 'Ada Contributor',
    username = 'ada_contrib',
    bio = 'Maintainer of OSS club tooling and rustacean.',
    linkedin_url = 'https://www.linkedin.com/in/ada-contrib',
    portfolio_url = 'https://ada.example.org',
    skills = array['Rust', 'PostgreSQL'],
    profile_visibility = 'public',
    account_status = 'active'
where id = '67000000-0000-0000-0000-000000000003';

update public.profiles
set display_name = 'Grace MemberOnly',
    username = 'grace_members',
    bio = 'Active member visible only to club members.',
    profile_visibility = 'members',
    account_status = 'active'
where id = '67000000-0000-0000-0000-000000000004';

update public.profiles
set display_name = 'Linus Private',
    username = 'linus_private',
    bio = 'Strictly private profile bio.',
    profile_visibility = 'private',
    account_status = 'active'
where id = '67000000-0000-0000-0000-000000000005';

update public.profiles
set display_name = 'Sam NonMember',
    username = 'sam_nonmember',
    profile_visibility = 'public',
    account_status = 'active'
where id = '67000000-0000-0000-0000-000000000006';

-- Leadership roles (Mod A = president, Mod B = vice_president, Ada = active tech_lead + revoked secretary)
insert into public.leadership_assignments (user_id, role_id)
select '67000000-0000-0000-0000-000000000001', id from public.roles where key = 'president';

insert into public.leadership_assignments (user_id, role_id)
select '67000000-0000-0000-0000-000000000002', id from public.roles where key = 'vice_president';

insert into public.leadership_assignments (user_id, role_id)
select '67000000-0000-0000-0000-000000000003', id from public.roles where key = 'tech_lead';

insert into public.leadership_assignments (user_id, role_id, assigned_at, revoked_at)
select '67000000-0000-0000-0000-000000000003', id, now() - interval '10 days', now() - interval '1 day'
from public.roles where key = 'secretary';

-- Active memberships for Ada (3) and Grace (4)
insert into public.memberships (user_id, status, started_at, expires_at) values
  ('67000000-0000-0000-0000-000000000003', 'active', now() - interval '30 days', now() + interval '180 days'),
  ('67000000-0000-0000-0000-000000000004', 'active', now() - interval '30 days', now() + interval '180 days');

-- Verified GitHub account for Ada (plus a disconnected one that must be ignored)
insert into public.github_accounts (user_id, github_account_id, username, profile_url, verified_at, disconnected_at) values
  ('67000000-0000-0000-0000-000000000003', 67000001, 'ada-gh', 'https://github.com/ada-gh', now() - interval '2 days', null),
  ('67000000-0000-0000-0000-000000000003', 67000002, 'old-ada-gh', 'https://github.com/old-ada-gh', now() - interval '30 days', now() - interval '5 days');

-- Public project + members-only project for Ada
insert into public.projects (id, slug, title, summary, category, source, status, visibility) values
  ('67100000-0000-0000-0000-000000000001', 'oss-profile-public-proj', 'Public Profile Proj', 'Visible public project', 'tools', 'approved_external', 'active', 'public'),
  ('67100000-0000-0000-0000-000000000002', 'oss-profile-secret-proj', 'Secret Members Proj', 'Members only project', 'tools', 'approved_external', 'active', 'members');

insert into public.project_members (project_id, user_id, role, status) values
  ('67100000-0000-0000-0000-000000000001', '67000000-0000-0000-0000-000000000003', 'lead', 'active'),
  ('67100000-0000-0000-0000-000000000002', '67000000-0000-0000-0000-000000000003', 'lead', 'active');

-- Event + registration + attendance + issued certificate + revoked certificate for Ada
insert into public.events (id, slug, title, summary, starts_at, ends_at, location, format, eligibility, status) values
  ('67200000-0000-0000-0000-000000000001', 'oss-profile-workshop', 'Rust Systems Workshop', 'Hands-on Rust workshop', now() - interval '10 days', now() - interval '10 days' + interval '2 hours', 'Auditorium', 'in_person', 'public', 'published');

insert into public.event_registrations (id, event_id, user_id, status) values
  ('67300000-0000-0000-0000-000000000001', '67200000-0000-0000-0000-000000000001', '67000000-0000-0000-0000-000000000003', 'attended');

insert into public.certificates (
  id, certificate_number, event_id, registration_id, user_id,
  participant_name, event_title, event_starts_at, template_snapshot, status, issued_by
) values (
  '67400000-0000-0000-0000-000000000001', 'OSS-2026-PROF-001',
  '67200000-0000-0000-0000-000000000001', '67300000-0000-0000-0000-000000000001',
  '67000000-0000-0000-0000-000000000003', 'Ada Contributor', 'Rust Systems Workshop',
  now() - interval '10 days',
  '{"title":"Certificate of Excellence","issuer_name":"OSS Club"}'::jsonb,
  'issued', '67000000-0000-0000-0000-000000000001'
);

insert into public.certificates (
  id, certificate_number, event_id, registration_id, user_id,
  participant_name, event_title, event_starts_at, template_snapshot,
  status, issued_by, revoked_by, revoked_at, revocation_reason
) values (
  '67400000-0000-0000-0000-000000000002', 'OSS-2026-PROF-REV',
  '67200000-0000-0000-0000-000000000001', '67300000-0000-0000-0000-000000000001',
  '67000000-0000-0000-0000-000000000003', 'Ada Contributor', 'Rust Systems Workshop',
  now() - interval '10 days',
  '{"title":"Revoked Cert","issuer_name":"OSS Club"}'::jsonb,
  'revoked', '67000000-0000-0000-0000-000000000001',
  '67000000-0000-0000-0000-000000000001', now() - interval '1 day', 'Duplicate issuance'
);

-- =====================================================================
-- 1-11. Public / members / private visibility & strict field allowlist
-- =====================================================================
set local role anon;

select is(
  (select username from public.get_contributor_public_profile('ADA_CONTRIB')),
  'ada_contrib',
  '1. Anonymous visitor can resolve public contributor profile by case-insensitive @handle'
);

select is(
  (select github_username from public.get_contributor_public_profile('67000000-0000-0000-0000-000000000003')),
  'ada-gh',
  '2. Public contributor profile surfaces active verified GitHub identity and ignores disconnected accounts'
);

select is(
  (select jsonb_array_length(designations) from public.get_contributor_public_profile('ada_contrib')),
  1,
  '3. Public contributor profile includes active club designation and excludes revoked leadership roles'
);

select is(
  (select jsonb_array_length(projects) from public.get_contributor_public_profile('ada_contrib')),
  1,
  '4. Public contributor profile includes active public projects and excludes members-only projects'
);

select is(
  (select jsonb_array_length(certificates) from public.get_contributor_public_profile('ada_contrib')),
  1,
  '5. Public contributor profile includes issued certificates and excludes revoked certificates'
);

select ok(
  position('public-contrib-secret@example.test' in (select row_to_json(p)::text from public.get_contributor_public_profile('ada_contrib') p)) = 0
  and position('+919888888888' in (select row_to_json(p)::text from public.get_contributor_public_profile('ada_contrib') p)) = 0
  and position('67300000-0000-0000-0000-000000000001' in (select row_to_json(p)::text from public.get_contributor_public_profile('ada_contrib') p)) = 0,
  '6. Public contributor allowlist never exposes email, phone, or event registration/attendance IDs'
);

select is(
  (select count(*)::integer from public.get_contributor_public_profile('grace_members')),
  0,
  '7. Anonymous visitor cannot view members-only contributor profile'
);

select is(
  (select count(*)::integer from public.get_contributor_public_profile('linus_private')),
  0,
  '8. Anonymous visitor cannot view private contributor profile'
);

select is(
  (select count(*)::integer from public.profiles where id = '67000000-0000-0000-0000-000000000003'),
  1,
  '9. Anonymous direct SELECT on public.profiles succeeds without permission errors for public active profiles'
);

reset role;
select pg_temp.prepare_rbac_fixture();
set local role authenticated;
select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"67000000-0000-0000-0000-000000000006","role":"authenticated","aal":"aal1"}',
  true
);

select is(
  (select count(*)::integer from public.get_contributor_public_profile('grace_members')),
  0,
  '10. Registered non-member cannot view members-only contributor profile'
);

select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"67000000-0000-0000-0000-000000000003","role":"authenticated","aal":"aal1"}',
  true
);

select is(
  (select username from public.get_contributor_public_profile('grace_members')),
  'grace_members',
  '11. Active club member can view members-only contributor profile'
);

select is(
  (select count(*)::integer from public.get_contributor_public_profile('linus_private')),
  0,
  '12. Active club member cannot view private contributor profile'
);

-- =====================================================================
-- 13-20. Reporting impersonation/misleading info + privacy boundaries
-- =====================================================================
select throws_ok(
  $$select public.submit_profile_report('67000000-0000-0000-0000-000000000003', 'impersonation', 'Trying to report my own account here.')$$,
  '22023',
  null,
  '13. Users cannot report their own profile'
);

select throws_ok(
  $$select public.submit_profile_report('67000000-0000-0000-0000-000000000005', 'impersonation', 'Trying to probe a private profile via report.')$$,
  '42501',
  null,
  '14. Reporting a private/invisible profile is blocked to prevent existence probing'
);

select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"67000000-0000-0000-0000-000000000006","role":"authenticated","aal":"aal1"}',
  true
);

select throws_ok(
  $$select public.submit_profile_report('67000000-0000-0000-0000-000000000003', 'misleading_information', 'Invalid evidence protocol test.', array['http://insecure.example.com']) $$,
  '22023',
  null,
  '15. Non-HTTPS evidence URLs are rejected'
);

select set_config(
  'test.profile_report_id',
  public.submit_profile_report(
    '67000000-0000-0000-0000-000000000003',
    'misleading_information',
    'Portfolio link claims affiliation not backed by club records.',
    array['https://example.org/evidence-1']
  )::text,
  true
);

select ok(
  current_setting('test.profile_report_id') is not null,
  '16. Verified user can report a visible contributor profile with https:// evidence links'
);

select throws_ok(
  $$select public.submit_profile_report('67000000-0000-0000-0000-000000000003', 'impersonation', 'Duplicate open report should be blocked.')$$,
  '23505',
  null,
  '17. Duplicate open profile reports from the same reporter against the same profile are rejected'
);

select throws_ok(
  $$select evidence_snapshot from public.profile_reports$$,
  '42501',
  null,
  '18. Reporter cannot select private evidence_snapshot or moderator columns from profile_reports'
);

select throws_ok(
  $$select * from public.list_profile_reports_for_moderation()$$,
  '42501',
  null,
  '19. Non-moderator cannot access private profile moderation report queue'
);

select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"67000000-0000-0000-0000-000000000003","role":"authenticated","aal":"aal1"}',
  true
);

select is(
  (select count(*)::integer from public.profile_reports),
  0,
  '20. Reported contributor cannot see reports filed against them'
);

-- =====================================================================
-- 21-33. MFA-gated moderation, suspended moderator block & visibility limits
-- =====================================================================
select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"67000000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal1"}',
  true
);

select throws_ok(
  $$select * from public.list_profile_reports_for_moderation()$$,
  '42501',
  null,
  '21. Moderator without AAL2 MFA cannot read private profile reports'
);

select throws_ok(
  $$select public.apply_profile_moderation_action('67000000-0000-0000-0000-000000000003', 'hide_profile', 'Needs MFA check', 'Hidden notice', null, '{}'::text[], 24)$$,
  '42501',
  null,
  '22. Moderator without AAL2 MFA cannot apply profile moderation actions'
);

reset role;
select pg_temp.test_set_claims('request.jwt.claims', '{"role":"service_role"}', true);
update public.profiles set account_status = 'suspended' where id = '67000000-0000-0000-0000-000000000001';

set local role authenticated;
select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"67000000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal2"}',
  true
);

select throws_ok(
  $$select * from public.list_profile_reports_for_moderation()$$,
  '42501',
  null,
  '23. Suspended moderator with AAL2 MFA cannot read private profile reports'
);

reset role;
update public.profiles set account_status = 'active' where id = '67000000-0000-0000-0000-000000000001';

set local role authenticated;
select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"67000000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal2"}',
  true
);

select is(
  (select evidence_snapshot->>'bio' from public.list_profile_reports_for_moderation() where id = current_setting('test.profile_report_id')::uuid),
  'Maintainer of OSS club tooling and rustacean.',
  '24. Active MFA moderator can inspect private profile report and captured evidence snapshot'
);

-- Apply temporary limit_to_members (48h) linked to report
select set_config(
  'test.limit_action_id',
  public.apply_profile_moderation_action(
    '67000000-0000-0000-0000-000000000003',
    'limit_to_members',
    'Restricting public visibility while verifying external claim.',
    'Your profile is temporarily limited to active club members for 48 hours.',
    current_setting('test.profile_report_id')::uuid,
    '{}'::text[],
    48
  )::text,
  true
);

reset role;
set local role anon;

select is(
  (select count(*)::integer from public.get_contributor_public_profile('ada_contrib')),
  0,
  '25. limit_to_members hides public profile from anonymous visitors'
);

select is(
  (select count(*)::integer from public.profiles where id = '67000000-0000-0000-0000-000000000003'),
  0,
  '26. limit_to_members hides profile from direct anonymous SELECT on public.profiles'
);

select is(
  (select count(*)::integer from public.list_public_team_members() where display_name = 'Ada Contributor'),
  0,
  '27. limit_to_members removes profile from public team directory'
);

select is(
  (select count(*)::integer from public.list_public_project_maintainers('67100000-0000-0000-0000-000000000001') where display_name = 'Ada Contributor'),
  0,
  '28. limit_to_members removes profile from public project maintainer directory'
);

select is(
  (select count(*)::integer from public.search_platform('rustacean', array['contributor'])),
  0,
  '29. limit_to_members excludes profile from anonymous global search'
);

reset role;
set local role authenticated;
select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"67000000-0000-0000-0000-000000000004","role":"authenticated","aal":"aal1"}',
  true
);

select is(
  (select profile_visibility from public.get_contributor_public_profile('ada_contrib')),
  'members',
  '30. Active club member can still view profile limited to members with effective visibility = members'
);

-- Moderator A applies redact_fields on bio + links
select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"67000000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal2"}',
  true
);

select set_config(
  'test.redact_action_id',
  public.apply_profile_moderation_action(
    '67000000-0000-0000-0000-000000000003',
    'redact_fields',
    'Redacting unverified bio claim and portfolio link.',
    'Your bio and external links have been temporarily redacted pending review.',
    null,
    array['bio', 'links']::text[],
    72
  )::text,
  true
);

-- Ada cannot bypass active field redaction on bio, but CAN update non-redacted display_name
select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"67000000-0000-0000-0000-000000000003","role":"authenticated","aal":"aal1"}',
  true
);

select throws_ok(
  $$update public.profiles set bio = 'Trying to bypass redaction' where id = '67000000-0000-0000-0000-000000000003'$$,
  '42501',
  null,
  '31. Profile owner cannot bypass an active moderator field redaction'
);

select lives_ok(
  $$update public.profiles set display_name = 'Ada C.', bio = '' where id = '67000000-0000-0000-0000-000000000003'$$,
  '32. Profile owner can update non-redacted fields while leaving redacted bio blank'
);

select throws_ok(
  $$select reason from public.profile_moderation_actions$$,
  '42501',
  null,
  '33. Subject user cannot select private internal moderator reason column from profile_moderation_actions'
);

-- =====================================================================
-- 34-42. Appeals, separation of duties, selective reversal & audit logs
-- =====================================================================
select set_config(
  'test.redact_appeal_id',
  public.submit_profile_moderation_appeal(
    current_setting('test.redact_action_id')::uuid,
    'The portfolio link belongs to my verified open-source project.'
  )::text,
  true
);

select set_config(
  'test.limit_appeal_id',
  public.submit_profile_moderation_appeal(
    current_setting('test.limit_action_id')::uuid,
    'Requesting independent review of the members-only visibility limit.'
  )::text,
  true
);

select ok(
  current_setting('test.redact_appeal_id') is not null,
  '34. Affected contributor can submit an appeal for a profile moderation action'
);

-- Original moderator (Mod A) cannot review their own decision
select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"67000000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal2"}',
  true
);

select throws_ok(
  $$select public.review_profile_moderation_appeal(current_setting('test.redact_appeal_id')::uuid, 'upheld', 'Self-review must fail.')$$,
  '42501',
  null,
  '35. Original moderator is blocked from reviewing an appeal of their own profile decision'
);

-- Moderator A also applies a separate hide_profile action (must NOT be undone when earlier limit_to_members appeal is overturned)
select set_config(
  'test.hide_action_id',
  public.apply_profile_moderation_action(
    '67000000-0000-0000-0000-000000000003',
    'hide_profile',
    'Separate temporary hide action.',
    'Profile temporarily hidden for 24 hours.',
    null,
    '{}'::text[],
    24
  )::text,
  true
);

-- Independent moderator (Mod B) inspects appeal queue with original decision context and overturns BOTH appeals
select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"67000000-0000-0000-0000-000000000002","role":"authenticated","aal":"aal2"}',
  true
);

select is(
  (select action_type from public.list_profile_appeals_for_moderation() where id = current_setting('test.redact_appeal_id')::uuid),
  'redact_fields',
  '36. Independent appeal queue exposes original moderation action context to reviewing moderator'
);

select lives_ok(
  $$select public.review_profile_moderation_appeal(current_setting('test.redact_appeal_id')::uuid, 'overturned', 'Verified ownership; restoring bio and links.')$$,
  '37. Independent moderator with MFA can overturn redaction appeal'
);

select lives_ok(
  $$select public.review_profile_moderation_appeal(current_setting('test.limit_appeal_id')::uuid, 'overturned', 'Lifting earlier members-only limit.')$$,
  '38. Independent moderator with MFA can overturn members-only limit appeal'
);

reset role;
select is(
  (select bio from public.profiles where id = '67000000-0000-0000-0000-000000000003'),
  'Maintainer of OSS club tooling and rustacean.',
  '39. Overturning redaction appeal restores backed-up bio when no other active redaction covers bio'
);

-- Separate hide_profile action MUST still be active (was not undone by overturning limit_to_members appeal)
set local role authenticated;
select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"67000000-0000-0000-0000-000000000004","role":"authenticated","aal":"aal1"}',
  true
);

select is(
  (select count(*)::integer from public.get_contributor_public_profile('ada_contrib')),
  0,
  '40. Overturning an earlier limit_to_members appeal does not lift a separate active hide_profile restriction'
);

-- Expiring hide_profile automatically restores public visibility
reset role;
update public.profile_visibility_restrictions
set expires_at = now() - interval '1 minute'
where moderation_action_id = current_setting('test.hide_action_id')::uuid;

set local role anon;
select is(
  (select username from public.get_contributor_public_profile('ada_contrib')),
  'ada_contrib',
  '41. Expired temporary hide_profile limit automatically restores public contributor profile visibility'
);

reset role;
select ok(
  (select count(*) from public.audit_logs where action in (
    'profile_report.submitted',
    'profile_moderation.action_applied',
    'profile_appeal.submitted',
    'profile_appeal.reviewed'
  )) >= 4,
  '42. Audit logs record report intake, moderation actions, appeal submission, and independent appeal review'
);

-- =====================================================================
-- 43-46. Helper privacy, overlapping redactions & expired-appeal safety
-- =====================================================================
set local role anon;
select throws_ok(
  $$select public.has_active_profile_visibility_limit('67000000-0000-0000-0000-000000000003', array['hide_profile']::text[])$$,
  '42501',
  null,
  '43. Anonymous callers cannot probe moderation status via has_active_profile_visibility_limit'
);

reset role;
set local role authenticated;
select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"67000000-0000-0000-0000-000000000006","role":"authenticated","aal":"aal1"}',
  true
);
select throws_ok(
  $$select public.is_profile_field_redacted('67000000-0000-0000-0000-000000000003', 'bio')$$,
  '42501',
  null,
  '44. Non-moderator authenticated callers cannot probe another user via is_profile_field_redacted'
);

-- Overlapping redactions A & B on bio: overturning A then B must restore original bio
select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"67000000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal2"}',
  true
);
select set_config(
  'test.overlap_a_id',
  public.apply_profile_moderation_action(
    '67000000-0000-0000-0000-000000000003',
    'redact_fields',
    'First overlapping bio redaction.',
    'Bio temporarily redacted (case A).',
    null,
    array['bio']::text[],
    48
  )::text,
  true
);
select set_config(
  'test.overlap_b_id',
  public.apply_profile_moderation_action(
    '67000000-0000-0000-0000-000000000003',
    'redact_fields',
    'Second overlapping bio redaction.',
    'Bio temporarily redacted (case B).',
    null,
    array['bio']::text[],
    48
  )::text,
  true
);

select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"67000000-0000-0000-0000-000000000003","role":"authenticated","aal":"aal1"}',
  true
);
select set_config(
  'test.overlap_a_appeal_id',
  public.submit_profile_moderation_appeal(
    current_setting('test.overlap_a_id')::uuid,
    'Appealing overlapping redaction A.'
  )::text,
  true
);
select set_config(
  'test.overlap_b_appeal_id',
  public.submit_profile_moderation_appeal(
    current_setting('test.overlap_b_id')::uuid,
    'Appealing overlapping redaction B.'
  )::text,
  true
);

select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"67000000-0000-0000-0000-000000000002","role":"authenticated","aal":"aal2"}',
  true
);
select public.review_profile_moderation_appeal(
  current_setting('test.overlap_a_appeal_id')::uuid,
  'overturned',
  'Overturning A first.'
);
select public.review_profile_moderation_appeal(
  current_setting('test.overlap_b_appeal_id')::uuid,
  'overturned',
  'Overturning B second.'
);

reset role;
select is(
  (select bio from public.profiles where id = '67000000-0000-0000-0000-000000000003'),
  'Maintainer of OSS club tooling and rustacean.',
  '45. Overturning overlapping redactions A then B preserves and restores the original bio'
);

-- Expired redaction appeal overturn must NOT overwrite a newer bio edit made after expiry
set local role authenticated;
select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"67000000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal2"}',
  true
);
select set_config(
  'test.exp_redact_id',
  public.apply_profile_moderation_action(
    '67000000-0000-0000-0000-000000000003',
    'redact_fields',
    'Short redaction that expires before appeal review.',
    'Bio temporarily redacted for 1 hour.',
    null,
    array['bio']::text[],
    1
  )::text,
  true
);

select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"67000000-0000-0000-0000-000000000003","role":"authenticated","aal":"aal1"}',
  true
);
select set_config(
  'test.exp_redact_appeal_id',
  public.submit_profile_moderation_appeal(
    current_setting('test.exp_redact_id')::uuid,
    'Appealing short redaction.'
  )::text,
  true
);

reset role;
update public.profile_visibility_restrictions
set expires_at = now() - interval '1 minute'
where moderation_action_id = current_setting('test.exp_redact_id')::uuid;

set local role authenticated;
select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"67000000-0000-0000-0000-000000000003","role":"authenticated","aal":"aal1"}',
  true
);
update public.profiles
set bio = 'Brand new updated bio written after redaction expired.'
where id = '67000000-0000-0000-0000-000000000003';

select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"67000000-0000-0000-0000-000000000002","role":"authenticated","aal":"aal2"}',
  true
);
select public.review_profile_moderation_appeal(
  current_setting('test.exp_redact_appeal_id')::uuid,
  'overturned',
  'Overturning after expiry.'
);

reset role;
select is(
  (select bio from public.profiles where id = '67000000-0000-0000-0000-000000000003'),
  'Brand new updated bio written after redaction expired.',
  '46. Overturning an appeal after redaction expiry never overwrites newer contributor edits'
);

-- Overturning a pending redaction appeal after account deletion must NOT restore erased profile fields
set local role authenticated;
select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"67000000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal2"}',
  true
);
select set_config(
  'test.del_redact_id',
  public.apply_profile_moderation_action(
    '67000000-0000-0000-0000-000000000003',
    'redact_fields',
    'Redacting bio prior to account deletion.',
    'Bio temporarily redacted.',
    null,
    array['bio']::text[],
    48
  )::text,
  true
);

select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"67000000-0000-0000-0000-000000000003","role":"authenticated","aal":"aal1"}',
  true
);
select set_config(
  'test.del_redact_appeal_id',
  public.submit_profile_moderation_appeal(
    current_setting('test.del_redact_id')::uuid,
    'Appealing redaction before requesting account deletion.'
  )::text,
  true
);

-- Simulate completed account deletion erasing profile fields and marking account_status = deleted
reset role;
update public.profiles
set account_status = 'deleted',
    bio = null,
    linkedin_url = null,
    portfolio_url = null,
    skills = '{}'::text[]
where id = '67000000-0000-0000-0000-000000000003';

set local role authenticated;
select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"67000000-0000-0000-0000-000000000002","role":"authenticated","aal":"aal2"}',
  true
);
select public.review_profile_moderation_appeal(
  current_setting('test.del_redact_appeal_id')::uuid,
  'overturned',
  'Overturning appeal after deletion.'
);

reset role;
select ok(
  (select bio is null from public.profiles where id = '67000000-0000-0000-0000-000000000003')
  and (select previous_field_values = '{}'::jsonb from public.profile_visibility_restrictions where moderation_action_id = current_setting('test.del_redact_id')::uuid),
  '47. Overturning a pending appeal after account deletion never restores erased fields and scrubs backup PII'
);

select * from finish();

rollback;

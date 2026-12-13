begin;
\ir helpers/rbac-fixtures.inc

select plan(24);

insert into auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at
) values
  (
    '52000000-0000-0000-0000-000000000001',
    '00000000-0000-0000-0000-000000000000',
    'authenticated', 'authenticated', 'np-president@example.test',
    crypt('temporary-test-password', gen_salt('bf')), now(),
    '{"provider":"email","providers":["email"]}', '{"full_name":"NP President"}', now(), now()
  ),
  (
    '52000000-0000-0000-0000-000000000002',
    '00000000-0000-0000-0000-000000000000',
    'authenticated', 'authenticated', 'np-member@example.test',
    crypt('temporary-test-password', gen_salt('bf')), now(),
    '{"provider":"email","providers":["email"]}', '{"full_name":"NP Member"}', now(), now()
  ),
  (
    '52000000-0000-0000-0000-000000000003',
    '00000000-0000-0000-0000-000000000000',
    'authenticated', 'authenticated', 'np-alumni@example.test',
    crypt('temporary-test-password', gen_salt('bf')), now(),
    '{"provider":"email","providers":["email"]}', '{"full_name":"NP Alumni"}', now(), now()
  ),
  (
    '52000000-0000-0000-0000-000000000004',
    '00000000-0000-0000-0000-000000000000',
    'authenticated', 'authenticated', 'np-quiet@example.test',
    crypt('temporary-test-password', gen_salt('bf')), now(),
    '{"provider":"email","providers":["email"]}', '{"full_name":"NP Quiet"}', now(), now()
  ),
  (
    '52000000-0000-0000-0000-000000000005',
    '00000000-0000-0000-0000-000000000000',
    'authenticated', 'authenticated', 'np-outsider@example.test',
    crypt('temporary-test-password', gen_salt('bf')), now(),
    '{"provider":"email","providers":["email"]}', '{"full_name":"NP Outsider"}', now(), now()
  ),
  (
    '52000000-0000-0000-0000-000000000006',
    '00000000-0000-0000-0000-000000000000',
    'authenticated', 'authenticated', 'np-unconfirmed@example.test',
    crypt('temporary-test-password', gen_salt('bf')), null,
    '{"provider":"email","providers":["email"]}', '{"full_name":"NP Unconfirmed"}', now(), now()
  );

insert into public.leadership_assignments (user_id, role_id)
select '52000000-0000-0000-0000-000000000001', id from public.roles where key = 'president';

insert into public.memberships (user_id, status, started_at, expires_at)
values
  ('52000000-0000-0000-0000-000000000002', 'active', now(), null),
  ('52000000-0000-0000-0000-000000000003', 'alumni', now() - interval '1 year', now() - interval '1 day'),
  ('52000000-0000-0000-0000-000000000004', 'active', now(), null);

update public.notification_preferences
set in_app_enabled = false
where user_id = '52000000-0000-0000-0000-000000000004'
  and category in ('announcements', 'certificates', 'sponsors');

-- =====================================================================
-- Announcements producer
-- =====================================================================

insert into public.announcements (id, title, summary, body, audience, status, created_by)
values (
  '53000000-0000-0000-0000-000000000001',
  'Members standup', 'Weekly members standup summary.',
  'Join the weekly members standup to review club progress.', 'members', 'draft',
  '52000000-0000-0000-0000-000000000001'
);

select is(
  (select count(*)::int from public.notifications),
  0,
  'draft announcements send nothing before publication'
);

update public.announcements
set status = 'published', published_at = now()
where id = '53000000-0000-0000-0000-000000000001';

select is(
  (select count(*)::int from public.notifications
   where user_id = '52000000-0000-0000-0000-000000000002'
     and category = 'announcements'
     and body like '%Members standup%'),
  1,
  'publishing notifies the active member'
);

select is(
  (select count(*)::int from public.notifications
   where user_id in (
     '52000000-0000-0000-0000-000000000001',
     '52000000-0000-0000-0000-000000000003',
     '52000000-0000-0000-0000-000000000005'
   )
     and body like '%Members standup%'),
  0,
  'members-only announcements skip non-members'
);

select is(
  (select count(*)::int from public.notifications
   where user_id = '52000000-0000-0000-0000-000000000004'
     and body like '%Members standup%'),
  0,
  'an in-app opt-out suppresses announcement notices'
);

update public.announcements
set status = 'published', updated_at = now()
where id = '53000000-0000-0000-0000-000000000001';

select is(
  (select count(*)::int from public.notifications
   where user_id = '52000000-0000-0000-0000-000000000002'
     and body like '%Members standup%'),
  1,
  're-publishing an already published announcement does not duplicate notices'
);

insert into public.announcements (id, title, summary, body, audience, status, published_at, created_by)
values (
  '53000000-0000-0000-0000-000000000002',
  'Alumni reunion', 'Alumni reunion planning summary.',
  'Alumni are invited to the annual reunion planning call.', 'alumni', 'published', now(),
  '52000000-0000-0000-0000-000000000001'
);

select is(
  (select count(*)::int from public.notifications
   where user_id = '52000000-0000-0000-0000-000000000003'
     and body like '%Alumni reunion%'),
  1,
  'alumni announcements reach alumni accounts'
);

select is(
  (select count(*)::int from public.notifications
   where user_id = '52000000-0000-0000-0000-000000000002'
     and body like '%Alumni reunion%'),
  0,
  'alumni announcements do not reach active members'
);

insert into public.announcements (id, title, summary, body, audience, status, scheduled_at, created_by)
values (
  '53000000-0000-0000-0000-000000000003',
  'Public showcase', 'Public showcase announcement summary.',
  'The public showcase opens next month for everyone.', 'public', 'scheduled',
  now() + interval '2 hours',
  '52000000-0000-0000-0000-000000000001'
);

select is(
  (select count(*)::int from public.notifications
   where body like '%Public showcase%'),
  0,
  'scheduled announcements send nothing before their scheduled time'
);

select is(
  (select public.notify_due_announcements()),
  0,
  'the sweep skips announcements that are not yet due'
);

update public.announcements
set scheduled_at = now() - interval '1 minute'
where id = '53000000-0000-0000-0000-000000000003';

select is(
  (select public.notify_due_announcements()),
  1,
  'the sweep delivers due scheduled announcements'
);

select is(
  (select count(*)::int from public.notifications
   where user_id in (
     '52000000-0000-0000-0000-000000000001',
     '52000000-0000-0000-0000-000000000005'
   )
     and body like '%Public showcase%'),
  2,
  'public announcements reach confirmed accounts without a membership'
);

select is(
  (select count(*)::int from public.notifications
   where user_id = '52000000-0000-0000-0000-000000000006'
     and body like '%Public showcase%'),
  0,
  'unconfirmed accounts never receive announcement notices'
);

select is(
  (select public.notify_due_announcements()),
  0,
  'the sweep is idempotent once announcements are notified'
);

insert into public.announcements (id, title, summary, body, audience, status, published_at, expires_at, created_by)
values (
  '53000000-0000-0000-0000-000000000004',
  'Expired flash', 'Expired flash announcement summary.',
  'This announcement expired before anyone was notified.', 'public', 'published',
  now() - interval '3 hours', now() - interval '1 hour',
  '52000000-0000-0000-0000-000000000001'
);

select ok(
  (select count(*) = 0 from public.notifications where body like '%Expired flash%')
    and (select audience_notified_at is null
         from public.announcements
         where id = '53000000-0000-0000-0000-000000000004'),
  'expired announcements are never announced'
);

-- =====================================================================
-- Certificates producer
-- =====================================================================

insert into public.events (id, slug, title, summary, starts_at, ends_at, status)
values (
  '22510000-0000-0000-0000-000000000001',
  'np-certificate-event', 'NP Certificate Event', 'An event with notification coverage.',
  now() - interval '3 hours', now() - interval '1 hour', 'completed'
);

insert into public.event_registrations (id, event_id, user_id, status, reviewed_by, reviewed_at)
values
  (
    '32510000-0000-0000-0000-000000000001',
    '22510000-0000-0000-0000-000000000001',
    '52000000-0000-0000-0000-000000000002',
    'attended', '52000000-0000-0000-0000-000000000001', now() - interval '2 hours'
  ),
  (
    '32510000-0000-0000-0000-000000000002',
    '22510000-0000-0000-0000-000000000001',
    '52000000-0000-0000-0000-000000000004',
    'attended', '52000000-0000-0000-0000-000000000001', now() - interval '2 hours'
  );

insert into public.certificates (
  id, certificate_number, event_id, registration_id, user_id,
  participant_name, event_title, event_starts_at, template_snapshot, issued_by
) values (
  '42510000-0000-0000-0000-000000000101',
  'OSS-NP-00000000000000000000000000000101',
  '22510000-0000-0000-0000-000000000001',
  '32510000-0000-0000-0000-000000000001',
  '52000000-0000-0000-0000-000000000002',
  'NP Member', 'NP Certificate Event', now() - interval '3 hours',
  '{"title":"Certificate of Participation"}'::jsonb,
  '52000000-0000-0000-0000-000000000001'
);

select ok(
  (select count(*) = 1 from public.notifications
   where user_id = '52000000-0000-0000-0000-000000000002'
     and category = 'certificates'
     and title = 'Certificate issued'
     and href = '/certificates/42510000-0000-0000-0000-000000000101'),
  'issuing a certificate notifies the participant with a deep link'
);

update public.certificates
set status = 'revoked',
    revoked_by = '52000000-0000-0000-0000-000000000001',
    revoked_at = now(),
    revocation_reason = 'Issued in error'
where id = '42510000-0000-0000-0000-000000000101';

select ok(
  (select count(*) = 1 from public.notifications
   where user_id = '52000000-0000-0000-0000-000000000002'
     and category = 'certificates'
     and title = 'Certificate revoked'
     and priority = 'important'),
  'revoking a certificate notifies the participant as important'
);

insert into public.certificates (
  id, certificate_number, event_id, registration_id, user_id,
  participant_name, event_title, event_starts_at, template_snapshot, issued_by
) values (
  '42510000-0000-0000-0000-000000000102',
  'OSS-NP-00000000000000000000000000000102',
  '22510000-0000-0000-0000-000000000001',
  '32510000-0000-0000-0000-000000000002',
  '52000000-0000-0000-0000-000000000004',
  'NP Quiet', 'NP Certificate Event', now() - interval '3 hours',
  '{"title":"Certificate of Participation"}'::jsonb,
  '52000000-0000-0000-0000-000000000001'
);

select is(
  (select count(*)::int from public.notifications
   where user_id = '52000000-0000-0000-0000-000000000004'
     and category = 'certificates'),
  0,
  'an in-app opt-out suppresses certificate notices'
);

insert into public.event_registrations (id, event_id, user_id, status, reviewed_by, reviewed_at)
values (
  '32510000-0000-0000-0000-000000000003',
  '22510000-0000-0000-0000-000000000001',
  '52000000-0000-0000-0000-000000000006',
  'attended', '52000000-0000-0000-0000-000000000001', now() - interval '2 hours'
);

insert into public.certificates (
  id, certificate_number, event_id, registration_id, user_id,
  participant_name, event_title, event_starts_at, template_snapshot, issued_by
) values (
  '42510000-0000-0000-0000-000000000103',
  'OSS-NP-00000000000000000000000000000103',
  '22510000-0000-0000-0000-000000000001',
  '32510000-0000-0000-0000-000000000003',
  '52000000-0000-0000-0000-000000000006',
  'NP Unconfirmed', 'NP Certificate Event', now() - interval '3 hours',
  '{"title":"Certificate of Participation"}'::jsonb,
  '52000000-0000-0000-0000-000000000001'
);

select is(
  (select count(*)::int from public.notifications
   where user_id = '52000000-0000-0000-0000-000000000006'
     and category = 'certificates'),
  0,
  'unconfirmed accounts receive no certificate notices'
);

-- =====================================================================
-- Sponsors producer
-- =====================================================================

insert into public.sponsors (organization_name, slug)
values ('Acme Robotics', 'acme-robotics');

select is(
  (select count(*)::int from public.notifications
   where user_id = '52000000-0000-0000-0000-000000000001'
     and category = 'sponsors'
     and title = 'New sponsor in the pipeline'),
  1,
  'a new sponsor notifies permission-holding sponsor managers'
);

select is(
  (select count(*)::int from public.notifications
   where user_id in (
     '52000000-0000-0000-0000-000000000002',
     '52000000-0000-0000-0000-000000000005'
   )
     and category = 'sponsors'),
  0,
  'sponsor notices skip users without sponsor permissions'
);

update public.sponsors
set sponsorship_status = 'renewal_due'
where slug = 'acme-robotics';

select is(
  (select count(*)::int from public.notifications
   where user_id = '52000000-0000-0000-0000-000000000001'
     and category = 'sponsors'
     and title = 'Sponsor renewal due'),
  1,
  'entering the renewal window notifies sponsor managers'
);

update public.sponsors
set pipeline_status = 'contacted'
where slug = 'acme-robotics';

select is(
  (select count(*)::int from public.notifications
   where user_id = '52000000-0000-0000-0000-000000000001'
     and category = 'sponsors'),
  2,
  'unrelated sponsor updates send no notifications'
);

-- =====================================================================
-- Privilege guards
-- =====================================================================

select ok(
  has_function_privilege('service_role', 'public.notify_due_announcements()', 'EXECUTE')
    and not has_function_privilege('authenticated', 'public.notify_due_announcements()', 'EXECUTE')
    and not has_function_privilege('anon', 'public.notify_due_announcements()', 'EXECUTE'),
  'only the service role can run the scheduled sweep'
);

select ok(
  not has_function_privilege('authenticated', 'public.internal_notify_announcement_audience(uuid)', 'EXECUTE')
    and not has_function_privilege('authenticated', 'public.internal_announcement_audience_matches(text, uuid)', 'EXECUTE')
    and not has_function_privilege('anon', 'public.internal_notify_announcement_audience(uuid)', 'EXECUTE'),
  'internal notification producers stay unreachable for clients'
);

reset role;
select * from finish();
rollback;

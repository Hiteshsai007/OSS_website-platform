-- Continuous membership intake uses a protected container alongside historical
-- cycles. It is not an elevated role and does not close existing cycles.
alter table public.recruitment_cycles add column membership_intake boolean not null default false;
create unique index recruitment_one_membership_intake on public.recruitment_cycles (membership_intake) where membership_intake;
insert into public.recruitment_cycles (name, opens_on, closes_on, status, membership_intake)
values ('Membership applications', date '2000-01-01', date '9999-12-31', 'draft', true);

-- The continuous intake cannot be closed by the legacy cycle controls.
create function public.protect_membership_intake() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if old.membership_intake then
    raise exception 'Continuous membership intake cannot be changed using cycle controls' using errcode = '42501';
  end if;
  if tg_op = 'UPDATE' and new.membership_intake is distinct from old.membership_intake then
    raise exception 'Membership intake cannot be changed using cycle controls' using errcode = '42501';
  end if;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end;
$$;
create trigger protect_membership_intake before update or delete on public.recruitment_cycles
for each row execute function public.protect_membership_intake();
revoke all on function public.protect_membership_intake() from public, anon, authenticated;

-- Keep the continuous intake visible alongside the newest historical cycles.
create or replace function public.list_recruitment_cycles()
returns table (cycle_id uuid, name text, opens_on date, closes_on date, status text,
  application_count bigint, created_at timestamptz)
language plpgsql security definer set search_path = '' as $$
begin
  if auth.role() is distinct from 'authenticated' or (select auth.uid()) is null
     or not public.has_permission('recruitment.manage') then
    raise exception 'Recruitment-management permission is required' using errcode = '42501';
  end if;
  update public.recruitment_cycles c set status = 'closed', updated_at = now()
  where not c.membership_intake and c.status = 'open' and c.closes_on < current_date;
  return query
  with chosen as (
    (select c.* from public.recruitment_cycles c where not c.membership_intake order by c.created_at desc, c.id desc limit 50)
    union all
    (select c.* from public.recruitment_cycles c where c.membership_intake)
  )
  select c.id, c.name, c.opens_on, c.closes_on, c.status, count(a.id), c.created_at
  from chosen c left join public.recruitment_applications a on a.cycle_id = c.id
  group by c.id, c.name, c.opens_on, c.closes_on, c.status, c.created_at
  order by c.created_at desc, c.id desc;
end;
$$;

-- Past applications and resume paths are retained; a new application after a
-- rejection is permitted only with an explicit, one-use decision-maker grant.
alter table public.recruitment_applications drop constraint recruitment_applications_cycle_id_applicant_id_key;
create table public.recruitment_reapplication_permissions (
  applicant_id uuid primary key references auth.users(id) on delete cascade,
  rejected_application_id uuid not null references public.recruitment_applications(id) on delete cascade,
  permitted_by uuid not null references auth.users(id) on delete restrict,
  permitted_at timestamptz not null default now(),
  consumed_at timestamptz
);
alter table public.recruitment_reapplication_permissions enable row level security;
revoke all on public.recruitment_reapplication_permissions from public, anon, authenticated;

create function public.guard_membership_recruitment_submission() returns trigger
language plpgsql security definer set search_path = '' as $$
declare latest public.recruitment_applications%rowtype;
begin
  perform pg_advisory_xact_lock(hashtextextended('membership-recruitment:' || new.applicant_id::text, 0));
  if not exists (select 1 from auth.users u join public.profiles p on p.id = u.id
      where u.id = new.applicant_id and u.email_confirmed_at is not null and p.account_status = 'active') then
    raise exception 'A verified, active account is required to apply' using errcode = '42501';
  end if;
  if exists (select 1 from public.memberships m where m.user_id = new.applicant_id
      and m.status in ('active', 'approved', 'suspended', 'revoked', 'alumni')) then
    raise exception 'Your membership status does not permit a new application. Contact an administrator.' using errcode = '22023';
  end if;
  if exists (select 1 from public.recruitment_applications a where a.applicant_id = new.applicant_id
      and a.status not in ('selected', 'rejected')) then
    raise exception 'You have already applied for this recruitment cycle' using errcode = '22023';
  end if;
  select * into latest from public.recruitment_applications a where a.applicant_id = new.applicant_id
    order by a.created_at desc, a.id desc limit 1;
  if found then
    if latest.status <> 'rejected' then
      raise exception 'You cannot apply again after selection. Contact an administrator.' using errcode = '22023';
    end if;
    update public.recruitment_reapplication_permissions p set consumed_at = now()
      where p.applicant_id = new.applicant_id and p.rejected_application_id = latest.id and p.consumed_at is null;
    if not found then
      raise exception 'An administrator must allow you to apply again' using errcode = '22023';
    end if;
  end if;
  return new;
end;
$$;
create trigger guard_membership_recruitment_submission before insert on public.recruitment_applications
for each row execute function public.guard_membership_recruitment_submission();
revoke all on function public.guard_membership_recruitment_submission() from public, anon, authenticated;

create or replace function public.submit_recruitment_application(
  target_cycle_id uuid,
  target_applicant_name text,
  target_applicant_type text,
  target_student_id text,
  target_branch text,
  target_academic_year text,
  target_semester text,
  target_phone text,
  target_github_url text,
  target_linkedin_url text,
  target_skills text,
  target_interests text,
  target_projects text,
  target_experience text,
  target_reason_for_joining text,
  target_intended_contribution text,
  target_resume_path text,
  target_preferred_team text,
  target_availability text
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor_id uuid := (select auth.uid());
  actor_email text;
  application_id uuid;
begin
  if auth.role() is distinct from 'authenticated' or actor_id is null then
    raise exception 'Sign in before submitting a recruitment application'
      using errcode = '42501';
  end if;

  select lower(user_row.email)
  into actor_email
  from auth.users user_row
  where user_row.id = actor_id
    and user_row.email_confirmed_at is not null;

  if actor_email is null then
    raise exception 'Verify your email address before applying'
      using errcode = '42501';
  end if;

  if target_cycle_id is null
     or target_applicant_type is null
     or target_applicant_type not in ('svit_student', 'external')
     or char_length(btrim(coalesce(target_applicant_name, ''))) not between 2 and 120
     or char_length(btrim(coalesce(target_student_id, ''))) > 60
     or char_length(btrim(coalesce(target_branch, ''))) > 120
     or char_length(btrim(coalesce(target_academic_year, ''))) > 40
     or char_length(btrim(coalesce(target_semester, ''))) > 40
     or char_length(btrim(coalesce(target_phone, ''))) not between 7 and 30
     or btrim(target_phone) !~ '^\+?[0-9(). -]{7,30}$'
     or char_length(btrim(coalesce(target_github_url, ''))) > 2048
     or char_length(btrim(coalesce(target_linkedin_url, ''))) > 2048
     or char_length(btrim(coalesce(target_skills, ''))) not between 1 and 2000
     or char_length(btrim(coalesce(target_interests, ''))) not between 1 and 2000
     or char_length(btrim(coalesce(target_projects, ''))) not between 1 and 4000
     or char_length(btrim(coalesce(target_experience, ''))) not between 1 and 4000
     or char_length(btrim(coalesce(target_reason_for_joining, ''))) not between 10 and 4000
     or char_length(btrim(coalesce(target_intended_contribution, ''))) not between 10 and 4000
     or char_length(btrim(coalesce(target_preferred_team, ''))) not between 1 and 120
     or char_length(btrim(coalesce(target_availability, ''))) not between 1 and 2000
     or (target_applicant_type = 'svit_student' and (
       nullif(btrim(target_student_id), '') is null
       or nullif(btrim(target_branch), '') is null
       or nullif(btrim(target_academic_year), '') is null
       or nullif(btrim(target_semester), '') is null
     ))
     or (nullif(btrim(target_github_url), '') is not null and lower(btrim(target_github_url)) !~ '^https://[^[:space:]]+$')
     or (nullif(btrim(target_linkedin_url), '') is not null and lower(btrim(target_linkedin_url)) !~ '^https://[^[:space:]]+$')
     or (nullif(btrim(target_resume_path), '') is not null and btrim(target_resume_path) !~ (
       '^' || actor_id::text || '/' || target_cycle_id::text || '/[0-9a-f-]{36}[.]pdf$'
     )) then
    raise exception 'Application details are invalid'
      using errcode = '22023';
  end if;

  -- Serializes submissions across every cycle for this applicant.
  perform pg_advisory_xact_lock(hashtextextended('membership-recruitment:' || actor_id::text, 0));

  perform 1
  from public.recruitment_cycles cycle
  where cycle.id = target_cycle_id
    and (cycle.membership_intake or (cycle.status = 'open'
      and cycle.opens_on <= current_date and cycle.closes_on >= current_date))
  for update;

  if not found then
    raise exception 'Applications are not open for this recruitment cycle'
      using errcode = '22023';
  end if;

  insert into public.recruitment_applications (
    cycle_id, applicant_id, applicant_name, applicant_email, applicant_type,
    student_id, branch, academic_year, semester, phone, github_url, linkedin_url,
    skills, interests, projects, experience, reason_for_joining,
    intended_contribution, resume_path, preferred_team, availability, created_at, updated_at
  ) values (
    target_cycle_id, actor_id, btrim(target_applicant_name), actor_email,
    target_applicant_type, nullif(btrim(target_student_id), ''),
    nullif(btrim(target_branch), ''), nullif(btrim(target_academic_year), ''),
    nullif(btrim(target_semester), ''), btrim(target_phone),
    nullif(btrim(target_github_url), ''), nullif(btrim(target_linkedin_url), ''),
    btrim(target_skills), btrim(target_interests), btrim(target_projects),
    btrim(target_experience), btrim(target_reason_for_joining),
    btrim(target_intended_contribution), nullif(btrim(target_resume_path), ''),
    btrim(target_preferred_team), btrim(target_availability), clock_timestamp(), clock_timestamp()
  )
  returning id into application_id;

  insert into public.recruitment_application_history (
    application_id, actor_id, event_type, to_status
  ) values (
    application_id, actor_id, 'application_submitted', 'submitted'
  );

  if coalesce((
    select preference.in_app_enabled
    from public.notification_preferences preference
    where preference.user_id = actor_id
      and preference.category = 'recruitment'
  ), true) then
    insert into public.notifications (user_id, category, title, body, href)
    values (
      actor_id, 'recruitment', 'Recruitment application received',
      'Your application was submitted successfully. You can check its status on the recruitment page.',
      '/recruitment'
    );
  end if;

  return application_id;
end;
$$;

create or replace function public.review_recruitment_application(
  target_application_id uuid,
  target_status text,
  target_interview_at timestamptz default null,
  target_interview_details text default null,
  target_note text default ''
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor_id uuid := (select auth.uid());
  can_manage boolean := public.has_permission('recruitment.manage');
  can_decide boolean := public.has_permission('recruitment.decide');
  target_application public.recruitment_applications%rowtype;
  allowed_transition boolean := false;
begin
  if auth.role() is distinct from 'authenticated' or actor_id is null
     or (not can_manage and not can_decide) then
    raise exception 'Recruitment-management permission is required'
      using errcode = '42501';
  end if;

  if target_status is null or target_status not in (
    'initial_screening', 'shortlisted', 'interview_scheduled',
    'interview_completed', 'selected', 'rejected'
  ) then
    raise exception 'Choose a valid recruitment status'
      using errcode = '22023';
  end if;

  if char_length(coalesce(target_note, '')) > 2000
     or char_length(coalesce(target_interview_details, '')) > 2000 then
    raise exception 'Review notes and interview details must be 2,000 characters or fewer'
      using errcode = '22023';
  end if;

  select *
  into target_application
  from public.recruitment_applications application
  where application.id = target_application_id
  for update;

  if not found then
    raise exception 'Recruitment application was not found'
      using errcode = '22023';
  end if;

  if target_status = 'rejected' then
    allowed_transition := target_application.status not in ('selected', 'rejected');
    if not can_decide then
      raise exception 'Final recruitment-decision permission is required'
        using errcode = '42501';
    end if;
  elsif target_status = 'selected' then
    allowed_transition := target_application.status in ('shortlisted', 'interview_completed');
    if not can_decide then
      raise exception 'Final recruitment-decision permission is required'
        using errcode = '42501';
    end if;
  elsif target_status = 'initial_screening' then
    allowed_transition := target_application.status = 'submitted';
  elsif target_status = 'shortlisted' then
    allowed_transition := target_application.status = 'initial_screening';
  elsif target_status = 'interview_scheduled' then
    allowed_transition := target_application.status = 'shortlisted';
    if target_interview_at is null
       or target_interview_at <= now()
       or nullif(btrim(target_interview_details), '') is null
       or target_application.assigned_reviewer_id is null then
      raise exception 'Assign a reviewer and provide a future interview time and details before scheduling'
        using errcode = '22023';
    end if;
  elsif target_status = 'interview_completed' then
    allowed_transition := target_application.status = 'interview_scheduled'
      and exists (
        select 1
        from public.recruitment_evaluations evaluation
        where evaluation.application_id = target_application_id
      );
  end if;

  if not allowed_transition then
    raise exception 'The application cannot move from its current status to the selected status'
      using errcode = '22023';
  end if;

  update public.recruitment_applications
  set status = target_status,
      interview_at = case
        when target_status = 'interview_scheduled' then target_interview_at
        else interview_at
      end,
      interview_details = case
        when target_status = 'interview_scheduled' then btrim(target_interview_details)
        else interview_details
      end,
      decided_by = case when target_status in ('selected', 'rejected') then actor_id else null end,
      decided_at = case when target_status in ('selected', 'rejected') then now() else null end,
      updated_at = now()
  where id = target_application_id;

  insert into public.recruitment_application_history (
    application_id, actor_id, event_type, from_status, to_status, note
  ) values (
    target_application_id, actor_id, 'status_changed',
    target_application.status, target_status, btrim(coalesce(target_note, ''))
  );

  if coalesce((
    select preference.in_app_enabled
    from public.notification_preferences preference
    where preference.user_id = target_application.applicant_id
      and preference.category = 'recruitment'
  ), true) then
    insert into public.notifications (user_id, category, title, body, href)
    values (
      target_application.applicant_id,
      'recruitment',
      case target_status
        when 'initial_screening' then 'Application under review'
        when 'shortlisted' then 'You have been shortlisted'
        when 'interview_scheduled' then 'Interview scheduled'
        when 'interview_completed' then 'Interview completed'
        when 'selected' then 'Recruitment decision available'
        when 'rejected' then 'Recruitment decision available'
      end,
      case target_status
        when 'initial_screening' then 'Your recruitment application is being reviewed.'
        when 'shortlisted' then 'Your application has progressed to the interview stage.'
        when 'interview_scheduled' then 'An interview has been scheduled. Sign in to view the details.'
        when 'interview_completed' then 'Your interview stage is complete.'
        when 'selected' then 'Sign in to view the final recruitment decision.'
        when 'rejected' then 'Sign in to view the final recruitment decision.'
      end,
      '/recruitment'
    );
  end if;

  return true;
end;
$$;

-- Keep final selection and membership activation in the same transaction.
-- This field is writable only inside the approval RPC (table writes are revoked).
alter table public.recruitment_applications add column membership_expiration_date date;
create function public.activate_membership_on_recruitment_approval() returns trigger
language plpgsql security definer set search_path = '' as $$
declare membership_id uuid;
begin
  if new.status <> 'selected' or old.status = 'selected' then return new; end if;
  if auth.role() is distinct from 'authenticated' or (select auth.uid()) is null
     or (select auth.uid()) = new.applicant_id
     or not public.has_permission('recruitment.decide')
     or not public.has_permission('memberships.manage') then
    raise exception 'Recruitment decision and membership management permissions are required' using errcode = '42501';
  end if;
  if new.membership_expiration_date is null or not isfinite(new.membership_expiration_date) or new.membership_expiration_date <= current_date then
    raise exception 'Choose a membership expiration date later than today' using errcode = '22023';
  end if;
  if not exists (select 1 from auth.users u join public.profiles p on p.id = u.id
    where u.id = new.applicant_id and u.email_confirmed_at is not null and p.account_status = 'active'
    for share of p) then
    raise exception 'The applicant must have a verified active account' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('membership-recruitment:' || new.applicant_id::text, 0));
  insert into public.memberships (user_id, status, approved_by, approved_at, started_at, expires_at)
  values (new.applicant_id, 'active', (select auth.uid()), now(), now(),
    ((new.membership_expiration_date + 1)::timestamp at time zone 'UTC'))
  on conflict (user_id) do update set status = 'active', approved_by = (select auth.uid()),
    approved_at = now(), started_at = now(), expires_at = excluded.expires_at,
    grace_until = null, suspension_reason = null
  where public.memberships.status in ('pending', 'rejected', 'withdrawn', 'expired')
  returning id into membership_id;
  if membership_id is null then
    raise exception 'Existing membership cannot be activated through recruitment' using errcode = '22023';
  end if;
  insert into public.audit_logs (actor_id, action, target_type, target_id, metadata)
  values ((select auth.uid()), 'membership.recruitment_approved', 'memberships', membership_id::text,
    jsonb_build_object('application_id', new.id, 'expiration_date', new.membership_expiration_date));
  return new;
end;
$$;
create trigger activate_membership_on_recruitment_approval before update of status on public.recruitment_applications
for each row execute function public.activate_membership_on_recruitment_approval();
revoke all on function public.activate_membership_on_recruitment_approval() from public, anon, authenticated;

create function public.approve_recruitment_membership(target_application_id uuid, target_expiration_date date, target_note text default '')
returns boolean language plpgsql security definer set search_path = '' as $$
declare application public.recruitment_applications%rowtype;
begin
  if auth.role() is distinct from 'authenticated' or (select auth.uid()) is null
     or not public.has_permission('recruitment.decide') or not public.has_permission('memberships.manage') then
    raise exception 'Recruitment decision and membership management permissions are required' using errcode = '42501';
  end if;
  if target_expiration_date is null or not isfinite(target_expiration_date) or target_expiration_date <= current_date then
    raise exception 'Choose a membership expiration date later than today' using errcode = '22023';
  end if;
  select * into application from public.recruitment_applications a where a.id = target_application_id for update;
  if not found then raise exception 'Recruitment application was not found' using errcode = '22023'; end if;
  if application.applicant_id = (select auth.uid()) then
    raise exception 'You cannot approve your own application' using errcode = '42501';
  end if;
  update public.recruitment_applications set membership_expiration_date = target_expiration_date where id = target_application_id;
  return public.review_recruitment_application(target_application_id, 'selected', null, null, target_note);
end;
$$;
revoke all on function public.approve_recruitment_membership(uuid, date, text) from public, anon;
grant execute on function public.approve_recruitment_membership(uuid, date, text) to authenticated;

create function public.allow_membership_reapplication(target_application_id uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
declare application public.recruitment_applications%rowtype;
begin
  if auth.role() is distinct from 'authenticated' or (select auth.uid()) is null
     or not public.has_permission('recruitment.decide') then
    raise exception 'Final recruitment-decision permission is required' using errcode = '42501';
  end if;
  select * into application from public.recruitment_applications a where a.id = target_application_id;
  if not found or application.status <> 'rejected' then
    raise exception 'Only rejected applications can be permitted to reapply' using errcode = '22023';
  end if;
  if application.applicant_id = (select auth.uid()) then
    raise exception 'You cannot permit your own reapplication' using errcode = '42501';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('membership-recruitment:' || application.applicant_id::text, 0));
  if exists (select 1 from public.recruitment_applications a where a.applicant_id = application.applicant_id
       and (a.created_at, a.id) > (application.created_at, application.id))
     or exists (select 1 from public.recruitment_applications a where a.applicant_id = application.applicant_id
       and a.status not in ('selected', 'rejected')) then
    raise exception 'Only the most recent rejected application can be permitted to reapply' using errcode = '22023';
  end if;
  if exists (select 1 from public.memberships m where m.user_id = application.applicant_id
    and m.status in ('active', 'approved', 'suspended', 'revoked', 'alumni')) then
    raise exception 'Existing membership does not permit reapplication' using errcode = '22023';
  end if;
  insert into public.recruitment_reapplication_permissions (applicant_id, rejected_application_id, permitted_by)
  values (application.applicant_id, application.id, (select auth.uid()))
  on conflict (applicant_id) do update set rejected_application_id = excluded.rejected_application_id,
    permitted_by = excluded.permitted_by, permitted_at = now(), consumed_at = null;
  insert into public.audit_logs (actor_id, action, target_type, target_id, metadata)
  values ((select auth.uid()), 'recruitment.reapplication_permitted', 'recruitment_application', application.id::text, '{}'::jsonb);
  if coalesce((select p.in_app_enabled from public.notification_preferences p where p.user_id = application.applicant_id and p.category = 'recruitment'), true) then
    insert into public.notifications(user_id, category, title, body, href)
    values (application.applicant_id, 'recruitment', 'You may apply again', 'An administrator has permitted you to submit another membership application.', '/recruitment');
  end if;
  return true;
end;
$$;
revoke all on function public.allow_membership_reapplication(uuid) from public, anon;
grant execute on function public.allow_membership_reapplication(uuid) to authenticated;

-- Only the current user's status/eligibility is exposed; review notes, scores,
-- reviewer identities, and other applicants are not returned.
create function public.get_membership_recruitment_intake()
returns table (cycle_id uuid, can_apply boolean, reason text)
language plpgsql security definer set search_path = '' as $$
declare actor uuid := (select auth.uid()); latest public.recruitment_applications%rowtype;
begin
  if auth.role() is distinct from 'authenticated' or actor is null
     or not exists (select 1 from auth.users u where u.id = actor and u.email_confirmed_at is not null) then
    raise exception 'A verified account is required to apply' using errcode = '42501';
  end if;
  if not exists (select 1 from public.profiles p where p.id = actor and p.account_status = 'active') then
    return query select c.id, false, 'Your account is not currently eligible to apply. Contact an administrator.'::text from public.recruitment_cycles c where c.membership_intake;
    return;
  end if;
  if exists (select 1 from public.memberships m where m.user_id = actor and m.status in ('active','approved','suspended','revoked','alumni')) then
    return query select c.id, false, 'Your membership status does not permit a new application. Contact an administrator.'::text from public.recruitment_cycles c where c.membership_intake;
    return;
  end if;
  if exists (select 1 from public.recruitment_applications a where a.applicant_id = actor and a.status not in ('selected','rejected')) then
    return query select c.id, false, 'You already have an application under review.'::text from public.recruitment_cycles c where c.membership_intake;
    return;
  end if;
  select * into latest from public.recruitment_applications a where a.applicant_id = actor order by a.created_at desc, a.id desc limit 1;
  if found and (latest.status <> 'rejected' or not exists (
      select 1 from public.recruitment_reapplication_permissions p where p.applicant_id = actor
        and p.rejected_application_id = latest.id and p.consumed_at is null)) then
    return query select c.id, false, 'Contact an administrator to request permission to apply again.'::text from public.recruitment_cycles c where c.membership_intake;
    return;
  end if;
  return query select c.id, true, null::text from public.recruitment_cycles c where c.membership_intake;
end;
$$;
revoke all on function public.get_membership_recruitment_intake() from public, anon;
grant execute on function public.get_membership_recruitment_intake() to authenticated;

-- A separate RPC preserves the old history contract during database-first
-- rollout while giving the new UI stable identifiers for repeat applications.
create function public.get_my_recruitment_application_history()
returns table (application_id uuid, cycle_id uuid, cycle_name text, cycle_status text,
  status text, submitted_at timestamptz, updated_at timestamptz, interview_at timestamptz,
  interview_details text, resume_path text)
language plpgsql security definer set search_path = '' as $$
declare actor uuid := (select auth.uid());
begin
  if auth.role() is distinct from 'authenticated' or actor is null
     or not exists (select 1 from auth.users u where u.id = actor and u.email_confirmed_at is not null) then
    raise exception 'Sign in with a verified email address to view your applications' using errcode = '42501';
  end if;
  return query select a.id, a.cycle_id, c.name, c.status, a.status, a.created_at, a.updated_at,
    a.interview_at, a.interview_details, a.resume_path
  from public.recruitment_applications a join public.recruitment_cycles c on c.id = a.cycle_id
  where a.applicant_id = actor order by a.created_at desc, a.id desc limit 20;
end;
$$;
revoke all on function public.get_my_recruitment_application_history() from public, anon;
grant execute on function public.get_my_recruitment_application_history() to authenticated;

create function public.get_my_membership_recruitment_progress()
returns table (cycle_id uuid, cycle_name text, status text, submitted_at timestamptz,
  updated_at timestamptz, interview_at timestamptz, interview_details text, visited_statuses text[])
language plpgsql security definer set search_path = '' as $$
declare actor uuid := (select auth.uid());
begin
  if auth.role() is distinct from 'authenticated' or actor is null
     or not exists (select 1 from auth.users u join public.profiles p on p.id = u.id
       where u.id = actor and u.email_confirmed_at is not null and p.account_status = 'active') then
    raise exception 'A verified, active account is required to view your application' using errcode = '42501';
  end if;
  return query select c.id, c.name, a.status, a.created_at, a.updated_at, a.interview_at, a.interview_details,
    array(select distinct h.to_status from public.recruitment_application_history h
      where h.application_id = a.id and h.event_type in ('application_submitted', 'status_changed') and h.to_status is not null)
  from public.recruitment_applications a join public.recruitment_cycles c on c.id = a.cycle_id
  where a.applicant_id = actor
  order by (a.status not in ('selected', 'rejected')) desc, a.created_at desc, a.id desc limit 1;
end;
$$;
revoke all on function public.get_my_membership_recruitment_progress() from public, anon;
grant execute on function public.get_my_membership_recruitment_progress() to authenticated;

-- Realtime sends only a user ID and timestamp. Clients re-fetch their private
-- status through an authenticated RPC; no internal review data is published.
create table public.recruitment_progress_signals (
  user_id uuid primary key references auth.users(id) on delete cascade,
  updated_at timestamptz not null default now()
);
alter table public.recruitment_progress_signals enable row level security;
revoke all on public.recruitment_progress_signals from public, anon, authenticated;
grant select on public.recruitment_progress_signals to authenticated;
create policy recruitment_progress_signals_owner on public.recruitment_progress_signals
for select to authenticated using (user_id = (select auth.uid()));
alter table public.recruitment_progress_signals replica identity full;
create function public.signal_recruitment_progress() returns trigger
language plpgsql security definer set search_path = '' as $$
declare applicant uuid;
begin
  applicant := new.applicant_id;
  insert into public.recruitment_progress_signals (user_id, updated_at) values (applicant, clock_timestamp())
  on conflict (user_id) do update set updated_at = excluded.updated_at;
  return new;
end;
$$;
create trigger recruitment_application_progress_signal after insert or update of status on public.recruitment_applications
for each row execute function public.signal_recruitment_progress();
create trigger recruitment_reapplication_progress_signal after insert or update on public.recruitment_reapplication_permissions
for each row execute function public.signal_recruitment_progress();
revoke all on function public.signal_recruitment_progress() from public, anon, authenticated;
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
    and not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime'
      and schemaname = 'public' and tablename = 'recruitment_progress_signals') then
    alter publication supabase_realtime add table public.recruitment_progress_signals;
  end if;
end;
$$;

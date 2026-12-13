-- Close the server-action CAPTCHA bypass on the public form write boundaries
-- (CodeRabbit review of PR #130): `submit_contact_inquiry` and
-- `submit_recruitment_application` are executable directly through PostgREST,
-- so callers could skip the action-layer `verifyFormCaptcha` check entirely.
--
-- The fix introduces one-time `form_submission_grants`: proof that the trusted
-- server path verified the caller before the write. Only the service role can
-- issue grants (and only the application's server actions do, immediately after
-- `verifyFormCaptcha` succeeds); the submit RPCs consume one matching grant per
-- write and reject callers that arrive without one. Identity semantics are
-- untouched: the RPCs keep running under the caller's JWT (`auth.uid()`), and
-- every existing validation, eligibility and rate guard is preserved.

create table public.form_submission_grants (
  id uuid primary key default gen_random_uuid(),
  purpose text not null check (purpose in ('contact', 'recruitment')),
  user_id uuid,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '10 minutes'
);

create index form_submission_grants_consume_idx
  on public.form_submission_grants (purpose, user_id, created_at);

alter table public.form_submission_grants enable row level security;
revoke all on public.form_submission_grants from public, anon, authenticated, service_role;

-- Trusted-server grant issuance. Not callable by end-user roles, so a direct
-- PostgREST caller can never mint its own write proof.
create or replace function public.issue_form_submission_grant(
  p_purpose text,
  p_user_id uuid default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  granted_id uuid;
begin
  if auth.role() is distinct from 'service_role' then
    raise exception 'Form submission grants can only be issued by the trusted server path'
      using errcode = '42501';
  end if;

  if p_purpose not in ('contact', 'recruitment') then
    raise exception 'Unknown form submission purpose'
      using errcode = '22023';
  end if;

  if p_purpose = 'recruitment' and p_user_id is null then
    raise exception 'Recruitment submission grants require a user'
      using errcode = '22023';
  end if;

  delete from public.form_submission_grants where expires_at <= now();

  insert into public.form_submission_grants (purpose, user_id)
  values (p_purpose, p_user_id)
  returning id into granted_id;

  return granted_id;
end;
$$;

revoke execute on function public.issue_form_submission_grant(text, uuid)
  from public, anon, authenticated;
grant execute on function public.issue_form_submission_grant(text, uuid)
  to service_role;

create or replace function public.submit_contact_inquiry(
  target_name text,
  target_email text,
  target_subject text,
  target_message text
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  normalized_email text := lower(btrim(target_email));
  inquiry_id uuid;
  recent_inquiry_count integer;
  consumed_grant_id uuid;
begin
  if auth.role() not in ('anon', 'authenticated') then
    raise exception 'Contact form submission is unavailable'
      using errcode = '42501';
  end if;

  delete from public.form_submission_grants
  where id = (
    select grant_row.id
    from public.form_submission_grants grant_row
    where grant_row.purpose = 'contact'
      and grant_row.user_id is null
      and grant_row.expires_at > now()
    order by grant_row.created_at
    limit 1
  )
  returning id into consumed_grant_id;

  if consumed_grant_id is null then
    raise exception 'Complete the security verification and try again'
      using errcode = '22023';
  end if;

  if target_name is null or length(btrim(target_name)) not between 1 and 100 then
    raise exception 'Enter your name using 1 to 100 characters'
      using errcode = '22023';
  end if;
  if normalized_email is null
     or length(normalized_email) not between 3 and 320
     or normalized_email !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' then
    raise exception 'Enter a valid email address'
      using errcode = '22023';
  end if;
  if target_subject is null
     or length(btrim(target_subject)) not between 3 and 150
     or position(chr(10) in target_subject) > 0
     or position(chr(13) in target_subject) > 0 then
    raise exception 'Enter a single-line subject using 3 to 150 characters'
      using errcode = '22023';
  end if;
  if target_message is null or length(btrim(target_message)) not between 10 and 5000 then
    raise exception 'Enter a message using 10 to 5000 characters'
      using errcode = '22023';
  end if;

  perform pg_advisory_xact_lock(hashtext(normalized_email)::bigint);

  select count(*)::integer
  into recent_inquiry_count
  from public.contact_inquiries i
  where lower(i.email) = normalized_email
    and i.created_at >= now() - interval '1 hour';

  if recent_inquiry_count >= 3 then
    raise exception 'Too many inquiries have been sent recently'
      using errcode = '22023';
  end if;

  insert into public.contact_inquiries (name, email, subject, message)
  values (btrim(target_name), normalized_email, btrim(target_subject), btrim(target_message))
  returning id into inquiry_id;

  return inquiry_id;
end;
$$;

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
  consumed_grant_id uuid;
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

  delete from public.form_submission_grants
  where id = (
    select grant_row.id
    from public.form_submission_grants grant_row
    where grant_row.purpose = 'recruitment'
      and grant_row.user_id = actor_id
      and grant_row.expires_at > now()
    order by grant_row.created_at
    limit 1
  )
  returning id into consumed_grant_id;

  if consumed_grant_id is null then
    raise exception 'Complete the security verification and try again'
      using errcode = '22023';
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

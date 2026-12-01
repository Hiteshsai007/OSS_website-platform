insert into public.permissions (key, description)
values ('recruitment.decide', 'Make final recruitment decisions')
on conflict (key) do nothing;

insert into public.role_permissions (role_id, permission_id)
select r.id, permission.id
from public.roles r
join public.permissions permission on permission.key = 'recruitment.decide'
where r.key = 'president'
on conflict do nothing;

create table public.recruitment_cycles (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(btrim(name)) between 2 and 120),
  opens_on date not null,
  closes_on date not null,
  status text not null default 'draft' check (status in ('draft', 'open', 'closed')),
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (closes_on >= opens_on)
);

create unique index recruitment_one_open_cycle_idx
  on public.recruitment_cycles (status)
  where status = 'open';

create table public.recruitment_applications (
  id uuid primary key default gen_random_uuid(),
  cycle_id uuid not null references public.recruitment_cycles(id) on delete restrict,
  applicant_id uuid not null references auth.users(id) on delete cascade,
  applicant_name text not null check (char_length(btrim(applicant_name)) between 2 and 120),
  applicant_email text not null check (char_length(applicant_email) <= 320),
  applicant_type text not null check (applicant_type in ('svit_student', 'external')),
  student_id text check (student_id is null or char_length(student_id) <= 60),
  branch text check (branch is null or char_length(branch) <= 120),
  academic_year text check (academic_year is null or char_length(academic_year) <= 40),
  semester text check (semester is null or char_length(semester) <= 40),
  phone text not null check (char_length(btrim(phone)) between 7 and 30),
  github_url text,
  linkedin_url text,
  skills text not null check (char_length(btrim(skills)) between 1 and 2000),
  interests text not null check (char_length(btrim(interests)) between 1 and 2000),
  projects text not null check (char_length(btrim(projects)) between 1 and 4000),
  experience text not null check (char_length(btrim(experience)) between 1 and 4000),
  reason_for_joining text not null check (char_length(btrim(reason_for_joining)) between 10 and 4000),
  intended_contribution text not null check (char_length(btrim(intended_contribution)) between 10 and 4000),
  resume_path text,
  preferred_team text not null check (char_length(btrim(preferred_team)) between 1 and 120),
  availability text not null check (char_length(btrim(availability)) between 1 and 2000),
  status text not null default 'submitted'
    check (status in (
      'submitted', 'initial_screening', 'shortlisted',
      'interview_scheduled', 'interview_completed', 'selected', 'rejected'
    )),
  assigned_reviewer_id uuid references auth.users(id) on delete set null,
  interview_at timestamptz,
  interview_details text,
  decided_by uuid references auth.users(id) on delete set null,
  decided_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (cycle_id, applicant_id),
  check (
    applicant_type <> 'svit_student'
    or (
      nullif(btrim(student_id), '') is not null
      and nullif(btrim(branch), '') is not null
      and nullif(btrim(academic_year), '') is not null
      and nullif(btrim(semester), '') is not null
    )
  ),
  check (github_url is null or (char_length(github_url) <= 2048 and lower(github_url) ~ '^https://[^[:space:]]+$')),
  check (linkedin_url is null or (char_length(linkedin_url) <= 2048 and lower(linkedin_url) ~ '^https://[^[:space:]]+$')),
  check (
    resume_path is null
    or resume_path ~ (
      '^' || applicant_id::text || '/' || cycle_id::text || '/[0-9a-f-]{36}[.]pdf$'
    )
  ),
  check (
    (status in ('selected', 'rejected') and decided_by is not null and decided_at is not null)
    or (status not in ('selected', 'rejected') and decided_by is null and decided_at is null)
  ),
  check (status <> 'interview_scheduled' or (interview_at is not null and interview_details is not null))
);

create index recruitment_applications_cycle_status_idx
  on public.recruitment_applications (cycle_id, status, created_at);
create index recruitment_applications_reviewer_idx
  on public.recruitment_applications (assigned_reviewer_id, status)
  where assigned_reviewer_id is not null;

create table public.recruitment_evaluations (
  id uuid primary key default gen_random_uuid(),
  application_id uuid not null references public.recruitment_applications(id) on delete cascade,
  reviewer_id uuid not null references auth.users(id) on delete cascade,
  technical_score smallint not null check (technical_score between 1 and 5),
  problem_solving_score smallint not null check (problem_solving_score between 1 and 5),
  communication_score smallint not null check (communication_score between 1 and 5),
  teamwork_score smallint not null check (teamwork_score between 1 and 5),
  initiative_score smallint not null check (initiative_score between 1 and 5),
  availability_score smallint not null check (availability_score between 1 and 5),
  notes text not null default '' check (char_length(notes) <= 2000),
  submitted_at timestamptz not null default now(),
  unique (application_id, reviewer_id)
);

create table public.recruitment_application_history (
  id bigint generated always as identity primary key,
  application_id uuid not null references public.recruitment_applications(id) on delete cascade,
  actor_id uuid references auth.users(id) on delete set null,
  event_type text not null check (
    event_type in ('application_submitted', 'reviewer_assigned', 'status_changed', 'evaluation_submitted')
  ),
  from_status text,
  to_status text,
  note text not null default '' check (char_length(note) <= 2000),
  created_at timestamptz not null default now()
);

create index recruitment_application_history_idx
  on public.recruitment_application_history (application_id, created_at desc);

alter table public.recruitment_cycles enable row level security;
alter table public.recruitment_applications enable row level security;
alter table public.recruitment_evaluations enable row level security;
alter table public.recruitment_application_history enable row level security;

revoke all on public.recruitment_cycles,
  public.recruitment_applications,
  public.recruitment_evaluations,
  public.recruitment_application_history
from public, anon, authenticated;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('recruitment-resumes', 'recruitment-resumes', false, 5242880, array['application/pdf'])
on conflict (id) do update
set public = false,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

create or replace function public.can_delete_recruitment_resume(target_path text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select auth.role() is not distinct from 'authenticated'
    and (select auth.uid()) is not null
    and split_part(coalesce(target_path, ''), '/', 1) = (select auth.uid())::text
    and not exists (
      select 1
      from public.recruitment_applications application
      where application.applicant_id = (select auth.uid())
        and application.resume_path = target_path
    );
$$;

revoke all on function public.can_delete_recruitment_resume(text) from public, anon;
grant execute on function public.can_delete_recruitment_resume(text) to authenticated;

drop policy if exists "Recruitment applicants may upload own resumes" on storage.objects;
create policy "Recruitment applicants may upload own resumes"
on storage.objects
for insert
to authenticated
with check (
  bucket_id = 'recruitment-resumes'
  and name ~ (
    '^' || (select auth.uid())::text || '/[0-9a-f-]{36}/[0-9a-f-]{36}[.]pdf$'
  )
);

drop policy if exists "Recruitment applicants and staff may read resumes" on storage.objects;
create policy "Recruitment applicants and staff may read resumes"
on storage.objects
for select
to authenticated
using (
  bucket_id = 'recruitment-resumes'
  and (
    split_part(name, '/', 1) = (select auth.uid())::text
    or public.has_permission('recruitment.manage')
    or public.has_permission('recruitment.decide')
  )
);

drop policy if exists "Recruitment applicants may remove own resumes" on storage.objects;
create policy "Recruitment applicants may remove own resumes"
on storage.objects
for delete
to authenticated
using (
  bucket_id = 'recruitment-resumes'
  and split_part(name, '/', 1) = (select auth.uid())::text
  and public.can_delete_recruitment_resume(name)
);

create or replace function public.has_recruitment_permission_for_user(target_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.permissions permission
    where permission.key in ('recruitment.manage', 'recruitment.decide')
      and not exists (
        select 1
        from public.user_permissions denied
        where denied.user_id = target_user_id
          and denied.permission_id = permission.id
          and denied.effect = 'deny'
          and denied.revoked_at is null
      )
      and (
        exists (
          select 1
          from public.user_permissions granted
          where granted.user_id = target_user_id
            and granted.permission_id = permission.id
            and granted.effect = 'grant'
            and granted.revoked_at is null
        )
        or exists (
          select 1
          from public.leadership_assignments assignment
          join public.role_permissions role_permission on role_permission.role_id = assignment.role_id
          where assignment.user_id = target_user_id
            and assignment.revoked_at is null
            and role_permission.permission_id = permission.id
        )
      )
  );
$$;

revoke all on function public.has_recruitment_permission_for_user(uuid) from public, anon, authenticated;

create or replace function public.get_open_recruitment_cycle()
returns table (
  cycle_id uuid,
  name text,
  opens_on date,
  closes_on date
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor_id uuid := (select auth.uid());
begin
  if auth.role() is distinct from 'authenticated' or actor_id is null
     or not exists (
       select 1 from auth.users user_row
       where user_row.id = actor_id
         and user_row.email_confirmed_at is not null
     ) then
    raise exception 'Sign in with a verified email address to view recruitment'
      using errcode = '42501';
  end if;

  update public.recruitment_cycles cycle_row
  set status = 'closed',
      updated_at = now()
  where cycle_row.status = 'open'
    and cycle_row.closes_on < current_date;

  return query
  select cycle.id, cycle.name, cycle.opens_on, cycle.closes_on
  from public.recruitment_cycles cycle
  where cycle.status = 'open'
    and cycle.opens_on <= current_date
    and cycle.closes_on >= current_date
  order by cycle.opens_on desc
  limit 1;
end;
$$;

create or replace function public.get_my_recruitment_application(target_cycle_id uuid)
returns table (
  application_id uuid,
  status text,
  submitted_at timestamptz,
  updated_at timestamptz,
  interview_at timestamptz,
  interview_details text
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor_id uuid := (select auth.uid());
begin
  if auth.role() is distinct from 'authenticated' or actor_id is null
     or not exists (
       select 1 from auth.users user_row
       where user_row.id = actor_id
         and user_row.email_confirmed_at is not null
     ) then
    raise exception 'Sign in with a verified email address to view your application'
      using errcode = '42501';
  end if;

  return query
  select application.id,
         application.status,
         application.created_at,
         application.updated_at,
         application.interview_at,
         application.interview_details
  from public.recruitment_applications application
  where application.cycle_id = target_cycle_id
    and application.applicant_id = actor_id;
end;
$$;

create or replace function public.get_my_recruitment_applications()
returns table (
  cycle_id uuid,
  cycle_name text,
  cycle_status text,
  status text,
  submitted_at timestamptz,
  updated_at timestamptz,
  interview_at timestamptz,
  interview_details text,
  resume_path text
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor_id uuid := (select auth.uid());
begin
  if auth.role() is distinct from 'authenticated' or actor_id is null
     or not exists (
       select 1 from auth.users user_row
       where user_row.id = actor_id
         and user_row.email_confirmed_at is not null
     ) then
    raise exception 'Sign in with a verified email address to view your applications'
      using errcode = '42501';
  end if;

  return query
  select application.cycle_id,
         cycle.name,
         cycle.status,
         application.status,
         application.created_at,
         application.updated_at,
         application.interview_at,
         application.interview_details,
         application.resume_path
  from public.recruitment_applications application
  join public.recruitment_cycles cycle on cycle.id = application.cycle_id
  where application.applicant_id = actor_id
  order by application.created_at desc
  limit 20;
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

  perform pg_advisory_xact_lock(hashtext(target_cycle_id::text || ':' || actor_id::text)::bigint);

  if exists (
    select 1
    from public.recruitment_applications application
    where application.cycle_id = target_cycle_id
      and application.applicant_id = actor_id
  ) then
    raise exception 'You have already applied for this recruitment cycle'
      using errcode = '22023';
  end if;

  perform 1
  from public.recruitment_cycles cycle
  where cycle.id = target_cycle_id
    and cycle.status = 'open'
    and cycle.opens_on <= current_date
    and cycle.closes_on >= current_date
  for update;

  if not found then
    raise exception 'Applications are not open for this recruitment cycle'
      using errcode = '22023';
  end if;

  insert into public.recruitment_applications (
    cycle_id, applicant_id, applicant_name, applicant_email, applicant_type,
    student_id, branch, academic_year, semester, phone, github_url, linkedin_url,
    skills, interests, projects, experience, reason_for_joining,
    intended_contribution, resume_path, preferred_team, availability
  ) values (
    target_cycle_id, actor_id, btrim(target_applicant_name), actor_email,
    target_applicant_type, nullif(btrim(target_student_id), ''),
    nullif(btrim(target_branch), ''), nullif(btrim(target_academic_year), ''),
    nullif(btrim(target_semester), ''), btrim(target_phone),
    nullif(btrim(target_github_url), ''), nullif(btrim(target_linkedin_url), ''),
    btrim(target_skills), btrim(target_interests), btrim(target_projects),
    btrim(target_experience), btrim(target_reason_for_joining),
    btrim(target_intended_contribution), nullif(btrim(target_resume_path), ''),
    btrim(target_preferred_team), btrim(target_availability)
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

create or replace function public.create_recruitment_cycle(
  target_name text,
  target_opens_on date,
  target_closes_on date
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  cycle_id uuid;
begin
  if auth.role() is distinct from 'authenticated'
     or (select auth.uid()) is null
     or not public.has_permission('recruitment.manage') then
    raise exception 'Recruitment-management permission is required'
      using errcode = '42501';
  end if;

  if char_length(btrim(coalesce(target_name, ''))) not between 2 and 120
     or target_opens_on is null
     or target_closes_on is null
     or target_opens_on < current_date
     or target_closes_on < target_opens_on then
    raise exception 'Provide a valid cycle name and application date range'
      using errcode = '22023';
  end if;

  insert into public.recruitment_cycles (name, opens_on, closes_on, created_by)
  values (btrim(target_name), target_opens_on, target_closes_on, (select auth.uid()))
  returning id into cycle_id;

  return cycle_id;
end;
$$;

create or replace function public.list_recruitment_cycles()
returns table (
  cycle_id uuid,
  name text,
  opens_on date,
  closes_on date,
  status text,
  application_count bigint,
  created_at timestamptz
)
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.role() is distinct from 'authenticated'
     or (select auth.uid()) is null
     or not public.has_permission('recruitment.manage') then
    raise exception 'Recruitment-management permission is required'
      using errcode = '42501';
  end if;

  update public.recruitment_cycles cycle_row
  set status = 'closed',
      updated_at = now()
  where cycle_row.status = 'open'
    and cycle_row.closes_on < current_date;

  return query
  select cycle.id,
         cycle.name,
         cycle.opens_on,
         cycle.closes_on,
         cycle.status,
         count(application.id),
         cycle.created_at
  from public.recruitment_cycles cycle
  left join public.recruitment_applications application on application.cycle_id = cycle.id
  group by cycle.id
  order by cycle.created_at desc
  limit 50;
end;
$$;

create or replace function public.set_recruitment_cycle_status(
  target_cycle_id uuid,
  target_status text
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  target_cycle public.recruitment_cycles%rowtype;
begin
  if auth.role() is distinct from 'authenticated'
     or (select auth.uid()) is null
     or not public.has_permission('recruitment.manage') then
    raise exception 'Recruitment-management permission is required'
      using errcode = '42501';
  end if;

  if target_status is null or target_status not in ('open', 'closed') then
    raise exception 'Choose open or closed'
      using errcode = '22023';
  end if;

  select *
  into target_cycle
  from public.recruitment_cycles cycle
  where cycle.id = target_cycle_id
  for update;

  if not found then
    raise exception 'Recruitment cycle was not found'
      using errcode = '22023';
  end if;

  if target_status = 'open' then
    if target_cycle.opens_on > current_date or target_cycle.closes_on < current_date then
      raise exception 'The cycle can only be opened within its configured date range'
        using errcode = '22023';
    end if;

    perform pg_advisory_xact_lock(hashtext('recruitment_open_cycle')::bigint);

    if exists (
      select 1
      from public.recruitment_cycles cycle
      where cycle.status = 'open'
        and cycle.id <> target_cycle_id
        and cycle.closes_on >= current_date
    ) then
      raise exception 'Close the current recruitment cycle before opening another'
        using errcode = '22023';
    end if;
  end if;

  update public.recruitment_cycles
  set status = target_status,
      updated_at = now()
  where id = target_cycle_id;

  return true;
end;
$$;

create or replace function public.list_recruitment_reviewers()
returns table (
  user_id uuid,
  email text,
  display_name text,
  can_make_final_decision boolean
)
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.role() is distinct from 'authenticated'
     or (select auth.uid()) is null
     or not public.has_permission('recruitment.manage') then
    raise exception 'Recruitment-management permission is required'
      using errcode = '42501';
  end if;

  return query
  select user_row.id,
         user_row.email,
         profile.display_name,
         public.has_recruitment_permission_for_user(user_row.id)
           and (
             exists (
               select 1
               from public.user_permissions granted
               join public.permissions permission on permission.id = granted.permission_id
               where granted.user_id = user_row.id
                 and permission.key = 'recruitment.decide'
                 and granted.effect = 'grant'
                 and granted.revoked_at is null
             )
             or exists (
               select 1
               from public.leadership_assignments assignment
               join public.role_permissions role_permission on role_permission.role_id = assignment.role_id
               join public.permissions permission on permission.id = role_permission.permission_id
               where assignment.user_id = user_row.id
                 and assignment.revoked_at is null
                 and permission.key = 'recruitment.decide'
             )
           )
           and not exists (
             select 1
             from public.user_permissions denied
             join public.permissions permission on permission.id = denied.permission_id
             where denied.user_id = user_row.id
               and permission.key = 'recruitment.decide'
               and denied.effect = 'deny'
               and denied.revoked_at is null
           )
  from auth.users user_row
  left join public.profiles profile on profile.id = user_row.id
  where user_row.email_confirmed_at is not null
    and public.has_recruitment_permission_for_user(user_row.id)
  order by coalesce(profile.display_name, user_row.email), user_row.email;
end;
$$;

create or replace function public.list_recruitment_applications(target_cycle_id uuid)
returns table (
  application_id uuid,
  applicant_id uuid,
  applicant_name text,
  applicant_email text,
  applicant_type text,
  student_id text,
  branch text,
  academic_year text,
  semester text,
  phone text,
  github_url text,
  linkedin_url text,
  skills text,
  interests text,
  projects text,
  experience text,
  reason_for_joining text,
  intended_contribution text,
  resume_path text,
  preferred_team text,
  availability text,
  status text,
  assigned_reviewer_id uuid,
  assigned_reviewer_name text,
  interview_at timestamptz,
  interview_details text,
  created_at timestamptz,
  evaluations jsonb,
  history jsonb
)
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.role() is distinct from 'authenticated'
     or (select auth.uid()) is null
     or not public.has_permission('recruitment.manage') then
    raise exception 'Recruitment-management permission is required'
      using errcode = '42501';
  end if;

  if not exists (
    select 1 from public.recruitment_cycles cycle where cycle.id = target_cycle_id
  ) then
    raise exception 'Recruitment cycle was not found'
      using errcode = '22023';
  end if;

  return query
  select application.id,
         application.applicant_id,
         application.applicant_name,
         application.applicant_email,
         application.applicant_type,
         application.student_id,
         application.branch,
         application.academic_year,
         application.semester,
         application.phone,
         application.github_url,
         application.linkedin_url,
         application.skills,
         application.interests,
         application.projects,
         application.experience,
         application.reason_for_joining,
         application.intended_contribution,
         application.resume_path,
         application.preferred_team,
         application.availability,
         application.status,
         application.assigned_reviewer_id,
         coalesce(reviewer_profile.display_name, reviewer.email),
         application.interview_at,
         application.interview_details,
         application.created_at,
         coalesce((
           select jsonb_agg(
             jsonb_build_object(
               'reviewer_id', evaluation.reviewer_id,
               'reviewer_name', coalesce(evaluator_profile.display_name, evaluator.email),
               'technical_score', evaluation.technical_score,
               'problem_solving_score', evaluation.problem_solving_score,
               'communication_score', evaluation.communication_score,
               'teamwork_score', evaluation.teamwork_score,
               'initiative_score', evaluation.initiative_score,
               'availability_score', evaluation.availability_score,
               'notes', evaluation.notes,
               'submitted_at', evaluation.submitted_at
             )
             order by evaluation.submitted_at
           )
           from public.recruitment_evaluations evaluation
           join auth.users evaluator on evaluator.id = evaluation.reviewer_id
           left join public.profiles evaluator_profile on evaluator_profile.id = evaluator.id
           where evaluation.application_id = application.id
         ), '[]'::jsonb),
         coalesce((
           select jsonb_agg(
             jsonb_build_object(
               'event_type', history.event_type,
               'from_status', history.from_status,
               'to_status', history.to_status,
               'note', history.note,
               'created_at', history.created_at
             )
             order by history.created_at
           )
           from public.recruitment_application_history history
           where history.application_id = application.id
         ), '[]'::jsonb)
  from public.recruitment_applications application
  left join auth.users reviewer on reviewer.id = application.assigned_reviewer_id
  left join public.profiles reviewer_profile on reviewer_profile.id = reviewer.id
  where application.cycle_id = target_cycle_id
  order by application.created_at;
end;
$$;

create or replace function public.assign_recruitment_reviewer(
  target_application_id uuid,
  target_reviewer_id uuid,
  target_note text default ''
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor_id uuid := (select auth.uid());
  target_application public.recruitment_applications%rowtype;
begin
  if auth.role() is distinct from 'authenticated'
     or actor_id is null
     or not public.has_permission('recruitment.manage') then
    raise exception 'Recruitment-management permission is required'
      using errcode = '42501';
  end if;

  if char_length(coalesce(target_note, '')) > 2000 then
    raise exception 'Reviewer assignment notes must be 2,000 characters or fewer'
      using errcode = '22023';
  end if;

  if target_reviewer_id is not null
     and not public.has_recruitment_permission_for_user(target_reviewer_id) then
    raise exception 'The selected reviewer is not authorized to review applications'
      using errcode = '22023';
  end if;

  select *
  into target_application
  from public.recruitment_applications application
  where application.id = target_application_id
  for update;

  if not found or target_application.status in ('selected', 'rejected') then
    raise exception 'Application was not found or is already final'
      using errcode = '22023';
  end if;

  if target_application.assigned_reviewer_id is not distinct from target_reviewer_id then
    return true;
  end if;

  update public.recruitment_applications
  set assigned_reviewer_id = target_reviewer_id,
      updated_at = now()
  where id = target_application_id;

  insert into public.recruitment_application_history (
    application_id, actor_id, event_type, from_status, to_status, note
  ) values (
    target_application_id, actor_id, 'reviewer_assigned',
    target_application.status, target_application.status, btrim(coalesce(target_note, ''))
  );

  if target_reviewer_id is not null
     and coalesce((
       select preference.in_app_enabled
       from public.notification_preferences preference
       where preference.user_id = target_reviewer_id
         and preference.category = 'recruitment'
     ), true) then
    insert into public.notifications (user_id, category, title, body, href)
    values (
      target_reviewer_id, 'recruitment', 'Application assigned for review',
      'A recruitment application has been assigned to you.',
      '/admin/recruitment'
    );
  end if;

  return true;
end;
$$;

create or replace function public.submit_recruitment_evaluation(
  target_application_id uuid,
  target_technical_score smallint,
  target_problem_solving_score smallint,
  target_communication_score smallint,
  target_teamwork_score smallint,
  target_initiative_score smallint,
  target_availability_score smallint,
  target_notes text default ''
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor_id uuid := (select auth.uid());
  target_application public.recruitment_applications%rowtype;
begin
  if auth.role() is distinct from 'authenticated'
     or actor_id is null
     or not public.has_permission('recruitment.manage') then
    raise exception 'Recruitment-management permission is required'
      using errcode = '42501';
  end if;

  if coalesce(target_technical_score, 0) not between 1 and 5
     or coalesce(target_problem_solving_score, 0) not between 1 and 5
     or coalesce(target_communication_score, 0) not between 1 and 5
     or coalesce(target_teamwork_score, 0) not between 1 and 5
     or coalesce(target_initiative_score, 0) not between 1 and 5
     or coalesce(target_availability_score, 0) not between 1 and 5
     or char_length(coalesce(target_notes, '')) > 2000 then
    raise exception 'Evaluation scores must be between 1 and 5 and notes must be no longer than 2,000 characters'
      using errcode = '22023';
  end if;

  select *
  into target_application
  from public.recruitment_applications application
  where application.id = target_application_id
  for update;

  if not found
     or target_application.assigned_reviewer_id is distinct from actor_id
     or target_application.status not in ('shortlisted', 'interview_scheduled', 'interview_completed') then
    raise exception 'Only the assigned reviewer can evaluate an active shortlisted application'
      using errcode = '42501';
  end if;

  insert into public.recruitment_evaluations (
    application_id, reviewer_id, technical_score, problem_solving_score,
    communication_score, teamwork_score, initiative_score, availability_score, notes
  ) values (
    target_application_id, actor_id, target_technical_score, target_problem_solving_score,
    target_communication_score, target_teamwork_score, target_initiative_score,
    target_availability_score, btrim(coalesce(target_notes, ''))
  )
  on conflict (application_id, reviewer_id) do update
  set technical_score = excluded.technical_score,
      problem_solving_score = excluded.problem_solving_score,
      communication_score = excluded.communication_score,
      teamwork_score = excluded.teamwork_score,
      initiative_score = excluded.initiative_score,
      availability_score = excluded.availability_score,
      notes = excluded.notes,
      submitted_at = now();

  insert into public.recruitment_application_history (
    application_id, actor_id, event_type, from_status, to_status
  ) values (
    target_application_id, actor_id, 'evaluation_submitted',
    target_application.status, target_application.status
  );

  return true;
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
    allowed_transition := target_application.status = 'interview_completed';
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

revoke execute on function public.get_open_recruitment_cycle() from public, anon;
revoke execute on function public.get_my_recruitment_application(uuid) from public, anon;
revoke execute on function public.get_my_recruitment_applications() from public, anon;
revoke execute on function public.submit_recruitment_application(uuid, text, text, text, text, text, text, text, text, text, text, text, text, text, text, text, text, text, text) from public, anon;
revoke execute on function public.create_recruitment_cycle(text, date, date) from public, anon;
revoke execute on function public.list_recruitment_cycles() from public, anon;
revoke execute on function public.set_recruitment_cycle_status(uuid, text) from public, anon;
revoke execute on function public.list_recruitment_reviewers() from public, anon;
revoke execute on function public.list_recruitment_applications(uuid) from public, anon;
revoke execute on function public.assign_recruitment_reviewer(uuid, uuid, text) from public, anon;
revoke execute on function public.submit_recruitment_evaluation(uuid, smallint, smallint, smallint, smallint, smallint, smallint, text) from public, anon;
revoke execute on function public.review_recruitment_application(uuid, text, timestamptz, text, text) from public, anon;

grant execute on function public.get_open_recruitment_cycle() to authenticated;
grant execute on function public.get_my_recruitment_application(uuid) to authenticated;
grant execute on function public.get_my_recruitment_applications() to authenticated;
grant execute on function public.submit_recruitment_application(uuid, text, text, text, text, text, text, text, text, text, text, text, text, text, text, text, text, text, text) to authenticated;
grant execute on function public.create_recruitment_cycle(text, date, date) to authenticated;
grant execute on function public.list_recruitment_cycles() to authenticated;
grant execute on function public.set_recruitment_cycle_status(uuid, text) to authenticated;
grant execute on function public.list_recruitment_reviewers() to authenticated;
grant execute on function public.list_recruitment_applications(uuid) to authenticated;
grant execute on function public.assign_recruitment_reviewer(uuid, uuid, text) to authenticated;
grant execute on function public.submit_recruitment_evaluation(uuid, smallint, smallint, smallint, smallint, smallint, smallint, text) to authenticated;
grant execute on function public.review_recruitment_application(uuid, text, timestamptz, text, text) to authenticated;

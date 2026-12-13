-- #25 remaining scope, part two: configurable application-form questions per
-- cycle, and a transactional interview-scheduling email outbox that mirrors
-- the default-disabled password-security email pattern (no addresses or
-- message payloads are persisted in the outbox).

-- =====================================================================
-- 1. Per-cycle application form fields
-- =====================================================================
create table public.recruitment_form_fields (
  cycle_id uuid not null references public.recruitment_cycles(id) on delete cascade,
  field_key text not null check (field_key ~ '^[a-z][a-z0-9_]{0,39}$'),
  label text not null check (char_length(btrim(label)) between 1 and 120),
  field_type text not null check (field_type in ('text', 'textarea')),
  required boolean not null default false,
  position integer not null check (position between 1 and 20),
  primary key (cycle_id, field_key),
  unique (cycle_id, position)
);
alter table public.recruitment_form_fields enable row level security;
revoke all on public.recruitment_form_fields from public, anon, authenticated;
grant select on public.recruitment_form_fields to authenticated;
grant select, insert, update, delete on public.recruitment_form_fields to service_role;

create policy recruitment_form_fields_manage_select on public.recruitment_form_fields
  for select to authenticated
  using (
    public.has_permission('recruitment.manage')
    or exists (
      select 1 from public.recruitment_applications application
      where application.cycle_id = recruitment_form_fields.cycle_id
        and application.assigned_reviewer_id = (select auth.uid())
    )
  );

-- 2. Applicant answers to the configured questions.
alter table public.recruitment_applications
  add column custom_answers jsonb not null default '{}'::jsonb,
  add constraint recruitment_applications_custom_answers_shape check (
    jsonb_typeof(custom_answers) = 'object'
  );

-- 3. The configured questions for a cycle (empty when none are configured).
create or replace function public.get_recruitment_form_fields(p_cycle_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    (
      select jsonb_agg(
        jsonb_build_object(
          'field_key', field_row.field_key,
          'label', field_row.label,
          'field_type', field_row.field_type,
          'required', field_row.required,
          'position', field_row.position
        )
        order by field_row.position
      )
      from public.recruitment_form_fields field_row
      where field_row.cycle_id = p_cycle_id
    ),
    '[]'::jsonb
  );
$$;

revoke execute on function public.get_recruitment_form_fields(uuid) from public, anon;
grant execute on function public.get_recruitment_form_fields(uuid) to authenticated, service_role;

-- 4. Form configuration: replaces the cycle's custom questions atomically.
-- An empty list clears the custom questions.
create or replace function public.replace_recruitment_form_fields(
  p_cycle_id uuid,
  p_fields jsonb
)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count integer := 0;
  v_field record;
begin
  if (select auth.uid()) is null
     or not public.has_permission('recruitment.manage') then
    raise exception 'Recruitment-management permission is required'
      using errcode = '42501';
  end if;

  if not exists (select 1 from public.recruitment_cycles cycle where cycle.id = p_cycle_id) then
    raise exception 'Recruitment cycle was not found'
      using errcode = '22023';
  end if;

  if jsonb_typeof(p_fields) <> 'array'
     or jsonb_array_length(p_fields) > 20 then
    raise exception 'A form can define at most 20 custom fields'
      using errcode = '22023';
  end if;

  for v_field in
    select
      entry ->> 'field_key' as field_key,
      btrim(entry ->> 'label') as label,
      entry ->> 'field_type' as field_type,
      coalesce((entry ->> 'required')::boolean, false) as required,
      (entry ->> 'position')::integer as position
    from jsonb_array_elements(p_fields) entry
  loop
    if v_field.field_key is null
       or v_field.field_key !~ '^[a-z][a-z0-9_]{0,39}$' then
      raise exception 'Form field keys must be lowercase identifiers'
        using errcode = '22023';
    end if;
    if v_field.label is null
       or char_length(v_field.label) not between 1 and 120 then
      raise exception 'Form field labels must be between 1 and 120 characters'
        using errcode = '22023';
    end if;
    if v_field.field_type is null
       or v_field.field_type not in ('text', 'textarea') then
      raise exception 'Form field types must be text or textarea'
        using errcode = '22023';
    end if;
    if v_field.position is null
       or v_field.position not between 1 and 20 then
      raise exception 'Form field positions must be between 1 and 20'
        using errcode = '22023';
    end if;
    v_count := v_count + 1;
  end loop;

  if exists (
    select 1
    from jsonb_array_elements(p_fields) entry
    group by entry ->> 'field_key'
    having count(*) > 1
  ) or exists (
    select 1
    from jsonb_array_elements(p_fields) entry
    group by (entry ->> 'position')::integer
    having count(*) > 1
  ) then
    raise exception 'Form field keys and positions must be unique'
      using errcode = '22023';
  end if;

  delete from public.recruitment_form_fields where cycle_id = p_cycle_id;

  insert into public.recruitment_form_fields (cycle_id, field_key, label, field_type, required, position)
  select
    p_cycle_id,
    entry ->> 'field_key',
    btrim(entry ->> 'label'),
    entry ->> 'field_type',
    coalesce((entry ->> 'required')::boolean, false),
    (entry ->> 'position')::integer
  from jsonb_array_elements(p_fields) entry;

  return v_count;
end;
$$;

revoke execute on function public.replace_recruitment_form_fields(uuid, jsonb) from public, anon;
grant execute on function public.replace_recruitment_form_fields(uuid, jsonb) to authenticated, service_role;

-- 5. Application submission validates and stores the configured answers.
drop function public.submit_recruitment_application(uuid, text, text, text, text, text, text, text, text, text, text, text, text, text, text, text, text, text, text);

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
  target_availability text,
  target_custom_answers jsonb default '{}'::jsonb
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
  v_form_fields jsonb;
  v_field record;
  v_value text;
  v_limit integer;
  v_custom jsonb := '{}'::jsonb;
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

  if jsonb_typeof(coalesce(target_custom_answers, '{}'::jsonb)) <> 'object' then
    raise exception 'Custom answers must use the configured application questions'
      using errcode = '22023';
  end if;

  v_form_fields := public.get_recruitment_form_fields(target_cycle_id);

  if exists (
    select 1
    from jsonb_object_keys(coalesce(target_custom_answers, '{}'::jsonb)) answer_key
    where not exists (
      select 1
      from jsonb_array_elements(v_form_fields) field_row
      where field_row ->> 'field_key' = answer_key
    )
  ) then
    raise exception 'Custom answers must use the configured application questions'
      using errcode = '22023';
  end if;

  for v_field in
    select
      field_row ->> 'field_key' as field_key,
      field_row ->> 'field_type' as field_type,
      coalesce((field_row ->> 'required')::boolean, false) as required
    from jsonb_array_elements(v_form_fields) field_row
  loop
    if jsonb_typeof(coalesce(target_custom_answers -> v_field.field_key, '""'::jsonb)) <> 'string' then
      raise exception 'Custom application answers must be text within the allowed length'
        using errcode = '22023';
    end if;
    v_value := coalesce(target_custom_answers ->> v_field.field_key, '');
    v_limit := case when v_field.field_type = 'textarea' then 2000 else 300 end;
    if char_length(v_value) > v_limit then
      raise exception 'Custom application answers must be text within the allowed length'
        using errcode = '22023';
    end if;
    if v_field.required and nullif(btrim(v_value), '') is null then
      raise exception 'Answer every required custom application question'
        using errcode = '22023';
    end if;
    v_custom := v_custom || jsonb_build_object(v_field.field_key, btrim(v_value));
  end loop;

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
    intended_contribution, resume_path, preferred_team, availability,
    custom_answers, created_at, updated_at
  ) values (
    target_cycle_id, actor_id, btrim(target_applicant_name), actor_email,
    target_applicant_type, nullif(btrim(target_student_id), ''),
    nullif(btrim(target_branch), ''), nullif(btrim(target_academic_year), ''),
    nullif(btrim(target_semester), ''), btrim(target_phone),
    nullif(btrim(target_github_url), ''), nullif(btrim(target_linkedin_url), ''),
    btrim(target_skills), btrim(target_interests), btrim(target_projects),
    btrim(target_experience), btrim(target_reason_for_joining),
    btrim(target_intended_contribution), nullif(btrim(target_resume_path), ''),
    btrim(target_preferred_team), btrim(target_availability),
    v_custom, clock_timestamp(), clock_timestamp()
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

revoke execute on function public.submit_recruitment_application(uuid, text, text, text, text, text, text, text, text, text, text, text, text, text, text, text, text, text, text, jsonb) from public, anon;
grant execute on function public.submit_recruitment_application(uuid, text, text, text, text, text, text, text, text, text, text, text, text, text, text, text, text, text, text, jsonb) to authenticated, service_role;

-- 6. The application listing surfaces the custom answers alongside the
-- evaluations and history.
drop function public.list_recruitment_applications(uuid);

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
  custom_answers jsonb,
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
         application.custom_answers,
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
               'scores', evaluation.scores,
               'recommendation', evaluation.recommendation,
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
             order by history.created_at, history.id
           )
           from public.recruitment_application_history history
           where history.application_id = application.id
         ), '[]'::jsonb)
  from public.recruitment_applications application
  left join auth.users reviewer on reviewer.id = application.assigned_reviewer_id
  left join public.profiles reviewer_profile on reviewer_profile.id = application.assigned_reviewer_id
  where application.cycle_id = target_cycle_id
  order by application.created_at, application.id;
end;
$$;

revoke execute on function public.list_recruitment_applications(uuid) from public, anon;
grant execute on function public.list_recruitment_applications(uuid) to authenticated, service_role;

-- =====================================================================
-- 7. Interview-scheduling email outbox (mirrors the password-security
-- email pattern: default-disabled settings, leased delivery attempts with
-- keyed payload fingerprints, and no addresses stored in the outbox).
-- =====================================================================
create table public.recruitment_interview_email_settings (
  singleton boolean primary key default true check (singleton),
  collection_enabled boolean not null default false
);
insert into public.recruitment_interview_email_settings(singleton) values (true);
alter table public.recruitment_interview_email_settings enable row level security;
revoke all on public.recruitment_interview_email_settings from public, anon, authenticated, service_role;
grant select, update (collection_enabled) on public.recruitment_interview_email_settings to service_role;

create table public.recruitment_interview_email_outbox (
  id uuid primary key default gen_random_uuid(),
  source_event_id bigint not null unique,
  application_id uuid not null references public.recruitment_applications(id) on delete cascade,
  applicant_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default clock_timestamp(),
  state text not null default 'pending' check (state in ('pending', 'leased', 'accepted', 'failed')),
  attempts integer not null default 0 check (attempts >= 0),
  next_attempt_at timestamptz not null default clock_timestamp(),
  lease_token uuid,
  lease_until timestamptz,
  accepted_at timestamptz,
  first_attempt_at timestamptz,
  payload_fingerprint text check (payload_fingerprint is null or payload_fingerprint ~ '^[0-9a-f]{64}$'),
  send_generation integer not null default 0 check (send_generation >= 0),
  failure_code text check (failure_code is null or failure_code in ('unavailable_recipient', 'provider_failure', 'retry_window_expired', 'payload_changed'))
);
create index recruitment_interview_email_due_idx on public.recruitment_interview_email_outbox (next_attempt_at, created_at) where state in ('pending', 'leased');
create index recruitment_interview_email_applicant_idx on public.recruitment_interview_email_outbox (applicant_id);
alter table public.recruitment_interview_email_outbox enable row level security;
revoke all on public.recruitment_interview_email_outbox from public, anon, authenticated, service_role;

-- Queue one job per scheduled interview, keyed to the history event for
-- idempotency. Disabled collection queues nothing.
create function public.queue_recruitment_interview_email() returns trigger
language plpgsql security definer set search_path = '' as $$
declare application_row public.recruitment_applications%rowtype;
begin
  perform 1 from public.recruitment_interview_email_settings s where s.singleton and s.collection_enabled for share;
  if not found then return new; end if;
  select * into application_row from public.recruitment_applications application
    where application.id = new.application_id;
  if not found
     or application_row.status is distinct from 'interview_scheduled'
     or application_row.applicant_id is null then
    return new;
  end if;
  perform 1 from public.profiles p where p.id = application_row.applicant_id and p.account_status <> 'deleted' for share;
  if not found then return new; end if;
  insert into public.recruitment_interview_email_outbox (source_event_id, application_id, applicant_id)
  values (new.id, application_row.id, application_row.applicant_id)
  on conflict (source_event_id) do nothing;
  return new;
end;
$$;
revoke all on function public.queue_recruitment_interview_email() from public, anon, authenticated;
create trigger queue_recruitment_interview_email after insert on public.recruitment_application_history
for each row when (new.event_type = 'status_changed' and new.to_status = 'interview_scheduled')
execute function public.queue_recruitment_interview_email();

create function public.purge_recruitment_interview_emails() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.recruitment_interview_email_outbox where applicant_id = new.id;
  return new;
end;
$$;
revoke all on function public.purge_recruitment_interview_emails() from public, anon, authenticated;
create trigger purge_recruitment_interview_emails_on_deletion after update of account_status on public.profiles
for each row when (new.account_status = 'deleted' and old.account_status is distinct from new.account_status)
execute function public.purge_recruitment_interview_emails();

create function public.pause_recruitment_interview_email_leases() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if not new.collection_enabled then
    update public.recruitment_interview_email_outbox set state = 'pending', lease_token = null, lease_until = null,
      next_attempt_at = clock_timestamp() where state = 'leased';
  end if;
  return new;
end;
$$;
revoke all on function public.pause_recruitment_interview_email_leases() from public, anon, authenticated;
create trigger pause_recruitment_interview_email_leases after update of collection_enabled on public.recruitment_interview_email_settings
for each row execute function public.pause_recruitment_interview_email_leases();

-- Lease a bounded batch; a crashed worker leaves rows retryable after expiry.
create function public.claim_recruitment_interview_emails()
returns table (job_id uuid, token uuid)
language plpgsql security definer set search_path = '' as $$
begin
  if auth.role() is distinct from 'service_role' then raise exception 'Service role required' using errcode = '42501'; end if;
  perform 1 from public.recruitment_interview_email_settings s where s.singleton and s.collection_enabled for share;
  if not found then raise exception 'Interview email collection is disabled' using errcode = '55000'; end if;
  update public.recruitment_interview_email_outbox o set state = 'failed', failure_code = 'provider_failure', lease_token = null, lease_until = null
  where o.id in (select q.id from public.recruitment_interview_email_outbox q
    where q.attempts >= 10 and (q.state = 'pending' or (q.state = 'leased' and q.lease_until <= clock_timestamp()))
    order by q.created_at for update skip locked limit 100);
  delete from public.recruitment_interview_email_outbox o where o.id in (
    select q.id from public.recruitment_interview_email_outbox q
    where q.state = 'accepted' and q.accepted_at < clock_timestamp() - interval '90 days'
    order by q.accepted_at limit 500
  );
  return query
    with candidates as (
      select o.id from public.recruitment_interview_email_outbox o
      where o.attempts < 10 and ((o.state = 'pending' and o.next_attempt_at <= clock_timestamp())
         or (o.state = 'leased' and o.lease_until <= clock_timestamp()))
      order by o.created_at, o.id for update skip locked limit 10
    ), leased as (
      update public.recruitment_interview_email_outbox o
      set state = 'leased', lease_token = gen_random_uuid(), lease_until = clock_timestamp() + interval '2 minutes', attempts = o.attempts + 1
      from candidates c where o.id = c.id returning o.id, o.lease_token
    ) select l.id, l.lease_token from leased l;
end;
$$;

-- The worker must prepare the recipient and interview details again
-- immediately before sending; nothing address-like is persisted.
create function public.prepare_recruitment_interview_recipient(target_job uuid, target_token uuid)
returns table (recipient_email text, interview_at timestamptz, interview_details text)
language plpgsql security definer set search_path = '' as $$
begin
  if auth.role() is distinct from 'service_role' then raise exception 'Service role required' using errcode = '42501'; end if;
  return query select application.applicant_email::text, application.interview_at, application.interview_details
    from public.recruitment_interview_email_outbox o
    join public.recruitment_interview_email_settings s on s.singleton and s.collection_enabled
    join public.recruitment_applications application on application.id = o.application_id
    join public.profiles p on p.id = o.applicant_id
    where o.id = target_job and o.state = 'leased' and o.lease_token = target_token
      and o.lease_until > clock_timestamp() and p.account_status <> 'deleted'
      and application.status = 'interview_scheduled'
      and nullif(btrim(application.applicant_email), '') is not null;
end;
$$;

create function public.begin_recruitment_interview_email_attempt(target_job uuid, target_token uuid, fingerprint text)
returns table (result text, generation integer)
language plpgsql security definer set search_path = '' as $$
declare item public.recruitment_interview_email_outbox%rowtype;
begin
  if auth.role() is distinct from 'service_role' then raise exception 'Service role required' using errcode = '42501'; end if;
  if fingerprint is null or fingerprint !~ '^[0-9a-f]{64}$' then raise exception 'Invalid fingerprint' using errcode = '22023'; end if;
  perform 1 from public.recruitment_interview_email_settings s where s.singleton and s.collection_enabled for share;
  if not found then return query select 'stale'::text, null::integer; return; end if;
  select * into item from public.recruitment_interview_email_outbox o
  where o.id = target_job and o.state = 'leased' and o.lease_token = target_token and o.lease_until > clock_timestamp() for update;
  if not found then return query select 'stale'::text, null::integer; return; end if;
  if item.first_attempt_at is not null and item.first_attempt_at <= clock_timestamp() - interval '23 hours' then
    update public.recruitment_interview_email_outbox set state = 'failed', failure_code = 'retry_window_expired', lease_token = null, lease_until = null where id = item.id;
    return query select 'needs_review'::text, item.send_generation; return;
  end if;
  if item.payload_fingerprint is not null and item.payload_fingerprint <> fingerprint then
    update public.recruitment_interview_email_outbox set state = 'failed', failure_code = 'payload_changed', lease_token = null, lease_until = null where id = item.id;
    return query select 'needs_review'::text, item.send_generation; return;
  end if;
  update public.recruitment_interview_email_outbox set first_attempt_at = coalesce(first_attempt_at, clock_timestamp()), payload_fingerprint = coalesce(payload_fingerprint, fingerprint) where id = item.id;
  return query select 'ready'::text, item.send_generation;
end;
$$;
revoke all on function public.begin_recruitment_interview_email_attempt(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.begin_recruitment_interview_email_attempt(uuid, uuid, text) to service_role;

create function public.retry_failed_recruitment_interview_email(target_job uuid, acknowledge_possible_duplicate boolean)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  if auth.role() is distinct from 'service_role' then raise exception 'Service role required' using errcode = '42501'; end if;
  if acknowledge_possible_duplicate is distinct from true then raise exception 'Duplicate delivery risk must be acknowledged' using errcode = '22023'; end if;
  update public.recruitment_interview_email_outbox set state = 'pending', attempts = 0, next_attempt_at = clock_timestamp(),
    lease_token = null, lease_until = null, failure_code = null, first_attempt_at = null, payload_fingerprint = null,
    send_generation = send_generation + 1
  where id = target_job and state = 'failed';
  if not found then return false; end if;
  insert into public.audit_logs(action, target_type, target_id, metadata)
  values ('recruitment_interview_email.retry_requested', 'recruitment_interview_email_job', target_job::text, '{"duplicate_risk_acknowledged":true}'::jsonb);
  return true;
end;
$$;
revoke all on function public.retry_failed_recruitment_interview_email(uuid, boolean) from public, anon, authenticated;
grant execute on function public.retry_failed_recruitment_interview_email(uuid, boolean) to service_role;

create function public.finish_recruitment_interview_email(target_job uuid, target_token uuid, accepted boolean, failure text default null)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  if auth.role() is distinct from 'service_role' then raise exception 'Service role required' using errcode = '42501'; end if;
  if accepted is null or (not accepted and (failure is null or failure not in ('unavailable_recipient', 'provider_failure'))) then
    raise exception 'Invalid outcome' using errcode = '22023'; end if;
  update public.recruitment_interview_email_outbox o set
    state = case when accepted then 'accepted' when o.attempts >= 10 then 'failed' else 'pending' end,
    accepted_at = case when accepted then clock_timestamp() else null end,
    failure_code = case when accepted then null else failure end,
    next_attempt_at = case when accepted then o.next_attempt_at else clock_timestamp() + make_interval(secs => least(21600, 60 * power(2, least(o.attempts - 1, 9))::integer)) end,
    lease_token = null, lease_until = null
  where o.id = target_job and o.state = 'leased' and o.lease_token = target_token and o.lease_until > clock_timestamp()
    and (not accepted or o.first_attempt_at is not null);
  return found;
end;
$$;
revoke all on function public.claim_recruitment_interview_emails() from public, anon, authenticated;
revoke all on function public.prepare_recruitment_interview_recipient(uuid, uuid) from public, anon, authenticated;
revoke all on function public.finish_recruitment_interview_email(uuid, uuid, boolean, text) from public, anon, authenticated;
grant execute on function public.claim_recruitment_interview_emails() to service_role;
grant execute on function public.prepare_recruitment_interview_recipient(uuid, uuid) to service_role;
grant execute on function public.finish_recruitment_interview_email(uuid, uuid, boolean, text) to service_role;

create function public.recruitment_interview_email_health()
returns table (failed_count bigint, overdue_count bigint)
language plpgsql security definer set search_path = '' as $$
begin
  if auth.role() is distinct from 'service_role' then raise exception 'Service role required' using errcode = '42501'; end if;
  return query select count(*) filter (where o.state = 'failed'),
    count(*) filter (where o.state in ('pending', 'leased') and o.created_at < clock_timestamp() - interval '15 minutes')
    from public.recruitment_interview_email_outbox o;
end;
$$;
revoke all on function public.recruitment_interview_email_health() from public, anon, authenticated;
grant execute on function public.recruitment_interview_email_health() to service_role;

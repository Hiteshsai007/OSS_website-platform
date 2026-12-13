-- Configurable recruitment evaluation rubrics (issue #25 remaining scope):
-- per-cycle rubric dimensions replacing the fixed six-dimension schema, an
-- explicit reviewer recommendation, and an aggregate ranking view. Cycles
-- without a configured rubric keep the six built-in default dimensions, so
-- existing cycles and evaluations behave exactly as before.

-- 1. Per-cycle rubric dimensions.
create table public.recruitment_rubric_dimensions (
  id uuid primary key default gen_random_uuid(),
  cycle_id uuid not null references public.recruitment_cycles(id) on delete cascade,
  dimension_key text not null check (dimension_key ~ '^[a-z][a-z0-9_]{0,39}$'),
  label text not null check (char_length(btrim(label)) between 1 and 120),
  position integer not null check (position between 1 and 20),
  created_at timestamptz not null default now(),
  unique (cycle_id, dimension_key),
  unique (cycle_id, position)
);

alter table public.recruitment_rubric_dimensions enable row level security;

create policy recruitment_rubric_dimensions_manager_read
on public.recruitment_rubric_dimensions for select
to authenticated
using (public.has_permission('recruitment.manage'));

revoke all on public.recruitment_rubric_dimensions from public, anon, authenticated;
grant select on public.recruitment_rubric_dimensions to authenticated;
grant select, insert, update, delete on public.recruitment_rubric_dimensions to service_role;

-- 2. Evaluation storage: scores keyed by rubric dimension plus an explicit
-- recommendation. The six legacy score columns stay for old rows and are
-- bridged from the default rubric keys on write.
alter table public.recruitment_evaluations
  alter column technical_score drop not null,
  alter column problem_solving_score drop not null,
  alter column communication_score drop not null,
  alter column teamwork_score drop not null,
  alter column initiative_score drop not null,
  alter column availability_score drop not null;

alter table public.recruitment_evaluations
  add column scores jsonb not null default '{}'::jsonb,
  add column recommendation text,
  add constraint recruitment_evaluations_scores_shape check (
    jsonb_typeof(scores) = 'object'
  ),
  add constraint recruitment_evaluations_recommendation_check check (
    recommendation is null
    or recommendation in ('strongly_recommended', 'recommended', 'neutral', 'not_recommended')
  );

-- 3. Effective rubric for a cycle: configured dimensions, else the built-in
-- defaults whose keys bridge to the legacy score columns.
create or replace function public.get_recruitment_rubric(p_cycle_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when exists (
      select 1 from public.recruitment_rubric_dimensions dimension
      where dimension.cycle_id = p_cycle_id
    ) then (
      select jsonb_agg(
        jsonb_build_object(
          'dimension_key', dimension.dimension_key,
          'label', dimension.label,
          'position', dimension.position
        )
        order by dimension.position
      )
      from public.recruitment_rubric_dimensions dimension
      where dimension.cycle_id = p_cycle_id
    )
    else '[
      {"dimension_key": "technical", "label": "Technical knowledge", "position": 1},
      {"dimension_key": "problem_solving", "label": "Problem-solving", "position": 2},
      {"dimension_key": "communication", "label": "Communication", "position": 3},
      {"dimension_key": "teamwork", "label": "Teamwork", "position": 4},
      {"dimension_key": "initiative", "label": "Initiative and learning", "position": 5},
      {"dimension_key": "availability", "label": "Availability", "position": 6}
    ]'::jsonb
  end;
$$;

revoke execute on function public.get_recruitment_rubric(uuid) from public, anon;
grant execute on function public.get_recruitment_rubric(uuid) to authenticated, service_role;

-- 4. Organizer rubric configuration: replaces the cycle's rubric atomically.
create or replace function public.replace_recruitment_rubric(
  p_cycle_id uuid,
  p_dimensions jsonb
)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count integer := 0;
  v_dimension record;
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

  if jsonb_typeof(p_dimensions) <> 'array'
     or jsonb_array_length(p_dimensions) < 1
     or jsonb_array_length(p_dimensions) > 20 then
    raise exception 'A rubric needs between 1 and 20 dimensions'
      using errcode = '22023';
  end if;

  for v_dimension in
    select
      entry ->> 'dimension_key' as dimension_key,
      btrim(entry ->> 'label') as label,
      (entry ->> 'position')::integer as position
    from jsonb_array_elements(p_dimensions) entry
  loop
    if v_dimension.dimension_key is null
       or v_dimension.dimension_key !~ '^[a-z][a-z0-9_]{0,39}$' then
      raise exception 'Rubric dimension keys must be lowercase identifiers'
        using errcode = '22023';
    end if;
    if v_dimension.label is null
       or char_length(v_dimension.label) not between 1 and 120 then
      raise exception 'Rubric dimension labels must be between 1 and 120 characters'
        using errcode = '22023';
    end if;
    if v_dimension.position is null
       or v_dimension.position not between 1 and 20 then
      raise exception 'Rubric dimension positions must be between 1 and 20'
        using errcode = '22023';
    end if;
    v_count := v_count + 1;
  end loop;

  if exists (
    select 1
    from jsonb_array_elements(p_dimensions) entry
    group by entry ->> 'dimension_key'
    having count(*) > 1
  ) or exists (
    select 1
    from jsonb_array_elements(p_dimensions) entry
    group by (entry ->> 'position')::integer
    having count(*) > 1
  ) then
    raise exception 'Rubric dimension keys and positions must be unique'
      using errcode = '22023';
  end if;

  delete from public.recruitment_rubric_dimensions where cycle_id = p_cycle_id;

  insert into public.recruitment_rubric_dimensions (cycle_id, dimension_key, label, position)
  select
    p_cycle_id,
    entry ->> 'dimension_key',
    btrim(entry ->> 'label'),
    (entry ->> 'position')::integer
  from jsonb_array_elements(p_dimensions) entry;

  return v_count;
end;
$$;

revoke execute on function public.replace_recruitment_rubric(uuid, jsonb) from public, anon;
grant execute on function public.replace_recruitment_rubric(uuid, jsonb) to authenticated, service_role;

-- 5. Evaluation submission against the effective rubric, with an explicit
-- recommendation. Replaces the fixed six-parameter function.
drop function public.submit_recruitment_evaluation(uuid, smallint, smallint, smallint, smallint, smallint, smallint, text);

create or replace function public.submit_recruitment_evaluation(
  target_application_id uuid,
  p_scores jsonb,
  p_recommendation text default null,
  p_notes text default ''
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor_id uuid := (select auth.uid());
  target_application public.recruitment_applications%rowtype;
  v_rubric jsonb;
  v_dimension record;
begin
  if auth.role() is distinct from 'authenticated'
     or actor_id is null
     or not public.has_permission('recruitment.manage') then
    raise exception 'Recruitment-management permission is required'
      using errcode = '42501';
  end if;

  if jsonb_typeof(p_scores) <> 'object'
     or p_scores = '{}'::jsonb then
    raise exception 'Score every rubric dimension before submitting the evaluation'
      using errcode = '22023';
  end if;

  if char_length(coalesce(p_notes, '')) > 2000 then
    raise exception 'Evaluation scores must be between 1 and 5 and notes must be no longer than 2,000 characters'
      using errcode = '22023';
  end if;

  if p_recommendation is not null
     and p_recommendation not in ('strongly_recommended', 'recommended', 'neutral', 'not_recommended') then
    raise exception 'Choose a supported recommendation'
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

  v_rubric := public.get_recruitment_rubric(target_application.cycle_id);

  if exists (
    select 1
    from jsonb_object_keys(p_scores) score_key
    where not exists (
      select 1
      from jsonb_array_elements(v_rubric) dimension
      where dimension ->> 'dimension_key' = score_key
    )
  ) then
    raise exception 'Scores must use the configured rubric dimensions'
      using errcode = '22023';
  end if;

  if exists (
    select 1
    from jsonb_array_elements(v_rubric) dimension
    where not (p_scores ? (dimension ->> 'dimension_key'))
  ) then
    raise exception 'Score every rubric dimension before submitting the evaluation'
      using errcode = '22023';
  end if;

  if exists (
    select 1
    from jsonb_each(p_scores) score
    where not (
      jsonb_typeof(score.value) = 'number'
      and (score.value #>> '{}')::numeric in (1, 2, 3, 4, 5)
    )
  ) then
    raise exception 'Evaluation scores must be between 1 and 5 and notes must be no longer than 2,000 characters'
      using errcode = '22023';
  end if;

  insert into public.recruitment_evaluations (
    application_id, reviewer_id, scores, recommendation, notes,
    technical_score, problem_solving_score, communication_score,
    teamwork_score, initiative_score, availability_score
  ) values (
    target_application_id,
    actor_id,
    p_scores,
    p_recommendation,
    btrim(coalesce(p_notes, '')),
    (p_scores ->> 'technical')::smallint,
    (p_scores ->> 'problem_solving')::smallint,
    (p_scores ->> 'communication')::smallint,
    (p_scores ->> 'teamwork')::smallint,
    (p_scores ->> 'initiative')::smallint,
    (p_scores ->> 'availability')::smallint
  )
  on conflict (application_id, reviewer_id) do update
  set scores = excluded.scores,
      recommendation = excluded.recommendation,
      notes = excluded.notes,
      technical_score = excluded.technical_score,
      problem_solving_score = excluded.problem_solving_score,
      communication_score = excluded.communication_score,
      teamwork_score = excluded.teamwork_score,
      initiative_score = excluded.initiative_score,
      availability_score = excluded.availability_score,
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

revoke execute on function public.submit_recruitment_evaluation(uuid, jsonb, text, text) from public, anon;
grant execute on function public.submit_recruitment_evaluation(uuid, jsonb, text, text) to authenticated, service_role;

-- 6. Aggregate ranking: per-application average score across reviewers plus
-- recommendation counts, ordered by score then name.
create or replace function public.rank_recruitment_applications(p_cycle_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_result jsonb;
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

  with reviewer_scores as (
    select
      evaluation.application_id,
      evaluation.reviewer_id,
      case
        when evaluation.scores <> '{}'::jsonb then (
          select avg((score.value #>> '{}')::numeric)
          from jsonb_each(evaluation.scores) score
        )
        else (
          select avg(score_value)
          from (values
            (evaluation.technical_score::numeric),
            (evaluation.problem_solving_score::numeric),
            (evaluation.communication_score::numeric),
            (evaluation.teamwork_score::numeric),
            (evaluation.initiative_score::numeric),
            (evaluation.availability_score::numeric)
          ) legacy_scores(score_value)
          where score_value is not null
        )
      end as reviewer_average
    from public.recruitment_evaluations evaluation
    where evaluation.application_id in (
      select application.id
      from public.recruitment_applications application
      where application.cycle_id = p_cycle_id
    )
  ),
  ranked as (
    select
      application.id as application_id,
      application.applicant_name,
      application.status,
      round(avg(reviewer_scores.reviewer_average), 2) as average_score,
      count(reviewer_scores.reviewer_id)::integer as evaluation_count,
      (
        select coalesce(
          jsonb_object_agg(explicit_recommendation.recommendation, explicit_recommendation.count),
          '{}'::jsonb
        )
        from (
          select evaluation.recommendation, count(*)::integer as count
          from public.recruitment_evaluations evaluation
          where evaluation.application_id = application.id
            and evaluation.recommendation is not null
          group by evaluation.recommendation
        ) explicit_recommendation
      ) as recommendations
    from public.recruitment_applications application
    left join reviewer_scores on reviewer_scores.application_id = application.id
    where application.cycle_id = p_cycle_id
    group by application.id, application.applicant_name, application.status
  )
  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'application_id', ranked.application_id,
        'applicant_name', ranked.applicant_name,
        'status', ranked.status,
        'average_score', ranked.average_score,
        'evaluation_count', ranked.evaluation_count,
        'recommendations', ranked.recommendations
      )
      order by ranked.average_score desc nulls last, ranked.applicant_name
    ),
    '[]'::jsonb
  )
  into v_result
  from ranked;

  return v_result;
end;
$$;

revoke execute on function public.rank_recruitment_applications(uuid) from public, anon;
grant execute on function public.rank_recruitment_applications(uuid) to authenticated, service_role;

-- 7. The application listing surfaces scores and recommendation alongside
-- the legacy score fields (which stay populated for default-rubric writes).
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

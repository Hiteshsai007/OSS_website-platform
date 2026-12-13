-- Certificate eligibility conditions (issue #23 remaining scope):
-- three additional conditions grounded in tracked data — participation
-- duration (organizer-recorded check-in/check-out window vs a minimum-minutes
-- threshold), feedback submission (an identified event feedback submission),
-- and assessment completion (organizer-verified required work) — plus a
-- single eligibility report that lists EVERY unmet condition at once. The
-- report powers the admin pre-check, the participant-facing pre-check and the
-- issuance guard, so all three explain participants identically.

-- 1. Participation tracking on registrations.
alter table public.event_registrations
  add column checked_in_at timestamptz,
  add column checked_out_at timestamptz,
  add column assessment_verified_at timestamptz,
  add column assessment_verified_by uuid references auth.users(id) on delete set null;

alter table public.event_registrations
  add constraint event_registrations_participation_window_check check (
    (checked_in_at is null and checked_out_at is null)
    or (
      checked_in_at is not null
      and (checked_out_at is null or checked_out_at >= checked_in_at)
    )
  );

-- 2. Widen template eligibility configuration.
alter table public.certificate_templates
  drop constraint if exists certificate_templates_eligibility_conditions_check;

alter table public.certificate_templates
  add constraint certificate_templates_eligibility_conditions_check check (
    cardinality(eligibility_conditions) between 1 and 5
    and eligibility_conditions <@ array[
      'attendance', 'registration_approval', 'feedback_submission',
      'participation_duration', 'assessment_completion'
    ]::text[]
  ),
  add column eligibility_parameters jsonb not null default '{}'::jsonb,
  add constraint certificate_templates_eligibility_parameters_check check (
    jsonb_typeof(eligibility_parameters) = 'object'
    and eligibility_parameters - 'min_attended_minutes' = '{}'::jsonb
    and (
      not (eligibility_parameters ? 'min_attended_minutes')
      or (
        jsonb_typeof(eligibility_parameters -> 'min_attended_minutes') = 'number'
        and (eligibility_parameters ->> 'min_attended_minutes')::numeric >= 0
        and (eligibility_parameters ->> 'min_attended_minutes')::numeric <= 10080
        and (eligibility_parameters ->> 'min_attended_minutes')::numeric
            = trunc((eligibility_parameters ->> 'min_attended_minutes')::numeric)
      )
    )
  );

-- 3. Eligibility evaluation shared by issuance, the admin pre-check and the
-- participant-facing pre-check. Ordered rows; each carries a user-facing
-- message for its current state. Unmet-condition messages are the exact
-- wording issuance raises.
create or replace function public.internal_certificate_eligibility(
  p_event_id uuid,
  p_registration_id uuid
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_registration public.event_registrations%rowtype;
  v_event public.events%rowtype;
  v_template public.certificate_templates%rowtype;
  v_checks jsonb := '[]'::jsonb;
  v_min_minutes numeric;
  v_attended_minutes numeric;
  v_attendee_name text;
begin
  select * into v_registration
  from public.event_registrations
  where id = p_registration_id
    and event_id = p_event_id;

  if not found then
    raise exception 'Event registration was not found'
      using errcode = '22023';
  end if;

  select * into v_event
  from public.events
  where id = p_event_id;

  if not found then
    raise exception 'Event was not found'
      using errcode = '22023';
  end if;

  select * into v_template
  from public.certificate_templates
  where event_id = p_event_id;

  select display_name into v_attendee_name
  from public.profiles
  where id = v_registration.user_id;

  v_checks := v_checks || jsonb_build_array(jsonb_build_object(
    'condition_code', 'event_completed',
    'satisfied', v_event.status <> 'cancelled' and v_event.ends_at <= now(),
    'message', case
      when v_event.status <> 'cancelled' and v_event.ends_at <= now()
        then 'The event has ended and is not cancelled'
      else 'Certificates can only be issued after a non-cancelled event ends'
    end
  ));

  v_checks := v_checks || jsonb_build_array(jsonb_build_object(
    'condition_code', 'template_configured',
    'satisfied', v_template.id is not null,
    'message', case
      when v_template.id is not null then 'A certificate template is configured'
      else 'Configure a certificate template before issuing certificates'
    end
  ));

  v_checks := v_checks || jsonb_build_array(jsonb_build_object(
    'condition_code', 'signatory_configured',
    'satisfied',
      v_template.id is not null
      and regexp_replace(coalesce(v_template.signatory_name, ''), '[[:space:]]+', '', 'g') <> ''
      and regexp_replace(coalesce(v_template.signatory_title, ''), '[[:space:]]+', '', 'g') <> '',
    'message', case
      when v_template.id is not null
        and regexp_replace(coalesce(v_template.signatory_name, ''), '[[:space:]]+', '', 'g') <> ''
        and regexp_replace(coalesce(v_template.signatory_title, ''), '[[:space:]]+', '', 'g') <> ''
        then 'Official signatory details are configured'
      else 'Configure official signatory name and title on the certificate template before issuing certificates'
    end
  ));

  if v_template.id is not null then
    if 'attendance' = any(v_template.eligibility_conditions) then
      v_checks := v_checks || jsonb_build_array(jsonb_build_object(
        'condition_code', 'attendance',
        'satisfied', v_registration.status = 'attended',
        'message', case
          when v_registration.status = 'attended' then 'Attendance is recorded'
          else 'Participant must be marked attended to receive this certificate'
        end
      ));
    end if;

    if 'registration_approval' = any(v_template.eligibility_conditions) then
      v_checks := v_checks || jsonb_build_array(jsonb_build_object(
        'condition_code', 'registration_approval',
        'satisfied',
          v_registration.reviewed_by is not null
          and v_registration.status in ('approved', 'attended'),
        'message', case
          when v_registration.reviewed_by is not null
            and v_registration.status in ('approved', 'attended')
            then 'The registration is approved by an organizer'
          else 'Participant registration has not been approved by an organizer'
        end
      ));
    end if;

    if 'feedback_submission' = any(v_template.eligibility_conditions) then
      -- Anonymous feedback (respondent_id null) can never satisfy this
      -- condition: linking it would undo the anonymity promise.
      v_checks := v_checks || jsonb_build_array(jsonb_build_object(
        'condition_code', 'feedback_submission',
        'satisfied', exists (
          select 1
          from public.event_feedback_submissions submission
          where submission.event_id = p_event_id
            and submission.respondent_id = v_registration.user_id
        ),
        'message', case
          when exists (
            select 1
            from public.event_feedback_submissions submission
            where submission.event_id = p_event_id
              and submission.respondent_id = v_registration.user_id
          ) then 'Event feedback is submitted'
          else 'Participant has not submitted the event feedback required for this certificate'
        end
      ));
    end if;

    if 'participation_duration' = any(v_template.eligibility_conditions) then
      v_min_minutes := coalesce(
        (v_template.eligibility_parameters ->> 'min_attended_minutes')::numeric, 0
      );
      v_attended_minutes := case
        when v_registration.checked_in_at is not null
          and v_registration.checked_out_at is not null
        then extract(epoch from (v_registration.checked_out_at - v_registration.checked_in_at)) / 60.0
        else null
      end;

      v_checks := v_checks || jsonb_build_array(jsonb_build_object(
        'condition_code', 'participation_duration',
        'satisfied',
          v_attended_minutes is not null and v_attended_minutes >= v_min_minutes,
        'message', case
          when v_attended_minutes is null
            then 'Participant participation duration has not been recorded for this certificate'
          when v_attended_minutes >= v_min_minutes
            then format(
              'Participated for %s of the required %s minutes',
              trunc(v_attended_minutes)::int, v_min_minutes::int
            )
          else format(
            'Participant participation duration of %s minutes is below the required %s minutes',
            trunc(v_attended_minutes)::int, v_min_minutes::int
          )
        end
      ));
    end if;

    if 'assessment_completion' = any(v_template.eligibility_conditions) then
      v_checks := v_checks || jsonb_build_array(jsonb_build_object(
        'condition_code', 'assessment_completion',
        'satisfied', v_registration.assessment_verified_at is not null,
        'message', case
          when v_registration.assessment_verified_at is not null
            then 'Required work is verified by an organizer'
          else 'Required work has not been verified by an organizer for this certificate'
        end
      ));
    end if;
  end if;

  v_checks := v_checks || jsonb_build_array(jsonb_build_object(
    'condition_code', 'duplicate_certificate',
    'satisfied', not exists (
      select 1
      from public.certificates certificate
      where certificate.registration_id = p_registration_id
        and certificate.status = 'issued'
    ),
    'message', case
      when exists (
        select 1
        from public.certificates certificate
        where certificate.registration_id = p_registration_id
          and certificate.status = 'issued'
      ) then 'An active certificate already exists for this participant'
      else 'No active certificate exists for this participant yet'
    end
  ));

  v_checks := v_checks || jsonb_build_array(jsonb_build_object(
    'condition_code', 'display_name',
    'satisfied', nullif(btrim(coalesce(v_attendee_name, '')), '') is not null,
    'message', case
      when nullif(btrim(coalesce(v_attendee_name, '')), '') is not null
        then 'The participant has a display name'
      else 'Participant must add a display name before a certificate can be issued'
    end
  ));

  return v_checks;
end;
$$;

revoke execute on function public.internal_certificate_eligibility(uuid, uuid) from public, anon, authenticated;
grant execute on function public.internal_certificate_eligibility(uuid, uuid) to service_role;

-- 4. Guarded report for participants and event organizers.
create or replace function public.certificate_eligibility_report(
  p_event_id uuid,
  p_registration_id uuid
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_owner uuid;
begin
  select user_id into v_owner
  from public.event_registrations
  where id = p_registration_id
    and event_id = p_event_id;

  if not found then
    raise exception 'Event registration was not found'
      using errcode = '22023';
  end if;

  if (select auth.uid()) is distinct from v_owner
     and not public.has_permission('events.manage') then
    raise exception 'Certificate eligibility is available to the participant and event organizers'
      using errcode = '42501';
  end if;

  return public.internal_certificate_eligibility(p_event_id, p_registration_id);
end;
$$;

revoke execute on function public.certificate_eligibility_report(uuid, uuid) from public, anon;
grant execute on function public.certificate_eligibility_report(uuid, uuid) to authenticated, service_role;

-- Batch report for the admin page: one call returns every registration's
-- report keyed by registration id, avoiding per-registration round trips.
create or replace function public.certificate_eligibility_reports(
  p_event_id uuid
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_reports jsonb := '{}'::jsonb;
  v_registration record;
begin
  if (select auth.uid()) is null or not public.has_permission('events.manage') then
    raise exception 'Event-management permission is required'
      using errcode = '42501';
  end if;

  for v_registration in
    select id
    from public.event_registrations
    where event_id = p_event_id
    order by registered_at, id
  loop
    v_reports := v_reports || jsonb_build_object(
      v_registration.id::text,
      public.internal_certificate_eligibility(p_event_id, v_registration.id)
    );
  end loop;

  return v_reports;
end;
$$;

revoke execute on function public.certificate_eligibility_reports(uuid) from public, anon;
grant execute on function public.certificate_eligibility_reports(uuid) to authenticated, service_role;

-- 5. Issuance now consults the shared condition evaluation for the configured
-- conditions (raising the first unmet condition's message, unchanged wording);
-- structural checks keep their original order and error codes.
create or replace function public.issue_event_certificate(
  target_event_id uuid,
  target_registration_id uuid
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor_id uuid := (select auth.uid());
  event_record public.events%rowtype;
  registration public.event_registrations%rowtype;
  certificate_template public.certificate_templates%rowtype;
  attendee_name text;
  certificate_id uuid;
  certificate_number text;
  v_unmet_message text;
begin
  if actor_id is null or not public.has_permission('events.manage') then
    raise exception 'Event-management permission is required'
      using errcode = '42501';
  end if;

  select * into event_record
  from public.events
  where id = target_event_id
  for update;

  if not found then
    raise exception 'Event was not found'
      using errcode = '22023';
  end if;

  if event_record.status = 'cancelled' or event_record.ends_at > now() then
    raise exception 'Certificates can only be issued after a non-cancelled event ends'
      using errcode = '22023';
  end if;

  select * into registration
  from public.event_registrations
  where id = target_registration_id
    and event_id = target_event_id
  for update;

  if not found then
    raise exception 'Event registration was not found'
      using errcode = '22023';
  end if;

  select * into certificate_template
  from public.certificate_templates
  where event_id = target_event_id
  for share;

  if not found then
    raise exception 'Configure a certificate template before issuing certificates'
      using errcode = '22023';
  end if;

  if regexp_replace(coalesce(certificate_template.signatory_name, ''), '[[:space:]]+', '', 'g') = ''
     or regexp_replace(coalesce(certificate_template.signatory_title, ''), '[[:space:]]+', '', 'g') = '' then
    raise exception 'Configure official signatory name and title on the certificate template before issuing certificates'
      using errcode = '22023';
  end if;

  select check_row ->> 'message' into v_unmet_message
  from jsonb_array_elements(
    public.internal_certificate_eligibility(target_event_id, target_registration_id)
  ) with ordinality as ordered_checks(check_row, position)
  where (check_row ->> 'satisfied') = 'false'
    and check_row ->> 'condition_code' in (
      'attendance', 'registration_approval', 'feedback_submission',
      'participation_duration', 'assessment_completion'
    )
  order by ordered_checks.position
  limit 1;

  if v_unmet_message is not null then
    raise exception using message = v_unmet_message, errcode = '22023';
  end if;

  if exists (
    select 1
    from public.certificates
    where registration_id = registration.id
      and status = 'issued'
  ) then
    raise exception 'An active certificate already exists for this participant'
      using errcode = '23505';
  end if;

  select display_name into attendee_name
  from public.profiles
  where id = registration.user_id;

  if nullif(btrim(attendee_name), '') is null then
    raise exception 'Participant must add a display name before a certificate can be issued'
      using errcode = '22023';
  end if;

  certificate_number := 'OSS-' || to_char(now() at time zone 'UTC', 'YYYY') || '-'
    || upper(replace(gen_random_uuid()::text, '-', ''));

  insert into public.certificates (
    certificate_number,
    event_id,
    registration_id,
    user_id,
    participant_name,
    event_title,
    event_starts_at,
    template_snapshot,
    issued_by
  ) values (
    certificate_number,
    event_record.id,
    registration.id,
    registration.user_id,
    attendee_name,
    event_record.title,
    event_record.starts_at,
    jsonb_build_object(
      'title', certificate_template.title,
      'issuer_name', certificate_template.issuer_name,
      'signatory_name', certificate_template.signatory_name,
      'signatory_title', certificate_template.signatory_title,
      'accent_color', certificate_template.accent_color,
      'eligibility_conditions', certificate_template.eligibility_conditions,
      'eligibility_parameters', certificate_template.eligibility_parameters
    ),
    actor_id
  )
  returning id into certificate_id;

  insert into public.certificate_history (certificate_id, event_id, action, actor_id)
  values (certificate_id, event_record.id, 'issued', actor_id);

  return certificate_id;
end;
$$;

-- 6. Organizer participation recording (full-state semantics: the arguments
-- set the complete participation row; a NULL timestamp clears its field and
-- p_assessment_verified leaves verification unchanged when NULL).
create or replace function public.record_event_participation(
  target_event_id uuid,
  target_registration_id uuid,
  p_checked_in_at timestamptz,
  p_checked_out_at timestamptz,
  p_assessment_verified boolean
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor_id uuid := (select auth.uid());
begin
  if actor_id is null or not public.has_permission('events.manage') then
    raise exception 'Event-management permission is required'
      using errcode = '42501';
  end if;

  if not exists (select 1 from public.events where id = target_event_id) then
    raise exception 'Event was not found'
      using errcode = '22023';
  end if;

  if p_checked_in_at is null and p_checked_out_at is not null then
    raise exception 'Check-in is required when a check-out time is supplied'
      using errcode = '22023';
  end if;

  if p_checked_in_at is not null
     and p_checked_out_at is not null
     and p_checked_out_at < p_checked_in_at then
    raise exception 'Check-out must be after check-in'
      using errcode = '22023';
  end if;

  update public.event_registrations
  set checked_in_at = p_checked_in_at,
      checked_out_at = p_checked_out_at,
      assessment_verified_at = case
        when p_assessment_verified is true then now()
        when p_assessment_verified is false then null
        else assessment_verified_at
      end,
      assessment_verified_by = case
        when p_assessment_verified is true then actor_id
        when p_assessment_verified is false then null
        else assessment_verified_by
      end
  where id = target_registration_id
    and event_id = target_event_id;

  if not found then
    raise exception 'Event registration was not found'
      using errcode = '22023';
  end if;
end;
$$;

revoke execute on function public.record_event_participation(uuid, uuid, timestamptz, timestamptz, boolean) from public, anon;
grant execute on function public.record_event_participation(uuid, uuid, timestamptz, timestamptz, boolean) to authenticated;

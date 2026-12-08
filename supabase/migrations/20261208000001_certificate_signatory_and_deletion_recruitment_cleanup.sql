-- 1. Enforce official signatory completeness inside issue_event_certificate so
--    direct authenticated RPC callers cannot issue unsigned certificates from
--    legacy templates with blank signatory fields, while keeping historical
--    certificate snapshots readable.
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
  where event_id = target_event_id;

  if not found then
    raise exception 'Configure a certificate template before issuing certificates'
      using errcode = '22023';
  end if;

  if regexp_replace(coalesce(certificate_template.signatory_name, ''), '[[:space:]]+', '', 'g') = ''
     or regexp_replace(coalesce(certificate_template.signatory_title, ''), '[[:space:]]+', '', 'g') = '' then
    raise exception 'Configure official signatory name and title on the certificate template before issuing certificates'
      using errcode = '22023';
  end if;

  if 'attendance' = any(certificate_template.eligibility_conditions)
     and registration.status <> 'attended' then
    raise exception 'Participant must be marked attended to receive this certificate'
      using errcode = '22023';
  end if;

  if 'registration_approval' = any(certificate_template.eligibility_conditions)
     and (
       registration.reviewed_by is null
       or registration.status not in ('approved', 'attended')
     ) then
    raise exception 'Participant registration has not been approved by an organizer'
      using errcode = '22023';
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
      'eligibility_conditions', certificate_template.eligibility_conditions
    ),
    actor_id
  )
  returning id into certificate_id;

  insert into public.certificate_history (certificate_id, event_id, action, actor_id)
  values (certificate_id, event_record.id, 'issued', actor_id);

  return certificate_id;
end;
$$;

revoke all on function public.issue_event_certificate(uuid, uuid) from public, anon, authenticated;
grant execute on function public.issue_event_certificate(uuid, uuid) to authenticated;

-- 2. Immediately queue private recruitment resumes for storage erasure and
--    anonymize recruitment application PII across all statuses when an account
--    transitions to deleted (or when an auth.users row is hard-deleted).
create index if not exists recruitment_applications_applicant_cleanup_idx
  on public.recruitment_applications (applicant_id);

create or replace function public.list_pending_retention_storage_deletions(
  p_bucket_id text
)
returns text[]
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  caller_role text := coalesce(auth.role(), '');
  recruitment_policy_enabled boolean := true;
  pending_paths text[] := '{}'::text[];
begin
  if caller_role <> 'service_role'
     and not (caller_role = 'authenticated' and public.has_active_privacy_manager_permission()) then
    raise exception 'Retention storage listing requires service role or active AAL2 user-management permission'
      using errcode = '42501';
  end if;

  if p_bucket_id is null then
    return '{}'::text[];
  end if;

  select coalesce(
    (
      select enabled
      from public.data_retention_policies
      where category = 'rejected_recruitment_applications'
    ),
    true
  ) into recruitment_policy_enabled;

  select coalesce(array_agg(d.object_path order by d.queued_at asc), '{}'::text[])
  into pending_paths
  from public.data_retention_storage_deletions d
  where d.bucket_id = p_bucket_id
    and d.deleted_at is null
    and (
      d.bucket_id <> 'recruitment-resumes'
      or recruitment_policy_enabled
      or not exists (
        select 1
        from public.profiles p
        where p.id::text = split_part(d.object_path, '/', 1)
          and p.account_status <> 'deleted'
      )
    );

  return pending_paths;
end;
$$;

revoke all on function public.list_pending_retention_storage_deletions(text) from public, anon;
grant execute on function public.list_pending_retention_storage_deletions(text) to authenticated, service_role;

create or replace function public.purge_deleted_account_recruitment_records()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  target uuid := case when tg_op = 'DELETE' then old.id else new.id end;
begin
  -- Queue both application-linked resume paths and any storage objects under
  -- the applicant's private prefix before clearing database references.
  insert into public.data_retention_storage_deletions (bucket_id, object_path)
  select 'recruitment-resumes', a.resume_path
  from public.recruitment_applications a
  where a.applicant_id = target
    and a.resume_path is not null
  on conflict (bucket_id, object_path) do nothing;

  insert into public.data_retention_storage_deletions (bucket_id, object_path)
  select 'recruitment-resumes', o.name
  from storage.objects o
  where o.bucket_id = 'recruitment-resumes'
    and split_part(o.name, '/', 1) = target::text
    and char_length(btrim(o.name)) between 1 and 500
  on conflict (bucket_id, object_path) do nothing;

  delete from public.recruitment_reapplication_permissions
  where applicant_id = target;

  delete from public.recruitment_progress_signals
  where user_id = target;

  if tg_op = 'DELETE' then
    return old;
  end if;

  update public.recruitment_evaluations
  set notes = ''
  where application_id in (
    select id
    from public.recruitment_applications
    where applicant_id = target
  )
    and notes <> '';

  update public.recruitment_application_history
  set note = ''
  where application_id in (
    select id
    from public.recruitment_applications
    where applicant_id = target
  )
    and note <> '';

  update public.recruitment_applications
  set applicant_name = 'Redacted Applicant',
      applicant_email = 'redacted-' || left(id::text, 8) || '@redacted.invalid',
      phone = '0000000',
      student_id = case when applicant_type = 'svit_student' then 'REDACTED' else null end,
      branch = case when applicant_type = 'svit_student' then 'REDACTED' else null end,
      academic_year = case when applicant_type = 'svit_student' then 'REDACTED' else null end,
      semester = case when applicant_type = 'svit_student' then 'REDACTED' else null end,
      github_url = null,
      linkedin_url = null,
      resume_path = null,
      skills = '[Redacted]',
      interests = '[Redacted]',
      projects = '[Redacted]',
      experience = '[Redacted]',
      reason_for_joining = '[Redacted upon account deletion]',
      intended_contribution = '[Redacted upon account deletion]',
      availability = '[Redacted]',
      interview_details = case when status = 'interview_scheduled' then '[Redacted]' else null end,
      redacted_at = coalesce(redacted_at, now()),
      updated_at = now()
  where applicant_id = target;

  return new;
end;
$$;

revoke all on function public.purge_deleted_account_recruitment_records() from public, anon, authenticated;

drop trigger if exists purge_recruitment_records_on_profile_deletion on public.profiles;
create trigger purge_recruitment_records_on_profile_deletion
after update of account_status on public.profiles
for each row when (new.account_status = 'deleted' and old.account_status is distinct from new.account_status)
execute function public.purge_deleted_account_recruitment_records();

drop trigger if exists purge_recruitment_records_on_auth_deletion on auth.users;
create trigger purge_recruitment_records_on_auth_deletion
before delete on auth.users
for each row execute function public.purge_deleted_account_recruitment_records();

-- 3. Honor legal holds on queued recruitment resumes: when the
--    rejected_recruitment_applications policy is disabled, only return queued
--    resume paths belonging to already-deleted accounts so held non-deleted
--    applicant resumes are preserved until the hold is lifted.
create or replace function public.execute_data_retention_job(
  p_dry_run boolean default false,
  p_trigger_source text default 'scheduled_cron'
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  caller_role text := coalesce(auth.role(), '');
  actor_id uuid := null;
  effective_source text;
  run_started_at timestamptz := now();
  policy_row public.data_retention_policies%rowtype;
  cutoff timestamptz;
  affected integer;
  sub_affected integer;
  total_count integer := 0;
  category_summary jsonb := '{}'::jsonb;
  pending_resume_paths text[] := '{}'::text[];
  recruitment_policy_enabled boolean := true;
  created_run_id uuid;
begin
  if caller_role = 'service_role' then
    effective_source := 'scheduled_cron';
    actor_id := null;
  elsif caller_role = 'authenticated' and public.has_active_privacy_manager_permission() then
    effective_source := 'manual_admin';
    actor_id := (select auth.uid());
  else
    raise exception 'Retention job execution requires service role or active AAL2 user-management permission'
      using errcode = '42501';
  end if;

  perform pg_advisory_xact_lock(hashtext('privacy:data_retention_job')::bigint);

  for policy_row in
    select *
    from public.data_retention_policies
    order by category asc
  loop
    affected := 0;
    cutoff := run_started_at - make_interval(days => policy_row.retention_days);

    if policy_row.category = 'rejected_recruitment_applications' then
      recruitment_policy_enabled := policy_row.enabled;
    end if;

    if not policy_row.enabled then
      category_summary := category_summary || jsonb_build_object(
        policy_row.category,
        jsonb_build_object(
          'enabled', false,
          'action', policy_row.action,
          'retention_days', policy_row.retention_days,
          'affected', 0
        )
      );
      continue;
    end if;

    if policy_row.category = 'read_notifications' then
      if p_dry_run then
        select count(*)::integer into affected
        from public.notifications
        where read_at is not null
          and read_at < cutoff;
      else
        delete from public.notifications
        where read_at is not null
          and read_at < cutoff;
        get diagnostics affected = row_count;
      end if;

    elsif policy_row.category = 'contact_inquiries' then
      if p_dry_run then
        select count(*)::integer into affected
        from public.contact_inquiries
        where status = 'closed'
          and updated_at < cutoff
          and redacted_at is null;
      else
        update public.contact_inquiries
        set name = 'Redacted Inquiry',
            email = 'redacted-' || left(id::text, 8) || '@redacted.invalid',
            message = '[Redacted under data retention policy]',
            redacted_at = run_started_at,
            updated_at = now()
        where status = 'closed'
          and updated_at < cutoff
          and redacted_at is null;
        get diagnostics affected = row_count;
      end if;

    elsif policy_row.category = 'auth_rate_limits' then
      if p_dry_run then
        select count(*)::integer into affected
        from public.auth_rate_limits
        where updated_at < cutoff
          and (locked_until is null or locked_until < run_started_at);
      else
        delete from public.auth_rate_limits
        where updated_at < cutoff
          and (locked_until is null or locked_until < run_started_at);
        get diagnostics affected = row_count;
      end if;

    elsif policy_row.category = 'closed_privacy_requests' then
      if p_dry_run then
        select count(*)::integer into affected
        from public.account_deletion_requests
        where status in ('completed', 'cancelled')
          and processed_at is not null
          and processed_at < cutoff
          and redacted_at is null;

        select count(*)::integer into sub_affected
        from public.data_correction_requests
        where status in ('resolved', 'rejected')
          and resolved_at is not null
          and resolved_at < cutoff
          and redacted_at is null;

        affected := affected + sub_affected;
      else
        update public.account_deletion_requests
        set reason = null,
            resolution_notes = null,
            redacted_at = run_started_at
        where status in ('completed', 'cancelled')
          and processed_at is not null
          and processed_at < cutoff
          and redacted_at is null;
        get diagnostics affected = row_count;

        update public.data_correction_requests
        set current_value = null,
            requested_value = '[Redacted under retention policy]',
            reason = '[Redacted under retention policy]',
            resolution_notes = null,
            redacted_at = run_started_at
        where status in ('resolved', 'rejected')
          and resolved_at is not null
          and resolved_at < cutoff
          and redacted_at is null;
        get diagnostics sub_affected = row_count;

        affected := affected + sub_affected;
      end if;

    elsif policy_row.category = 'disconnected_identities' then
      if p_dry_run then
        select count(*)::integer into affected
        from public.linked_accounts
        where disconnected_at is not null
          and disconnected_at < cutoff;

        select count(*)::integer into sub_affected
        from public.github_accounts
        where disconnected_at is not null
          and disconnected_at < cutoff;

        affected := affected + sub_affected;
      else
        delete from public.linked_accounts
        where disconnected_at is not null
          and disconnected_at < cutoff;
        get diagnostics affected = row_count;

        delete from public.github_accounts
        where disconnected_at is not null
          and disconnected_at < cutoff;
        get diagnostics sub_affected = row_count;

        affected := affected + sub_affected;
      end if;

    elsif policy_row.category = 'rejected_recruitment_applications' then
      if p_dry_run then
        select count(*)::integer into affected
        from public.recruitment_applications
        where status = 'rejected'
          and decided_at is not null
          and decided_at < cutoff
          and redacted_at is null;
      else
        insert into public.data_retention_storage_deletions (bucket_id, object_path)
        select 'recruitment-resumes', resume_path
        from public.recruitment_applications
        where status = 'rejected'
          and decided_at is not null
          and decided_at < cutoff
          and redacted_at is null
          and resume_path is not null
        on conflict (bucket_id, object_path) do nothing;

        update public.recruitment_evaluations
        set notes = ''
        where application_id in (
          select id
          from public.recruitment_applications
          where status = 'rejected'
            and decided_at is not null
            and decided_at < cutoff
            and redacted_at is null
        )
          and notes <> '';

        update public.recruitment_application_history
        set note = ''
        where application_id in (
          select id
          from public.recruitment_applications
          where status = 'rejected'
            and decided_at is not null
            and decided_at < cutoff
            and redacted_at is null
        )
          and note <> '';

        update public.recruitment_applications
        set applicant_name = 'Redacted Applicant',
            applicant_email = 'redacted-' || left(id::text, 8) || '@redacted.invalid',
            phone = '0000000',
            student_id = case when applicant_type = 'svit_student' then 'REDACTED' else null end,
            branch = case when applicant_type = 'svit_student' then 'REDACTED' else null end,
            academic_year = case when applicant_type = 'svit_student' then 'REDACTED' else null end,
            semester = case when applicant_type = 'svit_student' then 'REDACTED' else null end,
            github_url = null,
            linkedin_url = null,
            resume_path = null,
            skills = '[Redacted]',
            interests = '[Redacted]',
            projects = '[Redacted]',
            experience = '[Redacted]',
            reason_for_joining = '[Redacted under retention policy]',
            intended_contribution = '[Redacted under retention policy]',
            availability = '[Redacted]',
            interview_details = null,
            redacted_at = run_started_at,
            updated_at = now()
        where status = 'rejected'
          and decided_at is not null
          and decided_at < cutoff
          and redacted_at is null;
        get diagnostics affected = row_count;
      end if;
    end if;

    total_count := total_count + affected;
    category_summary := category_summary || jsonb_build_object(
      policy_row.category,
      jsonb_build_object(
        'enabled', true,
        'action', policy_row.action,
        'retention_days', policy_row.retention_days,
        'affected', affected
      )
    );
  end loop;

  insert into public.data_retention_job_runs (
    trigger_source,
    triggered_by,
    dry_run,
    status,
    summary,
    total_affected,
    started_at,
    completed_at
  )
  values (
    effective_source,
    actor_id,
    coalesce(p_dry_run, false),
    'completed',
    category_summary,
    total_count,
    run_started_at,
    clock_timestamp()
  )
  returning id into created_run_id;

  insert into public.audit_logs (actor_id, action, target_type, target_id, metadata)
  values (
    actor_id,
    'privacy.retention_job_executed',
    'data_retention_job_run',
    created_run_id::text,
    jsonb_build_object(
      'trigger_source', effective_source,
      'dry_run', coalesce(p_dry_run, false),
      'total_affected', total_count,
      'categories', category_summary
    )
  );

  if not coalesce(p_dry_run, false) then
    select coalesce(array_agg(d.object_path order by d.queued_at asc), '{}'::text[])
    into pending_resume_paths
    from public.data_retention_storage_deletions d
    where d.bucket_id = 'recruitment-resumes'
      and d.deleted_at is null
      and (
        recruitment_policy_enabled
        or not exists (
          select 1
          from public.profiles p
          where p.id::text = split_part(d.object_path, '/', 1)
            and p.account_status <> 'deleted'
        )
      );
  end if;

  return jsonb_build_object(
    'run_id', created_run_id,
    'trigger_source', effective_source,
    'dry_run', coalesce(p_dry_run, false),
    'total_affected', total_count,
    'categories', category_summary,
    'pending_resume_paths', to_jsonb(pending_resume_paths)
  );
end;
$$;

revoke all on function public.execute_data_retention_job(boolean, text) from public, anon;
grant execute on function public.execute_data_retention_job(boolean, text) to authenticated, service_role;

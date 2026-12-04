-- Configurable category-based data retention policies and audited scheduled/manual
-- deletion & anonymization jobs, preserving required institutional records.

-- Track job-written redaction state explicitly (never relying on user-supplied text).
alter table public.contact_inquiries
  add column if not exists redacted_at timestamptz;

alter table public.account_deletion_requests
  add column if not exists redacted_at timestamptz;

alter table public.data_correction_requests
  add column if not exists redacted_at timestamptz;

alter table public.recruitment_applications
  add column if not exists redacted_at timestamptz;

-- Durable queue for private storage objects whose database references have been
-- redacted, allowing safe retries until storage deletion is confirmed.
create table if not exists public.data_retention_storage_deletions (
  id uuid primary key default gen_random_uuid(),
  bucket_id text not null check (bucket_id in ('recruitment-resumes')),
  object_path text not null check (char_length(btrim(object_path)) between 1 and 500),
  queued_at timestamptz not null default now(),
  deleted_at timestamptz,
  unique (bucket_id, object_path)
);

create index if not exists data_retention_storage_deletions_pending_idx
  on public.data_retention_storage_deletions (bucket_id, queued_at)
  where deleted_at is null;

alter table public.data_retention_storage_deletions enable row level security;
revoke all on public.data_retention_storage_deletions from anon, authenticated;

create table if not exists public.data_retention_policies (
  category text primary key check (
    category in (
      'read_notifications',
      'contact_inquiries',
      'auth_rate_limits',
      'closed_privacy_requests',
      'disconnected_identities',
      'rejected_recruitment_applications'
    )
  ),
  label text not null check (char_length(btrim(label)) between 1 and 120),
  description text not null check (char_length(btrim(description)) between 1 and 500),
  action text not null check (action in ('delete', 'anonymize')),
  retention_days integer not null check (retention_days between 7 and 3650),
  enabled boolean not null default true,
  legal_basis text not null check (char_length(btrim(legal_basis)) between 1 and 500),
  updated_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

drop trigger if exists data_retention_policies_set_updated_at on public.data_retention_policies;
create trigger data_retention_policies_set_updated_at
before update on public.data_retention_policies
for each row execute function public.set_updated_at();

alter table public.data_retention_policies enable row level security;

create policy data_retention_policies_manager_read
on public.data_retention_policies for select to authenticated
using (public.has_active_privacy_manager_permission());

revoke all on public.data_retention_policies from anon, authenticated;
grant select on public.data_retention_policies to authenticated;

insert into public.data_retention_policies (
  category, label, description, action, retention_days, enabled, legal_basis
)
values
  (
    'read_notifications',
    'Read in-app notifications',
    'Delete read personal notifications once they exceed the retention window; unread notices are preserved.',
    'delete',
    90,
    true,
    'Data minimization for ephemeral user inbox notices.'
  ),
  (
    'contact_inquiries',
    'Closed contact inquiries',
    'Anonymize sender name, email, and message body on closed public contact inquiries older than the retention window; open inquiries are preserved.',
    'anonymize',
    365,
    true,
    'Operational inquiry tracking with PII removal after resolution.'
  ),
  (
    'auth_rate_limits',
    'Expired authentication rate-limit counters',
    'Purge stale, unlocked rate-limit buckets once older than the retention window.',
    'delete',
    30,
    true,
    'Short-lived abuse prevention telemetry.'
  ),
  (
    'closed_privacy_requests',
    'Closed privacy & correction request details',
    'Redact free-text personal details from completed/cancelled deletion requests and resolved/rejected correction requests while retaining status and audit timestamps.',
    'anonymize',
    365,
    true,
    'Compliance evidence retained without excess personal request text.'
  ),
  (
    'disconnected_identities',
    'Disconnected OAuth & GitHub identity records',
    'Purge already-disconnected linked_accounts and github_accounts rows past the retention window.',
    'delete',
    180,
    true,
    'Removal of obsolete external identity linkage records.'
  ),
  (
    'rejected_recruitment_applications',
    'Non-selected recruitment applications',
    'Anonymize applicant PII (name, email, phone, student ID, social links, resume path, and free-text answers) on rejected applications older than the retention window.',
    'anonymize',
    365,
    true,
    'Recruitment cycle record minimization while preserving aggregate statistics.'
  )
on conflict (category) do nothing;

create table if not exists public.data_retention_job_runs (
  id uuid primary key default gen_random_uuid(),
  trigger_source text not null check (trigger_source in ('scheduled_cron', 'manual_admin')),
  triggered_by uuid references auth.users(id) on delete set null,
  dry_run boolean not null default false,
  status text not null check (status in ('completed', 'failed')),
  summary jsonb not null default '{}'::jsonb,
  total_affected integer not null default 0 check (total_affected >= 0),
  started_at timestamptz not null default now(),
  completed_at timestamptz not null default now()
);

create index if not exists data_retention_job_runs_started_idx
  on public.data_retention_job_runs (started_at desc);

alter table public.data_retention_job_runs enable row level security;

create policy data_retention_job_runs_manager_read
on public.data_retention_job_runs for select to authenticated
using (public.has_active_privacy_manager_permission());

revoke all on public.data_retention_job_runs from anon, authenticated;
grant select on public.data_retention_job_runs to authenticated;

create or replace function public.update_data_retention_policy(
  p_category text,
  p_retention_days integer,
  p_enabled boolean
)
returns public.data_retention_policies
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor_id uuid := (select auth.uid());
  cleaned_category text := lower(btrim(coalesce(p_category, '')));
  previous_row public.data_retention_policies%rowtype;
  updated_row public.data_retention_policies%rowtype;
begin
  if auth.role() is distinct from 'authenticated'
     or actor_id is null
     or not public.has_active_privacy_manager_permission() then
    raise exception 'User-management permission with MFA is required'
      using errcode = '42501';
  end if;

  if p_retention_days is null or p_retention_days not between 7 and 3650 then
    raise exception 'Retention window must be between 7 and 3650 days'
      using errcode = '22023';
  end if;

  if p_enabled is null then
    raise exception 'Policy enabled flag is required'
      using errcode = '22023';
  end if;

  select * into previous_row
  from public.data_retention_policies
  where category = cleaned_category
  for update;

  if not found then
    raise exception 'Unknown retention policy category'
      using errcode = '22023';
  end if;

  update public.data_retention_policies
  set retention_days = p_retention_days,
      enabled = p_enabled,
      updated_by = actor_id,
      updated_at = now()
  where category = cleaned_category
  returning * into updated_row;

  insert into public.audit_logs (actor_id, action, target_type, target_id, metadata)
  values (
    actor_id,
    'privacy.retention_policy_updated',
    'data_retention_policy',
    cleaned_category,
    jsonb_build_object(
      'previous_retention_days', previous_row.retention_days,
      'new_retention_days', updated_row.retention_days,
      'previous_enabled', previous_row.enabled,
      'new_enabled', updated_row.enabled
    )
  );

  return updated_row;
end;
$$;

revoke all on function public.update_data_retention_policy(text, integer, boolean) from public, anon;
grant execute on function public.update_data_retention_policy(text, integer, boolean) to authenticated;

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

  -- Serialize concurrent retention executions across cron and manual triggers.
  perform pg_advisory_xact_lock(hashtext('privacy:data_retention_job')::bigint);

  for policy_row in
    select *
    from public.data_retention_policies
    order by category asc
  loop
    affected := 0;
    cutoff := run_started_at - make_interval(days => policy_row.retention_days);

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
        -- Queue private storage object paths durably BEFORE clearing resume_path
        -- so storage removal can safely retry if storage API fails.
        insert into public.data_retention_storage_deletions (bucket_id, object_path)
        select 'recruitment-resumes', resume_path
        from public.recruitment_applications
        where status = 'rejected'
          and decided_at is not null
          and decided_at < cutoff
          and redacted_at is null
          and resume_path is not null
        on conflict (bucket_id, object_path) do nothing;

        update public.recruitment_applications
        set applicant_name = 'Redacted Applicant',
            applicant_email = 'redacted-' || left(id::text, 8) || '@redacted.invalid',
            phone = '0000000',
            student_id = case when applicant_type = 'svit_student' then 'REDACTED' else null end,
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

  -- Return all unconfirmed queued resume deletions (including retries from any
  -- previously failed storage removal) on live runs.
  if not coalesce(p_dry_run, false) then
    select coalesce(array_agg(object_path order by queued_at asc), '{}'::text[])
    into pending_resume_paths
    from public.data_retention_storage_deletions
    where bucket_id = 'recruitment-resumes'
      and deleted_at is null;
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

create or replace function public.mark_retention_storage_deleted(
  p_bucket_id text,
  p_object_paths text[]
)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  caller_role text := coalesce(auth.role(), '');
  updated_count integer := 0;
begin
  if caller_role <> 'service_role'
     and not (caller_role = 'authenticated' and public.has_active_privacy_manager_permission()) then
    raise exception 'Retention storage acknowledgement requires service role or active AAL2 user-management permission'
      using errcode = '42501';
  end if;

  if p_bucket_id is null or p_object_paths is null or coalesce(array_length(p_object_paths, 1), 0) = 0 then
    return 0;
  end if;

  update public.data_retention_storage_deletions
  set deleted_at = now()
  where bucket_id = p_bucket_id
    and object_path = any(p_object_paths)
    and deleted_at is null;

  get diagnostics updated_count = row_count;
  return updated_count;
end;
$$;

revoke all on function public.mark_retention_storage_deleted(text, text[]) from public, anon;
grant execute on function public.mark_retention_storage_deleted(text, text[]) to authenticated, service_role;

create or replace function public.list_data_retention_overview()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if auth.role() is distinct from 'authenticated'
     or (select auth.uid()) is null
     or not public.has_active_privacy_manager_permission() then
    raise exception 'User-management permission with MFA is required'
      using errcode = '42501';
  end if;

  return jsonb_build_object(
    'policies', coalesce(
      (
        select jsonb_agg(
          jsonb_build_object(
            'category', p.category,
            'label', p.label,
            'description', p.description,
            'action', p.action,
            'retention_days', p.retention_days,
            'enabled', p.enabled,
            'legal_basis', p.legal_basis,
            'updated_at', p.updated_at
          )
          order by p.category asc
        )
        from public.data_retention_policies p
      ),
      '[]'::jsonb
    ),
    'recent_runs', coalesce(
      (
        select jsonb_agg(
          jsonb_build_object(
            'id', r.id,
            'trigger_source', r.trigger_source,
            'triggered_by', r.triggered_by,
            'dry_run', r.dry_run,
            'status', r.status,
            'summary', r.summary,
            'total_affected', r.total_affected,
            'started_at', r.started_at,
            'completed_at', r.completed_at
          )
        )
        from (
          select *
          from public.data_retention_job_runs
          order by started_at desc
          limit 20
        ) r
      ),
      '[]'::jsonb
    ),
    'pending_storage_deletions', (
      select count(*)::integer
      from public.data_retention_storage_deletions
      where deleted_at is null
    )
  );
end;
$$;

revoke all on function public.list_data_retention_overview() from public, anon;
grant execute on function public.list_data_retention_overview() to authenticated;

create or replace function public.record_auth_audit_event(
  p_action text,
  p_target_type text default 'auth',
  p_target_id text default null,
  p_metadata jsonb default '{}'::jsonb,
  p_actor_id uuid default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor_id uuid := coalesce((select auth.uid()), p_actor_id);
  safe_action text := btrim(coalesce(p_action, ''));
  safe_metadata jsonb := coalesce(p_metadata, '{}'::jsonb);
begin
  if safe_action not in (
    'auth.login',
    'auth.login_failed',
    'auth.register',
    'auth.logout',
    'auth.logout_all',
    'auth.password_reset_requested',
    'auth.password_updated',
    'auth.email_change_requested',
    'auth.verification_resent',
    'identity.linked',
    'identity.disconnected',
    'identity.github_replaced',
    'mfa.enrolled',
    'mfa.verified',
    'mfa.unenrolled',
    'account.deletion_requested',
    'account.deletion_completed',
    'account.deletion_cancelled',
    'privacy.data_exported',
    'privacy.correction_requested',
    'privacy.correction_reviewed',
    'privacy.retention_policy_updated',
    'privacy.retention_job_executed'
  ) then
    raise exception 'Unsupported audit action' using errcode = '22023';
  end if;

  if octet_length(safe_metadata::text) > 4096 then
    safe_metadata := jsonb_build_object('truncated', true);
  end if;

  insert into public.audit_logs (actor_id, action, target_type, target_id, metadata)
  values (
    actor_id,
    safe_action,
    left(coalesce(btrim(p_target_type), 'auth'), 60),
    left(nullif(btrim(coalesce(p_target_id, '')), ''), 120),
    safe_metadata
  );
end;
$$;

revoke execute on function public.record_auth_audit_event(text, text, text, jsonb, uuid) from public, anon, authenticated;

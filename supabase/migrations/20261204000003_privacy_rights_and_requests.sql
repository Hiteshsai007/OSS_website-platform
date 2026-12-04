-- Privacy Center: self-service personal data export, verified data correction
-- requests, and AAL2-protected admin review/anonymization of account deletion requests.

alter table public.account_deletion_requests
  add column if not exists reviewed_by uuid references auth.users(id) on delete set null,
  add column if not exists resolution_notes text;

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'account_deletion_requests_resolution_notes_length'
  ) then
    alter table public.account_deletion_requests
      add constraint account_deletion_requests_resolution_notes_length
      check (resolution_notes is null or char_length(resolution_notes) <= 2000);
  end if;
end $$;

-- Harden owner profile updates so suspended or deleted accounts cannot undo
-- anonymization or restore public visibility via direct database writes.
drop policy if exists profiles_owner_update on public.profiles;
create policy profiles_owner_update
on public.profiles for update to authenticated
using (id = (select auth.uid()) and account_status not in ('suspended', 'deleted'))
with check (id = (select auth.uid()) and account_status not in ('suspended', 'deleted'));

-- Ensure is_active_member rejects suspended or deleted accounts even if a
-- membership record was in an expired grace period.
create or replace function public.is_active_member(target_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.memberships m
    join public.profiles p on p.id = m.user_id
    where target_user_id = (select auth.uid())
      and m.user_id = target_user_id
      and p.account_status not in ('suspended', 'deleted')
      and (
        (m.status = 'active' and coalesce(m.expires_at, 'infinity'::timestamptz) > now())
        or (m.status = 'expired' and m.grace_until > now())
      )
  );
$$;

revoke execute on function public.is_active_member(uuid) from public;
grant execute on function public.is_active_member(uuid) to anon, authenticated;

-- Require both AAL2 users.manage permission AND an active (non-suspended,
-- non-deleted) manager account for all privacy administration operations.
create or replace function public.has_active_privacy_manager_permission()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.has_permission('users.manage')
    and exists (
      select 1
      from public.profiles p
      where p.id = (select auth.uid())
        and p.account_status not in ('suspended', 'deleted')
    );
$$;

revoke execute on function public.has_active_privacy_manager_permission() from public, anon;
grant execute on function public.has_active_privacy_manager_permission() to authenticated;

-- Prevent suspended or deleted accounts from recreating active identity links
-- (e.g., via direct sync_github_account_identity / sync_google_account_identity calls).
create or replace function public.guard_active_identity_link_account_status()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  acct_status text;
begin
  if new.disconnected_at is null then
    select p.account_status into acct_status
    from public.profiles p
    where p.id = new.user_id;

    if acct_status in ('suspended', 'deleted') then
      raise exception 'Identity links cannot be created or activated for suspended or deleted accounts'
        using errcode = '42501';
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists linked_accounts_guard_account_status on public.linked_accounts;
create trigger linked_accounts_guard_account_status
before insert or update on public.linked_accounts
for each row execute function public.guard_active_identity_link_account_status();

drop trigger if exists github_accounts_guard_account_status on public.github_accounts;
create trigger github_accounts_guard_account_status
before insert or update on public.github_accounts
for each row execute function public.guard_active_identity_link_account_status();

create policy account_deletion_manager_read
on public.account_deletion_requests for select to authenticated
using (public.has_active_privacy_manager_permission());

create table if not exists public.data_correction_requests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  category text not null check (
    category in ('profile', 'membership', 'contributions', 'certificates', 'events', 'other')
  ),
  field_name text not null check (char_length(btrim(field_name)) between 1 and 120),
  current_value text check (current_value is null or char_length(current_value) <= 500),
  requested_value text not null check (char_length(btrim(requested_value)) between 1 and 1000),
  reason text not null check (char_length(btrim(reason)) between 5 and 2000),
  status text not null default 'pending' check (
    status in ('pending', 'in_review', 'resolved', 'rejected')
  ),
  resolution_notes text check (resolution_notes is null or char_length(resolution_notes) <= 2000),
  reviewed_by uuid references auth.users(id) on delete set null,
  requested_at timestamptz not null default now(),
  resolved_at timestamptz,
  updated_at timestamptz not null default now(),
  check (
    (status in ('pending', 'in_review') and resolved_at is null)
    or (status in ('resolved', 'rejected') and resolved_at is not null)
  )
);

create index if not exists data_correction_requests_user_idx
  on public.data_correction_requests (user_id, requested_at desc);

create index if not exists data_correction_requests_status_idx
  on public.data_correction_requests (status, requested_at desc);

drop trigger if exists data_correction_requests_set_updated_at on public.data_correction_requests;
create trigger data_correction_requests_set_updated_at
before update on public.data_correction_requests
for each row execute function public.set_updated_at();

alter table public.data_correction_requests enable row level security;

create policy data_correction_owner_read
on public.data_correction_requests for select to authenticated
using ((select auth.uid()) = user_id);

create policy data_correction_manager_read
on public.data_correction_requests for select to authenticated
using (public.has_active_privacy_manager_permission());

revoke all on public.data_correction_requests from anon, authenticated;
grant select on public.data_correction_requests to authenticated;

create or replace function public.export_my_personal_data()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor_id uuid := (select auth.uid());
  auth_row record;
  profile_row record;
  settings_row record;
  membership_row record;
  payload jsonb;
begin
  if auth.role() is distinct from 'authenticated' or actor_id is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;

  select u.id, u.email, u.email_confirmed_at, u.created_at
  into auth_row
  from auth.users u
  where u.id = actor_id;

  if auth_row is null or auth_row.email_confirmed_at is null then
    raise exception 'Email verification is required before exporting personal data'
      using errcode = '42501';
  end if;

  if exists (
    select 1
    from auth.mfa_factors f
    where f.user_id = actor_id
      and f.status::text = 'verified'
  ) and coalesce((select auth.jwt() ->> 'aal'), 'aal1') <> 'aal2' then
    raise exception 'Two-factor authentication is required before exporting personal data'
      using errcode = '42501';
  end if;

  select
    p.display_name,
    p.username,
    p.bio,
    p.avatar_url,
    p.linkedin_url,
    p.portfolio_url,
    p.skills,
    p.profile_visibility,
    p.leaderboard_visible,
    p.account_status,
    p.student_verified,
    p.student_verified_at,
    p.github_verified_at,
    p.created_at,
    p.updated_at
  into profile_row
  from public.profiles p
  where p.id = actor_id;

  if profile_row is null then
    raise exception 'Profile not found' using errcode = '22023';
  end if;

  if profile_row.account_status in ('suspended', 'deleted') then
    raise exception 'Data export is unavailable for suspended or deleted accounts'
      using errcode = '42501';
  end if;

  select s.theme, s.created_at, s.updated_at
  into settings_row
  from public.user_settings s
  where s.user_id = actor_id;

  select
    m.status,
    m.approved_at,
    m.started_at,
    m.expires_at,
    m.grace_until,
    m.created_at,
    m.updated_at
  into membership_row
  from public.memberships m
  where m.user_id = actor_id;

  payload := jsonb_build_object(
    'exported_at', now(),
    'account', jsonb_build_object(
      'user_id', auth_row.id,
      'email', auth_row.email,
      'email_confirmed_at', auth_row.email_confirmed_at,
      'created_at', auth_row.created_at
    ),
    'profile', to_jsonb(profile_row),
    'user_settings', case when settings_row is null then null else to_jsonb(settings_row) end,
    'linked_accounts', coalesce(
      (
        select jsonb_agg(
          jsonb_build_object(
            'provider', la.provider,
            'provider_username', la.provider_username,
            'provider_email', la.provider_email,
            'linked_at', la.linked_at,
            'disconnected_at', la.disconnected_at
          )
          order by la.linked_at desc
        )
        from public.linked_accounts la
        where la.user_id = actor_id
      ),
      '[]'::jsonb
    ),
    'membership', case when membership_row is null then null else to_jsonb(membership_row) end,
    'membership_history', coalesce(
      (
        select jsonb_agg(
          jsonb_build_object(
            'previous_status', mh.previous_status,
            'new_status', mh.new_status,
            'changed_at', mh.changed_at
          )
          order by mh.changed_at desc
        )
        from public.membership_history mh
        where mh.user_id = actor_id
      ),
      '[]'::jsonb
    ),
    'project_memberships', coalesce(
      (
        select jsonb_agg(
          jsonb_build_object(
            'project_slug', prj.slug,
            'project_title', prj.title,
            'role', pm.role,
            'status', pm.status,
            'joined_at', pm.joined_at
          )
          order by pm.joined_at desc
        )
        from public.project_members pm
        join public.projects prj on prj.id = pm.project_id
        where pm.user_id = actor_id
      ),
      '[]'::jsonb
    ),
    'contribution_requests', coalesce(
      (
        select jsonb_agg(
          jsonb_build_object(
            'id', cr.id,
            'project_title', cr.project_title,
            'repository_full_name', cr.repository_full_name,
            'issue_number', cr.issue_number,
            'issue_title', cr.issue_title,
            'issue_url', cr.issue_url,
            'github_username', cr.github_username,
            'request_message', cr.request_message,
            'status', cr.status,
            'review_notes', cr.review_notes,
            'submitted_at', cr.submitted_at,
            'decided_at', cr.decided_at,
            'updated_at', cr.updated_at
          )
          order by cr.submitted_at desc
        )
        from public.contribution_requests cr
        where cr.requester_id = actor_id
      ),
      '[]'::jsonb
    ),
    'event_registrations', coalesce(
      (
        select jsonb_agg(
          jsonb_build_object(
            'id', er.id,
            'event_slug', ev.slug,
            'event_title', ev.title,
            'event_starts_at', ev.starts_at,
            'status', er.status,
            'registered_at', er.registered_at,
            'reviewed_at', er.reviewed_at,
            'updated_at', er.updated_at
          )
          order by er.registered_at desc
        )
        from public.event_registrations er
        join public.events ev on ev.id = er.event_id
        where er.user_id = actor_id
      ),
      '[]'::jsonb
    ),
    'certificates', coalesce(
      (
        select jsonb_agg(
          jsonb_build_object(
            'id', cert.id,
            'certificate_number', cert.certificate_number,
            'event_title', cert.event_title,
            'event_starts_at', cert.event_starts_at,
            'participant_name', cert.participant_name,
            'status', cert.status,
            'issued_at', cert.issued_at,
            'revoked_at', cert.revoked_at,
            'revocation_reason', cert.revocation_reason
          )
          order by cert.issued_at desc
        )
        from public.certificates cert
        where cert.user_id = actor_id
      ),
      '[]'::jsonb
    ),
    'achievements', jsonb_build_object(
      'available', false,
      'items', '[]'::jsonb,
      'note', 'The achievements module is not yet active on this platform.'
    ),
    'notification_preferences', coalesce(
      (
        select jsonb_agg(
          jsonb_build_object(
            'category', np.category,
            'email_enabled', np.email_enabled,
            'in_app_enabled', np.in_app_enabled,
            'updated_at', np.updated_at
          )
          order by np.category asc
        )
        from public.notification_preferences np
        where np.user_id = actor_id
      ),
      '[]'::jsonb
    ),
    'notifications', coalesce(
      (
        select jsonb_agg(
          jsonb_build_object(
            'id', n.id,
            'category', n.category,
            'title', n.title,
            'body', n.body,
            'href', n.href,
            'created_at', n.created_at,
            'read_at', n.read_at
          )
        )
        from (
          select id, category, title, body, href, created_at, read_at
          from public.notifications
          where user_id = actor_id
          order by created_at desc
          limit 500
        ) n
      ),
      '[]'::jsonb
    ),
    'account_deletion_requests', coalesce(
      (
        select jsonb_agg(
          jsonb_build_object(
            'id', adr.id,
            'status', adr.status,
            'reason', adr.reason,
            'requested_at', adr.requested_at,
            'processed_at', adr.processed_at,
            'resolution_notes', adr.resolution_notes
          )
          order by adr.requested_at desc
        )
        from public.account_deletion_requests adr
        where adr.user_id = actor_id
      ),
      '[]'::jsonb
    ),
    'data_correction_requests', coalesce(
      (
        select jsonb_agg(
          jsonb_build_object(
            'id', dcr.id,
            'category', dcr.category,
            'field_name', dcr.field_name,
            'current_value', dcr.current_value,
            'requested_value', dcr.requested_value,
            'reason', dcr.reason,
            'status', dcr.status,
            'resolution_notes', dcr.resolution_notes,
            'requested_at', dcr.requested_at,
            'resolved_at', dcr.resolved_at
          )
          order by dcr.requested_at desc
        )
        from public.data_correction_requests dcr
        where dcr.user_id = actor_id
      ),
      '[]'::jsonb
    )
  );

  insert into public.audit_logs (actor_id, action, target_type, target_id, metadata)
  values (
    actor_id,
    'privacy.data_exported',
    'profile',
    actor_id::text,
    jsonb_build_object('self_export', true)
  );

  return payload;
end;
$$;

revoke all on function public.export_my_personal_data() from public, anon;
grant execute on function public.export_my_personal_data() to authenticated;

create or replace function public.submit_data_correction_request(
  p_category text,
  p_field_name text,
  p_current_value text default null,
  p_requested_value text default null,
  p_reason text default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor_id uuid := (select auth.uid());
  cleaned_category text := lower(btrim(coalesce(p_category, '')));
  cleaned_field text := btrim(coalesce(p_field_name, ''));
  cleaned_current text := nullif(btrim(coalesce(p_current_value, '')), '');
  cleaned_requested text := btrim(coalesce(p_requested_value, ''));
  cleaned_reason text := btrim(coalesce(p_reason, ''));
  user_confirmed timestamptz;
  current_account_status text;
  open_count integer;
  created_id uuid;
begin
  if auth.role() is distinct from 'authenticated' or actor_id is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;

  select u.email_confirmed_at into user_confirmed
  from auth.users u
  where u.id = actor_id;

  if user_confirmed is null then
    raise exception 'Email verification is required to submit a correction request'
      using errcode = '42501';
  end if;

  if exists (
    select 1
    from auth.mfa_factors f
    where f.user_id = actor_id
      and f.status::text = 'verified'
  ) and coalesce((select auth.jwt() ->> 'aal'), 'aal1') <> 'aal2' then
    raise exception 'Two-factor authentication is required to submit a correction request'
      using errcode = '42501';
  end if;

  -- Lock the caller's profile row to serialize concurrent submissions and
  -- enforce the per-user open-request cap without race conditions.
  select p.account_status into current_account_status
  from public.profiles p
  where p.id = actor_id
  for update;

  if current_account_status is null then
    raise exception 'Profile not found' using errcode = '22023';
  end if;

  if current_account_status in ('suspended', 'deleted') then
    raise exception 'Correction requests are unavailable for suspended or deleted accounts'
      using errcode = '42501';
  end if;

  if cleaned_category not in ('profile', 'membership', 'contributions', 'certificates', 'events', 'other') then
    raise exception 'Invalid correction category' using errcode = '22023';
  end if;

  if char_length(cleaned_field) not between 1 and 120 then
    raise exception 'Field name must be between 1 and 120 characters' using errcode = '22023';
  end if;

  if cleaned_current is not null and char_length(cleaned_current) > 500 then
    raise exception 'Current value cannot exceed 500 characters' using errcode = '22023';
  end if;

  if char_length(cleaned_requested) not between 1 and 1000 then
    raise exception 'Requested value must be between 1 and 1000 characters' using errcode = '22023';
  end if;

  if char_length(cleaned_reason) not between 5 and 2000 then
    raise exception 'Reason must be between 5 and 2000 characters' using errcode = '22023';
  end if;

  select count(*) into open_count
  from public.data_correction_requests
  where user_id = actor_id
    and status in ('pending', 'in_review');

  if open_count >= 5 then
    raise exception 'You already have 5 open correction requests. Wait for review before submitting another.'
      using errcode = '22023';
  end if;

  insert into public.data_correction_requests (
    user_id,
    category,
    field_name,
    current_value,
    requested_value,
    reason
  )
  values (
    actor_id,
    cleaned_category,
    cleaned_field,
    cleaned_current,
    cleaned_requested,
    cleaned_reason
  )
  returning id into created_id;

  insert into public.audit_logs (actor_id, action, target_type, target_id, metadata)
  values (
    actor_id,
    'privacy.correction_requested',
    'data_correction_request',
    created_id::text,
    jsonb_build_object('category', cleaned_category, 'field_name', cleaned_field)
  );

  return created_id;
end;
$$;

revoke all on function public.submit_data_correction_request(text, text, text, text, text) from public, anon;
grant execute on function public.submit_data_correction_request(text, text, text, text, text) to authenticated;

create or replace function public.review_data_correction_request(
  p_request_id uuid,
  p_status text,
  p_resolution_notes text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor_id uuid := (select auth.uid());
  cleaned_status text := lower(btrim(coalesce(p_status, '')));
  cleaned_notes text := nullif(btrim(coalesce(p_resolution_notes, '')), '');
  req public.data_correction_requests%rowtype;
begin
  if auth.role() is distinct from 'authenticated'
     or actor_id is null
     or not public.has_active_privacy_manager_permission() then
    raise exception 'User-management permission with MFA is required'
      using errcode = '42501';
  end if;

  if cleaned_status not in ('in_review', 'resolved', 'rejected') then
    raise exception 'Invalid review status' using errcode = '22023';
  end if;

  if cleaned_notes is not null and char_length(cleaned_notes) > 2000 then
    raise exception 'Resolution notes cannot exceed 2000 characters' using errcode = '22023';
  end if;

  if cleaned_status in ('resolved', 'rejected') and cleaned_notes is null then
    raise exception 'Resolution notes are required when resolving or rejecting a request'
      using errcode = '22023';
  end if;

  select * into req
  from public.data_correction_requests
  where id = p_request_id
  for update;

  if req is null then
    raise exception 'Correction request not found' using errcode = '22023';
  end if;

  if req.user_id = actor_id then
    raise exception 'Administrators cannot review their own data correction requests'
      using errcode = '42501';
  end if;

  if req.status not in ('pending', 'in_review') then
    raise exception 'Only open correction requests can be updated' using errcode = '22023';
  end if;

  update public.data_correction_requests
  set status = cleaned_status,
      resolution_notes = coalesce(cleaned_notes, resolution_notes),
      reviewed_by = actor_id,
      resolved_at = case
        when cleaned_status in ('resolved', 'rejected') then now()
        else null
      end
  where id = p_request_id;

  insert into public.audit_logs (actor_id, action, target_type, target_id, metadata)
  values (
    actor_id,
    'privacy.correction_reviewed',
    'data_correction_request',
    p_request_id::text,
    jsonb_build_object(
      'target_user_id', req.user_id,
      'previous_status', req.status,
      'new_status', cleaned_status
    )
  );

  insert into public.notifications (user_id, category, title, body, href)
  values (
    req.user_id,
    'security',
    case cleaned_status
      when 'in_review' then 'Data correction request in review'
      when 'resolved' then 'Data correction request resolved'
      else 'Data correction request rejected'
    end,
    case cleaned_status
      when 'in_review' then 'An administrator is reviewing your correction request for ' || req.field_name || '.'
      when 'resolved' then 'Your correction request for ' || req.field_name || ' was resolved: ' || cleaned_notes
      else 'Your correction request for ' || req.field_name || ' was not approved: ' || cleaned_notes
    end,
    '/dashboard/privacy'
  );
end;
$$;

revoke all on function public.review_data_correction_request(uuid, text, text) from public, anon;
grant execute on function public.review_data_correction_request(uuid, text, text) to authenticated;

create or replace function public.process_account_deletion_request(
  p_request_id uuid,
  p_action text,
  p_resolution_notes text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor_id uuid := (select auth.uid());
  cleaned_action text := lower(btrim(coalesce(p_action, '')));
  cleaned_notes text := nullif(btrim(coalesce(p_resolution_notes, '')), '');
  req public.account_deletion_requests%rowtype;
begin
  if auth.role() is distinct from 'authenticated'
     or actor_id is null
     or not public.has_active_privacy_manager_permission() then
    raise exception 'User-management permission with MFA is required'
      using errcode = '42501';
  end if;

  if cleaned_action not in ('complete', 'cancel') then
    raise exception 'Invalid deletion processing action' using errcode = '22023';
  end if;

  if cleaned_notes is not null and char_length(cleaned_notes) > 2000 then
    raise exception 'Resolution notes cannot exceed 2000 characters' using errcode = '22023';
  end if;

  select * into req
  from public.account_deletion_requests
  where id = p_request_id
  for update;

  if req is null then
    raise exception 'Account deletion request not found' using errcode = '22023';
  end if;

  if req.user_id = actor_id then
    raise exception 'Administrators cannot process their own account deletion request'
      using errcode = '42501';
  end if;

  if req.status <> 'pending' then
    raise exception 'Only pending account deletion requests can be processed'
      using errcode = '22023';
  end if;

  if cleaned_action = 'cancel' then
    update public.account_deletion_requests
    set status = 'cancelled',
        processed_at = now(),
        reviewed_by = actor_id,
        resolution_notes = cleaned_notes
    where id = p_request_id;

    update public.profiles
    set account_status = 'active',
        updated_at = now()
    where id = req.user_id
      and account_status = 'deletion_pending';

    insert into public.audit_logs (actor_id, action, target_type, target_id, metadata)
    values (
      actor_id,
      'account.deletion_cancelled',
      'account_deletion_request',
      p_request_id::text,
      jsonb_build_object('target_user_id', req.user_id)
    );

    insert into public.notifications (user_id, category, title, body, href)
    values (
      req.user_id,
      'security',
      'Account deletion request cancelled',
      coalesce(
        'Your pending account deletion request was cancelled: ' || cleaned_notes,
        'Your pending account deletion request was cancelled by an administrator.'
      ),
      '/dashboard/privacy'
    );
    return;
  end if;

  -- Guard against removing the sole active President without an explicit
  -- leadership handover, using the same advisory lock as revoke_leadership_role.
  if exists (
    select 1
    from public.leadership_assignments la
    join public.roles r on r.id = la.role_id
    where la.user_id = req.user_id
      and la.revoked_at is null
      and r.key = 'president'
  ) then
    perform pg_advisory_xact_lock(hashtext('leadership:president')::bigint);
    if not exists (
      select 1
      from public.leadership_assignments other_la
      join public.roles r on r.id = other_la.role_id
      where r.key = 'president'
        and other_la.revoked_at is null
        and other_la.user_id is not null
        and other_la.user_id <> req.user_id
    ) then
      raise exception 'Assign another active President before completing deletion of the sole President'
        using errcode = '22023';
    end if;
  end if;

  -- Complete anonymization while preserving required institutional records
  -- (certificates, immutable audit logs, membership/event/contribution histories,
  -- and other users' discussion threads).
  update public.profiles
  set display_name = 'Deleted User',
      username = null,
      bio = null,
      avatar_url = null,
      linkedin_url = null,
      portfolio_url = null,
      skills = '{}'::text[],
      profile_visibility = 'private',
      leaderboard_visible = false,
      account_status = 'deleted',
      updated_at = now()
  where id = req.user_id;

  update public.linked_accounts
  set disconnected_at = coalesce(disconnected_at, now()),
      provider_username = null,
      provider_email = null,
      provider_avatar_url = null,
      updated_at = now()
  where user_id = req.user_id;

  update public.github_accounts
  set disconnected_at = coalesce(disconnected_at, now()),
      username = 'deleted-' || left(id::text, 8),
      profile_url = 'https://github.com/deleted',
      avatar_url = null
  where user_id = req.user_id;

  update public.leadership_assignments
  set revoked_at = now(),
      revoked_by = actor_id
  where user_id = req.user_id
    and revoked_at is null;

  update public.user_permissions
  set revoked_at = now()
  where user_id = req.user_id
    and revoked_at is null;

  update public.project_members
  set status = 'left'
  where user_id = req.user_id
    and status in ('invited', 'active');

  update public.memberships
  set status = 'revoked',
      grace_until = null,
      updated_at = now()
  where user_id = req.user_id
    and status in ('pending', 'approved', 'active', 'expired');

  update public.data_correction_requests
  set status = 'rejected',
      reviewed_by = actor_id,
      resolved_at = now(),
      resolution_notes = 'Closed automatically because account deletion was completed.'
  where user_id = req.user_id
    and status in ('pending', 'in_review');

  delete from public.notifications
  where user_id = req.user_id;

  -- Revoke all active Supabase Auth sessions and refresh tokens and prevent
  -- future logins at the database layer atomically with anonymization.
  delete from auth.refresh_tokens
  where user_id = req.user_id::text;

  delete from auth.sessions
  where user_id = req.user_id;

  update auth.users
  set banned_until = now() + interval '100 years'
  where id = req.user_id;

  update public.account_deletion_requests
  set status = 'completed',
      processed_at = now(),
      reviewed_by = actor_id,
      resolution_notes = cleaned_notes
  where id = p_request_id;

  insert into public.audit_logs (actor_id, action, target_type, target_id, metadata)
  values (
    actor_id,
    'account.deletion_completed',
    'account_deletion_request',
    p_request_id::text,
    jsonb_build_object(
      'target_user_id', req.user_id,
      'anonymized', true,
      'preserved_records', jsonb_build_array(
        'certificates',
        'audit_logs',
        'membership_history',
        'event_registration_status_history',
        'contribution_request_history',
        'project_discussion_posts'
      )
    )
  );
end;
$$;

revoke all on function public.process_account_deletion_request(uuid, text, text) from public, anon;
grant execute on function public.process_account_deletion_request(uuid, text, text) to authenticated;

create or replace function public.list_admin_account_deletion_requests()
returns table (
  id uuid,
  user_id uuid,
  user_email text,
  user_display_name text,
  account_status text,
  status text,
  reason text,
  requested_at timestamptz,
  processed_at timestamptz,
  reviewed_by uuid,
  resolution_notes text
)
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

  return query
  select
    adr.id,
    adr.user_id,
    u.email::text as user_email,
    p.display_name as user_display_name,
    coalesce(p.account_status, 'active') as account_status,
    adr.status,
    adr.reason,
    adr.requested_at,
    adr.processed_at,
    adr.reviewed_by,
    adr.resolution_notes
  from public.account_deletion_requests adr
  left join auth.users u on u.id = adr.user_id
  left join public.profiles p on p.id = adr.user_id
  order by
    case when adr.status = 'pending' then 0 else 1 end asc,
    adr.requested_at desc
  limit 200;
end;
$$;

revoke all on function public.list_admin_account_deletion_requests() from public, anon;
grant execute on function public.list_admin_account_deletion_requests() to authenticated;

create or replace function public.list_admin_data_correction_requests()
returns table (
  id uuid,
  user_id uuid,
  user_email text,
  user_display_name text,
  category text,
  field_name text,
  current_value text,
  requested_value text,
  reason text,
  status text,
  resolution_notes text,
  reviewed_by uuid,
  requested_at timestamptz,
  resolved_at timestamptz
)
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

  return query
  select
    dcr.id,
    dcr.user_id,
    u.email::text as user_email,
    p.display_name as user_display_name,
    dcr.category,
    dcr.field_name,
    dcr.current_value,
    dcr.requested_value,
    dcr.reason,
    dcr.status,
    dcr.resolution_notes,
    dcr.reviewed_by,
    dcr.requested_at,
    dcr.resolved_at
  from public.data_correction_requests dcr
  left join auth.users u on u.id = dcr.user_id
  left join public.profiles p on p.id = dcr.user_id
  order by
    case when dcr.status in ('pending', 'in_review') then 0 else 1 end asc,
    dcr.requested_at desc
  limit 200;
end;
$$;

revoke all on function public.list_admin_data_correction_requests() from public, anon;
grant execute on function public.list_admin_data_correction_requests() to authenticated;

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
    'privacy.correction_reviewed'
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

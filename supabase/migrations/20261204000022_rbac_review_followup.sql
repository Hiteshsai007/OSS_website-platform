-- Hold eligible successor identity records through the handover transaction.
-- A later independent unlink can still remove access; privileged repair is separate.
create or replace function public.rbac_has_other_eligible_president(excluded_user_id uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  perform 1 from public.leadership_assignments a
    join public.roles r on r.id = a.role_id and r.key = 'president'
    join public.profiles p on p.id = a.user_id and p.account_status = 'active'
    join auth.users u on u.id = a.user_id and u.email_confirmed_at is not null
    join public.rbac_assignment_github b on b.assignment_id = a.id
    join public.github_accounts ga on ga.user_id = a.user_id and ga.github_account_id = b.github_account_id
      and ga.disconnected_at is null and ga.verified_at is not null
    join auth.identities i on i.user_id = a.user_id and i.provider = 'github' and i.provider_id = b.github_account_id::text
    where a.revoked_at is null and a.user_id is distinct from excluded_user_id
    limit 1 for share of ga, i, u;
  return found;
end;
$$;

-- Whether the active account currently carries a usable President assignment.
create or replace function public.rbac_is_eligible_president(target_user_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.profiles p join auth.users u on u.id=p.id
    where p.id=target_user_id and p.account_status='active' and u.email_confirmed_at is not null)
    and public.rbac_github_eligible_role(target_user_id) = 'president';
$$;
revoke all on function public.rbac_is_eligible_president(uuid) from public, anon, authenticated;

create or replace function public.register_github_role_session(p_user_id uuid, p_session_id uuid, p_github_account_id bigint)
returns void language plpgsql security definer set search_path = '' as $$
declare roster public.rbac_github_roster%rowtype;
begin
  if auth.role() is distinct from 'service_role' then
    raise exception 'Service role required' using errcode = '42501';
  end if;
  if not exists (select 1 from auth.sessions s where s.id = p_session_id and s.user_id = p_user_id)
    or not exists (select 1 from auth.identities i join public.github_accounts ga
      on ga.user_id = i.user_id and ga.github_account_id::text = i.provider_id
      where i.user_id = p_user_id and i.provider = 'github' and i.provider_id = p_github_account_id::text
        and ga.disconnected_at is null and ga.verified_at is not null) then
    raise exception 'GitHub identity or session does not match the account' using errcode = '42501';
  end if;
  perform pg_advisory_xact_lock(hashtext('leadership:president')::bigint);
  insert into public.rbac_github_sessions (session_id, user_id, github_account_id)
  values (p_session_id, p_user_id, p_github_account_id)
  on conflict (session_id) do update set user_id = excluded.user_id, github_account_id = excluded.github_account_id, verified_at = now();

  select * into roster from public.rbac_github_roster where github_account_id = p_github_account_id for update;
  if found and roster.claimed_at is null then
    -- A manual assignment/revocation takes precedence over roster bootstrap.
    -- Bind an existing active matching designation without changing its role.
    -- A prior binding to a different GitHub ID is never overwritten.
    if not exists (select 1 from public.leadership_assignments a
       where a.user_id = p_user_id and (a.assigned_by is not null or a.revoked_by is not null)) then
      insert into public.rbac_assignment_github (assignment_id, github_account_id)
      select a.id, p_github_account_id from public.leadership_assignments a
      join public.roles r on r.id = a.role_id
      where a.user_id = p_user_id and r.key = roster.role_key and a.revoked_at is null
      on conflict (assignment_id) do nothing;
      if not exists (select 1 from public.leadership_assignments a join public.roles r on r.id = a.role_id
         where a.user_id = p_user_id and r.key = roster.role_key) then
        insert into public.leadership_assignments (user_id, role_id)
        select p_user_id, r.id from public.roles r where r.key = roster.role_key;
      end if;
    end if;
    update public.rbac_github_roster set claimed_at = now(), claimed_user_id = p_user_id
    where github_account_id = p_github_account_id;
  end if;
end;
$$;

create or replace function public.guard_rbac_president_account()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform pg_advisory_xact_lock(hashtext('leadership:president')::bigint);
  if new.account_status is distinct from old.account_status
    and new.account_status in ('restricted','suspended','deletion_pending','deleted')
    and public.rbac_is_eligible_president(old.id)
    and auth.role() = 'authenticated' then
    -- A President may request their own deletion after an eligible handover;
    -- other restrictions require a different, currently authorized President.
    if not (new.account_status = 'deletion_pending' and (select auth.uid()) = old.id)
      and ((select auth.uid()) = old.id or public.current_platform_role() <> 'president'
           or not public.has_permission('users.manage')) then
      raise exception 'President accounts require another President to authorize restrictions' using errcode = '42501';
    end if;
    if not public.rbac_has_other_eligible_president(old.id) then
      raise exception 'Assign another active President before restricting this account' using errcode = '22023';
    end if;
  end if;
  return new;
end;
$$;

create or replace function public.request_account_deletion(p_reason text default null)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor_id uuid := (select auth.uid());
  cleaned_reason text := left(nullif(btrim(coalesce(p_reason, '')), ''), 500);
  current_status text;
  req_id uuid;
begin
  if actor_id is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;

  perform pg_advisory_xact_lock(hashtext('leadership:president')::bigint);

  select p.account_status into current_status
  from public.profiles p
  where p.id = actor_id
  for update;

  if current_status is null then
    raise exception 'Profile not found' using errcode = '22023';
  end if;

  if current_status in ('suspended', 'deleted') then
    raise exception 'Cannot request deletion for a suspended or deleted account' using errcode = '42501';
  end if;

  if public.rbac_is_eligible_president(actor_id)
     and not public.rbac_has_other_eligible_president(actor_id) then
    raise exception 'Assign another active President before requesting account deletion' using errcode = '22023';
  end if;

  select id into req_id
  from public.account_deletion_requests
  where user_id = actor_id
    and status = 'pending';

  if req_id is null then
    insert into public.account_deletion_requests (user_id, status, reason)
    values (actor_id, 'pending', cleaned_reason)
    returning id into req_id;
  end if;

  update public.profiles
  set account_status = 'deletion_pending',
      updated_at = now()
  where id = actor_id;

  insert into public.audit_logs (actor_id, action, target_type, target_id, metadata)
  values (
    actor_id,
    'account.deletion_requested',
    'account_deletion_request',
    req_id::text,
    jsonb_build_object('has_reason', cleaned_reason is not null)
  );

  return req_id;
end;
$$;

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
  perform pg_advisory_xact_lock(hashtext('leadership:president')::bigint);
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
    if exists (select 1 from public.profiles p where p.id = req.user_id and p.account_status = 'deletion_pending')
       and public.rbac_github_eligible_role(req.user_id) = 'president'
       and not public.has_permission('leadership.assign') then
      raise exception 'A President must cancel deletion for a President account' using errcode = '42501';
    end if;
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

  if exists (select 1 from public.leadership_assignments a where a.user_id = req.user_id and a.revoked_at is null)
    and not public.has_permission('leadership.assign') then
    raise exception 'A President must complete deletion for users with leadership roles' using errcode = '42501';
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
    if not public.rbac_has_other_eligible_president(req.user_id) then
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

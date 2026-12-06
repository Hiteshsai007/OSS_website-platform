-- Keep Auth updates and account deletion in the same row-lock order.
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

  -- Auth updates lock auth.users before their audit triggers lock profiles.
  -- Take the same order before either cancellation or anonymization.
  perform 1 from auth.users where id = req.user_id for update;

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

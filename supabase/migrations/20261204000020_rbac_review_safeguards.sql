-- A handover counts only a President who can actually authenticate: an active,
-- email-verified account with an active, correctly bound GitHub identity.
create or replace function public.rbac_has_other_eligible_president(excluded_user_id uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  return exists (
    select 1 from public.leadership_assignments a
    join public.roles r on r.id = a.role_id and r.key = 'president'
    join public.profiles p on p.id = a.user_id and p.account_status = 'active'
    join auth.users u on u.id = a.user_id and u.email_confirmed_at is not null
    join public.rbac_assignment_github b on b.assignment_id = a.id
    join public.github_accounts ga on ga.user_id = a.user_id and ga.github_account_id = b.github_account_id
      and ga.disconnected_at is null and ga.verified_at is not null
    join auth.identities i on i.user_id = a.user_id and i.provider = 'github' and i.provider_id = b.github_account_id::text
    where a.revoked_at is null and a.user_id is distinct from excluded_user_id
  );
end;
$$;
revoke all on function public.rbac_has_other_eligible_president(uuid) from public, anon, authenticated;

-- Serialize before row locks are acquired, then recheck the actor and target
-- inside the row trigger. This prevents concurrent cross-restrictions/handover.
create or replace function public.lock_president_transitions()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform pg_advisory_xact_lock(hashtext('leadership:president')::bigint);
  return null;
end;
$$;
revoke all on function public.lock_president_transitions() from public, anon, authenticated;
create trigger lock_president_profile_transitions before update of account_status on public.profiles
for each statement execute function public.lock_president_transitions();
create trigger lock_president_assignment_transitions before insert or update or delete on public.leadership_assignments
for each statement execute function public.lock_president_transitions();

create or replace function public.guard_rbac_leadership_changes()
returns trigger language plpgsql security definer set search_path = '' as $$
declare target uuid; role_key text;
begin
  perform pg_advisory_xact_lock(hashtext('leadership:president')::bigint);
  target := case when tg_op = 'INSERT' then new.user_id else old.user_id end;
  if auth.role() = 'authenticated' then
    if (select auth.uid()) is null or target = (select auth.uid())
       or public.current_platform_role() <> 'president'
       or not public.has_permission('leadership.assign') then
      raise exception 'Only the President may change another user''s role' using errcode = '42501';
    end if;
    if tg_op = 'UPDATE' and (new.user_id is distinct from old.user_id or new.role_id is distinct from old.role_id) then
      raise exception 'Leadership assignments cannot be reassigned' using errcode = '42501';
    end if;
    if tg_op <> 'INSERT' and old.revoked_at is null then
      select r.key into role_key from public.roles r where r.id = old.role_id;
      if role_key = 'president' and (tg_op = 'DELETE' or new.revoked_at is not null)
         and not public.rbac_has_other_eligible_president(old.user_id) then
        raise exception 'At least one active President must remain assigned' using errcode = '22023';
      end if;
    end if;
    if tg_op = 'INSERT' then
      select r.key into role_key from public.roles r where r.id = new.role_id;
      if role_key not in ('president','vice_president','secretary','joint_secretary','tech_lead','faculty_coordinator') then
        raise exception 'Unsupported leadership role' using errcode = '22023';
      end if;
    end if;
  end if;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end;
$$;

create or replace function public.guard_rbac_president_account()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform pg_advisory_xact_lock(hashtext('leadership:president')::bigint);
  if new.account_status is distinct from old.account_status
    and new.account_status in ('restricted','suspended','deletion_pending','deleted')
    and exists (select 1 from public.leadership_assignments a join public.roles r on r.id = a.role_id
                where a.user_id = old.id and a.revoked_at is null and r.key = 'president')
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

-- Recruiters must be active and verified; the same helper is used by both the
-- reviewer list and reviewer-assignment RPC, so neither accepts an unusable user.
create or replace function public.has_recruitment_permission_for_user(target_user_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from auth.users u join public.profiles p on p.id = u.id
                 where u.id = target_user_id and u.email_confirmed_at is not null and p.account_status = 'active')
    and (public.rbac_user_has_permission(target_user_id, 'recruitment.manage')
         or public.rbac_user_has_permission(target_user_id, 'recruitment.decide'));
$$;

-- Historical means both active and previously revoked rows, without allowing
-- any override to affect authorization. This management RPC is President-only.
create or replace function public.list_permission_override_history()
returns table (user_id uuid, user_email text, user_display_name text, permission_key text,
               effect text, granted_at timestamptz, revoked_at timestamptz)
language plpgsql security definer set search_path = '' as $$
begin
  if auth.role() is distinct from 'authenticated' or (select auth.uid()) is null
    or not public.has_permission('permissions.grant') then
    raise exception 'Permission governance access is required' using errcode = '42501';
  end if;
  return query
  select up.user_id, u.email::text, p.display_name, permission.key, up.effect, up.granted_at, up.revoked_at
  from public.user_permissions up
  join public.permissions permission on permission.id = up.permission_id
  left join auth.users u on u.id = up.user_id
  left join public.profiles p on p.id = up.user_id
  order by up.granted_at desc, up.user_id, permission.key;
end;
$$;
revoke all on function public.list_permission_override_history() from public, anon;
grant execute on function public.list_permission_override_history() to authenticated;

create or replace function public.revoke_leadership_role(target_assignment_id uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor_id uuid := (select auth.uid());
  target_assignment public.leadership_assignments%rowtype;
  resolved_role public.roles%rowtype;
begin
  perform pg_advisory_xact_lock(hashtext('leadership:president')::bigint);
  if auth.role() is distinct from 'authenticated'
     or actor_id is null
     or not public.has_permission('leadership.assign') then
    raise exception 'Leadership assignment permission is required'
      using errcode = '42501';
  end if;

  if target_assignment_id is null then
    raise exception 'Leadership assignment was not found'
      using errcode = '22023';
  end if;

  select *
  into target_assignment
  from public.leadership_assignments assignment
  where assignment.id = target_assignment_id
  for update;

  if not found or target_assignment.revoked_at is not null then
    raise exception 'Active leadership assignment was not found'
      using errcode = '22023';
  end if;

  if target_assignment.user_id = actor_id then
    raise exception 'You cannot revoke your own leadership assignment'
      using errcode = '42501';
  end if;

  select *
  into resolved_role
  from public.roles role_row
  where role_row.id = target_assignment.role_id;

  if resolved_role.key = 'president' then
    perform pg_advisory_xact_lock(hashtext('leadership:president')::bigint);
    if not public.rbac_has_other_eligible_president(target_assignment.user_id) then
      raise exception 'At least one active President must remain assigned'
        using errcode = '22023';
    end if;
  end if;

  update public.leadership_assignments
  set revoked_by = actor_id,
      revoked_at = now()
  where id = target_assignment.id;

  if target_assignment.user_id is not null and coalesce((
    select preference.in_app_enabled
    from public.notification_preferences preference
    where preference.user_id = target_assignment.user_id
      and preference.category = 'permissions'
  ), true) then
    insert into public.notifications (user_id, category, title, body, href)
    values (
      target_assignment.user_id,
      'permissions',
      'Leadership role revoked',
      'Your ' || resolved_role.name || ' leadership designation was revoked.',
      '/dashboard'
    );
  end if;

  return true;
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

  if exists (select 1 from public.leadership_assignments a join public.roles r on r.id = a.role_id
             where a.user_id = actor_id and a.revoked_at is null and r.key = 'president')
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

revoke execute on function public.request_account_deletion(text) from public, anon;
grant execute on function public.request_account_deletion(text) to authenticated;

create or replace function public.set_managed_membership_status(
  target_membership_id uuid,
  target_status text,
  target_reason text
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  membership_row public.memberships%rowtype;
begin
  perform pg_advisory_xact_lock(hashtext('leadership:president')::bigint);
  if auth.role() is distinct from 'authenticated'
     or (select auth.uid()) is null
     or not public.has_permission('memberships.manage') then
    raise exception 'Membership management permission is required'
      using errcode = '42501';
  end if;
  if target_status is null or target_status not in ('suspended', 'revoked', 'alumni') then
    raise exception 'Choose suspended, revoked, or alumni'
      using errcode = '22023';
  end if;
  if target_reason is null or char_length(btrim(target_reason)) not between 1 and 1000 then
    raise exception 'Provide a reason between 1 and 1,000 characters'
      using errcode = '22023';
  end if;

  select membership.*
  into membership_row
  from public.memberships membership
  where membership.id = target_membership_id
  for update;
  if not found or membership_row.status not in ('active', 'expired', 'suspended') then
    raise exception 'Only active or expired memberships can be changed'
      using errcode = '22023';
  end if;
  if membership_row.user_id = (select auth.uid()) then
    raise exception 'You cannot change your own membership status'
      using errcode = '42501';
  end if;
  if membership_row.status = target_status then
    raise exception 'Membership already has that status'
      using errcode = '22023';
  end if;

  if exists (select 1 from public.leadership_assignments a where a.user_id = membership_row.user_id and a.revoked_at is null)
    and not public.has_permission('leadership.assign') then
    raise exception 'A President must change membership status for users with leadership roles' using errcode = '42501';
  end if;

  update public.memberships
  set status = target_status,
      grace_until = null,
      suspension_reason = case
        when target_status = 'suspended' then 'administrative'
        else null
      end
  where id = target_membership_id;

  update public.membership_renewal_requests
  set status = 'cancelled',
      reviewer_note = 'Cancelled because an administrator changed membership status.',
      reviewed_by = (select auth.uid()),
      reviewed_at = now()
  where membership_id = target_membership_id
    and status = 'pending';

  update public.leadership_assignments
  set revoked_at = now(),
      revoked_by = (select auth.uid())
  where user_id = membership_row.user_id
    and revoked_at is null;

  insert into public.audit_logs (actor_id, action, target_type, target_id, metadata)
  values (
    (select auth.uid()),
    'memberships.status_changed',
    'memberships',
    membership_row.id::text,
    jsonb_build_object(
      'previous_status', membership_row.status,
      'new_status', target_status,
      'reason', btrim(target_reason)
    )
  );

  if coalesce((
    select preference.in_app_enabled
    from public.notification_preferences preference
    where preference.user_id = membership_row.user_id
      and preference.category = 'membership'
  ), true) then
    insert into public.notifications (user_id, category, title, body, href)
    values (
      membership_row.user_id,
      'membership',
      case target_status
        when 'suspended' then 'Membership suspended'
        when 'revoked' then 'Membership revoked'
        else 'Membership status changed to alumni'
      end,
      'An administrator changed your membership status. Contact the club if you have questions.',
      '/dashboard/membership'
    );
  end if;

  return true;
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


-- Membership expiry retains leadership and historical overrides.
create or replace function public.process_membership_lifecycle()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  policy public.membership_lifecycle_settings%rowtype;
  reminders_created integer := 0;
  expired_count integer := 0;
  suspended_count integer := 0;
begin
  if auth.role() is distinct from 'service_role' then
    raise exception 'Service role is required to process membership lifecycle'
      using errcode = '42501';
  end if;

  select settings.*
  into policy
  from public.membership_lifecycle_settings settings
  where settings.singleton;
  if not found then
    raise exception 'Membership lifecycle policy has not been configured'
      using errcode = '22023';
  end if;

  with due_reminders as (
    select
      membership.id as membership_id,
      membership.user_id,
      reminder_day as reminder_days,
      (membership.expires_at at time zone 'UTC')::date - 1 as cycle_expires_at
    from public.memberships membership
    cross join unnest(policy.expiry_reminder_days) as reminder(reminder_day)
    where membership.status = 'active'
      and membership.expires_at is not null
      and (membership.expires_at at time zone 'UTC')::date - 1 - current_date <= reminder_day
      and (membership.expires_at at time zone 'UTC')::date - 1 - current_date > coalesce((
        select max(lower_reminder.reminder_day)
        from unnest(policy.expiry_reminder_days) as lower_reminder(reminder_day)
        where lower_reminder.reminder_day < reminder.reminder_day
      ), 0)
  ),
  created_notices as (
    insert into public.membership_lifecycle_notices (
      membership_id, user_id, notice_type, reminder_days, cycle_expires_at
    )
    select membership_id, user_id, 'expiry_reminder', reminder_days, cycle_expires_at
    from due_reminders
    on conflict do nothing
    returning membership_id, user_id, reminder_days
  )
  insert into public.notifications (user_id, category, title, body, href)
  select
    notice.user_id,
    'membership',
    'Membership expiry reminder',
    'Your membership is approaching its expiration date. Submit a renewal request from your membership dashboard.',
    '/dashboard/membership'
  from created_notices notice
  where coalesce((
    select preference.in_app_enabled
    from public.notification_preferences preference
    where preference.user_id = notice.user_id
      and preference.category = 'membership'
  ), true);
  get diagnostics reminders_created = row_count;

  with expired_memberships as (
    update public.memberships membership
    set status = 'expired',
        grace_until = membership.expires_at + make_interval(days => policy.grace_period_days),
        suspension_reason = null
    where membership.status = 'active'
      and membership.expires_at is not null
      and membership.expires_at <= now()
    returning membership.id, membership.user_id, membership.expires_at
  ),
  created_notices as (
    insert into public.membership_lifecycle_notices (
      membership_id, user_id, notice_type, cycle_expires_at
    )
    select id, user_id, 'expired', (expires_at at time zone 'UTC')::date - 1
    from expired_memberships
    on conflict do nothing
    returning user_id
  )
  insert into public.notifications (user_id, category, title, body, href)
  select
    notice.user_id,
    'membership',
    'Membership expired',
    case when policy.grace_period_days > 0
      then 'Your membership has expired. Your access remains active during the configured grace period; submit a renewal request.'
      else 'Your membership has expired. Submit a renewal request or contact the club.'
    end,
    '/dashboard/membership'
  from created_notices notice
  where coalesce((
    select preference.in_app_enabled
    from public.notification_preferences preference
    where preference.user_id = notice.user_id
      and preference.category = 'membership'
  ), true);
  get diagnostics expired_count = row_count;

  with suspended_memberships as (
    update public.memberships membership
    set status = 'suspended',
        grace_until = null,
        suspension_reason = 'expiry'
    where membership.status = 'expired'
      and (membership.grace_until is null or membership.grace_until <= now())
    returning membership.id, membership.user_id, membership.expires_at
  ),
  suspension_audit as (
    insert into public.audit_logs (actor_id, action, target_type, target_id, metadata)
    select
      null,
      'memberships.expiry_suspended',
      'memberships',
      membership.id::text,
      jsonb_build_object('reason', 'configured grace period ended')
    from suspended_memberships membership
    returning id
  ),
  created_notices as (
    insert into public.membership_lifecycle_notices (
      membership_id, user_id, notice_type, cycle_expires_at
    )
    select id, user_id, 'grace_ended', (expires_at at time zone 'UTC')::date - 1
    from suspended_memberships
    on conflict do nothing
    returning user_id
  )
  insert into public.notifications (user_id, category, title, body, href)
  select
    notice.user_id,
    'membership',
    'Membership access suspended',
    'The membership grace period has ended. An approved renewal is required to restore member access.',
    '/dashboard/membership'
  from created_notices notice
  where coalesce((
    select preference.in_app_enabled
    from public.notification_preferences preference
    where preference.user_id = notice.user_id
      and preference.category = 'membership'
  ), true);
  get diagnostics suspended_count = row_count;

  return jsonb_build_object(
    'expiry_reminder_notifications', reminders_created,
    'expired_notifications', expired_count,
    'grace_end_notifications', suspended_count
  );
end;
$$;


-- Supabase auth.users.email is varchar, while this RPC returns text.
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
         user_row.email::text,
         profile.display_name,
         public.rbac_user_has_permission(user_row.id, 'recruitment.decide')
  from auth.users user_row
  left join public.profiles profile on profile.id = user_row.id
  where user_row.email_confirmed_at is not null
    and public.has_recruitment_permission_for_user(user_row.id)
  order by coalesce(profile.display_name, user_row.email), user_row.email;
end;
$$;

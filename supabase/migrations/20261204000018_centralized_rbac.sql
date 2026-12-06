-- Central authorization remains in the existing roles/role_permissions tables.
-- Existing assignments and override records are retained for audit. Only the
-- highest recognized designation grants permissions; overrides no longer alter
-- access, so they cannot grant privileges to members or split identical roles.
create or replace function public.rbac_effective_role(target_user_id uuid)
returns text language sql stable security definer set search_path = '' as $$
  select coalesce((
    select r.key
    from public.leadership_assignments a
    join public.roles r on r.id = a.role_id
    where a.user_id = target_user_id and a.revoked_at is null
      and r.key in ('president','vice_president','secretary','joint_secretary','tech_lead','member')
    order by case r.key when 'president' then 1 when 'vice_president' then 2
      when 'secretary' then 3 when 'joint_secretary' then 4
      when 'tech_lead' then 5 else 6 end
    limit 1
  ), 'member');
$$;
revoke all on function public.rbac_effective_role(uuid) from public, anon, authenticated;

-- One authoritative matrix, replacing previously scattered/cross-joined grants.
-- Faculty Coordinator and other existing designations remain as records, not
-- elevated platform roles. No user or leadership assignment is changed.
delete from public.role_permissions;
insert into public.role_permissions (role_id, permission_id)
select r.id, p.id from public.roles r cross join public.permissions p
where r.key = 'president'
   or (r.key = 'vice_president' and p.key in (
     'admin.access','users.read','users.manage','memberships.read','memberships.manage',
     'events.manage','projects.manage','projects.manage.technical','announcements.manage',
     'announcements.approve','recruitment.manage','recruitment.decide','community.moderate',
     'analytics.view','audit.read','contact.manage','content.manage','sponsors.manage',
     'sponsors.approve','profiles.moderate','achievements.manage','leaderboard.manage'
   ))
   or (r.key = 'vice_president' and p.key like 'issues.%')
   or (r.key = 'secretary' and p.key in (
     'admin.access','memberships.read','memberships.manage','events.manage',
     'announcements.manage','recruitment.manage','analytics.view','contact.manage','content.manage'
   ))
   or (r.key = 'joint_secretary' and p.key in (
     'admin.access','memberships.read','events.manage','announcements.manage',
     'recruitment.manage','analytics.view','contact.manage'
   ))
   or (r.key = 'tech_lead' and p.key in (
     'admin.access','projects.manage','projects.manage.technical','analytics.view'
   ))
   or (r.key = 'tech_lead' and p.key like 'issues.%')
   or (r.key = 'member' and p.key in (
     'issues.view','issues.create','issues.edit_own','issues.comment','issues.attach_files'
   ));

-- Internal, role-only check for notification/reviewer selection without MFA.
create or replace function public.rbac_user_has_permission(target_user_id uuid, required_permission text)
returns boolean language sql stable security definer set search_path = '' as $$
  select target_user_id is not null and exists (
    select 1 from public.roles r
    join public.role_permissions rp on rp.role_id = r.id
    join public.permissions p on p.id = rp.permission_id
    where r.key = public.rbac_effective_role(target_user_id)
      and p.key = required_permission
  );
$$;
revoke all on function public.rbac_user_has_permission(uuid, text) from public, anon, authenticated;

create or replace function public.current_platform_role()
returns text language sql stable security definer set search_path = '' as $$
  select public.rbac_effective_role((select auth.uid()));
$$;
revoke all on function public.current_platform_role() from public, anon;
grant execute on function public.current_platform_role() to authenticated;

create or replace function public.has_permission(required_permission text)
returns boolean language sql stable security definer set search_path = '' as $$
  select auth.role() = 'authenticated' and (select auth.uid()) is not null
    and exists (
      select 1 from auth.users u join public.profiles pr on pr.id = u.id
      where u.id = (select auth.uid()) and u.email_confirmed_at is not null
        and pr.account_status = 'active'
    )
    and (public.current_platform_role() = 'member' or coalesce((select auth.jwt() ->> 'aal'), 'aal1') = 'aal2')
    and public.rbac_user_has_permission((select auth.uid()), required_permission);
$$;

create or replace function public.requires_mfa()
returns boolean language sql stable security definer set search_path = '' as $$
  select (select auth.uid()) is not null and public.rbac_effective_role((select auth.uid())) <> 'member';
$$;

-- Guards apply even inside SECURITY DEFINER RPCs, preventing membership and
-- privacy workflows from becoming a route around the role-management rules.
create or replace function public.guard_rbac_leadership_changes()
returns trigger language plpgsql security definer set search_path = '' as $$
declare target uuid; role_key text;
begin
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
      if role_key = 'president' and (tg_op = 'DELETE' or new.revoked_at is not null) then
        perform pg_advisory_xact_lock(hashtext('leadership:president')::bigint);
        if not exists (
          select 1 from public.leadership_assignments a join public.roles r on r.id = a.role_id
          where r.key = 'president' and a.revoked_at is null and a.user_id is not null and a.id <> old.id
        ) then
          raise exception 'At least one active President must remain assigned' using errcode = '22023';
        end if;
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
create trigger guard_rbac_leadership_changes before insert or update or delete on public.leadership_assignments
for each row execute function public.guard_rbac_leadership_changes();

-- President accounts may only be administratively restricted or deleted by a
-- different authenticated President. Normal profile edits are unaffected.
create or replace function public.guard_rbac_president_account()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.account_status is distinct from old.account_status
    and new.account_status in ('restricted','suspended','deleted')
    and exists (select 1 from public.leadership_assignments a join public.roles r on r.id = a.role_id
                where a.user_id = old.id and a.revoked_at is null and r.key = 'president')
    and auth.role() = 'authenticated'
    and ((select auth.uid()) = old.id or public.current_platform_role() <> 'president'
         or not public.has_permission('users.manage')) then
    raise exception 'President accounts require another President to authorize restrictions' using errcode = '42501';
  end if;
  return new;
end;
$$;
create trigger guard_rbac_president_account before update of account_status on public.profiles
for each row execute function public.guard_rbac_president_account();

-- Preserve the historic catalog, but prevent any new ineffective overrides.
create or replace function public.set_user_permission(target_user_id uuid, permission_key text, granted boolean)
returns void language plpgsql security definer set search_path = '' as $$
begin
  raise exception 'Individual permission overrides are disabled; assign a supported role instead' using errcode = '42501';
end;
$$;
create or replace function public.clear_user_permission_override(target_user_id uuid, permission_key text)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  raise exception 'Individual permission overrides are retained for audit and cannot be changed' using errcode = '42501';
end;
$$;

-- Preserve MFA prompting for project leads while removing legacy override-based
-- elevation from the global project reviewer check.
create or replace function public.has_project_participation_review_role(p_project_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select p_project_id is not null and auth.role() = 'authenticated'
    and exists (select 1 from auth.users u join public.profiles pr on pr.id = u.id
                where u.id = (select auth.uid()) and u.email_confirmed_at is not null and pr.account_status = 'active')
    and (public.rbac_user_has_permission((select auth.uid()), 'projects.manage')
         or exists (select 1 from public.project_members pm where pm.project_id = p_project_id
                    and pm.user_id = (select auth.uid()) and pm.status = 'active' and pm.role in ('lead','maintainer')));
$$;
create or replace function public.has_recruitment_permission_for_user(target_user_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select public.rbac_user_has_permission(target_user_id, 'recruitment.manage')
      or public.rbac_user_has_permission(target_user_id, 'recruitment.decide');
$$;

create or replace function public.list_my_reviewable_participation_projects()
returns table (
  project_id uuid,
  project_slug text,
  project_title text,
  project_status text,
  pending_count bigint
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  actor_id uuid := (select auth.uid());
  has_global_project_manage boolean := false;
begin
  if auth.role() <> 'authenticated' or actor_id is null then
    return;
  end if;

  if not exists (
    select 1
    from auth.users u
    join public.profiles pr on pr.id = u.id
    where u.id = actor_id
      and u.email_confirmed_at is not null
      and pr.account_status = 'active'
  ) then
    return;
  end if;

  has_global_project_manage := public.rbac_user_has_permission(actor_id, 'projects.manage');

  return query
  select
    p.id as project_id,
    p.slug as project_slug,
    p.title as project_title,
    p.status as project_status,
    count(r.id) filter (where r.status in ('submitted', 'under_review')) as pending_count
  from public.projects p
  left join public.project_participation_requests r on r.project_id = p.id
  where (
    has_global_project_manage
    or exists (
      select 1
      from public.project_members pm
      where pm.project_id = p.id
        and pm.user_id = actor_id
        and pm.status = 'active'
        and pm.role in ('lead', 'maintainer')
    )
  )
  group by p.id, p.slug, p.title, p.status
  having count(r.id) > 0
     or exists (
       select 1
       from public.project_members pm2
       where pm2.project_id = p.id
         and pm2.user_id = actor_id
         and pm2.status = 'active'
         and pm2.role in ('lead', 'maintainer')
     )
  order by pending_count desc, p.title asc;
end;
$$;


-- Membership expiry must not silently change leadership assignments.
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
  revoked_leadership as (
    update public.leadership_assignments assignment
    set revoked_at = now(),
        revoked_by = null
    from suspended_memberships membership
    where assignment.user_id = membership.user_id
      and assignment.revoked_at is null
      and false -- Only a President may change leadership assignments.
    returning assignment.user_id
  ),
  revoked_permissions as (
    update public.user_permissions permission
    set revoked_at = now()
    from suspended_memberships membership
    where permission.user_id = membership.user_id
      and permission.revoked_at is null
      and false -- Legacy overrides are retained for audit.
    returning permission.user_id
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
         public.rbac_user_has_permission(user_row.id, 'recruitment.decide')
  from auth.users user_row
  left join public.profiles profile on profile.id = user_row.id
  where user_row.email_confirmed_at is not null
    and public.has_recruitment_permission_for_user(user_row.id)
  order by coalesce(profile.display_name, user_row.email), user_row.email;
end;
$$;

-- Club-wide membership policy is a global setting, not an operational role privilege.
create or replace function public.update_membership_lifecycle_settings(
  target_grace_period_days integer,
  target_expiry_reminder_days integer[]
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  reminder_count integer;
  distinct_reminder_count integer;
begin
  if auth.role() is distinct from 'authenticated'
     or (select auth.uid()) is null
     or not public.has_permission('settings.manage') then
    raise exception 'Platform settings permission is required'
      using errcode = '42501';
  end if;

  if target_grace_period_days is null or target_grace_period_days not between 0 and 180 then
    raise exception 'Grace period must be between 0 and 180 days'
      using errcode = '22023';
  end if;
  if target_expiry_reminder_days is null
     or cardinality(target_expiry_reminder_days) > 5
     or exists (
       select 1
       from unnest(target_expiry_reminder_days) as reminder(reminder_day)
       where reminder.reminder_day is null
          or reminder.reminder_day not between 1 and 180
     ) then
    raise exception 'Choose up to five reminder offsets between 1 and 180 days'
      using errcode = '22023';
  end if;

  select count(*), count(distinct reminder_day)
  into reminder_count, distinct_reminder_count
  from unnest(target_expiry_reminder_days) as reminder(reminder_day);
  if reminder_count <> distinct_reminder_count then
    raise exception 'Expiry reminder offsets must be unique'
      using errcode = '22023';
  end if;

  insert into public.membership_lifecycle_settings (
    singleton, grace_period_days, expiry_reminder_days, updated_by
  ) values (
    true,
    target_grace_period_days,
    array(
      select distinct reminder.reminder_day
      from unnest(target_expiry_reminder_days) as reminder(reminder_day)
      order by reminder.reminder_day
    ),
    (select auth.uid())
  )
  on conflict (singleton) do update
  set grace_period_days = excluded.grace_period_days,
      expiry_reminder_days = excluded.expiry_reminder_days,
      updated_by = excluded.updated_by,
      updated_at = now();

  insert into public.audit_logs (actor_id, action, target_type, target_id, metadata)
  values (
    (select auth.uid()),
    'membership_lifecycle_settings.updated',
    'membership_lifecycle_settings',
    'true',
    jsonb_build_object(
      'grace_period_days', target_grace_period_days,
      'expiry_reminder_days', array(
        select distinct reminder.reminder_day
        from unnest(target_expiry_reminder_days) as reminder(reminder_day)
        order by reminder.reminder_day
      )
    )
  );

  return true;
end;
$$;

-- Notification recipients must use the same effective-role policy.
create or replace function public.request_membership_renewal(target_member_message text default '')
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor_id uuid := (select auth.uid());
  membership_row public.memberships%rowtype;
  request_id uuid;
begin
  if auth.role() is distinct from 'authenticated' or actor_id is null then
    raise exception 'Sign in before requesting membership renewal'
      using errcode = '42501';
  end if;
  if char_length(coalesce(target_member_message, '')) > 1000 then
    raise exception 'Renewal message must be 1,000 characters or fewer'
      using errcode = '22023';
  end if;

  select membership.*
  into membership_row
  from public.memberships membership
  where membership.user_id = actor_id
  for update;
  if not found then
    raise exception 'No membership record is available to renew'
      using errcode = '22023';
  end if;
  if (
       membership_row.status not in ('active', 'expired')
       and not (
         membership_row.status = 'suspended'
         and membership_row.suspension_reason = 'expiry'
       )
     )
     or membership_row.expires_at is null then
    raise exception 'Only an expiring or expiry-suspended membership can be renewed'
      using errcode = '22023';
  end if;
  if exists (
    select 1
    from public.membership_renewal_requests renewal
    where renewal.membership_id = membership_row.id
      and renewal.status = 'pending'
  ) then
    raise exception 'A renewal request is already awaiting review'
      using errcode = '22023';
  end if;

  insert into public.membership_renewal_requests (membership_id, user_id, member_message)
  values (membership_row.id, actor_id, btrim(coalesce(target_member_message, '')))
  returning id into request_id;

  insert into public.audit_logs (actor_id, action, target_type, target_id, metadata)
  values (
    actor_id,
    'membership_renewal_requests.created',
    'membership_renewal_requests',
    request_id::text,
    jsonb_build_object('membership_id', membership_row.id)
  );

  insert into public.notifications (user_id, category, title, body, href)
  select
    manager.user_id,
    'membership',
    'Membership renewal requested',
    'A member has submitted a renewal request for review.',
    '/admin/memberships'
  from (select distinct user_id from public.leadership_assignments where revoked_at is null and user_id is not null) manager
  join public.profiles manager_profile on manager_profile.id = manager.user_id
  where manager.user_id <> actor_id
    and manager_profile.account_status = 'active'
    and public.rbac_user_has_permission(manager.user_id, 'memberships.manage')
    and coalesce((
      select preference.in_app_enabled
      from public.notification_preferences preference
      where preference.user_id = manager.user_id
        and preference.category = 'membership'
    ), true);

  return request_id;
end;
$$;

create or replace function public.submit_project_participation_request(
  p_project_id uuid,
  p_desired_role text default 'contributor',
  p_motivation text default '',
  p_skills text[] default '{}'::text[],
  p_availability text default '',
  p_portfolio_url text default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor_id uuid := (select auth.uid());
  actor_name text;
  proj_rec public.projects%rowtype;
  norm_role text := lower(btrim(coalesce(p_desired_role, 'contributor'), E' \t\r\n\f\v'));
  norm_motivation text := btrim(coalesce(p_motivation, ''), E' \t\r\n\f\v');
  norm_availability text := btrim(coalesce(p_availability, ''), E' \t\r\n\f\v');
  norm_portfolio text := nullif(btrim(coalesce(p_portfolio_url, ''), E' \t\r\n\f\v'), '');
  norm_skills text[] := '{}'::text[];
  raw_skill text;
  cleaned_skill text;
  seen_skills text[] := '{}'::text[];
  is_already_active boolean := false;
  new_request_id uuid;
  reviewer_rec record;
  notified_any_team_reviewer boolean := false;
begin
  if auth.role() <> 'authenticated' or actor_id is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;

  -- Require verified email and active account status
  select coalesce(nullif(btrim(pr.display_name), ''), 'A contributor')
  into actor_name
  from auth.users u
  join public.profiles pr on pr.id = u.id
  where u.id = actor_id
    and u.email_confirmed_at is not null
    and pr.account_status = 'active';

  if not found then
    raise exception 'A verified, active account is required to request project participation'
      using errcode = '42501';
  end if;

  if p_project_id is null then
    raise exception 'Project not found or not accepting participation requests'
      using errcode = '42501';
  end if;

  -- Lock project row for share to read consistent visibility/status
  select *
  into proj_rec
  from public.projects p
  where p.id = p_project_id
  for share;

  -- Enforce project visibility strictly without leaking existence of private ('members') projects
  if not found then
    raise exception 'Project not found or not accepting participation requests'
      using errcode = '42501';
  end if;

  select exists (
    select 1
    from public.project_members pm
    where pm.project_id = proj_rec.id
      and pm.user_id = actor_id
      and pm.status = 'active'
  )
  into is_already_active;

  if proj_rec.visibility = 'members' and not is_already_active then
    raise exception 'Project not found or not accepting participation requests'
      using errcode = '42501';
  end if;

  if is_already_active then
    raise exception 'You are already an active member of this project'
      using errcode = '23505';
  end if;

  if proj_rec.status not in ('planning', 'active') then
    raise exception 'Project not found or not accepting participation requests'
      using errcode = '22023';
  end if;

  -- Validate structured payload
  if norm_role not in ('contributor', 'maintainer') then
    raise exception 'Desired role must be contributor or maintainer'
      using errcode = '22023';
  end if;

  if char_length(norm_motivation) not between 20 and 2000 then
    raise exception 'Motivation must be between 20 and 2000 characters'
      using errcode = '22023';
  end if;

  if char_length(norm_availability) > 300 then
    raise exception 'Availability must be 300 characters or fewer'
      using errcode = '22023';
  end if;

  if norm_portfolio is not null
     and (
       char_length(norm_portfolio) > 500
       or norm_portfolio !~ '^https://[^[:space:]/]+(/[^[:space:]]*)?$'
     ) then
    raise exception 'Portfolio URL must be a valid https:// URL'
      using errcode = '22023';
  end if;

  if p_skills is not null then
    foreach raw_skill in array p_skills loop
      cleaned_skill := btrim(coalesce(raw_skill, ''), E' \t\r\n\f\v');
      if cleaned_skill <> '' then
        if char_length(cleaned_skill) > 40 then
          raise exception 'Each skill must be 40 characters or fewer'
            using errcode = '22023';
        end if;
        if not (lower(cleaned_skill) = any(seen_skills)) then
          if cardinality(norm_skills) >= 15 then
            raise exception 'You can list at most 15 skills'
              using errcode = '22023';
          end if;
          seen_skills := array_append(seen_skills, lower(cleaned_skill));
          norm_skills := array_append(norm_skills, cleaned_skill);
        end if;
      end if;
    end loop;
  end if;

  -- Explicit duplicate check (backed by partial unique index for concurrency safety)
  if exists (
    select 1
    from public.project_participation_requests r
    where r.project_id = proj_rec.id
      and r.user_id = actor_id
      and r.status in ('submitted', 'under_review')
  ) then
    raise exception 'You already have an active participation request for this project'
      using errcode = '23505';
  end if;

  insert into public.project_participation_requests (
    project_id,
    user_id,
    status,
    desired_role,
    motivation,
    skills,
    availability,
    portfolio_url
  ) values (
    proj_rec.id,
    actor_id,
    'submitted',
    norm_role,
    norm_motivation,
    norm_skills,
    norm_availability,
    norm_portfolio
  )
  returning id into new_request_id;

  insert into public.project_participation_request_history (
    request_id,
    project_id,
    actor_id,
    from_status,
    to_status,
    note
  ) values (
    new_request_id,
    proj_rec.id,
    actor_id,
    null,
    'submitted',
    'Requested to join as ' || norm_role
  );

  insert into public.audit_logs (actor_id, action, target_type, target_id, metadata)
  values (
    actor_id,
    'project_participation_request.submitted',
    'project_participation_request',
    new_request_id::text,
    jsonb_build_object(
      'project_id', proj_rec.id,
      'project_slug', proj_rec.slug,
      'desired_role', norm_role
    )
  );

  -- Confirmation notification to requester (preference-aware)
  perform public.internal_notify_project_participation(
    actor_id,
    'Participation request submitted',
    format('Your request to join %s as a %s has been submitted for review.', proj_rec.title, norm_role),
    '/dashboard/projects'
  );

  -- Notify active project leads & maintainers (preference-aware)
  for reviewer_rec in
    select distinct pm.user_id
    from public.project_members pm
    join public.profiles pr on pr.id = pm.user_id
    where pm.project_id = proj_rec.id
      and pm.status = 'active'
      and pm.role in ('lead', 'maintainer')
      and pm.user_id <> actor_id
      and pr.account_status = 'active'
  loop
    notified_any_team_reviewer := true;
    perform public.internal_notify_project_participation(
      reviewer_rec.user_id,
      'New project participation request',
      format('%s requested to join %s as a %s.', actor_name, proj_rec.title, norm_role),
      '/dashboard/projects/' || proj_rec.id::text || '/requests'
    );
  end loop;

  -- If the project has no active lead/maintainer yet, notify active project managers
  if not notified_any_team_reviewer then
    for reviewer_rec in
      select distinct mgr.user_id
      from (select distinct user_id from public.leadership_assignments where revoked_at is null and user_id is not null) mgr
      join public.profiles pr on pr.id = mgr.user_id
      where mgr.user_id <> actor_id
        and pr.account_status = 'active'
        and public.rbac_user_has_permission(mgr.user_id, 'projects.manage')
    loop
      perform public.internal_notify_project_participation(
        reviewer_rec.user_id,
        'New project participation request',
        format('%s requested to join %s as a %s.', actor_name, proj_rec.title, norm_role),
        '/dashboard/projects/' || proj_rec.id::text || '/requests'
      );
    end loop;
  end if;

  return new_request_id;
end;
$$;

create or replace function public.list_admin_users()
returns table (
  user_id uuid,
  email text,
  display_name text,
  email_verified boolean,
  student_verified_at timestamptz,
  github_username text,
  membership_status text,
  active_roles jsonb,
  permission_overrides jsonb,
  created_at timestamptz
)
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.role() is distinct from 'authenticated'
     or (select auth.uid()) is null
     or not (
       public.has_permission('users.read')
       or public.has_permission('roles.manage')
       or public.has_permission('leadership.assign')
       or public.has_permission('permissions.grant')
     ) then
    raise exception 'User governance permission is required'
      using errcode = '42501';
  end if;

  return query
  select user_row.id,
         user_row.email::text,
         profile.display_name,
         user_row.email_confirmed_at is not null,
         profile.student_verified_at,
         github_account.username,
         membership.status,
         coalesce((
           select jsonb_agg(
             jsonb_build_object(
               'assignment_id', assignment.id,
               'role_key', role_row.key,
               'role_name', role_row.name,
               'assigned_at', assignment.assigned_at
             )
             order by assignment.assigned_at desc
           )
           from public.leadership_assignments assignment
           join public.roles role_row on role_row.id = assignment.role_id
           where assignment.user_id = user_row.id
             and assignment.revoked_at is null
         ), '[]'::jsonb),
         coalesce((
           select jsonb_agg(
             jsonb_build_object(
               'permission_key', permission_row.key,
               'effect', user_perm.effect,
               'granted_at', user_perm.granted_at
             )
             order by permission_row.key
           )
           from public.user_permissions user_perm
           join public.permissions permission_row on permission_row.id = user_perm.permission_id
           where user_perm.user_id = user_row.id
             and user_perm.revoked_at is null
         ), '[]'::jsonb),
         user_row.created_at
  from auth.users user_row
  left join public.profiles profile on profile.id = user_row.id
  left join public.memberships membership on membership.user_id = user_row.id
  left join public.github_accounts github_account
    on github_account.user_id = user_row.id
   and github_account.disconnected_at is null
  order by user_row.created_at desc
  limit 250;
end;
$$;

create or replace function public.list_governance_roles()
returns table (
  role_id smallint,
  role_key text,
  role_name text,
  permissions text[]
)
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.role() is distinct from 'authenticated'
     or (select auth.uid()) is null
     or not (
       public.has_permission('roles.manage')
       or public.has_permission('leadership.assign')
       or public.has_permission('permissions.grant')
       or public.has_permission('users.read')
     ) then
    raise exception 'Role governance permission is required'
      using errcode = '42501';
  end if;

  return query
  select role_row.id,
         role_row.key,
         role_row.name,
         coalesce(
           array_agg(permission_row.key order by permission_row.key)
             filter (where permission_row.key is not null),
           '{}'::text[]
         )
  from public.roles role_row
  left join public.role_permissions role_permission on role_permission.role_id = role_row.id
  left join public.permissions permission_row on permission_row.id = role_permission.permission_id
  group by role_row.id, role_row.key, role_row.name
  order by role_row.id;
end;
$$;

create or replace function public.list_governance_permissions()
returns table (
  permission_key text,
  description text
)
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.role() is distinct from 'authenticated'
     or (select auth.uid()) is null
     or not (
       public.has_permission('roles.manage')
       or public.has_permission('leadership.assign')
       or public.has_permission('permissions.grant')
       or public.has_permission('users.read')
     ) then
    raise exception 'Permission governance access is required'
      using errcode = '42501';
  end if;

  return query
  select permission_row.key, permission_row.description
  from public.permissions permission_row
  order by permission_row.key;
end;
$$;

create or replace function public.list_leadership_assignments()
returns table (
  assignment_id uuid,
  user_id uuid,
  user_email text,
  user_display_name text,
  role_key text,
  role_name text,
  assigned_by uuid,
  assigned_by_name text,
  assigned_at timestamptz,
  revoked_by uuid,
  revoked_by_name text,
  revoked_at timestamptz
)
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.role() is distinct from 'authenticated'
     or (select auth.uid()) is null
     or not (
       public.has_permission('leadership.assign')
       or public.has_permission('roles.manage')
       or public.has_permission('users.read')
     ) then
    raise exception 'Leadership governance permission is required'
      using errcode = '42501';
  end if;

  return query
  select assignment.id,
         assignment.user_id,
         target_user.email::text,
         target_profile.display_name,
         role_row.key,
         role_row.name,
         assignment.assigned_by,
         coalesce(assigner_profile.display_name, assigner_user.email::text),
         assignment.assigned_at,
         assignment.revoked_by,
         coalesce(revoker_profile.display_name, revoker_user.email::text),
         assignment.revoked_at
  from public.leadership_assignments assignment
  join public.roles role_row on role_row.id = assignment.role_id
  left join auth.users target_user on target_user.id = assignment.user_id
  left join public.profiles target_profile on target_profile.id = assignment.user_id
  left join auth.users assigner_user on assigner_user.id = assignment.assigned_by
  left join public.profiles assigner_profile on assigner_profile.id = assignment.assigned_by
  left join auth.users revoker_user on revoker_user.id = assignment.revoked_by
  left join public.profiles revoker_profile on revoker_profile.id = assignment.revoked_by
  order by (assignment.revoked_at is not null), assignment.assigned_at desc
  limit 200;
end;
$$;

create or replace function public.assign_leadership_role(
  target_user_id uuid,
  target_role_key text
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor_id uuid := (select auth.uid());
  resolved_role public.roles%rowtype;
  new_assignment_id uuid;
begin
  if auth.role() is distinct from 'authenticated'
     or actor_id is null
     or not public.has_permission('leadership.assign') then
    raise exception 'Leadership assignment permission is required'
      using errcode = '42501';
  end if;

  if target_user_id is null then
    raise exception 'Choose a user account'
      using errcode = '22023';
  end if;

  if target_user_id = actor_id then
    raise exception 'You cannot assign a leadership role to yourself'
      using errcode = '42501';
  end if;

  if not exists (
    select 1
    from auth.users user_row
    where user_row.id = target_user_id
      and user_row.email_confirmed_at is not null
  ) then
    raise exception 'Target user must exist and have a verified email address'
      using errcode = '22023';
  end if;

  if target_role_key is null or target_role_key = 'member' then
    raise exception 'Choose a leadership role; use membership management for club member status'
      using errcode = '22023';
  end if;

  select *
  into resolved_role
  from public.roles role_row
  where role_row.key = target_role_key;

  if not found then
    raise exception 'Unknown leadership role'
      using errcode = '22023';
  end if;

  perform pg_advisory_xact_lock(hashtext('leadership:' || target_user_id::text)::bigint);

  if exists (
    select 1
    from public.leadership_assignments assignment
    where assignment.user_id = target_user_id
      and assignment.role_id = resolved_role.id
      and assignment.revoked_at is null
  ) then
    raise exception 'This user already holds that active leadership role'
      using errcode = '22023';
  end if;

  insert into public.leadership_assignments (user_id, role_id, assigned_by)
  values (target_user_id, resolved_role.id, actor_id)
  returning id into new_assignment_id;

  if coalesce((
    select preference.in_app_enabled
    from public.notification_preferences preference
    where preference.user_id = target_user_id
      and preference.category = 'permissions'
  ), true) then
    insert into public.notifications (user_id, category, title, body, href)
    values (
      target_user_id,
      'permissions',
      'Leadership role assigned',
      'You were assigned the ' || resolved_role.name || ' leadership designation.',
      '/dashboard'
    );
  end if;

  return new_assignment_id;
end;
$$;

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
    if not exists (
      select 1
      from public.leadership_assignments other_assignment
      where other_assignment.role_id = resolved_role.id
        and other_assignment.revoked_at is null
        and other_assignment.id <> target_assignment.id
        and other_assignment.user_id is not null
    ) then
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

create or replace function public.clear_user_permission_override(
  target_user_id uuid,
  permission_key text
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor_id uuid := (select auth.uid());
  resolved_permission_id smallint;
begin
  if auth.role() is distinct from 'authenticated'
     or actor_id is null
     or target_user_id = actor_id
     or not public.has_permission('permissions.grant') then
    raise exception 'Permission change is not authorized'
      using errcode = '42501';
  end if;

  if target_user_id is null then
    raise exception 'Choose a user account'
      using errcode = '22023';
  end if;

  select permission_row.id
  into resolved_permission_id
  from public.permissions permission_row
  where permission_row.key = permission_key;

  if resolved_permission_id is null then
    raise exception 'Unknown permission'
      using errcode = '22023';
  end if;

  update public.user_permissions
  set granted_by = actor_id,
      revoked_at = now()
  where user_id = target_user_id
    and permission_id = resolved_permission_id
    and revoked_at is null;

  if not found then
    raise exception 'No active permission override exists for that user'
      using errcode = '22023';
  end if;

  return true;
end;
$$;

create or replace function public.list_audit_logs(
  target_limit integer default 100,
  action_prefix text default null
)
returns table (
  audit_id bigint,
  actor_id uuid,
  actor_email text,
  actor_display_name text,
  action text,
  target_type text,
  target_id text,
  metadata jsonb,
  created_at timestamptz
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  normalized_prefix text := nullif(btrim(coalesce(action_prefix, '')), '');
  escaped_prefix text;
begin
  if auth.role() is distinct from 'authenticated'
     or (select auth.uid()) is null
     or not public.has_permission('audit.read') then
    raise exception 'Audit-log read permission is required'
      using errcode = '42501';
  end if;

  if target_limit is null or target_limit not between 1 and 200 then
    raise exception 'Audit-log limit must be between 1 and 200'
      using errcode = '22023';
  end if;

  if normalized_prefix is not null then
    escaped_prefix := replace(replace(replace(normalized_prefix, '\', '\\'), '%', '\%'), '_', '\_') || '%';
  end if;

  return query
  select log_row.id,
         log_row.actor_id,
         actor_user.email::text,
         actor_profile.display_name,
         log_row.action,
         log_row.target_type,
         log_row.target_id,
         log_row.metadata,
         log_row.created_at
  from public.audit_logs log_row
  left join auth.users actor_user on actor_user.id = log_row.actor_id
  left join public.profiles actor_profile on actor_profile.id = log_row.actor_id
  where escaped_prefix is null or log_row.action like escaped_prefix escape '\'
  order by log_row.created_at desc, log_row.id desc
  limit target_limit;
end;
$$;

revoke execute on function public.list_admin_users() from public, anon;
revoke execute on function public.list_governance_roles() from public, anon;
revoke execute on function public.list_governance_permissions() from public, anon;
revoke execute on function public.list_leadership_assignments() from public, anon;
revoke execute on function public.assign_leadership_role(uuid, text) from public, anon;
revoke execute on function public.revoke_leadership_role(uuid) from public, anon;
revoke execute on function public.clear_user_permission_override(uuid, text) from public, anon;
revoke execute on function public.list_audit_logs(integer, text) from public, anon;

grant execute on function public.list_admin_users() to authenticated;
grant execute on function public.list_governance_roles() to authenticated;
grant execute on function public.list_governance_permissions() to authenticated;
grant execute on function public.list_leadership_assignments() to authenticated;
grant execute on function public.assign_leadership_role(uuid, text) to authenticated;
grant execute on function public.revoke_leadership_role(uuid) to authenticated;
grant execute on function public.clear_user_permission_override(uuid, text) to authenticated;
grant execute on function public.list_audit_logs(integer, text) to authenticated;

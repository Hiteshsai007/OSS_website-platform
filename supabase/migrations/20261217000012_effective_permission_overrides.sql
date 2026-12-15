-- Effective individual permission overrides (issue #17, PRD §5.3).
--
-- The President may grant or revoke individual permissions without changing a
-- person's official designation. Precedence for a (user, permission) pair:
-- an active deny beats everything, then an active grant, then the role matrix.
-- Self-elevation stays structurally blocked: neither grants nor clears may
-- target the caller's own account, and only permissions.grant holders (the
-- President under the central matrix) may write at all. Every write lands in
-- audit_logs through the existing user_permissions_audit trigger.

-- Internal helper: does the user hold an active explicit grant for this
-- permission? Used for the assurance-level rule and by the check below.
create or replace function public.rbac_user_has_override_grant(target_user_id uuid, required_permission text)
returns boolean language sql stable security definer set search_path = '' as $$
  select target_user_id is not null and exists (
    select 1 from public.user_permissions up
    join public.permissions p on p.id = up.permission_id
    where up.user_id = target_user_id
      and p.key = required_permission
      and up.revoked_at is null
      and up.effect = 'grant'
  );
$$;
revoke all on function public.rbac_user_has_override_grant(uuid, text) from public, anon, authenticated;

-- The authoritative permission check: explicit deny overrides the role matrix,
-- an explicit grant supplements it, otherwise the role matrix decides.
create or replace function public.rbac_user_has_permission(target_user_id uuid, required_permission text)
returns boolean language sql stable security definer set search_path = '' as $$
  select target_user_id is not null
    and not exists (
      select 1 from public.user_permissions up
      join public.permissions p on p.id = up.permission_id
      where up.user_id = target_user_id
        and p.key = required_permission
        and up.revoked_at is null
        and up.effect = 'deny'
    )
    and (
      public.rbac_user_has_override_grant(target_user_id, required_permission)
      or exists (
        select 1 from public.roles r
        join public.role_permissions rp on rp.role_id = r.id
        join public.permissions p on p.id = rp.permission_id
        where r.key = public.rbac_effective_role(target_user_id)
          and p.key = required_permission
      )
    );
$$;
revoke all on function public.rbac_user_has_permission(uuid, text) from public, anon, authenticated;

-- Session wrapper (GitHub-session role model of 20261204000019 preserved):
-- the role matrix is keyed on current_platform_role() — the session-bound
-- role — and explicit overrides layer on top of it. A permission reached
-- through an override grant requires MFA just like leadership roles do;
-- plain member permissions from the role matrix stay at assurance level one.
create or replace function public.has_permission(required_permission text)
returns boolean language sql stable security definer set search_path = '' as $$
  select auth.role() = 'authenticated' and (select auth.uid()) is not null
    and exists (select 1 from auth.users u join public.profiles pr on pr.id = u.id
      where u.id = (select auth.uid()) and u.email_confirmed_at is not null and pr.account_status = 'active')
    and (
      (
        public.current_platform_role() = 'member'
        and not public.rbac_user_has_override_grant((select auth.uid()), required_permission)
      )
      or coalesce((select auth.jwt() ->> 'aal'), 'aal1') = 'aal2'
    )
    and (
      not exists (
        select 1 from public.user_permissions up
        join public.permissions p on p.id = up.permission_id
        where up.user_id = (select auth.uid()) and p.key = required_permission
          and up.revoked_at is null and up.effect = 'deny'
      )
      and (
        public.rbac_user_has_override_grant((select auth.uid()), required_permission)
        or exists (
          select 1 from public.roles r join public.role_permissions rp on rp.role_id = r.id
          join public.permissions p on p.id = rp.permission_id
          where r.key = public.current_platform_role() and p.key = required_permission
        )
      )
    );
$$;

-- MFA prompting now covers override holders as well as session-bound roles.
create or replace function public.requires_mfa()
returns boolean language sql stable security definer set search_path = '' as $$
  select (select auth.uid()) is not null
    and (
      public.current_platform_role() <> 'member'
      or exists (
        select 1 from public.user_permissions up
        where up.user_id = (select auth.uid())
          and up.revoked_at is null
          and up.effect = 'grant'
      )
    );
$$;

-- Restore the audited write path (guards unchanged from the original):
-- only permissions.grant holders may write, nobody may change their own rows.
create or replace function public.set_user_permission(
  target_user_id uuid,
  permission_key text,
  granted boolean
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  resolved_permission_id smallint;
begin
  if (select auth.uid()) is null
     or target_user_id = (select auth.uid())
     or granted is null
     or not public.has_permission('permissions.grant') then
    raise exception 'Permission change is not authorized'
      using errcode = '42501';
  end if;

  select p.id into resolved_permission_id
  from public.permissions p
  where p.key = permission_key;

  if resolved_permission_id is null then
    raise exception 'Unknown permission'
      using errcode = '22023';
  end if;

  insert into public.user_permissions (
    user_id, permission_id, granted_by, granted_at, revoked_at, effect
  ) values (
    target_user_id,
    resolved_permission_id,
    (select auth.uid()),
    now(),
    null,
    case when granted then 'grant' else 'deny' end
  )
  on conflict (user_id, permission_id) do update
  set granted_by = excluded.granted_by,
      granted_at = excluded.granted_at,
      revoked_at = null,
      effect = excluded.effect;
end;
$$;

revoke execute on function public.set_user_permission(uuid, text, boolean) from public, anon;
grant execute on function public.set_user_permission(uuid, text, boolean) to authenticated;

-- Restore the audited clear path (same guards, including the self-guard).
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

revoke execute on function public.clear_user_permission_override(uuid, text) from public, anon;
grant execute on function public.clear_user_permission_override(uuid, text) to authenticated;

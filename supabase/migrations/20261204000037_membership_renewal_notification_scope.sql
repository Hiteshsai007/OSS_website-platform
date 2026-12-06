-- The legacy renewal reviewer notices were not scoped to current permissions.
-- Backfill only the exact known producer; personal membership notices are not
-- affected. Existing restrictive RLS and export filtering use this permission.
update public.notifications set required_permission = 'memberships.manage', priority = 'important'
where category = 'membership' and title = 'Membership renewal requested'
  and href = '/admin/memberships' and required_permission is null;

-- Select only verified, active, GitHub-bound effective leadership roles that
-- could later obtain memberships.manage. A live session is not needed until
-- reading the notice; role/session/MFA are rechecked by notification RLS.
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
  -- The Auth row may survive profile anonymization. Serialize with profile
  -- deletion and reject inactive/unverified users before creating new records.
  perform 1 from public.profiles p join auth.users u on u.id = p.id
    where p.id = actor_id and p.account_status = 'active' and u.email_confirmed_at is not null
    for share of p;
  if not found then
    raise exception 'A verified, active account is required to request membership renewal' using errcode = '42501';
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

  insert into public.notifications (user_id, category, title, body, href, required_permission, priority)
  select
    manager.user_id,
    'membership',
    'Membership renewal requested',
    'A member has submitted a renewal request for review.',
    '/admin/memberships', 'memberships.manage', 'important'
  from (select distinct user_id from public.leadership_assignments where revoked_at is null and user_id is not null) manager
  join public.profiles manager_profile on manager_profile.id = manager.user_id
  join auth.users manager_account on manager_account.id = manager.user_id
  where manager.user_id <> actor_id
    and manager_profile.account_status = 'active'
    and manager_account.email_confirmed_at is not null
    and exists (
      select 1 from public.roles r
      join public.role_permissions rp on rp.role_id = r.id
      join public.permissions perm on perm.id = rp.permission_id
      where r.key = public.rbac_github_eligible_role(manager.user_id)
        and perm.key = 'memberships.manage'
    )
    and coalesce((
      select preference.in_app_enabled
      from public.notification_preferences preference
      where preference.user_id = manager.user_id
        and preference.category = 'membership'
    ), true);

  return request_id;
end;
$$;


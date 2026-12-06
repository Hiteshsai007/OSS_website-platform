-- Reviewer selection is prospective: do not require an active sign-in session,
-- but only consider assignments that could authorize a future GitHub session.
-- Resolve one highest supported role, not the union of multiple role grants.
create or replace function public.rbac_github_eligible_role(target_user_id uuid)
returns text language sql stable security definer set search_path = '' as $$
  select coalesce((
    select r.key
    from public.leadership_assignments a
    join public.rbac_assignment_github b on b.assignment_id = a.id
    join public.github_accounts ga on ga.user_id = a.user_id
      and ga.github_account_id = b.github_account_id
      and ga.disconnected_at is null and ga.verified_at is not null
    join auth.identities i on i.user_id = a.user_id and i.provider = 'github'
      and i.provider_id = b.github_account_id::text
    join public.roles r on r.id = a.role_id
    where a.user_id = target_user_id and a.revoked_at is null
      and r.key in ('president', 'vice_president', 'secretary', 'joint_secretary', 'tech_lead')
    order by case r.key when 'president' then 1 when 'vice_president' then 2
      when 'secretary' then 3 when 'joint_secretary' then 4 else 5 end
    limit 1
  ), 'member');
$$;
revoke all on function public.rbac_github_eligible_role(uuid) from public, anon, authenticated;

create or replace function public.has_recruitment_permission_for_user(target_user_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from auth.users u join public.profiles profile on profile.id = u.id
    where u.id = target_user_id and u.email_confirmed_at is not null
      and profile.account_status = 'active'
  ) and exists (
    select 1 from public.roles role_row
    join public.role_permissions rp on rp.role_id = role_row.id
    join public.permissions permission on permission.id = rp.permission_id
    where role_row.key = public.rbac_github_eligible_role(target_user_id)
      and permission.key = 'recruitment.manage'
  );
$$;

create or replace function public.list_recruitment_reviewers()
returns table (user_id uuid, email text, display_name text, can_make_final_decision boolean)
language plpgsql security definer set search_path = '' as $$
begin
  if auth.role() is distinct from 'authenticated'
    or (select auth.uid()) is null
    or not public.has_permission('recruitment.manage') then
    raise exception 'Recruitment-management permission is required' using errcode = '42501';
  end if;
  return query
  select user_row.id, user_row.email::text, profile.display_name,
    exists (
      select 1 from public.roles role_row
      join public.role_permissions rp on rp.role_id = role_row.id
      join public.permissions permission on permission.id = rp.permission_id
      where role_row.key = public.rbac_github_eligible_role(user_row.id)
        and permission.key = 'recruitment.decide'
    )
  from auth.users user_row
  left join public.profiles profile on profile.id = user_row.id
  where public.has_recruitment_permission_for_user(user_row.id)
  order by coalesce(profile.display_name, user_row.email), user_row.email;
end;
$$;

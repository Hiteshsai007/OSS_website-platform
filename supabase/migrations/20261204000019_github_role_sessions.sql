-- Bootstrap only from the stable GitHub IDs displayed on the public team page.
-- Handles can be renamed or recycled and are never used as authorization proof.
create table public.rbac_github_roster (
  github_account_id bigint primary key,
  github_username text not null,
  role_key text not null references public.roles(key),
  claimed_user_id uuid references auth.users(id) on delete set null,
  claimed_at timestamptz
);
alter table public.rbac_github_roster enable row level security;
revoke all on public.rbac_github_roster from public, anon, authenticated;
insert into public.rbac_github_roster (github_account_id, github_username, role_key) values
  (172893304, 'Hiteshsai007', 'president'),
  (182778025, 'Tarun4201', 'vice_president'),
  (254725029, 'harshab054', 'vice_president'),
  (219715763, 'Rakshitha-JK7', 'secretary'),
  (273062099, 'Shreekar-cloud', 'joint_secretary'),
  (205219189, 'Yashwanth-202011', 'tech_lead'),
  (185116051, 'NizzyStark', 'tech_lead');

-- Role grants are bound to a stable GitHub identity, not a mutable user profile.
create table public.rbac_assignment_github (
  assignment_id uuid primary key references public.leadership_assignments(id) on delete cascade,
  github_account_id bigint not null
);
alter table public.rbac_assignment_github enable row level security;
revoke all on public.rbac_assignment_github from public, anon, authenticated;

-- Preserve existing grants, but only bind them when ownership is already verified.
insert into public.rbac_assignment_github (assignment_id, github_account_id)
select a.id, ga.github_account_id
from public.leadership_assignments a
join public.github_accounts ga on ga.user_id = a.user_id and ga.disconnected_at is null and ga.verified_at is not null
join auth.identities i on i.user_id = a.user_id and i.provider = 'github' and i.provider_id = ga.github_account_id::text;

create table public.rbac_github_sessions (
  session_id uuid primary key references auth.sessions(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  github_account_id bigint not null,
  verified_at timestamptz not null default now()
);
alter table public.rbac_github_sessions enable row level security;
revoke all on public.rbac_github_sessions from public, anon, authenticated;

-- An administrator can promote only an account with an authenticated, active
-- GitHub link. Each grant stays bound to that particular GitHub ID.
create or replace function public.bind_leadership_github_identity()
returns trigger language plpgsql security definer set search_path = '' as $$
declare github_id bigint;
begin
  select ga.github_account_id into github_id
  from public.github_accounts ga
  join auth.identities i on i.user_id = ga.user_id and i.provider = 'github' and i.provider_id = ga.github_account_id::text
  where ga.user_id = new.user_id and ga.disconnected_at is null and ga.verified_at is not null;
  if github_id is null then
    if auth.role() = 'authenticated' then
      raise exception 'A verified linked GitHub account is required for a leadership role' using errcode = '22023';
    end if;
    -- Privileged maintenance can retain an unbound historical designation; it
    -- cannot grant access until explicitly bound to a verified identity.
    return new;
  end if;
  insert into public.rbac_assignment_github (assignment_id, github_account_id) values (new.id, github_id);
  return new;
end;
$$;
create trigger bind_leadership_github_identity after insert on public.leadership_assignments
for each row execute function public.bind_leadership_github_identity();

-- This RPC may only be called by the server after it validates the OAuth access
-- token directly against GitHub. Clients must never receive the service key.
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
  insert into public.rbac_github_sessions (session_id, user_id, github_account_id)
  values (p_session_id, p_user_id, p_github_account_id)
  on conflict (session_id) do update set user_id = excluded.user_id, github_account_id = excluded.github_account_id, verified_at = now();

  select * into roster from public.rbac_github_roster where github_account_id = p_github_account_id for update;
  if found and roster.claimed_at is null then
    -- A manual assignment/revocation takes precedence over roster bootstrap.
    -- Bind an existing active matching designation without changing its role.
    -- A prior binding to a different GitHub ID is never overwritten.
    insert into public.rbac_assignment_github (assignment_id, github_account_id)
    select a.id, p_github_account_id from public.leadership_assignments a
    join public.roles r on r.id = a.role_id
    where a.user_id = p_user_id and r.key = roster.role_key and a.revoked_at is null
    on conflict (assignment_id) do nothing;
    if not exists (select 1 from public.leadership_assignments a join public.roles r on r.id = a.role_id
       where a.user_id = p_user_id and (a.assigned_by is not null or a.revoked_by is not null or r.key = roster.role_key)) then
      insert into public.leadership_assignments (user_id, role_id)
      select p_user_id, r.id from public.roles r where r.key = roster.role_key;
    end if;
    update public.rbac_github_roster set claimed_at = now(), claimed_user_id = p_user_id
    where github_account_id = p_github_account_id;
  end if;
end;
$$;
revoke all on function public.register_github_role_session(uuid, uuid, bigint) from public, anon, authenticated;
grant execute on function public.register_github_role_session(uuid, uuid, bigint) to service_role;

create or replace function public.current_platform_role()
returns text language sql stable security definer set search_path = '' as $$
  select coalesce((
    select r.key from public.rbac_github_sessions s
    join auth.identities i on i.user_id = s.user_id and i.provider = 'github' and i.provider_id = s.github_account_id::text
    join public.github_accounts ga on ga.user_id = s.user_id and ga.github_account_id = s.github_account_id and ga.disconnected_at is null and ga.verified_at is not null
    join public.leadership_assignments a on a.user_id = s.user_id and a.revoked_at is null
    join public.rbac_assignment_github binding on binding.assignment_id = a.id and binding.github_account_id = s.github_account_id
    join public.roles r on r.id = a.role_id
    where s.user_id = (select auth.uid()) and s.session_id::text = (select auth.jwt() ->> 'session_id')
      and r.key in ('president','vice_president','secretary','joint_secretary','tech_lead')
    order by case r.key when 'president' then 1 when 'vice_president' then 2 when 'secretary' then 3 when 'joint_secretary' then 4 else 5 end
    limit 1
  ), 'member');
$$;

create or replace function public.has_permission(required_permission text)
returns boolean language sql stable security definer set search_path = '' as $$
  select auth.role() = 'authenticated' and (select auth.uid()) is not null
    and exists (select 1 from auth.users u join public.profiles pr on pr.id = u.id
      where u.id = (select auth.uid()) and u.email_confirmed_at is not null and pr.account_status = 'active')
    and (public.current_platform_role() = 'member' or coalesce((select auth.jwt() ->> 'aal'), 'aal1') = 'aal2')
    and exists (select 1 from public.roles r join public.role_permissions rp on rp.role_id = r.id
      join public.permissions p on p.id = rp.permission_id
      where r.key = public.current_platform_role() and p.key = required_permission);
$$;
create or replace function public.requires_mfa()
returns boolean language sql stable security definer set search_path = '' as $$
  select (select auth.uid()) is not null and public.current_platform_role() <> 'member';
$$;

-- Global project review must use the current session, not merely a user's
-- historical assignments. Project-specific lead/maintainer checks remain scoped.
create or replace function public.has_project_participation_review_role(p_project_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select p_project_id is not null and auth.role() = 'authenticated'
    and exists (select 1 from auth.users u join public.profiles pr on pr.id = u.id
      where u.id = (select auth.uid()) and u.email_confirmed_at is not null and pr.account_status = 'active')
    and (public.current_platform_role() in ('president','vice_president','tech_lead')
      or exists (select 1 from public.project_members pm where pm.project_id = p_project_id
        and pm.user_id = (select auth.uid()) and pm.status = 'active' and pm.role in ('lead','maintainer')));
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
     or not public.has_permission('leadership.assign') then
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
     or not public.has_permission('leadership.assign') then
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

  has_global_project_manage := public.has_permission('projects.manage');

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

create table public.user_settings (
  user_id uuid primary key references auth.users(id) on delete cascade,
  theme text not null default 'dark' check (theme in ('dark', 'light')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.profiles
  add column linkedin_url text,
  add column portfolio_url text,
  add column skills text[] not null default '{}',
  add column github_verified_at timestamptz,
  add column student_verified_at timestamptz;

create table public.linked_accounts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  provider text not null check (provider in ('github', 'google')),
  provider_user_id text not null,
  provider_username text,
  linked_at timestamptz not null default now(),
  disconnected_at timestamptz
);

create index linked_accounts_user_id_idx on public.linked_accounts (user_id);
create unique index linked_accounts_provider_active_unique
  on public.linked_accounts (provider, provider_user_id)
  where disconnected_at is null;
create unique index linked_accounts_user_provider_active_unique
  on public.linked_accounts (user_id, provider)
  where disconnected_at is null;

create table public.github_accounts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  github_account_id bigint not null,
  username text not null,
  profile_url text not null,
  avatar_url text,
  verified_at timestamptz not null default now(),
  disconnected_at timestamptz,
  created_at timestamptz not null default now()
);

create unique index github_accounts_id_active_unique
  on public.github_accounts (github_account_id)
  where disconnected_at is null;
create unique index github_accounts_user_active_unique
  on public.github_accounts (user_id)
  where disconnected_at is null;

create table public.memberships (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null unique references auth.users(id) on delete cascade,
  status text not null default 'pending'
    check (status in ('pending', 'approved', 'active', 'rejected', 'withdrawn', 'expired', 'suspended', 'revoked', 'alumni')),
  invited_by uuid references auth.users(id) on delete set null,
  approved_by uuid references auth.users(id) on delete set null,
  approved_at timestamptz,
  started_at timestamptz,
  expires_at timestamptz,
  grace_until timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (expires_at is null or started_at is null or expires_at > started_at),
  check (grace_until is null or expires_at is null or grace_until >= expires_at)
);

create index memberships_status_expiry_idx on public.memberships (status, expires_at);

alter table public.profiles
  alter column profile_visibility set default 'private';

alter table public.user_permissions
  add column effect text not null default 'grant'
    check (effect in ('grant', 'deny'));

create table public.membership_invitations (
  id uuid primary key default gen_random_uuid(),
  email text not null,
  token_hash text not null unique,
  invited_by uuid references auth.users(id) on delete set null,
  status text not null default 'pending'
    check (status in ('pending', 'accepted', 'expired', 'revoked')),
  expires_at timestamptz not null,
  accepted_at timestamptz,
  created_at timestamptz not null default now()
);

create index membership_invitations_email_idx on public.membership_invitations (lower(email), status);

create table public.membership_history (
  id bigint generated always as identity primary key,
  membership_id uuid references public.memberships(id) on delete set null,
  user_id uuid references auth.users(id) on delete set null,
  previous_status text,
  new_status text not null,
  changed_by uuid references auth.users(id),
  changed_at timestamptz not null default now()
);

create index membership_history_user_changed_idx on public.membership_history (user_id, changed_at desc);

alter table public.audit_logs
  drop constraint audit_logs_actor_id_fkey,
  add constraint audit_logs_actor_id_fkey
    foreign key (actor_id) references auth.users(id) on delete set null;

create table public.leadership_assignments (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users(id) on delete set null,
  role_id smallint not null references public.roles(id) on delete restrict,
  assigned_by uuid references auth.users(id) on delete set null,
  assigned_at timestamptz not null default now(),
  revoked_by uuid references auth.users(id) on delete set null,
  revoked_at timestamptz,
  check (revoked_at is null or revoked_at >= assigned_at)
);

create unique index leadership_assignment_active_unique
  on public.leadership_assignments (user_id, role_id)
  where revoked_at is null;

create index leadership_assignments_user_active_idx
  on public.leadership_assignments (user_id, assigned_at desc)
  where revoked_at is null;

create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  category text not null check (category in (
    'security', 'membership', 'projects', 'contributions', 'github',
    'events', 'attendance', 'certificates', 'community', 'recruitment',
    'announcements', 'sponsors', 'permissions'
  )),
  title text not null,
  body text not null,
  href text,
  created_at timestamptz not null default now(),
  read_at timestamptz
);

create index notifications_user_created_idx on public.notifications (user_id, created_at desc);

create table public.notification_preferences (
  user_id uuid not null references auth.users(id) on delete cascade,
  category text not null check (category in (
    'security', 'membership', 'projects', 'contributions', 'github',
    'events', 'attendance', 'certificates', 'community', 'recruitment',
    'announcements', 'sponsors', 'permissions'
  )),
  email_enabled boolean not null default true,
  in_app_enabled boolean not null default true,
  updated_at timestamptz not null default now(),
  primary key (user_id, category),
  check (category <> 'security' or (email_enabled and in_app_enabled))
);

insert into public.permissions (key, description) values
  ('users.read', 'Read user account information'),
  ('memberships.read', 'Read membership records'),
  ('memberships.manage', 'Invite and manage memberships'),
  ('leadership.assign', 'Assign and revoke leadership roles'),
  ('permissions.grant', 'Grant and revoke custom permissions'),
  ('announcements.manage', 'Manage announcements'),
  ('recruitment.manage', 'Manage recruitment'),
  ('community.moderate', 'Moderate community content'),
  ('analytics.view', 'View authorized analytics'),
  ('audit.read', 'Read audit records'),
  ('settings.manage', 'Manage platform settings'),
  ('projects.manage.technical', 'Manage technical project scope')
on conflict (key) do nothing;

insert into public.role_permissions (role_id, permission_id)
select r.id, p.id
from public.roles r
cross join public.permissions p
where r.key = 'president'
on conflict do nothing;

insert into public.role_permissions (role_id, permission_id)
select r.id, p.id
from public.roles r
join public.permissions p on p.key in (
  'admin.access', 'users.read', 'memberships.read', 'memberships.manage',
  'announcements.manage', 'events.manage', 'projects.manage',
  'recruitment.manage', 'community.moderate', 'analytics.view', 'audit.read'
)
where r.key = 'vice_president'
on conflict do nothing;

insert into public.role_permissions (role_id, permission_id)
select r.id, p.id
from public.roles r
join public.permissions p on p.key in (
  'admin.access', 'memberships.read', 'memberships.manage',
  'announcements.manage', 'events.manage', 'recruitment.manage'
)
where r.key in ('secretary', 'joint_secretary')
on conflict do nothing;

insert into public.role_permissions (role_id, permission_id)
select r.id, p.id
from public.roles r
join public.permissions p on p.key in ('admin.access', 'projects.manage', 'projects.manage.technical')
where r.key = 'tech_lead'
on conflict do nothing;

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
    where target_user_id = (select auth.uid())
      and m.user_id = target_user_id
      and (
        (m.status = 'active' and coalesce(m.expires_at, 'infinity'::timestamptz) > now())
        or (m.status = 'expired' and m.grace_until > now())
      )
  );
$$;

revoke execute on function public.is_active_member(uuid) from public;
grant execute on function public.is_active_member(uuid) to anon, authenticated;

create or replace function public.has_permission(required_permission text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select
    coalesce((select auth.jwt() ->> 'aal'), 'aal1') = 'aal2'
    and exists (
      select 1
      from public.permissions p
      where p.key = required_permission
        and not exists (
          select 1
          from public.user_permissions denied
          where denied.user_id = (select auth.uid())
            and denied.permission_id = p.id
            and denied.effect = 'deny'
            and denied.revoked_at is null
        )
        and (
          exists (
            select 1
            from public.user_permissions up
            where up.user_id = (select auth.uid())
              and up.permission_id = p.id
              and up.effect = 'grant'
              and up.revoked_at is null
          )
          or exists (
            select 1
            from public.leadership_assignments la
            join public.role_permissions rp on rp.role_id = la.role_id
            where la.user_id = (select auth.uid())
              and la.revoked_at is null
              and rp.permission_id = p.id
          )
        )
    );
$$;

revoke execute on function public.has_permission(text) from public, anon;
grant execute on function public.has_permission(text) to authenticated;

create or replace function public.requires_mfa()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.leadership_assignments la
    join public.role_permissions rp on rp.role_id = la.role_id
    where la.user_id = (select auth.uid())
      and la.revoked_at is null
  ) or exists (
    select 1
    from public.user_permissions up
    where up.user_id = (select auth.uid())
      and up.effect = 'grant'
      and up.revoked_at is null
  );
$$;

revoke execute on function public.requires_mfa() from public, anon;
grant execute on function public.requires_mfa() to authenticated;

create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

create trigger profiles_set_updated_at
before update on public.profiles
for each row execute function public.set_updated_at();

create trigger memberships_set_updated_at
before update on public.memberships
for each row execute function public.set_updated_at();

create trigger user_settings_set_updated_at
before update on public.user_settings
for each row execute function public.set_updated_at();

create or replace function public.record_membership_history()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    insert into public.membership_history (membership_id, user_id, new_status, changed_by)
    values (new.id, new.user_id, new.status, (select auth.uid()));
  elsif old.status is distinct from new.status then
    insert into public.membership_history (membership_id, user_id, previous_status, new_status, changed_by)
    values (new.id, new.user_id, old.status, new.status, (select auth.uid()));
  end if;
  return new;
end;
$$;

create trigger memberships_record_history
after insert or update of status on public.memberships
for each row execute function public.record_membership_history();

create or replace function public.record_security_audit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  entity_id text;
  event_action text;
begin
  if tg_op = 'DELETE' then
    entity_id := coalesce(
      to_jsonb(old) ->> 'id',
      concat_ws(':', to_jsonb(old) ->> 'user_id', to_jsonb(old) ->> 'permission_id')
    );
    event_action := tg_table_name || '.deleted';
  else
    entity_id := coalesce(
      to_jsonb(new) ->> 'id',
      concat_ws(':', to_jsonb(new) ->> 'user_id', to_jsonb(new) ->> 'permission_id')
    );
    event_action := tg_table_name || '.' || lower(tg_op);
  end if;

  insert into public.audit_logs (actor_id, action, target_type, target_id, metadata)
  values (
    (select auth.uid()),
    event_action,
    tg_table_name,
    entity_id,
    jsonb_strip_nulls(jsonb_build_object(
      'table', tg_table_name,
      'old_status', case when tg_op = 'INSERT' then null else to_jsonb(old) ->> 'status' end,
      'new_status', case when tg_op = 'DELETE' then null else to_jsonb(new) ->> 'status' end,
      'old_effect', case when tg_op = 'INSERT' then null else to_jsonb(old) ->> 'effect' end,
      'new_effect', case when tg_op = 'DELETE' then null else to_jsonb(new) ->> 'effect' end,
      'role_id', case when tg_op = 'DELETE' then to_jsonb(old) ->> 'role_id' else to_jsonb(new) ->> 'role_id' end,
      'permission_id', case when tg_op = 'DELETE' then to_jsonb(old) ->> 'permission_id' else to_jsonb(new) ->> 'permission_id' end
    ))
  );

  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$$;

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

create trigger leadership_assignments_audit
after insert or update or delete on public.leadership_assignments
for each row execute function public.record_security_audit();

create trigger memberships_audit
after insert or update or delete on public.memberships
for each row execute function public.record_security_audit();

create trigger user_permissions_audit
after insert or update or delete on public.user_permissions
for each row execute function public.record_security_audit();

create trigger github_accounts_audit
after insert or update or delete on public.github_accounts
for each row execute function public.record_security_audit();

create or replace function public.handle_new_user_settings()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.user_settings (user_id) values (new.id)
  on conflict (user_id) do nothing;
  insert into public.notification_preferences (user_id, category)
  select new.id, category
  from unnest(array[
    'security', 'membership', 'projects', 'contributions', 'github',
    'events', 'attendance', 'certificates', 'community', 'recruitment',
    'announcements', 'sponsors', 'permissions'
  ]) as category
  on conflict (user_id, category) do nothing;
  return new;
end;
$$;

create trigger profiles_create_settings
after insert on public.profiles
for each row execute function public.handle_new_user_settings();

alter table public.user_settings enable row level security;
alter table public.linked_accounts enable row level security;
alter table public.github_accounts enable row level security;
alter table public.memberships enable row level security;
alter table public.membership_invitations enable row level security;
alter table public.membership_history enable row level security;
alter table public.leadership_assignments enable row level security;
alter table public.notifications enable row level security;
alter table public.notification_preferences enable row level security;

drop policy if exists profiles_public_read on public.profiles;
drop policy if exists profiles_owner_read on public.profiles;
drop policy if exists profiles_owner_update on public.profiles;

create policy profiles_visibility_read
on public.profiles for select
using (
  profile_visibility = 'public'
  or id = (select auth.uid())
  or (profile_visibility = 'members' and public.is_active_member((select auth.uid())))
);

create policy profiles_owner_update
on public.profiles for update
using (id = (select auth.uid()))
with check (id = (select auth.uid()));

create policy user_settings_owner_read
on public.user_settings for select
using (user_id = (select auth.uid()));

create policy user_settings_owner_update
on public.user_settings for update
using (user_id = (select auth.uid()))
with check (user_id = (select auth.uid()));

create policy memberships_owner_or_admin_read
on public.memberships for select
using (
  user_id = (select auth.uid())
  or public.has_permission('memberships.read')
);

create policy membership_history_owner_or_admin_read
on public.membership_history for select
using (
  user_id = (select auth.uid())
  or public.has_permission('memberships.read')
);

create policy leadership_assignments_admin_read
on public.leadership_assignments for select
using (public.has_permission('roles.manage'));

create policy user_permissions_owner_or_admin_read
on public.user_permissions for select
using (
  user_id = (select auth.uid())
  or public.has_permission('roles.manage')
);

create policy linked_accounts_owner_read
on public.linked_accounts for select
using (user_id = (select auth.uid()));

create policy github_accounts_owner_read
on public.github_accounts for select
using (user_id = (select auth.uid()));

create policy notifications_owner_read
on public.notifications for select
using (user_id = (select auth.uid()));

create policy notifications_owner_update
on public.notifications for update
using (user_id = (select auth.uid()))
with check (user_id = (select auth.uid()));

create policy notification_preferences_owner_read
on public.notification_preferences for select
using (user_id = (select auth.uid()));

create policy notification_preferences_owner_update
on public.notification_preferences for update
using (user_id = (select auth.uid()))
with check (user_id = (select auth.uid()));

create policy audit_logs_authorized_read
on public.audit_logs for select
using (public.has_permission('audit.read'));

create policy permissions_authenticated_read
on public.permissions for select to authenticated
using (true);

create policy roles_authenticated_read
on public.roles for select to authenticated
using (true);

revoke all on public.user_permissions from anon, authenticated;
grant select on public.user_permissions to authenticated;
grant select on public.profiles to anon, authenticated;
revoke update on public.profiles from authenticated;
grant update (display_name, bio, profile_visibility, leaderboard_visible, linkedin_url, portfolio_url, skills)
  on public.profiles to authenticated;
grant select on public.user_settings, public.memberships, public.membership_history,
  public.linked_accounts, public.github_accounts, public.leadership_assignments, public.notifications,
  public.notification_preferences, public.audit_logs, public.permissions, public.roles
  to authenticated;
revoke insert, update, delete on public.memberships, public.membership_invitations,
  public.membership_history, public.leadership_assignments, public.linked_accounts, public.github_accounts,
  public.audit_logs from anon, authenticated;
revoke insert, delete on public.user_settings from anon, authenticated;
revoke update on public.user_settings from authenticated;
grant update (theme) on public.user_settings to authenticated;
revoke insert, delete on public.notifications, public.notification_preferences from anon, authenticated;
revoke update on public.notifications from authenticated;
grant update (read_at) on public.notifications to authenticated;
revoke update on public.notification_preferences from authenticated;
grant update (email_enabled, in_app_enabled) on public.notification_preferences to authenticated;
revoke insert, update, delete on public.roles, public.permissions, public.role_permissions from anon, authenticated;

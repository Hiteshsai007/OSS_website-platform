create extension if not exists pgcrypto;

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text,
  bio text,
  profile_visibility text not null default 'public' check (profile_visibility in ('public', 'members', 'private')),
  leaderboard_visible boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.permissions (
  id smallserial primary key,
  key text not null unique,
  description text
);

create table if not exists public.roles (
  id smallserial primary key,
  key text not null unique,
  name text not null
);

create table if not exists public.role_permissions (
  role_id smallint references public.roles(id) on delete cascade,
  permission_id smallint references public.permissions(id) on delete cascade,
  primary key (role_id, permission_id)
);

create table if not exists public.user_permissions (
  user_id uuid references auth.users(id) on delete cascade,
  permission_id smallint references public.permissions(id) on delete cascade,
  granted_by uuid references auth.users(id),
  granted_at timestamptz not null default now(),
  revoked_at timestamptz,
  primary key (user_id, permission_id)
);

create table if not exists public.audit_logs (
  id bigint generated always as identity primary key,
  actor_id uuid references auth.users(id),
  action text not null,
  target_type text,
  target_id text,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

insert into public.permissions (key, description) values
  ('admin.access', 'Access the administration platform'),
  ('users.manage', 'Manage platform accounts'),
  ('roles.manage', 'Manage leadership and permissions'),
  ('projects.manage', 'Manage projects'),
  ('events.manage', 'Manage events')
on conflict (key) do nothing;

insert into public.roles (key, name) values
  ('president', 'President'),
  ('vice_president', 'Vice President'),
  ('secretary', 'Secretary'),
  ('joint_secretary', 'Joint Secretary'),
  ('tech_lead', 'Tech Lead'),
  ('faculty_coordinator', 'Faculty Coordinator'),
  ('member', 'Club Member')
on conflict (key) do nothing;

alter table public.profiles enable row level security;
alter table public.permissions enable row level security;
alter table public.roles enable row level security;
alter table public.role_permissions enable row level security;
alter table public.user_permissions enable row level security;
alter table public.audit_logs enable row level security;

create policy "profiles_public_read"
on public.profiles for select
using (profile_visibility = 'public');

create policy "profiles_owner_read"
on public.profiles for select
using ((select auth.uid()) = id);

create policy "profiles_owner_update"
on public.profiles for update
using ((select auth.uid()) = id)
with check ((select auth.uid()) = id);

create or replace function public.has_permission(required_permission text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.user_permissions up
    join public.permissions p on p.id = up.permission_id
    where up.user_id = (select auth.uid())
      and up.revoked_at is null
      and p.key = required_permission
  );
$$;

revoke execute on function public.has_permission(text) from public, anon;
grant execute on function public.has_permission(text) to authenticated;

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, display_name)
  values (new.id, coalesce(new.raw_user_meta_data ->> 'full_name', new.email));
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
after insert on auth.users
for each row execute function public.handle_new_user();

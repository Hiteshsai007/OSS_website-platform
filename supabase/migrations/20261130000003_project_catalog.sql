create table public.projects (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique
    check (slug = lower(slug) and slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  title text not null check (length(trim(title)) > 0),
  summary text not null check (length(trim(summary)) > 0),
  description text not null default '',
  category text not null default 'other'
    check (category = lower(category) and category ~ '^[a-z0-9][a-z0-9_-]*$'),
  technologies text[] not null default '{}'
    check (array_position(technologies, '') is null),
  status text not null default 'planning'
    check (status in ('planning', 'active', 'on_hold', 'completed', 'archived')),
  visibility text not null default 'public'
    check (visibility in ('public', 'registered', 'members')),
  source text not null
    check (source in ('github_org', 'approved_external')),
  repository_url text
    check (repository_url is null or repository_url ~ '^https://[^[:space:]]+$'),
  github_repository_id bigint unique check (github_repository_id is null or github_repository_id > 0),
  cover_image_url text
    check (cover_image_url is null or cover_image_url ~ '^https://[^[:space:]]+$'),
  docs_url text
    check (docs_url is null or docs_url ~ '^https://[^[:space:]]+$'),
  github_stars integer not null default 0 check (github_stars >= 0),
  github_forks integer not null default 0 check (github_forks >= 0),
  github_open_issues integer not null default 0 check (github_open_issues >= 0),
  github_open_pull_requests integer not null default 0 check (github_open_pull_requests >= 0),
  github_contributors integer not null default 0 check (github_contributors >= 0),
  last_activity_at timestamptz,
  github_synced_at timestamptz,
  featured boolean not null default false,
  display_order integer not null default 0,
  search_document tsvector not null default ''::tsvector,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (source <> 'github_org' or repository_url is not null),
  check (source <> 'github_org' or github_repository_id is not null)
);

create or replace function public.set_project_search_document()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.search_document :=
    setweight(to_tsvector('simple'::regconfig, coalesce(new.title, '')), 'A')
    || setweight(to_tsvector('simple'::regconfig, coalesce(new.summary, '')), 'B')
    || setweight(to_tsvector('simple'::regconfig, coalesce(new.description, '')), 'C')
    || setweight(to_tsvector('simple'::regconfig, coalesce(new.category, '')), 'B')
    || setweight(to_tsvector('simple'::regconfig, array_to_string(new.technologies, ' ')), 'B');
  return new;
end;
$$;

create trigger projects_set_search_document
before insert or update of title, summary, description, category, technologies
on public.projects
for each row execute function public.set_project_search_document();

create index projects_search_document_idx on public.projects using gin (search_document);
create index projects_technologies_idx on public.projects using gin (technologies);
create index projects_visibility_status_featured_idx
  on public.projects (visibility, status, featured desc, display_order, title);
create index projects_category_idx on public.projects (category);

create table public.project_members (
  id uuid not null default gen_random_uuid() unique,
  project_id uuid not null references public.projects(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null check (role in ('lead', 'maintainer', 'contributor')),
  status text not null default 'active' check (status in ('invited', 'active', 'left')),
  joined_at timestamptz not null default now(),
  primary key (project_id, user_id)
);

create index project_members_user_status_idx on public.project_members (user_id, status);

create or replace function public.is_project_member(target_project_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.project_members pm
    where pm.project_id = target_project_id
      and pm.user_id = (select auth.uid())
      and pm.status = 'active'
  );
$$;

revoke execute on function public.is_project_member(uuid) from public, anon;
grant execute on function public.is_project_member(uuid) to authenticated;

alter table public.projects enable row level security;
alter table public.project_members enable row level security;

create policy projects_public_read
on public.projects for select to anon, authenticated
using (visibility = 'public');

create policy projects_registered_read
on public.projects for select to authenticated
using (visibility = 'registered' and (select auth.uid()) is not null);

create policy projects_member_read
on public.projects for select to authenticated
using (visibility = 'members' and public.is_project_member(id));

create policy projects_admin_read
on public.projects for select to authenticated
using (public.has_permission('projects.manage'));

create policy project_members_self_read
on public.project_members for select to authenticated
using (user_id = (select auth.uid()));

create policy project_members_admin_read
on public.project_members for select to authenticated
using (public.has_permission('projects.manage'));

create trigger projects_set_updated_at
before update on public.projects
for each row execute function public.set_updated_at();

create trigger projects_audit
after insert or update or delete on public.projects
for each row execute function public.record_security_audit();

create trigger project_members_audit
after insert or update or delete on public.project_members
for each row execute function public.record_security_audit();

revoke all on public.projects, public.project_members from anon, authenticated;
grant select on public.projects to anon, authenticated;
grant select on public.project_members to authenticated;

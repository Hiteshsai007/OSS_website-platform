create or replace function public.prevent_github_repository_rewrite()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if old.source = 'github_org'
     and new.repository_url is distinct from old.repository_url
     and coalesce((select auth.jwt() ->> 'role'), '') <> 'service_role' then
    raise exception 'GitHub-managed repository URLs can only be changed by synchronization'
      using errcode = '42501';
  end if;
  return new;
end;
$$;

create trigger projects_prevent_github_repository_rewrite
before update of repository_url on public.projects
for each row execute function public.prevent_github_repository_rewrite();

create policy projects_admin_insert
on public.projects for insert to authenticated
with check (
  source = 'approved_external'
  and public.has_permission('projects.manage')
);

create policy projects_admin_update
on public.projects for update to authenticated
using (public.has_permission('projects.manage'))
with check (public.has_permission('projects.manage'));

revoke insert, update, delete on public.projects from anon, authenticated;
grant insert (
  slug,
  title,
  summary,
  description,
  category,
  technologies,
  status,
  visibility,
  source,
  repository_url,
  cover_image_url,
  docs_url,
  featured,
  display_order
) on public.projects to authenticated;
grant update (
  slug,
  title,
  summary,
  description,
  category,
  technologies,
  status,
  visibility,
  repository_url,
  cover_image_url,
  docs_url,
  featured,
  display_order
) on public.projects to authenticated;

grant all on public.projects, public.project_members to service_role;

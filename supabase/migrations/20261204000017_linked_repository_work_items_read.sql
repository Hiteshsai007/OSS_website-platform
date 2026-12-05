-- RLS must be able to inspect private repository metadata even when that
-- metadata is itself hidden from the caller. Keep the authorization check in
-- a narrowly scoped SECURITY DEFINER function to avoid recursive RLS checks.
create or replace function public.can_read_linked_github_repository(target_github_repository_id bigint)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select target_github_repository_id is not null
    and not exists (
      select 1 from public.github_repositories gr
      where gr.github_repository_id = target_github_repository_id and gr.is_private
    )
    and not exists (
      select 1 from public.project_repositories pr
      where pr.github_repository_id = target_github_repository_id
        and pr.is_active and pr.is_private
    )
    and (
      exists (
        select 1 from public.github_repositories gr
        join public.projects p on p.github_repository_id = gr.github_repository_id
        where gr.github_repository_id = target_github_repository_id
          and not gr.is_private
          and (
            p.visibility = 'public'
            or (p.visibility = 'registered' and (select auth.uid()) is not null)
            or (p.visibility = 'members' and public.is_project_member(p.id))
            or public.has_permission('projects.manage')
          )
      )
      or exists (
        select 1 from public.project_repositories pr
        where pr.github_repository_id = target_github_repository_id
          and pr.is_active and not pr.is_private
          and public.can_view_project_repository(pr.id)
      )
    );
$$;

revoke execute on function public.can_read_linked_github_repository(bigint) from public;
grant execute on function public.can_read_linked_github_repository(bigint) to anon, authenticated;

drop policy github_repositories_linked_project_read on public.github_repositories;
create policy github_repositories_linked_project_read
on public.github_repositories for select to anon, authenticated
using (not is_private and public.can_read_linked_github_repository(github_repository_id));

drop policy github_work_items_visible_project_read on public.github_work_items;
create policy github_work_items_visible_project_read
on public.github_work_items for select to anon, authenticated
using (not is_deleted and public.can_read_linked_github_repository(github_repository_id));

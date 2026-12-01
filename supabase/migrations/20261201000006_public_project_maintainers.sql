create or replace function public.list_public_project_maintainers(target_project_id uuid)
returns table (display_name text, role text)
language sql
stable
security definer
set search_path = ''
as $$
  select profile.display_name, project_member.role
  from public.project_members as project_member
  join public.projects as project
    on project.id = project_member.project_id
  join public.profiles as profile
    on profile.id = project_member.user_id
  where project_member.project_id = target_project_id
    and project.visibility = 'public'
    and project_member.status = 'active'
    and project_member.role in ('lead', 'maintainer')
    and profile.profile_visibility = 'public'
    and nullif(btrim(profile.display_name), '') is not null
  order by
    case project_member.role when 'lead' then 0 else 1 end,
    lower(profile.display_name),
    project_member.joined_at,
    project_member.user_id;
$$;

revoke all on function public.list_public_project_maintainers(uuid) from public, anon, authenticated;
grant execute on function public.list_public_project_maintainers(uuid) to anon, authenticated;

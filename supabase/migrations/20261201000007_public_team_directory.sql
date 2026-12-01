create or replace function public.list_public_team_members()
returns table (display_name text, role_key text, role_name text)
language sql
stable
security definer
set search_path = ''
as $$
  select profile.display_name, role.key, role.name
  from public.leadership_assignments as assignment
  join public.roles as role
    on role.id = assignment.role_id
  join public.profiles as profile
    on profile.id = assignment.user_id
  where assignment.revoked_at is null
    and assignment.user_id is not null
    and role.key in (
      'president',
      'vice_president',
      'secretary',
      'joint_secretary',
      'tech_lead',
      'faculty_coordinator'
    )
    and profile.profile_visibility = 'public'
    and nullif(btrim(profile.display_name), '') is not null
  order by role.id, lower(profile.display_name), assignment.assigned_at;
$$;

revoke all on function public.list_public_team_members() from public, anon, authenticated;
grant execute on function public.list_public_team_members() to anon, authenticated;

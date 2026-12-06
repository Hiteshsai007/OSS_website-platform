-- Notify prospective project managers when a proposal is first submitted.
-- This does not grant review access: viewing the proposal still requires the
-- normal GitHub-bound session, projects.manage permission and MFA checks.
create or replace function public.notify_project_proposal_submission()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  reviewer record;
begin
  if new.status <> 'submitted' then
    return new;
  end if;
  if tg_op = 'UPDATE' and old.status <> 'draft' then
    return new;
  end if;

  for reviewer in
    select distinct assignment.user_id
    from public.leadership_assignments assignment
    join public.profiles profile on profile.id = assignment.user_id
    join auth.users account on account.id = assignment.user_id
    where assignment.revoked_at is null
      and assignment.user_id is not null
      and assignment.user_id <> new.proposer_id
      and profile.account_status = 'active'
      and account.email_confirmed_at is not null
      and exists (
        select 1
        from public.roles role_row
        join public.role_permissions permission_grant on permission_grant.role_id = role_row.id
        join public.permissions permission on permission.id = permission_grant.permission_id
        where role_row.key = public.rbac_github_eligible_role(assignment.user_id)
          and permission.key = 'projects.manage'
      )
  loop
    -- Keep proposal content out of the notification: authorization can change
    -- between submission and viewing, and proposals can be private.
    perform public.internal_notify_project_participation(
      reviewer.user_id,
      'New project proposal',
      'A project proposal has been submitted for review.',
      '/admin/projects/proposals/' || new.id::text
    );
  end loop;

  return new;
end;
$$;

revoke all on function public.notify_project_proposal_submission() from public, anon, authenticated;

create trigger project_proposals_notify_submission
after insert or update of status on public.project_proposals
for each row execute function public.notify_project_proposal_submission();

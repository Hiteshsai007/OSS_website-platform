-- Optional permission scope for staff notifications. Ordinary personal notices
-- remain unscoped. Only trusted database producers may set this field.
alter table public.notifications add column required_permission text;

-- A null priority means the legacy producer has not yet been audited. Never
-- infer a security notice's severity from its category or silently downgrade it.
alter table public.notifications add column priority text
  check (priority in ('critical', 'important', 'informational'));

-- Known reviewer notices produced before this migration are generic but still
-- administrative. Scope only the exact known category, title and destination.
update public.notifications
set required_permission = 'projects.manage', priority = 'important'
where category = 'projects' and title = 'New project proposal'
  and href like '/admin/projects/proposals/%' and required_permission is null;
update public.notifications
set required_permission = 'recruitment.manage', priority = 'important'
where category = 'recruitment' and title = 'New membership application'
  and href like '/admin/recruitment?cycle=%' and required_permission is null;

-- Restrictive policies compose with the existing owner policies. A valid
-- GitHub-bound session, current role, active verified account, and AAL2 are
-- enforced by has_permission; service-role operations still bypass RLS.
create policy notification_permission_scope_read
on public.notifications as restrictive for select to authenticated
using (required_permission is null or public.has_permission(required_permission));
create policy notification_permission_scope_update
on public.notifications as restrictive for update to authenticated
using (required_permission is null or public.has_permission(required_permission))
with check (required_permission is null or public.has_permission(required_permission));

-- Replace the proposal trigger implementation without modifying the already
-- applied proposal migration. Keep the same event and recipient eligibility.
create or replace function public.notify_project_proposal_submission()
returns trigger language plpgsql security definer set search_path = '' as $$
declare reviewer record;
begin
  if new.status <> 'submitted' then return new; end if;
  if tg_op = 'UPDATE' and old.status <> 'draft' then return new; end if;
  for reviewer in
    select distinct assignment.user_id
    from public.leadership_assignments assignment
    join public.profiles profile on profile.id = assignment.user_id
    join auth.users account on account.id = assignment.user_id
    where assignment.revoked_at is null and assignment.user_id is not null
      and assignment.user_id <> new.proposer_id and profile.account_status = 'active'
      and account.email_confirmed_at is not null
      and exists (
        select 1 from public.roles role_row
        join public.role_permissions permission_grant on permission_grant.role_id = role_row.id
        join public.permissions permission on permission.id = permission_grant.permission_id
        where role_row.key = public.rbac_github_eligible_role(assignment.user_id)
          and permission.key = 'projects.manage'
      )
      and coalesce((select p.in_app_enabled from public.notification_preferences p
        where p.user_id = assignment.user_id and p.category = 'projects'), true)
  loop
    insert into public.notifications (user_id, category, title, body, href, required_permission, priority)
    values (reviewer.user_id, 'projects', 'New project proposal',
      'A project proposal has been submitted for review.',
      '/admin/projects/proposals/' || new.id::text, 'projects.manage', 'important');
  end loop;
  return new;
end;
$$;

create or replace function public.notify_membership_application_reviewers()
returns trigger language plpgsql security definer set search_path = '' as $$
declare reviewer record;
begin
  if not exists (select 1 from public.recruitment_cycles c where c.id = new.cycle_id and c.membership_intake) then
    return new;
  end if;
  for reviewer in
    select distinct a.user_id from public.leadership_assignments a
    where a.revoked_at is null and a.user_id is not null and a.user_id <> new.applicant_id
      and public.has_recruitment_permission_for_user(a.user_id)
      and coalesce((select p.in_app_enabled from public.notification_preferences p
        where p.user_id = a.user_id and p.category = 'recruitment'), true)
  loop
    insert into public.notifications (user_id, category, title, body, href, required_permission, priority)
    values (reviewer.user_id, 'recruitment', 'New membership application',
      'A membership application has been submitted for review.',
      '/admin/recruitment?cycle=' || new.cycle_id::text, 'recruitment.manage', 'important');
  end loop;
  return new;
end;
$$;

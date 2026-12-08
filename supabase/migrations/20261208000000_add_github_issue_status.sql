alter table public.issues
  add column if not exists github_status text,
  add column if not exists github_status_category text,
  add column if not exists github_status_checked_at timestamptz;

comment on column public.issues.github_status is
  'Exact GitHub issue Status field value. Null means GitHub did not provide a status.';
comment on column public.issues.github_status_category is
  'GitHub status category supplied with the issue Status field; not inferred from issue open/closed state.';
comment on column public.issues.github_status_checked_at is
  'Time the latest GitHub status value, including an explicitly missing status, was read.';

create or replace function public.enforce_issue_insert_permissions()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if current_setting('role', true) is distinct from 'authenticated'
     or public.is_project_maintainer(new.project_id) then
    return new;
  end if;

  if new.is_confidential
     or new.is_locked
     or new.is_archived
     or new.github_issue_id is not null
     or new.github_node_id is not null
     or new.github_html_url is not null
     or new.github_created_at is not null
     or new.github_updated_at is not null
     or new.reporter_github_login is not null
     or new.assignee_user_id is not null
     or coalesce(array_length(new.assignee_github_logins, 1), 0) > 0
     or new.milestone_id is not null
     or new.component_id is not null
     or new.affected_version_id is not null
     or new.target_version_id is not null
     or new.parent_issue_id is not null
     or new.epic_issue_id is not null
     or new.resolution is not null
     or new.resolution_note is not null
     or new.state_reason is not null
     or new.story_points is not null
     or new.due_date is not null
     or new.status_key <> 'open'
     or new.github_status is not null
     or new.github_status_category is not null
     or new.github_status_checked_at is not null
     or new.github_state <> 'open'
     or new.sync_state not in ('pending_create', 'local_only')
     or new.sync_error is not null
     or new.last_synced_at is not null
     or new.closed_at is not null
     or new.closed_by is not null then
    raise exception 'Only project maintainers may set privileged issue fields on creation' using errcode = '42501';
  end if;

  return new;
end;
$$;

create or replace function public.enforce_issue_update_permissions()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if (new.repository_id is distinct from old.repository_id or new.project_id is distinct from old.project_id)
     and not exists (
       select 1 from public.project_repositories pr
       where pr.id = new.repository_id and pr.project_id = new.project_id
     ) then
    raise exception 'Issue repository does not belong to target project' using errcode = '22023';
  end if;

  if current_setting('role', true) is distinct from 'authenticated'
     or public.is_project_maintainer(old.project_id) then
    if new.project_id is distinct from old.project_id
       and current_setting('role', true) = 'authenticated'
       and not public.is_project_maintainer(new.project_id) then
      raise exception 'Maintainer does not have permission on target project' using errcode = '42501';
    end if;
    return new;
  end if;

  if new.project_id is distinct from old.project_id
     or new.repository_id is distinct from old.repository_id
     or new.issue_number is distinct from old.issue_number
     or new.github_issue_id is distinct from old.github_issue_id
     or new.github_node_id is distinct from old.github_node_id
     or new.github_html_url is distinct from old.github_html_url
     or new.github_created_at is distinct from old.github_created_at
     or new.github_updated_at is distinct from old.github_updated_at
     or new.issue_type is distinct from old.issue_type
     or new.severity is distinct from old.severity
     or new.priority is distinct from old.priority
     or new.story_points is distinct from old.story_points
     or new.due_date is distinct from old.due_date
     or new.is_confidential is distinct from old.is_confidential
     or new.is_locked is distinct from old.is_locked
     or new.is_archived is distinct from old.is_archived
     or new.status_id is distinct from old.status_id
     or new.status_key is distinct from old.status_key
     or new.github_status is distinct from old.github_status
     or new.github_status_category is distinct from old.github_status_category
     or new.github_status_checked_at is distinct from old.github_status_checked_at
     or new.github_state is distinct from old.github_state
     or new.state_reason is distinct from old.state_reason
     or new.resolution is distinct from old.resolution
     or new.resolution_note is distinct from old.resolution_note
     or new.assignee_user_id is distinct from old.assignee_user_id
     or new.assignee_github_logins is distinct from old.assignee_github_logins
     or new.milestone_id is distinct from old.milestone_id
     or new.component_id is distinct from old.component_id
     or new.affected_version_id is distinct from old.affected_version_id
     or new.target_version_id is distinct from old.target_version_id
     or new.parent_issue_id is distinct from old.parent_issue_id
     or new.epic_issue_id is distinct from old.epic_issue_id
     or new.reporter_user_id is distinct from old.reporter_user_id
     or new.reporter_github_login is distinct from old.reporter_github_login
     or new.sync_state is distinct from old.sync_state
     or new.sync_error is distinct from old.sync_error
     or new.last_synced_at is distinct from old.last_synced_at
     or new.correlation_id is distinct from old.correlation_id
     or new.closed_at is distinct from old.closed_at
     or new.closed_by is distinct from old.closed_by then
    raise exception 'Only project maintainers may modify restricted issue fields' using errcode = '42501';
  end if;

  return new;
end;
$$;

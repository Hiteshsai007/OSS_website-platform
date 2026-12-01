create or replace function public.can_access_project_tasks(target_project_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select
    (select auth.uid()) is not null
    and exists (
      select 1
      from auth.users u
      where u.id = (select auth.uid())
        and u.email_confirmed_at is not null
    )
    and (
      public.has_permission('projects.manage')
      or public.is_project_member(target_project_id)
    );
$$;

revoke execute on function public.can_access_project_tasks(uuid) from public, anon;
grant execute on function public.can_access_project_tasks(uuid) to authenticated;

create or replace function public.can_manage_project_tasks(target_project_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select
    (select auth.uid()) is not null
    and exists (
      select 1
      from auth.users u
      where u.id = (select auth.uid())
        and u.email_confirmed_at is not null
    )
    and (
      public.has_permission('projects.manage')
      or exists (
        select 1
        from public.project_members pm
        where pm.project_id = target_project_id
          and pm.user_id = (select auth.uid())
          and pm.role = 'lead'
          and pm.status = 'active'
      )
    );
$$;

revoke execute on function public.can_manage_project_tasks(uuid) from public, anon;
grant execute on function public.can_manage_project_tasks(uuid) to authenticated;

create table public.project_tasks (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  title text not null check (char_length(btrim(title)) between 1 and 200),
  description text not null default '' check (char_length(description) <= 10000),
  status text not null default 'backlog'
    check (status in ('backlog', 'todo', 'in_progress', 'in_review', 'done')),
  priority text not null default 'medium'
    check (priority in ('low', 'medium', 'high', 'urgent')),
  assignee_id uuid references auth.users(id) on delete set null,
  due_at timestamptz,
  labels text[] not null default '{}'
    check (
      cardinality(labels) <= 20
      and array_position(labels, '') is null
      and array_position(labels, null) is null
    ),
  position integer not null default 0 check (position >= 0),
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  completed_at timestamptz
);

create index project_tasks_board_order_idx
  on public.project_tasks (project_id, status, position, created_at, id);
create index project_tasks_assignee_idx
  on public.project_tasks (assignee_id, status, due_at)
  where assignee_id is not null;

create table public.project_task_comments (
  id uuid primary key default gen_random_uuid(),
  task_id uuid not null references public.project_tasks(id) on delete cascade,
  author_id uuid references auth.users(id) on delete set null,
  body text not null check (char_length(btrim(body)) between 1 and 10000),
  created_at timestamptz not null default now()
);

create index project_task_comments_task_created_idx
  on public.project_task_comments (task_id, created_at, id);

create table public.project_task_status_history (
  id bigint generated always as identity primary key,
  task_id uuid not null references public.project_tasks(id) on delete cascade,
  actor_id uuid references auth.users(id) on delete set null,
  from_status text
    check (from_status is null or from_status in ('backlog', 'todo', 'in_progress', 'in_review', 'done')),
  to_status text not null
    check (to_status in ('backlog', 'todo', 'in_progress', 'in_review', 'done')),
  changed_at timestamptz not null default now()
);

create index project_task_status_history_task_changed_idx
  on public.project_task_status_history (task_id, changed_at desc, id desc);

alter table public.project_tasks enable row level security;
alter table public.project_task_comments enable row level security;
alter table public.project_task_status_history enable row level security;

create policy project_members_team_read
on public.project_members for select to authenticated
using (
  public.is_project_member(project_id)
  or public.has_permission('projects.manage')
);

create policy project_tasks_member_read
on public.project_tasks for select to authenticated
using (public.can_access_project_tasks(project_id));

create policy project_tasks_lead_insert
on public.project_tasks for insert to authenticated
with check (
  created_by = (select auth.uid())
  and public.can_manage_project_tasks(project_id)
  and exists (
    select 1
    from public.projects p
    where p.id = project_id
      and p.status <> 'archived'
  )
);

create policy project_tasks_lead_or_assignee_update
on public.project_tasks for update to authenticated
using (
  (
    public.can_manage_project_tasks(project_id)
    or (
      assignee_id = (select auth.uid())
      and public.is_project_member(project_id)
    )
  )
  and exists (
    select 1
    from public.projects p
    where p.id = project_id
      and p.status <> 'archived'
  )
)
with check (
  public.can_manage_project_tasks(project_id)
  or (
    assignee_id = (select auth.uid())
    and public.is_project_member(project_id)
  )
);

create policy project_task_comments_member_read
on public.project_task_comments for select to authenticated
using (
  exists (
    select 1
    from public.project_tasks t
    where t.id = task_id
      and public.can_access_project_tasks(t.project_id)
  )
);

create policy project_task_comments_member_insert
on public.project_task_comments for insert to authenticated
with check (
  author_id = (select auth.uid())
  and exists (
    select 1
    from public.project_tasks t
    join public.projects p on p.id = t.project_id
    where t.id = task_id
      and p.status <> 'archived'
      and public.can_access_project_tasks(t.project_id)
  )
);

create policy project_task_status_history_member_read
on public.project_task_status_history for select to authenticated
using (
  exists (
    select 1
    from public.project_tasks t
    where t.id = task_id
      and public.can_access_project_tasks(t.project_id)
  )
);

revoke all on public.project_tasks, public.project_task_comments, public.project_task_status_history
  from anon, authenticated;
grant select on public.project_tasks, public.project_task_comments, public.project_task_status_history
  to authenticated;
grant insert (project_id, title, description, status, priority, assignee_id, due_at, labels, position, created_by)
  on public.project_tasks to authenticated;
grant update (title, description, status, priority, assignee_id, due_at, labels, position)
  on public.project_tasks to authenticated;
grant insert (task_id, author_id, body)
  on public.project_task_comments to authenticated;

create or replace function public.add_project_member(
  target_project_id uuid,
  target_user_id uuid,
  target_role text
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  target_project public.projects%rowtype;
  target_member_id uuid;
  target_user_verified boolean;
begin
  if auth.role() is distinct from 'authenticated'
     or (select auth.uid()) is null
     or not public.has_permission('projects.manage') then
    raise exception 'Project-management permission is required'
      using errcode = '42501';
  end if;

  if target_role is null or target_role not in ('lead', 'maintainer', 'contributor') then
    raise exception 'Choose a valid project role'
      using errcode = '22023';
  end if;

  select *
  into target_project
  from public.projects p
  where p.id = target_project_id
  for update;

  if not found or target_project.status = 'archived' then
    raise exception 'Project is not available for membership changes'
      using errcode = '22023';
  end if;

  select u.email_confirmed_at is not null
  into target_user_verified
  from auth.users u
  where u.id = target_user_id;

  if not found or not target_user_verified then
    raise exception 'Only users with verified email may join a project'
      using errcode = '22023';
  end if;

  if target_role = 'lead' and exists (
    select 1
    from public.project_members pm
    where pm.project_id = target_project_id
      and pm.role = 'lead'
      and pm.status = 'active'
      and pm.user_id <> target_user_id
  ) then
    raise exception 'The project already has an active lead'
      using errcode = '23505';
  end if;

  insert into public.project_members as existing_member (project_id, user_id, role, status, joined_at)
  values (target_project_id, target_user_id, target_role, 'active', now())
  on conflict (project_id, user_id) do update
    set role = excluded.role,
        status = 'active',
        joined_at = now()
    where existing_member.status = 'left'
  returning id into target_member_id;

  if target_member_id is null then
    raise exception 'This user is already an active project member'
      using errcode = '23505';
  end if;

  if coalesce((
    select np.in_app_enabled
    from public.notification_preferences np
    where np.user_id = target_user_id
      and np.category = 'projects'
  ), true) then
    insert into public.notifications (user_id, category, title, body, href)
    values (
      target_user_id,
      'projects',
      'Added to a project',
      'You are now a member of ' || target_project.title || '.',
      '/dashboard/projects'
    );
  end if;

  return target_member_id;
end;
$$;

revoke execute on function public.add_project_member(uuid, uuid, text) from public, anon;
grant execute on function public.add_project_member(uuid, uuid, text) to authenticated;

create or replace function public.set_project_member_role(
  target_project_id uuid,
  target_user_id uuid,
  target_role text
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.role() is distinct from 'authenticated'
     or (select auth.uid()) is null
     or not public.has_permission('projects.manage') then
    raise exception 'Project-management permission is required'
      using errcode = '42501';
  end if;

  if target_role is null or target_role not in ('lead', 'maintainer', 'contributor') then
    raise exception 'Choose a valid project role'
      using errcode = '22023';
  end if;

  perform 1
  from public.projects p
  where p.id = target_project_id
    and p.status <> 'archived'
  for update;

  if not found then
    raise exception 'Project is not available for membership changes'
      using errcode = '22023';
  end if;

  if target_role = 'lead' and exists (
    select 1
    from public.project_members pm
    where pm.project_id = target_project_id
      and pm.role = 'lead'
      and pm.status = 'active'
      and pm.user_id <> target_user_id
  ) then
    raise exception 'The project already has an active lead'
      using errcode = '23505';
  end if;

  update public.project_members
  set role = target_role
  where project_id = target_project_id
    and user_id = target_user_id
    and status = 'active';

  if not found then
    raise exception 'Active project membership was not found'
      using errcode = '22023';
  end if;

  return true;
end;
$$;

revoke execute on function public.set_project_member_role(uuid, uuid, text) from public, anon;
grant execute on function public.set_project_member_role(uuid, uuid, text) to authenticated;

create or replace function public.remove_project_member(
  target_project_id uuid,
  target_user_id uuid
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.role() is distinct from 'authenticated'
     or (select auth.uid()) is null
     or not public.has_permission('projects.manage') then
    raise exception 'Project-management permission is required'
      using errcode = '42501';
  end if;

  perform 1
  from public.projects p
  where p.id = target_project_id
    and p.status <> 'archived'
  for update;

  if not found then
    raise exception 'Project is not available for membership changes'
      using errcode = '22023';
  end if;

  update public.project_members
  set status = 'left'
  where project_id = target_project_id
    and user_id = target_user_id
    and status = 'active';

  if not found then
    raise exception 'Active project membership was not found'
      using errcode = '22023';
  end if;

  update public.project_tasks
  set assignee_id = null
  where project_id = target_project_id
    and assignee_id = target_user_id;

  return true;
end;
$$;

revoke execute on function public.remove_project_member(uuid, uuid) from public, anon;
grant execute on function public.remove_project_member(uuid, uuid) to authenticated;

create or replace function public.set_project_task_timestamps()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  if tg_op = 'INSERT' then
    if new.status = 'done' then
      new.completed_at := coalesce(new.completed_at, now());
    else
      new.completed_at := null;
    end if;
  elsif new.status = 'done' then
    new.completed_at := coalesce(old.completed_at, now());
  else
    new.completed_at := null;
  end if;
  return new;
end;
$$;

create trigger project_tasks_set_timestamps
before insert or update on public.project_tasks
for each row execute function public.set_project_task_timestamps();

create or replace function public.validate_project_task_assignee()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.assignee_id is not null and not exists (
    select 1
    from public.project_members pm
    where pm.project_id = new.project_id
      and pm.user_id = new.assignee_id
      and pm.status = 'active'
  ) then
    raise exception 'Assignee must be an active member of this project'
      using errcode = '22023';
  end if;

  return new;
end;
$$;

create trigger project_tasks_validate_assignee
before insert or update of project_id, assignee_id on public.project_tasks
for each row execute function public.validate_project_task_assignee();

create or replace function public.record_project_task_status_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    insert into public.project_task_status_history (task_id, actor_id, from_status, to_status)
    values (new.id, coalesce((select auth.uid()), new.created_by), null, new.status);
  elsif new.status is distinct from old.status then
    insert into public.project_task_status_history (task_id, actor_id, from_status, to_status)
    values (new.id, (select auth.uid()), old.status, new.status);
  end if;

  return new;
end;
$$;

create trigger project_tasks_record_status
after insert or update of status on public.project_tasks
for each row execute function public.record_project_task_status_change();

create or replace function public.notify_project_task_assignee()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  project_title text;
  notify_assignee boolean;
begin
  if new.assignee_id is null
     or new.assignee_id = (select auth.uid())
     or (tg_op = 'UPDATE' and new.assignee_id is not distinct from old.assignee_id) then
    return new;
  end if;

  select p.title
  into project_title
  from public.projects p
  where p.id = new.project_id;

  select coalesce(np.in_app_enabled, true)
  into notify_assignee
  from public.notification_preferences np
  where np.user_id = new.assignee_id
    and np.category = 'projects';

  if coalesce(notify_assignee, true) then
    insert into public.notifications (user_id, category, title, body, href)
    values (
      new.assignee_id,
      'projects',
      'Task assigned to you',
      'You were assigned "' || new.title || '" in ' || coalesce(project_title, 'a project') || '.',
      '/dashboard/projects/' || new.project_id::text || '/tasks?task=' || new.id::text
    );
  end if;

  return new;
end;
$$;

create trigger project_tasks_notify_assignee
after insert or update of assignee_id on public.project_tasks
for each row execute function public.notify_project_task_assignee();

create or replace function public.notify_project_task_comment()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  task_row public.project_tasks%rowtype;
  project_title text;
  notify_assignee boolean;
begin
  select *
  into task_row
  from public.project_tasks t
  where t.id = new.task_id;

  if task_row.assignee_id is null or task_row.assignee_id = new.author_id then
    return new;
  end if;

  select p.title
  into project_title
  from public.projects p
  where p.id = task_row.project_id;

  select coalesce(np.in_app_enabled, true)
  into notify_assignee
  from public.notification_preferences np
  where np.user_id = task_row.assignee_id
    and np.category = 'projects';

  if coalesce(notify_assignee, true) then
    insert into public.notifications (user_id, category, title, body, href)
    values (
      task_row.assignee_id,
      'projects',
      'New task comment',
      'A teammate commented on "' || task_row.title || '" in ' || coalesce(project_title, 'a project') || '.',
      '/dashboard/projects/' || task_row.project_id::text || '/tasks?task=' || task_row.id::text
    );
  end if;

  return new;
end;
$$;

create trigger project_task_comments_notify_assignee
after insert on public.project_task_comments
for each row execute function public.notify_project_task_comment();

create trigger project_tasks_audit
after insert or update on public.project_tasks
for each row execute function public.record_security_audit();

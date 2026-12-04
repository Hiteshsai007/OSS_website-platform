-- Repository Issue Tracker & Two-Way GitHub Sync Platform
-- Supports multi-repository project workspaces, configurable workflows,
-- Jira/Trac triage fields, relationships, custom fields, boards, automation,
-- attachments, user-attributed GitHub App authorizations, and durable sync queues.

-- 1. Register issue tracker permissions (§26)
insert into public.permissions (key, description) values
  ('issues.view', 'View public or permitted repository issues'),
  ('issues.create', 'Create new repository issues'),
  ('issues.edit_own', 'Edit issues created by the authenticated user'),
  ('issues.edit_any', 'Edit any issue within permitted repositories'),
  ('issues.delete', 'Archive or delete issues'),
  ('issues.transition', 'Change workflow status and resolution'),
  ('issues.assign', 'Assign or unassign repository issues'),
  ('issues.triage', 'Update type, severity, priority, labels, component, and versions'),
  ('issues.comment', 'Post public comments and reactions on issues'),
  ('issues.comment_internal', 'Create and view maintainer-only internal notes'),
  ('issues.moderate_comments', 'Edit, hide, or delete other users comments'),
  ('issues.attach_files', 'Upload and manage issue attachments'),
  ('issues.manage_labels', 'Create and manage repository labels, components, and versions'),
  ('issues.manage_milestones', 'Create, edit, and close repository milestones'),
  ('issues.manage_workflows', 'Configure issue workflow statuses and transitions'),
  ('issues.manage_custom_fields', 'Configure repository custom field definitions'),
  ('issues.manage_automations', 'Configure repository issue automation rules'),
  ('issues.manage_boards', 'Configure Kanban board columns, WIP limits, and swimlanes'),
  ('issues.export_reports', 'Export issue analytics and CSV reports'),
  ('issues.view_sync_logs', 'View GitHub sync diagnostics and retry dead-letter jobs')
on conflict (key) do nothing;

insert into public.role_permissions (role_id, permission_id)
select r.id, p.id
from public.roles r
cross join public.permissions p
where r.key = 'president'
  and p.key like 'issues.%'
on conflict do nothing;

insert into public.role_permissions (role_id, permission_id)
select r.id, p.id
from public.roles r
join public.permissions p on p.key in (
  'issues.view', 'issues.create', 'issues.edit_own', 'issues.edit_any',
  'issues.transition', 'issues.assign', 'issues.triage', 'issues.comment',
  'issues.comment_internal', 'issues.moderate_comments', 'issues.attach_files',
  'issues.manage_labels', 'issues.manage_milestones', 'issues.manage_workflows',
  'issues.manage_custom_fields', 'issues.manage_automations',
  'issues.manage_boards', 'issues.export_reports', 'issues.view_sync_logs'
)
where r.key in ('vice_president', 'secretary', 'joint_secretary', 'tech_lead')
on conflict do nothing;

insert into public.role_permissions (role_id, permission_id)
select r.id, p.id
from public.roles r
join public.permissions p on p.key in (
  'issues.view', 'issues.create', 'issues.edit_own', 'issues.comment', 'issues.attach_files'
)
where r.key = 'member'
on conflict do nothing;

-- 2. Security & Membership helper functions
create or replace function public.is_verified_active_user()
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
      join public.profiles pr on pr.id = u.id
      where u.id = (select auth.uid())
        and u.email_confirmed_at is not null
        and pr.account_status = 'active'
    );
$$;

revoke execute on function public.is_verified_active_user() from public;
grant execute on function public.is_verified_active_user() to anon, authenticated;

create or replace function public.is_project_maintainer(target_project_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select
    public.is_verified_active_user()
    and (
      public.has_permission('projects.manage')
      or exists (
        select 1
        from public.project_members pm
        where pm.project_id = target_project_id
          and pm.user_id = (select auth.uid())
          and pm.role in ('lead', 'maintainer')
          and pm.status = 'active'
      )
    );
$$;

revoke execute on function public.is_project_maintainer(uuid) from public;
grant execute on function public.is_project_maintainer(uuid) to anon, authenticated;

create or replace function public.is_project_contributor_or_above(target_project_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select
    public.is_verified_active_user()
    and (
      public.has_permission('projects.manage')
      or public.is_project_member(target_project_id)
    );
$$;

revoke execute on function public.is_project_contributor_or_above(uuid) from public;
grant execute on function public.is_project_contributor_or_above(uuid) to anon, authenticated;

-- 3. Multi-repository linking per project
create table public.project_repositories (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  github_repository_id bigint unique check (github_repository_id is null or github_repository_id > 0),
  owner_login text not null check (char_length(btrim(owner_login)) between 1 and 100),
  name text not null check (char_length(btrim(name)) between 1 and 150),
  full_name text not null check (full_name ~ '^[^[:space:]/]+/[^[:space:]/]+$'),
  slug text not null check (slug = lower(slug) and slug ~ '^[a-z0-9._-]+$'),
  description text not null default '',
  html_url text check (html_url is null or html_url ~ '^https://[^[:space:]]+$'),
  default_branch text not null default 'main' check (char_length(btrim(default_branch)) between 1 and 120),
  is_primary boolean not null default false,
  is_private boolean not null default false,
  is_archived boolean not null default false,
  is_active boolean not null default true,
  sync_enabled boolean not null default true,
  installation_id bigint check (installation_id is null or installation_id > 0),
  default_workflow_id uuid,
  github_last_synced_at timestamptz,
  github_last_webhook_at timestamptz,
  github_sync_cursor text,
  last_allocated_issue_number integer not null default 0 check (last_allocated_issue_number >= 0),
  last_sync_status text not null default 'pending'
    check (last_sync_status in ('pending', 'healthy', 'degraded', 'paused', 'error')),
  last_sync_error text,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (project_id, slug)
);

create unique index project_repositories_full_name_lower_unique
  on public.project_repositories (lower(full_name));
create unique index project_repositories_primary_unique
  on public.project_repositories (project_id)
  where is_primary = true and is_active = true;
create index project_repositories_project_active_idx
  on public.project_repositories (project_id, is_active, is_primary desc, name);

create or replace function public.can_view_project_repository(target_repository_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.project_repositories pr
    join public.projects p on p.id = pr.project_id
    where pr.id = target_repository_id
      and pr.is_active = true
      and (
        public.is_project_maintainer(p.id)
        or (
          not pr.is_private
          and (
            p.visibility = 'public'
            or (p.visibility = 'registered' and public.is_verified_active_user())
            or (p.visibility = 'members' and public.is_project_member(p.id))
          )
        )
        or (
          pr.is_private
          and public.is_project_contributor_or_above(p.id)
        )
      )
  );
$$;

revoke execute on function public.can_view_project_repository(uuid) from public;
grant execute on function public.can_view_project_repository(uuid) to anon, authenticated;

-- 4. User-attributed GitHub App write authorizations (stored server-side encrypted)
create table public.github_user_authorizations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null unique references auth.users(id) on delete cascade,
  github_account_id bigint not null unique check (github_account_id > 0),
  github_username text not null
    check (github_username ~ '^[A-Za-z0-9]+(-[A-Za-z0-9]+)*$' and char_length(github_username) <= 39),
  access_token_encrypted text not null check (char_length(access_token_encrypted) >= 20),
  refresh_token_encrypted text,
  token_expires_at timestamptz,
  refresh_token_expires_at timestamptz,
  scopes text[] not null default '{}',
  authorization_status text not null default 'active'
    check (authorization_status in ('active', 'expired', 'revoked')),
  authorized_at timestamptz not null default now(),
  revoked_at timestamptz,
  updated_at timestamptz not null default now()
);

create index github_user_authorizations_status_idx
  on public.github_user_authorizations (user_id, authorization_status);

-- 5. Workflows & Statuses
create table public.issue_workflows (
  id uuid primary key default gen_random_uuid(),
  repository_id uuid not null references public.project_repositories(id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 80),
  description text not null default '',
  is_default boolean not null default false,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (repository_id, name)
);

alter table public.project_repositories
  add constraint project_repositories_default_workflow_fkey
  foreign key (default_workflow_id) references public.issue_workflows(id) on delete set null;

create table public.issue_workflow_statuses (
  id uuid primary key default gen_random_uuid(),
  workflow_id uuid not null references public.issue_workflows(id) on delete cascade,
  key text not null check (key = lower(key) and key ~ '^[a-z0-9][a-z0-9_-]{0,49}$'),
  label text not null check (char_length(btrim(label)) between 1 and 60),
  category text not null check (category in ('open', 'in_progress', 'in_review', 'resolved', 'closed')),
  github_state text not null check (github_state in ('open', 'closed')),
  color text not null default '#4b5563' check (color ~ '^#[0-9a-fA-F]{6}$'),
  position integer not null default 0 check (position >= 0),
  is_initial boolean not null default false,
  is_terminal boolean not null default false,
  created_at timestamptz not null default now(),
  unique (workflow_id, key)
);

create index issue_workflow_statuses_workflow_pos_idx
  on public.issue_workflow_statuses (workflow_id, position, key);

create table public.issue_workflow_transitions (
  id uuid primary key default gen_random_uuid(),
  workflow_id uuid not null references public.issue_workflows(id) on delete cascade,
  from_status_id uuid not null references public.issue_workflow_statuses(id) on delete cascade,
  to_status_id uuid not null references public.issue_workflow_statuses(id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 80),
  requires_resolution boolean not null default false,
  requires_comment boolean not null default false,
  allowed_roles text[] not null default array['lead', 'maintainer', 'contributor']::text[],
  created_at timestamptz not null default now(),
  unique (workflow_id, from_status_id, to_status_id),
  check (from_status_id <> to_status_id)
);

-- 6. Labels, Components, Versions, Milestones
create table public.issue_labels (
  id uuid primary key default gen_random_uuid(),
  repository_id uuid not null references public.project_repositories(id) on delete cascade,
  github_label_id bigint check (github_label_id is null or github_label_id > 0),
  name text not null check (char_length(btrim(name)) between 1 and 80),
  color text not null default '#6b7280' check (color ~ '^#[0-9a-fA-F]{6}$'),
  description text not null default '' check (char_length(description) <= 200),
  sync_state text not null default 'local_only'
    check (sync_state in ('synced', 'pending_create', 'pending_update', 'sync_failed', 'local_only')),
  synced_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index issue_labels_repo_name_lower_unique
  on public.issue_labels (repository_id, lower(name));

create table public.issue_components (
  id uuid primary key default gen_random_uuid(),
  repository_id uuid not null references public.project_repositories(id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 80),
  description text not null default '' check (char_length(description) <= 500),
  owner_user_id uuid references auth.users(id) on delete set null,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index issue_components_repo_name_lower_unique
  on public.issue_components (repository_id, lower(name));

create table public.issue_versions (
  id uuid primary key default gen_random_uuid(),
  repository_id uuid not null references public.project_repositories(id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 80),
  description text not null default '' check (char_length(description) <= 500),
  version_kind text not null default 'target' check (version_kind in ('affected', 'target', 'released')),
  released_at date,
  is_archived boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index issue_versions_repo_name_lower_unique
  on public.issue_versions (repository_id, lower(name));

create table public.repository_milestones (
  id uuid primary key default gen_random_uuid(),
  repository_id uuid not null references public.project_repositories(id) on delete cascade,
  github_milestone_id bigint check (github_milestone_id is null or github_milestone_id > 0),
  github_milestone_number integer check (github_milestone_number is null or github_milestone_number > 0),
  title text not null check (char_length(btrim(title)) between 1 and 150),
  description text not null default '' check (char_length(description) <= 5000),
  state text not null default 'open' check (state in ('open', 'closed')),
  due_on timestamptz,
  closed_at timestamptz,
  open_issues_count integer not null default 0 check (open_issues_count >= 0),
  closed_issues_count integer not null default 0 check (closed_issues_count >= 0),
  sync_state text not null default 'pending_create'
    check (sync_state in ('synced', 'pending_create', 'pending_update', 'sync_failed', 'github_only', 'local_only')),
  synced_at timestamptz,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index repository_milestones_repo_title_lower_unique
  on public.repository_milestones (repository_id, lower(title));
create unique index repository_milestones_github_id_unique
  on public.repository_milestones (repository_id, github_milestone_number);

-- 7. Core Issues Table
create table public.issues (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  repository_id uuid not null references public.project_repositories(id) on delete cascade,
  issue_number integer not null check (issue_number > 0),
  github_issue_id bigint unique check (github_issue_id is null or github_issue_id > 0),
  github_node_id text,
  github_html_url text check (github_html_url is null or github_html_url ~ '^https://github\.com/[^[:space:]]+$'),
  title text not null check (char_length(btrim(title)) between 1 and 500),
  body text not null default '' check (char_length(body) <= 65000),
  issue_type text not null default 'task'
    check (issue_type in ('bug', 'feature_request', 'enhancement', 'task', 'documentation', 'question', 'epic', 'subtask')),
  status_id uuid references public.issue_workflow_statuses(id) on delete set null,
  status_key text not null default 'open' check (status_key ~ '^[a-z0-9][a-z0-9_-]{0,49}$'),
  github_state text not null default 'open' check (github_state in ('open', 'closed')),
  state_reason text check (state_reason is null or state_reason in ('completed', 'not_planned', 'reopened', 'duplicate')),
  severity text not null default 'medium' check (severity in ('critical', 'high', 'medium', 'low', 'trivial')),
  priority text not null default 'P2' check (priority in ('P0', 'P1', 'P2', 'P3', 'P4')),
  resolution text check (resolution is null or resolution in (
    'fixed', 'duplicate', 'wont_fix', 'works_as_designed',
    'cannot_reproduce', 'incomplete', 'invalid', 'out_of_scope'
  )),
  resolution_note text check (resolution_note is null or char_length(resolution_note) <= 2000),
  component_id uuid references public.issue_components(id) on delete set null,
  affected_version_id uuid references public.issue_versions(id) on delete set null,
  target_version_id uuid references public.issue_versions(id) on delete set null,
  milestone_id uuid references public.repository_milestones(id) on delete set null,
  parent_issue_id uuid references public.issues(id) on delete set null,
  epic_issue_id uuid references public.issues(id) on delete set null,
  reporter_user_id uuid references auth.users(id) on delete set null,
  reporter_github_login text,
  assignee_user_id uuid references auth.users(id) on delete set null,
  assignee_github_logins text[] not null default '{}',
  story_points integer check (story_points is null or (story_points >= 0 and story_points <= 1000)),
  due_date date,
  environment text check (environment is null or char_length(environment) <= 1000),
  reproduction_steps text check (reproduction_steps is null or char_length(reproduction_steps) <= 15000),
  expected_behavior text check (expected_behavior is null or char_length(expected_behavior) <= 10000),
  actual_behavior text check (actual_behavior is null or char_length(actual_behavior) <= 10000),
  is_locked boolean not null default false,
  is_confidential boolean not null default false,
  is_archived boolean not null default false,
  sync_state text not null default 'pending_create'
    check (sync_state in ('synced', 'pending_create', 'pending_update', 'sync_failed', 'conflict', 'github_only', 'local_only')),
  sync_error text,
  correlation_id uuid,
  last_synced_at timestamptz,
  github_created_at timestamptz,
  github_updated_at timestamptz,
  closed_at timestamptz,
  closed_by uuid references auth.users(id) on delete set null,
  search_document tsvector not null default ''::tsvector,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (repository_id, issue_number),
  check (parent_issue_id is null or parent_issue_id <> id),
  check (epic_issue_id is null or epic_issue_id <> id)
);

create or replace function public.set_issue_search_document()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.search_document :=
    setweight(to_tsvector('english'::regconfig, coalesce(new.issue_number::text, '') || ' #' || coalesce(new.issue_number::text, '')), 'A')
    || setweight(to_tsvector('english'::regconfig, coalesce(new.title, '')), 'A')
    || setweight(to_tsvector('english'::regconfig, coalesce(new.body, '')), 'B')
    || setweight(to_tsvector('simple'::regconfig, coalesce(new.issue_type, '') || ' ' || coalesce(new.status_key, '') || ' ' || coalesce(new.priority, '') || ' ' || coalesce(new.severity, '') || ' ' || coalesce(new.reporter_github_login, '')), 'C');
  return new;
end;
$$;

create trigger issues_set_search_document
before insert or update of issue_number, title, body, issue_type, status_key, priority, severity, reporter_github_login
on public.issues
for each row execute function public.set_issue_search_document();

create index issues_search_document_idx on public.issues using gin (search_document);
create index issues_repo_status_updated_idx on public.issues (repository_id, status_key, updated_at desc) where not is_archived;
create index issues_repo_type_priority_idx on public.issues (repository_id, issue_type, priority, severity);
create index issues_milestone_idx on public.issues (milestone_id) where milestone_id is not null;
create index issues_parent_idx on public.issues (parent_issue_id) where parent_issue_id is not null;
create index issues_epic_idx on public.issues (epic_issue_id) where epic_issue_id is not null;
create index issues_assignee_idx on public.issues (assignee_user_id) where assignee_user_id is not null;
create index issues_reporter_idx on public.issues (reporter_user_id) where reporter_user_id is not null;
create index issues_sync_state_idx on public.issues (repository_id, sync_state) where sync_state <> 'synced';

create or replace function public.allocate_repository_issue_number(target_repository_id uuid)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  current_max integer;
  next_number integer;
begin
  select coalesce(max(i.issue_number), 0)
  into current_max
  from public.issues i
  where i.repository_id = target_repository_id;

  update public.project_repositories pr
  set last_allocated_issue_number = greatest(pr.last_allocated_issue_number, current_max) + 1,
      updated_at = now()
  where pr.id = target_repository_id
  returning pr.last_allocated_issue_number into next_number;

  if next_number is null then
    raise exception 'Repository % does not exist', target_repository_id using errcode = '22023';
  end if;

  return next_number;
end;
$$;

revoke execute on function public.allocate_repository_issue_number(uuid) from public, anon, authenticated;
grant execute on function public.allocate_repository_issue_number(uuid) to service_role;

-- 8. Label links, Comments, Activity, Status History
create table public.issue_label_links (
  issue_id uuid not null references public.issues(id) on delete cascade,
  label_id uuid not null references public.issue_labels(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (issue_id, label_id)
);

create index issue_label_links_label_idx on public.issue_label_links (label_id);

create table public.issue_comments (
  id uuid primary key default gen_random_uuid(),
  issue_id uuid not null references public.issues(id) on delete cascade,
  github_comment_id bigint unique check (github_comment_id is null or github_comment_id > 0),
  author_user_id uuid references auth.users(id) on delete set null,
  author_github_login text,
  body text not null check (char_length(btrim(body)) between 1 and 30000),
  is_internal boolean not null default false,
  is_deleted boolean not null default false,
  sync_state text not null default 'pending_create'
    check (sync_state in ('synced', 'pending_create', 'pending_update', 'sync_failed', 'conflict', 'github_only', 'local_only')),
  sync_error text,
  correlation_id uuid,
  edited_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index issue_comments_issue_created_idx on public.issue_comments (issue_id, created_at, id);

create table public.issue_activity (
  id bigint generated always as identity primary key,
  issue_id uuid not null references public.issues(id) on delete cascade,
  actor_user_id uuid references auth.users(id) on delete set null,
  actor_github_login text,
  event_type text not null check (char_length(btrim(event_type)) between 1 and 80),
  field_name text,
  old_value jsonb,
  new_value jsonb,
  source text not null default 'platform' check (source in ('platform', 'github', 'automation', 'reconciliation')),
  correlation_id uuid,
  created_at timestamptz not null default now()
);

create index issue_activity_issue_created_idx on public.issue_activity (issue_id, created_at, id);

create table public.issue_status_history (
  id bigint generated always as identity primary key,
  issue_id uuid not null references public.issues(id) on delete cascade,
  from_status_key text,
  to_status_key text not null,
  changed_by uuid references auth.users(id) on delete set null,
  source text not null default 'platform' check (source in ('platform', 'github', 'automation', 'reconciliation')),
  changed_at timestamptz not null default now()
);

create index issue_status_history_issue_changed_idx on public.issue_status_history (issue_id, changed_at desc);

-- 9. Directed Relationships with Cycle Prevention
create table public.issue_relationships (
  id uuid primary key default gen_random_uuid(),
  source_issue_id uuid not null references public.issues(id) on delete cascade,
  target_issue_id uuid not null references public.issues(id) on delete cascade,
  relationship_type text not null check (relationship_type in (
    'blocks', 'is_blocked_by', 'relates_to', 'duplicates', 'is_duplicated_by',
    'parent_of', 'child_of', 'causes', 'is_caused_by'
  )),
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  unique (source_issue_id, target_issue_id, relationship_type),
  check (source_issue_id <> target_issue_id)
);

create index issue_relationships_source_idx on public.issue_relationships (source_issue_id, relationship_type);
create index issue_relationships_target_idx on public.issue_relationships (target_issue_id, relationship_type);

create or replace function public.prevent_issue_relationship_cycles()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  has_cycle boolean := false;
  canonical_fwd text;
  canonical_rev text;
  edge_src uuid;
  edge_dst uuid;
begin
  case new.relationship_type
    when 'blocks' then canonical_fwd := 'blocks'; canonical_rev := 'is_blocked_by'; edge_src := new.source_issue_id; edge_dst := new.target_issue_id;
    when 'is_blocked_by' then canonical_fwd := 'blocks'; canonical_rev := 'is_blocked_by'; edge_src := new.target_issue_id; edge_dst := new.source_issue_id;
    when 'parent_of' then canonical_fwd := 'parent_of'; canonical_rev := 'child_of'; edge_src := new.source_issue_id; edge_dst := new.target_issue_id;
    when 'child_of' then canonical_fwd := 'parent_of'; canonical_rev := 'child_of'; edge_src := new.target_issue_id; edge_dst := new.source_issue_id;
    when 'causes' then canonical_fwd := 'causes'; canonical_rev := 'is_caused_by'; edge_src := new.source_issue_id; edge_dst := new.target_issue_id;
    when 'is_caused_by' then canonical_fwd := 'causes'; canonical_rev := 'is_caused_by'; edge_src := new.target_issue_id; edge_dst := new.source_issue_id;
    when 'duplicates' then canonical_fwd := 'duplicates'; canonical_rev := 'is_duplicated_by'; edge_src := new.source_issue_id; edge_dst := new.target_issue_id;
    when 'is_duplicated_by' then canonical_fwd := 'duplicates'; canonical_rev := 'is_duplicated_by'; edge_src := new.target_issue_id; edge_dst := new.source_issue_id;
    else canonical_fwd := null;
  end case;

  if canonical_fwd is not null then
    with recursive directed_edges(src_id, dst_id) as (
      select
        case when ir.relationship_type = canonical_fwd then ir.source_issue_id else ir.target_issue_id end,
        case when ir.relationship_type = canonical_fwd then ir.target_issue_id else ir.source_issue_id end
      from public.issue_relationships ir
      where ir.relationship_type in (canonical_fwd, canonical_rev)
        and (tg_op = 'INSERT' or ir.id <> new.id)
    ),
    graph(node_id, depth) as (
      select edge_dst, 1
      union all
      select de.dst_id, g.depth + 1
      from graph g
      join directed_edges de on de.src_id = g.node_id
      where g.depth < 32
    )
    select exists (select 1 from graph where node_id = edge_src)
    into has_cycle;

    if has_cycle then
      raise exception 'Circular issue relationship detected for %', new.relationship_type
        using errcode = '22023';
    end if;
  end if;
  return new;
end;
$$;

create trigger issue_relationships_cycle_guard
before insert or update on public.issue_relationships
for each row execute function public.prevent_issue_relationship_cycles();

-- 10. Watchers, Reactions, Attachments (private bucket)
create table public.issue_watchers (
  issue_id uuid not null references public.issues(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (issue_id, user_id)
);

create table public.issue_reactions (
  id uuid primary key default gen_random_uuid(),
  target_type text not null check (target_type in ('issue', 'comment')),
  issue_id uuid not null references public.issues(id) on delete cascade,
  comment_id uuid references public.issue_comments(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  emoji text not null check (emoji in ('+1', '-1', 'laugh', 'hooray', 'confused', 'heart', 'rocket', 'eyes')),
  created_at timestamptz not null default now(),
  check (
    (target_type = 'issue' and comment_id is null)
    or (target_type = 'comment' and comment_id is not null)
  )
);

create unique index issue_reactions_issue_unique
  on public.issue_reactions (issue_id, user_id, emoji)
  where target_type = 'issue';
create unique index issue_reactions_comment_unique
  on public.issue_reactions (comment_id, user_id, emoji)
  where target_type = 'comment';

create table public.issue_attachments (
  id uuid primary key default gen_random_uuid(),
  issue_id uuid not null references public.issues(id) on delete cascade,
  comment_id uuid references public.issue_comments(id) on delete set null,
  uploader_user_id uuid not null references auth.users(id) on delete cascade,
  storage_path text not null unique check (char_length(btrim(storage_path)) between 3 and 500),
  file_name text not null check (char_length(btrim(file_name)) between 1 and 255),
  mime_type text not null check (mime_type in (
    'image/png', 'image/jpeg', 'image/webp', 'application/pdf', 'text/plain', 'text/markdown', 'application/json'
  )),
  byte_size bigint not null check (byte_size > 0 and byte_size <= 10485760),
  checksum_sha256 text not null check (checksum_sha256 ~ '^[0-9a-f]{64}$'),
  scan_status text not null default 'clean' check (scan_status in ('pending', 'clean', 'blocked')),
  created_at timestamptz not null default now()
);

create index issue_attachments_issue_idx on public.issue_attachments (issue_id, created_at);

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'issue-attachments',
  'issue-attachments',
  false,
  10485760,
  array['image/png', 'image/jpeg', 'image/webp', 'application/pdf', 'text/plain', 'text/markdown', 'application/json']
)
on conflict (id) do update
set public = false,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

-- 11. Saved Filters, Custom Fields, Boards, Automations
create table public.issue_saved_filters (
  id uuid primary key default gen_random_uuid(),
  repository_id uuid not null references public.project_repositories(id) on delete cascade,
  owner_user_id uuid not null references auth.users(id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 100),
  description text not null default '' check (char_length(description) <= 400),
  visibility text not null default 'private' check (visibility in ('private', 'maintainer', 'public')),
  filter_spec jsonb not null check (jsonb_typeof(filter_spec) = 'object'),
  sort_spec jsonb not null default '{"field":"updated_at","direction":"desc"}'::jsonb
    check (jsonb_typeof(sort_spec) = 'object'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index issue_saved_filters_repo_visibility_idx
  on public.issue_saved_filters (repository_id, visibility, owner_user_id);

create table public.issue_custom_field_definitions (
  id uuid primary key default gen_random_uuid(),
  repository_id uuid not null references public.project_repositories(id) on delete cascade,
  field_key text not null check (field_key ~ '^[a-z][a-z0-9_]{1,49}$'),
  label text not null check (char_length(btrim(label)) between 1 and 80),
  field_type text not null check (field_type in (
    'text', 'textarea', 'number', 'date', 'boolean', 'select', 'multi_select', 'url', 'user'
  )),
  options jsonb not null default '[]'::jsonb check (jsonb_typeof(options) = 'array'),
  applies_to_types text[] not null default '{}',
  is_required boolean not null default false,
  is_active boolean not null default true,
  position integer not null default 0 check (position >= 0),
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (repository_id, field_key)
);

create table public.issue_custom_field_values (
  issue_id uuid not null references public.issues(id) on delete cascade,
  field_definition_id uuid not null references public.issue_custom_field_definitions(id) on delete cascade,
  value_json jsonb not null,
  updated_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now(),
  primary key (issue_id, field_definition_id)
);

create table public.issue_boards (
  id uuid primary key default gen_random_uuid(),
  repository_id uuid not null references public.project_repositories(id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 80),
  is_default boolean not null default false,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (repository_id, name)
);

create table public.issue_board_columns (
  id uuid primary key default gen_random_uuid(),
  board_id uuid not null references public.issue_boards(id) on delete cascade,
  status_key text not null check (status_key ~ '^[a-z0-9][a-z0-9_-]{0,49}$'),
  label text not null check (char_length(btrim(label)) between 1 and 60),
  position integer not null default 0 check (position >= 0),
  wip_limit integer check (wip_limit is null or wip_limit >= 1),
  created_at timestamptz not null default now(),
  unique (board_id, status_key)
);

create table public.issue_board_settings (
  board_id uuid primary key references public.issue_boards(id) on delete cascade,
  default_swimlane text not null default 'none' check (default_swimlane in ('none', 'priority', 'assignee', 'epic')),
  show_card_labels boolean not null default true,
  show_card_assignee boolean not null default true,
  show_card_story_points boolean not null default true,
  updated_at timestamptz not null default now()
);

create table public.issue_automation_rules (
  id uuid primary key default gen_random_uuid(),
  repository_id uuid not null references public.project_repositories(id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 120),
  description text not null default '',
  trigger_event text not null check (trigger_event in (
    'issue_created', 'issue_updated', 'status_changed', 'comment_added', 'label_added'
  )),
  conditions jsonb not null default '{}'::jsonb check (jsonb_typeof(conditions) = 'object'),
  actions jsonb not null default '[]'::jsonb check (jsonb_typeof(actions) = 'array'),
  is_enabled boolean not null default true,
  execution_order integer not null default 0,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.issue_automation_executions (
  id bigint generated always as identity primary key,
  rule_id uuid not null references public.issue_automation_rules(id) on delete cascade,
  issue_id uuid not null references public.issues(id) on delete cascade,
  correlation_id uuid not null,
  status text not null check (status in ('executed', 'skipped', 'failed')),
  details jsonb not null default '{}'::jsonb,
  executed_at timestamptz not null default now(),
  unique (rule_id, issue_id, correlation_id)
);

-- 12. Durable GitHub Two-Way Sync Queues & Operation Logs
create table public.github_webhook_deliveries (
  delivery_id text primary key check (length(delivery_id) between 1 and 128),
  event_name text not null check (event_name ~ '^[a-z_]{1,64}$'),
  action text,
  github_repository_id bigint,
  installation_id bigint,
  payload jsonb not null default '{}'::jsonb,
  status text not null default 'pending' check (status in ('pending', 'processing', 'processed', 'failed', 'dead_letter', 'ignored')),
  attempts integer not null default 0 check (attempts >= 0),
  last_error text,
  next_retry_at timestamptz,
  received_at timestamptz not null default now(),
  processed_at timestamptz
);

create index github_webhook_deliveries_retry_idx
  on public.github_webhook_deliveries (status, next_retry_at)
  where status in ('pending', 'failed');

create table public.github_sync_jobs (
  id uuid primary key default gen_random_uuid(),
  repository_id uuid references public.project_repositories(id) on delete cascade,
  issue_id uuid references public.issues(id) on delete set null,
  comment_id uuid references public.issue_comments(id) on delete set null,
  milestone_id uuid references public.repository_milestones(id) on delete set null,
  actor_user_id uuid references auth.users(id) on delete set null,
  direction text not null check (direction in ('outbound', 'inbound', 'reconcile')),
  operation_type text not null check (char_length(btrim(operation_type)) between 2 and 80),
  payload jsonb not null default '{}'::jsonb,
  correlation_id uuid not null default gen_random_uuid(),
  status text not null default 'pending'
    check (status in ('pending', 'processing', 'completed', 'failed', 'dead_letter')),
  attempts integer not null default 0 check (attempts >= 0),
  max_attempts integer not null default 5 check (max_attempts >= 1),
  next_retry_at timestamptz not null default now(),
  last_error text,
  locked_at timestamptz,
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index github_sync_jobs_queue_idx
  on public.github_sync_jobs (status, next_retry_at)
  where status in ('pending', 'failed');
create index github_sync_jobs_repo_idx
  on public.github_sync_jobs (repository_id, created_at desc);

create table public.github_sync_operations (
  id bigint generated always as identity primary key,
  repository_id uuid references public.project_repositories(id) on delete cascade,
  issue_id uuid references public.issues(id) on delete set null,
  actor_user_id uuid references auth.users(id) on delete set null,
  direction text not null check (direction in ('outbound', 'inbound', 'reconcile')),
  operation_type text not null,
  correlation_id uuid,
  outcome text not null check (outcome in ('success', 'conflict', 'failed', 'skipped')),
  http_status integer,
  message text,
  created_at timestamptz not null default now()
);

create index github_sync_operations_repo_created_idx
  on public.github_sync_operations (repository_id, created_at desc);

-- 13. Bootstrap default workflow + Kanban board whenever a repository is created
create or replace function public.bootstrap_repository_workflow_and_board(target_repository_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  workflow_uuid uuid;
  board_uuid uuid;
  s_open uuid;
  s_prog uuid;
  s_rev uuid;
  s_res uuid;
  s_closed uuid;
begin
  select pr.default_workflow_id into workflow_uuid
  from public.project_repositories pr
  where pr.id = target_repository_id;

  if workflow_uuid is null then
    insert into public.issue_workflows (repository_id, name, description, is_default)
    values (target_repository_id, 'Default Club Workflow', 'Standard 5-stage engineering workflow synchronized with GitHub.', true)
    on conflict (repository_id, name) do update set is_default = true
    returning id into workflow_uuid;

    insert into public.issue_workflow_statuses (workflow_id, key, label, category, github_state, color, position, is_initial, is_terminal)
    values
      (workflow_uuid, 'open', 'Open', 'open', 'open', '#2563eb', 0, true, false),
      (workflow_uuid, 'in_progress', 'In Progress', 'in_progress', 'open', '#d97706', 1, false, false),
      (workflow_uuid, 'in_review', 'In Review', 'in_review', 'open', '#7c3aed', 2, false, false),
      (workflow_uuid, 'resolved', 'Resolved', 'resolved', 'closed', '#059669', 3, false, true),
      (workflow_uuid, 'closed', 'Closed', 'closed', 'closed', '#4b5563', 4, false, true)
    on conflict (workflow_id, key) do nothing;

    select id into s_open from public.issue_workflow_statuses where workflow_id = workflow_uuid and key = 'open';
    select id into s_prog from public.issue_workflow_statuses where workflow_id = workflow_uuid and key = 'in_progress';
    select id into s_rev from public.issue_workflow_statuses where workflow_id = workflow_uuid and key = 'in_review';
    select id into s_res from public.issue_workflow_statuses where workflow_id = workflow_uuid and key = 'resolved';
    select id into s_closed from public.issue_workflow_statuses where workflow_id = workflow_uuid and key = 'closed';

    insert into public.issue_workflow_transitions (workflow_id, from_status_id, to_status_id, name, requires_resolution, allowed_roles)
    values
      (workflow_uuid, s_open, s_prog, 'Start progress', false, array['lead', 'maintainer', 'contributor']::text[]),
      (workflow_uuid, s_open, s_rev, 'Send to review', false, array['lead', 'maintainer', 'contributor']::text[]),
      (workflow_uuid, s_open, s_res, 'Resolve', true, array['lead', 'maintainer']::text[]),
      (workflow_uuid, s_open, s_closed, 'Close', true, array['lead', 'maintainer']::text[]),
      (workflow_uuid, s_prog, s_open, 'Return to open', false, array['lead', 'maintainer', 'contributor']::text[]),
      (workflow_uuid, s_prog, s_rev, 'Ready for review', false, array['lead', 'maintainer', 'contributor']::text[]),
      (workflow_uuid, s_prog, s_res, 'Resolve', true, array['lead', 'maintainer']::text[]),
      (workflow_uuid, s_prog, s_closed, 'Close', true, array['lead', 'maintainer']::text[]),
      (workflow_uuid, s_rev, s_prog, 'Request changes', false, array['lead', 'maintainer', 'contributor']::text[]),
      (workflow_uuid, s_rev, s_res, 'Approve & resolve', true, array['lead', 'maintainer']::text[]),
      (workflow_uuid, s_rev, s_closed, 'Close', true, array['lead', 'maintainer']::text[]),
      (workflow_uuid, s_res, s_open, 'Reopen', false, array['lead', 'maintainer', 'contributor']::text[]),
      (workflow_uuid, s_res, s_closed, 'Close', false, array['lead', 'maintainer']::text[]),
      (workflow_uuid, s_closed, s_open, 'Reopen', false, array['lead', 'maintainer', 'contributor']::text[])
    on conflict (workflow_id, from_status_id, to_status_id) do nothing;

    update public.project_repositories
    set default_workflow_id = workflow_uuid
    where id = target_repository_id;
  end if;

  if not exists (
    select 1 from public.issue_boards b where b.repository_id = target_repository_id
  ) then
    insert into public.issue_boards (repository_id, name, is_default)
    values (target_repository_id, 'Repository Board', true)
    returning id into board_uuid;

    insert into public.issue_board_columns (board_id, status_key, label, position)
    values
      (board_uuid, 'open', 'Open', 0),
      (board_uuid, 'in_progress', 'In Progress', 1),
      (board_uuid, 'in_review', 'In Review', 2),
      (board_uuid, 'resolved', 'Resolved', 3),
      (board_uuid, 'closed', 'Closed', 4)
    on conflict (board_id, status_key) do nothing;

    insert into public.issue_board_settings (board_id)
    values (board_uuid)
    on conflict (board_id) do nothing;
  end if;

  return workflow_uuid;
end;
$$;

create or replace function public.handle_project_repository_insert()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.bootstrap_repository_workflow_and_board(new.id);
  return new;
end;
$$;

create trigger project_repositories_bootstrap_trigger
after insert on public.project_repositories
for each row execute function public.handle_project_repository_insert();

-- 14. Backfill existing GitHub-linked projects into project_repositories
insert into public.project_repositories (
  project_id,
  github_repository_id,
  owner_login,
  name,
  full_name,
  slug,
  description,
  html_url,
  is_primary,
  is_private,
  is_archived
)
select
  p.id,
  p.github_repository_id,
  coalesce(gr.owner_login, split_part(regexp_replace(substring(p.repository_url from '^https://github\.com/([^/]+/[^/?#]+)'), '\.git$', ''), '/', 1)),
  coalesce(gr.name, split_part(regexp_replace(substring(p.repository_url from '^https://github\.com/([^/]+/[^/?#]+)'), '\.git$', ''), '/', 2)),
  coalesce(gr.full_name, regexp_replace(substring(p.repository_url from '^https://github\.com/([^/]+/[^/?#]+)'), '\.git$', '')),
  lower(regexp_replace(coalesce(gr.name, p.slug), '[^a-zA-Z0-9._-]+', '-', 'g')),
  coalesce(gr.description, p.summary, ''),
  coalesce(gr.repository_url, p.repository_url),
  true,
  coalesce(gr.is_private, false),
  coalesce(gr.is_archived, false)
from public.projects p
left join public.github_repositories gr on gr.github_repository_id = p.github_repository_id
where p.repository_url ~ '^https://github\.com/[^/]+/[^/?#]+'
on conflict do nothing;

-- 15. Row Level Security & Column Privileges
alter table public.project_repositories enable row level security;
alter table public.github_user_authorizations enable row level security;
alter table public.issue_workflows enable row level security;
alter table public.issue_workflow_statuses enable row level security;
alter table public.issue_workflow_transitions enable row level security;
alter table public.issue_labels enable row level security;
alter table public.issue_components enable row level security;
alter table public.issue_versions enable row level security;
alter table public.repository_milestones enable row level security;
alter table public.issues enable row level security;
alter table public.issue_label_links enable row level security;
alter table public.issue_comments enable row level security;
alter table public.issue_activity enable row level security;
alter table public.issue_status_history enable row level security;
alter table public.issue_relationships enable row level security;
alter table public.issue_watchers enable row level security;
alter table public.issue_reactions enable row level security;
alter table public.issue_attachments enable row level security;
alter table public.issue_saved_filters enable row level security;
alter table public.issue_custom_field_definitions enable row level security;
alter table public.issue_custom_field_values enable row level security;
alter table public.issue_boards enable row level security;
alter table public.issue_board_columns enable row level security;
alter table public.issue_board_settings enable row level security;
alter table public.issue_automation_rules enable row level security;
alter table public.issue_automation_executions enable row level security;
alter table public.github_webhook_deliveries enable row level security;
alter table public.github_sync_jobs enable row level security;
alter table public.github_sync_operations enable row level security;

-- Lock down encrypted GitHub user authorization tokens from client roles
revoke all on public.github_user_authorizations from public, anon, authenticated;
grant select (
  id, user_id, github_account_id, github_username, scopes,
  authorization_status, authorized_at, token_expires_at, revoked_at, updated_at
) on public.github_user_authorizations to authenticated;
grant all on public.github_user_authorizations to service_role;

create policy github_user_authorizations_owner_read
on public.github_user_authorizations for select to authenticated
using ((select auth.uid()) = user_id);

-- Public / project-scoped reads
create policy project_repositories_read
on public.project_repositories for select to anon, authenticated
using (public.can_view_project_repository(id));

create policy project_repositories_manage
on public.project_repositories for all to authenticated
using (public.is_project_maintainer(project_id))
with check (public.is_project_maintainer(project_id));

create or replace function public.enforce_project_repository_privacy_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- Allow server/service_role and superuser migrations to set authoritative GitHub privacy metadata
  if current_setting('role', true) is distinct from 'authenticated' then
    return new;
  end if;

  if tg_op = 'INSERT' then
    if new.is_private = false
       or new.github_repository_id is not null
       or new.installation_id is not null
       or new.github_last_synced_at is not null
       or new.github_last_webhook_at is not null
       or new.github_sync_cursor is not null
       or new.last_sync_status is distinct from 'pending' then
      raise exception 'GitHub repository privacy and sync metadata are server-managed'
        using errcode = '42501';
    end if;
    return new;
  end if;

  if new.is_private is distinct from old.is_private
     or new.github_repository_id is distinct from old.github_repository_id
     or new.installation_id is distinct from old.installation_id
     or new.github_last_synced_at is distinct from old.github_last_synced_at
     or new.github_last_webhook_at is distinct from old.github_last_webhook_at
     or new.github_sync_cursor is distinct from old.github_sync_cursor
     or new.last_sync_status is distinct from old.last_sync_status then
    raise exception 'GitHub repository privacy and sync metadata are server-managed'
      using errcode = '42501';
  end if;

  return new;
end;
$$;

create trigger trg_project_repositories_privacy_guard
  before insert or update on public.project_repositories
  for each row execute function public.enforce_project_repository_privacy_guard();

create policy issue_workflows_read
on public.issue_workflows for select to anon, authenticated
using (public.can_view_project_repository(repository_id));

create policy issue_workflows_manage
on public.issue_workflows for all to authenticated
using (exists (
  select 1 from public.project_repositories pr
  where pr.id = issue_workflows.repository_id
    and public.is_project_maintainer(pr.project_id)
))
with check (exists (
  select 1 from public.project_repositories pr
  where pr.id = issue_workflows.repository_id
    and public.is_project_maintainer(pr.project_id)
));

create policy issue_workflow_statuses_read
on public.issue_workflow_statuses for select to anon, authenticated
using (exists (
  select 1 from public.issue_workflows iw
  where iw.id = issue_workflow_statuses.workflow_id
    and public.can_view_project_repository(iw.repository_id)
));

create policy issue_workflow_statuses_manage
on public.issue_workflow_statuses for all to authenticated
using (exists (
  select 1 from public.issue_workflows iw
  join public.project_repositories pr on pr.id = iw.repository_id
  where iw.id = issue_workflow_statuses.workflow_id
    and public.is_project_maintainer(pr.project_id)
))
with check (exists (
  select 1 from public.issue_workflows iw
  join public.project_repositories pr on pr.id = iw.repository_id
  where iw.id = issue_workflow_statuses.workflow_id
    and public.is_project_maintainer(pr.project_id)
));

create policy issue_workflow_transitions_read
on public.issue_workflow_transitions for select to anon, authenticated
using (exists (
  select 1 from public.issue_workflows iw
  where iw.id = issue_workflow_transitions.workflow_id
    and public.can_view_project_repository(iw.repository_id)
));

create policy issue_workflow_transitions_manage
on public.issue_workflow_transitions for all to authenticated
using (exists (
  select 1 from public.issue_workflows iw
  join public.project_repositories pr on pr.id = iw.repository_id
  where iw.id = issue_workflow_transitions.workflow_id
    and public.is_project_maintainer(pr.project_id)
))
with check (exists (
  select 1 from public.issue_workflows iw
  join public.project_repositories pr on pr.id = iw.repository_id
  where iw.id = issue_workflow_transitions.workflow_id
    and public.is_project_maintainer(pr.project_id)
));

-- Repository metadata policies
create policy issue_labels_read on public.issue_labels for select to anon, authenticated
using (public.can_view_project_repository(repository_id));

create policy issue_labels_manage on public.issue_labels for all to authenticated
using (exists (
  select 1 from public.project_repositories pr
  where pr.id = issue_labels.repository_id and public.is_project_maintainer(pr.project_id)
))
with check (exists (
  select 1 from public.project_repositories pr
  where pr.id = issue_labels.repository_id and public.is_project_maintainer(pr.project_id)
));

create policy issue_components_read on public.issue_components for select to anon, authenticated
using (public.can_view_project_repository(repository_id));

create policy issue_components_manage on public.issue_components for all to authenticated
using (exists (
  select 1 from public.project_repositories pr
  where pr.id = issue_components.repository_id and public.is_project_maintainer(pr.project_id)
))
with check (exists (
  select 1 from public.project_repositories pr
  where pr.id = issue_components.repository_id and public.is_project_maintainer(pr.project_id)
));

create policy issue_versions_read on public.issue_versions for select to anon, authenticated
using (public.can_view_project_repository(repository_id));

create policy issue_versions_manage on public.issue_versions for all to authenticated
using (exists (
  select 1 from public.project_repositories pr
  where pr.id = issue_versions.repository_id and public.is_project_maintainer(pr.project_id)
))
with check (exists (
  select 1 from public.project_repositories pr
  where pr.id = issue_versions.repository_id and public.is_project_maintainer(pr.project_id)
));

create policy repository_milestones_read on public.repository_milestones for select to anon, authenticated
using (public.can_view_project_repository(repository_id));

create policy repository_milestones_manage on public.repository_milestones for all to authenticated
using (exists (
  select 1 from public.project_repositories pr
  where pr.id = repository_milestones.repository_id and public.is_project_maintainer(pr.project_id)
))
with check (exists (
  select 1 from public.project_repositories pr
  where pr.id = repository_milestones.repository_id and public.is_project_maintainer(pr.project_id)
));

-- Issues visibility & modification policies
create policy issues_read
on public.issues for select to anon, authenticated
using (
  not is_archived
  and public.can_view_project_repository(repository_id)
  and (
    not is_confidential
    or (select auth.uid()) = reporter_user_id
    or (select auth.uid()) = assignee_user_id
    or public.is_project_maintainer(project_id)
  )
);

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

create trigger issues_enforce_insert_permissions
before insert on public.issues
for each row execute function public.enforce_issue_insert_permissions();

create policy issues_insert
on public.issues for insert to authenticated
with check (
  public.is_verified_active_user()
  and public.can_view_project_repository(repository_id)
  and (reporter_user_id is null or reporter_user_id = (select auth.uid()))
  and exists (
    select 1 from public.project_repositories pr
    where pr.id = issues.repository_id and pr.project_id = issues.project_id and not pr.is_archived
  )
);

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

create trigger issues_enforce_update_permissions
before update on public.issues
for each row execute function public.enforce_issue_update_permissions();

create policy issues_update
on public.issues for update to authenticated
using (
  public.is_verified_active_user()
  and (
    public.is_project_maintainer(project_id)
    or reporter_user_id = (select auth.uid())
    or assignee_user_id = (select auth.uid())
  )
)
with check (
  public.is_verified_active_user()
  and (
    public.is_project_maintainer(project_id)
    or reporter_user_id = (select auth.uid())
    or assignee_user_id = (select auth.uid())
  )
);

create policy issue_label_links_read on public.issue_label_links for select to anon, authenticated
using (exists (
  select 1 from public.issues i
  where i.id = issue_label_links.issue_id and not i.is_archived and public.can_view_project_repository(i.repository_id)
));

create policy issue_label_links_write on public.issue_label_links for all to authenticated
using (exists (
  select 1 from public.issues i
  where i.id = issue_label_links.issue_id
    and (public.is_project_maintainer(i.project_id) or i.reporter_user_id = (select auth.uid()))
))
with check (exists (
  select 1 from public.issues i
  where i.id = issue_label_links.issue_id
    and (public.is_project_maintainer(i.project_id) or i.reporter_user_id = (select auth.uid()))
));

-- Comments (internal notes isolated from public & non-maintainers)
create policy issue_comments_public_read on public.issue_comments for select to anon, authenticated
using (
  not is_deleted
  and not is_internal
  and exists (
    select 1 from public.issues i
    where i.id = issue_comments.issue_id
      and not i.is_archived
      and public.can_view_project_repository(i.repository_id)
      and (
        not i.is_confidential
        or (select auth.uid()) = i.reporter_user_id
        or (select auth.uid()) = i.assignee_user_id
        or public.is_project_maintainer(i.project_id)
      )
  )
);

create policy issue_comments_internal_read on public.issue_comments for select to authenticated
using (
  not is_deleted
  and is_internal
  and exists (
    select 1 from public.issues i
    where i.id = issue_comments.issue_id
      and not i.is_archived
      and public.can_view_project_repository(i.repository_id)
      and (
        public.is_project_maintainer(i.project_id)
        or public.has_permission('issues.comment_internal')
      )
  )
);

create or replace function public.can_view_issue(target_issue_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.issues i
    where i.id = target_issue_id
      and not i.is_archived
      and public.can_view_project_repository(i.repository_id)
      and (
        not i.is_confidential
        or (select auth.uid()) = i.reporter_user_id
        or (select auth.uid()) = i.assignee_user_id
        or public.is_project_maintainer(i.project_id)
      )
  );
$$;

revoke execute on function public.can_view_issue(uuid) from public;
grant execute on function public.can_view_issue(uuid) to anon, authenticated;

create or replace function public.get_issue_watcher_count(target_issue_id uuid)
returns integer
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.can_view_issue(target_issue_id) then
    return 0;
  end if;

  return (
    select count(*)::integer
    from public.issue_watchers w
    where w.issue_id = target_issue_id
  );
end;
$$;

revoke execute on function public.get_issue_watcher_count(uuid) from public;
grant execute on function public.get_issue_watcher_count(uuid) to anon, authenticated;

create or replace function public.enforce_issue_comment_permissions()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if current_setting('role', true) is distinct from 'authenticated' then
    return new;
  end if;

  if tg_op = 'INSERT' then
    if new.author_github_login is not null
       or new.github_comment_id is not null
       or new.sync_state is distinct from 'local_only'
       or new.sync_error is not null
       or new.correlation_id is not null
       or new.is_deleted then
      raise exception 'Authenticated clients cannot set server-owned comment metadata' using errcode = '42501';
    end if;
    return new;
  end if;

  if new.issue_id is distinct from old.issue_id
     or new.author_user_id is distinct from old.author_user_id
     or new.author_github_login is distinct from old.author_github_login
     or new.github_comment_id is distinct from old.github_comment_id
     or new.sync_state is distinct from old.sync_state
     or new.sync_error is distinct from old.sync_error
     or new.correlation_id is distinct from old.correlation_id then
    raise exception 'Authenticated clients cannot modify server-owned comment metadata' using errcode = '42501';
  end if;

  return new;
end;
$$;

create trigger issue_comments_enforce_permissions
before insert or update on public.issue_comments
for each row execute function public.enforce_issue_comment_permissions();

create policy issue_comments_insert on public.issue_comments for insert to authenticated
with check (
  public.is_verified_active_user()
  and author_user_id = (select auth.uid())
  and public.can_view_issue(issue_comments.issue_id)
  and exists (
    select 1 from public.issues i
    where i.id = issue_comments.issue_id
      and not i.is_archived
      and public.can_view_project_repository(i.repository_id)
      and (not i.is_locked or public.is_project_maintainer(i.project_id))
      and (
        not issue_comments.is_internal
        or public.is_project_maintainer(i.project_id)
        or public.has_permission('issues.comment_internal')
      )
  )
);

create policy issue_comments_update on public.issue_comments for update to authenticated
using (
  public.is_verified_active_user()
  and (
    author_user_id = (select auth.uid())
    or exists (
      select 1 from public.issues i
      where i.id = issue_comments.issue_id and public.is_project_maintainer(i.project_id)
    )
    or public.has_permission('issues.moderate_comments')
  )
)
with check (
  public.is_verified_active_user()
  and (
    author_user_id = (select auth.uid())
    or exists (
      select 1 from public.issues i
      where i.id = issue_comments.issue_id and public.is_project_maintainer(i.project_id)
    )
    or public.has_permission('issues.moderate_comments')
  )
  and (
    not is_internal
    or exists (
      select 1 from public.issues i
      where i.id = issue_comments.issue_id and public.is_project_maintainer(i.project_id)
    )
    or public.has_permission('issues.comment_internal')
  )
);

-- Activity & status history
create policy issue_activity_read on public.issue_activity for select to anon, authenticated
using (exists (
  select 1 from public.issues i
  where i.id = issue_activity.issue_id
    and not i.is_archived
    and public.can_view_project_repository(i.repository_id)
    and (not i.is_confidential or public.is_project_maintainer(i.project_id) or (select auth.uid()) = i.reporter_user_id)
));

create policy issue_status_history_read on public.issue_status_history for select to anon, authenticated
using (exists (
  select 1 from public.issues i
  where i.id = issue_status_history.issue_id
    and not i.is_archived
    and public.can_view_project_repository(i.repository_id)
));

-- Relationships
create policy issue_relationships_read on public.issue_relationships for select to anon, authenticated
using (
  public.can_view_issue(issue_relationships.source_issue_id)
  and public.can_view_issue(issue_relationships.target_issue_id)
);

create policy issue_relationships_write on public.issue_relationships for all to authenticated
using (
  public.can_view_issue(issue_relationships.source_issue_id)
  and public.can_view_issue(issue_relationships.target_issue_id)
  and exists (
    select 1 from public.issues s
    where s.id = issue_relationships.source_issue_id
      and (public.is_project_maintainer(s.project_id) or public.is_project_contributor_or_above(s.project_id))
  )
)
with check (
  public.can_view_issue(issue_relationships.source_issue_id)
  and public.can_view_issue(issue_relationships.target_issue_id)
  and exists (
    select 1 from public.issues s
    where s.id = issue_relationships.source_issue_id
      and (public.is_project_maintainer(s.project_id) or public.is_project_contributor_or_above(s.project_id))
  )
);

-- Watchers & Reactions
create policy issue_watchers_owner on public.issue_watchers for all to authenticated
using (user_id = (select auth.uid()))
with check (
  user_id = (select auth.uid())
  and public.is_verified_active_user()
  and public.can_view_issue(issue_watchers.issue_id)
);

create policy issue_reactions_read on public.issue_reactions for select to anon, authenticated
using (
  public.can_view_issue(issue_id)
  and (
    comment_id is null
    or exists (
      select 1
      from public.issue_comments c
      join public.issues i on i.id = c.issue_id
      where c.id = issue_reactions.comment_id
        and c.issue_id = issue_reactions.issue_id
        and (not c.is_internal or public.is_project_maintainer(i.project_id))
    )
  )
);

create policy issue_reactions_owner on public.issue_reactions for all to authenticated
using (
  user_id = (select auth.uid())
  and public.can_view_issue(issue_id)
)
with check (
  user_id = (select auth.uid())
  and public.is_verified_active_user()
  and public.can_view_issue(issue_id)
  and (
    comment_id is null
    or exists (
      select 1
      from public.issue_comments c
      join public.issues i on i.id = c.issue_id
      where c.id = issue_reactions.comment_id
        and c.issue_id = issue_reactions.issue_id
        and (not c.is_internal or public.is_project_maintainer(i.project_id))
    )
  )
);

-- Attachments (access checked via signed URL API + maintainer/view permissions)
create policy issue_attachments_read on public.issue_attachments for select to anon, authenticated
using (
  scan_status = 'clean'
  and exists (
    select 1 from public.issues i
    where i.id = issue_attachments.issue_id
      and not i.is_archived
      and public.can_view_project_repository(i.repository_id)
      and (not i.is_confidential or public.is_project_maintainer(i.project_id) or (select auth.uid()) = i.reporter_user_id)
  )
);

create policy issue_attachments_insert on public.issue_attachments for insert to authenticated
with check (
  public.is_verified_active_user()
  and uploader_user_id = (select auth.uid())
);

-- Saved Filters, Custom Fields, Boards, Automations
create policy issue_saved_filters_read on public.issue_saved_filters for select to anon, authenticated
using (
  public.can_view_project_repository(repository_id)
  and (
    visibility = 'public'
    or owner_user_id = (select auth.uid())
    or (
      visibility = 'maintainer'
      and exists (
        select 1 from public.project_repositories pr
        where pr.id = issue_saved_filters.repository_id
          and public.is_project_maintainer(pr.project_id)
      )
    )
  )
);

create policy issue_saved_filters_write on public.issue_saved_filters for all to authenticated
using (owner_user_id = (select auth.uid()))
with check (
  owner_user_id = (select auth.uid())
  and public.is_verified_active_user()
  and public.can_view_project_repository(repository_id)
  and (
    visibility = 'private'
    or exists (
      select 1 from public.project_repositories pr
      where pr.id = issue_saved_filters.repository_id
        and public.is_project_maintainer(pr.project_id)
    )
  )
);

create policy issue_custom_field_definitions_read on public.issue_custom_field_definitions for select to anon, authenticated
using (public.can_view_project_repository(repository_id));

create policy issue_custom_field_definitions_manage on public.issue_custom_field_definitions for all to authenticated
using (exists (
  select 1 from public.project_repositories pr
  where pr.id = issue_custom_field_definitions.repository_id and public.is_project_maintainer(pr.project_id)
))
with check (exists (
  select 1 from public.project_repositories pr
  where pr.id = issue_custom_field_definitions.repository_id and public.is_project_maintainer(pr.project_id)
));

create policy issue_custom_field_values_read on public.issue_custom_field_values for select to anon, authenticated
using (exists (
  select 1 from public.issues i
  where i.id = issue_custom_field_values.issue_id and public.can_view_project_repository(i.repository_id)
));

create policy issue_custom_field_values_write on public.issue_custom_field_values for all to authenticated
using (exists (
  select 1 from public.issues i
  where i.id = issue_custom_field_values.issue_id
    and (public.is_project_maintainer(i.project_id) or i.reporter_user_id = (select auth.uid()))
))
with check (exists (
  select 1 from public.issues i
  where i.id = issue_custom_field_values.issue_id
    and (public.is_project_maintainer(i.project_id) or i.reporter_user_id = (select auth.uid()))
));

create policy issue_boards_read on public.issue_boards for select to anon, authenticated
using (public.can_view_project_repository(repository_id));

create policy issue_boards_manage on public.issue_boards for all to authenticated
using (exists (
  select 1 from public.project_repositories pr
  where pr.id = issue_boards.repository_id and public.is_project_maintainer(pr.project_id)
))
with check (exists (
  select 1 from public.project_repositories pr
  where pr.id = issue_boards.repository_id and public.is_project_maintainer(pr.project_id)
));

create policy issue_board_columns_read on public.issue_board_columns for select to anon, authenticated
using (exists (
  select 1 from public.issue_boards ib
  where ib.id = issue_board_columns.board_id and public.can_view_project_repository(ib.repository_id)
));

create policy issue_board_columns_manage on public.issue_board_columns for all to authenticated
using (exists (
  select 1 from public.issue_boards ib
  join public.project_repositories pr on pr.id = ib.repository_id
  where ib.id = issue_board_columns.board_id and public.is_project_maintainer(pr.project_id)
))
with check (exists (
  select 1 from public.issue_boards ib
  join public.project_repositories pr on pr.id = ib.repository_id
  where ib.id = issue_board_columns.board_id and public.is_project_maintainer(pr.project_id)
));

create policy issue_board_settings_read on public.issue_board_settings for select to anon, authenticated
using (exists (
  select 1 from public.issue_boards ib
  where ib.id = issue_board_settings.board_id and public.can_view_project_repository(ib.repository_id)
));

create policy issue_board_settings_manage on public.issue_board_settings for all to authenticated
using (exists (
  select 1 from public.issue_boards ib
  join public.project_repositories pr on pr.id = ib.repository_id
  where ib.id = issue_board_settings.board_id and public.is_project_maintainer(pr.project_id)
))
with check (exists (
  select 1 from public.issue_boards ib
  join public.project_repositories pr on pr.id = ib.repository_id
  where ib.id = issue_board_settings.board_id and public.is_project_maintainer(pr.project_id)
));

create policy issue_automation_rules_manage on public.issue_automation_rules for all to authenticated
using (exists (
  select 1 from public.project_repositories pr
  where pr.id = issue_automation_rules.repository_id and public.is_project_maintainer(pr.project_id)
))
with check (exists (
  select 1 from public.project_repositories pr
  where pr.id = issue_automation_rules.repository_id and public.is_project_maintainer(pr.project_id)
));

create policy issue_automation_executions_read on public.issue_automation_executions for select to authenticated
using (exists (
  select 1 from public.issue_automation_rules ar
  join public.project_repositories pr on pr.id = ar.repository_id
  where ar.id = issue_automation_executions.rule_id and public.is_project_maintainer(pr.project_id)
));

-- Explicit table privileges aligned with RLS policies
grant select on
  public.project_repositories,
  public.issue_workflows,
  public.issue_workflow_statuses,
  public.issue_workflow_transitions,
  public.issue_labels,
  public.issue_components,
  public.issue_versions,
  public.repository_milestones,
  public.issues,
  public.issue_label_links,
  public.issue_comments,
  public.issue_activity,
  public.issue_status_history,
  public.issue_relationships,
  public.issue_watchers,
  public.issue_reactions,
  public.issue_attachments,
  public.issue_saved_filters,
  public.issue_custom_field_definitions,
  public.issue_custom_field_values,
  public.issue_boards,
  public.issue_board_columns,
  public.issue_board_settings
to anon, authenticated;

grant select on
  public.issue_automation_rules,
  public.issue_automation_executions
to authenticated;

grant insert, update, delete on
  public.project_repositories,
  public.issue_workflows,
  public.issue_workflow_statuses,
  public.issue_workflow_transitions,
  public.issue_labels,
  public.issue_components,
  public.issue_versions,
  public.repository_milestones,
  public.issues,
  public.issue_label_links,
  public.issue_comments,
  public.issue_activity,
  public.issue_status_history,
  public.issue_relationships,
  public.issue_watchers,
  public.issue_reactions,
  public.issue_attachments,
  public.issue_saved_filters,
  public.issue_custom_field_definitions,
  public.issue_custom_field_values,
  public.issue_boards,
  public.issue_board_columns,
  public.issue_board_settings,
  public.issue_automation_rules
to authenticated;

grant all on
  public.project_repositories,
  public.issue_workflows,
  public.issue_workflow_statuses,
  public.issue_workflow_transitions,
  public.issue_labels,
  public.issue_components,
  public.issue_versions,
  public.repository_milestones,
  public.issues,
  public.issue_label_links,
  public.issue_comments,
  public.issue_activity,
  public.issue_status_history,
  public.issue_relationships,
  public.issue_watchers,
  public.issue_reactions,
  public.issue_attachments,
  public.issue_saved_filters,
  public.issue_custom_field_definitions,
  public.issue_custom_field_values,
  public.issue_boards,
  public.issue_board_columns,
  public.issue_board_settings,
  public.issue_automation_rules,
  public.issue_automation_executions
to service_role;

-- Sync tables locked down to maintainers + service role
revoke all on public.github_webhook_deliveries, public.github_sync_jobs, public.github_sync_operations from public, anon, authenticated;
grant select on public.github_sync_jobs, public.github_sync_operations to authenticated;
grant all on public.github_webhook_deliveries, public.github_sync_jobs, public.github_sync_operations to service_role;

create policy github_sync_jobs_maintainer_read on public.github_sync_jobs for select to authenticated
using (
  public.has_permission('issues.view_sync_logs')
  or exists (
    select 1 from public.project_repositories pr
    where pr.id = github_sync_jobs.repository_id and public.is_project_maintainer(pr.project_id)
  )
);

create policy github_sync_operations_maintainer_read on public.github_sync_operations for select to authenticated
using (
  public.has_permission('issues.view_sync_logs')
  or exists (
    select 1 from public.project_repositories pr
    where pr.id = github_sync_operations.repository_id and public.is_project_maintainer(pr.project_id)
  )
);

-- Aggregate comment counts per issue under caller's RLS (avoids PostgREST 1,000-row cap)
create or replace function public.get_issue_comment_counts(target_issue_ids uuid[])
returns table (issue_id uuid, comment_count integer)
language sql
stable
security invoker
set search_path = public
as $$
  select c.issue_id, count(*)::integer as comment_count
  from public.issue_comments c
  where c.issue_id = any(target_issue_ids)
    and not c.is_deleted
    and not c.is_internal
  group by c.issue_id;
$$;

grant execute on function public.get_issue_comment_counts(uuid[]) to anon, authenticated, service_role;

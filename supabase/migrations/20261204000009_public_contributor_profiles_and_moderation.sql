-- Public contributor profiles (shared allowlist, handle + UUID resolution, verified GitHub,
-- projects, club designations, achievements & issued certificates) and restricted profile
-- reporting, moderation actions, temporary visibility limits, appeals, and audit logs (Issue #19).

-- 1. Seed profile moderation permission and grant to core leadership roles
insert into public.permissions (key, description) values
  ('profiles.moderate', 'Moderate contributor profiles, reports, visibility limits, and appeals')
on conflict (key) do nothing;

insert into public.role_permissions (role_id, permission_id)
select r.id, p.id
from public.roles r
join public.permissions p on p.key = 'profiles.moderate'
where r.key in ('president', 'vice_president', 'secretary')
on conflict do nothing;

-- 2. Helper: active confirmed MFA moderator check for profile moderation
create or replace function public.can_moderate_profiles_mfa()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select
    auth.role() = 'authenticated'
    and (select auth.uid()) is not null
    and coalesce((select auth.jwt())->>'aal', '') = 'aal2'
    and exists (
      select 1
      from auth.users u
      join public.profiles pr on pr.id = u.id
      where u.id = (select auth.uid())
        and u.email_confirmed_at is not null
        and pr.account_status = 'active'
    )
    and (
      public.has_permission('profiles.moderate')
      or public.has_permission('community.moderate')
    );
$$;

revoke all on function public.can_moderate_profiles_mfa() from public;
grant execute on function public.can_moderate_profiles_mfa() to authenticated;

-- 3. Profile reporting & moderation tables
create table public.profile_reports (
  id uuid primary key default gen_random_uuid(),
  reporter_id uuid references auth.users(id) on delete set null,
  target_user_id uuid not null references auth.users(id) on delete cascade,
  category text not null check (
    category in (
      'impersonation',
      'misleading_information',
      'inappropriate_content',
      'harassment',
      'spam',
      'other'
    )
  ),
  details text not null check (char_length(btrim(details)) between 10 and 2000),
  evidence_urls text[] not null default '{}'::text[]
    check (cardinality(evidence_urls) <= 5),
  evidence_snapshot jsonb not null default '{}'::jsonb
    check (jsonb_typeof(evidence_snapshot) = 'object'),
  status text not null default 'open'
    check (status in ('open', 'investigating', 'resolved_action_taken', 'dismissed')),
  assigned_moderator_id uuid references auth.users(id) on delete set null,
  investigation_notes text not null default ''
    check (char_length(investigation_notes) <= 4000),
  resolution_summary text
    check (resolution_summary is null or char_length(btrim(resolution_summary)) <= 1000),
  resolved_by uuid references auth.users(id) on delete set null,
  resolved_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (reporter_id is null or reporter_id <> target_user_id)
);

create index profile_reports_status_created_idx
  on public.profile_reports (status, created_at asc);
create index profile_reports_target_idx
  on public.profile_reports (target_user_id, created_at desc);
create index profile_reports_reporter_idx
  on public.profile_reports (reporter_id, created_at desc);

create trigger profile_reports_set_updated_at
before update on public.profile_reports
for each row execute function public.set_updated_at();

create table public.profile_moderation_actions (
  id uuid primary key default gen_random_uuid(),
  report_id uuid references public.profile_reports(id) on delete set null,
  target_user_id uuid not null references auth.users(id) on delete cascade,
  action_type text not null check (
    action_type in (
      'warning',
      'redact_fields',
      'limit_to_members',
      'hide_profile',
      'lift_restriction'
    )
  ),
  redacted_fields text[] not null default '{}'::text[]
    check (redacted_fields <@ array['bio', 'links', 'skills', 'avatar']::text[]),
  reason text not null check (char_length(btrim(reason)) between 5 and 2000),
  user_notice text not null check (char_length(btrim(user_notice)) between 5 and 2000),
  expires_at timestamptz,
  moderator_id uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  check (
    (action_type = 'redact_fields' and cardinality(redacted_fields) between 1 and 4)
    or (action_type <> 'redact_fields' and cardinality(redacted_fields) = 0)
  )
);

create index profile_moderation_actions_target_created_idx
  on public.profile_moderation_actions (target_user_id, created_at desc);
create index profile_moderation_actions_report_idx
  on public.profile_moderation_actions (report_id)
  where report_id is not null;

create table public.profile_visibility_restrictions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  moderation_action_id uuid not null unique references public.profile_moderation_actions(id) on delete cascade,
  restriction_type text not null check (
    restriction_type in ('redact_fields', 'limit_to_members', 'hide_profile')
  ),
  redacted_fields text[] not null default '{}'::text[]
    check (redacted_fields <@ array['bio', 'links', 'skills', 'avatar']::text[]),
  previous_field_values jsonb not null default '{}'::jsonb
    check (jsonb_typeof(previous_field_values) = 'object'),
  status text not null default 'active' check (status in ('active', 'lifted')),
  expires_at timestamptz,
  lifted_by uuid references auth.users(id) on delete set null,
  lifted_at timestamptz,
  created_at timestamptz not null default now(),
  check (
    (restriction_type = 'redact_fields' and cardinality(redacted_fields) between 1 and 4)
    or (restriction_type <> 'redact_fields' and cardinality(redacted_fields) = 0)
  )
);

create index profile_visibility_restrictions_user_active_idx
  on public.profile_visibility_restrictions (user_id, status, expires_at);

create table public.profile_moderation_appeals (
  id uuid primary key default gen_random_uuid(),
  moderation_action_id uuid not null unique references public.profile_moderation_actions(id) on delete cascade,
  appellant_id uuid not null references auth.users(id) on delete cascade,
  original_moderator_id uuid references auth.users(id) on delete set null,
  appeal_statement text not null check (char_length(btrim(appeal_statement)) between 10 and 3000),
  status text not null default 'pending' check (status in ('pending', 'upheld', 'overturned')),
  reviewer_id uuid references auth.users(id) on delete set null,
  review_decision_notes text
    check (review_decision_notes is null or char_length(btrim(review_decision_notes)) <= 2000),
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- Separation of duties enforced at schema level: reviewer must be neither appellant nor original moderator
  check (
    reviewer_id is null
    or (
      reviewer_id <> appellant_id
      and (original_moderator_id is null or reviewer_id <> original_moderator_id)
    )
  )
);

create index profile_moderation_appeals_status_created_idx
  on public.profile_moderation_appeals (status, created_at asc);
create index profile_moderation_appeals_appellant_idx
  on public.profile_moderation_appeals (appellant_id, created_at desc);

create trigger profile_moderation_appeals_set_updated_at
before update on public.profile_moderation_appeals
for each row execute function public.set_updated_at();

-- Scrub backed-up redacted PII and close restrictions if an account is deleted
create or replace function public.scrub_profile_moderation_backups_on_deletion()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.account_status = 'deleted' and old.account_status is distinct from 'deleted' then
    update public.profile_visibility_restrictions
    set previous_field_values = '{}'::jsonb,
        status = 'lifted',
        lifted_at = coalesce(lifted_at, now())
    where user_id = new.id
      and (previous_field_values <> '{}'::jsonb or status = 'active');
  end if;
  return new;
end;
$$;

drop trigger if exists profiles_scrub_moderation_backups_on_deletion on public.profiles;
create trigger profiles_scrub_moderation_backups_on_deletion
after update of account_status on public.profiles
for each row execute function public.scrub_profile_moderation_backups_on_deletion();

-- 4. RLS & column-level privacy grants on profile moderation tables
alter table public.profile_reports enable row level security;
alter table public.profile_moderation_actions enable row level security;
alter table public.profile_visibility_restrictions enable row level security;
alter table public.profile_moderation_appeals enable row level security;

revoke all on
  public.profile_reports,
  public.profile_moderation_actions,
  public.profile_visibility_restrictions,
  public.profile_moderation_appeals
from public, anon, authenticated;

-- Reporters can read only their own report status/summary (no snapshot, no internal notes, no moderator IDs)
grant select (
  id, reporter_id, target_user_id, category, details, evidence_urls,
  status, resolution_summary, resolved_at, created_at, updated_at
) on public.profile_reports to authenticated;

create policy profile_reports_reporter_read
on public.profile_reports for select to authenticated
using (reporter_id = (select auth.uid()));

-- Subject users can read only their own notices (no internal reason, report_id, or moderator_id)
grant select (
  id, target_user_id, action_type, redacted_fields, user_notice, expires_at, created_at
) on public.profile_moderation_actions to authenticated;

create policy profile_moderation_actions_subject_read
on public.profile_moderation_actions for select to authenticated
using (target_user_id = (select auth.uid()));

-- Subject users can read their own visibility/redaction restrictions (no backed-up previous_field_values or lifted_by)
grant select (
  id, user_id, moderation_action_id, restriction_type, redacted_fields, status,
  expires_at, lifted_at, created_at
) on public.profile_visibility_restrictions to authenticated;

create policy profile_visibility_restrictions_owner_read
on public.profile_visibility_restrictions for select to authenticated
using (user_id = (select auth.uid()) or public.can_moderate_profiles_mfa());

-- Appellants can read their own appeals (no original_moderator_id or reviewer_id)
grant select (
  id, moderation_action_id, appellant_id, appeal_statement, status,
  review_decision_notes, reviewed_at, created_at, updated_at
) on public.profile_moderation_appeals to authenticated;

create policy profile_moderation_appeals_appellant_read
on public.profile_moderation_appeals for select to authenticated
using (appellant_id = (select auth.uid()));

-- 5. Private internal visibility & field-redaction helpers (NOT directly callable by anon/authenticated)
create or replace function public.has_active_profile_visibility_limit(
  p_user_id uuid,
  p_types text[]
)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.profile_visibility_restrictions r
    where r.user_id = p_user_id
      and r.status = 'active'
      and r.restriction_type = any(p_types)
      and (r.expires_at is null or r.expires_at > now())
  );
$$;

revoke all on function public.has_active_profile_visibility_limit(uuid, text[]) from public, anon, authenticated;

create or replace function public.internal_is_profile_field_redacted(
  p_user_id uuid,
  p_field text
)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.profile_visibility_restrictions r
    where r.user_id = p_user_id
      and r.status = 'active'
      and r.restriction_type = 'redact_fields'
      and p_field = any(r.redacted_fields)
      and (r.expires_at is null or r.expires_at > now())
  );
$$;

revoke all on function public.internal_is_profile_field_redacted(uuid, text) from public, anon, authenticated;

-- Owner/moderator-scoped field redaction check (used by owner UPDATE trigger; blocks probing other users)
create or replace function public.is_profile_field_redacted(
  p_user_id uuid,
  p_field text
)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if auth.role() <> 'authenticated' or (select auth.uid()) is null then
    raise exception 'Authentication is required' using errcode = '42501';
  end if;

  if p_user_id <> (select auth.uid()) and not public.can_moderate_profiles_mfa() then
    raise exception 'Insufficient permissions to inspect profile restrictions' using errcode = '42501';
  end if;

  return public.internal_is_profile_field_redacted(p_user_id, p_field);
end;
$$;

revoke all on function public.is_profile_field_redacted(uuid, text) from public, anon;
grant execute on function public.is_profile_field_redacted(uuid, text) to authenticated;

-- Opaque visibility predicates for public.profiles RLS (reveal no moderation details beyond row visibility)
create or replace function public.can_view_contributor_profile_as_anon(
  p_user_id uuid
)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.profiles p
    where p.id = p_user_id
      and p.profile_visibility = 'public'
      and p.account_status = 'active'
      and not public.has_active_profile_visibility_limit(
        p.id,
        array['hide_profile', 'limit_to_members']::text[]
      )
  );
$$;

revoke all on function public.can_view_contributor_profile_as_anon(uuid) from public;
grant execute on function public.can_view_contributor_profile_as_anon(uuid) to anon, authenticated;

create or replace function public.can_view_contributor_profile_as_authenticated(
  p_user_id uuid
)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select
    p_user_id = (select auth.uid())
    or public.can_moderate_profiles_mfa()
    or exists (
      select 1
      from public.profiles p
      where p.id = p_user_id
        and p.account_status = 'active'
        and not public.has_active_profile_visibility_limit(p.id, array['hide_profile']::text[])
        and (
          (
            p.profile_visibility = 'public'
            and not public.has_active_profile_visibility_limit(p.id, array['limit_to_members']::text[])
          )
          or (
            p.profile_visibility in ('public', 'members')
            and public.is_active_member((select auth.uid()))
          )
        )
    );
$$;

revoke all on function public.can_view_contributor_profile_as_authenticated(uuid) from public, anon;
grant execute on function public.can_view_contributor_profile_as_authenticated(uuid) to authenticated;

-- 6. Harden public.profiles RLS (split anon & authenticated; enforce account_status + visibility limits)
drop policy if exists profiles_visibility_read on public.profiles;
drop policy if exists profiles_anon_public_read on public.profiles;
drop policy if exists profiles_authenticated_read on public.profiles;

create policy profiles_anon_public_read
on public.profiles for select to anon
using (public.can_view_contributor_profile_as_anon(id));

create policy profiles_authenticated_read
on public.profiles for select to authenticated
using (public.can_view_contributor_profile_as_authenticated(id));

-- Prevent profile owners from bypassing active moderator field redactions
create or replace function public.guard_profile_privileged_columns()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if current_user in ('authenticated', 'anon') then
    if new.account_status is distinct from old.account_status
      or new.student_verified is distinct from old.student_verified
      or new.student_verified_at is distinct from old.student_verified_at
      or new.github_verified_at is distinct from old.github_verified_at then
      raise exception 'Protected profile attributes can only be updated by backend workflows'
        using errcode = '42501';
    end if;

    if (
        coalesce(nullif(btrim(new.bio), ''), '') is distinct from coalesce(nullif(btrim(old.bio), ''), '')
        and public.is_profile_field_redacted(old.id, 'bio')
      )
      or (
        (
          coalesce(nullif(btrim(new.linkedin_url), ''), '') is distinct from coalesce(nullif(btrim(old.linkedin_url), ''), '')
          or coalesce(nullif(btrim(new.portfolio_url), ''), '') is distinct from coalesce(nullif(btrim(old.portfolio_url), ''), '')
        )
        and public.is_profile_field_redacted(old.id, 'links')
      )
      or (
        coalesce(new.skills, '{}'::text[]) is distinct from coalesce(old.skills, '{}'::text[])
        and public.is_profile_field_redacted(old.id, 'skills')
      )
      or (
        coalesce(nullif(btrim(new.avatar_url), ''), '') is distinct from coalesce(nullif(btrim(old.avatar_url), ''), '')
        and public.is_profile_field_redacted(old.id, 'avatar')
      ) then
      raise exception 'One or more profile fields are temporarily locked by a moderation restriction'
        using errcode = '42501';
    end if;
  end if;
  return new;
end;
$$;

-- 7. Sync public team directory, public project maintainers, and global search with active visibility limits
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
    and profile.account_status = 'active'
    and profile.profile_visibility = 'public'
    and not public.has_active_profile_visibility_limit(
      profile.id,
      array['hide_profile', 'limit_to_members']::text[]
    )
    and nullif(btrim(profile.display_name), '') is not null
  order by role.id, lower(profile.display_name), assignment.assigned_at;
$$;

revoke all on function public.list_public_team_members() from public, anon, authenticated;
grant execute on function public.list_public_team_members() to anon, authenticated;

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
    and profile.account_status = 'active'
    and profile.profile_visibility = 'public'
    and not public.has_active_profile_visibility_limit(
      profile.id,
      array['hide_profile', 'limit_to_members']::text[]
    )
    and nullif(btrim(profile.display_name), '') is not null
  order by
    case project_member.role when 'lead' then 0 else 1 end,
    lower(profile.display_name),
    project_member.joined_at,
    project_member.user_id;
$$;

revoke all on function public.list_public_project_maintainers(uuid) from public, anon, authenticated;
grant execute on function public.list_public_project_maintainers(uuid) to anon, authenticated;

create or replace function public.search_platform(
  search_query text,
  entity_types text[] default null,
  page_limit integer default 20,
  page_offset integer default 0
)
returns table (
  entity_type text,
  entity_id text,
  title text,
  summary text,
  href text,
  rank real,
  updated_at timestamptz,
  metadata jsonb,
  total_count bigint
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  cleaned_query text := left(btrim(coalesce(search_query, '')), 100);
  ts_query tsquery;
  resolved_limit integer := least(greatest(coalesce(page_limit, 20), 1), 50);
  resolved_offset integer := least(greatest(coalesce(page_offset, 0), 0), 5000);
  allowed_types text[] := array['project', 'repository', 'issue', 'event', 'discussion', 'contributor'];
  selected_types text[];
  caller_uid uuid := (select auth.uid());
  caller_is_authenticated boolean := (auth.role() = 'authenticated' and caller_uid is not null);
  caller_is_active_member boolean := (caller_is_authenticated and public.is_active_member(caller_uid));
  caller_can_manage_projects boolean := (caller_is_authenticated and public.has_permission('projects.manage'));
  include_projects boolean;
  include_repositories boolean;
  include_issues boolean;
  include_events boolean;
  include_discussions boolean;
  include_contributors boolean;
begin
  if cleaned_query = '' then
    return;
  end if;

  ts_query := websearch_to_tsquery('simple'::regconfig, cleaned_query);
  if ts_query is null or ts_query = ''::tsquery then
    return;
  end if;

  if entity_types is null or coalesce(array_length(entity_types, 1), 0) = 0 then
    selected_types := allowed_types;
  else
    select coalesce(array_agg(distinct normalized_type), '{}'::text[])
    into selected_types
    from (
      select lower(btrim(t)) as normalized_type
      from unnest(entity_types) as t
    ) normalized
    where normalized_type = any(allowed_types);
  end if;

  if coalesce(array_length(selected_types, 1), 0) = 0 then
    return;
  end if;

  include_projects := 'project' = any(selected_types);
  include_repositories := 'repository' = any(selected_types);
  include_issues := 'issue' = any(selected_types);
  include_events := 'event' = any(selected_types);
  include_discussions := 'discussion' = any(selected_types) and caller_is_authenticated;
  include_contributors := 'contributor' = any(selected_types);

  return query
  with combined as (
    select
      'project'::text as entity_type,
      p.id::text as entity_id,
      p.title as title,
      left(regexp_replace(btrim(p.summary), E'\\s+', ' ', 'g'), 220) as summary,
      '/projects/' || p.slug as href,
      ts_rank_cd(p.search_document, ts_query, 32)::real as rank,
      coalesce(p.last_activity_at, p.updated_at) as updated_at,
      jsonb_build_object(
        'category', p.category,
        'status', p.status,
        'visibility', p.visibility,
        'technologies', to_jsonb(p.technologies)
      ) as metadata
    from public.projects p
    where include_projects
      and p.search_document @@ ts_query
      and p.category not in ('learning_resources', 'learning-resources')
      and (
        p.visibility = 'public'
        or (p.visibility = 'registered' and caller_is_authenticated)
        or (p.visibility = 'members' and caller_is_authenticated and public.is_project_member(p.id))
        or caller_can_manage_projects
      )

    union all

    select
      'repository'::text as entity_type,
      r.github_repository_id::text as entity_id,
      r.full_name as title,
      left(regexp_replace(btrim(coalesce(nullif(r.description, ''), p.summary)), E'\\s+', ' ', 'g'), 220) as summary,
      '/projects/' || p.slug as href,
      ts_rank_cd(r.search_document, ts_query, 32)::real as rank,
      coalesce(r.pushed_at, r.github_updated_at) as updated_at,
      jsonb_build_object(
        'language', r.language,
        'repository_url', r.repository_url,
        'project_slug', p.slug,
        'project_title', p.title,
        'stargazers_count', r.stargazers_count,
        'is_archived', r.is_archived
      ) as metadata
    from public.github_repositories r
    join public.projects p on p.github_repository_id = r.github_repository_id
    where include_repositories
      and r.search_document @@ ts_query
      and not r.is_private
      and r.removed_at is null
      and p.category not in ('learning_resources', 'learning-resources')
      and (
        p.visibility = 'public'
        or (p.visibility = 'registered' and caller_is_authenticated)
        or (p.visibility = 'members' and caller_is_authenticated and public.is_project_member(p.id))
        or caller_can_manage_projects
      )

    union all

    select
      'issue'::text as entity_type,
      i.github_item_id::text as entity_id,
      i.title as title,
      left(
        r.full_name || ' #' || i.item_number::text
        || case
          when coalesce(array_length(i.labels, 1), 0) > 0
            then ' · ' || array_to_string(i.labels, ', ')
          else ''
        end,
        220
      ) as summary,
      i.html_url as href,
      ts_rank_cd(i.search_document, ts_query, 32)::real as rank,
      i.updated_at as updated_at,
      jsonb_build_object(
        'item_number', i.item_number,
        'state', i.state,
        'labels', to_jsonb(i.labels),
        'repository_name', r.full_name,
        'project_slug', p.slug,
        'project_title', p.title
      ) as metadata
    from public.github_work_items i
    join public.github_repositories r on r.github_repository_id = i.github_repository_id
    join public.projects p on p.github_repository_id = r.github_repository_id
    where include_issues
      and i.search_document @@ ts_query
      and i.item_type = 'issue'
      and not i.is_deleted
      and not r.is_private
      and r.removed_at is null
      and p.category not in ('learning_resources', 'learning-resources')
      and (
        p.visibility = 'public'
        or (p.visibility = 'registered' and caller_is_authenticated)
        or (p.visibility = 'members' and caller_is_authenticated and public.is_project_member(p.id))
        or caller_can_manage_projects
      )

    union all

    select
      'event'::text as entity_type,
      e.id::text as entity_id,
      e.title as title,
      left(regexp_replace(btrim(e.summary), E'\\s+', ' ', 'g'), 220) as summary,
      '/events/' || e.slug as href,
      ts_rank_cd(e.search_document, ts_query, 32)::real as rank,
      e.starts_at as updated_at,
      jsonb_build_object(
        'starts_at', e.starts_at,
        'ends_at', e.ends_at,
        'location', e.location,
        'format', e.format,
        'eligibility', e.eligibility
      ) as metadata
    from public.events e
    where include_events
      and e.search_document @@ ts_query
      and e.status = 'published'

    union all

    select
      'discussion'::text as entity_type,
      'channel:' || c.id::text as entity_id,
      c.title || ' · ' || p.title as title,
      left(regexp_replace(btrim(coalesce(nullif(c.description, ''), 'Project discussion channel')), E'\\s+', ' ', 'g'), 220) as summary,
      '/dashboard/projects/' || p.id::text || '/discussions/' || c.slug as href,
      ts_rank_cd(c.search_document, ts_query, 32)::real as rank,
      c.created_at as updated_at,
      jsonb_build_object(
        'kind', 'channel',
        'channel_slug', c.slug,
        'project_slug', p.slug,
        'project_title', p.title
      ) as metadata
    from public.project_discussion_channels c
    join public.projects p on p.id = c.project_id
    where include_discussions
      and c.search_document @@ ts_query
      and p.category not in ('learning_resources', 'learning-resources')
      and public.can_access_project_tasks(p.id)

    union all

    select
      'discussion'::text as entity_type,
      'post:' || post.id::text as entity_id,
      c.title || ' · ' || p.title as title,
      left(regexp_replace(btrim(post.body_markdown), E'\\s+', ' ', 'g'), 220) as summary,
      '/dashboard/projects/' || p.id::text || '/discussions/' || c.slug || '?post=' || post.id::text || '#post-' || post.id::text as href,
      ts_rank_cd(post.search_document, ts_query, 32)::real as rank,
      post.updated_at as updated_at,
      jsonb_build_object(
        'kind', 'post',
        'channel_slug', c.slug,
        'project_slug', p.slug,
        'project_title', p.title
      ) as metadata
    from public.project_discussion_posts post
    join public.project_discussion_channels c on c.id = post.channel_id
    join public.projects p on p.id = c.project_id
    where include_discussions
      and post.search_document @@ ts_query
      and p.category not in ('learning_resources', 'learning-resources')
      and public.can_access_project_tasks(p.id)

    union all

    select
      'contributor'::text as entity_type,
      pr.id::text as entity_id,
      coalesce(nullif(btrim(pr.display_name), ''), nullif(btrim(pr.username), ''), 'Contributor') as title,
      left(regexp_replace(btrim(coalesce(nullif(pr.bio, ''), 'Community contributor profile')), E'\\s+', ' ', 'g'), 220) as summary,
      '/contributors/' || pr.id::text as href,
      ts_rank_cd(pr.search_document, ts_query, 32)::real as rank,
      pr.updated_at as updated_at,
      jsonb_build_object(
        'username', pr.username,
        'visibility',
          case
            when pr.profile_visibility = 'public'
              and public.has_active_profile_visibility_limit(pr.id, array['limit_to_members']::text[])
            then 'members'
            else pr.profile_visibility
          end
      ) as metadata
    from public.profiles pr
    where include_contributors
      and pr.search_document @@ ts_query
      and pr.account_status = 'active'
      and not public.has_active_profile_visibility_limit(pr.id, array['hide_profile']::text[])
      and (
        (
          pr.profile_visibility = 'public'
          and not public.has_active_profile_visibility_limit(pr.id, array['limit_to_members']::text[])
        )
        or (
          pr.profile_visibility in ('public', 'members')
          and caller_is_active_member
        )
      )
  )
  select
    combined.entity_type,
    combined.entity_id,
    combined.title,
    combined.summary,
    combined.href,
    combined.rank,
    combined.updated_at,
    combined.metadata,
    count(*) over () as total_count
  from combined
  order by
    combined.rank desc,
    combined.updated_at desc nulls last,
    combined.entity_type asc,
    combined.entity_id asc
  limit resolved_limit
  offset resolved_offset;
end;
$$;

create or replace function public.search_platform_facets(
  search_query text
)
returns table (
  entity_type text,
  match_count bigint
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  cleaned_query text := left(btrim(coalesce(search_query, '')), 100);
  ts_query tsquery;
  caller_uid uuid := (select auth.uid());
  caller_is_authenticated boolean := (auth.role() = 'authenticated' and caller_uid is not null);
  caller_is_active_member boolean := (caller_is_authenticated and public.is_active_member(caller_uid));
  caller_can_manage_projects boolean := (caller_is_authenticated and public.has_permission('projects.manage'));
  discussion_channel_count bigint := 0;
  discussion_post_count bigint := 0;
begin
  if cleaned_query = '' then
    return;
  end if;

  ts_query := websearch_to_tsquery('simple'::regconfig, cleaned_query);
  if ts_query is null or ts_query = ''::tsquery then
    return;
  end if;

  if caller_is_authenticated then
    select count(*)
    into discussion_channel_count
    from public.project_discussion_channels c
    join public.projects p on p.id = c.project_id
    where c.search_document @@ ts_query
      and p.category not in ('learning_resources', 'learning-resources')
      and public.can_access_project_tasks(p.id);

    select count(*)
    into discussion_post_count
    from public.project_discussion_posts post
    join public.project_discussion_channels c on c.id = post.channel_id
    join public.projects p on p.id = c.project_id
    where post.search_document @@ ts_query
      and p.category not in ('learning_resources', 'learning-resources')
      and public.can_access_project_tasks(p.id);
  end if;

  return query
  select 'project'::text, count(*)::bigint
  from public.projects p
  where p.search_document @@ ts_query
    and p.category not in ('learning_resources', 'learning-resources')
    and (
      p.visibility = 'public'
      or (p.visibility = 'registered' and caller_is_authenticated)
      or (p.visibility = 'members' and caller_is_authenticated and public.is_project_member(p.id))
      or caller_can_manage_projects
    )

  union all

  select 'repository'::text, count(*)::bigint
  from public.github_repositories r
  join public.projects p on p.github_repository_id = r.github_repository_id
  where r.search_document @@ ts_query
    and not r.is_private
    and r.removed_at is null
    and p.category not in ('learning_resources', 'learning-resources')
    and (
      p.visibility = 'public'
      or (p.visibility = 'registered' and caller_is_authenticated)
      or (p.visibility = 'members' and caller_is_authenticated and public.is_project_member(p.id))
      or caller_can_manage_projects
    )

  union all

  select 'issue'::text, count(*)::bigint
  from public.github_work_items i
  join public.github_repositories r on r.github_repository_id = i.github_repository_id
  join public.projects p on p.github_repository_id = r.github_repository_id
  where i.search_document @@ ts_query
    and i.item_type = 'issue'
    and not i.is_deleted
    and not r.is_private
    and r.removed_at is null
    and p.category not in ('learning_resources', 'learning-resources')
    and (
      p.visibility = 'public'
      or (p.visibility = 'registered' and caller_is_authenticated)
      or (p.visibility = 'members' and caller_is_authenticated and public.is_project_member(p.id))
      or caller_can_manage_projects
    )

  union all

  select 'event'::text, count(*)::bigint
  from public.events e
  where e.search_document @@ ts_query
    and e.status = 'published'

  union all

  select 'discussion'::text, (discussion_channel_count + discussion_post_count)::bigint

  union all

  select 'contributor'::text, count(*)::bigint
  from public.profiles pr
  where pr.search_document @@ ts_query
    and pr.account_status = 'active'
    and not public.has_active_profile_visibility_limit(pr.id, array['hide_profile']::text[])
    and (
      (
        pr.profile_visibility = 'public'
        and not public.has_active_profile_visibility_limit(pr.id, array['limit_to_members']::text[])
      )
      or (
        pr.profile_visibility in ('public', 'members')
        and caller_is_active_member
      )
    );
end;
$$;

revoke all on function public.search_platform(text, text[], integer, integer) from public;
grant execute on function public.search_platform(text, text[], integer, integer) to anon, authenticated;

revoke all on function public.search_platform_facets(text) from public;
grant execute on function public.search_platform_facets(text) to anon, authenticated;

-- 8. Shared Public Contributor Profile Allowlist RPC (supports both @handle and UUID)
-- Never exposes email, phone, attendance, registration data, student ID, or internal moderation records.
create or replace function public.get_contributor_public_profile(
  p_identifier text
)
returns table (
  id uuid,
  display_name text,
  username text,
  avatar_url text,
  bio text,
  linkedin_url text,
  portfolio_url text,
  skills text[],
  profile_visibility text,
  created_at timestamptz,
  github_username text,
  github_profile_url text,
  github_verified_at timestamptz,
  is_active_club_member boolean,
  designations jsonb,
  projects jsonb,
  certificates jsonb
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  cleaned text := lower(btrim(coalesce(p_identifier, '')));
  parsed_uuid uuid;
  caller_uid uuid := (select auth.uid());
  caller_is_authenticated boolean := (auth.role() = 'authenticated' and caller_uid is not null);
  caller_is_active_member boolean := (caller_is_authenticated and public.is_active_member(caller_uid));
  pr public.profiles%rowtype;
  is_hidden boolean;
  is_member_limited boolean;
  effective_visibility text;
  bio_redacted boolean;
  links_redacted boolean;
  skills_redacted boolean;
  avatar_redacted boolean;
begin
  if cleaned = '' then
    return;
  end if;

  if cleaned ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    parsed_uuid := cleaned::uuid;
    select * into pr
    from public.profiles p
    where p.id = parsed_uuid;
  else
    select * into pr
    from public.profiles p
    where p.username is not null
      and lower(p.username) = cleaned;
  end if;

  if pr.id is null then
    return;
  end if;

  -- Strictly exclude non-active accounts and private profiles from public/member contributor routes
  if pr.account_status <> 'active' or pr.profile_visibility = 'private' then
    return;
  end if;

  is_hidden := public.has_active_profile_visibility_limit(pr.id, array['hide_profile']::text[]);
  if is_hidden then
    return;
  end if;

  is_member_limited := public.has_active_profile_visibility_limit(pr.id, array['limit_to_members']::text[]);
  effective_visibility := case
    when pr.profile_visibility = 'public' and is_member_limited then 'members'
    else pr.profile_visibility
  end;

  if effective_visibility = 'members' and not caller_is_active_member then
    return;
  end if;

  bio_redacted := public.internal_is_profile_field_redacted(pr.id, 'bio');
  links_redacted := public.internal_is_profile_field_redacted(pr.id, 'links');
  skills_redacted := public.internal_is_profile_field_redacted(pr.id, 'skills');
  avatar_redacted := public.internal_is_profile_field_redacted(pr.id, 'avatar');

  return query
  select
    pr.id,
    pr.display_name,
    pr.username,
    case when avatar_redacted then null else pr.avatar_url end as avatar_url,
    case when bio_redacted then null else pr.bio end as bio,
    case when links_redacted then null else pr.linkedin_url end as linkedin_url,
    case when links_redacted then null else pr.portfolio_url end as portfolio_url,
    case when skills_redacted then '{}'::text[] else coalesce(pr.skills, '{}'::text[]) end as skills,
    effective_visibility as profile_visibility,
    pr.created_at,
    gh.username as github_username,
    gh.profile_url as github_profile_url,
    gh.verified_at as github_verified_at,
    exists (
      select 1
      from public.memberships mb
      where mb.user_id = pr.id
        and (
          (mb.status = 'active' and coalesce(mb.expires_at, 'infinity'::timestamptz) > now())
          or (mb.status = 'expired' and mb.grace_until > now())
        )
    ) as is_active_club_member,
    coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'role_key', r.key,
          'role_name', r.name
        )
        order by r.id asc
      )
      from public.leadership_assignments la
      join public.roles r on r.id = la.role_id
      where la.user_id = pr.id
        and la.revoked_at is null
        and r.key <> 'member'
    ), '[]'::jsonb) as designations,
    coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'id', pj.id,
          'slug', pj.slug,
          'title', pj.title,
          'summary', pj.summary,
          'role', pm.role,
          'status', pj.status
        )
        order by
          case pm.role when 'lead' then 0 when 'maintainer' then 1 else 2 end,
          pj.title asc
      )
      from public.project_members pm
      join public.projects pj on pj.id = pm.project_id
      where pm.user_id = pr.id
        and pm.status = 'active'
        and pj.visibility = 'public'
    ), '[]'::jsonb) as projects,
    coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'id', c.id,
          'certificate_number', c.certificate_number,
          'event_title', c.event_title,
          'event_starts_at', c.event_starts_at,
          'issued_at', c.issued_at,
          'template_title', coalesce(c.template_snapshot->>'title', 'Certificate of Participation'),
          'issuer_name', coalesce(c.template_snapshot->>'issuer_name', 'Open Source Software Club')
        )
        order by c.issued_at desc
      )
      from public.certificates c
      where c.user_id = pr.id
        and c.status = 'issued'
    ), '[]'::jsonb) as certificates
  from (
    select ga.username, ga.profile_url, ga.verified_at
    from public.github_accounts ga
    where ga.user_id = pr.id
      and ga.disconnected_at is null
    order by ga.verified_at desc
    limit 1
  ) gh
  right join (select 1) as anchor on true;
end;
$$;

revoke all on function public.get_contributor_public_profile(text) from public;
grant execute on function public.get_contributor_public_profile(text) to anon, authenticated;

-- 9. Submit profile report with immutable evidence snapshot (verified active users only)
create or replace function public.submit_profile_report(
  p_target_user_id uuid,
  p_category text,
  p_details text,
  p_evidence_urls text[] default '{}'::text[]
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor_id uuid := (select auth.uid());
  normalized_details text := btrim(coalesce(p_details, ''));
  cleaned_urls text[] := '{}'::text[];
  url_item text;
  visible_profile record;
  new_report_id uuid;
begin
  if auth.role() <> 'authenticated' or actor_id is null then
    raise exception 'Authentication is required to report a profile' using errcode = '42501';
  end if;

  if not exists (
    select 1
    from auth.users u
    join public.profiles pr on pr.id = u.id
    where u.id = actor_id
      and u.email_confirmed_at is not null
      and pr.account_status = 'active'
  ) then
    raise exception 'An active, verified account is required to report a profile' using errcode = '42501';
  end if;

  if p_target_user_id is null or p_target_user_id = actor_id then
    raise exception 'You cannot report your own profile' using errcode = '22023';
  end if;

  if p_category not in (
    'impersonation',
    'misleading_information',
    'inappropriate_content',
    'harassment',
    'spam',
    'other'
  ) then
    raise exception 'Invalid report category' using errcode = '22023';
  end if;

  if char_length(normalized_details) < 10 or char_length(normalized_details) > 2000 then
    raise exception 'Report details must be between 10 and 2,000 characters' using errcode = '22023';
  end if;

  if coalesce(array_length(p_evidence_urls, 1), 0) > 5 then
    raise exception 'Attach at most 5 evidence URLs' using errcode = '22023';
  end if;

  foreach url_item in array coalesce(p_evidence_urls, '{}'::text[]) loop
    url_item := btrim(coalesce(url_item, ''));
    if url_item <> '' then
      if char_length(url_item) > 2048 or url_item !~ '^https://[^[:space:]]+$' then
        raise exception 'Evidence URLs must be valid https:// links' using errcode = '22023';
      end if;
      cleaned_urls := array_append(cleaned_urls, url_item);
    end if;
  end loop;

  -- Prevent probing private/hidden/non-existent profiles via reporting
  select *
  into visible_profile
  from public.get_contributor_public_profile(p_target_user_id::text);

  if visible_profile.id is null then
    raise exception 'Profile is not available to report' using errcode = '42501';
  end if;

  -- Serialize concurrent reports for the same (reporter, target) pair
  perform pg_advisory_xact_lock(
    hashtext('profile_report:' || actor_id::text || ':' || p_target_user_id::text)
  );

  if exists (
    select 1
    from public.profile_reports r
    where r.reporter_id = actor_id
      and r.target_user_id = p_target_user_id
      and r.status in ('open', 'investigating')
  ) then
    raise exception 'You already have an open report for this profile' using errcode = '23505';
  end if;

  insert into public.profile_reports (
    reporter_id,
    target_user_id,
    category,
    details,
    evidence_urls,
    evidence_snapshot
  ) values (
    actor_id,
    p_target_user_id,
    p_category,
    normalized_details,
    cleaned_urls,
    jsonb_build_object(
      'display_name', visible_profile.display_name,
      'username', visible_profile.username,
      'bio', visible_profile.bio,
      'linkedin_url', visible_profile.linkedin_url,
      'portfolio_url', visible_profile.portfolio_url,
      'skills', to_jsonb(visible_profile.skills),
      'avatar_url', visible_profile.avatar_url,
      'profile_visibility', visible_profile.profile_visibility,
      'github_username', visible_profile.github_username,
      'designations', visible_profile.designations,
      'captured_at', now()
    )
  )
  returning id into new_report_id;

  insert into public.audit_logs (actor_id, action, target_type, target_id, metadata)
  values (
    actor_id,
    'profile_report.submitted',
    'profile_report',
    new_report_id::text,
    jsonb_build_object(
      'target_user_id', p_target_user_id,
      'category', p_category,
      'evidence_url_count', cardinality(cleaned_urls)
    )
  );

  return new_report_id;
end;
$$;

revoke all on function public.submit_profile_report(uuid, text, text, text[]) from public, anon;
grant execute on function public.submit_profile_report(uuid, text, text, text[]) to authenticated;

-- 10. Moderator RPC: update profile report investigation status & notes
create or replace function public.update_profile_report_status(
  p_report_id uuid,
  p_status text,
  p_investigation_notes text default null,
  p_resolution_summary text default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor_id uuid := (select auth.uid());
  rep public.profile_reports%rowtype;
  normalized_summary text := nullif(btrim(coalesce(p_resolution_summary, '')), '');
begin
  if not public.can_moderate_profiles_mfa() then
    raise exception 'Active profile moderator account with MFA is required' using errcode = '42501';
  end if;

  if p_status not in ('open', 'investigating', 'resolved_action_taken', 'dismissed') then
    raise exception 'Invalid report status' using errcode = '22023';
  end if;

  select * into rep
  from public.profile_reports
  where id = p_report_id
  for update;

  if rep.id is null then
    raise exception 'Profile report not found' using errcode = 'P0002';
  end if;

  if p_status in ('resolved_action_taken', 'dismissed') and normalized_summary is null then
    raise exception 'A resolution summary is required when closing a report' using errcode = '22023';
  end if;

  update public.profile_reports
  set status = p_status,
      assigned_moderator_id = coalesce(assigned_moderator_id, actor_id),
      investigation_notes = case
        when p_investigation_notes is not null then left(btrim(p_investigation_notes), 4000)
        else investigation_notes
      end,
      resolution_summary = case
        when p_status in ('resolved_action_taken', 'dismissed') then left(normalized_summary, 1000)
        else resolution_summary
      end,
      resolved_by = case when p_status in ('resolved_action_taken', 'dismissed') then actor_id else null end,
      resolved_at = case when p_status in ('resolved_action_taken', 'dismissed') then now() else null end
  where id = p_report_id;

  if p_status in ('resolved_action_taken', 'dismissed') and rep.reporter_id is not null then
    insert into public.notifications (user_id, category, title, body, href)
    values (
      rep.reporter_id,
      'community',
      'Update on your profile report',
      left(normalized_summary, 280),
      '/dashboard/profile/moderation'
    );
  end if;

  insert into public.audit_logs (actor_id, action, target_type, target_id, metadata)
  values (
    actor_id,
    'profile_report.status_updated',
    'profile_report',
    p_report_id::text,
    jsonb_build_object(
      'previous_status', rep.status,
      'new_status', p_status,
      'target_user_id', rep.target_user_id
    )
  );

  return p_report_id;
end;
$$;

revoke all on function public.update_profile_report_status(uuid, text, text, text) from public, anon;
grant execute on function public.update_profile_report_status(uuid, text, text, text) to authenticated;

-- 11. Moderator RPC: apply restricted profile moderation action & temporary visibility limits
create or replace function public.apply_profile_moderation_action(
  p_target_user_id uuid,
  p_action_type text,
  p_reason text,
  p_user_notice text,
  p_report_id uuid default null,
  p_redacted_fields text[] default '{}'::text[],
  p_duration_hours integer default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor_id uuid := (select auth.uid());
  normalized_reason text := btrim(coalesce(p_reason, ''));
  normalized_notice text := btrim(coalesce(p_user_notice, ''));
  clean_fields text[] := '{}'::text[];
  target_profile public.profiles%rowtype;
  linked_report public.profile_reports%rowtype;
  computed_expires timestamptz := null;
  backup_values jsonb := '{}'::jsonb;
  new_action_id uuid;
begin
  if not public.can_moderate_profiles_mfa() then
    raise exception 'Active profile moderator account with MFA is required' using errcode = '42501';
  end if;

  if p_action_type not in (
    'warning',
    'redact_fields',
    'limit_to_members',
    'hide_profile',
    'lift_restriction'
  ) then
    raise exception 'Invalid profile moderation action type' using errcode = '22023';
  end if;

  if char_length(normalized_reason) < 5 or char_length(normalized_reason) > 2000 then
    raise exception 'Internal moderation reason must be 5 to 2,000 characters' using errcode = '22023';
  end if;

  if char_length(normalized_notice) < 5 or char_length(normalized_notice) > 2000 then
    raise exception 'User notice must be 5 to 2,000 characters' using errcode = '22023';
  end if;

  if p_target_user_id is null or p_target_user_id = actor_id then
    raise exception 'Moderators cannot apply profile enforcement actions to themselves' using errcode = '42501';
  end if;

  select * into target_profile
  from public.profiles
  where id = p_target_user_id
  for update;

  if target_profile.id is null then
    raise exception 'Target profile not found' using errcode = 'P0002';
  end if;

  if p_action_type = 'redact_fields' then
    select coalesce(array_agg(distinct f), '{}'::text[])
    into clean_fields
    from unnest(coalesce(p_redacted_fields, '{}'::text[])) as f
    where f in ('bio', 'links', 'skills', 'avatar');

    if cardinality(clean_fields) = 0 then
      raise exception 'Select at least one valid field to redact (bio, links, skills, avatar)' using errcode = '22023';
    end if;
  else
    clean_fields := '{}'::text[];
  end if;

  if p_action_type in ('redact_fields', 'limit_to_members', 'hide_profile') then
    if p_duration_hours is not null then
      if p_duration_hours < 1 or p_duration_hours > 2160 then
        raise exception 'Temporary visibility limit duration must be between 1 and 2,160 hours (90 days)' using errcode = '22023';
      end if;
      computed_expires := now() + make_interval(hours => p_duration_hours);
    end if;
  end if;

  if p_report_id is not null then
    select * into linked_report
    from public.profile_reports
    where id = p_report_id
      and target_user_id = p_target_user_id
    for update;

    if linked_report.id is null then
      raise exception 'Linked profile report does not match the target profile' using errcode = '22023';
    end if;
  end if;

  insert into public.profile_moderation_actions (
    report_id,
    target_user_id,
    action_type,
    redacted_fields,
    reason,
    user_notice,
    expires_at,
    moderator_id
  ) values (
    p_report_id,
    p_target_user_id,
    p_action_type,
    clean_fields,
    normalized_reason,
    normalized_notice,
    computed_expires,
    actor_id
  )
  returning id into new_action_id;

  if p_action_type = 'redact_fields' then
    -- Preserve original pre-redaction field values across overlapping active redactions
    if 'bio' = any(clean_fields) then
      backup_values := backup_values || jsonb_build_object(
        'bio',
        coalesce(
          (
            select r.previous_field_values->>'bio'
            from public.profile_visibility_restrictions r
            where r.user_id = p_target_user_id
              and r.restriction_type = 'redact_fields'
              and r.status = 'active'
              and (r.expires_at is null or r.expires_at > now())
              and 'bio' = any(r.redacted_fields)
              and r.previous_field_values ? 'bio'
            order by r.created_at asc
            limit 1
          ),
          target_profile.bio
        )
      );
    end if;
    if 'links' = any(clean_fields) then
      backup_values := backup_values || jsonb_build_object(
        'linkedin_url',
        coalesce(
          (
            select r.previous_field_values->>'linkedin_url'
            from public.profile_visibility_restrictions r
            where r.user_id = p_target_user_id
              and r.restriction_type = 'redact_fields'
              and r.status = 'active'
              and (r.expires_at is null or r.expires_at > now())
              and 'links' = any(r.redacted_fields)
              and r.previous_field_values ? 'linkedin_url'
            order by r.created_at asc
            limit 1
          ),
          target_profile.linkedin_url
        ),
        'portfolio_url',
        coalesce(
          (
            select r.previous_field_values->>'portfolio_url'
            from public.profile_visibility_restrictions r
            where r.user_id = p_target_user_id
              and r.restriction_type = 'redact_fields'
              and r.status = 'active'
              and (r.expires_at is null or r.expires_at > now())
              and 'links' = any(r.redacted_fields)
              and r.previous_field_values ? 'portfolio_url'
            order by r.created_at asc
            limit 1
          ),
          target_profile.portfolio_url
        )
      );
    end if;
    if 'skills' = any(clean_fields) then
      backup_values := backup_values || jsonb_build_object(
        'skills',
        coalesce(
          (
            select r.previous_field_values->'skills'
            from public.profile_visibility_restrictions r
            where r.user_id = p_target_user_id
              and r.restriction_type = 'redact_fields'
              and r.status = 'active'
              and (r.expires_at is null or r.expires_at > now())
              and 'skills' = any(r.redacted_fields)
              and r.previous_field_values ? 'skills'
            order by r.created_at asc
            limit 1
          ),
          to_jsonb(coalesce(target_profile.skills, '{}'::text[]))
        )
      );
    end if;
    if 'avatar' = any(clean_fields) then
      backup_values := backup_values || jsonb_build_object(
        'avatar_url',
        coalesce(
          (
            select r.previous_field_values->>'avatar_url'
            from public.profile_visibility_restrictions r
            where r.user_id = p_target_user_id
              and r.restriction_type = 'redact_fields'
              and r.status = 'active'
              and (r.expires_at is null or r.expires_at > now())
              and 'avatar' = any(r.redacted_fields)
              and r.previous_field_values ? 'avatar_url'
            order by r.created_at asc
            limit 1
          ),
          target_profile.avatar_url
        )
      );
    end if;

    update public.profiles
    set bio = case when 'bio' = any(clean_fields) then null else bio end,
        linkedin_url = case when 'links' = any(clean_fields) then null else linkedin_url end,
        portfolio_url = case when 'links' = any(clean_fields) then null else portfolio_url end,
        skills = case when 'skills' = any(clean_fields) then '{}'::text[] else skills end,
        avatar_url = case when 'avatar' = any(clean_fields) then null else avatar_url end
    where id = p_target_user_id;

    insert into public.profile_visibility_restrictions (
      user_id,
      moderation_action_id,
      restriction_type,
      redacted_fields,
      previous_field_values,
      status,
      expires_at
    ) values (
      p_target_user_id,
      new_action_id,
      'redact_fields',
      clean_fields,
      backup_values,
      'active',
      computed_expires
    );
  elsif p_action_type in ('limit_to_members', 'hide_profile') then
    insert into public.profile_visibility_restrictions (
      user_id,
      moderation_action_id,
      restriction_type,
      redacted_fields,
      status,
      expires_at
    ) values (
      p_target_user_id,
      new_action_id,
      p_action_type,
      '{}'::text[],
      'active',
      computed_expires
    );
  elsif p_action_type = 'lift_restriction' then
    update public.profile_visibility_restrictions
    set status = 'lifted',
        lifted_by = actor_id,
        lifted_at = now()
    where user_id = p_target_user_id
      and status = 'active'
      and (expires_at is null or expires_at > now());
  end if;

  if linked_report.id is not null then
    update public.profile_reports
    set status = 'resolved_action_taken',
        assigned_moderator_id = coalesce(assigned_moderator_id, actor_id),
        resolution_summary = coalesce(
          resolution_summary,
          'Resolved with profile moderation action: ' || replace(p_action_type, '_', ' ')
        ),
        resolved_by = actor_id,
        resolved_at = now()
    where id = linked_report.id;

    if linked_report.reporter_id is not null then
      insert into public.notifications (user_id, category, title, body, href)
      values (
        linked_report.reporter_id,
        'community',
        'Update on your profile report',
        'Your profile report was reviewed and resolved by a moderator.',
        '/dashboard/profile/moderation'
      );
    end if;
  end if;

  insert into public.notifications (user_id, category, title, body, href)
  values (
    p_target_user_id,
    'community',
    'Profile moderation notice: ' || replace(p_action_type, '_', ' '),
    left(normalized_notice, 280),
    '/dashboard/profile/moderation'
  );

  insert into public.audit_logs (actor_id, action, target_type, target_id, metadata)
  values (
    actor_id,
    'profile_moderation.action_applied',
    'profile_moderation_action',
    new_action_id::text,
    jsonb_build_object(
      'target_user_id', p_target_user_id,
      'action_type', p_action_type,
      'redacted_fields', to_jsonb(clean_fields),
      'expires_at', computed_expires,
      'report_id', p_report_id
    )
  );

  return new_action_id;
end;
$$;

revoke all on function public.apply_profile_moderation_action(uuid, text, text, text, uuid, text[], integer) from public, anon;
grant execute on function public.apply_profile_moderation_action(uuid, text, text, text, uuid, text[], integer) to authenticated;

-- 12. Submit appeal against a profile moderation action (subject user only)
create or replace function public.submit_profile_moderation_appeal(
  p_moderation_action_id uuid,
  p_appeal_statement text
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor_id uuid := (select auth.uid());
  normalized_statement text := btrim(coalesce(p_appeal_statement, ''));
  action_row public.profile_moderation_actions%rowtype;
  new_appeal_id uuid;
begin
  if auth.role() <> 'authenticated' or actor_id is null then
    raise exception 'Authentication is required to submit an appeal' using errcode = '42501';
  end if;

  if not exists (
    select 1
    from auth.users u
    join public.profiles pr on pr.id = u.id
    where u.id = actor_id
      and u.email_confirmed_at is not null
      and pr.account_status not in ('deleted')
  ) then
    raise exception 'A verified account is required to submit an appeal' using errcode = '42501';
  end if;

  if char_length(normalized_statement) < 10 or char_length(normalized_statement) > 3000 then
    raise exception 'Appeal statement must be between 10 and 3,000 characters' using errcode = '22023';
  end if;

  select * into action_row
  from public.profile_moderation_actions
  where id = p_moderation_action_id
    and target_user_id = actor_id;

  if action_row.id is null then
    raise exception 'Profile moderation action not found for your account' using errcode = '42501';
  end if;

  if action_row.action_type = 'lift_restriction' then
    raise exception 'Restriction lift notices cannot be appealed' using errcode = '22023';
  end if;

  if exists (
    select 1
    from public.profile_moderation_appeals ap
    where ap.moderation_action_id = p_moderation_action_id
  ) then
    raise exception 'An appeal has already been submitted for this moderation action' using errcode = '23505';
  end if;

  insert into public.profile_moderation_appeals (
    moderation_action_id,
    appellant_id,
    original_moderator_id,
    appeal_statement
  ) values (
    p_moderation_action_id,
    actor_id,
    action_row.moderator_id,
    normalized_statement
  )
  returning id into new_appeal_id;

  insert into public.audit_logs (actor_id, action, target_type, target_id, metadata)
  values (
    actor_id,
    'profile_appeal.submitted',
    'profile_moderation_appeal',
    new_appeal_id::text,
    jsonb_build_object(
      'moderation_action_id', p_moderation_action_id,
      'action_type', action_row.action_type
    )
  );

  return new_appeal_id;
end;
$$;

revoke all on function public.submit_profile_moderation_appeal(uuid, text) from public, anon;
grant execute on function public.submit_profile_moderation_appeal(uuid, text) to authenticated;

-- 13. Independent moderator appeal review (enforces MFA + reviewer <> original_moderator_id & <> appellant_id)
create or replace function public.review_profile_moderation_appeal(
  p_appeal_id uuid,
  p_decision text,
  p_review_notes text
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor_id uuid := (select auth.uid());
  normalized_notes text := btrim(coalesce(p_review_notes, ''));
  appeal_row public.profile_moderation_appeals%rowtype;
  action_row public.profile_moderation_actions%rowtype;
  restriction_row public.profile_visibility_restrictions%rowtype;
  appellant_account_status text;
  restore_bio boolean := false;
  restore_links boolean := false;
  restore_skills boolean := false;
  restore_avatar boolean := false;
begin
  if not public.can_moderate_profiles_mfa() then
    raise exception 'Active profile moderator account with MFA is required' using errcode = '42501';
  end if;

  if p_decision not in ('upheld', 'overturned') then
    raise exception 'Appeal decision must be upheld or overturned' using errcode = '22023';
  end if;

  if char_length(normalized_notes) < 5 or char_length(normalized_notes) > 2000 then
    raise exception 'Decision notes must be between 5 and 2,000 characters' using errcode = '22023';
  end if;

  select * into appeal_row
  from public.profile_moderation_appeals
  where id = p_appeal_id
  for update;

  if appeal_row.id is null then
    raise exception 'Profile moderation appeal not found' using errcode = 'P0002';
  end if;

  if appeal_row.status <> 'pending' then
    raise exception 'This appeal has already been decided' using errcode = '22023';
  end if;

  if appeal_row.appellant_id = actor_id then
    raise exception 'You cannot review your own appeal' using errcode = '42501';
  end if;

  if appeal_row.original_moderator_id is not null and appeal_row.original_moderator_id = actor_id then
    raise exception 'Appeals must be reviewed by a different moderator than the original decision maker' using errcode = '42501';
  end if;

  select * into action_row
  from public.profile_moderation_actions
  where id = appeal_row.moderation_action_id;

  -- Lock profile row before modifying restrictions/fields to maintain canonical lock order
  select pr.account_status
  into appellant_account_status
  from public.profiles pr
  where pr.id = appeal_row.appellant_id
  for update;

  update public.profile_moderation_appeals
  set status = p_decision,
      reviewer_id = actor_id,
      review_decision_notes = normalized_notes,
      reviewed_at = now()
  where id = p_appeal_id;

  -- Overturning reverses ONLY the specific restriction tied to this appealed moderation_action_id
  if p_decision = 'overturned' and action_row.id is not null then
    select * into restriction_row
    from public.profile_visibility_restrictions
    where moderation_action_id = action_row.id
    for update;

    if restriction_row.id is not null and restriction_row.status = 'active' then
      update public.profile_visibility_restrictions
      set status = 'lifted',
          lifted_by = actor_id,
          lifted_at = now(),
          previous_field_values = '{}'::jsonb
      where id = restriction_row.id;

      -- Restore backed-up fields ONLY if the account has NOT completed deletion,
      -- this restriction had not already expired, no other active redaction covers the field,
      -- AND the field is still empty (never clobber newer edits or undo completed account deletion).
      -- (If account_status is deletion_pending, restoring is safe: a cancelled deletion preserves
      -- the won appeal, while a completed deletion subsequently erases all profile fields.)
      if restriction_row.restriction_type = 'redact_fields'
        and coalesce(appellant_account_status, 'deleted') <> 'deleted'
        and (restriction_row.expires_at is null or restriction_row.expires_at > now()) then
        restore_bio := 'bio' = any(restriction_row.redacted_fields)
          and not public.internal_is_profile_field_redacted(appeal_row.appellant_id, 'bio');
        restore_links := 'links' = any(restriction_row.redacted_fields)
          and not public.internal_is_profile_field_redacted(appeal_row.appellant_id, 'links');
        restore_skills := 'skills' = any(restriction_row.redacted_fields)
          and not public.internal_is_profile_field_redacted(appeal_row.appellant_id, 'skills');
        restore_avatar := 'avatar' = any(restriction_row.redacted_fields)
          and not public.internal_is_profile_field_redacted(appeal_row.appellant_id, 'avatar');

        update public.profiles
        set bio = case
              when restore_bio
                and restriction_row.previous_field_values ? 'bio'
                and nullif(btrim(coalesce(bio, '')), '') is null
              then restriction_row.previous_field_values->>'bio'
              else bio
            end,
            linkedin_url = case
              when restore_links
                and restriction_row.previous_field_values ? 'linkedin_url'
                and nullif(btrim(coalesce(linkedin_url, '')), '') is null
              then restriction_row.previous_field_values->>'linkedin_url'
              else linkedin_url
            end,
            portfolio_url = case
              when restore_links
                and restriction_row.previous_field_values ? 'portfolio_url'
                and nullif(btrim(coalesce(portfolio_url, '')), '') is null
              then restriction_row.previous_field_values->>'portfolio_url'
              else portfolio_url
            end,
            skills = case
              when restore_skills
                and restriction_row.previous_field_values ? 'skills'
                and coalesce(cardinality(skills), 0) = 0
              then coalesce(
                (select array_agg(elem) from jsonb_array_elements_text(restriction_row.previous_field_values->'skills') as elem),
                '{}'::text[]
              )
              else skills
            end,
            avatar_url = case
              when restore_avatar
                and restriction_row.previous_field_values ? 'avatar_url'
                and nullif(btrim(coalesce(avatar_url, '')), '') is null
              then restriction_row.previous_field_values->>'avatar_url'
              else avatar_url
            end
        where id = appeal_row.appellant_id;
      end if;
    end if;
  end if;

  insert into public.notifications (user_id, category, title, body, href)
  values (
    appeal_row.appellant_id,
    'community',
    'Profile moderation appeal ' || p_decision,
    left(normalized_notes, 280),
    '/dashboard/profile/moderation'
  );

  insert into public.audit_logs (actor_id, action, target_type, target_id, metadata)
  values (
    actor_id,
    'profile_appeal.reviewed',
    'profile_moderation_appeal',
    p_appeal_id::text,
    jsonb_build_object(
      'decision', p_decision,
      'moderation_action_id', appeal_row.moderation_action_id,
      'original_moderator_id', appeal_row.original_moderator_id
    )
  );

  return p_appeal_id;
end;
$$;

revoke all on function public.review_profile_moderation_appeal(uuid, text, text) from public, anon;
grant execute on function public.review_profile_moderation_appeal(uuid, text, text) to authenticated;

-- 14. Moderator paginated queue RPCs (strictly gated by active MFA moderator check)
create or replace function public.list_profile_reports_for_moderation(
  p_limit integer default 25,
  p_offset integer default 0
)
returns table (
  id uuid,
  reporter_id uuid,
  target_user_id uuid,
  category text,
  details text,
  evidence_urls text[],
  evidence_snapshot jsonb,
  status text,
  assigned_moderator_id uuid,
  investigation_notes text,
  resolution_summary text,
  resolved_by uuid,
  resolved_at timestamptz,
  created_at timestamptz,
  updated_at timestamptz,
  total_count bigint
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  safe_limit integer := least(greatest(coalesce(p_limit, 25), 1), 100);
  safe_offset integer := greatest(coalesce(p_offset, 0), 0);
begin
  if not public.can_moderate_profiles_mfa() then
    raise exception 'Active profile moderator account with MFA is required' using errcode = '42501';
  end if;

  return query
  select
    r.id, r.reporter_id, r.target_user_id, r.category, r.details,
    r.evidence_urls, r.evidence_snapshot, r.status, r.assigned_moderator_id,
    r.investigation_notes, r.resolution_summary, r.resolved_by, r.resolved_at,
    r.created_at, r.updated_at,
    count(*) over () as total_count
  from public.profile_reports r
  order by
    case when r.status in ('open', 'investigating') then 0 else 1 end asc,
    case when r.status in ('open', 'investigating') then r.created_at end asc,
    r.resolved_at desc nulls last,
    r.created_at desc
  limit safe_limit
  offset safe_offset;
end;
$$;

revoke all on function public.list_profile_reports_for_moderation(integer, integer) from public, anon;
grant execute on function public.list_profile_reports_for_moderation(integer, integer) to authenticated;

create or replace function public.list_profile_moderation_actions(
  p_limit integer default 25,
  p_offset integer default 0
)
returns table (
  id uuid,
  report_id uuid,
  target_user_id uuid,
  action_type text,
  redacted_fields text[],
  reason text,
  user_notice text,
  expires_at timestamptz,
  moderator_id uuid,
  created_at timestamptz,
  total_count bigint
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  safe_limit integer := least(greatest(coalesce(p_limit, 25), 1), 100);
  safe_offset integer := greatest(coalesce(p_offset, 0), 0);
begin
  if not public.can_moderate_profiles_mfa() then
    raise exception 'Active profile moderator account with MFA is required' using errcode = '42501';
  end if;

  return query
  select
    a.id, a.report_id, a.target_user_id, a.action_type, a.redacted_fields,
    a.reason, a.user_notice, a.expires_at, a.moderator_id, a.created_at,
    count(*) over () as total_count
  from public.profile_moderation_actions a
  order by a.created_at desc
  limit safe_limit
  offset safe_offset;
end;
$$;

revoke all on function public.list_profile_moderation_actions(integer, integer) from public, anon;
grant execute on function public.list_profile_moderation_actions(integer, integer) to authenticated;

create or replace function public.list_profile_appeals_for_moderation(
  p_limit integer default 25,
  p_offset integer default 0
)
returns table (
  id uuid,
  moderation_action_id uuid,
  appellant_id uuid,
  original_moderator_id uuid,
  appeal_statement text,
  status text,
  reviewer_id uuid,
  review_decision_notes text,
  reviewed_at timestamptz,
  created_at timestamptz,
  updated_at timestamptz,
  action_type text,
  action_redacted_fields text[],
  action_reason text,
  action_user_notice text,
  action_expires_at timestamptz,
  action_created_at timestamptz,
  action_report_id uuid,
  report_category text,
  report_details text,
  report_evidence_urls text[],
  report_evidence_snapshot jsonb,
  total_count bigint
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  safe_limit integer := least(greatest(coalesce(p_limit, 25), 1), 100);
  safe_offset integer := greatest(coalesce(p_offset, 0), 0);
begin
  if not public.can_moderate_profiles_mfa() then
    raise exception 'Active profile moderator account with MFA is required' using errcode = '42501';
  end if;

  return query
  select
    ap.id, ap.moderation_action_id, ap.appellant_id, ap.original_moderator_id,
    ap.appeal_statement, ap.status, ap.reviewer_id, ap.review_decision_notes,
    ap.reviewed_at, ap.created_at, ap.updated_at,
    a.action_type,
    a.redacted_fields as action_redacted_fields,
    a.reason as action_reason,
    a.user_notice as action_user_notice,
    a.expires_at as action_expires_at,
    a.created_at as action_created_at,
    a.report_id as action_report_id,
    r.category as report_category,
    r.details as report_details,
    r.evidence_urls as report_evidence_urls,
    r.evidence_snapshot as report_evidence_snapshot,
    count(*) over () as total_count
  from public.profile_moderation_appeals ap
  join public.profile_moderation_actions a on a.id = ap.moderation_action_id
  left join public.profile_reports r on r.id = a.report_id
  order by
    case when ap.status = 'pending' then 0 else 1 end asc,
    case when ap.status = 'pending' then ap.created_at end asc,
    ap.reviewed_at desc nulls last,
    ap.created_at desc
  limit safe_limit
  offset safe_offset;
end;
$$;

revoke all on function public.list_profile_appeals_for_moderation(integer, integer) from public, anon;
grant execute on function public.list_profile_appeals_for_moderation(integer, integer) to authenticated;

-- =====================================================================
-- Issue #78: Project Participation Request Workflow (PRD 2.1B, 7.2, 7.6, 8.2)
-- =====================================================================
-- Adds:
--   1. public.project_participation_requests (structured join requests,
--      optimistic version lock, partial unique active-request index)
--   2. public.project_participation_request_history (immutable audit trail)
--   3. Authorization helpers (verified email, active account, visibility,
--      project lead / maintainer / projects.manage + AAL2 MFA)
--   4. Audited SECURITY DEFINER RPCs:
--      - submit_project_participation_request
--      - withdraw_project_participation_request
--      - review_project_participation_request (atomic project_members upsert)
--      - list_project_participation_requests_for_review
--      - list_my_project_participation_requests
--      - list_my_reviewable_participation_projects
--   5. Preference-aware in-app notifications (category = 'projects')

-- =====================================================================
-- 1. Tables & Indexes
-- =====================================================================
create table public.project_participation_requests (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  status text not null default 'submitted'
    check (status in ('submitted', 'under_review', 'approved', 'rejected', 'withdrawn')),
  desired_role text not null default 'contributor'
    check (desired_role in ('contributor', 'maintainer')),
  motivation text not null
    check (char_length(btrim(motivation, E' \t\r\n\f\v')) between 20 and 2000),
  skills text[] not null default '{}'
    check (
      cardinality(skills) <= 15
      and array_position(skills, '') is null
      and array_position(skills, null) is null
    ),
  availability text not null default ''
    check (char_length(availability) <= 300),
  portfolio_url text
    check (
      portfolio_url is null
      or portfolio_url ~ '^https://[^[:space:]/]+(/[^[:space:]]*)?$'
    ),
  reviewer_id uuid references auth.users(id) on delete set null,
  review_notes text
    check (review_notes is null or char_length(review_notes) <= 2000),
  assigned_role text
    check (assigned_role is null or assigned_role in ('contributor', 'maintainer')),
  reviewed_at timestamptz,
  withdrawn_at timestamptz,
  version integer not null default 1 check (version >= 1),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Enforce at most ONE active (submitted or under_review) request per (project, user)
create unique index project_participation_requests_one_active_idx
  on public.project_participation_requests (project_id, user_id)
  where status in ('submitted', 'under_review');

create index project_participation_requests_project_status_idx
  on public.project_participation_requests (project_id, status, created_at desc);

create index project_participation_requests_user_created_idx
  on public.project_participation_requests (user_id, created_at desc);

create trigger project_participation_requests_set_updated_at
before update on public.project_participation_requests
for each row execute function public.set_updated_at();

-- Immutable status transition history
create table public.project_participation_request_history (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null references public.project_participation_requests(id) on delete cascade,
  project_id uuid not null references public.projects(id) on delete cascade,
  actor_id uuid references auth.users(id) on delete set null,
  from_status text
    check (
      from_status is null
      or from_status in ('submitted', 'under_review', 'approved', 'rejected', 'withdrawn')
    ),
  to_status text not null
    check (to_status in ('submitted', 'under_review', 'approved', 'rejected', 'withdrawn')),
  note text check (note is null or char_length(note) <= 2000),
  changed_at timestamptz not null default now()
);

create index project_participation_request_history_req_idx
  on public.project_participation_request_history (request_id, changed_at desc);

create index project_participation_request_history_proj_idx
  on public.project_participation_request_history (project_id, changed_at desc);

create or replace function public.prevent_participation_history_update()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'project_participation_request_history is immutable and cannot be modified'
    using errcode = '42501';
end;
$$;

create trigger project_participation_request_history_immutable
before update on public.project_participation_request_history
for each row execute function public.prevent_participation_history_update();

-- =====================================================================
-- 2. Authorization Helpers
-- =====================================================================

-- Check whether caller holds a project reviewer role (lead, maintainer, or projects.manage)
-- regardless of current MFA level (used to prompt MFA upgrade cleanly in UI).
create or replace function public.has_project_participation_review_role(
  p_project_id uuid
)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select
    p_project_id is not null
    and auth.role() = 'authenticated'
    and (select auth.uid()) is not null
    and exists (
      select 1
      from auth.users u
      join public.profiles pr on pr.id = u.id
      where u.id = (select auth.uid())
        and u.email_confirmed_at is not null
        and pr.account_status = 'active'
    )
    and (
      exists (
        select 1
        from public.project_members pm
        where pm.project_id = p_project_id
          and pm.user_id = (select auth.uid())
          and pm.status = 'active'
          and pm.role in ('lead', 'maintainer')
      )
      or (
        (
          exists (
            select 1
            from public.leadership_assignments la
            join public.role_permissions rp on rp.role_id = la.role_id
            join public.permissions perm on perm.id = rp.permission_id
            where la.user_id = (select auth.uid())
              and la.revoked_at is null
              and perm.key = 'projects.manage'
          )
          or exists (
            select 1
            from public.user_permissions up
            join public.permissions perm on perm.id = up.permission_id
            where up.user_id = (select auth.uid())
              and up.revoked_at is null
              and up.effect = 'grant'
              and perm.key = 'projects.manage'
          )
        )
        and not exists (
          select 1
          from public.user_permissions up
          join public.permissions perm on perm.id = up.permission_id
          where up.user_id = (select auth.uid())
            and up.revoked_at is null
            and up.effect = 'deny'
            and perm.key = 'projects.manage'
        )
      )
    );
$$;

revoke all on function public.has_project_participation_review_role(uuid) from public, anon;
grant execute on function public.has_project_participation_review_role(uuid) to authenticated;

-- Strict MFA-enforced reviewer check (lead, maintainer, or projects.manage with AAL2 MFA)
create or replace function public.can_review_project_participation(
  p_project_id uuid
)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select
    p_project_id is not null
    and auth.role() = 'authenticated'
    and (select auth.uid()) is not null
    and coalesce((select auth.jwt() ->> 'aal'), 'aal1') = 'aal2'
    and exists (
      select 1
      from auth.users u
      join public.profiles pr on pr.id = u.id
      where u.id = (select auth.uid())
        and u.email_confirmed_at is not null
        and pr.account_status = 'active'
    )
    and (
      public.has_permission('projects.manage')
      or exists (
        select 1
        from public.project_members pm
        where pm.project_id = p_project_id
          and pm.user_id = (select auth.uid())
          and pm.status = 'active'
          and pm.role in ('lead', 'maintainer')
      )
    );
$$;

revoke all on function public.can_review_project_participation(uuid) from public, anon;
grant execute on function public.can_review_project_participation(uuid) to authenticated;

-- Check whether caller (with MFA) is permitted to grant the 'maintainer' role on approval
-- (restricted to project leads and projects.manage admins to prevent lateral escalation)
create or replace function public.can_assign_project_maintainer_role(
  p_project_id uuid
)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select
    public.can_review_project_participation(p_project_id)
    and (
      public.has_permission('projects.manage')
      or exists (
        select 1
        from public.project_members pm
        where pm.project_id = p_project_id
          and pm.user_id = (select auth.uid())
          and pm.status = 'active'
          and pm.role = 'lead'
      )
    );
$$;

revoke all on function public.can_assign_project_maintainer_role(uuid) from public, anon;
grant execute on function public.can_assign_project_maintainer_role(uuid) to authenticated;

-- Internal helper: preference-aware in-app notification for category 'projects'
create or replace function public.internal_notify_project_participation(
  p_user_id uuid,
  p_title text,
  p_body text,
  p_href text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  in_app_allowed boolean;
begin
  if p_user_id is null then
    return;
  end if;

  select coalesce(np.in_app_enabled, true)
  into in_app_allowed
  from public.notification_preferences np
  where np.user_id = p_user_id
    and np.category = 'projects';

  if coalesce(in_app_allowed, true) then
    insert into public.notifications (user_id, category, title, body, href)
    values (
      p_user_id,
      'projects',
      left(btrim(coalesce(p_title, 'Project update')), 200),
      left(btrim(coalesce(p_body, '')), 1000),
      p_href
    );
  end if;
end;
$$;

revoke all on function public.internal_notify_project_participation(uuid, text, text, text) from public, anon, authenticated;

-- =====================================================================
-- 3. Row Level Security & Grants (All mutations strictly via audited RPCs)
-- =====================================================================
alter table public.project_participation_requests enable row level security;
alter table public.project_participation_request_history enable row level security;

create policy project_participation_requests_self_read
on public.project_participation_requests for select to authenticated
using (user_id = (select auth.uid()));

create policy project_participation_requests_reviewer_read
on public.project_participation_requests for select to authenticated
using (public.can_review_project_participation(project_id));

create policy project_participation_request_history_self_read
on public.project_participation_request_history for select to authenticated
using (
  exists (
    select 1
    from public.project_participation_requests r
    where r.id = request_id
      and r.user_id = (select auth.uid())
  )
);

create policy project_participation_request_history_reviewer_read
on public.project_participation_request_history for select to authenticated
using (public.can_review_project_participation(project_id));

revoke all on public.project_participation_requests from anon, authenticated, service_role;
grant select on public.project_participation_requests to authenticated, service_role;

revoke all on public.project_participation_request_history from anon, authenticated, service_role;
grant select on public.project_participation_request_history to authenticated, service_role;

-- =====================================================================
-- 4. Audited RPCs
-- =====================================================================

-- 4a. Submit a project participation request
create or replace function public.submit_project_participation_request(
  p_project_id uuid,
  p_desired_role text default 'contributor',
  p_motivation text default '',
  p_skills text[] default '{}'::text[],
  p_availability text default '',
  p_portfolio_url text default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor_id uuid := (select auth.uid());
  actor_name text;
  proj_rec public.projects%rowtype;
  norm_role text := lower(btrim(coalesce(p_desired_role, 'contributor'), E' \t\r\n\f\v'));
  norm_motivation text := btrim(coalesce(p_motivation, ''), E' \t\r\n\f\v');
  norm_availability text := btrim(coalesce(p_availability, ''), E' \t\r\n\f\v');
  norm_portfolio text := nullif(btrim(coalesce(p_portfolio_url, ''), E' \t\r\n\f\v'), '');
  norm_skills text[] := '{}'::text[];
  raw_skill text;
  cleaned_skill text;
  seen_skills text[] := '{}'::text[];
  is_already_active boolean := false;
  new_request_id uuid;
  reviewer_rec record;
  notified_any_team_reviewer boolean := false;
begin
  if auth.role() <> 'authenticated' or actor_id is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;

  -- Require verified email and active account status
  select coalesce(nullif(btrim(pr.display_name), ''), 'A contributor')
  into actor_name
  from auth.users u
  join public.profiles pr on pr.id = u.id
  where u.id = actor_id
    and u.email_confirmed_at is not null
    and pr.account_status = 'active';

  if not found then
    raise exception 'A verified, active account is required to request project participation'
      using errcode = '42501';
  end if;

  if p_project_id is null then
    raise exception 'Project not found or not accepting participation requests'
      using errcode = '42501';
  end if;

  -- Lock project row for share to read consistent visibility/status
  select *
  into proj_rec
  from public.projects p
  where p.id = p_project_id
  for share;

  -- Enforce project visibility strictly without leaking existence of private ('members') projects
  if not found then
    raise exception 'Project not found or not accepting participation requests'
      using errcode = '42501';
  end if;

  select exists (
    select 1
    from public.project_members pm
    where pm.project_id = proj_rec.id
      and pm.user_id = actor_id
      and pm.status = 'active'
  )
  into is_already_active;

  if proj_rec.visibility = 'members' and not is_already_active then
    raise exception 'Project not found or not accepting participation requests'
      using errcode = '42501';
  end if;

  if is_already_active then
    raise exception 'You are already an active member of this project'
      using errcode = '23505';
  end if;

  if proj_rec.status not in ('planning', 'active') then
    raise exception 'Project not found or not accepting participation requests'
      using errcode = '22023';
  end if;

  -- Validate structured payload
  if norm_role not in ('contributor', 'maintainer') then
    raise exception 'Desired role must be contributor or maintainer'
      using errcode = '22023';
  end if;

  if char_length(norm_motivation) not between 20 and 2000 then
    raise exception 'Motivation must be between 20 and 2000 characters'
      using errcode = '22023';
  end if;

  if char_length(norm_availability) > 300 then
    raise exception 'Availability must be 300 characters or fewer'
      using errcode = '22023';
  end if;

  if norm_portfolio is not null
     and (
       char_length(norm_portfolio) > 500
       or norm_portfolio !~ '^https://[^[:space:]/]+(/[^[:space:]]*)?$'
     ) then
    raise exception 'Portfolio URL must be a valid https:// URL'
      using errcode = '22023';
  end if;

  if p_skills is not null then
    foreach raw_skill in array p_skills loop
      cleaned_skill := btrim(coalesce(raw_skill, ''), E' \t\r\n\f\v');
      if cleaned_skill <> '' then
        if char_length(cleaned_skill) > 40 then
          raise exception 'Each skill must be 40 characters or fewer'
            using errcode = '22023';
        end if;
        if not (lower(cleaned_skill) = any(seen_skills)) then
          if cardinality(norm_skills) >= 15 then
            raise exception 'You can list at most 15 skills'
              using errcode = '22023';
          end if;
          seen_skills := array_append(seen_skills, lower(cleaned_skill));
          norm_skills := array_append(norm_skills, cleaned_skill);
        end if;
      end if;
    end loop;
  end if;

  -- Explicit duplicate check (backed by partial unique index for concurrency safety)
  if exists (
    select 1
    from public.project_participation_requests r
    where r.project_id = proj_rec.id
      and r.user_id = actor_id
      and r.status in ('submitted', 'under_review')
  ) then
    raise exception 'You already have an active participation request for this project'
      using errcode = '23505';
  end if;

  insert into public.project_participation_requests (
    project_id,
    user_id,
    status,
    desired_role,
    motivation,
    skills,
    availability,
    portfolio_url
  ) values (
    proj_rec.id,
    actor_id,
    'submitted',
    norm_role,
    norm_motivation,
    norm_skills,
    norm_availability,
    norm_portfolio
  )
  returning id into new_request_id;

  insert into public.project_participation_request_history (
    request_id,
    project_id,
    actor_id,
    from_status,
    to_status,
    note
  ) values (
    new_request_id,
    proj_rec.id,
    actor_id,
    null,
    'submitted',
    'Requested to join as ' || norm_role
  );

  insert into public.audit_logs (actor_id, action, target_type, target_id, metadata)
  values (
    actor_id,
    'project_participation_request.submitted',
    'project_participation_request',
    new_request_id::text,
    jsonb_build_object(
      'project_id', proj_rec.id,
      'project_slug', proj_rec.slug,
      'desired_role', norm_role
    )
  );

  -- Confirmation notification to requester (preference-aware)
  perform public.internal_notify_project_participation(
    actor_id,
    'Participation request submitted',
    format('Your request to join %s as a %s has been submitted for review.', proj_rec.title, norm_role),
    '/dashboard/projects'
  );

  -- Notify active project leads & maintainers (preference-aware)
  for reviewer_rec in
    select distinct pm.user_id
    from public.project_members pm
    join public.profiles pr on pr.id = pm.user_id
    where pm.project_id = proj_rec.id
      and pm.status = 'active'
      and pm.role in ('lead', 'maintainer')
      and pm.user_id <> actor_id
      and pr.account_status = 'active'
  loop
    notified_any_team_reviewer := true;
    perform public.internal_notify_project_participation(
      reviewer_rec.user_id,
      'New project participation request',
      format('%s requested to join %s as a %s.', actor_name, proj_rec.title, norm_role),
      '/dashboard/projects/' || proj_rec.id::text || '/requests'
    );
  end loop;

  -- If the project has no active lead/maintainer yet, notify active project managers
  if not notified_any_team_reviewer then
    for reviewer_rec in
      select distinct mgr.user_id
      from (
        select la.user_id
        from public.leadership_assignments la
        join public.role_permissions rp on rp.role_id = la.role_id
        join public.permissions perm on perm.id = rp.permission_id
        where la.revoked_at is null
          and perm.key = 'projects.manage'
        union
        select up.user_id
        from public.user_permissions up
        join public.permissions perm on perm.id = up.permission_id
        where up.revoked_at is null
          and up.effect = 'grant'
          and perm.key = 'projects.manage'
      ) mgr
      join public.profiles pr on pr.id = mgr.user_id
      where mgr.user_id <> actor_id
        and pr.account_status = 'active'
        and not exists (
          select 1
          from public.user_permissions up_deny
          join public.permissions perm_deny on perm_deny.id = up_deny.permission_id
          where up_deny.user_id = mgr.user_id
            and up_deny.revoked_at is null
            and up_deny.effect = 'deny'
            and perm_deny.key = 'projects.manage'
        )
    loop
      perform public.internal_notify_project_participation(
        reviewer_rec.user_id,
        'New project participation request',
        format('%s requested to join %s as a %s.', actor_name, proj_rec.title, norm_role),
        '/dashboard/projects/' || proj_rec.id::text || '/requests'
      );
    end loop;
  end if;

  return new_request_id;
end;
$$;

revoke all on function public.submit_project_participation_request(uuid, text, text, text[], text, text) from public, anon;
grant execute on function public.submit_project_participation_request(uuid, text, text, text[], text, text) to authenticated;

-- 4b. Withdraw own active participation request
create or replace function public.withdraw_project_participation_request(
  p_request_id uuid,
  p_expected_version integer,
  p_reason text default null
)
returns public.project_participation_requests
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor_id uuid := (select auth.uid());
  req_rec public.project_participation_requests%rowtype;
  updated_rec public.project_participation_requests%rowtype;
  clean_reason text := nullif(btrim(coalesce(p_reason, ''), E' \t\r\n\f\v'), '');
begin
  if auth.role() <> 'authenticated' or actor_id is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;

  if not exists (
    select 1
    from auth.users u
    join public.profiles pr on pr.id = u.id
    where u.id = actor_id
      and u.email_confirmed_at is not null
      and pr.account_status = 'active'
  ) then
    raise exception 'Verified active account required' using errcode = '42501';
  end if;

  if p_expected_version is null then
    raise exception 'expected_version is required' using errcode = '22023';
  end if;

  if clean_reason is not null and char_length(clean_reason) > 500 then
    raise exception 'Withdrawal note must be 500 characters or fewer' using errcode = '22023';
  end if;

  select *
  into req_rec
  from public.project_participation_requests r
  where r.id = p_request_id
  for update;

  if not found or req_rec.user_id <> actor_id then
    raise exception 'Participation request not found' using errcode = '42501';
  end if;

  if req_rec.version <> p_expected_version then
    raise exception 'Request was modified by another action (expected version %, current version %). Reload and retry.',
      p_expected_version, req_rec.version
      using errcode = '40001';
  end if;

  if req_rec.status not in ('submitted', 'under_review') then
    raise exception 'Only submitted or under-review requests can be withdrawn'
      using errcode = '22023';
  end if;

  update public.project_participation_requests r
  set status = 'withdrawn',
      withdrawn_at = now(),
      version = r.version + 1
  where r.id = req_rec.id
  returning * into updated_rec;

  insert into public.project_participation_request_history (
    request_id,
    project_id,
    actor_id,
    from_status,
    to_status,
    note
  ) values (
    req_rec.id,
    req_rec.project_id,
    actor_id,
    req_rec.status,
    'withdrawn',
    coalesce(clean_reason, 'Withdrawn by applicant')
  );

  insert into public.audit_logs (actor_id, action, target_type, target_id, metadata)
  values (
    actor_id,
    'project_participation_request.withdrawn',
    'project_participation_request',
    req_rec.id::text,
    jsonb_build_object(
      'project_id', req_rec.project_id,
      'from_status', req_rec.status
    )
  );

  return updated_rec;
end;
$$;

revoke all on function public.withdraw_project_participation_request(uuid, integer, text) from public, anon;
grant execute on function public.withdraw_project_participation_request(uuid, integer, text) to authenticated;

-- 4c. Review / approve / reject a participation request (MFA-enforced, atomic membership creation)
create or replace function public.review_project_participation_request(
  p_request_id uuid,
  p_decision text,
  p_expected_version integer,
  p_review_notes text default null,
  p_assigned_role text default null
)
returns public.project_participation_requests
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor_id uuid := (select auth.uid());
  req_rec public.project_participation_requests%rowtype;
  proj_rec public.projects%rowtype;
  updated_rec public.project_participation_requests%rowtype;
  norm_decision text := lower(btrim(coalesce(p_decision, ''), E' \t\r\n\f\v'));
  clean_notes text := nullif(btrim(coalesce(p_review_notes, ''), E' \t\r\n\f\v'), '');
  resolved_role text;
begin
  if norm_decision not in ('under_review', 'approved', 'rejected') then
    raise exception 'Decision must be under_review, approved, or rejected'
      using errcode = '22023';
  end if;

  if p_expected_version is null then
    raise exception 'expected_version is required to prevent concurrent overwrites'
      using errcode = '22023';
  end if;

  if clean_notes is not null and char_length(clean_notes) > 2000 then
    raise exception 'Review notes must be 2000 characters or fewer'
      using errcode = '22023';
  end if;

  select *
  into req_rec
  from public.project_participation_requests r
  where r.id = p_request_id
  for update;

  if not found then
    raise exception 'Participation request not found' using errcode = '22023';
  end if;

  if not public.can_review_project_participation(req_rec.project_id) then
    raise exception 'Project lead, maintainer, or project manager permission with MFA is required'
      using errcode = '42501';
  end if;

  if req_rec.user_id = actor_id then
    raise exception 'You cannot review your own project participation request'
      using errcode = '42501';
  end if;

  if req_rec.version <> p_expected_version then
    raise exception 'Request was modified by another reviewer (expected version %, current version %). Reload and retry.',
      p_expected_version, req_rec.version
      using errcode = '40001';
  end if;

  if norm_decision = 'under_review' and req_rec.status <> 'submitted' then
    raise exception 'Only submitted requests can be moved to under_review'
      using errcode = '22023';
  end if;

  if norm_decision in ('approved', 'rejected')
     and req_rec.status not in ('submitted', 'under_review') then
    raise exception 'Only active requests (submitted or under_review) can be decided'
      using errcode = '22023';
  end if;

  if norm_decision = 'rejected' and (clean_notes is null or char_length(clean_notes) < 5) then
    raise exception 'Review notes of at least 5 characters are required when rejecting a request'
      using errcode = '22023';
  end if;

  select *
  into proj_rec
  from public.projects p
  where p.id = req_rec.project_id
  for share;

  if not found then
    raise exception 'Project not found' using errcode = '22023';
  end if;

  if norm_decision = 'approved' then
    if proj_rec.status not in ('planning', 'active') then
      raise exception 'Cannot approve participation into a project with status %', proj_rec.status
        using errcode = '22023';
    end if;

    if not exists (
      select 1
      from auth.users u
      join public.profiles pr on pr.id = u.id
      where u.id = req_rec.user_id
        and u.email_confirmed_at is not null
        and pr.account_status = 'active'
    ) then
      raise exception 'Applicant account is no longer active or verified'
        using errcode = '22023';
    end if;

    resolved_role := lower(btrim(coalesce(p_assigned_role, req_rec.desired_role, 'contributor'), E' \t\r\n\f\v'));
    if resolved_role not in ('contributor', 'maintainer') then
      raise exception 'Assigned role must be contributor or maintainer'
        using errcode = '22023';
    end if;

    if resolved_role = 'maintainer'
       and not public.can_assign_project_maintainer_role(req_rec.project_id) then
      raise exception 'Only project leads or project managers can approve a maintainer role'
        using errcode = '42501';
    end if;

    -- Prevent an older participation request from overwriting or demoting an already-active member's role
    perform 1
    from public.project_members pm
    where pm.project_id = req_rec.project_id
      and pm.user_id = req_rec.user_id
      and pm.status = 'active'
    for update;

    if found then
      raise exception 'Applicant is already an active member of this project; manage team roles directly instead'
        using errcode = '23505';
    end if;

    -- Atomically create or reactivate project_members record (defensively preserving active roles)
    insert into public.project_members as pm (project_id, user_id, role, status, joined_at)
    values (req_rec.project_id, req_rec.user_id, resolved_role, 'active', now())
    on conflict (project_id, user_id) do update
      set status = 'active',
          role = case
            when pm.status = 'active' then pm.role
            else excluded.role
          end,
          joined_at = case
            when pm.status = 'active' then pm.joined_at
            else now()
          end;

    update public.project_participation_requests r
    set status = 'approved',
        reviewer_id = actor_id,
        review_notes = clean_notes,
        assigned_role = resolved_role,
        reviewed_at = now(),
        version = r.version + 1
    where r.id = req_rec.id
    returning * into updated_rec;

  elsif norm_decision = 'rejected' then
    update public.project_participation_requests r
    set status = 'rejected',
        reviewer_id = actor_id,
        review_notes = clean_notes,
        reviewed_at = now(),
        version = r.version + 1
    where r.id = req_rec.id
    returning * into updated_rec;

  else
    update public.project_participation_requests r
    set status = 'under_review',
        reviewer_id = actor_id,
        review_notes = coalesce(clean_notes, r.review_notes),
        version = r.version + 1
    where r.id = req_rec.id
    returning * into updated_rec;
  end if;

  insert into public.project_participation_request_history (
    request_id,
    project_id,
    actor_id,
    from_status,
    to_status,
    note
  ) values (
    req_rec.id,
    req_rec.project_id,
    actor_id,
    req_rec.status,
    norm_decision,
    case
      when norm_decision = 'approved' then
        coalesce(clean_notes, 'Approved as ' || resolved_role)
      when norm_decision = 'rejected' then
        clean_notes
      else
        coalesce(clean_notes, 'Marked under review')
    end
  );

  insert into public.audit_logs (actor_id, action, target_type, target_id, metadata)
  values (
    actor_id,
    'project_participation_request.' || norm_decision,
    'project_participation_request',
    req_rec.id::text,
    jsonb_build_object(
      'project_id', req_rec.project_id,
      'project_slug', proj_rec.slug,
      'applicant_id', req_rec.user_id,
      'from_status', req_rec.status,
      'to_status', norm_decision,
      'assigned_role', resolved_role
    )
  );

  -- Preference-aware notification to applicant
  if norm_decision = 'approved' then
    perform public.internal_notify_project_participation(
      req_rec.user_id,
      'Project participation approved',
      format('You have been added to %s as a %s. Open the workspace to start collaborating.', proj_rec.title, resolved_role),
      '/dashboard/projects/' || req_rec.project_id::text || '/tasks'
    );
  elsif norm_decision = 'rejected' then
    perform public.internal_notify_project_participation(
      req_rec.user_id,
      'Project participation request update',
      format('Your request to join %s was not approved at this time. Review notes are available in My Projects.', proj_rec.title),
      '/dashboard/projects'
    );
  else
    perform public.internal_notify_project_participation(
      req_rec.user_id,
      'Participation request under review',
      format('A maintainer is now reviewing your request to join %s.', proj_rec.title),
      '/dashboard/projects'
    );
  end if;

  return updated_rec;
end;
$$;

revoke all on function public.review_project_participation_request(uuid, text, integer, text, text) from public, anon;
grant execute on function public.review_project_participation_request(uuid, text, integer, text, text) to authenticated;

-- 4d. List participation requests for a project's review queue (MFA-enforced, paginated)
create or replace function public.list_project_participation_requests_for_review(
  p_project_id uuid,
  p_status text default null,
  p_limit integer default 25,
  p_offset integer default 0
)
returns table (
  id uuid,
  project_id uuid,
  user_id uuid,
  applicant_display_name text,
  applicant_github_username text,
  status text,
  desired_role text,
  assigned_role text,
  motivation text,
  skills text[],
  availability text,
  portfolio_url text,
  reviewer_id uuid,
  reviewer_display_name text,
  review_notes text,
  reviewed_at timestamptz,
  withdrawn_at timestamptz,
  version integer,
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
  safe_limit integer := greatest(1, least(coalesce(p_limit, 25), 100));
  safe_offset integer := greatest(0, coalesce(p_offset, 0));
  norm_status text := nullif(lower(btrim(coalesce(p_status, ''), E' \t\r\n\f\v')), '');
begin
  if not public.can_review_project_participation(p_project_id) then
    raise exception 'Project lead, maintainer, or project manager permission with MFA is required'
      using errcode = '42501';
  end if;

  if norm_status is not null
     and norm_status not in ('submitted', 'under_review', 'approved', 'rejected', 'withdrawn') then
    raise exception 'Invalid status filter' using errcode = '22023';
  end if;

  return query
  select
    r.id,
    r.project_id,
    r.user_id,
    coalesce(nullif(btrim(ap.display_name), ''), 'Contributor') as applicant_display_name,
    gh.username as applicant_github_username,
    r.status,
    r.desired_role,
    r.assigned_role,
    r.motivation,
    r.skills,
    r.availability,
    r.portfolio_url,
    r.reviewer_id,
    coalesce(nullif(btrim(rp.display_name), ''), case when r.reviewer_id is null then null else 'Reviewer' end) as reviewer_display_name,
    r.review_notes,
    r.reviewed_at,
    r.withdrawn_at,
    r.version,
    r.created_at,
    r.updated_at,
    count(*) over () as total_count
  from public.project_participation_requests r
  left join public.profiles ap on ap.id = r.user_id
  left join public.github_accounts gh
    on gh.user_id = r.user_id
   and gh.disconnected_at is null
  left join public.profiles rp on rp.id = r.reviewer_id
  where r.project_id = p_project_id
    and (norm_status is null or r.status = norm_status)
  order by
    case r.status
      when 'submitted' then 1
      when 'under_review' then 2
      when 'approved' then 3
      when 'rejected' then 4
      else 5
    end,
    r.created_at desc
  limit safe_limit
  offset safe_offset;
end;
$$;

revoke all on function public.list_project_participation_requests_for_review(uuid, text, integer, integer) from public, anon;
grant execute on function public.list_project_participation_requests_for_review(uuid, text, integer, integer) to authenticated;

-- 4e. List current user's own participation requests with project metadata
create or replace function public.list_my_project_participation_requests()
returns table (
  id uuid,
  project_id uuid,
  project_slug text,
  project_title text,
  project_status text,
  status text,
  desired_role text,
  assigned_role text,
  motivation text,
  skills text[],
  availability text,
  portfolio_url text,
  reviewer_display_name text,
  review_notes text,
  reviewed_at timestamptz,
  withdrawn_at timestamptz,
  version integer,
  created_at timestamptz,
  updated_at timestamptz
)
language sql
stable
security definer
set search_path = ''
as $$
  select
    r.id,
    r.project_id,
    p.slug as project_slug,
    p.title as project_title,
    p.status as project_status,
    r.status,
    r.desired_role,
    r.assigned_role,
    r.motivation,
    r.skills,
    r.availability,
    r.portfolio_url,
    coalesce(nullif(btrim(rp.display_name), ''), case when r.reviewer_id is null then null else 'Project reviewer' end) as reviewer_display_name,
    r.review_notes,
    r.reviewed_at,
    r.withdrawn_at,
    r.version,
    r.created_at,
    r.updated_at
  from public.project_participation_requests r
  join public.projects p on p.id = r.project_id
  left join public.profiles rp on rp.id = r.reviewer_id
  where r.user_id = (select auth.uid())
  order by r.created_at desc;
$$;

revoke all on function public.list_my_project_participation_requests() from public, anon;
grant execute on function public.list_my_project_participation_requests() to authenticated;

-- 4f. List projects where current user holds a reviewer role along with active pending counts
-- (counts only; does NOT expose private applicant details prior to AAL2 MFA verification)
create or replace function public.list_my_reviewable_participation_projects()
returns table (
  project_id uuid,
  project_slug text,
  project_title text,
  project_status text,
  pending_count bigint
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  actor_id uuid := (select auth.uid());
  has_global_project_manage boolean := false;
begin
  if auth.role() <> 'authenticated' or actor_id is null then
    return;
  end if;

  if not exists (
    select 1
    from auth.users u
    join public.profiles pr on pr.id = u.id
    where u.id = actor_id
      and u.email_confirmed_at is not null
      and pr.account_status = 'active'
  ) then
    return;
  end if;

  select (
    exists (
      select 1
      from public.leadership_assignments la
      join public.role_permissions rp on rp.role_id = la.role_id
      join public.permissions perm on perm.id = rp.permission_id
      where la.user_id = actor_id
        and la.revoked_at is null
        and perm.key = 'projects.manage'
    )
    or exists (
      select 1
      from public.user_permissions up
      join public.permissions perm on perm.id = up.permission_id
      where up.user_id = actor_id
        and up.revoked_at is null
        and up.effect = 'grant'
        and perm.key = 'projects.manage'
    )
  )
  and not exists (
    select 1
    from public.user_permissions up
    join public.permissions perm on perm.id = up.permission_id
    where up.user_id = actor_id
      and up.revoked_at is null
      and up.effect = 'deny'
      and perm.key = 'projects.manage'
  )
  into has_global_project_manage;

  return query
  select
    p.id as project_id,
    p.slug as project_slug,
    p.title as project_title,
    p.status as project_status,
    count(r.id) filter (where r.status in ('submitted', 'under_review')) as pending_count
  from public.projects p
  left join public.project_participation_requests r on r.project_id = p.id
  where (
    has_global_project_manage
    or exists (
      select 1
      from public.project_members pm
      where pm.project_id = p.id
        and pm.user_id = actor_id
        and pm.status = 'active'
        and pm.role in ('lead', 'maintainer')
    )
  )
  group by p.id, p.slug, p.title, p.status
  having count(r.id) > 0
     or exists (
       select 1
       from public.project_members pm2
       where pm2.project_id = p.id
         and pm2.user_id = actor_id
         and pm2.status = 'active'
         and pm2.role in ('lead', 'maintainer')
     )
  order by pending_count desc, p.title asc;
end;
$$;

revoke all on function public.list_my_reviewable_participation_projects() from public, anon;
grant execute on function public.list_my_reviewable_participation_projects() to authenticated;

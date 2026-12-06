-- Project participation reviewer notices can contain applicant names and
-- project details. Recheck the same resource permission used by the review
-- RPC every time an existing notice is read, updated, or exported. Malformed
-- legacy destinations fail closed rather than exposing an unscoped notice.
create function public.can_read_participation_reviewer_notice(target_href text)
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((
    select public.can_review_project_participation(project.id)
    from public.projects project
    where target_href ~ '^/dashboard/projects/[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}/requests$'
      and project.id::text = lower(split_part(target_href, '/', 4))
  ), false);
$$;
revoke all on function public.can_read_participation_reviewer_notice(text) from public, anon;
grant execute on function public.can_read_participation_reviewer_notice(text) to authenticated;

create policy notification_participation_scope_read
on public.notifications as restrictive for select to authenticated
using (category <> 'projects' or title <> 'New project participation request'
  or public.can_read_participation_reviewer_notice(href));
create policy notification_participation_scope_update
on public.notifications as restrictive for update to authenticated
using (category <> 'projects' or title <> 'New project participation request'
  or public.can_read_participation_reviewer_notice(href))
with check (category <> 'projects' or title <> 'New project participation request'
  or public.can_read_participation_reviewer_notice(href));

-- Mark only audited reviewer notices; unaudited personal notices remain unset.
update public.notifications set priority = 'important'
where category = 'projects' and title = 'New project participation request'
  and href ~ '^/dashboard/projects/[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}/requests$'
  and priority is null;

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

  if p_title = 'New project participation request' and (p_href is null or p_href !~ '^/dashboard/projects/[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}/requests$') then
    raise exception 'Invalid participation reviewer notification destination' using errcode = '22023';
  end if;
  if coalesce(in_app_allowed, true) then
    insert into public.notifications (user_id, category, title, body, href, priority)
    values (
      p_user_id,
      'projects',
      left(btrim(coalesce(p_title, 'Project update')), 200),
      left(btrim(coalesce(p_body, '')), 1000),
      p_href,
      case when p_title = 'New project participation request' then 'important' else null end
    );
  end if;
end;
$$;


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
    join auth.users reviewer_account on reviewer_account.id = pm.user_id
    where reviewer_account.email_confirmed_at is not null
      and pm.project_id = proj_rec.id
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
      from (select distinct user_id from public.leadership_assignments where revoked_at is null and user_id is not null) mgr
      join public.profiles pr on pr.id = mgr.user_id
      join auth.users account on account.id = mgr.user_id
      where mgr.user_id <> actor_id
        and pr.account_status = 'active'
        and account.email_confirmed_at is not null
        and exists (
          select 1 from public.roles role_row
          join public.role_permissions rp on rp.role_id = role_row.id
          join public.permissions permission on permission.id = rp.permission_id
          where role_row.key = public.rbac_github_eligible_role(mgr.user_id)
            and permission.key = 'projects.manage'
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


-- The existing export is SECURITY DEFINER and must explicitly apply the same
-- resource check as inbox RLS before returning any notification payload.
create or replace function public.export_my_personal_data()
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  actor_id uuid := (select auth.uid());
  result jsonb;
  visible_notifications jsonb;
  outreach jsonb;
begin
  -- The internal function performs the existing authentication, verified
  -- account, MFA and audit checks. Never return its unfiltered notifications.
  result := public.export_my_personal_data_unscoped_internal();

  select coalesce(jsonb_agg(jsonb_build_object(
    'id', n.id, 'category', n.category, 'priority', n.priority,
    'title', n.title, 'body', n.body, 'href', n.href,
    'created_at', n.created_at, 'read_at', n.read_at
  ) order by n.created_at desc, n.id desc), '[]'::jsonb)
  into visible_notifications
  from (
    select id, category, priority, title, body, href, created_at, read_at
    from public.notifications
    where user_id = actor_id
      and (required_permission is null or public.has_permission(required_permission))
      and (required_role is null or (public.current_platform_role() = required_role and public.has_permission('admin.access')))
      and (category <> 'projects' or title <> 'New project participation request' or public.can_read_participation_reviewer_notice(href))
    order by created_at desc, id desc
    limit 500
  ) n;

  select jsonb_build_object(
    'saved', true,
    'public_events', c.public_events,
    'public_announcements', c.public_announcements,
    'membership_opportunities', c.membership_opportunities,
    'updated_at', c.updated_at
  ) into outreach from public.notification_outreach_consent c where c.user_id = actor_id;
  outreach := coalesce(outreach, jsonb_build_object(
    'saved', false, 'public_events', false, 'public_announcements', false,
    'membership_opportunities', false, 'updated_at', null
  ));

  result := jsonb_set(result, '{notifications}', visible_notifications, true);
  return jsonb_set(result, '{notification_outreach_consent}', outreach, true);
end;
$$;

-- Alumni privileges (Issue #18 PR-B)
-- ---------------------------------------------------------------------------
-- 1. is_alumni_member(uuid): session-bound alumni status helper mirroring
--    is_active_member (see 20261204000003_privacy_rights_and_requests.sql).
-- 2. community_channels.visibility gains 'alumni': readable/postable by alumni
--    (plus community moderators with MFA), invisible to everyone else.
-- 3. events.eligibility gains 'alumni': registerable by alumni only.
-- 4. list_alumni_directory(): dedicated alumni directory view (alumni rows
--    only) with membership_ended_at, beyond the existing badge filter.
-- 5. list_community_activity_feed(): alumni-channel posts reach alumni viewers.
-- Per-status privilege restrictions are documented in docs/MEMBERSHIP_PRIVILEGES.md
-- per PRD §15.3: alumni keep profile/contributions/certificates/designations,
-- lose student-only and administrative privileges unless separately authorized,
-- and never receive leadership or administrative permissions automatically.

-- =====================================================================
-- 1. Alumni membership helper
-- =====================================================================
create or replace function public.is_alumni_member(target_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.memberships m
    join public.profiles p on p.id = m.user_id
    where target_user_id = (select auth.uid())
      and m.user_id = target_user_id
      and p.account_status not in ('suspended', 'deleted')
      and m.status = 'alumni'
  );
$$;

revoke execute on function public.is_alumni_member(uuid) from public;
grant execute on function public.is_alumni_member(uuid) to anon, authenticated;

-- =====================================================================
-- 2. Alumni channel visibility
-- =====================================================================
alter table public.community_channels
  drop constraint if exists community_channels_visibility_check;
alter table public.community_channels
  add constraint community_channels_visibility_check
  check (visibility in ('public', 'registered', 'members', 'alumni'));

create or replace function public.can_read_community_channel(
  p_visibility text,
  p_is_archived boolean
)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select
    public.can_moderate_community_mfa()
    or (
      not coalesce(p_is_archived, false)
      and (
        p_visibility = 'public'
        or (
          p_visibility = 'registered'
          and auth.role() = 'authenticated'
          and (select auth.uid()) is not null
        )
        or (
          p_visibility = 'members'
          and auth.role() = 'authenticated'
          and public.is_active_member((select auth.uid()))
        )
        or (
          p_visibility = 'alumni'
          and auth.role() = 'authenticated'
          and public.is_alumni_member((select auth.uid()))
        )
      )
    );
$$;

revoke all on function public.can_read_community_channel(text, boolean) from public;
grant execute on function public.can_read_community_channel(text, boolean) to anon, authenticated;

create or replace function public.can_post_in_community_channel(p_channel_id uuid)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  actor_id uuid := (select auth.uid());
  ch public.community_channels%rowtype;
begin
  if auth.role() is distinct from 'authenticated' or actor_id is null then
    return false;
  end if;

  if not exists (
    select 1
    from auth.users u
    join public.profiles pr on pr.id = u.id
    where u.id = actor_id
      and u.email_confirmed_at is not null
      and pr.account_status = 'active'
  ) then
    return false;
  end if;

  select * into ch from public.community_channels where id = p_channel_id;
  if not found or ch.is_archived then
    return false;
  end if;

  if ch.is_locked and not public.can_moderate_community_mfa() then
    return false;
  end if;

  if exists (
    select 1
    from public.community_user_restrictions r
    where r.user_id = actor_id
      and r.restriction_type = 'mute'
      and r.status = 'active'
      and r.expires_at > now()
  ) then
    return false;
  end if;

  if ch.visibility = 'members' then
    return public.is_active_member(actor_id) or public.can_moderate_community_mfa();
  end if;

  if ch.visibility = 'alumni' then
    return public.is_alumni_member(actor_id) or public.can_moderate_community_mfa();
  end if;

  return true;
end;
$$;

revoke all on function public.can_post_in_community_channel(uuid) from public;
grant execute on function public.can_post_in_community_channel(uuid) to authenticated;

create or replace function public.upsert_community_channel(
  p_channel_id uuid,
  p_slug text,
  p_title text,
  p_description text,
  p_visibility text,
  p_channel_kind text,
  p_edit_window_minutes integer,
  p_is_locked boolean,
  p_is_archived boolean,
  p_display_order integer default 0
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor_id uuid := (select auth.uid());
  normalized_slug text := lower(btrim(coalesce(p_slug, '')));
  normalized_title text := btrim(coalesce(p_title, ''));
  policy_json jsonb := public.internal_get_system_setting('community.edit_window_policy');
  default_edit_window integer := coalesce(nullif((policy_json ->> 'default_minutes')::integer, 0), 30);
  resolved_edit_window integer := coalesce(p_edit_window_minutes, default_edit_window);
  result_id uuid;
begin
  if not public.can_moderate_community_mfa() then
    raise exception 'Verified community moderation permission with MFA is required'
      using errcode = '42501';
  end if;

  if normalized_slug !~ '^[a-z0-9]+(-[a-z0-9]+)*$' or char_length(normalized_slug) > 60 then
    raise exception 'Channel slug must be lowercase alphanumeric with hyphens' using errcode = '22023';
  end if;
  if normalized_slug in ('appeals', 'new', 'admin') then
    raise exception 'That channel slug is reserved' using errcode = '22023';
  end if;
  if char_length(normalized_title) not between 1 and 80 then
    raise exception 'Channel title must be between 1 and 80 characters' using errcode = '22023';
  end if;
  if p_visibility not in ('public', 'registered', 'members', 'alumni') then
    raise exception 'Invalid channel visibility' using errcode = '22023';
  end if;
  if p_channel_kind not in ('discussion', 'qa') then
    raise exception 'Invalid channel kind' using errcode = '22023';
  end if;
  if resolved_edit_window not between 5 and 10080 then
    raise exception 'Edit window must be between 5 and 10,080 minutes' using errcode = '22023';
  end if;

  if p_channel_id is null then
    insert into public.community_channels (
      slug, title, description, visibility, channel_kind,
      edit_window_minutes, is_locked, is_archived, display_order, created_by
    ) values (
      normalized_slug,
      normalized_title,
      left(btrim(coalesce(p_description, '')), 500),
      p_visibility,
      p_channel_kind,
      resolved_edit_window,
      coalesce(p_is_locked, false),
      coalesce(p_is_archived, false),
      greatest(coalesce(p_display_order, 0), 0),
      actor_id
    )
    returning id into result_id;
  else
    update public.community_channels
    set slug = normalized_slug,
        title = normalized_title,
        description = left(btrim(coalesce(p_description, '')), 500),
        visibility = p_visibility,
        channel_kind = p_channel_kind,
        edit_window_minutes = resolved_edit_window,
        is_locked = coalesce(p_is_locked, false),
        is_archived = coalesce(p_is_archived, false),
        display_order = greatest(coalesce(p_display_order, 0), 0)
    where id = p_channel_id
    returning id into result_id;

    if result_id is null then
      raise exception 'Community channel not found' using errcode = '22023';
    end if;
  end if;

  insert into public.audit_logs (actor_id, action, target_type, target_id, metadata)
  values (
    actor_id,
    case when p_channel_id is null then 'community_channel.created' else 'community_channel.updated' end,
    'community_channel',
    result_id::text,
    jsonb_build_object(
      'slug', normalized_slug,
      'visibility', p_visibility,
      'channel_kind', p_channel_kind,
      'edit_window_minutes', resolved_edit_window,
      'is_locked', coalesce(p_is_locked, false),
      'is_archived', coalesce(p_is_archived, false)
    )
  );

  return result_id;
end;
$$;

revoke all on function public.upsert_community_channel(uuid, text, text, text, text, text, integer, boolean, boolean, integer) from public, anon;
grant execute on function public.upsert_community_channel(uuid, text, text, text, text, text, integer, boolean, boolean, integer) to authenticated;

-- =====================================================================
-- 3. Alumni event eligibility
-- =====================================================================
alter table public.events
  drop constraint if exists events_eligibility_check;
alter table public.events
  add constraint events_eligibility_check
  check (eligibility in ('public', 'members', 'alumni'));

create or replace function public.register_for_event(target_event_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  target_event public.events%rowtype;
  registration_id uuid;
  existing_status text;
  seat_count integer;
  next_status text;
begin
  if auth.role() is distinct from 'authenticated' or (select auth.uid()) is null then
    raise exception 'Sign in to register for this event'
      using errcode = '42501';
  end if;

  if not exists (
    select 1
    from auth.users u
    where u.id = (select auth.uid())
      and u.email_confirmed_at is not null
  ) then
    raise exception 'Verify your email address before registering'
      using errcode = '42501';
  end if;

  -- Anonymized and deletion-pending accounts must not create new registration
  -- records. Serialize with deletion and recheck the status after any wait.
  perform 1 from public.profiles p where p.id = (select auth.uid())
    and p.account_status not in ('deletion_pending', 'deleted') for share;
  if not found then
    raise exception 'Account is not available for registration' using errcode = '42501';
  end if;

  select *
  into target_event
  from public.events e
  where e.id = target_event_id
    and e.status = 'published'
  for update;

  if not found then
    raise exception 'This event is not available for registration'
      using errcode = '22023';
  end if;

  if target_event.starts_at <= now()
     or target_event.registration_opens_at > now()
     or (target_event.registration_closes_at is not null and target_event.registration_closes_at <= now()) then
    raise exception 'Registration for this event is closed'
      using errcode = '22023';
  end if;

  if target_event.eligibility = 'members'
     and not public.is_active_member((select auth.uid())) then
    raise exception 'This event is open to active club members only'
      using errcode = '42501';
  end if;

  if target_event.eligibility = 'alumni'
     and not public.is_alumni_member((select auth.uid())) then
    raise exception 'This event is open to alumni only'
      using errcode = '42501';
  end if;

  select r.id, r.status
  into registration_id, existing_status
  from public.event_registrations r
  where r.event_id = target_event.id
    and r.user_id = (select auth.uid())
  for update;

  if found and existing_status not in ('cancelled', 'rejected') then
    return registration_id;
  end if;

  select count(*)::integer
  into seat_count
  from public.event_registrations r
  where r.event_id = target_event.id
    and r.status in ('registered', 'pending_approval', 'approved', 'attended', 'absent');

  if target_event.capacity is not null and seat_count >= target_event.capacity then
    if not target_event.waitlist_enabled then
      raise exception 'This event has reached its registration capacity'
        using errcode = '22023';
    end if;
    next_status := 'waitlisted';
  elsif target_event.approval_required then
    next_status := 'pending_approval';
  else
    next_status := 'registered';
  end if;

  if registration_id is not null then
    update public.event_registrations
    set status = next_status,
        registered_at = now(),
        reviewed_by = null,
        reviewed_at = null
    where id = registration_id;
    return registration_id;
  end if;

  insert into public.event_registrations (event_id, user_id, status)
  values (target_event.id, (select auth.uid()), next_status)
  returning id into registration_id;

  return registration_id;
end;
$$;

revoke all on function public.register_for_event(uuid) from public;
grant execute on function public.register_for_event(uuid) to authenticated;

-- =====================================================================
-- 4. Alumni directory view (alumni rows only, with membership_ended_at)
-- =====================================================================
create or replace function public.list_alumni_directory(
  p_query text default null,
  p_skill text default null,
  p_limit integer default 24,
  p_offset integer default 0
)
returns table (
  user_id uuid,
  display_name text,
  username text,
  bio text,
  avatar_url text,
  skills text[],
  effective_visibility text,
  is_github_verified boolean,
  github_username text,
  leadership_role_name text,
  membership_ended_at timestamptz,
  joined_at timestamptz,
  total_count bigint
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  viewer_in_community boolean := false;
  norm_query text := nullif(btrim(coalesce(p_query, ''), E' \t\r\n\f\v'), '');
  norm_skill text := nullif(btrim(coalesce(p_skill, ''), E' \t\r\n\f\v'), '');
  escaped_query text;
  safe_limit integer := least(50, greatest(1, coalesce(p_limit, 24)));
  safe_offset integer := greatest(0, coalesce(p_offset, 0));
begin
  if norm_query is not null and char_length(norm_query) > 100 then
    norm_query := left(norm_query, 100);
  end if;

  if norm_query is not null then
    escaped_query := '%' || replace(replace(replace(norm_query, '\', '\\'), '%', '\%'), '_', '\_') || '%';
  end if;

  if norm_skill is not null and char_length(norm_skill) > 60 then
    norm_skill := left(norm_skill, 60);
  end if;

  viewer_in_community :=
    public.internal_is_verified_active_viewer()
    and (
      public.is_active_member((select auth.uid()))
      or public.is_alumni_member((select auth.uid()))
    );

  return query
  with eligible_alumni as (
    select
      p.id as user_id,
      coalesce(nullif(btrim(p.display_name), ''), p.username, 'Contributor') as display_name,
      p.username,
      case
        when public.internal_is_profile_field_redacted(p.id, 'bio') then null
        else nullif(btrim(coalesce(p.bio, '')), '')
      end as bio,
      case
        when public.internal_is_profile_field_redacted(p.id, 'avatar') then null
        else p.avatar_url
      end as avatar_url,
      case
        when public.internal_is_profile_field_redacted(p.id, 'skills') then '{}'::text[]
        else coalesce(p.skills, '{}'::text[])
      end as skills,
      case
        when p.profile_visibility = 'public'
          and public.has_active_profile_visibility_limit(p.id, array['limit_to_members']::text[])
          then 'members'
        else p.profile_visibility
      end as effective_visibility,
      (gh.user_id is not null or p.github_verified_at is not null) as is_github_verified,
      gh.username as github_username,
      lr.role_name as leadership_role_name,
      coalesce(
        (
          select max(a.created_at)
          from public.audit_logs a
          where a.action = 'memberships.status_changed'
            and a.target_type = 'memberships'
            and a.target_id = m.id::text
            and (a.metadata ->> 'new_status') = 'alumni'
        ),
        m.updated_at
      ) as membership_ended_at,
      coalesce(m.started_at, p.created_at) as joined_at
    from public.memberships m
    join public.profiles p on p.id = m.user_id
    left join public.github_accounts gh
      on gh.user_id = p.id
      and gh.disconnected_at is null
    left join lateral (
      select r.name as role_name
      from public.leadership_assignments la
      join public.roles r on r.id = la.role_id
      where la.user_id = p.id
        and la.revoked_at is null
        and r.key <> 'member'
      order by la.assigned_at desc
      limit 1
    ) lr on true
    where m.status = 'alumni'
      and p.account_status = 'active'
      and p.profile_visibility in ('public', 'members')
      and not public.has_active_profile_visibility_limit(
        p.id,
        array['hide_profile', 'suppress_directory']::text[]
      )
      and (
        (
          p.profile_visibility = 'public'
          and not public.has_active_profile_visibility_limit(
            p.id,
            array['limit_to_members']::text[]
          )
        )
        or (
          viewer_in_community
          and p.profile_visibility in ('public', 'members')
        )
      )
  ),
  filtered as (
    select ea.*
    from eligible_alumni ea
    where (
      norm_skill is null
      or exists (
        select 1
        from unnest(ea.skills) as s(val)
        where lower(btrim(s.val)) = lower(norm_skill)
      )
    )
    and (
      escaped_query is null
      or ea.display_name ilike escaped_query escape '\'
      or coalesce(ea.username, '') ilike escaped_query escape '\'
      or coalesce(ea.bio, '') ilike escaped_query escape '\'
      or coalesce(ea.github_username, '') ilike escaped_query escape '\'
      or exists (
        select 1
        from unnest(ea.skills) as s(val)
        where s.val ilike escaped_query escape '\'
      )
    )
  )
  select
    f.user_id,
    f.display_name,
    f.username,
    f.bio,
    f.avatar_url,
    f.skills,
    f.effective_visibility,
    f.is_github_verified,
    f.github_username,
    f.leadership_role_name,
    f.membership_ended_at,
    f.joined_at,
    count(*) over () as total_count
  from filtered f
  order by lower(f.display_name) asc, f.user_id asc
  limit safe_limit
  offset safe_offset;
end;
$$;

revoke all on function public.list_alumni_directory(text, text, integer, integer) from public, anon;
grant execute on function public.list_alumni_directory(text, text, integer, integer) to authenticated;

-- =====================================================================
-- 5. Activity feed: alumni-channel posts reach alumni viewers
-- =====================================================================
create or replace function public.list_community_activity_feed(
  p_category text default 'all',
  p_limit integer default 20,
  p_offset integer default 0
)
returns table (
  item_id text,
  category text,
  visibility text,
  title text,
  summary text,
  href text,
  actor_user_id uuid,
  actor_display_name text,
  actor_username text,
  badge_label text,
  occurred_at timestamptz,
  total_count bigint
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  viewer_id uuid := (select auth.uid());
  viewer_is_registered boolean := false;
  viewer_is_active_member boolean := false;
  viewer_is_alumni boolean := false;
  norm_category text := lower(btrim(coalesce(p_category, 'all'), E' \t\r\n\f\v'));
  safe_limit integer := least(50, greatest(1, coalesce(p_limit, 20)));
  safe_offset integer := greatest(0, coalesce(p_offset, 0));
begin
  if norm_category not in ('all', 'discussions', 'collaboration', 'projects', 'milestones') then
    raise exception 'Invalid activity feed category filter' using errcode = '22023';
  end if;

  viewer_is_registered := public.internal_is_verified_active_viewer();
  viewer_is_active_member :=
    viewer_is_registered
    and public.is_active_member(viewer_id);
  viewer_is_alumni :=
    viewer_is_registered
    and public.is_alumni_member(viewer_id);

  return query
  with feed_items as (
    -- 1. Permitted community discussions (excluding collaboration channel)
    select
      'post:' || cp.id::text as item_id,
      'discussions'::text as category,
      ch.visibility as visibility,
      cp.title as title,
      left(btrim(regexp_replace(cp.body_markdown, E'[\\r\\n]+', ' ', 'g')), 220) as summary,
      '/community/' || ch.slug || '/' || cp.id::text as href,
      case
        when author_vis.can_expose then ap.id
        else null
      end as actor_user_id,
      case
        when author_vis.can_expose then coalesce(nullif(btrim(ap.display_name), ''), ap.username, 'Community member')
        else 'Community member'
      end as actor_display_name,
      case
        when author_vis.can_expose then ap.username
        else null
      end as actor_username,
      ch.title as badge_label,
      cp.created_at as occurred_at
    from public.community_posts cp
    join public.community_channels ch on ch.id = cp.channel_id
    left join public.profiles ap on ap.id = cp.author_id
    cross join lateral (
      select (
        ap.id is not null
        and ap.account_status = 'active'
        and not public.has_active_profile_visibility_limit(ap.id, array['hide_profile']::text[])
        and (
          (
            ap.profile_visibility = 'public'
            and not public.has_active_profile_visibility_limit(ap.id, array['limit_to_members']::text[])
          )
          or (
            viewer_is_active_member
            and ap.profile_visibility in ('public', 'members')
          )
        )
      ) as can_expose
    ) author_vis
    where norm_category in ('all', 'discussions')
      and ch.is_archived = false
      and ch.slug <> 'collaboration'
      and cp.moderation_status = 'visible'
      and (
        ch.visibility = 'public'
        or (ch.visibility = 'registered' and viewer_is_registered)
        or (ch.visibility = 'members' and viewer_is_active_member)
        or (ch.visibility = 'alumni' and viewer_is_alumni)
      )

    union all

    -- 2. Permitted collaboration requests (posts in collaboration channel)
    select
      'collab:' || cp.id::text as item_id,
      'collaboration'::text as category,
      ch.visibility as visibility,
      cp.title as title,
      left(btrim(regexp_replace(cp.body_markdown, E'[\\r\\n]+', ' ', 'g')), 220) as summary,
      '/community/' || ch.slug || '/' || cp.id::text as href,
      case
        when author_vis.can_expose then ap.id
        else null
      end as actor_user_id,
      case
        when author_vis.can_expose then coalesce(nullif(btrim(ap.display_name), ''), ap.username, 'Community member')
        else 'Community member'
      end as actor_display_name,
      case
        when author_vis.can_expose then ap.username
        else null
      end as actor_username,
      'Collaboration request'::text as badge_label,
      cp.created_at as occurred_at
    from public.community_posts cp
    join public.community_channels ch on ch.id = cp.channel_id
    left join public.profiles ap on ap.id = cp.author_id
    cross join lateral (
      select (
        ap.id is not null
        and ap.account_status = 'active'
        and not public.has_active_profile_visibility_limit(ap.id, array['hide_profile']::text[])
        and (
          (
            ap.profile_visibility = 'public'
            and not public.has_active_profile_visibility_limit(ap.id, array['limit_to_members']::text[])
          )
          or (
            viewer_is_active_member
            and ap.profile_visibility in ('public', 'members')
          )
        )
      ) as can_expose
    ) author_vis
    where norm_category in ('all', 'collaboration')
      and ch.is_archived = false
      and ch.slug = 'collaboration'
      and cp.moderation_status = 'visible'
      and (
        ch.visibility = 'public'
        or (ch.visibility = 'registered' and viewer_is_registered)
        or (ch.visibility = 'members' and viewer_is_active_member)
        or (ch.visibility = 'alumni' and viewer_is_alumni)
      )

    union all

    -- 3. Newly published / active projects respecting strict project visibility boundaries
    select
      'project:' || prj.id::text as item_id,
      'projects'::text as category,
      prj.visibility as visibility,
      prj.title as title,
      left(btrim(prj.summary), 220) as summary,
      '/projects/' || prj.slug as href,
      null::uuid as actor_user_id,
      null::text as actor_display_name,
      null::text as actor_username,
      initcap(replace(prj.status, '_', ' ')) as badge_label,
      prj.created_at as occurred_at
    from public.projects prj
    where norm_category in ('all', 'projects')
      and prj.status in ('planning', 'active', 'completed')
      and (
        prj.visibility = 'public'
        or (prj.visibility = 'registered' and viewer_is_registered)
        or (
          prj.visibility = 'members'
          and viewer_is_registered
          and public.is_project_member(prj.id)
        )
      )

    union all

    -- 4. Approved contributor milestones & achievements respecting profile + award visibility
    select
      'milestone:' || ua.id::text as item_id,
      'milestones'::text as category,
      case
        when ua.visibility = 'members'
          or ad.default_visibility = 'members'
          or pr.profile_visibility = 'members'
          or public.has_active_profile_visibility_limit(pr.id, array['limit_to_members']::text[])
          then 'members'
        else 'public'
      end as visibility,
      ad.title as title,
      left(btrim(ua.description), 220) as summary,
      '/contributors/' || pr.id::text as href,
      pr.id as actor_user_id,
      coalesce(nullif(btrim(pr.display_name), ''), pr.username, 'Contributor') as actor_display_name,
      pr.username as actor_username,
      initcap(ad.category) as badge_label,
      ua.awarded_at as occurred_at
    from public.user_achievements ua
    join public.achievement_definitions ad on ad.id = ua.achievement_id
    join public.profiles pr on pr.id = ua.user_id
    where norm_category in ('all', 'milestones')
      and ua.status = 'active'
      and ad.is_active = true
      and pr.account_status = 'active'
      and pr.profile_visibility in ('public', 'members')
      and ua.visibility in ('public', 'members')
      and ad.default_visibility in ('public', 'members')
      and not public.has_active_profile_visibility_limit(
        pr.id,
        array['hide_profile', 'suppress_directory']::text[]
      )
      and (
        (
          ua.visibility = 'public'
          and ad.default_visibility = 'public'
          and pr.profile_visibility = 'public'
          and not public.has_active_profile_visibility_limit(
            pr.id,
            array['limit_to_members']::text[]
          )
        )
        or (
          viewer_is_active_member
          and ua.visibility in ('public', 'members')
          and ad.default_visibility in ('public', 'members')
          and pr.profile_visibility in ('public', 'members')
        )
      )
  )
  select
    fi.item_id,
    fi.category,
    fi.visibility,
    fi.title,
    fi.summary,
    fi.href,
    fi.actor_user_id,
    fi.actor_display_name,
    fi.actor_username,
    fi.badge_label,
    fi.occurred_at,
    count(*) over () as total_count
  from feed_items fi
  order by fi.occurred_at desc, fi.item_id desc
  limit safe_limit
  offset safe_offset;
end;
$$;

revoke all on function public.list_community_activity_feed(text, integer, integer) from public;
grant execute on function public.list_community_activity_feed(text, integer, integer) to anon, authenticated;

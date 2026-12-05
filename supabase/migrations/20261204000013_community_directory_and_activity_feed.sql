-- Community Member Directory & Visibility-Aware Activity Feeds
-- Issue #80 (PRD sections 12.1, 13.1)
--
-- Features:
--   1. Seed default public 'collaboration' channel for collaboration requests & project ideas.
--   2. Support 'suppress_directory' in profile_visibility_restrictions & profile_moderation_actions
--      so directory listings strictly exclude accounts under active hide_profile or suppress_directory limits.
--   3. Visibility-aware Member Directory RPC (list_community_member_directory) + visible skills RPC
--      (list_community_directory_skills):
--      - Enforces anon / registered / active-member visibility boundaries.
--      - Excludes private profiles, non-active accounts (suspended/deleted/restricted/deletion_pending),
--        and accounts under active hide_profile or suppress_directory moderation limits.
--      - Enforces limit_to_members and redact_fields (never leaks redacted bio/skills/avatar via display or search).
--      - Never exposes email, phone, or attendance records.
--      - Supports filtering by skills, club badges (oss_member, alumni, github_verified), and search query.
--   4. Visibility-aware Community Activity Feed RPC (list_community_activity_feed):
--      - Aggregates permitted discussions, collaboration requests, newly published projects,
--        and approved milestones/achievements with pagination and category filters.
--      - Enforces anon / registered / active-member / project-team boundaries with zero private leaks.

-- =====================================================================
-- 1. Seed Collaboration Requests community channel
-- =====================================================================
insert into public.community_channels (
  slug, title, description, visibility, channel_kind, edit_window_minutes, display_order
) values (
  'collaboration',
  'Collaboration Requests',
  'Find teammates for open-source projects, hackathons, study sprints, and cross-project collaboration.',
  'public',
  'discussion',
  30,
  4
)
on conflict (slug) do nothing;

-- =====================================================================
-- 2. Extend profile moderation constraints to recognize 'suppress_directory'
-- =====================================================================
do $$
declare
  c_name text;
begin
  -- Update profile_moderation_actions.action_type check constraint
  for c_name in
    select con.conname
    from pg_constraint con
    join pg_class rel on rel.oid = con.conrelid
    join pg_namespace nsp on nsp.oid = rel.relnamespace
    where nsp.nspname = 'public'
      and rel.relname = 'profile_moderation_actions'
      and con.contype = 'c'
      and pg_get_constraintdef(con.oid) like '%hide_profile%'
  loop
    execute format('alter table public.profile_moderation_actions drop constraint %I', c_name);
  end loop;

  alter table public.profile_moderation_actions
    add constraint profile_moderation_actions_action_type_check
    check (
      action_type in (
        'warning',
        'redact_fields',
        'limit_to_members',
        'hide_profile',
        'suppress_directory',
        'lift_restriction'
      )
    );

  -- Update profile_visibility_restrictions.restriction_type check constraint
  for c_name in
    select con.conname
    from pg_constraint con
    join pg_class rel on rel.oid = con.conrelid
    join pg_namespace nsp on nsp.oid = rel.relnamespace
    where nsp.nspname = 'public'
      and rel.relname = 'profile_visibility_restrictions'
      and con.contype = 'c'
      and pg_get_constraintdef(con.oid) like '%hide_profile%'
  loop
    execute format('alter table public.profile_visibility_restrictions drop constraint %I', c_name);
  end loop;

  alter table public.profile_visibility_restrictions
    add constraint profile_visibility_restrictions_restriction_type_check
    check (
      restriction_type in (
        'redact_fields',
        'limit_to_members',
        'hide_profile',
        'suppress_directory'
      )
    );
end;
$$;

-- =====================================================================
-- 3. Internal viewer-tier helper (verified registered user vs active club member)
-- =====================================================================
create or replace function public.internal_is_verified_active_viewer()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select
    auth.role() = 'authenticated'
    and (select auth.uid()) is not null
    and exists (
      select 1
      from auth.users u
      join public.profiles p on p.id = u.id
      where u.id = (select auth.uid())
        and u.email_confirmed_at is not null
        and p.account_status = 'active'
    );
$$;

revoke all on function public.internal_is_verified_active_viewer() from public, anon, authenticated;

-- =====================================================================
-- 4. Visibility-Aware Community Member Directory RPC
-- =====================================================================
create or replace function public.list_community_member_directory(
  p_query text default null,
  p_skill text default null,
  p_badge text default 'all',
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
  is_oss_club_member boolean,
  is_alumni boolean,
  is_github_verified boolean,
  github_username text,
  leadership_role_name text,
  joined_at timestamptz,
  total_count bigint
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  viewer_is_active_member boolean := false;
  norm_query text := nullif(btrim(coalesce(p_query, ''), E' \t\r\n\f\v'), '');
  norm_skill text := nullif(btrim(coalesce(p_skill, ''), E' \t\r\n\f\v'), '');
  norm_badge text := lower(btrim(coalesce(p_badge, 'all'), E' \t\r\n\f\v'));
  escaped_query text;
  safe_limit integer := least(50, greatest(1, coalesce(p_limit, 24)));
  safe_offset integer := greatest(0, coalesce(p_offset, 0));
begin
  if norm_badge not in ('all', 'oss_member', 'alumni', 'github_verified') then
    raise exception 'Invalid member directory badge filter' using errcode = '22023';
  end if;

  if norm_query is not null and char_length(norm_query) > 100 then
    norm_query := left(norm_query, 100);
  end if;

  if norm_query is not null then
    escaped_query := '%' || replace(replace(replace(norm_query, '\', '\\'), '%', '\%'), '_', '\_') || '%';
  end if;

  if norm_skill is not null and char_length(norm_skill) > 60 then
    norm_skill := left(norm_skill, 60);
  end if;

  viewer_is_active_member :=
    public.internal_is_verified_active_viewer()
    and public.is_active_member((select auth.uid()));

  return query
  with eligible_profiles as (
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
      (
        m.user_id is not null
        and (
          (m.status = 'active' and coalesce(m.expires_at, 'infinity'::timestamptz) > now())
          or (m.status = 'expired' and m.grace_until > now())
        )
      ) as is_oss_club_member,
      (m.user_id is not null and m.status = 'alumni') as is_alumni,
      (gh.user_id is not null or p.github_verified_at is not null) as is_github_verified,
      gh.username as github_username,
      lr.role_name as leadership_role_name,
      p.created_at as joined_at
    from public.profiles p
    left join public.memberships m
      on m.user_id = p.id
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
    where p.account_status = 'active'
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
          viewer_is_active_member
          and p.profile_visibility in ('public', 'members')
        )
      )
  ),
  filtered as (
    select ep.*
    from eligible_profiles ep
    where (
      norm_badge = 'all'
      or (norm_badge = 'oss_member' and ep.is_oss_club_member)
      or (norm_badge = 'alumni' and ep.is_alumni)
      or (norm_badge = 'github_verified' and ep.is_github_verified)
    )
    and (
      norm_skill is null
      or exists (
        select 1
        from unnest(ep.skills) as s(val)
        where lower(btrim(s.val)) = lower(norm_skill)
      )
    )
    and (
      escaped_query is null
      or ep.display_name ilike escaped_query escape '\'
      or coalesce(ep.username, '') ilike escaped_query escape '\'
      or coalesce(ep.bio, '') ilike escaped_query escape '\'
      or coalesce(ep.github_username, '') ilike escaped_query escape '\'
      or exists (
        select 1
        from unnest(ep.skills) as s(val)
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
    f.is_oss_club_member,
    f.is_alumni,
    f.is_github_verified,
    f.github_username,
    f.leadership_role_name,
    f.joined_at,
    count(*) over () as total_count
  from filtered f
  order by
    (f.leadership_role_name is not null) desc,
    f.is_oss_club_member desc,
    f.is_github_verified desc,
    lower(f.display_name) asc,
    f.user_id asc
  limit safe_limit
  offset safe_offset;
end;
$$;

revoke all on function public.list_community_member_directory(text, text, text, integer, integer) from public;
grant execute on function public.list_community_member_directory(text, text, text, integer, integer) to anon, authenticated;

-- =====================================================================
-- 5. Visible Directory Skills Facet RPC (zero leak of private/redacted skills)
-- =====================================================================
create or replace function public.list_community_directory_skills(
  p_limit integer default 30
)
returns table (
  skill text,
  member_count bigint
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  viewer_is_active_member boolean := false;
  safe_limit integer := least(60, greatest(1, coalesce(p_limit, 30)));
begin
  viewer_is_active_member :=
    public.internal_is_verified_active_viewer()
    and public.is_active_member((select auth.uid()));

  return query
  with visible_skills as (
    select
      p.id as user_id,
      btrim(s.val) as clean_skill
    from public.profiles p
    cross join lateral unnest(coalesce(p.skills, '{}'::text[])) as s(val)
    where p.account_status = 'active'
      and p.profile_visibility in ('public', 'members')
      and not public.has_active_profile_visibility_limit(
        p.id,
        array['hide_profile', 'suppress_directory']::text[]
      )
      and not public.internal_is_profile_field_redacted(p.id, 'skills')
      and (
        (
          p.profile_visibility = 'public'
          and not public.has_active_profile_visibility_limit(
            p.id,
            array['limit_to_members']::text[]
          )
        )
        or (
          viewer_is_active_member
          and p.profile_visibility in ('public', 'members')
        )
      )
      and btrim(s.val) <> ''
  )
  select
    min(vs.clean_skill) as skill,
    count(distinct vs.user_id) as member_count
  from visible_skills vs
  group by lower(vs.clean_skill)
  order by count(distinct vs.user_id) desc, lower(min(vs.clean_skill)) asc
  limit safe_limit;
end;
$$;

revoke all on function public.list_community_directory_skills(integer) from public;
grant execute on function public.list_community_directory_skills(integer) to anon, authenticated;

-- =====================================================================
-- 6. Visibility-Aware Community Activity Feed RPC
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

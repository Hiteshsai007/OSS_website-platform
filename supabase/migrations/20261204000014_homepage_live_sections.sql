-- Homepage Live Sections & CMS Featured Events
-- Issue #81 (PRD section 6)
--
-- Features:
--   1. Strictly public, visibility- & moderation-aware RPCs for the homepage:
--      - list_homepage_public_announcements(p_limit): active published/due public announcements only.
--      - list_homepage_public_leaderboard(p_limit): top opted-in public contributors from latest published
--        all-time snapshot, enforcing live leaderboard_visible, profile_visibility = 'public',
--        account_status = 'active', and absence of active profile visibility limits.
--      - list_homepage_public_achievements(p_limit): recent active public achievement awards whose
--        definition & recipient profile are active, public, and free of visibility limits.
--   2. Extend save_homepage_content_version to validate optional featured_event_ids (array of <= 6 unique UUIDs)
--      while preserving full backwards compatibility with existing revisions.

-- =====================================================================
-- 1. Public Homepage Announcements RPC (strictly audience = 'public')
-- =====================================================================
create or replace function public.list_homepage_public_announcements(
  p_limit integer default 3
)
returns table (
  announcement_id uuid,
  title text,
  summary text,
  body text,
  pinned boolean,
  published_at timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  safe_limit integer := least(12, greatest(1, coalesce(p_limit, 3)));
begin
  return query
  select
    a.id as announcement_id,
    a.title,
    a.summary,
    a.body,
    a.pinned,
    coalesce(a.published_at, a.scheduled_at, a.created_at) as published_at
  from public.announcements a
  where a.audience = 'public'
    and public.can_view_announcement(a.audience, a.status, a.scheduled_at, a.expires_at)
  order by a.pinned desc, coalesce(a.published_at, a.scheduled_at, a.created_at) desc, a.id desc
  limit safe_limit;
end;
$$;

revoke all on function public.list_homepage_public_announcements(integer) from public;
grant execute on function public.list_homepage_public_announcements(integer) to anon, authenticated;

-- =====================================================================
-- 2. Public Homepage Leaderboard RPC (live opt-in & moderation checks)
-- =====================================================================
create or replace function public.list_homepage_public_leaderboard(
  p_limit integer default 5
)
returns table (
  snapshot_id uuid,
  period_label text,
  generated_at timestamptz,
  user_id uuid,
  public_rank integer,
  display_name text,
  username text,
  total_points integer,
  verified_activity_count integer,
  merged_pr_points integer,
  pr_review_points integer
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  safe_limit integer := least(20, greatest(1, coalesce(p_limit, 5)));
begin
  return query
  with latest_snapshot as (
    select ls.id, ls.period_label, ls.generated_at
    from public.leaderboard_snapshots ls
    where ls.period_type = 'all_time'
      and ls.status = 'published'
    order by ls.period_key desc, ls.generated_at desc
    limit 1
  ),
  eligible_entries as (
    select
      ls.id as snapshot_id,
      ls.period_label,
      ls.generated_at,
      lse.user_id,
      coalesce(nullif(btrim(pr.display_name), ''), pr.username, lse.display_name_snapshot, 'Contributor') as display_name,
      pr.username,
      lse.total_points,
      lse.verified_activity_count,
      lse.merged_pr_points,
      lse.pr_review_points,
      lse.rank as snapshot_rank
    from latest_snapshot ls
    join public.leaderboard_snapshot_entries lse on lse.snapshot_id = ls.id
    join public.profiles pr on pr.id = lse.user_id
    where lse.is_publicly_ranked = true
      and lse.entry_visibility = 'public'
      and lse.total_points > 0
      and pr.account_status = 'active'
      and pr.leaderboard_visible = true
      and pr.profile_visibility = 'public'
      and not public.has_active_profile_visibility_limit(
        pr.id,
        array['hide_profile', 'limit_to_members', 'suppress_directory']::text[]
      )
  )
  select
    ee.snapshot_id,
    ee.period_label,
    ee.generated_at,
    ee.user_id,
    dense_rank() over (
      order by ee.total_points desc, ee.verified_activity_count desc
    )::integer as public_rank,
    ee.display_name,
    ee.username,
    ee.total_points,
    ee.verified_activity_count,
    ee.merged_pr_points,
    ee.pr_review_points
  from eligible_entries ee
  order by
    ee.total_points desc,
    ee.verified_activity_count desc,
    ee.snapshot_rank asc nulls last,
    ee.user_id asc
  limit safe_limit;
end;
$$;

revoke all on function public.list_homepage_public_leaderboard(integer) from public;
grant execute on function public.list_homepage_public_leaderboard(integer) to anon, authenticated;

-- =====================================================================
-- 3. Public Homepage Achievements RPC (strict public & moderation checks)
-- =====================================================================
create or replace function public.list_homepage_public_achievements(
  p_limit integer default 6
)
returns table (
  award_id uuid,
  achievement_id uuid,
  achievement_title text,
  achievement_category text,
  badge_icon text,
  badge_tone text,
  award_source text,
  description text,
  awarded_at timestamptz,
  recipient_user_id uuid,
  recipient_display_name text,
  recipient_username text
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  safe_limit integer := least(20, greatest(1, coalesce(p_limit, 6)));
begin
  return query
  select
    ua.id as award_id,
    ad.id as achievement_id,
    ad.title as achievement_title,
    ad.category as achievement_category,
    ad.badge_icon,
    ad.badge_tone,
    ua.award_source,
    ua.description,
    ua.awarded_at,
    pr.id as recipient_user_id,
    coalesce(nullif(btrim(pr.display_name), ''), pr.username, 'Club Contributor') as recipient_display_name,
    pr.username as recipient_username
  from public.user_achievements ua
  join public.achievement_definitions ad on ad.id = ua.achievement_id
  join public.profiles pr on pr.id = ua.user_id
  where ua.status = 'active'
    and ua.visibility = 'public'
    and ad.is_active = true
    and ad.default_visibility = 'public'
    and pr.account_status = 'active'
    and pr.profile_visibility = 'public'
    and not public.has_active_profile_visibility_limit(
      pr.id,
      array['hide_profile', 'limit_to_members', 'suppress_directory']::text[]
    )
  order by ua.awarded_at desc, ua.id desc
  limit safe_limit;
end;
$$;

revoke all on function public.list_homepage_public_achievements(integer) from public;
grant execute on function public.list_homepage_public_achievements(integer) to anon, authenticated;

-- =====================================================================
-- 4. Validate optional featured_event_ids in save_homepage_content_version
-- =====================================================================
create or replace function public.save_homepage_content_version(
  target_content jsonb,
  target_mode text,
  target_scheduled_at timestamptz default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  next_revision integer;
  created_version_id uuid;
begin
  if auth.role() is distinct from 'authenticated'
     or (select auth.uid()) is null
     or not public.has_permission('content.manage') then
    raise exception 'Homepage content management permission is required'
      using errcode = '42501';
  end if;

  if target_mode is null or target_mode not in ('draft', 'publish', 'schedule') then
    raise exception 'Choose draft, publish, or schedule'
      using errcode = '22023';
  end if;

  if target_content is null
     or jsonb_typeof(target_content) is distinct from 'object'
     or not (target_content ?& array[
       'hero_title', 'hero_emphasis', 'hero_description',
       'hero_primary_label', 'hero_primary_href',
       'hero_secondary_label', 'hero_secondary_href',
       'hero_image_url', 'hero_image_alt',
       'projects_heading', 'projects_link_label', 'projects_link_href',
       'activity_heading', 'activity_description', 'activity_link_label', 'activity_link_href',
       'events_heading', 'events_link_label', 'events_link_href',
       'announcements_heading', 'announcements_description',
       'pathways_heading', 'pathways_description',
       'about_heading', 'about_description',
       'team_heading', 'team_description',
       'leaderboard_heading', 'leaderboard_description',
       'sponsors_heading', 'sponsors_description',
       'achievements_heading', 'achievements_description',
       'community_heading', 'community_description',
       'cta_heading', 'cta_description', 'cta_primary_label', 'cta_primary_href',
       'cta_secondary_label', 'cta_secondary_href', 'sections'
     ]) then
    raise exception 'Homepage content has an invalid shape'
      using errcode = '22023';
  end if;

  if jsonb_typeof(target_content -> 'sections') is distinct from 'array' then
    raise exception 'Homepage content has an invalid shape'
      using errcode = '22023';
  end if;
  if jsonb_array_length(target_content -> 'sections') <> 12 then
    raise exception 'Homepage content has an invalid shape'
      using errcode = '22023';
  end if;

  if exists (
    select 1
    from jsonb_array_elements(target_content -> 'sections') section
    where section ->> 'key' not in (
      'featured_projects', 'github_activity', 'upcoming_events',
      'announcements', 'pathways', 'about', 'team', 'leaderboard',
      'sponsors', 'achievements', 'community', 'cta'
    )
       or jsonb_typeof(section -> 'enabled') is distinct from 'boolean'
       or coalesce(section ->> 'order', '') !~ '^(1[0-2]|[1-9])$'
  )
  or (
    select count(distinct section ->> 'key')
    from jsonb_array_elements(target_content -> 'sections') section
  ) <> 12
  or (
    select count(distinct section ->> 'order')
    from jsonb_array_elements(target_content -> 'sections') section
  ) <> 12 then
    raise exception 'Homepage sections must have unique valid keys and order'
      using errcode = '22023';
  end if;

  if target_content ? 'featured_event_ids' then
    if jsonb_typeof(target_content -> 'featured_event_ids') is distinct from 'array'
       or jsonb_array_length(target_content -> 'featured_event_ids') > 6
       or exists (
         select 1
         from jsonb_array_elements(target_content -> 'featured_event_ids') elem
         where jsonb_typeof(elem) is distinct from 'string'
            or (elem #>> '{}') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
       )
       or (
         select count(distinct lower(elem #>> '{}'))
         from jsonb_array_elements(target_content -> 'featured_event_ids') elem
       ) <> jsonb_array_length(target_content -> 'featured_event_ids') then
      raise exception 'Featured events must be up to 6 unique valid event IDs'
        using errcode = '22023';
    end if;
  end if;

  if target_mode = 'schedule'
     and (target_scheduled_at is null
       or target_scheduled_at <= now()
       or target_scheduled_at > now() + interval '365 days') then
    raise exception 'Choose a future schedule time within one year'
      using errcode = '22023';
  end if;
  if target_mode <> 'schedule' and target_scheduled_at is not null then
    raise exception 'A schedule time is only valid when scheduling content'
      using errcode = '22023';
  end if;

  perform pg_advisory_xact_lock(hashtext('homepage-content-revisions')::bigint);
  select coalesce(max(v.revision), 0) + 1
    into next_revision
  from public.homepage_content_versions v;

  insert into public.homepage_content_versions (
    revision, content, status, scheduled_at, published_at, created_by
  ) values (
    next_revision,
    target_content,
    case target_mode
      when 'publish' then 'published'
      when 'schedule' then 'scheduled'
      else 'draft'
    end,
    case when target_mode = 'schedule' then target_scheduled_at else null end,
    case when target_mode = 'publish' then now() else null end,
    (select auth.uid())
  )
  returning id into created_version_id;

  return created_version_id;
end;
$$;

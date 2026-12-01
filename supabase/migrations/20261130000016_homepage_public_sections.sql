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

insert into public.permissions (key, description)
values ('content.manage', 'Manage published homepage content and revisions')
on conflict (key) do nothing;

insert into public.role_permissions (role_id, permission_id)
select r.id, p.id
from public.roles r
cross join public.permissions p
where r.key in ('president', 'vice_president', 'secretary', 'joint_secretary')
  and p.key = 'content.manage'
on conflict do nothing;

create table public.homepage_content_versions (
  id uuid primary key default gen_random_uuid(),
  revision integer not null unique check (revision > 0),
  content jsonb not null check (jsonb_typeof(content) = 'object'),
  status text not null check (status in ('draft', 'scheduled', 'published')),
  scheduled_at timestamptz,
  published_at timestamptz,
  created_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  constraint homepage_content_versions_status_dates_check check (
    (status = 'draft' and scheduled_at is null and published_at is null)
    or (status = 'scheduled' and scheduled_at is not null and published_at is null)
    or (status = 'published' and scheduled_at is null and published_at is not null)
  )
);

create index homepage_content_versions_public_idx
  on public.homepage_content_versions (status, scheduled_at, published_at, revision desc);

alter table public.homepage_content_versions enable row level security;
revoke all on public.homepage_content_versions from public, anon, authenticated;

create trigger homepage_content_versions_audit
after insert on public.homepage_content_versions
for each row execute function public.record_security_audit();

create or replace function public.get_public_homepage_content()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select v.content
  from public.homepage_content_versions v
  where (v.status = 'published' and v.published_at <= now())
     or (v.status = 'scheduled' and v.scheduled_at <= now())
  order by coalesce(v.scheduled_at, v.published_at) desc, v.revision desc
  limit 1
$$;

create or replace function public.list_homepage_content_versions()
returns table (
  id uuid,
  revision integer,
  status text,
  scheduled_at timestamptz,
  published_at timestamptz,
  created_at timestamptz
)
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.role() is distinct from 'authenticated'
     or (select auth.uid()) is null
     or not public.has_permission('content.manage') then
    raise exception 'Homepage content management permission is required'
      using errcode = '42501';
  end if;

  return query
  select v.id, v.revision, v.status, v.scheduled_at, v.published_at, v.created_at
  from public.homepage_content_versions v
  order by v.revision desc
  limit 100;
end;
$$;

create or replace function public.get_homepage_content_version(target_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  version_content jsonb;
begin
  if auth.role() is distinct from 'authenticated'
     or (select auth.uid()) is null
     or not public.has_permission('content.manage') then
    raise exception 'Homepage content management permission is required'
      using errcode = '42501';
  end if;

  select v.content into version_content
  from public.homepage_content_versions v
  where v.id = target_id;

  if not found then
    raise exception 'Homepage content revision was not found'
      using errcode = '22023';
  end if;

  return version_content;
end;
$$;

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
       'pathways_heading', 'pathways_description',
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
  if jsonb_array_length(target_content -> 'sections') <> 6 then
    raise exception 'Homepage content has an invalid shape'
      using errcode = '22023';
  end if;

  if exists (
    select 1
    from jsonb_array_elements(target_content -> 'sections') section
    where section ->> 'key' not in (
      'featured_projects', 'github_activity', 'upcoming_events',
      'pathways', 'community', 'cta'
    )
       or jsonb_typeof(section -> 'enabled') is distinct from 'boolean'
       or coalesce(section ->> 'order', '') !~ '^[1-6]$'
  )
  or (
    select count(distinct section ->> 'key')
    from jsonb_array_elements(target_content -> 'sections') section
  ) <> 6
  or (
    select count(distinct section ->> 'order')
    from jsonb_array_elements(target_content -> 'sections') section
  ) <> 6 then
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

revoke execute on function public.get_public_homepage_content() from public;
revoke execute on function public.list_homepage_content_versions() from public, anon;
revoke execute on function public.get_homepage_content_version(uuid) from public, anon;
revoke execute on function public.save_homepage_content_version(jsonb, text, timestamptz)
  from public, anon;
grant execute on function public.get_public_homepage_content() to anon, authenticated;
grant execute on function public.list_homepage_content_versions() to authenticated;
grant execute on function public.get_homepage_content_version(uuid) to authenticated;
grant execute on function public.save_homepage_content_version(jsonb, text, timestamptz)
  to authenticated;

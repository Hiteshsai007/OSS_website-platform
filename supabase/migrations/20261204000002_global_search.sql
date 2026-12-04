-- Visibility-aware PostgreSQL full-text search across approved platform content.
-- Covers projects, linked public repositories, GitHub issues, published events,
-- project discussions (for authorized project members), and visible contributor profiles.
-- Explicitly excludes any learning-resources category.

alter table public.github_repositories
  add column if not exists search_document tsvector generated always as (
    setweight(to_tsvector('simple'::regconfig, coalesce(name, '')), 'A')
    || setweight(to_tsvector('simple'::regconfig, coalesce(full_name, '')), 'A')
    || setweight(to_tsvector('simple'::regconfig, coalesce(description, '')), 'B')
    || setweight(to_tsvector('simple'::regconfig, coalesce(language, '')), 'B')
  ) stored;

create index if not exists github_repositories_search_document_idx
  on public.github_repositories using gin (search_document);

alter table public.github_work_items
  add column if not exists search_document tsvector not null default ''::tsvector;

create or replace function public.set_github_work_item_search_document()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.search_document :=
    setweight(to_tsvector('simple'::regconfig, coalesce(new.title, '')), 'A')
    || setweight(to_tsvector('simple'::regconfig, array_to_string(new.labels, ' ')), 'B')
    || setweight(to_tsvector('simple'::regconfig, coalesce(new.author_login, '')), 'C');
  return new;
end;
$$;

drop trigger if exists github_work_items_set_search_document on public.github_work_items;
create trigger github_work_items_set_search_document
before insert or update of title, labels, author_login
on public.github_work_items
for each row execute function public.set_github_work_item_search_document();

update public.github_work_items
set search_document =
  setweight(to_tsvector('simple'::regconfig, coalesce(title, '')), 'A')
  || setweight(to_tsvector('simple'::regconfig, array_to_string(labels, ' ')), 'B')
  || setweight(to_tsvector('simple'::regconfig, coalesce(author_login, '')), 'C')
where search_document = ''::tsvector;

create index if not exists github_work_items_search_document_idx
  on public.github_work_items using gin (search_document);

alter table public.events
  add column if not exists search_document tsvector generated always as (
    setweight(to_tsvector('simple'::regconfig, coalesce(title, '')), 'A')
    || setweight(to_tsvector('simple'::regconfig, coalesce(summary, '')), 'B')
    || setweight(to_tsvector('simple'::regconfig, coalesce(location, '')), 'B')
    || setweight(to_tsvector('simple'::regconfig, coalesce(description, '')), 'C')
    || setweight(to_tsvector('simple'::regconfig, coalesce(format, '')), 'C')
  ) stored;

create index if not exists events_search_document_idx
  on public.events using gin (search_document);

alter table public.project_discussion_channels
  add column if not exists search_document tsvector generated always as (
    setweight(to_tsvector('simple'::regconfig, coalesce(title, '')), 'A')
    || setweight(to_tsvector('simple'::regconfig, coalesce(description, '')), 'B')
  ) stored;

create index if not exists project_discussion_channels_search_document_idx
  on public.project_discussion_channels using gin (search_document);

alter table public.project_discussion_posts
  add column if not exists search_document tsvector generated always as (
    setweight(to_tsvector('simple'::regconfig, coalesce(body_markdown, '')), 'B')
  ) stored;

create index if not exists project_discussion_posts_search_document_idx
  on public.project_discussion_posts using gin (search_document);

alter table public.profiles
  add column if not exists search_document tsvector generated always as (
    setweight(to_tsvector('simple'::regconfig, coalesce(display_name, '')), 'A')
    || setweight(to_tsvector('simple'::regconfig, coalesce(username, '')), 'A')
    || setweight(to_tsvector('simple'::regconfig, coalesce(bio, '')), 'B')
  ) stored;

create index if not exists profiles_search_document_idx
  on public.profiles using gin (search_document);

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
security invoker
set search_path = ''
as $$
declare
  cleaned_query text := left(btrim(coalesce(search_query, '')), 100);
  ts_query tsquery;
  resolved_limit integer := least(greatest(coalesce(page_limit, 20), 1), 50);
  resolved_offset integer := least(greatest(coalesce(page_offset, 0), 0), 5000);
  allowed_types text[] := array['project', 'repository', 'issue', 'event', 'discussion', 'contributor'];
  selected_types text[];
  include_projects boolean;
  include_repositories boolean;
  include_issues boolean;
  include_events boolean;
  include_discussions boolean;
  include_contributors boolean;
  can_search_discussions boolean;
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
  include_discussions := 'discussion' = any(selected_types);
  include_contributors := 'contributor' = any(selected_types);

  can_search_discussions :=
    include_discussions
    and auth.role() = 'authenticated'
    and (select auth.uid()) is not null
    and has_table_privilege('public.project_discussion_channels', 'SELECT')
    and has_table_privilege('public.project_discussion_posts', 'SELECT');

  if can_search_discussions then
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
      where c.search_document @@ ts_query
        and p.category not in ('learning_resources', 'learning-resources')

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
      where post.search_document @@ ts_query
        and p.category not in ('learning_resources', 'learning-resources')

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
          'visibility', pr.profile_visibility
        ) as metadata
      from public.profiles pr
      where include_contributors
        and pr.search_document @@ ts_query
        and pr.account_status = 'active'
        and (
          pr.profile_visibility = 'public'
          or (
            pr.profile_visibility = 'members'
            and auth.role() = 'authenticated'
            and public.is_active_member((select auth.uid()))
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
  else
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
        'contributor'::text as entity_type,
        pr.id::text as entity_id,
        coalesce(nullif(btrim(pr.display_name), ''), nullif(btrim(pr.username), ''), 'Contributor') as title,
        left(regexp_replace(btrim(coalesce(nullif(pr.bio, ''), 'Community contributor profile')), E'\\s+', ' ', 'g'), 220) as summary,
        '/contributors/' || pr.id::text as href,
        ts_rank_cd(pr.search_document, ts_query, 32)::real as rank,
        pr.updated_at as updated_at,
        jsonb_build_object(
          'username', pr.username,
          'visibility', pr.profile_visibility
        ) as metadata
      from public.profiles pr
      where include_contributors
        and pr.search_document @@ ts_query
        and pr.account_status = 'active'
        and (
          pr.profile_visibility = 'public'
          or (
            pr.profile_visibility = 'members'
            and auth.role() = 'authenticated'
            and public.is_active_member((select auth.uid()))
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
  end if;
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
security invoker
set search_path = ''
as $$
declare
  cleaned_query text := left(btrim(coalesce(search_query, '')), 100);
  ts_query tsquery;
  can_search_discussions boolean;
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

  can_search_discussions :=
    auth.role() = 'authenticated'
    and (select auth.uid()) is not null
    and has_table_privilege('public.project_discussion_channels', 'SELECT')
    and has_table_privilege('public.project_discussion_posts', 'SELECT');

  if can_search_discussions then
    select count(*)
    into discussion_channel_count
    from public.project_discussion_channels c
    join public.projects p on p.id = c.project_id
    where c.search_document @@ ts_query
      and p.category not in ('learning_resources', 'learning-resources');

    select count(*)
    into discussion_post_count
    from public.project_discussion_posts post
    join public.project_discussion_channels c on c.id = post.channel_id
    join public.projects p on p.id = c.project_id
    where post.search_document @@ ts_query
      and p.category not in ('learning_resources', 'learning-resources');
  end if;

  return query
  select 'project'::text, count(*)::bigint
  from public.projects p
  where p.search_document @@ ts_query
    and p.category not in ('learning_resources', 'learning-resources')

  union all

  select 'repository'::text, count(*)::bigint
  from public.github_repositories r
  join public.projects p on p.github_repository_id = r.github_repository_id
  where r.search_document @@ ts_query
    and not r.is_private
    and r.removed_at is null
    and p.category not in ('learning_resources', 'learning-resources')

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
    and (
      pr.profile_visibility = 'public'
      or (
        pr.profile_visibility = 'members'
        and auth.role() = 'authenticated'
        and public.is_active_member((select auth.uid()))
      )
    );
end;
$$;

revoke all on function public.search_platform(text, text[], integer, integer) from public;
grant execute on function public.search_platform(text, text[], integer, integer) to anon, authenticated;

revoke all on function public.search_platform_facets(text) from public;
grant execute on function public.search_platform_facets(text) to anon, authenticated;

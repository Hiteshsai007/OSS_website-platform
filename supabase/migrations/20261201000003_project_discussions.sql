create table public.project_discussion_channels (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  slug text not null check (slug = lower(slug) and slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  title text not null check (char_length(btrim(title)) between 1 and 80),
  description text not null default '' check (char_length(description) <= 500),
  is_default boolean not null default false,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  unique (project_id, slug)
);

create index project_discussion_channels_project_idx
  on public.project_discussion_channels (project_id, is_default desc, title);

create table public.project_discussion_posts (
  id uuid primary key default gen_random_uuid(),
  channel_id uuid not null references public.project_discussion_channels(id) on delete cascade,
  author_id uuid references auth.users(id) on delete set null,
  body_markdown text not null check (char_length(btrim(body_markdown)) between 1 and 10000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  edited_at timestamptz
);

create index project_discussion_posts_channel_created_idx
  on public.project_discussion_posts (channel_id, created_at desc, id desc);

create table public.project_discussion_mentions (
  post_id uuid not null references public.project_discussion_posts(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (post_id, user_id)
);

create index project_discussion_mentions_user_created_idx
  on public.project_discussion_mentions (user_id, created_at desc);

create table public.project_discussion_history (
  id bigint generated always as identity primary key,
  post_id uuid not null references public.project_discussion_posts(id) on delete cascade,
  actor_id uuid references auth.users(id) on delete set null,
  action text not null check (action in ('posted', 'edited')),
  changed_at timestamptz not null default now()
);

create index project_discussion_history_post_changed_idx
  on public.project_discussion_history (post_id, changed_at desc, id desc);

alter table public.project_discussion_channels enable row level security;
alter table public.project_discussion_posts enable row level security;
alter table public.project_discussion_mentions enable row level security;
alter table public.project_discussion_history enable row level security;

create policy project_discussion_channels_member_read
on public.project_discussion_channels for select to authenticated
using (public.can_access_project_tasks(project_id));

create policy project_discussion_posts_member_read
on public.project_discussion_posts for select to authenticated
using (
  exists (
    select 1
    from public.project_discussion_channels c
    where c.id = channel_id
      and public.can_access_project_tasks(c.project_id)
  )
);

create policy project_discussion_mentions_member_read
on public.project_discussion_mentions for select to authenticated
using (
  exists (
    select 1
    from public.project_discussion_posts post
    join public.project_discussion_channels channel on channel.id = post.channel_id
    where post.id = project_discussion_mentions.post_id
      and public.can_access_project_tasks(channel.project_id)
  )
);

create policy project_discussion_history_member_read
on public.project_discussion_history for select to authenticated
using (
  exists (
    select 1
    from public.project_discussion_posts post
    join public.project_discussion_channels channel on channel.id = post.channel_id
    where post.id = project_discussion_history.post_id
      and public.can_access_project_tasks(channel.project_id)
  )
);

revoke all on public.project_discussion_channels, public.project_discussion_posts,
  public.project_discussion_mentions, public.project_discussion_history
  from anon, authenticated;
grant select on public.project_discussion_channels, public.project_discussion_posts,
  public.project_discussion_mentions, public.project_discussion_history to authenticated;

create or replace function public.create_default_project_discussion_channel()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.project_discussion_channels (
    project_id, slug, title, description, is_default
  ) values (
    new.id,
    'general',
    'General',
    'Project-wide questions, updates, and coordination.',
    true
  )
  on conflict (project_id, slug) do nothing;
  return new;
end;
$$;

create trigger projects_create_general_discussion
after insert on public.projects
for each row execute function public.create_default_project_discussion_channel();

insert into public.project_discussion_channels (
  project_id, slug, title, description, is_default
)
select
  p.id,
  'general',
  'General',
  'Project-wide questions, updates, and coordination.',
  true
from public.projects p
on conflict (project_id, slug) do nothing;

create or replace function public.create_project_discussion_channel(
  target_project_id uuid,
  target_slug text,
  target_title text,
  target_description text default ''
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  channel_id uuid;
begin
  if auth.role() is distinct from 'authenticated'
     or (select auth.uid()) is null
     or not public.can_manage_project_tasks(target_project_id) then
    raise exception 'Project-lead or project-management access is required'
      using errcode = '42501';
  end if;

  if target_slug is null
     or target_slug <> lower(btrim(target_slug))
     or target_slug !~ '^[a-z0-9]+(-[a-z0-9]+)*$'
     or char_length(target_slug) > 60 then
    raise exception 'Use a lowercase channel slug with letters, numbers, and hyphens'
      using errcode = '22023';
  end if;
  if target_title is null or char_length(btrim(target_title)) not between 1 and 80 then
    raise exception 'Channel names must be between 1 and 80 characters'
      using errcode = '22023';
  end if;
  if char_length(coalesce(target_description, '')) > 500 then
    raise exception 'Channel descriptions must be 500 characters or fewer'
      using errcode = '22023';
  end if;

  perform 1
  from public.projects p
  where p.id = target_project_id
    and p.status <> 'archived'
  for update;
  if not found then
    raise exception 'Project is not available for discussion changes'
      using errcode = '22023';
  end if;

  insert into public.project_discussion_channels (
    project_id, slug, title, description, created_by
  ) values (
    target_project_id,
    btrim(target_slug),
    btrim(target_title),
    btrim(coalesce(target_description, '')),
    (select auth.uid())
  )
  returning id into channel_id;

  return channel_id;
end;
$$;

revoke execute on function public.create_project_discussion_channel(uuid, text, text, text)
  from public, anon;
grant execute on function public.create_project_discussion_channel(uuid, text, text, text)
  to authenticated;

create or replace function public.post_project_discussion_message(
  target_channel_id uuid,
  target_body_markdown text,
  target_mentions uuid[] default '{}'
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  channel_row public.project_discussion_channels%rowtype;
  project_row public.projects%rowtype;
  message_id uuid;
  normalized_mentions uuid[];
begin
  if auth.role() is distinct from 'authenticated'
     or (select auth.uid()) is null then
    raise exception 'A verified project account is required'
      using errcode = '42501';
  end if;

  select c.*
  into channel_row
  from public.project_discussion_channels c
  where c.id = target_channel_id;

  if not found then
    raise exception 'Discussion channel was not found'
      using errcode = '22023';
  end if;
  select p.*
  into project_row
  from public.projects p
  where p.id = channel_row.project_id;

  if not public.can_access_project_tasks(project_row.id) then
    raise exception 'Active project membership is required to post'
      using errcode = '42501';
  end if;
  if project_row.status = 'archived' then
    raise exception 'Archived project discussions are read-only'
      using errcode = '22023';
  end if;
  if target_body_markdown is null
     or char_length(btrim(target_body_markdown)) not between 1 and 10000 then
    raise exception 'Messages must be between 1 and 10,000 characters'
      using errcode = '22023';
  end if;

  select coalesce(array_agg(distinct mention.user_id), '{}'::uuid[])
  into normalized_mentions
  from unnest(coalesce(target_mentions, '{}'::uuid[])) as mention(user_id);

  if cardinality(normalized_mentions) > 20 then
    raise exception 'A message can mention no more than 20 project members'
      using errcode = '22023';
  end if;
  if exists (
    select 1
    from unnest(normalized_mentions) as mention(user_id)
    where not exists (
      select 1
      from public.project_members pm
      where pm.project_id = project_row.id
        and pm.user_id = mention.user_id
        and pm.status = 'active'
    )
  ) then
    raise exception 'Mentions must reference active members of this project'
      using errcode = '22023';
  end if;

  insert into public.project_discussion_posts (channel_id, author_id, body_markdown)
  values (target_channel_id, (select auth.uid()), btrim(target_body_markdown))
  returning id into message_id;

  insert into public.project_discussion_history (post_id, actor_id, action)
  values (message_id, (select auth.uid()), 'posted');

  insert into public.project_discussion_mentions (post_id, user_id)
  select message_id, mention.user_id
  from unnest(normalized_mentions) as mention(user_id);

  insert into public.notifications (user_id, category, title, body, href)
  select
    mention.user_id,
    'projects',
    'You were mentioned in a project discussion',
    'You were mentioned in ' || channel_row.title || ' for ' || project_row.title || '.',
    '/dashboard/projects/' || project_row.id::text || '/discussions/' || channel_row.slug || '#post-' || message_id::text
  from unnest(normalized_mentions) as mention(user_id)
  where mention.user_id <> (select auth.uid())
    and coalesce((
      select np.in_app_enabled
      from public.notification_preferences np
      where np.user_id = mention.user_id
        and np.category = 'projects'
    ), true);

  return message_id;
end;
$$;

revoke execute on function public.post_project_discussion_message(uuid, text, uuid[])
  from public, anon;
grant execute on function public.post_project_discussion_message(uuid, text, uuid[])
  to authenticated;

create or replace function public.edit_project_discussion_message(
  target_post_id uuid,
  target_body_markdown text,
  target_mentions uuid[] default '{}'
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  post_row public.project_discussion_posts%rowtype;
  channel_row public.project_discussion_channels%rowtype;
  project_row public.projects%rowtype;
  existing_mentions uuid[];
  normalized_mentions uuid[];
begin
  if auth.role() is distinct from 'authenticated'
     or (select auth.uid()) is null then
    raise exception 'A verified project account is required'
      using errcode = '42501';
  end if;

  select post.*
  into post_row
  from public.project_discussion_posts post
  where post.id = target_post_id
  for update;
  if not found then
    raise exception 'Discussion message was not found'
      using errcode = '22023';
  end if;

  select c.*
  into channel_row
  from public.project_discussion_channels c
  where c.id = post_row.channel_id;

  select p.*
  into project_row
  from public.projects p
  where p.id = channel_row.project_id;

  if not public.can_access_project_tasks(project_row.id) then
    raise exception 'Active project membership is required to edit'
      using errcode = '42501';
  end if;
  if project_row.status = 'archived' then
    raise exception 'Archived project discussions are read-only'
      using errcode = '22023';
  end if;
  if post_row.author_id is distinct from (select auth.uid())
     and not public.can_manage_project_tasks(project_row.id) then
    raise exception 'Only the author or a project lead can edit this message'
      using errcode = '42501';
  end if;
  if target_body_markdown is null
     or char_length(btrim(target_body_markdown)) not between 1 and 10000 then
    raise exception 'Messages must be between 1 and 10,000 characters'
      using errcode = '22023';
  end if;

  select coalesce(array_agg(distinct mention.user_id), '{}'::uuid[])
  into normalized_mentions
  from unnest(coalesce(target_mentions, '{}'::uuid[])) as mention(user_id);

  if cardinality(normalized_mentions) > 20 then
    raise exception 'A message can mention no more than 20 project members'
      using errcode = '22023';
  end if;
  if exists (
    select 1
    from unnest(normalized_mentions) as mention(user_id)
    where not exists (
      select 1
      from public.project_members pm
      where pm.project_id = project_row.id
        and pm.user_id = mention.user_id
        and pm.status = 'active'
    )
  ) then
    raise exception 'Mentions must reference active members of this project'
      using errcode = '22023';
  end if;

  select coalesce(array_agg(mention.user_id), '{}'::uuid[])
  into existing_mentions
  from public.project_discussion_mentions mention
  where mention.post_id = target_post_id;

  update public.project_discussion_posts
  set body_markdown = btrim(target_body_markdown),
      edited_at = now(),
      updated_at = now()
  where id = target_post_id;

  delete from public.project_discussion_mentions
  where post_id = target_post_id;

  insert into public.project_discussion_mentions (post_id, user_id)
  select target_post_id, mention.user_id
  from unnest(normalized_mentions) as mention(user_id);

  insert into public.project_discussion_history (post_id, actor_id, action)
  values (target_post_id, (select auth.uid()), 'edited');

  insert into public.notifications (user_id, category, title, body, href)
  select
    mention.user_id,
    'projects',
    'You were mentioned in a project discussion',
    'You were mentioned in ' || channel_row.title || ' for ' || project_row.title || '.',
    '/dashboard/projects/' || project_row.id::text || '/discussions/' || channel_row.slug || '#post-' || target_post_id::text
  from unnest(normalized_mentions) as mention(user_id)
  where mention.user_id <> (select auth.uid())
    and not (mention.user_id = any(existing_mentions))
    and coalesce((
      select np.in_app_enabled
      from public.notification_preferences np
      where np.user_id = mention.user_id
        and np.category = 'projects'
    ), true);

  return true;
end;
$$;

revoke execute on function public.edit_project_discussion_message(uuid, text, uuid[])
  from public, anon;
grant execute on function public.edit_project_discussion_message(uuid, text, uuid[])
  to authenticated;

create trigger project_discussion_channels_audit
after insert or update on public.project_discussion_channels
for each row execute function public.record_security_audit();

create trigger project_discussion_posts_audit
after insert or update on public.project_discussion_posts
for each row execute function public.record_security_audit();

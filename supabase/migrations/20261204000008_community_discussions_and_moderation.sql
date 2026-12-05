-- Moderated community discussions, Q&A, reports, notices, investigation history, and appeals (Issue #26)
-- Direct messaging remains explicitly out of scope.

-- Helper: verify authenticated user with confirmed email, active account, AAL2 MFA, and community.moderate permission
create or replace function public.can_moderate_community_mfa()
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
    and public.has_permission('community.moderate');
$$;

revoke all on function public.can_moderate_community_mfa() from public;
grant execute on function public.can_moderate_community_mfa() to authenticated;

-- Helper: evaluate whether caller can read a community channel based on visibility & archival state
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
      )
    );
$$;

revoke all on function public.can_read_community_channel(text, boolean) from public;
grant execute on function public.can_read_community_channel(text, boolean) to anon, authenticated;

-- 1. Community discussion & Q&A channels (public, registered-user, members-only)
create table public.community_channels (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique
    check (
      slug = lower(slug)
      and slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'
      and char_length(slug) <= 60
      and slug not in ('appeals', 'new', 'admin')
    ),
  title text not null check (char_length(btrim(title)) between 1 and 80),
  description text not null default '' check (char_length(description) <= 500),
  visibility text not null default 'public'
    check (visibility in ('public', 'registered', 'members')),
  channel_kind text not null default 'discussion'
    check (channel_kind in ('discussion', 'qa')),
  edit_window_minutes integer not null default 30
    check (edit_window_minutes between 5 and 10080),
  is_locked boolean not null default false,
  is_archived boolean not null default false,
  display_order integer not null default 0 check (display_order >= 0),
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index community_channels_order_idx
  on public.community_channels (display_order asc, title asc);

create trigger community_channels_set_updated_at
before update on public.community_channels
for each row execute function public.set_updated_at();

alter table public.community_channels enable row level security;

create policy community_channels_visible_read
on public.community_channels for select to anon, authenticated
using (public.can_read_community_channel(visibility, is_archived));

revoke all on public.community_channels from anon, authenticated;
grant select on public.community_channels to anon, authenticated;
grant select, insert, update, delete on public.community_channels to service_role;

-- Seed default site-wide community channels covering public, registered, and members tiers
insert into public.community_channels (
  slug, title, description, visibility, channel_kind, edit_window_minutes, display_order
) values
  (
    'welcome',
    'Welcome & Introductions',
    'Public space to introduce yourself, share what you are learning, and find ways to contribute.',
    'public',
    'discussion',
    30,
    0
  ),
  (
    'help-qa',
    'Technical Q&A',
    'Ask open-source, Git, Linux, and project questions and mark helpful answers for future learners.',
    'public',
    'qa',
    60,
    1
  ),
  (
    'contributors',
    'Registered Contributors',
    'Discussion space for signed-in community contributors coordinating ideas and study groups.',
    'registered',
    'discussion',
    30,
    2
  ),
  (
    'members-lounge',
    'Club Members Lounge',
    'Active club members channel for internal initiatives, workshops, and member discussions.',
    'members',
    'discussion',
    30,
    3
  )
on conflict (slug) do nothing;

-- 2. Community posts (discussions & Q&A questions)
create table public.community_posts (
  id uuid primary key default gen_random_uuid(),
  channel_id uuid not null references public.community_channels(id) on delete cascade,
  author_id uuid references auth.users(id) on delete set null,
  post_type text not null default 'discussion'
    check (post_type in ('discussion', 'question')),
  title text not null check (char_length(btrim(title)) between 3 and 160),
  body_markdown text not null check (char_length(btrim(body_markdown)) between 1 and 15000),
  is_pinned boolean not null default false,
  is_locked boolean not null default false,
  accepted_comment_id uuid,
  moderation_status text not null default 'visible'
    check (moderation_status in ('visible', 'hidden', 'removed')),
  moderation_reason text check (moderation_reason is null or char_length(moderation_reason) <= 1000),
  moderated_by uuid references auth.users(id) on delete set null,
  moderated_at timestamptz,
  active_moderation_action_id uuid,
  active_lock_action_id uuid,
  edited_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index community_posts_channel_created_idx
  on public.community_posts (channel_id, is_pinned desc, created_at desc);
create index community_posts_author_idx
  on public.community_posts (author_id, created_at desc);

create trigger community_posts_set_updated_at
before update on public.community_posts
for each row execute function public.set_updated_at();

alter table public.community_posts enable row level security;

create policy community_posts_anon_read
on public.community_posts for select to anon
using (
  moderation_status = 'visible'
  and exists (
    select 1
    from public.community_channels c
    where c.id = community_posts.channel_id
      and not c.is_archived
      and c.visibility = 'public'
  )
);

create policy community_posts_authenticated_read
on public.community_posts for select to authenticated
using (
  (
    moderation_status = 'visible'
    and exists (
      select 1
      from public.community_channels c
      where c.id = community_posts.channel_id
        and public.can_read_community_channel(c.visibility, c.is_archived)
    )
  )
  or public.can_moderate_community_mfa()
);

revoke all on public.community_posts from anon, authenticated;
-- Column-level security: never expose internal moderation_reason or moderated_by directly
grant select (
  id, channel_id, author_id, post_type, title, body_markdown,
  is_pinned, is_locked, accepted_comment_id, moderation_status,
  edited_at, created_at, updated_at
) on public.community_posts to anon, authenticated;
grant select, insert, update, delete on public.community_posts to service_role;

-- 3. Threaded comments & Q&A answers
create table public.community_comments (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null references public.community_posts(id) on delete cascade,
  parent_comment_id uuid references public.community_comments(id) on delete cascade,
  author_id uuid references auth.users(id) on delete set null,
  body_markdown text not null check (char_length(btrim(body_markdown)) between 1 and 8000),
  moderation_status text not null default 'visible'
    check (moderation_status in ('visible', 'hidden', 'removed')),
  moderation_reason text check (moderation_reason is null or char_length(moderation_reason) <= 1000),
  moderated_by uuid references auth.users(id) on delete set null,
  moderated_at timestamptz,
  active_moderation_action_id uuid,
  edited_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.community_posts
  add constraint community_posts_accepted_comment_fkey
  foreign key (accepted_comment_id)
  references public.community_comments(id)
  on delete set null;

create index community_comments_post_created_idx
  on public.community_comments (post_id, created_at asc);
create index community_comments_parent_idx
  on public.community_comments (parent_comment_id);

create trigger community_comments_set_updated_at
before update on public.community_comments
for each row execute function public.set_updated_at();

alter table public.community_comments enable row level security;

create policy community_comments_anon_read
on public.community_comments for select to anon
using (
  moderation_status = 'visible'
  and exists (
    select 1
    from public.community_posts p
    join public.community_channels c on c.id = p.channel_id
    where p.id = community_comments.post_id
      and p.moderation_status = 'visible'
      and not c.is_archived
      and c.visibility = 'public'
  )
);

create policy community_comments_authenticated_read
on public.community_comments for select to authenticated
using (
  (
    moderation_status = 'visible'
    and exists (
      select 1
      from public.community_posts p
      join public.community_channels c on c.id = p.channel_id
      where p.id = community_comments.post_id
        and p.moderation_status = 'visible'
        and public.can_read_community_channel(c.visibility, c.is_archived)
    )
  )
  or public.can_moderate_community_mfa()
);

revoke all on public.community_comments from anon, authenticated;
grant select (
  id, post_id, parent_comment_id, author_id, body_markdown,
  moderation_status, edited_at, created_at, updated_at
) on public.community_comments to anon, authenticated;
grant select, insert, update, delete on public.community_comments to service_role;

-- 4. Post & comment edit history (full prior revision snapshots)
create table public.community_edit_history (
  id bigint generated always as identity primary key,
  target_type text not null check (target_type in ('post', 'comment')),
  target_id uuid not null,
  post_id uuid not null references public.community_posts(id) on delete cascade,
  editor_id uuid references auth.users(id) on delete set null,
  previous_title text,
  previous_body_markdown text not null,
  edited_at timestamptz not null default now()
);

create index community_edit_history_target_idx
  on public.community_edit_history (target_type, target_id, edited_at desc);

alter table public.community_edit_history enable row level security;

create policy community_edit_history_anon_read
on public.community_edit_history for select to anon
using (
  exists (
    select 1
    from public.community_posts p
    join public.community_channels c on c.id = p.channel_id
    where p.id = community_edit_history.post_id
      and p.moderation_status = 'visible'
      and not c.is_archived
      and c.visibility = 'public'
      and (
        community_edit_history.target_type = 'post'
        or exists (
          select 1
          from public.community_comments cm
          where cm.id = community_edit_history.target_id
            and cm.moderation_status = 'visible'
        )
      )
  )
);

create policy community_edit_history_authenticated_read
on public.community_edit_history for select to authenticated
using (
  exists (
    select 1
    from public.community_posts p
    join public.community_channels c on c.id = p.channel_id
    where p.id = community_edit_history.post_id
      and (
        (
          p.moderation_status = 'visible'
          and public.can_read_community_channel(c.visibility, c.is_archived)
          and (
            community_edit_history.target_type = 'post'
            or exists (
              select 1
              from public.community_comments cm
              where cm.id = community_edit_history.target_id
                and cm.moderation_status = 'visible'
            )
          )
        )
        or public.can_moderate_community_mfa()
      )
  )
);

revoke all on public.community_edit_history from anon, authenticated;
grant select on public.community_edit_history to anon, authenticated;
grant select, insert, delete on public.community_edit_history to service_role;

-- 5. Community @mentions
create table public.community_mentions (
  id bigint generated always as identity primary key,
  target_type text not null check (target_type in ('post', 'comment')),
  target_id uuid not null,
  post_id uuid not null references public.community_posts(id) on delete cascade,
  mentioned_user_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  unique (target_type, target_id, mentioned_user_id)
);

create index community_mentions_user_idx
  on public.community_mentions (mentioned_user_id, created_at desc);

alter table public.community_mentions enable row level security;

create policy community_mentions_visible_read
on public.community_mentions for select to authenticated
using (
  mentioned_user_id = (select auth.uid())
  or public.can_moderate_community_mfa()
);

revoke all on public.community_mentions from anon, authenticated;
grant select on public.community_mentions to authenticated;
grant select, insert, delete on public.community_mentions to service_role;

-- 6. Restricted moderation report intake & evidence capture
create table public.community_reports (
  id uuid primary key default gen_random_uuid(),
  reporter_id uuid not null references auth.users(id) on delete cascade,
  target_type text not null check (target_type in ('post', 'comment', 'user')),
  target_id uuid not null,
  category text not null
    check (category in ('spam', 'harassment', 'impersonation', 'misinformation', 'off_topic', 'other')),
  details text not null check (char_length(btrim(details)) between 10 and 2000),
  evidence_snapshot jsonb not null default '{}'::jsonb,
  status text not null default 'open'
    check (status in ('open', 'investigating', 'resolved_action_taken', 'dismissed')),
  assigned_moderator_id uuid references auth.users(id) on delete set null,
  investigation_notes text not null default '' check (char_length(investigation_notes) <= 4000),
  resolution_summary text check (resolution_summary is null or char_length(resolution_summary) <= 1000),
  resolved_by uuid references auth.users(id) on delete set null,
  resolved_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index community_reports_status_created_idx
  on public.community_reports (status, created_at asc);
create unique index community_reports_one_open_per_reporter_target
  on public.community_reports (reporter_id, target_type, target_id)
  where status in ('open', 'investigating');

create trigger community_reports_set_updated_at
before update on public.community_reports
for each row execute function public.set_updated_at();

alter table public.community_reports enable row level security;

-- Strictly reporter-only direct read (reported users NEVER see reports against them)
create policy community_reports_reporter_read
on public.community_reports for select to authenticated
using (reporter_id = (select auth.uid()));

revoke all on public.community_reports from anon, authenticated;
-- Reporters can read ONLY their own submission fields + final resolution_summary (never investigation_notes or moderator IDs)
grant select (
  id, reporter_id, target_type, target_id, category, details,
  status, resolution_summary, resolved_at, created_at, updated_at
) on public.community_reports to authenticated;
grant select, insert, update, delete on public.community_reports to service_role;

-- 7. Moderation actions, investigation history, and affected-user notices
create table public.community_moderation_actions (
  id uuid primary key default gen_random_uuid(),
  report_id uuid references public.community_reports(id) on delete set null,
  target_type text not null check (target_type in ('post', 'comment', 'user')),
  target_id uuid not null,
  subject_user_id uuid references auth.users(id) on delete set null,
  action_type text not null
    check (action_type in ('warning', 'hide_content', 'remove_content', 'lock_thread', 'mute_user', 'restore_content')),
  reason text not null check (char_length(btrim(reason)) between 5 and 2000),
  user_notice text not null check (char_length(btrim(user_notice)) between 5 and 1000),
  expires_at timestamptz,
  moderator_id uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);

create index community_moderation_actions_subject_idx
  on public.community_moderation_actions (subject_user_id, created_at desc);
create index community_moderation_actions_target_idx
  on public.community_moderation_actions (target_type, target_id, created_at desc);

alter table public.community_moderation_actions enable row level security;

-- Affected users see ONLY notices directed to them (never internal reason, report_id, or moderator_id)
create policy community_moderation_actions_subject_read
on public.community_moderation_actions for select to authenticated
using (subject_user_id is not null and subject_user_id = (select auth.uid()));

revoke all on public.community_moderation_actions from anon, authenticated;
grant select (
  id, target_type, target_id, subject_user_id, action_type,
  user_notice, expires_at, created_at
) on public.community_moderation_actions to authenticated;
grant select, insert, update, delete on public.community_moderation_actions to service_role;

alter table public.community_posts
  add constraint community_posts_active_moderation_action_fkey
  foreign key (active_moderation_action_id)
  references public.community_moderation_actions(id)
  on delete set null;

alter table public.community_posts
  add constraint community_posts_active_lock_action_fkey
  foreign key (active_lock_action_id)
  references public.community_moderation_actions(id)
  on delete set null;

alter table public.community_comments
  add constraint community_comments_active_moderation_action_fkey
  foreign key (active_moderation_action_id)
  references public.community_moderation_actions(id)
  on delete set null;

-- 8. Active community posting restrictions (e.g. time-bounded community mutes)
create table public.community_user_restrictions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  moderation_action_id uuid not null references public.community_moderation_actions(id) on delete cascade,
  restriction_type text not null check (restriction_type in ('mute')),
  status text not null default 'active' check (status in ('active', 'lifted')),
  expires_at timestamptz not null,
  lifted_by uuid references auth.users(id) on delete set null,
  lifted_at timestamptz,
  created_at timestamptz not null default now()
);

create index community_user_restrictions_active_idx
  on public.community_user_restrictions (user_id, status, expires_at desc);

alter table public.community_user_restrictions enable row level security;

create policy community_user_restrictions_owner_read
on public.community_user_restrictions for select to authenticated
using (user_id = (select auth.uid()) or public.can_moderate_community_mfa());

revoke all on public.community_user_restrictions from anon, authenticated;
grant select (
  id, user_id, moderation_action_id, restriction_type, status, expires_at, lifted_at, created_at
) on public.community_user_restrictions to authenticated;
grant select, insert, update, delete on public.community_user_restrictions to service_role;

-- 9. Moderation appeals (strictly reviewed by a DIFFERENT moderator)
create table public.community_moderation_appeals (
  id uuid primary key default gen_random_uuid(),
  moderation_action_id uuid not null unique references public.community_moderation_actions(id) on delete cascade,
  appellant_id uuid not null references auth.users(id) on delete cascade,
  original_moderator_id uuid references auth.users(id) on delete set null,
  appeal_statement text not null check (char_length(btrim(appeal_statement)) between 10 and 2000),
  status text not null default 'pending'
    check (status in ('pending', 'upheld', 'overturned')),
  reviewer_id uuid references auth.users(id) on delete set null,
  review_decision_notes text check (review_decision_notes is null or char_length(review_decision_notes) <= 2000),
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- Database-level guarantee: original moderator can NEVER review an appeal of their own decision
  check (
    reviewer_id is null
    or original_moderator_id is null
    or reviewer_id <> original_moderator_id
  )
);

create index community_moderation_appeals_status_created_idx
  on public.community_moderation_appeals (status, created_at asc);

create trigger community_moderation_appeals_set_updated_at
before update on public.community_moderation_appeals
for each row execute function public.set_updated_at();

alter table public.community_moderation_appeals enable row level security;

create policy community_moderation_appeals_owner_read
on public.community_moderation_appeals for select to authenticated
using (appellant_id = (select auth.uid()));

revoke all on public.community_moderation_appeals from anon, authenticated;
grant select (
  id, moderation_action_id, appellant_id, appeal_statement,
  status, review_decision_notes, reviewed_at, created_at, updated_at
) on public.community_moderation_appeals to authenticated;
grant select, insert, update, delete on public.community_moderation_appeals to service_role;

-- Helper: verify caller can currently post/comment in a given channel (enforcing mute restrictions)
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

  return true;
end;
$$;

revoke all on function public.can_post_in_community_channel(uuid) from public;
grant execute on function public.can_post_in_community_channel(uuid) to authenticated;

-- Internal helper: resolve explicit UUIDs + @username mentions (including private profiles) and deliver preference-aware community notifications
create or replace function public.notify_community_mentions(
  p_target_type text,
  p_target_id uuid,
  p_post_id uuid,
  p_channel_slug text,
  p_channel_visibility text,
  p_author_id uuid,
  p_mention_user_ids uuid[],
  p_summary text,
  p_body_markdown text default ''
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  parsed_usernames text[];
  resolved_ids uuid[];
  eligible_ids uuid[];
  existing_ids uuid[];
  new_ids uuid[];
  target_href text;
begin
  if coalesce(array_length(p_mention_user_ids, 1), 0) > 15 then
    raise exception 'At most 15 users may be mentioned in a single post or reply'
      using errcode = '22023';
  end if;

  -- Extract up to 15 unique lowercase @username handles from markdown (excluding email addresses)
  select coalesce(array_agg(handle), '{}'::text[])
  into parsed_usernames
  from (
    select distinct lower(m[1]) as handle
    from regexp_matches(
      coalesce(p_body_markdown, ''),
      '(?:^|[^a-zA-Z0-9._%+-])@([a-zA-Z0-9][a-zA-Z0-9_-]{1,31})(?=$|[^a-zA-Z0-9_-])',
      'g'
    ) as m
    limit 15
  ) h;

  select coalesce(array_agg(distinct uid), '{}'::uuid[])
  into resolved_ids
  from (
    select unnest(coalesce(p_mention_user_ids, '{}'::uuid[])) as uid
    union
    select pr.id as uid
    from public.profiles pr
    where pr.username is not null
      and lower(pr.username) = any(parsed_usernames)
  ) combined;

  if coalesce(array_length(resolved_ids, 1), 0) > 15 then
    raise exception 'At most 15 users may be mentioned in a single post or reply'
      using errcode = '22023';
  end if;

  select coalesce(array_agg(distinct u.id), '{}'::uuid[])
  into eligible_ids
  from unnest(resolved_ids) as m(uid)
  join auth.users u on u.id = m.uid
  join public.profiles pr on pr.id = u.id
  where u.email_confirmed_at is not null
    and pr.account_status = 'active'
    and (
      p_channel_visibility <> 'members'
      or exists (
        select 1
        from public.memberships mb
        where mb.user_id = u.id
          and (
            (mb.status = 'active' and coalesce(mb.expires_at, 'infinity'::timestamptz) > now())
            or (mb.status = 'expired' and mb.grace_until > now())
          )
      )
    );

  select coalesce(array_agg(cm.mentioned_user_id), '{}'::uuid[])
  into existing_ids
  from public.community_mentions cm
  where cm.target_type = p_target_type
    and cm.target_id = p_target_id;

  delete from public.community_mentions
  where target_type = p_target_type
    and target_id = p_target_id;

  insert into public.community_mentions (target_type, target_id, post_id, mentioned_user_id)
  select p_target_type, p_target_id, p_post_id, uid
  from unnest(eligible_ids) as uid
  on conflict (target_type, target_id, mentioned_user_id) do nothing;

  select coalesce(array_agg(uid), '{}'::uuid[])
  into new_ids
  from unnest(eligible_ids) as uid
  where uid <> p_author_id
    and not (uid = any(existing_ids));

  target_href := case
    when p_target_type = 'comment' then
      '/community/' || p_channel_slug || '/' || p_post_id::text
      || '?comment=' || p_target_id::text || '#comment-' || p_target_id::text
    else
      '/community/' || p_channel_slug || '/' || p_post_id::text
  end;

  insert into public.notifications (user_id, category, title, body, href)
  select
    uid,
    'community',
    'You were mentioned in a community discussion',
    left(p_summary, 280),
    target_href
  from unnest(new_ids) as uid
  where coalesce((
    select np.in_app_enabled
    from public.notification_preferences np
    where np.user_id = uid
      and np.category = 'community'
  ), true);
end;
$$;

revoke all on function public.notify_community_mentions(text, uuid, uuid, text, text, uuid, uuid[], text, text) from public, anon, authenticated;

-- 10. Moderator RPC: Create or update a community channel (AAL2 + community.moderate)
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
  if p_visibility not in ('public', 'registered', 'members') then
    raise exception 'Invalid channel visibility' using errcode = '22023';
  end if;
  if p_channel_kind not in ('discussion', 'qa') then
    raise exception 'Invalid channel kind' using errcode = '22023';
  end if;
  if coalesce(p_edit_window_minutes, 30) not between 5 and 10080 then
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
      coalesce(p_edit_window_minutes, 30),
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
        edit_window_minutes = coalesce(p_edit_window_minutes, 30),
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
      'is_locked', coalesce(p_is_locked, false),
      'is_archived', coalesce(p_is_archived, false)
    )
  );

  return result_id;
end;
$$;

revoke all on function public.upsert_community_channel(uuid, text, text, text, text, text, integer, boolean, boolean, integer) from public, anon;
grant execute on function public.upsert_community_channel(uuid, text, text, text, text, text, integer, boolean, boolean, integer) to authenticated;

-- 11. Participant RPC: Create a community post or Q&A question
create or replace function public.create_community_post(
  p_channel_id uuid,
  p_post_type text,
  p_title text,
  p_body_markdown text,
  p_mentions uuid[] default '{}'
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor_id uuid := (select auth.uid());
  ch public.community_channels%rowtype;
  normalized_title text := btrim(coalesce(p_title, ''));
  normalized_body text := btrim(coalesce(p_body_markdown, ''));
  effective_type text;
  post_id uuid;
begin
  if not public.can_post_in_community_channel(p_channel_id) then
    raise exception 'You do not have permission to post in this channel or your posting access is currently restricted'
      using errcode = '42501';
  end if;

  select * into ch from public.community_channels where id = p_channel_id;

  if char_length(normalized_title) not between 3 and 160 then
    raise exception 'Post title must be between 3 and 160 characters' using errcode = '22023';
  end if;
  if char_length(normalized_body) not between 1 and 15000 then
    raise exception 'Post body must be between 1 and 15,000 characters' using errcode = '22023';
  end if;

  if ch.channel_kind = 'qa' then
    effective_type := 'question';
  elsif p_post_type in ('discussion', 'question') then
    effective_type := p_post_type;
  else
    raise exception 'Invalid post type' using errcode = '22023';
  end if;

  insert into public.community_posts (
    channel_id, author_id, post_type, title, body_markdown
  ) values (
    p_channel_id, actor_id, effective_type, normalized_title, normalized_body
  )
  returning id into post_id;

  perform public.notify_community_mentions(
    'post',
    post_id,
    post_id,
    ch.slug,
    ch.visibility,
    actor_id,
    p_mentions,
    'You were mentioned in "' || normalized_title || '" in ' || ch.title || '.',
    normalized_body
  );

  return post_id;
end;
$$;

revoke all on function public.create_community_post(uuid, text, text, text, uuid[]) from public, anon;
grant execute on function public.create_community_post(uuid, text, text, text, uuid[]) to authenticated;

-- 12. Participant RPC: Edit a community post within channel edit window & capture edit history
create or replace function public.edit_community_post(
  p_post_id uuid,
  p_title text,
  p_body_markdown text,
  p_mentions uuid[] default '{}'
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor_id uuid := (select auth.uid());
  post_row public.community_posts%rowtype;
  ch public.community_channels%rowtype;
  normalized_title text := btrim(coalesce(p_title, ''));
  normalized_body text := btrim(coalesce(p_body_markdown, ''));
begin
  if auth.role() is distinct from 'authenticated' or actor_id is null then
    raise exception 'Sign in to edit posts' using errcode = '42501';
  end if;

  select * into post_row
  from public.community_posts
  where id = p_post_id
  for update;

  if not found or post_row.moderation_status <> 'visible' then
    raise exception 'Post not found or unavailable' using errcode = '22023';
  end if;

  if post_row.author_id is distinct from actor_id then
    raise exception 'Only the post author can edit this post' using errcode = '42501';
  end if;

  if not public.can_post_in_community_channel(post_row.channel_id) then
    raise exception 'Your posting access in this channel is currently restricted' using errcode = '42501';
  end if;

  if post_row.is_locked then
    raise exception 'Locked threads cannot be edited' using errcode = '22023';
  end if;

  select * into ch from public.community_channels where id = post_row.channel_id;

  if now() > post_row.created_at + make_interval(mins => ch.edit_window_minutes) then
    raise exception 'The % minute editing window for this channel has expired', ch.edit_window_minutes
      using errcode = '42501';
  end if;

  if char_length(normalized_title) not between 3 and 160 then
    raise exception 'Post title must be between 3 and 160 characters' using errcode = '22023';
  end if;
  if char_length(normalized_body) not between 1 and 15000 then
    raise exception 'Post body must be between 1 and 15,000 characters' using errcode = '22023';
  end if;

  insert into public.community_edit_history (
    target_type, target_id, post_id, editor_id, previous_title, previous_body_markdown
  ) values (
    'post', post_row.id, post_row.id, actor_id, post_row.title, post_row.body_markdown
  );

  update public.community_posts
  set title = normalized_title,
      body_markdown = normalized_body,
      edited_at = now()
  where id = post_row.id;

  perform public.notify_community_mentions(
    'post',
    post_row.id,
    post_row.id,
    ch.slug,
    ch.visibility,
    actor_id,
    p_mentions,
    'You were mentioned in an updated post "' || normalized_title || '" in ' || ch.title || '.',
    normalized_body
  );

  return post_row.id;
end;
$$;

revoke all on function public.edit_community_post(uuid, text, text, uuid[]) from public, anon;
grant execute on function public.edit_community_post(uuid, text, text, uuid[]) to authenticated;

-- 13. Participant RPC: Add a threaded comment or Q&A answer
create or replace function public.create_community_comment(
  p_post_id uuid,
  p_parent_comment_id uuid,
  p_body_markdown text,
  p_mentions uuid[] default '{}'
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor_id uuid := (select auth.uid());
  post_row public.community_posts%rowtype;
  ch public.community_channels%rowtype;
  parent_row public.community_comments%rowtype;
  normalized_body text := btrim(coalesce(p_body_markdown, ''));
  comment_id uuid;
begin
  if auth.role() is distinct from 'authenticated' or actor_id is null then
    raise exception 'Sign in to reply' using errcode = '42501';
  end if;

  select * into post_row
  from public.community_posts
  where id = p_post_id;

  if not found or post_row.moderation_status <> 'visible' then
    raise exception 'Post not found or unavailable' using errcode = '22023';
  end if;

  if post_row.is_locked and not public.can_moderate_community_mfa() then
    raise exception 'This thread is locked and no longer accepting replies' using errcode = '42501';
  end if;

  if not public.can_post_in_community_channel(post_row.channel_id) then
    raise exception 'You do not have permission to reply in this channel or your posting access is restricted'
      using errcode = '42501';
  end if;

  if char_length(normalized_body) not between 1 and 8000 then
    raise exception 'Comment must be between 1 and 8,000 characters' using errcode = '22023';
  end if;

  if p_parent_comment_id is not null then
    select * into parent_row
    from public.community_comments
    where id = p_parent_comment_id
      and post_id = p_post_id
      and moderation_status = 'visible';

    if not found then
      raise exception 'Parent comment not found in this thread' using errcode = '22023';
    end if;

    -- Keep threading clean at max 2 levels (top-level comment -> nested reply)
    if parent_row.parent_comment_id is not null then
      raise exception 'Replies cannot be nested more than two levels deep' using errcode = '22023';
    end if;
  end if;

  select * into ch from public.community_channels where id = post_row.channel_id;

  insert into public.community_comments (
    post_id, parent_comment_id, author_id, body_markdown
  ) values (
    p_post_id, p_parent_comment_id, actor_id, normalized_body
  )
  returning id into comment_id;

  perform public.notify_community_mentions(
    'comment',
    comment_id,
    post_row.id,
    ch.slug,
    ch.visibility,
    actor_id,
    p_mentions,
    'You were mentioned in a reply on "' || post_row.title || '".',
    normalized_body
  );

  -- Notify post author & parent comment author of new replies (respecting community notification preferences)
  insert into public.notifications (user_id, category, title, body, href)
  select distinct
    recipient_id,
    'community',
    'New reply on "' || left(post_row.title, 80) || '"',
    'Someone replied in ' || ch.title || '.',
    '/community/' || ch.slug || '/' || post_row.id::text || '?comment=' || comment_id::text || '#comment-' || comment_id::text
  from unnest(array[post_row.author_id, parent_row.author_id]) as recipient_id
  where recipient_id is not null
    and recipient_id <> actor_id
    and not exists (
      select 1
      from public.community_mentions m
      where m.target_type = 'comment'
        and m.target_id = comment_id
        and m.mentioned_user_id = recipient_id
    )
    and coalesce((
      select np.in_app_enabled
      from public.notification_preferences np
      where np.user_id = recipient_id
        and np.category = 'community'
    ), true);

  return comment_id;
end;
$$;

revoke all on function public.create_community_comment(uuid, uuid, text, uuid[]) from public, anon;
grant execute on function public.create_community_comment(uuid, uuid, text, uuid[]) to authenticated;

-- 14. Participant RPC: Edit a comment within channel edit window & capture edit history
create or replace function public.edit_community_comment(
  p_comment_id uuid,
  p_body_markdown text,
  p_mentions uuid[] default '{}'
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor_id uuid := (select auth.uid());
  comment_row public.community_comments%rowtype;
  post_row public.community_posts%rowtype;
  ch public.community_channels%rowtype;
  normalized_body text := btrim(coalesce(p_body_markdown, ''));
begin
  if auth.role() is distinct from 'authenticated' or actor_id is null then
    raise exception 'Sign in to edit comments' using errcode = '42501';
  end if;

  -- Lock post first, then comment (canonical lock order)
  select p.* into post_row
  from public.community_posts p
  join public.community_comments cm on cm.post_id = p.id
  where cm.id = p_comment_id
  for update of p;

  if not found or post_row.moderation_status <> 'visible' then
    raise exception 'Comment thread not found or unavailable' using errcode = '22023';
  end if;

  select * into comment_row
  from public.community_comments
  where id = p_comment_id
  for update;

  if not found or comment_row.moderation_status <> 'visible' then
    raise exception 'Comment not found or unavailable' using errcode = '22023';
  end if;

  if comment_row.author_id is distinct from actor_id then
    raise exception 'Only the comment author can edit this comment' using errcode = '42501';
  end if;

  if post_row.is_locked then
    raise exception 'Comments in locked threads cannot be edited' using errcode = '22023';
  end if;

  if not public.can_post_in_community_channel(post_row.channel_id) then
    raise exception 'Your posting access in this channel is currently restricted' using errcode = '42501';
  end if;

  select * into ch from public.community_channels where id = post_row.channel_id;

  if now() > comment_row.created_at + make_interval(mins => ch.edit_window_minutes) then
    raise exception 'The % minute editing window for this channel has expired', ch.edit_window_minutes
      using errcode = '42501';
  end if;

  if char_length(normalized_body) not between 1 and 8000 then
    raise exception 'Comment must be between 1 and 8,000 characters' using errcode = '22023';
  end if;

  insert into public.community_edit_history (
    target_type, target_id, post_id, editor_id, previous_title, previous_body_markdown
  ) values (
    'comment', comment_row.id, post_row.id, actor_id, null, comment_row.body_markdown
  );

  update public.community_comments
  set body_markdown = normalized_body,
      edited_at = now()
  where id = comment_row.id;

  perform public.notify_community_mentions(
    'comment',
    comment_row.id,
    post_row.id,
    ch.slug,
    ch.visibility,
    actor_id,
    p_mentions,
    'You were mentioned in an edited reply on "' || post_row.title || '".',
    normalized_body
  );

  return comment_row.id;
end;
$$;

revoke all on function public.edit_community_comment(uuid, text, uuid[]) from public, anon;
grant execute on function public.edit_community_comment(uuid, text, uuid[]) to authenticated;

-- 15. Q&A RPC: Mark or clear accepted answer on a question post
create or replace function public.accept_community_qa_answer(
  p_post_id uuid,
  p_comment_id uuid
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor_id uuid := (select auth.uid());
  post_row public.community_posts%rowtype;
  comment_row public.community_comments%rowtype;
begin
  if auth.role() is distinct from 'authenticated' or actor_id is null then
    raise exception 'Sign in to accept an answer' using errcode = '42501';
  end if;

  select * into post_row
  from public.community_posts
  where id = p_post_id
  for update;

  if not found or post_row.moderation_status <> 'visible' then
    raise exception 'Question not found' using errcode = '22023';
  end if;

  if post_row.post_type <> 'question' then
    raise exception 'Only Q&A questions support accepted answers' using errcode = '22023';
  end if;

  if public.can_moderate_community_mfa() then
    -- MFA-verified moderators may manage accepted answers on any visible question
    null;
  elsif post_row.author_id = actor_id then
    if post_row.is_locked then
      raise exception 'Accepted answer cannot be changed on a locked question'
        using errcode = '42501';
    end if;
    if not public.can_post_in_community_channel(post_row.channel_id) then
      raise exception 'Active account and channel access are required to accept an answer'
        using errcode = '42501';
    end if;
  else
    raise exception 'Only the question author or an MFA-verified moderator can accept an answer'
      using errcode = '42501';
  end if;

  if p_comment_id is not null then
    select * into comment_row
    from public.community_comments
    where id = p_comment_id
      and post_id = p_post_id
      and moderation_status = 'visible';

    if not found then
      raise exception 'Selected answer was not found in this thread' using errcode = '22023';
    end if;
  end if;

  update public.community_posts
  set accepted_comment_id = p_comment_id
  where id = p_post_id;

  return p_post_id;
end;
$$;

revoke all on function public.accept_community_qa_answer(uuid, uuid) from public, anon;
grant execute on function public.accept_community_qa_answer(uuid, uuid) to authenticated;

-- 16. Participant RPC: Submit a community moderation report with immutable evidence snapshot
create or replace function public.submit_community_report(
  p_target_type text,
  p_target_id uuid,
  p_category text,
  p_details text
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor_id uuid := (select auth.uid());
  normalized_details text := btrim(coalesce(p_details, ''));
  post_row public.community_posts%rowtype;
  comment_row public.community_comments%rowtype;
  ch public.community_channels%rowtype;
  target_profile record;
  evidence jsonb;
  report_id uuid;
begin
  if auth.role() is distinct from 'authenticated' or actor_id is null then
    raise exception 'Sign in to submit a community report' using errcode = '42501';
  end if;

  if not exists (
    select 1
    from auth.users u
    join public.profiles pr on pr.id = u.id
    where u.id = actor_id
      and u.email_confirmed_at is not null
      and pr.account_status = 'active'
  ) then
    raise exception 'Verify your email address with an active account before reporting content'
      using errcode = '42501';
  end if;

  if p_target_type not in ('post', 'comment', 'user') then
    raise exception 'Invalid report target type' using errcode = '22023';
  end if;

  if p_category not in ('spam', 'harassment', 'impersonation', 'misinformation', 'off_topic', 'other') then
    raise exception 'Invalid report category' using errcode = '22023';
  end if;

  if char_length(normalized_details) not between 10 and 2000 then
    raise exception 'Report details must be between 10 and 2,000 characters' using errcode = '22023';
  end if;

  if p_target_type = 'post' then
    select * into post_row
    from public.community_posts
    where id = p_target_id
      and moderation_status = 'visible';

    if not found then
      raise exception 'Reported post not found or unavailable' using errcode = '22023';
    end if;

    select * into ch from public.community_channels where id = post_row.channel_id;
    if not public.can_read_community_channel(ch.visibility, ch.is_archived) then
      raise exception 'Reported post not found or unavailable' using errcode = '22023';
    end if;

    if post_row.author_id = actor_id then
      raise exception 'You cannot report your own post' using errcode = '22023';
    end if;

    evidence := jsonb_build_object(
      'channel_slug', ch.slug,
      'post_id', post_row.id,
      'author_id', post_row.author_id,
      'title', post_row.title,
      'body_markdown', post_row.body_markdown,
      'captured_at', now()
    );
  elsif p_target_type = 'comment' then
    select * into comment_row
    from public.community_comments
    where id = p_target_id
      and moderation_status = 'visible';

    if not found then
      raise exception 'Reported comment not found or unavailable' using errcode = '22023';
    end if;

    select * into post_row
    from public.community_posts
    where id = comment_row.post_id
      and moderation_status = 'visible';

    if not found then
      raise exception 'Reported comment not found or unavailable' using errcode = '22023';
    end if;

    select * into ch from public.community_channels where id = post_row.channel_id;
    if not public.can_read_community_channel(ch.visibility, ch.is_archived) then
      raise exception 'Reported comment not found or unavailable' using errcode = '22023';
    end if;

    if comment_row.author_id = actor_id then
      raise exception 'You cannot report your own comment' using errcode = '22023';
    end if;

    evidence := jsonb_build_object(
      'channel_slug', ch.slug,
      'post_id', post_row.id,
      'comment_id', comment_row.id,
      'author_id', comment_row.author_id,
      'body_markdown', comment_row.body_markdown,
      'captured_at', now()
    );
  else
    if p_target_id = actor_id then
      raise exception 'You cannot report your own account' using errcode = '22023';
    end if;

    select pr.id, pr.display_name, pr.username
    into target_profile
    from public.profiles pr
    where pr.id = p_target_id
      and pr.account_status <> 'deleted';

    if not found then
      raise exception 'Reported user not found' using errcode = '22023';
    end if;

    evidence := jsonb_build_object(
      'user_id', target_profile.id,
      'display_name', target_profile.display_name,
      'username', target_profile.username,
      'captured_at', now()
    );
  end if;

  begin
    insert into public.community_reports (
      reporter_id, target_type, target_id, category, details, evidence_snapshot
    ) values (
      actor_id, p_target_type, p_target_id, p_category, normalized_details, evidence
    )
    returning id into report_id;
  exception when unique_violation then
    raise exception 'You already have an open report for this item' using errcode = '23505';
  end;

  insert into public.audit_logs (actor_id, action, target_type, target_id, metadata)
  values (
    actor_id,
    'community_report.submitted',
    'community_report',
    report_id::text,
    jsonb_build_object(
      'reported_type', p_target_type,
      'reported_id', p_target_id,
      'category', p_category
    )
  );

  return report_id;
end;
$$;

revoke all on function public.submit_community_report(text, uuid, text, text) from public, anon;
grant execute on function public.submit_community_report(text, uuid, text, text) to authenticated;

-- 17. Moderator RPC: Update report investigation status & notes (AAL2 + community.moderate)
create or replace function public.update_community_report_status(
  p_report_id uuid,
  p_status text,
  p_investigation_notes text,
  p_resolution_summary text default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor_id uuid := (select auth.uid());
  rep public.community_reports%rowtype;
  normalized_summary text := nullif(left(btrim(coalesce(p_resolution_summary, '')), 1000), '');
begin
  if not public.can_moderate_community_mfa() then
    raise exception 'Verified community moderation permission with MFA is required'
      using errcode = '42501';
  end if;

  if p_status not in ('open', 'investigating', 'resolved_action_taken', 'dismissed') then
    raise exception 'Invalid report status' using errcode = '22023';
  end if;

  select * into rep
  from public.community_reports
  where id = p_report_id
  for update;

  if not found then
    raise exception 'Community report not found' using errcode = '22023';
  end if;

  if p_status in ('resolved_action_taken', 'dismissed') and normalized_summary is null then
    raise exception 'Provide a brief resolution summary when closing a report' using errcode = '22023';
  end if;

  update public.community_reports
  set status = p_status,
      assigned_moderator_id = coalesce(assigned_moderator_id, actor_id),
      investigation_notes = left(btrim(coalesce(p_investigation_notes, '')), 4000),
      resolution_summary = coalesce(normalized_summary, resolution_summary),
      resolved_by = case when p_status in ('resolved_action_taken', 'dismissed') then actor_id else null end,
      resolved_at = case when p_status in ('resolved_action_taken', 'dismissed') then now() else null end
  where id = p_report_id;

  if p_status in ('resolved_action_taken', 'dismissed') then
    insert into public.notifications (user_id, category, title, body, href)
    values (
      rep.reporter_id,
      'community',
      'Update on your community report',
      left(normalized_summary, 280),
      '/community/appeals'
    );
  end if;

  insert into public.audit_logs (actor_id, action, target_type, target_id, metadata)
  values (
    actor_id,
    'community_report.status_updated',
    'community_report',
    p_report_id::text,
    jsonb_build_object('status', p_status)
  );

  return p_report_id;
end;
$$;

revoke all on function public.update_community_report_status(uuid, text, text, text) from public, anon;
grant execute on function public.update_community_report_status(uuid, text, text, text) to authenticated;

-- 18. Moderator RPC: Apply moderation action, deliver user notice, and update linked report (AAL2 + community.moderate)
create or replace function public.apply_community_moderation_action(
  p_target_type text,
  p_target_id uuid,
  p_action_type text,
  p_reason text,
  p_user_notice text,
  p_report_id uuid default null,
  p_mute_hours integer default null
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
  post_row public.community_posts%rowtype;
  comment_row public.community_comments%rowtype;
  subject_id uuid;
  mute_expires timestamptz;
  action_id uuid;
begin
  if not public.can_moderate_community_mfa() then
    raise exception 'Verified community moderation permission with MFA is required'
      using errcode = '42501';
  end if;

  if p_target_type not in ('post', 'comment', 'user') then
    raise exception 'Invalid moderation target type' using errcode = '22023';
  end if;

  if p_action_type not in ('warning', 'hide_content', 'remove_content', 'lock_thread', 'mute_user', 'restore_content') then
    raise exception 'Invalid moderation action type' using errcode = '22023';
  end if;

  if char_length(normalized_reason) not between 5 and 2000 then
    raise exception 'Moderation reason must be between 5 and 2,000 characters' using errcode = '22023';
  end if;
  if char_length(normalized_notice) not between 5 and 1000 then
    raise exception 'User notice must be between 5 and 1,000 characters' using errcode = '22023';
  end if;

  -- Resolve & lock target in canonical order (post -> comment -> report)
  if p_target_type = 'post' then
    select * into post_row
    from public.community_posts
    where id = p_target_id
    for update;

    if not found then
      raise exception 'Target post not found' using errcode = '22023';
    end if;
    subject_id := post_row.author_id;

    if p_action_type = 'hide_content' then
      update public.community_posts
      set moderation_status = 'hidden',
          moderation_reason = left(normalized_reason, 1000),
          moderated_by = actor_id,
          moderated_at = now()
      where id = post_row.id;
    elsif p_action_type = 'remove_content' then
      update public.community_posts
      set moderation_status = 'removed',
          moderation_reason = left(normalized_reason, 1000),
          moderated_by = actor_id,
          moderated_at = now()
      where id = post_row.id;
    elsif p_action_type = 'restore_content' then
      update public.community_posts
      set moderation_status = 'visible',
          moderation_reason = null,
          moderated_by = actor_id,
          moderated_at = now()
      where id = post_row.id;
    elsif p_action_type = 'lock_thread' then
      update public.community_posts
      set is_locked = true,
          moderated_by = actor_id,
          moderated_at = now()
      where id = post_row.id;
    elsif p_action_type not in ('warning', 'mute_user') then
      raise exception 'Unsupported action for a post target' using errcode = '22023';
    end if;
  elsif p_target_type = 'comment' then
    select p.* into post_row
    from public.community_posts p
    join public.community_comments cm on cm.post_id = p.id
    where cm.id = p_target_id
    for update of p;

    select * into comment_row
    from public.community_comments
    where id = p_target_id
    for update;

    if not found then
      raise exception 'Target comment not found' using errcode = '22023';
    end if;
    subject_id := comment_row.author_id;

    if p_action_type = 'hide_content' then
      update public.community_comments
      set moderation_status = 'hidden',
          moderation_reason = left(normalized_reason, 1000),
          moderated_by = actor_id,
          moderated_at = now()
      where id = comment_row.id;
      if post_row.accepted_comment_id = comment_row.id then
        update public.community_posts
        set accepted_comment_id = null
        where id = post_row.id;
      end if;
    elsif p_action_type = 'remove_content' then
      update public.community_comments
      set moderation_status = 'removed',
          moderation_reason = left(normalized_reason, 1000),
          moderated_by = actor_id,
          moderated_at = now()
      where id = comment_row.id;
      -- Clear accepted answer pointer if removed comment was accepted
      if post_row.accepted_comment_id = comment_row.id then
        update public.community_posts
        set accepted_comment_id = null
        where id = post_row.id;
      end if;
    elsif p_action_type = 'restore_content' then
      update public.community_comments
      set moderation_status = 'visible',
          moderation_reason = null,
          moderated_by = actor_id,
          moderated_at = now()
      where id = comment_row.id;
    elsif p_action_type not in ('warning', 'mute_user') then
      raise exception 'Unsupported action for a comment target' using errcode = '22023';
    end if;
  else
    if p_action_type not in ('warning', 'mute_user') then
      raise exception 'User targets only support warning or mute_user actions' using errcode = '22023';
    end if;
    if not exists (select 1 from public.profiles where id = p_target_id) then
      raise exception 'Target user not found' using errcode = '22023';
    end if;
    subject_id := p_target_id;
  end if;

  if p_action_type = 'mute_user' then
    if subject_id is null then
      raise exception 'Cannot mute a deleted or unknown author' using errcode = '22023';
    end if;
    if coalesce(p_mute_hours, 0) not between 1 and 720 then
      raise exception 'Mute duration must be between 1 and 720 hours (30 days)' using errcode = '22023';
    end if;
    mute_expires := now() + make_interval(hours => p_mute_hours);
  end if;

  insert into public.community_moderation_actions (
    report_id, target_type, target_id, subject_user_id,
    action_type, reason, user_notice, expires_at, moderator_id
  ) values (
    p_report_id, p_target_type, p_target_id, subject_id,
    p_action_type, normalized_reason, normalized_notice, mute_expires, actor_id
  )
  returning id into action_id;

  -- Link the controlling moderation action ID to the affected target so older overturned appeals cannot undo newer decisions
  if p_target_type = 'post' then
    if p_action_type in ('hide_content', 'remove_content') then
      update public.community_posts
      set active_moderation_action_id = action_id
      where id = post_row.id;
    elsif p_action_type = 'restore_content' then
      update public.community_posts
      set active_moderation_action_id = null
      where id = post_row.id;
    elsif p_action_type = 'lock_thread' then
      update public.community_posts
      set active_lock_action_id = action_id
      where id = post_row.id;
    end if;
  elsif p_target_type = 'comment' then
    if p_action_type in ('hide_content', 'remove_content') then
      update public.community_comments
      set active_moderation_action_id = action_id
      where id = comment_row.id;
    elsif p_action_type = 'restore_content' then
      update public.community_comments
      set active_moderation_action_id = null
      where id = comment_row.id;
    end if;
  end if;

  if p_action_type = 'mute_user' then
    insert into public.community_user_restrictions (
      user_id, moderation_action_id, restriction_type, status, expires_at
    ) values (
      subject_id, action_id, 'mute', 'active', mute_expires
    );
  end if;

  if p_report_id is not null then
    declare
      linked_reporter_id uuid;
    begin
      update public.community_reports
      set status = 'resolved_action_taken',
          assigned_moderator_id = coalesce(assigned_moderator_id, actor_id),
          resolution_summary = coalesce(resolution_summary, 'Moderation action taken after review.'),
          resolved_by = actor_id,
          resolved_at = now()
      where id = p_report_id
        and target_type = p_target_type
        and target_id = p_target_id
      returning reporter_id into linked_reporter_id;

      if linked_reporter_id is null then
        raise exception 'Linked report was not found for this moderation target' using errcode = '22023';
      end if;

      insert into public.notifications (user_id, category, title, body, href)
      values (
        linked_reporter_id,
        'community',
        'Update on your community report',
        'Moderation action has been taken after reviewing your report.',
        '/community/appeals'
      );
    end;
  end if;

  -- Deliver mandatory user notice (even if community notification preferences are muted, moderation notices are delivered)
  if subject_id is not null then
    insert into public.notifications (user_id, category, title, body, href)
    values (
      subject_id,
      'community',
      'Community moderation notice (' || replace(p_action_type, '_', ' ') || ')',
      left(normalized_notice, 280),
      '/community/appeals'
    );
  end if;

  insert into public.audit_logs (actor_id, action, target_type, target_id, metadata)
  values (
    actor_id,
    'community_moderation.action_applied',
    'community_moderation_action',
    action_id::text,
    jsonb_build_object(
      'target_type', p_target_type,
      'target_id', p_target_id,
      'action_type', p_action_type,
      'report_id', p_report_id
    )
  );

  return action_id;
end;
$$;

revoke all on function public.apply_community_moderation_action(text, uuid, text, text, text, uuid, integer) from public, anon;
grant execute on function public.apply_community_moderation_action(text, uuid, text, text, text, uuid, integer) to authenticated;

-- 19. Participant RPC: Submit an appeal against a moderation action affecting the caller
create or replace function public.submit_community_appeal(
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
  action_row public.community_moderation_actions%rowtype;
  appeal_id uuid;
begin
  if auth.role() is distinct from 'authenticated' or actor_id is null then
    raise exception 'Sign in to submit a moderation appeal' using errcode = '42501';
  end if;

  if char_length(normalized_statement) not between 10 and 2000 then
    raise exception 'Appeal statement must be between 10 and 2,000 characters' using errcode = '22023';
  end if;

  select * into action_row
  from public.community_moderation_actions
  where id = p_moderation_action_id
  for update;

  if not found or action_row.subject_user_id is distinct from actor_id then
    raise exception 'Moderation action not found for your account' using errcode = '22023';
  end if;

  if action_row.action_type = 'restore_content' then
    raise exception 'Restoration actions cannot be appealed' using errcode = '22023';
  end if;

  begin
    insert into public.community_moderation_appeals (
      moderation_action_id, appellant_id, original_moderator_id, appeal_statement
    ) values (
      action_row.id, actor_id, action_row.moderator_id, normalized_statement
    )
    returning id into appeal_id;
  exception when unique_violation then
    raise exception 'An appeal has already been submitted for this moderation action' using errcode = '23505';
  end;

  insert into public.audit_logs (actor_id, action, target_type, target_id, metadata)
  values (
    actor_id,
    'community_appeal.submitted',
    'community_moderation_appeal',
    appeal_id::text,
    jsonb_build_object('moderation_action_id', action_row.id)
  );

  return appeal_id;
end;
$$;

revoke all on function public.submit_community_appeal(uuid, text) from public, anon;
grant execute on function public.submit_community_appeal(uuid, text) to authenticated;

-- 20. Moderator RPC: Review & resolve an appeal (STRICTLY by a DIFFERENT moderator, AAL2 + community.moderate)
create or replace function public.review_community_appeal(
  p_appeal_id uuid,
  p_decision text,
  p_review_decision_notes text
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor_id uuid := (select auth.uid());
  normalized_notes text := btrim(coalesce(p_review_decision_notes, ''));
  preview_action_id uuid;
  appeal_row public.community_moderation_appeals%rowtype;
  action_row public.community_moderation_actions%rowtype;
begin
  if not public.can_moderate_community_mfa() then
    raise exception 'Verified community moderation permission with MFA is required'
      using errcode = '42501';
  end if;

  if p_decision not in ('upheld', 'overturned') then
    raise exception 'Appeal decision must be upheld or overturned' using errcode = '22023';
  end if;

  if char_length(normalized_notes) not between 5 and 2000 then
    raise exception 'Appeal decision notes must be between 5 and 2,000 characters' using errcode = '22023';
  end if;

  -- Look up underlying target first so we lock in canonical order (post -> comment -> appeal)
  select moderation_action_id into preview_action_id
  from public.community_moderation_appeals
  where id = p_appeal_id;

  if preview_action_id is null then
    raise exception 'Moderation appeal not found' using errcode = '22023';
  end if;

  select * into action_row
  from public.community_moderation_actions
  where id = preview_action_id;

  if p_decision = 'overturned' and found then
    if action_row.target_type = 'post' then
      perform 1 from public.community_posts where id = action_row.target_id for update;
    elsif action_row.target_type = 'comment' then
      perform 1
      from public.community_posts p
      join public.community_comments cm on cm.post_id = p.id
      where cm.id = action_row.target_id
      for update of p;
      perform 1 from public.community_comments where id = action_row.target_id for update;
    end if;
  end if;

  select * into appeal_row
  from public.community_moderation_appeals
  where id = p_appeal_id
  for update;

  if not found then
    raise exception 'Moderation appeal not found' using errcode = '22023';
  end if;

  if appeal_row.status <> 'pending' then
    raise exception 'This appeal has already been reviewed' using errcode = '22023';
  end if;

  if appeal_row.original_moderator_id is not null
     and appeal_row.original_moderator_id = actor_id then
    raise exception 'Appeals must be reviewed by a different moderator than the original decision maker'
      using errcode = '42501';
  end if;

  if appeal_row.appellant_id = actor_id then
    raise exception 'You cannot review your own appeal' using errcode = '42501';
  end if;

  update public.community_moderation_appeals
  set status = p_decision,
      reviewer_id = actor_id,
      review_decision_notes = normalized_notes,
      reviewed_at = now()
  where id = p_appeal_id;

  -- Reverse underlying enforcement ONLY if this appealed action is still the active controlling decision
  if p_decision = 'overturned' and action_row.id is not null then
    if action_row.target_type = 'post' and action_row.action_type in ('hide_content', 'remove_content') then
      update public.community_posts
      set moderation_status = 'visible',
          moderation_reason = null,
          active_moderation_action_id = null,
          moderated_by = actor_id,
          moderated_at = now()
      where id = action_row.target_id
        and active_moderation_action_id = action_row.id;
    elsif action_row.target_type = 'post' and action_row.action_type = 'lock_thread' then
      update public.community_posts
      set is_locked = false,
          active_lock_action_id = null,
          moderated_by = actor_id,
          moderated_at = now()
      where id = action_row.target_id
        and active_lock_action_id = action_row.id;
    elsif action_row.target_type = 'comment' and action_row.action_type in ('hide_content', 'remove_content') then
      update public.community_comments
      set moderation_status = 'visible',
          moderation_reason = null,
          active_moderation_action_id = null,
          moderated_by = actor_id,
          moderated_at = now()
      where id = action_row.target_id
        and active_moderation_action_id = action_row.id;
    elsif action_row.action_type = 'mute_user' then
      update public.community_user_restrictions
      set status = 'lifted',
          lifted_by = actor_id,
          lifted_at = now()
      where moderation_action_id = action_row.id
        and status = 'active';
    end if;
  end if;

  insert into public.notifications (user_id, category, title, body, href)
  values (
    appeal_row.appellant_id,
    'community',
    'Moderation appeal ' || p_decision,
    left(normalized_notes, 280),
    '/community/appeals'
  );

  insert into public.audit_logs (actor_id, action, target_type, target_id, metadata)
  values (
    actor_id,
    'community_appeal.reviewed',
    'community_moderation_appeal',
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

revoke all on function public.review_community_appeal(uuid, text, text) from public, anon;
grant execute on function public.review_community_appeal(uuid, text, text) to authenticated;

-- 21. Moderator read-only paginated queue RPCs (strictly gated by active MFA moderator check)
create or replace function public.list_community_reports_for_moderation(
  p_limit integer default 50,
  p_offset integer default 0
)
returns table (
  id uuid,
  reporter_id uuid,
  target_type text,
  target_id uuid,
  category text,
  details text,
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
  safe_limit integer := least(greatest(coalesce(p_limit, 50), 1), 100);
  safe_offset integer := greatest(coalesce(p_offset, 0), 0);
begin
  if not public.can_moderate_community_mfa() then
    raise exception 'Active community moderator account with MFA is required' using errcode = '42501';
  end if;

  return query
  select
    r.id, r.reporter_id, r.target_type, r.target_id, r.category, r.details,
    r.evidence_snapshot, r.status, r.assigned_moderator_id, r.investigation_notes,
    r.resolution_summary, r.resolved_by, r.resolved_at, r.created_at, r.updated_at,
    count(*) over () as total_count
  from public.community_reports r
  order by
    case when r.status in ('open', 'investigating') then 0 else 1 end asc,
    case when r.status in ('open', 'investigating') then r.created_at end asc,
    r.resolved_at desc nulls last,
    r.created_at desc
  limit safe_limit
  offset safe_offset;
end;
$$;

revoke all on function public.list_community_reports_for_moderation(integer, integer) from public, anon;
grant execute on function public.list_community_reports_for_moderation(integer, integer) to authenticated;

create or replace function public.list_community_moderation_actions(
  p_limit integer default 50,
  p_offset integer default 0
)
returns table (
  id uuid,
  report_id uuid,
  target_type text,
  target_id uuid,
  subject_user_id uuid,
  action_type text,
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
  safe_limit integer := least(greatest(coalesce(p_limit, 50), 1), 100);
  safe_offset integer := greatest(coalesce(p_offset, 0), 0);
begin
  if not public.can_moderate_community_mfa() then
    raise exception 'Active community moderator account with MFA is required' using errcode = '42501';
  end if;

  return query
  select
    a.id, a.report_id, a.target_type, a.target_id, a.subject_user_id,
    a.action_type, a.reason, a.user_notice, a.expires_at, a.moderator_id, a.created_at,
    count(*) over () as total_count
  from public.community_moderation_actions a
  order by a.created_at desc
  limit safe_limit
  offset safe_offset;
end;
$$;

revoke all on function public.list_community_moderation_actions(integer, integer) from public, anon;
grant execute on function public.list_community_moderation_actions(integer, integer) to authenticated;

create or replace function public.list_community_appeals_for_moderation(
  p_limit integer default 50,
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
  action_target_type text,
  action_target_id uuid,
  action_reason text,
  action_user_notice text,
  action_created_at timestamptz,
  action_report_id uuid,
  report_category text,
  report_details text,
  report_evidence_snapshot jsonb,
  total_count bigint
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  safe_limit integer := least(greatest(coalesce(p_limit, 50), 1), 100);
  safe_offset integer := greatest(coalesce(p_offset, 0), 0);
begin
  if not public.can_moderate_community_mfa() then
    raise exception 'Active community moderator account with MFA is required' using errcode = '42501';
  end if;

  return query
  select
    ap.id, ap.moderation_action_id, ap.appellant_id, ap.original_moderator_id,
    ap.appeal_statement, ap.status, ap.reviewer_id, ap.review_decision_notes,
    ap.reviewed_at, ap.created_at, ap.updated_at,
    a.action_type,
    a.target_type as action_target_type,
    a.target_id as action_target_id,
    a.reason as action_reason,
    a.user_notice as action_user_notice,
    a.created_at as action_created_at,
    a.report_id as action_report_id,
    r.category as report_category,
    r.details as report_details,
    r.evidence_snapshot as report_evidence_snapshot,
    count(*) over () as total_count
  from public.community_moderation_appeals ap
  join public.community_moderation_actions a on a.id = ap.moderation_action_id
  left join public.community_reports r on r.id = a.report_id
  order by
    case when ap.status = 'pending' then 0 else 1 end asc,
    case when ap.status = 'pending' then ap.created_at end asc,
    ap.reviewed_at desc nulls last,
    ap.created_at desc
  limit safe_limit
  offset safe_offset;
end;
$$;

revoke all on function public.list_community_appeals_for_moderation(integer, integer) from public, anon;
grant execute on function public.list_community_appeals_for_moderation(integer, integer) to authenticated;

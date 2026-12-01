insert into public.permissions (key, description)
values ('announcements.approve', 'Approve sensitive club announcements for publication')
on conflict (key) do nothing;

insert into public.role_permissions (role_id, permission_id)
select r.id, p.id
from public.roles r
join public.permissions p on p.key = 'announcements.approve'
where r.key = 'president'
on conflict do nothing;

create table public.announcements (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(btrim(title)) between 3 and 160),
  summary text not null check (char_length(btrim(summary)) between 10 and 400),
  body text not null check (char_length(btrim(body)) between 10 and 8000),
  audience text not null default 'public'
    check (audience in ('public', 'registered', 'members', 'alumni')),
  sensitivity text not null default 'routine'
    check (sensitivity in ('routine', 'sensitive')),
  status text not null default 'draft'
    check (status in ('draft', 'pending_approval', 'scheduled', 'published', 'archived')),
  pinned boolean not null default false,
  scheduled_at timestamptz,
  published_at timestamptz,
  expires_at timestamptz,
  created_by uuid references auth.users(id) on delete set null,
  approved_by uuid references auth.users(id) on delete set null,
  approved_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (status <> 'scheduled' or scheduled_at is not null),
  check (expires_at is null or published_at is null or expires_at > published_at)
);

create index announcements_visible_idx
  on public.announcements (status, pinned desc, published_at desc, scheduled_at desc);

create table public.announcement_revisions (
  id bigint generated always as identity primary key,
  announcement_id uuid not null references public.announcements(id) on delete cascade,
  revision_number integer not null check (revision_number > 0),
  title text not null,
  summary text not null,
  body text not null,
  audience text not null,
  sensitivity text not null,
  edited_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  unique (announcement_id, revision_number)
);

create trigger announcements_set_updated_at
before update on public.announcements
for each row execute function public.set_updated_at();

create trigger announcements_audit
after insert or update or delete on public.announcements
for each row execute function public.record_security_audit();

alter table public.announcements enable row level security;
alter table public.announcement_revisions enable row level security;

revoke all on public.announcements, public.announcement_revisions from anon, authenticated;

create or replace function public.can_view_announcement(
  target_audience text,
  target_status text,
  target_scheduled_at timestamptz,
  target_expires_at timestamptz
)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select
    (
      target_status = 'published'
      or (target_status = 'scheduled' and target_scheduled_at is not null and target_scheduled_at <= now())
    )
    and (target_expires_at is null or target_expires_at > now())
    and (
      target_audience = 'public'
      or (
        target_audience = 'registered'
        and auth.role() = 'authenticated'
        and (select auth.uid()) is not null
        and exists (
          select 1 from auth.users user_row
          where user_row.id = (select auth.uid())
            and user_row.email_confirmed_at is not null
        )
      )
      or (
        target_audience = 'members'
        and auth.role() = 'authenticated'
        and public.is_active_member((select auth.uid()))
      )
      or (
        target_audience = 'alumni'
        and auth.role() = 'authenticated'
        and exists (
          select 1 from public.memberships m
          where m.user_id = (select auth.uid())
            and m.status = 'alumni'
        )
      )
    );
$$;

revoke execute on function public.can_view_announcement(text, text, timestamptz, timestamptz) from public, anon, authenticated;

create or replace function public.list_visible_announcements(target_limit integer default 20)
returns table (
  announcement_id uuid,
  title text,
  summary text,
  body text,
  audience text,
  pinned boolean,
  published_at timestamptz,
  expires_at timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  safe_limit integer := least(greatest(coalesce(target_limit, 20), 1), 50);
begin
  return query
  select a.id,
         a.title,
         a.summary,
         a.body,
         a.audience,
         a.pinned,
         coalesce(a.published_at, a.scheduled_at, a.created_at),
         a.expires_at
  from public.announcements a
  where public.can_view_announcement(a.audience, a.status, a.scheduled_at, a.expires_at)
  order by a.pinned desc, coalesce(a.published_at, a.scheduled_at, a.created_at) desc
  limit safe_limit;
end;
$$;

drop function if exists public.list_admin_announcements();

create or replace function public.list_admin_announcements(
  target_offset integer,
  target_limit integer
)
returns table (
  announcement_id uuid,
  title text,
  summary text,
  body text,
  audience text,
  sensitivity text,
  status text,
  pinned boolean,
  scheduled_at timestamptz,
  published_at timestamptz,
  expires_at timestamptz,
  created_by_name text,
  approved_by_name text,
  approved_at timestamptz,
  revision_count bigint,
  created_at timestamptz,
  updated_at timestamptz
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  safe_offset integer := greatest(coalesce(target_offset, 0), 0);
  safe_limit integer := least(greatest(coalesce(target_limit, 100), 1), 100);
begin
  if auth.role() is distinct from 'authenticated'
     or (select auth.uid()) is null
     or not (
       public.has_permission('announcements.manage')
       or public.has_permission('announcements.approve')
     ) then
    raise exception 'Announcement management permission is required'
      using errcode = '42501';
  end if;

  return query
  select a.id,
         a.title,
         a.summary,
         a.body,
         a.audience,
         a.sensitivity,
         a.status,
         a.pinned,
         a.scheduled_at,
         a.published_at,
         a.expires_at,
         coalesce(creator_profile.display_name, creator_user.email::text),
         coalesce(approver_profile.display_name, approver_user.email::text),
         a.approved_at,
         (select count(*) from public.announcement_revisions r where r.announcement_id = a.id),
         a.created_at,
         a.updated_at
  from public.announcements a
  left join auth.users creator_user on creator_user.id = a.created_by
  left join public.profiles creator_profile on creator_profile.id = a.created_by
  left join auth.users approver_user on approver_user.id = a.approved_by
  left join public.profiles approver_profile on approver_profile.id = a.approved_by
  order by a.pinned desc, a.updated_at desc
  limit safe_limit
  offset safe_offset;
end;
$$;

create or replace function public.list_admin_announcements()
returns table (
  announcement_id uuid,
  title text,
  summary text,
  body text,
  audience text,
  sensitivity text,
  status text,
  pinned boolean,
  scheduled_at timestamptz,
  published_at timestamptz,
  expires_at timestamptz,
  created_by_name text,
  approved_by_name text,
  approved_at timestamptz,
  revision_count bigint,
  created_at timestamptz,
  updated_at timestamptz
)
language sql
security definer
set search_path = ''
as $$
  select * from public.list_admin_announcements(0, 100);
$$;

create or replace function public.save_announcement(
  target_announcement_id uuid,
  target_title text,
  target_summary text,
  target_body text,
  target_audience text,
  target_sensitivity text,
  target_expires_at timestamptz default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor_id uuid := (select auth.uid());
  resolved_id uuid;
  next_revision integer;
  existing_scheduled_at timestamptz;
begin
  if auth.role() is distinct from 'authenticated'
     or actor_id is null
     or not public.has_permission('announcements.manage') then
    raise exception 'Announcement management permission is required'
      using errcode = '42501';
  end if;

  if char_length(btrim(coalesce(target_title, ''))) not between 3 and 160
     or char_length(btrim(coalesce(target_summary, ''))) not between 10 and 400
     or char_length(btrim(coalesce(target_body, ''))) not between 10 and 8000
     or target_audience not in ('public', 'registered', 'members', 'alumni')
     or target_sensitivity not in ('routine', 'sensitive') then
    raise exception 'Provide valid announcement title, summary, body, audience, and sensitivity'
      using errcode = '22023';
  end if;

  if target_announcement_id is null then
    if target_expires_at is not null and target_expires_at <= now() then
      raise exception 'Expiration time must be in the future'
        using errcode = '22023';
    end if;
    insert into public.announcements (
      title, summary, body, audience, sensitivity, status, expires_at, created_by
    ) values (
      btrim(target_title), btrim(target_summary), btrim(target_body),
      target_audience, target_sensitivity, 'draft', target_expires_at, actor_id
    )
    returning id into resolved_id;
  else
    select scheduled_at into existing_scheduled_at
    from public.announcements
    where id = target_announcement_id;

    if not found then
      raise exception 'Announcement was not found'
        using errcode = '22023';
    end if;

    if target_expires_at is not null and target_expires_at <= coalesce(existing_scheduled_at, now()) then
      raise exception 'Expiration time must be after publication time'
        using errcode = '22023';
    end if;

    update public.announcements
    set title = btrim(target_title),
        summary = btrim(target_summary),
        body = btrim(target_body),
        audience = target_audience,
        sensitivity = target_sensitivity,
        expires_at = target_expires_at,
        status = case
          when target_sensitivity = 'sensitive' and status in ('published', 'scheduled') then 'pending_approval'
          else status
        end,
        approved_by = case
          when target_sensitivity = 'sensitive' and status in ('published', 'scheduled') then null
          else approved_by
        end,
        approved_at = case
          when target_sensitivity = 'sensitive' and status in ('published', 'scheduled') then null
          else approved_at
        end
    where id = target_announcement_id
    returning id into resolved_id;

    if resolved_id is null then
      raise exception 'Announcement was not found'
        using errcode = '22023';
    end if;
  end if;

  select coalesce(max(revision_number), 0) + 1
  into next_revision
  from public.announcement_revisions
  where announcement_id = resolved_id;

  insert into public.announcement_revisions (
    announcement_id, revision_number, title, summary, body, audience, sensitivity, edited_by
  ) values (
    resolved_id, next_revision, btrim(target_title), btrim(target_summary),
    btrim(target_body), target_audience, target_sensitivity, actor_id
  );

  return resolved_id;
end;
$$;

create or replace function public.publish_announcement(
  target_announcement_id uuid,
  target_scheduled_at timestamptz default null
)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor_id uuid := (select auth.uid());
  item public.announcements%rowtype;
  next_status text;
  latest_editor uuid;
begin
  if auth.role() is distinct from 'authenticated'
     or actor_id is null
     or not public.has_permission('announcements.manage') then
    raise exception 'Announcement management permission is required'
      using errcode = '42501';
  end if;

  select * into item
  from public.announcements
  where id = target_announcement_id
  for update;

  if not found then
    raise exception 'Announcement was not found'
      using errcode = '22023';
  end if;

  select edited_by into latest_editor
  from public.announcement_revisions
  where announcement_id = item.id
  order by revision_number desc
  limit 1;

  if item.status = 'archived' then
    raise exception 'Archived announcements cannot be published directly'
      using errcode = '22023';
  end if;

  if target_scheduled_at is not null and target_scheduled_at <= now() then
    raise exception 'Scheduled publication time must be in the future'
      using errcode = '22023';
  end if;

  if item.expires_at is not null and item.expires_at <= coalesce(target_scheduled_at, now()) then
    raise exception 'Expiration time must be after publication time'
      using errcode = '22023';
  end if;

  if item.sensitivity = 'sensitive'
     and (not public.has_permission('announcements.approve') or item.created_by = actor_id or latest_editor = actor_id) then
    update public.announcements
    set status = 'pending_approval',
        scheduled_at = target_scheduled_at,
        published_at = null,
        approved_by = null,
        approved_at = null
    where id = item.id;
    return 'pending_approval';
  end if;

  next_status := case when target_scheduled_at is not null then 'scheduled' else 'published' end;

  update public.announcements
  set status = next_status,
      scheduled_at = target_scheduled_at,
      published_at = case when next_status = 'published' then now() else null end,
      approved_by = case when item.sensitivity = 'sensitive' then actor_id else approved_by end,
      approved_at = case when item.sensitivity = 'sensitive' then now() else approved_at end
  where id = item.id;

  return next_status;
end;
$$;

create or replace function public.approve_announcement(target_announcement_id uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor_id uuid := (select auth.uid());
  item public.announcements%rowtype;
  next_status text;
  latest_editor uuid;
begin
  if auth.role() is distinct from 'authenticated'
     or actor_id is null
     or not public.has_permission('announcements.approve') then
    raise exception 'Announcement approval permission is required'
      using errcode = '42501';
  end if;

  select * into item
  from public.announcements
  where id = target_announcement_id
  for update;

  if not found then
    raise exception 'Announcement was not found'
      using errcode = '22023';
  end if;

  select edited_by into latest_editor
  from public.announcement_revisions
  where announcement_id = item.id
  order by revision_number desc
  limit 1;

  if item.status <> 'pending_approval' then
    raise exception 'Only pending announcements can be approved'
      using errcode = '22023';
  end if;

  if item.expires_at is not null and item.expires_at <= now() then
    raise exception 'Expired announcements cannot be approved'
      using errcode = '22023';
  end if;

  if item.created_by = actor_id or latest_editor = actor_id then
    raise exception 'Announcement authors cannot approve their own announcements'
      using errcode = '42501';
  end if;

  next_status := case
    when item.scheduled_at is not null and item.scheduled_at > now() then 'scheduled'
    else 'published'
  end;

  update public.announcements
  set status = next_status,
      published_at = case when next_status = 'published' then now() else null end,
      approved_by = actor_id,
      approved_at = now()
  where id = item.id;

  return next_status;
end;
$$;

create or replace function public.archive_announcement(target_announcement_id uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.role() is distinct from 'authenticated'
     or (select auth.uid()) is null
     or not public.has_permission('announcements.manage') then
    raise exception 'Announcement management permission is required'
      using errcode = '42501';
  end if;

  update public.announcements
  set status = 'archived',
      pinned = false
  where id = target_announcement_id;

  if not found then
    raise exception 'Announcement was not found'
      using errcode = '22023';
  end if;

  return true;
end;
$$;

create or replace function public.toggle_announcement_pin(
  target_announcement_id uuid,
  target_pinned boolean
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.role() is distinct from 'authenticated'
     or (select auth.uid()) is null
     or not public.has_permission('announcements.manage') then
    raise exception 'Announcement management permission is required'
      using errcode = '42501';
  end if;

  update public.announcements
  set pinned = coalesce(target_pinned, false)
  where id = target_announcement_id;

  if not found then
    raise exception 'Announcement was not found'
      using errcode = '22023';
  end if;

  return true;
end;
$$;

revoke execute on function public.list_visible_announcements(integer) from public;
revoke execute on function public.list_admin_announcements(integer, integer) from public, anon;
revoke execute on function public.list_admin_announcements() from public, anon;
revoke execute on function public.save_announcement(uuid, text, text, text, text, text, timestamptz) from public, anon;
revoke execute on function public.publish_announcement(uuid, timestamptz) from public, anon;
revoke execute on function public.approve_announcement(uuid) from public, anon;
revoke execute on function public.archive_announcement(uuid) from public, anon;
revoke execute on function public.toggle_announcement_pin(uuid, boolean) from public, anon;

grant execute on function public.list_visible_announcements(integer) to anon, authenticated;
grant execute on function public.list_admin_announcements(integer, integer) to authenticated;
grant execute on function public.list_admin_announcements() to authenticated;
grant execute on function public.save_announcement(uuid, text, text, text, text, text, timestamptz) to authenticated;
grant execute on function public.publish_announcement(uuid, timestamptz) to authenticated;
grant execute on function public.approve_announcement(uuid) to authenticated;
grant execute on function public.archive_announcement(uuid) to authenticated;
grant execute on function public.toggle_announcement_pin(uuid, boolean) to authenticated;

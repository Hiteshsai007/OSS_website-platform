create table public.event_registration_status_history (
  id bigint generated always as identity primary key,
  registration_id uuid not null references public.event_registrations(id) on delete cascade,
  event_id uuid not null references public.events(id) on delete cascade,
  from_status text check (
    from_status is null
    or from_status in (
      'registered', 'pending_approval', 'waitlisted', 'approved',
      'rejected', 'cancelled', 'attended', 'absent'
    )
  ),
  to_status text not null check (
    to_status in (
      'registered', 'pending_approval', 'waitlisted', 'approved',
      'rejected', 'cancelled', 'attended', 'absent'
    )
  ),
  actor_id uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);

create index event_registration_status_history_registration_idx
  on public.event_registration_status_history (registration_id, created_at desc, id desc);
create index event_registration_status_history_event_idx
  on public.event_registration_status_history (event_id, created_at desc, id desc);

alter table public.event_registration_status_history enable row level security;

create policy event_registration_status_history_manager_read
on public.event_registration_status_history for select to authenticated
using (public.has_permission('events.manage'));

revoke all on public.event_registration_status_history from public, anon, authenticated;
grant select on public.event_registration_status_history to authenticated;

create or replace function public.prevent_event_registration_status_history_update()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.id is not distinct from old.id
     and new.registration_id is not distinct from old.registration_id
     and new.event_id is not distinct from old.event_id
     and new.from_status is not distinct from old.from_status
     and new.to_status is not distinct from old.to_status
     and new.created_at is not distinct from old.created_at
     and old.actor_id is not null
     and new.actor_id is null
     and not exists (
       select 1
       from auth.users u
       where u.id = old.actor_id
     ) then
    return new;
  end if;

  raise exception 'Event registration status history is append-only'
    using errcode = '42501';
end;
$$;

create trigger event_registration_status_history_no_update
before update on public.event_registration_status_history
for each row execute function public.prevent_event_registration_status_history_update();

insert into public.event_registration_status_history (
  registration_id,
  event_id,
  from_status,
  to_status,
  actor_id,
  created_at
)
select
  r.id,
  r.event_id,
  null,
  r.status,
  case
    when r.status in ('attended', 'absent') then null
    when r.status in ('approved', 'rejected') then coalesce(r.reviewed_by, r.user_id)
    else r.user_id
  end,
  case
    when r.status in ('approved', 'rejected') then coalesce(r.reviewed_at, r.updated_at, r.registered_at)
    else coalesce(r.updated_at, r.registered_at)
  end
from public.event_registrations r
where not exists (
  select 1
  from public.event_registration_status_history h
  where h.registration_id = r.id
);

insert into public.notification_preferences (user_id, category)
select p.id, 'events'
from public.profiles p
on conflict (user_id, category) do nothing;

create or replace function public.record_event_registration_status_history()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    insert into public.event_registration_status_history (
      registration_id,
      event_id,
      from_status,
      to_status,
      actor_id
    ) values (
      new.id,
      new.event_id,
      null,
      new.status,
      coalesce((select auth.uid()), new.reviewed_by, new.user_id)
    );
  elsif old.status is distinct from new.status then
    insert into public.event_registration_status_history (
      registration_id,
      event_id,
      from_status,
      to_status,
      actor_id
    ) values (
      new.id,
      new.event_id,
      old.status,
      new.status,
      coalesce((select auth.uid()), new.reviewed_by)
    );
  end if;

  return new;
end;
$$;

create trigger event_registrations_record_status_history
after insert or update of status on public.event_registrations
for each row execute function public.record_event_registration_status_history();

create or replace function public.list_event_registration_status_history(
  target_event_id uuid,
  before_created_at timestamptz default null,
  before_id bigint default null,
  page_limit integer default 1000
)
returns table (
  id bigint,
  registration_id uuid,
  event_id uuid,
  from_status text,
  to_status text,
  actor_id uuid,
  actor_display_name text,
  created_at timestamptz
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  resolved_limit integer := least(greatest(coalesce(page_limit, 1000), 1), 1000);
begin
  if auth.role() is distinct from 'authenticated'
     or (select auth.uid()) is null
     or not public.has_permission('events.manage') then
    raise exception 'Event-management permission is required'
      using errcode = '42501';
  end if;

  return query
  select
    h.id,
    h.registration_id,
    h.event_id,
    h.from_status,
    h.to_status,
    h.actor_id,
    p.display_name as actor_display_name,
    h.created_at
  from public.event_registration_status_history h
  left join public.profiles p on p.id = h.actor_id
  where h.event_id = target_event_id
    and (
      before_created_at is null
      or (
        before_id is not null
        and (h.created_at, h.id) < (before_created_at, before_id)
      )
      or (
        before_id is null
        and h.created_at < before_created_at
      )
    )
  order by h.created_at desc, h.id desc
  limit resolved_limit;
end;
$$;

revoke all on function public.list_event_registration_status_history(uuid, timestamptz, bigint, integer) from public, anon, authenticated;
grant execute on function public.list_event_registration_status_history(uuid, timestamptz, bigint, integer) to authenticated;

create or replace function public.notify_event_operational_update()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  is_cancelled boolean := (
    new.status = 'cancelled' and old.status is distinct from 'cancelled'
  );
  schedule_changed boolean := (
    new.starts_at is distinct from old.starts_at
    or new.ends_at is distinct from old.ends_at
  );
  location_changed boolean := (
    new.location is distinct from old.location
  );
  notification_title text;
  notification_body text;
  trimmed_location text := nullif(btrim(new.location), '');
begin
  if is_cancelled then
    notification_title := 'Event cancelled';
    notification_body := 'The event ' || new.title || ' has been cancelled.';
  elsif new.status not in ('draft', 'cancelled') and (schedule_changed or location_changed) then
    if schedule_changed and location_changed then
      notification_title := 'Event schedule and location updated';
      notification_body := 'The schedule and location for ' || new.title || ' have been updated.';
    elsif schedule_changed then
      notification_title := 'Event rescheduled';
      notification_body := 'The schedule for ' || new.title || ' has been updated.';
    else
      notification_title := 'Event location updated';
      notification_body := case
        when trimmed_location is not null
          then 'The location for ' || new.title || ' was updated to ' || trimmed_location || '.'
        else 'The location for ' || new.title || ' has been updated.'
      end;
    end if;
  else
    return new;
  end if;

  insert into public.notifications (user_id, category, title, body, href)
  select
    r.user_id,
    'events',
    notification_title,
    notification_body,
    '/dashboard/events'
  from public.event_registrations r
  join public.notification_preferences np
    on np.user_id = r.user_id
   and np.category = 'events'
   and np.in_app_enabled
  where r.event_id = new.id
    and r.status in ('registered', 'approved', 'pending_approval', 'waitlisted');

  return new;
end;
$$;

create trigger events_notify_operational_updates
after update of status, starts_at, ends_at, location on public.events
for each row
when (
  (new.status = 'cancelled' and old.status is distinct from 'cancelled')
  or (
    new.status not in ('draft', 'cancelled')
    and (
      new.starts_at is distinct from old.starts_at
      or new.ends_at is distinct from old.ends_at
      or new.location is distinct from old.location
    )
  )
)
execute function public.notify_event_operational_update();

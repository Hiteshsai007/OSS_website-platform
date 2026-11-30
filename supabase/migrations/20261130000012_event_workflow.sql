create table public.events (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique
    check (slug = lower(slug) and slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  title text not null check (length(trim(title)) > 0),
  summary text not null check (length(trim(summary)) > 0),
  description text not null default '',
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  location text not null default '',
  format text not null default 'in_person' check (format in ('in_person', 'online', 'hybrid')),
  eligibility text not null default 'public' check (eligibility in ('public', 'members')),
  status text not null default 'draft' check (status in ('draft', 'published', 'cancelled', 'completed')),
  capacity integer check (capacity is null or capacity > 0),
  waitlist_enabled boolean not null default false,
  approval_required boolean not null default false,
  registration_opens_at timestamptz not null default now(),
  registration_closes_at timestamptz,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (ends_at > starts_at),
  check (registration_closes_at is null or registration_closes_at <= starts_at)
);

create index events_public_schedule_idx
  on public.events (starts_at)
  where status = 'published';

create table public.event_registrations (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.events(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  status text not null check (status in (
    'registered', 'pending_approval', 'waitlisted', 'approved',
    'rejected', 'cancelled', 'attended', 'absent'
  )),
  registered_at timestamptz not null default now(),
  reviewed_by uuid references auth.users(id) on delete set null,
  reviewed_at timestamptz,
  updated_at timestamptz not null default now(),
  unique (event_id, user_id)
);

create index event_registrations_event_status_idx
  on public.event_registrations (event_id, status, registered_at);
create index event_registrations_user_idx
  on public.event_registrations (user_id, registered_at desc);

alter table public.events enable row level security;
alter table public.event_registrations enable row level security;

create policy events_public_read
on public.events for select to anon, authenticated
using (status = 'published');

create policy events_manager_read
on public.events for select to authenticated
using (public.has_permission('events.manage'));

create policy events_manager_insert
on public.events for insert to authenticated
with check (
  public.has_permission('events.manage')
  and (created_by is null or created_by = (select auth.uid()))
);

create policy events_manager_update
on public.events for update to authenticated
using (public.has_permission('events.manage'))
with check (public.has_permission('events.manage'));

create policy event_registrations_owner_read
on public.event_registrations for select to authenticated
using (user_id = (select auth.uid()));

create policy event_registrations_manager_read
on public.event_registrations for select to authenticated
using (public.has_permission('events.manage'));

create policy event_registrations_manager_update
on public.event_registrations for update to authenticated
using (public.has_permission('events.manage'))
with check (public.has_permission('events.manage'));

create trigger events_set_updated_at
before update on public.events
for each row execute function public.set_updated_at();

create trigger events_audit
after insert or update or delete on public.events
for each row execute function public.record_security_audit();

create trigger event_registrations_set_updated_at
before update on public.event_registrations
for each row execute function public.set_updated_at();

create trigger event_registrations_audit
after insert or update or delete on public.event_registrations
for each row execute function public.record_security_audit();

revoke all on public.events, public.event_registrations from anon, authenticated;
grant select on public.events to anon, authenticated;
grant insert, update on public.events to authenticated;
grant select, update on public.event_registrations to authenticated;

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

create or replace function public.cancel_event_registration(target_event_id uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  target_event public.events%rowtype;
  waitlisted_registration_id uuid;
  seat_count integer;
begin
  if auth.role() is distinct from 'authenticated' or (select auth.uid()) is null then
    raise exception 'Sign in to manage your event registration'
      using errcode = '42501';
  end if;

  select *
  into target_event
  from public.events e
  where e.id = target_event_id
  for update;

  if not found or target_event.starts_at <= now() then
    raise exception 'No active registration can be cancelled'
      using errcode = '22023';
  end if;

  update public.event_registrations r
  set status = 'cancelled',
      reviewed_by = null,
      reviewed_at = null
  where r.event_id = target_event.id
    and r.user_id = (select auth.uid())
    and r.status in ('registered', 'pending_approval', 'waitlisted', 'approved');

  if not found then
    raise exception 'No active registration can be cancelled'
      using errcode = '22023';
  end if;

  if target_event.capacity is not null and target_event.waitlist_enabled then
    select count(*)::integer
    into seat_count
    from public.event_registrations r
    where r.event_id = target_event.id
      and r.status in ('registered', 'pending_approval', 'approved', 'attended', 'absent');

    if seat_count < target_event.capacity then
      select r.id
      into waitlisted_registration_id
      from public.event_registrations r
      where r.event_id = target_event.id
        and r.status = 'waitlisted'
      order by r.registered_at
      limit 1
      for update skip locked;

      if waitlisted_registration_id is not null then
        update public.event_registrations
        set status = case
          when target_event.approval_required then 'pending_approval'
          else 'registered'
        end
        where id = waitlisted_registration_id;
      end if;
    end if;
  end if;

  return true;
end;
$$;

revoke execute on function public.register_for_event(uuid) from public, anon;
revoke execute on function public.cancel_event_registration(uuid) from public, anon;
grant execute on function public.register_for_event(uuid) to authenticated;
grant execute on function public.cancel_event_registration(uuid) to authenticated;

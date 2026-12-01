create or replace function public.mark_event_attendance(
  target_event_id uuid,
  target_registration_id uuid,
  target_status text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor_id uuid := (select auth.uid());
  event_record public.events%rowtype;
  registration public.event_registrations%rowtype;
begin
  if actor_id is null or not public.has_permission('events.manage') then
    raise exception 'Event-management permission is required'
      using errcode = '42501';
  end if;

  if target_status is null or target_status not in ('attended', 'absent') then
    raise exception 'Attendance status must be attended or absent'
      using errcode = '22023';
  end if;

  select * into event_record
  from public.events
  where id = target_event_id
  for share;

  if not found then
    raise exception 'Event was not found'
      using errcode = '22023';
  end if;

  if event_record.status = 'cancelled' then
    raise exception 'Attendance cannot be recorded for a cancelled event'
      using errcode = '22023';
  end if;

  if event_record.ends_at > now() then
    raise exception 'Attendance can only be recorded after the event ends'
      using errcode = '22023';
  end if;

  select * into registration
  from public.event_registrations
  where id = target_registration_id
    and event_id = target_event_id
  for update;

  if not found then
    raise exception 'Event registration was not found'
      using errcode = '22023';
  end if;

  if registration.status not in ('registered', 'approved', 'attended', 'absent') then
    raise exception 'Only confirmed registrations can be marked for attendance'
      using errcode = '22023';
  end if;

  update public.event_registrations
  set status = target_status
  where id = registration.id;
end;
$$;

revoke execute on function public.mark_event_attendance(uuid, uuid, text) from public, anon;
grant execute on function public.mark_event_attendance(uuid, uuid, text) to authenticated;

create or replace function public.notify_event_attendance_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  event_title text;
begin
  if new.status not in ('attended', 'absent')
     or new.status is not distinct from old.status
     or not exists (
       select 1
       from public.notification_preferences np
       where np.user_id = new.user_id
         and np.category = 'attendance'
         and np.in_app_enabled
     ) then
    return new;
  end if;

  select e.title into event_title
  from public.events e
  where e.id = new.event_id;

  insert into public.notifications (user_id, category, title, body, href)
  values (
    new.user_id,
    'attendance',
    case when new.status = 'attended' then 'Attendance recorded' else 'Attendance updated' end,
    case
      when new.status = 'attended' then 'Your attendance was recorded for ' || event_title || '.'
      else 'Your attendance was marked absent for ' || event_title || '. Contact the club if this is incorrect.'
    end,
    '/dashboard/events'
  );

  return new;
end;
$$;

create trigger event_registrations_notify_attendance
after update of status on public.event_registrations
for each row
when (
  old.status is distinct from new.status
  and new.status in ('attended', 'absent')
)
execute function public.notify_event_attendance_change();

revoke update on public.event_registrations from authenticated;

create or replace function public.review_event_registration(
  target_event_id uuid,
  target_registration_id uuid,
  target_decision text
)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor_id uuid := (select auth.uid());
  event_record public.events%rowtype;
  registration public.event_registrations%rowtype;
  next_status text;
  active_registration_count integer;
  waitlisted_registration_id uuid;
  waitlisted_user_id uuid;
  waitlisted_status text;
begin
  if actor_id is null or not public.has_permission('events.manage') then
    raise exception 'Event-management permission is required'
      using errcode = '42501';
  end if;

  if target_decision is null or target_decision not in ('approve', 'reject') then
    raise exception 'Registration decision must be approve or reject'
      using errcode = '22023';
  end if;

  select * into event_record
  from public.events
  where id = target_event_id
  for update;

  if not found then
    raise exception 'Event was not found'
      using errcode = '22023';
  end if;

  if event_record.status = 'cancelled' or event_record.starts_at <= now() then
    raise exception 'Registrations can only be reviewed before a non-cancelled event starts'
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

  if registration.status <> 'pending_approval' then
    raise exception 'Only pending registrations can be reviewed'
      using errcode = '22023';
  end if;

  next_status := case target_decision
    when 'approve' then 'approved'
    else 'rejected'
  end;

  update public.event_registrations
  set status = next_status,
      reviewed_by = actor_id,
      reviewed_at = now()
  where id = registration.id;

  if exists (
    select 1
    from public.notification_preferences
    where user_id = registration.user_id
      and category = 'events'
      and in_app_enabled
  ) then
    insert into public.notifications (user_id, category, title, body, href)
    values (
      registration.user_id,
      'events',
      case when next_status = 'approved' then 'Event registration approved' else 'Event registration declined' end,
      case
        when next_status = 'approved' then 'Your registration for ' || event_record.title || ' was approved.'
        else 'Your registration for ' || event_record.title || ' was declined.'
      end,
      '/dashboard/events'
    );
  end if;

  if target_decision = 'reject' and event_record.waitlist_enabled then
    select count(*)::integer
    into active_registration_count
    from public.event_registrations
    where event_id = target_event_id
      and status in ('registered', 'pending_approval', 'approved', 'attended', 'absent');

    if event_record.capacity is null or active_registration_count < event_record.capacity then
      select id, user_id
      into waitlisted_registration_id, waitlisted_user_id
      from public.event_registrations
      where event_id = target_event_id
        and status = 'waitlisted'
      order by registered_at, id
      limit 1
      for update skip locked;

      if waitlisted_registration_id is not null then
        waitlisted_status := case
          when event_record.approval_required then 'pending_approval'
          else 'registered'
        end;

        update public.event_registrations
        set status = waitlisted_status,
            reviewed_by = null,
            reviewed_at = null
        where id = waitlisted_registration_id;

        if exists (
          select 1
          from public.notification_preferences
          where user_id = waitlisted_user_id
            and category = 'events'
            and in_app_enabled
        ) then
          insert into public.notifications (user_id, category, title, body, href)
          values (
            waitlisted_user_id,
            'events',
            case
              when waitlisted_status = 'pending_approval' then 'Waitlist place available for review'
              else 'Waitlist place confirmed'
            end,
            case
              when waitlisted_status = 'pending_approval' then 'Your place for ' || event_record.title || ' is awaiting organizer approval.'
              else 'A place opened for ' || event_record.title || ' and your registration is confirmed.'
            end,
            '/dashboard/events'
          );
        end if;
      end if;
    end if;
  end if;

  return next_status;
end;
$$;

revoke all on function public.review_event_registration(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.review_event_registration(uuid, uuid, text) to authenticated;

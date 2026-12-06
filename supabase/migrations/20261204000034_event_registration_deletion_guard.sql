-- Preserve the registration workflow while preventing post-deletion writes.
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

  -- Anonymized and deletion-pending accounts must not create new registration
  -- records. Serialize with deletion and recheck the status after any wait.
  perform 1 from public.profiles p where p.id = (select auth.uid())
    and p.account_status not in ('deletion_pending', 'deleted') for share;
  if not found then
    raise exception 'Account is not available for registration' using errcode = '42501';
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


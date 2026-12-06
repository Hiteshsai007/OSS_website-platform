-- Personal confirmation for a new registration or re-registration. Existing
-- review and waitlist-promotion notifications remain in their own workflows.
create function public.notify_event_registration_confirmation()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.status not in ('registered', 'pending_approval', 'waitlisted') then return new; end if;
  if tg_op = 'UPDATE' and old.status not in ('cancelled', 'rejected') then return new; end if;
  -- Serialize with profile deletion to avoid creating a personal notice after
  -- the account's deletion cleanup has already run.
  perform 1 from public.profiles p where p.id = new.user_id and p.account_status = 'active' for share;
  if not found or not exists (select 1 from auth.users u
    where u.id = new.user_id and u.email_confirmed_at is not null) then
    return new;
  end if;
  if not coalesce((select pref.in_app_enabled from public.notification_preferences pref
    where pref.user_id = new.user_id and pref.category = 'events'), true) then return new; end if;
  insert into public.notifications(user_id, category, title, body, href, priority)
  values (new.user_id, 'events', 'Event registration received',
    case new.status
      when 'registered' then 'Your event registration is confirmed.'
      when 'pending_approval' then 'Your event registration is awaiting approval.'
      else 'Your event registration is on the waitlist.'
    end, '/dashboard/events', 'informational');
  return new;
end;
$$;
revoke all on function public.notify_event_registration_confirmation() from public, anon, authenticated;
create trigger event_registration_confirmation_notice
after insert or update of status on public.event_registrations
for each row execute function public.notify_event_registration_confirmation();

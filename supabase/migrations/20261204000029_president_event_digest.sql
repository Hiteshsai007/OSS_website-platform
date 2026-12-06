-- First digest source: routine event registrations. This intentionally does
-- not claim to be the full cross-platform digest. It is inert unless a trusted
-- scheduler calls process_president_event_digests.
alter table public.notifications add column required_role text;
create policy notification_role_scope_read
on public.notifications as restrictive for select to authenticated
using (required_role is null or (public.current_platform_role() = required_role and public.has_permission('admin.access')));
create policy notification_role_scope_update
on public.notifications as restrictive for update to authenticated
using (required_role is null or (public.current_platform_role() = required_role and public.has_permission('admin.access')))
with check (required_role is null or (public.current_platform_role() = required_role and public.has_permission('admin.access')));

-- Prospective recipient eligibility does not require a live session, but must
-- match both permissions enforced by the notification's read policies.
create function public.president_event_digest_eligible(target uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from auth.users u join public.profiles p on p.id = u.id
    where u.id = target and u.email_confirmed_at is not null and p.account_status = 'active'
      and public.rbac_github_eligible_role(u.id) = 'president'
  ) and (select count(distinct perm.key) = 2
    from public.roles r
    join public.role_permissions rp on rp.role_id = r.id
    join public.permissions perm on perm.id = rp.permission_id
    where r.key = 'president' and perm.key in ('events.manage', 'admin.access'));
$$;
revoke all on function public.president_event_digest_eligible(uuid) from public, anon, authenticated;

-- Collection is separately gated in the database because an application or
-- workflow switch cannot prevent SQL triggers from queueing receipts. Missing
-- configuration is treated as disabled. Only trusted service operators may
-- turn it on, after the processor and schedule have been reviewed.
create table public.president_event_digest_settings (
  singleton boolean primary key default true check (singleton),
  collection_enabled boolean not null default false
);
insert into public.president_event_digest_settings (singleton) values (true);
alter table public.president_event_digest_settings enable row level security;
revoke all on public.president_event_digest_settings from public, anon, authenticated;
grant select, update (collection_enabled) on public.president_event_digest_settings to service_role;

-- This private queue contains recipient, source identifier and time only; it
-- never includes names, email addresses or event content.
create table public.president_event_digest_receipts (
  id uuid primary key default gen_random_uuid(),
  recipient_id uuid not null references auth.users(id) on delete cascade,
  registration_id uuid not null,
  digest_day date not null,
  created_at timestamptz not null default clock_timestamp(),
  processed_at timestamptz
);
create index president_event_digest_due_idx on public.president_event_digest_receipts (digest_day, recipient_id) where processed_at is null;
alter table public.president_event_digest_receipts enable row level security;
revoke all on public.president_event_digest_receipts from public, anon, authenticated;

-- Disabling collection removes existing receipts atomically. Queue inserts hold
-- a SHARE lock on the settings row so a racing disable cannot leave new rows.
create function public.purge_disabled_president_event_digest_receipts()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if not new.collection_enabled then
    delete from public.president_event_digest_receipts;
  end if;
  return new;
end;
$$;
revoke all on function public.purge_disabled_president_event_digest_receipts() from public, anon, authenticated;
create trigger purge_disabled_president_event_digest_receipts
after update of collection_enabled on public.president_event_digest_settings
for each row execute function public.purge_disabled_president_event_digest_receipts();

-- The unique key and transaction lock prevent concurrent/retried jobs from
-- creating multiple digest notifications for a recipient and local day.
create table public.president_event_digest_runs (
  recipient_id uuid not null references auth.users(id) on delete cascade,
  digest_day date not null,
  notification_id uuid references public.notifications(id) on delete set null,
  registration_count bigint not null check (registration_count > 0),
  created_at timestamptz not null default now(),
  primary key (recipient_id, digest_day)
);
alter table public.president_event_digest_runs enable row level security;
revoke all on public.president_event_digest_runs from public, anon, authenticated;

create function public.queue_president_event_registration_digest()
returns trigger language plpgsql security definer set search_path = '' as $$
declare recipient record; bucket date;
begin
  if new.status not in ('registered', 'pending_approval', 'waitlisted', 'approved') then return new; end if;
  if tg_op = 'UPDATE' and old.status not in ('cancelled', 'rejected') then return new; end if;
  -- Synchronize with a disabling settings update before any receipt is queued.
  perform 1 from public.president_event_digest_settings s
    where s.singleton and s.collection_enabled for share;
  if not found then return new; end if;
  -- A profile deletion holds an incompatible row lock while removing receipts.
  -- Recheck after acquiring the lock, so a transaction that waited for deletion
  -- cannot leave a receipt referencing the deleted registrant.
  perform 1 from public.profiles p where p.id = new.user_id and p.account_status = 'active' for share;
  if not found then return new; end if;
  -- Each bucket closes at 18:00 in India, including events since the preceding
  -- close. clock_timestamp reflects actual trigger execution, not tx start.
  bucket := ((clock_timestamp() at time zone 'Asia/Kolkata' - interval '18 hours')::date + 1);
  for recipient in
    select distinct a.user_id
    from public.leadership_assignments a
    where a.revoked_at is null and a.user_id is not null and a.user_id <> new.user_id
      and public.president_event_digest_eligible(a.user_id)
      and coalesce((select pref.in_app_enabled from public.notification_preferences pref
        where pref.user_id = a.user_id and pref.category = 'events'), true)
  loop
    -- Also serialize against deletion of each recipient; recheck permissions
    -- and preference after waiting for the profile lock.
    perform 1 from public.profiles p where p.id = recipient.user_id and p.account_status = 'active' for share;
    if not found or not public.president_event_digest_eligible(recipient.user_id)
      or not coalesce((select pref.in_app_enabled from public.notification_preferences pref
        where pref.user_id = recipient.user_id and pref.category = 'events'), true) then
      continue;
    end if;
    insert into public.president_event_digest_receipts(recipient_id, registration_id, digest_day)
    values (recipient.user_id, new.id, bucket);
  end loop;
  return new;
end;
$$;
revoke all on function public.queue_president_event_registration_digest() from public, anon, authenticated;
create trigger president_event_registration_digest
after insert or update of status on public.event_registrations
for each row execute function public.queue_president_event_registration_digest();

create function public.process_president_event_digests()
returns integer language plpgsql security definer set search_path = '' as $$
declare
  item record;
  due_through date;
  pending_count bigint;
  total_count bigint;
  notice_id uuid;
  sent_count integer := 0;
begin
  if auth.role() is distinct from 'service_role' then
    raise exception 'Service role required' using errcode = '42501';
  end if;
  perform 1 from public.president_event_digest_settings s where s.singleton and s.collection_enabled for share;
  if not found then
    raise exception 'Event digest collection is disabled' using errcode = '55000';
  end if;
  due_through := (clock_timestamp() at time zone 'Asia/Kolkata' - interval '18 hours')::date;
  for item in
    select r.recipient_id, r.digest_day from public.president_event_digest_receipts r
    where r.processed_at is null and r.digest_day <= due_through
    group by r.recipient_id, r.digest_day order by r.digest_day, r.recipient_id limit 500
  loop
    perform pg_advisory_xact_lock(hashtextextended('president-event-digest:' || item.recipient_id::text || ':' || item.digest_day::text, 0));
    -- Atomically claim and count exactly the same statement snapshot. A source
    -- transaction committing after this statement remains pending for a retry.
    with claimed as (
      update public.president_event_digest_receipts r set processed_at = clock_timestamp()
      where r.recipient_id = item.recipient_id and r.digest_day = item.digest_day and r.processed_at is null
      returning r.id
    ) select count(*) into pending_count from claimed;
    if pending_count = 0 then continue; end if;
    if item.digest_day >= due_through - 30
      and public.president_event_digest_eligible(item.recipient_id)
      and coalesce((select pref.in_app_enabled from public.notification_preferences pref
        where pref.user_id = item.recipient_id and pref.category = 'events'), true) then
      -- A late transaction may land in a day already summarized. Count it in
      -- the existing run instead of silently discarding it or creating a
      -- duplicate notice. Never resurrect a user-deleted notification.
      update public.president_event_digest_runs r
      set registration_count = r.registration_count + pending_count
      where r.recipient_id = item.recipient_id and r.digest_day = item.digest_day
      returning r.notification_id, r.registration_count into notice_id, total_count;
      if found then
        update public.notifications n
        set body = format('%s event registration activity item(s) were recorded for the period ending %s at 18:00 IST.', total_count, item.digest_day),
            read_at = null
        where n.id = notice_id;
      else
        insert into public.notifications (user_id, category, title, body, href, required_permission, required_role, priority)
        values (item.recipient_id, 'events', 'Daily event registration summary',
          format('%s event registration activity item(s) were recorded for the period ending %s at 18:00 IST.', pending_count, item.digest_day),
          '/admin/events', 'events.manage', 'president', 'informational') returning id into notice_id;
        insert into public.president_event_digest_runs(recipient_id, digest_day, notification_id, registration_count)
        values (item.recipient_id, item.digest_day, notice_id, pending_count);
        sent_count := sent_count + 1;
      end if;
    end if;
  end loop;
  -- Bound housekeeping work and retain only non-sensitive processed receipts
  -- for 90 days. Run records outlive receipt retention for idempotency.
  delete from public.president_event_digest_receipts r where r.id in (
    select old.id from public.president_event_digest_receipts old
    where old.processed_at < clock_timestamp() - interval '90 days'
    order by old.processed_at limit 500
  );
  delete from public.president_event_digest_runs r where (r.recipient_id, r.digest_day) in (
    select old.recipient_id, old.digest_day from public.president_event_digest_runs old
    where old.digest_day < due_through - 365 and old.notification_id is null
    order by old.digest_day limit 500
  );
  return sent_count;
end;
$$;
revoke all on function public.process_president_event_digests() from public, anon, authenticated;
grant execute on function public.process_president_event_digests() to service_role;

-- Notification producers for the three categories that still had none:
-- 'announcements' — publish notices to the announcement audience (PRD 19.1,
--   also closes the publish-notification gap tracked with #29/#20);
-- 'certificates' — issue/revoke notices to the certified participant;
-- 'sponsors' — pipeline and renewal notices to sponsor managers.
-- All producers honour per-category `notification_preferences.in_app_enabled`
-- exactly like the existing producers, and keep bodies free of private content
-- (sponsor names, certificate metadata) following the project-proposal
-- precedent: authorization can change between the event and the read.

-- =====================================================================
-- 1. Announcements: idempotent audience fan-out + publish trigger + sweep
-- =====================================================================

alter table public.announcements add column if not exists audience_notified_at timestamptz;

comment on column public.announcements.audience_notified_at is
  'Set once the publish notification fan-out has run for this announcement; keeps the producer idempotent across the trigger and the scheduled sweep.';

-- Per-user audience matcher mirroring can_view_announcement(...) for an
-- explicit user instead of the authenticated caller.
create or replace function public.internal_announcement_audience_matches(
  p_audience text,
  p_user_id uuid
)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when p_user_id is null then false
    when p_audience = 'public' then true
    when p_audience = 'registered' then exists (
      select 1
      from auth.users u
      where u.id = p_user_id
        and u.email_confirmed_at is not null
    )
    when p_audience = 'members' then exists (
      -- Mirrors is_active_member(...) membership semantics for an explicit
      -- user: is_active_member itself only answers for auth.uid() and cannot
      -- evaluate arbitrary recipients.
      select 1
      from public.memberships m
      join public.profiles p on p.id = m.user_id
      where m.user_id = p_user_id
        and p.account_status not in ('suspended', 'deleted')
        and (
          (m.status = 'active' and coalesce(m.expires_at, 'infinity'::timestamptz) > now())
          or (m.status = 'expired' and m.grace_until > now())
        )
    )
    when p_audience = 'alumni' then exists (
      select 1
      from public.memberships m
      where m.user_id = p_user_id
        and m.status = 'alumni'
    )
    else false
  end;
$$;

revoke all on function public.internal_announcement_audience_matches(text, uuid) from public, anon, authenticated;

-- Preference-aware fan-out to the announcement audience. Idempotent: a
-- second call (trigger re-fire, concurrent sweep) is a no-op once
-- audience_notified_at is set. Active, email-confirmed accounts only.
create or replace function public.internal_notify_announcement_audience(p_announcement_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  announcement record;
begin
  select * into announcement
  from public.announcements
  where id = p_announcement_id
  for update;

  if not found or announcement.audience_notified_at is not null then
    return;
  end if;

  if announcement.status <> 'published'
    and not (
      announcement.status = 'scheduled'
      and announcement.scheduled_at is not null
      and announcement.scheduled_at <= now()
    ) then
    return;
  end if;

  if announcement.expires_at is not null and announcement.expires_at <= now() then
    return;
  end if;

  insert into public.notifications (user_id, category, title, body, href, priority)
  select
    recipient.id,
    'announcements',
    'New announcement',
    left(btrim('A new announcement is now available: ' || announcement.title), 1000),
    '/announcements',
    'important'
  from public.profiles recipient
  join public.notification_preferences np
    on np.user_id = recipient.id
   and np.category = 'announcements'
   and np.in_app_enabled
  where recipient.account_status = 'active'
    and exists (
      select 1
      from auth.users account
      where account.id = recipient.id
        and account.email_confirmed_at is not null
    )
    and public.internal_announcement_audience_matches(announcement.audience, recipient.id);

  update public.announcements
  set audience_notified_at = now()
  where id = p_announcement_id;
end;
$$;

revoke all on function public.internal_notify_announcement_audience(uuid) from public, anon, authenticated;

-- Immediate publish: fan out as soon as an announcement reaches 'published'.
create or replace function public.notify_announcement_publish()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' and old.status = 'published' then
    return new;
  end if;
  if new.status <> 'published' then
    return new;
  end if;

  perform public.internal_notify_announcement_audience(new.id);
  return new;
end;
$$;

revoke all on function public.notify_announcement_publish() from public, anon, authenticated;

drop trigger if exists announcements_notify_publish on public.announcements;
create trigger announcements_notify_publish
after insert or update of status on public.announcements
for each row execute function public.notify_announcement_publish();

-- Scheduled announcements become visible at scheduled_at without a row
-- transition (see can_view_announcement), so a sweep delivers their notices.
-- Also reconciles any publish whose fan-out was interrupted. Idempotent;
-- callable from the service role via the announcements-notify cron.
create or replace function public.notify_due_announcements()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  pending record;
  delivered integer := 0;
begin
  for pending in
    select id
    from public.announcements
    where audience_notified_at is null
      and (
        status = 'published'
        or (
          status = 'scheduled'
          and scheduled_at is not null
          and scheduled_at <= now()
        )
      )
      and (expires_at is null or expires_at > now())
    order by created_at
  loop
    perform public.internal_notify_announcement_audience(pending.id);
    delivered := delivered + 1;
  end loop;

  return delivered;
end;
$$;

revoke all on function public.notify_due_announcements() from public, anon, authenticated;
grant execute on function public.notify_due_announcements() to service_role;

-- =====================================================================
-- 2. Certificates: issue/revoke notices to the participant
-- =====================================================================

create or replace function public.notify_certificate_status_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  in_app_allowed boolean;
  notification_title text;
  notification_body text;
begin
  if tg_op = 'UPDATE' and new.status = old.status then
    return new;
  end if;
  if tg_op = 'INSERT' and new.status <> 'issued' then
    return new;
  end if;

  -- Consistent with the announcements and sponsors producers: skip
  -- suspended/deleted profiles and unconfirmed accounts.
  if not exists (
    select 1
    from public.profiles profile
    join auth.users account on account.id = profile.id
    where profile.id = new.user_id
      and profile.account_status = 'active'
      and account.email_confirmed_at is not null
  ) then
    return new;
  end if;

  select coalesce(np.in_app_enabled, true)
  into in_app_allowed
  from public.notification_preferences np
  where np.user_id = new.user_id
    and np.category = 'certificates';

  if new.status = 'revoked' then
    notification_title := 'Certificate revoked';
    notification_body := 'A certificate you received has been revoked.';
  else
    notification_title := 'Certificate issued';
    notification_body := 'Your certificate for ' || new.event_title || ' is ready to view.';
  end if;

  if coalesce(in_app_allowed, true) then
    insert into public.notifications (user_id, category, title, body, href, priority)
    values (
      new.user_id,
      'certificates',
      notification_title,
      left(btrim(notification_body), 1000),
      '/certificates/' || new.id::text,
      case when new.status = 'revoked' then 'important' else null end
    );
  end if;

  return new;
end;
$$;

revoke all on function public.notify_certificate_status_change() from public, anon, authenticated;

drop trigger if exists certificates_notify_status_change on public.certificates;
create trigger certificates_notify_status_change
after insert or update of status on public.certificates
for each row execute function public.notify_certificate_status_change();

-- =====================================================================
-- 3. Sponsors: pipeline/renewal notices to sponsor managers
-- =====================================================================

create or replace function public.notify_sponsor_pipeline_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  notification_title text;
  notification_body text;
begin
  if tg_op = 'INSERT' then
    notification_title := 'New sponsor in the pipeline';
    notification_body := 'A sponsor record has been added to the pipeline.';
  elsif tg_op = 'UPDATE'
    and new.sponsorship_status = 'renewal_due'
    and old.sponsorship_status is distinct from 'renewal_due' then
    notification_title := 'Sponsor renewal due';
    notification_body := 'A sponsor has entered its renewal window.';
  else
    return new;
  end if;

  -- Sponsor names stay out of notifications: recipients hold a permission
  -- that can later be revoked while the notification remains readable.
  -- Recipients track the centralized RBAC matrix via rbac_user_has_permission.
  insert into public.notifications (user_id, category, title, body, href)
  select distinct
    account.id,
    'sponsors',
    notification_title,
    notification_body,
    '/admin/sponsors'
  from auth.users account
  join public.profiles profile
    on profile.id = account.id
   and profile.account_status = 'active'
  where account.email_confirmed_at is not null
    and (
      public.rbac_user_has_permission(account.id, 'sponsors.manage')
      or public.rbac_user_has_permission(account.id, 'sponsors.approve')
    )
    and exists (
      select 1
      from public.notification_preferences np
      where np.user_id = account.id
        and np.category = 'sponsors'
        and np.in_app_enabled
    );

  return new;
end;
$$;

revoke all on function public.notify_sponsor_pipeline_change() from public, anon, authenticated;

drop trigger if exists sponsors_notify_pipeline_change on public.sponsors;
create trigger sponsors_notify_pipeline_change
after insert or update of sponsorship_status on public.sponsors
for each row execute function public.notify_sponsor_pipeline_change();

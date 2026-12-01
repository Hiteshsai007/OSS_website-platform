alter table public.memberships
  add column suspension_reason text
    check (suspension_reason in ('expiry', 'administrative'));

create table public.membership_lifecycle_settings (
  singleton boolean primary key default true check (singleton),
  grace_period_days integer not null check (grace_period_days between 0 and 180),
  expiry_reminder_days integer[] not null default '{}',
  updated_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now(),
  check (cardinality(expiry_reminder_days) <= 5)
);

create table public.membership_renewal_requests (
  id uuid primary key default gen_random_uuid(),
  membership_id uuid not null references public.memberships(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  status text not null default 'pending'
    check (status in ('pending', 'approved', 'rejected', 'cancelled')),
  member_message text not null default '' check (char_length(member_message) <= 1000),
  reviewer_note text not null default '' check (char_length(reviewer_note) <= 2000),
  reviewed_by uuid references auth.users(id) on delete set null,
  reviewed_at timestamptz,
  approved_expires_at timestamptz,
  requested_at timestamptz not null default now()
);

create unique index membership_renewal_requests_pending_unique
  on public.membership_renewal_requests (membership_id)
  where status = 'pending';

create index membership_renewal_requests_status_requested_idx
  on public.membership_renewal_requests (status, requested_at);

create table public.membership_lifecycle_notices (
  id bigint generated always as identity primary key,
  membership_id uuid not null references public.memberships(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  notice_type text not null
    check (notice_type in ('expiry_reminder', 'expired', 'grace_ended')),
  reminder_days integer not null default 0 check (reminder_days between 0 and 180),
  cycle_expires_at date not null,
  created_at timestamptz not null default now(),
  unique (membership_id, notice_type, reminder_days, cycle_expires_at)
);

alter table public.membership_lifecycle_settings enable row level security;
alter table public.membership_renewal_requests enable row level security;
alter table public.membership_lifecycle_notices enable row level security;

create policy membership_renewal_requests_owner_or_manager_read
on public.membership_renewal_requests for select to authenticated
using (
  user_id = (select auth.uid())
  or public.has_permission('memberships.manage')
);

revoke all on public.membership_lifecycle_settings,
  public.membership_renewal_requests, public.membership_lifecycle_notices
  from anon, authenticated;
grant select on public.membership_renewal_requests to authenticated;

create or replace function public.get_membership_lifecycle_settings()
returns table (
  grace_period_days integer,
  expiry_reminder_days integer[],
  updated_at timestamptz
)
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.role() is distinct from 'authenticated'
     or (select auth.uid()) is null
     or not public.has_permission('memberships.manage') then
    raise exception 'Membership management permission is required'
      using errcode = '42501';
  end if;

  return query
  select settings.grace_period_days, settings.expiry_reminder_days, settings.updated_at
  from public.membership_lifecycle_settings settings
  where settings.singleton;
end;
$$;

create or replace function public.update_membership_lifecycle_settings(
  target_grace_period_days integer,
  target_expiry_reminder_days integer[]
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  reminder_count integer;
  distinct_reminder_count integer;
begin
  if auth.role() is distinct from 'authenticated'
     or (select auth.uid()) is null
     or not public.has_permission('memberships.manage') then
    raise exception 'Membership management permission is required'
      using errcode = '42501';
  end if;

  if target_grace_period_days is null or target_grace_period_days not between 0 and 180 then
    raise exception 'Grace period must be between 0 and 180 days'
      using errcode = '22023';
  end if;
  if target_expiry_reminder_days is null
     or cardinality(target_expiry_reminder_days) > 5
     or exists (
       select 1
       from unnest(target_expiry_reminder_days) as reminder(reminder_day)
       where reminder.reminder_day is null
          or reminder.reminder_day not between 1 and 180
     ) then
    raise exception 'Choose up to five reminder offsets between 1 and 180 days'
      using errcode = '22023';
  end if;

  select count(*), count(distinct reminder_day)
  into reminder_count, distinct_reminder_count
  from unnest(target_expiry_reminder_days) as reminder(reminder_day);
  if reminder_count <> distinct_reminder_count then
    raise exception 'Expiry reminder offsets must be unique'
      using errcode = '22023';
  end if;

  insert into public.membership_lifecycle_settings (
    singleton, grace_period_days, expiry_reminder_days, updated_by
  ) values (
    true,
    target_grace_period_days,
    array(
      select distinct reminder.reminder_day
      from unnest(target_expiry_reminder_days) as reminder(reminder_day)
      order by reminder.reminder_day
    ),
    (select auth.uid())
  )
  on conflict (singleton) do update
  set grace_period_days = excluded.grace_period_days,
      expiry_reminder_days = excluded.expiry_reminder_days,
      updated_by = excluded.updated_by,
      updated_at = now();

  insert into public.audit_logs (actor_id, action, target_type, target_id, metadata)
  values (
    (select auth.uid()),
    'membership_lifecycle_settings.updated',
    'membership_lifecycle_settings',
    'true',
    jsonb_build_object(
      'grace_period_days', target_grace_period_days,
      'expiry_reminder_days', array(
        select distinct reminder.reminder_day
        from unnest(target_expiry_reminder_days) as reminder(reminder_day)
        order by reminder.reminder_day
      )
    )
  );

  return true;
end;
$$;

create or replace function public.list_managed_memberships()
returns table (
  membership_id uuid,
  user_id uuid,
  email text,
  display_name text,
  status text,
  started_at timestamptz,
  expires_at timestamptz,
  grace_until timestamptz,
  created_at timestamptz
)
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.role() is distinct from 'authenticated'
     or (select auth.uid()) is null
     or not public.has_permission('memberships.manage') then
    raise exception 'Membership management permission is required'
      using errcode = '42501';
  end if;

  return query
  select
    membership.id,
    membership.user_id,
    coalesce(account.email, '')::text,
    profile.display_name::text,
    membership.status,
    membership.started_at,
    membership.expires_at,
    membership.grace_until,
    membership.created_at
  from public.memberships membership
  left join auth.users account on account.id = membership.user_id
  left join public.profiles profile on profile.id = membership.user_id
  order by membership.expires_at nulls last, membership.created_at desc
  limit 500;
end;
$$;

create or replace function public.list_membership_renewal_requests()
returns table (
  request_id uuid,
  membership_id uuid,
  user_id uuid,
  email text,
  display_name text,
  member_message text,
  status text,
  current_status text,
  current_expires_at timestamptz,
  requested_at timestamptz
)
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.role() is distinct from 'authenticated'
     or (select auth.uid()) is null
     or not public.has_permission('memberships.manage') then
    raise exception 'Membership management permission is required'
      using errcode = '42501';
  end if;

  return query
  select
    renewal.id,
    renewal.membership_id,
    renewal.user_id,
    coalesce(account.email, '')::text,
    profile.display_name::text,
    renewal.member_message,
    renewal.status,
    membership.status,
    membership.expires_at,
    renewal.requested_at
  from public.membership_renewal_requests renewal
  join public.memberships membership on membership.id = renewal.membership_id
  left join auth.users account on account.id = renewal.user_id
  left join public.profiles profile on profile.id = renewal.user_id
  where renewal.status = 'pending'
  order by renewal.requested_at asc
  limit 250;
end;
$$;

create or replace function public.request_membership_renewal(target_member_message text default '')
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor_id uuid := (select auth.uid());
  membership_row public.memberships%rowtype;
  request_id uuid;
begin
  if auth.role() is distinct from 'authenticated' or actor_id is null then
    raise exception 'Sign in before requesting membership renewal'
      using errcode = '42501';
  end if;
  if char_length(coalesce(target_member_message, '')) > 1000 then
    raise exception 'Renewal message must be 1,000 characters or fewer'
      using errcode = '22023';
  end if;

  select membership.*
  into membership_row
  from public.memberships membership
  where membership.user_id = actor_id
  for update;
  if not found then
    raise exception 'No membership record is available to renew'
      using errcode = '22023';
  end if;
  if (
       membership_row.status not in ('active', 'expired')
       and not (
         membership_row.status = 'suspended'
         and membership_row.suspension_reason = 'expiry'
       )
     )
     or membership_row.expires_at is null then
    raise exception 'Only an expiring or expiry-suspended membership can be renewed'
      using errcode = '22023';
  end if;
  if exists (
    select 1
    from public.membership_renewal_requests renewal
    where renewal.membership_id = membership_row.id
      and renewal.status = 'pending'
  ) then
    raise exception 'A renewal request is already awaiting review'
      using errcode = '22023';
  end if;

  insert into public.membership_renewal_requests (membership_id, user_id, member_message)
  values (membership_row.id, actor_id, btrim(coalesce(target_member_message, '')))
  returning id into request_id;

  insert into public.audit_logs (actor_id, action, target_type, target_id, metadata)
  values (
    actor_id,
    'membership_renewal_requests.created',
    'membership_renewal_requests',
    request_id::text,
    jsonb_build_object('membership_id', membership_row.id)
  );

  insert into public.notifications (user_id, category, title, body, href)
  select
    manager.user_id,
    'membership',
    'Membership renewal requested',
    'A member has submitted a renewal request for review.',
    '/admin/memberships'
  from (
    select assignment.user_id
    from public.leadership_assignments assignment
    join public.role_permissions role_permission on role_permission.role_id = assignment.role_id
    join public.permissions permission on permission.id = role_permission.permission_id
    where permission.key = 'memberships.manage'
      and assignment.revoked_at is null
    union
    select user_permission.user_id
    from public.user_permissions user_permission
    join public.permissions permission on permission.id = user_permission.permission_id
    where permission.key = 'memberships.manage'
      and user_permission.effect = 'grant'
      and user_permission.revoked_at is null
  ) manager
  where manager.user_id <> actor_id
    and not exists (
      select 1
      from public.user_permissions denied
      join public.permissions permission on permission.id = denied.permission_id
      where denied.user_id = manager.user_id
        and permission.key = 'memberships.manage'
        and denied.effect = 'deny'
        and denied.revoked_at is null
    )
    and coalesce((
      select preference.in_app_enabled
      from public.notification_preferences preference
      where preference.user_id = manager.user_id
        and preference.category = 'membership'
    ), true);

  return request_id;
end;
$$;

create or replace function public.review_membership_renewal(
  target_request_id uuid,
  target_decision text,
  target_expiration_date date default null,
  target_reviewer_note text default ''
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  renewal public.membership_renewal_requests%rowtype;
  membership_row public.memberships%rowtype;
  notification_title text;
  notification_body text;
begin
  if auth.role() is distinct from 'authenticated'
     or (select auth.uid()) is null
     or not public.has_permission('memberships.manage') then
    raise exception 'Membership management permission is required'
      using errcode = '42501';
  end if;
  if target_decision is null or target_decision not in ('approve', 'reject') then
    raise exception 'Choose approve or reject'
      using errcode = '22023';
  end if;
  if char_length(coalesce(target_reviewer_note, '')) > 2000 then
    raise exception 'Reviewer note must be 2,000 characters or fewer'
      using errcode = '22023';
  end if;

  select request.*
  into renewal
  from public.membership_renewal_requests request
  where request.id = target_request_id
  for update;
  if not found or renewal.status <> 'pending' then
    raise exception 'Renewal request is not pending'
      using errcode = '22023';
  end if;
  if renewal.user_id = (select auth.uid()) then
    raise exception 'You cannot review your own renewal request'
      using errcode = '42501';
  end if;

  select membership.*
  into membership_row
  from public.memberships membership
  where membership.id = renewal.membership_id
  for update;
  if not found then
    raise exception 'Membership record was not found'
      using errcode = '22023';
  end if;
  if membership_row.status not in ('active', 'expired')
     and not (
       membership_row.status = 'suspended'
       and membership_row.suspension_reason = 'expiry'
     ) then
    raise exception 'This membership is no longer eligible for renewal'
      using errcode = '22023';
  end if;

  if target_decision = 'approve' then
    if target_expiration_date is null
       or target_expiration_date <= current_date
       or target_expiration_date <= (membership_row.expires_at at time zone 'UTC')::date - 1 then
      raise exception 'Choose a last active day later than both today and the current expiry date'
        using errcode = '22023';
    end if;

    update public.memberships
    set status = 'active',
        approved_by = (select auth.uid()),
        approved_at = now(),
        started_at = coalesce(started_at, now()),
        expires_at = ((target_expiration_date + 1)::timestamp at time zone 'UTC'),
        grace_until = null,
        suspension_reason = null
    where id = membership_row.id;

    update public.membership_renewal_requests
    set status = 'approved',
        reviewer_note = btrim(coalesce(target_reviewer_note, '')),
        reviewed_by = (select auth.uid()),
        reviewed_at = now(),
        approved_expires_at = ((target_expiration_date + 1)::timestamp at time zone 'UTC')
    where id = renewal.id;

    notification_title := 'Membership renewal approved';
    notification_body := 'Your membership has been renewed through the selected expiration date.';
  else
    if target_expiration_date is not null then
      raise exception 'An expiration date is only used when approving a renewal'
        using errcode = '22023';
    end if;

    update public.membership_renewal_requests
    set status = 'rejected',
        reviewer_note = btrim(coalesce(target_reviewer_note, '')),
        reviewed_by = (select auth.uid()),
        reviewed_at = now()
    where id = renewal.id;

    notification_title := 'Membership renewal declined';
    notification_body := 'Your renewal request was not approved. Contact the club if you have questions.';
  end if;

  insert into public.audit_logs (actor_id, action, target_type, target_id, metadata)
  values (
    (select auth.uid()),
    'membership_renewal_requests.' || target_decision,
    'membership_renewal_requests',
    renewal.id::text,
    jsonb_build_object(
      'membership_id', renewal.membership_id,
      'reviewer_note', nullif(btrim(coalesce(target_reviewer_note, '')), ''),
      'expiration_date', target_expiration_date
    )
  );

  if coalesce((
    select preference.in_app_enabled
    from public.notification_preferences preference
    where preference.user_id = renewal.user_id
      and preference.category = 'membership'
  ), true) then
    insert into public.notifications (user_id, category, title, body, href)
    values (
      renewal.user_id,
      'membership',
      notification_title,
      notification_body,
      '/dashboard/membership'
    );
  end if;

  return true;
end;
$$;

create or replace function public.set_managed_membership_status(
  target_membership_id uuid,
  target_status text,
  target_reason text
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  membership_row public.memberships%rowtype;
begin
  if auth.role() is distinct from 'authenticated'
     or (select auth.uid()) is null
     or not public.has_permission('memberships.manage') then
    raise exception 'Membership management permission is required'
      using errcode = '42501';
  end if;
  if target_status is null or target_status not in ('suspended', 'revoked', 'alumni') then
    raise exception 'Choose suspended, revoked, or alumni'
      using errcode = '22023';
  end if;
  if target_reason is null or char_length(btrim(target_reason)) not between 1 and 1000 then
    raise exception 'Provide a reason between 1 and 1,000 characters'
      using errcode = '22023';
  end if;

  select membership.*
  into membership_row
  from public.memberships membership
  where membership.id = target_membership_id
  for update;
  if not found or membership_row.status not in ('active', 'expired', 'suspended') then
    raise exception 'Only active or expired memberships can be changed'
      using errcode = '22023';
  end if;
  if membership_row.user_id = (select auth.uid()) then
    raise exception 'You cannot change your own membership status'
      using errcode = '42501';
  end if;
  if membership_row.status = target_status then
    raise exception 'Membership already has that status'
      using errcode = '22023';
  end if;

  update public.memberships
  set status = target_status,
      grace_until = null,
      suspension_reason = case
        when target_status = 'suspended' then 'administrative'
        else null
      end
  where id = target_membership_id;

  update public.membership_renewal_requests
  set status = 'cancelled',
      reviewer_note = 'Cancelled because an administrator changed membership status.',
      reviewed_by = (select auth.uid()),
      reviewed_at = now()
  where membership_id = target_membership_id
    and status = 'pending';

  update public.leadership_assignments
  set revoked_at = now(),
      revoked_by = (select auth.uid())
  where user_id = membership_row.user_id
    and revoked_at is null;

  update public.user_permissions
  set revoked_at = now()
  where user_id = membership_row.user_id
    and revoked_at is null;

  insert into public.audit_logs (actor_id, action, target_type, target_id, metadata)
  values (
    (select auth.uid()),
    'memberships.status_changed',
    'memberships',
    membership_row.id::text,
    jsonb_build_object(
      'previous_status', membership_row.status,
      'new_status', target_status,
      'reason', btrim(target_reason)
    )
  );

  if coalesce((
    select preference.in_app_enabled
    from public.notification_preferences preference
    where preference.user_id = membership_row.user_id
      and preference.category = 'membership'
  ), true) then
    insert into public.notifications (user_id, category, title, body, href)
    values (
      membership_row.user_id,
      'membership',
      case target_status
        when 'suspended' then 'Membership suspended'
        when 'revoked' then 'Membership revoked'
        else 'Membership status changed to alumni'
      end,
      'An administrator changed your membership status. Contact the club if you have questions.',
      '/dashboard/membership'
    );
  end if;

  return true;
end;
$$;

create or replace function public.process_membership_lifecycle()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  policy public.membership_lifecycle_settings%rowtype;
  reminders_created integer := 0;
  expired_count integer := 0;
  suspended_count integer := 0;
begin
  if auth.role() is distinct from 'service_role' then
    raise exception 'Service role is required to process membership lifecycle'
      using errcode = '42501';
  end if;

  select settings.*
  into policy
  from public.membership_lifecycle_settings settings
  where settings.singleton;
  if not found then
    raise exception 'Membership lifecycle policy has not been configured'
      using errcode = '22023';
  end if;

  with due_reminders as (
    select
      membership.id as membership_id,
      membership.user_id,
      reminder_day as reminder_days,
      (membership.expires_at at time zone 'UTC')::date - 1 as cycle_expires_at
    from public.memberships membership
    cross join unnest(policy.expiry_reminder_days) as reminder(reminder_day)
    where membership.status = 'active'
      and membership.expires_at is not null
      and (membership.expires_at at time zone 'UTC')::date - 1 - current_date <= reminder_day
      and (membership.expires_at at time zone 'UTC')::date - 1 - current_date > coalesce((
        select max(lower_reminder.reminder_day)
        from unnest(policy.expiry_reminder_days) as lower_reminder(reminder_day)
        where lower_reminder.reminder_day < reminder.reminder_day
      ), 0)
  ),
  created_notices as (
    insert into public.membership_lifecycle_notices (
      membership_id, user_id, notice_type, reminder_days, cycle_expires_at
    )
    select membership_id, user_id, 'expiry_reminder', reminder_days, cycle_expires_at
    from due_reminders
    on conflict do nothing
    returning membership_id, user_id, reminder_days
  )
  insert into public.notifications (user_id, category, title, body, href)
  select
    notice.user_id,
    'membership',
    'Membership expiry reminder',
    'Your membership is approaching its expiration date. Submit a renewal request from your membership dashboard.',
    '/dashboard/membership'
  from created_notices notice
  where coalesce((
    select preference.in_app_enabled
    from public.notification_preferences preference
    where preference.user_id = notice.user_id
      and preference.category = 'membership'
  ), true);
  get diagnostics reminders_created = row_count;

  with expired_memberships as (
    update public.memberships membership
    set status = 'expired',
        grace_until = membership.expires_at + make_interval(days => policy.grace_period_days),
        suspension_reason = null
    where membership.status = 'active'
      and membership.expires_at is not null
      and membership.expires_at <= now()
    returning membership.id, membership.user_id, membership.expires_at
  ),
  created_notices as (
    insert into public.membership_lifecycle_notices (
      membership_id, user_id, notice_type, cycle_expires_at
    )
    select id, user_id, 'expired', (expires_at at time zone 'UTC')::date - 1
    from expired_memberships
    on conflict do nothing
    returning user_id
  )
  insert into public.notifications (user_id, category, title, body, href)
  select
    notice.user_id,
    'membership',
    'Membership expired',
    case when policy.grace_period_days > 0
      then 'Your membership has expired. Your access remains active during the configured grace period; submit a renewal request.'
      else 'Your membership has expired. Submit a renewal request or contact the club.'
    end,
    '/dashboard/membership'
  from created_notices notice
  where coalesce((
    select preference.in_app_enabled
    from public.notification_preferences preference
    where preference.user_id = notice.user_id
      and preference.category = 'membership'
  ), true);
  get diagnostics expired_count = row_count;

  with suspended_memberships as (
    update public.memberships membership
    set status = 'suspended',
        grace_until = null,
        suspension_reason = 'expiry'
    where membership.status = 'expired'
      and (membership.grace_until is null or membership.grace_until <= now())
    returning membership.id, membership.user_id, membership.expires_at
  ),
  revoked_leadership as (
    update public.leadership_assignments assignment
    set revoked_at = now(),
        revoked_by = null
    from suspended_memberships membership
    where assignment.user_id = membership.user_id
      and assignment.revoked_at is null
    returning assignment.user_id
  ),
  revoked_permissions as (
    update public.user_permissions permission
    set revoked_at = now()
    from suspended_memberships membership
    where permission.user_id = membership.user_id
      and permission.revoked_at is null
    returning permission.user_id
  ),
  suspension_audit as (
    insert into public.audit_logs (actor_id, action, target_type, target_id, metadata)
    select
      null,
      'memberships.expiry_suspended',
      'memberships',
      membership.id::text,
      jsonb_build_object('reason', 'configured grace period ended')
    from suspended_memberships membership
    returning id
  ),
  created_notices as (
    insert into public.membership_lifecycle_notices (
      membership_id, user_id, notice_type, cycle_expires_at
    )
    select id, user_id, 'grace_ended', (expires_at at time zone 'UTC')::date - 1
    from suspended_memberships
    on conflict do nothing
    returning user_id
  )
  insert into public.notifications (user_id, category, title, body, href)
  select
    notice.user_id,
    'membership',
    'Membership access suspended',
    'The membership grace period has ended. An approved renewal is required to restore member access.',
    '/dashboard/membership'
  from created_notices notice
  where coalesce((
    select preference.in_app_enabled
    from public.notification_preferences preference
    where preference.user_id = notice.user_id
      and preference.category = 'membership'
  ), true);
  get diagnostics suspended_count = row_count;

  return jsonb_build_object(
    'expiry_reminder_notifications', reminders_created,
    'expired_notifications', expired_count,
    'grace_end_notifications', suspended_count
  );
end;
$$;

revoke execute on function public.get_membership_lifecycle_settings() from public, anon;
revoke execute on function public.update_membership_lifecycle_settings(integer, integer[]) from public, anon;
revoke execute on function public.list_managed_memberships() from public, anon;
revoke execute on function public.list_membership_renewal_requests() from public, anon;
revoke execute on function public.request_membership_renewal(text) from public, anon;
revoke execute on function public.review_membership_renewal(uuid, text, date, text) from public, anon;
revoke execute on function public.set_managed_membership_status(uuid, text, text) from public, anon;
revoke execute on function public.process_membership_lifecycle() from public, anon, authenticated;

grant execute on function public.get_membership_lifecycle_settings() to authenticated;
grant execute on function public.update_membership_lifecycle_settings(integer, integer[]) to authenticated;
grant execute on function public.list_managed_memberships() to authenticated;
grant execute on function public.list_membership_renewal_requests() to authenticated;
grant execute on function public.request_membership_renewal(text) to authenticated;
grant execute on function public.review_membership_renewal(uuid, text, date, text) to authenticated;
grant execute on function public.set_managed_membership_status(uuid, text, text) to authenticated;
grant execute on function public.process_membership_lifecycle() to service_role;

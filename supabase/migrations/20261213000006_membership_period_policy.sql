-- #18 remaining scope, part one: a configurable membership period policy
-- (PRD 15.1). Membership expiries stop being purely manual: the lifecycle
-- settings carry a default term and an optional fixed academic-period expiry
-- date, and every expiry-setting path (renewal approval and recruitment
-- activation) falls back to the configured policy instead of demanding a
-- hand-picked date.

-- =====================================================================
-- 1. Period policy on the lifecycle settings singleton
-- =====================================================================
alter table public.membership_lifecycle_settings
  add column renewal_model text not null default 'rolling'
    check (renewal_model in ('rolling', 'academic_period')),
  add column default_term_months integer not null default 12
    check (default_term_months between 1 and 60),
  add column academic_period_expires_month integer
    check (academic_period_expires_month between 1 and 12),
  add column academic_period_expires_day integer
    check (academic_period_expires_day between 1 and 31),
  add constraint membership_lifecycle_settings_academic_anchor check (
    (renewal_model = 'academic_period')
    = (academic_period_expires_month is not null and academic_period_expires_day is not null)
  );

-- =====================================================================
-- 2. The policy's "last active day" for a membership starting p_from.
-- Rolling: p_from plus the default term, minus one day. Academic period:
-- the first configured expiry date strictly after p_from (the day-of-month
-- clamps to the month's last day, e.g. 31 February becomes 28/29).
-- =====================================================================
create or replace function public.compute_membership_expiration(p_from date default null)
returns date
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_from date := coalesce(p_from, current_date);
  v_policy public.membership_lifecycle_settings%rowtype;
  v_year integer;
  v_month_end date;
  v_expires date;
begin
  select * into v_policy
  from public.membership_lifecycle_settings
  where singleton;
  if not found or v_policy.renewal_model is distinct from 'academic_period' then
    return (v_from + make_interval(months => coalesce(v_policy.default_term_months, 12)))::date - 1;
  end if;

  v_year := extract(year from v_from)::integer;
  loop
    v_month_end := (make_date(v_year, v_policy.academic_period_expires_month, 1)
                    + interval '1 month - 1 day')::date;
    v_expires := make_date(
      v_year,
      v_policy.academic_period_expires_month,
      least(v_policy.academic_period_expires_day, extract(day from v_month_end)::integer)
    );
    exit when v_expires > v_from;
    v_year := v_year + 1;
  end loop;
  return v_expires;
end;
$$;

revoke execute on function public.compute_membership_expiration(date) from public, anon;
grant execute on function public.compute_membership_expiration(date) to authenticated, service_role;

-- =====================================================================
-- 3. Settings management accepts the period policy (club-wide policy is a
-- global setting guarded by settings.manage; legacy two-argument callers
-- keep the defaults).
-- =====================================================================
drop function public.update_membership_lifecycle_settings(integer, integer[]);

create or replace function public.update_membership_lifecycle_settings(
  target_grace_period_days integer,
  target_expiry_reminder_days integer[],
  target_renewal_model text default 'rolling',
  target_default_term_months integer default 12,
  target_academic_period_expires_month integer default null,
  target_academic_period_expires_day integer default null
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
     or not public.has_permission('settings.manage') then
    raise exception 'Platform settings permission is required'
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

  if target_renewal_model is null
     or target_renewal_model not in ('rolling', 'academic_period') then
    raise exception 'Choose rolling or academic_period renewal'
      using errcode = '22023';
  end if;
  if target_default_term_months is null
     or target_default_term_months not between 1 and 60 then
    raise exception 'Choose a default membership term between 1 and 60 months'
      using errcode = '22023';
  end if;
  if target_renewal_model = 'academic_period'
     and (target_academic_period_expires_month is null
          or target_academic_period_expires_day is null) then
    raise exception 'Set the academic period expiry month and day'
      using errcode = '22023';
  end if;
  if target_renewal_model = 'rolling'
     and (target_academic_period_expires_month is not null
          or target_academic_period_expires_day is not null) then
    raise exception 'Clear the academic period expiry date when using rolling renewal'
      using errcode = '22023';
  end if;

  insert into public.membership_lifecycle_settings (
    singleton, grace_period_days, expiry_reminder_days,
    renewal_model, default_term_months,
    academic_period_expires_month, academic_period_expires_day, updated_by
  ) values (
    true,
    target_grace_period_days,
    array(
      select distinct reminder.reminder_day
      from unnest(target_expiry_reminder_days) as reminder(reminder_day)
      order by reminder.reminder_day
    ),
    target_renewal_model,
    target_default_term_months,
    case when target_renewal_model = 'academic_period' then target_academic_period_expires_month else null end,
    case when target_renewal_model = 'academic_period' then target_academic_period_expires_day else null end,
    (select auth.uid())
  )
  on conflict (singleton) do update
  set grace_period_days = excluded.grace_period_days,
      expiry_reminder_days = excluded.expiry_reminder_days,
      renewal_model = excluded.renewal_model,
      default_term_months = excluded.default_term_months,
      academic_period_expires_month = excluded.academic_period_expires_month,
      academic_period_expires_day = excluded.academic_period_expires_day,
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
      ),
      'renewal_model', target_renewal_model,
      'default_term_months', target_default_term_months,
      'academic_period_expires_month', target_academic_period_expires_month,
      'academic_period_expires_day', target_academic_period_expires_day
    )
  );

  return true;
end;
$$;

revoke execute on function public.update_membership_lifecycle_settings(integer, integer[], text, integer, integer, integer) from public, anon;
grant execute on function public.update_membership_lifecycle_settings(integer, integer[], text, integer, integer, integer) to authenticated;

-- =====================================================================
-- 4. Settings reads expose the period policy.
-- =====================================================================
drop function public.get_membership_lifecycle_settings();

create or replace function public.get_membership_lifecycle_settings()
returns table (
  grace_period_days integer,
  expiry_reminder_days integer[],
  renewal_model text,
  default_term_months integer,
  academic_period_expires_month integer,
  academic_period_expires_day integer,
  updated_at timestamptz
)
language plpgsql
stable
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
  select settings.grace_period_days, settings.expiry_reminder_days,
         settings.renewal_model, settings.default_term_months,
         settings.academic_period_expires_month, settings.academic_period_expires_day,
         settings.updated_at
  from public.membership_lifecycle_settings settings
  where settings.singleton;
end;
$$;

revoke execute on function public.get_membership_lifecycle_settings() from public, anon;
grant execute on function public.get_membership_lifecycle_settings() to authenticated;

-- =====================================================================
-- 5. Renewal approval falls back to the configured policy for the new
-- expiry date (explicit dates still win and keep their validation).
-- =====================================================================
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
  v_expiration_date date;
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
    v_expiration_date := coalesce(
      target_expiration_date,
      public.compute_membership_expiration(greatest(
        current_date,
        coalesce((membership_row.expires_at at time zone 'UTC')::date, current_date)
      ))
    );
    if v_expiration_date <= current_date
       or v_expiration_date <= (membership_row.expires_at at time zone 'UTC')::date - 1 then
      raise exception 'Choose a last active day later than both today and the current expiry date'
        using errcode = '22023';
    end if;

    update public.memberships
    set status = 'active',
        approved_by = (select auth.uid()),
        approved_at = now(),
        started_at = coalesce(started_at, now()),
        expires_at = ((v_expiration_date + 1)::timestamp at time zone 'UTC'),
        grace_until = null,
        suspension_reason = null
    where id = membership_row.id;

    update public.membership_renewal_requests
    set status = 'approved',
        reviewer_note = btrim(coalesce(target_reviewer_note, '')),
        reviewed_by = (select auth.uid()),
        reviewed_at = now(),
        approved_expires_at = ((v_expiration_date + 1)::timestamp at time zone 'UTC')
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
      'expiration_date', v_expiration_date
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

revoke execute on function public.review_membership_renewal(uuid, text, date, text) from public, anon;
grant execute on function public.review_membership_renewal(uuid, text, date, text) to authenticated;

-- =====================================================================
-- 6. Recruitment activation defaults to the policy when the approving
-- manager does not pick an expiration date (explicit dates still win).
-- =====================================================================
create or replace function public.activate_membership_on_recruitment_approval() returns trigger
language plpgsql security definer set search_path = '' as $$
declare membership_id uuid;
begin
  if new.status <> 'selected' or old.status = 'selected' then return new; end if;
  if auth.role() is distinct from 'authenticated' or (select auth.uid()) is null
     or (select auth.uid()) = new.applicant_id
     or not public.has_permission('recruitment.decide')
     or not public.has_permission('memberships.manage') then
    raise exception 'Recruitment decision and membership management permissions are required' using errcode = '42501';
  end if;
  if new.membership_expiration_date is null or not isfinite(new.membership_expiration_date) or new.membership_expiration_date <= current_date then
    raise exception 'Choose a membership expiration date later than today' using errcode = '22023';
  end if;
  if not exists (select 1 from auth.users u join public.profiles p on p.id = u.id
    where u.id = new.applicant_id and u.email_confirmed_at is not null and p.account_status = 'active'
    for share of p) then
    raise exception 'The applicant must have a verified active account' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('membership-recruitment:' || new.applicant_id::text, 0));
  insert into public.memberships (user_id, status, approved_by, approved_at, started_at, expires_at)
  values (new.applicant_id, 'active', (select auth.uid()), now(), now(),
    ((new.membership_expiration_date + 1)::timestamp at time zone 'UTC'))
  on conflict (user_id) do update set status = 'active', approved_by = (select auth.uid()),
    approved_at = now(), started_at = now(), expires_at = excluded.expires_at,
    grace_until = null, suspension_reason = null
  where public.memberships.status in ('pending', 'rejected', 'withdrawn', 'expired')
  returning id into membership_id;
  if membership_id is null then
    raise exception 'Existing membership cannot be activated through recruitment' using errcode = '22023';
  end if;
  insert into public.audit_logs (actor_id, action, target_type, target_id, metadata)
  values ((select auth.uid()), 'membership.recruitment_approved', 'memberships', membership_id::text,
    jsonb_build_object('application_id', new.id, 'expiration_date', new.membership_expiration_date));
  return new;
end;
$$;

-- =====================================================================
-- 7. The approval RPC accepts a missing date and defaults it to the
-- configured period policy. The activation trigger keeps requiring an
-- explicit date so the direct status RPC cannot bypass this path.
-- =====================================================================
create or replace function public.approve_recruitment_membership(target_application_id uuid, target_expiration_date date, target_note text default '')
returns boolean language plpgsql security definer set search_path = '' as $$
declare application public.recruitment_applications%rowtype;
begin
  if auth.role() is distinct from 'authenticated' or (select auth.uid()) is null
     or not public.has_permission('recruitment.decide') or not public.has_permission('memberships.manage') then
    raise exception 'Recruitment decision and membership management permissions are required' using errcode = '42501';
  end if;
  if target_expiration_date is null then
    target_expiration_date := public.compute_membership_expiration(current_date);
  end if;
  if not isfinite(target_expiration_date) or target_expiration_date <= current_date then
    raise exception 'Choose a membership expiration date later than today' using errcode = '22023';
  end if;
  select * into application from public.recruitment_applications a where a.id = target_application_id for update;
  if not found then raise exception 'Recruitment application was not found' using errcode = '22023'; end if;
  if application.applicant_id = (select auth.uid()) then
    raise exception 'You cannot approve your own application' using errcode = '42501';
  end if;
  update public.recruitment_applications set membership_expiration_date = target_expiration_date where id = target_application_id;
  return public.review_recruitment_application(target_application_id, 'selected', null, null, target_note);
end;
$$;
revoke execute on function public.approve_recruitment_membership(uuid, date, text) from public, anon;
grant execute on function public.approve_recruitment_membership(uuid, date, text) to authenticated;

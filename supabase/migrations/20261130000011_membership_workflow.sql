alter table public.membership_invitations
  add column accepted_by uuid references auth.users(id) on delete set null;

create or replace function public.record_membership_invitation_audit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.audit_logs (actor_id, action, target_type, target_id, metadata)
  values (
    (select auth.uid()),
    'membership_invitations.' || lower(tg_op),
    'membership_invitations',
    new.id::text,
    jsonb_build_object('status', new.status)
  );
  return new;
end;
$$;

create trigger membership_invitations_audit
after insert or update on public.membership_invitations
for each row execute function public.record_membership_invitation_audit();

create or replace function public.create_membership_invitation(
  target_email text,
  target_token_hash text,
  target_expires_at timestamptz
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  normalized_email text := lower(btrim(target_email));
  invitation_id uuid;
begin
  if auth.role() is distinct from 'authenticated'
     or (select auth.uid()) is null
     or not public.has_permission('memberships.manage') then
    raise exception 'Membership management permission is required'
      using errcode = '42501';
  end if;

  if normalized_email is null
     or char_length(normalized_email) > 320
     or normalized_email !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' then
    raise exception 'Provide a valid email address'
      using errcode = '22023';
  end if;

  if target_token_hash is null or target_token_hash !~ '^[0-9a-f]{64}$' then
    raise exception 'Token hash must be a SHA-256 hex digest'
      using errcode = '22023';
  end if;

  if target_expires_at is null
     or target_expires_at <= now()
     or target_expires_at > now() + interval '30 days' then
    raise exception 'Invitation expiry must be within the next 30 days'
      using errcode = '22023';
  end if;

  perform pg_advisory_xact_lock(hashtext(normalized_email)::bigint);

  if exists (
    select 1
    from auth.users u
    join public.memberships m on m.user_id = u.id
    where lower(u.email) = normalized_email
      and m.status not in ('rejected', 'withdrawn', 'expired', 'revoked', 'alumni')
  ) then
    raise exception 'This email already has an active membership request or membership'
      using errcode = '22023';
  end if;

  update public.membership_invitations
  set status = case when expires_at <= now() then 'expired' else 'revoked' end
  where lower(email) = normalized_email
    and status = 'pending';

  insert into public.membership_invitations (
    email, token_hash, invited_by, expires_at
  ) values (
    normalized_email, target_token_hash, (select auth.uid()), target_expires_at
  )
  returning id into invitation_id;

  return invitation_id;
end;
$$;

create or replace function public.revoke_membership_invitation(target_invitation_id uuid)
returns boolean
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

  update public.membership_invitations
  set status = 'revoked'
  where id = target_invitation_id
    and status = 'pending';

  if not found then
    raise exception 'Invitation is not pending'
      using errcode = '22023';
  end if;

  return true;
end;
$$;

create or replace function public.accept_membership_invitation(target_token_hash text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor_id uuid := (select auth.uid());
  actor_email text;
  actor_email_confirmed_at timestamptz;
  target_invitation_id uuid;
  invitation_email text;
  invitation public.membership_invitations%rowtype;
  existing_membership_id uuid;
  existing_membership_status text;
  result_membership_id uuid;
begin
  if auth.role() is distinct from 'authenticated' or actor_id is null then
    raise exception 'Sign in before accepting this invitation'
      using errcode = '42501';
  end if;

  select lower(u.email), u.email_confirmed_at
  into actor_email, actor_email_confirmed_at
  from auth.users u
  where u.id = actor_id;

  if actor_email_confirmed_at is null then
    raise exception 'Verify your email address before accepting this invitation'
      using errcode = '42501';
  end if;

  if target_token_hash is null or target_token_hash !~ '^[0-9a-f]{64}$' then
    raise exception 'Invitation is invalid or no longer available'
      using errcode = '22023';
  end if;

  select i.id, lower(btrim(i.email))
  into target_invitation_id, invitation_email
  from public.membership_invitations i
  where i.token_hash = target_token_hash;

  if not found then
    raise exception 'Invitation is invalid or no longer available'
      using errcode = '22023';
  end if;

  perform pg_advisory_xact_lock(hashtext(invitation_email)::bigint);

  select *
  into invitation
  from public.membership_invitations i
  where i.id = target_invitation_id
  for update;

  if not found then
    raise exception 'Invitation is invalid or no longer available'
      using errcode = '22023';
  end if;

  if invitation.status = 'accepted' and invitation.accepted_by = actor_id then
    select m.id into result_membership_id
    from public.memberships m
    where m.user_id = actor_id;

    if result_membership_id is not null then
      return result_membership_id;
    end if;
  end if;

  if invitation.status <> 'pending' or invitation.expires_at <= now() then
    raise exception 'Invitation has expired or is no longer available'
      using errcode = '22023';
  end if;

  if actor_email is null or actor_email <> lower(btrim(invitation.email)) then
    raise exception 'Sign in with the email address that received this invitation'
      using errcode = '42501';
  end if;

  select m.id, m.status
  into existing_membership_id, existing_membership_status
  from public.memberships m
  where m.user_id = actor_id
  for update;

  if existing_membership_id is null then
    insert into public.memberships (user_id, status, invited_by)
    values (actor_id, 'pending', invitation.invited_by)
    returning id into result_membership_id;
  elsif existing_membership_status in ('rejected', 'withdrawn', 'expired', 'revoked', 'alumni') then
    update public.memberships
    set status = 'pending',
        invited_by = invitation.invited_by,
        approved_by = null,
        approved_at = null,
        started_at = null,
        expires_at = null,
        grace_until = null
    where id = existing_membership_id
    returning id into result_membership_id;
  else
    raise exception 'This account already has a membership request or membership'
      using errcode = '22023';
  end if;

  update public.membership_invitations
  set status = 'accepted',
      accepted_at = now(),
      accepted_by = actor_id
  where id = invitation.id;

  if coalesce((
    select np.in_app_enabled
    from public.notification_preferences np
    where np.user_id = actor_id
      and np.category = 'membership'
  ), true) then
    insert into public.notifications (user_id, category, title, body, href)
    values (
      actor_id,
      'membership',
      'Invitation accepted',
      'Your membership request is awaiting administrator review.',
      '/dashboard/membership'
    );
  end if;

  return result_membership_id;
end;
$$;

create or replace function public.list_membership_requests()
returns table (
  membership_id uuid,
  user_id uuid,
  email text,
  display_name text,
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
  select m.id, m.user_id, coalesce(u.email, ''), p.display_name, m.created_at
  from public.memberships m
  join auth.users u on u.id = m.user_id
  left join public.profiles p on p.id = m.user_id
  where m.status = 'pending'
  order by m.created_at asc;
end;
$$;

create or replace function public.list_membership_invitations()
returns table (
  invitation_id uuid,
  email text,
  status text,
  created_at timestamptz,
  expires_at timestamptz,
  accepted_at timestamptz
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

  update public.membership_invitations as invitation_row
  set status = 'expired'
  where invitation_row.status = 'pending'
    and invitation_row.expires_at <= now();

  return query
  select i.id, i.email, i.status, i.created_at, i.expires_at, i.accepted_at
  from public.membership_invitations i
  order by i.created_at desc
  limit 100;
end;
$$;

create or replace function public.review_membership_request(
  target_membership_id uuid,
  target_decision text,
  target_expiration_date date default null
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  target_membership public.memberships%rowtype;
  new_status text;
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

  select *
  into target_membership
  from public.memberships m
  where m.id = target_membership_id
  for update;

  if not found or target_membership.status <> 'pending' then
    raise exception 'Membership request is not pending'
      using errcode = '22023';
  end if;

  if target_membership.user_id = (select auth.uid()) then
    raise exception 'You cannot review your own membership request'
      using errcode = '42501';
  end if;

  if target_decision = 'approve' then
    if target_expiration_date is null or target_expiration_date <= current_date then
      raise exception 'Choose an expiration date later than today'
        using errcode = '22023';
    end if;

    new_status := 'active';
    notification_title := 'Membership approved';
    notification_body := 'Your membership is active through the selected expiration date.';

    update public.memberships
    set status = new_status,
        approved_by = (select auth.uid()),
        approved_at = now(),
        started_at = now(),
        expires_at = ((target_expiration_date + 1)::timestamp at time zone 'UTC'),
        grace_until = null
    where id = target_membership_id;
  else
    if target_expiration_date is not null then
      raise exception 'An expiration date is only used when approving a request'
        using errcode = '22023';
    end if;

    new_status := 'rejected';
    notification_title := 'Membership request declined';
    notification_body := 'Your membership request was not approved. Contact the club if you have questions.';

    update public.memberships
    set status = new_status
    where id = target_membership_id;
  end if;

  if coalesce((
    select np.in_app_enabled
    from public.notification_preferences np
    where np.user_id = target_membership.user_id
      and np.category = 'membership'
  ), true) then
    insert into public.notifications (user_id, category, title, body, href)
    values (
      target_membership.user_id,
      'membership',
      notification_title,
      notification_body,
      '/dashboard/membership'
    );
  end if;

  return true;
end;
$$;

revoke execute on function public.record_membership_invitation_audit() from public, anon, authenticated;
revoke execute on function public.create_membership_invitation(text, text, timestamptz) from public, anon;
revoke execute on function public.revoke_membership_invitation(uuid) from public, anon;
revoke execute on function public.accept_membership_invitation(text) from public, anon;
revoke execute on function public.list_membership_requests() from public, anon;
revoke execute on function public.list_membership_invitations() from public, anon;
revoke execute on function public.review_membership_request(uuid, text, date) from public, anon;

grant execute on function public.create_membership_invitation(text, text, timestamptz) to authenticated;
grant execute on function public.revoke_membership_invitation(uuid) to authenticated;
grant execute on function public.accept_membership_invitation(text) to authenticated;
grant execute on function public.list_membership_requests() to authenticated;
grant execute on function public.list_membership_invitations() to authenticated;
grant execute on function public.review_membership_request(uuid, text, date) to authenticated;

revoke select on public.membership_invitations from anon, authenticated;

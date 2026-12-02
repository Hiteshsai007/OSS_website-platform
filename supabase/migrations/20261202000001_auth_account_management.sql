-- Authentication & Account Management Backend hardening, shared rate limits,
-- Google identity sync, privileged profile guards, and deletion requests.

alter table public.profiles
  add column if not exists username text,
  add column if not exists avatar_url text,
  add column if not exists account_status text not null default 'active'
    check (account_status in ('active', 'restricted', 'suspended', 'deletion_pending', 'deleted')),
  add column if not exists student_verified boolean not null default false;

grant update (username, avatar_url) on public.profiles to authenticated;

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'profiles_username_format'
  ) then
    alter table public.profiles
      add constraint profiles_username_format
      check (username is null or username ~ '^[a-z0-9][a-z0-9_-]{2,29}$');
  end if;
end $$;

create unique index if not exists profiles_username_lower_unique
  on public.profiles (lower(username))
  where username is not null;

alter table public.linked_accounts
  add column if not exists provider_email text,
  add column if not exists provider_avatar_url text,
  add column if not exists updated_at timestamptz not null default now();

create or replace function public.guard_profile_privileged_columns()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if current_user in ('authenticated', 'anon') then
    if new.account_status is distinct from old.account_status
      or new.student_verified is distinct from old.student_verified
      or new.student_verified_at is distinct from old.student_verified_at
      or new.github_verified_at is distinct from old.github_verified_at then
      raise exception 'Protected profile attributes can only be updated by backend workflows'
        using errcode = '42501';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists profiles_guard_privileged on public.profiles;
create trigger profiles_guard_privileged
before update on public.profiles
for each row execute function public.guard_profile_privileged_columns();

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  initial_name text;
begin
  initial_name := coalesce(
    nullif(btrim(new.raw_user_meta_data ->> 'display_name'), ''),
    nullif(btrim(new.raw_user_meta_data ->> 'full_name'), ''),
    split_part(new.email, '@', 1)
  );

  insert into public.profiles (id, display_name)
  values (new.id, initial_name)
  on conflict (id) do nothing;

  return new;
end;
$$;

create or replace function public.ensure_user_profile()
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor_id uuid := (select auth.uid());
  auth_email text;
  meta jsonb;
  resolved_name text;
begin
  if actor_id is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;

  select u.email, coalesce(u.raw_user_meta_data, '{}'::jsonb)
  into auth_email, meta
  from auth.users u
  where u.id = actor_id;

  resolved_name := coalesce(
    nullif(btrim(meta ->> 'display_name'), ''),
    nullif(btrim(meta ->> 'full_name'), ''),
    split_part(coalesce(auth_email, 'Contributor'), '@', 1)
  );

  insert into public.profiles (id, display_name)
  values (actor_id, resolved_name)
  on conflict (id) do nothing;

  insert into public.user_settings (user_id)
  values (actor_id)
  on conflict (user_id) do nothing;

  return actor_id;
end;
$$;

revoke execute on function public.ensure_user_profile() from public, anon;
grant execute on function public.ensure_user_profile() to authenticated;

create or replace function public.sync_google_account_identity()
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor_id uuid := (select auth.uid());
  confirmed_at timestamptz;
  provider_id_value text;
  identity_data_value jsonb;
  google_email text;
  google_name text;
  google_avatar text;
  linked_id uuid;
begin
  if actor_id is null then
    raise exception 'Authentication required to link Google identity' using errcode = '42501';
  end if;

  select u.email_confirmed_at into confirmed_at
  from auth.users u
  where u.id = actor_id;

  if confirmed_at is null then
    raise exception 'Verify your email before linking a Google account' using errcode = '42501';
  end if;

  select i.provider_id, coalesce(i.identity_data, '{}'::jsonb)
  into provider_id_value, identity_data_value
  from auth.identities i
  where i.user_id = actor_id
    and i.provider = 'google'
  order by i.created_at asc
  limit 1;

  if provider_id_value is null then
    raise exception 'Authorize a Google identity first' using errcode = '22023';
  end if;

  if exists (
    select 1
    from public.linked_accounts la
    where la.provider = 'google'
      and la.provider_user_id = provider_id_value
      and la.user_id <> actor_id
      and la.disconnected_at is null
  ) then
    raise exception 'This Google account is already linked to another platform account' using errcode = '23505';
  end if;

  google_email := nullif(btrim(identity_data_value ->> 'email'), '');
  google_name := coalesce(
    nullif(btrim(identity_data_value ->> 'full_name'), ''),
    nullif(btrim(identity_data_value ->> 'name'), ''),
    google_email
  );
  google_avatar := nullif(btrim(coalesce(identity_data_value ->> 'avatar_url', identity_data_value ->> 'picture')), '');
  if google_avatar is not null and google_avatar !~ '^https://' then
    google_avatar := null;
  end if;

  update public.linked_accounts
  set provider_username = google_name,
      provider_email = google_email,
      provider_avatar_url = google_avatar,
      updated_at = now()
  where user_id = actor_id
    and provider = 'google'
    and provider_user_id = provider_id_value
    and disconnected_at is null
  returning id into linked_id;

  if linked_id is null then
    insert into public.linked_accounts (
      user_id,
      provider,
      provider_user_id,
      provider_username,
      provider_email,
      provider_avatar_url
    )
    values (
      actor_id,
      'google',
      provider_id_value,
      google_name,
      google_email,
      google_avatar
    )
    returning id into linked_id;

    insert into public.audit_logs (actor_id, action, target_type, target_id, metadata)
    values (
      actor_id,
      'identity.linked',
      'linked_account',
      linked_id::text,
      jsonb_build_object('provider', 'google')
    );
  end if;

  return linked_id;
end;
$$;

revoke execute on function public.sync_google_account_identity() from public, anon;
grant execute on function public.sync_google_account_identity() to authenticated;

create or replace function public.disconnect_linked_provider(p_provider text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor_id uuid := (select auth.uid());
begin
  if actor_id is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;

  if p_provider not in ('github', 'google') then
    raise exception 'Unsupported provider' using errcode = '22023';
  end if;

  if p_provider = 'github' then
    perform public.disconnect_github_account();
  else
    update public.linked_accounts
    set disconnected_at = now(),
        updated_at = now()
    where user_id = actor_id
      and provider = 'google'
      and disconnected_at is null;

    insert into public.audit_logs (actor_id, action, target_type, target_id, metadata)
    values (actor_id, 'identity.disconnected', 'linked_account', actor_id::text, jsonb_build_object('provider', 'google'));
  end if;
end;
$$;

revoke execute on function public.disconnect_linked_provider(text) from public, anon;
grant execute on function public.disconnect_linked_provider(text) to authenticated;

create table if not exists public.auth_rate_limits (
  key text primary key,
  attempts integer not null default 0,
  window_started_at timestamptz not null default now(),
  locked_until timestamptz,
  updated_at timestamptz not null default now()
);

alter table public.auth_rate_limits enable row level security;
revoke all on public.auth_rate_limits from public, anon, authenticated;

create or replace function public.consume_auth_rate_limit(
  p_key text,
  p_max integer,
  p_window_seconds integer,
  p_lock_seconds integer default 900
)
returns table (
  allowed boolean,
  remaining integer,
  retry_after_seconds integer
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  safe_key text := left(coalesce(btrim(p_key), ''), 160);
  safe_max integer := greatest(1, least(coalesce(p_max, 5), 200));
  safe_window interval := make_interval(secs => greatest(10, least(coalesce(p_window_seconds, 900), 86400)));
  safe_lock interval := make_interval(secs => greatest(0, least(coalesce(p_lock_seconds, 900), 86400)));
  now_ts timestamptz := now();
  rec public.auth_rate_limits%rowtype;
  next_attempts integer;
  next_lock timestamptz;
begin
  if safe_key = '' then
    raise exception 'Rate limit key is required' using errcode = '22023';
  end if;

  delete from public.auth_rate_limits
  where ctid in (
    select ctid
    from public.auth_rate_limits
    where (locked_until is not null and locked_until < now_ts - interval '1 hour')
       or (locked_until is null and window_started_at < now_ts - interval '1 day')
    limit 100
  );

  insert into public.auth_rate_limits (key, attempts, window_started_at, updated_at)
  values (safe_key, 0, now_ts, now_ts)
  on conflict (key) do nothing;

  select * into rec
  from public.auth_rate_limits
  where key = safe_key
  for update;

  if rec.locked_until is not null and rec.locked_until > now_ts then
    return query select false, 0, greatest(1, ceil(extract(epoch from (rec.locked_until - now_ts)))::integer);
    return;
  end if;

  if rec.window_started_at + safe_window <= now_ts or (rec.locked_until is not null and rec.locked_until <= now_ts) then
    next_attempts := 1;
    update public.auth_rate_limits
    set attempts = next_attempts,
        window_started_at = now_ts,
        locked_until = null,
        updated_at = now_ts
    where key = safe_key;
    return query select true, greatest(0, safe_max - next_attempts), 0;
    return;
  end if;

  next_attempts := rec.attempts + 1;
  if next_attempts > safe_max then
    next_lock := case when safe_lock > interval '0 seconds' then now_ts + safe_lock else rec.window_started_at + safe_window end;
    update public.auth_rate_limits
    set attempts = next_attempts,
        locked_until = next_lock,
        updated_at = now_ts
    where key = safe_key;
    return query select false, 0, greatest(1, ceil(extract(epoch from (next_lock - now_ts)))::integer);
    return;
  end if;

  update public.auth_rate_limits
  set attempts = next_attempts,
      updated_at = now_ts
  where key = safe_key;

  return query select true, greatest(0, safe_max - next_attempts), 0;
end;
$$;

revoke execute on function public.consume_auth_rate_limit(text, integer, integer, integer) from public, anon, authenticated;

create table if not exists public.account_deletion_requests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  status text not null default 'pending' check (status in ('pending', 'cancelled', 'completed')),
  reason text,
  requested_at timestamptz not null default now(),
  processed_at timestamptz
);

create unique index if not exists account_deletion_pending_unique
  on public.account_deletion_requests (user_id)
  where status = 'pending';

alter table public.account_deletion_requests enable row level security;

create policy account_deletion_owner_read
on public.account_deletion_requests for select
using ((select auth.uid()) = user_id);

revoke insert, update, delete on public.account_deletion_requests from anon, authenticated;

create or replace function public.request_account_deletion(p_reason text default null)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor_id uuid := (select auth.uid());
  cleaned_reason text := left(nullif(btrim(coalesce(p_reason, '')), ''), 500);
  current_status text;
  req_id uuid;
begin
  if actor_id is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;

  select p.account_status into current_status
  from public.profiles p
  where p.id = actor_id
  for update;

  if current_status is null then
    raise exception 'Profile not found' using errcode = '22023';
  end if;

  if current_status in ('suspended', 'deleted') then
    raise exception 'Cannot request deletion for a suspended or deleted account' using errcode = '42501';
  end if;

  select id into req_id
  from public.account_deletion_requests
  where user_id = actor_id
    and status = 'pending';

  if req_id is null then
    insert into public.account_deletion_requests (user_id, status, reason)
    values (actor_id, 'pending', cleaned_reason)
    returning id into req_id;
  end if;

  update public.profiles
  set account_status = 'deletion_pending',
      updated_at = now()
  where id = actor_id;

  insert into public.audit_logs (actor_id, action, target_type, target_id, metadata)
  values (
    actor_id,
    'account.deletion_requested',
    'account_deletion_request',
    req_id::text,
    jsonb_build_object('has_reason', cleaned_reason is not null)
  );

  return req_id;
end;
$$;

revoke execute on function public.request_account_deletion(text) from public, anon;
grant execute on function public.request_account_deletion(text) to authenticated;

create or replace function public.record_auth_audit_event(
  p_action text,
  p_target_type text default 'auth',
  p_target_id text default null,
  p_metadata jsonb default '{}'::jsonb,
  p_actor_id uuid default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor_id uuid := coalesce((select auth.uid()), p_actor_id);
  safe_action text := btrim(coalesce(p_action, ''));
  safe_metadata jsonb := coalesce(p_metadata, '{}'::jsonb);
begin
  if safe_action not in (
    'auth.login',
    'auth.login_failed',
    'auth.register',
    'auth.logout',
    'auth.logout_all',
    'auth.password_reset_requested',
    'auth.password_updated',
    'auth.email_change_requested',
    'auth.verification_resent',
    'identity.linked',
    'identity.disconnected',
    'identity.github_replaced',
    'mfa.enrolled',
    'mfa.verified',
    'mfa.unenrolled',
    'account.deletion_requested'
  ) then
    raise exception 'Unsupported audit action' using errcode = '22023';
  end if;

  if octet_length(safe_metadata::text) > 4096 then
    safe_metadata := jsonb_build_object('truncated', true);
  end if;

  insert into public.audit_logs (actor_id, action, target_type, target_id, metadata)
  values (
    actor_id,
    safe_action,
    left(coalesce(btrim(p_target_type), 'auth'), 60),
    left(nullif(btrim(coalesce(p_target_id, '')), ''), 120),
    safe_metadata
  );
end;
$$;

revoke execute on function public.record_auth_audit_event(text, text, text, jsonb, uuid) from public, anon, authenticated;

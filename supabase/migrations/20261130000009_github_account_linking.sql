create or replace function public.sync_github_account_identity()
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor_id uuid := (select auth.uid());
  confirmed_at timestamptz;
  identity_count integer;
  provider_id_value text;
  identity_data_value jsonb;
  github_account_id_value bigint;
  username_value text;
  avatar_value text;
  active_github_account public.github_accounts%rowtype;
  active_linked_account public.linked_accounts%rowtype;
  previous_github_account public.github_accounts%rowtype;
  account_record_id uuid;
  account_verified_at timestamptz;
  violated_constraint text;
begin
  if actor_id is null then
    raise exception 'Sign in with a verified email address to link GitHub'
      using errcode = '42501';
  end if;

  select u.email_confirmed_at into confirmed_at
  from auth.users u
  where u.id = actor_id;

  if confirmed_at is null then
    raise exception 'Verify your email address before linking a GitHub account'
      using errcode = '42501';
  end if;

  select count(*) into identity_count
  from auth.identities i
  where i.user_id = actor_id
    and i.provider = 'github';

  if identity_count = 0 then
    raise exception 'Authorize a GitHub identity before linking this account'
      using errcode = '22023';
  end if;
  if identity_count > 1 then
    raise exception 'Only one GitHub identity can be linked to a platform account'
      using errcode = '22023';
  end if;

  select i.provider_id, i.identity_data
  into provider_id_value, identity_data_value
  from auth.identities i
  where i.user_id = actor_id
    and i.provider = 'github'
  for update;

  if provider_id_value !~ '^[1-9][0-9]{0,18}$' then
    raise exception 'GitHub returned an invalid account identifier'
      using errcode = '22023';
  end if;

  begin
    github_account_id_value := provider_id_value::bigint;
  exception
    when numeric_value_out_of_range then
      raise exception 'GitHub returned an invalid account identifier'
        using errcode = '22023';
  end;

  username_value := coalesce(
    nullif(btrim(identity_data_value ->> 'user_name'), ''),
    nullif(btrim(identity_data_value ->> 'login'), ''),
    nullif(btrim(identity_data_value ->> 'preferred_username'), '')
  );
  if username_value is null
    or char_length(username_value) > 39
    or username_value !~ '^[A-Za-z0-9-]+$'
    or username_value ~ '(^-|-$|--)' then
    raise exception 'GitHub did not return a valid public username'
      using errcode = '22023';
  end if;

  avatar_value := coalesce(
    nullif(btrim(identity_data_value ->> 'avatar_url'), ''),
    nullif(btrim(identity_data_value ->> 'picture'), '')
  );
  if avatar_value !~ '^https://avatars[.]githubusercontent[.]com/' then
    avatar_value := null;
  end if;

  select * into active_github_account
  from public.github_accounts ga
  where ga.user_id = actor_id
    and ga.disconnected_at is null
  for update;

  select * into active_linked_account
  from public.linked_accounts la
  where la.user_id = actor_id
    and la.provider = 'github'
    and la.disconnected_at is null
  for update;

  if found and active_linked_account.provider_user_id <> provider_id_value then
    raise exception 'Disconnect the current GitHub account before linking a different one'
      using errcode = '22023';
  end if;
  if active_github_account.id is not null
    and active_github_account.github_account_id <> github_account_id_value then
    raise exception 'Disconnect the current GitHub account before linking a different one'
      using errcode = '22023';
  end if;

  if exists (
    select 1
    from public.github_accounts ga
    where ga.github_account_id = github_account_id_value
      and ga.user_id <> actor_id
      and ga.disconnected_at is null
  ) or exists (
    select 1
    from public.linked_accounts la
    where la.provider = 'github'
      and la.provider_user_id = provider_id_value
      and la.user_id <> actor_id
      and la.disconnected_at is null
  ) then
    raise exception 'This GitHub account is already linked to another platform account'
      using errcode = '23505';
  end if;

  select * into previous_github_account
  from public.github_accounts ga
  where ga.user_id = actor_id
  order by ga.created_at desc, ga.id desc
  limit 1;

  if active_github_account.id is not null then
    account_record_id := active_github_account.id;
    account_verified_at := active_github_account.verified_at;

    if active_github_account.username is distinct from username_value
      or active_github_account.profile_url is distinct from ('https://github.com/' || username_value)
      or active_github_account.avatar_url is distinct from avatar_value then
      update public.github_accounts
      set username = username_value,
          profile_url = 'https://github.com/' || username_value,
          avatar_url = avatar_value
      where id = active_github_account.id;
    end if;
  else
    insert into public.github_accounts (
      user_id, github_account_id, username, profile_url, avatar_url
    ) values (
      actor_id, github_account_id_value, username_value,
      'https://github.com/' || username_value, avatar_value
    )
    returning id, verified_at into account_record_id, account_verified_at;

    if previous_github_account.id is not null
      and previous_github_account.github_account_id <> github_account_id_value
      and coalesce((
        select np.in_app_enabled
        from public.notification_preferences np
        where np.user_id = actor_id
          and np.category = 'github'
      ), true) then
      insert into public.notifications (user_id, category, title, body, href)
      values (
        actor_id,
        'github',
        'GitHub account changed',
        'Your linked GitHub account changed from @' || previous_github_account.username
          || ' to @' || username_value
          || '. Existing contribution requests retain their original account attribution.',
        '/dashboard/profile'
      );
    end if;
  end if;

  if active_linked_account.id is null then
    insert into public.linked_accounts (
      user_id, provider, provider_user_id, provider_username
    ) values (
      actor_id, 'github', provider_id_value, username_value
    );
  elsif active_linked_account.provider_username is distinct from username_value then
    update public.linked_accounts
    set provider_username = username_value
    where id = active_linked_account.id;
  end if;

  update public.profiles
  set github_verified_at = account_verified_at
  where id = actor_id;

  return account_record_id;
exception
  when unique_violation then
    get stacked diagnostics violated_constraint = constraint_name;
    if violated_constraint in (
      'github_accounts_id_active_unique',
      'linked_accounts_provider_active_unique'
    ) then
      raise exception 'This GitHub account is already linked to another platform account'
        using errcode = '23505';
    elsif violated_constraint in (
      'github_accounts_user_active_unique',
      'linked_accounts_user_provider_active_unique'
    ) then
      raise exception 'Disconnect the current GitHub account before linking a different one'
        using errcode = '23505';
    end if;
    raise;
end;
$$;

revoke execute on function public.sync_github_account_identity() from public, anon;
grant execute on function public.sync_github_account_identity() to authenticated;

create or replace function public.disconnect_github_account()
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor_id uuid := (select auth.uid());
  confirmed_at timestamptz;
  active_account public.github_accounts%rowtype;
  authenticated_at timestamptz;
begin
  if actor_id is null then
    raise exception 'Sign in with a verified email address to disconnect GitHub'
      using errcode = '42501';
  end if;

  select u.email_confirmed_at into confirmed_at
  from auth.users u
  where u.id = actor_id;

  if confirmed_at is null then
    raise exception 'Verify your email address before disconnecting GitHub'
      using errcode = '42501';
  end if;

  begin
    authenticated_at := to_timestamp(((select auth.jwt()) ->> 'auth_time')::double precision);
  exception
    when invalid_text_representation or numeric_value_out_of_range then
      authenticated_at := null;
  end;
  if authenticated_at is null
    or authenticated_at < now() - interval '10 minutes'
    or authenticated_at > now() + interval '1 minute' then
    raise exception 'Reauthenticate within the last 10 minutes before disconnecting GitHub'
      using errcode = '42501';
  end if;

  if exists (
    select 1
    from auth.identities i
    where i.user_id = actor_id
      and i.provider = 'github'
  ) then
    raise exception 'Unlink the GitHub identity before disconnecting this account'
      using errcode = '22023';
  end if;

  select * into active_account
  from public.github_accounts ga
  where ga.user_id = actor_id
    and ga.disconnected_at is null
  for update;

  if active_account.id is null then
    raise exception 'No active GitHub account is linked'
      using errcode = '22023';
  end if;

  update public.github_accounts
  set disconnected_at = now()
  where id = active_account.id;

  update public.linked_accounts
  set disconnected_at = now()
  where user_id = actor_id
    and provider = 'github'
    and disconnected_at is null;

  update public.profiles
  set github_verified_at = null
  where id = actor_id;

  return active_account.id;
end;
$$;

revoke execute on function public.disconnect_github_account() from public, anon;
grant execute on function public.disconnect_github_account() to authenticated;

alter table public.contribution_requests
  add column if not exists github_account_record_id uuid
    references public.github_accounts(id) on delete set null;

create index if not exists contribution_requests_github_account_record_idx
  on public.contribution_requests (github_account_record_id)
  where github_account_record_id is not null;

create or replace function public.capture_contribution_github_identity()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  linked_account public.github_accounts%rowtype;
begin
  select * into linked_account
  from public.github_accounts ga
  where ga.user_id = new.requester_id
    and ga.disconnected_at is null
  for share;

  if linked_account.id is not null then
    new.github_account_record_id := linked_account.id;
    new.github_username := linked_account.username;
  else
    new.github_account_record_id := null;
  end if;

  return new;
end;
$$;

revoke execute on function public.capture_contribution_github_identity() from public, anon, authenticated;

drop trigger if exists contribution_requests_capture_github_identity on public.contribution_requests;
create trigger contribution_requests_capture_github_identity
before insert on public.contribution_requests
for each row execute function public.capture_contribution_github_identity();

-- GitHub account replacement history and identity eras (issue #42, PRD 9.2-9.4).
-- Records the old->new identity mapping for every account replacement so that
-- past contribution attribution can be split across identities and replacement
-- history is auditable. Writes happen only through the guarded RPCs.

create table if not exists public.github_account_replacements (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  old_provider_id text not null check (old_provider_id ~ '^[1-9][0-9]{0,18}$'),
  old_login text not null check (char_length(old_login) between 1 and 100),
  new_provider_id text check (new_provider_id is null or new_provider_id ~ '^[1-9][0-9]{0,18}$'),
  new_login text check (new_login is null or char_length(new_login) between 1 and 100),
  status text not null default 'pending_link' check (status in ('pending_link', 'completed', 'cancelled')),
  created_at timestamptz not null default clock_timestamp(),
  completed_at timestamptz
);

-- Two pending replacements for one user would race the OAuth callback.
create unique index github_account_replacements_pending_uq
  on public.github_account_replacements (user_id)
  where status = 'pending_link';

alter table public.github_account_replacements enable row level security;
revoke all on public.github_account_replacements from public, anon, authenticated;
grant select on public.github_account_replacements to authenticated;

create policy github_account_replacements_select_own
  on public.github_account_replacements for select
  to authenticated
  using (user_id = auth.uid());

-- Record a replacement intent with the old identity identifiers (issue #42:
-- the audit record must capture old/new GitHub identity identifiers).
create or replace function public.record_github_account_replacement(
  p_old_provider_id text,
  p_old_login text
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid;
begin
  if coalesce(auth.role(), '') <> 'authenticated' or auth.uid() is null then
    raise exception 'Replacement recording is not authorized'
      using errcode = '42501';
  end if;
  if p_old_provider_id is null or p_old_provider_id !~ '^[1-9][0-9]{0,18}$'
     or p_old_login is null or char_length(p_old_login) not between 1 and 100 then
    raise exception 'Invalid GitHub identity details' using errcode = '22023';
  end if;
  -- A replacement always happens in place of an existing link.
  if not exists (
    select 1 from auth.identities i
    where i.user_id = auth.uid() and i.provider = 'github' and i.provider_id = p_old_provider_id
  ) then
    raise exception 'GitHub identity is not linked to this account' using errcode = '22023';
  end if;

  insert into public.github_account_replacements (user_id, old_provider_id, old_login)
  values (auth.uid(), p_old_provider_id, p_old_login)
  returning id into v_id;
  return v_id;
end;
$$;
revoke all on function public.record_github_account_replacement(text, text) from public, anon;
grant execute on function public.record_github_account_replacement(text, text) to authenticated;

-- Complete the pending replacement once the new GitHub identity is linked:
-- records the new identifiers and notifies the user (security category, which
-- can never be disabled). Activity reconciliation: rows stay attributed to the
-- stable user record, and public.github_identity_at() splits attribution per
-- identity era, so re-scoring over user rows cannot double count.
create or replace function public.complete_github_account_replacement(
  p_new_provider_id text,
  p_new_login text
) returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  v_row public.github_account_replacements%rowtype;
begin
  if coalesce(auth.role(), '') <> 'authenticated' or auth.uid() is null then
    raise exception 'Replacement completion is not authorized'
      using errcode = '42501';
  end if;
  if p_new_provider_id is null or p_new_provider_id !~ '^[1-9][0-9]{0,18}$'
     or p_new_login is null or char_length(p_new_login) not between 1 and 100 then
    raise exception 'Invalid GitHub identity details' using errcode = '22023';
  end if;

  select * into v_row
  from public.github_account_replacements r
  where r.user_id = auth.uid() and r.status = 'pending_link'
  order by r.created_at desc
  limit 1
  for update;
  if not found then
    return false;
  end if;

  update public.github_account_replacements
  set new_provider_id = p_new_provider_id,
      new_login = p_new_login,
      status = 'completed',
      completed_at = clock_timestamp()
  where id = v_row.id;

  insert into public.notifications (user_id, category, title, body, href, priority)
  values (
    auth.uid(),
    'security',
    'GitHub account replaced',
    'Your club account is now connected to a different GitHub account. Past contributions stay attributed to the previous GitHub identity; new activity is attributed to the new one.',
    '/dashboard/profile',
    'important'
  );
  return true;
end;
$$;
revoke all on function public.complete_github_account_replacement(text, text) from public, anon;
grant execute on function public.complete_github_account_replacement(text, text) to authenticated;

-- Historical attribution helper: which GitHub identity was active at a time.
-- Era boundaries come from the replacement history: before the first
-- replacement the era belongs to the oldest recorded old identity, between
-- replacements to that replacement's new identity, and after the latest one to
-- its new identity (falling back to the currently linked identity).
create or replace function public.github_identity_at(p_user_id uuid, p_at timestamptz)
returns table (provider_id text, login text)
language plpgsql stable security definer set search_path = '' as $$
declare
  v_provider_id text;
  v_login text;
begin
  -- Latest completed replacement at-or-before p_at defines the era.
  select r.new_provider_id, r.new_login
  into v_provider_id, v_login
  from public.github_account_replacements r
  where r.user_id = p_user_id and r.status = 'completed' and r.created_at <= p_at
  order by r.created_at desc
  limit 1;

  if v_provider_id is null then
    -- p_at predates every replacement: the original identity era.
    select r.old_provider_id, r.old_login
    into v_provider_id, v_login
    from public.github_account_replacements r
    where r.user_id = p_user_id and r.status = 'completed'
    order by r.created_at asc
    limit 1;
  end if;

  if v_provider_id is null then
    -- No completed history: the currently linked identity.
    select i.provider_id, (i.identity_data ->> 'user_name')
    into v_provider_id, v_login
    from auth.identities i
    where i.user_id = p_user_id and i.provider = 'github';
  end if;

  if v_provider_id is not null then
    return query select v_provider_id, v_login;
  end if;
end;
$$;
revoke all on function public.github_identity_at(uuid, timestamptz) from public, anon;
grant execute on function public.github_identity_at(uuid, timestamptz) to authenticated, service_role;

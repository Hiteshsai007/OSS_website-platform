create table public.github_repositories (
  github_repository_id bigint primary key check (github_repository_id > 0),
  owner_login text not null check (length(trim(owner_login)) > 0),
  name text not null check (length(trim(name)) > 0),
  full_name text not null unique check (length(trim(full_name)) > 0),
  repository_url text not null check (repository_url ~ '^https://github\.com/[^[:space:]]+$'),
  description text,
  language text,
  stargazers_count integer not null check (stargazers_count >= 0),
  forks_count integer not null check (forks_count >= 0),
  open_issues_count integer not null check (open_issues_count >= 0),
  is_private boolean not null,
  is_archived boolean not null,
  pushed_at timestamptz,
  github_updated_at timestamptz not null,
  synced_at timestamptz not null default now(),
  removed_at timestamptz
);

create table public.github_webhook_events (
  delivery_id text primary key check (length(delivery_id) between 1 and 128),
  event_name text not null check (event_name ~ '^[a-z_]{1,64}$'),
  action text,
  github_repository_id bigint,
  outcome text not null check (outcome in ('processed', 'ignored')),
  received_at timestamptz not null default now()
);

create index github_repositories_owner_name_idx
  on public.github_repositories (owner_login, name);
create index github_repositories_synced_at_idx
  on public.github_repositories (synced_at desc);
create index github_webhook_events_received_at_idx
  on public.github_webhook_events (received_at desc);

alter table public.github_repositories enable row level security;
alter table public.github_webhook_events enable row level security;

create policy github_repositories_linked_project_read
on public.github_repositories for select to anon, authenticated
using (
  not is_private
  and exists (
    select 1
    from public.projects p
    where p.github_repository_id = github_repositories.github_repository_id
  )
);

create policy github_repositories_manager_read
on public.github_repositories for select to authenticated
using (public.has_permission('projects.manage'));

revoke all on public.github_repositories, public.github_webhook_events from anon, authenticated;
grant select on public.github_repositories to anon, authenticated;
grant select, insert, update on public.github_repositories to service_role;
grant select, insert on public.github_webhook_events to service_role;

create or replace function public.process_github_webhook_delivery(
  p_delivery_id text,
  p_event_name text,
  p_action text,
  p_repository jsonb
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  inserted_delivery boolean := false;
  repository_id bigint;
  outcome_value text;
begin
  if auth.role() is distinct from 'service_role' then
    raise exception 'service role required' using errcode = '42501';
  end if;

  if p_delivery_id is null or length(p_delivery_id) not between 1 and 128 then
    raise exception 'invalid delivery id' using errcode = '22023';
  end if;
  if p_event_name is null or p_event_name !~ '^[a-z_]{1,64}$' then
    raise exception 'invalid event name' using errcode = '22023';
  end if;
  if p_action is not null and length(p_action) > 100 then
    raise exception 'invalid event action' using errcode = '22023';
  end if;

  if p_repository is not null then
    if jsonb_typeof(p_repository) <> 'object'
      or coalesce(p_repository->>'id', '') !~ '^[1-9][0-9]*$' then
      raise exception 'invalid repository data' using errcode = '22023';
    end if;
    repository_id := (p_repository->>'id')::bigint;
  end if;

  outcome_value := case
    when p_event_name = 'repository'
      and p_action in ('created', 'edited', 'deleted', 'archived', 'unarchived',
                       'publicized', 'privatized', 'transferred', 'renamed')
      then 'processed'
    else 'ignored'
  end;

  insert into public.github_webhook_events (
    delivery_id, event_name, action, github_repository_id, outcome
  ) values (
    p_delivery_id, p_event_name, p_action, repository_id, outcome_value
  )
  on conflict (delivery_id) do nothing
  returning true into inserted_delivery;

  if not coalesce(inserted_delivery, false) then
    return false;
  end if;

  if outcome_value = 'processed' then
    if p_repository is null
      or coalesce(p_repository->>'name', '') = ''
      or coalesce(p_repository->>'full_name', '') = ''
      or coalesce(p_repository->>'html_url', '') !~ '^https://github\.com/[^[:space:]]+$'
      or coalesce(p_repository#>>'{owner,login}', '') = ''
      or coalesce(p_repository->>'stargazers_count', '') !~ '^[0-9]+$'
      or coalesce(p_repository->>'forks_count', '') !~ '^[0-9]+$'
      or coalesce(p_repository->>'open_issues_count', '') !~ '^[0-9]+$'
      or coalesce(p_repository->>'private', '') not in ('true', 'false')
      or coalesce(p_repository->>'archived', '') not in ('true', 'false')
      or coalesce(p_repository->>'updated_at', '') = '' then
      raise exception 'repository event is missing valid metadata' using errcode = '22023';
    end if;

    insert into public.github_repositories (
      github_repository_id, owner_login, name, full_name, repository_url,
      description, language, stargazers_count, forks_count, open_issues_count,
      is_private, is_archived, pushed_at, github_updated_at, synced_at, removed_at
    ) values (
      repository_id,
      p_repository#>>'{owner,login}',
      p_repository->>'name',
      p_repository->>'full_name',
      p_repository->>'html_url',
      p_repository->>'description',
      p_repository->>'language',
      (p_repository->>'stargazers_count')::integer,
      (p_repository->>'forks_count')::integer,
      (p_repository->>'open_issues_count')::integer,
      (p_repository->>'private')::boolean,
      (p_repository->>'archived')::boolean,
      nullif(p_repository->>'pushed_at', '')::timestamptz,
      (p_repository->>'updated_at')::timestamptz,
      now(),
      case when p_action = 'deleted' then now() else null end
    )
    on conflict (github_repository_id) do update set
      owner_login = excluded.owner_login,
      name = excluded.name,
      full_name = excluded.full_name,
      repository_url = excluded.repository_url,
      description = excluded.description,
      language = excluded.language,
      stargazers_count = excluded.stargazers_count,
      forks_count = excluded.forks_count,
      open_issues_count = excluded.open_issues_count,
      is_private = excluded.is_private,
      is_archived = excluded.is_archived,
      pushed_at = excluded.pushed_at,
      github_updated_at = excluded.github_updated_at,
      synced_at = excluded.synced_at,
      removed_at = excluded.removed_at;

    update public.projects
    set repository_url = p_repository->>'html_url',
        github_stars = (p_repository->>'stargazers_count')::integer,
        github_forks = (p_repository->>'forks_count')::integer,
        last_activity_at = coalesce(
          nullif(p_repository->>'pushed_at', '')::timestamptz,
          last_activity_at
        ),
        github_synced_at = now()
    where github_repository_id = repository_id
      and source = 'github_org'
      and p_repository->>'private' = 'false';
  end if;

  return true;
end;
$$;

revoke all on function public.process_github_webhook_delivery(text, text, text, jsonb)
  from public, anon, authenticated;
grant execute on function public.process_github_webhook_delivery(text, text, text, jsonb)
  to service_role;

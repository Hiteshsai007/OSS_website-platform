create table public.github_work_items (
  github_item_id bigint primary key check (github_item_id > 0),
  github_repository_id bigint not null check (github_repository_id > 0),
  item_number integer not null check (item_number > 0),
  item_type text not null check (item_type in ('issue', 'pull_request')),
  title text not null check (length(trim(title)) between 1 and 500),
  html_url text not null check (html_url ~ '^https://github\.com/[^[:space:]]+$'),
  state text not null check (state in ('open', 'closed')),
  author_login text,
  labels text[] not null default '{}'
    check (array_position(labels, '') is null),
  is_draft boolean,
  is_merged boolean not null default false,
  merged_at timestamptz,
  closed_at timestamptz,
  review_state text
    check (review_state is null or review_state in ('approved', 'changes_requested', 'commented', 'dismissed', 'pending')),
  reviewer_login text,
  reviewed_at timestamptz,
  created_at timestamptz not null,
  updated_at timestamptz not null,
  synced_at timestamptz not null default now(),
  is_deleted boolean not null default false,
  unique (github_repository_id, item_number),
  check (merged_at is null or is_merged)
);

create index github_work_items_repository_type_state_idx
  on public.github_work_items (github_repository_id, item_type, state, updated_at desc);
create index github_work_items_labels_idx
  on public.github_work_items using gin (labels);

alter table public.github_work_items enable row level security;

create policy github_work_items_visible_project_read
on public.github_work_items for select to anon, authenticated
using (
  not is_deleted
  and exists (
    select 1
    from public.github_repositories gr
    join public.projects p on p.github_repository_id = gr.github_repository_id
    where gr.github_repository_id = github_work_items.github_repository_id
      and not gr.is_private
  )
);

create policy github_work_items_manager_read
on public.github_work_items for select to authenticated
using (public.has_permission('projects.manage'));

revoke all on public.github_work_items from anon, authenticated;
grant select on public.github_work_items to anon, authenticated;
grant select, insert, update on public.github_work_items to service_role;

create or replace function public.process_github_activity_delivery(
  p_delivery_id text,
  p_event_name text,
  p_action text,
  p_repository jsonb,
  p_issue jsonb,
  p_pull_request jsonb,
  p_review jsonb
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  inserted_delivery boolean := false;
  repository_id bigint;
  item_data jsonb;
  item_id bigint;
  item_number_value integer;
  item_type_value text;
  item_labels text[];
  item_is_draft boolean;
  item_is_merged boolean := false;
  item_merged_at timestamptz;
  review_state_value text;
  reviewer_login_value text;
  reviewed_at_value timestamptz;
begin
  if auth.role() is distinct from 'service_role' then
    raise exception 'service role required' using errcode = '42501';
  end if;

  if p_delivery_id is null or length(p_delivery_id) not between 1 and 128 then
    raise exception 'invalid delivery id' using errcode = '22023';
  end if;
  if p_action is null or length(p_action) > 100 then
    raise exception 'invalid event action' using errcode = '22023';
  end if;
  if p_repository is null or jsonb_typeof(p_repository) <> 'object'
    or coalesce(p_repository->>'id', '') !~ '^[1-9][0-9]*$' then
    raise exception 'invalid repository data' using errcode = '22023';
  end if;
  repository_id := (p_repository->>'id')::bigint;

  if p_event_name is null or p_event_name not in ('issues', 'pull_request', 'pull_request_review') then
    raise exception 'unsupported activity event' using errcode = '22023';
  end if;

  insert into public.github_webhook_events (
    delivery_id, event_name, action, github_repository_id, outcome
  ) values (
    p_delivery_id, p_event_name, p_action, repository_id, 'processed'
  )
  on conflict (delivery_id) do nothing
  returning true into inserted_delivery;

  if not coalesce(inserted_delivery, false) then
    return false;
  end if;

  if p_event_name = 'issues' then
    item_data := p_issue;
    item_type_value := case
      when p_issue ? 'pull_request' then 'pull_request'
      else 'issue'
    end;
  elsif p_event_name = 'pull_request' or p_event_name = 'pull_request_review' then
    item_data := p_pull_request;
    item_type_value := 'pull_request';
  end if;

  if item_data is null or jsonb_typeof(item_data) <> 'object'
    or coalesce(item_data->>'id', '') !~ '^[1-9][0-9]*$'
    or coalesce(item_data->>'number', '') !~ '^[1-9][0-9]*$'
    or coalesce(item_data->>'title', '') = ''
    or length(item_data->>'title') > 500
    or coalesce(item_data->>'html_url', '') !~ '^https://github\.com/[^[:space:]]+$'
    or coalesce(item_data->>'state', '') not in ('open', 'closed')
    or coalesce(item_data->>'created_at', '') = ''
    or coalesce(item_data->>'updated_at', '') = '' then
    raise exception 'activity event is missing valid item data' using errcode = '22023';
  end if;
  if item_data ? 'labels' and jsonb_typeof(item_data->'labels') <> 'array' then
    raise exception 'invalid item labels' using errcode = '22023';
  end if;

  item_id := (item_data->>'id')::bigint;
  item_number_value := (item_data->>'number')::integer;
  select coalesce(array_agg(label->>'name'), '{}'::text[])
  into item_labels
  from jsonb_array_elements(coalesce(item_data->'labels', '[]'::jsonb)) as labels(label);

  if p_event_name = 'pull_request' then
    if coalesce(p_pull_request->>'draft', '') not in ('true', 'false')
      or coalesce(p_pull_request->>'merged', '') not in ('true', 'false') then
      raise exception 'pull request event is missing review metadata' using errcode = '22023';
    end if;
    item_is_draft := (p_pull_request->>'draft')::boolean;
    item_is_merged := (p_pull_request->>'merged')::boolean;
    item_merged_at := nullif(p_pull_request->>'merged_at', '')::timestamptz;
  end if;

  if p_event_name = 'pull_request_review' then
    if p_review is null
      or coalesce(p_review->>'state', '') not in ('approved', 'changes_requested', 'commented', 'dismissed', 'pending')
      or coalesce(p_review->>'submitted_at', '') = '' then
      raise exception 'review event is missing valid review data' using errcode = '22023';
    end if;
    review_state_value := p_review->>'state';
    reviewer_login_value := nullif(p_review#>>'{user,login}', '');
    reviewed_at_value := (p_review->>'submitted_at')::timestamptz;
  end if;

  insert into public.github_work_items as current_item (
    github_item_id, github_repository_id, item_number, item_type, title, html_url,
    state, author_login, labels, is_draft, is_merged, merged_at, closed_at,
    review_state, reviewer_login, reviewed_at, created_at, updated_at, is_deleted
  ) values (
    item_id,
    repository_id,
    item_number_value,
    item_type_value,
    item_data->>'title',
    item_data->>'html_url',
    item_data->>'state',
    nullif(item_data#>>'{user,login}', ''),
    item_labels,
    item_is_draft,
    item_is_merged,
    item_merged_at,
    nullif(item_data->>'closed_at', '')::timestamptz,
    review_state_value,
    reviewer_login_value,
    reviewed_at_value,
    (item_data->>'created_at')::timestamptz,
    (item_data->>'updated_at')::timestamptz,
    p_event_name = 'issues' and p_action = 'deleted'
  )
  on conflict (github_item_id) do update set
    github_repository_id = case
      when excluded.updated_at >= current_item.updated_at
        then excluded.github_repository_id
      else current_item.github_repository_id
    end,
    item_number = case
      when excluded.updated_at >= current_item.updated_at
        then excluded.item_number
      else current_item.item_number
    end,
    item_type = case
      when excluded.updated_at >= current_item.updated_at
        then excluded.item_type
      else current_item.item_type
    end,
    title = case
      when excluded.updated_at >= current_item.updated_at
        then excluded.title
      else current_item.title
    end,
    html_url = case
      when excluded.updated_at >= current_item.updated_at
        then excluded.html_url
      else current_item.html_url
    end,
    state = case
      when excluded.updated_at >= current_item.updated_at
        then excluded.state
      else current_item.state
    end,
    author_login = case
      when excluded.updated_at >= current_item.updated_at
        then excluded.author_login
      else current_item.author_login
    end,
    labels = case
      when excluded.updated_at >= current_item.updated_at
        then excluded.labels
      else current_item.labels
    end,
    is_draft = case
      when excluded.updated_at >= current_item.updated_at and excluded.is_draft is not null
        then excluded.is_draft
      else current_item.is_draft
    end,
    is_merged = current_item.is_merged or excluded.is_merged,
    merged_at = coalesce(current_item.merged_at, excluded.merged_at),
    closed_at = case
      when excluded.updated_at >= current_item.updated_at
        then excluded.closed_at
      else current_item.closed_at
    end,
    review_state = case
      when excluded.reviewed_at is not null
        and (current_item.reviewed_at is null or excluded.reviewed_at >= current_item.reviewed_at)
        then excluded.review_state
      else current_item.review_state
    end,
    reviewer_login = case
      when excluded.reviewed_at is not null
        and (current_item.reviewed_at is null or excluded.reviewed_at >= current_item.reviewed_at)
        then excluded.reviewer_login
      else current_item.reviewer_login
    end,
    reviewed_at = case
      when excluded.reviewed_at is not null
        and (current_item.reviewed_at is null or excluded.reviewed_at >= current_item.reviewed_at)
        then excluded.reviewed_at
      else current_item.reviewed_at
    end,
    updated_at = greatest(current_item.updated_at, excluded.updated_at),
    synced_at = now(),
    is_deleted = case
      when excluded.updated_at >= current_item.updated_at
        then excluded.is_deleted
      else current_item.is_deleted
    end;

  return true;
end;
$$;

revoke all on function public.process_github_activity_delivery(text, text, text, jsonb, jsonb, jsonb, jsonb)
  from public, anon, authenticated;
grant execute on function public.process_github_activity_delivery(text, text, text, jsonb, jsonb, jsonb, jsonb)
  to service_role;

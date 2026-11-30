create or replace function public.can_review_contribution_requests(target_project_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select
    (select auth.uid()) is not null
    and exists (
      select 1
      from auth.users u
      where u.id = (select auth.uid())
        and u.email_confirmed_at is not null
    )
    and coalesce((select auth.jwt() ->> 'aal'), 'aal1') = 'aal2'
    and (
      public.has_permission('projects.manage')
      or exists (
        select 1
        from public.project_members pm
        where pm.project_id = target_project_id
          and pm.user_id = (select auth.uid())
          and pm.role in ('lead', 'maintainer')
          and pm.status = 'active'
      )
    );
$$;

revoke execute on function public.can_review_contribution_requests(uuid) from public, anon;
grant execute on function public.can_review_contribution_requests(uuid) to authenticated;

create table public.contribution_requests (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete restrict,
  github_item_id bigint not null references public.github_work_items(github_item_id) on delete restrict,
  requester_id uuid not null references auth.users(id) on delete cascade,
  github_username text not null
    check (github_username ~ '^[A-Za-z0-9]+(-[A-Za-z0-9]+)*$' and char_length(github_username) <= 39),
  project_title text not null,
  repository_full_name text not null,
  issue_number integer not null check (issue_number > 0),
  issue_title text not null,
  issue_url text not null check (issue_url ~ '^https://github\.com/[^[:space:]]+$'),
  request_message text not null default '' check (char_length(request_message) <= 2000),
  status text not null default 'submitted'
    check (status in ('submitted', 'under_review', 'approved', 'rejected', 'withdrawn', 'expired')),
  review_notes text check (review_notes is null or char_length(review_notes) <= 4000),
  reviewed_by uuid references auth.users(id) on delete set null,
  submitted_at timestamptz not null default now(),
  under_review_at timestamptz,
  decided_at timestamptz,
  withdrawn_at timestamptz,
  expired_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index contribution_requests_requester_updated_idx
  on public.contribution_requests (requester_id, updated_at desc);
create index contribution_requests_review_queue_idx
  on public.contribution_requests (project_id, status, submitted_at);
create unique index contribution_requests_one_active_per_requester_idx
  on public.contribution_requests (requester_id, github_item_id)
  where status in ('submitted', 'under_review', 'approved');
create unique index contribution_requests_one_approval_per_issue_idx
  on public.contribution_requests (github_item_id)
  where status = 'approved';

create table public.contribution_request_history (
  id bigint generated always as identity primary key,
  request_id uuid not null references public.contribution_requests(id) on delete cascade,
  actor_id uuid references auth.users(id) on delete set null,
  from_status text
    check (from_status is null or from_status in ('submitted', 'under_review', 'approved', 'rejected', 'withdrawn', 'expired')),
  to_status text not null
    check (to_status in ('submitted', 'under_review', 'approved', 'rejected', 'withdrawn', 'expired')),
  note text check (note is null or char_length(note) <= 4000),
  changed_at timestamptz not null default now()
);

create index contribution_request_history_request_idx
  on public.contribution_request_history (request_id, changed_at, id);

create view public.open_contribution_issues
with (security_invoker = true)
as
select
  wi.github_item_id,
  wi.item_number,
  wi.title,
  wi.html_url,
  wi.author_login,
  wi.labels,
  wi.created_at,
  wi.updated_at,
  gr.full_name as repository_full_name,
  p.id as project_id,
  p.slug as project_slug,
  p.title as project_title,
  p.category as project_category,
  p.technologies as project_technologies
from public.github_work_items wi
join public.github_repositories gr
  on gr.github_repository_id = wi.github_repository_id
join public.projects p
  on p.github_repository_id = gr.github_repository_id
where wi.item_type = 'issue'
  and wi.state = 'open'
  and not wi.is_deleted
  and not gr.is_private
  and not gr.is_archived
  and gr.removed_at is null
  and p.status = 'active';

grant select on public.open_contribution_issues to anon, authenticated;

alter table public.contribution_requests enable row level security;
alter table public.contribution_request_history enable row level security;

create policy contribution_requests_owner_read
on public.contribution_requests for select to authenticated
using (requester_id = (select auth.uid()));

create policy contribution_requests_reviewer_read
on public.contribution_requests for select to authenticated
using (public.can_review_contribution_requests(project_id));

create policy contribution_request_history_participant_read
on public.contribution_request_history for select to authenticated
using (
  exists (
    select 1
    from public.contribution_requests cr
    where cr.id = contribution_request_history.request_id
      and (
        cr.requester_id = (select auth.uid())
        or public.can_review_contribution_requests(cr.project_id)
      )
  )
);

create trigger contribution_requests_set_updated_at
before update on public.contribution_requests
for each row execute function public.set_updated_at();

revoke all on public.contribution_requests, public.contribution_request_history from anon, authenticated;
grant select on public.contribution_requests, public.contribution_request_history to authenticated;

create or replace function public.submit_contribution_request(
  target_project_id uuid,
  target_github_item_id bigint,
  contributor_github_username text,
  request_details text default ''
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor_id uuid := (select auth.uid());
  confirmed_at timestamptz;
  project_title_value text;
  repository_name_value text;
  item_number_value integer;
  item_title_value text;
  item_url_value text;
  created_request_id uuid;
  normalized_username text := trim(coalesce(contributor_github_username, ''));
  normalized_message text := trim(coalesce(request_details, ''));
begin
  if actor_id is null then
    raise exception 'Sign in with a verified email address to request an issue'
      using errcode = '42501';
  end if;

  select u.email_confirmed_at into confirmed_at
  from auth.users u
  where u.id = actor_id;

  if confirmed_at is null then
    raise exception 'Verify your email address before requesting an issue'
      using errcode = '42501';
  end if;

  if normalized_username !~ '^[A-Za-z0-9]+(-[A-Za-z0-9]+)*$'
    or char_length(normalized_username) > 39 then
    raise exception 'Enter a valid GitHub username'
      using errcode = '22023';
  end if;
  if char_length(normalized_message) > 2000 then
    raise exception 'Request details must be 2,000 characters or fewer'
      using errcode = '22023';
  end if;

  select p.title, gr.full_name, wi.item_number, wi.title, wi.html_url
  into project_title_value, repository_name_value, item_number_value, item_title_value, item_url_value
  from public.github_work_items wi
  join public.github_repositories gr
    on gr.github_repository_id = wi.github_repository_id
  join public.projects p
    on p.github_repository_id = gr.github_repository_id
  where p.id = target_project_id
    and wi.github_item_id = target_github_item_id
    and wi.item_type = 'issue'
    and wi.state = 'open'
    and not wi.is_deleted
    and not gr.is_private
    and not gr.is_archived
    and gr.removed_at is null
    and p.status = 'active'
    and (
      p.visibility in ('public', 'registered')
      or (
        p.visibility = 'members'
        and exists (
          select 1
          from public.project_members pm
          where pm.project_id = p.id
            and pm.user_id = actor_id
            and pm.status = 'active'
        )
      )
    );

  if not found then
    raise exception 'This issue is no longer available for contribution requests'
      using errcode = '22023';
  end if;
  if exists (
    select 1
    from public.contribution_requests cr
    where cr.github_item_id = target_github_item_id
      and cr.status = 'approved'
  ) then
    raise exception 'This issue already has an approved assignment request'
      using errcode = '22023';
  end if;

  insert into public.contribution_requests (
    project_id, github_item_id, requester_id, github_username,
    project_title, repository_full_name, issue_number, issue_title, issue_url,
    request_message
  ) values (
    target_project_id, target_github_item_id, actor_id, normalized_username,
    project_title_value, repository_name_value, item_number_value, item_title_value, item_url_value,
    normalized_message
  )
  returning id into created_request_id;

  insert into public.contribution_request_history (
    request_id, actor_id, from_status, to_status
  ) values (
    created_request_id, actor_id, null, 'submitted'
  );

  return created_request_id;
end;
$$;

revoke execute on function public.submit_contribution_request(uuid, bigint, text, text) from public, anon;
grant execute on function public.submit_contribution_request(uuid, bigint, text, text) to authenticated;

create or replace function public.transition_contribution_request(
  target_request_id uuid,
  requested_status text,
  transition_note text default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor_id uuid := (select auth.uid());
  confirmed_at timestamptz;
  request_row public.contribution_requests%rowtype;
  normalized_note text := nullif(trim(transition_note), '');
begin
  if actor_id is null then
    raise exception 'A verified user session is required'
      using errcode = '42501';
  end if;
  select u.email_confirmed_at into confirmed_at
  from auth.users u
  where u.id = actor_id;
  if confirmed_at is null then
    raise exception 'Verify your email address before updating a contribution request'
      using errcode = '42501';
  end if;
  if requested_status is null or requested_status not in ('under_review', 'approved', 'rejected', 'withdrawn', 'expired') then
    raise exception 'Invalid contribution-request status'
      using errcode = '22023';
  end if;
  if normalized_note is not null and char_length(normalized_note) > 4000 then
    raise exception 'Review notes must be 4,000 characters or fewer'
      using errcode = '22023';
  end if;

  select * into request_row
  from public.contribution_requests
  where id = target_request_id
  for update;

  if not found then
    raise exception 'Contribution request was not found'
      using errcode = '22023';
  end if;

  if requested_status = 'withdrawn' then
    if request_row.requester_id <> actor_id then
      raise exception 'Only the requester can withdraw this request'
        using errcode = '42501';
    end if;
    if request_row.status not in ('submitted', 'under_review') then
      raise exception 'Only submitted or in-review requests can be withdrawn'
        using errcode = '22023';
    end if;

    update public.contribution_requests
    set status = 'withdrawn',
        withdrawn_at = now()
    where id = target_request_id;
  else
    if not public.can_review_contribution_requests(request_row.project_id) then
      raise exception 'Active project maintainers with MFA are required to review contribution requests'
        using errcode = '42501';
    end if;

    if requested_status = 'under_review' then
      if request_row.status <> 'submitted' then
        raise exception 'Only submitted requests can enter review'
          using errcode = '22023';
      end if;

      update public.contribution_requests
      set status = 'under_review',
          reviewed_by = actor_id,
          under_review_at = now(),
          review_notes = normalized_note
      where id = target_request_id;
    elsif requested_status = 'approved' then
      if request_row.status <> 'under_review' then
        raise exception 'Only requests under review can be approved'
          using errcode = '22023';
      end if;
      if not exists (
        select 1
        from public.github_work_items wi
        join public.github_repositories gr
          on gr.github_repository_id = wi.github_repository_id
        join public.projects p
          on p.github_repository_id = gr.github_repository_id
        where wi.github_item_id = request_row.github_item_id
          and p.id = request_row.project_id
          and wi.item_type = 'issue'
          and wi.state = 'open'
          and not wi.is_deleted
          and not gr.is_private
          and not gr.is_archived
          and gr.removed_at is null
          and p.status = 'active'
      ) then
        raise exception 'The issue or project is no longer available; expire the request instead'
          using errcode = '22023';
      end if;

      update public.contribution_requests
      set status = 'approved',
          reviewed_by = actor_id,
          decided_at = now(),
          review_notes = normalized_note
      where id = target_request_id;
    elsif requested_status = 'rejected' then
      if request_row.status <> 'under_review' then
        raise exception 'Only requests under review can be rejected'
          using errcode = '22023';
      end if;
      if normalized_note is null then
        raise exception 'Add a reason before rejecting a request'
          using errcode = '22023';
      end if;

      update public.contribution_requests
      set status = 'rejected',
          reviewed_by = actor_id,
          decided_at = now(),
          review_notes = normalized_note
      where id = target_request_id;
    else
      if request_row.status not in ('submitted', 'under_review', 'approved') then
        raise exception 'Only active requests can be expired'
          using errcode = '22023';
      end if;

      update public.contribution_requests
      set status = 'expired',
          reviewed_by = actor_id,
          expired_at = now(),
          review_notes = normalized_note
      where id = target_request_id;
    end if;
  end if;

  insert into public.contribution_request_history (
    request_id, actor_id, from_status, to_status, note
  ) values (
    target_request_id, actor_id, request_row.status, requested_status, normalized_note
  );

  return target_request_id;
end;
$$;

revoke execute on function public.transition_contribution_request(uuid, text, text) from public, anon;
grant execute on function public.transition_contribution_request(uuid, text, text) to authenticated;

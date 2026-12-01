create table public.project_documents (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  slug text not null check (
    slug = lower(slug)
    and slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'
    and char_length(slug) <= 80
  ),
  title text not null check (char_length(btrim(title)) between 1 and 160),
  summary text not null default '' check (char_length(summary) <= 500),
  body_markdown text not null check (char_length(btrim(body_markdown)) between 1 and 20000),
  visibility text not null default 'project' check (visibility in ('project', 'members')),
  status text not null default 'draft'
    check (status in ('draft', 'in_review', 'changes_requested', 'published')),
  created_by uuid references auth.users(id) on delete set null,
  updated_by uuid references auth.users(id) on delete set null,
  reviewed_by uuid references auth.users(id) on delete set null,
  published_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (project_id, slug)
);

create index project_documents_project_status_updated_idx
  on public.project_documents (project_id, status, updated_at desc);
create index project_documents_published_visibility_idx
  on public.project_documents (project_id, visibility, published_at desc)
  where status = 'published';

create table public.project_document_revisions (
  id bigint generated always as identity primary key,
  document_id uuid not null references public.project_documents(id) on delete cascade,
  revision_number integer not null check (revision_number > 0),
  actor_id uuid references auth.users(id) on delete set null,
  action text not null check (action in (
    'created',
    'content_updated',
    'submitted_for_review',
    'published',
    'changes_requested'
  )),
  slug text not null,
  title text not null,
  summary text not null,
  body_markdown text not null,
  visibility text not null check (visibility in ('project', 'members')),
  status text not null check (status in ('draft', 'in_review', 'changes_requested', 'published')),
  changed_at timestamptz not null default now(),
  unique (document_id, revision_number)
);

create table public.project_document_reviews (
  id bigint generated always as identity primary key,
  document_id uuid not null references public.project_documents(id) on delete cascade,
  reviewer_id uuid references auth.users(id) on delete set null,
  decision text not null check (decision in ('publish', 'request_changes')),
  review_note text not null default '' check (char_length(review_note) <= 2000),
  created_at timestamptz not null default now()
);

create index project_document_revisions_document_idx
  on public.project_document_revisions (document_id, revision_number desc);
create index project_document_reviews_document_idx
  on public.project_document_reviews (document_id, created_at desc, id desc);

create or replace function public.can_read_project_document(
  target_project_id uuid,
  target_visibility text
)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.projects p
    where p.id = target_project_id
      and (
        (
          target_visibility = 'project'
          and (
            p.visibility = 'public'
            or (p.visibility = 'registered' and (select auth.uid()) is not null)
            or (p.visibility = 'members' and public.can_access_project_tasks(p.id))
          )
        )
        or (
          target_visibility = 'members'
          and public.can_access_project_tasks(p.id)
        )
      )
  );
$$;

revoke execute on function public.can_read_project_document(uuid, text) from public;
grant execute on function public.can_read_project_document(uuid, text) to anon, authenticated;

alter table public.project_documents enable row level security;
alter table public.project_document_revisions enable row level security;
alter table public.project_document_reviews enable row level security;

create policy project_documents_visible_read
on public.project_documents for select to anon
using (
  status = 'published'
  and public.can_read_project_document(project_id, visibility)
);

create policy project_documents_authenticated_read
on public.project_documents for select to authenticated
using (
  (status = 'published' and public.can_read_project_document(project_id, visibility))
  or public.can_manage_project_tasks(project_id)
  or (status = 'in_review' and public.has_permission('projects.manage'))
);

create policy project_document_revisions_project_lead_read
on public.project_document_revisions for select to authenticated
using (
  exists (
    select 1
    from public.project_documents document
    where document.id = document_id
      and public.can_manage_project_tasks(document.project_id)
  )
);

create policy project_document_reviews_project_lead_read
on public.project_document_reviews for select to authenticated
using (
  exists (
    select 1
    from public.project_documents document
    where document.id = document_id
      and (
        public.can_manage_project_tasks(document.project_id)
        or public.has_permission('projects.manage')
      )
  )
);

revoke all on public.project_documents, public.project_document_revisions,
  public.project_document_reviews from anon, authenticated;
grant select on public.project_documents to anon, authenticated;
grant select on public.project_document_revisions to authenticated;
grant select on public.project_document_reviews to authenticated;

create or replace function public.record_project_document_revision()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  revision_action text;
  next_revision integer;
begin
  if tg_op = 'INSERT' then
    revision_action := 'created';
    next_revision := 1;
  else
    revision_action := case
      when old.status is distinct from new.status and new.status = 'in_review' then 'submitted_for_review'
      when old.status is distinct from new.status and new.status = 'published' then 'published'
      when old.status is distinct from new.status and new.status = 'changes_requested' then 'changes_requested'
      else 'content_updated'
    end;
    select coalesce(max(revision.revision_number), 0) + 1
    into next_revision
    from public.project_document_revisions revision
    where revision.document_id = new.id;
  end if;

  insert into public.project_document_revisions (
    document_id,
    revision_number,
    actor_id,
    action,
    slug,
    title,
    summary,
    body_markdown,
    visibility,
    status
  ) values (
    new.id,
    next_revision,
    (select auth.uid()),
    revision_action,
    new.slug,
    new.title,
    new.summary,
    new.body_markdown,
    new.visibility,
    new.status
  );

  return new;
end;
$$;

create trigger project_documents_record_revision
after insert or update on public.project_documents
for each row execute function public.record_project_document_revision();

create trigger project_documents_set_updated_at
before update on public.project_documents
for each row execute function public.set_updated_at();

create trigger project_documents_audit
after insert or update on public.project_documents
for each row execute function public.record_security_audit();

create or replace function public.create_project_document(
  target_project_id uuid,
  target_slug text,
  target_title text,
  target_summary text,
  target_body_markdown text,
  target_visibility text default 'project'
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  document_id uuid;
begin
  if auth.role() is distinct from 'authenticated'
     or (select auth.uid()) is null
     or not public.can_manage_project_tasks(target_project_id) then
    raise exception 'Project-lead or project-management access is required'
      using errcode = '42501';
  end if;

  if target_slug is null
     or target_slug <> lower(btrim(target_slug))
     or target_slug !~ '^[a-z0-9]+(-[a-z0-9]+)*$'
     or char_length(target_slug) > 80 then
    raise exception 'Use a lowercase document slug with letters, numbers, and hyphens'
      using errcode = '22023';
  end if;
  if target_title is null or char_length(btrim(target_title)) not between 1 and 160 then
    raise exception 'Document titles must be between 1 and 160 characters'
      using errcode = '22023';
  end if;
  if char_length(coalesce(target_summary, '')) > 500 then
    raise exception 'Document summaries must be 500 characters or fewer'
      using errcode = '22023';
  end if;
  if target_body_markdown is null
     or char_length(btrim(target_body_markdown)) not between 1 and 20000 then
    raise exception 'Document content must be between 1 and 20,000 characters'
      using errcode = '22023';
  end if;
  if target_visibility is null or target_visibility not in ('project', 'members') then
    raise exception 'Choose valid document visibility'
      using errcode = '22023';
  end if;

  perform 1
  from public.projects p
  where p.id = target_project_id
    and p.status <> 'archived'
  for update;
  if not found then
    raise exception 'Archived or missing projects cannot add documentation'
      using errcode = '22023';
  end if;

  insert into public.project_documents (
    project_id,
    slug,
    title,
    summary,
    body_markdown,
    visibility,
    created_by,
    updated_by
  ) values (
    target_project_id,
    btrim(target_slug),
    btrim(target_title),
    btrim(coalesce(target_summary, '')),
    btrim(target_body_markdown),
    target_visibility,
    (select auth.uid()),
    (select auth.uid())
  )
  returning id into document_id;

  return document_id;
end;
$$;

revoke execute on function public.create_project_document(uuid, text, text, text, text, text)
  from public, anon;
grant execute on function public.create_project_document(uuid, text, text, text, text, text)
  to authenticated;

create or replace function public.update_project_document(
  target_document_id uuid,
  target_slug text,
  target_title text,
  target_summary text,
  target_body_markdown text,
  target_visibility text
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  document_row public.project_documents%rowtype;
begin
  if auth.role() is distinct from 'authenticated'
     or (select auth.uid()) is null then
    raise exception 'A verified project account is required'
      using errcode = '42501';
  end if;

  select document.*
  into document_row
  from public.project_documents document
  where document.id = target_document_id
  for update;
  if not found then
    raise exception 'Project document was not found'
      using errcode = '22023';
  end if;
  if not public.can_manage_project_tasks(document_row.project_id) then
    raise exception 'Project-lead or project-management access is required'
      using errcode = '42501';
  end if;
  if target_slug is null
     or target_slug <> lower(btrim(target_slug))
     or target_slug !~ '^[a-z0-9]+(-[a-z0-9]+)*$'
     or char_length(target_slug) > 80 then
    raise exception 'Use a lowercase document slug with letters, numbers, and hyphens'
      using errcode = '22023';
  end if;
  if target_title is null or char_length(btrim(target_title)) not between 1 and 160 then
    raise exception 'Document titles must be between 1 and 160 characters'
      using errcode = '22023';
  end if;
  if char_length(coalesce(target_summary, '')) > 500 then
    raise exception 'Document summaries must be 500 characters or fewer'
      using errcode = '22023';
  end if;
  if target_body_markdown is null
     or char_length(btrim(target_body_markdown)) not between 1 and 20000 then
    raise exception 'Document content must be between 1 and 20,000 characters'
      using errcode = '22023';
  end if;
  if target_visibility is null or target_visibility not in ('project', 'members') then
    raise exception 'Choose valid document visibility'
      using errcode = '22023';
  end if;
  if not exists (
    select 1
    from public.projects p
    where p.id = document_row.project_id
      and p.status <> 'archived'
  ) then
    raise exception 'Archived projects cannot change documentation'
      using errcode = '22023';
  end if;

  update public.project_documents
  set slug = btrim(target_slug),
      title = btrim(target_title),
      summary = btrim(coalesce(target_summary, '')),
      body_markdown = btrim(target_body_markdown),
      visibility = target_visibility,
      status = 'draft',
      reviewed_by = null,
      published_at = null,
      updated_by = (select auth.uid())
  where id = target_document_id;

  return true;
end;
$$;

revoke execute on function public.update_project_document(uuid, text, text, text, text, text)
  from public, anon;
grant execute on function public.update_project_document(uuid, text, text, text, text, text)
  to authenticated;

create or replace function public.submit_project_document_for_review(target_document_id uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  document_row public.project_documents%rowtype;
begin
  if auth.role() is distinct from 'authenticated'
     or (select auth.uid()) is null then
    raise exception 'A verified project account is required'
      using errcode = '42501';
  end if;

  select document.*
  into document_row
  from public.project_documents document
  where document.id = target_document_id
  for update;
  if not found then
    raise exception 'Project document was not found'
      using errcode = '22023';
  end if;
  if not public.can_manage_project_tasks(document_row.project_id) then
    raise exception 'Project-lead or project-management access is required'
      using errcode = '42501';
  end if;
  if document_row.status not in ('draft', 'changes_requested') then
    raise exception 'Only draft or returned documents can be submitted for review'
      using errcode = '22023';
  end if;
  if not exists (
    select 1
    from public.projects p
    where p.id = document_row.project_id
      and p.status <> 'archived'
  ) then
    raise exception 'Archived projects cannot submit documentation for review'
      using errcode = '22023';
  end if;

  update public.project_documents
  set status = 'in_review',
      reviewed_by = null,
      updated_by = (select auth.uid())
  where id = target_document_id;

  return true;
end;
$$;

revoke execute on function public.submit_project_document_for_review(uuid) from public, anon;
grant execute on function public.submit_project_document_for_review(uuid) to authenticated;

create or replace function public.review_project_document(
  target_document_id uuid,
  target_decision text,
  target_review_note text default ''
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  document_row public.project_documents%rowtype;
  next_status text;
begin
  if auth.role() is distinct from 'authenticated'
     or (select auth.uid()) is null
     or not public.has_permission('projects.manage') then
    raise exception 'AAL2 project-management permission is required to review documentation'
      using errcode = '42501';
  end if;
  if target_decision is null or target_decision not in ('publish', 'request_changes') then
    raise exception 'Choose publish or request changes'
      using errcode = '22023';
  end if;
  if char_length(coalesce(target_review_note, '')) > 2000 then
    raise exception 'Review notes must be 2,000 characters or fewer'
      using errcode = '22023';
  end if;
  if target_decision = 'request_changes'
     and char_length(btrim(coalesce(target_review_note, ''))) = 0 then
    raise exception 'Explain the requested changes before returning this document'
      using errcode = '22023';
  end if;

  select document.*
  into document_row
  from public.project_documents document
  where document.id = target_document_id
  for update;
  if not found then
    raise exception 'Project document was not found'
      using errcode = '22023';
  end if;
  if document_row.status <> 'in_review' then
    raise exception 'Only documents awaiting review can be reviewed'
      using errcode = '22023';
  end if;
  if not exists (
    select 1
    from public.projects p
    where p.id = document_row.project_id
      and p.status <> 'archived'
  ) then
    raise exception 'Archived projects cannot publish documentation'
      using errcode = '22023';
  end if;

  next_status := case target_decision
    when 'publish' then 'published'
    else 'changes_requested'
  end;

  update public.project_documents
  set status = next_status,
      reviewed_by = (select auth.uid()),
      published_at = case when target_decision = 'publish' then now() else null end,
      updated_by = (select auth.uid())
  where id = target_document_id;

  insert into public.project_document_reviews (
    document_id,
    reviewer_id,
    decision,
    review_note
  ) values (
    target_document_id,
    (select auth.uid()),
    target_decision,
    btrim(coalesce(target_review_note, ''))
  );

  if document_row.created_by is not null
     and document_row.created_by <> (select auth.uid())
     and coalesce((
       select np.in_app_enabled
       from public.notification_preferences np
       where np.user_id = document_row.created_by
         and np.category = 'projects'
     ), true) then
    insert into public.notifications (user_id, category, title, body, href)
    values (
      document_row.created_by,
      'projects',
      case when target_decision = 'publish' then 'Project documentation published' else 'Project documentation needs changes' end,
      case when target_decision = 'publish'
        then 'A project document you created has been published.'
        else 'A reviewer requested changes to a project document you created.'
      end,
      '/dashboard/projects/' || document_row.project_id::text || '/documentation'
    );
  end if;

  return true;
end;
$$;

revoke execute on function public.review_project_document(uuid, text, text) from public, anon;
grant execute on function public.review_project_document(uuid, text, text) to authenticated;

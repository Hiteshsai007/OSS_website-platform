-- FAQ content type and approved club social links for the hybrid CMS
-- (PRD 17.3 / 17.4, issue #29 quick wins).
--
-- Both content types are managed through the authorized `content.manage`
-- workflow (same permission as the homepage CMS) and are definer-function
-- only: the tables are locked down and every read/write goes through RPCs
-- that enforce the manager permission. Only active social links and
-- published FAQs are readable publicly ("only genuine active club accounts
-- should be displayed").

update public.permissions
set description = 'Manage published site content (homepage, FAQs, social links) and revisions'
where key = 'content.manage';

create table public.faqs (
  id uuid primary key default gen_random_uuid(),
  question text not null,
  answer text not null,
  position integer not null default 0 check (position between 0 and 999),
  published boolean not null default false,
  created_by uuid references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint faqs_question_length check (char_length(btrim(question)) between 2 and 300),
  constraint faqs_answer_length check (char_length(btrim(answer)) between 2 and 4000)
);

create index faqs_public_idx on public.faqs (published, position, created_at);

alter table public.faqs enable row level security;
revoke all on public.faqs from public, anon, authenticated, service_role;

create trigger faqs_audit
after insert or update or delete on public.faqs
for each row execute function public.record_security_audit();

create table public.social_links (
  id uuid primary key default gen_random_uuid(),
  platform text not null unique check (
    platform in ('github', 'linkedin', 'instagram', 'x', 'youtube', 'discord')
  ),
  url text not null,
  position integer not null default 0 check (position between 0 and 999),
  active boolean not null default false,
  created_by uuid references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint social_links_url_format check (
    char_length(btrim(url)) between 1 and 500
    and lower(btrim(url)) ~ '^https://[^/?#[:space:]]+([/?#][^[:space:]]*)?$'
  )
);

create index social_links_public_idx on public.social_links (active, position, platform);

alter table public.social_links enable row level security;
revoke all on public.social_links from public, anon, authenticated, service_role;

create trigger social_links_audit
after insert or update or delete on public.social_links
for each row execute function public.record_security_audit();

-- Public reads ---------------------------------------------------------------

create or replace function public.list_public_faqs()
returns table (question text, answer text)
language sql
stable
security definer
set search_path = ''
as $$
  select btrim(f.question), btrim(f.answer)
  from public.faqs f
  where f.published
  order by f.position, f.created_at, f.id
$$;

create or replace function public.list_public_social_links()
returns table (platform text, url text)
language sql
stable
security definer
set search_path = ''
as $$
  select s.platform, btrim(s.url)
  from public.social_links s
  where s.active
  order by s.position, s.platform
$$;

-- Manager workflow (content.manage) -----------------------------------------

create or replace function public.list_admin_faqs()
returns table (
  id uuid,
  question text,
  answer text,
  "position" integer,
  published boolean,
  created_at timestamptz,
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
     or not public.has_permission('content.manage') then
    raise exception 'Content management permission is required'
      using errcode = '42501';
  end if;

  return query
  select f.id, btrim(f.question), btrim(f.answer), f.position, f.published,
         f.created_at, f.updated_at
  from public.faqs f
  order by f.position, f.created_at, f.id;
end;
$$;

create or replace function public.upsert_faq(
  target_faq_id uuid,
  target_question text,
  target_answer text,
  target_position integer,
  target_published boolean
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  result_id uuid;
begin
  if auth.role() is distinct from 'authenticated'
     or (select auth.uid()) is null
     or not public.has_permission('content.manage') then
    raise exception 'Content management permission is required'
      using errcode = '42501';
  end if;

  if target_question is null or char_length(btrim(target_question)) not between 2 and 300 then
    raise exception 'Enter a question using 2 to 300 characters'
      using errcode = '22023';
  end if;
  if target_answer is null or char_length(btrim(target_answer)) not between 2 and 4000 then
    raise exception 'Enter an answer using 2 to 4000 characters'
      using errcode = '22023';
  end if;
  if target_position is null or target_position not between 0 and 999 then
    raise exception 'Enter a display position between 0 and 999'
      using errcode = '22023';
  end if;
  if target_published is null then
    raise exception 'Choose whether the FAQ is published'
      using errcode = '22023';
  end if;

  if target_faq_id is null then
    insert into public.faqs (question, answer, position, published, created_by)
    values (btrim(target_question), btrim(target_answer), target_position, target_published, (select auth.uid()))
    returning id into result_id;
  else
    update public.faqs f
    set question = btrim(target_question),
        answer = btrim(target_answer),
        position = target_position,
        published = target_published,
        updated_at = clock_timestamp()
    where f.id = target_faq_id
    returning f.id into result_id;

    if result_id is null then
      raise exception 'FAQ entry was not found'
        using errcode = '22023';
    end if;
  end if;

  return result_id;
end;
$$;

create or replace function public.delete_faq(target_faq_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.role() is distinct from 'authenticated'
     or (select auth.uid()) is null
     or not public.has_permission('content.manage') then
    raise exception 'Content management permission is required'
      using errcode = '42501';
  end if;

  delete from public.faqs f where f.id = target_faq_id;
  if not found then
    raise exception 'FAQ entry was not found'
      using errcode = '22023';
  end if;
end;
$$;

create or replace function public.list_admin_social_links()
returns table (
  id uuid,
  platform text,
  url text,
  "position" integer,
  active boolean,
  created_at timestamptz,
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
     or not public.has_permission('content.manage') then
    raise exception 'Content management permission is required'
      using errcode = '42501';
  end if;

  return query
  select s.id, s.platform, btrim(s.url), s.position, s.active,
         s.created_at, s.updated_at
  from public.social_links s
  order by s.position, s.platform;
end;
$$;

create or replace function public.upsert_social_link(
  target_platform text,
  target_url text,
  target_position integer,
  target_active boolean
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  result_id uuid;
begin
  if auth.role() is distinct from 'authenticated'
     or (select auth.uid()) is null
     or not public.has_permission('content.manage') then
    raise exception 'Content management permission is required'
      using errcode = '42501';
  end if;

  if target_platform is null
     or target_platform not in ('github', 'linkedin', 'instagram', 'x', 'youtube', 'discord') then
    raise exception 'Choose a supported social platform'
      using errcode = '22023';
  end if;
  if target_url is null
     or char_length(btrim(target_url)) not between 1 and 500
     or lower(btrim(target_url)) !~ '^https://[^/?#[:space:]]+([/?#][^[:space:]]*)?$' then
    raise exception 'Enter a full https:// link without spaces'
      using errcode = '22023';
  end if;
  if target_position is null or target_position not between 0 and 999 then
    raise exception 'Enter a display position between 0 and 999'
      using errcode = '22023';
  end if;
  if target_active is null then
    raise exception 'Choose whether the social link is active'
      using errcode = '22023';
  end if;

  insert into public.social_links (platform, url, position, active, created_by)
  values (target_platform, btrim(target_url), target_position, target_active, (select auth.uid()))
  on conflict (platform) do update
  set url = excluded.url,
      position = excluded.position,
      active = excluded.active,
      updated_at = clock_timestamp()
  returning id into result_id;

  return result_id;
end;
$$;

create or replace function public.delete_social_link(target_link_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.role() is distinct from 'authenticated'
     or (select auth.uid()) is null
     or not public.has_permission('content.manage') then
    raise exception 'Content management permission is required'
      using errcode = '42501';
  end if;

  delete from public.social_links s where s.id = target_link_id;
  if not found then
    raise exception 'Social link was not found'
      using errcode = '22023';
  end if;
end;
$$;

-- Grants: public reads for everyone, management only through the guarded
-- functions for signed-in callers.
revoke all on function public.list_public_faqs() from public;
grant execute on function public.list_public_faqs() to anon, authenticated;

revoke all on function public.list_public_social_links() from public;
grant execute on function public.list_public_social_links() to anon, authenticated;

revoke all on function public.list_admin_faqs() from public, anon;
grant execute on function public.list_admin_faqs() to authenticated;

revoke all on function public.upsert_faq(uuid, text, text, integer, boolean) from public, anon;
grant execute on function public.upsert_faq(uuid, text, text, integer, boolean) to authenticated;

revoke all on function public.delete_faq(uuid) from public, anon;
grant execute on function public.delete_faq(uuid) to authenticated;

revoke all on function public.list_admin_social_links() from public, anon;
grant execute on function public.list_admin_social_links() to authenticated;

revoke all on function public.upsert_social_link(text, text, integer, boolean) from public, anon;
grant execute on function public.upsert_social_link(text, text, integer, boolean) to authenticated;

revoke all on function public.delete_social_link(uuid) from public, anon;
grant execute on function public.delete_social_link(uuid) to authenticated;

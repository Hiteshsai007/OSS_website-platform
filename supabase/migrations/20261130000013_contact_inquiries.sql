insert into public.permissions (key, description)
values ('contact.manage', 'Review and manage public contact inquiries')
on conflict (key) do nothing;

insert into public.role_permissions (role_id, permission_id)
select r.id, p.id
from public.roles r
cross join public.permissions p
where r.key in ('president', 'vice_president', 'secretary', 'joint_secretary')
  and p.key = 'contact.manage'
on conflict do nothing;

create table public.contact_inquiries (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) between 1 and 100),
  email text not null check (length(email) between 3 and 320),
  subject text not null check (length(trim(subject)) between 3 and 150),
  message text not null check (length(trim(message)) between 10 and 5000),
  status text not null default 'open' check (status in ('open', 'closed')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index contact_inquiries_email_created_idx
  on public.contact_inquiries (lower(email), created_at desc);
create index contact_inquiries_status_created_idx
  on public.contact_inquiries (status, created_at desc);

alter table public.contact_inquiries enable row level security;

create trigger contact_inquiries_set_updated_at
before update on public.contact_inquiries
for each row execute function public.set_updated_at();

create trigger contact_inquiries_audit
after insert or update or delete on public.contact_inquiries
for each row execute function public.record_security_audit();

revoke all on public.contact_inquiries from anon, authenticated;

create or replace function public.submit_contact_inquiry(
  target_name text,
  target_email text,
  target_subject text,
  target_message text
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  normalized_email text := lower(btrim(target_email));
  inquiry_id uuid;
  recent_inquiry_count integer;
begin
  if auth.role() not in ('anon', 'authenticated') then
    raise exception 'Contact form submission is unavailable'
      using errcode = '42501';
  end if;

  if target_name is null or length(btrim(target_name)) not between 1 and 100 then
    raise exception 'Enter your name using 1 to 100 characters'
      using errcode = '22023';
  end if;
  if normalized_email is null
     or length(normalized_email) not between 3 and 320
     or normalized_email !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' then
    raise exception 'Enter a valid email address'
      using errcode = '22023';
  end if;
  if target_subject is null
     or length(btrim(target_subject)) not between 3 and 150
     or position(chr(10) in target_subject) > 0
     or position(chr(13) in target_subject) > 0 then
    raise exception 'Enter a single-line subject using 3 to 150 characters'
      using errcode = '22023';
  end if;
  if target_message is null or length(btrim(target_message)) not between 10 and 5000 then
    raise exception 'Enter a message using 10 to 5000 characters'
      using errcode = '22023';
  end if;

  perform pg_advisory_xact_lock(hashtext(normalized_email)::bigint);

  select count(*)::integer
  into recent_inquiry_count
  from public.contact_inquiries i
  where lower(i.email) = normalized_email
    and i.created_at >= now() - interval '1 hour';

  if recent_inquiry_count >= 3 then
    raise exception 'Too many inquiries have been sent recently'
      using errcode = '22023';
  end if;

  insert into public.contact_inquiries (name, email, subject, message)
  values (btrim(target_name), normalized_email, btrim(target_subject), btrim(target_message))
  returning id into inquiry_id;

  return inquiry_id;
end;
$$;

create or replace function public.list_contact_inquiries()
returns table (
  inquiry_id uuid,
  name text,
  email text,
  subject text,
  message text,
  status text,
  created_at timestamptz
)
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.role() is distinct from 'authenticated'
     or (select auth.uid()) is null
     or not public.has_permission('contact.manage') then
    raise exception 'Contact management permission is required'
      using errcode = '42501';
  end if;

  return query
  select i.id, i.name, i.email, i.subject, i.message, i.status, i.created_at
  from public.contact_inquiries i
  order by i.created_at desc, i.id desc
  limit 100;
end;
$$;

create or replace function public.update_contact_inquiry_status(
  target_inquiry_id uuid,
  target_status text
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.role() is distinct from 'authenticated'
     or (select auth.uid()) is null
     or not public.has_permission('contact.manage') then
    raise exception 'Contact management permission is required'
      using errcode = '42501';
  end if;

  if target_status is null or target_status not in ('open', 'closed') then
    raise exception 'Choose a valid inquiry status'
      using errcode = '22023';
  end if;

  update public.contact_inquiries
  set status = target_status
  where id = target_inquiry_id;

  if not found then
    raise exception 'Contact inquiry was not found'
      using errcode = '22023';
  end if;

  return true;
end;
$$;

revoke execute on function public.submit_contact_inquiry(text, text, text, text)
  from public, service_role;
revoke execute on function public.list_contact_inquiries() from public, anon;
revoke execute on function public.update_contact_inquiry_status(uuid, text)
  from public, anon;
grant execute on function public.submit_contact_inquiry(text, text, text, text)
  to anon, authenticated;
grant execute on function public.list_contact_inquiries() to authenticated;
grant execute on function public.update_contact_inquiry_status(uuid, text)
  to authenticated;

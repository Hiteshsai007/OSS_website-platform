alter table public.contact_inquiries
  drop constraint if exists contact_inquiries_subject_check;

alter table public.contact_inquiries
  add constraint contact_inquiries_subject_single_line_check
  check (
    position(chr(10) in subject) = 0
    and position(chr(13) in subject) = 0
  );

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

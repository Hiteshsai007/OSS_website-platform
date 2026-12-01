create table public.certificate_templates (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null unique references public.events(id) on delete cascade,
  title text not null default 'Certificate of Participation'
    check (length(btrim(title)) between 1 and 120),
  issuer_name text not null default 'Open Source Software Club'
    check (length(btrim(issuer_name)) between 1 and 120),
  signatory_name text not null default ''
    check (length(btrim(signatory_name)) <= 120),
  signatory_title text not null default ''
    check (length(btrim(signatory_title)) <= 120),
  accent_color text not null default '#2da44e'
    check (accent_color ~ '^#[0-9A-Fa-f]{6}$'),
  eligibility_conditions text[] not null default array['attendance']::text[]
    check (
      cardinality(eligibility_conditions) between 1 and 2
      and eligibility_conditions <@ array['attendance', 'registration_approval']::text[]
    ),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create trigger certificate_templates_set_updated_at
before update on public.certificate_templates
for each row execute function public.set_updated_at();

create table public.certificates (
  id uuid primary key default gen_random_uuid(),
  certificate_number text not null unique,
  event_id uuid not null references public.events(id) on delete cascade,
  registration_id uuid not null references public.event_registrations(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  participant_name text not null check (length(btrim(participant_name)) > 0),
  event_title text not null check (length(btrim(event_title)) > 0),
  event_starts_at timestamptz not null,
  template_snapshot jsonb not null check (jsonb_typeof(template_snapshot) = 'object'),
  status text not null default 'issued' check (status in ('issued', 'revoked')),
  issued_by uuid references auth.users(id) on delete set null,
  issued_at timestamptz not null default now(),
  revoked_by uuid references auth.users(id) on delete set null,
  revoked_at timestamptz,
  revocation_reason text,
  check (
    (status = 'issued' and revoked_by is null and revoked_at is null and revocation_reason is null)
    or (
      status = 'revoked'
      and revoked_by is not null
      and revoked_at is not null
      and nullif(btrim(revocation_reason), '') is not null
    )
  )
);

create unique index certificates_one_active_per_registration_idx
  on public.certificates (registration_id)
  where status = 'issued';
create index certificates_user_issued_idx
  on public.certificates (user_id, issued_at desc);
create index certificates_event_issued_idx
  on public.certificates (event_id, issued_at desc);

create table public.certificate_history (
  id bigint generated always as identity primary key,
  certificate_id uuid not null references public.certificates(id) on delete cascade,
  event_id uuid not null references public.events(id) on delete cascade,
  action text not null check (action in ('issued', 'revoked')),
  actor_id uuid references auth.users(id) on delete set null,
  reason text,
  created_at timestamptz not null default now()
);

create index certificate_history_event_created_idx
  on public.certificate_history (event_id, created_at desc);

alter table public.certificate_templates enable row level security;
alter table public.certificates enable row level security;
alter table public.certificate_history enable row level security;

create policy certificate_templates_manager_access
on public.certificate_templates for all to authenticated
using (public.has_permission('events.manage'))
with check (public.has_permission('events.manage'));

create policy certificates_owner_read
on public.certificates for select to authenticated
using (user_id = (select auth.uid()));

create policy certificates_manager_read
on public.certificates for select to authenticated
using (public.has_permission('events.manage'));

create policy certificate_history_owner_read
on public.certificate_history for select to authenticated
using (
  exists (
    select 1
    from public.certificates certificate
    where certificate.id = certificate_id
      and certificate.user_id = (select auth.uid())
  )
);

create policy certificate_history_manager_read
on public.certificate_history for select to authenticated
using (public.has_permission('events.manage'));

revoke all on public.certificate_templates, public.certificates, public.certificate_history from anon, authenticated;
grant select, insert, update on public.certificate_templates to authenticated;
grant select on public.certificates, public.certificate_history to authenticated;

create or replace function public.issue_event_certificate(
  target_event_id uuid,
  target_registration_id uuid
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor_id uuid := (select auth.uid());
  event_record public.events%rowtype;
  registration public.event_registrations%rowtype;
  certificate_template public.certificate_templates%rowtype;
  attendee_name text;
  certificate_id uuid;
  certificate_number text;
begin
  if actor_id is null or not public.has_permission('events.manage') then
    raise exception 'Event-management permission is required'
      using errcode = '42501';
  end if;

  select * into event_record
  from public.events
  where id = target_event_id
  for update;

  if not found then
    raise exception 'Event was not found'
      using errcode = '22023';
  end if;

  if event_record.status = 'cancelled' or event_record.ends_at > now() then
    raise exception 'Certificates can only be issued after a non-cancelled event ends'
      using errcode = '22023';
  end if;

  select * into registration
  from public.event_registrations
  where id = target_registration_id
    and event_id = target_event_id
  for update;

  if not found then
    raise exception 'Event registration was not found'
      using errcode = '22023';
  end if;

  select * into certificate_template
  from public.certificate_templates
  where event_id = target_event_id;

  if not found then
    raise exception 'Configure a certificate template before issuing certificates'
      using errcode = '22023';
  end if;

  if 'attendance' = any(certificate_template.eligibility_conditions)
     and registration.status <> 'attended' then
    raise exception 'Participant must be marked attended to receive this certificate'
      using errcode = '22023';
  end if;

  if 'registration_approval' = any(certificate_template.eligibility_conditions)
     and (
       registration.reviewed_by is null
       or registration.status not in ('approved', 'attended')
     ) then
    raise exception 'Participant registration has not been approved by an organizer'
      using errcode = '22023';
  end if;

  if exists (
    select 1
    from public.certificates
    where registration_id = registration.id
      and status = 'issued'
  ) then
    raise exception 'An active certificate already exists for this participant'
      using errcode = '23505';
  end if;

  select display_name into attendee_name
  from public.profiles
  where id = registration.user_id;

  if nullif(btrim(attendee_name), '') is null then
    raise exception 'Participant must add a display name before a certificate can be issued'
      using errcode = '22023';
  end if;

  certificate_number := 'OSS-' || to_char(now() at time zone 'UTC', 'YYYY') || '-'
    || upper(replace(gen_random_uuid()::text, '-', ''));

  insert into public.certificates (
    certificate_number,
    event_id,
    registration_id,
    user_id,
    participant_name,
    event_title,
    event_starts_at,
    template_snapshot,
    issued_by
  ) values (
    certificate_number,
    event_record.id,
    registration.id,
    registration.user_id,
    attendee_name,
    event_record.title,
    event_record.starts_at,
    jsonb_build_object(
      'title', certificate_template.title,
      'issuer_name', certificate_template.issuer_name,
      'signatory_name', certificate_template.signatory_name,
      'signatory_title', certificate_template.signatory_title,
      'accent_color', certificate_template.accent_color,
      'eligibility_conditions', certificate_template.eligibility_conditions
    ),
    actor_id
  )
  returning id into certificate_id;

  insert into public.certificate_history (certificate_id, event_id, action, actor_id)
  values (certificate_id, event_record.id, 'issued', actor_id);

  return certificate_id;
end;
$$;

create or replace function public.revoke_event_certificate(
  target_certificate_id uuid,
  revocation_reason text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor_id uuid := (select auth.uid());
  certificate public.certificates%rowtype;
  normalized_reason text := nullif(btrim(revocation_reason), '');
begin
  if actor_id is null or not public.has_permission('events.manage') then
    raise exception 'Event-management permission is required'
      using errcode = '42501';
  end if;

  if normalized_reason is null or length(normalized_reason) > 1000 then
    raise exception 'Enter a revocation reason of 1 to 1000 characters'
      using errcode = '22023';
  end if;

  select * into certificate
  from public.certificates
  where id = target_certificate_id
  for update;

  if not found then
    raise exception 'Certificate was not found'
      using errcode = '22023';
  end if;

  if certificate.status <> 'issued' then
    raise exception 'Only an active certificate can be revoked'
      using errcode = '22023';
  end if;

  update public.certificates
  set status = 'revoked',
      revoked_by = actor_id,
      revoked_at = now(),
      revocation_reason = normalized_reason
  where id = certificate.id;

  insert into public.certificate_history (
    certificate_id, event_id, action, actor_id, reason
  ) values (
    certificate.id, certificate.event_id, 'revoked', actor_id, normalized_reason
  );
end;
$$;

create or replace function public.verify_event_certificate(target_certificate_id uuid)
returns table (
  certificate_number text,
  participant_name text,
  event_title text,
  event_starts_at timestamptz,
  issued_at timestamptz,
  revoked_at timestamptz,
  status text
)
language sql
stable
security definer
set search_path = ''
as $$
  select
    certificate.certificate_number,
    certificate.participant_name,
    certificate.event_title,
    certificate.event_starts_at,
    certificate.issued_at,
    certificate.revoked_at,
    certificate.status
  from public.certificates certificate
  where certificate.id = target_certificate_id;
$$;

revoke all on function public.issue_event_certificate(uuid, uuid) from public, anon, authenticated;
revoke all on function public.revoke_event_certificate(uuid, text) from public, anon, authenticated;
revoke all on function public.verify_event_certificate(uuid) from public, anon, authenticated;
grant execute on function public.issue_event_certificate(uuid, uuid) to authenticated;
grant execute on function public.revoke_event_certificate(uuid, text) to authenticated;
grant execute on function public.verify_event_certificate(uuid) to anon, authenticated;

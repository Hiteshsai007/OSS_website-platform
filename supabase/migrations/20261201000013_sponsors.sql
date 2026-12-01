-- Slice 4: Sponsor and partner management (tiers, pipeline, private contacts, public directory).

insert into public.permissions (key, description)
values
  ('sponsors.manage', 'Manage sponsor tiers, pipeline, private contacts, and communications'),
  ('sponsors.approve', 'Approve sponsor tiers and partner listings for public display')
on conflict (key) do nothing;

insert into public.roles (key, name)
values ('treasurer', 'Treasurer')
on conflict (key) do nothing;

insert into public.role_permissions (role_id, permission_id)
select r.id, p.id
from public.roles r
join public.permissions p
  on p.key in ('admin.access', 'sponsors.manage', 'sponsors.approve')
where r.key in ('president', 'vice_president', 'secretary', 'joint_secretary', 'treasurer')
on conflict do nothing;

create table if not exists public.sponsor_tiers (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  slug text not null unique,
  description text not null default '',
  benefits text[] not null default '{}',
  amount_label text not null default '',
  display_order integer not null default 0,
  featured boolean not null default false,
  is_active boolean not null default true,
  is_approved boolean not null default false,
  is_custom boolean not null default false,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint sponsor_tiers_name_length check (char_length(trim(name)) between 2 and 80),
  constraint sponsor_tiers_slug_format check (slug ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$')
);

create table if not exists public.sponsors (
  id uuid primary key default gen_random_uuid(),
  tier_id uuid references public.sponsor_tiers(id) on delete set null,
  organization_name text not null,
  slug text not null unique,
  website_url text not null default '',
  logo_url text not null default '',
  public_description text not null default '',
  approved_benefits text[] not null default '{}',
  pipeline_status text not null default 'new'
    check (pipeline_status in ('new', 'under_review', 'contacted', 'negotiating', 'accepted', 'rejected', 'closed')),
  sponsorship_status text not null default 'prospective'
    check (sponsorship_status in ('prospective', 'active', 'renewal_due', 'paused', 'inactive')),
  renewal_on date,
  assigned_rep_id uuid references public.profiles(id) on delete set null,
  is_approved_public boolean not null default false,
  approved_by uuid references public.profiles(id) on delete set null,
  approved_at timestamptz,
  private_contact_name text not null default '',
  private_contact_email text not null default '',
  private_contact_phone text not null default '',
  internal_notes text not null default '',
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint sponsors_org_name_length check (char_length(trim(organization_name)) between 2 and 120),
  constraint sponsors_slug_format check (slug ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$')
);

create table if not exists public.sponsor_communications (
  id uuid primary key default gen_random_uuid(),
  sponsor_id uuid not null references public.sponsors(id) on delete cascade,
  author_id uuid references public.profiles(id) on delete set null,
  entry_type text not null default 'note'
    check (entry_type in ('inquiry', 'email', 'call', 'meeting', 'handover', 'renewal', 'note')),
  summary text not null,
  follow_up_on date,
  created_at timestamptz not null default now(),
  constraint sponsor_communications_summary_length check (char_length(trim(summary)) between 3 and 2000)
);

create index if not exists idx_sponsor_tiers_public
  on public.sponsor_tiers (is_active, is_approved, display_order);

create index if not exists idx_sponsors_pipeline
  on public.sponsors (pipeline_status, sponsorship_status, is_approved_public);

create index if not exists idx_sponsor_communications_sponsor
  on public.sponsor_communications (sponsor_id, created_at desc);

drop trigger if exists set_sponsor_tiers_updated_at on public.sponsor_tiers;
create trigger set_sponsor_tiers_updated_at
  before update on public.sponsor_tiers
  for each row execute function public.set_updated_at();

drop trigger if exists set_sponsors_updated_at on public.sponsors;
create trigger set_sponsors_updated_at
  before update on public.sponsors
  for each row execute function public.set_updated_at();

alter table public.sponsor_tiers enable row level security;
alter table public.sponsors enable row level security;
alter table public.sponsor_communications enable row level security;

drop policy if exists "Sponsor tiers readable by managers" on public.sponsor_tiers;
create policy "Sponsor tiers readable by managers"
  on public.sponsor_tiers for select
  to authenticated
  using (public.has_permission('sponsors.manage') or public.has_permission('sponsors.approve'));

drop policy if exists "Sponsors readable by managers" on public.sponsors;
create policy "Sponsors readable by managers"
  on public.sponsors for select
  to authenticated
  using (public.has_permission('sponsors.manage') or public.has_permission('sponsors.approve'));

drop policy if exists "Sponsor communications readable by managers" on public.sponsor_communications;
create policy "Sponsor communications readable by managers"
  on public.sponsor_communications for select
  to authenticated
  using (public.has_permission('sponsors.manage') or public.has_permission('sponsors.approve'));

create or replace function public.list_public_sponsor_tiers()
returns table (
  tier_id uuid,
  name text,
  slug text,
  description text,
  benefits text[],
  amount_label text,
  display_order integer,
  featured boolean
)
language sql
stable
security definer
set search_path = ''
as $$
  select
    t.id as tier_id,
    t.name,
    t.slug,
    t.description,
    t.benefits,
    t.amount_label,
    t.display_order,
    t.featured
  from public.sponsor_tiers t
  where t.is_active = true
    and t.is_approved = true
    and t.is_custom = false
  order by t.featured desc, t.display_order asc, t.name asc;
$$;

create or replace function public.list_public_sponsors()
returns table (
  sponsor_id uuid,
  organization_name text,
  slug text,
  tier_name text,
  tier_slug text,
  website_url text,
  logo_url text,
  public_description text,
  approved_benefits text[]
)
language sql
stable
security definer
set search_path = ''
as $$
  select
    s.id as sponsor_id,
    s.organization_name,
    s.slug,
    t.name as tier_name,
    t.slug as tier_slug,
    s.website_url,
    s.logo_url,
    s.public_description,
    s.approved_benefits
  from public.sponsors s
  left join public.sponsor_tiers t
    on t.id = s.tier_id
   and t.is_active = true
   and t.is_approved = true
  where s.is_approved_public = true
    and s.sponsorship_status in ('active', 'renewal_due')
  order by coalesce(t.display_order, 9999) asc, s.organization_name asc;
$$;

create or replace function public.list_admin_sponsor_tiers()
returns table (
  tier_id uuid,
  name text,
  slug text,
  description text,
  benefits text[],
  amount_label text,
  display_order integer,
  featured boolean,
  is_active boolean,
  is_approved boolean,
  is_custom boolean,
  created_at timestamptz,
  updated_at timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not (public.has_permission('sponsors.manage') or public.has_permission('sponsors.approve')) then
    raise exception 'Insufficient permissions to inspect sponsor tiers.';
  end if;

  return query
  select
    t.id as tier_id,
    t.name,
    t.slug,
    t.description,
    t.benefits,
    t.amount_label,
    t.display_order,
    t.featured,
    t.is_active,
    t.is_approved,
    t.is_custom,
    t.created_at,
    t.updated_at
  from public.sponsor_tiers t
  order by t.display_order asc, t.name asc;
end;
$$;

create or replace function public.upsert_sponsor_tier(
  target_tier_id uuid default null,
  target_name text default null,
  target_slug text default null,
  target_description text default '',
  target_benefits text[] default '{}',
  target_amount_label text default '',
  target_display_order integer default 0,
  target_featured boolean default false,
  target_is_active boolean default true,
  target_is_custom boolean default false,
  target_is_approved boolean default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor_id uuid := auth.uid();
  result_id uuid;
  clean_name text := trim(coalesce(target_name, ''));
  clean_slug text := lower(trim(coalesce(target_slug, '')));
  existing_approved boolean := false;
  next_approved boolean := false;
  updating_existing boolean := false;
begin
  if not public.has_permission('sponsors.manage') then
    raise exception 'Insufficient permissions to manage sponsor tiers.';
  end if;

  if char_length(clean_name) < 2 or char_length(clean_name) > 80 then
    raise exception 'Tier name must be between 2 and 80 characters.';
  end if;

  if clean_slug !~ '^[a-z0-9]+(?:-[a-z0-9]+)*$' then
    raise exception 'Tier slug must be lowercase alphanumeric with hyphens.';
  end if;

  if target_tier_id is not null then
    updating_existing := true;
    select is_approved into existing_approved
    from public.sponsor_tiers
    where id = target_tier_id;

    if existing_approved is null then
      raise exception 'Sponsor tier not found.';
    end if;
  end if;

  if target_is_approved is not null and target_is_approved <> existing_approved then
    if not public.has_permission('sponsors.approve') then
      raise exception 'Insufficient permissions to approve sponsor tiers.';
    end if;
    next_approved := target_is_approved;
  else
    next_approved := existing_approved;
  end if;

  if target_tier_id is null then
    insert into public.sponsor_tiers (
      name,
      slug,
      description,
      benefits,
      amount_label,
      display_order,
      featured,
      is_active,
      is_approved,
      is_custom,
      created_by
    )
    values (
      clean_name,
      clean_slug,
      trim(coalesce(target_description, '')),
      coalesce(target_benefits, '{}'),
      trim(coalesce(target_amount_label, '')),
      coalesce(target_display_order, 0),
      coalesce(target_featured, false),
      coalesce(target_is_active, true),
      next_approved,
      coalesce(target_is_custom, false),
      actor_id
    )
    returning id into result_id;
  else
    update public.sponsor_tiers
    set
      name = clean_name,
      slug = clean_slug,
      description = trim(coalesce(target_description, '')),
      benefits = coalesce(target_benefits, '{}'),
      amount_label = trim(coalesce(target_amount_label, '')),
      display_order = coalesce(target_display_order, 0),
      featured = coalesce(target_featured, false),
      is_active = coalesce(target_is_active, true),
      is_approved = case when updating_existing then false else next_approved end,
      is_custom = coalesce(target_is_custom, false)
    where id = target_tier_id
    returning id into result_id;
  end if;

  insert into public.audit_logs (actor_id, action, target_type, target_id, metadata)
  values (
    actor_id,
    'sponsor_tier.saved',
    'sponsor_tier',
    result_id::text,
    jsonb_build_object(
      'name', clean_name,
      'is_approved', case when updating_existing then false else next_approved end,
      'is_active', coalesce(target_is_active, true)
    )
  );

  return result_id;
end;
$$;

create or replace function public.set_sponsor_tier_approval(
  target_tier_id uuid,
  approved boolean
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor_id uuid := auth.uid();
begin
  if not public.has_permission('sponsors.approve') then
    raise exception 'Insufficient permissions to approve sponsor tiers.';
  end if;

  update public.sponsor_tiers
  set is_approved = coalesce(approved, false)
  where id = target_tier_id;

  if not found then
    raise exception 'Sponsor tier not found.';
  end if;

  insert into public.audit_logs (actor_id, action, target_type, target_id, metadata)
  values (actor_id, case when coalesce(approved, false) then 'sponsor_tier.approved' else 'sponsor_tier.unapproved' end,
    'sponsor_tier', target_tier_id::text, jsonb_build_object('approved', coalesce(approved, false)));
end;
$$;

create or replace function public.list_admin_sponsors()
returns table (
  sponsor_id uuid,
  tier_id uuid,
  tier_name text,
  organization_name text,
  slug text,
  website_url text,
  logo_url text,
  public_description text,
  approved_benefits text[],
  pipeline_status text,
  sponsorship_status text,
  renewal_on date,
  assigned_rep_id uuid,
  assigned_rep_name text,
  is_approved_public boolean,
  approved_at timestamptz,
  private_contact_name text,
  private_contact_email text,
  private_contact_phone text,
  internal_notes text,
  communication_count bigint,
  created_at timestamptz,
  updated_at timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not (public.has_permission('sponsors.manage') or public.has_permission('sponsors.approve')) then
    raise exception 'Insufficient permissions to view sponsor records.';
  end if;

  return query
  select
    s.id as sponsor_id,
    s.tier_id,
    t.name as tier_name,
    s.organization_name,
    s.slug,
    s.website_url,
    s.logo_url,
    s.public_description,
    s.approved_benefits,
    s.pipeline_status,
    s.sponsorship_status,
    s.renewal_on,
    s.assigned_rep_id,
    rep.display_name as assigned_rep_name,
    s.is_approved_public,
    s.approved_at,
    s.private_contact_name,
    s.private_contact_email,
    s.private_contact_phone,
    s.internal_notes,
    (
      select count(*)::bigint
      from public.sponsor_communications sc
      where sc.sponsor_id = s.id
    ) as communication_count,
    s.created_at,
    s.updated_at
  from public.sponsors s
  left join public.sponsor_tiers t on t.id = s.tier_id
  left join public.profiles rep on rep.id = s.assigned_rep_id
  order by s.updated_at desc, s.organization_name asc;
end;
$$;

create or replace function public.upsert_sponsor(
  target_sponsor_id uuid default null,
  target_tier_id uuid default null,
  target_organization_name text default null,
  target_slug text default null,
  target_website_url text default '',
  target_logo_url text default '',
  target_public_description text default '',
  target_approved_benefits text[] default '{}',
  target_private_contact_name text default '',
  target_private_contact_email text default '',
  target_private_contact_phone text default '',
  target_internal_notes text default ''
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor_id uuid := auth.uid();
  result_id uuid;
  clean_org text := trim(coalesce(target_organization_name, ''));
  clean_slug text := lower(trim(coalesce(target_slug, '')));
begin
  if not public.has_permission('sponsors.manage') then
    raise exception 'Insufficient permissions to manage sponsors.';
  end if;

  if char_length(clean_org) < 2 or char_length(clean_org) > 120 then
    raise exception 'Organization name must be between 2 and 120 characters.';
  end if;

  if clean_slug !~ '^[a-z0-9]+(?:-[a-z0-9]+)*$' then
    raise exception 'Sponsor slug must be lowercase alphanumeric with hyphens.';
  end if;

  if target_sponsor_id is null then
    insert into public.sponsors (
      tier_id,
      organization_name,
      slug,
      website_url,
      logo_url,
      public_description,
      approved_benefits,
      private_contact_name,
      private_contact_email,
      private_contact_phone,
      internal_notes,
      created_by
    )
    values (
      target_tier_id,
      clean_org,
      clean_slug,
      trim(coalesce(target_website_url, '')),
      trim(coalesce(target_logo_url, '')),
      trim(coalesce(target_public_description, '')),
      coalesce(target_approved_benefits, '{}'),
      trim(coalesce(target_private_contact_name, '')),
      trim(coalesce(target_private_contact_email, '')),
      trim(coalesce(target_private_contact_phone, '')),
      trim(coalesce(target_internal_notes, '')),
      actor_id
    )
    returning id into result_id;
  else
    update public.sponsors
    set
      tier_id = target_tier_id,
      organization_name = clean_org,
      slug = clean_slug,
      website_url = trim(coalesce(target_website_url, '')),
      logo_url = trim(coalesce(target_logo_url, '')),
      public_description = trim(coalesce(target_public_description, '')),
      approved_benefits = coalesce(target_approved_benefits, '{}'),
      private_contact_name = trim(coalesce(target_private_contact_name, '')),
      private_contact_email = trim(coalesce(target_private_contact_email, '')),
      private_contact_phone = trim(coalesce(target_private_contact_phone, '')),
      internal_notes = trim(coalesce(target_internal_notes, '')),
      is_approved_public = false,
      approved_by = null,
      approved_at = null
    where id = target_sponsor_id
    returning id into result_id;

    if result_id is null then
      raise exception 'Sponsor record not found.';
    end if;
  end if;

  insert into public.audit_logs (actor_id, action, target_type, target_id, metadata)
  values (
    actor_id,
    'sponsor.saved',
    'sponsor',
    result_id::text,
    jsonb_build_object('organization_name', clean_org)
  );

  return result_id;
end;
$$;

create or replace function public.update_sponsor_pipeline(
  target_sponsor_id uuid,
  target_pipeline_status text,
  target_sponsorship_status text,
  target_renewal_on date default null,
  target_assigned_rep_id uuid default null,
  target_note text default ''
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor_id uuid := auth.uid();
  prev_rep_id uuid;
  prev_pipeline text;
begin
  if not public.has_permission('sponsors.manage') then
    raise exception 'Insufficient permissions to update sponsor pipeline.';
  end if;

  select assigned_rep_id, pipeline_status
  into prev_rep_id, prev_pipeline
  from public.sponsors
  where id = target_sponsor_id;

  if prev_pipeline is null then
    raise exception 'Sponsor record not found.';
  end if;

  update public.sponsors
  set
    pipeline_status = target_pipeline_status,
    sponsorship_status = target_sponsorship_status,
    renewal_on = target_renewal_on,
    assigned_rep_id = coalesce(target_assigned_rep_id, prev_rep_id)
  where id = target_sponsor_id;

  if prev_rep_id is distinct from target_assigned_rep_id then
    insert into public.sponsor_communications (sponsor_id, author_id, entry_type, summary)
    values (
      target_sponsor_id,
      actor_id,
      'handover',
      coalesce(nullif(trim(target_note), ''), 'Representative assignment updated.')
    );
  elsif nullif(trim(target_note), '') is not null then
    insert into public.sponsor_communications (sponsor_id, author_id, entry_type, summary)
    values (
      target_sponsor_id,
      actor_id,
      'note',
      trim(target_note)
    );
  end if;

  insert into public.audit_logs (actor_id, action, target_type, target_id, metadata)
  values (
    actor_id,
    'sponsor.pipeline_updated',
    'sponsor',
    target_sponsor_id::text,
    jsonb_build_object(
      'pipeline_status', target_pipeline_status,
      'sponsorship_status', target_sponsorship_status,
      'assigned_rep_id', coalesce(target_assigned_rep_id, prev_rep_id)
    )
  );
end;
$$;

create or replace function public.set_sponsor_public_approval(
  target_sponsor_id uuid,
  approved boolean
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor_id uuid := auth.uid();
begin
  if not public.has_permission('sponsors.approve') then
    raise exception 'Insufficient permissions to approve public sponsor listings.';
  end if;

  update public.sponsors
  set
    is_approved_public = coalesce(approved, false),
    approved_by = case when coalesce(approved, false) then actor_id else null end,
    approved_at = case when coalesce(approved, false) then now() else null end
  where id = target_sponsor_id;

  if not found then
    raise exception 'Sponsor record not found.';
  end if;

  insert into public.audit_logs (actor_id, action, target_type, target_id, metadata)
  values (
    actor_id,
    case when coalesce(approved, false) then 'sponsor.approved_public' else 'sponsor.unapproved_public' end,
    'sponsor',
    target_sponsor_id::text,
    jsonb_build_object('approved', coalesce(approved, false))
  );
end;
$$;

create or replace function public.add_sponsor_communication(
  target_sponsor_id uuid,
  target_entry_type text,
  target_summary text,
  target_follow_up_on date default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor_id uuid := auth.uid();
  comm_id uuid;
begin
  if not public.has_permission('sponsors.manage') then
    raise exception 'Insufficient permissions to log sponsor communications.';
  end if;

  insert into public.sponsor_communications (
    sponsor_id,
    author_id,
    entry_type,
    summary,
    follow_up_on
  )
  values (
    target_sponsor_id,
    actor_id,
    target_entry_type,
    trim(target_summary),
    target_follow_up_on
  )
  returning id into comm_id;

  return comm_id;
end;
$$;

create or replace function public.list_sponsor_communications(target_sponsor_id uuid)
returns table (
  communication_id uuid,
  entry_type text,
  summary text,
  follow_up_on date,
  author_name text,
  created_at timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not (public.has_permission('sponsors.manage') or public.has_permission('sponsors.approve')) then
    raise exception 'Insufficient permissions to view sponsor communications.';
  end if;

  return query
  select
    sc.id as communication_id,
    sc.entry_type,
    sc.summary,
    sc.follow_up_on,
    p.display_name as author_name,
    sc.created_at
  from public.sponsor_communications sc
  left join public.profiles p on p.id = sc.author_id
  where sc.sponsor_id = target_sponsor_id
  order by sc.created_at desc;
end;
$$;

revoke all on function public.list_public_sponsor_tiers() from public;
grant execute on function public.list_public_sponsor_tiers() to anon, authenticated;

revoke all on function public.list_public_sponsors() from public;
grant execute on function public.list_public_sponsors() to anon, authenticated;

revoke all on function public.list_admin_sponsor_tiers() from public;
grant execute on function public.list_admin_sponsor_tiers() to authenticated;

revoke all on function public.upsert_sponsor_tier(uuid, text, text, text, text[], text, integer, boolean, boolean, boolean, boolean) from public;
grant execute on function public.upsert_sponsor_tier(uuid, text, text, text, text[], text, integer, boolean, boolean, boolean, boolean) to authenticated;

revoke all on function public.set_sponsor_tier_approval(uuid, boolean) from public;
grant execute on function public.set_sponsor_tier_approval(uuid, boolean) to authenticated;

revoke all on function public.list_admin_sponsors() from public;
grant execute on function public.list_admin_sponsors() to authenticated;

revoke all on function public.upsert_sponsor(uuid, uuid, text, text, text, text, text, text[], text, text, text, text) from public;
grant execute on function public.upsert_sponsor(uuid, uuid, text, text, text, text, text, text[], text, text, text, text) to authenticated;

revoke all on function public.update_sponsor_pipeline(uuid, text, text, date, uuid, text) from public;
grant execute on function public.update_sponsor_pipeline(uuid, text, text, date, uuid, text) to authenticated;

revoke all on function public.set_sponsor_public_approval(uuid, boolean) from public;
grant execute on function public.set_sponsor_public_approval(uuid, boolean) to authenticated;

revoke all on function public.add_sponsor_communication(uuid, text, text, date) from public;
grant execute on function public.add_sponsor_communication(uuid, text, text, date) to authenticated;

revoke all on function public.list_sponsor_communications(uuid) from public;
grant execute on function public.list_sponsor_communications(uuid) to authenticated;

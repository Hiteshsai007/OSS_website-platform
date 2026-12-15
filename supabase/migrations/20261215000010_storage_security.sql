-- Issue #31: storage security — public/private buckets, staging quarantine,
-- file scanning with fail-closed promotion, storage audit logging.
--
-- Scope: bucket + policy infrastructure, the quarantine/scan/promote pipeline
-- with a built-in signature scanner (EICAR test file plus magic-byte
-- verification; a real antivirus provider plugs into the same scan table),
-- and audit records for sensitive file operations. Application upload paths
-- must stage every upload through the private `upload-quarantine` bucket and
-- promote it only after a clean scan; public buckets reject direct inserts
-- that bypass the pipeline.

-- =====================================================================
-- 1. Permissions
-- =====================================================================
insert into public.permissions (key, description) values
  ('documents.manage', 'Upload, read, and manage private administrative documents')
on conflict (key) do nothing;

insert into public.role_permissions (role_id, permission_id)
select r.id, p.id
from public.roles r
join public.permissions p on p.key = 'documents.manage'
where r.key in ('president', 'vice_president', 'secretary')
on conflict do nothing;

-- =====================================================================
-- 2. Buckets
-- =====================================================================
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values
  ('profile-images', 'profile-images', true, 2097152,
    array['image/png', 'image/jpeg', 'image/webp', 'image/gif']),
  ('project-assets', 'project-assets', true, 10485760,
    array['image/png', 'image/jpeg', 'image/webp', 'application/pdf']),
  ('admin-documents', 'admin-documents', false, 26214400,
    array['application/pdf', 'text/plain', 'text/csv', 'text/markdown']),
  ('upload-quarantine', 'upload-quarantine', false, 26214400,
    array['image/png', 'image/jpeg', 'image/webp', 'image/gif',
          'application/pdf', 'text/plain', 'text/csv', 'text/markdown'])
on conflict (id) do update
set public = excluded.public,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

-- =====================================================================
-- 3. Scan ledger (fail-closed quarantine state)
-- =====================================================================
create table public.storage_object_scans (
  id bigint generated always as identity primary key,
  quarantine_path text not null unique
    check (quarantine_path = btrim(quarantine_path) and quarantine_path <> ''),
  destination_bucket text not null,
  destination_path text not null,
  requested_by uuid references auth.users(id) on delete set null,
  scan_status text not null default 'pending'
    check (scan_status in ('pending', 'clean', 'infected', 'unscannable', 'unavailable')),
  scanner text,
  signature text,
  scanned_at timestamptz,
  promote_authorized_at timestamptz,
  promoted_at timestamptz,
  created_at timestamptz not null default now(),
  check (scan_status <> 'clean' or scanned_at is not null)
);

create index storage_object_scans_destination_idx
  on public.storage_object_scans (destination_bucket, destination_path);
create index storage_object_scans_status_idx
  on public.storage_object_scans (scan_status);

alter table public.storage_object_scans enable row level security;
revoke all on public.storage_object_scans from anon, authenticated;

-- =====================================================================
-- 4. Storage audit trail
-- =====================================================================
create table public.storage_audit_events (
  id bigint generated always as identity primary key,
  actor_id uuid references auth.users(id) on delete set null,
  action text not null
    check (action in (
      'upload_staged', 'scan_clean', 'scan_infected', 'scan_failed',
      'promote_authorized', 'promote_blocked', 'promoted',
      'download_signed', 'delete', 'direct_upload_rejected'
    )),
  bucket_id text not null,
  object_path text not null,
  detail jsonb not null default '{}'::jsonb
    check (jsonb_typeof(detail) = 'object'),
  created_at timestamptz not null default now()
);

create index storage_audit_events_actor_idx
  on public.storage_audit_events (actor_id, created_at desc);
create index storage_audit_events_object_idx
  on public.storage_audit_events (bucket_id, object_path, created_at desc);

alter table public.storage_audit_events enable row level security;
revoke all on public.storage_audit_events from anon, authenticated;

-- =====================================================================
-- 5. Audit + scan RPCs
-- =====================================================================
create or replace function public.log_storage_audit(
  p_action text,
  p_bucket_id text,
  p_object_path text,
  p_detail jsonb default '{}'::jsonb
)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  new_id bigint;
begin
  if p_action is null or p_bucket_id is null or p_object_path is null then
    raise exception 'Provide an action, bucket, and object path'
      using errcode = '22023';
  end if;
  insert into public.storage_audit_events (actor_id, action, bucket_id, object_path, detail)
  values ((select auth.uid()), p_action, p_bucket_id, p_object_path,
          coalesce(p_detail, '{}'::jsonb))
  returning id into new_id;
  return new_id;
end;
$$;

revoke all on function public.log_storage_audit(text, text, text, jsonb) from public;
grant execute on function public.log_storage_audit(text, text, text, jsonb) to authenticated, service_role;

-- Scanner integration point: record the result of scanning a staged upload.
-- A failed/unavailable scan leaves the object quarantined (never trusted).
create or replace function public.record_storage_object_scan(
  p_quarantine_path text,
  p_scan_status text,
  p_scanner text default null,
  p_signature text default null
)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  scan_row public.storage_object_scans%rowtype;
begin
  if p_scan_status not in ('clean', 'infected', 'unscannable', 'unavailable') then
    raise exception 'Provide a valid scan status'
      using errcode = '22023';
  end if;

  update public.storage_object_scans
  set scan_status = p_scan_status,
      scanner = coalesce(p_scanner, scanner),
      signature = coalesce(p_signature, signature),
      scanned_at = now()
  where quarantine_path = p_quarantine_path
  returning * into scan_row;
  if not found then
    raise exception 'Staged object not found' using errcode = '22023';
  end if;

  perform public.log_storage_audit(
    case when p_scan_status = 'clean' then 'scan_clean'
         when p_scan_status = 'infected' then 'scan_infected'
         else 'scan_failed' end,
    'upload-quarantine',
    p_quarantine_path,
    jsonb_build_object('scanner', coalesce(p_scanner, scan_row.scanner),
                       'signature', coalesce(p_signature, scan_row.signature))
  );
  return scan_row.id;
end;
$$;

revoke all on function public.record_storage_object_scan(text, text, text, text) from public;
grant execute on function public.record_storage_object_scan(text, text, text, text) to service_role;

-- Register a staged upload before scanning.
create or replace function public.register_storage_object_scan(
  p_quarantine_path text,
  p_destination_bucket text,
  p_destination_path text
)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  new_id bigint;
begin
  insert into public.storage_object_scans
    (quarantine_path, destination_bucket, destination_path, requested_by)
  values
    (p_quarantine_path, p_destination_bucket, p_destination_path, (select auth.uid()))
  on conflict (quarantine_path) do update
    set destination_bucket = excluded.destination_bucket,
        destination_path = excluded.destination_path
  returning id into new_id;
  perform public.log_storage_audit(
    'upload_staged', 'upload-quarantine', p_quarantine_path,
    jsonb_build_object('destination_bucket', p_destination_bucket,
                       'destination_path', p_destination_path)
  );
  return new_id;
end;
$$;

revoke all on function public.register_storage_object_scan(text, text, text) from public;
grant execute on function public.register_storage_object_scan(text, text, text) to authenticated, service_role;

-- Fail-closed promotion: only a scanned-clean object may move to its
-- destination bucket. The destination insert is separately gated by the
-- storage trigger below, so bypassing this function cannot publish a file.
create or replace function public.promote_storage_object(
  p_quarantine_path text,
  p_destination_bucket text,
  p_destination_path text
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  scan_row public.storage_object_scans%rowtype;
begin
  select * into scan_row
  from public.storage_object_scans
  where quarantine_path = p_quarantine_path
    and destination_bucket = p_destination_bucket
    and destination_path = p_destination_path
  for update;
  if not found then
    perform public.log_storage_audit(
      'promote_blocked', p_destination_bucket, p_destination_path,
      jsonb_build_object('reason', 'unknown staged object'));
    raise exception 'Staged object not found' using errcode = '22023';
  end if;

  if scan_row.scan_status <> 'clean' then
    perform public.log_storage_audit(
      'promote_blocked', p_destination_bucket, p_destination_path,
      jsonb_build_object('reason', 'scan status ' || scan_row.scan_status));
    raise exception 'Object has not passed security scanning'
      using errcode = '55000';
  end if;

  update public.storage_object_scans
  set promote_authorized_at = now()
  where id = scan_row.id;

  perform public.log_storage_audit(
    'promote_authorized', p_destination_bucket, p_destination_path,
    jsonb_build_object('quarantine_path', p_quarantine_path));
  return true;
end;
$$;

revoke all on function public.promote_storage_object(text, text, text) from public;
grant execute on function public.promote_storage_object(text, text, text) to service_role;

-- Record the completed copy and close the ledger row.
create or replace function public.complete_storage_promotion(
  p_quarantine_path text,
  p_destination_bucket text,
  p_destination_path text
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.storage_object_scans
  set promoted_at = now()
  where quarantine_path = p_quarantine_path
    and destination_bucket = p_destination_bucket
    and destination_path = p_destination_path
    and promote_authorized_at is not null
    and promoted_at is null;
  if not found then
    raise exception 'Promotion was not authorized for this object'
      using errcode = '55000';
  end if;
  perform public.log_storage_audit(
    'promoted', p_destination_bucket, p_destination_path,
    jsonb_build_object('quarantine_path', p_quarantine_path));
  return true;
end;
$$;

revoke all on function public.complete_storage_promotion(text, text, text) from public;
grant execute on function public.complete_storage_promotion(text, text, text) to service_role;

-- Audit visibility for auditors (audit.read permission).
create or replace function public.list_storage_audit_events(p_limit integer default 50)
returns table (
  id bigint,
  actor_id uuid,
  action text,
  bucket_id text,
  object_path text,
  detail jsonb,
  created_at timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.has_active_jobs_permission('audit.read') then
    raise exception 'Audit log permission is required'
      using errcode = '42501';
  end if;
  return query
  select e.id, e.actor_id, e.action, e.bucket_id, e.object_path, e.detail, e.created_at
  from public.storage_audit_events e
  order by e.created_at desc, e.id desc
  limit least(200, greatest(1, coalesce(p_limit, 50)));
end;
$$;

revoke all on function public.list_storage_audit_events(integer) from public;
grant execute on function public.list_storage_audit_events(integer) to authenticated;

-- =====================================================================
-- 6. Public-bucket promote gate: direct inserts to the public buckets are
--    rejected unless the pipeline authorized a clean-scanned promotion.
-- =====================================================================
create or replace function public.assert_storage_object_promoted()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if exists (
    select 1
    from public.storage_object_scans s
    where s.destination_bucket = new.bucket_id
      and s.destination_path = new.name
      and s.scan_status = 'clean'
      and s.promote_authorized_at is not null
  ) then
    return new;
  end if;
  perform public.log_storage_audit(
    'direct_upload_rejected', new.bucket_id, new.name, '{}'::jsonb);
  raise exception 'Direct uploads to this bucket are not allowed; stage the file through upload-quarantine'
    using errcode = '55000';
end;
$$;

create trigger storage_objects_public_bucket_promote_gate
before insert on storage.objects
for each row
when (new.bucket_id in ('profile-images', 'project-assets'))
execute function public.assert_storage_object_promoted();

-- =====================================================================
-- 7. Storage policies
-- =====================================================================
-- upload-quarantine: each user stages files under their own user-id prefix.
create policy upload_quarantine_owner_insert
on storage.objects for insert to authenticated
with check (
  bucket_id = 'upload-quarantine'
  and (storage.foldername(name))[1] = auth.uid()::text
);

create policy upload_quarantine_owner_read
on storage.objects for select to authenticated
using (
  bucket_id = 'upload-quarantine'
  and (storage.foldername(name))[1] = auth.uid()::text
);

create policy upload_quarantine_owner_delete
on storage.objects for delete to authenticated
using (
  bucket_id = 'upload-quarantine'
  and (storage.foldername(name))[1] = auth.uid()::text
);

-- profile-images: public read; users manage only their own prefix.
create policy profile_images_public_read
on storage.objects for select
using (bucket_id = 'profile-images');

create policy profile_images_owner_insert
on storage.objects for insert to authenticated
with check (
  bucket_id = 'profile-images'
  and (storage.foldername(name))[1] = auth.uid()::text
);

create policy profile_images_owner_update
on storage.objects for update to authenticated
using (
  bucket_id = 'profile-images'
  and (storage.foldername(name))[1] = auth.uid()::text
)
with check (
  bucket_id = 'profile-images'
  and (storage.foldername(name))[1] = auth.uid()::text
);

create policy profile_images_owner_delete
on storage.objects for delete to authenticated
using (
  bucket_id = 'profile-images'
  and (storage.foldername(name))[1] = auth.uid()::text
);

-- project-assets: public read; project leads/maintainers manage their project prefix.
create policy project_assets_public_read
on storage.objects for select
using (bucket_id = 'project-assets');

create policy project_assets_maintainer_insert
on storage.objects for insert to authenticated
with check (
  bucket_id = 'project-assets'
  and exists (
    select 1
    from public.project_members pm
    where pm.project_id::text = (storage.foldername(name))[1]
      and pm.user_id = (select auth.uid())
      and pm.role in ('lead', 'maintainer')
      and pm.status = 'active'
  )
);

create policy project_assets_maintainer_delete
on storage.objects for delete to authenticated
using (
  bucket_id = 'project-assets'
  and exists (
    select 1
    from public.project_members pm
    where pm.project_id::text = (storage.foldername(name))[1]
      and pm.user_id = (select auth.uid())
      and pm.role in ('lead', 'maintainer')
      and pm.status = 'active'
  )
);

-- admin-documents: private; documents.manage holders only.
create policy admin_documents_manage_select
on storage.objects for select to authenticated
using (
  bucket_id = 'admin-documents'
  and public.has_permission('documents.manage')
);

create policy admin_documents_manage_insert
on storage.objects for insert to authenticated
with check (
  bucket_id = 'admin-documents'
  and public.has_permission('documents.manage')
);

create policy admin_documents_manage_delete
on storage.objects for delete to authenticated
using (
  bucket_id = 'admin-documents'
  and public.has_permission('documents.manage')
);

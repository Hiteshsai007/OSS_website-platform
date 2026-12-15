-- Storage security: public/private buckets, quarantine staging, fail-closed
-- scanning, promote gate, and storage audit (Issue #31).
begin;
\ir helpers/rbac-fixtures.inc

select plan(26);

-- =====================================================================
-- Fixtures
--   ...001 admin (president -> audit.read + documents.manage)
--   ...002 plain registered user (no permissions)
-- =====================================================================
insert into auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at
) values
  (
    '88000000-0000-0000-0000-000000000001',
    '00000000-0000-0000-0000-000000000000',
    'authenticated', 'authenticated', 'storage-admin@example.test',
    crypt('temporary-test-password', gen_salt('bf')), now(),
    '{"provider":"email","providers":["email"]}', '{"full_name":"Storage Admin"}', now(), now()
  ),
  (
    '88000000-0000-0000-0000-000000000002',
    '00000000-0000-0000-0000-000000000000',
    'authenticated', 'authenticated', 'storage-plain@example.test',
    crypt('temporary-test-password', gen_salt('bf')), now(),
    '{"provider":"email","providers":["email"]}', '{"full_name":"Plain User"}', now(), now()
  );

insert into public.memberships (user_id, status, started_at)
values ('88000000-0000-0000-0000-000000000001', 'active', now());

insert into public.leadership_assignments (user_id, role_id)
select '88000000-0000-0000-0000-000000000001', id
from public.roles
where key = 'president';

-- =====================================================================
-- 1. Bucket layout
-- =====================================================================
select is(
  (select b.public from storage.buckets b where b.id = 'profile-images'),
  true,
  'profile-images is a public bucket'
);
select is(
  (select b.public from storage.buckets b where b.id = 'project-assets'),
  true,
  'project-assets is a public bucket'
);
select is(
  (select b.public from storage.buckets b where b.id = 'admin-documents'),
  false,
  'admin-documents is a private bucket'
);
select is(
  (select b.public from storage.buckets b where b.id = 'upload-quarantine'),
  false,
  'upload-quarantine staging is a private bucket'
);
select is(
  (select b.public from storage.buckets b where b.id = 'recruitment-resumes'),
  false,
  'recruitment resumes stay in a private bucket'
);
select is(
  (select b.file_size_limit from storage.buckets b where b.id = 'profile-images'),
  2097152::bigint,
  'profile images carry a 2 MB size cap at the storage layer'
);
select ok(
  exists (
    select 1
    from storage.buckets b,
    unnest(b.allowed_mime_types) as mime_type
    where b.id = 'admin-documents' and mime_type = 'application/pdf'
  ),
  'admin documents restrict uploads to a MIME allowlist'
);

-- =====================================================================
-- 2. Fail-closed scan ledger
-- =====================================================================
select ok(
  public.register_storage_object_scan('q/unit/a.bin', 'profile-images', 'u/1/x.png') is not null,
  'staged uploads are registered for scanning'
);
select throws_ok(
  $$select public.promote_storage_object('q/unit/a.bin', 'profile-images', 'u/1/x.png')$$,
  '55000',
  'Object has not passed security scanning',
  'promotion is blocked before a scan result exists'
);
select ok(
  public.record_storage_object_scan('q/unit/a.bin', 'infected', 'unit-test', 'EICAR-Test') is not null,
  'scan results are recorded on the ledger'
);
select throws_ok(
  $$select public.promote_storage_object('q/unit/a.bin', 'profile-images', 'u/1/x.png')$$,
  '55000',
  'Object has not passed security scanning',
  'infected files can never be promoted'
);
select ok(
  public.record_storage_object_scan('q/unit/a.bin', 'clean', 'unit-test-2', null) is not null,
  'a later clean scan updates the ledger'
);
select is(
  public.promote_storage_object('q/unit/a.bin', 'profile-images', 'u/1/x.png'),
  true,
  'clean scanned objects can be promoted'
);
select ok(
  (select s.promote_authorized_at is not null
   from public.storage_object_scans s where s.quarantine_path = 'q/unit/a.bin'),
  'promotion authorization is recorded'
);
select is(
  public.complete_storage_promotion('q/unit/a.bin', 'profile-images', 'u/1/x.png'),
  true,
  'completed promotions are recorded'
);
select ok(
  (select s.promoted_at is not null
   from public.storage_object_scans s where s.quarantine_path = 'q/unit/a.bin'),
  'the ledger records when the object landed in its destination'
);
select throws_ok(
  $$select public.complete_storage_promotion('q/unit/a.bin', 'profile-images', 'u/1/x.png')$$,
  '55000',
  'Promotion was not authorized for this object',
  'a promotion cannot be completed twice'
);

-- =====================================================================
-- 3. Storage audit trail
-- =====================================================================
select ok(
  exists (
    select 1 from public.storage_audit_events e
    where e.action = 'upload_staged' and e.object_path = 'q/unit/a.bin'
  ),
  'staged uploads are audited'
);
select ok(
  exists (
    select 1 from public.storage_audit_events e
    where e.action = 'promoted' and e.bucket_id = 'profile-images' and e.object_path = 'u/1/x.png'
  ),
  'promotions are audited'
);

-- =====================================================================
-- 4. Permission gates
-- =====================================================================
select pg_temp.prepare_rbac_fixture();
select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"88000000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal2"}',
  true
);
set local role authenticated;
select ok(
  (select count(*) >= 0 from public.list_storage_audit_events(5)),
  'audit.read holders can read the storage audit trail'
);

reset role;
select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"88000000-0000-0000-0000-000000000002","role":"authenticated","aal":"aal2"}',
  true
);
set local role authenticated;
select throws_ok(
  'select public.list_storage_audit_events(5)',
  '42501',
  'Audit log permission is required',
  'the storage audit trail is closed to users without audit.read'
);

-- =====================================================================
-- 5. Private files are never publicly readable
-- =====================================================================
reset role;
set local role anon;
select is(
  (select count(*)::integer from storage.objects where bucket_id = 'admin-documents'),
  0,
  'anonymous visitors cannot read admin documents'
);
select is(
  (select count(*)::integer from storage.objects where bucket_id = 'recruitment-resumes'),
  0,
  'anonymous visitors cannot read recruitment resumes'
);

reset role;
select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"88000000-0000-0000-0000-000000000002","role":"authenticated","aal":"aal2"}',
  true
);
set local role authenticated;
select is(
  (select count(*)::integer from storage.objects where bucket_id = 'admin-documents'),
  0,
  'ordinary members cannot read admin documents'
);

-- =====================================================================
-- 6. Public buckets reject pipeline-bypassing uploads
-- =====================================================================
reset role;
select throws_ok(
  $$insert into storage.objects (bucket_id, name) values ('profile-images', 'direct/x.png')$$,
  '55000',
  'Direct uploads to this bucket are not allowed; stage the file through upload-quarantine',
  'direct uploads to public buckets are rejected'
);
select ok(
  (with promoted as (
    select public.register_storage_object_scan('q/unit/b.bin', 'profile-images', 'u/2/y.png') as id
  ), scanned as (
    select public.record_storage_object_scan('q/unit/b.bin', 'clean', 'unit-test', null) as id from promoted
  ), authorized as (
    select public.promote_storage_object('q/unit/b.bin', 'profile-images', 'u/2/y.png') as ok from scanned
  ), inserted as (
    insert into storage.objects (bucket_id, name)
    values ('profile-images', 'u/2/y.png')
    returning 1
  )
  select (select count(*) = 1 from inserted)),
  'promoted clean objects land in the public bucket'
);

reset role;
select * from finish();
rollback;

begin;
\ir helpers/rbac-fixtures.inc

select plan(46);

insert into auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at
) values
  (
    '73000000-0000-0000-0000-000000000001',
    '00000000-0000-0000-0000-000000000000',
    'authenticated', 'authenticated', 'documentation-lead@example.test',
    crypt('temporary-test-password', gen_salt('bf')), now(),
    '{"provider":"email","providers":["email"]}', '{"full_name":"Documentation Lead"}', now(), now()
  ),
  (
    '73000000-0000-0000-0000-000000000002',
    '00000000-0000-0000-0000-000000000000',
    'authenticated', 'authenticated', 'documentation-member@example.test',
    crypt('temporary-test-password', gen_salt('bf')), now(),
    '{"provider":"email","providers":["email"]}', '{"full_name":"Documentation Member"}', now(), now()
  ),
  (
    '73000000-0000-0000-0000-000000000003',
    '00000000-0000-0000-0000-000000000000',
    'authenticated', 'authenticated', 'documentation-outsider@example.test',
    crypt('temporary-test-password', gen_salt('bf')), now(),
    '{"provider":"email","providers":["email"]}', '{"full_name":"Documentation Outsider"}', now(), now()
  ),
  (
    '73000000-0000-0000-0000-000000000004',
    '00000000-0000-0000-0000-000000000000',
    'authenticated', 'authenticated', 'documentation-manager@example.test',
    crypt('temporary-test-password', gen_salt('bf')), now(),
    '{"provider":"email","providers":["email"]}', '{"full_name":"Documentation Manager"}', now(), now()
  );

insert into public.projects (
  id, slug, title, summary, category, source, status, visibility
) values
  (
    '74000000-0000-0000-0000-000000000001',
    'documentation-public-test',
    'Documentation Public Test',
    'A public project used to verify documentation permissions.',
    'tools',
    'approved_external',
    'active',
    'public'
  ),
  (
    '74000000-0000-0000-0000-000000000002',
    'documentation-members-test',
    'Documentation Members Test',
    'A members-only project used to verify documentation visibility.',
    'tools',
    'approved_external',
    'active',
    'members'
  ),
  (
    '74000000-0000-0000-0000-000000000003',
    'documentation-registered-test',
    'Documentation Registered Test',
    'A registered-user project used to verify documentation visibility.',
    'tools',
    'approved_external',
    'active',
    'registered'
  );

insert into public.project_members (project_id, user_id, role, status)
select project.id, member.user_id, member.role, 'active'
from (
  values
    ('74000000-0000-0000-0000-000000000001'::uuid),
    ('74000000-0000-0000-0000-000000000002'::uuid),
    ('74000000-0000-0000-0000-000000000003'::uuid)
) as project(id)
cross join (
  values
    ('73000000-0000-0000-0000-000000000001'::uuid, 'lead'::text),
    ('73000000-0000-0000-0000-000000000002'::uuid, 'contributor'::text)
) as member(user_id, role);

insert into public.leadership_assignments (user_id, role_id)
select '73000000-0000-0000-0000-000000000004', id
from public.roles
where key = 'president';

select ok(
  not has_table_privilege('anon', 'public.project_documents', 'INSERT'),
  'anonymous users cannot write project documents directly'
);

select ok(
  not has_table_privilege('anon', 'public.project_document_reviews', 'SELECT'),
  'anonymous users cannot read project document reviews'
);

select ok(
  not exists (
    select 1 from information_schema.columns
    where table_schema = 'public'
      and table_name = 'project_documents'
      and column_name = 'review_note'
  ),
  'review notes are not columns on publicly readable documents'
);

select ok(
  not exists (
    select 1 from information_schema.columns
    where table_schema = 'public'
      and table_name = 'project_document_revisions'
      and column_name = 'review_note'
  ),
  'review notes are not copied into document revision snapshots'
);

set local role anon;
select pg_temp.test_set_claims('request.jwt.claims', '{"role":"anon"}', true);
select is(
  (select count(*) from public.project_documents),
  0::bigint,
  'anonymous users cannot see unpublished documents'
);

reset role;
select pg_temp.prepare_rbac_fixture();
set local role authenticated;
select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"73000000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal1"}',
  true
);

select lives_ok(
  $$select public.create_project_document(
    '74000000-0000-0000-0000-000000000001',
    'getting-started',
    'Getting Started',
    'Install the tools and make your first contribution.',
    E'# Setup\n\n1. Clone the repository.\n2. Run `pnpm install`.',
    'project'
  )$$,
  'project leads can create draft documents'
);

select set_config(
  'test.public_document_id',
  (
    select id::text
    from public.project_documents
    where project_id = '74000000-0000-0000-0000-000000000001'
      and slug = 'getting-started'
  ),
  true
);

select is(
  (select count(*) from public.project_documents where id = current_setting('test.public_document_id')::uuid),
  1::bigint,
  'project leads can read their draft documents'
);

reset role;
set local role authenticated;
select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"73000000-0000-0000-0000-000000000002","role":"authenticated","aal":"aal1"}',
  true
);

select is(
  (select count(*) from public.project_documents where id = current_setting('test.public_document_id')::uuid),
  0::bigint,
  'project members cannot read unpublished drafts'
);

select throws_ok(
  $$select public.create_project_document(
    '74000000-0000-0000-0000-000000000001',
    'unauthorized',
    'Unauthorized',
    '',
    'This draft should be rejected.',
    'project'
  )$$,
  '42501',
  'Project-lead or project-management access is required',
  'project members cannot create documents unless they are leads'
);

reset role;
set local role authenticated;
select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"73000000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal1"}',
  true
);

select lives_ok(
  $$select public.submit_project_document_for_review(current_setting('test.public_document_id')::uuid)$$,
  'project leads can submit documentation for review'
);

select is(
  (
    select count(*)
    from public.project_document_revisions
    where document_id = current_setting('test.public_document_id')::uuid
      and action in ('created', 'submitted_for_review')
  ),
  2::bigint,
  'document creation and submission are retained as revisions'
);

reset role;
set local role authenticated;
select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"73000000-0000-0000-0000-000000000004","role":"authenticated","aal":"aal1"}',
  true
);

select is(
  (select count(*) from public.project_documents where id = current_setting('test.public_document_id')::uuid),
  0::bigint,
  'reviewers without AAL2 cannot see documents awaiting review'
);

select throws_ok(
  $$select public.review_project_document(
    current_setting('test.public_document_id')::uuid,
    'publish',
    ''
  )$$,
  '42501',
  'AAL2 project-management permission is required to review documentation',
  'documentation reviewers must use MFA'
);

select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"73000000-0000-0000-0000-000000000004","role":"authenticated","aal":"aal2"}',
  true
);

select is(
  (select count(*) from public.project_documents where id = current_setting('test.public_document_id')::uuid),
  1::bigint,
  'AAL2 reviewers can see documents awaiting review'
);

select throws_ok(
  $$select public.review_project_document(
    current_setting('test.public_document_id')::uuid,
    'request_changes',
    ''
  )$$,
  '22023',
  'Explain the requested changes before returning this document',
  'reviewers must explain requested changes'
);

select lives_ok(
  $$select public.review_project_document(
    current_setting('test.public_document_id')::uuid,
    'publish',
    ''
  )$$,
  'authorized core reviewers can publish submitted documents'
);

reset role;
set local role anon;
select pg_temp.test_set_claims('request.jwt.claims', '{"role":"anon"}', true);
select is(
  (select count(*) from public.project_documents where slug = 'getting-started'),
  1::bigint,
  'published project-visible documents are public when the project is public'
);

reset role;
set local role authenticated;
select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"73000000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal1"}',
  true
);

select is(
  (select count(*) from public.project_document_revisions where document_id = current_setting('test.public_document_id')::uuid),
  3::bigint,
  'authorized project leads can inspect immutable document revisions'
);

select is(
  (select count(*) from public.notifications where user_id = auth.uid() and title = 'Project documentation published'),
  1::bigint,
  'document authors are notified when a reviewer publishes their work'
);

select lives_ok(
  $$select public.create_project_document(
    '74000000-0000-0000-0000-000000000001',
    'internal-notes',
    'Internal Notes',
    '',
    'Notes for active project members.',
    'members'
  )$$,
  'project leads can create member-only documents'
);

select set_config(
  'test.members_document_id',
  (
    select id::text
    from public.project_documents
    where project_id = '74000000-0000-0000-0000-000000000001'
      and slug = 'internal-notes'
  ),
  true
);

select lives_ok(
  $$select public.submit_project_document_for_review(current_setting('test.members_document_id')::uuid)$$,
  'member-only documents use the same review workflow'
);

reset role;
set local role authenticated;
select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"73000000-0000-0000-0000-000000000004","role":"authenticated","aal":"aal2"}',
  true
);

select lives_ok(
  $$select public.review_project_document(current_setting('test.members_document_id')::uuid, 'publish', '')$$,
  'authorized reviewers can publish member-only documents'
);

reset role;
set local role anon;
select pg_temp.test_set_claims('request.jwt.claims', '{"role":"anon"}', true);
select is(
  (select count(*) from public.project_documents where slug = 'internal-notes'),
  0::bigint,
  'anonymous users cannot read member-only documents in a public project'
);

reset role;
set local role authenticated;
select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"73000000-0000-0000-0000-000000000002","role":"authenticated","aal":"aal1"}',
  true
);

select is(
  (select count(*) from public.project_documents where slug = 'internal-notes'),
  1::bigint,
  'active project members can read member-only documents'
);

reset role;
set local role authenticated;
select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"73000000-0000-0000-0000-000000000003","role":"authenticated","aal":"aal1"}',
  true
);

select is(
  (select count(*) from public.project_documents where slug = 'internal-notes'),
  0::bigint,
  'outsiders cannot read member-only documents'
);

reset role;
set local role authenticated;
select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"73000000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal1"}',
  true
);

select lives_ok(
  $$select public.create_project_document(
    '74000000-0000-0000-0000-000000000002',
    'private-onboarding',
    'Private Onboarding',
    '',
    'Only project members should see this.',
    'project'
  )$$,
  'project leads can document member-only projects'
);

select set_config(
  'test.private_document_id',
  (
    select id::text
    from public.project_documents
    where project_id = '74000000-0000-0000-0000-000000000002'
      and slug = 'private-onboarding'
  ),
  true
);

select lives_ok(
  $$select public.submit_project_document_for_review(current_setting('test.private_document_id')::uuid)$$,
  'member-only project documentation can be submitted for review'
);

reset role;
set local role authenticated;
select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"73000000-0000-0000-0000-000000000004","role":"authenticated","aal":"aal2"}',
  true
);

select lives_ok(
  $$select public.review_project_document(current_setting('test.private_document_id')::uuid, 'publish', '')$$,
  'authorized reviewers can publish member-only project documentation'
);

reset role;
set local role anon;
select pg_temp.test_set_claims('request.jwt.claims', '{"role":"anon"}', true);
select is(
  (select count(*) from public.project_documents where slug = 'private-onboarding'),
  0::bigint,
  'project documentation cannot exceed the visibility of a members-only project'
);

reset role;
set local role authenticated;
select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"73000000-0000-0000-0000-000000000002","role":"authenticated","aal":"aal1"}',
  true
);

select is(
  (select count(*) from public.project_documents where slug = 'private-onboarding'),
  1::bigint,
  'members of a private project can read its published project documentation'
);

reset role;
set local role authenticated;
select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"73000000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal1"}',
  true
);

select lives_ok(
  $$select public.create_project_document(
    '74000000-0000-0000-0000-000000000003',
    'registered-onboarding',
    'Registered Onboarding',
    '',
    'Registered users can read this.',
    'project'
  )$$,
  'project leads can document registered-user projects'
);

select set_config(
  'test.registered_document_id',
  (
    select id::text
    from public.project_documents
    where project_id = '74000000-0000-0000-0000-000000000003'
      and slug = 'registered-onboarding'
  ),
  true
);

select lives_ok(
  $$select public.submit_project_document_for_review(current_setting('test.registered_document_id')::uuid)$$,
  'registered-user project documentation can be submitted for review'
);

reset role;
set local role authenticated;
select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"73000000-0000-0000-0000-000000000004","role":"authenticated","aal":"aal2"}',
  true
);

select lives_ok(
  $$select public.review_project_document(current_setting('test.registered_document_id')::uuid, 'publish', '')$$,
  'authorized reviewers can publish registered-user project documentation'
);

reset role;
set local role anon;
select pg_temp.test_set_claims('request.jwt.claims', '{"role":"anon"}', true);
select is(
  (select count(*) from public.project_documents where slug = 'registered-onboarding'),
  0::bigint,
  'anonymous users cannot read documentation for registered-user projects'
);

reset role;
set local role authenticated;
select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"73000000-0000-0000-0000-000000000003","role":"authenticated","aal":"aal1"}',
  true
);

select is(
  (select count(*) from public.project_documents where slug = 'registered-onboarding'),
  1::bigint,
  'verified accounts can read project documentation for registered-user projects'
);

select throws_ok(
  $$insert into public.project_documents (
    project_id, slug, title, body_markdown, created_by, updated_by
  ) values (
    '74000000-0000-0000-0000-000000000001',
    'direct-write',
    'Direct Write',
    'Unauthorized',
    auth.uid(),
    auth.uid()
  )$$,
  '42501',
  'permission denied for table project_documents',
  'all document writes must use the validated workflow'
);

select throws_ok(
  $$select public.update_project_document(
    current_setting('test.public_document_id')::uuid,
    'unauthorized-edit',
    'Unauthorized edit',
    '',
    'An outsider should not change documents.',
    'project'
  )$$,
  '42501',
  'Project-lead or project-management access is required',
  'outsiders cannot edit project documents'
);

reset role;
set local role authenticated;
select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"73000000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal1"}',
  true
);

select lives_ok(
  $$select public.update_project_document(
    current_setting('test.public_document_id')::uuid,
    'getting-started',
    'Getting Started',
    'Updated reviewed instructions.',
    'Use **Markdown** and follow the contribution guide.',
    'project'
  )$$,
  'editing a published document returns the new revision to draft'
);

select is(
  (select status from public.project_documents where id = current_setting('test.public_document_id')::uuid),
  'draft',
  'edited public content is not left published without another review'
);

select throws_ok(
  $$select public.create_project_document(
    '74000000-0000-0000-0000-000000000001',
    'Bad_Slug',
    'Invalid Slug',
    '',
    'Invalid slugs must be rejected.',
    'project'
  )$$,
  '22023',
  'Use a lowercase document slug with letters, numbers, and hyphens',
  'document slugs are normalized and validated in the database'
);

select lives_ok(
  $$select public.submit_project_document_for_review(current_setting('test.public_document_id')::uuid)$$,
  'a lead can resubmit an edited document for review'
);

reset role;
set local role authenticated;
select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"73000000-0000-0000-0000-000000000004","role":"authenticated","aal":"aal2"}',
  true
);

select lives_ok(
  $$select public.review_project_document(
    current_setting('test.public_document_id')::uuid,
    'request_changes',
    'Please add a clear setup prerequisite.'
  )$$,
  'an authorized reviewer can return a document with private feedback'
);

select is(
  (select count(*) from public.project_document_reviews
   where document_id = current_setting('test.public_document_id')::uuid
     and review_note = 'Please add a clear setup prerequisite.'),
  1::bigint,
  'authorized reviewers can read their private review feedback'
);

reset role;
set local role authenticated;
select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"73000000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal1"}',
  true
);

select is(
  (select count(*) from public.project_document_reviews
   where document_id = current_setting('test.public_document_id')::uuid
     and review_note = 'Please add a clear setup prerequisite.'),
  1::bigint,
  'project leads can read private review feedback'
);

reset role;
set local role authenticated;
select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"73000000-0000-0000-0000-000000000002","role":"authenticated","aal":"aal1"}',
  true
);

select is(
  (select count(*) from public.project_document_reviews
   where document_id = current_setting('test.public_document_id')::uuid),
  0::bigint,
  'ordinary project members cannot read private review feedback'
);

reset role;
update public.projects
set status = 'archived'
where id = '74000000-0000-0000-0000-000000000001';

set local role authenticated;
select pg_temp.test_set_claims('request.jwt.claims',
  '{"sub":"73000000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal1"}',
  true
);

select throws_ok(
  $$select public.create_project_document(
    '74000000-0000-0000-0000-000000000001',
    'archived-project-doc',
    'Archived Project',
    '',
    'Archived projects cannot add documents.',
    'project'
  )$$,
  '22023',
  'Archived or missing projects cannot add documentation',
  'archived projects reject new documentation'
);

select * from finish();
rollback;

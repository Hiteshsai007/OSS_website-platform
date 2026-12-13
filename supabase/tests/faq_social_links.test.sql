begin;
\ir helpers/rbac-fixtures.inc
select no_plan();

insert into auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at
) values (
  'f1000000-0000-0000-0000-000000000001',
  '00000000-0000-0000-0000-000000000000',
  'authenticated', 'authenticated', 'content-manager@example.test',
  crypt('temporary-test-password', gen_salt('bf')), now(),
  '{"provider":"email","providers":["email"]}', '{"full_name":"Content Manager"}', now(), now()
);

insert into public.leadership_assignments (user_id, role_id)
select 'f1000000-0000-0000-0000-000000000001', id
from public.roles
where key = 'president';

insert into public.faqs (question, answer, position, published, created_by) values
  ('What is the OSS Club?', 'A student club that builds in the open.', 1, true,
   'f1000000-0000-0000-0000-000000000001'),
  ('Draft question only?', 'Not public yet.', 2, false,
   'f1000000-0000-0000-0000-000000000001');

insert into public.social_links (platform, url, position, active, created_by) values
  ('github', 'https://github.com/Open-Source-Software-Club', 1, true,
   'f1000000-0000-0000-0000-000000000001'),
  ('linkedin', 'https://www.linkedin.com/school/example', 2, false,
   'f1000000-0000-0000-0000-000000000001');

select ok(
  has_function_privilege('anon', 'public.list_public_faqs()', 'EXECUTE'),
  'anonymous visitors can read published FAQs'
);
select ok(
  has_function_privilege('anon', 'public.list_public_social_links()', 'EXECUTE'),
  'anonymous visitors can read active social links'
);
select ok(
  not has_function_privilege('anon', 'public.list_admin_faqs()', 'EXECUTE')
  and not has_function_privilege('anon', 'public.upsert_faq(uuid,text,text,integer,boolean)', 'EXECUTE')
  and not has_function_privilege('anon', 'public.delete_faq(uuid)', 'EXECUTE'),
  'anonymous visitors cannot reach FAQ management functions'
);
select ok(
  not has_function_privilege('anon', 'public.list_admin_social_links()', 'EXECUTE')
  and not has_function_privilege('anon', 'public.upsert_social_link(text,text,integer,boolean)', 'EXECUTE')
  and not has_function_privilege('anon', 'public.delete_social_link(uuid)', 'EXECUTE'),
  'anonymous visitors cannot reach social link management functions'
);
select ok(
  not has_table_privilege('authenticated', 'public.faqs', 'SELECT')
  and not has_table_privilege('authenticated', 'public.faqs', 'INSERT')
  and not has_table_privilege('authenticated', 'public.social_links', 'SELECT')
  and not has_table_privilege('authenticated', 'public.social_links', 'INSERT'),
  'content tables are reachable only through the guarded functions'
);
select is(
  (select count(*) from public.list_public_faqs()),
  1::bigint,
  'the public FAQ list contains only published entries'
);
select is(
  (select question from public.list_public_faqs() limit 1),
  'What is the OSS Club?',
  'published FAQ content is readable publicly'
);
select is(
  (select count(*) from public.list_public_social_links()),
  1::bigint,
  'the public social link list contains only active links'
);
select is(
  (select platform from public.list_public_social_links() limit 1),
  'github',
  'active social links expose only the platform and destination'
);

set local role anon;
select throws_ok(
  $$select * from public.list_admin_faqs()$$,
  '42501', null,
  'anonymous callers cannot list draft FAQs'
);
reset role;

set local role authenticated;
select throws_ok(
  $$select * from public.list_admin_faqs()$$,
  '42501',
  'Content management permission is required',
  'authenticated callers without content.manage cannot manage FAQs'
);
select throws_ok(
  $$select public.upsert_faq(null, 'A question', 'An answer', 1, false)$$,
  '42501',
  'Content management permission is required',
  'authenticated callers without content.manage cannot edit FAQs'
);
select throws_ok(
  $$select public.upsert_social_link('github', 'https://github.com/example', 1, true)$$,
  '42501',
  'Content management permission is required',
  'authenticated callers without content.manage cannot edit social links'
);
reset role;

select pg_temp.prepare_rbac_fixture();
set local role authenticated;
select pg_temp.test_set_claims(
  'request.jwt.claims',
  '{"sub":"f1000000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal2"}',
  true
);

select lives_ok(
  $$select public.upsert_faq(null, 'How do I join?', 'Sign up and come to a meeting.', 3, true)$$,
  'a content manager can create a published FAQ'
);
select is(
  (select count(*) from public.list_public_faqs()),
  2::bigint,
  'newly published FAQs appear in the public list'
);
select throws_ok(
  $$select public.upsert_faq(null, 'x', 'An answer', 1, false)$$,
  '22023',
  'Enter a question using 2 to 300 characters',
  'FAQ questions are validated'
);
select throws_ok(
  $$select public.upsert_faq(null, 'A question', 'y', 1, false)$$,
  '22023',
  'Enter an answer using 2 to 4000 characters',
  'FAQ answers are validated'
);
select lives_ok(
  $$select public.upsert_faq(
    (select id from public.list_admin_faqs() where question = 'Draft question only?'),
    'Draft question only?', 'Updated draft answer.', 2, false
  )$$,
  'a content manager can update an existing FAQ'
);
select throws_ok(
  $$select public.delete_faq('f2000000-0000-0000-0000-000000000009')$$,
  '22023', null,
  'deleting a missing FAQ does not fabricate success'
);
select lives_ok(
  $$select public.delete_faq((select id from public.list_admin_faqs() where question = 'Draft question only?'))$$,
  'a content manager can delete a FAQ'
);
select is(
  (select count(*) from public.list_admin_faqs()),
  2::bigint,
  'deleted FAQs leave the manager list'
);

select lives_ok(
  $$select public.upsert_social_link('discord', 'https://discord.gg/example', 3, true)$$,
  'a content manager can add an approved social link'
);
select is(
  (select count(*) from public.list_public_social_links()),
  2::bigint,
  'newly active social links appear publicly'
);
select throws_ok(
  $$select public.upsert_social_link('gitlab', 'https://gitlab.com/example', 1, true)$$,
  '22023',
  'Choose a supported social platform',
  'only PRD-supported platforms are accepted'
);
select throws_ok(
  $$select public.upsert_social_link('x', 'http://x.com/example', 1, true)$$,
  '22023',
  'Enter a full https:// link without spaces',
  'social links must be full https destinations'
);
select throws_ok(
  $$select public.upsert_social_link('x', 'https://?', 1, true)$$,
  '22023',
  'Enter a full https:// link without spaces',
  'social links require a real destination host'
);
select lives_ok(
  $$select public.upsert_social_link('github', 'https://github.com/Open-Source-Software-Club', 1, false)$$,
  'a content manager can deactivate a social link'
);
select is(
  (select count(*) from public.list_admin_social_links() where platform = 'github'),
  1::bigint,
  'saving a platform again updates the single link instead of duplicating it'
);
select is(
  (select count(*) from public.list_public_social_links() where platform = 'github'),
  0::bigint,
  'deactivated social links disappear from the public list'
);
select lives_ok(
  $$select public.delete_social_link((select id from public.list_admin_social_links() where platform = 'discord'))$$,
  'a content manager can remove a social link'
);

reset role;
select * from finish();
rollback;

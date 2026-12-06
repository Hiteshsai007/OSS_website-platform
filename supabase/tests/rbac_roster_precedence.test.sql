begin;
select plan(6);
insert into auth.users (id,email,email_confirmed_at,raw_app_meta_data,raw_user_meta_data,created_at,updated_at) values
 ('ee000000-0000-0000-0000-000000000001','roster1@example.test',now(),'{}','{}',now(),now()),
 ('ee000000-0000-0000-0000-000000000002','roster2@example.test',now(),'{}','{}',now(),now()),
 ('ee000000-0000-0000-0000-000000000003','roster3@example.test',now(),'{}','{}',now(),now());
-- Historical assignments exist before GitHub is linked, so they start unbound.
insert into public.leadership_assignments(user_id,role_id)
select u.id,r.id from (values ('ee000000-0000-0000-0000-000000000001'::uuid,'vice_president'),('ee000000-0000-0000-0000-000000000002'::uuid,'tech_lead')) u(id,role_key)
join public.roles r on r.key=u.role_key;
insert into auth.identities(user_id,provider,provider_id,identity_data,created_at,updated_at) values
 ('ee000000-0000-0000-0000-000000000001','github','182778025','{}',now(),now()),
 ('ee000000-0000-0000-0000-000000000002','github','205219189','{}',now(),now());
insert into public.github_accounts(user_id,github_account_id,username,profile_url) values
 ('ee000000-0000-0000-0000-000000000001',182778025,'legacy-roster-1','https://github.com/legacy-roster-1'),
 ('ee000000-0000-0000-0000-000000000002',205219189,'legacy-roster-2','https://github.com/legacy-roster-2');
insert into auth.sessions(id,user_id,created_at,updated_at) values
 ('ef000000-0000-0000-0000-000000000001','ee000000-0000-0000-0000-000000000001',now(),now()),
 ('ef000000-0000-0000-0000-000000000002','ee000000-0000-0000-0000-000000000002',now(),now());
insert into public.leadership_assignments(user_id,role_id,assigned_by)
select 'ee000000-0000-0000-0000-000000000001',id,'ee000000-0000-0000-0000-000000000003' from public.roles where key='secretary';
select set_config('request.jwt.claims','{"role":"service_role"}',true);
select lives_ok($$select public.register_github_role_session('ee000000-0000-0000-0000-000000000001','ef000000-0000-0000-0000-000000000001',182778025)$$, 'manual-role recipient can register GitHub session');
select is((select count(*) from public.rbac_assignment_github b join public.leadership_assignments a on a.id=b.assignment_id join public.roles r on r.id=a.role_id where a.user_id='ee000000-0000-0000-0000-000000000001' and r.key='vice_president'),0::bigint,'manual role history prevents binding legacy roster assignment');
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"ee000000-0000-0000-0000-000000000001","session_id":"ef000000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal2"}',true);
select is(public.current_platform_role(),'secretary','manual role remains effective');
reset role;
select set_config('request.jwt.claims','{"role":"service_role"}',true);
select lives_ok($$select public.register_github_role_session('ee000000-0000-0000-0000-000000000002','ef000000-0000-0000-0000-000000000002',205219189)$$, 'unmodified legacy roster user can register');
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"ee000000-0000-0000-0000-000000000002","session_id":"ef000000-0000-0000-0000-000000000002","role":"authenticated","aal":"aal2"}',true);
select is(public.current_platform_role(),'tech_lead','matching legacy roster assignment is bound when no manual action exists');
reset role;
select is((select count(*) from public.leadership_assignments where user_id='ee000000-0000-0000-0000-000000000002'),1::bigint,'bootstrap does not duplicate the existing assignment');
select * from finish();
rollback;

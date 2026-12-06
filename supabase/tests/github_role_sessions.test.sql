begin;
select plan(33);

insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
select ('cb000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid,
 '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'session-' || n || '@example.test', '', now(), '{}', '{}', now(), now()
from generate_series(1,10) n;
insert into auth.identities (user_id, provider_id, provider, identity_data, created_at, updated_at)
select ('cb000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid, github_id::text, 'github', jsonb_build_object('user_name', 'example' || n), now(), now()
from (values (1,172893304::bigint),(2,182778025),(3,254725029),(4,219715763),(5,273062099),(6,205219189),(7,185116051),(8,999888777),(10,999888776)) v(n,github_id);
insert into public.github_accounts (user_id, github_account_id, username, profile_url)
select ('cb000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid, github_id, 'example' || n, 'https://github.com/example' || n
from (values (1,172893304::bigint),(2,182778025),(3,254725029),(4,219715763),(5,273062099),(6,205219189),(7,185116051),(8,999888777),(10,999888776)) v(n,github_id);
insert into auth.sessions (id, user_id, created_at, updated_at)
select ('cc000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid, ('cb000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid, now(), now()
from generate_series(1,10) n;

select set_config('request.jwt.claims', '{"role":"service_role"}', true);
select public.register_github_role_session(('cb000000-0000-0000-0000-' || lpad(n::text,12,'0'))::uuid, ('cc000000-0000-0000-0000-' || lpad(n::text,12,'0'))::uuid, github_id)
from (values (1,172893304::bigint),(2,182778025),(3,254725029),(4,219715763),(5,273062099),(6,205219189),(7,185116051),(8,999888777)) v(n,github_id);
select is((select count(*) from public.rbac_github_roster where claimed_at is not null), 7::bigint, 'all seven roster identities were claimed');
select is((select count(*) from public.leadership_assignments where revoked_at is null), 7::bigint, 'roster identities receive initial assignments');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"cb000000-0000-0000-0000-000000000001","session_id":"cc000000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal2"}', true);
select is(public.current_platform_role(), 'president', 'verified GitHub president');
select ok(public.has_permission('leadership.assign'), 'president can manage roles');
select throws_ok($$select public.register_github_role_session('cb000000-0000-0000-0000-000000000001','cc000000-0000-0000-0000-000000000001',172893304)$$, '42501', null, 'client cannot register a role session');
select throws_ok($$select public.assign_leadership_role('cb000000-0000-0000-0000-000000000009','tech_lead')$$, '22023', 'A verified linked GitHub account is required for a leadership role', 'president cannot elevate an account without GitHub');
select lives_ok($$select public.assign_leadership_role('cb000000-0000-0000-0000-000000000008','tech_lead')$$, 'president may appoint another verified GitHub user');
select set_config('request.jwt.claims', '{"sub":"cb000000-0000-0000-0000-000000000002","session_id":"cc000000-0000-0000-0000-000000000002","role":"authenticated","aal":"aal2"}', true);
select is(public.current_platform_role(), 'vice_president', 'first roster vice president');
select throws_ok($$select * from public.list_leadership_assignments()$$, '42501', 'Leadership governance permission is required', 'vice president cannot access role management RPC');
select throws_ok($$select * from public.list_governance_roles()$$, '42501', 'Role governance permission is required', 'vice president cannot access role management catalog');
select throws_ok($$select public.assign_leadership_role('cb000000-0000-0000-0000-000000000008','president')$$, '42501', 'Leadership assignment permission is required', 'vice president cannot assign roles');
select set_config('request.jwt.claims', '{"sub":"cb000000-0000-0000-0000-000000000003","session_id":"cc000000-0000-0000-0000-000000000003","role":"authenticated","aal":"aal2"}', true);
select is(public.current_platform_role(), 'vice_president', 'second roster vice president');
select set_config('request.jwt.claims', '{"sub":"cb000000-0000-0000-0000-000000000004","session_id":"cc000000-0000-0000-0000-000000000004","role":"authenticated","aal":"aal2"}', true);
select is(public.current_platform_role(), 'secretary', 'roster secretary');
select throws_ok($$select * from public.list_leadership_assignments()$$, '42501', 'Leadership governance permission is required', 'secretary cannot access role management');
select set_config('request.jwt.claims', '{"sub":"cb000000-0000-0000-0000-000000000005","session_id":"cc000000-0000-0000-0000-000000000005","role":"authenticated","aal":"aal2"}', true);
select is(public.current_platform_role(), 'joint_secretary', 'roster joint secretary');
select throws_ok($$select * from public.list_leadership_assignments()$$, '42501', 'Leadership governance permission is required', 'joint secretary cannot access role management');
select set_config('request.jwt.claims', '{"sub":"cb000000-0000-0000-0000-000000000006","session_id":"cc000000-0000-0000-0000-000000000006","role":"authenticated","aal":"aal2"}', true);
select is(public.current_platform_role(), 'tech_lead', 'first roster tech lead');
select throws_ok($$select * from public.list_leadership_assignments()$$, '42501', 'Leadership governance permission is required', 'tech lead cannot access role management');
select set_config('request.jwt.claims', '{"sub":"cb000000-0000-0000-0000-000000000007","session_id":"cc000000-0000-0000-0000-000000000007","role":"authenticated","aal":"aal2"}', true);
select is(public.current_platform_role(), 'tech_lead', 'second roster tech lead');
select set_config('request.jwt.claims', '{"sub":"cb000000-0000-0000-0000-000000000008","session_id":"cc000000-0000-0000-0000-000000000008","role":"authenticated","aal":"aal2"}', true);
select is(public.current_platform_role(), 'tech_lead', 'manual grant takes effect immediately in verified session');
reset role;
insert into auth.sessions (id,user_id,created_at,updated_at) values ('cc000000-0000-0000-0000-000000000011','cb000000-0000-0000-0000-000000000001',now(),now());
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"cb000000-0000-0000-0000-000000000001","session_id":"cc000000-0000-0000-0000-000000000011","role":"authenticated","aal":"aal2"}', true);
select is(public.current_platform_role(), 'member', 'a real but unregistered session on the linked President remains member');
select set_config('request.jwt.claims', '{"sub":"cb000000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal2","app_metadata":{"provider":"github"}}', true);
select is(public.current_platform_role(), 'member', 'email or Google session on linked president account is member');
select ok(not public.has_permission('admin.access'), 'provider metadata alone cannot grant admin');
select throws_ok($$select * from public.list_leadership_assignments()$$, '42501', 'Leadership governance permission is required', 'president email session cannot access role management');
select set_config('request.jwt.claims', '{"sub":"cb000000-0000-0000-0000-000000000001","session_id":"cc000000-0000-0000-0000-000000000008","role":"authenticated","aal":"aal2"}', true);
select is(public.current_platform_role(), 'member', 'another users verified session cannot be used');
select set_config('request.jwt.claims', '{"sub":"cb000000-0000-0000-0000-000000000009","role":"authenticated","aal":"aal2"}', true);
select is(public.current_platform_role(), 'member', 'no GitHub identity defaults to member');
select throws_ok($$select * from public.list_leadership_assignments()$$, '42501', 'Leadership governance permission is required', 'member cannot access role management');
select ok(not public.has_permission('leadership.assign'), 'member cannot access role administration');
select set_config('request.jwt.claims', '{"sub":"cb000000-0000-0000-0000-000000000001","session_id":"cc000000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal2"}', true);
select lives_ok($$select public.revoke_leadership_role((select a.id from public.leadership_assignments a where a.user_id='cb000000-0000-0000-0000-000000000002' and a.revoked_at is null))$$, 'president can revoke another role');
select set_config('request.jwt.claims', '{"sub":"cb000000-0000-0000-0000-000000000002","session_id":"cc000000-0000-0000-0000-000000000002","role":"authenticated","aal":"aal2"}', true);
select is(public.current_platform_role(), 'member', 'revocation immediately takes effect');
reset role;
select set_config('request.jwt.claims', '{"role":"service_role"}', true);
select public.register_github_role_session('cb000000-0000-0000-0000-000000000002','cc000000-0000-0000-0000-000000000002',182778025);
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"cb000000-0000-0000-0000-000000000002","session_id":"cc000000-0000-0000-0000-000000000002","role":"authenticated","aal":"aal2"}', true);
select is(public.current_platform_role(), 'member', 'subsequent GitHub sign-in cannot undo revocation');
reset role;
select set_config('request.jwt.claims', '{"role":"service_role"}', true);
select throws_ok($$select public.register_github_role_session('cb000000-0000-0000-0000-000000000010','cc000000-0000-0000-0000-000000000010',172893304)$$, '42501', 'GitHub identity or session does not match the account', 'server registration checks actual identity');
update public.github_accounts set disconnected_at = now() where user_id = 'cb000000-0000-0000-0000-000000000001';
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"cb000000-0000-0000-0000-000000000001","session_id":"cc000000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal2"}', true);
select is(public.current_platform_role(), 'member', 'disconnecting GitHub immediately removes elevated access');
select * from finish();
rollback;

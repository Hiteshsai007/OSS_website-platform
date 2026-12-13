-- Test-only fixture: simulate verified GitHub identities and GitHub sessions
-- for the leadership accounts already created by this test. Never used by the app.
create or replace function pg_temp.prepare_rbac_fixture()
returns void language plpgsql security definer set search_path = '' as $$
declare u record; gid bigint;
begin
  for u in
    select distinct au.id from auth.users au
    where exists (select 1 from public.leadership_assignments a where a.user_id = au.id)
       or au.email in ('gov-faculty@example.test', 'gov-member@example.test', 'lifecycle-member@example.test', 'rbac-9@example.test')
  loop
    if exists (select 1 from public.profiles p where p.id = u.id and p.account_status in ('suspended','deleted')) then continue; end if;
    select ga.github_account_id into gid from public.github_accounts ga where ga.user_id = u.id and ga.disconnected_at is null;
    if gid is null then
      gid := ('x' || substr(md5(u.id::text), 1, 15))::bit(60)::bigint;
      insert into public.github_accounts (user_id, github_account_id, username, profile_url)
      values (u.id, gid, 'fixture' || substr(md5(u.id::text),1,12), 'https://github.com/fixture' || substr(md5(u.id::text),1,12));
    end if;
    insert into auth.identities (user_id, provider_id, provider, identity_data, created_at, updated_at)
    select u.id, gid::text, 'github', jsonb_build_object('user_name','fixture'), now(), now()
    where not exists (select 1 from auth.identities i where i.user_id = u.id and i.provider = 'github');
    insert into auth.sessions (id, user_id, created_at, updated_at) values (u.id, u.id, now(), now()) on conflict do nothing;
    insert into public.rbac_github_sessions (session_id, user_id, github_account_id) values (u.id, u.id, gid) on conflict do nothing;
    insert into public.rbac_assignment_github (assignment_id, github_account_id)
    select a.id, gid from public.leadership_assignments a where a.user_id = u.id on conflict do nothing;
    gid := null;
  end loop;
end;
$$;
-- Test-only fixture: mint a form_submission_grant the way the server actions do
-- after CAPTCHA verification, so positive submit_* tests model the real flow.
create or replace function pg_temp.test_issue_form_grant(p_purpose text, p_user_id uuid)
returns uuid language plpgsql security definer set search_path = '' as $$
declare granted_id uuid;
begin
  insert into public.form_submission_grants (purpose, user_id)
  values (p_purpose, p_user_id)
  returning id into granted_id;
  return granted_id;
end;
$$;

create or replace function pg_temp.test_set_claims(p_name text, p_value text, p_local boolean)
returns text language plpgsql as $$
declare value jsonb;
begin
  if p_value = '' then return set_config(p_name, p_value, p_local); end if;
  value := p_value::jsonb;
  if p_name = 'request.jwt.claims' and value ? 'sub' then
    value := value || jsonb_build_object('session_id', value->>'sub');
  end if;
  return set_config(p_name, value::text, p_local);
end;
$$;

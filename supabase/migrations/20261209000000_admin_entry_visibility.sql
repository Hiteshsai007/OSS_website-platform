-- Admin navigation needs a database decision that survives MFA step-up.
--
-- `has_permission('admin.access')` deliberately fails closed until the session is
-- AAL2. Reusing it to decide whether to *offer* the Admin entry point therefore
-- hides that entry point from every eligible core-team member whose session still
-- owes an MFA check, so the only way into /admin is to already know the URL.
--
-- `admin_entry_available()` answers the narrower navigation question: does the
-- current session hold a role that includes admin.access, whether or not step-up
-- has completed? It never grants a permission and no authorized operation uses
-- it. Every admin page, action, API route and RLS policy still calls
-- `has_permission` (which enforces AAL2) or a domain guard, and `/admin` itself
-- still redirects to MFA step-up before rendering anything.

-- Role-based eligibility only. This mirrors the body of `has_permission` exactly,
-- including its use of `current_platform_role()` so the GitHub-session binding is
-- preserved, and differs only by omitting the AAL2 requirement. It must not use
-- `rbac_user_has_permission`, which resolves the account-level designation and
-- would therefore offer the entry point to an email or Google session that can
-- never pass `has_permission`.
create or replace function public.rbac_role_permits_admin_access()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select auth.role() = 'authenticated'
    and (select auth.uid()) is not null
    and exists (
      select 1
      from auth.users u
      join public.profiles pr on pr.id = u.id
      where u.id = (select auth.uid())
        and u.email_confirmed_at is not null
        and pr.account_status = 'active'
    )
    and exists (
      select 1
      from public.roles r
      join public.role_permissions rp on rp.role_id = r.id
      join public.permissions p on p.id = rp.permission_id
      where r.key = public.current_platform_role()
        and p.key = 'admin.access'
    );
$$;
revoke all on function public.rbac_role_permits_admin_access() from public, anon;
grant execute on function public.rbac_role_permits_admin_access() to authenticated;

-- True when the session may enter now (AAL2 already satisfied) or may enter
-- after step-up (privileged role bound to this Google/email session). A revoked,
-- suspended, unverified or ordinary account satisfies neither branch.
create or replace function public.admin_entry_available()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.has_permission('admin.access')
    or public.rbac_role_permits_admin_access();
$$;
revoke all on function public.admin_entry_available() from public, anon;
grant execute on function public.admin_entry_available() to authenticated;

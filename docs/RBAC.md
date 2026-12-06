# Platform authorization

The Roles page (`/admin/roles`) and the public team page retain the existing role descriptions. The database's `roles`, `role_permissions`, and `leadership_assignments` tables are the source of global role authorization. Server and RLS permission checks use `has_permission`; project-scoped and other domain checks remain in place. Role claims in user-editable metadata are never trusted.

## Effective role

For an authenticated user, the highest active recognized designation wins: President, Vice President, Secretary, Joint Secretary, Tech Lead, then Member. Missing, unsupported, and historical-only designations resolve to Member. Faculty Coordinator and other existing designations remain in the database and the public directory but do not confer elevated platform permissions. A Faculty Coordinator may still be recorded as a designation; it does not change access. Existing assignments are not rewritten. Multiple Vice Presidents and Tech Leads are supported.

The current role is read from the database on every authorization check, not cached in a JWT. Privileged permissions require an active account, verified email, and AAL2 MFA. Member issue permissions use the existing account and repository/project visibility checks. Project-specific lead/maintainer capabilities remain scoped to their projects and are separately checked.

## Permission scope

- **President:** all registered platform permissions, including role and platform-setting management.
- **Vice President:** operational users, memberships, events, projects, announcements, recruitment, community, sponsors and relevant administration; no role assignment or global settings.
- **Secretary:** events, membership records, announcements, recruitment and communications; no global settings or role assignment.
- **Joint Secretary:** events, announcements, recruitment and permitted records; no global settings, role assignment or global project management.
- **Tech Lead:** all projects and technical issue workflows, including reports and synchronization; no event, user, role or global settings administration.
- **Member:** normal profile, dashboard and participation functions, plus permitted own issue contributions; no platform administration.

Specific permissions are stored in `role_permissions`, and the Roles page displays the current catalog. Domain-specific data and operations still have their own RLS and authorization checks; `analytics.view` alone does not grant access to unrelated data. For example, project technical reports also require their repository permissions.

Only a President with AAL2 can change other users' leadership designations. Self-assignment and self-revocation are blocked. President account restrictions and the last-President handover are guarded in the database, including when membership or privacy workflows are used. Service-role and database-owner access remain privileged infrastructure and must be protected; no application client should receive those credentials.

## Existing overrides and membership expiry

The former individual permission overrides are **retained for audit but no longer affect access**; creating or changing them is disabled. This prevents historical grants, denies, and unsupported roles from bypassing the matrix or making Vice Presidents differ. Review existing override recipients before deployment and assign an appropriate supported role where justified; do not delete override records as part of the migration.

Automated membership expiry no longer modifies leadership or override records, because role changes require a President. A President must explicitly revoke a leadership designation when appropriate. Membership status continues to be processed by the existing lifecycle job, and project-specific membership checks remain separate.

## Deployment and verification

1. Back up the database and review current role assignments, role-permission mappings, and individual overrides. Ensure an active, verified President with AAL2 is available for handovers and future administration. The migration intentionally does not create a President or promote any account.
2. Apply `20261204000018_centralized_rbac.sql` through the existing Supabase migration process, after all earlier migrations, first in staging. It rebuilds the role-permission matrix but does not delete user accounts or role assignments. Access previously derived solely from individual overrides or unsupported designations stops immediately.
3. Run `supabase db reset` and `supabase test db` against a **local, disposable** Supabase stack, or run the repository's database CI job. Never reset a production database. Verify representative role accounts and MFA before production rollout.
4. Apply the reviewed migration to production using the project's normal controlled deployment process. No new Supabase environment variables or authentication providers are required.

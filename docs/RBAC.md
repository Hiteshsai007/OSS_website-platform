# Platform authorization

The Roles page (`/admin/roles`) and the public team page retain the existing role descriptions. The database's `roles`, `role_permissions`, and `leadership_assignments` tables are the source of global role authorization. Server and RLS permission checks use `has_permission`; project-scoped and other domain checks remain in place. Role claims in user-editable metadata are never trusted.

## Effective role

For a verified GitHub sign-in session, the highest active recognized designation bound to that GitHub account wins: President, Vice President, Secretary, Joint Secretary, Tech Lead, then Member. Missing, unsupported, and historical-only designations resolve to Member. Faculty Coordinator and other existing designations remain in the database and the public directory but do not confer elevated platform permissions. A Faculty Coordinator may still be recorded as a designation; it does not change access. Existing assignments are not rewritten. Multiple Vice Presidents and Tech Leads are supported.

The current role is read from the database on every authorization check, not cached in a JWT. Email, Google, and other non-GitHub sessions resolve to Member even when the same platform account has a GitHub identity linked. GitHub sign-in starts on the server and authenticates its PKCE verifier, distinguishing sign-in from identity linking; it uses the OAuth token to verify the stable GitHub account ID and binds that proof to the Supabase session; editable usernames, email addresses, profile metadata, and provider hints are not proof. Disconnecting or replacing the GitHub identity immediately removes the old role access. Privileged permissions require an active account, verified email, and AAL2 MFA. Member issue permissions use the existing account and repository/project visibility checks. Project-specific lead/maintainer capabilities remain scoped to their projects and are separately checked.

## Permission scope

- **President:** all registered platform permissions, including role and platform-setting management.
- **Vice President:** operational users, memberships, events, projects, announcements, recruitment, community, sponsors and relevant administration; no role assignment or global settings.
- **Secretary:** events, membership records, announcements, recruitment and communications; no global settings or role assignment.
- **Joint Secretary:** events, announcements, recruitment and permitted records; no global settings, role assignment or global project management.
- **Tech Lead:** all projects and technical issue workflows, including reports and synchronization; no event, user, role or global settings administration.
- **Member:** normal profile, dashboard and participation functions, plus permitted own issue contributions; no platform administration.

Specific permissions are stored in `role_permissions`, and the Roles page displays the current catalog. Domain-specific data and operations still have their own RLS and authorization checks; `analytics.view` alone does not grant access to unrelated data. For example, project technical reports also require their repository permissions.

Only a President with AAL2 can change other users' leadership designations through the dedicated `/admin/roles` Role Management page and its protected database RPCs. A target must have an active verified GitHub identity; the grant is bound to that identity, and elevated access requires a GitHub sign-in session. Self-assignment and self-revocation are blocked. President account restrictions and the last-President handover are guarded in the database, including when membership or privacy workflows are used. Service-role and database-owner access remain privileged infrastructure and must be protected; no application client should receive those credentials.

## GitHub roster bootstrap

The seven GitHub identities linked on the public team page are seeded by immutable numeric GitHub ID, not username: Hiteshsai007 (President), Tarun4201 and harshab054 (Vice Presidents), Rakshitha-JK7 (Secretary), Shreekar-cloud (Joint Secretary), and Yashwanth-202011 and NizzyStark (Tech Leads). There is no Faculty Coordinator account in the roster. On the first successfully verified GitHub sign-in, the corresponding initial leadership assignment is created or bound to an existing matching assignment. Manual role actions or a prior revocation take precedence, and a claimed roster entry is never automatically restored on later sign-ins. Other users remain Members until a President appoints them.

Verification requires the server-side `SUPABASE_SECRET_KEY`, GitHub OAuth and outbound HTTPS access to `api.github.com`. If verification fails, the session fails closed to Member. Pre-existing leadership records remain intact; records without a verified GitHub binding confer no elevated access and require a President to review and reassign them. A GitHub identity link alone does not elevate an email or Google session: sign out and sign in with GitHub.

## Existing overrides and membership expiry

The former individual permission overrides are **retained for audit but no longer affect access**; creating or changing them is disabled. This prevents historical grants, denies, and unsupported roles from bypassing the matrix or making Vice Presidents differ. Review existing override recipients before deployment and assign an appropriate supported role where justified; do not delete override records as part of the migration.

Automated membership expiry no longer modifies leadership or override records, because role changes require a President. A President must explicitly revoke a leadership designation when appropriate. For a user with an active leadership designation, a non-President membership manager cannot change membership status or complete deletion; a President must handle that action. An eligible President must hand over to another active, verified, GitHub-bound President before requesting account deletion or restricting or revoking the last eligible President. Unbound historical designations do not prevent their holder from requesting deletion. Only a President may cancel a deletion request that would restore a GitHub-bound President account. GitHub disconnection or external identity removal can still remove access independently; maintain a tested recovery procedure and more than one eligible President. Membership status continues to be processed by the existing lifecycle job, and project-specific membership checks remain separate.

Reviewer selection requires an active, verified account with an active GitHub identity and a bound role granting recruitment management. The prospective reviewer need not be signed in when assigned, but must later use a GitHub session with AAL2 to evaluate applications.

## Deployment and verification

1. Back up the database and review current role assignments, role-permission mappings, and individual overrides. Ensure an active, verified President with AAL2 is available for handovers and future administration. The follow-up migration bootstraps the listed President only after successful GitHub sign-in; it does not create user accounts.
2. Apply `20261204000018_centralized_rbac.sql`, `20261204000019_github_role_sessions.sql`, `20261204000020_rbac_review_safeguards.sql`, `20261204000021_recruitment_github_eligibility.sql`, and `20261204000022_rbac_review_followup.sql` through the existing Supabase migration process, after all earlier migrations, first in staging. These rebuild the role-permission matrix but do not delete user accounts or role assignments. Access previously derived solely from individual overrides or unsupported designations stops immediately. The matrix also intentionally removes prior grants from supported roles where they exceed their documented scope: for example, Secretaries and Joint Secretaries without project-maintainer access lose issue-sync log access. Compare current and staged effective grants for each role and verify these expected denials before rollout.
3. Run `supabase db reset` and `supabase test db` against a **local, disposable** Supabase stack, or run the repository's database CI job. Never reset a production database. Verify representative role accounts and MFA before production rollout.
4. Apply the reviewed migration to production using the project's normal controlled deployment process. Confirm the existing server-only Supabase secret key and GitHub OAuth provider are configured; never expose the secret key to clients.

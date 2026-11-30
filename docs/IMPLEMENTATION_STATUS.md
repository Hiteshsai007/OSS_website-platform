# PRD Implementation Status

Statuses reflect verified repository work only. A route shell does not mean its underlying workflow is implemented.

## Phase 0 — Repository audit and foundation

| Requirement | Status | Evidence / remaining work |
|---|---|---|
| Repository audit and architecture baseline | Tested | Existing repository governance/docs reviewed; Next.js App Router scaffold established. |
| Development/staging/production configuration | Blocked | Only local Supabase public configuration is available; club-owned environments and secrets remain to be configured. |
| Environment template and validation | In Progress | `.env.example` includes Supabase, GitHub App installation/webhook, and cron-secret settings; hosted values remain to be configured. |
| Supabase migrations and RLS foundation | In Progress | Identity, membership, project catalog and project-management migrations pass GitHub Actions pgTAP checks; additional domain schemas and hosted configuration remain. |
| Design system | In Progress | Dark-first tokens and responsive navigation exist; theme toggle, full component system and WCAG validation remain. |
| Lint, type-check, tests and CI | Tested | `pnpm lint`, `pnpm type-check`, `pnpm test` and `pnpm build` pass; repository shell gate could not run because WSL failed to mount. |
| Deployment workflow | Not Started | Vercel ownership/configuration and environment-specific deployment checks remain. |

## Phase 1 — Core platform foundation

| Requirement | Status | Evidence / remaining work |
|---|---|---|
| Public website routes | In Progress | The homepage and public About, Join, Events, Team, Sponsors, Contact, Community, Achievements and Leaderboard pages now have responsive branded content and shared navigation/footer; projects and contribution discovery are data-backed. Unpublished event, roster, sponsor and contact records are not fabricated. Event registration, CMS publishing and verified public organization details remain. |
| Email/password authentication | In Progress | Sign-up/sign-in, confirmation resend, password recovery/update and server-side verified-email guards are implemented; hosted email delivery and auth settings remain unverified. |
| Google and GitHub OAuth | In Progress | OAuth sign-in remains dependent on hosted provider configuration; GitHub account linking, verified identity sync, disconnect/reconnect, conflict prevention and contribution-request attribution are implemented locally. |
| User profiles and student verification | In Progress | Basic profile table exists; profile workflows and confirmed SVIT domain are missing. |
| Backend-enforced RBAC | In Progress | Database permission checks require AAL2, support individual grant/deny overrides and protect profile/membership reads; core RLS tests pass in CI, while role-management workflows remain. |
| Membership lifecycle | In Progress | Membership, invitation, leadership and history schema is present; invitation, approval, renewal, suspension and alumni workflows remain. |
| MFA for privileged accounts | In Progress | Administration routes require MFA for privileged accounts; TOTP enrollment/challenge UI and database AAL2 enforcement are implemented and covered by CI; hosted configuration remains unverified. |
| Audit logging and notifications | In Progress | Membership, leadership, permission and GitHub-account audit triggers are present; GitHub account replacement writes a notification record. The notification center and other delivery/review workflows remain. |
| Administration foundation | In Progress | Project catalog create/edit/archive and project proposal review are gated by the project-management permission; user, membership, event and other administration workflows remain. |

## Later phases

| Phase | Status | Notes |
|---|---|---|
| Phase 2 — Open-source ecosystem | In Progress | Public catalog, RLS, search, project administration and proposal submission/review/approval are implemented; proposal migrations and 25 pgTAP assertions pass in GitHub Actions. Signed, idempotent GitHub repository, issue, pull-request, review and merge webhook synchronization is implemented, with 15 repository-sync and 23 activity-sync pgTAP assertions passing in CI. Contribution issue discovery and assignment requests are merged; verified GitHub account linking now associates new requests with the linked stable account record. Scheduled incremental/full reconciliation, bounded GitHub API retries, sync health, and webhook failure tracking pass local app checks and the complete 182-assertion pgTAP suite. Notification-center delivery, project-member management, and task boards remain. |
| Phase 3 — Club operations | Not Started | Events, manual attendance, certificates, recruitment, alumni, announcements and CMS. |
| Phase 4 — Community and partnerships | Not Started | Discussions/moderation, sponsor management and advanced analytics. |
| Phase 5 — Production hardening | Not Started | Security/RLS, accessibility, performance, monitoring, backups and recovery validation. |

## Ownership decision

The user explicitly requested a new public repository under the personal account `Hiteshsai007`. This differs from the PRD principle that production infrastructure be club-owned. Treat the personal repository as a development destination only; before production, transfer ownership or establish club-controlled infrastructure and access.

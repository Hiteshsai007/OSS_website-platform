# PRD Implementation Status

Statuses reflect verified repository work only. A route shell does not mean its underlying workflow is implemented.

## Phase 0 — Repository audit and foundation

| Requirement | Status | Evidence / remaining work |
|---|---|---|
| Repository audit and architecture baseline | Tested | Existing repository governance/docs reviewed; Next.js App Router scaffold established. |
| Development/staging/production configuration | Blocked | Only local Supabase public configuration is available; club-owned environments and secrets remain to be configured. |
| Environment template and validation | In Progress | `.env.example` includes Supabase, GitHub App installation/webhook, cron-secret, and membership invitation email settings; hosted values remain to be configured. |
| Supabase migrations and RLS foundation | In Progress | Identity, membership, project catalog and project-management migrations pass GitHub Actions pgTAP checks; additional domain schemas and hosted configuration remain. |
| Design system | In Progress | Dark-first tokens, responsive navigation and a persisted dark/light theme toggle exist; full component system and WCAG validation remain. |
| Lint, type-check, tests and CI | Tested | `pnpm lint`, `pnpm type-check`, `pnpm test` and `pnpm build` pass; repository shell gate could not run because WSL failed to mount. |
| Deployment workflow | Not Started | Vercel ownership/configuration and environment-specific deployment checks remain. |

## Phase 1 — Core platform foundation

| Requirement | Status | Evidence / remaining work |
|---|---|---|
| Public website routes | In Progress | The homepage features published projects, recent public GitHub activity and upcoming events alongside configurable announcements, about, team, leaderboard, sponsor and achievement sections; its permission-gated CMS supports editable copy/links, section order/visibility, accessible hero imagery, private previews, immutable revisions, drafts, publishing and scheduled publication. The team directory now displays only active leadership assignments whose profiles opt into public visibility. Event listing, details, verified-email registration, capacity and waitlists are backed by event data. The projects directory presents an editorial index with synced GitHub statistics; project details include opt-in public lead/maintainer profiles and URL-addressable open issue and pull-request lists backed by public GitHub work-item sync. The contribution page provides sticky URL-based filters, responsive issue cards, pagination, onboarding guidance and verified-user request access. The contact form stores private, rate-limited inquiries and sends Resend notifications. Unpublished events, roster, sponsor, achievement and contact details are not fabricated. Event review and verified public organization details remain. |
| Email/password authentication | In Progress | Sign-up/sign-in, confirmation resend, password recovery/update and server-side verified-email guards are implemented; hosted email delivery and auth settings remain unverified. |
| Google and GitHub OAuth | In Progress | OAuth sign-in remains dependent on hosted provider configuration; GitHub account linking, verified identity sync, disconnect/reconnect, conflict prevention and contribution-request attribution are implemented locally. |
| User profiles and student verification | In Progress | Self-service editing for name, bio, skills, HTTPS links, visibility and leaderboard opt-out is implemented with verified-user checks and database RLS. Student verification awaits confirmation of the official SVIT email domain; profile pictures remain. |
| Backend-enforced RBAC | In Progress | Database permission checks require AAL2, support individual grant/deny overrides and protect profile/membership reads; core RLS tests pass in CI, while role-management workflows remain. |
| Membership lifecycle | In Progress | Invitation creation/delivery, verified-email acceptance, administrator approval/decline, explicit membership expiry, status history and in-app notices are implemented and covered by pgTAP. Configurable grace periods, renewal requests/review, audited suspension/revocation/alumni changes, expiry reminders and grace-expiry processing are implemented with in-app notices and 50 focused pgTAP assertions; club policy and scheduler configuration remain. |
| MFA for privileged accounts | In Progress | Administration routes require MFA for privileged accounts; TOTP enrollment/challenge UI and database AAL2 enforcement are implemented and covered by CI; hosted configuration remains unverified. |
| Audit logging and notifications | In Progress | Membership, invitation, leadership, permission and GitHub-account audit records are present; membership acceptance and review write in-app notices, and invitation email delivery uses Resend. The member notification center supports read state and per-category email/in-app preferences; other delivery workflows remain. |
| Administration foundation | In Progress | Project catalog create/edit/archive and project proposal review are gated by the project-management permission; membership invitation/request review, event creation/edit/publication, manual registration approval/rejection with waitlist promotion, attendance, a restricted contact inquiry inbox and homepage content management are implemented with their respective permissions. User and other administration workflows remain. |

## Later phases

| Phase | Status | Notes |
|---|---|---|
| Phase 2 — Open-source ecosystem | In Progress | Public catalog, RLS, search, project administration and proposal submission/review/approval are implemented; proposal migrations and 25 pgTAP assertions pass in GitHub Actions. Signed, idempotent GitHub repository, issue, pull-request, review and merge webhook synchronization is implemented, with 15 repository-sync and 23 activity-sync pgTAP assertions passing in CI. Project and contribution discovery use synced repository/issue data with filterable, paginated browsing and verified-user request access. The signed-in My Projects dashboard lists active memberships under RLS. AAL2 project managers can add verified users with public profiles, change team roles and revoke membership; task assignment is cleared when access is removed. Project leads and managers can create tasks, assign active members, set priority/deadline/labels, and move cards through the Kanban workflow; assignees can update status, members can comment, status history is retained, and assignment/comment notifications respect in-app preferences. Project discussions provide member-only channels, safe Markdown with links/code, teammate mentions, edit history and preference-aware in-app notifications; archived projects are read-only. Project leads can draft and submit guides for AAL2 core-team review, with published content inheriting project visibility and review feedback restricted to leads/reviewers. Advanced notification delivery and sprint/dependency management remain. Verified GitHub account linking associates new requests with the linked stable account record. Scheduled incremental/full reconciliation, bounded GitHub API retries, sync health and webhook failure tracking remain verified; all 449 pgTAP assertions pass locally. |
| Phase 3 — Club operations | In Progress | Event publishing/registration, organizer approval and rejection, waitlist promotion, attendance, and homepage content management are implemented. Certificates, recruitment, alumni and announcement management remain. |
| Phase 4 — Community and partnerships | In Progress | Project team discussions are implemented; public forums/moderation, sponsor management and advanced analytics remain. |
| Phase 5 — Production hardening | Not Started | Security/RLS, accessibility, performance, monitoring, backups and recovery validation. |

## Ownership decision

The user explicitly requested a new public repository under the personal account `Hiteshsai007`. This differs from the PRD principle that production infrastructure be club-owned. Treat the personal repository as a development destination only; before production, transfer ownership or establish club-controlled infrastructure and access.

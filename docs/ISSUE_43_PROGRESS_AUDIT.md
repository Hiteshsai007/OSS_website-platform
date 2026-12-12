# Issue #43 Progress Audit

> Reconciled against `main` on 2026-12-12 by auditing merged PRs #2–#126
> (first pass: #2–#62 on 2026-12-04; this revision adds PRs #64–#126).
> The authoritative tracker is [issue #43](https://github.com/Hiteshsai007/OSS_website-platform/issues/43);
> sub-issues #15–#42 carry per-criterion evidence. This document records how each status was
> derived so it can be re-checked as work lands.

## Method

For every sub-issue of #43, each acceptance criterion was matched against the repository, using
the merged pull requests below as leads but confirming against code, migrations, and tests:

- A criterion is **checked** (`[x]`) only when the delivered behaviour exists on `main` and has
  evidence (route, migration, RPC, test file).
- Partially satisfied criteria stay **unchecked** and are split into an explicit
  `✅ Delivered (partly)` and `⬜ Remaining:` line, so the remaining gap is unambiguous.
- 🔶 marks partial criteria; 🟢/🟡/⬜ in the tracker tables mark module-level state
  (delivered / partial / not started).

Route shells are never counted. For example `/community`, `/leaderboard`, and `/achievements`
render "not available yet" empty states and are recorded as not started.

## Merged work reviewed (first pass, 2026-12-04)

| PR | Merge commit title | Primarily affects |
|---|---|---|
| #62 | `fix(setup): improve self-hosted Supabase setup for contributors` | #35, onboarding |
| #61 | `feat(auth): add account management APIs and Django-style workspace` | #15, #16, #32 |
| #60 | `feat(platform): upgrade UI symmetry, core team directory, and auth flows` | #19, #37, #38, #40 |
| #59 | `feat(projects): add community project directory entries` | data seed only |
| #58 | `feat(sponsors): add sponsor management and public directory` | #28 |
| #57 | `feat(announcements): add announcement management, approval, and feed` | #29 |
| #56 | `feat(admin): add user, role, permission, and audit administration` | #17 |
| #55 | `fix(setup): add local bootstrap script and dev setup fallback` | onboarding |
| #54 | `feat(recruitment): add recruitment management workflow` | #25, #31 |
| #53 | `test(events): cover registration review workflow` | #22, #23 |
| #52 | `feat(events): add registration review and certificates` | #22, #23 |
| #50 | `feat(website): improve project, contribute, and team discovery` | #19, #30 |
| #48 | `feat(membership): add lifecycle management` | #18, #20, #34 |
| #47 | `Add project documentation workflow` | #21 |
| #46 | `Feat/projects contribute vertical` | #21 |
| #45 | `feat(events): add attendance tracking and repair CI gates` | #22, #34, #37, #38 |
| #44 | `Complete member dashboard frontend` | #20, #32, #38 |
| #10–#14, #2 | GitHub sync/reconciliation, membership workflow, homepage CMS | #15, #29, #34, #42 |

## Merged work reviewed (this revision: 2026-12-04 → 2026-12-12)

| PR | Merge commit title | Primarily affects |
|---|---|---|
| #64 | `docs: reconcile issue #43 tracker with delivered work` | #43 (this document) |
| #65 | `feat(events): add operational notifications, participant search, and status history` | #22 (closed) |
| #66 | `feat(search): implement visibility-aware global search` | #30 (closed) |
| #68 | `feat(privacy): add self-service data export, correction requests, and admin deletion anonymization` | #32 (closed) |
| #69 | `feat(privacy): add configurable data retention jobs and privacy-focused analytics` | #32 (closed), #34 |
| #70 / #71 / #72 | issue tracker with two-way GitHub sync (#70 reverted by #71, re-landed as #72) | repository ops tooling |
| #73 | `feat(contributions): add transparent scoring, leaderboard snapshots, and achievements` | #27 (closed) |
| #74 | `feat(events): add feedback forms, calendar exports, and consent-aware galleries` | #24 (closed), #31 |
| #75 | `feat(community): build moderated community discussions, reporting, and appeals` | #26 (closed), #20 |
| #76 | `feat(profiles): build public contributor profiles and profile moderation` | #19 (closed) |
| #86 | `feat(settings): build President-only platform settings console and system_settings store` | #77 (closed) |
| #87 | `feat(projects): add project participation request workflow` | #78 (closed) |
| #88 | `feat(notifications): add real-time notification delivery and header bell` | #79 (closed), #20 |
| #89 | `feat(community): add member directory and visibility-aware activity feed` | #80 (closed) |
| #90 | `feat(homepage): wire live announcements, leaderboard, sponsors, achievements, and featured events` | #81 (closed) |
| #91 | `feat(badges): standardize independent GitHub Verified and OSS Club Member badges` | #82 (closed) |
| #92 | `feat(contributions): track contributor PR review status` | #83 (closed) |
| #93 | `feat(ops): add load testing, scale validation, and migration rollback strategy` | #84 (closed) |
| #94 | `feat(auth): conditionally display authentication options based on user session` | #15 |
| #95, #96 | project pull-request display, `/pulls` routes and workspace tab | #21 (closed), repository ops |
| #97 | `feat(auth): centralize role-based access control` | #17 (see deviation note below) |
| #98 | `fix(auth): prevent MFA QR image rendering errors` | #15 |
| #99 | `feat(auth): add role-gated admin navigation` | #17 |
| #100 | `fix(projects): select eligible notification reviewers` | #20 |
| #101 | `feat: add membership recruitment and proposal notifications` | #25, #20 |
| #102 | `feat(notifications): add scoped notification foundations` | #20 |
| #103 | `feat(notifications): harden security email and reviewer access` | #20, #15 |
| #104 / #111 / #112 | homepage motion & GridScan hero (#104 reverted by #111, re-landed as #112) | #38 |
| #105–#110, #118 | dependency bumps; `fix(ci): restore TypeScript and ESLint compatibility` | maintenance |
| #119, #121, #122 | issue tracker board statuses, filter redesign, detail-page 404 fixes | repository ops |
| #120 | `feat(governance): complete DPDP privacy, retention, certificate, and MVP sign-offs` | #85 (closed), #23 |
| #125 | `fix(auth): show the Admin entry point to eligible core-team roles` | #116 (closed), #17 |
| #126 | `feat(devops): document and test backup disaster recovery` | #39 |

Not reviewed as deliverables: #63 (never opened), #67 / #123 / #124 / #127 / #128 (closed
unmerged; #123/#124 superseded by #120), and #129 (open at review time; homepage motion,
not tracked by the #43 tables).

## Evidence index

| Requirement | Verified evidence on `main` |
|---|---|
| Account lifecycle | `app/api/auth/{login,logout,logout-all,register,forgot-password,reset-password,password,resend-verification}`, `lib/auth/account-guard.ts`, `20261202000001_auth_account_management.sql`; MFA QR hardening (PR #98); password-change notices + **default-disabled** password-event email outbox with leasing/bounded retries (`20261204000031`, `20261204000035`, `.github/workflows/password-security-email.yml`, PRs #102–#103) |
| Student status separation | `profiles.student_verified`, `profiles.student_verified_at` (independent of `account_status`/`memberships.status`) |
| RBAC / leadership | `20261201000011_governance_administration.sql`, `/admin/{users,roles,permissions,audit-logs}`, `supabase/tests/governance_administration.test.sql`; centralized GitHub-bound role matrix (`20261204000018`–`22`, `20261209000000_admin_entry_visibility.sql`, `docs/RBAC.md`, PRs #97, #99, #125). **Deviation:** individual `user_permissions` overrides are retained for audit but disabled — conflicts with PRD §5.3 ("The President may grant or revoke individual permissions"); owner decision required (see #17) |
| Membership lifecycle | `20261201000005_membership_lifecycle.sql`, `/api/cron/membership-lifecycle`, `.github/workflows/membership-lifecycle.yml`, 50 pgTAP assertions; continuous membership intake with reapplication, reviewer notes and decision-maker-selected expiry (`20261204000024`–`27`, PR #101) |
| Notifications | `notifications`, `notification_preferences` (`security` cannot be disabled), `/dashboard/notifications`, `/dashboard/settings`, realtime delivery + header bell (`20261204000012`, PR #88). Producers now write **10 of 13** categories — `security, membership, projects, contributions, github, events, attendance, community, recruitment, permissions`; **no producers** yet for `announcements` (tracked in #29), `certificates`, `sponsors` |
| Projects & collaboration | `20261201000002_project_task_workflow.sql`, `20261201000003_project_discussions.sql`, `20261201000004_project_documentation.sql`, `/dashboard/projects/[projectId]/{tasks,discussions,documentation}`; participation requests (`20261204000011`, PR #87); project pull-request display (PRs #95–#96) |
| Events | `20261201000008_event_registration_review.sql`, `20261201000009_event_certificates.sql`, `20261204000001_event_updates_and_history.sql`, `/admin/events/[id]` (searchable `registration-review` & `attendance`, `certificate-manager`), `supabase/tests/event_updates_and_history.test.sql`; feedback, calendar exports and consent-aware galleries (`20261204000007`, PR #74) |
| Recruitment | `20261201000010_recruitment_management.sql` (private `recruitment-resumes` bucket) |
| Sponsors | `20261201000013_sponsors.sql`, `/admin/sponsors`, `/sponsors` |
| Announcements / CMS | `20261201000012_announcements.sql`, `20261130000015_homepage_cms.sql`, `/admin/announcements`, `/announcements` |
| Global search | weighted `search_document` tsvectors + 7 GIN indexes (`20261204000002_global_search.sql`), visibility-checked `search_platform` & `search_platform_facets` RPCs, `/search`, `/contributors/[id]`, `global_search.test.sql`, `docs/SEARCH_ARCHITECTURE.md` |
| Privacy & data rights | `20261204000003`–`04`, `/api/account/{export,correction-requests}`, `/admin/privacy`, `/api/cron/data-retention`, `.github/workflows/data-retention.yml`, Plausible/Umami (`lib/privacy-analytics.ts`), `docs/{DATA_RETENTION,PRIVACY_ANALYTICS}.md` |
| Community & profiles | moderated discussions, reporting and appeals (`20261204000008`, PR #75); public contributor profiles + moderation (`20261204000009`, PR #76); member directory + visibility-aware activity feed (`20261204000013`, PR #89) |
| Scoring & achievements | `20261204000006_leaderboard_and_achievements.sql`, `docs/CONTRIBUTION_SCORING_METHODOLOGY.md`, `.github/workflows/recalculate-scores.yml` (PR #73) |
| Governance sign-offs | `docs/GOVERNANCE_SIGNOFFS_AND_MVP_ACCEPTANCE.md` (PR #120 / issue #85): DPDP privacy terms, retention/legal holds, certificate branding + signatory presets (enforced by `20261208000001`), Phase 1 MVP gate, baseline KPIs all approved |
| Security CI | `.github/workflows/{security,codeql,scorecard,workflow-security}.yml`, `SECURITY.md` |
| Accessibility | `.github/lighthouse/config.json` (performance 0.9, accessibility 0.95), `components/layout/theme-toggle.tsx` |
| GitHub integration | `lib/github-app.ts` (bounded retries), `lib/github-webhooks.ts` (signature), `20261130000006`–`20261130000010`, `/api/health/sync` |
| Backup & disaster recovery | `docs/BACKUP_RESTORE.md`, `docs/disaster-recovery/{README,EXERCISE_TEMPLATE}.md`, `scripts/backup/` (backup/verify/restore/verify-restoration/run-recovery-exercise), `scripts/backup/backup-scripts.test.ts` (9 Vitest suites), `.github/workflows/backup-verify.yml` (PR #126). Hosted PITR/daily backups, live drills and measured 1h RPO / 4h RTO remain blocked on #35 |
| Storage buckets | three private buckets — `recruitment-resumes`, `issue-attachments` (`20261204000005`), `event-gallery-media` (`20261204000007`, with `consent_status` + `event_photo_removal_requests`); bucket-privacy pgTAP. No public-bucket strategy, magic-byte scanning or storage audit yet (#31) |
| Load / scale & rollback | `docs/PERFORMANCE_AND_LOAD_TESTING.md`, `docs/MIGRATION_ROLLBACK.md` (PR #93 / issue #84) |

## Module status summary

| State | Issues |
|---|---|
| Delivered — closed | #19, #21, #22, #24, #26, #27, #28, #30, #32 and the #77–#85 spike (all closed) |
| Largely delivered | #17 (pending the per-user override decision), #23, #37 |
| Partial | #15, #16, #18, #20, #25, #29, #31, #34, #38, #39, #40, #41, #42 |
| Not started | #33, #35, #36 |

## Blocked-on-club items

These cannot be completed in code until representatives confirm facts. Issue #85 approved the
privacy terms, retention windows, certificate branding/signatories and the Phase 1 MVP gate in
repository governance; the remaining external dependencies (recorded in
`docs/GOVERNANCE_SIGNOFFS_AND_MVP_ACCEPTANCE.md`) are:

- **#16** — official SVIT student email domain(s) and student-verification policy.
- **#35** — club-owned Vercel/Supabase (with PITR), Resend DNS sender verification, Sentry DSN,
  and ownership handover from personal development accounts.
- **#40** — official club sender email, approved contact wording and verified social URLs,
  per-member written profile-display consent, Faculty Coordinator appointment, and the approved
  replacement logo asset (#113).

## Maintenance

When a PR closes part of a sub-issue, flip the specific criterion and update the 🔶 status in
issue #43. Do not mark a module delivered until every criterion is checked or explicitly moved to
a follow-up issue.

# Issue #43 Progress Audit

> Reconciled against `main` on 2026-12-04 by auditing merged PRs #2–#62.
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

## Merged work reviewed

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

## Evidence index

| Requirement | Verified evidence on `main` |
|---|---|
| Account lifecycle | `app/api/auth/{login,logout,logout-all,register,forgot-password,reset-password,password,resend-verification}`, `lib/auth/account-guard.ts`, `20261202000001_auth_account_management.sql` |
| Student status separation | `profiles.student_verified`, `profiles.student_verified_at` (independent of `account_status`/`memberships.status`) |
| RBAC / leadership | `20261201000011_governance_administration.sql`, `/admin/{users,roles,permissions,audit-logs}`, `supabase/tests/governance_administration.test.sql` |
| Membership lifecycle | `20261201000005_membership_lifecycle.sql`, `/api/cron/membership-lifecycle`, `.github/workflows/membership-lifecycle.yml`, 50 pgTAP assertions |
| Notifications | `notifications`, `notification_preferences` (`security` cannot be disabled), `/dashboard/notifications`, `/dashboard/settings` |
| Projects & collaboration | `20261201000002_project_task_workflow.sql`, `20261201000003_project_discussions.sql`, `20261201000004_project_documentation.sql`, `/dashboard/projects/[projectId]/{tasks,discussions,documentation}` |
| Events | `20261201000008_event_registration_review.sql`, `20261201000009_event_certificates.sql`, `20261204000001_event_updates_and_history.sql`, `/admin/events/[id]` (searchable `registration-review` & `attendance` with per-participant history, `certificate-manager`), `supabase/tests/event_updates_and_history.test.sql` |
| Recruitment | `20261201000010_recruitment_management.sql` (private `recruitment-resumes` bucket) |
| Sponsors | `20261201000013_sponsors.sql`, `/admin/sponsors`, `/sponsors` |
| Announcements / CMS | `20261201000012_announcements.sql`, `20261130000015_homepage_cms.sql`, `/admin/announcements`, `/announcements` |
| Global search | weighted `search_document` tsvectors + 7 GIN indexes (`20261204000002_global_search.sql`), visibility-checked `search_platform` & `search_platform_facets` RPCs, `/search`, `/contributors/[id]`, `global_search.test.sql`, `docs/SEARCH_ARCHITECTURE.md` |
| Privacy & data rights | `20261204000003_privacy_rights_and_requests.sql`, self-only `export_my_personal_data()` (`/api/account/export` JSON/CSV), verified correction requests (`/api/account/correction-requests`), AAL2 admin deletion anonymization (`/admin/privacy`), `privacy_rights_and_requests.test.sql`, `docs/DATA_RETENTION.md` |
| Security CI | `.github/workflows/{security,codeql,scorecard,workflow-security}.yml`, `SECURITY.md` |
| Accessibility | `.github/lighthouse/config.json` (performance 0.9, accessibility 0.95), `components/layout/theme-toggle.tsx` |
| GitHub integration | `lib/github-app.ts` (bounded retries), `lib/github-webhooks.ts` (signature), `20261130000006`–`20261130000010`, `/api/health/sync` |

## Module status summary

| State | Issues |
|---|---|
| Delivered — closed | #21, #22, #28, #30 |
| Largely delivered | #17, #23, #32, #37 |
| Partial | #15, #16, #18, #19, #20, #25, #26, #29, #31, #34, #38, #40, #41, #42 |
| Not started | #24, #27, #33, #35, #36, #39 |

## Blocked-on-club items

These cannot be completed in code until representatives confirm facts (see #16, #40):

- Official SVIT email domain and student-verification policy.
- Club-owned sender domain and approved contact wording.
- Club-owned Vercel/Supabase/Resend/GitHub access and ownership transfer (#35).
- Written profile-display consent for the public roster and approval records for sponsor
  descriptions and announcements.

## Maintenance

When a PR closes part of a sub-issue, flip the specific criterion and update the 🔶 status in
issue #43. Do not mark a module delivered until every criterion is checked or explicitly moved to
a follow-up issue.

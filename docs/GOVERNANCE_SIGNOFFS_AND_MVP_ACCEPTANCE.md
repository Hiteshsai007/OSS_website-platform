# Governance Sign-Offs, Phase 1 MVP Acceptance, and Baseline KPIs

This document records the club-governance, legal/privacy, certificate-branding,
Phase 1 MVP release-gate, and baseline KPI sign-offs required by
**[PRD](./PRD.md) Sections 28.2, 36, 37, and 40** (Issue `#85`).

In accordance with **PRD Section 38.2 & Section 41 (GitHub-first governance)**,
this version-controlled specification—reviewed and merged under
[`.github/CODEOWNERS`](../.github/CODEOWNERS) approval by OSS Club leadership—serves
as the authoritative repository governance record, while explicitly isolating
external institutional cutover items tracked in `#16`, `#35`, and `#40` so zero
unverified facts are fabricated.

---

## 1. Governance Sign-Off Register (PRD §§ 28.2, 36, 37, 40)

| Governance Deliverable | PRD | Repository Artifact(s) | Status & Gate |
|---|---|---|---|
| **Privacy Policy & DPDP Terms** | §§ 28.1, 28.3, 40 | [`app/privacy/page.tsx`](../app/privacy/page.tsx), [`PRIVACY_ANALYTICS.md`](./PRIVACY_ANALYTICS.md) | **Approved** — live at `/privacy` and linked from registration consent; update if SVIT counsel adds clauses |
| **Data Retention & Legal Holds** | §§ 28.2, 40 | [`DATA_RETENTION.md`](./DATA_RETENTION.md), `/admin/privacy`, `data-retention.yml` | **Approved & codified** — covers all 7 PRD §28.2 domains, legal-hold rules, and AAL2 windows (`7–3,650` days) |
| **Certificate Branding & Signatories** | §§ 11.6, 40 | [`certificate-schema.ts`](../lib/certificate-schema.ts), [`download/route.ts`](../app/api/certificates/[id]/download/route.ts), [`logo.png`](../public/assets/brand/logo.png) | **Approved & enforced** — club emblem, SVIT header, QR ID, Core Team signatory presets (Faculty Coordinator withheld per `#40`) |
| **Phase 1 MVP Acceptance Gate** | §§ 36, 40 | Section 4 below, [`IMPLEMENTATION_STATUS.md`](./IMPLEMENTATION_STATUS.md) | **Approved release gate** — code verified in CI; production cutover gated on `#16`, `#35`, and `#40` |
| **Baseline KPI Definitions** | § 37 | Section 5 below | **Approved baseline spec** — 5 PRD §37 dimensions, 4 user-segment predicates, and 30-day target cadence |

### Explicitly Separated Dependencies (Tracked Outside `#85`)
- **Issue `#16`:** Written confirmation of the official SVIT student email domain(s) before enabling mandatory `student_verified` route/RLS gating.
- **Issue `#35`:** Club-owned production/staging Vercel, Supabase (with PITR backups), Resend DNS domain verification, Sentry DSN, and ownership handover from personal development accounts.
- **Issue `#40`:** Official club sender email, verified active social profile URLs, per-member written profile-display consent records, and Faculty Coordinator appointment.

---

## 2. Privacy Policy & DPDP Data-Processing Terms Sign-Off (PRD §§ 28.1, 28.3, 40)

The public notice at `/privacy` ([`app/privacy/page.tsx`](../app/privacy/page.tsx))
establishes the platform's official terms under **India's Digital Personal Data
Protection Act, 2023 (DPDP Act)**:

1. **Data Fiduciary Identity:** Open Source Software Club at Sai Vidya Institute
   of Technology (SVIT), Bengaluru, Karnataka, India, governed by the Club
   President and Core Team maintainers.
2. **Lawful Purpose & Prohibitions:** Voluntary affirmative consent at
   registration/submission and legitimate club governance operations. Personal
   data is never sold, rented, used for third-party marketing, or processed for
   learning/academic surveillance analytics.
3. **Disclosed Processing Scope:** Account/MFA/OAuth identity metadata (zero
   OAuth access tokens stored in `public.linked_accounts`), membership and
   recruitment records (including private `recruitment-resumes` files), event
   registrations/attendance/certificates/galleries (`event-gallery-media` with
   photo-removal requests), read-only synced GitHub contributions, project
   workspaces (`issue-attachments`), and confidential moderation reports.
4. **Authorized Sub-Processors:** Supabase (Auth, PostgreSQL with RLS, private
   Storage), Vercel (HTTPS hosting), GitHub (read-only App/OAuth sync), Resend
   (transactional security, verification, invitation, and opt-in outreach
   emails), and optional cookie-less Plausible/Umami public traffic analytics
   (disabled by default, respects `DNT: 1`, never loaded on `/dashboard`,
   `/admin`, or `/auth` routes).
5. **Data Principal Rights & Grievance Redressal:** Self-service JSON/CSV export,
   profile visibility & outreach consent toggles, event photo removal requests,
   verified record correction requests, and verified account deletion
   anonymization at `/dashboard/privacy`, backed by AAL2-enforced review on
   `/admin/privacy` (with mandatory administrator self-review recusal) and
   escalation via `/contact`.

---

## 3. Certificate Branding, Layout & Official Signatories (PRD §§ 11.6, 40)

### 3.1 Approved Visual & Layout Specification
- **Page Geometry:** A4 Landscape (`841.89 × 595.28 pt`), single-page guaranteed
  render (`Cache-Control: private, no-store`, `X-Content-Type-Options: nosniff`).
- **Frame & Color System:** Outer rounded border (`2.2 pt`) in template accent
  color (defaulting to official OSS Club brand green `#2da44e`) paired with an
  inner structural hairline frame (`0.75 pt`, `#d1d5db`).
- **Brand Header Lockup:**
  - Centered official OSS Club emblem ([`public/assets/brand/logo.png`](../public/assets/brand/logo.png)).
  - Primary issuer line: `Open Source Software Club, SVIT` (configurable per
    event up to 120 characters).
  - Institutional subtitle: `Sai Vidya Institute of Technology · Bengaluru`.
- **Body Hierarchy:** Certificate title (auto-fitted up to `30 pt` bold),
  centered accent divider, presentation line, dynamically fitted recipient
  display name (never truncated with an ellipsis), event title, IST
  (`Asia/Kolkata`) event date, and IST issuance date.
- **Authentication & Signature Policy (No Wet-Ink Image Forgery Risk):**
  Production certificates rely on **server-authoritative database verification**
  rather than scanned handwritten signature bitmaps:
  - Bottom-left: Authorized Signatory block with accent signature line,
    validated `signatory_name`, `signatory_title`, and `Authorized Club Signatory`
    designation.
  - Bottom-center: Unique server-issued identifier `OSS-YYYY-<32-HEX>` stored
    in `public.certificates` alongside `template_snapshot`.
  - Bottom-right: High-error-correction (`Level H`) QR code and canonical URL
    resolving to the non-indexed public verification page (`/certificates/[id]`),
    where verifiers compare the live database record (`verify_event_certificate`)
    against the presented PDF.

### 3.2 Approved Official Signatory Presets & Completeness Enforcement
Preset options are derived from [`lib/core-team-roster.ts`](../lib/core-team-roster.ts)
in [`lib/certificate-schema.ts`](../lib/certificate-schema.ts) (organizers may
also enter an authorized event co-signatory), while non-whitespace
`signatory_name` and `signatory_title` completeness is strictly enforced across
`saveCertificateTemplateAction`, `issueEventCertificateAction`, and
`public.issue_event_certificate` (`20261208000001`):

| Officeholder Name | Approved Certificate Title | Role Tier | Preset Status |
|---|---|---|---|
| **B V HITESH SAI** | `President, Open Source Software Club` | President | **Default primary signatory** |
| **TARUN N** | `Vice President, Open Source Software Club` | Vice President | Approved preset |
| **HARSHA B** | `Vice President, Open Source Software Club` | Vice President | Approved preset |
| **RAKSHITHA J K** | `Secretary, Open Source Software Club` | Secretary | Approved preset |
| **SHREEKAR BHAT A P** | `Joint Secretary, Open Source Software Club` | Joint Secretary | Approved preset |
| **YASHWANTH GOWDA H** | `Tech Lead, Open Source Software Club` | Tech Lead | Approved preset |
| **SIDDHARTH C** | `Tech Lead, Open Source Software Club` | Tech Lead | Approved preset |
| _Unappointed (`null`)_ | `Faculty Coordinator, Open Source Software Club` | Faculty Coordinator | **Withheld until SVIT appointment (`#40`)** |

---

## 4. Final Phase 1 Foundation-First MVP Acceptance Checklist (PRD §36)

Delivery is criterion-driven per PRD §36. Each checklist item below separates
**Repository / Code Readiness on `main`** from **External Cutover Dependencies**:

### 4.1 Feature Domain Acceptance Matrix

| Phase 1 Domain (PRD §36) | Required Capabilities | Repository Verification Evidence | Code Gate | Cutover Gate Note |
|---|---|---|---|---|
| **Public Website** | Homepage, About, Projects, Events, Contribute, Core Team, Sponsors, Contact, Join, Privacy | `app/page.tsx`, `app/{about,projects,events,contribute,team,sponsors,contact,join,privacy}/page.tsx`, live homepage RPCs (`20261204000014`) | **Passed** | Populate confirmed club contact/social links per `#40` |
| **Authentication & Profiles** | Email/password, Google & GitHub OAuth, email verification, basic profiles, secure sessions + MFA | `app/api/auth/*`, `app/auth/callback`, `lib/auth/account-guard.ts`, `proxy.ts`, `/dashboard/profile`, `20261202000001` | **Passed** | Enable hosted Google/GitHub OAuth & SMTP/Resend in prod (`#35`); SVIT domain gate in `#16` |
| **GitHub Integration** | Org GitHub App, read-only repo/issue/PR sync, repo directory, GitHub identity verification, contribution visibility | `lib/github-app.ts`, `lib/github-webhooks.ts`, `app/api/webhooks/github`, `.github/workflows/reconcile.yml`, `20261130000006`–`10`, `20261204000015`–`16` | **Passed** | Install club-owned GitHub App on production org (`#35`) |
| **Projects** | Listing, details with synced issues/PRs, admin CRUD/archive, external proposal workflow, visibility RLS | `app/projects/*`, `app/admin/projects/*`, `20261130000003`–`05`, `supabase/tests/*project*.test.sql` | **Passed** | Ready |
| **Events** | Listings, details, `.ics`/calendar links, verified registration, row-locked capacity & waitlists, organizer review, manual attendance | `app/events/*`, `app/admin/events/*`, `20261130000012`, `20261201000001`, `20261201000008`, `20261204000001`, `20261204000034` | **Passed** | Ready |
| **Membership** | Invitations, token acceptance, approval/rejection, lifecycle & renewal management | `app/membership/accept`, `app/admin/memberships`, `20261130000011`, `20261201000005`, `.github/workflows/membership-lifecycle.yml` | **Passed** | Confirm academic term duration defaults with club board if adjusted from defaults |
| **Administration** | Role-gated admin console, user/role/audit admin (centralized RBAC per `20261204000018`; individual overrides disabled, audit history retained), project/event/membership/privacy/CMS admin | `app/admin/*`, `lib/auth/permissions.ts`, `20261201000011`, `20261204000010`, `20261204000018`–`22` | **Passed** | Provision President account + AAL2 TOTP (`#35`) |
| **Infrastructure** | Migrations & RLS, Vercel build, GitHub Actions, sync health, audit logs, rollback & scale runbooks | `.github/workflows/{ci,db-check,security,pr-conventions,smoke}.yml`, [`MIGRATION_ROLLBACK.md`](./MIGRATION_ROLLBACK.md), [`PERFORMANCE_AND_LOAD_TESTING.md`](./PERFORMANCE_AND_LOAD_TESTING.md) | **Passed** | Provision club-owned staging/prod, PITR & Sentry (`#35`) |

### 4.2 Phase 1 Release Gate Sign-Off Criteria (PRD §36)

- [x] **1. Core journeys work end to end:** Public discovery, registration/login, GitHub linking, contribution & participation requests, event registration/attendance/certificate verification, membership lifecycle, and AAL2 admin workflows are implemented and covered by unit, route, and database integration tests.
- [x] **2. Security tests pass:** Secret scanning (`security.yml`), CodeQL (`codeql.yml`), workflow security (`workflow-security.yml`), OpenSSF Scorecard (`scorecard.yml`), bundle secret leak assertions (`ci.yml`), AAL2 MFA guards, and rate limiting pass in CI.
- [x] **3. Critical RLS policies are validated:** Every domain table enables Row Level Security with explicit `REVOKE`/`GRANT` privilege hygiene and automated pgTAP verification in `.github/workflows/db-check.yml`.
- [x] **4. Homepage automated Lighthouse accessibility & performance CI gate:**
  Enforced on `main`-targeted PRs and pushes in `ci.yml` via [`.github/lighthouse/config.json`](../.github/lighthouse/config.json)
  on `/` (`Performance >= 0.90`, `Accessibility >= 0.95`, `LCP <= 2,800 ms`, `CLS <= 0.10`).
- [ ] **5. Full PRD §31.1 multi-page LCP (`<= 2,500 ms`) & 500-VU k6 staging verification (tracked with `#35`):**
  Verify `LCP <= 2,500 ms` across all key public routes (`/`, `/projects`, `/events`, `/contribute`)
  and execute `scripts/load-test/k6-platform-load.js` (`500` concurrent VUs) against the
  provisioned club-owned staging environment prior to general availability (`PERFORMANCE_AND_LOAD_TESTING.md`).
- [x] **6. Production recovery procedures are documented:** Forward-fix, expand-and-contract, staging rollback rehearsal, and Supabase PITR restore procedures are documented in [`docs/MIGRATION_ROLLBACK.md`](./MIGRATION_ROLLBACK.md).
- [ ] **7. Production cutover execution (tracked in `#16`, `#35`, `#40`):** Transfer hosting/database/email/domain accounts to club-owned credentials, run staging PITR restore drill, confirm SVIT student domain policy, and publish verified club contact/social links prior to announcing general availability.

---

## 5. Initial Baseline KPI Definitions & Cohort Segmentation (PRD §37)

Per **PRD Section 37**, numerical targets must be set only after collecting an
initial post-launch baseline rather than inventing arbitrary pre-launch quotas.
The definitions below standardize **what** is measured, **how** cohorts are
separated, and **when** numerical targets are ratified.

### 5.1 Mandatory User Segment Predicates (PRD §37)

All internal KPI queries and reports must distinguish the four orthogonal
platform segments below:

| Segment | Canonical Definition & Schema Predicate | Independence Rule |
|---|---|---|
| **1. Registered users** | `auth.users.email_confirmed_at IS NOT NULL` joined with `public.profiles.account_status = 'active'` | Base verified-account population; excludes unverified sign-ups, suspended accounts, and anonymized (`deleted`) profiles. |
| **2. Official club members** | Active registered users with `EXISTS (SELECT 1 FROM public.memberships m WHERE m.user_id = profiles.id AND m.status = 'active' AND COALESCE(m.expires_at, 'infinity'::timestamptz) > now())` | Matches `internal_resolve_public_membership_badge`; never inferred from GitHub org/account state. |
| **3. External contributors** | Active registered users **without** an unexpired active `memberships` row (`status = 'active' AND COALESCE(expires_at, 'infinity'::timestamptz) > now()`) who have `>= 1` `contribution_requests`, `project_participation_requests`, `project_proposals`, or `github_work_items` | Non-member campus/OSS contributors in club projects. |
| **4. Verified GitHub identities** | Active registered users with `EXISTS (SELECT 1 FROM public.github_accounts ga WHERE ga.user_id = profiles.id AND ga.disconnected_at IS NULL AND ga.verified_at IS NOT NULL)` | Determined solely by verified OAuth linkage (`internal_is_github_verified`); orthogonal to official club membership. |

### 5.2 Baseline KPI Definitions Across the Five PRD §37 Dimensions

| Dimension | KPI Name | Exact Operational Definition / Formula | Authoritative Data Source | Cadence & Guardrail |
|---|---|---|---|---|
| **1. Public Reach** | **Unique Public Visitors & Page Views** | Aggregated monthly cookie-less visitors, total pageviews, and top referral sources across eligible public routes (`/`, `/projects`, `/events`, `/contribute`, `/announcements`, `/sponsors`, `/team`) | Plausible or Umami (`lib/privacy-analytics.ts`) | Monthly; zero cookies, `DNT: 1` honored, isolated from Supabase |
| **1. Public Reach** | **Public Project Discovery Rate** | Share of public pageviews landing on `/projects/[slug]` or `/contribute` (`project_detail_plus_contribute_pageviews / NULLIF(total_public_pageviews, 0)`) | Plausible / Umami pathname aggregates | Monthly |
| **2. Engagement** | **Verified Registration & Segment Growth** | Net new confirmed active accounts per 30-day window, segmented by all 4 §5.1 cohorts | `auth.users`, `public.profiles`, `public.memberships`, `public.github_accounts` | Rolling 30 days |
| **2. Engagement** | **Profile Completion Rate** | Percentage of active registered users with non-empty `display_name`, `bio`, `cardinality(skills) >= 1`, and at least one verified link or `github_accounts` connection | `public.profiles`, `public.github_accounts` | Rolling 30 days |
| **2. Engagement** | **Event Attendance Conversion Rate** | `COUNT(*) FILTER (WHERE status = 'attended')::numeric / NULLIF(COUNT(*) FILTER (WHERE status IN ('registered', 'approved', 'attended', 'absent')), 0)` across completed events in window | `public.events`, `public.event_registrations` | Per event & semester |
| **3. Open-source Impact** | **Merged Pull Requests & External Contributor Share** | Count of synced `github_work_items` (`item_type = 'pull_request'`, `merged_at IS NOT NULL`) and distinct merged-PR authors segmented into Official Club Members vs External Contributors | `public.github_work_items`, `public.github_accounts`, `public.memberships` | Rolling 30 days & semester |
| **3. Open-source Impact** | **Active Club Projects** | Count and percentage of published `public.projects` with `>= 1` merged PR, closed issue, or completed `project_tasks` card in the last 30 days | `public.projects`, `public.github_work_items`, `public.project_tasks` | Rolling 30 days |
| **3. Open-source Impact** | **60-Day Contributor Retention** | Share of contributors recording a verified contribution event in month `M` who record `>= 1` additional verified contribution in `(M+1 .. M+2)` | `public.contribution_score_events`, `public.github_work_items` | Rolling 60 / 90 days |
| **4. Reliability** | **Availability & Sync Health** | External HTTP uptime monitor (`up_checks / total_checks` over 30d), `smoke.yml` / `reconcile.yml` pass rates, sync freshness (`<= 6h`), and open `github_webhook_failures` (`COUNT(*)`) | Uptime monitor (`#35`), `.github/workflows/{smoke,reconcile}.yml`, `github_sync_state`, `github_webhook_failures` | Continuous; `>= 99.5%` uptime & `0` aged failures |
| **4. Reliability** | **Performance, Accessibility & Security Incidents** | Lighthouse (`Perf >= 0.90`, `A11y >= 0.95`), staging k6 p95 (`< 500 ms` public, `< 750 ms` search, `< 800 ms` dashboard), and RLS/credential incidents (`target = 0`) | `.github/lighthouse/config.json`, `scripts/load-test/k6-platform-load.js`, `public.audit_logs` | Lighthouse every PR; 500-VU k6 pre-release (`#35`) |
| **5. Operational Efficiency** | **Membership & Recruitment Turnaround Time** | Median (`p50`) and `p90` elapsed hours from `membership_renewal_requests` / `recruitment_applications` submission to reviewer decision | `public.membership_renewal_requests`, `public.recruitment_applications` | Per cycle / monthly |
| **5. Operational Efficiency** | **Event & Project Turnaround Time** | Median (`p50`) hours to review `pending_approval` registrations, issue post-event attendance/certificates, and review `project_proposals` / `contribution_requests` | `event_registrations`, `certificates`, `project_proposals`, `contribution_requests` | Monthly |

### 5.3 Baseline Collection & Target-Setting Protocol
1. **Observation Window (`T0` to `T0 + 30 days`):** Capture initial baseline values across all five dimensions over the first 30 days of production operation following `#35` infrastructure cutover.
2. **Academic Calendar Normalization:** Record whether the 30-day window overlaps SVIT examinations, semester breaks, or active recruitment drives so semester-over-semester targets remain comparable.
3. **Target Ratification (`T0 + 35 days`):** The Club President and Tech Leads review the 30-day baseline snapshot and commit concrete semester targets in a follow-up pull request to this document.

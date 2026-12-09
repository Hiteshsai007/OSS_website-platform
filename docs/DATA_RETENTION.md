# Data Retention, Personal Data Export, and Account Deletion Policy

This document records the club-approved category-based data retention periods,
legal-hold exceptions, personal data export rules, verified data correction
workflows, and account deletion anonymization controls for the OSS Club Platform
at Sai Vidya Institute of Technology (**PRD Sections 28.1, 28.2, and 40**;
Issue `#85`; see [Governance Sign-Offs & MVP Acceptance](./GOVERNANCE_SIGNOFFS_AND_MVP_ACCEPTANCE.md)).

## 1. Self-Service Personal Data Export

Verified members can download a portable copy of their own personal data from
`/dashboard/privacy` (`GET /api/account/export?format=json|csv`).

### Security & Authorization Controls
- **Strictly self-only:** `public.export_my_personal_data()` accepts **no** user
  identifier argument and always scopes every query to `(select auth.uid())`.
  The API route also rejects any `userId` / `user_id` query parameters with
  `403 FORBIDDEN`.
- **Verified account & MFA guard:** Enforced at both the API layer (`getVerifiedAccountContext`)
  and inside the database RPCs (`export_my_personal_data`, `submit_data_correction_request`):
  requires an authenticated session, confirmed email, AAL2 MFA whenever a verified MFA factor is
  enrolled, and an active/restricted/deletion-pending account (suspended and deleted accounts are
  rejected).
- **Rate limiting & auditability:** Exports are limited to 5 requests per hour
  per user, served with `Cache-Control: no-store, private` and CSV formula
  injection neutralization, and automatically logged in `public.audit_logs`
  under `privacy.data_exported`.

### Exported Categories
- Account identity (`user_id`, email, confirmation & creation timestamps)
- Profile details & preferences (`profiles`, `user_settings`)
- Linked OAuth provider metadata (`linked_accounts`; secrets/tokens are never stored or exported)
- Club membership & status history (`memberships`, `membership_history`)
- Project memberships (`project_members`)
- Contribution requests (`contribution_requests`)
- Event registrations & attendance (`event_registrations`)
- Issued & revoked certificates (`certificates`)
- Notification preferences, outreach consent (`notification_outreach_consent`), and latest 500 permission-scoped notifications (`notification_preferences`, `notifications` per `20261204000032_scoped_notification_privacy_export.sql`)
- Account deletion requests & data correction requests (`account_deletion_requests`, `data_correction_requests`)
- **Achievements:** Included in the export payload structure with `available: false` and `items: []` while the achievements export integration is not yet active (`20261204000003`).

## 2. Verified Data Correction Requests

Members can directly edit standard profile details on `/dashboard/profile`. For
locked or institutional records (certificates, membership history, attendance, or
contribution records), members submit a verified correction request on
`/dashboard/privacy` (`POST /api/account/correction-requests`).

- Limited to 5 open (`pending` / `in_review`) requests per user.
- Reviewed by an administrator with `users.manage` permission at **AAL2 MFA** on
  `/admin/privacy` (`public.review_data_correction_request`).
- Administrators cannot review their own requests (enforced at the database layer).
- Resolving or rejecting a request requires resolution notes, writes an immutable
  `privacy.correction_reviewed` audit log entry, and sends an in-app security
  notification to the requester.

## 3. Account Deletion & Institutional Retention Exceptions

Members initiate account deletion from `/dashboard/privacy`
(`POST /api/account/delete-request`), which transitions `profiles.account_status`
to `deletion_pending`, blocks new event registrations (`20261204000034`), revokes
active sessions, and queues the request for AAL2-authenticated administrator
processing on `/admin/privacy`.

### Anonymized / Cleared on Completion (`process_account_deletion_request('complete')`)
- `public.profiles`: `display_name` replaced with `'Deleted User'`; `username`,
  `bio`, `avatar_url`, `linkedin_url`, `portfolio_url` set to `NULL`; `skills`
  cleared; `profile_visibility = 'private'`; `leaderboard_visible = false`;
  `account_status = 'deleted'`. The `profiles_owner_update` RLS policy blocks
  direct profile updates for `suspended` and `deleted` accounts so anonymization
  cannot be undone even with an existing token.
- `public.linked_accounts` & `public.github_accounts`: disconnected and profile
  metadata scrubbed (`linked_accounts`: `provider_username`, `provider_email`,
  `provider_avatar_url` set to `NULL`; `github_accounts`: `username` replaced
  with `'deleted-<id-prefix>'`, `profile_url` set to
  `'https://github.com/deleted'`, `avatar_url` set to `NULL`).
- Active privileges revoked: `leadership_assignments` (guarded by the same
  advisory lock as `revoke_leadership_role` so the sole active President cannot
  be deleted without first assigning a replacement), `user_permissions`,
  `project_members` (`status = 'left'`), and `memberships` (`status = 'revoked'`,
  `grace_until = NULL`, including expired grace-period memberships).
  `is_active_member()` also rejects `suspended` and `deleted` accounts.
- Identity re-linking blocked: `BEFORE INSERT OR UPDATE` triggers on
  `linked_accounts` and `github_accounts` prevent suspended or deleted accounts
  from recreating active identity links.
- Recruitment applications, evaluator notes & private resumes purged:
  `purge_deleted_account_recruitment_records()` (`20261208000001`) immediately
  queues linked and user-prefixed `recruitment-resumes` files into
  `public.data_retention_storage_deletions`, deletes
  `recruitment_reapplication_permissions` and `recruitment_progress_signals`,
  clears free-text notes on `recruitment_evaluations` and
  `recruitment_application_history`, and anonymizes all
  `recruitment_applications` rows for the deleted account across every status.
  `processAccountDeletionRequestAction` immediately deletes queued resume files
  via the Storage API and acknowledges `mark_retention_storage_deleted` (with
  durable retry through `execute_data_retention_job` if Storage is temporarily
  unreachable).
- Personal inbox, outreach consent & security email outbox cleared:
  `public.notifications` rows are deleted, open correction requests are closed,
  `purge_deleted_account_notification_metadata()` (`20261204000033`) removes
  `notification_outreach_consent`, `president_event_digest_receipts`, and
  `president_event_digest_runs`, and `purge_password_security_emails()`
  (`20261204000035`) purges `password_security_email_outbox`.
- Sessions & logins revoked atomically: `auth.refresh_tokens` and
  `auth.sessions` for the user are deleted and `auth.users.banned_until` is set
  inside `process_account_deletion_request('complete')`, synced with
  `auth.admin.updateUserById(..., { ban_duration: '876000h' })` in the admin
  server action (`20261204000038_deletion_auth_lock_order.sql`).
- Active manager verification: all privacy admin RPCs and manager read policies
  require both `users.manage` at AAL2 MFA **and** an active (non-suspended,
  non-deleted) manager profile.

### Preserved Institutional Records
To maintain legal, academic, and governance integrity without disrupting other
members' histories, the following records are intentionally preserved:
1. **`public.certificates` & `public.certificate_history`:** Issued and revoked
   certificates remain publicly verifiable by certificate number.
2. **`public.audit_logs` & `public.system_settings_history`:** Immutable security,
   RBAC, settings, and governance audit trail.
3. **`public.membership_history`, `public.event_registration_status_history`, and `public.contribution_request_history`:** Institutional participation and status transition logs.
4. **`public.project_discussion_posts` & `public.community_posts` / `public.community_comments`:** Shared project and community discussions remain intact for other contributors, attributing the anonymized account as `Deleted User`.

## 4. Approved Institutional & Legal Category-Based Retention Schedule (PRD §28.2)

The table below establishes the confirmed club-governance and DPDP-aligned
retention periods across all seven PRD §28.2 data domains (plus supporting
operational categories):

| Domain (PRD §28.2) | Backing Tables / Buckets | Approved Window | Enforcement & Basis |
|---|---|---|---|
| **1a. Recruitment (non-selected)** | `recruitment_applications`, `recruitment_evaluations`, `recruitment_application_history`, `recruitment-resumes` | **365 days** post-`decided_at` (`rejected`) | Automated PII & note redaction + resume purge (`rejected_recruitment_applications`, `20261208000001`); preserves funnel counts |
| **1b. Recruitment (admitted / active)** | `recruitment_applications`, `recruitment_reapplication_permissions`, `recruitment_progress_signals`, `recruitment-resumes` | **Active account lifecycle** (**immediate** on erasure) | Retained for onboarding provenance while account is active; `purge_deleted_account_recruitment_records()` (`20261208000001`) anonymizes PII & purges resumes on deletion |
| **2. Membership history** | `memberships`, `membership_history`, `membership_renewal_requests`, `membership_invitations`, `membership_lifecycle_notices` | **Institutional permanent** (invites: manual cleanup post-expiry) | Status history preserved; deletion sets `memberships.status = 'revoked'` and anonymizes profile to `Deleted User` (no automated invite cron) |
| **3. Audit logs** | `public.audit_logs`, `public.system_settings_history`, `public.certificate_history` | **Minimum 7 years (2,555 days) / immutable** | Append-only forensics, RBAC/AAL2 compliance, and certificate integrity; exempt from deletion jobs |
| **4. Event registrations & feedback** | `event_registrations`, `event_registration_status_history`, `event_feedback_submissions`, `event_feedback_receipts` | **Institutional participation** (anonymized on deletion) | Preserved for certificate verification; anonymous feedback stores zero user linkage (`receipts` dedupes only) |
| **5. Moderation reports & appeals** | `community_reports`, `profile_reports`, moderation actions, restrictions, and appeals tables | **365 days** (dismissed); **3 years** (actions & appeals) | Dismissed report `investigation_notes` minimized via manual AAL2 moderator review after 365 days (not cron-deleted); sanctions & appeals kept 3 years |
| **6. Email delivery & outbox logs** | `password_security_email_outbox`, `president_event_digest_*`, `notification_outreach_consent`, Resend | **90 days** (`accepted` outbox); **365 days** digests (on live run); **immediate** on deletion | Zero email addresses in outbox; `accepted` jobs purge at 90 days (`failed` kept until deletion); digests prune >365d on live digest runs; Resend <= 90d |
| **7a. Uploaded files — Resumes** | Private Storage bucket `recruitment-resumes` | **365 days** post-rejection (or immediate on erasure) | Queued in `data_retention_storage_deletions`; subsequent runs withhold non-deleted resumes while `rejected_recruitment_applications` is disabled (`20261208000001`) |
| **7b. Uploaded files — Issue attachments** | Private Storage bucket `issue-attachments` + `public.issue_attachments` | **Collaborative project lifecycle** (quarantined if `blocked`) | Max 10 MiB checksummed project artifacts preserved across account deletion (`uploaded_by` nulled on hard delete); blocked/removed via moderator takedown |
| **7c. Uploaded files — Event gallery** | Private origin bucket `event-gallery-media` + `event_gallery_photos`, `event_photo_removal_requests` | **Published/archived album**; **immediate** on withdrawal | Served via RLS routes; approved `event_photo_removal_requests` immediately unpublishes or deletes media |

## 5. Legal-Hold & Investigation Suspension Protocol

Automated deletion/anonymization jobs and manual erasure requests are subject to
mandatory **legal and governance hold exceptions** when any of the following
conditions apply:

1. **Active Security or Credential Incident:** Accounts, rate-limit records,
   audit trails, or outbox logs linked to an active unauthorized-access, abuse,
   or vulnerability investigation (`SECURITY.md`).
2. **Open Moderation Investigation or Pending Appeal:** Any `community_reports`,
   `profile_reports`, or associated posts/profiles in `open`, `investigating`, or
   unresolved appeal status (PRD §§ 12.4–12.5).
3. **Institutional or Statutory Hold:** Written preservation directive from
   Sai Vidya Institute of Technology (SVIT) administration or a lawful order /
   statutory inquiry under applicable Indian law (including the DPDP Act, 2023
   and Information Technology Act, 2000).

### Operational Hold Procedure
- **Place hold:** An active AAL2-authenticated administrator with `users.manage`
  suspends automated execution for the affected category on `/admin/privacy`
  (`update_data_retention_policy(..., p_enabled => false)`, audited as
  `privacy.retention_policy_updated`). Disabling
  `rejected_recruitment_applications` prevents subsequent retention runs and
  unrelated account-erasure Storage sweeps from returning non-deleted applicant
  resumes in `data_retention_storage_deletions` (`20261208000001`; any Storage
  batch already in flight when the toggle commits completes its active request,
  so verify `pending_storage_deletions` immediately after enabling the hold).
- **Rate-limit & account-deletion hold visibility:** Because
  `consume_auth_rate_limit` opportunistically prunes stale unlocked buckets on
  live traffic even when scheduled `auth_rate_limits` cleanup is disabled,
  administrators investigating a credential incident immediately export/snapshot
  affected `public.auth_rate_limits` rows into the incident evidence record.
  Because `account_deletion_requests` does not yet carry a dedicated hold column,
  administrators place or confirm an account suspension/moderation action
  (`profiles.account_status = 'suspended'`, visible directly on the
  `/admin/privacy` request card and in `/admin/audit-logs`) before deferring
  completion so other administrators have shared, persistent visibility of the
  active hold.
- **Scope minimization:** Only categories or accounts covered by the active
  investigation/directive are held; unrelated retention categories continue on
  schedule.
- **Release hold:** Within 7 days of formal incident, appeal, or inquiry
  closure, the administrator re-enables the retention policy (after a dry-run
  verification) or lifts the suspension hold and completes the deferred account
  anonymization, recording the release in `public.audit_logs`.

## 6. Configurable Automated Retention Policies & Scheduled Jobs

Migration `20261204000004_data_retention_policies_and_jobs.sql` defines
configurable retention windows (`public.data_retention_policies`, adjustable
between `7` and `3,650` days) and an immutable job execution log
(`public.data_retention_job_runs`), managed by active AAL2 administrators on
`/admin/privacy` and executed daily by `.github/workflows/data-retention.yml`
(`GET /api/cron/data-retention`). To enable scheduled daily execution, set
repository variable `DATA_RETENTION_ENABLED=true`, configure `SITE_URL` (or
`NEXT_PUBLIC_SITE_URL`), and configure the `CRON_SECRET` secret.

| Policy Key (`data_retention_policies.category`) | Approved Default Window | Action | Automated Job Scope |
|---|---|---|---|
| `read_notifications` | 90 days | `delete` | Read notifications older than cutoff (unread preserved) |
| `contact_inquiries` | 365 days | `anonymize` | Closed public inquiries older than cutoff (open preserved) |
| `auth_rate_limits` | 30 days | `delete` | Stale unlocked rate-limit buckets |
| `closed_privacy_requests` | 365 days | `anonymize` | Redacts free-text fields on closed deletion/correction requests while retaining status and audit timestamps |
| `disconnected_identities` | 180 days | `delete` | Already-disconnected `linked_accounts` & `github_accounts` rows |
| `rejected_recruitment_applications` | 365 days | `anonymize` | Anonymizes applicant PII on rejected applications and removes linked files from the private `recruitment-resumes` bucket |

### Execution & Audit Guarantees
- **Concurrency-safe:** `public.execute_data_retention_job()` acquires
  `pg_advisory_xact_lock(hashtext('privacy:data_retention_job')::bigint)` to
  serialize overlapping scheduled and manual runs.
- **Dry-run support:** Both `/admin/privacy` and
  `GET /api/cron/data-retention?dry_run=true` support dry-run previews that
  report exact eligible counts without mutating data.
- **Immutable auditing:** Every policy change writes
  `privacy.retention_policy_updated`, and every dry-run or live run writes both
  a `public.data_retention_job_runs` row and a `privacy.retention_job_executed`
  entry in `public.audit_logs`.
- **Explicit redaction tracking (`redacted_at`):** Anonymized categories
  (`contact_inquiries`, `account_deletion_requests`, `data_correction_requests`,
  `recruitment_applications`) use a job-written `redacted_at` timestamp rather
  than matching user-supplied strings, and closed privacy requests also clear
  `resolution_notes`.
- **Retry-safe storage cleanup (`data_retention_storage_deletions`):**
  Recruitment resume paths are queued durably before `resume_path` is cleared
  and are only marked deleted via `mark_retention_storage_deleted()` after
  Storage confirms removal; if storage fails, `/api/cron/data-retention`
  returns HTTP `503` so the workflow retries cleanly.
- **Institutional records exempt:** Certificates, audit logs, membership/event/
  contribution histories, and project discussions are never targeted by
  retention jobs.

# Data Retention, Personal Data Export, and Account Deletion Policy

This document describes how the OSS Club Platform handles personal data exports,
verified data correction requests, and account deletion anonymization in
accordance with club governance and institutional record-keeping requirements.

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
- Notification preferences & latest 500 notifications (`notification_preferences`, `notifications`)
- Account deletion requests & data correction requests (`account_deletion_requests`, `data_correction_requests`)
- **Achievements:** Explicitly returned as `{ available: false, items: [] }` until the achievements module is implemented.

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
to `deletion_pending`, revokes active sessions, and queues the request for
AAL2-authenticated administrator processing on `/admin/privacy`.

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
- Personal inbox cleared (`public.notifications` deleted) and open correction
  requests closed.
- Sessions & logins revoked atomically: `auth.refresh_tokens` and
  `auth.sessions` for the user are deleted and `auth.users.banned_until` is set
  inside `process_account_deletion_request('complete')`, synced with
  `auth.admin.updateUserById(..., { ban_duration: '876000h' })` in the admin
  server action.
- Active manager verification: all privacy admin RPCs and manager read policies
  require both `users.manage` at AAL2 MFA **and** an active (non-suspended,
  non-deleted) manager profile.

### Preserved Institutional Records
To maintain legal, academic, and governance integrity without disrupting other
members' histories, the following records are intentionally preserved:
1. **`public.certificates` & `public.certificate_history`:** Issued and revoked
   certificates remain publicly verifiable by certificate number.
2. **`public.audit_logs`:** Immutable security and governance audit trail.
3. **`public.membership_history`, `public.event_registration_status_history`, and `public.contribution_request_history`:** Institutional participation and status transition logs.
4. **`public.project_discussion_posts`:** Shared project discussions remain
   intact for other contributors, attributing the anonymized account as
   `Deleted User`.

## 4. Configurable Category-Based Retention Policies & Scheduled Jobs

Migration `20261204000004_data_retention_policies_and_jobs.sql` defines
configurable retention windows (`public.data_retention_policies`) and an
immutable job execution log (`public.data_retention_job_runs`), managed by
active AAL2 administrators on `/admin/privacy` and executed daily by
`.github/workflows/data-retention.yml` (`GET /api/cron/data-retention`).
To enable scheduled daily execution, set repository variable
`DATA_RETENTION_ENABLED=true`, configure `SITE_URL` (or
`NEXT_PUBLIC_SITE_URL`), and configure the `CRON_SECRET` secret.

| Category | Default Window | Action | Scope |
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


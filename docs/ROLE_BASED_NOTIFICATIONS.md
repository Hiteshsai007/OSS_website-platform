# Role-based notifications: agreed direction and implementation plan

**Status: in progress, not a complete notification system.** The consent settings added with this document record choices only; they do not send optional outreach. Existing notification workflows are not automatically migrated to these rules. Do not describe the matrix as implemented until every producer, delivery path, visibility rule and test below is complete.

## Decisions

- Signed-in users receive relevant notifications for their own activity, subject to notification preferences. Application and membership updates are optional, including in-app delivery.
- Critical account-security notices remain mandatory; important administrative alerts are immediate. Informational messages are configurable. Critical email requires a verified deliverable address and a configured provider; record failures rather than reporting success.
- Public event announcements, public announcements and membership-opportunity outreach require explicit opt-in. No existing user is opted in by default. Separate channel preferences also apply. There is no implicit opt-in merely because the existing `events`, `announcements` or `recruitment` categories default to enabled.
- Staff email defaults off except critical notices. Preserve existing explicit user choices during migration; a category preference row whose defaults predate this policy is not proof of explicit consent. The existing schema cannot currently distinguish those cases.
- The President receives a daily in-app summary for routine activity at 18:00 Asia/Kolkata (12:30 UTC); critical and important actionable notices are immediate. Staff email is off by default. The summary must not replace an authorized, searchable administrative activity view.
- Only the highest effective GitHub-bound leadership role provides privileged prospective eligibility. Opening the underlying resource still requires the current verified session, MFA and resource-specific authorization. Membership entitlement remains separate from leadership role.

## Target delivery matrix

Each row describes the staff audience in addition to affected users. No role assignment alone grants access to a specific resource; assigned project leads, maintainers and reviewers may receive notices only for resources they can review. Exclude a submitter from a staff notice about their own action and deduplicate overlapping recipient rules. P = President, VP = Vice President, S = Secretary, JS = Joint Secretary, TL = Tech Lead.

| Event | Proposed staff audience | Affected-user audience | Default priority |
| --- | --- | --- | --- |
| Membership application submitted or reviewed | P, VP, S, JS with `recruitment.manage` | Applicant | Important |
| Membership approved, renewed, expired, suspended or revoked | P, VP, S with `memberships.manage` | Member | Important |
| Event registration, cancellation, attendance | P, VP, S, JS with `events.manage` | Registrant | Informational for routine registration; important for cancellations/action |
| Certificate issued or revoked | Authorized event managers | Certificate holder | Important |
| Project proposal or participation request | P, VP, TL with `projects.manage`, or authorized project-scoped reviewers | Applicant | Important |
| Contribution or issue requiring review | P, VP, TL with `projects.manage`, or authorized project-scoped reviewers | Contributor or assignee | Important when actionable; otherwise informational |
| Announcement awaiting approval | P, VP with `announcements.approve` | Author | Important |
| Public event, announcement or membership opportunity | None by default | Explicitly opted-in users with appropriate resource access | Informational |
| Member-only announcement | Authorized announcement managers | Currently eligible members, subject to preferences | Informational |
| Contact inquiry or content needing action | P, VP, S, JS with the applicable permission | Submitter only if appropriate | Important |
| Moderation requiring action | P, VP with applicable moderation permission | Affected user where appropriate | Important |
| Sponsor submission or approval | P, VP with applicable sponsor permission | Submitter where appropriate | Important |
| Leadership change | P with `leadership.assign` | Affected account | Important |
| Security/account changes | Authorized incident handlers only as needed | Affected account | Critical |
| Governance, privacy or critical platform incident | P and any other specifically authorized handlers | Affected account if appropriate | Critical or important by event |
| Replies, mentions, project assignments, achievements | Assigned/participating users with resource access | Affected user | Informational or important by event |

## Required design before enabling producers

1. Define a versioned, event-specific registry covering the full matrix. Each entry must specify trigger, transaction boundary, audience, resource authorization, privacy-safe payload, priority, deduplication key, preference/consent and channel policy. Existing SQL has many direct notification inserts, so audit them individually; don't add a second parallel notification for the same event.
2. Enqueue an immutable event transactionally with the business action. Dispatch idempotently per event/recipient/channel. Separate event recording from email provider calls. Retries must not duplicate inbox rows; provider delivery is at-least-once unless a provider idempotency mechanism is verified.
3. Keep staff role notifications protected after demotion, suspension, disconnection and membership changes: gate existing inbox rows on current eligibility, and recheck immediately before email delivery. Generic payloads are not a substitute for authorization. Already delivered email cannot be recalled. Prospectively eligible users need not have an active session, but session-based resource access is rechecked when opening links.
4. Build daily digest from events the recipient was eligible to receive when they occurred and remains eligible to see at delivery. Use an explicit Asia/Kolkata local-day boundary; schedule retries and idempotency must prevent duplicate digests, and bounded backlog processing must not leak earlier role-ineligible activity. Never email a digest by default under the staff-email policy.
5. Expose audited President controls without weakening permissions or exposing private content. Complete administrative visibility means an authorized activity/audit view, not unrestricted access to another account's private security or recruitment details.
6. Design migration, consent withdrawal, data export, deletion, retention, unsubscribe, delivery-provider outage and monitoring paths. Verify behavior when scheduling or provider configuration is missing, and make it obvious if email is not configured.
7. Cover RLS, all role combinations, highest-role precedence, scoped access, consent opt-in and withdrawal, direct preference changes, security notices, role/status change after enqueue, email rechecks, idempotency, retries, digest timing, and no-data-leak behavior with database and end-to-end tests. Validate in isolated staging before production.

## Current implementation boundary

`notification_outreach_consent` stores the three explicit opt-ins and `/dashboard/settings` exposes them. Missing rows mean all three choices are false. There is no general event dispatch, complete cross-platform digest, staff-wide role-aware delivery, email delivery-time revocation checks, or generalized email delivery yet. A disabled-by-default first digest slice covers only event registration activity; it is not the agreed complete platform summary. Project-proposal, membership-intake, and membership-renewal reviewer notices use required-permission scopes so RLS and personal-data exports hide them if the recipient loses the relevant authorized session or permission. Renewal reviewers are selected from active, verified, GitHub-bound eligible roles and their in-app preference is respected. Project participation notices notify eligible project-scoped reviewers and authorized global managers, deduplicating overlaps. Reviewer notices use the current project-specific review check, including MFA; malformed historical destinations are hidden, the same check applies to personal-data exports, and unverified project leads are not selected for new notices. Other legacy notices are not yet covered. The pre-existing project-proposal and membership-application reviewer notices, new preference-aware event-registration confirmations, and other older notification producers remain separate; they must be reconciled with the final event registry before treating the system as complete. Existing known project-proposal and membership-intake reviewer rows receive a narrowly targeted permission scope and priority backfill; other activity is not backfilled.

## Privacy export and scoped notifications

The self-service personal-data export preserves the existing identity, account-status, MFA and audit checks, but filters notifications with the same current permission and role conditions as the inbox. The unfiltered legacy export function is not callable by clients. The export includes notification priority and the user's outreach consent; a missing consent row is represented as unsaved and opted out. This does not grant the President access to another user's private security or recruitment data. Other existing data-export content and legacy notification workflows still require a broader privacy audit. On account deletion, notification outreach choices and digest receipts linked to the account as recipient or registrant are removed, including when the Auth account is anonymized rather than physically deleted. Already-delivered aggregate digest counts contain no identities and are not retroactively decremented. The registration RPC rejects deleted and deletion-pending accounts and serializes against profile deletion. Registration and soft-deletion races are covered by database locking and multi-connection tests. Hard-delete concurrency and other legacy deletion and retention paths still need review.

## Priority metadata (partial)

The inbox supports explicit `critical`, `important`, and `informational` labels. The audited proposal and membership reviewer notices are important; personal event registration confirmations and the event-registration digest are informational. Legacy rows and unaudited producers remain unclassified, including security-category notices: their severity is not inferred from category alone. A database constraint limits valid values and recipients cannot forge or edit them. The UI tolerates deployment before the additive priority migration by falling back only when that exact column is missing.

These labels alone do **not** implement priority-aware routing, guaranteed prompt delivery, comprehensive mandatory critical security notices, or email defaults. The password-change in-app trigger described below is a narrow exception. Do not treat an unclassified notice as low priority. Each existing producer must be audited before classifying it or applying mandatory-delivery rules.

## Auth password update (critical in-app slice)

Migration `20261204000031` consumes the explicit `user_updated_password` event when Supabase Auth writes that event to `auth.audit_log_entries`. It creates a generic personal critical in-app notice in the same transaction, without copying credentials, hashes, email, actor details, IP or device information to the notice. Security preferences cannot disable in-app notices. Normal account access checks still apply before the recipient can view it.

The raw password hash is **not** used as the signal: Supabase Auth can re-encrypt or rehash credentials during sign-in, which is not a password change. This slice is dependent on the deployed Auth version emitting this audit event and Postgres audit logging being enabled; administrative password updates and other Auth paths are not claimed to be covered. CI exercises a local Auth API password update, but isolated staging must verify the actual deployed provider and configuration. An insertion failure also aborts the Auth operation, so test and monitor Auth availability before rollout. Existing password email is best-effort and separate; it is attempted for every successful app password update and no longer trusts account-writable metadata to suppress notices: this slice does not implement an email sender or delivery queue or guarantee mandatory email. Do not deploy based solely on this partial slice.

## Event registration digest slice (not the complete summary)

Migration `20261204000029` can queue generic event-registration counts for prospectively eligible Presidents only when the private database collection flag is enabled. Collection is disabled by default; turning it off purges queued receipts. At 18:00 IST, a trusted service can create an in-app digest per eligible recipient and local-day bucket, rechecking account status, President eligibility, `events.manage`, `admin.access`, and the events in-app preference. The same checks apply when queueing. Digests require a current President session with MFA to read or update. The private queue stores no names, email addresses, or event content; processed receipts are retained for 90 days and cleaned in bounded batches. Catch-up discards buckets older than 30 days. No email is sent.

The route and GitHub workflow are disabled unless **both** the app environment and GitHub repository variable `PRESIDENT_EVENT_DIGEST_ENABLED` are explicitly set to `true`; the database collection flag is a third independent prerequisite. Only trusted service operators can change it. If scheduling is disabled, also disable the database flag so collection stops and the queue is purged. The app also requires `CRON_SECRET`, `NEXT_PUBLIC_SUPABASE_URL`, and `SUPABASE_SECRET_KEY`; GitHub scheduling requires `SITE_URL` and `CRON_SECRET`. Apply reviewed migrations and deploy the compatible app before enabling scheduling. GitHub scheduled jobs can be delayed. The disabled workflow is configured to retry every 30 minutes; only closed 18:00 IST buckets are processed. Late-committing receipts are added to the existing summary on retry and make it unread again, without resurrecting deleted notices. Receipts are claimed and counted in one database statement, and processor runs are serialized per recipient and day. CI includes a multi-connection race test, but isolated staging verification is still required. This slice does not include contribution, membership, announcement or other platform activity, so leave scheduling disabled until the wider system is reviewed and ready.

## Experimental password email outbox (disabled; not ready to enable)

Migration `20261204000035` adds an independent, default-off collection gate for Auth's explicit `user_updated_password` audit event. When enabled it creates one private job per Auth audit event in the same transaction. A service-only bounded worker claims jobs with expiring tokens and `SKIP LOCKED`, rechecks that the current email is verified and the account is not deleted, and records provider acceptance or retryable failure without storing addresses, audit payloads, or provider responses. Accepted jobs are pruned in bounded batches after 90 days; terminal failures remain for operator investigation. Profile deletion purges jobs; hard Auth deletion cascades. Turning collection off revokes leases and retains existing jobs for recovery, but no new jobs are collected while it is off.

The route and workflow are also separately disabled by default. The worker requires `PASSWORD_SECURITY_EMAIL_ENABLED=true` in both app environment and GitHub variables, `CRON_SECRET`, `NEXT_PUBLIC_SUPABASE_URL`, `SUPABASE_SECRET_KEY`, `RESEND_API_KEY`, a sender address (`RESEND_FROM_EMAIL` or `FROM_EMAIL`), and a trusted HTTPS origin in `NEXT_PUBLIC_SITE_URL`. It sends a generic message and supplies a stable provider idempotency key. Resend documents a 24-hour idempotency window and rejects changed payloads under the same key ([Resend idempotency documentation](https://resend.com/docs/dashboard/emails/idempotency-keys)). The worker records a keyed payload fingerprint and stops automatic retries after 23 hours or on a changed payload. Acceptance is **not** proof of delivery; bounce monitoring, provider behavior, and production rate limits still need verification. A revoked/deleted account or disabled collection is checked before requesting a send, but an external HTTP request already in flight cannot be recalled. A worker crash or timeout may retry after the lease expires; duplicate delivery remains possible despite these protections. A changed recipient, sender, site URL, or `CRON_SECRET` sends the job to review rather than silently changing the payload. A service-only manual retry requires explicit acknowledgement of possible duplicate delivery, records an audit entry, and creates a new idempotency key generation. No operator UI is provided. Scheduled batches are limited to 10 jobs every five minutes and failed or 15-minute-old outstanding jobs cause the worker to report failure; this is not a complete monitoring or reprocessing interface.

**Do not enable this outbox yet.** Existing app password updates still attempt a separate best-effort email, so enabling the outbox may send duplicates. This experimental outbox cannot establish coverage for Auth actions that do not emit the tested audit event, has not been validated against the managed production Auth/provider, can add another failure point to the Auth transaction, and has multi-connection soft- and hard-deletion coverage but needs managed-provider, capacity, and end-to-end recovery testing. It does not deliver other critical security events or satisfy the broader notification requirements. No historical emails are backfilled.

### Review follow-up limitations

The password-update app endpoints limit attempts per authenticated account before
calling Auth (five per hour) and attempt an alert for every accepted change.
The shared limiter falls back to per-process memory if its database RPC is
unavailable, so it is not a strict distributed limit during outages and does
not govern direct calls to Supabase Auth.

Opening the notification bell now requires a fresh RLS-filtered query before
showing its cached list, and failures hide the list. This does not yet provide
instant revocation of an already-open bell, full notifications page, live
announcement, or unread badge when a role or membership changes without a
notification-row event. Treat the live-cache revocation review finding as open;
server-side reads and exports continue to enforce current permissions.

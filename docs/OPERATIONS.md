# Operations — monitoring, alerting and incidents

Production observability for the platform (issue #36, PRD sections 30.1–30.3).

## Uptime target

- **99.9% monthly availability** for the public site and member dashboard
  (≤ 43.2 minutes of downtime per calendar month).
- Availability is measured by the independent uptime checks below, not by the
  application's own opinion of itself.

## Monitoring surfaces

| Surface | What it watches | Where the signal goes |
| --- | --- | --- |
| `GET /api/health` | Database, storage, background jobs, email delivery (latency + state per component; HTTP 503 when the database is down) | `uptime-check.yml` every 30 minutes; any external uptime service can point here |
| `GET /api/health/sync` | GitHub reconciliation staleness and webhook failure counts | `uptime-check.yml` |
| `smoke.yml` | The deployed site responds after deployments | GitHub Actions |
| `/admin/health` (Platform health) | Background job queue + transactional email delivery log (dead-letter, retries, last errors) | Administrators with `jobs.view` / audit-log permission |
| Error tracking (`SENTRY_DSN`) | Uncaught request errors (`instrumentation.ts` → `onRequestError`) and client error reports (`POST /api/observability/errors`) | The configured Sentry project |

All monitoring workflows are **opt-in per deployment**: `UPTIME_CHECKS_ENABLED`,
`EMAIL_OUTBOX_ENABLED`, `ANALYTICS_REPORTS_ENABLED` etc. must be set to `true`
in repository/environment variables, with `SITE_URL`/`NEXT_PUBLIC_SITE_URL` and
`CRON_SECRET` configured. A failed workflow run is the alert.

## Alert routing

1. **Workflow failures** (uptime checks, smoke tests, scheduled jobs) — GitHub
   Actions notifies repository administrators and anyone watching the
   repository. This is the primary paging path until an external on-call
   rotation is configured (blocked on #40 — official club identity and
   contact points).
2. **Dead-lettered background jobs / email** — visible on `/admin/health`;
   the health endpoint reports them as `degraded`. Administrators retry or
   dead-letter from the admin screen (`jobs.manage`).
3. **Error tracking** — Sentry alerts route inside the configured Sentry
   project; alert targets are configured there, not in this repository.

## Incident process

1. **Detect** — an uptime workflow run fails, the health endpoint reports
   `down`/`degraded`, or users report errors.
2. **Triage** — check `/api/health` per-component states, recent workflow runs,
   and `/admin/health` for job/email dead letters.
3. **Mitigate** — retry jobs from the admin screen, roll back the deployment
   (`gh run` / Vercel rollback), or disable the failing feature flag/cron.
4. **Communicate** — status is tracked on the repository; user-facing
   announcements go through the CMS announcement workflow (audience-scoped).
5. **Postmortem** — written up for any breach of the 99.9% target: timeline,
   root cause, fix, and follow-up issues filed.

## Log and error scrubbing

Everything that leaves the application passes through
`lib/observability/scrub.ts` first:

- secret-looking keys (`authorization`, `cookie`, `password`, `token`,
  `secret`, `api_key`, `session`, …) are replaced with `[redacted]`;
- email addresses become `[email]`;
- bearer tokens, API keys and long opaque strings are redacted.

This applies to Sentry envelopes, the client error beacon, and structured
error logs. Do not log raw request bodies or headers anywhere in the app.

## Configuration reference

| Variable | Purpose | Default |
| --- | --- | --- |
| `SENTRY_DSN` | Enables error forwarding (Sentry envelope API, no SDK) | unset = log-only |
| `SENTRY_ENVIRONMENT` | Environment tag on events | `development` |
| `UPTIME_CHECKS_ENABLED` | Enables the scheduled uptime workflow | `true` (workflow gated on it) |
| `SITE_URL` / `NEXT_PUBLIC_SITE_URL` | Deployment base URL for health probes | — |

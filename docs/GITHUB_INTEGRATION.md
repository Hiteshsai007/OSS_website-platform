# GitHub Integration

> **Current requirements:** Follow [the authoritative PRD](./PRD.md), sections 9–10. This document replaces older proposals that described GitHub write operations.
>
> The website integration is read-only. It must not create issues, modify labels, post comments, assign issues, merge pull requests, change repository settings, or grant repository permissions.

---

## Organization GitHub App

Use a club-owned GitHub App with least-privilege read access to repository metadata, issues, pull requests and activity required by the approved product scope. GitHub remains the source of truth for repository data.

Do not use a personal access token for application integration.

## Individual GitHub OAuth

Use OAuth separately to verify a user's GitHub identity. Request minimal scopes, store the stable account ID, prevent duplicate account linking, and preserve historical attribution when identities change.

GitHub identity verification is independent of official club membership.

## Synchronization and webhooks

Repository metadata synchronization uses signed, idempotent webhooks as the primary mechanism, with scheduled reconciliation as a safeguard. Store delivery IDs, retry transient failures, and log outcomes without recording secrets or unnecessary personal data.

Verify `X-Hub-Signature-256` against the raw request body using constant-time comparison. Reject invalid signatures and ensure duplicate deliveries are no-ops.

The initial repository-sync slice is implemented at `POST /api/webhooks/github`:

- It verifies the signature before parsing or persisting the payload.
- Repository lifecycle events update the metadata mirror and linked project stars, forks, repository URL, and activity timestamp.
- Issue, pull-request, review, and merge events update a metadata-only work-item cache; event timestamps prevent stale deliveries from reverting newer state.
- Delivery IDs are unique; unsupported event categories are recorded as ignored until their processors are implemented.
- Raw webhook bodies are not stored. Work items are visible only for public repositories linked to projects the caller can read.
- Configure `GITHUB_APP_WEBHOOK_SECRET`, `NEXT_PUBLIC_SUPABASE_URL`, and the server-only `SUPABASE_SECRET_KEY` to enable the receiver.

Scheduled reconciliation is implemented by `GET /api/cron/reconcile`; it requires `Authorization: Bearer <CRON_SECRET>`. The scheduled workflow runs every 15 minutes, uses the prior successful sync time for incremental issue/pull-request collection, and accepts `?force=1` for a full pass. Repository, work-item, and latest review snapshots pass through the existing idempotent database processors. API calls retry transient server/network failures and short rate-limit windows; longer rate limits fail the run for the scheduler to retry. Run status, duration, repository/item counts, and rate-limit state are stored in `github_sync_state`.

The public `GET /api/health/sync` endpoint returns only the latest successful sync timestamp, a 30-minute stale flag, and the number of failed webhook deliveries. Webhook processor failures are counted in `github_webhook_failures`; a successful retry clears the corresponding failure record.

Configure `GITHUB_APP_ID`, `GITHUB_APP_INSTALLATION_ID`, `GITHUB_APP_PRIVATE_KEY`, `GITHUB_APP_WEBHOOK_SECRET`, `CRON_SECRET`, `NEXT_PUBLIC_SUPABASE_URL`, and the server-only `SUPABASE_SECRET_KEY`. The GitHub App credentials, repository permissions and installation must be provisioned by the organization before production use. Keep all app credentials and the cron secret server-side.

## Repository issue tracker fallback & verification

Repository issue detail routes (`/projects/[slug]/repositories/[repo]/issues/[number]` and
`/projects/[slug]/issues/[number]`) first look up synchronized records in the `issues` table. Even
when `?source=github` is present, `resolveIssueDetailWithStatus` returns a synchronized
GitHub-backed database record (`github_issue_id IS NOT NULL`) if one exists; `?source=github` only
skips local-only database rows (`github_issue_id IS NULL`) so an issue-number collision with a
local-only record does not shadow an unsynchronized GitHub issue. When no matching GitHub-backed
row exists in `issues` and the repository is explicitly public (`visibility = 'public'` and
`is_private = false`), the route falls back read-only to the public GitHub REST API.

- **Database & RLS prerequisites:** Workspace and issue resolution requires
  `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` with applied migrations
  (`pnpm setup:local` or `pnpm db:reset`). Public GitHub fallback also requires the server-only
  `SUPABASE_SECRET_KEY` to enforce confidential, archived, and private-repository safeguards.
  Missing configuration or database query errors render explicit operational diagnostics instead of
  a 404 response.
- **Private repositories:** Repositories marked `is_private = true` (or belonging to non-public
  projects) never fall back to unauthenticated public GitHub endpoints. Issues in private
  repositories must be synchronized via the GitHub App
  (`POST /api/repositories/[repositoryId]/sync` or `GET /api/cron/reconcile`) and are visible only
  to authorized project contributors and maintainers.
- **Public GitHub rate limits:** Unauthenticated GitHub REST API requests share GitHub's 60
  requests/hour per-IP quota. For local verification or high-traffic public fallback reads, you may
  optionally configure a read-only server-side `GITHUB_PUBLIC_READ_TOKEN` (used strictly for
  public read fallback, separate from GitHub App installation credentials). Rate-limit, network,
  and upstream 5xx responses render clear retry/status feedback rather than a 404.

## Safety constraints

The site must never perform GitHub write operations, including from administrative workflows. Assignment requests are recorded on the platform; maintainers assign issues manually in GitHub. No automated label synchronization or issue creation is permitted.
- **Visitors:** no creation.

Body sanitised; never include proposer private data; credit line `Proposed by @login via OSS Club site`.

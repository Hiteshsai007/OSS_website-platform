# Performance & Load Testing Guide

This document defines the repeatable load-testing methodology, scale targets, service-level objectives (SLOs), database contention verifications, and performance mitigations for the OSS Club Platform (**PRD Sections 21.2, 31.3, 35.5, and 39**; Issue `#84`).

## 1. PRD Initial Scale Targets

| Dimension | Target | Validation Script / Profile |
| --- | --- | --- |
| Registered users | **5,000** synthetic accounts | `scripts/load-test/seed-scale-dataset.sql` |
| Active memberships | **1,500** active + **250** alumni | `scripts/load-test/seed-scale-dataset.sql` |
| Public projects & synced repos | **50** public projects + **2,500** GitHub work items | `scripts/load-test/seed-scale-dataset.sql` |
| Concurrent virtual users (VUs) | **~500 concurrent VUs** | `scripts/load-test/k6-platform-load.js` (`PROFILE=prd_scale`) |
| Release smoke validation | **25 concurrent VUs** | `scripts/load-test/k6-platform-load.js` (`PROFILE=smoke`) |

### Scenario Allocation (`PROFILE=prd_scale` — 500 Concurrent VUs)

| Scenario | VUs | Endpoints / RPCs Exercised | PRD 35.5 Target |
| --- | --- | --- | --- |
| `homepage_and_projects` | 200 | `GET /`, `GET /projects` | Homepage & project directory |
| `global_search` | 120 | `GET /search?q=...` (`search_platform`, `search_platform_facets`) | Global full-text search |
| `member_dashboard` | 100 | `GET /api/auth/me`, `GET /dashboard/contributions` | Authenticated member dashboard |
| `event_registration_contention` | 50 | `POST /rest/v1/rpc/register_for_event` | Concurrent event registration capacity & waitlist integrity |
| `github_sync_and_jobs` | 30 | `GET /api/health/sync`, `POST /api/webhooks/github`, `GET /api/cron/recalculate-scores` | Webhook & background job throughput |

## 2. Target SLO Thresholds

Thresholds are enforced automatically inside `scripts/load-test/k6-platform-load.js` and mirrored in `scripts/load-test/config.ts`:

| Metric | Target SLO | Hard Failure Gate |
| --- | --- | --- |
| Overall HTTP error rate (`http_req_failed`) | `< 0.5%` | `< 1.0%` |
| Non-5xx response rate (`oss_non_5xx_rate`) | `> 99.9%` | `> 99.5%` |
| Event registration 5xx count (`oss_event_reg_5xx`) | `0` | `0` |
| Homepage & Projects directory latency (`p95` / `p99`) | `< 500 ms` / `< 1200 ms` | `< 500 ms` |
| Global full-text search latency (`p95` / `p99`) | `< 750 ms` / `< 1500 ms` | `< 750 ms` |
| Authenticated member dashboard latency (`p95` / `p99`) | `< 800 ms` / `< 1600 ms` | `< 800 ms` |
| Concurrent event registration latency (`p95`) | `< 1000 ms` | `< 1000 ms` |
| GitHub sync health / webhook latency (`p95`) | `< 1000 ms` | `< 1000 ms` |

## 3. Repeatable Execution Procedure

> **Safety Rule:** NEVER seed synthetic scale data into production. Only run `seed-scale-dataset.sql` against a local Supabase stack or an isolated staging environment.

### Step 1: Seed the 5,000-User Scale Dataset

```bash
psql "$STAGING_DATABASE_URL" \
  -v ON_ERROR_STOP=1 \
  -v allow_loadtest_seed=true \
  -f scripts/load-test/seed-scale-dataset.sql
```

This creates 5,000 synthetic `@loadtest.ossclub.invalid` accounts, 1,500 active memberships, 50 public repositories/projects, 2,500 GitHub work items, and 25 upcoming events (including `loadtest-contention-waitlist` with `capacity = 25, waitlist_enabled = true` and `loadtest-contention-strict` with `capacity = 20, waitlist_enabled = false`), then runs `ANALYZE` across all hot tables.

### Step 2: Verify PostgreSQL Query Plans & GIN Index Usage

```bash
psql "$STAGING_DATABASE_URL" \
  -v ON_ERROR_STOP=1 \
  -f scripts/db/measure-search-performance.sql
```

Confirm that all 7 `*_search_document_idx` GIN indexes are present and eligible on `projects`, `github_repositories`, `github_work_items`, `events`, `project_discussion_channels`, `project_discussion_posts`, and `profiles`.

### Step 3: Run Smoke Validation (Local / Pre-Release Gate)

```bash
k6 run \
  -e BASE_URL=http://127.0.0.1:3000 \
  -e PROFILE=smoke \
  scripts/load-test/k6-platform-load.js
```

### Step 4: Run Full PRD-Scale Load & Contention Suite (500 Concurrent VUs)

```bash
k6 run \
  -e BASE_URL=https://staging.example.org \
  -e PROFILE=prd_scale \
  -e SUPABASE_URL="$STAGING_SUPABASE_URL" \
  -e SUPABASE_ANON_KEY="$STAGING_SUPABASE_ANON_KEY" \
  -e EVENT_CONTENTION_ID="99200000-0000-4000-8000-000000000001" \
  -e TEST_ACCESS_TOKENS_JSON="$STAGING_LOADTEST_JWTS_JSON" \
  -e TEST_SESSION_COOKIE="$STAGING_SESSION_COOKIE" \
  -e GITHUB_WEBHOOK_SECRET="$STAGING_WEBHOOK_SECRET" \
  -e CRON_SECRET="$STAGING_CRON_SECRET" \
  --summary-export=load-test-summary.json \
  scripts/load-test/k6-platform-load.js
```

### Step 5: Verify Transactional Event Capacity & Waitlist Invariants

Immediately after the contention run, verify zero oversubscription directly in PostgreSQL:

```sql
select
  e.slug,
  e.capacity,
  e.waitlist_enabled,
  count(*) filter (where r.status in ('registered', 'pending_approval', 'approved', 'attended', 'absent')) as confirmed_seats,
  count(*) filter (where r.status = 'waitlisted') as waitlisted_seats,
  count(*) as total_rows
from public.events e
left join public.event_registrations r on r.event_id = e.id
where e.slug in ('loadtest-contention-waitlist', 'loadtest-contention-strict')
group by e.id, e.slug, e.capacity, e.waitlist_enabled;
```

Expected invariants (also verified in CI via `supabase/tests/scale_capacity_and_indexes.test.sql` and `scripts/load-test/config.test.ts`):
- `confirmed_seats <= capacity` (always strictly enforced via `SELECT ... FROM public.events ... FOR UPDATE` inside `public.register_for_event`).
- For `waitlist_enabled = true`, overflow users transition cleanly into `waitlisted` with zero duplicate rows per `(event_id, user_id)`.
- For `waitlist_enabled = false`, overflow calls raise controlled SQLSTATE `22023` (`This event has reached its registration capacity`) with zero `5xx` errors.

### Step 6: Clean Up Synthetic Scale Dataset

```bash
psql "$STAGING_DATABASE_URL" \
  -v ON_ERROR_STOP=1 \
  -f scripts/load-test/cleanup-scale-dataset.sql
```

## 4. Index, Query & Caching Architecture Mitigations

| Bottleneck Area | Implemented Mitigation | Verification |
| --- | --- | --- |
| Full-text search scans across 5,000+ profiles & 2,500+ work items | Stored `tsvector` columns + 7 GIN indexes (`*_search_document_idx`) queried via `search_platform` RPC | `scripts/db/measure-search-performance.sql` + `supabase/tests/scale_capacity_and_indexes.test.sql` |
| Event registration race conditions under concurrent spikes | Row-level `FOR UPDATE` lock on `public.events` inside `public.register_for_event` + unique `(event_id, user_id)` constraint | `supabase/tests/scale_capacity_and_indexes.test.sql` |
| Homepage & directory DB fan-out | Scoped partial indexes (`events_public_schedule_idx`), bounded `LIMIT` RPCs (`get_public_homepage_live_data`), batched badge lookups (`get_public_verification_badges(uuid[])`) | `supabase/tests/homepage_live_sections.test.sql` + `verification_badges.test.sql` |
| Member dashboard PR & request queries | Composite indexes `github_work_items_repository_type_state_idx`, `contribution_requests_requester_updated_idx`, `contribution_score_events_user_occurred_idx`, and `github_pr_reviews_item_idx` | `supabase/tests/scale_capacity_and_indexes.test.sql` |
| GitHub webhook burst duplicates | Primary-key idempotency on `github_webhook_events(delivery_id)` + HMAC signature verification prior to DB work | `lib/github-webhooks.test.ts` |
| Connection pool exhaustion at 500 concurrent VUs | Use Supabase PgBouncer transaction pooler (`port 6543`) for Next.js server requests and reserve direct session connections for migrations/cron maintenance | Staging deployment configuration |

## 5. Staging Benchmark Recording Template

Record each pre-release staging benchmark run below (or attach to the release PR):

| Run Date (UTC) | Commit SHA | Profile | Seeded Users | Peak VUs | Error Rate | Home/Projects p95 | Search p95 | Dashboard p95 | Event Reg p95 | Oversubscribed Seats | Result |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| _Pending staging run_ | _TBD_ | `prd_scale` | 5,000 | 500 | _TBD_ | _TBD_ | _TBD_ | _TBD_ | _TBD_ | `0` | _Record before GA_ |

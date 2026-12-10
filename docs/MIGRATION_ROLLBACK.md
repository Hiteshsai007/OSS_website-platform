# Database Migration Rollback Strategy

This document defines the OSS Club Platform's database migration rollback
strategy, zero-downtime schema evolution rules, and staging rollback rehearsal
workflow (**PRD Sections 31.3 and 39**; Issue `#84`). See
[Backup and Disaster Recovery Runbook](./BACKUP_RESTORE.md) and
[DR Exercise Guide](./disaster-recovery/README.md) for full database and
Storage restoration procedures (**PRD Section 32**; Issue `#39`).

## 1. Core Principles

1. **Forward-Fix First in Production:** Once a migration has executed in production and user traffic has written data against the new schema, **prefer a targeted forward-fix migration** over blindly running destructive down-migrations that could drop newly written rows.
2. **Expand-and-Contract for Zero-Downtime Releases:** Every schema change deployed to staging or production must remain backwards-compatible with the currently running application version during rollout so that an application rollback (`vercel rollback`) works immediately without requiring a database downgrade.
3. **Linear, Immutable Migration History:** Never edit or delete a migration file that has already merged to `main`. CI (`Database (Migrations & RLS Tests)`) enforces linear migration history and full pgTAP verification from a clean reset.

## 2. Decision Matrix: Forward-Fix vs. Down-Migration vs. PITR

| Incident Scenario | Recommended Recovery Path | Why |
| --- | --- | --- |
| New RLS policy or RPC logic bug causing unexpected `403`/empty results | **Forward-fix migration** (`CREATE OR REPLACE FUNCTION` / `ALTER POLICY`) | Instant, non-destructive, zero data loss, preserves audit log continuity. |
| Bad Next.js application deploy reading a newly added column/RPC | **Application rollback only** (keep additive DB schema in place) | Because the migration followed expand-and-contract, the previous app build runs safely against the expanded schema. |
| Additive migration fails mid-deploy before traffic uses it (staging or canary) | **Clean transactional abort + targeted down-migration** (drop newly created unused objects) | PostgreSQL DDL is transactional; failed migrations roll back cleanly. If partially committed across files, drop only the unused new objects. |
| Accidental destructive DDL (`DROP COLUMN`, bad bulk `UPDATE`, corrupted data) | **Supabase Point-in-Time Recovery (PITR) / Pre-release Snapshot Restore** | Only PITR recovers overwritten or dropped row data reliably. |

## 3. Expand-and-Contract Pattern (Mandatory for Breaking Changes)

Never perform breaking renames, column drops, or in-place type changes in a single release. Split them into three safe releases:

### Phase 1 — Expand (Release N)
- Add new nullable columns, new tables, or new RPC signatures alongside existing ones.
- Add indexes using non-blocking patterns (`CREATE INDEX CONCURRENTLY` when applied to large live tables outside a transaction block, or standard indexes on new/small tables).
- Update application code to **dual-write** (or read with fallback) while old code can still read/write safely.

### Phase 2 — Backfill & Migrate Reads (Release N+1)
- Backfill historical rows in bounded batches (avoid single-transaction full-table updates on >5,000 rows).
- Switch all application queries, views, and RPCs to read from the new schema.
- Verify in staging and production telemetry that zero queries depend on the deprecated columns/functions.

### Phase 3 — Contract (Release N+2)
- After at least one full stable release window (and a verified pre-migration snapshot), remove deprecated columns/tables in a dedicated cleanup migration.
- Include explicit rollback notes in the PR description explaining the snapshot checkpoint taken prior to contract deployment.

## 4. Automated Pre-Merge Migration Safety Check

Run the static rollback-safety check locally and in release validation:

```bash
pnpm run check:migrations-safety
```

To enforce strict zero-destructive-DDL mode (useful before Phase 1/2 releases):

```bash
node scripts/db/check-migration-rollback-safety.mjs --strict
```

The checker verifies:
- Strict `YYYYMMDDHHMMSS_name.sql` timestamp ordering with zero duplicate timestamps.
- Flags `DROP TABLE`, `DROP COLUMN`, `TRUNCATE`, and `ALTER COLUMN ... TYPE` statements so reviewers verify expand-and-contract compliance and snapshot readiness before merge.

## 5. Staging Rollback Rehearsal Procedure

Rehearse rollback readiness before any release containing schema changes:

1. **Snapshot Staging Baseline:** Record the exact Supabase backup/PITR timestamp (or run `pg_dump --schema-only` / logical snapshot on local/staging).
2. **Apply Candidate Migrations:**
   ```bash
   pnpm run db:reset
   pnpm run db:test
   ```
3. **Verify Backwards Compatibility:** Confirm that existing application queries and pgTAP test suites pass against the new schema.
4. **Rehearse Rollback Path:**
   - **Application Rollback Check:** Point the previous commit's application build at the migrated staging database and verify `/`, `/projects`, `/events`, `/search`, `/dashboard`, and `/api/health/sync` return `200` with zero schema errors.
   - **Forward-Fix Check:** For any new RPC or RLS policy, draft and test the exact revert SQL (`CREATE OR REPLACE FUNCTION` restoring previous body, or `DROP POLICY` + `CREATE POLICY`) inside a rolled-back `BEGIN; ... ROLLBACK;` transaction on staging:
     ```sql
     begin;
     -- Apply candidate revert SQL here
     -- Re-run verification query / pgTAP smoke assertion
     rollback;
     ```
   - **PITR Verification (Monthly / Pre-Major Release):** Restore the staging snapshot into a branch/clone project and verify row counts across `profiles`, `memberships`, `projects`, `events`, `event_registrations`, and `contribution_score_events`.

## 6. Post-Rollback Verification Checklist

After executing any production forward-fix or rollback:

- [ ] `GET /api/health/sync` returns healthy status without database errors.
- [ ] All pgTAP RLS and privilege-hygiene suites pass against the recovered schema (`pnpm run db:test`).
- [ ] Public routes (`/`, `/projects`, `/events`, `/search`, `/contribute`, `/leaderboard`) load with `200 OK` and zero private-data leakage.
- [ ] Authenticated member flows (`/dashboard`, `/dashboard/contributions`, event registration) function without 5xx errors.
- [ ] Post-incident note recorded with root cause, recovery duration (RTO), data impact (RPO), and follow-up test case.

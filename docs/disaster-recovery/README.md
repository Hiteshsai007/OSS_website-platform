# Disaster Recovery Exercise Procedure

> Repeatable disaster recovery exercise playbook for verifying end-to-end
> database and Storage backup, restoration, integrity validation, and RPO/RTO
> measurement (**PRD Section 32.3**; Issue `#39`).
>
> Related: [Backup & Restore Runbook](../BACKUP_RESTORE.md) ·
> [Exercise Record Template](./EXERCISE_TEMPLATE.md)

---

## 1. Prerequisites and Safety Guardrails

- **Isolated non-production target only:** Run drills exclusively against a local
  Docker Supabase stack (`pnpm run db:start`) or a dedicated non-production
  staging clone (`TARGET_ENV=staging --allow-remote-nonprod`).
- **Required tooling:** Bash, PostgreSQL 17 client (`pg_dump`, `pg_restore`,
  `psql`), `sha256sum` (or `shasum`/`openssl`), `curl`, Node.js, and Supabase CLI
  (when testing local Docker stack lifecycle).
- **Zero secret leaks:** Export `DATABASE_URL` and `SUPABASE_SECRET_KEY` via
  shell environment only inside a secure operator session; never commit backup
  directories or `.env` files to Git.
- **Honest timing:** Record real UTC wall-clock start and end timestamps. Never
  estimate or backfill unmeasured RPO/RTO figures.

---

## 2. Ten-Step Repeatable Exercise Procedure

You can run steps 1–9 interactively with the orchestrator script
`scripts/backup/run-recovery-exercise.sh`, or step through each command manually
to capture audit screenshots/logs.

### Automated Orchestrator (Local / Isolated Non-Production)

```bash
export TARGET_ENV="local"
export DATABASE_URL="postgresql://postgres:<local-db-password>@127.0.0.1:54322/postgres"
export SUPABASE_URL="http://127.0.0.1:54321"
export SUPABASE_SECRET_KEY="<local-supabase-secret-key>"
export APP_URL="http://localhost:3000"

bash scripts/backup/run-recovery-exercise.sh \
  --env "$TARGET_ENV" \
  --source-db-url "$DATABASE_URL" \
  --target-db-url "$DATABASE_URL" \
  --source-supabase-url "$SUPABASE_URL" \
  --target-supabase-url "$SUPABASE_URL" \
  --app-url "$APP_URL" \
  --work-dir /secure/oss-backups/drills \
  --confirm RESTORE \
  --non-interactive
```

### Manual Step-by-Step Walkthrough

1. **Create database and Storage backups:**
   Record the recoverable snapshot boundary `T_snapshot_boundary` (conservatively
   `T_backup_start` in UTC before `pg_dump` or Storage exports begin) and run
   `scripts/backup/backup-database.sh` and `scripts/backup/backup-storage.sh`
   into a fresh drill directory. Record `T_backup_completed` separately when both
   complete.
2. **Verify backup integrity:**
   Run `scripts/backup/verify-backup.sh --backup-dir <db-backup-dir>` and
   `scripts/backup/verify-backup.sh --backup-dir <storage-backup-dir>`. Confirm
   `SHA256SUMS`, `metadata.json`, `pg_restore --list`, and `storage-manifest.json`
   all return exit code `0`.
3. **Prepare isolated recovery environment:**
   For local drills on an explicitly **disposable** local stack only (never a
   shared or staging database with unbacked-up data), reset or recreate a clean
   target database (`pnpm run db:reset`, which **destroys existing local data**
   and replays baseline migrations, or provision a fresh disposable PostgreSQL
   container/schema), recording `T_recovery_start`. Note: `db:stop` / `db:start`
   alone preserve prior volume data and do not wipe state.
4. **Restore database:**
   Run `scripts/backup/restore-database.sh` with `--env local` (or `staging`) and
   `--confirm RESTORE`. Verify exit code `0`.
5. **Restore Storage objects:**
   Run `scripts/backup/restore-storage.sh` against the isolated target URL so all
   three private buckets (`recruitment-resumes`, `issue-attachments`,
   `event-gallery-media`) and every object path are rebuilt cleanly.
6. **Verify database integrity:**
   Run `scripts/backup/verify-restoration.sh` against the restored database to
   check `SELECT 1`, migration count, domain table row counts, valid foreign keys,
   and `pg_class.relrowsecurity = true`. Optionally run `pnpm run db:test` on
   disposable local stacks to verify all pgTAP RLS assertions.
7. **Verify Storage integrity:**
   Pass `--storage-dir <storage-backup-dir> --verify-checksums` to
   `verify-restoration.sh` to confirm every private bucket has `public = false`,
   expected object count, and matching re-downloaded SHA-256 digests.
8. **Run application smoke tests:**
   Start the app (`pnpm dev` or `pnpm start`) pointed at the recovered local/staging
   environment and confirm `GET /` and `GET /api/health/sync` return `200`, auth
   login works, and a sample private attachment or gallery signed URL resolves.
9. **Record recovery duration:**
   Capture `T_recovery_complete` (UTC) immediately after step 8 sign-off and
   compute total elapsed minutes/seconds (`T_recovery_complete - T_recovery_start`).
10. **Calculate achieved RPO and RTO & file exercise record:**
    - `Achieved RPO = T_simulated_failure - T_snapshot_boundary` (where `T_snapshot_boundary`
      is the database transaction snapshot / conservative `T_backup_start`, NOT
      `T_backup_completed`; Storage RPO is bounded separately by the Storage sync window)
    - `Achieved RTO = T_recovery_complete - T_recovery_start`
    - Copy [Exercise Record Template](./EXERCISE_TEMPLATE.md) into a dated file
      (for example `docs/disaster-recovery/YYYY-MM-DD-exercise.md`), fill in exact
      observed metrics and failures/remediations, and submit for Core Team review.

# Backup and Disaster Recovery Runbook

> Authoritative operational runbook for backing up, verifying, and restoring
> the OSS Club Platform database, Supabase Storage objects, and configuration
> (**PRD Section 32**; Issue `#39`).
>
> Related: [PRD](./PRD.md) · [Migration Rollback](./MIGRATION_ROLLBACK.md) ·
> [Data Retention](./DATA_RETENTION.md) · [Database Schema](./DATABASE_SCHEMA.md) ·
> [CI/CD](./CI_CD.md) · [Governance Sign-Offs](./GOVERNANCE_SIGNOFFS_AND_MVP_ACCEPTANCE.md) ·
> [DR Exercise Guide](./disaster-recovery/README.md)

---

## 1. Architecture and Scope

### 1.1 Components Requiring Backup and Recovery Protection

| Component | Source of Truth | Backup Mechanism | Notes |
| --- | --- | --- | --- |
| **PostgreSQL 17 database** (`public`, `auth`, `storage` schemas) | Hosted Supabase PostgreSQL (`supabase/config.jsonc` `major_version: 17`, 72 migrations) | Hosted daily snapshots / PITR (when provisioned) + independent logical `pg_dump` | Includes identity, RBAC, memberships, events, certificates, recruitment, issues, discussions, audit logs, and storage metadata. |
| **GitHub read-through cache** (`github_*` tables) | GitHub (`lib/github-*`) | Re-seeded on restore; rebuildable via `/api/cron/reconcile?force=1` | Disposably cached from GitHub webhooks and scheduled reconciliation, though preserved in dumps to avoid cold-cache outages. |
| **Supabase Storage binary objects** | Private S3-backed object store | Separate Storage object sync (`scripts/backup/backup-storage.sh`, S3 `aws s3 sync` / `rclone`) | **Excluded from Supabase database backups and PITR.** Only `storage.buckets` and `storage.objects` metadata exist inside PostgreSQL. |
| **Database schema, RLS policies & pgTAP suite** | Git (`supabase/migrations/`, `supabase/tests/`, `supabase/config.jsonc`) | Version-controlled Git repository | Applied cleanly via `supabase db reset` / `supabase db push --remote`. |
| **Application code & CI/CD automation** | Git (`app/`, `lib/`, `scripts/`, `.github/workflows/`) | Version-controlled Git repository + Vercel builds | Stateless Next.js 16.5.0 App Router deployment; rebuilt from Git on cutover. |
| **Configuration & secrets** | Club secret stores (Vercel Env, GitHub Environments, Club password vault) | Encrypted offline break-glass copy managed separately by club leads | **Never** stored in Git and **never** bundled unencrypted alongside database dumps. |

### 1.2 Supabase Storage Buckets Audited in Repository

All three buckets declared across `supabase/migrations/` are **private (`public = false`)**:

1. **`recruitment-resumes`** (`supabase/migrations/20261201000010_recruitment_management.sql`):
   - `file_size_limit`: 5 MiB (`5242880` bytes), MIME allowlist: `['application/pdf']`.
   - Object path format: `<applicant_user_uuid>/<cycle_uuid>/<uuid>.pdf`.
   - Access controls: RLS policies restricting uploads/deletes to owning applicant and reads to applicant or `recruitment.manage` / `recruitment.decide` staff; GDPR/DPDP retention cleanup via `data_retention_storage_deletions`.
2. **`issue-attachments`** (`supabase/migrations/20261204000005_repository_issue_tracker.sql`):
   - `file_size_limit`: 10 MiB (`10485760` bytes), MIME allowlist: PNG, JPEG, WebP, PDF, plain text, Markdown, JSON.
   - Object path format: `<repository_uuid>/<issue_uuid>/<uuid>-<sanitized_filename>`.
   - Access controls: Private bucket accessed server-side via `createSupabaseSecretClient()` after API-level RLS visibility verification, generating short-lived signed download URLs.
3. **`event-gallery-media`** (`supabase/migrations/20261204000007_event_feedback_and_galleries.sql`):
   - `file_size_limit`: 10 MiB (`10485760` bytes), MIME allowlist: JPEG, PNG, WebP, AVIF.
   - Object path format: `events/<event_uuid>/<album_uuid>/<uuid>.<ext>`.
   - Access controls: Private bucket; direct object mutations restricted to AAL2 MFA-verified event managers (`public.can_manage_events_mfa()`); public visitor views use signed URLs filtered by moderation/consent rules.

### 1.3 Audit Status Summary (Current Repository State)

- **Local development:** `supabase/config.jsonc` targets PostgreSQL 17 with S3-compatible Storage enabled locally. `pnpm run db:reset` replays migrations cleanly from Git (`supabase/migrations/*.sql`) and is a **schema replay**, not a backup of runtime user data.
- **Hosted Supabase environment:** **Not yet provisioned.** Tracking in Issue `#35` (club-owned staging/production Vercel & Supabase accounts, hosted tier selection, and secrets setup remain open operational dependencies).
- **Backup scripts & runbooks:** Previously missing (`#39`); now implemented under `scripts/backup/` and documented here.

---

## 2. Backup Strategy and Supabase Capabilities

### 2.1 Verified Official Supabase Backup & Recovery Capabilities

Based on official Supabase documentation (`supabase.com/docs`), platform backup guarantees depend strictly on plan tier and add-ons:

| Capability | Free Plan | Pro Plan | Team Plan | Enterprise Plan |
| --- | --- | --- | --- | --- |
| **Automated Daily DB Backups** | **None** | Last **7 days** | Last **14 days** | Up to **30 days** |
| **Point-in-Time Recovery (PITR)** | Unavailable | Paid add-on (requires >= Small compute) | Paid add-on (requires >= Small compute) | Paid add-on / custom |
| **PITR Retention Windows** | N/A | 7 / 14 / 28 days (hourly add-on billing) | 7 / 14 / 28 days | Custom |
| **Supabase Storage Objects** | **Excluded** | **Excluded** | **Excluded** | **Excluded** |
| **Edge Functions / Auth Settings / API Keys** | **Excluded** | **Excluded** | **Excluded** | **Excluded** |

Key architectural constraints from Supabase documentation:

1. **Database backups do NOT cover Storage objects.** Daily backups and PITR capture PostgreSQL tables (including `storage.buckets` and `storage.objects` metadata pointers) only. If a file is removed from S3-backed Supabase Storage, restoring an older database snapshot restores broken metadata pointers unless Storage files are restored independently.
2. **Free plan projects have zero automated backups.** Projects on the Free tier must rely exclusively on scheduled off-site `pg_dump` / `supabase db dump` exports until upgraded.
3. **Permanent project deletion destroys all platform backups.** Deleting a Supabase project permanently erases its automated backups and Storage objects. Independent off-site encrypted copies are mandatory to survive account compromise or accidental project deletion.
4. **Local `supabase db reset` != backup/restore.** Resetting local Docker PostgreSQL drops existing runtime data and replays versioned SQL migrations.

### 2.2 Implemented Capabilities vs. Proposed Production Policies

| Control | Current Status in Repository | Proposed Production Target (Blocked on `#35`) |
| --- | --- | --- |
| **Database automated snapshots** | Unconfigured (no hosted Supabase project selected yet) | Supabase **Pro+** with automated daily backups enabled |
| **Continuous WAL / PITR** | Unconfigured (requires hosted Pro + Small+ compute add-on) | Enable PITR add-on (`>= 7d` WAL retention) to support `<= 1h` RPO |
| **Off-site logical DB backups** | Implemented via `scripts/backup/backup-database.sh` (local/staging/non-prod ready) | Automated encrypted off-site `pg_dump -Fc` to club-owned cold object storage |
| **Independent Storage object backups** | Implemented via `scripts/backup/backup-storage.sh` + SHA-256 manifest | Hourly/daily incremental S3 sync (`aws s3 sync` / `rclone`) to separate region/provider |
| **Backup verification & integrity checks** | Implemented via `scripts/backup/verify-backup.sh` + `backup-verify.yml` CI syntax/mock tests | Automated daily checksum + test-restore validation into ephemeral staging container |
| **Encryption in transit & at rest** | PostgreSQL TLS + HTTPS Storage API in scripts; off-site file encryption documented below | Enforce `sslmode=verify-full` / `require`; encrypt off-site archives via KMS or `age`/GPG |
| **Access control & ownership** | Role-based runbook documented; DB secret keys never echoed by scripts | Separate read-only backup credentials; club-controlled secret manager with MFA |

### 2.3 Encryption, Retention, and Access Control Standards

- **Proposed retention policy (once hosted infrastructure is provisioned):**
  - **Hourly off-site Storage delta sync & PITR WAL:** 7 to 14 days minimum.
  - **Daily encrypted full database + Storage snapshots:** 30 days.
  - **Monthly pre-release / milestone archive:** 6 months (excluding expired PII purged under [Data Retention Policy](./DATA_RETENTION.md) so legally deleted user data is not resurrected unintentionally).
- **Data deletion / DPDP reconciliation note:** During total source-project loss,
  in-database deletion tables (`data_retention_storage_deletions`, audit rows) after
  `T_backup_timestamp` are lost with the source instance. Maintain an independent,
  append-only external erasure journal (for example, WORM archival export emitted on
  each `/admin/privacy` completion and `/api/cron/data-retention` run). Before
  authorizing cutover after restoring an older snapshot, replay all post-backup
  erasure entries from that external journal; if no independent journal exists for the
  outage window, automated erasure reconciliation cannot be completed and cutover
  **must remain blocked** until Data Protection / Governance review clears affected
  records.
- **Encryption:**
  - *In transit:* All PostgreSQL connections must enforce TLS (`?sslmode=require` or `verify-full` for remote hosts); Storage API calls use HTTPS.
  - *At rest:* Hosted Supabase encrypts disks at rest; independent off-site backup bundles produced by `scripts/backup/` must be encrypted (for example with `age` or `gpg --symmetric --cipher-algo AES256`) before uploading outside trusted local admin hardware, using `umask 077` / `chmod 700` locally.
- **Access restrictions:** Backup read credentials and off-site decryption keys must be separated (`db_backup_reader` or `SUPABASE_DB_PASSWORD` restricted to Core Team Technical Leads) and rotated upon leadership handover (**PRD Section 38.3**).

---

## 3. Database Backup Procedures

### 3.1 Tooling Options

1. **Repository Automation (recommended for repeatable logical backups & drills):**
   `scripts/backup/backup-database.sh` wraps `pg_dump`, prevents silent overwrites, redacts credentials from logs and metadata, writes `metadata.json` (`created_at_utc`, target environment, redacted host, format, size, SHA-256), and generates `SHA256SUMS`.
2. **Supabase CLI (linked remote project or Free tier manual export):**
   Supabase CLI exports schema only by default, so export roles, schema, and
   application data separately and restore in exact dependency order
   (`roles.sql` -> `schema.sql` -> `data.sql` on an empty target DB):
   ```bash
   supabase db dump --remote="$SUPABASE_DB_URL" -f roles.sql --role-only
   supabase db dump --remote="$SUPABASE_DB_URL" -f schema.sql
   supabase db dump --remote="$SUPABASE_DB_URL" -f data.sql --data-only
   # Restore order into empty recovery DB:
   psql "$TARGET_DATABASE_URL" -v ON_ERROR_STOP=1 --single-transaction -f roles.sql
   psql "$TARGET_DATABASE_URL" -v ON_ERROR_STOP=1 --single-transaction -f schema.sql
   psql "$TARGET_DATABASE_URL" -v ON_ERROR_STOP=1 --single-transaction -f data.sql
   ```
3. **Native PostgreSQL 17 CLI (`pg_dump` preserving object ACLs):**
   ```bash
   pg_dump -Fc --no-owner "$SOURCE_DATABASE_URL" -f platform.dump
   ```

### 3.2 Reproducible Database Backup Steps

```bash
export TARGET_ENV="local"
export DATABASE_URL="postgresql://postgres:<password>@127.0.0.1:54322/postgres"

bash scripts/backup/backup-database.sh \
  --env "$TARGET_ENV" \
  --db-url "$DATABASE_URL" \
  --output-root /secure/oss-backups/db
```

The script automatically:

1. Validates required tooling (`pg_dump`, `sha256sum` or fallback) and rejects missing/malformed Postgres URLs.
2. Creates a unique timestamped directory `<output-root>/db-<env>-<YYYYMMDDTHHMMSSZ>` and exits with code `4` if the destination already exists (preventing silent overwrites).
3. Streams into a `.part` staging file and atomically promotes to `database.dump` only on clean `pg_dump` exit.
4. Computes SHA-256 digests (`SHA256SUMS`) and records secret-free `metadata.json`.

### 3.3 Verifying Database Backup Integrity

Always run integrity verification immediately after creating a backup and again before selecting it for restoration:

```bash
bash scripts/backup/verify-backup.sh --backup-dir /secure/oss-backups/db/db-local-20261209T120000Z
```

`verify-backup.sh` validates:

- Required metadata (`metadata.json`) parses cleanly and records a UTC timestamp.
- Every artifact listed in `SHA256SUMS` exists and matches its SHA-256 digest.
- Custom `.dump` archives pass `pg_restore --list` structural TOC validation (and plain `.sql` / `.sql.gz` files pass non-empty/gzip/SQL validation).

---

## 4. Database Restoration Procedures

> **Critical Safety Rule:** Never execute a first-time restore or unverified dump against production. Always restore into an **isolated target** first (local Docker Supabase stack, Supabase Database Branch, or dedicated staging/recovery Postgres instance).

### 4.1 Prerequisites

- Matching PostgreSQL client major version (`17`, matching `supabase/config.jsonc`).
- Verified backup bundle (`verify-backup.sh` exit code `0`).
- Target connection string for an **isolated non-production database** (`local`, `recovery`, or `staging`).
- Explicit confirmation token (`--confirm RESTORE`).

### 4.2 Preparing an Isolated Recovery Environment

For a local drill on an explicitly **disposable** local stack (destroys existing
local data volumes/state — never run against shared or staging data):

```bash
pnpm run db:reset
# Recreates clean local PostgreSQL 17 schemas on 127.0.0.1:54322
```

(Note: `pnpm run db:stop` / `pnpm run db:start` preserve prior local volume data and do not wipe existing tables.)

For a hosted/staging recovery test, provision a fresh isolated recovery database or Supabase Branch and supply `--allow-remote-nonprod` alongside non-production guard variables:

```bash
export TARGET_ENV="staging"
export PRODUCTION_SUPABASE_URL="https://<prod-ref>.supabase.co"
export PRODUCTION_PROJECT_REF="<prod-ref>"
export TARGET_DATABASE_URL="postgresql://postgres:<staging-password>@db.<staging-ref>.supabase.co:5432/postgres"
```

### 4.3 Executing Database Restoration

```bash
export TARGET_DATABASE_URL="postgresql://postgres:<local-password>@127.0.0.1:54322/postgres"

bash scripts/backup/restore-database.sh \
  --env local \
  --backup-dir /secure/oss-backups/db/db-local-20261209T120000Z \
  --confirm RESTORE \
  --non-interactive
```

Safety guards built into `restore-database.sh`:

1. Re-runs `verify-backup.sh` automatically before touching the target database.
2. Resolves effective `libpq` destination settings and refuses `hostaddr` overrides, `service` overrides, multi-host authorities/lists, conflicting `PGHOST`/`PGDATABASE` overrides, production environment names (`prod`/`production`/`live`), or matching `PRODUCTION_*` URLs/refs (exit code `3`).
3. Writes database credentials to a restrictive temporary `0600` `PGPASSFILE` cleaned up on exit so passwords never appear in child-process CLI arguments.
4. Refuses remote (non-loopback) targets unless `--allow-remote-nonprod` is explicitly passed.
5. Requires explicit `--confirm RESTORE` (plus interactive confirmation unless `--non-interactive` is specified).
6. Preserves object-level `GRANT`/`REVOKE` ACLs (custom and plain `--clean --if-exists` dumps) and runs `pg_restore` / `psql` inside `--single-transaction` so a mid-restore error rolls back cleanly instead of leaving partial DDL/DML changes on the target. Ensure required Supabase roles exist beforehand (`--role-only` dump when restoring onto a fresh non-Supabase Postgres instance).

### 4.4 Post-Restoration Database Checks

After restoration completes, verify schema, migrations, effective privileges, and baseline row counts:

```bash
# 1. Automated domain, migration count, FK, RLS, ACL & baseline row-count check
bash scripts/backup/verify-restoration.sh \
  --env local \
  --db-url "$TARGET_DATABASE_URL" \
  --no-storage \
  --backup-dir /secure/oss-backups/db/db-local-20261209T120000Z

# 2. Full pgTAP RLS and privilege test suite (on disposable local/recovery DB)
pnpm run db:test
```

Verify manually if needed:

- `SELECT count(*) FROM supabase_migrations.schema_migrations;` matches expected migration count (`72` as of this writing).
- All `public` tables have `relrowsecurity = true` in `pg_class`.
- Core tables (`profiles`, `memberships`, `projects`, `events`, `event_registrations`, `certificates`, `recruitment_applications`, `issues`, `audit_logs`) report expected row counts and zero constraint violations.

---

## 5. Storage Backup and Restoration

> **Reminder:** Restoring a PostgreSQL backup **never** restores binary files stored in Supabase Storage buckets. It restores only the `storage.buckets` and `storage.objects` database rows pointing to those paths.

### 5.1 Exporting / Backing Up Storage Objects

Using repository automation (Supabase Storage REST API, preserving exact `<bucket>/<object_path>` layout and generating `storage-manifest.json` + `SHA256SUMS`):

```bash
export TARGET_ENV="local"
export SUPABASE_URL="http://127.0.0.1:54321"
export SUPABASE_SECRET_KEY="<local-or-nonprod-secret-key>"

bash scripts/backup/backup-storage.sh \
  --env "$TARGET_ENV" \
  --supabase-url "$SUPABASE_URL" \
  --buckets "recruitment-resumes,issue-attachments,event-gallery-media" \
  --output-root /secure/oss-backups/storage
```

For large hosted buckets once S3 credentials are configured in Supabase Dashboard (**Storage > Configuration > S3**):

```bash
aws s3 sync s3://recruitment-resumes /secure/oss-backups/s3/recruitment-resumes \
  --endpoint-url "https://<project-ref>.storage.supabase.co/storage/v1/s3"
aws s3 sync s3://issue-attachments /secure/oss-backups/s3/issue-attachments \
  --endpoint-url "https://<project-ref>.storage.supabase.co/storage/v1/s3"
aws s3 sync s3://event-gallery-media /secure/oss-backups/s3/event-gallery-media \
  --endpoint-url "https://<project-ref>.storage.supabase.co/storage/v1/s3"
```

### 5.2 Restoring Storage Objects and Preserving Paths

Run `scripts/backup/restore-storage.sh` against the isolated target Supabase project after database restoration:

```bash
bash scripts/backup/restore-storage.sh \
  --env local \
  --backup-dir /secure/oss-backups/storage/storage-local-20261209T120500Z \
  --target-url "http://127.0.0.1:54321" \
  --confirm RESTORE \
  --non-interactive
```

Restoration behavior:

1. Validates every file on disk against `storage-manifest.json` and `SHA256SUMS` before uploading.
2. Enforces non-production target protection, requires an explicit `TARGET_SUPABASE_SECRET_KEY` when targeting a different project than the source, and requires `--confirm RESTORE`.
3. Checks every target bucket BEFORE uploading and aborts if any existing bucket is `public = true`; creates missing buckets strictly with `public = false` and configured MIME/size limits.
4. Uploads each file to `<target>/storage/v1/object/<bucket>/<original_path>`, preserving user-UUID/cycle-UUID, repo/issue-UUID, and `events/<event>/<album>` paths verbatim so database pointers (`resume_path`, `issue_attachments.storage_path`, `event_gallery_photos.storage_path`) resolve immediately.

### 5.3 Handling Private Buckets and Access Policies

- Never toggle any of the three platform buckets to `public: true` during or after restoration; doing so would expose private applicant resumes, internal issue files, or unconsented event photos without authorization.
- Storage uploads and administrative integrity checks use `SUPABASE_SECRET_KEY` (server-side service role) strictly inside protected scripts/routes.
- Verify that signed URL generation succeeds after restore for `recruitment-resumes`, `issue-attachments` (`GET /api/issues/[issueId]/attachments`), and `event-gallery-media` without allowing anonymous unauthenticated fetches (`HTTP 400`/`403`/`404`).

---

## 6. Recovery Verification Checklist

Execute all checks via `scripts/backup/verify-restoration.sh` (plus application smoke verification):

- [ ] **Database connectivity:** `psql "$TARGET_DATABASE_URL" -c "SELECT 1;"` succeeds over TLS (remote) or local socket.
- [ ] **Schema & migrations:** `supabase_migrations.schema_migrations` count matches repository baseline (`supabase/migrations/*.sql`).
- [ ] **Table existence & row counts:** Expected rows present in `profiles`, `memberships`, `projects`, `events`, `event_registrations`, `certificates`, `recruitment_applications`, `issues`, `contribution_score_events`, and `audit_logs`.
- [ ] **Foreign-key integrity:** Zero unvalidated (`convalidated = false`) foreign-key constraints in `pg_constraint`; zero dangling application/attachment references where objects are missing.
- [ ] **RLS & privilege hygiene:** Every table in `public` has RLS enabled (`relrowsecurity = true`) and `pnpm run db:test` pgTAP assertions pass on isolated drills.
- [ ] **Storage bucket existence & privacy:** `recruitment-resumes`, `issue-attachments`, and `event-gallery-media` exist and report `public = false`.
- [ ] **Storage object counts & checksum validation:** Live bucket object counts match `storage-manifest.json` and re-downloaded sample/all objects match expected SHA-256 digests (`verify-restoration.sh --storage-dir ... --verify-checksums`).
- [ ] **Authentication & application smoke tests:**
  - `GET /` returns HTTP `200` and renders club home content.
  - `GET /api/health/sync` returns HTTP `200` with JSON health state.
  - Public routes (`/projects`, `/events`, `/contribute`, `/leaderboard`, `/privacy`) load cleanly.
  - Authenticated session sign-in, AAL2 admin gate, and private Storage signed-URL download succeed without 5xx errors.
  - GitHub cache reconciliation (`/api/cron/reconcile?force=1`) runs cleanly if GitHub App credentials are configured.

---

## 7. Recovery Ownership (Role-Based Responsibilities)

Responsibilities are assigned by operational role rather than personal accounts so continuity survives club leadership transitions (**PRD Section 38.3**):

| Role | Typical Club Officer Placeholder | Primary Responsibilities During Incident / Drill |
| --- | --- | --- |
| **Incident Commander** | Club President or Acting Technical Lead | Declares incident severity, freezes risky deploys/migrations, assigns operators, approves cutover/reopening, signs off postmortem. |
| **Database Recovery Operator** | Technical Lead (Backend / Infrastructure) | Selects verified backup or PITR timestamp, provisions isolated recovery DB, runs `restore-database.sh` and `verify-restoration.sh`, confirms FK/RLS/DPDP deletion consistency. |
| **Storage & Application Verification Operator** | Core Team Infrastructure Maintainer | Runs `restore-storage.sh`, validates bucket privacy and object SHA-256 parity, triggers Vercel/app redeploy or smoke checks (`/api/health/sync`, auth, signed URLs), runs `/api/cron/reconcile?force=1`. |
| **Communication and Documentation Owner** | Secretary / Vice President / Communications Lead | Logs UTC timeline timestamps for RPO/RTO tracking, notifies affected stakeholders cleanly (without leaking secrets or PII), compiles incident postmortem or DR exercise report. |

---

## 8. Incident Response Runbook

Follow **PRD Section 32.3** sequentially during an active data-loss or corruption incident:

1. **Incident declaration:** Confirm data loss, corruption, or ransomware/accidental DDL; Incident Commander assigns roles, logs `T_incident_detected`, and freezes maintenance/deployments (`.github/workflows/db-migrate.yml` and Vercel deploys).
2. **Backup & recovery-point selection:** Identify `T_last_good` immediately before corruption using Supabase PITR logs (if enabled) or latest verified off-site backup verified via `verify-backup.sh`. Record `T_backup_timestamp`.
3. **Isolated recovery environment preparation:** Bring up an isolated recovery PostgreSQL instance + Storage project (never overwrite the live target in place until validated).
4. **Database restoration:** Execute `restore-database.sh` (or Supabase Dashboard PITR restore into a clone/recovery branch), recording `T_restore_started` and `T_db_restored`.
5. **Storage restoration:** Execute `restore-storage.sh` (or `aws s3 sync`) to restore missing/corrupted objects across `recruitment-resumes`, `issue-attachments`, and `event-gallery-media`; verify bucket `public = false`.
6. **Application & data integrity validation:** Run `verify-restoration.sh` (with
   `--backup-dir` and `--storage-dir ... --verify-checksums`), run smoke tests
   (`/`, `/api/health/sync`, `/projects`, `/events`, `/dashboard`, signed URL download),
   and replay post-`T_backup_timestamp` DPDP erasure entries from the independent
   external deletion journal. If no external erasure journal covers the post-backup
   window, halt here — cutover cannot be approved until governance reconciliation
   completes.
7. **Recovery approval:** Incident Commander reviews validation outputs from Database
   + Application Verification operators and confirms DPDP erasure reconciliation before
   authorizing traffic cutover.
8. **Service restoration & monitoring:** Switch application environment pointers / promote recovery project, run `POST /api/cron/reconcile?force=1`, record `T_service_restored`, and monitor `/api/health/sync`, Sentry/logs, and webhook error counts for 2 hours.
9. **Postmortem:** Complete an incident record using the format in [DR Exercise Template](./disaster-recovery/EXERCISE_TEMPLATE.md), capturing root cause, actual RPO, actual RTO, failures encountered, and preventive GitHub issues.

---

## 9. RPO and RTO Targets

### 9.1 Definitions and PRD Targets

| Objective | PRD Section 32.2 Target | Meaning | Formula During Incident / Exercise |
| --- | --- | --- | --- |
| **RPO (Recovery Point Objective)** | **1 hour** | Maximum acceptable age of committed data lost in a disaster | `RPO = T_incident_or_cut - T_latest_verified_recoverable_point` |
| **RTO (Recovery Time Objective)** | **4 hours** | Maximum elapsed duration from incident declaration to verified service restoration | `RTO = T_service_restored_approved - T_incident_declared` |

### 9.2 Measurement Rules and Honest Infrastructure Status

- **Why daily snapshots alone cannot meet a 1-hour RPO:** Automated Pro/Team/Enterprise daily snapshots run once every ~24 hours (`RPO <= 24h`). Achieving `RPO <= 1h` requires **Supabase PITR** (continuous WAL archiving, available as a paid add-on requiring >= Small compute) **plus** hourly Storage object synchronization for user uploads.
- **Current verification status: UNVERIFIED.**
  - No hosted Supabase production or staging project is provisioned yet (blocked on Issue `#35`).
  - No Supabase paid tier or PITR add-on has been selected.
  - Only mocked shell/CLI/HTTP verification tests have run in CI/sandbox environments without Docker or live hosted PostgreSQL; real end-to-end RPO and RTO cannot be claimed until an end-to-end isolated live drill is executed and logged in `docs/disaster-recovery/`.

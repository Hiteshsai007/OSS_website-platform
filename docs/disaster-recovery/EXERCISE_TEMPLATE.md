# Disaster Recovery Exercise Record Template

> Copy this template for each executed recovery drill (for example,
> `YYYY-MM-DD-staging-drill.md`). Never fabricate timestamps, row counts,
> checksums, or RPO/RTO figures.
>
> Runbook: [Backup & Restore Runbook](../BACKUP_RESTORE.md) ·
> Procedure: [DR Exercise Guide](./README.md)

## 1. Exercise Metadata

| Field | Value |
| --- | --- |
| **Exercise Date (UTC)** | `YYYY-MM-DD` |
| **Operator (Role / Identifier)** | `<Database / Verification Operator Role>` |
| **Incident Commander Reviewer** | `<Incident Commander Role>` |
| **Target Environment** | `<local \| staging \| isolated-recovery>` (never production) |
| **Scenario Simulated** | `<e.g., Accidental table drop / DB + Storage full restore>` |
| **Database Backup Identifier** | `<db-env-YYYYMMDDTHHMMSSZ>` |
| **Storage Backup Identifier** | `<storage-env-YYYYMMDDTHHMMSSZ>` |
| **Recoverable Snapshot / Backup Start (UTC)** | `YYYY-MM-DDTHH:MM:SSZ` |

## 2. Recovery Timeline and RPO / RTO Measurements

| Milestone | UTC Timestamp | Notes |
| --- | --- | --- |
| Recoverable snapshot / backup start (`T_backup`) | `YYYY-MM-DDTHH:MM:SSZ` | Recorded from `metadata.json` (`backup_started_at_utc`) |
| Backup & verification finished (`T_backup_done`) | `YYYY-MM-DDTHH:MM:SSZ` | Recorded separately from recoverable boundary |
| Simulated failure / incident declaration (`T_start`) | `YYYY-MM-DDTHH:MM:SSZ` | Start of RTO clock |
| Isolated environment ready (`T_env_ready`) | `YYYY-MM-DDTHH:MM:SSZ` | |
| Database restoration completed (`T_db_done`) | `YYYY-MM-DDTHH:MM:SSZ` | Elapsed: `<mm:ss>` |
| Storage restoration completed (`T_storage_done`) | `YYYY-MM-DDTHH:MM:SSZ` | Elapsed: `<mm:ss>` |
| Verification & smoke tests approved (`T_complete`) | `YYYY-MM-DDTHH:MM:SSZ` | End of RTO clock |

| Objective | PRD Target | Measured Value | Target Met? |
| --- | --- | --- | --- |
| **Achieved RPO** (`T_start - T_backup`) | `<= 1 hour` | `<measured duration>` | `<Yes \| No \| N/A>` |
| **Achieved RTO** (`T_complete - T_start`) | `<= 4 hours` | `<measured duration>` | `<Yes \| No>` |

## 3. Validation Results

| Verification Check | Tool / Command | Result (`PASS \| FAIL \| SKIPPED`) | Observed Metrics |
| --- | --- | --- | --- |
| Database backup integrity (`SHA256SUMS` + `pg_restore --list`) | `verify-backup.sh` | | |
| Storage backup integrity (`SHA256SUMS` + manifest) | `verify-backup.sh` | | |
| Database connectivity & migrations (`schema_migrations`) | `verify-restoration.sh` | | Migration count: `` |
| Core table row counts vs pre-backup baseline | `verify-restoration.sh` | | |
| Foreign-key constraint validation | `verify-restoration.sh` | | Unvalidated FKs: `` |
| Row Level Security enabled + pgTAP suite | `verify-restoration.sh` / `pnpm run db:test` | | |
| Private buckets exist (`public = false`) | `verify-restoration.sh` | | Buckets verified: `recruitment-resumes, issue-attachments, event-gallery-media` |
| Storage object counts & SHA-256 verification | `verify-restoration.sh --verify-checksums` | | Objects checked: `` |
| App smoke (`GET /`, `GET /api/health/sync`, auth, signed URL) | `curl` / browser | | |

## 4. Failures Encountered

- `<List every error, bottleneck, permission issue, missing binary, or data mismatch observed during the drill, or state "None observed." after actual execution.>`

## 5. Corrective Actions and Sign-Off

| Action Item | Owner Role | Linked Issue | Target Date |
| --- | --- | --- | --- |
| `<Remediation task>` | `<Role>` | `#` | `YYYY-MM-DD` |

- **Drill Verdict:** `<PASS \| PASS WITH FINDINGS \| FAIL>`
- **Reviewer Sign-Off & Date (UTC):** `<Role> — YYYY-MM-DDTHH:MM:SSZ`

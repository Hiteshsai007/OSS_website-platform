# Release process — environments, approvals, secrets, rollback

The deployment approval model for staging and production (issue #35, PRD 24 /
38.3). Provisioning the actual club-owned accounts is organizational; this
document is the configuration contract those environments must satisfy.

## Environments

| Environment | Purpose | Data | URL |
| --- | --- | --- | --- |
| Development | Local + PR previews | seed/synthetic | localhost / preview URLs |
| Staging | Pre-release verification | **sanitized clone only** (see below) | staging URL (after #35 provisioning) |
| Production | Live service | real member data | production domain |

## Deployment approval gates

1. **PR → staging:** automatic. Required checks (Verify, Database, E2E,
   Lighthouse, security suites) must pass; branch protection enforces it.
   Staging deploys on every merge to `main`.
2. **Staging → production:** manual approval. In Vercel: create a
   `production` Environment with *Required Reviewers* = repository
   administrators (2 reviewers recommended), promote a release from staging
   after smoke verification (`smoke.yml` + `/api/health`).
3. **Hotfix path:** the same promotion flow, with the incident record
   (`docs/security/INCIDENT_RECORD_TEMPLATE.md`) linked in the promotion notes.

Configure the Vercel project with two Projects or one project + two
Environments; GitHub Environment `production` (with required reviewers) gates
the deploy workflow. Secrets are scoped per environment — never shared.

## Secret sets (names only — never commit values)

| Secret | Development | Staging | Production |
| --- | --- | --- | --- |
| `SUPABASE_URL` / `NEXT_PUBLIC_SUPABASE_URL` | local stack | staging project | production project |
| `SUPABASE_SECRET_KEY` | local service key | staging service key | production service key |
| `CRON_SECRET` | dev value | staging value | production value |
| `RESEND_API_KEY` / `RESEND_FROM_EMAIL` | placeholder | staging sender | **verified club sender** (#40) |
| `GITHUB_APP_ID` / `GITHUB_APP_PRIVATE_KEY` / `GITHUB_WEBHOOK_SECRET` | test app | staging app | club App (#42) |
| `TURNSTILE_SITE_KEY` / `TURNSTILE_SECRET_KEY` | skipped w/o keys | staging keys | production keys |
| `SENTRY_DSN` | unset (log-only) | staging DSN | production DSN |

Rotation: rotate immediately on any exposure (`docs/SECURITY.md` ownership
matrix); each environment's keys are independent so rotation is scoped.

## Rollback steps

1. **Application:** Vercel → Deployments → promote the previous known-good
   deployment to production (one click; no rebuild).
2. **Database:** migrations are expand-only and reversible per
   `docs/MIGRATION_ROLLBACK.md`; roll back a bad migration by deploying the
   forward fix, or restore from the documented backup path
   (`docs/BACKUP_RESTORE.md`) only for catastrophic cases.
3. **Verify:** `/api/health` returns `ok`; `smoke.yml` passes on the rolled-back
   deployment; record the rollback in the incident record if one is open.

## Sanitized staging data

Staging must never contain real member PII. Before copying production →
staging: run the DPDP erasure/anonymisation jobs for `profiles` contact data,
recruitment resumes, and auth emails (`docs/DATA_RETENTION.md`), replace
emails with `@staging.invalid` addresses, and clear private buckets. The
exact scrub script belongs to the provisioning work on this issue.

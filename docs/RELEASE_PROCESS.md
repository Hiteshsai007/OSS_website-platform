# Release process (staging, approval, rollback)

Issue #41 requires the release process itself to be gated: staging
validation, production approval, tagged releases with changelog, health
checks, and rollback. CI enforces what it can; the human gates below are
mandatory and recorded on the release.

## 1. Pre-release validation

1. `main` is green: Verify, Database (migration linearity + pgTAP), E2E
   (Playwright), Security (secret scan, dependency review, audit), CodeQL,
   Scorecard, workflow-security, smoke and PR-conventions checks all pass.
2. Staging deploy happens via the protected `staging` environment
   (`db-migrate.yml` gates production migrations behind GitHub Environments).
3. Staging validation checklist (run against the staging URL):
   - Smoke suite passes against staging (`smoke.yml` supports `SITE_URL`).
   - The critical-journey E2E suite passes against staging
     (see `docs/E2E_TESTING.md`).
   - Background jobs: `/api/jobs/process` processes and acknowledges
     heartbeat jobs (`background_jobs` rows complete).
   - Email: Resend webhook receives test events; digest messages send from
     staging (sandboxed sender domain only).
   - Storage: upload → scan → promote works; quarantine rejects
     disallowed types.

## 2. Production release approval

- Releases are cut from a green `main` commit only.
- **No self-approval.** The approving reviewer must differ from the author of
  the change set (required code-owner review on `main` already enforces one
  approval; the release approver must not be the release author).
- Required approvers: one code owner (per `CODEOWNERS`) **plus** the release
  maintainer listed in `docs/GITHUB_WORKFLOW.md` (Authorized maintainers).
- The approval is recorded as a comment on the release PR or the release
  discussion, stating the staging validation result.

## 3. Tagging and changelog

- `release-drafter.yml` maintains the draft release notes from merged PR
  labels; the release maintainer edits and publishes the release, which
  creates the protected version tag (`v*` tags are protected by
  `.github/branch-protection/rulesets/`).
- `CHANGELOG.md` is updated in the same release commit or PR.

## 4. Production rollout and health checks

1. Database migrations run through `db-migrate.yml` with the `production`
   environment approval (environment protection rules gate the job).
2. Deploy the application.
3. Post-deploy: `smoke.yml` (`workflow_dispatch` with the production
   `SITE_URL`) must pass; check the Admin → Platform health screen
   (job retries/dead jobs, webhook lag) and `/api/cron/*` health routes.

## 5. Rollback

### Database (migrations)

Follow `docs/MIGRATION_ROLLBACK.md`. Never edit an applied migration —
forward-fix with a new migration. `scripts/db/check-migration-rollback-safety.mjs`
guards destructive patterns in CI.

### Application

1. Re-deploy the previous known-good release tag (the tag protection keeps
   tags immutable).
2. If the release added new background job types or webhooks, disable their
   automation (`*_ENABLED` repository variables) before rolling back so old
   code does not receive new payloads.
3. Re-run the smoke suite against the rolled-back deployment.
4. Record the rollback (release discussion + `docs/OPERATIONS_MANUAL.md`
   incident log) with cause, impact, and follow-up.

## Related automation

| Concern | Automation |
| --- | --- |
| CI gates | `ci.yml`, `db-check.yml`, `e2e.yml`, `security.yml`, CodeQL, Scorecard |
| Migration safety | `scripts/db/check-migration-rollback-safety.mjs`, `docs/MIGRATION_ROLLBACK.md` |
| Deploy gating | `db-migrate.yml` GitHub Environments |
| Health checks | `smoke.yml`, `/api/jobs/health`, `/api/cron/status` |
| Release notes | `release-drafter.yml`, `CHANGELOG.md` |

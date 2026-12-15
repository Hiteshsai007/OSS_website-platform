# Access handover checklist

How club-owned access replaces personal accounts (issue #35, PRD 24). Each
item is a *transfer of control*, verifiable without recording any secret in
this repository.

## Accounts to transfer

| Account | Purpose | Transfer to | Verify |
| --- | --- | --- | --- |
| GitHub organization | repository ownership | club org + team `maintainers` | repo shows org owner; `gh repo view` |
| Vercel | deployments | club team | team dashboard lists the project |
| Supabase | database/auth/storage | club org | org members list; billing owner |
| Resend | email sending | club org | verified domain under org |
| Cloudflare Turnstile | abuse protection | club account | site keys listed |
| Domain registrar/DNS | domain control | club account | DNS records editable |
| Sentry (optional) | error tracking | club org | project listed under org |

## Steps per account

1. Invite the club-owned owner account (email from #40 — not recorded here).
2. Transfer ownership/billing to that account.
3. Remove personal accounts from owner roles (keep one club mentor as backup).
4. Rotate every credential the personal account could see (see
   `docs/RELEASE_PROCESS.md` secret names) — rotation is scoped per
   environment.
5. Re-run `smoke.yml` and `/api/health` after each rotation.
6. Record the transfer date + verifying role in the private operations
   register (never in this repository).

## Post-handover verification

- [ ] No personal account is the sole owner of any production system
- [ ] All secrets rotated after the transfer
- [ ] Required reviewers on the `production` environment are club roles
- [ ] Backup/restore access works for the new owners (see `docs/BACKUP_RESTORE.md`)
- [ ] The security ownership matrix (`SECURITY.md`) matches the real team roles

## Secrets policy

Secrets are configured in GitHub Environment secrets and Vercel Environment
variables only. They are never committed, never pasted into issues/PRs, and
never recorded in documents — this checklist records *names and roles*, not
values.

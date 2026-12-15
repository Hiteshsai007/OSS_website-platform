# Security incident record template

Copy this template into `docs/security/incidents/YYYY-MM-DD-<slug>.md` when a
security incident occurs (issue #37). Distinct from the disaster-recovery
runbook (`docs/BACKUP_RESTORE.md` §7–§8 covers platform-loss scenarios; this
record is for security events: exploitation, data exposure, credential leaks,
abuse). Severity scale and remediation deadlines: see `SECURITY.md`.

## Record

- **Incident ID:** SEC-YYYY-NNN
- **Date detected:**
- **Date(s) of activity:**
- **Severity:** Critical / High / Medium / Low (per SECURITY.md)
- **Reporter:**
- **Incident owner (role):** (per the security ownership matrix in SECURITY.md)

## Summary

Two to four sentences: what happened, to whom it matters.

## Impact

- **Accounts/records affected:** (number or "none identified")
- **Data classes involved:** (credentials, PII, private resumes, …)
- **Confidentiality / Integrity / Availability effect:**

## Timeline (UTC)

| Time | Event |
| --- | --- |
| | Detected |
| | Triaged |
| | Contained |
| | Eradicated |
| | Recovered |

## Indicators

- IPs, user agents, account IDs, request paths, job/audit-log references
  (`list_audit_logs`), webhook deliveries, commit SHAs.

## Response

- **Containment:**
- **Eradication:**
- **Recovery:**
- **Communication:** (members, GitHub advisory, authorities if required — DPDP)

## Follow-ups

- [ ] Fixes filed as issues (link)
- [ ] Test coverage for the exploited path
- [ ] Detection improvement (rule, alert, monitor)
- [ ] Postmortem meeting held / written (see docs/BACKUP_RESTORE.md §8 format)

## Postmortem link

(blank until written)

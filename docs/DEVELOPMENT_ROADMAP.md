# Development Roadmap

The [Product Requirements Document](./PRD.md) is the authoritative scope and sequencing source. This roadmap maps its delivery phases; it does not authorize omitted features or override security requirements.

| Phase | Objective | Representative scope | Status |
|---|---|---|---|
| 0 | Repository audit and foundation | App/tooling, design system, environment validation, Supabase migrations, CI/deployment | In progress |
| 1 | Core platform foundation | Public website, authentication, profiles, RBAC, membership lifecycle, admin foundation, audit | In progress |
| 2 | Open-source ecosystem | Read-only GitHub integration, projects, proposals, contribution requests, task boards, recognition | Not started |
| 3 | Club operations | Events, registration review, manual attendance, certificates, recruitment, alumni, announcements, CMS | In progress |
| 4 | Community and partnerships | Discussions/moderation, sponsor directory and management, analytics | Not started |
| 5 | Production hardening | Security/RLS, accessibility, performance, monitoring, recovery and release readiness | Not started |

## Current implementation boundary

The current implementation contains UI shells and initial identity/RBAC schema.
It does not yet satisfy end-to-end acceptance criteria for authentication,
membership, GitHub sync, projects, events, or administration. Track detailed
requirement statuses in [implementation status](./IMPLEMENTATION_STATUS.md) and
formal Phase 1 MVP release-gate and KPI definitions in
[governance sign-offs and MVP acceptance](./GOVERNANCE_SIGNOFFS_AND_MVP_ACCEPTANCE.md).

## Non-negotiable exclusions

- No learning-resource or LMS routes/features.
- No direct messaging or chat.
- No QR event attendance.
- No GitHub write operations from the website.
- No microservices.

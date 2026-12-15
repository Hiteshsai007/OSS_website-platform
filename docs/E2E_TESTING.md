# End-to-end testing (Playwright)

Issue #41 requires critical-journey E2E coverage on top of the unit (Vitest)
and database (pgTAP) suites. This document describes the suite layout, how to
run it, and what runs where.

## Layout

- `playwright.config.ts` — Chromium project; starts `pnpm start` against the
  production build with placeholder Supabase credentials (mirroring
  `.github/workflows/e2e.yml`).
- `tests/e2e/home.spec.ts`, `forms.spec.ts`, `accessibility.spec.ts` —
  robust-UI journeys: homepage and section navigation, client-side form
  validation, keyboard access, reduced-motion behaviour. These run in CI on
  every pull request.
- `tests/e2e/journeys.spec.ts` — the backend-dependent critical journeys
  (registration, admin auth boundary, certificate verification, event
  registration, contribution request). They **skip** unless
  `E2E_SUPABASE_URL` points at a real, seeded stack.

## Running locally

```bash
corepack pnpm install
corepack pnpm build
corepack pnpm test:e2e                 # robust-UI suite (placeholder backend)
corepack pnpm test:e2e -- --ui         # interactive runner
```

## Running the critical journeys against a seeded stack

```bash
corepack pnpm db:start                 # Supabase local stack (Docker)
corepack pnpm db:reset                 # migrations + demo data
corepack pnpm dev                      # in one terminal
E2E_SUPABASE_URL=http://127.0.0.1:54321 \
E2E_SUPABASE_PUBLISHABLE_KEY=<local-anon-key> \
E2E_BASE_URL=http://localhost:3000 \
corepack pnpm test:e2e                 # journeys run instead of skipping
```

The same environment variables enable the suite against a staging deployment
(see `docs/RELEASE_PROCESS.md` for the staging validation gate).

## Journey inventory (PRD sections 25 and 35)

| Journey | Spec | Status |
| --- | --- | --- |
| Registration | `journeys.spec.ts` | Automated (seeded stack) |
| Admin auth boundary / publishing | `journeys.spec.ts` | Automated (seeded stack) |
| Certificate verification | `journeys.spec.ts` | Automated (seeded stack) |
| Event registration/attendance | `journeys.spec.ts` | Automated (seeded stack) |
| Contribution request | `journeys.spec.ts` | Automated (seeded stack) |
| GitHub linking | pgTAP + Vitest (`linking`, webhooks) | Backend automation; UI flow rides the seeded-stack suite as it stabilises |
| Membership invitation | pgTAP (`membership_lifecycle`) + admin unit tests | Backend automation |
| Project proposal / recruitment | Vitest pages + recruitment units; pgTAP gates | Backend automation |
| Homepage/navigation/forms/a11y | `home.spec.ts`, `forms.spec.ts`, `accessibility.spec.ts` | **Runs in CI** |

Live Resend delivery tests are opt-in (issue #41, criterion 2): the helper and
payload suites mock the provider; a live-send harness is gated on
`RESEND_API_KEY` and `RESEND_TEST_TO` in `tests/integration/` and must only run
against disposable inboxes, never production recipients.

## Maintenance rules

- Never weaken an assertion to make a journey pass; fix the product or the
  selector.
- Backend journeys must assert deterministic outcomes (success **or**
  validation errors), never crash pages.
- New features ship with their journey here when the feature lands.

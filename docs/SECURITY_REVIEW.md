# Security review records

Dated reviews of security-relevant subsystems (issue #37). Each record states
what was reviewed, the findings, the compensating controls, and the residual
risk accepted. Re-review after any change to the reviewed subsystem.

## CSRF review — server actions and mutations (2026-12-12)

**Scope.** Every state-changing surface: Next.js server actions (contact
inquiry, recruitment submission, membership actions, admin actions), custom
API route handlers (`app/api/**`), and Supabase mutations made with the user's
session.

**Findings and controls.**

1. **Server actions** — Next.js performs its own origin/host verification on
   every server-action POST (`Origin` must match `Host`), rejecting cross-site
   posts before application code runs. This is framework-enforced and cannot be
   disabled per-action. ✔
2. **Session cookies** — Supabase auth cookies are `SameSite=Lax` and set over
   `Secure` in production, so they are not sent on cross-site POSTs. ✔
3. **Session verification** — server-side mutations go through
   `requireVerifiedUser()` / `getClaims()` in `proxy.ts`; there is no
   cookie-only trust path. ✔
4. **API routes** — mutating handlers (webhooks, cron) authenticate with
   HMAC signatures or `CRON_SECRET` bearer tokens, not cookies, so a browser
   CSRF vector does not apply. ✔
5. **Defense in depth** — Zod validation on every input, Turnstile on
   risk-sensitive public forms, per-endpoint rate limiting
   (`lib/security/rate-limit.ts`), and permission checks (`has_permission`)
   server-side on all admin mutations. ✔

**Residual risk (accepted).** Server-action origin verification depends on the
framework; a regression in Next.js itself is tracked upstream. Re-review this
record when the Next.js major version changes.

## CSP review (2026-12-12)

**Scope.** `buildContentSecurityPolicy()` in `lib/security/headers.ts`,
applied to every route in production.

**Findings.** A nonce-based strict CSP would require middleware-rewritten HTML
and is breakage-prone with Next.js inline bootstrap scripts. The shipped policy
keeps `'unsafe-inline'` for `script-src`/`style-src` (required by the Next
runtime) and pins everything else: no `object`/`base` abuse, no form exfiltration
to foreign origins, no framing (`frame-ancestors 'none'`), connections limited to
our origin, Supabase, and the Turnstile challenge frame.

**Residual risk (accepted).** `'unsafe-inline'` in `script-src` means script
injection would not be blocked by the CSP alone — mitigated by React's escaping,
Markdown sanitisation, `X-Content-Type-Options: nosniff`, and the absence of
`dangerouslySetInnerHTML` on user content. A nonce-based upgrade is filed as
follow-up work before public launch.

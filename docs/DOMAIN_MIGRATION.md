# Domain migration plan

How to move the platform to the club's official domain (issue #35, PRD 24).
The concrete domain name is set by the club (#40) — this plan is the
mechanics.

## Redirect map

Canonical host: the official club domain (e.g. `oss.example-club.org` —
placeholder until #40). All legacy hosts 301 to the canonical host.

| From | To | Status |
| --- | --- | --- |
| `*.vercel.app` deployment URLs | canonical host | redirect via Vercel domain config |
| `www.<canonical>` | `<canonical>` (apex) | 301, configured at the DNS/Vercel layer |
| legacy path changes | new paths | add to `next.config.ts` `redirects()` as they occur |

`metadataBase`, Open Graph tags, `app/sitemap.ts` and `app/robots.ts` already
derive canonical URLs from `NEXT_PUBLIC_SITE_URL` — update that variable when
the domain lands; no code change needed.

## Migration steps

1. **DNS:** point the apex + `www` at the Vercel project; enable Vercel-managed
   TLS (automatic).
2. **Vercel:** add the domains to the production project; set
   `NEXT_PUBLIC_SITE_URL=https://<canonical>`; redeploy.
3. **Supabase Auth:** add `https://<canonical>/auth/callback` (and the
   `intent=github-link` / `google-link` callback URLs) to the Auth redirect
   allowlist; remove preview-only entries if policy requires.
4. **OAuth apps:** update the GitHub App callback URL and the Google OAuth
   authorized redirect URIs to the new domain.
5. **Redirects:** enable the 301 map above for old hosts (keep at least 180
   days for search equity).
6. **Verify:** `smoke.yml`, `/api/health`, `app/sitemap.ts` output, and search
   console ownership transfer.
7. **HSTS:** already shipped (`lib/security/headers.ts`) — `includeSubDomains`
   means every subdomain must be live before the first HTTPS visit under the
   new apex.

## Rollback

DNS TTLs: set to 300 seconds (5 min) for the week around the migration. Roll
back by repointing DNS to the previous host and reverting
`NEXT_PUBLIC_SITE_URL`.

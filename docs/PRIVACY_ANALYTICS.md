# Privacy-Focused Website Analytics (Plausible & Umami)

The OSS Club Platform supports optional, cookie-less public website traffic
analytics using **Plausible** or **Umami**, configured independently from
internal club/business analytics (membership counts, contribution metrics,
event attendance, and governance dashboards).

## Why Separate from Business Analytics?

- **Public traffic analytics (Plausible / Umami)** measures aggregated public
  page views and referrers on public pages (`/`, `/projects`, `/events`,
  `/announcements`, `/sponsors`, `/team`, `/privacy`) without cookies,
  cross-site tracking, or personal identifiers.
- **Internal club / business analytics** runs strictly on first-party Supabase
  data inside authorized member/admin dashboards and is never sent to external
  analytics vendors.

## Privacy & Security Safeguards

Implemented in `lib/privacy-analytics.ts` and `components/analytics/privacy-analytics.tsx`:

1. **Disabled by default:** No external script is loaded unless
   `NEXT_PUBLIC_PRIVACY_ANALYTICS_PROVIDER` and its required provider variables
   are explicitly set to valid non-placeholder values.
2. **HTTPS-only script URLs:** Non-HTTPS (`http:`, `javascript:`, `data:`)
   script URLs are rejected at configuration time.
3. **Excluded private routes & SPA event filtering:** Analytics scripts never
   load on `/dashboard/*`, `/admin/*`, `/auth/*`, `/login`, `/register`,
   `/forgot-password`, `/reset-password`, `/verify-email`, or
   `/membership/accept`. In addition, automatic SPA collection is disabled
   (`data-auto-track="false"`, `data-exclude-search="true"`, and
   `data-exclude-hash="true"` for Umami; `script.manual.js` with `data-exclude`
   for Plausible) and `<PrivacyAnalytics />` emits sanitized pathname-only
   pageviews exclusively on eligible public routes so client-side navigation
   never leaks private routes or query tokens.
4. **Do Not Track (DNT) respected:** Browsers advertising `DNT: 1` (or `yes`)
   never load the analytics script, and Umami additionally receives
   `data-do-not-track="true"`.

## Configuration

### Option A: Plausible (recommended default)

```bash
NEXT_PUBLIC_PRIVACY_ANALYTICS_PROVIDER=plausible
NEXT_PUBLIC_PLAUSIBLE_DOMAIN=oss-svit.org
# Optional: override to use a club-hosted Plausible instance (must be HTTPS;
# use script.manual.js so SPA navigation stays filtered by PrivacyAnalytics)
NEXT_PUBLIC_PLAUSIBLE_SCRIPT_URL=https://stats.oss-svit.org/js/script.manual.js
```

When `NEXT_PUBLIC_PLAUSIBLE_SCRIPT_URL` is omitted, the loader defaults to
`https://plausible.io/js/script.manual.js`.

### Option B: Umami (self-hosted or Umami Cloud)

```bash
NEXT_PUBLIC_PRIVACY_ANALYTICS_PROVIDER=umami
NEXT_PUBLIC_UMAMI_WEBSITE_ID=11111111-1111-4111-8111-111111111111
NEXT_PUBLIC_UMAMI_SCRIPT_URL=https://analytics.oss-svit.org/script.js
```

Both `NEXT_PUBLIC_UMAMI_WEBSITE_ID` (UUID) and `NEXT_PUBLIC_UMAMI_SCRIPT_URL`
(HTTPS URL) are required when `umami` is selected.

# Browser Support & Responsive Validation

Support policy and validation matrix for the OSS Club Platform (**PRD §26.4**
responsive design, **§26.6** browser compatibility, **§31.1** performance
targets). Issue #38.

## Support policy

Officially support the **latest two stable versions** of:

| Browser | Engine | Notes |
| --- | --- | --- |
| Google Chrome | Blink | Primary development target |
| Microsoft Edge | Blink | Chromium-based; treated as Chrome + Edge-specific surface checks |
| Mozilla Firefox | Gecko | |
| Apple Safari | WebKit | macOS and iOS (same engine) |

**Internet Explorer is not supported** (PRD §26.6). Older-than-two-stable
versions are best-effort only.

Major releases must undergo cross-browser validation (PRD §26.6) using the
manual checklist below; results are recorded in the Evidence table.

## Responsive design

Desktop, tablet, and mobile are supported equally (PRD §26.4). Layouts use
Tailwind v4 breakpoints (defaults; no overrides in `app/globals.css`):

| Token | Min width | Representative devices |
| --- | --- | --- |
| `sm` | 640 px | Large phones (landscape) |
| `md` | 768 px | Tablets (portrait) |
| `lg` | 1024 px | Tablets (landscape), small laptops |
| `xl` | 1280 px | Laptops / desktops |
| `2xl` | 1536 px | Large desktops |

Lighthouse validates the two representative form factors defined in
`.github/lighthouse/config*.json`:

- **Mobile**: 360 × 640 @2x, mobile emulation, simulated 4G + 4× CPU throttle.
- **Desktop**: 1350 × 940 @1x, desktop preset.

## Automated evidence (CI)

| Surface | Tool | Coverage | Where |
| --- | --- | --- | --- |
| Rendering + performance + accessibility at mobile size | Lighthouse CI | `/` and `/projects`, 3 runs each, budgets enforced | `.github/lighthouse/config.json` |
| Rendering + performance + accessibility at desktop size | Lighthouse CI | `/` and `/projects`, 3 runs each, budgets enforced | `.github/lighthouse/config-desktop.json` |
| Functional journeys | Playwright (Chromium) | End-to-end suite | `.github/workflows/e2e.yml`, `e2e/` |
| Component behaviour | Vitest + jsdom | 148 test files | `pnpm test` |

Chromium-engine automation (Chromium E2E + Lighthouse) plus jsdom unit tests
are the per-PR baseline. Gecko (Firefox) and WebKit (Safari) runs are covered
by the manual checklist below for major releases; Playwright supports
`firefox`/`webkit` projects and can be enabled for them once cross-engine
runner capacity exists.

## Manual cross-browser checklist (per major release)

Record date, tester, and build for each completed cell. `n/a` only where the
journey is not part of the release.

| Journey | Chrome | Edge | Firefox | Safari (macOS) | Safari iOS | Chrome Android |
| --- | --- | --- | --- | --- | --- | --- |
| Public homepage + theme toggle persistence | ☐ | ☐ | ☐ | ☐ | ☐ | ☐ |
| Projects directory + search/filter | ☐ | ☐ | ☐ | ☐ | ☐ | ☐ |
| Member directory (Members + Alumni views) | ☐ | ☐ | ☐ | ☐ | ☐ | ☐ |
| Contact form (validation + CAPTCHA fallback) | ☐ | ☐ | ☐ | ☐ | ☐ | ☐ |
| Sign-in / sign-up / password recovery | ☐ | ☐ | ☐ | ☐ | ☐ | ☐ |
| Event registration | ☐ | ☐ | ☐ | ☐ | ☐ | ☐ |
| Member dashboard + notifications bell | ☐ | ☐ | ☐ | ☐ | ☐ | ☐ |
| Admin entry + moderation forms | ☐ | ☐ | ☐ | ☐ | ☐ | ☐ |

## Implementation baseline (what makes the matrix pass)

- **Modern baseline**: ES2020+ output transpiled by Next.js; no legacy
  polyfills for IE or pre-Chromium Edge.
- **CSS**: custom properties for theming (supported across the matrix);
  `:focus-visible`, `@media (prefers-reduced-motion)`, CSS grid/flexbox.
- **Fonts**: self-hosted via `next/font` at build time — no runtime dependency
  on external font CDNs (avoids Safari/Firefox third-party font blocking
  differences).
- **Images**: `next/image` with fixed dimensions; remote avatars render with
  `unoptimized` + `referrerPolicy="no-referrer"` and reserved sizes to prevent
  layout shift (see `docs/WEB_VITALS.md`).
- **Viewport**: single responsive meta viewport; no user scaling disabled
  (Lighthouse `meta-viewport: error` gate).

## Maintenance

- Update the two-stable-versions list when a new stable ships and re-run the
  manual checklist before tagging the next release.
- Any new interactive surface (dialog, drag-and-drop, virtualized list) must
  state its browser floor in the PR description and land with keyboard and
  reduced-motion behaviour in the same PR.

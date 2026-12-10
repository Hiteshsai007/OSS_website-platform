# Motion layer (Loopsii-inspired) — implementation record

Status: **implemented** — Stage 1 (reveals, split text, counters, hover lift) and
Stage 2 (floating cards, subtle parallax), replacing the previous ad-hoc
IntersectionObserver reveals with a single GSAP system.

This document is the Phase 1 audit, the plan, the file list, the kill switch and
the Phase 5 validation evidence for the motion work described in
`loopsii_design_animation_implementation_guide_v2.md`.

**Kill switch (one line):**

```ts
// lib/motion/motion-config.ts
export const MOTION_ENABLED = false;
```

With it set to `false` no reveal, split-text, float, parallax, counter or hover
effect is registered and the page renders exactly as before this change.

---

## 1. Audit (Phase 1)

| Item | Finding |
| --- | --- |
| Framework | Next.js **16.5.0** (App Router, Turbopack build, `cacheComponents`, `partialPrefetching`), React 19.3.1, TypeScript strict, Tailwind CSS v4 |
| Entry page | `app/page.tsx` (RSC) → `components/homepage/homepage-view.tsx` (RSC, renders every section) |
| Existing motion before this change | `components/motion/reveal.tsx` (IntersectionObserver fade/slide used by the homepage sections and `app/projects/[slug]`), `components/motion/hero-grid.tsx` (2D canvas hero fallback), `components/motion/spotlight-card.tsx` (colour-only hover), GridScan WebGL hero. |
| Animation libraries before | **None** — no GSAP, no Lenis, no `gsap.ticker` loop, no smooth-scroll library. Native scrolling only, plus a small `prefers-reduced-motion` reset in `app/globals.css`. |
| Smooth scrolling | None installed and **none added** (guide §5: never install a second smooth-scroll loop). Native scroll + ScrollTrigger is used. |
| GridScan component | `components/motion/grid-scan.jsx` (WebGL, dynamic `ssr: false` import) mounted by `components/motion/grid-scan-island.tsx`, styled by `components/motion/grid-scan.css`, rendered inside the hero of `components/homepage/homepage-view.tsx` |
| GridScan scope | **Hero-only**, not a fixed full-page background: absolutely positioned, `aria-hidden`, `pointer-events-none` layer inside `<section class="relative overflow-hidden border-b border-border bg-surface/40">`. |
| GridScan fallback | Phones (`< 768px`) and WebGL-unsupported browsers get `hero-grid.tsx` (2D canvas). Both are protected and unchanged. |
| Design tokens | `app/globals.css` has the full palette (`--background --foreground --muted --border --surface --surface-elevated --accent --accent-fg --accent-solid --accent-solid-hover --control-border --danger* --success* --warning*`), radii, `--shadow-elevated`, `--motion-fast/base/slow`, `--ease-out`. **No token was added or changed.** |
| Sections below GridScan (CMS order) | featured projects → github activity → upcoming events → announcements → pathways → about → core team → leaderboard → sponsors → achievements → community → CTA → footer |
| Baseline canvas count | **1** on desktop (GridScan WebGL) and **1** on phones (2D hero grid). Unchanged by this work. |
| Baseline hero screenshot | Captured before the change; the hero markup is byte-identical (see §4, check 1). |
| Baseline `ScrollTrigger.getAll().length` | 0 — ScrollTrigger did not exist before. After the change it is **36** on the homepage and stays 36 after navigating away and back (§4). |

### GridScan safety

* No GridScan file was created, edited or imported differently.
* The hero `<section>` and every GridScan ancestor carry **no** motion hook and
  receive **no** transform/filter/will-change: `MotionSection` is only used below
  the hero, and the hero itself is never wrapped (`main#main` is untouched).
* Reveals only `gsap.set()`/`gsap.to()` the marked descendants of each
  `MotionSection` root; nothing above them is animated.
* Floating cards animate an inner wrapper (`data-float`), never a card that
  already has a transform, and only at ≥768 px while in view.

## 2. Section → effect → stage mapping

| Existing element | Effect | Hook | Stage |
| --- | --- | --- | --- |
| `SectionHeader` headings (`h2`), CTA heading, about heading | lines rise out of a mask (SplitText `autoSplit`) | `data-split` | 1 |
| `SectionHeader` eyebrow / description | small fade-up reveal | `data-reveal="up"` | 1 |
| Every homepage section, the CTA and the footer | opacity + 32 px reveal, per-element batch triggers | `MotionSection` | 1 |
| Featured project cards | entrance directions (left/up), gentle independent float, no parallax on text | `data-reveal`, `data-float` | 1 + 2 |
| Event / pathway / announcement / sponsor / achievement cards | staggered entrance + transform-only hover lift | `data-reveal`, `data-hover-lift` | 1 |
| Leaderboard list + team block + Github activity list | staggered entrance | `data-reveal` | 1 |
| Leaderboard rank numbers (`#1`, `#2` …) | counter that restores the **exact** original text | `data-count` | 1 |
| GitHub activity header column | subtle parallax (0.05) | `data-parallax` | 2 |
| Footer brand column | fade-up reveal | `data-reveal` | 1 |

Deliberately **not** implemented:

* **Horizontal pin-scroll showcase** — no homepage row is wider than the
  viewport; forcing a pin would add a `pin-spacer` and big scroll jumps under a
  WebGL hero.
* **Stacking sticky cards** — the card grids are 3 columns of different heights;
  sticky behaviour would change layout (requires design sign-off).
* **Shape morphing, motion paths, custom cursor, WebGPU/sliders** — Stage 3,
  unsupported by the current content, and they would need separate performance
  sign-off.
* **Lenis / second scroll loop** — not present, not added.
* **`autoAlpha` / `visibility: hidden`** — never used; reveals are opacity-only.
* **Animating counters that are not on screen or not numbers** — `data-count`
  only wraps a real integer label and restores the original string.

## 3. Files created / modified

Created:

| File | Purpose |
| --- | --- |
| `lib/motion/motion-config.ts` | `MOTION_ENABLED` kill switch |
| `lib/motion/gsap-client.ts` | single lazy GSAP/ScrollTrigger/SplitText loader, media queries, in-view observer, hover-lift flag, refresh coalescing |
| `components/motion/motion-section.tsx` | client wrapper that scopes and batches every effect, with full teardown |
| `components/motion/motion.css` | transform-only hover lift + reduced-motion rules (no colours) |
| `components/motion/motion-section.test.tsx` | jsdom tests (visible without JS, kill switch, single registration, cleanup) |
| `lib/motion/gsap-client.test.ts` | runtime loader test (one load, one registration) |
| `scripts/motion/verify-motion.mjs` | in-browser Phase 5 harness |
| `docs/motion/README.md` | how to run the harness |
| `docs/MOTION_IMPLEMENTATION.md` | this record |

Modified (presentation only — no copy, layout, colour or token changes):

| File | Change |
| --- | --- |
| `components/homepage/homepage-view.tsx` | wraps each section below the hero in `MotionSection`; adds hooks to existing elements |
| `components/homepage/homepage-cta-section.tsx` | `data-split` on the existing heading |
| `components/ui/section-header.tsx` | `data-split` on the heading, `data-reveal` on eyebrow/description |
| `components/ui/card.tsx` | opt-in `motion="hover-lift"` prop (renders `data-hover-lift`) |
| `components/layout/site-footer.tsx` | footer becomes a `MotionSection` with a reveal on the brand column |
| `components/motion/reveal.tsx` | now a thin shim over `MotionSection` (same API, one motion system) |
| `app/globals.css` | imports the scoped motion CSS |
| `package.json`, `pnpm-lock.yaml` | `gsap@3.15.1`, `@gsap/react@2.1.2` |
| `.gitignore` | ignores the harness output folder |

**Not touched:** `components/motion/grid-scan.jsx`,
`components/motion/grid-scan.css`, `components/motion/grid-scan-island.tsx`,
`components/motion/grid-scan.test.tsx`,
`components/motion/grid-scan-island.test.tsx`,
`components/motion/hero-grid.tsx`, `components/motion/hero-grid-island.tsx`,
the hero block of `homepage-view.tsx`, `app/layout.tsx`, and the design tokens
in `app/globals.css`.

## 4. Validation evidence (Phase 5)

The two repository checks (run from the repo root):

```bash
# 1. GridScan + hero untouched — prints nothing
git diff --stat main -- \
  components/motion/grid-scan.jsx components/motion/grid-scan.css \
  components/motion/grid-scan-island.tsx components/motion/grid-scan.test.tsx \
  components/motion/grid-scan-island.test.tsx components/motion/hero-grid.tsx \
  components/motion/hero-grid-island.tsx app/layout.tsx
# → (empty)

# 2. No colour changes in added lines — prints nothing
git diff main -U0 -- . ':!pnpm-lock.yaml' | grep -E '^\+' | grep -v '^+++' \
  | grep -Ei '#[0-9a-f]{3,8}\b|rgba?\(|hsla?\(|oklch\(|gradient|box-shadow|background'
# → (empty)
```

Repository gates:

```text
pnpm type-check   → 0 errors
pnpm lint         → 0 errors
pnpm test         → 134 files, 698 tests passed
pnpm build        → ✓ compiled (Turbopack), all routes generated
```

(The sandbox has no network access for `next/font/google` and no Supabase, so
the build/verification run used a throwaway local font mock and
`VERIFY_LOCAL_FALLBACK=1`. Neither is committed; CI runs the real thing.)

Browser harness (`scripts/motion/verify-motion.mjs`, headless Chromium):

```text
PASS  GridScan stays mounted in the hero            {heroHasHook:false, gridScanPresent:true, ancestorTransformed:false}
PASS  hero carries no motion hook
PASS  no ancestor of GridScan is transformed
PASS  reveals start hidden below the fold (opacity only)      0
PASS  unrevealed content stays in the tab order               true
PASS  canvas count unchanged after scrolling                   1
PASS  everything scrolled past is revealed                     0
PASS  inline transforms cleared after reveal (CSS hover still works)
PASS  floating cards run only while in view
PASS  phones keep exactly one hero canvas                      1
PASS  floating cards are disabled below 768 px                 0
PASS  the motion layer adds no horizontal overflow in main/footer
PASS  reduced motion shows all content statically              0
PASS  reduced motion keeps the hover lift (data-motion) off    null
PASS  ScrollTrigger.getAll() is identical after navigating away and back   36 → 36
PASS  no JavaScript errors from the motion layer
16/16 checks passed
```

Additional behaviour checks (temporary fixture page, since the local database is
empty and the homepage's conditional sections render empty states):

* counters animate `0+ → … → 1,200+`, `#0 → #7`, `0 pts → 320 pts` and write the
  exact original string back; the held `min-width` is released when the tween
  completes;
* floating cards move ±10 px while in view, stop when scrolled off-screen and do
  not run at 375 px;
* parallax drifts with scroll and is absent under reduced motion;
* with JavaScript disabled every hook's text, cards and headings are visible and
  readable;
* mobile (375 px), tablet (768 px) and desktop (1440 px) lay out identically to
  the previous version.

## 5. Remaining issues

* Animated counters only run on elements that contain a digit. Text without a
  number is left untouched, so a future counter needs `data-count` on the
  element that holds the number.
* SplitText requires `gsap >= 3.13` (the lockfile pins `3.15.1`). Splitline
  headings get an `aria-label` with their plain text, added by SplitText itself.
* ScrollTrigger is only imported on the client, so the server bundle and RSC
  output are unchanged.
* On phones the reveal offsets are vertical only, to avoid horizontal overflow on
  full-width cards.

# Homepage UI/UX and motion implementation

Implemented from the attached **OSS Club Website — UI/UX Redesign & Motion PRD**.
Work remains on the session's fixed branch, `arena/b90d4c6c-oss-website-platform`.
No branch switch, deployment, schema change, or production fallback was introduced.

## Audit and implementation plan

The existing homepage is a server-rendered `HomepageView`, populated by
`app/page.tsx` with validated CMS content and public Supabase queries. Its default
section order is projects, GitHub activity, events, announcements, pathways,
about, team, leaderboard, sponsors, achievements, community, and CTA. Editors can
change ordering and visibility. This order and the CMS controls are preserved.

The existing brand uses green accents, dark/light theme tokens, Plus Jakarta
Sans, Bricolage Grotesque, and JetBrains Mono. These remain the visual foundation.
The header contains search, auth-aware actions, desktop/mobile navigation, and
theme controls; those behaviors remain intact.

The plan was to integrate the four supplied references at their prescribed
locations, adapt existing card content rather than create sample content, add a
scoped GSAP motion pass, harden progressive enhancement, and run the repository
checks plus browser validation.

## Placement and presentation

| Component | Placement | Content and behavior |
| --- | --- | --- |
| GridScan | Opening hero only | Behind approved CMS heading, description, CTAs, emblem, and existing contribution guide; green brand scan, overlay, capped DPR 1 on desktop / 0.75 on touch, webcam/gyro disabled. |
| FaultyTerminal | Bounded 400px layer at the start of the CMS sections, below the hero | Low-opacity, masked visual with no flicker and very low glitch/noise; no body-copy replacement. |
| MagicBento | Featured projects, upcoming events, announcements, and contribution pathways | `items` content slots retain actual records, badges, dates, links, and empty states. No nested clickable cards; existing Next Links remain keyboard controls. |
| CurvedLoop | Compact identity divider immediately before the footer | Full club and college names, one accessible text equivalent, no repeated announcements. Static identity line without JS or with reduced motion. |

The team, sponsors, achievements, and leaderboard keep their existing specialized
components and list semantics rather than being replaced with demo bento content.
The bento source's default demo records were removed. Supplied optional demo
visual implementations are retained as reference functionality but never selected
by the site adapters.

Homepage-scoped CSS establishes section rhythm, rounded surfaces, theme-aware
bento colors, readable overlays, and responsive card sizing. Existing global
product color tokens remain the source of truth. No root overflow clipping is
used to conceal layout problems.

## Motion and lifecycle

- `HomepageMotion` uses `useGSAP`, scoped to its root, with `gsap.matchMedia`.
- Header and hero content have short opacity/vertical entrances.
- Section headings and footer reveal once via ScrollTrigger. Card internals are
  not also animated by GSAP; MagicBento owns their entrance and hover behavior.
- Context and match-media cleanup revert timelines and ScrollTriggers on unmount.
- No global route-transition wrapper, scroll hijacking, or backend changes.
- Canvas implementations own their render loops. The site adapters additionally
  mount them only while onscreen, on a visible tab, and without reduced motion.
  GridScan runs on small/touch screens at a lower DPR with parallax/points
  disabled. FaultyTerminal remains desktop-only (at least 768px). Dynamic imports keep shaders off the
  initial server-render path. Unsupported/forbidden WebGL retains normal content
  and a CSS background; DPR is capped.
- Reduced-motion changes are observed at runtime and remove the canvas layers.
- CurvedLoop owns its SVG loop and offscreen observer. It is decorative and
  non-draggable here, with a readable static equivalent.

## Source adaptations and licensing

`components/motion/react-bits/` contains the supplied JavaScript reference
implementations and companion CSS, not replacement effects. They are kept as
`.jsx` to preserve the supplied source; typed application adapters are `.tsx`.
The React Bits license is retained in that directory. The upstream license was
reviewed through the official GitHub repository. These components are included
as part of the club application, not distributed as a standalone component kit.

Small source adaptations:

- Ref settings updates are committed in effects, satisfying the repository's
  React lint rules without changing the shader or interaction engines.
- MagicBento no longer emits a hidden intro attribute in server HTML; its layout
  effect enables the intro only when enhancement support is available.
- Observer support is checked before enabling the bento engine. Reduced-motion
  changes reinitialize it. Grid rows grow to fit real content, not fixed demo
  descriptions.
- WebGL acquisition catches policy-blocked contexts and falls back safely.
- Demo fallback items were removed. Optional image handling retains an explicit
  decorative-image lint exception; site cards do not use it.

The official `greensock/GSAP` README and package import guidance were inspected
via GitHub. Packages are imported through their supported npm entry points; no
vendor clone or duplicate build output was added.

## Files

Modified:

- `components/homepage/homepage-view.tsx`: effect composition and existing data to
  bento items, with unchanged CMS sorting, visibility, content, and actions.
- `components/homepage/homepage-view.test.tsx`: placement, ordering, and pathway
  link regressions in addition to existing live-module tests.
- `components/layout/site-header.tsx`: structurally hide desktop theme/auth
  controls on mobile, preventing conflicting display classes from crowding out
  the mobile menu. Auth logic remains unchanged.
- `components/layout/dev-setup-banner.tsx`: wrap long configuration identifiers
  at 320px rather than overflowing the page.
- `app/globals.css`: import homepage-scoped presentation rules.
- `app/layout.tsx`: serve the same font families locally with the same font
  variables and preload policy.
- `next.config.ts`: allow Arena's `*.e2b.app` development preview origin.
- `package.json`, `pnpm-lock.yaml`: required motion dependencies only.

Added:

- `components/motion/homepage-motion.tsx`
- `components/motion/homepage-visuals.tsx`
- `components/motion/magic-bento.tsx`
- `components/motion/use-media-query.ts`
- `components/motion/webgl-context.ts`
- `components/motion/homepage.css`
- `components/motion/homepage-effects.test.tsx`
- `components/motion/react-bits/{GridScan,FaultyTerminal,MagicBento,CurvedLoop}.{jsx,css}`
- `components/motion/react-bits/LICENSE.md`
- `public/assets/fonts/`: three Latin variable WOFF2 fonts, their original SIL
  licenses, and provenance README (Fontsource 5.3.1).
- This report.

Dependencies: `gsap@3.15.1`, `@gsap/react@2.1.2`,
`@hugeicons/react@1.1.10`, `@hugeicons/core-free-icons@4.4.0`.
Only pnpm changed the application dependency graph and lockfile.

## Validation results

| Check | Result |
| --- | --- |
| `pnpm install --frozen-lockfile` before changes | Passed |
| `pnpm lint` | Passed, no errors or warnings |
| `pnpm type-check` | Passed |
| `pnpm test` | Last full run before the placement rollback: **114 files, 538 tests passed**; current rollback validation: 11 targeted tests passed |
| Targeted homepage/effects tests | 11 tests passed |
| `git diff --check` | Passed |
| `pnpm build` | Compilation and TypeScript passed; production prerender is blocked by missing Supabase configuration |

The first build attempt also exposed a pre-existing Google Fonts network
requirement. This was resolved by self-hosting the same font families; the final
build no longer requests Google Fonts.

Chromium/Playwright checks against the live development server:

- No document horizontal overflow at **320, 375, 430, 768, 1024, 1440, 1920px**,
  with normal motion and reduced motion. Mobile cards are single-column.
- Header search and menu stay within the viewport. Mobile menu opens, closes
  with Escape, and retains working navigation; light/dark switching works.
- Reduced motion has zero canvases, visible cards, and full static identity.
- A runtime preference change removes the canvases.
- Policy-blocked/unavailable WebGL leaves the main heading and links usable.
- Navigating to projects and back produces no page errors.
- With JavaScript disabled at 320px, the heading, pathway cards, and identity
  remain visible, with no horizontal overflow.
- No JavaScript/hydration/shader errors observed. The known `/api/auth/me` **503**
  is caused by the missing Supabase configuration, not the visual components.

Browser tooling and screenshots were temporary validation artifacts outside the
application dependency graph. A full-page software-rendered WebGL screenshot
attempt timed out during a concurrent build; subsequent viewport measurements
completed successfully. Viewport screenshots were also inspected in dark and
light themes.

## Remaining environment limitation

Production prerendering correctly refuses to load homepage content without
`NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`. Configure a
real or local Supabase instance using the existing setup instructions, apply the
existing migrations, and rerun `pnpm build`. No credentials or dummy production
data were added, and the production guard was not weakened. `NEXT_PUBLIC_SITE_URL`
should also be configured for production social metadata.

Development preview is running on port 3000 with the existing honest setup
notice and empty public-data states. No deployment has been performed.

## Visibility follow-up

A user reported that the two primary effects were not visible. The follow-up
removed the hero's small-screen/fine-pointer exclusion, reduced its dark overlay,
used explicit non-negative visual/content stacking, brightened shader lines and
scan settings, and disabled the shader's initially-hidden room intro so the grid
is visible from its first rendered frame. A crisp CSS grid supports low-contrast
screens; an animated scan fallback is used while loading or when WebGL is blocked.
Context loss stops the shader loop and exposes the fallback. Reduced motion
retains a static grid instead of forcing motion.

MagicBento now also wraps the **existing, honest** projects/events/announcements
empty states. Previously those areas were plain boxes when Supabase had no
published data, so users did not encounter a bento until the pathways section.
Spotlight opacity is increased, a small 12-particle hover effect is enabled on fine
pointers, and tap/click waves work on touch. Tilt and magnetism remain off; text
stays visible. GSAP excludes headings inside bentos to avoid double entrances.
Keyboard focus has an equivalent visible highlight.

Browser validation confirmed desktop and touch/mobile shader readiness, actual
bento hover strength and border-glow updates, particles, entrance completion, and
animation removal after a live reduced-motion preference change. No page errors
were observed. A touch/mobile screenshot was inspected to confirm that the grid
is visibly present behind the hero text. Unit regressions cover mobile motion
eligibility and bento empty-state placement. Lint, TypeScript, and all nine
targeted homepage/effects tests pass. The complete suite also passes: **535 tests
across 113 files**. The previously documented production build
limitation (missing Supabase configuration) is unchanged.


## Full-area 3D hero refinement

The hero now uses the supplied GridScan as an edge-to-edge perspective room, with
five units of depth, brighter/thicker grid lines, greater pointer parallax,
stronger floor reflection, a wider scan, and shorter pauses between sweeps. The
previous flat CSS grid overlay has been removed rather than layered over the
WebGL scene. A light top/bottom vignette and local copy scrim replace the broad
dark left-side overlay that was obscuring the room. Text retains a dark shadow
and the guide card keeps a readable surface.

`components/motion/grid-room-fallback.tsx` supplies matching SVG room geometry
(ceiling, floor, walls, back plane, and seven receding cross-sections) for initial
SSR, unavailable WebGL, context loss, and reduced motion. It is not a replacement
for GridScan: browser checks confirm it is hidden while the live shader renders.
Its scan contracts into depth rather than translating across a flat plane, and
only animates when onscreen and motion is allowed.

Desktop review measured a 1280px-wide live canvas covering the hero's full content
box (the remaining pixel is its border). Desktop and mobile screenshots of the
actual shader were inspected; the software renderer's loop was temporarily
paused only to capture sharp review frames. The room is visible on all sides of
the existing content. Mobile has no horizontal overflow and no page errors were
observed. A regression test covers full-area SSR perspective geometry and its
decorative accessibility boundary.

Final refinement validation: lint, TypeScript, and all **536 tests across 113 files** pass. No overflow at all seven requested widths; the perspective fallback stops animating under reduced motion.


## Dark-mode and complete opening-screen correction

The live scene now follows the **actual theme** through `use-light-mode.ts`.
Dark mode has a dedicated brighter mint line/scan palette, thicker lines, less
shading and depth fade, and more frequent scans. Light mode uses darker green
lines and the supplied shader's `lightMode` flag. A MutationObserver-backed
external store follows changes from the existing theme toggle without a reload.
The SVG fallback also has explicit, contrasting dark/light tokens.

`opening-grid-backdrop.tsx` now renders one scene as the homepage root's first
layer, rather than inside the narrower visual area below the site header and
setup notice. It extends from page top through the full hero bottom, and is at
least one screen tall. ResizeObserver, font readiness and window resize keep its
height aligned with the real content, including wrapped mobile text and the
optional development banner. The initial server fallback covers the first
viewport while hydration measures the full opening. No fullscreen canvas is
stretched across the remaining long homepage, avoiding excessive GPU allocation.

`HomepageMotion` owns the backdrop; `HomepageView` marks the opening hero endpoint.
Homepage-only translucent utility/navigation surfaces reveal the animation while
maintaining readable navigation. The header remains sticky across the site and
becomes opaque on scroll. Existing header/auth behavior and later section
backgrounds remain intact. Cleanup disconnects measurements and theme observers.

Browser review explicitly started in dark mode, inspected actual shader
screenshots in both themes, and verified that the scene starts at **y = 0**. At
1280px width the backdrop reaches 1100px, covering the complete hero ending at
1099.5px, not just its content area. Live theme switching and reduced-motion
fallbacks produced no page errors. Layout checks at 320, 375, 430, 768, 1024,
1440 and 1920px verified full opening coverage and zero horizontal overflow after
hydration. Mobile navigation and opaque-on-scroll sticky header checks passed.

Added regression tests for full opening coverage, resize updates, listener
cleanup and live light-to-dark switching. Final validation: **lint and TypeScript
pass; 538 tests across 114 files pass** (12 targeted homepage/motion tests). The
previously documented Supabase production-build configuration limitation is
unchanged; no backend behavior or production guard was changed.


## Latest: original hero placement restored

At the user's request, the full-opening-screen experiment above is superseded.
GridScan is again mounted directly inside the original `.oss-hero` section,
below the header and optional setup notice. The global backdrop, its JS height
measurement, and the homepage-only transparent-header overrides were removed.
The header's original opaque styling is restored. Theme-aware colors and the
accessible 3D fallback remain; no other homepage content or behavior changed.

Removed `opening-grid-backdrop.tsx` and its now-obsolete measurement test. The
still-relevant theme test lives in `use-light-mode.test.tsx`. The homepage placement
regression now verifies exactly one GridScan inside the hero and no page-wide
backdrop.

Validation for this rollback: lint and TypeScript pass; **11 targeted tests pass**.
Browser checks confirmed active rendering (draw-call count advanced from 25 to
40), one hero-contained canvas, exact matching hero/canvas top and width, no
horizontal overflow on desktop/mobile, a visible reduced-motion fallback, and
zero page errors. An actual dark-mode screenshot was inspected with the scene
back in its original hero location. The prior full-suite counts above describe
the earlier implementation, not a new full-suite run after this small rollback.

## FlowingMenu integration

- Added the supplied React Bits **JavaScript + CSS** FlowingMenu reference under `components/motion/react-bits/`, retaining its spring-driven band, directional text marquee, Hugeicons arrow, props and license. Existing Hugeicons dependencies were already available; no additional dependency was needed.
- Added a typed, club-themed adapter in `components/motion/flowing-menu.tsx` and scoped responsive styles. The homepage community section keeps its CMS heading/description and the original About / Achievements / Team destinations. Contribute's Start here section now has quick pathways to its existing repository and open-issue headings and the existing external contributor guide. No auth, data, form or route behavior was changed.
- Preserved the original hero-local GridScan; no full-page background layer was reintroduced.
- Adaptations: Next Link navigation (including protected external new-tab links), visible keyboard focus outside the decorative band, no intercepted first touch activation, no duplicate accessible marquee labels, restrained row sizing and wrapping, and live reduced-motion preferences (static highlight, no marquee/spring motion). The intro is disabled at both placements. The supplied engine now pauses while offscreen or in a hidden tab, stops idle reduced-motion loops, and cleans up RAF, observers/listeners and intro animations/timers. Ref callback synchronization and timestamp use were adapted for the project's React lint rules rather than disabling them.
- Validation: `corepack pnpm lint`, `corepack pnpm type-check`, `corepack pnpm exec vitest run`: **540 tests / 115 files passed**. Three new navigation tests cover semantic links, preserved destinations/new-tab protection, uncancelled activation, and empty-menu handling.
- Chromium checks: animated hover band and changing marquee transforms; keyboard focus; live reduced-motion static transforms; first-tap touch navigation; Contribute repository anchor navigation; no-JavaScript homepage links; both placements without horizontal overflow at 320, 375, 430, 768, 1024, 1440 and 1920px. Reviewed dark desktop/mobile and light Contribute screenshots. No page errors in the interaction check. Hero regression check still shows a live WebGL draw count (90 → 105), canvas aligned to the hero at top 234px, and no opening backdrop.
- Production build remains subject to the previously documented Supabase environment requirement; no new successful production-build claim is made here.

## Homepage GridScan — supplied configuration refresh

The user's latest GridScan request reuses the supplied JavaScript/CSS shader already mounted directly inside the homepage hero. Kept that single original placement (not a full-page overlay) and changed the sweep to the supplied sky-blue `#7dd3fc`, with contrasting blue line/scan colors in light mode. A 2.4s sweep, 2px scan-width multiplier and stronger bloom make the loop easier to see; the SVG loading/unsupported-WebGL/reduced-motion room uses the matching palette. No dependency additions, camera/gyro permissions, CMS changes or navigation changes.

Validation for this update: lint and TypeScript pass; 14 targeted tests across three files pass, including four new configuration/device/reduced-motion/hidden-tab regressions. Chromium verified live draw calls 30 → 45, a single canvas aligned exactly to the hero top/width, mobile animation and zero horizontal overflow at all seven requested widths. Reviewed dark and light screenshots; live reduced-motion switching removes the canvas and leaves visible static room geometry with no scan animation. No browser page errors. Full 540-test result above belongs to the preceding FlowingMenu update; the full suite was not rerun for this palette/timing refresh.

## Grid animation visibility correction

The user's browser still did not show motion after the palette-only change. Local WebGL worked, so that did not establish the user's exact cause. Replaced reliance on a subtle shader-only sweep with a bright perspective SVG scan frame layered over the supplied WebGL room. Unlike the earlier fallback rule, a painted canvas now hides only the fallback grid lines, not the animated scan frame. This also keeps a visible moving scan when WebGL is unavailable.

Added a clearly labelled Play/Pause button at the hero's top-right. Reduced-motion users start paused and can explicitly enable the CSS sweep; the shader remains unmounted under that preference. A narrowly scoped opt-in rule avoids the global reduced-motion `0.01ms` animation rule swallowing that explicit Play action. All other motion continues to respect the system preference. Removed the observer-only activation dead end: an initial viewport measurement and missing-observer scroll/resize fallback can activate the lightweight sweep, while unsupported shader observers prevent the expensive layer from mounting. Hero placement, CMS copy, FlowingMenu, links, camera/gyro settings and backend behavior are unchanged.

Final validation: lint and TypeScript pass; **546 tests / 116 files pass** (`/tmp/grid-visibility-final.log`). Browser checks confirm changing scan transforms, visible scan geometry and working pause/resume in normal, WebGL-blocked, missing-observer and reduced-motion-with-explicit-Play scenarios. Verified paused default under reduced motion. Seven widths (320–1920px) have no overflow or playback-control/title overlap. Reviewed the dark hero screenshot with the luminous perspective scan visible. No application page errors; deliberately deleting browser observer APIs produces a separate Next development-tools ResizeObserver error, identified by its devtools stack, which was excluded only from that artificial unsupported-API scenario. No production deployment/build claim.

## Exact “Build in the open. Grow together.” hero verification

- Named the actual homepage hero region with `id="home-hero"` and `aria-labelledby="home-hero-title"`; the CMS h1 is its label. Placement regression now locates that exact named region and confirms it contains the single GridScan background, not the header or another section.
- Removed the above-the-fold GridScan dynamic import. The supplied component and CSS now load directly with the hero; browser-only setup still happens in its effect after eligibility checks. Other below-the-fold shaders remain dynamically loaded. This removes a separate lazy shader chunk/loading dependency, without claiming it was the demonstrated cause in the user's browser.
- Verified more than component mounting: instrumented the real shader's `uScanZ` uniform and compared consecutive rendered screenshots of this exact region. At 1280px dark, 353,663 pixels changed (46.0%); at 1280px light, 238,483 (31.1%); at 375px dark, 61,041 (27.1%). Shader scan Z traversed approximately -0.11 to 5.1 in all three cases. Canvas/hero x, y, width deltas were all zero; no overflow or page errors. Inspected the captured hero with both headline lines visible.
- Rechecked pause/resume, WebGL-blocked fallback, missing-observer fallback, reduced-motion explicit Play, and all seven widths. The previously documented artificial missing-observer Next devtools-only error remains excluded from that scenario; no application errors.
- Current validation: lint, TypeScript, all **546 tests in 116 files** pass (`/tmp/hero-section-final-tests.log`). These are local/live-preview changes, not a production deployment.

## Embedded Arena preview playback

User confirmed the missing animation was in Arena's live preview, not a deployed site. Removed the outer ActiveVisual observer/document-visibility mounting gate from **HeroGridScan only**. The hero now mounts the supplied shader directly when playback/motion/support allow it; GridScan's own observer and hidden-tab handling still pause its renderer. Its lightweight perspective sweep no longer depends on an observer in the embedding page. Manual pause still removes the shader and stops the sweep. TerminalBackdrop retains its existing eligibility gate.

Restarted the actual server on 0.0.0.0:3000 through the process tool, labelled **Homepage GridScan preview** (`homepage-gridscan-preview-f25fa6b1`), so the user has a fresh preview entry. Tested the site **inside an iframe**, not only a standalone browser tab: normal shader draw count 75→90; with IntersectionObserver deliberately never firing 125→140; CSS scan transforms changed in both cases. Reduced-motion explicit Play also animated the CSS scan without a shader. No page errors in these three embedded checks. Added a regression ensuring missing outer observer callbacks do not prevent initial playback. Lint, TypeScript and 16 targeted tests pass for this final gate removal; the preceding 546-test full suite was not rerun for this small change. Screenshot: `/tmp/gridscan-embedded-preview.png` (temporary verification artifact).

## Screenshot-matched hero styling isolation

User supplied a light-mode screenshot with the hero content but neither the grid nor the positioned playback control visible. That establishes a discrepancy with the tested page, not the exact cause in their browser. Made the grid integration independent of the global Tailwind/homepage stylesheet chain: imported `hero-grid-scan.module.css` directly from the hero, adapter and fallback, moved the grid-specific rules out of global CSS, and applied the module's root class to the exact `home-hero` section. Added server-rendered SVG stroke and critical absolute sizing so unavailable motion styles/JavaScript cannot make the fallback geometry entirely blank.

The project's broad Tailwind Turbopack loader initially treated the new `.module.css` as global transformed CSS, emitting an invalid `:global` parsing warning. Corrected the loader condition to exclude `.module.css` and let Next handle module scoping natively; confirmed actual hashed module classes and computed absolute layout in the browser. This warning was introduced during this change, not established as the cause of the user's earlier screenshot.

Stopped the old port3000 preview and started a distinctly addressed port3001 preview named **GridScan hero — updated preview**, process `gridscan-hero-updated-preview-566ae1fb`. Browser-verified 1200px light hero at 0.84 device scale (comparable to the user's supplied screenshot): grid/blue scan visible across the entire section, computed canvas host1200×865, changing scan transforms0.756→0.562, controls correctly positioned, no page errors. Verified static SVG visibility with JavaScript disabled. Seven-width, WebGL-blocked, missing-observer and reduced-motion explicit Play checks pass as before; the artificial missing-observer Next devtools warning remains separately identified.

Final checks: lint, TypeScript and **546 tests / 116 files pass** (`/tmp/grid-module-final-tests.log`). Actual light hero screenshot `/tmp/gridscan-screenshot-section-light.png` reviewed. No backend, content, auth, route or production-deployment changes.

## PR #104 — Lighthouse critical-path correction

The PR's mobile Lighthouse check reported performance49, LCP3698ms and TBT54287ms. Kept `.github/lighthouse/config.json` and every assertion unchanged.

Changes:
- Small/touch screens retain an automatically animated grid, but no longer initialize the multi-pass WebGL renderer. Fine-pointer desktops still dynamically load the supplied GridScan. This avoids shader/context initialization competing with mobile page rendering.
- Moved the fallback's moving frame from an SVG group/filter to a separate HTML layer. Desktop uses transform/opacity; narrow/touch screens move a small gradient scan band without allocating/scaling a full-height composited room surface. Play/Pause and reduced-motion opt-in remain functional; SVG grid geometry is still server rendered.
- Split scoped GSAP/ScrollTrigger transitions into `homepage-transitions.tsx`, dynamically loaded after scrolling rather than during initial hydration. Do not apply opacity entrances to the already-rendered hero/header (potential LCP elements), or re-hide headings already on screen.
- Use `content-visibility:auto` for below-fold sections with remembered intrinsic sizing, avoid unused 3D transforms on cards (tilt/magnetism are disabled), and omit touch-device pointer-glow paint layers. Existing links and server-rendered content remain intact.
- Added regressions for narrow fine-pointer devices (including audit emulation), mobile animated fallback, and deferred scroll transitions with visible initial hero text.

Validation:
- Lint and TypeScript pass; **548 tests /117 files pass** (`/tmp/perf-final-tests.log`).
- Production build succeeds against a temporary local empty-public-data HTTP fixture (`/tmp/perf-final-build.log`). This verifies production compilation/prerender without weakening Supabase's environment guard; it is not a real database/integration test. No fixture code, credentials, report JSON or build artifacts are committed.
- Local Lighthouse13.7, production build, repository mobile screen/throttling settings, fresh Chromium/software rasterization: **performance99, accessibility100, best-practices96, SEO100; LCP1115ms, TBT122ms, CLS0.00078** (`/tmp/lh-software-raster.json`). Local Chromium's forced SwiftShader/serverless graphics flags themselves produced multi-second unattributable GPU tasks even without any WebGL canvas; the stated passing measurement uses `--disable-gpu` software rasterization, not those forced graphics flags. The mobile app still renders its animated scan under this setup. This is a local result, not a claim that the remote CI job has passed; CI uses real local Supabase and its own Chrome environment.

Remote CI follow-up for commit2883d9d: Verify (lint/types/tests/build) passed. Lighthouse no longer reported the performance-score failure or TBT warning, but one run still exceeded LCP (3574ms vs2800ms). Added a second critical-path fix: local fonts use `font-display:optional` to avoid late swaps re-painting the largest text; only the primary body font is preloaded; the emblem hidden on mobile no longer has a priority preload and uses native lazy loading/responsive sizes. The font families/content are unchanged. A separate PR Conventions failure identifies the pre-existing remote commit2037eeb's non-conventional subject; that commit was preserved rather than force-rewritten.

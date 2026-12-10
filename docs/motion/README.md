# Loopsii motion verification (in-browser)

One-shot harness used to validate the motion layer described in
`docs/MOTION_IMPLEMENTATION.md` with a real headless browser. It is **not part of
the app or of CI**; it exists so the Phase 5 checks can be reproduced.

## What it checks

| Check | Assertion |
| --- | --- |
| GridScan baseline | `document.querySelectorAll("canvas").length` is the same before and after scrolling |
| Hero protection | the hero `<section>` carries no motion hook, and no ancestor of `.grid-scan` has a transform |
| Reveals | elements below the fold start at `opacity: 0`, reach `opacity: 1` after scrolling, and the inline transform is cleared afterwards |
| Tab order | a link inside an unrevealed section can still receive focus |
| Counters | `[data-count]` animates and ends on the exact original string |
| Floating cards | runs only while in view and only at ≥ 768 px |
| Reduced motion | nothing is hidden, nothing floats, no parallax |
| Cleanup | `ScrollTrigger.getAll().length` is identical after navigating to `/projects` and back |
| Mobile | no horizontal overflow introduced by the motion layer |

## Running it

```bash
# 1. Build and start the production server (the sandbox has no Supabase/Google Fonts,
#    so the local fallbacks are enabled for this run only).
pnpm build
VERIFY_LOCAL_FALLBACK=1 pnpm start -- -H 0.0.0.0 -p 3000

# 2. Run the harness against that server.
node scripts/motion/verify-motion.mjs
```

`scripts/motion/verify-motion.mjs` writes screenshots next to its output
directory and exits non-zero if any assertion fails.

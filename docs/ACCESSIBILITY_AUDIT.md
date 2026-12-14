# Accessibility Audit — WCAG 2.2 AA

Living audit record for the key user journeys against **PRD §26.5** (target
WCAG 2.2 AA). Method and evidence for each requirement are listed explicitly;
anything that requires human assistive-technology passes is marked as an open
checklist item and is **not** claimed as tested.

## Scope — key journeys

1. Public homepage (`/`)
2. Projects directory (`/projects`)
3. Member directory (`/community/members`) and alumni view
4. Contact inquiry form (`/contact`)
5. Authentication (sign-in / sign-up / password recovery flows)
6. Event registration (public event pages)
7. Member dashboard (`/dashboard/**`)
8. Administration entry and admin forms (`/admin/**`)

## Method

| Layer | What it covers | Where |
| --- | --- | --- |
| Automated gate (CI, error-level) | Lighthouse accessibility ≥ 0.95 plus 25 named audits (color-contrast, label, button-name, link-name, image-alt, aria-allowed/required/valid-attr, duplicate-id-aria, form-field-multiple-labels, tabindex, html-lang, video-caption, …) | `.github/lighthouse/config.json`, `.github/lighthouse/config-desktop.json` |
| Component tests | Accessible names, roles, error announcements, ARIA association | `components/ui/ui-primitives.test.tsx`, `components/contact/contact-inquiry-form.test.tsx`, `*.test.tsx` suites (148 files) |
| Code-level review | The PRD §26.5 requirement list below, traced to implementations | This document |
| Human assistive-technology passes | Screen readers, real devices, zoom/reflow | Open checklist below |

## PRD §26.5 requirements — evidence

| Requirement | Status | Evidence |
| --- | --- | --- |
| Keyboard navigation | ✅ Implemented + gated | Skip link (`app/layout.tsx` → `#main`), keyboard-reachable shells and dialogs (focus-trapped mobile nav in `components/layout`), no positive `tabindex` (Lighthouse `tabindex: error` gate) |
| Visible focus indicators | ✅ Implemented + gated | `:focus-visible` styles for buttons, links, inputs, textareas, selects, summaries and `[tabindex]` (`app/globals.css`) |
| Screen-reader labels | ✅ Implemented + gated | Landmarks/headings per page shell, `label`/`button-name`/`link-name`/`image-alt` audits at error level; form controls label-associated via `Field` `htmlFor` |
| Accessible forms | ✅ Implemented + tested | Shared `Field`/`Input`/`Select`/`Textarea` primitives (`components/ui/form-controls.tsx`); required markers are decorative (`aria-hidden`) with real `required` attributes on controls |
| Color contrast | ✅ Gated | Semantic theme tokens (dark default + light) with the Lighthouse `color-contrast` audit at error level on every PR |
| Semantic HTML | ✅ Implemented + gated | PageShell landmarks, table caption/headers audits (`table-fake-caption`, `td-headers-attr`, `th-has-data-cells`), `html-has-lang`/`valid-lang` |
| Reduced-motion support | ✅ Implemented | `@media (prefers-reduced-motion: reduce)` in `app/globals.css`; motion components query `matchMedia` (`components/motion/reveal.tsx`, `hero-grid.tsx`) |
| Accessible error messages | ✅ Implemented + tested (this audit) | `Field` now auto-associates hint/error text with the control (`aria-describedby`, `aria-invalid`, error text `role="alert"`); the contact form reports per-field errors. Covered by `ui-primitives.test.tsx` and `contact-inquiry-form.test.tsx` |
| Accessible dialogs and menus | ✅ Implemented | Focus-trapped modals/popovers (`components/layout/notification-bell.tsx`, `components/issues/filter-popover.tsx`) with labelled triggers; escape-to-close patterns |

## Remediations from this audit

1. **`Field` ARIA association** (`components/ui/form-controls.tsx`): the shared
   field wrapper renders hint/error text but no caller of the 129 `<Field>`
   sites wired `aria-describedby`/`aria-invalid`, and nothing in the codebase
   ever set `aria-invalid` (the styling hook existed but was dead). `Field` now
   injects the associations into its single control child automatically while
   preserving any caller-provided `aria-describedby` (WCAG 1.3.1, 3.3.1, 4.1.3).
2. **Contact form per-field errors** (`app/contact/actions.ts`,
   `components/contact/contact-inquiry-form.tsx`): validation failures now
   return flattened field errors, each rendered as a `role="alert"` message
   bound to its input with `aria-invalid`, instead of a single summary string.

## Open manual checklist (NOT yet performed — no evidence claimed)

These require human assistive-technology and real-device passes before any
release sign-off claims full WCAG 2.2 AA conformance:

- [ ] Screen-reader pass on key journeys — NVDA + Firefox (Windows), VoiceOver + Safari (macOS/iOS), TalkBack + Chrome (Android).
- [ ] 200% text zoom and 400% reflow spot-checks on the member directory, admin tables, and event forms.
- [ ] Real-device responsive passes (phone/tablet) on the journeys above.
- [ ] Cognitive walkthrough of form error recovery on the recruitment and renewal flows.
- [ ] Verification of announcements for asynchronous updates (notification bell, pending indicators) with a screen reader.

## Maintenance

- Every PR re-runs the Lighthouse accessibility gate (≥ 0.95 + named audits)
  on the homepage and projects directory in mobile-emulated and desktop
  profiles; component tests cover the primitives.
- When a journey gains a new form, dialog, or live region, extend this audit's
  evidence table and add component tests in the same PR.

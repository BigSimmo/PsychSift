---
name: ui
description: Inspect PsychSift UI across routes, breakpoints, a11y modes, and reduced motion. Use for frontend or browser work.
---

# UI

1. Read the relevant Next.js guide under `node_modules/next/dist/docs/` before code changes.
2. Run `npm run workflow:design-sweep -- --write-evidence` and then `npm run ensure`.
3. Verify project identity before browser work; do not assume a port.
4. Inspect affected routes at phone and desktop widths plus keyboard, focus, reduced-motion, and forced-colors states.
5. Add the smallest focused browser proof, then use `npm run verify:ui` when proportionate.
6. Report routes, viewports, interactions, accessibility evidence, and residual visual risk.

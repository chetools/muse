# Grade 12 Subtraction and State Contract (P28)

Frozen at Wave 0 from tracks T1 to T3. Identifiers and classes named here are
the shared contract; Wave 1 tracks do not rename them.

## Persona state

- The single header selector is `#route-picker` (label Route). Its value is
  the persona. `grade-12` is the Grade 12 persona and the default.
- When the persona is `grade-12`, the document body carries the class
  `p28-g12`. Every subtraction rule below is scoped to `body.p28-g12`.
- Leaving Grade 12 (any other `#route-picker` value) removes `p28-g12` and
  restores the full plant surfaces. No state is destroyed by switching.

## Subtraction list (Grade 12 only)

Hidden or unmounted while `body.p28-g12` is present:

1. The pins/equations counter: `#progressive-counter` and `#prog-counter`
   (any visible text matching "114 pins" or "662 equations").
2. The Progressive view bar `#progressive-ui` (Step 1 to Step 4 buttons,
   Rung 4 jump, Sandbox jump, Hover Hints toggle inside that bar).
3. Rung 4 entry points: `[data-rung-link="4"]` and `#rung-full-plant-eo`.
4. Sandbox entry points and the sandbox badge (`#p27-sandbox-badge`).
5. Hover Hints toggles: `[data-hover-hints-toggle]`.
6. The Overlays row: `#pfd-overlays-controls`.
7. The duplicate persona pill bar inside the simulator: `.tour-personas`.
8. Slider Pinned buttons: `[data-prog-pin-toggle]` in
   `#progressive-pin-drawer`.
9. Inspector per-variable Pin buttons: `.pin-btn` and `.pinned-tag` inside
   `#inspector`, the composition basis tabs `.basis-toggle` (Mole Fraction
   tabs), and the summation remainder line `.remainder-row`.
10. The top Symbols bar: `.symbols-details`. Its content stays reachable
    through the corner help button `#p28-legend-btn` (text "?"), which
    toggles `.symbols-details` open.

Kept: exactly one quiet advanced exit, `#p28-full-plant-link`
("Full Plant (Advanced)"), rendered by the P28 module in the simulator view.

## Header contract (UX-001)

- `#route-picker` is the only persona selector. `.tour-personas` is removed
  from the tab order and layout for every persona (it duplicated the select).
- Header controls share one pill style (border radius 999px, one border
  colour, one font size) under `.topbar` in `css/p28_grade12.css`.
- At 1366x768 and 1440x900 the header element satisfies
  scrollWidth <= clientWidth and no select or button text is truncated.

## Rung launch contract (UX-002, UX-003)

- Each Overview rung card (`.p23-rung`) gains exactly one primary CTA
  button `.p28-rung-cta` labelled "Start Rung N" (N = 1 to 4). Clicking it
  records the visit and enters that rung in the simulator.
- Layer 2 disclosures (`.p23-layer2`) are hidden on Overview cards.
- Visits persist in localStorage key `p28-rungs-visited` (JSON array of
  rung numbers). `#p23-progress` reads "Rungs visited: X of 4." from that
  key only; a fresh session reads 0 of 4. A visited card carries a
  checkmark in its CTA label suffix " (visited)" state class
  `p28-visited`.

## Story 1 contract (UX-004, UX-006, UX-007)

- Story 1 is the R-403 story "Does hotter always mean faster?", launched
  from the Overview story card button for R-403 or `window.__p28OpenStory1()`.
- On launch: the route becomes the simulator, Rung 1 / Stage 1 progressive
  state is applied, and the PFD svg viewBox is set so the R-403 unit group
  (`[data-unit-id="converter"]`) bounding box is centered and fully inside
  the viewBox. Unit groups in sections A and C are dimmed to opacity 0.25;
  section B stays at full opacity.
- The inspector is replaced for Story 1 by `#p28-r403-card`, a 3-metric
  Grade 12 summary (Reactor Temperature, Methanol Made, Unreacted Gas Left
  Over) read from the solved state. The inspector must not show Stream 43
  while Story 1 is active.
- The Story 1 panel is `#p28-story1`. Before any slider drag of at least
  5 degrees C it shows only: a compact 2-line prompt (element
  `#p28-story1-prompt`, text includes the question and the unit string
  "°C (K)") and the converter temperature slider
  (`[data-prog-pin="converter-t"]`, whose label also reads "°C (K)").
  Beat 3 text, Le Chatelier text, and Before-After text stay hidden.
- The slider auto-solves live on input (the existing progressive drawer
  wiring calls the solver on input; no "and re-solve" copy remains).
- After a drag of at least 5 degrees C from the launch value, `#p28-story1`
  reveals `#p28-story1-reveal`: a live Base-vs-Now numeric delta for the
  3 metrics, a 2-sentence Le Chatelier takeaway, a "Next 2-minute question"
  button, and a "Back to Overview" button.
- Viewport budget: on Story 1 load the `#pfd` canvas height is at least
  60% of the viewport height at 1440x900 and at least 58% at 1366x768.

## Banned visible jargon (Grade 12, kill-switch regex)

Visible text in Grade 12 mode must not match: `114 pins`, `662 equations`,
`Step [1-4]`, `Rung 4`, `Sandbox`, `Hover Hints`, `Overlays:`,
`Mole Fraction`, or the summation formula line. The kill switch checks the
rendered visible text, not source files.

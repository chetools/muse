# LAYOUT_SHELL_CONTRACT — Methanol Synthesis Quest (v1.2.0)

Status: LOCKED (Zero-Entropy Structural, PFD Identity, Concurrency & Full-Plant Shell Contract)
Effective: 2026-12-26
Protected Core (NEVER EDIT): `eo_core.wasm` (SHA-256 prefix `ff93073a`), `eo_core/`, `eo_physics/`, `methanol-synthesis-plant/template.html`

## 1. Canonical PFD Identity & Morph Choreography (PASS/FAIL)
- MUST mount the verbatim 3-band ISO 10628-2 monochrome technical SVG PFD from `eo_sim/web/` (`https://methanol-synthesis-plant-chetools.pages.dev/`) inside `[data-zone="pfd-stage"]`.
- Exact canonical glyph/stream inventory (zero omissions, zero renamed IDs):
  - 18 Primary Units: `C-401, E-401, R-401, R-402, E-402, V-401, MX-401, C-403, MX-402, R-403, E-403B, V-402, SP-401, C-404, VLV-401, T-401, T-402, E-404`
  - 13 Auxiliary Glyphs: `C-402, E-405, E-403A, E-407, E-408, V-403, P-401, E-409, E-410, V-404, P-402, E-411, P-403`
  - 46 Streams: `S-01..S-46` (mapped 1:1 from `s01..s46`)
- Full-Plant-First Animated Focus-Isolation & Port-Anchored Morph: Every tier opens briefly on the full 3-band canonical PFD, then fades inactive units and morphs surviving units into 2-band (`2nd-Year`) or 1-band (`Grade 12`) with dynamically recomputed port-anchored orthogonal pipes, plus an always-available `"Show Full Plant"` toggle.
- Grade 12 One-Pass -> Recycle Snap-In & Graduation Prompt: Starts in Scope A (one-pass, `S-18 Fixed`), animates the recycle loop and purge valve snapping into Scope B (`S-17 Fixed`), and ends with the graduation prompt from `copy.locked.json` (`microcopy_and_hints.graduation_prompt.grade_12_to_year_2`).
- Nameless Pointer & Mouse-Drag Sync: Larger nameless pointer arrow (zero text badge on the cursor) lands on the slider's current thumb and drags frame-by-frame in lockstep with live plant readouts and the Parametric X-vs-Y plot marker. SVG highlight flash cleans up via `animationend` (never `stroke: inherit` with `forwards`).

## 2. Scope A–D Visibility & Tear Badges (PASS/FAIL)
- `scope_a_one_pass` (`Grade 12` One-Pass): Primary `R-403, E-403B, V-402`; Aux `E-407`; 7 Streams `S-18..S-24`; Tear Badge: `Boundary Feed: S-18 Fixed`.
- `scope_b_recycle` (`Grade 12` + Recycle): Primary `MX-402, R-403, E-403B, V-402, SP-401, C-404`; Aux `E-403A, E-407`; 11 Streams `S-17..S-24, S-26..S-28`; Tear Badge: `Boundary Feed: S-17 Fixed`.
- `scope_c_synthesis_purification` (`2nd-Year`): 10 Primary + 11 Aux + 30 Streams `S-17..S-46`; Tear Badge: `Boundary Feed: S-17 Fixed`.
- `scope_d_full_plant` (`4th-Year` / `PhD`): All 18 Primary + 13 Aux + 46 Streams `S-01..S-46`; Feed `S-01`; 100% visual AND functional parity with `eo_sim/web/` (see `PLOT_AND_EO_PARITY_CONTRACT.md`).

## 3. Viewport, Chrome & Closed-World `data-zone` Allowlist (PASS/FAIL)
- Minimum Viewport: `>= 960px` width or `>= 768px` width in landscape (`aspect-ratio >= 1.1`). Narrow/portrait viewports render `[data-zone="viewport-gate"]`.
- Shell Height: `100dvh` with `100svh` fallback, `viewport-fit=cover`, `env(safe-area-inset-*)`. Non-truncation: `scrollWidth <= clientWidth` across `1024x768`, `1280x800`, `1440x900`.
- Palette: UC Red `#E00122` accent/boundaries, Rich Black `#111111` header/typography, crisp white/neutral engineering canvas. Zero UC logo. Color reserved strictly as toggleable highlight signal for active units, changed streams, or binding limits.
- Closed-World `data-zone` Allowlist (strictly 8 top-level zones):
  - `viewport-gate` — static portrait/narrow viewport gate
  - `landing-grid` — exactly 4 tier cards (`Grade 12`, `2nd-Year`, `4th-Year`, `PhD`)
  - `topbar` — single-row `<= 56px` height, `flex-nowrap`, `<= 860px` content at `960–1279px`
  - `pfd-stage` — `58–62%` left pane housing verbatim `eo_sim/web/` 3-band SVG, at most 1 composite SOL halo (`RED > AMBER > GREEN`) and 1 KPI pill per unit, plus `"Show Full Plant"` toggle
  - `quest-dock` — `<= 124px` compact flex-column sibling below `pfd-stage` (never floating over active PFD units); always shows non-blocking `"Try It Yourself"` + `"Next: [Node]"` + clickable open bottom progress bar + Chapter Map + `"Recall from Earlier Tier"` breadcrumb
  - `workbench` — `38–42%` right pane with 4-tab strip (`44px` height; `Specs | Plots | Safety | Sizing` at `960–1279px`, full labels at `>= 1280px`) + expandable `"Learn More"` overlay with bi-directional PFD cross-highlighting
  - `eo-native-workbench` — full uncompromised original `eo_sim/web/` Methanol EO Explorer panels/controls (hidden in Grade 12; progressively unlocked and 1-click accessible in `4th-Year` and `PhD` with zero feature loss)
  - `clue-popover` — viewport-clamped `<= 20`-word clue (`350ms` hover intent gated to `@media (hover: hover) and (pointer: fine)`; inline `?` tap-to-peek chip on coarse touch pointers)

## 4. Solver Concurrency, Recovery & Antigravity Frozen Seam (PASS/FAIL)
- Dedicated WebWorker (`src/solver/solver.worker.ts`): All EO solves and sweeps run off the main thread with monotonic `requestId` / `AbortController` cancellation on rapid slider drags (`60–100 ms` throttle), progressive `5x5 -> 10x10 -> 15x15` grid rendering, damped continuation on turning points, and a precomputed nominal sweep cache for instant Beat 1/2 first-paint.
- `STRUCTURAL_CONFLICT` Recovery: Keep the user's Specification Swap visible with a `1-tap Undo Last Swap` button and freeze Tab 2 & Tab 4 at `Last Valid` state (never wipe user state silently).
- Antigravity Frozen Seam (`<= 4` files max): `src/pfd/PfdCanvas.tsx`, `src/pfd/pfdLayout.ts`, `src/pfd/pfdTokens.css`, `src/workbench/PlotContourOverlay.tsx`. Locked `data-testid`s: `pfd-root`, `pfd-unit-{TAG}`, `pfd-stream-{ID}`, `pfd-halo-{TAG}`, `pfd-badge-{TAG}`. `PfdCanvasProps` MUST remain pure presentation (zero solver hooks, zero internal selection state, zero hardcoded prose).

## 5. FORBIDDEN (Automatic Gate Failure)
- Any synthetic, redrawn, or placeholder schematic SVG (including the legacy synthetic path in `build_shell_harness.py`).
- Raw `100vh` CSS rules anywhere in shell stylesheets.
- Continuously animating / marching idle stream arrows (`animation-iteration-count: infinite` on idle PFD streams).
- Any University of Cincinnati logo image or SVG mark.
- `localStorage` progress lockouts (all bottom-bar nodes and chapters must remain directly clickable via `#mode/chapter/path`).
- CSS-rotated div graphics for PFD/plot primitives; native number-input spin arrows overlapping digits.
- Any mention of internal cognitive theory (`Cowan`, `K=4`) or `"5th-Year"` anywhere in user-facing UI/copy.
- Stripping or blocking native `eo_sim/web/` EO Explorer capabilities in `4th-Year` or `PhD` views.
- Unlisted `data-zone` containers or floating overlays obstructing active PFD units.

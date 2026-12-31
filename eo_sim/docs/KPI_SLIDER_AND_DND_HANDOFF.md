# Workbench Handoff: Unlabeled KPI Sliders, Active Control Box, Drag-and-Drop Plots & Card Copy Cleanup

Target repo: `chetools/muse`
Active worktree / branch: `~/workspace/wt-phase1-kpi-target-sweep` (`feat/phase1-kpi-target-sweep`, HEAD `6e1cd00`)
Rust/WASM changes: None (frontend JS/CSS/HTML only)

## 1. Goal

Simplify and unify KPI interaction across all 20 cases and all figure layouts (2x2 1D curves in S1, 2x2 2D contours in S2-S3, 1x3 small-multiples in S4, 3x3 small-multiples in S5, and the expanded plot modal):

1. Remove the "In plain English" section header from the KPI hover/pinned info card. Start directly with the opening paragraph under the card title; never write "in plain English" anywhere (headings, labels, or prose).
2. Replace manual L/U bound scrubbing, the double-arrow sweep animation, and L/U plot overlays with a clean, unlabeled KPI slider pre-calculated across the active independent variable's full domain (supporting monotonic up, monotonic down, peaked, valley, and multi-extremum up-down-up curves).
3. In multi-slider cases (2-var / 3-var), show a single selectable box around whichever main control (`X`, `Y`, or `Slice`) is currently the active adaptable independent variable.
4. Replace the two-step `PIN P1 P2 P3 P4` target-slot workflow with direct drag-and-drop from any KPI card onto any figure/plot area.

## 2. Files to Modify

1. `eo_sim/workbench/drawer-v4.js`
   - Line 2532: Remove `sec("In plain English", k.plainMeaning)`. Render `k.plainMeaning` directly as an unlabeled opening lead paragraph right beneath the card title (`.w12-card-head`), followed by the existing sections (`How it is computed`, `Limits`, `What moves it`, `Why engineers care`).
   - Remove the obsolete manual L/U endpoint inputs, `Play L <-> U` button, and `Reset` bounds controls from the pinned KPI card (`targetStripHtml`).
   - Audit `drawer-v4.js` and all workbench files to confirm zero remaining headings or labels reading "In plain English".

2. `eo_sim/workbench/index.html`
   - Unlabeled KPI Sliders (All 10 KPI cards, all 20 cases):
     - Remove L/U endpoint labels (`.kpi-ep-row`, `epA`, `epB`), the sweep trigger button (`sweepTrig`), `sweepKpiEndpoints()`, `setKpiEndpointValue()`, `resetKpiEndpoints()`, and `getActiveBoundsOverlay()` L/U dashed bands/markers from `render1DPlot` and `render2DPlot`.
     - Pre-calculate each KPI's curve profile across the active independent variable's full domain `[axis.min, axis.max]` (holding any other controls at their current live values), respecting `maskAt()`.
     - Sensitive KPIs render a single clean, unlabeled slider underneath the hero value (no L/U numbers, no sweep button). Insensitive KPIs keep `Constant across current controls` with no slider.
     - Curve orientation and arbitrary shapes (monotonic up, monotonic down, up-down, down-up, up-down-up):
       - Parameterize the slider across the active independent variable's domain so every point on every branch is reachable in one smooth continuous drag with zero branch-jumping or inverse-solver jitter.
       - For monotonically decreasing KPIs, orient the slider so the lowest KPI value is on the left (dragging right increases the KPI).
       - For non-monotonic KPIs (single peak, valley, or up-down-up), sweeping left-to-right traverses the full curve continuously (e.g., low -> peak -> low, or up -> down -> up).
       - Render a subtle, zero-text 1px sparkline curve behind/along the slider track so the user immediately sees the curve shape (rising, falling, peaked, or multi-extremum) without adding text clutter.
     - Dragging any KPI slider updates the active top control slider (`X`, `Y`, or `Slice`) live, which updates all figures (1D curves, 2D contours, 1x3/3x3 small-multiples, expanded modal), all other KPI cards, and the PFD in lockstep.

   - Selectable Active Independent-Variable Box (`#console-bar`, multi-slider cases):
     - At any moment, exactly one independent variable (`X`, `Y`, or `Slice`) is adaptable via KPI sliders.
     - In 1-var cases (only `X` present), keep the top bar clean with no selection box.
     - In 2-var and 3-var cases (`Y` and/or `Slice` visible), make `#x-ctrl-wrap`, `#y-ctrl-wrap`, and `#slice-ctrl-wrap` clickable selectors:
       - The selected control group is wrapped in a clear selection box (solid accent border + soft tinted background + compact active indicator showing it is the adaptable variable; blue for `X`, teal for `Y`, purple for `Slice`).
       - Unselected controls remain unboxed/muted and still manually draggable whenever the user wants to adjust a held value (or click to switch selection).
       - Clicking a different control group moves the selection box to it and immediately recomputes all 10 KPI cards (sensitivity, slider orientation/thumb position, and sparkline shape) for that newly selected variable, tinting the KPI slider thumbs/sparklines to match the active control's color.

   - Drag-and-Drop KPI Cards onto All Figures (Replacing `PIN P1 P2 P3 P4`):
     - Remove `#kpi-mode-prefix` (`PIN P1 P2 P3 P4` buttons) and `state.targetSlot` highlighting from the legend bar, keeping the `Base / Live / Peak / IOW / SOL` legend and `#aspect-badge` intact.
     - Implement Pointer Events drag-and-drop (`pointerdown` / `pointermove` / `pointerup` with ~6px drag threshold and lightweight floating card ghost) so it works consistently on desktop mouse, trackpad, and iPad/iPhone touch.
     - Strict target separation on KPI cards:
       - Pointer interaction on the unlabeled slider track controls only the slider (`stopPropagation`; never starts a card drag).
       - Dragging the KPI card header/body initiates card drag-and-drop (`cursor: grab` / `grabbing`).
     - Drop targets across all figures:
       - Tier 1-3 (2x2 grid, `.plot-card[data-slot="0..3"]`, both 1D curves and 2D contours): hovering a dragged KPI card over any plot card highlights it with a clear drop-zone outline. Dropping assigns that KPI to that plot slot; if that KPI is already displayed in another slot, swap the two slots cleanly. Keep each plot's header `<select class="var-select">` as an accessible fallback.
       - Tier 4-5 (1x3 and 3x3 small-multiples in `#plot-surface`): hovering highlights the figure container; dropping anywhere on the figure switches `state.contourVar` to that KPI and re-renders all tiles. Clicking a KPI card can still act as a quick shortcut in shared-contour mode.
       - Expanded plot modal (`#expand-modal`): stays synchronized with the active slot's KPI and live control state.

3. `eo_sim/workbench/onboarding-w15.js` (check for stale tour copy)
   - Check if any guided tour step references `Pin P1/P2`, manual L/U bounds, or the sweep arrow button, and update those tour callouts so they match drag-and-drop and the unlabeled KPI slider.

## 3. Explicit Non-Goals

- Do not touch `crates/eo_core/` or rebuild `eo_core.wasm`.
- Do not add numeric min/max labels, L/U tags, or branch-flip pills under the KPI sliders.
- Do not break existing keyboard/dropdown accessibility on plot cards or top-bar click-to-type readouts.

## 4. Acceptance Criteria & Verification

- Zero occurrences of "In plain English" anywhere in the workbench UI or code.
- Node smoke tests pass (`node eo_sim/workbench/tools/test_breakpoint_solver.mjs`).
- Verification across all figure types:
  - S1-01 (1-var, 2x2 1D curves): no selection box on `X`; unlabeled KPI sliders sweep Hot-Spot (monotonic) and Margin/Conv. (peaked, low -> peak -> low) smoothly; dragging a KPI card onto P1-P4 updates or swaps the target plot.
  - S2 / S3 (2-var / 3-var, 2x2 2D contours): clicking `X`, `Y`, or `Slice` moves the selection box, updates KPI sensitivity/sparklines/thumb tint, and KPI sliders drive only the selected control; drag-and-drop works on all four 2D contour plots.
  - S4 (1x3) and S5 (3x3): selection box works across available controls; dropping any KPI card onto the figure switches all tiles to that KPI.
- Run `browser-ux-audit-loop` on desktop and mobile viewports confirming zero console errors, zero horizontal overflow, clean separation between slider drag and card drag-and-drop, and readable sparklines/drop highlights.

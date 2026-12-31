# Advanced EO Spec-Swap Studio Corrections (v5)

- **Baseline build hash inspected:** `172958c` (`feat/eo-redesign`, `~/workspace/wt-eo-redesign`)
- **Date:** 2026-12-31
- **Scope:** UI/UX corrections for the Advanced EO Spec-Swap Studio (`eo_sim/workbench/`). Zero changes required to the Rust EO solver (`crates/eo_core/`).
- **Repo note:** As of 2026-12-31 15:39 EST, `~/workspace/wt-eo-redesign` has uncommitted edits in `drawer-v4.js`, `eo-studio.js`, `eo-unit-table.js`, `index.html`, `onboarding-w15.js`, `styles/eo-studio.css`, and `ui/pfd-renderer.js`. Re-check `git status` and `git diff` before applying these changes.

---

## Root-Cause Sweep Directive (Audit for Sibling Errors of the Same Class)

Do **not** treat Issues 1–19 as isolated one-offs. Before signing off on implementation, sweep the entire workbench (`eo-studio.js`, `index.html`, `drawer-v4.js`, `eo-unit-table.js`, `styles/eo-studio.css`, `ui/pfd-renderer.js`) for **sibling errors** across these 6 recurring root-cause patterns:

1. **Silent truncation / hidden solver data** (e.g., Issue 3 `.slice(0, 120)`):
   - Search for every `.slice(`, hard row cap, or CSS `overflow: hidden` that drops or hides real variables, streams, stages, or equations. Confirm displayed counts always match reachable items.
2. **State, CSS class, and UI chrome leaking between Guided Mode and Advanced Mode** (e.g., Issues 2, 16, 19):
   - Audit every cloned DOM node, global CSS class (`.selected`, `.active`, `.pfd-stream-active`), badge (`"No breakpoint"`, `"Custom EO"`), and shared top bar (`#console-bar`) when toggling between Guided and Advanced modes.
3. **Duplicate, obsolete, or dev-only controls & ambiguous jargon** (e.g., Issues 5, 6, 8, 9, 10, 13, 15.4):
   - Find any other duplicated readouts, redundant filter tabs, leftover `P1–P4` / `Edit` / `Test ...` buttons, or competing labels (`M` vs `Calculated`, `OUT`/`IN`) that no longer serve the direct-manipulation workflow.
4. **Inconsistent direct manipulation (click-to-edit, drag-and-drop, resize, pop-up drag)** (e.g., Issues 4, 11, 12, 14, 17, 18):
   - Check every numeric stop/value across 1D/2D/1×3/3×3/4D/5D controls for inline click-to-edit (non-negotiable invariant in `preference-kernel/SKILL.md`).
   - Check every drop zone (`X`, `Y`, `Slice`, plot cards) for consistent Pointer Events DnD and clear type guards.
   - Check every floating pop-up/popover for left-click drag-from-anywhere (with interactive-control guard) and viewport clamping.
   - Check every pane divider/box border for draggable vertical/horizontal splitters with `localStorage` persistence.
5. **Viewport-fit, unequal geometry, and label-collision bugs** (e.g., Issues 1, 15.2, 15.3):
   - Audit all SVG/canvas views at `1280x720`, `1440x900`, and narrow widths for vertical clipping, unequal grid tile sizes, and overlapping tick labels.
6. **Flat / dead default plots across all base scenarios** (e.g., Issue 15.1):
   - Programmatically verify every Guided Mode base scenario (`S1`–`S5`) opens with informative, non-flat contours/curves (flag any plot with near-zero range or `< 3` contour levels).

---

## Issue 1: Show All Three PFDs on Entry (Fit Both Width and Height)

**Observed problem**
When entering the Advanced EO Spec-Swap Studio, the stacked PFD starts at too high a magnification, pushing Section A out of view and clipping Sections B and C.

**Root cause**
- `eo_sim/workbench/eo-studio.js` initializes `pfdZoom: 1` (line 259) and `wirePfdZoom()` (lines 1629–1655) sets `stage.style.width = "100%"` with `svg { width: 100%; height: auto; }` (`styles/eo-studio.css`, lines 689–703).
- The three `PFD_SECTIONS` `viewBox` dimensions (`eo-studio.js`, lines 31–35) are:
  - Section A: `1140 x 296`
  - Section B: `1140 x 342`
  - Section C: `1140 x 494`
  - Total height: `1132` SVG units vs. width `1140` (nearly square stack), plus three `28px` section headers and gaps.
- Fitting width only makes the stack taller than typical laptop viewport heights.

**Required fix**
- On initial entry and when clicking **Fit**, compute a true **fit-both** scale from the live viewport dimensions:
  - `scale = Math.min(availWidth / totalStackWidth, availHeight / totalStackHeight)`
  - Ensure all three sections (A, B, and C) are completely visible on screen without scrolling when opening the Studio.
- Keep `+` and `-` buttons working to zoom above or below the computed fit scale, and keep the Fit button returning to the fit-both scale.

---

## Issue 2: Remove Default `R-403` Highlight on Entry

**Observed problem**
`R-403` renders with a blue selection glow immediately upon entering Advanced EO Spec-Swap Studio, before the user selects anything.

**Root cause**
- Guided Mode initializes `selectedUnit: 'R-403'` in `eo_sim/workbench/index.html` (line 3840), which applies `.selected` to `R-403` inside `#pfd-svg-stacked`.
- `cloneStackedPfd()` in `eo_sim/workbench/eo-studio.js` (line 1589) runs `srcSvg.cloneNode(true)`, carrying over `.selected` (and any Guided Mode active/highlight classes) into the Studio clone.
- `renderPfdHighlights()` (`eo-studio.js`, line 2131) only removes `eo-pfd-out`, `eo-pfd-in`, `eo-pfd-both`, and `eo-pfd-hover`. It never clears `.selected` or `.pfd-stream-active`.

**Required fix**
- Inside `cloneStackedPfd()`, strip `.selected`, `.pfd-stream-active`, and any other Guided Mode selection/highlight classes from every cloned SVG element immediately after cloning.
- Verify that no unit or stream is highlighted on initial Studio entry; highlighting should only appear after the user selects a unit, stream, or variable (or hovers a variable row).

---

## Issue 3: Remove 120-Row Truncation and Add Collapsible Grouped Lists (Both Sides)

**Observed problem**
Clicking `T-402` (60-stage distillation column) shows badge `349` on the Calculated column, but only ~14 "Key Calculated Variables" and `120+` "All Calculated Variables" appear. Most individual stage temperatures (`t402.stage01.T`–`stage60.T`) and stage compositions (`t402.stage01.x_meoh`–`stage60.x_meoh`) are missing from the list.

**Root cause**
- **Solver data is complete:** `crates/eo_core/src/plant.rs` (lines 703–755) generates all `60 x 4 = 240` stage variables (`x_meoh`, `T`, `L`, `V`) for `T-402`. Together with associated streams and unit levers, all `349` variables are already present in `studio.allVars`.
- **UI truncates both columns to 120 rows:**
  - Calculated (right): `eo-studio.js` line 1977 runs `sortCompat(rightRestAll, studio.rightCompat).slice(0, 120)`.
  - Specified (left): `eo-studio.js` line 1936 runs `sortCompat(leftRestAll, studio.leftCompat).slice(0, 120)`.
  - Everything past row 120 is silently dropped from the DOM. Only the cherry-picked `KEY_CALCULATED_IDS` (`stage01.T`, `stage15.T`, `stage30.T`, `stage42.T`, `stage43.T`, `stage45.x_meoh`, `stage45.T`, `stage60.T`, `stage60.V`) show near the top.

**Required fix**
- Remove `.slice(0, 120)` on **both** the Specified (left) and Calculated (right) columns so every filtered variable is present and reachable.
- Keep **Key Operating Levers** (left) and **Key Calculated Variables** (right) expanded at the top.
- Group the remaining variables logically by unit/stream/stage-family so dense entities stay scannable without hiding data:
  - Example for `T-402` Calculated:
    - Streams associated with `T-402` grouped by stream ID (e.g., `S-35`, `S-36`, ..., `S-46`)
    - `T-402 Stage Temperatures · T (60)` (all 60 stages, `stage01`–`stage60`)
    - `T-402 Stage Compositions · x_meoh (60)` (all 60 stages, `stage01`–`stage60`)
    - `T-402 Liquid Flows · L (60)` (all 60 stages, `stage01`–`stage60`)
    - `T-402 Vapor Flows · V (60)` (all 60 stages, `stage01`–`stage60`)
- Auto-collapse large groups by default (for example, any group with `> 12` variables) showing the group name and exact count, expandable/collapsible on click.
- Apply the **exact same** grouping and auto-collapse rule on the **Specified (left)** side when a unit or stream has many specified variables.
- Ensure search filtering (`eo-left-search` / `eo-right-search`) expands matching groups automatically (or clearly shows match counts) so searching `stage42` or `x_meoh` immediately reveals matches.

---

## Issue 4: Scrollable Swap History List with Safe Undo & Out-of-Order Removal

**Requested behavior**
As the user swaps variables between Specified (left) and Calculated (right), show a scrollable list of applied changes with the ability to cross out / undo individual swaps (in addition to Undo Last and Revert to Base).

**Current limitation**
- `eo_sim/workbench/eo-studio.js` tracks only a single `studio.activeSwap` and a linear LIFO `studio.history` stack (lines 241, 1262–1283). It cannot display a multi-step swap log or selectively remove an earlier swap.

**Recommended design (Replay from Base, not in-place inversion)**
Do **not** attempt to algebraically "un-swap" a tangled step directly on the current Jacobian. Instead, maintain an ordered list of swap records from Base (`studio.swapLog = [{ id, pin_var_id, unpin_var_id, value, timestamp, log10_kappa }]`):
1. **LIFO undo (last swap):** Always safe and exact. Pop the last entry and restore the prior snapshot (or replay entries `0..n-2` from Base).
2. **Out-of-order removal (crossing out an earlier swap `S_i` where `i < n`):**
   - **Compute transitive variable dependencies:** Find any later swaps `S_j` (`j > i`) whose `{pin_var_id, unpin_var_id}` overlaps with `S_i`'s variables (or transitively with an already-flagged `S_k`).
   - **No overlap (independent swap):** Remove `S_i`, reset to Base, and replay the remaining list sequentially through the solver.
   - **Has overlap (variable was freed then reused by a later swap):** Show an inline confirmation listing the exact dependent swaps that would break (e.g., *"Removing `S_i` also affects `S_j` because `s01.F` was reused. Undo both?"*) with **Undo chain** and **Cancel**.
3. **Fail-closed solver check:** After computing the candidate remaining list, replay sequentially from Base and verify `DOF === 0`, structural nonsingularity (`det J != 0`), and convergence. If replay fails, restore the previous valid state and show a clear error explaining why that swap cannot be removed on its own.
4. **UI placement:** Compact scrollable strip/drawer listing each applied swap (`unpin <-> pin`) with a `×` remove button, plus existing **Undo** and **Revert to Base** controls. When no swaps are applied, collapse/hide it so it consumes zero vertical space.

---

## Issue 5: Remove Redundant Bottom Status Strip & `Test Singular Pair` Button

**Observed problem**
The bottom strip (`eo-studio.js`, lines 2268–2279) duplicates `DOF=0` (already shown in the top bar green pill: `DOF = 0 · 776 vars / 662 eqs / 114 specified`) and shows a hardcoded **`Test Singular Pair`** demo button (`testSingularConflict()`, lines 1285–1304, which always tests `t402.stage42.T <-> s01.F`).

**Recommendation / Required fix**
- **Remove the `Test Singular Pair` button** from the permanent UI (singularity rejection is already demonstrated naturally via the `Tray-Spec Conflict (S5-04)` preset).
- **Remove the redundant bottom `DOF=0` status row** to reclaim vertical height so the three stacked PFDs fit larger and more legibly on entry.
- Keep useful solver diagnostics (`log10 kappa(J)`, `max_res`, convergence status) accessible compactly — e.g., inside the existing top-bar `DOF` pill tooltip/popover or only revealed when an active warning/error occurs.

---

## Issue 6: Remove `All / SECA / SECB / SECC` Tabs Inside Both Variable Columns

**Observed problem**
Both Specified (left, line 1958) and Calculated (right, line 1999) repeat `All | SECA | SECB | SECC` section filter tabs (`eo-sec-tabs`). Users already navigate sections via the stacked PFDs and the center toolbar's `All | A | B | C` pills.

**Required fix**
- Remove `.eo-sec-tabs` from both the Specified and Calculated column headers (and drop the unused `leftSec` / `rightSec` filter UI wiring if nothing else sets them).
- Rely on clicking units/streams on the PFD diagrams (plus the per-column search box) for filtering, freeing vertical space in both lists.

---

## Issue 7: Add Explicit Dotted Version Number Next to Commit Hash

**Requested behavior**
Display an explicit dotted version label alongside the commit hash next to `About & Build` (e.g., `v13.1.3 172958c`) so builds are identifiable at a glance without exposing total internal iteration count. Only increment the dotted version when explicitly requested by Carlos.

**Location**
- `eo_sim/workbench/index.html` line 1878:
  ```html
  <span id="build-commit-hash" class="mono" title="Build commit">172958c</span>
  ```
- **Required fix:** Prepend a dedicated version span (e.g., `<span id="build-version" class="mono">v13.1.3</span>`) or render `v13.1.3 · <commit-hash>` inside the masthead badge next to `#btn-about-build`, updating the hash on commit while holding the dotted version until instructed to bump it.

---

## Issue 8: Remove Confusing `● OUT` / `● IN` Legend from PFD Toolbar

**Observed problem**
The `Stacked PFD` toolbar (`eo_sim/workbench/eo-studio.js`, lines 1341–1344) shows `● OUT` and `● IN` dots, which are ambiguous ("out of what? into what?").

**Required fix**
- Remove `.eo-pfd-legend` (`OUT` / `IN` dots) from the PFD toolbar.
- Rely on the left/right column context (`Release Specified` / `Specify Calculated`) and direct unit/stream highlighting on the PFD when a variable is actively selected.

---

## Issue 9: Remove `− | Fit | +` Zoom Controls from PFD Toolbar

**Observed problem**
The `− | Fit | +` buttons (`eo_sim/workbench/eo-studio.js`, lines 1346–1350) add toolbar clutter and compete with the adaptive section view.

**Required fix**
- Remove `#eo-pfd-zoom-out`, `#eo-pfd-zoom-fit`, and `#eo-pfd-zoom-in` from the PFD toolbar.
- Rely on:
  1. Automatic **fit-both** scaling on entry (Issue 1) so all three sections (A, B, and C) are visible immediately without manual zooming.
  2. Adaptive focus/expand on click (clicking a section header or `A | B | C` pill zooms cleanly into the relevant section; clicking again or clicking **All** returns to the full 3-section fit-both view).
- Keep the toolbar minimal — removing both the `OUT/IN` legend and the zoom buttons trims unnecessary chrome and keeps the focus on the diagrams.

---

## Issue 10: Eliminate Confusing `M` / "Metric" vs. "Calculated" Distinction

**Observed problem**
In the workbench, items tagged `M` / `Plant Metric` (`PLANT_METRICS` in `eo_sim/workbench/eo-studio.js`, lines 87–98: Margin, Hot-Spot, Conv., Inerts, Jet Flood, H₂O wt%, Steam, Comp., Surge, Purge) look identical in role to **Calculated** variables, causing confusion about what `M` vs. `Calculated` means.

**Root cause / fact**
In an EO flowsheet, **all 10 Plant Metrics are calculated outputs** (either direct solver outputs or derived post-processing quantities like operating margin `$MM/yr`).

**Required fix**
- Treat Plant Metrics uniformly under **Calculated** in the workbench UI (remove the separate `M` / `Plant Metric` category split that makes them look like a different variable type).
- If a distinction is ever helpful for debugging economics vs. state vars, use a subtle tooltip (e.g., *"Derived plant output"*), not a competing top-level type badge.

---

## Issue 11: Drag-and-Drop Rules for `X`, `Y`, and `Slice` (Specified-Only + Slice Drop Zone)

**Observed problem**
Users need clear feedback that **only Specified variables** can be dragged into sweep axes (`X`, `Y`, and `Slice`), and `Slice` needs to support drag-and-drop directly like `X` and `Y`.

**Required fix**
- Make **`X`, `Y`, and `Slice`** all first-class drag-and-drop targets (no dropdown-only `Slice`).
- Clearly state on/near the axis slots: **"Drop Specified variable"** (so the user knows immediately that Calculated variables cannot be swept without swapping them to Specified first).
- Reject dragging a **Calculated** variable onto `X`, `Y`, or `Slice` with a clear inline message (e.g., *"Only Specified variables can be assigned to X, Y, or Slice — swap it to Specified first."*).

---

## Issue 12: Direct Click-to-Edit Numeric Stops (4-Variable & 5-Variable Grids) [NON-NEGOTIABLE INVARIANT]

**Observed problem**
This requirement has reverted multiple times: users **still cannot click a stop value directly and type a new number** on 4-variable and 5-variable matrices (`colAxis.stops`, `rowAxis.stops`, and slice stops).

**Required fix (persisted in `preference-kernel/SKILL.md` so it never reverts)**
- Every displayed numeric stop on `colAxis`, `rowAxis`, and `slice` controls **must be directly click-to-edit inline**:
  - Click the stop chip/number -> turns into a focused numeric `<input>` right in place.
  - Press `Enter` or blur -> validates bounds/order and commits immediately, triggering live re-evaluation.
  - Press `Escape` -> cancels and restores the previous number.
- Never replace direct click-to-edit stops with read-only text, modal forms, or slider-only editors.

---

## Issue 13: Remove Redundant `P1`–`P4` Dropdown Selectors

**Observed problem**
With direct drag-and-drop onto plots, the legacy `P1`–`P4` dropdown selectors duplicate plot variable assignment and clutter the UI.

**Required fix**
- Remove the `P1`–`P4` dropdown selectors once direct drag-and-drop onto each plot card is wired and verified.
- Provide a clean `×` button (or replace-on-drop behavior) on each plot card so users can still swap or clear a plotted variable effortlessly without dropdowns.

---

## Issue 14: Calculated-Variable Sliders & Reverse Calculation on Selected `X` / `Y` / `Slice`

**Goal**
Mirror the regular workbench's unlabeled KPI slider behavior (see `KPI_SLIDER_AND_DND_HANDOFF.md`) in the Advanced EO workbench: when the user selects an active independent control (`X`, `Y`, or `Slice`), dependent **Calculated** variables should display a slider (with subtle sparkline) that drives that active control smoothly across its full domain, including non-monotonic (peaked/valley) curves.

**Key insight: one 1D sweep covers ALL 662 calculated variables at once**
You do **not** need a separate pre-calculation per Calculated variable:
- Every single EO solve returns the **entire** state vector (all ~662 calculated values simultaneously).
- Therefore, when the active independent control (`X`, `Y`, or `Slice`) is selected or a held control / swap changes, run **one** background 1D sweep (e.g., ~25–35 points across `[min, max]` inside `spec-swap-worker.js`, holding other controls fixed).
- From that single sweep, derive for every **visible/watched** Calculated variable:
  1. Whether it is sensitive to the active axis (if flat, show *"Constant across current control"* with no slider).
  2. Its curve shape / sparkline (monotonic up, monotonic down, peaked, valley, or multi-extremum).
  3. Continuous slider parameterization across the active axis domain (so dragging never suffers branch-jumping or inverse-solver jitter, and dragging right moves toward higher values on monotonic-down curves).
- **While dragging:** Scrub smoothly along the pre-swept curve at 60 fps (updating the active `X`/`Y`/`Slice` control, plots, and PFD in lockstep). Fire a throttled/on-release live EO solve if exact residual convergence is needed.
- **Caching:** Cache the sweep keyed by `(swapLog, activeAxis, heldControlValues)` so selecting or dragging different Calculated variables along the same axis requires zero recomputation.
- **Non-blocking UX:** Run the sweep asynchronously in the worker and show subtle loading shimmer only until the single sweep returns; never block typing or clicking.

---

## Issue 15: Non-Advanced Base Scenarios — Eliminate Flat/Zero-Contour Plots & Fix 3×3 Grid Layout

**Observed problems (from screenshot of 3×3 matrix)**
1. **Flat, zero-contour base plot:** Plotting `Steam` (`E-411 Steam Cost`) shows `$2,494/hr` identically in all 9 tiles (completely blank light-blue boxes with zero contour lines).
2. **X-axis tick label collision:** Bottom-row tick labels overlap unreadable strings (`1,991.1152,336.6372,693.`).
3. **Unequal square sizes across columns:** Left-column tiles (`ROW L/M/H`, col 1) render visibly smaller than columns 2 and 3 because Y-axis tick labels (`8.0`, `4.6`, `1.2`) consume width inside the first column's `Strict 1:1` box.
4. **Legacy `Edit` / `Edit rows` links still present** instead of direct click-to-edit stops (see Issue 12).

**Required fixes**
1. **Audit all non-advanced base scenarios** (`S1`–`S5` default views) programmatically: flag any scenario whose default plotted variable(s) are flat or have very few contour levels across the default axis domain. Either switch the default plotted variable to a physically responsive output or adjust the default initial conditions/axis ranges so every base scenario opens with meaningful, readable contours.
2. **Format and space X-axis tick labels** cleanly (appropriate significant digits/rounding, e.g., `1,991`, `2,337`, `2,693`, or compact `2.0k`) so adjacent ticks never touch or overlap.
3. **Align all 9 tiles in 3×3 grids to identical dimensions** by putting the Y-axis tick labels in their own dedicated gutter column to the left of Column 1 (instead of inside Column 1's box).
4. **Replace `Edit` / `Edit rows` links** with direct inline click-to-edit on every row/column stop chip (per Issue 12).

---

## Issue 16: Remove "No Breakpoint" Noise & Simplify Naming to "Advanced Mode"

**Observed problems**
1. **"No breakpoint" badge/label** appears in Advanced Mode even when a user is building/exploring their own specification swap — breakpoints are a Guided Scenario concept, not required here.
2. **Inconsistent / verbose mode labels:** Phrases like *"Custom Advanced Mode"* or *"Custom EO Scenario"* add unnecessary jargon. Outside the Guide (which can explain the under-the-hood EO architecture in detail), the user-facing mode should simply be called **"Advanced Mode"**.

**Required fixes**
- Hide or omit **"No breakpoint"** indicators inside Advanced Mode (only show breakpoints where a scenario explicitly defines one in Guided Mode).
- Standardize user-facing mode naming across headers, buttons, and status labels to plain **"Advanced Mode"** (drop *"Custom Advanced Mode"* and avoid surfacing *"EO"* jargon in routine chrome; reserve deep EO terminology for the Guide / Build & QA documentation).

---

## Issue 17: Drag Any Pop-Up from Anywhere Inside (Left-Click) + Consistent Dismiss

**Requested behavior**
Any pop-up/floating card should be draggable by left-clicking and dragging **anywhere inside it** (not only a narrow title bar), while preserving normal interaction with buttons, inputs, links, and close controls.

**Required fix**
- Attach a shared Pointer Events drag handler (`pointerdown` / `pointermove` / `pointerup`, ~5 px move threshold) to all floating pop-ups/consult cards/popovers.
- **Ignore drag initiation** when the pointer starts on interactive controls (`button`, `a`, `input`, `select`, `textarea`, `[contenteditable]`, slider thumbs/tracks, or scrollbars) so clicking `×`, typing, or scrubbing never drags the card unexpectedly.
- Clamp dragged position within viewport bounds (`8–12 px` edge padding) so no pop-up can be dragged off-screen.
- **Dismiss behavior (avoid right-click-to-close on body):** Keep the `×` button plus **click-outside** (when not a non-modal reference card intentionally kept open) and **`Esc`** to close the topmost pop-up. Do **not** bind global right-click-to-close inside pop-up bodies because `eo-studio.js` (lines 4127–4266) already uses right-click (`contextmenu`) to *open* the draggable quick-consult pop-up and body right-click preserves browser copy/inspect.

---

## Issue 18: Make All Pane Widths and Heights Resizable in Advanced Mode

**Observed problem**
Several panes/boxes and intervening boundaries inside Advanced Mode (Spec-Swap Studio and the launched workbench) cannot be resized. Currently `eo-studio.js` only wires a single splitter (`wireVerticalSplitter()`, line 1680).

**Required fix**
- Add draggable vertical **and** horizontal splitters on **every** pane boundary and intervening section divider (e.g., left column | center PFD | right column, and top/bottom dividers between plot area, controls/watch rail, PFD, and tables).
- Use Pointer Events (`ew-resize` / `ns-resize`) with sensible `min`/`max` pixel clamps so no panel can collapse into an unusable strip.
- Trigger layout/SVG resize callbacks (e.g., PFD fit-both recompute and plot redraw) live on drag/release.
- Persist user-chosen sizes in `localStorage` (with a reset-layout fallback if viewport shrinks dramatically).

---

## Issue 19: Remove Duplicate Top `R-403 Drum Temp` Bar in Advanced Mode

**Observed problem**
The top `R-403 Drum Temp` control bar (`#console-bar` from Guided Mode) sticks out separately above the workspace even though `X`, `Y`, and `Slice` already live inside the Advanced Mode axis box.

**Required fix**
- Hide the redundant top `#console-bar` slider row while in Advanced Mode so **`X`, `Y`, and `Slice` exist in one single place** (single source of truth), reclaiming vertical screen height and removing visual duplication.
- Keep `#console-bar` unchanged in Guided Mode.

---

## Issue 20: Trim Redundant Card Actions in Advanced Mode (Keep `IOW` / `SOL` & `Equations` On Demand)

**Observed problem**
Variable/metric cards and tabs carried over from Guided Mode include extra controls such as a **`Plot ...`** button next to **`Equations`**, plus **`Selected` / `Save`**, **`IOW`**, and **`SOL`** badges.

**Keep vs. remove in Advanced Mode**
- **Keep:**
  - **`IOW` / `SOL` limits** wherever physically defined (e.g., `R-403` Hot-Spot `270 °C / 300 °C`, `T-402` flood, `C-404` surge) — real operating envelopes apply in both Guided and Advanced Mode.
  - **`Equations` (on demand)** inside click-to-inspect cards/drawers so engineers can verify governing model relations when needed.
- **Remove / simplify:**
  - Redundant **`Plot <var>` / `On Plot`** button next to `Equations` (replaced by direct drag-and-drop onto plots per Issue 13).
  - Redundant per-card **`Selected` / `Save`** actions that duplicate the top-bar Save/Load or Watch rail selection.

---

## Verification Checklist for Implementation Session

1. On opening Advanced EO Spec-Swap Studio (at typical desktop/laptop viewport, e.g., `1440x900` and `1280x720`):
   - Masthead shows the dotted version label next to the commit hash and `About & Build` (e.g., `v13.1.3 · <hash>`).
   - All three PFD sections (A, B, and C) are fully visible without vertical or horizontal scrolling.
   - `R-403` has no blue highlight/glow; zero units or streams are highlighted until clicked or hovered.
   - PFD toolbar no longer shows the `● OUT` / `● IN` legend or the `− | Fit | +` zoom buttons.
   - Clicking a section header or `A | B | C` pill adaptively focuses/expands that section; returning to `All` fits all three PFDs cleanly again.
   - Bottom `Test Singular Pair` / duplicate `DOF=0` bar is gone, giving the PFD stack extra vertical room.
   - `All / SECA / SECB / SECC` tabs are gone from both Specified and Calculated columns.
2. Clicking `T-402` on the PFD:
   - Calculated column count (`349` or live total) equals the total count of variables accessible across the rendered groups (zero dropped rows, no `120+` cap).
   - Expanding the `T-402` stage groups displays all 60 temperatures (`stage01.T`–`stage60.T`), all 60 compositions (`stage01.x_meoh`–`stage60.x_meoh`), all 60 liquid flows (`L`), and all 60 vapor flows (`V`).
   - Large groups start collapsed with accurate counts and toggle cleanly on click.
3. Same collapsible grouping behavior verified on the Specified (left) side for a dense unit/filter.
4. Clicking any variable still supports the 2-click swap workflow and updates PFD highlights accurately.
5. Applying 2+ swaps populates the scrollable applied-changes list:
   - Removing the last swap reverts cleanly.
   - Removing an independent earlier swap replays cleanly from Base with `DOF = 0` and converged status.
   - Attempting to remove an earlier swap whose variable was reused by a later swap warns about the dependent swap chain and never leaves `DOF != 0` or a broken state.
6. Workbench polish checks:
   - No separate confusing `M` / `Plant Metric` type competing with `Calculated`.
   - `X`, `Y`, and `Slice` all accept drag-and-drop **only** for Specified variables, with clear feedback when a Calculated variable is dropped.
   - Every stop on 4-variable and 5-variable matrices (`colAxis`, `rowAxis`, `slice`) is directly **click-to-edit inline** (`Enter`/blur commits, `Esc` cancels).
   - Legacy `P1`–`P4` dropdowns are removed; dropping directly onto plots replaces/assigns the variable cleanly.

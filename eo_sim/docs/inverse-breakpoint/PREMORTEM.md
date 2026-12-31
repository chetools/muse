# Pre-Mortem: Inverse Breakpoint Solver & EO Spec-Swap Explorer

**Date:** 2026-12-31
**Base commits:** `b631d69` (initial audit) + `4f2241d` (`fix/methanol-workbench-batch`, 3-tab 50/50 drawer)
**Scope:** Two-phase implementation plan
- **Phase 1:** Surrogate 1D Limit Finder + Custom Limit (inside the existing Breakpoints tab of `drawer-v4.js`)
- **Phase 2:** EO Any-Variable Spec-Swap Explorer + background `probe_bounds` (wiring existing `eo_core.wasm` commands through `solver/eo-worker.js`)

This document imagines that Phase 1 and Phase 2 shipped and failed in front of ChemE students or reviewers. Each risk lists the concrete root cause verified in the current codebase, the mitigation, and the acceptance test that blocks it.

---

## High-Severity Failure Modes

### 1. Silent model mismatch (Surrogate vs. EO Kernel)
- **Failure:** A student uses Phase 2 to swap `t402.stage45.x_meoh = 0.58` by freeing `reflux_ratio`, expects the main contour plot and margin KPI to update, and sees stale or contradictory values.
- **Why it happens:** `solver-adapter.js` (lines 5-10) intentionally makes `evalPlant()` (surrogate) the single KPI source of truth for contours and KPI tiles. Only 5+1 inputs (`T_R403`, `phi`, `RR`, `T_flash`, `P_loop`, and S1-03 `x_target`) map to real EO kernel pins (`solver/wasm-adapter.js:12-39`). Unmapped inputs (`R_rec`, `Q_R`, `T_CW`, `SN`, `a_cat`, `O2_CH4`, `S_C`, `F_tpd`, `P_col`, economics) and internal EO variables (like `t402.stage45.x_meoh`) do not round-trip into `evalPlant()`.
- **Mitigation:**
  - Keep Phase 1 purely on `evalVar` (`evalPlant`), where every KPI and contour shares one source of truth.
  - Keep Phase 2 inside its own mode toggle (**Spec Swap (EO)**) with an explicit **Before -> After EO State** card (`var_id`, old value, new value, freed knob old/new value, iterations, `max_residual`, `source: "wasm"`). Never overwrite or silently fake surrogate KPI tiles from an unmapped EO swap.
- **Gate:** Playwright / DOM check asserts that switching to **Spec Swap (EO)** displays the EO-only source banner and never mutates unrelated surrogate KPI values.

### 2. Clamped or non-monotonic curves break naive root-finding
- **Failure:** Newton or unbracketed secant divides by zero on flat clamped regions, oscillates, or returns the *far* root on bell-shaped curves (e.g., `T_R403` vs. `conv_sp` or `margin`) instead of the first limit encountered from the base point.
- **Why it happens:** `solver/surrogate-adapter.js` applies `clamp(...)` on almost every output (`y_inerts`, `conv_sp`, `dT_ad`, `c404_MW`, `makeup_MW`, `surge_margin`, `x_H2O_wt`, `jet_flood`).
- **Mitigation:** Use a **two-stage bracketed solver**: uniform coarse scan (`N = 96` or `128` samples across `[min, max]`) to collect *every* sign-change bracket, followed by bisection refinement (`|b - a| <= min(step/10, 1e-4 * span)` or `|f(mid)| <= tol`). Return all roots sorted by distance from the current/base point (`MULTI` status when >1 root).
- **Gate:** Automated Node test across all 20 scenarios verifies `|evalVar(x*) - target| <= tol` for every `FOUND`/`MULTI` root and checks at least one non-monotonic case (`S1-01` `T_R403` vs. `margin` or `conv`).

### 3. Background `probe_bounds` leaks worker state or blocks/thrashes UI
- **Failure:** Clicking rapidly between `t402.stage45.x_meoh`, `t402.stage30.T`, and different candidate knobs leaves stale `[lo, hi]` bounds overwriting the newly selected variable, or stalls `schedulePoint()` live solves.
- **Why it happens:** `solver/eo-worker.js` holds a single synchronous `eo_core.wasm` instance with `lastPoint` warm-start state. A background `probe_bounds` continuation loop sharing that worker will queue behind or mutate active state if not strictly isolated or cancelled.
- **Mitigation:**
  - Pass a monotonically increasing `probeToken` per selection. Discard any `probe_bounds` chunk whose token is stale.
  - Send `cancelled: true` / drop continuation immediately on selection change, and `reset_base` cleanly before a new swap+probe sequence.
  - Consider a dedicated worker instance (same pattern as `solver-worker.js`) if probing ever introduces latency to live `schedulePoint()` solves.
  - Always enforce `max_solves` (e.g., 4-8 per chunk) and `time_cap_ms` so the UI updates progressively.
- **Gate:** Rapid-switch stress test selects 5 variables in <1 s and asserts the final displayed `[lo, hi]` matches the last selected `var_id` only.

### 4. Connected basin misread as global feasibility
- **Failure:** User sees `[0.512, 0.604]` from `probe_bounds` and assumes values outside it are physically impossible, when in fact Newton only diverged along that continuation branch (or hit the probe budget cap).
- **Why it happens:** `cmd_probe_bounds` (`crates/eo_core/src/sim.rs:1468`) walks outward from the current converged point in `direction = -1` and `+1`. It finds the **connected feasible basin**, stopping at the first failure, physical bound, or `Budget`.
- **Mitigation:** Always display the label **"Connected feasible range (from current point)"** plus explicit `lo_reason` / `hi_reason` text (`physical bound`, `diverged`, `budget cap`, etc.). If `truncated === true`, offer a **"Probe further"** button that resumes with `continuation`.
- **Gate:** Unit/integration check verifies `lo_reason`, `hi_reason`, and `truncated` are surfaced verbatim in the UI copy whenever non-null.

---

## Medium-Severity Failure Modes

### 5. Slider step rounding makes "Jump" miss the reported exact value
- **Failure:** The Limit Finder reports `Hot-Spot = 270.0 °C at T_R403 = 256.3 °C`, the user clicks **Jump**, and the UI lands on `256.5 °C` showing `270.2 °C`, looking buggy.
- **Mitigation:** Round Jump targets only when required by the slider's `step`, and explicitly note both values when they differ by more than half a tolerance (e.g., `Exact: 256.3 °C · Slider step: 256.5 °C`). Keep the exact unrounded `x*` in the table.

### 6. Custom Limit unit mismatch (`margin` in `$/hr` vs. `$MM/yr`)
- **Failure:** User enters `50` into Custom Limit expecting `$50MM/yr`, or `0` expecting break-even, while `evalPlant` returns `margin_hr` in `$/hr`.
- **Mitigation:** Always evaluate through `OUTPUT_CATALOG` (`eo_sim/workbench/data/output-catalog.js`), which already converts `margin` to `$MM/yr` using `ON_STREAM_HR_PER_YR = 8400` (`data/formatters.js:67`). Display the exact unit label right next to the target input box.

### 7. Masked/infeasible cells produce false crossings
- **Failure:** On `S2-03` (`T_flash < T_CW + 5 °C`) or `S5-04` (mode B/C singular/fold regions), the coarse scan interpolates across a masked region and reports a phantom crossing.
- **Mitigation:** Call `maskAt(caseObj, x, y, col, row)` during the coarse scan (`solver-adapter.js:162`). Never form a bracket across a masked sample; report `MASKED` / partial-domain warning when any sample on the axis is masked.

### 8. Collision with in-flight UI fixes in `drawer-v4.js`
- **Failure:** Implementing Phase 1 directly on `fix/methanol-workbench-zero-defect` causes merge conflicts with ongoing layout/docking fixes.
- **Mitigation:** Keep Phase 1 and Phase 2 behind separate PRs created **after** the current UI fix branch merges to `main`. This handoff PR is docs-only (`eo_sim/docs/inverse-breakpoint/`).

---

## Low-Severity Failure Modes

### 9. Overwhelming users with 776 raw EO variables in Phase 2
- **Mitigation:** Group the Phase 2 dropdown into readable categories (*T-402 Column Stages 01-60: `x_meoh`, `T`, `L`, `V`*, *Key Reactor & Flash Streams*, *All Free Variables (Advanced Search)*). Default to a concrete example (`t402.stage45.x_meoh`).

### 10. Irrelevant `INSENSITIVE` rows cluttering the Phase 1 table
- **Mitigation:** If a constraint's range across `[axis.min, axis.max]` is `< 1e-6`, collapse it into a quiet `"Unaffected by this slider"` footer count rather than filling the table with dead rows.

### 11. Already-breached base/live state hides the recovery point
- **Mitigation:** Compute whether the current operating point already violates each limit (`ALREADY_BREACHED`). Still show `x*` if a crossing back into the safe region exists inside `[min, max]`.
---

## Phase 2 Advanced (EO) UI & State-Machine Addendum (1-Wave, 3-Lens Discovery Pass)

Added after extending Phase 2 with an explicit **Advanced (EO)** mode, a PFD-docked Unit Variable Table (flagship: 60-stage `T-402` matrix), and Pointer-Events drag-and-drop onto a 1-row `#eo-custom-strip` below the 2x5 `#kpi-ribbon`.

### 12. Hidden drop target in Focus PFD and Guide-on-PFD modes
- **Failure:** User clicks `T-402` and tries to drag a stage variable onto `#eo-custom-strip`, but `#plots-pane` is `display: none` in both `#stage-body.focus-pfd` (`index.html:161`) and `body.wb-guide-open[data-drawer-left="pfd"]` (`index.html:1374`).
- **Mitigation:** Mirror a compact `#eo-custom-strip` bar directly below `#pfd-top-bar` whenever `#plots-pane` is hidden, backed by the same watched/pinned state.
- **Gate:** Playwright asserts `stripBox.width > 0 && stripBox.height > 0` in Desktop Split, Focus PFD, and Guide-on-PFD modes.

### 13. Unit table occlusion and `overflow: hidden` drag-ghost clipping
- **Failure:** A floating popover for the 60-stage `T-402` table covers `#eo-custom-strip`, or HTML5 Drag API ghosts clip at `#pfd-pane` / `#plots-pane` `overflow: hidden` boundaries (and fail on iPadOS Safari).
- **Mitigation:** Dock `#eo-unit-table` as a collapsible bottom flex panel inside `#pfd-pane` (`flex: 0 0 clamp(170px, 34%, 250px)`) in Desktop Split (right-side `320px` rail in Focus PFD; fixed bottom sheet `<= 45vh` on mobile). Use **Pointer Events** (`pointerdown/move/up` + `setPointerCapture`) with a `position: fixed; pointer-events: none; z-index: 9999` ghost on `document.body`, plus a keyboard/touch `+` button on every cell/row.
- **Gate:** Playwright asserts zero bounding-box overlap between `#eo-unit-table` and `#eo-custom-strip` at `1280x720` and `1440x900`.

### 14. Vertical compression at `1280x720`
- **Failure:** Adding `#eo-custom-strip` and `#eo-unit-table` squeezes contour plots or PFD SVG height below usable thresholds on laptop viewports.
- **Mitigation:** Keep the 2x5 `#kpi-ribbon` intact (do not grow to 3x5/4x5), lock `#eo-custom-strip` to 1 row (`max-height: 42px; flex-shrink: 0`) visible only in Advanced (EO) mode, and cap `#eo-unit-table` at `<= 34%` of `#pfd-pane`.
- **Gate:** Playwright asserts `plotBox.height >= 240` and `svgBox.height >= 220` with both `#eo-custom-strip` and `T-402` table open at `1280x720`.

### 15. `swapKeyOf` omits `unpin_var_id` (`eo-worker.js:115`)
- **Failure:** Swapping the same `pin_var_id` at the same `value` against a *different* freed knob (`unpin_var_id`) hits a stale warm cache entry in `eo-worker.js` / `eoPointCache`.
- **Mitigation:** Key both `swapKeyOf` and `eoPointCache` on `[pin_var_id, unpin_var_id, value]`.
- **Gate:** Automated test swaps the same `pin_var_id` against two distinct candidate knobs and asserts `dof === 0`, `n_pins === 114`, and the freed variable switches in `get_state`.

### 16. Freed-slider pin collision and `S1-03` double-swap collision
- **Failure:** Moving the console `RR` slider while `reflux_ratio` is unpinned by an active Spec-Swap throws `set_pinned_value failed`; on `S1-03` (which already swaps `s43.z.CH3OH` / `reflux_ratio`), stacking a second swap fails in `sim.rs:1943`.
- **Mitigation:** Enforce **1 active Spec-Swap + up to 4-5 Watch slots** (atomic replace when pinning a new chip). Filter `activeSwap.unpin_var_id` out of `pinsFor` and lock its console slider as `EO-freed`. Render `S1-03`'s scenario swap as a locked chip in `#eo-custom-strip` (never stacking a second `commit_swap`).
- **Gate:** Pin `t402.stage45.T` (unpinning `reflux_ratio`), trigger an `RR` update, and assert zero worker errors and `reflux_ratio` solves freely.

### 17. Shared-worker termination and stale `probe_bounds` race
- **Failure:** `wasm-adapter.js:128` (`cancelAll`) terminates `eo-worker.js` on sweep aborts, and `points`/`solvability` call `reset_base` (`eo-worker.js:223,305`), killing progressive `probe_bounds` continuations or allowing a late chunk from chip A to overwrite chip B's `[lo, hi]`.
- **Mitigation:** Run Spec-Swap and `probe_bounds` in a **dedicated Spec-Swap worker** separate from `eo-worker.js`, and tag every chunk with a monotonic `swapEpoch` (dropping mismatched replies).
- **Gate:** Abort `probe_bounds(A)` mid-stream by pinning B and assert B's `[lo, hi]` slider bounds never reflect A.

### 18. Silent `K`/`degC` or `mol frac`/`mol%` unit swap bug
- **Failure:** User enters `75` (`degC`) for a stage temperature and the kernel receives `75 K`, or enters `55` (`mol%`) and the kernel receives `55.0` mole fraction.
- **Mitigation:** Keep kernel SI (`K`, `mol/mol`) as the sole source of truth in state and drag payloads; convert strictly at the UI boundary via one shared `UnitRegistry` (`toDisplay` / `toKernel`), showing raw SI on hover.
- **Gate:** Unit test asserts entering `75 degC` emits `348.15` to `commit_swap` and `55 mol%` emits `0.55`.

### 19. Stage-numbering inversion on `T-402`
- **Failure:** Students misread stage 1 as the reboiler instead of the condenser (or vice versa).
- **Mitigation:** Order the pivoted 60-row matrix top-down and explicitly label `1 (Cond)` and `60 (Reb)` in the Stage column.
- **Gate:** DOM test asserts `T[1] < T[60]` and `x_MeOH[1] > x_MeOH[60]` in the rendered `T-402` table.

### 20. Gibbs phase-rule over-specification (`T[i]` + `x_MeOH[i]` at fixed `P`)
- **Failure:** A student attempts to pin a thermodynamically dependent variable pair at fixed column pressure and hits a cryptic Newton singularity.
- **Mitigation:** Surface the pre-commit DM/rank bucket check (`singular`) with a clear pedagogy message (`"Dependent T-x pair at Stage i"` or kernel `reason`) before commit.
- **Gate:** Attempting a singular pair blocks commit with a readable explanation instead of solver divergence.
### 21. Progressive EO pending cells misread as infeasible/masked regions
- **Failure:** During a progressive 2D/3D EO contour calculation, uncalculated regions look identical to `MASKED` / diverged cells, causing students to think part of the operating window is physically infeasible before the solver finishes.
- **Mitigation:** Render uncalculated cells with a distinct low-contrast pending tint/pattern and a subtle live progress counter (`EO solved/total`) separate from the `MASKED`/infeasible hatch, clearing the pending overlay cleanly as each chunk lands.
- **Gate:** Playwright / canvas inspection test verifies pending cells use a distinct style from `MASKED` cells mid-solve and zero pending cells remain once the final chunk completes.

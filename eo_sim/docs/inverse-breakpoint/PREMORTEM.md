# Pre-Mortem: Inverse Breakpoint Solver & EO Spec-Swap Explorer

**Date:** 2026-12-31
**Base commit:** `b631d69` (`chetools/muse`, `eo_sim/workbench/` and `eo_sim/crates/eo_core/`)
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

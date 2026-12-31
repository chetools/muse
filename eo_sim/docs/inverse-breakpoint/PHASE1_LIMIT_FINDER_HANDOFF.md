# Phase 1 Handoff: Surrogate 1D Limit Finder + Custom Limit

**Target repo:** `chetools/muse`
**Base branch:** `main` (wait until `fix/methanol-workbench-batch` lands on `main`)
**Rust/WASM changes:** None
**Estimated size:** ~220-320 lines of JS + 1 Node verification script

---

## 1. Goal

Add a real **1D inverse Limit Finder** to `eo_sim/workbench/drawer-v4.js` aligned with the consolidated **3-tab 50/50 drawer** (`Guide | Metrics | Model`) from `fix/methanol-workbench-batch`:
1. The scenario story breakpoint card (`#guide-breakpoint-card`, `Play to breakpoint`) already lives inside the **Guide** tab; do not duplicate it.
2. Mount the Limit Finder as a segmented sub-view inside the **Metrics** tab (`Live KPIs | Limit Finder`, which already pairs automatically with the `Plots` left companion pane) OR, if preferred, as a dedicated `Limits` tab. Do not reuse the name `Breakpoints`, since the top-bar `Breakpoint` button animates `#guide-breakpoint-card` in `Guide`.
2. Given the current pinned plant state and a user-selected swept variable (`X`, `Y`, or `Slice` on the active scenario), solve backward along that axis for **all standard IOW / SOL / break-even limits** at once, sorted by distance from the current point.
3. Provide a **"Define your own custom limit"** row (`KPI` dropdown + target value input + clickable example chips + `Solve` / `Jump`) so users can invert any catalog output to any numeric target.

---

## 2. Files to Create / Modify

1. **Create** `eo_sim/workbench/solver/breakpoint-solver.js`
   - Pure ES module, zero DOM access, importable under Node for unit tests.
   - Exports:
     - `LIMIT_PRESETS`: standard limits derived from `eo_sim/workbench/data/output-catalog.js`:
       - `margin`: `0` (`$MM/yr`, Break-even)
       - `hotspot`: `270` (IOW), `300` (SOL) (`°C`)
       - `inerts`: `20` (IOW), `24` (SOL) (`mol%`)
       - `flood`: `80` (IOW), `85` (SOL) (`%`)
       - `water`: `0.095` (Hairline), `0.100` (IMPCA SOL) (`wt%`)
       - `surge`: `12` (IOW low), `10` (SOL low) (`%`)
     - `CUSTOM_LIMIT_EXAMPLES`: 3-4 clickable chips (e.g., `Margin = $50MM/yr`, `Inerts = 18 mol%`, `H2O = 0.05 wt%`, `Conv. = 22%`).
     - `solve1DBreakpoint(evalFn, min, max, target, opts)`:
       - `opts`: `{ samples = 96, step = null, current = null, maskFn = null, absTol = 1e-4, relTol = 1e-4 }`.
       - Coarse uniform scan skipping masked or non-finite samples; never bracket across a masked sample.
       - Bisection refinement on every sign-change bracket until `|b - a| <= min(step ? step / 10 : Infinity, 1e-4 * (max - min))` or `|f(mid)| <= tol`.
       - Return object:
         ```js
         {
           status, // "FOUND" | "MULTI" | "NO_CROSSING" | "INSENSITIVE" | "MASKED"
           roots: [{ x, xSnapped, fVal, distFromCurrent }], // sorted nearest-first
           closest: { x, y, gap }, // always populated when finite samples exist
           direction, // "below" | "above" | null (for NO_CROSSING)
           hadMasked: boolean,
           yMin, yMax
         }
         ```
     - `scanAllLimits(caseObj, axisRole, state, evalVarFn, maskFn)`:
       - Runs `solve1DBreakpoint` for each preset in `LIMIT_PRESETS`.
       - Annotates `alreadyBreached` comparing live value against limit direction (`warn`/`bad` vs `warnLow`/`badLow`).
       - Splits results into `activeRows` (sorted nearest root first, then closest `NO_CROSSING`) and `insensitiveCount`.

2. **Modify** `eo_sim/workbench/drawer-v4.js`
   - Add `limitFinderHtml(ctx, caseObj, tb)` (replacing the unreachable legacy `breakpointsTabHtml`) and mount it inside the **Metrics** tab sub-toggle (`Live KPIs | Limit Finder`):
     - Sweep axis selector (`X`, `Y`, `Slice`; hide roles absent on the active case).
     - All-Limits table: `Constraint | Limit | Exact x* | Δ vs Live | Status | Jump`.
       - Show secondary root badge if `status === "MULTI"`.
       - Show `Already breached` badge when live value violates the limit, still offering **Jump** to recovery root if found.
       - Show clean gap text for `NO_CROSSING` (e.g., `Always below (max 261.2 °C at 266.0 °C)`).
       - Collapse `INSENSITIVE` rows into a quiet summary line (`N limits unaffected by this axis`).
     - Custom Limit card: `KPI` select (all 10 `OUTPUT_CATALOG` items with live unit label), numeric input, example chips, **Solve**, and **Jump** button.
     - Retain `Reset to base` and the compact Base vs. Live summary table below if helpful, or move Base vs. Live behind a `<details>` toggle to keep vertical height tight.
   - Wire `Jump` handler via `bridge` (add a small `setAxisValue(role, value)` helper on `W9Bridge` if not already present) so jumping snaps to the slider value, refreshes plots/KPIs, and triggers `schedulePoint()` for the async EO check.
   - Preserve exact unrounded `x*` in the table; if `xSnapped !== x`, show a small note (`Slider step: <xSnapped>`).

3. **Create** `eo_sim/workbench/tools/test_breakpoint_solver.mjs`
   - Node smoke test verifying:
     - Monotonic roots (`S1-02` `phi` -> `inerts = 20, 24`).
     - Non-monotonic multi-root case (`S1-01` `T_R403` -> `margin` / `conv`).
     - `NO_CROSSING`, `INSENSITIVE`, `MASKED` (`S2-03` flash approach and `S5-04`).
     - For every `FOUND`/`MULTI` root across all 20 scenarios and all active axes, assert `|evalVar(x*) - target| <= tol`.

4. **Modify** `eo_sim/workbench/index.html` (Global Click-to-Type Readouts, All Modes)
   - Make `#x-readout`, `#y-readout`, and `#slice-readout` directly clickable to edit in place across **every mode** (Standard and Advanced, `2x2`, `1x3`, and `3x3`):
     - Hover displays a subtle dotted underline and `cursor: text`.
     - Single click swaps the readout badge in place to a pre-selected `<input type="text" inputmode="decimal">`; `Enter` or blur commits (clamping to `[min, max]` with a brief inline hint if out of range), `Esc` reverts.
     - For true categorical / discrete-enum axes (e.g., `S5-04` modes `A / B / C`), clicking the value opens an inline pill picker right on the badge (with arrow-key / type-to-select support) instead of a separate Edit button.

---

## 3. Explicit Non-Goals for Phase 1

- Do **not** touch `crates/eo_core/` or rebuild `eo_core.wasm`.
- Do **not** add `request_pin` or `probe_bounds` calls in Phase 1.
- Do **not** add a new top-level tab unless explicitly opted in; default to a sub-toggle inside the existing **Metrics** drawer tab (keeping the 3-tab drawer compact).
- Do **not** fabricate EO residual or stream values inside the surrogate Limit Finder.

---

## 4. Acceptance Criteria

- `node eo_sim/workbench/tools/test_breakpoint_solver.mjs` exits 0 across all 20 scenarios.
- All `FOUND` / `MULTI` roots satisfy `|f(x*) - target| <= tol` and respect `maskAt()`.
- `NO_CROSSING` never renders `NaN`, `undefined`, or a bogus clamped slider endpoint.
- Clicking **Jump** moves the live slider, updates contour/1D plots and KPIs consistently, and triggers the existing async EO live-point check.
- `browser-ux-audit-loop` pass on desktop (1280x720 and 1440x900; desktop-only, no mobile) shows zero overflow, zero overlapping text, and readable status badges.

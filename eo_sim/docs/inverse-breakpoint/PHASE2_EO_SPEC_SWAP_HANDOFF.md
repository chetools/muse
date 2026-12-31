# Phase 2 Handoff: Advanced (EO) Mode, Unit Variable Table, Drag-to-Strip & Spec-Swap Explorer

**Target repo:** `chetools/muse`
**Prerequisite:** `fix/methanol-workbench-batch` and Phase 1 merged to `main`
**Rust/WASM changes:** None required (all commands already exist in `eo_core.wasm`)
**Estimated size:** ~500-650 lines across `solver/spec-swap-worker.js`, `solver/spec-swap-client.js`, `solver/unit-registry.js`, `eo-unit-table.js`, `drawer-v4.js`, and `index.html`

---

## 1. Goal

Expose the verified 776-variable Rust/WASM EO kernel behind an explicit **Advanced (EO)** mode toggle so ChemE students and faculty can inspect live unit variables on the PFD, drag any variable onto a 1-row **EO Custom Strip** below the 2x5 `#kpi-ribbon` to watch it, and promote any watched chip into an active **Spec-Swap** with progressive `probe_bounds`.

Example user flow:
1. User toggles **Advanced (EO)** on. A 1-row `#eo-custom-strip` (up to 4-5 slots) appears beneath the untouched 2x5 `#kpi-ribbon`.
2. User clicks **`T-402`** on the PFD. A collapsible **Unit Variable Table** docks at the bottom of `#pfd-pane` showing a pivoted 60-row matrix (`Stage | T (degC) | x_MeOH (mol%) | L (kmol/h) | V (kmol/h)`), defaulting to **Key Stages** (`1 (Cond)`, rectifying checkpoints, `FEED`, live `SENS` tray, stripping checkpoints, `60 (Reb)`) with a 1-click toggle to **All 60 Stages** and a dual-curve `T`/`x_MeOH` sparkline.
3. User drags a cell (e.g., `t402.stage45.x_meoh`, currently `55.0 mol%`) or clicks its `+` button to land it in `#eo-custom-strip` as a **Watch** chip (`T402.x[45] 55.0%`).
4. User clicks **Pin / Swap** on that chip:
   - App queries `request_pin` to list elasticity-ranked candidate knobs (`active` / `weak` / `singular`).
   - User picks an active candidate (e.g., `reflux_ratio`).
   - App runs a **zero-move `commit_swap`** at the current value, locks the freed console slider (`RR`) as `EO-freed`, and **progressively probes `[lo, hi]`** in a dedicated worker using `probe_bounds` + `continuation`.
5. Target slider/input clamps to the connected feasible range `[lo, hi]` (displayed in UI units via `UnitRegistry`, with stop reasons at both ends). Adjusting the target re-solves via `set_pinned_value` and updates a **Before -> After EO State** delta card.

---

## 2. Verified Existing EO Kernel Contracts

All required commands already exist in `eo_sim/crates/eo_core/src/sim.rs`:

1. **`get_state`** -> returns all 776 variables with `id`, `label`, `unit`, `value` (SI: `K`, `mol/mol`, etc.), `owner` (`"t402"`, `"t401"`, `"flash"`, `"reformer"`, `"atr"`, `"converter"`, or stream IDs `s01..s46`), and `pinned`.
2. **`request_pin`** (`sim.rs:1259`)
   - Request: `{ cmd: "request_pin", var_id: "<free_var_id>" }`
   - Response: `{ ok, var_id, dof, candidates: [{ var_id, id, label, value, owner, elasticity, bucket, group, reason }] }`
   - `bucket`: `"active"`, `"weak"`, or `"singular"` (Dulmage-Mendelsohn matching).
3. **`commit_swap`** (`sim.rs:1922`)
   - Request: `{ cmd: "commit_swap", pin_var_id, unpin_var_id, value }`
   - Refuses already-pinned `pin_var_id`, unpinned `unpin_var_id`, illegal matchings, and `"singular"` pairs with `{ ok: false, error: "..." }`.
4. **`probe_bounds`** (`sim.rs:1468`)
   - Request: `{ cmd: "probe_bounds", var_id, max_solves (1..=16), time_cap_ms, cancelled, continuation? }`
   - Requires `var_id` to be currently **pinned** (run after zero-move `commit_swap`).
   - Response: `{ ok, cmd: "probe_bounds", var_id, center, lo, lo_reason, hi, hi_reason, solves, truncated, cached, points, continuation }`.
5. **Verified T-402 Stage Variable IDs** (`eo_sim/crates/eo_core/src/plant.rs:708-732`)
   - `t402.stage01.x_meoh` .. `t402.stage60.x_meoh`
   - `t402.stage01.T` .. `t402.stage60.T`
   - `t402.stage01.L` .. `t402.stage60.L`
   - `t402.stage01.V` .. `t402.stage60.V`

---

## 3. Settled UI & State-Machine Decisions (from 3-Lens Discovery Pass)

1. **Keep 2x5 `#kpi-ribbon` intact + 1-row `#eo-custom-strip`:**
   - Never expand `#kpi-ribbon` to 3x5/4x5 and never overwrite the 10 plant safety/economic KPIs.
   - `#eo-custom-strip` is a 1-row bar (`max-height: 42px`, 4-5 slots) shown only when **Advanced (EO)** is ON.
   - **Hidden-pane mirror:** Because `#plots-pane` is `display: none` in `#stage-body.focus-pfd` (`index.html:161`) and `body.wb-guide-open[data-drawer-left="pfd"]` (`index.html:1374`), mirror a compact `#eo-custom-strip` directly below `#pfd-top-bar` whenever `#plots-pane` is hidden.
2. **Unit Variable Table Docking & Drag Mechanics:**
   - *Desktop Split:* Collapsible bottom flex panel inside `#pfd-pane` (`flex: 0 0 clamp(170px, 34%, 250px); overflow-y: auto`) directly above `#pfd-bottom-bar` (zero occlusion of `#eo-custom-strip` in `#plots-pane`).
   - *Focus PFD:* Right-side flex rail inside `#pfd-pane` (`flex: 0 0 320px`).
   - *Mobile/iPad (`<= 768px`):* Fixed bottom sheet (`max-height: 45vh; z-index: 40`), drag disabled on `@media (pointer: coarse)`, `44x44px` `+` buttons.
   - **Pointer Events, not HTML5 Drag API:** Use `pointerdown/move/up` + `setPointerCapture` with a `6px` drag threshold and a `position: fixed; pointer-events: none; z-index: 9999` ghost chip mounted on `document.body`. Every cell/row also has a keyboard-focusable `+`/`check` button.
3. **1 Active Spec-Swap + 4-5 Watch Slots (No Stacked Swaps):**
   - Pinning chip B while chip A is pinned performs an **atomic replace**: increment `swapEpoch` -> demote A to `WATCH` and re-enable A's freed slider -> `reset_base` + mapped pins -> `request_pin(B)` -> zero-move `commit_swap` -> progressive `probe_bounds(B)`.
   - **`S1-03` handling:** Render `S1-03`'s built-in swap (`s43.z.CH3OH` / `reflux_ratio`) as a locked scenario chip in `#eo-custom-strip`; never stack a second `commit_swap` on top of it.
   - **Freed-slider guard:** Filter `activeSwap.unpin_var_id` out of `pinsFor` and disable/badge its console slider as `EO-freed`.
   - **Stale-watch honesty:** When a mapped slider moves (`T_R403`, `phi`, `RR`, `T_flash`, `P_loop`), update watched chips via `watch: { id: val }`. When an unmapped surrogate-only slider moves (`R_rec`, `Q_R`, `T_CW`, `SN`, `a_cat`, `O2_CH4`, `S_C`, `F_tpd`, `P_col`, economics), show a muted strip badge: `Surrogate-only edit · EO pins unchanged`.
4. **Dedicated Spec-Swap Worker + `swapKeyOf` Fix:**
   - Isolate Spec-Swap / `probe_bounds` in a **dedicated worker** (`solver/spec-swap-worker.js`) so `wasm-adapter.js:128` (`cancelAll`) and `eo-worker.js` batch resets never kill in-flight `probe_bounds` continuations.
   - Fix `swapKeyOf` (`eo-worker.js:115`) and `eoPointCache` to include `unpin_var_id`: `[pin_var_id, unpin_var_id, value]`.
5. **Single-Boundary `UnitRegistry` & Shared Unit-Table Shell:**
   - Store SI values (`K`, `mol/mol`) in state and drag payloads; convert exclusively at the UI boundary (`toDisplay` / `toKernel`) with raw SI on hover.
   - Shared table shell for every PFD unit: (a) **Scalar Grid** (`Var | Value | Unit | Role`) for `R-403`, `V-402`, `T-401`, `reformer`, `atr`, and `T-402` scalars (`RR`, `Q_cond`, `Q_reb`, `D`, `B`), plus (b) optional **Stage Matrix** (`1 (Cond)` top-down to `60 (Reb)`, Key Stages default with live `SENS = argmax |T[i+1] - T[i]|` + `FEED` tag + dual-curve sparkline).

6. **Advanced (EO) Plot-Mode Bar & Progressive In-Plot Rendering:**
   - Provide a compact **Advanced (EO)** control row above `#kpi-ribbon` allowing users to pick the plot topology (`1-var 2x2`, `2-var Contour`, and `3-var 3x3` on surrogate or coarse progressive EO preview) and assign variables to `X` / `Y` / `Slice` and `P1..P4` / `Contour`.
   - **In-plot progressive calculation visual:** While async EO continuation solves stream in from the dedicated worker, render **uncalculated regions distinctly from calculated regions** inside the plot canvas so progress is visible directly on the chart:
     - *2D Contours (`1x3` / `Contour` / `3x3`):* Paint uncalculated grid cells with a low-contrast neutral pending pattern (visually distinct from both the active colormap and solid/hatched `MASKED` infeasible cells) plus a subtle corner counter (`EO 180/400`) that fades out on completion.
     - *1D Curves (`2x2`):* Render solved segments solid with a leading-edge frontier marker and a faint neutral pending band across the uncalculated X span.
7. **Direct Click-to-Type Everywhere (Including EO Chips & Unit Table):**
   - Extend the Phase 1 global click-to-type pattern to all EO Custom Strip chips and Unit Variable Table cells (no separate "Edit" button).
   - Because Pointer Events use a `6px` drag threshold, a click (`<6px`) opens inline click-to-type (or inline pill picker for discrete enums) while a drag (`>=6px`) picks up the variable chip to drop onto `#eo-custom-strip`.

---

## 4. Files to Create / Modify

1. **Create** `eo_sim/workbench/solver/unit-registry.js`
   - Single-boundary SI <-> UI converter (`K <-> degC`, `mol/mol <-> mol%`, `kPa <-> bar`, etc.) and compact chip formatter (`T402.T[28] 72.4°C`).
2. **Create** `eo_sim/workbench/solver/spec-swap-worker.js`
   - Dedicated `eo_core.wasm` worker handling `list_vars`, `watch_state`, `request_pin`, `spec_swap`, `probe_bounds`, and `reset_base`.
3. **Create** `eo_sim/workbench/solver/spec-swap-client.js`
   - Async client managing `swapEpoch` cancellation, chunked `probe_bounds` continuation (`max_solves: 6`, `time_cap_ms: 150`), and atomic swap replacement.
4. **Modify** `eo_sim/workbench/solver/eo-worker.js` & `wasm-adapter.js`
   - Fix `swapKeyOf` (`eo-worker.js:115`) and `eoPointCache` to key on `[pin_var_id, unpin_var_id, value]`.
   - Extend `point` jobs with optional `watchIds[]` returning `watch: { id: val }`, and filter `activeSwap.unpin_var_id` from `pinsFor`.
5. **Create** `eo_sim/workbench/eo-unit-table.js`
   - PFD-docked Unit Variable Table (Scalar Grid + pivoted 60-row `T-402` Stage Matrix + Key Stages filter + sparkline + Pointer-Events drag + `+` button fallback).
6. **Modify** `eo_sim/workbench/index.html` & `eo_sim/workbench/drawer-v4.js`
   - Add **Advanced (EO)** toggle, `#eo-custom-strip` (plus mirrored bar inside `#pfd-pane` when `#plots-pane` is hidden), **Before -> After EO Delta** card, and explicit `EO Kernel (776 vars, WASM)` source banner.
7. **Create** `eo_sim/workbench/tools/test_spec_swap_contract.mjs`
   - Headless Node/WASM verification covering `request_pin`, zero-move `commit_swap`, `probe_bounds`, `singular` refusal, `swapKeyOf` dual-knob switch, freed-slider isolation, and `UnitRegistry` (`75 degC -> 348.15 K`).

---

## 5. Explicit Non-Goals for Phase 2

- Do **not** modify `crates/eo_core/` or rebuild `eo_core.wasm` unless a concrete kernel bug is found.
- Do **not** allow stacked multi-pin swaps in Phase 2 (1 active Spec-Swap + 4-5 Watch slots only).
- Do **not** claim `[lo, hi]` is a global feasibility bound; always label it as the **connected feasible range from the current point**.
- Do **not** overwrite main surrogate KPI tiles from unmapped EO swaps.

---

## 6. Acceptance Criteria

- Toggling **Advanced (EO)** off cleanly cancels probes, runs `reset_base`, and hides `#eo-custom-strip` and `#eo-unit-table`.
- Clicking `T-402` opens the pivoted Key-Stages table (`T[1] < T[60]`, `x_MeOH[1] > x_MeOH[60]`), and dragging (or clicking `+`) adds a compact EO chip without occluding `#eo-custom-strip` at `1280x720` or `1440x900` (`plotBox.height >= 240`, `svgBox.height >= 220`).
- `#eo-custom-strip` remains visible and usable in Desktop Split, Focus PFD, and Guide-on-PFD modes.
- Moving an unmapped slider displays `Surrogate-only edit · EO pins unchanged`; moving a mapped slider updates watched EO chips.
- Rapidly pinning chip B while `probe_bounds(A)` is running discards stale chunks (`swapEpoch`), demotes A to Watch, and unlocks A's freed slider cleanly.
- `node eo_sim/workbench/tools/test_spec_swap_contract.mjs` exits 0.

# Phase 2 Handoff: EO Any-Variable Spec-Swap Explorer + Background `probe_bounds`

**Target repo:** `chetools/muse`
**Prerequisite:** Phase 1 merged (or at least `fix/methanol-workbench-zero-defect` merged)
**Rust/WASM changes:** None required (all three commands already exist in `eo_core.wasm`)
**Estimated size:** ~300-400 lines across `solver/eo-worker.js`, `solver/spec-swap-client.js`, and a new section inside `drawer-v4.js`

---

## 1. Goal

Expose the real 776-variable Rust/WASM EO kernel as an interactive **"Pick Any Variable" Spec-Swap Explorer** inside the **Breakpoints** drawer tab (via a compact 2-mode toggle: **Limits** | **Spec Swap (EO)**).

Example user flow:
1. User selects a free kernel variable (e.g., `t402.stage45.x_meoh`, currently `0.550`).
2. App queries `request_pin` to list valid candidate pinned variables that can move it, ranked by elasticity (`active` / `weak` / `singular`).
3. User picks a candidate knob (e.g., `reflux_ratio`).
4. App runs a **zero-move `commit_swap`** at the current value (`value: currentVal`) so the target variable is now pinned, then **progressively probes `[lo, hi]` in the background** using `probe_bounds` + `continuation` chunks.
5. Target slider/input clamps to the connected feasible range `[lo, hi]` (with stop reasons shown at both ends). Moving the slider re-solves via `set_pinned_value` and displays a **Before -> After EO State** delta card.

---

## 2. Verified Existing EO Kernel Contracts

All three commands are already implemented in `eo_sim/crates/eo_core/src/sim.rs`:

1. **`request_pin`** (`sim.rs:1259`)
   - Request: `{ cmd: "request_pin", var_id: "<free_var_id>" }`
   - Response:
     `{ ok, var_id, dof, candidates: [{ var_id, id, label, value, owner, elasticity, bucket, group, reason }] }`
   - `bucket` classifies each candidate via Dulmage-Mendelsohn matching (`"active"`, `"weak"`, `"singular"`).

2. **`commit_swap`** (`sim.rs:1922`)
   - Request: `{ cmd: "commit_swap", pin_var_id, unpin_var_id, value }`
   - Refuses already-pinned `pin_var_id`, unpinned `unpin_var_id`, illegal matchings, and `"singular"` pairs with `{ ok: false, error: "..." }`.

3. **`probe_bounds`** (`sim.rs:1468`)
   - Request: `{ cmd: "probe_bounds", var_id, max_solves (1..=16), time_cap_ms, cancelled, continuation? }`
   - Requires `var_id` to be currently **pinned** (run after zero-move `commit_swap`).
   - Response:
     `{ ok, cmd: "probe_bounds", var_id, center, lo, lo_reason, hi, hi_reason, solves, truncated, cached, points: [{ x, converged, reason }], continuation }`
   - `continuation`: `null` when complete, or `{ direction, next_step, last_feasible }` to resume in the next worker chunk.
   - Internal cache: last 32 probes cached in `self.probe_cache`.

4. **Verified T-402 Stage Variable IDs** (`eo_sim/crates/eo_core/src/plant.rs:708-732`)
   - `t402.stage01.x_meoh` .. `t402.stage60.x_meoh`
   - `t402.stage01.T` .. `t402.stage60.T`
   - `t402.stage01.L` .. `t402.stage60.L`
   - `t402.stage01.V` .. `t402.stage60.V`

---

## 3. Files to Create / Modify

1. **Modify** `eo_sim/workbench/solver/eo-worker.js`
   - Add message handlers (reusing existing `call(ex, request)` and `init()`):
     - `{ type: "list_vars", id }` -> calls `get_state`, returns lightweight variable metadata (`id`, `label`, `owner`, `value`, `pinned`) for the grouped picker.
     - `{ type: "request_pin", id, var_id }` -> runs `reset_base` (if needed) + `request_pin`.
     - `{ type: "spec_swap", id, pin_var_id, unpin_var_id, value }` -> runs `reset_base` + `commit_swap`, returns compact EO summary + before/after values of both swapped variables.
     - `{ type: "probe_bounds", id, pin_var_id, unpin_var_id, center, max_solves, time_cap_ms, continuation, cancelled }` -> ensures active swap matches `(pin_var_id, unpin_var_id)`, invokes `probe_bounds`, returns JSON verbatim.
   - Keep `lastPoint` reset cleanly (`lastPoint = null`) whenever any spec-swap command runs so warm-start state never leaks back into normal `point` solves.
   - Keep `reset_base` explicit when leaving Spec Swap mode or changing swap pair.

2. **Create** `eo_sim/workbench/solver/spec-swap-client.js`
   - Thin async wrapper managing:
     - Monotonic `probeToken` cancellation so rapid UI switching never applies stale `[lo, hi]` chunks.
     - Chunked continuation loop (`max_solves: 6`, `time_cap_ms: 150` per chunk) emitting `onProgress({ lo, hi, lo_reason, hi_reason, truncated, solves, continuation })`.
     - **Probe further** action when `truncated === true`.
     - Optional dedicated worker instance if profiling shows interference with `schedulePoint()`.

3. **Modify** `eo_sim/workbench/drawer-v4.js`
   - Add compact mode toggle at the top of `breakpointsTabHtml`: **Limits** (Phase 1) | **Spec Swap (EO)** (Phase 2).
   - Spec Swap UI:
     - Explicit source badge: **`EO Kernel (776 vars, WASM)`** + one-line honesty note: *"EO swaps solve the full equation-oriented model directly. Main contour plots still show the fast surrogate unless the freed knob is a mapped axis."*
     - Grouped/searchable target dropdown (*T-402 Stage 01-60*, *Key Streams*, *All Free Variables*).
     - Ranked candidate knob list grouped by `active`, `weak`, and `singular` (disabled with kernel `reason` tooltip).
     - Background probe bar: `"Connected feasible range (from current point): [lo, hi]"` with `lo_reason` / `hi_reason` badges and **Probe further** button if `truncated`.
     - Target slider/input clamped to `[lo, hi]`.
     - **Before -> After EO Delta** card showing target old/new, freed knob old/new, `iterations`, `max_residual`, `dof`, and clean error banner if `commit_swap` refuses or diverges.

4. **Create** `eo_sim/workbench/tools/test_spec_swap_contract.mjs`
   - Headless Node/WASM verification (running `eo_core.wasm` via `fs.readFileSync` + `WebAssembly.instantiate`):
     - `request_pin` on `t402.stage45.x_meoh` returns at least one `active` candidate (e.g., `reflux_ratio`).
     - Zero-move `commit_swap` succeeds and converges (`max_residual <= 1e-8`).
     - `probe_bounds` with `max_solves: 4` returns finite `lo <= center <= hi` and either valid reasons or `continuation`.
     - Calling `commit_swap` with a `singular` pair returns `ok: false`.

---

## 4. Explicit Non-Goals for Phase 2

- Do **not** modify `crates/eo_core/` or rebuild `eo_core.wasm` unless a concrete kernel bug is found.
- Do **not** claim `[lo, hi]` is a global feasibility bound; always label it as the **connected feasible range from the current point**.
- Do **not** overwrite main surrogate KPI tiles from unmapped EO swaps.

---

## 5. Acceptance Criteria

- User can pick `t402.stage45.x_meoh`, inspect elasticity-ranked candidates, select a valid knob, see live progressive `[lo, hi]` updates, and drag/enter a target inside `[lo, hi]` with converged EO delta output.
- Rapidly switching between 5 different variables cancels prior probe loops and never displays stale bounds.
- Leaving **Spec Swap (EO)** mode cleanly resets the worker so normal `schedulePoint()` solves remain unaffected.
- Illegal/singular swaps and non-convergence display clear kernel error reasons without breaking the drawer.

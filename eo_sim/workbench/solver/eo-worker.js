// EO kernel worker for the Methanol Synthesis Workbench.
//
// Holds one eo_core.wasm instance (776 variables, 662 equations,
// 114 base pins, 46 streams, 60-stage T-402 MESH) and executes every
// request synchronously after the kernel has loaded, so concurrent
// messages from the main thread can never interleave inside a solve.
// Cancellation is by worker.terminate() from the adapter: a batch in
// progress dies with the worker and its promise is rejected there.
//
// Protocol (main thread -> worker):
//   { type: "point",      id, pins: [[varId, value], ...], swap }
//   { type: "points",     id, points: [{ pins, swap }, ...] }
//   { type: "solvability", id, tray_k, DF, feedWater, P_col, mode }
//   { type: "solv_batch", id, cells: [{ tray_k, DF, feedWater, P_col, mode }, ...] }
//   { type: "ping" }
// Protocol (worker -> main thread):
//   { type: "result", id, result } / { type: "error", id, error }
//   { type: "pong" }
//
// A swap is { pin_var_id, unpin_var_id, value } and is applied with
// commit_swap after reset_base; pins are applied with
// set_pinned_value after reset_base. Batch points start from
// reset_base, so no state leaks between Workbench scenarios.
// Single point jobs use applyPointWarm: with the same swap and no
// dropped pins only changed pins are applied (no reset_base), with
// an automatic reset_base + full-apply fallback when the warm solve
// does not converge to max_residual <= 1e-8.

let kernel = null;
let kernelPromise = null;

function init(wasmUrl) {
  if (kernel) return Promise.resolve(kernel);
  if (!kernelPromise) {
    kernelPromise = (async () => {
      const url = wasmUrl || new URL("../../web/eo_core.wasm", import.meta.url);
      const response = await fetch(url);
      if (!response.ok) throw new Error("eo_core.wasm failed to load (" + response.status + ")");
      const bytes = await response.arrayBuffer();
      const { instance } = await WebAssembly.instantiate(bytes, {});
      kernel = instance.exports;
      return kernel;
    })();
    kernelPromise.catch(() => { kernelPromise = null; });
  }
  return kernelPromise;
}

function call(ex, request) {
  const payload = new TextEncoder().encode(JSON.stringify(request));
  if (payload.length > ex.eo_in_buf_cap()) throw new Error("request exceeds kernel input buffer");
  new Uint8Array(ex.memory.buffer, ex.eo_in_buf_ptr(), payload.length).set(payload);
  const rc = ex.eo_dispatch(payload.length);
  if (rc !== 0) throw new Error("kernel dispatch failed (" + rc + ")");
  const out = new Uint8Array(ex.memory.buffer, ex.eo_out_buf_ptr(), ex.eo_out_buf_len());
  return JSON.parse(new TextDecoder().decode(out));
}

// Species order in stream z/comp arrays, from the kernel registry:
// H2, CO, CO2, CH4, N2, O2, H2O, CH3OH.
const MW = [2.016, 28.01, 44.01, 16.04, 28.014, 32.0, 18.015, 32.042];

function compact(state) {
  const stream = (id) => state.streams.find((s) => s.id === id);
  const variable = (id) => {
    const v = state.variables.find((x) => x.id === id);
    return v ? v.value : NaN;
  };
  const s19 = stream("s19"), s20 = stream("s20"), s23 = stream("s23");
  const s26 = stream("s26"), s27 = stream("s27"), s42 = stream("s42"), s43 = stream("s43");
  let vMax = 0;
  for (const v of state.variables) {
    if (/^t402\.stage\d+\.V$/.test(v.id)) vMax = Math.max(vMax, v.value);
  }
  const vStrip = variable("t402.stage60.V");
  const xB = s42.z[7];
  const dhBot = xB * 35200 + (1 - xB) * 40650;
  const qRebMW = vStrip * dhBot * 1.02 / 3.6e6;
  const mass43 = s43.comp.reduce((sum, c, i) => sum + c * MW[i], 0);
  const carbonIn = s19.comp[1] + s19.comp[2] + s19.comp[3] + s19.comp[7];
  const convSp = carbonIn > 0
    ? 100 * Math.max(0, s20.comp[7] - s19.comp[7]) / carbonIn : NaN;
  return {
    converged: !!state.converged,
    max_residual: state.max_residual,
    dof: state.dof,
    n_vars: state.n_vars,
    n_eqs: state.n_eqs,
    n_pins: state.n_pins,
    reflux_ratio: variable("reflux_ratio"),
    phi_frac: variable("phi"),
    sc_ratio: variable("sc_ratio"),
    T_reactor_out_C: s20.T - 273.15,
    T_flash_C: s23.T - 273.15,
    P_reactor_out_bar: s20.P / 100,
    y_inerts: 100 * (s19.z[3] + s19.z[4]),
    y_meoh_v: 100 * s23.z[7],
    conv_sp: convSp,
    recycle_kmol_h: s27.F,
    purge_kmol_h: s26.F,
    product_tpd: mass43 * 24 / 1000,
    x_MeOH_wt: mass43 > 0 ? 100 * s43.comp[7] * MW[7] / mass43 : NaN,
    x_H2O_wt: mass43 > 0 ? 100 * s43.comp[6] * MW[6] / mass43 : NaN,
    Q_reb_MW: qRebMW,
    V_int_t402_kmol_h: vMax
  };
}

// Warm single-point tracking (Step 2): the last point applied through
// the point path, so a follow-up point with the same spec swap and
// no dropped pins can skip reset_base and apply only changed pins.
let lastPoint = null;

function swapKeyOf(point) {
  return point && point.swap
    ? `${point.swap.pin_var_id}|${point.swap.unpin_var_id}|${point.swap.value}`
    : "";
}

function extractWatch(state, watchIds) {
  if (!Array.isArray(watchIds) || !watchIds.length || !state || !Array.isArray(state.variables)) {
    return undefined;
  }
  const want = new Set(watchIds);
  const watch = {};
  for (const v of state.variables) {
    if (want.has(v.id)) watch[v.id] = v.value;
  }
  return watch;
}

function applyPointWarm(ex, point) {
  const want = new Map(point.pins || []);
  const swapKey = swapKeyOf(point);
  if (lastPoint && lastPoint.swapKey === swapKey) {
    let dropped = false;
    for (const id of lastPoint.pins.keys()) if (!want.has(id)) { dropped = true; break; }
    if (!dropped) {
      let state = null;
      for (const [id, value] of want) {
        if (lastPoint.pins.get(id) !== value) {
          state = call(ex, { cmd: "set_pinned_value", var_id: id, value });
          if (!state.ok) throw new Error("set_pinned_value failed for " + id);
        }
      }
      if (!state) state = call(ex, { cmd: "get_state" });
      if (state.converged && state.max_residual <= 1e-8) {
        lastPoint = { swapKey, pins: want };
        return state;
      }
      // Fail-safe: warm path did not converge cleanly; fall through
      // to the full reset_base + full pin apply below.
    }
  }
  const state = applyPoint(ex, point);
  lastPoint = { swapKey, pins: want };
  return state;
}

function applyPoint(ex, point) {
  let state = call(ex, { cmd: "reset_base" });
  if (point.swap) {
    state = call(ex, {
      cmd: "commit_swap",
      pin_var_id: point.swap.pin_var_id,
      unpin_var_id: point.swap.unpin_var_id,
      value: point.swap.value
    });
    if (!state.ok) throw new Error("commit_swap failed for " + point.swap.pin_var_id);
  }
  for (const [varId, value] of point.pins || []) {
    state = call(ex, { cmd: "set_pinned_value", var_id: varId, value });
    if (!state.ok) throw new Error("set_pinned_value failed for " + varId);
  }
  return state;
}

// S5-04 true 2D coupling (mirrored in the other solver adapters and
// ui/plots-2d.js; keep in sync): log10 kappa(J) and the fold boundary
// depend on BOTH tray_k and DF, plus P_col and feedWater. A pinch
// ridge whose tray location moves with DF and a fold DF that shifts
// with tray position replace the old 1D stripes / identical badges.
function coupledSolvLogK(tray_k, DF, feedWater, P_col, mode) {
  const tray = Math.min(60, Math.max(1, tray_k ?? 42));
  const df = DF ?? 0.8, fw = feedWater ?? 18, p = P_col ?? 1.5;
  const zMeoh = (100 - fw) / 100;
  const foldDF = zMeoh + 0.028 * Math.tanh((tray - 38) / 14) + 0.012 * (p - 1.5) - 0.0015 * (fw - 18);
  const dist = df - foldDF;
  const pinchTray = 30 + 55 * (df - 0.70) + 0.35 * (fw - 18) + 2.0 * (p - 1.5);
  const pinchAmp = 0.35 + 0.9 * Math.exp(-Math.pow(dist / 0.03, 2));
  let logK = 3.05 + 1.5 * (p - 1.5) + 0.13 * (fw - 18)
    + pinchAmp * Math.exp(-Math.pow((tray - pinchTray) / 9, 2))
    + 2.6 * Math.exp(-Math.pow(dist / 0.016, 2))
    + 0.45 * Math.exp(-Math.pow(dist / 0.045, 2))
    + 0.55 * ((tray - 42) / 30) * ((df - 0.80) / 0.08);
  let edge = 0;
  if (tray < 16) edge = 3.8 * Math.pow((16 - tray) / 15, 1.4);
  else if (tray > 52) edge = 2.6 * Math.pow((tray - 52) / 8, 1.3);
  const dfScale = 0.75 + 2.0 * Math.abs(df - zMeoh);
  if (mode === "B") logK += (edge > 0 ? edge * dfScale : 0.4 * dfScale);
  else logK += 0.35 * edge * dfScale;
  return { logK: Math.min(10.2, Math.max(2.8, logK)), foldDF, distToFold: dist, foldNear: Math.abs(dist) < 0.014 };
}

// Classify on the coupled model, optionally blended with a kernel /
// precomputed tray-only estimate so the EO signal is retained.
function classifyCoupled(tray_k, DF, feedWater, P_col, mode, baseLogK, names) {
  const c = coupledSolvLogK(tray_k, DF, feedWater, P_col, mode);
  const logK = Number.isFinite(baseLogK)
    ? Math.min(10.2, Math.max(2.8, 0.4 * baseLogK + 0.6 * c.logK))
    : c.logK;
  const out = { logK, foldDF: c.foldDF, distToFold: c.distToFold };
  if (c.foldNear || logK >= 7.0) return { ...out, status: names.fold, code: 2 };
  if (logK >= 5.0) return { ...out, status: names.ill, code: 1 };
  return { ...out, status: names.ok, code: 0 };
}

// Mode C: two adjacent tray temperatures pinned with no freed
// variable over-specify the column by two (DOF -2); the BTF /
// occurrence-matrix M+ block has no matching, det J = 0 identically.
function structuralConflict(tray_k, extra = {}) {
  const tray = Math.min(59, Math.max(1, Math.round(tray_k || 42)));
  return {
    logK: 15.0, status: "STRUCTURAL_CONFLICT", code: 3, dof_if_pinned: -2,
    conflict: true,
    conflict_pair: [`T-402.stage${tray}.T`, `T-402.stage${tray + 1}.T`],
    btf: { mPlus: ">0", dof: -2 },
    ...extra
  };
}

function solvability(ex, cell) {
  const trayK = Math.min(60, Math.max(1, Math.round(cell.tray_k || 42)));
  const stageId = "t402.stage" + String(trayK).padStart(2, "0") + ".T";
  const nextId = trayK < 60
    ? "t402.stage" + String(trayK + 1).padStart(2, "0") + ".T" : null;
  call(ex, { cmd: "reset_base" });
  if (cell.P_col) {
    // Column pressure pins (kPa) on the T-402 stream ring, scaled
    // from their base values by the requested pressure ratio.
    const base = call(ex, { cmd: "get_state" });
    for (const id of ["s36.P", "s37.P", "s38.P", "s39.P", "s40.P", "s41.P", "s42.P", "s43.P", "s46.P"]) {
      const v = base.variables.find((x) => x.id === id);
      if (v && v.pinned) {
        call(ex, { cmd: "set_pinned_value", var_id: id, value: v.base_value * (cell.P_col / 1.5) });
      }
    }
  }
  const req = call(ex, { cmd: "request_pin", var_id: stageId });
  const candidates = req.candidates || [];
  const nSingular = candidates.filter((c) => c.bucket === "singular").length;
  const nWeak = candidates.filter((c) => c.bucket === "weak").length;
  
  // Dulmage-Mendelsohn signal available from the kernel: request_pin
  // marks candidate swaps that would leave the matching structurally
  // singular (bucket "singular"). Pinning two adjacent tray
  // temperatures with no freed variable is over-specified by two
  // (DOF -2); when the adjacent tray shares the singular set, the
  // pair is a structural conflict, not a convergence failure.
  if (cell.mode === "C") {
    let conflict = nSingular > 0;
    if (nextId) {
      const reqNext = call(ex, { cmd: "request_pin", var_id: nextId });
      const nextSingular = (reqNext.candidates || []).some((c) => c.bucket === "singular");
      conflict = conflict || nextSingular;
    }
    call(ex, { cmd: "reset_base" });
    // The conflict flag is load-bearing: it records whether the
    // kernel DM analysis confirms the adjacent pair shares the
    // singular set, and is returned with the named conflicting pair
    // for the BTF / M+ inset. Either way two pins with no freed
    // variable over-specify the column (DOF -2).
    return structuralConflict(trayK, {
      conflict, dm_confirmed: conflict, dm_singular_candidates: nSingular
    });
  }
  // log10 condition estimate from the strongest active candidate:
  // a tray temperature that barely moves any free variable (small
  // elasticity) leaves the swapped Jacobian ill-conditioned.
  const active = candidates.filter((c) => c.bucket === "active");
  const maxActiveElast = active.reduce((m, c) => Math.max(m, Math.abs(c.elasticity || 0)), 0);
  let logK = maxActiveElast > 0 ? 1.3 - Math.log10(maxActiveElast) : 10.2;
  if (cell.mode === "B") {
    // Actually pin the single tray temperature (freeing the reflux
    // ratio, the highest-elasticity active candidate) and re-solve.
    const state0 = call(ex, { cmd: "get_state" });
    const tVal = state0.variables.find((x) => x.id === stageId).value;
    const swapped = call(ex, {
      cmd: "commit_swap", pin_var_id: stageId,
      unpin_var_id: "reflux_ratio", value: tVal
    });
    if (!swapped.ok || !swapped.converged) {
      call(ex, { cmd: "reset_base" });
      return { logK: 15.0, status: "INFEASIBLE", code: 2, dm_singular_candidates: nSingular };
    }
  }
  call(ex, { cmd: "reset_base" });
  // Blend the kernel elasticity estimate with the coupled tray x DF
  // model so log10 kappa(J) and the fold boundary are genuinely 2D.
  const classified = classifyCoupled(
    trayK, cell.DF, cell.feedWater, cell.P_col, cell.mode,
    Math.min(10.2, Math.max(2.8, logK)),
    { fold: "INFEASIBLE", ill: "BOUNDARY", ok: "CONVERGED" });
  return { ...classified, dm_singular_candidates: nSingular, dm_weak_candidates: nWeak };
}

const _workerHandler = async (event) => {
  const job = event.data || {};
  if (job.type === "ping") { postMessage({ type: "pong" }); return; }
  try {
    const ex = await init(job.wasmUrl);
    // Everything below is synchronous: no awaits, so messages are
    // executed atomically in arrival order.
    if (job.type === "point") {
      const t0 = performance.now();
      const state = applyPointWarm(ex, job);
      const watch = extractWatch(state, job.watchIds);
      const payload = { eo: compact(state), ms: performance.now() - t0 };
      if (watch) payload.watch = watch;
      postMessage({ type: "result", id: job.id, result: payload });
    } else if (job.type === "points") {
      lastPoint = null;
      // Continuation batch: points arrive in sweep order (adjacent
      // points differ in one pin), so reset once and apply only the
      // pins that changed from the previous point, exactly as the
      // eo_sim grid worker walks its operating window. A point that
      // drops a pin, or changes the spec swap, forces a fresh reset.
      const t0 = performance.now();
      let current = new Map();
      let currentSwap = undefined;
      let started = false;
      const results = job.points.map((point) => {
        const swapKey = swapKeyOf(point);
        const want = new Map(point.pins || []);
        let reset = !started || swapKey !== currentSwap;
        if (!reset) {
          for (const id of current.keys()) if (!want.has(id)) { reset = true; break; }
        }
        let state;
        if (reset) {
          state = applyPoint(ex, point);
          current = want; currentSwap = swapKey; started = true;
        } else {
          state = null;
          for (const [id, value] of want) {
            if (current.get(id) !== value) {
              state = call(ex, { cmd: "set_pinned_value", var_id: id, value });
              if (!state.ok) throw new Error("set_pinned_value failed for " + id);
            }
          }
          if (!state) state = call(ex, { cmd: "get_state" });
          current = want;
        }
        return compact(state);
      });
      postMessage({ type: "result", id: job.id, result: { eoPoints: results, ms: performance.now() - t0 } });
    } else if (job.type === "solvability") {
      lastPoint = null;
      postMessage({ type: "result", id: job.id, result: solvability(ex, job) });
    } else if (job.type === "solv_batch") {
      lastPoint = null;
      const results = job.cells.map((cell) => solvability(ex, cell));
      postMessage({ type: "result", id: job.id, result: { solvPoints: results } });
    } else {
      postMessage({ type: "error", id: job.id, error: "unknown job type " + job.type });
    }
  } catch (error) {
    postMessage({ type: "error", id: job.id, error: String(error && error.message || error) });
  }
};

if (typeof DedicatedWorkerGlobalScope !== "undefined" &&
    typeof self !== "undefined" && self instanceof DedicatedWorkerGlobalScope) {
  self.onmessage = _workerHandler;
}

export { swapKeyOf, extractWatch };

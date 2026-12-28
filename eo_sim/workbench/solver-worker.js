// W9 Track A stream worker: dedicated eo_core.wasm instance that
// returns the full 46-stream state for one exact live point solve.
//
// This is separate from solver/eo-worker.js (owned by the existing
// WasmEOSolverAdapter, which returns only the compact EO record):
// the frozen v4 UI stream inspector needs every stream's T, P,
// molar/mass flow and composition, which the compact record drops.
//
// Protocol (main thread -> worker):
//   { type: "point", id, pins: [[varId, value], ...], swap, wasmUrl }
//   { type: "ping" }
// Protocol (worker -> main thread):
//   { type: "result", id, result } / { type: "error", id, error }
//   { type: "pong" }
//
// A swap is { pin_var_id, unpin_var_id, value }, applied with
// commit_swap after reset_base; pins are applied with
// set_pinned_value after reset_base, exactly as in
// solver/eo-worker.js applyPoint(). No state leaks between points.
//
// Stream shape (join interface, plus contract aliases T/P/F_mol/
// vapor_frac/z for the stream_composition_contract.js readers):
//   { sid, code, name, sec, tempC, pressureBar, molarFlowKmolHr,
//     massFlowKgHr, vaporFrac: null,
//     composition: { CH4, H2O, CO, CO2, H2, CH3OH, N2, O2 },
//     zRaw: [8], compRaw: [8],
//     T, P, F_mol, vapor_frac: null, z: composition }
// vaporFrac is null: the kernel exports no vapour fraction
// (verified Wave 0); it is never fabricated here.
//
// No imports: this file must load as a bare module worker and must
// also be importable under Node for `node --check` / smoke tests,
// so the message handler is only installed in a worker scope.

// Species order in kernel stream z/comp arrays:
// H2, CO, CO2, CH4, N2, O2, H2O, CH3OH.
const MW = [2.016, 28.01, 44.01, 16.04, 28.014, 32.0, 18.015, 32.042];
const SPECIES_BY_INDEX = ["H2", "CO", "CO2", "CH4", "N2", "O2", "H2O", "CH3OH"];

let kernel = null;
let kernelPromise = null;

function init(wasmUrl) {
  if (kernel) return Promise.resolve(kernel);
  if (!kernelPromise) {
    kernelPromise = (async () => {
      const url = wasmUrl || new URL("../web/eo_core.wasm", import.meta.url);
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

function shapeStream(s) {
  const zRaw = Array.isArray(s.z) ? s.z.slice(0, 8) : [];
  const compRaw = Array.isArray(s.comp) ? s.comp.slice(0, 8) : [];
  const composition = {};
  SPECIES_BY_INDEX.forEach((sp, i) => { composition[sp] = zRaw[i] ?? 0; });
  const massFlowKgHr = compRaw.reduce((sum, c, i) => sum + (c || 0) * MW[i], 0);
  const tempC = s.T - 273.15;
  const pressureBar = s.P / 100;
  const molarFlowKmolHr = s.F;
  return {
    sid: s.id,
    code: "S-" + String(s.num ?? String(s.id).replace(/\D/g, "")).padStart(2, "0"),
    name: s.label || s.id,
    sec: s.section || null,
    tempC,
    pressureBar,
    molarFlowKmolHr,
    massFlowKgHr,
    vaporFrac: null,
    composition,
    zRaw,
    compRaw,
    // Contract aliases (stream_composition_contract.js field names).
    T: tempC,
    P: pressureBar,
    F_mol: molarFlowKmolHr,
    vapor_frac: null,
    z: composition
  };
}

function shapeState(state) {
  const streams = {};
  for (const s of state.streams || []) streams[s.id] = shapeStream(s);
  return {
    converged: !!state.converged,
    max_residual: state.max_residual ?? null,
    dof: state.dof ?? null,
    n_vars: state.n_vars ?? null,
    n_eqs: state.n_eqs ?? null,
    n_pins: state.n_pins ?? null,
    iterations: state.iterations ?? null,
    solve_ms: state.solve_ms ?? null,
    error: state.error ?? null,
    streams
  };
}

async function solvePoint(msg) {
  const ex = await init(msg.wasmUrl);
  let state = call(ex, { cmd: "reset_base" });
  if (msg.swap) {
    state = call(ex, {
      cmd: "commit_swap",
      pin_var_id: msg.swap.pin_var_id,
      unpin_var_id: msg.swap.unpin_var_id,
      value: msg.swap.value
    });
    if (!state.ok) throw new Error("commit_swap failed for " + msg.swap.pin_var_id);
  }
  for (const [varId, value] of msg.pins || []) {
    state = call(ex, { cmd: "set_pinned_value", var_id: varId, value });
    if (!state.ok) throw new Error("set_pinned_value failed for " + varId);
  }
  if (!(msg.pins && msg.pins.length) && !msg.swap) {
    state = call(ex, { cmd: "get_state" });
  }
  return shapeState(state);
}

if (typeof DedicatedWorkerGlobalScope !== "undefined" &&
    typeof self !== "undefined" && self instanceof DedicatedWorkerGlobalScope) {
  self.onmessage = async (event) => {
    const msg = event.data || {};
    if (msg.type === "ping") { self.postMessage({ type: "pong" }); return; }
    if (msg.type !== "point") return;
    try {
      const result = await solvePoint(msg);
      self.postMessage({ type: "result", id: msg.id, result });
    } catch (err) {
      self.postMessage({ type: "error", id: msg.id, error: String(err && err.message || err) });
    }
  };
}

export { shapeStream, shapeState, MW, SPECIES_BY_INDEX };

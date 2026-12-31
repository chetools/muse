// Dedicated Spec-Swap & Progressive Probe Worker for Advanced (EO) Mode.
//
// Isolated from solver/eo-worker.js and solver-worker.js so cancelAll()
// worker terminations and batch sweeps never kill in-flight probe_bounds
// continuations or mutate live solve warm-start state.
//
// Commands (main thread -> worker):
//   { type: "ping" }
//   { type: "list_vars", id, wasmUrl }
//   { type: "watch_state", id, pins, swap, watchIds, wasmUrl }
//   { type: "request_pin", id, var_id, pins, wasmUrl }
//   { type: "probe_unpin_targets", id, unpin_var_id, candidate_free_ids, pins, swap, wasmUrl }
//   { type: "state_summary", id, pins, swap, swaps, wasmUrl }
//   { type: "spec_swap", id, pin_var_id, unpin_var_id, value, pins, watchIds, wasmUrl }
//   { type: "set_pinned_value", id, var_id, value, watchIds, wasmUrl }
//   { type: "probe_bounds", id, var_id, max_solves, time_cap_ms, cancelled, continuation, wasmUrl }
//   { type: "reset_base", id, wasmUrl }
//   { type: "eo_batch_chunk", id, points, varId, wasmUrl }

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

function findVar(state, id) {
  return (state && Array.isArray(state.variables))
    ? state.variables.find((v) => v.id === id) || null
    : null;
}

function extractWatch(state, watchIds) {
  const watch = {};
  if (!Array.isArray(watchIds) || !watchIds.length || !state || !Array.isArray(state.variables)) {
    return watch;
  }
  const want = new Set(watchIds);
  for (const v of state.variables) {
    if (want.has(v.id)) watch[v.id] = v.value;
  }
  return watch;
}

function applyPins(ex, pins, excludeId) {
  let state = null;
  for (const [varId, value] of pins || []) {
    if (excludeId && varId === excludeId) continue;
    if (!Number.isFinite(value)) continue;
    state = call(ex, { cmd: "set_pinned_value", var_id: varId, value });
    if (!state.ok) {
      throw new Error(state.error || ("set_pinned_value failed for " + varId));
    }
  }
  return state;
}

function computeLog10Kappa(bucket, elasticity) {
  if (bucket === "singular") return 15.0;
  const el = Math.abs(Number(elasticity));
  if (!Number.isFinite(el) || el <= 0) return 10.2;
  return Math.min(10.2, Math.max(2.0, 1.3 - Math.log10(el)));
}

function summarizeState(state) {
  return {
    converged: !!state.converged,
    max_residual: state.max_residual ?? null,
    dof: state.dof ?? null,
    n_vars: state.n_vars ?? 776,
    n_eqs: state.n_eqs ?? 662,
    n_pins: state.n_pins ?? 114,
    iterations: state.iterations ?? null,
    solve_ms: state.solve_ms ?? null,
    blt_blocks: state.blt_blocks ?? null,
    error: state.error ?? null,
  };
}

function handleJob(ex, job) {
  if (job.type === "list_vars") {
    const state = call(ex, { cmd: "get_state" });
    return {
      ok: !!state.ok,
      variables: state.variables || [],
      streams: state.streams || [],
      ...summarizeState(state),
    };
  }

  if (job.type === "reset_base") {
    const state = call(ex, { cmd: "reset_base" });
    return {
      ok: !!state.ok,
      ...summarizeState(state),
      variables: state.variables || [],
    };
  }

  if (job.type === "watch_state") {
    let state = call(ex, { cmd: "reset_base" });
    const excludeId = job.swap ? job.swap.unpin_var_id : null;
    if (job.swap) {
      state = applyPins(ex, job.pins, excludeId) || state;
      state = call(ex, {
        cmd: "commit_swap",
        pin_var_id: job.swap.pin_var_id,
        unpin_var_id: job.swap.unpin_var_id,
        value: job.swap.value,
      });
      if (!state.ok) return { ok: false, error: state.error || "commit_swap failed" };
    } else if (Array.isArray(job.pins) && job.pins.length) {
      state = applyPins(ex, job.pins, null) || state;
    } else {
      state = call(ex, { cmd: "get_state" });
    }
    return {
      ok: !!state.ok,
      watch: extractWatch(state, job.watchIds),
      variables: job.includeVars ? (state.variables || []) : undefined,
      ...summarizeState(state),
    };
  }

  if (job.type === "request_pin") {
    call(ex, { cmd: "reset_base" });
    if (Array.isArray(job.pins) && job.pins.length) {
      try { applyPins(ex, job.pins, null); } catch (_) { /* probe base if pin fails */ call(ex, { cmd: "reset_base" }); }
    }
    const rp = call(ex, { cmd: "request_pin", var_id: job.var_id });
    if (rp && Array.isArray(rp.candidates)) {
      rp.candidates = rp.candidates.map((c) => ({
        ...c,
        log10_kappa: computeLog10Kappa(c.bucket, c.elasticity),
      }));
    }
    return rp;
  }

  if (job.type === "probe_unpin_targets") {
    const unpinId = String(job.unpin_var_id || "");
    const freeIds = Array.isArray(job.candidate_free_ids) ? job.candidate_free_ids : [];
    let state = call(ex, { cmd: "reset_base" });
    if (Array.isArray(job.pins) && job.pins.length) {
      try {
        applyPins(ex, job.pins, job.swap ? job.swap.unpin_var_id : null);
      } catch (_) {
        state = call(ex, { cmd: "reset_base" });
      }
    }
    if (job.swap && job.swap.pin_var_id && job.swap.unpin_var_id && Number.isFinite(job.swap.value)) {
      const sw = call(ex, {
        cmd: "commit_swap",
        pin_var_id: job.swap.pin_var_id,
        unpin_var_id: job.swap.unpin_var_id,
        value: job.swap.value,
      });
      if (sw.ok) state = sw;
    }
    const matches = [];
    for (const freeId of freeIds) {
      const rp = call(ex, { cmd: "request_pin", var_id: freeId });
      const cands = (rp && rp.ok && Array.isArray(rp.candidates)) ? rp.candidates : [];
      const hit = cands.find((c) => (c.var_id || c.id) === unpinId);
      if (hit) {
        matches.push({
          var_id: freeId,
          id: freeId,
          bucket: hit.bucket || "weak",
          elasticity: Number.isFinite(hit.elasticity) ? hit.elasticity : 0,
          log10_kappa: computeLog10Kappa(hit.bucket, hit.elasticity),
          reason: hit.reason || "",
        });
      } else {
        matches.push({
          var_id: freeId,
          id: freeId,
          bucket: "unpaired",
          elasticity: 0,
          log10_kappa: 15.0,
          reason: "Structurally decoupled from " + unpinId + " (no valid Dulmage-Mendelsohn matching)",
        });
      }
    }
    return {
      ok: true,
      unpin_var_id: unpinId,
      matches,
      dof: state.dof ?? 0,
    };
  }

  if (job.type === "state_summary") {
    let state = call(ex, { cmd: "reset_base" });
    if (Array.isArray(job.pins) && job.pins.length) {
      const excludeId = job.swap ? job.swap.unpin_var_id : null;
      state = applyPins(ex, job.pins, excludeId) || state;
    }
    const swapList = Array.isArray(job.swaps) && job.swaps.length
      ? job.swaps
      : (job.swap ? [job.swap] : []);
    const appliedSwaps = [];
    for (const s of swapList) {
      const sw = call(ex, {
        cmd: "commit_swap",
        pin_var_id: s.pin_var_id,
        unpin_var_id: s.unpin_var_id,
        value: Number.isFinite(s.value) ? s.value : (findVar(state, s.pin_var_id)?.value ?? NaN),
      });
      if (!sw.ok) {
        return {
          ok: false,
          error: sw.error || ("commit_swap refused for " + s.pin_var_id + " <-> " + s.unpin_var_id),
          failed_swap: s,
          applied_swaps: appliedSwaps,
          variables: state.variables || [],
          ...summarizeState(sw),
        };
      }
      state = sw;
      appliedSwaps.push(s);
    }
    return {
      ok: !!state.ok,
      applied_swaps: appliedSwaps,
      variables: state.variables || [],
      streams: state.streams || [],
      ...summarizeState(state),
    };
  }

  if (job.type === "spec_swap") {
    let state = call(ex, { cmd: "reset_base" });
    if (Array.isArray(job.pins) && job.pins.length) {
      state = applyPins(ex, job.pins, job.unpin_var_id) || state;
    }
    const curState = call(ex, { cmd: "get_state" });
    const pinVarBefore = findVar(curState, job.pin_var_id);
    const unpinVarBefore = findVar(curState, job.unpin_var_id);
    const targetValue = Number.isFinite(job.value)
      ? job.value
      : (pinVarBefore ? pinVarBefore.value : NaN);
    if (!Number.isFinite(targetValue)) {
      return { ok: false, error: "Target variable not found or non-finite: " + job.pin_var_id };
    }
    const swapped = call(ex, {
      cmd: "commit_swap",
      pin_var_id: job.pin_var_id,
      unpin_var_id: job.unpin_var_id,
      value: targetValue,
    });
    if (!swapped.ok) {
      return {
        ok: false,
        error: swapped.error || "commit_swap refused",
        ...summarizeState(swapped),
      };
    }
    const pinVarAfter = findVar(swapped, job.pin_var_id);
    const unpinVarAfter = findVar(swapped, job.unpin_var_id);
    return {
      ok: true,
      pin_var_id: job.pin_var_id,
      unpin_var_id: job.unpin_var_id,
      unit: pinVarBefore ? pinVarBefore.unit : "",
      unpin_unit: unpinVarBefore ? unpinVarBefore.unit : "",
      before: {
        pin: pinVarBefore ? pinVarBefore.value : NaN,
        unpin: unpinVarBefore ? unpinVarBefore.value : NaN,
      },
      after: {
        pin: pinVarAfter ? pinVarAfter.value : targetValue,
        unpin: unpinVarAfter ? unpinVarAfter.value : NaN,
      },
      watch: extractWatch(swapped, job.watchIds),
      variables: job.includeVars ? (swapped.variables || []) : undefined,
      ...summarizeState(swapped),
    };
  }

  if (job.type === "set_pinned_value") {
    const state = call(ex, {
      cmd: "set_pinned_value",
      var_id: job.var_id,
      value: job.value,
    });
    if (!state.ok) {
      return { ok: false, error: state.error || ("set_pinned_value failed for " + job.var_id), ...summarizeState(state) };
    }
    const pinVarAfter = findVar(state, job.var_id);
    const unpinVarAfter = job.unpin_var_id ? findVar(state, job.unpin_var_id) : null;
    return {
      ok: true,
      after: {
        pin: pinVarAfter ? pinVarAfter.value : job.value,
        unpin: unpinVarAfter ? unpinVarAfter.value : NaN,
      },
      watch: extractWatch(state, job.watchIds),
      variables: job.includeVars ? (state.variables || []) : undefined,
      ...summarizeState(state),
    };
  }

  if (job.type === "probe_bounds") {
    const req = {
      cmd: "probe_bounds",
      var_id: job.var_id,
      max_solves: Math.max(1, Math.min(16, Math.round(job.max_solves ?? 6))),
      time_cap_ms: Math.max(20, Math.round(job.time_cap_ms ?? 150)),
      cancelled: !!job.cancelled,
    };
    if (job.continuation) req.continuation = job.continuation;
    return call(ex, req);
  }

  if (job.type === "sweep_1d") {
    const axisVarId = String(job.axisVarId || "");
    const values = Array.isArray(job.values) ? job.values : [];
    const watchIds = Array.isArray(job.watchIds) && job.watchIds.length ? job.watchIds : null;
    const basePins = Array.isArray(job.pins) ? job.pins : [];
    const swapList = Array.isArray(job.swaps) ? job.swaps : [];
    const series = {};
    const converged = [];
    const axisValues = [];

    for (let i = 0; i < values.length; i++) {
      const av = Number(values[i]);
      axisValues.push(av);
      try {
        let state = call(ex, { cmd: "reset_base" });
        if (basePins.length) {
          state = applyPins(ex, basePins, null) || state;
        }
        for (const s of swapList) {
          const sw = call(ex, {
            cmd: "commit_swap",
            pin_var_id: s.pin_var_id,
            unpin_var_id: s.unpin_var_id,
            value: Number.isFinite(s.value) ? s.value : (findVar(state, s.pin_var_id)?.value ?? NaN),
          });
          if (sw.ok) state = sw;
        }
        if (axisVarId && Number.isFinite(av)) {
          const stepped = call(ex, { cmd: "set_pinned_value", var_id: axisVarId, value: av });
          if (stepped.ok) state = stepped;
        }
        const ok = !!(state && state.ok && state.converged);
        converged.push(ok);
        if (Array.isArray(state?.variables)) {
          const want = watchIds ? new Set(watchIds) : null;
          for (const v of state.variables) {
            if (want && !want.has(v.id)) continue;
            if (!series[v.id]) series[v.id] = new Array(values.length).fill(NaN);
            series[v.id][i] = ok && Number.isFinite(v.value) ? v.value : NaN;
          }
        }
      } catch (_) {
        converged.push(false);
      }
    }
    return { ok: true, axisVarId, axisValues, converged, series };
  }

  if (job.type === "eo_batch_chunk") {
    const points = Array.isArray(job.points) ? job.points : [];
    const results = [];
    for (const pt of points) {
      try {
        let state = call(ex, { cmd: "reset_base" });
        if (pt.swap) {
          state = applyPins(ex, pt.pins, pt.swap.unpin_var_id) || state;
          state = call(ex, {
            cmd: "commit_swap",
            pin_var_id: pt.swap.pin_var_id,
            unpin_var_id: pt.swap.unpin_var_id,
            value: pt.swap.value,
          });
        } else {
          state = applyPins(ex, pt.pins, null) || call(ex, { cmd: "get_state" });
        }
        const ok = !!(state && state.ok && state.converged);
        let value = NaN;
        if (ok && job.varId) {
          const v = findVar(state, job.varId);
          value = v ? v.value : NaN;
        }
        results.push({ index: pt.index, ok, converged: ok, value });
      } catch (err) {
        results.push({ index: pt.index, ok: false, converged: false, value: NaN, error: String(err.message || err) });
      }
    }
    return { ok: true, results };
  }

  throw new Error("unknown spec-swap job type: " + job.type);
}

if (typeof DedicatedWorkerGlobalScope !== "undefined" &&
    typeof self !== "undefined" && self instanceof DedicatedWorkerGlobalScope) {
  self.onmessage = async (event) => {
    const job = event.data || {};
    if (job.type === "ping") { self.postMessage({ type: "pong" }); return; }
    try {
      const ex = await init(job.wasmUrl);
      const result = handleJob(ex, job);
      self.postMessage({ type: "result", id: job.id, result });
    } catch (error) {
      self.postMessage({ type: "error", id: job.id, error: String(error && error.message || error) });
    }
  };
}

export { handleJob, extractWatch, summarizeState, computeLog10Kappa };

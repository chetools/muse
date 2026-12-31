// Async client for the dedicated Spec-Swap & Progressive Probe Worker.
//
// Enforces monotonic swapEpoch cancellation so rapid chip switching never
// lets stale probe_bounds chunks overwrite a newer active Spec-Swap's [lo, hi].

export function createSpecSwapClient(options = {}) {
  const wasmUrl = options.wasmUrl || new URL("../../web/eo_core.wasm", import.meta.url).href;
  let worker = null;
  let nextId = 1;
  let swapEpoch = 0;
  let sweepEpoch = 0;
  let unpinProbeEpoch = 0;
  const pending = new Map();

  function ensureWorker() {
    if (worker) return worker;
    worker = new Worker(new URL("./spec-swap-worker.js", import.meta.url), { type: "module" });
    worker.onmessage = (event) => {
      const msg = event.data || {};
      if (msg.type === "pong") return;
      const entry = pending.get(msg.id);
      if (!entry) return;
      pending.delete(msg.id);
      if (msg.type === "result") entry.resolve(msg.result);
      else entry.reject(new Error(msg.error || "spec-swap worker error"));
    };
    worker.onerror = (err) => {
      for (const entry of pending.values()) {
        entry.reject(new Error("spec-swap worker failed: " + (err.message || "unknown")));
      }
      pending.clear();
      worker = null;
    };
    return worker;
  }

  function call(job) {
    const w = ensureWorker();
    const id = nextId++;
    return new Promise((resolve, reject) => {
      pending.set(id, { resolve, reject });
      w.postMessage({ ...job, id, wasmUrl });
    });
  }

  function getEpoch() {
    return swapEpoch;
  }

  function cancelProbes() {
    swapEpoch++;
    return swapEpoch;
  }

  function cancelSweep() {
    sweepEpoch++;
    return sweepEpoch;
  }

  async function listVars() {
    return call({ type: "list_vars" });
  }

  async function watchState({ pins = [], swap = null, watchIds = [], includeVars = false } = {}) {
    return call({ type: "watch_state", pins, swap, watchIds, includeVars });
  }

  async function requestPin(varId, pins = []) {
    return call({ type: "request_pin", var_id: varId, pins });
  }

  async function probeUnpinTargets({ unpin_var_id, candidate_free_ids = [], pins = [], swap = null }) {
    const epoch = ++unpinProbeEpoch;
    const res = await call({
      type: "probe_unpin_targets",
      unpin_var_id,
      candidate_free_ids,
      pins,
      swap,
    });
    return { epoch, stale: epoch !== unpinProbeEpoch, ...res };
  }

  async function getStateSummary({ pins = [], swap = null, swaps = null } = {}) {
    return call({ type: "state_summary", pins, swap, swaps });
  }

  async function commitSwap({ pin_var_id, unpin_var_id, value, pins = [], watchIds = [], includeVars = false }) {
    const epoch = ++swapEpoch;
    const res = await call({
      type: "spec_swap",
      pin_var_id,
      unpin_var_id,
      value,
      pins,
      watchIds,
      includeVars,
    });
    return { epoch, stale: epoch !== swapEpoch, ...res };
  }

  async function setTargetValue({ var_id, unpin_var_id, value, watchIds = [], includeVars = false }) {
    const epoch = swapEpoch;
    const res = await call({
      type: "set_pinned_value",
      var_id,
      unpin_var_id,
      value,
      watchIds,
      includeVars,
    });
    return { epoch, stale: epoch !== swapEpoch, ...res };
  }

  async function probeBoundsProgressive({
    var_id,
    epoch = swapEpoch,
    continuation = null,
    maxChunks = 8,
    maxSolves = 6,
    timeCapMs = 150,
    onChunk = null,
  }) {
    let cont = continuation || undefined;
    let totalSolves = 0;
    let last = null;
    for (let i = 0; i < maxChunks; i++) {
      if (epoch !== swapEpoch) {
        return { cancelled: true, stale: true, epoch, var_id };
      }
      const chunk = await call({
        type: "probe_bounds",
        var_id,
        max_solves: maxSolves,
        time_cap_ms: timeCapMs,
        cancelled: false,
        continuation: cont,
      });
      if (epoch !== swapEpoch) {
        return { cancelled: true, stale: true, epoch, var_id };
      }
      totalSolves += Number(chunk.solves || 0);
      last = { ...chunk, totalSolves, epoch };
      if (typeof onChunk === "function") onChunk(last);
      if (!chunk.ok || !chunk.truncated || !chunk.continuation) break;
      cont = chunk.continuation;
    }
    return last || { ok: false, error: "no probe chunk returned", epoch, var_id };
  }

  async function probeFurther(opts) {
    return probeBoundsProgressive({
      ...opts,
      maxChunks: opts.maxChunks ?? 6,
    });
  }

  async function resetBase() {
    const epoch = ++swapEpoch;
    const res = await call({ type: "reset_base" });
    return { epoch, ...res };
  }

  let sweep1DEpoch = 0;

  async function sweep1D({ axisVarId, values = [], pins = [], swaps = [], watchIds = null } = {}) {
    const myEpoch = ++sweep1DEpoch;
    const res = await call({
      type: "sweep_1d",
      axisVarId,
      values,
      pins,
      swaps,
      watchIds,
    });
    return { epoch: myEpoch, stale: myEpoch !== sweep1DEpoch, ...res };
  }

  async function runProgressiveSweep({ points = [], varId = null, chunkSize = 5, onChunk = null }) {
    const myEpoch = ++sweepEpoch;
    const total = points.length;
    let solved = 0;
    const allResults = [];
    for (let i = 0; i < total; i += chunkSize) {
      if (myEpoch !== sweepEpoch) return { cancelled: true, solved, total, results: allResults };
      const slice = points.slice(i, i + chunkSize);
      const res = await call({ type: "eo_batch_chunk", points: slice, varId });
      if (myEpoch !== sweepEpoch) return { cancelled: true, solved, total, results: allResults };
      const items = res.results || [];
      solved += items.length;
      allResults.push(...items);
      if (typeof onChunk === "function") {
        onChunk({ solved, total, done: solved >= total, chunk: items, epoch: myEpoch });
      }
      // Yield to browser paint between chunks so progressive overlay is visible
      await new Promise((r) => setTimeout(r, 16));
    }
    return { cancelled: false, solved, total, results: allResults, epoch: myEpoch };
  }

  function dispose() {
    swapEpoch++;
    sweepEpoch++;
    if (worker) {
      worker.terminate();
      worker = null;
    }
    const err = new DOMException("Spec-swap client disposed", "AbortError");
    for (const entry of pending.values()) entry.reject(err);
    pending.clear();
  }

  return {
    getEpoch,
    cancelProbes,
    cancelSweep,
    listVars,
    watchState,
    requestPin,
    probeUnpinTargets,
    getStateSummary,
    commitSwap,
    setTargetValue,
    probeBoundsProgressive,
    probeFurther,
    resetBase,
    sweep1D,
    runProgressiveSweep,
    dispose,
  };
}

export default createSpecSwapClient;

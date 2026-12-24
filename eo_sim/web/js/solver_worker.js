// Solver worker (P10): holds its own WASM kernel instance so a long
// solve never blocks the page, and the main thread can hard-stop it
// with worker.terminate() (see the Stop & Revert bridge in app.js).
// This is separate from eo_worker.js, the Scenario 2 grid worker.
//
// Protocol (main thread -> worker):
//   { type: "call", solve_seq_id, request, caps: { nfev, wall_ms } }
//   { type: "ping" }
// Protocol (worker -> main thread):
//   { type: "result", solve_seq_id, response, ms, nfev }
//   { type: "error", solve_seq_id, error, ms, nfev, response? }
//   { type: "pong" }
//
// solve_seq_id is assigned by the main thread and must increase
// monotonically across logical solves. The worker echoes it on every
// reply so the main thread can drop stale responses. A call whose
// solve_seq_id is older than the newest one seen is refused as
// "stale_seq" without dispatching, because dispatching it would move
// the kernel state out of order. Reusing the newest solve_seq_id is
// allowed: it denotes another dispatch inside the same logical
// solve, and each such dispatch counts against caps.nfev.
//
// Caps are hard limits, enforced as far as a synchronous WASM call
// allows:
//   - nfev: dispatch counter per solve_seq_id sequence. A dispatch
//     beyond the cap is refused with error "cap_exceeded" (cap:
//     "nfev") and never reaches the kernel, so state is unchanged.
//   - wall_ms: elapsed time is checked before dispatch (a call that
//     waited in queue past the cap is refused, state unchanged) and
//     after dispatch (a dispatch that ran past the cap is reported
//     as error "cap_exceeded", cap: "wall_ms", with the kernel
//     response attached; the kernel state HAS moved in that case,
//     so the main thread must revert). A synchronous WASM call
//     cannot be interrupted from inside the worker; the true hard
//     stop is worker.terminate() from the main thread, which the
//     app.js watchdog and Stop & Revert button both use.
let kernel = null;
let kernelPromise = null;

function init() {
  if (kernel) return Promise.resolve(kernel);
  if (!kernelPromise) {
    kernelPromise = (async () => {
      // This file lives in web/js/; the kernel is web/eo_core.wasm.
      const response = await fetch(new URL("../eo_core.wasm",
        import.meta.url));
      if (!response.ok) {
        throw new Error("solver kernel failed to load (" +
          response.status + ")");
      }
      const bytes = await response.arrayBuffer();
      const { instance } = await WebAssembly.instantiate(bytes, {});
      kernel = instance.exports;
      return kernel;
    })();
    // A failed load must not poison later calls in this worker.
    kernelPromise.catch(() => { kernelPromise = null; });
  }
  return kernelPromise;
}

let highestSeq = 0;   // newest solve_seq_id seen
let seqDispatches = 0; // dispatches counted against highestSeq

async function handleCall(job) {
  const seq = job.solve_seq_id;
  const caps = job.caps || {};
  const nfevCap = Number.isFinite(caps.nfev) && caps.nfev > 0
    ? Math.floor(caps.nfev) : Infinity;
  const wallCap = Number.isFinite(caps.wall_ms) && caps.wall_ms > 0
    ? caps.wall_ms : Infinity;
  const receivedAt = performance.now();

  if (!Number.isFinite(seq) || seq < highestSeq) {
    postMessage({ type: "error", solve_seq_id: seq,
      error: "stale_seq", ms: 0, nfev: seqDispatches });
    return;
  }
  if (seq > highestSeq) {
    highestSeq = seq;
    seqDispatches = 0;
  }
  if (seqDispatches >= nfevCap) {
    postMessage({ type: "error", solve_seq_id: seq,
      error: "cap_exceeded", cap: "nfev",
      ms: performance.now() - receivedAt, nfev: seqDispatches });
    return;
  }

  let ex;
  try {
    ex = await init();
  } catch (error) {
    postMessage({ type: "error", solve_seq_id: seq,
      error: String(error && error.message || error),
      ms: performance.now() - receivedAt, nfev: seqDispatches });
    return;
  }

  // Wall-time cap, pre-dispatch: refuse a call that already waited
  // (queue plus kernel load) past its budget. State is unchanged.
  if (performance.now() - receivedAt > wallCap) {
    postMessage({ type: "error", solve_seq_id: seq,
      error: "cap_exceeded", cap: "wall_ms",
      ms: performance.now() - receivedAt, nfev: seqDispatches });
    return;
  }

  const payload = new TextEncoder().encode(JSON.stringify(job.request));
  if (payload.length > ex.eo_in_buf_cap()) {
    postMessage({ type: "error", solve_seq_id: seq,
      error: "request exceeds kernel input buffer",
      ms: performance.now() - receivedAt, nfev: seqDispatches });
    return;
  }
  // Re-read ex.memory.buffer for every access: a dispatch can grow
  // memory, which detaches the previous ArrayBuffer.
  new Uint8Array(ex.memory.buffer, ex.eo_in_buf_ptr(),
    payload.length).set(payload);
  seqDispatches += 1;
  const t0 = performance.now();
  const rc = ex.eo_dispatch(payload.length);
  const ms = performance.now() - t0;
  if (rc !== 0) {
    postMessage({ type: "error", solve_seq_id: seq,
      error: "kernel dispatch failed (" + rc + ")",
      ms, nfev: seqDispatches });
    return;
  }
  const out = new Uint8Array(ex.memory.buffer, ex.eo_out_buf_ptr(),
    ex.eo_out_buf_len());
  const response = JSON.parse(new TextDecoder().decode(out));
  if (response && response.ok &&
      (!response.solve_ms || response.solve_ms === 0)) {
    response.solve_ms = ms;
  }
  // Wall-time cap, post-dispatch: report the overrun with the kernel
  // response attached. The main thread watchdog normally terminates
  // this worker at the cap, so this path is the race backstop; the
  // caller must revert because the kernel state has moved.
  if (ms > wallCap) {
    postMessage({ type: "error", solve_seq_id: seq,
      error: "cap_exceeded", cap: "wall_ms", response,
      ms, nfev: seqDispatches });
    return;
  }
  postMessage({ type: "result", solve_seq_id: seq, response,
    ms, nfev: seqDispatches });
}

onmessage = event => {
  const job = event.data || {};
  if (job.type === "ping") {
    postMessage({ type: "pong" });
  } else if (job.type === "call") {
    handleCall(job).catch(error => {
      postMessage({ type: "error", solve_seq_id: job.solve_seq_id,
        error: String(error && error.message || error),
        ms: 0, nfev: seqDispatches });
    });
  }
};

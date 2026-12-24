// Solver client: loads the compiled kernel served beside the page
// (eo_core.wasm, byte-identical to the verified build) and exposes
// the JSON dispatch contract from eo_sim/DESIGN.md as adapter.call.
let kernel = null;

async function init() {
  if (kernel) return kernel;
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
}

export const adapter = (() => {
  async function call(request) {
    const ex = await init();
    const payload = new TextEncoder().encode(JSON.stringify(request));
    if (payload.length > ex.eo_in_buf_cap()) {
      return { ok: false, error: "request exceeds kernel input buffer" };
    }
    new Uint8Array(ex.memory.buffer, ex.eo_in_buf_ptr(),
      payload.length).set(payload);
    const t0 = performance.now();
    const rc = ex.eo_dispatch(payload.length);
    const ms = performance.now() - t0;
    if (rc !== 0) {
      return { ok: false, error: "kernel dispatch failed (" + rc + ")" };
    }
    const out = new Uint8Array(ex.memory.buffer, ex.eo_out_buf_ptr(),
      ex.eo_out_buf_len());
    const response = JSON.parse(new TextDecoder().decode(out));
    if (response && response.ok &&
        (!response.solve_ms || response.solve_ms === 0)) {
      response.solve_ms = ms;
    }
    return response;
  }
  return { call };
})();

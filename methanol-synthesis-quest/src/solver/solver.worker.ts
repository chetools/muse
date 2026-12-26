// Real EO solver worker (Phase B canonical worker module).
// Loads eo_core.wasm once and dispatches the eo_dispatch ABI, mirroring
// eo_sim/tools/node_check.mjs. Messages in: {requestId, wasmUrl, cmd, ...}.
// Messages out: {requestId, ok, response|error}. The bridge owns the
// monotonic requestId sequence; a response whose requestId is no longer
// pending at the bridge is discarded there, so superseded work never
// reaches the UI.
let ex: any = null;
let mem: WebAssembly.Memory | null = null;

async function init(wasmUrl: string) {
  const bytes = await (await fetch(wasmUrl)).arrayBuffer();
  const { instance } = await WebAssembly.instantiate(bytes, {});
  ex = instance.exports;
  mem = ex.memory as WebAssembly.Memory;
}

self.onmessage = async (ev: MessageEvent) => {
  const { requestId, wasmUrl, ...req } = ev.data || {};
  try {
    if (!ex) await init(wasmUrl);
    const payload = new TextEncoder().encode(JSON.stringify(req));
    new Uint8Array(mem!.buffer, ex.eo_in_buf_ptr(), payload.length).set(payload);
    const rc = ex.eo_dispatch(payload.length);
    if (rc !== 0) throw new Error(`dispatch rc=${rc}`);
    const out = new Uint8Array(mem!.buffer, ex.eo_out_buf_ptr(), ex.eo_out_buf_len());
    (self as any).postMessage({ requestId, ok: true, response: JSON.parse(new TextDecoder().decode(out)) });
  } catch (e: any) {
    (self as any).postMessage({ requestId, ok: false, error: String((e && e.message) || e) });
  }
};

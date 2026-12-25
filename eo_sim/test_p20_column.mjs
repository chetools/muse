import { readFileSync } from "node:fs";
const bytes = readFileSync(new URL("./web/eo_core.wasm", import.meta.url));
const { instance } = await WebAssembly.instantiate(bytes, {});
const ex = instance.exports;
function call(req) {
  const payload = new TextEncoder().encode(JSON.stringify(req));
  new Uint8Array(ex.memory.buffer, ex.eo_in_buf_ptr(), payload.length).set(payload);
  const t0 = performance.now();
  const rc = ex.eo_dispatch(payload.length);
  const ms = performance.now() - t0;
  if (rc !== 0) throw new Error("rc=" + rc);
  const out = new Uint8Array(ex.memory.buffer, ex.eo_out_buf_ptr(), ex.eo_out_buf_len());
  return { r: JSON.parse(new TextDecoder().decode(out)), ms };
}
const base = call({ cmd: "get_state" });
console.log("base dof", base.r.dof, "converged", base.r.converged);
let t = call({ cmd: "column_solve", n: 60, n_feed: 40 });
console.log("col60 cold:", JSON.stringify({ conv: t.r.converged, iter: t.r.iterations, ms: +t.ms.toFixed(2), xd: t.r.x_distillate, xb: t.r.x_bottoms, B: t.r.bottoms_flow, slack: t.r.slack, rcond: t.r.rcond }));
t = call({ cmd: "column_solve", n: 60, n_feed: 40 });
console.log("col60 warm-ish (fresh arena, same guess):", +t.ms.toFixed(2), "ms conv", t.r.converged);
t = call({ cmd: "column_solve", n: 12, n_feed: 8 });
console.log("col12:", JSON.stringify({ conv: t.r.converged, ms: +t.ms.toFixed(2), xd: t.r.x_distillate, slack: t.r.slack, rminn: t.r.r_min_n }));
t = call({ cmd: "column_sidecar", n: 12 });
console.log("sidecar12:", JSON.stringify(t.r));
const after = call({ cmd: "get_state" });
console.log("after dof", after.r.dof, "pins unchanged:", after.r.n_pins === base.r.n_pins);

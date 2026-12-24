// Node.js check of the eo_core WASM kernel: contract round trip and
// solve latency. Usage: node node_check.mjs <path-to-eo_core.wasm>
import { readFileSync } from "node:fs";

const wasmPath = process.argv[2];
if (!wasmPath) { console.error("usage: node node_check.mjs <eo_core.wasm>"); process.exit(2); }
const bytes = readFileSync(wasmPath);
const { instance } = await WebAssembly.instantiate(bytes, {});
const ex = instance.exports;

function call(request) {
  const payload = new TextEncoder().encode(JSON.stringify(request));
  new Uint8Array(ex.memory.buffer, ex.eo_in_buf_ptr(), payload.length).set(payload);
  const t0 = performance.now();
  const rc = ex.eo_dispatch(payload.length);
  const ms = performance.now() - t0;
  if (rc !== 0) throw new Error(`dispatch rc=${rc} for ${request.cmd}`);
  const out = new Uint8Array(ex.memory.buffer, ex.eo_out_buf_ptr(), ex.eo_out_buf_len());
  return { response: JSON.parse(new TextDecoder().decode(out)), ms };
}

const base = call({ cmd: "get_state" }).response;
if (!base.ok || base.dof !== 0 || !base.converged) throw new Error("base state not solved: " + JSON.stringify(base).slice(0, 400));
const crude = base.streams.find((s) => s.id === "crude");
console.log(`base: dof=${base.dof} converged=${base.converged} iterations=${base.iterations} max_residual=${base.max_residual} crude.F=${crude.F} crude.z.CH3OH=${crude.z.CH3OH} blt=${JSON.stringify(base.blt_blocks)}`);

const req = call({ cmd: "request_pin", var_id: "crude.z.CH3OH" }).response;
if (!req.ok || req.dof !== -1 || !req.candidates?.length) throw new Error("request_pin failed: " + JSON.stringify(req).slice(0, 400));
console.log(`request_pin crude.z.CH3OH: dof=${req.dof} candidates=${req.candidates.map((c) => c.id).join(",")}`);

const swap = call({ cmd: "commit_swap", pin_var_id: "crude.z.CH3OH", unpin_var_id: "fresh.F" }).response;
if (!swap.ok || swap.dof !== 0 || !swap.converged) throw new Error("commit_swap failed: " + JSON.stringify(swap).slice(0, 400));
const freshF = swap.variables.find((v) => v.id === "fresh.F");
console.log(`commit_swap: dof=${swap.dof} converged=${swap.converged} recovered fresh.F=${freshF.value}`);

const reset = call({ cmd: "reset_base" }).response;
if (!reset.ok || reset.dof !== 0 || !reset.converged) throw new Error("reset_base failed");
console.log(`reset_base: dof=${reset.dof} converged=${reset.converged} pins=${reset.pins.length}`);

// Solve latency: alternate the purge fraction pin and time each re-solve.
const times = [];
for (let i = 0; i < 50; i++) {
  const { response, ms } = call({ cmd: "set_pinned_value", var_id: "phi", value: i % 2 ? 0.036 : 0.037 });
  if (!response.ok || !response.converged) throw new Error("latency solve failed at i=" + i);
  times.push(ms);
}
times.sort((a, b) => a - b);
const p50 = times[Math.floor(times.length * 0.5)];
const p95 = times[Math.floor(times.length * 0.95)];
console.log(`solve latency over ${times.length} re-solves: p50=${p50.toFixed(3)} ms p95=${p95.toFixed(3)} ms max=${times[times.length - 1].toFixed(3)} ms`);
console.log("node_check PASS");

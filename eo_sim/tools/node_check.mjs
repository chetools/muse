// Node.js check of the eo_core WASM kernel: full-plant contract round
// trip, adjoint swap buckets, and solve latency benchmark (50
// full-plant re-solves, p50/p95, .wasm byte size).
// Usage: node node_check.mjs <path-to-eo_core.wasm>
import { readFileSync, statSync } from "node:fs";

const wasmPath = process.argv[2];
if (!wasmPath) { console.error("usage: node node_check.mjs <eo_core.wasm>"); process.exit(2); }
const bytes = readFileSync(wasmPath);
const wasmBytes = statSync(wasmPath).size;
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
if (base.streams.length !== 46) throw new Error(`expected 46 streams, got ${base.streams.length}`);
const s43 = base.streams.find((s) => s.id === "s43");
if (!s43 || s43.num !== 43 || s43.section !== "C" || !Array.isArray(s43.z) || s43.z.length !== 8 || !Array.isArray(s43.comp))
  throw new Error("s43 stream shape wrong: " + JSON.stringify(s43));
console.log(`base: model=${base.model} dof=${base.dof} converged=${base.converged} max_residual=${base.max_residual} vars=${base.n_vars} eqs=${base.n_eqs} pins=${base.n_pins} blt_blocks=${base.blt_blocks.length} blt_largest=${Math.max(...base.blt_blocks)} s43.F=${s43.F} s43.z.CH3OH=${s43.z[7]}`);

const req = call({ cmd: "request_pin", var_id: "s43.z.CH3OH" }).response;
if (!req.ok || req.dof !== -1 || !req.candidates?.length) throw new Error("request_pin failed: " + JSON.stringify(req).slice(0, 400));
const byBucket = (bucket) => req.candidates.filter((c) => c.bucket === bucket);
const active = byBucket("active"), weak = byBucket("weak"), singular = byBucket("singular");
console.log(`request_pin s43.z.CH3OH: dof=${req.dof} candidates=${req.candidates.length} active=${active.length} weak=${weak.length} singular=${singular.length}`);
console.log(`  top active: ${active.slice(0, 5).map((c) => `${c.var_id} E=${c.elasticity.toExponential(3)}`).join(", ")}`);
const reflux = req.candidates.find((c) => c.var_id === "reflux_ratio");
if (!reflux || reflux.bucket !== "active") throw new Error("reflux_ratio not active: " + JSON.stringify(reflux));
const feed = req.candidates.find((c) => c.var_id === "s01.F");
if (feed && feed.bucket !== "singular") throw new Error("s01.F not singular for purity: " + JSON.stringify(feed));
if (feed) console.log(`  s01.F bucket=${feed.bucket} E=${feed.elasticity.toExponential(3)} reason="${feed.reason}"`);

// Singular swap is refused.
if (feed) {
  const refused = call({ cmd: "commit_swap", pin_var_id: "s43.z.CH3OH", unpin_var_id: "s01.F" }).response;
  if (refused.ok) throw new Error("singular swap was accepted");
  console.log(`singular swap refused: ${refused.error}`);
}

// Pin purity (impurity +50%), release reflux; then reset.
const purity = s43.z[7];
const target = 1 - 1.5 * (1 - purity);
const swap = call({ cmd: "commit_swap", pin_var_id: "s43.z.CH3OH", unpin_var_id: "reflux_ratio", value: target }).response;
if (!swap.ok || swap.dof !== 0 || !swap.converged) throw new Error("commit_swap failed: " + JSON.stringify(swap).slice(0, 400));
const refluxAfter = swap.variables.find((v) => v.id === "reflux_ratio");
console.log(`commit_swap purity ${purity} -> ${target}: converged=${swap.converged} reflux_ratio 1.55 -> ${refluxAfter.value}`);

const reset = call({ cmd: "reset_base" }).response;
if (!reset.ok || reset.dof !== 0 || !reset.converged) throw new Error("reset_base failed");
console.log(`reset_base: dof=${reset.dof} converged=${reset.converged} pins=${reset.pins.length}`);

// Benchmark: 50 full-plant re-solves alternating the purge fraction.
const times = [];
for (let i = 0; i < 50; i++) {
  const { response, ms } = call({ cmd: "set_pinned_value", var_id: "phi", value: i % 2 ? 0.036 : 0.037 });
  if (!response.ok || !response.converged) throw new Error("benchmark solve failed at i=" + i);
  times.push(ms);
}
times.sort((a, b) => a - b);
const p50 = times[Math.floor(times.length * 0.5)];
const p95 = times[Math.floor(times.length * 0.95)];
console.log(`full-plant re-solve latency over ${times.length} solves: p50=${p50.toFixed(3)} ms p95=${p95.toFixed(3)} ms max=${times[times.length - 1].toFixed(3)} ms`);
console.log(`wasm size: ${wasmBytes} bytes`);
console.log("node_check PASS");

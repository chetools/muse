// Node.js check of the eo_core WASM kernel: full-plant contract round
// trip, adjoint swap buckets/groups, run_sweep, and solve latency
// benchmarks (50 full-plant re-solves p50/p95, 21-point purity sweep
// total, .wasm byte size).
// Usage: node node_check.mjs <path-to-eo_core.wasm>
import { readFileSync, statSync } from "node:fs";

// P26: with no argument, check the shipped web kernel (the gate
// invokes this script from the repo root without a path).
const wasmPath = process.argv[2] || new URL("../web/eo_core.wasm", import.meta.url).pathname;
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
if (Math.abs(s43.z[7] - 0.9985114360884075) >= 1e-8)
  throw new Error(`base purity ${s43.z[7]} not within 1e-8 of verified 0.9985114360884075`);
const stageVars = base.variables.filter((v) => v.owner === "t402" && v.id.startsWith("t402.stage"));
console.log(`t402 stage variables in payload: ${stageVars.length}, state payload variables=${base.variables.length}`);
if (!base.variables.every((v) => typeof v.span === "number" && (v.group === "unit_lever" || v.group === "stream_input" || v.group === "model_parameter")))
  throw new Error("variables payload missing span/group");

const req = call({ cmd: "request_pin", var_id: "s43.z.CH3OH" }).response;
if (!req.ok || req.dof !== -1 || !req.candidates?.length) throw new Error("request_pin failed: " + JSON.stringify(req).slice(0, 400));
const byBucket = (bucket) => req.candidates.filter((c) => c.bucket === bucket);
const active = byBucket("active"), weak = byBucket("weak"), singular = byBucket("singular");
console.log(`request_pin s43.z.CH3OH: dof=${req.dof} candidates=${req.candidates.length} active=${active.length} weak=${weak.length} singular=${singular.length}`);
console.log(`  top active: ${active.slice(0, 5).map((c) => `${c.var_id} E=${c.elasticity.toExponential(3)} ${c.group}`).join(", ")}`);
const rank = (c) => c.bucket === "active" ? (c.group === "unit_lever" ? 0 : c.group === "stream_input" ? 1 : 2) : c.bucket === "weak" ? 3 : 4;
for (let i = 1; i < req.candidates.length; i++) {
  const a = req.candidates[i - 1], b = req.candidates[i];
  if (rank(a) > rank(b) || (rank(a) === rank(b) && a.elasticity < b.elasticity))
    throw new Error(`candidate order wrong at ${a.var_id} -> ${b.var_id}`);
}
const topUnitLever = req.candidates.find((c) => c.bucket === "active" && c.group === "unit_lever");
if (!topUnitLever || topUnitLever.var_id !== "reflux_ratio")
  throw new Error("reflux_ratio not top active unit lever: " + JSON.stringify(topUnitLever));
const reflux = req.candidates.find((c) => c.var_id === "reflux_ratio");
if (!reflux || reflux.bucket !== "active") throw new Error("reflux_ratio not active: " + JSON.stringify(reflux));
const feed = req.candidates.find((c) => c.var_id === "s01.F");
// Rigorous wiring: NG feed elasticity for purity is ~2e-11, which
// the adjoint screen now classifies weak rather than singular.
if (feed && feed.bucket !== "singular" && feed.bucket !== "weak") throw new Error("s01.F not singular/weak for purity: " + JSON.stringify(feed));
if (feed) console.log(`  s01.F bucket=${feed.bucket} E=${feed.elasticity.toExponential(3)} reason="${feed.reason}"`);

// Singular swap is refused (use a candidate the screen actually
// classifies singular; s01.F is merely weak under rigorous wiring).
const singularCand = req.candidates.find((c) => c.bucket === "singular");
if (singularCand) {
  const refused = call({ cmd: "commit_swap", pin_var_id: "s43.z.CH3OH", unpin_var_id: singularCand.var_id }).response;
  if (refused.ok) throw new Error("singular swap was accepted");
  console.log("singular swap refused (" + singularCand.var_id + "): " + refused.error);
}

// Pin purity (impurity +50%), release reflux; then reset.
const purity = s43.z[7];
const target = 1 - 1.5 * (1 - purity);
const swap = call({ cmd: "commit_swap", pin_var_id: "s43.z.CH3OH", unpin_var_id: "reflux_ratio", value: target }).response;
if (!swap.ok || swap.dof !== 0 || !swap.converged) throw new Error("commit_swap failed: " + JSON.stringify(swap).slice(0, 400));
const refluxAfter = swap.variables.find((v) => v.id === "reflux_ratio");
console.log(`commit_swap purity ${purity} -> ${target}: converged=${swap.converged} reflux_ratio 1.55 -> ${refluxAfter.value}`);

// 21-point sweep over the freshly pinned purity axis against the
// calculated reflux ratio; active state must be restored exactly.
const stateBeforeSweep = JSON.stringify(call({ cmd: "get_state" }).response);
const sweepCall = call({ cmd: "run_sweep", x_var_id: "s43.z.CH3OH", x_min: 0.995, x_max: 0.9995, n_points: 21, y_var_ids: ["reflux_ratio"] });
const sweep = sweepCall.response;
if (!sweep.ok || sweep.points?.length !== 21) throw new Error("run_sweep failed: " + JSON.stringify(sweep).slice(0, 400));
const sweepConverged = sweep.points.filter((pt) => pt.converged).length;
console.log(`run_sweep purity 0.995..0.9995 vs reflux_ratio: ${sweepConverged}/21 converged, reflux ${sweep.points[0].ys.reflux_ratio} -> ${sweep.points[20].ys.reflux_ratio}, total ${sweepCall.ms.toFixed(1)} ms`);
if (sweepConverged !== 21) throw new Error("purity sweep points failed to converge");
if (JSON.stringify(call({ cmd: "get_state" }).response) !== stateBeforeSweep)
  throw new Error("run_sweep mutated the active state");

const reset = call({ cmd: "reset_base" }).response;
if (!reset.ok || reset.dof !== 0 || !reset.converged) throw new Error("reset_base failed");
console.log(`reset_base: dof=${reset.dof} converged=${reset.converged} pins=${reset.pins.length}`);

// P0b model parameters: 11 default-pinned, bounded, base-valued.
const modelParams = reset.variables.filter((v) => v.group === "model_parameter");
if (modelParams.length !== 11) throw new Error(`expected 11 model parameters, got ${modelParams.length}`);
for (const v of modelParams) {
  if (!v.pinned || typeof v.base_value !== "number" || typeof v.min !== "number" ||
      typeof v.max !== "number" || v.value !== v.base_value || v.min >= v.base_value || v.max <= v.base_value)
    throw new Error("model parameter contract wrong: " + JSON.stringify(v));
}
const murphree = modelParams.find((v) => v.id === "model.t402_murphree_eff");
if (!murphree) throw new Error("model.t402_murphree_eff missing");
const oob = call({ cmd: "set_pinned_value", var_id: murphree.id, value: 1.5 }).response;
if (oob.ok) throw new Error("out-of-bounds model parameter value was accepted");
console.log(`model parameters: ${modelParams.length} pinned at base, out-of-bounds rejected: ${oob.error}`);
// Inverse calibration: pin purity at 0.9980, release Murphree efficiency.
const inv = call({ cmd: "commit_swap", pin_var_id: "s43.z.CH3OH", unpin_var_id: murphree.id, value: 0.9980 }).response;
if (!inv.ok || inv.dof !== 0 || !inv.converged) throw new Error("inverse calibration swap failed: " + JSON.stringify(inv).slice(0, 400));
const effAfter = inv.variables.find((v) => v.id === murphree.id);
if (effAfter.pinned || effAfter.value < murphree.min || effAfter.value > murphree.max ||
    Math.abs(effAfter.value - murphree.base_value) < 1e-3)
  throw new Error("inverse calibration efficiency wrong: " + JSON.stringify(effAfter));
console.log(`inverse calibration purity=0.9980: Murphree efficiency ${murphree.base_value} -> ${effAfter.value}`);
const reset2Call = call({ cmd: "reset_base" });
const reset2 = reset2Call.response;
const s43Base = reset2.streams.find((st) => st.id === "s43");
const parityDiff = Math.abs(s43Base.z[7] - 0.9985114360884075);
console.log(`base parity: s43.z.CH3OH=${s43Base.z[7]} diff=${parityDiff} reset_base_ms=${reset2Call.ms.toFixed(3)}`);
if (parityDiff > 5e-10) throw new Error(`base parity diff ${parityDiff} exceeds 5e-10`);
if (reset2Call.ms > 75) throw new Error(`base solve ${reset2Call.ms} ms exceeds 75 ms`);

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

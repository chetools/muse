// Headless Node/WASM Contract Test for Phase 2 Advanced (EO) Spec-Swap Explorer.
//
// Verifies:
//   1. UnitRegistry SI <-> UI boundary conversions (75 degC -> 348.15 K, 55 mol% -> 0.55)
//   2. request_pin on t402.stage45.x_meoh returns active (reflux_ratio) and singular candidates
//   3. Zero-move commit_swap (t402.stage45.x_meoh / reflux_ratio): dof === 0, n_pins === 114
//   4. probe_bounds (max_solves: 6, time_cap_ms: 150) returns lo <= center <= hi + stop reasons
//   5. Singular / Gibbs T-x refusal returns ok: false with readable error
//   6. swapKeyOf dual-knob switch keys on [pin_var_id, unpin_var_id, value]
//   7. Freed-slider isolation: pinsFor filters activeSwap.unpin_var_id so RR never collides

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { UnitRegistry } from "../solver/unit-registry.js";
import { swapKeyOf } from "../solver/eo-worker.js";
import { setActiveSwap, pinsFor } from "../solver/wasm-adapter.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const wasmPath = path.resolve(__dirname, "../../web/eo_core.wasm");
const bytes = fs.readFileSync(wasmPath);
const { instance } = await WebAssembly.instantiate(bytes, {});
const ex = instance.exports;

function call(request) {
  const payload = Buffer.from(JSON.stringify(request));
  assert.ok(payload.length <= ex.eo_in_buf_cap(), "payload fits input buffer");
  new Uint8Array(ex.memory.buffer, ex.eo_in_buf_ptr(), payload.length).set(payload);
  const rc = ex.eo_dispatch(payload.length);
  assert.equal(rc, 0, "eo_dispatch returned 0");
  const out = new Uint8Array(ex.memory.buffer, ex.eo_out_buf_ptr(), ex.eo_out_buf_len());
  return JSON.parse(Buffer.from(out).toString("utf8"));
}

// 1. UnitRegistry
assert.equal(UnitRegistry.toKernel("t402.stage45.T", 75, "K"), 348.15, "75 degC -> 348.15 K");
assert.equal(UnitRegistry.toDisplay("t402.stage45.T", 348.15, "K"), 75, "348.15 K -> 75 degC");
assert.equal(UnitRegistry.toKernel("t402.stage45.x_meoh", 55, "dimensionless"), 0.55, "55 mol% -> 0.55");
assert.equal(UnitRegistry.toDisplay("t402.stage45.x_meoh", 0.55, "dimensionless"), 55, "0.55 -> 55 mol%");
assert.equal(UnitRegistry.toKernel("s20.P", 71.5, "kPa"), 7150, "71.5 bar -> 7150 kPa");
assert.equal(UnitRegistry.toDisplay("s20.P", 7150, "kPa"), 71.5, "7150 kPa -> 71.5 bar");
assert.equal(UnitRegistry.formatChip("t402.stage28.T", 345.55, "K"), "T402.T[28] 72.4 °C");
assert.equal(UnitRegistry.formatChip("t402.stage45.x_meoh", 0.961, "dimensionless"), "T402.x[45] 96.1%");
console.log("PASS  1. UnitRegistry SI <-> UI boundary conversions and chip formatting");

// 2. request_pin on t402.stage45.x_meoh
let st = call({ cmd: "reset_base" });
assert.equal(st.ok, true);
assert.equal(st.n_vars, 776);
assert.equal(st.n_pins, 114);
const t1 = st.variables.find((v) => v.id === "t402.stage01.T").value;
const t60 = st.variables.find((v) => v.id === "t402.stage60.T").value;
const x1 = st.variables.find((v) => v.id === "t402.stage01.x_meoh").value;
const x60 = st.variables.find((v) => v.id === "t402.stage60.x_meoh").value;
assert.ok(t1 < t60, `Expected T[1] < T[60], got ${t1} vs ${t60}`);
assert.ok(x1 > x60, `Expected x_MeOH[1] > x_MeOH[60], got ${x1} vs ${x60}`);

const rp = call({ cmd: "request_pin", var_id: "t402.stage45.x_meoh" });
assert.equal(rp.ok, true, "request_pin ok");
const activeCands = (rp.candidates || []).filter((c) => c.bucket === "active");
const singularCands = (rp.candidates || []).filter((c) => c.bucket === "singular");
assert.ok(activeCands.some((c) => (c.var_id || c.id) === "reflux_ratio"), "reflux_ratio is active candidate");
assert.ok(singularCands.length > 0, "has singular candidates");
assert.ok(singularCands[0].reason.length > 0, "singular candidate has readable reason");
console.log("PASS  2. request_pin (active reflux_ratio + singular DM candidates + T-402 ordering)");

// 3. Zero-move commit_swap
const x45 = st.variables.find((v) => v.id === "t402.stage45.x_meoh").value;
const sw = call({
  cmd: "commit_swap",
  pin_var_id: "t402.stage45.x_meoh",
  unpin_var_id: "reflux_ratio",
  value: x45,
});
assert.equal(sw.ok, true, "commit_swap ok");
assert.equal(sw.converged, true, "commit_swap converged");
assert.equal(sw.dof, 0, "dof === 0");
assert.equal(sw.n_pins, 114, "n_pins === 114");
console.log("PASS  3. Zero-move commit_swap (dof=0, n_pins=114, converged=true)");

// 4. probe_bounds chunked continuation contract
const pb = call({
  cmd: "probe_bounds",
  var_id: "t402.stage45.x_meoh",
  max_solves: 6,
  time_cap_ms: 150,
  cancelled: false,
});
assert.equal(pb.ok, true, "probe_bounds ok");
assert.ok(pb.lo <= pb.center && pb.center <= pb.hi, `expected lo <= center <= hi, got ${pb.lo}, ${pb.center}, ${pb.hi}`);
assert.ok(typeof pb.lo_reason === "string" && pb.lo_reason.length > 0, "lo_reason present");
assert.ok(typeof pb.hi_reason === "string" && pb.hi_reason.length > 0, "hi_reason present");
console.log(`PASS  4. probe_bounds ([${pb.lo.toFixed(4)}, ${pb.hi.toFixed(4)}], lo=${pb.lo_reason}, hi=${pb.hi_reason}, solves=${pb.solves})`);

// 5. Singular / Gibbs T-x refusal
call({ cmd: "reset_base" });
const singId = singularCands[0].var_id || singularCands[0].id;
const badSw = call({
  cmd: "commit_swap",
  pin_var_id: "t402.stage45.x_meoh",
  unpin_var_id: singId,
  value: x45,
});
assert.equal(badSw.ok, false, "singular swap refused");
assert.ok(String(badSw.error || "").length > 0, "singular swap provides error message");
console.log(`PASS  5. Singular pair refused (${singId}: ${badSw.error})`);

// 6. swapKeyOf dual-knob switch
const k1 = swapKeyOf({ swap: { pin_var_id: "t402.stage45.x_meoh", unpin_var_id: "reflux_ratio", value: x45 } });
const k2 = swapKeyOf({ swap: { pin_var_id: "t402.stage45.x_meoh", unpin_var_id: "model.t402_wash_water_frac", value: x45 } });
assert.notEqual(k1, k2, "swapKeyOf must distinguish unpin_var_id");

call({ cmd: "reset_base" });
const sw2 = call({
  cmd: "commit_swap",
  pin_var_id: "t402.stage45.x_meoh",
  unpin_var_id: "model.t402_wash_water_frac",
  value: x45,
});
assert.equal(sw2.ok, true, "second knob swap ok");
assert.equal(sw2.dof, 0, "second knob dof === 0");
assert.equal(sw2.n_pins, 114, "second knob n_pins === 114");
const freedVar = sw2.variables.find((v) => v.id === "model.t402_wash_water_frac");
assert.equal(freedVar.pinned, false, "second knob is now freed");
console.log("PASS  6. swapKeyOf dual-knob switch (distinct keys, dof=0, n_pins=114)");

// 7. Freed-slider isolation
setActiveSwap({ pin_var_id: "t402.stage45.x_meoh", unpin_var_id: "reflux_ratio", value: x45 });
const filteredPins = pinsFor({ T_R403: 250, RR: 1.85, phi: 5 }, { id: "S1-01" });
assert.ok(!filteredPins.some(([id]) => id === "reflux_ratio"), "reflux_ratio filtered out when EO-freed");
assert.ok(filteredPins.some(([id]) => id === "s20.T"), "mapped non-freed pins remain");
setActiveSwap(null);
const restoredPins = pinsFor({ T_R403: 250, RR: 1.85, phi: 5 }, { id: "S1-01" });
assert.ok(restoredPins.some(([id]) => id === "reflux_ratio"), "reflux_ratio restored after swap cleared");
console.log("PASS  7. Freed-slider isolation (pinsFor excludes unpin_var_id while swapped)");

console.log("\nALL 7 SPEC-SWAP CONTRACT TEST GROUPS PASSED.");

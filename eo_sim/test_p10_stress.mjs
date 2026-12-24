// P10 stress harness: chained random Pin-and-Swap jumps (A -> B -> C
// -> ...) against the live wasm32 kernel, using the same JSON
// dispatch ABI as tools/node_check.mjs. State carries over between
// jumps with no reset; only a failed jump resets to base (counted as
// a failure) so the chain can continue.
//
// Usage:
//   node eo_sim/test_p10_stress.mjs <path-to-eo_core.wasm> [n_jumps] [seed]
// Defaults: n_jumps = 1000, seed = 20261224.
// Exit code is nonzero when the pass rate is below 99% or on a crash.
//
// Jump pool: admissible (pin, release) pairs from the Layer 3 suite
// in crates/eo_core/src/plant_tests.rs, in both directions, plus
// direct edits of pinned levers. Each jump samples an absolute value
// from a mild range anchored at the base case, so the chain cannot
// random-walk into an infeasible corner. For a swap jump, the
// release is sometimes chosen dynamically from request_pin
// candidates (bucket "active", preferring unit levers) instead of
// the curated release, which exercises release choices the curated
// pool does not name. A jump passes when the kernel replies ok,
// converged, DOF = 0, max_residual < 1e-6, and the pinned target
// holds the requested value.
import { readFileSync } from "node:fs";

const wasmPath = process.argv[2];
const nJumps = process.argv[3] === undefined ? 1000 : Number(process.argv[3]);
const seed = process.argv[4] === undefined ? 20261224 : Number(process.argv[4]);
if (!wasmPath || !Number.isInteger(nJumps) || nJumps <= 0 ||
    !Number.isFinite(seed)) {
  console.error("usage: node eo_sim/test_p10_stress.mjs " +
    "<path-to-eo_core.wasm> [n_jumps=1000] [seed=20261224]");
  process.exit(2);
}

// Deterministic RNG (mulberry32) so a failing chain replays exactly.
function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rng = mulberry32(seed);
const uniform = (lo, hi) => lo + rng() * (hi - lo);
const rel = (lo, hi) => base => base * uniform(lo, hi);
const abs = (lo, hi) => () => uniform(lo, hi);

// Absolute value samplers anchored at the base case. Purity is
// sampled in log-impurity space: the impurity multiplier ranges
// over 0.55 to 1.8, giving purity about 0.9973 to 0.9992, inside
// the 0.995 to 0.9995 band the sweep and Layer 3 tests cover.
const SAMPLERS = {
  "s43.z.CH3OH": base =>
    1 - (1 - base) * Math.exp(uniform(Math.log(0.55), Math.log(1.8))),
  "reflux_ratio": abs(1.4, 1.75),
  "s39.z.H2O": rel(0.93, 1.07),
  "s43.F": rel(0.985, 1.015),
  "s35.F": rel(0.985, 1.015),
  "s01.F": rel(0.97, 1.03),
  "s24.F": rel(0.985, 1.015),
  "s26.F": rel(0.985, 1.015),
  "s18.z.CO2": rel(0.98, 1.02),
  "phi": abs(0.030, 0.044),
  "s20.z.CH3OH": rel(0.97, 1.03),
  "s20.T": abs(518, 540),
  "s23.P": rel(0.995, 1.005),
  "s20.P": abs(7000, 7300),
  "s06.z.CH4": rel(0.98, 1.02),
  "s05.z.H2O": rel(0.98, 1.02),
  "sc_ratio": abs(0.66, 0.75),
  "s09.z.H2": rel(0.99, 1.01),
  "s07.F": rel(0.97, 1.03),
  "s15.z.H2": rel(0.99, 1.01),
  "s14.F": rel(0.97, 1.03),
};

// Curated admissible pairs (pin, release, weight) from plant_tests.rs
// plant_layer3_pin_and_swap_suite. Both directions enter the pool:
// pinning A releasing B, and later pinning B releasing A.
const PAIRS = [
  ["s43.z.CH3OH", "reflux_ratio", 3],
  ["s39.z.H2O", "reflux_ratio", 1],
  ["s43.F", "s01.F", 2],
  ["s35.F", "s01.F", 1],
  ["s24.F", "phi", 2],
  ["s26.F", "phi", 1],
  ["s18.z.CO2", "phi", 1],
  ["s20.z.CH3OH", "s20.T", 1],
  ["s23.P", "s20.P", 1],
  ["s06.z.CH4", "sc_ratio", 1],
  ["s05.z.H2O", "sc_ratio", 1],
  ["s09.z.H2", "s07.F", 1],
  ["s15.z.H2", "s14.F", 1],
];
// Direct edits of pinned levers (pin === release means edit in place
// when pinned; when unpinned the entry is inapplicable).
const EDITS = [
  ["phi", 3], ["sc_ratio", 2], ["reflux_ratio", 2],
  ["s01.F", 2], ["s07.F", 1], ["s14.F", 1], ["s20.T", 1],
];
const POOL = [];
for (const [pin, release, weight] of PAIRS) {
  POOL.push({ pin, release, weight });
  POOL.push({ pin: release, release: pin, weight });
}
for (const [pin, weight] of EDITS) POOL.push({ pin, release: pin, weight });
const POOL_WEIGHT = POOL.reduce((sum, e) => sum + e.weight, 0);

const bytes = readFileSync(wasmPath);
const { instance } = await WebAssembly.instantiate(bytes, {});
const ex = instance.exports;

function call(request) {
  const payload = new TextEncoder().encode(JSON.stringify(request));
  if (payload.length > ex.eo_in_buf_cap()) {
    throw new Error("request exceeds kernel input buffer");
  }
  // Re-read ex.memory.buffer each time: dispatch can grow memory and
  // detach the previous ArrayBuffer.
  new Uint8Array(ex.memory.buffer, ex.eo_in_buf_ptr(),
    payload.length).set(payload);
  const t0 = performance.now();
  const rc = ex.eo_dispatch(payload.length);
  const ms = performance.now() - t0;
  if (rc !== 0) throw new Error(`dispatch rc=${rc} for ${request.cmd}`);
  const out = new Uint8Array(ex.memory.buffer, ex.eo_out_buf_ptr(),
    ex.eo_out_buf_len());
  return { response: JSON.parse(new TextDecoder().decode(out)), ms };
}

const baseState = call({ cmd: "get_state" }).response;
if (!baseState.ok || !baseState.converged || baseState.dof !== 0) {
  console.error("base state not solved: " +
    JSON.stringify(baseState).slice(0, 400));
  process.exit(1);
}
const baseValue = {};
for (const id of Object.keys(SAMPLERS)) {
  const v = baseState.variables.find(v => v.id === id);
  if (!v) { console.error(`sampler variable ${id} not in state`); process.exit(1); }
  baseValue[id] = v.value;
}

let state = baseState;
const pinned = () => new Set(state.pins);
const failures = [];
const latencies = [];
const byKind = { edit: [0, 0], swap: [0, 0], swap_dynamic: [0, 0] };
let resets = 0;
const startedAt = performance.now();

function pickEntry() {
  // Weighted pick among entries applicable to the current pin set:
  // an edit needs its variable pinned; a swap needs the pin target
  // unpinned (then it is a swap) or already pinned (then the jump
  // degrades to an edit of the target at a fresh sampled value).
  const pins = pinned();
  for (let attempt = 0; attempt < 50; attempt++) {
    let r = rng() * POOL_WEIGHT;
    let entry = POOL[POOL.length - 1];
    for (const e of POOL) { r -= e.weight; if (r <= 0) { entry = e; break; } }
    if (entry.pin === entry.release) {
      if (pins.has(entry.pin)) return { ...entry, kind: "edit" };
    } else if (pins.has(entry.pin)) {
      return { ...entry, kind: "edit" };
    } else if (pins.has(entry.release)) {
      return { ...entry, kind: "swap" };
    }
  }
  return null;
}

for (let jump = 0; jump < nJumps; jump++) {
  const entry = pickEntry();
  if (!entry) {
    failures.push({ jump, kind: "none", reason: "no applicable pool entry" });
    continue;
  }
  const value = SAMPLERS[entry.pin](baseValue[entry.pin]);
  let request;
  let kind = entry.kind;
  let extraMs = 0;
  if (kind === "edit") {
    request = { cmd: "set_pinned_value", var_id: entry.pin, value };
  } else {
    let release = entry.release;
    // Dynamic release choice: ask the kernel which pinned inputs can
    // move this target and sometimes release one of those instead of
    // the curated release. Only active candidates with meaningful
    // elasticity qualify, unit levers first.
    if (rng() < 0.25) {
      const probe = call({ cmd: "request_pin", var_id: entry.pin });
      extraMs = probe.ms;
      const cands = (probe.response.candidates || [])
        .filter(c => c.bucket === "active" && c.elasticity >= 0.005)
        .sort((a, b) =>
          (a.group === "unit_lever" ? 0 : 1) -
          (b.group === "unit_lever" ? 0 : 1) ||
          b.elasticity - a.elasticity)
        .slice(0, 6);
      if (cands.length) {
        release = cands[Math.floor(rng() * cands.length)].var_id;
        kind = "swap_dynamic";
      }
    }
    request = { cmd: "commit_swap", pin_var_id: entry.pin,
                unpin_var_id: release, value };
    entry.releaseUsed = release;
  }

  let outcome;
  try {
    outcome = call(request);
  } catch (error) {
    console.error(`crash at jump ${jump} (${kind} ${entry.pin}): ` +
      String(error && error.message || error));
    process.exit(1);
  }
  const resp = outcome.response;
  latencies.push(outcome.ms + extraMs);
  byKind[kind][1] += 1;

  let reason = null;
  if (!resp.ok) reason = resp.error || "kernel refused";
  else if (!resp.converged) reason = resp.error || "not converged";
  else if (resp.dof !== 0) reason = `dof=${resp.dof}`;
  else if (!(resp.max_residual < 1e-6)) {
    reason = `max_residual=${resp.max_residual}`;
  } else {
    const held = resp.variables.find(v => v.id === entry.pin);
    if (!held || !held.pinned) reason = `${entry.pin} not pinned after jump`;
    else if (Math.abs(held.value - value) >
             1e-9 * Math.max(1, Math.abs(value))) {
      reason = `${entry.pin}=${held.value} != requested ${value}`;
    }
  }

  if (process.env.STRESS_VERBOSE) {
    console.log(`  jump ${jump} ${kind} pin=${entry.pin} ` +
      `release=${entry.releaseUsed || entry.release} ` +
      `value=${value} ms=${(outcome.ms + extraMs).toFixed(1)} ` +
      (reason === null ? "ok" : `FAIL ${reason}`));
  }
  if (reason === null) {
    byKind[kind][0] += 1;
    state = resp;
  } else {
    failures.push({ jump, kind, pin: entry.pin,
      release: entry.releaseUsed || entry.release, value, reason });
    // Failure recovery: reset to base and keep chaining.
    const reset = call({ cmd: "reset_base" }).response;
    resets += 1;
    if (!reset.ok || !reset.converged) {
      console.error(`reset_base failed after jump ${jump}: ` +
        JSON.stringify(reset).slice(0, 400));
      process.exit(1);
    }
    state = reset;
  }
  if ((jump + 1) % 100 === 0) {
    console.log(`  ${jump + 1}/${nJumps} jumps, ` +
      `${failures.length} failures, ` +
      `${((performance.now() - startedAt) / 1000).toFixed(1)} s elapsed`);
  }
}

const totalMs = performance.now() - startedAt;
const passed = nJumps - failures.length;
const passRate = passed / nJumps;
latencies.sort((a, b) => a - b);
const pct = q => latencies[Math.min(latencies.length - 1,
  Math.floor(latencies.length * q))];
console.log(`stress: ${passed}/${nJumps} passed ` +
  `(${(100 * passRate).toFixed(2)}%), seed=${seed}, resets=${resets}`);
for (const [kind, [okCount, total]] of Object.entries(byKind)) {
  if (total) console.log(`  ${kind}: ${okCount}/${total}`);
}
console.log(`latency ms: p50=${pct(0.5).toFixed(1)} ` +
  `p95=${pct(0.95).toFixed(1)} max=${latencies[latencies.length - 1].toFixed(1)}`);
console.log(`total time: ${(totalMs / 1000).toFixed(1)} s`);
for (const f of failures.slice(0, 20)) {
  console.log(`  FAIL jump ${f.jump} ${f.kind} pin=${f.pin} ` +
    `release=${f.release} value=${f.value}: ${f.reason}`);
}
if (failures.length > 20) {
  console.log(`  ... and ${failures.length - 20} more failures`);
}
if (passRate < 0.99) {
  console.log("stress FAIL: pass rate below 99%");
  process.exit(1);
}
console.log("stress PASS");

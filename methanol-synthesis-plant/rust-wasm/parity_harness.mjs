// Node harness for parity_check.py: runs cmd10/cmd11/cmd12 cases against
// the built wasm and writes {results, latencies_ms} JSON.
// Usage: node parity_harness.mjs <wasm> <cases.json> <out.json>
import { readFileSync, writeFileSync } from 'node:fs';
const [wasmPath, casesPath, outPath] = process.argv.slice(2);
const cases = JSON.parse(readFileSync(casesPath, 'utf8'));
const bytes = readFileSync(wasmPath);
const { instance } = await WebAssembly.instantiate(bytes, {});
const ex = instance.exports;
const mem = ex.memory;
function callJson(cmd, vals) {
  new Float64Array(mem.buffer, ex.wasm_in_buf_ptr(), vals.length).set(vals);
  const t0 = performance.now();
  const rc = ex.wasm_dispatch(cmd, vals.length * 8);
  const ms = performance.now() - t0;
  const len = ex.wasm_out_buf_len();
  const txt = new TextDecoder().decode(new Uint8Array(mem.buffer, ex.wasm_out_buf_ptr(), len));
  if (rc !== 0) throw new Error(`cmd${cmd} rc=${rc}`);
  return { obj: JSON.parse(txt), ms };
}
const spec = (v) => (v === null || v === undefined ? NaN : v);
const results = { solves: {}, sweeps: {}, balance: {} };
const latencies = [];
for (const c of cases.solves) {
  const vals = [...c.inputs, c.mode === 'design_spec' ? 1 : 0,
    spec(c.specs[0]), spec(c.specs[1]), spec(c.specs[2]), 1];
  const { obj, ms } = callJson(10, vals);
  results.solves[c.name] = obj;
  latencies.push(ms);
}
// Latency distribution: repeat the base solve.
const base = cases.solves[0];
const baseVals = [...base.inputs, 0, NaN, NaN, NaN, 1];
const solveLat = [];
for (let i = 0; i < 50; i++) solveLat.push(callJson(10, baseVals).ms);
for (const c of cases.sweeps) {
  const vals = [c.nx, c.ny, c.ax, c.ay, ...c.inputs,
    c.mode === 'design_spec' ? 1 : 0, spec(c.specs[0]), spec(c.specs[1]), spec(c.specs[2]),
    c.x_min, c.x_max, c.y_min, c.y_max];
  const { obj, ms } = callJson(11, vals);
  results.sweeps[c.name] = obj;
  latencies.push(ms);
}
for (const c of cases.balance) {
  const { obj } = callJson(12, c.inputs);
  results.balance[c.name] = obj;
}
writeFileSync(outPath, JSON.stringify({ results, solve_latencies_ms: solveLat, wasm_bytes: bytes.length }));
console.log(`harness ok: ${cases.solves.length} solves, ${cases.sweeps.length} sweeps, wasm ${bytes.length} bytes`);

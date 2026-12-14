// Turn 29 per-point timing probe: cmd3 per cmd6 grid point (same solve_plant, n_t401/r_t402 varied), flushed per point, capped.
import { readFileSync } from 'node:fs';
const wasmPath = process.argv[2];
const capS = parseFloat(process.argv[3] || '60');
const bytes = readFileSync(wasmPath);
const { instance } = await WebAssembly.instantiate(bytes, {});
const ex = instance.exports; const mem = ex.memory;
function writeIn(vals) { const f = new Float64Array(mem.buffer, ex.wasm_in_buf_ptr(), vals.length); f.set(vals); }
function readOut(n) { return Array.from(new Float64Array(mem.buffer, ex.wasm_out_buf_ptr(), n)); }
const base = [38000, 0.703, 22000, 12000, 7150, 270, 0.036, 1.45, 12, 2.0, 30, 1.45];
writeIn(base); ex.wasm_dispatch(3, 96);
const n401 = Array.from({ length: 15 }, (_, i) => 6 + 2 * i);
const r402 = Array.from({ length: 15 }, (_, i) => +(0.6 + 0.2 * i).toFixed(2));
const t0 = performance.now(); let done = 0, conv = 0; const slow = [];
for (let i = 0; i < 15; i++) for (let j = 0; j < 15; j++) {
  const elapsed = (performance.now() - t0) / 1000;
  if (elapsed > capS) { process.stdout.write(JSON.stringify({ probe: 'cap', done, elapsed_s: +elapsed.toFixed(2) }) + '\n'); process.exit(0); }
  const inp = [...base]; inp[8] = n401[i]; inp[11] = r402[j];
  writeIn(inp); const s = performance.now(); const rc = ex.wasm_dispatch(3, 96); const dt = performance.now() - s;
  const out = readOut(3); done++; if (rc === 0) conv++;
  if (dt > 500) slow.push({ n_t401: n401[i], r_t402: r402[j], ms: +dt.toFixed(1), rc, resid_t402: out[2] });
  process.stdout.write(JSON.stringify({ pt: done, n_t401: n401[i], r_t402: r402[j], ms: +dt.toFixed(1), rc, resid_t401: out[1], resid_t402: out[2] }) + '\n');
}
process.stdout.write(JSON.stringify({ probe: 'complete', done, conv, elapsed_s: +((performance.now() - t0) / 1000).toFixed(2), slow }) + '\n');

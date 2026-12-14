// Node benchmark harness (turn 12, extended turn 22): cmd 6 15x15 sweep first, then cmd 3 1000-jump stress.
// Turn 22 extension: per-jump latency/residual/failing-vector capture, streamed to a JSONL file (argv[3])
// so a segment-budget stop preserves partial results; cmd 6 per-point residuals and failing points recorded.
// Usage: node bench_node.mjs <path-to-wasm> [stream.jsonl]
import { readFileSync, createWriteStream } from 'node:fs';
const wasmPath = process.argv[2];
const streamPath = process.argv[3] || null;
const stream = streamPath ? createWriteStream(streamPath, { flags: 'w' }) : null;
const emit = (obj) => { if (stream) stream.write(JSON.stringify(obj) + '\n'); };
const bytes = readFileSync(wasmPath);
const { instance } = await WebAssembly.instantiate(bytes, {});
const ex = instance.exports;
const mem = ex.memory;
const pages = () => mem.buffer.byteLength / 65536;
function writeIn(vals) { const f = new Float64Array(mem.buffer, ex.wasm_in_buf_ptr(), vals.length); f.set(vals); }
function readOut(n) { return Array.from(new Float64Array(mem.buffer, ex.wasm_out_buf_ptr(), n)); }
function pct(sorted, q) { return sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))]; }
function stats(lat) { const s = [...lat].sort((a, b) => a - b); return { p50_ms: +pct(s, 0.50).toFixed(3), p95_ms: +pct(s, 0.95).toFixed(3), p99_ms: +pct(s, 0.99).toFixed(3), max_ms: +s[s.length - 1].toFixed(3), mean_ms: +(lat.reduce((a, b) => a + b, 0) / lat.length).toFixed(3) }; }
let seed = 123456789;
const rnd = () => (seed = (1103515245 * seed + 12345) % 2147483648) / 2147483648;
const pick = (arr) => arr[Math.floor(rnd() * arr.length)];
const base = [38000, 0.703, 22000, 12000, 7150, 270, 0.036, 1.45, 12, 2.0, 30, 1.45];
const pages0 = pages();
writeIn(base); ex.wasm_dispatch(3, 96);
// cmd 6 first (turn 22 reordering so the sweep result is secured before the long jump segment)
const n401 = Array.from({ length: 15 }, (_, i) => 6 + 2 * i);
const r402 = Array.from({ length: 15 }, (_, i) => +(0.6 + 0.2 * i).toFixed(2));
writeIn([15, 15, ...n401, ...r402]);
const s6 = performance.now();
const rc6 = ex.wasm_dispatch(6, (2 + 30) * 8);
const ms6 = performance.now() - s6;
const out6 = readOut(2 + 225 * 6);
let conv6 = 0, maxR401_6 = 0, maxR402_6 = 0; const fail6 = [];
for (let j = 0; j < 225; j++) {
  const st = out6[2 + 6 * j], r1 = out6[2 + 6 * j + 1], r2 = out6[2 + 6 * j + 2];
  if (r1 > maxR401_6) maxR401_6 = r1; if (r2 > maxR402_6) maxR402_6 = r2;
  if (st === 1.0) conv6++; else fail6.push({ n_t401: n401[Math.floor(j / 15)], r_t402: r402[j % 15], resid_t401: r1, resid_t402: r2 });
}
const pagesAfter6 = pages();
emit({ phase: 'cmd6', rc: rc6, converged: conv6, points: 225, latency_ms: +ms6.toFixed(2), max_resid_t401: maxR401_6, max_resid_t402: maxR402_6, failures: fail6, pages_after: pagesAfter6 });
console.log(`cmd6 done rc=${rc6} converged=${conv6}/225 latency_ms=${ms6.toFixed(1)} max_resid=${maxR401_6}/${maxR402_6} pages=${pagesAfter6}`);
// cmd 3: 1000 jumps
const lat = []; let ok = 0, nonconv = 0, err = 0, maxR401 = 0, maxR402 = 0; const failures = [];
const t0 = performance.now();
for (let i = 0; i < 1000; i++) {
  const inp = [...base];
  inp[8] = pick([8, 12, 16, 20]); inp[9] = pick([2.0, 2.5, 3.0]);
  inp[10] = pick([30, 40, 50]); inp[11] = pick([1.45, 1.8, 2.2]);
  inp[5] = pick([250, 270, 285]);
  writeIn(inp);
  const s = performance.now();
  const rc = ex.wasm_dispatch(3, 96);
  const dt = performance.now() - s; lat.push(dt);
  const out = readOut(3); const r1 = out[1], r2 = out[2];
  if (r1 > maxR401) maxR401 = r1; if (r2 > maxR402) maxR402 = r2;
  if (rc === 0) ok++; else if (rc === -4) { nonconv++; failures.push({ i, input: inp, resid_t401: r1, resid_t402: r2, latency_ms: +dt.toFixed(2) }); } else err++;
  emit({ phase: 'jump', i, rc, latency_ms: +dt.toFixed(3), resid_t401: r1, resid_t402: r2, input: inp });
  if ((i + 1) % 200 === 0) console.log(`progress jumps=${i + 1} elapsed_s=${((performance.now() - t0) / 1000).toFixed(1)} ok=${ok} nonconv=${nonconv} err=${err} pages=${pages()}`);
}
const pagesAfterJumps = pages();
console.log(JSON.stringify({
  wasm_bytes: bytes.length,
  cmd3_jumps: { n: 1000, converged: ok, nonconverged: nonconv, errors: err, ...stats(lat), total_s: +((performance.now() - t0) / 1000).toFixed(2), max_resid_t401: maxR401, max_resid_t402: maxR402, failures },
  cmd6_sweep: { k1: 15, k2: 15, points: 225, rc: rc6, converged_points: conv6, latency_ms: +ms6.toFixed(2), per_point_ms: +(ms6 / 225).toFixed(3), max_resid_t401: maxR401_6, max_resid_t402: maxR402_6, failures: fail6 },
  memory_pages: { before: pages0, after_cmd6: pagesAfter6, after_cmd3: pagesAfterJumps, constant: pages0 === pagesAfter6 && pagesAfter6 === pagesAfterJumps },
}, null, 1));
if (stream) stream.end();

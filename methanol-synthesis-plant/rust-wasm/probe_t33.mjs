// Turn 33 cmd3 probe: same RNG/grid as bench_node.mjs cmd3, synchronous writeSync per jump, capped.
import { readFileSync, openSync, writeSync, closeSync } from 'node:fs';
const wasmPath = process.argv[2];
const outPath = process.argv[3];
const capS = parseFloat(process.argv[4] || '120');
const fd = openSync(outPath, 'w');
const emit = (o) => writeSync(fd, JSON.stringify(o) + '\n');
const bytes = readFileSync(wasmPath);
const { instance } = await WebAssembly.instantiate(bytes, {});
const ex = instance.exports; const mem = ex.memory;
const pages = () => mem.buffer.byteLength / 65536;
function writeIn(v) { const f = new Float64Array(mem.buffer, ex.wasm_in_buf_ptr(), v.length); f.set(v); }
function readOut(n) { return Array.from(new Float64Array(mem.buffer, ex.wasm_out_buf_ptr(), n)); }
let seed = 123456789;
const rnd = () => (seed = (1103515245 * seed + 12345) % 2147483648) / 2147483648;
const pick = (a) => a[Math.floor(rnd() * a.length)];
const base = [38000, 0.703, 22000, 12000, 7150, 270, 0.036, 1.45, 12, 2.0, 30, 1.45];
writeIn(base); ex.wasm_dispatch(3, 96);
const t0 = performance.now(); let ok = 0, nonconv = 0, err = 0, done = 0;
for (let i = 0; i < 1000; i++) {
  const elapsed = (performance.now() - t0) / 1000;
  if (elapsed > capS) { emit({ phase: 'cap', done, ok, nonconv, err, elapsed_s: +elapsed.toFixed(2) }); break; }
  const inp = [...base];
  inp[8] = pick([8, 12, 16, 20]); inp[9] = pick([2.0, 2.5, 3.0]);
  inp[10] = pick([30, 40, 50]); inp[11] = pick([1.45, 1.8, 2.2]);
  inp[5] = pick([250, 270, 285]);
  writeIn(inp); const s = performance.now(); const rc = ex.wasm_dispatch(3, 96); const dt = performance.now() - s;
  const out = readOut(3); done++;
  if (rc === 0) ok++; else if (rc === -4) nonconv++; else err++;
  emit({ phase: 'jump', i, rc, latency_ms: +dt.toFixed(3), resid_t401: out[1], resid_t402: out[2], tsyn: inp[5], n401: inp[8], r401: inp[9], n402: inp[10], r402: inp[11] });
  if (done % 100 === 0) process.stdout.write(`progress jumps=${done} elapsed_s=${elapsed.toFixed(1)} ok=${ok} nonconv=${nonconv} err=${err} pages=${pages()}\n`);
}
emit({ phase: 'done', done, ok, nonconv, err, elapsed_s: +((performance.now() - t0) / 1000).toFixed(2), pages: pages() });
closeSync(fd);
process.stdout.write(`probe done=${done} ok=${ok} nonconv=${nonconv} err=${err}\n`);

// W9 Track A smoke: static-serve eo_sim/, fetch the wired shell +
// solver modules + wasm, assert freeze hooks and solver behaviour.
// Usage (from eo_sim/workbench): node scripts/smoke_w9_track_a.mjs --port 4181
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";

const args = process.argv.slice(2);
const portIdx = args.indexOf("--port");
const port = portIdx >= 0 ? Number(args[portIdx + 1]) : 4181;

// eo_sim/ is two levels up from workbench/scripts/.
const root = fileURLToPath(new URL("../../", import.meta.url));
const MIME = {
  ".html": "text/html", ".js": "text/javascript", ".mjs": "text/javascript",
  ".css": "text/css", ".wasm": "application/wasm", ".json": "application/json"
};

const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url, "http://127.0.0.1");
    const rel = normalize(decodeURIComponent(url.pathname)).replace(/^(\.\.[/\\])+/, "");
    const file = join(root, rel);
    if (!file.startsWith(root)) { res.writeHead(403); res.end(); return; }
    const body = await readFile(file);
    res.writeHead(200, { "content-type": MIME[extname(file)] || "application/octet-stream" });
    res.end(body);
  } catch (_) {
    res.writeHead(404); res.end("not found");
  }
});

const checks = {};
let failures = 0;
function check(name, ok) {
  checks[name] = !!ok;
  if (!ok) failures++;
}

await new Promise(resolve => server.listen(port, "127.0.0.1", resolve));
try {
  const base = `http://127.0.0.1:${port}`;
  const [indexRes, adapterRes, workerRes, wasmRes] = await Promise.all([
    fetch(`${base}/workbench/index.html`),
    fetch(`${base}/workbench/solver-adapter.js`),
    fetch(`${base}/workbench/solver-worker.js`),
    fetch(`${base}/web/eo_core.wasm`)
  ]);
  check("index200", indexRes.status === 200);
  check("adapter200", adapterRes.status === 200);
  check("worker200", workerRes.status === 200);
  check("wasm200", wasmRes.status === 200);

  const index = await indexRes.text();
  const adapter = await adapterRes.text();
  const worker = await workerRes.text();
  const wasm = new Uint8Array(await wasmRes.arrayBuffer());

  check("btnCaseLabel", index.includes('id="btn-case-label"'));
  check("pfdMiniDock", index.includes('id="pfd-mini-dock"'));
  check("statusPill", index.includes('id="status-pill"'));
  const sidCount = (index.match(/data-sid=/g) || []).length;
  check("streamHits46", sidCount >= 46);
  check("dataBindR403", index.includes('data-bind="R403-temp"'));
  check("solverDelegate", index.includes("window.W9Solver?.evalVar"));
  check("rangeDelegate", index.includes("window.W9Solver?.rangeFor"));
  check("divergedPill", index.includes("SOL / Solver Diverged"));
  check("bridgeReady", index.includes("__W9_BRIDGE_READY"));
  const order = ["./data/cases-v4.js", "./data/textbook-v4.js",
                 "./solver-adapter.js", "./drawer-v4.js"]
    .map(s => index.indexOf(s));
  check("moduleOrder", order.every(i => i >= 0) &&
        order[0] < order[1] && order[1] < order[2] && order[2] < order[3]);
  check("adapterExportsW9Solver", adapter.includes("window.W9Solver"));
  check("workerProtocol", worker.includes("eo_core.wasm") &&
        worker.includes("set_pinned_value"));
  check("wasmMagic", wasm.length > 4 &&
        wasm[0] === 0x00 && wasm[1] === 0x61 && wasm[2] === 0x73 && wasm[3] === 0x6d);

  // Behavioural checks through the real module graph (Node import:
  // window/Worker are guarded, sync path must work headless).
  const mod = await import(new URL("../solver-adapter.js", import.meta.url));
  const s101 = { id: "S1-01", x: { key: "T_R403", min: 220, max: 280, base: 250 },
                 y: null, slice: null, colAxis: null, rowAxis: null };
  const margin = mod.evalVar({ id: "margin" }, 250, null, null, null, null, s101);
  check("evalMarginFinite", Number.isFinite(margin) && margin > 300 && margin < 600);
  const hotspot = mod.evalVar({ id: "hotspot" }, 250, null, null, null, null, s101);
  check("evalHotspotFinite", Number.isFinite(hotspot) && hotspot > 240 && hotspot < 285);
  const range = mod.rangeFor({ id: "margin", yMin: 390, yMax: 465 }, s101);
  check("rangeFinite", Array.isArray(range) && range[0] < range[1] &&
        range[0] <= margin && margin <= range[1]);
  const s504 = { id: "S5-04",
                 x: { key: "tray_k", min: 1, max: 60, base: 42 },
                 y: { key: "DF", min: 0.70, max: 0.86, base: 0.80 },
                 slice: null,
                 colAxis: { key: "P_col", stops: [1.1, 1.5, 2.2], activeIdx: 1 },
                 rowAxis: { key: "feedWater", stops: [18, 22, 25], activeIdx: 0 } };
  const floodMasked = mod.evalVar({ id: "flood" }, 42, 0.82, null, 1.5, 18, s504);
  check("s504FloodNaNMask", Number.isNaN(floodMasked));
  const p103 = mod.paramsFor({ id: "S1-03", x: { key: "x_target" } },
                             99.88, null, null, null, null);
  check("s103MapToPlant", Number.isFinite(p103.RR) && p103.x_target === 99.88);
  const pins = mod.pinsFor({ T_R403: 250, phi: 3.5 }, { id: "S1-01" });
  check("pinsFor", pins.some(([id, v]) => id === "s20.T" && Math.abs(v - 523.15) < 1e-9) &&
        pins.some(([id, v]) => id === "phi" && Math.abs(v - 0.035) < 1e-12));
  check("unitOutlet31", Object.keys(mod.UNIT_OUTLET_STREAM).length === 31);

  console.log(JSON.stringify({
    ok: failures === 0, port, sidCount, margin, hotspot, range,
    wasmBytes: wasm.length, checks
  }));
} catch (err) {
  failures++;
  console.log(JSON.stringify({ ok: false, error: String(err && err.message || err), checks }));
} finally {
  server.close();
}
process.exit(failures === 0 ? 0 : 1);

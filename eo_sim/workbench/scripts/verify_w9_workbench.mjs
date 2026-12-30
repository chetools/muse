// W9 QA gate: Playwright (python, uv cache) at 1440x860, handoff §4.
// Usage: node scripts/verify_w9_workbench.mjs --port 4185 --proof-out /tmp/x.png
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { readFile, writeFile, mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const args = process.argv.slice(2);
const arg = (k, d) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : d; };
const port = Number(arg("--port", "4185"));
const proofOut = arg("--proof-out", "/tmp/workbench_w9_wire_proof_20261228_r1.png");
const here = path.dirname(fileURLToPath(import.meta.url));
const eoRoot = path.resolve(here, "..", ".."); // eo_sim/
const MIME = { ".html": "text/html", ".js": "text/javascript", ".mjs": "text/javascript",
  ".json": "application/json", ".css": "text/css", ".wasm": "application/wasm", ".png": "image/png" };
const server = createServer(async (req, res) => {
  try {
    let p = decodeURIComponent(new URL(req.url, "http://x").pathname);
    if (p.endsWith("/")) p += "index.html";
    const file = path.join(eoRoot, p);
    if (!file.startsWith(eoRoot)) { res.writeHead(403); return res.end(); }
    const data = await readFile(file);
    res.writeHead(200, { "content-type": MIME[path.extname(file)] || "application/octet-stream" });
    res.end(data);
  } catch { res.writeHead(404); res.end("nf"); }
});
await new Promise(r => server.listen(port, "127.0.0.1", r));

const py = String.raw`
import json, os, sys, time
os.environ.pop("DISPLAY", None); os.environ.pop("WAYLAND_DISPLAY", None)
from playwright.sync_api import sync_playwright
from PIL import Image, ImageDraw
port, proof = sys.argv[1], sys.argv[2]
url = f"http://127.0.0.1:{port}/workbench/?skip_intro=1"
out = {"checks": {}, "console_errors": [], "page_errors": []}
shots = []
with sync_playwright() as pw:
    b = pw.chromium.launch(args=["--no-sandbox"])
    pg = b.new_page(viewport={"width":1440,"height":860})
    pg.on("console", lambda m: out["console_errors"].append(m.text[:200]) if m.type=="error" else None)
    pg.on("pageerror", lambda e: out["page_errors"].append(str(e)[:200]))
    pg.goto(url, wait_until="networkidle", timeout=60000)
    pg.wait_for_function("window.__W9_READY===true && window.W9_CASES && window.W9_CASES.length===20", timeout=60000)
    pg.wait_for_timeout(800)
    base = pg.evaluate("""async () => {
      const lr = window.W9Solver.lastResult, br = window.W9Bridge;
      const kpiIds = Object.keys(lr.kpis);
      const bytes = await (await fetch('../web/eo_core.wasm')).arrayBuffer();
      const {instance} = await WebAssembly.instantiate(bytes, {});
      const ex = instance.exports;
      const call = (req) => { const p=new TextEncoder().encode(JSON.stringify(req));
        new Uint8Array(ex.memory.buffer, ex.eo_in_buf_ptr(), p.length).set(p);
        ex.eo_dispatch(p.length);
        return JSON.parse(new TextDecoder().decode(new Uint8Array(ex.memory.buffer, ex.eo_out_buf_ptr(), ex.eo_out_buf_len()))); };
      call({cmd:'reset_base'});
      let st = call({cmd:'set_pinned_value', var_id:'s20.T', value:523.15});
      if (!st.streams) st = call({cmd:'get_state'});
      const ref = {}; for (const sid of ['s20','s26','s43']) { const s=st.streams.find(x=>x.id===sid);
        ref[sid]={tempC:s.T-273.15, pressureBar:s.P/100, F:s.F}; }
      const ui = {}; for (const id of kpiIds) ui[id]=br.evalVar(br.getVar(id));
      return {caseId: br.getCase().id, x: br.getState().xVal, converged: lr.converged,
        residual: lr.residualNorm, dof: lr.dof, kpis: lr.kpis, ui,
        nUnits: Object.keys(lr.units).length, nStreams: Object.keys(lr.streams).length,
        streams: {s20: lr.streams.s20, s26: lr.streams.s26, s43: lr.streams.s43}, ref,
        compSum: Object.values(lr.streams.s20.composition).reduce((a,v)=>a+v,0),
        status: document.getElementById('status-text').textContent};
    }""")
    out["base"] = base
    kpi_ok = len(base["kpis"])==10 and all(isinstance(v,(int,float)) for v in base["kpis"].values())
    ui_ok = all(abs(base["ui"][k]-base["kpis"][k])<1e-6 for k in base["kpis"])
    ref_ok = all(abs(base["streams"][s]["tempC"]-base["ref"][s]["tempC"])<0.6 and
                 abs(base["streams"][s]["pressureBar"]-base["ref"][s]["pressureBar"])<0.6 and
                 abs(base["streams"][s]["molarFlowKmolHr"]-base["ref"][s]["F"])<1.0
                 for s in ["s20","s26","s43"])
    out["checks"]["base_parity"] = bool(base["caseId"]=="S1-01" and base["converged"] and kpi_ok and ui_ok and ref_ok
        and base["nUnits"]==31 and base["nStreams"]==46 and abs(base["compSum"]-1)<1e-3)
    shots.append(("S1-01 base", pg.screenshot()))
    widths, passed, labels = [], 0, []
    for i in range(20):
        info = pg.evaluate("""() => { const el=document.getElementById('btn-case-label');
          return {id: window.W9Bridge.getCase().id, w: el.offsetWidth,
                  sw: el.scrollWidth, cw: el.clientWidth, label: el.textContent}; }""")
        widths.append(info["w"]); labels.append(info["label"])
        if info["w"]==216 and info["sw"]<=info["cw"]+1: passed += 1
        if i in (0, 7, 13, 19): shots.append((info["id"], pg.screenshot()))
        if i < 19:
            pg.click("#btn-next-case"); pg.wait_for_timeout(450)
    out["cases"] = {"passed": passed, "widths": widths, "jitter": max(widths)-min(widths), "labels": labels}
    out["checks"]["cases_20"] = passed==20 and out["cases"]["jitter"]==0
    pg.click("#btn-next-case"); pg.wait_for_timeout(600)
    scrub = pg.evaluate("""() => { const s=document.getElementById('x-slider'); const times=[];
      for (const v of [230,240,250,260,270,260,250]) { const t0=performance.now();
        s.value=v; s.dispatchEvent(new Event('input',{bubbles:true}));
        times.push(performance.now()-t0); }
      times.sort((a,b)=>a-b);
      return {median: times[3], max: times[times.length-1], times}; }""")
    out["scrub_ms"] = scrub
    out["checks"]["scrub"] = scrub["median"] < 16
    pg.wait_for_timeout(800)
    insp = pg.evaluate("""async () => { const br=window.W9Bridge; const res={};
      for (const uid of ['R-401','R-403','T-402']) { br.jumpToUnit(uid);
        res[uid]=document.getElementById('insp-unit-name').textContent; }
      for (const sid of ['s06','s26','s43']) { br.jumpToStream(sid);
        res[sid]=document.getElementById('insp-unit-name').textContent + ' | ' +
                 document.getElementById('insp-unit-metric').textContent; }
      return res; }""")
    pg.keyboard.press("Control+k"); pg.wait_for_timeout(400)
    picker = pg.evaluate("""() => ({open: document.getElementById('pfd-picker-backdrop').classList.contains('open'),
      count: document.getElementById('pfd-picker-count').textContent})""")
    pg.keyboard.press("Escape"); pg.wait_for_timeout(200)
    out["inspector"] = insp; out["picker"] = picker
    out["checks"]["inspector"] = bool(picker["open"] and "77" in picker["count"]
        and all("°C" in insp[s] for s in ["s06","s26","s43"]))
    pg.evaluate("window.W9Bridge.selectCase(0)"); pg.wait_for_timeout(500)
    pg.click("#btn-breakpoint"); pg.wait_for_timeout(600)
    bp = pg.evaluate("""() => ({x: window.W9Bridge.getState().xVal,
      tab: window.W9Bridge.getState().guideTab,
      body: document.getElementById('guide-body').textContent.slice(0,400)})""")
    tabs = {}
    for tab in ["guide","breakpoints","metrics","model"]:
        pg.evaluate(f"window.W9Bridge.setGuideTab('{tab}')"); pg.wait_for_timeout(250)
        tabs[tab] = pg.evaluate("document.getElementById('guide-body').textContent.length")
    shots.append(("drawer metrics", pg.screenshot()))
    out["breakpoint"] = bp; out["drawer_tab_chars"] = tabs
    out["checks"]["breakpoint_drawer"] = bool(abs(bp["x"]-260)<0.01 and bp["tab"]=="breakpoints"
        and all(v>300 for v in tabs.values())
        and "Container-Aware" not in bp["body"])
    pg.evaluate("window.W9Bridge.closeDrawers()"); pg.wait_for_timeout(300)
    freeze = pg.evaluate("""() => { const dock=document.getElementById('pfd-mini-dock');
      const r=dock.getBoundingClientRect(); const cs=getComputedStyle(dock);
      return {dockH: r.height, dockTop: cs.top,
        units: document.querySelectorAll('#pfd-svg-stacked .pfd-unit[data-unit]').length,
        streams: new Set([...document.querySelectorAll('#pfd-svg-stacked .pfd-stream-hit')].map(e=>e.dataset.sid)).size,
        kpiChips: document.querySelectorAll('#kpi-ribbon .kpi-chip').length,
        overflowX: document.documentElement.scrollWidth - innerWidth,
        dataBind: document.querySelectorAll('[data-bind]').length}; }""")
    pg.evaluate("""() => { document.querySelector('[data-layout=\"pfd\"]').click(); }""")
    pg.wait_for_timeout(700); shots.append(("focus PFD", pg.screenshot()))
    out["freeze"] = freeze
    out["checks"]["ui_freeze"] = bool(abs(freeze["dockH"]-142)<2 and freeze["units"]>=31
        and freeze["streams"]==46 and freeze["kpiChips"]==10 and freeze["overflowX"]<=1)
    b.close()
out["checks"]["console"] = len(out["console_errors"])==0 and len(out["page_errors"])==0
import io
imgs=[]
for name, data in shots[:8]:
    im=Image.open(io.BytesIO(data)).convert("RGB"); im.thumbnail((720,430)); imgs.append((name,im))
cols=2; rows=(len(imgs)+1)//2; W=cols*730+10; H=rows*460+10
sheet=Image.new("RGB",(W,H),"white"); d=ImageDraw.Draw(sheet)
for i,(name,im) in enumerate(imgs):
    x=10+(i%cols)*730; y=10+(i//cols)*460
    sheet.paste(im,(x,y+18)); d.text((x+4,y+2),name,fill="black")
sheet.save(proof)
out["proof"] = proof; out["proof_bytes"] = os.path.getsize(proof)
out["ok"] = all(out["checks"].values())
print(json.dumps(out))
`;

const dir = await mkdtemp(path.join(tmpdir(), "w9gate-"));
const pyFile = path.join(dir, "gate.py");
await writeFile(pyFile, py);
const env = { ...process.env, PATH: `${process.env.HOME}/.local/bin:${process.env.PATH}` };
delete env.DISPLAY; delete env.WAYLAND_DISPLAY;
const child = spawn("uv", ["run", "--no-project", "--offline", "--with", "playwright",
  "--with", "pillow", "python", pyFile, String(port), proofOut],
  { env, stdio: ["ignore", "pipe", "pipe"] });
let stdout = "", stderr = "";
child.stdout.on("data", d => stdout += d);
child.stderr.on("data", d => stderr += d);
const code = await new Promise(r => child.on("close", r));
server.close();
if (code !== 0) { console.error(stderr.slice(-3000)); console.log(JSON.stringify({ ok: false, gate_exit: code })); process.exit(1); }
const line = stdout.trim().split("\n").pop();
console.log(line);
try { process.exit(JSON.parse(line).ok ? 0 : 2); } catch { process.exit(1); }

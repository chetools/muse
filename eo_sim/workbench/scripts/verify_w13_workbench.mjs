// W13 ergonomics gate: Playwright (python, uv cache) at 1440x860,
// mirroring verify_w12_workbench.mjs conventions (node wrapper serves
// eo_sim/ itself, embedded python drives Chromium; DISPLAY unset).
// Usage: node scripts/verify_w13_workbench.mjs --port 4173
// Exit 0 only if every named check passes; prints PASS/FAIL + JSON.
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { readFile, writeFile, mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const args = process.argv.slice(2);
const arg = (k, d) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : d; };
const port = Number(arg("--port", "4173"));
const proofOut = arg("--proof-out", "/tmp/workbench_w13_proof.png");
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
import json, os, re, sys
os.environ.pop("DISPLAY", None); os.environ.pop("WAYLAND_DISPLAY", None)
from playwright.sync_api import sync_playwright
from PIL import Image, ImageDraw
port, proof = sys.argv[1], sys.argv[2]
base_url = "http://127.0.0.1:" + port + "/workbench/"
out = {"checks": {}, "details": {}, "console_errors": [], "page_errors": []}
shots = []

def check(name, ok, detail=None):
    out["checks"][name] = bool(ok)
    if detail is not None:
        out["details"][name] = detail
    print(("PASS " if ok else "FAIL ") + name, flush=True)

KPI_HIDDEN = "document.getElementById('w12-kpi-card').hidden"
def mouseover_chip(pg, var):
    pg.evaluate("""(v) => { const e = document.querySelector(
      '#kpi-ribbon .kpi-chip[data-var-id="' + v + '"]');
      e.dispatchEvent(new MouseEvent('mouseover', {bubbles: true})); }""", var)

with sync_playwright() as pw:
    b = pw.chromium.launch(args=["--no-sandbox"])
    ctx = b.new_context(viewport={"width": 1440, "height": 860},
                        permissions=["clipboard-read", "clipboard-write"])
    pg = ctx.new_page()
    pg.on("console", lambda m: out["console_errors"].append(m.text[:200])
          if m.type == "error" else None)
    pg.on("pageerror", lambda e: out["page_errors"].append(str(e)[:200]))
    pg.goto(base_url + "?tour=off", wait_until="networkidle", timeout=60000)
    pg.wait_for_function(
        "window.__W9_READY===true && window.__W12_READY===true && window.W12"
        " && window.W9_CASES && window.W9_CASES.length===20", timeout=60000)
    pg.wait_for_timeout(1000)

    # ---- tour_20_cases_ok ----
    try:
        btn0 = pg.evaluate("""() => { const e = document.getElementById('btn-tour');
          const cs = getComputedStyle(e);
          return {text: e.textContent.trim(), bg: cs.backgroundColor,
                  color: cs.color}; }""")
        pg.click("#btn-open-playbook"); pg.wait_for_timeout(600)
        pg.wait_for_function(
            "[...document.querySelectorAll('.w13-case-tour-btn')]"
            ".filter(e => /Start Tour \\(\\d+ steps\\)/.test(e.textContent))"
            ".length === 20", timeout=8000)
        labels = pg.evaluate(
            "() => [...document.querySelectorAll('.w13-case-tour-btn')]"
            ".map(e => e.textContent.trim())")
        target_id = pg.evaluate("() => window.W9_CASES[2].id")
        pg.locator(".w13-case-tour-btn").nth(2).click()
        pg.wait_for_function(
            "document.getElementById('w12-bubble').dataset.caseId === '"
            + target_id + "'"
            " && document.getElementById('w12-bubble').dataset.step === '1'"
            " && !document.getElementById('w12-bubble').hidden",
            timeout=8000)
        pg.wait_for_timeout(400)
        st = pg.evaluate("""() => ({caseId: window.W9Bridge.getCase().id,
          drawerOpen: document.getElementById('playbook-drawer')
            .classList.contains('open'),
          tourOpen: window.W12.state().tourOpen,
          tourStep: window.W12.state().tourStep,
          btnTour: document.getElementById('btn-tour').textContent.trim()})""")
        ok = (len(labels) == 20
              and all(re.fullmatch(r"Start Tour \(\d+ steps\)", x)
                      for x in labels)
              and btn0["text"] == "Start Tour"
              and btn0["bg"] not in ("rgba(0, 0, 0, 0)", "transparent")
              and st["caseId"] == target_id and not st["drawerOpen"]
              and st["tourOpen"] and st["tourStep"] == 0
              and re.fullmatch(r"Tour 1/\d+", st["btnTour"]) is not None)
        check("tour_20_cases_ok", ok,
              {"buttons": len(labels), "btn_closed": btn0,
               "target": target_id, "state": st})
        shots.append(("case tour step 1", pg.screenshot()))
    except Exception as e:
        check("tour_20_cases_ok", False, {"error": str(e)[:300]})

    # ---- exit_finish_ok ----
    try:
        geo = pg.evaluate("""() => { const r = (id) =>
            document.getElementById(id).getBoundingClientRect();
          const bub = document.getElementById('w12-bubble');
          return {exitH: r('w12-bubble-exit').height,
                  nextH: r('w12-bubble-next').height,
                  exitText: document.getElementById('w12-bubble-exit')
                    .textContent.trim(),
                  closeW: r('w12-bubble-close').width,
                  closeH: r('w12-bubble-close').height,
                  hint: (document.querySelector('.w12-bubble-hint') || {})
                    .textContent || "",
                  transition: getComputedStyle(bub).transitionDuration}; }""")
        pg.click("#w12-bubble-exit"); pg.wait_for_timeout(350)
        after_exit = pg.evaluate("""() => ({hidden:
            document.getElementById('w12-bubble').hidden,
          tourOpen: window.W12.state().tourOpen,
          btnTour: document.getElementById('btn-tour').textContent.trim()})""")
        pg.click("#btn-tour"); pg.wait_for_timeout(450)
        pg.evaluate("window.W12.setTourStep(99)"); pg.wait_for_timeout(450)
        fin = pg.evaluate("""() => { const n =
            document.getElementById('w12-bubble-next');
          return {text: n.textContent.trim(), disabled: n.disabled,
                  ind: document.getElementById('w12-bubble-ind')
                    .textContent.trim()}; }""")
        shots.append(("tour final Finish", pg.screenshot()))
        pg.click("#w12-bubble-next"); pg.wait_for_timeout(350)
        after_fin = pg.evaluate("""() => ({hidden:
            document.getElementById('w12-bubble').hidden,
          tourOpen: window.W12.state().tourOpen,
          btnTour: document.getElementById('btn-tour').textContent.trim()})""")
        ok = (abs(geo["exitH"] - geo["nextH"]) <= 2
              and geo["exitText"] == "Exit"
              and geo["closeW"] >= 28 and geo["closeH"] >= 28
              and "Esc" in geo["hint"] and "0.15s" in geo["transition"]
              and after_exit["hidden"] and not after_exit["tourOpen"]
              and after_exit["btnTour"] == "Start Tour"
              and "Finish" in fin["text"] and not fin["disabled"]
              and after_fin["hidden"] and not after_fin["tourOpen"]
              and after_fin["btnTour"] == "Start Tour")
        check("exit_finish_ok", ok,
              {"geo": geo, "after_exit": after_exit, "finish": fin,
               "after_finish": after_fin})
    except Exception as e:
        check("exit_finish_ok", False, {"error": str(e)[:300]})

    # ---- kpi_hover_480ms_ok ----
    try:
        pg.evaluate("window.W12.closeTour(); window.W12.closePopout();"
                    " window.W12.closeKpi()")
        pg.mouse.move(20, 20); pg.wait_for_timeout(300)
        pg.hover('#kpi-ribbon .kpi-chip[data-var-id="surge"]')
        pg.wait_for_timeout(200)
        hidden_200 = pg.evaluate("() => " + KPI_HIDDEN)
        pg.wait_for_timeout(450)
        shown = pg.evaluate("""() => { const e =
            document.getElementById('w12-kpi-card');
          return {hidden: e.hidden, kpi: e.dataset.kpi}; }""")
        # 220ms close grace: still visible at +100ms, gone by +450ms.
        pg.mouse.move(20, 20); pg.wait_for_timeout(100)
        grace_visible = not pg.evaluate("() => " + KPI_HIDDEN)
        pg.wait_for_timeout(400)
        grace_closed = pg.evaluate("() => " + KPI_HIDDEN)
        # Suppressed while tour open.
        pg.evaluate("window.W12.openTour()"); pg.wait_for_timeout(400)
        mouseover_chip(pg, "purge"); pg.wait_for_timeout(650)
        tour_suppressed = pg.evaluate("() => " + KPI_HIDDEN)
        pg.evaluate("window.W12.closeTour()"); pg.wait_for_timeout(300)
        # Suppressed while slider pointerdown (dragging).
        pg.evaluate("""() => document.getElementById('x-slider')
          .dispatchEvent(new PointerEvent('pointerdown', {bubbles: true}))""")
        mouseover_chip(pg, "flood"); pg.wait_for_timeout(650)
        drag_suppressed = pg.evaluate("() => " + KPI_HIDDEN)
        pg.evaluate("() => window.dispatchEvent("
                    "new PointerEvent('pointerup', {bubbles: true}))")
        # Suppressed while unit pop-out open.
        pg.evaluate("window.W12.openUnit('R-403')"); pg.wait_for_timeout(350)
        mouseover_chip(pg, "surge"); pg.wait_for_timeout(650)
        pop_suppressed = pg.evaluate("() => " + KPI_HIDDEN)
        pg.evaluate("window.W12.closePopout()"); pg.wait_for_timeout(250)
        ok = (hidden_200 and not shown["hidden"] and shown["kpi"] == "surge"
              and grace_visible and grace_closed and tour_suppressed
              and drag_suppressed and pop_suppressed)
        check("kpi_hover_480ms_ok", ok,
              {"hidden_200ms": hidden_200, "shown_650ms": shown,
               "grace_visible_100ms": grace_visible,
               "grace_closed_500ms": grace_closed,
               "tour_suppressed": tour_suppressed,
               "drag_suppressed": drag_suppressed,
               "popout_suppressed": pop_suppressed})
    except Exception as e:
        check("kpi_hover_480ms_ok", False, {"error": str(e)[:300]})

    # ---- unit_toggle_outside_ok ----
    try:
        pg.evaluate("window.W9Bridge.closeDrawers(); window.W12.closeTour();"
                    " window.W12.closePopout(); window.W12.closeKpi();"
                    " window.W9Bridge.selectCase(0)")
        pg.wait_for_timeout(700)
        pg.click('[data-pfd-view="secB"]', timeout=8000)
        pg.wait_for_timeout(600)
        pt = pg.evaluate("""() => {
          const els = [...document.querySelectorAll(
            '.pfd-unit[data-unit="R-403"]')]
            .filter(e => { const r = e.getBoundingClientRect();
                           return r.width > 4 && r.height > 4; });
          const fracs = [0.5, 0.35, 0.65, 0.2, 0.8, 0.12, 0.88];
          for (const pass of [0, 1]) {
            for (const e of els) {
              const r = e.getBoundingClientRect();
              for (const fx of fracs) for (const fy of fracs) {
                const x = r.left + r.width * fx;
                const y = r.top + r.height * fy;
                const hit = document.elementFromPoint(x, y);
                if (!hit || !hit.closest) continue;
                const u = hit.closest('.pfd-unit[data-unit]');
                if (pass === 0 && u && u.dataset.unit === 'R-403')
                  return {x: x, y: y};
                if (pass === 1 && hit.closest('.pfd-stream-hit'))
                  return {x: x, y: y};
              }
            }
          }
          return null; }""")
        if not pt:
            raise RuntimeError("no clickable point for R-403")
        pg.mouse.click(pt["x"], pt["y"]); pg.wait_for_timeout(450)
        opened = pg.evaluate("""() => { const el =
            document.getElementById('w12-popout');
          const act = [...document.querySelectorAll(
            '.pfd-unit.w12-unit-active[data-unit="R-403"]')];
          const btn = el.querySelector('[data-w12-close]');
          const br = btn ? btn.getBoundingClientRect() : {width: 0, height: 0};
          const unit = document.querySelector('.pfd-unit[data-unit="R-403"]');
          const chip = document.querySelector(
            '#kpi-ribbon .kpi-chip[data-var-id="surge"]');
          return {unit: el.dataset.unit, hidden: el.hidden,
                  active: act.length,
                  activeVisible: act.some(e => {
                    const r = e.getBoundingClientRect();
                    return r.width > 4 && r.height > 4; }),
                  closeW: br.width, closeH: br.height,
                  unitCursor: getComputedStyle(unit).cursor,
                  chipCursor: getComputedStyle(chip).cursor}; }""")
        shots.append(("R-403 popout active ring", pg.screenshot()))
        pg.mouse.click(pt["x"], pt["y"]); pg.wait_for_timeout(400)
        toggled = pg.evaluate("""() => ({hidden:
            document.getElementById('w12-popout').hidden,
          active: document.querySelectorAll('.pfd-unit.w12-unit-active')
            .length})""")
        pg.mouse.click(pt["x"], pt["y"]); pg.wait_for_timeout(450)
        reopened = not pg.evaluate(
            "() => document.getElementById('w12-popout').hidden")
        empty = pg.evaluate("""() => {
          const pane = document.getElementById('pfd-pane');
          const r = pane.getBoundingClientRect();
          for (let y = r.top + 12; y < r.bottom - 8; y += 18) {
            for (let x = r.left + 12; x < r.right - 8; x += 18) {
              const hit = document.elementFromPoint(x, y);
              if (!hit || !hit.closest) continue;
              if (!hit.closest('#pfd-pane')) continue;
              if (hit.closest('.pfd-unit, .pfd-stream-hit, button, input,'
                  + ' select, a, #w12-popout, #w12-kpi-card, #w12-bubble'))
                continue;
              return {x: x, y: y, tag: hit.tagName};
            }
          }
          return null; }""")
        if not empty:
            raise RuntimeError("no empty canvas point")
        pg.mouse.click(empty["x"], empty["y"]); pg.wait_for_timeout(400)
        outside_closed = pg.evaluate(
            "() => document.getElementById('w12-popout').hidden")
        # Pinned KPI re-click toggles closed (and stays closed on hover).
        pg.click('#kpi-ribbon .kpi-chip[data-var-id="surge"]')
        pg.wait_for_timeout(400)
        pinned = pg.evaluate("""() => ({hidden:
            document.getElementById('w12-kpi-card').hidden,
          pinned: window.W12.state().kpiPinned})""")
        pg.click('#kpi-ribbon .kpi-chip[data-var-id="surge"]')
        pg.wait_for_timeout(700)
        kpi_toggled = pg.evaluate("() => " + KPI_HIDDEN)
        ok = (opened["unit"] == "R-403" and not opened["hidden"]
              and opened["active"] >= 1 and opened["activeVisible"]
              and opened["closeW"] >= 28 and opened["closeH"] >= 28
              and opened["unitCursor"] == "pointer"
              and opened["chipCursor"] == "pointer"
              and toggled["hidden"] and toggled["active"] == 0
              and reopened and outside_closed
              and not pinned["hidden"] and pinned["pinned"]
              and kpi_toggled)
        check("unit_toggle_outside_ok", ok,
              {"opened": opened, "toggled": toggled, "reopened": reopened,
               "empty": empty, "outside_closed": outside_closed,
               "pinned": pinned, "kpi_toggled_closed": kpi_toggled})
    except Exception as e:
        check("unit_toggle_outside_ok", False, {"error": str(e)[:300]})

    b.close()

check("console_zero",
      len(out["console_errors"]) == 0 and len(out["page_errors"]) == 0,
      {"console_errors": len(out["console_errors"]),
       "page_errors": len(out["page_errors"])})

import io
imgs = []
for name, data in shots[:4]:
    im = Image.open(io.BytesIO(data)).convert("RGB")
    im.thumbnail((720, 430)); imgs.append((name, im))
cols = 2; rows = (len(imgs) + 1) // 2; W = cols * 730 + 10; H = rows * 460 + 10
sheet = Image.new("RGB", (W, H), "white"); d = ImageDraw.Draw(sheet)
for i, (name, im) in enumerate(imgs):
    x = 10 + (i % cols) * 730; y = 10 + (i // cols) * 460
    sheet.paste(im, (x, y + 18)); d.text((x + 4, y + 2), name, fill="black")
sheet.save(proof)
out["proof"] = proof; out["proof_bytes"] = os.path.getsize(proof)
passed = sum(1 for v in out["checks"].values() if v)
total = len(out["checks"])
out["passed"] = passed; out["total"] = total
out["ok"] = passed == total and total > 0
print(("PASS" if out["ok"] else "FAIL") + " verify_w13 "
      + str(passed) + "/" + str(total) + " checks; console_errors="
      + str(len(out["console_errors"])) + " page_errors="
      + str(len(out["page_errors"])))
print(json.dumps(out))
`;

const dir = await mkdtemp(path.join(tmpdir(), "w13gate-"));
const pyFile = path.join(dir, "gate.py");
await writeFile(pyFile, py);
const env = { ...process.env, PATH: `${process.env.HOME}/.local/bin:${process.env.PATH}` };
delete env.DISPLAY; delete env.WAYLAND_DISPLAY;
const child = spawn("uv", ["run", "--no-project", "--offline", "--with", "playwright",
  "--with", "pillow", "python", pyFile, String(port), proofOut],
  { env, stdio: ["ignore", "pipe", "pipe"] });
const killer = setTimeout(() => child.kill("SIGKILL"), 300000);
let stdout = "", stderr = "";
child.stdout.on("data", d => stdout += d);
child.stderr.on("data", d => stderr += d);
const code = await new Promise(r => child.on("close", r));
clearTimeout(killer);
server.close();
if (code !== 0) { console.error(stderr.slice(-3000)); console.log(JSON.stringify({ ok: false, gate_exit: code })); process.exit(1); }
const lines = stdout.trim().split("\n");
console.log(lines.join("\n"));
try { process.exit(JSON.parse(lines[lines.length - 1]).ok ? 0 : 2); } catch { process.exit(1); }

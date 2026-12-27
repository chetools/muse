#!/usr/bin/env node
// MSQ visual-geometry gate (red-first): PFD containment, dashed focus-frame
// containment, exclusion-aware overlap, minimum font size, clean runtime.
// The browser work is done by an embedded Python Playwright program (the
// same Playwright/Chromium stack as scripts/probe_slice2.py and
// probe_slice3.py); this .mjs is the executable gate entry point named in
// the brief. It resolves a local Python with Playwright installed, builds
// the shell harness on an ephemeral port, and propagates the exit code.
// Usage: node methanol-synthesis-quest/scripts/check_visual_geometry.mjs
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");

const PY = String.raw`
import functools, http.server, json, subprocess, sys, threading
from pathlib import Path
from playwright.sync_api import sync_playwright

REPO = Path(sys.argv[1])
HARNESS = REPO / "msq_harness_geometry.html"
subprocess.run([sys.executable, str(REPO / "methanol-synthesis-quest/scripts/build_shell_harness.py"), str(HARNESS)], check=True, capture_output=True, text=True)
handler = functools.partial(http.server.SimpleHTTPRequestHandler, directory=str(REPO))
srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), handler)
PORT = srv.server_address[1]
BASE = f"http://127.0.0.1:{PORT}"
threading.Thread(target=srv.serve_forever, daemon=True).start()

GEO_JS = r"""() => {
  const svg = document.querySelector('svg[data-testid="pfd-root"]');
  const stage = document.querySelector('[data-zone="pfd-stage"]');
  const out = { checked: 0, violations: [] };
  if (!svg || !stage) { out.violations.push({t:'missing', id:'pfd-root/pfd-stage'}); return out; }
  const R = (e) => { const r = e.getBoundingClientRect(); return {x:r.x, y:r.y, r:r.right, b:r.bottom, w:r.width, h:r.height}; };
  const faded = (e) => { let n = e; while (n && n !== svg) { if (n.classList && n.classList.contains('pfd-faded')) return true; n = n.parentNode; } return false; };
  const vis = (e) => { const r = e.getBoundingClientRect(); const cs = getComputedStyle(e); return r.width > 0 && r.height > 0 && cs.display !== 'none' && cs.visibility !== 'hidden'; };
  const TOL = 1.0;
  const svgR = R(svg), stageR = R(stage);
  const items = [];
  svg.querySelectorAll('g.unit[data-equipment-tag]').forEach((g) => { if (!faded(g) && vis(g)) items.push({kind:'unit', id:g.getAttribute('data-equipment-tag'), el:g}); });
  svg.querySelectorAll('g.stream[data-stream-id]').forEach((g) => { if (!faded(g) && vis(g)) items.push({kind:'stream', id:g.getAttribute('data-stream-id'), el:g}); });
  const leg = svg.querySelector('.spec-legend'); if (leg && vis(leg)) items.push({kind:'legend', id:'legend-and-scope', el:leg});
  svg.querySelectorAll('[data-testid^="pfd-halo-"], [data-testid^="pfd-badge-"]').forEach((g) => { if (!faded(g) && vis(g)) items.push({kind:'badge', id:g.getAttribute('data-testid'), el:g}); });
  out.checked = items.length;
  if (out.checked < 1) out.violations.push({t:'vacuous_pass_guard', id:'checked_nodes<1'});
  const inside = (a, b) => a.x >= b.x - TOL && a.y >= b.y - TOL && a.r <= b.r + TOL && a.b <= b.b + TOL;
  for (const it of items) {
    const r = R(it.el);
    if (!inside(r, svgR)) out.violations.push({t:'outside_svg', id:it.kind+':'+it.id, d:'dx='+(Math.max(svgR.x-r.x, r.r-svgR.r)).toFixed(1)+' dy='+(Math.max(svgR.y-r.y, r.b-svgR.b)).toFixed(1)});
    if (!inside(r, stageR)) out.violations.push({t:'outside_container', id:it.kind+':'+it.id, d:'dx='+(Math.max(stageR.x-r.x, r.r-stageR.r)).toFixed(1)+' dy='+(Math.max(stageR.y-r.y, r.b-stageR.b)).toFixed(1)});
  }
  // Dashed focus/control-volume frame: large dashed rect inside the PFD svg.
  let frame = null;
  svg.querySelectorAll('rect').forEach((e) => { const cs = getComputedStyle(e); const r = R(e); if (cs.strokeDasharray && cs.strokeDasharray !== 'none' && r.w > 0.7 * svgR.w && r.h > 0.5 * svgR.h && vis(e)) frame = r; });
  if (frame) {
    for (const it of items) { const r = R(it.el); if (!inside(r, frame)) out.violations.push({t:'crosses_focus_frame', id:it.kind+':'+it.id, d:'dx='+(Math.max(frame.x-r.x, r.r-frame.r)).toFixed(1)+' dy='+(Math.max(frame.y-r.y, r.b-frame.b)).toFixed(1)}); }
  }
  // Exclusion-aware overlap: primary drawn boxes only (unit glyph boxes,
  // stream callout badge boxes, legend box). Pairs sharing one unit/stream
  // group are excluded (a glyph sits inside its own unit group by design).
  const prim = [];
  const ownerOf = (e) => e.closest('g.unit, g.stream, .spec-legend');
  svg.querySelectorAll('.unit-box, .glyph-box').forEach((e) => { if (!faded(e) && vis(e)) prim.push({kind:'unitbox', id:(ownerOf(e)?.getAttribute('data-equipment-tag') || 'unit'), el:e, owner:ownerOf(e)}); });
  svg.querySelectorAll('.badge-box').forEach((e) => { if (!faded(e) && vis(e)) prim.push({kind:'callout', id:(ownerOf(e)?.getAttribute('data-stream-id') || 'stream'), el:e, owner:ownerOf(e)}); });
  const legBox = svg.querySelector('.spec-legend-box'); if (legBox && vis(legBox)) prim.push({kind:'legendbox', id:'legend-and-scope', el:legBox, owner:legBox.closest('.spec-legend')});
  for (let i = 0; i < prim.length; i++) for (let j = i + 1; j < prim.length; j++) {
    const a = prim[i], b = prim[j]; if (a.owner && a.owner === b.owner) continue;
    const ra = R(a.el), rb = R(b.el);
    const ix = Math.max(0, Math.min(ra.r, rb.r) - Math.max(ra.x, rb.x)), iy = Math.max(0, Math.min(ra.b, rb.b) - Math.max(ra.y, rb.y));
    const inter = ix * iy, smaller = Math.min(ra.w * ra.h, rb.w * rb.h);
    if (smaller > 0 && inter / smaller > 0.15) out.violations.push({t:'overlap_gt15', id:a.kind+':'+a.id+' x '+b.kind+':'+b.id, d:Math.round(100 * inter / smaller)+'%'});
  }
  // Readability: effective CSS font-size of visible PFD text + HTML controls.
  svg.querySelectorAll('text').forEach((e) => { if (!faded(e) && vis(e)) { const fs = parseFloat(getComputedStyle(e).fontSize); if (fs && fs < 10) out.violations.push({t:'font_lt10', id:'pfd-text:'+(e.textContent || '').slice(0, 24), d:fs+'px'}); } });
  document.querySelectorAll('[data-testid="pfd-scope-toggle"] button, .msq-tab-strip button, [data-testid="msq-bottom-bar"], [data-testid="pfd-scope-view"] button').forEach((e) => { if (vis(e)) { const fs = parseFloat(getComputedStyle(e).fontSize); if (fs && fs < 10) out.violations.push({t:'font_lt10', id:'control:'+(e.textContent || '').slice(0, 24), d:fs+'px'}); } });
  const de = document.documentElement;
  if (de.scrollWidth > de.clientWidth) out.violations.push({t:'h_overflow', id:'document', d:de.scrollWidth+'>'+de.clientWidth});
  out.checkedPrim = prim.length;
  return out;
}"""

violations = []
min_checked = None
total_checked = 0
states = 0
try:
    with sync_playwright() as pw:
        browser = pw.chromium.launch()
        for (w, h) in [(1440, 900), (1024, 768)]:
            pg = browser.new_page(viewport={"width": w, "height": h}, reduced_motion="reduce")
            errors = []
            pg.on("pageerror", lambda e: errors.append("pageerror:" + str(e)))
            pg.on("console", lambda m: errors.append("console.error:" + m.text) if m.type == "error" else None)
            pg.on("response", lambda r: errors.append(f"http{r.status}:{r.url}") if r.status >= 400 else None)
            pg.goto(BASE + "/msq_harness_geometry.html")
            pg.evaluate("async () => { await document.fonts.ready; return 1; }")
            try:
                pg.screenshot(timeout=5000)  # warm-up frame, as in probe_slice3.py
            except Exception:
                pass
            pg.evaluate("document.querySelectorAll('[data-testid=\"landing-free-explore\"]')[0].click()")
            pg.wait_for_function("document.querySelector('[data-testid=\"eo-solver-status\"]') && document.querySelector('[data-testid=\"eo-solver-status\"]').textContent === 'solved'", timeout=30000)
            for pid in ["G12-01", "Y2-01", "Y4-01", "PHD-01"]:
                pg.evaluate(f"document.querySelector('[data-testid=\"catalog-path-{pid}\"]').click()")
                pg.wait_for_timeout(450)
                st = pg.locator('[data-testid="eo-solver-status"]').inner_text().strip()
                if st != "solved":
                    violations.append(f"runtime_not_solved {w}x{h} {pid} status={st}")
                for sc in ["a", "b", "c", "d"]:
                    pg.evaluate(f"document.querySelector('[data-testid=\"pfd-scope-{sc}\"]').click()")
                    pg.wait_for_timeout(300)
                    d = pg.evaluate(GEO_JS)
                    states += 1
                    total_checked += d["checked"]
                    min_checked = d["checked"] if min_checked is None else min(min_checked, d["checked"])
                    for v in d["violations"]:
                        violations.append(f"{v['t']} {w}x{h} {pid} scope-{sc} {v['id']} {v.get('d','')}")
            for e in errors:
                violations.append(f"runtime_error {w}x{h} {e}")
            pg.close()
        browser.close()
finally:
    srv.shutdown()
    HARNESS.unlink(missing_ok=True)

for v in violations:
    print("FAIL " + v)
print(f"VISUAL_GEOMETRY states={states} checked_nodes_total={total_checked} checked_nodes_min_per_state={min_checked} violations={len(violations)}")
print("check_visual_geometry: " + ("FAIL" if violations else "PASS"))
sys.exit(1 if violations else 0)
`;

const candidates = [
  process.env.MSQ_PYTHON,
  join(homedir(), "msq-venv", "bin", "python"),
  join(homedir(), ".cache", "methanol-venv", "bin", "python"),
  "python3",
].filter(Boolean);

let python = null;
for (const cand of candidates) {
  if (cand.includes("/") && !existsSync(cand)) continue;
  const probe = spawnSync(cand, ["-c", "import playwright"], { stdio: "ignore", timeout: 20000 });
  if (probe.status === 0) { python = cand; break; }
}
if (!python) {
  console.log("check_visual_geometry: FAIL no local Python with Playwright found (tried $MSQ_PYTHON, ~/msq-venv, ~/.cache/methanol-venv, python3)");
  process.exit(1);
}

const dir = mkdtempSync(join(tmpdir(), "msq-geom-"));
const pyFile = join(dir, "check_visual_geometry.py");
writeFileSync(pyFile, PY);
const run = spawnSync(python, [pyFile, ROOT], { stdio: "inherit", timeout: 900000 });
process.exit(run.status ?? 1);

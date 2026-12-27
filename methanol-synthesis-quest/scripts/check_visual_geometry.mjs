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
try:
    srv = http.server.ThreadingHTTPServer(("127.0.0.1", 5312), handler)
except OSError:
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
  const fullView = (svg.getAttribute('viewBox') || '') === '8 18 2464 1539';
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
    const intersectsSvg = r.r > svgR.x && r.x < svgR.r && r.b > svgR.y && r.y < svgR.b;
    if (fullView && intersectsSvg && !inside(r, svgR)) out.violations.push({t:'outside_svg', id:it.kind+':'+it.id, d:'dx='+(Math.max(svgR.x-r.x, r.r-svgR.r)).toFixed(1)+' dy='+(Math.max(svgR.y-r.y, r.b-svgR.b)).toFixed(1)});
    if (fullView && intersectsSvg && !inside(r, stageR)) out.violations.push({t:'outside_container', id:it.kind+':'+it.id, d:'dx='+(Math.max(stageR.x-r.x, r.r-stageR.r)).toFixed(1)+' dy='+(Math.max(stageR.y-r.y, r.b-stageR.b)).toFixed(1)});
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
        browser = pw.chromium.launch(args=["--disable-gpu-compositing", "--disable-software-rasterizer"])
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
    # --- Phase 2A checks (P2): zoom, live-WASM wiring, tiers, swaps, PhD, copy, hints, clipping ---
    def p2_fail(msg):
        violations.append("p2 " + msg)
    def p2_click(pg, sel):
        return pg.evaluate("(s)=>{const e=document.querySelector(s); if(!e) return false; e.click(); return true;}", sel)
    def p2_set_input(pg, sel, val):
        return pg.evaluate("([s,v])=>{const e=document.querySelector(s); if(!e) return {found:false}; const dis=e.disabled; e.value=String(v); e.dispatchEvent(new Event('input',{bubbles:true})); e.dispatchEvent(new Event('change',{bubbles:true})); return {found:true, disabled:dis};}", [sel, val])
    def p2_txt(pg, sel):
        return pg.evaluate("(s)=>{const e=document.querySelector(s); return e? e.textContent.trim(): null;}", sel)
    def p2_panel(pg, tid):
        return pg.evaluate("(s)=>{const e=document.querySelector(s); return e? e.textContent: null;}", tid)
    def wait_solved(pg):
        pg.wait_for_function("document.querySelector('[data-testid=\"eo-solver-status\"]') && document.querySelector('[data-testid=\"eo-solver-status\"]').textContent === 'solved'", timeout=30000)
    try:
        with sync_playwright() as pw2:
            browser2 = pw2.chromium.launch(args=["--disable-gpu-compositing", "--disable-software-rasterizer"])
            pg = browser2.new_page(viewport={"width": 1440, "height": 900}, reduced_motion="reduce")
            errsA = []
            pg.on("pageerror", lambda e: errsA.append("pageerror:" + str(e)))
            pg.on("console", lambda m: errsA.append("console.error:" + m.text) if m.type == "error" else None)
            pg.add_init_script("window.__MSQ_WASM_URL__ = '/eo_sim/web/eo_core.wasm';")
            pg.goto(BASE + "/msq_harness_geometry.html")
            pg.evaluate("async () => { await document.fonts.ready; return 1; }")
            try: pg.screenshot(timeout=5000)
            except Exception: pass
            total_checked += 1
            gate_tag = pg.evaluate('()=>{const g=document.querySelector("[data-zone=viewport-gate]"); return g? g.firstElementChild.tagName: null;}')
            if gate_tag == "H1": p2_fail("viewport_gate_first_heading_is_h1")
            heads = pg.evaluate('()=>{const hs=[...document.querySelectorAll("h1,h2")].filter(e=>{const r=e.getBoundingClientRect(); const cs=getComputedStyle(e); return r.width>0 && cs.display!=="none" && cs.visibility!=="hidden";}); return hs.map(e=>e.textContent.trim());}')
            total_checked += len(heads or [])
            if heads and "Rotate to Landscape" in heads[0]: p2_fail("first_visible_heading_is_viewport_gate")
            land_text = pg.evaluate("()=>document.body.innerText")
            if "Slice 2 Preview" in land_text: p2_fail("landing_slice2_preview_visible")
            p2_click(pg, '[data-testid="landing-tier-grade_12"] [data-testid="landing-start-quest"]')
            pg.wait_for_timeout(600)
            wait_solved(pg)
            beat_txt = p2_txt(pg, '[data-testid="quest-beat-script"]')
            beat_card = pg.evaluate('()=>{const e=document.querySelector("[data-testid=\\"quest-beat-card\\"]"); return e? e.innerText.trim(): null;}')
            total_checked += 2
            if not beat_txt: p2_fail("guided_beat_script_empty")
            if not beat_card: p2_fail("guided_beat_card_missing")
            qhead = p2_txt(pg, '[data-testid="quest-heading"]')
            if not qhead or "G12-01" not in qhead: p2_fail("quest_heading_missing_or_wrong " + str(qhead))
            vbA = pg.evaluate('()=>document.querySelector(\'svg[data-testid="pfd-root"]\').getAttribute("viewBox")')
            total_checked += 1
            if vbA != "800 480 1620 440": p2_fail("viewbox_scopeA " + str(vbA))
            p2_click(pg, '[data-testid="pfd-scope-b"]'); pg.wait_for_timeout(350)
            vbB = pg.evaluate('()=>document.querySelector(\'svg[data-testid="pfd-root"]\').getAttribute("viewBox")')
            total_checked += 1
            if vbB != "500 430 1960 480": p2_fail("viewbox_scopeB " + str(vbB))
            tab_labels = pg.evaluate('()=>[...document.querySelectorAll(\'[data-testid="msq-workbench-tabs"] button\')].map(b=>b.textContent.trim())')
            total_checked += len(tab_labels or [])
            if tab_labels != ["Process & Specs", "Sensitivity Plots", "Safety & Limits", "Sizing & Economics"]: p2_fail("tab_labels_full_1440 " + str(tab_labels))
            p2_click(pg, '[data-testid="quest-try-it"]'); pg.wait_for_timeout(300)
            for n in [1, 2, 3]:
                okb = p2_click(pg, '[data-testid="hint-btn-' + str(n) + '"]')
                total_checked += 1
                if not okb: p2_fail("hint_btn_" + str(n) + "_missing")
                pg.wait_for_timeout(250)
            hints_vis = pg.evaluate('()=>[...document.querySelectorAll(\'[data-testid^="hint-nudge-"]\')].filter(e=>{const cs=getComputedStyle(e); return cs.display!=="none";}).length')
            total_checked += hints_vis or 0
            if (hints_vis or 0) < 2: p2_fail("hints_revealed_count " + str(hints_vis))
            showme = pg.evaluate('()=>{const e=document.querySelector(\'[data-testid="hint-show-me"]\'); return !!e;}')
            if not showme: p2_fail("hint_show_me_missing_after_hint3")
            # ---------- Tab1 live perturb in Scope C (Y2-01) ----------
            p2_click(pg, '[data-testid="catalog-path-Y2-01"]'); pg.wait_for_timeout(700)
            wait_solved(pg)
            vbC = pg.evaluate('()=>document.querySelector(\'svg[data-testid="pfd-root"]\').getAttribute("viewBox")')
            total_checked += 1
            if vbC != "430 445 2000 1105": p2_fail("viewbox_scopeC " + str(vbC))
            def tab1_state():
                return pg.evaluate('()=>{const g=(s)=>{const e=document.querySelector(s); return e? e.textContent.trim(): null;}; return {hot:g(\'[data-testid="tab1-calc-R403.T_hotspot"]\'), x:g(\'[data-testid="tab1-calc-R403.X_sp"]\'), xi1:g(\'[data-testid="tab1-calc-R403.xi_1"]\'), xi2:g(\'[data-testid="tab1-calc-R403.xi_2"]\'), steam:g(\'[data-testid="tab1-calc-steam-credit"]\'), margin:g(\'[data-testid="tab1-calc-margin"]\')};}')
            def safety_state():
                return p2_panel(pg, 'section[data-testid="msq-tab-safety"]') or ""
            def sizing_state():
                return p2_panel(pg, 'section[data-testid="msq-tab-sizing"]') or ""
            sliders = [("R403.T_drum", 262), ("R403.P_drum", 48), ("R403.a_cat", 0.8)]
            live_count = 0
            for spec_id, val in sliders:
                before = tab1_state(); sb = safety_state(); zb = sizing_state()
                res = p2_set_input(pg, 'input[data-spec="' + spec_id + '"]', val)
                total_checked += 6
                if not res or not res.get("found"): p2_fail("tab1_slider_missing " + spec_id); continue
                if res.get("disabled"): p2_fail("tab1_slider_disabled " + spec_id); continue
                pg.wait_for_timeout(900)
                after = tab1_state(); sa = safety_state(); za = sizing_state()
                changed_keys = [k for k in before if before[k] != after[k]]
                if len(changed_keys) >= 4: live_count += 1
                else: p2_fail("tab1_perturb_few_changes " + spec_id + " " + str(changed_keys))
                if sa == sb: p2_fail("safety_not_live_on " + spec_id)
                if za == zb: p2_fail("sizing_not_live_on " + spec_id)
            b1 = tab1_state(); eob = p2_txt(pg, '[data-testid="eo-calc-s43-flow"]')
            res = p2_set_input(pg, 'input[data-testid="eo-fixed-phi"]', 0.045)
            pg.wait_for_timeout(1200)
            a1 = tab1_state(); eoa = p2_txt(pg, '[data-testid="eo-calc-s43-flow"]')
            total_checked += 4
            if eob == eoa: p2_fail("phi_wasm_output_static")
            else: live_count += 1
            if a1["steam"] == b1["steam"] and a1["margin"] == b1["margin"]: p2_fail("phi_does_not_move_tab1_steam_margin")
            else: live_count += 1
            globals()["P2_LIVE"] = live_count
            # ---------- Tab4 Rating vs Design toggle ----------
            p2_click(pg, 'button[data-testid="msq-tab-sizing"]'); pg.wait_for_timeout(300)
            tog_r = p2_click(pg, '[data-testid="tab4-mode-rating"]'); pg.wait_for_timeout(200)
            av_r = p2_txt(pg, '[data-testid="tab4-active-values"]')
            tog_d = p2_click(pg, '[data-testid="tab4-mode-design"]'); pg.wait_for_timeout(200)
            av_d = p2_txt(pg, '[data-testid="tab4-active-values"]')
            total_checked += 3
            if not (tog_r and tog_d): p2_fail("tab4_mode_toggle_missing")
            if not av_r or not av_d or av_r == av_d: p2_fail("tab4_toggle_values_static")
            # ---------- Tab2 Tier 5/6 ----------
            p2_click(pg, 'button[data-testid="msq-tab-plots"]'); pg.wait_for_timeout(300)
            for n in [1, 2, 3, 4, 5, 6]:
                ex = pg.evaluate("(n)=>!!document.querySelector('[data-testid=\"plot-tier-' + n + '\"]')", n)
                total_checked += 1
                if not ex: p2_fail("plot_tier_btn_missing " + str(n))
            p2_click(pg, '[data-testid="plot-tier-5"]'); pg.wait_for_timeout(600)
            t5 = pg.evaluate('()=>!!document.querySelector(\'[data-testid="tier5-strategic"]\')')
            if not t5: p2_fail("tier5_section_missing")
            shot5 = pg.screenshot(timeout=60000)
            p2_click(pg, '[data-testid="plot-tier-6"]'); pg.wait_for_timeout(600)
            t6 = pg.evaluate('()=>!!document.querySelector(\'[data-testid="tier6-matrix"]\')')
            if not t6: p2_fail("tier6_section_missing")
            shot6 = pg.screenshot(timeout=60000)
            total_checked += 2
            if shot5 == shot6: p2_fail("tier5_tier6_screenshots_identical")
            globals()["P2_TIER_SHOTS"] = (len(shot5), len(shot6))
            # ---------- Spec swap conflict + undo ----------
            p2_click(pg, 'button[data-testid="msq-tab-specs"]'); pg.wait_for_timeout(300)
            dof0 = p2_txt(pg, '[data-testid="dof-count"]')
            total_checked += 1
            if not dof0: p2_fail("spec_swap_dof_empty_before")
            okc = p2_click(pg, '[data-testid="spec-swap-conflict"]'); pg.wait_for_timeout(300)
            conf = pg.evaluate('()=>document.querySelectorAll(\'[data-testid="structural-conflict"]\').length')
            dofc = p2_txt(pg, '[data-testid="dof-count"]')
            total_checked += 2
            if not okc: p2_fail("spec_swap_conflict_btn_missing")
            if (conf or 0) < 1: p2_fail("spec_swap_conflict_not_shown")
            if not dofc: p2_fail("spec_swap_dof_empty_on_conflict")
            globals()["P2_CONFLICT"] = conf or 0
            oku = p2_click(pg, '[data-testid="undo-last-swap"]'); pg.wait_for_timeout(300)
            conf2 = pg.evaluate('()=>document.querySelectorAll(\'[data-testid="structural-conflict"]\').length')
            dofu = p2_txt(pg, '[data-testid="dof-count"]')
            total_checked += 2
            if not oku: p2_fail("spec_swap_undo_missing")
            if (conf2 or 0) != 0: p2_fail("spec_swap_undo_did_not_clear")
            if not dofu or "DOF: 0" not in dofu: p2_fail("spec_swap_dof_not_zero_after_undo " + str(dofu))
            # ---------- PhD EO workbench ----------
            p2_click(pg, '[data-testid="catalog-path-PHD-01"]'); pg.wait_for_timeout(800)
            wait_solved(pg)
            vbD = pg.evaluate('()=>document.querySelector(\'svg[data-testid="pfd-root"]\').getAttribute("viewBox")')
            total_checked += 1
            if vbD != "8 18 2464 1539": p2_fail("viewbox_scopeD " + str(vbD))
            def wb_text():
                return pg.evaluate('()=>{const e=document.querySelector(\'[data-testid="eo-workbench-content"]\'); return e? e.innerText: ""; }')
            p2_click(pg, '[data-testid="eo-full-mode"]'); pg.wait_for_timeout(400)
            nstreams = pg.evaluate('()=>document.querySelectorAll(\'[data-testid="eo-stream-row"]\').length')
            nunits = pg.evaluate('()=>document.querySelectorAll(\'[data-testid="eo-unit-row"]\').length')
            total_checked += (nstreams or 0) + (nunits or 0)
            if (nstreams or 0) < 46: p2_fail("phd_stream_rows " + str(nstreams))
            if (nunits or 0) < 31: p2_fail("phd_unit_rows " + str(nunits))
            globals()["P2_ROWS"] = (nstreams or 0, nunits or 0)
            mc = pg.evaluate('()=>{const p=document.querySelector(\'[data-testid="eo-mccabe-inset"] polyline\'); if(!p) return 0; return p.getAttribute("points").trim().split(/\\s+/).length;}')
            total_checked += mc or 0
            if (mc or 0) < 10: p2_fail("mccabe_points " + str(mc))
            phd_live = 0
            for sel, val in [('input[data-testid="eo-t402-n"]', 48), ('input[data-testid="eo-t402-nfeed"]', 20), ('input[data-testid="eo-t402-murphree"]', 0.9)]:
                wb0 = wb_text()
                res = p2_set_input(pg, sel, val)
                pg.wait_for_timeout(900)
                wb1 = wb_text()
                total_checked += 1
                if not res or not res.get("found"): p2_fail("phd_input_missing " + sel); continue
                if wb0 == wb1: p2_fail("phd_input_static " + sel)
                else: phd_live += 1
            globals()["P2_PHD_LIVE"] = phd_live
            wb_all = pg.evaluate("()=>document.body.innerText")
            if "Reserved for the full Methanol EO Explorer" in wb_all: p2_fail("reserved_copy_visible")
            import re as _re
            hashes = _re.findall(r"#(?:guided|free)/[A-Za-z0-9_/-]+", wb_all)
            total_checked += len(hashes)
            if len(hashes) != len(set(hashes)) or len(hashes) > 1: p2_fail("duplicate_hash_text " + str(hashes[:4]))
            for e in errsA: p2_fail("runtime_A " + e)
            pg.close()
            # ---------- Session B: 1024x768 ----------
            pg = browser2.new_page(viewport={"width": 1024, "height": 768}, reduced_motion="reduce")
            errsB = []
            pg.on("pageerror", lambda e: errsB.append("pageerror:" + str(e)))
            pg.on("console", lambda m: errsB.append("console.error:" + m.text) if m.type == "error" else None)
            pg.add_init_script("window.__MSQ_WASM_URL__ = '/eo_sim/web/eo_core.wasm';")
            pg.goto(BASE + "/msq_harness_geometry.html")
            pg.evaluate("async () => { await document.fonts.ready; return 1; }")
            try: pg.screenshot(timeout=5000)
            except Exception: pass
            p2_click(pg, '[data-testid="landing-tier-grade_12"] [data-testid="landing-free-explore"]')
            pg.wait_for_timeout(600)
            wait_solved(pg)
            p2_click(pg, '[data-testid="pfd-scope-c"]'); pg.wait_for_timeout(350)
            vbC2 = pg.evaluate('()=>document.querySelector(\'svg[data-testid="pfd-root"]\').getAttribute("viewBox")')
            total_checked += 1
            if vbC2 != "430 445 2000 1105": p2_fail("viewbox_scopeC_1024 " + str(vbC2))
            p2_click(pg, '[data-testid="pfd-show-full"]'); pg.wait_for_timeout(350)
            vbF = pg.evaluate('()=>document.querySelector(\'svg[data-testid="pfd-root"]\').getAttribute("viewBox")')
            total_checked += 1
            if vbF != "8 18 2464 1539": p2_fail("viewbox_show_full " + str(vbF))
            p2_click(pg, '[data-testid="pfd-scope-a"]'); pg.wait_for_timeout(350)
            geo = pg.evaluate('()=>{const R=(e)=>{const r=e.getBoundingClientRect(); return {x:r.x,y:r.y,r:r.right,b:r.bottom,w:r.width,h:r.height};}; const stage=document.querySelector("[data-zone=\\"pfd-stage\\"]"); const clue=document.querySelector("[data-testid^=\\"clue-button-\\"]"); const nav=document.querySelector("[data-testid=\\"msq-workbench-tabs\\"]"); const tabs=[...document.querySelectorAll("[data-testid=\\"msq-workbench-tabs\\"] button")]; const out={}; if(stage) out.stage=R(stage); if(clue) out.clue=R(clue); if(nav){out.nav=R(nav); out.tabs=tabs.map(t=>({label:t.textContent.trim(), rect:R(t)}));} return out;}')
            total_checked += 6
            if geo.get("stage") and geo.get("clue") and geo["stage"]["b"] > geo["clue"]["y"] + 1: p2_fail("pfd_bottom_below_clue stage_b=" + str(geo["stage"]["b"]) + " clue_y=" + str(geo["clue"]["y"]))
            if geo.get("nav") and geo.get("tabs"):
                for t in geo["tabs"]:
                    if t["rect"]["r"] > geo["nav"]["r"] + 1: p2_fail("tab_clipped " + t["label"])
                labelsB = [t["label"] for t in geo["tabs"]]
                if labelsB != ["Specs", "Plots", "Safety", "Sizing"]: p2_fail("tab_labels_compact_1024 " + str(labelsB))
            p2_click(pg, 'button[data-testid="msq-tab-safety"]'); pg.wait_for_timeout(300)
            t3 = pg.evaluate('()=>{const R=(e)=>{const r=e.getBoundingClientRect(); return {x:r.x,y:r.y,r:r.right,b:r.bottom,w:r.width,h:r.height};}; const panel=document.querySelector(\'section[data-testid="msq-tab-safety"]\'); const tbl=document.querySelector(\'[data-testid="tab3-table"]\'); const wrap=document.querySelector(\'[data-testid="tab3-scroll"]\'); const out={}; if(panel) out.panel=R(panel); if(tbl) out.table=R(tbl); if(wrap){out.wrap=R(wrap); out.wrapOX=getComputedStyle(wrap).overflowX;} return out;}')
            total_checked += 3
            if t3.get("table") and t3.get("panel") and t3["table"]["r"] > t3["panel"]["r"] + 1 and t3.get("wrapOX") not in ("auto", "scroll"): p2_fail("tab3_table_overflow_1024")
            strad = pg.evaluate('()=>{const cat=document.querySelector("[data-testid=\\"catalog-panel\\"]"); if(!cat) return -1; const cr=cat.getBoundingClientRect(); let n=0; cat.querySelectorAll("button").forEach(b=>{const r=b.getBoundingClientRect(); if(r.height>0 && r.top < cr.bottom - 2 && r.bottom > cr.bottom + 2) n++;}); return n;}')
            total_checked += 1
            if strad != 0: p2_fail("catalog_straddle_1024 " + str(strad))
            for e in errsB: p2_fail("runtime_B " + e)
            pg.close()
            browser2.close()
    except Exception as exc:
        p2_fail("p2_exception " + type(exc).__name__ + " " + str(exc)[:200])
    # static anti-stub checks on sources
    try:
        import pathlib as _pl
        sm = (_pl.Path(REPO) / "methanol-synthesis-quest/src/solver/sweepModel.ts").read_text()
        hs = (_pl.Path(REPO) / "methanol-synthesis-quest/scripts/build_shell_harness.py").read_text()
        total_checked += 2
        for pat in ["1650 * (x / 24)", "1650 * x / 24", "53500 * (x / 24)", "53500 * x / 24", "steam: 1650 * x / 24", "margin: 53500 * x / 24"]:
            if pat in sm or pat in hs: p2_fail("linear_surrogate_present " + pat)
        if "eoState" not in hs: p2_fail("harness_calc_ignores_wasm_state")
        globals()["P2_STATIC_OK"] = True
    except Exception as exc:
        p2_fail("p2_static_exception " + str(exc)[:120])
    print("P2_SUMMARY live=" + str(globals().get("P2_LIVE")) + " phd_live=" + str(globals().get("P2_PHD_LIVE")) + " rows=" + str(globals().get("P2_ROWS")) + " conflict=" + str(globals().get("P2_CONFLICT")))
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

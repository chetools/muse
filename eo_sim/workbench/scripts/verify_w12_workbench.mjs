// W12 QA gate: Playwright (python, uv cache) at 1440x860, mirroring
// verify_w9_workbench.mjs conventions (node wrapper serves eo_sim/ itself,
// embedded python drives Chromium; DISPLAY/WAYLAND_DISPLAY unset).
// Usage: node scripts/verify_w12_workbench.mjs --port 5312 --proof-out /tmp/x.png
// Exit 0 only if every named check passes; prints PASS/FAIL summary + JSON.
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { readFile, writeFile, mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const args = process.argv.slice(2);
const arg = (k, d) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : d; };
const port = Number(arg("--port", "5312"));
const proofOut = arg("--proof-out", "/tmp/workbench_w12_proof_20261229_r1.png");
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
import json, os, sys, traceback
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

VIS_JS = """(e) => { if (!e) return null; const r = e.getBoundingClientRect();
  const cs = getComputedStyle(e);
  return {hidden: !!e.hidden, display: cs.display, visibility: cs.visibility,
          w: r.width, h: r.height}; }"""

with sync_playwright() as pw:
    b = pw.chromium.launch(args=["--no-sandbox"])
    ctx = b.new_context(viewport={"width": 1440, "height": 860},
                        permissions=["clipboard-read", "clipboard-write"])
    pg = ctx.new_page()
    pg.on("console", lambda m: out["console_errors"].append(m.text[:200])
          if m.type == "error" else None)
    pg.on("pageerror", lambda e: out["page_errors"].append(str(e)[:200]))

    def wait_ready():
        pg.wait_for_function(
            "window.__W9_READY===true && window.__W12_READY===true && window.W12"
            " && window.W9_CASES && window.W9_CASES.length===20", timeout=60000)
        pg.wait_for_timeout(1000)

    # ---- url_roundtrip (+ drawer closed at load, folded into parity) ----
    drawer_closed_at_load = False
    try:
        pg.goto(base_url + "?skip_intro=1&case=S5-04&x=42&y=0.8&pfd=C",
                wait_until="networkidle", timeout=60000)
        wait_ready()
        st1 = pg.evaluate("""() => { const br = window.W9Bridge, st = br.getState();
          return {caseId: br.getCase().id, x: st.xVal, y: st.yVal,
                  pfdView: st.pfdView, guideOpen: st.guideOpen,
                  drawerOpen: document.getElementById('guide-drawer')
                    .classList.contains('open'),
                  xSlider: document.getElementById('x-slider').value,
                  ySlider: document.getElementById('y-slider').value}; }""")
        drawer_closed_at_load = (not st1["guideOpen"]) and (not st1["drawerOpen"])
        pg.click("#btn-copy-link"); pg.wait_for_timeout(500)
        copied = pg.evaluate("() => window.W12.state().lastCopiedUrl")
        try:
            clip = pg.evaluate("async () => await navigator.clipboard.readText()")
        except Exception:
            clip = ""
        params_ok = all(s in copied for s in
                        ["case=S5-04", "x=42", "y=0.8", "pfd=C"])
        clip_ok = all(s in clip for s in ["case=S5-04", "x=42", "y=0.8", "pfd=C"])
        # Reload the copied share URL and re-assert hydration.
        pg.goto(copied, wait_until="networkidle", timeout=60000)
        wait_ready()
        st2 = pg.evaluate("""() => { const br = window.W9Bridge, st = br.getState();
          return {caseId: br.getCase().id, x: st.xVal, y: st.yVal,
                  pfdView: st.pfdView}; }""")
        ok = (st1["caseId"] == "S5-04" and abs(st1["x"] - 42) < 1e-9
              and abs(st1["y"] - 0.8) < 1e-9 and st1["pfdView"] == "secC"
              and params_ok and clip_ok
              and st2["caseId"] == "S5-04" and abs(st2["x"] - 42) < 1e-9
              and abs(st2["y"] - 0.8) < 1e-9 and st2["pfdView"] == "secC")
        check("url_roundtrip", ok,
              {"case": st2["caseId"], "x": st2["x"], "y": st2["y"],
               "pfdView": st2["pfdView"], "copy_params": params_ok,
               "clipboard_params": clip_ok})
        shots.append(("S5-04 share URL bubble", pg.screenshot()))
    except Exception as e:
        check("url_roundtrip", False, {"error": str(e)[:200]})

    # ---- bubbles_20 + zero_dashed + manual_parity (one 101-step sweep) ----
    try:
        counts = pg.evaluate("() => window.W12.counts()")
        pg.click("#btn-open-guide"); pg.wait_for_timeout(700)
        pg.evaluate("window.W9Bridge.setGuideTab('guide')")
        pg.wait_for_timeout(300)
        case_ids = pg.evaluate("() => window.W9_CASES.map(c => c.id)")
        steps_total = 0
        bubble_fail, parity_fail = [], []
        dashed_max = 0
        for idx, cid in enumerate(case_ids):
            pg.evaluate("window.W9Bridge.selectCase(" + str(idx) + ")")
            pg.wait_for_function(
                "document.getElementById('w12-bubble')"
                " && document.getElementById('w12-bubble').dataset.caseId === '"
                + cid + "'", timeout=15000)
            pg.wait_for_timeout(450)
            nsteps = pg.evaluate(
                "() => document.querySelectorAll("
                "'#guide-body [data-guide-section]').length")
            if nsteps == 0:
                bubble_fail.append(cid + ":no-drawer-sections")
                continue
            for n in range(nsteps):
                pg.evaluate("window.W12.setTourStep(" + str(n) + ")")
                pg.wait_for_timeout(170)
                d = pg.evaluate("""(n) => {
                  const bub = document.getElementById('w12-bubble');
                  const ring = document.getElementById('w12-ring');
                  const beak = document.getElementById('w12-beak');
                  const vis = (e) => { if (!e) return null;
                    const r = e.getBoundingClientRect(), cs = getComputedStyle(e);
                    return {hidden: !!e.hidden, display: cs.display,
                            visibility: cs.visibility, w: r.width, h: r.height}; };
                  const sec = document.querySelector(
                    '#guide-body [data-w12-step="' + (n + 1) + '"] .w12-essay-body');
                  const path = beak ? beak.querySelector('path') : null;
                  return {caseId: bub.dataset.caseId, step: bub.dataset.step,
                    bubble: vis(bub), ring: vis(ring), beak: vis(beak),
                    beakAttrW: beak && beak.getAttribute('width'),
                    beakAttrH: beak && beak.getAttribute('height'),
                    beakFlared: !!(path && /Q/.test(path.getAttribute('d') || '')),
                    dashed: document.querySelectorAll(
                      '#w12-overlay [stroke-dasharray]').length,
                    bubbleText: document.getElementById('w12-bubble-body')
                      .textContent,
                    drawerText: sec ? sec.textContent : null};
                }""", n)
                steps_total += 1
                dashed_max = max(dashed_max, d["dashed"])
                bv, rv, kv = d["bubble"], d["ring"], d["beak"]
                # MW-003 (wave2): Guide open PAUSES the tour — bubble/ring/
                # beak must be hidden while the drawer owns the screen;
                # identity/step/parity still tracked. Resume asserted below.
                hidden_ok = lambda v: (not v) or v["hidden"] or v["display"] == "none" or v["visibility"] != "visible" or v["w"] == 0
                bubble_ok = (d["caseId"] == cid and d["step"] == str(n + 1)
                    and hidden_ok(bv))
                ring_ok = hidden_ok(rv)
                beak_ok = (hidden_ok(kv)
                    and d["beakAttrW"] == "24" and d["beakAttrH"] == "40"
                    and d["beakFlared"])
                if not (bubble_ok and ring_ok and beak_ok):
                    bubble_fail.append(cid + "#" + str(n + 1) + ":"
                        + ("bubble" if not bubble_ok else "")
                        + ("ring" if not ring_ok else "")
                        + ("beak" if not beak_ok else ""))
                # Bubble is the concise (<=60w) leading-sentences form
                # of the same single-source essay section shown full
                # in the drawer: parity = bubble (minus truncation
                # ellipsis) is a verbatim substring of the drawer
                # section, whitespace-normalised.
                import re as _re
                _norm = lambda t: _re.sub(r"\s+", " ", t or "").strip()
                _bub = _norm(d["bubbleText"]).removesuffix(" …")
                if d["drawerText"] is None or not _bub or _bub not in _norm(d["drawerText"]):
                    parity_fail.append(cid + "#" + str(n + 1))
            if idx == 0:
                shots.append(("guide essay + bubble", pg.screenshot()))
        # MW-003 resume: closing Guide restores the same tour step, visible.
        pg.click("#btn-close-guide"); pg.wait_for_timeout(700)
        resume = pg.evaluate("""() => { const b = document.getElementById('w12-bubble');
          const r = b.getBoundingClientRect();
          return {caseId: b.dataset.caseId, step: b.dataset.step,
                  hidden: !!b.hidden, w: r.width, h: r.height}; }""")
        check("guide_close_resumes_tour",
              resume["caseId"] == case_ids[-1]
              and not resume["hidden"] and resume["w"] > 50
              and resume["h"] > 30, resume)
        check("bubbles_20",
              counts["cases"] == 20 and counts["steps"] == 101
              and steps_total == 101 and not bubble_fail,
              {"cases": counts["cases"], "steps_expected": counts["steps"],
               "steps_seen": steps_total, "failures": bubble_fail[:10],
               "failure_count": len(bubble_fail)})
        check("zero_dashed", dashed_max == 0, {"dashed_max": dashed_max})
        check("manual_parity",
              drawer_closed_at_load and steps_total == 101 and not parity_fail,
              {"drawer_closed_at_load": drawer_closed_at_load,
               "mismatches": parity_fail[:10],
               "mismatch_count": len(parity_fail)})
    except Exception as e:
        for nm in ["bubbles_20", "zero_dashed", "manual_parity"]:
            if nm not in out["checks"]:
                check(nm, False, {"error": str(e)[:200]})

    # ---- units_31 ----
    try:
        pg.evaluate("window.W9Bridge.closeDrawers()"); pg.wait_for_timeout(300)
        # Close tour bubble so it cannot cover PFD units.
        pg.evaluate("window.W12.closeTour()"); pg.wait_for_timeout(250)
        enc_units = pg.evaluate("() => window.W12.counts().units")
        targets = pg.evaluate("""() => [...new Set([...document.querySelectorAll(
          '.pfd-unit[data-unit]')].map(e => e.dataset.unit))].length""")
        real = {}
        for uid, sec in [("R-403", "secB"), ("T-402", "secC")]:
            # Focus the unit's PFD section first (user path), then real
            # mouse-click a point verified hit-testable as that unit
            # (bbox centre can sit under header chrome in other views).
            pg.evaluate("window.W12.closePopout()")
            pg.wait_for_timeout(200)
            pg.click('[data-pfd-view="' + sec + '"]', timeout=8000)
            pg.wait_for_timeout(600)
            pt = pg.evaluate("""(uid) => {
              const els = [...document.querySelectorAll(
                '.pfd-unit[data-unit="' + uid + '"]')]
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
                    if (pass === 0 && u && u.dataset.unit === uid)
                      return {x: x, y: y, via: 'unit'};
                    if (pass === 1 && hit.closest('.pfd-stream-hit'))
                      return {x: x, y: y, via: 'stream-hit'};
                  }
                }
              }
              return null; }""", uid)
            if not pt:
                raise RuntimeError("no clickable point for " + uid)
            pg.mouse.click(pt["x"], pt["y"]); pg.wait_for_timeout(450)
            real[uid] = pg.evaluate("""() => { const el =
                document.getElementById('w12-popout');
              return {unit: el.dataset.unit, hidden: el.hidden,
                      text: el.textContent}; }""")
            if uid == "R-403":
                shots.append(("R-403 pop-out", pg.screenshot()))
        r403 = real["R-403"]["text"].lower()
        t402 = real["T-402"]["text"]
        r403_ok = (real["R-403"]["unit"] == "R-403"
                   and not real["R-403"]["hidden"]
                   and "ethanol" in r403 and "dme" in r403)
        t402_ok = (real["T-402"]["unit"] == "T-402"
                   and not real["T-402"]["hidden"]
                   and ("60-stage" in t402 or "60" in t402)
                   and "Grade AA" in t402)
        # Click every unit target (click event through the real handler).
        clicked = pg.evaluate("""() => { const res = [];
          const seen = new Set();
          document.querySelectorAll('#pfd-svg-folded .pfd-unit[data-unit],'
            + ' #pfd-svg-stacked .pfd-unit[data-unit]').forEach(e => {
            const uid = e.dataset.unit;
            if (seen.has(uid)) return; seen.add(uid);
            e.dispatchEvent(new MouseEvent('click', {bubbles: true}));
            const pop = document.getElementById('w12-popout');
            res.push({uid: uid, opened: pop.dataset.unit,
                      hidden: pop.hidden, len: pop.textContent.length});
          });
          return res; }""")
        clicked_ok = sum(1 for c in clicked
                         if c["opened"] == c["uid"] and not c["hidden"]
                         and c["len"] > 80)
        check("units_31",
              enc_units == 31 and targets == 31 and clicked_ok == 31
              and r403_ok and t402_ok,
              {"enc_units": enc_units, "targets": targets,
               "clicked_ok": clicked_ok, "r403_ethanol_dme": r403_ok,
               "r403_opened": real["R-403"]["unit"],
               "r403_ethanol": "ethanol" in r403, "r403_dme": "dme" in r403,
               "t402_60_gradeAA": t402_ok,
               "t402_opened": real["T-402"]["unit"],
               "t402_has_60_stage": "60-stage" in t402})
        pg.evaluate("window.W12.closePopout()"); pg.wait_for_timeout(200)
    except Exception as e:
        check("units_31", False, {"error": str(e)[:200]})

    # ---- kpis_11 ----
    try:
        enc_kpis = pg.evaluate("() => window.W12.counts().kpis")
        pg.evaluate("window.W9Bridge.selectCase(0)"); pg.wait_for_timeout(700)
        cards = {}
        for var, key, needle in [("flood", "flood", "Jet Flood"),
                                 ("surge", "surge", "Surge"),
                                 ("purge", "purge", "Purge")]:
            pg.hover('#kpi-ribbon .kpi-chip[data-var-id="' + var + '"]')
            pg.wait_for_function(
                "document.getElementById('w12-kpi-card').dataset.kpi === '"
                + key + "' && !document.getElementById('w12-kpi-card').hidden",
                timeout=8000)
            cards[key] = pg.evaluate(
                "() => document.getElementById('w12-kpi-card').textContent")
            cards[key] = needle in cards[key]
        # kappa: flood chip carries log10 kappa in S5-04; click pins it.
        pg.evaluate("window.W12.closeKpi()"); pg.wait_for_timeout(200)
        idx504 = pg.evaluate(
            "() => window.W9_CASES.findIndex(c => c.id === 'S5-04')")
        pg.evaluate("window.W9Bridge.selectCase(" + str(idx504) + ")")
        pg.wait_for_timeout(700)
        pg.hover('#kpi-ribbon .kpi-chip[data-var-id="flood"]')
        pg.wait_for_function(
            "document.getElementById('w12-kpi-card').dataset.kpi === 'kappa'"
            " && !document.getElementById('w12-kpi-card').hidden", timeout=8000)
        pg.click('#kpi-ribbon .kpi-chip[data-var-id="flood"]')
        pg.wait_for_timeout(400)
        kappa = pg.evaluate("""() => { const el =
            document.getElementById('w12-kpi-card');
          return {kpi: el.dataset.kpi, hidden: el.hidden,
                  pinned: window.W12.state().kpiPinned,
                  hasKappa: el.textContent.includes('kappa')}; }""")
        shots.append(("kappa KPI card S5-04", pg.screenshot()))
        check("kpis_11",
              enc_kpis == 11 and all(cards.values())
              and kappa["kpi"] == "kappa" and not kappa["hidden"]
              and kappa["pinned"] and kappa["hasKappa"],
              {"enc_kpis": enc_kpis, "cards": cards, "kappa": kappa})
        pg.evaluate("window.W12.closeKpi()"); pg.wait_for_timeout(200)
    except Exception as e:
        check("kpis_11", False, {"error": str(e)[:200]})

    # ---- tabs_explainers ----
    try:
        pg.click("#btn-open-guide"); pg.wait_for_timeout(600)
        expl = {}
        for tab, heading in [("metrics", "How to read these metrics"),
                             ("breakpoints", "How breakpoints work")]:
            btn = pg.query_selector('[data-guide-tab="' + tab + '"]')
            if btn:
                btn.click()
            else:
                pg.evaluate("window.W9Bridge.setGuideTab('" + tab + "')")
            pg.wait_for_timeout(500)
            expl[tab] = pg.evaluate("""(tab) => { const el = document.querySelector(
                '#guide-body [data-w12-explainer="' + tab + '"]');
              return el ? {len: el.textContent.length,
                           heading: el.textContent.includes(
                             tab === 'metrics' ? 'How to read these metrics'
                                               : 'How breakpoints work')}
                        : null; }""", tab)
            if tab == "metrics":
                shots.append(("metrics explainer", pg.screenshot()))
        check("tabs_explainers",
              all(v and v["len"] > 200 and v["heading"] for v in expl.values()),
              expl)
        pg.evaluate("window.W9Bridge.setGuideTab('guide')")
        pg.wait_for_timeout(300)
    except Exception as e:
        check("tabs_explainers", False, {"error": str(e)[:200]})

    # ---- full_pfd_visible ----
    SNAP_JS = """() => { const st = window.W9Bridge.getState();
      const ribbons = {}; ['secA','secB','secC'].forEach(s => {
        const e = document.getElementById('pfd-ribbon-' + s);
        const cs = e ? getComputedStyle(e) : null;
        ribbons[s] = e ? {display: cs.display, visibility: cs.visibility,
          visibleCls: e.classList.contains('visible')} : null; });
      const svgs = {}; ['pfd-svg-stacked','pfd-svg-wide','pfd-svg-folded']
        .forEach(id => { const e = document.getElementById(id);
          const cs = getComputedStyle(e);
          svgs[id] = {display: cs.display, visibility: cs.visibility,
            unitsVis: [...e.querySelectorAll('.pfd-unit[data-unit]')]
              .filter(u => { const q = u.getBoundingClientRect();
                             return q.width > 0 && q.height > 0; }).length}; });
      const masks = {}; ['pfd-sec-masks-stacked','pfd-sec-masks-folded']
        .forEach(id => { const e = document.getElementById(id);
          masks[id] = e ? {opacity: e.getAttribute('opacity'),
            style: e.getAttribute('style'),
            rects: [...e.querySelectorAll('rect')].map(r =>
              [r.getAttribute('fill'), r.getAttribute('opacity'),
               r.getAttribute('style')])} : null; });
      return {pfdView: st.pfdView, layout: st.layoutMode,
              ribbons: ribbons, svgs: svgs, masks: masks}; }"""
    try:
        pg.evaluate("window.W9Bridge.closeDrawers()")
        pg.evaluate("window.W12.closePopout(); window.W12.closeKpi()")
        pg.wait_for_timeout(400)
        before = pg.evaluate(SNAP_JS)
        pg.evaluate("""() => { const e = document.querySelector(
            '#pfd-svg-folded .pfd-unit[data-unit="R-403"]')
            || document.querySelector('.pfd-unit[data-unit="R-403"]');
          e.dispatchEvent(new MouseEvent('click', {bubbles: true})); }""")
        pg.wait_for_timeout(350)
        pg.click("#btn-open-guide"); pg.wait_for_timeout(600)
        after = pg.evaluate(SNAP_JS)
        surfaces = pg.evaluate("""() => ({
          popoutOpen: !document.getElementById('w12-popout').hidden,
          guideOpen: window.W9Bridge.getState().guideOpen})""")
        ribbons_visible = sum(1 for v in before["ribbons"].values()
                              if v and v["display"] != "none")
        full_svg = any(v["display"] != "none" and v["unitsVis"] == 31
                       for v in before["svgs"].values())
        check("full_pfd_visible",
              before == after and surfaces["popoutOpen"]
              and surfaces["guideOpen"] and ribbons_visible >= 2 and full_svg,
              {"unchanged": before == after, "surfaces": surfaces,
               "ribbons_visible": ribbons_visible, "full_svg_31": full_svg,
               "pfdView": before["pfdView"]})
    except Exception as e:
        check("full_pfd_visible", False, {"error": str(e)[:200]})

    # ---- mutual_exclusion ----
    try:
        pg.evaluate("window.W9Bridge.closeDrawers()"); pg.wait_for_timeout(350)
        # Pop-out is open from previous section; open KPI card via chip click.
        pg.click('#kpi-ribbon .kpi-chip[data-var-id="surge"]')
        pg.wait_for_timeout(450)
        s1 = pg.evaluate("""() => ({
          popoutHidden: document.getElementById('w12-popout').hidden,
          kpiHidden: document.getElementById('w12-kpi-card').hidden,
          kpi: document.getElementById('w12-kpi-card').dataset.kpi})""")
        pg.evaluate("""() => { const e = document.querySelector(
            '#pfd-svg-folded .pfd-unit[data-unit="T-402"]')
            || document.querySelector('.pfd-unit[data-unit="T-402"]');
          e.dispatchEvent(new MouseEvent('click', {bubbles: true})); }""")
        pg.wait_for_timeout(450)
        s2 = pg.evaluate("""() => ({
          popoutHidden: document.getElementById('w12-popout').hidden,
          popoutUnit: document.getElementById('w12-popout').dataset.unit,
          kpiHidden: document.getElementById('w12-kpi-card').hidden})""")
        check("mutual_exclusion",
              s1["popoutHidden"] and not s1["kpiHidden"]
              and s2["kpiHidden"] and not s2["popoutHidden"]
              and s2["popoutUnit"] == "T-402",
              {"kpi_over_popout": s1, "popout_over_kpi": s2})
    except Exception as e:
        check("mutual_exclusion", False, {"error": str(e)[:200]})

    # ---- esc_lifo ----
    try:
        pg.evaluate("window.W9Bridge.closeDrawers(); window.W12.closePopout();"
                    " window.W12.closeKpi(); window.W12.closeTour()")
        pg.wait_for_timeout(600)
        pg.click("#btn-tour"); pg.wait_for_timeout(550)
        pg.click("#btn-open-guide"); pg.wait_for_timeout(550)
        pg.evaluate("""() => { const e = document.querySelector(
            '#pfd-svg-folded .pfd-unit[data-unit="R-403"]')
            || document.querySelector('.pfd-unit[data-unit="R-403"]');
          e.dispatchEvent(new MouseEvent('click', {bubbles: true})); }""")
        pg.wait_for_timeout(550)
        STATE_JS = """() => ({popout: !document.getElementById('w12-popout').hidden,
          guide: window.W9Bridge.getState().guideOpen,
          tour: window.W12.state().tourOpen,
          stack: window.W12.state().escStack})"""
        opened = pg.evaluate(STATE_JS)
        pg.keyboard.press("Escape"); pg.wait_for_timeout(350)
        after1 = pg.evaluate(STATE_JS)
        pg.keyboard.press("Escape"); pg.wait_for_timeout(350)
        after2 = pg.evaluate(STATE_JS)
        pg.keyboard.press("Escape"); pg.wait_for_timeout(350)
        after3 = pg.evaluate(STATE_JS)
        check("esc_lifo",
              opened["popout"] and opened["guide"] and opened["tour"]
              and not after1["popout"] and after1["guide"] and after1["tour"]
              and not after2["guide"] and after2["tour"]
              and not after3["tour"],
              {"opened": opened, "esc1": after1, "esc2": after2,
               "esc3": after3})
    except Exception as e:
        check("esc_lifo", False, {"error": str(e)[:200]})

    # ---- slider_arrow_isolated ----
    try:
        pg.evaluate("window.W9Bridge.closeDrawers(); window.W12.closePopout();"
                    " window.W12.closeKpi()")
        pg.wait_for_timeout(300)
        if not pg.evaluate("() => window.W12.state().tourOpen"):
            pg.click("#btn-tour"); pg.wait_for_timeout(400)
        pg.evaluate("window.W12.setTourStep(0)"); pg.wait_for_timeout(300)
        pg.evaluate("document.getElementById('x-slider').focus()")
        before = pg.evaluate("""() => ({x: window.W9Bridge.getState().xVal,
          y: window.W9Bridge.getState().yVal,
          xs: document.getElementById('x-slider').value,
          ys: document.getElementById('y-slider').value,
          step: window.W12.state().tourStep})""")
        pg.keyboard.press("ArrowUp"); pg.wait_for_timeout(300)
        after_up = pg.evaluate("""() => ({x: window.W9Bridge.getState().xVal,
          xs: document.getElementById('x-slider').value,
          step: window.W12.state().tourStep})""")
        pg.keyboard.press("ArrowRight"); pg.wait_for_timeout(400)
        after_right = pg.evaluate("""() => ({x: window.W9Bridge.getState().xVal,
          y: window.W9Bridge.getState().yVal,
          xs: document.getElementById('x-slider').value,
          ys: document.getElementById('y-slider').value,
          step: window.W12.state().tourStep})""")
        check("slider_arrow_isolated",
              after_up["x"] == before["x"] and after_up["xs"] == before["xs"]
              and after_up["step"] == before["step"]
              and after_right["step"] == before["step"] + 1
              and after_right["x"] == before["x"]
              and after_right["y"] == before["y"]
              and after_right["xs"] == before["xs"]
              and after_right["ys"] == before["ys"],
              {"before": before, "after_up": after_up,
               "after_right": after_right})
        shots.append(("tour step via ArrowRight", pg.screenshot()))
    except Exception as e:
        check("slider_arrow_isolated", False, {"error": str(e)[:200]})

    # ---- ui_freeze ----
    try:
        freeze = pg.evaluate("""() => { const dock =
            document.getElementById('pfd-mini-dock');
          return {switcherW: document.getElementById('btn-case-label')
                    .offsetWidth,
            dockH: dock.getBoundingClientRect().height,
            units: document.querySelectorAll(
              '#pfd-svg-stacked .pfd-unit[data-unit]').length,
            streams: new Set([...document.querySelectorAll(
              '#pfd-svg-stacked .pfd-stream-hit')].map(e => e.dataset.sid)).size,
            overflowX: document.documentElement.scrollWidth - innerWidth}; }""")
        check("ui_freeze",
              freeze["switcherW"] == 216 and abs(freeze["dockH"] - 142) < 1
              and freeze["units"] == 31 and freeze["streams"] == 46
              and freeze["overflowX"] == 0,
              freeze)
    except Exception as e:
        check("ui_freeze", False, {"error": str(e)[:200]})

    b.close()

check("console_zero",
      len(out["console_errors"]) == 0 and len(out["page_errors"]) == 0,
      {"console_errors": len(out["console_errors"]),
       "page_errors": len(out["page_errors"])})

import io
imgs = []
for name, data in shots[:8]:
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
print(("PASS" if out["ok"] else "FAIL") + " verify_w12 "
      + str(passed) + "/" + str(total) + " checks; console_errors="
      + str(len(out["console_errors"])) + " page_errors="
      + str(len(out["page_errors"])))
print(json.dumps(out))
`;

const dir = await mkdtemp(path.join(tmpdir(), "w12gate-"));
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

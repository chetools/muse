#!/usr/bin/env python3
"""P28 kill-switch suite: UX-001..UX-010 plus W12-A..W12-E (P28 Wave 1.2) at 1440x900 and 1366x768.

Serves eo_sim/web locally and drives headless Chromium. Each UX item
must PASS at both viewports, with zero console errors overall.
Screenshots go to ~/tmp-muse-logs/<job>/shots/ when JOB_ID is set in
the environment (default job id below).
"""
import functools
import json
import os
import re
import sys
import threading
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

VENV_PY = Path.home() / ".cache/besttake-pw-e2e/venv/bin/python"
WEB = Path(__file__).resolve().parent.parent / "web"
JOB_ID = os.environ.get("P28_JOB_ID", "muse_meo_p28_grade12_ux_lock_20261226_r1")
SHOTS = Path.home() / "tmp-muse-logs" / JOB_ID / "shots"
VIEWPORTS = [(1440, 900), (1366, 768)]
RESULTS = []


def ensure_playwright():
    try:
        import playwright  # noqa: F401
        return
    except ImportError:
        pass
    if VENV_PY.exists() and os.environ.get("P28_PW_REEXEC") != "1":
        os.environ["P28_PW_REEXEC"] = "1"
        os.execv(str(VENV_PY), [str(VENV_PY), os.path.abspath(__file__)] + sys.argv[1:])
    raise SystemExit("playwright unavailable and no venv at " + str(VENV_PY))


def record(ux, viewport, ok, detail):
    RESULTS.append({"ux": ux, "viewport": viewport, "status": "PASS" if ok else "FAIL", "detail": detail})
    print(json.dumps(RESULTS[-1]), flush=True)


class Quiet(SimpleHTTPRequestHandler):
    def log_message(self, *a):
        pass


def serve():
    handler = functools.partial(Quiet, directory=str(WEB))
    srv = ThreadingHTTPServer(("127.0.0.1", 0), handler)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    return srv.server_address[1]


BANNED = re.compile(r"114 pins|662 equations|Step [1-4]\b|Rung 4|Sandbox|Hover Hints|Overlays:|Mole Fraction|\u03a3i zi = 1")


def shot(page, name):
    try:
        session = page.context.new_cdp_session(page)
        result = session.send("Page.captureScreenshot", {"format": "png", "captureBeyondViewport": False})
        import base64
        (SHOTS / name).write_bytes(base64.b64decode(result["data"]))
        return
    except Exception as e:
        print("CDP_SHOT_FAIL", name, str(e)[:120], flush=True)
    try:
        page.screenshot(path=str(SHOTS / name), full_page=False, timeout=10000, animations="disabled")
    except Exception as e:
        print("SHOT_FAIL", name, str(e)[:120], flush=True)


def visible_text(page):
    return page.evaluate("() => document.body.innerText || ''")


def run_viewport(browser, port, w, h, first):
    vp = f"{w}x{h}"
    ctx = browser.new_context(viewport={"width": w, "height": h})
    page = ctx.new_page()
    errors = []
    page.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)
    page.on("pageerror", lambda e: errors.append(str(e)))
    base = f"http://127.0.0.1:{port}/index.html"
    page.goto(base + "#overview", wait_until="load")
    page.wait_for_timeout(2500)

    # UX-001: one header selector, no truncation.
    r = page.evaluate("""() => {
      const hdr = document.querySelector('.topbar');
      const sel = document.getElementById('route-picker');
      const pills = document.querySelector('.tour-personas');
      let trunc = [];
      document.querySelectorAll('.topbar button, .topbar select').forEach(el => {
        if (el.offsetParent !== null && el.scrollWidth > el.clientWidth + 1) trunc.push(el.id || el.textContent.trim());
      });
      return { pickerW: sel ? sel.getBoundingClientRect().width : 0, hdrOk: hdr.scrollWidth <= hdr.clientWidth, selVisible: !!sel && sel.offsetParent !== null,
               pillsHidden: !pills || pills.offsetParent === null, trunc };
    }""")
    picker_w = r.get("pickerW", 0)
    record("UX-001", vp, r["hdrOk"] and r["selVisible"] and r["pillsHidden"] and not r["trunc"], json.dumps(r))

    # UX-002: rung CTAs, no dead copy, Layer 2 hidden.
    r = page.evaluate("""() => {
      const ctas = [...document.querySelectorAll('.p28-rung-cta')].map(b => b.textContent.trim());
      const layer2 = [...document.querySelectorAll('#panel-overview .p23-layer2')];
      const layer2Hidden = layer2.every(d => d.offsetParent === null);
      return { ctas, layer2Hidden, deadCopy: document.body.innerText.includes('launcher cards below') };
    }""")
    want = ["Start Rung 1", "Start Rung 2", "Start Rung 3", "Start Rung 4"]
    record("UX-002", vp, r["ctas"] == want and r["layer2Hidden"] and not r["deadCopy"], json.dumps(r))

    # UX-003: fresh counter reads 0 of 4.
    txt = page.text_content("#p23-progress") or ""
    record("UX-003", vp, txt.strip() == "Rungs visited: 0 of 4.", txt.strip())

    # W12-A (UX-001 parity): Overview shows 4 rung pills, 4 rung cards,
    # and 4 visible Start Rung CTAs in Grade 12.
    r = page.evaluate("""() => {
      const vis = el => !!el && el.offsetParent !== null;
      const pills = [...document.querySelectorAll('.progressive-rungs [data-rung-link]')].filter(vis).map(a => a.textContent.trim());
      const cards = [...document.querySelectorAll('.p23-rung')].filter(vis).map(c => c.id);
      const ctas = [...document.querySelectorAll('.p28-rung-cta')].filter(vis).map(b => b.textContent.trim());
      return { pills, cards, ctas };
    }""")
    w12a_ok = (len(r["pills"]) == 4 and r["pills"][3].startswith("Rung 4")
               and len(r["cards"]) == 4 and "rung-full-plant-eo" in r["cards"]
               and r["ctas"] == ["Start Rung 1", "Start Rung 2", "Start Rung 3", "Start Rung 4"])
    record("W12-A", vp, w12a_ok, json.dumps(r))

    if first:
        shot(page, "01_overview.png")

    # UX-005: Grade 12 subtraction on the simulator.
    page.goto(base + "#simulator", wait_until="load")
    page.wait_for_timeout(2500)
    r = page.evaluate("""() => {
      const vis = s => { const el = document.querySelector(s); return !!el && el.offsetParent !== null; };
      return { progBar: vis('#progressive-ui'), counter: vis('#prog-counter'),
               overlays: vis('#pfd-overlays-controls'), rung4: vis('[data-rung-link="4"]'),
               symbols: vis('.symbols-details'), legendBtn: vis('#p28-legend-btn'),
               fullPlant: vis('#p28-full-plant-link') };
    }""")
    w12_chrome = page.evaluate("""() => {
      const vis = s => { const el = document.querySelector(s); return !!el && el.offsetParent !== null; };
      const hidden = ['#mode-studio', '#tutorial-launcher-top', '#active-inputs-btn', '#undo-btn',
        '#tour-start-btn', '#start-here-toggle', '.pfd-toolbar [data-view="reformer"]',
        '.pfd-toolbar [data-view="synthesis"]', '.pfd-toolbar [data-view="refining"]',
        '.pfd-toolbar [data-view="fit"]', '.pfd-hint', '#progressive-pin-drawer'];
      const kept = ['#reset-btn', '#route-picker', '[data-zoom="in"]', '[data-zoom="out"]',
        '#p28-legend-btn', '#p28-full-plant-link', '[data-p17-tab="overview"]', '[data-p17-tab="simulator"]'];
      const pfdH2 = document.querySelector('.pfd-panel h2');
      return { stillVisible: hidden.filter(vis), missingKept: kept.filter(s => !vis(s)),
               pfdHeader: pfdH2 ? pfdH2.textContent.trim() : '' };
    }""")
    banned_hit = BANNED.search(visible_text(page))
    ok = (not any([r["progBar"], r["counter"], r["overlays"], r["rung4"], r["symbols"]])
          and r["legendBtn"] and r["fullPlant"] and not banned_hit)
    record("UX-005", vp, ok, json.dumps(r) + " banned=" + (banned_hit.group(0) if banned_hit else "none"))

    # Story 1 flow (UX-004, UX-006, UX-007).
    page.goto(base + "#overview", wait_until="load")
    page.wait_for_timeout(1500)
    try:
        page.wait_for_function("() => window.__eo && window.__eo.getState && window.__eo.getState().streams", timeout=30000)
    except Exception:
        pass
    page.evaluate("() => document.querySelector(\"[data-launcher-unit='R-403']\").click()")
    page.wait_for_timeout(2500)
    if first:
        shot(page, "02_story1_load.png")
    else:
        shot(page, "05_1366_load.png")

    r = page.evaluate("""() => {
      const svg = document.querySelector('#pfd svg');
      const conv = document.querySelector("#pfd [data-unit-id='converter']");
      const card = document.getElementById('p28-r403-card');
      const insp = document.getElementById('inspector');
      let bbox = null, vb = null;
      try { const b = conv.getBBox(); bbox = {x:b.x, y:b.y, w:b.width, h:b.height}; } catch(e) {}
      if (svg) { const p = (svg.getAttribute('viewBox')||'').split(/\\s+/).map(Number); vb = {x:p[0], y:p[1], w:p[2], h:p[3]}; }
      let dimmed = 0, dimTotal = 0;
      document.querySelectorAll('#pfd [data-unit-id]').forEach(g => {
        try { const b = g.getBBox(); const cy = b.y + b.height/2;
          if ((cy < 400 || cy > 900) && g.getAttribute('data-unit-id') !== 'converter') { dimTotal++; if (parseFloat(g.style.opacity || '1') <= 0.3) dimmed++; } } catch(e) {}
      });
      vbStr = svg ? (svg.getAttribute('viewBox')||'') : '';
      const leg = document.getElementById('p28-legend-btn');
      const fp = document.getElementById('p28-full-plant-link');
      const lr = leg ? leg.getBoundingClientRect() : null;
      const fr = fp ? fp.getBoundingClientRect() : null;
      const overlap = (lr && fr) ? Math.max(0, Math.min(lr.right, fr.right) - Math.max(lr.left, fr.left)) * Math.max(0, Math.min(lr.bottom, fr.bottom) - Math.max(lr.top, fr.top)) : 0;
      return { bbox, vb, dimmed, dimTotal, scrollY: window.scrollY, vbStr,
               cardTop: card ? card.getBoundingClientRect().top : 9999, overlap,
               cardVisible: !!card && card.offsetParent !== null,
               cardText: card ? card.innerText : '',
               inspHidden: !insp || insp.offsetParent === null || insp.style.display === 'none',
               pfdH: document.getElementById('pfd').getBoundingClientRect().height,
               vh: window.innerHeight };
    }""")
    inside = False
    if r["bbox"] and r["vb"]:
        b, v = r["bbox"], r["vb"]
        inside = (b["x"] >= v["x"] - 1 and b["y"] >= v["y"] - 1
                  and b["x"] + b["w"] <= v["x"] + v["w"] + 1 and b["y"] + b["h"] <= v["y"] + v["h"] + 1
                  and abs((b["x"] + b["w"] / 2) - (v["x"] + v["w"] / 2)) <= 0.3 * v["w"]
                  and abs((b["y"] + b["h"] / 2) - (v["y"] + v["h"] / 2)) <= 0.3 * v["h"])
    ok = (inside and r["cardVisible"] and "Stream 43" not in r["cardText"]
          and "Reactor Temperature" in r["cardText"] and r["dimTotal"] > 0 and r["dimmed"] == r["dimTotal"])
    record("UX-004", vp, ok, json.dumps(r)[:400])
    record("UX-008", vp, r["scrollY"] == 0, "scrollY=" + str(r["scrollY"]))
    story_ctx = {"cardTop": r["cardTop"], "overlap": r["overlap"], "pickerW": picker_w}

    ratio = r["pfdH"] / r["vh"] if r["vh"] else 0
    need = 0.60 if h == 900 else 0.58
    record("UX-006", vp, ratio >= need, f"pfd ratio {ratio:.3f} >= {need}")

    # UX-007: anti-spoiler before drag, reveal after drag >= 5 degC.
    r = page.evaluate("""() => {
      const reveal = document.getElementById('p28-story1-reveal');
      const prompt = document.getElementById('p28-story1-prompt');
      const slider = document.querySelector("[data-prog-pin='converter-t']");
      let label = '';
      if (slider) { const lab = slider.closest('label'); if (lab) label = lab.textContent; }
      const svgB = document.querySelector('#pfd svg');
      return { vbBefore: svgB ? (svgB.getAttribute('viewBox')||'') : '', revealHidden: !!reveal && reveal.hidden, promptVisible: !!prompt && prompt.offsetParent !== null,
               promptText: prompt ? prompt.innerText : '', label };
    }""")
    pre_ok = r["revealHidden"] and r["promptVisible"] and "°C (K)" in r["promptText"] and "Reactor Temperature" in r["label"] and "Converter temperature" not in r["label"]
    rb = page.evaluate("""() => {
      const vis = el => !!el && el.offsetParent !== null;
      const sliders = [...document.querySelectorAll('input[type="range"]')].filter(vis);
      const out = document.querySelector("[data-prog-pin-out='converter-t']");
      const drawer = document.getElementById('progressive-pin-drawer');
      return { n: sliders.length, readout: out ? out.textContent.trim() : '',
               drawerVisible: vis(drawer) };
    }""")
    slider = page.query_selector("[data-prog-pin='converter-t']")
    if slider:
        slider.focus()
        for _ in range(10):
            page.keyboard.press("ArrowRight")
        page.wait_for_timeout(600)
        if first:
            shot(page, "03_story1_drag.png")
        page.wait_for_timeout(2500)
    r2 = page.evaluate("""() => {
      const reveal = document.getElementById('p28-story1-reveal');
      const delta = document.getElementById('p28-story1-delta');
      const take = document.getElementById('p28-story1-takeaway');
      const svgA = document.querySelector('#pfd svg');
      return { vbAfter: svgA ? (svgA.getAttribute('viewBox')||'') : '', revealVisible: !!reveal && !reveal.hidden && reveal.offsetParent !== null,
               delta: delta ? delta.textContent : '', take: take ? take.textContent : '',
               nextBtn: !!document.getElementById('p28-story1-next'), backBtn: !!document.getElementById('p28-story1-back') };
    }""")
    if first:
        shot(page, "04_story1_reveal.png")
    post_ok = (r2["revealVisible"] and "Base" in r2["delta"] and "Now" in r2["delta"] and "Now 255" not in r2["delta"]
               and "Le Chatelier" in r2["take"] and r2["nextBtn"] and r2["backBtn"])
    record("UX-007", vp, pre_ok and post_ok, json.dumps({"pre": r, "post": r2})[:500])
    record("UX-009", vp, bool(r["vbBefore"]) and r["vbBefore"] == r2["vbAfter"],
           "before=" + r["vbBefore"] + " after=" + r2["vbAfter"])
    rc = page.evaluate("""() => {
      const vis = el => !!el && el.offsetParent !== null;
      const sliders = [...document.querySelectorAll('input[type="range"]')].filter(vis);
      const out = document.querySelector("[data-prog-pin-out='converter-t']");
      const msg = document.getElementById('message');
      const badge = document.querySelector("#pfd g.stream[data-stream-id='s20'] .badge-box");
      const btitle = document.querySelector("#pfd g.stream[data-stream-id='s20'] .badge-title");
      let br = null;
      if (badge) { const g = badge.getBoundingClientRect(); br = {left: g.left, top: g.top, right: g.right, bottom: g.bottom}; }
      const pfdH2 = document.querySelector('.pfd-panel h2');
      return { n: sliders.length, readout: out ? out.textContent.trim() : '',
               msg: msg ? msg.textContent.trim() : '', badge: br,
               badgeTitle: btitle ? btitle.textContent.trim() : '',
               pfdHeader: pfdH2 ? pfdH2.textContent.trim() : '' };
    }""")
    w12b_ok = (rb["n"] == 1 and rc["n"] == 1 and not rb["drawerVisible"]
               and "°C (" in rc["readout"] and rc["readout"] != rb["readout"]
               and not rc["readout"].startswith("255"))
    record("W12-B", vp, w12b_ok, json.dumps({"before": rb, "after": rc})[:400])
    w12c_ok = "°C (" in rc["msg"] and not re.search(r"\d+\.\d+\s*K", rc["msg"])
    record("W12-C", vp, w12c_ok, "toast=" + rc["msg"])
    b = rc["badge"]
    badge_ok = (b is not None and b["left"] >= -1 and b["top"] >= -1
                and b["right"] <= w + 1 and b["bottom"] <= h + 1
                and "R-403 effluent" in rc["badgeTitle"])
    w12d_ok = (not w12_chrome["stillVisible"] and not w12_chrome["missingKept"]
               and badge_ok and rc["pfdHeader"] == "Reactor R-403 focus view")
    record("W12-D", vp, w12d_ok, json.dumps({"chrome": w12_chrome, "badge": b,
           "badgeTitle": rc["badgeTitle"], "pfdHeader": rc["pfdHeader"]})[:500])
    vis = visible_text(page)
    banned2 = [s for s in ["Control Volume", "Enthalpy balance", "PSE Internals", "DOF = 0", "Pinned"] if s in vis]
    story2_text = ""
    try:
        page.click("#p28-story1-next", timeout=3000)
        page.wait_for_timeout(1200)
        story2_text = page.evaluate("() => { const c = document.getElementById('p26-story-card'); return c ? c.innerText : ''; }")
    except Exception as e:
        story2_text = "CLICK_FAIL " + str(e)[:100]
    ux010_ok = (story_ctx["overlap"] == 0 and story_ctx["cardTop"] < 250 and story_ctx["pickerW"] >= 170
                and not banned2 and "Beat 1" not in story2_text and bool(story2_text))
    record("UX-010", vp, ux010_ok, json.dumps({"cardTop": story_ctx["cardTop"], "overlap": story_ctx["overlap"],
           "pickerW": story_ctx["pickerW"], "banned": banned2, "story2Beat": "Beat 1" in story2_text})[:400])

    # W12-E: Story 2 (V-402) and Story 3 (T-402) sync the right summary
    # card. The UX-010 step above already clicked Next into Story 2.
    def card_title():
        return page.evaluate("""() => {
          const c = document.getElementById('p28-r403-card');
          if (!c || c.offsetParent === null) return '';
          const h2 = c.querySelector('h2');
          return (h2 ? h2.textContent.trim() : '') + ' || rows=' +
            c.querySelectorAll('.var-row').length;
        }""")
    page.wait_for_timeout(1200)
    title2 = card_title()
    story3_title = ""
    try:
        page.click("[data-p26-next]", timeout=3000)
        page.wait_for_timeout(1800)
        story3_title = card_title()
    except Exception as e:
        story3_title = "CLICK_FAIL " + str(e)[:100]
    # Direct launch from Overview must sync the card too.
    page.goto(base + "#overview", wait_until="load")
    page.wait_for_timeout(1500)
    page.evaluate("() => document.querySelector(\"[data-launcher-unit='V-402']\").click()")
    page.wait_for_timeout(2000)
    title2_direct = card_title()
    w12e_ok = ("V-402" in title2 and "R-403 converter" not in title2 and "rows=3" in title2
               and "T-402" in story3_title and "R-403 converter" not in story3_title and "rows=3" in story3_title
               and "V-402" in title2_direct and "rows=3" in title2_direct)
    record("W12-E", vp, w12e_ok, json.dumps({"story2": title2, "story3": story3_title,
           "story2Direct": title2_direct})[:500])

    record("CONSOLE", vp, not errors, "; ".join(errors[:5]) if errors else "0 console errors")
    ctx.close()
    return errors


def main():
    ensure_playwright()
    from playwright.sync_api import sync_playwright
    SHOTS.mkdir(parents=True, exist_ok=True)
    port = serve()
    all_errors = []
    with sync_playwright() as pw:
        browser = pw.chromium.launch()
        for i, (w, h) in enumerate(VIEWPORTS):
            all_errors += run_viewport(browser, port, w, h, first=(i == 0))
        browser.close()
    ux_ids = [f"UX-00{i}" for i in range(1, 10)] + ["UX-010"] + [f"W12-{c}" for c in "ABCDE"]
    passed = []
    for ux in ux_ids:
        rows = [r for r in RESULTS if r["ux"] == ux]
        if rows and all(r["status"] == "PASS" for r in rows) and len(rows) == len(VIEWPORTS):
            passed.append(ux)
    print(f"UX kill switches: {len(passed)}/15 PASS ({', '.join(passed)})")
    print("Shots: " + ", ".join(sorted(p.name for p in SHOTS.glob("*.png"))))
    sys.exit(0 if len(passed) == 15 and not all_errors else 1)


if __name__ == "__main__":
    main()

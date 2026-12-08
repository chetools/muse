"""Browser QA for mechanical-vapor-recompression-v15.html (Round 2).

Checks the Round 2 fixes V1-V4 plus the standard battery:
V1 Code pre blocks wrap (no horizontal overflow inside any pre);
V2 h2/h3 deferred-render intrinsic size is realistic (not 600 px)
   and a Contents click lands on the named section;
V3 Theory Fig. T4 screenshot for label inspection;
V4 at 390 px the sheet renders at 960 px inside a scrollable
   wrapper (labels legible at that scale, page itself not widened).
Also: boot + ?selftest, precomputed replacement, all-panel
screenshots at 2560 and 390 px. Pyodide CDN mirrored locally.
"""
import json
import mimetypes
import os
import subprocess
import sys
import time

BASE = os.path.expanduser(
    "~/workspace/muse-repo-main/mechanical-vapor-recompression")
CACHE = os.path.expanduser(
    "~/workspace/wasm-verify/cache/pyodide/v0.26.4/full")
SHOTS = os.path.join(BASE, "shots")
os.makedirs(SHOTS, exist_ok=True)
PORT = 8481
PAGE = (f"http://127.0.0.1:{PORT}/dist/"
        "mechanical-vapor-recompression-v15.html")
sys.path.insert(0, os.path.expanduser(
    "~/workspace/.venvs/qa-playwright/lib/python3.12/site-packages"))

from playwright.sync_api import sync_playwright  # noqa: E402


def cdn_route(route):
    name = route.request.url.rsplit("/", 1)[-1].split("?")[0]
    path = os.path.join(CACHE, name)
    if os.path.isfile(path):
        ctype = mimetypes.guess_type(path)[0] or "application/octet-stream"
        if name.endswith(".wasm"):
            ctype = "application/wasm"
        route.fulfill(status=200, content_type=ctype,
                      body=open(path, "rb").read())
    else:
        route.continue_()


def shot(page, path):
    for attempt in (1, 2):
        try:
            page.screenshot(path=path, timeout=90000)
            print("shot", os.path.basename(path), flush=True)
            return
        except Exception:
            if attempt == 2:
                raise
            page.wait_for_timeout(2000)


def main():
    server = subprocess.Popen(
        [sys.executable, "-m", "http.server", str(PORT),
         "--bind", "127.0.0.1"],
        cwd=BASE, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    out = {}
    try:
        time.sleep(1.0)
        with sync_playwright() as pw:
            browser = pw.chromium.launch(args=["--no-sandbox"])
            # ---------- desktop 2560 ----------
            page = browser.new_page(viewport={"width": 2560, "height": 1200})
            errors = []
            page.on("pageerror", lambda e: errors.append(str(e)))
            page.route("**cdn.jsdelivr.net/**", cdn_route)
            page.goto(PAGE, wait_until="domcontentloaded")
            page.wait_for_selector("#panel-process h2", timeout=30000,
                                   state="attached")
            # V2: heading heights before any scrolling (Process panel).
            out["v2_heading_heights"] = page.evaluate(
                """() => [...document.querySelectorAll(
                  '#panel-process h2')].slice(0, 6).map(h => ({
                  t: h.textContent.trim().slice(0, 30),
                  h: Math.round(h.getBoundingClientRect().height)}))""")
            for panel in ("process", "theory", "economics", "safety",
                          "references"):
                page.evaluate("p => document.getElementById('tab-'+p).click()", panel)
                page.wait_for_timeout(500)
                shot(page, os.path.join(SHOTS, f"v15-{panel}-2560.png"))
            # V3: Fig. T4 close-up.
            page.evaluate("document.getElementById('tab-theory').click()")
            page.wait_for_timeout(300)
            page.evaluate(
                "() => document.querySelector('#fig-t4')"
                ".scrollIntoView({block: 'center'})")
            page.wait_for_timeout(600)
            page.query_selector("#fig-t4").screenshot(
                path=os.path.join(SHOTS, "v15-fig-t4-2560.png"))
            # V2: Contents click lands on the named section.
            page.evaluate("document.getElementById('tab-process').click()")
            page.wait_for_timeout(300)
            page.click(".toc a[href='#products-and-battery-limits']")
            page.wait_for_timeout(800)
            out["v2_contents_click"] = page.evaluate(
                """() => { const h = document.getElementById(
                  'products-and-battery-limits');
                  const r = h.getBoundingClientRect();
                  return {headingTop: Math.round(r.top),
                          hash: location.hash}; }""")
            # App: boot, live replacement, selftest flag via run.
            page.evaluate("document.getElementById('tab-app').click()")
            page.wait_for_selector("#chart-lift svg", timeout=30000)
            try:
                page.wait_for_selector("#bootdone:not([hidden])",
                                       timeout=120000)
                out["booted"] = True
            except Exception:
                out["booted"] = False
            before = page.inner_text("#metrics")
            page.fill("#in-lift", "15")
            try:
                page.wait_for_function(
                    "(b) => document.querySelector('#metrics')"
                    ".innerText !== b", timeout=60000, arg=before)
                out["live_replaced"] = True
            except Exception:
                out["live_replaced"] = False
            shot(page, os.path.join(SHOTS, "v15-app-2560.png"))
            # V1: Code panel wrap check at 2560.
            page.evaluate("document.getElementById('tab-code').click()")
            page.wait_for_timeout(600)
            out["v1_code_desktop"] = page.evaluate(
                """() => [...document.querySelectorAll('#panel-code pre')]
                  .map(p => ({sw: p.scrollWidth, cw: p.clientWidth,
                    ws: getComputedStyle(p).whiteSpace}))
                  .reduce((a, p) => ({n: a.n + 1,
                    overflow: a.overflow + (p.sw > p.cw + 2 ? 1 : 0),
                    ws: p.ws}), {n: 0, overflow: 0, ws: ''})""")
            shot(page, os.path.join(SHOTS, "v15-code-2560.png"))
            page.evaluate(
                "() => document.querySelector('#code-walkthrough')"
                ".scrollIntoView()")
            page.wait_for_timeout(500)
            shot(page, os.path.join(SHOTS, "v15-code-walk-2560.png"))
            out["desktop_page_errors"] = errors
            # ---------- phone 390 ----------
            ph = browser.new_page(viewport={"width": 390, "height": 844})
            perr = []
            ph.on("pageerror", lambda e: perr.append(str(e)))
            ph.route("**cdn.jsdelivr.net/**", cdn_route)
            ph.goto(PAGE, wait_until="domcontentloaded")
            ph.wait_for_selector(".sheetwrap svg", timeout=30000)
            ph.wait_for_timeout(500)
            out["v4_sheet_phone"] = ph.evaluate(
                """() => { const w = document.querySelector('.sheetwrap');
                  const svg = w.querySelector('svg');
                  const r = svg.getBoundingClientRect();
                  const hs = [...svg.querySelectorAll('text')]
                    .map(t => t.getBoundingClientRect().height)
                    .filter(h => h > 0); hs.sort((a, b) => a - b);
                  return {svgW: Math.round(r.width),
                    wrapClientW: w.clientWidth,
                    wrapScrollW: w.scrollWidth,
                    pageScrollW: document.documentElement.scrollWidth,
                    labelMedianPx: Math.round(
                      hs[Math.floor(hs.length / 2)] * 100) / 100,
                    labelMinPx: Math.round(hs[0] * 100) / 100}; }""")
            ph.query_selector(".sheetwrap").screenshot(
                path=os.path.join(SHOTS, "v15-sheet-phone.png"))
            shot(ph, os.path.join(SHOTS, "v15-process-390.png"))
            for panel in ("theory", "economics", "safety", "references"):
                ph.evaluate("p => document.getElementById('tab-'+p).click()", panel)
                ph.wait_for_timeout(400)
                shot(ph, os.path.join(SHOTS, f"v15-{panel}-390.png"))
            ph.evaluate("document.getElementById('tab-code').click()")
            ph.wait_for_timeout(500)
            out["v1_code_phone"] = ph.evaluate(
                """() => [...document.querySelectorAll('#panel-code pre')]
                  .map(p => ({sw: p.scrollWidth, cw: p.clientWidth}))
                  .reduce((a, p) => ({n: a.n + 1,
                    overflow: a.overflow + (p.sw > p.cw + 2 ? 1 : 0)}),
                    {n: 0, overflow: 0})""")
            out["phone_page_scrollW"] = ph.evaluate(
                "() => document.documentElement.scrollWidth")
            shot(ph, os.path.join(SHOTS, "v15-code-390.png"))
            ph.evaluate("document.getElementById('tab-app').click()")
            ph.wait_for_selector("#chart-lift svg", timeout=30000)
            ph.wait_for_timeout(400)
            shot(ph, os.path.join(SHOTS, "v15-app-390.png"))
            out["phone_page_errors"] = perr
            # ---------- selftest ----------
            st = browser.new_page(viewport={"width": 1280, "height": 900})
            st.route("**cdn.jsdelivr.net/**", cdn_route)
            st.goto(PAGE + "?selftest=1", wait_until="domcontentloaded")
            try:
                st.wait_for_function(
                    "() => window.SELFTEST !== undefined", timeout=120000)
                out["selftest"] = st.evaluate("() => window.SELFTEST")
            except Exception:
                out["selftest"] = "TIMEOUT"
            browser.close()
    finally:
        server.terminate()
    print(json.dumps(out, indent=2))


if __name__ == "__main__":
    main()

"""Browser QA for mechanical-vapor-recompression-v16.html (Round 2C).

Items under test:
(1) Walkthrough Step 2 computes psat at 78/88 degC (43.56/64.86 kPa,
    ratio 1.489) and Steps 4/5 carry the Theory 5 / Theory 6 and 7
    labels -- read from the rendered Code panel.
(2) Fresh load (no fragment) leaves scrollY = 0 and the H1 on screen
    at 2560 px and at 390 px, sampled before and after runtime boot;
    the same measurement is run on v15 as the defective baseline.
(3) The Code listing's model docstring no longer restates the
    mass-closure claim in full; it points to Theory section 1.
Plus the standard battery: boot + ?selftest, live run replacing the
precomputed display, no page-level overflow, panel screenshots.
Pyodide CDN is served through the local cache mirror.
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
PORT = 8483
V16 = (f"http://127.0.0.1:{PORT}/dist/"
       "mechanical-vapor-recompression-v16.html")
V15 = (f"http://127.0.0.1:{PORT}/dist/"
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


def load_scroll(browser, url, width, height, wait_boot=False):
    """Fresh load, no fragment; sample scrollY over time."""
    page = browser.new_page(viewport={"width": width, "height": height})
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.route("**cdn.jsdelivr.net/**", cdn_route)
    page.goto(url, wait_until="domcontentloaded")
    page.wait_for_selector("#panel-process h2", timeout=30000,
                           state="attached")
    samples = {}
    for label, wait in (("t0", 0), ("t1s", 1000), ("t3s", 2000)):
        if wait:
            page.wait_for_timeout(wait)
        samples[label] = page.evaluate(
            "() => ({y: window.scrollY, hash: location.hash, "
            "h1top: Math.round(document.querySelector('h1')"
            ".getBoundingClientRect().top)})")
    if wait_boot:
        try:
            page.wait_for_selector("#bootdone:not([hidden])",
                                   timeout=120000)
            samples["booted"] = True
        except Exception:
            samples["booted"] = False
        page.wait_for_timeout(1500)
        samples["after_boot"] = page.evaluate(
            "() => ({y: window.scrollY, hash: location.hash, "
            "h1top: Math.round(document.querySelector('h1')"
            ".getBoundingClientRect().top)})")
    samples["errors"] = errors
    return page, samples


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
            # ---- (2) baseline v15 scroll (defective) ----
            for w, h, tag in ((2560, 1200, "2560"), (390, 844, "390")):
                pg, s = load_scroll(browser, V15, w, h)
                out[f"v15_scroll_{tag}"] = s
                pg.close()
            # ---- (2) v16 scroll, desktop, incl. after boot ----
            page, s = load_scroll(browser, V16, 2560, 1200,
                                  wait_boot=True)
            out["v16_scroll_2560"] = s
            page.screenshot(
                path=os.path.join(SHOTS, "v16-process-2560.png"))
            # ---- (1)+(3) Code panel evidence ----
            page.evaluate("document.getElementById('tab-code').click()")
            page.wait_for_timeout(600)
            out["code_checks"] = page.evaluate(
                """() => {
                  const t = document.querySelector('#panel-code')
                    .innerText;
                  const listing = document.querySelector(
                    '#codelisting').textContent;
                  return {
                    step2_out: (t.match(/p1 = psat\\([^)]*\\)[^\\n]*/) || [''])[0],
                    step4_head: (t.match(/Step 4:[^\\n]*/) || [''])[0],
                    step5_head: (t.match(/Step 5:[^\\n]*/) || [''])[0],
                    old_psat_present: t.includes('47.27')
                      || t.includes('psat(80'),
                    docstring_full_claim: listing.includes(
                      'feed is five times'),
                    docstring_pointer: listing.includes(
                      'home of the')
                      && listing.includes('mass-closure'),
                    docstring_old_close: listing.includes(
                      'feed in equals concentrate plus condensate'
                      + ' out exactly')
                  }; }""")
            page.evaluate(
                "() => document.querySelector('#code-walkthrough')"
                ".scrollIntoView()")
            page.wait_for_timeout(500)
            page.screenshot(
                path=os.path.join(SHOTS, "v16-code-walk-2560.png"))
            # ---- live replacement on desktop page ----
            page.evaluate("document.getElementById('tab-app').click()")
            page.wait_for_selector("#chart-lift svg", timeout=30000)
            before = page.inner_text("#metrics")
            page.fill("#in-lift", "15")
            try:
                page.wait_for_function(
                    "(b) => document.querySelector('#metrics')"
                    ".innerText !== b", timeout=60000, arg=before)
                out["live_replaced"] = True
            except Exception:
                out["live_replaced"] = False
            out["precomputed_residue"] = page.evaluate(
                "() => document.querySelector('#panel-app')"
                ".innerText.toLowerCase().includes('precomputed')")
            out["scrollW_2560"] = page.evaluate(
                "() => document.documentElement.scrollWidth")
            page.screenshot(
                path=os.path.join(SHOTS, "v16-app-2560.png"))
            page.close()
            # ---- (2) v16 scroll, phone ----
            ph, s = load_scroll(browser, V16, 390, 844, wait_boot=True)
            out["v16_scroll_390"] = s
            out["scrollW_390"] = ph.evaluate(
                "() => document.documentElement.scrollWidth")
            ph.screenshot(
                path=os.path.join(SHOTS, "v16-process-390.png"))
            ph.close()
            # ---- selftest ----
            st = browser.new_page(viewport={"width": 1280, "height": 900})
            st.route("**cdn.jsdelivr.net/**", cdn_route)
            st.goto(V16 + "?selftest=1", wait_until="domcontentloaded")
            try:
                st.wait_for_function(
                    "() => window.SELFTEST !== undefined", timeout=120000)
                out["selftest"] = st.evaluate("() => window.SELFTEST")
            except Exception:
                out["selftest"] = "TIMEOUT"
            st.close()
            browser.close()
    finally:
        server.terminate()
    print(json.dumps(out, indent=2))


if __name__ == "__main__":
    main()

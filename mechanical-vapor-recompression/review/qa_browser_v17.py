"""Browser QA for mechanical-vapor-recompression-v17.html (Round 2D).

Items under test:
(1) Theory section 7 T-s paragraph: point 1 is the vapour leaving
    the separator at 80 degC / 43.6 kPa, with the 78 degC saturated
    state named as the distinct T_sat; Fig. T4 regenerated with
    point 1 at 80 degC just outside the dome, labelled
    "1 vapour from separator, 80 degC, 43.6 kPa".
(2) Code listing: the run_model docstring Steps sentence states
    the 78/88 degC basis (T_evap - dT_bpe; condensing temperature
    T_evap + dT_tr + dT_loss); the old sentence occurs nowhere.
Plus a light no-regression sample: fresh load leaves scrollY = 0
at 2560 px and 390 px, zero page errors.
Pyodide CDN is served through the local cache mirror.
"""
import mimetypes
import os
import sys

BASE = os.path.expanduser(
    "~/workspace/muse-repo-main/mechanical-vapor-recompression")
CACHE = os.path.expanduser(
    "~/workspace/wasm-verify/cache/pyodide/v0.26.4/full")
SHOTS = os.path.join(BASE, "shots")
os.makedirs(SHOTS, exist_ok=True)
PORT = 8484
URL = (f"http://127.0.0.1:{PORT}/dist/"
       "mechanical-vapor-recompression-v17.html")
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


def main():
    import functools
    import http.server
    import threading
    handler = functools.partial(
        http.server.SimpleHTTPRequestHandler, directory=BASE)
    server = http.server.ThreadingHTTPServer(("127.0.0.1", PORT), handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    try:
        with sync_playwright() as pw:
            browser = pw.chromium.launch()
            for width, height, tag in ((2560, 1440, "2560"),
                                       (390, 844, "390")):
                page = browser.new_page(
                    viewport={"width": width, "height": height})
                errors = []
                page.on("pageerror", lambda e: errors.append(str(e)))
                page.route("**cdn.jsdelivr.net/**", cdn_route)
                page.goto(URL, wait_until="domcontentloaded")
                page.wait_for_selector("#panel-process h2",
                                       timeout=30000, state="attached")
                page.wait_for_timeout(3000)
                fresh = page.evaluate(
                    "() => ({y: window.scrollY, "
                    "sw: document.documentElement.scrollWidth, "
                    "iw: window.innerWidth})")
                print(f"[{tag}] fresh load:", fresh, "errors:", errors)
                # Theory panel: T-s paragraph and Fig. T4.
                page.evaluate("document.getElementById('tab-theory')"
                              ".click()")
                page.wait_for_timeout(800)
                para = page.locator(
                    "#panel-theory p", has_text="Point 1 is the vapour")
                para.first.scroll_into_view_if_needed()
                page.wait_for_timeout(600)
                page.screenshot(
                    path=os.path.join(SHOTS, f"v17-theory-ts-{tag}.png"))
                fig = page.locator("#fig-t4")
                fig.scroll_into_view_if_needed()
                page.wait_for_timeout(600)
                fig.screenshot(
                    path=os.path.join(SHOTS, f"v17-fig-t4-{tag}.png"))
                # Code panel: run_model docstring in the listing.
                page.evaluate("document.getElementById('tab-code')"
                              ".click()")
                page.wait_for_timeout(800)
                doc = page.locator(
                    "#panel-code", has_text="T_evap - dT_bpe")
                # scroll the exact text node into view via JS
                page.evaluate(
                    "() => { const el = [...document.querySelectorAll("
                    "'#panel-code *')].find(e => e.children.length === 0"
                    " && e.textContent.includes('T_evap - dT_bpe'));"
                    " if (el) el.scrollIntoView({block: 'center'}); }")
                page.wait_for_timeout(600)
                page.screenshot(
                    path=os.path.join(SHOTS, f"v17-code-docstring-{tag}"
                                      ".png"))
                print(f"[{tag}] panel errors:", errors)
                page.close()
            browser.close()
    finally:
        server.shutdown()


if __name__ == "__main__":
    main()

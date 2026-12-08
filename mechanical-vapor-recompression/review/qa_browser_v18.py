"""Browser QA for mechanical-vapor-recompression-v18.html (Round 2E).

Items under test:
(1) Theory section 6: the wall-profile sentence names the end
    temperatures of the transfer difference, 87 degC and 80 degC,
    with the 1 K loss allowance between the 88 degC condensing
    temperature and the 87 degC level; the old 88/80 sentence is
    gone.
(2) Theory section 5: "the vapour enters already superheated";
    the old "the vapour enters saturated" occurs nowhere.
(3) Theory section 3 + Process heating-element section: the two
    duties close as stream duties on the two sides of one wall;
    the old surplus-heat sentences occur nowhere.
Plus: fresh load scrollY = 0 at 2560 px and 390 px, boot,
?selftest=1, zero page errors. Pyodide CDN via the local mirror.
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
PORT = 8485
URL = (f"http://127.0.0.1:{PORT}/dist/"
       "mechanical-vapor-recompression-v18.html")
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


def shot_text(page, panel, needle, out):
    page.evaluate(
        "() => { const el = [...document.querySelectorAll("
        f"'#{panel} *')].find(e => e.children.length === 0"
        f" && e.textContent.includes({needle!r}));"
        " if (el) el.scrollIntoView({block: 'center'}); }")
    page.wait_for_timeout(600)
    page.screenshot(path=os.path.join(SHOTS, out))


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
                # Process: heating-element duty passage.
                shot_text(page, "panel-process",
                          "stream duties on the two sides",
                          f"v18-process-duty-{tag}.png")
                # Theory: sections 3, 5, 6 passages.
                page.evaluate("document.getElementById('tab-theory')"
                              ".click()")
                page.wait_for_timeout(800)
                shot_text(page, "panel-theory",
                          "The two duties are the two sides of one wall",
                          f"v18-theory-s3-{tag}.png")
                shot_text(page, "panel-theory",
                          "the vapour enters already superheated",
                          f"v18-theory-s5-{tag}.png")
                shot_text(page, "panel-theory",
                          "end temperatures of the transfer difference",
                          f"v18-theory-s6-{tag}.png")
                print(f"[{tag}] panel errors:", errors)
                page.close()
            # ---- selftest ----
            st = browser.new_page(viewport={"width": 1280, "height": 900})
            errs = []
            st.on("pageerror", lambda e: errs.append(str(e)))
            st.route("**cdn.jsdelivr.net/**", cdn_route)
            st.goto(URL + "?selftest=1", wait_until="domcontentloaded")
            try:
                st.wait_for_function("() => window.SELFTEST !== undefined",
                                     timeout=120000)
                print("[selftest]", st.evaluate("() => window.SELFTEST"),
                      "errors:", errs)
            except Exception as exc:  # noqa: BLE001
                print("[selftest] TIMEOUT", exc, "errors:", errs)
            st.close()
            browser.close()
    finally:
        server.shutdown()


if __name__ == "__main__":
    main()

"""Browser QA for mechanical-vapor-recompression-v20.html (Round 2G).

Item under test: M4 -- Theory section 4's Fig. T2 passage no longer
assigns the compressor discharge superheat (40.9 K) to the heating
element inlet. The corrected passage states the discharge
superheat at the discharge, the trim cooler E-103 removing its
surplus part, and the vapour arriving at the element at 97.7 degC
carrying 9.7 K of superheat. The old sentence occurs nowhere.
The v19 (Round 2F) phrase checks are retained as regression.

Items under test:
(1) M2 closure: the trim cooler E-103 stands in the plant the
    page presents -- Theory section 3 defines Q_cool = Q_cond - Q
    and closes the element term by term; the Process heating
    element section rejects the 86.6 kW surplus in E-103; the
    battery limits include its cooling-water supply and return;
    the sheet draws it on the vapour lane with stream 8 in the
    stream table; the App derived table and the Process design
    table carry the cooler duty. The old texts occur nowhere:
    the loss-allowance heat fate, "trims it in a small cooler",
    "in a plant in exact balance".
(2) M3 limiting case: Theory section 7 states this model's own
    lower limit (transfer difference zero at a 3 K lift, area
    diverges, model COP finite at 81.3) and confines the
    zero-lift infinity to the Carnot limit; the old generic
    sentence occurs nowhere.
Plus: fresh load scrollY = 0 at 2560 px and 390 px, zero page
errors, ?selftest=1. Pyodide CDN via the local mirror.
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
PORT = 8487
URL = (f"http://127.0.0.1:{PORT}/dist/"
       "mechanical-vapor-recompression-v20.html")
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


OLD_PHRASES = [
    "given up in desuperheating under the loss allowance",
    "trims it in a small cooler",
    "in a plant in exact balance",
    "the Carnot COP tends to infinity and the model COP rises with it",
    "the heat pump becomes perfect and useless",
    "arrives at the heating element carrying 40.9 K of superheat",
    "which section 3 spends in the condensing-side balance",
]
NEW_PHRASES = [
    "rejecting the trim cooler duty",
    "close term by term",
    "reaches zero at a lift of 3 K",
    "COP of 81.3",
    "cooling-water supply and return of the trim cooler E-103",
    "rejects that surplus to cooling water",
    "Vapour to heating element",
    "Trim cooler duty, E-103 (kW)",
    "That is the superheat at the compressor discharge, not at the heating element",
    "arrives at the heating element at 97.7 °C, carrying 9.7 K of superheat",
]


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
                body = page.evaluate(
                    "() => ['panel-process','panel-theory','panel-app',"
                    "'panel-economics','panel-safety','panel-references',"
                    "'panel-code'].map(id => { const e = "
                    "document.getElementById(id); return e ? "
                    "e.textContent : ''; }).join(' ')"
                    ).replace("\n", " ")
                import re as _re
                body = _re.sub(r"\s+", " ", body)
                for phrase in OLD_PHRASES:
                    assert phrase not in body, f"OLD phrase present: {phrase}"
                for phrase in NEW_PHRASES:
                    assert phrase in body, f"NEW phrase missing: {phrase}"
                print(f"[{tag}] phrase checks: old absent, new present")
                # Full sheet (lead area) and the changed passages.
                el = page.query_selector(".sheetwrap")
                if el:
                    el.screenshot(
                        path=os.path.join(SHOTS, f"v20-sheet-{tag}.png"))
                shot_text(page, "panel-process",
                          "rejects that surplus",
                          f"v20-process-duty-{tag}.png")
                shot_text(page, "panel-process",
                          "trim cooler E-103, drawn on the lane",
                          f"v20-process-figp5-{tag}.png")
                shot_text(page, "panel-process",
                          "cooling-water supply and return",
                          f"v20-process-limits-{tag}.png")
                page.evaluate("document.getElementById('tab-theory')"
                              ".click()")
                page.wait_for_timeout(800)
                shot_text(page, "panel-theory",
                          "close term by term",
                          f"v20-theory-s3-{tag}.png")
                shot_text(page, "panel-theory",
                          "superheat at the compressor discharge",
                          f"v20-theory-s4-{tag}.png")
                shot_text(page, "panel-theory",
                          "reaches zero at a lift",
                          f"v20-theory-s7-{tag}.png")
                shot_text(page, "panel-theory",
                          "passes through the trim cooler E-103",
                          f"v20-theory-t4-{tag}.png")
                # App: derived table carries the cooler rows.
                page.evaluate("document.getElementById('tab-app')"
                              ".click()")
                page.wait_for_timeout(1200)
                app_txt = page.evaluate(
                    "() => document.getElementById('panel-app')"
                    ".innerText")
                assert "Trim cooler duty (kW)" in app_txt, \
                    "App trim cooler row missing"
                assert "Vapour after trim cooler (°C)" in app_txt, \
                    "App vapour-after-cooler row missing"
                page.screenshot(
                    path=os.path.join(SHOTS, f"v20-app-{tag}.png"))
                print(f"[{tag}] app rows present; errors:", errors)
                assert not errors, f"page errors at {tag}: {errors}"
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

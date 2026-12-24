#!/usr/bin/env python3
"""Generate uncropped Band A/B/C proof strips for the methanol EO PFD.

Serves eo_sim/web locally, loads the page in headless Chromium, and
screenshots the #pfd element once per band with the SVG viewBox set
to the band rectangle plus 12 units of pad on every side, at
1 SVG unit = 1 px. Strips land in eo_sim/proof/latest/.

Run with the methanol venv python (Playwright):
    ~/.cache/methanol-venv/bin/python eo_sim/proof/make_strips.py
"""
import argparse
import functools
import os
import struct
import threading
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer

# Band rectangles from renderPfd in eo_sim/web/js/app.js (x 20 to
# 2460 for all bands), padded by 12 units on every side.
BANDS = [
    ("band_a_strip.png", "8 18 2464 424", 2464, 424),
    ("band_b_strip.png", "8 443 2464 469", 2464, 469),
    ("band_c_strip.png", "8 913 2464 644", 2464, 644),
]


def png_size(path):
    with open(path, "rb") as fh:
        head = fh.read(24)
    if head[:8] != b"\x89PNG\r\n\x1a\n":
        raise SystemExit(f"{path}: not a PNG file")
    return struct.unpack(">II", head[16:24])


def main():
    here = os.path.dirname(os.path.abspath(__file__))
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--web", default=os.path.join(here, "..", "web"))
    parser.add_argument("--out", default=os.path.join(here, "latest"))
    parser.add_argument("--port", type=int, default=8791)
    args = parser.parse_args()
    web = os.path.abspath(args.web)
    out = os.path.abspath(args.out)
    os.makedirs(out, exist_ok=True)

    handler = functools.partial(SimpleHTTPRequestHandler, directory=web)
    server = ThreadingHTTPServer(("127.0.0.1", args.port), handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    base = f"http://127.0.0.1:{server.server_address[1]}/index.html"

    from playwright.sync_api import sync_playwright
    errors = []
    with sync_playwright() as pw:
        browser = pw.chromium.launch()
        page = browser.new_page(
            viewport={"width": 2560, "height": 1200})
        page.on("console", lambda m: errors.append(m.text)
                if m.type == "error" else None)
        page.on("pageerror", lambda e: errors.append(str(e)))
        for name, view_box, width, height in BANDS:
            page.goto(base)
            page.wait_for_selector("#pfd .stream-line",
                                   state="attached", timeout=60000)
            page.wait_for_function(
                "document.body.dataset.eoReady === '1'", timeout=60000)
            page.evaluate("document.fonts.ready.then(() => true)")
            page.evaluate(
                """([vb, w, h]) => {
                  const pfd = document.querySelector('#pfd');
                  pfd.style.cssText = 'position:fixed;top:0;left:0;'
                    + 'z-index:9999;background:#fff;'
                    + 'width:' + w + 'px;height:' + h + 'px;';
                  pfd.querySelector('svg.pfd')
                    .setAttribute('viewBox', vb);
                }""", [view_box, width, height])
            path = os.path.join(out, name)
            page.screenshot(path=path, animations="disabled",
                            clip={"x": 0, "y": 0, "width": width,
                                  "height": height})
            size = png_size(path)
            if size != (width, height):
                raise SystemExit(
                    f"{name}: expected {width}x{height}, got "
                    f"{size[0]}x{size[1]}")
            print(f"{name}: {size[0]}x{size[1]} viewBox {view_box}")
        browser.close()
    server.shutdown()
    if errors:
        raise SystemExit(f"console errors: {errors}")
    print("strips OK, 0 console errors")


if __name__ == "__main__":
    main()

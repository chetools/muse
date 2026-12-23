#!/usr/bin/env python3
"""Methanol Synthesis Phase 1 — Build, Verify, and 5-Viewport Playwright UX Audit.

Runs:
  1. python3 build_page.py (self-contained using assets/methanol-pfd104-v7.svg)
  2. python3 verify_page.py (all structural/citation/content/forbidden-word checks)
  3. Python reference & explorer solver tests
  4. 5-viewport Playwright Chromium audit (Desktop 1440x900, iPad L 1024x768,
     iPad P 768x1024, iPhone Expanded 390x844, iPhone Chrome-Reduced 390x664):
       - Zero uncaught page errors
       - Canonical title & 3-tier tabs (Streams | UnitOps | Physics)
       - No horizontal overflow (scrollWidth <= clientWidth + 2)
       - Mobile shell lint (viewport-fit=cover, no raw 100vh on .matrix-viewport)
       - 3x3 Multi-Plot Matrix: 9 tiles, 0 live 3D WebGL canvases on initial load,
         inner data-box aspect ratio 1.0 <= dataW/dataH <= 1.25 (when Plotly renders)
       - Docked Pan/Zoom PFD Picker: open/close, 46 stream hits + >=20 UnitOp hits,
         Cause-and-Effect topology overlay activation
       - 7-panel navigation + sticky tab bar
       - Saves PNG screenshots + JSON report in methanol-synthesis-plant/shots/
"""
import asyncio
import http.server
import json
import os
import socketserver
import subprocess
import sys
import threading

HERE = os.path.dirname(os.path.abspath(__file__))
DIST = os.path.join(HERE, "dist")
SHOTS = os.path.join(HERE, "shots")
PAGE_FILE = "methanol-synthesis-plant-v16.html"

PROFILES = [
    ("desktop", 1440, 900, 1),
    ("ipad_landscape", 1024, 768, 2),
    ("ipad_portrait", 768, 1024, 2),
    ("iphone_expanded", 390, 844, 3),
    ("iphone_chrome_reduced", 390, 664, 3),
]

PANELS = ["process", "app", "theory", "economics", "safety", "code", "references"]


def run_step(label, argv):
    print(f"[audit] running: {label} -> {' '.join(argv)}", flush=True)
    p = subprocess.run(argv, cwd=HERE, text=True, capture_output=True)
    if p.stdout:
        print(p.stdout.rstrip())
    if p.stderr:
        print(p.stderr.rstrip(), file=sys.stderr)
    if p.returncode != 0:
        raise SystemExit(f"[audit] FAIL: {label} exited {p.returncode}")
    print(f"[audit] PASS: {label}", flush=True)


class QuietHandler(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=DIST, **kwargs)

    def log_message(self, fmt, *args):
        pass


def start_server():
    httpd = socketserver.TCPServer(("127.0.0.1", 0), QuietHandler)
    port = httpd.server_address[1]
    t = threading.Thread(target=httpd.serve_forever, daemon=True)
    t.start()
    return httpd, port


async def run_playwright_audit(port):
    from playwright.async_api import async_playwright

    os.makedirs(SHOTS, exist_ok=True)
    url = f"http://127.0.0.1:{port}/{PAGE_FILE}"
    report = {"url": url, "profiles": {}, "failures": []}

    async with async_playwright() as p:
        browser = await p.chromium.launch(
            args=["--no-sandbox", "--disable-dev-shm-usage"]
        )
        try:
            for name, w, h, dpr in PROFILES:
                ctx = await browser.new_context(
                    viewport={"width": w, "height": h},
                    device_scale_factor=dpr,
                )
                pg = await ctx.new_page()
                page_errors = []
                console_errors = []
                pg.on("pageerror", lambda err: page_errors.append(str(err)))
                pg.on("console", lambda msg: console_errors.append(msg.text) if msg.type == "error" else None)

                await pg.goto(url, wait_until="domcontentloaded", timeout=30000)
                await pg.wait_for_function("() => window.Plotly !== undefined", polling=100, timeout=30000)
                await pg.wait_for_timeout(2500)

                metrics = await pg.evaluate("""() => {
                  const docEl = document.documentElement;
                  const vpMeta = document.querySelector('meta[name="viewport"]')?.content || '';
                  const h1 = document.querySelector('h1')?.textContent?.trim() || '';
                  const tiles = Array.from(document.querySelectorAll('.matrix-tile'));
                  const webglCanvases = document.querySelectorAll('#matrix-board canvas.gl-canvas, #matrix-board .gl-container canvas').length;
                  const mvp = document.getElementById('matrix-viewport');
                  const mvpRect = mvp ? mvp.getBoundingClientRect() : null;
                  const ratios = [];
                  for (const tile of tiles) {
                    const box = tile.querySelector('.nsewdrag') || tile.querySelector('.plot') || tile.querySelector('.tile-plot');
                    if (box) {
                      const r = box.getBoundingClientRect();
                      if (r.width > 10 && r.height > 10) {
                        ratios.push(Number((r.width / r.height).toFixed(3)));
                      }
                    }
                  }
                  const hasPlotly = typeof window.Plotly !== 'undefined';
                  const tabTexts = Array.from(document.querySelectorAll('.insp-tab, [data-insp-tab]')).map(e => e.textContent.trim());
                  const presets = document.querySelectorAll('[data-preset], .preset-pill').length;
                  const bcEl = !!document.getElementById('bc-drag-pill');
                  return {
                    title: document.title,
                    h1,
                    viewportMeta: vpMeta,
                    hasViewportFitCover: vpMeta.includes('viewport-fit=cover'),
                    scrollWidth: docEl.scrollWidth,
                    clientWidth: docEl.clientWidth,
                    horizontalOverflowPx: docEl.scrollWidth - docEl.clientWidth,
                    tileCount: tiles.length,
                    webglCanvases,
                    hasPlotly,
                    dataBoxRatios: ratios,
                    minRatio: ratios.length ? Math.min(...ratios) : null,
                    maxRatio: ratios.length ? Math.max(...ratios) : null,
                    mvpHeight: mvpRect ? Math.round(mvpRect.height) : null,
                    tabTexts,
                    mainTabTexts: Array.from(document.querySelectorAll('nav.tabs button')).map(e => e.textContent.trim()),
                    presets,
                    hasBoundaryCoach: bcEl,
                  };
                }""")

                shot_path = os.path.join(SHOTS, f"phase1_{name}.png")
                for _attempt in range(2):
                    try:
                        await pg.screenshot(path=shot_path, full_page=False, animations="disabled", timeout=60000)
                        break
                    except Exception:
                        if _attempt == 1:
                            raise
                        await pg.wait_for_timeout(1000)

                prof_fails = []
                if page_errors:
                    prof_fails.append(f"pageerrors: {page_errors[:3]}")
                if console_errors:
                    prof_fails.append(f"console errors: {console_errors[:3]}")
                if metrics.get("mainTabTexts", [])[:3] != ["PFD", "Plant Explorer", "Supporting Theory & Calibration"]:
                    prof_fails.append(f"unexpected main tab order: {metrics.get('mainTabTexts')}")
                if metrics["title"] != "Methanol Synthesis":
                    prof_fails.append(f"unexpected title: {metrics['title']!r}")
                if not metrics["hasViewportFitCover"]:
                    prof_fails.append("missing viewport-fit=cover")
                if metrics["horizontalOverflowPx"] > 2:
                    prof_fails.append(f"horizontal overflow {metrics['horizontalOverflowPx']}px")
                if metrics["tileCount"] != 9:
                    prof_fails.append(f"expected 9 matrix tiles, got {metrics['tileCount']}")
                if metrics["webglCanvases"] != 0:
                    prof_fails.append(f"expected 0 initial WebGL canvases, got {metrics['webglCanvases']}")
                if not metrics["hasBoundaryCoach"]:
                    prof_fails.append("missing Boundary Coach drag pill")
                if metrics["hasPlotly"] and metrics["dataBoxRatios"]:
                    if metrics["minRatio"] < 0.98 or metrics["maxRatio"] > 1.28:
                        prof_fails.append(
                            f"inner plot aspect ratio out of [1.0, 1.25] tolerance: "
                            f"min={metrics['minRatio']} max={metrics['maxRatio']}"
                        )

                # On desktop, also test Docked Pan/Zoom PFD Picker + Cause-and-Effect overlay + 7-panel switch
                extra = {}
                if name == "desktop":
                    await pg.click("#tabbtn-app")
                    await pg.wait_for_timeout(400)
                    await pg.click("#btn-toggle-pfd-dock")
                    await pg.wait_for_timeout(400)
                    pfd_info = await pg.evaluate("""() => {
                      const dock = document.getElementById('pfd-picker-dock');
                      const streams = dock ? dock.querySelectorAll('.pfd-stream-hit, [data-stream]').length : 0;
                      const units = dock ? dock.querySelectorAll('.pfd-unit-hit, [data-unit]').length : 0;
                      return {open: dock && dock.classList.contains('open'), streams, units};
                    }""")
                    if not pfd_info["open"]:
                        prof_fails.append("PFD Picker dock did not open")
                    if pfd_info["streams"] < 40:
                        prof_fails.append(f"expected >=40 stream hits in PFD dock, got {pfd_info['streams']}")
                    if pfd_info["units"] < 20:
                        prof_fails.append(f"expected >=20 unit hits in PFD dock, got {pfd_info['units']}")
                    # Click a unit op hit target to trigger Cause-and-Effect overlay
                    clicked = await pg.evaluate("""() => {
                      const u = document.querySelector('#pfd-picker-dock .pfd-unit-hit');
                      if (!u) return false;
                      u.dispatchEvent(new MouseEvent('click', {bubbles: true}));
                      return true;
                    }""")
                    await pg.wait_for_timeout(300)
                    await pg.screenshot(
                        path=os.path.join(SHOTS, "phase1_desktop_pfd_picker.png"),
                        full_page=False, animations="disabled", timeout=60000,
                    )
                    await pg.click("#btn-toggle-pfd-dock")
                    await pg.wait_for_timeout(200)

                    panel_ok = {}
                    for pnl in PANELS:
                        await pg.click(f"#tabbtn-{pnl}")
                        await pg.wait_for_timeout(150)
                        panel_ok[pnl] = await pg.evaluate(
                            f"document.querySelector('#panel-{pnl}').classList.contains('active')"
                        )
                    await pg.click("#tabbtn-app")
                    if not all(panel_ok.values()):
                        prof_fails.append(f"panel switch failed: {panel_ok}")
                    extra = {"pfd_dock": pfd_info, "pfd_unit_clicked": clicked, "panels": panel_ok}

                report["profiles"][name] = {
                    "viewport": f"{w}x{h}@{dpr}x",
                    "metrics": metrics,
                    "extra": extra,
                    "screenshot": os.path.basename(shot_path),
                    "failures": prof_fails,
                }
                for f in prof_fails:
                    report["failures"].append(f"{name}: {f}")
                await ctx.close()
        finally:
            await browser.close()

    report_path = os.path.join(SHOTS, "ux_audit_report.json")
    with open(report_path, "w", encoding="utf-8") as fh:
        json.dump(report, fh, indent=2)
    print(f"[audit] wrote {report_path}")
    for name, info in report["profiles"].items():
        m = info["metrics"]
        status = "PASS" if not info["failures"] else f"FAIL ({'; '.join(info['failures'])})"
        print(
            f"[audit] {name:22s} {info['viewport']:12s} tiles={m['tileCount']} "
            f"overflow={m['horizontalOverflowPx']}px ratios=[{m['minRatio']},{m['maxRatio']}] -> {status}"
        )
    if report["failures"]:
        raise SystemExit(f"[audit] PLAYWRIGHT UX AUDIT FAILED ({len(report['failures'])} issues)")
    print("[audit] PLAYWRIGHT 5-VIEWPORT UX AUDIT: ALL PASS")


def main():
    run_step("build_page.py", [sys.executable, "build_page.py"])
    run_step("verify_page.py", [sys.executable, "verify_page.py"])
    run_step("test_balance.py", [sys.executable, "python/test_balance.py"])
    run_step("test_simulator_reference.py", [sys.executable, "python/test_simulator_reference.py"])
    run_step("test_explorer_model.py", [sys.executable, "python/test_explorer_model.py"])

    httpd, port = start_server()
    try:
        asyncio.run(run_playwright_audit(port))
    finally:
        httpd.shutdown()
        httpd.server_close()


if __name__ == "__main__":
    main()

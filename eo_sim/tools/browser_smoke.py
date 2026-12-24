#!/usr/bin/env python3
"""Headless browser smoke test for eo_sim/web/ (full plant, served
over HTTP because ES modules and the grid worker require it).

Boot -> inspect refined product s43 -> pin methanol purity -> unit lever
(reflux) top of active, singular flow-scale candidate blocked ->
release reflux -> Plotter sweep purity 0.995..0.9995 vs reflux ->
curve + current marker -> shift purity -> live re-solve -> Reset ->
0 console/page errors, desktop + phone.
Screenshots: /tmp/eo_smoke_desktop.png, /tmp/eo_smoke_swap.png,
/tmp/eo_smoke_phone.png. Run with the qa-playwright venv python."""
import os
import sys
import threading
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer

from playwright.sync_api import sync_playwright

HERE = os.path.dirname(os.path.abspath(__file__))
WEB = os.path.join(os.path.dirname(HERE), "web")


class Handler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=WEB, **kwargs)

    def log_message(self, *args):
        pass


_server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
threading.Thread(target=_server.serve_forever, daemon=True).start()
PAGE = f"http://127.0.0.1:{_server.server_address[1]}/index.html"


def main():
    errors = []
    with sync_playwright() as pw:
        browser = pw.chromium.launch()
        page = browser.new_page(viewport={"width": 1440, "height": 900})
        page.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.goto(PAGE)
        page.wait_for_selector("body[data-eo-ready='1']", timeout=30000)
        assert page.get_attribute("body", "data-eo-dof") == "0"
        assert page.get_attribute("body", "data-eo-converged") == "1"
        state = page.evaluate("window.__eo.getState()")
        assert state["converged"] and len(state["pins"]) == 114, len(state["pins"])
        assert len(state["streams"]) == 46
        purity = [v for v in state["variables"] if v["id"] == "s43.z.CH3OH"][0]["value"]
        print(f"boot: DOF 0, 46 streams, s43 z(CH3OH)={purity:.6f}")

        page.evaluate("window.__eo.select('s43')")
        page.wait_for_selector('button[data-pin="s43.z.CH3OH"]')
        page.click('button[data-pin="s43.z.CH3OH"]')
        page.wait_for_selector("#swap-banner.active .candidate-btn")
        assert page.get_attribute("body", "data-eo-dof") == "-1"
        active = page.eval_on_selector_all(
            "#swap-banner .candidate-btn:not(.weak):not(.singular)",
            "els => els.map(e => e.dataset.release)")
        assert active == ["reflux_ratio", "model.t402_wash_water_frac",
                          "model.t402_murphree_eff",
                          "model.t402_distillate_recovery_frac"], active
        singular = page.eval_on_selector_all(
            "#swap-banner .candidate-btn.singular",
            "els => els.map(e => [e.dataset.release, e.disabled, e.textContent])")
        s01 = [s for s in singular if s[0] == "s01.F"]
        assert s01 and s01[0][1] and "Flow scale undetermined" in s01[0][2], s01
        banner = page.inner_text("#swap-banner")
        assert "Unit Operating Levers" in banner, banner[:200]
        assert banner.index("Unit Operating Levers") < banner.index("T-402 R"), banner[:300]
        assert "Model & Calibration Parameters" in banner, banner[:400]
        assert banner.index("Unit Operating Levers") < banner.index(
            "Model & Calibration Parameters"), banner[:400]
        highlighted = page.eval_on_selector_all(
            "#pfd .candidate-owner", "els => els.map(e => e.dataset.owner)")
        print(f"swap mode: active={active}, singular={len(singular)} "
              f"(s01.F blocked), highlighted owners={highlighted}")
        page.screenshot(path="/tmp/eo_smoke_swap.png")

        page.click('#swap-banner button[data-release="reflux_ratio"]')
        page.wait_for_function(
            "document.body.dataset.eoDof === '0' && document.body.dataset.eoConverged === '1'")
        state = page.evaluate("window.__eo.getState()")
        assert "s43.z.CH3OH" in state["pins"] and "reflux_ratio" not in state["pins"]
        print("swap committed: purity pinned, reflux released, re-solved")

        page.evaluate("window.__eo.openPlotter()")
        page.wait_for_selector("#plot-x")
        xopts = page.eval_on_selector_all("#plot-x option", "els => els.map(e => e.value)")
        pins = page.evaluate("window.__eo.getState().pins")
        assert set(xopts) == set(pins), (len(xopts), len(pins))
        assert page.input_value("#plot-x") == "s43.z.CH3OH"
        page.fill("#plot-xmin", "0.995"); page.fill("#plot-xmax", "0.9995")
        page.fill("#plot-n", "21")
        assert page.input_value("#plot-y") == "reflux_ratio", page.input_value("#plot-y")
        page.click("#plot-run")
        page.wait_for_selector("#plot-current-marker", timeout=60000)
        plot = page.evaluate("window.__eo.getPlot()")
        pts = plot["result"]["points"]
        assert len(pts) == 21 and all(q["converged"] for q in pts), pts
        r0 = pts[0]["ys"]["reflux_ratio"]; r1 = pts[-1]["ys"]["reflux_ratio"]
        assert abs(r0 - 1.2163) < 1e-3 and abs(r1 - 1.8296) < 1e-3, (r0, r1)
        status = page.inner_text("#plot-status")
        print(f"plotter: 21/21 converged, reflux {r0:.4f} -> {r1:.4f}, marker ok; {status.strip()}")
        page.screenshot(path="/tmp/eo_smoke_plotter.png")

        page.fill('input[data-edit="s43.z.CH3OH"]', "0.997")
        page.dispatch_event('input[data-edit="s43.z.CH3OH"]', "change")
        page.wait_for_function(
            "Math.abs(window.__eo.getState().variables"
            ".find(v => v.id === 's43.z.CH3OH').value - 0.997) < 1e-9")
        state = page.evaluate("window.__eo.getState()")
        reflux = [v for v in state["variables"] if v["id"] == "reflux_ratio"][0]["value"]
        assert state["converged"] and abs(reflux - 1.55) > 1e-3, reflux
        badge = page.eval_on_selector('[data-owner="s43"]', "e => e.textContent")
        print(f"edit re-solve: purity=0.997, reflux moved to {reflux:.4f}, "
              f"s43 badge: {badge.strip()[:80]}")
        page.screenshot(path="/tmp/eo_smoke_desktop.png")

        page.click("#reset-btn")
        page.wait_for_function(
            "window.__eo.getState().pins.includes('reflux_ratio') && "
            "!window.__eo.getState().pins.includes('s43.z.CH3OH')")
        state = page.evaluate("window.__eo.getState()")
        assert state["dof"] == 0 and state["converged"] and len(state["pins"]) == 114
        print("reset: base case restored")

        phone = browser.new_page(viewport={"width": 390, "height": 844})
        phone.on("pageerror", lambda e: errors.append(str(e)))
        phone.goto(PAGE)
        phone.wait_for_selector("body[data-eo-ready='1']", timeout=30000)
        overflow = phone.evaluate(
            "document.documentElement.scrollWidth - document.documentElement.clientWidth")
        assert overflow <= 0, f"phone horizontal overflow {overflow}px"
        phone.screenshot(path="/tmp/eo_smoke_phone.png")
        browser.close()
    assert not errors, f"console/page errors: {errors}"
    print("browser_smoke PASS (0 console/page errors)")


if __name__ == "__main__":
    sys.exit(main())

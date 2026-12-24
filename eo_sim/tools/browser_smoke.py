#!/usr/bin/env python3
"""Headless browser smoke test for eo_sim/web/index.html (WASM-bound page).

Boot base case -> click crude stream -> pin methanol mole fraction ->
verify swap mode highlights candidates -> release phi -> edit the pinned
composition -> verify live re-solve -> reset -> zero console/page errors.
Screenshots: /tmp/eo_smoke_desktop.png, /tmp/eo_smoke_swap.png,
/tmp/eo_smoke_phone.png. Run with the qa-playwright venv python."""
import os
import sys

from playwright.sync_api import sync_playwright

HERE = os.path.dirname(os.path.abspath(__file__))
PAGE = os.path.join(os.path.dirname(HERE), "web", "index.html")


def main():
    errors = []
    with sync_playwright() as pw:
        browser = pw.chromium.launch()
        page = browser.new_page(viewport={"width": 1440, "height": 900})
        page.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.goto("file://" + PAGE)
        page.wait_for_selector("body[data-eo-ready='1']", timeout=30000)
        assert page.get_attribute("body", "data-eo-dof") == "0"
        assert page.get_attribute("body", "data-eo-converged") == "1"
        pill = page.inner_text("#dof-pill")
        assert "DOF: 0" in pill, pill
        state = page.evaluate("window.__eo.getState()")
        assert state["converged"] and len(state["pins"]) == 13, state["pins"]
        crude_z = [v for v in state["variables"] if v["id"] == "crude.z.CH3OH"][0]["value"]
        print(f"boot: DOF 0 solved, crude z(CH3OH)={crude_z:.6f}")

        page.click('[data-owner="crude"] .badge-box')
        page.wait_for_selector('button[data-pin="crude.z.CH3OH"]')
        page.click('button[data-pin="crude.z.CH3OH"]')
        page.wait_for_selector("#swap-banner.active .candidate-btn")
        assert page.get_attribute("body", "data-eo-dof") == "-1"
        candidates = page.eval_on_selector_all(
            "#swap-banner .candidate-btn", "els => els.map(e => e.dataset.release)")
        assert "phi" in candidates and "fresh.F" in candidates, candidates
        assert "fresh.T" not in candidates, candidates
        dimmed = page.eval_on_selector_all(
            "#pfd .dimmed", "els => els.map(e => e.dataset.owner)")
        print(f"swap mode: {len(candidates)} candidates {candidates}; dimmed owners {dimmed}")
        page.screenshot(path="/tmp/eo_smoke_swap.png")

        page.click('#swap-banner button[data-release="phi"]')
        page.wait_for_function(
            "document.body.dataset.eoDof === '0' && document.body.dataset.eoConverged === '1'")
        state = page.evaluate("window.__eo.getState()")
        assert "crude.z.CH3OH" in state["pins"] and "phi" not in state["pins"], state["pins"]
        print("swap committed: crude.z.CH3OH pinned, phi released, re-solved")

        # Edit the pinned composition upward; phi must move to compensate.
        page.fill('input[data-edit="crude.z.CH3OH"]', "0.89")
        page.dispatch_event('input[data-edit="crude.z.CH3OH"]', "change")
        page.wait_for_function(
            "window.__eo.getState().variables.find(v => v.id === 'crude.z.CH3OH').value > 0.889")
        state = page.evaluate("window.__eo.getState()")
        phi = [v for v in state["variables"] if v["id"] == "phi"][0]["value"]
        assert state["converged"] and abs(phi - 0.036) > 1e-4, phi
        badge = page.eval_on_selector('[data-owner="crude"]', "e => e.textContent")
        print(f"edit re-solve: z(CH3OH)=0.89, phi moved to {phi:.5f}, crude badge: {badge.strip()}")
        page.screenshot(path="/tmp/eo_smoke_desktop.png")

        page.click("#reset-btn")
        page.wait_for_function(
            "window.__eo.getState().pins.includes('phi') && "
            "!window.__eo.getState().pins.includes('crude.z.CH3OH')")
        state = page.evaluate("window.__eo.getState()")
        assert state["dof"] == 0 and state["converged"] and len(state["pins"]) == 13
        print("reset: base case restored")

        phone = browser.new_page(viewport={"width": 390, "height": 844})
        phone.on("pageerror", lambda e: errors.append(str(e)))
        phone.goto("file://" + PAGE)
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

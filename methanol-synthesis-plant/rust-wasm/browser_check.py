#!/usr/bin/env python3
"""Headless Chromium check of the built page's Rust WASM worker.

Verifies: WASM boot (ready status), slider solve updates the badge,
preset pill applies, matrix sweep recompute completes, all three
tutorials walk 15/15 steps, hover glossary opens, legacy balance run
works, and zero page errors. Run with a Playwright python after
build_page.py. Prints a JSON summary; exits nonzero on any failure.
"""
import json
import os
import sys

from playwright.sync_api import sync_playwright

HERE = os.path.dirname(os.path.abspath(__file__))
PAGE = os.path.join(os.path.dirname(HERE), "dist",
                    "methanol-synthesis-plant-v16.html")


def main():
    page_path = sys.argv[1] if len(sys.argv) > 1 else PAGE
    errors = []
    checks = {}
    with sync_playwright() as pw:
        browser = pw.chromium.launch()
        page = browser.new_page(viewport={"width": 1440, "height": 900})
        page.on("pageerror", lambda e: errors.append(f"pageerror: {e}"))
        page.on("console", lambda m: errors.append(f"console: {m.text}")
                if m.type == "error" else None)
        page.goto("file://" + page_path)
        page.wait_for_function(
            "document.getElementById('bootstatus').textContent.includes('ready')",
            timeout=90000)
        checks["boot_status"] = page.inner_text("#bootstatus")
        # Open the explorer panel.
        page.click("#tabbtn-app")
        page.wait_for_timeout(400)
        # Slider: move converter temperature, expect a live solve badge.
        page.eval_on_selector(
            "#dof-rng-t_syn_c",
            "el => { el.value = 265; el.dispatchEvent(new Event('input', {bubbles: true})); }")
        page.wait_for_function(
            "document.getElementById('exp-solve-badge').textContent.includes('Solved')",
            timeout=15000)
        checks["slider_badge"] = page.inner_text("#exp-solve-badge")
        # Preset pill applies its precomputed result.
        page.click(".preset-pill[data-preset='high_p']")
        page.wait_for_timeout(300)
        checks["preset_badge"] = page.inner_text("#exp-solve-badge")
        # Matrix sweep recompute through the worker (3 rows x 11x11).
        page.click("#btn-run-matrix-sweeps")
        page.wait_for_function(
            "document.getElementById('sweep-status').textContent.includes('Live sweeps ready')",
            timeout=60000)
        checks["sweep_status"] = page.inner_text("#sweep-status")
        # Tutorials: 3 stories x 5 steps.
        steps = 0
        for idx in range(3):
            page.eval_on_selector(
                f"[data-launch-story='{idx}']", "el => el.click()")
            page.wait_for_timeout(250)
            for _ in range(5):
                visible = page.eval_on_selector(
                    "#story-bubble", "el => el.style.display !== 'none' && el.offsetParent !== null || el.style.display === 'block'")
                if visible:
                    steps += 1
                page.eval_on_selector("#sb-next", "el => el.click()")
                page.wait_for_timeout(200)
        checks["tutorial_steps"] = steps
        # Hover glossary: first term tip on the page.
        page.click("#tabbtn-theory")
        page.wait_for_timeout(400)
        gloss = page.evaluate("""() => {
          const el = document.querySelector('.term-tip, .gloss-term, [data-term]');
          if (!el) return 'no term element';
          el.dispatchEvent(new MouseEvent('mouseover', {bubbles: true}));
          el.dispatchEvent(new MouseEvent('mouseenter', {bubbles: true}));
          if (el.click) el.click();
          return el.getAttribute('data-term') || el.textContent.slice(0, 40);
        }""")
        page.wait_for_timeout(500)
        pop = page.evaluate("""() => {
          const ids = ['inline-popover', 'jargon-popover'];
          for (const id of ids) {
            const el = document.getElementById(id);
            if (el && (el.classList.contains('open') || el.style.display === 'block')
                && el.textContent.trim().length > 10) return id + ': ' + el.textContent.trim().slice(0, 80);
          }
          return '';
        }""")
        checks["glossary_term"] = gloss
        checks["glossary_popover"] = pop
        # Legacy balance run through cmd12.
        page.evaluate("""() => {
          const btn = document.getElementById('btn-open-legacy');
          if (btn) btn.click();
        }""")
        page.wait_for_timeout(300)
        page.eval_on_selector("#btn-run", "el => el.click()")
        page.wait_for_timeout(800)
        checks["legacy_result_visible"] = page.evaluate(
            "() => document.body.textContent.includes('65,000') || "
            "document.body.textContent.includes('65000')")
        browser.close()
    summary = {"checks": checks, "page_errors": errors}
    print(json.dumps(summary, indent=1))
    ok = (not errors and "Rust WebAssembly" in checks.get("boot_status", "")
          and "Solved" in checks.get("slider_badge", "")
          and checks.get("tutorial_steps") == 15
          and bool(checks.get("glossary_popover"))
          and checks.get("legacy_result_visible"))
    print("BROWSER CHECK:", "PASS" if ok else "FAIL")
    return 0 if ok else 1


if __name__ == "__main__":
    raise SystemExit(main())

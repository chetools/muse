#!/usr/bin/env python3
"""Slice 2 live-EO probe: Tiers 2-4, Scope C/D, spec swaps, DM conflict,
Turton trace, EO workbench unlock. Serves repo root, drives the built
shell harness in headless Chromium against the real eo_core.wasm kernel.
Usage: probe_slice2.py <repo_root> <png_dir>
"""
import functools, http.server, json, subprocess, sys, threading
from pathlib import Path
from playwright.sync_api import sync_playwright

REPO = Path(sys.argv[1]); PNGDIR = Path(sys.argv[2]); PNGDIR.mkdir(parents=True, exist_ok=True)
PORT = 8973; BASE = f"http://127.0.0.1:{PORT}"
HARNESS = REPO / "msq_harness_slice2.html"
subprocess.run([sys.executable, str(REPO/"methanol-synthesis-quest/scripts/build_shell_harness.py"), str(HARNESS)], check=True, capture_output=True, text=True)
fails = []
def check(name, ok, detail=""):
    print(("PASS " if ok else "FAIL ") + name + ((" " + str(detail)) if detail else ""))
    if not ok: fails.append(name)

handler = functools.partial(http.server.SimpleHTTPRequestHandler, directory=str(REPO))
srv = http.server.ThreadingHTTPServer(("127.0.0.1", PORT), handler)
threading.Thread(target=srv.serve_forever, daemon=True).start()
summary = {}
try:
    with sync_playwright() as pw:
        browser = pw.chromium.launch()
        for w, h in [(1440, 900), (1024, 768)]:
            pg = browser.new_page(viewport={"width": w, "height": h})
            errors = []
            pg.on("pageerror", lambda e: errors.append(str(e)))
            pg.add_init_script("window.__MSQ_WASM_URL__ = '/eo_sim/web/eo_core.wasm';")
            pg.goto(BASE + "/msq_harness_slice2.html")
            pg.evaluate("document.querySelector('[data-testid=\"landing-free-explore\"]').click()")
            pg.wait_for_function("document.querySelector('[data-testid=\"eo-solver-status\"]') && document.querySelector('[data-testid=\"eo-solver-status\"]').textContent === 'solved'", timeout=30000)
            def counts():
                return pg.evaluate("""() => {
                  const units = [...document.querySelectorAll('svg[data-testid="pfd-root"] g.unit[data-equipment-tag]')].filter(g=>!g.classList.contains('pfd-faded')).length;
                  const streams = [...document.querySelectorAll('svg[data-testid="pfd-root"] g.stream[data-stream-id]')].filter(g=>!g.classList.contains('pfd-faded')).length;
                  const badge = document.querySelector('[data-testid="pfd-boundary-badge"]').textContent;
                  return {units, streams, badge}; }""")
            # Scope C
            pg.locator('[data-testid="pfd-scope-c"]').first.click(); pg.wait_for_timeout(300)
            c = counts(); check(f"scopeC_counts_{w}", c["units"] == 21 and c["streams"] == 30, c)
            check(f"scopeC_badge_{w}", "Boundary Feed: S-17 Fixed" in c["badge"], c["badge"])
            # Plots tab + tiers
            pg.locator('button[data-testid="msq-tab-plots"]').click(); pg.wait_for_timeout(200)
            for tier, sel in [(2, "tier2-hero"), (3, "tier3-array"), (4, "tier4-dynamic")]:
                pg.locator(f'[data-testid="plot-tier-{tier}"]').click(); pg.wait_for_timeout(250)
                wrap = pg.locator('[data-testid="slice2-plots"]')
                check(f"tier{tier}_present_{w}", pg.locator(f'[data-testid="{sel}"]').count() == 1, "")
                check(f"tier{tier}_attrs_{w}", wrap.get_attribute("data-plot-tier") == str(tier) and 640 <= int(wrap.get_attribute("data-transition-ms")) <= 880, wrap.get_attribute("data-transition-ms"))
                if tier == 3:
                    check(f"tier3_panels_{w}", pg.locator('[data-testid="tier3-panel-3"]').count() == 1 and pg.locator('[data-testid="var3-nominal-pill"]').count() == 1, "")
            # back to tier 4 for var3 + grid
            pg.locator('[data-testid="plot-tier-4"]').click(); pg.wait_for_timeout(250)
            check(f"tier4_panels_{w}", pg.locator('[data-testid="tier4-panel-3"]').count() == 1, "")
            check(f"tier4_color_locked_{w}", pg.locator('[data-testid="tier4-panel-0"]').get_attribute("data-color-locked") == "true", "")
            pg.evaluate("""() => { const el = document.querySelector('[data-testid="var3-slider"]'); el.value = '0.9'; el.dispatchEvent(new Event('input', {bubbles:true})); }""")
            pg.wait_for_timeout(300)
            check(f"var3_slider_{w}", pg.locator('[data-testid="var3-value"]').inner_text().strip() == "0.9", pg.locator('[data-testid="var3-value"]').inner_text())
            pg.wait_for_function("document.querySelector('[data-testid=\"grid-stage\"]') && document.querySelector('[data-testid=\"grid-stage\"]').textContent === '15x15'", timeout=8000)
            check(f"grid_progressive_15x15_{w}", True, pg.locator('[data-testid="grid-stage"]').get_attribute("data-grid-points"))
            # unfold/collapse back 4->1->2
            pg.locator('[data-testid="plot-tier-1"]').click(); pg.wait_for_timeout(150)
            pg.locator('[data-testid="plot-tier-2"]').click(); pg.wait_for_timeout(150)
            check(f"tier_collapse_unfold_{w}", pg.locator('[data-testid="tier2-hero"]').count() == 1, "")
            if w == 1440:
                # screenshots: Scope C Tier 4 (re-apply scope C, tier 4)
                pg.locator('[data-testid="plot-tier-4"]').click(); pg.wait_for_timeout(400)
                for (ww, hh, name) in [(1440, 900, "msq-slice2_scopeC-tier4_1440x900.png"), (1024, 768, "msq-slice2_scopeC-tier4_1024x768.png")]:
                    pg.set_viewport_size({"width": ww, "height": hh}); pg.wait_for_timeout(300); pg.screenshot(path=str(PNGDIR/name))
                pg.set_viewport_size({"width": 1440, "height": 900}); pg.wait_for_timeout(200)
            # Spec swaps + DOF + DM (Tab 1)
            pg.locator('button[data-testid="msq-tab-specs"]').click(); pg.wait_for_timeout(200)
            check(f"dof_present_{w}", "DOF: 0" in pg.locator('[data-testid="dof-count"]').inner_text(), pg.locator('[data-testid="dof-count"]').inner_text())
            pg.locator('[data-testid="spec-swap-year2"]').click(); pg.wait_for_timeout(150)
            check(f"swap_year2_{w}", "Swapped" in pg.locator('[data-testid="swap-year2-state"]').inner_text(), pg.locator('[data-testid="swap-year2-state"]').inner_text())
            pg.locator('[data-testid="spec-swap-year4"]').click(); pg.wait_for_timeout(150)
            check(f"swap_year4_{w}", "Swapped" in pg.locator('[data-testid="swap-year4-state"]').inner_text(), "")
            check(f"dm_present_{w}", "Dulmage-Mendelsohn" in pg.locator('[data-testid="dm-decomposition"]').inner_text(), "")
            # Conflict + freeze + undo
            pg.locator('[data-testid="spec-swap-conflict"]').click(); pg.wait_for_timeout(250)
            check(f"conflict_banner_{w}", pg.locator('[data-testid="structural-conflict"]').count() == 1 and "STRUCTURAL_CONFLICT" in pg.locator('[data-testid="structural-conflict"]').inner_text(), "")
            fr = pg.evaluate("""() => { const a=document.querySelector('section.msq-docked-panel[data-testid="msq-tab-plots"]'); const b=document.querySelector('section.msq-docked-panel[data-testid="msq-tab-sizing"]'); return {plots: a.getAttribute('data-frozen')+'/'+a.getAttribute('data-state'), sizing: b.getAttribute('data-frozen')+'/'+b.getAttribute('data-state')}; }""")
            check(f"conflict_freeze_last_valid_{w}", fr == {"plots": "true/Last Valid", "sizing": "true/Last Valid"}, fr)
            pg.locator('[data-testid="undo-last-swap"]').click(); pg.wait_for_timeout(300)
            check(f"conflict_undo_{w}", pg.locator('[data-testid="structural-conflict"]').count() == 0, "")
            # Turton trace (Tab 4)
            pg.locator('button[data-testid="msq-tab-sizing"]').click(); pg.wait_for_timeout(300)
            check(f"turton_trace_{w}", pg.locator('[data-testid="turton-trace-step"]').count() >= 1 and pg.locator('[data-testid="turton-cbm-value"]').count() == 1, pg.locator('[data-testid="turton-trace-step"]').count())
            # Scope D + EO workbench
            pg.locator('[data-testid="pfd-scope-d"]').first.click(); pg.wait_for_timeout(400)
            d = counts(); check(f"scopeD_counts_{w}", d["units"] == 31 and d["streams"] == 46, d)
            check(f"scopeD_badge_{w}", "S-01" in d["badge"], d["badge"])
            eo = pg.locator('[data-zone="eo-native-workbench"]')
            check(f"eo_workbench_unlocked_{w}", eo.get_attribute("data-unlocked") == "true" and pg.locator('[data-testid="eo-workbench-content"]').is_visible(), eo.get_attribute("data-unlocked"))
            if w == 1440:
                pg.evaluate("document.querySelector('[data-zone=\"eo-native-workbench\"]').scrollIntoView()"); pg.wait_for_timeout(300)
                for (ww, hh, name) in [(1440, 900, "msq-slice2_scopeD-eo-workbench_1440x900.png"), (1024, 768, "msq-slice2_scopeD-eo-workbench_1024x768.png")]:
                    pg.set_viewport_size({"width": ww, "height": hh}); pg.wait_for_timeout(250); pg.screenshot(path=str(PNGDIR/name))
                pg.set_viewport_size({"width": 1440, "height": 900})
            sw = pg.evaluate("() => ({sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth})")
            check(f"no_h_overflow_{w}x{h}", sw["sw"] <= sw["cw"], sw)
            check(f"zero_page_errors_{w}x{h}", not errors, errors)
            summary[f"{w}x{h}"] = {"scopeC": c, "scopeD": d, "overflow": sw, "errors": errors}
            pg.close()
        browser.close()
finally:
    srv.shutdown(); HARNESS.unlink(missing_ok=True)
print("PROBE_SUMMARY", json.dumps(summary))
print("SLICE2_PROBE", "FAIL " + ",".join(fails) if fails else "PASS")
sys.exit(1 if fails else 0)

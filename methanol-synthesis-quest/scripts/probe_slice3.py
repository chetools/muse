#!/usr/bin/env python3
"""Slice 3 live-EO probe: Tiers 5-6, full catalog & bottom bar, PhD Full EO parity.
Usage: probe_slice3.py <repo_root> <png_dir>"""
import functools, http.server, json, subprocess, sys, threading
from pathlib import Path
from playwright.sync_api import sync_playwright
REPO = Path(sys.argv[1]); PNGDIR = Path(sys.argv[2]); PNGDIR.mkdir(parents=True, exist_ok=True)
PORT = 8974; BASE = f"http://127.0.0.1:{PORT}"
HARNESS = REPO / "msq_harness_slice3.html"
subprocess.run([sys.executable, str(REPO/"methanol-synthesis-quest/scripts/build_shell_harness.py"), str(HARNESS)], check=True, capture_output=True, text=True)
fails = []
def check(name, ok, detail=""):
    print(("PASS " if ok else "FAIL ") + name + ((" " + str(detail)) if detail else ""))
    if not ok: fails.append(name)
handler = functools.partial(http.server.SimpleHTTPRequestHandler, directory=str(REPO))
srv = http.server.ThreadingHTTPServer(("127.0.0.1", PORT), handler)
threading.Thread(target=srv.serve_forever, daemon=True).start()
try:
    with sync_playwright() as pw:
        browser = pw.chromium.launch()
        for w, h in [(1440, 900), (1024, 768)]:
            pg = browser.new_page(viewport={"width": w, "height": h})
            errors = []
            pg.on("pageerror", lambda e: errors.append(str(e)))
            pg.add_init_script("window.__MSQ_WASM_URL__ = '/eo_sim/web/eo_core.wasm';")
            pg.goto(BASE + "/msq_harness_slice3.html")
            pg.screenshot()  # warm-up: forces first compositor frame so rAF-driven click stability works in headless shell
            pg.evaluate("document.querySelectorAll('[data-testid=\"landing-free-explore\"]')[0].click()")
            pg.wait_for_function("document.querySelector('[data-testid=\"eo-solver-status\"]') && document.querySelector('[data-testid=\"eo-solver-status\"]').textContent === 'solved'", timeout=30000)
            # Scope C polished 2-band (src viewBox 540,445,1900,1100; harness counts)
            pg.locator('[data-testid="pfd-scope-c"]').first.click(); pg.wait_for_timeout(300)
            c = pg.evaluate("""() => { const units=[...document.querySelectorAll('svg[data-testid="pfd-root"] g.unit[data-equipment-tag]')].filter(g=>!g.classList.contains('pfd-faded')).length; const streams=[...document.querySelectorAll('svg[data-testid="pfd-root"] g.stream[data-stream-id]')].filter(g=>!g.classList.contains('pfd-faded')).length; return {units, streams}; }""")
            check(f"scopeC_counts_{w}", c["units"] == 21 and c["streams"] == 30, c)
            pg.screenshot(path=str(PNGDIR/f"msq-slice3_scopeC-2band_{w}x{h}.png"))
            # Plots tiers 5-6
            pg.locator('button[data-testid="msq-tab-plots"]').click(); pg.wait_for_timeout(200)
            pg.locator('[data-testid="plot-tier-5"]').click(); pg.wait_for_timeout(250)
            wrap = pg.locator('[data-testid="slice2-plots"]')
            check(f"tier5_present_{w}", pg.locator('[data-testid="tier5-strategic"]').count() == 1 and pg.locator('[data-testid="tier5-cell-2-panel-3"]').count() == 1, "")
            check(f"tier5_global_{w}", pg.locator('[data-testid="tier5-strategic"]').get_attribute("data-global-scale") == "true" and pg.locator('[data-testid="tier5-cell-0-panel-0"]').get_attribute("data-color-min") == pg.locator('[data-testid="tier5-cell-2-panel-3"]').get_attribute("data-color-min"), "")
            check(f"tier5_transition_{w}", wrap.get_attribute("data-plot-tier") == "5" and 640 <= int(wrap.get_attribute("data-transition-ms")) <= 880, wrap.get_attribute("data-transition-ms"))
            pg.locator('[data-testid="plot-tier-6"]').click(); pg.wait_for_timeout(250)
            check(f"tier6_present_{w}", pg.locator('[data-testid="tier6-matrix"]').count() == 1 and pg.locator('[data-testid="tier6-cell-2-2-panel-3"]').count() == 1, "")
            check(f"tier6_global_text_{w}", pg.locator('[data-testid="tier6-global-scale"]').inner_text().strip() == "Global scale: all 9 cases", pg.locator('[data-testid="tier6-global-scale"]').inner_text())
            check(f"tier6_local_forbidden_{w}", pg.locator('[data-testid="tier6-matrix"]').get_attribute("data-local-scale") == "forbidden", "")
            pg.evaluate("""() => { const el = document.querySelector('[data-testid="tier6-matrix"] [data-testid="var3-slider"]'); el.value='0.9'; el.dispatchEvent(new Event('input',{bubbles:true})); }""")
            pg.wait_for_timeout(300)
            check(f"tier6_var3_{w}", pg.locator('[data-testid="tier6-matrix"] [data-testid="var3-value"]').inner_text().strip() == "0.9", "")
            pg.screenshot(path=str(PNGDIR/f"msq-slice3_tier6-matrix_{w}x{h}.png"))
            # bidirectional collapse/unfold 6->1->6 with PFD lockstep
            pg.locator('[data-testid="plot-tier-1"]').click(); pg.wait_for_timeout(200)
            check(f"collapse_to_1_{w}", pg.locator('[data-testid="slice2-plots"]').get_attribute("data-plot-tier") == "1", "")
            pg.locator('[data-testid="plot-tier-6"]').click(); pg.wait_for_timeout(200)
            check(f"unfold_to_6_{w}", pg.locator('[data-testid="tier6-matrix"]').count() == 1 and pg.locator('[data-zone="pfd-stage"]').get_attribute("data-plot-tier") == "6", pg.locator('[data-zone="pfd-stage"]').get_attribute("data-plot-tier"))
            # Catalog: 31 paths, 20 scenarios, 4 chapters, recall links
            check(f"catalog_paths_{w}", pg.locator("[data-testid^='catalog-path-']").count() == 31, pg.locator("[data-testid^='catalog-path-']").count())
            check(f"catalog_scenarios_{w}", pg.locator("[data-testid^='catalog-scenario-']").count() == 20, pg.locator("[data-testid^='catalog-scenario-']").count())
            check(f"catalog_chapters_{w}", pg.locator("[data-testid^='catalog-chapter-']").count() == 4, "")
            check(f"catalog_recall_{w}", pg.locator("[data-testid^='recall-']").count() >= 23 and "Recall from Earlier Tier" in pg.locator('[data-testid="recall-Y2-01"]').inner_text(), pg.locator("[data-testid^='recall-']").count())
            # 4-tier live-EO traversal via catalog
            for pid, tk in [("G12-01","grade_12"),("Y2-01","year_2"),("Y4-01","year_4"),("PHD-01","phd")]:
                pg.locator(f'[data-testid="catalog-path-{pid}"]').click(); pg.wait_for_timeout(400)
                bb = pg.locator('[data-testid="msq-bottom-bar"]')
                check(f"bottombar_{pid}_{w}", bb.get_attribute("data-path") == pid and bb.get_attribute("data-chapter") == tk and pg.locator('[data-testid="bottom-bar-link"]').get_attribute("href") == f"#free/{tk}/{pid}", (bb.get_attribute("data-mode"), bb.get_attribute("data-chapter"), bb.get_attribute("data-path")))
                check(f"live_eo_{pid}_{w}", pg.locator('[data-testid="eo-solver-status"]').inner_text().strip() == "solved", "")
            # PhD Full EO parity (now on PHD-01, Scope D)
            eo = pg.locator('[data-zone="eo-native-workbench"]')
            check(f"phd_eo_unlocked_{w}", eo.get_attribute("data-unlocked") == "true" and eo.get_attribute("data-full-eo-mode") == "true", (eo.get_attribute("data-unlocked"), eo.get_attribute("data-full-eo-mode")))
            check(f"phd_counts_{w}", "114 Fixed" in pg.locator('[data-testid="eo-workbench-counts"]').inner_text() and "776 variables" in pg.locator('[data-testid="eo-workbench-counts"]').inner_text(), "")
            check(f"phd_dof_dm_{w}", "DOF: 0" in pg.locator('[data-testid="eo-workbench-dof"]').inner_text() and "Dulmage-Mendelsohn" in pg.locator('[data-testid="eo-workbench-dm"]').inner_text(), "")
            check(f"phd_diag_{w}", "ILL_CONDITIONED" in pg.locator('[data-testid="eo-diagnostics"]').inner_text() and "TURNING_POINT_FOLD" in pg.locator('[data-testid="eo-diagnostics"]').inner_text(), "")
            check(f"phd_t402_{w}", pg.locator('[data-testid="eo-t402-n"]').input_value() == "60" and pg.locator('[data-testid="eo-mccabe-inset"]').count() == 1, pg.locator('[data-testid="eo-t402-n"]').input_value())
            tac = pg.locator('[data-testid="eo-tac-objective"]').inner_text().strip()
            check(f"phd_tac_{w}", tac.isdigit() and int(tac) > 0, tac)
            check(f"phd_fehe_{w}", "FEHE pinch" in pg.locator('[data-testid="eo-fehe-pinch"]').inner_text(), "")
            pg.locator('[data-testid="eo-full-mode"]').click(); pg.wait_for_timeout(300)
            check(f"phd_stream_table_{w}", pg.locator('[data-testid="eo-stream-row"]').count() == 46, pg.locator('[data-testid="eo-stream-row"]').count())
            check(f"phd_unit_table_{w}", pg.locator('[data-testid="eo-unit-row"]').count() == 31, pg.locator('[data-testid="eo-unit-row"]').count())
            check(f"phd_model_params_{w}", pg.locator('[data-testid="eo-model-param"]').count() >= 5, pg.locator('[data-testid="eo-model-param"]').count())
            pg.evaluate("document.querySelector('[data-zone=\"eo-native-workbench\"]').scrollIntoView()"); pg.wait_for_timeout(300)
            pg.screenshot(path=str(PNGDIR/f"msq-slice3_phd-full-eo_{w}x{h}.png"))
            sw = pg.evaluate("() => ({sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth})")
            check(f"no_h_overflow_{w}x{h}", sw["sw"] <= sw["cw"], sw)
            check(f"zero_page_errors_{w}x{h}", not errors, errors)
            pg.close()
        browser.close()
finally:
    srv.shutdown(); HARNESS.unlink(missing_ok=True)
print("SLICE3_PROBE", "FAIL " + ",".join(fails) if fails else "PASS")
sys.exit(1 if fails else 0)

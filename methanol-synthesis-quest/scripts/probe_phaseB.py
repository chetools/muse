#!/usr/bin/env python3
"""Phase B dual-perturbation live-EO probe.

Serves the repo root over HTTP, opens the built shell harness in headless
Chromium, and perturbs two distinct Fixed variables on the real
eo_core.wasm kernel through the page's own RealEOSolverAdapter wiring:
  1. phi (purge fraction) 0.036 -> 0.050
  2. reflux_ratio 1.55 -> 1.95
After each perturbation it verifies that the Calculated outputs moved,
and after the reflux perturbation that the Rating Mode T-402 jet flood
re-rates into the SOL-T402-FLOOD amber band and the PFD T-402 halo
follows. Any page error fails the probe.

Usage: probe_phaseB.py <repo_root> <harness_url_path>
"""
import json
import sys

from playwright.sync_api import sync_playwright

REPO = sys.argv[1]
PATH = sys.argv[2]
PORT = 8971
BASE = f"http://127.0.0.1:{PORT}"

fails = []


def check(name, ok, detail=""):
    print(("PASS " if ok else "FAIL ") + name + ((" " + str(detail)) if detail else ""))
    if not ok:
        fails.append(name)


def snap(pg):
    def t(testid):
        el = pg.locator(f'[data-testid="{testid}"]')
        return el.inner_text().strip() if el.count() else None
    return {
        "purity": t("eo-calc-s43-purity"),
        "prod_flow_s43": t("eo-calc-s43-flow"),
        "loop_flow_s18": t("eo-calc-s18-flow"),
        "inerts": t("eo-calc-loop-inerts"),
        "bottoms_flow_s42": t("eo-calc-s42-flow"),
        "rating_flood_pct": t("eo-rating-flood"),
        "halo": pg.locator('[data-testid="eo-sol-halo"]').get_attribute("data-halo"),
    }


def set_range(pg, testid, value):
    pg.evaluate(
        """([tid, v]) => { const el = document.querySelector('[data-testid="' + tid + '"]');
        el.value = v; el.dispatchEvent(new Event('input', { bubbles: true })); }""",
        [testid, str(value)],
    )


with sync_playwright() as pw:
    browser = pw.chromium.launch()
    pg = browser.new_page(viewport={"width": 1280, "height": 800})
    errors = []
    pg.on("pageerror", lambda e: errors.append(str(e)))
    pg.add_init_script("window.__MSQ_WASM_URL__ = '/eo_sim/web/eo_core.wasm';")
    pg.goto(BASE + PATH)
    pg.locator('[data-testid="landing-free-explore"]').first.click()
    pg.wait_for_function(
        "document.querySelector('[data-testid=\"eo-solver-status\"]') "
        "&& document.querySelector('[data-testid=\"eo-solver-status\"]').textContent === 'solved'",
        timeout=20000,
    )
    base = snap(pg)
    check("base_state_solved_from_real_eo", base["purity"] is not None and abs(float(base["purity"]) - 0.99851144) < 1e-6, base)

    # Perturbation 1: phi 0.036 -> 0.050 (Fixed, purge-splitter unit lever).
    set_range(pg, "eo-fixed-phi", 0.05)
    pg.wait_for_function(
        "document.querySelector('[data-testid=\"eo-calc-s18-flow\"]').textContent !== "
        + json.dumps(base["loop_flow_s18"]),
        timeout=20000,
    )
    after_phi = snap(pg)
    check("phi_perturbation_recalculated", after_phi["loop_flow_s18"] != base["loop_flow_s18"]
          and after_phi["prod_flow_s43"] != base["prod_flow_s43"], after_phi)

    # Perturbation 2: reflux_ratio 1.55 -> 1.95 (Fixed, T-402 unit lever).
    set_range(pg, "eo-fixed-reflux_ratio", 1.95)
    pg.wait_for_function(
        "document.querySelector('[data-testid=\"eo-rating-flood\"]').textContent === '83.9'",
        timeout=20000,
    )
    after_reflux = snap(pg)
    check("reflux_perturbation_recalculated", after_reflux["purity"] != after_phi["purity"], after_reflux)
    check("rating_mode_flood_rerated_amber", after_reflux["rating_flood_pct"] == "83.9"
          and after_reflux["halo"] == "amber", after_reflux)
    halo_cls = pg.locator('[data-testid="pfd-halo-T-402"]').get_attribute("class") or ""
    check("pfd_sol_halo_updated", "pfd-halo-amber" in halo_cls, halo_cls)

    # Tab 3 / Tab 4 surfaces carry the same Rating Mode flood.
    pg.locator('button[data-testid="msq-tab-safety"]').click()
    t3 = pg.locator('[data-testid="tab3-rating-flood"]')
    check("tab3_rating_flood", t3.count() == 1 and t3.inner_text().strip() == "83.9",
          t3.inner_text() if t3.count() else "missing")
    pg.locator('button[data-testid="msq-tab-sizing"]').click()
    t4f = pg.locator('[data-testid="tab4-rating-flood"]')
    t4d = pg.locator('[data-testid="tab4-design-d"]')
    check("tab4_rating_and_design", t4f.count() == 1 and t4f.inner_text().strip() == "83.9"
          and t4d.count() == 1 and float(t4d.inner_text()) > 0,
          {"flood": t4f.inner_text() if t4f.count() else None,
           "design_D_c_m": t4d.inner_text() if t4d.count() else None})

    check("zero_page_errors", not errors, errors)
    print("PROBE_STATES", json.dumps({"base": base, "after_phi": after_phi, "after_reflux": after_reflux}))
    browser.close()

print("PHASEB_PROBE", "FAIL " + ",".join(fails) if fails else "PASS")
sys.exit(1 if fails else 0)

#!/usr/bin/env python3
"""Round 4 Track A Verification Suite (R4-1, R4-2, R4-3, R4-6) for Methanol Workbench."""
from __future__ import annotations

import functools
import mimetypes
import re
import sys
import threading
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any

from playwright.sync_api import sync_playwright

mimetypes.add_type("application/javascript", ".js")
mimetypes.add_type("application/javascript", ".mjs")
mimetypes.add_type("application/wasm", ".wasm")


class QuietHandler(SimpleHTTPRequestHandler):
    def log_message(self, format: str, *args: Any) -> None:
        pass


def start_local_server(root: Path) -> tuple[ThreadingHTTPServer, str]:
    handler = functools.partial(QuietHandler, directory=str(root))
    srv = ThreadingHTTPServer(("127.0.0.1", 0), handler)
    port = srv.server_address[1]
    t = threading.Thread(target=srv.serve_forever, daemon=True)
    t.start()
    return srv, f"http://127.0.0.1:{port}/index.html"


def record(findings: list[dict[str, str]], code: str, detail: str) -> None:
    findings.append({"code": code, "detail": detail})
    print(f"  [FAIL] {code}: {detail}", flush=True)


def wait_ready(page: Any, timeout_ms: int = 120000) -> None:
    page.wait_for_function(
        "() => window.__W12_READY === true && window.W12 && window.W9Bridge",
        timeout=timeout_ms,
    )
    page.wait_for_timeout(300)


def check_r4_1(page: Any, findings: list[dict[str, str]]) -> None:
    print("\n=== R4-1: SEC C Legibility, Zoom/Pan, & SEC B Badge Overlap ===", flush=True)
    for vp in [{"width": 1280, "height": 720}, {"width": 1440, "height": 900}]:
        page.set_viewport_size(vp)
        page.locator('[data-pfd-view="secC"]').click()
        page.wait_for_timeout(250)
        metrics = page.evaluate("""() => {
            const stage = document.getElementById('pfd-svg-stage');
            const sr = stage.getBoundingClientRect();
            const svgs = ['pfd-svg-stacked', 'pfd-svg-wide', 'pfd-svg-folded']
              .map(id => document.getElementById(id))
              .filter(el => el && !el.classList.contains('hidden'));
            const active = svgs[0];
            const vb = active ? active.getAttribute('viewBox').split(' ').map(Number) : null;
            const scale = (vb && sr.width > 0 && sr.height > 0) ? Math.min(sr.width / vb[2], sr.height / vb[3]) : 0;
            const renderedW = vb ? vb[2] * scale : 0;
            const utilW = sr.width > 0 ? renderedW / sr.width : 0;
            return {
                activeId: active ? active.id : null,
                vb,
                stageW: Math.round(sr.width),
                stageH: Math.round(sr.height),
                renderedW: Math.round(renderedW),
                utilW: Number(utilW.toFixed(3))
            };
        }""")
        print(
            f"  [{vp['width']}x{vp['height']}] SEC C active={metrics['activeId']} "
            f"stage={metrics['stageW']}x{metrics['stageH']} renderedW={metrics['renderedW']} utilW={metrics['utilW']}",
            flush=True,
        )
        if metrics["utilW"] < 0.65:
            record(findings, "R4_1_SECC_NARROW", f"{vp['width']}x{vp['height']} utilW={metrics['utilW']} (<0.65): {metrics}")

        vb0 = page.evaluate("() => document.getElementById(document.querySelector('#pfd-svg-stage svg:not(.hidden)').id).getAttribute('viewBox')")
        page.click("#btn-pfd-zoom-in")
        page.wait_for_timeout(120)
        vb1 = page.evaluate("() => document.getElementById(document.querySelector('#pfd-svg-stage svg:not(.hidden)').id).getAttribute('viewBox')")
        if vb1 == vb0:
            record(findings, "R4_1_ZOOM_IN_NOOP", f"{vp['width']}x{vp['height']} viewBox did not change on zoom in")
        page.click("#btn-pfd-zoom-fit")
        page.wait_for_timeout(120)
        vb2 = page.evaluate("() => document.getElementById(document.querySelector('#pfd-svg-stage svg:not(.hidden)').id).getAttribute('viewBox')")
        if vb2 != vb0:
            record(findings, "R4_1_ZOOM_FIT_MISMATCH", f"{vp['width']}x{vp['height']} Fit returned {vb2} vs initial {vb0}")

    # Hover Inerts (S-27) -> verify zero .pfd-mini-stream-pill inside SEC B mini-PFD
    page.set_viewport_size({"width": 1440, "height": 900})
    inerts_chip = page.locator('.kpi-chip[data-var-id="inerts"]')
    inerts_chip.hover()
    page.wait_for_timeout(200)
    pill_count = page.locator("#pfd-mini-hover-secB .pfd-mini-stream-pill, #pfd-mini-hover-secB .pfd-mini-callout").count()
    header_badge_text = page.locator("#ribbon-hover-secB").text_content() or ""
    print(f"  [SEC B hover] floatingPills={pill_count} headerBadge='{header_badge_text.strip()}'", flush=True)
    if pill_count > 0:
        record(findings, "R4_1_MINI_BADGE_OVERLAP", f"Found {pill_count} floating pills over SEC B mini-PFD schematic")
    page.mouse.move(10, 10)


def check_r4_2(page: Any, findings: list[dict[str, str]]) -> None:
    print("\n=== R4-2: Vertical Resize Splitters ===", flush=True)
    page.set_viewport_size({"width": 1440, "height": 900})
    page.locator('[data-pfd-view="secC"]').click()
    page.wait_for_timeout(200)

    mini_sp = page.locator("#pfd-mini-splitter")
    if not mini_sp.is_visible():
        record(findings, "R4_2_MINI_SPLITTER_HIDDEN", "#pfd-mini-splitter not visible in focused SEC C view")
        return

    h0 = page.locator("#pfd-mini-dock").bounding_box()["height"]
    box = mini_sp.bounding_box()
    cx, cy = box["x"] + box["width"] / 2, box["y"] + box["height"] / 2
    page.mouse.move(cx, cy)
    page.mouse.down()
    page.mouse.move(cx, cy + 56, steps=6)
    page.mouse.up()
    page.wait_for_timeout(150)
    h1 = page.locator("#pfd-mini-dock").bounding_box()["height"]
    print(f"  [mini-splitter drag] {h0:.0f}px -> {h1:.0f}px", flush=True)
    if abs(h1 - h0) < 30:
        record(findings, "R4_2_MINI_DRAG_NOOP", f"mini-dock height barely changed: {h0} -> {h1}")

    stored = page.evaluate("() => localStorage.getItem('wb_pfd_mini_h_v1')")
    print(f"  [mini-splitter localStorage] wb_pfd_mini_h_v1={stored}", flush=True)
    if not stored or abs(float(stored) - h1) > 4:
        record(findings, "R4_2_MINI_STORAGE_FAIL", f"Expected ~{h1} in localStorage, got {stored}")

    # Double-click reset
    page.locator("#pfd-mini-splitter").dblclick()
    page.wait_for_timeout(150)
    h_reset = page.locator("#pfd-mini-dock").bounding_box()["height"]
    print(f"  [mini-splitter dblclick reset] {h_reset:.0f}px", flush=True)
    if abs(h_reset - 116) > 8:
        record(findings, "R4_2_MINI_RESET_FAIL", f"Expected ~116px after dblclick, got {h_reset}px")

    # Advanced (EO) table splitter
    page.click("#btn-advanced-eo")
    page.wait_for_timeout(450)
    t402 = page.locator('#pfd-svg-stage svg:not(.hidden) .pfd-unit[data-unit="T-402"]').first
    if t402.count() > 0:
        t402.click(force=True)
        page.wait_for_timeout(350)
    eo_sp = page.locator("#pfd-eo-splitter")
    if eo_sp.is_visible():
        th0 = page.locator("#eo-unit-table").bounding_box()["height"]
        ebox = eo_sp.bounding_box()
        ecx, ecy = ebox["x"] + ebox["width"] / 2, ebox["y"] + ebox["height"] / 2
        page.mouse.move(ecx, ecy)
        page.mouse.down()
        page.mouse.move(ecx, ecy - 100, steps=6)
        page.mouse.up()
        page.wait_for_timeout(150)
        th1 = page.locator("#eo-unit-table").bounding_box()["height"]
        print(f"  [eo-splitter drag] {th0:.0f}px -> {th1:.0f}px", flush=True)
        if th1 <= th0 + 40:
            record(findings, "R4_2_EO_DRAG_FAIL", f"EO table height did not grow as expected: {th0} -> {th1}")
        eo_sp.focus()
        page.keyboard.press("ArrowUp")
        page.wait_for_timeout(120)
        th2 = page.locator("#eo-unit-table").bounding_box()["height"]
        print(f"  [eo-splitter ArrowUp] {th1:.0f}px -> {th2:.0f}px", flush=True)
        if th2 <= th1:
            record(findings, "R4_2_EO_KBD_FAIL", f"ArrowUp did not increase EO table height: {th1} -> {th2}")
        eo_sp.dblclick()
        page.wait_for_timeout(150)
    else:
        print("  [info] #eo-unit-table not opened (checking splitter existence)", flush=True)
        if eo_sp.count() == 0:
            record(findings, "R4_2_EO_SPLITTER_MISSING", "#pfd-eo-splitter missing from DOM")

    # Turn off Advanced (EO) for clean R4-6 test (supports Track B Spec-Swap Studio overlay)
    if page.evaluate("() => document.body.classList.contains('eo-studio-open')"):
        close_btn = page.locator("#eo-studio-overlay button:has-text('Back'), #eo-studio-overlay button:has-text('Close'), #eo-studio-overlay button:has-text('Exit'), #btn-eo-studio-close").first
        if close_btn.count() > 0 and close_btn.is_visible():
            close_btn.click()
        else:
            page.keyboard.press("Escape")
    else:
        page.click("#btn-advanced-eo")
    page.wait_for_timeout(250)


def check_r4_3(page: Any, findings: list[dict[str, str]]) -> None:
    print("\n=== R4-3: No Aggressive Hover Pop-Ups & Intentional Invocation ===", flush=True)
    page.set_viewport_size({"width": 1440, "height": 900})

    chips = page.locator(".kpi-chip[data-var-id]")
    count = chips.count()
    for i in range(min(count, 6)):
        chips.nth(i).hover()
        page.wait_for_timeout(650)
        if page.locator("#w12-kpi-card").is_visible():
            record(findings, "R4_3_HOVER_CARD_OPENED", f"KPI card opened on hover over chip #{i}")
            break
    print(f"  [hover sweep] checked {min(count, 6)} chips; zero hover pop-ups", flush=True)

    # Right-click (desktop) opens card cleanly with scrollable body + visible Close
    comp_chip = page.locator('.kpi-chip[data-var-id="comp"]')
    if comp_chip.count() > 0:
        comp_chip.click(button="right")
        page.wait_for_timeout(200)
        card = page.locator("#w12-kpi-card")
        if not card.is_visible():
            record(findings, "R4_3_RIGHTCLICK_FAIL", "#w12-kpi-card did not open on right-click")
        else:
            pin_txt = (card.locator(".w12-card-pin").text_content() or "").strip().lower()
            if pin_txt == "hover":
                record(findings, "R4_3_HOVER_LABEL_LEFT", "Card badge still says 'hover'")
            close_btn = card.locator(".w12-card-close-btn")
            cbox = close_btn.bounding_box()
            print(f"  [right-click card] pin='{pin_txt}' close_bottom={cbox['y']+cbox['height']:.0f}px", flush=True)
            if not cbox or cbox["y"] + cbox["height"] > 900:
                record(findings, "R4_3_CLOSE_CLIPPED", f"Close button outside viewport: {cbox}")
            page.keyboard.press("Escape")
            page.wait_for_timeout(120)
            if card.is_visible():
                record(findings, "R4_3_ESC_FAIL", "#w12-kpi-card did not close on Escape")

    # Accessible inline info icon button
    info_btn = page.locator(".kpi-info-btn").first
    info_btn.click()
    page.wait_for_timeout(150)
    if not page.locator("#w12-kpi-card").is_visible():
        record(findings, "R4_3_INFO_BTN_FAIL", ".kpi-info-btn did not open #w12-kpi-card")
    else:
        page.locator("#w12-kpi-card .w12-card-close-btn").click()
        page.wait_for_timeout(120)
        if page.locator("#w12-kpi-card").is_visible():
            record(findings, "R4_3_CLOSE_BTN_FAIL", "Close button did not dismiss #w12-kpi-card")
        else:
            print("  [info btn] opened and closed cleanly", flush=True)


def check_r4_6(page: Any, findings: list[dict[str, str]]) -> None:
    print("\n=== R4-6: Remove Top-Bar Start Tour & Simplified Tour Flow ===", flush=True)
    if page.locator("#btn-tour").count() > 0:
        record(findings, "R4_6_TOPBAR_BTN_EXISTS", "#btn-tour still present in DOM")

    start_btn = page.locator("#btn-case-tour-start")
    if not start_btn.is_visible():
        record(findings, "R4_6_START_MISSING", "#btn-case-tour-start not visible")
        return
    lbl = (start_btn.text_content() or "").strip()
    if lbl != "Start":
        record(findings, "R4_6_START_LABEL", f"Expected 'Start', got '{lbl}'")

    start_btn.click()
    page.wait_for_timeout(300)
    ind_re = re.compile(r"Step\s+(\d+)\s*/\s*(\d+)")
    ind = page.locator("#w12-bubble-ind").text_content() or ""
    m = ind_re.search(ind)
    if not m or int(m.group(1)) != 1:
        record(findings, "R4_6_TOUR_START_FAIL", f"Expected Step 1/N, got '{ind}'")
        return
    total = int(m.group(2))
    print(f"  [tour start] '{ind}' (total={total})", flush=True)

    # Click neutral middle area (#stage-body) to advance one step
    page.evaluate("""() => {
        const el = document.getElementById('stage-body');
        el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    }""")
    page.wait_for_timeout(260)
    ind2 = page.locator("#w12-bubble-ind").text_content() or ""
    m2 = ind_re.search(ind2)
    if not m2 or int(m2.group(1)) != 2:
        record(findings, "R4_6_MIDDLE_ADVANCE_FAIL", f"Expected Step 2/{total} after middle click, got '{ind2}'")
    else:
        print(f"  [middle click advance] '{ind}' -> '{ind2}'", flush=True)

    # Exit cleanly
    page.click("#w12-bubble-exit")
    page.wait_for_timeout(150)
    if page.locator("#w12-bubble").is_visible():
        record(findings, "R4_6_EXIT_FAIL", "Tour bubble still visible after Exit click")
    else:
        print("  [tour exit] closed cleanly", flush=True)


def main() -> int:
    wb = Path(__file__).resolve().parent.parent
    srv, base_url = start_local_server(wb)
    findings: list[dict[str, str]] = []
    try:
        with sync_playwright() as p:
            browser = p.chromium.launch(headless=True)
            context = browser.new_context(viewport={"width": 1440, "height": 900})
            page = context.new_page()
            page.on("pageerror", lambda err: print(f"  [PAGEERROR] {err}", flush=True))
            print("Loading workbench once (S5-04, pfd=C)...", flush=True)
            page.goto(f"{base_url}?intro=0&case=S5-04&layout=split&pfd=C&tour=off", wait_until="domcontentloaded", timeout=120000)
            wait_ready(page, timeout_ms=120000)
            print("Workbench ready.", flush=True)

            check_r4_1(page, findings)
            check_r4_2(page, findings)
            check_r4_3(page, findings)
            check_r4_6(page, findings)
            browser.close()
    finally:
        srv.shutdown()

    print("\n=== SUMMARY ===")
    if findings:
        print(f"FAIL ({len(findings)} findings):")
        for f in findings:
            print(f"  - {f['code']}: {f['detail']}")
        return 1
    print("PASS (0 findings)")
    return 0


if __name__ == "__main__":
    sys.exit(main())

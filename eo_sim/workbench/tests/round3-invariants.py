#!/usr/bin/env python3
"""Round 3 Verification Suite (R3-1 through R3-5) for Methanol Workbench.

Tests:
  R3-1: All 20 cases x 3 layout modes (Focus PFD, Focus Plots, Split) tour sweep
        (zero vanished bubbles, monotonic step count, auto-reveal hidden pane).
  R3-2: Pop-up & modal dismissal ergonomics (labeled Close buttons, >=40px corner X,
        no duplicate 'R-403 · R-403:' header prefix, outside-click, Escape, toggle).
  R3-3: Resizable vertical divider between left pane and right drawer (drag, clamps,
        localStorage persistence, dblclick 50/50 reset, keyboard arrows, mobile fallback).
  R3-4: PFD footer bar clarity (Key streams label, platform-aware Search 77 items,
        Selected/Safe/IOW/SOL tooltips, On Plot/Equations -> action labels).
  R3-5: Copy Link button removed; live URL sync reproduces state on reload.
"""
from __future__ import annotations

import argparse
import functools
import json
import mimetypes
import re
import sys
import threading
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any

from playwright.sync_api import sync_playwright

ALL_CASES = [
    "S1-01", "S1-02", "S1-03",
    "S2-01", "S2-02", "S2-03", "S2-04", "S2-05",
    "S3-01", "S3-02", "S3-03", "S3-04", "S3-05",
    "S4-01", "S4-02", "S4-03",
    "S5-01", "S5-02", "S5-03", "S5-04",
]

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


def record(findings: list[dict[str, Any]], code: str, case_id: str, detail: str) -> None:
    findings.append({"code": code, "case": case_id, "detail": detail})
    print(f"  [FAIL] {code} ({case_id}): {detail}", flush=True)


def wait_ready(page: Any, timeout_ms: int = 15000) -> None:
    page.wait_for_function("() => window.__W12_READY === true && window.W12 && window.W9Bridge", timeout=timeout_ms)
    page.wait_for_timeout(200)


def check_r3_1_tour_sweep(page: Any, base_url: str, findings: list[dict[str, Any]]) -> None:
    print("\n=== R3-1: 20 Cases x 3 Layout Modes Tour Stepper Sweep ===", flush=True)
    modes = ["pfd", "plots", "split"]
    total_steps_checked = 0
    for cid in ALL_CASES:
        for mode in modes:
            sep = "&" if "?" in base_url else "?"
            url = f"{base_url}{sep}intro=0&case={cid}&layout={mode}&tour=off"
            page.goto(url, wait_until="networkidle")
            wait_ready(page)
            page.click("#btn-tour")
            page.wait_for_timeout(350)
            ind_re = re.compile(r"Step\s+(\d+)\s*/\s*(\d+)")
            ind = page.locator("#w12-bubble-ind").text_content() or ""
            m = ind_re.search(ind)
            if not m or not page.locator("#w12-bubble").is_visible():
                record(findings, "STEPPER_VANISHED", f"{cid}:{mode}",
                       f"Tour bubble not visible on start (ind='{ind}')")
                continue
            total_steps = int(m.group(2))
            if int(m.group(1)) != 1:
                record(findings, "STEP_NOT_ONE", f"{cid}:{mode}",
                       f"Expected Step 1/{total_steps} on start, got '{ind}'")
            # Step forward 1 -> N
            for expected in range(2, total_steps + 1):
                page.click("#w12-bubble-next")
                page.wait_for_timeout(260)
                total_steps_checked += 1
                if not page.locator("#w12-bubble").is_visible():
                    record(findings, "STEPPER_VANISHED", f"{cid}:{mode}",
                           f"Bubble vanished clicking Next -> {expected}/{total_steps}")
                    break
                cur_ind = page.locator("#w12-bubble-ind").text_content() or ""
                cm = ind_re.search(cur_ind)
                if not cm or int(cm.group(1)) != expected:
                    record(findings, "STEP_COUNT_MISMATCH", f"{cid}:{mode}",
                           f"Expected Step {expected}/{total_steps}, got '{cur_ind}'")
                # Verify bubble inside viewport
                box = page.locator("#w12-bubble").bounding_box()
                if not box or box["width"] < 100 or box["height"] < 60 or box["y"] < -5 or box["y"] + box["height"] > 905:
                    record(findings, "BUBBLE_OFFSCREEN", f"{cid}:{mode}",
                           f"Step {expected}/{total_steps} bubble box out of viewport: {box}")
                # Verify main surface still visible
                if not page.locator("#stage-body").is_visible():
                    record(findings, "SURFACE_COLLAPSE", f"{cid}:{mode}",
                           f"#stage-body hidden on step {expected}/{total_steps}")
            # Step back N -> 1
            for expected in range(total_steps - 1, 0, -1):
                page.click("#w12-bubble-prev")
                page.wait_for_timeout(200)
                if not page.locator("#w12-bubble").is_visible():
                    record(findings, "STEPPER_VANISHED", f"{cid}:{mode}",
                           f"Bubble vanished clicking Prev -> {expected}/{total_steps}")
                    break
                cur_ind = page.locator("#w12-bubble-ind").text_content() or ""
                cm = ind_re.search(cur_ind)
                if not cm or int(cm.group(1)) != expected:
                    record(findings, "STEP_COUNT_MISMATCH", f"{cid}:{mode}",
                           f"Prev expected Step {expected}/{total_steps}, got '{cur_ind}'")
        print(f"  [OK] {cid} (pfd/plots/split)", flush=True)
    # Explicit Focus PFD -> Plot step auto-switch check on S1-02
    sep = "&" if "?" in base_url else "?"
    page.goto(f"{base_url}{sep}intro=0&case=S1-02&layout=pfd&tour=off", wait_until="networkidle")
    wait_ready(page)
    page.click("#btn-tour")
    page.wait_for_timeout(350)
    for _ in range(4):
        page.click("#w12-bubble-next")
        page.wait_for_timeout(280)
        st_type = page.get_attribute("#w12-bubble", "data-target-type")
        if st_type in ("plot-primary", "plot-secondary"):
            layout_now = page.evaluate("window.W9Bridge.getState().layoutMode")
            if layout_now != "split":
                record(findings, "NO_AUTO_REVEAL", "S1-02:pfd",
                       f"Plot step '{st_type}' did not switch layout from Focus PFD to split (got '{layout_now}')")
            break
    print(f"  Checked {total_steps_checked} forward transitions across 20 cases x 3 modes.", flush=True)


def check_r3_2_dismissal(page: Any, base_url: str, findings: list[dict[str, Any]]) -> None:
    print("\n=== R3-2: Pop-up Dismissal Ergonomics & Header Deduplication ===", flush=True)
    sep = "&" if "?" in base_url else "?"
    page.goto(f"{base_url}{sep}intro=0&case=S1-01&tour=off", wait_until="networkidle")
    wait_ready(page)
    # Open R-403 popout via API (clean anchor)
    page.evaluate("window.W12.openUnit('R-403')")
    page.wait_for_timeout(200)
    pop = page.locator("#w12-popout")
    if not pop.is_visible():
        record(findings, "POPOUT_MISSING", "R-403", "#w12-popout did not open")
    else:
        head_text = (pop.locator(".w12-card-head strong").text_content() or "").strip()
        if "R-403 · R-403" in head_text or "R-403: R-403" in head_text:
            record(findings, "DUP_PREFIX", "R-403", f"Duplicate prefix in header: '{head_text}'")
        if not head_text.startswith("R-403:"):
            record(findings, "BAD_HEADER", "R-403", f"Expected header starting with 'R-403:', got '{head_text}'")
        close_btn = pop.locator(".w12-card-close-btn")
        if not close_btn.is_visible():
            record(findings, "NO_LABELED_CLOSE", "R-403", "Missing labeled Close button in pop-up footer")
        else:
            cb = close_btn.bounding_box()
            if not cb or cb["height"] < 32:
                record(findings, "SMALL_CLOSE_BTN", "R-403", f"Close button too small: {cb}")
        corner_x = pop.locator(".w12-card-head button")
        if corner_x.count() > 0:
            xb = corner_x.first.bounding_box()
            if not xb or xb["width"] < 38 or xb["height"] < 38:
                record(findings, "TINY_CORNER_X", "R-403", f"Corner X too small: {xb}")
        # Escape closes
        page.keyboard.press("Escape")
        page.wait_for_timeout(150)
        if pop.is_visible():
            record(findings, "ESC_DID_NOT_CLOSE", "R-403", "Escape did not close #w12-popout")
        # Outside click (top header bar) closes
        page.evaluate("window.W12.openUnit('R-403')")
        page.wait_for_timeout(150)
        page.mouse.click(200, 22)
        page.wait_for_timeout(150)
        if pop.is_visible():
            record(findings, "OUTSIDE_CLICK_FAILED", "R-403", "Clicking header outside #w12-popout did not close it")
        # Labeled Close button closes
        page.evaluate("window.W12.openUnit('R-403')")
        page.wait_for_timeout(150)
        pop.locator(".w12-card-close-btn").click()
        page.wait_for_timeout(150)
        if pop.is_visible():
            record(findings, "CLOSE_BTN_FAILED", "R-403", "Footer Close button did not close #w12-popout")
    # KPI card check
    page.evaluate("window.W12.openKpi('hotspot')")
    page.wait_for_timeout(150)
    kpop = page.locator("#w12-kpi-card")
    if not kpop.is_visible() or not kpop.locator(".w12-card-close-btn").is_visible():
        record(findings, "KPI_NO_CLOSE", "hotspot", "KPI card missing labeled Close button")
    else:
        kpop.locator(".w12-card-close-btn").click()
        page.wait_for_timeout(120)
        if kpop.is_visible():
            record(findings, "KPI_CLOSE_FAILED", "hotspot", "KPI card Close button failed")
    # About modal footer Close
    page.click("#btn-about-build")
    page.wait_for_timeout(150)
    if not page.locator("#btn-close-about-foot").is_visible():
        record(findings, "ABOUT_NO_CLOSE", "about-modal", "About modal missing footer Close button")
    else:
        page.click("#btn-close-about-foot")
        page.wait_for_timeout(120)
        if page.locator("#about-modal").evaluate("el => el.classList.contains('open')"):
            record(findings, "ABOUT_CLOSE_FAILED", "about-modal", "About modal footer Close failed")
    # Picker footer Close
    page.click("#btn-pfd-picker")
    page.wait_for_timeout(150)
    if not page.locator("#btn-close-picker-foot").is_visible():
        record(findings, "PICKER_NO_CLOSE", "picker", "PFD picker missing footer Close button")
    else:
        page.click("#btn-close-picker-foot")
        page.wait_for_timeout(120)
        if page.locator("#pfd-picker-backdrop").evaluate("el => el.classList.contains('open')"):
            record(findings, "PICKER_CLOSE_FAILED", "picker", "PFD picker footer Close failed")
    print("  [OK] R3-2 checks finished.", flush=True)


def check_r3_3_splitter(page: Any, base_url: str, findings: list[dict[str, Any]]) -> None:
    print("\n=== R3-3: Resizable Drawer Split Divider ===", flush=True)
    sep = "&" if "?" in base_url else "?"
    page.goto(f"{base_url}{sep}intro=0&case=S1-01&tour=off", wait_until="networkidle")
    wait_ready(page)
    page.evaluate("localStorage.removeItem('wb_drawer_split_pct')")
    page.click("#btn-open-guide")
    page.wait_for_timeout(300)
    sp = page.locator("#drawer-splitter")
    if not sp.is_visible():
        record(findings, "SPLITTER_HIDDEN", "desktop", "#drawer-splitter not visible when Guide is open")
        return
    if sp.get_attribute("role") != "separator" or sp.get_attribute("aria-orientation") != "vertical":
        record(findings, "SPLITTER_ARIA", "desktop", "Missing role=separator / aria-orientation=vertical")
    box = sp.bounding_box()
    if not box:
        record(findings, "SPLITTER_BOX", "desktop", "#drawer-splitter has no bounding box")
        return
    # Drag right to ~62%
    sx, sy = box["x"] + box["width"] / 2, box["y"] + box["height"] / 2
    page.mouse.move(sx, sy)
    page.mouse.down()
    page.mouse.move(sx + 180, sy, steps=8)
    page.mouse.up()
    page.wait_for_timeout(200)
    after_pct = float(page.evaluate("getComputedStyle(document.documentElement).getPropertyValue('--drawer-left-pct').replace('%','') || '50'"))
    if after_pct < 55:
        record(findings, "SPLITTER_DRAG_FAILED", "desktop", f"Expected left pct > 55 after drag right, got {after_pct}")
    # Persistence across reload
    page.goto(f"{base_url}{sep}intro=0&case=S1-01&tour=off&guide=1", wait_until="networkidle")
    wait_ready(page)
    saved_pct = float(page.evaluate("getComputedStyle(document.documentElement).getPropertyValue('--drawer-left-pct').replace('%','') || '50'"))
    if abs(saved_pct - after_pct) > 1.0:
        record(findings, "SPLITTER_PERSIST_FAILED", "desktop", f"Reloaded pct {saved_pct} != saved {after_pct}")
    # Double-click reset to 50/50
    page.locator("#drawer-splitter").dblclick()
    page.wait_for_timeout(200)
    reset_pct = float(page.evaluate("getComputedStyle(document.documentElement).getPropertyValue('--drawer-left-pct').replace('%','') || '50'"))
    if abs(reset_pct - 50.0) > 1.0:
        record(findings, "SPLITTER_DBLCLICK_FAILED", "desktop", f"Expected ~50 after dblclick, got {reset_pct}")
    # Keyboard resize
    page.locator("#drawer-splitter").focus()
    page.keyboard.press("ArrowRight")
    page.keyboard.press("ArrowRight")
    page.wait_for_timeout(150)
    kb_pct = float(page.evaluate("getComputedStyle(document.documentElement).getPropertyValue('--drawer-left-pct').replace('%','') || '50'"))
    if kb_pct <= 51.0:
        record(findings, "SPLITTER_KB_FAILED", "desktop", f"Expected kb resize > 51, got {kb_pct}")
    # Drag far right -> drawer min-width >= 320px
    box = page.locator("#drawer-splitter").bounding_box()
    if box:
        page.mouse.move(box["x"] + box["width"] / 2, box["y"] + box["height"] / 2)
        page.mouse.down()
        page.mouse.move(1430, box["y"] + box["height"] / 2, steps=8)
        page.mouse.up()
        page.wait_for_timeout(200)
        dbox = page.locator("#guide-drawer").bounding_box()
        if not dbox or dbox["width"] < 318:
            record(findings, "DRAWER_MIN_CLAMP", "desktop", f"Drawer collapsed below 320px: {dbox}")
    # Reset back to 50
    page.locator("#drawer-splitter").dblclick()
    # Portrait fallback check
    page.set_viewport_size({"width": 768, "height": 1024})
    page.wait_for_timeout(250)
    if page.locator("#drawer-splitter").is_visible():
        record(findings, "SPLITTER_VISIBLE_MOBILE", "portrait", "#drawer-splitter should hide at <=900px width")
    overflow = page.evaluate("document.documentElement.scrollWidth > window.innerWidth + 2")
    if overflow:
        record(findings, "PORTRAIT_OVERFLOW", "portrait", "Horizontal overflow detected at 768x1024")
    page.set_viewport_size({"width": 1440, "height": 900})
    page.wait_for_timeout(200)
    print("  [OK] R3-3 checks finished.", flush=True)


def check_r3_4_footer(page: Any, base_url: str, findings: list[dict[str, Any]]) -> None:
    print("\n=== R3-4: PFD Footer Bars Clarity ===", flush=True)
    sep = "&" if "?" in base_url else "?"
    page.goto(f"{base_url}{sep}intro=0&case=S1-01&pfd=A&tour=off", wait_until="networkidle")
    wait_ready(page)
    footer_text = (page.locator("#pfd-active-sec-footer").text_content() or "").strip()
    if "Key streams:" not in footer_text:
        record(findings, "MISSING_KEY_STREAMS_LABEL", "S1-01", f"Footer missing 'Key streams:': '{footer_text}'")
    picker_btn_text = (page.locator("#btn-footer-picker").text_content() or "").strip()
    if "All 77" in picker_btn_text:
        record(findings, "OLD_ALL_77_LABEL", "S1-01", f"Old label still present: '{picker_btn_text}'")
    if "Search 77 items" not in picker_btn_text:
        record(findings, "BAD_SEARCH_LABEL", "S1-01", f"Expected 'Search 77 items', got '{picker_btn_text}'")
    # Windows/Linux user agent should NOT show Cmd glyph
    if "⌘K" in picker_btn_text:
        record(findings, "MAC_GLYPH_ON_NONMAC", "S1-01", f"Mac glyph shown on non-Mac: '{picker_btn_text}'")
    bottom_bar = page.locator("#pfd-bottom-bar").text_content() or ""
    if "Selected" not in bottom_bar:
        record(findings, "MISSING_SELECTED_LEGEND", "S1-01", f"Legend missing 'Selected': '{bottom_bar}'")
    if "Model?" in bottom_bar:
        record(findings, "OLD_MODEL_Q_LABEL", "S1-01", "Old 'Model?' button still present")
    if "Equations →" not in bottom_bar:
        record(findings, "MISSING_EQUATIONS_BTN", "S1-01", f"Missing 'Equations →': '{bottom_bar}'")
    # IOW tooltip attribute present
    iow_pop = page.locator("#pfd-bottom-bar button", has_text="IOW").get_attribute("data-popover-html") or ""
    sol_pop = page.locator("#pfd-bottom-bar button", has_text="SOL").get_attribute("data-popover-html") or ""
    if "Integrity Operating Window" not in iow_pop:
        record(findings, "MISSING_IOW_DEF", "S1-01", f"IOW tooltip missing full definition: '{iow_pop}'")
    if "Safe Operating Limit" not in sol_pop:
        record(findings, "MISSING_SOL_DEF", "S1-01", f"SOL tooltip missing full definition: '{sol_pop}'")
    # Click Equations -> opens Model tab
    page.click("#insp-calc-btn")
    page.wait_for_timeout(300)
    active_tab = page.evaluate("window.W9Bridge.getState().guideTab")
    if active_tab != "model":
        record(findings, "EQUATIONS_BTN_DEST", "S1-01", f"Expected 'Equations →' to open model tab, got '{active_tab}'")
    # Verify Tier 4/5 unit inspector does not say 'Active'
    page.goto(f"{base_url}{sep}intro=0&case=S5-04&tour=off", wait_until="networkidle")
    wait_ready(page)
    pin_text = (page.locator("#insp-pin-btn").text_content() or "").strip()
    if pin_text == "Active":
        record(findings, "AMBIGUOUS_ACTIVE_LABEL", "S5-04", "Unit inspector pin button still says 'Active'")
    print("  [OK] R3-4 checks finished.", flush=True)


def check_r3_5_copy_link(page: Any, browser: Any, base_url: str, findings: list[dict[str, Any]]) -> None:
    print("\n=== R3-5: Remove Copy Link & Verify Live URL Sync ===", flush=True)
    sep = "&" if "?" in base_url else "?"
    page.goto(f"{base_url}{sep}intro=0&case=S1-01&tour=off", wait_until="networkidle")
    wait_ready(page)
    if page.locator("#btn-copy-link").count() > 0:
        record(findings, "COPY_LINK_STILL_PRESENT", "global", "#btn-copy-link should be removed")
    if page.locator("#copy-link-popover").count() > 0:
        record(findings, "COPY_LINK_POP_STILL_PRESENT", "global", "#copy-link-popover should be removed")
    # Change case and layout, verify address bar syncs and reproduces state in a fresh tab
    page.click("#btn-next-case")
    page.wait_for_timeout(400)
    page.click("[data-layout='plots']")
    page.wait_for_timeout(350)
    synced = page.url
    if "case=S1-02" not in synced or "layout=plots" not in synced:
        record(findings, "URL_NOT_SYNCED", "S1-02", f"Expected case=S1-02&layout=plots in URL, got '{synced}'")
    ctx2 = browser.new_context(viewport={"width": 1440, "height": 900})
    p2 = ctx2.new_page()
    p2.goto(synced, wait_until="networkidle")
    wait_ready(p2)
    c2 = p2.evaluate("window.W9Bridge.getCase().id")
    l2 = p2.evaluate("window.W9Bridge.getState().layoutMode")
    if c2 != "S1-02" or l2 != "plots":
        record(findings, "URL_RELOAD_MISMATCH", "S1-02", f"Reloaded ({c2}, {l2}) != expected (S1-02, plots)")
    ctx2.close()
    print("  [OK] R3-5 checks finished.", flush=True)


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--url", default="")
    args = ap.parse_args()

    srv = None
    if args.url:
        base_url = args.url
    else:
        wb_root = Path(__file__).resolve().parent.parent
        srv, base_url = start_local_server(wb_root)
        print(f"Serving {wb_root} at {base_url}", flush=True)

    findings: list[dict[str, Any]] = []
    console_errors: list[str] = []
    page_errors: list[str] = []

    try:
        with sync_playwright() as p:
            browser = p.chromium.launch()
            ctx = browser.new_context(
                viewport={"width": 1440, "height": 900},
                user_agent="Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/130.0.0.0 Safari/537.36",
            )
            page = ctx.new_page()
            page.on("console", lambda msg: console_errors.append(msg.text) if msg.type == "error" else None)
            page.on("pageerror", lambda err: page_errors.append(str(err)))

            check_r3_1_tour_sweep(page, base_url, findings)
            check_r3_2_dismissal(page, base_url, findings)
            check_r3_3_splitter(page, base_url, findings)
            check_r3_4_footer(page, base_url, findings)
            check_r3_5_copy_link(page, browser, base_url, findings)

            ctx.close()
            browser.close()
    finally:
        if srv:
            srv.shutdown()

    if console_errors:
        for ce in console_errors[:10]:
            record(findings, "CONSOLE_ERROR", "global", ce)
    if page_errors:
        for pe in page_errors[:10]:
            record(findings, "PAGE_ERROR", "global", pe)

    print(f"\n=== SUMMARY: {len(findings)} finding(s), {len(console_errors)} console error(s), {len(page_errors)} page error(s) ===", flush=True)
    if findings:
        print(json.dumps(findings, indent=2))
        return 1
    print("ROUND 3 INVARIANTS: ALL GREEN!", flush=True)
    return 0


if __name__ == "__main__":
    sys.exit(main())

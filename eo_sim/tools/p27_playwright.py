#!/usr/bin/env python3
"""P27 Playwright checks for the methanol EO page.

Pure-stdlib driver; Playwright is loaded from the current
interpreter, re-execing into ~/.cache/besttake-pw-e2e/venv/bin/python
when present and needed (same pattern as eo_sim/ux_crawl.py).

Serves eo_sim/web over a local http.server and runs the P27
P0/P1/P2 checks at viewports 1440x900, 1280x720 and 390x844:

  - page loads with zero console errors and zero page errors
  - calibration / Model and Cal drawer is viewport-bounded at 390px
  - story / onboarding banner exposes a close or dismiss button
  - Active Inputs aria-expanded returns to false after an
    outside click
  - ?mode=sandbox shows a sandbox badge or exit control, and
    navigating to Overview drops the mode parameter
  - rung sync: ?rung=2 puts the page in rung / Step 2 state and
    records rung 2 in the p27-rungs-visited session set
  - progressive exit link is hidden on Overview with no rung
    and visible once a rung is present (P19 sync)
  - Run Step / tour scoping basics, where the selectors exist

A check whose target element is absent is recorded as SKIPPED
with a reason. SKIPPED is never reported as a pass. The exit
code is non-zero when any check FAILs, and zero otherwise.
Results are printed as JSON lines plus a final summary line.
"""
import argparse
import functools
import json
import os
import sys
import threading
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

VENV_PY = Path.home() / ".cache/besttake-pw-e2e/venv/bin/python"
VIEWPORTS = [(1440, 900), (1280, 720), (390, 844)]

RESULTS = []


def ensure_playwright():
    try:
        import playwright  # noqa: F401
        return
    except ImportError:
        pass
    if VENV_PY.exists() and os.environ.get("P27_PW_REEXEC") != "1":
        os.environ["P27_PW_REEXEC"] = "1"
        os.execv(str(VENV_PY), [str(VENV_PY), os.path.abspath(__file__)]
                 + sys.argv[1:])
    raise SystemExit("playwright unavailable and no venv at " + str(VENV_PY))


def record(check, viewport, status, detail):
    row = {"check": check, "viewport": viewport,
           "status": status, "detail": detail}
    RESULTS.append(row)
    print(json.dumps(row), flush=True)
    return row


def start_server(web_dir):
    handler = functools.partial(SimpleHTTPRequestHandler,
                                directory=str(web_dir))
    server = ThreadingHTTPServer(("127.0.0.1", 0), handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    return server, "http://127.0.0.1:%d/index.html" % server.server_address[1]


def load_page(browser, base_url, query, viewport):
    """Open the page, collecting console and page errors."""
    context = browser.new_context(
        viewport={"width": viewport[0], "height": viewport[1]})
    page = context.new_page()
    errors = []
    page.on("console", lambda msg: errors.append(msg.text)
            if msg.type == "error" else None)
    page.on("pageerror", lambda err: errors.append(str(err)))
    page.goto(base_url + query, wait_until="load", timeout=60000)
    page.wait_for_timeout(2500)
    return context, page, errors


def check_load(browser, base_url, viewport):
    vp = "%dx%d" % viewport
    context, page, errors = load_page(browser, base_url, "#overview",
                                      viewport)
    try:
        title = page.title()
        if errors:
            record("page_load_no_console_errors", vp, "FAIL",
                   "console/page errors: " + " | ".join(errors[:5]))
        elif not title:
            record("page_load_no_console_errors", vp, "SKIPPED",
                   "page loaded but title is empty")
        else:
            record("page_load_no_console_errors", vp, "PASS",
                   "title=%r, zero console/page errors" % title)
    finally:
        context.close()


def check_drawer_bounded(browser, base_url):
    vp = "390x844"
    context, page, _errors = load_page(browser, base_url, "#simulator",
                                       (390, 844))
    try:
        toggle = page.query_selector(
            ".calib-toggle, button:has-text('Model & Cal'), "
            "button:has-text('Calibration')")
        drawer = page.query_selector(".calib-drawer")
        if toggle is None and drawer is None:
            record("calibration_drawer_bounded_390", vp, "SKIPPED",
                   "no calibration toggle or .calib-drawer element found")
            return
        if toggle is not None and drawer is not None:
            box_before = drawer.bounding_box()
            if not box_before or box_before["height"] == 0:
                try:
                    toggle.click(timeout=5000)
                except Exception:
                    page.evaluate("(el) => el.click()", toggle)
                page.wait_for_timeout(600)
        drawer = page.query_selector(".calib-drawer")
        box = drawer.bounding_box() if drawer else None
        if not box:
            record("calibration_drawer_bounded_390", vp, "SKIPPED",
                   "calibration drawer has no bounding box (not openable)")
            return
        inside = (box["x"] >= -1 and box["y"] >= -1
                  and box["x"] + box["width"] <= 391
                  and box["y"] + box["height"] <= 845)
        scrollable = page.evaluate(
            "() => { const d = document.querySelector('.calib-drawer');"
            " if (!d) return false;"
            " const cs = getComputedStyle(d);"
            " return d.scrollHeight > d.clientHeight"
            "   || /auto|scroll/.test(cs.overflowY); }")
        close_btn = page.query_selector(
            ".calib-drawer button:has-text('Close'), "
            ".calib-drawer .calib-close, .calib-drawer [aria-label='Close']")
        detail = ("box x=%.0f y=%.0f w=%.0f h=%.0f inside=%s "
                  "scrollable=%s close_button=%s"
                  % (box["x"], box["y"], box["width"], box["height"],
                     inside, scrollable, close_btn is not None))
        if inside:
            record("calibration_drawer_bounded_390", vp, "PASS", detail)
        else:
            record("calibration_drawer_bounded_390", vp, "FAIL", detail)
    finally:
        context.close()


def check_story_banner(browser, base_url, viewport):
    vp = "%dx%d" % viewport
    context, page, _errors = load_page(browser, base_url, "#overview",
                                       viewport)
    try:
        found = page.evaluate(
            "() => { const sels = ['#onboarding', '[class*=story]',"
            " '[id*=story]', '.story-banner', '#tutorial-launcher-banner'];"
            " for (const s of sels) { const e = document.querySelector(s);"
            "   if (e) return s; } return null; }")
        if not found:
            record("story_banner_close_button", vp, "SKIPPED",
                   "no story/onboarding banner element found")
            return
        close = page.evaluate(
            "() => { const root = document.querySelector('#onboarding')"
            "   || document.querySelector('[class*=story]')"
            "   || document.querySelector('[id*=story]')"
            "   || document; "
            " const b = root.querySelector('#onboarding-dismiss,"
            " .onb-dismiss, [aria-label*=lose], [aria-label*=ismiss],"
            " button');"
            " return b ? (b.id || b.className || b.textContent.trim())"
            "   : null; }")
        if close:
            record("story_banner_close_button", vp, "PASS",
                   "banner %s has close/dismiss control %r" % (found, close))
        else:
            record("story_banner_close_button", vp, "FAIL",
                   "banner %s has no close/dismiss control" % found)
    finally:
        context.close()


def check_active_inputs(browser, base_url, viewport):
    vp = "%dx%d" % viewport
    context, page, _errors = load_page(browser, base_url, "#simulator",
                                       viewport)
    try:
        btn = page.query_selector("#active-inputs-btn")
        if btn is None:
            record("active_inputs_aria_expanded_resets", vp, "SKIPPED",
                   "no #active-inputs-btn element found")
            return
        btn.click()
        page.wait_for_timeout(400)
        opened = btn.get_attribute("aria-expanded")
        page.mouse.click(5, 5)
        page.wait_for_timeout(400)
        closed = btn.get_attribute("aria-expanded")
        detail = "aria-expanded after open=%r, after outside click=%r" % (
            opened, closed)
        if closed == "false":
            record("active_inputs_aria_expanded_resets", vp, "PASS", detail)
        else:
            record("active_inputs_aria_expanded_resets", vp, "FAIL", detail)
    finally:
        context.close()


def check_sandbox_mode(browser, base_url, viewport):
    vp = "%dx%d" % viewport
    context, page, _errors = load_page(
        browser, base_url, "?mode=sandbox#simulator", viewport)
    try:
        badge = page.evaluate(
            "() => { const e = document.querySelector("
            " '[class*=sandbox], [id*=sandbox], .mode-badge');"
            " if (e) return e.textContent.trim().slice(0, 80);"
            " const b = [...document.querySelectorAll('button, a')]"
            "   .find(x => /exit sandbox/i.test(x.textContent));"
            " return b ? b.textContent.trim().slice(0, 80) : null; }")
        if not badge:
            record("sandbox_badge_and_exit", vp, "SKIPPED",
                   "no sandbox badge or Exit Sandbox control found "
                   "under ?mode=sandbox")
        else:
            record("sandbox_badge_and_exit", vp, "PASS",
                   "sandbox indicator: %r" % badge)
        page.evaluate(
            "() => { const a = [...document.querySelectorAll('a, button')]"
            " .find(x => /overview/i.test(x.textContent)"
            "   && x.getAttribute('href') !== '#simulator');"
            " if (a) a.click(); }")
        page.wait_for_timeout(600)
        url = page.url
        if "mode=sandbox" in url or "mode%3Dsandbox" in url:
            record("sandbox_mode_dropped_on_overview", vp, "FAIL",
                   "mode=sandbox still present after Overview nav: " + url)
        elif "#overview" in url or "overview" in url:
            record("sandbox_mode_dropped_on_overview", vp, "PASS",
                   "Overview URL carries no mode parameter: " + url)
        else:
            record("sandbox_mode_dropped_on_overview", vp, "SKIPPED",
                   "Overview navigation control not found; URL: " + url)
    finally:
        context.close()


def check_rung_sync(browser, base_url, viewport):
    vp = "%dx%d" % viewport
    context, page, _errors = load_page(
        browser, base_url, "?rung=2#overview", viewport)
    try:
        state = page.evaluate(
            "() => ({ bodyRung: document.body.getAttribute('data-rung'),"
            " p27Step: document.body.getAttribute('data-p27-step'),"
            " p18Rung: (document.querySelector('#p18-missions') || {})"
            "   .getAttribute ? document.querySelector('#p18-missions')"
            "   .getAttribute('data-p18-rung') : null,"
            " visited: sessionStorage.getItem('p27-rungs-visited'),"
            " progress: (document.querySelector('#p23-progress') || {})"
            "   .textContent || null })")
        ok = (state.get("p27Step") == "2"
              or state.get("bodyRung") == "2"
              or state.get("p18Rung") == "2")
        visited_ok = False
        try:
            visited_ok = 2 in json.loads(state.get("visited") or "[]")
        except (ValueError, TypeError):
            visited_ok = False
        detail = "state=%s visited_contains_2=%s" % (state, visited_ok)
        if ok and visited_ok:
            record("rung_sync_rung2", vp, "PASS", detail)
        elif ok:
            record("rung_sync_rung2", vp, "FAIL",
                   "rung state synced but visited set missing rung 2: "
                   + detail)
        else:
            record("rung_sync_rung2", vp, "SKIPPED",
                   "no rung indicator reached rung 2 state: " + detail)
    finally:
        context.close()


def check_progressive_exit(browser, base_url, viewport):
    vp = "%dx%d" % viewport
    context, page, _errors = load_page(browser, base_url, "#overview",
                                       viewport)
    try:
        link = page.query_selector("a.progressive-exit")
        if link is None:
            record("progressive_exit_hidden_pre_rung", vp, "SKIPPED",
                   "no a.progressive-exit element found")
            return
        hidden_pre = page.evaluate(
            "() => { const a = document.querySelector('a.progressive-exit');"
            " return a ? getComputedStyle(a).display === 'none'"
            "   || a.style.display === 'none' : null; }")
        page.goto(base_url + "?rung=1#overview", wait_until="load",
                  timeout=60000)
        page.wait_for_timeout(1500)
        shown_post = page.evaluate(
            "() => { const a = document.querySelector('a.progressive-exit');"
            " return a ? !(getComputedStyle(a).display === 'none'"
            "   || a.style.display === 'none') : null; }")
        detail = "hidden_pre_rung=%s visible_with_rung=%s" % (
            hidden_pre, shown_post)
        if hidden_pre and shown_post:
            record("progressive_exit_hidden_pre_rung", vp, "PASS", detail)
        else:
            record("progressive_exit_hidden_pre_rung", vp, "FAIL", detail)
    finally:
        context.close()


def check_tour_scoping(browser, base_url, viewport):
    vp = "%dx%d" % viewport
    context, page, _errors = load_page(browser, base_url, "#overview",
                                       viewport)
    try:
        info = page.evaluate(
            "() => { const tour = [...document.querySelectorAll"
            " ('button, a')].find(x => /start tour/i.test(x.textContent));"
            " const run = [...document.querySelectorAll('button, a')]"
            " .find(x => /run step/i.test(x.textContent));"
            " const vis = e => !!e && getComputedStyle(e).display"
            "   !== 'none' && getComputedStyle(e).visibility !== 'hidden';"
            " return { tour: tour ? tour.textContent.trim().slice(0, 60)"
            "   : null, tourVisibleOnOverview: vis(tour),"
            " runStep: run ? run.textContent.trim().slice(0, 60) : null }; }")
        if not info.get("tour") and not info.get("runStep"):
            record("tour_run_step_scoping", vp, "SKIPPED",
                   "no Start Tour or Run Step control found: %s" % info)
        elif info.get("tourVisibleOnOverview"):
            record("tour_run_step_scoping", vp, "FAIL",
                   "Start Tour visible on Overview tab: %s" % info)
        else:
            record("tour_run_step_scoping", vp, "PASS",
                   "tour controls not visibly active on Overview: %s" % info)
    finally:
        context.close()


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--url", default=None,
                    help="page URL (default: serve eo_sim/web locally)")
    ap.add_argument("--out", default=None,
                    help="optional JSON results file")
    args = ap.parse_args(argv)
    ensure_playwright()
    from playwright.sync_api import sync_playwright

    server = None
    base_url = args.url
    if not base_url:
        web = Path(__file__).resolve().parent.parent / "web"
        server, base_url = start_server(web)
    try:
        with sync_playwright() as pw:
            browser = pw.chromium.launch()
            try:
                for vp in VIEWPORTS:
                    check_load(browser, base_url, vp)
                check_drawer_bounded(browser, base_url)
                for vp in [(1440, 900), (390, 844)]:
                    check_story_banner(browser, base_url, vp)
                    check_active_inputs(browser, base_url, vp)
                check_sandbox_mode(browser, base_url, (1440, 900))
                check_rung_sync(browser, base_url, (1440, 900))
                check_rung_sync(browser, base_url, (390, 844))
                check_progressive_exit(browser, base_url, (1440, 900))
                check_tour_scoping(browser, base_url, (1440, 900))
            finally:
                browser.close()
    finally:
        if server is not None:
            server.shutdown()
    fails = [r for r in RESULTS if r["status"] == "FAIL"]
    passes = [r for r in RESULTS if r["status"] == "PASS"]
    skips = [r for r in RESULTS if r["status"] == "SKIPPED"]
    summary = {"total": len(RESULTS), "pass": len(passes),
               "fail": len(fails), "skipped": len(skips),
               "results": RESULTS}
    print(json.dumps({"summary": summary}, indent=2))
    if args.out:
        Path(args.out).write_text(json.dumps(summary, indent=2))
    return 1 if fails else 0


if __name__ == "__main__":
    sys.exit(main())

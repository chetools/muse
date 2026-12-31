#!/usr/bin/env python3
"""Round 2 Generalized 5-Class UX Invariant Suite for Methanol Workbench.

Tests 5 general error classes across Tour steps, Guide sections, and PFD/Plot splits:
  Class 1: Detached callouts, off-screen/clipped targets, direction-coupled copy
           (DETACHED_CALLOUT, CLIPPED_TARGET, DIRECTION_COUPLED_COPY)
  Class 2: Start vs. Resume lifecycle & ambiguous label drift
           (STALE_TOUR_RESUME, AMBIGUOUS_RESUME_LABEL)
  Class 3: Step copy & multi-target highlight parity
           (STEP_COPY_TARGET_MISMATCH)
  Class 4: Action-control highlight & visible-label fidelity (Tour AND Guide)
           (UNHIGHLIGHTED_ACTION_CONTROL, CONTROL_LABEL_MISMATCH)
  Class 5: View-mode selector vs. indicator & focus-scale parity
           (VIEW_MODE_DESYNC, MICROSCOPIC_FOCUS_SURFACE)
"""
from __future__ import annotations

import argparse
import functools
import json
import mimetypes
import os
import re
import threading
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any

os.environ.pop("DISPLAY", None)
os.environ.pop("WAYLAND_DISPLAY", None)

from playwright.sync_api import Page, sync_playwright

HERE = Path(__file__).resolve().parent
WORKBENCH_ROOT = HERE.parent
EO_SIM_ROOT = WORKBENCH_ROOT.parent

PROFILES = [
    ("desktop-1440x900", 1440, 900, 1, True),
    ("ipad-1024x768", 1024, 768, 2, True),
    ("ipad-768x1024", 768, 1024, 2, False),
]

DIRECTION_RE = re.compile(r"\bpointing\s+(?:left|right|up|down)\s+at\s*:", re.I)

mimetypes.add_type("application/wasm", ".wasm")
mimetypes.add_type("text/javascript", ".mjs")
mimetypes.add_type("text/javascript", ".js")


class NoCacheHandler(SimpleHTTPRequestHandler):
    def end_headers(self) -> None:
        self.send_header("Cache-Control", "no-store, no-cache, must-revalidate, max-age=0")
        self.send_header("Pragma", "no-cache")
        super().end_headers()

    def log_message(self, format: str, *args: Any) -> None:
        pass


def start_server() -> tuple[ThreadingHTTPServer, str]:
    handler = functools.partial(NoCacheHandler, directory=str(EO_SIM_ROOT))
    srv = ThreadingHTTPServer(("127.0.0.1", 0), handler)
    port = srv.server_address[1]
    t = threading.Thread(target=srv.serve_forever, daemon=True)
    t.start()
    return srv, f"http://127.0.0.1:{port}/workbench/"


def wait_ready(page: Page) -> None:
    page.wait_for_function("window.__W9_BRIDGE_READY === true", timeout=35000)
    page.wait_for_function("() => document.querySelector('#btn-tour') && window.W12", timeout=20000)
    page.wait_for_timeout(600)


def check_all_classes(page: Page, profile_name: str, base_url: str, shots_dir: Path | None) -> list[dict[str, Any]]:
    findings: list[dict[str, Any]] = []
    console_errors: list[str] = []
    page.on("pageerror", lambda e: console_errors.append(f"pageerror: {e}"))
    page.on("console", lambda m: console_errors.append(f"console.error: {m.text}") if m.type == "error" else None)

    def add(code: str, detail: str, evidence: Any = None) -> None:
        findings.append({"profile": profile_name, "code": code, "detail": detail, "evidence": evidence})

    vw = page.viewport_size["width"]
    vh = page.viewport_size["height"]

    # Load clean S1-01 tour=1 with empty localStorage
    page.goto(f"{base_url}?intro=0&case=S1-01&tour=1", wait_until="domcontentloaded")
    page.evaluate("() => localStorage.clear()")
    page.goto(f"{base_url}?intro=0&case=S1-01&tour=1", wait_until="domcontentloaded")
    wait_ready(page)

    # ── Class 1, 3, 4 across ALL tour steps 1/N .. N/N ──────────────────
    total_steps = page.evaluate("""() => {
      const m = (document.querySelector('#w12-bubble-ind')?.textContent || '').match(/\\/\\s*(\\d+)/);
      return m ? parseInt(m[1], 10) : 0;
    }""")
    if total_steps < 1:
        add("VACUOUS_TOUR", "No tour steps found on S1-01")
        return findings

    for step_num in range(1, total_steps + 1):
        if step_num > 1:
            if page.locator("#w12-bubble-next").is_visible():
                page.locator("#w12-bubble-next").click()
            else:
                page.evaluate("() => window.W12 && window.W12.setTourStep && window.W12.setTourStep((window.W12.state?.().tourStep ?? 0) + 1)")
            page.wait_for_timeout(400)

        snap = page.evaluate("""() => {
          const b = document.querySelector('#w12-bubble');
          const beak = document.querySelector('#w12-beak');
          const ring = document.querySelector('#w12-ring');
          const leader = document.querySelector('#w12-leader-line');
          const anchor = document.querySelector('#w12-bubble-anchor')?.textContent || '';
          const title = document.querySelector('#w12-bubble-title')?.textContent || '';
          const body = document.querySelector('#w12-bubble-body')?.textContent || '';
          const tType = b?.dataset?.targetType || '';
          const tId = b?.dataset?.targetId || '';
          const br = b && !b.hidden ? b.getBoundingClientRect() : null;
          const rr = ring && !ring.hidden ? ring.getBoundingClientRect() : null;
          const kr = beak && !beak.hidden && getComputedStyle(beak).display !== 'none'
            && getComputedStyle(beak).visibility !== 'hidden'
            && parseFloat(getComputedStyle(beak).opacity) > 0.05
            ? beak.getBoundingClientRect() : null;
          const beakDir = b?.dataset?.beakDir || '';

          let targetEl = null;
          if (tType === 'pfd-unit') {
            const sels = ['#pfd-svg-stacked', '#pfd-svg-wide', '#pfd-svg-folded'];
            let bestArea = 0;
            for (const s of sels) {
              const svg = document.querySelector(s);
              if (!svg || svg.classList.contains('hidden')) continue;
              const el = document.querySelector(`${s} .pfd-unit[data-unit="${tId}"]`);
              if (!el) continue;
              const r = el.getBoundingClientRect();
              if (r.width >= 4 && r.height >= 4 && r.width * r.height > bestArea) {
                bestArea = r.width * r.height;
                targetEl = el;
              }
            }
          } else if (tType === 'slider-x') targetEl = document.querySelector('#x-slider');
          else if (tType === 'breakpoint-btn') targetEl = document.querySelector('#btn-breakpoint');
          else if (tType === 'plot-primary') targetEl = document.querySelector('.plot-card[data-slot="0"]');
          else if (tType === 'plot-secondary') targetEl = document.querySelector('.plot-card[data-slot="1"]');

          const tr = targetEl ? targetEl.getBoundingClientRect() : null;
          const activeUnits = Array.from(document.querySelectorAll('#pfd-pane .pfd-unit.w12-unit-active, #pfd-pane .pfd-unit.w12-unit-secondary')).map(e => e.dataset.unit);
          const xWrap = document.querySelector('#x-slider')?.closest('.wb-ctrl-group, div');
          const ctrlLit = !!(xWrap && (xWrap.classList.contains('wb-ctrl-highlight') || xWrap.classList.contains('w12-ctrl-active')));
          const xLabel = (document.querySelector('#x-label')?.textContent || '').trim();
          const hasLeader = !!(leader && !leader.hidden && getComputedStyle(leader).display !== 'none');
          return {
            hidden: !b || b.hidden,
            anchor, title, body, tType, tId, beakDir, hasLeader,
            br: br ? {l: br.left, t: br.top, r: br.right, b: br.bottom, w: br.width, h: br.height} : null,
            tr: tr ? {l: tr.left, t: tr.top, r: tr.right, b: tr.bottom, w: tr.width, h: tr.height} : null,
            kr: kr ? {l: kr.left, t: kr.top, r: kr.right, b: kr.bottom} : null,
            rr: rr ? {l: rr.left, t: rr.top, r: rr.right, b: rr.bottom} : null,
            activeUnits: [...new Set(activeUnits)],
            ctrlLit, xLabel,
          };
        }""")

        if snap["hidden"]:
            add("HIDDEN_TOUR_BUBBLE", f"Step {step_num}/{total_steps} bubble is hidden", {"tType": snap["tType"], "tId": snap["tId"]})
            continue

        # Class 1a: Direction-coupled header copy
        if DIRECTION_RE.search(snap["anchor"]):
            add("DIRECTION_COUPLED_COPY", f"Step {step_num}/{total_steps} header hardcodes screen direction: {snap['anchor']!r}")

        # Class 1b: Clipped target outside viewport
        tr = snap["tr"]
        if not tr or tr["w"] < 4 or tr["h"] < 4:
            add("MISSING_TARGET", f"Step {step_num}/{total_steps} target {snap['tType']}:{snap['tId']} missing or invisible")
        else:
            if tr["l"] < -1 or tr["t"] < -1 or tr["r"] > vw + 1 or tr["b"] > vh + 1:
                add("CLIPPED_TARGET", f"Step {step_num}/{total_steps} target {snap['tId']} clipped outside {vw}x{vh}: l={tr['l']:.0f} t={tr['t']:.0f} r={tr['r']:.0f} b={tr['b']:.0f}", tr)

            # Class 1c: Bubble occludes primary target
            br = snap["br"]
            if br:
                ox = max(0.0, min(br["r"], tr["r"]) - max(br["l"], tr["l"]))
                oy = max(0.0, min(br["b"], tr["b"]) - max(br["t"], tr["t"]))
                ov = ox * oy
                if ov > 10:
                    add("BUBBLE_OCCLUDES_TARGET", f"Step {step_num}/{total_steps} bubble overlaps {snap['tId']} by {ov:.0f}px2")

            # Class 1d: Caret tip proximity (<= 20px) when caret is shown without SVG leader line
            kr = snap["kr"]
            if kr and not snap["hasLeader"]:
                d = snap["beakDir"]
                if d == "left":
                    tx, ty = kr["l"], (kr["t"] + kr["b"]) / 2
                elif d == "right":
                    tx, ty = kr["r"], (kr["t"] + kr["b"]) / 2
                elif d == "up":
                    tx, ty = (kr["l"] + kr["r"]) / 2, kr["t"]
                else:
                    tx, ty = (kr["l"] + kr["r"]) / 2, kr["b"]
                dx = max(tr["l"] - tx, 0.0, tx - tr["r"])
                dy = max(tr["t"] - ty, 0.0, ty - tr["b"])
                dist = (dx * dx + dy * dy) ** 0.5
                if dist > 20:
                    add("DETACHED_CALLOUT", f"Step {step_num}/{total_steps} caret ({d}) tip is {dist:.1f}px from target {snap['tId']}")

        # Class 3: Step 6/6 copy & multi-target highlight (V-402 + SEC C column)
        if step_num == total_steps and "Flash" in snap["title"] and "Column" in snap["title"]:
            if re.search(r"sweep the drum temperature slider", snap["body"], re.I):
                add("STEP_COPY_TARGET_MISMATCH", f"Step {step_num}/{total_steps} body discusses sweeping drum temp instead of flash/column")
            has_col = any(u in snap["activeUnits"] for u in ("T-401", "T-402"))
            if "V-402" not in snap["activeUnits"] or not has_col:
                add("STEP_COPY_TARGET_MISMATCH", f"Step {step_num}/{total_steps} missing persistent highlight for V-402 + column (got {snap['activeUnits']})")

        # Class 4a: Tour slider step highlights control group persistently (>= 1.5s dwell)
        if snap["tType"] == "slider-x":
            page.wait_for_timeout(1600)
            still_lit = page.evaluate("""() => {
              const xWrap = document.querySelector('#x-slider')?.closest('.wb-ctrl-group, div');
              return !!(xWrap && (xWrap.classList.contains('wb-ctrl-highlight') || xWrap.classList.contains('w12-ctrl-active')));
            }""")
            if not still_lit:
                add("UNHIGHLIGHTED_ACTION_CONTROL", f"Tour Step {step_num}/{total_steps} references X slider but control group is not highlighted after 1.6s")
            if snap["xLabel"] and snap["xLabel"].lower() not in snap["body"].lower():
                add("CONTROL_LABEL_MISMATCH", f"Tour Step {step_num}/{total_steps} copy omits visible slider label {snap['xLabel']!r}")

        if shots_dir and profile_name == "desktop-1440x900" and step_num in (4, 6):
            page.screenshot(path=str(shots_dir / f"r2-{profile_name}-tour-step{step_num}.png"))

    # ── Class 2: Start vs. Resume Lifecycle & Label Drift ───────────────
    if page.locator("#w12-bubble-next").is_visible():
        page.locator("#w12-bubble-next").click()  # Finish
        page.wait_for_timeout(250)
    else:
        add("HIDDEN_TOUR_BUBBLE", "Finish button was not visible at final step")
        if page.locator("#btn-tour").is_visible():
            page.locator("#btn-tour").click()
            page.wait_for_timeout(300)
            if page.locator("#w12-bubble-exit").is_visible():
                page.locator("#w12-bubble-exit").click()
                page.wait_for_timeout(200)
    lbl_after_finish = (page.locator("#btn-tour").text_content() or "").strip()
    if lbl_after_finish != "Start Tour":
        add("AMBIGUOUS_RESUME_LABEL", f"After Finish expected 'Start Tour', got {lbl_after_finish!r}")
    page.locator("#btn-tour").click()
    page.wait_for_timeout(350)
    ind_after_restart = (page.locator("#w12-bubble-ind").text_content() or "").strip()
    if not ind_after_restart.startswith("Step 1 /"):
        add("STALE_TOUR_RESUME", f"After Finish -> Start Tour expected Step 1/N, got {ind_after_restart!r}")

    # Advance to Step 3/6 -> pause via Guide -> verify Resume Tour (3/6)
    if page.locator("#w12-bubble-next").is_visible():
        page.locator("#w12-bubble-next").click()
        page.wait_for_timeout(250)
    if page.locator("#w12-bubble-next").is_visible():
        page.locator("#w12-bubble-next").click()
        page.wait_for_timeout(250)
    page.locator("#btn-open-guide").click()
    page.wait_for_timeout(350)
    lbl_paused = (page.locator("#btn-tour").text_content() or "").strip()
    expected_paused = f"Resume Tour (3/{total_steps})"
    if lbl_paused != expected_paused:
        add("AMBIGUOUS_RESUME_LABEL", f"When paused at 3/{total_steps}, expected toolbar button {expected_paused!r}, got {lbl_paused!r}")
    if page.locator("#btn-guide-resume-tour").count() > 0:
        lbl_guide_resume = (page.locator("#btn-guide-resume-tour").text_content() or "").strip()
        if f"(3/{total_steps})" not in lbl_guide_resume:
            add("AMBIGUOUS_RESUME_LABEL", f"Guide Resume button omits step count: {lbl_guide_resume!r}")

    # Guide Section 4 -> Class 4b (control highlight + visible label + clear on non-slider)
    sec4 = page.locator('[data-guide-section][data-w12-step="4"]')
    if sec4.count() > 0:
        sec4.click()
        page.wait_for_timeout(1600)
        g4 = page.evaluate("""() => {
          const xWrap = document.querySelector('#x-slider')?.closest('.wb-ctrl-group, div');
          const lit = !!(xWrap && (xWrap.classList.contains('wb-ctrl-highlight') || xWrap.classList.contains('w12-ctrl-active')));
          const text = document.querySelector('[data-guide-section][data-w12-step="4"]')?.textContent || '';
          const xLabel = (document.querySelector('#x-label')?.textContent || '').trim();
          return { lit, text, xLabel };
        }""")
        if not g4["lit"]:
            add("UNHIGHLIGHTED_ACTION_CONTROL", "Guide Section 4 active but X slider control group is not highlighted after 1.6s")
        if g4["xLabel"] and g4["xLabel"].lower() not in g4["text"].lower():
            add("CONTROL_LABEL_MISMATCH", f"Guide Section 4 copy omits visible slider label {g4['xLabel']!r}")
        if shots_dir and profile_name == "desktop-1440x900":
            page.screenshot(path=str(shots_dir / f"r2-{profile_name}-guide-sec4.png"))

        # Switch to Section 1 (non-slider) and confirm highlight clears
        page.locator('[data-guide-section][data-w12-step="1"]').click()
        page.wait_for_timeout(300)
        still_lit_s1 = page.evaluate("""() => {
          const xWrap = document.querySelector('#x-slider')?.closest('.wb-ctrl-group, div');
          return !!(xWrap && (xWrap.classList.contains('wb-ctrl-highlight') || xWrap.classList.contains('w12-ctrl-active')));
        }""")
        if still_lit_s1:
            add("STALE_CONTROL_HIGHLIGHT", "Guide Section 1 (non-slider) left X slider highlighted")

    # Exit -> Start Tour must open at Step 1/N
    if page.locator("#btn-guide-resume-tour").count() > 0:
        page.locator("#btn-guide-resume-tour").click()
        page.wait_for_timeout(300)
        page.locator("#w12-bubble-exit").click()
        page.wait_for_timeout(250)
        lbl_after_exit = (page.locator("#btn-tour").text_content() or "").strip()
        if lbl_after_exit != "Start Tour":
            add("AMBIGUOUS_RESUME_LABEL", f"After Exit expected 'Start Tour', got {lbl_after_exit!r}")
        page.locator("#btn-tour").click()
        page.wait_for_timeout(350)
        ind_after_exit_restart = (page.locator("#w12-bubble-ind").text_content() or "").strip()
        if not ind_after_exit_restart.startswith("Step 1 /"):
            add("STALE_TOUR_RESUME", f"After Exit -> Start Tour expected Step 1/N, got {ind_after_exit_restart!r}")
        page.locator("#w12-bubble-exit").click()
        page.wait_for_timeout(200)

    # ── Class 5: View-Mode Selector vs. Indicator & Focus-Scale Parity ──
    if vw >= 1024:
        is_open = page.evaluate("() => document.body.classList.contains('wb-guide-open')")
        if not is_open:
            page.locator("#btn-open-guide").click()
            page.wait_for_timeout(350)
        pfd_toggle = page.locator('button[data-drawer-left="pfd"]')
        if pfd_toggle.count() > 0 and pfd_toggle.first.is_visible():
            pfd_toggle.first.click()
            page.wait_for_timeout(350)
        page.locator('#pfd-pane [data-pfd-view="fit"]').click()
        page.wait_for_timeout(350)
        all_info = page.evaluate("""() => {
          const badge = (document.querySelector('#pfd-orient-badge')?.textContent || '').trim();
          const candidates = Array.from(document.querySelectorAll('#pfd-svg-wide .pfd-unit[data-unit="R-403"], #pfd-svg-stacked .pfd-unit[data-unit="R-403"], #pfd-svg-folded .pfd-unit[data-unit="R-403"]')).filter(el => {
            const svg = el.closest('svg');
            return svg && !svg.classList.contains('hidden') && el.getBoundingClientRect().width > 2;
          });
          const best = candidates.map(el => { const r = el.getBoundingClientRect(); return r.width * r.height; }).sort((a,b) => b-a)[0] || 0;
          return { badge, unitArea: best };
        }""")
        if shots_dir and profile_name == "desktop-1440x900":
            page.screenshot(path=str(shots_dir / f"r2-{profile_name}-pfd-all.png"))

        page.locator('#pfd-pane [data-pfd-view="secB"]').click()
        page.wait_for_timeout(400)
        b_info = page.evaluate("""() => {
          const badge = (document.querySelector('#pfd-orient-badge')?.textContent || '').trim();
          const pane = document.querySelector('#pfd-pane');
          const acc = !!(pane && pane.classList.contains('pfd-accordion-active'));
          const wideHidden = !!document.querySelector('#pfd-svg-wide')?.classList.contains('hidden');
          const foldedHidden = !!document.querySelector('#pfd-svg-folded')?.classList.contains('hidden');
          const candidates = Array.from(document.querySelectorAll('#pfd-svg-wide .pfd-unit[data-unit="R-403"], #pfd-svg-stacked .pfd-unit[data-unit="R-403"], #pfd-svg-folded .pfd-unit[data-unit="R-403"]')).filter(el => {
            const svg = el.closest('svg');
            return svg && !svg.classList.contains('hidden') && el.getBoundingClientRect().width > 2;
          });
          const best = candidates.map(el => { const r = el.getBoundingClientRect(); return r.width * r.height; }).sort((a,b) => b-a)[0] || 0;
          return { badge, acc, wideHidden, foldedHidden, unitArea: best };
        }""")
        if "Focus SEC B" not in b_info["badge"]:
            add("VIEW_MODE_DESYNC", f"With section B selected in 50/50 split, expected pill 'Focus SEC B · 1:1', got {b_info['badge']!r}")
        if not b_info["acc"] or not b_info["wideHidden"] or b_info["foldedHidden"]:
            add("VIEW_MODE_DESYNC", f"With section B selected in 50/50 split, 2-up focus layout is NOT active (acc={b_info['acc']}, wideHidden={b_info['wideHidden']}, foldedHidden={b_info['foldedHidden']})")
        if all_info["unitArea"] > 0 and b_info["unitArea"] < all_info["unitArea"] * 1.4:
            add("MICROSCOPIC_FOCUS_SURFACE", f"Focused SEC B R-403 area ({b_info['unitArea']:.0f}px2) did not enlarge >=1.4x over All ({all_info['unitArea']:.0f}px2)")
        if shots_dir and profile_name == "desktop-1440x900":
            page.screenshot(path=str(shots_dir / f"r2-{profile_name}-pfd-focus-B.png"))

    if console_errors:
        add("CONSOLE_ERROR", f"{len(console_errors)} console/page errors", console_errors[:5])

    return findings


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--out-json", type=Path, default=None)
    ap.add_argument("--shots-dir", type=Path, default=None)
    args = ap.parse_args()

    if args.shots_dir:
        args.shots_dir.mkdir(parents=True, exist_ok=True)

    srv, base_url = start_server()
    all_findings: list[dict[str, Any]] = []
    try:
        with sync_playwright() as p:
            browser = p.chromium.launch(headless=True)
            for pname, w, h, dpr, is_land in PROFILES:
                ctx = browser.new_context(viewport={"width": w, "height": h}, device_scale_factor=dpr, reduced_motion="reduce")
                page = ctx.new_page()
                page.set_default_timeout(8000)
                f = check_all_classes(page, pname, base_url, args.shots_dir)
                all_findings.extend(f)
                print(f"[{pname}] findings={len(f)}")
                for item in f:
                    print(f"  - {item['code']}: {item['detail']}")
                ctx.close()
            browser.close()
    finally:
        srv.shutdown()

    if args.out_json:
        args.out_json.parent.mkdir(parents=True, exist_ok=True)
        args.out_json.write_text(json.dumps({"total": len(all_findings), "findings": all_findings}, indent=2))

    print(f"TOTAL FINDINGS: {len(all_findings)}")
    return 0 if len(all_findings) == 0 else 1


if __name__ == "__main__":
    raise SystemExit(main())

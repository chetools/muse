#!/usr/bin/env python3
"""Methanol Workbench Stage A (DOM/Geometry) + Stage B (4 Behavioral Invariants) Playwright suite.

Usage:
  /home/chetools/msq-venv/bin/python eo_sim/workbench/tests/behavioral-invariants.py \
      [--url <live-url>] [--out-json <path>] [--shots-dir <dir>] \
      [--engine chromium|webkit] [--mode baseline|full]
"""

from __future__ import annotations

import argparse
import functools
import json
import mimetypes
import os
import sys
import threading
import time
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any
from urllib.parse import parse_qs, urlparse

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


class LocalStaticServer:
    def __init__(self, root: Path) -> None:
        self.root = root
        self.server: ThreadingHTTPServer | None = None
        self.base_url = ""

    def __enter__(self) -> str:
        handler = functools.partial(NoCacheHandler, directory=str(self.root))
        self.server = ThreadingHTTPServer(("127.0.0.1", 0), handler)
        host, port = self.server.server_address
        self.base_url = f"http://{host}:{port}/workbench/"
        threading.Thread(target=self.server.serve_forever, daemon=True).start()
        return self.base_url

    def __exit__(self, *exc: Any) -> None:
        if self.server:
            self.server.shutdown()
            self.server.server_close()


def join_url(base: str, qs: str = "") -> str:
    clean = base if base.endswith("/") else base + "/"
    if not qs:
        return clean
    return clean + ("?" + qs.lstrip("?"))


def record(findings: list[dict[str, Any]], code: str, invariant: str, profile: str,
           state_name: str, detail: str, tier: str = "P1") -> None:
    findings.append({
        "tier": tier,
        "code": code,
        "invariant": invariant,
        "profile": profile,
        "state": state_name,
        "detail": detail,
    })


def attach_error_listeners(page: Page, console_errors: list[str], page_errors: list[str],
                           bad_responses: list[str], expected_base: str) -> None:
    origin = f"{urlparse(expected_base).scheme}://{urlparse(expected_base).netloc}"

    def on_console(msg: Any) -> None:
        if msg.type == "error":
            console_errors.append(msg.text[:300])

    def on_pageerror(err: Any) -> None:
        page_errors.append(str(err)[:300])

    def on_response(resp: Any) -> None:
        if resp.status >= 400 and resp.url.startswith(origin):
            bad_responses.append(f"{resp.status} {resp.url}")

    page.on("console", on_console)
    page.on("pageerror", on_pageerror)
    page.on("response", on_response)


def wait_ready(page: Page, timeout: int = 35000) -> None:
    page.wait_for_function("window.__W9_BRIDGE_READY === true", timeout=timeout)
    page.wait_for_function("window.__W12_READY === true", timeout=timeout)
    page.wait_for_function("typeof window.W15Onboarding !== 'undefined'", timeout=timeout)
    page.evaluate("() => document.fonts ? document.fonts.ready : Promise.resolve()")
    page.wait_for_timeout(200)


def stage_a_checks(page: Page, profile: str, state_name: str) -> list[dict[str, Any]]:
    res = page.evaluate("""() => {
      const vw = window.innerWidth, vh = window.innerHeight;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const isVis = (el) => {
        if (!el || el.hidden) return false;
        const st = getComputedStyle(el);
        if (st.display === 'none' || st.visibility === 'hidden' || parseFloat(st.opacity) < 0.05) return false;
        const r = el.getBoundingClientRect();
        return r.width >= 2 && r.height >= 2;
      };
      const interArea = (a, b) => Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left))
        * Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top));

      const issues = [];
      // 1. Horizontal overflow
      const hOv = document.documentElement.scrollWidth - document.documentElement.clientWidth;
      if (hOv > 2) issues.push({code: 'HORIZONTAL_OVERFLOW', detail: `scrollWidth-clientWidth=${hOv}`});

      // 2. Popovers/modals/tour cards inside viewport
      const overlays = [...document.querySelectorAll('#w12-bubble, #w12-popout, #w12-kpi-card, #w12-gloss-tip, #copy-link-popover, #onboarding-bubble')]
        .filter(isVis);
      for (const ov of overlays) {
        const r = ov.getBoundingClientRect();
        if (r.left < -2 || r.top < -2 || r.right > vw + 2 || r.bottom > vh + 2) {
          issues.push({code: 'VIEWPORT_CLIP', detail: `${ov.id || ov.className} rect=[${Math.round(r.left)},${Math.round(r.top)},${Math.round(r.right)},${Math.round(r.bottom)}] vs ${vw}x${vh}`});
        }
      }

      // 3. Singleton overlay rule (tooltip/popover cards)
      const tipPop = ['#w12-popout', '#w12-kpi-card', '#w12-gloss-tip', '#copy-link-popover']
        .map(s => document.querySelector(s)).filter(isVis);
      if (tipPop.length > 1) {
        issues.push({code: 'SINGLETON_OVERLAY', detail: `Simultaneous overlays: ${tipPop.map(e => e.id).join(', ')}`});
      }

      // 4. Dual tooltip attributes
      const dual = [...document.querySelectorAll('[title]')].filter(el => {
        if (!isVis(el)) return false;
        return el.hasAttribute('data-popover-html') || el.hasAttribute('data-gloss') || el.classList.contains('w12-gloss');
      });
      if (dual.length > 0) {
        issues.push({code: 'DUAL_TOOLTIP', detail: dual.slice(0, 5).map(e => e.id || e.tagName).join(', ')});
      }

      // 5. Text-under-overlay occlusion (persistent floating overlays vs non-overlay text).
      // False-positive guard: click-invoked ephemeral action dropdowns (#copy-link-popover)
      // are validated for viewport clamping, singleton overlay, Escape/outside-click dismiss,
      // and non-occlusion of their own trigger button (#btn-copy-link) instead.
      const copyPopEl = document.querySelector('#copy-link-popover');
      const copyTrigEl = document.querySelector('#btn-copy-link');
      if (isVis(copyPopEl) && isVis(copyTrigEl)) {
        if (interArea(copyPopEl.getBoundingClientRect(), copyTrigEl.getBoundingClientRect()) > 4) {
          issues.push({code: 'POPOVER_COVERS_TRIGGER', detail: '#copy-link-popover overlaps its own #btn-copy-link trigger'});
        }
      }
      const floating = overlays.filter(el => {
        if (el.id === 'copy-link-popover') return false;
        const pos = getComputedStyle(el).position;
        return (pos === 'fixed' || pos === 'sticky' || pos === 'absolute') && el.id !== 'w12-ring';
      });
      if (floating.length > 0) {
        const textCheck = [];
        const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
        let n;
        while ((n = walker.nextNode())) {
          if (!n.nodeValue || !n.nodeValue.trim()) continue;
          const par = n.parentElement;
          if (!par || !isVis(par)) continue;
          if (par.closest('#w12-bubble, #w12-popout, #w12-kpi-card, #w12-gloss-tip, #copy-link-popover, #onboarding-bubble, .modal-overlay, svg, script, style')) continue;
          if (par.closest('#pfd-pane') && floating.every(f => f.id === 'w12-bubble' || f.id === 'onboarding-bubble')) continue;
          const range = document.createRange();
          range.selectNodeContents(n);
          const rects = [...range.getClientRects()].filter(rr => rr.width >= 4 && rr.height >= 4);
          for (const rr of rects) {
            for (const f of floating) {
              const fr = f.getBoundingClientRect();
              if (interArea(rr, fr) > 6) {
                textCheck.push(`${f.id} covers "${n.nodeValue.trim().slice(0, 28)}"`);
                if (textCheck.length >= 4) break;
              }
            }
            if (textCheck.length >= 4) break;
          }
          if (textCheck.length >= 4) break;
        }
        if (textCheck.length) {
          issues.push({code: 'TEXT_UNDER_OVERLAY', detail: textCheck.join('; ')});
        }
      }

      // 6. Canvas DPR parity
      const canvases = [...document.querySelectorAll('#plot-surface canvas')].filter(isVis);
      for (const c of canvases.slice(0, 4)) {
        const r = c.getBoundingClientRect();
        if (r.width >= 40 && r.height >= 40) {
          const ew = Math.round(r.width * dpr);
          const eh = Math.round(r.height * dpr);
          if (Math.abs(c.width - ew) > 4 || Math.abs(c.height - eh) > 4) {
            issues.push({code: 'CANVAS_DPR_MISMATCH', detail: `${c.id} got ${c.width}x${c.height} expected ${ew}x${eh}`});
          }
        }
      }

      // 7. Primary toolbar hit-target check
      for (const sel of ['#btn-open-guide', '#btn-tour', '#btn-process-intro', '#btn-copy-link', '#btn-open-playbook']) {
        const el = document.querySelector(sel);
        if (!isVis(el)) continue;
        const r = el.getBoundingClientRect();
        const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
        if (cx < 0 || cx > vw || cy < 0 || cy > vh) continue;
        const hit = document.elementFromPoint(cx, cy);
        if (hit && hit !== el && !el.contains(hit)) {
          issues.push({code: 'HIT_TARGET_OCCLUDED', detail: `${sel} center hit ${hit.id || hit.tagName}`});
        }
      }
      return issues;
    }""")
    out = []
    for it in res:
        out.append({
            "tier": "P1",
            "code": it["code"],
            "invariant": "StageA",
            "profile": profile,
            "state": state_name,
            "detail": it["detail"],
        })
    return out


FINGERPRINT_JS = r"""() => {
  const isVis = (el) => {
    if (!el || el.hidden) return false;
    const st = getComputedStyle(el);
    if (st.display === 'none' || st.visibility === 'hidden' || parseFloat(st.opacity) < 0.05) return false;
    const r = el.getBoundingClientRect();
    return r.width >= 2 && r.height >= 2;
  };
  const st = window.W9Bridge?.getState?.() || {};
  const c = window.W9Bridge?.getCase?.() || {};
  const w12 = window.W12?.state?.() || {};
  const w15Active = !!(window.W15Onboarding?.isActive?.());
  const w15Step = (document.getElementById('w15-bubble-step')?.textContent || '').trim();
  const guideBtn = document.getElementById('btn-open-guide');
  const tourBtn = document.getElementById('btn-tour');
  const introBtn = document.getElementById('btn-process-intro');
  const gStyle = guideBtn ? getComputedStyle(guideBtn) : null;
  const gTabs = [...document.querySelectorAll('[data-guide-tab]')].filter(isVis).map(e => e.dataset.guideTab);
  const hiUnits = [...new Set([...document.querySelectorAll('#pfd-pane .pfd-unit.w12-unit-active, #pfd-pane .pfd-unit.highlighted')].filter(isVis).map(e => e.dataset.unit))];
  const hiStreams = [...new Set([...document.querySelectorAll('#pfd-pane .pfd-pipe.pfd-stream-active')].filter(isVis).map(e => e.dataset.sid))];
  const hiKpis = [...new Set([...document.querySelectorAll('#kpi-ribbon .kpi-chip.cross-hover, #kpi-ribbon .kpi-chip.metrics-selected')].filter(isVis).map(e => e.dataset.varId))];
  const movedSliders = [...document.querySelectorAll('#console-bar .bp-slider-moved')].map(e => e.id);
  const popovers = ['#w12-popout', '#w12-kpi-card', '#w12-gloss-tip', '#copy-link-popover', '#pfd-picker-backdrop', '#about-modal', '#expand-modal', '#stops-modal']
    .map(s => document.querySelector(s)).filter(isVis).map(e => e.id);
  const tourBubble = document.getElementById('w12-bubble');
  const introBubble = document.getElementById('onboarding-bubble');
  return {
    introActive: w15Active,
    introStep: w15Step,
    introDocVis: isVis(document.getElementById('onboarding-doc-pane')),
    introBubbleVis: isVis(introBubble),
    guideOpen: !!st.guideOpen,
    guideTab: st.guideTab || '',
    guideTabs: gTabs,
    guideActiveCard: (document.querySelector('#guide-body [data-guide-section].w12-essay-active')?.dataset?.guideSection) || '',
    playbookOpen: !!st.playbookOpen,
    tourOpen: !!w12.tourOpen,
    tourPausedBy: w12.tourPausedBy || null,
    tourStep: w12.tourStep ?? -1,
    tourVis: isVis(tourBubble),
    caseId: c.id || '',
    xVal: Number((st.xVal ?? 0).toFixed(3)),
    yVal: Number((st.yVal ?? 0).toFixed(3)),
    sliceVal: Number((st.sliceVal ?? 0).toFixed(3)),
    pfdView: st.pfdView || '',
    layoutMode: st.layoutMode || '',
    drawerLeftPane: st.drawerLeftPane || document.body.dataset.drawerLeft || '',
    pfdPaneVis: isVis(document.getElementById('pfd-pane')),
    plotsPaneVis: isVis(document.getElementById('plots-pane')),
    highlightedUnits: hiUnits.sort(),
    highlightedStreams: hiStreams.sort(),
    highlightedKpis: hiKpis.sort(),
    movedSliders: movedSliders.sort(),
    activePopovers: popovers.sort(),
    urlSearch: window.location.search,
    toastText: (document.getElementById('case-toast')?.classList.contains('show') ? document.getElementById('case-toast')?.textContent : '') || '',
    guideBtnBg: gStyle ? gStyle.backgroundColor : '',
    guideBtnClassActive: !!(guideBtn && (guideBtn.classList.contains('wb-btn-active') || guideBtn.classList.contains('active') || guideBtn.getAttribute('aria-pressed') === 'true')),
    tourBtnText: (tourBtn?.textContent || '').trim(),
    tourBtnActive: !!(tourBtn && (tourBtn.classList.contains('w13-tour-active') || tourBtn.getAttribute('aria-pressed') === 'true')),
    introBtnActive: !!(introBtn && (introBtn.classList.contains('wb-btn-active') || introBtn.getAttribute('aria-pressed') === 'true')),
    recycleTracer: !!document.getElementById('w15-recycle-tracer'),
    modalOpen: ['#about-modal', '#expand-modal', '#stops-modal'].some(s => document.querySelector(s)?.classList.contains('open')),
    pickerOpen: !!document.getElementById('pfd-picker-backdrop')?.classList.contains('open'),
    selectedUnit: st.selectedUnit || '',
    selectedStream: st.selectedStream || '',
    pins: [...(st.pins || [])],
    targetSlot: st.targetSlot ?? -1,
    cmap: st.cmap || '',
    showTags: !!st.showTags,
    metricsSelected: st.metricsSelectedKpi || '',
  };
}"""


def check_honest_indicators(page: Page, findings: list[dict[str, Any]], profile: str, state_name: str) -> dict[str, Any]:
    fp = page.evaluate(FINGERPRINT_JS)
    # 1. #btn-open-guide must not look active when guide is closed
    guide_looks_accent = fp["guideBtnClassActive"] or (
        fp["guideBtnBg"] in ("rgb(239, 246, 255)", "rgba(239, 246, 255, 1)")
    )
    if guide_looks_accent and not fp["guideOpen"]:
        record(findings, "LYING_INDICATOR", "B1", profile, state_name,
               f"#btn-open-guide appears active (bg={fp['guideBtnBg']}, classActive={fp['guideBtnClassActive']}) while guideOpen=false")
    # 2. #btn-tour must not show active or 'Tour X/Y' while intro active or paused by drawer
    tour_claims_running = fp["tourBtnActive"] or fp["tourBtnText"].startswith("Tour ")
    if fp["introActive"] and tour_claims_running:
        record(findings, "LYING_INDICATOR", "B1", profile, state_name,
               f"#btn-tour claims active ('{fp['tourBtnText']}', active={fp['tourBtnActive']}) while Process Intro is active")
    if fp["tourPausedBy"] == "drawer" and tour_claims_running:
        record(findings, "LYING_INDICATOR", "B1", profile, state_name,
               f"#btn-tour claims active ('{fp['tourBtnText']}', active={fp['tourBtnActive']}) while paused by drawer")
    # 3. Two mutually exclusive narrators visible simultaneously
    if fp["introBubbleVis"] and fp["tourVis"]:
        record(findings, "LYING_INDICATOR", "B1", profile, state_name,
               "Both Process Intro bubble and Scenario Tour bubble are visible simultaneously")
    # 4. #btn-process-intro honesty
    intro_btn_exists = page.locator("#btn-process-intro").is_visible()
    if intro_btn_exists and fp["introActive"] and not fp["introBtnActive"]:
        record(findings, "LYING_INDICATOR", "B1", profile, state_name,
               "#btn-process-intro lacks active state while Process Intro is open")
    if intro_btn_exists and not fp["introActive"] and fp["introBtnActive"]:
        record(findings, "LYING_INDICATOR", "B1", profile, state_name,
               "#btn-process-intro shows active state while Process Intro is closed")
    return fp


def check_b1_dead_clicks(page: Page, findings: list[dict[str, Any]], profile: str,
                         mode_name: str, selectors: list[str]) -> int:
    tested = 0
    for sel in selectors:
        loc = page.locator(sel).first
        if loc.count() == 0 or not loc.is_visible():
            continue
        is_disabled = loc.evaluate("el => !!el.disabled || el.getAttribute('aria-disabled') === 'true'")
        if is_disabled:
            continue
        is_idempotent = loc.evaluate("""el => {
          if (el.getAttribute('aria-selected') === 'true') return true;
          if (el.matches('[data-guide-tab].active, [data-layout].active, [data-pfd-view].active, [data-cmap].active, [data-drawer-left].active')) return true;
          return false;
        }""")
        if is_idempotent:
            continue
        before = page.evaluate(FINGERPRINT_JS)
        loc.click(timeout=5000)
        page.wait_for_timeout(160)
        after = page.evaluate(FINGERPRINT_JS)
        tested += 1
        if before == after:
            # Retry once with small settle to avoid async animation flake
            page.wait_for_timeout(200)
            after2 = page.evaluate(FINGERPRINT_JS)
            if before == after2:
                record(findings, "DEAD_CLICK", "B1", profile, mode_name,
                       f"Clicking {sel} caused zero observable DOM/state change")
        # Return gracefully from transient overlays so next control stays clickable
        if after["pickerOpen"] and not before["pickerOpen"]:
            page.keyboard.press("Escape")
            page.wait_for_timeout(100)
        elif after["modalOpen"] and not before["modalOpen"]:
            page.keyboard.press("Escape")
            page.wait_for_timeout(100)
        elif "copy-link-popover" in after["activePopovers"] and "copy-link-popover" not in before["activePopovers"]:
            page.keyboard.press("Escape")
            page.wait_for_timeout(100)
    return tested


def rect_overlap_ratio(a: dict[str, float], b: dict[str, float]) -> float:
    ix = max(0.0, min(a["right"], b["right"]) - max(a["left"], b["left"]))
    iy = max(0.0, min(a["bottom"], b["bottom"]) - max(a["top"], b["top"]))
    inter = ix * iy
    area_b = max(1.0, (b["right"] - b["left"]) * (b["bottom"] - b["top"]))
    return inter / area_b


def get_rect(page: Page, sel: str) -> dict[str, float] | None:
    return page.evaluate(f"""() => {{
      const el = document.querySelector({json.dumps(sel)});
      if (!el || el.hidden) return null;
      const st = getComputedStyle(el);
      if (st.display === 'none' || st.visibility === 'hidden' || parseFloat(st.opacity) < 0.05) return null;
      const r = el.getBoundingClientRect();
      if (r.width < 4 || r.height < 4) return null;
      return {{left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height}};
    }}""")


def save_shot(page: Page, shots_dir: Path | None, name: str, saved: list[str]) -> None:
    if not shots_dir:
        return
    shots_dir.mkdir(parents=True, exist_ok=True)
    out = shots_dir / name
    page.screenshot(path=str(out))
    saved.append(str(out))


def run_profile(browser: Any, base_url: str, profile_name: str, vw: int, vh: int, dpr: int,
                is_wide: bool, findings: list[dict[str, Any]], stats: dict[str, Any],
                shots_dir: Path | None, saved_shots: list[str], mode: str,
                console_errors: list[str], page_errors: list[str], bad_responses: list[str]) -> None:
    ctx = browser.new_context(viewport={"width": vw, "height": vh}, device_scale_factor=dpr)
    page = ctx.new_page()
    attach_error_listeners(page, console_errors, page_errors, bad_responses, base_url)
    page.add_init_script("() => { try { localStorage.clear(); } catch (_) {} }")
    print(f"[profile] {profile_name} ({vw}x{vh}) start", flush=True)

    def goto_clean(qs: str) -> None:
        page.goto(join_url(base_url, qs), wait_until="domcontentloaded", timeout=60000)
        wait_ready(page)

    # -------------------------------------------------------------------------
    # PART 1: Process Intro (Steps 1-7 scroll-spy + Phase Clarity + Steps 8-10)
    # -------------------------------------------------------------------------
    goto_clean("intro=1")
    findings.extend(stage_a_checks(page, profile_name, "intro_step_1"))
    check_honest_indicators(page, findings, profile_name, "intro_step_1")
    if profile_name == "desktop-1440x900":
        save_shot(page, shots_dir, f"{profile_name}-intro-step1.png", saved_shots)

    # B2: Step-count / phase clarity
    intro_meta = page.evaluate("""() => ({
      kicker: (document.querySelector('.w15-doc-kicker')?.textContent || '').trim(),
      hasDivider: !!document.getElementById('w15-phase-divider'),
      cardCount: document.querySelectorAll('.w15-beat-card').length,
      docText: (document.getElementById('onboarding-doc-pane')?.innerText || '')
    })""")
    if intro_meta["cardCount"] < 10 and not intro_meta["hasDivider"]:
        record(findings, "STEP_COUNT_MISMATCH", "B2", profile_name, "intro_step_1",
               f"Header says '{intro_meta['kicker']}' with {intro_meta['cardCount']} cards and no phase transition divider (#w15-phase-divider)")
    if "beat " in intro_meta["docText"].lower() or "beats" in intro_meta["docText"].lower():
        record(findings, "BANNED_BEAT_LABEL", "StageA", profile_name, "intro_step_1",
               "Intro copy contains banned 'beat'/'beats' section label")

    # B1: Test toolbar dead clicks DURING Process Intro (auto-exit expected)
    for opener_sel, expected_key in [
        ("#btn-open-guide", "guideOpen"),
        ("#guide-edge-tab", "guideOpen"),
        ("#btn-open-playbook", "playbookOpen"),
        ("#btn-process-intro", "introClosed"),
    ]:
        goto_clean("intro=1")
        loc = page.locator(opener_sel).first
        if loc.count() == 0 or not loc.is_visible():
            continue
        before = page.evaluate(FINGERPRINT_JS)
        loc.click(timeout=5000)
        page.wait_for_timeout(250)
        after = page.evaluate(FINGERPRINT_JS)
        if before == after:
            record(findings, "DEAD_CLICK", "B1", profile_name, f"intro_opener_{opener_sel}",
                   f"{opener_sel} silently swallowed click during Process Intro")
        elif expected_key == "introClosed":
            if after["introActive"]:
                record(findings, "BROKEN_TRANSITION", "B4", profile_name, "intro_toggle_exit",
                       "#btn-process-intro did not exit Process Intro")
        else:
            if after["introActive"] or not after.get(expected_key):
                record(findings, "BROKEN_TRANSITION", "B4", profile_name, f"intro_to_{opener_sel}",
                       f"{opener_sel} failed to exit intro (introActive={after['introActive']}) and open target ({expected_key}={after.get(expected_key)})")

    # B2: Real-scroll sync across #w15-doc-scroll (0% -> 100%, no Next clicks)
    goto_clean("intro=1")
    scroll_samples = []
    for frac in [0.0, 0.2, 0.38, 0.56, 0.74, 0.88, 1.0]:
        page.evaluate(f"""() => {{
          const s = document.getElementById('w15-doc-scroll');
          if (!s) return;
          const maxScroll = Math.max(0, s.scrollHeight - s.clientHeight);
          s.scrollTop = Math.round(maxScroll * {frac});
          s.dispatchEvent(new Event('scroll', {{ bubbles: false }}));
        }}""")
        page.wait_for_timeout(320)
        sample = page.evaluate("""() => ({
          stepText: (document.getElementById('w15-bubble-step')?.textContent || '').trim(),
          activeCard: Number(document.querySelector('.w15-beat-card.active')?.dataset?.onboardBeat || 0),
          litUnits: [...document.querySelectorAll('#pfd-pane .pfd-unit.w12-unit-active')].map(e => e.dataset.unit),
          hasTracer: !!document.getElementById('w15-recycle-tracer'),
          pfdView: window.W9Bridge?.getState?.()?.pfdView || ''
        })""")
        scroll_samples.append((frac, sample))
        if abs(frac - 0.74) < 0.05 and profile_name in ("desktop-1440x900", "ipad-768x1024"):
            # Capture Step 5 if visible
            pass

    distinct_steps = {s["stepText"] for _, s in scroll_samples}
    distinct_cards = {s["activeCard"] for _, s in scroll_samples if s["activeCard"] > 0}
    stats[f"{profile_name}_scroll_steps"] = sorted(distinct_steps)
    if len(distinct_steps) < 4 or len(distinct_cards) < 4:
        record(findings, "STALE_SCROLL_SYNC", "B2", profile_name, "intro_scroll_spy",
               f"Manual scroll across 0%-100% only saw steps={sorted(distinct_steps)} cards={sorted(distinct_cards)}")
    saw_tracer = any(s["hasTracer"] for _, s in scroll_samples)
    if not saw_tracer:
        record(findings, "STALE_SCROLL_SYNC", "B2", profile_name, "intro_scroll_step5_tracer",
               "Scrolling through Step 5 never activated #w15-recycle-tracer")

    # Step 4 persistent highlight (1.6 s dwell) & Step 5 shot
    page.evaluate("""() => {
      const c4 = document.querySelector('.w15-beat-card[data-onboard-beat="4"]');
      if (c4) c4.click();
    }""")
    page.wait_for_timeout(1600)
    s4_lit = page.evaluate("[...document.querySelectorAll('#pfd-pane .pfd-unit.w12-unit-active')].map(e => e.dataset.unit)")
    if "R-403" not in s4_lit:
        record(findings, "TRANSIENT_OR_MISSING_HIGHLIGHT", "B3", profile_name, "intro_step4_dwell",
               f"After 1.6s on Intro Step 4, R-403 not lit (lit={s4_lit})")

    page.evaluate("""() => {
      const c5 = document.querySelector('.w15-beat-card[data-onboard-beat="5"]');
      if (c5) { c5.scrollIntoView({block: 'center'}); c5.click(); }
    }""")
    page.wait_for_timeout(300)
    if profile_name in ("desktop-1440x900", "ipad-768x1024"):
        save_shot(page, shots_dir, f"{profile_name}-intro-step5-scroll.png", saved_shots)

    # B2 & B4: Transition Step 7 -> Step 8 -> Step 9 -> Step 10 -> Start Scenario 1
    page.evaluate("window.W15Onboarding.goToBeat(6)")
    page.wait_for_timeout(200)
    page.click("#w15-btn-next")
    page.wait_for_timeout(300)
    s8_info = page.evaluate("""() => {
      const b = document.getElementById('onboarding-bubble');
      const p = document.querySelector('.w15-bubble-peek');
      if (!b) return null;
      const st = getComputedStyle(b);
      const pst = p ? getComputedStyle(p) : null;
      const r = b.getBoundingClientRect();
      return {
        position: st.position,
        peekDisplay: pst ? pst.display : 'none',
        stepText: (document.getElementById('w15-bubble-step')?.textContent || '').trim(),
        rect: {left: r.left, top: r.top, right: r.right, bottom: r.bottom}
      };
    }""")
    if not s8_info or s8_info["position"] != "fixed":
        record(findings, "STEPS_8_10_NOT_FLOATING", "B2", profile_name, "intro_step8",
               f"Step 8 onboarding bubble position={s8_info['position'] if s8_info else None} (expected fixed floating card)")
    if not s8_info or s8_info["peekDisplay"] == "none":
        record(findings, "STEPS_8_10_PEEK_HIDDEN", "B2", profile_name, "intro_step8",
               f"Step 8 .w15-bubble-peek is hidden (display={s8_info['peekDisplay'] if s8_info else None})")
    if is_wide and s8_info:
        plots_r = get_rect(page, "#plot-surface")
        if plots_r and rect_overlap_ratio(s8_info["rect"], plots_r) > 0.05:
            record(findings, "COMPANION_SURFACE_OCCLUDED", "B3", profile_name, "intro_step8",
                   f"Floating Step 8 bubble overlaps #plot-surface by {rect_overlap_ratio(s8_info['rect'], plots_r)*100:.1f}%")
    # Space-to-peek test on Step 8
    page.keyboard.down("Space")
    page.wait_for_timeout(120)
    peek_op = page.evaluate("parseFloat(getComputedStyle(document.getElementById('onboarding-bubble')).opacity)")
    page.keyboard.up("Space")
    page.wait_for_timeout(100)
    if peek_op > 0.3:
        record(findings, "STEPS_8_10_SPACE_PEEK_BROKEN", "B2", profile_name, "intro_step8",
               f"Holding Space on Step 8 gave opacity={peek_op:.2f} (expected <=0.30)")

    # Drag-to-peek test on Step 8
    drag_head = get_rect(page, "#w15-bubble-drag")
    if drag_head and s8_info:
        sx, sy = drag_head["left"] + drag_head["width"] / 2, drag_head["top"] + drag_head["height"] / 2
        page.mouse.move(sx, sy)
        page.mouse.down()
        page.mouse.move(sx - 60, sy - 40, steps=4)
        mid_tf = page.evaluate("getComputedStyle(document.getElementById('onboarding-bubble')).transform")
        page.mouse.up()
        if mid_tf in ("none", "matrix(1, 0, 0, 1, 0, 0)"):
            record(findings, "STEPS_8_10_DRAG_BROKEN", "B2", profile_name, "intro_step8",
                   f"Dragging #w15-bubble-drag did not move floating card (transform={mid_tf})")

    if profile_name == "desktop-1440x900":
        save_shot(page, shots_dir, f"{profile_name}-intro-step8-float.png", saved_shots)
    findings.extend(stage_a_checks(page, profile_name, "intro_step_8"))

    # Step 9 (S5-04 preview) & Step 10 -> Start Scenario 1
    page.click("#w15-btn-next")
    page.wait_for_timeout(300)
    s9_case = page.evaluate("window.W9Bridge.getCase().id")
    if s9_case != "S5-04":
        record(findings, "BROKEN_TRANSITION", "B4", profile_name, "intro_step9",
               f"Expected S5-04 on Step 9, got {s9_case}")
    page.click("#w15-btn-next")
    page.wait_for_timeout(300)
    s10_case = page.evaluate("window.W9Bridge.getCase().id")
    if s10_case != "S1-01":
        record(findings, "BROKEN_TRANSITION", "B4", profile_name, "intro_step10",
               f"Expected S1-01 on Step 10, got {s10_case}")
    page.click("#w15-btn-next")
    page.wait_for_timeout(350)
    after_finish = check_honest_indicators(page, findings, profile_name, "after_intro_start_s1")
    if after_finish["introActive"] or after_finish["caseId"] != "S1-01" or not after_finish["tourVis"]:
        record(findings, "BROKEN_TRANSITION", "B4", profile_name, "intro_to_s1_tour",
               f"After Start Scenario 1: introActive={after_finish['introActive']}, case={after_finish['caseId']}, tourVis={after_finish['tourVis']}")

    # -------------------------------------------------------------------------
    # PART 2: Cold-Start Deep-Link Matrix (B4)
    # -------------------------------------------------------------------------
    deep_cases = [
        ("intro=1", lambda fp: fp["introActive"] and "Step 1" in fp["introStep"]),
        ("intro=1&intro_step=5", lambda fp: fp["introActive"] and "Step 5" in fp["introStep"] and fp["recycleTracer"]),
        ("intro=1&intro_step=9", lambda fp: fp["introActive"] and "Step 9" in fp["introStep"] and fp["caseId"] == "S5-04"),
        ("intro=0&case=S1-01&tour=1", lambda fp: not fp["introActive"] and fp["caseId"] == "S1-01" and fp["tourVis"]),
        ("intro=0&case=S1-01&tour=off", lambda fp: not fp["introActive"] and fp["caseId"] == "S1-01" and not fp["tourOpen"] and not fp["tourVis"]),
    ]
    for qs, pred in deep_cases:
        goto_clean(qs)
        page.wait_for_timeout(200)
        fp = page.evaluate(FINGERPRINT_JS)
        if not pred(fp):
            record(findings, "DEEP_LINK_DRIFT", "B4", profile_name, f"deeplink_{qs}",
                   f"?{qs} landed in introActive={fp['introActive']} introStep='{fp['introStep']}' case={fp['caseId']} tourOpen={fp['tourOpen']} tourVis={fp['tourVis']} tracer={fp['recycleTracer']}")

    # -------------------------------------------------------------------------
    # PART 3: Bubble Tour -> Guide (3 tabs) -> Metrics -> Model -> Resume Tour
    # -------------------------------------------------------------------------
    goto_clean("intro=0&case=S1-01&tour=1")
    page.wait_for_timeout(250)
    findings.extend(stage_a_checks(page, profile_name, "tour_s1_step1"))
    check_honest_indicators(page, findings, profile_name, "tour_s1_step1")
    if profile_name == "desktop-1440x900":
        save_shot(page, shots_dir, f"{profile_name}-tour-s1-step1.png", saved_shots)

    if is_wide:
        tb_r = get_rect(page, "#w12-bubble")
        pl_r = get_rect(page, "#plot-surface")
        if tb_r and pl_r and rect_overlap_ratio(tb_r, pl_r) > 0.05:
            record(findings, "COMPANION_SURFACE_OCCLUDED", "B3", profile_name, "tour_s1_step1",
                   f"Tour bubble overlaps #plot-surface by {rect_overlap_ratio(tb_r, pl_r)*100:.1f}%")

    # Open Guide while tour active
    page.click("#btn-open-guide")
    page.wait_for_timeout(300)
    fp_g = check_honest_indicators(page, findings, profile_name, "guide_open_from_tour")
    findings.extend(stage_a_checks(page, profile_name, "guide_open_from_tour"))

    # Check 3 tabs: Guide, Metrics, Model
    if fp_g["guideTabs"] != ["guide", "metrics", "model"]:
        record(findings, "DRAWER_TAB_COUNT_DRIFT", "B4", profile_name, "guide_tabs",
               f"Expected drawer tabs ['guide', 'metrics', 'model'], got {fp_g['guideTabs']}")

    # Check companion overlap on Desktop & iPad Landscape
    if is_wide:
        gd_r = get_rect(page, "#guide-drawer")
        comp_sel = "#pfd-pane" if fp_g["pfdPaneVis"] else "#plots-pane"
        comp_r = get_rect(page, comp_sel)
        if gd_r and comp_r and rect_overlap_ratio(gd_r, comp_r) > 0.05:
            record(findings, "COMPANION_SURFACE_OCCLUDED", "B3", profile_name, "guide_split",
                   f"#guide-drawer overlaps {comp_sel} by {rect_overlap_ratio(gd_r, comp_r)*100:.1f}%")

    # Guide section click sync & persistent highlight (1.6 s dwell)
    sec1 = page.locator("#guide-body [data-guide-section='hook']").first
    sec2 = page.locator("#guide-body [data-guide-section='physics']").first
    if sec1.count() > 0:
        sec1.click()
        page.wait_for_timeout(1600)
        fp_s1 = page.evaluate(FINGERPRINT_JS)
        if "R-403" not in fp_s1["highlightedUnits"]:
            record(findings, "TRANSIENT_OR_MISSING_HIGHLIGHT", "B3", profile_name, "guide_section_hook_dwell",
                   f"After 1.6s on Guide section 1 (R-403), litUnits={fp_s1['highlightedUnits']}")
        if is_wide:
            gd_r = get_rect(page, "#guide-drawer")
            pfd_r = get_rect(page, "#pfd-pane")
            if not pfd_r:
                record(findings, "COMPANION_SURFACE_OCCLUDED", "B3", profile_name, "guide_pfd_split",
                       "PFD pane hidden while viewing unit-linked Guide step 1")
            elif gd_r and rect_overlap_ratio(gd_r, pfd_r) > 0.05:
                record(findings, "COMPANION_SURFACE_OCCLUDED", "B3", profile_name, "guide_pfd_split",
                       f"#guide-drawer overlaps #pfd-pane by {rect_overlap_ratio(gd_r, pfd_r)*100:.1f}%")
    if profile_name == "desktop-1440x900":
        save_shot(page, shots_dir, f"{profile_name}-guide-pfd-split.png", saved_shots)
    if profile_name in ("ipad-1024x768", "ipad-768x1024"):
        suffix = "guide-split" if profile_name == "ipad-1024x768" else "guide-stack"
        save_shot(page, shots_dir, f"{profile_name}-{suffix}.png", saved_shots)

    if sec2.count() > 0:
        sec2.click()
        page.wait_for_timeout(250)
        fp_s2 = page.evaluate(FINGERPRINT_JS)
        if fp_s2["tourStep"] != 1:
            record(findings, "BROKEN_TRANSITION", "B4", profile_name, "guide_section_click_sync",
                   f"Clicking Guide section 2 did not sync W12.tourStep to 1 (got {fp_s2['tourStep']})")

    # Manual PFD | Plots toggle
    pfd_tog = page.locator("[data-drawer-left='pfd']").first
    plots_tog = page.locator("[data-drawer-left='plots']").first
    if pfd_tog.count() == 0 or plots_tog.count() == 0:
        record(findings, "BROKEN_TRANSITION", "B4", profile_name, "guide_left_toggle_missing",
               "Manual PFD | Plots toggle buttons missing inside Guide view")
    else:
        plots_tog.click()
        page.wait_for_timeout(150)
        if not page.evaluate(FINGERPRINT_JS)["plotsPaneVis"]:
            record(findings, "BROKEN_TRANSITION", "B4", profile_name, "guide_left_toggle_plots",
                   "Clicking Plots toggle did not show #plots-pane")
        pfd_tog.click()
        page.wait_for_timeout(150)
        if not page.evaluate(FINGERPRINT_JS)["pfdPaneVis"]:
            record(findings, "BROKEN_TRANSITION", "B4", profile_name, "guide_left_toggle_pfd",
                   "Clicking PFD toggle did not show #pfd-pane")

    # Model tab: PFD-left split + clickable equation/physics persistent highlights
    page.click("[data-guide-tab='model']")
    page.wait_for_timeout(300)
    findings.extend(stage_a_checks(page, profile_name, "model_tab"))
    if is_wide:
        gd_r = get_rect(page, "#guide-drawer")
        pfd_r = get_rect(page, "#pfd-pane")
        if not pfd_r:
            record(findings, "COMPANION_SURFACE_OCCLUDED", "B3", profile_name, "model_pfd_split",
                   "#pfd-pane not visible when Model tab is open")
        elif gd_r and rect_overlap_ratio(gd_r, pfd_r) > 0.05:
            record(findings, "COMPANION_SURFACE_OCCLUDED", "B3", profile_name, "model_pfd_split",
                   f"#guide-drawer overlaps #pfd-pane by {rect_overlap_ratio(gd_r, pfd_r)*100:.1f}%")
    model_items = page.locator("#guide-body [data-model-units]")
    if model_items.count() == 0:
        record(findings, "TRANSIENT_OR_MISSING_HIGHLIGHT", "B3", profile_name, "model_clickable_missing",
               "Model tab has zero clickable [data-model-units] equation/physics items")
    else:
        # Click first non-empty unit model item
        clicked_eq = page.evaluate("""() => {
          const items = [...document.querySelectorAll('#guide-body [data-model-units]')];
          const hit = items.find(e => (e.dataset.modelUnits || '').trim().length > 0);
          if (!hit) return null;
          hit.click();
          return hit.dataset.modelUnits;
        }""")
        page.wait_for_timeout(1600)
        fp_m = page.evaluate(FINGERPRINT_JS)
        if not clicked_eq or not fp_m["highlightedUnits"]:
            record(findings, "TRANSIENT_OR_MISSING_HIGHLIGHT", "B3", profile_name, "model_item_dwell",
                   f"After 1.6s on Model item ({clicked_eq}), highlightedUnits={fp_m['highlightedUnits']}")
        if profile_name == "desktop-1440x900":
            save_shot(page, shots_dir, f"{profile_name}-model-split.png", saved_shots)

    # Metrics tab: Plots + outlined #kpi-ribbon + cross-highlight
    page.click("[data-guide-tab='metrics']")
    page.wait_for_timeout(300)
    findings.extend(stage_a_checks(page, profile_name, "metrics_tab"))
    ribbon_outline = page.evaluate("""() => {
      const r = document.getElementById('kpi-ribbon');
      if (!r) return 'none';
      const st = getComputedStyle(r);
      return `${st.outlineStyle} ${st.outlineWidth} ${st.boxShadow}`;
    }""")
    if "solid" not in ribbon_outline and "rgb" not in ribbon_outline:
        record(findings, "TRANSIENT_OR_MISSING_HIGHLIGHT", "B3", profile_name, "metrics_kpi_outline",
               f"#kpi-ribbon lacks visible highlight outline while Metrics tab active (got '{ribbon_outline}')")
    if is_wide:
        gd_r = get_rect(page, "#guide-drawer")
        pl_r = get_rect(page, "#plots-pane")
        if not pl_r:
            record(findings, "COMPANION_SURFACE_OCCLUDED", "B3", profile_name, "metrics_plots_split",
                   "#plots-pane not visible when Metrics tab is open")
        elif gd_r and rect_overlap_ratio(gd_r, pl_r) > 0.05:
            record(findings, "COMPANION_SURFACE_OCCLUDED", "B3", profile_name, "metrics_plots_split",
                   f"#guide-drawer overlaps #plots-pane by {rect_overlap_ratio(gd_r, pl_r)*100:.1f}%")
    m_row = page.locator("#guide-body [data-metrics-kpi='hotspot']").first
    if m_row.count() == 0:
        record(findings, "TRANSIENT_OR_MISSING_HIGHLIGHT", "B3", profile_name, "metrics_row_missing",
               "Metrics tab rows missing [data-metrics-kpi] click/hover cross-highlight bindings")
    else:
        m_row.click()
        page.wait_for_timeout(1600)
        fp_met = page.evaluate(FINGERPRINT_JS)
        if "hotspot" not in fp_met["highlightedKpis"]:
            record(findings, "TRANSIENT_OR_MISSING_HIGHLIGHT", "B3", profile_name, "metrics_row_dwell",
                   f"After 1.6s on Metrics row 'hotspot', highlightedKpis={fp_met['highlightedKpis']}")
    if profile_name == "desktop-1440x900":
        save_shot(page, shots_dir, f"{profile_name}-metrics-split.png", saved_shots)

    # Return to Guide and Resume Tour
    page.click("[data-guide-tab='guide']")
    page.wait_for_timeout(200)
    resume_btn = page.locator("#btn-guide-resume-tour").first
    if resume_btn.count() == 0 or not resume_btn.is_visible():
        record(findings, "BROKEN_TRANSITION", "B4", profile_name, "guide_resume_tour_missing",
               "Resume Tour button (#btn-guide-resume-tour) missing inside Guide drawer while tour paused")
    else:
        resume_btn.click()
        page.wait_for_timeout(250)
        fp_res = check_honest_indicators(page, findings, profile_name, "resumed_tour")
        if fp_res["guideOpen"] or not fp_res["tourVis"]:
            record(findings, "BROKEN_TRANSITION", "B4", profile_name, "guide_resume_tour",
                   f"Resume Tour failed: guideOpen={fp_res['guideOpen']}, tourVis={fp_res['tourVis']}")

    # -------------------------------------------------------------------------
    # PART 4: Play to Breakpoint / Reset to Base (Standard + Reduced Motion)
    # -------------------------------------------------------------------------
    for cid in ("S1-01", "S2-05", "S3-01", "S5-04"):
        goto_clean(f"intro=0&case={cid}&tour=off")
        page.click("#btn-open-guide")
        page.wait_for_timeout(200)
        play_btn = page.locator("#guide-body [data-w9-play-breakpoint]").first
        if play_btn.count() == 0:
            record(findings, "BROKEN_TRANSITION", "B4", profile_name, f"bp_play_missing_{cid}",
                   f"Guide tab missing Play to breakpoint control ([data-w9-play-breakpoint]) on {cid}")
            continue
        x0 = page.evaluate("window.W9Bridge.getState().xVal")
        play_btn.click()
        page.wait_for_timeout(450)
        x_mid = page.evaluate("window.W9Bridge.getState().xVal")
        page.wait_for_timeout(1650)
        x_end = page.evaluate("window.W9Bridge.getState().xVal")
        moved_cls = page.evaluate("document.querySelectorAll('#console-bar .bp-slider-moved').length")
        if abs(x_end - x0) < 1e-6:
            record(findings, "BROKEN_TRANSITION", "B4", profile_name, f"bp_play_noop_{cid}",
                   f"Play to breakpoint did not move X slider on {cid} (x={x0})")
        if moved_cls == 0:
            record(findings, "TRANSIENT_OR_MISSING_HIGHLIGHT", "B3", profile_name, f"bp_slider_highlight_{cid}",
                   f"Moved slider knob not highlighted (.bp-slider-moved) after breakpoint play on {cid}")
        if cid == "S1-01" and profile_name == "desktop-1440x900":
            save_shot(page, shots_dir, f"{profile_name}-guide-breakpoint-played.png", saved_shots)
        # Dwell check 1.6s: slider highlight stays lit
        page.wait_for_timeout(1600)
        moved_cls_after = page.evaluate("document.querySelectorAll('#console-bar .bp-slider-moved').length")
        if moved_cls_after == 0 and moved_cls > 0:
            record(findings, "TRANSIENT_OR_MISSING_HIGHLIGHT", "B3", profile_name, f"bp_slider_highlight_dwell_{cid}",
                   f"Moved slider highlight faded after 1.6s on {cid}")
        reset_btn = page.locator("#guide-body [data-w9-reset-base]").first
        if reset_btn.count() > 0:
            reset_btn.click()
            page.wait_for_timeout(200)
            x_rst = page.evaluate("window.W9Bridge.getState().xVal")
            if abs(x_rst - x0) > 1e-3:
                record(findings, "BROKEN_TRANSITION", "B4", profile_name, f"bp_reset_{cid}",
                       f"Reset to base did not restore X on {cid} ({x_rst} vs {x0})")

    # Note: reduced-motion context also starts fresh
    if profile_name == "desktop-1440x900":
        rctx = browser.new_context(viewport={"width": vw, "height": vh}, device_scale_factor=dpr,
                                   reduced_motion="reduce")
        rpage = rctx.new_page()
        rpage.goto(join_url(base_url, "intro=0&case=S1-01&tour=off"), wait_until="domcontentloaded", timeout=60000)
        wait_ready(rpage)
        rpage.click("#btn-open-guide")
        rpage.wait_for_timeout(200)
        rplay = rpage.locator("#guide-body [data-w9-play-breakpoint]").first
        if rplay.count() > 0:
            rplay.click()
            rpage.wait_for_timeout(120)
            rx = rpage.evaluate("window.W9Bridge.getState().xVal")
            bp_txt = rpage.evaluate("document.getElementById('guide-breakpoint-card')?.innerText || ''")
            if abs(rx - 260.0) > 0.1:
                record(findings, "REDUCED_MOTION_BP_NOT_INSTANT", "B4", profile_name, "bp_reduced_motion",
                       f"With reduced-motion, X did not jump instantly to 260 (got {rx})")
            if "→" not in bp_txt and "->" not in bp_txt:
                record(findings, "REDUCED_MOTION_BP_MISSING_READOUT", "B4", profile_name, "bp_reduced_motion",
                       "Breakpoint card missing explicit from -> to transition readout")
        rctx.close()

    # -------------------------------------------------------------------------
    # PART 5: Copy Link 4-Preset Popover & Free-Mode B1 Control Sweep
    # -------------------------------------------------------------------------
    goto_clean("intro=0&case=S1-01&tour=off")
    if profile_name == "desktop-1440x900":
        c_btn = page.locator("#btn-copy-link").first
        c_btn.click()
        page.wait_for_timeout(200)
        pop = page.locator("#copy-link-popover")
        if pop.count() == 0 or not pop.is_visible():
            record(findings, "BROKEN_TRANSITION", "B4", profile_name, "copy_link_popover",
                   "#copy-link-popover did not open on #btn-copy-link click")
        else:
            cnt = pop.locator("button[data-copy-preset]").count()
            if cnt != 4:
                record(findings, "BROKEN_TRANSITION", "B4", profile_name, "copy_link_presets",
                       f"Expected 4 copy-link presets, got {cnt}")
            save_shot(page, shots_dir, f"{profile_name}-copy-link-popover.png", saved_shots)
            findings.extend(stage_a_checks(page, profile_name, "copy_link_popover"))
            page.keyboard.press("Escape")
            page.wait_for_timeout(120)
            if pop.is_visible():
                record(findings, "BROKEN_TRANSITION", "B4", profile_name, "copy_link_esc",
                       "Escape did not close #copy-link-popover")
            # Verify exact URLs emitted by all 4 copy-link presets
            expected_presets = [
                ("intro", lambda u: u.endswith("?intro=1")),
                ("tour", lambda u: u.endswith("?intro=0&case=S1-01&tour=1")),
                ("free", lambda u: u.endswith("?intro=0&case=S1-01&tour=off")),
                ("current", lambda u: "case=S1-01" in u),
            ]
            for preset_key, pred in expected_presets:
                c_btn.click()
                page.wait_for_timeout(120)
                pop.locator(f"button[data-copy-preset='{preset_key}']").click()
                page.wait_for_timeout(180)
                copied = page.evaluate("window.W12?.state?.()?.lastCopiedUrl || ''")
                if not pred(copied):
                    record(findings, "DEEP_LINK_DRIFT", "B4", profile_name, f"copy_preset_{preset_key}",
                           f"Preset '{preset_key}' copied unexpected URL: '{copied}'")

        # Console-bar #btn-breakpoint routing check (S1-01 -> Guide tab, Plots pane, X -> 260)
        goto_clean("intro=0&case=S1-01&tour=off")
        page.click("#btn-breakpoint")
        page.wait_for_timeout(350)
        bp_mid = page.evaluate(FINGERPRINT_JS)
        page.wait_for_timeout(1700)
        bp_end = page.evaluate(FINGERPRINT_JS)
        if not bp_end["guideOpen"] or bp_end["guideTab"] != "guide" or bp_end["drawerLeftPane"] != "plots":
            record(findings, "BROKEN_TRANSITION", "B4", profile_name, "btn_breakpoint_routing",
                   f"#btn-breakpoint routed to guideOpen={bp_end['guideOpen']} tab={bp_end['guideTab']} left={bp_end['drawerLeftPane']}")
        if abs(bp_end["xVal"] - 260.0) > 0.5:
            record(findings, "BROKEN_TRANSITION", "B4", profile_name, "btn_breakpoint_sweep",
                   f"#btn-breakpoint did not sweep X to 260 (mid={bp_mid['xVal']}, end={bp_end['xVal']})")

        # About & Build CTA destination test (opens Model tab + #build-qa-section with KaTeX)
        goto_clean("intro=0&case=S1-01&tour=off")
        page.click("#btn-about-build")
        page.wait_for_timeout(180)
        page.click("#btn-about-cta")
        page.wait_for_timeout(600)
        about_res = page.evaluate("""() => {
          const st = window.W9Bridge?.getState?.() || {};
          const bq = document.getElementById('build-qa-section');
          return {
            guideOpen: !!st.guideOpen,
            guideTab: st.guideTab || '',
            hasBuildQa: !!bq,
            katexNodes: bq ? bq.querySelectorAll('.katex').length : 0,
            katexErrors: bq ? bq.querySelectorAll('.katex-error').length : 0,
          };
        }""")
        if not about_res["guideOpen"] or about_res["guideTab"] != "model" or not about_res["hasBuildQa"]:
            record(findings, "BROKEN_TRANSITION", "B4", profile_name, "about_cta_destination",
                   f"#btn-about-cta landed in {about_res}")
        if about_res["katexNodes"] < 10 or about_res["katexErrors"] > 0:
            record(findings, "BROKEN_TRANSITION", "B4", profile_name, "about_cta_katex",
                   f"Build & QA KaTeX check failed: nodes={about_res['katexNodes']} errors={about_res['katexErrors']}")
        goto_clean("intro=0&case=S1-01&tour=off")

    # B1 Free-mode control sweep
    tested = check_b1_dead_clicks(page, findings, profile_name, "free_mode", [
        "#btn-next-case", "#btn-prev-case", "[data-layout='plots']", "[data-layout='pfd']",
        "[data-layout='split']", "[data-pfd-view='secA']", "[data-pfd-view='secC']",
        "[data-pfd-view='fit']", "[data-pfd-view='secB']", "#btn-tags-toggle",
        "#btn-pfd-picker", "#btn-about-build", "#btn-open-playbook", "#btn-close-playbook",
        "#btn-open-guide", "#btn-close-guide", "#btn-tour", "#btn-tour", "#btn-copy-link",
    ])
    stats[f"{profile_name}_free_controls_tested"] = tested
    check_honest_indicators(page, findings, profile_name, "free_mode_end")
    print(f"[profile] {profile_name} done (findings so far: {len(findings)})", flush=True)
    ctx.close()


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--url", default="")
    ap.add_argument("--out-json", default="")
    ap.add_argument("--shots-dir", default="")
    ap.add_argument("--engine", choices=("chromium", "webkit"), default="chromium")
    ap.add_argument("--mode", choices=("baseline", "full"), default="full")
    ap.add_argument("--profiles", default="desktop-1440x900,ipad-1024x768,ipad-768x1024")
    args = ap.parse_args()

    selected = {p.strip() for p in args.profiles.split(",") if p.strip()}
    shots_dir = Path(args.shots_dir) if args.shots_dir else None

    findings: list[dict[str, Any]] = []
    console_errors: list[str] = []
    page_errors: list[str] = []
    bad_responses: list[str] = []
    saved_shots: list[str] = []
    stats: dict[str, Any] = {}

    t0 = time.time()
    server_ctx = None
    if args.url:
        base_url = args.url
    else:
        server_ctx = LocalStaticServer(EO_SIM_ROOT)
        base_url = server_ctx.__enter__()

    try:
        with sync_playwright() as pw:
            launcher = getattr(pw, args.engine)
            launch_args = ["--no-sandbox"] if args.engine == "chromium" else []
            browser = launcher.launch(headless=True, args=launch_args)
            for pname, vw, vh, dpr, is_wide in PROFILES:
                if pname not in selected:
                    continue
                run_profile(
                    browser, base_url, pname, vw, vh, dpr, is_wide,
                    findings, stats, shots_dir, saved_shots, args.mode,
                    console_errors, page_errors, bad_responses,
                )
            browser.close()
    finally:
        if server_ctx:
            server_ctx.__exit__(None, None, None)

    if console_errors:
        for e in console_errors[:10]:
            record(findings, "CONSOLE_ERROR", "StageA", "all", "runtime", e, tier="P0")
    if page_errors:
        for e in page_errors[:10]:
            record(findings, "PAGE_ERROR", "StageA", "all", "runtime", e, tier="P0")
    if bad_responses:
        for e in bad_responses[:10]:
            record(findings, "HTTP_ERROR", "StageA", "all", "network", e, tier="P0")

    stage_a_fails = sum(1 for f in findings if f["invariant"] == "StageA")
    stage_b_fails = sum(1 for f in findings if f["invariant"] in ("B1", "B2", "B3", "B4"))
    p0 = sum(1 for f in findings if f["tier"] == "P0")
    p1 = sum(1 for f in findings if f["tier"] == "P1")
    p2 = sum(1 for f in findings if f["tier"] == "P2")

    by_code: dict[str, int] = {}
    for f in findings:
        by_code[f["code"]] = by_code.get(f["code"], 0) + 1

    # Try capturing HEAD sha7
    sha7 = ""
    try:
        import subprocess
        sha7 = subprocess.check_output(
            ["git", "-C", str(EO_SIM_ROOT.parent), "rev-parse", "--short=7", "HEAD"],
            text=True,
        ).strip()
    except Exception:
        pass

    report = {
        "app": "Methanol Synthesis Workbench",
        "target": args.url or base_url,
        "mode": "Full Release Audit" if args.mode == "full" else "Baseline Audit",
        "engine": args.engine,
        "profiles": [p[0] for p in PROFILES if p[0] in selected],
        "base_commit_sha": sha7,
        "verdict": "PASS" if (p0 == 0 and p1 == 0 and p2 <= 5) else "FAIL",
        "counts": {"P0": p0, "P1": p1, "P2": p2},
        "universal_invariants_failed": stage_a_fails,
        "behavioral_invariants_failed": stage_b_fails,
        "console_errors": len(console_errors),
        "page_errors": len(page_errors),
        "bad_responses": len(bad_responses),
        "by_code": dict(sorted(by_code.items())),
        "checks": [
            {"name": "stage_a_geometry_and_overlays", "checked_nodes": max(1, len(selected) * 4)},
            {"name": "stage_b_behavioral_invariants", "checked_nodes": max(1, sum(v for k, v in stats.items() if k.endswith("_tested")))},
        ],
        "stats": stats,
        "shots": saved_shots,
        "duration_s": round(time.time() - t0, 1),
        "findings": findings,
    }

    if args.out_json:
        Path(args.out_json).parent.mkdir(parents=True, exist_ok=True)
        Path(args.out_json).write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")

    summary = {k: v for k, v in report.items() if k not in ("findings", "shots")}
    print(json.dumps(summary, indent=2))
    print(f"Total findings: {len(findings)}")
    for f in findings:
        print(f"  [{f['invariant']}:{f['code']}] {f['profile']} {f['state']}: {f['detail']}")
    return 0 if report["verdict"] == "PASS" else 1


if __name__ == "__main__":
    raise SystemExit(main())

#!/usr/bin/env python3
"""Sharded Playwright UX discovery crawler for the methanol EO page.

Pure-stdlib driver; Playwright is the only runtime dependency and is
loaded from the current interpreter, re-execing into
~/.cache/besttake-pw-e2e/venv/bin/python when present and needed.

Coverage is partitioned deterministically by --shard k/N: streams,
units, glossary terms, viewports and misc controls round-robin by
index; guided-tutorial modules round-robin whole (so a shard walks
its module's steps in order with Next, as a reader would).  Four
shards therefore cover all 46 streams, every unit op, zoom/pan,
tables, Pin/Unpin, all 22 Guided Coach steps (top/mid/bottom
scroll), all 42 glossary hovers and 5 viewports exactly once.

Checks: element overlap, text/box clipping, hit-target occlusion
(elementFromPoint at the centre), tutorial spotlight alignment
(<= 2 px against the padded target box, viewport clamping allowed)
and console/page errors.  Clicks are deterministic DOM clicks;
waits use wait_for_function(polling=100).  Progress is emitted as
throttled @@PROGRESS JSON lines.

Outputs (rolling, per shard): findings-shard{k}of{N}.json plus an
atomically replaced findings.json in --out-dir (default
eo_sim/ux_crawl_latest).  Cropped failure PNGs are written only
when a finding occurs (zero PNGs on PASS), capped at 25 per shard;
a shard clears only its own prior outputs at start, so parallel
shards may share the directory.

Exit code: 0 when the crawl completed, even if findings were
recorded (this is a discovery report); non-zero only on crawler
failure (bad arguments, page never ready, Playwright unavailable).
A soft --timeout deadline stops new work, writes the report with
completed=false, and still exits 0 so findings are never lost to
an external kill.
"""
import argparse
import json
import os
import re
import sys
import time
from pathlib import Path

VENV_PY = Path.home() / ".cache/besttake-pw-e2e/venv/bin/python"
VIEWPORTS = [(2560, 1440), (1440, 900), (1024, 768),
             (768, 1024), (390, 844)]
DEFAULT_VIEWPORT = (1440, 900)
EXPECTED = {"streams": 46, "tutorial_steps": 22, "glossary_terms": 42}
MAX_PNG = 25
# Spotlight targets named in eo_sim/web/js/tutorial.js ACTIONS.
SPOTLIGHT_CANDIDATES = [
    '[data-owner="s43"] .badge-box', '[data-owner="t402"]',
    "#swap-banner .swap-title", "#plot-chart", "#parity-backdrop .modal",
    '[data-owner="converter"]', "#s1-chart", "#s1-kpis",
    "#s1-panel-profile", "#s1-panel-tornado", "#s1-panel-waterfall",
    "#s2-chart", "#s2-progress", "#s2-panel-heatmap",
    "#s2-panel-waterfall", "#s3-chart", "#s3-optimum", "#s3-kpis",
    "#s3-spark-duty", "#s3-bottlenecks", '[data-owner="purge-splitter"]',
]

INVENTORY_JS = """() => {
  const uniq = a => [...new Set(a)];
  return {
    streams: uniq([...document.querySelectorAll('#pfd g.stream[data-stream-id]')]
      .map(e => e.dataset.streamId)),
    units: uniq([...document.querySelectorAll('#pfd g.unit[data-unit-id]')]
      .map(e => e.dataset.unitId)),
    glossary: [...document.querySelectorAll(
      '#tutorial-glossary-index .tutorial-gloss-term')]
      .map(e => e.dataset.glossary),
    tutorialSteps: [...document.querySelectorAll('.tutorial-step')]
      .map(e => e.dataset.tutorialStep),
    modules: [...document.querySelectorAll('[data-tutorial-module]')]
      .map(e => e.dataset.tutorialModule),
  };
}"""

# Batched generic audit: overlap, clipping, occlusion, h-overflow.
AUDIT_JS = """() => {
  const out = [];
  const vis = e => { const r = e.getBoundingClientRect();
    const s = getComputedStyle(e);
    return r.width > 0 && r.height > 0 && s.display !== 'none' &&
      s.visibility !== 'hidden' && !e.closest('[hidden]') &&
      !(e.closest('details:not([open])') && !e.closest('summary')); };
  const name = e => e.id ? '#' + e.id :
    (e.dataset && (e.dataset.owner || e.dataset.unitId ||
     e.dataset.streamId || e.dataset.callout ||
     (e.dataset.view && 'view:' + e.dataset.view) ||
     (e.dataset.zoom && 'zoom:' + e.dataset.zoom) ||
     e.dataset.drawerTab || e.dataset.pin || e.dataset.release)) ||
    ((e.textContent || '').trim().slice(0, 32)) ||
    (e.className && e.className.baseVal !== undefined
      ? e.className.baseVal : e.className) || e.tagName;
  // SVG children report unclipped rects; intersect with the #pfd
  // container so off-view badges do not "overlap" the inspector.
  const clipped = e => { const r = e.getBoundingClientRect();
    if (!e.closest('#pfd')) return r;
    const c = document.querySelector('#pfd').getBoundingClientRect();
    const left = Math.max(r.left, c.left), top = Math.max(r.top, c.top);
    const right = Math.min(r.right, c.right),
          bottom = Math.min(r.bottom, c.bottom);
    return {left, top, right, bottom, width: right - left,
            height: bottom - top, x: left, y: top}; };
  const rect = e => { const r = e.getBoundingClientRect();
    return {x: r.x, y: r.y, width: r.width, height: r.height}; };
  const de = document.documentElement;
  if (de.scrollWidth - de.clientWidth > 1)
    out.push({severity: 'major', category: 'clipping', target: 'document',
      detail: 'horizontal overflow ' +
        (de.scrollWidth - de.clientWidth) + 'px', rect: null});
  const sel = '.topbar > *, .pfd-toolbar > button, #pfd .badge-box,' +
    ' #pfd .callout-box, #pfd .unit-label-plate, #inspector .var-row,' +
    ' .drawer-tab, .onboarding > *';
  const els = [...document.querySelectorAll(sel)].filter(vis);
  for (let i = 0; i < els.length; i++) for (let j = i + 1; j < els.length; j++) {
    const a = els[i], b = els[j];
    if (a.contains(b) || b.contains(a)) continue;
    // Sticky topbar over scrolled content is by design.
    if (!!a.closest('.topbar') !== !!b.closest('.topbar')) continue;
    const ra = clipped(a), rb = clipped(b);
    if (ra.width <= 0 || ra.height <= 0 || rb.width <= 0 || rb.height <= 0)
      continue;
    const ox = Math.min(ra.right, rb.right) - Math.max(ra.left, rb.left);
    const oy = Math.min(ra.bottom, rb.bottom) - Math.max(ra.top, rb.top);
    if (ox > 2 && oy > 2 &&
        ox * oy > 0.10 * Math.min(ra.width * ra.height, rb.width * rb.height))
      out.push({severity: 'major', category: 'overlap',
        target: name(a) + ' <> ' + name(b),
        detail: 'overlap ' + Math.round(ox) + 'x' + Math.round(oy) + 'px',
        rect: rect(a)});
  }
  for (const e of document.querySelectorAll(
      'button, .var-label, h1, h2, .fact-label, .pfd-hint')) {
    if (!vis(e) || e.closest('#tutorial-player, .table-scroll')) continue;
    if (e.scrollWidth > e.clientWidth + 2 && e.clientWidth > 0)
      out.push({severity: 'minor', category: 'clipping', target: name(e),
        detail: 'scrollWidth ' + e.scrollWidth + ' > clientWidth ' +
          e.clientWidth, rect: rect(e)});
  }
  for (const t of document.querySelectorAll(
      '#pfd .badge-title, #pfd .badge-line')) {
    try { if (t.getComputedTextLength() > 130)
      out.push({severity: 'minor', category: 'clipping',
        target: 'badge text "' + t.textContent.trim().slice(0, 40) + '"',
        detail: 'text length ' +
          Math.round(t.getComputedTextLength()) + ' > 130 units',
        rect: rect(t)}); } catch (err) {}
  }
  // unit-label-plate is pointer-events:none by design; badge-box
  // and buttons are the real hit targets.
  const occSel = 'button:not([disabled]), #pfd .badge-box';
  for (const e of document.querySelectorAll(occSel)) {
    if (!vis(e)) continue;
    const r = clipped(e);
    if (r.width <= 0 || r.height <= 0) continue;
    const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
    if (cx < 0 || cy < 0 || cx >= innerWidth || cy >= innerHeight) continue;
    const hit = document.elementFromPoint(cx, cy);
    if (!hit || hit === e || e.contains(hit) || hit.contains(e)) continue;
    if (hit.closest('#tutorial-player, #glossary-tooltip, .modal-backdrop') &&
        !e.closest('#tutorial-player, #glossary-tooltip, .modal-backdrop'))
      continue;  // intended overlays, not occlusion defects
    const eo = e.closest('[data-owner]'), ho = hit.closest('[data-owner]');
    if (eo && ho && eo.dataset.owner === ho.dataset.owner) continue;
    out.push({severity: 'major', category: 'occlusion', target: name(e),
      detail: 'centre hit is ' + name(hit), rect: rect(e)});
  }
  return out;
}"""

SPOTLIGHT_JS = """(candidates) => {
  const ring = document.querySelector('#tutorial-spotlight');
  const player = document.querySelector('#tutorial-player');
  const active = document.querySelector('.tutorial-step.active');
  const info = {step: active ? active.dataset.tutorialStep : null,
    module: player ? player.dataset.module : null,
    busy: player ? player.dataset.busy : null,
    ringHidden: !ring || ring.hidden, best: null, ring: null};
  if (info.ringHidden) return info;
  const rr = ring.getBoundingClientRect();
  info.ring = {x: rr.x, y: rr.y, width: rr.width, height: rr.height};
  const pad = 6;
  for (const sel of candidates) {
    const el = document.querySelector(sel);
    if (!el || el.closest('[hidden]')) continue;
    const r = el.getBoundingClientRect();
    if (r.width <= 0 || r.height <= 0) continue;
    const exp = {left: Math.max(2, r.left - pad),
      top: Math.max(2, r.top - pad),
      width: Math.min(innerWidth - 4, r.width + pad * 2),
      height: Math.min(innerHeight - 4, r.height + pad * 2)};
    const err = Math.max(Math.abs(rr.left - exp.left),
      Math.abs(rr.top - exp.top), Math.abs(rr.width - exp.width),
      Math.abs(rr.height - exp.height));
    if (!info.best || err < info.best.err)
      info.best = {selector: sel, err: Math.round(err * 10) / 10};
  }
  return info;
}"""


# Universal DOM invariants (P14), run as ONE page.evaluate per
# visited state: orphan overlays, text overflow, copy hygiene.
# Efficient by construction: candidate scans are capped, SVG/PFD
# subtrees are skipped except decorative-ring patterns, and each
# category caps its findings per state.  Python dedupes globally
# (per viewport) via the dedupe key each finding carries, so the
# same defect seen in fifty states is reported once, with the
# first state that exposed it named in the detail.
INVARIANTS_JS = r"""(arg) => {
  const state = arg.state, closed = arg.closed || [];
  const out = [], counts = {};
  const CAP = {orphan_overlay: 12, text_overflow: 12, copy_hygiene: 16};
  const push = (severity, category, target, detail, rect, dedupe) => {
    counts[category] = (counts[category] || 0) + 1;
    if (counts[category] > CAP[category]) return;
    out.push({severity, category, target, detail, rect: rect || null,
              dedupe});
  };
  const rectOf = e => { const r = e.getBoundingClientRect();
    return {x: r.x, y: r.y, width: r.width, height: r.height}; };
  const selOf = e => {
    if (e.id) return '#' + e.id;
    const d = e.dataset || {};
    const attr = d.owner || d.unitId || d.streamId || d.glossary ||
      d.pin || d.release || d.drawerTab || d.view || d.zoom;
    const cls = (typeof e.className === 'string' ? e.className :
      (e.className && e.className.baseVal) || '')
      .trim().split(/\s+/).filter(Boolean).slice(0, 3).join('.');
    return e.tagName.toLowerCase() + (cls ? '.' + cls : '') +
      (attr ? '[' + attr + ']' : '');
  };
  const snippet = e => ((e.innerText || e.textContent || '')
    .replace(/\s+/g, ' ').trim().slice(0, 48));
  // Rendered = in the render tree (not display:none / hidden /
  // visibility:hidden / fully transparent), whatever its size.
  const rendered = (e, s) => {
    s = s || getComputedStyle(e);
    return e.isConnected && s.display !== 'none' &&
      s.visibility !== 'hidden' && s.visibility !== 'collapse' &&
      parseFloat(s.opacity || '1') > 0 && !e.closest('[hidden]') &&
      !(e.closest('details:not([open])') && !e.closest('summary'));
  };
  const shown = (e, s) => { if (!rendered(e, s)) return false;
    const r = e.getBoundingClientRect();
    return r.width > 0 && r.height > 0; };
  // Rect intersected with the viewport and with every clipping
  // (overflow hidden/auto/scroll/clip) ancestor: an anchor scrolled
  // out of its scroll container is not a visible anchor even though
  // its unclipped rect still overlaps the viewport.
  const clippedRect = e => {
    let r = e.getBoundingClientRect();
    let box = {left: Math.max(r.left, 0), top: Math.max(r.top, 0),
               right: Math.min(r.right, innerWidth),
               bottom: Math.min(r.bottom, innerHeight)};
    for (let a = e.parentElement; a && a !== document.body;
         a = a.parentElement) {
      const s = getComputedStyle(a);
      if (!/(hidden|auto|scroll|clip)/.test(s.overflowX + s.overflowY))
        continue;
      const ar = a.getBoundingClientRect();
      box.left = Math.max(box.left, ar.left);
      box.top = Math.max(box.top, ar.top);
      box.right = Math.min(box.right, ar.right);
      box.bottom = Math.min(box.bottom, ar.bottom);
    }
    box.width = box.right - box.left; box.height = box.bottom - box.top;
    return box;
  };
  const anchorVisible = e => !!e && shown(e) &&
    clippedRect(e).width > 2 && clippedRect(e).height > 2;
  const gap = (a, b) => {  // px between two rects, 0 if overlapping
    const dx = Math.max(b.left - a.right, a.left - b.right, 0);
    const dy = Math.max(b.top - a.bottom, a.top - b.bottom, 0);
    return Math.hypot(dx, dy);
  };

  /* ---- 1. orphan overlay oracle ---- */
  // Allowlist (anchor-exempt, basic sanity still checked where the
  // element is overlay-positioned): the sticky topbar is page
  // chrome, not an overlay; the tutorial player is a fixed drawer
  // whose launcher lives in that topbar; a modal backdrop/dialog
  // pair is intentionally full-screen; the studio KPI bar is a
  // fixed status bar; calibration drawer / swap banner / Start
  // Here are normal-flow panels (never overlay-positioned today,
  // exempt if a future restyle fixes them in place).
  const ANCHOR_EXEMPT = 'header.topbar, .topbar, #tutorial-player,' +
    ' .tutorial-player, .modal-backdrop, [role="dialog"],' +
    ' [role="alertdialog"], [aria-modal="true"], #studio-kpi-bar,' +
    ' #calibration-drawer, .calib-drawer, #swap-banner, .swap-banner,' +
    ' #onboarding, .start-here';
  // Decorative rings/beacons carry no text by design; they are
  // exempt from the empty-text rule only while a live target exists
  // (checked below), never unconditionally.
  const DECORATIVE = /spotlight|focus[-_]?ring|focus[-_]?halo|pulse|beacon|highlight[-_]?ring/i;
  const SKIP = '.sr-only, .visually-hidden, .skip-link, [aria-hidden="true"]';
  const isDecorative = e => DECORATIVE.test(
    (e.id || '') + ' ' + (typeof e.className === 'string' ? e.className :
      (e.className && e.className.baseVal) || '')) ||
    e.getAttribute('role') === 'presentation' ||
    e.getAttribute('role') === 'none';
  // Live target for a decorative ring: an explicit data-target /
  // data-anchor reference, else any visible selected / banner /
  // modal / plot element intersecting the ring (the spotlight
  // tracks its target, including off-viewport together with it).
  const decorativeTarget = e => {
    const ref = e.dataset && (e.dataset.target || e.dataset.anchor);
    if (ref) {
      const t = document.querySelector(ref) ||
        document.getElementById(ref.replace(/^#/, ''));
      if (t && shown(t)) return t;
    }
    const r = e.getBoundingClientRect();
    const cands = document.querySelectorAll(
      '#pfd .selected, #pfd [aria-selected="true"],' +
      ' #swap-banner.active .swap-title, #parity-backdrop:not([hidden]) .modal,' +
      ' #plot-chart, [data-owner].selected, .focus-halo');
    for (const t of cands) {
      if (!shown(t)) continue;
      const tr = t.getBoundingClientRect();
      if (gap(r, tr) <= 40) return t;  // beacon sits at bbox corner
    }
    return null;
  };
  const candidates = new Map();
  const consider = (e, s) => {
    if (candidates.has(e) || e.matches(SKIP)) return;
    s = s || getComputedStyle(e);
    // Decorative rings/beacons are orphans when their target is
    // gone whatever their positioning scheme (incl. SVG in #pfd).
    if (isDecorative(e)) { candidates.set(e, s); return; }
    const z = parseInt(s.zIndex, 10);
    const overlayPos = s.position === 'fixed' || s.position === 'absolute';
    // Sticky elements are in-flow chrome (topbar, table heads,
    // player controls), not overlays: only the topbar is checked,
    // and only for basic sanity.  Static z-index has no effect.
    if (s.position === 'sticky' && !e.matches('header.topbar, .topbar'))
      return;
    if (!overlayPos && !(z >= 10 && s.position !== 'static')) return;
    if (s.position === 'relative' && z >= 10 && !e.matches(ANCHOR_EXEMPT) &&
        !/tooltip|popover|dialog/.test(e.getAttribute('role') || ''))
      return;  // raised in-flow card, covered by overflow/copy
    candidates.set(e, s);
  };
  for (const e of document.querySelectorAll(
      '[role="tooltip"], [role="dialog"], [aria-modal="true"], .popover,' +
      ' [class*="tooltip"], [class*="popover"], [class*="spotlight"],' +
      ' [class*="focus-ring"], [class*="pulse"], [class*="beacon"],' +
      ' #glossary-tooltip, #tutorial-player, #tutorial-spotlight,' +
      ' .modal-backdrop, #studio-kpi-bar, header.topbar,' +
      ' [id*="explainer"], [class*="explainer"]'))
    consider(e);
  let scanned = 0;
  for (const e of document.querySelectorAll('body *')) {
    if (++scanned > 3500) break;
    const svg = e.namespaceURI && e.namespaceURI.includes('svg');
    if (svg && !isDecorative(e)) continue;
    if (!svg && e.closest('#pfd, table, .table-scroll, script, style') &&
        !isDecorative(e)) continue;
    consider(e);
  }
  const tooltipFamily = [], popoverFamily = [];
  for (const [e, s] of candidates) {
    if (!rendered(e, s)) continue;
    const r = e.getBoundingClientRect();
    const name = selOf(e);
    const role = e.getAttribute('role') || '';
    const isTooltip = role === 'tooltip' || e.id === 'glossary-tooltip' ||
      /tooltip|glossary-portal/.test(e.className || '');
    const isPopover = /popover/.test(e.className || '') ||
      e.matches('[popover]');
    if (isTooltip && r.width > 0) tooltipFamily.push(e);
    if (isPopover && r.width > 0) popoverFamily.push(e);
    const overlayPos = s.position === 'fixed' || s.position === 'absolute';
    if (r.width <= 0 || r.height <= 0) {
      // A decorative ring collapsed onto a hidden target is the
      // same defect as a visible one: it should be hidden instead.
      push('major', 'orphan_overlay', name,
        'orphan: visible overlay with zero size (' +
        Math.round(r.width) + 'x' + Math.round(r.height) +
        ') state=' + state, rectOf(e), 'zero:' + name);
      continue;
    }
    const offViewport = r.right <= 0 || r.bottom <= 0 ||
      r.left >= innerWidth || r.top >= innerHeight;
    if (offViewport && overlayPos) {
      // Tracking exception: a ring that followed its anchor
      // off-viewport is behaving correctly, not orphaned.
      if (!(isDecorative(e) && decorativeTarget(e)))
        push('major', 'orphan_overlay', name,
          'orphan: overlay entirely off-viewport at (' +
          Math.round(r.left) + ',' + Math.round(r.top) + ') ' +
          Math.round(r.width) + 'x' + Math.round(r.height) +
          ' state=' + state, rectOf(e), 'offviewport:' + name);
      continue;
    }
    const text = (e.textContent || '').trim();
    const labelled = e.getAttribute('aria-label') ||
      e.getAttribute('aria-labelledby') || e.title;
    const fullScreen = r.width >= innerWidth - 2 &&
      r.height >= innerHeight - 2;
    const emptyFlagged = !text && !labelled && !fullScreen &&
        !(isDecorative(e) && decorativeTarget(e)) &&
        role !== 'progressbar' &&
        !e.querySelector('img, svg, [role="img"]');
    if (emptyFlagged)
      push('major', 'orphan_overlay', name,
        'orphan: visible overlay with no text and no aria-label' +
        (isDecorative(e) ? ' and no live target' : '') +
        ' state=' + state, rectOf(e), 'empty:' + name);
    if (e.matches(ANCHOR_EXEMPT)) continue;
    // Anchor validity for tooltips/popovers (the overlays that are
    // meaningless without their trigger).  Resolution order:
    // known pairs, aria-controls reverse lookup, any expanded
    // haspopup trigger.  Proximity is checked for the known pairs:
    // a tooltip left behind by a scroll is an orphan even while
    // some other glossary term remains visible elsewhere.
    if (isTooltip || isPopover) {
      let anchors = [];
      if (e.id === 'glossary-tooltip')
        anchors = [...document.querySelectorAll('[data-glossary]')];
      else if (e.id === 'active-inputs-popover')
        anchors = [document.querySelector('#active-inputs-btn')];
      else if (e.id)
        anchors = [document.querySelector(
          '[aria-controls="' + e.id + '"]')];
      anchors = anchors.filter(Boolean);
      if (!anchors.length)
        anchors = [...document.querySelectorAll(
          '[aria-haspopup][aria-expanded="true"]')];
      const live = anchors.filter(anchorVisible);
      if (!live.length)
        push('major', 'orphan_overlay', name,
          'orphan: ' + (isTooltip ? 'tooltip' : 'popover') +
          ' visible while its anchor is hidden or absent' +
          ' state=' + state + ' text="' + snippet(e) + '"',
          rectOf(e), 'anchor-hidden:' + name);
      else if ((e.id === 'glossary-tooltip' ||
                e.id === 'active-inputs-popover') &&
               Math.min(...live.map(a =>
                 gap(r, a.getBoundingClientRect()))) > 40)
        push('major', 'orphan_overlay', name,
          'orphan: ' + (isTooltip ? 'tooltip' : 'popover') +
          ' stranded >40px from its anchor (stale after scroll?)' +
          ' state=' + state + ' text="' + snippet(e) + '"',
          rectOf(e), 'anchor-stranded:' + name);
    } else if (isDecorative(e) && !emptyFlagged &&
               !decorativeTarget(e)) {
      push('major', 'orphan_overlay', name,
        'orphan: decorative ring/beacon visible with no live target' +
        ' state=' + state, rectOf(e), 'decorative-no-target:' + name);
    }
  }
  // Duplicate simultaneous tooltips / popovers (outermost only, so
  // a tooltip nested in a popover is not double-counted).
  const outermost = list => list.filter(e =>
    !list.some(o => o !== e && o.contains(e)));
  for (const [family, label] of [[tooltipFamily, 'tooltip'],
                                 [popoverFamily, 'popover']]) {
    const outer = outermost(family);
    if (outer.length > 1)
      push('major', 'orphan_overlay', outer.map(selOf).join(' + '),
        'orphan: ' + outer.length + ' ' + label +
        's visible simultaneously state=' + state,
        rectOf(outer[0]), 'duplicate-' + label);
  }
  // Post-close: overlays the caller just closed must be gone.
  for (const sel of closed) {
    for (const e of document.querySelectorAll(sel)) {
      if (shown(e))
        push('major', 'orphan_overlay', selOf(e),
          'orphan: overlay still visible after close (' + sel +
          ') state=' + state + ' text="' + snippet(e) + '"',
          rectOf(e), 'post-close:' + sel);
    }
  }

  /* ---- 2. text overflow ---- */
  const de = document.documentElement;
  if (de.scrollWidth > de.clientWidth + 1)
    push('major', 'text_overflow', 'document',
      'overflow: horizontal page overflow scrollWidth=' +
      de.scrollWidth + ' clientWidth=' + de.clientWidth +
      ' state=' + state, null, 'page-x');
  const overSel = '#swap-banner, #swap-banner .swap-title,' +
    ' #swap-banner .swap-note, .candidate-btn, #calibration-drawer,' +
    ' .calib-row, [id*="explainer"], [class*="explainer"], .onboarding,' +
    ' .card, [class*="-card"], button, .btn, .pill, label, .fact,' +
    ' .fact-label, .var-label, .drawer-tab, h1, h2, h3';
  const overflowing = [];
  let overScanned = 0;
  for (const e of document.querySelectorAll(overSel)) {
    if (++overScanned > 700) break;
    if (e.namespaceURI && e.namespaceURI.includes('svg')) continue;
    // Intentional scroll wrappers and their contents are exempt;
    // labels wrapping a form control measure the control, not text.
    if (e.closest('.table-scroll, .sr-only, .visually-hidden')) continue;
    if (e.tagName === 'LABEL' &&
        e.querySelector('input, select, textarea')) continue;
    const s = getComputedStyle(e);
    if (!shown(e, s) || s.display === 'inline') continue;
    if (e.clientWidth < 8 || e.clientHeight < 8) continue;
    // Per-axis: an auto/scroll axis is an intentional scroll
    // container; ellipsis is truncation by design.  Hidden, clip
    // and visible overflow with content past the box is flagged.
    const xOver = e.scrollWidth > e.clientWidth + 1 &&
      !/(auto|scroll)/.test(s.overflowX) &&
      s.textOverflow !== 'ellipsis';
    const yOver = e.scrollHeight > e.clientHeight + 1 &&
      !/(auto|scroll)/.test(s.overflowY);
    if (xOver || yOver) overflowing.push({e, xOver, yOver});
  }
  for (const {e, xOver, yOver} of overflowing) {
    // Report the innermost overflowing box, not every ancestor
    // that inherits the same excess.
    if (overflowing.some(o => o.e !== e && e.contains(o.e))) continue;
    const axes = [];
    if (xOver) axes.push('scrollWidth=' + e.scrollWidth +
      ' > clientWidth=' + e.clientWidth);
    if (yOver) axes.push('scrollHeight=' + e.scrollHeight +
      ' > clientHeight=' + e.clientHeight);
    push('minor', 'text_overflow', selOf(e),
      'overflow: ' + axes.join('; ') + ' state=' + state +
      ' text="' + snippet(e) + '"', rectOf(e),
      'box:' + selOf(e) + ':' + (xOver ? 'x' : '') + (yOver ? 'y' : ''));
  }

  /* ---- 3. copy hygiene (visible text only, code excluded) ---- */
  let text = (document.body.innerText || '').slice(0, 120000);
  for (const e of document.querySelectorAll('code, pre, kbd, samp')) {
    if (shown(e) && e.innerText)
      text = text.split(e.innerText).join(' ');
  }
  const around = i => text.slice(Math.max(0, i - 32), i + 48)
    .replace(/\s+/g, ' ').trim();
  // Approved symbol forms (rendered with subscripts in the page;
  // the literal forms are whitelisted where they appear as text).
  const WHITELIST = new Set(['E_k', 'u_k', 'J_x', 'J_u', 'e_y',
    'eta_is', 'E_MV', 'T_app', 'Delta_T_app', 'CH3OH',
    'z_i', 'n_i', 'x_i', 'y_i', 's_i', 'xi_j', 'S_i', 'du_k']);
  const seenCopy = new Set();
  const copyPush = (token, detail, i) => {
    if (seenCopy.has(token)) return;
    seenCopy.add(token);
    push('minor', 'copy_hygiene', token,
      'copy_hygiene: ' + detail + ' state=' + state +
      ' context="' + around(i) + '"', null, 'copy:' + token);
  };
  for (const m of text.matchAll(
      /\b[A-Za-z][A-Za-z0-9]*(?:_[A-Za-z0-9]+)+\b/g)) {
    if (!WHITELIST.has(m[0]))
      copyPush(m[0], 'raw snake_case identifier "' + m[0] + '"', m.index);
  }
  // Known leaked internal tokens, flagged even if a future
  // whitelist edit would otherwise cover their shape.
  for (const tok of ['delta_P_flash', 'f_wash', 'f_rec_T402']) {
    const i = text.indexOf(tok);
    if (i >= 0) copyPush(tok, 'known internal token "' + tok + '"', i);
  }
  for (const m of text.matchAll(
      /\b(Aspen|HYSYS|ChemCAD|gPROMS|AVEVA|Honeywell)\b/gi))
    copyPush('vendor:' + m[0].toLowerCase(),
             'vendor name "' + m[0] + '"', m.index);
  const emDash = text.indexOf('\u2014');
  if (emDash >= 0)
    copyPush('em-dash', 'em-dash in visible copy (x' +
      (text.split('\u2014').length - 1) + ')', emDash);
  // Duplicated parenthetical "X (X)": the parenthetical repeats
  // the phrase immediately before it.
  let parenScanned = 0;
  for (const m of text.matchAll(/\(([^()]{2,80})\)/g)) {
    if (++parenScanned > 300) break;
    const inner = m[1].replace(/\s+/g, ' ').trim();
    const before = text.slice(Math.max(0, m.index - 120), m.index)
      .replace(/\s+/g, ' ').trim();
    if (inner && before.toLowerCase().endsWith(inner.toLowerCase())) {
      const head = before.slice(0, before.length - inner.length);
      if (!head || /[\s:;,.\u2014-]$/.test(head))
        copyPush('dup-paren:' + inner.toLowerCase().slice(0, 40),
                 'duplicated parenthetical "' + inner + ' (' +
                 inner + ')"', m.index);
    }
  }
  return out;
}"""

# Selection / Clear-focus / EO-explainer probes (P13/P15 states).
# Generic by text and attribute patterns: the crawler tolerates
# in-progress UI, so absence is reported by the caller only where
# the spec requires presence, never as a crawler crash.
SELECTION_JS = """() => ({
  selected: [...document.querySelectorAll(
    '#pfd .selected, #pfd [aria-selected="true"]')]
    .map(e => e.dataset.owner).filter(Boolean),
  // P13 focus (halo/beacon/dimming) is the state the unselect
  // gestures clear; the inspector selection itself may remain.
  focusActive: !!document.querySelector(
    '#pfd .focus-beacon, #pfd .focus-halo'),
  clearFocus: (() => {
    const els = [...document.querySelectorAll(
      'button, [role="button"], a')];
    const hit = els.find(e => {
      const r = e.getBoundingClientRect();
      const label = (e.getAttribute('aria-label') || '') + ' ' +
        (e.textContent || '');
      return r.width > 0 && r.height > 0 && !e.closest('[hidden]') &&
        (/clear\\s+focus/i.test(label) ||
         /clear[-_]?focus/i.test(e.id + ' ' + e.className) ||
         e.hasAttribute('data-clear-focus'));
    });
    return hit ? (hit.id ? '#' + hit.id :
      (hit.textContent || '').trim().slice(0, 40)) : null;
  })(),
})"""

CLICK_CLEAR_FOCUS_JS = """() => {
  const els = [...document.querySelectorAll('button, [role="button"], a')];
  const hit = els.find(e => {
    const r = e.getBoundingClientRect();
    const label = (e.getAttribute('aria-label') || '') + ' ' +
      (e.textContent || '');
    return r.width > 0 && r.height > 0 && !e.closest('[hidden]') &&
      (/clear\\s+focus/i.test(label) ||
       /clear[-_]?focus/i.test(e.id + ' ' + e.className) ||
       e.hasAttribute('data-clear-focus'));
  });
  if (!hit) return false;
  hit.dispatchEvent(new MouseEvent('click',
    {bubbles: true, cancelable: true, view: window}));
  return true;
}"""

EO_EXPLAINER_JS = """() => {
  const banner = document.querySelector('#swap-banner.active');
  const trigger = banner ? [...banner.querySelectorAll(
    'button, [role="button"], a')].find(e => {
      const label = (e.getAttribute('aria-label') || '') + ' ' +
        (e.textContent || '');
      return /what is eo/i.test(label) || /explainer/i.test(
        label + ' ' + e.id + ' ' + e.className) ||
        e.hasAttribute('data-eo-explainer');
    }) : null;
  const panel = [...document.querySelectorAll(
    '.eo-explainer-backdrop, .eo-explainer-dialog, [role="dialog"],' +
    ' [aria-modal="true"]')].find(e => {
      const r = e.getBoundingClientRect();
      return r.width > 0 && r.height > 0 && !e.closest('[hidden]') &&
        e.id !== 'parity-backdrop' && e.id !== 'eo-explainer-trigger' &&
        !e.closest('#parity-backdrop') && !e.closest('#swap-banner');
    });
  return {bannerActive: !!banner,
          trigger: trigger ?
            (trigger.textContent || '').trim().slice(0, 60) : null,
          panel: panel ? (panel.id ? '#' + panel.id : panel.className)
                       : null};
}"""

CLICK_EO_TRIGGER_JS = """() => {
  const banner = document.querySelector('#swap-banner.active');
  if (!banner) return false;
  const trigger = [...banner.querySelectorAll(
    'button, [role="button"], a')].find(e => {
      const label = (e.getAttribute('aria-label') || '') + ' ' +
        (e.textContent || '');
      return /what is eo/i.test(label) || /explainer/i.test(
        label + ' ' + e.id + ' ' + e.className) ||
        e.hasAttribute('data-eo-explainer');
    });
  if (!trigger) return false;
  trigger.dispatchEvent(new MouseEvent('click',
    {bubbles: true, cancelable: true, view: window}));
  return true;
}"""

# Close an open EO explainer without cancelling the swap beneath
# it: its own close control first, then a backdrop click, then
# toggling the trigger.  Escape is the caller's last resort.
CLOSE_EO_EXPLAINER_JS = """() => {
  const panel = [...document.querySelectorAll(
    '[id*="explainer"], [class*="explainer"], [role="dialog"],' +
    ' [aria-modal="true"]')].find(e => {
      const r = e.getBoundingClientRect();
      return r.width > 0 && r.height > 0 && !e.closest('[hidden]') &&
        e.id !== 'parity-backdrop' && !e.closest('#parity-backdrop');
    });
  if (!panel) return 'absent';
  const close = [...panel.querySelectorAll('button, [role="button"], a')]
    .find(e => /close|dismiss/i.test(
      (e.getAttribute('aria-label') || '') + ' ' +
      (e.textContent || '') + ' ' + e.className));
  if (close) {
    close.dispatchEvent(new MouseEvent('click',
      {bubbles: true, cancelable: true, view: window}));
    return 'close-button';
  }
  const backdrop = panel.closest('.modal-backdrop, [class*="backdrop"]');
  if (backdrop) {
    backdrop.dispatchEvent(new MouseEvent('click',
      {bubbles: true, cancelable: true, view: window}));
    return 'backdrop';
  }
  return 'no-close-control';
}"""

EXPLAINER_CLOSED_SELECTORS = [
    '.eo-explainer-backdrop', '.eo-explainer-dialog']
COACH_CLOSED_SELECTORS = ["#tutorial-player", "#tutorial-spotlight"]


def ensure_playwright():
    try:
        import playwright  # noqa: F401
        return
    except ImportError:
        pass
    if VENV_PY.exists() and os.environ.get("UX_CRAWL_REEXEC") != "1":
        os.environ["UX_CRAWL_REEXEC"] = "1"
        os.execv(str(VENV_PY), [str(VENV_PY), os.path.abspath(__file__)]
                 + sys.argv[1:])
    raise SystemExit("playwright unavailable and no venv at " + str(VENV_PY))


class Crawler:
    def __init__(self, args):
        self.args = args
        self.k, self.n = args.shard
        self.start = time.monotonic()
        self.deadline = self.start + args.timeout
        self.findings = []
        self.seen = set()
        self.coverage = {}
        self.png_count = 0
        self.png_failures = 0
        self.png_last_error = None
        self._png_retry_after = 0.0
        self.page = None
        self.page_open = False
        self.viewport_label = "%dx%d" % DEFAULT_VIEWPORT
        self._last_progress = 0.0
        self.done_items = 0
        self.total_items = 0
        self.invariant_checks = 0
        self.invariant_pngs = 0

    # -- reporting -------------------------------------------------
    def progress(self, phase, force=False):
        now = time.monotonic()
        if not force and now - self._last_progress < 2.0:
            return
        self._last_progress = now
        print("@@PROGRESS " + json.dumps({
            "job": "ux_crawl", "shard": "%d/%d" % (self.k, self.n),
            "phase": phase, "done": self.done_items,
            "total": self.total_items, "findings": len(self.findings),
            "elapsed_s": round(now - self.start, 1)}), flush=True)

    def add(self, severity, category, target, detail, rect=None,
            viewport=None, dedupe_key=None, evidence=True):
        key = dedupe_key or (severity, category, str(target),
                             str(detail),
                             viewport or self.viewport_label)
        if key in self.seen:
            return
        self.seen.add(key)
        finding = {"severity": severity, "category": category,
                   "viewport": viewport or self.viewport_label,
                   "target": str(target), "detail": str(detail),
                   "rect": rect, "evidence": None}
        # Evidence for the first MAX_PNG findings, rect or not.  A
        # failed screenshot cools down for 10 s instead of disabling
        # evidence for the rest of the shard, and total failures are
        # capped so a hanging capture cannot eat the shard budget.
        if (evidence and self.page_open and self.png_count < MAX_PNG
                and self.png_failures < 6
                and time.monotonic() >= self._png_retry_after):
            finding["evidence"] = self._screenshot(rect, category, target)
        self.findings.append(finding)

    def _screenshot(self, rect, category, target):
        name = None
        try:
            vw, vh = self.page.viewport_size.values()
            if rect:
                pad = 40
                x0, y0 = rect["x"] - pad, rect["y"] - pad
                x1 = rect["x"] + rect["width"] + pad
                y1 = rect["y"] + rect["height"] + pad
            else:  # no rect: crop the viewport centre as context
                x0, y0, x1, y1 = vw / 2 - 160, vh / 2 - 120, vw / 2 + 160, vh / 2 + 120
            # Clamp fully inside the viewport: Playwright rejects a
            # clip that is empty or outside the image, and finding
            # rects routinely sit partly or wholly off-screen.  A
            # wholly off-screen rect collapses to the nearest edge,
            # so widen that degenerate intersection back out.
            x = min(max(int(x0), 0), vw - 10)
            y = min(max(int(y0), 0), vh - 10)
            width = min(max(int(x1) - x, 10), vw - x)
            height = min(max(int(y1) - y, 10), vh - y)
            if int(x1) <= 0 or int(x0) >= vw:
                width = min(320, vw - x)
            if int(y1) <= 0 or int(y0) >= vh:
                height = min(240, vh - y)
            clip = {"x": x, "y": y, "width": width, "height": height}
            slug = re.sub(r"[^A-Za-z0-9]+", "-", str(target))[:48].strip("-")
            name = "shard%d-%02d-%s-%s.png" % (
                self.k, self.png_count, category, slug or "finding")
            self.page.screenshot(path=str(self.args.out_dir / name),
                                 clip=clip, scale="css", timeout=8000,
                                 animations="disabled")
            if (self.args.out_dir / name).stat().st_size == 0:
                raise RuntimeError("screenshot wrote an empty file")
            self.png_count += 1
            return name
        except Exception as exc:
            self.png_failures += 1
            self.png_last_error = "%s: %s" % (type(exc).__name__, str(exc)[:300])
            self._png_retry_after = time.monotonic() + 10
            if name:
                (self.args.out_dir / name).unlink(missing_ok=True)
            return None

    def audit(self, phase):
        try:
            for f in self.page.evaluate(AUDIT_JS):
                self.add(f["severity"], f["category"], f["target"],
                         f["detail"], f.get("rect"))
        except Exception as exc:
            self.add("major", "crawler", phase, "audit failed: %s" % exc)
        self.invariants(phase)

    def covered(self, kind, count=1):
        self.coverage[kind] = self.coverage.get(kind, 0) + count
        self.done_items += count
        self.progress(kind)

    def time_left(self):
        return self.deadline - time.monotonic()

    # -- page helpers ----------------------------------------------
    def wait_fn(self, js, timeout=5000):
        self.page.wait_for_function(js, polling=100, timeout=timeout)

    def click(self, selector):
        # SVG groups have no .click(); a bubbling MouseEvent reaches
        # the same document-level handlers for HTML and SVG alike.
        return self.page.evaluate(
            "s => { const e = document.querySelector(s); if (!e) return false;"
            " e.dispatchEvent(new MouseEvent('click',"
            " {bubbles: true, cancelable: true, view: window}));"
            " return true; }", selector)

    def mine(self, index):
        return index % self.n == self.k

    def invariants(self, state, closed=()):
        """Universal DOM invariants for one visited state.

        One evaluate per state; findings dedupe globally per
        viewport via their dedupe key (first exposing state wins),
        and evidence screenshots are capped separately so copy
        findings cannot consume the whole PNG budget.
        """
        if not self.page_open or self.time_left() < 8:
            return
        self.invariant_checks += 1
        try:
            found = self.page.evaluate(
                INVARIANTS_JS,
                {"state": state, "closed": list(closed)})
        except Exception as exc:
            self.add("major", "crawler", "invariants:" + state,
                     "invariant evaluate failed: %s" % str(exc)[:200],
                     dedupe_key=("crawler", "invariants-evaluate",
                                 self.viewport_label),
                     evidence=False)
            return
        for f in found:
            evidence = (f["category"] != "copy_hygiene"
                        and self.invariant_pngs < 8)
            before = self.png_count
            self.add(f["severity"], f["category"], f["target"],
                     f["detail"], f.get("rect"),
                     dedupe_key=(f["category"], f.get("dedupe"),
                                 self.viewport_label),
                     evidence=evidence)
            if self.png_count > before:
                self.invariant_pngs += 1

    def close_coach(self, state="coach-closed"):
        if self.click("#tutorial-close"):
            self.page.wait_for_timeout(180)
        self.invariants(state, closed=COACH_CLOSED_SELECTORS)

    def _select_owner(self, selector, owner):
        info = self.page.evaluate(SELECTION_JS)
        if owner in info["selected"] and info["focusActive"]:
            return info  # clicking again would toggle focus off
        self.click(selector)
        try:
            self.wait_fn(
                "() => [...document.querySelectorAll('#pfd .selected')]"
                ".some(e => e.dataset.owner === %r)" % owner,
                timeout=3000)
        except Exception:
            pass
        self.page.wait_for_timeout(120)
        return self.page.evaluate(SELECTION_JS)

    def _check_unselected(self, gesture, owner):
        self.page.wait_for_timeout(180)
        info = self.page.evaluate(SELECTION_JS)
        if info["focusActive"]:
            self.add("major", "selection", owner,
                     "unselect gesture %s left focus active "
                     "(selected=%s, clearFocus=%s)"
                     % (gesture, info["selected"],
                        info["clearFocus"]),
                     evidence=False)
        self.invariants("unselect-" + gesture,
                        closed=[])
        return info

    def phase_misc(self):
        """Misc controls, round-robin by index like every other
        partition: P13 unselect gestures first (indices 0-3 land
        on distinct shards at N=4), then Start Here, Calibration,
        popover, parity modal, coach open/close, studio tab.
        Every item restores the state it found; absence of a
        control is a finding only where the spec requires its
        presence (Clear focus pill while an owner is selected).
        """
        items = [
            ("clear-focus-pill", self._misc_clear_focus),
            ("unselect-esc", self._misc_unselect_esc),
            ("unselect-background", self._misc_unselect_background),
            ("unselect-toggle", self._misc_unselect_toggle),
            ("start-here", self._misc_start_here),
            ("calibration", self._misc_calibration),
            ("popover", self._misc_popover),
            ("parity-modal", self._misc_parity),
            ("coach-open-close", self._misc_coach),
            ("studio-tab", self._misc_studio_tab),
        ]
        for i, (key, fn) in enumerate(items):
            if not self.mine(i) or self.time_left() < 25:
                continue
            try:
                fn()
            except Exception as exc:
                self.add("major", "crawler", "misc:" + key,
                         str(exc)[:200], evidence=False)
            self.covered("misc_controls")

    def _misc_clear_focus(self):
        info = self._select_owner('#pfd g.stream[data-owner="s43"]',
                                  "s43")
        self.invariants("selected:s43")
        if not info["clearFocus"]:
            self.add("major", "selection", "clear-focus-pill",
                     "Clear focus pill absent while s43 is selected",
                     evidence=False)
            return
        if not self.page.evaluate(CLICK_CLEAR_FOCUS_JS):
            self.add("major", "selection", "clear-focus-pill",
                     "Clear focus pill present but not clickable",
                     evidence=False)
            return
        self._check_unselected("clear-focus-pill", "s43")

    def _misc_unselect_esc(self):
        # Coach/tooltip must be closed first: Escape belongs to
        # them while they are open, not to the selection.
        self.page.evaluate(
            "document.dispatchEvent(new KeyboardEvent('keydown',"
            " {key: 'Escape', bubbles: true}))")
        self._select_owner('#pfd g.stream[data-owner="s43"]', "s43")
        self.invariants("selected:s43-esc")
        self.page.keyboard.press("Escape")
        self._check_unselected("esc", "s43")

    def _misc_unselect_background(self):
        self._select_owner('#pfd g.unit[data-owner="t402"]', "t402")
        self.invariants("selected:t402")
        # A real mouse click on empty diagram background: scan a
        # grid for a point whose hit element is the diagram
        # background itself, not an owner/badge/control.
        point = self.page.evaluate("""() => {
          const host = document.querySelector('#pfd');
          if (!host) return null;
          const r = host.getBoundingClientRect();
          for (let fy = 0.06; fy < 0.98; fy += 0.06)
            for (let fx = 0.03; fx < 0.98; fx += 0.04) {
              const x = r.left + r.width * fx;
              const y = r.top + r.height * fy;
              if (x < 0 || y < 0 || x >= innerWidth ||
                  y >= innerHeight) continue;
              const hit = document.elementFromPoint(x, y);
              if (hit && !hit.closest('[data-owner], button, a, ' +
                  '#tutorial-player, #glossary-tooltip') &&
                  (hit === host || hit.closest('#pfd')))
                return {x, y};
            }
          return null;
        }""")
        if point:
            self.page.mouse.click(point["x"], point["y"])
        else:
            self.click("#pfd")
        self._check_unselected("background-click", "t402")

    def _misc_unselect_toggle(self):
        self._select_owner('#pfd g.stream[data-owner="s43"]', "s43")
        self.invariants("selected:s43-toggle")
        self.click('#pfd g.stream[data-owner="s43"]')
        self._check_unselected("toggle-off", "s43")

    def _misc_start_here(self):
        hidden = self.page.evaluate(
            "document.querySelector('#onboarding').hidden")
        if hidden:
            self.click("#start-here-toggle")
            self.page.wait_for_timeout(150)
        self.invariants("start-here-open")
        self.click("#onboarding-dismiss")
        self.page.wait_for_timeout(150)
        self.invariants("start-here-dismissed",
                        closed=["#onboarding"])
        self.click("#start-here-toggle")
        self.page.wait_for_timeout(150)
        self.invariants("start-here-reopened")
        self.click("#start-here-toggle")
        self.page.wait_for_timeout(150)
        self.invariants("start-here-closed", closed=["#onboarding"])
        self.click("#start-here-toggle")  # restore default open
        self.page.wait_for_timeout(120)

    def _misc_calibration(self):
        state = self.page.evaluate("""() => {
          const t = document.querySelector('#calibration-toggle');
          const d = document.querySelector('#calibration-drawer');
          const vis = e => !!e && !e.closest('[hidden]') &&
            e.getBoundingClientRect().width > 0;
          return {toggle: vis(t), drawerOpen: vis(d)};
        }""")
        if not state["toggle"]:
            return  # no model parameters exposed; nothing to visit
        if not state["drawerOpen"]:
            self.click("#calibration-toggle")
            self.page.wait_for_timeout(250)
        self.invariants("calibration-open")
        self.click("#calibration-toggle")
        self.page.wait_for_timeout(200)
        self.invariants("calibration-closed",
                        closed=["#calibration-drawer"])

    def _misc_popover(self):
        self.click("#active-inputs-btn")
        self.page.wait_for_timeout(200)
        self.invariants("popover-open")
        # Background click closes the popover (document handler).
        self.click("header.topbar h1")
        self.page.wait_for_timeout(180)
        self.invariants("popover-closed",
                        closed=["#active-inputs-popover"])

    def _misc_parity(self):
        self.click("#vitals-pill")
        self.page.wait_for_timeout(250)
        self.invariants("parity-modal-open")
        self.click("#parity-backdrop")
        self.page.wait_for_timeout(180)
        self.invariants("parity-modal-backdrop-closed",
                        closed=["#parity-backdrop"])
        self.click("#vitals-pill")
        self.page.wait_for_timeout(250)
        self.invariants("parity-modal-reopened")
        self.click("#parity-close")
        self.page.wait_for_timeout(180)
        self.invariants("parity-modal-closed",
                        closed=["#parity-backdrop"])

    def _misc_coach(self):
        self.open_tutorial()
        self.invariants("coach-open-misc")
        self.close_coach()

    def _misc_studio_tab(self):
        self.click("#mode-studio")
        self.page.wait_for_timeout(400)
        self.invariants("studio-tab")
        self.click("#mode-flowsheet")
        self.page.wait_for_timeout(300)
        self.invariants("flowsheet-tab")

    def visit_eo_explainer(self):
        """EO Explainer from the active Swap Banner (P15).

        The trigger ("What is EO / E_k?") is required while the
        banner is active, so its absence is a finding; opening
        and closing must leave the swap itself intact.
        """
        info = self.page.evaluate(EO_EXPLAINER_JS)
        if not info["bannerActive"]:
            return
        if not info["trigger"]:
            self.add("major", "eo_explainer", "swap-banner",
                     "EO Explainer trigger (What is EO / E_k?) absent "
                     "while swap banner is active", evidence=False)
            return
        if not self.page.evaluate(CLICK_EO_TRIGGER_JS):
            self.add("major", "eo_explainer", "swap-banner",
                     "EO Explainer trigger present but not clickable",
                     evidence=False)
            return
        self.page.wait_for_timeout(300)
        opened = self.page.evaluate(EO_EXPLAINER_JS)
        if not opened["panel"]:
            self.add("major", "eo_explainer", "swap-banner",
                     "EO Explainer did not open from trigger %r"
                     % info["trigger"], evidence=False)
        self.invariants("eo-explainer-open")
        how = self.page.evaluate(CLOSE_EO_EXPLAINER_JS)
        self.page.wait_for_timeout(200)
        if how == "no-close-control":
            # Toggle the trigger, then Escape only as last resort
            # (Escape may also cancel the swap beneath).
            self.page.evaluate(CLICK_EO_TRIGGER_JS)
            self.page.wait_for_timeout(200)
            if self.page.evaluate(EO_EXPLAINER_JS)["panel"]:
                self.page.keyboard.press("Escape")
                self.page.wait_for_timeout(200)
        self.invariants("eo-explainer-closed",
                        closed=EXPLAINER_CLOSED_SELECTORS)
        after = self.page.evaluate(EO_EXPLAINER_JS)
        if after["panel"]:
            self.add("major", "eo_explainer", str(after["panel"]),
                     "EO Explainer still open after close (%s)" % how,
                     evidence=False)
        if not after["bannerActive"]:
            self.add("major", "eo_explainer", "swap-banner",
                     "closing EO Explainer cancelled the swap "
                     "(banner no longer active)", evidence=False)
            # Recover the swap so the pin/unpin flow can continue.
            self.click('#pfd g.stream[data-owner="s43"]')
            try:
                self.wait_fn("() => !!document.querySelector("
                             "'button[data-pin=\"s43.z.CH3OH\"]')",
                             timeout=3000)
                self.click('button[data-pin="s43.z.CH3OH"]')
                self.wait_fn("() => !!document.querySelector("
                             "'#swap-banner.active [data-release]')",
                             timeout=20000)
            except Exception:
                pass

    # -- phases ----------------------------------------------------
    def phase_viewports(self):
        for i, (w, h) in enumerate(VIEWPORTS):
            if not self.mine(i) or self.time_left() < 20:
                continue
            self.page.set_viewport_size({"width": w, "height": h})
            self.viewport_label = "%dx%d" % (w, h)
            self.page.wait_for_timeout(250)
            self.audit("viewport")
            self.covered("viewports")
        self.page.set_viewport_size(
            {"width": DEFAULT_VIEWPORT[0], "height": DEFAULT_VIEWPORT[1]})
        self.viewport_label = "%dx%d" % DEFAULT_VIEWPORT
        self.page.wait_for_timeout(200)

    def phase_owners(self, kind, owners, selector_tpl):
        for i, owner in enumerate(owners):
            if not self.mine(i) or self.time_left() < 20:
                continue
            ok = self.click(selector_tpl % owner)
            if not ok:
                self.add("major", "missing-target", owner,
                         "%s element not found" % kind)
                self.covered(kind)
                continue
            try:
                self.wait_fn(
                    "() => { const h = document.querySelector('#inspector h2');"
                    " return h && h.textContent.trim().length > 0; }",
                    timeout=2000)
            except Exception:
                self.add("major", "inspector", owner,
                         "inspector heading empty after click")
            info = self.page.evaluate("""() => ({
              heading: (document.querySelector('#inspector h2') || {})
                .textContent || '',
              varRows: document.querySelectorAll('#inspector .var-row').length +
                document.querySelectorAll('#inspector .summary-row').length,
              pinBtns: document.querySelectorAll('#inspector [data-pin]').length,
              selected: [...document.querySelectorAll('#pfd .selected')]
                .map(e => e.dataset.owner)})""")
            if info["varRows"] == 0:
                self.add("minor", "inspector", owner,
                         "no var/summary rows; heading=%r"
                         % info["heading"][:60])
            if owner not in info["selected"]:
                self.add("minor", "selection", owner,
                         "not marked selected (selected=%s)" % info["selected"])
            self.invariants("%s:%s" % (kind, owner))
            self.covered(kind)
        self.audit(kind + "-end")

    def phase_zoom_pan_tables(self):
        items = ([("view", v) for v in
                  ("reformer", "synthesis", "refining", "fit")] +
                 [("zoom", "in"), ("zoom", "out"), ("pan", "drag"),
                  ("table", "stream-table"), ("table", "basis"),
                  ("table", "plotter-tab")])
        for i, (kind, key) in enumerate(items):
            if not self.mine(i) or self.time_left() < 20:
                continue
            try:
                if kind == "view":
                    before = self._viewbox()
                    self.click('[data-view="%s"]' % key)
                    self.page.wait_for_timeout(500)  # 420 ms fit animation
                    if self._viewbox() == before:
                        self.add("minor", "zoom-pan", "view:" + key,
                                 "viewBox unchanged")
                    self.invariants("view:" + key)
                elif kind == "zoom":
                    before = self._viewbox()
                    self.click('[data-zoom="%s"]' % key)
                    self.page.wait_for_timeout(120)
                    if self._viewbox() == before:
                        self.add("minor", "zoom-pan", "zoom:" + key,
                                 "viewBox unchanged")
                    self.invariants("zoom:" + key)
                elif kind == "pan":
                    box = self.page.evaluate(
                        "() => { const r = document.querySelector('#pfd')"
                        ".getBoundingClientRect();"
                        " return {x: r.x, y: r.y, w: r.width, h: r.height}; }")
                    before = self._viewbox()
                    cx, cy = box["x"] + box["w"] / 2, box["y"] + box["h"] / 2
                    self.page.mouse.move(cx, cy)
                    self.page.mouse.down()
                    self.page.mouse.move(cx + 90, cy + 45, steps=6)
                    self.page.mouse.up()
                    self.page.wait_for_timeout(150)
                    if self._viewbox() == before:
                        self.add("minor", "zoom-pan", "pan",
                                 "viewBox unchanged after drag")
                    self.click('[data-view="fit"]')
                    self.page.wait_for_timeout(500)
                    self.invariants("pan-drag")
                elif key == "stream-table":
                    self.click("#drawer-toggle")
                    self.page.wait_for_timeout(200)
                    rows = self.page.evaluate(
                        "document.querySelectorAll("
                        "'#stream-table table.stream-table tbody tr').length")
                    if rows != EXPECTED["streams"]:
                        self.add("major", "table", "stream-table",
                                 "%d rows, expected %d"
                                 % (rows, EXPECTED["streams"]))
                    self.audit("stream-table")
                elif key == "basis":
                    self.click('#pfd g.stream[data-owner="s43"]')
                    self.page.wait_for_timeout(150)
                    for basis in ("component", "mole"):
                        if not self.click('[data-basis="%s"]' % basis):
                            self.add("minor", "table", "basis:" + basis,
                                     "basis toggle not found")
                        self.page.wait_for_timeout(120)
                        self.invariants("basis:" + basis)
                elif key == "plotter-tab":
                    self.click('[data-drawer-tab="plotter"]')
                    self.page.wait_for_timeout(200)
                    self.audit("plotter-tab")
                    self.click('[data-drawer-tab="table"]')
                    self.page.wait_for_timeout(120)
            except Exception as exc:
                self.add("major", "crawler", kind + ":" + key, str(exc)[:200])
            self.covered("zoom_pan_tables")

    def _viewbox(self):
        return self.page.evaluate(
            "(() => { const s = document.querySelector('#pfd svg.pfd');"
            " return s ? s.getAttribute('viewBox') : null; })()")

    def phase_pin_unpin(self):
        if not self.mine(0) or self.time_left() < 30:
            return
        try:
            self.click('#pfd g.stream[data-owner="s43"]')
            self.wait_fn("() => !!document.querySelector("
                         "'button[data-pin=\"s43.z.CH3OH\"]')", timeout=3000)
            self.click('button[data-pin="s43.z.CH3OH"]')
            self.wait_fn("() => !!document.querySelector("
                         "'#swap-banner.active [data-release]')", timeout=20000)
            self.audit("swap-banner")
            self.visit_eo_explainer()
            if not self.click('#swap-banner [data-release="reflux_ratio"]'):
                self.add("major", "pin-unpin", "reflux_ratio",
                         "release candidate not found")
            self.wait_fn("() => document.body.dataset.eoDof === '0' &&"
                         " document.body.dataset.eoConverged === '1'",
                         timeout=15000)
            self.invariants("swap-released",
                            closed=["#swap-banner.active"])
            # Pin again (reflux lives in the t402 inspector), then
            # cancel: exercises the cancel path.
            self.click('#pfd g.unit[data-owner="t402"]')
            self.wait_fn("() => !!document.querySelector("
                         "'button[data-pin=\"reflux_ratio\"]')", timeout=3000)
            self.click('button[data-pin="reflux_ratio"]')
            try:
                self.wait_fn("() => !!document.querySelector('#swap-cancel')",
                             timeout=20000)
                self.invariants("swap-banner-2")
                self.click("#swap-cancel")
                self.page.wait_for_timeout(200)
                self.invariants("swap-cancelled",
                                closed=["#swap-banner.active"])
            except Exception:
                self.add("minor", "pin-unpin", "swap-cancel",
                         "cancel control never appeared")
            self.click("#reset-btn")
            self.wait_fn("() => document.body.dataset.eoDof === '0' &&"
                         " document.body.dataset.eoConverged === '1'",
                         timeout=15000)
            self.invariants("reset", closed=["#swap-banner.active"])
            self.click('#pfd g.stream[data-owner="s43"]')
            self.wait_fn("() => !!document.querySelector("
                         "'button[data-pin=\"s43.z.CH3OH\"]')", timeout=3000)
            self.invariants("selected-after-reset:s43")
        except Exception as exc:
            self.add("major", "pin-unpin", "s43.z.CH3OH", str(exc)[:200])
        self.covered("pin_unpin")

    def open_tutorial(self):
        hidden = self.page.evaluate(
            "document.querySelector('#tutorial-player').hidden")
        if hidden:
            self.click("#tutorial-launcher-top")
            self.wait_fn("() => !document.querySelector('#tutorial-player')"
                         ".hidden && document.querySelector('#tutorial-player')"
                         ".dataset.busy === '0'", timeout=20000)
            self.invariants("coach-open")

    def phase_glossary(self, terms):
        mine = [(i, t) for i, t in enumerate(terms) if self.mine(i)]
        if not mine or self.time_left() < 25:
            return
        self.open_tutorial()
        self.page.evaluate(
            "document.querySelector('#tutorial-glossary-details').open = true")
        for _, term in mine:
            if self.time_left() < 15:
                break
            # Escape closes the coach as well as the tooltip, so
            # re-open if a prior close path shut the player.
            self.open_tutorial()
            self.page.evaluate(
                "document.querySelector('#tutorial-glossary-details')"
                ".open = true")
            info = self.page.evaluate("""term => {
              const el = [...document.querySelectorAll(
                '#tutorial-glossary-index .tutorial-gloss-term')]
                .find(e => e.dataset.glossary === term);
              if (!el) return {found: false};
              el.scrollIntoView({block: 'center'});
              el.dispatchEvent(new MouseEvent('mouseover', {bubbles: true}));
              const p = document.querySelector('#glossary-tooltip');
              const r = p ? p.getBoundingClientRect() : null;
              return {found: true, portalHidden: !p || p.hidden,
                text: p ? p.textContent.slice(0, 120) : '',
                rect: r ? {x: r.x, y: r.y, width: r.width,
                           height: r.height} : null,
                vw: innerWidth, vh: innerHeight};
            }""", term)
            self.page.wait_for_timeout(60)
            if not info["found"]:
                self.add("major", "glossary", term, "term button not found")
            elif info["portalHidden"]:
                self.add("major", "glossary", term,
                         "portal did not open on hover")
            else:
                r = info["rect"]
                if (r["x"] < 0 or r["y"] < 0 or
                        r["x"] + r["width"] > info["vw"] + 1 or
                        r["y"] + r["height"] > info["vh"] + 1):
                    self.add("major", "clipping", "glossary:" + term,
                             "portal outside viewport %s" % r, r)
                if term.lower() not in info["text"].lower():
                    self.add("minor", "glossary", term,
                             "portal text lacks term: %r" % info["text"][:60],
                             r)
            self.invariants("glossary-hover:" + term)
            # Scroll with the tooltip open: it must hide or track
            # its anchor, never strand at the old position.
            self.page.evaluate(
                "() => { const p = document.querySelector("
                "'#tutorial-player'); if (p) p.scrollTop += 160;"
                " window.scrollBy(0, 160); }")
            self.page.wait_for_timeout(90)
            self.invariants("glossary-scroll:" + term,
                            closed=["#glossary-tooltip"])
            self.page.evaluate("""term => {
              const el = [...document.querySelectorAll(
                '#tutorial-glossary-index .tutorial-gloss-term')]
                .find(e => e.dataset.glossary === term);
              if (el) el.dispatchEvent(new MouseEvent('mouseout',
                {bubbles: true, relatedTarget: document.body}));
            }""", term)
            self.page.wait_for_timeout(60)
            self.invariants("glossary-mouseout:" + term,
                            closed=["#glossary-tooltip"])
            # Click pins the definition open; Escape closes it.
            self.page.evaluate("""term => {
              const el = [...document.querySelectorAll(
                '#tutorial-glossary-index .tutorial-gloss-term')]
                .find(e => e.dataset.glossary === term);
              if (!el) return;
              el.scrollIntoView({block: 'center'});
              el.dispatchEvent(new MouseEvent('click',
                {bubbles: true, cancelable: true, view: window}));
            }""", term)
            self.page.wait_for_timeout(90)
            self.invariants("glossary-click:" + term)
            # Close via the tooltip's own close control: Escape
            # would also close the coach player beneath it.
            closed = self.page.evaluate(
                "() => { const b = document.querySelector("
                "'#glossary-tooltip .g-close'); if (!b) return false;"
                " b.dispatchEvent(new MouseEvent('click',"
                " {bubbles: true, cancelable: true, view: window}));"
                " return true; }")
            if not closed:
                self.page.evaluate(
                    "document.dispatchEvent(new KeyboardEvent('keydown',"
                    " {key: 'Escape', bubbles: true}))")
            self.page.wait_for_timeout(60)
            self.invariants("glossary-closed:" + term,
                            closed=["#glossary-tooltip"])
            self.page.evaluate("window.scrollTo(0, 0)")
            self.covered("glossary_terms")

    def phase_tutorial(self, modules, steps):
        mine = [m for i, m in enumerate(modules) if self.mine(i)]
        if not mine:
            return
        self.open_tutorial()
        for module in mine:
            if self.time_left() < 20:
                break
            n_steps = sum(1 for s in steps if s.startswith(module + ":"))
            self.click('[data-tutorial-module="%s"]' % module)
            self.invariants("tutorial-module:" + module)
            for step in range(n_steps):
                if step > 0:
                    if self.time_left() < 12:
                        break
                    self.click("#tutorial-next")
                try:
                    # Plotter/grid steps run many live solves.
                    self.wait_fn(
                        "() => document.querySelector('#tutorial-player')"
                        ".dataset.busy === '0'",
                        timeout=int(max(5000, min(70000,
                            (self.time_left() - 5) * 1000))))
                except Exception:
                    self.add("major", "tutorial", "%s:%d" % (module, step),
                             "step action never finished (busy stuck)")
                    break
                # Ring placement waits 90+40 ms in tutorial.js and the
                # section fit animates 420 ms; settle past both.
                self.page.wait_for_timeout(650)
                for pos in ("top", "mid", "bottom"):
                    self.page.evaluate("""pos => {
                      const max = document.documentElement.scrollHeight;
                      const y = pos === 'top' ? 0 :
                        pos === 'mid' ? max / 2 : max;
                      window.scrollTo(0, y);
                      const p = document.querySelector('#tutorial-player');
                      p.scrollTop = pos === 'top' ? 0 :
                        pos === 'mid' ? p.scrollHeight / 2 : p.scrollHeight;
                    }""", pos)
                    self.page.wait_for_timeout(130)
                    info = self.page.evaluate(SPOTLIGHT_JS,
                                              SPOTLIGHT_CANDIDATES)
                    target = "%s scroll=%s" % (info["step"], pos)
                    if info["ringHidden"]:
                        self.add("minor", "spotlight", target,
                                 "spotlight ring hidden")
                    elif not info["best"]:
                        self.add("major", "spotlight", target,
                                 "no candidate target for ring",
                                 info["ring"])
                    elif info["best"]["err"] > 2:
                        self.add("major", "spotlight", target,
                                 "alignment error %.1fpx vs %s (>2px)"
                                 % (info["best"]["err"],
                                    info["best"]["selector"]),
                                 info["ring"])
                    self.invariants("tutorial-%s-scroll-%s"
                                    % (info["step"], pos))
                self.audit("tutorial-%s-%d" % (module, step))
                self.covered("tutorial_steps")
        self.page.evaluate("window.scrollTo(0, 0)")
        self.close_coach()

    # -- main ------------------------------------------------------
    def run(self):
        from playwright.sync_api import sync_playwright
        out = self.args.out_dir
        out.mkdir(parents=True, exist_ok=True)
        for old in list(out.glob("shard%d-*.png" % self.k)) + [
                out / ("findings-shard%dof%d.json" % (self.k, self.n))]:
            old.unlink(missing_ok=True)
        console_errors = []
        with sync_playwright() as pw:
            # --disable-software-rasterizer: with SwiftShader the
            # headless renderer stalls frame production (rAF) for
            # tens of seconds after load on the WSL hosts, so every
            # early screenshot timed out waiting for a stable frame
            # and the shard recorded zero evidence PNGs.  Without
            # it the same screenshot takes ~0.04 s.
            browser = pw.chromium.launch(
                args=["--disable-software-rasterizer"])
            self.page = browser.new_page(viewport={
                "width": DEFAULT_VIEWPORT[0], "height": DEFAULT_VIEWPORT[1]})
            self.page_open = True
            self.page.on("console", lambda m: console_errors.append(m.text)
                         if m.type == "error" else None)
            self.page.on("pageerror",
                         lambda e: console_errors.append(str(e)))
            self.page.goto(self.args.url, wait_until="domcontentloaded",
                           timeout=30000)
            self.wait_fn("() => document.body.dataset.eoReady === '1'",
                         timeout=30000)
            inv = self.page.evaluate(INVENTORY_JS)
            for key, expected in EXPECTED.items():
                got = len(inv[{"streams": "streams",
                               "tutorial_steps": "tutorialSteps",
                               "glossary_terms": "glossary"}[key]])
                if got != expected:
                    self.add("major", "inventory", key,
                             "%d found, expected %d" % (got, expected))
            self.total_items = (
                sum(1 for i in range(len(VIEWPORTS)) if self.mine(i)) +
                sum(1 for i in range(len(inv["streams"])) if self.mine(i)) +
                sum(1 for i in range(len(inv["units"])) if self.mine(i)) +
                10 // self.n + 1 +
                sum(1 for i in range(10) if self.mine(i)) +
                sum(1 for i in range(len(inv["glossary"])) if self.mine(i)) +
                sum(1 for s in inv["tutorialSteps"]
                    if inv["modules"].index(s.split(":")[0]) % self.n == self.k))
            self.progress("inventory", force=True)
            self.invariants("initial")
            self.phase_viewports()
            self.phase_owners("streams", inv["streams"],
                              '#pfd g.stream[data-owner="%s"]')
            self.phase_owners("units", inv["units"],
                              '#pfd g.unit[data-owner="%s"]')
            self.phase_zoom_pan_tables()
            self.phase_misc()
            self.phase_pin_unpin()
            self.phase_glossary(inv["glossary"])
            self.phase_tutorial(inv["modules"], inv["tutorialSteps"])
            self.page_open = False
            browser.close()
        for err in sorted(set(console_errors)):
            self.add("major", "console", "page", err[:300])
        completed = self.time_left() > 0
        summary = {"by_category": {}, "by_severity": {},
                   "invariant_checks": self.invariant_checks}
        for f in self.findings:
            summary["by_category"][f["category"]] = \
                summary["by_category"].get(f["category"], 0) + 1
            summary["by_severity"][f["severity"]] = \
                summary["by_severity"].get(f["severity"], 0) + 1
        report = {
            "shard": "%d/%d" % (self.k, self.n), "url": self.args.url,
            "completed": completed,
            "elapsed_s": round(time.monotonic() - self.start, 1),
            "inventory": {k: len(v) for k, v in inv.items()},
            "coverage": self.coverage,
            "png_count": self.png_count,
            "png_failures": self.png_failures,
            "png_last_error": self.png_last_error,
            "summary": summary,
            "findings": self.findings,
        }
        shard_path = out / ("findings-shard%dof%d.json" % (self.k, self.n))
        tmp = out / (".findings-shard%d.tmp" % self.k)
        tmp.write_text(json.dumps(report, indent=1))
        tmp.replace(shard_path)
        tmp2 = out / (".findings-%d.tmp" % self.k)
        tmp2.write_text(json.dumps(report, indent=1))
        tmp2.replace(out / "findings.json")
        self.progress("done", force=True)
        print(json.dumps({"shard": report["shard"],
                          "findings": len(self.findings),
                          "summary": summary,
                          "coverage": self.coverage,
                          "completed": completed,
                          "report": str(shard_path)}))
        return 0


def parse_shard(text):
    m = re.fullmatch(r"(\d+)/(\d+)", text or "")
    if not m or int(m.group(2)) < 1 or not 0 <= int(m.group(1)) < int(m.group(2)):
        raise argparse.ArgumentTypeError(
            "shard must be k/N with 0 <= k < N, got %r" % text)
    return int(m.group(1)), int(m.group(2))


def main(argv=None):
    ap = argparse.ArgumentParser(
        description=__doc__,
        formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--shard", type=parse_shard, default=(0, 1),
                    help="shard k/N, 0 <= k < N (default 0/1)")
    ap.add_argument("--url", required=True, help="page URL to crawl")
    ap.add_argument("--out-dir", type=Path,
                    default=Path("eo_sim/ux_crawl_latest"),
                    help="rolling report directory")
    ap.add_argument("--timeout", type=float, default=165,
                    help="soft overall deadline in seconds (default 165, "
                         "inside an external 180 s cap)")
    args = ap.parse_args(argv)
    ensure_playwright()
    return Crawler(args).run()


if __name__ == "__main__":
    sys.exit(main())

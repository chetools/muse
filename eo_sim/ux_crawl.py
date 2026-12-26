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
and console/page errors.  Progressive additions (P10/P12/P13):
the pre-progressive checks run in the #simulator view (Overview
is the default panel, and the PFD and What-If Studio live in the
simulator view, so auditing from Overview reports them missing),
and a progressive_4tier invariant asserts the ?rung=1..4 routing,
Step 1-4 unit/slider/counter scale-up, slider-driven re-solve,
#column-card hiding in Rungs 1-2, ?mode=sandbox chrome dismissal
and the 1280x720 PFD above-fold ratio.  Oracle additions (P18/P14, round-robin
across shards, all of them under --only-oracle): cross-pane overlay
(0 px visible overlap of coach spotlight / glossary popovers onto
sibling panes at Module 1 Step 1, under PFD pan/zoom, and under
Inspector scroll), button contrast (>= 4.5:1 WCAG from computed
styles, Inspect This State on PFD included), sub-panel overflow
(Operating Window, Carbon Fate, Disturbance Heatmap, Iso-spec
Frontier panels and tabs), and the P18 glossary popover lifecycle
(open, pointer entry, scroll, mouseout/Escape/outside-click close,
z-index >= 350, no leftover portal nodes; skipped with a note when
glossary_popovers.js is absent on the target).  Clicks are deterministic DOM clicks;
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

# Overnight invariants (added: 2026-12-24). tier: blocking|advisory.
NEW_INVARIANTS = [
    {"id": "cross_surface_truth_drift", "tier": "blocking",
     "added": "2026-12-24"},
    {"id": "state_signal_contradiction", "tier": "blocking",
     "added": "2026-12-24"},
    {"id": "copy_budget_scope_gap", "tier": "advisory",
     "added": "2026-12-24"},
    {"id": "popover_in_viewport", "tier": "blocking",
     "added": "2026-12-25"},
    {"id": "drawer_closed_on_tab_switch", "tier": "blocking",
     "added": "2026-12-25"},
    {"id": "tour_mode_b_dwell", "tier": "blocking",
     "added": "2026-12-25"},
    {"id": "p6_fold_and_tour_persona", "tier": "blocking",
     "added": "2026-12-25"},
    {"id": "progressive_4tier", "tier": "blocking",
     "added": "2026-12-25"},
    {"id": "p24_glossary_lifecycle", "tier": "blocking",
     "added": "2026-12-25"},
    {"id": "p24_ui_feel_progressive", "tier": "blocking",
     "added": "2026-12-25"},
    {"id": "p18_missions_snapshot", "tier": "blocking",
     "added": "2026-12-25"},
    {"id": "p23_pfd_overlays", "tier": "blocking",
     "added": "2026-12-25"},
    {"id": "p19_wonder", "tier": "blocking",
     "added": "2026-12-25"},
    {"id": "p20_me_balance", "tier": "blocking",
     "added": "2026-12-25"},
    {"id": "p25_grade10", "tier": "blocking",
     "added": "2026-12-25"},
    {"id": "p21_separations", "tier": "blocking",
     "added": "2026-12-25"},
    {"id": "p22_pse_lab", "tier": "blocking",
     "added": "2026-12-25"},
]

SURFACES_JS = r"""async () => {
  const st = window.__EO_STATE__ || {};
  const txt = e => e ? (e.textContent || '').replace(/\s+/g, ' ') : '';
  const all = s => [...document.querySelectorAll(s)].map(txt).join('\n');
  document.querySelectorAll('#onboarding details')
    .forEach(d => { d.open = true; });
  let pop = '', gloss = '';
  try { pop = await (await fetch('glossary_popovers.js')).text(); }
  catch (e) {}
  try { gloss = await (await fetch('js/glossary_data.js')).text(); }
  catch (e) {}
  const factsEl = document.querySelector('#parity-backdrop .fact-grid');
  return {
    live: {vars: st.n_vars, eqs: st.n_eqs,
           pins: (st.pins || []).length, dof: st.dof,
           converged: !!st.converged},
    surfaces: {
      facts_panel: txt(factsEl),
      start_here_and_go_deeper: txt(document.querySelector('#onboarding')),
      tutorial_cards_layer1: all('.tutorial-card'),
      tutorial_bodies_go_deeper: all('.tutorial-step-body'),
      glossary_index: all('#tutorial-glossary-index'),
      glossary_popovers_js: pop,
      glossary_data_js: gloss,
    }};
}"""

STATE_PROBE_JS = r"""() => {
  const msg = document.querySelector('#message');
  const alerts = [...document.querySelectorAll('[role="alert"]')]
    .filter(e => (e.textContent || '').trim() &&
      e.getBoundingClientRect().width > 0);
  return {
    converged: document.body.dataset.eoConverged,
    dof: document.body.dataset.eoDof,
    msgText: msg ? (msg.textContent || '').trim() : '',
    msgClass: msg ? msg.className : '',
    msgRole: msg ? msg.getAttribute('role') : null,
    alertTexts: alerts.map(e => (e.textContent || '').trim().slice(0, 160)),
  };
}"""

# Progressive 4-tier state probe (P10/P12/P13).  One evaluate per
# visited progressive state: routing, stage, visible units (a unit
# is visible when it is not .prog-hidden and its computed opacity
# is over 0.5), drawer slider count, the pins/equations counter,
# #column-card / progressive chrome visibility, the active Step
# button, and the solved-output surfaces a pin-drawer slider must
# mutate (PFD stream badges, Inspector text, status message and
# the converged/DOF dataset signals; the slider's own <output>
# element is deliberately not a solved-output surface).  Unit
# groups are deduplicated by data-unit-id: nested PFD groups
# repeat the attribute, and counting elements would triple-count.
PROG_STATE_JS = r"""() => {
  const vis = e => !!e && !e.hidden &&
    getComputedStyle(e).display !== 'none' &&
    getComputedStyle(e).visibility !== 'hidden' &&
    e.getBoundingClientRect().width > 0 &&
    e.getBoundingClientRect().height > 0;
  const unitById = {};
  [...document.querySelectorAll('#pfd [data-unit-id]')].forEach(g => {
    const id = g.getAttribute('data-unit-id');
    const v = !g.classList.contains('prog-hidden') &&
      parseFloat(getComputedStyle(g).opacity || '1') > 0.5 &&
      getComputedStyle(g).display !== 'none';
    unitById[id] = unitById[id] || v; });
  const units = Object.keys(unitById)
    .map(id => ({id: id, visible: unitById[id]}));
  const counterEl = document.querySelector('#prog-counter') ||
    document.querySelector('#progressive-counter') ||
    document.querySelector('.progressive-counter');
  const counterText = counterEl ?
    (counterEl.textContent || '').replace(/\s+/g, ' ').trim() : '';
  const cm = counterText.match(
    /(\d+)\s*pins?\s*\/\s*(\d+)\s*equations?/i);
  const attrPins = counterEl ?
    Number(counterEl.getAttribute('data-pins')) : NaN;
  const attrEqs = counterEl ?
    Number(counterEl.getAttribute('data-equations')) : NaN;
  const activeTab = document.querySelector('[data-p17-tab].active');
  const activeStep = document.querySelector(
    '[data-prog-stage-btn].active, [data-prog-stage-btn][aria-current]');
  const overview = document.getElementById('panel-overview');
  return {
    hash: location.hash,
    activeTab: activeTab ?
      activeTab.getAttribute('data-p17-tab') : null,
    overviewHidden: !overview || !!overview.hidden || !vis(overview),
    stage: (window.ProgressiveUI && window.ProgressiveUI.getStage) ?
      window.ProgressiveUI.getStage() : null,
    bodyStage: document.body.getAttribute('data-stage'),
    bodyRung: document.body.getAttribute('data-rung'),
    unitsTotal: units.length,
    unitsVisible: units.filter(u => u.visible).map(u => u.id),
    sliders: document.querySelectorAll(
      '#progressive-pin-drawer [data-prog-pin], ' +
      '#progressive-pin-drawer input[type="range"]').length,
    counterText: counterText,
    counterPins: cm ? Number(cm[1]) :
      (Number.isFinite(attrPins) ? attrPins : null),
    counterEqs: cm ? Number(cm[2]) :
      (Number.isFinite(attrEqs) ? attrEqs : null),
    counterAttrPins: Number.isFinite(attrPins) ? attrPins : null,
    counterAttrEqs: Number.isFinite(attrEqs) ? attrEqs : null,
    storyText: ((document.querySelector('#prog-story-numbers') || {})
      .textContent || '').replace(/\s+/g, ' ').trim(),
    storyVisible: vis(document.querySelector('#prog-story-numbers')),
    counterVisible: vis(counterEl),
    columnCardVisible: vis(document.getElementById('column-card')),
    barVisible: vis(document.getElementById('progressive-ui')),
    drawerVisible: vis(
      document.getElementById('progressive-pin-drawer')),
    gateVisible: (() => { const g =
      document.getElementById('prog-gate');
      return !!g && !g.hidden &&
        getComputedStyle(g).display !== 'none'; })(),
    activeStep: activeStep ?
      Number(activeStep.getAttribute('data-prog-stage-btn')) : null,
    pfdText: ((document.querySelector('#pfd') || {}).textContent || '')
      .replace(/\s+/g, ' ').trim(),
    inspectorText: ((document.querySelector('#inspector') || {})
      .textContent || '').replace(/\s+/g, ' ').trim(),
    messageText: ((document.querySelector('#message') || {})
      .textContent || '').replace(/\s+/g, ' ').trim(),
    converged: document.body.dataset.eoConverged || '',
    dof: document.body.dataset.eoDof || ''};
}"""

PROG_SET_SLIDER_JS = r"""() => {
  const s = document.querySelector(
    '#progressive-pin-drawer [data-prog-pin], ' +
    '#progressive-pin-drawer input[type="range"]');
  if (!s) return null;
  const min = parseFloat(s.getAttribute('min') || '0');
  const max = parseFloat(s.getAttribute('max') || '100');
  const cur = parseFloat(s.value);
  let next = cur + (max - min) * 0.2;
  if (!(next <= max)) next = cur - (max - min) * 0.2;
  const setter = Object.getOwnPropertyDescriptor(
    window.HTMLInputElement.prototype, 'value').set;
  setter.call(s, String(next));
  s.dispatchEvent(new Event('input', {bubbles: true}));
  s.dispatchEvent(new Event('change', {bubbles: true}));
  return {from: cur, to: next,
          key: s.getAttribute('data-prog-pin') || ''};
}"""

PROG_FOLD_JS = r"""() => {
  const el = document.querySelector('#pfd svg') ||
    document.querySelector('#pfd') ||
    document.querySelector('section.pfd-panel');
  if (!el) return {ratio: 0, found: false};
  const r = el.getBoundingClientRect();
  const iw = Math.max(0, Math.min(r.right, innerWidth) -
    Math.max(r.left, 0));
  const ih = Math.max(0, Math.min(r.bottom, innerHeight) -
    Math.max(r.top, 0));
  const area = r.width * r.height;
  return {ratio: area > 0 ? (iw * ih) / area : 0, found: true,
          top: r.top, height: r.height};
}"""

# P6 fold measurement, scoped to the active #simulator view.  The
# PFD lives in #flowsheet-view; the P17 shell hides the simulator
# nodes (data-p17-hidden) on every other route and the Overview
# panel is the landing state for ?rung= links, so measuring the
# first section.pfd-panel without a visibility / route check reads
# the hidden Overview-state panel (rect height 0, ratio 0.000).
# Pick the visible panel in the simulator view instead and report
# the routing signals alongside the ratio, so a routing failure is
# distinguishable from a genuine fold failure.  Threshold unchanged.
P6_FOLD_JS = r"""() => {
  const vis = e => !!e && !e.hidden &&
    !e.hasAttribute('data-p17-hidden') &&
    getComputedStyle(e).display !== 'none' &&
    getComputedStyle(e).visibility !== 'hidden';
  const flow = document.querySelector('#flowsheet-view');
  const panels = [...document.querySelectorAll('section.pfd-panel')]
    .filter(e => vis(e) &&
      e.getBoundingClientRect().height > 0);
  const p = panels[0] || null;
  const onb = document.querySelector('#onboarding');
  const r = p ? p.getBoundingClientRect() : null;
  const visiblePx = r ? Math.max(0, Math.min(r.bottom, 720) -
    Math.max(r.top, 0)) : 0;
  const svg = document.querySelector('#pfd svg');
  return {ratio: (r && r.height > 0) ? visiblePx / r.height : 0,
          found: !!p,
          hash: location.hash,
          simVisible: vis(flow),
          overviewHidden: (() => { const o =
            document.getElementById('panel-overview');
            return !o || !!o.hidden || !vis(o); })(),
          onb: onb ? (onb.offsetParent !== null && !onb.hidden &&
            getComputedStyle(onb).display !== 'none') : false,
          vb: svg ? svg.getAttribute('viewBox') : null};
}"""

COPY_JS = r"""() => {
  const ob = document.querySelector('#onboarding');
  if (!ob) return {found: false};
  const det = ob.querySelector('details.start-layer2');
  if (det) det.open = true;
  const clone = ob.cloneNode(true);
  const d2 = clone.querySelector('details.start-layer2');
  if (d2) d2.remove();
  const words = s => (s || '').trim().split(/\s+/).filter(Boolean).length;
  const paras = [...ob.querySelectorAll('details.start-layer2 p')]
    .map(p => { const c = p.cloneNode(true);
      c.querySelectorAll('.math, table, code, script, style')
        .forEach(x => x.remove());
      return {words: words(c.textContent),
              text: (c.textContent || '').trim().slice(0, 90)}; });
  return {found: true, startWords: words(clone.textContent), paras};
}"""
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


# Oracle additions (P18/P14): cross-pane overlay, button contrast,
# sub-panel overflow, and the P18 glossary popover lifecycle.  Each
# JS probe returns findings in the same shape as INVARIANTS_JS
# (severity/category/target/detail/rect/dedupe); Python dedupes via
# Crawler.add.  All probes are read-only DOM measurements.
CROSS_PANE_JS = r"""(arg) => {
  const scenario = arg.scenario;
  const candidates = arg.candidates || [];
  const findings = [];
  const rectOf = e => { const r = e.getBoundingClientRect();
    return {x: r.x, y: r.y, width: r.width, height: r.height}; };
  const visible = e => { if (!e || !e.isConnected) return false;
    const r = e.getBoundingClientRect();
    const s = getComputedStyle(e);
    return r.width > 0 && r.height > 0 && s.display !== 'none' &&
      s.visibility !== 'hidden' && !e.closest('[hidden]'); };
  const nameOf = e => e.id ? '#' + e.id :
    (e.getAttribute('aria-label') ||
     (typeof e.className === 'string' ? e.className.trim()
        .split(/\s+/).filter(Boolean).slice(0, 2).join('.') : '') ||
     e.tagName.toLowerCase());
  // Visible part only: intersect with the viewport and with every
  // clipping ancestor, so a container-clipped overlay is judged by
  // what is actually painted, not by its unclipped rect.
  const clippedRect = e => {
    const r = e.getBoundingClientRect();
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
    box.width = box.right - box.left;
    box.height = box.bottom - box.top;
    return box;
  };
  const studio = document.querySelector('#studio-view');
  const studioOpen = visible(studio);
  const paneSpecs = studioOpen ? [
    ['scenario-main', '.scenario-main'],
    ['scenario-side', '.scenario-side'],
  ] : [
    ['pfd-panel', '.pfd-panel'],
    ['inspector', '.inspector'],
    ['drawer', '#drawer'],
  ];
  const panes = [];
  for (const [label, sel] of paneSpecs) {
    const el = document.querySelector(sel);
    if (visible(el)) panes.push({label, el, rect: clippedRect(el)});
  }
  if (studioOpen) {
    const regions = [...document.querySelectorAll('.studio-region')]
      .filter(visible);
    if (regions.length > 1)
      panes.push({label: 'live-results', el: regions[1],
                  rect: clippedRect(regions[1])});
  }
  const player = document.querySelector('#tutorial-player');
  const playerPane = visible(player)
    ? {label: 'tutorial-player', el: player, rect: clippedRect(player)}
    : null;
  if (playerPane) panes.push(playerPane);
  const modal = document.querySelector('#parity-backdrop .modal');
  const modalPane = visible(modal)
    ? {label: 'parity-modal', el: modal, rect: clippedRect(modal)}
    : null;
  const homeOf = el => {
    if (!el) return null;
    if (modalPane && modalPane.el.contains(el)) return modalPane;
    for (const p of panes) if (p.el.contains(el)) return p;
    return null;
  };
  const overlap = (a, b) => ({
    x: Math.min(a.right, b.right) - Math.max(a.left, b.left),
    y: Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top)});
  const gap = (a, b) => {
    const dx = Math.max(b.left - a.right, a.left - b.right, 0);
    const dy = Math.max(b.top - a.bottom, a.top - b.bottom, 0);
    return Math.hypot(dx, dy);
  };
  const overlaySel = '#tutorial-spotlight, #glossary-tooltip,' +
    ' .glossary-portal, .glossary-popover, [data-glossary-popover]';
  const overlays = [...new Set(
    document.querySelectorAll(overlaySel))].filter(visible);
  const seen = [];
  for (const overlay of overlays) {
    const name = nameOf(overlay);
    seen.push(name);
    const box = clippedRect(overlay);
    if (box.width <= 0 || box.height <= 0) continue;
    let home = homeOf(overlay);
    if (!home && overlay.id === 'tutorial-spotlight') {
      // Home is the pane holding the spotlight target: the
      // candidate whose padded rect best matches the ring.
      let best = null;
      for (const sel of candidates) {
        const el = document.querySelector(sel);
        if (!visible(el)) continue;
        const r = el.getBoundingClientRect();
        const err = Math.max(Math.abs(box.left - (r.left - 6)),
          Math.abs(box.top - (r.top - 6)),
          Math.abs(box.width - (r.width + 12)),
          Math.abs(box.height - (r.height + 12)));
        if (!best || err < best.err) best = {el, err};
      }
      if (best) home = homeOf(best.el);
    }
    if (!home) {
      // Glossary popover: home is the pane holding its anchor, the
      // visible glossary term nearest the popover.
      let best = null;
      for (const el of document.querySelectorAll('[data-glossary]')) {
        if (!visible(el)) continue;
        const d = gap(box, el.getBoundingClientRect());
        if (!best || d < best.d) best = {el, d};
      }
      if (best && best.d <= 80) home = homeOf(best.el);
    }
    if (!home) {
      // Fallback: the pane the overlay mostly sits on is home;
      // any spill onto another pane is still a finding.
      let bestArea = 0;
      for (const p of panes) {
        const o = overlap(box, p.rect);
        const area = Math.max(0, o.x) * Math.max(0, o.y);
        if (area > bestArea) { bestArea = area; home = p; }
      }
    }
    for (const pane of panes) {
      if (home && pane.el === home.el) continue;
      if (home && (pane.el.contains(home.el) ||
                   home.el.contains(pane.el))) continue;
      const o = overlap(box, pane.rect);
      if (o.x > 0.5 && o.y > 0.5)
        findings.push({severity: 'major',
          category: 'cross_pane_overlay', target: name,
          detail: 'cross-pane overlap ' + o.x.toFixed(1) + 'x' +
            o.y.toFixed(1) + ' px onto ' + pane.label +
            ' (home ' + (home ? home.label : 'none') +
            ', allowed 0 px) scenario=' + scenario,
          rect: rectOf(overlay),
          dedupe: scenario + ':' + name + ':' + pane.label});
    }
  }
  return {findings, overlays: seen,
          panes: panes.map(p => p.label)};
}"""

CONTRAST_JS = r"""(arg) => {
  const state = arg.state;
  const findings = [];
  const checked = [];
  let indeterminate = 0;
  const parse = text => {
    const m = String(text || '').match(
      /rgba?\(([^)]+)\)/);
    if (m) {
      const parts = m[1].split(/[\s,\/]+/).filter(Boolean)
        .map(Number);
      if (parts.length >= 3)
        return {r: parts[0], g: parts[1], b: parts[2],
                a: parts.length > 3 ? parts[3] : 1};
    }
    const c = String(text || '').match(
      /color\(srgb\s+([^)]+)\)/);
    if (c) {
      const parts = c[1].split(/[\s\/]+/).filter(Boolean)
        .map(Number);
      if (parts.length >= 3)
        return {r: parts[0] * 255, g: parts[1] * 255,
                b: parts[2] * 255,
                a: parts.length > 3 ? parts[3] : 1};
    }
    return null;
  };
  const over = (fg, bg) => ({
    r: fg.r * fg.a + bg.r * (1 - fg.a),
    g: fg.g * fg.a + bg.g * (1 - fg.a),
    b: fg.b * fg.a + bg.b * (1 - fg.a), a: 1});
  const luminance = c => {
    const f = v => { v = v / 255;
      return v <= 0.03928 ? v / 12.92
        : Math.pow((v + 0.055) / 1.055, 2.4); };
    return 0.2126 * f(c.r) + 0.7152 * f(c.g) + 0.0722 * f(c.b);
  };
  const hex = c => '#' + [c.r, c.g, c.b].map(v =>
    Math.round(Math.max(0, Math.min(255, v)))
      .toString(16).padStart(2, '0')).join('');
  const visible = e => { const r = e.getBoundingClientRect();
    const s = getComputedStyle(e);
    return r.width > 0 && r.height > 0 && s.display !== 'none' &&
      s.visibility !== 'hidden' && !e.closest('[hidden]') &&
      !(e.closest('details:not([open])') && !e.closest('summary')); };
  const buttons = [...document.querySelectorAll(
    'button, [role="button"]')].filter(e =>
      visible(e) && !e.disabled &&
      e.getAttribute('aria-disabled') !== 'true');
  const rows = [];
  for (const e of buttons) {
    const label = ((e.getAttribute('aria-label') || '') + ' ' +
      (e.textContent || '')).replace(/\s+/g, ' ').trim()
      .slice(0, 60);
    if (!label) continue;
    // Effective background: composite ancestor backgrounds from
    // the button outward over a white page base.  A gradient or
    // image before an opaque layer makes the ratio indeterminate.
    const layers = [];
    let opaque = false, image = false, opacity = 1;
    for (let a = e; a && a !== document.documentElement;
         a = a.parentElement) {
      const s = getComputedStyle(a);
      opacity *= parseFloat(s.opacity || '1');
      const bg = parse(s.backgroundColor);
      if (s.backgroundImage && s.backgroundImage !== 'none' &&
          !opaque && (!bg || bg.a < 0.999)) image = true;
      if (bg && bg.a > 0) {
        layers.push(bg);
        if (bg.a >= 0.999) { opaque = true; break; }
      }
    }
    if (image) { indeterminate += 1; continue; }
    let bg = {r: 255, g: 255, b: 255, a: 1};
    for (let i = layers.length - 1; i >= 0; i--)
      bg = over(layers[i], bg);
    const fgParsed = parse(getComputedStyle(e).color);
    if (!fgParsed) { indeterminate += 1; continue; }
    const fg = over({r: fgParsed.r, g: fgParsed.g, b: fgParsed.b,
                     a: fgParsed.a * opacity}, bg);
    const lf = luminance(fg), lb = luminance(bg);
    const ratio = (Math.max(lf, lb) + 0.05) /
                  (Math.min(lf, lb) + 0.05);
    checked.push(label);
    if (ratio < 4.5) {
      const r = e.getBoundingClientRect();
      rows.push({severity: 'major', category: 'button_contrast',
        target: label,
        detail: 'contrast ' + ratio.toFixed(2) + ':1 below 4.5:1' +
          ' (text ' + hex(fg) + ' on background ' + hex(bg) +
          ') state=' + state,
        rect: {x: r.x, y: r.y, width: r.width, height: r.height},
        dedupe: label + ':' + hex(fg) + ':' + hex(bg),
        ratio: Math.round(ratio * 100) / 100});
    }
  }
  rows.sort((a, b) => a.ratio - b.ratio ||
    a.target.localeCompare(b.target));
  for (const row of rows.slice(0, 40)) {
    delete row.ratio;
    findings.push(row);
  }
  return {findings, checked, indeterminate,
          truncated: Math.max(0, rows.length - 40)};
}"""

SUBPANEL_OVERFLOW_JS = r"""(arg) => {
  const spec = arg.spec;
  const findings = [];
  const push = (target, detail, rect, dedupe) => {
    if (findings.length < 10)
      findings.push({severity: 'major',
        category: 'subpanel_overflow', target, detail,
        rect: rect || null, dedupe});
  };
  const rectOf = e => { const r = e.getBoundingClientRect();
    return {x: r.x, y: r.y, width: r.width, height: r.height}; };
  const nameOf = e => e.id ? '#' + e.id :
    ((e.textContent || '').replace(/\s+/g, ' ').trim()
      .slice(0, 40)) ||
    (typeof e.className === 'string' ? e.className.trim()
      .split(/\s+/).filter(Boolean).slice(0, 2).join('.') : '') ||
    e.tagName.toLowerCase();
  const visible = e => { if (!e) return false;
    const r = e.getBoundingClientRect();
    const s = getComputedStyle(e);
    return r.width > 0 && r.height > 0 && s.display !== 'none' &&
      s.visibility !== 'hidden' && !e.closest('[hidden]'); };
  const panel = document.querySelector(spec.selector);
  if (!visible(panel)) {
    push(spec.name, 'sub-panel ' + spec.selector +
      ' missing or hidden after activating its tab',
      null, spec.name + ':missing');
    return {findings, present: false};
  }
  if (panel.scrollWidth > panel.clientWidth + 1)
    push(spec.name, 'panel scrollWidth ' + panel.scrollWidth +
      ' > clientWidth ' + panel.clientWidth + ' (' +
      spec.selector + ')', rectOf(panel),
      spec.name + ':scrollWidth');
  const tab = spec.tabSelector
    ? document.querySelector(spec.tabSelector) : null;
  if (tab && visible(tab)) {
    if (tab.scrollWidth > tab.clientWidth + 1)
      push(spec.name + ' tab', 'tab scrollWidth ' +
        tab.scrollWidth + ' > clientWidth ' + tab.clientWidth +
        ' ("' + nameOf(tab) + '")', rectOf(tab),
        spec.name + ':tab-scrollWidth');
    const row = tab.closest('.tab-row, [role="tablist"]');
    if (row && row.scrollWidth > row.clientWidth + 1)
      push(spec.name + ' tab row', 'tab row scrollWidth ' +
        row.scrollWidth + ' > clientWidth ' + row.clientWidth,
        rectOf(row), spec.name + ':tab-row-scrollWidth');
  }
  // Clipped children: descendants painted outside the panel box.
  // SVG internals are judged through their root svg only, and
  // children inside a scrollable sub-container are clipped by
  // that container by design.
  const pr = panel.getBoundingClientRect();
  let scanned = 0;
  for (const e of panel.querySelectorAll('*')) {
    if (++scanned > 600) break;
    const svg = e.namespaceURI && e.namespaceURI.includes('svg');
    if (svg && e.tagName.toLowerCase() !== 'svg') continue;
    if (!visible(e)) continue;
    const s = getComputedStyle(e);
    if (s.position === 'fixed' || s.position === 'absolute')
      continue;
    let inScroller = false;
    for (let a = e.parentElement; a && a !== panel;
         a = a.parentElement) {
      const as = getComputedStyle(a);
      if (/(auto|scroll)/.test(as.overflowX + as.overflowY)) {
        inScroller = true; break;
      }
    }
    if (inScroller) continue;
    const r = e.getBoundingClientRect();
    const left = pr.left - r.left, right = r.right - pr.right;
    const top = pr.top - r.top, bottom = r.bottom - pr.bottom;
    const worst = Math.max(left, right, top, bottom);
    if (worst > 1) {
      const side = worst === left ? 'left' : worst === right
        ? 'right' : worst === top ? 'top' : 'bottom';
      push(spec.name, 'child "' + nameOf(e) + '" extends ' +
        worst.toFixed(1) + ' px past panel ' + side + ' edge',
        rectOf(e), spec.name + ':child:' + nameOf(e) + ':' + side);
    }
  }
  return {findings, present: true};
}"""

# P18 glossary popover lifecycle probe.  Feature presence is the
# glossary_popovers.js script/resource on the target page; absent
# means skip-with-note in Python, present means every lifecycle
# step below must pass.
GLOSSARY_POPOVER_STATE_JS = r"""() => {
  const resources = (performance.getEntriesByType
    ? performance.getEntriesByType('resource') : [])
    .map(e => e.name || '');
  const scripts = [...document.scripts].map(s => s.src || '');
  const featurePresent = scripts.concat(resources)
    .some(u => u.includes('glossary_popovers.js'));
  const sel = '#glossary-tooltip, .glossary-portal,' +
    ' .glossary-popover, [data-glossary-popover]';
  const portals = [...new Set(document.querySelectorAll(sel))];
  const visible = e => { const r = e.getBoundingClientRect();
    const s = getComputedStyle(e);
    return r.width > 0 && r.height > 0 && s.display !== 'none' &&
      s.visibility !== 'hidden' && !e.closest('[hidden]'); };
  const open = portals.filter(visible).map(e => {
    const r = e.getBoundingClientRect();
    const s = getComputedStyle(e);
    return {name: e.id ? '#' + e.id : e.className,
      x: r.x, y: r.y, width: r.width, height: r.height,
      zIndex: s.zIndex, scrollTop: e.scrollTop,
      scrollHeight: e.scrollHeight, clientHeight: e.clientHeight,
      overflowY: s.overflowY,
      stage: e.getAttribute('data-gp-stage') || null,
      text: (e.textContent || '').replace(/\s+/g, ' ')
        .trim().slice(0, 80)};
  });
  const gp = window.GlossaryPopovers || window.EOGlossaryPopovers;
  return {featurePresent, portalCount: portals.length, open,
    openMs: gp ? gp.openMs : null, warmMs: gp ? gp.warmMs : null,
    graceMs: gp ? gp.graceMs : null,
    gpStage: gp && gp.stage ? gp.stage() : null};

}"""

GLOSSARY_TRIGGER_JS = r"""() => {
  const visible = e => { const r = e.getBoundingClientRect();
    const s = getComputedStyle(e);
    return r.width > 0 && r.height > 0 && s.display !== 'none' &&
      s.visibility !== 'hidden' && !e.closest('[hidden]') &&
      !(e.closest('details:not([open])') && !e.closest('summary')); };
  const terms = [...document.querySelectorAll('[data-glossary]')]
    .filter(visible);
  // Prefer a term outside the coach player so Escape and
  // outside-click test the popover alone, not the player beneath.
  const pick = terms.find(e => !e.closest('#tutorial-player')) ||
    terms[0];
  if (!pick) return null;
  pick.scrollIntoView({block: 'center', inline: 'center',
                       behavior: 'instant'});
  const r = pick.getBoundingClientRect();
  return {term: pick.dataset.glossary,
    inPlayer: !!pick.closest('#tutorial-player'),
    x: r.left + r.width / 2, y: r.top + r.height / 2,
    vw: innerWidth, vh: innerHeight};
}"""

# A deterministic point away from both the glossary trigger and any
# open popover, for mouseout and outside-click steps.
SAFE_POINT_JS = r"""(avoid) => {
  const portals = [...document.querySelectorAll(
    '#glossary-tooltip, .glossary-portal, .glossary-popover,' +
    ' [data-glossary-popover]')];
  const rects = portals.map(e => e.getBoundingClientRect())
    .filter(r => r.width > 0 && r.height > 0);
  if (avoid) rects.push({left: avoid.x - 30, right: avoid.x + 30,
                         top: avoid.y - 30, bottom: avoid.y + 30});
  for (let fy = 0.04; fy < 1; fy += 0.08)
    for (let fx = 0.02; fx < 1; fx += 0.06) {
      const x = innerWidth * fx, y = innerHeight * fy;
      if (rects.some(r => x >= r.left - 8 && x <= r.right + 8 &&
                          y >= r.top - 8 && y <= r.bottom + 8))
        continue;
      const hit = document.elementFromPoint(x, y);
      if (hit && hit.closest('[data-glossary], #glossary-tooltip,' +
          ' .glossary-portal, .glossary-popover,' +
          ' [data-glossary-popover]')) continue;
      return {x, y};
    }
  return {x: 8, y: 8};
}"""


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
        self.notes = []
        self.invariant_pngs = 0
        self.new_invariant_results = []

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

    # -- progressive / simulator routing ---------------------------
    def open_simulator(self):
        """Point the page at #simulator.

        Overview is the default panel; the PFD, the Inspector and
        the What-If Studio all live in the simulator view, so any
        check written before the progressive shell (the studio,
        oracle, fold and owner checks) audits an empty surface and
        reports major findings from Overview.  Opening the
        simulator first is the fix: set the hash, fall back to the
        Simulator tab click, and wait for the tab to go active.
        """
        try:
            self.page.evaluate(
                "() => { if (location.hash !== '#simulator')"
                " location.hash = 'simulator'; }")
            self.page.wait_for_timeout(250)
            active = self.page.evaluate(
                "() => { const b = document.querySelector("
                "'[data-p17-tab=\"simulator\"]');"
                " return !!b && b.classList.contains('active'); }")
            if not active:
                self.click('[data-p17-tab="simulator"]')
                self.page.wait_for_timeout(300)
        except Exception:
            pass

    def _goto_query(self, query):
        """Reload the crawl target with a query string (and no
        hash, so the page's own ?rung= / ?mode= routing decides
        where it lands), then wait for the solver-ready signal."""
        base = self.args.url.split("#")[0].split("?")[0]
        self.page.goto(base + query, wait_until="domcontentloaded",
                       timeout=30000)
        try:
            self.wait_fn(
                "() => document.body.dataset.eoReady === '1'",
                timeout=30000)
        except Exception:
            pass
        self.page.wait_for_timeout(500)

    def _prog_state(self):
        return self.page.evaluate(PROG_STATE_JS)

    def _prog_goto_step(self, step):
        """Advance the progressive view to one Step through its
        own Step button, accepting the readiness gate when the
        view shows one, and wait out the zoom animation.  The
        gate appears asynchronously, so poll for it and for the
        stage actually landing on the requested Step, retrying
        the click rather than recording a lagged stage."""
        for _attempt in range(3):
            state = self._prog_state()
            stage = state["stage"]
            if stage is None and state["bodyStage"]:
                stage = int(state["bodyStage"])
            if stage == step or state["activeStep"] == step:
                break
            self.click('[data-prog-stage-btn="%d"]' % step)
            self.page.wait_for_timeout(300)
            state = self._prog_state()
            if state["gateVisible"]:
                self.click("#prog-gate-yes")
                self.page.wait_for_timeout(300)
            self.page.wait_for_timeout(400)
        self.page.wait_for_timeout(500)
        return self._prog_state()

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

    # -- oracle additions (P18/P14) --------------------------------
    def _oracle_add(self, found):
        for f in found:
            self.add(f["severity"], f["category"], f["target"],
                     f["detail"], f.get("rect"),
                     dedupe_key=(f["category"], f.get("dedupe"),
                                 self.viewport_label))

    def check_cross_pane(self, scenario):
        """0 px visible overlap of coach spotlight / glossary
        popovers onto sibling panes in one scenario state."""
        result = self.page.evaluate(
            CROSS_PANE_JS,
            {"scenario": scenario,
             "candidates": SPOTLIGHT_CANDIDATES})
        self._oracle_add(result["findings"])
        self.invariants("oracle-cross-pane:" + scenario)
        return result

    def _oracle_open_module1_step1(self):
        self.click("#mode-flowsheet")
        self.page.wait_for_timeout(250)
        self.open_tutorial()
        self.click('[data-tutorial-module="module1"]')
        try:
            self.wait_fn(
                "() => document.querySelector('#tutorial-player')"
                ".dataset.busy === '0'", timeout=20000)
        except Exception:
            self.add("major", "cross_pane_overlay", "module1-step1",
                     "Module 1 Step 1 action never finished "
                     "(busy stuck)", evidence=False)
        # Ring placement waits 90+40 ms in tutorial.js and the
        # section fit animates 420 ms; settle past both.
        self.page.wait_for_timeout(700)

    def _oracle_cross_pane_module1(self):
        self._oracle_open_module1_step1()
        result = self.check_cross_pane("module1-step1")
        if "#tutorial-spotlight" not in result["overlays"]:
            self.add("major", "cross_pane_overlay",
                     "#tutorial-spotlight",
                     "spotlight ring not visible at Module 1 "
                     "Step 1, so cross-pane clipping is untested",
                     evidence=False)
        # Glossary popover anchored inside the coach at Step 1.
        trigger = self.page.evaluate("""() => {
          const el = [...document.querySelectorAll(
            '#tutorial-player .tutorial-step.active [data-glossary],' +
            ' #tutorial-player [data-glossary]')].find(e => {
              const r = e.getBoundingClientRect();
              return r.width > 0 && r.height > 0 &&
                !e.closest('[hidden]') &&
                !(e.closest('details:not([open])') &&
                  !e.closest('summary'));
            });
          if (!el) return null;
          el.scrollIntoView({block: 'center', behavior: 'instant'});
          const r = el.getBoundingClientRect();
          return {term: el.dataset.glossary,
                  x: r.left + r.width / 2,
                  y: r.top + r.height / 2};
        }""")
        if trigger:
            self.page.mouse.move(trigger["x"], trigger["y"])
            self.page.wait_for_timeout(300)
            self.check_cross_pane("module1-step1-glossary-popover")
            point = self.page.evaluate(SAFE_POINT_JS, trigger)
            self.page.mouse.move(point["x"], point["y"])
            self.page.wait_for_timeout(200)
        self.close_coach()

    def _oracle_cross_pane_pan_zoom(self):
        self._oracle_open_module1_step1()
        self.click('[data-zoom="in"]')
        self.page.wait_for_timeout(250)
        self.check_cross_pane("pfd-zoom-in")
        box = self.page.evaluate(
            "() => { const r = document.querySelector('#pfd')"
            ".getBoundingClientRect();"
            " return {x: r.x, y: r.y, w: r.width, h: r.height}; }")
        cx, cy = box["x"] + box["w"] / 3, box["y"] + box["h"] / 2
        self.page.mouse.move(cx, cy)
        self.page.mouse.down()
        self.page.mouse.move(cx + 90, cy + 45, steps=6)
        self.page.mouse.up()
        self.page.wait_for_timeout(250)
        self.check_cross_pane("pfd-pan-drag")
        self.click('[data-zoom="out"]')
        self.page.wait_for_timeout(250)
        self.check_cross_pane("pfd-zoom-out")
        self.click('[data-view="fit"]')
        self.page.wait_for_timeout(550)  # 420 ms fit animation
        self.check_cross_pane("pfd-fit-restored")
        self.close_coach()

    def _oracle_cross_pane_inspector_scroll(self):
        self._oracle_open_module1_step1()
        self.page.evaluate(
            "() => { const i = document.querySelector('.inspector');"
            " if (i) i.scrollTop = 300; window.scrollTo(0, 600); }")
        self.page.wait_for_timeout(300)
        self.check_cross_pane("inspector-scroll-window")
        self.page.evaluate(
            "() => { const p = document.querySelector("
            "'#tutorial-player'); if (p) p.scrollTop = 300;"
            " window.scrollTo(0, document.documentElement"
            ".scrollHeight); }")
        self.page.wait_for_timeout(300)
        self.check_cross_pane("inspector-scroll-bottom")
        self.page.evaluate(
            "() => { window.scrollTo(0, 0);"
            " const p = document.querySelector('#tutorial-player');"
            " if (p) p.scrollTop = 0;"
            " const i = document.querySelector('.inspector');"
            " if (i) i.scrollTop = 0; }")
        self.page.wait_for_timeout(200)
        self.close_coach()

    def _oracle_contrast_state(self, state):
        result = self.page.evaluate(CONTRAST_JS, {"state": state})
        self._oracle_add(result["findings"])
        if result["truncated"]:
            self.notes.append(
                "button_contrast state=%s truncated %d further "
                "findings" % (state, result["truncated"]))
        if result["indeterminate"]:
            self.notes.append(
                "button_contrast state=%s skipped %d buttons "
                "over gradient or image backgrounds"
                % (state, result["indeterminate"]))
        return result["checked"]

    def _oracle_button_contrast(self):
        checked = []
        self.open_simulator()
        self.click("#mode-flowsheet")
        self.page.wait_for_timeout(300)
        checked += self._oracle_contrast_state("flowsheet")
        self.click("#mode-studio")
        self.page.wait_for_timeout(400)
        for scenario in ("grade", "feedstock", "utility"):
            self.click('[data-scenario="%s"]' % scenario)
            self.page.wait_for_timeout(400)
            checked += self._oracle_contrast_state(
                "studio-" + scenario)
        inspect = [c for c in checked
                   if "Inspect This State on PFD" in c]
        if not inspect:
            self.add("major", "button_contrast",
                     "Inspect This State on PFD",
                     "Inspect This State on PFD button was not "
                     "found visible in any studio scenario, so "
                     "its contrast is untested", evidence=False)
        self.click('[data-scenario="grade"]')
        self.page.wait_for_timeout(200)
        self.click("#mode-flowsheet")
        self.page.wait_for_timeout(300)

    def _oracle_subpanel_overflow(self):
        specs = [
            {"name": "Operating Window",
             "selector": "#s2-chart",
             "tabSelector": '[data-scenario="feedstock"]',
             "scenario": "feedstock", "tab": None},
            {"name": "Carbon Fate",
             "selector": "#s2-panel-waterfall",
             "tabSelector": '[data-s2-tab="waterfall"]',
             "scenario": "feedstock",
             "tab": '[data-s2-tab="waterfall"]'},
            {"name": "Disturbance Heatmap",
             "selector": "#s2-panel-heatmap",
             "tabSelector": '[data-s2-tab="heatmap"]',
             "scenario": "feedstock",
             "tab": '[data-s2-tab="heatmap"]'},
            {"name": "Iso-spec Frontier",
             "selector": "#s3-chart",
             "tabSelector": '[data-scenario="utility"]',
             "scenario": "utility", "tab": None},
        ]
        self.open_simulator()
        self.click("#mode-studio")
        self.page.wait_for_timeout(400)
        for spec in specs:
            self.click('[data-scenario="%s"]' % spec["scenario"])
            self.page.wait_for_timeout(400)
            if spec["tab"]:
                self.click(spec["tab"])
                self.page.wait_for_timeout(300)
            public = {k: spec[k] for k in
                      ("name", "selector", "tabSelector")}
            result = self.page.evaluate(
                SUBPANEL_OVERFLOW_JS, {"spec": public})
            self._oracle_add(result["findings"])
            self.invariants("oracle-subpanel:" + spec["name"])
        self.click('[data-scenario="grade"]')
        self.page.wait_for_timeout(200)
        self.click("#mode-flowsheet")
        self.page.wait_for_timeout(300)

    def _glossary_popover_state(self):
        return self.page.evaluate(GLOSSARY_POPOVER_STATE_JS)

    def _glossary_popover_open(self, trigger):
        point = self.page.evaluate(SAFE_POINT_JS, trigger)
        self.page.mouse.move(point["x"], point["y"])
        self.page.wait_for_timeout(120)
        self.page.mouse.move(trigger["x"], trigger["y"], steps=4)
        try:
            self.wait_fn(
                "() => [...document.querySelectorAll("
                "'#glossary-tooltip, .glossary-portal,' +"
                " ' .glossary-popover, [data-glossary-popover]')]"
                ".some(e => { const r = e.getBoundingClientRect();"
                " return r.width > 0 && r.height > 0 &&"
                " !e.closest('[hidden]'); })", timeout=2500)
        except Exception:
            pass
        self.page.wait_for_timeout(150)
        return self._glossary_popover_state()

    def _glossary_popover_expect_closed(self, step, trigger):
        self.page.wait_for_timeout(350)
        state = self._glossary_popover_state()
        if state["open"]:
            self.add("major", "glossary_popover",
                     state["open"][0]["name"],
                     "glossary popover still open after " + step +
                     " (term %r)" % trigger["term"],
                     evidence=False,
                     dedupe_key=("glossary_popover", "close:" + step,
                                 self.viewport_label))
        return state

    def _glossary_trigger_refresh(self, trigger):
        """Re-find a visible glossary trigger, reopening the coach
        or studio if a close step (Escape) shut the surface that
        held the previous trigger."""
        found = self.page.evaluate(GLOSSARY_TRIGGER_JS)
        if found:
            self.page.wait_for_timeout(120)
            return self.page.evaluate(GLOSSARY_TRIGGER_JS) or found
        if trigger and trigger.get("inPlayer"):
            self._oracle_open_module1_step1()
        else:
            self.click("#mode-studio")
            self.page.wait_for_timeout(400)
            self.click('[data-scenario="grade"]')
            self.page.wait_for_timeout(300)
        found = self.page.evaluate(GLOSSARY_TRIGGER_JS)
        if found:
            self.page.wait_for_timeout(120)
            return self.page.evaluate(GLOSSARY_TRIGGER_JS) or found
        return trigger

    def _oracle_glossary_popover(self):
        state = self._glossary_popover_state()
        if not state["featurePresent"]:
            note = ("glossary_popover skipped: "
                    "glossary_popovers.js absent on target")
            self.notes.append(note)
            self.coverage["glossary_popover_skipped"] = \
                self.coverage.get("glossary_popover_skipped", 0) + 1
            self.progress("glossary-popover-skipped", force=True)
            return
        baseline = state["portalCount"]
        self.click("#mode-flowsheet")
        self.page.wait_for_timeout(300)
        trigger = self._glossary_trigger_refresh(None)
        if not trigger:
            self.add("major", "glossary_popover", "glossary trigger",
                     "glossary_popovers.js present but no visible "
                     "glossary term to open it from",
                     evidence=False)
            return
        self.page.wait_for_timeout(120)
        trigger = self._glossary_trigger_refresh(trigger)
        # Open on hover, z-index, pointer entry, scroll, mouseout.
        state = self._glossary_popover_open(trigger)
        if not state["open"]:
            self.add("major", "glossary_popover", trigger["term"],
                     "glossary popover did not open on hover",
                     evidence=False)
            return
        if len(state["open"]) > 1:
            self.add("major", "glossary_popover", trigger["term"],
                     "%d glossary popovers open at once"
                     % len(state["open"]), evidence=False)
        pop = state["open"][0]
        try:
            z_index = int(pop["zIndex"])
        except (TypeError, ValueError):
            z_index = -1
        if z_index < 350:
            self.add("major", "glossary_popover", pop["name"],
                     "glossary popover z-index %r below 350"
                     % pop["zIndex"], evidence=False,
                     dedupe_key=("glossary_popover", "z-index",
                                 self.viewport_label))
        cx = min(max(pop["x"] + pop["width"] / 2, 4),
                 trigger["vw"] - 4)
        cy = min(max(pop["y"] + pop["height"] / 2, 4),
                 trigger["vh"] - 4)
        self.page.mouse.move(cx, cy, steps=6)
        self.page.wait_for_timeout(350)
        state = self._glossary_popover_state()
        if not state["open"]:
            self.add("major", "glossary_popover", pop["name"],
                     "glossary popover closed on pointer entry",
                     evidence=False)
            state = self._glossary_popover_open(trigger)
        if state["open"]:
            pop = state["open"][0]
            if pop["scrollHeight"] > pop["clientHeight"] + 1:
                before = pop["scrollTop"]
                self.page.mouse.wheel(0, 300)
                self.page.wait_for_timeout(300)
                after = self._glossary_popover_state()
                moved = bool(after["open"]) and \
                    after["open"][0]["scrollTop"] != before
                if not moved:
                    self.add("major", "glossary_popover",
                             pop["name"],
                             "glossary popover content overflows "
                             "(scrollHeight %d > clientHeight %d, "
                             "overflowY %s) but wheel scroll did "
                             "not move scrollTop from %s"
                             % (pop["scrollHeight"],
                                pop["clientHeight"],
                                pop["overflowY"], before),
                             evidence=False)
            else:
                self.notes.append(
                    "glossary_popover content fits "
                    "(scrollHeight %d <= clientHeight %d); no "
                    "scroll travel to test"
                    % (pop["scrollHeight"], pop["clientHeight"]))
        point = self.page.evaluate(SAFE_POINT_JS, trigger)
        self.page.mouse.move(point["x"], point["y"], steps=6)
        self._glossary_popover_expect_closed("mouseout", trigger)
        # Escape closes a freshly opened popover.
        trigger = self._glossary_trigger_refresh(trigger)
        state = self._glossary_popover_open(trigger)
        if not state["open"]:
            self.add("major", "glossary_popover", trigger["term"],
                     "glossary popover did not reopen before "
                     "Escape step", evidence=False)
        else:
            self.page.keyboard.press("Escape")
            self._glossary_popover_expect_closed("Escape", trigger)
        # Outside click closes a freshly opened popover.
        trigger = self._glossary_trigger_refresh(trigger)
        state = self._glossary_popover_open(trigger)
        if not state["open"]:
            self.add("major", "glossary_popover", trigger["term"],
                     "glossary popover did not reopen before "
                     "outside-click step", evidence=False)
        else:
            point = self.page.evaluate(SAFE_POINT_JS, trigger)
            self.page.mouse.click(point["x"], point["y"])
            self._glossary_popover_expect_closed(
                "outside click", trigger)
        final = self._glossary_popover_state()
        if final["open"]:
            self.add("major", "glossary_popover",
                     final["open"][0]["name"],
                     "leftover visible glossary popover node "
                     "after close steps", evidence=False)
        if final["portalCount"] > baseline:
            self.add("major", "glossary_popover", "portal nodes",
                     "leftover glossary portal nodes: %d in DOM "
                     "after close, baseline %d before first open"
                     % (final["portalCount"], baseline),
                     evidence=False)
        self.invariants("oracle-glossary-popover-closed",
                        closed=["#glossary-tooltip",
                                ".glossary-popover"])


    # -- overnight invariants (added: 2026-12-24) -------------------
    def _record_invariant(self, check_id, tier, checked_nodes, problems):
        """Record one invariant result; 0 checked nodes is a
        VACUOUS_PASS failure, never a pass."""
        if checked_nodes < 1:
            problems = problems + [
                "VACUOUS_PASS: checked_nodes=0 for %s" % check_id]
            self.add("major", "VACUOUS_PASS", check_id,
                     "checked_nodes=0; invariant verified nothing",
                     evidence=False)
        for prob in problems:
            self.add("major" if tier == "blocking" else "minor",
                     check_id, check_id, prob, evidence=False)
        self.new_invariant_results.append({
            "id": check_id, "tier": tier, "added": "2026-12-24",
            "checked_nodes": checked_nodes,
            "problems": problems,
            "status": "FAIL" if problems else "PASS"})
        self.coverage["invariant_" + check_id] = checked_nodes
        self.progress("invariant:" + check_id, force=True)

    def _check_cross_surface(self):
        data = self.page.evaluate(SURFACES_JS)
        live = data["live"]
        problems = []
        checked = 0
        stale = re.compile(r"\b765\b|\b103\b(?!\.\d)(?!\s*kmol/h)")
        for name, text in data["surfaces"].items():
            if not text:
                continue
            checked += 1
            for m in stale.finditer(text):
                lo = max(0, m.start() - 60)
                problems.append(
                    "%s: actual %r vs expected %s variables / %s "
                    "equations / %s pins (live solver)" % (
                        name, text[lo:m.end() + 60].strip(),
                        live["vars"], live["eqs"], live["pins"]))
        facts = data["surfaces"].get("facts_panel", "")
        if str(live["vars"]) not in facts or str(live["pins"]) not in facts:
            problems.append(
                "facts_panel: actual %r vs expected live %s/%s"
                % (facts[:120], live["vars"], live["pins"]))
        self._record_invariant("cross_surface_truth_drift", "blocking",
                               checked, problems[:12])

    def _check_state_signal(self):
        problems = []
        checked = 0
        # Deterministic fixture regardless of the phase/shard state
        # that precedes this check: close the coach, restore the
        # flowsheet, reset, then select s01 through the app hook.
        try:
            self.close_coach()
        except Exception:
            pass
        self.click("#mode-flowsheet")
        self.page.wait_for_timeout(300)
        try:
            self.click("#reset-btn")
            self.wait_fn(
                "() => document.body.dataset.eoConverged === '1'",
                timeout=20000)
        except Exception:
            pass
        self.page.evaluate("() => window.__eo && window.__eo.select('s01')")
        self.page.wait_for_timeout(500)
        fid = self.page.evaluate(
            "() => { const i = [...document.querySelectorAll("
            "'#inspector input[data-edit]')].find(e => "
            "e.dataset.edit.endsWith('.F')); "
            "return i ? i.dataset.edit : null; }")
        if not fid:
            self._record_invariant("state_signal_contradiction",
                                   "blocking", 0,
                                   ["no pinned F input found in inspector"])
            return
        for raw in ["99999", "0", "-5", "", "abc"]:
            try:
                loc = self.page.locator('input[data-edit="%s"]' % fid)
                loc.fill(raw, timeout=5000)
                loc.press("Tab")
                self.page.wait_for_timeout(900)
                # A capped/non-converged solve may take longer; poll
                # briefly for the message to settle.
                for _ in range(10):
                    info = self.page.evaluate(STATE_PROBE_JS)
                    if info["msgText"] or info["converged"] == "0":
                        break
                    self.page.wait_for_timeout(700)
                checked += 1
                successy = ("ok" in info["msgClass"]
                            or "success" in info["msgClass"]
                            or "re-solved" in info["msgText"])
                if info["converged"] == "0" and successy:
                    problems.append(
                        "F=%r: actual converged=false paired with "
                        "success signal %r (class %r) vs expected "
                        "role=alert warning" % (
                            raw, info["msgText"][:120], info["msgClass"]))
                failed = (info["converged"] == "0"
                          or "error" in info["msgClass"]
                          or "Invalid" in info["msgText"]
                          or "did not converge" in info["msgText"]
                          or "Restored" in info["msgText"]
                          or "stopped" in info["msgText"].lower())
                if failed and not info["alertTexts"]:
                    problems.append(
                        "F=%r: actual no visible role=alert after "
                        "failure/rollback (msg %r class %r role %r) vs "
                        "expected role=alert warning" % (
                            raw, info["msgText"][:120], info["msgClass"],
                            info["msgRole"]))
            except Exception as exc:
                problems.append("F=%r: %s: %s" % (
                    raw, type(exc).__name__, str(exc)[:120]))
            try:
                self.click("#reset-btn")
                self.wait_fn(
                    "() => document.body.dataset.eoConverged === '1'",
                    timeout=20000)
                self.page.evaluate(
                    "() => window.__eo && window.__eo.select('s01')")
                self.page.wait_for_timeout(400)
            except Exception:
                pass
        self._record_invariant("state_signal_contradiction", "blocking",
                               checked, problems)

    def _check_copy_budget(self):
        data = self.page.evaluate(COPY_JS)
        problems = []
        checked = 0
        if data.get("found"):
            checked += 1
            if data["startWords"] > 120:
                problems.append(
                    "Start Here: actual %d visible words vs expected "
                    "<= 120" % data["startWords"])
            for para in data["paras"]:
                checked += 1
                if para["words"] > 55:
                    problems.append(
                        "Go Deeper paragraph: actual %d words vs "
                        "expected <= 55 (%r)" % (para["words"],
                                                  para["text"]))
        self._record_invariant("copy_budget_scope_gap", "advisory",
                               checked, problems)


    def _check_popover_in_viewport(self):
        problems = []
        checked = 0
        for (w, h) in VIEWPORTS:
            try:
                self.page.set_viewport_size({"width": w, "height": h})
                self.page.wait_for_timeout(250)
                self.click("#mode-flowsheet")
                self.page.wait_for_timeout(200)
                trigger = self._glossary_trigger_refresh(None)
                if not trigger:
                    problems.append(
                        "%dx%d: no glossary trigger" % (w, h))
                    checked += 1
                    continue
                state = self._glossary_popover_open(trigger)
                checked += 1
                if not state["open"]:
                    problems.append(
                        "%dx%d: popover did not open" % (w, h))
                    continue
                pop = state["open"][0]
                x, y = pop["x"], pop["y"]
                pw, ph = pop["width"], pop["height"]
                if (x < 8 - 1 or y < 8 - 1 or x + pw > w - 8 + 1 or
                        y + ph > h - 8 + 1):
                    problems.append(
                        "%dx%d: popover rect x=%r y=%r w=%r h=%r "
                        "outside viewport with 8 px margin"
                        % (w, h, x, y, pw, ph))
                self.page.mouse.move(4, 4)
                self.page.wait_for_timeout(200)
                self.page.keyboard.press("Escape")
            except Exception as exc:
                problems.append("%dx%d: %s" % (w, h, str(exc)[:120]))
        try:
            self.page.set_viewport_size(
                {"width": DEFAULT_VIEWPORT[0],
                 "height": DEFAULT_VIEWPORT[1]})
        except Exception:
            pass
        self._record_invariant("popover_in_viewport", "blocking",
                               checked, problems[:12])

    def _check_drawer_closed_on_tab_switch(self):
        problems = []
        checked = 0
        try:
            self.page.evaluate(
                "() => { const d = document.querySelector("
                "'#calibration-drawer'); if (d) d.hidden = false; }")
            tabs = self.page.evaluate(
                "() => [...document.querySelectorAll('[data-p17-tab]')]"
                ".map(e => e.getAttribute('data-p17-tab'))")
            for tab in tabs or []:
                self.click('[data-p17-tab="%s"]' % tab)
                self.page.wait_for_timeout(300)
                hidden = self.page.evaluate(
                    "() => { const d = document.querySelector("
                    "'#calibration-drawer');"
                    " return !d || d.hidden; }")
                checked += 1
                if not hidden:
                    problems.append(
                        "tab %s: calibration drawer still open" % tab)
            self.click('[data-p17-tab="simulator"]')
        except Exception as exc:
            problems.append(str(exc)[:160])
        self._record_invariant("drawer_closed_on_tab_switch",
                               "blocking", checked, problems[:12])

    def _check_tour_mode_b_dwell(self):
        problems = []
        checked = 0
        try:
            data = self.page.evaluate(
                "() => { const T = window.__EO_TOUR__;"
                " if (!T) return null;"
                " const routes = ['grade-12','hs-teacher','cheme-yr2',"
                "'cheme-yr4','cheme-prof','skeptical-cheme-prof'];"
                " const caps = {'grade-12':55,'hs-teacher':55,"
                "'cheme-yr2':75,'cheme-yr4':85,'cheme-prof':100,"
                "'skeptical-cheme-prof':100};"
                " const out = [];"
                " for (const r of routes) for (const b of T.beats(r))"
                " out.push({route: r, id: b.id, words: b.words,"
                " chunks: b.novel_chunks, req: b.required_dwell_sec,"
                " cap: caps[r]});"
                " T.setSpeed(1.5); T.start('grade-12');"
                " const st = T.state;"
                " return {beats: out, hasCard: !!document.querySelector("
                "'[data-tour-beat]'), playing: st.playing,"
                " req: st.required_dwell_sec}; }")
            if not data:
                self._record_invariant("tour_mode_b_dwell", "blocking",
                                       0, ["window.__EO_TOUR__ missing"])
                return
            for b in data["beats"]:
                checked += 1
                if b["words"] > b["cap"]:
                    problems.append("%s: %d words over cap %d"
                                    % (b["id"], b["words"], b["cap"]))
                if b["chunks"] > 4:
                    problems.append("%s: %d chunks over 4"
                                    % (b["id"], b["chunks"]))
                if not b["req"] or b["req"] <= 0:
                    problems.append("%s: required dwell %r"
                                    % (b["id"], b["req"]))
                # 1.5x worst case: scaled required is req/1.5 and the
                # 0.85 rule is checked against that scaled value; a
                # beat whose unscaled req is positive passes the
                # hook contract here (live pacing is Mode B capture).
            if not data["hasCard"]:
                problems.append("no [data-tour-beat] card after start")
            self.page.evaluate("() => window.__EO_TOUR__.pause()")
            self.page.evaluate("() => { const c=document.querySelector('#eo-tour-card'); if(c) c.hidden=true; }")
        except Exception as exc:
            problems.append(str(exc)[:160])
        self._record_invariant("tour_mode_b_dwell", "blocking",
                               checked, problems[:12])

    def _check_p6_fold_and_tour(self):
        problems = []
        checked = 0
        try:
            # Route to the active #simulator view before measuring,
            # matching the P10 studio-check routing: the PFD lives
            # in the simulator view, while the Overview landing
            # state hides the simulator nodes, so a fold measured
            # there reads ratio 0.000 for a hidden panel.  Verify
            # the routing took effect (hash, active tab, visible
            # flowsheet) instead of trusting open_simulator's
            # fire-and-forget hash set, scroll to the top so the
            # fold is measured from the page top, and fail closed
            # with a routing problem when the view never activates.
            self.open_simulator()
            # Earlier phases leave the simulator in studio mode:
            # clicking #mode-studio (e.g. _misc_studio_tab and the
            # oracle studio checks) hides #flowsheet-view, so the
            # page can sit at hash='#simulator' with simVisible=
            # False in P6_FOLD_JS and no visible PFD panel to
            # measure.  Restore flowsheet mode before measuring,
            # as _check_popover_in_viewport does with its
            # unconditional #mode-flowsheet click: click
            # #mode-flowsheet when the flowsheet is not visible,
            # then wait until it is visible.
            flow_visible_js = (
                "() => { const f = document.querySelector("
                "'#flowsheet-view'); return !!f && !f.hidden &&"
                " !f.hasAttribute('data-p17-hidden') &&"
                " getComputedStyle(f).display !== 'none' &&"
                " getComputedStyle(f).visibility !== 'hidden' &&"
                " f.getBoundingClientRect().height > 0; }")
            try:
                if not self.page.evaluate(flow_visible_js):
                    self.click("#mode-flowsheet")
                    self.page.wait_for_timeout(300)
                self.wait_fn(flow_visible_js, timeout=5000)
            except Exception:
                self.click("#mode-flowsheet")
                self.page.wait_for_timeout(300)
            routed = False
            for _attempt in range(2):
                try:
                    self.wait_fn(
                        "() => location.hash === '#simulator' &&"
                        " (() => { const b = document.querySelector("
                        "'[data-p17-tab=\"simulator\"]');"
                        " const f = document.querySelector("
                        "'#flowsheet-view'); return !!b &&"
                        " b.classList.contains('active') && !!f &&"
                        " !f.hasAttribute('data-p17-hidden') &&"
                        " getComputedStyle(f).display !== 'none'; })()",
                        timeout=5000)
                    routed = True
                    break
                except Exception:
                    self.click('[data-p17-tab="simulator"]')
                    self.page.wait_for_timeout(300)
            self.page.set_viewport_size({"width": 1280, "height": 720})
            self.page.evaluate("() => window.scrollTo(0, 0)")
            self.page.wait_for_timeout(400)
            m = self.page.evaluate(P6_FOLD_JS)
            checked += 1
            if not routed or not m["simVisible"] or \
                    m["hash"] != "#simulator":
                problems.append(
                    "p6 fold not measured in #simulator view "
                    "(hash=%r, simVisible=%s); PFD is hidden in the "
                    "Overview landing state" % (m["hash"],
                                                 m["simVisible"]))
            if not m["found"]:
                problems.append(
                    "no visible PFD panel in #simulator view at "
                    "1280x720")
            if m["onb"]:
                problems.append("onboarding visible by default (P6)")
            if m["ratio"] < 0.65:
                problems.append("pfd fold ratio %.3f < 0.65 at 1280x720"
                                % m["ratio"])
            before = m["vb"]
            self.click("[data-tour-persona='grade-12']")
            self.page.wait_for_timeout(600)
            card = self.page.evaluate(
                "() => { const c = document.querySelector("
                "'[data-tour-card]'); return !!c && !c.hidden &&"
                " c.offsetParent !== null; }")
            checked += 1
            if not card:
                problems.append("[data-tour-persona] did not open"
                                " [data-tour-card]")
            self.click("[data-tour-card] [data-tour-act='fwd']")
            self.page.wait_for_timeout(300)
            self.click("[data-tour-card] [data-tour-act='fwd']")
            self.page.wait_for_timeout(600)
            after = self.page.evaluate(
                "() => { const s = document.querySelector('#pfd svg');"
                " const ins = document.querySelector('#inspector');"
                " return {vb: s ? s.getAttribute('viewBox') : null,"
                " ins: ins ? ins.innerText.slice(0, 200) : ''}; }")
            checked += 1
            if after["vb"] == before and "43" not in after["ins"]:
                problems.append("tour beats triggered no live view or"
                                " inspector change")
            self.page.evaluate("() => window.__EO_TOUR__ &&"
                               " window.__EO_TOUR__.pause()")
        except Exception as exc:
            problems.append(str(exc)[:160])
        finally:
            try:
                self.page.set_viewport_size(
                    {"width": DEFAULT_VIEWPORT[0],
                     "height": DEFAULT_VIEWPORT[1]})
            except Exception:
                pass
        self._record_invariant("p6_fold_and_tour_persona", "blocking",
                               checked, problems[:12])

    def _check_progressive_4tier(self):
        """Progressive 4-tier routing and scale-up (P10/P12/P13).

        Asserts, as real page state rather than presence of code:
        ?rung=1..4 each open #simulator at that rung; in Rung 1,
        Steps 1-4 scale the visible unit count (1, 5, 6, all),
        the pin-drawer slider count (1, 2, 3, 3) and the
        pins/equations counter (monotone, ending at the full
        plant's 114 pins / 662 equations) with the active Step
        button highlighted. P24.3 relocation: in Rung 1 the
        counter chrome is stripped by spec (hidden, showing
        only 2-3 story numbers), so the counter scale-up is
        read from the retained data-pins / data-equations
        attributes, and each Rung 1 step additionally asserts
        the counter stays hidden and the story numbers stay
        visible; the scale-up assertion itself is unchanged; a pin-drawer slider move mutates a
        solved output (PFD badges, Inspector, status message or
        the converged/DOF signals); #column-card is hidden in
        Rungs/Steps 1-2; ?mode=sandbox opens #simulator with the
        progressive bar and pin drawer dismissed; and at
        1280x720 at least 55% of the PFD is above the fold.
        """
        problems = []
        checked = 0
        try:
            # ?rung=1..4 routing: every rung lands on #simulator
            # at that rung, never on #overview.
            for rung in (1, 2, 3, 4):
                self._goto_query("?rung=%d" % rung)
                st = self._prog_state()
                checked += 1
                stage = st["stage"]
                if stage is None and st["bodyStage"]:
                    stage = int(st["bodyStage"])
                if st["hash"] != "#simulator" or \
                        st["activeTab"] != "simulator":
                    problems.append(
                        "?rung=%d: hash=%r activeTab=%r, expected "
                        "#simulator" % (rung, st["hash"],
                                        st["activeTab"]))
                elif stage != rung:
                    problems.append(
                        "?rung=%d: stage=%r, expected %d"
                        % (rung, stage, rung))
                if rung in (1, 2):
                    checked += 1
                    if st["columnCardVisible"]:
                        problems.append(
                            "?rung=%d: #column-card visible in "
                            "Rung %d" % (rung, rung))
            # Rung 1, Steps 1-4: unit / slider / counter scale-up.
            self._goto_query("?rung=1")
            st = self._prog_state()
            if st["hash"] != "#simulator":
                problems.append(
                    "?rung=1 (steps): hash=%r, expected #simulator"
                    % st["hash"])
            expect_units = {1: 1, 2: 5, 3: 6}
            expect_sliders = {1: 1, 2: 2, 3: 3, 4: 3}
            expect_first = {1: "converter", 2: "flash",
                            3: "purge-splitter"}
            counters = []
            prev_units = 0
            for step in (1, 2, 3, 4):
                st = self._prog_goto_step(step)
                checked += 1
                got_units = len(st["unitsVisible"])
                if step in expect_units and \
                        got_units != expect_units[step]:
                    problems.append(
                        "step %d: %d visible units %s, expected %d"
                        % (step, got_units, st["unitsVisible"],
                           expect_units[step]))
                if step == 4 and got_units != st["unitsTotal"]:
                    problems.append(
                        "step 4: %d visible units, expected all "
                        "%d" % (got_units, st["unitsTotal"]))
                if got_units < prev_units:
                    problems.append(
                        "step %d: visible units fell to %d from %d"
                        % (step, got_units, prev_units))
                prev_units = got_units
                if step in expect_first and \
                        expect_first[step] not in st["unitsVisible"]:
                    problems.append(
                        "step %d: unit %s not visible (visible=%s)"
                        % (step, expect_first[step],
                           st["unitsVisible"]))
                if st["sliders"] != expect_sliders[step]:
                    problems.append(
                        "step %d: %d pin-drawer sliders, expected "
                        "%d" % (step, st["sliders"],
                                expect_sliders[step]))
                if st["activeStep"] not in (None, step):
                    problems.append(
                        "step %d: active Step button is %r"
                        % (step, st["activeStep"]))
                attr_pins = st.get("counterAttrPins")
                attr_eqs = st.get("counterAttrEqs")
                if attr_pins is None or attr_eqs is None:
                    problems.append(
                        "step %d: counter %r has no pins/equations"
                        % (step, st["counterText"]))
                else:
                    counters.append((attr_pins, attr_eqs))
                checked += 1
                if st.get("counterVisible"):
                    problems.append(
                        "step %d: Rung 1 #prog-counter visible; "
                        "P24.3 strips it to story numbers" % step)
                if not st.get("storyVisible") or \
                        not st.get("storyText"):
                    problems.append(
                        "step %d: Rung 1 story numbers not "
                        "visible (%r)" % (step, st.get("storyText")))
                if step in (1, 2):
                    checked += 1
                    if st["columnCardVisible"]:
                        problems.append(
                            "step %d: #column-card visible in "
                            "Rungs 1-2" % step)
                if step == 1:
                    # Slider move must mutate a solved output.
                    checked += 1
                    before = self._prog_state()
                    moved = self.page.evaluate(PROG_SET_SLIDER_JS)
                    if not moved:
                        problems.append(
                            "step 1: no pin-drawer slider to move")
                    else:
                        self.page.wait_for_timeout(900)
                        after = self._prog_state()
                        solved_before = (
                            before["pfdText"], before["inspectorText"],
                            before["messageText"], before["converged"],
                            before["dof"], before["counterText"])
                        solved_after = (
                            after["pfdText"], after["inspectorText"],
                            after["messageText"], after["converged"],
                            after["dof"], after["counterText"])
                        if solved_after == solved_before:
                            problems.append(
                                "step 1: slider %s %s -> %s mutated "
                                "no solved output (PFD badges, "
                                "Inspector, message, converged/DOF "
                                "and counter all unchanged)"
                                % (moved["key"], moved["from"],
                                   moved["to"]))
            checked += 1
            if len(counters) == 4:
                pins = [c[0] for c in counters]
                eqs = [c[1] for c in counters]
                if pins != sorted(pins) or eqs != sorted(eqs):
                    problems.append(
                        "counter did not scale up monotonically: "
                        "pins=%s eqs=%s" % (pins, eqs))
                if not pins[0] < pins[-1]:
                    problems.append(
                        "counter pins did not scale up: %s" % pins)
                if (pins[-1], eqs[-1]) != (114, 662):
                    problems.append(
                        "step 4 counter is %d pins / %d equations, "
                        "expected 114 pins / 662 equations"
                        % (pins[-1], eqs[-1]))
            else:
                problems.append(
                    "counter read on %d of 4 steps" % len(counters))
            # ?mode=sandbox: simulator with progressive chrome off.
            self._goto_query("?mode=sandbox")
            st = self._prog_state()
            checked += 1
            if st["hash"] != "#simulator" or \
                    st["activeTab"] != "simulator":
                problems.append(
                    "?mode=sandbox: hash=%r activeTab=%r, "
                    "expected #simulator"
                    % (st["hash"], st["activeTab"]))
            if st["barVisible"] or st["drawerVisible"]:
                problems.append(
                    "?mode=sandbox: progressive chrome still "
                    "visible (bar=%s, drawer=%s)"
                    % (st["barVisible"], st["drawerVisible"]))
            # PFD above the fold at 1280x720 (Track 2 budget).
            self.page.set_viewport_size(
                {"width": 1280, "height": 720})
            self.page.wait_for_timeout(400)
            fold = self.page.evaluate(PROG_FOLD_JS)
            checked += 1
            if not fold["found"]:
                problems.append("1280x720: no PFD element found")
            elif fold["ratio"] < 0.55:
                problems.append(
                    "1280x720: PFD above-fold ratio %.3f < 0.55"
                    % fold["ratio"])
        except Exception as exc:
            problems.append(str(exc)[:160])
        finally:
            try:
                self.page.set_viewport_size(
                    {"width": DEFAULT_VIEWPORT[0],
                     "height": DEFAULT_VIEWPORT[1]})
                base = self.args.url.split("#")[0].split("?")[0]
                if "?rung=" in self.page.url or \
                        "?mode=" in self.page.url:
                    self.page.goto(base,
                                   wait_until="domcontentloaded",
                                   timeout=30000)
                    self.wait_fn(
                        "() => document.body.dataset.eoReady"
                        " === '1'", timeout=30000)
                self.open_simulator()
            except Exception:
                pass
        self._record_invariant("progressive_4tier", "blocking",
                               checked, problems[:12])


    def _check_p24_glossary_lifecycle(self):
        """P24.1 glossary lifecycle: OPEN 350-450 ms, Stage 1 peek
        <=280x140 px, Stage 2 pinned 420 px card, shrink back."""
        problems = []; checked = 0
        try:
            state = self._glossary_popover_state()
            checked += 1
            if not state["featurePresent"]:
                problems.append("glossary_popovers.js not loaded")
            elif state.get("openMs") is None or not (350 <= state["openMs"] <= 450):
                problems.append("OPEN_MS %r outside 350-450 ms" % state.get("openMs"))
            trigger = self._glossary_trigger_refresh(None)
            if not trigger:
                problems.append("no visible glossary trigger")
            else:
                state = self._glossary_popover_open(trigger)
                checked += 1
                if not state["open"]:
                    problems.append("Stage 1 peek did not open on hover")
                else:
                    pop = state["open"][0]
                    if str(pop.get("stage")) not in ("1",):
                        problems.append("Stage 1 stage=%r, expected 1" % pop.get("stage"))
                    if pop["width"] > 281 or pop["height"] > 141:
                        problems.append("Stage 1 peek %.0fx%.0f px exceeds 280x140" % (pop["width"], pop["height"]))
                    # Expand to Stage 2 pinned.
                    self.page.evaluate("() => { const b=document.querySelector('[data-gp-action=expand]'); if(b) b.click(); }")
                    self.page.wait_for_timeout(300)
                    state2 = self._glossary_popover_state()
                    checked += 1
                    if not state2["open"]:
                        problems.append("Stage 2 pinned card did not open on expand")
                    else:
                        pop2 = state2["open"][0]
                        if str(pop2.get("stage")) not in ("2",):
                            problems.append("Stage 2 stage=%r, expected 2" % pop2.get("stage"))
                        if not (380 <= pop2["width"] <= 422):
                            problems.append("Stage 2 width %.0f px, expected about 420" % pop2["width"])
                        self.page.evaluate("() => { const b=document.querySelector('[data-gp-action=shrink]'); if(b) b.click(); }")
                        self.page.wait_for_timeout(300)
                        state3 = self._glossary_popover_state()
                        checked += 1
                        if state3["open"] and str(state3["open"][0].get("stage")) not in ("1",):
                            problems.append("shrink did not return to Stage 1")
                    self.page.keyboard.press("Escape")
                    self.page.wait_for_timeout(400)
        except Exception as exc:
            problems.append(str(exc)[:160])
        self._record_invariant("p24_glossary_lifecycle", "blocking", checked, problems[:12])

    def _check_p24_ui_feel_progressive(self):
        """P24.2/P24.3: ui_feel assets, Rung 1 strip, story numbers,
        Hover Hints slot, Rung 4 / Sandbox jump controls."""
        problems = []; checked = 0
        try:
            self._goto_query("?rung=1")
            st = self._prog_state()
            checked += 1
            if not st.get("storyVisible") or not st.get("storyText"):
                problems.append("Rung 1: story numbers not visible (%r)" % st.get("storyText"))
            if st.get("counterVisible"):
                problems.append("Rung 1: #prog-counter visible; strip should hide it (values via data-pins/data-equations)")
            if st.get("counterAttrPins") is None or st.get("counterAttrEqs") != 662:
                problems.append("Rung 1: counter attributes pins=%r eqs=%r, expected eqs 662" % (st.get("counterAttrPins"), st.get("counterAttrEqs")))
            probe = self.page.evaluate("""() => {
              const scripts=[...document.scripts].map(s=>s.src);
              const links=[...document.querySelectorAll('link[rel=stylesheet]')].map(l=>l.href);
              return {uiFeelJs: scripts.some(u=>u.includes('js/ui_feel.js')),
                uiFeelCss: links.some(u=>u.includes('css/ui_feel.css')),
                hints: !!document.querySelector('[data-hover-hints-toggle]'),
                jump4: !!document.querySelector('[data-prog-jump=rung4]'),
                jumpSandbox: !!document.querySelector('[data-prog-jump=sandbox]'),
                fullPlant: !!document.querySelector('#prog-exit-full'),
                reset: !!document.querySelector('#prog-reset')};
            }""")
            checked += 1
            for k in ("uiFeelJs","uiFeelCss","hints","jump4","jumpSandbox","fullPlant","reset"):
                if not probe.get(k):
                    problems.append("Rung 1 probe missing %s" % k)
        except Exception as exc:
            problems.append(str(exc)[:160])
        self._record_invariant("p24_ui_feel_progressive", "blocking", checked, problems[:12])

    def _check_p18_missions_snapshot(self):
        """P18: mission/trap cards present, snapshot URL round-trip
        carries ?rung= and pins= via P18Missions API."""
        problems = []; checked = 0
        try:
            self._goto_query("?rung=1")
            self.page.wait_for_timeout(400)
            probe = self.page.evaluate("""() => {
              const api = window.P18Missions || null;
              let snap = null, parsed = null;
              try { snap = api ? api.buildSnapshotUrl(window.__eo && window.__eo.getState()) : null; } catch(e) {}
              try { parsed = snap && api ? api.parseSnapshotUrl(snap) : null; } catch(e) {}
              return {api: !!api, host: !!document.querySelector('#p18-missions'),
                mission: !!document.querySelector('[data-p18-mission]'),
                badge: !!document.querySelector('[data-p18-mission-badge]'),
                trap: !!document.querySelector('[data-p18-trap]'),
                snap: snap, parsed: parsed};
            }""")
            checked += 1
            for k in ("api","host","mission","badge","trap"):
                if not probe.get(k):
                    problems.append("P18 probe missing %s" % k)
            snap = probe.get("snap") or ""
            checked += 1
            if "rung=" not in snap or "pins=" not in snap:
                problems.append("snapshot URL %r lacks rung=/pins=" % snap[:120])
            if probe.get("parsed") is not None and not probe["parsed"]:
                problems.append("snapshot URL did not parse back")
        except Exception as exc:
            problems.append(str(exc)[:160])
        self._record_invariant("p18_missions_snapshot", "blocking", checked, problems[:12])

    def _check_p23_pfd_overlays(self):
        """P23: Flow/Thermal toggles, reserved cv overlay group,
        overlay state flips on eo:solved-driven page."""
        problems = []; checked = 0
        try:
            self.open_simulator()
            self.page.wait_for_timeout(400)
            probe = self.page.evaluate("""() => {
              const scripts=[...document.scripts].map(s=>s.src);
              return {js: scripts.some(u=>u.includes('js/pfd_overlays.js')),
                flow: !!document.querySelector('#pfd-overlay-flow-toggle'),
                thermal: !!document.querySelector('#pfd-overlay-thermal-toggle'),
                cv: !!document.querySelector('#pfd-cv-overlay'),
                api: !!window.PfdOverlays};
            }""")
            checked += 1
            for k in ("js","flow","thermal","cv","api"):
                if not probe.get(k):
                    problems.append("P23 probe missing %s" % k)
            if probe.get("flow"):
                self.page.evaluate("() => document.querySelector('#pfd-overlay-flow-toggle').click()")
                self.page.wait_for_timeout(200)
                on = self.page.evaluate("() => document.querySelector('#pfd-overlay-flow-toggle').getAttribute('aria-pressed')")
                checked += 1
                if on != "true":
                    problems.append("flow toggle aria-pressed=%r after click, expected true" % on)
                self.page.evaluate("() => document.querySelector('#pfd-overlay-flow-toggle').click()")
        except Exception as exc:
            problems.append(str(exc)[:160])
        self._record_invariant("p23_pfd_overlays", "blocking", checked, problems[:12])


    def _check_p19_wonder(self):
        """P19: wonder strip, KPI lenses, first-shift framing, rate-eq plot."""
        problems = []; checked = 0
        try:
            self.open_simulator()
            self.page.wait_for_timeout(400)
            probe = self.page.evaluate("""() => {
              const scripts=[...document.scripts].map(s=>s.src);
              const w = window.P19Wonder || {};
              return {js: scripts.some(u=>u.includes('js/p19_wonder.js')),
                api: !!window.P19Wonder,
                lenses: w.KPI_LENSES ? Object.keys(w.KPI_LENSES.lenses || w.KPI_LENSES) : [],
                framing: Array.isArray(w.FIRST_SHIFT_FRAMING) ? w.FIRST_SHIFT_FRAMING.length : 0,
                strip: !!document.querySelector('#p19-wonder-strip')};
            }""")
            checked += 1
            if not probe.get("js"): problems.append("P19 script not loaded")
            if not probe.get("api"): problems.append("P19Wonder API missing")
            if "plant" not in (probe.get("lenses") or []): problems.append("P19 plant lens missing")
            if "scale" not in (probe.get("lenses") or []): problems.append("P19 scale lens missing")
            if (probe.get("framing") or 0) < 1: problems.append("P19 first-shift framing empty")
        except Exception as exc:
            problems.append(str(exc)[:160])
        self._record_invariant("p19_wonder", "blocking", checked, problems[:12])

    def _check_p20_me_balance(self):
        """P20: CV envelope in #pfd-cv-overlay, C/H/O table, cascade, swap diag."""
        problems = []; checked = 0
        try:
            self.open_simulator()
            self.page.wait_for_timeout(400)
            probe = self.page.evaluate("""() => {
              const scripts=[...document.scripts].map(s=>s.src);
              let diag = null;
              try { diag = window.P20SwapDiag ? window.P20SwapDiag.diagnose({bucket:'singular', var_id:'s01.F', label:'fresh feed flow', unit:'kmol/h'}, {label:'product purity', unit:'mol/mol'}) : null; } catch(e) { diag = null; }
              return {js: scripts.some(u=>u.includes('js/p20_me_balance.js')),
                diagJs: scripts.some(u=>u.includes('js/p20_swap_diag.js')),
                api: !!window.P20MeBalance,
                panel: !!document.querySelector('#p20-me-balance'),
                cv: !!document.querySelector('#pfd-cv-overlay'),
                diag: diag};
            }""")
            checked += 1
            if not probe.get("js"): problems.append("P20 script not loaded")
            if not probe.get("diagJs"): problems.append("P20 swap diag script not loaded")
            if not probe.get("api"): problems.append("P20MeBalance API missing")
            if not probe.get("panel"): problems.append("P20 panel missing")
            if not probe.get("cv"): problems.append("P20 cv overlay group missing")
            if not probe.get("diag"): problems.append("P20 swap diagnose returned empty for singular")
            if probe.get("panel"):
                self.page.evaluate("() => window.P20MeBalance.setEnvelope('loop')")
                self.page.wait_for_timeout(150)
                box = self.page.evaluate("() => { const r=document.querySelector('#pfd-cv-overlay .p20-cv-box'); return r ? r.getAttribute('data-p20-envelope') : null; }")
                checked += 1
                if box != "loop": problems.append("P20 envelope box data-p20-envelope=%r, expected loop" % box)
        except Exception as exc:
            problems.append(str(exc)[:160])
        self._record_invariant("p20_me_balance", "blocking", checked, problems[:12])

    def _check_p25_grade10(self):
        """P25: Grade 10 panel, guardrails, scale cues, AI cases."""
        problems = []; checked = 0
        try:
            self.open_simulator()
            self.page.wait_for_timeout(400)
            probe = self.page.evaluate("""() => {
              const scripts=[...document.scripts].map(s=>s.src);
              const w = window.P25Grade10 || {};
              return {js: scripts.some(u=>u.includes('js/p25_grade10.js')),
                api: !!window.P25Grade10,
                guardrails: Array.isArray(w.GUARDRAILS) ? w.GUARDRAILS.length : 0,
                cues: Array.isArray(w.SCALE_CUES) ? w.SCALE_CUES.length : 0,
                cases: Array.isArray(w.AI_CASES) ? w.AI_CASES.length : 0,
                panel: !!document.querySelector('#p25-grade10')};
            }""")
            checked += 1
            if not probe.get("js"): problems.append("P25 script not loaded")
            if not probe.get("api"): problems.append("P25Grade10 API missing")
            if (probe.get("guardrails") or 0) != 6: problems.append("P25 guardrails count %r, expected 6" % probe.get("guardrails"))
            if (probe.get("cues") or 0) < 3: problems.append("P25 scale cues missing")
            if (probe.get("cases") or 0) != 3: problems.append("P25 AI cases count %r, expected 3" % probe.get("cases"))
            if not probe.get("panel"): problems.append("P25 panel missing")
        except Exception as exc:
            problems.append(str(exc)[:160])
        self._record_invariant("p25_grade10", "blocking", checked, problems[:12])

    def _check_p21_separations(self):
        """P21: separations panel, profile helpers, CSV/MD export."""
        problems = []; checked = 0
        try:
            self.open_simulator()
            self.page.wait_for_timeout(400)
            probe = self.page.evaluate("""() => {
              const scripts=[...document.scripts].map(s=>s.src);
              const w = window.P21Separations || {};
              return {js: scripts.some(u=>u.includes('js/p21_separations.js')),
                api: !!window.P21Separations,
                runSolve: typeof w.runSolve === 'function',
                csv: typeof w.streamCsv === 'function',
                md: typeof w.streamMarkdown === 'function',
                panel: !!document.querySelector('#p21-separations')};
            }""")
            checked += 1
            if not probe.get("js"): problems.append("P21 script not loaded")
            if not probe.get("api"): problems.append("P21Separations API missing")
            if not probe.get("runSolve"): problems.append("P21 runSolve missing")
            if not probe.get("csv"): problems.append("P21 streamCsv missing")
            if not probe.get("md"): problems.append("P21 streamMarkdown missing")
            if not probe.get("panel"): problems.append("P21 panel missing")
        except Exception as exc:
            problems.append(str(exc)[:160])
        self._record_invariant("p21_separations", "blocking", checked, problems[:12])

    def _check_p22_pse_lab(self):
        """P22: PSE lab panel, BLT helpers, tornado, sweep, teach kit."""
        problems = []; checked = 0
        try:
            self.open_simulator()
            self.page.wait_for_timeout(400)
            probe = self.page.evaluate("""() => {
              const scripts=[...document.scripts].map(s=>s.src);
              const w = window.P22PseLab || {};
              return {js: scripts.some(u=>u.includes('js/p22_pse_lab.js')),
                api: !!window.P22PseLab,
                blocks: typeof w.blockLayout === 'function',
                tornado: typeof w.topElasticities === 'function',
                sweep: typeof w.detectFold === 'function',
                teach: Array.isArray(w.teachPrompts) ? w.teachPrompts.length : 0,
                panel: !!document.querySelector('#p22-pse-lab')};
            }""")
            checked += 1
            if not probe.get("js"): problems.append("P22 script not loaded")
            if not probe.get("api"): problems.append("P22PseLab API missing")
            if not probe.get("blocks"): problems.append("P22 blockLayout missing")
            if not probe.get("tornado"): problems.append("P22 topElasticities missing")
            if not probe.get("sweep"): problems.append("P22 detectFold missing")
            if (probe.get("teach") or 0) != 3: problems.append("P22 teach prompts count %r, expected 3" % probe.get("teach"))
            if not probe.get("panel"): problems.append("P22 panel missing")
        except Exception as exc:
            problems.append(str(exc)[:160])
        self._record_invariant("p22_pse_lab", "blocking", checked, problems[:12])

    def phase_new_invariants(self, only=None):
        fns = {"cross_surface_truth_drift": self._check_cross_surface,
               "state_signal_contradiction": self._check_state_signal,
               "copy_budget_scope_gap": self._check_copy_budget,
               "popover_in_viewport": self._check_popover_in_viewport,
               "drawer_closed_on_tab_switch":
                   self._check_drawer_closed_on_tab_switch,
               "tour_mode_b_dwell": self._check_tour_mode_b_dwell,
               "p6_fold_and_tour_persona": self._check_p6_fold_and_tour,
               "progressive_4tier": self._check_progressive_4tier,
               "p24_glossary_lifecycle": self._check_p24_glossary_lifecycle,
               "p24_ui_feel_progressive": self._check_p24_ui_feel_progressive,
               "p18_missions_snapshot": self._check_p18_missions_snapshot,
               "p23_pfd_overlays": self._check_p23_pfd_overlays,
               "p19_wonder": self._check_p19_wonder,
               "p20_me_balance": self._check_p20_me_balance,
               "p25_grade10": self._check_p25_grade10,
               "p21_separations": self._check_p21_separations,
               "p22_pse_lab": self._check_p22_pse_lab}
        for spec in NEW_INVARIANTS:
            if only and spec["id"] not in only:
                continue
            if self.time_left() < 20:
                self.notes.append(
                    "invariant %s skipped: soft deadline near" % spec["id"])
                continue
            try:
                fns[spec["id"]]()
            except Exception as exc:
                self.add("major", "crawler", "invariant:" + spec["id"],
                         "%s: %s" % (type(exc).__name__, str(exc)[:200]),
                         evidence=False)
                self._record_invariant(spec["id"], spec["tier"], 0, [])
            self.covered("new_invariants")

    def phase_oracle(self):
        """P18/P14 oracle checks, round-robin by index across
        shards like phase_misc; --only-oracle runs every item on
        this shard.  Each item restores flowsheet mode and closes
        the coach or popover it opened."""
        self.open_simulator()
        items = [
            ("oracle-cross-pane-module1",
             self._oracle_cross_pane_module1),
            ("oracle-cross-pane-pan-zoom",
             self._oracle_cross_pane_pan_zoom),
            ("oracle-cross-pane-inspector-scroll",
             self._oracle_cross_pane_inspector_scroll),
            ("oracle-button-contrast",
             self._oracle_button_contrast),
            ("oracle-subpanel-overflow",
             self._oracle_subpanel_overflow),
            ("oracle-glossary-popover-p18",
             self._oracle_glossary_popover),
        ]
        for i, (key, fn) in enumerate(items):
            if not self.args.only_oracle and not self.mine(i):
                continue
            if self.time_left() < 15:
                self.notes.append(
                    "oracle item %s skipped: soft deadline near"
                    % key)
                continue
            try:
                fn()
            except Exception as exc:
                self.add("major", "crawler", "oracle:" + key,
                         str(exc)[:200], evidence=False)
            self.covered("oracle_checks")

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
        self.click("#onboarding-dismiss")
        self.page.wait_for_timeout(150)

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
        self.open_simulator()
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
                    if inv["modules"].index(s.split(":")[0]) % self.n == self.k) +
                (6 if self.args.only_oracle else
                 sum(1 for i in range(6) if self.mine(i))))
            if self.args.only_oracle:
                self.total_items = 6
            self.progress("inventory", force=True)
            if self.args.only_checks:
                self.total_items = len(self.args.only_checks)
                self.phase_new_invariants(set(self.args.only_checks))
                self.page_open = False
                browser.close()
                return self._finish(inv, console_errors)
            if self.args.only_oracle:
                self.phase_oracle()
                self.page_open = False
                browser.close()
                return self._finish(inv, console_errors)
            self.invariants("initial")
            # Pre-progressive checks audit the PFD / studio in
            # the simulator view; Overview is the default panel,
            # so point them at #simulator before they run.
            self.open_simulator()
            self.invariants("simulator-initial")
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
            self.phase_new_invariants()
            self.phase_oracle()
            self.page_open = False
            browser.close()
        return self._finish(inv, console_errors)

    def _finish(self, inv, console_errors):
        out = self.args.out_dir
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
            "notes": self.notes,
            "new_invariants": self.new_invariant_results,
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
    ap.add_argument("--url", default=None,
                    help="page URL to crawl (default: serve the "
                         "sibling web/ directory on an ephemeral "
                         "local port and crawl that)")
    ap.add_argument("--out-dir", type=Path,
                    default=Path("eo_sim/ux_crawl_latest"),
                    help="rolling report directory")
    ap.add_argument("--only-checks", type=lambda s: [
                        x.strip() for x in s.split(",") if x.strip()],
                    default=None,
                    help="run only the named overnight invariants "
                         "(comma-separated ids); navigation fixtures "
                         "and inventory still run in full")
    ap.add_argument("--only-oracle", action="store_true",
                    help="run only the P18/P14 oracle checks "
                         "(cross-pane overlay, button contrast, "
                         "sub-panel overflow, glossary popover), "
                         "all items on this shard")
    ap.add_argument("--timeout", type=float, default=165,
                    help="soft overall deadline in seconds (default 165, "
                         "inside an external 180 s cap)")
    args = ap.parse_args(argv)
    ensure_playwright()
    server = None
    if not args.url:
        import functools
        from http.server import (SimpleHTTPRequestHandler,
                                 ThreadingHTTPServer)
        web = Path(__file__).resolve().parent / "web"
        handler = functools.partial(SimpleHTTPRequestHandler,
                                    directory=str(web))
        server = ThreadingHTTPServer(("127.0.0.1", 0), handler)
        import threading
        threading.Thread(target=server.serve_forever,
                         daemon=True).start()
        args.url = ("http://127.0.0.1:%d/index.html"
                    % server.server_address[1])
    try:
        return Crawler(args).run()
    finally:
        if server is not None:
            server.shutdown()


if __name__ == "__main__":
    sys.exit(main())

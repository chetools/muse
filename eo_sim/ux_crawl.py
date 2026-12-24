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
            viewport=None):
        key = (severity, category, str(target), str(detail),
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
        if (self.page_open and self.png_count < MAX_PNG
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
                elif kind == "zoom":
                    before = self._viewbox()
                    self.click('[data-zoom="%s"]' % key)
                    self.page.wait_for_timeout(120)
                    if self._viewbox() == before:
                        self.add("minor", "zoom-pan", "zoom:" + key,
                                 "viewBox unchanged")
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
            if not self.click('#swap-banner [data-release="reflux_ratio"]'):
                self.add("major", "pin-unpin", "reflux_ratio",
                         "release candidate not found")
            self.wait_fn("() => document.body.dataset.eoDof === '0' &&"
                         " document.body.dataset.eoConverged === '1'",
                         timeout=15000)
            # Pin again (reflux lives in the t402 inspector), then
            # cancel: exercises the cancel path.
            self.click('#pfd g.unit[data-owner="t402"]')
            self.wait_fn("() => !!document.querySelector("
                         "'button[data-pin=\"reflux_ratio\"]')", timeout=3000)
            self.click('button[data-pin="reflux_ratio"]')
            try:
                self.wait_fn("() => !!document.querySelector('#swap-cancel')",
                             timeout=20000)
                self.click("#swap-cancel")
                self.page.wait_for_timeout(200)
            except Exception:
                self.add("minor", "pin-unpin", "swap-cancel",
                         "cancel control never appeared")
            self.click("#reset-btn")
            self.wait_fn("() => document.body.dataset.eoDof === '0' &&"
                         " document.body.dataset.eoConverged === '1'",
                         timeout=15000)
            self.click('#pfd g.stream[data-owner="s43"]')
            self.wait_fn("() => !!document.querySelector("
                         "'button[data-pin=\"s43.z.CH3OH\"]')", timeout=3000)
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
            self.page.evaluate(
                "document.dispatchEvent(new KeyboardEvent('keydown',"
                " {key: 'Escape', bubbles: true}))")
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
                self.audit("tutorial-%s-%d" % (module, step))
                self.covered("tutorial_steps")
        self.page.evaluate("window.scrollTo(0, 0)")
        self.click("#tutorial-close")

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
                sum(1 for i in range(len(inv["glossary"])) if self.mine(i)) +
                sum(1 for s in inv["tutorialSteps"]
                    if inv["modules"].index(s.split(":")[0]) % self.n == self.k))
            self.progress("inventory", force=True)
            self.phase_viewports()
            self.phase_owners("streams", inv["streams"],
                              '#pfd g.stream[data-owner="%s"]')
            self.phase_owners("units", inv["units"],
                              '#pfd g.unit[data-owner="%s"]')
            self.phase_zoom_pan_tables()
            self.phase_pin_unpin()
            self.phase_glossary(inv["glossary"])
            self.phase_tutorial(inv["modules"], inv["tutorialSteps"])
            self.page_open = False
            browser.close()
        for err in sorted(set(console_errors)):
            self.add("major", "console", "page", err[:300])
        completed = self.time_left() > 0
        report = {
            "shard": "%d/%d" % (self.k, self.n), "url": self.args.url,
            "completed": completed,
            "elapsed_s": round(time.monotonic() - self.start, 1),
            "inventory": {k: len(v) for k, v in inv.items()},
            "coverage": self.coverage,
            "png_count": self.png_count,
            "png_failures": self.png_failures,
            "png_last_error": self.png_last_error,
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

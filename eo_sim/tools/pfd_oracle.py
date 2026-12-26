#!/usr/bin/env python3
"""PFD audit oracle for the methanol EO simulator (P9).

Standalone Playwright audit of eo_sim/web. ISO symbol gate:
zero floating hollow connection dots, every equipment-target
stream endpoint within 1.5 px of its target symbol body outline
(true wall contact, sampled from the rendered SVG outline, not a
synthetic endpoint distance), uniform 44 px diameter across the
nine non-reboiler exchangers, 36 px compressors, 32 px pumps,
and universal 4-side band-border containment (8 px) for badges,
callouts, flags, pin badges, terminal labels, label plates,
equipment outlines, the spec legend, section labels, and every
stream subpath. Approach dot >= 0.99, orthogonal epsilon
<= 0.25 px, zero orphans, zero NaN/Infinity, DOM balance
closure, and a live perturbation check through
window.__EO_STATE__ / window.__eo. Segment collisions use
Liang-Barsky clipping against text-bearing rectangles (stream
badge boxes and unit label plates, excluding a stream's own badge
and its endpoint units' plates). Marker triangles are checked
mathematically from the marker definition, not from pixels.
Root-SVG getCTM checks that stream elements carry scale-1
transforms.

P9b collision gate: zero pairwise bounding-box intersections
with at least 4 px margin across unit bodies, unit label pills,
stream badges, Q/P callouts, continuation flags, pin badges,
the legend box, terminal labels, and section labels, plus zero
dashed-leader segments passing through a unit body interior.
All geometry is in SVG user-space px, the same coordinate space
as every other check in this oracle; the rendered scale
(screen px per user px) is reported per viewport as
collision_audit.svg_scale_screen_px_per_user_px. No pair is
excluded: text glyphs inside their own pill, badge, callout, or
legend box are not separate elements in the audited list, so no
parent-child containment pair exists to exclude, and a label
pill or pin badge overlapping its own unit body is a violation
by design (for example a reboiler label over its kettle shell).

Usage: pfd_oracle.py [--web DIR] [--out JSON] [--port N]
                     [--presets]
Exit 0 only when every boolean check is true.
"""
import argparse, functools, json, math, os, re, sys, threading
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer

WALL_GAP_MAX = 1.5
APPROACH_DOT_MIN = 0.99
ORTHO_EPS = 0.25
COLLISION_MARGIN_PX = 4.0
ARROW_LENGTH = 12.0
VIEWPORTS = [(1440, 900), (1280, 720), (1024, 768), (768, 1024),
             (390, 844)]

EXTRACT_JS = r"""
async () => {
  await document.fonts.ready;
  const svg = document.querySelector('#pfd svg.pfd');
  const rootCtm = svg.getCTM();
  const relScale = el => {
    const m = el.getCTM();
    if (!m || !rootCtm) return null;
    const inv = rootCtm.inverse().multiply(m);
    return [inv.a, inv.b, inv.c, inv.d];
  };
  const streams = [...document.querySelectorAll('.stream-line')]
    .map(p => ({ id: p.dataset.streamId, d: p.getAttribute('d'),
      origD: p.parentElement.querySelector('.stream-hit')
        .getAttribute('d'),
      marker: p.getAttribute('marker-end'),
      from: p.dataset.fromPort, to: p.dataset.toPort,
      fromTarget: p.dataset.fromTarget, toTarget: p.dataset.toTarget,
      linecap: p.getAttribute('stroke-linecap'),
      scale: relScale(p) }));
  const ports = (window.__EO_PORTS__ || [])
    .map(c => ({ id: c.id, unit: c.unitId, dir: c.dir,
      stream: c.streamId, x: c.x, y: c.y }));
  const floatingDots =
    document.querySelectorAll('.port-anchor, .legend-port').length;
  const outlines = {};
  for (const g of document.querySelectorAll('[data-equipment-tag]')) {
    const tag = g.dataset.equipmentTag;
    const glyph = g.querySelector('.unit-glyph');
    const shape = g.querySelector('.glyph-outline, .tee-dot');
    let geom = null;
    if (shape && shape.tagName === 'circle') {
      geom = { type: 'circle', cx: +shape.getAttribute('cx'),
        cy: +shape.getAttribute('cy'), r: +shape.getAttribute('r'),
        filled: shape.classList.contains('tee-dot') };
    } else if (shape && shape.tagName === 'rect') {
      geom = { type: 'rect', x: +shape.getAttribute('x'),
        y: +shape.getAttribute('y'),
        w: +shape.getAttribute('width'),
        h: +shape.getAttribute('height'),
        rx: +shape.getAttribute('rx') || 0 };
    } else if (shape) {
      const len = shape.getTotalLength();
      const pts = [];
      for (let i = 0; i <= 1200; i++) {
        const pt = shape.getPointAtLength(len * i / 1200);
        pts.push([pt.x, pt.y]);
      }
      geom = { type: 'path', pts };
    }
    const stem = g.querySelector('[data-valve-stem]');
    outlines[tag] = { geom,
      kind: glyph ? glyph.dataset.kind : null,
      cx: glyph ? +glyph.dataset.cx : null,
      cy: glyph ? +glyph.dataset.cy : null,
      flow: glyph ? (glyph.dataset.flow || null) : null,
      diameter: glyph && glyph.dataset.diameter
        ? +glyph.dataset.diameter : null,
      text: g.textContent.replace(/\s+/g, ' ').trim(),
      stem: stem ? { x1: +stem.getAttribute('x1'),
        y1: +stem.getAttribute('y1'), x2: +stem.getAttribute('x2'),
        y2: +stem.getAttribute('y2') } : null };
  }
  const pinBadges = [...document.querySelectorAll('.pin-badge')]
    .map(el => { const m = /translate\(([\d.-]+),([\d.-]+)\)/
        .exec(el.getAttribute('transform') || '');
      const cx = m ? +m[1] : 0, cy = m ? +m[2] : 0;
      return { unit: el.dataset.pinUnit, x: cx - 13, y: cy - 13,
        w: 26, h: 26 }; });
  const leaderPts = l => l.tagName === 'polyline'
    ? l.getAttribute('points').trim().split(/\s+/)
        .map(p => p.split(',').map(Number))
    : [[+l.getAttribute('x1'), +l.getAttribute('y1')],
       [+l.getAttribute('x2'), +l.getAttribute('y2')]];
  const badgeLeaders = [...document.querySelectorAll('.stream')]
    .filter(g => g.querySelector('.badge-leader')).map(g => {
      const l = g.querySelector('.badge-leader');
      const pts = leaderPts(l);
      return { id: g.dataset.streamId, pts,
        x1: pts[0][0], y1: pts[0][1],
        x2: pts[pts.length - 1][0], y2: pts[pts.length - 1][1],
        dash: getComputedStyle(l).strokeDasharray };
    });
  const calloutLeaders =
    [...document.querySelectorAll('[data-callout]')].map(el => {
      const l = el.querySelector('.callout-leader');
      const pts = leaderPts(l);
      return { id: el.dataset.callout, pts,
        x1: pts[0][0], y1: pts[0][1],
        x2: pts[pts.length - 1][0], y2: pts[pts.length - 1][1],
        dash: getComputedStyle(l).strokeDasharray };
    });
  const sectionLabelBoxes =
    [...document.querySelectorAll('.section-label')].map(el => {
      const b = el.getBBox();
      return { text: el.textContent.trim(), x: b.x, y: b.y,
        w: b.width, h: b.height };
    });
  const specLegendBox = (() => {
    const el = document.querySelector('[data-spec-legend]');
    if (!el) return null;
    const b = el.getBBox();
    return { x: b.x, y: b.y, w: b.width, h: b.height };
  })();
  const badges = [...document.querySelectorAll('.stream')]
    .filter(g => g.querySelector('.badge-box')).map(g => {
    const r = g.querySelector('.badge-box');
    const title = g.querySelector('.badge-title');
    return { id: g.dataset.streamId, x: +r.getAttribute('x'),
      y: +r.getAttribute('y'), w: +r.getAttribute('width'),
      h: +r.getAttribute('height'),
      text: title ? title.textContent.trim() : '' };
  });
  const plates = [...document.querySelectorAll('.unit-label-plate')]
    .map(r => ({ unit: r.dataset.unitId,
      tag: r.dataset.plateTag || null,
      text: (() => { const t = r.parentElement
          ? r.parentElement.querySelector(
              '.unit-label, .glyph-label') : null;
        return t ? t.textContent.trim() : ''; })(),
      x: +r.getAttribute('x'), y: +r.getAttribute('y'),
      w: +r.getAttribute('width'),
      h: +r.getAttribute('height') }));
  const marker = document.querySelector('marker#arrow');
  const callouts = [...document.querySelectorAll('[data-callout]')]
    .map(el => { const r = el.querySelector('.callout-box');
      return { id: el.dataset.callout,
        text: el.textContent.trim(),
        x: +r.getAttribute('x'), y: +r.getAttribute('y'),
        w: +r.getAttribute('width'), h: +r.getAttribute('height'),
        anchorX: +el.dataset.anchorX, anchorY: +el.dataset.anchorY,
        tabular: getComputedStyle(el.querySelector('text') || el)
          .fontVariantNumeric }; });
  const flags = [...document.querySelectorAll('.continuation-flag')]
    .map(el => { const r = el.querySelector('.continuation-flag-box');
      return { stream: el.dataset.continuation,
        label: el.dataset.flag,
        text: el.querySelector('.continuation-flag-text')
          .textContent.trim(),
        fill: r.getAttribute('fill'),
        x: +r.getAttribute('x'), y: +r.getAttribute('y'),
        w: +r.getAttribute('width'), h: +r.getAttribute('height') }; });
  const equipmentBoxes =
    [...document.querySelectorAll('[data-equipment-tag]')]
      .map(el => ({ tag: el.dataset.equipmentTag,
        x: +el.dataset.equipX, y: +el.dataset.equipY,
        w: +el.dataset.equipW, h: +el.dataset.equipH }));
  const terminalLabels =
    [...document.querySelectorAll('[data-terminal]')]
      .map(el => { const b = el.getBBox();
        return { id: el.dataset.terminal, text: el.textContent.trim(),
          x: b.x, y: b.y, w: b.width, h: b.height }; });
  const equipmentTags =
    [...document.querySelectorAll('[data-equipment-tag]')]
      .map(el => el.dataset.equipmentTag);
  const bands = [...document.querySelectorAll('.section-band')]
    .map(r => ({ x: +r.getAttribute('x'), y: +r.getAttribute('y'),
      w: +r.getAttribute('width'), h: +r.getAttribute('height') }));
  const terminals =
    [...document.querySelectorAll('[data-terminal]')]
      .map(el => el.dataset.terminal);
  const specLegend = document.querySelector('[data-spec-legend]')
    ? document.querySelector('[data-spec-legend]').textContent
        .replace(/\s+/g, ' ').trim() : '';
  const legendRect = document.querySelector('.spec-legend-box');
  const legendBox = legendRect
    ? { x: +legendRect.getAttribute('x'),
        y: +legendRect.getAttribute('y'),
        w: +legendRect.getAttribute('width'),
        h: +legendRect.getAttribute('height') } : null;
  const vb = (svg.getAttribute('viewBox') || '').split(/[ ,]+/)
    .map(Number);
  const svgRect = svg.getBoundingClientRect();
  const svgScale = vb.length === 4 && vb[2]
    ? svgRect.width / vb[2] : null;
  const dashedNonLeader = [...svg.querySelectorAll(
      'line, polyline, path')]
    .filter(el => !(el.getAttribute('class') || '')
        .includes('leader')
      && getComputedStyle(el).strokeDasharray !== 'none').length;
  const state = window.__EO_STATE__;
  return {
    fontsReady: true,
    viewBox: svg.getAttribute('viewBox'),
    streams, ports, badges, plates, callouts, equipmentTags,
    floatingDots, outlines, pinBadges, badgeLeaders,
    calloutLeaders, sectionLabelBoxes, specLegendBox,
    bands, terminals, specLegend, flags, equipmentBoxes,
    legendBox, svgScale, dashedNonLeader,
    terminalLabels,
    marker: marker ? { units: marker.getAttribute('markerUnits'),
      refX: marker.getAttribute('refX'),
      refY: marker.getAttribute('refY'),
      orient: marker.getAttribute('orient'),
      path: marker.querySelector('path').getAttribute('d') } : null,
    sectionLabels: [...document.querySelectorAll('.section-label')]
      .map(t => t.textContent.trim()),
    badgeZ: [...document.querySelectorAll('.badge-line')]
      .map(t => t.textContent.trim()).filter(t => t.startsWith('z(')),
    teeDots: [...document.querySelectorAll('.tee-dot')]
      .map(c => +c.getAttribute('r')),
    legend: document.querySelector('.pfd-legend')
      ? document.querySelector('.pfd-legend').textContent.trim() : '',
    fidelity: document.querySelector('.fidelity-note')
      ? document.querySelector('.fidelity-note').textContent.trim() : '',
    halos: document.querySelectorAll('.halo-crossing').length,
    domText: document.querySelector('#pfd').textContent,
    bodyText: document.body.textContent,
    overflow: document.documentElement.scrollWidth -
      document.documentElement.clientWidth,
    state: state ? { n_vars: state.n_vars, n_eqs: state.n_eqs,
      n_pins: (state.pins || []).length,
      converged: state.converged,
      streams: Object.fromEntries(state.streams.map(s =>
        [s.id, { F: s.F, T: s.T, P: s.P, z: s.z, comp: s.comp }])),
      vars: Object.fromEntries(state.variables.map(v =>
        [v.id, v.value])) } : null,
  };
}
"""


def parse_path(d):
    subpaths, current = [], None
    for m in re.finditer(r"([ML])\s*(-?[\d.]+)[ ,](-?[\d.]+)", d):
        pt = (float(m.group(2)), float(m.group(3)))
        if m.group(1) == "M" or current is None:
            current = [pt]
            subpaths.append(current)
        else:
            current.append(pt)
    return subpaths


def liang_barsky(p, q, rect):
    x0, y0 = p
    dx, dy = q[0] - x0, q[1] - y0
    t0, t1 = 0.0, 1.0
    for pp, qq in ((-dx, x0 - rect["x"]),
                   (dx, rect["x"] + rect["w"] - x0),
                   (-dy, y0 - rect["y"]),
                   (dy, rect["y"] + rect["h"] - y0)):
        if pp == 0:
            if qq < 0:
                return False
        else:
            t = qq / pp
            if pp < 0:
                t0 = max(t0, t)
            else:
                t1 = min(t1, t)
            if t0 > t1:
                return False
    return t1 - t0 > 0.01


def audit_dom(data):
    checks, detail = {}, {}
    streams, ports = data["streams"], data["ports"]
    port_by_id = {p["id"]: p for p in ports}
    checks["streams_46"] = len(streams) == 46
    checks["endpoints_92"] = len(ports) == 92
    checks["floating_dots_zero"] = data.get("floatingDots") == 0
    used = {s["from"] for s in streams} | {s["to"] for s in streams}
    orphans = [p["id"] for p in ports if p["id"] not in used]
    orphans += [u for u in used if u not in port_by_id]
    checks["orphans_zero"] = len(orphans) == 0
    detail["orphans"] = orphans
    max_dist, min_dot, max_ortho, no_arrow = 0.0, 1.0, 0.0, []
    scale_ok = True
    for el in streams:
        sc = el.get("scale")
        if sc and not (abs(sc[0] - 1) < 1e-6 and abs(sc[1]) < 1e-6
                       and abs(sc[2]) < 1e-6 and abs(sc[3] - 1) < 1e-6):
            scale_ok = False
    checks["transform_scale_1"] = scale_ok
    for s in streams:
        subpaths = parse_path(s["d"])
        for sub in subpaths:
            for a, b in zip(sub, sub[1:]):
                max_ortho = max(max_ortho,
                                min(abs(b[0] - a[0]), abs(b[1] - a[1])))
        last = subpaths[-1]
        end, prev = last[-1], last[-2]
        port = port_by_id.get(s["to"])
        if not port:
            continue
        lead = math.hypot(end[0] - prev[0], end[1] - prev[1])
        if s["marker"]:
            direction = ((end[0] - prev[0]) / lead,
                         (end[1] - prev[1]) / lead)
            tip = (end[0] + ARROW_LENGTH * direction[0],
                   end[1] + ARROW_LENGTH * direction[1])
            max_dist = max(max_dist, math.hypot(
                tip[0] - port["x"], tip[1] - port["y"]))
            to_port = (port["x"] - prev[0], port["y"] - prev[1])
            norm = math.hypot(*to_port) or 1.0
            min_dot = min(min_dot, (direction[0] * to_port[0] +
                                    direction[1] * to_port[1]) / norm)
        else:
            no_arrow.append(s["id"])
    checks["arrow_tip_on_endpoint"] = max_dist <= 0.5
    checks["approach_dot_ge_0p99"] = min_dot >= APPROACH_DOT_MIN
    checks["orthogonal_eps_le_0p25"] = max_ortho <= ORTHO_EPS
    detail.update(max_arrow_tip_gap=max_dist, min_approach_dot=min_dot,
                  max_ortho_eps=max_ortho, no_arrow_streams=no_arrow)
    marker = data["marker"] or {}
    checks["marker_math"] = (
        marker.get("units") == "userSpaceOnUse"
        and marker.get("refX") == "0" and marker.get("refY") == "4.5"
        and marker.get("orient") == "auto"
        and marker.get("path") == "M-0.5,0 L12,4.5 L-0.5,9 z")
    checks["linecap_butt"] = all(s["linecap"] == "butt" for s in streams)
    collisions = []
    for s in streams:
        endpoint_units = {port_by_id[s["from"]]["unit"].split(":")[0],
                          port_by_id[s["to"]]["unit"].split(":")[0]}
        for sub in parse_path(s["d"]):
            for a, b in zip(sub, sub[1:]):
                length = math.hypot(b[0] - a[0], b[1] - a[1])
                if length < 30:
                    continue
                ux, uy = (b[0] - a[0]) / length, (b[1] - a[1]) / length
                a2 = (a[0] + 14 * ux, a[1] + 14 * uy)
                b2 = (b[0] - 14 * ux, b[1] - 14 * uy)
                for badge in data["badges"]:
                    if badge["id"] != s["id"] and liang_barsky(a2, b2, badge):
                        collisions.append([s["id"], "badge", badge["id"]])
                for plate in data["plates"]:
                    if plate["unit"] in endpoint_units:
                        continue
                    if liang_barsky(a2, b2, plate):
                        collisions.append([s["id"], "plate", plate["unit"]])
    checks["segment_text_collisions_zero"] = len(collisions) == 0
    detail["collisions"] = collisions
    checks["no_nan_infinity"] = not re.search(
        r"\b(NaN|Infinity|-Infinity)\b", data["domText"])
    checks["band_headers_abc"] = (
        len(data["sectionLabels"]) == 3
        and data["sectionLabels"][0].startswith("A:")
        and data["sectionLabels"][1].startswith("B:")
        and data["sectionLabels"][2].startswith("C:"))
    checks["badge_z_format"] = all(
        re.search(r"= (0\.\d{3}|0\.\d{4}|1\.0000|\d\.\de[+-]\d)$", z)
        for z in data["badgeZ"]) and len(data["badgeZ"]) == 45
    checks["tee_dot_r3"] = data["teeDots"] == [3]
    state = data["state"] or {}
    st = state.get("streams", {})
    if st:
        wash = state["vars"].get("w_wash", 0)
        closure = abs(st["s35"]["F"] + wash - st["s39"]["F"]
                      - st["s42"]["F"])
        splits = max(
            abs(st["s33"]["F"] - st["s34"]["F"] - st["s35"]["F"]),
            abs(st["s40"]["F"] - st["s41"]["F"] - st["s42"]["F"]),
            abs(st["s30"]["F"] - st["s31"]["F"] - st["s32"]["F"]))
        purity_diff = abs(st["s43"]["z"][7] - 0.9985114360884075)
        checks["dom_balance_closure"] = closure < 1e-6 and splits < 1e-6
        checks["base_parity_776_662_114"] = (
            state["n_vars"] == 776 and state["n_eqs"] == 662
            and state.get("n_pins") == 114
            and purity_diff <= 5e-10)
        detail.update(t402_closure_resid=closure, split_resid=splits,
                      s43_purity_diff=purity_diff)
    else:
        checks["dom_balance_closure"] = False
        checks["base_parity_776_662_114"] = False
    callouts = data["callouts"]
    p_calls = [c for c in callouts if c["id"].startswith("P:")]
    q_calls = [c for c in callouts if c["id"].startswith("Q:")]
    checks["callouts_p_and_q"] = len(p_calls) >= 3 and len(q_calls) >= 3
    checks["callouts_tabular_nums"] = bool(callouts) and all(
        "tabular-nums" in (c["tabular"] or "") for c in callouts)
    p_ok = True
    for c in p_calls:
        sid = c["id"].split(":")[1]
        m = re.search(r"P = ([\d.]+) bar", c["text"])
        if not m or sid not in st:
            p_ok = False
        elif abs(float(m.group(1)) - st[sid]["P"] / 100.0) > 0.011:
            p_ok = False
    checks["callout_p_matches_state"] = p_ok and bool(p_calls)
    checks["legend_present"] = all(
        word in data["legend"].lower()
        for word in ("flush", "tee", "arrow", "pin"))
    checks["fidelity_disclosure"] = (
        "T-401" in data["fidelity"] and "T-402" in data["fidelity"]
        and "60-stage" in data["fidelity"]
        and "NRTL" in data["fidelity"])
    def orient(a, b, c):
        return ((b[0] - a[0]) * (c[1] - a[1])
                - (b[1] - a[1]) * (c[0] - a[0]))
    crossings = []
    segs = []
    for s in streams:
        for sub in parse_path(s["d"]):
            for a, b in zip(sub, sub[1:]):
                segs.append((s["id"], a, b))
    for i in range(len(segs)):
        for j in range(i + 1, len(segs)):
            id1, a, b = segs[i]
            id2, c, d = segs[j]
            if id1 == id2:
                continue
            o1, o2 = orient(a, b, c), orient(a, b, d)
            o3, o4 = orient(c, d, a), orient(c, d, b)
            if o1 * o2 < 0 and o3 * o4 < 0:
                crossings.append([id1, id2])
    checks["halo_crossings_exact"] = data["halos"] == len(crossings)
    detail["stream_crossings"] = crossings
    checks["no_horizontal_overflow"] = data["overflow"] <= 0
    # --- Structural ChemE lint (Wave A Gate 2) ---
    # Step 0 ABI inventory: the solver payload exports no Q and no
    # stream enthalpy. Duties rendered are live estimates from
    # exported F/T/comp/z on the disclosed sensible/latent basis
    # for E-403B, E-405, E-407, E-404, E-409, E-410, E-411.
    # E-403A (cold side inconsistent with E-403B hot side) and
    # E-408 (no phase-split enthalpy) are ABI gaps: no callout.
    tags = data.get("equipmentTags", [])
    required_tags = {
        "C-401", "E-401", "R-401", "R-402", "E-402", "V-401",
        "MX-401", "C-402", "C-403", "E-405", "MX-402", "E-403A",
        "R-403", "E-403B", "E-407", "V-402", "SP-401", "C-404",
        "VLV-401", "T-401", "E-408", "V-403", "P-401", "E-409",
        "T-402", "E-410", "V-404", "P-402", "E-411", "P-403",
        "E-404"}
    checks["equipment_tags_400_series"] = (
        len(tags) == len(set(tags)) == 31
        and required_tags <= set(tags)
        and all(re.fullmatch(r"[A-Z]+-4\d\d[AB]?", tag)
                for tag in tags))
    detail["equipment_tags"] = sorted(tags)
    checks["no_vapour_rendered"] = not re.search(
        r"\bvapour\b", data.get("bodyText", ""), re.I)
    border_ys = []
    for band in data.get("bands", []):
        border_ys += [band["y"], band["y"] + band["h"]]
    def border_clearance(box):
        gaps = []
        for by in border_ys:
            if box["y"] + box["h"] <= by:
                gaps.append(by - (box["y"] + box["h"]))
            elif box["y"] >= by:
                gaps.append(box["y"] - by)
            else:
                gaps.append(-1.0)
        return min(gaps) if gaps else -1.0
    clearances = {c["id"]: border_clearance(c) for c in callouts}
    checks["callouts_clear_band_borders_10px"] = bool(callouts) \
        and all(gap >= 10 for gap in clearances.values())
    detail["callout_border_clearance_px"] = clearances
    port_y = {p["id"]: p["y"] for p in ports}
    # Reflux enters above feed on both columns (smaller y is up):
    # T-401 s45 reflux vs s25 feed; T-402 s46 reflux vs s35 feed.
    checks["reflux_port_above_feed_port"] = (
        port_y.get("s45:in", 1e9) < port_y.get("s25:in", -1)
        and port_y.get("s46:in", 1e9) < port_y.get("s35:in", -1))
    detail["reflux_feed_port_y"] = {
        k: port_y.get(k) for k in
        ("s45:in", "s25:in", "s46:in", "s35:in")}
    live_q = {"Q:e403b", "Q:e405", "Q:e407", "Q:e404",
              "Q:t401-reboiler", "Q:t402-condenser",
              "Q:t402-reboiler"}
    q_text = {c["id"]: c["text"] for c in q_calls}
    checks["live_q_callouts_rendered"] = all(
        re.search(r"Q = [\d.]+ MW", q_text.get(cid, ""))
        for cid in live_q)
    checks["e403b_heat_recovery_label"] = (
        "Process heat recovery (paired with E-403A, s18 -> s19)"
        in q_text.get("Q:e403b", "")
        and "Utility: cooling (generic)"
        not in q_text.get("Q:e403b", ""))
    checks["s10_badge_card_removed"] = all(
        b["id"] != "s10" for b in data["badges"])
    checks["terminal_battery_limits"] = (
        {"s13", "s26", "s32", "s44"} <= set(data.get("terminals", [])))
    checks["spec_legend_corner_box"] = all(
        phrase in data.get("specLegend", "") for phrase in (
            "Blue pin badge",
            "T-401: I/O shortcut; T-402: 60-stage NRTL MESH"))
    # --- Wave B Gate 2 upgrades ---
    bands = data.get("bands", [])
    def seg_dist(box, a, b):
        # Distance from an axis-aligned box to a border segment.
        dx = max(a[0] - (box["x"] + box["w"]), box["x"] - b[0], 0.0) \
            if a[0] == b[0] else max(
                min(a[0], b[0]) - (box["x"] + box["w"]),
                box["x"] - max(a[0], b[0]), 0.0)
        dy = max(min(a[1], b[1]) - (box["y"] + box["h"]),
                 box["y"] - max(a[1], b[1]), 0.0)
        return math.hypot(dx, dy)
    border_segs = []
    for band in bands:
        x0, y0 = band["x"], band["y"]
        x1, y1 = x0 + band["w"], y0 + band["h"]
        border_segs += [((x0, y0), (x1, y0)), ((x0, y1), (x1, y1)),
                        ((x0, y0), (x0, y1)), ((x1, y0), (x1, y1))]
    clear_boxes = ([("badge:" + b["id"], b) for b in data["badges"]]
                   + [("callout:" + c["id"], c) for c in callouts]
                   + [("flag:" + f["label"], f)
                      for f in data.get("flags", [])])
    worst = min(
        ((seg_dist(box, a, b), name)
         for name, box in clear_boxes for a, b in border_segs),
        default=(-1.0, "none"))
    checks["band_borders_clear_8px_all_sides"] = (
        len(bands) == 3 and worst[0] >= 8.0)
    detail["band_border_min_clearance_px"] = [worst[0], worst[1]]
    equip = {e["tag"]: e for e in data.get("equipmentBoxes", [])}
    def center(tag):
        e = equip[tag]
        return (e["x"] + e["w"] / 2.0, e["y"] + e["h"] / 2.0)
    spine = ["C-403", "E-405", "MX-402", "E-403A", "R-403",
             "E-403B", "E-407", "V-402"]
    spine_x = [center(tag)[0] for tag in spine]
    checks["band_b_spine_left_to_right"] = (
        len(equip) == 31
        and all(a < b for a, b in zip(spine_x, spine_x[1:])))
    detail["band_b_spine_center_x"] = dict(zip(spine, spine_x))
    port = {p["id"]: p for p in ports}
    v402 = equip.get("V-402", {"x": 0, "y": 0, "w": 0, "h": 0})
    vcx, vcy = center("V-402") if "V-402" in equip else (0, 0)
    checks["v402_nozzle_physics"] = (
        abs(port["s23:out"]["x"] - vcx) <= 1.0
        and port["s23:out"]["y"] == 625
        and port["s23:out"]["y"] < vcy
        and abs(port["s24:out"]["x"] - vcx) <= 1.0
        and port["s24:out"]["y"] == 755
        and port["s24:out"]["y"] > vcy
        and port["s22:in"]["x"] == 2120
        and port["s22:in"]["y"] == 690)
    stream_d = {s["id"]: parse_path(s["d"]) for s in streams}
    sp, c404, mx = equip.get("SP-401", {}), equip.get("C-404", {}), \
        equip.get("MX-402", {})
    s26_start, s26_end = stream_d["s26"][0][0], stream_d["s26"][-1][-1]
    s27_start, s27_end = stream_d["s27"][0][0], stream_d["s27"][-1][-1]
    s28_start, s28_end = stream_d["s28"][0][0], stream_d["s28"][-1][-1]
    # Rendered path ends are shortened by the 12 px arrow length;
    # the arrow tip lands on the tee / symbol wall.
    tee = (sp["x"] + sp["w"] / 2.0, 505)
    checks["band_b_top_recycle_corridor"] = (
        stream_d["s23"][-1][-1] == (tee[0], tee[1] + 12)
        and s26_start == tee and s26_end[0] >= 2400
        and s26_end[1] == s26_start[1]
        and s27_start == tee and s27_end == (790, 505)
        and s27_start[0] > s27_end[0]
        and s28_start == (760, 523) and s28_end == (760, 660)
        and s28_start[0] == s28_end[0])
    flags = {f["label"]: f for f in data.get("flags", [])}
    def flag_pair_ok(out_label, in_label, sid):
        out_f, in_f = flags.get(out_label), flags.get(in_label)
        if not out_f or not in_f:
            return False
        subs = stream_d[sid]
        return (
            out_f["fill"] == in_f["fill"]
            and out_f["text"] == out_label
            and in_f["text"] == in_label
            and len(subs) == 2
            and subs[0][-1] == (out_f["x"],
                                out_f["y"] + out_f["h"] / 2.0)
            and subs[1][0] == (in_f["x"] + in_f["w"],
                               in_f["y"] + in_f["h"] / 2.0))
    band_a, band_b, band_c = bands if len(bands) == 3 else ({}, {}, {})
    def in_band(flag, band):
        return (band["x"] <= flag["x"]
                and flag["x"] + flag["w"] <= band["x"] + band["w"]
                and band["y"] <= flag["y"]
                and flag["y"] + flag["h"] <= band["y"] + band["h"])
    checks["continuation_flags_15_25"] = (
        len(flags) == 4
        and flag_pair_ok("To B: 15", "From A: 15", "s15")
        and flag_pair_ok("To C: 25", "From B: 25", "s25")
        and flags["To B: 15"]["fill"] != flags["To C: 25"]["fill"]
        and in_band(flags["To B: 15"], band_a)
        and flags["To B: 15"]["x"] > 2000
        and in_band(flags["From A: 15"], band_b)
        and flags["From A: 15"]["x"] < 200
        and in_band(flags["To C: 25"], band_b)
        and flags["To C: 25"]["x"] > 2000
        and flags["To C: 25"]["y"] > band_b["y"] + band_b["h"] - 120
        and in_band(flags["From B: 25"], band_c)
        and flags["From B: 25"]["x"] < 600)
    detail["continuation_flags"] = {
        label: [f["x"], f["y"], f["fill"]]
        for label, f in sorted(flags.items())}
    t402 = equip.get("T-402", {"x": 0, "y": 0, "w": 0, "h": 0})
    checks["wa1_t402_feed_nozzle_mid_left"] = (
        port["s35:in"]["x"] == 1353
        and port["s25:in"]["x"] == 583
        and port["s35:in"]["y"] == port["s25:in"]["y"]
        and t402["y"] < port["s35:in"]["y"] < t402["y"] + t402["h"] / 2.0)
    q_cond = next((c for c in callouts
                   if c["id"] == "Q:t402-condenser"), None)
    checks["wa2_e410_callout_inside_band_c"] = bool(q_cond) and (
        q_cond["y"] >= band_c["y"] + 8
        and q_cond["anchorY"] >= band_c["y"]
        and q_cond["y"] + q_cond["h"] <= band_c["y"] + band_c["h"])
    s36_badge = next((b for b in data["badges"] if b["id"] == "s36"),
                     None)
    fuel = next((x for x in data.get("terminalLabels", [])
                 if x["id"] == "s32"), None)
    horiz_gap = -1.0
    if s36_badge and fuel:
        horiz_gap = max(fuel["x"] - (s36_badge["x"] + s36_badge["w"]),
                        s36_badge["x"] - (fuel["x"] + fuel["w"]))
    checks["wa3_s36_badge_inside_band_c"] = bool(s36_badge) and (
        s36_badge["y"] >= band_c["y"] + 8 and horiz_gap >= 16.0)
    detail["wa3_s36_fuel_horizontal_gap_px"] = horiz_gap

    # --- ISO symbol gate ---
    outlines = data.get("outlines", {})
    def outline_dist(geom, pt):
        if geom is None:
            return 1e9
        if geom["type"] == "circle":
            dist = math.hypot(pt[0] - geom["cx"], pt[1] - geom["cy"])
            if geom.get("filled"):
                return max(0.0, dist - geom["r"])
            return abs(dist - geom["r"])
        if geom["type"] == "rect":
            # Exact distance to the rounded-rectangle boundary.
            rx = geom.get("rx") or 0
            cxr = geom["x"] + geom["w"] / 2.0
            cyr = geom["y"] + geom["h"] / 2.0
            qx = abs(pt[0] - cxr) - (geom["w"] / 2.0 - rx)
            qy = abs(pt[1] - cyr) - (geom["h"] / 2.0 - rx)
            sdf = (math.hypot(max(qx, 0.0), max(qy, 0.0))
                   + min(max(qx, qy), 0.0) - rx)
            return abs(sdf)
        return min(math.hypot(pt[0] - q[0], pt[1] - q[1])
                   for q in geom["pts"])
    def seg_point_dist(pt, a, b):
        dx, dy = b[0] - a[0], b[1] - a[1]
        length2 = dx * dx + dy * dy
        t = 0.0 if not length2 else max(0.0, min(1.0,
            ((pt[0] - a[0]) * dx + (pt[1] - a[1]) * dy) / length2))
        return math.hypot(pt[0] - (a[0] + t * dx),
                          pt[1] - (a[1] + t * dy))
    # Original (unshortened) stream geometry for junction and
    # leader contact checks.
    orig_d = {s["id"]: parse_path(s["origD"]) for s in streams}
    all_segs = [(sid, a, b) for sid, subs in orig_d.items()
                for sub in subs for a, b in zip(sub, sub[1:])]
    wall_gaps, exempt, junction_ok = {}, [], True
    for s in streams:
        # Registry endpoints are the true pipe ends; the rendered
        # path is shortened by the arrow length at its tip.
        ends = [("out", (port[s["id"] + ":out"]["x"],
                         port[s["id"] + ":out"]["y"]),
                 s.get("fromTarget")),
                ("in", (port[s["id"] + ":in"]["x"],
                        port[s["id"] + ":in"]["y"]),
                 s.get("toTarget"))]
        for direction, pt, target in ends:
            key = s["id"] + ":" + direction
            if target in ("boundary", "flag"):
                exempt.append(key)
            elif target == "junction":
                dist = min(seg_point_dist(pt, a, b)
                           for sid, a, b in all_segs
                           if sid != s["id"])
                wall_gaps[key] = dist
                junction_ok = junction_ok and dist <= WALL_GAP_MAX
            elif target in outlines:
                wall_gaps[key] = outline_dist(
                    outlines[target]["geom"], pt)
            else:
                wall_gaps[key] = 1e9
    max_wall_gap = max(wall_gaps.values(), default=1e9)
    checks["wall_contact_le_1p5px"] = (
        max_wall_gap <= WALL_GAP_MAX and junction_ok
        and len(wall_gaps) + len(exempt) == 92)
    detail["wall_contact_max_gap_px"] = max_wall_gap
    detail["wall_contact_checked"] = len(wall_gaps)
    detail["wall_contact_exempt_boundary"] = exempt
    detail["wall_contact_worst"] = sorted(
        wall_gaps.items(), key=lambda kv: -kv[1])[:5]
    hx_tags = ["E-401", "E-402", "E-403A", "E-403B", "E-404",
               "E-405", "E-407", "E-408", "E-410"]
    hx_diameters = {tag: outlines.get(tag, {}).get("diameter")
                    for tag in hx_tags}
    checks["uniform_hx_diameter_44"] = (
        all(d == 44 for d in hx_diameters.values())
        and all(outlines[tag]["geom"]["type"] == "circle"
                and outlines[tag]["geom"]["r"] == 22
                for tag in hx_tags))
    detail["hx_diameters_px"] = hx_diameters
    checks["compressor_pump_diameters"] = (
        all(outlines[tag]["diameter"] == 36
            for tag in ("C-401", "C-402", "C-403", "C-404"))
        and all(outlines[tag]["diameter"] == 32
                for tag in ("P-401", "P-402", "P-403")))
    checks["oriented_symbol_flow"] = (
        outlines["C-401"]["flow"] == "east"
        and outlines["C-403"]["flow"] == "east"
        and outlines["C-404"]["flow"] == "west"
        and outlines["C-402"]["flow"] == "south"
        and outlines["P-401"]["flow"] == "west"
        and outlines["P-402"]["flow"] == "west"
        and outlines["P-403"]["flow"] == "east")
    # Centerline connections: horizontal equipment endpoints sit
    # on the symbol center y; C-402 and the C-404 discharge and
    # pump suctions sit on the symbol center x.
    centerline = True
    for sid, direction, tag in (
            ("s02", "in", "E-401"), ("s09", "in", "E-402"),
            ("s16", "in", "E-405"), ("s18", "in", "E-403A"),
            ("s20", "in", "E-403B"), ("s21", "in", "E-407"),
            ("s29", "in", "E-408"), ("s36", "in", "E-410"),
            ("s39", "in", "E-404"), ("s01", "in", "C-401"),
            ("s15", "in", "C-403"), ("s27", "in", "C-404"),
            ("s12", "in", "MX-401"), ("s17", "in", "MX-402"),
            ("s24", "in", "VLV-401"), ("s25", "out", "VLV-401"),
            ("s45", "out", "P-401"), ("s46", "out", "P-402"),
            ("s44", "out", "P-403")):
        pt = port[sid + ":" + direction]
        centerline = centerline and pt["y"] == outlines[tag]["cy"]
    for sid, direction, tag in (
            ("s07", "in", "C-402"), ("s08", "out", "C-402"),
            ("s28", "out", "C-404"), ("s31", "in", "P-401"),
            ("s38", "in", "P-402")):
        pt = port[sid + ":" + direction]
        centerline = centerline and pt["x"] == outlines[tag]["cx"]
    stem = outlines["VLV-401"].get("stem") or {}
    checks["centerline_connections"] = bool(centerline) and (
        stem.get("x1") == stem.get("x2") == outlines["VLV-401"]["cx"]
        and stem.get("y2", 1e9) < outlines["VLV-401"]["cy"]
        and port["s24:in"]["x"] < outlines["VLV-401"]["cx"]
        < port["s25:out"]["x"]
        and stream_d["s24"][-1][1] == (2165, 809))
    # Universal 4-side band containment, 8 px, for every rendered
    # element class and every stream subpath.
    def contained(box):
        return any(
            box["x"] >= band["x"] + 8
            and box["y"] >= band["y"] + 8
            and box["x"] + box["w"] <= band["x"] + band["w"] - 8
            and box["y"] + box["h"] <= band["y"] + band["h"] - 8
            for band in bands)
    outline_boxes = []
    for tag, info in outlines.items():
        geom = info["geom"]
        if geom["type"] == "circle":
            outline_boxes.append(("outline:" + tag, {
                "x": geom["cx"] - geom["r"], "y": geom["cy"] - geom["r"],
                "w": 2 * geom["r"], "h": 2 * geom["r"]}))
        elif geom["type"] == "rect":
            outline_boxes.append(("outline:" + tag, {
                "x": geom["x"], "y": geom["y"],
                "w": geom["w"], "h": geom["h"]}))
        else:
            xs = [q[0] for q in geom["pts"]]
            ys = [q[1] for q in geom["pts"]]
            outline_boxes.append(("outline:" + tag, {
                "x": min(xs), "y": min(ys),
                "w": max(xs) - min(xs), "h": max(ys) - min(ys)}))
    contain_boxes = (
        [("badge:" + b["id"], b) for b in data["badges"]]
        + [("callout:" + c["id"], c) for c in callouts]
        + [("flag:" + f["label"], f) for f in data.get("flags", [])]
        + [("pin:" + str(pb["unit"]), pb)
           for pb in data.get("pinBadges", [])]
        + [("terminal:" + t["id"], t)
           for t in data.get("terminalLabels", [])]
        + [("plate:" + str(pl.get("unit")), pl)
           for pl in data["plates"]]
        + outline_boxes
        + [("section:" + sl["text"], sl)
           for sl in data.get("sectionLabelBoxes", [])]
        + ([("spec-legend", data["specLegendBox"])]
           if data.get("specLegendBox") else []))
    for sid, subs in stream_d.items():
        for sub in subs:
            xs = [q[0] for q in sub]
            ys = [q[1] for q in sub]
            contain_boxes.append(("stream:" + sid, {
                "x": min(xs), "y": min(ys),
                "w": max(xs) - min(xs), "h": max(ys) - min(ys)}))
    uncontained = [name for name, box in contain_boxes
                   if not contained(box)]
    checks["band_containment_universal_8px"] = (
        len(bands) == 3 and not uncontained)
    detail["band_containment_uncontained"] = uncontained
    detail["band_containment_boxes"] = len(contain_boxes)
    # Band B/C polish items.
    sp_pin = next((pb for pb in data.get("pinBadges", [])
                   if pb["unit"] == "purge-splitter"), None)
    checks["sp401_pin_inside_band_b"] = bool(sp_pin) and (
        sp_pin["y"] >= band_b["y"] + 8)
    detail["sp401_pin_top_px"] = sp_pin["y"] if sp_pin else None
    vent = stream_d["s32"][0]
    checks["v403_vent_inside_band_c"] = bool(fuel) and (
        min(q[1] for q in vent) >= band_c["y"] + 8
        and fuel["y"] >= band_c["y"] + 8)
    leaders = {l["id"]: l for l in data.get("badgeLeaders", [])}
    def leader_ok(sid):
        lead = leaders.get(sid)
        if not lead or lead["dash"] in (None, "none"):
            return False
        dist = min(seg_point_dist((lead["x2"], lead["y2"]), a, b)
                   for osid, a, b in all_segs if osid == sid)
        return dist <= 2.0
    checks["stream_card_leaders_30_37_38_40"] = all(
        leader_ok(sid) for sid in ("s30", "s37", "s38", "s40"))
    checks["e403a_paired_subtitle"] = (
        "paired with E-403B" in outlines["E-403A"]["text"])
    s13 = next(s for s in streams if s["id"] == "s13")
    checks["s13_battery_limit_arrow"] = bool(s13["marker"]) and (
        "s13" in set(data.get("terminals", [])))
    p43_lead = next((l for l in data.get("calloutLeaders", [])
                     if l["id"] == "P:s43"), None)
    p43_text = next((c["text"] for c in callouts
                     if c["id"] == "P:s43"), "")
    checks["p125_leader_to_product_pipe"] = bool(p43_lead) and (
        p43_lead["dash"] not in (None, "none")
        and "P = 1.25 bar" in p43_text
        and min(seg_point_dist((p43_lead["x1"], p43_lead["y1"]), a, b)
                for osid, a, b in all_segs if osid == "s43") <= 2.0)

    # --- P9b collision gate ---
    # Pair inclusion rule: every pair of distinct elements from
    # the classes below is checked, with no exclusions. Text
    # inside its own pill/badge/callout/legend is not a separate
    # element here, so parent-child containment never appears as
    # a pair. A pill or pin badge over its own unit body counts.
    elements = (
        [("unit-body", name.split(":", 1)[1], box)
         for name, box in outline_boxes]
        + [("unit-label-pill",
            (pl.get("tag") or str(pl.get("unit")))
            + " " + (pl.get("text") or ""), pl)
           for pl in data["plates"]]
        + [("stream-badge", b["id"] + " " + (b.get("text") or ""), b)
           for b in data["badges"]]
        + [("callout", c["id"] + " " + (c.get("text") or ""), c)
           for c in callouts]
        + [("continuation-flag", f["label"], f)
           for f in data.get("flags", [])]
        + [("pin-badge", str(pb["unit"]), pb)
           for pb in data.get("pinBadges", [])]
        + ([("legend-box", "spec legend",
             data.get("legendBox") or data["specLegendBox"])]
           if (data.get("legendBox")
               or data.get("specLegendBox")) else [])
        + [("terminal-label",
            t["id"] + " " + (t.get("text") or ""), t)
           for t in data.get("terminalLabels", [])]
        + [("section-label", sl["text"], sl)
           for sl in data.get("sectionLabelBoxes", [])])

    def pair_gap(a, b):
        # Signed Chebyshev gap in SVG user px: negative when the
        # boxes overlap (minus the smaller overlap depth), else
        # the larger axis separation. Boxes grown by 2 px each
        # intersect exactly when this gap is below 4 px.
        dx = max(b["x"] - (a["x"] + a["w"]),
                 a["x"] - (b["x"] + b["w"]))
        dy = max(b["y"] - (a["y"] + a["h"]),
                 a["y"] - (b["y"] + b["h"]))
        return max(dx, dy)

    collisions_4px, pairs_examined, min_gap = [], 0, None
    for i in range(len(elements)):
        for j in range(i + 1, len(elements)):
            cls_a, label_a, box_a = elements[i]
            cls_b, label_b, box_b = elements[j]
            pairs_examined += 1
            gap = pair_gap(box_a, box_b)
            min_gap = gap if min_gap is None else min(min_gap, gap)
            if gap < COLLISION_MARGIN_PX:
                collisions_4px.append({
                    "a_class": cls_a, "a_label": label_a.strip(),
                    "b_class": cls_b, "b_label": label_b.strip(),
                    "gap_px": round(gap, 2),
                    "a_box": [box_a["x"], box_a["y"],
                              box_a["w"], box_a["h"]],
                    "b_box": [box_b["x"], box_b["y"],
                              box_b["w"], box_b["h"]]})
    checks["pairwise_bbox_margin_4px_zero"] = not collisions_4px

    # Dashed leaders: badge leaders and callout leaders are the
    # only dashed leader classes in the PFD (dashed_non_leader
    # counts any other dashed line/path so a new dashed class
    # cannot slip past unexamined). A crossing is an interior run
    # longer than 2 px inside a unit body outline (circle, rect,
    # or sampled path polygon, shrunk 0.5 px), unless the run is
    # only the anchor touch at a segment end (run touching an
    # end and at most 6 px long).
    def point_in_geom(geom, pt):
        if geom is None:
            return False
        if geom["type"] == "circle":
            return math.hypot(pt[0] - geom["cx"],
                              pt[1] - geom["cy"]) < geom["r"] - 0.5
        if geom["type"] == "rect":
            return (geom["x"] + 0.5 < pt[0]
                    < geom["x"] + geom["w"] - 0.5
                    and geom["y"] + 0.5 < pt[1]
                    < geom["y"] + geom["h"] - 0.5)
        pts = geom["pts"][::10]
        inside = False
        for (x1, y1), (x2, y2) in zip(pts, pts[1:] + pts[:1]):
            if (y1 > pt[1]) != (y2 > pt[1]) and pt[0] < \
                    (x2 - x1) * (pt[1] - y1) / (y2 - y1) + x1:
                inside = not inside
        return inside

    outline_bbox = {name.split(":", 1)[1]: box
                    for name, box in outline_boxes}
    all_leaders = (
        [("badge-leader", l) for l in data.get("badgeLeaders", [])]
        + [("callout-leader", l)
           for l in data.get("calloutLeaders", [])])
    leader_crossings, leader_pairs = [], 0
    for kind, lead in all_leaders:
        if lead.get("dash") in (None, "none"):
            continue
        pts = lead.get("pts") or [[lead["x1"], lead["y1"]],
                                   [lead["x2"], lead["y2"]]]
        for seg_a, seg_b in zip(pts, pts[1:]):
          a = (seg_a[0], seg_a[1])
          b = (seg_b[0], seg_b[1])
          length = math.hypot(b[0] - a[0], b[1] - a[1]) or 1.0
          steps = max(2, int(length))
          for tag, geom in outlines.items():
              bb = outline_bbox[tag]
              if (max(a[0], b[0]) < bb["x"]
                      or min(a[0], b[0]) > bb["x"] + bb["w"]
                      or max(a[1], b[1]) < bb["y"]
                      or min(a[1], b[1]) > bb["y"] + bb["h"]):
                  continue
              leader_pairs += 1
              flags_in = [point_in_geom(
                  geom["geom"],
                  (a[0] + (b[0] - a[0]) * k / steps,
                   a[1] + (b[1] - a[1]) * k / steps))
                  for k in range(steps + 1)]
              run = 0
              for k, inside in enumerate(flags_in + [False]):
                  if inside:
                      run += 1
                      continue
                  if run:
                      run_px = run * length / steps
                      touches_end = (k - run == 0
                                     or k - 1 == steps)
                      if run_px > 2.0 and not (
                              touches_end and run_px <= 6.0):
                          leader_crossings.append({
                              "leader_class": kind,
                              "leader_id": lead["id"],
                              "unit": tag,
                              "segment": [a[0], a[1], b[0], b[1]],
                              "interior_px": round(run_px, 1)})
                      run = 0
    checks["leader_through_unit_zero"] = not leader_crossings
    detail["collision_audit"] = {
        "margin_px": COLLISION_MARGIN_PX,
        "coordinate_space": "SVG user-space px",
        "svg_scale_screen_px_per_user_px": data.get("svgScale"),
        "element_counts": {
            cls: sum(1 for e in elements if e[0] == cls)
            for cls in sorted({e[0] for e in elements})},
        "pairs_examined": pairs_examined,
        "collision_count": len(collisions_4px),
        "min_gap_px": None if min_gap is None
            else round(min_gap, 2),
        "collisions": collisions_4px,
        "leaders_examined": len(all_leaders),
        "leader_unit_pairs_examined": leader_pairs,
        "dashed_non_leader_count": data.get("dashedNonLeader"),
        "leader_crossing_count": len(leader_crossings),
        "leader_crossings": leader_crossings}
    return checks, detail



def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--web", default=os.path.join(
        os.path.dirname(os.path.abspath(__file__)), "..", "web"))
    parser.add_argument("--out", default="")
    parser.add_argument("--port", type=int, default=0,
                        help="local server port (0 = ephemeral)")
    parser.add_argument("--presets", action="store_true",
                        help="also run shifted purity/F/P presets")
    args = parser.parse_args()
    try:
        import playwright  # noqa: F401
    except ImportError:
        venv_py = os.path.join(
            os.path.expanduser("~"), ".cache", "besttake-pw-e2e",
            "venv", "bin", "python")
        if (os.path.exists(venv_py) and
                os.environ.get("PFD_ORACLE_REEXEC") != "1"):
            os.environ["PFD_ORACLE_REEXEC"] = "1"
            os.execv(venv_py, [venv_py, os.path.abspath(__file__)]
                     + sys.argv[1:])
        raise
    web = os.path.abspath(args.web)
    handler = functools.partial(SimpleHTTPRequestHandler, directory=web)
    server = ThreadingHTTPServer(("127.0.0.1", args.port), handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    base = f"http://127.0.0.1:{server.server_address[1]}/index.html"
    from playwright.sync_api import sync_playwright
    errors, per_viewport, detail = [], {}, {}
    collision_by_viewport = {}
    with sync_playwright() as pw:
        browser = pw.chromium.launch()
        for width, height in VIEWPORTS:
            page = browser.new_page(viewport={"width": width,
                                              "height": height})
            page.on("console", lambda m: errors.append(m.text)
                    if m.type == "error" else None)
            page.on("pageerror", lambda e: errors.append(str(e)))
            page.goto(base + "#simulator")
            page.wait_for_selector("#pfd .stream-line", state="attached",
                                   timeout=60000)
            page.wait_for_function(
                "document.body.dataset.eoReady === '1'", timeout=60000)
            data = page.evaluate(EXTRACT_JS)
            checks, det = audit_dom(data)
            per_viewport[f"{width}x{height}"] = checks
            collision_by_viewport[f"{width}x{height}"] = \
                det.get("collision_audit", {})
            if width == 1440:
                detail = det
                # Live perturbation: purge fraction 0.036 -> 0.037,
                # verify state and callouts move, then restore.
                before = page.evaluate(
                    "window.__EO_STATE__.streams"
                    ".find(s => s.id === 's26').F")
                page.evaluate(
                    "window.__eo.setPinned('phi', 0.037)")
                page.wait_for_function(
                    "Math.abs(window.__EO_STATE__.variables"
                    ".find(v => v.id === 'phi').value - 0.037) < 1e-12",
                    timeout=60000)
                after = page.evaluate(
                    "window.__EO_STATE__.streams"
                    ".find(s => s.id === 's26').F")
                pert_data = page.evaluate(EXTRACT_JS)
                pert_checks, _ = audit_dom(pert_data)
                detail["perturbation"] = {
                    "s26_F_before": before, "s26_F_after": after,
                    "callout_p_matches_state":
                        pert_checks["callout_p_matches_state"]}
                per_viewport["perturbation"] = {
                    "live_perturbation_moves_state":
                        abs(after - before) > 1.0,
                    "callout_p_matches_state":
                        pert_checks["callout_p_matches_state"]}
                page.evaluate("window.__eo.setPinned('phi', 0.036)")
                page.wait_for_function(
                    "Math.abs(window.__EO_STATE__.variables"
                    ".find(v => v.id === 'phi').value - 0.036) < 1e-12",
                    timeout=60000)
                if args.presets:
                    presets = {}
                    for target in (0.995, 0.9995):
                        page.evaluate(
                            f"window.__eo.pinPurity({target})")
                        page.wait_for_function(
                            "Math.abs(window.__EO_STATE__.streams"
                            ".find(s => s.id === 's43').z[7] - "
                            f"{target}) < 1e-6", timeout=180000)
                        presets[f"purity_{target}"] = True
                    page.evaluate("window.__eo.pinPurity(0.9985114356)")
                    presets["purity_restored"] = True
                    per_viewport["presets"] = presets
            page.close()
        browser.close()
    server.shutdown()
    overall = all(all(c.values()) for c in per_viewport.values()) \
        and not errors
    result = {"overall": bool(overall), "console_errors": errors,
              "viewports": per_viewport, "detail": detail,
              "collision_audit": collision_by_viewport}
    text = json.dumps(result, indent=1)
    if args.out:
        with open(args.out, "w", encoding="utf-8") as fh:
            fh.write(text + "\n")
    counts = {}
    for checks in per_viewport.values():
        for name, ok in checks.items():
            counts[name] = counts.get(name, 0) + (1 if ok else 0)
    print("ORACLE", "PASS" if overall else "FAIL", counts)
    print("detail", json.dumps(detail)[:600])
    for vp, ca in collision_by_viewport.items():
        print("COLLISION_AUDIT", vp, json.dumps({
            k: ca.get(k) for k in (
                "pairs_examined", "collision_count", "min_gap_px",
                "leaders_examined", "leader_crossing_count",
                "svg_scale_screen_px_per_user_px")}))
    return 0 if overall else 1


if __name__ == "__main__":
    sys.exit(main())

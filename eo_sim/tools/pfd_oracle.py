#!/usr/bin/env python3
"""Frozen PFD audit oracle for the methanol EO simulator (P9).

Standalone Playwright audit of eo_sim/web. Thresholds in this file
are frozen at the oracle commit: port distance <= 0.5 px, approach
dot >= 0.99, orthogonal epsilon <= 0.25 px, zero orphans, zero
NaN/Infinity, DOM balance closure, and a live perturbation check
through window.__EO_STATE__ / window.__eo. Segment collisions use
Liang-Barsky clipping against text-bearing rectangles (stream
badge boxes and unit label plates, excluding a stream's own badge
and its endpoint units' plates, where the line passes behind the
plate by design). Marker triangles are checked mathematically
from the marker definition, not from pixels. Root-SVG getCTM
checks that stream/port elements carry scale-1 transforms.

Usage: pfd_oracle.py [--web DIR] [--out JSON] [--presets]
Exit 0 only when every boolean check is true.
"""
import argparse, functools, json, math, os, re, sys, threading
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer

PORT_DIST_MAX = 0.5
APPROACH_DOT_MIN = 0.99
ORTHO_EPS = 0.25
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
      marker: p.getAttribute('marker-end'),
      from: p.dataset.fromPort, to: p.dataset.toPort,
      linecap: p.getAttribute('stroke-linecap'),
      scale: relScale(p) }));
  const ports = [...document.querySelectorAll('.port-anchor')]
    .map(c => ({ id: c.dataset.portId, unit: c.dataset.unitId,
      dir: c.dataset.portDir, stream: c.dataset.streamId,
      x: +c.getAttribute('cx'), y: +c.getAttribute('cy'),
      r: +c.getAttribute('r'), scale: relScale(c) }));
  const badges = [...document.querySelectorAll('.stream')]
    .filter(g => g.querySelector('.badge-box')).map(g => {
    const r = g.querySelector('.badge-box');
    return { id: g.dataset.streamId, x: +r.getAttribute('x'),
      y: +r.getAttribute('y'), w: +r.getAttribute('width'),
      h: +r.getAttribute('height') };
  });
  const plates = [...document.querySelectorAll('.unit-label-plate')]
    .map(r => ({ unit: r.dataset.unitId, x: +r.getAttribute('x'),
      y: +r.getAttribute('y'), w: +r.getAttribute('width'),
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
  const state = window.__EO_STATE__;
  return {
    fontsReady: true,
    viewBox: svg.getAttribute('viewBox'),
    streams, ports, badges, plates, callouts, equipmentTags,
    bands, terminals, specLegend, flags, equipmentBoxes,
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
    checks["ports_92"] = len(ports) == 92
    used = {s["from"] for s in streams} | {s["to"] for s in streams}
    orphans = [p["id"] for p in ports if p["id"] not in used]
    orphans += [u for u in used if u not in port_by_id]
    checks["orphans_zero"] = len(orphans) == 0
    detail["orphans"] = orphans
    max_dist, min_dot, max_ortho, no_arrow = 0.0, 1.0, 0.0, []
    scale_ok = True
    for el in streams + ports:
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
    checks["port_dist_le_0p5"] = max_dist <= PORT_DIST_MAX
    checks["approach_dot_ge_0p99"] = min_dot >= APPROACH_DOT_MIN
    checks["orthogonal_eps_le_0p25"] = max_ortho <= ORTHO_EPS
    detail.update(max_port_dist=max_dist, min_approach_dot=min_dot,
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
        checks["base_parity_765_662"] = (
            state["n_vars"] == 765 and state["n_eqs"] == 662
            and purity_diff <= 5e-10)
        detail.update(t402_closure_resid=closure, split_resid=splits,
                      s43_purity_diff=purity_diff)
    else:
        checks["dom_balance_closure"] = False
        checks["base_parity_765_662"] = False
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
        for word in ("port", "tee", "arrow", "pin"))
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
        {"s26", "s32", "s44"} <= set(data.get("terminals", [])))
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
        and port["s23:out"]["y"] == v402["y"]
        and port["s23:out"]["y"] < vcy
        and abs(port["s24:out"]["x"] - vcx) <= 1.0
        and port["s24:out"]["y"] == v402["y"] + v402["h"]
        and port["s24:out"]["y"] > vcy
        and port["s22:in"]["x"] == v402["x"])
    stream_d = {s["id"]: parse_path(s["d"]) for s in streams}
    sp, c404, mx = equip.get("SP-401", {}), equip.get("C-404", {}), \
        equip.get("MX-402", {})
    s26_start, s26_end = stream_d["s26"][0][0], stream_d["s26"][-1][-1]
    s27_start, s27_end = stream_d["s27"][0][0], stream_d["s27"][-1][-1]
    s28_start, s28_end = stream_d["s28"][0][0], stream_d["s28"][-1][-1]
    checks["band_b_top_recycle_corridor"] = (
        stream_d["s23"][-1][-1] == (sp["x"] + sp["w"] / 2.0,
                                     sp["y"] + sp["h"] + 12)
        and s26_start[0] == sp["x"] + sp["w"] and s26_end[0] >= 2400
        and s26_end[1] == s26_start[1]
        and s27_start[0] == sp["x"] and s27_start[1] == s26_start[1]
        and s27_end == (c404["x"] + c404["w"] + 12, s26_start[1])
        and s27_start[0] > s27_end[0]
        and s28_start == (c404["x"] + c404["w"] / 2.0,
                          c404["y"] + c404["h"])
        and s28_end == (mx["x"] + mx["w"] / 2.0, mx["y"] - 12)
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
        port["s35:in"]["x"] == t402["x"]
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
    return checks, detail


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--web", default=os.path.join(
        os.path.dirname(os.path.abspath(__file__)), "..", "web"))
    parser.add_argument("--out", default="")
    parser.add_argument("--presets", action="store_true",
                        help="also run shifted purity/F/P presets")
    args = parser.parse_args()
    web = os.path.abspath(args.web)
    handler = functools.partial(SimpleHTTPRequestHandler, directory=web)
    server = ThreadingHTTPServer(("127.0.0.1", 0), handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    base = f"http://127.0.0.1:{server.server_address[1]}/index.html"
    from playwright.sync_api import sync_playwright
    errors, per_viewport, detail = [], {}, {}
    with sync_playwright() as pw:
        browser = pw.chromium.launch()
        for width, height in VIEWPORTS:
            page = browser.new_page(viewport={"width": width,
                                              "height": height})
            page.on("console", lambda m: errors.append(m.text)
                    if m.type == "error" else None)
            page.on("pageerror", lambda e: errors.append(str(e)))
            page.goto(base)
            page.wait_for_selector("#pfd .stream-line", state="attached",
                                   timeout=60000)
            page.wait_for_function(
                "document.body.dataset.eoReady === '1'", timeout=60000)
            data = page.evaluate(EXTRACT_JS)
            checks, det = audit_dom(data)
            per_viewport[f"{width}x{height}"] = checks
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
              "viewports": per_viewport, "detail": detail}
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
    return 0 if overall else 1


if __name__ == "__main__":
    sys.exit(main())

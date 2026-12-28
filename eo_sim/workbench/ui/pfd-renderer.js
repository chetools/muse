// Full-Plant Process Flow Diagram: dual-SVG container-aware renderer
// (pure view over PlantSolution; solver/content untouched).
// The renderer generates and owns BOTH SVGs inside #pfd-pane (falling back
// to #pfd-viewport), so index.html PFD markup changes cannot break it.
import { STREAM_GEO, UNITS, AUX_GLYPHS, STREAM_INFO, UTILITY_STUBS, TAG_POS,
  PFD_LAYOUTS, UNIT_GRID, UNIT_SHORT, STREAM_ENDPOINTS, SEMANTIC_STREAMS, SECTION_RECTS }
  from "../data/pfd-geometry.js";
import { fmt, fmtUSD } from "../data/formatters.js";
import { state, getScenario } from "./state.js";

  let tagMode = "All", pinnedKey = null, previewKey = null, suppressKey = null;
  let enterTimer = null, leaveTimer = null;
  let pfdLayout = "stacked", pfdResizeObserver = null, spotlight = null;
  let currentView = { mode: "fit", sec: null };

  // W8 canonical 5-layer interaction state (single source of truth).
  const INITIAL_INTERACTION_STATE = {
    hoverSource: null, hoveredUnit: null, hoveredStream: null,
    hoveredMetric: null, hoveredValue: null, hoveredRole: null,
    secondaryFreeUnit: null, pinnedUnit: null, draggingSlider: null,
    activeFreeUnits: []
  };
  let interactionState = { ...INITIAL_INTERACTION_STATE, activeFreeUnits: [] };
  let activeFreeSource = "auto", activeFreeScenario = null;

  const ALL_UNITS = [
    ...UNITS.map(u => ({ tag: u.id, owner: u.id, kind: u.kind, label: u.label })),
    ...AUX_GLYPHS.map(a => ({ tag: a.tag, owner: a.owner, kind: a.kind, label: a.tag }))
  ];
  const KPI_UNIT = {
    S_C: "R-401", sec: "R-401", coking: "R-401", SN: "R-402", sn: "R-402",
    T_hotspot: "R-403", T_R403: "R-403", hotspot: "R-403", conv_sp: "R-403",
    margin: "R-403", conv: "R-403",
    phi: "SP-401", inerts: "SP-401", y_inerts: "SP-401", purge: "SP-401",
    purgeLoss: "SP-401",
    surge: "C-404", surge_margin: "C-404", c404_MW: "C-404", compMW: "C-404",
    recycle: "SP-401",
    RR: "T-402", flood: "T-402", jet_flood: "T-402", spec: "T-402",
    water: "T-402", steam: "E-411",
    x_MeOH_wt: "T-402", x_H2O_wt: "T-402", x_target: "T-402",
    F_tpd: "E-404", product: "T-402", P_loop: "V-402", T_flash: "V-402",
    comp: "C-404", h2o: "T-402", steamCost: "E-411"
  };
  const KPI_META = {
    margin: ["Margin", sol => "$" + fmt(sol.margin_hr * 8000 / 1e6, 1) + "MM/yr"],
    hotspot: ["Hot-Spot", sol => fmt(sol.T_hotspot, 1) + " \u00b0C"],
    conv: ["Conv.", sol => fmt(sol.conv_sp, 1) + "%"],
    inerts: ["Inerts", sol => fmt(sol.y_inerts, 1) + " mol%"],
    flood: ["Jet Flood", sol => fmt(sol.jet_flood, 1) + "%"],
    water: ["H2O wt%", sol => fmt(sol.x_H2O_wt, 3) + " wt%"],
    steam: ["Steam", sol => fmtUSD(sol.t402_steam_hr)],
    compMW: ["Comp.", sol => fmt(sol.c404_MW + sol.makeup_MW, 1) + " MW"],
    surge: ["Surge", sol => fmt(sol.surge_margin, 1) + "%"],
    purgeLoss: ["Purge", sol => fmtUSD(sol.purge_loss_hr)],
    h2o: ["H2O wt%", sol => fmt(sol.x_H2O_wt, 3) + " wt%"],
    comp: ["Comp.", sol => fmt(sol.c404_MW + sol.makeup_MW, 1) + " MW"]
  };
  const KPI_STREAM = { phi: "purge", purge: "purge", purgeLoss: "purge",
    inerts: "recycle", y_inerts: "recycle", recycle: "recycle",
    water: "product", h2o: "product", product: "product",
    F_tpd: "product", x_MeOH_wt: "product", spec: "product" };

  function unitPos(layout, tag) {
    const g = UNIT_GRID[tag], s = layout.sections[g.sec];
    return { x: s.x + layout.colX[g.col], y: s.y + layout.rowY[g.row], sec: g.sec, col: g.col, row: g.row };
  }
  const pts = a => a.map(p => p.join(",")).join(" L");
  const pathOf = a => "M" + pts(a);

  function routePoints(sid, layout, kind) {
    const [from, to] = STREAM_ENDPOINTS[sid];
    const S = layout.sections, bw = layout.boxW / 2, bh = layout.boxH / 2;
    const lane = { s03: -12, s05: 12, s33: -10, s34: 10, s40: -10, s41: 10,
      s31: -7, s45: 7, s38: -7, s46: 7, s27: -8, s28: 8 }[sid] || 0;
    if (sid === "s15" || sid === "s25") {
      const a = unitPos(layout, from), b = unitPos(layout, to);
      if (kind === "stacked") {
        const ax = layout.arrowX;
        return [[a.x - bw, a.y], [ax, a.y], [ax, b.y], [b.x - bw, b.y]];
      }
      const secA = S[UNIT_GRID[from].sec], secB = S[UNIT_GRID[to].sec];
      const gy = secA.y + layout.bottomLane, ax = secB.x + layout.arrowX;
      return [[a.x, a.y + bh], [a.x, gy], [ax, gy], [ax, b.y], [b.x - bw, b.y]];
    }
    if (sid === "s12") { const a = unitPos(layout, from);
      return [[a.x - bw, a.y + 12], [layout.arrowX + (kind === "wide" ? S.A.x : 0), a.y + 12]]; }
    if (sid === "s24") { const a = unitPos(layout, from), b = unitPos(layout, to);
      const gy = S.B.y + layout.bottomLane - 14;
      return [[a.x - 12, a.y + bh], [a.x - 12, gy], [b.x, gy], [b.x, b.y + bh]]; }
    if (sid === "s26") { const a = unitPos(layout, from);
      const gy = S.B.y + layout.bottomLane;
      return [[a.x + 14, a.y + bh], [a.x + 14, gy], [S.B.x + S.B.w - 6, gy]]; }
    if (sid === "s35") { const a = unitPos(layout, from), b = unitPos(layout, to);
      const gy = S.C.y + layout.bottomLane, cx = (unitPos(layout, "P-403").x + unitPos(layout, "E-411").x) / 2;
      return [[a.x, a.y + bh], [a.x, gy], [cx, gy], [cx, b.y], [b.x - bw, b.y]]; }
    if (!from || !to) {
      const tag = from || to, p = unitPos(layout, tag), sec = S[p.sec];
      if (sid === "s01") return [[sec.x + 6, p.y], [p.x - bw, p.y]];
      if (sid === "s04") return [[p.x + 16, sec.y + 6], [p.x + 16, p.y - bh]];
      if (sid === "s07") return [[p.x - 16, sec.y + 6], [p.x - 16, p.y - bh]];
      if (sid === "s13") return [[p.x, p.y + bh], [p.x, sec.y + sec.h - 6]];
      if (sid === "s14") return [[p.x + 32, sec.y + sec.h - 6], [p.x + 32, p.y + bh]];
      if (sid === "s32") return [[p.x + 16, p.y - bh], [p.x + 16, sec.y + 6]];
      if (sid === "s43") return [[p.x + bw, p.y], [sec.x + sec.w - 6, p.y]];
      if (sid === "s44") return [[p.x, p.y + bh], [p.x, sec.y + sec.h - 6]];
      return [[p.x, p.y], [p.x + bw + 18, p.y]];
    }
    const a = unitPos(layout, from), b = unitPos(layout, to);
    if (a.y === b.y) {
      const dir = b.x > a.x ? 1 : -1;
      return [[a.x + dir * bw, a.y + lane], [b.x - dir * bw, b.y + lane]];
    }
    if (a.x === b.x) {
      const dir = b.y > a.y ? 1 : -1;
      return [[a.x + lane, a.y + dir * bh], [b.x + lane, b.y - dir * bh]];
    }
    const midY = S[a.sec].y + layout.midLane + lane;
    const aDir = b.y > a.y ? 1 : -1;
    return [[a.x + lane, a.y + aDir * bh], [a.x + lane, midY],
            [b.x - lane, midY], [b.x - lane, b.y - aDir * bh]];
  }

  function tagPoint(points) {
    let total = 0; const segs = [];
    for (let i = 1; i < points.length; i++) {
      const len = Math.hypot(points[i][0] - points[i-1][0], points[i][1] - points[i-1][1]);
      segs.push(len); total += len;
    }
    let want = total / 2;
    for (let i = 0; i < segs.length; i++) {
      if (want <= segs[i] || i === segs.length - 1) {
        const t = segs[i] ? Math.min(1, want / segs[i]) : 0;
        return [points[i][0] + (points[i+1][0] - points[i][0]) * t,
                points[i][1] + (points[i+1][1] - points[i][1]) * t];
      }
      want -= segs[i];
    }
    return points[0];
  }

  // Focus PFD: derive a taller panoramic layout (same A->B->C topology,
  // rows spread vertically) so the wide SVG fills the tall pane instead
  // of letterboxing at ~51% of pane height (W6-26).
  let focusWideH = 0, focusWideLayout = null, rebuildingWide = false;
  function makeWideLayout(H) {
    const base = PFD_LAYOUTS.wide, sections = {};
    for (const [sec, v] of Object.entries(base.sections))
      sections[sec] = { ...v, h: H - 16 };
    return { ...base, h: H, viewBox: `0 0 1320 ${H}`, sections,
      rowY: { 0: Math.round(H * 0.167), 1: Math.round(H * 0.458),
              2: Math.round(H * 0.76) },
      midLane: Math.round(H * 0.61), bottomLane: Math.round(H * 0.90) };
  }
  function effectiveLayout(kind) {
    return (kind === "wide" && focusWideLayout) ? focusWideLayout
      : PFD_LAYOUTS[kind];
  }


  // ---- ISO 10628 parameterized equipment silhouettes (W8) ----
  // Git-history check: pre-W5 renderer (8e7df7ad) used a different
  // 2480-wide geometry with no verbatim-restorable dual-SVG symbols,
  // and 09f2c985 has no pfd-renderer.js; symbols are parameterized
  // inside each unit's frozen [x,x+w]x[y,y+h] slot instead.
  const r1 = v => Math.round(v * 10) / 10;
  function isoClass(tag) {
    if (tag.startsWith("VLV-")) return "valve";
    if (tag.startsWith("T-")) return "column";
    if (tag.startsWith("R-")) return "reactor";
    if (tag.startsWith("C-")) return "compressor";
    if (tag.startsWith("E-")) return "exchanger";
    if (tag.startsWith("P-")) return "pump";
    if (tag.startsWith("MX-")) return "mixer";
    if (tag.startsWith("SP-")) return "splitter";
    if (tag.startsWith("V-")) return "vessel";
    return "vessel";
  }
  function domedPath(cx, cy, bw, bh, dome) {
    const x0 = cx - bw / 2, x1 = cx + bw / 2, y0 = cy - bh / 2, y1 = cy + bh / 2;
    return `M${r1(x0)},${r1(y0 + dome)} A${r1(bw / 2)},${dome} 0 0 1 ${r1(x1)},${r1(y0 + dome)}`
      + ` L${r1(x1)},${r1(y1 - dome)} A${r1(bw / 2)},${dome} 0 0 1 ${r1(x0)},${r1(y1 - dome)} Z`;
  }
  function isoSymbol(tag, kind, x, y, w, h) {
    const cx = x + w / 2, cy = y + h / 2, cls = isoClass(tag);
    const B = d => `<path class="pfd-sym-body glyph-outline" data-iso-body="${cls}" d="${d}"/>`;
    const D = d => `<path class="pfd-sym-detail glyph-internal" d="${d}"/>`;
    if (cls === "column") {
      const bw = Math.min(w * 0.62, 42), bh = h - 1;
      let trays = "";
      [0.30, 0.45, 0.60, 0.75].forEach((f, i) => {
        const ty = cy - bh / 2 + bh * f, dir = i % 2 ? -1 : 1;
        const sx = cx - dir * bw / 2, ex = cx + dir * bw * 0.22;
        trays += `M${r1(sx)},${r1(ty)} L${r1(ex)},${r1(ty)} L${r1(ex)},${r1(ty + 4)} `;
      });
      return B(domedPath(cx, cy, bw, bh, 7)) + D(trays);
    }
    if (cls === "reactor") {
      const bw = Math.min(w * 0.74, 52), bh = h - 4;
      const bt = cy - bh * 0.20, bb = cy + bh * 0.24;
      return B(domedPath(cx, cy, bw, bh, 7))
        + `<rect class="pfd-sym-detail pfd-hatch" x="${r1(cx - bw / 2 + 2)}" y="${r1(bt)}" width="${r1(bw - 4)}" height="${r1(bb - bt)}" fill="url(#iso-hatch-${kind})"/>`
        + D(`M${r1(cx - bw / 2)},${r1(bt)} L${r1(cx + bw / 2)},${r1(bt)} M${r1(cx - bw / 2)},${r1(bb)} L${r1(cx + bw / 2)},${r1(bb)}`);
    }
    if (cls === "compressor") {
      const bw = Math.min(w * 0.78, 54), bh = h * 0.62, m = tag === "C-404" ? -1 : 1;
      const pts = [[cx - m * bw / 2, cy - bh / 2], [cx + m * bw / 2, cy - bh * 0.27],
                   [cx + m * bw / 2, cy + bh * 0.27], [cx - m * bw / 2, cy + bh / 2]];
      return `<polygon class="pfd-sym-body glyph-outline" data-iso-body="compressor" points="${pts.map(q => q.map(r1).join(",")).join(" ")}"/>`
        + D(`M${r1(cx - m * bw * 0.28)},${r1(cy - bh * 0.34)} L${r1(cx + m * bw * 0.28)},${r1(cy - bh * 0.16)} M${r1(cx - m * bw * 0.28)},${r1(cy + bh * 0.34)} L${r1(cx + m * bw * 0.28)},${r1(cy + bh * 0.16)}`);
    }
    if (cls === "exchanger") {
      const r = Math.min(w, h) / 2 - 2;
      const z = [[-0.58, -0.38], [-0.18, 0.38], [0.22, -0.38], [0.58, 0.38]]
        .map(q => `${r1(cx + q[0] * r)},${r1(cy + q[1] * r)}`).join(" L");
      return `<circle class="pfd-sym-body glyph-outline" data-iso-body="exchanger" cx="${r1(cx)}" cy="${r1(cy)}" r="${r1(r)}"/>`
        + D(`M${z}`);
    }
    if (cls === "vessel") {
      const bw = Math.min(w * 0.58, 40), bh = h - 4;
      return B(domedPath(cx, cy, bw, bh, 7))
        + `<path class="pfd-sym-detail pfd-level-line" d="M${r1(cx - bw / 2 + 2)},${r1(cy + 7)} L${r1(cx + bw / 2 - 2)},${r1(cy + 7)}"/>`
        + D(`M${r1(cx - bw * 0.25)},${r1(cy + 11)} L${r1(cx + bw * 0.25)},${r1(cy + 11)}`);
    }
    if (cls === "pump") {
      const r = Math.min(w, h) * 0.34, py = cy - 3;
      return `<circle class="pfd-sym-body glyph-outline" data-iso-body="pump" cx="${r1(cx)}" cy="${r1(py)}" r="${r1(r)}"/>`
        + D(`M${r1(cx + r * 0.72)},${r1(py - r * 0.72)} L${r1(cx + r * 0.72)},${r1(y + 3)} L${r1(x + w - 4)},${r1(y + 3)}`
          + ` M${r1(cx - r * 0.8)},${r1(y + h - 3)} L${r1(cx + r * 0.8)},${r1(y + h - 3)}`
          + ` M${r1(cx - r * 0.45)},${r1(py + r * 0.89)} L${r1(cx - r * 0.45)},${r1(y + h - 3)}`
          + ` M${r1(cx + r * 0.45)},${r1(py + r * 0.89)} L${r1(cx + r * 0.45)},${r1(y + h - 3)}`);
    }
    if (cls === "valve") {
      const bw = Math.min(w * 0.72, 48), bh = h * 0.44, vy = cy + 7;
      const bow = `M${r1(cx - bw / 2)},${r1(vy - bh / 2)} L${r1(cx - bw / 2)},${r1(vy + bh / 2)} L${r1(cx)},${r1(vy)}`
        + ` L${r1(cx + bw / 2)},${r1(vy + bh / 2)} L${r1(cx + bw / 2)},${r1(vy - bh / 2)} L${r1(cx)},${r1(vy)} Z`;
      const dome = `M${r1(cx - 13)},${r1(cy - 8)} A13,10 0 0 1 ${r1(cx + 13)},${r1(cy - 8)} Z`;
      return B(bow) + B(dome) + D(`M${r1(cx)},${r1(cy - 8)} L${r1(cx)},${r1(vy)}`);
    }
    // mixer / splitter junction node with chevrons
    const r = Math.min(w, h) * 0.37;
    const chev = cls === "mixer"
      ? `M${r1(cx - r * 0.62)},${r1(cy - r * 0.5)} L${r1(cx - r * 0.1)},${r1(cy)} L${r1(cx - r * 0.62)},${r1(cy + r * 0.5)} M${r1(cx + r * 0.62)},${r1(cy - r * 0.5)} L${r1(cx + r * 0.1)},${r1(cy)} L${r1(cx + r * 0.62)},${r1(cy + r * 0.5)}`
      : `M${r1(cx - r * 0.1)},${r1(cy - r * 0.5)} L${r1(cx - r * 0.62)},${r1(cy)} L${r1(cx - r * 0.1)},${r1(cy + r * 0.5)} M${r1(cx + r * 0.1)},${r1(cy - r * 0.5)} L${r1(cx + r * 0.62)},${r1(cy)} L${r1(cx + r * 0.1)},${r1(cy + r * 0.5)}`;
    return `<circle class="pfd-sym-body glyph-outline" data-iso-body="${cls}" cx="${r1(cx)}" cy="${r1(cy)}" r="${r1(r)}"/>` + D(chev);
  }
  // Bridge each frozen box-edge pipe anchor inward to the unit centre;
  // the segment inside the white ISO silhouette is covered by the body,
  // so every visible pipe closes on the silhouette perimeter (<=4px).
  function drawPortStubs(layout, kind) {
    let html = `<g class="pfd-port-stubs">`;
    for (const sid of Object.keys(STREAM_ENDPOINTS)) {
      const [from, to] = STREAM_ENDPOINTS[sid];
      const points = routePoints(sid, layout, kind);
      const stub = (tag, pt) => {
        const c = unitPos(layout, tag);
        return `<path class="pfd-port-stub" data-stream="${sid}" d="M${r1(pt[0])},${r1(pt[1])} L${r1(c.x)},${r1(c.y)}"/>`;
      };
      if (from && UNIT_GRID[from]) html += stub(from, points[0]);
      if (to && UNIT_GRID[to]) html += stub(to, points[points.length - 1]);
    }
    return html + `</g>`;
  }

  function buildOneSvg(kind, layoutOverride) {
    const layout = layoutOverride || PFD_LAYOUTS[kind];
    const bw = layout.boxW, bh = layout.boxH;
    let html = `<defs>
      <marker id="arr-${kind}" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="5.5" markerHeight="5.5" orient="auto-start-reverse"><path d="M0,1 L10,5 L0,9 z" fill="#64748b"/></marker>
      <marker id="arr-active-${kind}" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M0,1 L10,5 L0,9 z" fill="#1456c8"/></marker>
      <marker id="arr-cont-ab-${kind}" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M0,1 L10,5 L0,9 z" fill="#1456c8"/></marker>
      <pattern id="iso-hatch-${kind}" width="7" height="7" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="7" height="7" fill="#f1f5f9"/><line x1="0" y1="0" x2="0" y2="7" stroke="#94a3b8" stroke-width="1.6"/></pattern>
      <marker id="arr-cont-bc-${kind}" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M0,1 L10,5 L0,9 z" fill="#475569"/></marker>
    </defs>`;
    for (const [sec, s] of Object.entries(layout.sections)) {
      const hx = kind === "stacked" ? layout.headerX : s.x + layout.headerX + 38;
      html += `<rect class="band-bg" data-section="${sec}" x="${s.x}" y="${s.y}" width="${s.w}" height="${s.h}" rx="12"/>`
        + `<path class="pfd-contour" d="M${s.x + s.w - 150},${s.y + s.h - 8} q60,-46 142,-30 M${s.x + s.w - 120},${s.y + s.h - 8} q48,-34 112,-22"/>`
        + `<text class="band-label" x="${hx}" y="${s.y + 28}">${kind === "wide" ? s.title.replace(" & SYNGAS", "") : s.title}</text>`;
    }
    // Continuation connectors: dashed routing + arrowheads + spec pill
    // labels (HANDOFF 6.1). Stacked arrows drop at x=54, titles at x=72;
    // wide flags sit at each exit section's top-right, clear of routing.
    if (kind === "stacked") {
      html += `<path class="pfd-continuation-path cont-ab" d="M54,226 L54,274" marker-end="url(#arr-cont-ab-${kind})"/>`
        + `<g class="pfd-continuation cont-ab"><rect x="72" y="242" width="272" height="20" rx="10"/><text x="208" y="256">Syngas Continuation A &#8594; B &#183; TO [B1]</text></g>`
        + `<path class="pfd-continuation-path cont-bc" d="M54,482 L54,530" marker-end="url(#arr-cont-bc-${kind})"/>`
        + `<g class="pfd-continuation cont-bc"><rect x="72" y="498" width="272" height="20" rx="10"/><text x="208" y="512">Crude MeOH Continuation B &#8594; C &#183; TO [C1]</text></g>`;
    } else {
      html += `<path class="pfd-continuation-path cont-ab" d="M426,24 L452,24" marker-end="url(#arr-cont-ab-${kind})"/>`
        + `<g class="pfd-continuation cont-ab"><rect x="308" y="14" width="118" height="20" rx="10"/><text x="367" y="28">TO [B1] &#183; 15</text></g>`
        + `<path class="pfd-continuation-path cont-bc" d="M866,24 L892,24" marker-end="url(#arr-cont-bc-${kind})"/>`
        + `<g class="pfd-continuation cont-bc"><rect x="748" y="14" width="118" height="20" rx="10"/><text x="807" y="28">TO [C1] &#183; 25</text></g>`;
    }
    html += `<g class="pfd-streams">`;
    for (const sid of Object.keys(STREAM_ENDPOINTS)) {
      const d = pathOf(routePoints(sid, layout, kind));
      const sem = Object.keys(SEMANTIC_STREAMS).find(k => SEMANTIC_STREAMS[k] === sid);
      html += `<path class="pipe" data-stream="${sid}"${sem ? ` data-stream-name="${sem}"` : ""} d="${d}" marker-end="url(#arr-${kind})"/>`;
      if (sem) html += `<path class="pfd-stream-glow" data-stream="${sem}" data-stream-id="${sid}" d="${d}"/>`;
      html += `<path class="pfd-stream-hit" data-stream="${sid}"${sem ? ` data-stream-name="${sem}"` : ""} d="${d}"/>`;
    }
    html += `</g>` + drawPortStubs(layout, kind) + `<g class="pfd-units">`;
    for (const u of ALL_UNITS) {
      const p = unitPos(layout, u.tag), x = p.x - bw / 2, y = p.y - bh / 2;
      html += `<g class="unit-group pfd-unit" data-unit="${u.owner}" data-unit-tag="${u.tag}" data-bind="${u.tag}" data-bind-box="${u.tag}" data-iso="${isoClass(u.tag)}" data-cx="${p.x}" data-cy="${p.y}" tabindex="0" role="button" aria-label="${u.tag} ${UNIT_SHORT[u.tag] || u.label} details">`
        + `<rect class="pfd-unit-hit" x="${x}" y="${y}" width="${bw}" height="${bh}" fill="transparent" stroke="none" pointer-events="all"/>`
        + `<rect class="sol-halo" data-halo="${u.tag}" x="${x}" y="${y}" width="${bw}" height="${bh}" rx="10" hidden/>`
        + isoSymbol(u.tag, kind, x, y, bw, bh)
        + `<g class="pfd-free-chip" hidden><rect x="${x + bw - 13}" y="${y + 2}" width="11" height="11" rx="3"/><text x="${x + bw - 7.5}" y="${y + 10.5}"></text></g>`
        + `<text class="unit-tag" x="${p.x}" y="${p.y - 1}">${u.tag}</text>`
        + `<text class="unit-sub" x="${p.x}" y="${p.y + 12}">${UNIT_SHORT[u.tag] || u.label}</text></g>`;
    }
    html += `</g><g class="pfd-stream-tags">`;
    for (const sid of Object.keys(STREAM_ENDPOINTS)) {
      const n = parseInt(sid.slice(1), 10);
      const [tx, ty] = tagPoint(routePoints(sid, layout, kind));
      html += `<g class="stream-tag" data-stream-tag="${sid}" tabindex="0" role="button" aria-label="Stream ${n} details">`
        + `<circle class="stream-tag-bg" cx="${tx}" cy="${ty}" r="9.5"/>`
        + `<text class="stream-tag-text" x="${tx}" y="${ty + 3.5}">${n}</text></g>`;
    }
    html += `</g><g class="pfd-telemetry" id="pfd-telemetry-${kind}"></g>`
      + `<g class="pfd-hover-beacon" id="${layout.beaconId}" hidden>`
      + `<rect class="pfd-secondary-ring" rx="10" hidden/><rect class="pfd-beacon-rect" rx="12"/><g class="pfd-callout"><rect class="pfd-callout-pill" rx="12"/><text class="pfd-callout-text"></text></g></g>`;
    return `<svg id="${layout.id}" class="pfd-svg pfd-svg-${kind}" viewBox="${layout.viewBox}" preserveAspectRatio="xMidYMid meet" role="img" aria-label="Methanol plant process flow diagram, ${kind} layout">${html}</svg>`;
  }

  function pfdContainer() {
    return document.getElementById("pfd-pane") || document.getElementById("pfd-viewport")
      || document.getElementById("pfd-card");
  }
  function layoutModeIsPfd() {
    const vals = [state.layoutMode, document.body?.dataset?.layoutMode,
      document.documentElement?.dataset?.layoutMode, pfdContainer()?.dataset?.layoutMode];
    if (vals.some(v => v === "pfd" || v === "focus-pfd" || v === "Focus PFD")) return true;
    const cls = (document.body?.className || "") + " " + (document.documentElement?.className || "");
    return /(^|\s)(layout-pfd|focus-pfd|pfd-focus)(\s|$)/.test(cls)
      || !!document.querySelector("#pfd-card.pfd-fullscreen");
  }
  function rebuildWideSvg() {
    const old = document.getElementById(PFD_LAYOUTS.wide.id);
    if (!old || rebuildingWide) return;
    rebuildingWide = true;
    try {
      const tpl = document.createElement("template");
      tpl.innerHTML = buildOneSvg("wide", effectiveLayout("wide"));
      const neu = tpl.content.firstElementChild;
      old.replaceWith(neu);
      wirePfdInteractions(neu);
      applyTagMode();
      refreshTagHighlight();
      if (state.lastSolution) renderPfdState(state.lastSolution);
      applyInteraction();
    } finally { rebuildingWide = false; }
  }
  function evaluatePfdLayout() {
    const box = pfdContainer(); if (!box) return;
    const r = box.getBoundingClientRect();
    const aspect = r.height > 0 ? r.width / r.height : 0;
    const focus = layoutModeIsPfd();
    if (focus && r.width > 0 && r.height > 0) {
      const desiredH = Math.max(440, Math.min(820,
        Math.round(1320 / Math.max(0.5, aspect))));
      if (!focusWideLayout || Math.abs(desiredH - focusWideH) > 36) {
        focusWideH = desiredH;
        focusWideLayout = makeWideLayout(desiredH);
        rebuildWideSvg();
      }
    } else if (!focus && focusWideLayout) {
      focusWideH = 0; focusWideLayout = null;
      rebuildWideSvg();
    }
    const next = (focus || aspect >= 1.22) ? "wide" : "stacked";
    pfdLayout = next;
    box.dataset.pfdLayout = next;
    box.classList.toggle("pfd-layout-wide", next === "wide");
    box.classList.toggle("pfd-layout-stacked", next === "stacked");
    for (const kind of ["stacked", "wide"]) {
      const svg = document.getElementById(PFD_LAYOUTS[kind].id);
      if (svg) svg.toggleAttribute("hidden", kind !== next);
    }
    applyViewBox();
    applyInteraction();
    syncOverlay();
  }

  const OVERLAY_EXPAND_ICON = `<svg class="pfd-expand-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
  function overlayHtml() {
    const viewBtn = (v, label) =>
      `<button type="button" class="pfd-overlay-btn" data-pfd-view="${v}" aria-pressed="${v === "all"}">${label}</button>`;
    return `<div class="pfd-overlay pfd-overlay-tl" id="pfd-orient-badge">Stack A/B/C</div>`
      + `<div class="pfd-overlay pfd-overlay-tr" role="toolbar" aria-label="PFD view controls">`
      + viewBtn("all", "All") + viewBtn("A", "A") + viewBtn("B", "B")
      + viewBtn("C", "C")
      + `<button type="button" class="pfd-overlay-btn" id="pfd-tags-btn" aria-pressed="true">Tags</button>`
      + `<button type="button" class="pfd-overlay-btn" id="pfd-expand-btn" aria-label="Expand PFD" title="Expand PFD">${OVERLAY_EXPAND_ICON}</button></div>`
      + `<div class="pfd-overlay pfd-overlay-bl pfd-legend" aria-label="PFD legend">`
      + `<span class="leg-item"><span class="pfd-leg-line leg-free"></span>Free Knob (X/Y/S)</span>`
      + `<span class="leg-item"><span class="pfd-leg-line leg-calc"></span>Metric Focus (Hover)</span>`
      + `<span class="leg-item"><span class="pfd-leg-line leg-iow"></span>IOW Warn</span>`
      + `<span class="leg-item"><span class="pfd-leg-line leg-sol"></span>SOL Danger</span></div>`
      + `<div class="pfd-overlay pfd-overlay-br pfd-selected-pill" id="pfd-selected-pill">Selected: Click unit to inspect</div>`;
  }
  function syncOverlay() {
    const badge = document.getElementById("pfd-orient-badge");
    if (badge) badge.textContent = pfdLayout === "wide"
      ? "Panoramic A\u2192B\u2192C" : "Stack A/B/C";
    document.querySelectorAll("[data-pfd-view]").forEach(b => {
      const on = currentView.mode === "fit" ? b.dataset.pfdView === "all"
        : b.dataset.pfdView === currentView.sec;
      b.classList.toggle("active", on);
      b.setAttribute("aria-pressed", String(on));
    });
    const tags = document.getElementById("pfd-tags-btn");
    if (tags) {
      tags.classList.toggle("active", tagMode !== "Off");
      tags.setAttribute("aria-pressed", String(tagMode !== "Off"));
    }
    const ex = document.getElementById("pfd-expand-btn");
    if (ex) ex.setAttribute("aria-pressed", String(layoutModeIsPfd()));
    const sel = document.getElementById("pfd-selected-pill");
    if (sel) {
      const tag = interactionState.pinnedUnit;
      sel.textContent = tag
        ? `Selected: ${tag}` + (UNIT_SHORT[tag] ? ` \u00b7 ${UNIT_SHORT[tag]}` : "")
        : "Selected: Click unit to inspect";
    }
  }
  function wirePfdOverlay(box) {
    box.querySelectorAll("[data-pfd-view]").forEach(b =>
      b.addEventListener("click", e => {
        e.stopPropagation();
        const rect = { all: SECTION_RECTS.fit, A: SECTION_RECTS.reformer,
          B: SECTION_RECTS.synthesis, C: SECTION_RECTS.refining }[b.dataset.pfdView];
        if (rect) { state.viewBox = { ...rect }; applyViewBox(); }
        syncOverlay();
      }));
    const tags = box.querySelector("#pfd-tags-btn");
    if (tags) tags.addEventListener("click", e => {
      e.stopPropagation();
      tagMode = tagMode === "Off" ? "All" : "Off";
      applyTagMode(); syncOverlay();
    });
    const ex = box.querySelector("#pfd-expand-btn");
    if (ex) ex.addEventListener("click", e => {
      e.stopPropagation();
      const target = document.querySelector(
        `.layout-pills [data-layout="${layoutModeIsPfd() ? "split" : "pfd"}"]`);
      if (target) target.click();
      else {
        document.documentElement.dataset.layoutMode =
          layoutModeIsPfd() ? "" : "pfd";
        evaluatePfdLayout();
      }
      requestAnimationFrame(() => { evaluatePfdLayout(); syncOverlay(); });
    });
  }

  function wirePfdInteractions(root) {
    root.querySelectorAll(".pfd-unit").forEach(el => {
      const key = "u:" + el.dataset.unitTag, tag = el.dataset.unitTag;
      const enter = () => { setInteractionHover({ hoverSource: "pfd_unit",
        hoveredUnit: tag, hoveredRole: "inspect" }); onEnter(key); };
      const leave = () => { clearInteractionHover("pfd_unit", tag); onLeave(key); };
      el.addEventListener("pointerdown", e => e.stopPropagation());
      el.addEventListener("pointerenter", enter);
      el.addEventListener("pointerleave", leave);
      el.addEventListener("click", e => {
        e.stopPropagation();
        onClickKey(key);
        if (pinnedKey === key) state.selectedUnit = el.dataset.unit;
        if (state.lastSolution) renderPfdState(state.lastSolution);
        else { syncOverlay(); applyInteraction(); }
      });
      el.addEventListener("keydown", e => {
        if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onClickKey(key); }
      });
      el.addEventListener("focus", enter);
      el.addEventListener("blur", leave);
    });
    const wireStream = (el, sid) => {
      const key = "s:" + sid;
      const enter = () => { setInteractionHover({ hoverSource: "pfd_stream",
        hoveredStream: sid, hoveredRole: "inspect" }); onEnter(key); };
      const leave = () => { clearInteractionHover("pfd_stream", sid); onLeave(key); };
      el.addEventListener("pointerdown", e => e.stopPropagation());
      el.addEventListener("pointerenter", enter);
      el.addEventListener("pointerleave", leave);
      el.addEventListener("click", e => { e.stopPropagation(); onClickKey(key); });
      el.addEventListener("keydown", e => {
        if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onClickKey(key); }
      });
      el.addEventListener("focus", enter);
      el.addEventListener("blur", leave);
    };
    root.querySelectorAll(".stream-tag").forEach(el => wireStream(el, el.dataset.streamTag));
    root.querySelectorAll(".pfd-stream-hit").forEach(el => wireStream(el, el.dataset.stream));
    root.querySelectorAll(".pfd-svg").forEach(svg =>
      svg.addEventListener("click", e => {
        if (pinnedKey && (e.target === svg || e.target.classList?.contains("band-bg"))) {
          e.stopPropagation(); unpin(); clearInteractionHover();
        }
      }));
  }

  function buildPfdSvg() {
    const box = pfdContainer(); if (!box) return;
    box.classList.add("pfd-pane");
    // Dual SVGs plus the 4 spec overlay clusters (HANDOFF 6.1): the
    // renderer owns the pane contents, overlays included (W6-10).
    box.innerHTML = buildOneSvg("stacked")
      + buildOneSvg("wide", effectiveLayout("wide")) + overlayHtml();
    wirePfdInteractions(box);
    wirePfdOverlay(box);
    ensureTagChrome();
    if (pfdResizeObserver) pfdResizeObserver.disconnect();
    if (typeof ResizeObserver !== "undefined") {
      pfdResizeObserver = new ResizeObserver(() => evaluatePfdLayout());
      pfdResizeObserver.observe(box);
      const card = document.getElementById("pfd-card");
      if (card && card !== box) pfdResizeObserver.observe(card);
    }
    if (!document.documentElement.dataset.pfdSpotWired) {
      document.documentElement.dataset.pfdSpotWired = "1";
      document.addEventListener("pointerover", onSpotPointerOver, true);
      document.addEventListener("pointerout", onSpotPointerOut, true);
      document.addEventListener("focusin", onSpotPointerOver, true);
      document.addEventListener("focusout", onSpotPointerOut, true);
      new MutationObserver(() => evaluatePfdLayout()).observe(document.documentElement,
        { attributes: true, attributeFilter: ["class", "data-layout-mode"] });
      if (document.body) new MutationObserver(() => evaluatePfdLayout()).observe(document.body,
        { attributes: true, attributeFilter: ["class", "data-layout-mode"] });
      window.addEventListener("layoutmodechange", evaluatePfdLayout);
      window.addEventListener("resize", evaluatePfdLayout);
      document.addEventListener("pointerup", () => requestAnimationFrame(evaluatePfdLayout), true);
      document.addEventListener("pointerover", onConsolePointerOver, true);
      document.addEventListener("pointerout", onConsolePointerOut, true);
      document.addEventListener("pointerdown", onConsolePointerDown, true);
      document.addEventListener("pointermove", onConsolePointerMove, true);
      document.addEventListener("input", onConsoleInput, true);
      window.addEventListener("pointerup", () => { if (interactionState.draggingSlider) clearSliderDragging(); }, true);
      document.addEventListener("keydown", e => {
        if (e.key === "Escape") resetInteractionState();
      });
    }
    applyTagMode();
    refreshTagHighlight();
    deriveActiveFreeParams();
    evaluatePfdLayout();
    applyInteraction();
  }

  // ---- 5-layer interaction state machine (W8) ----
  const PARAM_UNIT = { T_R403: "R-403", phi: "SP-401", RR: "T-402",
    Q_R: "E-411", T_CW: "E-407", T_flash: "V-402", P_loop: "C-404",
    R_rec: "C-404", a_cat: "R-403", SN: "R-402", S_C: "R-401",
    F_tpd: "E-404", x_target: "T-402", tray_k: "T-402" };
  function paramUnit(key, label) {
    if (label) {
      const hit = Object.keys(UNIT_GRID).find(t => label.includes(t));
      if (hit) return hit;
    }
    return PARAM_UNIT[key] || KPI_UNIT[key] || null;
  }
  function cleanParamLabel(v) {
    return String(v?.label || v?.key || "")
      .replace(/^Var\s*\d+(\s*\([^)]*\))?:\s*/, "")
      .replace(/\s*\((X|Y|SLICE)\)\s*$/, "").trim();
  }
  function scenarioFreeParams() {
    const sc = getScenario(); if (!sc) return [];
    return [[sc.xVar, "X"], [sc.yVar, "Y"], [sc.zVar, "S"]]
      .filter(([v]) => v && paramUnit(v.key, v.label))
      .map(([v, axis]) => ({ unit: paramUnit(v.key, v.label), axis,
        param: v.key, label: cleanParamLabel(v), varDef: v }));
  }
  function deriveActiveFreeParams() {
    const sc = getScenario();
    if (activeFreeSource === "api" && activeFreeScenario === sc?.id) return;
    activeFreeSource = "auto"; activeFreeScenario = sc?.id || null;
    interactionState.activeFreeUnits = scenarioFreeParams()
      .map(({ unit, axis, param, label }) => ({ unit, axis, param, label }));
  }
  const normStreamName = st => !st ? null
    : (SEMANTIC_STREAMS[st] ? st
      : (Object.keys(SEMANTIC_STREAMS).find(k => SEMANTIC_STREAMS[k] === st) || st));
  const streamSidOf = st => SEMANTIC_STREAMS[st] || st;

  function setActiveFreeParams(list) {
    activeFreeSource = "api";
    activeFreeScenario = getScenario()?.id || null;
    interactionState.activeFreeUnits = (Array.isArray(list) ? list : [])
      .map(e => typeof e === "string"
        ? { unit: paramUnit(e), axis: "X", param: e }
        : { unit: e.unit || e.unitTag || e.tag || paramUnit(e.param || e.key, e.label),
            axis: e.axis || "X", param: e.param || e.key || null,
            label: e.label || null })
      .filter(e => e.unit && UNIT_GRID[e.unit]);
    applyInteraction();
  }
  function setInteractionHover(h) {
    if (!h) return;
    const src = h.hoverSource || null;
    if ((src === "kpi" || src === "plot" || src === "slider")
        && previewKey && !pinnedKey) {
      previewKey = null; hidePopover(); refreshTagHighlight();
    }
    interactionState.hoverSource = src;
    interactionState.hoveredUnit = h.hoveredUnit || null;
    interactionState.hoveredStream = normStreamName(h.hoveredStream);
    interactionState.hoveredMetric = h.hoveredMetric || null;
    interactionState.hoveredValue = h.hoveredValue ?? null;
    interactionState.hoveredRole = h.hoveredRole
      || (src === "slider" ? "free"
        : (src === "kpi" || src === "plot") ? "calculated" : "inspect");
    interactionState.secondaryFreeUnit = h.secondaryFreeUnit || null;
    applyInteraction();
  }
  function clearInteractionHover(expectedSource, expectedKey) {
    const st = interactionState;
    if (expectedSource && st.hoverSource !== expectedSource) return;
    if (expectedKey != null) {
      const keys = [st.hoveredUnit, st.hoveredStream,
        streamSidOf(st.hoveredStream), st.hoveredMetric, st.draggingSlider];
      if (!keys.includes(expectedKey)) return;
    }
    st.hoverSource = st.hoveredUnit = st.hoveredStream = null;
    st.hoveredMetric = st.hoveredValue = st.hoveredRole = null;
    st.secondaryFreeUnit = null;
    applyInteraction();
  }
  function setSliderDragging(paramKey, unitTag, metricLabel, liveValue) {
    if (paramKey && typeof paramKey === "object") {
      const o = paramKey;
      paramKey = o.param || o.key || o.paramKey;
      unitTag = o.unit || o.unitTag; metricLabel = o.label || o.metric;
      liveValue = o.value ?? o.liveValue;
    }
    interactionState.draggingSlider = paramKey || "slider";
    setInteractionHover({ hoverSource: "slider",
      hoveredUnit: unitTag || paramUnit(paramKey, metricLabel),
      hoveredMetric: metricLabel || paramKey,
      hoveredValue: liveValue ?? null, hoveredRole: "free" });
  }
  function clearSliderDragging() {
    interactionState.draggingSlider = null;
    if (interactionState.hoverSource === "slider") clearInteractionHover("slider");
    else applyInteraction();
  }
  function resetInteractionState() {
    interactionState = { ...INITIAL_INTERACTION_STATE, activeFreeUnits: [] };
    activeFreeSource = "auto"; activeFreeScenario = null;
    pinnedKey = null; previewKey = null; suppressKey = null;
    hidePopover(); refreshTagHighlight();
    deriveActiveFreeParams();
    applyInteraction();
  }
  function getInteractionState() {
    return { ...interactionState,
      activeFreeUnits: interactionState.activeFreeUnits.map(e => ({ ...e })) };
  }
  // Backward-compatible wrapper: legacy callers spotlight a calculated
  // metric (KPI/plot); direct PFD hover uses setInteractionHover instead.
  function setSpotlight(tag, stream, metric) {
    if (!UNIT_GRID[tag]) return;
    setInteractionHover({
      hoverSource: metric?.hoverSource || "kpi", hoveredUnit: tag,
      hoveredStream: stream || KPI_STREAM[tag] || null,
      hoveredMetric: metric?.metricLabel
        || (metric?.metricId && KPI_META[metric.metricId]?.[0]) || null,
      hoveredValue: metric?.metricValue ?? null,
      hoveredRole: metric?.hoveredRole || "calculated",
      secondaryFreeUnit: metric?.secondaryFreeUnit || null });
  }
  function clearSpotlight() { clearInteractionHover(); }
  function drawSpotlight() { applyInteraction(); }

  function applyInteraction() {
    const st = interactionState;
    const dragging = !!st.draggingSlider;
    const source = dragging ? "slider" : st.hoverSource;
    const role = dragging ? "free" : st.hoveredRole;
    const target = st.hoveredUnit;
    const dimCalc = (source === "kpi" || source === "plot") && !!target;
    const sid = st.hoveredStream ? streamSidOf(st.hoveredStream) : null;
    spotlight = target ? { tag: target, stream: st.hoveredStream } : null;
    const freeMap = {};
    for (const e of st.activeFreeUnits) if (!freeMap[e.unit]) freeMap[e.unit] = e.axis;
    for (const kind of ["stacked", "wide"]) {
      const layout = effectiveLayout(kind);
      const svg = document.getElementById(layout.id); if (!svg) continue;
      svg.dataset.hoverSource = source || "";
      svg.dataset.role = role || "";
      svg.querySelectorAll(".pfd-unit").forEach(el => {
        const tag = el.dataset.unitTag;
        const on = !!target && tag === target;
        const secondary = !!st.secondaryFreeUnit && tag === st.secondaryFreeUnit && !on;
        el.classList.toggle("highlighted", on && source !== "pfd_unit");
        el.classList.toggle("is-calc", on && role === "calculated");
        el.classList.toggle("is-free", on && role === "free");
        el.classList.toggle("is-inspect", on && source === "pfd_unit");
        el.classList.toggle("hover-muted", dimCalc && !on && !secondary);
        el.classList.toggle("drag-muted", dragging && !on && !secondary);
        el.classList.toggle("pinned", st.pinnedUnit === tag);
        const chip = el.querySelector(".pfd-free-chip");
        if (chip) {
          chip.toggleAttribute("hidden", !freeMap[tag]);
          const t = chip.querySelector("text");
          if (t) t.textContent = freeMap[tag] || "";
        }
      });
      svg.querySelectorAll(".pipe").forEach(el => {
        const isStream = !!sid && el.dataset.stream === sid;
        el.classList.toggle("hover-muted", dimCalc && !isStream);
        el.classList.toggle("drag-muted", dragging && !isStream);
        el.classList.toggle("stream-preview", isStream && !!source);
      });
      svg.querySelectorAll(".pfd-stream-glow").forEach(el =>
        el.classList.toggle("pfd-stream-active",
          !!st.hoveredStream && el.dataset.stream === st.hoveredStream));
      svg.querySelectorAll(".pfd-port-stub").forEach(el =>
        el.classList.toggle("pfd-stub-active", !!sid && el.dataset.stream === sid));
      const beacon = svg.querySelector(".pfd-hover-beacon");
      if (!beacon) continue;
      const showBeacon = !!target && (dimCalc || role === "free");
      if (!showBeacon) { beacon.setAttribute("hidden", ""); continue; }
      const p = unitPos(layout, target), pad = 7;
      const rx = p.x - layout.boxW / 2 - pad, ry = p.y - layout.boxH / 2 - pad;
      const rw = layout.boxW + pad * 2, rh = layout.boxH + pad * 2;
      const rect = beacon.querySelector(".pfd-beacon-rect");
      rect.setAttribute("x", rx); rect.setAttribute("y", ry);
      rect.setAttribute("width", rw); rect.setAttribute("height", rh);
      rect.setAttribute("rx", 12);
      rect.setAttribute("class", "pfd-beacon-rect "
        + (role === "free" ? "beacon-free" : "beacon-calc"));
      const ring = beacon.querySelector(".pfd-secondary-ring");
      if (ring) {
        const sec = st.secondaryFreeUnit;
        if (source === "plot" && sec && sec !== target && UNIT_GRID[sec]) {
          const sp = unitPos(layout, sec);
          ring.setAttribute("x", sp.x - layout.boxW / 2 - 4);
          ring.setAttribute("y", sp.y - layout.boxH / 2 - 4);
          ring.setAttribute("width", layout.boxW + 8);
          ring.setAttribute("height", layout.boxH + 8);
          ring.removeAttribute("hidden");
        } else ring.setAttribute("hidden", "");
      }
      if (role === "free" && st.draggingSlider
          && state.values && Number.isFinite(state.values[st.draggingSlider])) {
        const info = scenarioFreeParams().find(e => e.param === st.draggingSlider);
        if (info) {
          const step = info.varDef?.step || 1;
          const dec = step < 0.1 ? 2 : step < 1 ? 1 : 0;
          st.hoveredValue = fmt(state.values[st.draggingSlider], dec)
            + (info.varDef?.unit ? " " + info.varDef.unit : "");
        }
      }
      let label = target + " \u00b7 " + (UNIT_SHORT[target] || "");
      if (st.hoveredMetric && st.hoveredValue != null && st.hoveredValue !== "")
        label = `${target} \u00b7 ${st.hoveredMetric}: ${st.hoveredValue}`
          + (role === "free" ? " \u00b7 FREE" : "");
      else if (st.hoveredMetric) label = `${target} \u00b7 ${st.hoveredMetric}`;
      const pillW = Math.max(96, label.length * 6.9 + 22), pillH = 24;
      const pillX = Math.max(4, Math.min(p.x - pillW / 2, layout.w - pillW - 4));
      const pillY = Math.max(4, Math.min(ry < 44 ? ry + rh + 8 : ry - pillH - 8,
        layout.h - pillH - 4));
      const pill = beacon.querySelector(".pfd-callout-pill");
      pill.setAttribute("x", pillX); pill.setAttribute("y", pillY);
      pill.setAttribute("width", pillW); pill.setAttribute("height", pillH);
      pill.setAttribute("class", "pfd-callout-pill "
        + (role === "free" ? "pill-free" : "pill-calc"));
      const text = beacon.querySelector(".pfd-callout-text");
      text.setAttribute("x", pillX + pillW / 2);
      text.setAttribute("y", pillY + 16);
      text.textContent = label;
      beacon.removeAttribute("hidden");
    }
    syncOverlay();
  }

  // ---- KPI / Plot hover delegation (outside the PFD) ----
  function spotTarget(el) {
    if (!el || !el.closest) return null;
    const t = el.closest("[data-kpi],[data-metric],[data-plot-unit],[data-bind],[data-bind-box],[data-unit-tag],[data-unit],[data-stream]");
    if (!t || t.closest(".pfd-svg") || t.closest("#pfd-pane")) return null;
    const v = t.dataset.kpi || t.dataset.metric || t.dataset.plotUnit
      || t.dataset.bind || t.dataset.bindBox || t.dataset.unitTag
      || t.dataset.unit || t.dataset.stream || "";
    const tile = t.closest(".kpi-chip, .calc-tile");
    const isPlot = !tile && !!t.closest(
      ".contour-panel, .strip-1x3, .matrix-3x3-wrap, #plot-stage, .plot-card");
    const meta = KPI_META[v];
    const metricLabel = tile?.querySelector(".calc-tile-label")?.textContent.trim()
      || (meta && meta[0]) || null;
    const metricValue = tile?.querySelector(".calc-tile-val")?.textContent.trim()
      || ((meta && state.lastSolution) ? meta[1](state.lastSolution) : null);
    const secondaryFreeUnit = isPlot
      ? (scenarioFreeParams().find(e => e.axis === "X")?.unit || null) : null;
    const base = { el: t, metricId: meta ? v : null, metricLabel, metricValue,
      hoverSource: isPlot ? "plot" : "kpi", secondaryFreeUnit };
    if (SEMANTIC_STREAMS[v]) return { tag: KPI_UNIT[v], stream: v, ...base };
    if (UNIT_GRID[v]) return { tag: v, stream: KPI_STREAM[v] || null, ...base };
    if (KPI_UNIT[v]) return { tag: KPI_UNIT[v], stream: KPI_STREAM[v] || null, ...base };
    const hit = Object.keys(UNIT_GRID).find(tag => v.includes(tag));
    return hit ? { tag: hit, stream: KPI_STREAM[hit] || null, ...base } : null;
  }
  function onSpotPointerOver(e) {
    const s = spotTarget(e.target);
    if (s && s.tag) setSpotlight(s.tag, s.stream, s);
  }
  function onSpotPointerOut(e) {
    const s = spotTarget(e.target);
    if (s && !(e.relatedTarget && s.el.contains(e.relatedTarget)))
      clearInteractionHover(s.hoverSource, s.tag);
  }

  // ---- 44px console slider hover/drag delegation (Layer 2) ----
  function consoleSliderInfo(e) {
    const cons = e.target?.closest?.("#variable-console");
    if (!cons) return null;
    let range = e.target.closest?.("input[type=range]");
    if (!range) {
      let node = e.target;
      for (let i = 0; i < 4 && node && node !== cons; i++, node = node.parentElement) {
        range = node.querySelector?.("input[type=range]");
        if (range) break;
      }
    }
    if (!range) return null;
    const ranges = [...cons.querySelectorAll("input[type=range]")];
    const vars = scenarioFreeParams();
    const info = vars[ranges.indexOf(range)] || vars[0];
    if (!info) return null;
    const raw = parseFloat(range.value);
    const step = info.varDef?.step || 1;
    const dec = step < 0.1 ? 2 : step < 1 ? 1 : 0;
    const value = Number.isFinite(raw)
      ? fmt(raw, dec) + (info.varDef?.unit ? " " + info.varDef.unit : "") : null;
    return { ...info, range, value };
  }
  function onConsolePointerOver(e) {
    if (interactionState.draggingSlider) return;
    const info = consoleSliderInfo(e);
    if (info) setInteractionHover({ hoverSource: "slider",
      hoveredUnit: info.unit, hoveredMetric: info.label,
      hoveredValue: info.value, hoveredRole: "free" });
  }
  function onConsolePointerOut(e) {
    if (interactionState.draggingSlider) return;
    const info = consoleSliderInfo(e);
    if (info && !(e.relatedTarget && info.range.parentElement?.contains(e.relatedTarget)))
      clearInteractionHover("slider", info.unit);
  }
  function onConsolePointerDown(e) {
    if (e.target.closest?.("button")) return;
    const info = consoleSliderInfo(e);
    if (info && e.target.closest?.(
        "input[type=range], .hover-track-wrap, .hover-track-rail, .fixed-row"))
      setSliderDragging(info.param, info.unit, info.label, info.value);
  }
  function onConsolePointerMove(e) {
    if (!interactionState.draggingSlider) return;
    const info = consoleSliderInfo(e);
    if (info) setSliderDragging(info.param, info.unit, info.label, info.value);
  }
  function onConsoleInput(e) {
    const info = consoleSliderInfo(e);
    if (!info) return;
    if (interactionState.draggingSlider)
      setSliderDragging(info.param, info.unit, info.label, info.value);
    else if (interactionState.hoverSource === "slider")
      setInteractionHover({ hoverSource: "slider", hoveredUnit: info.unit,
        hoveredMetric: info.label, hoveredValue: info.value, hoveredRole: "free" });
  }

  function refreshTagHighlight() {
    const pSid = pinnedKey && pinnedKey.startsWith("s:") ? pinnedKey.slice(2) : null;
    const vSid = previewKey && previewKey.startsWith("s:") ? previewKey.slice(2) : null;
    const pUnit = pinnedKey && pinnedKey.startsWith("u:") ? pinnedKey.slice(2) : null;
    const vUnit = previewKey && previewKey.startsWith("u:") ? previewKey.slice(2) : null;
    document.querySelectorAll(".pfd-svg").forEach(svg => {
      svg.querySelectorAll(".pipe").forEach(p => {
        p.classList.toggle("stream-pinned", p.dataset.stream === pSid);
        p.classList.toggle("stream-preview", !pSid && p.dataset.stream === vSid);
      });
      svg.querySelectorAll(".stream-tag").forEach(t => {
        t.classList.toggle("pinned", t.dataset.streamTag === pSid);
        t.classList.toggle("preview", !pSid && t.dataset.streamTag === vSid);
      });
      svg.querySelectorAll(".pfd-unit").forEach(t => {
        t.classList.toggle("pinned", t.dataset.unitTag === pUnit
          || t.dataset.unitTag === interactionState.pinnedUnit);
        t.classList.toggle("preview", !pUnit && t.dataset.unitTag === vUnit);
      });
    });
  }

  // ---- Full-screen PFD overlay + expandable docked height (Wave 3 T4) ----
  let pfdFullscreen = false, dockedHeightStep = 0, pfdFsExitTimer = null;
  const DOCKED_HEIGHTS = ["", "62vh", "82vh"];
  const EXPAND_ICON = `<svg class="pfd-expand-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
  function syncPfdChrome() {
    const btn = document.querySelector(".pfd-fullscreen-btn");
    if (btn) {
      btn.innerHTML = EXPAND_ICON + (pfdFullscreen ? " Exit Full Screen [F]" : " Focus PFD [F]");
      btn.setAttribute("aria-pressed", String(pfdFullscreen));
      btn.classList.toggle("active", pfdFullscreen);
    }
    const ex = document.querySelector(".pfd-expand-btn");
    if (ex) ex.innerHTML = EXPAND_ICON + (dockedHeightStep === 0 ? " Expand PFD" :
      dockedHeightStep === 1 ? " PFD height: tall" : " PFD height: max");
  }
  function setPfdFullscreen(on) {
    const card = document.getElementById("pfd-card");
    if (!card || on === pfdFullscreen) { syncPfdChrome(); return; }
    pfdFullscreen = on;
    document.documentElement.dataset.layoutMode = on ? "pfd" : "";
    if (typeof evaluatePfdLayout === "function") requestAnimationFrame(evaluatePfdLayout);
    if (on) {
      if (pfdFsExitTimer) { clearTimeout(pfdFsExitTimer); pfdFsExitTimer = null; }
      // Paint one frame at opacity 0 with the transition disabled, force
      // reflow, then enable the 120ms transition to opacity 1. Without
      // this the transition runs from the docked opacity and only dips.
      card.classList.add("pfd-fullscreen", "pfd-fs-pre");
      card.classList.remove("pfd-fs-visible");
      document.documentElement.classList.add("pfd-fs-open");
      void card.offsetWidth;
      requestAnimationFrame(() => {
        card.classList.remove("pfd-fs-pre");
        card.classList.add("pfd-fs-visible");
      });
    } else {
      // Symmetric ~120ms fade-out, then drop the overlay classes.
      card.classList.remove("pfd-fs-visible", "pfd-fs-pre");
      pfdFsExitTimer = setTimeout(() => {
        pfdFsExitTimer = null;
        if (!pfdFullscreen) {
          card.classList.remove("pfd-fullscreen");
          document.documentElement.classList.remove("pfd-fs-open");
        }
      }, 130);
    }
    syncPfdChrome();
  }
  function ensurePfdChrome() {
    const tb = document.querySelector(".pfd-toolbar");
    if (tb && !tb.querySelector(".pfd-fullscreen-btn")) {
      const spacer = tb.querySelector(".spacer");
      const fsBtn = document.createElement("button");
      fsBtn.className = "pill pfd-fullscreen-btn"; fsBtn.type = "button";
      fsBtn.title = "Full-screen flowsheet (F toggles, Esc exits)";
      fsBtn.addEventListener("click", () => setPfdFullscreen(!pfdFullscreen));
      const exBtn = document.createElement("button");
      exBtn.className = "pill pfd-expand-btn"; exBtn.type = "button";
      exBtn.title = "Expand the docked flowsheet height";
      exBtn.addEventListener("click", () => {
        dockedHeightStep = (dockedHeightStep + 1) % DOCKED_HEIGHTS.length;
        const vp = document.getElementById("pfd-viewport");
        if (vp) vp.style.height = DOCKED_HEIGHTS[dockedHeightStep];
        syncPfdChrome();
      });
      tb.insertBefore(exBtn, spacer);
      tb.insertBefore(fsBtn, spacer);
    }
    const vp = document.getElementById("pfd-viewport");
    if (vp && !vp.dataset.pfdFsWired) {
      vp.dataset.pfdFsWired = "1";
      let downAt = null;
      vp.addEventListener("pointerdown", e => {
        downAt = { x: e.clientX, y: e.clientY, t: Date.now() };
      });
      vp.addEventListener("pointerup", e => {
        // A plain click (not a pan drag, not a unit/stream inspection)
        // on the docked canvas expands to full screen.
        if (pfdFullscreen || !downAt) return;
        const moved = Math.hypot(e.clientX - downAt.x, e.clientY - downAt.y);
        const dt = Date.now() - downAt.t;
        downAt = null;
        if (moved > 6 || dt > 600) return;
        if (e.target.closest(".pfd-unit, .stream-tag, button")) return;
        setPfdFullscreen(true);
      });
    }
    if (!document.documentElement.dataset.pfdFsKeys) {
      document.documentElement.dataset.pfdFsKeys = "1";
      document.addEventListener("keyup", e => {
        if (e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
        const t = e.target;
        if (t && (t.isContentEditable ||
            /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName || ""))) return;
        if (e.key === "Escape" && pfdFullscreen) setPfdFullscreen(false);
        else if (e.key === "f" || e.key === "F") setPfdFullscreen(!pfdFullscreen);
      });
    }
    syncPfdChrome();
  }

  function ensureTagChrome() {
    ensurePfdChrome();
    const tb = document.querySelector(".pfd-toolbar");
    if (tb && !tb.querySelector(".stream-tag-toggle")) {
      const wrap = document.createElement("span");
      wrap.className = "stream-tag-toggle";
      wrap.innerHTML = `<span class="stream-tag-toggle-label">Stream tags:</span>` +
        ["Auto", "All", "Off"].map(m =>
          `<button class="pill stream-tag-mode${m === tagMode ? " active" : ""}" data-tag-mode="${m}" type="button">${m}</button>`).join("");
      tb.insertBefore(wrap, tb.querySelector(".spacer"));
      wrap.querySelectorAll("[data-tag-mode]").forEach(b => b.addEventListener("click", () => {
        tagMode = b.dataset.tagMode; applyTagMode();
      }));
    }
    if (!document.getElementById("pfd-stream-popover")) {
      const pop = document.createElement("div");
      pop.id = "pfd-stream-popover"; pop.className = "pfd-popover"; pop.hidden = true;
      pop.setAttribute("role", "dialog");
      document.body.appendChild(pop);
      pop.addEventListener("click", e => {
        e.stopPropagation();
        if (e.target.closest(".pfd-pop-close")) unpin();
      });
      document.addEventListener("click", e => {
        if (pinnedKey && !e.target.closest(".stream-tag") &&
            !e.target.closest(".pfd-unit") && !e.target.closest("#pfd-stream-popover")) unpin();
      });
      document.addEventListener("keydown", e => { if (e.key === "Escape") resetInteractionState(); });
    }
  }

  function applyTagMode() {
    document.querySelectorAll(".pfd-svg").forEach(svg =>
      svg.classList.toggle("stream-tags-off", tagMode === "Off"));
    document.querySelectorAll("[data-tag-mode]").forEach(b =>
      b.classList.toggle("active", b.dataset.tagMode === tagMode));
    if (tagMode === "Off" && pinnedKey && pinnedKey.startsWith("s:")) unpin();
    if (tagMode === "Off" && previewKey && previewKey.startsWith("s:")) {
      previewKey = null; hidePopover(); refreshTagHighlight();
    }
  }

  function onEnter(key) {
    clearTimeout(leaveTimer);
    if (pinnedKey || key === suppressKey) return;
    if (tagMode === "Off" && key.startsWith("s:")) return;
    clearTimeout(enterTimer);
    enterTimer = setTimeout(() => { previewKey = key; showPopover(key, false); refreshTagHighlight(); }, 100);
  }
  function onLeave(key) {
    clearTimeout(enterTimer);
    if (suppressKey === key) suppressKey = null;
    if (pinnedKey) return;
    clearTimeout(leaveTimer);
    leaveTimer = setTimeout(() => {
      if (!pinnedKey && previewKey === key) { previewKey = null; hidePopover(); refreshTagHighlight(); }
    }, 120);
  }
  function onClickKey(key) {
    clearTimeout(enterTimer); clearTimeout(leaveTimer);
    if (pinnedKey === key) { unpin(); suppressKey = key; return; }
    pinnedKey = key; previewKey = null; suppressKey = null;
    interactionState.pinnedUnit = key.startsWith("u:") ? key.slice(2) : null;
    showPopover(key, true); refreshTagHighlight(); applyInteraction();
  }
  function unpin() {
    pinnedKey = null; previewKey = null;
    interactionState.pinnedUnit = null;
    hidePopover(); refreshTagHighlight(); applyInteraction();
  }
  function hidePopover() {
    const pop = document.getElementById("pfd-stream-popover");
    if (pop) { pop.hidden = true; pop.classList.remove("is-pinned"); }
  }
  const num = (v, d) => Number(v).toLocaleString("en-US",
    { minimumFractionDigits: d, maximumFractionDigits: d });
  const subChem = t => String(t)
    .replace(/C2H6/g, "C₂H₆").replace(/CH3OH/g, "CH₃OH").replace(/MeOH/g, "CH₃OH")
    .replace(/CH4/g, "CH₄").replace(/CO2/g, "CO₂").replace(/H2O/g, "H₂O")
    .replace(/H2/g, "H₂").replace(/N2/g, "N₂").replace(/O2/g, "O₂");
  const popRow = (k, v) => `<div class="pfd-pop-row"><span>${k}</span><b>${v}</b></div>`;
  const popHead = (title, pinned) =>
    `<div class="pfd-pop-head"><b>${title}</b>` +
    `<span class="pfd-pop-badge ${pinned ? "pinned" : "preview"}">${pinned ? "PINNED" : "PREVIEW"}</span>` +
    (pinned ? `<button class="pfd-pop-close" type="button" aria-label="Close">×</button>` : ``) + `</div>`;

  // Inlet/outlet stream ids per unit (live values come from STREAM_INFO + sol).
  const UNIT_IO = {
    "C-401": ["s01", "s02"], "E-401": ["s02", "s03"], "R-401": ["s05", "s06"],
    "R-402": ["s06", "s09"], "E-402": ["s09", "s10"], "V-401": ["s10", "s11"],
    "MX-401": ["s11", "s12"], "C-403": ["s15", "s16"], "MX-402": ["s17", "s18"],
    "R-403": ["s19", "s20"], "E-403B": ["s20", "s21"], "V-402": ["s22", "s23"],
    "SP-401": ["s23", "s27"], "C-404": ["s27", "s28"], "VLV-401": ["s24", "s25"],
    "T-401": ["s25", "s29"], "T-402": ["s35", "s36"], "E-404": ["s39", "s43"],
    "C-402": ["s07", "s08"], "E-405": ["s16", "s17"], "E-403A": ["s18", "s19"],
    "E-407": ["s21", "s22"], "E-408": ["s29", "s30"], "V-403": ["s30", "s31"],
    "P-401": ["s31", "s45"], "E-409": ["s33", "s34"], "E-410": ["s36", "s37"],
    "V-404": ["s37", "s38"], "P-402": ["s38", "s46"], "E-411": ["s40", "s41"],
    "P-403": ["s42", "s44"]
  };
  const AUX_META = {
    "C-402": ["Oxygen Compressor", "Centrifugal compressor", "Boosts ASU oxygen to ATR pressure."],
    "E-405": ["Make-Up Intercooler", "Shell-and-tube exchanger", "Cools compressed make-up syngas before the loop mixer."],
    "E-403A": ["Feed–Effluent Exchanger", "Shell-and-tube exchanger", "Preheats loop feed against hot converter effluent (paired with E-403B)."],
    "E-407": ["Effluent Condenser", "Shell-and-tube exchanger", "Condenses crude methanol ahead of the HP flash."],
    "E-408": ["T-401 Overhead Condenser", "Shell-and-tube exchanger", "Condenses topping-column overhead vapor."],
    "V-403": ["T-401 Reflux Drum", "Horizontal reflux drum", "Separates light-ends vent from T-401 reflux liquid."],
    "P-401": ["T-401 Reflux Pump", "Centrifugal pump", "Returns reflux liquid to the topping column."],
    "E-409": ["T-401 Reboiler", "Kettle reboiler (LP steam)", "Boils T-401 bottoms; topped crude leaves to T-402."],
    "E-410": ["T-402 Overhead Condenser", "Shell-and-tube exchanger", "Condenses refined-methanol overhead vapor."],
    "V-404": ["T-402 Reflux Drum", "Horizontal reflux drum", "Splits T-402 condensate into reflux and refined product."],
    "P-402": ["T-402 Reflux Pump", "Centrifugal pump", "Returns reflux liquid to the refining column."],
    "E-411": ["T-402 Reboiler", "Kettle reboiler (LP steam)", "Boils T-402 bottoms; wastewater leaves via P-403."],
    "P-403": ["Bottoms Pump", "Centrifugal pump", "Exports T-402 bottoms water to wastewater treatment."]
  };
  const KIND_NAME = {
    compressor: "Centrifugal compressor", exchanger: "Shell-and-tube exchanger",
    reactor: "Fixed-bed reactor", "reactor-bed": "Boiling-water reactor",
    vessel: "Vertical separator drum", column: "Tray distillation column",
    mixer: "Static mixer", splitter: "Flow splitter", valve: "Pressure let-down valve",
    pump: "Centrifugal pump", drum: "Horizontal reflux drum"
  };

  function unitMeta(tag) {
    const u = UNITS.find(x => x.id === tag);
    if (u) return { tag, name: u.label, type: KIND_NAME[u.kind] || u.kind,
                    desc: subChem(u.desc), sec: u.sec, kind: u.kind };
    const g = AUX_GLYPHS.find(x => x.tag === tag);
    const owner = g ? UNITS.find(x => x.id === g.owner) : null;
    const m = AUX_META[tag] || [tag, KIND_NAME[g?.kind] || "Equipment", ""];
    return { tag, name: m[0], type: m[1], desc: subChem(m[2]),
             sec: owner ? owner.sec : "–", kind: g ? g.kind : "" };
  }

  function unitStatus(tag, sol) {
    const st = sol?.sol || {};
    const map = { "R-403": st.hotspot, "SP-401": st.inerts, "C-404": st.surge,
      "R-401": st.coking, "R-402": st.sn,
      "T-402": (st.flood === "bad" || st.spec === "bad") ? "bad"
             : (st.flood === "warn" ? "warn" : st.spec) };
    const v = map[tag] || "ok";
    return v === "bad" ? ["bad", "SOL breach"] : v === "warn" ? ["warn", "IOW warning"] : ["ok", "Normal"];
  }

  function unitRows(meta, sol, scale) {
    const [inId, outId] = UNIT_IO[meta.tag] || [];
    const i = STREAM_INFO[inId], o = STREAM_INFO[outId];
    const tph = x => x.tpd * scale / 24;
    const rows = [];
    const [cls, label] = unitStatus(meta.tag, sol);
    rows.push(["Status", `<span class="pfd-pop-status ${cls}">${label}</span>`]);
    rows.push(["Equipment", meta.type]);
    const g = (k, dflt) => (sol && sol[k] != null ? sol[k] : dflt);
    if (meta.kind === "exchanger") {
      const reboiler = meta.tag === "E-409" || meta.tag === "E-411";
      const duty = reboiler
        ? tph(o) * 1000 / 3600 * 1050 / 1000
        : tph(i) * 1000 / 3600 * (i.phase === "L" ? 2.6 : 2.2) * Math.abs(o.T - i.T) / 1000;
      rows.push([reboiler ? "Duty (steam utility)" : "Duty", `≈ ${num(duty, 1)} MW`],
        ["T in / out", `${num(i.T, 0)} → ${num(o.T, 0)} °C`],
        ["P in", `${num(i.P, i.P < 10 ? 1 : 0)} bar`],
        ["Flow", `${num(tph(i), 1)} t/hr`]);
    } else if (meta.kind === "compressor") {
      const ratio = o.P / i.P, mDot = tph(i) * 1000 / 3600;
      const est = mDot * (8.314 / i.mw) * (i.T + 273) * 3.86 *
        (Math.pow(ratio, 0.259) - 1) / 0.75 / 1000;
      const power = meta.tag === "C-404" && sol?.c404_MW != null ? sol.c404_MW : est;
      rows.push(["Shaft power", `${meta.tag === "C-404" && sol ? "" : "≈ "}${num(power, 1)} MW`],
        ["Pressure ratio", num(ratio, 2)],
        ["Suction → discharge", `${num(i.P, 0)} → ${num(o.P, 0)} bar`],
        ["Discharge T", `${num(o.T, 0)} °C`],
        ["Flow", `${num(tph(i), 1)} t/hr`]);
      if (meta.tag === "C-404")
        rows.push(["Surge margin", `${num(g("surge_margin", 18), 1)}% (SOL ≥ 10%)`]);
    } else if (meta.tag === "R-401") {
      rows.push(["Steam/carbon S/C", `${num(g("S_C", 2.8), 2)} (floor 2.40)`],
        ["Specific energy", `${num(g("sec", 29.5), 1)} MMBtu/t`],
        ["Outlet T / P", `${num(o.T, 0)} °C · ${num(o.P, 0)} bar`],
        ["Feed flow", `${num(tph(i), 1)} t/hr`]);
    } else if (meta.tag === "R-402") {
      rows.push(["Stoich. number SN", `${num(g("SN", 2.05), 2)} (floor 2.00)`],
        ["Outlet T / P", `${num(o.T, 0)} °C · ${num(o.P, 0)} bar`],
        ["O₂ feed", `${num(tph(STREAM_INFO.s08), 1)} t/hr`],
        ["Effluent flow", `${num(tph(o), 1)} t/hr`]);
    } else if (meta.tag === "R-403") {
      rows.push(["T<sub>hot</sub>", `${num(g("T_hotspot", 255), 1)} °C (IOW 270 / SOL 300)`],
        ["Bed inlet T", `${num(i.T, 0)} °C`],
        ["Single-pass conv.", `${num(g("conv_sp", 22), 1)}%`],
        ["Loop P / ΔP bed", `${num(g("P_loop", 80), 0)} bar · ${num(i.P - o.P, 0)} bar`],
        ["Loop inerts", `${num(g("y_inerts", 8), 1)} mol%`],
        ["Catalyst", "Cu/ZnO/Al₂O₃ · age case-dependent"]);
    } else if (meta.kind === "vessel" || meta.kind === "drum") {
      const T = meta.tag === "V-402" ? g("T_flash", i.T) : i.T;
      const P = meta.tag === "V-402" ? g("P_loop", i.P) : i.P;
      rows.push(["T / P", `${num(T, 0)} °C · ${num(P, P < 10 ? 1 : 0)} bar`],
        ["Vapor fraction (feed)", num(i.vf, 2)],
        ["Vapor out", `${num(tph(o), 1)} t/hr`],
        ["Feed flow", `${num(tph(i), 1)} t/hr`]);
      if (meta.tag === "V-402")
        rows.push(["CH₃OH in vapor", `${num(g("y_meoh_v", 4), 1)} mol%`],
          ["Crude liquid out", `${num(tph(STREAM_INFO.s24), 1)} t/hr`]);
    } else if (meta.tag === "T-401") {
      rows.push(["Overhead / bottoms T", `${num(o.T, 0)} / ${num(STREAM_INFO.s33.T, 0)} °C`],
        ["Feed flow", `${num(tph(i), 1)} t/hr`],
        ["Reflux return", `${num(tph(STREAM_INFO.s45), 1)} t/hr`],
        ["Topped crude out", `${num(tph(STREAM_INFO.s35), 1)} t/hr`]);
    } else if (meta.tag === "T-402") {
      rows.push(["Stages", "60 (NRTL MESH)"],
        ["Reflux ratio R", num(g("RR", 1.2), 2)],
        ["Jet flood", `${num(g("jet_flood", 65), 0)}% (IOW 80 / SOL 85)`],
        ["Distillate purity", `${num(g("x_MeOH_wt", 99.85), 2)} wt% CH₃OH`],
        ["Water in product", `${num(g("x_H2O_wt", 0.1), 3)} wt% (max 0.100)`],
        ["Steam utility cost", sol?.t402_steam_hr != null ? `${fmtUSD(sol.t402_steam_hr)}/hr` : "–"],
        ["Product rate", `${num(g("F_tpd", 5000), 0)} t/day`]);
    } else if (meta.kind === "splitter") {
      const phi = g("phi", 3);
      rows.push(["Purge fraction φ", `${num(phi, 1)}% of flash vapor`],
        ["Loop inerts", `${num(g("y_inerts", 8), 1)} mol% (IOW 20 / SOL 24)`],
        ["Purge flow", `≈ ${num(tph(i) * phi / 100, 1)} t/hr`],
        ["Recycle flow", `≈ ${num(tph(i) * (1 - phi / 100), 1)} t/hr`]);
    } else if (meta.kind === "valve") {
      rows.push(["ΔP", `${num(i.P - o.P, 0)} bar (${num(i.P, 0)} → ${num(o.P, 0)})`],
        ["T in / out", `${num(i.T, 0)} → ${num(o.T, 0)} °C`],
        ["Flow", `${num(tph(i), 1)} t/hr`],
        ["Outlet vapor fraction", num(o.vf, 2)]);
    } else if (meta.kind === "pump") {
      const dP = o.P - i.P, mDot = tph(i) * 1000 / 3600;
      rows.push(["ΔP", `${num(dP, 1)} bar (${num(i.P, 1)} → ${num(o.P, 1)})`],
        ["Power", `≈ ${num(mDot / 800 * dP * 100 / 0.7, 0)} kW`],
        ["Flow", `${num(tph(i), 1)} t/hr`],
        ["T", `${num(i.T, 0)} °C`]);
    } else if (meta.kind === "mixer") {
      const second = meta.tag === "MX-401" ? STREAM_INFO.s14 : STREAM_INFO.s28;
      rows.push(["Inlet 1", `${num(i.T, 0)} °C · ${num(i.P, 0)} bar · ${num(tph(i), 1)} t/hr`],
        ["Inlet 2", `${num(second.T, 0)} °C · ${num(second.P, 0)} bar · ${num(tph(second), 1)} t/hr`],
        ["Outlet T / P", `${num(o.T, 0)} °C · ${num(o.P, 0)} bar`],
        ["Total out", `${num(tph(o), 1)} t/hr`]);
    } else if (i && o) {
      rows.push(["T in / out", `${num(i.T, 0)} → ${num(o.T, 0)} °C`],
        ["P in / out", `${num(i.P, 0)} → ${num(o.P, 0)} bar`],
        ["Flow", `${num(tph(i), 1)} t/hr`]);
    }
    return rows;
  }

  function showPopover(key, pinned, keepPos) {
    const pop = document.getElementById("pfd-stream-popover");
    if (!pop) return;
    const sol = state.lastSolution;
    const F = sol?.F_tpd;
    const scale = (F && F >= 2000) ? F / 5000 : 1;
    let anchor = null, html = "";
    if (key.startsWith("s:")) {
      const sid = key.slice(2), info = STREAM_INFO[sid];
      anchor = document.querySelector(`.pfd-svg:not([hidden]) .stream-tag[data-stream-tag="${sid}"]`);
      if (!anchor || !info) return;
      const n = parseInt(sid.slice(1), 10);
      const tpd = info.tpd * scale, tph = tpd / 24, kmol = tpd * 1000 / 24 / info.mw;
      const phase = { V: "Vapor", L: "Liquid", "2Φ": "Two-phase" }[info.phase] || info.phase;
      const comp = info.comp.split(" · ").map(c => {
        const i = c.lastIndexOf(" ");
        return popRow(subChem(c.slice(0, i)), `${c.slice(i + 1)} mol%`);
      }).join("");
      html = popHead(`Stream ${n} · ${info.name}`, pinned) +
        popRow("Route", `${info.from} → ${info.to}`) +
        popRow("Phase", phase) +
        popRow("T", `${num(info.T, 0)} °C`) +
        popRow("P", `${num(info.P, info.P < 10 ? 1 : 0)} bar`) +
        popRow("Mass flow", `${num(tph, 1)} t/hr · ${num(tpd, 0)} t/day`) +
        popRow("Molar flow", `${num(kmol, 0)} kmol/hr`) +
        popRow("Vapor fraction", num(info.vf, 2)) +
        `<div class="pfd-pop-comp">${comp}</div>`;
    } else {
      const tag = key.slice(2), meta = unitMeta(tag);
      anchor = document.querySelector(`.pfd-svg:not([hidden]) .pfd-unit[data-unit-tag="${tag}"]`);
      if (!anchor) return;
      html = popHead(`${tag} · ${meta.name}`, pinned) +
        `<div class="pfd-pop-desc">Section ${meta.sec} – ${meta.desc}</div>` +
        unitRows(meta, sol, scale).map(r => popRow(r[0], r[1])).join("");
    }
    pop.innerHTML = html;
    pop.classList.toggle("is-pinned", !!pinned);
    const wasHidden = pop.hidden;
    pop.hidden = false;
    if (keepPos && !wasHidden) {
      const h = pop.offsetHeight;
      const top = parseFloat(pop.style.top) || 12;
      if (top + h > window.innerHeight - 12)
        pop.style.top = Math.max(12, window.innerHeight - h - 12) + "px";
      return;
    }
    const r = anchor.getBoundingClientRect(), w = 276, h = pop.offsetHeight;
    let x = Math.min(Math.max(12, r.left + r.width / 2 - w / 2), window.innerWidth - w - 12);
    let y = r.bottom + 10;
    if (y + h > window.innerHeight - 12) y = Math.max(12, r.top - h - 10);
    // Never overlap the 4 overlay clusters (All|A|B|C|Tags, Stack
    // A/B/C, legend, Selected:) — shift clear of any intersected pill.
    document.querySelectorAll(".pfd-overlay").forEach(ov => {
      const o = ov.getBoundingClientRect();
      if (x < o.right && x + w > o.left && y < o.bottom && y + h > o.top) {
        y = (o.bottom + 6 + h <= window.innerHeight - 12)
          ? o.bottom + 6 : Math.max(12, o.top - h - 6);
      }
    });
    x = Math.min(Math.max(12, x), window.innerWidth - w - 12);
    y = Math.min(Math.max(12, y), window.innerHeight - h - 12);
    pop.style.left = x + "px"; pop.style.top = y + "px";
  }


  function applyViewBox() {
    const vb = state.viewBox || { x: 0, y: 0, w: 2480, h: 1575 };
    const secOf = vb.h < 700 && vb.w > 2000
      ? (vb.y < 200 ? "A" : vb.y < 700 ? "B" : "C") : null;
    currentView = secOf ? { mode: "section", sec: secOf } : { mode: "fit", sec: null };
    for (const kind of ["stacked", "wide"]) {
      const layout = effectiveLayout(kind);
      const svg = document.getElementById(layout.id); if (!svg) continue;
      if (currentView.mode === "section") {
        const s = layout.sections[currentView.sec];
        svg.setAttribute("viewBox", `${Math.max(0, s.x - 4)} ${Math.max(0, s.y - 4)} ${s.w + 8} ${s.h + 8}`);
      } else if (vb.w < 2400) {
        const scale = Math.max(0.22, vb.w / 2480);
        const w = layout.w * scale, h = layout.h * scale;
        const x = Math.max(0, Math.min((vb.x / 2480) * layout.w, layout.w - w));
        const y = Math.max(0, Math.min((vb.y / 1575) * layout.h, layout.h - h));
        svg.setAttribute("viewBox", `${x} ${y} ${w} ${h}`);
      } else svg.setAttribute("viewBox", layout.viewBox);
    }
  }

  function renderPfdState(sol) {
    if (!sol || !sol.sol) return;
    const sc = getScenario();
    const unitSolMap = {
      "R-403": sol.sol.hotspot, "SP-401": sol.sol.inerts, "C-404": sol.sol.surge,
      "T-402": (sol.sol.flood === "bad" || sol.sol.spec === "bad") ? "bad" : (sol.sol.flood === "warn" ? "warn" : "ok"),
      "R-401": sol.sol.coking, "R-402": sol.sol.sn
    };
    for (const kind of ["stacked", "wide"]) {
      const layout = effectiveLayout(kind);
      const svg = document.getElementById(layout.id); if (!svg) continue;
      // Layer 0 idle: NO permanent Active/Calculated borders or blue
      // loop pipes at rest (W8). Only live IOW/SOL alarms (Layer 1).
      svg.querySelectorAll(".pipe").forEach(p => {
        p.classList.remove("active-stream", "dimmed");
        p.setAttribute("marker-end", `url(#arr-${kind})`);
      });
      svg.querySelectorAll(".unit-group").forEach(g => {
        const st = unitSolMap[g.dataset.unitTag];
        g.classList.remove("scenario-active", "selected", "dimmed");
        g.dataset.alarm = (st === "warn" || st === "bad") ? st : "";
        g.classList.toggle("has-alarm", st === "warn" || st === "bad");
        g.classList.toggle("alarm-warn", st === "warn");
        g.classList.toggle("alarm-bad", st === "bad");
      });
      svg.querySelectorAll(".sol-halo").forEach(h => {
        const st = unitSolMap[h.dataset.halo];
        if (st === "warn" || st === "bad") {
          h.removeAttribute("hidden"); h.setAttribute("class", `sol-halo ${st}`);
        } else h.setAttribute("hidden", "");
      });
      const pillAt = (sec, dx, dy) => [layout.sections[sec].x + dx, layout.sections[sec].y + dy];
      const pills = [
        { at: pillAt("A", layout.sections.A.w - 92, 44), sec: "A", bind: "R-401",
          text: `S/C ${fmt(sol.S_C,2)} · ${fmt(sol.sec,1)} MMBtu/t`,
          cls: sol.sol.coking === "bad" ? "bad" : (sol.sol.coking === "warn" ? "warn" : "neutral") },
        { at: pillAt("B", layout.sections.B.w - 92, 44), sec: "B", bind: "R-403",
          text: `Thot ${fmt(sol.T_hotspot,1)}°C · X ${fmt(sol.conv_sp,1)}%`,
          cls: sol.sol.hotspot !== "ok" ? sol.sol.hotspot : "neutral" },
        { at: pillAt("B", kind === "stacked" ? layout.colX[2] : 150, kind === "stacked" ? 40 : 68), sec: "B", bind: "SP-401",
          text: `φ ${fmt(sol.phi,1)}% · Inerts ${fmt(sol.y_inerts,1)}%`,
          cls: sol.sol.inerts !== "ok" ? sol.sol.inerts : "neutral" },
        { at: pillAt("C", layout.sections.C.w - 110, 44), sec: "C", bind: "T-402",
          text: `R=${fmt(sol.RR,2)} · Flood ${fmt(sol.jet_flood,0)}%`,
          cls: sol.sol.flood !== "ok" ? sol.sol.flood : "neutral" },
        { at: pillAt("C", layout.sections.C.w - 110, kind === "stacked" ? 66 : layout.bottomLane), sec: "C", bind: "E-404",
          text: `S-43 ${fmt(sol.F_tpd,0)} tpd · ${fmt(sol.x_MeOH_wt,2)}%`,
          cls: sol.sol.spec === "bad" ? "bad" : "neutral" }
      ];
      const tel = svg.querySelector(".pfd-telemetry");
      if (tel) tel.innerHTML = pills.map(pl => {
        const w = Math.max(118, pl.text.length * 7.0 + 20);
        // Clamp inside the owning section's right edge (W6-28: the S-43
        // pill must never clip past Section C at 900x700 / 1280x800).
        const sec = layout.sections[pl.sec];
        const x = Math.max(sec.x + 6,
          Math.min(pl.at[0] - w / 2, sec.x + sec.w - w - 12));
        return `<g class="pfd-kpi-pill ${pl.cls}" data-bind="${pl.bind}" data-bind-box="${pl.bind}"><rect x="${x}" y="${pl.at[1] - 10}" width="${w}" height="20" rx="10"/><text x="${x + w / 2}" y="${pl.at[1] + 3.5}">${pl.text}</text></g>`;
      }).join("");
    }
    const badge = document.getElementById("pfd-active-badge");
    if (badge) badge.textContent = `Active Units: ${sc.activeUnits.join(", ")}`;
    const info = document.getElementById("unit-inline-info");
    const u = UNITS.find(x => x.id === (interactionState.pinnedUnit || state.selectedUnit)) || UNITS[9];
    if (info && u) info.innerHTML = `<b>${u.id} · ${u.label}</b> (Section ${u.sec}) – ${u.desc}`;
    if (pinnedKey) showPopover(pinnedKey, true, true);
    deriveActiveFreeParams();
    applyInteraction();
  }

export { buildPfdSvg, applyViewBox, renderPfdState,
  setActiveFreeParams, setInteractionHover, clearInteractionHover,
  setSliderDragging, clearSliderDragging, resetInteractionState,
  setSpotlight, clearSpotlight, getInteractionState };

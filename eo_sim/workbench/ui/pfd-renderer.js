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
    F_tpd: "E-404", product: "T-402", P_loop: "V-402", T_flash: "V-402"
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
    purgeLoss: ["Purge", sol => fmtUSD(sol.purge_loss_hr)]
  };
  const KPI_STREAM = { phi: "purge", purge: "purge", purgeLoss: "purge",
    inerts: "recycle", y_inerts: "recycle", recycle: "recycle",
    water: "product", product: "product",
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

  function buildOneSvg(kind, layoutOverride) {
    const layout = layoutOverride || PFD_LAYOUTS[kind];
    const bw = layout.boxW, bh = layout.boxH;
    let html = `<defs>
      <marker id="arr-${kind}" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="5.5" markerHeight="5.5" orient="auto-start-reverse"><path d="M0,1 L10,5 L0,9 z" fill="#64748b"/></marker>
      <marker id="arr-active-${kind}" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M0,1 L10,5 L0,9 z" fill="#1456c8"/></marker>
      <marker id="arr-cont-ab-${kind}" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M0,1 L10,5 L0,9 z" fill="#1456c8"/></marker>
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
    }
    html += `</g><g class="pfd-units">`;
    for (const u of ALL_UNITS) {
      const p = unitPos(layout, u.tag), x = p.x - bw / 2, y = p.y - bh / 2;
      html += `<g class="unit-group pfd-unit" data-unit="${u.owner}" data-unit-tag="${u.tag}" data-bind="${u.tag}" data-bind-box="${u.tag}" data-cx="${p.x}" data-cy="${p.y}" tabindex="0" role="button" aria-label="${u.tag} ${UNIT_SHORT[u.tag] || u.label} details">`
        + `<rect class="pfd-unit-hit" x="${x - 4}" y="${y - 4}" width="${bw + 8}" height="${bh + 8}"/>`
        + `<rect class="sol-halo" data-halo="${u.tag}" x="${x - 5}" y="${y - 5}" width="${bw + 10}" height="${bh + 10}" rx="12" hidden/>`
        + `<rect class="glyph-outline pfd-node-box" data-bind-box="${u.tag}" x="${x}" y="${y}" width="${bw}" height="${bh}" rx="9"/>`
        + `<rect class="pfd-node-accent sec-${p.sec.toLowerCase()}" x="${x}" y="${y + 7}" width="4" height="${bh - 14}" rx="2"/>`
        + `<text class="unit-tag" x="${p.x + 2}" y="${p.y - 2}">${u.tag}</text>`
        + `<text class="unit-sub" x="${p.x + 2}" y="${p.y + 13}">${UNIT_SHORT[u.tag] || u.label}</text></g>`;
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
      + `<rect class="pfd-beacon-rect" rx="12"/><g class="pfd-callout"><rect class="pfd-callout-pill" rx="12"/><text class="pfd-callout-text"></text></g></g>`;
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
      if (spotlight) drawSpotlight();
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
    if (spotlight) drawSpotlight();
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
      + `<span class="leg-item"><span class="pfd-leg-line leg-active"></span>Active</span>`
      + `<span class="leg-item"><span class="pfd-leg-line leg-calc"></span>Calculated</span>`
      + `<span class="leg-item"><span class="pfd-leg-line leg-iow"></span>IOW</span>`
      + `<span class="leg-item"><span class="pfd-leg-line leg-sol"></span>SOL</span></div>`
      + `<div class="pfd-overlay pfd-overlay-br pfd-selected-pill" id="pfd-selected-pill">Selected: R-403</div>`;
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
      const tag = state.selectedUnit || "R-403";
      sel.textContent = `Selected: ${tag}` +
        (UNIT_SHORT[tag] ? ` \u00b7 ${UNIT_SHORT[tag]}` : "");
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
      const key = "u:" + el.dataset.unitTag;
      el.addEventListener("pointerdown", e => e.stopPropagation());
      el.addEventListener("pointerenter", () => { onEnter(key); setSpotlight(el.dataset.unitTag, null); });
      el.addEventListener("pointerleave", () => { onLeave(key); clearSpotlight(); });
      el.addEventListener("click", e => {
        e.stopPropagation();
        state.selectedUnit = el.dataset.unit;
        syncOverlay();
        onClickKey(key);
        if (state.lastSolution) renderPfdState(state.lastSolution);
      });
      el.addEventListener("keydown", e => {
        if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onClickKey(key); }
      });
      el.addEventListener("focus", () => { onEnter(key); setSpotlight(el.dataset.unitTag, null); });
      el.addEventListener("blur", () => { onLeave(key); clearSpotlight(); });
    });
    root.querySelectorAll(".stream-tag").forEach(el => {
      const key = "s:" + el.dataset.streamTag;
      el.addEventListener("pointerdown", e => e.stopPropagation());
      el.addEventListener("pointerenter", () => onEnter(key));
      el.addEventListener("pointerleave", () => onLeave(key));
      el.addEventListener("click", e => { e.stopPropagation(); onClickKey(key); });
      el.addEventListener("keydown", e => {
        if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onClickKey(key); }
      });
      el.addEventListener("focus", () => onEnter(key));
      el.addEventListener("blur", () => onLeave(key));
    });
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
    }
    applyTagMode();
    refreshTagHighlight();
    evaluatePfdLayout();
    syncOverlay();
  }

  // ---- KPI / Plot hover spotlight ----
  function spotTarget(el) {
    if (!el || !el.closest) return null;
    const t = el.closest("[data-bind],[data-bind-box],[data-unit-tag],[data-unit],[data-kpi],[data-metric],[data-plot-unit],[data-stream]");
    if (!t || t.closest(".pfd-svg")) return null;
    const v = t.dataset.bind || t.dataset.bindBox || t.dataset.unitTag || t.dataset.unit
      || t.dataset.kpi || t.dataset.metric || t.dataset.plotUnit || t.dataset.stream || "";
    const tile = t.closest(".kpi-chip, .calc-tile");
    const metric = {
      metricId: KPI_META[v] ? v : null,
      metricLabel: tile?.querySelector(".calc-tile-label")?.textContent.trim() || null,
      metricValue: tile?.querySelector(".calc-tile-val")?.textContent.trim() || null
    };
    if (SEMANTIC_STREAMS[v]) return { tag: KPI_UNIT[v], stream: v, el: t, ...metric };
    if (UNIT_GRID[v]) return { tag: v, stream: KPI_STREAM[v] || null, el: t, ...metric };
    if (KPI_UNIT[v]) return { tag: KPI_UNIT[v], stream: KPI_STREAM[v] || null, el: t, ...metric };
    const hit = Object.keys(UNIT_GRID).find(tag => v.includes(tag));
    return hit ? { tag: hit, stream: KPI_STREAM[hit] || null, el: t } : null;
  }
  function onSpotPointerOver(e) {
    const s = spotTarget(e.target);
    if (s && s.tag) setSpotlight(s.tag, s.stream, s);
  }
  function onSpotPointerOut(e) {
    const s = spotTarget(e.target);
    if (s && !(e.relatedTarget && s.el.contains(e.relatedTarget))) clearSpotlight();
  }
  function setSpotlight(tag, stream, metric) {
    if (!UNIT_GRID[tag]) return;
    spotlight = { tag, stream: stream || KPI_STREAM[tag] || null,
      metricId: metric?.metricId || null,
      metricLabel: metric?.metricLabel || null,
      metricValue: metric?.metricValue || null };
    drawSpotlight();
  }
  function clearSpotlight() { spotlight = null; drawSpotlight(); }
  function drawSpotlight() {
    for (const kind of ["stacked", "wide"]) {
      const layout = effectiveLayout(kind);
      const svg = document.getElementById(layout.id); if (!svg) continue;
      svg.querySelectorAll(".pfd-unit").forEach(el => {
        const on = !!spotlight && el.dataset.unitTag === spotlight.tag;
        el.classList.toggle("highlighted", on);
        el.classList.toggle("hover-muted", !!spotlight && !on);
      });
      svg.querySelectorAll(".pipe").forEach(el =>
        el.classList.toggle("hover-muted", !!spotlight));
      svg.querySelectorAll(".pfd-stream-glow").forEach(el =>
        el.classList.toggle("pfd-stream-active",
          !!spotlight && !!spotlight.stream && el.dataset.stream === spotlight.stream));
      const beacon = svg.querySelector(".pfd-hover-beacon");
      if (!beacon) continue;
      if (!spotlight) { beacon.setAttribute("hidden", ""); continue; }
      const p = unitPos(layout, spotlight.tag), pad = 7;
      const rx = p.x - layout.boxW / 2 - pad, ry = p.y - layout.boxH / 2 - pad;
      const rw = layout.boxW + pad * 2, rh = layout.boxH + pad * 2;
      const rect = beacon.querySelector(".pfd-beacon-rect");
      rect.setAttribute("x", rx); rect.setAttribute("y", ry);
      rect.setAttribute("width", rw); rect.setAttribute("height", rh);
      rect.setAttribute("rx", 12);
      let label = spotlight.tag + " \u00b7 " + (UNIT_SHORT[spotlight.tag] || "");
      const meta = spotlight.metricId && KPI_META[spotlight.metricId];
      const mName = spotlight.metricLabel || (meta && meta[0]);
      const mVal = (meta && state.lastSolution)
        ? meta[1](state.lastSolution) : spotlight.metricValue;
      if (mName && mVal) label = `${spotlight.tag} \u00b7 ${mName}: ${mVal}`;
      const pillW = Math.max(96, label.length * 6.9 + 22), pillH = 24;
      const pillX = Math.max(4, Math.min(p.x - pillW / 2, layout.w - pillW - 4));
      const pillY = ry < 44 ? ry + rh + 8 : ry - pillH - 8;
      const pill = beacon.querySelector(".pfd-callout-pill");
      pill.setAttribute("x", pillX); pill.setAttribute("y", Math.max(4, Math.min(pillY, layout.h - pillH - 4)));
      pill.setAttribute("width", pillW); pill.setAttribute("height", pillH);
      const text = beacon.querySelector(".pfd-callout-text");
      text.setAttribute("x", pillX + pillW / 2);
      text.setAttribute("y", Math.max(4, Math.min(pillY, layout.h - pillH - 4)) + 16);
      text.textContent = label;
      beacon.removeAttribute("hidden");
    }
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
        t.classList.toggle("pinned", t.dataset.unitTag === pUnit);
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
      document.addEventListener("keydown", e => { if (e.key === "Escape") unpin(); });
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
    showPopover(key, true); refreshTagHighlight();
  }
  function unpin() {
    pinnedKey = null; previewKey = null; hidePopover(); refreshTagHighlight();
  }
  function hidePopover() {
    const pop = document.getElementById("pfd-stream-popover");
    if (pop) pop.hidden = true;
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
    const activeU = new Set(sc.activeUnits), activeS = new Set(sc.activeStreams);
    const unitSolMap = {
      "R-403": sol.sol.hotspot, "SP-401": sol.sol.inerts, "C-404": sol.sol.surge,
      "T-402": (sol.sol.flood === "bad" || sol.sol.spec === "bad") ? "bad" : (sol.sol.flood === "warn" ? "warn" : "ok"),
      "R-401": sol.sol.coking, "R-402": sol.sol.sn
    };
    for (const kind of ["stacked", "wide"]) {
      const layout = effectiveLayout(kind);
      const svg = document.getElementById(layout.id); if (!svg) continue;
      svg.querySelectorAll(".pipe").forEach(p => {
        const isAct = activeS.has(p.dataset.stream);
        p.classList.toggle("active-stream", isAct);
        // No default dimming: muting is hover-spotlight only (W6-11).
        p.classList.toggle("dimmed", false);
        p.setAttribute("marker-end", isAct ? `url(#arr-active-${kind})` : `url(#arr-${kind})`);
      });
      svg.querySelectorAll(".unit-group").forEach(g => {
        const uid = g.dataset.unit;
        g.classList.toggle("scenario-active", activeU.has(uid));
        g.classList.toggle("selected", uid === state.selectedUnit);
        g.classList.toggle("dimmed", false);
      });
      svg.querySelectorAll(".sol-halo").forEach(h => {
        const st = unitSolMap[h.dataset.halo];
        if (st && (activeU.has(h.dataset.halo) || st !== "ok")) {
          h.removeAttribute("hidden"); h.setAttribute("class", `sol-halo ${st}`);
        } else h.setAttribute("hidden", "");
      });
      const pillAt = (sec, dx, dy) => [layout.sections[sec].x + dx, layout.sections[sec].y + dy];
      const pills = [
        { at: pillAt("A", layout.sections.A.w - 92, 44), sec: "A", bind: "R-401",
          text: `S/C ${fmt(sol.S_C,2)} · ${fmt(sol.sec,1)} MMBtu/t`,
          cls: sol.sol.coking === "bad" ? "bad" : (sc.xVar?.key === "S_C" ? "fixed" : "calc") },
        { at: pillAt("B", layout.sections.B.w - 92, 44), sec: "B", bind: "R-403",
          text: `Thot ${fmt(sol.T_hotspot,1)}°C · X ${fmt(sol.conv_sp,1)}%`,
          cls: sol.sol.hotspot !== "ok" ? sol.sol.hotspot : (sc.xVar?.key === "T_R403" ? "fixed" : "calc") },
        { at: pillAt("B", kind === "stacked" ? layout.colX[2] : 150, kind === "stacked" ? 40 : 68), sec: "B", bind: "SP-401",
          text: `φ ${fmt(sol.phi,1)}% · Inerts ${fmt(sol.y_inerts,1)}%`,
          cls: sol.sol.inerts !== "ok" ? sol.sol.inerts : (sc.xVar?.key === "phi" || sc.yVar?.key === "phi" ? "fixed" : "calc") },
        { at: pillAt("C", layout.sections.C.w - 110, 44), sec: "C", bind: "T-402",
          text: `R=${fmt(sol.RR,2)} · Flood ${fmt(sol.jet_flood,0)}%`,
          cls: sol.sol.flood !== "ok" ? sol.sol.flood : (sc.xVar?.key === "RR" ? "fixed" : "calc") },
        { at: pillAt("C", layout.sections.C.w - 110, kind === "stacked" ? 66 : layout.bottomLane), sec: "C", bind: "E-404",
          text: `S-43 ${fmt(sol.F_tpd,0)} tpd · ${fmt(sol.x_MeOH_wt,2)}%`,
          cls: sol.sol.spec === "bad" ? "bad" : (sc.xVar?.key === "F_tpd" || sc.xVar?.key === "x_target" ? "fixed" : "calc") }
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
    const u = UNITS.find(x => x.id === state.selectedUnit) || UNITS[9];
    if (info && u) info.innerHTML = `<b>${u.id} · ${u.label}</b> (Section ${u.sec}) – ${u.desc}`;
    if (pinnedKey) showPopover(pinnedKey, true, true);
    if (spotlight) drawSpotlight();
    syncOverlay();
  }

export { buildPfdSvg, applyViewBox, renderPfdState };

// Full-Plant Process Flow Diagram SVG renderer (pure view over PlantSolution)
import { STREAM_GEO, UNITS, AUX_GLYPHS, STREAM_INFO, UTILITY_STUBS, TAG_POS } from "../data/pfd-geometry.js";
import { fmt, fmtUSD } from "../data/formatters.js";
import { state, getScenario } from "./state.js";

  function buildPfdSvg() {
    const svg = document.getElementById("pfd-svg");
    const vb0 = state.viewBox || { x: 0, y: 0, w: 2480, h: 1575 };
    let html = `<defs>
      <clipPath id="pfd-view-clip"><rect id="pfd-clip-rect" x="${vb0.x}" y="${vb0.y}" width="${vb0.w}" height="${vb0.h}"/></clipPath>
      <marker id="arr" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M0,1 L10,5 L0,9 z" fill="#475569"/></marker>
      <marker id="arr-active" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6.5" markerHeight="6.5" orient="auto-start-reverse"><path d="M0,1 L10,5 L0,9 z" fill="#1456c8"/></marker>
    </defs><g clip-path="url(#pfd-view-clip)">
    <rect class="band-bg" x="20" y="18" width="2440" height="415" rx="12"/>
    <text class="band-label" x="42" y="52">Section A · Reformer &amp; Syngas Preparation</text>
    <rect class="band-bg" x="20" y="450" width="2440" height="450" rx="12"/>
    <text class="band-label" x="42" y="484">Section B · Synthesis Loop &amp; HP Flash</text>
    <rect class="band-bg" x="20" y="918" width="2440" height="638" rx="12"/>
    <text class="band-label" x="42" y="952">Section C · Topping (T-401) &amp; 60-Stage NRTL Refining (T-402)</text>`;

    html += `<g id="pfd-streams">`;
    for (const [sid, sg] of Object.entries(STREAM_GEO)) {
      html += `<path class="pipe" data-stream="${sid}" d="${sg.d}" marker-end="url(#arr)"/>`;
      if (sg.flags) {
        for (const fl of sg.flags) {
          const fx = Math.max(24, Math.min(fl.x, 2460 - 118 - 8)); // clamp inside section band (x20..2460)
          html += `<g><rect x="${fx}" y="${fl.y}" width="118" height="38" rx="19" fill="${fl.color}"/><text x="${fx+59}" y="${fl.y+24}" fill="#fff" font-size="17" font-weight="700" text-anchor="middle">${fl.label}</text></g>`;
        }
      }
    }
    html += `</g><g id="pfd-aux">`;
    // Label offsets keep aux tags off vertical pipe centrelines.
    const AUX_LABEL_DX = { "C-402": -75, "E-409": -70, "E-411": -70, "V-403": -75, "V-404": -75 };
    for (const g of AUX_GLYPHS) {
      html += `<g class="unit-group pfd-unit" data-unit="${g.owner}" data-unit-tag="${g.tag}" tabindex="0" role="button" aria-label="${g.tag} details">`
        + `<rect class="pfd-unit-hit" x="${g.cx-55}" y="${g.cy-32}" width="110" height="82"/>`;
      if (g.kind === "exchanger") html += `<circle class="glyph-outline" cx="${g.cx}" cy="${g.cy}" r="22"/><path class="glyph-internal" d="M${g.cx-14},${g.cy} L${g.cx-6},${g.cy-8} L${g.cx+6},${g.cy+8} L${g.cx+14},${g.cy}"/>`;
      else if (g.kind === "compressor") html += `<polygon class="glyph-outline" points="${g.cx-18},${g.cy-16} ${g.cx+18},${g.cy-10} ${g.cx+18},${g.cy+10} ${g.cx-18},${g.cy+16}"/>`;
      else if (g.kind === "pump") html += `<circle class="glyph-outline" cx="${g.cx}" cy="${g.cy}" r="16"/><polygon class="glyph-internal" points="${g.cx-7},${g.cy} ${g.cx+6},${g.cy-7} ${g.cx+6},${g.cy+7}"/>`;
      else html += `<rect class="glyph-outline" x="${g.cx-38}" y="${g.cy-18}" width="76" height="36" rx="14"/>`;
      html += `<text class="aux-label" x="${g.cx + (AUX_LABEL_DX[g.tag] || 0)}" y="${g.cy + (g.tag === "C-402" ? 46 : 42)}">${g.tag}</text></g>`;
    }
    html += `</g><g id="pfd-units">`;
    for (const u of UNITS) {
      let body = "", halo = "", labelY = u.cy + 50;
      if (u.kind === "compressor") {
        body = `<polygon class="glyph-outline" points="${u.cx-24},${u.cy-22} ${u.cx+24},${u.cy-13} ${u.cx+24},${u.cy+13} ${u.cx-24},${u.cy+22}"/>`;
        halo = `<circle class="sol-halo" data-halo="${u.id}" cx="${u.cx}" cy="${u.cy}" r="33" hidden/>`;
      } else if (u.kind === "exchanger") {
        body = `<circle class="glyph-outline" cx="${u.cx}" cy="${u.cy}" r="26"/><path class="glyph-internal" d="M${u.cx-17},${u.cy} L${u.cx-7},${u.cy-10} L${u.cx+7},${u.cy+10} L${u.cx+17},${u.cy}"/>`;
        halo = `<circle class="sol-halo" data-halo="${u.id}" cx="${u.cx}" cy="${u.cy}" r="34" hidden/>`;
      } else if (u.kind === "reactor" || u.kind === "reactor-bed") {
        const x = u.cx - u.w / 2, y = u.cy - u.h / 2;
        let ints = "";
        const nL = u.kind === "reactor-bed" ? 5 : 3;
        for (let i = 1; i <= nL; i++) ints += `<line class="glyph-internal" x1="${x+(u.w*i)/(nL+1)}" y1="${y+10}" x2="${x+(u.w*i)/(nL+1)}" y2="${y+u.h-10}"/>`;
        body = `<rect class="glyph-outline" x="${x}" y="${y}" width="${u.w}" height="${u.h}" rx="12"/>${ints}`;
        halo = `<rect class="sol-halo" data-halo="${u.id}" x="${x-7}" y="${y-7}" width="${u.w+14}" height="${u.h+14}" rx="16" hidden/>`;
        labelY = y + u.h + 26;
      } else if (u.kind === "vessel") {
        const h = u.bottom - u.top;
        body = `<rect class="glyph-outline" x="${u.cx-u.rx}" y="${u.top}" width="${u.rx*2}" height="${h}" rx="${u.rx}"/>`;
        halo = `<rect class="sol-halo" data-halo="${u.id}" x="${u.cx-u.rx-7}" y="${u.top-7}" width="${u.rx*2+14}" height="${h+14}" rx="${u.rx+6}" hidden/>`;
        labelY = u.bottom + 28;
      } else if (u.kind === "column") {
        const h = u.bottom - u.top;
        let trays = "";
        for (let ty = u.top + 45; ty < u.bottom - 30; ty += 30) trays += `<line class="glyph-internal" x1="${u.cx-u.rx+8}" y1="${ty}" x2="${u.cx+u.rx-8}" y2="${ty}"/>`;
        body = `<rect class="glyph-outline" x="${u.cx-u.rx}" y="${u.top}" width="${u.rx*2}" height="${h}" rx="34"/>${trays}`;
        halo = `<rect class="sol-halo" data-halo="${u.id}" x="${u.cx-u.rx-8}" y="${u.top-8}" width="${u.rx*2+16}" height="${h+16}" rx="40" hidden/>`;
      } else if (u.kind === "mixer" || u.kind === "splitter") {
        body = `<circle class="glyph-outline" cx="${u.cx}" cy="${u.cy}" r="18"/><text x="${u.cx}" y="${u.cy+5}" font-size="20" font-weight="800" text-anchor="middle" class="glyph-symbol">${u.kind === "mixer" ? "+" : "÷"}</text>`;
        halo = `<circle class="sol-halo" data-halo="${u.id}" cx="${u.cx}" cy="${u.cy}" r="26" hidden/>`;
      } else {
        body = `<polygon class="glyph-outline" points="${u.cx-20},${u.cy-14} ${u.cx},${u.cy} ${u.cx-20},${u.cy+14}"/><polygon class="glyph-outline" points="${u.cx+20},${u.cy-14} ${u.cx},${u.cy} ${u.cx+20},${u.cy+14}"/>`;
        halo = `<circle class="sol-halo" data-halo="${u.id}" cx="${u.cx}" cy="${u.cy}" r="28" hidden/>`;
      }
      let hx, hy, hw, hh;
      if (u.kind === "column") { hx = u.cx-u.rx-6; hy = u.top-30; hw = u.rx*2+12; hh = (u.bottom-u.top)+38; }
      else if (u.kind === "vessel") { hx = u.cx-u.rx-6; hy = u.top-6; hw = u.rx*2+12; hh = (u.bottom-u.top)+56; }
      else if (u.kind === "reactor" || u.kind === "reactor-bed") { hx = u.cx-u.w/2-6; hy = u.cy-u.h/2-6; hw = u.w+12; hh = u.h+56; }
      else { hx = u.cx-58; hy = u.cy-38; hw = 116; hh = 110; }
      // Tag/sub offsets keep labels off vertical pipe centrelines
      // (column overheads, vessel bottoms, splitter/recycle drops).
      const LABEL_DX = { "T-401": -105, "T-402": -105, "V-401": -95,
        "SP-401": -110, "C-404": -110, "V-402": -110 };
      const ldx = LABEL_DX[u.id] || 0;
      html += `<g class="unit-group pfd-unit" data-unit="${u.id}" data-unit-tag="${u.id}" tabindex="0" role="button" aria-label="${u.id} ${u.label} details">`
        + `<rect class="pfd-unit-hit" x="${hx}" y="${hy}" width="${hw}" height="${hh}"/>${halo}${body}
        <text class="unit-tag" x="${u.cx + ldx}" y="${u.kind === "column" ? u.top - 12 : labelY}">${u.id}</text>
        <text class="unit-sub" x="${u.cx + (u.kind === "column" ? 0 : ldx)}" y="${u.kind === "column" ? u.top + 30 : labelY + 27}">${u.label}</text>
      </g>`;
    }
    html += `</g><g id="pfd-utility">` + UTILITY_STUBS.map(u =>
      `<path class="utility-stub" d="${u.d}"/><text class="utility-label" x="${u.lx}" y="${u.ly}">${u.label}</text>`).join("") + `</g>`;
    html += `<g id="pfd-stream-tags">` + Object.entries(STREAM_GEO).map(([sid, sg]) => {
      const n = parseInt(sid.slice(1), 10), c = TAG_POS[sid] || tagCenter(sg.d), w = n < 10 ? 40 : 50;
      return `<g class="stream-tag" data-stream-tag="${sid}" tabindex="0" role="button" aria-label="Stream ${n} details">`
        + `<rect class="stream-tag-halo" x="${c.x-w/2-3}" y="${c.y-19}" width="${w+6}" height="38" rx="9"/>`
        + `<rect class="stream-tag-hit" x="${c.x-Math.max(w,28)/2}" y="${c.y-19}" width="${Math.max(w,28)}" height="38"/>`
        + `<rect class="stream-tag-bg" x="${c.x-w/2}" y="${c.y-16}" width="${w}" height="32" rx="7"/>`
        + `<text class="stream-tag-text" x="${c.x}" y="${c.y+7}">${n}</text></g>`;
    }).join("") + `</g><g id="pfd-telemetry"></g></g>`;
    svg.innerHTML = html;

    svg.querySelectorAll(".pfd-unit").forEach(el => {
      const key = "u:" + el.dataset.unitTag;
      el.addEventListener("pointerdown", e => e.stopPropagation());
      el.addEventListener("pointerenter", () => onEnter(key));
      el.addEventListener("pointerleave", () => onLeave(key));
      el.addEventListener("click", e => {
        e.stopPropagation();
        state.selectedUnit = el.dataset.unit;
        onClickKey(key);
        if (state.lastSolution) renderPfdState(state.lastSolution);
      });
      el.addEventListener("keydown", e => {
        if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onClickKey(key); }
      });
      el.addEventListener("focus", () => onEnter(key));
      el.addEventListener("blur", () => onLeave(key));
    });
    ensureTagChrome();
    svg.querySelectorAll(".stream-tag").forEach(el => {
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
    applyTagMode();
    refreshTagHighlight();
  }

  // ---- Stream tags + unit ops: hover preview + click-to-pin (46 + 31) ----
  // Keys are "s:s01".."s:s46" and "u:<TAG>" for all 18 primary + 13 aux units.
  let tagMode = "All", pinnedKey = null, previewKey = null, suppressKey = null;
  let enterTimer = null, leaveTimer = null;

  function tagCenter(d) {
    const pts = [...d.matchAll(/([ML])\s*(-?[\d.]+)[ ,](-?[\d.]+)/g)]
      .map(m => ({ cmd: m[1], x: +m[2], y: +m[3] }));
    let best = null, prev = null;
    for (const pt of pts) {
      if (pt.cmd === "L" && prev) {
        const len = Math.hypot(pt.x - prev.x, pt.y - prev.y);
        if (!best || len > best.len) best = { len, x: (pt.x + prev.x) / 2, y: (pt.y + prev.y) / 2 };
      }
      prev = pt;
    }
    return best || { x: 0, y: 0 };
  }

  // ---- Full-screen PFD overlay + expandable docked height (Wave 3 T4) ----
  let pfdFullscreen = false, dockedHeightStep = 0, pfdFsExitTimer = null;
  const DOCKED_HEIGHTS = ["", "62vh", "82vh"];
  function syncPfdChrome() {
    const btn = document.querySelector(".pfd-fullscreen-btn");
    if (btn) {
      btn.textContent = pfdFullscreen ? "Exit Full Screen [F]" : "Full Screen [F]";
      btn.setAttribute("aria-pressed", String(pfdFullscreen));
      btn.classList.toggle("active", pfdFullscreen);
    }
    const ex = document.querySelector(".pfd-expand-btn");
    if (ex) ex.textContent = dockedHeightStep === 0 ? "Expand PFD" :
      dockedHeightStep === 1 ? "PFD height: tall" : "PFD height: max";
  }
  function setPfdFullscreen(on) {
    const card = document.getElementById("pfd-card");
    if (!card || on === pfdFullscreen) { syncPfdChrome(); return; }
    pfdFullscreen = on;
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
    const svg = document.getElementById("pfd-svg");
    if (svg) svg.classList.toggle("stream-tags-off", tagMode === "Off");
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
  function refreshTagHighlight() {
    const svg = document.getElementById("pfd-svg"); if (!svg) return;
    const pSid = pinnedKey && pinnedKey.startsWith("s:") ? pinnedKey.slice(2) : null;
    const vSid = previewKey && previewKey.startsWith("s:") ? previewKey.slice(2) : null;
    const pUnit = pinnedKey && pinnedKey.startsWith("u:") ? pinnedKey.slice(2) : null;
    const vUnit = previewKey && previewKey.startsWith("u:") ? previewKey.slice(2) : null;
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
             sec: owner ? owner.sec : "—", kind: g ? g.kind : "" };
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
        ["Steam utility cost", sol?.t402_steam_hr != null ? `${fmtUSD(sol.t402_steam_hr)}/hr` : "—"],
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
      anchor = document.querySelector(`#pfd-svg .stream-tag[data-stream-tag="${sid}"]`);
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
      anchor = document.querySelector(`#pfd-svg .pfd-unit[data-unit-tag="${tag}"]`);
      if (!anchor) return;
      html = popHead(`${tag} · ${meta.name}`, pinned) +
        `<div class="pfd-pop-desc">Section ${meta.sec} — ${meta.desc}</div>` +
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
    const vb = state.viewBox;
    document.getElementById("pfd-svg").setAttribute("viewBox", `${vb.x} ${vb.y} ${vb.w} ${vb.h}`);
    const clip = document.getElementById("pfd-clip-rect");
    if (clip) {
      clip.setAttribute("x", vb.x); clip.setAttribute("y", vb.y);
      clip.setAttribute("width", vb.w); clip.setAttribute("height", vb.h);
    }
  }

  function renderPfdState(sol) {
    const sc = getScenario();
    const activeU = new Set(sc.activeUnits);
    const activeS = new Set(sc.activeStreams);
    const svg = document.getElementById("pfd-svg");

    svg.querySelectorAll(".pipe").forEach(p => {
      const isAct = activeS.has(p.dataset.stream);
      p.classList.toggle("active-stream", isAct);
      p.classList.toggle("dimmed", !isAct);
      p.setAttribute("marker-end", isAct ? "url(#arr-active)" : "url(#arr)");
    });
    svg.querySelectorAll(".unit-group").forEach(g => {
      const uid = g.dataset.unit;
      g.classList.toggle("scenario-active", activeU.has(uid));
      g.classList.toggle("selected", uid === state.selectedUnit);
      g.classList.toggle("dimmed", !activeU.has(uid) && uid !== state.selectedUnit);
    });

    const unitSolMap = {
      "R-403": sol.sol.hotspot, "SP-401": sol.sol.inerts, "C-404": sol.sol.surge,
      "T-402": (sol.sol.flood === "bad" || sol.sol.spec === "bad") ? "bad" : (sol.sol.flood === "warn" ? "warn" : "ok"),
      "R-401": sol.sol.coking, "R-402": sol.sol.sn
    };
    svg.querySelectorAll(".sol-halo").forEach(h => {
      const uid = h.dataset.halo, st = unitSolMap[uid];
      if (st && (activeU.has(uid) || st !== "ok")) { h.removeAttribute("hidden"); h.setAttribute("class", `sol-halo ${st}`); }
      else h.setAttribute("hidden", "");
    });

    const pills = [
      { x: 1000, y: 176, text: `S/C ${fmt(sol.S_C,2)} · ${fmt(sol.sec,1)} MMBtu/t`, cls: sol.sol.coking === "bad" ? "bad" : (sc.xVar?.key === "S_C" ? "fixed" : "calc") },
      { x: 1350, y: 590, text: `Thot ${fmt(sol.T_hotspot,1)}°C · X ${fmt(sol.conv_sp,1)}%`, html: `T<tspan dy="4" font-size="72%">hot</tspan><tspan dy="-4"> ${fmt(sol.T_hotspot,1)}°C · X ${fmt(sol.conv_sp,1)}%</tspan>`, cls: sol.sol.hotspot !== "ok" ? sol.sol.hotspot : (sc.xVar?.key === "T_R403" ? "fixed" : "calc") },
      { x: 1975, y: 478, text: `φ ${fmt(sol.phi,1)}% · Inerts ${fmt(sol.y_inerts,1)}%`, cls: sol.sol.inerts !== "ok" ? sol.sol.inerts : (sc.xVar?.key === "phi" || sc.yVar?.key === "phi" ? "fixed" : "calc") },
      { x: 1035, y: 478, text: `C-404 ${fmt(sol.c404_MW,1)} MW · SM ${fmt(sol.surge_margin,1)}%`, cls: sol.sol.surge !== "ok" ? sol.sol.surge : "calc" },
      { x: 1820, y: 1512,text: `R=${fmt(sol.RR,2)} · Flood ${fmt(sol.jet_flood,0)}% · Steam utility cost ${fmtUSD(sol.t402_steam_hr)}`, cls: sol.sol.flood !== "ok" ? sol.sol.flood : (sc.xVar?.key === "RR" ? "fixed" : "calc") },
      { x: 2260, y: 940, text: `S-43: ${fmt(sol.F_tpd,0)} tpd · ${fmt(sol.x_MeOH_wt,2)}% MeOH`, cls: sol.sol.spec === "bad" ? "bad" : (sc.xVar?.key === "F_tpd" || sc.xVar?.key === "x_target" ? "fixed" : "calc") }
    ];
    document.getElementById("pfd-telemetry").innerHTML = pills.map(pl => {
      const w = Math.max(230, pl.text.length * 13 + 26);
      return `<g class="pfd-kpi-pill ${pl.cls}"><rect x="${pl.x-w/2}" y="${pl.y-21}" width="${w}" height="42"/><text x="${pl.x}" y="${pl.y+7}">${pl.html || pl.text}</text></g>`;
    }).join("");

    const reasonPos = { "R-403": [1350, 848], "SP-401": [1850, 545], "C-404": [1030, 545],
      "T-402": [1735, 1210], "R-401": [1060, 82], "R-402": [1410, 82] };
    const reasons = {
      "R-403": `▲ SOL: Hotspot ${fmt(sol.T_hotspot, 0)} °C`,
      "SP-401": `▲ SOL: Inerts ${fmt(sol.y_inerts, 1)}%`,
      "C-404": `▲ SOL: Surge margin ${fmt(sol.surge_margin, 1)}%`,
      "T-402": sol.sol.spec === "bad" ? "▲ SOL: Purity < 99.85%" : `▲ SOL: Flood ${fmt(sol.jet_flood, 0)}%`,
      "R-401": `▲ SOL: S/C ${fmt(sol.S_C, 2)} coking risk`,
      "R-402": `▲ SOL: SN off-target`
    };
    const reasonHtml = Object.entries(unitSolMap)
      .filter(([uid, st]) => (st === "warn" || st === "bad") && reasonPos[uid])
      .map(([uid, st]) => {
        const [x, y] = reasonPos[uid], text = reasons[uid];
        const w = text.length * 11.5 + 36;
        return `<g class="sol-reason-pill ${st}"><rect x="${x-w/2}" y="${y-17}" width="${w}" height="34" rx="17"/><text x="${x}" y="${y+6.5}">${text}</text></g>`;
      }).join("");
    if (reasonHtml) document.getElementById("pfd-telemetry").innerHTML += reasonHtml;

    document.getElementById("pfd-active-badge").textContent = `Active Units: ${sc.activeUnits.join(", ")}`;
    const u = UNITS.find(x => x.id === state.selectedUnit) || UNITS[9];
    document.getElementById("unit-inline-info").innerHTML = `<b>${u.id} · ${u.label}</b> (Section ${u.sec}) — ${u.desc}`;
    if (pinnedKey) showPopover(pinnedKey, true, true);
  }

export { buildPfdSvg, applyViewBox, renderPfdState };

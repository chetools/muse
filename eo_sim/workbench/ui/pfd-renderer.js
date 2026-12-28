// Full-Plant Process Flow Diagram SVG renderer (pure view over PlantSolution)
import { STREAM_GEO, UNITS, AUX_GLYPHS, STREAM_INFO, UTILITY_STUBS } from "../data/pfd-geometry.js";
import { fmt, fmtUSD } from "../data/formatters.js";
import { state, getScenario } from "./state.js";

  function buildPfdSvg() {
    const svg = document.getElementById("pfd-svg");
    let html = `<defs>
      <marker id="arr" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M0,1 L10,5 L0,9 z" fill="#475569"/></marker>
      <marker id="arr-active" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6.5" markerHeight="6.5" orient="auto-start-reverse"><path d="M0,1 L10,5 L0,9 z" fill="#1456c8"/></marker>
    </defs>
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
          html += `<g><rect x="${fl.x}" y="${fl.y}" width="88" height="26" rx="13" fill="${fl.color}"/><text x="${fl.x+44}" y="${fl.y+17}" fill="#fff" font-size="12.5" font-weight="700" text-anchor="middle">${fl.label}</text></g>`;
        }
      }
    }
    html += `</g><g id="pfd-aux">`;
    for (const g of AUX_GLYPHS) {
      html += `<g class="unit-group" data-unit="${g.owner}">`;
      if (g.kind === "exchanger") html += `<circle class="glyph-outline" cx="${g.cx}" cy="${g.cy}" r="22"/><path class="glyph-internal" d="M${g.cx-14},${g.cy} L${g.cx-6},${g.cy-8} L${g.cx+6},${g.cy+8} L${g.cx+14},${g.cy}"/>`;
      else if (g.kind === "compressor") html += `<polygon class="glyph-outline" points="${g.cx-18},${g.cy-16} ${g.cx+18},${g.cy-10} ${g.cx+18},${g.cy+10} ${g.cx-18},${g.cy+16}"/>`;
      else if (g.kind === "pump") html += `<circle class="glyph-outline" cx="${g.cx}" cy="${g.cy}" r="16"/><polygon class="glyph-internal" points="${g.cx-7},${g.cy} ${g.cx+6},${g.cy-7} ${g.cx+6},${g.cy+7}"/>`;
      else html += `<rect class="glyph-outline" x="${g.cx-38}" y="${g.cy-18}" width="76" height="36" rx="14"/>`;
      html += `<text class="aux-label" x="${g.cx}" y="${g.cy+36}">${g.tag}</text></g>`;
    }
    html += `</g><g id="pfd-units">`;
    for (const u of UNITS) {
      let body = "", halo = "", labelY = u.cy + 46;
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
        labelY = y + u.h + 22;
      } else if (u.kind === "vessel") {
        const h = u.bottom - u.top;
        body = `<rect class="glyph-outline" x="${u.cx-u.rx}" y="${u.top}" width="${u.rx*2}" height="${h}" rx="${u.rx}"/>`;
        halo = `<rect class="sol-halo" data-halo="${u.id}" x="${u.cx-u.rx-7}" y="${u.top-7}" width="${u.rx*2+14}" height="${h+14}" rx="${u.rx+6}" hidden/>`;
        labelY = u.bottom + 24;
      } else if (u.kind === "column") {
        const h = u.bottom - u.top;
        let trays = "";
        for (let ty = u.top + 45; ty < u.bottom - 30; ty += 30) trays += `<line class="glyph-internal" x1="${u.cx-u.rx+8}" y1="${ty}" x2="${u.cx+u.rx-8}" y2="${ty}"/>`;
        body = `<rect class="glyph-outline" x="${u.cx-u.rx}" y="${u.top}" width="${u.rx*2}" height="${h}" rx="34"/>${trays}`;
        halo = `<rect class="sol-halo" data-halo="${u.id}" x="${u.cx-u.rx-8}" y="${u.top-8}" width="${u.rx*2+16}" height="${h+16}" rx="40" hidden/>`;
      } else if (u.kind === "mixer" || u.kind === "splitter") {
        body = `<circle class="glyph-outline" cx="${u.cx}" cy="${u.cy}" r="18"/><text x="${u.cx}" y="${u.cy+5}" font-size="14" font-weight="800" text-anchor="middle" fill="#1e293b">${u.kind === "mixer" ? "+" : "÷"}</text>`;
        halo = `<circle class="sol-halo" data-halo="${u.id}" cx="${u.cx}" cy="${u.cy}" r="26" hidden/>`;
      } else {
        body = `<polygon class="glyph-outline" points="${u.cx-20},${u.cy-14} ${u.cx},${u.cy} ${u.cx-20},${u.cy+14}"/><polygon class="glyph-outline" points="${u.cx+20},${u.cy-14} ${u.cx},${u.cy} ${u.cx+20},${u.cy+14}"/>`;
        halo = `<circle class="sol-halo" data-halo="${u.id}" cx="${u.cx}" cy="${u.cy}" r="28" hidden/>`;
      }
      html += `<g class="unit-group" data-unit="${u.id}">${halo}${body}
        <text class="unit-tag" x="${u.cx}" y="${u.kind === "column" ? u.top - 12 : labelY}">${u.id}</text>
        <text class="unit-sub" x="${u.cx}" y="${u.kind === "column" ? u.top + 28 : labelY + 17}">${u.label}</text>
      </g>`;
    }
    html += `</g><g id="pfd-utility">` + UTILITY_STUBS.map(u =>
      `<path class="utility-stub" d="${u.d}"/><text class="utility-label" x="${u.lx}" y="${u.ly}">${u.label}</text>`).join("") + `</g>`;
    html += `<g id="pfd-stream-tags">` + Object.entries(STREAM_GEO).map(([sid, sg]) => {
      const n = parseInt(sid.slice(1), 10), c = tagCenter(sg.d), w = n < 10 ? 24 : 30;
      return `<g class="stream-tag" data-stream-tag="${sid}" tabindex="0" role="button" aria-label="Stream ${n} details">`
        + `<rect class="stream-tag-halo" x="${c.x-w/2-3}" y="${c.y-12}" width="${w+6}" height="24" rx="6"/>`
        + `<rect class="stream-tag-hit" x="${c.x-Math.max(w,24)/2}" y="${c.y-12}" width="${Math.max(w,24)}" height="24"/>`
        + `<rect class="stream-tag-bg" x="${c.x-w/2}" y="${c.y-9}" width="${w}" height="18" rx="4"/>`
        + `<text class="stream-tag-text" x="${c.x}" y="${c.y+3.5}">${n}</text></g>`;
    }).join("") + `</g><g id="pfd-telemetry"></g>`;
    svg.innerHTML = html;

    svg.querySelectorAll(".unit-group").forEach(el => {
      el.addEventListener("click", (e) => {
        e.stopPropagation();
        state.selectedUnit = el.dataset.unit;
        if (state.lastSolution) renderPfdState(state.lastSolution);
      });
    });
    ensureTagChrome();
    svg.querySelectorAll(".stream-tag").forEach(el => {
      const sid = el.dataset.streamTag;
      el.addEventListener("pointerdown", e => e.stopPropagation());
      el.addEventListener("pointerenter", () => onTagEnter(sid));
      el.addEventListener("pointerleave", () => onTagLeave(sid));
      el.addEventListener("click", e => { e.stopPropagation(); onTagClick(sid); });
      el.addEventListener("keydown", e => {
        if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onTagClick(sid); }
      });
      el.addEventListener("focus", () => onTagEnter(sid));
      el.addEventListener("blur", () => onTagLeave(sid));
    });
    applyTagMode();
    refreshTagHighlight();
  }

  // ---- Stream tags: hover preview + click-to-pin ----
  let tagMode = "All", pinnedSid = null, previewSid = null, suppressSid = null;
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

  function ensureTagChrome() {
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
      pop.id = "pfd-stream-popover"; pop.hidden = true;
      pop.setAttribute("role", "dialog");
      document.body.appendChild(pop);
      pop.addEventListener("click", e => {
        e.stopPropagation();
        if (e.target.closest(".pfd-pop-close")) unpin(true);
      });
      document.addEventListener("click", e => {
        if (pinnedSid && !e.target.closest(".stream-tag") && !e.target.closest("#pfd-stream-popover")) unpin(true);
      });
      document.addEventListener("keydown", e => { if (e.key === "Escape") unpin(true); });
    }
  }

  function applyTagMode() {
    const svg = document.getElementById("pfd-svg");
    if (svg) svg.classList.toggle("stream-tags-off", tagMode === "Off");
    document.querySelectorAll("[data-tag-mode]").forEach(b =>
      b.classList.toggle("active", b.dataset.tagMode === tagMode));
    if (tagMode === "Off") { pinnedSid = null; previewSid = null; hidePopover(); refreshTagHighlight(); }
  }

  function onTagEnter(sid) {
    clearTimeout(leaveTimer);
    if (tagMode === "Off" || pinnedSid || sid === suppressSid) return;
    clearTimeout(enterTimer);
    enterTimer = setTimeout(() => { previewSid = sid; showPopover(sid, false); refreshTagHighlight(); }, 100);
  }
  function onTagLeave(sid) {
    clearTimeout(enterTimer);
    if (suppressSid === sid) suppressSid = null;
    if (pinnedSid) return;
    clearTimeout(leaveTimer);
    leaveTimer = setTimeout(() => {
      if (!pinnedSid && previewSid === sid) { previewSid = null; hidePopover(); refreshTagHighlight(); }
    }, 120);
  }
  function onTagClick(sid) {
    clearTimeout(enterTimer); clearTimeout(leaveTimer);
    if (pinnedSid === sid) { unpin(false); suppressSid = sid; return; }
    pinnedSid = sid; previewSid = null; suppressSid = null;
    showPopover(sid, true); refreshTagHighlight();
  }
  function unpin(fromOutside) {
    if (!pinnedSid && !previewSid) { hidePopover(); return; }
    pinnedSid = null; previewSid = null; hidePopover(); refreshTagHighlight();
  }
  function hidePopover() {
    const pop = document.getElementById("pfd-stream-popover");
    if (pop) pop.hidden = true;
  }
  function refreshTagHighlight() {
    const svg = document.getElementById("pfd-svg"); if (!svg) return;
    svg.querySelectorAll(".pipe").forEach(p => {
      p.classList.toggle("stream-pinned", p.dataset.stream === pinnedSid);
      p.classList.toggle("stream-preview", !pinnedSid && p.dataset.stream === previewSid);
    });
    svg.querySelectorAll(".stream-tag").forEach(t => {
      t.classList.toggle("pinned", t.dataset.streamTag === pinnedSid);
      t.classList.toggle("preview", !pinnedSid && t.dataset.streamTag === previewSid);
    });
  }
  function showPopover(sid, pinned) {
    const pop = document.getElementById("pfd-stream-popover");
    const tag = document.querySelector(`#pfd-svg .stream-tag[data-stream-tag="${sid}"]`);
    const info = STREAM_INFO[sid]; if (!pop || !tag || !info) return;
    const n = parseInt(sid.slice(1), 10);
    const F = state.lastSolution?.F_tpd;
    const scale = (F && F >= 2000) ? F / 5000 : 1;
    const tpd = info.tpd * scale, tph = tpd / 24, kmol = tpd * 1000 / 24 / info.mw;
    const num = (v, d) => v.toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d });
    const comp = info.comp.split(" · ").map(c => {
      const i = c.lastIndexOf(" ");
      return `<div class="pfd-pop-row"><span>${c.slice(0, i)}</span><b>${c.slice(i + 1)} mol%</b></div>`;
    }).join("");
    pop.innerHTML =
      `<div class="pfd-pop-head"><b>Stream ${n} · ${info.name}</b>` +
      `<span class="pfd-pop-badge ${pinned ? "pinned" : "preview"}">${pinned ? "PINNED" : "PREVIEW"}</span>` +
      (pinned ? `<button class="pfd-pop-close" type="button" aria-label="Close">×</button>` : ``) + `</div>` +
      `<div class="pfd-pop-row"><span>Phase</span><b>${info.phase}</b></div>` +
      `<div class="pfd-pop-row"><span>T</span><b>${num(info.T, 0)} °C</b></div>` +
      `<div class="pfd-pop-row"><span>P</span><b>${num(info.P, info.P < 10 ? 1 : 0)} bar</b></div>` +
      `<div class="pfd-pop-row"><span>Mass flow</span><b>${num(tph, 1)} t/hr · ${num(tpd, 0)} t/day</b></div>` +
      `<div class="pfd-pop-row"><span>Molar flow</span><b>${num(kmol, 0)} kmol/hr</b></div>` +
      `<div class="pfd-pop-row"><span>Vapor fraction</span><b>${num(info.vf, 2)}</b></div>` +
      `<div class="pfd-pop-comp">${comp}</div>` +
      `<div class="pfd-pop-route">${info.from} → ${info.to}</div>`;
    pop.hidden = false;
    const r = tag.getBoundingClientRect(), w = 260, h = pop.offsetHeight;
    let x = Math.min(Math.max(12, r.left + r.width / 2 - w / 2), window.innerWidth - w - 12);
    let y = r.bottom + 10;
    if (y + h > window.innerHeight - 12) y = Math.max(12, r.top - h - 10);
    pop.style.left = x + "px"; pop.style.top = y + "px";
  }

  function applyViewBox() {
    const vb = state.viewBox;
    document.getElementById("pfd-svg").setAttribute("viewBox", `${vb.x} ${vb.y} ${vb.w} ${vb.h}`);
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
      { x: 1350, y: 590, text: `T_hot ${fmt(sol.T_hotspot,1)}°C · X ${fmt(sol.conv_sp,1)}%`, cls: sol.sol.hotspot !== "ok" ? sol.sol.hotspot : (sc.xVar?.key === "T_R403" ? "fixed" : "calc") },
      { x: 2165, y: 452, text: `φ ${fmt(sol.phi,1)}% · Inerts ${fmt(sol.y_inerts,1)}%`, cls: sol.sol.inerts !== "ok" ? sol.sol.inerts : (sc.xVar?.key === "phi" || sc.yVar?.key === "phi" ? "fixed" : "calc") },
      { x: 760,  y: 452, text: `C-404 ${fmt(sol.c404_MW,1)} MW · SM ${fmt(sol.surge_margin,1)}%`, cls: sol.sol.surge !== "ok" ? sol.sol.surge : "calc" },
      { x: 1415, y: 1492,text: `R=${fmt(sol.RR,2)} · Flood ${fmt(sol.jet_flood,0)}% · ${fmtUSD(sol.t402_steam_hr)}`, cls: sol.sol.flood !== "ok" ? sol.sol.flood : (sc.xVar?.key === "RR" ? "fixed" : "calc") },
      { x: 2245, y: 948, text: `S-43: ${fmt(sol.F_tpd,0)} tpd · ${fmt(sol.x_MeOH_wt,2)}% MeOH`, cls: sol.sol.spec === "bad" ? "bad" : (sc.xVar?.key === "F_tpd" || sc.xVar?.key === "x_target" ? "fixed" : "calc") }
    ];
    document.getElementById("pfd-telemetry").innerHTML = pills.map(pl => {
      const w = Math.max(190, pl.text.length * 11.2 + 24);
      return `<g class="pfd-kpi-pill ${pl.cls}"><rect x="${pl.x-w/2}" y="${pl.y-18}" width="${w}" height="36"/><text x="${pl.x}" y="${pl.y+6}">${pl.text}</text></g>`;
    }).join("");

    const reasonPos = { "R-403": [1350, 806], "SP-401": [1850, 462], "C-404": [1030, 478],
      "T-402": [1415, 1032], "R-401": [1000, 140], "R-402": [1315, 140] };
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
        const w = text.length * 8.6 + 28;
        return `<g class="sol-reason-pill ${st}"><rect x="${x-w/2}" y="${y-13}" width="${w}" height="26" rx="13"/><text x="${x}" y="${y+4.5}">${text}</text></g>`;
      }).join("");
    if (reasonHtml) document.getElementById("pfd-telemetry").innerHTML += reasonHtml;

    document.getElementById("pfd-active-badge").textContent = `Active Units: ${sc.activeUnits.join(", ")}`;
    const u = UNITS.find(x => x.id === state.selectedUnit) || UNITS[9];
    document.getElementById("unit-inline-info").innerHTML = `<b>${u.id} · ${u.label}</b> (Section ${u.sec}) — ${u.desc}`;
  }

export { buildPfdSvg, applyViewBox, renderPfdState };

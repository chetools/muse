// Methanol Synthesis Workbench: Main UI Orchestration (async SolverAdapter ready)
import { CANVAS, SECTION_RECTS } from "../data/pfd-geometry.js";
import { clamp, fmt, fmtUSD, cleanVarLabel, fmtOperatingMarginAnnual } from "../data/formatters.js";
import { OUTPUT_CATALOG, OUT_BY_ID } from "../data/output-catalog.js";

import { CHAPTERS, SCENARIOS } from "../data/scenarios.js";
import { getActiveSolver } from "../solver/contract.js";
import {
  state,
  loadProgress,
  saveProgress,
  getScenario,
  ensurePlottedCount,
  initScenario,
  buildPlantParams
} from "./state.js";
// Namespace import: W8 interaction API (contract S1) is accessed
// defensively via pfdApi so app.js links before/after Track 1 merge.
import * as pfdApi from "./pfd-renderer.js";
const { buildPfdSvg, applyViewBox, renderPfdState } = pfdApi;
import { mountSlider, mountSegmentedThreeStop } from "./sliders.js";
import { draw1DCurvePlot } from "./plots-1d.js";
import { drawContourPlot, drawCrosshairOverlay, chooseMatrixContourStep, drawColorbar, regimeShiftSummary } from "./plots-2d.js";
import {
  ensureTextbookContent,
  getCachedScenarioGuide,
  updateReaderLiveStrip,
  renderReaderContent,
  openReader,
  closeReader
} from "./reader-drawer.js";

// Cache of precomputed 1D curves per canvas ID for fast crosshair drags
const curve1DCache = new Map();
let pointToken = 0;
const panelTokens = new Map();
// Last active-cell S5-04 solvability code, for the mode-aware CTA.
let lastSolvCode = null;
// W5 join state: light-only shell wiring (layout / palette / hover).
state.palette = "whisper";
state.layoutMode = "split";
state.hoveredUnit = null;
state.hoveredVar = null;
state.userDraggedSplit = false;
state.readerOpen = false;

// ---- W8 PFD interaction hooks (contract Section 1; defensive) ----
function pfdCall(name, ...args) {
  try {
    const fn = pfdApi[name];
    if (typeof fn === "function") return fn(...args);
  } catch (_) { /* renderer API optional pre-merge; never break UI */ }
  return undefined;
}
// Free-parameter key -> bound PFD unit (only confident bindings;
// label-prefix unit tags win, ambiguous knobs stay null).
const FREE_PARAM_UNIT = {
  T_R403: "R-403", a_cat: "R-403", phi: "SP-401",
  RR: "T-402", x_target: "T-402", P_col: "T-402", tray_k: "T-402",
  Q_R: "E-411", T_flash: "V-402", R_rec: "C-404"
};
function freeUnitForVar(v) {
  if (!v) return null;
  const m = /^([A-Z]{1,3}-\d{3}[A-Z]?)\b/.exec(String(v.label || ""));
  if (m) return m[1];
  return FREE_PARAM_UNIT[v.key] || null;
}
function fmtFreeValue(v, val) {
  if (!Number.isFinite(val)) return null;
  const step = Math.abs(v.step || 0);
  const dec = step >= 1 ? 0 : step >= 0.1 ? 1 : step >= 0.01 ? 2 : 3;
  return `${fmt(val, dec)}${v.unit ? " " + v.unit : ""}`;
}
function activeFreeList(sc) {
  return [
    sc.xVar ? { v: sc.xVar, axis: "X" } : null,
    sc.yVar ? { v: sc.yVar, axis: "Y" } : null,
    sc.zVar ? { v: sc.zVar, axis: "S" } : null
  ].filter(Boolean).map(({ v, axis }) => ({
    unit: freeUnitForVar(v), axis, param: v.key
  }));
}
function publishActiveFreeParams(sc) {
  pfdCall("setActiveFreeParams", activeFreeList(sc || getScenario()));
}
function liveKpiValue(meta) {
  const sol = state.lastSolution;
  if (!meta || !sol) return null;
  try { return meta.fmt(meta.fn(sol)); } catch (_) { return null; }
}
function setCalcHover(source, oid, secondaryFreeUnit) {
  const meta = OUT_BY_ID[oid];
  state.hoveredVar = oid;
  state.hoveredUnit = meta ? meta.unit : null;
  pfdCall("setInteractionHover", {
    hoverSource: source,
    hoveredUnit: meta ? meta.unit : null,
    hoveredStream: meta ? (meta.stream || null) : null,
    hoveredMetric: meta ? (meta.kpi || meta.short || oid) : oid,
    hoveredValue: liveKpiValue(meta),
    hoveredRole: "calculated",
    secondaryFreeUnit: secondaryFreeUnit || null
  });
}
function clearCalcHover(source, oid) {
  state.hoveredVar = null; state.hoveredUnit = null;
  pfdCall("clearInteractionHover", source, oid);
}
function resetPfdInteraction() {
  state.hoveredVar = null; state.hoveredUnit = null;
  pfdCall("resetInteractionState");
}
window.addEventListener("blur", () => {
  state.hoveredVar = null; state.hoveredUnit = null;
  pfdCall("clearInteractionHover");
  pfdCall("clearSliderDragging");
});
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState !== "hidden") return;
  state.hoveredVar = null; state.hoveredUnit = null;
  pfdCall("clearInteractionHover");
  pfdCall("clearSliderDragging");
});

let lastColorbar = null; // {tier, grids, outMeta, vMin, vMax}
function getSmartPfdPct(tier) { return tier === 4 ? 36 : tier === 5 ? 39 : 49; }
function applySmartSplit() {
  const pfd = document.getElementById("pfd-pane");
  if (!pfd || state.layoutMode !== "split" || state.userDraggedSplit) return;
  if (window.innerWidth < 1024) { pfd.style.flex = ""; return; }
  pfd.style.flex = "0 0 " + getSmartPfdPct(getScenario().tier) + "%";
}
function redrawColorbar() {
  if (!lastColorbar) return;
  const { tier, outMeta, vMin, vMax } = lastColorbar;
  const cvs = document.getElementById(tier === 4 ? "colorbar-s4" : "colorbar-s5");
  if (cvs && Number.isFinite(vMin) && Number.isFinite(vMax)) {
    drawColorbar(cvs, { orientation: tier === 4 ? "horizontal" : "vertical",
      vMin, vMax, palette: state.palette,
      fmt: v => (outMeta.cFmt ? outMeta.cFmt(v) : outMeta.fmt(v)),
      label: outMeta.label });
  }
}

function readerCallbacks() {
  return {
    onProgressChange: () => renderScenarioStrip(),
    onSelectScenario: (id) => selectScenario(id)
  };
}

// Scenario stories carry <sub>/<sup> markup; escape everything,
// then restore only those safe inline tags.
function storyHtml(story) {
  return String(story || "")
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/&lt;(\/?(?:sub|sup|i|b|em|strong))&gt;/g, "<$1>");
}

function renderLegend(sc) {
  const leg = document.getElementById("fence-legend");
  const defBox = document.getElementById("legend-def-box");
  defBox.hidden = true;

  if (sc.isSolvability) {
    leg.innerHTML = `
      <button type="button" class="legend-pill ok-pill" data-def="Well-Posed: Jacobian κ(J) < 10⁵: Newton solver converges quadratically."><span class="legend-dot" style="background:#22c55e"></span>Well-Posed</button>
      <button type="button" class="legend-pill warn-pill" data-def="Ill-Conditioned: 10⁵ ≤ κ(J) < 10⁷: high sensitivity to small spec perturbations."><span class="fence-swatch-warn"></span>Ill-Conditioned</button>
      <button type="button" class="legend-pill bad-pill" data-def="Turning-Point Fold: κ(J) ≥ 10⁷: near-singular Jacobian boundary."><span class="fence-swatch-bad"></span>Turning-Point Fold</button>
      <button type="button" class="legend-pill slate-pill" data-def="Structural Conflict: Dulmage-Mendelsohn |M+| > 0 (det J = 0 identically; unsolvable by any initial guess)."><span class="legend-dot" style="background:#64748b"></span>Structural Conflict</button>
    `;
  } else {
    // IOW/SOL are already in the status pill, the KPI micro-legend
    // and the in-plot labels; no duplicate Amber/Red pills here.
    leg.innerHTML = "";
  }
  leg.querySelectorAll(".legend-pill").forEach(btn => {
    btn.addEventListener("click", () => {
      const txt = btn.dataset.def;
      if (!defBox.hidden && defBox.textContent === txt) { defBox.hidden = true; return; }
      defBox.textContent = txt;
      defBox.hidden = false;
    });
  });
}

function renderScenarioStrip() {
  const cur = getScenario();
  const curIdx = SCENARIOS.findIndex(s => s.id === cur.id);

  document.getElementById("scen-dd-id").textContent = cur.id;
  document.getElementById("scen-dd-label").textContent = cur.shortTitle;
  document.getElementById("toc-btn-prog").textContent = `${curIdx + 1}/${SCENARIOS.length}`;

  const prevTop = document.getElementById("prev-case-top");
  const nextTop = document.getElementById("next-case-top");
  const prevFoot = document.getElementById("prev-case-foot");
  const nextFoot = document.getElementById("next-case-foot");
  if (prevTop) prevTop.disabled = curIdx <= 0;
  if (nextTop) nextTop.disabled = curIdx >= SCENARIOS.length - 1;
  if (prevFoot) {
    prevFoot.disabled = curIdx <= 0;
    prevFoot.textContent = curIdx > 0 ? `← ${SCENARIOS[curIdx - 1].id}: ${SCENARIOS[curIdx - 1].shortTitle}` : "← First Case";
  }
  if (nextFoot) {
    nextFoot.disabled = curIdx >= SCENARIOS.length - 1;
    nextFoot.textContent = curIdx < SCENARIOS.length - 1 ? `${SCENARIOS[curIdx + 1].id}: ${SCENARIOS[curIdx + 1].shortTitle} →` : "Final Case ✓";
  }

  document.querySelectorAll(".rail-mini-ch").forEach(btn => {
    btn.classList.toggle("active", parseInt(btn.dataset.miniCh, 10) === cur.tier);
  });

  const railBody = document.getElementById("chapter-rail-body");
  railBody.innerHTML = CHAPTERS.map(ch => {
    const cases = SCENARIOS.filter(s => s.tier === ch.tier);
    const isOpen = !!state.openChapters[ch.tier];
    return `
      <div class="rail-chapter">
        <button type="button" class="rail-ch-head" data-ch-toggle="${ch.tier}" aria-expanded="${isOpen}">
          <span><strong>${ch.num} · ${ch.title}</strong><span class="rail-ch-sub">${ch.sub}</span></span>
        </button>
        <div class="rail-ch-list" ${isOpen ? "" : "hidden"}>
          ${cases.map(sc => {
            const g = getCachedScenarioGuide(sc.id);
            return `
              <button type="button" class="rail-case-btn ${sc.id === state.scenarioId ? "active" : ""}" data-scen="${sc.id}" data-scenario="${sc.id}">
                <div class="rail-case-top">
                  <span class="rail-case-left">
                    <span class="scen-id">${sc.id}</span>
                    ${sc.isSpecSwap ? `<span class="rail-swap-chip">Spec Swap</span>` : ""}
                  </span>
                </div>
                <div class="rail-case-title">${sc.title}</div>
                <div class="rail-case-teaser">${g.stakesTeaser || sc.varsHint}</div>
              </button>
            `;
          }).join("")}
        </div>
      </div>
    `;
  }).join("");

  railBody.querySelectorAll("[data-ch-toggle]").forEach(btn => {
    btn.addEventListener("click", () => {
      const t = parseInt(btn.dataset.chToggle, 10);
      state.openChapters[t] = !state.openChapters[t];
      renderScenarioStrip();
    });
  });
  railBody.querySelectorAll(".rail-case-btn").forEach(btn => {
    btn.addEventListener("click", () => {
      selectScenario(btn.dataset.scen);
      closeMobileRail();
    });
  });
}

function renderHeaderStatus(sol) {
  const sc = getScenario();
  const solver = getActiveSolver();
  const marginVal = document.getElementById("margin-pill-val");
  marginVal.textContent = fmtOperatingMarginAnnual(sol.margin_hr);
  document.getElementById("margin-pill").classList.toggle("neg", sol.margin_hr < 0);

  const activeChecks = [];
  if (sc.isSolvability && state.solvMode === "C") {
    activeChecks.push({ lvl: "bad", label: "T-402 Adjacent Tray Specs", detail: "Dulmage-Mendelsohn |M+| > 0 (det J = 0)", metricId: "flood", isSystem: true });
  }
  if (sol.sol.hotspot !== "ok") activeChecks.push({ lvl: sol.sol.hotspot, label: "R-403 Hot-Spot", detail: `${fmt(sol.T_hotspot, 1)} °C (IOW 270 / SOL 300 °C)`, metricId: "hotspot" });
  if (sol.sol.inerts !== "ok")  activeChecks.push({ lvl: sol.sol.inerts,  label: "Loop Inerts", detail: `${fmt(sol.y_inerts, 1)} mol% (IOW 20 / SOL 24%)`, metricId: "inerts" });
  if (sol.sol.surge !== "ok")   activeChecks.push({ lvl: sol.sol.surge,   label: "C-404 Surge Margin", detail: `${fmt(sol.surge_margin, 1)}% (IOW 12 / SOL 10%)`, metricId: "surge" });
  if (sol.sol.flood !== "ok")   activeChecks.push({ lvl: sol.sol.flood,   label: "T-402 Jet Flood", detail: `${fmt(sol.jet_flood, 1)}% (IOW 80 / SOL 85%)`, metricId: "flood" });
  if (sol.sol.spec === "bad")   activeChecks.push({ lvl: "bad",           label: "IMPCA Grade AA Spec", detail: `${fmt(sol.x_MeOH_wt, 2)}% MeOH / ${fmt(sol.x_H2O_wt, 3)}% H2O`, metricId: "water" });
  if (sol.sol.coking === "bad") activeChecks.push({ lvl: "bad",           label: "SMR Boudouard Coking", detail: `S/C = ${fmt(sol.S_C, 2)} (Hard floor ≥ 2.40)`, metricId: "margin" });
  if (sol.sol.sn === "bad")     activeChecks.push({ lvl: "bad",           label: "Syngas SN Floor", detail: `SN = ${fmt(sol.SN, 2)} (Hard floor ≥ 2.00)`, metricId: "inerts" });
  if (sol.margin_hr < 0)        activeChecks.push({ lvl: "bad",           label: "Negative Operating Margin", detail: `${fmtOperatingMarginAnnual(sol.margin_hr)} (plant losing cash)`, metricId: "margin" });

  const badCount = activeChecks.filter(c => c.lvl === "bad").length;
  const warnCount = activeChecks.filter(c => c.lvl === "warn").length;

  const statusPill = document.getElementById("status-pill");
  const statusText = document.getElementById("status-text");
  const popBadge = document.getElementById("status-pop-badge");
  const msStr = `${(state.lastSolveMs === 0 ? 0 : Math.max(0.1, state.lastSolveMs)).toFixed(1)} ms`;

  if (sc.isSolvability && state.solvMode === "C") {
    statusPill.className = "pill-status bad";
    statusText.textContent = "Impossible Specs (DOF Conflict)";
    popBadge.textContent = "CONFLICT"; popBadge.style.color = "var(--bad)";
  } else if (badCount > 0) {
    statusPill.className = "pill-status bad";
    statusText.textContent = `Limit Breached (${badCount})`;
    popBadge.textContent = `${badCount} BREACH`; popBadge.style.color = "var(--bad)";
  } else if (warnCount > 0) {
    statusPill.className = "pill-status warn";
    statusText.textContent = `Operating Warning (${warnCount})`;
    popBadge.textContent = `${warnCount} WARNING`; popBadge.style.color = "var(--amber)";
  } else {
    statusPill.className = "pill-status ok";
    statusText.textContent = "Within Safe Limits";
    popBadge.textContent = "SAFE"; popBadge.style.color = "var(--ok)";
  }

  const checkList = document.getElementById("status-check-list");
  if (activeChecks.length === 0) {
    checkList.innerHTML = `<div class="status-check-item ok"><span><strong>All monitored limits nominal</strong><br>No IOW warnings or SOL breaches active.</span></div>`;
  } else {
    checkList.innerHTML = activeChecks.map(c => `
      <div class="status-check-item ${c.lvl}">
        <span><strong>${c.label}</strong><br>${c.detail}</span>
        <button type="button" class="btn sm" data-status-explain="${c.isSystem ? "SYSTEM" : c.metricId}">Explain →</button>
      </div>
    `).join("");
    checkList.querySelectorAll("[data-status-explain]").forEach(b => {
      b.addEventListener("click", () => {
        closeAllPopovers();
        if (b.dataset.statusExplain === "SYSTEM") openReader("system", null, readerCallbacks());
        else openReader("metric", b.dataset.statusExplain, readerCallbacks());
      });
    });
  }
  document.getElementById("status-model-box").innerHTML =
    `<strong>Model Basis (${solver.name}):</strong> ${solver.description} (solved in ${msStr}).`;

  const swapPill = document.getElementById("swap-pill");
  const dofNote = document.getElementById("dof-swap-note");
  if (sc.isSpecSwap) {
    swapPill.hidden = false;
    swapPill.textContent = sc.swapBadge || "Spec Swap Active";
    dofNote.innerHTML = `<strong>Active Spec Swap (${sc.id}):</strong> ${sc.swapNote}` + (sc.id === "S2-05" ? ` Live NG feed ${fmtUSD(sol.ng_cost_hr)} · SEC ${fmt(sol.sec, 2)} MMBtu/t.` : "");
  } else {
    swapPill.hidden = true;
    dofNote.textContent = "Standard Rating Mode: 46-stream full-plant balance + 60-stage NRTL MESH column T-402.";
  }

  if (state.readerOpen) updateReaderLiveStrip(sol);
}

function renderPlantResponses(sol) {
  const sc = getScenario();
  const locked = !!sc.isSolvability;
  document.getElementById("calc-hint").textContent = locked
    ? "Matrix locked to log10 κ(J)"
    : (sc.tier >= 4 ? "CONTOUR · Click any tile" : `Pin P${state.targetSlot + 1}`);
  const pinPills = document.querySelector(".pin-pills");
  if (pinPills) pinPills.style.display = sc.tier >= 4 ? "none" : "";
  document.querySelectorAll(".pin-pill").forEach((b, i) =>
    b.classList.toggle("active", i === state.targetSlot));

  const calcGrid = document.getElementById("calc-vars-grid");
  calcGrid.innerHTML = OUTPUT_CATALOG.map(o => {
    const pIdx = state.plottedOutputs.indexOf(o.id);
    const isPlotted = pIdx !== -1;
    const badgeTxt = !isPlotted ? "+" : (sc.tier >= 4 ? "CTR" : `P${pIdx + 1}`);
    return `<div class="calc-tile kpi-chip ${o.st(sol)} ${isPlotted ? "plotted" : ""} ${locked ? "locked" : ""}" role="group" aria-label="${o.label}" data-outid="${o.id}" data-kpi="${o.id}">
        <button type="button" class="tile-plot-head" data-action="plot" data-outid="${o.id}" ${locked ? "disabled" : ""} title="${locked ? "Matrix locked to log10 \u03ba(J)" : "Click to plot this response"}">
          <span class="calc-tile-label">${o.short}</span>
          <span class="plotted-tag">${badgeTxt}</span>
        </button>
        <button type="button" class="tile-plot-body" data-action="plot" data-outid="${o.id}" ${locked ? "disabled" : ""} title="${locked ? "Matrix locked to log10 \u03ba(J)" : "Click to plot this response"}">
          <span class="calc-tile-val">${o.fmt(o.fn(sol))}</span>
          <span class="calc-tile-sub">${o.sub(sol)}</span>
        </button>
        <button type="button" class="tile-explain-btn" data-action="explain" data-outid="${o.id}" aria-label="Explain ${o.label}" title="Read guide explanation for ${o.label}">?</button>
    </div>`;
  }).join("");

  calcGrid.querySelectorAll('[data-action="explain"]').forEach(btn => {
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      openReader("metric", btn.dataset.outid, readerCallbacks());
    });
  });

  calcGrid.querySelectorAll(".calc-tile[data-kpi]").forEach(tile => {
    const meta = OUT_BY_ID[tile.dataset.kpi];
    tile.addEventListener("pointerenter", () => setCalcHover("kpi", tile.dataset.kpi, null));
    tile.addEventListener("pointerleave", () => clearCalcHover("kpi", tile.dataset.kpi));
  });
  if (!locked) {
    calcGrid.querySelectorAll('[data-action="plot"]').forEach(btn => {
      btn.addEventListener("pointerenter", () => {
        if (sc.tier <= 3) {
          const tp = document.querySelector(`.contour-panel[data-slot="${state.targetSlot}"]`);
          if (tp) tp.classList.add("preview-target");
        }
      });
      btn.addEventListener("pointerleave", () => {
        document.querySelectorAll(".contour-panel.preview-target").forEach(el => el.classList.remove("preview-target"));
      });
      btn.addEventListener("click", () => {
        const oid = btn.dataset.outid;
        // Metric-card switch: never cancel/terminate the EO worker
        // and never re-solve the point. The current solution is
        // reused; only the contour/curve for the new Plant Response
        // is drawn, served from precomputed EO data at 0 ms.
        if (sc.tier >= 4) {
          state.plottedOutputs = [oid];
          if (state.lastSolution) {
            renderPlantResponses(state.lastSolution);
            updateContourBanner(sc, OUT_BY_ID[oid] || OUTPUT_CATALOG[0]);
            triggerHeavySweep(
              (token) => drawCurrentPlots(state.lastSolution, true, token),
              { cancel: false });
          } else {
            triggerHeavySweep((token) => { buildPlotStage(); return updateLive(true, token); });
          }
        } else {
          state.plottedOutputs[state.targetSlot] = oid;
          if (state.lastSolution) {
            renderPlantResponses(state.lastSolution);
            redrawSinglePanel(state.targetSlot);
          } else {
            buildPlotStage();
            updateLive(true);
          }
        }
      });
    });
  }
}

function renderSideControls(sol) {
  const sc = getScenario();
  document.getElementById("insp-sub").textContent = `${sc.id} · ${sc.tier}-Var`;
  document.getElementById("manip-hint").textContent = sc.zVar ? "Drag X/Y · Release SLICE" : "Drag live";
  renderHeaderStatus(sol);

  const fixedList = document.getElementById("fixed-vars-list");
  fixedList.innerHTML = "";

  const sliderSpecs = [
    sc.xVar ? { v: sc.xVar, axis: "X", role: { text: "X-AXIS", cls: "role-x" }, heavy: false } : null,
    sc.yVar ? { v: sc.yVar, axis: "Y", role: { text: "Y-AXIS", cls: "role-y" }, heavy: false } : null,
    sc.zVar ? { v: sc.zVar, axis: "S", role: { text: "SLICE",  cls: "role-slice" }, heavy: true } : null
  ].filter(Boolean);
  publishActiveFreeParams(sc);

  sliderSpecs.forEach(({ v, axis, role, heavy }) => {
    const row = document.createElement("div");
    row.className = `fixed-row ${heavy ? "tier-heavy" : ""}`;
    fixedList.appendChild(row);
    let sliderDragging = false;
    const sliderHover = () => pfdCall("setInteractionHover", {
      hoverSource: "slider",
      hoveredUnit: freeUnitForVar(v),
      hoveredStream: null,
      hoveredMetric: cleanVarLabel(v.label),
      hoveredValue: fmtFreeValue(v, state.values[v.key] ?? v.base),
      hoveredRole: "free",
      secondaryFreeUnit: null
    });
    mountSlider(
      row, v, state.values[v.key] ?? v.base, role, heavy,
      (val) => {
        state.values[v.key] = val;
        if (sliderDragging) pfdCall("setSliderDragging", v.key, freeUnitForVar(v), cleanVarLabel(v.label), fmtFreeValue(v, val));
        updateFastPointOnly();
      },
      (val) => {
        state.values[v.key] = val;
        if (heavy) triggerHeavySweep((token) => updateLive(true, token));
        else updateLive(false);
      }
    );
    row.addEventListener("pointerenter", sliderHover);
    row.addEventListener("pointerleave", () => {
      if (!sliderDragging) pfdCall("clearInteractionHover", "slider", v.key);
    });
    // Drag surface is .hover-track-wrap (sliders.js captures there);
    // row-level bubbling hooks cover wrap + native range alike.
    row.addEventListener("pointerdown", (e) => {
      sliderDragging = true;
      try { e.target.setPointerCapture(e.pointerId); } catch (_) {}
      pfdCall("setSliderDragging", v.key, freeUnitForVar(v), cleanVarLabel(v.label),
        fmtFreeValue(v, state.values[v.key] ?? v.base));
    });
    row.addEventListener("pointerup", () => {
      if (!sliderDragging) return;
      sliderDragging = false;
      pfdCall("clearSliderDragging");
      sliderHover();
    });
    row.addEventListener("pointercancel", () => {
      sliderDragging = false;
      pfdCall("clearSliderDragging");
      pfdCall("clearInteractionHover", "slider", v.key);
    });
    if (heavy) mountSliceStepper(row, sc);
  });

  if (sc.isSolvability) {
    const mRow = document.createElement("div");
    mRow.className = "fixed-row tier-heavy";
    mRow.innerHTML = `<div class="fixed-row-top"><span class="var-name"><span class="role-badge role-slice">SLICE</span><span>Spec-Swap Mode</span></span></div>
      <div class="mode-btn-group">${sc.modes.map(m => `<button type="button" class="btn sm ${state.solvMode === m.id ? "active" : ""}" data-smode="${m.id}">${m.label}</button>`).join("")}</div>`;
    fixedList.appendChild(mRow);
    mRow.querySelectorAll("[data-smode]").forEach(b => b.addEventListener("click", () => {
      state.solvMode = b.dataset.smode;
      lastSolvCode = null;
      triggerHeavySweep((token) => { buildPlotStage(); return updateLive(true, token); });
    }));
  }

  if (sc.var4) {
    const row4 = document.createElement("div");
    row4.className = "fixed-row discrete3";
    fixedList.appendChild(row4);
    const is5Var = sc.tier === 5;
    const role4 = is5Var ? { text: "COL", cls: "role-col" } : { text: "REGIME", cls: "role-regime" };
    const activeIdx4 = is5Var ? state.activeMatrixCol : state.activeRegimeIdx;
    mountSegmentedThreeStop(
      row4, sc.var4, state.var4Stops, activeIdx4, role4, "var4",
      (idx) => {
        if (is5Var) state.activeMatrixCol = idx;
        else state.activeRegimeIdx = idx;
        syncMultiPanelHighlight();
        updateLive(false);
      },
      (nextStops) => {
        state.var4Stops = nextStops;
        triggerHeavySweep((token) => { buildPlotStage(); return updateLive(true, token); });
      },
      () => { if (state.lastSolution) renderSideControls(state.lastSolution); }
    );
  }
  if (sc.var5) {
    const row5 = document.createElement("div");
    row5.className = "fixed-row discrete3";
    fixedList.appendChild(row5);
    mountSegmentedThreeStop(
      row5, sc.var5, state.var5Stops, state.activeMatrixRow, { text: "ROW", cls: "role-row" }, "var5",
      (idx) => {
        state.activeMatrixRow = idx;
        syncMultiPanelHighlight();
        updateLive(false);
      },
      (nextStops) => {
        state.var5Stops = nextStops;
        triggerHeavySweep((token) => { buildPlotStage(); return updateLive(true, token); });
      },
      () => { if (state.lastSolution) renderSideControls(state.lastSolution); }
    );
  }

  renderPlantResponses(sol);
}

function syncMultiPanelHighlight() {
  const stage = document.getElementById("plot-stage");
  stage.querySelectorAll(".regime-col").forEach((c, idx) => {
    const sel = idx === state.activeRegimeIdx;
    c.classList.toggle("selected", sel);
    const tag = c.querySelector(".active-dot-pill");
    if (tag) tag.hidden = !sel;
  });
  stage.querySelectorAll(".m-cell").forEach(el => {
    const sel = parseInt(el.dataset.r, 10) === state.activeMatrixRow && parseInt(el.dataset.c, 10) === state.activeMatrixCol;
    el.classList.toggle("selected", sel);
    const tag = el.querySelector(".active-dot-pill");
    if (tag) tag.hidden = !sel;
  });
}

// SLICE stepper lives in the variable console, flanking the SLICE
// slider's readout (HANDOFF 3.2), not duplicated in a plot toolbar.
function mountSliceStepper(row, sc) {
  if (!sc.zVar || !row) return;
  const z = sc.zVar;
  const valDisp = row.querySelector(".var-val-display");
  if (!valDisp) return;
  valDisp.id = "tb-slice-val";
  const stepBy = (dir) => {
    const cur = state.values[z.key] ?? z.base;
    const next = clamp(Math.round((cur + dir * z.step) / z.step) * z.step, z.min, z.max);
    if (Math.abs(next - cur) < 1e-9) return;
    state.values[z.key] = next;
    triggerHeavySweep((token) => updateLive(true, token));
  };
  const mkBtn = (id, label, dir) => {
    const b = document.createElement("button");
    b.type = "button";
    b.id = id;
    b.textContent = label;
    b.setAttribute("aria-label", dir < 0 ? "Decrease slice" : "Increase slice");
    b.addEventListener("click", () => stepBy(dir));
    return b;
  };
  const wrap = document.createElement("span");
  wrap.className = "slice-stepper";
  wrap.title = "Step SLICE variable";
  wrap.style.cssText = "display:inline-flex;align-items:center;gap:3px;padding:0 2px;flex:0 0 auto";
  valDisp.replaceWith(wrap);
  wrap.append(mkBtn("tb-slice-dec", "\u2212", -1), valDisp,
    mkBtn("tb-slice-inc", "+", 1));
}

function renderChapterGuidePreview(sc) {
  const guide = getCachedScenarioGuide(sc.id);
  const commText = (guide.commercialRelevance && guide.commercialRelevance[0]) || sc.story;
  const watchText = (guide.whyTheseVariables && guide.whyTheseVariables[0]) || (sc.deep[0] ? sc.deep[0].p : "");
  const cgEl = document.getElementById("chapter-guide-preview");
  if (!cgEl) return;
  cgEl.innerHTML = `
    <div class="cg-block"><h4>Why This Matters Commercially</h4><p>${commText}</p></div>
    <div class="cg-block"><h4>Variables &amp; Plant Coupling</h4><p>${watchText}</p></div>
  `;
}

// S5-04 banner CTA is mode-aware: a converged Mode A cell is
// well-posed, so it must not invite "Why it won't solve".
function updateFlipChip(sc) {
  const chip = document.getElementById("flip-action-chip");
  if (!chip) return;
  if (!sc.isSolvability) {
    chip.textContent = "Read breakpoint analysis →";
  } else if (state.solvMode === "C") {
    chip.textContent = "Why it won't solve →";
  } else if (state.solvMode === "B") {
    chip.textContent = "Why it is ill-conditioned →";
  } else if (lastSolvCode === 0) {
    chip.textContent = "Why it is well-posed →";
  } else if (lastSolvCode === 2) {
    chip.textContent = "Why it is near a fold →";
  } else if (lastSolvCode === 1) {
    chip.textContent = "Why it is on the boundary →";
  } else {
    chip.textContent = "How conditioning is checked →";
  }
}

function fmtLatticeStep(v) {
  if (!Number.isFinite(v)) return "-";
  if (Math.abs(v) >= 1000) return Math.round(v).toLocaleString("en-US");
  return String(Number(v.toPrecision(3)));
}

// Tag a matrix/regime header "(local Δ)" when its cell is too flat
// for the shared lattice (< 3 lines) and fell back to a local step.
function tagLocalDelta(headerEl, grid, fixedScale) {
  if (!headerEl || !grid || !fixedScale || !fixedScale.minor) return;
  if (!Number.isFinite(grid.vMin) || !Number.isFinite(grid.vMax)) return;
  const count = Math.floor(grid.vMax / fixedScale.minor) - Math.ceil(grid.vMin / fixedScale.minor) + 1;
  let tag = headerEl.querySelector(".local-delta-tag");
  if (count < 3 && grid.vMax > grid.vMin + 1e-12) {
    if (!tag) {
      tag = document.createElement("span");
      tag.className = "local-delta-tag";
      tag.textContent = " (local Δ)";
      headerEl.appendChild(tag);
    }
  } else if (tag) {
    tag.remove();
  }
}

function updateContourBanner(sc, outMeta, lattice = null) {
  const banner = document.getElementById("contour-active-banner");
  if (sc.tier < 4) { banner.hidden = true; return; }
  banner.hidden = false;
  const latticeTxt = lattice
    ? ` · Shared lattice: major ${fmtLatticeStep(lattice.major)} · minor ${fmtLatticeStep(lattice.minor)}`
    : "";
  if (sc.isSolvability) {
    document.getElementById("contour-active-text").innerHTML =
      `<strong>Contours show:</strong> log10 κ(J) Jacobian Conditioning (${state.solvMode === "C" ? "STRUCTURAL_CONFLICT" : "Mode " + state.solvMode})${latticeTxt}`;
    document.getElementById("contour-active-hint").textContent =
      "Numerical conditioning matrix (toggle Mode A / B / C on right)";
  } else if (sc.tier === 4) {
    document.getElementById("contour-active-text").innerHTML =
      `<strong>Contours show:</strong> ${outMeta.label} <span style="opacity:0.78">(shared scale across L / M / H)</span>${latticeTxt}`;
    document.getElementById("contour-active-hint").textContent =
      "Click any Plant Response on the right to switch contour metric";
  } else {
    document.getElementById("contour-active-text").innerHTML =
      `<strong>Contours show:</strong> ${outMeta.label} <span style="opacity:0.78">(shared scale across 3×3 matrix)</span>${latticeTxt}`;
    document.getElementById("contour-active-hint").textContent =
      "Click any Plant Response on the right to switch contour metric";
  }
}

// Redraw exactly one Tier 1-3 panel after a metric/panel switch,
// preserving the other panels' canvases and curves untouched.
async function redrawSinglePanel(idx) {
  const sc = getScenario();
  const solver = getActiveSolver();
  const sol = state.lastSolution;
  if (!sol || sc.tier > 3) return;
  const oid = state.plottedOutputs[idx];
  const outMeta = OUT_BY_ID[oid] || OUTPUT_CATALOG[0];
  const tok = (panelTokens.get(idx) || 0) + 1;
  panelTokens.set(idx, tok);
  const sel = document.querySelector(`.panel-select[data-pidx="${idx}"]`);
  if (sel) sel.value = oid;
  const cols = 2;
  const total = state.plottedOutputs.length;
  const baseParams = buildPlantParams(sc);
  try {
    if (sc.tier === 1) {
      const cvs = document.getElementById(`c1d-${idx}`);
      if (!cvs) return;
      const curve = await solver.evaluate1D(sc, outMeta, baseParams, 64);
      if (panelTokens.get(idx) !== tok || getScenario().id !== sc.id) return;
      curve1DCache.set(`c1d-${idx}`, curve);
      const isBottomRow = state.heroPanelIdx !== null || idx >= total - cols;
      draw1DCurvePlot(cvs, sc, outMeta, curve, sol, isBottomRow);
    } else {
      const cvs = document.getElementById(`c2d-${idx}`);
      if (!cvs) return;
      const nGrid = cols === 3 ? 16 : 22;
      const grid = await solver.evaluateGrid(sc, outMeta, baseParams, nGrid, nGrid, state.solvMode);
      if (panelTokens.get(idx) !== tok || getScenario().id !== sc.id) return;
      const isLeftCol = state.heroPanelIdx !== null || (idx % cols === 0);
      const isBottomRow = state.heroPanelIdx !== null || (idx >= total - cols);
      drawContourPlot(cvs, sc, outMeta, grid, { compact: cols === 3, showXTicks: isBottomRow, showYTicks: isLeftCol, palette: state.palette });
    }
    const cr = document.getElementById(`cr-${idx}`);
    if (cr) cr.textContent = outMeta.fmt(outMeta.fn(sol));
  } catch (e) {
    if (!isAbortError(e)) throw e;
  }
}

function buildPlotStage() {
  const sc = getScenario();
  curve1DCache.clear();
  document.getElementById("plot-scen-id").textContent = sc.id;
  document.getElementById("plot-scen-title").textContent = sc.title;
  document.getElementById("plot-scen-story").innerHTML = storyHtml(sc.story);

  document.getElementById("flip-kicker").textContent = sc.isSolvability ? "SOLVABILITY & CONDITIONING TRAP" : "ECONOMIC BREAKPOINT";
  document.getElementById("flip-summary-text").textContent = sc.flip;
  updateFlipChip(sc);

  renderChapterGuidePreview(sc);
  renderLegend(sc);

  const banner = document.getElementById("contour-active-banner");
  const stage = document.getElementById("plot-stage");
  const palPills = document.querySelector(".palette-pills");
  if (palPills) palPills.style.visibility = sc.tier >= 2 ? "visible" : "hidden";
  applySmartSplit();
  const optsHtml = (selectedId) => OUTPUT_CATALOG.map(o => `<option value="${o.id}" ${o.id === selectedId ? "selected" : ""}>${o.label}</option>`).join("");

  if (sc.tier === 1) {
    banner.hidden = true;
    const gridCls = "plot-grid-2x2";
    const isHero = state.heroPanelIdx !== null;

    stage.innerHTML = `
      ${isHero ? `<div class="plot-toolbar"><div class="toolbar-group"><button id="back-grid-btn" class="btn sm active" type="button">\u2190 Back to 2\u00d72</button></div></div>` : ""}
      <div class="multi-axis-shell no-y">
        <div class="${gridCls} ${isHero ? "hero-1x1" : ""}">
          ${state.plottedOutputs.map((oid, i) => `
            <div class="contour-panel ${i === state.targetSlot ? "target-slot" : ""} ${isHero && state.heroPanelIdx === i ? "expanded" : ""}" data-slot="${i}" ${isHero && state.heroPanelIdx !== i ? "hidden" : ""}>
              <div class="contour-panel-head" data-slot-head="${i}" title="Click to set P${i + 1} as target slot for Plant Responses">
                <div class="panel-head-left">
                  <span class="slot-badge" style="font-size:13px;font-weight:600;font-variant-numeric:tabular-nums">P${i + 1}</span>
                  <select class="panel-select" style="font-size:13px;font-weight:600;font-variant-numeric:tabular-nums" data-pidx="${i}" aria-label="Select output for P${i + 1}">${optsHtml(oid)}</select>
                </div>
                <div class="panel-head-right">
                  <span class="contour-readout" style="font-size:13px;font-weight:600;font-variant-numeric:tabular-nums" id="cr-${i}">-</span>
                  <button type="button" class="expand-btn" data-expand="${i}" title="${isHero ? "Collapse" : "Expand 1×1"}">${isHero ? "Grid" : "⤢"}</button>
                </div>
              </div>
              <div class="curve1d-canvas-box"><canvas id="c1d-${i}" data-pidx="${i}"></canvas></div>
            </div>
          `).join("")}
        </div>
      </div>
    `;

    wireCommonGridControls(stage, sc);
    stage.querySelectorAll("canvas[data-pidx]").forEach(cvs => attach1DDrag(cvs, sc));
  } else if (sc.tier === 2 || sc.tier === 3) {
    banner.hidden = true;
    const gridCls = "plot-grid-2x2";
    const isHero = state.heroPanelIdx !== null;

    stage.innerHTML = `
      ${isHero ? `<div class="plot-toolbar"><div class="toolbar-group"><button id="back-grid-btn" class="btn sm active" type="button">\u2190 Back to 2\u00d72</button></div></div>` : ""}
      <div class="multi-axis-shell no-y">
        <div class="${gridCls} ${isHero ? "hero-1x1" : ""}">
          ${state.plottedOutputs.map((oid, i) => `
            <div class="contour-panel ${i === state.targetSlot ? "target-slot" : ""} ${isHero && state.heroPanelIdx === i ? "expanded" : ""}" data-slot="${i}" ${isHero && state.heroPanelIdx !== i ? "hidden" : ""}>
              <div class="contour-panel-head" data-slot-head="${i}" title="Click to set P${i + 1} as target slot for Plant Responses">
                <div class="panel-head-left">
                  <span class="slot-badge" style="font-size:13px;font-weight:600;font-variant-numeric:tabular-nums">P${i + 1}</span>
                  <select class="panel-select" style="font-size:13px;font-weight:600;font-variant-numeric:tabular-nums" data-pidx="${i}" aria-label="Select output for P${i + 1}">${optsHtml(oid)}</select>
                </div>
                <div class="panel-head-right">
                  <span class="contour-readout" style="font-size:13px;font-weight:600;font-variant-numeric:tabular-nums" id="cr-${i}">-</span>
                  <button type="button" class="expand-btn" data-expand="${i}" title="${isHero ? "Collapse" : "Expand 1×1"}">${isHero ? "Grid" : "⤢"}</button>
                </div>
              </div>
              <div class="contour-canvas-box"><canvas id="c2d-${i}" data-pidx="${i}"></canvas></div>
            </div>
          `).join("")}
        </div>
      </div>
    `;

    wireCommonGridControls(stage, sc);
    stage.querySelectorAll("canvas[data-pidx]").forEach(cvs => attachSquareDrag(cvs, sc));
  } else if (sc.tier === 4) {
    const outMeta = OUT_BY_ID[state.plottedOutputs[0]] || OUTPUT_CATALOG[0];
    updateContourBanner(sc, outMeta);

    const stopLabels = ["L", "M", "H"];
    stage.innerHTML = `
      <div class="multi-axis-shell no-y">
        <div class="strip-1x3" data-kpi="${outMeta.id}">
          ${state.var4Stops.map((v4, i) => `
            <div class="regime-col ${i === state.activeRegimeIdx ? "selected" : ""}" data-ridx="${i}">
              <div class="regime-col-head">
                <span class="regime-col-title" style="font-size:13px;font-weight:600;font-variant-numeric:tabular-nums">${stopLabels[i]}: ${sc.var4.fmtStop(v4)} <span class="active-dot-pill" ${i === state.activeRegimeIdx ? "" : "hidden"}>ACTIVE</span></span>
                <span class="regime-col-val" style="font-size:13px;font-weight:600;font-variant-numeric:tabular-nums" id="rm-${i}">-</span>
              </div>
              <div class="regime-canvas-box"><canvas id="c4-${i}" data-ridx="${i}"></canvas></div>
            </div>
          `).join("")}
        </div>
      </div>
    `;
    stage.insertAdjacentHTML("beforeend",
      `<div class="colorbar-row"><canvas id="colorbar-s4" class="colorbar-h" aria-label="Shared contour colorbar"></canvas></div>
       <div id="regime-summary" class="regime-summary" aria-label="Regime shift summary"></div>`);
    stage.querySelectorAll(".regime-col").forEach(col => {
      col.addEventListener("click", () => {
        state.activeRegimeIdx = parseInt(col.dataset.ridx, 10);
        syncMultiPanelHighlight();
        updateLive(false);
      });
    });
    stage.querySelectorAll("canvas[data-ridx]").forEach(cvs => attachSquareDrag(cvs, sc, () => {
      state.activeRegimeIdx = parseInt(cvs.dataset.ridx, 10);
      syncMultiPanelHighlight();
    }));
  } else if (sc.tier === 5) {
    const outMeta = OUT_BY_ID[state.plottedOutputs[0]] || OUTPUT_CATALOG[0];
    updateContourBanner(sc, outMeta);

    const stopNames = ["L", "M", "H"];
    const rowSub = cleanVarLabel(sc.var5.label);
    const colSub = cleanVarLabel(sc.var4.label);
    let gridHtml = `<div class="m-corner">${rowSub} ↓<br>${colSub} →</div>`
      + state.var4Stops.map((v4, c) => `<div class="m-col-head">${stopNames[c]}: ${sc.var4.fmtStop(v4)}</div>`).join("");
    state.var5Stops.forEach((v5, r) => {
      gridHtml += `<div class="m-row-head">${stopNames[r]}: ${sc.var5.fmtStop(v5)}</div>`;
      state.var4Stops.forEach((v4, c) => {
        const sel = r === state.activeMatrixRow && c === state.activeMatrixCol;
        gridHtml += `<div class="m-cell ${sel ? "selected" : ""}" data-r="${r}" data-c="${c}">
          <div class="m-cell-top"><span id="mc-val-${r}-${c}">-</span><span class="active-dot-pill" title="Active cell" ${sel ? "" : "hidden"}>●</span></div>
          <div class="m-cell-canvas"><canvas id="c5-${r}-${c}" data-r="${r}" data-c="${c}"></canvas></div>
        </div>`;
      });
    });
    stage.innerHTML = `
      <div class="multi-axis-shell no-y">
        <div class="matrix-3x3-wrap" data-kpi="${outMeta.id}"><div class="matrix-3x3">${gridHtml}</div>
        <canvas id="colorbar-s5" class="colorbar-v" aria-label="Shared contour colorbar"></canvas></div>
      </div>
    `;
    stage.querySelectorAll(".m-cell").forEach(cell => {
      cell.addEventListener("click", () => {
        state.activeMatrixRow = parseInt(cell.dataset.r, 10);
        state.activeMatrixCol = parseInt(cell.dataset.c, 10);
        syncMultiPanelHighlight();
        updateLive(false);
      });
    });
    stage.querySelectorAll("canvas[data-r]").forEach(cvs => attachSquareDrag(cvs, sc, () => {
      state.activeMatrixRow = parseInt(cvs.dataset.r, 10);
      state.activeMatrixCol = parseInt(cvs.dataset.c, 10);
      syncMultiPanelHighlight();
    }));
  }
  // Plot-card hover spotlight state (PFD visual via data-kpi delegation).
  stage.querySelectorAll(".contour-panel[data-slot]").forEach(panel => {
    const oid = state.plottedOutputs[parseInt(panel.dataset.slot, 10)];
    if (oid) panel.dataset.kpi = oid;
  });
  stage.querySelectorAll("[data-kpi]").forEach(el => {
    const plotOid = () => (el.dataset.slot !== undefined
      ? (state.plottedOutputs[parseInt(el.dataset.slot, 10)] || el.dataset.kpi)
      : el.dataset.kpi);
    el.addEventListener("pointerenter", () =>
      setCalcHover("plot", plotOid(), freeUnitForVar(sc.xVar)));
    el.addEventListener("pointerleave", () => clearCalcHover("plot", plotOid()));
  });
}

function wireCommonGridControls(stage, sc) {
  const backBtn = document.getElementById("back-grid-btn");
  if (backBtn) backBtn.addEventListener("click", () => { state.heroPanelIdx = null; buildPlotStage(); updateLive(true); });

  stage.querySelectorAll("[data-slot-head]").forEach(hd => {
    hd.addEventListener("click", (e) => {
      if (e.target.closest("select, button")) return;
      state.targetSlot = parseInt(hd.dataset.slotHead, 10);
      stage.querySelectorAll(".contour-panel").forEach(p => p.classList.toggle("target-slot", parseInt(p.dataset.slot, 10) === state.targetSlot));
      document.getElementById("calc-hint").textContent = `Pin P${state.targetSlot + 1}`;
    });
  });

  stage.querySelectorAll(".expand-btn").forEach(btn => {
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      const idx = parseInt(btn.dataset.expand, 10);
      state.heroPanelIdx = state.heroPanelIdx === idx ? null : idx;
      buildPlotStage();
      updateLive(true);
    });
  });

  stage.querySelectorAll(".panel-select").forEach(sel => {
    sel.addEventListener("change", () => {
      const idx = parseInt(sel.dataset.pidx, 10);
      state.plottedOutputs[idx] = sel.value;
      state.targetSlot = idx;
      // Single-panel switch: redraw only this panel, preserve the
      // other panels (and their cached curves) exactly as drawn.
      if (state.lastSolution) {
        renderPlantResponses(state.lastSolution);
        redrawSinglePanel(idx);
      } else {
        curve1DCache.delete(`c1d-${idx}`);
        updateLive(true);
      }
    });
  });
}

function attach1DDrag(cvs, sc) {
  let dragging = false;
  const applyEv = (e, commit) => {
    const rect = cvs.getBoundingClientRect();
    const box = cvs._plotBox || { ox: 52, pw: rect.width - 64 };
    const frac = clamp((e.clientX - rect.left - box.ox) / box.pw, 0, 1);
    const raw = sc.xVar.min + frac * (sc.xVar.max - sc.xVar.min);
    state.values[sc.xVar.key] = Math.round(raw / sc.xVar.step) * sc.xVar.step;
    if (commit) updateLive(false);
    else updateFastPointOnly();
  };
  cvs.addEventListener("pointerdown", e => { if (e.button !== 0) return; dragging = true; try { cvs.setPointerCapture(e.pointerId); } catch (_) {} applyEv(e, false); });
  cvs.addEventListener("pointermove", e => { if (dragging) applyEv(e, false); });
  cvs.addEventListener("pointerup",   e => { if (!dragging) return; dragging = false; applyEv(e, true); });
  const cancelDrag = () => { dragging = false; };
  cvs.addEventListener("pointercancel", cancelDrag);
  cvs.addEventListener("lostpointercapture", cancelDrag);
}

function attachSquareDrag(cvs, sc, onPick) {
  let dragging = false;
  const applyEv = (e, commit) => {
    if (onPick) onPick();
    const rect = cvs.getBoundingClientRect();
    const box = cvs._plotBox || { ox: 12, oy: 12, size: Math.min(rect.width, rect.height) - 24 };
    const fx = clamp((e.clientX - rect.left - box.ox) / box.size, 0, 1);
    const fy = clamp(1 - (e.clientY - rect.top - box.oy) / box.size, 0, 1);
    const vx = sc.xVar.min + fx * (sc.xVar.max - sc.xVar.min);
    const vy = sc.yVar.min + fy * (sc.yVar.max - sc.yVar.min);
    state.values[sc.xVar.key] = Math.round(vx / sc.xVar.step) * sc.xVar.step;
    state.values[sc.yVar.key] = Math.round(vy / sc.yVar.step) * sc.yVar.step;
    if (commit) updateLive(false);
    else updateFastPointOnly();
  };
  cvs.addEventListener("pointerdown", e => { if (e.button !== 0) return; dragging = true; try { cvs.setPointerCapture(e.pointerId); } catch (_) {} applyEv(e, false); });
  cvs.addEventListener("pointermove", e => { if (dragging) applyEv(e, false); });
  cvs.addEventListener("pointerup",   e => { if (!dragging) return; dragging = false; applyEv(e, true); });
  const cancelDrag = () => { dragging = false; };
  cvs.addEventListener("pointercancel", cancelDrag);
  cvs.addEventListener("lostpointercapture", cancelDrag);
}

function isAbortError(e) {
  return !!e && (e.name === "AbortError" || e.code === 20);
}

function cancelActiveSolver() {
  try { getActiveSolver().cancelAll?.(); }
  catch (e) { if (!isAbortError(e)) throw e; }
}

function clearSweepBar(token) {
  if (token !== undefined && token !== state.sweepToken) return;
  const bar = document.getElementById("sweep-bar");
  if (bar) bar.classList.remove("active");
}

async function drawCurrentPlots(sol, recomputeGrids = true, token = state.sweepToken) {
  try {
    await drawCurrentPlotsInner(sol, recomputeGrids, token);
  } catch (e) {
    if (!isAbortError(e)) throw e;
  }
}

async function drawCurrentPlotsInner(sol, recomputeGrids = true, token = state.sweepToken) {
  const sc = getScenario();
  const solver = getActiveSolver();

  const tbSlice = document.getElementById("tb-slice-val");
  if (tbSlice && sc.zVar) {
    const dec = sc.zVar.step < 0.05 ? 2 : (sc.zVar.step < 1 ? 1 : 0);
    const val = state.values[sc.zVar.key] ?? sc.zVar.base;
    tbSlice.textContent = `${fmt(val, dec)}${sc.zVar.unit ? " " + sc.zVar.unit : ""}`;
  }

  if (sc.tier === 1) {
    const cols = 2;
    const total = state.plottedOutputs.length;
    const baseParams = buildPlantParams(sc);

    await Promise.all(state.plottedOutputs.map(async (oid, i) => {
      if (state.heroPanelIdx !== null && state.heroPanelIdx !== i) return;
      const outMeta = OUT_BY_ID[oid] || OUTPUT_CATALOG[0];
      const cvs = document.getElementById(`c1d-${i}`);
      if (!cvs) return;
      const cacheKey = `c1d-${i}`;
      let curve = curve1DCache.get(cacheKey);
      if (recomputeGrids || !curve) {
        curve = await solver.evaluate1D(sc, outMeta, baseParams, 64);
        if (token !== state.sweepToken && recomputeGrids) return;
        curve1DCache.set(cacheKey, curve);
      }
      const isBottomRow = state.heroPanelIdx !== null || i >= total - cols;
      draw1DCurvePlot(cvs, sc, outMeta, curve, sol, isBottomRow);
      const cr = document.getElementById(`cr-${i}`);
      if (cr) cr.textContent = outMeta.fmt(outMeta.fn(sol));
    }));
  } else if (sc.tier === 2 || sc.tier === 3) {
    const cols = 2;
    const total = state.plottedOutputs.length;
    const baseParams = buildPlantParams(sc);
    const nGrid = cols === 3 ? 16 : 22;

    await Promise.all(state.plottedOutputs.map(async (oid, i) => {
      if (state.heroPanelIdx !== null && state.heroPanelIdx !== i) return;
      const outMeta = OUT_BY_ID[oid] || OUTPUT_CATALOG[0];
      const cvs = document.getElementById(`c2d-${i}`);
      if (cvs) {
        if (recomputeGrids || !cvs._offscreen) {
          const grid = await solver.evaluateGrid(sc, outMeta, baseParams, nGrid, nGrid, state.solvMode);
          if (token !== state.sweepToken) return;
          const isLeftCol = state.heroPanelIdx !== null || (i % cols === 0);
          const isBottomRow = state.heroPanelIdx !== null || (i >= total - cols);
          drawContourPlot(cvs, sc, outMeta, grid, { compact: cols === 3, showXTicks: isBottomRow, showYTicks: isLeftCol, palette: state.palette });
        } else {
          drawCrosshairOverlay(cvs, sc, cols === 3);
        }
      }
      const cr = document.getElementById(`cr-${i}`);
      if (cr) cr.textContent = outMeta.fmt(outMeta.fn(sol));
    }));
  } else if (sc.tier === 4) {
    const outMeta = OUT_BY_ID[state.plottedOutputs[0]] || OUTPUT_CATALOG[0];
    let grids = null, fixedScale = null;
    if (recomputeGrids) {
      grids = await Promise.all(state.var4Stops.map(v4 => {
        const patch = { [sc.var4.key]: v4, ...(sc.var4.extraPatch ? sc.var4.extraPatch(v4) : {}) };
        return solver.evaluateGrid(sc, outMeta, buildPlantParams(sc, patch), 20, 20, state.solvMode);
      }));
      if (token !== state.sweepToken) return;
      const gMin = Math.min(...grids.map(g => g.vMin));
      const gMax = Math.max(...grids.map(g => g.vMax));
      fixedScale = { vMin: gMin, vMax: gMax, ...chooseMatrixContourStep(grids, 5) };
      updateContourBanner(sc, outMeta, fixedScale);
      lastColorbar = { tier: 4, grids, outMeta, vMin: gMin, vMax: gMax };
      redrawColorbar();
      const rsEl = document.getElementById("regime-summary");
      if (rsEl) {
        const rows = regimeShiftSummary(grids, outMeta);
        rsEl.innerHTML = `<strong>Regime Shift Summary</strong> ` + rows.map((r, i) =>
          `<span class="regime-summary-row">${"LMH"[i]}: ${outMeta.fmt(r.vMin)} – ${outMeta.fmt(r.vMax)} (mid ${outMeta.fmt(r.mid)})</span>`).join(" · ");
      }
    } else redrawColorbar();
    await Promise.all(state.var4Stops.map(async (v4, i) => {
      const patch = { [sc.var4.key]: v4, ...(sc.var4.extraPatch ? sc.var4.extraPatch(v4) : {}) };
      const cvs = document.getElementById(`c4-${i}`);
      if (cvs) {
        if (recomputeGrids || !cvs._offscreen) {
          drawContourPlot(cvs, sc, outMeta, grids ? grids[i] : null, {
            compact: false, showXTicks: true, showYTicks: i === 0, fixedScale, palette: state.palette
          });
        } else {
          drawCrosshairOverlay(cvs, sc, false);
        }
        tagLocalDelta(document.querySelector(`.regime-col[data-ridx="${i}"] .regime-col-title`),
          grids ? grids[i] : null, fixedScale);
      }
      const { sol: sReg } = await solver.solvePoint(buildPlantParams(sc, patch), sc);
      const rm = document.getElementById(`rm-${i}`);
      if (rm) rm.textContent = outMeta.fmt(outMeta.fn(sReg));
    }));
  } else if (sc.tier === 5) {
    const outMeta = OUT_BY_ID[state.plottedOutputs[0]] || OUTPUT_CATALOG[0];
    let grids = null, fixedScale = null;
    if (recomputeGrids) {
      const gridPromises = [];
      state.var5Stops.forEach((v5, r) => {
        state.var4Stops.forEach((v4, c) => {
          const patch = {
            [sc.var4.key]: v4, ...(sc.var4.extraPatch ? sc.var4.extraPatch(v4) : {}),
            [sc.var5.key]: v5, ...(sc.var5.extraPatch ? sc.var5.extraPatch(v5) : {})
          };
          gridPromises.push(
            solver.evaluateGrid(sc, outMeta, buildPlantParams(sc, patch), 16, 16, state.solvMode)
              .then(g => ({ r, c, g }))
          );
        });
      });
      const resolved = await Promise.all(gridPromises);
      if (token !== state.sweepToken) return;
      grids = [[], [], []];
      let gMin = Infinity, gMax = -Infinity;
      for (const { r, c, g } of resolved) {
        grids[r][c] = g;
        if (g.vMin < gMin) gMin = g.vMin;
        if (g.vMax > gMax) gMax = g.vMax;
      }
      if (Number.isFinite(gMin) && gMax > gMin) {
        fixedScale = { vMin: gMin, vMax: gMax, ...chooseMatrixContourStep(grids, 5) };
      } else if (sc.isSolvability && state.solvMode === "C") {
        // Structural-conflict cells carry no finite logK range; state
        // the lattice the conditioning contours would use.
        fixedScale = { vMin: 2.8, vMax: 10.2, ...chooseMatrixContourStep([{ vMin: 2.8, vMax: 7.0 }], 5) };
      }
      if (fixedScale) updateContourBanner(sc, outMeta, fixedScale);
      if (Number.isFinite(gMin) && gMax > gMin) {
        lastColorbar = { tier: 5, grids, outMeta, vMin: gMin, vMax: gMax };
        redrawColorbar();
      }
    } else redrawColorbar();

    const cellTasks = [];
    state.var5Stops.forEach((v5, r) => {
      state.var4Stops.forEach((v4, c) => {
        cellTasks.push((async () => {
          const patch = {
            [sc.var4.key]: v4, ...(sc.var4.extraPatch ? sc.var4.extraPatch(v4) : {}),
            [sc.var5.key]: v5, ...(sc.var5.extraPatch ? sc.var5.extraPatch(v5) : {})
          };
          const cvs = document.getElementById(`c5-${r}-${c}`);
          if (cvs) {
            if (recomputeGrids || !cvs._offscreen) {
              drawContourPlot(cvs, sc, outMeta, grids ? grids[r][c] : null, {
                compact: true, showXTicks: r === 2, showYTicks: c === 0, fixedScale, palette: state.palette
              });
            } else {
              drawCrosshairOverlay(cvs, sc, true);
            }
            tagLocalDelta(document.getElementById(`mc-val-${r}-${c}`)?.parentElement,
              grids ? grids[r][c] : null, fixedScale);
          }
          const valEl = document.getElementById(`mc-val-${r}-${c}`);
          if (valEl) {
            if (sc.isSolvability) {
              const sv = await solver.solveSolvabilityPoint(state.values.tray_k, state.values.DF, v5, v4, state.solvMode);
              const shortTag = { CONVERGED: "OK", BOUNDARY: "EDGE", INFEASIBLE: "FOLD", STRUCTURAL_CONFLICT: "CONFLICT" }[sv.status] || sv.status;
              valEl.textContent = sv.code === 3 ? "CONFLICT" : `${shortTag}·${fmt(sv.logK, 1)}`;
              valEl.title = `${sv.status} · log10 κ(J) = ${fmt(sv.logK, 2)}`;
              valEl.style.color = sv.code === 0 ? "var(--ok)" : (sv.code === 1 ? "var(--amber)" : "var(--bad)");
              if (r === state.activeMatrixRow && c === state.activeMatrixCol) {
                lastSolvCode = sv.code;
                updateFlipChip(sc);
              }
            } else {
              const { sol: sCell } = await solver.solvePoint(buildPlantParams(sc, patch), sc);
              valEl.textContent = outMeta.fmt(outMeta.fn(sCell));
              valEl.style.color = "var(--accent-strong)";
            }
          }
        })());
      });
    });
    await Promise.all(cellTasks);
  }
}

function triggerHeavySweep(fn, options = {}) {
  const token = ++state.sweepToken;
  // Kill any in-flight EO batch from the superseded sweep instead of
  // letting it grind on behind the new one; its AbortError is caught
  // cleanly by updateLive / drawCurrentPlots. Metric-card switches
  // pass { cancel: false }: they reuse the current solution and
  // precomputed EO data, so the worker must not be terminated.
  if (options.cancel !== false) cancelActiveSolver();
  const bar = document.getElementById("sweep-bar");
  bar.classList.add("active");
  requestAnimationFrame(async () => {
    try {
      if (token !== state.sweepToken) return;
      await fn(token);
    } catch (e) {
      if (!isAbortError(e)) throw e;
    } finally {
      clearSweepBar(token);
    }
  });
}

async function updateFastPointOnly() {
  const pTok = ++pointToken;
  const sc = getScenario();
  try {
    const { sol, ms } = await getActiveSolver().solvePoint(buildPlantParams(sc), sc);
    if (pTok !== pointToken) return;
    state.lastSolution = sol;
    state.lastSolveMs = ms;
    renderHeaderStatus(sol);
    renderPlantResponses(sol);
    renderPfdState(sol);
    await drawCurrentPlots(sol, false, state.sweepToken);
  } catch (e) {
    if (!isAbortError(e)) throw e;
  }
}

async function updateLive(recomputeGrids = true, tokenOverride = null) {
  // triggerHeavySweep / selectScenario / reset pass their token in so
  // one sweep increments state.sweepToken exactly once.
  const token = tokenOverride ?? (recomputeGrids ? ++state.sweepToken : state.sweepToken);
  const sc = getScenario();
  try {
    const { sol, ms } = await getActiveSolver().solvePoint(buildPlantParams(sc), sc);
    if (recomputeGrids && token !== state.sweepToken) return;
    state.lastSolution = sol;
    state.lastSolveMs = ms;
    renderPfdState(sol);
    renderSideControls(sol);
    await drawCurrentPlots(sol, recomputeGrids, token);
  } catch (e) {
    if (!isAbortError(e)) throw e;
  }
}

async function selectScenario(id) {
  resetPfdInteraction();
  const token = ++state.sweepToken;
  cancelActiveSolver();
  lastSolvCode = null;
  state.scenarioId = id;
  const sc = getScenario();
  state.visitedCases.add(sc.id);
  state.openChapters[sc.tier] = true;
  saveProgress();
  initScenario(sc);
  renderScenarioStrip();
  buildPlotStage();
  try {
    await updateLive(true, token);
  } finally {
    clearSweepBar(token);
  }
  await renderReaderContent(readerCallbacks());
}

// ---------- Event Wiring ----------
document.getElementById("plot-stage").addEventListener("wheel", (e) => {
  const sc = getScenario();
  if (!e.shiftKey || !sc.zVar) return;
  e.preventDefault();
  const z = sc.zVar;
  const dir = e.deltaY < 0 ? 1 : -1;
  const cur = state.values[z.key] ?? z.base;
  const next = clamp(Math.round((cur + dir * z.step) / z.step) * z.step, z.min, z.max);
  if (Math.abs(next - cur) < 1e-9) return;
  state.values[z.key] = next;
  triggerHeavySweep((token) => updateLive(true, token));
}, { passive: false });

const statusBtn = document.getElementById("status-pill");
const statusPop = document.getElementById("status-popover");
const dofBtn = document.getElementById("dof-pill");
const dofPop = document.getElementById("dof-popover");
const chapterRail = document.getElementById("chapter-rail");
const railBackdrop = document.getElementById("rail-backdrop");
const workspaceEl = document.getElementById("plots-workspace");

function closeAllPopovers() {
  statusPop.hidden = true;
  statusBtn.setAttribute("aria-expanded", "false");
  dofPop.hidden = true;
  dofBtn.setAttribute("aria-expanded", "false");
}

function closeMobileRail() {
  chapterRail.classList.remove("mobile-open");
  railBackdrop.hidden = true;
  if (window.__wbShell) window.__wbShell.setDrawer(chapterRail, false, "cases-btn");
}

function toggleChapterRail() {
  const opening = !chapterRail.classList.contains("drawer-open");
  if (window.__wbShell) window.__wbShell.setDrawer(chapterRail, opening, "cases-btn");
}

document.getElementById("rail-collapse-btn").addEventListener("click", closeMobileRail);
document.getElementById("rail-expand-btn").addEventListener("click", () => {
  if (window.__wbShell) window.__wbShell.setDrawer(chapterRail, true, "cases-btn");
});
railBackdrop.addEventListener("click", closeMobileRail);

document.querySelectorAll(".rail-mini-ch").forEach(btn => {
  btn.addEventListener("click", () => {
    const tier = parseInt(btn.dataset.miniCh, 10);
    state.openChapters[tier] = true;
    const first = SCENARIOS.find(s => s.tier === tier);
    if (first) selectScenario(first.id);
  });
});

document.querySelectorAll(".pin-pill").forEach(btn => {
  btn.addEventListener("click", () => {
    state.targetSlot = parseInt(btn.dataset.pinSlot, 10);
    document.querySelectorAll(".pin-pill").forEach((b, i) =>
      b.classList.toggle("active", i === state.targetSlot));
    document.querySelectorAll(".contour-panel").forEach(p =>
      p.classList.toggle("target-slot", parseInt(p.dataset.slot, 10) === state.targetSlot));
    if (state.lastSolution) renderPlantResponses(state.lastSolution);
  });
});

function stepCase(dir) {
  const idx = SCENARIOS.findIndex(s => s.id === state.scenarioId);
  const next = idx + dir;
  if (next >= 0 && next < SCENARIOS.length) selectScenario(SCENARIOS[next].id);
}
document.getElementById("prev-case-top").addEventListener("click", () => stepCase(-1));
document.getElementById("next-case-top").addEventListener("click", () => stepCase(1));
document.getElementById("prev-case-foot").addEventListener("click", () => stepCase(-1));
document.getElementById("next-case-foot").addEventListener("click", () => stepCase(1));

// Guide drawer <-> reader state sync (shell toggles the drawer class;
 // app owns reader content/state).
document.getElementById("guide-btn").addEventListener("click", () => {
  const panel = document.getElementById("inline-textbook-panel");
  if (panel && panel.classList.contains("drawer-open")) {
    openReader(state.readerTab || "guide", null, readerCallbacks());
  } else closeReader();
});
document.getElementById("guide-close-btn").addEventListener("click", () => closeReader());
document.getElementById("drawer-backdrop").addEventListener("click", () => closeReader());
document.addEventListener("wb:open-guide", () => {
  openReader(state.readerTab || "guide", null, readerCallbacks());
});

// Guide Reader Triggers
document.getElementById("plot-flip-badge").addEventListener("click", () => openReader("flip", null, readerCallbacks()));
document.getElementById("open-full-chapter-btn")?.addEventListener("click", () => openReader("guide", null, readerCallbacks()));
document.getElementById("open-model-guide-btn").addEventListener("click", () => { closeAllPopovers(); openReader("system", null, readerCallbacks()); });
document.getElementById("open-dof-guide-btn").addEventListener("click", () => { closeAllPopovers(); openReader("system", null, readerCallbacks()); });
document.querySelectorAll(".reader-tab").forEach(tab => {
  tab.addEventListener("click", () => {
    state.readerTab = tab.dataset.rtab;
    renderReaderContent(readerCallbacks());
  });
});

dofBtn.addEventListener("click", (e) => {
  e.stopPropagation();
  const willOpen = dofPop.hidden;
  closeAllPopovers();
  if (willOpen) { dofPop.hidden = false; dofBtn.setAttribute("aria-expanded", "true"); }
});

document.getElementById("close-status-pop").addEventListener("click", closeAllPopovers);

statusBtn.addEventListener("click", (e) => {
  e.stopPropagation();
  const willOpen = statusPop.hidden;
  closeAllPopovers();
  if (willOpen) { statusPop.hidden = false; statusBtn.setAttribute("aria-expanded", "true"); }

  const sol = state.lastSolution;
  if (!sol) return;
  const breachTiles = Array.from(document.querySelectorAll("#calc-vars-grid .calc-tile.bad, #calc-vars-grid .calc-tile.warn"));
  if (breachTiles.length > 0) {
    breachTiles.forEach(t => {
      t.classList.remove("flash-breach");
      void t.offsetWidth;
      t.classList.add("flash-breach");
    });
  }
  const unitPriority = [
    ["hotspot", "R-403"], ["inerts", "SP-401"], ["surge", "C-404"],
    ["flood", "T-402"], ["spec", "T-402"], ["coking", "R-401"], ["sn", "R-402"]
  ];
  for (const [key, uid] of unitPriority) {
    if (sol.sol[key] === "bad" || sol.sol[key] === "warn") {
      state.selectedUnit = uid;
      renderPfdState(sol);
      break;
    }
  }
});

document.addEventListener("click", (e) => {
  if (!e.target.closest("#status-dd-wrap") && !e.target.closest("#dof-dd-wrap")) closeAllPopovers();
});
document.addEventListener("keydown", (e) => {
  if (e.key === "[" || e.key === "]") {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.target.closest && e.target.closest("input, textarea, select, [contenteditable]")) return;
    if (e.key === "[") toggleChapterRail(); else toggleTextbook();
    return;
  }
  if (e.key === "Escape") {
    resetPfdInteraction();
    closeAllPopovers();
    closeMobileRail();
  }
});

document.getElementById("flowsheet-jump-btn").addEventListener("click", () => {
  const el = document.getElementById("pfd-pane");
  if (el) el.scrollIntoView({ behavior: "smooth", block: "start" });
});

document.getElementById("reset-btn").addEventListener("click", () => {
  resetPfdInteraction();
  const token = ++state.sweepToken;
  cancelActiveSolver();
  state.userDraggedSplit = false;
  delete document.body.dataset.userDraggedSplit;
  const pfdPaneEl = document.getElementById("pfd-pane");
  if (pfdPaneEl) pfdPaneEl.style.flex = "";
  applySmartSplit();
  initScenario(getScenario());
  state.viewBox = { ...SECTION_RECTS.fit };
  applyViewBox();
  buildPlotStage();
  updateLive(true, token).finally(() => clearSweepBar(token));
});

// PFD Zoom & Pan
document.querySelectorAll(".pfd-toolbar .pill[data-view]").forEach(btn => {
  btn.addEventListener("click", () => {
    document.querySelectorAll(".pfd-toolbar .pill[data-view]").forEach(b => b.classList.toggle("active", b === btn));
    state.viewBox = { ...SECTION_RECTS[btn.dataset.view] };
    applyViewBox();
  });
});
document.getElementById("focus-scenario-btn")?.addEventListener("click", () => {
  state.viewBox = { ...SECTION_RECTS[getScenario().zoomView || "fit"] };
  applyViewBox();
});
function zoomBy(factor) {
  const vb = state.viewBox;
  const nw = clamp(vb.w * factor, 520, CANVAS.w), nh = nw * (CANVAS.h / CANVAS.w);
  vb.x = clamp(vb.x + (vb.w - nw) / 2, 0, CANVAS.w - nw);
  vb.y = clamp(vb.y + (vb.h - nh) / 2, 0, CANVAS.h - nh);
  vb.w = nw; vb.h = nh;
  applyViewBox();
}
document.getElementById("zoom-in")?.addEventListener("click", () => zoomBy(0.78));
document.getElementById("zoom-out")?.addEventListener("click", () => zoomBy(1.28));

const vp = document.getElementById("pfd-viewport");
let panStart = null;
if (vp) vp.addEventListener("pointerdown", e => {
  if (e.button !== 0) return;
  if (e.target.closest(".unit-group")) return;
  panStart = { x: e.clientX, y: e.clientY, vx: state.viewBox.x, vy: state.viewBox.y };
  vp.setPointerCapture(e.pointerId);
});
if (vp) vp.addEventListener("pointermove", e => {
  if (!panStart) return;
  const rect = vp.getBoundingClientRect();
  state.viewBox.x = clamp(panStart.vx - (e.clientX - panStart.x) * (state.viewBox.w / rect.width), 0, CANVAS.w - state.viewBox.w);
  state.viewBox.y = clamp(panStart.vy - (e.clientY - panStart.y) * (state.viewBox.h / rect.height), 0, CANVAS.h - state.viewBox.h);
  applyViewBox();
});
if (vp) vp.addEventListener("pointerup", () => { panStart = null; });
if (vp) vp.addEventListener("pointercancel", () => { panStart = null; });
if (vp) vp.addEventListener("lostpointercapture", () => { panStart = null; });
if (vp) vp.addEventListener("wheel", e => {
  // Zoom only when the pointer is inside one of the 3 drawn plant
  // bands (Section A/B/C .band-bg rects as rendered); in the margins
  // around them the wheel scrolls the page normally.
  const bands = document.querySelectorAll(".pfd-svg:not([hidden]) .band-bg");
  let inside = false;
  bands.forEach(b => {
    const r = b.getBoundingClientRect();
    if (e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom) inside = true;
  });
  if (!inside) return;
  e.preventDefault();
  zoomBy(e.deltaY > 0 ? 1.12 : 0.89);
}, { passive: false });

let resizeTimer = null;
window.addEventListener("resize", () => {
  // Debounced redraw from cached grids only: a resize must never
  // recompute WASM grids.
  if (resizeTimer) clearTimeout(resizeTimer);
  resizeTimer = setTimeout(() => {
    resizeTimer = null;
    if (state.lastSolution) drawCurrentPlots(state.lastSolution, false);
  }, 150);
});


// ---------- 7-track layout, splitters, theme (Job 2) ----------
const LAYOUT_KEY = "meoh_wb_layout_v2";
const THEME_KEY = "meoh_wb_theme";
let layoutPrefs = {};
try { layoutPrefs = JSON.parse(localStorage.getItem(LAYOUT_KEY) || "{}") || {}; } catch (_) { layoutPrefs = {}; }
function saveLayoutPrefs() {
  try { localStorage.setItem(LAYOUT_KEY, JSON.stringify(layoutPrefs)); } catch (_) {}
}
let layoutRaf = null;
function scheduleCachedRedraw() {
  if (layoutRaf) return;
  layoutRaf = requestAnimationFrame(() => {
    layoutRaf = null;
    if (state.lastSolution) drawCurrentPlots(state.lastSolution, false);
  });
}
function applyLayoutPrefs() {
  const ws = document.getElementById("plots-workspace");
  if (!ws) return;
  const setVar = (name, v) => { if (v) ws.style.setProperty(name, v + "px"); else ws.style.removeProperty(name); };
  setVar("--rail-w", layoutPrefs.railW);
  setVar("--controls-w", layoutPrefs.controlsW);
  setVar("--textbook-w", layoutPrefs.textbookW);
  ws.classList.toggle("textbook-collapsed", !!layoutPrefs.textbookCollapsed);
  const vars = document.getElementById("controls-vars");
  if (vars) vars.style.flex = layoutPrefs.controlsSplit ? `0 0 ${layoutPrefs.controlsSplit}px` : "";
  const pfdCard = document.getElementById("pfd-card");
  const pfdVp = document.getElementById("pfd-viewport");
  if (pfdCard) {
    // Anchored left (never auto-centered) so the PFD card left edge
    // stays aligned with the workspace track edge on resize.
    pfdCard.style.width = layoutPrefs.pfdW ? layoutPrefs.pfdW + "px" : "";
    pfdCard.style.marginLeft = "0";
    pfdCard.style.marginRight = "";
  }
  if (pfdVp) pfdVp.style.height = layoutPrefs.pfdH ? layoutPrefs.pfdH + "px" : "";
}
function toggleTextbook() {
  const panel = document.getElementById("inline-textbook-panel");
  const opening = !(panel && panel.classList.contains("drawer-open"));
  if (opening) openReader(state.readerTab || "guide", null, readerCallbacks());
  else {
    closeReader();
    if (window.__wbShell) window.__wbShell.setDrawer(panel, false, "guide-btn");
  }
}
function applyTheme() {
  // Light-only canonical theme (HANDOFF_SPEC Section 1): no toggle.
  document.documentElement.dataset.theme = "light";
  try { localStorage.setItem(THEME_KEY, "light"); } catch (_) {}
}
function initTheme() { applyTheme(); }
function initPanelResize() {
  applyLayoutPrefs();
  saveLayoutPrefs();
  const ws = document.getElementById("plots-workspace");
  const dims = {
    "col-rail":       { keys: ["railW"],         axis: "x", sign: 1 },
    "col-controls":   { keys: ["controlsW"],     axis: "x", sign: -1 },
    "col-textbook":   { keys: ["textbookW"],     axis: "x", sign: -1 },
    "controls-split": { keys: ["controlsSplit"], axis: "y", sign: 1 },
    "pfd-right":      { keys: ["pfdW"],          axis: "x", sign: 1 },
    "pfd-bottom":     { keys: ["pfdH"],          axis: "y", sign: 1 },
    "pfd-corner":     { keys: ["pfdW", "pfdH"],  axis: "xy", sign: 1 }
  };
  const bounds = {
    railW: [160, 360], controlsW: [200, 380], textbookW: [260, 560],
    controlsSplit: [110, 900], pfdW: [520, 4000], pfdH: [220, 1000]
  };
  const measure = (key) => {
    const el = {
      railW: document.getElementById("chapter-rail"),
      controlsW: document.getElementById("right-aside"),
      textbookW: document.getElementById("inline-textbook-panel"),
      controlsSplit: document.getElementById("controls-vars"),
      pfdW: document.getElementById("pfd-card"),
      pfdH: document.getElementById("pfd-viewport")
    }[key];
    if (!el) return 300;
    const r = el.getBoundingClientRect();
    return Math.round(key.endsWith("W") ? r.width : r.height);
  };
  document.querySelectorAll("[data-resize]").forEach(handle => {
    const cfg = dims[handle.dataset.resize];
    if (!cfg) return;
    handle.addEventListener("pointerdown", (e) => {
      if (e.button !== 0) return;
      if (window.innerWidth <= 980) return;
      e.preventDefault();
      const startX = e.clientX, startY = e.clientY;
      const starts = {};
      cfg.keys.forEach(k => { starts[k] = layoutPrefs[k] || measure(k); });
      document.body.classList.add("panel-resizing");
      handle.classList.add("active");
      try { handle.setPointerCapture(e.pointerId); } catch (_) {}
      let finished = false;
      const onMove = (ev) => {
        if (finished) return;
        cfg.keys.forEach(k => {
          const delta = k.endsWith("W") ? (ev.clientX - startX) : (ev.clientY - startY);
          const signed = cfg.sign * delta;
          let v = starts[k] + signed;
          let [lo, hi] = bounds[k];
          if (k === "pfdW") hi = Math.max(lo, document.getElementById("pfd-section").clientWidth - 28);
          if (k === "railW" || k === "controlsW" || k === "textbookW") {
            const others = ["railW", "controlsW", "textbookW"]
              .filter(o => o !== k)
              .reduce((sum, o) => sum + (layoutPrefs[o] || measure(o)), 0);
            hi = Math.min(hi, Math.max(lo, ws.clientWidth - others - 24 - 420));
          }
          if (k === "controlsSplit") {
            const aside = document.getElementById("right-aside");
            hi = Math.min(hi, Math.max(lo, aside.clientHeight - 220));
          }
          layoutPrefs[k] = Math.round(clamp(v, lo, hi));
        });
        applyLayoutPrefs();
        scheduleCachedRedraw();
      };
      const onUp = () => {
        if (finished) return;
        finished = true;
        handle.removeEventListener("pointermove", onMove);
        handle.removeEventListener("pointerup", onUp);
        handle.removeEventListener("pointercancel", onUp);
        handle.removeEventListener("lostpointercapture", onUp);
        handle.classList.remove("active");
        document.body.classList.remove("panel-resizing");
        saveLayoutPrefs();
        // Crisp redraw at final geometry (not the RAF-throttled one).
        if (state.lastSolution) drawCurrentPlots(state.lastSolution, false);
      };
      handle.addEventListener("pointermove", onMove);
      handle.addEventListener("pointerup", onUp);
      handle.addEventListener("pointercancel", onUp);
      handle.addEventListener("lostpointercapture", onUp);
    });
    handle.addEventListener("dblclick", (e) => {
      e.preventDefault();
      cfg.keys.forEach(k => { delete layoutPrefs[k]; });
      saveLayoutPrefs();
      applyLayoutPrefs();
      scheduleCachedRedraw();
    });
  });
}

// W5 shell events (index.html inline wiring -> app state).
function handleLayout(layout) {
  state.layoutMode = layout;
  document.body.dataset.layoutMode = layout === "pfd" ? "pfd" : "";
  if (layout === "split") {
    state.userDraggedSplit = false;
    delete document.body.dataset.userDraggedSplit;
    const pfd = document.getElementById("pfd-pane");
    if (pfd) pfd.style.flex = "";
    applySmartSplit();
  }
  window.dispatchEvent(new Event("resize"));
  setTimeout(() => {
    if (state.lastSolution) drawCurrentPlots(state.lastSolution, false);
    redrawColorbar();
  }, 60);
}
document.addEventListener("wb:layout", (e) => handleLayout(e.detail && e.detail.layout));
document.querySelectorAll(".layout-pills [data-layout]").forEach(btn =>
  btn.addEventListener("click", () => handleLayout(btn.dataset.layout)));
document.addEventListener("wb:palette", (e) => {
  const palette = e.detail && e.detail.palette;
  if (!["whisper", "ink", "rdbu"].includes(palette)) return;
  state.palette = palette;
  document.documentElement.dataset.palette = palette;
  document.body.dataset.palette = palette;
  document.querySelectorAll("[data-palette]").forEach(b =>
    b.classList.toggle("active", b.dataset.palette === palette));
  if (state.lastSolution) drawCurrentPlots(state.lastSolution, false);
  redrawColorbar();
});
const splitterEl = document.getElementById("splitter-bar");
if (splitterEl) {
  splitterEl.addEventListener("pointerdown", () => { state.userDraggedSplit = true; });
  splitterEl.addEventListener("dblclick", () => {
    state.userDraggedSplit = false;
    delete document.body.dataset.userDraggedSplit;
    applySmartSplit();
    setTimeout(() => { if (state.lastSolution) drawCurrentPlots(state.lastSolution, false); }, 60);
  });
}

// Boot sequence
loadProgress();
initTheme();
buildPfdSvg();
initPanelResize();
selectScenario("S1-01");
// Prefetch guide JSON in background so teasers & Chapter Guide preview hydrate immediately
ensureTextbookContent().then(() => {
  renderScenarioStrip();
  renderChapterGuidePreview(getScenario());
}).catch(() => {});

// Full-height Textbook column (lazy-loads content/*.json on demand)
import { fmt, fmtUSD, fmtUSDHtml, numUnit, cleanVarLabel } from "../data/formatters.js";
import { OUTPUT_CATALOG, OUT_BY_ID } from "../data/output-catalog.js";
import { SCENARIOS } from "../data/scenarios.js";
import { state, getScenario, saveProgress } from "./state.js";

const contentCache = {
  scenarioGuides: null,
  outputDocs: null,
  systemGuides: null,
  loadingPromise: null
};

/**
 * Load textbook JSON files once on demand (or read from window.__INLINE_CONTENT__ in single-file builds).
 */

const TERMS_HTML = `<p class="reader-terms"><strong>Plant basis:</strong> 5,000 t/day (~208.3 t/hr) refined methanol. <strong>Terms:</strong> IMPCA Grade AA (≥ 99.85 wt% methanol, ≤ 0.100 wt% water); MMBtu (million British thermal units, HHV basis); U.S. Gulf Coast (USGC); Integrity Operating Window (IOW); Safe Operating Limit (SOL); hourly gross profit; Specific Energy Consumption (SEC); Stoichiometric Number (SN); Reflux Ratio (RR); Surge Margin (SM); Start/Middle/End of Catalyst Run (SOR/MOR/EOR); Real-Time Optimizer (RTO); NRTL MESH (Non-Random Two-Liquid activity model with Material, Equilibrium, Summation and Heat equations); Equation-Oriented (EO).</p>`;

// KaTeX auto-render, currency-safe: only $$...$$ display and \(...\) inline;
// bare $...$ stays disabled so $/hr figures never enter math mode. Guarded
// with a brief poll because the KaTeX CDN scripts may load after first render.
function renderMath(el, attemptsLeft = 20) {
  if (!el) return;
  const fn = (typeof window !== "undefined") && window.renderMathInElement;
  if (typeof fn === "function") {
    try {
      fn(el, {
        delimiters: [
          { left: "$$", right: "$$", display: true },
          { left: "\\(", right: "\\)", display: false }
        ],
        throwOnError: false
      });
    } catch (e) { /* never break the reader on a math typeset failure */ }
    return;
  }
  if (attemptsLeft > 0 && typeof setTimeout === "function") {
    setTimeout(() => renderMath(el, attemptsLeft - 1), 250);
  }
}

export async function ensureTextbookContent() {
  if (contentCache.scenarioGuides && contentCache.outputDocs && contentCache.systemGuides) {
    return contentCache;
  }
  if (typeof window !== "undefined" && window.__INLINE_CONTENT__) {
    contentCache.scenarioGuides = window.__INLINE_CONTENT__.scenarioGuides;
    contentCache.outputDocs = window.__INLINE_CONTENT__.outputDocs;
    contentCache.systemGuides = window.__INLINE_CONTENT__.systemGuides;
    return contentCache;
  }
  if (!contentCache.loadingPromise) {
    contentCache.loadingPromise = Promise.all([
      fetch("./content/scenario-guides.json").then(r => r.json()),
      fetch("./content/output-docs.json").then(r => r.json()),
      fetch("./content/system-guides.json").then(r => r.json())
    ]).then(([sg, od, sy]) => {
      contentCache.scenarioGuides = sg;
      contentCache.outputDocs = od;
      contentCache.systemGuides = sy;
      return contentCache;
    });
  }
  return contentCache.loadingPromise;
}

export function getCachedScenarioGuide(id) {
  return (contentCache.scenarioGuides && contentCache.scenarioGuides[id]) || {};
}

export function updateReaderLiveStrip(sol) {
  const sc = getScenario();
  const strip = document.getElementById("reader-live-strip");
  if (!strip || !sol) return;
  const parts = [];
  if (sc.xVar) {
    const dec = sc.xVar.step < 0.05 ? 2 : (sc.xVar.step < 1 ? 1 : 0);
    parts.push(`${cleanVarLabel(sc.xVar.label)}: ${numUnit(fmt(state.values[sc.xVar.key], dec), sc.xVar.unit)}`);
  }
  if (sc.yVar) {
    const dec = sc.yVar.step < 0.05 ? 2 : (sc.yVar.step < 1 ? 1 : 0);
    parts.push(`${cleanVarLabel(sc.yVar.label)}: ${numUnit(fmt(state.values[sc.yVar.key], dec), sc.yVar.unit)}`);
  }
  parts.push(`Hourly gross profit: ${fmtUSDHtml(sol.margin_hr)}`);
  parts.push(`Hot-Spot: ${numUnit(fmt(sol.T_hotspot, 1), "°C")}`);
  strip.innerHTML = parts.map(p => `<span>${p}</span>`).join("");
}

export async function renderReaderContent({ onProgressChange, onSelectScenario } = {}) {
  const sc = getScenario();
  const body = document.getElementById("reader-body");
  if (!body) return;
  const crumb = document.getElementById("reader-breadcrumb");
  if (crumb) crumb.textContent = `${sc.id} · ${sc.shortTitle}`;
  document.querySelectorAll(".reader-tab").forEach(t => t.classList.toggle("active", t.dataset.rtab === state.readerTab));

  const sol = state.lastSolution;
  if (sol) updateReaderLiveStrip(sol);

  const { scenarioGuides, outputDocs, systemGuides } = await ensureTextbookContent();
  const guide = scenarioGuides[sc.id] || {};

  if (state.readerTab === "guide") {
    state.readCases.add(sc.id);
    saveProgress();
    if (onProgressChange) onProgressChange();
    body.innerHTML = `
      <h2>${sc.id}: ${sc.title}</h2>
      <p class="reader-lead">${guide.curiosityHook || sc.story}</p>
      ${TERMS_HTML}
      <div class="reader-section">
        <h3>1. Commercial Relevance — Why a 5,000 t/day Plant Cares</h3>
        ${(guide.commercialRelevance || [sc.story]).map(p => `<p>${p}</p>`).join("")}
      </div>
      <div class="reader-section">
        <h3>2. Why These Variables &amp; What to Watch on the Plots</h3>
        ${(guide.whyTheseVariables || []).map(p => `<p>${p}</p>`).join("")}
      </div>
      <div class="reader-section">
        <h3>3. Governing Equations &amp; Physical Mechanics</h3>
        <div class="eq-callout">${(guide.equations || []).map(e => `<div>${e}</div>`).join("")}</div>
      </div>
      <div class="reader-section">
        <h3>4. Practitioner Reality Check</h3>
        <div class="trap-callout">${guide.practitionerTrap || ""}</div>
      </div>
      ${sc.isSpecSwap ? `
      <div class="reader-section">
        <h3>5. Active EO Specification Swap (DOF = 0)</h3>
        <p>${sc.swapNote}</p>
      </div>` : ""}
    `;
  } else if (state.readerTab === "flip") {
    state.readCases.add(sc.id);
    saveProgress();
    if (onProgressChange) onProgressChange();
    body.innerHTML = `
      <h2>${sc.isSolvability ? "Solvability & Conditioning Trap" : "Economic Tipping Point"} · ${sc.id}</h2>
      <p class="reader-lead">${sc.flip}</p>
      ${TERMS_HTML}
      <div class="reader-section">
        <h3>Step-by-Step Mechanism Behind the Threshold</h3>
        ${(guide.commercialFlipDeepDive || [sc.flip]).map(p => `<p>${p}</p>`).join("")}
      </div>
      <div class="reader-section">
        <h3>Key Equations Governing This Flip</h3>
        <div class="eq-callout">${(guide.equations || []).map(e => `<div>${e}</div>`).join("")}</div>
      </div>
      <div class="reader-section">
        <h3>Practitioner Reality Check</h3>
        <div class="trap-callout">${guide.practitionerTrap || ""}</div>
      </div>
    `;
  } else if (state.readerTab === "metric") {
    const mId = outputDocs[state.readerMetricId] ? state.readerMetricId : "margin";
    const oMeta = OUT_BY_ID[mId] || OUTPUT_CATALOG[0];
    const mDoc = outputDocs[mId];
    const liveVal = sol ? oMeta.fmt(oMeta.fn(sol)) : "—";
    body.innerHTML = `
      <div class="metric-picker-bar">
        <label for="reader-metric-select">Plant Response:</label>
        <select id="reader-metric-select">
          ${OUTPUT_CATALOG.map(o => `<option value="${o.id}" ${o.id === mId ? "selected" : ""}>${o.label}</option>`).join("")}
        </select>
      </div>
      <h2>${oMeta.label}</h2>
      ${TERMS_HTML}
      <p class="reader-lead"><strong>Current Live Value:</strong> ${liveVal} &nbsp;·&nbsp; <strong>Plant Location:</strong> ${mDoc.unitTag}</p>
      <div class="reader-section">
        <h3>What This Metric Means</h3>
        ${mDoc.whatItMeans.map(p => `<p>${p}</p>`).join("")}
      </div>
      <div class="reader-section">
        <h3>How It Is Calculated (First Principles &amp; Workbench Model)</h3>
        <div class="eq-callout"><div>${mDoc.howCalculated}</div></div>
      </div>
      <div class="reader-section">
        <h3>Operating Limits (Integrity Operating Window (IOW) Warning &amp; Safe Operating Limit (SOL) Hard Limit)</h3>
        <div class="trap-callout">${mDoc.thresholds}</div>
      </div>
      <div class="reader-section">
        <h3>Commercial Relevance</h3>
        <p>${mDoc.commercialRelevance}</p>
      </div>
      <div class="reader-section">
        <h3>Explore Cases Where This Metric Dominates</h3>
        <div class="related-chips">
          ${(mDoc.relatedCases || []).map(cid => {
            const target = SCENARIOS.find(s => s.id === cid);
            return target ? `<button type="button" class="related-chip" data-jump-case="${cid}">${cid}: ${target.shortTitle}</button>` : "";
          }).join("")}
        </div>
      </div>
    `;
    body.querySelector("#reader-metric-select").addEventListener("change", (e) => {
      state.readerMetricId = e.target.value;
      renderReaderContent({ onProgressChange, onSelectScenario });
    });
    body.querySelectorAll("[data-jump-case]").forEach(btn => {
      btn.addEventListener("click", () => {
        state.readerTab = "guide";
        if (onSelectScenario) onSelectScenario(btn.dataset.jumpCase);
      });
    });
  } else if (state.readerTab === "system") {
    const ms = systemGuides.modelStatus;
    const eo = systemGuides.eoDof;
    body.innerHTML = `
      <h2>${ms.title}</h2>
      ${TERMS_HTML}
      <div class="reader-section">
        ${ms.paragraphs.map(p => `<p>${p}</p>`).join("")}
      </div>
      <div class="reader-section">
        <h3>What Each Operating Status Label Means</h3>
        <div class="status-check-list">
          ${ms.statusMeanings.map(sm => `<div class="status-check-item ${sm.cls}"><span><strong>${sm.label}:</strong> ${sm.desc}</span></div>`).join("")}
        </div>
      </div>
      <div class="reader-section">
        <h3>Where a Surrogate's Accuracy Ends</h3>
        <div class="trap-callout">${ms.accuracyBoundary}</div>
      </div>
      <h2 style="margin-top:22px;padding-top:16px;border-top:1px solid var(--line-soft)">${eo.title}</h2>
      <div class="reader-section">
        ${eo.paragraphs.map(p => `<p>${p}</p>`).join("")}
        <div class="eq-callout"><div>$$N_{\\text{var}} - N_{\\text{eq}} - N_{\\text{spec}} = 776 - 662 - 114 = \\text{DOF} = 0$$<span class="eq-symbols">Symbols: counts of variables, equations and specifications (dimensionless); DOF = degrees of freedom.</span></div></div>
        <p style="margin-top:10px">${eo.specSwapExplain}</p>
      </div>
    `;
  }
  renderMath(body);
  body.scrollTop = 0;
}

export function openReader(tab = "guide", metricId = null, callbacks = {}) {
  state.readerTab = tab;
  if (metricId) state.readerMetricId = metricId;
  state.readerOpen = true;
  const panel = document.getElementById("inline-textbook-panel");
  const ws = document.getElementById("plots-workspace");
  if (ws) ws.classList.remove("textbook-collapsed");
  const done = renderReaderContent(callbacks);
  if (panel && window.innerWidth <= 980) panel.scrollIntoView({ behavior: "smooth", block: "nearest" });
  return done;
}

export function closeReader() {
  // Textbook column is always mounted; nothing to close.
  state.readerOpen = true;
}

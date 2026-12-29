// Full-height Guide column (lazy-loads content/*.json on demand)
import { fmt, fmtUSD, fmtUSDHtml, numUnit, cleanVarLabel, fmtOperatingMarginHtml } from "../data/formatters.js";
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
 * Load guide JSON files once on demand (or read from window.__INLINE_CONTENT__ in single-file builds).
 */

const PLANT_BASIS_HTML = `<p class="reader-terms"><strong>Plant basis:</strong> 5,000 metric tons/day (~208.3 t/hr) of IMPCA Grade AA refined methanol. Plant Operating Margin is reported in $MM/yr at 8,400 hr/yr on-stream and in $/t MeOH; unit-level $/hr figures are utility costs. Full term definitions live in the Terms drawer above.</p>`;


// ---------- Hover glossary popovers (500 ms stationary hover) ----------
// Guide abbreviations get a subtle dotted underline. Hovering one
// stationarily for 500 ms opens a definition popover; click pins it
// (Esc / outside-click / close x dismisses). A global On/Off toggle
// lives in the guide header. SM is context-sensitive: surge margin
// in operations text, Sequential-Modular in simulator-architecture text.
const GLOSSARY_DEFS = {
  IMPCA: ["IMPCA: International Methanol Producers & Consumers Association", "Merchant methanol purity specification. Grade AA here means at least 99.85 wt% methanol with water at or below 0.100 wt%."],
  IOW: ["IOW: Integrity Operating Window", "The amber warning band. Crossing it is recoverable, but operating margin and equipment or catalyst life suffer."],
  SOL: ["SOL: Safe Operating Limit", "The red hard limit. Beyond it the operating point is not acceptable."],
  NRTL: ["NRTL: Non-Random Two-Liquid", "Activity-coefficient model for liquid-phase nonideality, used for the methanol/water refining column T-402."],
  MESH: ["MESH equations", "Material, Equilibrium, Summation and Heat equations written for every column stage."],
  EO: ["EO: Equation-Oriented", "All unit equations are solved simultaneously, so specified variables must exactly close the degrees of freedom (DOF = 0)."],
  SEC: ["SEC: Specific Energy Consumption", "Feed plus fuel energy per metric ton of methanol, in MMBtu/t MeOH on an HHV basis."],
  SN: ["SN: Stoichiometric Number", "Syngas ratio (H2 - CO2) / (CO + CO2). About 2.05 is ideal for the R-403 converter."],
  RR: ["RR: Reflux Ratio", "Column T-402 reflux flow divided by distillate flow. Higher RR sharpens separation but raises E-411 reboiler utility cost."],
  SM: ["SM: Surge Margin", "Distance of recycle compressor C-404 from its surge line; keep at or above 10% (API 617)."],
  SM_SEQ: ["SM: Sequential-Modular", "Simulator architecture that solves unit operations one at a time, in flowsheet order, iterating recycle tear streams."],
  USGC: ["USGC: U.S. Gulf Coast", "Pricing and logistics basis for feed natural gas and merchant methanol in this workbench."],
  HHV: ["HHV: Higher Heating Value", "Combustion energy including condensation of the water formed; the basis for natural-gas pricing and SEC here."],
  CAPEX: ["CAPEX: Capital Expenditure", "One-time installed cost of equipment and construction, as opposed to recurring operating cost."],
  OPEX: ["OPEX: Operating Expenditure", "Recurring operating costs such as feedstock, utilities and consumables; non-gas OPEX excludes the natural-gas feed/fuel bill."],
};
const GLOSSARY_RE = /\b(IMPCA|IOW|SOL|NRTL|MESH|EO|SEC|SN|RR|SM|USGC|HHV|CAPEX|OPEX)\b/g;
const GLOSSARY_HOVER_MS = 500;
let glossaryEnabled = true;
try { glossaryEnabled = window.localStorage.getItem("wb-hover-glossary") !== "off"; } catch (e) { /* storage unavailable */ }
let glossaryTimer = null, glossaryHideTimer = null;
let glossaryPinned = false, glossaryAnchor = null, glossaryHoverXY = null;

function glossaryPopoverEl() {
  let el = document.getElementById("glossary-hover-popover");
  if (!el) {
    el = document.createElement("div");
    el.id = "glossary-hover-popover";
    el.className = "glossary-hover-popover";
    el.setAttribute("role", "tooltip");
    el.hidden = true;
    el.innerHTML = `<button type="button" class="glossary-hover-close" aria-label="Close definition">&times;</button>` +
      `<div class="glossary-hover-title"></div><div class="glossary-hover-def"></div>` +
      `<button type="button" class="glossary-hover-jump">Jump to definition in Terms</button>`;
    document.body.appendChild(el);
    el.querySelector(".glossary-hover-close").addEventListener("click", (e) => { e.stopPropagation(); hideGlossaryPopover(); });
    el.querySelector(".glossary-hover-jump").addEventListener("click", (e) => { e.stopPropagation(); jumpToGlossaryDefinition(); });
    el.addEventListener("mouseenter", () => { if (glossaryHideTimer) clearTimeout(glossaryHideTimer); });
    el.addEventListener("mouseleave", () => { if (!glossaryPinned) scheduleGlossaryHide(); });
  }
  return el;
}
function hideGlossaryPopover() {
  if (glossaryTimer) { clearTimeout(glossaryTimer); glossaryTimer = null; }
  if (glossaryHideTimer) { clearTimeout(glossaryHideTimer); glossaryHideTimer = null; }
  const el = document.getElementById("glossary-hover-popover");
  if (el) el.hidden = true;
  glossaryPinned = false; glossaryAnchor = null;
}
function scheduleGlossaryHide() {
  if (glossaryHideTimer) clearTimeout(glossaryHideTimer);
  glossaryHideTimer = setTimeout(() => { if (!glossaryPinned) hideGlossaryPopover(); }, 160);
}
function showGlossaryPopover(termEl, pin) {
  if (!glossaryEnabled || !termEl) return;
  const key = termEl.dataset.term;
  const def = GLOSSARY_DEFS[key];
  if (!def) return;
  const el = glossaryPopoverEl();
  glossaryAnchor = termEl;
  glossaryPinned = !!pin;
  el.querySelector(".glossary-hover-title").textContent = def[0];
  el.querySelector(".glossary-hover-def").textContent = def[1];
  const jumpBtn = el.querySelector(".glossary-hover-jump");
  jumpBtn.style.display = findTermsEntry(key) ? "" : "none";
  el.classList.toggle("pinned", glossaryPinned);
  el.hidden = false;
  // Smart viewport edge-flipping: above the term if it fits, else below;
  // horizontally clamped inside the viewport.
  el.style.visibility = "hidden";
  const r = termEl.getBoundingClientRect();
  const w = el.offsetWidth, h = el.offsetHeight, pad = 8;
  let top = r.top - h - 8, placement = "above";
  if (top < pad) { top = r.bottom + 8; placement = "below"; }
  if (top + h > window.innerHeight - pad) top = Math.max(pad, window.innerHeight - h - pad);
  let left = r.left + r.width / 2 - w / 2;
  left = Math.max(pad, Math.min(left, window.innerWidth - w - pad));
  el.style.left = `${left}px`; el.style.top = `${top}px`;
  el.dataset.placement = placement;
  el.style.visibility = "";
}
function findTermsEntry(key) {
  const base = key === "SM_SEQ" ? "SM" : key;
  const dts = document.querySelectorAll(".glossary-list dt");
  for (const dt of dts) {
    if (dt.textContent.trim().toUpperCase().includes(base)) return dt;
  }
  return null;
}
function jumpToGlossaryDefinition() {
  if (!glossaryAnchor) return;
  const dt = findTermsEntry(glossaryAnchor.dataset.term);
  const details = document.querySelector(".glossary-details");
  if (details) details.open = true;
  hideGlossaryPopover();
  if (dt) {
    dt.scrollIntoView({ block: "nearest", behavior: "smooth" });
    dt.classList.add("glossary-flash");
    setTimeout(() => dt.classList.remove("glossary-flash"), 1600);
  }
}
function annotateGlossaryTerms(root) {
  if (!root) return;
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode(node) {
      if (!node.nodeValue || !GLOSSARY_RE.test(node.nodeValue)) return NodeFilter.FILTER_REJECT;
      GLOSSARY_RE.lastIndex = 0;
      let n = node.parentElement;
      while (n && n !== root) {
        const tag = n.tagName;
        if (tag === "SCRIPT" || tag === "STYLE" || tag === "SELECT" || tag === "OPTION" ||
            tag === "BUTTON" || tag === "A" || tag === "TEXTAREA" || tag === "INPUT" ||
            n.classList.contains("katex") || n.classList.contains("eq-callout") ||
            n.classList.contains("glossary-term")) return NodeFilter.FILTER_REJECT;
        n = n.parentElement;
      }
      return NodeFilter.FILTER_ACCEPT;
    }
  });
  const nodes = [];
  while (walker.nextNode()) nodes.push(walker.currentNode);
  for (const node of nodes) {
    const parentText = node.parentElement ? node.parentElement.textContent : "";
    const frag = document.createDocumentFragment();
    let last = 0, m;
    GLOSSARY_RE.lastIndex = 0;
    while ((m = GLOSSARY_RE.exec(node.nodeValue)) !== null) {
      if (m.index > last) frag.appendChild(document.createTextNode(node.nodeValue.slice(last, m.index)));
      const span = document.createElement("span");
      span.className = "glossary-term";
      span.tabIndex = 0;
      span.setAttribute("role", "button");
      span.setAttribute("aria-haspopup", "true");
      span.dataset.term = (m[1] === "SM" && /sequential/i.test(parentText)) ? "SM_SEQ" : m[1];
      span.textContent = m[1];
      frag.appendChild(span);
      last = m.index + m[1].length;
    }
    if (last < node.nodeValue.length) frag.appendChild(document.createTextNode(node.nodeValue.slice(last)));
    node.parentNode.replaceChild(frag, node);
  }
}
let glossaryWired = false;
function initGlossaryPopovers() {
  ensureGlossaryToggle();
  if (glossaryWired) return;
  glossaryWired = true;
  document.addEventListener("mouseover", (e) => {
    const term = e.target.closest ? e.target.closest(".glossary-term") : null;
    if (!term || !glossaryEnabled) return;
    if (glossaryPinned && glossaryAnchor === term) return;
    if (glossaryHideTimer) clearTimeout(glossaryHideTimer);
    if (glossaryTimer) clearTimeout(glossaryTimer);
    glossaryHoverXY = { x: e.clientX, y: e.clientY };
    glossaryTimer = setTimeout(() => showGlossaryPopover(term, false), GLOSSARY_HOVER_MS);
  });
  document.addEventListener("mousemove", (e) => {
    // Stationary hover: moving more than a few px restarts the 500 ms delay.
    if (!glossaryTimer || !glossaryHoverXY) return;
    const term = e.target.closest ? e.target.closest(".glossary-term") : null;
    if (!term) return;
    if (Math.hypot(e.clientX - glossaryHoverXY.x, e.clientY - glossaryHoverXY.y) > 8) {
      glossaryHoverXY = { x: e.clientX, y: e.clientY };
      clearTimeout(glossaryTimer);
      glossaryTimer = setTimeout(() => showGlossaryPopover(term, false), GLOSSARY_HOVER_MS);
    }
  });
  document.addEventListener("mouseout", (e) => {
    const term = e.target.closest ? e.target.closest(".glossary-term") : null;
    if (!term) return;
    if (e.relatedTarget && term.contains(e.relatedTarget)) return;
    if (glossaryTimer) { clearTimeout(glossaryTimer); glossaryTimer = null; }
    if (!glossaryPinned) scheduleGlossaryHide();
  });
  document.addEventListener("click", (e) => {
    const term = e.target.closest ? e.target.closest(".glossary-term") : null;
    if (term && glossaryEnabled) {
      e.preventDefault();
      if (glossaryTimer) { clearTimeout(glossaryTimer); glossaryTimer = null; }
      showGlossaryPopover(term, true);
      return;
    }
    const pop = document.getElementById("glossary-hover-popover");
    if (pop && !pop.hidden && !pop.contains(e.target)) hideGlossaryPopover();
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") { hideGlossaryPopover(); return; }
    const term = e.target.closest ? e.target.closest(".glossary-term") : null;
    if (term && (e.key === "Enter" || e.key === " ")) {
      e.preventDefault();
      showGlossaryPopover(term, true);
    }
  });
  document.addEventListener("focusin", (e) => {
    const term = e.target.closest ? e.target.closest(".glossary-term") : null;
    if (term && glossaryEnabled && !glossaryPinned) {
      if (glossaryTimer) clearTimeout(glossaryTimer);
      glossaryTimer = setTimeout(() => showGlossaryPopover(term, false), GLOSSARY_HOVER_MS);
    }
  });
  window.addEventListener("resize", () => { if (!glossaryPinned) hideGlossaryPopover(); });
}
function ensureGlossaryToggle() {
  const actions = document.querySelector(".textbook-head-actions");
  if (!actions || document.getElementById("hover-glossary-toggle")) { syncGlossaryToggle(); return; }
  const btn = document.createElement("button");
  btn.type = "button";
  btn.id = "hover-glossary-toggle";
  btn.className = "hover-glossary-toggle";
  btn.title = "Toggle hover definitions for engineering terms";
  btn.addEventListener("click", () => {
    glossaryEnabled = !glossaryEnabled;
    try { window.localStorage.setItem("wb-hover-glossary", glossaryEnabled ? "on" : "off"); } catch (e) { /* ignore */ }
    if (!glossaryEnabled) hideGlossaryPopover();
    syncGlossaryToggle();
  });
  actions.insertBefore(btn, actions.firstChild);
  syncGlossaryToggle();
}
function syncGlossaryToggle() {
  const btn = document.getElementById("hover-glossary-toggle");
  if (btn) {
    btn.textContent = `Hover Glossary: ${glossaryEnabled ? "On" : "Off"}`;
    btn.setAttribute("aria-pressed", glossaryEnabled ? "true" : "false");
    btn.classList.toggle("off", !glossaryEnabled);
  }
  document.body.classList.toggle("glossary-off", !glossaryEnabled);
}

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
  parts.push(`Plant Operating Margin: ${fmtOperatingMarginHtml(sol.margin_hr, sol.F_tpd || 5000)}`);
  parts.push(`Hot spot: ${numUnit(fmt(sol.T_hotspot, 1), "°C")}`);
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
      ${PLANT_BASIS_HTML}
      <div class="reader-section">
        <h3>1. Commercial Relevance</h3>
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
        <h3>5. Active Equation-Oriented Specification Swap</h3>
        <p>${sc.swapNote}</p>
      </div>` : ""}
    `;
  } else if (state.readerTab === "flip") {
    state.readCases.add(sc.id);
    saveProgress();
    if (onProgressChange) onProgressChange();
    body.innerHTML = `
      <h2>${sc.isSolvability ? "Solvability & Conditioning Trap" : "Economic Breakpoint"} · ${sc.id}</h2>
      <p class="reader-lead">${sc.flip}</p>
      ${PLANT_BASIS_HTML}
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
    const metricTitle = mId === "margin" ? "Plant Operating Margin ($MM/yr & $/t MeOH)"
      : mId === "steam" ? "E-411 Reboiler Utility Cost ($/hr)" : oMeta.label;
    const liveVal = !sol ? "-"
      : mId === "margin" ? fmtOperatingMarginHtml(sol.margin_hr, sol.F_tpd || 5000)
      : mId === "steam" ? `${fmtUSDHtml(sol.t402_steam_hr)} utility cost`
      : oMeta.fmt(oMeta.fn(sol));
    body.innerHTML = `
      <div class="metric-picker-bar">
        <label for="reader-metric-select">Plant Response:</label>
        <select id="reader-metric-select">
          ${OUTPUT_CATALOG.map(o => `<option value="${o.id}" ${o.id === mId ? "selected" : ""}>${o.id === "margin" ? "Plant Operating Margin ($MM/yr)" : o.id === "steam" ? "E-411 Reboiler Utility Cost ($/hr)" : o.label}</option>`).join("")}
        </select>
      </div>
      <h2>${metricTitle}</h2>
      ${PLANT_BASIS_HTML}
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
        <h3>Operating Limits: IOW Warning and SOL Hard Limit</h3>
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
      ${PLANT_BASIS_HTML}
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
        <div class="eq-callout"><div>$$N_{\mathrm{var}} - N_{\mathrm{eq}} - N_{\mathrm{spec}} = 776 - 662 - 114 = 0$$<span class="eq-symbols">Symbols: <i>N</i><sub>var</sub>, <i>N</i><sub>eq</sub> and <i>N</i><sub>spec</sub> counts of variables, equations and specifications (776, 662 and 114; dimensionless); DOF degrees of freedom.</span></div></div>
        <p style="margin-top:10px">${eo.specSwapExplain}</p>
      </div>
    `;
  }
  renderMath(body);
  hideGlossaryPopover();
  initGlossaryPopovers();
  annotateGlossaryTerms(body);
  body.scrollTop = 0;
}

export function openReader(tab = "guide", metricId = null, callbacks = {}) {
  state.readerTab = tab;
  if (metricId) state.readerMetricId = metricId;
  state.readerOpen = true;
  const panel = document.getElementById("inline-textbook-panel");
  const ws = document.getElementById("plots-workspace");
  if (ws) ws.classList.remove("textbook-collapsed");
  if (panel) {
    panel.classList.add("drawer-open");
    panel.setAttribute("aria-hidden", "false");
  }
  const backdrop = document.getElementById("drawer-backdrop");
  if (backdrop) backdrop.hidden = false;
  const guideBtn = document.getElementById("guide-btn");
  if (guideBtn) guideBtn.setAttribute("aria-expanded", "true");
  return renderReaderContent(callbacks);
}

export function closeReader() {
  state.readerOpen = false;
  const panel = document.getElementById("inline-textbook-panel");
  if (panel) {
    panel.classList.remove("drawer-open");
    panel.setAttribute("aria-hidden", "true");
  }
  const playbook = document.getElementById("chapter-rail");
  const backdrop = document.getElementById("drawer-backdrop");
  if (backdrop && !(playbook && playbook.classList.contains("drawer-open"))) {
    backdrop.hidden = true;
  }
  const guideBtn = document.getElementById("guide-btn");
  if (guideBtn) guideBtn.setAttribute("aria-expanded", "false");
}

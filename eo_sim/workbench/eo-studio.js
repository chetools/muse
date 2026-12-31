// Track B: Advanced (EO) Bidirectional 3-Column Spec-Swap Configurator
// & Custom Scenario Workbench (R4-4 & R4-5).
//
// Operates strictly against the real eo_core.wasm kernel via spec-swap-client.js.
// Hard $0 local-only persistence via localStorage + JSON export/import.

import { UnitRegistry } from "./solver/unit-registry.js";
import { createSpecSwapClient } from "./solver/spec-swap-client.js";
import { CASES_V4 } from "./data/cases-v4.js";
import { OUTPUT_CATALOG } from "./data/output-catalog.js";
import { setActiveSwap } from "./solver/wasm-adapter.js";

const STORAGE_SAVED_KEY = "mwb_eo_saved_configs_v1";
const STORAGE_DRAFT_KEY = "mwb_eo_draft_v1";
const STORAGE_VSPLIT_KEY = "mwb_eo_studio_split_v1";
const STORAGE_STUDIO_COLS_KEY = "mwb_eo_studio_cols_v1";
const STORAGE_RAIL_W_KEY = "mwb_eo_rail_w_v1";
const CONFIG_SCHEMA_VERSION = 2;

// Mapping between EO kernel variable IDs and standard workbench axis keys
const EO_TO_AXIS_KEY = {
  reflux_ratio: "RR",
  phi: "phi",
  "s20.T": "T_R403",
  "s20.P": "P_loop",
  "s22.T": "T_flash",
  sc_ratio: "S_C",
};
const AXIS_KEY_TO_EO = Object.fromEntries(
  Object.entries(EO_TO_AXIS_KEY).map(([eoId, axKey]) => [axKey, eoId])
);

const PFD_SECTIONS = [
  { key: "secA", short: "A", title: "Section A · Reformer & Syngas (S-01 – S-15)", viewBox: "10 33 1140 296" },
  { key: "secB", short: "B", title: "Section B · Synthesis Loop & HP Flash (S-15 – S-28)", viewBox: "10 361 1140 342" },
  { key: "secC", short: "C", title: "Section C · Topping (T-401) & Refining (T-402)", viewBox: "10 735 1140 494" },
];

// Plant Metrics matching index.html VARIABLES IDs (no longer called "KPIs" in EO mode)
const PLANT_METRICS = [
  { id: "margin", label: "Plant Operating Margin", short: "Margin", unit: "$MM/yr", unitId: "R-403", kind: "plant" },
  { id: "hotspot", label: "R-403 Hot-Spot", short: "Hot-Spot", unit: "°C", unitId: "R-403", kind: "plant" },
  { id: "conv", label: "Single-Pass Conv.", short: "Conv.", unit: "%", unitId: "R-403", kind: "plant" },
  { id: "inerts", label: "Loop Inerts", short: "Inerts", unit: "mol%", unitId: "SP-401", kind: "plant" },
  { id: "flood", label: "T-402 Jet Flood", short: "Jet Flood", unit: "%", unitId: "T-402", kind: "plant" },
  { id: "h2o", label: "Distillate Water", short: "H2O wt%", unit: "wt%", unitId: "T-402", kind: "plant" },
  { id: "steam", label: "E-411 Steam Cost", short: "Steam", unit: "$/hr", unitId: "E-411", kind: "plant" },
  { id: "comp", label: "Compression Power", short: "Comp.", unit: "MW", unitId: "C-404", kind: "plant" },
  { id: "surge", label: "C-404 Surge Margin", short: "Surge", unit: "%", unitId: "C-404", kind: "plant" },
  { id: "purge", label: "Purge Gas Loss", short: "Purge", unit: "$/hr", unitId: "SP-401", kind: "plant" },
];
const PLANT_METRIC_IDS = new Set(PLANT_METRICS.map((m) => m.id));

// Independent plant control axes available in Step 3
const STANDARD_AXES = [
  { key: "T_R403", label: "R-403 Drum Temp", unit: "°C", min: 220, max: 280, step: 0.5, base: 250, isTemp: true },
  { key: "phi", label: "SP-401 Purge Fraction φ", unit: "%", min: 1.2, max: 8.0, step: 0.1, base: 3.5 },
  { key: "RR", label: "T-402 Reflux Ratio", unit: "", min: 0.9, max: 3.0, step: 0.05, base: 1.35 },
  { key: "P_loop", label: "Loop Pressure", unit: "bar", min: 55, max: 105, step: 1, base: 80 },
  { key: "T_flash", label: "V-402 Flash Temp", unit: "°C", min: 30, max: 55, step: 0.5, base: 38, isTemp: true },
  { key: "Q_R", label: "Reboiler Duty", unit: "MW", min: 120, max: 250, step: 2, base: 150 },
  { key: "R_rec", label: "Recycle Ratio", unit: "", min: 2.0, max: 6.0, step: 0.1, base: 4.0 },
  { key: "T_CW", label: "Cooling Water Temp", unit: "°C", min: 22, max: 38, step: 0.5, base: 28, isTemp: true },
  { key: "SN", label: "Syngas SN", unit: "", min: 1.85, max: 2.25, step: 0.01, base: 2.05 },
  { key: "F_tpd", label: "Product Rate", unit: "t/day", min: 2500, max: 5500, step: 50, base: 5000 },
  { key: "a_cat", label: "Catalyst Activity", unit: "", min: 0.45, max: 1.0, step: 0.01, base: 1.0 },
  { key: "S_C", label: "Reformer S/C", unit: "", min: 2.2, max: 3.6, step: 0.04, base: 2.8 },
  { key: "O2_CH4", label: "ATR O₂/CH₄", unit: "", min: 0.45, max: 0.68, step: 0.01, base: 0.56 },
  { key: "P_NG", label: "Natural Gas Price", unit: "$/MMBtu", min: 2.2, max: 12.0, step: 0.1, base: 3.53 },
  { key: "F_CO2", label: "CO₂ Injection", unit: "t/day", min: 0, max: 1200, step: 25, base: 400 },
  { key: "P_CO2", label: "Carbon Credit", unit: "$/t", min: 0, max: 120, step: 5, base: 50 },
  { key: "P_MeOH", label: "Methanol Netback", unit: "$/t", min: 250, max: 450, step: 5, base: 361 },
  { key: "x_target", label: "Target Purity", unit: "wt%", min: 99.5, max: 99.99, step: 0.01, base: 99.88 },
  { key: "tray_k", label: "T-402 Tray Spec", unit: "", min: 1, max: 60, step: 1, base: 42 },
  { key: "DF", label: "Distillate/Feed D/F", unit: "", min: 0.65, max: 0.92, step: 0.01, base: 0.8 },
];

const PLOT_TEMPLATES = [
  { tier: 1, label: "1-Var · 2×2 Curves", desc: "Four coupled 1D response curves across X" },
  { tier: 2, label: "2-Var · 2×2 Contours", desc: "Four 1:1 square contour maps (X × Y)" },
  { tier: 3, label: "3-Var · 2×2 + Slice", desc: "Dynamic 2×2 contours with Slice slider" },
  { tier: 4, label: "4-Var · 1×3 Regimes", desc: "Side-by-side L / M / H column regimes" },
  { tier: 5, label: "5-Var · 3×3 Matrix", desc: "Full 3×3 Cols × Rows contour matrix" },
];

// 4 genuinely distinct DOF / Spec-Swap presets verified against scenarios.js
const SPEC_PRESETS = [
  {
    id: "base",
    label: "Base Simulation",
    badge: "DOF 0 · 114 Specified",
    desc: "Nominal forward plant specification (no swap active).",
    swap: null,
    templateTier: 2,
    xAxis: { key: "T_R403", label: "R-403 Drum Temp", unit: "°C", min: 230, max: 275, step: 0.5, base: 250, isTemp: true },
    yAxis: { key: "phi", label: "SP-401 Purge Fraction φ", unit: "%", min: 1.5, max: 7.0, step: 0.1, base: 3.5 },
    sliceAxis: null,
    kpis: ["margin", "hotspot", "conv", "inerts", "flood", "h2o", "steam", "comp", "surge", "purge"],
    plotOutputs: ["margin", "hotspot", "inerts", "conv"],
    watchChips: ["s43.z.CH3OH", "s19.z.CO2"],
  },
  {
    id: "s103",
    label: "Target Purity (S1-03)",
    badge: "s43.z.CH3OH ↔ RR",
    desc: "Specify T-402 overhead purity and solve backward for Reflux Ratio.",
    swap: { pin_var_id: "s43.z.CH3OH", unpin_var_id: "reflux_ratio" },
    templateTier: 1,
    xAxis: { key: "x_target", label: "Target Purity", unit: "wt%", min: 99.5, max: 99.99, step: 0.01, base: 99.88 },
    yAxis: null,
    sliceAxis: null,
    kpis: ["margin", "steam", "flood", "h2o", "conv", "hotspot", "inerts", "comp", "surge", "purge"],
    plotOutputs: ["steam", "flood", "h2o", "margin"],
    watchChips: ["s43.z.CH3OH", "t402.stage45.x_meoh"],
  },
  {
    id: "s205",
    label: "Reverse-DOF Rate (S2-05)",
    badge: "s43.F ↔ active feed/purge",
    desc: "Specify methanol product flow s43.F and solve backward for the paired plant lever (verified live via request_pin).",
    swap: { pin_var_id: "s43.F", unpin_var_id: "phi", fallbackFromRequestPin: true, preferredUnpins: ["s01.F", "phi", "sc_ratio", "s20.T", "s20.P"] },
    templateTier: 2,
    xAxis: { key: "F_tpd", label: "Product Rate", unit: "t/day", min: 2500, max: 5500, step: 50, base: 5000 },
    yAxis: { key: "P_loop", label: "Loop Pressure", unit: "bar", min: 60, max: 100, step: 1, base: 80 },
    sliceAxis: null,
    kpis: ["margin", "flood", "surge", "conv", "hotspot", "inerts", "h2o", "steam", "comp", "purge"],
    plotOutputs: ["margin", "flood", "surge", "conv"],
    watchChips: ["s43.F", "s26.F"],
  },
  {
    id: "s504",
    label: "Tray-Spec Conflict (S5-04)",
    badge: "t402.stage42.T ↔ RR",
    desc: "Specify T-402 tray 42 temperature; explore conditioning and adjacent-tray singularity conflicts.",
    swap: { pin_var_id: "t402.stage42.T", unpin_var_id: "reflux_ratio" },
    templateTier: 2,
    xAxis: { key: "tray_k", label: "T-402 Tray Spec", unit: "", min: 1, max: 60, step: 1, base: 42 },
    yAxis: { key: "DF", label: "Distillate/Feed D/F", unit: "", min: 0.65, max: 0.92, step: 0.01, base: 0.8 },
    sliceAxis: null,
    kpis: ["margin", "flood", "h2o", "steam", "hotspot", "conv", "inerts", "comp", "surge", "purge"],
    plotOutputs: ["flood", "h2o", "steam", "margin"],
    watchChips: ["t402.stage42.T", "t402.stage43.T"],
  },
];

// Mapping from EO variable owner -> PFD section, unit tag, and stream sid
const OWNER_TO_SECTION = {
  reformer: "secA", atr: "secA",
  converter: "secB", flash: "secB", "purge-splitter": "secB",
  t401: "secC", t402: "secC",
};
const OWNER_TO_UNIT = {
  reformer: "R-401",
  atr: "R-402",
  converter: "R-403",
  flash: "V-402",
  "purge-splitter": "SP-401",
  t401: "T-401",
  t402: "T-402",
};
const UNIT_TO_SECTION = {
  "C-401": "secA", "E-401": "secA", "R-401": "secA", "C-402": "secA",
  "R-402": "secA", "E-402": "secA", "V-401": "secA", "MX-401": "secA",
  "C-403": "secB", "MX-402": "secB", "E-403": "secB", "R-403": "secB",
  "E-403B": "secB", "E-407": "secB", "V-402": "secB", "SP-401": "secB", "C-404": "secB",
  "T-401": "secC", "E-408": "secC", "V-403": "secC", "P-401": "secC",
  "E-409": "secC", "T-402": "secC", "E-410": "secC", "V-404": "secC",
  "P-402": "secC", "E-404": "secC", "E-411": "secC", "P-403": "secC",
};

const ROLE_LABELS = {
  watch: "Watch",
  plot: "Plot (Z)",
  x: "X",
  y: "Y",
  slice: "Slice",
  pin: "Specified",
  lock: "Lock",
};

const client = createSpecSwapClient({
  wasmUrl: new URL("./web/eo_core.wasm", import.meta.url).href,
});

const studio = {
  open: false,
  launched: false,
  initialized: false,
  presetId: "base",
  scenarioName: "Base Scenario",
  allVars: [],
  varsById: new Map(),
  summary: { n_vars: 776, n_eqs: 662, n_pins: 114, dof: 0, converged: true, max_residual: 0, iterations: 0 },
  activeSwap: null,    // synced to swapLog[swapLog.length - 1] || null
  swapLog: [],         // ordered list of applied swap records from Base
  pendingChainUndo: null, // { index, dependentIndices, sharedVars }
  history: [],         // stack of previous snapshots for Undo
  openGroups: new Set(), // persisted open/closed state for collapsible variable groups ("side:key")
  selectedOut: null,   // Left (pinned) candidate to release
  selectedIn: null,    // Right (free) candidate to pin
  hoverVarId: null,
  leftFilter: "",
  rightFilter: "",
  showHiddenLeft: false,
  showHiddenRight: false,
  // Bidirectional filtering maps: varId -> { bucket, elasticity, log10_kappa, reason }
  leftCompat: null,
  rightCompat: null,
  probingLeft: false,
  probingRight: false,
  swapError: "",
  toast: null,         // { msg, kind }
  pfdZoom: 1,
  pfdSections: { secA: true, secB: true, secC: true },
  pfdFocusedSec: null,
  pfdManualOverride: false,
  pfdEntityFilter: null, // { kind: "unit"|"stream", id, sec, side: "both"|"left"|"right" }
  // Active saved configuration tracking (immutability + Modified indicator)
  activeConfigId: null,
  activeConfigName: null,
  configDirty: false,
  renamingConfigId: null,
  // Ordered Watch rail list (plant metric IDs e.g. "margin" and EO vars e.g. "eo:s43.z.CH3OH")
  selectedKpis: [...SPEC_PRESETS[0].kpis],
  watchOrder: [...SPEC_PRESETS[0].kpis, ...SPEC_PRESETS[0].watchChips.map((w) => "eo:" + w)],
  railSearch: "",
  railFilter: "all", // "all" | "specified" | "calculated"
  railCollapsed: false,
  entityDialog: null, // { kind, id, sec, highlightVarId }
  // 1D sweep cache & active axis role for calculated-variable sliders
  activeAxisRole: "x",
  sweep1DCache: new Map(),
  sweep1DPending: false,
  sweep1DCurrent: null,
  // Plot template & axes (configured on main workbench)
  templateTier: 2,
  xAxis: { ...SPEC_PRESETS[0].xAxis },
  yAxis: { ...SPEC_PRESETS[0].yAxis },
  sliceAxis: null,
  colAxis: { key: "P_CO2", label: "Carbon Credit", unit: "$/t", min: 0, max: 120, step: 5, stops: [0, 50, 85], activeIdx: 1 },
  rowAxis: { key: "capexPerTpy", label: "CAPEX Tier", unit: "$/t/yr", min: 600, max: 900, step: 10, stops: [650, 765, 835], activeIdx: 1 },
  plotOutputs: [...SPEC_PRESETS[0].plotOutputs],
  watchChips: [...SPEC_PRESETS[0].watchChips],
  chipRoles: {},       // varId -> "watch" | "plot" | "x" | "y" | "slice"
  importedCaseId: "",
  saveModalOpen: false,
  // Role picker popover state
  roleMenu: { open: false, varId: null, swapCandidates: [], pendingRole: null, message: "" },
  // Right-click draggable quick-consult pop-up state
  consultOpen: false,
  consultKey: null,
  // Live EO KPI cache for launched workbench
  eoKpiValues: new Map(),
};

let toastTimer = null;
let leftProbeTimer = null;
let rightCacheKey = "";
const unpinCache = new Map();

function bridge() {
  return window.W9Bridge;
}

function getVarMeta(varId) {
  return studio.varsById.get(varId) || { id: varId, unit: "", value: NaN, pinned: false, owner: "" };
}

function varSection(v) {
  if (!v) return "other";
  const owner = v.owner || "";
  if (OWNER_TO_SECTION[owner]) return OWNER_TO_SECTION[owner];
  const m = String(v.id || "").match(/^s(\d+)\./);
  if (m) {
    const n = Number(m[1]);
    if (n <= 15) return "secA";
    if (n <= 28) return "secB";
    return "secC";
  }
  if (/^t40[12]\./.test(v.id || "")) return "secC";
  return "secB";
}

function varUnitTag(v) {
  if (!v) return null;
  if (OWNER_TO_UNIT[v.owner]) return OWNER_TO_UNIT[v.owner];
  if (v.id === "reflux_ratio" || /^t402\./.test(v.id)) return "T-402";
  if (/^t401\./.test(v.id)) return "T-401";
  if (v.id === "phi") return "SP-401";
  if (v.id === "sc_ratio") return "R-401";
  const m = String(v.id || "").match(/^s(\d+)\./);
  if (m) {
    const n = Number(m[1]);
    if (n <= 6) return "R-401";
    if (n <= 10) return "R-402";
    if (n <= 15) return "MX-401";
    if (n <= 21) return "R-403";
    if (n <= 24) return "V-402";
    if (n <= 27) return "SP-401";
    if (n <= 28) return "C-404";
    if (n <= 35) return "T-401";
    return "T-402";
  }
  return null;
}

function varStreamId(v) {
  if (!v) return null;
  const m = String(v.id || "").match(/^s(\d+)\./);
  if (m) return "s" + m[1].padStart(2, "0");
  return null;
}

function dismissIntroForEo() {
  if (window.W15Onboarding?.isActive?.()) {
    window.W15Onboarding.finish?.({ startScenarioTour: false, skipReset: true, nextOwner: "eo" });
  }
}

function ensureFloatingToast() {
  let el = document.getElementById("eo-floating-toast");
  if (!el) {
    el = document.createElement("div");
    el.id = "eo-floating-toast";
    el.className = "hidden";
    el.setAttribute("role", "status");
    el.setAttribute("aria-live", "polite");
    document.body.appendChild(el);
  }
  return el;
}

function hideToast() {
  clearTimeout(toastTimer);
  studio.toast = null;
  const el = document.getElementById("eo-floating-toast");
  if (el) {
    el.classList.add("hidden");
    el.innerHTML = "";
  }
  renderHeaderOnly();
}

function showToast(msg, kind = "info", { actionLabel = null, onAction = null, duration = null } = {}) {
  studio.toast = { msg, kind, hasAction: !!(actionLabel && onAction) };
  clearTimeout(toastTimer);
  const el = ensureFloatingToast();
  el.className = kind === "bad" ? "bad" : kind === "warn" ? "warn" : "";
  el.innerHTML = "";
  const txt = document.createElement("span");
  txt.textContent = msg;
  el.appendChild(txt);
  if (actionLabel && typeof onAction === "function") {
    const act = document.createElement("button");
    act.type = "button";
    act.className = "eo-toast-action-btn";
    act.textContent = actionLabel;
    act.addEventListener("click", async () => {
      hideToast();
      await onAction();
    });
    el.appendChild(act);
  }
  const dismiss = document.createElement("button");
  dismiss.type = "button";
  dismiss.className = "eo-toast-dismiss";
  dismiss.setAttribute("aria-label", "Dismiss notification");
  dismiss.textContent = "×";
  dismiss.addEventListener("click", hideToast);
  el.appendChild(dismiss);
  el.classList.remove("hidden");

  renderHeaderOnly();
  const ttl = Number.isFinite(duration) ? duration : (actionLabel ? 8000 : 3600);
  toastTimer = setTimeout(hideToast, ttl);
}

function updateTopbarDirtyUI() {
  const badge = document.getElementById("eo-custom-dirty-badge");
  if (badge) {
    badge.classList.toggle("hidden", !(studio.activeConfigId && studio.configDirty));
  }
}

function markConfigDirty() {
  if (studio.activeConfigId) {
    studio.configDirty = true;
    updateTopbarDirtyUI();
    renderHeaderOnly();
  }
}

function normalizeWatchId(id) {
  const s = String(id || "").trim();
  if (!s) return "";
  if (PLANT_METRIC_IDS.has(s)) return s;
  if (s.startsWith("eo:")) return s;
  return "eo:" + s;
}

function mergeWatchChipsIntoKpis() {
  if (!Array.isArray(studio.watchOrder)) studio.watchOrder = [];
  for (const wid of (studio.watchChips || [])) {
    const eid = normalizeWatchId(wid);
    if (!studio.selectedKpis.includes(eid)) studio.selectedKpis.push(eid);
    if (!studio.watchOrder.includes(eid)) studio.watchOrder.push(eid);
  }
  // Keep selectedKpis aligned with watchOrder for index.html makeEoVarDef
  for (const eid of studio.watchOrder) {
    if (!studio.selectedKpis.includes(eid)) studio.selectedKpis.push(eid);
  }
}

function makeConfigId() {
  return "cfg_" + Date.now().toString(36) + "_" + Math.random().toString(36).slice(2, 7);
}

function varMatchesEntity(v, filter) {
  if (!filter || !v) return true;
  if (filter.kind === "unit") return varUnitTag(v) === filter.id;
  if (filter.kind === "stream") return varStreamId(v) === filter.id;
  return true;
}

function axisMatchesEoVar(ax, varId) {
  if (!ax || !varId) return false;
  if (ax.key === varId) return true;
  const mappedAxis = EO_TO_AXIS_KEY[varId];
  if (mappedAxis && ax.key === mappedAxis) return true;
  return false;
}

function getWorkbenchVarRefs(varId) {
  const refs = [];
  if (axisMatchesEoVar(studio.xAxis, varId)) refs.push("X");
  if (axisMatchesEoVar(studio.yAxis, varId)) refs.push("Y");
  if (axisMatchesEoVar(studio.sliceAxis, varId)) refs.push("Slice");
  const eoId = varId.startsWith("eo:") ? varId : "eo:" + varId;
  studio.plotOutputs.forEach((pid, idx) => {
    if (pid === varId || pid === eoId) refs.push(`P${idx + 1}`);
  });
  return refs;
}

function getAffectedWorkbenchRefs(proposedChange) {
  const plots = [];
  const axes = [];
  if (!proposedChange) return { plots, axes };
  const addAxisIfHit = (role, ax, varId) => {
    if (!ax || !axisMatchesEoVar(ax, varId)) return;
    axes.push({ role, key: ax.key, label: ax.label || ax.key });
  };
  const addPlotsIfHit = (varId) => {
    const eoId = varId.startsWith("eo:") ? varId : "eo:" + varId;
    studio.plotOutputs.forEach((pid, slot) => {
      if (pid === varId || pid === eoId) {
        plots.push({ slot, varId: pid, label: UnitRegistry.shortVarLabel(varId.replace(/^eo:/, "")) });
      }
    });
  };

  if (proposedChange.type === "swap") {
    const { pinVarId, unpinVarId } = proposedChange;
    if (unpinVarId) {
      addAxisIfHit("x", studio.xAxis, unpinVarId);
      addAxisIfHit("y", studio.yAxis, unpinVarId);
      addAxisIfHit("slice", studio.sliceAxis, unpinVarId);
    }
    if (pinVarId) {
      addPlotsIfHit(pinVarId);
    }
  } else if (proposedChange.type === "remove") {
    const { varId } = proposedChange;
    const rawId = String(varId).replace(/^eo:/, "");
    addAxisIfHit("x", studio.xAxis, rawId);
    addAxisIfHit("y", studio.yAxis, rawId);
    addAxisIfHit("slice", studio.sliceAxis, rawId);
    addPlotsIfHit(varId);
  }
  return { plots, axes };
}

function applyAffectedRemovals(affected) {
  if (!affected) return;
  if (affected.axes && affected.axes.length) {
    for (const a of affected.axes) {
      if (a.role === "x") studio.xAxis = null;
      else if (a.role === "y") studio.yAxis = null;
      else if (a.role === "slice") studio.sliceAxis = null;
    }
  }
  if (affected.plots && affected.plots.length) {
    const dropSlots = new Set(affected.plots.map((p) => p.slot));
    studio.plotOutputs = studio.plotOutputs.filter((_, idx) => !dropSlots.has(idx));
  }
}

let pendingImpactAction = null;

function closeImpactPopover() {
  pendingImpactAction = null;
  const pop = document.getElementById("eo-impact-popover");
  if (pop) {
    pop.classList.add("hidden");
    pop.innerHTML = "";
  }
}

function ensureImpactPopover() {
  let pop = document.getElementById("eo-impact-popover");
  if (!pop) {
    pop = document.createElement("div");
    pop.id = "eo-impact-popover";
    pop.className = "hidden";
    pop.setAttribute("role", "dialog");
    pop.setAttribute("aria-label", "Confirm impact on active plots and axes");
    document.body.appendChild(pop);
    document.addEventListener("pointerdown", (e) => {
      if (!pendingImpactAction) return;
      if (pop.contains(e.target)) return;
      closeImpactPopover();
    }, true);
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && pendingImpactAction) {
        e.stopPropagation();
        closeImpactPopover();
      }
    }, true);
  }
  return pop;
}

function openImpactPopover({ affected, anchorEvent, anchorEl, onConfirm }) {
  const pop = ensureImpactPopover();
  const lines = [];
  for (const p of affected.plots) {
    lines.push(`P${p.slot + 1} — ${p.label} (will be removed)`);
  }
  for (const a of affected.axes) {
    const roleLbl = a.role === "slice" ? "Slice" : a.role.toUpperCase();
    lines.push(`${roleLbl} axis — ${a.label} (will be cleared)`);
  }
  const savedNote = studio.activeConfigId && studio.activeConfigName
    ? `<div class="eo-impact-note">Saved configuration "${studio.activeConfigName}" will remain unchanged.</div>`
    : "";

  pop.innerHTML = `
    <div class="eo-impact-title">This change affects active workbench items</div>
    <ul class="eo-impact-list">${lines.map((l) => `<li>${l}</li>`).join("")}</ul>
    ${savedNote}
    <div class="eo-impact-actions">
      <button type="button" class="eo-st-btn eo-st-btn-sm" id="eo-impact-cancel">Cancel</button>
      <button type="button" class="eo-st-btn eo-st-btn-sm eo-st-btn-danger" id="eo-impact-confirm">Apply &amp; Remove Affected</button>
    </div>
  `;
  pendingImpactAction = onConfirm;
  pop.classList.remove("hidden");

  let x = window.innerWidth / 2;
  let y = window.innerHeight / 2;
  if (anchorEvent && Number.isFinite(anchorEvent.clientX) && Number.isFinite(anchorEvent.clientY)) {
    x = anchorEvent.clientX + 12;
    y = anchorEvent.clientY + 12;
  } else if (anchorEl && anchorEl.getBoundingClientRect) {
    const r = anchorEl.getBoundingClientRect();
    x = r.left + 12;
    y = r.bottom + 8;
  }
  const mw = pop.offsetWidth || 300;
  const mh = pop.offsetHeight || 160;
  const clampedX = Math.max(10, Math.min(window.innerWidth - mw - 10, x));
  const clampedY = Math.max(10, Math.min(window.innerHeight - mh - 10, y));
  pop.style.left = `${Math.round(clampedX)}px`;
  pop.style.top = `${Math.round(clampedY)}px`;

  pop.querySelector("#eo-impact-cancel")?.addEventListener("click", closeImpactPopover);
  pop.querySelector("#eo-impact-confirm")?.addEventListener("click", async () => {
    const fn = pendingImpactAction;
    closeImpactPopover();
    if (typeof fn === "function") await fn();
  });
}

function isPinnedNow(varId) {
  const m = studio.varsById.get(varId);
  return !!(m && m.pinned);
}

function formatLogK(lk) {
  if (!Number.isFinite(lk)) return "—";
  if (lk >= 14) return "∞ (singular)";
  return lk.toFixed(2);
}

function kappaClass(lk) {
  if (!Number.isFinite(lk)) return "";
  if (lk >= 7.0) return "bad";
  if (lk >= 5.0) return "warn";
  return "ok";
}

function captureStudioSnapshot() {
  return {
    scenarioName: studio.scenarioName,
    presetId: studio.presetId,
    activeSwap: studio.activeSwap ? JSON.parse(JSON.stringify(studio.activeSwap)) : null,
    selectedKpis: [...studio.selectedKpis],
    templateTier: studio.templateTier,
    xAxis: studio.xAxis ? { ...studio.xAxis } : null,
    yAxis: studio.yAxis ? { ...studio.yAxis } : null,
    sliceAxis: studio.sliceAxis ? { ...studio.sliceAxis } : null,
    colAxis: studio.colAxis ? { ...studio.colAxis, stops: [...(studio.colAxis.stops || [])] } : null,
    rowAxis: studio.rowAxis ? { ...studio.rowAxis, stops: [...(studio.rowAxis.stops || [])] } : null,
    plotOutputs: [...studio.plotOutputs],
    watchChips: [...studio.watchChips],
    chipRoles: { ...studio.chipRoles },
    selectedIn: studio.selectedIn,
    selectedOut: studio.selectedOut,
    history: studio.history.map((h) => (h ? JSON.parse(JSON.stringify(h)) : null)),
    activeConfigId: studio.activeConfigId,
    activeConfigName: studio.activeConfigName,
    configDirty: studio.configDirty,
  };
}

async function restoreStudioSnapshot(snap, { toastMsg = null } = {}) {
  if (!snap) return;
  await ensureInit();
  studio.scenarioName = snap.scenarioName || "Advanced Mode Scenario";
  studio.presetId = snap.presetId || "base";
  studio.selectedKpis = Array.isArray(snap.selectedKpis) ? [...snap.selectedKpis] : [...SPEC_PRESETS[0].kpis];
  studio.templateTier = snap.templateTier || 2;
  studio.xAxis = snap.xAxis ? { ...snap.xAxis } : null;
  studio.yAxis = snap.yAxis ? { ...snap.yAxis } : null;
  studio.sliceAxis = snap.sliceAxis ? { ...snap.sliceAxis } : null;
  if (snap.colAxis) studio.colAxis = { ...snap.colAxis, stops: [...(snap.colAxis.stops || [0, 50, 85])] };
  if (snap.rowAxis) studio.rowAxis = { ...snap.rowAxis, stops: [...(snap.rowAxis.stops || [650, 765, 835])] };
  studio.plotOutputs = Array.isArray(snap.plotOutputs) ? [...snap.plotOutputs] : ["margin", "hotspot", "inerts", "conv"];
  studio.watchChips = Array.isArray(snap.watchChips) ? [...snap.watchChips] : [];
  studio.chipRoles = snap.chipRoles ? { ...snap.chipRoles } : {};
  studio.selectedIn = snap.selectedIn || null;
  studio.selectedOut = snap.selectedOut || null;
  studio.history = Array.isArray(snap.history) ? snap.history.map((h) => (h ? JSON.parse(JSON.stringify(h)) : null)) : [];
  studio.activeConfigId = snap.activeConfigId ?? null;
  studio.activeConfigName = snap.activeConfigName ?? null;
  studio.configDirty = !!snap.configDirty;
  studio.leftCompat = null;
  studio.rightCompat = null;
  studio.swapError = "";
  studio.pfdManualOverride = false;
  unpinCache.clear();

  if (snap.activeSwap && snap.activeSwap.pin_var_id && snap.activeSwap.unpin_var_id) {
    await applySwapToKernel(snap.activeSwap.pin_var_id, snap.activeSwap.unpin_var_id, snap.activeSwap.value, { recordHistory: false });
  } else {
    await resetKernelToBase({ quiet: true, keepHistory: true });
  }
  syncStudioPfdSections();
  persistDraft();
  updateTopbarDirtyUI();
  if (studio.launched && !studio.open) {
    refreshLaunchedWorkbench();
  } else {
    renderStudio();
  }
  if (toastMsg) showToast(toastMsg);
}

function persistDraft() {
  try {
    localStorage.setItem(STORAGE_DRAFT_KEY, JSON.stringify(exportConfigObject()));
  } catch (_) {}
}

function exportConfigObject(nameOverride, idOverride) {
  mergeWatchChipsIntoKpis();
  return {
    version: CONFIG_SCHEMA_VERSION,
    id: idOverride || studio.activeConfigId || makeConfigId(),
    name: nameOverride || studio.scenarioName || "Advanced Mode Scenario",
    updatedAt: new Date().toISOString(),
    specified: {
      swap: studio.activeSwap ? {
        pin_var_id: studio.activeSwap.pin_var_id,
        unpin_var_id: studio.activeSwap.unpin_var_id,
        value: studio.activeSwap.value,
      } : null,
    },
    watchOrder: [...(studio.watchOrder || [])],
    calculated: [...studio.selectedKpis],
    axes: {
      tier: studio.templateTier,
      x: studio.xAxis ? { ...studio.xAxis } : null,
      y: studio.yAxis ? { ...studio.yAxis } : null,
      slice: studio.sliceAxis ? { ...studio.sliceAxis } : null,
      plotOutputs: [...studio.plotOutputs],
    },
  };
}

function normalizeConfigObject(obj) {
  if (!obj || typeof obj !== "object") return { error: "Config must be a JSON object." };
  if (obj.version === 2) {
    const rawList = Array.isArray(obj.watchOrder)
      ? obj.watchOrder
      : Array.isArray(obj.calculated)
      ? obj.calculated
      : Array.isArray(obj.kpis)
      ? obj.kpis
      : null;
    if (!obj.axes || !rawList) {
      return { error: "Invalid v2 config: missing axes or watch list." };
    }
    const tier = Number.isInteger(obj.axes.tier) ? obj.axes.tier : 2;
    const normList = rawList.map(normalizeWatchId).filter(Boolean);
    return {
      cfg: {
        version: 2,
        id: obj.id || makeConfigId(),
        name: String(obj.name || "Advanced Mode Scenario"),
        updatedAt: obj.updatedAt || new Date().toISOString(),
        specified: { swap: obj.specified?.swap || null },
        watchOrder: normList,
        calculated: [...normList],
        axes: {
          tier: Math.max(1, Math.min(5, tier)),
          x: obj.axes.x ? { ...obj.axes.x } : null,
          y: obj.axes.y ? { ...obj.axes.y } : null,
          slice: obj.axes.slice ? { ...obj.axes.slice } : null,
          plotOutputs: Array.isArray(obj.axes.plotOutputs) ? [...obj.axes.plotOutputs] : ["margin", "hotspot", "inerts", "conv"],
        },
      },
    };
  }
  if (obj.version === 1) {
    if (!Array.isArray(obj.kpis)) return { error: "Legacy config variable list must be an array." };
    const tier = Number.isInteger(obj.templateTier) ? obj.templateTier : 2;
    const normList = obj.kpis.map(normalizeWatchId).filter(Boolean);
    return {
      cfg: {
        version: 2,
        id: obj.id || makeConfigId(),
        name: String(obj.name || "Advanced Mode Scenario"),
        updatedAt: obj.savedAt || obj.updatedAt || new Date().toISOString(),
        specified: { swap: obj.swap || null },
        watchOrder: normList,
        calculated: [...normList],
        axes: {
          tier: Math.max(1, Math.min(5, tier)),
          x: obj.xAxis ? { ...obj.xAxis } : null,
          y: obj.yAxis ? { ...obj.yAxis } : null,
          slice: obj.sliceAxis ? { ...obj.sliceAxis } : null,
          plotOutputs: Array.isArray(obj.plotOutputs) ? [...obj.plotOutputs] : ["margin", "hotspot", "inerts", "conv"],
        },
      },
    };
  }
  return { error: `Unsupported config version (${obj.version}). Expected 1 or 2.` };
}

async function applyConfigObject(rawCfg, { quiet = false, isSavedRecord = false, recordUndo = true } = {}) {
  const { cfg, error } = normalizeConfigObject(rawCfg);
  if (error) {
    showToast(error, "bad");
    return false;
  }
  await ensureInit();
  const prevSnap = recordUndo ? captureStudioSnapshot() : null;

  studio.scenarioName = cfg.name;
  studio.watchOrder = Array.isArray(cfg.watchOrder) ? [...cfg.watchOrder] : [...cfg.calculated];
  studio.selectedKpis = [...studio.watchOrder];
  studio.watchChips = studio.watchOrder.filter((id) => String(id).startsWith("eo:")).map((id) => String(id).slice(3));
  studio.templateTier = cfg.axes.tier;
  studio.xAxis = cfg.axes.x ? { ...cfg.axes.x } : null;
  studio.yAxis = cfg.axes.y ? { ...cfg.axes.y } : null;
  studio.sliceAxis = cfg.axes.slice ? { ...cfg.axes.slice } : null;
  studio.plotOutputs = [...cfg.axes.plotOutputs];
  studio.selectedOut = null;
  studio.selectedIn = null;
  studio.leftCompat = null;
  studio.rightCompat = null;
  studio.swapError = "";
  studio.pfdManualOverride = false;
  unpinCache.clear();

  if (isSavedRecord) {
    studio.activeConfigId = cfg.id;
    studio.activeConfigName = cfg.name;
    studio.configDirty = false;
  }

  const swap = cfg.specified?.swap;
  if (swap && swap.pin_var_id && swap.unpin_var_id) {
    const res = await applySwapToKernel(swap.pin_var_id, swap.unpin_var_id, swap.value, { recordHistory: false });
    if (!res.ok) {
      showToast("Config loaded, swap failed: " + res.error, "warn");
    }
  } else {
    await resetKernelToBase({ quiet: true, keepHistory: true });
  }
  syncStudioPfdSections();
  persistDraft();
  updateTopbarDirtyUI();
  if (studio.launched && !studio.open) {
    refreshLaunchedWorkbench();
  } else {
    renderStudio();
  }
  if (!quiet) {
    showToast(`Loaded "${studio.scenarioName}"`, "info", prevSnap ? {
      actionLabel: "Undo",
      onAction: () => restoreStudioSnapshot(prevSnap, { toastMsg: `Undid loading "${cfg.name}"` }),
      duration: 8000,
    } : {});
  }
  return true;
}

function readSavedConfigs() {
  try {
    const raw = localStorage.getItem(STORAGE_SAVED_KEY);
    const list = raw ? JSON.parse(raw) : [];
    return Array.isArray(list) ? list : [];
  } catch (_) {
    return [];
  }
}

function writeSavedConfigs(list) {
  try {
    localStorage.setItem(STORAGE_SAVED_KEY, JSON.stringify(list));
  } catch (_) {}
}

// =========================================================================
// Kernel Sync & Bidirectional Spec-Swap Queries
// =========================================================================
function syncVarsFromKernel(vars, summary) {
  if (Array.isArray(vars)) {
    studio.allVars = vars;
    studio.varsById = new Map(vars.map((v) => [v.id, v]));
    // Refresh live EO KPI readout map
    for (const v of vars) {
      studio.eoKpiValues.set(v.id, v);
    }
  }
  if (summary) {
    studio.summary = {
      n_vars: summary.n_vars ?? studio.summary.n_vars,
      n_eqs: summary.n_eqs ?? studio.summary.n_eqs,
      n_pins: summary.n_pins ?? studio.summary.n_pins,
      dof: summary.dof ?? studio.summary.dof,
      converged: !!summary.converged,
      max_residual: summary.max_residual ?? null,
      iterations: summary.iterations ?? 0,
    };
  }
}

async function ensureInit() {
  if (studio.initialized) return;
  const res = await client.listVars();
  if (res && res.ok) {
    syncVarsFromKernel(res.variables, res);
    studio.initialized = true;
  } else {
    throw new Error((res && res.error) || "Failed to load eo_core.wasm");
  }
}

async function resetKernelToBase({ quiet = false, keepHistory = false } = {}) {
  const res = await client.resetBase();
  if (res && res.ok) {
    syncVarsFromKernel(res.variables, res);
    studio.activeSwap = null;
    studio.swapLog = [];
    studio.pendingChainUndo = null;
    if (!keepHistory) studio.history = [];
    studio.selectedOut = null;
    studio.selectedIn = null;
    studio.leftCompat = null;
    studio.rightCompat = null;
    studio.swapError = "";
    unpinCache.clear();
    setActiveSwap(null);
    syncPfdAutoCollapse();
    if (!quiet) showToast("Reset to base specification (DOF = 0)");
    renderStudio();
  }
}

function syncActiveSwapFromLog() {
  studio.activeSwap = studio.swapLog.length ? studio.swapLog[studio.swapLog.length - 1] : null;
  if (studio.activeSwap) {
    setActiveSwap({
      pin_var_id: studio.activeSwap.pin_var_id,
      unpin_var_id: studio.activeSwap.unpin_var_id,
      value: studio.activeSwap.value,
    });
  } else {
    setActiveSwap(null);
  }
}

function computeDependentSwaps(swapLog, removeIdx) {
  const target = swapLog[removeIdx];
  if (!target) return { dependentIndices: [], sharedVars: [] };
  const touched = new Set([target.pin_var_id, target.unpin_var_id]);
  const shared = new Set();
  const dependentIndices = [];
  for (let j = removeIdx + 1; j < swapLog.length; j++) {
    const sj = swapLog[j];
    const hitPin = touched.has(sj.pin_var_id);
    const hitUnpin = touched.has(sj.unpin_var_id);
    if (hitPin || hitUnpin) {
      dependentIndices.push(j);
      if (hitPin) shared.add(sj.pin_var_id);
      if (hitUnpin) shared.add(sj.unpin_var_id);
      touched.add(sj.pin_var_id);
      touched.add(sj.unpin_var_id);
    }
  }
  return { dependentIndices, sharedVars: [...shared] };
}

async function replaySwapLog(candidateLog, { toastMsg = null, failPrefix = "Cannot apply swap change" } = {}) {
  const prevLog = studio.swapLog.map((s) => ({ ...s }));
  let res;
  try {
    if (!candidateLog.length) {
      res = await client.resetBase();
    } else {
      res = await client.getStateSummary({
        swaps: candidateLog.map((s) => ({
          pin_var_id: s.pin_var_id,
          unpin_var_id: s.unpin_var_id,
          value: s.value,
        })),
      });
    }
  } catch (err) {
    res = { ok: false, error: String(err.message || err) };
  }

  if (!res || !res.ok || (res.dof ?? 0) !== 0 || !res.converged) {
    const reason = (res && res.error) ? res.error : `Solver did not converge (DOF=${res?.dof ?? "?"}).`;
    studio.swapError = `${failPrefix}: ${reason}`;
    // Restore previous valid state cleanly
    try {
      if (prevLog.length) {
        const restore = await client.getStateSummary({ swaps: prevLog });
        if (restore && restore.ok) syncVarsFromKernel(restore.variables, restore);
      } else {
        const restore = await client.resetBase();
        if (restore && restore.ok) syncVarsFromKernel(restore.variables, restore);
      }
    } catch (_) {}
    studio.swapLog = prevLog;
    syncActiveSwapFromLog();
    renderHeaderOnly();
    renderSwapColumns();
    renderDocksAndStatus();
    renderPfdHighlights();
    return { ok: false, error: reason };
  }

  syncVarsFromKernel(res.variables, res);
  studio.swapLog = candidateLog;
  studio.pendingChainUndo = null;
  syncActiveSwapFromLog();
  studio.swapError = "";
  studio.leftCompat = null;
  studio.rightCompat = null;
  unpinCache.clear();
  studio.sweep1DCache.clear();
  markConfigDirty();
  persistDraft();
  renderHeaderOnly();
  renderSwapColumns();
  renderDocksAndStatus();
  renderPfdHighlights();
  if (studio.launched && !studio.open) refreshLaunchedWorkbench();
  if (toastMsg) showToast(toastMsg);
  return { ok: true, res };
}

async function removeSwapAt(index, { forceChain = false } = {}) {
  if (index < 0 || index >= studio.swapLog.length) return;
  // LIFO removal is always safe and exact
  if (index === studio.swapLog.length - 1) {
    const removed = studio.swapLog[index];
    const candidate = studio.swapLog.slice(0, -1);
    await replaySwapLog(candidate, {
      toastMsg: `Undid ${removed.unpin_var_id} ↔ ${removed.pin_var_id}`,
      failPrefix: "Could not undo last swap",
    });
    return;
  }
  const deps = computeDependentSwaps(studio.swapLog, index);
  if (deps.dependentIndices.length && !forceChain) {
    studio.pendingChainUndo = {
      index,
      dependentIndices: deps.dependentIndices,
      sharedVars: deps.sharedVars,
    };
    renderDocksAndStatus();
    return;
  }
  const dropSet = new Set([index, ...deps.dependentIndices]);
  const candidate = studio.swapLog.filter((_, i) => !dropSet.has(i));
  const label = dropSet.size > 1
    ? `Removed ${dropSet.size} dependent swaps and replayed from base`
    : `Removed ${studio.swapLog[index].unpin_var_id} ↔ ${studio.swapLog[index].pin_var_id}`;
  await replaySwapLog(candidate, {
    toastMsg: label,
    failPrefix: "Swap cannot be removed independently",
  });
}

async function applySwapToKernel(pinVarId, unpinVarId, targetValOpt, { recordHistory = true, replaceLog = false } = {}) {
  const beforeVars = {
    pin: getVarMeta(pinVarId).value,
    unpin: getVarMeta(unpinVarId).value,
    pinUnit: getVarMeta(pinVarId).unit,
    unpinUnit: getVarMeta(unpinVarId).unit,
  };
  const val = Number.isFinite(targetValOpt) ? targetValOpt : beforeVars.pin;

  let logKBefore = studio.activeSwap ? studio.activeSwap.log10_kappa : 3.05;
  let logKAfter = 3.05;
  const compatEntry = (studio.leftCompat && studio.leftCompat.get(unpinVarId))
    || (studio.rightCompat && studio.rightCompat.get(pinVarId));
  if (compatEntry && Number.isFinite(compatEntry.log10_kappa)) {
    logKAfter = compatEntry.log10_kappa;
  } else {
    try {
      const rp = await client.requestPin(pinVarId, []);
      const hit = (rp.candidates || []).find((c) => (c.var_id || c.id) === unpinVarId);
      if (hit && Number.isFinite(hit.log10_kappa)) logKAfter = hit.log10_kappa;
    } catch (_) {}
  }

  const newEntry = {
    id: `sw_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    pin_var_id: pinVarId,
    unpin_var_id: unpinVarId,
    value: val,
    timestamp: Date.now(),
    before: { pin: beforeVars.pin, unpin: beforeVars.unpin },
    unit: beforeVars.pinUnit,
    unpin_unit: beforeVars.unpinUnit,
    log10_kappa_before: logKBefore,
    log10_kappa: logKAfter,
  };

  // Use multi-swap replay from Base when chaining swaps
  const baseLog = replaceLog ? [] : studio.swapLog;
  const candidateLog = [...baseLog, newEntry];
  let res;
  if (candidateLog.length > 1) {
    res = await client.getStateSummary({
      swaps: candidateLog.map((s) => ({
        pin_var_id: s.pin_var_id,
        unpin_var_id: s.unpin_var_id,
        value: s.value,
      })),
    });
  } else {
    res = await client.commitSwap({
      pin_var_id: pinVarId,
      unpin_var_id: unpinVarId,
      value: val,
      pins: [],
      includeVars: true,
    });
  }
  if (!res || !res.ok || (res.dof ?? 0) !== 0) {
    studio.swapError = (res && res.error) || `Swap rejected: ${unpinVarId} ↔ ${pinVarId}`;
    renderDocksAndStatus();
    return res || { ok: false, error: studio.swapError };
  }
  if (recordHistory) {
    studio.history.push(studio.activeSwap ? { ...studio.activeSwap } : null);
  }

  syncVarsFromKernel(res.variables, res);
  newEntry.value = res.after ? res.after.pin : val;
  newEntry.after = res.after || { pin: newEntry.value, unpin: getVarMeta(unpinVarId).value };
  newEntry.iterations = res.iterations ?? 0;
  newEntry.max_residual = res.max_residual ?? null;
  newEntry.converged = !!res.converged;

  studio.swapLog = candidateLog;
  studio.pendingChainUndo = null;
  syncActiveSwapFromLog();
  studio.swapError = "";
  studio.leftCompat = null;
  studio.rightCompat = null;
  unpinCache.clear();
  studio.sweep1DCache.clear();
  persistDraft();
  renderHeaderOnly();
  renderSwapColumns();
  renderDocksAndStatus();
  renderPfdHighlights();
  return res;
}

async function applyPreset(presetId) {
  const p = SPEC_PRESETS.find((x) => x.id === presetId);
  if (!p) return;
  await ensureInit();
  const prevSnap = captureStudioSnapshot();

  studio.presetId = p.id;
  studio.scenarioName = p.label;
  studio.selectedKpis = [...p.kpis];
  studio.watchOrder = [...p.kpis, ...(p.watchChips || []).map((w) => normalizeWatchId(w))];
  studio.templateTier = p.templateTier;
  studio.xAxis = p.xAxis ? { ...p.xAxis } : null;
  studio.yAxis = p.yAxis ? { ...p.yAxis } : null;
  studio.sliceAxis = p.sliceAxis ? { ...p.sliceAxis } : null;
  studio.plotOutputs = [...p.plotOutputs];
  studio.watchChips = [...(p.watchChips || [])];
  mergeWatchChipsIntoKpis();
  studio.chipRoles = {};
  for (const wid of studio.watchChips) studio.chipRoles[wid] = "watch";
  studio.selectedOut = null;
  studio.selectedIn = null;
  studio.leftCompat = null;
  studio.rightCompat = null;
  studio.swapError = "";
  studio.pfdManualOverride = false;
  unpinCache.clear();
  markConfigDirty();

  const undoAction = {
    actionLabel: "Undo",
    onAction: () => restoreStudioSnapshot(prevSnap, { toastMsg: "Restored previous configuration" }),
    duration: 8000,
  };

  if (!p.swap) {
    await resetKernelToBase({ quiet: true, keepHistory: true });
    showToast(`Preset loaded: ${p.label}`, "info", undoAction);
    persistDraft();
    renderStudio();
    return;
  }

  let unpinId = p.swap.unpin_var_id;
  if (p.swap.fallbackFromRequestPin) {
    const rp = await client.requestPin(p.swap.pin_var_id, []);
    const active = (rp.candidates || []).filter((c) => c.bucket === "active");
    const activeIds = new Set(active.map((c) => c.var_id || c.id));
    if (!activeIds.has(unpinId)) {
      const pref = (p.swap.preferredUnpins || []).find((id) => activeIds.has(id));
      if (pref) unpinId = pref;
      else if (active.length) unpinId = active[0].var_id || active[0].id;
    }
  }
  const res = await applySwapToKernel(p.swap.pin_var_id, unpinId, undefined, { recordHistory: false, replaceLog: true });
  if (res.ok) {
    syncPfdAutoCollapse();
    showToast(`Preset loaded: ${p.label} (${p.swap.pin_var_id} ↔ ${unpinId})`, "info", undoAction);
  } else {
    showToast(`Preset "${p.label}" could not apply: ${res.error}`, "warn", undoAction);
  }
  persistDraft();
  renderStudio();
}

async function triggerInstantSwap(pinVarId, unpinVarId, clickEvent, anchorEl) {
  const affected = getAffectedWorkbenchRefs({ type: "swap", pinVarId, unpinVarId });
  const execute = async () => {
    const prevSnap = captureStudioSnapshot();
    const res = await applySwapToKernel(pinVarId, unpinVarId, undefined, { recordHistory: false });
    if (!res.ok) {
      showToast(res.error || `Swap failed: ${unpinVarId} ↔ ${pinVarId}`, "bad");
      renderDocksAndStatus();
      return;
    }
    studio.history.push(prevSnap);
    if (affected.plots.length || affected.axes.length) {
      applyAffectedRemovals(affected);
    }
    studio.selectedOut = null;
    studio.selectedIn = null;
    studio.leftCompat = null;
    studio.rightCompat = null;
    studio.pfdEntityFilter = null;
    studio.pfdManualOverride = false;
    markConfigDirty();
    syncPfdAutoCollapse();
    persistDraft();
    renderHeaderOnly();
    renderSwapColumns();
    renderDocksAndStatus();
    renderPfdHighlights();
    if (studio.launched && !studio.open) refreshLaunchedWorkbench();
    showToast(`Swapped ${unpinVarId} ↔ ${pinVarId} · Undo (U)`, "info", {
      actionLabel: "Undo",
      onAction: undoLastSwap,
      duration: 8000,
    });
  };

  if (affected.plots.length || affected.axes.length) {
    openImpactPopover({ affected, anchorEvent: clickEvent, anchorEl, onConfirm: execute });
  } else {
    await execute();
  }
}

// Right-first: user clicked a Free variable on the Right -> filter Left (Pinned) or instant-swap if Left is selected
async function selectRightVar(freeId, clickEvent = null) {
  if (studio.selectedOut) {
    const compat = studio.rightCompat ? studio.rightCompat.get(freeId) : null;
    if (compat && (compat.bucket === "singular" || compat.bucket === "unpaired")) {
      studio.swapError = `Invalid / Singular Pair: ${compat.reason || "Structural singularity detected (det J = 0)."}`;
      renderDocksAndStatus();
      return;
    }
    await triggerInstantSwap(freeId, studio.selectedOut, clickEvent);
    return;
  }
  if (studio.selectedIn === freeId) {
    studio.selectedIn = null;
    studio.leftCompat = null;
    studio.showHiddenLeft = false;
    syncPfdAutoCollapse();
    renderSwapColumns();
    renderDocksAndStatus();
    renderPfdHighlights();
    return;
  }
  studio.selectedIn = freeId;
  // Once one side is selected, lift any "both" entity filter so the opposite side shows compatible candidates across the plant
  if (studio.pfdEntityFilter && studio.pfdEntityFilter.side === "both") {
    studio.pfdEntityFilter = null;
  }
  studio.showHiddenLeft = false;
  studio.swapError = "";
  studio.probingLeft = true;
  studio.pfdManualOverride = false;
  syncStudioPfdSections();
  renderSwapColumns();
  renderDocksAndStatus();
  renderPfdHighlights();

  try {
    const rp = await client.requestPin(freeId, []);
    if (studio.selectedIn !== freeId) return;
    const map = new Map();
    for (const c of (rp.candidates || [])) {
      const cid = c.var_id || c.id;
      map.set(cid, {
        bucket: c.bucket || "weak",
        elasticity: c.elasticity ?? 0,
        log10_kappa: c.log10_kappa ?? 10.2,
        reason: c.reason || (c.bucket === "singular" ? "Structurally singular matching (Dulmage-Mendelsohn rank check)" : ""),
      });
    }
    studio.leftCompat = map;
    rightCacheKey = freeId;
  } catch (err) {
    studio.swapError = String(err.message || err);
    studio.leftCompat = new Map();
  } finally {
    studio.probingLeft = false;
    renderSwapColumns();
    renderDocksAndStatus();
  }
}

// Left-first: user clicked a Pinned variable on the Left -> filter Right (Free) or instant-swap if Right is selected
function getVisibleFreeIdsForProbe() {
  const free = studio.allVars.filter((v) => !v.pinned);
  const q = studio.rightFilter.trim().toLowerCase();
  const filtered = free.filter((v) => {
    if (q && !v.id.toLowerCase().includes(q) && !String(v.owner || "").toLowerCase().includes(q)) return false;
    return true;
  });
  return [...new Set(filtered.slice(0, 60).map((v) => v.id))];
}

async function selectLeftVar(pinId, clickEvent = null) {
  if (studio.selectedIn) {
    const compat = studio.leftCompat ? studio.leftCompat.get(pinId) : null;
    if (compat && (compat.bucket === "singular" || compat.bucket === "unpaired")) {
      studio.swapError = `Invalid / Singular Pair: ${compat.reason || "Structural singularity detected (det J = 0)."}`;
      renderDocksAndStatus();
      return;
    }
    await triggerInstantSwap(studio.selectedIn, pinId, clickEvent);
    return;
  }
  if (studio.selectedOut === pinId) {
    studio.selectedOut = null;
    studio.rightCompat = null;
    studio.showHiddenRight = false;
    syncPfdAutoCollapse();
    renderSwapColumns();
    renderDocksAndStatus();
    renderPfdHighlights();
    return;
  }
  studio.selectedOut = pinId;
  // Once one side is selected, lift any "both" entity filter so the opposite side shows compatible candidates across the plant
  if (studio.pfdEntityFilter && studio.pfdEntityFilter.side === "both") {
    studio.pfdEntityFilter = null;
  }
  studio.showHiddenRight = false;
  studio.swapError = "";
  const candidateIds = getVisibleFreeIdsForProbe();
  studio.probingRight = true;
  studio.pfdManualOverride = false;
  syncStudioPfdSections();
  renderSwapColumns();
  renderDocksAndStatus();
  renderPfdHighlights();

  try {
    const cached = unpinCache.get(pinId);
    let map = cached ? new Map(cached) : new Map();
    const missing = candidateIds.filter((id) => !map.has(id));
    if (missing.length) {
      const res = await client.probeUnpinTargets({
        unpin_var_id: pinId,
        candidate_free_ids: missing,
        pins: [],
        swap: studio.activeSwap ? {
          pin_var_id: studio.activeSwap.pin_var_id,
          unpin_var_id: studio.activeSwap.unpin_var_id,
          value: studio.activeSwap.value,
        } : null,
      });
      if (res.stale || studio.selectedOut !== pinId) return;
      for (const m of (res.matches || [])) {
        map.set(m.var_id, {
          bucket: m.bucket,
          elasticity: m.elasticity,
          log10_kappa: m.log10_kappa,
          reason: m.reason || "",
        });
      }
      unpinCache.set(pinId, map);
    }
    studio.rightCompat = map;
  } catch (err) {
    studio.swapError = String(err.message || err);
    studio.rightCompat = new Map();
  } finally {
    studio.probingRight = false;
    renderSwapColumns();
    renderDocksAndStatus();
  }
}

async function undoLastSwap() {
  if (studio.swapLog.length > 0) {
    await removeSwapAt(studio.swapLog.length - 1);
    return;
  }
  if (!studio.history.length) {
    await resetKernelToBase();
    return;
  }
  const prev = studio.history.pop();
  if (!prev) {
    await resetKernelToBase({ quiet: true, keepHistory: true });
    showToast("Undid swap — back at base specification");
    return;
  }
  if ("selectedKpis" in prev && "plotOutputs" in prev) {
    await restoreStudioSnapshot(prev, { toastMsg: "Undid last swap" });
    return;
  }
  const res = await applySwapToKernel(prev.pin_var_id, prev.unpin_var_id, prev.value, { recordHistory: false, replaceLog: true });
  if (res.ok) showToast(`Undid swap — restored ${prev.pin_var_id} ↔ ${prev.unpin_var_id}`);
  renderStudio();
}

// =========================================================================
// Build Overlay DOM Shell (Single Page: Specified | Stacked PFD | Calculated)
// =========================================================================
function ensureOverlayDom() {
  let root = document.getElementById("eo-studio-overlay");
  if (!root) {
    root = document.createElement("div");
    root.id = "eo-studio-overlay";
    root.className = "hidden";
    root.setAttribute("role", "region");
    root.setAttribute("aria-label", "Advanced Mode Spec-Swap Configurator");
    document.body.appendChild(root);
  }
  if (!root.dataset.built) {
    root.dataset.built = "1";
    root.innerHTML = `
      <div class="eo-st-header" id="eo-st-header"></div>
      <div class="eo-st-subbar" id="eo-st-subbar"></div>
      <div class="eo-st-body">
        <div class="eo-swap-grid" id="eo-swap-grid">
          <aside class="eo-var-col" id="eo-left-col" aria-label="Specified Variables">
            <div id="eo-left-main" class="flex flex-col flex-1 min-h-0 overflow-hidden"></div>
          </aside>
          <div class="eo-col-splitter" id="eo-studio-split-left" role="separator" aria-orientation="vertical" title="Drag to resize Specified column · Double-click to reset"></div>
          <div class="eo-center-col" id="eo-center-col">
            <div class="eo-pfd-card" id="eo-studio-pfd-card">
              <div class="eo-pfd-toolbar">
                <div class="flex items-center gap-2">
                  <span class="font-bold">Stacked PFD</span>
                  <div class="eo-pfd-sec-pills" role="group" aria-label="PFD sections">
                    <button type="button" class="eo-pfd-sec-pill active" data-pfd-sec-pill="all">All</button>
                    <button type="button" class="eo-pfd-sec-pill" data-pfd-sec-pill="secA">A</button>
                    <button type="button" class="eo-pfd-sec-pill" data-pfd-sec-pill="secB">B</button>
                    <button type="button" class="eo-pfd-sec-pill" data-pfd-sec-pill="secC">C</button>
                  </div>
                </div>
              </div>
              <div class="eo-pfd-viewport" id="eo-studio-pfd-viewport">
                <div class="eo-pfd-stage" id="eo-studio-pfd-stage">
                  <div class="eo-pfd-overlay-markers" id="eo-studio-pfd-markers"></div>
                </div>
              </div>
            </div>
            <div class="eo-hsplit-bar hidden" id="eo-swap-log-hsplit" role="separator" aria-orientation="horizontal" title="Drag to resize swap history height"></div>
            <div class="eo-swap-log-strip hidden" id="eo-swap-log-strip" aria-label="Applied swaps history"></div>
            <div class="eo-status-error-bar hidden" id="eo-studio-error-bar" role="alert"></div>
          </div>
          <div class="eo-col-splitter" id="eo-studio-split-right" role="separator" aria-orientation="vertical" title="Drag to resize Calculated column · Double-click to reset"></div>
          <aside class="eo-var-col" id="eo-right-col" aria-label="Calculated Variables">
            <div id="eo-right-main" class="flex flex-col flex-1 min-h-0 overflow-hidden"></div>
          </aside>
        </div>
      </div>
    `;
    cloneStackedPfd();
    wirePfdSectionPills();
    wireStudioPfdResizeObserver();
    wireStudioColumnSplitters();
  }

  // Ensure Save/Load Modal
  if (!document.getElementById("eo-save-modal")) {
    const modal = document.createElement("div");
    modal.id = "eo-save-modal";
    modal.className = "eo-modal-backdrop hidden";
    modal.setAttribute("role", "dialog");
    modal.setAttribute("aria-modal", "true");
    modal.setAttribute("aria-label", "Save or Load Advanced Mode Setup");
    modal.innerHTML = `
      <div class="eo-modal-card">
        <div class="eo-modal-head">
          <span>Save / Load Advanced Mode Setup</span>
          <button type="button" class="eo-st-btn eo-st-btn-sm" id="eo-save-modal-close">Close</button>
        </div>
        <div class="eo-modal-body" id="eo-save-modal-body"></div>
      </div>
    `;
    modal.addEventListener("click", (e) => {
      if (e.target === modal) closeSaveModal();
    });
    modal.querySelector("#eo-save-modal-close").addEventListener("click", closeSaveModal);
    document.body.appendChild(modal);
  }

  // Ensure Role Picker Popover (R4-4)
  if (!document.getElementById("eo-role-menu")) {
    const menu = document.createElement("div");
    menu.id = "eo-role-menu";
    menu.className = "hidden";
    menu.setAttribute("role", "menu");
    menu.setAttribute("aria-label", "Assign EO variable role");
    document.body.appendChild(menu);
    document.addEventListener("pointerdown", (e) => {
      if (!studio.roleMenu.open) return;
      if (menu.contains(e.target)) return;
      if (e.target && e.target.closest && e.target.closest("[data-eo-chip-id], .eo-role-chip")) return;
      closeRoleMenu();
    });
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        if (studio.roleMenu.open) { e.stopPropagation(); closeRoleMenu(); }
        else if (studio.saveModalOpen) { e.stopPropagation(); closeSaveModal(); }
      }
    });
  }

  // Ensure Topbar custom controls exist
  wireTopbarCustomControls();
}

function wireTopbarCustomControls() {
  const wrap = document.getElementById("eo-custom-topbar-controls");
  if (!wrap || wrap.dataset.wired) return;
  wrap.dataset.wired = "1";
  wrap.querySelector("#btn-eo-edit-setup")?.addEventListener("click", () => openStudio());
  wrap.querySelector("#btn-eo-save-load-wb")?.addEventListener("click", () => openSaveModal());
  wrap.querySelector("#btn-eo-exit-mode")?.addEventListener("click", () => exitAdvancedMode());
}

function getActiveSwapSections() {
  const secs = new Set();
  const addId = (id) => {
    if (!id) return;
    const v = studio.varsById.get(id);
    if (v) secs.add(varSection(v));
  };
  if (studio.selectedOut || studio.selectedIn) {
    addId(studio.selectedOut);
    addId(studio.selectedIn);
  } else if (studio.activeSwap) {
    addId(studio.activeSwap.unpin_var_id);
    addId(studio.activeSwap.pin_var_id);
  }
  return secs;
}

function syncStudioPfdSections() {
  if (studio.pfdManualOverride) {
    syncPfdSectionCardsUI();
    return;
  }
  const active = getActiveSwapSections();
  if (active.size === 2) {
    // Pair spans two sections: stack ONLY those two sections and hide the unused third (never collapsed)
    studio.pfdSections = {
      secA: active.has("secA"),
      secB: active.has("secB"),
      secC: active.has("secC"),
    };
    studio.pfdFocusedSec = null;
  } else if (active.size === 1) {
    const only = [...active][0];
    // 2-section rule: A -> A+B, B -> A+B, C -> B+C
    if (only === "secC") {
      studio.pfdSections = { secA: false, secB: true, secC: true };
    } else {
      studio.pfdSections = { secA: true, secB: true, secC: false };
    }
    studio.pfdFocusedSec = only;
  } else {
    studio.pfdSections = { secA: true, secB: true, secC: true };
    studio.pfdFocusedSec = null;
  }
  syncPfdSectionCardsUI();
}
const syncPfdAutoCollapse = syncStudioPfdSections;

function focusStudioPfdSection(secKey) {
  studio.pfdManualOverride = true;
  if (secKey === "all") {
    studio.pfdSections = { secA: true, secB: true, secC: true };
    studio.pfdFocusedSec = null;
  } else if (secKey === "secA") {
    studio.pfdSections = { secA: true, secB: true, secC: false };
    studio.pfdFocusedSec = "secA";
  } else if (secKey === "secB") {
    studio.pfdSections = { secA: true, secB: true, secC: false };
    studio.pfdFocusedSec = "secB";
  } else if (secKey === "secC") {
    studio.pfdSections = { secA: false, secB: true, secC: true };
    studio.pfdFocusedSec = "secC";
  }
  syncPfdSectionCardsUI();
  requestAnimationFrame(renderPfdHighlights);
}

function syncPfdSectionCardsUI() {
  const stage = document.getElementById("eo-studio-pfd-stage");
  if (!stage) return;
  const allOpen = studio.pfdSections.secA && studio.pfdSections.secB && studio.pfdSections.secC;
  document.querySelectorAll("[data-pfd-sec-pill]").forEach((btn) => {
    const key = btn.dataset.pfdSecPill;
    if (key === "all") btn.classList.toggle("active", allOpen);
    else if (studio.pfdFocusedSec) btn.classList.toggle("active", key === studio.pfdFocusedSec);
    else btn.classList.toggle("active", !allOpen && !!studio.pfdSections[key]);
  });
  for (const sec of PFD_SECTIONS) {
    const card = stage.querySelector(`.eo-pfd-sec-card[data-pfd-sec="${sec.key}"]`);
    if (!card) continue;
    const open = !!studio.pfdSections[sec.key];
    card.classList.toggle("eo-sec-hidden", !open);
    card.classList.remove("collapsed");
    card.classList.toggle("eo-sec-focused", !allOpen && studio.pfdFocusedSec === sec.key);
    const meta = card.querySelector(".eo-pfd-sec-meta");
    if (meta) {
      if (allOpen) meta.textContent = "Focus";
      else if (studio.pfdFocusedSec === sec.key) meta.textContent = "Focused · Show All";
      else meta.textContent = "Focus";
    }
    const body = card.querySelector(".eo-pfd-sec-body");
    if (body) body.classList.remove("zoomed");
  }
  fitStudioPfdToViewport();
}

function wirePfdSectionPills() {
  document.querySelectorAll("[data-pfd-sec-pill]").forEach((btn) => {
    if (btn.dataset.wired) return;
    btn.dataset.wired = "1";
    btn.addEventListener("click", () => {
      const key = btn.dataset.pfdSecPill;
      if (key !== "all" && studio.pfdFocusedSec === key) {
        focusStudioPfdSection("all");
      } else {
        focusStudioPfdSection(key);
      }
    });
  });
}

function handlePfdEntityClick(kind, id, sec, e) {
  e.stopPropagation();
  const hasOneSide = (studio.selectedOut && !studio.selectedIn) || (studio.selectedIn && !studio.selectedOut);
  if (hasOneSide) {
    // 2-step adaptive: narrow ONLY the unselected opposite side to this clicked unit/stream
    const targetSide = studio.selectedOut ? "right" : "left";
    studio.pfdEntityFilter = { kind, id, sec, side: targetSide };
    renderSwapColumns();
    renderPfdHighlights();
  } else {
    // First click (neither side selected): filter BOTH columns to this unit/stream
    studio.pfdEntityFilter = { kind, id, sec, side: "both" };
    studio.leftFilter = "";
    studio.rightFilter = "";
    renderSwapColumns();
    renderPfdHighlights();
  }
}

function cloneStackedPfd() {
  const stage = document.getElementById("eo-studio-pfd-stage");
  const srcSvg = document.getElementById("pfd-svg-stacked");
  if (!stage || !srcSvg) return;
  stage.querySelectorAll(".eo-pfd-sec-card, svg").forEach((n) => n.remove());
  const markers = stage.querySelector("#eo-studio-pfd-markers");

  for (const sec of PFD_SECTIONS) {
    const card = document.createElement("div");
    card.className = "eo-pfd-sec-card";
    card.dataset.pfdSec = sec.key;

    const hdr = document.createElement("button");
    hdr.type = "button";
    hdr.className = "eo-pfd-sec-hdr";
    hdr.innerHTML = `<span>${sec.title}</span><span class="eo-pfd-sec-meta text-[9.5px] font-normal text-slate-500">Focus</span>`;
    hdr.addEventListener("click", (e) => {
      e.stopPropagation();
      if (studio.pfdFocusedSec === sec.key) {
        focusStudioPfdSection("all");
      } else {
        focusStudioPfdSection(sec.key);
      }
    });

    const body = document.createElement("div");
    body.className = "eo-pfd-sec-body";

    const clone = srcSvg.cloneNode(true);
    clone.id = `eo-studio-svg-${sec.key}`;
    clone.removeAttribute("class");
    clone.removeAttribute("hidden");
    clone.removeAttribute("style");
    clone.querySelectorAll('[id^="pfd-sec-masks"], [id^="pfd-mask-"], [id^="pfd-fmask-"], .pfd-band').forEach((n) => n.remove());
    // Strip Guided Mode selection & highlight classes so nothing glows on entry (Issue 2)
    clone.querySelectorAll(".selected, .highlighted, .hover-muted, .pfd-stream-active, .dimmed, .cross-hover, .eo-pfd-rail-focus, .w12-unit-active, .w12-unit-secondary").forEach((el) => {
      el.classList.remove("selected", "highlighted", "hover-muted", "pfd-stream-active", "dimmed", "cross-hover", "eo-pfd-rail-focus", "w12-unit-active", "w12-unit-secondary");
    });
    clone.setAttribute("viewBox", sec.viewBox);
    clone.setAttribute("preserveAspectRatio", "xMidYMid meet");
    clone.style.width = "100%";
    clone.style.height = "auto";
    clone.style.display = "block";

    // Wire unit clicks (do NOT zoom)
    clone.querySelectorAll(".pfd-unit[data-unit]").forEach((u) => {
      u.style.cursor = "pointer";
      u.addEventListener("click", (e) => {
        const uid = u.dataset.unit;
        handlePfdEntityClick("unit", uid, UNIT_TO_SECTION[uid] || sec.key, e);
      });
    });

    // Wire stream clicks (do NOT zoom)
    clone.querySelectorAll(".pfd-pipe[data-sid], .pfd-stream-hit[data-sid]").forEach((p) => {
      p.style.cursor = "pointer";
      p.addEventListener("click", (e) => {
        const sid = p.dataset.sid;
        handlePfdEntityClick("stream", sid, sec.key, e);
      });
    });

    body.appendChild(clone);
    card.appendChild(hdr);
    card.appendChild(body);
    stage.insertBefore(card, markers);
  }
  syncPfdAutoCollapse();
}

function fitStudioPfdToViewport() {
  const viewport = document.getElementById("eo-studio-pfd-viewport");
  const stage = document.getElementById("eo-studio-pfd-stage");
  if (!viewport || !stage) return;
  const availW = Math.max(120, viewport.clientWidth - 16);
  const availH = Math.max(120, viewport.clientHeight - 12);
  let totalSvgH = 0;
  let visibleCount = 0;
  for (const sec of PFD_SECTIONS) {
    if (!studio.pfdSections[sec.key]) continue;
    const parts = sec.viewBox.split(/\s+/).map(Number);
    totalSvgH += (parts[3] || 300);
    visibleCount++;
  }
  if (!visibleCount || totalSvgH <= 0) return;
  const hdrH = 28;
  const gapH = 6;
  const cardBorderH = 2;
  const chromeH = visibleCount * (hdrH + cardBorderH) + Math.max(0, visibleCount - 1) * gapH;
  const usableSvgH = Math.max(80, availH - chromeH);
  const widthFromH = (usableSvgH / totalSvgH) * 1140;
  const targetW = Math.floor(Math.max(260, Math.min(availW, widthFromH)));
  stage.style.width = `${targetW}px`;
  stage.style.maxWidth = "100%";
  stage.style.height = "auto";
  viewport.scrollLeft = 0;
  viewport.scrollTop = 0;
}

let studioPfdRO = null;
function wireStudioPfdResizeObserver() {
  const viewport = document.getElementById("eo-studio-pfd-viewport");
  if (!viewport || studioPfdRO) return;
  if (typeof ResizeObserver !== "undefined") {
    studioPfdRO = new ResizeObserver(() => {
      if (!studio.open) return;
      fitStudioPfdToViewport();
      requestAnimationFrame(renderPfdHighlights);
    });
    studioPfdRO.observe(viewport);
  }
}

function wireStudioColumnSplitters() {
  const grid = document.getElementById("eo-swap-grid");
  const leftSplit = document.getElementById("eo-studio-split-left");
  const rightSplit = document.getElementById("eo-studio-split-right");
  const hSplit = document.getElementById("eo-swap-log-hsplit");
  const logStrip = document.getElementById("eo-swap-log-strip");
  if (!grid || !leftSplit || !rightSplit) return;

  const DEFAULT_L = 290;
  const DEFAULT_R = 300;
  const MIN_COL = 210;
  const MAX_COL = 460;
  const MIN_CENTER = 320;

  let sizes = { left: DEFAULT_L, right: DEFAULT_R, logH: 108 };
  try {
    const raw = JSON.parse(localStorage.getItem(STORAGE_STUDIO_COLS_KEY) || "null");
    if (raw && typeof raw === "object") {
      if (Number.isFinite(raw.left)) sizes.left = raw.left;
      if (Number.isFinite(raw.right)) sizes.right = raw.right;
      if (Number.isFinite(raw.logH)) sizes.logH = raw.logH;
    }
  } catch (_) {}

  const applyCols = () => {
    const totalW = grid.clientWidth || window.innerWidth;
    const maxAllowed = Math.max(MIN_COL, totalW - MIN_CENTER - 16);
    const l = Math.max(MIN_COL, Math.min(Math.min(MAX_COL, maxAllowed - MIN_COL), Math.round(sizes.left)));
    const r = Math.max(MIN_COL, Math.min(Math.min(MAX_COL, totalW - MIN_CENTER - l - 16), Math.round(sizes.right)));
    sizes.left = l;
    sizes.right = r;
    grid.style.gridTemplateColumns = `${l}px 6px minmax(${MIN_CENTER}px, 1fr) 6px ${r}px`;
    try { localStorage.setItem(STORAGE_STUDIO_COLS_KEY, JSON.stringify(sizes)); } catch (_) {}
    fitStudioPfdToViewport();
    requestAnimationFrame(renderPfdHighlights);
  };

  const bindV = (bar, side) => {
    let drag = null;
    bar.addEventListener("pointerdown", (e) => {
      if (e.button !== 0) return;
      drag = { id: e.pointerId, x0: e.clientX, w0: side === "left" ? sizes.left : sizes.right };
      bar.classList.add("dragging");
      try { bar.setPointerCapture(e.pointerId); } catch (_) {}
    });
    bar.addEventListener("pointermove", (e) => {
      if (!drag || e.pointerId !== drag.id) return;
      const dx = e.clientX - drag.x0;
      if (side === "left") sizes.left = drag.w0 + dx;
      else sizes.right = drag.w0 - dx;
      applyCols();
    });
    const end = (e) => {
      if (!drag || (e && e.pointerId !== drag.id)) return;
      bar.classList.remove("dragging");
      drag = null;
    };
    bar.addEventListener("pointerup", end);
    bar.addEventListener("pointercancel", end);
    bar.addEventListener("dblclick", () => {
      if (side === "left") sizes.left = DEFAULT_L;
      else sizes.right = DEFAULT_R;
      applyCols();
    });
  };
  bindV(leftSplit, "left");
  bindV(rightSplit, "right");

  if (hSplit && logStrip) {
    let drag = null;
    const applyLogH = (h) => {
      const clamped = Math.max(58, Math.min(240, Math.round(h)));
      sizes.logH = clamped;
      logStrip.style.maxHeight = `${clamped}px`;
      try { localStorage.setItem(STORAGE_STUDIO_COLS_KEY, JSON.stringify(sizes)); } catch (_) {}
      fitStudioPfdToViewport();
    };
    applyLogH(sizes.logH);
    hSplit.addEventListener("pointerdown", (e) => {
      if (e.button !== 0) return;
      drag = { id: e.pointerId, y0: e.clientY, h0: logStrip.getBoundingClientRect().height };
      hSplit.classList.add("dragging");
      try { hSplit.setPointerCapture(e.pointerId); } catch (_) {}
    });
    hSplit.addEventListener("pointermove", (e) => {
      if (!drag || e.pointerId !== drag.id) return;
      applyLogH(drag.h0 - (e.clientY - drag.y0));
    });
    const endH = (e) => {
      if (!drag || (e && e.pointerId !== drag.id)) return;
      hSplit.classList.remove("dragging");
      drag = null;
    };
    hSplit.addEventListener("pointerup", endH);
    hSplit.addEventListener("pointercancel", endH);
    hSplit.addEventListener("dblclick", () => applyLogH(108));
  }

  window.addEventListener("resize", () => {
    if (studio.open) applyCols();
  });
  requestAnimationFrame(applyCols);
}

function wireVerticalSplitter() {
  const bar = document.getElementById("eo-studio-vsplit");
  const details = document.getElementById("eo-studio-details");
  const center = document.getElementById("eo-center-col");
  if (!bar || !details || !center) return;

  const DEFAULT_H = 215;
  const MIN_DETAILS = 140;
  const MIN_PFD = 180;

  const applyH = (h) => {
    const maxH = Math.max(MIN_DETAILS, center.clientHeight - MIN_PFD - 8);
    const clamped = Math.max(MIN_DETAILS, Math.min(maxH, Math.round(h)));
    details.style.flex = `0 0 ${clamped}px`;
    try { localStorage.setItem(STORAGE_VSPLIT_KEY, String(clamped)); } catch (_) {}
    requestAnimationFrame(renderPfdHighlights);
  };

  try {
    const saved = Number(localStorage.getItem(STORAGE_VSPLIT_KEY));
    if (Number.isFinite(saved) && saved >= MIN_DETAILS) {
      details.style.flex = `0 0 ${saved}px`;
    }
  } catch (_) {}

  let drag = null;
  bar.addEventListener("pointerdown", (e) => {
    if (e.button !== 0) return;
    drag = { id: e.pointerId, y0: e.clientY, h0: details.getBoundingClientRect().height };
    bar.classList.add("dragging");
    try { bar.setPointerCapture(e.pointerId); } catch (_) {}
  });
  bar.addEventListener("pointermove", (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    applyH(drag.h0 - (e.clientY - drag.y0));
  });
  const endDrag = (e) => {
    if (!drag || (e && e.pointerId !== drag.id)) return;
    bar.classList.remove("dragging");
    drag = null;
  };
  bar.addEventListener("pointerup", endDrag);
  bar.addEventListener("pointercancel", endDrag);
  bar.addEventListener("dblclick", () => applyH(DEFAULT_H));
  bar.addEventListener("keydown", (e) => {
    const cur = details.getBoundingClientRect().height;
    if (e.key === "ArrowUp") { e.preventDefault(); applyH(cur + 24); }
    else if (e.key === "ArrowDown") { e.preventDefault(); applyH(cur - 24); }
    else if (e.key === "Home") { e.preventDefault(); applyH(DEFAULT_H); }
  });
}

// =========================================================================
// Rendering Functions
// =========================================================================
function renderHeaderOnly() {
  const hdr = document.getElementById("eo-st-header");
  if (!hdr) return;
  const dof = studio.summary.dof ?? 0;
  const dofCls = dof !== 0 ? "bad" : (!studio.summary.converged ? "warn" : "");
  const dirtyHtml = studio.activeConfigId && studio.configDirty
    ? `<span class="eo-dirty-badge">Modified</span>`
    : "";
  const cfgNameHtml = studio.activeConfigName
    ? `<span class="text-[10.5px] font-semibold text-slate-600 truncate max-w-[160px]" title="Active saved config">${studio.activeConfigName}</span>${dirtyHtml}`
    : "";
  const resStr = Number.isFinite(studio.summary.max_residual) ? studio.summary.max_residual.toExponential(1) : "0";
  const logK = studio.activeSwap?.log10_kappa ?? 3.05;
  const dofTitle = `DOF=${dof} · log10 κ(J)=${formatLogK(logK)} · max_res=${resStr} · ${studio.summary.converged ? "converged" : "check convergence"}`;
  hdr.innerHTML = `
    <div class="eo-st-title-group">
      <span class="eo-st-title">Advanced Mode · Spec-Swap Studio</span>
      <span class="eo-st-dof-pill ${dofCls}" title="${dofTitle}">DOF = ${dof} · ${studio.summary.n_vars} vars / ${studio.summary.n_eqs} eqs / ${studio.summary.n_pins} specified</span>
      ${cfgNameHtml}
    </div>
    <div class="eo-st-actions">
      <button type="button" class="eo-st-btn" id="eo-btn-save-load">Save / Load</button>
      <button type="button" class="eo-st-btn" id="eo-btn-export-json">Export JSON</button>
      <label class="eo-st-btn" for="eo-import-json-input">Import JSON</label>
      <input type="file" id="eo-import-json-input" accept=".json,application/json" class="hidden" />
      <button type="button" class="eo-st-btn" id="eo-btn-exit-studio">Exit to Guided Mode</button>
      <button type="button" class="eo-st-btn eo-st-btn-primary" id="eo-btn-launch-wb">${studio.launched ? "Plots View →" : "Open Plots &amp; Workbench →"}</button>
    </div>
  `;
  hdr.querySelector("#eo-btn-save-load")?.addEventListener("click", openSaveModal);
  hdr.querySelector("#eo-btn-export-json")?.addEventListener("click", downloadConfigJson);
  hdr.querySelector("#eo-import-json-input")?.addEventListener("change", handleImportJson);
  hdr.querySelector("#eo-btn-exit-studio")?.addEventListener("click", exitAdvancedMode);
  hdr.querySelector("#eo-btn-launch-wb")?.addEventListener("click", launchCustomWorkbench);
}

function renderSubbar() {
  const bar = document.getElementById("eo-st-subbar");
  if (!bar) return;
  const watchCount = (studio.watchOrder || []).length;
  bar.innerHTML = `
    <div class="eo-st-presets" aria-label="EO Spec Presets">
      <span class="eo-st-presets-lbl">Presets:</span>
      ${SPEC_PRESETS.map((p) => `
        <button type="button" class="eo-preset-pill ${studio.presetId === p.id ? "active" : ""}" data-eo-preset="${p.id}" title="${p.desc}">${p.label}</button>
      `).join("")}
    </div>
    <div class="eo-subbar-meta">
      <span class="eo-watch-count-badge" title="Variables starred for the top Watch section of the Variable Rail">★ Watch: ${watchCount}</span>
    </div>
  `;
  bar.querySelectorAll("[data-eo-preset]").forEach((btn) => {
    btn.addEventListener("click", () => applyPreset(btn.dataset.eoPreset));
  });
}

function toggleWatchItem(rawOrPrefixedId, clickEvent = null) {
  const id = normalizeWatchId(rawOrPrefixedId);
  if (!id) return;
  if (!Array.isArray(studio.watchOrder)) studio.watchOrder = [];
  const wIdx = studio.watchOrder.indexOf(id);
  if (wIdx >= 0) {
    const affected = getAffectedWorkbenchRefs({ type: "remove", varId: id });
    const doRemove = () => {
      studio.watchOrder = studio.watchOrder.filter((x) => x !== id);
      const sIdx = studio.selectedKpis.indexOf(id);
      if (sIdx >= 0) studio.selectedKpis.splice(sIdx, 1);
      const rawId = id.startsWith("eo:") ? id.slice(3) : id;
      studio.watchChips = studio.watchChips.filter((w) => w !== rawId);
      applyAffectedRemovals(affected);
      markConfigDirty();
      persistDraft();
      renderSubbar();
      renderSwapColumns();
      if (studio.launched) renderVarRail();
      if (studio.entityDialog) renderEntityDialogBody();
      if (studio.launched && !studio.open) refreshLaunchedWorkbench();
    };
    if (affected.plots.length || affected.axes.length) {
      openImpactPopover({ affected, anchorEvent: clickEvent, onConfirm: doRemove });
    } else {
      doRemove();
    }
    return;
  }
  studio.watchOrder.push(id);
  if (!studio.selectedKpis.includes(id)) studio.selectedKpis.push(id);
  if (id.startsWith("eo:")) {
    const rawId = id.slice(3);
    if (!studio.watchChips.includes(rawId)) studio.watchChips.push(rawId);
  }
  markConfigDirty();
  persistDraft();
  renderSubbar();
  renderSwapColumns();
  if (studio.launched) renderVarRail();
  if (studio.entityDialog) renderEntityDialogBody();
}
const toggleKpiSelection = toggleWatchItem;

function renderVarRowHtml(v, side, compatMap) {
  const isOut = side === "left" && studio.selectedOut === v.id;
  const isIn = side === "right" && studio.selectedIn === v.id;
  const compat = compatMap ? compatMap.get(v.id) : null;
  const kpiId = "eo:" + v.id;
  const isStarred = studio.selectedKpis.includes(kpiId);
  let cls = "eo-var-row";
  let badgeHtml = "";
  let reasonHtml = "";
  if (isOut) cls += " selected-out";
  if (isIn) cls += " selected-in";
  if (compat) {
    cls += ` cand-${compat.bucket}`;
    const lbl = compat.bucket === "active"
      ? `Active · logκ ${formatLogK(compat.log10_kappa)}`
      : compat.bucket === "weak"
      ? `Weak · logκ ${formatLogK(compat.log10_kappa)}`
      : compat.bucket === "singular"
      ? "Singular"
      : "Invalid";
    badgeHtml = `<span class="eo-cand-badge ${compat.bucket}">${lbl}</span>`;
    if (compat.reason && (compat.bucket === "singular" || compat.bucket === "unpaired")) {
      reasonHtml = `<div class="eo-var-reason">${compat.reason}</div>`;
    } else if (compat.reason && compat.bucket === "weak") {
      reasonHtml = `<div class="eo-var-meta" style="color:#b45309;">${compat.reason}</div>`;
    }
  }
  const unitTag = varUnitTag(v) || v.owner || "plant";
  const valStr = UnitRegistry.formatValue(v.id, v.value, v.unit);
  const refs = getWorkbenchVarRefs(v.id);
  const inUseHtml = refs.length
    ? `<span class="eo-inuse-badges" title="In use on workbench: ${refs.join(", ")}">${refs.map((r) => `<span class="eo-inuse-badge">${r}</span>`).join("")}</span>`
    : "";
  return `
    <div class="${cls}" role="button" tabindex="0" data-side="${side}" data-var-id="${v.id}">
      <div class="eo-var-row-main">
        <div class="eo-var-row-top">
          <span class="eo-var-id" title="${v.id}">${v.id}</span>
          <span class="eo-var-val">${valStr}</span>
        </div>
        <div class="eo-var-meta">
          <span class="flex items-center gap-1 min-w-0">${unitTag} · ${varSection(v).toUpperCase()}${inUseHtml}</span>
          ${badgeHtml}
        </div>
        ${reasonHtml}
      </div>
      <button type="button" class="eo-kpi-star-btn ${isStarred ? "starred" : ""}" data-kpi-star="${kpiId}" aria-pressed="${isStarred}" title="${isStarred ? "Remove from" : "Add to"} Watch rail">${isStarred ? "★" : "☆"}</button>
    </div>
  `;
}

// Collapsible grouping helper shared by both Specified (left) and Calculated (right) columns (Issue 3)
function groupVariablesForColumn(vars) {
  const stageFamilies = {
    T: { key: "t402_stage_T", label: "T-402 Stage Temperatures · T", order: 20, items: [] },
    x_meoh: { key: "t402_stage_x", label: "T-402 Stage Compositions · x_meoh", order: 21, items: [] },
    L: { key: "t402_stage_L", label: "T-402 Liquid Flows · L", order: 22, items: [] },
    V: { key: "t402_stage_V", label: "T-402 Vapor Flows · V", order: 23, items: [] },
  };
  const streamGroups = new Map();
  const unitGroups = new Map();

  for (const v of vars) {
    const id = String(v.id || "");
    const sm = id.match(/^t402\.stage(\d+)\.(T|x_meoh|L|V)$/);
    if (sm) {
      const fam = stageFamilies[sm[2]];
      if (fam) {
        fam.items.push({ v, stageNum: Number(sm[1]) });
        continue;
      }
    }
    const st = id.match(/^s(\d+)\./);
    if (st) {
      const num = Number(st[1]);
      const sid = `S-${String(num).padStart(2, "0")}`;
      if (!streamGroups.has(sid)) {
        streamGroups.set(sid, { key: `stream_${sid}`, label: `Stream ${sid}`, order: 10 + num * 0.01, items: [] });
      }
      streamGroups.get(sid).items.push(v);
      continue;
    }
    const uTag = varUnitTag(v) || v.owner || "Plant";
    if (!unitGroups.has(uTag)) {
      unitGroups.set(uTag, { key: `unit_${uTag}`, label: `${uTag} Variables`, order: 5, items: [] });
    }
    unitGroups.get(uTag).items.push(v);
  }

  const out = [];
  for (const g of unitGroups.values()) out.push(g);
  for (const g of streamGroups.values()) out.push(g);
  for (const fam of Object.values(stageFamilies)) {
    if (fam.items.length) {
      fam.items.sort((a, b) => a.stageNum - b.stageNum);
      out.push({ key: fam.key, label: fam.label, order: fam.order, items: fam.items.map((x) => x.v) });
    }
  }
  out.sort((a, b) => a.order - b.order || a.label.localeCompare(b.label));
  return out;
}

function renderGroupedVarListHtml(groups, side, compatMap, searchActive) {
  return groups.map((g) => {
    const stateKey = `${side}:${g.key}`;
    const defaultOpen = g.items.length <= 12;
    const isOpen = searchActive ? true : (studio.openGroups.has(stateKey) ? true : (studio.openGroups.has(`closed:${stateKey}`) ? false : defaultOpen));
    return `
      <details class="eo-var-group" data-group-key="${stateKey}" ${isOpen ? "open" : ""}>
        <summary class="eo-var-group-hdr eo-var-group-summary">
          <span>${g.label}</span>
          <span class="eo-var-group-count mono">${g.items.length}</span>
        </summary>
        <div class="eo-var-group-body">
          ${g.items.map((v) => renderVarRowHtml(v, side, compatMap)).join("")}
        </div>
      </details>
    `;
  }).join("");
}

function renderSwapColumns() {
  const leftEl = document.getElementById("eo-left-main") || document.getElementById("eo-left-col");
  const rightEl = document.getElementById("eo-right-main") || document.getElementById("eo-right-col");
  if (!leftEl || !rightEl) return;

  const pinnedAll = studio.allVars.filter((v) => v.pinned);
  const freeAll = studio.allVars.filter((v) => !v.pinned);

  const filterList = (list, q, sideKey) => {
    const ql = q.trim().toLowerCase();
    const ef = studio.pfdEntityFilter;
    const applyEntity = ef && (ef.side === "both" || ef.side === sideKey);
    return list.filter((v) => {
      if (applyEntity && !varMatchesEntity(v, ef)) return false;
      if (ql && !v.id.toLowerCase().includes(ql) && !String(v.owner || "").toLowerCase().includes(ql)) return false;
      return true;
    });
  };

  const sortCompat = (arr, cmap) => {
    if (!cmap) return arr;
    const rank = { active: 0, weak: 1, singular: 2, unpaired: 3 };
    return [...arr].sort((a, b) => {
      const ca = cmap.get(a.id);
      const cb = cmap.get(b.id);
      const ra = ca ? (rank[ca.bucket] ?? 4) : 5;
      const rb = cb ? (rank[cb.bucket] ?? 4) : 5;
      if (ra !== rb) return ra - rb;
      return (ca?.log10_kappa ?? 99) - (cb?.log10_kappa ?? 99);
    });
  };

  const splitSelectable = (list, cmap, keepId) => {
    if (!cmap) return { visible: list, hidden: [] };
    const visible = [];
    const hidden = [];
    for (const v of list) {
      const c = cmap.get(v.id);
      const isSelectable = !!(c && (c.bucket === "active" || c.bucket === "weak"));
      if (isSelectable || v.id === keepId) visible.push(v);
      else hidden.push(v);
    }
    return { visible, hidden };
  };

  // Left Column (Specified) — NO 120-row truncation, collapsible grouped lists
  const pinnedFiltered = filterList(pinnedAll, studio.leftFilter, "left");
  const leftSplit = splitSelectable(pinnedFiltered, studio.leftCompat, studio.selectedOut);
  const leftSource = studio.showHiddenLeft ? pinnedFiltered : leftSplit.visible;
  const leftSorted = sortCompat(leftSource, studio.leftCompat);
  const leftGroups = groupVariablesForColumn(leftSorted);
  const leftSearchActive = studio.leftFilter.trim().length > 0;

  const efLeft = studio.pfdEntityFilter && (studio.pfdEntityFilter.side === "both" || studio.pfdEntityFilter.side === "left")
    ? `<span class="eo-pfd-filter-chip">${studio.pfdEntityFilter.id}<button type="button" data-clear-entity="1" aria-label="Clear filter">×</button></span>`
    : "";
  const leftBanner = studio.selectedIn
    ? `<div class="eo-filter-banner"><span>${studio.probingLeft ? "Probing" : "Valid swap pairs for"} <strong>${studio.selectedIn}</strong></span><button type="button" class="eo-st-btn eo-st-btn-sm" id="eo-clear-in">Clear</button></div>`
    : "";
  const leftHiddenBtn = leftSplit.hidden.length > 0
    ? `<button type="button" class="eo-hidden-toggle-btn" id="eo-toggle-hidden-left">${studio.showHiddenLeft ? `Hide ${leftSplit.hidden.length} singular/invalid` : `Show ${leftSplit.hidden.length} hidden singular/invalid`}</button>`
    : "";

  leftEl.innerHTML = `
    <div class="eo-col-head">
      <div class="eo-col-title-row">
        <span class="eo-col-title">Specified</span>
        <span class="flex items-center gap-1">${efLeft}<span class="eo-col-count out">${pinnedFiltered.length}</span></span>
      </div>
      ${leftBanner}
      <div class="eo-col-controls">
        <input type="search" class="eo-search-input" id="eo-left-search" placeholder="Search specified vars…" value="${studio.leftFilter}" aria-label="Search specified variables" />
      </div>
    </div>
    <div class="eo-var-list" id="eo-left-list">
      ${leftGroups.length ? renderGroupedVarListHtml(leftGroups, "left", studio.leftCompat, leftSearchActive) : `<div class="p-3 text-xs text-slate-500">${studio.leftCompat && !studio.probingLeft ? "No active/weak specified pairs for this variable." : studio.pfdEntityFilter && (studio.pfdEntityFilter.side === "both" || studio.pfdEntityFilter.side === "left") ? `No direct specified variables on ${studio.pfdEntityFilter.id}. Click a connected stream or clear the filter chip.` : "No specified variables match filter."}</div>`}
      ${leftHiddenBtn}
    </div>
  `;

  // Right Column (Calculated) — NO 120-row truncation, collapsible grouped lists
  const freeFiltered = filterList(freeAll, studio.rightFilter, "right");
  const rightSplit = splitSelectable(freeFiltered, studio.rightCompat, studio.selectedIn);
  const rightSource = studio.showHiddenRight ? freeFiltered : rightSplit.visible;
  const rightSorted = sortCompat(rightSource, studio.rightCompat);
  const rightGroups = groupVariablesForColumn(rightSorted);
  const rightSearchActive = studio.rightFilter.trim().length > 0;

  const efRight = studio.pfdEntityFilter && (studio.pfdEntityFilter.side === "both" || studio.pfdEntityFilter.side === "right")
    ? `<span class="eo-pfd-filter-chip">${studio.pfdEntityFilter.id}<button type="button" data-clear-entity="1" aria-label="Clear filter">×</button></span>`
    : "";
  const rightBanner = studio.selectedOut
    ? `<div class="eo-filter-banner out"><span>${studio.probingRight ? "Probing" : "Valid swap pairs for"} <strong>${studio.selectedOut}</strong></span><button type="button" class="eo-st-btn eo-st-btn-sm" id="eo-clear-out">Clear</button></div>`
    : "";
  const rightHiddenBtn = rightSplit.hidden.length > 0
    ? `<button type="button" class="eo-hidden-toggle-btn" id="eo-toggle-hidden-right">${studio.showHiddenRight ? `Hide ${rightSplit.hidden.length} singular/invalid` : `Show ${rightSplit.hidden.length} hidden singular/invalid`}</button>`
    : "";

  rightEl.innerHTML = `
    <div class="eo-col-head">
      <div class="eo-col-title-row">
        <span class="eo-col-title">Calculated</span>
        <span class="flex items-center gap-1">${efRight}<span class="eo-col-count in">${freeFiltered.length}</span></span>
      </div>
      ${rightBanner}
      <div class="eo-col-controls">
        <input type="search" class="eo-search-input" id="eo-right-search" placeholder="Search calculated vars (e.g. s43, t402)…" value="${studio.rightFilter}" aria-label="Search calculated variables" />
      </div>
    </div>
    <div class="eo-var-list" id="eo-right-list">
      ${rightGroups.length ? renderGroupedVarListHtml(rightGroups, "right", studio.rightCompat, rightSearchActive) : `<div class="p-3 text-xs text-slate-500">${studio.rightCompat && !studio.probingRight ? "No active/weak calculated pairs for this variable." : studio.pfdEntityFilter && (studio.pfdEntityFilter.side === "both" || studio.pfdEntityFilter.side === "right") ? `No direct calculated variables on ${studio.pfdEntityFilter.id}. Click a connected stream or clear the filter chip.` : "No calculated variables match filter."}</div>`}
      ${rightHiddenBtn}
    </div>
  `;

  // Persist collapsible group toggle state
  [leftEl, rightEl].forEach((col) => {
    col.querySelectorAll("details.eo-var-group[data-group-key]").forEach((det) => {
      det.addEventListener("toggle", () => {
        const k = det.dataset.groupKey;
        if (det.open) {
          studio.openGroups.add(k);
          studio.openGroups.delete(`closed:${k}`);
        } else {
          studio.openGroups.delete(k);
          studio.openGroups.add(`closed:${k}`);
        }
      });
    });
  });

  // Wire controls
  const lSearch = leftEl.querySelector("#eo-left-search");
  lSearch?.addEventListener("input", () => {
    studio.leftFilter = lSearch.value;
    const pos = lSearch.selectionStart;
    renderSwapColumns();
    const next = document.getElementById("eo-left-search");
    if (next) { next.focus(); next.setSelectionRange(pos, pos); }
  });
  const rSearch = rightEl.querySelector("#eo-right-search");
  rSearch?.addEventListener("input", () => {
    studio.rightFilter = rSearch.value;
    const pos = rSearch.selectionStart;
    renderSwapColumns();
    const next = document.getElementById("eo-right-search");
    if (next) { next.focus(); next.setSelectionRange(pos, pos); }
    if (studio.selectedOut) {
      clearTimeout(leftProbeTimer);
      leftProbeTimer = setTimeout(() => {
        const cur = studio.selectedOut;
        if (cur) { studio.selectedOut = null; selectLeftVar(cur); }
      }, 220);
    }
  });
  leftEl.querySelector("#eo-clear-in")?.addEventListener("click", () => {
    studio.selectedIn = null;
    studio.leftCompat = null;
    studio.showHiddenLeft = false;
    syncPfdAutoCollapse();
    renderSwapColumns();
    renderDocksAndStatus();
    renderPfdHighlights();
  });
  rightEl.querySelector("#eo-clear-out")?.addEventListener("click", () => {
    studio.selectedOut = null;
    studio.rightCompat = null;
    studio.showHiddenRight = false;
    syncPfdAutoCollapse();
    renderSwapColumns();
    renderDocksAndStatus();
    renderPfdHighlights();
  });
  [leftEl, rightEl].forEach((col) => {
    col.querySelectorAll("[data-clear-entity]").forEach((btn) => {
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        studio.pfdEntityFilter = null;
        renderSwapColumns();
        renderPfdHighlights();
      });
    });
  });
  leftEl.querySelector("#eo-toggle-hidden-left")?.addEventListener("click", () => {
    studio.showHiddenLeft = !studio.showHiddenLeft;
    renderSwapColumns();
  });
  rightEl.querySelector("#eo-toggle-hidden-right")?.addEventListener("click", () => {
    studio.showHiddenRight = !studio.showHiddenRight;
    renderSwapColumns();
  });

  // Inline KPI star toggles
  [leftEl, rightEl].forEach((col) => {
    col.querySelectorAll("[data-kpi-star]").forEach((starBtn) => {
      starBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        toggleKpiSelection(starBtn.dataset.kpiStar, e);
      });
    });
  });

  // Row click & lightweight PFD hover highlight ONLY (no floating hover pop-ups)
  leftEl.querySelectorAll(".eo-var-row").forEach((btn) => {
    btn.addEventListener("click", (e) => {
      if (e.target.closest("[data-kpi-star]")) return;
      selectLeftVar(btn.dataset.varId, e);
    });
    btn.addEventListener("keydown", (e) => {
      if (e.target.closest("[data-kpi-star]")) return;
      if (e.key === "Enter" || e.key === " ") { e.preventDefault(); selectLeftVar(btn.dataset.varId, e); }
    });
    btn.addEventListener("mouseenter", () => { studio.hoverVarId = btn.dataset.varId; renderPfdHighlights(); });
    btn.addEventListener("mouseleave", () => { studio.hoverVarId = null; renderPfdHighlights(); });
  });
  rightEl.querySelectorAll(".eo-var-row").forEach((btn) => {
    btn.addEventListener("click", (e) => {
      if (e.target.closest("[data-kpi-star]")) return;
      selectRightVar(btn.dataset.varId, e);
    });
    btn.addEventListener("keydown", (e) => {
      if (e.target.closest("[data-kpi-star]")) return;
      if (e.key === "Enter" || e.key === " ") { e.preventDefault(); selectRightVar(btn.dataset.varId, e); }
    });
    btn.addEventListener("mouseenter", () => { studio.hoverVarId = btn.dataset.varId; renderPfdHighlights(); });
    btn.addEventListener("mouseleave", () => { studio.hoverVarId = null; renderPfdHighlights(); });
  });
}

function renderPfdHighlights() {
  const stage = document.getElementById("eo-studio-pfd-stage");
  const markers = document.getElementById("eo-studio-pfd-markers");
  if (!stage || !markers) return;
  const svgs = Array.from(stage.querySelectorAll("svg"));
  if (!svgs.length) return;

  svgs.forEach((svg) => {
    svg.querySelectorAll(".eo-pfd-out, .eo-pfd-in, .eo-pfd-both, .eo-pfd-hover, .selected, .highlighted, .hover-muted, .w12-unit-active, .w12-unit-secondary").forEach((el) => {
      el.classList.remove("eo-pfd-out", "eo-pfd-in", "eo-pfd-both", "eo-pfd-hover", "selected", "highlighted", "hover-muted", "w12-unit-active", "w12-unit-secondary");
    });
  });
  markers.innerHTML = "";

  const stageRect = stage.getBoundingClientRect();
  if (stageRect.width < 10) return;

  const markVar = (varId, roleClass, labelPrefix) => {
    if (!varId) return null;
    const v = getVarMeta(varId);
    const secKey = varSection(v);
    const unitTag = varUnitTag(v);
    const sid = varStreamId(v);
    const card = stage.querySelector(`.eo-pfd-sec-card[data-pfd-sec="${secKey}"]`);
    const targetSvg = card ? card.querySelector("svg") : svgs[0];
    if (!targetSvg) return null;
    let targetEl = null;

    if (unitTag) {
      const uEl = targetSvg.querySelector(`.pfd-unit[data-unit="${unitTag}"]`);
      if (uEl) {
        if (roleClass === "eo-pfd-in" && uEl.classList.contains("eo-pfd-out")) {
          uEl.classList.remove("eo-pfd-out");
          uEl.classList.add("eo-pfd-both");
        } else {
          uEl.classList.add(roleClass);
        }
        targetEl = uEl;
      }
    }
    if (sid) {
      const pEl = targetSvg.querySelector(`.pfd-pipe[data-sid="${sid}"]`);
      if (pEl) {
        pEl.classList.add(roleClass);
        if (!targetEl) targetEl = pEl;
      }
    }

    if (targetEl && labelPrefix && (!card || !card.classList.contains("collapsed"))) {
      const r = targetEl.getBoundingClientRect();
      if (r.width > 0 || r.height > 0) {
        const cx = (r.left + r.right) / 2 - stageRect.left;
        const top = r.top - stageRect.top;
        const pill = document.createElement("div");
        pill.className = `eo-pfd-marker ${roleClass === "eo-pfd-out" ? "out" : "in"}`;
        pill.textContent = `${labelPrefix}: ${UnitRegistry.shortVarLabel(varId)}`;
        pill.style.left = `${Math.max(46, Math.min(stageRect.width - 46, cx)).toFixed(1)}px`;
        const offsetY = roleClass === "eo-pfd-in" ? 22 : 4;
        pill.style.top = `${Math.max(18, top - offsetY).toFixed(1)}px`;
        markers.appendChild(pill);
      }
    }
    return targetEl;
  };

  if (studio.pfdEntityFilter) {
    const ef = studio.pfdEntityFilter;
    const card = ef.sec ? stage.querySelector(`.eo-pfd-sec-card[data-pfd-sec="${ef.sec}"]`) : null;
    const targetSvg = card ? card.querySelector("svg") : null;
    const searchRoots = targetSvg ? [targetSvg] : svgs;
    for (const root of searchRoots) {
      if (ef.kind === "unit") {
        const uEl = root.querySelector(`.pfd-unit[data-unit="${ef.id}"]`);
        if (uEl) uEl.classList.add("eo-pfd-hover");
      } else if (ef.kind === "stream") {
        const pEl = root.querySelector(`.pfd-pipe[data-sid="${ef.id}"]`);
        if (pEl) pEl.classList.add("eo-pfd-hover");
      }
    }
  }
  if (studio.hoverVarId) markVar(studio.hoverVarId, "eo-pfd-hover", "");
  if (studio.selectedOut) markVar(studio.selectedOut, "eo-pfd-out", "OUT");
  if (studio.selectedIn) markVar(studio.selectedIn, "eo-pfd-in", "IN");
}

function renderDocksAndStatus() {
  const errBar = document.getElementById("eo-studio-error-bar");
  const logStrip = document.getElementById("eo-swap-log-strip");
  const hSplit = document.getElementById("eo-swap-log-hsplit");

  const outMeta = studio.selectedOut ? getVarMeta(studio.selectedOut) : null;
  const inMeta = studio.selectedIn ? getVarMeta(studio.selectedIn) : null;

  const pairCompat = (outMeta && inMeta)
    ? ((studio.leftCompat && studio.leftCompat.get(outMeta.id)) || (studio.rightCompat && studio.rightCompat.get(inMeta.id)) || null)
    : null;
  const isSingular = !!(pairCompat && (pairCompat.bucket === "singular" || pairCompat.bucket === "unpaired"));

  if (errBar) {
    const errMsg = studio.swapError
      ? studio.swapError
      : isSingular
      ? `Invalid / Singular Pair: ${pairCompat.reason || "Structural singularity detected (det J = 0). Pick an Active or Weak pair."}`
      : "";
    if (errMsg) {
      errBar.classList.remove("hidden");
      errBar.innerHTML = `<span class="min-w-0 truncate" title="${errMsg.replace(/"/g, "&quot;")}">${errMsg}</span><button type="button" class="eo-st-btn eo-st-btn-sm" id="eo-err-dismiss" aria-label="Dismiss error">×</button>`;
      errBar.querySelector("#eo-err-dismiss")?.addEventListener("click", () => {
        studio.swapError = "";
        errBar.classList.add("hidden");
      });
    } else {
      errBar.classList.add("hidden");
      errBar.innerHTML = "";
    }
  }

  // Issue 4: Scrollable Swap History Log (hidden when empty to consume zero height)
  if (logStrip) {
    if (!studio.swapLog.length) {
      logStrip.classList.add("hidden");
      logStrip.innerHTML = "";
      hSplit?.classList.add("hidden");
    } else {
      logStrip.classList.remove("hidden");
      hSplit?.classList.remove("hidden");
      const pending = studio.pendingChainUndo;
      let warnHtml = "";
      if (pending) {
        const target = studio.swapLog[pending.index];
        const depLabels = pending.dependentIndices
          .map((di) => studio.swapLog[di])
          .filter(Boolean)
          .map((s) => `${s.unpin_var_id} ↔ ${s.pin_var_id}`)
          .join(", ");
        warnHtml = `
          <div class="eo-swap-chain-warn" role="alert">
            <span>Removing <b>${target?.unpin_var_id} ↔ ${target?.pin_var_id}</b> also affects <b>${depLabels}</b> (${pending.sharedVars.join(", ")} reused). Undo chain?</span>
            <span class="flex items-center gap-1 shrink-0">
              <button type="button" class="eo-st-btn eo-st-btn-sm eo-st-btn-danger" id="eo-chain-undo-confirm">Undo chain</button>
              <button type="button" class="eo-st-btn eo-st-btn-sm" id="eo-chain-undo-cancel">Cancel</button>
            </span>
          </div>
        `;
      }
      logStrip.innerHTML = `
        <div class="eo-swap-log-hdr">
          <span class="font-bold">Applied Changes (${studio.swapLog.length})</span>
          <span class="flex items-center gap-1">
            <button type="button" class="eo-st-btn eo-st-btn-sm" id="eo-log-undo-last">Undo Last</button>
            <button type="button" class="eo-st-btn eo-st-btn-sm" id="eo-log-revert-base">Revert to Base</button>
          </span>
        </div>
        ${warnHtml}
        <div class="eo-swap-log-list">
          ${studio.swapLog.map((s, idx) => `
            <div class="eo-swap-log-item${pending && (idx === pending.index || pending.dependentIndices.includes(idx)) ? " is-dep" : ""}">
              <span class="eo-swap-log-idx mono">${idx + 1}.</span>
              <span class="eo-swap-log-pair mono" title="${s.unpin_var_id} released, ${s.pin_var_id} specified">${s.unpin_var_id} ↔ ${s.pin_var_id}</span>
              ${Number.isFinite(s.log10_kappa) ? `<span class="eo-kappa-badge ${kappaClass(s.log10_kappa)}">logκ ${formatLogK(s.log10_kappa)}</span>` : ""}
              <button type="button" class="eo-swap-log-rm" data-rm-swap="${idx}" title="Remove this swap" aria-label="Remove swap ${idx + 1}">×</button>
            </div>
          `).join("")}
        </div>
      `;
      logStrip.querySelector("#eo-log-undo-last")?.addEventListener("click", () => removeSwapAt(studio.swapLog.length - 1));
      logStrip.querySelector("#eo-log-revert-base")?.addEventListener("click", () => resetKernelToBase());
      logStrip.querySelectorAll("[data-rm-swap]").forEach((btn) => {
        btn.addEventListener("click", () => removeSwapAt(Number(btn.dataset.rmSwap)));
      });
      logStrip.querySelector("#eo-chain-undo-confirm")?.addEventListener("click", () => {
        if (studio.pendingChainUndo) removeSwapAt(studio.pendingChainUndo.index, { forceChain: true });
      });
      logStrip.querySelector("#eo-chain-undo-cancel")?.addEventListener("click", () => {
        studio.pendingChainUndo = null;
        renderDocksAndStatus();
      });
    }
    requestAnimationFrame(fitStudioPfdToViewport);
  }
}

// =========================================================================
// Step 2: Select the 10 KPIs
// =========================================================================
function metricDefById(id) {
  return PLANT_METRICS.find((k) => k.id === id) || (
    String(id).startsWith("eo:") ? {
      id,
      varId: id.slice(3),
      label: `${id.slice(3)} (EO)`,
      short: UnitRegistry.shortVarLabel(id.slice(3)),
      unitId: varUnitTag(getVarMeta(id.slice(3))) || "R-403",
      kind: "eo",
    } : null
  );
}
const kpiDefById = metricDefById;

function renderStep2() {
  renderSubbar();
}

// =========================================================================
// Step 3: Plot Template, Case (1-20) Starter, Axes & EO Variable Roles
// =========================================================================
function importCaseIntoConfig(caseId) {
  const c = CASES_V4.find((x) => x.id === caseId);
  if (!c) return;
  studio.importedCaseId = c.id;
  studio.scenarioName = `${c.id} Custom`;
  studio.templateTier = c.tier;
  studio.xAxis = c.x ? { ...c.x } : { ...STANDARD_AXES[0] };
  studio.yAxis = c.y ? { ...c.y } : null;
  studio.sliceAxis = c.slice ? { ...c.slice } : null;
  if (c.colAxis) studio.colAxis = { ...c.colAxis, stops: [...c.colAxis.stops] };
  if (c.rowAxis) studio.rowAxis = { ...c.rowAxis, stops: [...c.rowAxis.stops] };
  if (Array.isArray(c.defaultPins) && c.defaultPins.length) {
    studio.plotOutputs = [...c.defaultPins];
    while (studio.plotOutputs.length < 4) studio.plotOutputs.push("margin");
  }
  persistDraft();
  showToast(`Imported sweep axes & template from ${c.id} (Case chrome stays hidden on launch)`);
  renderStep3();
}

function renderAxisEditor(role, axisObj, { enabled = true } = {}) {
  const roleTagCls = role === "y" ? "role-y" : role === "slice" ? "role-slice" : "";
  const title = role === "x" ? "X Axis (Sweep)" : role === "y" ? "Y Axis (Contour)" : "Slice Axis (Var 3)";
  const curKey = axisObj ? axisObj.key : "";
  const opts = STANDARD_AXES.map((a) => `<option value="${a.key}" ${a.key === curKey ? "selected" : ""}>${a.label} (${a.key})</option>`).join("");
  const eoOpt = axisObj && axisObj.isEo ? `<option value="${axisObj.key}" selected>EO: ${axisObj.key}</option>` : "";
  return `
    <div class="eo-axis-zone" data-drop-role="${role}">
      <div class="eo-axis-zone-head">
        <span class="flex items-center gap-1.5"><span class="eo-role-tag ${roleTagCls}">${role.toUpperCase()}</span>${title}</span>
        <span class="text-[9.5px] text-slate-500">${enabled ? "Drop EO chip here" : "Enable 2D/3D template"}</span>
      </div>
      <select class="eo-axis-select" data-axis-key="${role}" ${enabled ? "" : "disabled"}>
        ${eoOpt}
        ${opts}
      </select>
      ${enabled && axisObj ? `
        <div class="eo-range-row">
          <label class="eo-range-field">Min<input type="number" step="any" class="eo-num-input" data-axis-field="${role}:min" value="${axisObj.min}" /></label>
          <label class="eo-range-field">Max<input type="number" step="any" class="eo-num-input" data-axis-field="${role}:max" value="${axisObj.max}" /></label>
          <label class="eo-range-field">Base<input type="number" step="any" class="eo-num-input" data-axis-field="${role}:base" value="${axisObj.base}" /></label>
          <label class="eo-range-field">Step<input type="number" step="any" class="eo-num-input" data-axis-field="${role}:step" value="${axisObj.step}" /></label>
        </div>
      ` : ""}
    </div>
  `;
}

function renderStep3() {
  const wrap = document.getElementById("eo-step3-wrap");
  if (!wrap) return;
  const needY = studio.templateTier >= 2;
  const needSlice = studio.templateTier >= 3;

  wrap.innerHTML = `
    <div class="eo-card">
      <div class="eo-card-head">
        <div>
          <div class="eo-card-title">Scenario Starter &amp; Plot Template</div>
          <div class="eo-card-sub">Optionally import axes, ranges, and layout from any of the 20 teaching cases into your custom setup.</div>
        </div>
        <div class="flex items-center gap-2 flex-wrap">
          <label class="text-[11px] font-semibold flex items-center gap-1.5">
            Load from Case (1–20):
            <select class="eo-case-select" id="eo-case-importer">
              <option value="">Choose a starter case…</option>
              ${CASES_V4.map((c, idx) => `<option value="${c.id}" ${studio.importedCaseId === c.id ? "selected" : ""}>${idx + 1}/20 · ${c.id} · ${c.short.replace(/^S\d-\d+\s*·\s*/, "")}</option>`).join("")}
            </select>
          </label>
        </div>
      </div>
      <div class="eo-template-grid">
        ${PLOT_TEMPLATES.map((t) => `
          <button type="button" class="eo-tpl-card ${studio.templateTier === t.tier ? "active" : ""}" data-tpl-tier="${t.tier}">
            <span class="eo-tpl-title">${t.label}</span>
            <span class="eo-tpl-desc">${t.desc}</span>
          </button>
        `).join("")}
      </div>
    </div>

    <div class="eo-card">
      <div class="eo-card-head">
        <div>
          <div class="eo-card-title">Axis &amp; Response Assignments</div>
          <div class="eo-card-sub">Click any EO variable chip below to open the role menu (Plot (Z) | X | Y | Slice | Pin | Remove), or drag chips onto a drop zone.</div>
        </div>
      </div>
      <div class="eo-axes-grid">
        ${renderAxisEditor("x", studio.xAxis, { enabled: true })}
        ${renderAxisEditor("y", studio.yAxis || STANDARD_AXES[1], { enabled: needY })}
        ${renderAxisEditor("slice", studio.sliceAxis || STANDARD_AXES[8], { enabled: needSlice })}
        <div class="eo-axis-zone" data-drop-role="plot">
          <div class="eo-axis-zone-head">
            <span class="flex items-center gap-1.5"><span class="eo-role-tag role-plot">Plot (Z)</span>Response / Plot Slots</span>
            <span class="text-[9.5px] text-slate-500">Drop EO chip here (0 DOF change)</span>
          </div>
          <div class="grid grid-cols-2 gap-1.5">
            ${[0, 1, 2, 3].map((slot) => `
              <select class="eo-axis-select" data-plot-slot="${slot}" aria-label="Plot slot ${slot + 1}">
                ${PLANT_METRICS.map((k) => `<option value="${k.id}" ${studio.plotOutputs[slot] === k.id ? "selected" : ""}>P${slot + 1}: ${k.short}</option>`).join("")}
              </select>
            `).join("")}
          </div>
        </div>
      </div>
    </div>

    <div class="eo-card">
      <div class="eo-card-head">
        <div>
          <div class="eo-card-title">EO Strip Chips &amp; Role Assignment (R4-4)</div>
          <div class="eo-card-sub">Every EO variable can take Plot (Z) immediately with zero DOF change. Assigning a free variable to X, Y, or Slice triggers a verified spec-swap prompt.</div>
        </div>
        <div class="flex items-center gap-2">
          <select class="eo-axis-select" id="eo-add-chip-select">
            <option value="">+ Add EO variable…</option>
            ${[...new Set(studio.allVars.map((v) => v.id))].map((id) => `<option value="${id}">${id}</option>`).join("")}
          </select>
        </div>
      </div>
      <div class="eo-strip-preview" id="eo-studio-chip-list">
        ${studio.watchChips.map((id) => {
          const role = studio.chipRoles[id] || "watch";
          const roleCls = role === "y" ? "role-y" : role === "slice" ? "role-slice" : role === "plot" ? "role-plot" : role === "pin" ? "role-pin" : "role-watch";
          return `
            <div class="eo-role-chip" draggable="true" data-role-chip="${id}" tabindex="0" role="button" aria-label="Assign role for ${id}">
              <span class="eo-role-tag ${roleCls}">${ROLE_LABELS[role] || "Watch"}</span>
              <span class="eo-role-chip-lbl">${UnitRegistry.shortVarLabel(id)}</span>
              <span class="text-[10px] text-slate-500 mono">${UnitRegistry.formatValue(id, getVarMeta(id).value, getVarMeta(id).unit)}</span>
            </div>
          `;
        }).join("")}
        ${!studio.watchChips.length ? `<span class="text-xs text-slate-500">No EO chips yet. Use the dropdown above to add one.</span>` : ""}
      </div>
    </div>
  `;

  wrap.querySelector("#eo-case-importer")?.addEventListener("change", (e) => {
    if (e.target.value) importCaseIntoConfig(e.target.value);
  });
  wrap.querySelectorAll("[data-tpl-tier]").forEach((btn) => {
    btn.addEventListener("click", () => {
      studio.templateTier = Number(btn.dataset.tplTier);
      if (studio.templateTier >= 2 && !studio.yAxis) studio.yAxis = { ...STANDARD_AXES[1] };
      if (studio.templateTier >= 3 && !studio.sliceAxis) studio.sliceAxis = { ...STANDARD_AXES[8] };
      persistDraft();
      renderStep3();
    });
  });
  wrap.querySelectorAll("[data-axis-key]").forEach((sel) => {
    sel.addEventListener("change", () => {
      const role = sel.dataset.axisKey;
      const spec = STANDARD_AXES.find((a) => a.key === sel.value);
      if (!spec) return;
      if (role === "x") studio.xAxis = { ...spec };
      else if (role === "y") studio.yAxis = { ...spec };
      else if (role === "slice") studio.sliceAxis = { ...spec };
      persistDraft();
      renderStep3();
    });
  });
  wrap.querySelectorAll("[data-axis-field]").forEach((inp) => {
    inp.addEventListener("change", () => {
      const [role, field] = inp.dataset.axisField.split(":");
      const val = parseFloat(inp.value);
      if (!Number.isFinite(val)) return;
      const target = role === "x" ? studio.xAxis : role === "y" ? studio.yAxis : studio.sliceAxis;
      if (target) target[field] = val;
      persistDraft();
    });
  });
  wrap.querySelectorAll("[data-plot-slot]").forEach((sel) => {
    sel.addEventListener("change", () => {
      studio.plotOutputs[Number(sel.dataset.plotSlot)] = sel.value;
      persistDraft();
    });
  });
  wrap.querySelector("#eo-add-chip-select")?.addEventListener("change", (e) => {
    const id = e.target.value;
    if (!id) return;
    if (!studio.watchChips.includes(id)) {
      studio.watchChips.push(id);
      studio.chipRoles[id] = "watch";
    }
    e.target.value = "";
    persistDraft();
    renderStep3();
  });

  // Role menu click + HTML5 drag-and-drop on chips & zones
  wrap.querySelectorAll("[data-role-chip]").forEach((chip) => {
    const id = chip.dataset.roleChip;
    chip.addEventListener("click", () => openRoleMenu(id, chip));
    chip.addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === " ") { e.preventDefault(); openRoleMenu(id, chip); }
    });
    chip.addEventListener("dragstart", (e) => {
      e.dataTransfer.setData("text/x-eo-var", id);
      e.dataTransfer.effectAllowed = "copyMove";
    });
  });
  wrap.querySelectorAll("[data-drop-role]").forEach((zone) => {
    const role = zone.dataset.dropRole;
    zone.addEventListener("dragover", (e) => {
      e.preventDefault();
      zone.classList.add("eo-drop-active");
    });
    zone.addEventListener("dragleave", () => zone.classList.remove("eo-drop-active"));
    zone.addEventListener("drop", (e) => {
      e.preventDefault();
      zone.classList.remove("eo-drop-active");
      const varId = e.dataTransfer.getData("text/x-eo-var");
      if (varId) assignVariableRole(varId, role, zone);
    });
  });
}

// =========================================================================
// R4-4: Click-to-Assign Role Menu (Plot (Z) | X | Y | Slice | Pin | Remove)
// =========================================================================
function closeRoleMenu() {
  studio.roleMenu = { open: false, varId: null, swapCandidates: [], pendingRole: null, message: "" };
  const menu = document.getElementById("eo-role-menu");
  if (menu) menu.classList.add("hidden");
}

function positionMenuNear(menu, anchorEl) {
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  menu.classList.remove("hidden");
  const mw = menu.offsetWidth || 260;
  const mh = menu.offsetHeight || 160;
  if (!anchorEl) {
    menu.style.left = `${Math.max(12, Math.round((vw - mw) / 2))}px`;
    menu.style.top = `${Math.max(48, Math.round((vh - mh) / 2))}px`;
    return;
  }
  const r = anchorEl.getBoundingClientRect();
  const left = Math.max(8, Math.min(vw - mw - 8, r.left));
  const top = (r.bottom + 6 + mh < vh - 8) ? (r.bottom + 6) : Math.max(8, r.top - mh - 6);
  menu.style.left = `${Math.round(left)}px`;
  menu.style.top = `${Math.round(top)}px`;
}

function renderRoleMenuContent(anchorEl) {
  const menu = document.getElementById("eo-role-menu");
  if (!menu || !studio.roleMenu.open) return;
  const { varId, pendingRole, swapCandidates, message } = studio.roleMenu;
  const curRole = studio.chipRoles[varId] || "watch";
  const pinned = isPinnedNow(varId);

  menu.innerHTML = `
    <div class="eo-rm-head">
      <span class="eo-rm-title">${varId}</span>
      <button type="button" class="eo-st-btn eo-st-btn-sm" id="eo-rm-close">Close</button>
    </div>
    <div class="eo-rm-actions">
      <button type="button" class="eo-rm-btn ${curRole === "plot" ? "active" : ""}" data-rm-role="plot">Plot (Z)</button>
      <button type="button" class="eo-rm-btn ${curRole === "x" ? "active" : ""}" data-rm-role="x">X</button>
      <button type="button" class="eo-rm-btn ${curRole === "y" ? "active" : ""}" data-rm-role="y">Y</button>
      <button type="button" class="eo-rm-btn ${curRole === "slice" ? "active" : ""}" data-rm-role="slice">Slice</button>
      <button type="button" class="eo-rm-btn ${curRole === "pin" ? "active" : ""}" data-rm-role="pin">${pinned ? "Specified" : "Specify"}</button>
      <button type="button" class="eo-rm-btn" data-rm-role="remove">Remove</button>
    </div>
    <div class="eo-rm-note">
      ${message || (pinned ? "Specified variable — X, Y, Slice apply directly." : "Calculated variable — Plot (Z) needs 0 DOF change; X, Y, Slice require a paired spec swap.")}
    </div>
    ${pendingRole && swapCandidates.length ? `
      <div class="eo-rm-swap-list">
        ${swapCandidates.slice(0, 8).map((c) => {
          const cid = c.var_id || c.id;
          const sing = c.bucket === "singular";
          return `
            <button type="button" class="eo-rm-swap-item ${sing ? "singular" : ""}" data-rm-swap="${cid}" ${sing ? "disabled" : ""}>
              <span class="mono font-bold">${cid}</span>
              <span class="eo-cand-badge ${c.bucket}">${sing ? "singular" : `logκ ${formatLogK(c.log10_kappa)}`}</span>
            </button>
          `;
        }).join("")}
      </div>
    ` : ""}
  `;
  positionMenuNear(menu, anchorEl);

  menu.querySelector("#eo-rm-close")?.addEventListener("click", closeRoleMenu);
  menu.querySelectorAll("[data-rm-role]").forEach((btn) => {
    btn.addEventListener("click", () => assignVariableRole(varId, btn.dataset.rmRole, anchorEl));
  });
  menu.querySelectorAll("[data-rm-swap]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const unpinId = btn.dataset.rmSwap;
      const res = await applySwapToKernel(varId, unpinId);
      if (res.ok) {
        studio.chipRoles[varId] = pendingRole;
        bindEoAxisToStudio(pendingRole, varId);
        showToast(`Swapped ${varId} ↔ ${unpinId} and assigned to ${ROLE_LABELS[pendingRole]}`);
        closeRoleMenu();
        renderStudio();
        syncLiveEoStrip();
      } else {
        studio.roleMenu.message = res.error || "Swap failed";
        renderRoleMenuContent(anchorEl);
      }
    });
  });
}

function openRoleMenu(varId, anchorEl) {
  studio.roleMenu = { open: true, varId, swapCandidates: [], pendingRole: null, message: "" };
  renderRoleMenuContent(anchorEl);
}

function bindEoAxisToStudio(role, varId) {
  const m = getVarMeta(varId);
  const disp = UnitRegistry.toDisplay(varId, m.value, m.unit);
  const baseVal = Number.isFinite(disp) ? disp : 0;
  const span = Math.max(Math.abs(baseVal) * 0.15, 0.5);
  const nonNeg = /(\.z\.|\.F$|\.P$|^RR$|^DF$)/i.test(varId);
  const rawMin = nonNeg ? Math.max(0, baseVal - span) : (baseVal - span);
  const rawMax = Math.max(rawMin + 0.1, baseVal + span);
  const spec = {
    key: varId,
    label: UnitRegistry.shortVarLabel(varId),
    unit: UnitRegistry.uiUnit(varId, m.unit),
    min: Number(rawMin.toFixed(3)),
    max: Number(rawMax.toFixed(3)),
    base: Number(baseVal.toFixed(3)),
    step: Number(((rawMax - rawMin) / 40).toFixed(4)),
    isEo: true,
  };
  if (role === "x") studio.xAxis = spec;
  else if (role === "y") {
    studio.yAxis = spec;
    if (studio.templateTier < 2) studio.templateTier = 2;
  } else if (role === "slice") {
    studio.sliceAxis = spec;
    if (studio.templateTier < 3) studio.templateTier = 3;
  }
  persistDraft();
}

async function assignVariableRole(varId, role, anchorEl) {
  await ensureInit();
  if (role === "remove") {
    studio.watchChips = studio.watchChips.filter((id) => id !== varId);
    delete studio.chipRoles[varId];
    window.EOUnitTable?.removeWatchChip?.(varId);
    closeRoleMenu();
    persistDraft();
    renderStep3();
    syncLiveEoStrip();
    return;
  }

  if (role === "plot") {
    // Every EO variable takes Plot (Z) immediately with ZERO DOF change
    studio.chipRoles[varId] = "plot";
    if (!studio.watchChips.includes(varId)) studio.watchChips.push(varId);
    const eid = "eo:" + varId;
    if (!studio.selectedKpis.includes(eid) && studio.selectedKpis.length < 10) {
      // Optionally keep KPIs untouched; user can explicitly add in Step 2
    }
    showToast(`${UnitRegistry.shortVarLabel(varId)} assigned to Plot (Z) — 0 DOF change`);
    closeRoleMenu();
    persistDraft();
    renderStep3();
    syncLiveEoStrip();
    if (studio.launched && !studio.open) refreshLaunchedWorkbench();
    return;
  }

  if (role === "x" || role === "y" || role === "slice" || role === "pin") {
    if (isPinnedNow(varId)) {
      studio.chipRoles[varId] = role;
      if (role !== "pin") bindEoAxisToStudio(role, varId);
      showToast(`${UnitRegistry.shortVarLabel(varId)} assigned to ${ROLE_LABELS[role]} (already pinned)`);
      closeRoleMenu();
      renderStudio();
      syncLiveEoStrip();
      if (studio.launched && !studio.open) refreshLaunchedWorkbench();
      return;
    }
    // Dependent/free variable -> query Dulmage-Mendelsohn swap candidates
    studio.roleMenu = {
      open: true,
      varId,
      pendingRole: role,
      swapCandidates: [],
      message: `Querying valid spec swaps to free for ${ROLE_LABELS[role]} (${varId})…`,
    };
    renderRoleMenuContent(anchorEl);
    try {
      const rp = await client.requestPin(varId, []);
      const cands = (rp.candidates || []).filter((c) => c.bucket !== "unpaired");
      studio.roleMenu.swapCandidates = cands;
      studio.roleMenu.message = cands.some((c) => c.bucket !== "singular")
        ? `Pick a specified variable to release so ${UnitRegistry.shortVarLabel(varId)} becomes ${ROLE_LABELS[role]}:`
        : `No valid swap candidates found for ${varId} (cannot assign as ${ROLE_LABELS[role]} without making Jacobian singular).`;
    } catch (err) {
      studio.roleMenu.message = String(err.message || err);
    }
    renderRoleMenuContent(anchorEl);
  }
}

function syncLiveEoStrip() {
  // Mirror role badges into EOUnitTable watch chips if launched
  if (window.EOUnitTable && window.EOUnitTable.refreshStrips) {
    window.EOUnitTable.refreshStrips();
  }
}

// =========================================================================
// Save / Load Modal + JSON Export / Import
// =========================================================================
function openSaveModal() {
  studio.saveModalOpen = true;
  const modal = document.getElementById("eo-save-modal");
  if (!modal) return;
  modal.classList.remove("hidden");
  renderSaveModalBody();
}

function closeSaveModal() {
  studio.saveModalOpen = false;
  document.getElementById("eo-save-modal")?.classList.add("hidden");
}

function renderSaveModalBody() {
  const body = document.getElementById("eo-save-modal-body");
  if (!body) return;
  const saved = readSavedConfigs();
  const activeEntry = studio.activeConfigId ? saved.find((x) => x.id === studio.activeConfigId) : null;
  const activeBarHtml = activeEntry ? `
    <div class="eo-saved-item" style="background:#eff6ff;border-color:#93c5fd;">
      <div class="min-w-0">
        <div class="font-bold text-xs flex items-center gap-1.5 truncate">
          <span class="truncate">${activeEntry.name}</span>
          ${studio.configDirty ? `<span class="eo-dirty-badge">Modified</span>` : `<span class="text-[9.5px] font-semibold text-blue-700">Loaded</span>`}
        </div>
        <div class="mono text-[9.5px] text-slate-500">Live edits never auto-overwrite saved configs.</div>
      </div>
      <div class="flex items-center gap-1 shrink-0 flex-wrap">
        <button type="button" class="eo-st-btn eo-st-btn-sm eo-st-btn-primary" id="eo-save-update-active" ${studio.configDirty ? "" : "disabled"}>Update saved</button>
        <button type="button" class="eo-st-btn eo-st-btn-sm" id="eo-save-revert-active" ${studio.configDirty ? "" : "disabled"}>Revert</button>
      </div>
    </div>
  ` : "";

  body.innerHTML = `
    ${activeBarHtml}
    <div class="flex items-center gap-2">
      <input type="text" class="eo-search-input" id="eo-save-name-input" value="${studio.scenarioName}" placeholder="New configuration name…" aria-label="Configuration name" />
      <button type="button" class="eo-st-btn eo-st-btn-primary shrink-0" id="eo-save-confirm-btn">Save Current As…</button>
    </div>
    <div class="flex items-center justify-between gap-2 mt-1">
      <span class="text-[10.5px] font-bold text-slate-500 uppercase tracking-wide">Saved Configurations (${saved.length})</span>
      <div class="flex items-center gap-1">
        <button type="button" class="eo-st-btn eo-st-btn-sm" id="eo-export-all-json" ${saved.length ? "" : "disabled"}>Export All JSON</button>
        <label class="eo-st-btn eo-st-btn-sm cursor-pointer" for="eo-modal-import-json">Import JSON</label>
        <input type="file" id="eo-modal-import-json" accept=".json,application/json" class="hidden" />
      </div>
    </div>
    <div class="flex flex-col gap-1.5">
      ${saved.map((item, idx) => {
        const swap = item.specified?.swap || item.swap || null;
        const tier = item.axes?.tier ?? item.templateTier ?? 2;
        const xKey = item.axes?.x?.key || item.xAxis?.key || "—";
        const isRenaming = studio.renamingConfigId && studio.renamingConfigId === item.id;
        return `
          <div class="eo-saved-item">
            <div class="min-w-0 flex-1">
              ${isRenaming ? `
                <div class="flex items-center gap-1">
                  <input type="text" class="eo-search-input" id="eo-rename-input" value="${item.name}" aria-label="Rename configuration" />
                  <button type="button" class="eo-st-btn eo-st-btn-sm eo-st-btn-primary" data-rename-save="${idx}">Save</button>
                  <button type="button" class="eo-st-btn eo-st-btn-sm" data-rename-cancel="1">Cancel</button>
                </div>
              ` : `
                <div class="font-bold text-xs truncate">${item.name}${studio.activeConfigId === item.id && studio.configDirty ? ` <span class="eo-dirty-badge">Modified</span>` : ""}</div>
                <div class="mono text-[9.5px] text-slate-500">Tier ${tier} · X: ${xKey}${swap ? ` · ${swap.pin_var_id}↔${swap.unpin_var_id}` : " · Base"}</div>
              `}
            </div>
            ${!isRenaming ? `
              <div class="flex items-center gap-1 shrink-0">
                <button type="button" class="eo-st-btn eo-st-btn-sm eo-st-btn-primary" data-load-idx="${idx}">Load</button>
                <button type="button" class="eo-st-btn eo-st-btn-sm" data-rename-idx="${idx}">Rename</button>
                <button type="button" class="eo-st-btn eo-st-btn-sm" data-export-idx="${idx}">Export</button>
                <button type="button" class="eo-st-btn eo-st-btn-sm eo-st-btn-danger" data-del-idx="${idx}">Delete</button>
              </div>
            ` : ""}
          </div>
        `;
      }).join("")}
      ${!saved.length ? `<div class="text-xs text-slate-500 p-2">No saved configurations yet. Save one above to restore across reloads.</div>` : ""}
    </div>
  `;

  body.querySelector("#eo-save-update-active")?.addEventListener("click", () => {
    if (!activeEntry) return;
    const updated = exportConfigObject(activeEntry.name, activeEntry.id);
    const list = readSavedConfigs().map((x) => (x.id === activeEntry.id ? updated : x));
    writeSavedConfigs(list);
    studio.configDirty = false;
    updateTopbarDirtyUI();
    renderHeaderOnly();
    showToast(`Updated "${activeEntry.name}"`);
    renderSaveModalBody();
  });

  body.querySelector("#eo-save-revert-active")?.addEventListener("click", async () => {
    if (!activeEntry) return;
    await applyConfigObject(activeEntry, { isSavedRecord: true });
    renderSaveModalBody();
  });

  body.querySelector("#eo-save-confirm-btn")?.addEventListener("click", () => {
    const inp = body.querySelector("#eo-save-name-input");
    const name = (inp?.value || "").trim() || "Advanced Mode Scenario";
    const newId = makeConfigId();
    studio.scenarioName = name;
    studio.activeConfigId = newId;
    studio.activeConfigName = name;
    studio.configDirty = false;
    const obj = exportConfigObject(name, newId);
    const list = readSavedConfigs();
    list.unshift(obj);
    writeSavedConfigs(list);
    updateTopbarDirtyUI();
    renderHeaderOnly();
    showToast(`Saved "${name}" to browser library`);
    renderSaveModalBody();
  });

  body.querySelector("#eo-export-all-json")?.addEventListener("click", () => {
    const list = readSavedConfigs();
    const bundle = { version: 2, type: "eo-config-library", exportedAt: new Date().toISOString(), configs: list };
    const blob = new Blob([JSON.stringify(bundle, null, 2)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "eo-configs-library.json";
    document.body.appendChild(a);
    a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 200);
    showToast(`Exported ${list.length} saved configuration(s)`);
  });

  body.querySelector("#eo-modal-import-json")?.addEventListener("change", (e) => {
    handleImportJson(e, { refreshModal: true });
  });

  body.querySelectorAll("[data-load-idx]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const list = readSavedConfigs();
      const item = list[Number(btn.dataset.loadIdx)];
      if (item) {
        const ok = await applyConfigObject(item, { isSavedRecord: true });
        if (ok) closeSaveModal();
      }
    });
  });

  body.querySelectorAll("[data-rename-idx]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const list = readSavedConfigs();
      const item = list[Number(btn.dataset.renameIdx)];
      if (item) {
        studio.renamingConfigId = item.id;
        renderSaveModalBody();
        body.querySelector("#eo-rename-input")?.focus();
      }
    });
  });

  body.querySelectorAll("[data-rename-save]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const idx = Number(btn.dataset.renameSave);
      const inp = body.querySelector("#eo-rename-input");
      const newName = (inp?.value || "").trim();
      const list = readSavedConfigs();
      if (newName && list[idx]) {
        list[idx].name = newName;
        list[idx].updatedAt = new Date().toISOString();
        if (studio.activeConfigId === list[idx].id) {
          studio.activeConfigName = newName;
          studio.scenarioName = newName;
        }
        writeSavedConfigs(list);
        showToast(`Renamed to "${newName}"`);
      }
      studio.renamingConfigId = null;
      renderHeaderOnly();
      renderSaveModalBody();
    });
  });

  body.querySelectorAll("[data-rename-cancel]").forEach((btn) => {
    btn.addEventListener("click", () => {
      studio.renamingConfigId = null;
      renderSaveModalBody();
    });
  });

  body.querySelectorAll("[data-export-idx]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const list = readSavedConfigs();
      const item = list[Number(btn.dataset.exportIdx)];
      if (item) downloadConfigJson(item);
    });
  });

  body.querySelectorAll("[data-del-idx]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const list = readSavedConfigs();
      const [removed] = list.splice(Number(btn.dataset.delIdx), 1);
      if (removed && studio.activeConfigId === removed.id) {
        studio.activeConfigId = null;
        studio.activeConfigName = null;
        studio.configDirty = false;
        updateTopbarDirtyUI();
      }
      writeSavedConfigs(list);
      renderHeaderOnly();
      renderSaveModalBody();
    });
  });
}

function downloadConfigJson(cfgOverride = null) {
  const obj = cfgOverride || exportConfigObject();
  const slug = (obj.name || "eo-config").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "eo-config";
  const blob = new Blob([JSON.stringify(obj, null, 2)], { type: "application/json" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `${slug}.eo-config.json`;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 200);
  showToast(`Exported ${slug}.eo-config.json`);
}

function handleImportJson(e, { refreshModal = false } = {}) {
  const file = e.target.files && e.target.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = async () => {
    try {
      const parsed = JSON.parse(String(reader.result || "{}"));
      const rawItems = Array.isArray(parsed)
        ? parsed
        : (parsed && Array.isArray(parsed.configs) ? parsed.configs : [parsed]);
      const existing = readSavedConfigs();
      const existingIds = new Set(existing.map((x) => x.id));
      let added = 0;
      let lastValid = null;
      for (const raw of rawItems) {
        const { cfg, error } = normalizeConfigObject(raw);
        if (error) continue;
        if (!cfg.id || existingIds.has(cfg.id)) cfg.id = makeConfigId();
        existingIds.add(cfg.id);
        existing.unshift(cfg);
        lastValid = cfg;
        added++;
      }
      if (!added) {
        showToast("No valid EO configurations found in JSON file.", "bad");
      } else {
        writeSavedConfigs(existing);
        if (refreshModal) {
          showToast(`Imported ${added} configuration(s) into library`);
          renderSaveModalBody();
        } else if (added === 1 && lastValid) {
          await applyConfigObject(lastValid, { isSavedRecord: true });
        } else {
          showToast(`Imported ${added} configuration(s) into library`);
        }
      }
    } catch (err) {
      showToast("Invalid JSON file: " + String(err.message || err), "bad");
    }
    e.target.value = "";
  };
  reader.readAsText(file);
}

// =========================================================================
// Step 4: Launch Custom Workbench & Return to Setup
// =========================================================================
function buildCustomCaseObject() {
  const x = studio.xAxis ? { ...studio.xAxis } : { ...STANDARD_AXES[0] };
  const y = studio.templateTier >= 2 ? { ...(studio.yAxis || STANDARD_AXES[1]) } : null;
  const slice = studio.templateTier >= 3 ? { ...(studio.sliceAxis || STANDARD_AXES[8]) } : null;
  const colAxis = studio.templateTier >= 4 ? {
    ...studio.colAxis,
    stops: [...(studio.colAxis?.stops || [0, 50, 85])],
    fmt: (v) => `${v} ${studio.colAxis?.unit || ""}`.trim(),
    activeIdx: 1,
  } : null;
  const rowAxis = studio.templateTier >= 5 ? {
    ...studio.rowAxis,
    stops: [...(studio.rowAxis?.stops || [650, 765, 835])],
    fmt: (v) => `${v} ${studio.rowAxis?.unit || ""}`.trim(),
    activeIdx: 1,
  } : null;

  const pins = studio.plotOutputs.filter((id) => PLANT_METRICS.some((k) => k.id === id) || String(id).startsWith("eo:"));
  if (!pins.length) pins.push("margin");

  const dimLabels = {
    1: "1-Var · 2×2",
    2: "2-Var · 2×2 1:1",
    3: "3-Var · 2×2 1:1",
    4: "4-Var · 1×3 1:1",
    5: "5-Var · 3×3 1:1",
  };

  return {
    id: "EO-CUSTOM",
    isCustomEo: true,
    tier: studio.templateTier,
    dimBadge: dimLabels[studio.templateTier] || "2-Var · 2×2",
    short: studio.scenarioName || "Base Scenario",
    title: studio.scenarioName || "Base Scenario",
    navLabel: studio.scenarioName || "Base Scenario",
    summary: "Custom scenario built in Advanced Mode.",
    story: "User-defined scenario driven by your selected specification swap, outputs, and axes.",
    flip: "",
    activeUnits: ["R-403", "SP-401", "T-402", "V-402", "C-404"],
    primarySection: "secB",
    x,
    y,
    slice,
    colAxis,
    rowAxis,
    defaultPins: pins,
    defaultContourVar: pins[0] || "margin",
    customKpis: [...studio.selectedKpis],
    breakpoint: null,
    isSpecSwap: !!studio.activeSwap,
    eoSwap: studio.activeSwap ? { ...studio.activeSwap } : null,
  };
}

function refreshLaunchedWorkbench() {
  const customCase = buildCustomCaseObject();
  persistDraft();
  const titleEl = document.getElementById("eo-custom-scenario-name");
  const swapEl = document.getElementById("eo-custom-swap-pill");
  if (titleEl) titleEl.textContent = customCase.short;
  if (swapEl) {
    swapEl.textContent = studio.activeSwap
      ? `${studio.activeSwap.pin_var_id} ↔ ${studio.activeSwap.unpin_var_id}`
      : "Base Spec (DOF 0)";
  }
  if (window.EOUnitTable) {
    window.EOUnitTable.syncFromStudio?.({
      watchChips: studio.watchChips,
      chipRoles: studio.chipRoles,
      activeSwap: studio.activeSwap,
    });
  }
  ensureWorkbenchPlotBuilder();
  renderWorkbenchPlotBuilder();
  bridge()?.enterCustomEoCase?.(customCase);
}

function launchCustomWorkbench() {
  dismissIntroForEo();
  mergeWatchChipsIntoKpis();
  const customCase = buildCustomCaseObject();
  persistDraft();

  studio.open = false;
  studio.launched = true;
  document.body.classList.remove("eo-studio-open");
  document.body.classList.add("eo-custom-launched", "eo-advanced-on");
  document.getElementById("eo-studio-overlay")?.classList.add("hidden");

  ensureWorkbenchPlotBuilder();
  renderWorkbenchPlotBuilder();

  // Update topbar custom badge
  const titleEl = document.getElementById("eo-custom-scenario-name");
  const swapEl = document.getElementById("eo-custom-swap-pill");
  if (titleEl) titleEl.textContent = customCase.short;
  if (swapEl) {
    swapEl.textContent = studio.activeSwap
      ? `${studio.activeSwap.pin_var_id} ↔ ${studio.activeSwap.unpin_var_id}`
      : "Base Spec (DOF 0)";
  }
  updateTopbarDirtyUI();

  // Enable EOUnitTable without overwriting activeSwap
  if (window.EOUnitTable) {
    window.EOUnitTable.syncFromStudio?.({
      watchChips: studio.watchChips,
      chipRoles: studio.chipRoles,
      activeSwap: studio.activeSwap,
    });
  }

  ensureVarRail();
  renderVarRail();
  wireLaunchedPfdEntityClicks();
  wirePlotCardDropTargets();
  bridge()?.enterCustomEoCase?.(customCase);
  schedule1DSweep();
}

async function openStudio() {
  dismissIntroForEo();
  ensureOverlayDom();
  studio.open = true;
  document.body.classList.add("eo-studio-open");
  document.getElementById("eo-studio-overlay")?.classList.remove("hidden");
  renderStudio();
  try {
    await ensureInit();
    syncPfdAutoCollapse();
    renderStudio();
  } catch (err) {
    showToast("Failed to initialize EO kernel: " + String(err.message || err), "bad");
  }
}

async function exitAdvancedMode() {
  closeRoleMenu();
  closeSaveModal();
  closeConsultPopover();
  closeEntityDialog();
  clearRailPfdFocus();
  studio.open = false;
  studio.launched = false;
  document.body.classList.remove("eo-studio-open", "eo-custom-launched", "eo-advanced-on");
  document.getElementById("eo-studio-overlay")?.classList.add("hidden");
  document.getElementById("eo-var-rail")?.remove();
  const btn = document.getElementById("btn-advanced-eo");
  if (btn) {
    btn.classList.remove("wb-btn-active");
    btn.setAttribute("aria-pressed", "false");
  }
  bridge()?.exitCustomEoCase?.();
  if (window.EOUnitTable) {
    window.EOUnitTable.setAdvancedMode?.(false);
  }
}

function renderStudio() {
  renderHeaderOnly();
  renderSubbar();
  renderSwapColumns();
  renderDocksAndStatus();
  requestAnimationFrame(renderPfdHighlights);
  if (studio.launched) {
    ensureWorkbenchPlotBuilder();
    renderWorkbenchPlotBuilder();
    ensureVarRail();
    renderVarRail();
  }
}

// =========================================================================
// Compact Reorderable Variable Rail, Bidirectional PFD Linking,
// Parameter Dialog & Direct Inline Numeric Editing
// =========================================================================
const SECTION_UNIT_LIST = {
  secA: ["R-401", "R-402", "MX-401"],
  secB: ["R-403", "V-402", "SP-401", "C-404"],
  secC: ["T-401", "T-402"],
};

function getPlantMetricValueText(metricId) {
  const m = PLANT_METRICS.find((x) => x.id === metricId);
  if (!m) return { val: "—", unit: "" };
  const b = bridge();
  const vDef = b?.getVar?.(metricId);
  if (vDef && b?.evalVar) {
    const num = b.evalVar(vDef);
    if (Number.isFinite(num)) {
      const formatted = b.fmtVar ? b.fmtVar(vDef, num) : String(num);
      return { val: formatted, unit: "" };
    }
  }
  return { val: "—", unit: m.unit || "" };
}

function getRailItemMeta(watchId) {
  if (PLANT_METRIC_IDS.has(watchId)) {
    const m = PLANT_METRICS.find((x) => x.id === watchId);
    const { val, unit } = getPlantMetricValueText(watchId);
    return {
      id: watchId,
      rawId: watchId,
      isPlant: true,
      label: m ? m.short : watchId,
      fullLabel: m ? m.label : watchId,
      valText: unit ? `${val} ${unit}` : val,
      pinned: false,
      unitTag: m?.unitId || "R-403",
      sec: UNIT_TO_SECTION[m?.unitId || "R-403"] || "secB",
      streamId: null,
    };
  }
  const rawId = watchId.startsWith("eo:") ? watchId.slice(3) : watchId;
  const v = getVarMeta(rawId);
  return {
    id: "eo:" + rawId,
    rawId,
    isPlant: false,
    label: UnitRegistry.shortVarLabel(rawId),
    fullLabel: rawId,
    valText: UnitRegistry.formatValue(rawId, v.value, v.unit),
    pinned: !!v.pinned,
    unitTag: varUnitTag(v) || v.owner || "plant",
    sec: varSection(v),
    streamId: varStreamId(v),
  };
}

function ensureVarRail() {
  const stageBody = document.getElementById("stage-body");
  if (!stageBody) return null;
  let rail = document.getElementById("eo-var-rail");
  if (!rail) {
    rail = document.createElement("aside");
    rail.id = "eo-var-rail";
    rail.setAttribute("aria-label", "Variable Rail");
    stageBody.insertBefore(rail, stageBody.firstChild);
    // Restore saved width
    try {
      const savedW = Number(localStorage.getItem(STORAGE_RAIL_W_KEY));
      if (Number.isFinite(savedW) && savedW >= 190 && savedW <= 420) {
        rail.style.width = `${Math.round(savedW)}px`;
        rail.style.flex = `0 0 ${Math.round(savedW)}px`;
      }
    } catch (_) {}
  }
  let rSplit = document.getElementById("eo-rail-splitter");
  if (!rSplit) {
    rSplit = document.createElement("div");
    rSplit.id = "eo-rail-splitter";
    rSplit.className = "eo-col-splitter";
    rSplit.setAttribute("role", "separator");
    rSplit.setAttribute("aria-orientation", "vertical");
    rSplit.title = "Drag to resize Variable Rail · Double-click to reset";
    rail.insertAdjacentElement("afterend", rSplit);
    let drag = null;
    const applyW = (w) => {
      const clamped = Math.max(190, Math.min(420, Math.round(w)));
      rail.style.width = `${clamped}px`;
      rail.style.flex = `0 0 ${clamped}px`;
      try { localStorage.setItem(STORAGE_RAIL_W_KEY, String(clamped)); } catch (_) {}
      window.dispatchEvent(new Event("resize"));
    };
    rSplit.addEventListener("pointerdown", (e) => {
      if (e.button !== 0 || studio.railCollapsed) return;
      drag = { id: e.pointerId, x0: e.clientX, w0: rail.getBoundingClientRect().width };
      rSplit.classList.add("dragging");
      try { rSplit.setPointerCapture(e.pointerId); } catch (_) {}
    });
    rSplit.addEventListener("pointermove", (e) => {
      if (!drag || e.pointerId !== drag.id) return;
      applyW(drag.w0 + (e.clientX - drag.x0));
    });
    const end = (e) => {
      if (!drag || (e && e.pointerId !== drag.id)) return;
      rSplit.classList.remove("dragging");
      drag = null;
    };
    rSplit.addEventListener("pointerup", end);
    rSplit.addEventListener("pointercancel", end);
    rSplit.addEventListener("dblclick", () => applyW(248));
  }
  rSplit.classList.toggle("hidden", !!studio.railCollapsed);
  return rail;
}

function reorderWatchItem(draggedId, targetId, placeBefore) {
  if (!draggedId || !targetId || draggedId === targetId) return;
  const normDrag = normalizeWatchId(draggedId);
  const normTarget = normalizeWatchId(targetId);
  const arr = [...(studio.watchOrder || [])];
  const fromIdx = arr.indexOf(normDrag);
  if (fromIdx >= 0) arr.splice(fromIdx, 1);
  let toIdx = arr.indexOf(normTarget);
  if (toIdx < 0) arr.push(normDrag);
  else arr.splice(placeBefore ? toIdx : toIdx + 1, 0, normDrag);
  studio.watchOrder = arr;
  studio.selectedKpis = [...arr];
  markConfigDirty();
  persistDraft();
  renderVarRail();
  renderSubbar();
}

function buildSparkPath(vals, w = 42, h = 14) {
  const finite = vals.filter(Number.isFinite);
  if (finite.length < 2) return "";
  const lo = Math.min(...finite);
  const hi = Math.max(...finite);
  const span = Math.max(1e-9, hi - lo);
  const pts = [];
  for (let i = 0; i < vals.length; i++) {
    if (!Number.isFinite(vals[i])) continue;
    const x = (i / Math.max(1, vals.length - 1)) * w;
    const y = h - 2 - ((vals[i] - lo) / span) * (h - 4);
    pts.push(`${pts.length ? "L" : "M"}${x.toFixed(1)},${y.toFixed(1)}`);
  }
  return pts.join(" ");
}

function getActiveAxisSpec() {
  if (studio.activeAxisRole === "y" && studio.yAxis) return { role: "y", axis: studio.yAxis };
  if (studio.activeAxisRole === "slice" && studio.sliceAxis) return { role: "slice", axis: studio.sliceAxis };
  return { role: "x", axis: studio.xAxis };
}

function resolveAxisEoVarId(axis) {
  if (!axis) return null;
  if (axis.isEo) return axis.key;
  return AXIS_KEY_TO_EO[axis.key] || null;
}

let sweep1DTimer = null;
function schedule1DSweep() {
  if (!studio.launched) return;
  clearTimeout(sweep1DTimer);
  sweep1DTimer = setTimeout(run1DSweepForActiveAxis, 80);
}

async function run1DSweepForActiveAxis() {
  if (!studio.launched) return;
  const { role, axis } = getActiveAxisSpec();
  if (!axis) return;
  const eoVarId = resolveAxisEoVarId(axis);
  const watchList = studio.watchOrder || [];
  const watchEoIds = watchList
    .filter((id) => String(id).startsWith("eo:"))
    .map((id) => id.slice(3));
  const watchPlantIds = watchList.filter((id) => !String(id).startsWith("eo:"));
  if (!watchEoIds.length && !watchPlantIds.length) {
    studio.sweep1DCurrent = null;
    return;
  }

  const cacheKey = JSON.stringify({
    swaps: studio.swapLog.map((s) => [s.pin_var_id, s.unpin_var_id, s.value]),
    role,
    axisKey: axis.key,
    eoVarId: eoVarId || "",
    min: axis.min,
    max: axis.max,
    watchList,
  });
  if (studio.sweep1DCache.has(cacheKey)) {
    studio.sweep1DCurrent = studio.sweep1DCache.get(cacheKey);
    renderVarRail();
    return;
  }

  const nPts = 21;
  const uiValues = [];
  for (let i = 0; i < nPts; i++) {
    uiValues.push(axis.min + (i / (nPts - 1)) * (axis.max - axis.min));
  }

  const combinedSeries = {};
  const b = bridge();
  if (watchPlantIds.length && b?.getVar && b?.evalAxis1D) {
    for (const pid of watchPlantIds) {
      const vDef = b.getVar(pid);
      if (!vDef) continue;
      combinedSeries[pid] = uiValues.map((u) => {
        try {
          const val = b.evalAxis1D(vDef, role, u);
          return Number.isFinite(val) ? val : NaN;
        } catch (_) {
          return NaN;
        }
      });
    }
    // Paint plant-output reverse-calc sliders immediately without waiting on WASM init
    studio.sweep1DCurrent = { role, axis, eoVarId, axisValues: uiValues, series: { ...combinedSeries } };
    renderVarRail();
  }

  if (!eoVarId || !watchEoIds.length) {
    studio.sweep1DCache.set(cacheKey, { role, axis, eoVarId, axisValues: uiValues, series: combinedSeries });
    return;
  }

  studio.sweep1DPending = true;
  try {
    await ensureInit();
    const kernelValues = uiValues.map((u) => UnitRegistry.toKernel(eoVarId, u, getVarMeta(eoVarId).unit));
    const res = await client.sweep1D({
      axisVarId: eoVarId,
      values: kernelValues,
      swaps: studio.swapLog.map((s) => ({
        pin_var_id: s.pin_var_id,
        unpin_var_id: s.unpin_var_id,
        value: s.value,
      })),
      watchIds: watchEoIds,
    });
    if (res && res.ok && !res.stale && res.series) {
      Object.assign(combinedSeries, res.series);
    }
    const entry = { role, axis, eoVarId, axisValues: uiValues, series: combinedSeries };
    studio.sweep1DCache.set(cacheKey, entry);
    studio.sweep1DCurrent = entry;
    renderVarRail();
  } catch (_) {
    // Non-blocking: ignore transient sweep errors
  } finally {
    studio.sweep1DPending = false;
  }
}

function getExpandedStreams() {
  if (!(studio.expandedStreams instanceof Set)) studio.expandedStreams = new Set();
  return studio.expandedStreams;
}

function formatSecBadge(sec) {
  const s = String(sec || "").toUpperCase();
  if (s === "SECA") return "SEC A";
  if (s === "SECB") return "SEC B";
  if (s === "SECC") return "SEC C";
  return s;
}

function getStreamFlowDisplay(streamKey) {
  const flowVar = studio.allVars.find((v) => v.id.toLowerCase() === `${streamKey.toLowerCase()}.f`);
  if (!flowVar) return "";
  return UnitRegistry.formatValue(flowVar.id, flowVar.value, flowVar.unit);
}

function sortStreamVars(vars) {
  const rank = (id) => {
    const suf = id.split(".").slice(1).join(".");
    if (suf === "F") return 0;
    if (suf === "T") return 1;
    if (suf === "P") return 2;
    if (suf.startsWith("z.")) return 3;
    return 4;
  };
  return [...vars].sort((a, b) => {
    const ra = rank(a.id);
    const rb = rank(b.id);
    if (ra !== rb) return ra - rb;
    if (ra === 3) {
      const va = Number.isFinite(a.value) ? Math.abs(a.value) : 0;
      const vb = Number.isFinite(b.value) ? Math.abs(b.value) : 0;
      if (Math.abs(vb - va) > 1e-9) return vb - va;
    }
    return a.id.localeCompare(b.id);
  });
}

function groupVarsForHierarchy(vars) {
  const unitVars = [];
  const streamsMap = new Map();
  const stageFamilies = new Map();
  for (const v of vars) {
    const sm = /^s(\d+)\./i.exec(v.id);
    if (sm) {
      const sKey = `s${sm[1].padStart(2, "0")}`;
      if (!streamsMap.has(sKey)) streamsMap.set(sKey, []);
      streamsMap.get(sKey).push(v);
      continue;
    }
    const tm = /^t402\.stage\d+\.(.+)$/i.exec(v.id);
    if (tm) {
      const fam = tm[1];
      if (!stageFamilies.has(fam)) stageFamilies.set(fam, []);
      stageFamilies.get(fam).push(v);
      continue;
    }
    unitVars.push(v);
  }
  const streams = [...streamsMap.entries()]
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([sKey, sVars]) => ({
      key: sKey,
      label: `S-${sKey.slice(1)}`,
      flowText: getStreamFlowDisplay(sKey),
      vars: sortStreamVars(sVars),
    }));
  const stageLabels = { T: "Stage Temperatures (T)", x_meoh: "Stage Compositions (x_meoh)", L: "Stage Liquid Flows (L)", V: "Stage Vapor Flows (V)" };
  const stages = [...stageFamilies.entries()].map(([fam, fVars]) => ({
    key: `stage:${fam}`,
    label: stageLabels[fam] || `Stage ${fam}`,
    vars: fVars,
  }));
  return { unitVars, streams, stages };
}

function buildRailRowEl(meta, { inWatch = false } = {}) {
  const row = document.createElement("div");
  const watched = (studio.watchOrder || []).includes(meta.id);
  row.className = `eo-rail-row${inWatch ? " is-watch" : ""}`;
  row.dataset.watchId = meta.id;
  row.dataset.rawId = meta.rawId;
  row.dataset.isPlant = meta.isPlant ? "1" : "0";
  row.draggable = true;

  const badgeCls = "calc";
  const badgeChar = meta.pinned ? "S" : "C";
  const badgeTitle = meta.isPlant ? "Calculated · Derived plant output" : (meta.pinned ? "Specified" : "Calculated");

  row.innerHTML = `
    <span class="eo-rail-drag" title="Drag to reorder or drop onto X, Y, Slice, or Plot" aria-hidden="true">⋮⋮</span>
    <span class="eo-rail-dot ${meta.pinned ? "spec" : badgeCls}" title="${badgeTitle}">${badgeChar}</span>
    <button type="button" class="eo-rail-label" title="${meta.fullLabel} (${meta.unitTag}) — click to focus on PFD">${meta.label}</button>
    <button type="button" class="eo-rail-val mono" title="${meta.isPlant ? "Derived plant output" : (meta.pinned ? "Click to edit value inline" : "Calculated — click to swap to Specified")}">${meta.valText}</button>
    <button type="button" class="eo-rail-act" data-rail-assign="1" title="Assign to X, Y, Slice, or Plot" aria-label="Assign ${meta.label}">⋯</button>
    <button type="button" class="eo-rail-star ${watched ? "starred" : ""}" data-rail-star="1" title="${watched ? "Remove from Watch" : "Add to Watch"}" aria-label="${watched ? "Remove" : "Add"} ${meta.label} Watch">${watched ? "★" : "☆"}</button>
  `;

  // Calculated Watch reverse-calc slider + sparkline (both derived plant outputs and raw EO vars; omit silently when constant)
  const seriesKey = meta.isPlant ? meta.id : meta.rawId;
  if (inWatch && !meta.pinned && studio.sweep1DCurrent?.series?.[seriesKey]) {
    const sw = studio.sweep1DCurrent;
    const ys = sw.series[seriesKey];
    const fin = ys.filter(Number.isFinite);
    if (fin.length >= 2) {
      const lo = Math.min(...fin);
      const hi = Math.max(...fin);
      const mean = fin.reduce((a, b) => a + b, 0) / fin.length;
      if (hi - lo < 1e-4 * Math.max(1, Math.abs(mean))) {
        row.title = `${meta.fullLabel} — constant across current ${sw.role.toUpperCase()} control`;
      } else {
        const wrap = document.createElement("div");
        wrap.className = "eo-rail-calc-sweep";
        const sparkD = buildSparkPath(ys);
        const curAxisVal = bridge()?.getAxisValue?.(sw.role) ?? sw.axis.base;
        const tInit = Math.max(0, Math.min(1, (curAxisVal - sw.axis.min) / Math.max(1e-9, sw.axis.max - sw.axis.min)));
        const monoDown = ys[ys.length - 1] < ys[0];
        const sliderVal = monoDown ? (1 - tInit) : tInit;
        wrap.innerHTML = `
          <svg class="eo-rail-spark" viewBox="0 0 42 14" aria-hidden="true"><path d="${sparkD}" fill="none" stroke="var(--accent)" stroke-width="1.3"/></svg>
          <input type="range" class="eo-rail-slider" min="0" max="1" step="0.01" value="${sliderVal.toFixed(3)}" aria-label="Scrub ${meta.label} along ${sw.role.toUpperCase()}" />
        `;
        const sl = wrap.querySelector(".eo-rail-slider");
        sl.addEventListener("pointerdown", (e) => e.stopPropagation());
        sl.addEventListener("click", (e) => e.stopPropagation());
        sl.addEventListener("input", () => {
          const tRaw = Number(sl.value);
          const t = monoDown ? (1 - tRaw) : tRaw;
          const nextAxisVal = sw.axis.min + t * (sw.axis.max - sw.axis.min);
          const idx = Math.round(t * (ys.length - 1));
          const estVal = ys[idx];
          if (Number.isFinite(estVal)) {
            const valBtn = row.querySelector(".eo-rail-val");
            if (valBtn) {
              if (meta.isPlant) {
                const vDef = bridge()?.getVar?.(meta.id);
                valBtn.textContent = vDef && bridge()?.shortFmtVar ? bridge().shortFmtVar(vDef, estVal) : String(Number(estVal.toPrecision(4)));
              } else {
                valBtn.textContent = UnitRegistry.formatValue(meta.rawId, estVal, getVarMeta(meta.rawId).unit);
              }
            }
          }
          bridge()?.setAxisValue?.(sw.role, nextAxisVal);
          const pbSl = document.querySelector(`[data-wb-slider="${sw.role}"]`);
          if (pbSl) pbSl.value = String(nextAxisVal);
          const pbRo = document.querySelector(`[data-wb-readout="${sw.role}"]`);
          if (pbRo) pbRo.textContent = `${Number(nextAxisVal.toPrecision(4))}${sw.axis.unit ? " " + sw.axis.unit : ""}`;
        });
        row.appendChild(wrap);
      }
    }
  }

  // Label -> focus PFD section, highlight stream/unit with live value, open dialog
  row.querySelector(".eo-rail-label").addEventListener("click", (e) => {
    e.stopPropagation();
    focusVariableOnPfd(meta.id);
  });

  // Value -> direct inline edit (strictly does NOT jump PFD)
  row.querySelector(".eo-rail-val").addEventListener("click", (e) => {
    e.stopPropagation();
    if (meta.isPlant) {
      showInlineRowError(row, "Derived plant metric");
      return;
    }
    startInlineVarEdit(e.currentTarget, meta.rawId, { rowEl: row });
  });

  // Click fallback assign menu
  row.querySelector("[data-rail-assign]").addEventListener("click", (e) => {
    e.stopPropagation();
    if (meta.isPlant) {
      openMetricAssignMenu(meta.rawId, e.currentTarget);
    } else {
      openRoleMenu(meta.rawId, e.currentTarget);
    }
  });

  // Watch toggle
  row.querySelector("[data-rail-star]").addEventListener("click", (e) => {
    e.stopPropagation();
    toggleWatchItem(meta.id, e);
  });

  // Drag start payload (to reorder Watch OR drop on X/Y/Slice/Plot)
  row.addEventListener("dragstart", (e) => {
    if (!e.dataTransfer) return;
    if (meta.isPlant) {
      e.dataTransfer.setData("text/x-plant-metric", meta.rawId);
    } else {
      e.dataTransfer.setData("text/x-eo-var", meta.rawId);
    }
    e.dataTransfer.setData("text/x-eo-watch-id", meta.id);
    e.dataTransfer.effectAllowed = "copyMove";
    row.classList.add("is-dragging");
  });
  row.addEventListener("dragend", () => {
    row.classList.remove("is-dragging");
    document.querySelectorAll(".eo-drop-before, .eo-drop-after").forEach((el) => {
      el.classList.remove("eo-drop-before", "eo-drop-after");
    });
  });

  // Watch row reordering targets
  if (inWatch) {
    row.addEventListener("dragover", (e) => {
      if (!e.dataTransfer?.types?.includes("text/x-eo-watch-id")) return;
      e.preventDefault();
      e.stopPropagation();
      const r = row.getBoundingClientRect();
      const before = e.clientY < r.top + r.height / 2;
      row.classList.toggle("eo-drop-before", before);
      row.classList.toggle("eo-drop-after", !before);
    });
    row.addEventListener("dragleave", () => {
      row.classList.remove("eo-drop-before", "eo-drop-after");
    });
    row.addEventListener("drop", (e) => {
      const draggedId = e.dataTransfer?.getData("text/x-eo-watch-id");
      if (!draggedId) return;
      e.preventDefault();
      e.stopPropagation();
      const r = row.getBoundingClientRect();
      const before = e.clientY < r.top + r.height / 2;
      row.classList.remove("eo-drop-before", "eo-drop-after");
      reorderWatchItem(draggedId, meta.id, before);
    });
  }

  return row;
}

function renderVarRail() {
  if (!studio.launched) return;
  const rail = ensureVarRail();
  if (!rail) return;
  rail.classList.toggle("eo-rail-collapsed", !!studio.railCollapsed);

  const activeSearchEl = document.getElementById("eo-rail-search");
  const keepFocus = activeSearchEl && document.activeElement === activeSearchEl;
  const caretPos = keepFocus ? activeSearchEl.selectionStart : null;

  rail.innerHTML = "";

  // Header
  const head = document.createElement("div");
  head.className = "eo-rail-head";
  head.innerHTML = `
    <span class="eo-rail-title">Variables</span>
    <span class="eo-rail-sub mono">${studio.allVars.length + PLANT_METRICS.length}</span>
    <button type="button" class="eo-st-btn eo-st-btn-sm" id="eo-rail-collapse-btn" title="${studio.railCollapsed ? "Expand" : "Collapse"} Variable Rail">${studio.railCollapsed ? "›" : "‹"}</button>
  `;
  rail.appendChild(head);
  head.querySelector("#eo-rail-collapse-btn").addEventListener("click", () => {
    studio.railCollapsed = !studio.railCollapsed;
    renderVarRail();
  });
  if (studio.railCollapsed) return;

  // Scroll container
  const scroll = document.createElement("div");
  scroll.className = "eo-rail-scroll";

  // Top WATCH section (reorderable drag-and-drop)
  const watchBox = document.createElement("div");
  watchBox.className = "eo-rail-watch";
  const watchHead = document.createElement("div");
  watchHead.className = "eo-rail-sec-hdr";
  const watchListIds = studio.watchOrder || [];
  watchHead.innerHTML = `<span>★ Watch (Top)</span><span class="mono">${watchListIds.length}</span>`;
  watchBox.appendChild(watchHead);

  const watchList = document.createElement("div");
  watchList.className = "eo-rail-list";
  watchList.dataset.dropWatch = "1";
  watchList.addEventListener("dragover", (e) => {
    if (!e.dataTransfer?.types?.includes("text/x-eo-watch-id")) return;
    e.preventDefault();
    watchList.classList.add("eo-drop-active");
  });
  watchList.addEventListener("dragleave", () => watchList.classList.remove("eo-drop-active"));
  watchList.addEventListener("drop", (e) => {
    watchList.classList.remove("eo-drop-active");
    const draggedId = e.dataTransfer?.getData("text/x-eo-watch-id");
    if (!draggedId) return;
    e.preventDefault();
    const norm = normalizeWatchId(draggedId);
    if (!studio.watchOrder.includes(norm)) {
      studio.watchOrder.push(norm);
      if (!studio.selectedKpis.includes(norm)) studio.selectedKpis.push(norm);
      markConfigDirty();
      persistDraft();
      renderVarRail();
      renderSubbar();
    }
  });

  if (!watchListIds.length) {
    const empty = document.createElement("div");
    empty.className = "eo-rail-empty";
    empty.textContent = "Star any variable below or from a PFD dialog to keep it here.";
    watchList.appendChild(empty);
  } else {
    for (const wid of watchListIds) {
      watchList.appendChild(buildRailRowEl(getRailItemMeta(wid), { inWatch: true }));
    }
  }
  watchBox.appendChild(watchList);
  scroll.appendChild(watchBox);

  // Search + Filter bar (Issue 10: unified under All | Specified | Calculated)
  const ctrl = document.createElement("div");
  ctrl.className = "eo-rail-controls";
  ctrl.innerHTML = `
    <input type="search" id="eo-rail-search" class="eo-search-input" placeholder="Search variables, units, trays…" value="${(studio.railSearch || "").replace(/"/g, "&quot;")}" aria-label="Search variables" />
    <div class="eo-rail-filters">
      ${[
        ["all", "All"],
        ["specified", "Specified"],
        ["calculated", "Calculated"],
      ].map(([k, lbl]) => `<button type="button" class="eo-sec-tab ${studio.railFilter === k ? "active" : ""}" data-rail-filter="${k}">${lbl}</button>`).join("")}
    </div>
  `;
  scroll.appendChild(ctrl);

  const q = (studio.railSearch || "").trim().toLowerCase();
  const f = studio.railFilter === "plant" ? "calculated" : (studio.railFilter || "all");

  // Derived plant outputs live under Calculated (Promote = Move: exclude items already in Watch)
  const watchSet = new Set(watchListIds);
  if (f === "all" || f === "calculated") {
    const matches = PLANT_METRICS.filter((m) => !watchSet.has(m.id) && (!q || m.label.toLowerCase().includes(q) || m.short.toLowerCase().includes(q) || m.unitId.toLowerCase().includes(q) || m.id.toLowerCase().includes(q)));
    if (matches.length) {
      const det = document.createElement("details");
      det.className = "eo-rail-group";
      det.open = !!q;
      det.innerHTML = `<summary class="eo-rail-group-hdr"><span>Key Plant Outputs (Calculated)</span><span class="mono">${matches.length}</span></summary>`;
      const list = document.createElement("div");
      list.className = "eo-rail-list";
      for (const m of matches) list.appendChild(buildRailRowEl(getRailItemMeta(m.id)));
      det.appendChild(list);
      scroll.appendChild(det);
    }
  }

  // Unit-grouped variables with 2-level sticky stream hierarchy (NO row cap — Sweep #1)
  {
    const expanded = getExpandedStreams();
    const byUnit = new Map();
    for (const v of studio.allVars) {
      if (f === "specified" && !v.pinned) continue;
      if (f === "calculated" && v.pinned) continue;
      const uTag = varUnitTag(v) || v.owner || "Other";
      if (q && !v.id.toLowerCase().includes(q) && !uTag.toLowerCase().includes(q) && !String(v.owner || "").toLowerCase().includes(q)) continue;
      if (!byUnit.has(uTag)) byUnit.set(uTag, []);
      byUnit.get(uTag).push(v);
    }
    const orderedUnits = [
      ...SECTION_UNIT_LIST.secA,
      ...SECTION_UNIT_LIST.secB,
      ...SECTION_UNIT_LIST.secC,
      ...[...byUnit.keys()].filter((u) => !SECTION_UNIT_LIST.secA.includes(u) && !SECTION_UNIT_LIST.secB.includes(u) && !SECTION_UNIT_LIST.secC.includes(u)),
    ];
    for (const uTag of orderedUnits) {
      const vars = byUnit.get(uTag);
      if (!vars || !vars.length) continue;
      const sec = UNIT_TO_SECTION[uTag] || "secB";
      const det = document.createElement("details");
      det.className = "eo-rail-group";
      const unitOpenKey = `rail-unit:${uTag}`;
      det.open = !!q || expanded.has(unitOpenKey);
      det.addEventListener("toggle", () => {
        if (det.open) expanded.add(unitOpenKey);
        else expanded.delete(unitOpenKey);
      });
      det.innerHTML = `<summary class="eo-rail-group-hdr"><span>${uTag} · ${formatSecBadge(sec)}</span><span class="mono">${vars.length}</span></summary>`;
      const list = document.createElement("div");
      list.className = "eo-rail-list";
      const { unitVars, streams, stages } = groupVarsForHierarchy(vars);
      for (const v of unitVars) list.appendChild(buildRailRowEl(getRailItemMeta("eo:" + v.id)));
      for (const st of streams) {
        const sKey = `rail:${uTag}:${st.key}`;
        const isOpen = !!q || expanded.has(sKey);
        const grp = document.createElement("div");
        grp.className = "eo-stream-group";
        const hdr = document.createElement("button");
        hdr.type = "button";
        hdr.className = "eo-stream-hdr";
        hdr.innerHTML = `<span class="eo-stream-hdr-left"><span class="eo-stream-caret">${isOpen ? "▾" : "▸"}</span><span>${st.label}</span><span class="text-[9.5px] text-slate-400">(${st.vars.length})</span></span><span class="eo-stream-flow mono">${st.flowText || ""}</span>`;
        hdr.addEventListener("click", () => {
          if (expanded.has(sKey)) expanded.delete(sKey);
          else expanded.add(sKey);
          renderVarRail();
        });
        grp.appendChild(hdr);
        if (isOpen) {
          const ch = document.createElement("div");
          ch.className = "eo-stream-children";
          for (const v of st.vars) {
            const rEl = buildRailRowEl(getRailItemMeta("eo:" + v.id));
            if (/\.z\./i.test(v.id) && Math.abs(v.value) < 1e-6) rEl.classList.add("eo-var-zero");
            ch.appendChild(rEl);
          }
          grp.appendChild(ch);
        }
        list.appendChild(grp);
      }
      for (const sg of stages) {
        const sgKey = `rail:${uTag}:${sg.key}`;
        const isOpen = !!q || expanded.has(sgKey);
        const grp = document.createElement("div");
        grp.className = "eo-stream-group";
        const hdr = document.createElement("button");
        hdr.type = "button";
        hdr.className = "eo-stream-hdr";
        hdr.innerHTML = `<span class="eo-stream-hdr-left"><span class="eo-stream-caret">${isOpen ? "▾" : "▸"}</span><span>${sg.label}</span></span><span class="eo-stream-flow mono">${sg.vars.length}</span>`;
        hdr.addEventListener("click", () => {
          if (expanded.has(sgKey)) expanded.delete(sgKey);
          else expanded.add(sgKey);
          renderVarRail();
        });
        grp.appendChild(hdr);
        if (isOpen) {
          const ch = document.createElement("div");
          ch.className = "eo-stream-children";
          for (const v of sg.vars) ch.appendChild(buildRailRowEl(getRailItemMeta("eo:" + v.id)));
          grp.appendChild(ch);
        }
        list.appendChild(grp);
      }
      det.appendChild(list);
      scroll.appendChild(det);
    }
  }

  rail.appendChild(scroll);

  // Wire search & filter controls
  const sInp = rail.querySelector("#eo-rail-search");
  if (sInp) {
    sInp.addEventListener("input", () => {
      studio.railSearch = sInp.value;
      renderVarRail();
    });
    if (keepFocus) {
      sInp.focus();
      if (caretPos !== null) sInp.setSelectionRange(caretPos, caretPos);
    }
  }
  rail.querySelectorAll("[data-rail-filter]").forEach((btn) => {
    btn.addEventListener("click", () => {
      studio.railFilter = btn.dataset.railFilter;
      renderVarRail();
    });
  });
}

function refreshRailValues() {
  if (!studio.launched) return;
  const rail = document.getElementById("eo-var-rail");
  if (!rail || studio.railCollapsed) return;
  rail.querySelectorAll(".eo-rail-row[data-watch-id]").forEach((row) => {
    const valBtn = row.querySelector(".eo-rail-val");
    if (!valBtn || valBtn.querySelector("input")) return;
    const meta = getRailItemMeta(row.dataset.watchId);
    valBtn.textContent = meta.valText;
  });
}

// =========================================================================
// Direct Inline Numeric Editing (No Edit Button)
// =========================================================================
function showInlineRowError(rowEl, msg) {
  if (!rowEl) {
    showToast(msg, "bad");
    return;
  }
  rowEl.querySelector(".eo-inline-err")?.remove();
  const err = document.createElement("div");
  err.className = "eo-inline-err";
  err.textContent = msg;
  rowEl.appendChild(err);
  setTimeout(() => err.remove(), 3500);
}

function validateInlineValue(varId, uiVal, kernelUnit) {
  if (!Number.isFinite(uiVal)) return "Enter a valid number.";
  const spec = UnitRegistry.classifyUnit(varId, kernelUnit);
  if (spec.kind === "frac" && (uiVal < 0 || uiVal > 100)) return "Fraction must be 0–100%.";
  if (spec.kind === "flow" && uiVal <= 0) return "Flow must be > 0.";
  if (spec.kind === "press" && uiVal <= 0) return "Pressure must be > 0.";
  if (spec.kind === "temp" && uiVal <= -273.15) return "Temp must be > -273.15 °C.";
  return null;
}

function startInlineVarEdit(valEl, varId, { rowEl = null, onDone = null } = {}) {
  if (!valEl || valEl.querySelector("input")) return;
  const meta = getVarMeta(varId);
  if (!meta.pinned) {
    // Calculated variable -> offer 1-click swap to Specified via role menu
    openRoleMenu(varId, valEl);
    return;
  }
  const origText = valEl.textContent;
  const origSi = meta.value;
  const disp = UnitRegistry.toDisplay(varId, origSi, meta.unit);
  const input = document.createElement("input");
  input.type = "text";
  input.inputMode = "decimal";
  input.className = "eo-inline-num-input mono";
  input.value = Number.isFinite(disp) ? String(Number(disp.toPrecision(6))) : "";
  input.setAttribute("aria-label", `Edit ${varId}`);
  valEl.textContent = "";
  valEl.appendChild(input);

  let finished = false;
  const rollback = (errMsg) => {
    input.remove();
    valEl.textContent = origText;
    if (errMsg) showInlineRowError(rowEl || valEl.parentElement, errMsg);
    if (typeof onDone === "function") onDone(false);
  };

  const commit = async () => {
    if (finished) return;
    finished = true;
    const raw = input.value.trim().replace(/,/g, "");
    const parsed = parseFloat(raw);
    const vErr = validateInlineValue(varId, parsed, meta.unit);
    if (vErr) {
      rollback(vErr);
      return;
    }
    const nextSi = UnitRegistry.toKernel(varId, parsed, meta.unit);
    input.disabled = true;
    try {
      const res = await client.setTargetValue({
        var_id: varId,
        unpin_var_id: studio.activeSwap?.unpin_var_id || null,
        value: nextSi,
        includeVars: true,
      });
      if (!res || !res.ok || !res.converged) {
        // Attempt kernel restore to prior value if needed
        try {
          await client.setTargetValue({ var_id: varId, value: origSi, includeVars: true });
        } catch (_) {}
        rollback((res && res.error) ? String(res.error).slice(0, 68) : "Solve failed; rolled back.");
        return;
      }
      syncVarsFromKernel(res.variables, res);
      markConfigDirty();
      persistDraft();
      const updated = getVarMeta(varId);
      valEl.textContent = UnitRegistry.formatValue(varId, updated.value, updated.unit);
      // Sync mapped workbench slider if present
      const axKey = EO_TO_AXIS_KEY[varId];
      if (axKey && studio.xAxis && studio.xAxis.key === axKey) {
        const nextDisp = UnitRegistry.toDisplay(varId, updated.value, updated.unit);
        bridge()?.setAxisValue?.("x", nextDisp);
      }
      refreshRailValues();
      if (studio.entityDialog) renderEntityDialogBody();
      if (studio.launched && !studio.open) updatePfdLiveCallout();
      if (typeof onDone === "function") onDone(true);
    } catch (err) {
      rollback(String(err.message || err).slice(0, 68));
    }
  };

  input.addEventListener("click", (e) => e.stopPropagation());
  input.addEventListener("pointerdown", (e) => e.stopPropagation());
  input.addEventListener("keydown", (e) => {
    e.stopPropagation();
    if (e.key === "Enter") {
      e.preventDefault();
      commit();
    } else if (e.key === "Escape") {
      e.preventDefault();
      finished = true;
      input.remove();
      valEl.textContent = origText;
      if (typeof onDone === "function") onDone(false);
    }
  });
  input.addEventListener("blur", () => {
    if (!finished) commit();
  });

  input.focus();
  input.select();
}

// =========================================================================
// Bidirectional PFD Linking & Entity Parameter Dialog
// =========================================================================
function clearRailPfdFocus() {
  document.querySelectorAll("#pfd-pane .eo-pfd-rail-focus").forEach((el) => el.classList.remove("eo-pfd-rail-focus"));
  document.getElementById("eo-pfd-live-callout")?.remove();
}

function updatePfdLiveCallout(targetEl = null, labelText = null) {
  const pane = document.getElementById("pfd-pane");
  if (!pane) return;
  let callout = document.getElementById("eo-pfd-live-callout");
  const focusInfo = studio.entityDialog;
  if (!focusInfo) {
    callout?.remove();
    return;
  }
  const el = targetEl || pane.querySelector(".eo-pfd-rail-focus");
  if (!el) {
    callout?.remove();
    return;
  }
  if (!callout) {
    callout = document.createElement("div");
    callout.id = "eo-pfd-live-callout";
    callout.className = "mono";
    pane.appendChild(callout);
  }
  const pr = pane.getBoundingClientRect();
  const er = el.getBoundingClientRect();
  const left = Math.max(8, Math.min(pr.width - 170, (er.left + er.right) / 2 - pr.left - 60));
  const top = Math.max(46, Math.min(pr.height - 32, er.top - pr.top - 28));
  if (labelText) {
    callout.textContent = labelText;
  } else if (focusInfo.highlightVarId) {
    const meta = getRailItemMeta(focusInfo.highlightVarId);
    callout.textContent = `${meta.label}: ${meta.valText}`;
  } else {
    callout.textContent = focusInfo.id;
  }
  callout.style.left = `${Math.round(left)}px`;
  callout.style.top = `${Math.round(top)}px`;
}

function focusVariableOnPfd(watchId) {
  const meta = getRailItemMeta(watchId);
  const sec = meta.sec || "secB";
  bridge()?.setPfdView?.(sec);
  if (meta.streamId) bridge()?.jumpToStream?.(meta.streamId);
  else if (meta.unitTag) bridge()?.jumpToUnit?.(meta.unitTag);

  requestAnimationFrame(() => {
    clearRailPfdFocus();
    const pane = document.getElementById("pfd-pane");
    let targetEl = null;
    if (pane) {
      if (meta.streamId) {
        targetEl = pane.querySelector(`.pfd-pipe[data-sid="${meta.streamId}"]`);
      }
      if (!targetEl && meta.unitTag) {
        targetEl = pane.querySelector(`.pfd-unit[data-unit="${meta.unitTag}"]`);
      }
      if (targetEl) targetEl.classList.add("eo-pfd-rail-focus");
    }
    const kind = meta.streamId ? "stream" : "unit";
    const id = meta.streamId || meta.unitTag;
    openEntityDialog({ kind, id, sec, highlightVarId: meta.id });
    if (targetEl) updatePfdLiveCallout(targetEl, `${meta.label}: ${meta.valText}`);
  });
}

function closeEntityDialog() {
  studio.entityDialog = null;
  document.getElementById("eo-entity-dialog")?.classList.add("hidden");
  clearRailPfdFocus();
}

function ensureEntityDialog() {
  const host = document.getElementById("plot-surface") || document.body;
  let dlg = document.getElementById("eo-entity-dialog");
  if (dlg) {
    if (dlg.parentElement !== host) host.appendChild(dlg);
    return dlg;
  }
  dlg = document.createElement("div");
  dlg.id = "eo-entity-dialog";
  dlg.className = "hidden";
  dlg.setAttribute("role", "dialog");
  dlg.setAttribute("aria-label", "EO Entity Parameters");
  host.appendChild(dlg);

  window.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && studio.entityDialog) {
      e.stopPropagation();
      closeEntityDialog();
    }
  }, true);
  return dlg;
}

function renderEntityDialogBody() {
  const dlg = document.getElementById("eo-entity-dialog");
  if (!dlg || !studio.entityDialog) return;
  const { kind, id, sec, highlightVarId } = studio.entityDialog;
  const filter = { kind, id };
  const vars = studio.allVars.filter((v) => varMatchesEntity(v, filter));
  const specVars = vars.filter((v) => v.pinned);
  const calcVars = vars.filter((v) => !v.pinned);
  const watchSet = new Set(studio.watchOrder || []);
  const expanded = getExpandedStreams();

  const rowHtml = (v) => {
    const wid = "eo:" + v.id;
    const starred = watchSet.has(wid);
    const hl = highlightVarId === wid ? " is-highlighted" : "";
    const zeroCls = (/\.z\./i.test(v.id) && Math.abs(v.value) < 1e-6) ? " eo-var-zero" : "";
    const valStr = UnitRegistry.formatValue(v.id, v.value, v.unit);
    return `
      <div class="eo-dlg-row${hl}${zeroCls}" data-dlg-var="${v.id}" data-watch-id="${wid}" draggable="true">
        <span class="eo-dlg-lbl" title="${v.id} — drag onto X, Y, Slice, or Watch">${UnitRegistry.shortVarLabel(v.id)}</span>
        <button type="button" class="eo-dlg-val mono" data-dlg-edit="${v.id}" title="${v.pinned ? "Click to edit inline" : "Calculated — click to swap to Specified"}">${valStr}</button>
        <button type="button" class="eo-rail-act" data-dlg-assign="${v.id}" title="Assign role">⋯</button>
        <button type="button" class="eo-rail-star ${starred ? "starred" : ""}" data-dlg-star="${wid}" title="${starred ? "Remove from Watch" : "Add to Watch"}">${starred ? "★" : "☆"}</button>
      </div>
    `;
  };

  const renderColHtml = (colVars, colKey) => {
    if (!colVars.length) return `<div class="eo-rail-empty">None</div>`;
    if (kind === "stream") {
      return sortStreamVars(colVars).map(rowHtml).join("");
    }
    const { unitVars, streams, stages } = groupVarsForHierarchy(colVars);
    const parts = [];
    for (const v of unitVars) parts.push(rowHtml(v));
    for (const st of streams) {
      const sKey = `dlg:${id}:${colKey}:${st.key}`;
      const isOpen = expanded.has(sKey) || (highlightVarId && st.vars.some((v) => ("eo:" + v.id) === highlightVarId));
      parts.push(`
        <div class="eo-stream-group">
          <button type="button" class="eo-stream-hdr" data-dlg-toggle="${sKey}">
            <span class="eo-stream-hdr-left"><span class="eo-stream-caret">${isOpen ? "▾" : "▸"}</span><span>${st.label}</span><span class="text-[9.5px] text-slate-400">(${st.vars.length})</span></span>
            <span class="eo-stream-flow mono">${st.flowText || ""}</span>
          </button>
          ${isOpen ? `<div class="eo-stream-children">${st.vars.map(rowHtml).join("")}</div>` : ""}
        </div>
      `);
    }
    for (const sg of stages) {
      const sgKey = `dlg:${id}:${colKey}:${sg.key}`;
      const isOpen = expanded.has(sgKey) || (highlightVarId && sg.vars.some((v) => ("eo:" + v.id) === highlightVarId));
      parts.push(`
        <div class="eo-stream-group">
          <button type="button" class="eo-stream-hdr" data-dlg-toggle="${sgKey}">
            <span class="eo-stream-hdr-left"><span class="eo-stream-caret">${isOpen ? "▾" : "▸"}</span><span>${sg.label}</span></span>
            <span class="eo-stream-flow mono">${sg.vars.length}</span>
          </button>
          ${isOpen ? `<div class="eo-stream-children">${sg.vars.map(rowHtml).join("")}</div>` : ""}
        </div>
      `);
    }
    return parts.join("");
  };

  dlg.innerHTML = `
    <div class="eo-dlg-head">
      <span class="font-bold text-xs">${kind === "stream" ? `Stream ${id.toUpperCase()}` : `Unit ${id}`} <span class="mono text-[10px] text-slate-500">· ${formatSecBadge(sec)}</span></span>
      <button type="button" class="eo-st-btn eo-st-btn-sm" id="eo-dlg-close">Back to Plots ×</button>
    </div>
    <div class="eo-dlg-cols">
      <div class="eo-dlg-col">
        <div class="eo-dlg-col-hdr">Specified (${specVars.length})</div>
        <div class="eo-dlg-list">${renderColHtml(specVars, "spec")}</div>
      </div>
      <div class="eo-dlg-col">
        <div class="eo-dlg-col-hdr">Calculated (${calcVars.length})</div>
        <div class="eo-dlg-list">${renderColHtml(calcVars, "calc")}</div>
      </div>
    </div>
  `;

  dlg.querySelector("#eo-dlg-close")?.addEventListener("click", closeEntityDialog);
  dlg.querySelectorAll("[data-dlg-toggle]").forEach((btn) => {
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      const k = btn.dataset.dlgToggle;
      if (expanded.has(k)) expanded.delete(k);
      else expanded.add(k);
      renderEntityDialogBody();
    });
  });
  dlg.querySelectorAll(".eo-dlg-row[draggable='true']").forEach((r) => {
    r.addEventListener("dragstart", (e) => {
      if (!e.dataTransfer) return;
      e.dataTransfer.setData("text/x-eo-var", r.dataset.dlgVar);
      e.dataTransfer.setData("text/x-eo-watch-id", r.dataset.watchId);
      e.dataTransfer.effectAllowed = "copyMove";
    });
  });
  dlg.querySelectorAll("[data-dlg-star]").forEach((btn) => {
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      toggleWatchItem(btn.dataset.dlgStar, e);
    });
  });
  dlg.querySelectorAll("[data-dlg-edit]").forEach((btn) => {
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      startInlineVarEdit(btn, btn.dataset.dlgEdit, { rowEl: btn.closest(".eo-dlg-row") });
    });
  });
  dlg.querySelectorAll("[data-dlg-assign]").forEach((btn) => {
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      openRoleMenu(btn.dataset.dlgAssign, btn);
    });
  });
}

function openEntityDialog(info) {
  const dlg = ensureEntityDialog();
  studio.entityDialog = { ...info };
  dlg.classList.remove("hidden");
  renderEntityDialogBody();
}

function wireLaunchedPfdEntityClicks() {
  const pane = document.getElementById("pfd-pane");
  if (!pane || pane.dataset.eoEntityWired) return;
  pane.dataset.eoEntityWired = "1";
  pane.addEventListener("click", (e) => {
    if (!document.body.classList.contains("eo-custom-launched")) return;
    const uEl = e.target.closest(".pfd-unit[data-unit]");
    const pEl = e.target.closest(".pfd-pipe[data-sid], .pfd-stream-hit[data-sid], .pfd-mini-pipe-hit[data-sid]");
    if (!uEl && !pEl) return;
    e.stopPropagation();
    clearRailPfdFocus();
    if (uEl) {
      const uid = uEl.dataset.unit;
      const sec = UNIT_TO_SECTION[uid] || "secB";
      bridge()?.setPfdView?.(sec);
      bridge()?.jumpToUnit?.(uid);
      requestAnimationFrame(() => {
        const focusedU = pane.querySelector(`#pfd-svg-stage .pfd-unit[data-unit="${uid}"]`) || uEl;
        focusedU.classList.add("eo-pfd-rail-focus");
        openEntityDialog({ kind: "unit", id: uid, sec, highlightVarId: null });
      });
    } else if (pEl) {
      const sid = pEl.dataset.sid;
      const num = Number(sid.replace(/\D/g, ""));
      const sec = num <= 15 ? "secA" : num <= 28 ? "secB" : "secC";
      bridge()?.setPfdView?.(sec);
      bridge()?.jumpToStream?.(sid);
      requestAnimationFrame(() => {
        const focusedP = pane.querySelector(`#pfd-svg-stage .pfd-pipe[data-sid="${sid}"]`) || pEl;
        focusedP.classList.add("eo-pfd-rail-focus");
        openEntityDialog({ kind: "stream", id: sid, sec, highlightVarId: null });
        updatePfdLiveCallout(focusedP, sid.toUpperCase());
      });
    }
  }, true);
}

// =========================================================================
// Click-to-Assign Fallback for Plant Metrics & Per-Plot Drag-and-Drop
// =========================================================================
function openMetricAssignMenu(metricId, anchorEl) {
  const menu = document.getElementById("eo-role-menu");
  if (!menu) return;
  const m = PLANT_METRICS.find((x) => x.id === metricId);
  menu.innerHTML = `
    <div class="eo-rm-head">
      <span class="eo-rm-title">${m ? m.label : metricId}</span>
      <button type="button" class="eo-st-btn eo-st-btn-sm" id="eo-rm-close">Close</button>
    </div>
    <div class="eo-rm-actions">
      ${[0, 1, 2, 3].map((slot) => `<button type="button" class="eo-rm-btn" data-m-plot="${slot}">Plot ${slot + 1}</button>`).join("")}
      <button type="button" class="eo-rm-btn" data-m-axis="x">X Axis</button>
      <button type="button" class="eo-rm-btn" data-m-axis="y">Y Axis</button>
    </div>
    <div class="eo-rm-note">Assign Plant Metric directly to a plot slot or its mapped control axis.</div>
  `;
  positionMenuNear(menu, anchorEl);
  menu.querySelector("#eo-rm-close")?.addEventListener("click", closeRoleMenu);
  menu.querySelectorAll("[data-m-plot]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const slot = Number(btn.dataset.mPlot);
      studio.plotOutputs[slot] = metricId;
      markConfigDirty();
      persistDraft();
      closeRoleMenu();
      refreshLaunchedWorkbench();
      showToast(`Assigned ${m?.short || metricId} to Plot ${slot + 1}`);
    });
  });
  menu.querySelectorAll("[data-m-axis]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      await assignChipToAxis(metricId, btn.dataset.mAxis, anchorEl);
      closeRoleMenu();
    });
  });
}

function wirePlotCardDropTargets() {
  const surf = document.getElementById("plot-surface");
  if (!surf || surf.dataset.eoCardDropWired) return;
  surf.dataset.eoCardDropWired = "1";

  surf.addEventListener("dragover", (e) => {
    if (!document.body.classList.contains("eo-custom-launched")) return;
    if (!e.dataTransfer?.types?.includes("text/x-eo-var") && !e.dataTransfer?.types?.includes("text/x-plant-metric") && !e.dataTransfer?.types?.includes("text/x-kpi-id")) return;
    e.preventDefault();
    const card = e.target.closest(".plot-card[data-slot]");
    surf.querySelectorAll(".plot-card.kpi-drop-hover").forEach((el) => {
      if (el !== card) el.classList.remove("kpi-drop-hover");
    });
    if (card) card.classList.add("kpi-drop-hover");
  });
  surf.addEventListener("dragleave", (e) => {
    const card = e.target.closest(".plot-card[data-slot]");
    if (card && !card.contains(e.relatedTarget)) card.classList.remove("kpi-drop-hover");
  });
  surf.addEventListener("drop", (e) => {
    if (!document.body.classList.contains("eo-custom-launched")) return;
    const eoVar = e.dataTransfer?.getData("text/x-eo-var");
    const metricId = e.dataTransfer?.getData("text/x-plant-metric") || e.dataTransfer?.getData("text/x-kpi-id");
    if (!eoVar && !metricId) return;
    e.preventDefault();
    e.stopPropagation();
    const card = e.target.closest(".plot-card[data-slot]");
    surf.querySelectorAll(".plot-card.kpi-drop-hover").forEach((el) => el.classList.remove("kpi-drop-hover"));
    const slotIdx = card ? Number(card.dataset.slot) : 0;
    const targetId = eoVar ? ("eo:" + eoVar) : metricId;
    studio.plotOutputs[slotIdx] = targetId;
    if (eoVar && !studio.selectedKpis.includes(targetId)) studio.selectedKpis.push(targetId);
    markConfigDirty();
    persistDraft();
    refreshLaunchedWorkbench();
    showToast(`Assigned ${eoVar ? UnitRegistry.shortVarLabel(eoVar) : metricId} to Plot ${slotIdx + 1}`);
  });
}

// =========================================================================
// Main Workbench Plot Builder (Item 5)
// =========================================================================
function ensureWorkbenchPlotBuilder() {
  const pane = document.getElementById("plots-pane");
  if (!pane) return null;
  let bar = document.getElementById("eo-wb-plot-builder");
  if (!bar) {
    bar = document.createElement("div");
    bar.id = "eo-wb-plot-builder";
    bar.setAttribute("aria-label", "Advanced EO Plot Builder");
    const ribbon = document.getElementById("kpi-ribbon");
    if (ribbon) pane.insertBefore(bar, ribbon);
    else pane.prepend(bar);
  }
  return bar;
}

function makeFloatingDraggable(el, { threshold = 5, padding = 10 } = {}) {
  if (!el || el.dataset.dragAnywhereWired) return;
  el.dataset.dragAnywhereWired = "1";
  let state = null;
  el.addEventListener("pointerdown", (e) => {
    if (e.button !== 0) return;
    if (e.target.closest("button, a, input, select, textarea, [contenteditable], label, summary, .eo-rail-slider")) return;
    // Ignore native scrollbar hits on scrollable containers
    const targetEl = e.target;
    if (targetEl && targetEl.scrollHeight > targetEl.clientHeight && e.offsetX > targetEl.clientWidth) return;
    const r = el.getBoundingClientRect();
    state = {
      id: e.pointerId,
      x0: e.clientX,
      y0: e.clientY,
      dx: e.clientX - r.left,
      dy: e.clientY - r.top,
      active: false,
    };
  });
  window.addEventListener("pointermove", (e) => {
    if (!state || e.pointerId !== state.id) return;
    if (!state.active) {
      if (Math.hypot(e.clientX - state.x0, e.clientY - state.y0) < threshold) return;
      state.active = true;
      el.classList.add("eo-dragging-popup");
    }
    const mw = el.offsetWidth || 220;
    const mh = el.offsetHeight || 120;
    const left = Math.max(padding, Math.min(window.innerWidth - mw - padding, e.clientX - state.dx));
    const top = Math.max(padding, Math.min(window.innerHeight - mh - padding, e.clientY - state.dy));
    el.style.left = `${Math.round(left)}px`;
    el.style.top = `${Math.round(top)}px`;
    el.style.right = "auto";
    el.style.bottom = "auto";
  });
  const end = (e) => {
    if (!state || (e && e.pointerId !== state.id)) return;
    el.classList.remove("eo-dragging-popup");
    state = null;
  };
  window.addEventListener("pointerup", end);
  window.addEventListener("pointercancel", end);
}

function renderWorkbenchPlotBuilder() {
  const bar = ensureWorkbenchPlotBuilder();
  if (!bar) return;
  const needY = studio.templateTier >= 2;
  const needSlice = studio.templateTier >= 3;
  const shortTplLabels = {
    1: "1-Var Curves",
    2: "2-Var Contours",
    3: "3-Var + Slice",
    4: "4-Var Regimes",
    5: "5-Var Matrix",
  };
  const axisOpts = (cur) => {
    const eoOpt = cur && cur.isEo ? `<option value="${cur.key}" selected>${cur.key}</option>` : "";
    return eoOpt + STANDARD_AXES.map((a) => `<option value="${a.key}" ${cur && a.key === cur.key ? "selected" : ""}>${a.label}</option>`).join("");
  };
  const starterOpts = [
    `<option value="">Starter Preset / Case…</option>`,
    `<optgroup label="Spec Presets">`,
    ...SPEC_PRESETS.map((p) => `<option value="preset:${p.id}" ${studio.presetId === p.id && !studio.importedCaseId ? "selected" : ""}>${p.label}</option>`),
    `</optgroup>`,
    `<optgroup label="Guided Cases (1–20)">`,
    ...CASES_V4.map((c) => `<option value="case:${c.id}" ${studio.importedCaseId === c.id ? "selected" : ""}>${c.id} · ${c.short.replace(/^S\d-\d+\s*·\s*/, "")}</option>`),
    `</optgroup>`,
  ].join("");

  const renderAxisSlot = (role, axisObj, roleCls, roleLabel) => {
    const isAct = studio.activeAxisRole === role;
    const min = axisObj?.min ?? 0;
    const max = axisObj?.max ?? 100;
    const step = axisObj?.step ?? 1;
    const curVal = bridge()?.getAxisValue?.(role) ?? axisObj?.base ?? min;
    const valStr = Number.isFinite(curVal) ? String(Number(curVal.toPrecision(4))) : "";
    return `
      <div class="eo-wb-pb-slot${!axisObj ? " eo-slot-empty" : ""}${isAct ? " is-active-axis" : ""}" data-drop-role="${role}" data-select-axis="${role}" title="Drop Specified variable here for ${roleLabel} axis · Click to drive Watch sliders">
        <span class="eo-role-tag ${roleCls}">${roleLabel}</span>
        ${axisObj ? `
          <select class="eo-wb-pb-select" data-wb-axis="${role}" aria-label="${roleLabel} axis">${axisOpts(axisObj)}</select>
          <input type="range" class="eo-wb-axis-slider" data-wb-slider="${role}" min="${min}" max="${max}" step="${step}" value="${curVal}" aria-label="${roleLabel} value" />
          <span class="eo-wb-axis-val mono" data-wb-readout="${role}">${valStr}${axisObj.unit ? " " + axisObj.unit : ""}</span>
        ` : `<span class="eo-slot-empty-hint">Drop Specified variable</span>`}
      </div>
    `;
  };

  bar.innerHTML = `
    <div class="eo-wb-pb-row" style="justify-content: space-between;">
      <div class="eo-wb-pb-templates" role="group" aria-label="Plot templates">
        ${PLOT_TEMPLATES.map((t) => `<button type="button" class="eo-wb-pb-tpl ${studio.templateTier === t.tier ? "active" : ""}" data-wb-tpl="${t.tier}" title="${t.desc}">${shortTplLabels[t.tier]}</button>`).join("")}
      </div>
      <div class="flex items-center gap-1.5 flex-wrap">
        <select class="eo-wb-pb-select" id="eo-wb-starter-select" aria-label="Load starter preset or case">${starterOpts}</select>
      </div>
    </div>
    <div class="eo-wb-pb-row eo-wb-axes-row">
      ${renderAxisSlot("x", studio.xAxis, "", "X")}
      ${needY ? renderAxisSlot("y", studio.yAxis, "role-y", "Y") : ""}
      ${needSlice ? renderAxisSlot("slice", studio.sliceAxis, "role-slice", "Slice") : ""}
      <span class="eo-wb-dnd-hint" id="eo-wb-axis-hint">Drop Specified variable onto X, Y, or Slice</span>
    </div>
  `;

  bar.querySelectorAll("[data-select-axis]").forEach((slot) => {
    slot.addEventListener("click", (e) => {
      if (e.target.closest("select, input")) return;
      const role = slot.dataset.selectAxis;
      if (studio.activeAxisRole !== role) {
        studio.activeAxisRole = role;
        renderWorkbenchPlotBuilder();
        schedule1DSweep();
      }
    });
  });

  bar.querySelectorAll("[data-wb-slider]").forEach((sl) => {
    sl.addEventListener("input", () => {
      const role = sl.dataset.wbSlider;
      const val = Number(sl.value);
      const ax = role === "x" ? studio.xAxis : role === "y" ? studio.yAxis : studio.sliceAxis;
      const ro = bar.querySelector(`[data-wb-readout="${role}"]`);
      if (ro && ax) ro.textContent = `${Number(val.toPrecision(4))}${ax.unit ? " " + ax.unit : ""}`;
      bridge()?.setAxisValue?.(role, val);
    });
    sl.addEventListener("change", () => {
      studio.activeAxisRole = sl.dataset.wbSlider;
      schedule1DSweep();
    });
  });

  bar.querySelectorAll("[data-wb-tpl]").forEach((btn) => {
    btn.addEventListener("click", () => {
      studio.templateTier = Number(btn.dataset.wbTpl);
      if (studio.templateTier >= 2 && !studio.yAxis) studio.yAxis = { ...STANDARD_AXES[1] };
      if (studio.templateTier >= 3 && !studio.sliceAxis) studio.sliceAxis = { ...STANDARD_AXES[8] };
      markConfigDirty();
      refreshLaunchedWorkbench();
    });
  });
  bar.querySelector("#eo-wb-starter-select")?.addEventListener("change", async (e) => {
    const val = e.target.value;
    if (!val) return;
    if (val.startsWith("preset:")) {
      studio.importedCaseId = "";
      await applyPreset(val.slice(7));
      if (studio.launched && !studio.open) refreshLaunchedWorkbench();
    } else if (val.startsWith("case:")) {
      const c = CASES_V4.find((x) => x.id === val.slice(5));
      if (c) {
        studio.importedCaseId = c.id;
        studio.scenarioName = `${c.id} Custom`;
        studio.templateTier = c.tier;
        studio.xAxis = c.x ? { ...c.x } : { ...STANDARD_AXES[0] };
        studio.yAxis = c.y ? { ...c.y } : null;
        studio.sliceAxis = c.slice ? { ...c.slice } : null;
        if (c.colAxis) studio.colAxis = { ...c.colAxis, stops: [...c.colAxis.stops] };
        if (c.rowAxis) studio.rowAxis = { ...c.rowAxis, stops: [...c.rowAxis.stops] };
        if (Array.isArray(c.defaultPins) && c.defaultPins.length) {
          studio.plotOutputs = [...c.defaultPins];
          while (studio.plotOutputs.length < 4) studio.plotOutputs.push("margin");
        }
        refreshLaunchedWorkbench();
      }
    }
  });
  bar.querySelectorAll("[data-wb-axis]").forEach((sel) => {
    sel.addEventListener("change", () => {
      const role = sel.dataset.wbAxis;
      const spec = STANDARD_AXES.find((a) => a.key === sel.value);
      if (!spec) return;
      if (role === "x") studio.xAxis = { ...spec };
      else if (role === "y") studio.yAxis = { ...spec };
      else if (role === "slice") studio.sliceAxis = { ...spec };
      studio.activeAxisRole = role;
      markConfigDirty();
      refreshLaunchedWorkbench();
      schedule1DSweep();
    });
  });

  // Wire drop zones inside plot builder bar (Issue 11: Specified-only X, Y, Slice)
  bar.querySelectorAll("[data-drop-role]").forEach((zone) => {
    const role = zone.dataset.dropRole;
    zone.addEventListener("dragover", (e) => {
      const types = e.dataTransfer?.types || [];
      if (!types.includes("text/x-eo-var") && !types.includes("text/x-plant-metric") && !types.includes("text/x-kpi-id")) return;
      e.preventDefault();
      zone.classList.add("eo-drop-active");
    });
    zone.addEventListener("dragleave", () => zone.classList.remove("eo-drop-active"));
    zone.addEventListener("drop", (e) => {
      e.preventDefault();
      zone.classList.remove("eo-drop-active");
      const eoVar = e.dataTransfer?.getData("text/x-eo-var");
      const metricId = e.dataTransfer?.getData("text/x-plant-metric") || e.dataTransfer?.getData("text/x-kpi-id");
      if (role === "x" || role === "y" || role === "slice") {
        if (metricId && !eoVar) {
          const msg = "Only Specified variables can be assigned to X, Y, or Slice — swap it to Specified first.";
          const hint = bar.querySelector("#eo-wb-axis-hint");
          if (hint) { hint.textContent = msg; hint.classList.add("is-err"); }
          showToast(msg, "warn");
          return;
        }
        if (eoVar) {
          const meta = getVarMeta(eoVar);
          if (!meta.pinned) {
            const msg = "Only Specified variables can be assigned to X, Y, or Slice — swap it to Specified first.";
            const hint = bar.querySelector("#eo-wb-axis-hint");
            if (hint) { hint.textContent = msg; hint.classList.add("is-err"); }
            showToast(msg, "warn");
            return;
          }
          assignVariableRole(eoVar, role, zone);
          studio.activeAxisRole = role;
          schedule1DSweep();
        }
      }
    });
  });
}

// =========================================================================
// Right-Click Draggable Quick-Consult Pop-up (Item 6 — Advanced Mode only)
// =========================================================================
function isAdvancedActive() {
  return document.body.classList.contains("eo-studio-open") || document.body.classList.contains("eo-advanced-on");
}

function closeConsultPopover() {
  studio.consultOpen = false;
  studio.consultKey = null;
  const pop = document.getElementById("eo-consult-popover");
  if (pop) pop.classList.add("hidden");
}

function ensureConsultPopover() {
  let pop = document.getElementById("eo-consult-popover");
  if (pop) return pop;
  pop = document.createElement("div");
  pop.id = "eo-consult-popover";
  pop.className = "hidden";
  pop.setAttribute("role", "dialog");
  pop.setAttribute("aria-label", "Quick Consult Details");
  document.body.appendChild(pop);

  // Drag from anywhere inside floating pop-up (Issue 17)
  makeFloatingDraggable(pop);
  return pop;
}

function resolveConsultTarget(el) {
  if (!el || !el.closest) return null;
  const varRow = el.closest(".eo-var-row[data-var-id]");
  if (varRow) return { key: "var:" + varRow.dataset.varId, type: "var", id: varRow.dataset.varId };
  const roleChip = el.closest(".eo-role-chip[data-role-chip], [data-eo-chip-id]");
  if (roleChip) {
    const cid = roleChip.dataset.roleChip || roleChip.dataset.eoChipId;
    if (cid) return { key: "var:" + cid, type: "var", id: cid };
  }
  const kpiChip = el.closest(".kpi-chip[data-var-id]");
  if (kpiChip) {
    const kid = kpiChip.dataset.varId;
    if (kid.startsWith("eo:")) return { key: "var:" + kid.slice(3), type: "var", id: kid.slice(3) };
    return { key: "kpi:" + kid, type: "kpi", id: kid };
  }
  const unitEl = el.closest(".pfd-unit[data-unit]");
  if (unitEl) return { key: "unit:" + unitEl.dataset.unit, type: "unit", id: unitEl.dataset.unit };
  const pipeEl = el.closest(".pfd-pipe[data-sid], .pfd-stream-hit[data-sid]");
  if (pipeEl) return { key: "stream:" + pipeEl.dataset.sid, type: "stream", id: pipeEl.dataset.sid };
  return null;
}

function openConsultPopover(target, x, y) {
  if (!target) return;
  if (studio.consultOpen && studio.consultKey === target.key) {
    closeConsultPopover();
    return;
  }
  const pop = ensureConsultPopover();
  let title = target.id;
  let rows = [];
  if (target.type === "var") {
    const m = getVarMeta(target.id);
    title = target.id;
    rows = [
      ["Value", UnitRegistry.formatValue(m.id, m.value, m.unit)],
      ["Status", m.pinned ? "Specified" : "Calculated"],
      ["Unit", varUnitTag(m) || m.owner || "plant"],
      ["Section", varSection(m).toUpperCase()],
      ["Unit (SI)", m.unit || "—"],
    ];
  } else if (target.type === "kpi") {
    const k = kpiDefById(target.id);
    const v = bridge()?.getVar?.(target.id);
    const val = v && bridge()?.evalVar ? bridge().evalVar(v) : NaN;
    title = k ? k.label : target.id;
    rows = [
      ["ID", target.id],
      ["Value", Number.isFinite(val) && v ? (bridge()?.fmtVar?.(v, val) || String(val)) : "—"],
      ["Unit", k?.unitId || "plant"],
      ["Type", "Derived Plant Metric"],
    ];
  } else if (target.type === "unit") {
    title = `Unit ${target.id}`;
    rows = [
      ["Section", (UNIT_TO_SECTION[target.id] || "—").toUpperCase()],
      ["Left-click", "Filter / select"],
      ["Right-click", "Toggle details"],
    ];
  } else if (target.type === "stream") {
    title = `Stream ${target.id.toUpperCase()}`;
    const sample = studio.allVars.filter((v) => v.id.startsWith(target.id + "."));
    rows = sample.slice(0, 5).map((v) => [v.id, UnitRegistry.formatValue(v.id, v.value, v.unit)]);
    if (!rows.length) rows = [["Stream ID", target.id], ["Left-click", "Select stream"]];
  }
  pop.innerHTML = `
    <div class="eo-consult-head" title="Drag anywhere inside card to reposition">
      <span class="eo-consult-title">${title}</span>
      <button type="button" class="eo-st-btn eo-st-btn-sm" id="eo-consult-close" aria-label="Close">×</button>
    </div>
    <div class="eo-consult-body">
      ${rows.map(([k, v]) => `<div class="eo-consult-row"><span>${k}</span><b>${v}</b></div>`).join("")}
    </div>
    <div class="eo-consult-foot">Click outside, ×, or Esc to close.</div>
  `;
  pop.querySelector("#eo-consult-close")?.addEventListener("click", closeConsultPopover);
  pop.classList.remove("hidden");
  const mw = pop.offsetWidth || 260;
  const mh = pop.offsetHeight || 160;
  const left = Math.max(8, Math.min(window.innerWidth - mw - 8, x + 10));
  const top = Math.max(8, Math.min(window.innerHeight - mh - 8, y + 10));
  pop.style.left = `${Math.round(left)}px`;
  pop.style.top = `${Math.round(top)}px`;
  studio.consultOpen = true;
  studio.consultKey = target.key;
}

function wireConsultPopover() {
  if (document.documentElement.dataset.eoConsultWired) return;
  document.documentElement.dataset.eoConsultWired = "1";

  document.addEventListener("contextmenu", (e) => {
    if (!isAdvancedActive()) return;
    const target = resolveConsultTarget(e.target);
    if (target) {
      e.preventDefault();
      e.stopPropagation();
      openConsultPopover(target, e.clientX, e.clientY);
      return;
    }
    if (studio.consultOpen) {
      e.preventDefault();
      closeConsultPopover();
    }
    // Otherwise let native context menu work (copy/paste, DevTools)
  });

  document.addEventListener("pointerdown", (e) => {
    if (studio.consultOpen && e.button === 0) {
      const pop = document.getElementById("eo-consult-popover");
      if (pop && !pop.contains(e.target)) closeConsultPopover();
    }
  });

  window.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && studio.consultOpen) {
      e.preventDefault();
      e.stopPropagation();
      closeConsultPopover();
    }
  }, true);

  // Touch long-press fallback for iPad (520ms)
  let lpTimer = null;
  let lpStart = null;
  document.addEventListener("pointerdown", (e) => {
    if (e.pointerType !== "touch" || !isAdvancedActive()) return;
    const target = resolveConsultTarget(e.target);
    if (!target) return;
    lpStart = { x: e.clientX, y: e.clientY };
    clearTimeout(lpTimer);
    lpTimer = setTimeout(() => {
      openConsultPopover(target, lpStart.x, lpStart.y);
      lpStart = null;
    }, 520);
  });
  document.addEventListener("pointermove", (e) => {
    if (!lpStart) return;
    if (Math.hypot(e.clientX - lpStart.x, e.clientY - lpStart.y) > 8) {
      clearTimeout(lpTimer);
      lpStart = null;
    }
  });
  const clearLp = () => { clearTimeout(lpTimer); lpStart = null; };
  document.addEventListener("pointerup", clearLp);
  document.addEventListener("pointercancel", clearLp);
}

// Wire launched-workbench drag-and-drop drop zones for R4-4
function wireLiveWorkbenchDropZones() {
  const map = [
    ["x-ctrl-wrap", "x"],
    ["y-ctrl-wrap", "y"],
    ["slice-ctrl-wrap", "slice"],
    ["plot-surface", "plot"],
  ];
  for (const [elId, role] of map) {
    const el = document.getElementById(elId);
    if (!el || el.dataset.eoDropWired) continue;
    el.dataset.eoDropWired = "1";
    el.addEventListener("dragover", (e) => {
      if (!document.body.classList.contains("eo-advanced-on")) return;
      if (!e.dataTransfer.types.includes("text/x-eo-var") && !e.dataTransfer.types.includes("text/x-kpi-id")) return;
      e.preventDefault();
      el.classList.add("eo-drop-active");
    });
    el.addEventListener("dragleave", () => el.classList.remove("eo-drop-active"));
    el.addEventListener("drop", (e) => {
      el.classList.remove("eo-drop-active");
      const varId = e.dataTransfer.getData("text/x-eo-var");
      const kpiId = e.dataTransfer.getData("text/x-kpi-id");
      if (varId) assignVariableRole(varId, role, el);
      else if (kpiId && role === "plot") {
        studio.plotOutputs[0] = kpiId;
        refreshLaunchedWorkbench();
      }
    });
  }
  // Allow dragging KPI chips from #kpi-ribbon in Advanced Mode
  document.addEventListener("dragstart", (e) => {
    if (!document.body.classList.contains("eo-custom-launched")) return;
    const chip = e.target.closest && e.target.closest(".kpi-chip[data-var-id]");
    if (!chip || !e.dataTransfer) return;
    const vid = chip.dataset.varId;
    if (vid.startsWith("eo:")) e.dataTransfer.setData("text/x-eo-var", vid.slice(3));
    else e.dataTransfer.setData("text/x-kpi-id", vid);
  }, true);
}

async function assignChipToAxis(varId, role, anchorEl) {
  const id = String(varId || "");
  if (id.startsWith("eo:")) {
    await assignVariableRole(id.slice(3), role, anchorEl);
    markConfigDirty();
    if (studio.launched && !studio.open) refreshLaunchedWorkbench();
    return;
  }
  const byKey = STANDARD_AXES.find((a) => a.key === id);
  const kpiMap = {
    hotspot: "T_R403",
    purge: "phi",
    inerts: "phi",
    h2o: "RR",
    steam: "Q_R",
    comp: "P_loop",
    surge: "P_loop",
    conv: "T_R403",
    margin: "P_NG",
    flood: "DF",
  };
  const spec = byKey || STANDARD_AXES.find((a) => a.key === kpiMap[id]) || null;
  if (!spec) {
    showToast(`No sweepable axis mapped for ${id}`, "warn");
    return;
  }
  if (role === "x") studio.xAxis = { ...spec };
  else if (role === "y") {
    studio.yAxis = { ...spec };
    if (studio.templateTier < 2) studio.templateTier = 2;
  } else if (role === "slice") {
    studio.sliceAxis = { ...spec };
    if (studio.templateTier < 3) studio.templateTier = 3;
  }
  markConfigDirty();
  persistDraft();
  refreshLaunchedWorkbench();
  showToast(`Assigned ${spec.label} to ${role.toUpperCase()} axis`);
}

function syncPlotSlotFromWorkbench(slotIdx, varId) {
  if (!Number.isInteger(slotIdx) || slotIdx < 0) return;
  studio.plotOutputs[slotIdx] = varId;
  markConfigDirty();
  persistDraft();
  renderWorkbenchPlotBuilder();
}

function wireUndoShortcut() {
  if (document.documentElement.dataset.eoUndoKeyWired) return;
  document.documentElement.dataset.eoUndoKeyWired = "1";
  document.addEventListener("keydown", (e) => {
    if (e.key !== "u" && e.key !== "U") return;
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const active = document.activeElement;
    if (active) {
      const tag = (active.tagName || "").toUpperCase();
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || active.isContentEditable) return;
    }
    if (!isAdvancedActive()) return;
    if (!studio.history.length) return;
    e.preventDefault();
    undoLastSwap();
  });
}

export const EOStudio = {
  open: openStudio,
  close: exitAdvancedMode,
  isOpen: () => studio.open,
  isLaunched: () => studio.launched,
  applyPreset,
  selectLeftVar,
  selectRightVar,
  openRoleMenu,
  assignVariableRole,
  assignChipToAxis,
  syncPlotSlotFromWorkbench,
  undoLastSwap,
  refreshRailValues,
  focusVariableOnPfd,
  getRoleFor: (varId) => studio.chipRoles[varId] || "watch",
  getRoleLabel: (varId) => ROLE_LABELS[studio.chipRoles[varId] || "watch"] || "Watch",
  getEoKpiValue: (varId) => studio.eoKpiValues.get(varId) || getVarMeta(varId),
  getState: () => studio,
  exportConfig: exportConfigObject,
  importConfig: applyConfigObject,
  launch: launchCustomWorkbench,
  readSavedConfigs,
  ROLE_LABELS,
};

if (typeof window !== "undefined") {
  window.EOStudio = EOStudio;
  const boot = () => {
    wireTopbarCustomControls();
    wireLiveWorkbenchDropZones();
    wireConsultPopover();
    wireUndoShortcut();
  };
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot, { once: true });
  } else {
    boot();
  }
}

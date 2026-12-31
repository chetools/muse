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
const CONFIG_SCHEMA_VERSION = 1;

// Curated key operating levers pinned at top of Left (Pinned) column
const KEY_PINNED_IDS = [
  "reflux_ratio",
  "phi",
  "s20.T",
  "s20.P",
  "s22.T",
  "s23.T",
  "s01.F",
  "s07.F",
  "s14.F",
  "sc_ratio",
  "s01.T",
  "s01.P",
  "s15.T",
  "s15.P",
  "s43.T",
  "s43.P",
];

// Curated high-signal free outputs pinned at top of Right (Calculated) column
const KEY_FREE_IDS = [
  "s43.z.CH3OH",
  "s43.F",
  "s43.z.H2O",
  "s46.z.CH3OH",
  "s46.F",
  "s20.F",
  "s20.z.CH3OH",
  "s19.z.CO2",
  "s19.z.CH4",
  "s19.z.H2",
  "s24.F",
  "s26.F",
  "s27.F",
  "s06.F",
  "s09.F",
  "s15.F",
  "t402.stage01.T",
  "t402.stage15.T",
  "t402.stage30.T",
  "t402.stage42.T",
  "t402.stage43.T",
  "t402.stage45.T",
  "t402.stage45.x_meoh",
  "t402.stage60.T",
  "t402.stage60.V",
];

// Standard plant KPIs matching index.html VARIABLES IDs
const STANDARD_KPIS = [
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

// Curated EO kernel KPIs available in Step 2
const EO_EXTRA_KPIS = [
  { id: "eo:s43.z.CH3OH", varId: "s43.z.CH3OH", label: "Distillate MeOH (EO)", short: "S43 MeOH", unitId: "T-402", kind: "eo" },
  { id: "eo:s43.F", varId: "s43.F", label: "Distillate Flow (EO)", short: "S43 Flow", unitId: "T-402", kind: "eo" },
  { id: "eo:s46.z.CH3OH", varId: "s46.z.CH3OH", label: "Bottoms MeOH (EO)", short: "S46 MeOH", unitId: "T-402", kind: "eo" },
  { id: "eo:s19.z.CO2", varId: "s19.z.CO2", label: "Reactor Feed CO₂ (EO)", short: "S19 CO2", unitId: "R-403", kind: "eo" },
  { id: "eo:s26.F", varId: "s26.F", label: "Purge Gas Flow (EO)", short: "S26 Purge", unitId: "SP-401", kind: "eo" },
  { id: "eo:s27.F", varId: "s27.F", label: "Recycle Flow (EO)", short: "S27 Recyc", unitId: "C-404", kind: "eo" },
  { id: "eo:t402.stage45.x_meoh", varId: "t402.stage45.x_meoh", label: "T-402 Stage 45 x_MeOH", short: "T402 x[45]", unitId: "T-402", kind: "eo" },
  { id: "eo:t402.stage45.T", varId: "t402.stage45.T", label: "T-402 Stage 45 Temp", short: "T402 T[45]", unitId: "T-402", kind: "eo" },
  { id: "eo:t402.stage60.V", varId: "t402.stage60.V", label: "T-402 Boilup Vapor", short: "T402 V[60]", unitId: "T-402", kind: "eo" },
];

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
    badge: "DOF 0 · 114 Base Pins",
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
    desc: "Pin T-402 overhead purity and solve backward for Reflux Ratio.",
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
    desc: "Pin methanol product flow s43.F and solve backward for the paired plant lever (verified live via request_pin).",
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
    desc: "Pin T-402 tray 42 temperature; explore conditioning and adjacent-tray singularity conflicts.",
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
  pin: "Pin",
  lock: "Lock",
};

const client = createSpecSwapClient({
  wasmUrl: new URL("./web/eo_core.wasm", import.meta.url).href,
});

const studio = {
  open: false,
  launched: false,
  initialized: false,
  step: 1, // 1 | 2 | 3
  presetId: "base",
  scenarioName: "Custom EO Scenario",
  allVars: [],
  varsById: new Map(),
  summary: { n_vars: 776, n_eqs: 662, n_pins: 114, dof: 0, converged: true, max_residual: 0, iterations: 0 },
  activeSwap: null,    // { pin_var_id, unpin_var_id, value, log10_kappa, before, after, ... }
  history: [],         // stack of previous swaps for Undo
  selectedOut: null,   // Left (pinned) candidate to release
  selectedIn: null,    // Right (free) candidate to pin
  hoverVarId: null,
  leftFilter: "",
  leftSec: "all",
  rightFilter: "",
  rightSec: "all",
  // Bidirectional filtering maps: varId -> { bucket, elasticity, log10_kappa, reason }
  leftCompat: null,
  rightCompat: null,
  probingLeft: false,
  probingRight: false,
  swapError: "",
  toast: null,         // { msg, kind }
  pfdZoom: 1,
  // Step 2
  selectedKpis: [...SPEC_PRESETS[0].kpis],
  // Step 3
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

function showToast(msg, kind = "info") {
  studio.toast = { msg, kind };
  clearTimeout(toastTimer);
  renderHeaderOnly();
  toastTimer = setTimeout(() => {
    studio.toast = null;
    renderHeaderOnly();
  }, 3600);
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

function persistDraft() {
  try {
    localStorage.setItem(STORAGE_DRAFT_KEY, JSON.stringify(exportConfigObject()));
  } catch (_) {}
}

function exportConfigObject(nameOverride) {
  return {
    version: CONFIG_SCHEMA_VERSION,
    schema: "eo-workbench-config-v1",
    name: nameOverride || studio.scenarioName || "Custom EO Scenario",
    savedAt: new Date().toISOString(),
    presetId: studio.presetId,
    swap: studio.activeSwap ? {
      pin_var_id: studio.activeSwap.pin_var_id,
      unpin_var_id: studio.activeSwap.unpin_var_id,
      value: studio.activeSwap.value,
    } : null,
    kpis: [...studio.selectedKpis],
    templateTier: studio.templateTier,
    xAxis: studio.xAxis ? { ...studio.xAxis } : null,
    yAxis: studio.yAxis ? { ...studio.yAxis } : null,
    sliceAxis: studio.sliceAxis ? { ...studio.sliceAxis } : null,
    colAxis: studio.colAxis ? { ...studio.colAxis, stops: [...(studio.colAxis.stops || [])] } : null,
    rowAxis: studio.rowAxis ? { ...studio.rowAxis, stops: [...(studio.rowAxis.stops || [])] } : null,
    plotOutputs: [...studio.plotOutputs],
    watchChips: [...studio.watchChips],
    chipRoles: { ...studio.chipRoles },
  };
}

function validateConfigObject(obj) {
  if (!obj || typeof obj !== "object") return "Config must be a JSON object.";
  if (obj.version !== CONFIG_SCHEMA_VERSION) return `Unsupported config version (${obj.version}). Expected ${CONFIG_SCHEMA_VERSION}.`;
  if (!Array.isArray(obj.kpis) || obj.kpis.length !== 10) return "Config must contain exactly 10 KPIs.";
  if (!Number.isInteger(obj.templateTier) || obj.templateTier < 1 || obj.templateTier > 5) return "templateTier must be an integer 1..5.";
  if (!obj.xAxis || !obj.xAxis.key) return "Config must specify a valid xAxis.";
  return null;
}

async function applyConfigObject(cfg, { quiet = false } = {}) {
  const err = validateConfigObject(cfg);
  if (err) {
    showToast(err, "bad");
    return false;
  }
  await ensureInit();
  studio.scenarioName = String(cfg.name || "Custom EO Scenario");
  studio.presetId = cfg.presetId || "base";
  studio.selectedKpis = [...cfg.kpis];
  studio.templateTier = cfg.templateTier;
  studio.xAxis = { ...cfg.xAxis };
  studio.yAxis = cfg.yAxis ? { ...cfg.yAxis } : null;
  studio.sliceAxis = cfg.sliceAxis ? { ...cfg.sliceAxis } : null;
  if (cfg.colAxis) studio.colAxis = { ...cfg.colAxis, stops: [...(cfg.colAxis.stops || [0, 50, 85])] };
  if (cfg.rowAxis) studio.rowAxis = { ...cfg.rowAxis, stops: [...(cfg.rowAxis.stops || [650, 765, 835])] };
  studio.plotOutputs = Array.isArray(cfg.plotOutputs) && cfg.plotOutputs.length === 4 ? [...cfg.plotOutputs] : ["margin", "hotspot", "inerts", "conv"];
  studio.watchChips = Array.isArray(cfg.watchChips) ? [...cfg.watchChips] : [];
  studio.chipRoles = cfg.chipRoles && typeof cfg.chipRoles === "object" ? { ...cfg.chipRoles } : {};
  studio.selectedOut = null;
  studio.selectedIn = null;
  studio.leftCompat = null;
  studio.rightCompat = null;
  studio.swapError = "";
  unpinCache.clear();

  if (cfg.swap && cfg.swap.pin_var_id && cfg.swap.unpin_var_id) {
    const res = await applySwapToKernel(cfg.swap.pin_var_id, cfg.swap.unpin_var_id, cfg.swap.value, { recordHistory: false });
    if (!res.ok) {
      showToast("Config loaded, swap failed: " + res.error, "warn");
    }
  } else {
    await resetKernelToBase({ quiet: true });
  }
  persistDraft();
  renderStudio();
  if (!quiet) showToast(`Loaded "${studio.scenarioName}"`);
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

async function resetKernelToBase({ quiet = false } = {}) {
  const res = await client.resetBase();
  if (res && res.ok) {
    syncVarsFromKernel(res.variables, res);
    studio.activeSwap = null;
    studio.history = [];
    studio.selectedOut = null;
    studio.selectedIn = null;
    studio.leftCompat = null;
    studio.rightCompat = null;
    studio.swapError = "";
    unpinCache.clear();
    setActiveSwap(null);
    if (!quiet) showToast("Reset to base EO specification (DOF = 0)");
    renderStudio();
  }
}

async function applySwapToKernel(pinVarId, unpinVarId, targetValOpt, { recordHistory = true } = {}) {
  const beforeVars = {
    pin: getVarMeta(pinVarId).value,
    unpin: getVarMeta(unpinVarId).value,
    pinUnit: getVarMeta(pinVarId).unit,
    unpinUnit: getVarMeta(unpinVarId).unit,
  };
  const val = Number.isFinite(targetValOpt) ? targetValOpt : beforeVars.pin;
  const res = await client.commitSwap({
    pin_var_id: pinVarId,
    unpin_var_id: unpinVarId,
    value: val,
    pins: [],
    includeVars: true,
  });
  if (!res.ok) {
    studio.swapError = res.error || `Swap rejected: ${unpinVarId} ↔ ${pinVarId}`;
    renderDetailsPanel();
    return res;
  }
  if (recordHistory && studio.activeSwap) {
    studio.history.push({ ...studio.activeSwap });
  } else if (recordHistory) {
    studio.history.push(null); // sentinel for base
  }

  let logKBefore = studio.activeSwap ? studio.activeSwap.log10_kappa : 3.05;
  let logKAfter = 3.05;
  const compatEntry = (studio.leftCompat && studio.leftCompat.get(unpinVarId))
    || (studio.rightCompat && studio.rightCompat.get(pinVarId));
  if (compatEntry && Number.isFinite(compatEntry.log10_kappa)) {
    logKAfter = compatEntry.log10_kappa;
  } else {
    // Query elasticity via request_pin on current base to get real log10_kappa
    try {
      const rp = await client.requestPin(pinVarId, []);
      const hit = (rp.candidates || []).find((c) => (c.var_id || c.id) === unpinVarId);
      if (hit && Number.isFinite(hit.log10_kappa)) logKAfter = hit.log10_kappa;
    } catch (_) {}
  }

  syncVarsFromKernel(res.variables, res);
  studio.activeSwap = {
    pin_var_id: pinVarId,
    unpin_var_id: unpinVarId,
    value: res.after ? res.after.pin : val,
    before: res.before || { pin: beforeVars.pin, unpin: beforeVars.unpin },
    after: res.after || { pin: val, unpin: getVarMeta(unpinVarId).value },
    unit: res.unit || beforeVars.pinUnit,
    unpin_unit: res.unpin_unit || beforeVars.unpinUnit,
    log10_kappa_before: logKBefore,
    log10_kappa: logKAfter,
    iterations: res.iterations ?? 0,
    max_residual: res.max_residual ?? null,
    converged: !!res.converged,
  };
  setActiveSwap({
    pin_var_id: pinVarId,
    unpin_var_id: unpinVarId,
    value: studio.activeSwap.value,
  });
  studio.swapError = "";
  studio.leftCompat = null;
  studio.rightCompat = null;
  unpinCache.clear();
  persistDraft();
  renderHeaderOnly();
  renderSwapColumns();
  renderDetailsPanel();
  renderPfdHighlights();
  return res;
}

async function applyPreset(presetId) {
  const p = SPEC_PRESETS.find((x) => x.id === presetId);
  if (!p) return;
  await ensureInit();
  studio.presetId = p.id;
  studio.scenarioName = p.label;
  studio.selectedKpis = [...p.kpis];
  studio.templateTier = p.templateTier;
  studio.xAxis = p.xAxis ? { ...p.xAxis } : null;
  studio.yAxis = p.yAxis ? { ...p.yAxis } : null;
  studio.sliceAxis = p.sliceAxis ? { ...p.sliceAxis } : null;
  studio.plotOutputs = [...p.plotOutputs];
  studio.watchChips = [...(p.watchChips || [])];
  studio.chipRoles = {};
  for (const wid of studio.watchChips) studio.chipRoles[wid] = "watch";
  studio.selectedOut = null;
  studio.selectedIn = null;
  studio.leftCompat = null;
  studio.rightCompat = null;
  studio.swapError = "";
  studio.history = [];
  unpinCache.clear();

  if (!p.swap) {
    await resetKernelToBase({ quiet: true });
    showToast(`Preset loaded: ${p.label}`);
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
  const res = await applySwapToKernel(p.swap.pin_var_id, unpinId, undefined, { recordHistory: false });
  if (res.ok) {
    studio.selectedIn = p.swap.pin_var_id;
    studio.selectedOut = unpinId;
    showToast(`Preset loaded: ${p.label} (${p.swap.pin_var_id} ↔ ${unpinId})`);
  } else {
    showToast(`Preset "${p.label}" could not apply: ${res.error}`, "warn");
  }
  persistDraft();
  renderStudio();
}

// Right-first: user clicked a Free variable on the Right -> filter Left (Pinned)
async function selectRightVar(freeId) {
  if (studio.selectedIn === freeId) {
    studio.selectedIn = null;
    studio.leftCompat = null;
    renderSwapColumns();
    renderDetailsPanel();
    renderPfdHighlights();
    return;
  }
  studio.selectedIn = freeId;
  studio.swapError = "";
  studio.probingLeft = true;
  renderSwapColumns();
  renderDetailsPanel();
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
    renderDetailsPanel();
  }
}

// Left-first: user clicked a Pinned variable on the Left -> filter Right (Free)
function getVisibleFreeIdsForProbe() {
  const free = studio.allVars.filter((v) => !v.pinned);
  const q = studio.rightFilter.trim().toLowerCase();
  const filtered = free.filter((v) => {
    if (studio.rightSec !== "all" && varSection(v) !== studio.rightSec) return false;
    if (q && !v.id.toLowerCase().includes(q) && !String(v.owner || "").toLowerCase().includes(q)) return false;
    return true;
  });
  const keySet = new Set(KEY_FREE_IDS);
  const ids = new Set();
  for (const id of KEY_FREE_IDS) {
    if (studio.varsById.has(id) && !isPinnedNow(id)) ids.add(id);
  }
  for (const v of filtered.slice(0, 36)) ids.add(v.id);
  return [...ids];
}

async function selectLeftVar(pinId) {
  if (studio.selectedOut === pinId) {
    studio.selectedOut = null;
    studio.rightCompat = null;
    renderSwapColumns();
    renderDetailsPanel();
    renderPfdHighlights();
    return;
  }
  studio.selectedOut = pinId;
  studio.swapError = "";
  const candidateIds = getVisibleFreeIdsForProbe();
  studio.probingRight = true;
  renderSwapColumns();
  renderDetailsPanel();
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
    renderDetailsPanel();
  }
}

async function undoLastSwap() {
  if (!studio.history.length) {
    await resetKernelToBase();
    return;
  }
  const prev = studio.history.pop();
  if (!prev) {
    await resetKernelToBase({ quiet: true });
    showToast("Undid swap — back at base specification");
  } else {
    const res = await applySwapToKernel(prev.pin_var_id, prev.unpin_var_id, prev.value, { recordHistory: false });
    if (res.ok) showToast(`Undid swap — restored ${prev.pin_var_id} ↔ ${prev.unpin_var_id}`);
  }
  renderStudio();
}

// Test an intentional structural singularity (adjacent tray conflict demo)
async function testSingularConflict() {
  await ensureInit();
  const res = await client.commitSwap({
    pin_var_id: "t402.stage42.T",
    unpin_var_id: "s01.F",
    value: getVarMeta("t402.stage42.T").value,
    pins: [],
  });
  studio.selectedIn = "t402.stage42.T";
  studio.selectedOut = "s01.F";
  if (!res.ok) {
    studio.swapError = `Singular pair blocked cleanly (no crash): ${res.error || "t402.stage42.T cannot replace s01.F — decoupled Dulmage-Mendelsohn blocks (det J = 0)."}`;
    showToast("Singular conflict caught safely", "bad");
  } else {
    studio.swapError = "Unexpectedly succeeded — resetting.";
    await resetKernelToBase({ quiet: true });
  }
  renderDetailsPanel();
  renderPfdHighlights();
}

// =========================================================================
// Build Overlay DOM Shell
// =========================================================================
function ensureOverlayDom() {
  let root = document.getElementById("eo-studio-overlay");
  if (!root) {
    root = document.createElement("div");
    root.id = "eo-studio-overlay";
    root.className = "hidden";
    root.setAttribute("role", "region");
    root.setAttribute("aria-label", "Advanced EO Spec-Swap Configurator");
    document.body.appendChild(root);
  }
  if (!root.dataset.built) {
    root.dataset.built = "1";
    root.innerHTML = `
      <div class="eo-st-header" id="eo-st-header"></div>
      <div class="eo-st-subbar" id="eo-st-subbar"></div>
      <div class="eo-st-body">
        <section class="eo-st-panel active" id="eo-st-step-1" aria-label="Step 1: Bidirectional Spec-Swap">
          <div class="eo-swap-grid">
            <aside class="eo-var-col" id="eo-left-col" aria-label="Pinned / Specified Variables"></aside>
            <div class="eo-center-col" id="eo-center-col">
              <div class="eo-pfd-card" id="eo-studio-pfd-card">
                <div class="eo-pfd-toolbar">
                  <div class="flex items-center gap-2">
                    <span class="font-bold">Stacked PFD (SEC A · B · C)</span>
                    <span class="eo-pfd-legend">
                      <span><i class="eo-dot-out"></i> OUT (Release)</span>
                      <span><i class="eo-dot-in"></i> IN (Pin)</span>
                    </span>
                  </div>
                  <div class="flex items-center gap-1">
                    <button type="button" class="eo-st-btn eo-st-btn-sm" id="eo-pfd-zoom-out" aria-label="Zoom out PFD">−</button>
                    <button type="button" class="eo-st-btn eo-st-btn-sm" id="eo-pfd-zoom-fit">Fit</button>
                    <button type="button" class="eo-st-btn eo-st-btn-sm" id="eo-pfd-zoom-in" aria-label="Zoom in PFD">+</button>
                  </div>
                </div>
                <div class="eo-pfd-viewport" id="eo-studio-pfd-viewport">
                  <div class="eo-pfd-stage" id="eo-studio-pfd-stage">
                    <div class="eo-pfd-overlay-markers" id="eo-studio-pfd-markers"></div>
                  </div>
                </div>
              </div>
              <div id="eo-studio-vsplit" role="separator" aria-orientation="horizontal" tabindex="0" aria-label="Resize PFD and Equipment Swap Details panel" title="Drag up/down to resize (double-click to reset)"></div>
              <div class="eo-details-card" id="eo-studio-details"></div>
            </div>
            <aside class="eo-var-col" id="eo-right-col" aria-label="Calculated / Free Variables"></aside>
          </div>
        </section>
        <section class="eo-st-panel" id="eo-st-step-2" aria-label="Step 2: Select 10 KPIs">
          <div class="eo-step2-wrap" id="eo-step2-wrap"></div>
        </section>
        <section class="eo-st-panel" id="eo-st-step-3" aria-label="Step 3: Plot Template, Axes and EO Variable Roles">
          <div class="eo-step3-wrap" id="eo-step3-wrap"></div>
        </section>
      </div>
    `;
    cloneStackedPfd();
    wireVerticalSplitter();
    wirePfdZoom();
  }

  // Ensure Save/Load Modal
  if (!document.getElementById("eo-save-modal")) {
    const modal = document.createElement("div");
    modal.id = "eo-save-modal";
    modal.className = "eo-modal-backdrop hidden";
    modal.setAttribute("role", "dialog");
    modal.setAttribute("aria-modal", "true");
    modal.setAttribute("aria-label", "Save or Load Custom EO Configuration");
    modal.innerHTML = `
      <div class="eo-modal-card">
        <div class="eo-modal-head">
          <span>Save / Load Custom EO Setup</span>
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
  wrap.querySelector("#btn-eo-exit-mode")?.addEventListener("click", () => exitAdvancedMode());
}

function cloneStackedPfd() {
  const stage = document.getElementById("eo-studio-pfd-stage");
  const srcSvg = document.getElementById("pfd-svg-stacked");
  if (!stage || !srcSvg) return;
  const old = stage.querySelector("svg");
  if (old) old.remove();
  const clone = srcSvg.cloneNode(true);
  clone.id = "eo-studio-svg-stacked";
  clone.removeAttribute("class");
  clone.setAttribute("preserveAspectRatio", "xMidYMid meet");
  clone.style.width = "100%";
  clone.style.height = "auto";
  // Insert before markers overlay
  const markers = stage.querySelector("#eo-studio-pfd-markers");
  stage.insertBefore(clone, markers);

  // Clicking a unit on the center PFD filters both columns to that section
  clone.querySelectorAll(".pfd-unit[data-unit]").forEach((u) => {
    u.style.cursor = "pointer";
    u.addEventListener("click", () => {
      const uid = u.dataset.unit;
      const sec = UNIT_TO_SECTION[uid] || "all";
      studio.leftSec = sec;
      studio.rightSec = sec;
      studio.leftFilter = "";
      studio.rightFilter = "";
      renderSwapColumns();
      showToast(`Filtered variable lists to ${uid} (${sec.toUpperCase()})`);
    });
  });
}

function wirePfdZoom() {
  const applyZoom = () => {
    const stage = document.getElementById("eo-studio-pfd-stage");
    if (!stage) return;
    stage.style.width = studio.pfdZoom === 1 ? "100%" : `${Math.round(studio.pfdZoom * 100)}%`;
    stage.style.maxWidth = studio.pfdZoom === 1 ? "720px" : "none";
    requestAnimationFrame(renderPfdHighlights);
  };
  document.getElementById("eo-pfd-zoom-out")?.addEventListener("click", () => {
    studio.pfdZoom = Math.max(0.6, Number((studio.pfdZoom - 0.15).toFixed(2)));
    applyZoom();
  });
  document.getElementById("eo-pfd-zoom-fit")?.addEventListener("click", () => {
    studio.pfdZoom = 1;
    applyZoom();
  });
  document.getElementById("eo-pfd-zoom-in")?.addEventListener("click", () => {
    studio.pfdZoom = Math.min(2.2, Number((studio.pfdZoom + 0.2).toFixed(2)));
    applyZoom();
  });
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
  const toastHtml = studio.toast
    ? `<span class="eo-st-toast ${studio.toast.kind === "bad" ? "bad" : studio.toast.kind === "warn" ? "warn" : ""}" role="status">${studio.toast.msg}</span>`
    : "";
  hdr.innerHTML = `
    <div class="eo-st-title-group">
      <span class="eo-st-title">Advanced (EO) · Spec-Swap Studio</span>
      <span class="eo-st-dof-pill ${dofCls}">DOF = ${dof} · ${studio.summary.n_vars} vars / ${studio.summary.n_eqs} eqs / ${studio.summary.n_pins} pins</span>
      ${toastHtml}
    </div>
    <div class="eo-st-actions">
      <button type="button" class="eo-st-btn" id="eo-btn-save-load">Save / Load</button>
      <button type="button" class="eo-st-btn" id="eo-btn-export-json">Export JSON</button>
      <label class="eo-st-btn" for="eo-import-json-input">Import JSON</label>
      <input type="file" id="eo-import-json-input" accept=".json,application/json" class="hidden" />
      <button type="button" class="eo-st-btn" id="eo-btn-exit-studio">Exit to Guided Mode</button>
      <button type="button" class="eo-st-btn eo-st-btn-primary" id="eo-btn-launch-wb">Launch Custom Workbench →</button>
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
  bar.innerHTML = `
    <div class="eo-st-steps" role="tablist" aria-label="EO Studio steps">
      <button type="button" role="tab" aria-selected="${studio.step === 1}" class="eo-st-step-btn ${studio.step === 1 ? "active" : ""}" data-st-step="1">1. Spec-Swap (3-Col)</button>
      <button type="button" role="tab" aria-selected="${studio.step === 2}" class="eo-st-step-btn ${studio.step === 2 ? "active" : ""}" data-st-step="2">2. Select 10 KPIs (${studio.selectedKpis.length}/10)</button>
      <button type="button" role="tab" aria-selected="${studio.step === 3}" class="eo-st-step-btn ${studio.step === 3 ? "active" : ""}" data-st-step="3">3. Plot Template &amp; Axes</button>
    </div>
    <div class="eo-st-presets" aria-label="EO Spec Presets">
      <span class="eo-st-presets-lbl">Presets:</span>
      ${SPEC_PRESETS.map((p) => `
        <button type="button" class="eo-preset-pill ${studio.presetId === p.id ? "active" : ""}" data-eo-preset="${p.id}" title="${p.desc}">${p.label}</button>
      `).join("")}
    </div>
  `;
  bar.querySelectorAll("[data-st-step]").forEach((btn) => {
    btn.addEventListener("click", () => {
      studio.step = Number(btn.dataset.stStep);
      renderStudio();
    });
  });
  bar.querySelectorAll("[data-eo-preset]").forEach((btn) => {
    btn.addEventListener("click", () => applyPreset(btn.dataset.eoPreset));
  });
}

function renderVarRowHtml(v, side, compatMap) {
  const isOut = side === "left" && studio.selectedOut === v.id;
  const isIn = side === "right" && studio.selectedIn === v.id;
  const compat = compatMap ? compatMap.get(v.id) : null;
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
  return `
    <button type="button" class="${cls}" data-side="${side}" data-var-id="${v.id}">
      <div class="eo-var-row-top">
        <span class="eo-var-id" title="${v.id}">${v.id}</span>
        <span class="eo-var-val">${valStr}</span>
      </div>
      <div class="eo-var-meta">
        <span>${unitTag} · ${varSection(v).toUpperCase()}</span>
        ${badgeHtml}
      </div>
      ${reasonHtml}
    </button>
  `;
}

function renderSwapColumns() {
  const leftEl = document.getElementById("eo-left-col");
  const rightEl = document.getElementById("eo-right-col");
  if (!leftEl || !rightEl) return;

  const pinnedAll = studio.allVars.filter((v) => v.pinned);
  const freeAll = studio.allVars.filter((v) => !v.pinned);

  const filterList = (list, q, sec) => {
    const ql = q.trim().toLowerCase();
    return list.filter((v) => {
      if (sec !== "all" && varSection(v) !== sec) return false;
      if (ql && !v.id.toLowerCase().includes(ql) && !String(v.owner || "").toLowerCase().includes(ql)) return false;
      return true;
    });
  };

  // Left Column (Pinned)
  const pinnedFiltered = filterList(pinnedAll, studio.leftFilter, studio.leftSec);
  const keyPinSet = new Set(KEY_PINNED_IDS);
  const leftKey = pinnedFiltered.filter((v) => keyPinSet.has(v.id));
  const leftRest = pinnedFiltered.filter((v) => !keyPinSet.has(v.id));
  // If Right-first filter is active, sort compatible active/weak candidates first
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
  const leftKeySorted = sortCompat(leftKey, studio.leftCompat);
  const leftRestSorted = sortCompat(leftRest, studio.leftCompat).slice(0, 120);

  const leftBanner = studio.selectedIn
    ? `<div class="eo-filter-banner"><span>${studio.probingLeft ? "Probing" : "Filtered for"} <strong>${studio.selectedIn}</strong></span><button type="button" class="eo-st-btn eo-st-btn-sm" id="eo-clear-in">Clear</button></div>`
    : "";

  leftEl.innerHTML = `
    <div class="eo-col-head">
      <div class="eo-col-title-row">
        <span class="eo-col-title">Pinned / Specified (Fixed DOFs)</span>
        <span class="eo-col-count out">${pinnedAll.length}</span>
      </div>
      ${leftBanner}
      <div class="eo-col-controls">
        <input type="search" class="eo-search-input" id="eo-left-search" placeholder="Search pinned specs…" value="${studio.leftFilter}" aria-label="Search pinned variables" />
      </div>
      <div class="eo-sec-tabs" data-sec-side="left">
        ${["all", "secA", "secB", "secC"].map((s) => `<button type="button" class="eo-sec-tab ${studio.leftSec === s ? "active" : ""}" data-sec="${s}">${s === "all" ? "All" : s.toUpperCase()}</button>`).join("")}
      </div>
    </div>
    <div class="eo-var-list" id="eo-left-list">
      ${leftKeySorted.length ? `<div class="eo-var-group-hdr">Key Operating Levers (${leftKeySorted.length})</div>` + leftKeySorted.map((v) => renderVarRowHtml(v, "left", studio.leftCompat)).join("") : ""}
      ${leftRestSorted.length ? `<div class="eo-var-group-hdr">Other Pinned Specs &amp; Parameters (${leftRestSorted.length}${leftRest.length > 120 ? "+" : ""})</div>` + leftRestSorted.map((v) => renderVarRowHtml(v, "left", studio.leftCompat)).join("") : ""}
      ${!leftKeySorted.length && !leftRestSorted.length ? `<div class="p-3 text-xs text-slate-500">No pinned variables match filter.</div>` : ""}
    </div>
  `;

  // Right Column (Calculated / Free)
  const freeFiltered = filterList(freeAll, studio.rightFilter, studio.rightSec);
  const keyFreeSet = new Set(KEY_FREE_IDS);
  const rightKey = freeFiltered.filter((v) => keyFreeSet.has(v.id));
  const rightRest = freeFiltered.filter((v) => !keyFreeSet.has(v.id));
  const rightKeySorted = sortCompat(rightKey, studio.rightCompat);
  const rightRestSorted = sortCompat(rightRest, studio.rightCompat).slice(0, 120);

  const rightBanner = studio.selectedOut
    ? `<div class="eo-filter-banner out"><span>${studio.probingRight ? "Probing" : "Filtered for"} <strong>${studio.selectedOut}</strong></span><button type="button" class="eo-st-btn eo-st-btn-sm" id="eo-clear-out">Clear</button></div>`
    : "";

  rightEl.innerHTML = `
    <div class="eo-col-head">
      <div class="eo-col-title-row">
        <span class="eo-col-title">Calculated / Free (Outputs)</span>
        <span class="eo-col-count in">${freeAll.length}</span>
      </div>
      ${rightBanner}
      <div class="eo-col-controls">
        <input type="search" class="eo-search-input" id="eo-right-search" placeholder="Search free outputs (e.g. s43, t402)…" value="${studio.rightFilter}" aria-label="Search free variables" />
      </div>
      <div class="eo-sec-tabs" data-sec-side="right">
        ${["all", "secA", "secB", "secC"].map((s) => `<button type="button" class="eo-sec-tab ${studio.rightSec === s ? "active" : ""}" data-sec="${s}">${s === "all" ? "All" : s.toUpperCase()}</button>`).join("")}
      </div>
    </div>
    <div class="eo-var-list" id="eo-right-list">
      ${rightKeySorted.length ? `<div class="eo-var-group-hdr">Key Process Outputs (${rightKeySorted.length})</div>` + rightKeySorted.map((v) => renderVarRowHtml(v, "right", studio.rightCompat)).join("") : ""}
      ${rightRestSorted.length ? `<div class="eo-var-group-hdr">All Free Variables (${rightRestSorted.length}${rightRest.length > 120 ? "+" : ""})</div>` + rightRestSorted.map((v) => renderVarRowHtml(v, "right", studio.rightCompat)).join("") : ""}
      ${!rightKeySorted.length && !rightRestSorted.length ? `<div class="p-3 text-xs text-slate-500">No free variables match filter.</div>` : ""}
    </div>
  `;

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
  leftEl.querySelectorAll("[data-sec]").forEach((b) => {
    b.addEventListener("click", () => { studio.leftSec = b.dataset.sec; renderSwapColumns(); });
  });
  rightEl.querySelectorAll("[data-sec]").forEach((b) => {
    b.addEventListener("click", () => {
      studio.rightSec = b.dataset.sec;
      renderSwapColumns();
      if (studio.selectedOut) {
        const cur = studio.selectedOut;
        studio.selectedOut = null;
        selectLeftVar(cur);
      }
    });
  });
  leftEl.querySelector("#eo-clear-in")?.addEventListener("click", () => {
    studio.selectedIn = null;
    studio.leftCompat = null;
    renderSwapColumns();
    renderDetailsPanel();
    renderPfdHighlights();
  });
  rightEl.querySelector("#eo-clear-out")?.addEventListener("click", () => {
    studio.selectedOut = null;
    studio.rightCompat = null;
    renderSwapColumns();
    renderDetailsPanel();
    renderPfdHighlights();
  });

  // Row click & lightweight PFD hover highlight (NO giant hover cards per R4-3)
  leftEl.querySelectorAll(".eo-var-row").forEach((btn) => {
    btn.addEventListener("click", () => selectLeftVar(btn.dataset.varId));
    btn.addEventListener("mouseenter", () => { studio.hoverVarId = btn.dataset.varId; renderPfdHighlights(); });
    btn.addEventListener("mouseleave", () => { studio.hoverVarId = null; renderPfdHighlights(); });
  });
  rightEl.querySelectorAll(".eo-var-row").forEach((btn) => {
    btn.addEventListener("click", () => selectRightVar(btn.dataset.varId));
    btn.addEventListener("mouseenter", () => { studio.hoverVarId = btn.dataset.varId; renderPfdHighlights(); });
    btn.addEventListener("mouseleave", () => { studio.hoverVarId = null; renderPfdHighlights(); });
  });
}

function renderPfdHighlights() {
  const stage = document.getElementById("eo-studio-pfd-stage");
  const markers = document.getElementById("eo-studio-pfd-markers");
  if (!stage || !markers) return;
  const svg = stage.querySelector("svg");
  if (!svg) return;

  svg.querySelectorAll(".eo-pfd-out, .eo-pfd-in, .eo-pfd-both, .eo-pfd-hover").forEach((el) => {
    el.classList.remove("eo-pfd-out", "eo-pfd-in", "eo-pfd-both", "eo-pfd-hover");
  });
  markers.innerHTML = "";

  const stageRect = stage.getBoundingClientRect();
  if (stageRect.width < 10) return;

  const markVar = (varId, roleClass, labelPrefix) => {
    if (!varId) return null;
    const v = getVarMeta(varId);
    const unitTag = varUnitTag(v);
    const sid = varStreamId(v);
    let targetEl = null;

    if (unitTag) {
      const uEl = svg.querySelector(`.pfd-unit[data-unit="${unitTag}"]`);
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
      const pEl = svg.querySelector(`.pfd-pipe[data-sid="${sid}"]`);
      if (pEl) {
        pEl.classList.add(roleClass);
        if (!targetEl) targetEl = pEl;
      }
    }

    if (targetEl && labelPrefix) {
      const r = targetEl.getBoundingClientRect();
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
    return targetEl;
  };

  if (studio.hoverVarId) markVar(studio.hoverVarId, "eo-pfd-hover", "");
  if (studio.selectedOut) markVar(studio.selectedOut, "eo-pfd-out", "OUT");
  if (studio.selectedIn) markVar(studio.selectedIn, "eo-pfd-in", "IN");
}

function renderDetailsPanel() {
  const el = document.getElementById("eo-studio-details");
  if (!el) return;
  const outMeta = studio.selectedOut ? getVarMeta(studio.selectedOut) : null;
  const inMeta = studio.selectedIn ? getVarMeta(studio.selectedIn) : null;

  const pairCompat = (outMeta && inMeta)
    ? ((studio.leftCompat && studio.leftCompat.get(outMeta.id)) || (studio.rightCompat && studio.rightCompat.get(inMeta.id)) || null)
    : null;
  const isSingular = !!(pairCompat && (pairCompat.bucket === "singular" || pairCompat.bucket === "unpaired"));
  const canConfirm = !!(outMeta && inMeta && !isSingular);

  const logKBefore = studio.activeSwap ? studio.activeSwap.log10_kappa : 3.05;
  const logKAfter = pairCompat ? pairCompat.log10_kappa : (studio.activeSwap ? studio.activeSwap.log10_kappa : 3.05);
  const resStr = Number.isFinite(studio.summary.max_residual) ? studio.summary.max_residual.toExponential(1) : "0";
  const inUiVal = inMeta ? UnitRegistry.toDisplay(inMeta.id, inMeta.value, inMeta.unit) : "";
  const inUiUnit = inMeta ? UnitRegistry.uiUnit(inMeta.id, inMeta.unit) : "";

  const activeSw = studio.activeSwap;
  const histHtml = activeSw
    ? `<span class="eo-hist-pill">Active: ${activeSw.pin_var_id} ↔ ${activeSw.unpin_var_id}</span>`
    : `<span class="text-[10px] text-slate-500">Base specification active</span>`;

  el.innerHTML = `
    <div class="eo-details-head">
      <span>Equipment &amp; Swap Details</span>
      <div class="eo-history-chips">
        ${histHtml}
        <button type="button" class="eo-st-btn eo-st-btn-sm" id="eo-btn-test-singular" title="Demonstrate structural singularity rejection cleanly">Test Singular Pair</button>
      </div>
    </div>
    <div class="eo-details-body">
      <div class="eo-swap-pair-box">
        <div class="eo-pair-slot">
          <span class="eo-pair-lbl out">Release / Unpin (Left)</span>
          <span class="eo-pair-val">${outMeta ? outMeta.id : "Select a pinned var…"}</span>
          <span class="eo-pair-unit">${outMeta ? `${varUnitTag(outMeta) || outMeta.owner} · ${UnitRegistry.formatValue(outMeta.id, outMeta.value, outMeta.unit)}` : "Click Left column"}</span>
        </div>
        <div class="font-bold text-slate-400">↔</div>
        <div class="eo-pair-slot">
          <span class="eo-pair-lbl in">Pin / Specify (Right)</span>
          <span class="eo-pair-val">${inMeta ? inMeta.id : "Select a free var…"}</span>
          <span class="eo-pair-unit">${inMeta ? `${varUnitTag(inMeta) || inMeta.owner} · ${UnitRegistry.formatValue(inMeta.id, inMeta.value, inMeta.unit)}` : "Click Right column"}</span>
        </div>
      </div>

      <div class="eo-diag-row">
        <span class="eo-kappa-badge ${studio.summary.dof === 0 ? "ok" : "bad"}">DOF = ${studio.summary.dof} (${studio.summary.n_vars}−${studio.summary.n_eqs}−${studio.summary.n_pins})</span>
        <span class="eo-kappa-badge ${kappaClass(logKAfter)}">log₁₀ κ(J): ${formatLogK(logKBefore)} → ${formatLogK(logKAfter)}</span>
        <span class="mono text-[10px] text-slate-500">max_res=${resStr} · iter=${studio.summary.iterations} · ${studio.summary.converged ? "converged" : "check"}</span>
      </div>

      ${isSingular ? `<div class="eo-swap-error-box"><strong>Invalid / Singular Pair:</strong> ${pairCompat.reason || "Structural singularity detected (det J = 0). Pick a highlighted Active or Weak pair."}</div>` : ""}
      ${studio.swapError ? `<div class="eo-swap-error-box">${studio.swapError}</div>` : ""}

      <div class="eo-swap-controls">
        <div class="flex items-center gap-2 flex-wrap">
          ${inMeta ? `
            <label class="text-[10.5px] font-semibold flex items-center gap-1">
              Target (${inUiUnit}):
              <input type="number" step="any" class="eo-target-input" id="eo-swap-target-input" value="${Number.isFinite(inUiVal) ? inUiVal : ""}" />
            </label>
          ` : `<span class="text-[10.5px] text-slate-500">Pick one variable on each side to preview and confirm a square Spec-Swap.</span>`}
        </div>
        <div class="flex items-center gap-1.5">
          <button type="button" class="eo-st-btn eo-st-btn-sm" id="eo-btn-undo-swap" ${!studio.history.length && !studio.activeSwap ? "disabled" : ""}>Undo</button>
          <button type="button" class="eo-st-btn eo-st-btn-sm" id="eo-btn-revert-base" ${!studio.activeSwap ? "disabled" : ""}>Revert to Base</button>
          <button type="button" class="eo-st-btn eo-st-btn-primary eo-st-btn-sm" id="eo-btn-confirm-swap" ${canConfirm ? "" : "disabled"}>Confirm Swap</button>
        </div>
      </div>
    </div>
  `;

  el.querySelector("#eo-btn-test-singular")?.addEventListener("click", testSingularConflict);
  el.querySelector("#eo-btn-undo-swap")?.addEventListener("click", undoLastSwap);
  el.querySelector("#eo-btn-revert-base")?.addEventListener("click", () => resetKernelToBase());
  el.querySelector("#eo-btn-confirm-swap")?.addEventListener("click", async () => {
    if (!canConfirm) return;
    const inp = el.querySelector("#eo-swap-target-input");
    const uiVal = inp ? parseFloat(inp.value) : NaN;
    const siVal = Number.isFinite(uiVal) ? UnitRegistry.toKernel(inMeta.id, uiVal, inMeta.unit) : inMeta.value;
    const res = await applySwapToKernel(inMeta.id, outMeta.id, siVal);
    if (res.ok) {
      showToast(`Swapped: Pin ${inMeta.id} ↔ Release ${outMeta.id}`);
    }
  });
}

// =========================================================================
// Step 2: Select the 10 KPIs
// =========================================================================
function kpiDefById(id) {
  return STANDARD_KPIS.find((k) => k.id === id) || EO_EXTRA_KPIS.find((k) => k.id === id) || (
    id.startsWith("eo:") ? {
      id,
      varId: id.slice(3),
      label: `${id.slice(3)} (EO)`,
      short: UnitRegistry.shortVarLabel(id.slice(3)),
      unitId: varUnitTag(getVarMeta(id.slice(3))) || "R-403",
      kind: "eo",
    } : null
  );
}

function renderStep2() {
  const wrap = document.getElementById("eo-step2-wrap");
  if (!wrap) return;
  const allOpts = [...STANDARD_KPIS, ...EO_EXTRA_KPIS];
  // Include any user watch chips not already listed
  for (const wid of studio.watchChips) {
    const eid = "eo:" + wid;
    if (!allOpts.some((o) => o.id === eid)) {
      allOpts.push(kpiDefById(eid));
    }
  }
  const selSet = new Set(studio.selectedKpis);
  const countOk = studio.selectedKpis.length === 10;

  wrap.innerHTML = `
    <div class="eo-card">
      <div class="eo-card-head">
        <div>
          <div class="eo-card-title">Selected Dashboard KPIs (${studio.selectedKpis.length} / 10)</div>
          <div class="eo-card-sub">Choose exactly 10 KPIs for your custom workbench 2×5 ribbon. Editable before or after launch via ← Edit Setup.</div>
        </div>
        <div class="flex items-center gap-2">
          <span class="eo-st-dof-pill ${countOk ? "" : "warn"}">${countOk ? "Ready: 10/10" : `Select ${10 - studio.selectedKpis.length > 0 ? 10 - studio.selectedKpis.length + " more" : (studio.selectedKpis.length - 10) + " fewer"}`}</span>
          <button type="button" class="eo-st-btn eo-st-btn-sm" id="eo-kpi-reset">Preset Default 10</button>
        </div>
      </div>
      <div class="eo-selected-kpis-bar">
        ${studio.selectedKpis.map((id, idx) => {
          const def = kpiDefById(id);
          return `
            <span class="eo-sel-kpi-pill">
              <span class="mono">${idx + 1}.</span>
              <span>${def ? def.short : id}</span>
              <button type="button" data-kpi-up="${idx}" ${idx === 0 ? "disabled" : ""} title="Move left">‹</button>
              <button type="button" data-kpi-dn="${idx}" ${idx === studio.selectedKpis.length - 1 ? "disabled" : ""} title="Move right">›</button>
              <button type="button" data-kpi-rm="${id}" title="Remove KPI">×</button>
            </span>
          `;
        }).join("")}
      </div>
    </div>

    <div class="eo-card">
      <div class="eo-card-head">
        <div class="eo-card-title">Available Plant &amp; EO Kernel KPIs</div>
        <div class="eo-card-sub">Toggle any standard plant response or live EO kernel state.</div>
      </div>
      <div class="eo-kpi-picker-grid">
        ${allOpts.map((opt) => {
          const checked = selSet.has(opt.id);
          const meta = opt.kind === "eo" ? getVarMeta(opt.varId) : null;
          const live = meta ? UnitRegistry.formatValue(meta.id, meta.value, meta.unit) : `${opt.unit} · ${opt.unitId}`;
          return `
            <label class="eo-kpi-opt ${checked ? "selected" : ""}">
              <input type="checkbox" data-kpi-toggle="${opt.id}" ${checked ? "checked" : ""} />
              <div class="eo-kpi-opt-info">
                <span class="eo-kpi-opt-name">${opt.label}</span>
                <span class="eo-kpi-opt-sub">${opt.kind === "eo" ? "EO · " + live : live}</span>
              </div>
            </label>
          `;
        }).join("")}
      </div>
    </div>
  `;

  wrap.querySelector("#eo-kpi-reset")?.addEventListener("click", () => {
    const preset = SPEC_PRESETS.find((p) => p.id === studio.presetId) || SPEC_PRESETS[0];
    studio.selectedKpis = [...preset.kpis];
    persistDraft();
    renderSubbar();
    renderStep2();
  });
  wrap.querySelectorAll("[data-kpi-toggle]").forEach((cb) => {
    cb.addEventListener("change", () => {
      const id = cb.dataset.kpiToggle;
      if (cb.checked) {
        if (studio.selectedKpis.length >= 10) {
          cb.checked = false;
          showToast("Uncheck one KPI before adding another (max 10).", "warn");
          return;
        }
        studio.selectedKpis.push(id);
      } else {
        studio.selectedKpis = studio.selectedKpis.filter((x) => x !== id);
      }
      persistDraft();
      renderSubbar();
      renderStep2();
    });
  });
  wrap.querySelectorAll("[data-kpi-rm]").forEach((btn) => {
    btn.addEventListener("click", () => {
      studio.selectedKpis = studio.selectedKpis.filter((x) => x !== btn.dataset.kpiRm);
      persistDraft();
      renderSubbar();
      renderStep2();
    });
  });
  wrap.querySelectorAll("[data-kpi-up]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const i = Number(btn.dataset.kpiUp);
      if (i <= 0) return;
      const tmp = studio.selectedKpis[i - 1];
      studio.selectedKpis[i - 1] = studio.selectedKpis[i];
      studio.selectedKpis[i] = tmp;
      persistDraft();
      renderStep2();
    });
  });
  wrap.querySelectorAll("[data-kpi-dn]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const i = Number(btn.dataset.kpiDn);
      if (i >= studio.selectedKpis.length - 1) return;
      const tmp = studio.selectedKpis[i + 1];
      studio.selectedKpis[i + 1] = studio.selectedKpis[i];
      studio.selectedKpis[i] = tmp;
      persistDraft();
      renderStep2();
    });
  });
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
                ${STANDARD_KPIS.map((k) => `<option value="${k.id}" ${studio.plotOutputs[slot] === k.id ? "selected" : ""}>P${slot + 1}: ${k.short}</option>`).join("")}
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
            ${KEY_FREE_IDS.concat(KEY_PINNED_IDS).filter((v, i, a) => a.indexOf(v) === i).map((id) => `<option value="${id}">${id}</option>`).join("")}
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
      <button type="button" class="eo-rm-btn ${curRole === "pin" ? "active" : ""}" data-rm-role="pin">${pinned ? "Pinned" : "Pin"}</button>
      <button type="button" class="eo-rm-btn" data-rm-role="remove">Remove</button>
    </div>
    <div class="eo-rm-note">
      ${message || (pinned ? "Already pinned/independent — X, Y, Slice apply directly." : "Free/dependent variable — Plot (Z) needs 0 DOF change; X, Y, Slice require a paired spec swap.")}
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
  const spec = {
    key: varId,
    label: UnitRegistry.shortVarLabel(varId),
    unit: UnitRegistry.uiUnit(varId, m.unit),
    min: Number((baseVal - span).toFixed(3)),
    max: Number((baseVal + span).toFixed(3)),
    base: Number(baseVal.toFixed(3)),
    step: Number((span / 20).toFixed(4)),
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
        ? `Pick a pinned spec to release so ${UnitRegistry.shortVarLabel(varId)} becomes ${ROLE_LABELS[role]}:`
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
  body.innerHTML = `
    <div class="flex items-center gap-2">
      <input type="text" class="eo-search-input" id="eo-save-name-input" value="${studio.scenarioName}" placeholder="Configuration name…" aria-label="Configuration name" />
      <button type="button" class="eo-st-btn eo-st-btn-primary" id="eo-save-confirm-btn">Save to Browser</button>
    </div>
    <div class="text-[10.5px] font-bold text-slate-500 uppercase tracking-wide mt-2">Saved Configurations (${saved.length})</div>
    <div class="flex flex-col gap-1.5">
      ${saved.map((item, idx) => `
        <div class="eo-saved-item">
          <div class="min-w-0">
            <div class="font-bold text-xs truncate">${item.name}</div>
            <div class="mono text-[9.5px] text-slate-500">Tier ${item.templateTier} · ${item.xAxis?.key || "?"}${item.swap ? ` · ${item.swap.pin_var_id}↔${item.swap.unpin_var_id}` : " · Base"}</div>
          </div>
          <div class="flex items-center gap-1 shrink-0">
            <button type="button" class="eo-st-btn eo-st-btn-sm eo-st-btn-primary" data-load-idx="${idx}">Load</button>
            <button type="button" class="eo-st-btn eo-st-btn-sm eo-st-btn-danger" data-del-idx="${idx}">Delete</button>
          </div>
        </div>
      `).join("")}
      ${!saved.length ? `<div class="text-xs text-slate-500 p-2">No saved configurations yet. Save one above to restore across reloads.</div>` : ""}
    </div>
  `;

  body.querySelector("#eo-save-confirm-btn")?.addEventListener("click", () => {
    const inp = body.querySelector("#eo-save-name-input");
    const name = (inp?.value || "").trim() || "Custom EO Scenario";
    studio.scenarioName = name;
    const obj = exportConfigObject(name);
    const list = readSavedConfigs().filter((x) => x.name !== name);
    list.unshift(obj);
    writeSavedConfigs(list);
    showToast(`Saved "${name}" to localStorage`);
    renderSaveModalBody();
  });
  body.querySelectorAll("[data-load-idx]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const list = readSavedConfigs();
      const item = list[Number(btn.dataset.loadIdx)];
      if (item) {
        const ok = await applyConfigObject(item);
        if (ok) closeSaveModal();
      }
    });
  });
  body.querySelectorAll("[data-del-idx]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const list = readSavedConfigs();
      list.splice(Number(btn.dataset.delIdx), 1);
      writeSavedConfigs(list);
      renderSaveModalBody();
    });
  });
}

function downloadConfigJson() {
  const obj = exportConfigObject();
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

function handleImportJson(e) {
  const file = e.target.files && e.target.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = async () => {
    try {
      const parsed = JSON.parse(String(reader.result || "{}"));
      await applyConfigObject(parsed);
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

  const pins = studio.plotOutputs.filter((id) => STANDARD_KPIS.some((k) => k.id === id)).slice(0, 4);
  while (pins.length < 4) pins.push(STANDARD_KPIS[pins.length].id);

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
    short: studio.scenarioName || "Custom EO Scenario",
    title: studio.scenarioName || "Custom EO Scenario",
    navLabel: studio.scenarioName || "Custom EO Scenario",
    summary: "Custom equation-oriented scenario built in Advanced (EO) Studio.",
    story: "User-defined custom scenario driven directly by your selected EO specification swap, KPIs, and axes.",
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

function launchCustomWorkbench() {
  if (studio.selectedKpis.length !== 10) {
    showToast(`Select exactly 10 KPIs in Step 2 (currently ${studio.selectedKpis.length}/10).`, "warn");
    studio.step = 2;
    renderStudio();
    return;
  }
  const customCase = buildCustomCaseObject();
  persistDraft();

  studio.open = false;
  studio.launched = true;
  document.body.classList.remove("eo-studio-open");
  document.body.classList.add("eo-custom-launched", "eo-advanced-on");
  document.getElementById("eo-studio-overlay")?.classList.add("hidden");

  // Update topbar custom badge
  const titleEl = document.getElementById("eo-custom-scenario-name");
  const swapEl = document.getElementById("eo-custom-swap-pill");
  if (titleEl) titleEl.textContent = customCase.short;
  if (swapEl) {
    swapEl.textContent = studio.activeSwap
      ? `${studio.activeSwap.pin_var_id} ↔ ${studio.activeSwap.unpin_var_id}`
      : "Base EO (DOF 0)";
  }

  // Enable EOUnitTable without overwriting activeSwap
  if (window.EOUnitTable) {
    window.EOUnitTable.syncFromStudio?.({
      watchChips: studio.watchChips,
      chipRoles: studio.chipRoles,
      activeSwap: studio.activeSwap,
    });
  }

  bridge()?.enterCustomEoCase?.(customCase);
}

async function openStudio() {
  ensureOverlayDom();
  studio.open = true;
  document.body.classList.add("eo-studio-open");
  document.getElementById("eo-studio-overlay")?.classList.remove("hidden");
  renderStudio();
  try {
    await ensureInit();
    renderStudio();
  } catch (err) {
    showToast("Failed to initialize EO kernel: " + String(err.message || err), "bad");
  }
}

async function exitAdvancedMode() {
  closeRoleMenu();
  closeSaveModal();
  studio.open = false;
  studio.launched = false;
  document.body.classList.remove("eo-studio-open", "eo-custom-launched", "eo-advanced-on");
  document.getElementById("eo-studio-overlay")?.classList.add("hidden");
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
  for (const s of [1, 2, 3]) {
    document.getElementById(`eo-st-step-${s}`)?.classList.toggle("active", studio.step === s);
  }
  if (studio.step === 1) {
    renderSwapColumns();
    renderDetailsPanel();
    requestAnimationFrame(renderPfdHighlights);
  } else if (studio.step === 2) {
    renderStep2();
  } else if (studio.step === 3) {
    renderStep3();
  }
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
      if (!e.dataTransfer.types.includes("text/x-eo-var")) return;
      e.preventDefault();
      el.classList.add("eo-drop-active");
    });
    el.addEventListener("dragleave", () => el.classList.remove("eo-drop-active"));
    el.addEventListener("drop", (e) => {
      el.classList.remove("eo-drop-active");
      const varId = e.dataTransfer.getData("text/x-eo-var");
      if (varId) assignVariableRole(varId, role, el);
    });
  }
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
  };
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot, { once: true });
  } else {
    boot();
  }
}

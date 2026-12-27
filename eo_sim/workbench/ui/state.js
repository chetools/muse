// Central Workbench state store and scenario parameter builders
import { SECTION_RECTS } from "../data/pfd-geometry.js";
import { OUTPUT_CATALOG } from "../data/output-catalog.js";
import { SCENARIOS } from "../data/scenarios.js";

export const state = {
  tierFilter: "all",
  scenarioId: "S1-01",
  selectedUnit: "R-403",
  gridLayout: "2x2",
  targetSlot: 0,
  heroPanelIdx: null,
  activeRegimeIdx: 1,
  activeMatrixRow: 1,
  activeMatrixCol: 1,
  solvMode: "A",
  values: {},
  var4Stops: [],
  var5Stops: [],
  editingStops: { var4: false, var5: false },
  plottedOutputs: [],
  lastSolution: null,
  lastSolveMs: 0.2,
  sweepToken: 0,
  viewBox: { ...SECTION_RECTS.fit },
  railCollapsed: false,
  openChapters: { 1: true, 2: true, 3: false, 4: false, 5: false },
  visitedCases: new Set(["S1-01"]),
  readCases: new Set(),
  readerOpen: false,
  readerPinned: false,
  readerTab: "guide",
  readerMetricId: "margin"
};

export function loadProgress() {
  try {
    const raw = localStorage.getItem("meoh_wb_progress_v2");
    if (!raw) return;
    const d = JSON.parse(raw);
    if (Array.isArray(d.visited)) d.visited.forEach(id => state.visitedCases.add(id));
    if (Array.isArray(d.read)) d.read.forEach(id => state.readCases.add(id));
  } catch (_) {}
}

export function saveProgress() {
  try {
    localStorage.setItem("meoh_wb_progress_v2", JSON.stringify({
      visited: Array.from(state.visitedCases),
      read: Array.from(state.readCases)
    }));
  } catch (_) {}
}

export function getScenario() {
  return SCENARIOS.find(s => s.id === state.scenarioId) || SCENARIOS[0];
}

export function ensurePlottedCount(sc, targetCount) {
  const cur = [...state.plottedOutputs];
  while (cur.length < targetCount) {
    const next = OUTPUT_CATALOG.find(o => !cur.includes(o.id));
    if (!next) break;
    cur.push(next.id);
  }
  state.plottedOutputs = cur.slice(0, targetCount);
  if (state.targetSlot >= state.plottedOutputs.length) state.targetSlot = 0;
}

export function initScenario(sc) {
  state.values = {};
  if (sc.xVar) state.values[sc.xVar.key] = sc.xVar.base;
  if (sc.yVar) state.values[sc.yVar.key] = sc.yVar.base;
  if (sc.zVar) state.values[sc.zVar.key] = sc.zVar.base;
  state.var4Stops = sc.var4 ? [...sc.var4.stops] : [];
  state.var5Stops = sc.var5 ? [...sc.var5.stops] : [];
  state.editingStops = { var4: false, var5: false };
  state.gridLayout = "2x2";
  state.plottedOutputs = [...sc.defaultOutputs];
  if (sc.tier <= 3) ensurePlottedCount(sc, 4);
  state.targetSlot = 0;
  state.heroPanelIdx = null;
  state.activeRegimeIdx = 1;
  state.activeMatrixRow = 1;
  state.activeMatrixCol = 1;
  state.solvMode = "A";
  state.selectedUnit = sc.activeUnits[0] || "R-403";
}

export function buildPlantParams(sc, override = {}) {
  const p = {};
  if (sc.tier === 4 && sc.var4) {
    const v4 = state.var4Stops[state.activeRegimeIdx];
    p[sc.var4.key] = v4;
    if (sc.var4.extraPatch) Object.assign(p, sc.var4.extraPatch(v4));
  }
  if (sc.tier === 5 && sc.var4 && sc.var5) {
    const v4 = state.var4Stops[state.activeMatrixCol];
    const v5 = state.var5Stops[state.activeMatrixRow];
    p[sc.var4.key] = v4;
    p[sc.var5.key] = v5;
    if (sc.var4.extraPatch) Object.assign(p, sc.var4.extraPatch(v4));
    if (sc.var5.extraPatch) Object.assign(p, sc.var5.extraPatch(v5));
  }
  Object.assign(p, state.values, override);
  if (sc.mapToPlant) Object.assign(p, sc.mapToPlant(p[sc.xVar.key]));
  return p;
}

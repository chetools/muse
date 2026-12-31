// W9 Track A solver adapter: wires the frozen v4 UI shell
// (workbench/index.html) to the real Rust/WASM EO solver.
//
// Two evaluation paths, by design:
//   * Synchronous scrub path (evalVar / rangeFor): the calibrated
//     surrogate evalPlant() (~2 us) behind an exact-params cache, so
//     contour/1D redraws never block the main thread. This is the
//     single KPI source of truth: the async EO point never overrides
//     a displayed KPI, so no stale/flashing values on drawer toggle
//     or Breakpoint jump. S5-04 flood is log10 kappa(J) (finite in
//     every cell, Mode A/B/C via setSolvMode); singular cells are
//     hatched via maskAt(), never NaN.
//   * Exact live point (schedulePoint): debounced, deduped async
//     solve through getActiveSolver().solvePoint() (Rust/WASM EO
//     via solver/eo-worker.js, with documented surrogate merge for
//     unpinned economics) in parallel with ./solver-worker.js for
//     the full 46-stream state. Result lands on
//     window.W9Solver.lastResult; non-convergence is reported as
//     converged=false (the shell renders SOL / Solver Diverged),
//     never thrown.
//
// Join interface (frozen): window.W9Solver =
//   { evalVar, rangeFor, schedulePoint, onCaseChange, lastResult,
//     ready, stats }
// The shell delegates evalVar/getRangeForContour/getPlantStatus to
// this object and exposes window.W9Bridge for state access.
// evalVar returns undefined (not NaN) on unknown KPI / internal
// error so the shell's `?? v.eval(...)` mock fallback still works;
// NaN is reserved for the intentional S5-04 solvability mask.

import { getActiveSolver } from "./solver/contract.js";
import { SCENARIOS } from "./data/scenarios.js";
import { OUTPUT_CATALOG } from "./data/output-catalog.js";
import { evalPlant, evalSolvability } from "./solver/surrogate-adapter.js";

// Frozen v4 KPI id -> OUTPUT_CATALOG id.
export const KPI_ALIAS = {
  margin: "margin", hotspot: "hotspot", conv: "conv", inerts: "inerts",
  flood: "flood", h2o: "water", steam: "steam", comp: "compMW",
  surge: "surge", purge: "purgeLoss"
};
const CATALOG_BY_ID = Object.fromEntries(OUTPUT_CATALOG.map(o => [o.id, o]));

// UI unit -> outlet stream carrying its live T/P/flow (31 units).
export const UNIT_OUTLET_STREAM = {
  "C-401": "s02", "E-401": "s03", "R-401": "s06", "C-402": "s08",
  "R-402": "s09", "E-402": "s10", "V-401": "s12", "MX-401": "s15",
  "C-403": "s16", "E-405": "s17", "MX-402": "s18", "E-403A": "s19",
  "R-403": "s20", "E-403B": "s21", "E-407": "s22", "V-402": "s23",
  "SP-401": "s26", "C-404": "s28", "VLV-401": "s25",
  "T-401": "s35", "E-408": "s30", "V-403": "s31", "P-401": "s45",
  "E-409": "s34", "T-402": "s36", "E-410": "s37", "V-404": "s38",
  "P-402": "s46", "E-404": "s43", "E-411": "s41", "P-403": "s44"
};

const stats = {
  evalCalls: 0, cacheHits: 0, rangeCalls: 0, rangeCacheHits: 0,
  pointSolves: 0, diverged: 0, lastSolveMs: null, lastSource: null
};

function bridge() {
  return typeof globalThis !== "undefined" ? globalThis.W9Bridge : undefined;
}

export function scenarioFor(caseObj) {
  if (!caseObj) return SCENARIOS[0];
  return SCENARIOS.find(s => s.id === caseObj.id) || null;
}

function axisKey(caseObj, uiField, scField, sc) {
  return (caseObj && caseObj[uiField] && caseObj[uiField].key) ||
         (sc && sc[scField] && sc[scField].key) || null;
}

// UI case + axis values -> PlantParams. Mirrors ui/state.js
// buildPlantParams(): axis values only, plus var4/var5 extraPatch
// and scenario mapToPlant (e.g. S1-03 purity -> RR estimate).
export function paramsFor(caseObj, x, y, sl, col, row) {
  const sc = scenarioFor(caseObj);
  const p = {};
  const assign = (key, value) => {
    if (key && value !== null && value !== undefined &&
        (typeof value !== "number" || Number.isFinite(value))) p[key] = value;
  };
  assign(axisKey(caseObj, "x", "xVar", sc), x);
  assign(axisKey(caseObj, "y", "yVar", sc), y);
  assign(axisKey(caseObj, "slice", "zVar", sc), sl);
  assign(axisKey(caseObj, "colAxis", "var4", sc), col);
  assign(axisKey(caseObj, "rowAxis", "var5", sc), row);
  if (sc && sc.var4 && sc.var4.extraPatch && col !== null && col !== undefined) {
    Object.assign(p, sc.var4.extraPatch(col));
  }
  if (sc && sc.var5 && sc.var5.extraPatch && row !== null && row !== undefined) {
    Object.assign(p, sc.var5.extraPatch(row));
  }
  if (sc && sc.mapToPlant && Number.isFinite(x)) Object.assign(p, sc.mapToPlant(x));
  return p;
}

// Pin/swap mapping replicated from solver/wasm-adapter.js
// pinsFor()/swapFor() (read-only there; keep in sync): the stream
// worker must solve the identical pinned point as solvePoint().
const MW_CH3OH = 32.042;
const MW_H2O = 18.015;

export function pinsFor(p, sc) {
  const sw = globalThis.__mwbActiveSwap || null;
  const freedId = sw && sw.unpin_var_id ? sw.unpin_var_id : null;
  const pins = [];
  const add = (id, value) => {
    if (freedId && id === freedId) return;
    if (Number.isFinite(value)) pins.push([id, value]);
  };
  if (p.T_R403 !== undefined) add("s20.T", p.T_R403 + 273.15);
  if (p.phi !== undefined) add("phi", p.phi / 100);
  if (p.T_flash !== undefined) { add("s22.T", p.T_flash + 273.15); add("s23.T", p.T_flash + 273.15); }
  if (p.P_loop !== undefined) add("s20.P", 7150 * (p.P_loop / 71.5));
  const isPuritySwap = sc && sc.isSpecSwap && sc.id === "S1-03" && p.x_target !== undefined;
  if (!isPuritySwap && p.RR !== undefined) add("reflux_ratio", p.RR);
  return pins;
}

export function swapFor(p, sc) {
  const sw = globalThis.__mwbActiveSwap || null;
  if (sw && sw.pin_var_id && sw.unpin_var_id) {
    return {
      pin_var_id: sw.pin_var_id,
      unpin_var_id: sw.unpin_var_id,
      value: sw.value,
    };
  }
  if (!(sc && sc.isSpecSwap && sc.id === "S1-03" && p.x_target !== undefined)) return undefined;
  const xw = p.x_target / 100;
  const moleFrac = (xw / MW_CH3OH) / (xw / MW_CH3OH + (1 - xw) / MW_H2O);
  return { pin_var_id: "s43.z.CH3OH", unpin_var_id: "reflux_ratio", value: moleFrac };
}

// ---- Synchronous scrub path -------------------------------------

const solCache = new Map();
const SOL_CACHE_MAX = 30000;

function solFor(caseObj, params) {
  const key = (caseObj && caseObj.id || "?") + "|" + JSON.stringify(params);
  let sol = solCache.get(key);
  if (sol) { stats.cacheHits++; return sol; }
  sol = evalPlant(params);
  if (solCache.size >= SOL_CACHE_MAX) solCache.clear();
  solCache.set(key, sol);
  return sol;
}

// S5-04 specification mode (A well-posed / B single tray pinned /
// C adjacent trays pinned). Reset to A on every case change.
let solvMode = "A";
export function getSolvMode() { return solvMode; }
export function setSolvMode(mode) {
  if (mode === "A" || mode === "B" || mode === "C") solvMode = mode;
  return solvMode;
}

// Solvability at an S5-04 cell: { logK, code, status } with
// code 0 converged / 1 ill-conditioned / 2 fold / 3 structural.
export function solvabilityAt(caseObj, x, y, colV, rowV) {
  const c = caseObj || (bridge() && bridge().getCase()) || { id: "S5-04" };
  const params = paramsFor(c, x, y, null, colV, rowV);
  return evalSolvability(
    params.tray_k ?? x, params.DF ?? y,
    params.feedWater ?? 18, params.P_col ?? 1.5, solvMode);
}

// Contour hatch mask: true where the cell must be hatched as
// singular/infeasible (S5-04 fold or structural conflict; S2-03
// flash below cooling water + 5 C). Values stay finite underneath.
export function maskAt(caseObj, x, y, colV, rowV) {
  const c = caseObj || (bridge() && bridge().getCase());
  if (!c) return false;
  if (c.id === "S5-04") return solvabilityAt(c, x, y, colV, rowV).code >= 2;
  if (c.id === "S2-03") {
    const params = paramsFor(c, x, y, null, colV, rowV);
    return (params.T_flash ?? 38) < (params.T_CW ?? 28) + 5.0;
  }
  return false;
}

export function evalVar(v, x, y, sl, colV, rowV, caseObj) {
  stats.evalCalls++;
  try {
    if (!v || !v.id) return undefined;
    const c = caseObj || (bridge() && bridge().getCase()) || { id: "S1-01" };
    const params = paramsFor(c, x, y, sl, colV, rowV);
    if (c.id === "S5-04" && v.id === "flood") {
      // S5-04 contours/KPI are log10 kappa(J), finite in every cell
      // (Mode C structural conflict reads 15); singular cells are
      // hatched via maskAt(), never rendered as NaN%.
      const solv = evalSolvability(
        params.tray_k ?? x, params.DF ?? y,
        params.feedWater ?? 18, params.P_col ?? 1.5, solvMode);
      return Number.isFinite(solv.logK) ? solv.logK : 15.0;
    }
    const cat = CATALOG_BY_ID[KPI_ALIAS[v.id] || v.id];
    if (!cat) return undefined;
    // No lastResult shortcut and no hot-spot parity hack: evalVar is
    // a pure function of (case, params), identical before and after
    // the async EO point lands (stale-KPI race guard).
    const val = cat.fn(solFor(c, params));
    return Number.isFinite(val) ? val : NaN;
  } catch (_) {
    return undefined;
  }
}

const rangeCache = new Map();

function niceBounds(min, max) {
  const span = max - min;
  const pad = span > 0 ? span * 0.05 : Math.max(Math.abs(min) * 0.05, 1);
  const lo0 = min - pad, hi0 = max + pad;
  const step = Math.pow(10, Math.floor(Math.log10(Math.max(hi0 - lo0, 1e-12)))) / 2;
  const lo = Math.floor(lo0 / step) * step;
  let hi = Math.ceil(hi0 / step) * step;
  if (!(hi > lo)) hi = lo + step;
  // Trim binary noise (0.30000000000000004) without losing precision.
  const clean = n => Number(n.toPrecision(12));
  return [clean(lo), clean(hi)];
}

// Dynamic contour range: coarse sample of evalVar over the case
// x/y domain at the current slice/col/row (cache key excludes the
// live x/y so scrubbing never re-samples).
export function rangeFor(v, caseObj) {
  stats.rangeCalls++;
  try {
    const b = bridge();
    const c = caseObj || (b && b.getCase());
    if (!v || !c || !c.x) return undefined;
    const sc = scenarioFor(c);
    const st = b && b.getState ? b.getState() : {};
    const sl = c.slice ? st.sliceVal : null;
    const col = c.colAxis ? c.colAxis.stops[c.colAxis.activeIdx] : null;
    const row = c.rowAxis ? c.rowAxis.stops[c.rowAxis.activeIdx] : null;
    const key = [c.id, v.id, sl, col, row, c.id === "S5-04" ? solvMode : ""].join("|");
    const cached = rangeCache.get(key);
    if (cached) { stats.rangeCacheHits++; return cached; }

    const xMin = c.x.min ?? (sc && sc.xVar && sc.xVar.min);
    const xMax = c.x.max ?? (sc && sc.xVar && sc.xVar.max);
    const hasY = !!(c.y && Number.isFinite(c.y.min) && Number.isFinite(c.y.max));
    const nx = hasY ? 13 : 25;
    const ny = hasY ? 13 : 1;
    let min = Infinity, max = -Infinity;
    for (let j = 0; j < ny; j++) {
      const yv = hasY ? c.y.min + (j / (ny - 1)) * (c.y.max - c.y.min)
                      : (st.yVal ?? (c.y && c.y.base) ?? null);
      for (let i = 0; i < nx; i++) {
        const xv = xMin + (i / (nx - 1)) * (xMax - xMin);
        const val = evalVar(v, xv, yv, sl, col, row, c);
        if (Number.isFinite(val)) {
          if (val < min) min = val;
          if (val > max) max = val;
        }
      }
    }
    if (!Number.isFinite(min) || !Number.isFinite(max)) {
      return (Number.isFinite(v.yMin) && Number.isFinite(v.yMax))
        ? [v.yMin, v.yMax] : undefined;
    }
    const range = niceBounds(min, max);
    if (rangeCache.size >= 512) rangeCache.clear();
    rangeCache.set(key, range);
    return range;
  } catch (_) {
    return undefined;
  }
}

// ---- Exact live point -------------------------------------------

let streamWorker = null;
let streamSeq = 0;
const streamPending = new Map();

function streamPoint(params, sc) {
  if (typeof Worker === "undefined") {
    return Promise.reject(new Error("Web Worker unavailable"));
  }
  if (!streamWorker) {
    streamWorker = new Worker(new URL("./solver-worker.js", import.meta.url),
                              { type: "module" });
    streamWorker.onmessage = (event) => {
      const msg = event.data || {};
      const entry = streamPending.get(msg.id);
      if (!entry) return;
      streamPending.delete(msg.id);
      clearTimeout(entry.timer);
      if (msg.type === "result") entry.resolve(msg.result);
      else entry.reject(new Error(msg.error || "stream worker error"));
    };
    streamWorker.onerror = (err) => {
      for (const entry of streamPending.values()) {
        clearTimeout(entry.timer);
        entry.reject(new Error("stream worker failed: " + (err.message || "unknown")));
      }
      streamPending.clear();
      streamWorker = null;
    };
  }
  const id = ++streamSeq;
  const wasmUrl = new URL("../web/eo_core.wasm", import.meta.url).href;
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      streamPending.delete(id);
      reject(new Error("stream worker timeout"));
    }, 20000);
    streamPending.set(id, { resolve, reject, timer });
    streamWorker.postMessage({
      type: "point", id, pins: pinsFor(params, sc),
      swap: swapFor(params, sc), wasmUrl
    });
  });
}

function kpisFromSol(sol) {
  const kpis = {};
  for (const frozenId of Object.keys(KPI_ALIAS)) {
    const cat = CATALOG_BY_ID[KPI_ALIAS[frozenId]];
    const val = cat ? cat.fn(sol) : NaN;
    kpis[frozenId] = Number.isFinite(val) ? val : null;
  }
  return kpis;
}

function unitsFromResult(streams, sol, kpis) {
  const b = bridge();
  const meta = (b && b.UNIT_META) || {};
  const ids = Object.keys(meta).length ? Object.keys(meta)
                                        : Object.keys(UNIT_OUTLET_STREAM);
  const units = {};
  for (const uid of ids) {
    const m = meta[uid] || {};
    const outlet = UNIT_OUTLET_STREAM[uid] || null;
    const s = outlet ? streams[outlet] : null;
    let dutyMW = null, workMW = null;
    if (uid === "E-411" || uid === "T-402") dutyMW = sol.Q_reb_MW ?? null;
    if (uid === "C-404") workMW = sol.c404_MW ?? null;
    if (uid === "C-403") workMW = sol.makeup_MW ?? null;
    let status = "ok";
    const varId = m.varId || null;
    if (varId && b && b.getVar && b.checkLimit && kpis[varId] !== null &&
        kpis[varId] !== undefined) {
      status = b.checkLimit(b.getVar(varId), kpis[varId]);
    }
    units[uid] = {
      id: uid,
      title: m.title || uid,
      sec: m.sec || null,
      varId,
      outletStream: outlet,
      tempC: s ? s.tempC : null,
      pressureBar: s ? s.pressureBar : null,
      molarFlowKmolHr: s ? s.molarFlowKmolHr : null,
      massFlowKgHr: s ? s.massFlowKgHr : null,
      dutyMW, workMW, status,
      kpiValue: varId ? (kpis[varId] ?? null) : null
    };
  }
  return units;
}

let suppressSchedule = false;
let debounceTimer = null;
let lastKey = null;
let inFlightKey = null;
let pointSeq = 0;
let readyResolve = null;
const ready = new Promise(resolve => { readyResolve = resolve; });

function livePoint() {
  const b = bridge();
  if (!b || !b.getCase || !b.getState) return null;
  const c = b.getCase();
  const st = b.getState();
  if (!c) return null;
  const col = c.colAxis ? c.colAxis.stops[c.colAxis.activeIdx] : null;
  const row = c.rowAxis ? c.rowAxis.stops[c.rowAxis.activeIdx] : null;
  const params = paramsFor(c, st.xVal, st.yVal, st.sliceVal, col, row);
  return { caseObj: c, params, key: c.id + "|" + JSON.stringify(params) };
}

export function schedulePoint() {
  if (suppressSchedule) return;
  const lp = livePoint();
  if (!lp) return;
  if (lp.key === lastKey || lp.key === inFlightKey) return;
  clearTimeout(debounceTimer);
  // Re-read the live point at fire time: a captured point can be
  // stale if the user jumped again inside the debounce window.
  debounceTimer = setTimeout(() => {
    const fresh = livePoint();
    if (fresh && fresh.key !== lastKey && fresh.key !== inFlightKey) runPoint(fresh);
  }, 100);
}

export function onCaseChange() {
  // Invalidate any in-flight point from the previous case and drop
  // its result, so no stale KPI/stream/status can render against
  // the new case while the fresh point solves.
  pointSeq++;
  lastKey = null;
  inFlightKey = null;
  solvMode = "A";
  W9Solver.lastResult = null;
  // Cancel queued worker solves from the previous case so the
  // fresh point is not stuck behind a stale backlog (which left
  // lastResult null / inspector stream temps blank after cycling).
  try { getActiveSolver().cancelAll?.(); } catch (_) { /* respawn on next solve */ }
  if (streamWorker) {
    streamWorker.terminate();
    streamWorker = null;
    const err = new Error("stream solve cancelled");
    for (const entry of streamPending.values()) {
      clearTimeout(entry.timer);
      entry.reject(err);
    }
    streamPending.clear();
  }
  schedulePoint();
}

async function runPoint(lp) {
  const mySeq = ++pointSeq;
  inFlightKey = lp.key;
  const t0 = (typeof performance !== "undefined" ? performance.now() : Date.now());
  const sc = scenarioFor(lp.caseObj);
  let result;
  try {
    const [pointRes, streamRes] = await Promise.allSettled([
      getActiveSolver().solvePoint(lp.params, sc),
      streamPoint(lp.params, sc)
    ]);
    const point = pointRes.status === "fulfilled" ? pointRes.value : null;
    const stream = streamRes.status === "fulfilled" ? streamRes.value : null;
    const sol = (point && point.sol) || evalPlant(lp.params);
    const eo = (point && point.eo) || null;
    const streams = (stream && stream.streams) || {};
    const converged = eo ? !!eo.converged
      : stream ? !!stream.converged
      : sol.overall !== "bad";
    const kpis = kpisFromSol(sol);
    if (lp.caseObj.id === "S5-04") {
      kpis.flood = evalVar({ id: "flood" },
        lp.params.tray_k, lp.params.DF, null,
        lp.params.P_col, lp.params.feedWater, lp.caseObj);
    }
    result = {
      caseId: lp.caseObj.id,
      converged,
      residualNorm: (eo && eo.max_residual) ?? (stream && stream.max_residual) ?? null,
      dof: (eo && eo.dof) ?? (stream && stream.dof) ?? 0,
      totalVars: (stream && stream.n_vars) ?? (eo && eo.n_vars) ?? 776,
      totalEqns: (stream && stream.n_eqs) ?? (eo && eo.n_eqs) ?? 662,
      fixedSpecs: (stream && stream.n_pins) ?? (eo && eo.n_pins) ?? 114,
      solveMs: (typeof performance !== "undefined" ? performance.now() : Date.now()) - t0,
      source: point && point.precomputed ? "precomputed"
        : eo ? "wasm" : stream ? "wasm-streams" : "surrogate",
      params: lp.params,
      sol, eo, kpis,
      units: unitsFromResult(streams, sol, kpis),
      streams,
      error: pointRes.status === "rejected"
        ? String(pointRes.reason && pointRes.reason.message || pointRes.reason)
        : streamRes.status === "rejected"
          ? String(streamRes.reason && streamRes.reason.message || streamRes.reason)
          : null
    };
  } catch (err) {
    const sol = evalPlant(lp.params);
    const kpis = kpisFromSol(sol);
    result = {
      caseId: lp.caseObj.id,
      converged: false,
      residualNorm: null, dof: 0,
      totalVars: 776, totalEqns: 662, fixedSpecs: 114,
      solveMs: (typeof performance !== "undefined" ? performance.now() : Date.now()) - t0,
      source: "error",
      params: lp.params,
      sol, eo: null, kpis,
      units: unitsFromResult({}, sol, kpis),
      streams: {},
      error: String(err && err.message || err)
    };
  }
  if (mySeq !== pointSeq) {
    if (inFlightKey === lp.key) inFlightKey = null;
    return; // superseded by a newer point
  }
  // Sequence-token + identity guard: publish only if this point is
  // still the live case/params; otherwise discard and reschedule.
  const now = livePoint();
  if (now && now.key !== lp.key) {
    inFlightKey = null;
    if (lastKey === now.key) lastKey = null;
    schedulePoint();
    return;
  }
  inFlightKey = null;
  lastKey = lp.key;
  stats.pointSolves++;
  if (!result.converged) stats.diverged++;
  stats.lastSolveMs = result.solveMs;
  stats.lastSource = result.source;
  W9Solver.lastResult = result;
  if (typeof globalThis !== "undefined") globalThis.__W9_READY = true;
  if (readyResolve) { readyResolve(result); readyResolve = null; }
  // Refresh PFD tags / inspector / status pill from the exact point.
  // suppressSchedule + lastKey dedupe prevent a render->schedule loop.
  const b = bridge();
  if (b && b.renderLiveValues) {
    suppressSchedule = true;
    try { b.renderLiveValues(); } catch (_) { /* shell render guard */ }
    suppressSchedule = false;
  }
}

export const W9Solver = {
  evalVar, rangeFor, schedulePoint, onCaseChange,
  paramsFor, pinsFor, swapFor,
  getSolvMode, setSolvMode, solvabilityAt, maskAt,
  lastResult: null, ready, stats
};

if (typeof window !== "undefined") {
  window.W9Solver = W9Solver;
  // Initial exact point for the case the shell already selected
  // (modules are deferred; the inline shell + bridge ran first).
  schedulePoint();
}

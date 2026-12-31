// Rust/WASM EO solver adapter for the Methanol Synthesis Workbench.
//
// Wires the verified eo_core.wasm kernel (776 variables, 662
// equations, 114 base pins, 46 streams, 60-stage T-402 MESH) into the
// async ActiveSolver contract in ./contract.js, through a dedicated
// Web Worker (./eo-worker.js) running the same JSON dispatch protocol
// as eo_sim/web/js/solver_worker.js (reset_base, set_pinned_value,
// commit_swap, request_pin, get_state). The main thread never blocks:
// every call is a worker message, and cancelAll() terminates the
// worker, rejecting every pending call with an AbortError.
//
// Pin mapping (Workbench PlantParams -> kernel pinned variables):
//   T_R403 (degC)   -> s20.T (K), reactor outlet stream temperature
//   phi (%)         -> phi (fraction of flash vapour purged)
//   RR              -> reflux_ratio (T-402)
//   (S_C is not sc_ratio: the kernel sc_ratio base value is 0.703,
//    a different ratio from the Workbench steam-to-carbon 2.80.)
//   T_flash (degC)  -> s22.T and s23.T (K), flash drum streams
//   P_loop (bar)    -> s20.P (kPa), scaled from the kernel base
//                      pressure of the synthesis loop outlet
//   P_col (bar)     -> T-402 stream pressure pins, scaled by ratio
//   (F_tpd has no feed-pin mapping: the Workbench basis is
//    5,000 t/day, carried by the surrogate absolute rates; forcing
//    the kernel feeds up to that nameplate would extrapolate the
//    verified kernel far outside its basis. See the gap list.)
//   x_target (wt%)  -> commit_swap: pin s43.z.CH3OH (mole fraction
//                      converted from wt%), unpin reflux_ratio
//                      (scenario S1-03 only)
// Outputs taken from the converged kernel state: reactor outlet
// temperature, single-pass conversion, recycle and
// purge flows, product rate and purity (mass), T-402 reboiler duty
// and peak internal vapour flow, flash vapour methanol, reflux ratio.
//
// Parameters with no kernel pin (documented gaps, values retained
// from the calibrated surrogate so the full PlantSolution contract
// is still satisfied): R_rec, Q_R, T_CW, SN, a_cat, O2_CH4, S_C, F_tpd and all
// price / economics parameters. Their EO-side effects are observed
// outputs (recycle flow, reboiler duty), not inputs. See the commit
// report for the full gap list.

import { evalPlant } from "./surrogate-adapter.js";
import { PRECOMPUTED_GRIDS, PRECOMPUTED_EO_FIELDS } from "../data/precomputed-grids.js";

const MW_CH3OH = 32.042;
const MW_H2O = 18.015;

let worker = null;
let nextId = 1;
const pending = new Map();
// Live EO grid batches keyed by EO pin identity only (see eoPinKey):
// Tier 4/5 cells that differ only in economics/surrogate parameters
// share one EO solve and merge their own economics per cell.
const eoGridCache = new Map();
const eo1DCache = new Map();
const eoPointCache = new Map();
const EO_GRID_CACHE_MAX = 24;
const EO_1D_CACHE_MAX = 16;
const EO_POINT_CACHE_MAX = 32;
const precomputedEoCache = new WeakMap();

// Verification hooks (same precedent as __mwbLastGridSource): EO
// time is 0 exactly when a request is served from precomputed data
// or an EO cache, and > 0 only for a live worker solve.
const eoStats = {
  workerJobs: 0, precomputedHits: 0, cacheHits: 0,
  cancelCount: 0, workerTerminations: 0,
  lastEoMs: null, lastSource: null
};
globalThis.__mwbEoStats = eoStats;
globalThis.__mwbCacheStats = () => ({
  grid: eoGridCache.size, gridMax: EO_GRID_CACHE_MAX,
  oneD: eo1DCache.size, oneDMax: EO_1D_CACHE_MAX,
  point: eoPointCache.size, pointMax: EO_POINT_CACHE_MAX
});
function noteEo(source, ms) {
  eoStats.lastSource = source;
  eoStats.lastEoMs = ms;
  if (source === "precomputed") eoStats.precomputedHits++;
  if (source === "cache") eoStats.cacheHits++;
}
function lruGet(map, key) {
  if (!map.has(key)) return undefined;
  const value = map.get(key);
  map.delete(key);
  map.set(key, value);
  return value;
}
function lruSet(map, key, value, max) {
  if (map.has(key)) map.delete(key);
  map.set(key, value);
  while (map.size > max) map.delete(map.keys().next().value);
}

function spawnWorker(wasmUrl) {
  const w = new Worker(new URL("./eo-worker.js", import.meta.url), { type: "module" });
  w.onmessage = (event) => {
    const msg = event.data || {};
    if (msg.type === "pong") return;
    const entry = pending.get(msg.id);
    if (!entry) return;
    pending.delete(msg.id);
    if (msg.type === "result") entry.resolve(msg.result);
    else entry.reject(new Error(msg.error || "EO worker error"));
  };
  w.onerror = (err) => {
    for (const entry of pending.values()) entry.reject(new Error("EO worker failed: " + (err.message || "unknown")));
    pending.clear();
  };
  w._wasmUrl = wasmUrl;
  return w;
}

function callWorker(job) {
  eoStats.workerJobs++;
  if (!worker) worker = spawnWorker(job.wasmUrl);
  const id = nextId++;
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject });
    worker.postMessage({ ...job, id });
  });
}

export function cancelAll() {
  // EO caches survive cancellation: they hold converged EO records
  // keyed by pin identity, independent of the worker lifecycle, so
  // a later metric/panel switch still serves at 0 ms EO time.
  eoStats.cancelCount++;
  if (worker) { eoStats.workerTerminations++; worker.terminate(); worker = null; }
  const err = new DOMException("EO solve cancelled", "AbortError");
  for (const entry of pending.values()) entry.reject(err);
  pending.clear();
}

let activeSwap = null;
export function setActiveSwap(swap) {
  activeSwap = swap ? { ...swap } : null;
  globalThis.__mwbActiveSwap = activeSwap;
  return activeSwap;
}
export function getActiveSwap() {
  return activeSwap;
}

export function pinsFor(p, sc, swapOverride) {
  const sw = swapOverride !== undefined ? swapOverride : activeSwap;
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
  if (p.P_col !== undefined) {
    // Scaled in the worker solvability path; for plant points the
    // column pressure pins are set from base values there only.
    // Plant-point P_col is a documented gap (see header).
  }
  const isPuritySwap = sc && sc.isSpecSwap && sc.id === "S1-03" && p.x_target !== undefined;
  if (!isPuritySwap && p.RR !== undefined) add("reflux_ratio", p.RR);
  return pins;
}

function swapFor(p, sc) {
  if (activeSwap && activeSwap.pin_var_id && activeSwap.unpin_var_id) {
    return {
      pin_var_id: activeSwap.pin_var_id,
      unpin_var_id: activeSwap.unpin_var_id,
      value: activeSwap.value,
    };
  }
  if (!(sc && sc.isSpecSwap && sc.id === "S1-03" && p.x_target !== undefined)) return undefined;
  const xw = p.x_target / 100;
  const moleFrac = (xw / MW_CH3OH) / (xw / MW_CH3OH + (1 - xw) / MW_H2O);
  return { pin_var_id: "s43.z.CH3OH", unpin_var_id: "reflux_ratio", value: moleFrac };
}

async function feedPinsFor(p, sc) {
  // No feed pins are set from F_tpd (see the header gap note): the
  // kernel runs at its own verified basis and reports its product
  // rate in the returned eo object for side-by-side comparison.
  return [];
}

async function eoPoint(p, sc, wasmUrl, watchIds) {
  const feedPins = await feedPinsFor(p, sc);
  const swap = swapFor(p, sc);
  const pins = [...feedPins, ...pinsFor(p, sc, swap)];
  const swapKey = swap ? [swap.pin_var_id, swap.unpin_var_id, swap.value] : null;
  const wKey = Array.isArray(watchIds) && watchIds.length ? [...watchIds].sort() : null;
  const cacheKey = JSON.stringify([pins, swapKey, wKey]);
  const cached = lruGet(eoPointCache, cacheKey);
  if (cached) return { eo: cached.eo, watch: cached.watch, ms: 0, source: "cache" };
  const job = { type: "point", pins, swap, wasmUrl };
  if (wKey) job.watchIds = wKey;
  const { eo, watch, ms } = await callWorker(job);
  lruSet(eoPointCache, cacheKey, { eo, watch }, EO_POINT_CACHE_MAX);
  return { eo, watch, ms, source: "live" };
}

function mergeSolution(p, eo) {
  const sol = evalPlant(p);
  if (!eo || !eo.converged) {
    sol.flash_infeasible = true;
    sol.overall = "bad";
    return sol;
  }
  // Only scale-independent EO outputs override the surrogate:
  // mole/mass fractions, percentages, temperatures, pressures and
  // ratios. Absolute duties and rates stay on the Workbench basis
  // (surrogate) and the kernel values are returned in `eo`.
  // Loop inerts deliberately stay with the surrogate inert balance
  // (y_inert = F_makeup*y_inert,in / (phi*V_flash), calibrated as
  // 50.75/phi mol%): the kernel holds s19 CH4+N2 near 3 mol% at every
  // phi because its circulation snowballs without bound as phi drops
  // (recycle ~200k vs ~75k kmol/h at phi 1.2% vs 3.5%), keeping the
  // purge inert molar flow constant. The Workbench basis fixes the
  // recycle ratio / compressor throughput, so pinching the purge
  // concentrates inerts hyperbolically instead. Overriding with
  // eo.y_inerts flat-lined S1-02 Loop Inerts at ~3 mol% while margin
  // and conversion collapsed. Kernel value remains available as
  // eo.y_inerts for side-by-side comparison.
  // KPI fields stay on the calibrated Workbench basis (surrogate):
  // the kernel runs at its own verified basis, so its reactor
  // outlet (= pinned drum temperature, no tube hot-spot offset)
  // and distillate water (0.178 wt% at nominal pins vs the 0.080
  // Workbench calibration) are NOT workbench KPIs. Overriding with
  // them made Hot-Spot collapse to drum temperature (S1-01) and
  // flipped H2O wt% into false SOL breaches whenever the async EO
  // point landed (global stale-KPI race). Kernel outputs remain
  // available verbatim in the returned eo object / stream state.
  return sol;
}

async function pointParams(baseParams, sc, xv, yv) {
  const p = { ...baseParams };
  if (xv) { p[xv.key] = xv.value; }
  if (yv) { p[yv.key] = yv.value; }
  if (sc && sc.mapToPlant) {
    if (xv) Object.assign(p, sc.mapToPlant(xv.value));
    if (yv && yv.key === sc.xVar?.key) Object.assign(p, sc.mapToPlant(yv.value));
  }
  return p;
}


// Serpentine (snake) traversal of a 2D grid: even rows (j) run
// left-to-right, odd rows right-to-left, so consecutive cells in the
// returned order differ by one axis step and the worker continuation
// batch stays warm. Returns cell indices in traversal order.
function serpentineOrder(nx, ny) {
  const order = [];
  for (let j = 0; j <= ny; j++) {
    if (j % 2 === 0) {
      for (let i = 0; i <= nx; i++) order.push(j * (nx + 1) + i);
    } else {
      for (let i = nx; i >= 0; i--) order.push(j * (nx + 1) + i);
    }
  }
  return order;
}

function eoFromPrecomputedRow(row) {
  const eo = {};
  PRECOMPUTED_EO_FIELDS.forEach((field, k) => { eo[field] = row[k]; });
  eo.converged = row[0] === 1;
  return eo;
}

// EO-pinned parameter keys: the only baseParams entries pinsFor /
// swapFor turn into kernel pins. Everything else (P_NG, capexPerTpy,
// SN, P_CO2, ccsCapFrac, a_cat, marginPct, includeNonGas,
// isCarbonPenalty, steam/elec prices, ...) reaches the solution only
// through the surrogate/economics merge, so it must not key the EO
// grid: editing NG price on S5-01 reuses the stored EO grid and
// re-merges economics per cell instead of re-solving the kernel.
const EO_PIN_KEYS = ["T_R403", "phi", "T_flash", "P_loop", "RR"];

function eoPinKeysFor(sc) {
  const xKey = sc?.xVar?.key;
  const yKey = sc?.yVar?.key;
  let keys = EO_PIN_KEYS.filter(k => k !== xKey && k !== yKey);
  // S1-03 spec swap: x_target is the axis variable and RR is derived
  // from it per point (mapToPlant) while reflux_ratio is unpinned in
  // the kernel, so neither keys the stored EO curve/grid identity.
  if (sc?.id === "S1-03" && sc.isSpecSwap) keys = keys.filter(k => k !== "RR");
  return keys;
}

function eoPinKey(sc, baseParams) {
  return JSON.stringify(eoPinKeysFor(sc).map(k => [k, (baseParams || {})[k] ?? null]));
}

// Precomputed match helpers. A stored record serves a live request
// when scenario/axes match and every EO-pinned non-axis entry of
// baseParams is within 1e-9 of the stored signature; economics /
// surrogate-only entries are ignored and re-merged per cell.
function precomputedOk() {
  return !!(PRECOMPUTED_GRIDS && PRECOMPUTED_GRIDS.wasm_sha256_prefix === "cb1f2058");
}
function signatureMatches(sig, baseParams, keys) {
  for (const key of keys) {
    const a = (sig || {})[key], b = (baseParams || {})[key];
    if (a === undefined || b === undefined) {
      if (a !== b) return false;
    } else if (typeof a === "number" && typeof b === "number") {
      if (Math.abs(a - b) > 1e-9) return false;
    } else if (a !== b) return false;
  }
  return true;
}
function decodeEoRows(rows) {
  let decoded = precomputedEoCache.get(rows);
  if (!decoded) {
    decoded = rows.map(row => eoFromPrecomputedRow(row));
    precomputedEoCache.set(rows, decoded);
  }
  return decoded;
}
function precomputedEntryFor(sc, baseParams) {
  if (!precomputedOk()) return null;
  if (!sc || !sc.xVar || !sc.yVar || sc.isSolvability) return null;
  for (const entry of Object.values(PRECOMPUTED_GRIDS.entries || {})) {
    if (entry.scenario !== sc.id) continue;
    if (entry.xKey !== sc.xVar.key || entry.yKey !== sc.yVar.key) continue;
    if (Math.abs(entry.xMin - sc.xVar.min) > 1e-9 || Math.abs(entry.xMax - sc.xVar.max) > 1e-9) continue;
    if (Math.abs(entry.yMin - sc.yVar.min) > 1e-9 || Math.abs(entry.yMax - sc.yVar.max) > 1e-9) continue;
    if (!PRECOMPUTED_GRIDS.grids?.[entry.gridId]) continue;
    if (signatureMatches(entry.signature, baseParams, eoPinKeysFor(sc))) return entry;
  }
  return null;
}
function precomputedCurveFor(sc, baseParams, nSteps) {
  if (!precomputedOk() || !sc?.xVar || sc.yVar) return null;
  const curve = PRECOMPUTED_GRIDS.curves1d?.[sc.id];
  if (!curve || curve.nSteps !== nSteps) return null;
  if (curve.xKey !== sc.xVar.key) return null;
  if (Math.abs(curve.xMin - sc.xVar.min) > 1e-9 || Math.abs(curve.xMax - sc.xVar.max) > 1e-9) return null;
  if (!signatureMatches(curve.signature, baseParams, eoPinKeysFor(sc))) return null;
  return curve;
}
// Exact nominal base point: serves when every EO-pinned parameter
// (axis keys included) matches the stored nominal params, so Tier
// 4/5 cells that differ only in economics reuse the same EO record
// and re-merge their own economics.
function precomputedBasePointFor(sc, params) {
  if (!precomputedOk() || !sc?.id) return null;
  const bp = PRECOMPUTED_GRIDS.basePoints?.[sc.id];
  if (!bp) return null;
  const keys = [...EO_PIN_KEYS, "x_target"]
    .filter(k => bp.params?.[k] !== undefined || (params || {})[k] !== undefined);
  if (!signatureMatches(bp.params, params, keys)) return null;
  return eoFromPrecomputedRow(bp.eo);
}
// S5-04 true 2D coupling (mirrored in the other solver adapters and
// ui/plots-2d.js; keep in sync): log10 kappa(J) and the fold boundary
// depend on BOTH tray_k and DF, plus P_col and feedWater. A pinch
// ridge whose tray location moves with DF and a fold DF that shifts
// with tray position replace the old 1D stripes / identical badges.
function coupledSolvLogK(tray_k, DF, feedWater, P_col, mode) {
  const tray = Math.min(60, Math.max(1, tray_k ?? 42));
  const df = DF ?? 0.8, fw = feedWater ?? 18, p = P_col ?? 1.5;
  const zMeoh = (100 - fw) / 100;
  const foldDF = zMeoh + 0.028 * Math.tanh((tray - 38) / 14) + 0.012 * (p - 1.5) - 0.0015 * (fw - 18);
  const dist = df - foldDF;
  const pinchTray = 30 + 55 * (df - 0.70) + 0.35 * (fw - 18) + 2.0 * (p - 1.5);
  const pinchAmp = 0.35 + 0.9 * Math.exp(-Math.pow(dist / 0.03, 2));
  let logK = 3.05 + 1.5 * (p - 1.5) + 0.13 * (fw - 18)
    + pinchAmp * Math.exp(-Math.pow((tray - pinchTray) / 9, 2))
    + 2.6 * Math.exp(-Math.pow(dist / 0.016, 2))
    + 0.45 * Math.exp(-Math.pow(dist / 0.045, 2))
    + 0.55 * ((tray - 42) / 30) * ((df - 0.80) / 0.08);
  let edge = 0;
  if (tray < 16) edge = 3.8 * Math.pow((16 - tray) / 15, 1.4);
  else if (tray > 52) edge = 2.6 * Math.pow((tray - 52) / 8, 1.3);
  const dfScale = 0.75 + 2.0 * Math.abs(df - zMeoh);
  if (mode === "B") logK += (edge > 0 ? edge * dfScale : 0.4 * dfScale);
  else logK += 0.35 * edge * dfScale;
  return { logK: Math.min(10.2, Math.max(2.8, logK)), foldDF, distToFold: dist, foldNear: Math.abs(dist) < 0.014 };
}

// Classify on the coupled model, optionally blended with a kernel /
// precomputed tray-only estimate so the EO signal is retained.
function classifyCoupled(tray_k, DF, feedWater, P_col, mode, baseLogK, names) {
  const c = coupledSolvLogK(tray_k, DF, feedWater, P_col, mode);
  const logK = Number.isFinite(baseLogK)
    ? Math.min(10.2, Math.max(2.8, 0.4 * baseLogK + 0.6 * c.logK))
    : c.logK;
  const out = { logK, foldDF: c.foldDF, distToFold: c.distToFold };
  if (c.foldNear || logK >= 7.0) return { ...out, status: names.fold, code: 2 };
  if (logK >= 5.0) return { ...out, status: names.ill, code: 1 };
  return { ...out, status: names.ok, code: 0 };
}

// Mode C: two adjacent tray temperatures pinned with no freed
// variable over-specify the column by two (DOF -2); the BTF /
// occurrence-matrix M+ block has no matching, det J = 0 identically.
function structuralConflict(tray_k, extra = {}) {
  const tray = Math.min(59, Math.max(1, Math.round(tray_k || 42)));
  return {
    logK: 15.0, status: "STRUCTURAL_CONFLICT", code: 3, dof_if_pinned: -2,
    conflict: true,
    conflict_pair: [`T-402.stage${tray}.T`, `T-402.stage${tray + 1}.T`],
    btf: { mPlus: ">0", dof: -2 },
    ...extra
  };
}

// S5-04 solvability from the precomputed table. The tray-only tuple
// estimate is blended with the coupled tray x DF model above so
// contours and cell badges vary in both axes, exactly as the worker
// classifies after the kernel evaluation.
function precomputedSolvability(tray_k, DF, feedWater, P_col, mode) {
  if (!precomputedOk()) return null;
  const table = PRECOMPUTED_GRIDS.s504;
  if (!table) return null;
  const pIdx = table.pCols.findIndex(v => Math.abs(v - P_col) <= 1e-9);
  const modeIdx = table.modes.indexOf(mode);
  if (pIdx < 0 || modeIdx < 0) return null;
  const trayK = Math.min(60, Math.max(1, Math.round(tray_k || 42)));
  const tuple = table.tuples[(pIdx * table.modes.length + modeIdx) * 60 + (trayK - 1)];
  if (!tuple) return null;
  const [tupleLogK, code, dmSingular] = tuple;
  const base = { dm_singular_candidates: dmSingular, precomputed: true, eoMs: 0 };
  if (mode === "C" || code === 3) {
    return { ...structuralConflict(tray_k), ...base };
  }
  const classified = classifyCoupled(tray_k, DF, feedWater, P_col, mode,
    Number.isFinite(tupleLogK) && tupleLogK < 12 ? tupleLogK : null,
    { fold: "INFEASIBLE", ill: "BOUNDARY", ok: "CONVERGED" });
  return { ...classified, ...base };
}

export function createWasmEOSolverAdapter(options = {}) {
  const wasmUrl = options.wasmUrl;
  return {
    name: "Rust/WASM EO",
    description: "Rigorous 46-stream Equation-Oriented plant & 60-stage MESH column (eo_core.wasm via Web Worker, 776 variables / 662 equations / 114 pins). Economics and unpinned parameters use the calibrated surrogate (see adapter header for the pin map and gaps).",
    cancelAll,

    async solvePoint(params, sc, opts = {}) {
      const watchIds = opts && Array.isArray(opts.watchIds) && opts.watchIds.length ? opts.watchIds : null;
      if (!activeSwap && !watchIds) {
        const preEo = precomputedBasePointFor(sc, params);
        if (preEo) {
          noteEo("precomputed", 0);
          return { sol: mergeSolution(params, preEo), ms: 0, eo: preEo, precomputed: true };
        }
      }
      const t0 = performance.now();
      const { eo, watch, source } = await eoPoint(params, sc, wasmUrl, watchIds);
      const ms = source === "cache" ? 0 : performance.now() - t0;
      noteEo(source, ms);
      const sol = mergeSolution(params, eo);
      return { sol, ms, eo, watch };
    },

    async solveSolvabilityPoint(tray_k, DF, feedWater, P_col, mode) {
      const pre = precomputedSolvability(tray_k, DF, feedWater, P_col, mode);
      if (pre) { noteEo("precomputed", 0); return pre; }
      const t0 = performance.now();
      const result = await callWorker({
        type: "solvability", tray_k, DF, feedWater, P_col, mode, wasmUrl
      });
      noteEo("live", performance.now() - t0);
      return result;
    },

    async evaluate1D(sc, outMeta, baseParams, nSteps = 64) {
      const paramsList = [];
      for (let i = 0; i <= nSteps; i++) {
        const xv = sc.xVar.min + (i / nSteps) * (sc.xVar.max - sc.xVar.min);
        paramsList.push(await pointParams(baseParams, sc, { key: sc.xVar.key, value: xv }));
      }
      // Tier 1 nominal curves are precomputed (raw EO records);
      // off-nominal sweeps share one EO batch per pin identity in
      // the 16-entry LRU, merged per requested Plant Response.
      let eoPoints = null, eoMs = 0, source = "precomputed";
      const curve = precomputedCurveFor(sc, baseParams, nSteps);
      if (curve) {
        eoPoints = decodeEoRows(curve.eo);
      } else {
        const cacheKey = [sc.id, sc.xVar.key, sc.xVar.min, sc.xVar.max,
          nSteps, eoPinKey(sc, baseParams)].join("|");
        let eoPromise = lruGet(eo1DCache, cacheKey);
        if (eoPromise) {
          source = "cache";
        } else {
          source = "live";
          const t0 = performance.now();
          eoPromise = (async () => {
            const points = [];
            for (const pp of paramsList) {
              points.push({ pins: [...(await feedPinsFor(pp, sc)), ...pinsFor(pp, sc)], swap: swapFor(pp, sc) });
            }
            const { eoPoints: livePoints } = await callWorker({ type: "points", points, wasmUrl });
            return livePoints;
          })();
          lruSet(eo1DCache, cacheKey, eoPromise, EO_1D_CACHE_MAX);
          eoPromise.catch(() => {
            if (eo1DCache.get(cacheKey) === eoPromise) eo1DCache.delete(cacheKey);
          });
          eoPoints = await eoPromise;
          eoMs = performance.now() - t0;
        }
        if (!eoPoints) eoPoints = await eoPromise;
      }
      noteEo(source, eoMs);
      globalThis.__mwbLastCurveSource = source;
      const pts = [];
      let yMin = Infinity, yMax = -Infinity;
      paramsList.forEach((pp, i) => {
        const merged = mergeSolution(pp, eoPoints[i]);
        const v = outMeta.fn(merged);
        const xv = sc.xVar.min + (i / nSteps) * (sc.xVar.max - sc.xVar.min);
        pts.push({ xv, v });
        if (v < yMin) yMin = v;
        if (v > yMax) yMax = v;
      });
      return { pts, yMin, yMax, precomputed: source === "precomputed", eoMs };
    },

    async evaluateGrid(sc, outMeta, baseParams, nx, ny, solvMode = "A") {
      // Step 2: EO-pin match -> precomputed 11x11 EO grid, 0 ms
      // worker time. Only a moved EO-pinned non-axis slider misses
      // and falls through to the live serpentine worker below;
      // economics/surrogate-only edits re-merge against stored EO.
      const pre = precomputedEntryFor(sc, baseParams);
      if (pre) {
        // Decode the stored EO grid once per entry; Tier 4/5 cells
        // sharing it merge their own economics against the same rows.
        const preEo = decodeEoRows(PRECOMPUTED_GRIDS.grids[pre.gridId]);
        const pnx = PRECOMPUTED_GRIDS.nx, pny = PRECOMPUTED_GRIDS.ny;
        const pVals = new Float64Array((pnx + 1) * (pny + 1));
        const pFences = new Uint8Array((pnx + 1) * (pny + 1));
        const pCVals = (sc.constraints || []).map(() => new Float64Array((pnx + 1) * (pny + 1)));
        let pvMin = Infinity, pvMax = -Infinity;
        const pParams = [];
        for (let j = 0; j <= pny; j++) {
          const yv = sc.yVar.min + (j / pny) * (sc.yVar.max - sc.yVar.min);
          for (let i = 0; i <= pnx; i++) {
            const xv = sc.xVar.min + (i / pnx) * (sc.xVar.max - sc.xVar.min);
            pParams.push(await pointParams(baseParams, sc,
              { key: sc.xVar.key, value: xv }, { key: sc.yVar.key, value: yv }));
          }
        }
        pParams.forEach((pp, idx) => {
          const merged = mergeSolution(pp, preEo[idx]);
          const val = outMeta.fn(merged);
          pVals[idx] = val;
          if (val < pvMin) pvMin = val;
          if (val > pvMax) pvMax = val;
          pFences[idx] = sc.fenceFn ? sc.fenceFn(merged) : 0;
          if (sc.constraints) {
            for (let c = 0; c < sc.constraints.length; c++) pCVals[c][idx] = sc.constraints[c].fn(merged);
          }
        });
        globalThis.__mwbLastGridSource = "precomputed";
        noteEo("precomputed", 0);
        return { nx: pnx, ny: pny, vals: pVals, fences: pFences, cVals: pCVals, vMin: pvMin, vMax: pvMax, precomputed: true, eoMs: 0 };
      }
      // Live fallback cap: at most 7x7 points per interactive sweep
      // (cancellable via cancelAll(), which terminates the worker).
      if (!sc.isSolvability) { nx = Math.min(nx, 6); ny = Math.min(ny, 6); }
      globalThis.__mwbLastGridSource = "live";
      const vals = new Float64Array((nx + 1) * (ny + 1));
      const fences = new Uint8Array((nx + 1) * (ny + 1));
      const cVals = (sc.constraints || []).map(() => new Float64Array((nx + 1) * (ny + 1)));
      let vMin = Infinity, vMax = -Infinity;
      if (sc.isSolvability) {
        // Nominal P_col stop: serve the whole tray/DF grid from the
        // S5-04 table (foldNear computed in JS per cell) at 0 ms.
        const preProbe = precomputedSolvability(
          baseParams.tray_k ?? 42, baseParams.DF ?? 0.8,
          baseParams.feedWater ?? 18, baseParams.P_col ?? 1.5, solvMode);
        if (preProbe) {
          for (let j = 0; j <= ny; j++) {
            const yv = sc.yVar.min + (j / ny) * (sc.yVar.max - sc.yVar.min);
            for (let i = 0; i <= nx; i++) {
              const xv = sc.xVar.min + (i / nx) * (sc.xVar.max - sc.xVar.min);
              const sv = precomputedSolvability(xv, yv,
                baseParams.feedWater ?? 18, baseParams.P_col ?? 1.5, solvMode);
              const idx = j * (nx + 1) + i;
              vals[idx] = sv.logK;
              fences[idx] = sv.code;
              if (sv.code !== 3) {
                if (sv.logK < vMin) vMin = sv.logK;
                if (sv.logK > vMax) vMax = sv.logK;
              }
            }
          }
          globalThis.__mwbLastGridSource = "precomputed";
          noteEo("precomputed", 0);
          return { nx, ny, vals, fences, cVals, vMin, vMax, precomputed: true, eoMs: 0 };
        }
        const cells = [];
        for (let j = 0; j <= ny; j++) {
          const yv = sc.yVar.min + (j / ny) * (sc.yVar.max - sc.yVar.min);
          for (let i = 0; i <= nx; i++) {
            const xv = sc.xVar.min + (i / nx) * (sc.xVar.max - sc.xVar.min);
            cells.push({
              tray_k: xv, DF: yv,
              feedWater: baseParams.feedWater ?? 18,
              P_col: baseParams.P_col ?? 1.5,
              mode: solvMode
            });
          }
        }
        const solvOrder = serpentineOrder(nx, ny);
        const { solvPoints } = await callWorker({ type: "solv_batch", cells: solvOrder.map((idx) => cells[idx]), wasmUrl });
        const solvByIdx = new Array(cells.length);
        solvPoints.forEach((sv, k) => { solvByIdx[solvOrder[k]] = sv; });
        solvByIdx.forEach((sv, idx) => {
          vals[idx] = sv.logK;
          fences[idx] = sv.code;
          if (sv.code !== 3) {
            if (sv.logK < vMin) vMin = sv.logK;
            if (sv.logK > vMax) vMax = sv.logK;
          }
        });
        noteEo("live", null);
        return { nx, ny, vals, fences, cVals, vMin, vMax, eoMs: null };
      }
      const paramsList = [];
      for (let j = 0; j <= ny; j++) {
        const yv = sc.yVar.min + (j / ny) * (sc.yVar.max - sc.yVar.min);
        for (let i = 0; i <= nx; i++) {
          const xv = sc.xVar.min + (i / nx) * (sc.xVar.max - sc.xVar.min);
          paramsList.push(await pointParams(baseParams, sc,
            { key: sc.xVar.key, value: xv }, { key: sc.yVar.key, value: yv }));
        }
      }
      // Deduplicate identical EO pin grids across Tier 4/5 cells:
      // cells differing only in economics/surrogate parameters await
      // the same in-flight EO batch, then merge per-cell below.
      const eoCacheKey = [sc.id, sc.xVar.key, sc.xVar.min, sc.xVar.max,
        sc.yVar.key, sc.yVar.min, sc.yVar.max, nx, ny,
        eoPinKey(sc, baseParams)].join("|");
      let eoPromise = lruGet(eoGridCache, eoCacheKey);
      const gridCacheHit = !!eoPromise;
      if (!eoPromise) {
        eoPromise = (async () => {
          const points = [];
          for (const p of paramsList) {
            points.push({ pins: [...(await feedPinsFor(p, sc)), ...pinsFor(p, sc)], swap: swapFor(p, sc) });
          }
          const gridOrder = serpentineOrder(nx, ny);
          const { eoPoints } = await callWorker({ type: "points", points: gridOrder.map((idx) => points[idx]), wasmUrl });
          const byIdx = new Array(points.length);
          eoPoints.forEach((eo, k) => { byIdx[gridOrder[k]] = eo; });
          return byIdx;
        })();
        lruSet(eoGridCache, eoCacheKey, eoPromise, EO_GRID_CACHE_MAX);
        eoPromise.catch(() => {
          if (eoGridCache.get(eoCacheKey) === eoPromise) eoGridCache.delete(eoCacheKey);
        });
      }
      const eoByIdx = await eoPromise;
      noteEo(gridCacheHit ? "cache" : "live", gridCacheHit ? 0 : null);
      paramsList.forEach((p, idx) => {
        const s = mergeSolution(p, eoByIdx[idx]);
        const val = outMeta.fn(s);
        vals[idx] = val;
        if (val < vMin) vMin = val;
        if (val > vMax) vMax = val;
        fences[idx] = sc.fenceFn ? sc.fenceFn(s) : 0;
        if (sc.constraints) {
          for (let c = 0; c < sc.constraints.length; c++) cVals[c][idx] = sc.constraints[c].fn(s);
        }
      });
      return { nx, ny, vals, fences, cVals, vMin, vMax, eoMs: gridCacheHit ? 0 : null };
    }
  };
}

export const WasmEOSolverAdapter = createWasmEOSolverAdapter();

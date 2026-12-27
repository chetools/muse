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
//   (F_tpd has no feed-pin mapping: the kernel base product rate
//    is about 1,372 t/day at the nominal pins, which is the
//    Workbench basis since Step 2; forcing the feeds up to a larger
//    nameplate would extrapolate the verified kernel far outside
//    its basis. See the gap list.)
//   x_target (wt%)  -> commit_swap: pin s43.z.CH3OH (mole fraction
//                      converted from wt%), unpin reflux_ratio
//                      (scenario S1-03 only)
// Outputs taken from the converged kernel state: loop inerts,
// reactor outlet temperature, single-pass conversion, recycle and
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
const precomputedEoCache = new WeakMap();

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
  if (!worker) worker = spawnWorker(job.wasmUrl);
  const id = nextId++;
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject });
    worker.postMessage({ ...job, id });
  });
}

export function cancelAll() {
  eoGridCache.clear();
  if (worker) { worker.terminate(); worker = null; }
  const err = new DOMException("EO solve cancelled", "AbortError");
  for (const entry of pending.values()) entry.reject(err);
  pending.clear();
}

function pinsFor(p, sc) {
  const pins = [];
  const add = (id, value) => { if (Number.isFinite(value)) pins.push([id, value]); };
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

async function eoPoint(p, sc) {
  const feedPins = await feedPinsFor(p, sc);
  const pins = [...feedPins, ...pinsFor(p, sc)];
  const { eo, ms } = await callWorker({ type: "point", pins, swap: swapFor(p, sc) });
  return { eo, ms };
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
  sol.y_inerts = eo.y_inerts;
  sol.T_hotspot = eo.T_reactor_out_C;
  // conv_sp stays with the surrogate: the kernel exports no
  // per-pass conversion matching the Workbench definition
  // (net methanol per loop carbon is returned in eo.conv_sp).
  sol.RR = eo.reflux_ratio;
  // Step 2 basis: EO absolute rate and reboiler duty are the single
  // source of truth at the kernel basis (~1,372 t/day nominal).
  sol.F_tpd = eo.product_tpd;
  sol.Q_reb_MW = eo.Q_reb_MW;
  sol.phi = eo.phi_frac * 100;
  sol.x_MeOH_wt = eo.x_MeOH_wt;
  sol.x_H2O_wt = eo.x_H2O_wt;
  sol.y_meoh_v = eo.y_meoh_v;
  sol.P_loop = eo.P_reactor_out_bar;
  sol.T_flash = eo.T_flash_C;
  // Re-derive the status flags for the EO-overridden fields using
  // the same thresholds as the surrogate, so fences stay consistent.
  sol.sol = {
    ...sol.sol,
    hotspot: sol.T_hotspot > 300 ? "bad" : (sol.T_hotspot > 270 ? "warn" : "ok"),
    inerts: sol.y_inerts > 24 ? "bad" : (sol.y_inerts > 20 ? "warn" : "ok"),
    spec: (sol.x_MeOH_wt < 99.85 || sol.x_H2O_wt > 0.100) ? "bad" : "ok",
    flood: sol.jet_flood > 85 ? "bad" : (sol.jet_flood > 80 ? "warn" : "ok")
  };
  const states = Object.values(sol.sol);
  sol.overall = states.includes("bad") ? "bad" : (states.includes("warn") ? "warn" : "ok");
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
  const keys = EO_PIN_KEYS.filter(k => k !== sc.xVar.key && k !== sc.yVar.key);
  if (sc.id === "S1-03" && sc.isSpecSwap) keys.push("x_target");
  return keys;
}

function eoPinKey(sc, baseParams) {
  return JSON.stringify(eoPinKeysFor(sc).map(k => [k, (baseParams || {})[k] ?? null]));
}

// Precomputed-grid match: same scenario and axes, and every EO-pinned
// non-axis entry of baseParams within 1e-9 of the stored signature.
// Economics/surrogate-only signature entries are ignored (they are
// re-merged per cell from baseParams). Returns the entry or null.
function precomputedEntryFor(sc, baseParams) {
  if (!PRECOMPUTED_GRIDS || PRECOMPUTED_GRIDS.wasm_sha256_prefix !== "ff93073a") return null;
  if (!sc || !sc.xVar || !sc.yVar || sc.isSolvability) return null;
  for (const entry of Object.values(PRECOMPUTED_GRIDS.entries)) {
    if (entry.scenario !== sc.id) continue;
    if (entry.xKey !== sc.xVar.key || entry.yKey !== sc.yVar.key) continue;
    if (Math.abs(entry.xMin - sc.xVar.min) > 1e-9 || Math.abs(entry.xMax - sc.xVar.max) > 1e-9) continue;
    if (Math.abs(entry.yMin - sc.yVar.min) > 1e-9 || Math.abs(entry.yMax - sc.yVar.max) > 1e-9) continue;
    const sig = entry.signature || {};
    let ok = true;
    for (const key of eoPinKeysFor(sc)) {
      const a = sig[key], b = (baseParams || {})[key];
      if (a === undefined || b === undefined) {
        if (a !== b) { ok = false; break; }
      } else if (typeof a === "number" && typeof b === "number") {
        if (Math.abs(a - b) > 1e-9) { ok = false; break; }
      } else if (a !== b) { ok = false; break; }
    }
    if (ok) return entry;
  }
  return null;
}

export function createWasmEOSolverAdapter(options = {}) {
  const wasmUrl = options.wasmUrl;
  return {
    name: "Rust/WASM EO",
    description: "Rigorous 46-stream Equation-Oriented plant & 60-stage MESH column (eo_core.wasm via Web Worker, 776 variables / 662 equations / 114 pins). Economics and unpinned parameters use the calibrated surrogate (see adapter header for the pin map and gaps).",
    cancelAll,

    async solvePoint(params, sc) {
      const t0 = performance.now();
      const { eo } = await eoPoint(params, sc);
      const sol = mergeSolution(params, eo);
      return { sol, ms: performance.now() - t0, eo };
    },

    async solveSolvabilityPoint(tray_k, DF, feedWater, P_col, mode) {
      const result = await callWorker({
        type: "solvability", tray_k, DF, feedWater, P_col, mode, wasmUrl
      });
      return result;
    },

    async evaluate1D(sc, outMeta, baseParams, nSteps = 64) {
      // Monotonic ascending sweep: points are sent in x order so the
      // worker continuation batch walks from the nearest warm anchor
      // (the previous point) at every step.
      const paramsList = [];
      for (let i = 0; i <= nSteps; i++) {
        const xv = sc.xVar.min + (i / nSteps) * (sc.xVar.max - sc.xVar.min);
        paramsList.push(await pointParams(baseParams, sc, { key: sc.xVar.key, value: xv }));
      }
      const points = [];
      for (const p of paramsList) {
        points.push({ pins: [...(await feedPinsFor(p, sc)), ...pinsFor(p, sc)], swap: swapFor(p, sc) });
      }
      const { eoPoints } = await callWorker({ type: "points", points, wasmUrl });
      const pts = [];
      let yMin = Infinity, yMax = -Infinity;
      paramsList.forEach((p, i) => {
        const s = mergeSolution(p, eoPoints[i]);
        const v = outMeta.fn(s);
        const xv = sc.xVar.min + (i / nSteps) * (sc.xVar.max - sc.xVar.min);
        pts.push({ xv, v });
        if (v < yMin) yMin = v;
        if (v > yMax) yMax = v;
      });
      return { pts, yMin, yMax };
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
        let preEo = precomputedEoCache.get(pre);
        if (!preEo) {
          preEo = pre.eo.map(row => eoFromPrecomputedRow(row));
          precomputedEoCache.set(pre, preEo);
        }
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
        return { nx: pnx, ny: pny, vals: pVals, fences: pFences, cVals: pCVals, vMin: pvMin, vMax: pvMax, precomputed: true };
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
        return { nx, ny, vals, fences, cVals, vMin, vMax };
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
      let eoPromise = eoGridCache.get(eoCacheKey);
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
        if (eoGridCache.size >= 8) eoGridCache.delete(eoGridCache.keys().next().value);
        eoGridCache.set(eoCacheKey, eoPromise);
        eoPromise.catch(() => {
          if (eoGridCache.get(eoCacheKey) === eoPromise) eoGridCache.delete(eoCacheKey);
        });
      }
      const eoByIdx = await eoPromise;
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
      return { nx, ny, vals, fences, cVals, vMin, vMax };
    }
  };
}

export const WasmEOSolverAdapter = createWasmEOSolverAdapter();

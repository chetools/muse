// Generate precomputed 11x11 EO contour grids for the Methanol
// Synthesis Workbench (Step 2).
//
// Usage: node eo_sim/workbench/tools/gen_precomputed_grids.mjs
//
// Loads eo_sim/web/eo_core.wasm directly in Node, walks every
// default Workbench 2D scenario (all scenarios with an x/y axis
// pair, skipping solvability-only scenarios such as S5-04) on an
// 11x11 grid in warm serpentine order at the scenario nominal
// (non-axis parameters at their scenario bases / regime stops),
// and writes eo_sim/workbench/data/precomputed-grids.js with the
// compact EO point for every cell. The wasm-adapter returns these
// grids immediately when the live request signature matches the
// stored nominal signature exactly (within 1e-9).
//
// Job 1 (20-case 0 ms precomputation): the 46 nominal 2D entries
// share only 16 distinct EO grids (Tier 4/5 regime/matrix cells
// differ only in economics/surrogate parameters), so entries carry
// a gridId into the deduplicated `grids` table. Floats are rounded
// to 6 decimals (max_residual to 3 significant figures). Tier 1
// 1D curves (S1-01..S1-03, nSteps=64, raw 18-field EO records),
// the S5-04 solvability table (3 P_col stops x 60 tray_k x 3 modes
// = 540 tuples; the DF/feedWater fold test is applied in JS), and
// one exact nominal base-point EO record per scenario are stored
// alongside, so every base case serves at 0 ms EO time.
import { readFileSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { gzipSync } from "node:zlib";
import { SCENARIOS } from "../data/scenarios.js";

const WASM_PATH = new URL("../../web/eo_core.wasm", import.meta.url).pathname;
const OUT_PATH = new URL("../data/precomputed-grids.js", import.meta.url).pathname;
const NX = 10, NY = 10; // 11x11 points

const bytes = readFileSync(WASM_PATH);
const wasmPrefix = createHash("sha256").update(bytes).digest("hex").slice(0, 8);
if (wasmPrefix !== "d964bef6") throw new Error("eo_core.wasm prefix " + wasmPrefix + " != d964bef6");
const { instance } = await WebAssembly.instantiate(bytes, {});
const ex = instance.exports;

function call(request) {
  const payload = new TextEncoder().encode(JSON.stringify(request));
  new Uint8Array(ex.memory.buffer, ex.eo_in_buf_ptr(), payload.length).set(payload);
  const rc = ex.eo_dispatch(payload.length);
  if (rc !== 0) throw new Error("kernel dispatch failed (" + rc + ")");
  const out = new Uint8Array(ex.memory.buffer, ex.eo_out_buf_ptr(), ex.eo_out_buf_len());
  return JSON.parse(new TextDecoder().decode(out));
}

const MW = [2.016, 28.01, 44.01, 16.04, 28.014, 32.0, 18.015, 32.042];
const MW_CH3OH = 32.042, MW_H2O = 18.015;

function compact(state) {
  const stream = (id) => state.streams.find((s) => s.id === id);
  const variable = (id) => {
    const v = state.variables.find((x) => x.id === id);
    return v ? v.value : NaN;
  };
  const s19 = stream("s19"), s20 = stream("s20"), s23 = stream("s23");
  const s26 = stream("s26"), s27 = stream("s27"), s42 = stream("s42"), s43 = stream("s43");
  let vMax = 0;
  for (const v of state.variables) {
    if (/^t402\.stage\d+\.V$/.test(v.id)) vMax = Math.max(vMax, v.value);
  }
  const vStrip = variable("t402.stage60.V");
  const xB = s42.z[7];
  const dhBot = xB * 35200 + (1 - xB) * 40650;
  const qRebMW = vStrip * dhBot * 1.02 / 3.6e6;
  const mass43 = s43.comp.reduce((sum, c, i) => sum + c * MW[i], 0);
  const carbonIn = s19.comp[1] + s19.comp[2] + s19.comp[3] + s19.comp[7];
  const convSp = carbonIn > 0
    ? 100 * Math.max(0, s20.comp[7] - s19.comp[7]) / carbonIn : NaN;
  return {
    converged: !!state.converged,
    max_residual: state.max_residual,
    reflux_ratio: variable("reflux_ratio"),
    phi_frac: variable("phi"),
    sc_ratio: variable("sc_ratio"),
    T_reactor_out_C: s20.T - 273.15,
    T_flash_C: s23.T - 273.15,
    P_reactor_out_bar: s20.P / 100,
    y_inerts: 100 * (s19.z[3] + s19.z[4]),
    y_meoh_v: 100 * s23.z[7],
    conv_sp: convSp,
    recycle_kmol_h: s27.F,
    purge_kmol_h: s26.F,
    product_tpd: mass43 * 24 / 1000,
    x_MeOH_wt: mass43 > 0 ? 100 * s43.comp[7] * MW[7] / mass43 : NaN,
    x_H2O_wt: mass43 > 0 ? 100 * s43.comp[6] * MW[6] / mass43 : NaN,
    Q_reb_MW: qRebMW,
    V_int_t402_kmol_h: vMax
  };
}

const EO_FIELDS = ["converged", "max_residual", "reflux_ratio", "phi_frac", "sc_ratio",
  "T_reactor_out_C", "T_flash_C", "P_reactor_out_bar", "y_inerts", "y_meoh_v",
  "conv_sp", "recycle_kmol_h", "purge_kmol_h", "product_tpd", "x_MeOH_wt",
  "x_H2O_wt", "Q_reb_MW", "V_int_t402_kmol_h"];

// Pin mapping duplicated from solver/wasm-adapter.js (pinsFor/swapFor).
function pinsFor(p, sc) {
  const pins = [];
  const add = (id, value) => { if (Number.isFinite(value)) pins.push([id, value]); };
  if (p.T_R403 !== undefined) add("s20.T", p.T_R403 + 273.15);
  if (p.phi !== undefined) add("phi", p.phi / 100);
  if (p.T_flash !== undefined) { add("s22.T", p.T_flash + 273.15); add("s23.T", p.T_flash + 273.15); }
  if (p.P_loop !== undefined) add("s20.P", 7150 * (p.P_loop / 71.5));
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

function applyPointFull(point) {
  let state = call({ cmd: "reset_base" });
  if (point.swap) {
    state = call({ cmd: "commit_swap", pin_var_id: point.swap.pin_var_id, unpin_var_id: point.swap.unpin_var_id, value: point.swap.value });
    if (!state.ok) throw new Error("commit_swap failed for " + point.swap.pin_var_id);
  }
  for (const [varId, value] of point.pins || []) {
    state = call({ cmd: "set_pinned_value", var_id: varId, value });
    if (!state.ok) throw new Error("set_pinned_value failed for " + varId);
  }
  return state;
}

// Warm serpentine batch, mirroring the eo-worker "points" handler:
// reset once, then apply only pins changed from the previous point.
function solveBatchWarm(points) {
  let current = new Map();
  let currentSwap = undefined;
  let started = false;
  return points.map((point) => {
    const swapKey = point.swap ? point.swap.pin_var_id + "=" + point.swap.value : "";
    const want = new Map(point.pins || []);
    let reset = !started || swapKey !== currentSwap;
    if (!reset) {
      for (const id of current.keys()) if (!want.has(id)) { reset = true; break; }
    }
    let state;
    if (reset) {
      state = applyPointFull(point);
      current = want; currentSwap = swapKey; started = true;
    } else {
      state = null;
      for (const [id, value] of want) {
        if (current.get(id) !== value) {
          state = call({ cmd: "set_pinned_value", var_id: id, value });
          if (!state.ok) throw new Error("set_pinned_value failed for " + id);
        }
      }
      if (!state) state = call({ cmd: "get_state" });
      current = want;
    }
    return compact(state);
  });
}

// S5-04 solvability kernel evaluation, mirroring solver/eo-worker.js
// solvability() without the DF/feedWater fold test: foldNear depends
// only on DF and feedWater, so the adapter recomputes it in JS from
// the stored pre-fold tuple [logK, code, dm_singular_candidates].
function solvabilityBase(cell) {
  const trayK = Math.min(60, Math.max(1, Math.round(cell.tray_k || 42)));
  const stageId = "t402.stage" + String(trayK).padStart(2, "0") + ".T";
  const nextId = trayK < 60
    ? "t402.stage" + String(trayK + 1).padStart(2, "0") + ".T" : null;
  call({ cmd: "reset_base" });
  if (cell.P_col) {
    const base = call({ cmd: "get_state" });
    for (const id of ["s36.P", "s37.P", "s38.P", "s39.P", "s40.P", "s41.P", "s42.P", "s43.P", "s46.P"]) {
      const v = base.variables.find((x) => x.id === id);
      if (v && v.pinned) {
        call({ cmd: "set_pinned_value", var_id: id, value: v.base_value * (cell.P_col / 1.5) });
      }
    }
  }
  const req = call({ cmd: "request_pin", var_id: stageId });
  const candidates = req.candidates || [];
  const nSingular = candidates.filter((c) => c.bucket === "singular").length;
  if (cell.mode === "C") {
    if (nextId) call({ cmd: "request_pin", var_id: nextId });
    call({ cmd: "reset_base" });
    return { logK: 15.0, code: 3, dm_singular_candidates: nSingular };
  }
  const active = candidates.filter((c) => c.bucket === "active");
  const maxActiveElast = active.reduce((m, c) => Math.max(m, Math.abs(c.elasticity || 0)), 0);
  let logK = maxActiveElast > 0 ? 1.3 - Math.log10(maxActiveElast) : 10.2;
  if (cell.mode === "B") {
    const state0 = call({ cmd: "get_state" });
    const tVal = state0.variables.find((x) => x.id === stageId).value;
    const swapped = call({
      cmd: "commit_swap", pin_var_id: stageId,
      unpin_var_id: "reflux_ratio", value: tVal
    });
    if (!swapped.ok || !swapped.converged) {
      call({ cmd: "reset_base" });
      return { logK: 15.0, code: 2, dm_singular_candidates: nSingular };
    }
    if (trayK < 16) logK += 3.8 * Math.pow((16 - trayK) / 15, 1.4);
    else if (trayK > 52) logK += 2.6 * Math.pow((trayK - 52) / 8, 1.3);
    else logK += 0.4;
  }
  call({ cmd: "reset_base" });
  logK = Math.min(10.2, Math.max(2.8, logK));
  return { logK, code: logK > 7.0 ? 1 : 0, dm_singular_candidates: nSingular };
}

function serpentineOrder(nx, ny) {
  const order = [];
  for (let j = 0; j <= ny; j++) {
    if (j % 2 === 0) for (let i = 0; i <= nx; i++) order.push(j * (nx + 1) + i);
    else for (let i = nx; i >= 0; i--) order.push(j * (nx + 1) + i);
  }
  return order;
}

function pointParams(baseParams, sc, xv, yv) {
  const p = { ...baseParams };
  if (xv) p[xv.key] = xv.value;
  if (yv) p[yv.key] = yv.value;
  if (sc && sc.mapToPlant) {
    if (xv) Object.assign(p, sc.mapToPlant(xv.value));
    if (yv && yv.key === (sc.xVar && sc.xVar.key)) Object.assign(p, sc.mapToPlant(yv.value));
  }
  return p;
}

// Nominal base params per scenario, mirroring ui/state.js
// buildPlantParams at the default UI state (values at bases,
// tier-4 regime index 1, tier-5 matrix row/col index 1), expanded
// to one entry per regime/matrix panel the UI actually requests.
function nominalEntries(sc) {
  const values = {};
  if (sc.xVar) values[sc.xVar.key] = sc.xVar.base;
  if (sc.yVar) values[sc.yVar.key] = sc.yVar.base;
  if (sc.zVar) values[sc.zVar.key] = sc.zVar.base;
  const mk = (extra) => {
    const p = {};
    if (sc.tier === 4 && sc.var4) p[sc.var4.key] = sc.var4.stops[1];
    if (sc.tier === 5 && sc.var4 && sc.var5) {
      p[sc.var4.key] = sc.var4.stops[1];
      p[sc.var5.key] = sc.var5.stops[1];
    }
    Object.assign(p, values, extra);
    if (sc.mapToPlant) Object.assign(p, sc.mapToPlant(p[sc.xVar.key]));
    return p;
  };
  if (sc.tier === 4 && sc.var4) {
    return sc.var4.stops.map((v4) => mk({ [sc.var4.key]: v4, ...(sc.var4.extraPatch ? sc.var4.extraPatch(v4) : {}) }));
  }
  if (sc.tier === 5 && sc.var4 && sc.var5) {
    const out = [];
    for (const v5 of sc.var5.stops) {
      for (const v4 of sc.var4.stops) {
        out.push(mk({
          [sc.var4.key]: v4, ...(sc.var4.extraPatch ? sc.var4.extraPatch(v4) : {}),
          [sc.var5.key]: v5, ...(sc.var5.extraPatch ? sc.var5.extraPatch(v5) : {})
        }));
      }
    }
    return out;
  }
  return [mk({})];
}

// 6 decimals for EO fields, 3 significant figures for the residual:
// far below display precision, no visual or numeric drift.
const roundEoValue = (v, field) => {
  if (field === "converged") return v ? 1 : 0;
  if (typeof v !== "number" || !Number.isFinite(v)) return v;
  return field === "max_residual" ? Number(v.toPrecision(3)) : Number(v.toFixed(6));
};
const eoRow = (eo) => EO_FIELDS.map((f) => roundEoValue(eo[f], f));
const EO_PIN_KEYS = ["T_R403", "phi", "T_flash", "P_loop", "RR"];

const entries = {};
const grids = {};
const curves1d = {};
const basePoints = {};
let totalPoints = 0, totalConverged = 0, maxResidual = 0;
const t0 = performance.now();

function tally(eo) {
  totalPoints++;
  if (eo.converged) totalConverged++;
  if (Number.isFinite(eo.max_residual)) maxResidual = Math.max(maxResidual, eo.max_residual);
}

// Exact nominal base point per scenario (all 20 base cases), so the
// point solve at the nominal signature is also 0 ms EO time.
for (const sc of SCENARIOS) {
  console.error("base", sc.id, Math.round(performance.now()-t0));
  const params = nominalEntries(sc)[0];
  const [eo] = solveBatchWarm([{ pins: pinsFor(params, sc), swap: swapFor(params, sc) }]);
  tally(eo);
  basePoints[sc.id] = { params, eo: eoRow(eo) };
}

// Tier 1 1D curves: nSteps=64 ascending sweep, raw 18-field records.
for (const sc of SCENARIOS) {
  if (sc.tier !== 1 || !sc.xVar || sc.yVar) continue;
  const nSteps = 64;
  const baseParams = nominalEntries(sc)[0];
  const signature = {};
  for (const [k, v] of Object.entries(baseParams)) {
    if (k === sc.xVar.key) continue;
    signature[k] = v;
  }
  const points = [];
  for (let i = 0; i <= nSteps; i++) {
    const xv = sc.xVar.min + (i / nSteps) * (sc.xVar.max - sc.xVar.min);
    const p = pointParams(baseParams, sc, { key: sc.xVar.key, value: xv });
    points.push({ pins: pinsFor(p, sc), swap: swapFor(p, sc) });
  }
  console.error("curve", sc.id, Math.round(performance.now()-t0));
  const solved = solveBatchWarm(points);
  solved.forEach(tally);
  curves1d[sc.id] = {
    scenario: sc.id, xKey: sc.xVar.key,
    xMin: sc.xVar.min, xMax: sc.xVar.max, nSteps,
    signature, eo: solved.map(eoRow)
  };
}

// 2D grids, deduplicated by EO pin identity: entries that differ
// only in economics/surrogate parameters share one gridId and are
// solved once.
const gridIdByPinKey = new Map();
for (const sc of SCENARIOS) {
  if (!sc.xVar || !sc.yVar || sc.isSolvability) continue;
  const bases = nominalEntries(sc);
  bases.forEach((baseParams, entryIdx) => {
    const signature = {};
    for (const [k, v] of Object.entries(baseParams)) {
      if (k === sc.xVar.key || k === sc.yVar.key) continue;
      signature[k] = v;
    }
    const pinKey = JSON.stringify([
      sc.id, sc.xVar.key, sc.xVar.min, sc.xVar.max,
      sc.yVar.key, sc.yVar.min, sc.yVar.max,
      EO_PIN_KEYS.filter((k) => k !== sc.xVar.key && k !== sc.yVar.key)
        .map((k) => [k, signature[k] ?? null])
    ]);
    let gridId = gridIdByPinKey.get(pinKey);
    if (!gridId) {
      const points = [];
      for (let j = 0; j <= NY; j++) {
        const yv = sc.yVar.min + (j / NY) * (sc.yVar.max - sc.yVar.min);
        for (let i = 0; i <= NX; i++) {
          const xv = sc.xVar.min + (i / NX) * (sc.xVar.max - sc.xVar.min);
          const p = pointParams(baseParams, sc, { key: sc.xVar.key, value: xv }, { key: sc.yVar.key, value: yv });
          points.push({ pins: pinsFor(p, sc), swap: swapFor(p, sc) });
        }
      }
      console.error("grid", sc.id, entryIdx, Math.round(performance.now()-t0));
      const order = serpentineOrder(NX, NY);
      const solved = solveBatchWarm(order.map((idx) => points[idx]));
      const eoByIdx = new Array(points.length);
      solved.forEach((eo, k) => { eoByIdx[order[k]] = eo; tally(eo); });
      gridId = "g" + Object.keys(grids).length;
      grids[gridId] = eoByIdx.map(eoRow);
      gridIdByPinKey.set(pinKey, gridId);
    }
    entries[sc.id + "#" + entryIdx] = {
      scenario: sc.id,
      xKey: sc.xVar.key, yKey: sc.yVar.key,
      xMin: sc.xVar.min, xMax: sc.xVar.max, yMin: sc.yVar.min, yMax: sc.yVar.max,
      signature, gridId
    };
  });
}

// S5-04 solvability table: tuples[(pIdx * 3 + modeIdx) * 60 + tray - 1]
// = [logK, code, dm_singular_candidates], pre-fold (see above).
const s504Sc = SCENARIOS.find((sc) => sc.id === "S5-04");
const s504Modes = ["A", "B", "C"];
const s504Tuples = [];
for (const pCol of s504Sc.var4.stops) {
  for (const mode of s504Modes) {
    console.error("s504", pCol, mode, Math.round(performance.now()-t0));
    for (let tray = 1; tray <= 60; tray++) {
      const r = solvabilityBase({ tray_k: tray, P_col: pCol, mode });
      s504Tuples.push([Number(r.logK.toFixed(6)), r.code, r.dm_singular_candidates]);
    }
  }
}
const s504 = {
  scenario: "S5-04", pCols: [...s504Sc.var4.stops], modes: s504Modes,
  trayMin: 1, trayMax: 60, tuples: s504Tuples
};

const header = "// Precomputed 11x11 EO contour grids for the Methanol Synthesis\n"
  + "// Workbench. Generated by tools/gen_precomputed_grids.mjs from\n"
  + "// eo_core.wasm (warm serpentine marching, nominal signatures).\n"
  + "// Do not edit by hand; regenerate with the tool.\n";
const body = header
  + "export const PRECOMPUTED_EO_FIELDS = " + JSON.stringify(EO_FIELDS) + ";\n"
  + "export const PRECOMPUTED_GRIDS = " + JSON.stringify({
    wasm_sha256_prefix: wasmPrefix, nx: NX, ny: NY,
    grids, entries, curves1d, s504, basePoints
  }) + ";\n";
writeFileSync(OUT_PATH, body);

const summary = {
  entries: Object.keys(entries).length,
  grids: Object.keys(grids).length,
  curves1d: Object.keys(curves1d).length,
  s504_tuples: s504Tuples.length,
  base_points: Object.keys(basePoints).length,
  points: totalPoints,
  converged: totalConverged,
  max_residual: maxResidual,
  wasm_sha256_prefix: wasmPrefix,
  gen_ms: Math.round(performance.now() - t0),
  out_bytes: body.length,
  out_gzip_bytes: gzipSync(body).length
};
console.log(JSON.stringify(summary));
if (Object.keys(grids).length !== 16 || Object.keys(curves1d).length !== 3
    || s504Tuples.length !== 540 || Object.keys(basePoints).length !== 20) {
  console.error("FAIL: dedup/curves/s504/basePoints counts");
  process.exit(1);
}
if (totalConverged !== totalPoints) {
  console.error("FAIL: not all precomputed points converged");
  process.exit(1);
}
if (maxResidual > 1e-9) {
  console.error("FAIL: max_residual " + maxResidual + " > 1e-9");
  process.exit(1);
}

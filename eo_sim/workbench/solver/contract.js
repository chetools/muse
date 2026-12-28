/**
 * Solver Adapter Contract for Methanol Synthesis Workbench.
 *
 * This is the ONLY file a Rust/WASM integration session needs to match the UI.
 * All physics and numerical solvability calls in the Workbench MUST go through
 * the active async SolverAdapter returned by getActiveSolver().
 *
 * @typedef {Object} PlantParams
 * @property {number} [T_R403=250.0]     R-403 boiling-water steam-drum temperature (°C)
 * @property {number} [phi=3.5]          SP-401 purge fraction (%)
 * @property {number} [P_loop=80.0]      Synthesis loop pressure (bar)
 * @property {number} [R_rec=4.0]        Recycle ratio (mol recycle / mol fresh)
 * @property {number} [RR=1.35]          T-402 reflux ratio
 * @property {number} [Q_R]              T-402 reboiler duty (MW)
 * @property {number} [T_CW=28.0]        Cooling water supply temperature (°C)
 * @property {number} [T_flash=38.0]     V-402 HP flash temperature (°C)
 * @property {number} [F_tpd=5000]       Refined methanol rate (t/day; unified 5,000 t/day ≈ 208.3 t/hr plant basis)
 * @property {number} [SN=2.05]          Syngas Stoichiometric Number
 * @property {number} [a_cat=1.00]       Normalized Cu catalyst activity (0..1)
 * @property {number} [P_NG=3.53]        Natural gas price ($/MMBtu)
 * @property {number} [P_MeOH=361.0]     Methanol netback price ($/t)
 * @property {number} [S_C=2.80]         SMR Steam-to-Carbon ratio
 * @property {number} [O2_CH4=0.56]      ATR O2/CH4 molar ratio
 * @property {number} [F_CO2=0.0]        CO2 make-up injection (t/day)
 * @property {number} [P_CO2=0.0]        Carbon credit or fee ($/tCO2)
 * @property {number} [elecP=0.060]      Electricity tariff ($/kWh)
 * @property {number} [steamP=10.0]      LP steam tariff ($/t)
 * @property {number} [capexPerTpy=765]  CAPEX tier ($ per metric ton per year of installed capacity)
 * @property {number} [ccsCapFrac=0.0]   CCS capture intensity (tCO2/tMeOH)
 * @property {number} [marginPct=10]     Equipment design margin (%)
 * @property {number} [feedWater=18]     Crude methanol feed water to T-402 (wt%)
 * @property {number} [P_col=1.5]        T-402 column pressure (bar)
 * @property {boolean} [includeNonGas]   Include non-gas OPEX ($45/t)
 * @property {boolean} [isCarbonPenalty] Treat P_CO2 as an emission fee (EU ETS)
 * @property {number} [x_target]         S1-03 Spec Swap target overhead purity (wt%)
 *
 * @typedef {Object} PlantSolution
 * @property {number} T_R403
 * @property {number} phi
 * @property {number} P_loop
 * @property {number} R_rec
 * @property {number} RR
 * @property {number} Q_reb_MW
 * @property {number} T_CW
 * @property {number} T_flash
 * @property {number} F_tpd
 * @property {number} SN
 * @property {number} a_cat
 * @property {number} P_NG
 * @property {number} P_MeOH
 * @property {number} S_C
 * @property {number} O2_CH4
 * @property {number} F_CO2
 * @property {number} P_CO2
 * @property {number} y_inerts
 * @property {number} y_meoh_v
 * @property {number} flash_purge_loss_thr
 * @property {number} flash_recycle_thr
 * @property {boolean} flash_infeasible
 * @property {number} conv_sp
 * @property {number} T_hotspot
 * @property {number} cat_life_yr
 * @property {number} c404_MW
 * @property {number} makeup_MW
 * @property {number} surge_margin
 * @property {number} x_MeOH_wt
 * @property {number} x_H2O_wt
 * @property {number} t402_steam_hr
 * @property {number} jet_flood
 * @property {number} cond_util
 * @property {number} lmtd
 * @property {number} sec                 Specific Energy Intensity (MMBtu/t MeOH; NG specific energy consumption, ~29.5 at base)
 * @property {number} gross_rev_hr
 * @property {number} ng_cost_hr
 * @property {number} purge_loss_hr
 * @property {number} steam_credit_hr
 * @property {number} c404_cost_hr
 * @property {number} co2_credit_hr
 * @property {number} ci_base
 * @property {number} margin_hr
 * @property {{hotspot:string, inerts:string, surge:string, flood:string, spec:string, sn:string, coking:string}} sol
 * @property {"ok"|"warn"|"bad"} overall
 *
 * @typedef {Object} SolvabilityResult
 * @property {number} logK
 * @property {"CONVERGED"|"BOUNDARY"|"STRUCTURAL_CONFLICT"|"INFEASIBLE"|"ILL_CONDITIONED"|"TURNING_POINT_FOLD"} status
 * @property {0|1|2|3} code
 *
 * @typedef {Object} GridResult
 * @property {number} nx
 * @property {number} ny
 * @property {Float64Array} vals
 * @property {Uint8Array} fences
 * @property {Float64Array[]} cVals
 * @property {number} vMin
 * @property {number} vMax
 *
 * @typedef {Object} Curve1DResult
 * @property {Array<{xv: number, v: number}>} pts
 * @property {number} yMin
 * @property {number} yMax
 *
 * @typedef {Object} SolverAdapter
 * @property {string} name
 * @property {string} description
 * @property {(params: PlantParams, sc: Object) => Promise<{sol: PlantSolution, ms: number}>} solvePoint
 * @property {(tray_k: number, DF: number, feedWater: number, P_col: number, mode: string) => Promise<SolvabilityResult>} solveSolvabilityPoint
 * @property {(sc: Object, outMeta: Object, baseParams: PlantParams, nSteps?: number) => Promise<Curve1DResult>} evaluate1D
 * @property {(sc: Object, outMeta: Object, baseParams: PlantParams, nx: number, ny: number, solvMode?: string) => Promise<GridResult>} evaluateGrid
 */

import { SurrogateSolverAdapter } from "./surrogate-adapter.js";
import { WasmEOSolverAdapter } from "./wasm-adapter.js";

// Unified plant basis: 5,000 t/day (~208.3 t/hr) refined methanol.
export const PLANT_BASIS_T_PER_DAY = 5000;
export const PLANT_BASIS_T_PER_HR = 208.3;

// Solver selection: ?solver=surrogate forces the calibrated
// surrogate; ?solver=wasm (and the default) selects the Rust/WASM
// EO adapter. Parity at the base point is checked in the smoke
// test recorded with this branch.
/** @type {SolverAdapter} */
const solverParam = (() => {
  try { return new URLSearchParams(globalThis.location.search).get("solver"); }
  catch { return null; }
})();
let activeSolver = solverParam === "surrogate" ? SurrogateSolverAdapter : WasmEOSolverAdapter;

export function getActiveSolver() {
  return activeSolver;
}

/**
 * Swap the active solver at runtime (e.g., SurrogateSolverAdapter <-> WasmEOSolverAdapter).
 * @param {SolverAdapter} adapter
 */
export function setActiveSolver(adapter) {
  if (!adapter || typeof adapter.solvePoint !== "function" || typeof adapter.evaluateGrid !== "function") {
    throw new Error("Invalid SolverAdapter: must implement solvePoint and evaluateGrid.");
  }
  activeSolver = adapter;
}

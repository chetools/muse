/**
 * Stub for wiring the verified Rust/WASM EO engine (`eo_sim/web/eo_core.wasm`
 * + existing cancellable Web Worker in `chetools/muse` main @ 57670bb).
 *
 * Implement this file in `chetools/muse` by inspecting `eo_sim/web/`'s worker
 * protocol, then register it with `setActiveSolver(WasmEOSolverAdapter)` from
 * `./contract.js`. Keep `SurrogateSolverAdapter` intact as a toggleable fallback
 * and parity oracle.
 */

export function createWasmEOSolverAdapter(/* { workerUrl, wasmUrl } */) {
  return {
    name: "Rust/WASM EO",
    description: "Rigorous 46-stream Equation-Oriented plant & 60-stage NRTL MESH column (eo_core.wasm via Web Worker).",

    async solvePoint(_params, _sc) {
      throw new Error("WasmEOSolverAdapter.solvePoint not yet wired to eo_core.wasm worker.");
    },

    async solveSolvabilityPoint(_tray_k, _DF, _feedWater, _P_col, _mode) {
      throw new Error("WasmEOSolverAdapter.solveSolvabilityPoint not yet wired to Dulmage-Mendelsohn endpoint.");
    },

    async evaluate1D(_sc, _outMeta, _baseParams, _nSteps = 64) {
      throw new Error("WasmEOSolverAdapter.evaluate1D not yet wired to eo_core.wasm worker.");
    },

    async evaluateGrid(_sc, _outMeta, _baseParams, _nx, _ny, _solvMode = "A") {
      throw new Error("WasmEOSolverAdapter.evaluateGrid not yet wired to eo_core.wasm worker.");
    }
  };
}

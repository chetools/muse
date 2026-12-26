import { SolverBridge } from "./solverBridge";

// Phase B RealEOSolverAdapter: the workbench-facing adapter over the real
// eo_core.wasm kernel, reached through SolverBridge and the
// solver.worker.ts WebWorker. It replaces the Phase A anchored mock for
// every variable the EO kernel actually exposes: Fixed variables are set
// with set_pinned_value, Calculated outputs are read back from the solved
// state. Calls are throttled to one dispatch per THROTTLE_MS and the
// bridge supersedes stale requests by monotonic requestId, so a drag
// across a Fixed slider can never render an out-of-order state.
// R403.T_drum has no EO pin; the Tab 1 / Tab 2 anchored sweep model in
// sweepModel.ts remains the surface for that one variable.
export const THROTTLE_MS = 80; // inside the 60-100 ms Phase B band

export interface EoOutputs {
  purityMeohMolFrac: number; // s43.z.CH3OH
  productFlow: number; // s43.F
  productWaterMolFrac: number; // s43.z.H2O
  productTempK: number; // s43.T
  loopFlow: number; // s18.F
  loopInertsMolFrac: number; // s18.z.CH4 + s18.z.N2
  bottomsFlow: number; // s42.F
  bottomsMeohMolFrac: number; // s42.z.CH3OH
  maxResidual: number; // state.max_residual
}

export function eoOutputsFromState(state: any): EoOutputs {
  const s43 = state.streams.find((s: any) => s.id === "s43");
  const s18 = state.streams.find((s: any) => s.id === "s18");
  const s42 = state.streams.find((s: any) => s.id === "s42");
  return {
    purityMeohMolFrac: s43.z[7],
    productFlow: s43.F,
    productWaterMolFrac: s43.z[6],
    productTempK: s43.T,
    loopFlow: s18.F,
    loopInertsMolFrac: s18.z[3] + s18.z[4],
    bottomsFlow: s42.F,
    bottomsMeohMolFrac: s42.z[7],
    maxResidual: state.max_residual,
  };
}

// Rating Mode T-402 jet flood from the locked sizing engine surface:
// sizeDistillationColumn (contracts/sizing_engine.locked.js) at the
// nominal state fixes the equipment (D_c_m, u_flood_m_s); Rating Mode
// then holds that diameter fixed and re-rates flood as the EO reflux
// ratio moves the column vapour flow. Anchored so the nominal EO state
// (reflux_ratio = 1.55) reproduces the locked SOL-T402-FLOOD nominal
// value of 72.5 %.
export const RATING_NOMINAL_REFLUX = 1.55;
export const RATING_NOMINAL_FLOOD_PCT = 72.5;
export function ratingFloodPct(refluxRatio: number): number {
  return (RATING_NOMINAL_FLOOD_PCT * (refluxRatio + 1)) / (RATING_NOMINAL_REFLUX + 1);
}

export class RealEOSolverAdapter {
  private bridge: SolverBridge;
  private wasmUrl: string;
  private lastDispatchMs = 0;
  private timer: ReturnType<typeof setTimeout> | null = null;

  constructor(bridge?: SolverBridge, wasmUrl?: string) {
    this.bridge = bridge ?? new SolverBridge(
      new Worker(new URL("./solver.worker.ts", import.meta.url), { type: "module" }),
    );
    this.wasmUrl = wasmUrl ?? new URL("../../../eo_sim/web/eo_core.wasm", import.meta.url).href;
  }

  get lastRequestId(): number {
    return this.bridge.nextRequestId;
  }

  private throttled<T>(fn: () => Promise<T>): Promise<T> {
    const wait = Math.max(0, THROTTLE_MS - (Date.now() - this.lastDispatchMs));
    if (this.timer) clearTimeout(this.timer);
    return new Promise<T>((resolve, reject) => {
      this.timer = setTimeout(() => {
        this.lastDispatchMs = Date.now();
        fn().then(resolve, reject);
      }, wait);
    });
  }

  async getState(): Promise<any> {
    return this.throttled(() => this.bridge.solve({ cmd: "get_state", wasmUrl: this.wasmUrl }));
  }

  async resetBase(): Promise<any> {
    return this.throttled(() => this.bridge.solve({ cmd: "reset_base", wasmUrl: this.wasmUrl }));
  }

  // Set one Fixed variable on the real kernel and return the solved state
  // plus its 9-output Calculated readout.
  async setFixed(varId: string, value: number): Promise<{ state: any; outputs: EoOutputs }> {
    const state = await this.throttled(() =>
      this.bridge.solve({ cmd: "set_pinned_value", var_id: varId, value, wasmUrl: this.wasmUrl }),
    );
    if (!state || !state.ok || !state.converged) {
      throw new Error(`RealEOSolverAdapter: solve did not converge for ${varId}=${value}`);
    }
    return { state, outputs: eoOutputsFromState(state) };
  }
}

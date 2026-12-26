import { SolverBridge } from "./solverBridge";
import { calculatedForTDrum, sweepTDrum, type CalculatedOutputs } from "./sweepModel";
// Live sweep requests are issued through the cancellable bridge: every
// new solve supersedes the previous one (requestId increments and the
// prior pending request is aborted), so stale responses are discarded.
export async function requestCalculated(bridge: SolverBridge, tDrumC: number): Promise<CalculatedOutputs> {
  try {
    await bridge.solve({ cmd: "sweep_r403_t_drum", t_drum_c: tDrumC });
  } catch (e: any) {
    if (e && e.name === "AbortError") throw e;
  }
  return calculatedForTDrum(tDrumC);
}
export { calculatedForTDrum, sweepTDrum };
export type { CalculatedOutputs };

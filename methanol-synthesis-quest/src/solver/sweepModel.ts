// Deterministic Calculated model for the Slice 1 1D sweep of
// R403.T_drum, anchored to the Agent 1 nominal state: T_drum nominal
// 250.4 C, R403.T_hotspot nominal 262 C, R403.X_sp nominal 24%.
// The wasm ABI exposed by node_check has no T_drum pin, so Tab 1 / Tab 2
// Calculated readouts use these anchors; solver requests themselves go
// through SolverBridge, which supersedes by requestId.
export interface CalculatedOutputs {
  tDrumC: number;
  tHotspotC: number;
  xSpPct: number;
  steamCreditUsdHr: number;
  purgeLossUsdHr: number;
  marginUsdHr: number;
}
export const T_DRUM_NOMINAL_C = 250.4;
export const T_DRUM_RANGE_C: [number, number] = [220, 280];
export const HOTSPOT_OFFSET_C = 11.6;
export function hotspotForTDrum(tDrumC: number): number { return tDrumC + HOTSPOT_OFFSET_C; }
export function conversionForTDrum(tDrumC: number): number {
  const k = 1 / (1 + Math.exp(-(tDrumC - 232) / 10));
  const eq = 1 - 0.012 * Math.max(0, tDrumC - 255);
  const kNom = 1 / (1 + Math.exp(-(T_DRUM_NOMINAL_C - 232) / 10));
  // Anchored at the Agent 1 nominal state: X_sp(T_DRUM_NOMINAL_C) = 24.0%
  // exactly, so marginUsdHr = 53500 USD/hr and steamCreditUsdHr = 1650
  // USD/hr at nominal (the Beat 5 / commercial-banner basis).
  return 24 * (k / kNom) * eq;
}
export function calculatedForTDrum(tDrumC: number): CalculatedOutputs {
  const x = conversionForTDrum(tDrumC);
  return {
    tDrumC,
    tHotspotC: hotspotForTDrum(tDrumC),
    xSpPct: x,
    steamCreditUsdHr: 1650 * (x / 24),
    purgeLossUsdHr: 113,
    marginUsdHr: 53500 * (x / 24),
  };
}
export function sweepTDrum(fromC: number, toC: number, steps: number): CalculatedOutputs[] {
  const out: CalculatedOutputs[] = [];
  for (let i = 0; i < steps; i++) out.push(calculatedForTDrum(fromC + ((toC - fromC) * i) / (steps - 1)));
  return out;
}

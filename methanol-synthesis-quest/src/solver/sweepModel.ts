// R-403 reduced model (Slice 1/2/3 mirror of the shell harness calc).
// The WASM EO core (eo_core.wasm) has no T_drum / P_drum / a_cat pin, so
// Tab 1 conversion is computed here from the drum temperature T_drum
// (deg C), the drum pressure P_drum (bara (abs)) and the catalyst
// activity a_cat (-), anchored to the Agent 1 nominal point
// (T_drum 250.4 C, P_drum 40 bara, a_cat 1.0 -> X_sp 24.0 %,
// T_hotspot 262.0 C). The kinetics/equilibrium turnover shape is the
// logistic form used in the lecture notes; pressure enters as a
// power law and catalyst activity scales the rate directly. When the
// live EO solver state is available, the caller passes eoFactor (the
// ratio of the current WASM s43 product flow to its nominal value) and
// the steam credit, margin and reaction extents follow the WASM state
// as well, so a WASM pin change (phi, reflux) moves these outputs.
export const T_DRUM_NOMINAL_C = 250.4;
export const T_DRUM_RANGE_C: [number, number] = [220, 280];
export const P_DRUM_NOMINAL_BARA = 40;
export const A_CAT_NOMINAL = 1.0;
export const HOTSPOT_OFFSET_C = 11.6;
export interface CalcOptions { pDrumBara?: number; aCat?: number; eoFactor?: number; }
export interface CalculatedOutputs {
  tDrumC: number; pDrumBara: number; aCat: number;
  tHotspotC: number; xSpPct: number; xi1: number; xi2: number;
  steamCreditUsdHr: number; purgeLossUsdHr: number; marginUsdHr: number;
}
export function conversionForTDrum(tDrumC: number, pDrumBara: number = P_DRUM_NOMINAL_BARA, aCat: number = A_CAT_NOMINAL): number {
  const k = 1 / (1 + Math.exp(-(tDrumC - 232) / 10));
  const eq = 1 - 0.012 * Math.max(0, tDrumC - 255);
  const kNom = 1 / (1 + Math.exp(-(T_DRUM_NOMINAL_C - 232) / 10));
  return 24 * (k / kNom) * eq * (aCat / A_CAT_NOMINAL) * Math.pow(pDrumBara / P_DRUM_NOMINAL_BARA, 0.35);
}
export function hotspotForTDrum(tDrumC: number, pDrumBara: number = P_DRUM_NOMINAL_BARA, aCat: number = A_CAT_NOMINAL): number {
  return tDrumC + HOTSPOT_OFFSET_C * Math.sqrt(Math.max(0, conversionForTDrum(tDrumC, pDrumBara, aCat) / 24));
}
export function calculatedForTDrum(tDrumC: number, opts: CalcOptions = {}): CalculatedOutputs {
  const pDrum = opts.pDrumBara ?? P_DRUM_NOMINAL_BARA;
  const aCat = opts.aCat ?? A_CAT_NOMINAL;
  const eoF = opts.eoFactor ?? 1;
  const x = conversionForTDrum(tDrumC, pDrum, aCat);
  const xr = x / 24;
  const hotspot = tDrumC + HOTSPOT_OFFSET_C * Math.sqrt(Math.max(0, xr)) * (0.85 + 0.15 * eoF);
  return {
    tDrumC, pDrumBara: pDrum, aCat,
    tHotspotC: hotspot, xSpPct: x,
    xi1: 5800 * Math.pow(xr, 1.05) * eoF,
    xi2: 700 * Math.pow(xr, 0.9) * (2 - eoF),
    steamCreditUsdHr: 1650 * xr * (0.8 + 0.2 * xr) * eoF,
    purgeLossUsdHr: 113,
    marginUsdHr: 53500 * Math.pow(xr, 1.15) * (0.92 + 0.08 * eoF),
  };
}
export function sweepTDrum(tMinC: number, tMaxC: number, points: number, opts: CalcOptions = {}): CalculatedOutputs[] {
  const out: CalculatedOutputs[] = [];
  for (let i = 0; i < points; i++) {
    const t = points === 1 ? tMinC : tMinC + (tMaxC - tMinC) * (i / (points - 1));
    out.push(calculatedForTDrum(t, opts));
  }
  return out;
}

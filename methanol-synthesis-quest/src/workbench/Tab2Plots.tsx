import solBindings from "../data/sol_bindings.json";
import { PlotContourOverlay } from "./PlotContourOverlay";
import { calculatedForTDrum, sweepTDrum, T_DRUM_NOMINAL_C, type CalculatedOutputs } from "../solver/sweepModel";
export interface Tab2PlotsProps {
  tDrumC?: number;
  onSelectPoint?: (tDrumC: number) => void;
  onInterrupt?: (kind: string) => void;
  calculated?: CalculatedOutputs;
}
// Tab 2 for G12-01 / S1-01: live 1D Parametric Sweep of R403.T_drum.
// The x axis is the Fixed drum temperature (220-280 C); the plotted
// Calculated curve is the R-403 hot-spot temperature, fenced by
// SOL-R403-HOTSPOT from sol_bindings.json (amber 270 C dashed, red
// 300 C solid, styles taken from the binding fence_style). Clicking a
// plotted point sets the shared T_drum state, which syncs the PFD
// selection state and the Calculated outputs. Tabs 3 and 4 remain
// preview cards in the shell at this beat (see App / WorkbenchTabs).
const X_MIN = 220, X_MAX = 280, Y_MIN = 220, Y_MAX = 310;
export function Tab2Plots(props: Tab2PlotsProps) {
  const tDrum = props.tDrumC ?? T_DRUM_NOMINAL_C;
  const calc = props.calculated ?? calculatedForTDrum(tDrum);
  const fence: any = (solBindings as any).bindings.find((b: any) => b.sol_id === "SOL-R403-HOTSPOT");
  const pts = sweepTDrum(X_MIN, X_MAX, 13);
  const px = (t: number) => ((t - X_MIN) / (X_MAX - X_MIN)) * 600;
  const py = (v: number) => 300 - ((v - Y_MIN) / (Y_MAX - Y_MIN)) * 300;
  const path = pts.map((p, i) => (i === 0 ? "M" : "L") + px(p.tDrumC).toFixed(1) + "," + py(p.tHotspotC).toFixed(1)).join(" ");
  return (
    <section data-testid="msq-tab-plots">
      <PlotContourOverlay fences={[fence]} yMin={Y_MIN} yMax={Y_MAX}>
        <svg data-testid="tab2-sweep-plot" viewBox="0 0 600 300" role="img">
          <line data-testid="sol-amber-SOL-R403-HOTSPOT" x1={0} x2={600} y1={py(fence.amber_value)} y2={py(fence.amber_value)} stroke="#d97706" strokeDasharray="6 4" />
          <line data-testid="sol-red-SOL-R403-HOTSPOT" x1={0} x2={600} y1={py(fence.red_value)} y2={py(fence.red_value)} stroke="#dc2626" />
          <path d={path} fill="none" stroke="#2563eb" strokeWidth={2} />
          {pts.map((p) => (
            <circle key={p.tDrumC} data-testid="tab2-sweep-point" data-t-drum={p.tDrumC} cx={px(p.tDrumC)} cy={py(p.tHotspotC)} r={7} fill="#2563eb"
              onClick={() => { if (props.onSelectPoint) props.onSelectPoint(p.tDrumC); if (props.onInterrupt) props.onInterrupt("PFD_SELECT"); }} />
          ))}
          <circle data-testid="tab2-selected-point" cx={px(tDrum)} cy={py(calc.tHotspotC)} r={9} fill="none" stroke="#111827" strokeWidth={2} />
        </svg>
      </PlotContourOverlay>
      <section data-testid="stress-s1-01"><h3>STRESS-S1-01: R-403 T_drum sweep 220-285 C, conversion turnover, hot-spot fences 270 C / 300 C</h3>
        <svg data-testid="stress-s1-01-plot" viewBox="0 0 600 300" role="img">
          <line data-testid="stress-s1-01-fence-amber" x1={0} x2={600} y1={300 - ((270 - 220) / 90) * 300} y2={300 - ((270 - 220) / 90) * 300} stroke="#d97706" strokeDasharray="6 4" />
          <line data-testid="stress-s1-01-fence-red" x1={0} x2={600} y1={300 - ((300 - 220) / 90) * 300} y2={300 - ((300 - 220) / 90) * 300} stroke="#dc2626" />
          <path data-testid="stress-s1-01-turnover" d={sweepTDrum(220, 285, 27).map((p, i) => (i === 0 ? "M" : "L") + (((p.tDrumC - 220) / 65) * 600).toFixed(1) + "," + (300 - ((p.xSpPct - 10) / 20) * 300).toFixed(1)).join(" ")} fill="none" stroke="#059669" strokeWidth={2} />
        </svg>
      </section>
      <dl data-testid="tab2-calculated-outputs">
        <div><dt>T_hotspot (C)</dt><dd data-testid="tab2-calc-R403.T_hotspot">{calc.tHotspotC.toFixed(1)}</dd></div>
        <div><dt>X_sp (%)</dt><dd data-testid="tab2-calc-R403.X_sp">{calc.xSpPct.toFixed(1)}</dd></div>
        <div><dt>steam_credit (USD/hr)</dt><dd data-testid="tab2-calc-steam-credit">{calc.steamCreditUsdHr.toFixed(0)}</dd></div>
        <div><dt>margin (USD/hr)</dt><dd data-testid="tab2-calc-margin">{calc.marginUsdHr.toFixed(0)}</dd></div>
      </dl>
    </section>
  );
}
export default Tab2Plots;

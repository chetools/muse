import { useState } from "react";
import solBindings from "../data/sol_bindings.json";
import { slice3TierLabel } from "./Slice2Plots";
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
  const [tier, setTier] = useState(1);
  return (
    <section data-testid="msq-tab-plots">
      <div data-testid="slice2-plots" data-plot-tier={tier}>
        {[1, 2, 3, 4, 5, 6].map((n) => <button key={n} type="button" data-testid={"plot-tier-" + n} onClick={() => setTier(n)}>{slice3TierLabel(n)}</button>)}
        <p data-testid="plot-tier-label">{slice3TierLabel(tier)}</p>
      </div>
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
        {(() => {
          const SX0 = 220, SX1 = 285, SY0 = 220, SY1 = 310, SC0 = 0, SC1 = 30;
          const ML = 52, MR = 52, MT = 18, MB = 40, PW = 600 - ML - MR, PH = 300 - MT - MB;
          const spx = (t: number) => ML + ((t - SX0) / (SX1 - SX0)) * PW;
          const spy = (v: number) => MT + PH - ((v - SY0) / (SY1 - SY0)) * PH;
          const scy = (v: number) => MT + PH - ((v - SC0) / (SC1 - SC0)) * PH;
          const stressPts = sweepTDrum(SX0, SX1, 27);
          const hsD = stressPts.map((p, i) => (i === 0 ? "M" : "L") + spx(p.tDrumC).toFixed(1) + "," + spy(p.tHotspotC).toFixed(1)).join(" ");
          const cvD = stressPts.map((p, i) => (i === 0 ? "M" : "L") + spx(p.tDrumC).toFixed(1) + "," + scy(p.xSpPct).toFixed(1)).join(" ");
          return (
            <svg data-testid="stress-s1-01-plot" viewBox="0 0 600 300" role="img">
              <line x1={ML} y1={MT + PH} x2={ML + PW} y2={MT + PH} stroke="#6b7280" strokeWidth={1} />
              <line x1={ML} y1={MT} x2={ML} y2={MT + PH} stroke="#6b7280" strokeWidth={1} />
              <line x1={ML + PW} y1={MT} x2={ML + PW} y2={MT + PH} stroke="#059669" strokeWidth={1} />
              {[220, 235, 250, 265, 285].map((xt) => (
                <g key={`x-${xt}`}>
                  <line x1={spx(xt)} y1={MT + PH} x2={spx(xt)} y2={MT + PH + 5} stroke="#6b7280" />
                  <text x={spx(xt)} y={MT + PH + 17} textAnchor="middle" fontSize={10} fill="#374151">{xt}</text>
                </g>
              ))}
              {[220, 250, 270, 300, 310].map((yt) => (
                <g key={`y-${yt}`}>
                  <line x1={ML - 5} y1={spy(yt)} x2={ML} y2={spy(yt)} stroke="#6b7280" />
                  <text x={ML - 8} y={spy(yt) + 3} textAnchor="end" fontSize={10} fill="#374151">{yt}</text>
                </g>
              ))}
              {[0, 10, 20, 30].map((ct) => (
                <g key={`c-${ct}`}>
                  <line x1={ML + PW} y1={scy(ct)} x2={ML + PW + 5} y2={scy(ct)} stroke="#059669" />
                  <text x={ML + PW + 8} y={scy(ct) + 3} textAnchor="start" fontSize={10} fill="#059669">{ct}%</text>
                </g>
              ))}
              <text x={ML + PW / 2} y={294} textAnchor="middle" fontSize={11} fill="#111827">T_drum (C)</text>
              <text x={14} y={MT + PH / 2} textAnchor="middle" fontSize={11} fill="#2563eb" transform={`rotate(-90 14 ${MT + PH / 2})`}>T_hotspot (C)</text>
              <text x={586} y={MT + PH / 2} textAnchor="middle" fontSize={11} fill="#059669" transform={`rotate(90 586 ${MT + PH / 2})`}>X_sp (%)</text>
              <line data-testid="stress-s1-01-fence-amber" x1={ML} x2={ML + PW} y1={spy(270)} y2={spy(270)} stroke="#d97706" strokeDasharray="6 4" />
              <line data-testid="stress-s1-01-fence-red" x1={ML} x2={ML + PW} y1={spy(300)} y2={spy(300)} stroke="#dc2626" />
              <path data-testid="stress-s1-01-hotspot" d={hsD} fill="none" stroke="#2563eb" strokeWidth={2} />
              <path data-testid="stress-s1-01-turnover" d={cvD} fill="none" stroke="#059669" strokeWidth={2} />
              <text x={ML + 6} y={spy(270) - 4} fontSize={10} fill="#b45309">270 C amber fence</text>
              <text x={ML + 6} y={spy(300) - 4} fontSize={10} fill="#b91c1c">300 C red fence</text>
            </svg>
          );
        })()}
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

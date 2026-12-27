import agent1 from "../data/MSQ_Agent1_PFD_Specs_and_DOF.json";
import agent4 from "../data/MSQ_Agent4_Learning_Paths_and_Scripts.json";
import microcopy from "../data/MSQ_UI_Microcopy_and_Hints.json";
import { calculatedForTDrum, T_DRUM_NOMINAL_C, type CalculatedOutputs } from "../solver/sweepModel";
export interface Tab1SpecsProps {
  selectedTag?: string;
  tDrumC?: number;
  pDrumBara?: number;
  aCat?: number;
  onTDrumChange?: (tDrumC: number) => void;
  onPDrumChange?: (pDrumBara: number) => void;
  onACatChange?: (aCat: number) => void;
  onInterrupt?: (kind: string) => void;
  calculated?: CalculatedOutputs;
}
// Tab 1 for G12-01 / S1-01 (Scope A units only). The three R-403
// reactor Fixed controls (R403.T_drum, R403.P_drum, R403.a_cat) are
// unlocked; every other Fixed specification is rendered locked.
// Calculated outputs are read-only. The Commercial Relevance banner
// is the two committed Agent 4 G12-01 banner lines.
const SCOPE_A_TAGS: string[] = (() => { const d: any = (agent1 as any).flowsheet_scopes.find((s: any) => s.id === "scope_a_one_pass"); return [...d.primary_units_active, ...d.aux_glyphs_active]; })();
const UNLOCKED: string[] = ["R403.T_drum", "R403.P_drum", "R403.a_cat"];
export function Tab1Specs(props: Tab1SpecsProps) {
  const tag = props.selectedTag && SCOPE_A_TAGS.includes(props.selectedTag) ? props.selectedTag : "R-403";
  const unit: any = (agent1 as any).units[tag];
  const tDrum = props.tDrumC ?? T_DRUM_NOMINAL_C;
  const calc = props.calculated ?? calculatedForTDrum(tDrum);
  const banner: string[] = (agent4 as any).paths_by_tier.grade_12["G12-01"].commercial_banner;
  const sens: string = (microcopy as any).universal_sensitivity_banner.surface;
  return (
    <section data-testid="msq-tab-specs">
      <div data-testid="tab1-commercial-banner">{banner.map((line, i) => <p key={i}>{line}</p>)}</div>
      <p data-testid="tab1-sensitivity-banner">{sens}</p>
      <div data-testid="tab1-unit-filter" data-selected-unit={tag}>{SCOPE_A_TAGS.join(", ")}</div>
      <h2>{tag}</h2>
      <div data-testid="tab1-fixed-specs">
        {(unit.fixed_specs as any[]).map((spec) => {
          const unlocked = UNLOCKED.includes(spec.id);
          const val = spec.id === "R403.T_drum" ? tDrum : spec.id === "R403.P_drum" ? (props.pDrumBara ?? spec.nominal) : spec.id === "R403.a_cat" ? (props.aCat ?? spec.nominal) : spec.nominal;
          return (
            <label key={spec.id} data-testid={"tab1-control-" + spec.id} data-locked={unlocked ? "false" : "true"}>
              <span>{spec.symbol} ({spec.units})</span> <span data-testid={"tab1-pill-" + spec.id} className="msq-pill">Fixed</span>
              <input type="range" min={spec.range[0]} max={spec.range[1]} step={0.1}
                value={unlocked ? val : spec.nominal} disabled={!unlocked}
                onChange={(e) => { const v = Number(e.target.value); if (spec.id === "R403.T_drum" && props.onTDrumChange) props.onTDrumChange(v); if (spec.id === "R403.P_drum" && props.onPDrumChange) props.onPDrumChange(v); if (spec.id === "R403.a_cat" && props.onACatChange) props.onACatChange(v); if (props.onInterrupt) props.onInterrupt("SLIDER_DRAG"); }} />
              <output data-testid={"tab1-output-" + spec.id}>{(unlocked ? val : spec.nominal) + " " + spec.units}</output>
            </label>
          );
        })}
      </div>
      <dl data-testid="tab1-calculated-outputs">
        {(unit.calculated_vars as any[]).map((v: any) => (
          <div key={v.id}><dt>{v.symbol} ({v.units})</dt><dd data-testid={"tab1-calc-" + v.id}>{v.id === "R403.T_hotspot" ? calc.tHotspotC.toFixed(1) : v.id === "R403.X_sp" ? calc.xSpPct.toFixed(1) : v.id === "R403.xi_1" ? Math.round(calc.xi1) : v.id === "R403.xi_2" ? Math.round(calc.xi2) : v.nominal}</dd></div>
        ))}
        <div><dt>steam_credit (USD/hr)</dt><dd data-testid="tab1-calc-steam-credit">{calc.steamCreditUsdHr.toFixed(0)}</dd></div>
        <div><dt>margin (USD/hr)</dt><dd data-testid="tab1-calc-margin">{calc.marginUsdHr.toFixed(0)}</dd></div>
      </dl>
      <p data-testid="tab1-margin-basis">Margin basis: solver margin field at the current state; steam credit is a separate Calculated readout and is not added to margin. <span className="msq-pill">Calculated</span></p>
      <p data-testid="tab1-steady-state-caption">Steady-state readout: drum pressure P_drum is in bara (abs).</p>
    </section>
  );
}
export default Tab1Specs;

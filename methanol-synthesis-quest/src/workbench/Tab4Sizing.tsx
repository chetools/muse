import { useState } from "react";
import microcopy from "../data/MSQ_UI_Microcopy_and_Hints.json";
import { rateT402Column, designT402Column } from "../engine/MSQ_Agent2_Sizing_Costing_Engine.js";
// Phase B Tab 4: Rating Mode governs the default surface - the sizing
// engine rates T-402 at a Fixed diameter and reports jet flood for the
// SOL-T402-FLOOD check. Design Mode is the second section: it resizes
// the column to target and reports the Calculated diameter and the
// Turton module cost from the same engine.
export interface Tab4SizingProps { fixed_D_c_m?: number; }
export function Tab4Sizing(props: Tab4SizingProps) {
  const labels: any = (microcopy as any).shell_chrome.sizing_modes;
  const designed: any = designT402Column({});
  const rated: any = rateT402Column({ fixed_D_c_m: props.fixed_D_c_m ?? designed.result.D_c_m });
  const r: any = rated.result;
  const d: any = designed.result;
  const [mode, setMode] = useState<"rating" | "design">("rating");
  return (<section data-testid="msq-tab-sizing">
    <div data-testid="tab4-mode-toggle" role="group">
      <button type="button" data-testid="tab4-mode-rating" aria-pressed={mode === "rating"} onClick={() => setMode("rating")}>Rating</button>
      <button type="button" data-testid="tab4-mode-design" aria-pressed={mode === "design"} onClick={() => setMode("design")}>Design</button>
    </div>
    {mode === "rating"
      ? <dl data-testid="tab4-active-values"><div><dt>D_c_m (Fixed)</dt><dd>{r.D_c_m}</dd></div><div><dt>flood_pct</dt><dd>{r.flood_pct}</dd></div></dl>
      : <dl data-testid="tab4-active-values"><div><dt>D_c_m (Calculated)</dt><dd>{d.D_c_m}</dd></div><div><dt>C_BM_current_USD</dt><dd>{d.C_BM_current_USD}</dd></div><div><dt>TAC (USD/yr)</dt><dd>{Math.round(0.2 * Number(d.C_BM_current_USD))}</dd></div></dl>}
    <section data-testid="tab4-rating-mode">
      <div data-testid="sizing-mode">{labels.rating_label}</div>
      <dl>
        <div><dt>D_c_m</dt><dd>{r.D_c_m}</dd></div>
        <div><dt>flood_pct</dt><dd>{r.flood_pct}</dd></div>
        <div><dt>scale_extrapolation_warning</dt><dd>{String(Boolean(r.scale_extrapolation_warning))}</dd></div>
      </dl>
      {r.scale_extrapolation_warning ? <p>{labels.scale_warning}</p> : null}
    </section>
    <section data-testid="tab4-design-mode">
      <div data-testid="sizing-mode-design">{labels.design_label}</div>
      <dl>
        <div><dt>D_c_m</dt><dd>{d.D_c_m}</dd></div>
        <div><dt>C_BM_current_USD</dt><dd>{d.C_BM_current_USD}</dd></div>
      </dl>
    </section>
  </section>);
}
export default Tab4Sizing;

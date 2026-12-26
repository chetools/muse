import microcopy from "../data/MSQ_UI_Microcopy_and_Hints.json";
import { rateT402Column, designT402Column } from "../engine/MSQ_Agent2_Sizing_Costing_Engine.js";
export interface Tab4SizingProps { fixed_D_c_m?: number; }
export function Tab4Sizing(props: Tab4SizingProps) {
  const labels: any = (microcopy as any).shell_chrome.sizing_modes;
  const rated: any = props.fixed_D_c_m ? rateT402Column({ fixed_D_c_m: props.fixed_D_c_m }) : null;
  const designed: any = props.fixed_D_c_m ? null : designT402Column({});
  const r: any = rated ? rated.result : designed.result;
  return (<section data-testid="msq-tab-sizing">
    {rated ? <div data-testid="sizing-mode">{labels.rating_label}</div> : (
      <section data-testid="tab4-slice2-preview-card"><p data-testid="landing-slice2-badge">Slice 2 Preview</p><div data-testid="sizing-mode">{labels.design_label}</div><p>Design Mode sizing arrives in Slice 2; Slice 1 keeps Rating Mode results.</p></section>
    )}
    <dl><div><dt>D_c_m</dt><dd>{r.D_c_m}</dd></div>{r.flood_pct !== undefined ? <div><dt>flood_pct</dt><dd>{r.flood_pct}</dd></div> : null}
    <div><dt>scale_extrapolation_warning</dt><dd>{String(Boolean(r.scale_extrapolation_warning))}</dd></div></dl>
    {r.scale_extrapolation_warning ? <p>{labels.scale_warning}</p> : null}
  </section>);
}
export default Tab4Sizing;

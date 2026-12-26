import agent1 from "../data/MSQ_Agent1_PFD_Specs_and_DOF.json";
export function Tab1Specs() {
  const totals: any = (agent1 as any).metadata.model_totals;
  return (<section data-testid="msq-tab-specs"><dl>
    <div><dt>n_var</dt><dd>{totals.n_var}</dd></div>
    <div><dt>n_eq</dt><dd>{totals.n_eq}</dd></div>
    <div><dt>dof</dt><dd>{totals.base_fixed_dof}</dd></div>
  </dl></section>);
}
export default Tab1Specs;

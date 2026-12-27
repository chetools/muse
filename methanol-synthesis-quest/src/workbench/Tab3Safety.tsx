import agent3 from "../data/MSQ_Agent3_Safety_IOW_SOL.json";
import solBindings from "../data/sol_bindings.json";
import type { CalculatedOutputs } from "../solver/sweepModel";
export function Tab3Safety(props: { calculated?: CalculatedOutputs }) {
  const binds: any[] = (solBindings as any).bindings; const limits: any[] = (agent3 as any).limits || [];
  const SCOPE_A_TAGS = ["R-403", "E-403B", "V-402", "E-407"];
  const c = props.calculated;
  return (<section data-testid="msq-tab-safety"><div className="tab3-scroll" data-testid="tab3-scroll"><table data-testid="tab3-table"><thead><tr><th>SOL</th><th>Nominal</th><th>Amber</th><th>Red</th><th>Unit</th><th>Scope</th><th>Limit direction</th></tr></thead><tbody>
    {binds.map((b) => { const lim = limits.find((l: any) => l.sol_id === b.sol_id); const green = lim ? (b.comparator === ">" ? b.nominal_value < b.amber_value : b.nominal_value > b.amber_value) : false;
      const active = (b.unit_tags as string[]).some((tg) => SCOPE_A_TAGS.includes(tg));
      const dirn = b.sol_id === "SOL-T402-WEEP" ? "rising 35 < 50 < 65 %" : (b.comparator === ">" ? `rising (amber at ${b.amber_value}, red at ${b.red_value})` : `falling (amber at ${b.amber_value}, red at ${b.red_value})`);
      return (<tr key={b.sol_id} data-testid={`safety-sol-${b.sol_id}`} data-status={green ? "green" : "check"} data-limit-direction={dirn}><td>{b.sol_id}</td><td>{b.nominal_value}</td><td>{b.amber_value}</td><td>{b.red_value}</td><td>{b.units}</td><td><span data-testid={`safety-scope-badge-${b.sol_id}`}>{active ? "Active scope" : "Other scope (preview)"}</span></td><td>{dirn}</td></tr>); })}
  </tbody></table></div>
    {c ? <p data-testid="safety-live">Live state: T_hotspot <span data-testid="safety-live-hotspot">{c.tHotspotC.toFixed(1)}</span> C; X_sp <span data-testid="safety-live-x">{c.xSpPct.toFixed(1)}</span> %; steam_credit <span data-testid="safety-live-steam">{c.steamCreditUsdHr.toFixed(0)}</span> USD/hr; margin <span data-testid="safety-live-margin">{c.marginUsdHr.toFixed(0)}</span> USD/hr</p> : null}
  </section>);
}
export default Tab3Safety;

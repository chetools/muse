import agent3 from "../data/MSQ_Agent3_Safety_IOW_SOL.json";
import solBindings from "../data/sol_bindings.json";
export function Tab3Safety() {
  const binds: any[] = (solBindings as any).bindings; const limits: any[] = (agent3 as any).limits || [];
  const SCOPE_A_TAGS = ["R-403", "E-403B", "V-402", "E-407"];
  return (<section data-testid="msq-tab-safety"><table data-testid="tab3-table"><thead><tr><th>SOL</th><th>Nominal</th><th>Amber</th><th>Red</th><th>Unit</th><th>Scope</th><th>Limit direction</th></tr></thead><tbody>
    {binds.map((b) => { const lim = limits.find((l: any) => l.sol_id === b.sol_id); const green = lim ? (b.comparator === ">" ? b.nominal_value < b.amber_value : b.nominal_value > b.amber_value) : false;
      const active = (b.unit_tags as string[]).some((tg) => SCOPE_A_TAGS.includes(tg));
      const dirn = b.sol_id === "SOL-T402-WEEP" ? "rising 35 < 50 < 65 %" : (b.comparator === ">" ? `rising (amber at ${b.amber_value}, red at ${b.red_value})` : `falling (amber at ${b.amber_value}, red at ${b.red_value})`);
      return (<tr key={b.sol_id} data-testid={`safety-sol-${b.sol_id}`} data-status={green ? "green" : "check"} data-limit-direction={dirn}><td>{b.sol_id}</td><td>{b.nominal_value}</td><td>{b.amber_value}</td><td>{b.red_value}</td><td>{b.units}</td><td><span data-testid={`safety-scope-badge-${b.sol_id}`}>{active ? "Active scope" : "Other scope (preview)"}</span></td><td>{dirn}</td></tr>); })}
  </tbody></table></section>);
}
export default Tab3Safety;

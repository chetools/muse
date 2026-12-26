import agent3 from "../data/MSQ_Agent3_Safety_IOW_SOL.json";
import solBindings from "../data/sol_bindings.json";
export function Tab3Safety() {
  const binds: any[] = (solBindings as any).bindings; const limits: any[] = (agent3 as any).limits || [];
  return (<section data-testid="msq-tab-safety"><table><tbody>
    {binds.map((b) => { const lim = limits.find((l: any) => l.sol_id === b.sol_id); const green = lim ? (b.comparator === ">" ? b.nominal_value < b.amber_value : b.nominal_value > b.amber_value) : false;
      return (<tr key={b.sol_id} data-testid={`safety-sol-${b.sol_id}`} data-status={green ? "green" : "check"}><td>{b.sol_id}</td><td>{b.nominal_value}</td><td>{b.amber_value}</td><td>{b.red_value}</td><td>{b.units}</td></tr>); })}
  </tbody></table></section>);
}
export default Tab3Safety;

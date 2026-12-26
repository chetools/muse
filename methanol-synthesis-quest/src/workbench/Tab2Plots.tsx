import solBindings from "../data/sol_bindings.json";
import { PlotContourOverlay } from "./PlotContourOverlay";
export function Tab2Plots() {
  const fences: any[] = (solBindings as any).bindings;
  const vals = fences.flatMap((f) => [f.amber_value, f.red_value, f.nominal_value]).filter((v) => typeof v === "number");
  return (<section data-testid="msq-tab-plots"><PlotContourOverlay fences={fences} yMin={Math.min(...vals)} yMax={Math.max(...vals)}>
    <ul>{fences.map((f) => <li key={f.sol_id} data-testid={`plot-sol-${f.sol_id}`}>{f.sol_id}</li>)}</ul>
  </PlotContourOverlay></section>);
}
export default Tab2Plots;

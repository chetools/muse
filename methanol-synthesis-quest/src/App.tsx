import microcopy from "./data/MSQ_UI_Microcopy_and_Hints.json";
import { TopBar } from "./shell/TopBar"; import { QuestBar } from "./shell/QuestBar";
import { WorkbenchTabs } from "./shell/WorkbenchTabs"; import { ViewportGate } from "./shell/ViewportGate";
import "./shell/shell.css";
export function App(props: { activeTab?: string; mode?: string; solverStatus?: string; scope?: string }) {
  const c: any = microcopy as any; const scope = props.scope ?? "scope_a_one_pass";
  return (<div className="msq-shell"><ViewportGate />
    <TopBar mode={props.mode ?? "guided"} solverStatus={props.solverStatus ?? c.shell_chrome.top_bar.solver_status.ok.full} boundaryBadge={c.shell_chrome.boundary_tear_badges[scope]} />
    <WorkbenchTabs active={props.activeTab ?? "msq-tab-specs"} />
    <main className="msq-workbench"></main><QuestBar /></div>);
}
export default App;

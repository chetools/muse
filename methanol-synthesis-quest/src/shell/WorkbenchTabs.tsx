import microcopy from "../data/MSQ_UI_Microcopy_and_Hints.json";
export function WorkbenchTabs(props: { active: string }) { const tabs: any = (microcopy as any).shell_chrome.workbench_tabs;
  const items = [["msq-tab-specs", tabs.tab_1.full], ["msq-tab-plots", tabs.tab_2.full], ["msq-tab-safety", tabs.tab_3.full], ["msq-tab-sizing", tabs.tab_4.full]];
  return (<nav data-testid="msq-workbench-tabs" className="msq-tab-strip">{items.map(([id, label]: any) => <button key={id} data-testid={id} aria-selected={props.active === id}>{label}</button>)}</nav>); }
export default WorkbenchTabs;

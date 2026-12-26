import microcopy from "../data/MSQ_UI_Microcopy_and_Hints.json";
export function TopBar(props: { mode: string; solverStatus: string; boundaryBadge: string }) { const c: any = (microcopy as any).shell_chrome;
  return (<header data-testid="msq-top-bar" className="msq-top-bar">
    <div data-testid="msq-tier-switcher"></div><div data-testid="msq-quest-selector"></div>
    <div data-testid="msq-mode-toggle">{props.mode === "guided" ? c.top_bar.mode_guided : c.top_bar.mode_free}</div>
    <div data-testid="msq-solver-status">{props.solverStatus}</div>
    <button data-testid="msq-reset-btn">{c.top_bar.reset_full}</button>
    <div data-testid="msq-boundary-badge">{props.boundaryBadge}</div></header>); }
export default TopBar;

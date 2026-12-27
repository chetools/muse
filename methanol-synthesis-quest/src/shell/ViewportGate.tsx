import microcopy from "../data/MSQ_UI_Microcopy_and_Hints.json";
export function ViewportGate() { const g: any = (microcopy as any).viewport_gate;
  return (<div data-testid="msq-viewport-gate" className="msq-viewport-gate"><div className="msq-viewport-gate-title">{g.title}</div><p>{g.body}</p><p>{g.hint}</p></div>); }
export default ViewportGate;

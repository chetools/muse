import microcopy from "../data/MSQ_UI_Microcopy_and_Hints.json";
export function ViewportGate() { const g: any = (microcopy as any).viewport_gate;
  return (<div data-testid="msq-viewport-gate" className="msq-viewport-gate"><h1>{g.title}</h1><p>{g.body}</p><p>{g.hint}</p></div>); }
export default ViewportGate;

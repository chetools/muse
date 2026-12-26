import type { ReactNode } from "react";
export interface SolFence { sol_id: string; amber_value: number; red_value: number; units: string; fence_style: { amber: string; red: string }; }
export interface PlotContourOverlayProps { fences: SolFence[]; yMin: number; yMax: number; children?: ReactNode; }
// Frozen seam [AG]: presentation only. Fence positions are derived from
// caller-supplied SOL bindings; no prose is hardcoded here.
export function PlotContourOverlay(props: PlotContourOverlayProps) {
  const y = (v: number) => 100 - ((v - props.yMin) / (props.yMax - props.yMin)) * 100;
  return (<div data-testid="plot-contour-overlay" style={{ position: "relative" }}>
    <svg viewBox="0 0 100 100" preserveAspectRatio="none" style={{ position: "absolute", inset: 0, width: "100%", height: "100%" }}>
      {props.fences.map((f) => (<g key={f.sol_id}>
        <line data-testid={`sol-amber-${f.sol_id}`} x1={0} x2={100} y1={y(f.amber_value)} y2={y(f.amber_value)} stroke="#d97706" strokeDasharray="4 3" />
        <line data-testid={`sol-red-${f.sol_id}`} x1={0} x2={100} y1={y(f.red_value)} y2={y(f.red_value)} stroke="#dc2626" />
      </g>))}
    </svg>{props.children}</div>);
}
export default PlotContourOverlay;

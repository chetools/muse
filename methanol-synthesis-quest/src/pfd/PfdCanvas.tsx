import { PFD_VIEWBOX, UNIT_GEO, STREAM_GEO } from "./pfdLayout";
import "./pfdTokens.css";
export interface PfdUnitView { tag: string; unitId: string; haloSeverity?: "green" | "amber" | "red"; kpiValue?: string; kpiUnit?: string; }
export interface PfdStreamView { id: string; }
export interface PfdCanvasProps { units: PfdUnitView[]; streams: PfdStreamView[]; selectedTag?: string; onSelectUnit?: (tag: string) => void; }
// Pure presentation: no solver hooks, no internal selection state, no
// hardcoded prose. All labels arrive through props; at most one composite
// SOL halo and one primary KPI pill are rendered per unit.
export function PfdCanvas(props: PfdCanvasProps) {
  return (
    <svg data-testid="pfd-root" viewBox={PFD_VIEWBOX} role="img">
      {props.streams.map((s) => {
        const g = (STREAM_GEO as any)[s.id]; if (!g) return null;
        return <path key={s.id} data-testid={`pfd-stream-${s.id}`} className="pfd-stream" d={g.d} />;
      })}
      {props.units.map((u) => {
        const g = (UNIT_GEO as any)[u.unitId]; if (!g) return null;
        return (
          <g key={u.tag} data-testid={`pfd-unit-${u.tag}`} className="pfd-unit" onClick={() => props.onSelectUnit && props.onSelectUnit(u.tag)}>
            {u.haloSeverity ? <rect data-testid={`pfd-halo-${u.tag}`} className={`pfd-halo pfd-halo-${u.haloSeverity}`} x={g.x - 6} y={g.y - 6} width={g.w + 12} height={g.h + 12} rx={14} /> : null}
            <rect x={g.x} y={g.y} width={g.w} height={g.h} rx={10} fill="none" stroke="currentColor" />
            <text x={g.cx} y={g.cy} textAnchor="middle">{u.tag}</text>
            {u.kpiValue !== undefined ? (<g data-testid={`pfd-badge-${u.tag}`}><rect className="pfd-badge" x={g.x} y={g.y + g.h - 30} width={g.w} height={28} rx={14} /><text className="pfd-badge-text" x={g.cx} y={g.y + g.h - 10} textAnchor="middle">{`${u.kpiValue} ${u.kpiUnit ?? ""}`}</text></g>) : null}
          </g>
        );
      })}
    </svg>
  );
}
export default PfdCanvas;

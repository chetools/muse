import microcopy from "../data/MSQ_UI_Microcopy_and_Hints.json";
import { PfdCanvas, type PfdUnitView } from "./PfdCanvas";
import { compositeHalo, scopeBoundaryStream, scopeName, scopeStreams, scopeUnits, type PfdScopeId } from "./pfdScopes";
export interface PfdScopeViewProps {
  scope: PfdScopeId;
  onScopeChange?: (scope: PfdScopeId) => void;
  onSelectUnit?: (tag: string) => void;
  selectedTag?: string;
  calculated?: Record<string, number>;
  kpiByTag?: Record<string, { value: string; unit: string }>;
}
// Scope A / Scope B collapse-unfold view. Clicking a unit emits the
// selection through onSelectUnit only. The Boundary Feed tear badge text
// comes from the committed microcopy badges for the active scope.
export function PfdScopeView(props: PfdScopeViewProps) {
  const badges: any = (microcopy as any).shell_chrome.boundary_tear_badges;
  const calc = props.calculated ?? {};
  const units: PfdUnitView[] = scopeUnits(props.scope).map((u) => ({
    ...u,
    haloSeverity: compositeHalo(u.tag, calc),
    kpiValue: props.kpiByTag && props.kpiByTag[u.tag] ? props.kpiByTag[u.tag].value : undefined,
    kpiUnit: props.kpiByTag && props.kpiByTag[u.tag] ? props.kpiByTag[u.tag].unit : undefined,
  }));
  return (
    <section data-testid="pfd-scope-view">
      <div data-testid="pfd-scope-toggle" role="group">
        <button data-testid="pfd-scope-a" aria-pressed={props.scope === "scope_a_one_pass"} onClick={() => props.onScopeChange && props.onScopeChange("scope_a_one_pass")}>{scopeName("scope_a_one_pass")}</button>
        <button data-testid="pfd-scope-b" aria-pressed={props.scope === "scope_b_recycle"} onClick={() => props.onScopeChange && props.onScopeChange("scope_b_recycle")}>{scopeName("scope_b_recycle")}</button>
      </div>
      <div data-testid="pfd-boundary-badge">{badges[props.scope]}</div>
      <div data-testid="pfd-boundary-stream">{scopeBoundaryStream(props.scope)}</div>
      <span data-testid="pfd-boundary-fixed" className="msq-pill">Fixed</span>
      <p data-testid="pfd-steady-state-caption">Steady-state PFD: boundary feed is a Fixed specification; drum pressure P_drum is in bara (abs).</p>
      <PfdCanvas units={units} streams={scopeStreams(props.scope)} selectedTag={props.selectedTag} onSelectUnit={props.onSelectUnit} />
    </section>
  );
}
export default PfdScopeView;

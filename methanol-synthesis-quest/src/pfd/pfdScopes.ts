import agent1 from "../data/MSQ_Agent1_PFD_Specs_and_DOF.json";
import solBindings from "../data/sol_bindings.json";
import type { PfdStreamView, PfdUnitView } from "./PfdCanvas";
// Scope collapse/unfold for Slice 1 (G12-01 / S1-01): Scope A one-pass
// chain R-403 -> E-403B -> V-402 -> E-407 with Boundary Feed S-18 Fixed;
// Scope B adds the closed recycle (S-17 Fixed) per Agent 1
// flowsheet_scopes. Presentation data only: selection is emitted by
// PfdCanvas onSelectUnit; this module holds no solver hooks and no
// internal selection state.
export type PfdScopeId = "scope_a_one_pass" | "scope_b_recycle";
const TAG_TO_UNIT_ID: Record<string, string> = {
  "R-403": "converter", "E-403B": "effluent-cooler", "V-402": "flash",
  "E-407": "trim-cooler", "E-403A": "fehe", "MX-402": "loop-mixer",
  "SP-401": "purge-splitter", "C-404": "recycle-compressor",
};
const scopes: any[] = (agent1 as any).flowsheet_scopes;
function scopeDef(id: PfdScopeId): any { return scopes.find((s) => s.id === id); }
export function scopeUnits(id: PfdScopeId): PfdUnitView[] {
  const d = scopeDef(id);
  const tags: string[] = [...d.primary_units_active, ...d.aux_glyphs_active];
  return tags.filter((t) => TAG_TO_UNIT_ID[t]).map((t) => ({ tag: t, unitId: TAG_TO_UNIT_ID[t] }));
}
export function scopeStreams(id: PfdScopeId): PfdStreamView[] {
  const d = scopeDef(id);
  return (d.active_streams as string[]).map((s) => ({ id: s.toLowerCase().replace("-", "") }));
}
export function scopeBoundaryStream(id: PfdScopeId): string { return scopeDef(id).boundary_feed_stream; }
export function scopeName(id: PfdScopeId): string { return scopeDef(id).name; }
// One composite SOL halo per unit: worst severity wins, using the
// halo_precedence order committed in sol_bindings.json (RED, AMBER, GREEN).
export function compositeHalo(tag: string, values: Record<string, number>): "green" | "amber" | "red" | undefined {
  const binds: any[] = (solBindings as any).bindings;
  let worst: "green" | "amber" | "red" = "green"; let seen = false;
  for (const b of binds) {
    if (!(b.unit_tags as string[]).includes(tag)) continue;
    const v = values[b.variable_id]; if (typeof v !== "number") continue;
    seen = true;
    const over = b.comparator === ">" ? v >= b.red_value : v <= b.red_value;
    const warn = b.comparator === ">" ? v >= b.amber_value : v <= b.amber_value;
    if (over) return "red";
    if (warn) worst = "amber";
  }
  return seen ? worst : undefined;
}

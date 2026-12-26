
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const load = (p) => JSON.parse(readFileSync(join(ROOT, p), "utf8"));
const a1 = load("src/data/MSQ_Agent1_PFD_Specs_and_DOF.json");
const solb = load("src/data/sol_bindings.json");
const a3 = load("src/data/MSQ_Agent3_Safety_IOW_SOL.json");
const objectives = readFileSync(join(ROOT, "audit/objectives.yaml"), "utf8");
const eng = await import(join(ROOT, "src/engine/MSQ_Agent2_Sizing_Costing_Engine.js"));
const results = [];
const gate = (id, ok, detail) => { results.push({ id, ok, detail }); console.log(`${ok ? "PASS" : "FAIL"} ${id} ${detail}`); };
// Gate 1 DOF 776/662/114
const t = a1.metadata.model_totals;
gate("dof_776_662_114", t.n_var === 776 && t.n_eq === 662 && t.base_fixed_dof === 114 && t.n_var - t.n_eq === 114, `n_var=${t.n_var} n_eq=${t.n_eq} dof=${t.base_fixed_dof} diff=${t.n_var - t.n_eq}`);
// Gate 2 canonical 31 glyph tags
const canon = eng.CANONICAL_TAGS_31;
const a1tags = Object.keys(a1.units).sort();
gate("canonical_31_glyph_tag_parity", canon.length === 31 && JSON.stringify([...canon].sort()) === JSON.stringify(a1tags), `engine_tags=${canon.length} agent1_tags=${a1tags.length}`);
// Gate 3 scenarios 20
const scen = Array.isArray(a1.scenarios) ? a1.scenarios.length : Object.keys(a1.scenarios).length;
gate("scenarios_20_count", scen === 20, `scenarios=${scen}`);
// Gate 4 SOL 16 numeric bindings
const binds = solb.bindings || [];
const numeric = binds.every((b) => typeof b.amber_value === "number" && typeof b.red_value === "number" && typeof b.nominal_value === "number");
gate("sol_16_numeric_bindings", solb.count === 16 && binds.length === 16 && numeric && (a3.limits ? (Array.isArray(a3.limits) ? a3.limits.length : Object.keys(a3.limits).length) >= 16 : true), `count=${solb.count} bindings=${binds.length} numeric=${numeric}`);
// Gate 5 unresolved tokens + banned jargon in surface layer
function walk(dir, out = []) { for (const n of readdirSync(dir)) { const p = join(dir, n); if (statSync(p).isDirectory()) walk(p, out); else if (/\.(tsx|ts|css|html)$/.test(n)) out.push(p); } return out; }
const surfaceDirs = ["src/App.tsx", "src/shell", "src/pfd", "src/workbench", "src/quest"].map((p) => join(ROOT, p)).filter((p) => { try { return statSync(p); } catch { return false; } });
let files = []; for (const p of surfaceDirs) { if (statSync(p).isDirectory()) walk(p, files); else files.push(p); }
const surface = files.map((f) => readFileSync(f, "utf8")).join("\n");
const unresolved = surface.match(/\[(eq|sol|unit|stream):[^\]]*\]/g) || [];
const bannedSection = (name, next) => { const s = objectives.indexOf(name); const e = objectives.indexOf(next, s); return objectives.slice(s, e).split("\n").map((l) => l.trim()).filter((l) => l.startsWith("- ")).map((l) => l.slice(2).trim()); };
const banned = [...bannedSection("banned_terms:", "banned_in_surface_layer:"), ...bannedSection("banned_in_surface_layer:", "\npersonas:")];
const bannedHits = banned.filter((w) => new RegExp(`(^|[^A-Za-z])${w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}([^A-Za-z]|$)`, "i").test(surface));
gate("zero_unresolved_tokens_and_banned_jargon", unresolved.length === 0 && bannedHits.length === 0, `unresolved=${unresolved.length} banned_hits=${JSON.stringify(bannedHits)} surface_files=${files.length}`);
// Gate 6 dwell *60 + Turton/Rating monotonicity + R-403 nominal green + IRR + scale warning
export function dwellSeconds({ tier, wordCount, novelChunks }) {
  const tiers = { grade_12: [150, 1.5, 2.5, 1.8], year_2: [175, 1.2, 1.8, 1.5], year_4: [200, 1.0, 1.0, 1.2], phd: [200, 1.0, 1.0, 1.2] };
  const [wpm, tOrient, tChunk, tVisual] = tiers[tier];
  return Math.max(6.0, tOrient + (wordCount / wpm) * 60 + novelChunks * tChunk + tVisual);
}
const dwellOk = Math.abs(dwellSeconds({ tier: "grade_12", wordCount: 150, novelChunks: 0 }) - 63.3) < 1e-9 && dwellSeconds({ tier: "grade_12", wordCount: 0, novelChunks: 0 }) === 6.0;
const hx1 = eng.sizeHeatExchanger({ tag: "E-401", Q_MW: 50 }).result;
const hx2 = eng.sizeHeatExchanger({ tag: "E-401", Q_MW: 100 }).result;
const turtonMono = hx2.C_BM_current_USD > hx1.C_BM_current_USD;
const rSmall = eng.rateT402Column({ fixed_D_c_m: 9 }).result;
const rBig = eng.rateT402Column({ fixed_D_c_m: 12 }).result;
const ratingMono = rBig.flood_pct < rSmall.flood_pct && rSmall.mode === "Rating Mode" && eng.designT402Column({}).result.mode === "Design Mode";
const base = eng.buildBaselineSuite(1.10);
const r403 = base.units["R-403"].result;
const r403ok = r403.T_peak_C === 262 && r403.dP_bar <= 4.5;
const econ = eng.evaluatePlantEconomics({ scenario_id: "GATE", loop_C_BM_sum_USD: base.loop_C_BM_sum_USD, loop_C_BM0_sum_USD: base.loop_C_BM_sum_USD * 0.68 }).result;
const irrOk = Number.isFinite(econ.IRR_pct);
const hxHuge = eng.sizeHeatExchanger({ tag: "E-401", Q_MW: 5000 }).result;
const scaleOk = hxHuge.scale_extrapolation_warning === true;
let guardOk = false; try { eng.sizeHeatExchanger({ tag: "E-401", Q_MW: NaN }); } catch { guardOk = true; }
gate("dwell_x60_and_turton_rating_monotonicity", dwellOk && turtonMono && ratingMono && r403ok && irrOk && scaleOk && guardOk, `dwell63.3=${dwellSeconds({ tier: "grade_12", wordCount: 150, novelChunks: 0 })} turton=${hx1.C_BM_current_USD}->${hx2.C_BM_current_USD} ratingFlood=${rSmall.flood_pct}->${rBig.flood_pct} R403_Tpeak=${r403.T_peak_C} R403_dP=${r403.dP_bar} IRR=${econ.IRR_pct} scaleWarn=${hxHuge.scale_extrapolation_warning} nanGuard=${guardOk}`);
const failed = results.filter((r) => !r.ok);
console.log(`VALIDATOR_MJS gates=${results.length} passed=${results.length - failed.length} failed=${failed.length}`);
process.exit(failed.length ? 1 : 0);

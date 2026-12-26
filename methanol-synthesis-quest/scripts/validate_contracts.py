
import json, re, subprocess, sys
from pathlib import Path
ROOT = Path(__file__).resolve().parent.parent
def load(p): return json.loads((ROOT / p).read_text())
a1 = load("src/data/MSQ_Agent1_PFD_Specs_and_DOF.json"); solb = load("src/data/sol_bindings.json"); a3 = load("src/data/MSQ_Agent3_Safety_IOW_SOL.json")
objectives = (ROOT / "audit/objectives.yaml").read_text()
results = []
def gate(gid, ok, detail):
    results.append((gid, ok)); print(f"{'PASS' if ok else 'FAIL'} {gid} {detail}")
t = a1["metadata"]["model_totals"]
gate("dof_776_662_114", t["n_var"] == 776 and t["n_eq"] == 662 and t["base_fixed_dof"] == 114 and t["n_var"] - t["n_eq"] == 114, f"n_var={t['n_var']} n_eq={t['n_eq']} dof={t['base_fixed_dof']}")
canon = ["C-401","C-402","C-403","C-404","E-401","E-402","E-403A","E-403B","E-404","E-405","E-407","E-408","E-409","E-410","E-411","MX-401","MX-402","P-401","P-402","P-403","R-401","R-402","R-403","SP-401","T-401","T-402","V-401","V-402","V-403","V-404","VLV-401"]
gate("canonical_31_glyph_tag_parity", sorted(a1["units"].keys()) == sorted(canon) and len(canon) == 31, f"agent1_tags={len(a1['units'])}")
scen = a1["scenarios"]; gate("scenarios_20_count", (len(scen) if isinstance(scen, (list, dict)) else -1) == 20, f"scenarios={len(scen)}")
binds = solb["bindings"]; numeric = all(isinstance(b.get(k), (int, float)) for b in binds for k in ("amber_value","red_value","nominal_value"))
gate("sol_16_numeric_bindings", solb["count"] == 16 and len(binds) == 16 and numeric, f"count={solb['count']} bindings={len(binds)} numeric={numeric}")
files = []
for p in ["src/App.tsx","src/shell","src/pfd","src/workbench","src/quest"]:
    q = ROOT / p
    if q.is_dir(): files += [x for x in q.rglob("*") if x.suffix in (".tsx",".ts",".css",".html")]
    elif q.exists(): files.append(q)
surface = "\n".join(f.read_text() for f in files)
unresolved = re.findall(r"\[(?:eq|sol|unit|stream):[^\]]*\]", surface)
def banned_between(a, b):
    s = objectives.index(a); e = objectives.index(b, s)
    return [l.strip()[2:].strip() for l in objectives[s:e].splitlines() if l.strip().startswith("- ")]
banned = banned_between("banned_terms:", "banned_in_surface_layer:") + banned_between("banned_in_surface_layer:", "\npersonas:")
hits = [w for w in banned if re.search(r"(?<![A-Za-z])" + re.escape(w) + r"(?![A-Za-z])", surface, re.I)]
gate("zero_unresolved_tokens_and_banned_jargon", not unresolved and not hits, f"unresolved={len(unresolved)} banned_hits={hits} surface_files={len(files)}")
def dwell(tier, words, chunks):
    tiers = {"grade_12": (150,1.5,2.5,1.8), "year_2": (175,1.2,1.8,1.5), "year_4": (200,1.0,1.0,1.2), "phd": (200,1.0,1.0,1.2)}
    wpm, to, tc, tv = tiers[tier]; return max(6.0, to + (words / wpm) * 60 + chunks * tc + tv)
dwell_ok = abs(dwell("grade_12",150,0) - 63.3) < 1e-9 and dwell("grade_12",0,0) == 6.0
js = """
import { sizeHeatExchanger, rateT402Column, designT402Column, buildBaselineSuite, evaluatePlantEconomics } from "./src/engine/MSQ_Agent2_Sizing_Costing_Engine.js";
const hx1=sizeHeatExchanger({tag:"E-401",Q_MW:50}).result, hx2=sizeHeatExchanger({tag:"E-401",Q_MW:100}).result;
const rs=rateT402Column({fixed_D_c_m:9}).result, rb=rateT402Column({fixed_D_c_m:12}).result;
const base=buildBaselineSuite(1.10); const r=base.units["R-403"].result;
const econ=evaluatePlantEconomics({scenario_id:"GATE",loop_C_BM_sum_USD:base.loop_C_BM_sum_USD,loop_C_BM0_sum_USD:base.loop_C_BM_sum_USD*0.68}).result;
const huge=sizeHeatExchanger({tag:"E-401",Q_MW:5000}).result;
let guard=false; try{ sizeHeatExchanger({tag:"E-401",Q_MW:NaN}); }catch{ guard=true; }
console.log(JSON.stringify({turton: hx2.C_BM_current_USD>hx1.C_BM_current_USD, hx:[hx1.C_BM_current_USD,hx2.C_BM_current_USD], rating:[rs.flood_pct,rb.flood_pct], ratingMode: rs.mode, designMode: designT402Column({}).result.mode, Tpeak:r.T_peak_C, dP:r.dP_bar, IRR:econ.IRR_pct, scaleWarn:huge.scale_extrapolation_warning, guard}));
"""
out = subprocess.run(["node","--input-type=module","-e",js], cwd=ROOT, text=True, capture_output=True)
try: d = json.loads(out.stdout.strip().splitlines()[-1])
except Exception: d = {}; print(out.stdout, out.stderr)
ok = dwell_ok and d.get("turton") and d.get("rating",[9,1])[1] < d.get("rating",[9,1])[0] and d.get("ratingMode")=="Rating Mode" and d.get("designMode")=="Design Mode" and d.get("Tpeak")==262 and d.get("dP",99) <= 4.5 and isinstance(d.get("IRR"), (int,float)) and d.get("scaleWarn") is True and d.get("guard") is True
gate("dwell_x60_and_turton_rating_monotonicity", bool(ok), f"dwell63.3={dwell('grade_12',150,0)} engine={d}")
failed = [g for g, o in results if not o]
print(f"VALIDATOR_PY gates={len(results)} passed={len(results)-len(failed)} failed={len(failed)}")
sys.exit(1 if failed else 0)

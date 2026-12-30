#!/usr/bin/env python3
"""Wave 4 verification + ChemCAD-fixture benchmark assembler.

Read-only against committed fixtures: imports
methanol-synthesis-plant/python/simulator_reference.py (verified
ChemCAD NXT reference data, decoupled SRK synthesis section and
NRTL purification section) and merges it with open-literature Rust
solver outputs emitted by
eo_sim/crates/eo_core/examples/wave4_benchmark.rs. No ChemCAD COM
launch, no databank read. Writes docs/wave4_verification_benchmark.json.

Usage (repo root): python3 scripts/wave4_verification_benchmark.py
[--rust-json PATH]  (default: run the Rust example via cargo)
"""
import argparse
import hashlib
import json
import math
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
FIXTURE = ROOT / "methanol-synthesis-plant" / "python" / "simulator_reference.py"
OUT = ROOT / "docs" / "wave4_verification_benchmark.json"
BTU_H_TO_KW = 0.00029307107
EO_SPECIES = ["H2", "CO", "CO2", "CH4", "N2", "O2", "H2O", "CH3OH"]


def sha256(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def load_fixture():
    sys.path.insert(0, str(FIXTURE.parent))
    import simulator_reference as ref  # noqa: E402

    return ref


def pct(rust: float, reference: float) -> float:
    return abs(rust - reference) / abs(reference) * 100.0


def r403_benchmark(ref, rust_grid):
    points = []
    max_species_pct = 0.0
    max_total_pct = 0.0
    for fp in ref.HERO_3X3_R403_SRK["points"]:
        rust = next(
            r for r in rust_grid
            if abs(r["t_c"] - fp["T_C"]) < 1e-9 and abs(r["p_bar"] - fp["P_bar"]) < 1e-9
        )
        rust_comp = dict(zip(EO_SPECIES, rust["comp"]))
        ref_comp = fp["components_lbmol_h"]
        deltas = {}
        for sp, ref_val in ref_comp.items():
            rust_val = rust_comp.get(sp, 0.0)
            entry = {
                "rust": rust_val,
                "reference": ref_val,
                "abs_delta": rust_val - ref_val,
            }
            if abs(ref_val) >= 1.0:
                entry["delta_pct"] = pct(rust_val, ref_val)
                max_species_pct = max(max_species_pct, entry["delta_pct"])
            deltas[sp] = entry
        total_pct = pct(rust["total"], fp["total_lbmol_h"])
        max_total_pct = max(max_total_pct, total_pct)
        points.append({
            "t_c": fp["T_C"],
            "p_bar": fp["P_bar"],
            "rust_total_per_295_feed": rust["total"],
            "reference_total_lbmol_h": fp["total_lbmol_h"],
            "total_delta_pct": total_pct,
            "components": deltas,
            "reference_elemental_closure_lbmol_h": fp["elemental_closure_lbmol_h"],
        })
    return points, max_species_pct, max_total_pct


def t402_benchmark(ref, rust_grid):
    # Rust MESH block is formulated at the plant mean pressure
    # 157.5 kPa (top 145 / bottom 170 kPa), so the comparable
    # fixture row is P_top = 1.45 bar. The 3.0/5.0 bar rows are
    # recorded as reference-only: the Rust block has no per-stage
    # pressure profile yet (labelled model difference).
    points = []
    max_t_delta = 0.0
    max_species_pct = 0.0
    max_duty_pct = 0.0
    for fp in ref.HERO_3X3_T402_NRTL["points"]:
        if abs(fp["P_top_bar"] - 1.45) > 1e-9:
            continue
        rust = next(r for r in rust_grid if abs(r["reflux_ratio"] - fp["R"]) < 1e-9)
        t_top_delta = (rust["t_top_k"] - 273.15) - fp["T_top_C"]
        t_bot_delta = (rust["t_bot_k"] - 273.15) - fp["T_bot_C"]
        max_t_delta = max(max_t_delta, abs(t_top_delta), abs(t_bot_delta))
        xd_pct = pct(rust["x_distillate"], fp["x_D_CH3OH"])
        xb_h2o_rust = 1.0 - rust["x_bottoms_meoh"]
        xb_pct = pct(xb_h2o_rust, fp["x_B_H2O"])
        max_species_pct = max(max_species_pct, xd_pct, xb_pct)
        q_cond_ref_kw = fp["Q_cond_BTU_h"] * BTU_H_TO_KW
        q_reb_ref_kw = fp["Q_reb_kW"]
        q_cond_pct = pct(rust["q_cond_kw"], q_cond_ref_kw)
        q_reb_pct = pct(rust["q_reb_kw"], q_reb_ref_kw)
        max_duty_pct = max(max_duty_pct, q_cond_pct, q_reb_pct)
        points.append({
            "p_top_bar_reference": fp["P_top_bar"],
            "reflux_ratio": fp["R"],
            "rust": rust,
            "reference": {
                "x_distillate_meoh": fp["x_D_CH3OH"],
                "x_bottoms_h2o": fp["x_B_H2O"],
                "t_top_c": fp["T_top_C"],
                "t_bot_c": fp["T_bot_C"],
                "q_cond_kw": q_cond_ref_kw,
                "q_reb_kw": q_reb_ref_kw,
                "d_total_lbmol_h": fp["D_total_lbmol_h"],
                "b_total_lbmol_h": fp["B_total_lbmol_h"],
                "closure_lbmol_h": fp["closure_lbmol_h"],
            },
            "deltas": {
                "t_top_k": t_top_delta,
                "t_bot_k": t_bot_delta,
                "x_distillate_delta_pct": xd_pct,
                "x_bottoms_h2o_delta_pct": xb_pct,
                "q_cond_delta_pct": q_cond_pct,
                "q_reb_delta_pct": q_reb_pct,
            },
        })
    return points, max_t_delta, max_species_pct, max_duty_pct


def ui_inventory():
    wb = ROOT / "eo_sim" / "workbench"
    index = (wb / "index.html").read_text(errors="ignore")
    drawer = (wb / "drawer-v4.js").read_text(errors="ignore")
    reader = (wb / "ui" / "reader-drawer.js").read_text(errors="ignore")
    return {
        "right_hand_panel": {
            "description": (
                "Right-hand details surface is the Guide drawer "
                "(#guide-drawer, right:0 side-drawer) plus the "
                "bottom-right unit quick-inspector overlay "
                "(#pfd-unit-inspector) on the right stacked PFD pane."
            ),
            "files": [
                "eo_sim/workbench/index.html",
                "eo_sim/workbench/drawer-v4.js",
                "eo_sim/workbench/ui/reader-drawer.js",
                "eo_sim/workbench/ui/app.js",
                "eo_sim/workbench/styles/reader.css",
                "eo_sim/workbench/styles/workbench.css",
            ],
            "drawer_tabs": ["guide", "breakpoints", "metrics", "model"],
            "drawer_tab_markup_present": all(
                f'data-guide-tab="{t}"' in index
                for t in ["guide", "breakpoints", "metrics", "model"]
            ),
            "guide_edge_tab_present": 'id="guide-edge-tab"' in index,
            "unit_inspector_present": 'id="pfd-unit-inspector"' in index,
            "drawer_renderer": "eo_sim/workbench/drawer-v4.js (window.W9Drawer.render)",
            "verification_tab_present": "verification" in index.lower()
            and "data-guide-tab=\"verification\"" in index,
            "task5_insertion_point": (
                "Add a fifth data-guide-tab button beside guide/"
                "breakpoints/metrics/model in index.html and a "
                "matching tab renderer branch in drawer-v4.js "
                "renderDrawer/normalizeTab; reader-drawer.js is the "
                "alternate reader surface with reader-tab values "
                "guide/flip/metric/system."
            ),
        },
        "math_renderer": {
            "katex_bundled_or_loaded_in_index": "katex" in index.lower(),
            "mathjax_present": "mathjax" in (index + drawer + reader).lower(),
            "reader_drawer_expects_katex_autorender": "renderMathInElement" in reader,
            "drawer_v4_renders_unicode_no_katex": "Frozen shell has no KaTeX" in drawer,
            "katex_css_classes_in_reader_css": ".katex" in (
                wb / "styles" / "reader.css"
            ).read_text(errors="ignore"),
            "verdict": (
                "No KaTeX/MathJax script is loaded by "
                "eo_sim/workbench/index.html and none is bundled in "
                "package.json (no dependencies). reader-drawer.js "
                "polls for a KaTeX auto-render global that the shell "
                "never loads; drawer-v4.js converts LaTeX to clean "
                "Unicode text instead. A Verification tab must "
                "either reuse the Unicode path or add a renderer."
            ),
        },
    }


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--rust-json", default=None)
    ap.add_argument("--base-sha", default=None)
    args = ap.parse_args()

    if args.rust_json:
        rust = json.loads(Path(args.rust_json).read_text())
    else:
        proc = subprocess.run(
            ["cargo", "run", "--quiet", "--example", "wave4_benchmark",
             "-p", "eo_core"],
            cwd=ROOT, capture_output=True, text=True, timeout=600,
        )
        if proc.returncode != 0:
            print(proc.stderr[-4000:], file=sys.stderr)
            return proc.returncode
        rust = json.loads(proc.stdout)

    ref = load_fixture()
    sweep = rust["offgrid_sweep"]
    passed = [p for p in sweep if p.get("converged")
              and p.get("max_mass_closure_kmol_h", 1e9) <= 1e-2]
    max_closure = max(p["max_mass_closure_kmol_h"] for p in passed)
    max_resid = max(p["max_scaled_eo_residual"] for p in passed)

    r403_points, r403_species_pct, r403_total_pct = r403_benchmark(
        ref, rust["r403_grid"])
    t402_points, t402_t_delta, t402_species_pct, t402_duty_pct = t402_benchmark(
        ref, rust["t402_grid"])

    lnk = rust["lnk_audit"]
    p75 = next(p for p in lnk["points"] if abs(p["p_kpa"] - 7500.0) < 1e-9)

    doc = {
        "schema": "wave4_verification_benchmark/v1",
        "job_id": "muse_methanol_wave4_benchmark_20261230_r1",
        "base_sha": args.base_sha,
        "generated_from": {
            "rust_emitter": "eo_sim/crates/eo_core/examples/wave4_benchmark.rs",
            "rust_gate_test": "eo_sim/crates/eo_core/tests/wave4_verification.rs",
            "fixture_path": "methanol-synthesis-plant/python/simulator_reference.py",
            "fixture_sha256": sha256(FIXTURE),
            "fixture_access": "read-only import; zero COM launches; zero databank reads",
            "assembler": "scripts/wave4_verification_benchmark.py",
        },
        "lnk_528k_audit": {
            "verdict": (
                "CORRECT, no fix applied. The residual is the "
                "mole-fraction form ln K_y = ln K_std(T) + "
                "2 ln(P/p0) for both reactions (dnu = -2), with "
                "ln K_std from bridge standard Gibbs energies at "
                "the 298.15 K / 101325 Pa standard state and "
                "p0 = 101.325 kPa in the residual. At 75 bar the "
                "shift is 2 ln(7500/101.325) = 8.6087, not "
                "2 ln(75) = 8.6350 (that would be a 1 bar standard "
                "state; the 0.0263 difference is the atm/bar "
                "standard-state distinction, correctly handled)."
            ),
            "t_k": lnk["t_k"],
            "ln_k_std_1_co_hydrogenation": p75["ln_k_std_1"],
            "ln_k_std_2_co2_hydrogenation": p75["ln_k_std_2"],
            "ln_ky_1_at_75bar": p75["ln_ky_1"],
            "ln_ky_2_at_75bar": p75["ln_ky_2"],
            "two_ln_p_over_p0_at_75bar": p75["two_ln_p_over_p0"],
            "points": lnk["points"],
            "equilibrium_meoh_per_295_feed_528k_75bar":
                lnk["eq_meoh_per_295_feed_75bar"],
            "equilibrium_total_per_295_feed_528k_75bar":
                lnk["eq_total_per_295_feed_75bar"],
            "legacy_correlation_note": (
                "The legacy eo_physics ln_k_eq correlations give "
                "lnK1 = -6.652 and lnK2 = -19.699 at 528.15 K. "
                "lnK1 agrees with the standard-Gibbs value within "
                "0.30; lnK2 does not (standard-Gibbs -10.772, "
                "consistent with lnK2 = lnK1 - lnK_WGS). The legacy "
                "residual path is no longer wired into eo_core "
                "(plant/registry/sequential use the replica "
                "residuals); the legacy correlation was left "
                "untouched as out of scope for this audit."
            ),
        },
        "offgrid_and_intermediate_gate": {
            "points_total": len(sweep),
            "points_passed": len(passed),
            "closure_definition": (
                "Largest absolute element (C/H/O/N) imbalance "
                "across the plant boundary (feeds s01/s04/s07/s14 "
                "plus signed T-402 wash water; products "
                "s13/s26/s32/s43/s44), kmol of atoms/h. Receipt "
                "field max_mass_closure_kmol_h carries this value."
            ),
            "max_mass_closure_kmol_h": max_closure,
            "closure_limit_kmol_h": 1e-2,
            "max_scaled_eo_residual": max_resid,
            "energy_closure_note": (
                "The sequential plant specifies stream T/P per "
                "unit (duties implicit), so a plant-wide energy "
                "closure is not defined by this model form. "
                "Energy-carrying blocks are checked where they "
                "exist: T-402 MESH enthalpy rows are inside the "
                "scaled EO residual above, and T-402 condenser/"
                "reboiler duties are reported per point from "
                "replica liquid/vapour enthalpies."
            ),
            "intermediate_units_checked": [
                "V-401", "V-402", "R-401", "R-402", "R-403", "T-402"],
            "points": sweep,
        },
        "chemcad_fixture_benchmark": {
            "verdict": "model_difference_labelled",
            "units_benchmarked": 2,
            "units_without_committed_fixture": ["V-401", "V-402", "R-401", "R-402"],
            "units_without_fixture_note": (
                "The only committed methanol-plant reference "
                "fixture is the decoupled pair in "
                "simulator_reference.py (synthesis section SRK "
                "EREA R-403 and purification section NRTL TOWR "
                "T-402). No committed fixture for V-401/V-402/"
                "R-401/R-402 exists in the repo; those units are "
                "covered by the off-grid intermediate-state gate "
                "above instead."
            ),
            "chemcad_model_configuration": {
                "source": (
                    "methanol-synthesis-plant/python/"
                    "simulator_reference.py docstring and dicts, "
                    "synced 2026-12-12, hero 3x3 grids verified "
                    "2026-12-23, SSRunAllUnits rc=0, reload "
                    "persistence verified. Two decoupled models, "
                    "not one integrated flowsheet."
                ),
                "section_ab_r403": {
                    "source_file": ref.SECTION_AB["source_file"],
                    "thermo": ref.SECTION_AB["thermo"],
                    "thermo_modek": ref.SECTION_AB["thermo_modek"],
                    "unit_op": ref.SECTION_AB["unit_op"],
                    "unit_op_conditions": ref.SECTION_AB["unit_op_conditions"],
                    "feed_stream_1": ref.SECTION_AB["feed_stream_1"],
                    "run_status": ref.SECTION_AB["run_status"],
                    "reaction_set_inferred_from_fixture": (
                        "CO + 2 H2 -> CH3OH only: outlet CO2 equals "
                        "feed CO2 and outlet H2O is ~0 at all 9 "
                        "grid points, so CO2 hydrogenation is not "
                        "in the fixture reaction set."
                    ),
                },
                "section_c_t402": {
                    "source_file": ref.SECTION_C["source_file"],
                    "thermo": ref.SECTION_C["thermo"],
                    "thermo_modek": ref.SECTION_C["thermo_modek"],
                    "ichem": ref.SECTION_C["ichem"],
                    "unit_op": ref.SECTION_C["unit_op"],
                    "column": ref.SECTION_C["column"],
                    "feed_stream": ref.SECTION_C["feed_stream"],
                    "run_status": ref.SECTION_C["run_status"],
                    "hero_grid_pressures_bar": ref.HERO_3X3_T402_NRTL["pressures_bar"],
                    "hero_grid_reflux_ratios": ref.HERO_3X3_T402_NRTL["reflux_ratios"],
                    "pressure_profile_note": (
                        "Fixture distillate/bottoms pressures in "
                        "SECTION_C are 1.2/6.2 bar while the hero "
                        "grid varies P_top 1.45/3.0/5.0 bar and "
                        "T_top stays ~69.5 C at every P_top, so "
                        "fixture T_top is not a bubble point at "
                        "P_top. Rust comparison uses the 1.45 bar "
                        "row against the Rust mean-pressure "
                        "(157.5 kPa) MESH block."
                    ),
                },
            },
            "rust_model_configuration": {
                "r403": (
                    "Restricted Gibbs equilibrium (replica "
                    "open-literature species, SRK vapour fugacity, "
                    "CH4/O2 inert) allowing both CO and CO2 "
                    "hydrogenation; isothermal at fixture T/P."
                ),
                "t402": (
                    "60-stage binary MeOH/H2O MESH, feed stage 40, "
                    "mean pressure 157.5 kPa (no per-stage "
                    "pressure profile), Murphree vapour efficiency "
                    "0.79308685, open-literature NRTL gamma-phi "
                    "K-values and LATE enthalpies, distillate flow "
                    "specified at the fixture value."
                ),
            },
            "r403_points": r403_points,
            "t402_points": t402_points,
            "summary": {
                "max_t_delta_k_vs_ref": t402_t_delta,
                "max_species_delta_pct_vs_ref": max(
                    r403_species_pct, t402_species_pct),
                "max_duty_delta_pct_vs_ref": t402_duty_pct,
                "r403_max_species_delta_pct": r403_species_pct,
                "r403_max_total_delta_pct": r403_total_pct,
                "t402_max_species_delta_pct": t402_species_pct,
                "delta_definitions": (
                    "Species delta % is |rust-reference|/|reference|"
                    "*100 over components with |reference| >= 1 "
                    "(R-403) and over x_D(CH3OH)/x_B(H2O) (T-402); "
                    "near-zero reference components (fixture H2O) "
                    "are reported as absolute deltas only. T delta "
                    "is T-402 top/bottom only (R-403 T is "
                    "specified isothermal in both models). Duty "
                    "delta is T-402 condenser/reboiler only "
                    "(fixture R-403 duty is not in the fixture)."
                ),
                "interpretation": (
                    "Deltas are dominated by labelled model-form "
                    "differences, not fitted away: (1) fixture "
                    "R-403 reaction set excludes CO2 hydrogenation "
                    "while the Rust Gibbs equilibrium includes "
                    "it, so Rust CH3OH/H2O are higher and CO2 "
                    "lower at every grid point; (2) fixture T-402 "
                    "separation at low reflux is far weaker than "
                    "a 60-stage Murphree-0.793 column (Rust "
                    "x_D ~ 1, x_B ~ 0 at all reflux ratios), and "
                    "the fixture pressure profile is not the Rust "
                    "mean-pressure form. Open-literature vs "
                    "proprietary BIP differences are inside these "
                    "deltas and cannot be separated until the "
                    "reaction set, efficiency, and pressure "
                    "profile are matched (Task #4 replica_pass "
                    "preconditions)."
                ),
            },
        },
        "ui_inventory": ui_inventory(),
    }
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps(doc, indent=2) + "\n")
    print(json.dumps({
        "out": str(OUT.relative_to(ROOT)),
        "bytes": OUT.stat().st_size,
        "offgrid_passed": len(passed),
        "offgrid_total": len(sweep),
        "max_mass_closure_kmol_h": max_closure,
        "max_t_delta_k_vs_ref": t402_t_delta,
        "max_species_delta_pct_vs_ref": doc["chemcad_fixture_benchmark"]["summary"]["max_species_delta_pct_vs_ref"],
        "max_duty_delta_pct_vs_ref": t402_duty_pct,
        "lnk_std_1": p75["ln_k_std_1"],
        "lnk_std_2": p75["ln_k_std_2"],
    }, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

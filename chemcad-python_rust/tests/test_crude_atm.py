"""Atmospheric crude distillation parity suite against fixtures/flowsheet-crude-atm-stored.json.

Baseline: ChemCAD "Atmospheric distillation of crude oil.ccsim" (stored
converged state, extracted 2026-12-11 13:47:07 EST): 33 components
(Water, Propane, I-Butane, N-Butane, 29 NBP pseudo-components from
NBP45F to NBP1200F), 10 streams (IDs 1-10), and 4 unit operations
(fired heater FH-1001, pre-flash column T-1001, fired heater FH-1002,
and main atmospheric column T-1002) under Grayson-Streed K-values
(modek=2) and Lee-Kesler enthalpy (modeh=6).
"""
import json
import re
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parent.parent
FIX = json.loads((ROOT / "fixtures" / "flowsheet-crude-atm-stored.json").read_text(encoding="utf-8"))
STREAMS = {s["id"]: s for s in FIX["streams"]}
UNITS = {u["label"]: u for u in FIX["units"]}
COMP_NAMES = [c["name"] for c in FIX["components"]]


def test_fixture_schema_and_thermo():
    assert FIX["case"] == "flowsheet-crude-atm-stored"
    assert FIX["n_components"] == 33
    assert len(FIX["components"]) == 33
    assert FIX["n_streams"] == 10
    assert len(FIX["streams"]) == 10
    assert FIX["n_units"] == 4
    assert len(FIX["units"]) == 4

    modes = FIX["thermo"]["thermal_modes"]
    assert modes["modek"] == "2"
    assert modes["modeh"] == "6"
    settings = {s["type_label"]: s["value"] for s in FIX["thermo"]["settings"]}
    assert settings["k value option"] == "Grayson Streed"
    assert settings["h model option"] == "Lee-Kesler"


def test_fixture_hydrocarbon_molar_and_water_balances():
    # FH-1001 (S1 -> S2) and FH-1002 (S5 -> S6): exact molar conservation
    for s_in, s_out in ((1, 2), (5, 6)):
        assert abs(STREAMS[s_out]["total_mol_s"] - STREAMS[s_in]["total_mol_s"]) < 1e-6
        for name in COMP_NAMES:
            assert abs(
                STREAMS[s_out]["component_flows_mol_s"][name]
                - STREAMS[s_in]["component_flows_mol_s"][name]
            ) < 1e-6

    # T-1001 (S2 -> S3, S4, S5): hydrocarbon conservation + internal stripping steam
    for name in COMP_NAMES:
        if name == "Water":
            continue
        f_in = STREAMS[2]["component_flows_mol_s"][name]
        f_out = sum(STREAMS[i]["component_flows_mol_s"][name] for i in (3, 4, 5))
        assert abs(f_out - f_in) <= 1.5e-5, f"T-1001 {name} residual {f_out - f_in}"
    water_t1001 = (
        sum(STREAMS[i]["component_flows_mol_s"]["Water"] for i in (3, 4, 5))
        - STREAMS[2]["component_flows_mol_s"]["Water"]
    )
    assert abs(water_t1001 - 3.57995) < 1e-5

    # T-1002 (S6 -> S7, S8, S9, S10): hydrocarbon conservation - overhead water decant
    for name in COMP_NAMES:
        if name == "Water":
            continue
        f_in = STREAMS[6]["component_flows_mol_s"][name]
        f_out = sum(STREAMS[i]["component_flows_mol_s"][name] for i in (7, 8, 9, 10))
        assert abs(f_out - f_in) <= 1.5e-5, f"T-1002 {name} residual {f_out - f_in}"
    water_decant = (
        STREAMS[6]["component_flows_mol_s"]["Water"]
        - sum(STREAMS[i]["component_flows_mol_s"]["Water"] for i in (7, 8, 9, 10))
    )
    assert abs(water_decant - 1.81031) < 1e-5


def test_fixture_unit_enthalpy_balances():
    q_fh1001 = STREAMS[2]["enthalpy_rate_W"] - STREAMS[1]["enthalpy_rate_W"]
    assert abs(q_fh1001 - UNITS["FH-1001"]["duty_W_from_stream_enthalpies"]) < 0.2

    q_t1001 = (
        STREAMS[3]["enthalpy_rate_W"] + STREAMS[4]["enthalpy_rate_W"]
        + STREAMS[5]["enthalpy_rate_W"] - STREAMS[2]["enthalpy_rate_W"]
    )
    assert abs(q_t1001 - UNITS["T-1001"]["net_enthalpy_rise_W_out_minus_in"]) < 0.2

    q_fh1002 = STREAMS[6]["enthalpy_rate_W"] - STREAMS[5]["enthalpy_rate_W"]
    assert abs(q_fh1002 - UNITS["FH-1002"]["duty_W_from_stream_enthalpies"]) < 0.2

    q_t1002 = (
        STREAMS[7]["enthalpy_rate_W"] + STREAMS[8]["enthalpy_rate_W"]
        + STREAMS[9]["enthalpy_rate_W"] + STREAMS[10]["enthalpy_rate_W"]
        - STREAMS[6]["enthalpy_rate_W"]
    )
    assert abs(q_t1002 - UNITS["T-1002"]["net_enthalpy_rise_W_out_minus_in"]) < 0.2

    # Overall flowsheet energy closure
    h_out = sum(STREAMS[i]["enthalpy_rate_W"] for i in (3, 4, 7, 8, 9, 10))
    h_in = STREAMS[1]["enthalpy_rate_W"]
    assert abs((q_fh1001 + q_t1001 + q_fh1002 + q_t1002) - (h_out - h_in)) < 0.5


def test_webpage_crude_model_chemcad_parity():
    """Verify crude-distillation-unit/python/balance.py reproduces all 10
    streams, 33 components, and 4 unit ops of flowsheet-crude-atm-stored.json."""
    cdu_py = ROOT.parent / "crude-distillation-unit" / "python"
    if not (cdu_py / "balance.py").exists():
        pytest.skip("crude-distillation-unit/python/balance.py not in tree")
    sys.path.insert(0, str(cdu_py))
    import balance as B

    assert "'''" not in (cdu_py / "balance.py").read_text(encoding="utf-8")

    # Preserve existing webpage interactive API contract
    res = B.run_model(850000.0, [6.5, 10.0, 14.1, 17.6, 50.0], 365.0, 2.2)
    assert abs(res["furnace_duty_kw"] - 845000.0 * 2.2 * 115.0 / 3600.0) < 1e-6
    cc = res["chemcad"]
    assert cc["n_components"] == 33
    assert cc["n_streams"] == 10
    assert cc["n_units"] == 4

    # Stream-by-stream parity: T, P, VF, total molar flow, component flows, enthalpy
    for sid in range(1, 11):
        got = cc["streams"][sid]
        want = STREAMS[sid]
        assert abs(got["T_K"] - want["T_K"]) < 0.01, f"S{sid} T_K mismatch"
        assert abs(got["P_kPa"] - want["P_kPa"]) < 0.01, f"S{sid} P_kPa mismatch"
        assert abs(got["vapour_fraction"] - want["vapour_fraction"]) < 1e-5, f"S{sid} VF mismatch"
        assert abs(got["total_mol_s"] - want["total_mol_s"]) < 5e-4, f"S{sid} total_mol_s mismatch"
        assert abs(got["molar_enthalpy_J_mol"] - want["molar_enthalpy_J_mol"]) < 0.1, f"S{sid} h mismatch"
        assert abs(got["enthalpy_rate_W"] - want["enthalpy_rate_W"]) < 25.0, f"S{sid} H mismatch"
        for cname in COMP_NAMES:
            assert abs(
                got["component_flows_mol_s"][cname] - want["component_flows_mol_s"][cname]
            ) < 1e-4, f"S{sid} {cname} flow mismatch"

    # Unit-op duties and balances
    u = cc["units"]
    assert abs(u["FH-1001"]["duty_W"] - UNITS["FH-1001"]["duty_W_from_stream_enthalpies"]) / abs(UNITS["FH-1001"]["duty_W_from_stream_enthalpies"]) < 1e-5
    assert abs(u["FH-1002"]["duty_W"] - UNITS["FH-1002"]["duty_W_from_stream_enthalpies"]) / abs(UNITS["FH-1002"]["duty_W_from_stream_enthalpies"]) < 1e-5
    assert abs(u["T-1001"]["net_enthalpy_rise_W"] - UNITS["T-1001"]["net_enthalpy_rise_W_out_minus_in"]) / abs(UNITS["T-1001"]["net_enthalpy_rise_W_out_minus_in"]) < 1e-5
    assert abs(u["T-1002"]["net_enthalpy_rise_W"] - UNITS["T-1002"]["net_enthalpy_rise_W_out_minus_in"]) / abs(UNITS["T-1002"]["net_enthalpy_rise_W_out_minus_in"]) < 1e-5

    # Exact hydrocarbon molar & enthalpy closure in solver
    assert cc["balances"]["t1001_hc_residual_mol_s"] < 1e-11
    assert cc["balances"]["t1002_hc_residual_mol_s"] < 1e-11
    assert cc["balances"]["overall_hc_residual_mol_s"] < 1e-11
    assert cc["balances"]["overall_enthalpy_residual_W"] < 1e-6


def test_crude_webpage_walkthrough_and_one_based_figures():
    """Run all crude-distillation-unit walkthrough cells and assert zero Fig. P0/T0."""
    cdu_root = ROOT.parent / "crude-distillation-unit"
    cdu_py = cdu_root / "python"
    if not (cdu_py / "walkthrough.py").exists():
        pytest.skip("crude-distillation-unit/python/walkthrough.py not in tree")
    sys.path.insert(0, str(cdu_py))
    import runner
    import walkthrough

    cells = [dict(title="_setup", md="", code="import balance")] + walkthrough.CELLS
    results = runner.run_cells(cells)
    assert len(results) == 1 + len(walkthrough.CELLS)
    for idx, r in enumerate(results):
        assert r["error"] is None, f"Walkthrough cell {idx} error: {r['error']}"

    for fp in (
        cdu_root / "theory.md",
        cdu_root / "template.html",
        cdu_root / "build_page.py",
        cdu_py / "walkthrough.py",
    ):
        txt = fp.read_text(encoding="utf-8")
        assert not re.search(r"Fig\.\s*[TP]0\b", txt), f"0-based figure in {fp}"

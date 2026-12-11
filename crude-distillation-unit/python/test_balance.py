"""Tests for the crude distillation unit balance and ChemCAD baseline solver."""
import pathlib
import re
import time

import balance


def test_design_anchor():
    assert balance.design_slate_check()


def test_default_run_closes():
    result = balance.run_model(850000.0, [6.5, 10.0, 14.1, 17.6, 50.0], 365.0, 2.2)
    total = sum(row["flow_kg_h"] for row in result["rows"])
    assert abs(total - 850000.0) < 1e-6
    assert abs(result["remainder_kg_h"] - 15300.0) < 1e-6
    assert "chemcad" in result
    assert result["chemcad"]["n_components"] == 33
    assert result["chemcad"]["n_streams"] == 10
    assert result["chemcad"]["n_units"] == 4


def test_furnace_duty_default():
    result = balance.run_model(850000.0, [6.5, 10.0, 14.1, 17.6, 50.0], 365.0, 2.2)
    expected = 845000.0 * 2.2 * 115.0 / 3600.0
    assert abs(result["furnace_duty_kw"] - expected) < 1e-6


def test_zero_yields_limiting_case():
    result = balance.run_model(850000.0, [0.0] * 5, 365.0, 2.2)
    assert result["remainder_kg_h"] == 850000.0


def test_invalid_inputs_raise():
    for args in [
        (0.0, [6.5] * 5, 365.0, 2.2),
        (850000.0, [30.0] * 5, 365.0, 2.2),
        (850000.0, [6.5, 10.0, 14.1, 17.6, 50.0], 200.0, 2.2),
        (850000.0, [6.5, 10.0, 14.1, 17.6, 50.0], 365.0, 0.0),
    ]:
        try:
            balance.run_model(*args)
        except ValueError:
            continue
        raise AssertionError(f"no ValueError for {args}")


def test_chemcad_baseline_balances_and_duties():
    t0 = time.perf_counter()
    cc = balance.solve_chemcad_flowsheet()
    elapsed = time.perf_counter() - t0
    assert elapsed < 0.25, f"Chemcad solver too slow: {elapsed:.3f}s"

    assert cc["thermo"]["k_model"] == "Grayson Streed"
    assert cc["thermo"]["h_model"] == "Lee-Kesler"
    assert cc["balances"]["t1001_hc_residual_mol_s"] < 1e-11
    assert cc["balances"]["t1002_hc_residual_mol_s"] < 1e-11
    assert cc["balances"]["overall_hc_residual_mol_s"] < 1e-11
    assert cc["balances"]["overall_enthalpy_residual_W"] < 1e-6

    u = cc["units"]
    assert abs(u["FH-1001"]["duty_W"] - 14197279.3) < 25.0
    assert abs(u["T-1001"]["net_enthalpy_rise_W"] - (-5673334.4)) < 25.0
    assert abs(u["FH-1002"]["duty_W"] - 9950697.0) < 25.0
    assert abs(u["T-1002"]["net_enthalpy_rise_W"] - (-5161795.4)) < 25.0

    assert abs(cc["streams"][2]["vapour_fraction"] - 0.297315657) < 1e-5
    assert abs(cc["streams"][6]["vapour_fraction"] - 0.348183095) < 1e-5


def test_chemcad_scaling_and_temperature_response():
    base = balance.solve_chemcad_flowsheet()
    scaled = balance.solve_chemcad_flowsheet(feed_scale=2.0)
    assert abs(scaled["units"]["FH-1001"]["duty_W"] - 2.0 * base["units"]["FH-1001"]["duty_W"]) < 1e-4
    assert abs(scaled["units"]["FH-1002"]["duty_W"] - 2.0 * base["units"]["FH-1002"]["duty_W"]) < 1e-4

    hotter = balance.solve_chemcad_flowsheet(fh1001_t_out_k=490.0, fh1002_t_out_k=600.0)
    assert hotter["streams"][2]["vapour_fraction"] > base["streams"][2]["vapour_fraction"]
    assert hotter["streams"][6]["vapour_fraction"] > base["streams"][6]["vapour_fraction"]
    assert hotter["units"]["FH-1001"]["duty_W"] > base["units"]["FH-1001"]["duty_W"]
    assert hotter["units"]["FH-1002"]["duty_W"] > base["units"]["FH-1002"]["duty_W"]


def test_no_zero_based_figure_numbers():
    cdu_root = pathlib.Path(__file__).resolve().parent.parent
    for fp in (
        cdu_root / "theory.md",
        cdu_root / "template.html",
        cdu_root / "build_page.py",
        cdu_root / "python" / "walkthrough.py",
    ):
        txt = fp.read_text(encoding="utf-8")
        assert not re.search(r"Fig\.\s*[TP]0\b", txt), f"0-based figure reference in {fp}"


if __name__ == "__main__":
    test_design_anchor()
    test_default_run_closes()
    test_furnace_duty_default()
    test_zero_yields_limiting_case()
    test_invalid_inputs_raise()
    test_chemcad_baseline_balances_and_duties()
    test_chemcad_scaling_and_temperature_response()
    test_no_zero_based_figure_numbers()
    print("all balance tests PASS")

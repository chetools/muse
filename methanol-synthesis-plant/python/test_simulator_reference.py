"""Parity/closure tests for the ChemCAD reference data.

Checks that the synced reference values are internally consistent:
component rates sum to each stream total, the refining column
closes (distillate rate D plus bottoms rate B equals the feed
rate), the stated mole fractions x match the component rates, and
the reflux relation (reflux liquid rate L equals reflux ratio R
times distillate rate D) holds. Tolerances reflect the rounding of
the recorded ChemCAD values.
"""
import simulator_reference as ref

TOL = 2e-3


def _total(stream):
    return sum(stream["components_lbmol_h"].values())


def test_section_ab_stream_totals():
    ab = ref.SECTION_AB
    assert abs(_total(ab["feed_stream_1"]) - ab["feed_stream_1"]["total_lbmol_h"]) < TOL
    assert abs(_total(ab["outlet_stream_2"]) - ab["outlet_stream_2"]["total_lbmol_h"]) < TOL
    assert ab["outlet_stream_2"]["elemental_closure_diff"] == 0.0
    # CO converted equals CH3OH formed (1:1 stoichiometry CO + 2 H2 -> CH3OH)
    feed = ab["feed_stream_1"]["components_lbmol_h"]
    out = ab["outlet_stream_2"]["components_lbmol_h"]
    assert abs((feed["CO"] - out["CO"]) - out["CH3OH"]) < TOL
    assert abs((feed["H2"] - out["H2"]) - 2.0 * out["CH3OH"]) < TOL


def test_section_c_stream_totals_and_closure():
    c = ref.SECTION_C
    for key in ("feed_stream", "distillate_stream", "bottoms_stream"):
        assert abs(_total(c[key]) - c[key]["total_lbmol_h"]) < TOL
    feed = c["feed_stream"]["total_lbmol_h"]
    out = c["distillate_stream"]["total_lbmol_h"] + c["bottoms_stream"]["total_lbmol_h"]
    assert abs(out - feed) < TOL
    for comp in ("CH3OH", "H2O"):
        s = (c["distillate_stream"]["components_lbmol_h"][comp]
             + c["bottoms_stream"]["components_lbmol_h"][comp])
        assert abs(s - c["feed_stream"]["components_lbmol_h"][comp]) < TOL


def test_section_c_fractions_and_reflux():
    c = ref.SECTION_C
    d = c["distillate_stream"]
    assert abs(d["components_lbmol_h"]["CH3OH"] / d["total_lbmol_h"] - d["x_CH3OH"]) < TOL
    b = c["bottoms_stream"]
    assert abs(b["components_lbmol_h"]["H2O"] / b["total_lbmol_h"] - b["x_H2O"]) < TOL
    dr = c["duties_and_rates"]
    assert abs(dr["L_lbmol_h"] - dr["R"] * dr["D_lbmol_h"]) < 0.05
    assert dr["Q_cond_BTU_h"] < 0 < dr["Q_reb_BTU_h"]


if __name__ == "__main__":
    test_section_ab_stream_totals()
    test_section_c_stream_totals_and_closure()
    test_section_c_fractions_and_reflux()
    print("all chemcad reference tests PASS")

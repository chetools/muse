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




def test_hero_3x3_r403_closure_and_parity():
    import explorer_model as em

    grid = ref.HERO_3X3_R403_SRK
    pts = grid["points"]
    assert len(pts) == 9
    feed = grid["feed_stream_1"]["components_lbmol_h"]
    em_feed = {**feed, "CH3OH": 0.0, "H2O": 0.0}
    max_rel = 0.0
    for pt in pts:
        assert pt["ss_run_rc"] == 0 and pt["reload_rc"] == 0
        assert pt["reload_max_diff_lbmol_h"] <= 1e-3
        assert pt["elemental_closure_lbmol_h"] <= 1.5e-3
        cc = pt["components_lbmol_h"]
        assert abs(sum(cc.values()) - pt["total_lbmol_h"]) < TOL
        out, meta = em.solve_r403_equilibrium(em_feed, pt["T_C"], pt["P_bar"], kinetic_approach=False)
        assert meta["converged"]
        rel = abs(out["CH3OH"] - cc["CH3OH"]) / cc["CH3OH"]
        max_rel = max(max_rel, rel)
        assert rel < 1e-3, f"R-403 Hero 3x3 mismatch at ({pt['T_C']}C, {pt['P_bar']}bar): {out['CH3OH']} vs {cc['CH3OH']}"
    assert max_rel < 1e-3


def test_hero_3x3_t402_closure_and_parity():
    import explorer_model as em

    grid = ref.HERO_3X3_T402_NRTL
    pts = grid["points"]
    assert len(pts) == 9
    lb_to_kg = 0.45359237
    f_meoh = 21.9766 * lb_to_kg
    f_h2o = 8.0 * lb_to_kg
    F = f_meoh + f_h2o
    for pt in pts:
        assert pt["ss_run_rc"] == 0 and pt["reload_rc"] == 0
        assert pt["closure_lbmol_h"] <= 1e-3
        assert pt["reload_max_diff_lbmol_h"] <= 1e-3
        assert abs(pt["D_total_lbmol_h"] + pt["B_total_lbmol_h"] - 29.9766) < TOL
        col = em.solve_t402_nrtl_column(
            z_meoh=f_meoh / F, F_kmol_h=F, D_kmol_h=f_meoh, R=pt["R"],
            P_top_kpa=pt["P_top_bar"] * 100.0, n_stages=60, feed_stage=40, stage_eff=1.0,
        )
        assert col["converged"]
        q_rel = abs(col["Q_reb_kw"] - pt["Q_reb_kW"]) / pt["Q_reb_kW"]
        assert q_rel < 0.08, f"T-402 Q_reb mismatch at ({pt['P_top_bar']}bar, R={pt['R']}): {col['Q_reb_kw']} vs {pt['Q_reb_kW']}"
        if pt["R"] >= 7.5:
            assert pt["x_D_CH3OH"] >= 0.9985 and col["x_D"] >= 0.9985


if __name__ == "__main__":
    test_section_ab_stream_totals()
    test_section_c_stream_totals_and_closure()
    test_section_c_fractions_and_reflux()
    test_hero_3x3_r403_closure_and_parity()
    test_hero_3x3_t402_closure_and_parity()
    print("all chemcad reference + Hero 3x3 parity tests PASS")

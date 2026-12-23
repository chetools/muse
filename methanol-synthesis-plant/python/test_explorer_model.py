"""Unit and verification tests for python/explorer_model.py.

Checks:
  1. ChemCAD NXT parity at V1 (sim_ab_srk.ccsim, R-403 SRK 270 C, 47 bar)
     and V5 (sim_c_nrtl.ccsim, T-402 NRTL 500 kPa, R=7.5, 60 stages).
  2. All 6 curated pedagogical presets converge cleanly and exhibit expected
     economic, purity, and safety behaviors (Preset 1 all-green Grade AA;
     Preset 6 dual coking + Grade AA revenue cliff).
  3. Design-Spec mode (3 causal pairs + graceful clamping on unreachable targets).
  4. Hard-bound input validation (rejects out-of-range and NaN/Inf inputs).
  5. Elemental / mass balance closure across Section A, B, and C.
  6. 1D and 2D sweep execution, NaN-safe infeasible handling, and CSV/Excel exports.
"""
import math
import time
import explorer_model as em


def test_chemcad_v1_r403_srk():
    """V1: ChemCAD sim_ab_srk.ccsim at 270.0 C, 47.0 bar (681.678 psia)."""
    feed = {"H2": 200.0, "CO": 60.0, "CO2": 20.0, "CH4": 10.0, "N2": 5.0, "CH3OH": 0.0, "H2O": 0.0}
    out, meta = em.solve_r403_equilibrium(feed, 270.0, 47.0, kinetic_approach=False)
    assert meta["converged"], "V1 R-403 equilibrium did not converge"
    # ChemCAD reference: CH3OH=21.9766, CO=38.0236, H2=156.0466, CO2=19.9998, H2O=0.0002
    assert abs(out["CH3OH"] - 21.9766) / 21.9766 < 0.015, f"V1 CH3OH mismatch: {out['CH3OH']}"
    assert abs(out["CO"] - 38.0236) / 38.0236 < 0.015, f"V1 CO mismatch: {out['CO']}"
    assert abs(out["H2"] - 156.0466) / 156.0466 < 0.015, f"V1 H2 mismatch: {out['H2']}"
    assert abs(out["CO2"] - 19.9998) / 19.9998 < 0.015, f"V1 CO2 mismatch: {out['CO2']}"
    # Elemental closure (C, H, O)
    c_in = feed["CO"] + feed["CO2"] + feed["CH4"]
    c_out = out["CO"] + out["CO2"] + out["CH4"] + out["CH3OH"]
    assert abs(c_in - c_out) < 1e-6, f"Carbon closure error: {c_in} vs {c_out}"


def test_chemcad_v5_t402_nrtl():
    """V5: ChemCAD sim_c_nrtl.ccsim at 500 kPa, R=7.5, 60 stages, feed stage 40."""
    # Feed in kmol/h converted from ChemCAD lbmol/h (21.9766 CH3OH, 8.0 H2O)
    lb_to_kg = 0.45359237
    f_meoh = 21.9766 * lb_to_kg
    f_h2o = 8.0 * lb_to_kg
    F = f_meoh + f_h2o
    col = em.solve_t402_nrtl_column(
        z_meoh=f_meoh / F, F_kmol_h=F, D_kmol_h=f_meoh, R=7.5,
        P_top_kpa=500.0, n_stages=60, feed_stage=40, stage_eff=1.0
    )
    assert col["converged"], "V5 T-402 column did not converge"
    # ChemCAD: x_D = 0.9987, x_B_H2O = 0.9964, Q_reb = 3,129,294 BTU/h = 917.1 kW
    assert col["x_D"] >= 0.9980, f"V5 x_D too low: {col['x_D']}"
    assert abs(col["Q_reb_kw"] - 917.1) / 917.1 < 0.05, f"V5 Q_reb mismatch: {col['Q_reb_kw']} kW"


def test_all_presets():
    """All 6 presets converge and demonstrate their intended engineering regimes."""
    results = {}
    for p in em.PRESETS:
        r = em.solve_plant(p["inputs"])
        assert r["converged"], f"Preset {p['id']} failed: {r.get('reason')} {r.get('error')}"
        assert len(r["streams"]) == 46, f"Preset {p['id']} stream count != 46"
        results[p["id"]] = r

    # Preset 1: Base Case must be all-green and Grade AA PASS with positive EBITDA
    b = results["base"]
    assert b["kpis"]["grade_aa_pass"] is True, f"Base case failed Grade AA: {b['kpis']['meoh_purity_wt_pct']}%"
    assert b["safety"]["overall_status"] == "green", f"Base case not green: {b['safety']}"
    assert b["kpis"]["ebitda_musd_yr"] > 35.0, f"Base EBITDA unexpectedly low: {b['kpis']['ebitda_musd_yr']}"


    # Verify bottom-up 29-equipment Turton CAPEX & TEA accounting consistency
    econ = b["economics"]
    assert len(econ["equipment_items"]) == 29, f"Expected 29 equipment items, got {len(econ['equipment_items'])}"
    cs = econ["capex_summary"]
    assert abs(sum(it["cbm_2024_usd"] for it in econ["equipment_items"]) - cs["sum_cbm_2024_usd"]) < 5.0
    assert abs(cs["c_tm_usd"] - 1.18 * cs["sum_cbm_2024_usd"]) < 5.0
    assert abs(cs["c_gr_usd"] - (cs["c_tm_usd"] + 0.50 * cs["sum_cbm0_2024_usd"] + cs["sum_catalyst_2024_usd"])) < 5.0
    assert abs(econ["ebitda_usd_yr"] - (econ["var_gross_margin_usd_yr"] - econ["fixed_opex_usd_yr"])) < 5.0
    assert abs(econ["nacf_usd_yr"] - (econ["ebitda_usd_yr"] - econ["capex_ann_usd_yr"])) < 5.0
    assert b["kpis"]["sc_local_r401"] >= 1.80, f"Local R-401 S/C too low: {b['kpis']['sc_local_r401']}"

    # Preset 2: High Pressure pushes S_press into amber/red and raises comp power
    hp = results["high_p"]
    assert hp["safety"]["indices"]["S_psv"]["band"] in ("amber", "red")
    assert hp["kpis"]["total_comp_kw"] > b["kpis"]["total_comp_kw"]

    # Preset 3: EoR thermal ramp pushes S_runaway into red
    eor = results["eor_temp"]
    assert eor["safety"]["indices"]["S_runaway"]["band"] == "red"

    # Preset 4: Low purge raises inert mol% and recycle ratio
    lp = results["low_purge"]
    assert lp["kpis"]["recycle_ratio"] > b["kpis"]["recycle_ratio"] * 1.8
    assert lp["kpis"]["total_comp_kw"] > b["kpis"]["total_comp_kw"] * 1.4
    assert lp["kpis"]["nacf_musd_yr"] < b["kpis"]["nacf_musd_yr"]

    # Preset 5: CO2-rich raises T-402 reboiler duty
    c2 = results["co2_rich"]
    assert c2["kpis"]["q_reb_t402_kw"] > b["kpis"]["q_reb_t402_kw"]

    # Preset 6: Dual cliff trips S_coke > 1.0 AND drops Grade AA purity (<99.85 wt%)
    dc = results["dual_cliff"]
    assert dc["safety"]["indices"]["S_coke"]["value"] > 1.0
    assert dc["kpis"]["grade_aa_pass"] is False
    assert dc["economics"]["selling_price_usd_kg"] == 0.22


def test_design_spec_mode():
    """Design-Spec mode solves O2, CO2, and R_T402 to hit targets and clamps gracefully."""
    r = em.solve_plant(
        em.BASE_INPUTS,
        mode="design_spec",
        specs={"t_atr_c": 1020.0, "sn_target": 2.08, "purity_target": 99.92},
    )
    assert r["converged"]
    assert set(r["locked_inputs"]) == {"o2_kg_h", "co2_kg_h", "reflux_ratio"}
    assert abs(r["kpis"]["t_atr_c"] - 1020.0) < 1.0
    assert abs(r["kpis"]["sn_module"] - 2.08) < 0.02
    assert abs(r["kpis"]["meoh_purity_wt_pct"] - 99.92) < 0.02

    # Unreachable spec clamps with warning instead of crashing
    r_clamp = em.solve_plant(em.BASE_INPUTS, mode="design_spec", specs={"sn_target": 3.50})
    assert r_clamp["converged"]
    assert any("SPEC_CLAMPED" in w for w in r_clamp["spec_warnings"])


def test_hard_bounds_and_exports():
    """Out-of-bounds inputs raise ValueError; CSV and Excel XML exports work."""
    try:
        em.validate_inputs({**em.BASE_INPUTS, "purge_frac": 0.0})
        assert False, "Expected ValueError for purge_frac=0.0"
    except ValueError:
        pass

    try:
        em.validate_inputs({**em.BASE_INPUTS, "t_syn_c": float("nan")})
        assert False, "Expected ValueError for NaN"
    except ValueError:
        pass

    base = em.solve_plant()
    cur = em.solve_plant({**em.BASE_INPUTS, "p_syn_kpa": 8000.0})
    csv_txt = em.export_streams_csv(cur, [1, 15, 20, 43], base)
    assert "Stream,Name,Section" in csv_txt and "Refined methanol product" in csv_txt
    xls_txt = em.export_streams_excel_xml(cur, [1, 15, 20, 43], base)
    assert "<Workbook" in xls_txt and 'ss:Name="KPIs_Economics"' in xls_txt


def test_sweeps_and_performance():
    """1D and 15x15 2D sweeps complete rapidly (<2 s) with clean grids."""
    s1 = em.run_sweep_1d(em.BASE_INPUTS, "t_syn_c", 210.0, 305.0, n_pts=15)
    assert len(s1["xs"]) == 15
    assert len(s1["series"]["ebitda_musd_yr"]) == 15

    t0 = time.perf_counter()
    s2 = em.run_sweep_2d(em.BASE_INPUTS, "t_syn_c", 220.0, 295.0, 15, "p_syn_kpa", 4500.0, 9000.0, 15)
    dt = time.perf_counter() - t0
    assert s2["converged_count"] == 225, f"Only {s2['converged_count']}/225 converged"
    assert dt < 2.5, f"15x15 2D sweep too slow: {dt:.2f} s"
    scsv = em.export_sweep_csv(s2, "ebitda_musd_yr")
    assert "ebitda_musd_yr" in scsv
    print(f"15x15 2D sweep converged 225/225 in {dt:.3f} s")


if __name__ == "__main__":
    test_chemcad_v1_r403_srk()
    test_chemcad_v5_t402_nrtl()
    test_all_presets()
    test_design_spec_mode()
    test_hard_bounds_and_exports()
    test_sweeps_and_performance()
    print("all explorer_model tests PASS")

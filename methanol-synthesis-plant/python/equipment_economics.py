"""Bottom-up Turton et al. (5th ed.) equipment sizing and bare-module costing
for all 28 PFD equipment items + HDS/ZnO sulfur guard bed in the methanol
synthesis plant.

Cost basis:
  - Turton, Shaeiwitz, Bhattacharyya & Whiting, Analysis, Synthesis, and
    Design of Chemical Processes, 5th ed. (CEPCI_base = 397, year 2001).
  - Escalated to CEPCI_2024 = 800 (escalation factor = 800 / 397 = 2.0151).
  - Canonical Turton Eq. (A.7) pressure factor F_P for vessels (S*E = 850 bar).
  - Compressors sized on fluid power W_fluid = eta_p * W_shaft (Turton Table A.1);
    electric motor drivers sized on shaft power W_shaft.
  - Reformer furnace R-401 sized on absorbed heat duty Q_abs (Turton Table A.1).
  - Catalyst initial fills tracked separately in direct FCI (zero +18% contractor
    or +50% OSBL markup).
  - Oxygen is purchased over-the-fence ($65/t), so the Air Separation Unit is
    captured in OPEX rather than double-counted in CAPEX.
"""
import math

CEPCI_BASE = 397.0   # Turton 2001 reference basis
CEPCI_CURR = 800.0   # 2024 annual CEPCI basis
CEPCI_RATIO = CEPCI_CURR / CEPCI_BASE
R_U = 8.314462618    # kJ / (kmol K)


def _cp0_turton(k1, k2, k3, x_val, x_min, x_max):
    """Turton purchased equipment cost C_p^0 (2001 USD) with parallel-unit
    splitting when capacity x_val exceeds correlation upper bound x_max."""
    x_val = max(x_min, float(x_val))
    n_units = 1
    x_each = x_val
    if x_val > x_max:
        n_units = int(math.ceil(x_val / x_max))
        x_each = max(x_min, x_val / n_units)
    lx = math.log10(x_each)
    cp0_each = 10.0 ** (k1 + k2 * lx + k3 * lx * lx)
    return cp0_each, n_units, x_each


def _fp_vessel(p_barg, diam_m):
    """Canonical Turton Eq. (A.7) ASME Sec VIII Div 1 pressure factor F_P for
    process vessels (S = 944 bar, E = 0.90 -> S*E = 850 bar, CA = 0.00315 m,
    t_min = 0.0063 m)."""
    p_d = max(0.0, float(p_barg))
    d = max(0.3, float(diam_m))
    denom = 2.0 * (850.0 - 0.6 * (p_d + 1.0))
    if denom <= 10.0:
        denom = 10.0
    num = (p_d + 1.0) * d / denom + 0.00315
    fp = num / 0.0063
    return max(1.0, fp)


def _fp_hx(p_barg):
    """Turton Table A.2 pressure factor F_P for shell-and-tube heat exchangers."""
    p_d = max(0.0, float(p_barg))
    if p_d <= 5.0:
        return 1.0
    lp = math.log10(p_d)
    return max(1.0, 10.0 ** (0.03881 - 0.11272 * lp + 0.08183 * lp * lp))


def _fp_pump(p_barg):
    """Turton Table A.2 pressure factor F_P for centrifugal pumps."""
    p_d = max(0.0, float(p_barg))
    if p_d <= 10.0:
        return 1.0
    lp = math.log10(p_d)
    return max(1.0, 10.0 ** (-0.3935 + 0.3957 * lp - 0.00226 * lp * lp))


def _fp_furnace(p_barg):
    """Turton Table A.2 pressure factor F_P for reformer/process furnaces."""
    p_d = max(0.0, float(p_barg))
    if p_d <= 10.0:
        return 1.0
    lp = math.log10(p_d)
    return max(1.0, 10.0 ** (0.1405 - 0.2698 * lp + 0.1293 * lp * lp))


def _lmtd(t_h_in, t_h_out, t_c_in, t_c_out):
    """Counter-current log-mean temperature difference (K), guarded for pinch."""
    dt1 = max(5.0, t_h_in - t_c_out)
    dt2 = max(5.0, t_h_out - t_c_in)
    if abs(dt1 - dt2) < 1e-3:
        return 0.5 * (dt1 + dt2)
    return (dt1 - dt2) / math.log(dt1 / dt2)


def _make_item(
    tag, name, section, category,
    process_basis, sizing_eq, capacity_label, capacity_val, capacity_unit,
    n_units, cp0_2001_each, fm, fp, fbm, fbm0,
    material_note, design_p_bar, design_t_c,
    extra_cbm_2024=0.0, extra_cbm0_2024=0.0, catalyst_2024=0.0, extra_note=""
):
    cp0_2024_tot = cp0_2001_each * n_units * CEPCI_RATIO
    cbm_2024 = cp0_2024_tot * fbm + extra_cbm_2024
    cbm0_2024 = cp0_2024_tot * fbm0 + extra_cbm0_2024
    return {
        "tag": tag,
        "name": name,
        "section": section,
        "category": category,
        "process_basis": process_basis,
        "sizing_eq": sizing_eq,
        "capacity_label": capacity_label,
        "capacity_val": round(capacity_val, 2),
        "capacity_unit": capacity_unit,
        "n_units": int(n_units),
        "design_p_bar": round(design_p_bar, 1),
        "design_t_c": round(design_t_c, 1),
        "material": material_note,
        "cp0_2001_each_usd": round(cp0_2001_each, 0),
        "cp0_2024_tot_usd": round(cp0_2024_tot, 0),
        "fm": round(fm, 2),
        "fp": round(fp, 2),
        "fbm": round(fbm, 2),
        "extra_cbm_2024_usd": round(extra_cbm_2024, 0),
        "catalyst_2024_usd": round(catalyst_2024, 0),
        "extra_note": extra_note,
        "cbm_2024_usd": round(cbm_2024, 0),
        "cbm0_2024_usd": round(cbm0_2024, 0),
    }


def _hx_item(
    tag, name, section, q_kw, u_w_m2k, t_h_in, t_h_out, t_c_in, t_c_out,
    p_design_bar, t_design_c, fm, material_note, hx_type="fixed_tube", ft=0.90
):
    q_eff = max(100.0, abs(float(q_kw)))
    dtlm = _lmtd(t_h_in, t_h_out, t_c_in, t_c_out)
    dt_eff = max(5.0, dtlm * ft)
    area_m2 = (q_eff * 1000.0) / (u_w_m2k * dt_eff)
    if hx_type == "kettle":
        k1, k2, k3, x_min, x_max = 4.4646, -0.5277, 0.3955, 10.0, 100.0
    else:
        k1, k2, k3, x_min, x_max = 4.3247, -0.3030, 0.1634, 10.0, 1000.0
    cp0_each, n_shells, a_each = _cp0_turton(k1, k2, k3, area_m2, x_min, x_max)
    fp = _fp_hx(p_design_bar - 1.013)
    fbm = 1.63 + 1.66 * fm * fp
    fbm0 = 1.63 + 1.66 * 1.0 * 1.0
    basis = f"Q = {q_eff:,.0f} kW; hot {t_h_in:.0f}->{t_h_out:.0f} degC, cold {t_c_in:.0f}->{t_c_out:.0f} degC (F_T = {ft:.2f})"
    eq = f"A = Q/(U*F_T*DeltaT_lm) = {q_eff:,.0f}e3 / ({u_w_m2k:.0f} * {dt_eff:.1f} K) = {area_m2:,.1f} m^2 ({n_shells} shell(s) x {a_each:,.1f} m^2)"
    return _make_item(
        tag, name, section, "Heat Exchanger",
        basis, eq, "Heat-transfer area", area_m2, "m^2",
        n_shells, cp0_each, fm, fp, fbm, fbm0,
        material_note, p_design_bar, t_design_c,
    )


def _comp_item(tag, name, section, w_shaft_kw, p_in_bar, p_out_bar, t_in_c, fbm, material_note, eta_p=0.78):
    w_shaft = max(50.0, float(w_shaft_kw))
    pr = max(1.01, p_out_bar / max(0.5, p_in_bar))
    stages = 1 if pr <= 3.0 else (2 if pr <= 9.0 else 3)
    w_fluid = w_shaft * eta_p
    cp0_each, n_units, w_each_fluid = _cp0_turton(2.2897, 1.3604, -0.1027, w_fluid, 450.0, 3000.0)
    drv_cp0_each, drv_n, _ = _cp0_turton(2.4604, 1.4191, -0.1798, w_shaft, 75.0, 2600.0)
    drv_cbm_2024 = drv_cp0_each * drv_n * CEPCI_RATIO * 1.5
    fbm0 = 2.8
    basis = f"W_shaft = {w_shaft:,.0f} kW (W_fluid = {w_fluid:,.0f} kW, {stages}-stage, eta_p = {eta_p:.2f}); P: {p_in_bar:.1f} -> {p_out_bar:.1f} bar"
    eq = f"Polytropic W_s = W_fluid / eta_p ({n_units} frame(s) x {w_each_fluid:,.0f} kW fluid; Turton Table A.1 on W_fluid)"
    return _make_item(
        tag, name, section, "Compressor",
        basis, eq, "Fluid power (Turton)", w_fluid, "kW",
        n_units, cp0_each, fbm / fbm0, 1.0, fbm, fbm0,
        material_note, p_out_bar * 1.15, t_in_c + 90.0,
        extra_cbm_2024=drv_cbm_2024, extra_cbm0_2024=drv_cbm_2024,
        extra_note=f"Includes {drv_n} electric motor driver(s) sized on W_shaft = {w_shaft:,.0f} kW (${drv_cbm_2024/1e6:.2f}M)",
    )


def _vessel_item(tag, name, section, vol_m3, diam_m, len_m, p_design_bar, t_design_c, fm, material_note, basis, eq, orientation="vertical", extra_cbm_2024=0.0, extra_cbm0_2024=0.0, catalyst_2024=0.0, extra_note=""):
    if orientation == "horizontal":
        k1, k2, k3, x_min, x_max, b1, b2 = 3.5565, 0.3776, 0.0905, 0.1, 628.0, 1.49, 1.52
    else:
        k1, k2, k3, x_min, x_max, b1, b2 = 3.4974, 0.4485, 0.1074, 0.3, 520.0, 2.25, 1.82
    cp0_each, n_units, v_each = _cp0_turton(k1, k2, k3, vol_m3, x_min, x_max)
    d_each = diam_m / (n_units ** (1.0 / 3.0)) if n_units > 1 else diam_m
    fp = _fp_vessel(p_design_bar - 1.013, d_each)
    fbm = b1 + b2 * fm * fp
    fbm0 = b1 + b2 * 1.0 * 1.0
    return _make_item(
        tag, name, section, "Vessel / Reactor" if tag.startswith("R-") else "Separator / Drum",
        basis, eq, "Vessel volume", vol_m3, "m^3",
        n_units, cp0_each, fm, fp, fbm, fbm0,
        material_note, p_design_bar, t_design_c,
        extra_cbm_2024=extra_cbm_2024, extra_cbm0_2024=extra_cbm0_2024,
        catalyst_2024=catalyst_2024, extra_note=extra_note,
    )


def _column_item(tag, name, section, n_trays, diam_m, height_m, p_design_bar, t_design_c, fm_shell, material_note, basis, eq):
    vol_m3 = 0.25 * math.pi * (diam_m ** 2) * height_m
    cp0_shell, n_shells, _ = _cp0_turton(3.4974, 0.4485, 0.1074, vol_m3, 0.3, 520.0)
    d_shell = diam_m / math.sqrt(n_shells) if n_shells > 1 else diam_m
    fp = _fp_vessel(p_design_bar - 1.013, d_shell)
    fbm_shell = 2.25 + 1.82 * fm_shell * fp
    fbm0_shell = 2.25 + 1.82 * 1.0 * 1.0
    tray_area = max(0.07, 0.25 * math.pi * (diam_m ** 2))
    cp0_tray, n_tray_split, _ = _cp0_turton(2.9949, 0.4465, 0.3961, tray_area, 0.07, 12.3)
    fq = 1.0 if n_trays >= 20 else (10.0 ** (0.4771 + 0.08516 * math.log10(n_trays) - 0.3473 * (math.log10(n_trays) ** 2)))
    tray_cp0_2024 = cp0_tray * n_tray_split * n_trays * fq * CEPCI_RATIO
    tray_cbm_2024 = tray_cp0_2024 * 1.8
    tray_cbm0_2024 = tray_cp0_2024 * 1.0
    return _make_item(
        tag, name, section, "Distillation Column",
        basis, eq, "Column shell volume", vol_m3, "m^3",
        n_shells, cp0_shell, fm_shell, fp, fbm_shell, fbm0_shell,
        material_note, p_design_bar, t_design_c,
        extra_cbm_2024=tray_cbm_2024, extra_cbm0_2024=tray_cbm0_2024,
        extra_note=f"Includes {n_trays} SS-316 sieve trays (D = {diam_m:.2f} m, H = {height_m:.1f} m, trays ${tray_cbm_2024/1e6:.2f}M)",
    )


def _pump_item(tag, name, section, mass_kg_h, rho_kg_m3, dp_kpa, t_c, fm=2.3, material_note="SS-316 centrifugal (1+1 spare)"):
    v_m3_s = max(1e-4, (mass_kg_h / max(400.0, rho_kg_m3)) / 3600.0)
    w_kw = max(1.0, (v_m3_s * dp_kpa) / 0.70)
    cp0_each, _, _ = _cp0_turton(3.3892, 0.0536, 0.1538, w_kw, 1.0, 300.0)
    fp = _fp_pump(dp_kpa / 100.0)
    fbm = 1.89 + 1.35 * fm * fp
    fbm0 = 1.89 + 1.35 * 1.0 * 1.0
    basis = f"m_dot = {mass_kg_h:,.0f} kg/h (rho = {rho_kg_m3:.0f} kg/m^3), DeltaP = {dp_kpa:.0f} kPa, eta_p = 0.70"
    eq = f"W_s = V_dot * DeltaP / eta_p = {v_m3_s*3600:.1f} m^3/h * {dp_kpa:.0f} kPa / (3600 * 0.70) = {w_kw:.1f} kW (1 operating + 1 spare)"
    item = _make_item(
        tag, name, section, "Pump",
        basis, eq, "Shaft power", w_kw, "kW",
        2, cp0_each, fm, fp, fbm, fbm0,
        material_note, max(5.0, dp_kpa / 100.0 * 1.5), t_c,
    )
    item["_w_op_kw"] = w_kw
    return item


def size_and_cost_plant(inp, sec_a, sec_b, sec_c, comp_kw, detailed=True):
    """Size and price all 28 PFD equipment items + HDS/ZnO guard bed.
    Returns (items_list, capex_summary_dict)."""
    items = []
    ng_kg = sec_a["ng_kg_h"]
    atr_kg = sec_a["atr_mass_kg_h"]
    fresh_kg = sec_a["fresh_syngas_kg_h"]
    vap_v402_kg = sec_b["vap_kg_h"]
    loop_kg = sec_b["conv_feed_kg_h"]
    crude_kg = sec_b["crude_kg_h"]
    p_syn_bar = inp["p_syn_kpa"] / 100.0
    t_syn_c = inp["t_syn_c"]
    t_atr_c = sec_a["T_atr_c"]
    col = sec_c["col"]
    cw_loads = {}

    # ---------------- SECTION A: Feed Prep & Reforming ----------------
    items.append(_comp_item("C-401", "Natural gas compressor", "A", comp_kw["C-401"], 28.0, 42.0, 25.0, 2.8, "Carbon steel centrifugal"))

    q_e401 = ng_kg * 2.55 * (380.0 - 80.0) / 3600.0
    items.append(_hx_item("E-401", "Feed preheater", "A", q_e401, 200.0, 520.0, 220.0, 80.0, 380.0, 46.0, 420.0, 1.3, "Cr-Mo alloy shell/tube"))

    q_r401_abs = sec_a["q_r401_abs_kw"]
    q_r401_fired = sec_a["q_r401_fired_kw"]
    cp0_r401, n_r401, q_each_r401 = _cp0_turton(3.0680, 0.6597, 0.0194, q_r401_abs, 3000.0, 100000.0)
    fp_r401 = _fp_furnace(40.5)
    fbm_r401 = 2.19 * 1.4 * fp_r401
    fbm0_r401 = 2.19
    cat_r401_usd = 0.045 * (q_r401_abs / 1000.0) * 1e6
    items.append(_make_item(
        "R-401", "Primary reformer", "A", "Vessel / Reactor",
        f"Absorbed duty Q_abs = {q_r401_abs/1000:.1f} MW (fired = {q_r401_fired/1000:.1f} MW at 85% eff.); local S/C = {sec_a['sc_local_r401']:.2f} (38% NG split)",
        f"Turton reformer furnace sized on Q_abs = {q_r401_abs/1000:.1f} MW ({n_r401} radiant box(es) x {q_each_r401/1000:.1f} MW)",
        "Absorbed heat duty", q_r401_abs, "kW",
        n_r401, cp0_r401, 1.4, fp_r401, fbm_r401, fbm0_r401,
        "HK-40 / HP-40 alloy tubes, refractory radiant box", 45.0, 880.0,
        catalyst_2024=cat_r401_usd, extra_note=f"Initial Ni catalyst fill (${cat_r401_usd/1e6:.2f}M) added directly to FCI without OSBL markup",
    ))

    items.append(_comp_item("C-402", "Oxygen compressor", "A", comp_kw["C-402"], 1.01, 39.0, 25.0, 5.8, "SS-316 / bronze-labyrinth (CGA G-4.4 O2-clean)"))

    n_atr_tot = max(100.0, sum(sec_a["n_atr"].values()))
    v_stp_m3_h = n_atr_tot * 22.414
    v_cat_atr = max(10.0, v_stp_m3_h / 5000.0)
    v_ves_atr = v_cat_atr * 2.2
    d_atr = (4.0 * v_ves_atr / (math.pi * 3.5)) ** (1.0 / 3.0)
    h_atr = 3.5 * d_atr
    burner_atr_cbm = 1.6e6 * ((ng_kg / 38000.0) ** 0.6)
    cat_atr_usd = 1.2e6 * ((ng_kg / 38000.0) ** 0.6)
    items.append(_vessel_item(
        "R-402", "Autothermal reformer", "A", v_ves_atr, d_atr, h_atr, 42.0, t_atr_c, 2.2,
        "Cr-Mo shell (API RP 941) with high-alumina refractory + O2 burner",
        f"Syngas = {n_atr_tot:,.0f} kmol/h at {t_atr_c:.0f} degC, 36 bar; GHSV = 5,000 h^-1 (STP)",
        f"V_cat = {v_stp_m3_h:,.0f}/5,000 = {v_cat_atr:.1f} m^3; V_vessel = 2.2*V_cat = {v_ves_atr:.1f} m^3 (D={d_atr:.2f} m, H={h_atr:.1f} m)",
        orientation="vertical", extra_cbm_2024=burner_atr_cbm, extra_cbm0_2024=burner_atr_cbm * 0.6,
        catalyst_2024=cat_atr_usd,
        extra_note=f"Includes refractory/O2 burner (${burner_atr_cbm/1e6:.2f}M); graded Ni catalyst (${cat_atr_usd/1e6:.2f}M) added directly to FCI",
    ))

    q_e402 = max(15000.0, sec_a["q_whb_kw"])
    items.append(_hx_item("E-402", "Waste-heat boiler", "A", q_e402, 320.0, t_atr_c, 300.0, 250.3, 250.3, 45.0, t_atr_c, 2.2, "Cr-Mo alloy fire-tube/bayonet WHB", hx_type="fixed_tube", ft=1.0))

    q_e403 = atr_kg * 2.1 * (300.0 - 40.0) / 3600.0 + max(0.0, sec_a["cond_kg_h"]) * 2260.0 / 3600.0
    cw_loads["E-403"] = q_e403
    items.append(_hx_item("E-403", "Syngas cooler", "A", q_e403, 280.0, 300.0, 40.0, 25.0, 38.0, 40.0, 300.0, 1.8, "SS-304 tubes (wet CO2 condensate)"))

    n_sep_gas = max(100.0, sum(sec_a["n_sep"].values()))
    mw_sep = sec_a["sep_gas_kg_h"] / n_sep_gas
    rho_g_v401 = (3350.0 * mw_sep) / (R_U * 313.15)
    v_g_v401 = (sec_a["sep_gas_kg_h"] / max(5.0, rho_g_v401)) / 3600.0
    u_v401 = 0.08 * math.sqrt(max(1.0, (992.0 - rho_g_v401) / max(1.0, rho_g_v401)))
    d_v401 = max(1.2, math.sqrt(4.0 * v_g_v401 / (math.pi * max(0.2, u_v401))))
    h_v401 = max(3.6, 3.0 * d_v401)
    vol_v401 = 0.25 * math.pi * d_v401 * d_v401 * h_v401
    items.append(_vessel_item(
        "V-401", "Condensate separator", "A", vol_v401, d_v401, h_v401, 38.0, 60.0, 2.0,
        "SS-304 clad vertical KO drum",
        f"Wet syngas = {sec_a['sep_gas_kg_h']:,.0f} kg/h (MW={mw_sep:.1f}) at 40 degC, 33.5 bar; condensate = {sec_a['cond_kg_h']:,.0f} kg/h",
        f"Souders-Brown u_max = {u_v401:.2f} m/s -> D = {d_v401:.2f} m, H = {h_v401:.1f} m, V = {vol_v401:.1f} m^3",
    ))

    # ---------------- SECTION B: Compression & Synthesis Loop ----------------
    items.append(_comp_item("C-403", "Synthesis gas compressor", "B", comp_kw["C-403"], 33.0, p_syn_bar + 3.5, 40.0, 2.8, "Carbon steel high-pressure barrel"))

    q_e404 = fresh_kg * 2.8 * (135.0 - 45.0) / 3600.0
    cw_loads["E-404"] = q_e404
    items.append(_hx_item("E-404", "Compressor aftercooler", "B", q_e404, 280.0, 135.0, 45.0, 25.0, 38.0, p_syn_bar * 1.15, 160.0, 1.3, "Carbon steel high-P shell/tube"))

    t_cold_out = min(220.0, max(170.0, t_syn_c - 20.0))
    dt_cold = max(20.0, t_cold_out - 45.0)
    t_hot_in = max(t_cold_out + 15.0, t_syn_c)
    t_hot_out = max(65.0, t_hot_in - dt_cold / 1.05)
    q_e405 = loop_kg * 2.9 * dt_cold / 3600.0
    items.append(_hx_item("E-405", "Synthesis feed preheater", "B", q_e405, 350.0, t_hot_in, t_hot_out, 45.0, t_cold_out, p_syn_bar * 1.15, max(280.0, t_syn_c + 20.0), 1.8, "Cr-Mo / SS-304 high-P feed/effluent exchanger (API RP 941)"))

    n_loop_tot = max(100.0, sum(sec_b["n_feed_r403"].values()))
    v_stp_loop = n_loop_tot * 22.414
    v_cat_r403 = max(20.0, v_stp_loop / 8000.0)
    v_ves_r403 = v_cat_r403 * 1.60
    n_r403_shells = 2 if v_ves_r403 > 160.0 else 1
    v_r403_each = v_ves_r403 / n_r403_shells
    d_r403 = (4.0 * v_r403_each / (math.pi * 6.0)) ** (1.0 / 3.0)
    h_r403 = 6.0 * d_r403
    cat_r403_usd = v_cat_r403 * 18000.0
    cp0_r403_each, _, _ = _cp0_turton(3.4974, 0.4485, 0.1074, v_r403_each, 0.3, 520.0)
    fp_r403 = _fp_vessel(p_syn_bar * 1.15 - 1.013, d_r403)
    fbm_r403 = 2.25 + 1.82 * 2.2 * fp_r403
    fbm0_r403 = 2.25 + 1.82
    q_rxn_kw = max(10000.0, abs(sec_b["q_rxn_kw"]))
    a_bwr_m2 = (q_rxn_kw * 1000.0) / (400.0 * max(10.0, t_syn_c - 245.0))
    cp0_tubes, n_tb, _ = _cp0_turton(4.3247, -0.3030, 0.1634, a_bwr_m2, 10.0, 1000.0)
    bwr_bundle_cbm = cp0_tubes * n_tb * CEPCI_RATIO * 1.8
    items.append(_make_item(
        "R-403", "Methanol converter", "B", "Vessel / Reactor",
        f"Loop feed = {n_loop_tot:,.0f} kmol/h at {t_syn_c:.0f} degC, {p_syn_bar:.1f} bar; Q_rxn = {q_rxn_kw/1000:.1f} MW; GHSV = 8,000 h^-1",
        f"V_cat = {v_cat_r403:.1f} m^3; {n_r403_shells} BWR shell(s) (D={d_r403:.2f} m, H={h_r403:.1f} m, L/D=6.0) + {a_bwr_m2:,.0f} m^2 BWR tube bundle",
        "Reactor shell volume", v_ves_r403, "m^3",
        n_r403_shells, cp0_r403_each, 2.2, fp_r403, fbm_r403, fbm0_r403,
        "2.25Cr-1Mo shell + SS-316L BWR tubes (API RP 941)", p_syn_bar * 1.15, max(300.0, t_syn_c + 25.0),
        extra_cbm_2024=bwr_bundle_cbm, extra_cbm0_2024=bwr_bundle_cbm * 0.65,
        catalyst_2024=cat_r403_usd,
        extra_note=f"Includes BWR internal tube bundle (${bwr_bundle_cbm/1e6:.2f}M); Cu/ZnO/Al2O3 catalyst (${cat_r403_usd/1e6:.2f}M) added directly to FCI",
    ))

    q_e406 = loop_kg * 2.8 * max(20.0, t_hot_out - 40.0) / 3600.0 + crude_kg * 1120.0 / 3600.0
    cw_loads["E-406"] = q_e406
    items.append(_hx_item("E-406", "Effluent cooler", "B", q_e406, 350.0, t_hot_out, 40.0, 25.0, 38.0, p_syn_bar * 1.15, max(130.0, t_hot_out + 15.0), 1.8, "SS-304 high-P condenser"))

    mw_vap = vap_v402_kg / max(1.0, sum(sec_b["n_vap"].values()))
    rho_g_v402 = max(10.0, (inp["p_syn_kpa"] * mw_vap) / (R_U * 313.15))
    v_g_v402 = (vap_v402_kg / rho_g_v402) / 3600.0
    u_v402 = 0.107 * math.sqrt(max(1.0, (790.0 - rho_g_v402) / rho_g_v402))
    d_v402 = max(1.6, math.sqrt(4.0 * v_g_v402 / (math.pi * max(0.15, u_v402))))
    h_v402 = max(4.8, 3.5 * d_v402)
    vol_v402 = 0.25 * math.pi * d_v402 * d_v402 * h_v402
    items.append(_vessel_item(
        "V-402", "Methanol separator", "B", vol_v402, d_v402, h_v402, p_syn_bar * 1.15, 60.0, 2.0,
        "SS-304 high-pressure vertical flash drum with wire-mesh demister",
        f"HP flash at 40 degC, {p_syn_bar:.1f} bar; crude liquid = {crude_kg:,.0f} kg/h, full vapour = {vap_v402_kg:,.0f} kg/h",
        f"Souders-Brown (demister C_sb=0.107) u_max = {u_v402:.2f} m/s -> D = {d_v402:.2f} m, H = {h_v402:.1f} m, V = {vol_v402:.1f} m^3",
    ))

    items.append(_comp_item("C-404", "Recycle compressor", "B", comp_kw["C-404"], max(10.0, p_syn_bar - 2.0), p_syn_bar + 3.0, 40.0, 3.2, "Carbon steel / SS trim high-P barrel circulator"))

    # ---------------- SECTION C: Purification ----------------
    v_gpm_vlv = (crude_kg / 790.0) * 4.40287
    dp_psi_vlv = max(100.0, (inp["p_syn_kpa"] - 190.0) * 0.145038)
    cv_vlv = 1.35 * v_gpm_vlv * math.sqrt(0.79 / dp_psi_vlv)
    cbm_vlv_2024 = 95000.0 * ((max(10.0, cv_vlv) / 25.0) ** 0.6)
    items.append(_make_item(
        "VLV-401", "Crude methanol let-down valve", "C", "Control Valve",
        f"Crude MeOH = {crude_kg:,.0f} kg/h; DeltaP = {p_syn_bar:.1f} -> 1.9 bar ({dp_psi_vlv:.0f} psi); LALL ESD blowby guard",
        f"Flashing C_v = 1.35 * Q_gpm * sqrt(SG / DeltaP_psi) = {cv_vlv:.1f} (anti-cavitation multi-stage trim)",
        "Flow coefficient C_v", cv_vlv, "gpm/psi^0.5",
        1, cbm_vlv_2024 / (2.5 * CEPCI_RATIO), 1.8, 1.4, 2.5, 1.5,
        "SS-316 body, Stellite multi-stage flashing trim", p_syn_bar * 1.15, 65.0,
    ))

    v_rect_kmol_h = (inp["reflux_ratio"] + 1.0) * (sec_c["refined_kg_h"] / 32.04)
    rho_v_t402 = (145.0 * 32.04) / (R_U * (col["T_top_c"] + 273.15))
    rho_l_t402 = 745.0
    u_flood_t402 = 0.085 * math.sqrt((rho_l_t402 - rho_v_t402) / max(0.5, rho_v_t402))
    v_dot_t402 = (v_rect_kmol_h * 32.04 / max(0.5, rho_v_t402)) / 3600.0
    a_col_t402 = v_dot_t402 / (0.80 * u_flood_t402 * 0.88)
    d_t402_calc = max(2.0, math.sqrt(4.0 * a_col_t402 / math.pi))

    d_t401 = max(1.4, 0.55 * d_t402_calc)
    h_t401 = 20 * 0.6 + 4.0
    items.append(_column_item(
        "T-401", "Topping column", "C", 20, d_t401, h_t401, 3.5, 95.0, 1.0,
        "Carbon steel shell, 20 SS-316 sieve trays",
        f"Crude feed = {crude_kg:,.0f} kg/h; light ends = {sec_c['le_kg_h']:,.0f} kg/h at 160 kPa",
        f"20 trays x 0.6 m + 4 m end-space -> H = {h_t401:.1f} m, D = {d_t401:.2f} m",
    ))

    q_t401 = max(2000.0, sec_c["q_reb_t401_kw"])
    cw_loads["E-407"] = q_t401 * 0.92
    items.append(_hx_item("E-407", "Topping condenser", "C", q_t401 * 0.92, 850.0, 68.0, 45.0, 25.0, 38.0, 3.5, 80.0, 1.3, "Carbon steel / SS-304 condenser"))
    v_v403 = max(2.0, (0.25 * crude_kg / 790.0) * (5.0 / 60.0) * 2.0)
    d_v403 = (4.0 * v_v403 / (math.pi * 3.0)) ** (1.0 / 3.0)
    items.append(_vessel_item(
        "V-403", "Topping reflux drum", "C", v_v403, d_v403, 3.0 * d_v403, 3.5, 65.0, 1.0,
        "Carbon steel horizontal reflux drum",
        "5 min liquid residence time at 50% full (160 kPa)",
        f"V = 2 * V_dot_L * 5 min = {v_v403:.1f} m^3 (D = {d_v403:.2f} m, L = {3*d_v403:.1f} m)",
        orientation="horizontal",
    ))
    items.append(_hx_item("E-408", "Topping reboiler", "C", q_t401, 950.0, 145.0, 145.0, 76.0, 78.0, 5.0, 150.0, 1.3, "Carbon steel vertical thermosyphon reboiler", hx_type="fixed_tube", ft=1.0))
    p403 = _pump_item("P-403", "Topping reflux pump", "C", max(5000.0, 0.25 * crude_kg), 770.0, 300.0, 50.0)
    items.append(p403)

    h_t402 = 60 * 0.6 + 5.0
    items.append(_column_item(
        "T-402", "Refining column", "C", 60, d_t402_calc, h_t402, 3.5, 115.0, 1.0,
        "Carbon steel shell, 60 SS-316 sieve trays",
        f"NRTL 60-stage column at 145 kPa top, R = {inp['reflux_ratio']:.2f}, V_rect = {v_rect_kmol_h:,.0f} kmol/h",
        f"Souders-Brown at 80% flood (12% downcomer) -> D = {d_t402_calc:.2f} m; 60 trays x 0.6 m + 5 m -> H = {h_t402:.1f} m",
    ))

    cw_loads["E-409"] = abs(col["Q_cond_kw"])
    items.append(_hx_item("E-409", "Refining condenser", "C", abs(col["Q_cond_kw"]), 900.0, col["T_top_c"], col["T_top_c"] - 3.0, 25.0, 38.0, 3.5, 85.0, 1.3, "SS-304 tubes (Grade AA product overhead)"))
    l_t402_tot_kg = sec_c["refined_kg_h"] + sec_c["reflux_t402_kg_h"]
    v_v404 = max(4.0, (l_t402_tot_kg / 760.0) * (5.0 / 60.0) * 2.0)
    d_v404 = (4.0 * v_v404 / (math.pi * 3.0)) ** (1.0 / 3.0)
    items.append(_vessel_item(
        "V-404", "Refining reflux drum", "C", v_v404, d_v404, 3.0 * d_v404, 3.5, 80.0, 1.5,
        "SS-304 horizontal reflux drum (Grade AA service)",
        f"Overhead liquid (distillate + reflux) = {l_t402_tot_kg:,.0f} kg/h; 5 min holdup at 50% full",
        f"V = 2 * ({l_t402_tot_kg:,.0f}/760) * (5/60) = {v_v404:.1f} m^3 (D = {d_v404:.2f} m, L = {3*d_v404:.1f} m)",
        orientation="horizontal",
    ))
    items.append(_hx_item("E-410", "Refining reboiler", "C", col["Q_reb_kw"], 1000.0, 145.0, 145.0, col["T_bot_c"], col["T_bot_c"] + 2.0, 5.0, 155.0, 1.3, "Carbon steel vertical thermosyphon reboiler", hx_type="fixed_tube", ft=1.0))

    q_e411 = sec_c["refined_kg_h"] * 2.65 * max(10.0, col["T_top_c"] - 40.0) / 3600.0
    cw_loads["E-411"] = q_e411
    items.append(_hx_item("E-411", "Refined methanol cooler", "C", q_e411, 550.0, col["T_top_c"], 40.0, 25.0, 35.0, 3.5, 85.0, 1.8, "SS-304 product cooler (Grade AA)"))

    p402 = _pump_item("P-402", "Aqueous bottoms pump", "C", max(1000.0, sec_c["aq_bot_kg_h"]), 955.0, 745.0, col["T_bot_c"], fm=1.6, material_note="Carbon steel / SS trim (1+1 spare)")
    p404 = _pump_item("P-404", "Refining reflux pump", "C", max(10000.0, l_t402_tot_kg), 755.0, 350.0, col["T_top_c"], fm=2.3, material_note="SS-316 Grade AA service (1+1 spare)")
    items.append(p402)
    items.append(p404)

    v_hds = max(12.0, (ng_kg / 38000.0) * 28.0)
    d_hds = (4.0 * v_hds / (math.pi * 3.0)) ** (1.0 / 3.0)
    hds_cat = 0.65e6 * (ng_kg / 38000.0)
    items.append(_vessel_item(
        "R-400", "HDS / ZnO sulfur guard beds", "A", v_hds, d_hds, 3.0 * d_hds, 46.0, 380.0, 1.8,
        "Cr-Mo alloy (CoMo HDS + ZnO guard vessels, API RP 941)",
        f"NG feed = {ng_kg:,.0f} kg/h at 380 degC, 40.5 bar; reduces H2S < 0.1 ppmv",
        f"GHSV = 2,000 h^-1 -> V = {v_hds:.1f} m^3 (D = {d_hds:.2f} m, H = {3*d_hds:.1f} m)",
        orientation="vertical", catalyst_2024=hds_cat,
        extra_note=f"Initial CoMo + ZnO bed charge (${hds_cat/1e6:.2f}M) added directly to FCI without OSBL markup",
    ))

    # ---------------- CAPEX ROLL-UP (Turton Grassroots Methodology) ----------------
    sum_cp0_2024 = sum(it["cp0_2024_tot_usd"] for it in items)
    sum_cbm = sum(it["cbm_2024_usd"] for it in items)
    sum_cbm0 = sum(it["cbm0_2024_usd"] for it in items)
    sum_catalyst = sum(it["catalyst_2024_usd"] for it in items)
    contingency_fee = 0.18 * sum_cbm
    c_tm = sum_cbm + contingency_fee
    aux_osbl = 0.50 * sum_cbm0
    c_gr = c_tm + aux_osbl + sum_catalyst
    working_cap = 0.10 * c_gr
    i_rate, n_yr = 0.10, 15
    crf = i_rate * ((1.0 + i_rate) ** n_yr) / (((1.0 + i_rate) ** n_yr) - 1.0)
    capex_ann = crf * c_gr
    fixed_opex_yr = 0.06 * c_gr
    total_cw_kw = sum(cw_loads.values())
    total_pump_kw = p402["_w_op_kw"] + p403["_w_op_kw"] + p404["_w_op_kw"]

    for it in items:
        it.pop("_w_op_kw", None)

    summary = {
        "cepci_base": CEPCI_BASE,
        "cepci_curr": CEPCI_CURR,
        "cepci_year": 2024,
        "n_equipment": len(items),
        "sum_cp0_2024_usd": round(sum_cp0_2024, 0),
        "sum_cbm_2024_usd": round(sum_cbm, 0),
        "sum_cbm0_2024_usd": round(sum_cbm0, 0),
        "sum_catalyst_2024_usd": round(sum_catalyst, 0),
        "contingency_fee_usd": round(contingency_fee, 0),
        "c_tm_usd": round(c_tm, 0),
        "aux_osbl_usd": round(aux_osbl, 0),
        "c_gr_usd": round(c_gr, 0),
        "working_cap_usd": round(working_cap, 0),
        "interest_rate": i_rate,
        "plant_life_yr": n_yr,
        "crf": round(crf, 5),
        "capex_ann_usd_yr": round(capex_ann, 0),
        "fixed_opex_rate": 0.06,
        "fixed_opex_usd_yr": round(fixed_opex_yr, 0),
        "total_cw_kw": round(total_cw_kw, 1),
        "total_pump_kw": round(total_pump_kw, 1),
        "cw_breakdown_kw": {k: round(v, 1) for k, v in cw_loads.items()},
    }
    return (items if detailed else []), summary

#!/usr/bin/env python3
"""
capcost_tea_lib.py — Reusable Deterministic Conceptual Sizing & TEA Library
Part of the process-synthesis-loop skill.

Provides route-blind Turton/CAPCOST (Base CEPCI = 397, Sep 2001) equipment
costing, Fenske-Underwood-Gilliland + Souders-Brown distillation sizing,
polytropic gas compression, fixed OPEX estimation, and exact 20-year DCF
with 7-year MACRS depreciation for Minimum Selling Price (MSP).
"""

import math

CEPCI_TURTON_BASE = 397.0

FM_VESSEL = {
    "CS": 1.0,
    "304L": 2.4,
    "316L": 3.1,
    "Duplex": 3.8,
    "Ti": 9.4,
    "FRP_Brick": 2.2,
    "Hastelloy": 7.1,
}

FM_HX = {
    "CS": 1.0,
    "304L": 2.3,
    "316L": 2.73,
    "Duplex": 3.1,
    "Ti": 4.6,
    "Hastelloy": 3.7,
}

FM_PUMP = {
    "CS": 1.5,
    "316L": 2.3,
    "Ti": 4.5,
    "Hastelloy": 4.8,
}

FM_COMP = {
    "CS": 2.4,
    "316L": 5.8,
}

MACRS_7YR = [0.1429, 0.2449, 0.1749, 0.1249, 0.0893, 0.0892, 0.0893, 0.0446]


def turton_cp0(K1, K2, K3, A, A_min, A_max):
    """Turton purchased equipment cost C_p^0 (2001 USD) with automatic parallel train splitting."""
    if A <= 0.0:
        return 0.0, 0
    n_par = max(1, math.ceil(A / A_max))
    A_unit = max(A / n_par, A_min)
    logA = math.log10(A_unit)
    cp_unit = 10.0 ** (K1 + K2 * logA + K3 * (logA ** 2))
    return n_par * cp_unit, n_par


def fp_vessel(P_bar_abs, D_m):
    """Turton ASME pressure factor F_P for pressure vessels (includes 1.25 vacuum penalty)."""
    P_barg = P_bar_abs - 1.013
    if P_barg < -0.5:
        return 1.25
    if P_barg <= 0.0:
        return 1.0
    num = (P_barg + 1.0) * D_m
    den = 2.0 * (850.0 - 0.6 * (P_barg + 1.0))
    return max(1.0, (num / den + 0.00315) / 0.0063)


def fp_hx(P_bar_abs):
    """Turton pressure factor F_P for shell-and-tube heat exchangers."""
    P_barg = max(0.0, P_bar_abs - 1.013)
    if P_barg <= 5.0:
        return 1.0
    logP = math.log10(P_barg)
    return 10.0 ** (0.03881 - 0.11272 * logP + 0.08183 * (logP ** 2))


def cost_vessel(V_m3, P_bar_abs, mat="CS", orientation="vertical", L_over_D=3.5, cepci=810.0):
    """Returns (C_BM, C_BM0) scaled to target CEPCI in USD."""
    ratio = cepci / CEPCI_TURTON_BASE
    n_par = max(1, math.ceil(V_m3 / 500.0))
    V_u = max(V_m3 / n_par, 0.3)
    D_u = (4.0 * V_u / (math.pi * L_over_D)) ** (1.0 / 3.0)
    if orientation == "vertical":
        K1, K2, K3, B1, B2 = 3.4974, 0.4485, 0.1074, 2.25, 1.82
    else:
        K1, K2, K3, B1, B2 = 3.5565, 0.3776, 0.0905, 1.49, 1.52
    cp0_u, _ = turton_cp0(K1, K2, K3, V_u, 0.3, 520.0)
    fp = fp_vessel(P_bar_abs, D_u)
    fm = FM_VESSEL[mat]
    return (
        n_par * cp0_u * (B1 + B2 * fm * fp) * ratio,
        n_par * cp0_u * (B1 + B2) * ratio,
    )


def cost_hx(Q_kW, dT_lm_K=25.0, U_W_m2K=750.0, P_bar_abs=5.0, mat="CS", cepci=810.0):
    """Shell-and-tube heat exchanger (C_BM, C_BM0) in USD."""
    if Q_kW <= 0.0:
        return 0.0, 0.0
    ratio = cepci / CEPCI_TURTON_BASE
    A_m2 = (Q_kW * 1000.0) / (U_W_m2K * dT_lm_K)
    cp0, _ = turton_cp0(4.3247, -0.3030, 0.1634, A_m2, 10.0, 1000.0)
    fp = fp_hx(P_bar_abs)
    fm = FM_HX[mat]
    B1, B2 = 1.63, 1.66
    return cp0 * (B1 + B2 * fm * fp) * ratio, cp0 * (B1 + B2) * ratio


def cost_compressor(W_kW, mat="CS", cepci=810.0):
    """Centrifugal compressor + electric drive (C_BM, C_BM0) in USD."""
    if W_kW <= 0.0:
        return 0.0, 0.0
    ratio = cepci / CEPCI_TURTON_BASE
    cp0_c, _ = turton_cp0(2.2897, 1.3604, -0.1027, W_kW, 450.0, 3000.0)
    cp0_d, _ = turton_cp0(1.9560, 1.7142, -0.2282, W_kW, 75.0, 2600.0)
    cbm_d = cp0_d * 1.5
    return (cp0_c * FM_COMP[mat] + cbm_d) * ratio, (cp0_c * FM_COMP["CS"] + cbm_d) * ratio


def cost_pump(W_kW, P_bar_abs=5.0, mat="CS", cepci=810.0):
    """Centrifugal pump (C_BM, C_BM0) in USD."""
    if W_kW <= 0.0:
        return 0.0, 0.0
    ratio = cepci / CEPCI_TURTON_BASE
    cp0, _ = turton_cp0(3.3892, 0.0536, 0.1538, W_kW, 1.0, 300.0)
    P_barg = max(0.0, P_bar_abs - 1.013)
    fp = 1.0 if P_barg <= 10.0 else 10.0 ** (
        -0.3935 + 0.3957 * math.log10(P_barg) - 0.00226 * (math.log10(P_barg) ** 2)
    )
    B1, B2 = 1.89, 1.35
    return (
        cp0 * (B1 + B2 * FM_PUMP[mat] * fp) * ratio,
        cp0 * (B1 + B2 * 1.5) * ratio,
    )


def compressor_power_kW(m_kg_hr, MW, T_in_K, P_in_bar, P_out_bar, k=1.38, eta_p=0.75):
    """Multi-stage polytropic gas compression power (kW)."""
    if P_out_bar <= P_in_bar or m_kg_hr <= 0.0:
        return 0.0
    n_kmol_s = (m_kg_hr / MW) / 3600.0
    ratio = P_out_bar / P_in_bar
    n_stages = max(1, math.ceil(math.log(ratio) / math.log(3.2)))
    r_stage = ratio ** (1.0 / n_stages)
    exp = (k - 1.0) / k
    w_stage = (k / (k - 1.0)) * 8.314 * T_in_K * ((r_stage ** exp) - 1.0) / eta_p
    return n_stages * n_kmol_s * w_stage


def size_and_cost_column(
    name,
    D_kmol_hr,
    alpha,
    dHvap_kJ_mol,
    MW_vap,
    T_top_K,
    P_bar_abs,
    mat="CS",
    xD=0.995,
    xB=0.005,
    R_mult=1.25,
    tray_eff=0.70,
    tray_spacing_m=0.60,
    packed=False,
    override_N_actual=None,
    override_R=None,
    cepci=810.0,
):
    """Fenske-Underwood-Gilliland + Souders-Brown column sizing and bare-module costing."""
    ratio = cepci / CEPCI_TURTON_BASE
    if override_N_actual is not None:
        N_actual = override_N_actual
    else:
        N_min = math.log((xD / (1.0 - xD)) * ((1.0 - xB) / xB)) / math.log(max(alpha, 1.05))
        N_actual = math.ceil(max(6.0, 2.0 * N_min) / tray_eff)

    if override_R is not None:
        R = override_R
    else:
        R_min = max(0.3, (1.0 / (alpha - 1.0)) * (xD - alpha * (1.0 - xD)) if alpha > 1.05 else 8.0)
        R = max(0.4, R_mult * min(R_min, 12.0))

    V_kmol_hr = D_kmol_hr * (R + 1.0)
    Q_kW = (V_kmol_hr * dHvap_kJ_mol) / 3.6
    rho_v = (P_bar_abs * MW_vap) / (0.08314 * T_top_K)
    K_sb = 0.11 if packed else 0.085
    v_op = 0.75 * K_sb * math.sqrt(max(1.0, (780.0 - rho_v) / max(rho_v, 0.05)))
    V_m3_s = (V_kmol_hr * MW_vap) / (3600.0 * max(rho_v, 0.05))
    D_col_m = max(0.6, math.sqrt(4.0 * (V_m3_s / max(v_op, 0.1)) / math.pi))

    n_par = max(1, math.ceil((D_col_m / 5.2) ** 2))
    D_u = D_col_m / math.sqrt(n_par)
    H_col_m = (N_actual * (0.45 if packed else tray_spacing_m)) + 4.5
    V_shell = math.pi * (D_u ** 2) / 4.0 * H_col_m

    cbm_shell, cbm0_shell = cost_vessel(V_shell * n_par, P_bar_abs, mat=mat, orientation="vertical", L_over_D=H_col_m / D_u, cepci=cepci)
    A_tray = math.pi * (D_u ** 2) / 4.0
    if packed:
        pack_vol = A_tray * (N_actual * 0.45) * n_par
        fm_int = 1.0 if mat == "CS" else (2.2 if mat == "316L" else 4.0)
        cbm_int = pack_vol * 2200.0 * fm_int * ratio
        cbm0_int = pack_vol * 2200.0 * ratio
    else:
        cp0_tray, _ = turton_cp0(2.9949, 0.4465, 0.3961, A_tray, 0.07, 12.3)
        F_q = 1.0 if N_actual >= 20 else 10.0 ** (0.4771 + 0.08516 * math.log10(N_actual) - 0.3473 * (math.log10(N_actual) ** 2))
        fm_tray = 1.0 if mat == "CS" else (1.8 if mat == "316L" else 4.2)
        cbm_int = n_par * N_actual * cp0_tray * fm_tray * F_q * ratio
        cbm0_int = n_par * N_actual * cp0_tray * F_q * ratio

    cbm_reb, cbm0_reb = cost_hx(Q_kW, dT_lm_K=25.0, U_W_m2K=900.0, P_bar_abs=max(P_bar_abs, 5.0), mat=mat, cepci=cepci)
    cbm_cond, cbm0_cond = cost_hx(Q_kW, dT_lm_K=20.0, U_W_m2K=800.0, P_bar_abs=P_bar_abs, mat=mat, cepci=cepci)
    return {
        "name": name,
        "N_actual": N_actual,
        "R": round(R, 2),
        "n_par": n_par,
        "D_u_m": round(D_u, 2),
        "H_m": round(H_col_m, 1),
        "Q_reb_MW": round(Q_kW / 1000.0, 2),
        "Q_cond_MW": round(Q_kW / 1000.0, 2),
        "C_BM": cbm_shell + cbm_int + cbm_reb + cbm_cond,
        "C_BM0": cbm0_shell + cbm0_int + cbm0_reb + cbm0_cond,
    }


def grassroots_fci(sum_cbm, sum_cbm0, pid_completeness=1.85, loc_mult=1.0):
    """Turton grassroots FCI (1.18*C_BM + 0.50*C_BM0) with uniform P&ID completeness & location factors."""
    return (1.18 * sum_cbm + 0.50 * sum_cbm0) * pid_completeness * loc_mult


def fixed_opex_from_fci(fci_usd, n_equip_steps, operator_salary=85000.0):
    """Turton fixed OPEX: labor + 4% maintenance + 2% tax/ins + 60% plant overhead."""
    n_ol_shift = (6.29 + 0.23 * n_equip_steps) ** 0.5
    operators = math.ceil(4.5 * n_ol_shift)
    labor = operators * operator_salary
    maint = 0.04 * fci_usd
    tax_ins = 0.02 * fci_usd
    overhead = 0.60 * (labor + maint)
    return labor + maint + tax_ins + overhead


def solve_msp(
    fci_usd,
    annual_var_opex_usd,
    annual_fixed_opex_usd,
    annual_coproduct_credit_usd,
    product_t_yr,
    wacc=0.10,
    tax_rate=0.21,
    project_life_yr=20,
    wc_frac=0.15,
):
    """Exact 20-year DCF solver (2-yr construction 40/60, 7-yr MACRS) returning MSP (USD/t product)."""
    wc = wc_frac * fci_usd
    pv_cap = (0.40 * fci_usd) * (1.0 + wacc) + (0.60 * fci_usd + wc)
    pv_wc_rec = wc / ((1.0 + wacc) ** project_life_yr)
    pv_dep_shield = sum(
        (fci_usd * dep * tax_rate) / ((1.0 + wacc) ** (yr + 1))
        for yr, dep in enumerate(MACRS_7YR)
    )
    annuity = sum(1.0 / ((1.0 + wacc) ** yr) for yr in range(1, project_life_yr + 1))
    req_ebitda = (pv_cap - pv_wc_rec - pv_dep_shield) / ((1.0 - tax_rate) * annuity)
    req_rev = req_ebitda + annual_var_opex_usd + annual_fixed_opex_usd - annual_coproduct_credit_usd
    return {
        "msp_usd_per_t": req_rev / product_t_yr,
        "capital_charge_usd_per_t": req_ebitda / product_t_yr,
        "var_opex_usd_per_t": annual_var_opex_usd / product_t_yr,
        "fixed_opex_usd_per_t": annual_fixed_opex_usd / product_t_yr,
        "coproduct_credit_usd_per_t": annual_coproduct_credit_usd / product_t_yr,
    }

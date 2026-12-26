/**
 * Methanol Synthesis Quest — Agent 2
 * Rigorous Equipment Sizing & Turton Module Costing Engine
 *
 * Self-contained, zero-dependency ES Module / Node.js-runnable engine.
 * Every sizing and costing function returns { result, trace } where `trace`
 * is an array of structured equation steps ready for Tab 4 (Sizing & Economics).
 *
 * Sweeping any Fixed (Specified) input variable regenerates live Tab 4
 * outputs, hydraulic checks, module costs, economics, and equation traces.
 *
 * Primary references:
 *   - Turton et al., Analysis, Synthesis, and Design of Chemical Processes, 5th ed. (Appendix A)
 *   - Towler & Sinnott, Chemical Engineering Design, 3rd ed.
 *   - Seider, Seader, Lewin, Widagdo, Product and Process Design Principles, 4th ed.
 *   - Perry's Chemical Engineers' Handbook, 9th ed.
 *   - ASME Boiler & Pressure Vessel Code, Section VIII, Division 1 (UG-27)
 *   - Fair, J. R. (1961), Petro/Chem Engineer, 33(10), 45-52
 *   - Ergun, S. (1952), Chemical Engineering Progress, 48(2), 89-94
 *   - GPSA Engineering Data Book, 14th ed.
 */

// ---------------------------------------------------------------------------
// 1. CONSTANTS & TURTON APPENDIX A COEFFICIENTS (2001 USD Base, CEPCI = 397)
// ---------------------------------------------------------------------------

export const CONSTANTS = {
  G: 9.80665,                // m/s^2
  R_GAS: 8.314462618,        // J/(mol·K)
  CEPCI_2001: 397.0,         // Turton 4th ed. Appendix A base
  CEPCI_2017: 567.5,         // Turton 5th ed. Appendix A reference
  CEPCI_CURRENT: 800.0,      // 2024-2026 USD escalation target
  HOURS_PER_YEAR: 8400,      // 350 stream days/yr
  DAYS_PER_YEAR: 350,
  PLANT_TPD: 5000,
  PLANT_TPH: 5000 / 24,      // 208.333 t/hr
  PLANT_TPY: 5000 * 350,     // 1,750,000 tpy
};

/**
 * Turton et al. Appendix A (Tables A.1, A.2, A.4, A.6) coefficients
 * Base year: 2001 (CEPCI = 397). Pressure P in barg.
 */
export const TURTON_COEFFS = {
  vessel_vertical: {
    label: 'Process Vessel (Vertical / Column Shell)',
    K1: 3.4974, K2: 0.4485, K3: 0.1074,
    A_min: 0.3, A_max: 520.0, A_unit: 'm3',
    B1: 2.25, B2: 1.82,
    C1: 0, C2: 0, C3: 0, // Uses ASME-derived vessel F_P equation
    F_M: { CS: 1.0, SS304: 3.1, SS316: 3.1, LOW_ALLOY: 2.1, CLAD_SS: 2.2 },
  },
  tray_sieve: {
    label: 'Distillation Sieve Trays',
    K1: 2.9949, K2: 0.4465, K3: 0.3961,
    A_min: 0.07, A_max: 12.3, A_unit: 'm2',
    B1: 0, B2: 1.0, // C_BM = C_p0 * N * F_q * F_BM (tray table A.18/A.19)
    C1: 0, C2: 0, C3: 0,
    F_BM_direct: { CS: 1.0, SS304: 1.8, SS316: 1.8 },
  },
  tray_valve: {
    label: 'Distillation Valve Trays',
    K1: 3.3322, K2: 0.4838, K3: 0.3434,
    A_min: 0.70, A_max: 10.5, A_unit: 'm2',
    B1: 0, B2: 1.0,
    C1: 0, C2: 0, C3: 0,
    F_BM_direct: { CS: 1.0, SS304: 1.8, SS316: 1.8 },
  },
  hx_floating_head: {
    label: 'Heat Exchanger (Floating Head)',
    K1: 4.8306, K2: -0.8509, K3: 0.3187,
    A_min: 10.0, A_max: 1000.0, A_unit: 'm2',
    B1: 1.63, B2: 1.66,
    C1: 0.03881, C2: -0.11272, C3: 0.08183, // P > 5 barg
    F_M: { CS_CS: 1.0, CS_SS: 1.8, SS_SS: 2.7, CS_TI: 4.6 },
  },
  hx_fixed_tube: {
    label: 'Heat Exchanger (Fixed Tube Sheet)',
    K1: 4.3247, K2: -0.3030, K3: 0.1634,
    A_min: 10.0, A_max: 1000.0, A_unit: 'm2',
    B1: 1.63, B2: 1.66,
    C1: 0.03881, C2: -0.11272, C3: 0.08183,
    F_M: { CS_CS: 1.0, CS_SS: 1.8, SS_SS: 2.7 },
  },
  hx_kettle_reboiler: {
    label: 'Kettle Reboiler',
    K1: 4.4646, K2: -0.5277, K3: 0.3955,
    A_min: 10.0, A_max: 100.0, A_unit: 'm2',
    B1: 1.63, B2: 1.66,
    C1: 0.03881, C2: -0.11272, C3: 0.08183,
    F_M: { CS_CS: 1.0, CS_SS: 1.8, SS_SS: 2.7 },
  },
  compressor_centrifugal: {
    label: 'Centrifugal Compressor (Drive excl./incl.)',
    K1: 2.2897, K2: 1.3604, K3: -0.1027,
    A_min: 450.0, A_max: 3000.0, A_unit: 'kW',
    B1: 0, B2: 1.0, // Direct bare module factor F_BM from Table A.4 / Fig A.19
    C1: 0, C2: 0, C3: 0,
    F_BM_direct: { CS: 2.8, SS304: 5.8, SS316: 5.8, NI_ALLOY: 11.6 },
  },
  pump_centrifugal: {
    label: 'Centrifugal Pump',
    K1: 3.3892, K2: 0.0536, K3: 0.1538,
    A_min: 1.0, A_max: 300.0, A_unit: 'kW',
    B1: 1.89, B2: 1.35,
    C1: -0.3935, C2: 0.3957, C3: -0.00226, // P > 10 barg
    F_M: { CS: 1.0, SS304: 2.3, SS316: 2.3, CAST_IRON: 1.0 },
  },
  reactor_multitubular: {
    label: 'Multitubular BWR Converter (HP Vessel Basis)',
    K1: 3.4974, K2: 0.4485, K3: 0.1074,
    A_min: 0.3, A_max: 520.0, A_unit: 'm3',
    B1: 2.25, B2: 1.82,
    C1: 0, C2: 0, C3: 0,
    F_M: { CS: 1.0, LOW_ALLOY: 2.1, SS316: 3.1, CLAD_SS: 2.2 },
    tubular_multiplier: 1.65, // Internal boiler tubes + tubesheets + headers factor
  },
};

// ---------------------------------------------------------------------------
// 2. TRACE HELPER
// ---------------------------------------------------------------------------

function makeStep(eq_id, label, formula_latex, inputs, substituted, value, units, status, citation) {
  return {
    eq_id,
    label,
    formula_latex,
    inputs,
    substituted,
    value: typeof value === 'number' ? Number(value.toPrecision(6)) : value,
    units,
    status,
    citation,
  };
}

function round(val, digits = 3) {
  const f = 10 ** digits;
  return Math.round(val * f) / f;
}

/**
 * ASME Section VIII Div. 1 UG-27 cylindrical shell wall thickness (m).
 * t = P * R / (S * E - 0.6 * P) + CA
 */
function calcAsmeThickness(P_design_bar, D_inner_m, S_allow_MPa = 138, E_weld = 0.85, CA_m = 0.003) {
  const P_MPa = P_design_bar * 0.1;
  const R_m = D_inner_m / 2;
  const t_calc_m = (P_MPa * R_m) / (S_allow_MPa * E_weld - 0.6 * P_MPa);
  const t_total_m = Math.max(t_calc_m + CA_m, 0.0063); // 6.3 mm minimum fabrication thickness
  return { t_calc_m, t_total_m, P_MPa, R_m };
}

/**
 * Turton Appendix A Eq. A.4 pressure factor for vertical/horizontal vessels.
 * P in barg, D in m.
 */
function calcTurtonVesselFp(P_barg, D_m, CA_m = 0.00315, E_weld = 0.90, S_allow_bar = 944) {
  const num = ((P_barg + 1) * D_m) / (2 * (850 - 0.6 * (P_barg + 1))) + CA_m;
  const F_P = Math.max(1.0, num / 0.0063);
  return P_barg <= 3.7 && D_m <= 1.0 ? 1.0 : F_P;
}


function assertSpecFinite(spec) {
  if (!spec || typeof spec !== 'object') throw new RangeError('spec must be an object');
  for (const [k, v] of Object.entries(spec)) {
    if (typeof v === 'number' && !Number.isFinite(v)) throw new RangeError(`non-finite numeric input: ${k}`);
  }
}
export const CANONICAL_TAGS_31 = ["C-401", "C-402", "C-403", "C-404", "E-401", "E-402", "E-403A", "E-403B", "E-404", "E-405", "E-407", "E-408", "E-409", "E-410", "E-411", "MX-401", "MX-402", "P-401", "P-402", "P-403", "R-401", "R-402", "R-403", "SP-401", "T-401", "T-402", "V-401", "V-402", "V-403", "V-404", "VLV-401"];
export function scaleExtrapolationWarning(equipType, sizeValue) {
  const c = TURTON_COEFFS[equipType]; if (!c) return false;
  return sizeValue > c.A_max;
}

// ---------------------------------------------------------------------------
// 3. DISTILLATION COLUMN SIZING (Fair 1961, O'Connell, ASME Sec. VIII)
// ---------------------------------------------------------------------------

export function sizeDistillationColumn(spec) {
  assertSpecFinite(spec);
  const trace = [];
  const {
    tag = 'T-402',
    service = 'Methanol Refining Column',
    N_theoretical = 42,
    feed_mu_cP = 0.35,
    alpha_avg = 2.4,
    tray_spacing_m = 0.60,
    weir_height_m = 0.050,
    top_space_m = 1.2,
    bottom_space_m = 1.8,
    tray_type = 'sieve',
    vapor_flow_kg_s = 128.0,
    liquid_flow_kg_s = 74.0,
    rho_v = 1.85,           // kg/m^3
    rho_l = 740.0,          // kg/m^3
    sigma_mN_m = 18.0,      // surface tension mN/m
    flooding_frac = 0.82,   // 80-85% of u_f
    downcomer_area_frac = 0.12,
    hole_area_frac = 0.10,  // A_h / A_a
    P_op_bar = 1.5,
    T_op_C = 72.0,
    margin_factor = 1.10,   // Design margin (+10% standard)
    S_allow_MPa = 138.0,
    E_weld = 0.85,
    CA_m = 0.003,
    material = 'CS',
    Q_cond_MW = 165.0,
    Q_reb_MW = 172.0,
    LMTD_cond_C = 22.0,
    LMTD_reb_C = 28.0,
    U_cond_W_m2K = 850.0,
    U_reb_W_m2K = 1000.0,
  } = spec;

  // 3.1 O'Connell (1946) Overall Tray Efficiency
  const x_oc = alpha_avg * feed_mu_cP;
  const E_o = Math.min(0.90, Math.max(0.35, 0.503 * Math.pow(x_oc, -0.226)));
  trace.push(makeStep(
    `${tag}-EQ-01`,
    'O\'Connell Overall Tray Efficiency',
    'E_o = 0.503 \\cdot (\\alpha_{avg} \\mu_L)^{-0.226}',
    { alpha_avg, feed_mu_cP },
    `0.503 * (${alpha_avg} * ${feed_mu_cP})^-0.226`,
    E_o,
    'fraction',
    E_o >= 0.40 && E_o <= 0.85 ? 'OK' : 'WARN',
    'O\'Connell (1946); Seider-Seader-Lewin Ch. 11; Towler & Sinnott Ch. 17'
  ));

  // 3.2 Actual Trays & Tangent-to-Tangent Height
  const N_actual = Math.ceil(N_theoretical / E_o);
  const H_t2t_m = (N_actual - 1) * tray_spacing_m + top_space_m + bottom_space_m;
  trace.push(makeStep(
    `${tag}-EQ-02`,
    'Actual Tray Count',
    'N_{actual} = \\lceil N_{theo} / E_o \\rceil',
    { N_theoretical, E_o: round(E_o, 4) },
    `ceil(${N_theoretical} / ${round(E_o, 4)})`,
    N_actual,
    'trays',
    'OK',
    'Towler & Sinnott Ch. 17'
  ));
  trace.push(makeStep(
    `${tag}-EQ-03`,
    'Column Tangent-to-Tangent Height',
    'H = (N_{actual}-1)S + H_{top} + H_{bot}',
    { N_actual, tray_spacing_m, top_space_m, bottom_space_m },
    `(${N_actual}-1)*${tray_spacing_m} + ${top_space_m} + ${bottom_space_m}`,
    H_t2t_m,
    'm',
    H_t2t_m / 6.0 <= 30 ? 'OK' : 'WARN',
    'Towler & Sinnott Ch. 17'
  ));

  // 3.3 Fair's (1961) Flooding Correlation
  const F_LV = (liquid_flow_kg_s / vapor_flow_kg_s) * Math.sqrt(rho_v / rho_l);
  // Smooth curve fit to Fair's (1961) C_sb chart at tray spacing S (m)
  const logF = Math.log10(Math.max(0.01, Math.min(1.0, F_LV)));
  const C_sb_base = (0.0105 + 0.08127 * tray_spacing_m) *
    (1 - 0.19 * Math.max(0, logF + 1.0) - 0.16 * Math.pow(Math.max(0, logF + 1.0), 2));
  const F_sigma = Math.pow(sigma_mN_m / 20.0, 0.2);
  const C_sb = Math.max(0.015, C_sb_base * F_sigma);
  const u_flood_m_s = C_sb * Math.sqrt((rho_l - rho_v) / rho_v);
  const u_design_m_s = flooding_frac * u_flood_m_s;

  trace.push(makeStep(
    `${tag}-EQ-04`,
    'Fair Liquid-Vapor Flow Parameter',
    'F_{LV} = \\frac{L}{V}\\sqrt{\\frac{\\rho_v}{\\rho_l}}',
    { L_kg_s: liquid_flow_kg_s, V_kg_s: vapor_flow_kg_s, rho_v, rho_l },
    `(${liquid_flow_kg_s}/${vapor_flow_kg_s}) * sqrt(${rho_v}/${rho_l})`,
    F_LV,
    'dimensionless',
    'OK',
    'Fair (1961); Perry\'s 9th ed. Sec. 14'
  ));

  trace.push(makeStep(
    `${tag}-EQ-05`,
    'Souders-Brown Flooding Velocity (Surface Tension Corrected)',
    'u_f = C_{sb} \\left(\\frac{\\sigma}{20}\\right)^{0.2} \\sqrt{\\frac{\\rho_l - \\rho_v}{\\rho_v}}',
    { C_sb_base: round(C_sb_base, 5), sigma_mN_m, F_sigma: round(F_sigma, 4), rho_l, rho_v },
    `${round(C_sb, 5)} * sqrt((${rho_l}-${rho_v})/${rho_v})`,
    u_flood_m_s,
    'm/s',
    'OK',
    'Fair (1961); Towler & Sinnott Eq. 17.57'
  ));

  // 3.4 Column Diameter at Hydraulic Pinch Tray
  const Q_v_m3_s = (vapor_flow_kg_s * margin_factor) / rho_v;
  const A_net_m2 = Q_v_m3_s / u_design_m_s;
  const A_total_m2 = A_net_m2 / (1 - downcomer_area_frac);
  const D_c_m = Math.sqrt((4 * A_total_m2) / Math.PI);
  const A_active_m2 = A_total_m2 * (1 - 2 * downcomer_area_frac);
  const A_dc_m2 = A_total_m2 * downcomer_area_frac;
  const actual_flood_pct = 100 * (Q_v_m3_s / (A_net_m2 * u_flood_m_s));

  trace.push(makeStep(
    `${tag}-EQ-06`,
    'Column Diameter at Hydraulic Pinch Tray',
    'D_c = \\sqrt{\\frac{4 Q_v}{\\pi u_{design}(1 - A_d/A_t)}}',
    { Q_v_m3_s: round(Q_v_m3_s, 3), u_design_m_s: round(u_design_m_s, 3), downcomer_area_frac, margin_factor },
    `sqrt(4 * ${round(Q_v_m3_s, 3)} / (pi * ${round(u_design_m_s, 3)} * ${1 - downcomer_area_frac}))`,
    D_c_m,
    'm',
    D_c_m <= 12.0 ? 'OK' : 'WARN_SPLIT_TRAIN',
    'Towler & Sinnott Ch. 17; Perry\'s 9th ed. Sec. 14'
  ));

  // 3.5 Downcomer Backup Check: h_dc <= 0.5 * (S + h_w)
  const Q_l_m3_s = (liquid_flow_kg_s * margin_factor) / rho_l;
  const weir_len_m = 0.77 * D_c_m;
  const h_ow_m = 0.750 * Math.pow((liquid_flow_kg_s * margin_factor) / (rho_l * weir_len_m), 2 / 3);
  const u_h_m_s = Q_v_m3_s / (A_active_m2 * hole_area_frac);
  const C_o = 0.85; // orifice discharge coefficient
  const h_d_m = 0.051 * Math.pow(u_h_m_s / C_o, 2) * (rho_v / rho_l);
  const h_r_m = (12.5e-3) / rho_l; // residual loss (m liquid)
  const h_t_m = h_d_m + (weir_height_m + h_ow_m) + h_r_m;
  const h_dc_allow_m = 0.5 * (tray_spacing_m + weir_height_m);
  const h_ap_m = 0.75 * weir_height_m;
  const h_dc_headloss_m = 0.166 * Math.pow(Q_l_m3_s / (weir_len_m * h_ap_m), 2);
  const h_dc_m = weir_height_m + h_ow_m + h_t_m + h_dc_headloss_m;
  const dc_backup_ok = h_dc_m <= h_dc_allow_m;

  trace.push(makeStep(
    `${tag}-EQ-07`,
    'Downcomer Backup Check',
    'h_{dc} = h_w + h_{ow} + h_t + h_{dc,loss} \\le 0.5(S + h_w)',
    { h_w: weir_height_m, h_ow: round(h_ow_m, 4), h_t: round(h_t_m, 4), h_dc_loss: round(h_dc_headloss_m, 4), h_dc_allow: round(h_dc_allow_m, 4) },
    `${round(h_dc_m, 4)} <= ${round(h_dc_allow_m, 4)}`,
    h_dc_m,
    'm',
    dc_backup_ok ? 'PASS' : 'FAIL',
    'Towler & Sinnott Eq. 17.75-17.81'
  ));

  // 3.6 Weeping Check (minimum vapor velocity through holes)
  const h_clear_mm = (weir_height_m + h_ow_m) * 1000;
  const K2_weep = 30.8; // chart value for h_w + h_ow ~ 60-80 mm
  const u_h_min_m_s = (K2_weep - 0.90 * (25.4 - 5.0)) / Math.sqrt(rho_v); // 5 mm hole default
  const weeping_ratio = u_h_m_s / u_h_min_m_s;
  const weeping_ok = weeping_ratio >= 1.0;

  trace.push(makeStep(
    `${tag}-EQ-08`,
    'Weeping Check (Minimum Hole Vapor Velocity)',
    'u_{h,min} = \\frac{K_2 - 0.90(25.4 - d_h)}{\\sqrt{\\rho_v}}',
    { u_h_actual_m_s: round(u_h_m_s, 3), u_h_min_m_s: round(u_h_min_m_s, 3), h_clear_mm: round(h_clear_mm, 1) },
    `${round(u_h_m_s, 3)} / ${round(u_h_min_m_s, 3)} = ${round(weeping_ratio, 2)}`,
    weeping_ratio,
    'u_h / u_h,min',
    weeping_ok ? 'PASS' : 'FAIL',
    'Towler & Sinnott Eq. 17.73 (Eduljee 1959)'
  ));

  // 3.7 ASME Sec. VIII Div. 1 Shell Wall Thickness
  const P_design_bar = Math.max(P_op_bar * 1.15, P_op_bar + 1.7);
  const { t_total_m } = calcAsmeThickness(P_design_bar, D_c_m, S_allow_MPa, E_weld, CA_m);
  const shell_vol_m3 = A_total_m2 * H_t2t_m;

  trace.push(makeStep(
    `${tag}-EQ-09`,
    'ASME Sec. VIII Div. 1 Shell Thickness',
    't = \\frac{P R}{S E - 0.6 P} + CA',
    { P_design_bar: round(P_design_bar, 2), R_m: round(D_c_m / 2, 3), S_allow_MPa, E_weld, CA_m },
    `(${round(P_design_bar * 0.1, 3)} * ${round(D_c_m / 2, 3)}) / (${S_allow_MPa}*${E_weld} - 0.6*${round(P_design_bar * 0.1, 3)}) + ${CA_m}`,
    t_total_m * 1000,
    'mm',
    'OK',
    'ASME BPVC Section VIII, Div. 1, UG-27'
  ));

  // 3.8 Separate Costing: Shell + Trays + Condenser + Reboiler
  const maxVesselVol = TURTON_COEFFS.vessel_vertical.A_max;
  const shellVolCapped = Math.min(shell_vol_m3, maxVesselVol);
  const shellScale = shell_vol_m3 > maxVesselVol ? Math.pow(shell_vol_m3 / maxVesselVol, 0.65) : 1.0;
  const shellCostRaw = computeTurtonCost({
    tag: `${tag}-SHELL`,
    equip_type: 'vessel_vertical',
    size_value: shellVolCapped,
    P_barg: Math.max(0, P_design_bar - 1.013),
    D_m: D_c_m,
    material,
  });
  const shellCost = {
    result: {
      ...shellCostRaw.result,
      C_BM_current_USD: Math.round(shellCostRaw.result.C_BM_current_USD * shellScale),
      C_BM0_current_USD: Math.round(shellCostRaw.result.C_BM0_current_USD * shellScale),
    },
    trace: shellCostRaw.trace,
  };

  const trayArea = Math.PI * (D_c_m ** 2) / 4;
  const trayEquipType = tray_type === 'valve' ? 'tray_valve' : 'tray_sieve';
  const trayCostSingle = computeTurtonCost({
    tag: `${tag}-TRAYS`,
    equip_type: trayEquipType,
    size_value: Math.min(trayArea, TURTON_COEFFS[trayEquipType].A_max),
    P_barg: 0,
    material,
  });
  const trayScale = trayArea > TURTON_COEFFS[trayEquipType].A_max
    ? Math.pow(trayArea / TURTON_COEFFS[trayEquipType].A_max, 0.85)
    : 1.0;
  const F_q = N_actual >= 20 ? 1.0 : Math.pow(10, 0.4771 + 0.08516 * Math.log10(N_actual) - 0.3473 * Math.pow(Math.log10(N_actual), 2));
  const tray_C_BM_USD = trayCostSingle.result.C_BM_current_USD * N_actual * F_q * trayScale;

  const condHX = sizeHeatExchanger({
    tag: `${tag}-COND`,
    service: `${tag} Overhead Condenser`,
    Q_MW: Q_cond_MW,
    LMTD_C: LMTD_cond_C,
    F_T: 0.90,
    U_W_m2K: U_cond_W_m2K,
    P_design_bar: Math.max(3.5, P_design_bar),
    equip_type: 'hx_floating_head',
    material: 'CS_CS',
  });

  const rebHX = sizeHeatExchanger({
    tag: `${tag}-REB`,
    service: `${tag} Kettle Reboiler`,
    Q_MW: Q_reb_MW,
    LMTD_C: LMTD_reb_C,
    F_T: 1.0,
    U_W_m2K: U_reb_W_m2K,
    P_design_bar: Math.max(6.0, P_design_bar),
    equip_type: 'hx_kettle_reboiler',
    material: 'CS_CS',
  });

  const total_C_BM_USD = shellCost.result.C_BM_current_USD + tray_C_BM_USD + condHX.result.C_BM_current_USD + rebHX.result.C_BM_current_USD;

  trace.push(...shellCost.trace, ...condHX.trace.slice(-1), ...rebHX.trace.slice(-1));
  trace.push(makeStep(
    `${tag}-EQ-10`,
    'Total Column Module Cost (Shell + Trays + Cond + Reb)',
    'C_{BM,col} = C_{BM,shell} + N_{act} F_q C_{BM,tray} + C_{BM,cond} + C_{BM,reb}',
    {
      C_BM_shell_M: round(shellCost.result.C_BM_current_USD / 1e6, 3),
      C_BM_trays_M: round(tray_C_BM_USD / 1e6, 3),
      C_BM_cond_M: round(condHX.result.C_BM_current_USD / 1e6, 3),
      C_BM_reb_M: round(rebHX.result.C_BM_current_USD / 1e6, 3),
    },
    `${round(shellCost.result.C_BM_current_USD / 1e6, 3)} + ${round(tray_C_BM_USD / 1e6, 3)} + ${round(condHX.result.C_BM_current_USD / 1e6, 3)} + ${round(rebHX.result.C_BM_current_USD / 1e6, 3)}`,
    total_C_BM_USD / 1e6,
    'M USD (2025-2026)',
    'OK',
    'Turton et al. 5th ed. Appendix A'
  ));

  return {
    result: {
      tag,
      service,
      E_o: round(E_o, 4),
      N_theoretical,
      N_actual,
      H_t2t_m: round(H_t2t_m, 2),
      D_c_m: round(D_c_m, 3),
      A_total_m2: round(A_total_m2, 2),
      shell_vol_m3: round(shell_vol_m3, 1),
      u_flood_m_s: round(u_flood_m_s, 3),
      u_design_m_s: round(u_design_m_s, 3),
      actual_flood_pct: round(actual_flood_pct, 1),
      h_dc_m: round(h_dc_m, 4),
      h_dc_allow_m: round(h_dc_allow_m, 4),
      dc_backup_status: dc_backup_ok ? 'PASS' : 'FAIL',
      weeping_ratio: round(weeping_ratio, 2),
      weeping_status: weeping_ok ? 'PASS' : 'FAIL',
      t_shell_mm: round(t_total_m * 1000, 1),
      cond_area_m2: condHX.result.A_m2,
      reb_area_m2: rebHX.result.A_m2,
      C_BM_shell_USD: Math.round(shellCost.result.C_BM_current_USD),
      C_BM_trays_USD: Math.round(tray_C_BM_USD),
      C_BM_cond_USD: Math.round(condHX.result.C_BM_current_USD),
      C_BM_reb_USD: Math.round(rebHX.result.C_BM_current_USD),
      C_BM_current_USD: Math.round(total_C_BM_USD),
    },
    trace,
  };
}

// ---------------------------------------------------------------------------
// 4. MULTITUBULAR BOILING-WATER METHANOL CONVERTER (R-403)
// ---------------------------------------------------------------------------

export function sizeMethanolConverter(spec) {
  assertSpecFinite(spec);
  const trace = [];
  const {
    tag = 'R-403',
    service = 'Multitubular BWR Methanol Converter',
    production_tpd = 5000,
    GHSV_h = 8500,              // 1/hr (std gas basis)
    syngas_vol_Nm3_per_t = 2250,
    tube_ID_m = 0.042,          // 42 mm ID (typical MegaMethanol BWR)
    tube_length_m = 7.0,
    void_frac = 0.40,
    d_p_m = 0.0054,             // 5.4 mm catalyst pellet
    rho_bulk_kg_m3 = 1150,
    mu_gas_Pa_s = 2.1e-5,
    rho_gas_kg_m3 = 22.5,       // ~65 bar, 250 C
    mass_flow_kg_s = 175.0,     // total syngas + recycle
    P_op_bar = 65.0,
    T_op_C = 250.0,
    hotspot_limit_C = 285.0,
    delta_T_hotspot_C = 24.0,   // radial heat-removal limit check
    catalyst_life_yr = 4.0,
    catalyst_price_USD_kg = 22.0,
    n_trains = 2,
    margin_factor = 1.10,
    S_allow_MPa = 152.0,        // low-alloy Cr-Mo steel
    E_weld = 0.90,
    CA_m = 0.003,
    material = 'LOW_ALLOY',
  } = spec;

  // 4.1 Catalyst Volume from GHSV
  const prod_tph = production_tpd / 24;
  const Q_std_Nm3_h = prod_tph * syngas_vol_Nm3_per_t * margin_factor;
  const V_cat_total_m3 = Q_std_Nm3_h / GHSV_h;
  const cat_mass_total_kg = V_cat_total_m3 * rho_bulk_kg_m3;

  trace.push(makeStep(
    `${tag}-EQ-01`,
    'Total Catalyst Volume from GHSV',
    'V_{cat} = \\frac{Q_{std}}{GHSV}',
    { Q_std_Nm3_h: round(Q_std_Nm3_h, 0), GHSV_h, margin_factor },
    `${round(Q_std_Nm3_h, 0)} / ${GHSV_h}`,
    V_cat_total_m3,
    'm3',
    'OK',
    'Lurgi MegaMethanol basis; Perry\'s 9th ed. Sec. 23'
  ));

  // 4.2 Tube Count & Parallel Trains
  const V_tube_m3 = (Math.PI / 4) * (tube_ID_m ** 2) * tube_length_m;
  const N_tubes_total = Math.ceil(V_cat_total_m3 / V_tube_m3);
  const N_tubes_per_train = Math.ceil(N_tubes_total / n_trains);
  const pitch_m = tube_ID_m * 1.32;
  const D_shell_m = Math.sqrt((N_tubes_per_train * pitch_m * pitch_m * Math.sqrt(3) / 2) / (Math.PI / 4)) * 1.08;

  trace.push(makeStep(
    `${tag}-EQ-02`,
    'Tube Count & Shell Diameter (per train)',
    'N_t = \\lceil V_{cat} / (\\frac{\\pi}{4} d_i^2 L) \\rceil',
    { V_cat_total_m3: round(V_cat_total_m3, 2), tube_ID_m, tube_length_m, n_trains },
    `ceil(${round(V_cat_total_m3, 2)} / ${round(V_tube_m3, 5)}) = ${N_tubes_total} (${N_tubes_per_train}/train)`,
    N_tubes_per_train,
    'tubes/train',
    D_shell_m <= 6.5 ? 'OK' : 'WARN_ADD_TRAIN',
    'Towler & Sinnott Ch. 15 / 19'
  ));

  // 4.3 Ergun Equation Pressure Drop (1952)
  const A_flow_total_m2 = N_tubes_total * (Math.PI / 4) * (tube_ID_m ** 2);
  const u_superficial_m_s = (mass_flow_kg_s * margin_factor) / (rho_gas_kg_m3 * A_flow_total_m2);
  const term1 = 150 * ((1 - void_frac) ** 2 / (void_frac ** 3)) * (mu_gas_Pa_s * u_superficial_m_s) / (d_p_m ** 2);
  const term2 = 1.75 * ((1 - void_frac) / (void_frac ** 3)) * (rho_gas_kg_m3 * u_superficial_m_s ** 2) / d_p_m;
  const dP_bar = ((term1 + term2) * tube_length_m) / 1e5;

  trace.push(makeStep(
    `${tag}-EQ-03`,
    'Ergun Packed-Bed Pressure Drop',
    '\\frac{\\Delta P}{L} = 150\\frac{(1-\\varepsilon)^2}{\\varepsilon^3}\\frac{\\mu u}{d_p^2} + 1.75\\frac{1-\\varepsilon}{\\varepsilon^3}\\frac{\\rho u^2}{d_p}',
    { u_s: round(u_superficial_m_s, 3), void_frac, d_p_m, L_m: tube_length_m, rho_gas_kg_m3 },
    `(${round(term1, 1)} + ${round(term2, 1)}) * ${tube_length_m} / 1e5`,
    dP_bar,
    'bar',
    dP_bar <= 4.5 ? 'PASS' : 'WARN_HIGH_DP',
    'Ergun (1952), Chem. Eng. Prog. 48(2), 89-94'
  ));

  // 4.4 Radial Hotspot Check
  const T_peak_C = T_op_C + delta_T_hotspot_C;
  trace.push(makeStep(
    `${tag}-EQ-04`,
    'Peak Catalyst Bed Hotspot Check',
    'T_{peak} = T_{coolant/op} + \\Delta T_{radial} \\le T_{limit}',
    { T_op_C, delta_T_hotspot_C, hotspot_limit_C },
    `${T_op_C} + ${delta_T_hotspot_C} <= ${hotspot_limit_C}`,
    T_peak_C,
    'deg C',
    T_peak_C <= hotspot_limit_C ? 'PASS' : 'FAIL',
    'Lurgi Cu/ZnO/Al2O3 catalyst thermal sintering limit (~285-300 C)'
  ));

  // 4.5 HP Shell Thickness (50-80 bar)
  const P_design_bar = P_op_bar * 1.15;
  const { t_total_m } = calcAsmeThickness(P_design_bar, D_shell_m, S_allow_MPa, E_weld, CA_m);
  const V_shell_m3 = (Math.PI / 4) * (D_shell_m ** 2) * (tube_length_m + 2.5);

  trace.push(makeStep(
    `${tag}-EQ-05`,
    'HP Converter Shell Wall Thickness',
    't = \\frac{P R}{S E - 0.6 P} + CA',
    { P_design_bar: round(P_design_bar, 2), D_shell_m: round(D_shell_m, 3), S_allow_MPa, E_weld },
    `(${round(P_design_bar * 0.1, 2)} * ${round(D_shell_m / 2, 3)}) / (${S_allow_MPa}*${E_weld} - 0.6*${round(P_design_bar * 0.1, 2)}) + ${CA_m}`,
    t_total_m * 1000,
    'mm',
    'OK',
    'ASME BPVC Section VIII, Div. 1, UG-27'
  ));

  // 4.6 Costing: Shell + Tubular Internals + Catalyst Charge
  const vesselCost = computeTurtonCost({
    tag: `${tag}-SHELL`,
    equip_type: 'reactor_multitubular',
    size_value: Math.min(V_shell_m3, 520),
    P_barg: P_design_bar - 1.013,
    D_m: D_shell_m,
    material,
  });
  const C_BM_vessels_USD = vesselCost.result.C_BM_current_USD * n_trains * TURTON_COEFFS.reactor_multitubular.tubular_multiplier;
  const cat_charge_USD = cat_mass_total_kg * catalyst_price_USD_kg;
  const cat_amortized_USD_yr = cat_charge_USD / catalyst_life_yr;

  trace.push(...vesselCost.trace);
  trace.push(makeStep(
    `${tag}-EQ-06`,
    'Initial Cu/ZnO/Al2O3 Catalyst Charge & OPEX Amortization',
    'C_{cat,yr} = \\frac{m_{cat} \\cdot p_{cat}}{t_{life}}',
    { m_cat_t: round(cat_mass_total_kg / 1000, 1), catalyst_price_USD_kg, catalyst_life_yr },
    `(${round(cat_mass_total_kg, 0)} * ${catalyst_price_USD_kg}) / ${catalyst_life_yr}`,
    cat_amortized_USD_yr / 1e6,
    'M USD/yr',
    'OK',
    'Industrial Cu/ZnO/Al2O3 catalyst replacement basis (3-5 yr)'
  ));

  return {
    result: {
      tag,
      service,
      n_trains,
      V_cat_total_m3: round(V_cat_total_m3, 1),
      cat_mass_t: round(cat_mass_total_kg / 1000, 1),
      N_tubes_total,
      N_tubes_per_train,
      tube_ID_mm: round(tube_ID_m * 1000, 1),
      tube_length_m,
      D_shell_m: round(D_shell_m, 2),
      u_superficial_m_s: round(u_superficial_m_s, 3),
      dP_bar: round(dP_bar, 2),
      T_peak_C: round(T_peak_C, 1),
      t_shell_mm: round(t_total_m * 1000, 1),
      C_BM_current_USD: Math.round(C_BM_vessels_USD),
      initial_catalyst_USD: Math.round(cat_charge_USD),
      catalyst_amortized_USD_yr: Math.round(cat_amortized_USD_yr),
    },
    trace,
  };
}

// ---------------------------------------------------------------------------
// 5. HEAT EXCHANGERS (E-401..E-404, FEHE)
// ---------------------------------------------------------------------------

export function sizeHeatExchanger(spec) {
  assertSpecFinite(spec);
  const trace = [];
  const {
    tag = 'E-401',
    service = 'Feed-Effluent Heat Exchanger (FEHE)',
    Q_MW = 85.0,
    LMTD_C = 42.0,
    F_T = 0.88,
    U_W_m2K = 450.0,
    P_design_bar = 70.0,
    equip_type = 'hx_floating_head',
    material = 'CS_SS',
    margin_factor = 1.10,
  } = spec;

  const Q_W = Q_MW * 1e6 * margin_factor;
  const A_m2 = Q_W / (U_W_m2K * LMTD_C * F_T);
  const A_max = TURTON_COEFFS[equip_type].A_max;
  const n_shells = Math.max(1, Math.ceil(A_m2 / A_max));
  const A_per_shell_m2 = A_m2 / n_shells;

  trace.push(makeStep(
    `${tag}-EQ-01`,
    'Heat Transfer Area (Corrected LMTD)',
    'A = \\frac{Q}{U \\cdot \\Delta T_{lm} \\cdot F_T}',
    { Q_MW: round(Q_MW * margin_factor, 2),
      A_m2_total: round(A_m2, 1),
      scale_extrapolation_warning: A_m2 > A_max, U_W_m2K, LMTD_C, F_T, n_shells },
    `(${round(Q_MW * margin_factor, 2)}e6) / (${U_W_m2K} * ${LMTD_C} * ${F_T})`,
    A_m2,
    'm2',
    'OK',
    'Towler & Sinnott Ch. 19; Perry\'s 9th ed. Sec. 11'
  ));

  const shellCost = computeTurtonCost({
    tag,
    equip_type,
    size_value: Math.max(10, A_per_shell_m2),
    P_barg: Math.max(0, P_design_bar - 1.013),
    material,
  });
  const total_C_BM_USD = shellCost.result.C_BM_current_USD * n_shells;

  trace.push(...shellCost.trace);

  return {
    result: {
      tag,
      service,
      Q_MW: round(Q_MW * margin_factor, 2),
      A_m2_total: round(A_m2, 1),
      scale_extrapolation_warning: A_m2 > A_max,
      LMTD_C,
      F_T,
      U_W_m2K,
      A_m2: round(A_m2, 1),
      n_shells,
      A_per_shell_m2: round(A_per_shell_m2, 1),
      C_BM_current_USD: Math.round(total_C_BM_USD),
    },
    trace,
  };
}

// ---------------------------------------------------------------------------
// 6. COMPRESSORS (C-401..C-404) & PUMPS (P-401..P-403)
// ---------------------------------------------------------------------------

export function sizeCompressor(spec) {
  assertSpecFinite(spec);
  const trace = [];
  const {
    tag = 'C-401',
    service = 'Syngas Make-Up Compressor',
    m_dot_kg_s = 48.0,
    MW_g_mol = 11.2,
    T_in_C = 40.0,
    P_in_bar = 25.0,
    P_out_bar = 68.0,
    k_gamma = 1.38,
    Z_avg = 1.02,
    eta_poly = 0.78,
    eta_driver = 0.96,
    margin_factor = 1.10,
    material = 'CS',
  } = spec;

  const T_in_K = T_in_C + 273.15;
  const n_exp = (k_gamma - 1) / (k_gamma * eta_poly); // polytropic (n-1)/n
  const pr = P_out_bar / P_in_bar;
  const R_spec = (CONSTANTS.R_GAS / (MW_g_mol * 1e-3)); // J/(kg·K)
  const W_poly_J_kg = (Z_avg * R_spec * T_in_K / n_exp) * (Math.pow(pr, n_exp) - 1);
  const W_gas_kW = (m_dot_kg_s * margin_factor * W_poly_J_kg) / 1000;
  const W_shaft_kW = W_gas_kW / eta_driver;
  const T_out_C = T_in_K * Math.pow(pr, n_exp) - 273.15;

  trace.push(makeStep(
    `${tag}-EQ-01`,
    'Polytropic Compression Shaft Power',
    'W_s = \\frac{\\dot{m} Z R_s T_{in}}{\\eta_d \\left(\\frac{n-1}{n}\\right)}\\left[\\left(\\frac{P_2}{P_1}\\right)^{\\frac{n-1}{n}} - 1\\right]',
    { m_dot_kg_s, pr: round(pr, 2), T_in_K: round(T_in_K, 1), eta_poly, eta_driver, margin_factor },
    `(${round(m_dot_kg_s * margin_factor, 2)} * ${round(W_poly_J_kg / 1000, 1)} kJ/kg) / ${eta_driver}`,
    W_shaft_kW,
    'kW',
    T_out_C <= 185 ? 'PASS' : 'WARN_INTERCOOL',
    'GPSA 14th ed. Sec. 13; Towler & Sinnott Ch. 20'
  ));

  const n_units = Math.max(1, Math.ceil(W_shaft_kW / TURTON_COEFFS.compressor_centrifugal.A_max));
  const unit_kW = W_shaft_kW / n_units;
  const compCost = computeTurtonCost({
    tag,
    equip_type: 'compressor_centrifugal',
    size_value: Math.max(450, Math.min(unit_kW, 3000)),
    P_barg: P_out_bar - 1.013,
    material,
  });
  // Six-tenths scale-up if unit power > Turton 3,000 kW chart ceiling
  const scale_factor = unit_kW > 3000 ? Math.pow(unit_kW / 3000, 0.72) : 1.0;
  const total_C_BM_USD = compCost.result.C_BM_current_USD * n_units * scale_factor;

  trace.push(...compCost.trace);

  return {
    result: {
      tag,
      service,
      pressure_ratio: round(pr, 2),
      T_out_C: round(T_out_C, 1),
      W_gas_kW: round(W_gas_kW, 1),
      W_shaft_kW: round(W_shaft_kW, 1),
      n_units,
      C_BM_current_USD: Math.round(total_C_BM_USD),
    },
    trace,
  };
}

export function sizePump(spec) {
  assertSpecFinite(spec);
  const trace = [];
  const {
    tag = 'P-401',
    service = 'Crude Methanol Transfer Pump',
    m_dot_kg_s = 65.0,
    rho_kg_m3 = 790.0,
    dP_bar = 6.5,
    eta_pump = 0.75,
    eta_driver = 0.94,
    margin_factor = 1.10,
    material = 'CS',
  } = spec;

  const Q_m3_s = (m_dot_kg_s * margin_factor) / rho_kg_m3;
  const W_hyd_kW = (Q_m3_s * dP_bar * 1e5) / 1000;
  const W_shaft_kW = W_hyd_kW / (eta_pump * eta_driver);

  trace.push(makeStep(
    `${tag}-EQ-01`,
    'Pump Hydraulic & Shaft Power',
    'W_s = \\frac{Q \\cdot \\Delta P}{\\eta_p \\cdot \\eta_d}',
    { Q_m3_s: round(Q_m3_s, 4), dP_bar, eta_pump, eta_driver, margin_factor },
    `(${round(Q_m3_s, 4)} * ${dP_bar}e5) / (${eta_pump} * ${eta_driver} * 1000)`,
    W_shaft_kW,
    'kW',
    'OK',
    'Perry\'s 9th ed. Sec. 10; Turton et al. 5th ed.'
  ));

  const pumpCost = computeTurtonCost({
    tag,
    equip_type: 'pump_centrifugal',
    size_value: Math.max(1.0, Math.min(W_shaft_kW, 300)),
    P_barg: dP_bar,
    material,
  });

  trace.push(...pumpCost.trace);

  return {
    result: {
      tag,
      service,
      Q_m3_h: round(Q_m3_s * 3600, 1),
      dP_bar,
      W_hyd_kW: round(W_hyd_kW, 1),
      W_shaft_kW: round(W_shaft_kW, 1),
      C_BM_current_USD: Math.round(pumpCost.result.C_BM_current_USD),
    },
    trace,
  };
}

// ---------------------------------------------------------------------------
// 7. FLASH SEPARATORS (V-401, V-402)
// ---------------------------------------------------------------------------

export function sizeFlashSeparator(spec) {
  assertSpecFinite(spec);
  const trace = [];
  const {
    tag = 'V-401',
    service = 'HP Methanol Knock-Out Separator',
    V_flow_kg_s = 115.0,
    L_flow_kg_s = 60.0,
    rho_v = 28.0,
    rho_l = 760.0,
    K_sb = 0.095,               // GPSA mist eliminator Souders-Brown constant (m/s)
    res_time_min = 6.0,         // 5-10 min liquid holdup
    L_over_D_min = 2.5,
    P_op_bar = 62.0,
    margin_factor = 1.10,
    S_allow_MPa = 138.0,
    E_weld = 0.85,
    CA_m = 0.003,
    material = 'CS',
  } = spec;

  const u_max_m_s = K_sb * Math.sqrt((rho_l - rho_v) / rho_v);
  const Q_v_m3_s = (V_flow_kg_s * margin_factor) / rho_v;
  const A_cs_vap_m2 = Q_v_m3_s / u_max_m_s;
  const D_vap_m = Math.sqrt((4 * A_cs_vap_m2) / Math.PI);

  const Q_l_m3_s = (L_flow_kg_s * margin_factor) / rho_l;
  const V_holdup_m3 = Q_l_m3_s * (res_time_min * 60);
  // Enforce GPSA L/D <= 4.5 when liquid holdup governs vessel volume
  const D_liq_m = Math.pow((4 * (V_holdup_m3 + 1.8 * A_cs_vap_m2)) / (Math.PI * 4.5), 1 / 3);
  const D_v_m = Math.max(D_vap_m, D_liq_m);
  const A_cs_m2 = (Math.PI * D_v_m * D_v_m) / 4;
  const H_liq_m = V_holdup_m3 / A_cs_m2;
  const H_total_m = Math.max(D_v_m * L_over_D_min, H_liq_m + 1.8);
  const V_vessel_m3 = A_cs_m2 * H_total_m;

  const P_design_bar = P_op_bar * 1.15;
  const { t_total_m } = calcAsmeThickness(P_design_bar, D_v_m, S_allow_MPa, E_weld, CA_m);

  trace.push(makeStep(
    `${tag}-EQ-01`,
    'Souders-Brown Vapor Disengagement Diameter',
    'u_{max} = K_{sb}\\sqrt{\\frac{\\rho_l - \\rho_v}{\\rho_v}}, \\quad D = \\sqrt{\\frac{4 Q_v}{\\pi u_{max}}}',
    { K_sb, rho_l, rho_v, Q_v_m3_s: round(Q_v_m3_s, 3), margin_factor },
    `u_max = ${round(u_max_m_s, 3)} m/s -> D = ${round(D_v_m, 3)} m`,
    D_v_m,
    'm',
    'OK',
    'GPSA 14th ed. Sec. 7; Towler & Sinnott Ch. 16'
  ));

  trace.push(makeStep(
    `${tag}-EQ-02`,
    'Liquid Holdup Volume & Vessel Height',
    'V_{holdup} = Q_l \\cdot t_{res}, \\quad H = \\max(2.5 D, H_{liq} + 1.8)',
    { res_time_min, V_holdup_m3: round(V_holdup_m3, 2), H_liq_m: round(H_liq_m, 2), H_total_m: round(H_total_m, 2) },
    `V_total = ${round(A_cs_m2, 2)} * ${round(H_total_m, 2)}`,
    V_vessel_m3,
    'm3',
    'OK',
    'GPSA 14th ed. Sec. 7 (5-10 min residence time)'
  ));

  trace.push(makeStep(
    `${tag}-EQ-03`,
    'ASME Sec. VIII Div. 1 Separator Wall Thickness',
    't = \\frac{P R}{S E - 0.6 P} + CA',
    { P_design_bar: round(P_design_bar, 2), D_v_m: round(D_v_m, 3), S_allow_MPa, E_weld },
    `${round(t_total_m * 1000, 1)} mm`,
    t_total_m * 1000,
    'mm',
    'OK',
    'ASME BPVC Section VIII, Div. 1, UG-27'
  ));

  const vesselCost = computeTurtonCost({
    tag,
    equip_type: 'vessel_vertical',
    size_value: Math.min(V_vessel_m3, 520),
    P_barg: Math.max(0, P_design_bar - 1.013),
    D_m: D_v_m,
    material,
  });

  trace.push(...vesselCost.trace);

  return {
    result: {
      tag,
      service,
      D_m: round(D_v_m, 3),
      H_m: round(H_total_m, 2),
      u_max_m_s: round(u_max_m_s, 3),
      V_holdup_m3: round(V_holdup_m3, 1),
      V_vessel_m3: round(V_vessel_m3, 1),
      t_shell_mm: round(t_total_m * 1000, 1),
      C_BM_current_USD: Math.round(vesselCost.result.C_BM_current_USD),
    },
    trace,
  };
}

// ---------------------------------------------------------------------------
// 8. TURTON MODULE COSTING (CAPCOST Appendix A)
// ---------------------------------------------------------------------------

export function computeTurtonCost(spec) {
  const trace = [];
  const {
    tag = 'UNIT',
    equip_type = 'vessel_vertical',
    size_value = 100,
    P_barg = 0,
    D_m = 2.5,
    material = 'CS',
    cepci_target = CONSTANTS.CEPCI_CURRENT,
  } = spec;

  const c = TURTON_COEFFS[equip_type];
  const A = Math.max(c.A_min, size_value);
  const logA = Math.log10(A);
  const logCp0 = c.K1 + c.K2 * logA + c.K3 * (logA ** 2);
  const C_p0_2001 = Math.pow(10, logCp0);

  let F_P = 1.0;
  if (equip_type === 'vessel_vertical' || equip_type === 'reactor_multitubular') {
    F_P = calcTurtonVesselFp(P_barg, D_m);
  } else if (c.C1 !== 0 && P_barg > 5) {
    const logP = Math.log10(P_barg);
    F_P = Math.max(1.0, Math.pow(10, c.C1 + c.C2 * logP + c.C3 * (logP ** 2)));
  }

  let F_BM = 1.0;
  let F_BM0 = 1.0;
  if (c.F_BM_direct) {
    F_BM = c.F_BM_direct[material] ?? c.F_BM_direct.CS;
    F_BM0 = c.F_BM_direct.CS;
  } else {
    const F_M = c.F_M[material] ?? Object.values(c.F_M)[0];
    F_BM = c.B1 + c.B2 * F_M * F_P;
    F_BM0 = c.B1 + c.B2 * 1.0 * 1.0;
  }

  const C_BM_2001 = C_p0_2001 * F_BM;
  const C_BM0_2001 = C_p0_2001 * F_BM0;
  const cepci_ratio = cepci_target / CONSTANTS.CEPCI_2001;
  const C_BM_current_USD = C_BM_2001 * cepci_ratio;
  const C_BM0_current_USD = C_BM0_2001 * cepci_ratio;

  trace.push(makeStep(
    `${tag}-COST-01`,
    `Turton Bare Module Cost (${c.label})`,
    'C_{BM} = C_p^0 (B_1 + B_2 F_M F_P) \\cdot \\frac{CEPCI_{curr}}{CEPCI_{2001}}',
    { A: round(A, 2), C_p0_2001: round(C_p0_2001, 0), F_P: round(F_P, 2), F_BM: round(F_BM, 2), cepci_target },
    `${round(C_p0_2001, 0)} * ${round(F_BM, 2)} * (${cepci_target}/397)`,
    C_BM_current_USD,
    'USD (2025-2026)',
    'OK',
    'Turton et al. 5th ed. Appendix A (Eq. A.1, A.4, A.5)'
  ));

  return {
    result: {
      tag,
      equip_type,
      A_basis: round(A, 2),
      scale_extrapolation_warning: A > TURTON_COEFFS[equip_type].A_max,
      C_p0_2001_USD: Math.round(C_p0_2001),
      F_P: round(F_P, 3),
      F_BM: round(F_BM, 3),
      C_BM_current_USD: Math.round(C_BM_current_USD),
      C_BM0_current_USD: Math.round(C_BM0_current_USD),
    },
    trace,
  };
}

// ---------------------------------------------------------------------------
// 9. PLANT-LEVEL ECONOMICS (Turton C_TM, C_GR, COM_d, NPV, IRR, Payback, TAC)
// ---------------------------------------------------------------------------

function calcIRR(cashFlows, guess = 0.12) {
  if (!Array.isArray(cashFlows) || cashFlows.length < 2 || cashFlows.some((v) => typeof v !== 'number' || !Number.isFinite(v)))
    throw new RangeError('calcIRR: cash flows must be finite numbers');
  const npvAt = (r) => cashFlows.reduce((s, cf, t) => s + cf / Math.pow(1 + r, t), 0);
  const dnpvAt = (r) => cashFlows.reduce((s, cf, t) => (t > 0 ? s - (t * cf) / Math.pow(1 + r, t + 1) : s), 0);
  let r = Number.isFinite(guess) && guess > -0.99 ? guess : 0.12;
  for (let iter = 0; iter < 100; iter++) {
    const d = dnpvAt(r);
    if (!Number.isFinite(d) || d === 0) break;
    let step = npvAt(r) / d;
    step = Math.max(-0.5, Math.min(0.5, step)); // damped Newton step
    const next = Math.max(-0.9999, r - step);
    if (Math.abs(next - r) < 1e-9) return next;
    r = next;
  }
  // Bisection fallback on a bracket with a sign change.
  let lo = -0.99, hi = 10.0, flo = npvAt(lo), fhi = npvAt(hi);
  if (Number.isFinite(flo) && Number.isFinite(fhi) && flo * fhi < 0) {
    for (let iter = 0; iter < 200; iter++) {
      const mid = (lo + hi) / 2, fm = npvAt(mid);
      if (Math.abs(fm) < 1e-12 || (hi - lo) < 1e-10) return mid;
      if (flo * fm < 0) { hi = mid; fhi = fm; } else { lo = mid; flo = fm; }
    }
    return (lo + hi) / 2;
  }
  return r;
}

export function evaluatePlantEconomics(spec) {
  const trace = [];
  const {
    scenario_id = 'BASELINE',
    plant_tpd = 5000,
    methanol_netback_USD_t = 361.0,
    ng_price_USD_MMBtu = 3.53,
    sec_MMBtu_t = 29.5,
    total_capex_override_USD = null,
    heat_integration_capex_USD = 0,
    heat_integration_sec_cut_MMBtu_t = 0,
    loop_C_BM_sum_USD = 115e6,
    loop_C_BM0_sum_USD = 78e6,
    c_ol_USD_yr = 4.5e6,
    c_ut_non_ng_USD_yr = 18.0e6,
    c_wt_USD_yr = 2.5e6,
    catalyst_amort_USD_yr = 1.6e6,
    wacc = 0.10,
    life_yr = 20,
    tax_rate = 0.21,
  } = spec;

  const tpy = plant_tpd * CONSTANTS.DAYS_PER_YEAR;
  const eff_sec = sec_MMBtu_t - heat_integration_sec_cut_MMBtu_t;

  // Turton C_TM & C_GR for modeled synthesis/purification loop
  const C_TM_loop = 1.18 * loop_C_BM_sum_USD;
  const C_GR_loop = C_TM_loop + 0.50 * loop_C_BM0_sum_USD;

  // Total Grass-Roots Plant CAPEX (includes syngas front-end + OSBL utilities)
  const FCI_USD = (total_capex_override_USD !== null ? total_capex_override_USD : 1.30e9) + heat_integration_capex_USD;

  // Revenue & Feedstock / Utility Costs
  const revenue_USD_yr = tpy * methanol_netback_USD_t;
  const C_NG_USD_yr = tpy * eff_sec * ng_price_USD_MMBtu;
  const C_RM_USD_yr = C_NG_USD_yr + catalyst_amort_USD_yr;
  const C_UT_USD_yr = c_ut_non_ng_USD_yr;

  // Turton Eq. 8.2: COM_d = 0.180*FCI + 2.73*C_OL + 1.23*(C_UT + C_WT + C_RM)
  const COM_d_USD_yr = 0.180 * FCI_USD + 2.73 * c_ol_USD_yr + 1.23 * (C_UT_USD_yr + c_wt_USD_yr + C_RM_USD_yr);

  // Cash-basis Gross Margin & Simple Payback (excluding depreciation inside EBITDA)
  const direct_OPEX_USD_yr = C_RM_USD_yr + C_UT_USD_yr + c_wt_USD_yr + 2.73 * c_ol_USD_yr;
  const gross_margin_USD_yr = revenue_USD_yr - C_RM_USD_yr;
  const EBITDA_USD_yr = revenue_USD_yr - direct_OPEX_USD_yr;
  const simple_payback_yr = FCI_USD / Math.max(1, EBITDA_USD_yr);

  // CRF & TAC
  const CRF = (wacc * Math.pow(1 + wacc, life_yr)) / (Math.pow(1 + wacc, life_yr) - 1);
  const TAC_USD_yr = FCI_USD * CRF + direct_OPEX_USD_yr;

  // NPV & IRR (20 yr straight-line depreciation)
  const depr = FCI_USD / life_yr;
  const after_tax_CF = (EBITDA_USD_yr - depr) * (1 - tax_rate) + depr;
  const cashFlows = [-FCI_USD, ...Array(life_yr).fill(after_tax_CF)];
  let NPV_USD = -FCI_USD;
  for (let t = 1; t <= life_yr; t++) {
    NPV_USD += after_tax_CF / Math.pow(1 + wacc, t);
  }
  const IRR_pct = calcIRR(cashFlows) * 100;

  trace.push(makeStep(
    `${scenario_id}-ECON-01`,
    'Turton Total Module & Grass-Roots Cost (Synthesis/Purification Loop)',
    'C_{TM} = 1.18\\sum C_{BM}, \\quad C_{GR} = C_{TM} + 0.50\\sum C_{BM}^0',
    { loop_C_BM_M: round(loop_C_BM_sum_USD / 1e6, 2), loop_C_BM0_M: round(loop_C_BM0_sum_USD / 1e6, 2) },
    `C_TM = $${round(C_TM_loop / 1e6, 2)}M, C_GR = $${round(C_GR_loop / 1e6, 2)}M`,
    C_GR_loop / 1e6,
    'M USD',
    'OK',
    'Turton et al. 5th ed. Eq. 7.11-7.12'
  ));
  trace.push(makeStep(
    `${scenario_id}-ECON-02`,
    'Cost of Manufacturing (excl. depreciation)',
    'COM_d = 0.180 FCI + 2.73 C_{OL} + 1.23(C_{UT} + C_{WT} + C_{RM})',
    { FCI_B: round(FCI_USD / 1e9, 3), C_OL_M: round(c_ol_USD_yr / 1e6, 2), C_RM_M: round(C_RM_USD_yr / 1e6, 2), C_UT_M: round(C_UT_USD_yr / 1e6, 2) },
    `0.180*${round(FCI_USD / 1e6, 1)} + 2.73*${round(c_ol_USD_yr / 1e6, 1)} + 1.23*${round((C_UT_USD_yr + c_wt_USD_yr + C_RM_USD_yr) / 1e6, 1)}`,
    COM_d_USD_yr / 1e6,
    'M USD/yr',
    'OK',
    'Turton et al. 5th ed. Eq. 8.2'
  ));
  trace.push(makeStep(
    `${scenario_id}-ECON-03`,
    'Total Annualized Cost (TAC)',
    'TAC = CAPEX \\cdot CRF(10\\%, 20\\text{ yr}) + OPEX_{dir}',
    { FCI_M: round(FCI_USD / 1e6, 1), CRF: round(CRF, 5), direct_OPEX_M: round(direct_OPEX_USD_yr / 1e6, 1) },
    `${round(FCI_USD / 1e6, 1)} * ${round(CRF, 5)} + ${round(direct_OPEX_USD_yr / 1e6, 1)}`,
    TAC_USD_yr / 1e6,
    'M USD/yr',
    'OK',
    'Towler & Sinnott Ch. 9; Seider-Seader-Lewin Ch. 16'
  ));

  return {
    result: {
      scenario_id,
      plant_tpd,
      tpy,
      eff_sec_MMBtu_t: round(eff_sec, 3),
      ng_price_USD_MMBtu,
      loop_C_TM_M: round(C_TM_loop / 1e6, 2),
      loop_C_GR_M: round(C_GR_loop / 1e6, 2),
      FCI_B: round(FCI_USD / 1e9, 3),
      FCI_USD_per_tpy: round(FCI_USD / tpy, 1),
      revenue_M_yr: round(revenue_USD_yr / 1e6, 2),
      C_NG_M_yr: round(C_NG_USD_yr / 1e6, 2),
      C_NG_USD_t: round(eff_sec * ng_price_USD_MMBtu, 2),
      COM_d_M_yr: round(COM_d_USD_yr / 1e6, 2),
      gross_margin_M_yr: round(gross_margin_USD_yr / 1e6, 2),
      EBITDA_M_yr: round(EBITDA_USD_yr / 1e6, 2),
      simple_payback_yr: round(simple_payback_yr, 2),
      CRF: round(CRF, 5),
      TAC_M_yr: round(TAC_USD_yr / 1e6, 2),
      NPV_10pct_M: round(NPV_USD / 1e6, 1),
      IRR_pct: round(IRR_pct, 2),
    },
    trace,
  };
}

// ---------------------------------------------------------------------------
// 10. CANONICAL 5,000 TPD BASELINE EQUIPMENT SUITE & VALIDATION
// ---------------------------------------------------------------------------

export function buildBaselineSuite(margin_factor = 1.10) {
  const R403 = sizeMethanolConverter({ tag: 'R-403', margin_factor, delta_T_hotspot_C: 12, mass_flow_kg_s: 160 });
  const T401 = sizeDistillationColumn({
    tag: 'T-401',
    service: 'Light Ends / Topping Column',
    N_theoretical: 24,
    feed_mu_cP: 0.30,
    alpha_avg: 3.1,
    vapor_flow_kg_s: 32.0,
    liquid_flow_kg_s: 68.0,
    rho_v: 2.1,
    rho_l: 760.0,
    P_op_bar: 1.8,
    Q_cond_MW: 42.0,
    Q_reb_MW: 48.0,
    margin_factor,
  });
  const T402 = sizeDistillationColumn({
    tag: 'T-402',
    service: 'Methanol Refining Column (99.88 wt%, R=1.35)',
    N_theoretical: 42,
    feed_mu_cP: 0.35,
    alpha_avg: 2.4,
    vapor_flow_kg_s: 128.0,
    liquid_flow_kg_s: 74.0,
    rho_v: 1.85,
    rho_l: 740.0,
    P_op_bar: 1.5,
    Q_cond_MW: 165.0,
    Q_reb_MW: 172.0,
    margin_factor,
  });
  const E401 = sizeHeatExchanger({ tag: 'E-401', service: 'FEHE', Q_MW: 85, LMTD_C: 42, F_T: 0.88, U_W_m2K: 450, P_design_bar: 70, margin_factor });
  const E402 = sizeHeatExchanger({ tag: 'E-402', service: 'Converter Effluent Cooler', Q_MW: 110, LMTD_C: 55, F_T: 0.90, U_W_m2K: 520, P_design_bar: 68, margin_factor });
  const E403 = sizeHeatExchanger({ tag: 'E-403B', service: 'Converter Effluent Cooler', Q_MW: 65, LMTD_C: 35, F_T: 0.92, U_W_m2K: 650, P_design_bar: 65, margin_factor });
  const E404 = sizeHeatExchanger({ tag: 'E-404', service: 'Product Cooler', Q_MW: 28, LMTD_C: 25, F_T: 0.90, U_W_m2K: 750, P_design_bar: 6, equip_type: 'hx_fixed_tube', material: 'CS_CS', margin_factor });
  const C401 = sizeCompressor({ tag: 'C-401', service: 'NG Compressor', m_dot_kg_s: 48, P_in_bar: 25, P_out_bar: 44, margin_factor });
  const C402 = sizeCompressor({ tag: 'C-402', service: 'O2 Compressor (ATR)', m_dot_kg_s: 48, P_in_bar: 44, P_out_bar: 68, margin_factor });
  const C403 = sizeCompressor({ tag: 'C-403', service: 'Syngas Make-Up Compressor', m_dot_kg_s: 127, P_in_bar: 60, P_out_bar: 66, margin_factor });
  const C404 = sizeCompressor({ tag: 'C-404', service: 'Recycle Gas Compressor', m_dot_kg_s: 12, P_in_bar: 4, P_out_bar: 18, margin_factor });
  const V401 = sizeFlashSeparator({ tag: 'V-401', service: 'Syngas Separator', V_flow_kg_s: 115, L_flow_kg_s: 60, rho_v: 28, rho_l: 760, P_op_bar: 62, margin_factor });
  const V402 = sizeFlashSeparator({ tag: 'V-402', service: 'Flash Separator', V_flow_kg_s: 4.5, L_flow_kg_s: 62, rho_v: 4.8, rho_l: 785, P_op_bar: 4.5, margin_factor });
  const P401 = sizePump({ tag: 'P-401', service: 'Reflux Pump (T-401)', m_dot_kg_s: 65, dP_bar: 6.5, margin_factor });
  const P402 = sizePump({ tag: 'P-402', service: 'Reflux Pump (T-402)', m_dot_kg_s: 74, dP_bar: 5.5, margin_factor });
  const P403 = sizePump({ tag: 'P-403', service: 'Aqueous Bottoms Pump (T-402)', m_dot_kg_s: 52, dP_bar: 42.0, material: 'SS304', margin_factor });

  const units = {
    'R-403': R403, 'T-401': T401, 'T-402': T402,
    'E-401': E401, 'E-402': E402, 'E-403B': E403, 'E-404': E404,
    'C-401': C401, 'C-402': C402, 'C-403': C403, 'C-404': C404,
    'V-401': V401, 'V-402': V402,
    'P-401': P401, 'P-402': P402, 'P-403': P403,
  };
  const loop_C_BM_sum_USD = Object.values(units).reduce((s, u) => s + u.result.C_BM_current_USD, 0);
  return { units, loop_C_BM_sum_USD };
}

export function runValidationSuite() {
  const base = buildBaselineSuite(1.10);
  const baselineEcon = evaluatePlantEconomics({
    scenario_id: 'BASELINE-5000',
    loop_C_BM_sum_USD: base.loop_C_BM_sum_USD,
    loop_C_BM0_sum_USD: base.loop_C_BM_sum_USD * 0.68,
    catalyst_amort_USD_yr: base.units['R-403'].result.catalyst_amortized_USD_yr,
    total_capex_override_USD: 1.30e9,
  });

  // S1-03: T-402 Purity 99.88 wt% (R=1.35) vs 99.99 wt% (R=2.50)
  const s1_03_base = base.units['T-402'];
  const s1_03_high = sizeDistillationColumn({
    tag: 'T-402',
    service: 'Methanol Refining Column (99.99 wt%, R=2.50)',
    N_theoretical: 56,
    feed_mu_cP: 0.35,
    alpha_avg: 2.4,
    vapor_flow_kg_s: 190.6, // (2.50+1)/(1.35+1) * 128
    liquid_flow_kg_s: 136.6, // 2.50/1.35 * 74
    rho_v: 1.85,
    rho_l: 740.0,
    P_op_bar: 1.5,
    Q_cond_MW: 245.7,
    Q_reb_MW: 256.2,
    margin_factor: 1.10,
  });

  // S2-02: T-402 RR x Q_R Sweep
  const s2_02_sweep = [1.10, 1.35, 1.60, 2.00, 2.50].map((R) => {
    const scaleV = (R + 1) / (1.35 + 1);
    const scaleL = R / 1.35;
    const col = sizeDistillationColumn({
      tag: 'T-402',
      N_theoretical: R <= 1.2 ? 52 : R <= 1.4 ? 42 : R <= 1.7 ? 38 : R <= 2.1 ? 35 : 33,
      vapor_flow_kg_s: 128 * scaleV,
      liquid_flow_kg_s: 74 * scaleL,
      Q_cond_MW: 165 * scaleV,
      Q_reb_MW: 172 * scaleV,
      margin_factor: 1.10,
    });
    return {
      R,
      Q_reb_MW: round(172 * scaleV, 1),
      N_actual: col.result.N_actual,
      D_c_m: col.result.D_c_m,
      actual_flood_pct: col.result.actual_flood_pct,
      C_BM_M_USD: round(col.result.C_BM_current_USD / 1e6, 2),
      dc_backup_status: col.result.dc_backup_status,
      weeping_status: col.result.weeping_status,
    };
  });

  // S5-01: +$120M heat-integration upgrade flip at NG = $7.06/MMBtu
  const hi_sec_cut = 2.428;
  const hi_capex = 120e6;
  const s5_01 = [3.53, 5.50, 7.06, 9.00, 12.00].map((ng) => {
    const annual_saving = CONSTANTS.PLANT_TPY * hi_sec_cut * ng;
    const incremental_payback_yr = hi_capex / annual_saving;
    return {
      ng_price_USD_MMBtu: ng,
      annual_saving_M_yr: round(annual_saving / 1e6, 2),
      incremental_payback_yr: round(incremental_payback_yr, 2),
      flips_under_4yr: incremental_payback_yr <= 4.001,
    };
  });

  // S5-03: Design Margin CAPEX Comparison
  const s5_03 = [
    { label: 'Tight (+0%)', margin: 1.00, capex: 1.26e9 },
    { label: 'Standard (+10%)', margin: 1.10, capex: 1.30e9 },
    { label: 'Oversized (+25%)', margin: 1.25, capex: 1.355e9 },
  ].map((m) => {
    const s = buildBaselineSuite(m.margin);
    const e = evaluatePlantEconomics({
      scenario_id: `S5-03-${m.label.split(' ')[0].toUpperCase()}`,
      loop_C_BM_sum_USD: s.loop_C_BM_sum_USD,
      loop_C_BM0_sum_USD: s.loop_C_BM_sum_USD * 0.68,
      total_capex_override_USD: m.capex,
    });
    return {
      label: m.label,
      T402_D_m: s.units['T-402'].result.D_c_m,
      R403_cat_m3: s.units['R-403'].result.V_cat_total_m3,
      loop_C_BM_M: round(s.loop_C_BM_sum_USD / 1e6, 2),
      plant_FCI_B: e.result.FCI_B,
      USD_per_tpy: e.result.FCI_USD_per_tpy,
      TAC_M_yr: e.result.TAC_M_yr,
      NPV_10pct_M: e.result.NPV_10pct_M,
      IRR_pct: e.result.IRR_pct,
    };
  });

  return {
    baseline_units: Object.fromEntries(Object.entries(base.units).map(([k, v]) => [k, v.result])),
    baseline_loop_C_BM_M: round(base.loop_C_BM_sum_USD / 1e6, 2),
    baseline_econ: baselineEcon.result,
    S1_03: { base_9988: s1_03_base.result, ultra_9999: s1_03_high.result },
    S2_02: s2_02_sweep,
    S5_01: s5_01,
    S5_03: s5_03,
  };
}

// Execute when run directly via `node MSQ_Agent2_Sizing_Costing_Engine.js`
if (typeof process !== 'undefined' && process.argv[1] && process.argv[1].endsWith('MSQ_Agent2_Sizing_Costing_Engine.js')) {
  const out = runValidationSuite();
  console.log(JSON.stringify(out, null, 2));
}

// ---------------------------------------------------------------------------
// 11. T-402 RATING MODE (fixed diameter) & DESIGN MODE (resize to target)
// ---------------------------------------------------------------------------
export function rateT402Column(spec = {}) {
  assertSpecFinite(spec);
  const { fixed_D_c_m, vapor_flow_kg_s = 128.0, rho_v = 1.85, rho_l = 740.0, sigma_mN_m = 18.0 } = spec;
  if (typeof fixed_D_c_m !== 'number' || !(fixed_D_c_m > 0)) throw new RangeError('rateT402Column: fixed_D_c_m must be > 0');
  const A_total_m2 = Math.PI * fixed_D_c_m * fixed_D_c_m / 4;
  const u_superficial_m_s = vapor_flow_kg_s / (rho_v * A_total_m2);
  const u_flood_m_s = 0.0585 * Math.sqrt((rho_l - rho_v) / rho_v) * Math.pow(sigma_mN_m / 20, 0.2);
  const flood_pct = 100 * u_superficial_m_s / u_flood_m_s;
  const tray_area_m2 = A_total_m2;
  return { result: { tag: 'T-402', mode: 'Rating Mode', fixed_D_c_m, D_c_m: fixed_D_c_m,
    A_total_m2: round(A_total_m2, 3), u_superficial_m_s: round(u_superficial_m_s, 4),
    u_flood_m_s: round(u_flood_m_s, 4), flood_pct: round(flood_pct, 2),
    status: flood_pct <= 85 ? 'PASS' : 'FAIL',
    scale_extrapolation_warning: tray_area_m2 > TURTON_COEFFS.tray_sieve.A_max }, trace: [] };
}
export function designT402Column(spec = {}) {
  const out = sizeDistillationColumn({ ...spec, tag: 'T-402' });
  return { result: { ...out.result, mode: 'Design Mode' }, trace: out.trace };
}
export function sizeT402WithMode(spec = {}) {
  if (spec && spec.fixed_D_c_m !== undefined) return rateT402Column(spec);
  return designT402Column(spec);
}

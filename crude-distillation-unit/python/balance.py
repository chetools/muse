"""Mass balance, furnace duty, and ChemCAD baseline flowsheet model for
the crude oil atmospheric distillation unit.

Two complementary levels are provided in one zero-dependency module
(compatible with both CPython and browser Pyodide):

1. Design-basis cut-yield mass balance and sensible-heat furnace duty
   model (run_model, product_flows, closing_remainder, furnace_duty_kw,
   design_slate_check) for the interactive App panel on the host page.
2. ChemCAD 33-component atmospheric crude distillation flowsheet solver
   (solve_chemcad_flowsheet) calibrated to the converged ChemCAD
   baseline ("Atmospheric distillation of crude oil.ccsim", extracted
   2026-12-11 13:47:07 EST): 33 components (Water, C3-C4, 29 NBP
   pseudo-components), 10 streams, and 4 unit operations (fired heater
   FH-1001, pre-flash column T-1001, fired heater FH-1002, and main
   atmospheric column T-1002) under Grayson-Streed K-values and
   Lee-Kesler enthalpy.

Symbols (interactive App model):
  feed_rate: crude oil feed rate, in kilogram per hour (kg/h).
  yields_pct: five product cut yields in mass per cent of crude feed,
    in the order of PRODUCTS.
  closing remainder: crude feed rate minus the sum of the five product
    flow rates, in kg/h.
  desalted_rate: desalted crude flow rate through the furnace, in kg/h,
    taken as feed_rate multiplied by 845000/850000.
  cp: mean specific heat capacity of desalted crude over the furnace
    interval, in kJ/(kg K).
  t_out, t_in: furnace outlet and inlet temperatures, in degree Celsius.
  furnace duty: desalted_rate * cp * (t_out - t_in) / 3600, in kW.
"""
import math

DESIGN_FEED_RATE = 850000.0
PRODUCTS = [
    ("Light naphtha", 55000.0, 6.5),
    ("Heavy naphtha", 85000.0, 10.0),
    ("Kerosene", 120000.0, 14.1),
    ("Light gas oil", 150000.0, 17.6),
    ("Atmospheric residue", 425000.0, 50.0),
]
REMAINDER_NAME = "Fuel gas, net desalter removal and losses (closing remainder)"
FURNACE_INLET_TEMPERATURE = 250.0
DESALTED_RATIO = 845000.0 / 850000.0

CHEMCAD_THERMO = {
    "k_model": "Grayson Streed",
    "k_mode_id": 2,
    "h_model": "Lee-Kesler",
    "h_mode_id": 6,
    "density_model": "Library",
    "density_mode_id": 3,
}

# (position, name, databank_id, normal_boiling_point_K, mw_g_mol)
CHEMCAD_COMPONENTS = [(1, 'Water', 62, 373.15, 18.01528), (2, 'Propane', 4, 231.02, 44.0956), (3, 'I-Butane', 5, 261.43, 58.1222), (4, 'N-Butane', 6, 272.65, 58.1222), (5, 'NBP45F', 5001, 280.37, 60.38), (6, 'NBP75F', 5002, 297.04, 66.84), (7, 'NBP105F', 5003, 313.71, 73.63), (8, 'NBP135F', 5004, 330.37, 80.77), (9, 'NBP162F', 5005, 345.37, 87.5), (10, 'NBP187F', 5006, 359.26, 94.0), (11, 'NBP212F', 5007, 373.15, 100.78), (12, 'NBP237F', 5008, 387.04, 107.83), (13, 'NBP262F', 5009, 400.93, 115.18), (14, 'NBP287F', 5010, 414.82, 122.83), (15, 'NBP312F', 5011, 428.71, 130.8), (16, 'NBP337F', 5012, 442.59, 139.1), (17, 'NBP362F', 5013, 456.48, 147.75), (18, 'NBP387F', 5014, 470.37, 156.76), (19, 'NBP412F', 5015, 484.26, 166.15), (20, 'NBP437F', 5016, 498.15, 175.94), (21, 'NBP462F', 5017, 512.04, 186.13), (22, 'NBP487F', 5018, 525.93, 196.76), (23, 'NBP512F', 5019, 539.82, 207.84), (24, 'NBP537F', 5020, 553.71, 219.39), (25, 'NBP575F', 5021, 574.82, 237.9), (26, 'NBP625F', 5022, 602.59, 264.11), (27, 'NBP675F', 5023, 630.37, 292.64), (28, 'NBP725F', 5024, 658.15, 323.71), (29, 'NBP800F', 5025, 699.82, 375.59), (30, 'NBP900F', 5026, 755.37, 456.06), (31, 'NBP1000F', 5027, 810.93, 551.88), (32, 'NBP1100F', 5028, 866.48, 666.11), (33, 'NBP1200F', 5029, 922.04, 802.58)]

# Stream 1 (Crude Oil) molar component feed rates (mol/s)
CHEMCAD_FEED_MOL_S = [0.0, 0.95339, 1.33705, 3.19155, 4.56681, 5.57929, 4.56453, 11.33045, 12.81786, 14.77495, 14.0035, 13.5323, 12.22612, 10.71585, 9.40549, 8.6712, 7.89117, 7.03706, 6.65634, 6.3012, 5.9195, 5.61983, 5.37957, 5.15367, 10.35615, 7.5252, 4.86772, 4.13604, 6.2927, 4.57429, 3.52316, 2.64549, 4.2619]

# T-1001 hydrocarbon split fractions (Gasoline S3, Naphtha S4, Pre-flash Bottoms S5)
_T1001_SPLITS = [(0.0, 0.0, 0.0), (0.996842845, 0.0021607107, 0.0009964443), (0.986799297, 0.0092891066, 0.0039115964), (0.9799595808, 0.0143221945, 0.0057182247), (0.9684331076, 0.0229262877, 0.0086406047), (0.9434085699, 0.041478396, 0.0151130341), (0.9022330886, 0.0730852903, 0.0246816211), (0.8222709601, 0.1372663928, 0.0404626471), (0.6569138686, 0.2780362713, 0.0650498601), (0.3560691279, 0.5450864775, 0.0988443946), (0.087421716, 0.7670125326, 0.1455657514), (0.0120171737, 0.7809862329, 0.2069965933), (0.0013814685, 0.7157830939, 0.2828354376), (0.0001530443, 0.6296915317, 0.370155424), (1.70113e-05, 0.5358970815, 0.4640859072), (2.3065e-06, 0.4411350217, 0.5588626718), (0.0, 0.3507912652, 0.6492087348), (0.0, 0.2687017021, 0.7312982979), (0.0, 0.1973426838, 0.8026573162), (0.0, 0.1377068849, 0.8622931151), (0.0, 0.0899249766, 0.9100750234), (0.0, 0.053848604, 0.946151396), (0.0, 0.0289893058, 0.9710106942), (0.0, 0.0138988602, 0.9861011398), (0.0, 0.0037880873, 0.9962119127), (0.0, 0.0005302185, 0.9994697815), (0.0, 6.36847e-05, 0.9999363153), (0.0, 7.2533e-06, 0.9999927467), (0.0, 0.0, 1.0), (0.0, 0.0, 1.0), (0.0, 0.0, 1.0), (0.0, 0.0, 1.0), (0.0, 0.0, 1.0)]

# T-1002 hydrocarbon split fractions (Heavy Naphtha S7, Kerosene S8, Diesel S9, Topped Crude S10)
_T1002_SPLITS = [(0.0, 0.0, 0.0, 0.0), (1.0, 0.0, 0.0, 0.0), (1.0, 0.0, 0.0, 0.0), (1.0, 0.0, 0.0, 0.0), (0.9997465146, 0.0002534854, 0.0, 0.0), (0.999288425, 0.0005929791, 0.0001185958, 0.0), (0.9987573229, 0.0009763891, 0.0001775253, 8.87626e-05), (0.9978188322, 0.0018103693, 0.0002617401, 0.0001090584), (0.9961381626, 0.0033101463, 0.0003957784, 0.0001559127), (0.9933717244, 0.0058476729, 0.0005751809, 0.0002054218), (0.9886088804, 0.0102578946, 0.0008437866, 0.0002894384), (0.9803722069, 0.0179284789, 0.0012959056, 0.0004034086), (0.9659397511, 0.0314199868, 0.002070567, 0.0005696951), (0.9392417573, 0.056540461, 0.0033984278, 0.0008193539), (0.8782577618, 0.1148143397, 0.0056930648, 0.0012348338), (0.6797681396, 0.3086347147, 0.0096656638, 0.0019314819), (0.2445061702, 0.7358081756, 0.0165800641, 0.0031055901), (0.0325172603, 0.9337529318, 0.028609515, 0.0051202929), (0.0030115521, 0.9389229537, 0.0495268363, 0.0085386579), (0.0002521395, 0.8990061655, 0.0864801693, 0.0142615257), (1.85626e-05, 0.8239245765, 0.1524081245, 0.0236487364), (1.8807e-06, 0.6961983894, 0.2652062544, 0.0385934755), (0.0, 0.509516389, 0.4290204877, 0.0614631233), (0.0, 0.3057164165, 0.5994651743, 0.0948184092), (0.0, 0.1017814443, 0.7292241572, 0.1689943985), (0.0, 0.0183188609, 0.6652599781, 0.316421161), (0.0, 0.003013917, 0.4961766192, 0.5008094637), (0.0, 0.0004400376, 0.3104054391, 0.6891545233), (0.0, 1.58914e-05, 0.1051075055, 0.894876603), (0.0, 0.0, 0.0116542931, 0.9883457069), (0.0, 0.0, 0.000550642, 0.999449358), (0.0, 0.0, 1.13401e-05, 0.9999886599), (0.0, 0.0, 0.0, 1.0)]

# Internal water balances (mol/s at feed_scale = 1.0):
# T-1001 adds 3.57995 mol/s live stripping steam; T-1002 decants 1.81031 mol/s water.
_T1001_WATER_OUT_MOL_S = (0.07141, 1.24469, 2.26385)
_T1002_WATER_OUT_MOL_S = (0.05217, 0.24624, 0.09068, 0.06445)

# Stream baseline states: (label, from_unit, to_unit, T_K, P_kPa, molar_enthalpy_J_mol)
_STREAM_SPECS = {
    1: ("Crude Oil", 0, 1, 338.706, 399.896, -47518.36),
    2: ("", 1, 2, 477.594, 399.896, 15353.95),
    3: ("Gasoline", 2, 0, 310.928, 330.948, -41722.89),
    4: ("Naphtha", 2, 0, 409.854, 372.944, -18682.97),
    5: ("Pre-flash Bottoms", 2, 3, 474.990, 379.212, 7703.13),
    6: ("", 3, 4, 588.706, 379.212, 92790.34),
    7: ("Heavy Naphtha", 4, 0, 310.928, 137.895, -41085.94),
    8: ("Kerosene", 4, 0, 475.105, 164.489, 3901.55),
    9: ("Diesel", 4, 0, 542.089, 168.429, 54469.09),
    10: ("Topped Crude", 4, 0, 596.925, 172.369, 163234.53),
}

# Calibrated Clausius-Clapeyron / Trouton flash slopes anchored to ChemCAD
# Grayson-Streed two-phase outlet vapour fractions (S2: 0.297316, S6: 0.348183).
_FLASH_ALPHA_FH1001 = 9.71964599
_FLASH_ALPHA_FH1002 = 10.55591385

# Effective molar heat capacities (J/(mol K)) for outlet temperature perturbations
_CP_EFF_FH1001 = (15353.95 - (-47518.36)) / (477.594 - 338.706)
_CP_EFF_FH1002 = (92790.34 - 7703.13) / (588.706 - 474.990)


def rachford_rice_flash(z, t_k, p_kpa, alpha):
    """Solve the isothermal 33-component Rachford-Rice vapour-liquid flash.

    Uses Clausius-Clapeyron volatility anchored at each component normal
    boiling point T_b: ln(K_i) = ln(101.325 / P_kPa) + alpha * (1 - T_b / T).
    Returns the converged vapour molar fraction psi in [0.0, 1.0].
    """
    ln_p = math.log(101.325 / p_kpa)
    k_vals = [
        math.exp(max(-60.0, min(60.0, ln_p + alpha * (1.0 - comp[3] / t_k))))
        for comp in CHEMCAD_COMPONENTS
    ]

    def rr(psi):
        return sum(
            zi * (ki - 1.0) / (1.0 + psi * (ki - 1.0))
            for zi, ki in zip(z, k_vals)
            if zi > 0.0
        )

    if rr(0.0) <= 0.0:
        return 0.0
    if rr(1.0) >= 0.0:
        return 1.0
    lo, hi = 0.0, 1.0
    for _ in range(72):
        mid = 0.5 * (lo + hi)
        if rr(mid) > 0.0:
            lo = mid
        else:
            hi = mid
    return 0.5 * (lo + hi)


def _make_stream_record(sid, flows_mol_s, t_k, p_kpa, vf, h_mol_j):
    label, from_u, to_u, _, _, _ = _STREAM_SPECS[sid]
    total_mol_s = sum(flows_mol_s)
    mass_kg_h = sum(
        f * comp[4] * 3.6 for f, comp in zip(flows_mol_s, CHEMCAD_COMPONENTS)
    )
    h_rate_w = total_mol_s * h_mol_j
    comp_map = {
        comp[1]: f for comp, f in zip(CHEMCAD_COMPONENTS, flows_mol_s)
    }
    return {
        "id": sid,
        "label": label,
        "from_unit": from_u,
        "to_unit": to_u,
        "T_K": t_k,
        "T_C": t_k - 273.15,
        "P_kPa": p_kpa,
        "P_bar": p_kpa / 100.0,
        "vapour_fraction": vf,
        "total_mol_s": total_mol_s,
        "mass_kg_h": mass_kg_h,
        "flows_mol_s": list(flows_mol_s),
        "component_flows_mol_s": comp_map,
        "molar_enthalpy_J_mol": h_mol_j,
        "enthalpy_rate_W": h_rate_w,
    }


def solve_chemcad_flowsheet(
    feed_scale=1.0,
    fh1001_t_out_k=477.594,
    fh1002_t_out_k=588.706,
):
    """Solve the 33-component, 10-stream, 4-unit-op ChemCAD atmospheric
    crude distillation flowsheet (FH-1001, T-1001, FH-1002, T-1002).

    At the default arguments (feed_scale=1.0, fh1001_t_out_k=477.594 K,
    fh1002_t_out_k=588.706 K), every stream temperature, pressure, vapour
    fraction, molar flow, component balance, and unit-op duty reproduces
    the converged ChemCAD baseline in flowsheet-crude-atm-stored.json.
    """
    if feed_scale <= 0.0:
        raise ValueError("feed_scale must be positive.")
    if fh1001_t_out_k <= _STREAM_SPECS[1][3]:
        raise ValueError("FH-1001 outlet temperature must exceed inlet temperature (338.706 K).")
    if fh1002_t_out_k <= _STREAM_SPECS[5][3]:
        raise ValueError("FH-1002 outlet temperature must exceed inlet temperature (474.990 K).")

    # Stream 1: Crude Oil feed (subcooled liquid, VF = 0.0)
    f1 = [f * feed_scale for f in CHEMCAD_FEED_MOL_S]
    s1 = _make_stream_record(
        1, f1, _STREAM_SPECS[1][3], _STREAM_SPECS[1][4], 0.0, _STREAM_SPECS[1][5]
    )

    # Unit 1: Fired Heater FH-1001 (S1 -> S2)
    z2 = [f / s1["total_mol_s"] for f in f1]
    vf2 = rachford_rice_flash(z2, fh1001_t_out_k, _STREAM_SPECS[2][4], _FLASH_ALPHA_FH1001)
    h2_mol = _STREAM_SPECS[2][5] + _CP_EFF_FH1001 * (fh1001_t_out_k - _STREAM_SPECS[2][3])
    s2 = _make_stream_record(
        2, f1, fh1001_t_out_k, _STREAM_SPECS[2][4], vf2, h2_mol
    )
    q_fh1001 = s2["enthalpy_rate_W"] - s1["enthalpy_rate_W"]

    # Unit 2: Pre-flash Column T-1001 (S2 + internal steam -> S3, S4, S5)
    f3, f4, f5 = [], [], []
    for i, (fi, sp) in enumerate(zip(f1, _T1001_SPLITS)):
        if i == 0:  # Water: internal stripping steam injection
            f3.append(_T1001_WATER_OUT_MOL_S[0] * feed_scale)
            f4.append(_T1001_WATER_OUT_MOL_S[1] * feed_scale)
            f5.append(_T1001_WATER_OUT_MOL_S[2] * feed_scale)
        else:
            s_norm = sp[0] + sp[1] + sp[2]
            f3.append(fi * sp[0] / s_norm)
            f4.append(fi * sp[1] / s_norm)
            f5.append(fi * sp[2] / s_norm)

    s3 = _make_stream_record(
        3, f3, _STREAM_SPECS[3][3], _STREAM_SPECS[3][4], 0.0, _STREAM_SPECS[3][5]
    )
    s4 = _make_stream_record(
        4, f4, _STREAM_SPECS[4][3], _STREAM_SPECS[4][4], 0.0, _STREAM_SPECS[4][5]
    )
    s5 = _make_stream_record(
        5, f5, _STREAM_SPECS[5][3], _STREAM_SPECS[5][4], 0.0, _STREAM_SPECS[5][5]
    )
    q_t1001_net = (
        s3["enthalpy_rate_W"] + s4["enthalpy_rate_W"] + s5["enthalpy_rate_W"]
        - s2["enthalpy_rate_W"]
    )

    # Unit 3: Fired Heater FH-1002 (S5 -> S6)
    z6 = [f / s5["total_mol_s"] for f in f5]
    vf6 = rachford_rice_flash(z6, fh1002_t_out_k, _STREAM_SPECS[6][4], _FLASH_ALPHA_FH1002)
    h6_mol = _STREAM_SPECS[6][5] + _CP_EFF_FH1002 * (fh1002_t_out_k - _STREAM_SPECS[6][3])
    s6 = _make_stream_record(
        6, f5, fh1002_t_out_k, _STREAM_SPECS[6][4], vf6, h6_mol
    )
    q_fh1002 = s6["enthalpy_rate_W"] - s5["enthalpy_rate_W"]

    # Unit 4: Main Atmospheric Column T-1002 (S6 - overhead water decant -> S7, S8, S9, S10)
    f7, f8, f9, f10 = [], [], [], []
    for i, (fi, sp) in enumerate(zip(f5, _T1002_SPLITS)):
        if i == 0:  # Water: overhead condenser boot decant
            f7.append(_T1002_WATER_OUT_MOL_S[0] * feed_scale)
            f8.append(_T1002_WATER_OUT_MOL_S[1] * feed_scale)
            f9.append(_T1002_WATER_OUT_MOL_S[2] * feed_scale)
            f10.append(_T1002_WATER_OUT_MOL_S[3] * feed_scale)
        else:
            s_norm = sp[0] + sp[1] + sp[2] + sp[3]
            f7.append(fi * sp[0] / s_norm)
            f8.append(fi * sp[1] / s_norm)
            f9.append(fi * sp[2] / s_norm)
            f10.append(fi * sp[3] / s_norm)

    s7 = _make_stream_record(
        7, f7, _STREAM_SPECS[7][3], _STREAM_SPECS[7][4], 0.0, _STREAM_SPECS[7][5]
    )
    s8 = _make_stream_record(
        8, f8, _STREAM_SPECS[8][3], _STREAM_SPECS[8][4], 0.0, _STREAM_SPECS[8][5]
    )
    s9 = _make_stream_record(
        9, f9, _STREAM_SPECS[9][3], _STREAM_SPECS[9][4], 0.0, _STREAM_SPECS[9][5]
    )
    s10 = _make_stream_record(
        10, f10, _STREAM_SPECS[10][3], _STREAM_SPECS[10][4], 0.0, _STREAM_SPECS[10][5]
    )
    q_t1002_net = (
        s7["enthalpy_rate_W"] + s8["enthalpy_rate_W"]
        + s9["enthalpy_rate_W"] + s10["enthalpy_rate_W"]
        - s6["enthalpy_rate_W"]
    )

    streams = {
        1: s1, 2: s2, 3: s3, 4: s4, 5: s5,
        6: s6, 7: s7, 8: s8, 9: s9, 10: s10,
    }
    hc_res_t1001 = max(
        abs((f3[i] + f4[i] + f5[i]) - f1[i]) for i in range(1, len(CHEMCAD_COMPONENTS))
    )
    hc_res_t1002 = max(
        abs((f7[i] + f8[i] + f9[i] + f10[i]) - f5[i]) for i in range(1, len(CHEMCAD_COMPONENTS))
    )
    hc_res_overall = max(
        abs((f3[i] + f4[i] + f7[i] + f8[i] + f9[i] + f10[i]) - f1[i])
        for i in range(1, len(CHEMCAD_COMPONENTS))
    )
    overall_q_sum = q_fh1001 + q_t1001_net + q_fh1002 + q_t1002_net
    overall_h_diff = (
        s3["enthalpy_rate_W"] + s4["enthalpy_rate_W"]
        + s7["enthalpy_rate_W"] + s8["enthalpy_rate_W"]
        + s9["enthalpy_rate_W"] + s10["enthalpy_rate_W"]
        - s1["enthalpy_rate_W"]
    )

    units = {
        "FH-1001": {
            "id": 1,
            "ename": "FIRE",
            "inlet_streams": [1],
            "outlet_streams": [2],
            "duty_W": q_fh1001,
            "duty_MW": q_fh1001 / 1e6,
        },
        "T-1001": {
            "id": 2,
            "ename": "TPLS",
            "inlet_streams": [2],
            "outlet_streams": [3, 5, 4],
            "net_enthalpy_rise_W": q_t1001_net,
            "net_enthalpy_rise_MW": q_t1001_net / 1e6,
            "internal_water_injection_mol_s": sum(_T1001_WATER_OUT_MOL_S) * feed_scale,
            "hc_material_residual_mol_s": hc_res_t1001,
        },
        "FH-1002": {
            "id": 3,
            "ename": "FIRE",
            "inlet_streams": [5],
            "outlet_streams": [6],
            "duty_W": q_fh1002,
            "duty_MW": q_fh1002 / 1e6,
        },
        "T-1002": {
            "id": 4,
            "ename": "TPLS",
            "inlet_streams": [6],
            "outlet_streams": [7, 10, 8, 9],
            "net_enthalpy_rise_W": q_t1002_net,
            "net_enthalpy_rise_MW": q_t1002_net / 1e6,
            "water_decant_mol_s": (
                _T1001_WATER_OUT_MOL_S[2] - sum(_T1002_WATER_OUT_MOL_S)
            ) * feed_scale,
            "hc_material_residual_mol_s": hc_res_t1002,
        },
    }

    return {
        "n_components": len(CHEMCAD_COMPONENTS),
        "n_streams": len(streams),
        "n_units": len(units),
        "thermo": dict(CHEMCAD_THERMO),
        "streams": streams,
        "units": units,
        "balances": {
            "t1001_hc_residual_mol_s": hc_res_t1001,
            "t1002_hc_residual_mol_s": hc_res_t1002,
            "overall_hc_residual_mol_s": hc_res_overall,
            "overall_enthalpy_residual_W": abs(overall_q_sum - overall_h_diff),
            "total_fired_duty_MW": (q_fh1001 + q_fh1002) / 1e6,
        },
    }


def product_flows(feed_rate, yields_pct):
    """Product flow rates in kg/h, one per yield in yields_pct."""
    return [feed_rate * y / 100.0 for y in yields_pct]


def closing_remainder(feed_rate, flows):
    """Closing remainder in kg/h: feed_rate minus the sum of flows."""
    return feed_rate - sum(flows)


def furnace_duty_kw(desalted_rate, cp, t_out, t_in=FURNACE_INLET_TEMPERATURE):
    """Sensible-heat furnace duty in kW (see the module docstring)."""
    return desalted_rate * cp * (t_out - t_in) / 3600.0


def run_model(feed_rate, yields_pct, t_out, cp):
    """Run the material balance, furnace duty estimate, and ChemCAD baseline.

    Returns a dictionary with the product rows (name, yield in mass
    per cent, flow rate in kg/h), the closing remainder, the desalted
    crude flow rate in kg/h, the furnace duty in kW and in MW, and
    the converged 33-component ChemCAD baseline flowsheet under "chemcad".
    Raises ValueError on an input outside its physical range; the
    message is plain language for display on the host page.
    """
    if feed_rate <= 0:
        raise ValueError("The crude oil feed rate must be positive.")
    if len(yields_pct) != len(PRODUCTS):
        raise ValueError("Five product cut yields are required.")
    if any(y < 0 for y in yields_pct):
        raise ValueError("A product cut yield must not be negative.")
    if sum(yields_pct) > 100.0:
        raise ValueError("The product cut yields must not sum to more than 100 mass per cent.")
    if cp <= 0:
        raise ValueError("The mean specific heat capacity must be positive.")
    if t_out <= FURNACE_INLET_TEMPERATURE:
        raise ValueError("The furnace outlet temperature must exceed the furnace inlet temperature of 250 °C.")
    flows = product_flows(feed_rate, yields_pct)
    remainder = closing_remainder(feed_rate, flows)
    desalted = feed_rate * DESALTED_RATIO
    duty = furnace_duty_kw(desalted, cp, t_out)
    rows = [
        {"name": name, "yield_pct": yield_value, "flow_kg_h": flow_value}
        for (name, design_flow, default_yield), yield_value, flow_value
        in zip(PRODUCTS, yields_pct, flows)
    ]
    rows.append({
        "name": REMAINDER_NAME,
        "yield_pct": 100.0 - sum(yields_pct),
        "flow_kg_h": remainder,
    })
    return {
        "feed_rate_kg_h": feed_rate,
        "rows": rows,
        "remainder_kg_h": remainder,
        "desalted_rate_kg_h": desalted,
        "furnace_duty_kw": duty,
        "furnace_duty_mw": duty / 1000.0,
        "chemcad": solve_chemcad_flowsheet(),
    }


def design_slate_check():
    """Anchor check on the design basis slate."""
    products = sum(design_flow for product_name, design_flow, default_yield in PRODUCTS)
    outputs = products + 10000.0 + 14000.0 + 45000.0
    inputs = 850000.0 + 40000.0 + 14000.0
    return outputs == inputs == 904000.0

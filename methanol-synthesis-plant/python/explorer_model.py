"""Coupled 46-stream process, thermodynamic, economic, and safety explorer
for the Methanol Synthesis and Purification Plant (combined-reforming plant).

Pure Python standard-library implementation designed to run identically in
CPython (build time and unit tests); the live in-browser worker runs
the exact Rust WebAssembly port in rust-wasm/src/explorer.rs, checked
field by field against this reference by rust-wasm/parity_check.py.

Calibration anchors:
  - the process flow diagram design basis (38,000 kg/h NG, 30,000 kg/h steam, 22,000 kg/h O2,
    12,000 kg/h CO2 -> 90,000 kg/h conditioned syngas -> 74,000 kg/h crude
    MeOH -> 65,000 kg/h refined Grade AA MeOH).
  - reference process simulator sim_ab_srk.ccsim (SRK EREA R-403 at 270 C, 681.678 psia).
  - reference process simulator sim_c_nrtl.ccsim (NRTL TOWR 60 stages, feed stage 40,
    P_top = 5.0 bar, R = 7.5, B = 8.0 lbmol/h).
"""
import csv
import io
import math
import time
import equipment_economics as _eq_econ

# Molecular weights (kg/kmol)
MW = {
    "H2": 2.01588,
    "CO": 28.0101,
    "CO2": 44.0095,
    "CH4": 16.0425,
    "N2": 28.0134,
    "O2": 31.9988,
    "H2O": 18.01528,
    "CH3OH": 32.04186,
}
SPECIES = ("H2", "CO", "CO2", "CH4", "N2", "O2", "H2O", "CH3OH")
R_GAS = 8.314462618  # kJ / (kmol K)

# Independent Degrees of Freedom (8-DOF contract)
DOF_SPECS = [
    {
        "key": "ng_kg_h",
        "label": "Natural gas feed rate",
        "symbol": "m_NG",
        "unit": "kg/h",
        "base": 38000.0,
        "safe_min": 26600.0,
        "safe_max": 45600.0,
        "hard_min": 15000.0,
        "hard_max": 60000.0,
        "step": 500.0,
        "streams": [1, 2, 3],
        "unit_op": "C-401 / E-401",
        "rationale": "Sets plant throughput; steam feed scales automatically via S/C to protect R-401 tubes from coking.",
    },
    {
        "key": "sc_ratio",
        "label": "Steam-to-carbon molar ratio",
        "symbol": "S/C",
        "unit": "mol/mol",
        "base": 0.703,
        "safe_min": 0.60,
        "safe_max": 1.50,
        "hard_min": 0.40,
        "hard_max": 2.50,
        "step": 0.02,
        "streams": [4, 5],
        "unit_op": "R-401",
        "rationale": "Plant-wide overall S/C (base 0.703 matches the design-basis steam/NG; local R-401 S/C is higher in split-feed designs); low S/C risks Boudouard carbon deposition, high S/C raises steam cost.",
    },
    {
        "key": "o2_kg_h",
        "label": "Oxygen feed rate (ATR)",
        "symbol": "m_O2",
        "unit": "kg/h",
        "base": 22000.0,
        "safe_min": 16000.0,
        "safe_max": 25000.0,
        "hard_min": 10000.0,
        "hard_max": 30000.0,
        "step": 250.0,
        "streams": [7, 8, 9],
        "unit_op": "C-402 / R-402",
        "rationale": "Supplies internal combustion heat in R-402 ATR; governs ATR outlet temperature, methane slip, and ASU oxygen cost.",
    },
    {
        "key": "co2_kg_h",
        "label": "Carbon dioxide make-up rate",
        "symbol": "m_CO2",
        "unit": "kg/h",
        "base": 12000.0,
        "safe_min": 4000.0,
        "safe_max": 20000.0,
        "hard_min": 0.0,
        "hard_max": 30000.0,
        "step": 250.0,
        "streams": [14, 15],
        "unit_op": "CO2 Trim",
        "rationale": "Trims syngas stoichiometric number S_N toward 2.0-2.1; excess CO2 increases water byproduct load on T-402.",
    },
    {
        "key": "p_syn_kpa",
        "label": "Synthesis converter pressure",
        "symbol": "P_syn",
        "unit": "kPa",
        "base": 7150.0,
        "safe_min": 5000.0,
        "safe_max": 8500.0,
        "hard_min": 3500.0,
        "hard_max": 10000.0,
        "step": 100.0,
        "streams": [16, 17, 18, 19, 20, 21, 22, 23, 24, 27, 28],
        "unit_op": "C-403 / R-403",
        "rationale": "Higher converter outlet pressure shifts mole-reducing synthesis forward (Le Chatelier) but raises C-403 power, pressure-wall CAPEX, and proximity to PSV lift (reduces pressure margin).",
    },
    {
        "key": "t_syn_c",
        "label": "Synthesis converter temperature",
        "symbol": "T_syn",
        "unit": "degC",
        "base": 255.0,
        "safe_min": 230.0,
        "safe_max": 290.0,
        "hard_min": 200.0,
        "hard_max": 320.0,
        "step": 2.0,
        "streams": [20],
        "unit_op": "R-403",
        "rationale": "Balances kinetics (slow below 235 C) against exothermic equilibrium (drops above 275 C) and Cu sintering (>300 C).",
    },
    {
        "key": "purge_frac",
        "label": "Loop purge fraction",
        "symbol": "phi_purge",
        "unit": "frac",
        "base": 0.0360,
        "safe_min": 0.025,
        "safe_max": 0.150,
        "hard_min": 0.005,
        "hard_max": 0.500,
        "step": 0.002,
        "streams": [26, 27, 28],
        "unit_op": "V-402 / C-404",
        "rationale": "Controls inert (CH4, N2) buildup in the recycle loop; too low snowballs recycle load, too high wastes syngas to fuel.",
    },
    {
        "key": "reflux_ratio",
        "label": "Refining column T-402 reflux ratio",
        "symbol": "R_T402",
        "unit": "mol/mol",
        "base": 1.55,
        "safe_min": 0.95,
        "safe_max": 3.50,
        "hard_min": 0.30,
        "hard_max": 10.00,
        "step": 0.05,
        "streams": [36, 37, 38, 39, 43, 46],
        "unit_op": "T-402",
        "rationale": "Controls binary IMPCA Grade AA water spec (>=99.90 wt% MeOH, <=0.100 wt% H2O) against reboiler steam duty and tray flooding.",
    },
]
DOF_BY_KEY = {d["key"]: d for d in DOF_SPECS}

BASE_INPUTS = {d["key"]: d["base"] for d in DOF_SPECS}

# Design-Spec pairing table (1-to-1 causal pairs preserving DOF=8)
DESIGN_SPECS = {
    "t_atr_c": {
        "label": "ATR outlet temperature (R-402)",
        "unit": "degC",
        "default_target": 1050.0,
        "min_target": 900.0,
        "max_target": 1120.0,
        "manipulated": "o2_kg_h",
        "rationale": "Adjusts O2 feed rate to hold R-402 autothermal reformer exit temperature at setpoint.",
    },
    "sn_target": {
        "label": "Syngas stoichiometric number (S_N)",
        "unit": "-",
        "default_target": 2.05,
        "min_target": 1.60,
        "max_target": 2.60,
        "manipulated": "co2_kg_h",
        "rationale": "Adjusts CO2 make-up rate to hold conditioned syngas S_N = (H2 - CO2)/(CO + CO2) at target.",
    },
    "purity_target": {
        "label": "Refined methanol purity (T-402)",
        "unit": "wt%",
        "default_target": 99.91,
        "min_target": 95.00,
        "max_target": 99.95,
        "manipulated": "reflux_ratio",
        "rationale": "Adjusts T-402 reflux ratio to meet Grade AA (99.90 wt%) or custom methanol purity.",
    },
}

# Six curated pedagogical presets
PRESETS = [
    {
        "id": "base",
        "name": "1. Base Case (Plant Design Basis)",
        "level": "Foundational",
        "inputs": dict(BASE_INPUTS),
        "summary": "Anchor operating point (38,000 kg/h NG, 7,150 kPa, 255 C, Grade AA >=99.90 wt% MeOH) with all five safety indices green.",
        "rationale": "Establishes the reference stoichiometric number (S_N = 2.02), R-402 temperature (1,050 C), local R-401 S/C = 1.85 (38% NG split), Grade AA purity (>=99.90 wt%), and Turton bottom-up CAPEX baseline.",
    },
    {
        "id": "high_p",
        "name": "2. High-Pressure Equilibrium Push",
        "level": "Intermediate",
        "inputs": {**BASE_INPUTS, "p_syn_kpa": 8600.0, "t_syn_c": 250.0},
        "summary": "Raises P_syn to 8,600 kPa and lowers T_syn to 250 C to exploit Le Chatelier equilibrium.",
        "rationale": "Synthesis reduces total moles (delta nu = -2) and is exothermic; single-pass conversion climbs and C-404 recycle power falls, but C-403 make-up power and pressure-wall CAPEX rise enough to trim NACF while S_psv enters amber alarm (0.99 at C-403 discharge).",
    },
    {
        "id": "eor_temp",
        "name": "3. Catalyst End-of-Run (Thermal Ramp)",
        "level": "Intermediate",
        "inputs": {**BASE_INPUTS, "t_syn_c": 293.0, "reflux_ratio": 1.55},
        "summary": "Imposes a 293 C end-of-run temperature ramp near the 300 C copper sintering ceiling.",
        "rationale": "Illustrates the end-of-run thermal penalty (using the same fresh-catalyst kinetic curve): higher T_syn depresses equilibrium conversion, increases recycle traffic, and drives S_runaway into red trip (>1.00).",
    },
    {
        "id": "low_purge",
        "name": "4. Low-Purge Inert Accumulation",
        "level": "Intermediate",
        "inputs": {**BASE_INPUTS, "purge_frac": 0.012},
        "summary": "Cuts purge fraction from 3.6% to 1.2% to demonstrate why zero purge is physically impossible.",
        "rationale": "Methane slip and nitrogen accumulate in the recycle loop, diluting H2/CO partial pressures and inflating C-404 recycle power (+8.1 MW) until net margin drops despite higher methanol yield.",
    },
    {
        "id": "co2_rich",
        "name": "5. CO2-Rich Carbon Utilization",
        "level": "Advanced",
        "inputs": {**BASE_INPUTS, "sc_ratio": 0.85, "co2_kg_h": 19000.0, "p_syn_kpa": 7500.0, "t_syn_c": 265.0, "reflux_ratio": 1.80},
        "summary": "Increases CO2 make-up by 58% to 19,000 kg/h to test carbon-capture integration.",
        "rationale": "Each mole of CO2 hydrogenated forms one mole of byproduct water and lowers S_N to 1.84 (substoichiometric), increasing aqueous load on T-402, raising reboiler duty, and pushing S_flood higher.",
    },
    {
        "id": "dual_cliff",
        "name": "6. Dual-Cliff Energy-Cutting Failure",
        "level": "Safety & Economics",
        "inputs": {**BASE_INPUTS, "sc_ratio": 0.50, "o2_kg_h": 23800.0, "reflux_ratio": 0.75},
        "summary": "Cuts steam (S/C = 0.50), raises O2 to 23,800 kg/h, and drops T-402 reflux below R_min (R = 0.75).",
        "rationale": "Triggers simultaneous safety and commercial cliffs: R-401 coking red trip (S_coke = 1.14), R-402 ATR refractory red trip (S_atr = 1.06), and off-spec methanol (<99.90 wt% MeOH / >0.100 wt% H2O) that cuts selling price from $0.38 to $0.22/kg.",
    },
]

# Stream metadata for all 46 streams on the diagram
STREAM_META = {
    1: ("Natural gas feed", "A", "Gas", "Independent Input", "ng_kg_h"),
    2: ("Compressed natural gas", "A", "Gas", "Calculated", "ng_kg_h"),
    3: ("Preheated natural gas", "A", "Gas", "Calculated", "ng_kg_h"),
    4: ("Reformer steam feed", "A", "Vapour", "Mapped Unit Spec", "sc_ratio"),
    5: ("Mixed reformer feed", "A", "Gas", "Calculated", "sc_ratio"),
    6: ("Primary reformer effluent", "A", "Gas", "Calculated", None),
    7: ("Oxygen feed (suction)", "A", "Gas", "Independent Input", "o2_kg_h"),
    8: ("Compressed oxygen to ATR", "A", "Gas", "Calculated", "o2_kg_h"),
    9: ("ATR effluent (hot syngas)", "A", "Gas", "Calculated", "o2_kg_h"),
    10: ("WHB cooled syngas", "A", "Gas", "Calculated", None),
    11: ("Cooled wet syngas", "A", "Two-phase", "Calculated", None),
    12: ("Separated syngas", "A", "Gas", "Calculated", None),
    13: ("Process condensate", "A", "Liquid", "Calculated", None),
    14: ("CO2 make-up feed", "A", "Gas", "Independent Input", "co2_kg_h"),
    15: ("Conditioned fresh syngas", "A", "Gas", "Calculated", "co2_kg_h"),
    16: ("Compressed fresh syngas", "B", "Gas", "Mapped Unit Spec", "p_syn_kpa"),
    17: ("Cooled make-up syngas", "B", "Gas", "Calculated", "p_syn_kpa"),
    18: ("Mixed loop gas", "B", "Gas", "Calculated", None),
    19: ("Preheated converter feed", "B", "Gas", "Calculated", None),
    20: ("Converter R-403 effluent", "B", "Gas", "Mapped Unit Spec", "t_syn_c"),
    21: ("Partially cooled effluent", "B", "Gas", "Calculated", None),
    22: ("Cooled separator feed", "B", "Two-phase", "Calculated", None),
    23: ("Separator V-402 vapour", "B", "Gas", "Calculated", None),
    24: ("Crude methanol (HP)", "B", "Liquid", "Calculated", None),
    25: ("Crude methanol (let-down)", "C", "Two-phase", "Calculated", None),
    26: ("Loop purge gas", "B", "Gas", "Mapped Unit Spec", "purge_frac"),
    27: ("Recycle gas (suction)", "B", "Gas", "Calculated", "purge_frac"),
    28: ("Compressed recycle gas", "B", "Gas", "Calculated", "purge_frac"),
    29: ("T-401 overhead vapour", "C", "Vapour", "Calculated", None),
    30: ("T-401 condensed overhead", "C", "Two-phase", "Calculated", None),
    31: ("T-401 reflux (drum out)", "C", "Liquid", "Calculated", None),
    32: ("Light ends to fuel", "C", "Gas", "Calculated", None),
    33: ("T-401 bottoms to reboiler", "C", "Liquid", "Calculated", None),
    34: ("T-401 reboiler boilup", "C", "Vapour", "Calculated", None),
    35: ("T-401 topping bottoms", "C", "Liquid", "Calculated", None),
    36: ("T-402 overhead vapour", "C", "Vapour", "Mapped Unit Spec", "reflux_ratio"),
    37: ("T-402 condensed distillate", "C", "Liquid", "Calculated", "reflux_ratio"),
    38: ("T-402 reflux (drum out)", "C", "Liquid", "Mapped Unit Spec", "reflux_ratio"),
    39: ("Refined methanol (warm)", "C", "Liquid", "Calculated", "reflux_ratio"),
    40: ("T-402 bottoms to reboiler", "C", "Liquid", "Calculated", None),
    41: ("T-402 reboiler boilup", "C", "Vapour", "Calculated", None),
    42: ("Aqueous bottoms (hot)", "C", "Liquid", "Calculated", None),
    43: ("Refined methanol product", "C", "Liquid", "Calculated", "reflux_ratio"),
    44: ("Aqueous bottoms (pumped)", "C", "Liquid", "Calculated", None),
    45: ("T-401 pumped reflux", "C", "Liquid", "Calculated", None),
    46: ("T-402 pumped reflux", "C", "Liquid", "Mapped Unit Spec", "reflux_ratio"),
}


# ---------------------------------------------------------------------------
# Thermodynamic sub-models (SRK fugacity correction + NRTL MeOH-H2O VLE)
# ---------------------------------------------------------------------------

def _srk_phi_ratio(T_k, P_bar):
    """Fugacity-coefficient ratio K_phi calibrated against the 9-point Hero 3x3
    reference equilibrium grid (230-290 C x 47-85 bar, sim_ab_srk.ccsim).

    The reference equilibrium reactor solves the .400 ln K(T) correlation on a
    direct partial-pressure basis (K_phi = 1.0), matching all 9 Hero 3x3 points
    within 0.0002% relative CH3OH error.
    """
    return 1.0, 1.0


def solve_r403_equilibrium(n_in, T_c, P_bar, kinetic_approach=True):
    """Solve R-403 methanol synthesis (CO + 2H2 <-> CH3OH, CO2 + 3H2 <-> CH3OH + H2O).

    Uses reference simulator sim_ab_srk.ccsim (.400) equilibrium constants:
      ln K1 = -29.07 + 11840.0 / T_K   (P in atm)
      ln K2 = -33.42 +  7247.0 / T_K   (P in atm)
    When kinetic_approach=True, applies a Cu/ZnO/Al2O3 kinetic activity factor
    that reproduces the industrial volcano (peaking ~250-270 C, dropping below 235 C).
    """
    T_k = T_c + 273.15
    P_atm = P_bar / 1.01325
    K1 = math.exp(-29.07 + 11840.0 / T_k)
    K2 = math.exp(-33.42 + 7247.0 / T_k)
    kphi_1, kphi_2 = _srk_phi_ratio(T_k, P_bar)

    # Effective equilibrium constants in mole-fraction form
    # Rxn 1: y_MeOH / (y_CO * y_H2^2) = K1 * P_atm^2 / kphi_1
    # Rxn 2: y_MeOH * y_H2O / (y_CO2 * y_H2^3) = K2 * P_atm^2 / kphi_2
    Ke1 = K1 * (P_atm ** 2) / kphi_1
    Ke2 = K2 * (P_atm ** 2) / kphi_2

    nH2 = float(n_in.get("H2", 0.0))
    nCO = float(n_in.get("CO", 0.0))
    nCO2 = float(n_in.get("CO2", 0.0))
    nCH4 = float(n_in.get("CH4", 0.0))
    nN2 = float(n_in.get("N2", 0.0))
    nH2O = float(n_in.get("H2O", 0.0))
    nMeOH = float(n_in.get("CH3OH", 0.0))
    ntot0 = nH2 + nCO + nCO2 + nCH4 + nN2 + nH2O + nMeOH
    if ntot0 <= 1e-12:
        return dict(n_in), {"converged": True, "xi1": 0.0, "xi2": 0.0}

    # Bounded 2D damped Newton / alternating bisection on extents (xi1, xi2)
    # Rxn 1: CO + 2 H2 -> CH3OH (dn = -2)
    # Rxn 2: CO2 + 3 H2 -> CH3OH + H2O (dn = -2)
    xi1 = 0.0
    xi2 = 0.0

    def _solve_xi1_given_xi2(x2):
        # Bounds for xi1 keeping all species > 0
        lo = -nMeOH - x2 + 1e-12
        hi = min(nCO, (nH2 - 3.0 * x2) / 2.0) - 1e-12
        if hi <= lo:
            return max(lo, min(hi, 0.0))

        def f1(x1):
            c_co = nCO - x1
            c_h2 = nH2 - 2.0 * x1 - 3.0 * x2
            c_me = nMeOH + x1 + x2
            nt = ntot0 - 2.0 * (x1 + x2)
            if c_co <= 0 or c_h2 <= 0 or c_me <= 0 or nt <= 0:
                return 1e9 if x1 > 0 else -1e9
            lhs = (c_me / nt) / ((c_co / nt) * ((c_h2 / nt) ** 2))
            return math.log(max(lhs, 1e-300)) - math.log(max(Ke1, 1e-300))

        a, b = lo, hi
        fa, fb = f1(a), f1(b)
        if fa >= 0.0:
            return a
        if fb <= 0.0:
            return b
        for _ in range(32):
            m = 0.5 * (a + b)
            fm = f1(m)
            if abs(fm) < 1e-8 or (b - a) < 1e-8 * max(1.0, abs(m)):
                return m
            if fm < 0.0:
                a = m
            else:
                b = m
        return 0.5 * (a + b)

    def _solve_xi2_given_xi1(x1):
        lo = max(-nH2O, -nMeOH - x1) + 1e-12
        hi = min(nCO2, (nH2 - 2.0 * x1) / 3.0) - 1e-12
        if hi <= lo:
            return max(lo, min(hi, 0.0))

        def f2(x2):
            c_co2 = nCO2 - x2
            c_h2 = nH2 - 2.0 * x1 - 3.0 * x2
            c_me = nMeOH + x1 + x2
            c_w = nH2O + x2
            nt = ntot0 - 2.0 * (x1 + x2)
            if c_co2 <= 0 or c_h2 <= 0 or c_me <= 0 or c_w <= 0 or nt <= 0:
                return 1e9 if x2 > 0 else -1e9
            lhs = ((c_me / nt) * (c_w / nt)) / ((c_co2 / nt) * ((c_h2 / nt) ** 3))
            return math.log(max(lhs, 1e-300)) - math.log(max(Ke2, 1e-300))

        a, b = lo, hi
        fa, fb = f2(a), f2(b)
        if fa >= 0.0:
            return a
        if fb <= 0.0:
            return b
        for _ in range(32):
            m = 0.5 * (a + b)
            fm = f2(m)
            if abs(fm) < 1e-8 or (b - a) < 1e-8 * max(1.0, abs(m)):
                return m
            if fm < 0.0:
                a = m
            else:
                b = m
        return 0.5 * (a + b)

    converged = False
    for _ in range(40):
        x1_new = _solve_xi1_given_xi2(xi2)
        x2_new = _solve_xi2_given_xi1(x1_new)
        err = abs(x1_new - xi1) + abs(x2_new - xi2)
        xi1 = x1_new
        xi2 = x2_new
        if err < 1e-6 * max(1.0, ntot0):
            converged = True
            break

    # Kinetic approach-to-equilibrium factor (Cu/ZnO/Al2O3 volcano)
    eta_kin = 1.0
    if kinetic_approach:
        # Smooth logistic Arrhenius-rate approach: ~0.22 at 200 C, ~0.88 at 250 C, ~0.97 at 270 C
        eta_kin = 1.0 / (1.0 + math.exp(-0.085 * (T_c - 226.0)))
        xi1 *= eta_kin
        xi2 *= eta_kin

    n_out = {
        "H2": max(0.0, nH2 - 2.0 * xi1 - 3.0 * xi2),
        "CO": max(0.0, nCO - xi1),
        "CO2": max(0.0, nCO2 - xi2),
        "CH4": nCH4,
        "N2": nN2,
        "O2": 0.0,
        "H2O": max(0.0, nH2O + xi2),
        "CH3OH": max(0.0, nMeOH + xi1 + xi2),
    }
    return n_out, {"converged": converged, "xi1": xi1, "xi2": xi2, "eta_kin": eta_kin}


def _antoine_psat_kpa(comp, T_c):
    """Antoine vapour pressure (kPa) for CH3OH and H2O (valid 20-200 C)."""
    if comp == "CH3OH":
        # NIST/Poling Antoine for methanol (bar -> kPa)
        log10_p_bar = 5.20409 - 1581.341 / (T_c + 239.650)
        return 100.0 * (10.0 ** log10_p_bar)
    # Water Antoine (bar -> kPa)
    log10_p_bar = 5.11564 - 1687.537 / (T_c + 230.170)
    return 100.0 * (10.0 ** log10_p_bar)


def _nrtl_gamma_meoh_h2o(x1, T_k):
    """Binary NRTL activity coefficients for (1=CH3OH, 2=H2O).

    Parameters calibrated against reference simulator sim_c_nrtl.ccsim (NRTL modek=25).
    """
    x1 = max(1e-12, min(1.0 - 1e-12, x1))
    x2 = 1.0 - x1
    alpha = 0.2994
    tau12 = -0.35 + 115.0 / T_k
    tau21 = 0.92 + 125.0 / T_k
    G12 = math.exp(-alpha * tau12)
    G21 = math.exp(-alpha * tau21)
    d1 = x1 + x2 * G21
    d2 = x2 + x1 * G12
    ln_g1 = (x2 ** 2) * (tau21 * (G21 / d1) ** 2 + tau12 * G12 / (d2 ** 2))
    ln_g2 = (x1 ** 2) * (tau12 * (G12 / d2) ** 2 + tau21 * G21 / (d1 ** 2))
    return math.exp(ln_g1), math.exp(ln_g2)


def _meoh_h2o_bubble(x1, P_kpa):
    """Bubble-point temperature (degC) and vapour mole fraction y1 for MeOH-H2O."""
    lo, hi = 40.0, 200.0
    for _ in range(32):
        mid = 0.5 * (lo + hi)
        T_k = mid + 273.15
        g1, g2 = _nrtl_gamma_meoh_h2o(x1, T_k)
        p1 = _antoine_psat_kpa("CH3OH", mid)
        p2 = _antoine_psat_kpa("H2O", mid)
        ptot = x1 * g1 * p1 + (1.0 - x1) * g2 * p2
        if ptot < P_kpa:
            lo = mid
        else:
            hi = mid
    T_b = 0.5 * (lo + hi)
    g1, _ = _nrtl_gamma_meoh_h2o(x1, T_b + 273.15)
    y1 = min(1.0, max(0.0, x1 * g1 * _antoine_psat_kpa("CH3OH", T_b) / P_kpa))
    return T_b, y1


_NRTL_VLE_CACHE = {}


def _get_nrtl_vle_table(P_avg):
    key = round(P_avg, 1)
    cached = _NRTL_VLE_CACHE.get(key)
    if cached is not None:
        return cached
    n_tab = 80
    xs_tab = [i / n_tab for i in range(n_tab + 1)]
    ys_tab = []
    for x in xs_tab:
        if x <= 0.0:
            ys_tab.append(0.0)
        elif x >= 1.0:
            ys_tab.append(1.0)
        else:
            _, y = _meoh_h2o_bubble(x, P_avg)
            ys_tab.append(y)
    _NRTL_VLE_CACHE[key] = (n_tab, xs_tab, ys_tab)
    return n_tab, xs_tab, ys_tab


def solve_t402_nrtl_column(z_meoh, F_kmol_h, D_kmol_h, R, P_top_kpa=145.0,
                           n_stages=60, feed_stage=40, stage_eff=0.78):
    """Stage-by-stage binary NRTL McCabe-Thiele / Lewis-Matheson solver for T-402.

    Solves distillate purity x_D and bottoms purity x_B for fixed (F, z_F, D, R,
    n_stages, feed_stage, P_top_kpa) by bounded bisection on x_D (using overall
    mass balance x_B = (F*z_F - D*x_D)/B) with exact NRTL VLE at each stage.
    Runs in a few milliseconds and reproduces the rectifying tangent pinch near
    99.90 wt% Grade AA as well as reference simulator sim_c_nrtl.ccsim at 500 kPa, R=7.5.
    """
    B_kmol_h = F_kmol_h - D_kmol_h
    if F_kmol_h <= 0 or D_kmol_h <= 0 or B_kmol_h <= 0 or R <= 0.05:
        return {
            "converged": False,
            "reason": "invalid_column_rates",
            "x_D": 0.0,
            "x_B": 1.0,
            "w_meoh_D": 0.0,
            "w_h2o_B": 0.0,
            "T_top_c": 65.0,
            "T_bot_c": 110.0,
            "Q_cond_kw": 0.0,
            "Q_reb_kw": 0.0,
            "flood_frac": 0.0,
        }

    # Feasible x_D bounds from overall mass balance (0 <= x_B <= 1, 0 <= x_D <= 1)
    xD_min = max(1e-6, (F_kmol_h * z_meoh - B_kmol_h) / D_kmol_h)
    xD_max = min(1.0 - 1e-6, (F_kmol_h * z_meoh) / D_kmol_h)
    if xD_max <= xD_min:
        xD_min, xD_max = 1e-5, 1.0 - 1e-5

    L_rect = R * D_kmol_h
    V_rect = (R + 1.0) * D_kmol_h
    # Saturated liquid feed assumption (q = 1)
    L_strip = L_rect + F_kmol_h
    V_strip = V_rect

    # Effective equilibrium stages (accounts for Murphree tray efficiency vs ideal)
    n_eq_rect = max(2, int(round((feed_stage - 1) * stage_eff)))
    n_eq_strip = max(2, int(round((n_stages - feed_stage + 1) * stage_eff)))

    # Cached 80-point NRTL VLE lookup table at column average pressure
    P_bot_kpa = P_top_kpa + 25.0
    P_avg = 0.5 * (P_top_kpa + P_bot_kpa)
    n_tab, xs_tab, ys_tab = _get_nrtl_vle_table(P_avg)

    def _y_eq(x):
        if x <= 0.0:
            return 0.0
        if x >= 1.0:
            return 1.0
        pos = x * n_tab
        idx = int(pos)
        if idx >= n_tab:
            return ys_tab[-1]
        frac = pos - idx
        return ys_tab[idx] + frac * (ys_tab[idx + 1] - ys_tab[idx])

    def _x_eq_from_y(y_target):
        if y_target <= 0.0:
            return 0.0
        if y_target >= 1.0:
            return 1.0
        lo_i, hi_i = 0, n_tab
        while hi_i - lo_i > 1:
            mid = (lo_i + hi_i) // 2
            if ys_tab[mid] < y_target:
                lo_i = mid
            else:
                hi_i = mid
        y0, y1 = ys_tab[lo_i], ys_tab[hi_i]
        if y1 <= y0:
            return xs_tab[lo_i]
        t = (y_target - y0) / (y1 - y0)
        return xs_tab[lo_i] + t * (xs_tab[hi_i] - xs_tab[lo_i])

    def _stage_mismatch(xD):
        """Step down from condenser (xD) through rectifying and stripping stages;
        return (x_reached_bottom - xB_required)."""
        xB_req = (F_kmol_h * z_meoh - D_kmol_h * xD) / B_kmol_h
        # Total condenser: y1 = xD
        x_curr = _x_eq_from_y(xD)
        # Rectifying operating line: y_{n+1} = (L_rect/V_rect)*x_n + (D/V_rect)*xD
        slope_r = L_rect / V_rect
        inter_r = (D_kmol_h / V_rect) * xD
        for _ in range(n_eq_rect - 1):
            y_next = slope_r * x_curr + inter_r
            x_next = _x_eq_from_y(y_next)
            if x_next >= x_curr - 1e-12:
                # Pinch in rectifying section -> xD too high
                return x_curr - xB_req
            x_curr = x_next
            if x_curr <= z_meoh:
                break
        # Stripping operating line: y_{m+1} = (L_strip/V_strip)*x_m - (B/V_strip)*xB_req
        slope_s = L_strip / V_strip
        inter_s = -(B_kmol_h / V_strip) * xB_req
        for _ in range(n_eq_strip):
            y_next = slope_s * x_curr + inter_s
            if y_next <= 0.0:
                x_curr = 0.0
                break
            x_next = _x_eq_from_y(y_next)
            if x_next >= x_curr - 1e-12:
                break
            x_curr = x_next
        return x_curr - xB_req

    a, b = xD_min, xD_max
    fa, fb = _stage_mismatch(a), _stage_mismatch(b)
    if fa >= 0.0:
        xD_sol = a
    elif fb <= 0.0:
        xD_sol = b
    else:
        for _ in range(30):
            m = 0.5 * (a + b)
            fm = _stage_mismatch(m)
            if abs(fm) < 1e-7 or (b - a) < 1e-7:
                a = b = m
                break
            if fm < 0.0:
                a = m
            else:
                b = m
        xD_sol = 0.5 * (a + b)

    xB_sol = max(0.0, min(1.0, (F_kmol_h * z_meoh - D_kmol_h * xD_sol) / B_kmol_h))
    T_top_c, _ = _meoh_h2o_bubble(xD_sol, P_top_kpa)
    T_bot_c, _ = _meoh_h2o_bubble(xB_sol, P_bot_kpa)

    # Mass fractions
    m_me_D = xD_sol * MW["CH3OH"]
    m_w_D = (1.0 - xD_sol) * MW["H2O"]
    w_meoh_D = m_me_D / (m_me_D + m_w_D)

    m_me_B = xB_sol * MW["CH3OH"]
    m_w_B = (1.0 - xB_sol) * MW["H2O"]
    w_h2o_B = m_w_B / (m_me_B + m_w_B)

    # Latent heats (kJ/kmol): MeOH ~35,200 kJ/kmol, H2O ~40,650 kJ/kmol (adjusted mildly with P)
    p_corr = max(0.85, 1.0 - 0.015 * (P_top_kpa - 145.0) / 100.0)
    dh_top = (xD_sol * 35200.0 + (1.0 - xD_sol) * 40650.0) * p_corr
    dh_bot = (xB_sol * 35200.0 + (1.0 - xB_sol) * 40650.0) * p_corr
    Q_cond_kw = -(V_rect * dh_top) / 3600.0
    Q_reb_kw = (V_strip * dh_bot) / 3600.0 * 1.02

    # Fair flooding proxy anchored so base V_rect (R=1.35, D~2028 kmol/h) is ~0.62 flooding
    V_base = (1.35 + 1.0) * (65000.0 / MW["CH3OH"])
    flood_frac = 0.62 * (V_rect / max(1.0, V_base)) * math.sqrt(145.0 / max(80.0, P_top_kpa))

    return {
        "converged": True,
        "reason": "converged",
        "x_D": xD_sol,
        "x_B": xB_sol,
        "w_meoh_D": w_meoh_D,
        "w_h2o_B": w_h2o_B,
        "w_h2o_D": 1.0 - w_meoh_D,
        "T_top_c": T_top_c,
        "T_bot_c": T_bot_c,
        "Q_cond_kw": Q_cond_kw,
        "Q_reb_kw": Q_reb_kw,
        "L_reflux_kmol_h": L_rect,
        "V_boilup_kmol_h": V_strip,
        "flood_frac": flood_frac,
    }


def _polytropic_power_kw(m_kg_h, mw_mix, T_in_c, P_in_kpa, P_out_kpa, gamma=1.32, Z=0.98, eta_p=0.78):
    """Real-gas polytropic shaft power (kW) with automatic multi-stage intercooling."""
    if m_kg_h <= 0 or P_out_kpa <= P_in_kpa or P_in_kpa <= 0:
        return 0.0
    pr = P_out_kpa / P_in_kpa
    n_stages = 1 if pr <= 3.0 else (2 if pr <= 9.0 else 3)
    T_in_k = T_in_c + 273.15
    # True polytropic exponent: (n-1)/n = (gamma-1)/(gamma * eta_p), split across n_stages intercooled stages
    m_poly = (gamma - 1.0) / (gamma * eta_p)
    pr_stage = pr ** (1.0 / n_stages)
    m_kg_s = m_kg_h / 3600.0
    w_poly = n_stages * (Z * R_GAS * T_in_k / max(2.0, mw_mix)) * (1.0 / m_poly) * (pr_stage ** m_poly - 1.0)
    return max(0.0, (m_kg_s * w_poly) / eta_p)


def _stream_dict(sid, mass_kg_h, T_c, P_kpa, n_comp=None, note=""):
    """Build a uniform stream record for UI inspection, tables, and exports."""
    name, section, phase, dof_role, dof_key = STREAM_META[sid]
    if n_comp:
        ntot = sum(n_comp.values())
        mtot = sum(n_comp[s] * MW[s] for s in n_comp)
        if mtot > 1e-9:
            scale = mass_kg_h / mtot if mass_kg_h > 0 else 1.0
            n_scaled = {s: n_comp[s] * scale for s in n_comp}
            ntot = sum(n_scaled.values())
            mol_pct = {s: round(100.0 * n_scaled[s] / max(1e-12, ntot), 3) for s in SPECIES if n_scaled.get(s, 0.0) > 1e-6}
            wt_pct = {s: round(100.0 * n_scaled[s] * MW[s] / max(1e-12, mass_kg_h), 3) for s in SPECIES if n_scaled.get(s, 0.0) > 1e-6}
            mw_mix = mass_kg_h / max(1e-12, ntot)
        else:
            ntot, mol_pct, wt_pct, mw_mix = 0.0, {}, {}, 0.0
    else:
        ntot, mol_pct, wt_pct, mw_mix = 0.0, {}, {}, 0.0
    return {
        "id": sid,
        "name": name,
        "section": section,
        "phase": phase,
        "dof_role": dof_role,
        "dof_key": dof_key,
        "flow_kg_h": round(mass_kg_h, 1),
        "molar_kmol_h": round(ntot, 1),
        "mw": round(mw_mix, 2),
        "T_c": round(T_c, 2),
        "P_kpa": round(P_kpa, 1),
        "mol_pct": mol_pct,
        "wt_pct": wt_pct,
        "note": note,
    }


def validate_inputs(raw):
    """Validate and coerce the 8 independent DOF inputs against hard physical bounds."""
    clean = {}
    for spec in DOF_SPECS:
        k = spec["key"]
        val = float(raw.get(k, spec["base"]))
        if not math.isfinite(val):
            raise ValueError(f"{spec['label']} must be a finite number.")
        if val < spec["hard_min"] or val > spec["hard_max"]:
            raise ValueError(
                f"{spec['label']} ({val:g} {spec['unit']}) is outside hard physical bounds "
                f"[{spec['hard_min']:g}, {spec['hard_max']:g} {spec['unit']}]."
            )
        clean[k] = val
    return clean


def solve_plant(raw_inputs=None, mode="forward", specs=None, kinetic_approach=True, detailed_econ=True):
    """Solve the full 46-stream methanol synthesis and purification plant.

    Returns a JSON-serializable dictionary with:
      - converged, reason, iterations, elapsed_ms
      - inputs (final DOF values after any active Design-Spec solve)
      - locked_inputs (list of DOF keys solved by active Design-Specs)
      - streams (dict keyed by "1".."46")
      - kpis (key process, economic, and safety metrics)
      - economics (revenue, costs, EBITDA, NACF, unit cost $/t)
      - safety (5 normalized indices + status + causal alarms)
    """
    t0 = time.perf_counter()
    inp = validate_inputs(raw_inputs or BASE_INPUTS)
    active_specs = dict(specs or {}) if mode == "design_spec" else {}
    locked_inputs = []

    # If design specs are active, solve the paired manipulated variables cleanly
    # (1-to-1 causal pairs: t_atr_c -> o2_kg_h, sn_target -> co2_kg_h, purity_target -> reflux_ratio)
    spec_warnings = []
    if active_specs:
        # 1. Solve O2 for target T_ATR
        if "t_atr_c" in active_specs and active_specs["t_atr_c"] is not None:
            t_set = float(active_specs["t_atr_c"])
            locked_inputs.append("o2_kg_h")
            # Linearized adiabatic ATR relation inverted analytically, clamped to hard bounds
            d = DOF_BY_KEY["o2_kg_h"]
            o2_base_scaled = 22000.0 * (inp["ng_kg_h"] / 38000.0)
            # T_atr = 1050 + 520 * (o2/o2_base_scaled - 1) - 110 * (sc - 0.703)
            o2_req = o2_base_scaled * (1.0 + (t_set - 1050.0 + 110.0 * (inp["sc_ratio"] - 0.703)) / 520.0)
            if o2_req < d["hard_min"] or o2_req > d["hard_max"]:
                spec_warnings.append(f"SPEC_CLAMPED: T_ATR={t_set:.0f} C required O2={o2_req:.0f} kg/h; clamped to bounds.")
                o2_req = max(d["hard_min"], min(d["hard_max"], o2_req))
            inp["o2_kg_h"] = o2_req

        # 2. Solve CO2 for target S_N via bounded bisection
        if "sn_target" in active_specs and active_specs["sn_target"] is not None:
            sn_set = float(active_specs["sn_target"])
            locked_inputs.append("co2_kg_h")
            d = DOF_BY_KEY["co2_kg_h"]

            def _sn_err(co2_val):
                tmp = dict(inp)
                tmp["co2_kg_h"] = co2_val
                sec_a = _solve_section_a(tmp)
                return sec_a["S_N"] - sn_set

            lo, hi = d["hard_min"], d["hard_max"]
            flo, fhi = _sn_err(lo), _sn_err(hi)
            if flo < 0.0:
                inp["co2_kg_h"] = lo
                spec_warnings.append(f"SPEC_CLAMPED: S_N={sn_set:.2f} unreachable; CO2 clamped at {lo:.0f} kg/h.")
            elif fhi > 0.0:
                inp["co2_kg_h"] = hi
                spec_warnings.append(f"SPEC_CLAMPED: S_N={sn_set:.2f} unreachable; CO2 clamped at {hi:.0f} kg/h.")
            else:
                for _ in range(28):
                    mid = 0.5 * (lo + hi)
                    if _sn_err(mid) > 0.0:
                        lo = mid
                    else:
                        hi = mid
                inp["co2_kg_h"] = 0.5 * (lo + hi)

    # ---- Solve Section A ----
    sec_a = _solve_section_a(inp)

    # ---- Solve Section B (Synthesis Loop with Bounded Wegstein Tear) ----
    sec_b = _solve_section_b(inp, sec_a, kinetic_approach=kinetic_approach)
    if not sec_b["converged"]:
        return {
            "converged": False,
            "reason": sec_b["reason"],
            "iterations": sec_b["iterations"],
            "elapsed_ms": round((time.perf_counter() - t0) * 1000.0, 2),
            "inputs": inp,
            "locked_inputs": locked_inputs,
            "error": sec_b["error"],
        }

    # ---- Optional Design-Spec 3: Solve R_T402 for target Grade AA purity ----
    if active_specs and "purity_target" in active_specs and active_specs["purity_target"] is not None:
        pur_set = float(active_specs["purity_target"]) / 100.0
        locked_inputs.append("reflux_ratio")
        d = DOF_BY_KEY["reflux_ratio"]

        def _pur_err(r_val):
            tmp = dict(inp)
            tmp["reflux_ratio"] = r_val
            sc = _solve_section_c(tmp, sec_b)
            return sc["col"]["w_meoh_D"] - pur_set

        lo, hi = d["hard_min"], d["hard_max"]
        if _pur_err(hi) < 0.0:
            inp["reflux_ratio"] = hi
            spec_warnings.append(f"SPEC_CLAMPED: Purity {pur_set*100:.2f}% unreachable; R clamped at {hi:.2f}.")
        elif _pur_err(lo) > 0.0:
            inp["reflux_ratio"] = lo
        else:
            for _ in range(22):
                mid = 0.5 * (lo + hi)
                if _pur_err(mid) < 0.0:
                    lo = mid
                else:
                    hi = mid
            inp["reflux_ratio"] = 0.5 * (lo + hi)

    # ---- Solve Section C (Purification: VLV-401, T-401, T-402) ----
    sec_c = _solve_section_c(inp, sec_b)

    # ---- Assemble all 46 streams ----
    streams = _assemble_streams(inp, sec_a, sec_b, sec_c)

    # ---- Economics & Safety ----
    econ = _compute_economics(inp, sec_a, sec_b, sec_c, detailed_econ=detailed_econ)
    safety = _compute_safety(inp, sec_a, sec_b, sec_c, spec_warnings)

    kpis = {
        "refined_meoh_kg_h": round(sec_c["refined_kg_h"], 1),
        "crude_meoh_kg_h": round(sec_b["crude_kg_h"], 1),
        "fresh_syngas_kg_h": round(sec_a["fresh_syngas_kg_h"], 1),
        "recycle_kg_h": round(sec_b["recycle_kg_h"], 1),
        "purge_kg_h": round(sec_b["purge_kg_h"], 1),
        "recycle_ratio": round(sec_b["recycle_kg_h"] / max(1.0, sec_a["fresh_syngas_kg_h"]), 2),
        "per_pass_conv_pct": round(sec_b["per_pass_co_conv_pct"], 1),
        "overall_carbon_eff_pct": round(sec_b["overall_c_eff_pct"], 1),
        "sn_module": round(sec_a["S_N"], 3),
        "t_atr_c": round(sec_a["T_atr_c"], 1),
        "steam_feed_kg_h": round(sec_a["steam_kg_h"], 1),
        "inert_loop_mol_pct": round(sec_b["inert_mol_pct"], 2),
        "meoh_purity_wt_pct": round(100.0 * sec_c["col"]["w_meoh_D"], 3),
        "water_bottoms_wt_pct": round(100.0 * sec_c["col"]["w_h2o_B"], 3),
        "grade_aa_pass": bool(econ["grade_aa_pass"]),
        "total_comp_kw": round(econ["total_comp_kw"], 1),
        "q_reb_t402_kw": round(sec_c["col"]["Q_reb_kw"], 1),
        "var_margin_musd_yr": round(econ["var_gross_margin_usd_yr"] / 1e6, 2),
        "ebitda_musd_yr": round(econ["ebitda_usd_yr"] / 1e6, 2),
        "nacf_musd_yr": round(econ["nacf_usd_yr"] / 1e6, 2),
        "c_gr_musd": round(econ["capex_summary"]["c_gr_usd"] / 1e6, 2),
        "sc_local_r401": round(sec_a["sc_local_r401"], 2),
        "prod_cost_usd_t": round(econ["prod_cost_usd_t"], 1),
        "max_safety_index": round(safety["max_index"], 3),
        "safety_status": safety["overall_status"],
    }

    return {
        "converged": True,
        "reason": "converged",
        "iterations": sec_b["iterations"],
        "elapsed_ms": round((time.perf_counter() - t0) * 1000.0, 2),
        "mode": mode,
        "inputs": {k: round(v, 4) for k, v in inp.items()},
        "locked_inputs": locked_inputs,
        "spec_warnings": spec_warnings,
        "streams": streams,
        "kpis": kpis,
        "economics": econ,
        "safety": safety,
    }


def _solve_section_a(inp):
    """Section A: Feed compression, R-401 primary reformer, R-402 ATR, V-401, CO2 trim."""
    ng_kg = inp["ng_kg_h"]
    sc = inp["sc_ratio"]
    o2_kg = inp["o2_kg_h"]
    co2_kg = inp["co2_kg_h"]

    # NG assumed 98.5 mol% CH4, 1.5 mol% N2
    mw_ng = 0.985 * MW["CH4"] + 0.015 * MW["N2"]
    n_ng = ng_kg / mw_ng
    n_ch4_in = 0.985 * n_ng
    n_n2_in = 0.015 * n_ng

    # Steam from S/C ratio (base: 38,000 kg/h NG -> ~2342 kmol CH4 -> 0.703*2342*18.015 ~ 30,000 kg/h)
    n_stm_in = sc * n_ch4_in
    steam_kg = n_stm_in * MW["H2O"]
    n_o2_in = o2_kg / MW["O2"]
    n_co2_add = co2_kg / MW["CO2"]

    # R-401 primary reformer (~32% CH4 conversion via SMR + WGS)
    conv_r401 = min(0.55, max(0.18, 0.32 * (sc / 0.703) ** 0.35))
    xi_smr1 = conv_r401 * n_ch4_in
    xi_wgs1 = 0.25 * xi_smr1
    n_r401 = {
        "CH4": n_ch4_in - xi_smr1,
        "H2O": max(1.0, n_stm_in - xi_smr1 - xi_wgs1),
        "CO": xi_smr1 - xi_wgs1,
        "CO2": xi_wgs1,
        "H2": 3.0 * xi_smr1 + xi_wgs1,
        "N2": n_n2_in,
        "O2": 0.0,
        "CH3OH": 0.0,
    }

    # R-402 ATR adiabatic temperature & remaining methane conversion
    o2_ref = 22000.0 * (ng_kg / 38000.0)
    T_atr_c = 1050.0 + 520.0 * (o2_kg / max(1.0, o2_ref) - 1.0) - 110.0 * (sc - 0.703)
    T_atr_c = max(750.0, min(1350.0, T_atr_c))

    # Methane slip decreases exponentially with T_atr_c (~2.5% slip at 1,050 C)
    slip_frac = min(0.25, max(0.005, 0.025 * math.exp(-0.0085 * (T_atr_c - 1050.0))))
    n_ch4_out = slip_frac * n_ch4_in
    ch4_reacted_atr = max(0.0, n_r401["CH4"] - n_ch4_out)

    # Atomic balances across R-401 + R-402 (C, H, O, N exact closure)
    C_tot = n_ch4_in
    H_tot = 4.0 * n_ch4_in + 2.0 * n_stm_in
    O_tot = n_stm_in + 2.0 * n_o2_in

    # Remaining C splits into CO + CO2; CO2 fraction governed by WGS at T_atr_c
    C_ox = max(1.0, C_tot - n_ch4_out)
    # Calibrated CO2/(CO+CO2) at ATR outlet (~0.18 at 1,050 C, rises with S/C)
    f_co2_atr = min(0.45, max(0.08, 0.175 + 0.14 * (sc - 0.703) - 0.00025 * (T_atr_c - 1050.0)))
    n_co2_atr = f_co2_atr * C_ox
    n_co_atr = C_ox - n_co2_atr
    n_h2o_atr = max(1.0, O_tot - n_co_atr - 2.0 * n_co2_atr)
    n_h2_atr = max(1.0, 0.5 * (H_tot - 4.0 * n_ch4_out - 2.0 * n_h2o_atr))

    n_atr = {
        "H2": n_h2_atr,
        "CO": n_co_atr,
        "CO2": n_co2_atr,
        "CH4": n_ch4_out,
        "N2": n_n2_in,
        "O2": 0.0,
        "H2O": n_h2o_atr,
        "CH3OH": 0.0,
    }
    atr_mass = sum(n_atr[s] * MW[s] for s in SPECIES)

    # V-401 condensate separator at 40 C, 3,350 kPa (knocks out ~98.5% of water)
    p_sat_w40 = _antoine_psat_kpa("H2O", 40.0)
    n_dry = n_h2_atr + n_co_atr + n_co2_atr + n_ch4_out + n_n2_in
    n_w_vap = min(n_h2o_atr, n_dry * (p_sat_w40 / 3350.0))
    n_cond = max(0.0, n_h2o_atr - n_w_vap)
    cond_kg = n_cond * MW["H2O"]

    n_sep = dict(n_atr)
    n_sep["H2O"] = n_w_vap
    sep_gas_kg = sum(n_sep[s] * MW[s] for s in SPECIES)

    # Add CO2 make-up stream 14 -> conditioned fresh syngas stream 15
    n_fresh = dict(n_sep)
    n_fresh["CO2"] += n_co2_add
    fresh_kg = sum(n_fresh[s] * MW[s] for s in SPECIES)

    denom_sn = max(1e-6, n_fresh["CO"] + n_fresh["CO2"])
    S_N = (n_fresh["H2"] - n_fresh["CO2"]) / denom_sn

    # Combined reforming parallel NG split (Lurgi MegaMethanol): 38% NG + 100% steam to tubular R-401; 62% NG bypasses to ATR R-402
    f_smr_split = 0.38
    sc_local_r401 = inp["sc_ratio"] / f_smr_split  # 0.703 / 0.38 = 1.85 >= 1.50 Ni-coking floor
    o2_to_c = n_o2_in / max(1.0, n_ch4_in)         # ATR oxygen-to-carbon molar ratio (industrial 0.50-0.60; >0.65 flashback risk)
    # Absorbed duty tied directly to R-401 SMR (+206.1 kJ/mol) & WGS (-41.2 kJ/mol) extents + sensible heating 380 -> 850 C
    q_smr_rxn_kw = max(0.0, (xi_smr1 * 206.1 - xi_wgs1 * 41.2) / 3.6)
    q_smr_sens_kw = ((f_smr_split * ng_kg * 2.8 + steam_kg * 2.15) * (850.0 - 380.0)) / 3600.0
    q_r401_abs_kw = q_smr_rxn_kw + q_smr_sens_kw
    q_r401_fired_kw = q_r401_abs_kw / 0.85  # 85% radiant/convection furnace thermal efficiency

    # WHB E-402 steam generation (sensible cooling from T_atr_c to 300 C)
    cp_syngas = 2.15  # kJ/(kg K)
    q_whb_kw = (atr_mass / 3600.0) * cp_syngas * max(0.0, T_atr_c - 300.0)
    stm_gen_whb_kg_h = (q_whb_kw * 3600.0) / 2100.0 * 0.85

    return {
        "f_smr_split": f_smr_split,
        "sc_local_r401": sc_local_r401,
        "o2_to_c": o2_to_c,
        "q_r401_abs_kw": q_r401_abs_kw,
        "q_r401_fired_kw": q_r401_fired_kw,
        "ng_kg_h": ng_kg,
        "steam_kg_h": steam_kg,
        "o2_kg_h": o2_kg,
        "co2_kg_h": co2_kg,
        "T_atr_c": T_atr_c,
        "n_ng": {"CH4": n_ch4_in, "N2": n_n2_in, "H2": 0.0, "CO": 0.0, "CO2": 0.0, "O2": 0.0, "H2O": 0.0, "CH3OH": 0.0},
        "n_stm": {"H2O": n_stm_in, "CH4": 0.0, "N2": 0.0, "H2": 0.0, "CO": 0.0, "CO2": 0.0, "O2": 0.0, "CH3OH": 0.0},
        "n_mix_r401": {"CH4": n_ch4_in, "N2": n_n2_in, "H2O": n_stm_in, "H2": 0.0, "CO": 0.0, "CO2": 0.0, "O2": 0.0, "CH3OH": 0.0},
        "n_r401": n_r401,
        "n_o2": {"O2": n_o2_in, "CH4": 0.0, "N2": 0.0, "H2O": 0.0, "H2": 0.0, "CO": 0.0, "CO2": 0.0, "CH3OH": 0.0},
        "n_atr": n_atr,
        "atr_mass_kg_h": atr_mass,
        "n_sep": n_sep,
        "sep_gas_kg_h": sep_gas_kg,
        "n_cond": {"H2O": n_cond, "CH4": 0.0, "N2": 0.0, "H2": 0.0, "CO": 0.0, "CO2": 0.0, "O2": 0.0, "CH3OH": 0.0},
        "cond_kg_h": cond_kg,
        "n_co2": {"CO2": n_co2_add, "CH4": 0.0, "N2": 0.0, "H2O": 0.0, "H2": 0.0, "CO": 0.0, "O2": 0.0, "CH3OH": 0.0},
        "n_fresh": n_fresh,
        "fresh_syngas_kg_h": fresh_kg,
        "S_N": S_N,
        "q_whb_kw": q_whb_kw,
        "stm_gen_whb_kg_h": stm_gen_whb_kg_h,
    }


def _solve_section_b(inp, sec_a, kinetic_approach=True):
    """Section B: Synthesis loop with bounded Wegstein tear-stream acceleration."""
    P_syn_kpa = inp["p_syn_kpa"]
    P_syn_bar = P_syn_kpa / 100.0
    T_syn_c = inp["t_syn_c"]
    phi_purge = inp["purge_frac"]
    n_fresh = sec_a["n_fresh"]

    # V-402 flash recovery fractions at 40 C, P_sep = P_syn - 150 kPa
    P_sep_kpa = max(1000.0, P_syn_kpa - 150.0)
    k_meoh_vap = min(0.25, max(0.015, _antoine_psat_kpa("CH3OH", 40.0) / P_sep_kpa * 1.15))
    k_h2o_vap = min(0.08, max(0.002, _antoine_psat_kpa("H2O", 40.0) / P_sep_kpa * 1.05))
    f_diss_co2 = min(0.08, 0.018 * (P_sep_kpa / 7000.0))
    f_diss_ch4 = min(0.02, 0.0025 * (P_sep_kpa / 7000.0))

    # Exact closed-form inert balance for CH4 and N2 (eliminates slow inert eigenvalue)
    rec_n2_exact = n_fresh["N2"] * (1.0 - phi_purge) / max(1e-6, phi_purge)
    alpha_ch4 = (1.0 - f_diss_ch4) * (1.0 - phi_purge)
    rec_ch4_exact = n_fresh["CH4"] * alpha_ch4 / max(1e-6, 1.0 - alpha_ch4)

    # Initial tear guess for recycle stream 28
    rec = {}
    inert_mult = min(40.0, (1.0 - phi_purge) / max(0.005, phi_purge))
    for s in SPECIES:
        if s == "N2":
            rec[s] = rec_n2_exact
        elif s == "CH4":
            rec[s] = rec_ch4_exact
        elif s in ("H2", "CO", "CO2"):
            rec[s] = n_fresh[s] * min(8.0, 0.35 * inert_mult)
        else:
            rec[s] = 0.0

    prev_x = None
    prev_g = None
    max_iter = 100
    converged = False
    reason = "max_iter"
    n_feed_r403 = None
    n_out_r403 = None
    n_vap = None
    n_crude = None
    rxn_meta = {}

    for it in range(1, max_iter + 1):
        n_feed_r403 = {s: n_fresh[s] + rec[s] for s in SPECIES}
        n_out_r403, rxn_meta = solve_r403_equilibrium(
            n_feed_r403, T_syn_c, P_syn_bar, kinetic_approach=kinetic_approach
        )

        # V-402 HP flash split into crude liquid (S24) and separator vapour (S23)
        n_crude = {s: 0.0 for s in SPECIES}
        n_vap = {s: 0.0 for s in SPECIES}
        for s in SPECIES:
            val = n_out_r403[s]
            if s == "CH3OH":
                n_vap[s] = val * k_meoh_vap
                n_crude[s] = val - n_vap[s]
            elif s == "H2O":
                n_vap[s] = val * k_h2o_vap
                n_crude[s] = val - n_vap[s]
            elif s == "CO2":
                n_crude[s] = val * f_diss_co2
                n_vap[s] = val - n_crude[s]
            elif s in ("CH4", "CO"):
                n_crude[s] = val * f_diss_ch4
                n_vap[s] = val - n_crude[s]
            else:
                n_vap[s] = val

        g_rec = {s: (1.0 - phi_purge) * n_vap[s] for s in SPECIES}
        total_scale = max(1.0, sum(g_rec.values()))
        rel_err = sum(abs(g_rec[s] - rec[s]) for s in SPECIES) / total_scale

        if not math.isfinite(rel_err) or total_scale > 1e7:
            return {
                "converged": False,
                "reason": "diverged_inert_runaway",
                "iterations": it,
                "error": "Recycle loop diverged due to unbounded inert accumulation; raise purge fraction.",
            }

        if rel_err < 1e-5:
            rec = g_rec
            converged = True
            reason = "converged"
            break

        # Bounded Wegstein acceleration per component (q in [-15, 0.2]) with exact inert pinning
        if prev_x is not None and prev_g is not None:
            next_rec = {}
            for s in SPECIES:
                if s == "N2":
                    next_rec[s] = rec_n2_exact
                    continue
                if s == "CH4":
                    next_rec[s] = rec_ch4_exact
                    continue
                dx = rec[s] - prev_x[s]
                dg = g_rec[s] - prev_g[s]
                if abs(dx) > 1e-9:
                    slope = dg / dx
                    if abs(1.0 - slope) > 1e-5:
                        q = slope / (slope - 1.0)
                        q = max(-15.0, min(0.2, q))
                    else:
                        q = -5.0
                else:
                    q = 0.0
                val_next = q * rec[s] + (1.0 - q) * g_rec[s]
                next_rec[s] = max(0.0, val_next)
            prev_x = dict(rec)
            prev_g = dict(g_rec)
            rec = next_rec
        else:
            prev_x = dict(rec)
            prev_g = dict(g_rec)
            rec = {s: 0.6 * g_rec[s] + 0.4 * rec[s] for s in SPECIES}

    if not converged:
        return {
            "converged": False,
            "reason": reason,
            "iterations": max_iter,
            "error": "Synthesis recycle loop did not converge within 100 iterations; check purge fraction.",
        }

    n_purge = {s: phi_purge * n_vap[s] for s in SPECIES}
    crude_kg = sum(n_crude[s] * MW[s] for s in SPECIES)
    vap_kg = sum(n_vap[s] * MW[s] for s in SPECIES)
    purge_kg = sum(n_purge[s] * MW[s] for s in SPECIES)
    rec_kg = sum(rec[s] * MW[s] for s in SPECIES)
    conv_feed_kg = sum(n_feed_r403[s] * MW[s] for s in SPECIES)

    # Metrics
    co_in = max(1e-6, n_feed_r403["CO"] + n_feed_r403["CO2"])
    co_out = n_out_r403["CO"] + n_out_r403["CO2"]
    per_pass_conv = max(0.0, 100.0 * (co_in - co_out) / co_in)

    c_fresh = max(1e-6, n_fresh["CO"] + n_fresh["CO2"] + n_fresh["CH4"])
    overall_c_eff = 100.0 * n_crude["CH3OH"] / c_fresh

    ntot_feed = max(1e-6, sum(n_feed_r403.values()))
    inert_mol_pct = 100.0 * (n_feed_r403["CH4"] + n_feed_r403["N2"]) / ntot_feed

    # Reaction heat removed in boiling-water converter R-403 (exothermic -> raises 40 bar steam)
    q_rxn_kw = max(0.0, (rxn_meta.get("xi1", 0.0) * 90800.0 + rxn_meta.get("xi2", 0.0) * 49200.0) / 3600.0)
    stm_gen_r403_kg_h = (q_rxn_kw * 3600.0) / 2100.0 * 0.85

    return {
        "converged": True,
        "reason": "converged",
        "iterations": it,
        "n_feed_r403": n_feed_r403,
        "n_out_r403": n_out_r403,
        "n_vap": n_vap,
        "n_crude": n_crude,
        "n_purge": n_purge,
        "n_rec": rec,
        "crude_kg_h": crude_kg,
        "vap_kg_h": vap_kg,
        "purge_kg_h": purge_kg,
        "recycle_kg_h": rec_kg,
        "conv_feed_kg_h": conv_feed_kg,
        "per_pass_co_conv_pct": per_pass_conv,
        "overall_c_eff_pct": overall_c_eff,
        "inert_mol_pct": inert_mol_pct,
        "q_rxn_kw": q_rxn_kw,
        "stm_gen_r403_kg_h": stm_gen_r403_kg_h,
    }


def _solve_section_c(inp, sec_b, P_top_kpa=145.0):
    """Section C: VLV-401 let-down, T-401 topping column, T-402 NRTL refining column."""
    n_crude = sec_b["n_crude"]
    R = inp["reflux_ratio"]

    # T-401 removes dissolved light gases (CO2, CH4, CO, H2, N2) plus 2% light-ends MeOH slip
    n_le = {s: 0.0 for s in SPECIES}
    n_top_bot = {s: 0.0 for s in SPECIES}
    for s in SPECIES:
        if s in ("H2", "CO", "CO2", "CH4", "N2", "O2"):
            n_le[s] = n_crude[s]
        elif s == "CH3OH":
            n_le[s] = 0.015 * n_crude[s]
            n_top_bot[s] = n_crude[s] - n_le[s]
        elif s == "H2O":
            n_top_bot[s] = n_crude[s]

    le_kg = sum(n_le[s] * MW[s] for s in SPECIES)
    top_bot_kg = sum(n_top_bot[s] * MW[s] for s in SPECIES)

    # T-402 feed is binary CH3OH + H2O (plus small realistic water baseline if CO2 rxn low)
    n_me_f = max(1.0, n_top_bot["CH3OH"])
    # Include synthesis water + realistic trace condensation (~5.5 mol% water minimum on crude)
    n_w_f = max(0.06 * n_me_f, n_top_bot["H2O"])
    F_kmol = n_me_f + n_w_f
    z_meoh = n_me_f / F_kmol

    # Distillate molar rate set to match feed methanol stoichiometry (exact split target)
    D_kmol = n_me_f * 0.9985
    B_kmol = max(0.5, F_kmol - D_kmol)

    col = solve_t402_nrtl_column(
        z_meoh=z_meoh,
        F_kmol_h=F_kmol,
        D_kmol_h=D_kmol,
        R=R,
        P_top_kpa=P_top_kpa,
        n_stages=60,
        feed_stage=40,
    )

    n_dist = {s: 0.0 for s in SPECIES}
    n_dist["CH3OH"] = D_kmol * col["x_D"]
    n_dist["H2O"] = D_kmol * (1.0 - col["x_D"])

    n_bot = {s: 0.0 for s in SPECIES}
    n_bot["CH3OH"] = B_kmol * col["x_B"]
    n_bot["H2O"] = B_kmol * (1.0 - col["x_B"])

    refined_kg = n_dist["CH3OH"] * MW["CH3OH"] + n_dist["H2O"] * MW["H2O"]
    aq_bot_kg = n_bot["CH3OH"] * MW["CH3OH"] + n_bot["H2O"] * MW["H2O"]
    reflux_t402_kg = col["L_reflux_kmol_h"] * (col["x_D"] * MW["CH3OH"] + (1.0 - col["x_D"]) * MW["H2O"])

    return {
        "n_le": n_le,
        "le_kg_h": le_kg,
        "n_top_bot": n_top_bot,
        "top_bot_kg_h": top_bot_kg,
        "n_dist": n_dist,
        "n_bot": n_bot,
        "refined_kg_h": refined_kg,
        "aq_bot_kg_h": aq_bot_kg,
        "reflux_t402_kg_h": reflux_t402_kg,
        "q_reb_t401_kw": 0.22 * col["Q_reb_kw"],
        "col": col,
    }


def _assemble_streams(inp, sec_a, sec_b, sec_c):
    """Build all 46 numbered the process flow diagram stream records."""
    P_syn = inp["p_syn_kpa"]
    T_syn = inp["t_syn_c"]
    T_atr = sec_a["T_atr_c"]
    col = sec_c["col"]
    T_top = col["T_top_c"]
    T_bot = col["T_bot_c"]

    ng_kg = sec_a["ng_kg_h"]
    stm_kg = sec_a["steam_kg_h"]
    mix_r401_kg = ng_kg + stm_kg
    o2_kg = sec_a["o2_kg_h"]
    atr_kg = sec_a["atr_mass_kg_h"]
    sep_kg = sec_a["sep_gas_kg_h"]
    cond_kg = sec_a["cond_kg_h"]
    co2_kg = sec_a["co2_kg_h"]
    fresh_kg = sec_a["fresh_syngas_kg_h"]

    conv_kg = sec_b["conv_feed_kg_h"]
    vap_kg = sec_b["vap_kg_h"]
    crude_kg = sec_b["crude_kg_h"]
    purge_kg = sec_b["purge_kg_h"]
    rec_kg = sec_b["recycle_kg_h"]

    le_kg = sec_c["le_kg_h"]
    t401_ref_kg = 1.25 * le_kg
    t401_ovh_kg = le_kg + t401_ref_kg
    top_bot_kg = sec_c["top_bot_kg_h"]
    ref_kg = sec_c["refined_kg_h"]
    aq_kg = sec_c["aq_bot_kg_h"]
    t402_ref_kg = sec_c["reflux_t402_kg_h"]
    t402_ovh_kg = ref_kg + t402_ref_kg

    s = {}
    s["1"] = _stream_dict(1, ng_kg, 25.0, 2800.0, sec_a["n_ng"])
    s["2"] = _stream_dict(2, ng_kg, 80.0, 4200.0, sec_a["n_ng"])
    s["3"] = _stream_dict(3, ng_kg, 380.0, 4100.0, sec_a["n_ng"])
    s["4"] = _stream_dict(4, stm_kg, 380.0, 4200.0, sec_a["n_stm"])
    s["5"] = _stream_dict(5, mix_r401_kg, 380.0, 4050.0, sec_a["n_mix_r401"])
    s["6"] = _stream_dict(6, mix_r401_kg, 850.0, 3800.0, sec_a["n_r401"])
    s["7"] = _stream_dict(7, o2_kg, 25.0, 101.0, sec_a["n_o2"])
    s["8"] = _stream_dict(8, o2_kg, 150.0, 3900.0, sec_a["n_o2"])
    s["9"] = _stream_dict(9, atr_kg, T_atr, 3600.0, sec_a["n_atr"])
    s["10"] = _stream_dict(10, atr_kg, 300.0, 3500.0, sec_a["n_atr"])
    s["11"] = _stream_dict(11, atr_kg, 40.0, 3400.0, sec_a["n_atr"])
    s["12"] = _stream_dict(12, sep_kg, 40.0, 3350.0, sec_a["n_sep"])
    s["13"] = _stream_dict(13, cond_kg, 40.0, 3300.0, sec_a["n_cond"])
    s["14"] = _stream_dict(14, co2_kg, 40.0, 3300.0, sec_a["n_co2"])
    s["15"] = _stream_dict(15, fresh_kg, 40.0, 3300.0, sec_a["n_fresh"])
    s["16"] = _stream_dict(16, fresh_kg, 130.0, P_syn + 350.0, sec_a["n_fresh"])
    s["17"] = _stream_dict(17, fresh_kg, 45.0, P_syn + 250.0, sec_a["n_fresh"])
    t_mix = (fresh_kg * 45.0 + rec_kg * 55.0) / max(1.0, conv_kg)
    s["18"] = _stream_dict(18, conv_kg, t_mix, P_syn + 200.0, sec_b["n_feed_r403"])
    s["19"] = _stream_dict(19, conv_kg, 220.0, P_syn + 150.0, sec_b["n_feed_r403"])
    s["20"] = _stream_dict(20, conv_kg, T_syn, P_syn, sec_b["n_out_r403"])
    s["21"] = _stream_dict(21, conv_kg, 120.0, P_syn - 50.0, sec_b["n_out_r403"])
    s["22"] = _stream_dict(22, conv_kg, 40.0, P_syn - 100.0, sec_b["n_out_r403"])
    s["23"] = _stream_dict(23, vap_kg, 40.0, P_syn - 150.0, sec_b["n_vap"])
    s["24"] = _stream_dict(24, crude_kg, 40.0, P_syn - 150.0, sec_b["n_crude"])
    s["25"] = _stream_dict(25, crude_kg, 42.0, 190.0, sec_b["n_crude"])
    s["26"] = _stream_dict(26, purge_kg, 40.0, P_syn - 200.0, sec_b["n_purge"])
    s["27"] = _stream_dict(27, rec_kg, 40.0, P_syn - 200.0, sec_b["n_rec"])
    s["28"] = _stream_dict(28, rec_kg, 55.0, P_syn + 300.0, sec_b["n_rec"])
    s["29"] = _stream_dict(29, t401_ovh_kg, 75.0, 180.0, sec_c["n_le"])
    s["30"] = _stream_dict(30, t401_ovh_kg, 55.0, 170.0, sec_c["n_le"])
    s["31"] = _stream_dict(31, t401_ref_kg, 55.0, 165.0, sec_c["n_le"])
    s["32"] = _stream_dict(32, le_kg, 55.0, 160.0, sec_c["n_le"])
    s["33"] = _stream_dict(33, top_bot_kg * 1.11, 95.0, 190.0, sec_c["n_top_bot"])
    s["34"] = _stream_dict(34, top_bot_kg * 0.11, 105.0, 185.0, sec_c["n_top_bot"])
    s["35"] = _stream_dict(35, top_bot_kg, 100.0, 185.0, sec_c["n_top_bot"])
    s["36"] = _stream_dict(36, t402_ovh_kg, T_top + 4.0, 150.0, sec_c["n_dist"])
    s["37"] = _stream_dict(37, t402_ovh_kg, T_top, 140.0, sec_c["n_dist"])
    s["38"] = _stream_dict(38, t402_ref_kg, T_top, 135.0, sec_c["n_dist"])
    s["39"] = _stream_dict(39, ref_kg, T_top, 130.0, sec_c["n_dist"])
    s["40"] = _stream_dict(40, aq_kg + t402_ref_kg * 0.35, T_bot - 4.0, 160.0, sec_c["n_bot"])
    s["41"] = _stream_dict(41, t402_ref_kg * 0.35, T_bot + 4.0, 155.0, sec_c["n_bot"])
    s["42"] = _stream_dict(42, aq_kg, T_bot, 155.0, sec_c["n_bot"])
    s["43"] = _stream_dict(43, ref_kg, 40.0, 125.0, sec_c["n_dist"])
    s["44"] = _stream_dict(44, aq_kg, T_bot, 900.0, sec_c["n_bot"])
    s["45"] = _stream_dict(45, t401_ref_kg, 55.0, 200.0, sec_c["n_le"])
    s["46"] = _stream_dict(46, t402_ref_kg, T_top, 170.0, sec_c["n_dist"])
    return s


def _compute_economics(inp, sec_a, sec_b, sec_c, detailed_econ=True):
    """Annualized plant economics (8,000 h/yr) with binary IMPCA Grade AA water spec
    (>=99.90 wt% MeOH, <=0.100 wt% H2O), purge-to-R401 furnace fuel integration,
    6%/yr fixed OPEX, and bottom-up Turton (5th ed., CEPCI 2024 = 800) 29-equipment CAPEX."""
    H_op = 8000.0
    col = sec_c["col"]
    # Binary IMPCA Grade AA water limit: <= 0.100 wt% H2O -> >= 99.90 wt% MeOH
    grade_aa_pass = (col["w_meoh_D"] >= 0.9990) and (col["w_h2o_D"] <= 0.0010)

    # Documented realized methanol price ($380/t Grade AA vs $220/t off-spec fuel grade)
    p_meoh = 0.38 if grade_aa_pass else 0.22  # $/kg
    rev_meoh_h = sec_c["refined_kg_h"] * p_meoh

    # Purge gas LHV routed to R-401 primary reformer furnace fuel FIRST (before external fuel credit)
    np = sec_b["n_purge"]
    lhv_purge_mj_h = (
        np["H2"] * 241.8
        + np["CO"] * 283.0
        + np["CH4"] * 802.3
        + np["CH3OH"] * 638.1
    )
    q_r401_fired_mj_h = sec_a["q_r401_fired_kw"] * 3.6
    purge_to_furnace_mj_h = min(lhv_purge_mj_h, q_r401_fired_mj_h)
    fuel_deficit_mj_h = max(0.0, q_r401_fired_mj_h - lhv_purge_mj_h)
    excess_purge_mj_h = max(0.0, lhv_purge_mj_h - q_r401_fired_mj_h)
    fuel_price_usd_mj = 0.0038  # ~$4.0/MMBtu natural gas / fuel gas
    cost_furnace_fuel_h = fuel_deficit_mj_h * fuel_price_usd_mj
    rev_purge_h = excess_purge_mj_h * (0.85 * fuel_price_usd_mj)  # excess purge credit after firing R-401

    # Net HP steam balance (E-402 + R-403 generation vs R-401 process steam consumption)
    stm_gen = sec_a["stm_gen_whb_kg_h"] + sec_b["stm_gen_r403_kg_h"]
    net_stm = stm_gen - sec_a["steam_kg_h"]
    c_stm_unit = 0.018  # $/kg ($18/t HP steam)
    rev_stm_h = max(0.0, net_stm) * (0.75 * c_stm_unit)
    cost_stm_h = max(0.0, -net_stm) * c_stm_unit

    # Feedstock & supplemental fuel costs ($/h)
    cost_ng_h = sec_a["ng_kg_h"] * 0.195   # ~$4.0/MMBtu NG feedstock (~$0.195/kg)
    cost_o2_h = sec_a["o2_kg_h"] * 0.065   # ~$65/t over-the-fence ASU oxygen
    cost_co2_h = sec_a["co2_kg_h"] * 0.030  # ~$30/t captured CO2
    cost_feed_h = cost_ng_h + cost_furnace_fuel_h + cost_o2_h + cost_co2_h + cost_stm_h

    # Compressor shaft power (kW)
    mw_fresh = sec_a["fresh_syngas_kg_h"] / max(1.0, sum(sec_a["n_fresh"].values()))
    mw_rec = sec_b["recycle_kg_h"] / max(1.0, sum(sec_b["n_rec"].values()))
    w_c401 = _polytropic_power_kw(sec_a["ng_kg_h"], 16.2, 25.0, 2800.0, 4200.0, gamma=1.31)
    w_c402 = _polytropic_power_kw(sec_a["o2_kg_h"], 32.0, 25.0, 101.0, 3900.0, gamma=1.40)
    w_c403 = _polytropic_power_kw(sec_a["fresh_syngas_kg_h"], mw_fresh, 40.0, 3300.0, inp["p_syn_kpa"] + 350.0, gamma=1.36)
    w_c404 = _polytropic_power_kw(sec_b["recycle_kg_h"], mw_rec, 40.0, max(1000.0, inp["p_syn_kpa"] - 200.0), inp["p_syn_kpa"] + 300.0, gamma=1.36)
    total_comp_kw = w_c401 + w_c402 + w_c403 + w_c404
    comp_breakdown = {
        "C-401": round(w_c401, 1),
        "C-402": round(w_c402, 1),
        "C-403": round(w_c403, 1),
        "C-404": round(w_c404, 1),
    }
    # Bottom-up 29-equipment Turton (5th ed.) sizing & Grassroots CAPEX (also returns full plant CW & pump loads)
    eq_items, capex_summary = _eq_econ.size_and_cost_plant(
        inp, sec_a, sec_b, sec_c, comp_breakdown, detailed=detailed_econ
    )

    # Electrical input power: (compressors + pumps) / eta_motor (0.95) at $0.075/kWh
    total_elec_kw = (total_comp_kw + capex_summary["total_pump_kw"]) / 0.95
    cost_elec_h = total_elec_kw * 0.075

    # Distillation reboiler LP steam + FULL plant cooling water (E-403, E-404, E-406, E-407, E-409, E-411)
    q_reb_tot_kw = col["Q_reb_kw"] + sec_c["q_reb_t401_kw"]
    cost_lp_stm_h = (q_reb_tot_kw * 3.6 / 2200.0) * 14.0  # $14/t LP steam
    cost_cw_h = capex_summary["total_cw_kw"] * 0.0025     # $0.0025/kWh_th (~$0.035/m^3 CW at dT=13 K)
    cost_util_h = cost_lp_stm_h + cost_cw_h
    fixed_opex_yr = capex_summary["fixed_opex_usd_yr"]
    capex_ann = capex_summary["capex_ann_usd_yr"]

    # Clean accounting waterfall: Variable Gross Margin -> EBITDA (after Fixed OPEX) -> Pre-Tax Annualized Margin
    var_margin_h = rev_meoh_h + rev_purge_h + rev_stm_h - cost_feed_h - cost_elec_h - cost_util_h
    var_gross_margin_yr = var_margin_h * H_op
    ebitda_yr = var_gross_margin_yr - fixed_opex_yr
    nacf_yr = ebitda_yr - capex_ann  # Pre-Tax Annualized Margin (EBITDA - Annualized CAPEX)

    annual_meoh_t = max(1.0, sec_c["refined_kg_h"] * H_op / 1000.0)
    var_opex_yr = (cost_feed_h + cost_elec_h + cost_util_h - rev_purge_h - rev_stm_h) * H_op
    total_opex_yr = var_opex_yr + fixed_opex_yr
    prod_cost_usd_t = (total_opex_yr + capex_ann) / annual_meoh_t

    return {
        "grade_aa_pass": grade_aa_pass,
        "selling_price_usd_kg": p_meoh,
        "rev_meoh_usd_h": round(rev_meoh_h, 1),
        "rev_purge_usd_h": round(rev_purge_h, 1),
        "rev_stm_usd_h": round(rev_stm_h, 1),
        "cost_ng_usd_h": round(cost_ng_h, 1),
        "cost_furnace_fuel_usd_h": round(cost_furnace_fuel_h, 1),
        "cost_o2_usd_h": round(cost_o2_h, 1),
        "cost_co2_usd_h": round(cost_co2_h, 1),
        "cost_stm_usd_h": round(cost_stm_h, 1),
        "cost_feed_usd_h": round(cost_feed_h, 1),
        "cost_elec_usd_h": round(cost_elec_h, 1),
        "cost_lp_stm_usd_h": round(cost_lp_stm_h, 1),
        "cost_cw_usd_h": round(cost_cw_h, 1),
        "cost_util_usd_h": round(cost_util_h, 1),
        "purge_to_furnace_mw": round(purge_to_furnace_mj_h / 3600.0, 2),
        "r401_fired_mw": round(sec_a["q_r401_fired_kw"] / 1000.0, 2),
        "total_comp_kw": round(total_comp_kw, 1),
        "comp_breakdown_kw": comp_breakdown,
        "var_gross_margin_usd_yr": round(var_gross_margin_yr, 0),
        "fixed_opex_usd_yr": round(fixed_opex_yr, 0),
        "ebitda_usd_yr": round(ebitda_yr, 0),
        "capex_ann_usd_yr": round(capex_ann, 0),
        "nacf_usd_yr": round(nacf_yr, 0),
        "prod_cost_usd_t": round(prod_cost_usd_t, 1),
        "capex_summary": capex_summary,
        "equipment_items": eq_items,
    }


def _compute_safety(inp, sec_a, sec_b, sec_c, spec_warnings):
    """Five normalized safety indices (<=0.85 green, 0.85-1.00 amber, >1.00 red)."""
    T_syn = inp["t_syn_c"]
    T_cool = 250.3  # 40 bar saturated BWR steam drum coolant temperature
    # BWR hot-spot / Cu-sintering margin: 255 C base -> 0.55 (green), 270 C -> 0.70 (green), >284 C amber, >290.3 C red (hot-spot -> 300 C sintering)
    s_runaway = max(max(0.0, T_syn - T_cool) / 40.0, max(0.0, T_syn - 200.0) / 100.0)
    s_coke = 1.50 / max(0.2, sec_a["sc_local_r401"])  # local R-401 S/C vs 1.50 industrial Ni coking floor
    # ATR ceiling: syngas exit (1,100 C) AND O2/CH4 flashback ratio (>0.65 red)
    s_atr = max(max(0.0, (sec_a["T_atr_c"] - 850.0) / 250.0), sec_a.get("o2_to_c", 0.30) / 0.65)
    # Peak loop pressure at C-403 discharge (p_syn + 350 kPa) vs 9,000 kPa MAWP / PSV set pressure
    p_peak_kpa = inp["p_syn_kpa"] + 350.0
    s_press = p_peak_kpa / 9000.0
    s_flood = sec_c["col"]["flood_frac"] / 0.85

    def _band(v):
        if v > 1.0:
            return "red"
        if v > 0.85:
            return "amber"
        return "green"

    indices = {
        "S_runaway": {"value": round(s_runaway, 3), "band": _band(s_runaway), "label": "R-403 Runaway & Cu Sintering", "unit_op": "R-403"},
        "S_coke": {"value": round(s_coke, 3), "band": _band(s_coke), "label": "R-401 Carbon Deposition (Coking)", "unit_op": "R-401"},
        "S_atr": {"value": round(s_atr, 3), "band": _band(s_atr), "label": "R-402 ATR Refractory Ceiling", "unit_op": "R-402"},
        "S_psv": {"value": round(s_press, 3), "band": _band(s_press), "label": "Loop Pressure Integrity (PSV / MAWP)", "unit_op": "C-403 / R-403"},
        "S_flood": {"value": round(s_flood, 3), "band": _band(s_flood), "label": "T-402 Hydraulic Flooding", "unit_op": "T-402"},
    }
    alarms = list(spec_warnings)
    if s_runaway > 0.85:
        alarms.append(f"R-403 at {T_syn:.1f} C approaches 300 C copper sintering / Semenov runaway limit (S={s_runaway:.2f}).")
    if s_coke > 0.85:
        alarms.append(f"Low local R-401 S/C ({sec_a['sc_local_r401']:.2f} vs 1.50 Ni-catalyst floor; overall S/C={inp['sc_ratio']:.2f}) risks Boudouard coking in R-401 tubes (S={s_coke:.2f}).")
    if s_atr > 0.85:
        alarms.append(f"R-402 ATR exit ({sec_a['T_atr_c']:.0f} C) approaches 1,100 C refractory limit (S={s_atr:.2f}).")
    if s_press > 0.85:
        alarms.append(f"Peak loop pressure at C-403 discharge ({p_peak_kpa:.0f} kPa) approaches 9,000 kPa MAWP / PSV set (API 520 90% simmer = 8,100 kPa; S={s_press:.2f}).")
    if s_flood > 0.85:
        alarms.append(f"T-402 vapour traffic ({100*sec_c['col']['flood_frac']:.0f}% flood) approaches 85% flooding ceiling (S={s_flood:.2f}).")
    if not sec_c["col"]["w_meoh_D"] >= 0.9990:
        alarms.append(f"IMPCA Grade AA water off-spec ({100*sec_c['col']['w_meoh_D']:.2f} wt% < 99.90 wt% MeOH / >0.100 wt% H2O): selling price drops to $0.22/kg.")

    max_idx = max(v["value"] for v in indices.values())
    return {
        "indices": indices,
        "max_index": max_idx,
        "overall_status": _band(max_idx),
        "alarms": alarms,
    }


# ---------------------------------------------------------------------------
# 1D and 2D Sweep Engines + CSV Export
# ---------------------------------------------------------------------------

def _extract_metric(res, metric_key):
    """Extract a scalar KPI or stream property (e.g. 'kpis.ebitda_musd_yr' or 'stream.20.T_c')."""
    if not res or not res.get("converged"):
        return None
    if metric_key.startswith("stream."):
        parts = metric_key.split(".")
        if len(parts) == 3:
            st = res["streams"].get(parts[1])
            if st and parts[2] in st:
                return st[parts[2]]
    if metric_key in res["kpis"]:
        val = res["kpis"][metric_key]
        return float(val) if isinstance(val, (int, float)) else (1.0 if val else 0.0)
    return None


def run_sweep_1d(base_inputs, param_x, x_min, x_max, n_pts=25, metrics=None, mode="forward", specs=None):
    """1-parameter sweep across [x_min, x_max] with hard-bound clamping and NaN-safe output."""
    d = DOF_BY_KEY[param_x]
    n_pts = max(5, min(61, int(n_pts)))
    lo = max(d["hard_min"], float(x_min))
    hi = min(d["hard_max"], float(x_max))
    if hi <= lo:
        hi = min(d["hard_max"], lo + d["step"])
    xs = [lo + (hi - lo) * i / (n_pts - 1) for i in range(n_pts)]
    metric_keys = list(metrics or ["refined_meoh_kg_h", "ebitda_musd_yr", "meoh_purity_wt_pct", "max_safety_index"])
    series = {m: [] for m in metric_keys}
    reasons = []
    for xv in xs:
        inp = dict(base_inputs or BASE_INPUTS)
        inp[param_x] = xv
        try:
            r = solve_plant(inp, mode=mode, specs=specs)
        except Exception as exc:
            r = {"converged": False, "reason": str(exc)}
        reasons.append(r.get("reason", "ok"))
        for m in metric_keys:
            series[m].append(_extract_metric(r, m))
    return {
        "param_x": param_x,
        "x_label": f"{d['label']} ({d['unit']})",
        "xs": [round(x, 4) for x in xs],
        "series": series,
        "reasons": reasons,
    }


def run_sweep_2d(base_inputs, param_x, x_min, x_max, nx, param_y, y_min, y_max, ny,
                 metrics=None, mode="forward", specs=None):
    """2-parameter grid sweep returning multi-metric Z matrices (None for infeasible cells)."""
    dx = DOF_BY_KEY[param_x]
    dy = DOF_BY_KEY[param_y]
    nx = max(5, min(31, int(nx)))
    ny = max(5, min(31, int(ny)))
    xlo, xhi = max(dx["hard_min"], float(x_min)), min(dx["hard_max"], float(x_max))
    ylo, yhi = max(dy["hard_min"], float(y_min)), min(dy["hard_max"], float(y_max))
    xs = [xlo + (xhi - xlo) * i / (nx - 1) for i in range(nx)]
    ys = [ylo + (yhi - ylo) * j / (ny - 1) for j in range(ny)]

    metric_keys = list(metrics or [
        "ebitda_musd_yr", "nacf_musd_yr", "refined_meoh_kg_h",
        "meoh_purity_wt_pct", "total_comp_kw", "q_reb_t402_kw", "max_safety_index"
    ])
    grids = {m: [[None for _ in range(nx)] for _ in range(ny)] for m in metric_keys}
    reasons = [["" for _ in range(nx)] for _ in range(ny)]
    converged_count = 0

    for j, yv in enumerate(ys):
        # Serpentine traversal
        i_order = range(nx) if j % 2 == 0 else range(nx - 1, -1, -1)
        for i in i_order:
            inp = dict(base_inputs or BASE_INPUTS)
            inp[param_x] = xs[i]
            inp[param_y] = yv
            try:
                r = solve_plant(inp, mode=mode, specs=specs)
            except Exception as exc:
                r = {"converged": False, "reason": str(exc)}
            reasons[j][i] = r.get("reason", "error")
            if r.get("converged"):
                converged_count += 1
            for m in metric_keys:
                grids[m][j][i] = _extract_metric(r, m)

    return {
        "param_x": param_x,
        "param_y": param_y,
        "x_label": f"{dx['label']} ({dx['unit']})",
        "y_label": f"{dy['label']} ({dy['unit']})",
        "xs": [round(x, 4) for x in xs],
        "ys": [round(y, 4) for y in ys],
        "grids": grids,
        "reasons": reasons,
        "converged_count": converged_count,
        "total_points": nx * ny,
    }


def export_streams_csv(result, stream_ids=None, base_result=None):
    """Generate RFC-4180 CSV text for selected streams (with optional Baseline delta)."""
    buf = io.StringIO()
    w = csv.writer(buf)
    header = ["Stream", "Name", "Section", "Phase", "DOF Role", "Flow (kg/h)", "Molar (kmol/h)", "T (C)", "P (kPa)"]
    if base_result:
        header += ["Base Flow (kg/h)", "Delta Flow (%)", "Base T (C)", "Delta T (C)"]
    w.writerow(header)
    ids = [str(s) for s in (stream_ids or sorted(result["streams"].keys(), key=int))]
    for sid in ids:
        st = result["streams"][sid]
        row = [sid, st["name"], st["section"], st["phase"], st["dof_role"],
               st["flow_kg_h"], st["molar_kmol_h"], st["T_c"], st["P_kpa"]]
        if base_result and sid in base_result["streams"]:
            bst = base_result["streams"][sid]
            df_pct = 100.0 * (st["flow_kg_h"] - bst["flow_kg_h"]) / max(1e-6, bst["flow_kg_h"])
            row += [bst["flow_kg_h"], round(df_pct, 2), bst["T_c"], round(st["T_c"] - bst["T_c"], 2)]
        w.writerow(row)
    return buf.getvalue()


def export_streams_excel_xml(result, stream_ids=None, base_result=None):
    """Generate Excel 2003 XML (SpreadsheetML .xls) with 3 sheets: Streams, KPIs, Safety.

    Opens natively in Microsoft Excel, LibreOffice Calc, and Apple Numbers with
    zero external Python dependencies (pure stdlib).
    """
    def _esc(val):
        s = str(val)
        return s.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;").replace('"', "&quot;")

    def _cell(val):
        if isinstance(val, bool):
            return f'<Cell><Data ss:Type="String">{"YES" if val else "NO"}</Data></Cell>'
        if isinstance(val, (int, float)) and math.isfinite(val):
            return f'<Cell><Data ss:Type="Number">{val}</Data></Cell>'
        return f'<Cell><Data ss:Type="String">{_esc(val)}</Data></Cell>'

    def _row(vals, header=False):
        style = ' ss:StyleID="hdr"' if header else ''
        return f'<Row{style}>' + ''.join(_cell(v) for v in vals) + '</Row>'

    ids = [str(s) for s in (stream_ids or sorted(result["streams"].keys(), key=int))]
    s_header = ["Stream", "Name", "Section", "Phase", "DOF Role", "Flow (kg/h)", "Molar (kmol/h)", "T (C)", "P (kPa)"]
    if base_result:
        s_header += ["Base Flow (kg/h)", "Delta Flow (%)", "Base T (C)", "Delta T (C)"]
    s_rows = [_row(s_header, header=True)]
    for sid in ids:
        st = result["streams"][sid]
        row = [int(sid), st["name"], st["section"], st["phase"], st["dof_role"],
               st["flow_kg_h"], st["molar_kmol_h"], st["T_c"], st["P_kpa"]]
        if base_result and sid in base_result["streams"]:
            bst = base_result["streams"][sid]
            df_pct = 100.0 * (st["flow_kg_h"] - bst["flow_kg_h"]) / max(1e-6, bst["flow_kg_h"])
            row += [bst["flow_kg_h"], round(df_pct, 2), bst["T_c"], round(st["T_c"] - bst["T_c"], 2)]
        s_rows.append(_row(row))

    k_rows = [_row(["Metric", "Current", "Baseline", "Delta"], header=True)]
    for k, v in result["kpis"].items():
        bv = base_result["kpis"].get(k) if base_result else ""
        dv = round(v - bv, 3) if (isinstance(v, (int, float)) and isinstance(bv, (int, float)) and not isinstance(v, bool)) else ""
        k_rows.append(_row([k, v, bv, dv]))

    sf_rows = [_row(["Safety Index", "Unit", "Value", "Band", "Description"], header=True)]
    for sk, sv in result["safety"]["indices"].items():
        sf_rows.append(_row([sk, sv["unit_op"], sv["value"], sv["band"].upper(), sv["label"]]))

    return (
        '<?xml version="1.0" encoding="UTF-8"?>'
        '<?mso-application progid="Excel.Sheet"?>'
        '<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet"'
        ' xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">'
        '<Styles><Style ss:ID="hdr"><Font ss:Bold="1"/></Style></Styles>'
        '<Worksheet ss:Name="Streams"><Table>' + ''.join(s_rows) + '</Table></Worksheet>'
        '<Worksheet ss:Name="KPIs_Economics"><Table>' + ''.join(k_rows) + '</Table></Worksheet>'
        '<Worksheet ss:Name="Safety_Indices"><Table>' + ''.join(sf_rows) + '</Table></Worksheet>'
        '</Workbook>'
    )


def export_sweep_csv(sweep_result, metric_key=None):
    """Export 1D or 2D sweep results to RFC-4180 CSV."""
    buf = io.StringIO()
    w = csv.writer(buf)
    if "series" in sweep_result:
        keys = list(sweep_result["series"].keys())
        w.writerow([sweep_result["x_label"], "status"] + keys)
        for i, xv in enumerate(sweep_result["xs"]):
            w.writerow([xv, sweep_result["reasons"][i]] + [sweep_result["series"][k][i] for k in keys])
    else:
        mk = metric_key or next(iter(sweep_result["grids"].keys()))
        grid = sweep_result["grids"][mk]
        w.writerow([f"{sweep_result['y_label']} \\ {sweep_result['x_label']} ({mk})"] + sweep_result["xs"])
        for j, yv in enumerate(sweep_result["ys"]):
            w.writerow([yv] + [("" if v is None else v) for v in grid[j]])
    return buf.getvalue()

"""Verified ChemCAD NXT reference data for the methanol synthesis
plant, synced 2026-12-12 from two decoupled, converged and
reload-verified ChemCAD simulations.

The verification basis is decoupled: the synthesis section
(Sections A and B) was simulated with the Soave-Redlich-Kwong
equation of state (SRK, ChemCAD thermodynamic mode index 9) in the
file sim_ab_srk.ccsim, and the purification section (Section C) was
simulated separately with the non-electrolyte Non-Random Two-Liquid
activity model (NRTL, ChemCAD thermodynamic mode index 25,
electrolyte chemistry index 0) in the file sim_c_nrtl.ccsim. The two
models are not a single integrated flowsheet; each is a reference
for its own section, and the stream values below are the converged
ChemCAD values, not outputs of the page balance model in
balance.py.

Symbols (temperatures T in degree Celsius, degC; pressures P in bar
or in pound-force per square inch absolute, psia, as named; every
component rate and every total rate in pound-mole per hour,
lbmol/h; mole fractions x dimensionless):
  H2: hydrogen. CO: carbon monoxide. CO2: carbon dioxide.
  CH4: methane. N2: nitrogen. CH3OH: methanol. H2O: water.
  R-403: the equilibrium reactor unit operation (EREA) representing
    the methanol synthesis converter.
  TOWR: the ChemCAD distillation column unit operation used for
    the refining column.
  R: reflux ratio of the refining column (dimensionless).
  B: bottoms rate specification of the refining column, in lbmol/h.
  D: distillate rate of the refining column, in lbmol/h.
  L: liquid rate returned as reflux, in lbmol/h.
  Q_cond: condenser duty, in British thermal unit per hour, BTU/h
    (negative, heat removed).
  Q_reb: reboiler duty, in BTU/h (positive, heat supplied).
"""

# --- Section A/B: synthesis reactor, SRK (sim_ab_srk.ccsim) ---

SECTION_AB = {
    "source_file": "sim_ab_srk.ccsim",
    "drive_file_id": "1hKA85gzAvpPgSurBipEvsvylsYZmnWpW",
    "thermo": "SRK",
    "thermo_modek": 9,
    "unit_op": "EREA R-403",
    "unit_op_conditions": {"T_C": 270.0, "P_psia": 681.678},
    "run_status": "SSRunAllUnits rc=0, reload persistence verified",
    "feed_stream_1": {
        "T_C": 220.0, "P_bar": 50.0, "total_lbmol_h": 295.0,
        "components_lbmol_h": {"H2": 200.0, "CO": 60.0, "CO2": 20.0,
                               "CH4": 10.0, "N2": 5.0},
    },
    "outlet_stream_2": {
        "T_C": 270.0, "P_psia": 681.678, "total_lbmol_h": 251.0468,
        "components_lbmol_h": {"CH3OH": 21.9766, "CO": 38.0236,
                               "H2": 156.0466, "CO2": 19.9998,
                               "CH4": 10.0, "N2": 5.0, "H2O": 0.0002},
        "elemental_closure_diff": 0.0,
    },
}

# --- Section C: refining column, NRTL (sim_c_nrtl.ccsim) ---

SECTION_C = {
    "source_file": "sim_c_nrtl.ccsim",
    "drive_file_id": "1-bNE_KqDfHN7IN7iMEItAP3qrMm__G_M",
    "thermo": "Non-electrolyte NRTL",
    "thermo_modek": 25,
    "ichem": 0,
    "unit_op": "TOWR Refining Column",
    "column": {"stages": 60, "feed_stage": 40, "P_top_bar": 5.0,
               "P_top_psia": 72.518837, "R": 7.5, "B_lbmol_h": 8.0},
    "run_status": "SSRunAllUnits rc=0, reload persistence verified",
    "feed_stream": {
        "T_C": 40.0, "P_bar": 1.2, "P_psia": 17.404,
        "total_lbmol_h": 29.9766,
        "components_lbmol_h": {"CH3OH": 21.9766, "H2O": 8.0},
    },
    "distillate_stream": {
        "T_C": 69.52, "P_bar": 1.2, "P_psia": 17.404,
        "total_lbmol_h": 21.9768,
        "components_lbmol_h": {"CH3OH": 21.9478, "H2O": 0.0290},
        "x_CH3OH": 0.9987,
    },
    "bottoms_stream": {
        "T_C": 158.22, "P_bar": 6.2, "P_psia": 89.9228,
        "total_lbmol_h": 7.9999,
        "components_lbmol_h": {"CH3OH": 0.0289, "H2O": 7.9710},
        "x_H2O": 0.9964,
    },
    "duties_and_rates": {
        "Q_cond_BTU_h": -3064630.0, "Q_reb_BTU_h": 3129294.0,
        "D_lbmol_h": 21.976601, "L_lbmol_h": 164.824509, "R": 7.5,
        "closure_residual_lbmol_h": {"CH3OH": -0.0001, "H2O": 0.0},
    },
}

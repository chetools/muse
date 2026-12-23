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

# --- Hero 3x3 Parity Grids (verified 2026-12-23 on LG-LAPTOP, SSRunAllUnits rc=0, reload verified) ---

HERO_3X3_R403_SRK = {
    "source_file": "sim_ab_srk.ccsim",
    "host": "LG-LAPTOP",
    "verified_date": "2026-12-23",
    "thermo": "SRK",
    "thermo_modek": 9,
    "feed_stream_1": SECTION_AB["feed_stream_1"],
    "temps_C": [230.0, 270.0, 290.0],
    "pressures_bar": [47.0, 71.5, 85.0],
    "points": [
    {
        "T_C": 230.0,
        "P_bar": 47.0,
        "P_psia": 681.6774,
        "T_C_actual": 230.0,
        "P_bar_actual": 47.0,
        "total_lbmol_h": 209.09256,
        "components_lbmol_h": {
            "H2": 114.092339,
            "CO": 17.046446,
            "CO2": 19.999826,
            "CH4": 10.0,
            "N2": 5.0,
            "CH3OH": 42.953773,
            "H2O": 0.000175
        },
        "ss_run_rc": 0,
        "reload_rc": 0,
        "elemental_closure_lbmol_h": 0.00012,
        "reload_max_diff_lbmol_h": 3e-05
    },
    {
        "T_C": 230.0,
        "P_bar": 71.5,
        "P_psia": 1037.0198,
        "T_C_actual": 230.0,
        "P_bar_actual": 71.5,
        "total_lbmol_h": 194.577015,
        "components_lbmol_h": {
            "H2": 99.576538,
            "CO": 9.78868,
            "CO2": 19.999941,
            "CH4": 10.0,
            "N2": 5.0,
            "CH3OH": 50.21159,
            "H2O": 0.000267
        },
        "ss_run_rc": 0,
        "reload_rc": 0,
        "elemental_closure_lbmol_h": 0.000419,
        "reload_max_diff_lbmol_h": 0.000208
    },
    {
        "T_C": 230.0,
        "P_bar": 85.0,
        "P_psia": 1232.8208,
        "T_C_actual": 230.0,
        "P_bar_actual": 84.99999,
        "total_lbmol_h": 190.132435,
        "components_lbmol_h": {
            "H2": 95.13205,
            "CO": 7.566519,
            "CO2": 19.999729,
            "CH4": 10.0,
            "N2": 5.0,
            "CH3OH": 52.433807,
            "H2O": 0.000329
        },
        "ss_run_rc": 0,
        "reload_rc": 0,
        "elemental_closure_lbmol_h": 0.000113,
        "reload_max_diff_lbmol_h": 9.3e-05
    },
    {
        "T_C": 270.0,
        "P_bar": 47.0,
        "P_psia": 681.6774,
        "T_C_actual": 270.0,
        "P_bar_actual": 47.0,
        "total_lbmol_h": 251.046933,
        "components_lbmol_h": {
            "H2": 156.046646,
            "CO": 38.023693,
            "CO2": 19.99979,
            "CH4": 10.0,
            "N2": 5.0,
            "CH3OH": 21.976591,
            "H2O": 0.000213
        },
        "ss_run_rc": 0,
        "reload_rc": 0,
        "elemental_closure_lbmol_h": 8.2e-05,
        "reload_max_diff_lbmol_h": 5e-05
    },
    {
        "T_C": 270.0,
        "P_bar": 71.5,
        "P_psia": 1037.0198,
        "T_C_actual": 270.0,
        "P_bar_actual": 71.5,
        "total_lbmol_h": 229.768792,
        "components_lbmol_h": {
            "H2": 134.768539,
            "CO": 27.384653,
            "CO2": 19.999744,
            "CH4": 10.0,
            "N2": 5.0,
            "CH3OH": 32.615601,
            "H2O": 0.000255
        },
        "ss_run_rc": 0,
        "reload_rc": 0,
        "elemental_closure_lbmol_h": 8e-06,
        "reload_max_diff_lbmol_h": 2e-06
    },
    {
        "T_C": 270.0,
        "P_bar": 85.0,
        "P_psia": 1232.8208,
        "T_C_actual": 270.0,
        "P_bar_actual": 84.99999,
        "total_lbmol_h": 221.272095,
        "components_lbmol_h": {
            "H2": 126.271759,
            "CO": 23.136303,
            "CO2": 19.999767,
            "CH4": 10.0,
            "N2": 5.0,
            "CH3OH": 36.863983,
            "H2O": 0.000283
        },
        "ss_run_rc": 0,
        "reload_rc": 0,
        "elemental_closure_lbmol_h": 0.000103,
        "reload_max_diff_lbmol_h": 4.9e-05
    },
    {
        "T_C": 290.0,
        "P_bar": 47.0,
        "P_psia": 681.6774,
        "T_C_actual": 290.0,
        "P_bar_actual": 47.0,
        "total_lbmol_h": 268.193432,
        "components_lbmol_h": {
            "H2": 173.193161,
            "CO": 46.596939,
            "CO2": 19.9998,
            "CH4": 10.0,
            "N2": 5.0,
            "CH3OH": 13.403271,
            "H2O": 0.000261
        },
        "ss_run_rc": 0,
        "reload_rc": 0,
        "elemental_closure_lbmol_h": 7.2e-05,
        "reload_max_diff_lbmol_h": 6.1e-05
    },
    {
        "T_C": 290.0,
        "P_bar": 71.5,
        "P_psia": 1037.0198,
        "T_C_actual": 290.0,
        "P_bar_actual": 71.5,
        "total_lbmol_h": 249.445308,
        "components_lbmol_h": {
            "H2": 154.444473,
            "CO": 37.222683,
            "CO2": 20.00025,
            "CH4": 10.0,
            "N2": 5.0,
            "CH3OH": 22.777611,
            "H2O": 0.000291
        },
        "ss_run_rc": 0,
        "reload_rc": 0,
        "elemental_closure_lbmol_h": 0.001085,
        "reload_max_diff_lbmol_h": 0.000542
    },
    {
        "T_C": 290.0,
        "P_bar": 85.0,
        "P_psia": 1232.8208,
        "T_C_actual": 290.0,
        "P_bar_actual": 84.99999,
        "total_lbmol_h": 240.696238,
        "components_lbmol_h": {
            "H2": 145.695862,
            "CO": 32.848415,
            "CO2": 19.99972,
            "CH4": 10.0,
            "N2": 5.0,
            "CH3OH": 27.15193,
            "H2O": 0.000312
        },
        "ss_run_rc": 0,
        "reload_rc": 0,
        "elemental_closure_lbmol_h": 9.7e-05,
        "reload_max_diff_lbmol_h": 3.1e-05
    }
],
}

HERO_3X3_T402_NRTL = {
    "source_file": "sim_c_nrtl.ccsim",
    "host": "LG-LAPTOP",
    "verified_date": "2026-12-23",
    "thermo": "Non-electrolyte NRTL",
    "thermo_modek": 25,
    "feed_stream": SECTION_C["feed_stream"],
    "pressures_bar": [1.45, 3.0, 5.0],
    "reflux_ratios": [1.45, 3.5, 7.5],
    "points": [
    {
        "P_top_bar": 1.45,
        "P_top_psia": 21.0305,
        "R": 1.45,
        "x_D_CH3OH": 0.949088,
        "x_B_H2O": 0.860138,
        "T_top_C": 69.7723,
        "T_bot_C": 96.1596,
        "D_total_lbmol_h": 21.976561,
        "B_total_lbmol_h": 8.00005,
        "Q_cond_BTU_h": -888112.5,
        "Q_reb_BTU_h": 937890.5,
        "Q_reb_kW": 274.869,
        "ss_run_rc": 0,
        "reload_rc": 0,
        "closure_lbmol_h": 9e-06,
        "reload_max_diff_lbmol_h": 0.000701
    },
    {
        "P_top_bar": 1.45,
        "P_top_psia": 21.0305,
        "R": 3.5,
        "x_D_CH3OH": 0.989811,
        "x_B_H2O": 0.972031,
        "T_top_C": 69.5617,
        "T_bot_C": 110.558,
        "D_total_lbmol_h": 21.97678,
        "B_total_lbmol_h": 7.99981,
        "Q_cond_BTU_h": -1624308.0,
        "Q_reb_BTU_h": 1676365.0,
        "Q_reb_kW": 491.294,
        "ss_run_rc": 0,
        "reload_rc": 0,
        "closure_lbmol_h": 1.4e-05,
        "reload_max_diff_lbmol_h": 0.0
    },
    {
        "P_top_bar": 1.45,
        "P_top_psia": 21.0305,
        "R": 7.5,
        "x_D_CH3OH": 0.998831,
        "x_B_H2O": 0.99679,
        "T_top_C": 69.519,
        "T_bot_C": 127.9652,
        "D_total_lbmol_h": 21.976695,
        "B_total_lbmol_h": 7.999993,
        "Q_cond_BTU_h": -3065647.0,
        "Q_reb_BTU_h": 3123004.0,
        "Q_reb_kW": 915.262,
        "ss_run_rc": 0,
        "reload_rc": 0,
        "closure_lbmol_h": 9e-05,
        "reload_max_diff_lbmol_h": 0.0
    },
    {
        "P_top_bar": 3.0,
        "P_top_psia": 43.5113,
        "R": 1.45,
        "x_D_CH3OH": 0.946007,
        "x_B_H2O": 0.851687,
        "T_top_C": 69.7909,
        "T_bot_C": 112.3089,
        "D_total_lbmol_h": 21.976701,
        "B_total_lbmol_h": 7.999882,
        "Q_cond_BTU_h": -888364.5,
        "Q_reb_BTU_h": 942930.5,
        "Q_reb_kW": 276.346,
        "ss_run_rc": 0,
        "reload_rc": 0,
        "closure_lbmol_h": 1.1e-05,
        "reload_max_diff_lbmol_h": 0.0
    },
    {
        "P_top_bar": 3.0,
        "P_top_psia": 43.5113,
        "R": 3.5,
        "x_D_CH3OH": 0.989553,
        "x_B_H2O": 0.971284,
        "T_top_C": 69.5629,
        "T_bot_C": 127.6192,
        "D_total_lbmol_h": 21.976415,
        "B_total_lbmol_h": 8.000148,
        "Q_cond_BTU_h": -1624249.0,
        "Q_reb_BTU_h": 1683513.0,
        "Q_reb_kW": 493.389,
        "ss_run_rc": 0,
        "reload_rc": 0,
        "closure_lbmol_h": 4.7e-05,
        "reload_max_diff_lbmol_h": 0.0
    },
    {
        "P_top_bar": 3.0,
        "P_top_psia": 43.5113,
        "R": 7.5,
        "x_D_CH3OH": 0.998767,
        "x_B_H2O": 0.996609,
        "T_top_C": 69.5193,
        "T_bot_C": 143.7658,
        "D_total_lbmol_h": 21.976417,
        "B_total_lbmol_h": 8.000018,
        "Q_cond_BTU_h": -3064154.0,
        "Q_reb_BTU_h": 3125906.0,
        "Q_reb_kW": 916.113,
        "ss_run_rc": 0,
        "reload_rc": 0,
        "closure_lbmol_h": 0.000157,
        "reload_max_diff_lbmol_h": 0.0
    },
    {
        "P_top_bar": 5.0,
        "P_top_psia": 72.5189,
        "R": 1.45,
        "x_D_CH3OH": 0.943539,
        "x_B_H2O": 0.844894,
        "T_top_C": 69.8044,
        "T_bot_C": 126.6787,
        "D_total_lbmol_h": 21.976575,
        "B_total_lbmol_h": 8.000038,
        "Q_cond_BTU_h": -888464.5,
        "Q_reb_BTU_h": 947208.5,
        "Q_reb_kW": 277.599,
        "ss_run_rc": 0,
        "reload_rc": 0,
        "closure_lbmol_h": 6e-06,
        "reload_max_diff_lbmol_h": 0.0
    },
    {
        "P_top_bar": 5.0,
        "P_top_psia": 72.5189,
        "R": 3.5,
        "x_D_CH3OH": 0.989605,
        "x_B_H2O": 0.971448,
        "T_top_C": 69.5627,
        "T_bot_C": 143.5666,
        "D_total_lbmol_h": 21.976673,
        "B_total_lbmol_h": 7.999962,
        "Q_cond_BTU_h": -1624314.0,
        "Q_reb_BTU_h": 1686093.0,
        "Q_reb_kW": 494.145,
        "ss_run_rc": 0,
        "reload_rc": 0,
        "closure_lbmol_h": 4.5e-05,
        "reload_max_diff_lbmol_h": 0.0
    },
    {
        "P_top_bar": 5.0,
        "P_top_psia": 72.5189,
        "R": 7.5,
        "x_D_CH3OH": 0.998678,
        "x_B_H2O": 0.996362,
        "T_top_C": 69.5197,
        "T_bot_C": 158.2053,
        "D_total_lbmol_h": 21.976578,
        "B_total_lbmol_h": 8.000041,
        "Q_cond_BTU_h": -3064588.0,
        "Q_reb_BTU_h": 3129992.0,
        "Q_reb_kW": 917.31,
        "ss_run_rc": 0,
        "reload_rc": 0,
        "closure_lbmol_h": 4e-05,
        "reload_max_diff_lbmol_h": 0.0
    }
],
}

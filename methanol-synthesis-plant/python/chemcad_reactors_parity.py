r"""ChemCAD NXT COM sweep for R-401 / R-402 / R-403 reactor parity fixtures.

STATUS (2026-12-27, updated): the design basis and sweep grids are
LOCKED (user direction, 2026-12-27, second task) and recorded in
LOCKED below. Gate 1 remains blocked only on the three donor
simulations: this script does not produce reactor_parity_fixtures.json
until the donor files named in DONORS exist in
C:\ChemCAD-scratch\methanol-masters\ on LG-laptop and contain the
required unit operations. No fixture number is fabricated.

Why the donors are still missing (verified 2026-12-27 on LG-laptop):
  * The only staged donor simulations are
      C:\ChemCAD-scratch\methanol-masters\sim_ab_srk.ccsim  (one EREA
        unit, the lumped equilibrium R-403; SRK, mode index 9)
      C:\ChemCAD-scratch\methanol-masters\sim_c_nrtl.ccsim  (one TOWR
        unit, the refining column; NRTL, mode index 25)
    Reading the .ccsim XML members directly confirms the unit types:
    EREA and TOWR only. No GIBS and no KREA unit exists in any donor.
  * CHEMCAD.VBServer is load / run / read / save-existing only; it
    cannot create a flowsheet or a unit operation from scratch, and a
    unit operation's type is not a settable parameter (proven
    2026-12-12, nvidia4060 Session 1: the vendor EREA donor runs
    clean; GIBS showed no conversion). R-401 (GIBS), R-402 (adiabatic
    GIBS) and R-403 (cooled KREA in PFR mode) must therefore first be
    built in the ChemCAD GUI on LG-laptop and saved under the exact
    donor file names in DONORS.

Pattern: this file is the Windows-side worker, run inside interactive
Session 1 on the ChemCAD host, serialised via
Global\ChemCAD_COM_Mutex by C:\ChemCAD-scratch\chemcad_mutex_run.py,
exactly as chemcad_hero3x3_win.py is run by run_chemcad_hero3x3.py.
SRK thermodynamic mode index 9 throughout the synthesis section.

Run modes (any platform, no COM needed):
  python chemcad_reactors_parity.py --preflight
      Validate REQUIRED_INPUTS and the donor unit types (the .ccsim
      files are ZIP archives; their XML members name the unit types).
      Exit 2 and print every blocker if anything is missing.
  python chemcad_reactors_parity.py --check-basis
      Unit-basis check that CAN be done today, against the verified
      EREA reference in simulator_reference.py (see CHECK_BASIS).
Run mode (Windows, Session 1, mutex wrapper only):
  python chemcad_reactors_parity.py --run
      Preflight first; on success, execute the three sweeps and write
      reactor_parity_fixtures.json beside this file.

Symbols (SI unless named): T temperature, degree Celsius (degC) or
kelvin (K) as named; P pressure, bar or psia as named; n_i molar flow
of species i, kmol/h in fixtures (the COM interface reports lbmol/h;
the conversion is applied at export); Q heat duty, kW in fixtures
(COM reports BTU/h); S/C steam-to-carbon molar ratio (dimensionless);
z axial coordinate in the R-403 tubes, m; L tube length, m;
T_c coolant (boiling-water) temperature, degC; U overall heat-transfer
coefficient, W/(m^2 K); rho_b catalyst bulk density, kg/m^3.
Species: H2 hydrogen, CO carbon monoxide, CO2 carbon dioxide,
CH4 methane, N2 nitrogen, O2 oxygen, H2O water, CH3OH methanol.
Reactions: SMR steam methane reforming, CH4 + H2O -> CO + 3 H2;
WGS water-gas shift, CO + H2O -> CO2 + H2; RWGS its reverse.
"""
import json
import os
import sys
import zipfile

# ---------------------------------------------------------------------------
# Design basis that IS sourced from this repository (do not edit casually).
# ---------------------------------------------------------------------------
SOURCED = {
    # theory.md (methanol-synthesis-plant), reference [20]: preheater
    # outlet / R-401 inlet 380 degC, R-401 outlet 850 degC, 3800 kPa.
    "r401_outlet_T_C": 850.0,
    "r401_outlet_P_bar": 38.0,          # 3800 kPa, task specification
    "r401_inlet_T_C": 380.0,
    # explorer_model.py: combined reforming split, 38% of natural gas
    # plus 100% of steam to R-401; 62% of natural gas bypasses to R-402.
    "ng_split_to_r401": 0.38,
    # eo_core PlantInputs defaults (eo_sim/crates/eo_core/src/plant.rs):
    "ng_kg_h": 38000.0,
    "sc_ratio_overall": 0.703,          # overall steam-to-carbon ratio
    "o2_kg_h": 22000.0,
    # explorer_model.py: local R-401 S/C = 0.703 / 0.38 = 1.85.
    "sc_ratio_local_r401": 1.85,
    # simulator_reference.py SECTION_AB: the verified EREA R-403 feed.
    "r403_erea_feed": {
        "T_C": 220.0, "P_bar": 50.0, "total_lbmol_h": 295.0,
        "components_lbmol_h": {"H2": 200.0, "CO": 60.0, "CO2": 20.0,
                               "CH4": 10.0, "N2": 5.0},
    },
    # Task specification for the R-403 KREA sweep (coolant temperature
    # T_c in degC, pressure P in bar):
    "r403_Tc_C_grid": [230.0, 250.3, 265.0],
    "r403_P_bar_grid": [50.0, 65.0, 80.0],
    "r403_Tc_nominal_C": 250.3,         # also theory.md: 40 bar BWR drum
}

# ---------------------------------------------------------------------------
# LOCKED design basis (user direction, 2026-12-27, second task).
# Donor file names are paths to be built in the ChemCAD GUI on
# LG-laptop; preflight checks their existence and unit types.
# ---------------------------------------------------------------------------
LOCKED = {
    "donor_r401": "r401_gibs.ccsim",        # GIBS, SRK mode 9
    "donor_r402": "r402_atr_gibs.ccsim",    # adiabatic GIBS (Q = 0)
    "donor_r403_krea": "r403_krea_pfr.ccsim",  # KREA, PFR mode
    # R-403 Lurgi boiling-water reactor geometry:
    "r403_tube_count": 3000,          # N_t, tubes (dimensionless)
    "r403_tube_id_m": 0.038,          # D_i, tube inside diameter, m
    "r403_tube_length_m": 7.0,       # L, tube length, m
    "r403_rho_b_kg_m3": 1190.0,       # rho_b, catalyst bulk density
    "r403_U_W_m2K": 400.0,            # U, overall coefficient
    "r403_Tc_C": 250.3,               # T_c, coolant temperature, degC
    "r403_dP_bar": 0.0,               # isobaric base case
    "r403_T_in_C": 220.0,             # feed inlet temperature, degC
    # Sweep grids:
    "r401_sc_grid": [0.55, 0.703, 0.90],   # overall S/C, at 850 C / 38 bar
    "r402_o2_ng_grid": [0.50, 0.58, 0.66],  # O2/NG MASS ratio
    "r402_sc_grid": [0.55, 0.703, 0.90],    # overall S/C
    "r403_Tc_C_grid": [230.0, 250.3, 265.0],
    "r403_P_bar_grid": [50.0, 65.0, 80.0],
}

# Vanden Bussche & Froment (1996) LHHW kinetics, locked 2026-12-27.
# Basis: partial pressures p_i in bar, T in kelvin,
# R = 8.31446 J/(mol K), rates in mol/(kg_cat s).
# Rate law (form verified against the UMD worksheet for the paper's
# Table 2 and Processes 2024, 12, 1598, Table 2):
#   DEN = 1 + k3 * (p_H2O / p_H2) + k1 * sqrt(p_H2) + k2 * p_H2O
#   r_MeOH = k4 * p_CO2 * p_H2
#            * (1 - (p_CH3OH * p_H2O) / (K_E1 * p_CO2 * p_H2^3)) / DEN^3
#   r_RWGS = k5 * p_CO2
#            * (1 - (p_H2O * p_CO) / (K_E2 * p_CO2 * p_H2)) / DEN
# where K_E1 and K_E2 are the equilibrium constants of the CO2
# hydrogenation and of the reverse water-gas shift respectively, in
# the log10 forms below. Roles: k1 hydrogen adsorption (bar^-0.5),
# k2 water adsorption (bar^-1), k3 water/hydrogen site-blocking ratio
# (dimensionless), k4 methanol rate constant (mol/(kg_cat s bar^2)),
# k5 RWGS rate constant (mol/(kg_cat s bar)).
VBF1996 = {
    "R_J_molK": 8.31446,
    "k1": (0.499, 17197.0),        # 0.499 * exp(17197 / (R T))
    "k2": (6.62e-11, 124119.0),    # 6.62e-11 * exp(124119 / (R T))
    "k3": 3453.38,                 # constant
    "k4": (1.07, 36696.0),         # 1.07 * exp(36696 / (R T))
    "k5": (1.22e10, -94765.0),     # 1.22e10 * exp(-94765 / (R T))
    "log10_K_E1": (3066.0, -10.592),   # 3066.0 / T - 10.592
    "log10_K_E2": (-2073.0, 2.029),    # -2073.0 / T + 2.029
}

REQUIRED_INPUTS = dict(LOCKED)
REQUIRED_INPUTS["vbf1996_kinetics"] = VBF1996

DONORS = {
    # unit type each donor must contain, checked from its .ccsim XML
    "donor_r401": ("GIBS", "EREA"),
    "donor_r402": ("GIBS",),
    "donor_r403_krea": ("KREA",),
}

MASTERS_DIR = r"C:\ChemCAD-scratch\methanol-masters"
LBMOL_TO_KMOL = 0.45359237
BTUH_TO_KW = 0.00029307107

# Unit-basis check available today (Phase 1, step 3, partial): the
# verified EREA reference states P in both units; 681.678 psia must
# equal 47.0 bar. The KREA kinetic unit basis CANNOT be checked until
# a KREA donor exists; preflight reports that as a blocker, and no
# kinetic value is entered anywhere in this file before then.
CHECK_BASIS = {"psia": 681.678, "bar": 47.0, "bar_per_psia": 0.0689476}


def donor_unit_types(path):
    """Unit-type strings named in a .ccsim file's XML members."""
    found = set()
    with zipfile.ZipFile(path) as z:
        for name in z.namelist():
            if name.lower().endswith(".xml"):
                text = z.read(name).decode("utf-8", "replace")
                for t in ("GIBS", "EREA", "KREA", "STOIC", "TOWR"):
                    if t in text:
                        found.add(t)
    return sorted(found)


def preflight(masters_dir=MASTERS_DIR):
    blockers = []
    for key, value in REQUIRED_INPUTS.items():
        if value is None:
            blockers.append(f"REQUIRED_INPUTS[{key!r}] is None (unsourced)")
    for key, accepted in DONORS.items():
        name = REQUIRED_INPUTS.get(key)
        if not name:
            continue
        path = os.path.join(masters_dir, name)
        if not os.path.exists(path):
            blockers.append(f"donor {name} not staged in {masters_dir}")
            continue
        types = donor_unit_types(path)
        if not any(t in types for t in accepted):
            blockers.append(
                f"donor {name} contains unit types {types}, needs one of {accepted}")
    # The two donors that DO exist today, reported for the record:
    notes = []
    for existing in ("sim_ab_srk.ccsim", "sim_c_nrtl.ccsim"):
        path = os.path.join(masters_dir, existing)
        if os.path.exists(path):
            notes.append(f"{existing}: unit types {donor_unit_types(path)}")
    return blockers, notes


def check_basis():
    got_bar = CHECK_BASIS["psia"] * CHECK_BASIS["bar_per_psia"]
    ok = abs(got_bar - CHECK_BASIS["bar"]) < 0.01
    print(f"EREA reference pressure: {CHECK_BASIS['psia']} psia = "
          f"{got_bar:.3f} bar (stated {CHECK_BASIS['bar']} bar): "
          f"{'PASS' if ok else 'FAIL'}")
    print("KREA kinetic unit basis: LOCKED to bar and mol/(kg_cat s) "
          "(user direction, 2026-12-27); still NOT VERIFIED against a "
          "KREA donor, because no KREA donor exists yet.")
    print("SRK enthalpy / Cp parity vs eo_sim physics: NOT CHECKABLE "
          "without the R-401/R-402/R-403 runs this script cannot yet make.")
    return 0 if ok else 1


def run_sweeps():
    raise RuntimeError(
        "unreachable while preflight fails; the sweep bodies are "
        "implemented only after the donors and REQUIRED_INPUTS exist, "
        "following the LoadSim / PutUnitOpPar / SSRunAllUnits / "
        "SaveSimulation / reload pattern of chemcad_hero3x3_win.py")


def main(argv):
    if "--check-basis" in argv:
        return check_basis()
    if "--preflight" in argv or "--run" in argv:
        blockers, notes = preflight()
        for n in notes:
            print(f"NOTE: {n}")
        if blockers:
            print(f"GATE 1 PREFLIGHT: FAIL ({len(blockers)} blockers)")
            for b in blockers:
                print(f"  BLOCKER: {b}")
            return 2
        if "--run" in argv:
            run_sweeps()
        print("GATE 1 PREFLIGHT: PASS")
        return 0
    print(__doc__)
    return 64


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))

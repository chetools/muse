r"""ChemCAD NXT COM sweep for R-401 / R-402 / R-403 reactor parity fixtures.

STATUS (2026-12-27, respec-and-sweep job muse_methanol_respec_sweep_20261227_r1):
the three donor simulations are staged in
C:\ChemCAD-scratch\methanol-masters\ (r401_gibs.ccsim and
r402_atr_gibs.ccsim from the Gasification example, GIBS unit ide 2,
inlet stream 3, outlet stream 4; r403_krea_pfr.ccsim from the Kinetic
reactor example, KREA units ide 1-4).  This script re-specifies scratch
copies in C:\ChemCAD-scratch\work\ to the 8-component methanol basis
and runs the R-401 and R-402 Gibbs (GIBS) sweeps.  R-403 is reported
BLOCKED, fail-closed, for the exact reason recorded in the fixtures:
the donor KREA reaction set is the position-based esterification
power-law pair, and the Vanden Bussche & Froment (1996) LHHW rate law
cannot be entered through the XML unit-spec block or through
PutKineticReactionPar (which exposes only the frequency factor and
activation energy per reaction); it needs a user rate expression
compiled in the ChemCAD GUI.  No R-403 number is fabricated.

Thermo verification (2026-12-27, from the .ccsim XML Settings block):
sim_ab_srk.ccsim is NOT SRK despite its name.  Its Settings say
k-value option "Peng-Robinson" legacy_id 9 and h-model
"Peng-Robinson" legacy_id 5 (ThermalModes modek=9, modeh=5), and it
carries 12 components (IDs 49, 48, 1, 2, 3, 4, 6, 8, 46, 47, 62, 117).
SRK is modek=3 / modeh=3, as in the Gasification donor (Settings
k/h "SRK" legacy_id 3).  The re-specification therefore transplants
the component block from sim_ab_srk.ccsim, restricted to the
8 methanol species below, and sets SRK modek=3 / modeh=3 /
VapEOSModel=3.  Earlier notes calling mode index 9 "SRK" are wrong.

Re-specification recipe (verified 2026-12-27 on LG-laptop):
  1. Replace the TLK block with sim_ab's, NumberOfComponents=8,
     ComponentIDs = [1, 48, 49, 2, 46, 47, 62, 117], ThermalModes
     modek=3, modeh=3, imms=0, Misc04 VapEOSModel=3.
  2. Replace Settings with sim_ab's, k/h options set to SRK / 3.
  3. Resize every stream Components list to 8 zero entries
     (the deterministic zero encoding used by all three donors).
     Omitting this step, or omitting the .ppdb member, makes
     LoadSim hang; keeping the donor .ppdb is required.
  4. Merge the missing component property rows from sim_ab's .ppdb
     into the donor .ppdb (ACE OLEDB): MAINDATA, GUID_TRANSLATION,
     ATOMS, SYNONYM, LIBRARY, OLD_COMPONENT_GROUP_DATA, EBIPS.
     Without this, CH4/CH3OH (Gasification donor) or
     H2/CO/CO2/CH4/N2/O2/CH3OH (Kinetic donor) have no property
     data, component names fall back to the numeric ID, and the
     Gibbs reactor does not react.

COM pattern (verified 2026-12-27): late-bound Dispatch does not
expose LoadSim/SSRunAllUnits as methods, so those (and
SaveSimulation/CloseSimulation) go through InvokeTypes with the
chemcad.tlb dispids 44 / 20 / 41 / 42.  GetStreamInfo /
GetUnitOpInfo are flagged as methods and return CDispatch objects
whose methods are likewise flagged (the chemcad_hero3x3_win.py
pattern).  Run inside interactive Session 1, serialised via
Global\ChemCAD_COM_Mutex by C:\ChemCAD-scratch\chemcad_mutex_run.py.

GIBS unit parameters (unit ide 2, verified by mode scan 2026-12-27):
par 2 = thermal mode (1 adiabatic Q=0, 2 specified outlet T,
3 specified duty), par 3 = 1 (donor value, kept), par 4 = outlet
temperature in degR (specified-T mode; updated to the adiabatic
outlet T otherwise), par 5 = duty in BTU/h (0 in adiabatic mode).
Outlet pressure equals feed pressure (38 bar here).

Sweep basis (locked design basis below): R-401 feed is normalised
to 100 kmol/h CH4 to R-401 (38% of natural gas, pure CH4) plus all
of the steam, so local S/C = overall S/C / 0.38; feed 380 degC,
38 bar, outlet specified 850 degC.  R-402 feed is the R-401 outlet
at the same overall S/C (850 degC) mixed in the donor MIXE unit
with the 62% bypass CH4 (163.158 kmol/h on this basis) plus O2 at
the locked O2/NG mass ratio (total NG 263.158 kmol/h CH4 =
4221.3 kg/h), bypass stream at 380 degC, 38 bar, adiabatic.
Equilibrium composition and adiabatic outlet T are scale-invariant
on this basis; duties are reported on this basis.

Run modes:
  python chemcad_reactors_parity.py --preflight
      Validate donors and the thermo verification.  Any platform.
  python chemcad_reactors_parity.py --check-basis
      Unit-basis arithmetic check.  Any platform.
  python chemcad_reactors_parity.py --run
      Windows Session 1 under the mutex wrapper only.  Re-specifies
      the scratch donors, runs the sweeps, writes
      reactor_parity_fixtures.json beside this file.  Exit 0 only
      if all three reactors ran; exit 3 if fixtures were written
      with a reactor blocked (currently R-403).

Symbols (SI unless named): T temperature, degC or K as named;
P pressure, bar; n_i molar flow of species i, kmol/h in fixtures
(COM reports lbmol/h; converted at export); Q heat duty, kW in
fixtures (COM reports BTU/h); S/C steam-to-carbon molar ratio;
T_c coolant temperature, degC; U overall heat-transfer coefficient,
W/(m^2 K); rho_b catalyst bulk density, kg/m^3.
Species: H2 hydrogen, CO carbon monoxide, CO2 carbon dioxide,
CH4 methane, N2 nitrogen, O2 oxygen, H2O water, CH3OH methanol.
"""
import copy
import json
import os
import sys
import zipfile
import xml.etree.ElementTree as ET

# ---------------------------------------------------------------------------
# Design basis sourced from this repository (do not edit casually).
# ---------------------------------------------------------------------------
SOURCED = {
    "r401_outlet_T_C": 850.0,
    "r401_outlet_P_bar": 38.0,
    "r401_inlet_T_C": 380.0,
    "ng_split_to_r401": 0.38,
    "ng_kg_h": 38000.0,
    "sc_ratio_overall": 0.703,
    "o2_kg_h": 22000.0,
    "sc_ratio_local_r401": 1.85,
    "r403_erea_feed": {
        "T_C": 220.0, "P_bar": 50.0, "total_lbmol_h": 295.0,
        "components_lbmol_h": {"H2": 200.0, "CO": 60.0, "CO2": 20.0,
                               "CH4": 10.0, "N2": 5.0},
    },
    "r403_Tc_C_grid": [230.0, 250.3, 265.0],
    "r403_P_bar_grid": [50.0, 65.0, 80.0],
    "r403_Tc_nominal_C": 250.3,
}

# LOCKED design basis (user direction, 2026-12-27).
LOCKED = {
    "donor_r401": "r401_gibs.ccsim",        # GIBS ide 2, SRK modek 3
    "donor_r402": "r402_atr_gibs.ccsim",    # adiabatic GIBS (Q = 0)
    "donor_r403_krea": "r403_krea_pfr.ccsim",  # KREA, PFR mode
    "r403_tube_count": 3000,
    "r403_tube_id_m": 0.038,
    "r403_tube_length_m": 7.0,
    "r403_rho_b_kg_m3": 1190.0,
    "r403_U_W_m2K": 400.0,
    "r403_Tc_C": 250.3,
    "r403_dP_bar": 0.0,
    "r403_T_in_C": 220.0,
    "r401_sc_grid": [0.55, 0.703, 0.90],   # overall S/C, 850 C / 38 bar
    "r402_o2_ng_grid": [0.50, 0.58, 0.66],  # O2/NG MASS ratio
    "r402_sc_grid": [0.55, 0.703, 0.90],    # overall S/C
    "r403_Tc_C_grid": [230.0, 250.3, 265.0],
    "r403_P_bar_grid": [50.0, 65.0, 80.0],
}

# Vanden Bussche & Froment (1996) LHHW kinetics, locked 2026-12-27.
# Basis: partial pressures p_i in bar, T in kelvin,
# R = 8.31446 J/(mol K), rates in mol/(kg_cat s).
VBF1996 = {
    "R_J_molK": 8.31446,
    "k1": (0.499, 17197.0),
    "k2": (6.62e-11, 124119.0),
    "k3": 3453.38,
    "k4": (1.07, 36696.0),
    "k5": (1.22e10, -94765.0),
    "log10_K_E1": (3066.0, -10.592),
    "log10_K_E2": (-2073.0, 2.029),
}

REQUIRED_INPUTS = dict(LOCKED)
REQUIRED_INPUTS["vbf1996_kinetics"] = VBF1996

DONORS = {
    "donor_r401": ("GIBS", "EREA"),
    "donor_r402": ("GIBS",),
    "donor_r403_krea": ("KREA",),
}

MASTERS_DIR = r"C:\ChemCAD-scratch\methanol-masters"
WORK_DIR = r"C:\ChemCAD-scratch\work"
LBMOL_TO_KMOL = 0.45359237
KMOL_TO_LBMOL = 1.0 / LBMOL_TO_KMOL
BTUH_TO_KW = 0.00029307107
BAR_TO_PSIA = 14.503773773
MW = {"CH4": 16.043, "O2": 31.999}

# 8-component methanol basis: (symbol, ChemCAD component ID), in
# stream-position order.  IDs verified against sim_ab_srk.ccsim
# GUID_TRANSLATION and live GetComponentNameByPosBaseOne calls.
SPECIES = [("H2", 1), ("CO", 48), ("CO2", 49), ("CH4", 2),
           ("N2", 46), ("O2", 47), ("H2O", 62), ("CH3OH", 117)]
ZERO_ITEM = ("4c354bd6926fd07ef43c15ee9bb8b3b846524334a"
             "14079f25efdb9095ebd6177")

CHECK_BASIS = {"psia": 681.678, "bar": 47.0, "bar_per_psia": 0.0689476}

R403_BLOCKER = (
    "KREA custom LHHW kinetics cannot be patched via XML or COM: "
    "the donor KREA units carry the position-based esterification "
    "power-law reaction pair (GetKineticReactionPar exposes only "
    "par 1 frequency factor and par 2 activation energy per "
    "reaction: rxn1 29000/7150, rxn2 7380/7150; stoichiometry and "
    "orders are not exposed, and the XML eqs values are encoded). "
    "The Vanden Bussche & Froment LHHW rate law therefore needs a "
    "user rate expression entered and compiled in the ChemCAD GUI "
    "(or a donor built there with the two methanol reactions, "
    "3000 tubes, D_i=0.038 m, L=7.0 m, rho_b=1190 kg/m3, "
    "U=400 W/(m2 K), T_c=250.3 C).  Re-specified scratch donor "
    "loads and runs, but with esterification stoichiometry mapped "
    "onto species positions 1-4 and a reactor mass-balance error, "
    "so no R-403 fixture numbers are reported."
)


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


def _main_xml(z):
    names = [n for n in z.namelist()
             if n.lower().endswith(".xml")
             and "economics" not in n.lower()
             and "upconvert" not in n.lower()
             and "last" not in n.lower()]
    return names[0]


def thermo_of(path):
    """(modek, modeh, k option, h option, component IDs) from XML."""
    with zipfile.ZipFile(path) as z:
        root = ET.fromstring(z.read(_main_xml(z)))
    tlk = root.find("TLK")
    tm = tlk.find("ThermalModes")
    opts = {}
    for s in root.find("Settings"):
        if "option" in s.get("type_label", ""):
            opts[s.get("type_label")] = (s.get("value"),
                                         s.get("legacy_id"))
    ids = [int(c.get("ID")) for c in tlk.find("ComponentIDs")]
    return {"modek": tm.get("modek"), "modeh": tm.get("modeh"),
            "k_option": opts.get("k value option"),
            "h_option": opts.get("h model option"),
            "component_ids": ids}


def preflight(masters_dir=MASTERS_DIR):
    blockers, notes = [], []
    for key, value in REQUIRED_INPUTS.items():
        if value is None:
            blockers.append(f"REQUIRED_INPUTS[{key!r}] is None")
    for key, accepted in DONORS.items():
        name = REQUIRED_INPUTS.get(key)
        path = os.path.join(masters_dir, name)
        if not os.path.exists(path):
            blockers.append(f"donor {name} not staged in {masters_dir}")
            continue
        types = donor_unit_types(path)
        if not any(t in types for t in accepted):
            blockers.append(
                f"donor {name} contains unit types {types}, "
                f"needs one of {accepted}")
    src = os.path.join(masters_dir, "sim_ab_srk.ccsim")
    if os.path.exists(src):
        th = thermo_of(src)
        notes.append(
            f"sim_ab_srk.ccsim thermo: modek={th['modek']} "
            f"k={th['k_option']} modeh={th['modeh']} "
            f"h={th['h_option']} components={th['component_ids']} "
            f"(Peng-Robinson, not SRK; SRK is modek=3)")
        missing = [cid for _, cid in SPECIES
                   if cid not in th["component_ids"]]
        if missing:
            blockers.append(
                f"sim_ab_srk.ccsim lacks species IDs {missing}")
    else:
        blockers.append("sim_ab_srk.ccsim not staged (component source)")
    return blockers, notes


def check_basis():
    got_bar = CHECK_BASIS["psia"] * CHECK_BASIS["bar_per_psia"]
    ok = abs(got_bar - CHECK_BASIS["bar"]) < 0.01
    print(f"EREA reference pressure: {CHECK_BASIS['psia']} psia = "
          f"{got_bar:.3f} bar (stated {CHECK_BASIS['bar']} bar): "
          f"{'PASS' if ok else 'FAIL'}")
    print("SRK is ThermalModes modek=3 (Gasification donor Settings "
          "k/h = SRK legacy 3); sim_ab_srk.ccsim modek=9 is "
          "Peng-Robinson.  Sweeps use SRK modek=3.")
    return 0 if ok else 1


# ---------------------------------------------------------------------------
# Re-specification (Windows host; zip/XML part is platform-neutral).
# ---------------------------------------------------------------------------
def _patched_xml(data, src_root):
    root = ET.fromstring(data)
    old = root.find("TLK")
    idx = list(root).index(old)
    root.remove(old)
    tlk = copy.deepcopy(src_root.find("TLK"))
    tlk.find("GeneralInfo").set("NumberOfComponents", str(len(SPECIES)))
    cids = tlk.find("ComponentIDs")
    for c in list(cids):
        cids.remove(c)
    for _sym, cid in SPECIES:
        ET.SubElement(cids, "Component", {"ID": str(cid)})
    tm = tlk.find("ThermalModes")
    tm.set("modek", "3")
    tm.set("modeh", "3")
    tm.set("imms", "0")
    misc4 = tlk.find("Misc04")
    if misc4 is not None:
        misc4.set("VapEOSModel", "3")
    root.insert(idx, tlk)
    old = root.find("Settings")
    idx = list(root).index(old)
    root.remove(old)
    settings = copy.deepcopy(src_root.find("Settings"))
    for s in settings:
        if s.get("type_label") in ("k value option", "h model option"):
            s.set("value", "SRK")
            s.set("legacy_id", "3")
    root.insert(idx, settings)
    streams = root.find("Streams")
    if streams is not None:
        for s in streams:
            comp = s.find("Components")
            if comp is not None:
                for it in list(comp):
                    comp.remove(it)
                for k in range(len(SPECIES)):
                    ET.SubElement(comp, "item",
                                  {"key": str(k), "data": ZERO_ITEM})
            s1 = s.find("Settings1")
            if s1 is not None:
                s1.set("sfi", "0")
    return ET.tostring(root, encoding="utf-8", xml_declaration=True)


def _extract_ppdb(ccsim_path, out_path):
    with zipfile.ZipFile(ccsim_path) as z:
        member = [n for n in z.namelist()
                  if n.lower().endswith(".ppdb")][0]
        with open(out_path, "wb") as f:
            f.write(z.read(member))
    return out_path


def _merge_ppdb(src_ppdb, donor_ppdb, out_ppdb):
    """Insert missing target-species property rows into donor ppdb."""
    import shutil
    import win32com.client

    def open_db(path, mode):
        c = win32com.client.Dispatch("ADODB.Connection")
        c.Open("Provider=Microsoft.ACE.OLEDB.12.0;"
               f"Data Source={path};Mode={mode};")
        return c

    shutil.copyfile(donor_ppdb, out_ppdb)
    src = open_db(src_ppdb, "Read")
    id2guid = {}
    rs = src.Execute(
        "SELECT THE_GUID, OLD_CHEMCAD_ID FROM GUID_TRANSLATION")[0]
    while not rs.EOF:
        id2guid[int(rs.Fields(1).Value)] = rs.Fields(0).Value
        rs.MoveNext()
    dst = open_db(out_ppdb, "ReadWrite")
    existing = set()
    rs = dst.Execute("SELECT OLD_CHEMCAD_ID FROM GUID_TRANSLATION")[0]
    while not rs.EOF:
        existing.add(int(rs.Fields(0).Value))
        rs.MoveNext()
    inserted = {}
    for _sym, cid in SPECIES:
        if cid in existing:
            continue
        guid = id2guid[cid]
        for table, gfield in (
                ("MAINDATA", "THE_GUID"),
                ("GUID_TRANSLATION", "THE_GUID"),
                ("ATOMS", "THE_GUID"),
                ("SYNONYM", "THE_GUID"),
                ("LIBRARY", "THE_GUID"),
                ("OLD_COMPONENT_GROUP_DATA", "THE_GUID"),
                ("EBIPS", "GUID_COMPONENT")):
            srs = src.Execute(
                f"SELECT * FROM [{table}] WHERE [{gfield}]='{guid}'")[0]
            fields = [srs.Fields(i).Name
                      for i in range(srs.Fields.Count)]
            drs = win32com.client.Dispatch("ADODB.Recordset")
            drs.Open(f"SELECT * FROM [{table}] WHERE 1=0", dst, 1, 3)
            cnt = 0
            while not srs.EOF:
                drs.AddNew()
                for i, f in enumerate(fields):
                    v = srs.Fields(i).Value
                    if v is not None:
                        drs.Fields(f).Value = v
                drs.Update()
                cnt += 1
                srs.MoveNext()
            drs.Close()
            inserted.setdefault(cid, {})[table] = cnt
    dst.Close()
    src.Close()
    return inserted


def respecify(donor_name, masters_dir=MASTERS_DIR, work_dir=WORK_DIR):
    """Write a re-specified scratch copy; return its path."""
    os.makedirs(work_dir, exist_ok=True)
    src_path = os.path.join(masters_dir, "sim_ab_srk.ccsim")
    with zipfile.ZipFile(src_path) as z:
        src_root = ET.fromstring(z.read(_main_xml(z)))
    ppdb_dir = os.path.join(work_dir, "ppdb")
    os.makedirs(ppdb_dir, exist_ok=True)
    src_ppdb = _extract_ppdb(src_path,
                             os.path.join(ppdb_dir, "sim_ab.ppdb"))
    donor_path = os.path.join(masters_dir, donor_name)
    donor_ppdb = _extract_ppdb(
        donor_path, os.path.join(ppdb_dir, donor_name + ".ppdb"))
    merged_ppdb = os.path.join(ppdb_dir, donor_name + ".merged.ppdb")
    _merge_ppdb(src_ppdb, donor_ppdb, merged_ppdb)
    with open(merged_ppdb, "rb") as f:
        ppdb_bytes = f.read()
    out_path = os.path.join(work_dir, donor_name)
    with zipfile.ZipFile(donor_path) as zin, \
            zipfile.ZipFile(out_path, "w",
                            zipfile.ZIP_DEFLATED) as zout:
        for item in zin.infolist():
            if item.filename.lower().endswith(".ppdb"):
                zout.writestr(item, ppdb_bytes)
                continue
            data = zin.read(item.filename)
            if (item.filename.lower().endswith(".xml")
                    and "economics" not in item.filename.lower()
                    and "upconvert" not in item.filename.lower()):
                data = _patched_xml(data, src_root)
            zout.writestr(item, data)
    return out_path


# ---------------------------------------------------------------------------
# COM sweep driver (Windows Session 1 only).
# ---------------------------------------------------------------------------
def _c2r(tc):
    return (tc + 273.15) * 9.0 / 5.0


class ChemCad:
    """InvokeTypes Load/Run/Save/Close; flagged stream/unit info."""

    def __init__(self):
        import win32com.client
        self.srv = win32com.client.Dispatch("CHEMCAD.VBServer")
        self.ole = self.srv._oleobj_
        self.srv._FlagAsMethod("GetStreamInfo")
        self.srv._FlagAsMethod("GetUnitOpInfo")
        self.si = None
        self.ui = None

    def load(self, path):
        rc = self.ole.InvokeTypes(44, 0, 1, (2, 0),
                                  ((12, 1), (12, 1)), path, 0)
        if rc != 0:
            raise RuntimeError(f"LoadSim({path}) rc={rc}")
        self.si = self.srv.GetStreamInfo()
        self.ui = self.srv.GetUnitOpInfo()
        for o, ms in (
                (self.si, ["GetNoOfComponents",
                           "GetComponentIDByPosBaseOne",
                           "GetComponentNameByPosBaseOne",
                           "GetStreamByID", "PutStreamByID"]),
                (self.ui, ["GetUnitOpPar", "PutUnitOpPar",
                           "GetUnitOpRunTimeErrorCode",
                           "GetUnitOpRunTimeErrorStr"])):
            for m in ms:
                o._FlagAsMethod(m)
        return rc

    def components(self):
        n = int(self.si.GetNoOfComponents())
        return [{"pos": p,
                 "id": int(self.si.GetComponentIDByPosBaseOne(p)),
                 "name": str(self.si.GetComponentNameByPosBaseOne(p))}
                for p in range(1, n + 1)]

    def put_stream(self, sid, t_c, p_bar, flows_kmol):
        """flows_kmol: {symbol: kmol/h}."""
        import pythoncom
        from win32com.client import VARIANT
        arr = [0.0] + [float(flows_kmol.get(sym, 0.0)) * KMOL_TO_LBMOL
                       for sym, _cid in SPECIES] + [0.0]
        return self.si.PutStreamByID(
            sid, float(_c2r(t_c)), float(p_bar * BAR_TO_PSIA), 1.0, 0.0,
            VARIANT(pythoncom.VT_ARRAY | pythoncom.VT_R4, arr))

    def read_stream(self, sid):
        import pythoncom
        from win32com.client import VARIANT

        def byref():
            return VARIANT(pythoncom.VT_R4 | pythoncom.VT_BYREF, 0.0)
        tv, pv, vf, h = byref(), byref(), byref(), byref()
        f = VARIANT(pythoncom.VT_ARRAY | pythoncom.VT_R4
                    | pythoncom.VT_BYREF, [0.0] * (len(SPECIES) + 2))
        self.si.GetStreamByID(sid, tv, pv, vf, h, f)
        arr = list(f.value) if f.value else [0.0] * (len(SPECIES) + 2)
        flows = {sym: round(float(arr[i + 1]) * LBMOL_TO_KMOL, 6)
                 for i, (sym, _cid) in enumerate(SPECIES)}
        return {"T_C": round(float(tv.value) * 5.0 / 9.0 - 273.15, 4),
                "P_bar": round(float(pv.value) / BAR_TO_PSIA, 5),
                "vap_frac": round(float(vf.value), 6),
                "H_kW": round(float(h.value) * BTUH_TO_KW, 3),
                "components_kmol_h": flows,
                "total_kmol_h": round(sum(flows.values()), 6)}

    def get_par(self, uid, pid):
        import pythoncom
        from win32com.client import VARIANT
        v = VARIANT(pythoncom.VT_R4 | pythoncom.VT_BYREF, 0.0)
        self.ui.GetUnitOpPar(v, pid, uid)
        return float(v.value)

    def put_par(self, uid, pid, value):
        return self.ui.PutUnitOpPar(uid, pid, float(value))

    def run(self):
        return self.ole.InvokeTypes(20, 0, 1, (2, 0), ())

    def save(self):
        return self.ole.InvokeTypes(41, 0, 1, (2, 0), ())

    def close(self):
        rc = self.ole.InvokeTypes(42, 0, 1, (2, 0), ())
        self.si = self.ui = None
        return rc

    def unit_error(self, uid):
        return [int(self.ui.GetUnitOpRunTimeErrorCode(uid)),
                str(self.ui.GetUnitOpRunTimeErrorStr(uid))]


_ELEMENTS = {  # atoms per molecule: C, H, O, N
    "H2": (0, 2, 0, 0), "CO": (1, 0, 1, 0), "CO2": (1, 0, 2, 0),
    "CH4": (1, 4, 0, 0), "N2": (0, 0, 0, 2), "O2": (0, 0, 2, 0),
    "H2O": (0, 2, 1, 0), "CH3OH": (1, 4, 1, 0),
}


def _elemental_closure(in_flows, out_flows):
    worst = 0.0
    for e in range(4):
        ein = sum(_ELEMENTS[s][e] * in_flows.get(s, 0.0)
                  for s, _ in SPECIES)
        eout = sum(_ELEMENTS[s][e] * out_flows.get(s, 0.0)
                   for s, _ in SPECIES)
        worst = max(worst, abs(ein - eout))
    return round(worst, 8)


def _gibs_run(cc, scratch, feed_a, feed_b, thermal_mode, t_out_c=None):
    """One GIBS case on the donor flowsheet (MIXE 1, GIBS 2, HTXR 3).

    feed_a / feed_b: (T_C, P_bar, {symbol: kmol/h}) on streams 1/2.
    Returns the fixture run dict; stream 3 is GIBS inlet, 4 outlet.
    """
    import shutil
    case_path = os.path.join(WORK_DIR, "gibs_case.ccsim")
    shutil.copyfile(scratch, case_path)
    cc.load(case_path)
    comps = cc.components()
    names_ok = all(c["name"] not in (str(c["id"]), "")
                   for c in comps)
    if not names_ok or [c["id"] for c in comps] != [cid for _, cid
                                                   in SPECIES]:
        cc.close()
        raise RuntimeError(f"component respec failed: {comps}")
    cc.put_stream(1, feed_a[0], feed_a[1], feed_a[2])
    cc.put_stream(2, feed_b[0], feed_b[1], feed_b[2])
    cc.put_par(2, 2, thermal_mode)
    cc.put_par(2, 3, 1)
    if thermal_mode == 2:
        cc.put_par(2, 4, _c2r(t_out_c))
    if thermal_mode == 1:
        cc.put_par(2, 5, 0.0)
    run_rc = cc.run()
    s_in = cc.read_stream(3)
    s_out = cc.read_stream(4)
    duty_kw = round(cc.get_par(2, 5) * BTUH_TO_KW, 3)
    err = cc.unit_error(2)
    err_mix = cc.unit_error(1)
    cc.close()
    in_flows = {}
    for feed in (feed_a, feed_b):
        for sym, v in feed[2].items():
            in_flows[sym] = in_flows.get(sym, 0.0) + v
    closure = _elemental_closure(in_flows,
                                 s_out["components_kmol_h"])
    ok = (run_rc == 0 and err[0] == 0 and err_mix[0] == 0
          and closure <= 1e-3)
    return {"run_rc": run_rc, "gibs_error": err, "mixer_error": err_mix,
            "inlet_stream_3": s_in, "outlet_stream_4": s_out,
            "Q_kW": duty_kw, "elemental_closure_kmol_h": closure,
            "pass": bool(ok)}


def run_sweeps():
    blockers, notes = preflight()
    for n in notes:
        print(f"NOTE: {n}", flush=True)
    if blockers:
        for b in blockers:
            print(f"BLOCKER: {b}", flush=True)
        raise RuntimeError("preflight failed; no sweeps run")
    scratch = {key: respecify(LOCKED[key])
               for key in ("donor_r401", "donor_r402",
                           "donor_r403_krea")}
    print(f"respecified scratch donors: {scratch}", flush=True)
    cc = ChemCad()
    split = SOURCED["ng_split_to_r401"]
    ch4_r401 = 100.0                      # kmol/h basis
    ch4_total = ch4_r401 / split          # 263.158 kmol/h
    ch4_bypass = ch4_total - ch4_r401     # 163.158 kmol/h
    ng_kg_h = ch4_total * MW["CH4"]

    r401_runs, r401_outlet = [], {}
    for sc in LOCKED["r401_sc_grid"]:
        steam = ch4_total * sc            # all steam to R-401
        run = _gibs_run(
            cc, scratch["donor_r401"],
            (SOURCED["r401_inlet_T_C"], SOURCED["r401_outlet_P_bar"],
             {"CH4": ch4_r401}),
            (SOURCED["r401_inlet_T_C"], SOURCED["r401_outlet_P_bar"],
             {"H2O": steam}),
            thermal_mode=2, t_out_c=SOURCED["r401_outlet_T_C"])
        run.update({"sc_overall": sc, "sc_local_r401": round(sc / split, 6),
                    "feed_CH4_kmol_h": ch4_r401,
                    "feed_H2O_kmol_h": round(steam, 6),
                    "T_out_spec_C": SOURCED["r401_outlet_T_C"],
                    "P_bar": SOURCED["r401_outlet_P_bar"]})
        r401_runs.append(run)
        r401_outlet[sc] = run["outlet_stream_4"]["components_kmol_h"]
        print(f"R-401 S/C={sc}: T_out="
              f"{run['outlet_stream_4']['T_C']} C Q={run['Q_kW']} kW "
              f"pass={run['pass']}", flush=True)

    r402_runs = []
    for sc in LOCKED["r402_sc_grid"]:
        for ratio in LOCKED["r402_o2_ng_grid"]:
            o2_kmol = ratio * ng_kg_h / MW["O2"]
            run = _gibs_run(
                cc, scratch["donor_r402"],
                (SOURCED["r401_outlet_T_C"],
                 SOURCED["r401_outlet_P_bar"], dict(r401_outlet[sc])),
                (SOURCED["r401_inlet_T_C"],
                 SOURCED["r401_outlet_P_bar"],
                 {"CH4": ch4_bypass, "O2": o2_kmol}),
                thermal_mode=1)
            run.update({"sc_overall": sc, "o2_ng_mass_ratio": ratio,
                        "feed_bypass_CH4_kmol_h": round(ch4_bypass, 6),
                        "feed_O2_kmol_h": round(o2_kmol, 6),
                        "P_bar": SOURCED["r401_outlet_P_bar"],
                        "adiabatic_Q_kW_spec": 0.0})
            r402_runs.append(run)
            print(f"R-402 S/C={sc} O2/NG={ratio}: T_out="
                  f"{run['outlet_stream_4']['T_C']} C "
                  f"Q={run['Q_kW']} kW pass={run['pass']}", flush=True)

    fixtures = {
        "metadata": {
            "job_id": "muse_methanol_respec_sweep_20261227_r1",
            "generated_by": "chemcad_reactors_parity.py --run "
                            "(Session 1, InvokeTypes dispids 44/20, "
                            "Global\\ChemCAD_COM_Mutex)",
            "species": [{"symbol": s, "chemcad_id": cid}
                        for s, cid in SPECIES],
            "thermo": "SRK, ThermalModes modek=3 modeh=3 "
                      "(sim_ab_srk.ccsim modek=9 is Peng-Robinson, "
                      "verified from its Settings block)",
            "donors": {k: LOCKED[k] for k in
                       ("donor_r401", "donor_r402", "donor_r403_krea")},
            "units": {"GIBS_ide": 2, "GIBS_inlet_stream": 3,
                      "GIBS_outlet_stream": 4, "MIXE_ide": 1},
            "basis": "100 kmol/h CH4 to R-401 (38% NG split, pure "
                     "CH4); total NG 263.158 kmol/h; all steam to "
                     "R-401; R-402 feed = R-401 outlet at same S/C "
                     "mixed with 163.158 kmol/h bypass CH4 at "
                     "380 C plus O2 by O2/NG mass ratio",
            "locked": LOCKED,
        },
        "r401": {"status": "done", "runs": r401_runs},
        "r402": {"status": "done", "runs": r402_runs},
        "r403": {"status": "blocked", "runs": [],
                 "blocker": R403_BLOCKER,
                 "geometry_locked": {
                     k: LOCKED[k] for k in LOCKED
                     if k.startswith("r403_")},
                 "vbf1996_kinetics": VBF1996},
    }
    out_path = os.path.join(os.path.dirname(os.path.abspath(__file__)),
                            "reactor_parity_fixtures.json")
    with open(out_path, "w", encoding="utf-8") as f:
        json.dump(fixtures, f, indent=2)
        f.write("\n")
    print(f"fixtures written: {out_path} "
          f"r401={len(r401_runs)} r402={len(r402_runs)} r403=0 "
          f"(blocked)", flush=True)
    all_pass = all(r["pass"] for r in r401_runs + r402_runs)
    # R-403 is blocked (see R403_BLOCKER): fail-closed exit 3 even
    # though the GIBS fixtures above are complete and verified.
    return 0 if all_pass and fixtures["r403"]["status"] == "done" else 3


def main(argv):
    if "--check-basis" in argv:
        return check_basis()
    if "--preflight" in argv:
        blockers, notes = preflight()
        for n in notes:
            print(f"NOTE: {n}")
        if blockers:
            print(f"PREFLIGHT: FAIL ({len(blockers)} blockers)")
            for b in blockers:
                print(f"  BLOCKER: {b}")
            return 2
        print("PREFLIGHT: PASS")
        return 0
    if "--run" in argv:
        return run_sweeps()
    print(__doc__)
    return 64


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))

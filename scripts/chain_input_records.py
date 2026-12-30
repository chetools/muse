"""ChemCAD-side input-basis record builder for the chain harness.

Pure Python (no COM, no Windows imports) so the production builder
is unit-testable anywhere: ``chemcad_chain_ext`` delegates to
:func:`chemcad_inputs` here, and ``test_chain_input_check`` imports
it directly.

Truthfulness rules (verifier round 2, 2026-12-30):

* ``thermo_model`` and ``readback_donor_thermo`` are read back from
  the actual donor file each unit runs in (Settings k/h model
  options + BIP table members), never a hardcoded matching string.
  The readback is an asserted ``readback_*`` field in
  ``chain_input_check``: a missing/unreadable donor trips.
* Boundary feeds (C-401 NG, C-402 O2, R-401 split NG + steam)
  record composition/flow/T/P values, asserted against the Rust
  record.  Flows are computed with the same locked plant inputs
  and molar masses ``chain_point`` passes to the donor runs.
* Chained feeds record this side's actual upstream outlet
  composition/flow/T/P from the chain outputs (``out``) when they
  exist; in the pre-check (``out=None``, before any chain run)
  they are ``None`` with ``chained_reason`` saying so.  Values are
  record-only because each side's feed is its own upstream output;
  the feed definition is asserted.
* T-402 records the donor column basis actually set in
  ``run_t402``: top pressure 145 kPa (par 34) plus 25 kPa column
  drop (par 24), i.e. a 145-to-170 kPa stage profile, empty/ideal
  column-effective BIPs, and tray efficiency pars 32/33 set by the
  harness from the Rust calibrated value -- labelled as such in
  ``efficiency_provenance``, not presented as a donor basis.  The
  Rust solver is uniform-pressure with fitted BIPs and a calibrated
  Murphree efficiency, so the check trips on all three until actual
  ChemCAD parameters are extracted and used unchanged in Rust
  (replica principle; fitting is not validation).
* ``bip_values`` is ``None`` where the actual ChemCAD BIP values
  live only in the donor .ppdb (unreadable here, extraction
  needed) and ``[]`` for T-402, whose SCDS column-effective BIP
  set is measured empty/ideal.  ``None`` trips the check.
"""
import zipfile
import xml.etree.ElementTree as ET

# Molar masses (kg/kmol) and locked plant feeds: identical to the
# values chain_point passes to the donor runs.  Species order
# [H2, CO, CO2, CH4, N2, O2, H2O, CH3OH].
MW = [2.016, 28.01, 44.01, 16.043, 28.014, 31.999, 18.015, 32.042]
NG_KG_H = 38000.0
SC_RATIO = 0.703
O2_KG_H = 22000.0
CO2_KG_H = 12000.0

BIP_UNREADABLE = "donor_ppdb_values_unreadable_extraction_needed"
CHAINED_REASON = (
    "chained_upstream_outlet_each_side_own_output_"
    "definition_asserted_values_record_only")
BOUNDARY_REASON = "boundary_feed_values_asserted_not_chained"
PRECHECK_REASON = (
    "pre_check_before_chain_run_chained_values_not_yet_exist_"
    "recorded_from_chain_outputs_only_after_passing_pre_check")


def boundary_feeds():
    """Locked plant boundary feed flows (kmol/h, species order)."""
    mw_ng = 0.985 * MW[3] + 0.015 * MW[4]
    n_ng = NG_KG_H / mw_ng
    ng = [0.0] * 8
    ng[3] = 0.985 * n_ng
    ng[4] = 0.015 * n_ng
    steam = [0.0] * 8
    steam[6] = SC_RATIO * ng[3]
    o2 = [0.0] * 8
    o2[5] = O2_KG_H / MW[5]
    co2 = [0.0] * 8
    co2[2] = CO2_KG_H / MW[2]
    return {"ng": ng, "steam": steam, "o2": o2, "co2": co2}


def donor_thermo(path, source_role):
    """Read back thermo actually in a donor file: Settings k/h
    model options + BIP table member sizes ($BIPTBL/$SRK.UF).
    BIP values inside the .ppdb are not readable here (ACE OLEDB
    extraction route).  Any failure returns an ``error`` dict,
    which the input check asserts on (unreadable trips)."""
    try:
        with zipfile.ZipFile(path) as z:
            names = z.namelist()
            xmls = [n for n in names if n.lower().endswith(".xml")
                    and "economics" not in n.lower()
                    and "_last" not in n.lower()
                    and "upconvert" not in n.lower()]
            root = ET.fromstring(z.read(xmls[0]))
            settings = {}
            for e in root.iter():
                if e.tag == "setting":
                    settings[e.get("type_label")] = e.get("value")
            bip_members = {n: len(z.read(n)) for n in names
                           if "BIP" in n.upper()
                           or n.upper().endswith(".UF")}
        return {"source_role": source_role,
                "k_model": settings.get("k value option"),
                "h_model": settings.get("h model option"),
                "bip_members": bip_members}
    except Exception as e:  # unreadable donor: asserted, trips
        return {"source_role": source_role, "k_model": None,
                "h_model": None, "error": repr(e)}


def _add(a, b):
    return [x + y for x, y in zip(a, b)]


def _scale(a, k):
    return [x * k for x in a]


def chemcad_inputs(point, out, donors, r403_fixture_total):
    """Per-unit ChemCAD input record for chain_input_check.

    ``point``: sweep point dict.  ``out``: chain_point outputs, or
    None for the pre-check before any chain run (chained values
    then recorded as None with the pre-check reason).  ``donors``:
    {role: donor .ccsim path} including "t402" for the built T-402
    donor actually run.  Spec fields are the exact values passed
    to the donor runs in chain_point/run_t402.
    """
    p_loop = point["p_loop_kpa"]
    t_flash_k = point["t_flash_c"] + 273.15
    feeds = boundary_feeds()
    ng, steam, o2 = feeds["ng"], feeds["steam"], feeds["o2"]
    thermo = {k: donor_thermo(v, k) for k, v in donors.items()}

    def chained(unit):
        """Actual chained feed (flows, T_K, P_kPa) from chain
        outputs, or (None, None, None) pre-check / boundary."""
        if out is None:
            return None, None, None
        units = out.get("units", {})
        r402_flows = units.get("R-402", {}).get("flows")
        fresh = out.get("fresh")
        converted = out.get("converted")
        crude = out.get("crude")
        vapour = out.get("vapour")
        recycle = out.get("recycle")
        t402 = out.get("t402", {})
        table = {
            "E-401": (ng, units.get("C-401", {}).get("T_out_K"),
                      4200.0),
            "R-402": (
                _add(_add(units.get("R-401", {}).get("flows")
                          or [0.0] * 8, _scale(ng, 0.62)), o2),
                None, 3600.0),
            "E-402": (r402_flows,
                      units.get("R-402", {}).get("T_out_K"), 3600.0),
            "E-403": (r402_flows, 573.15, 3500.0),
            "V-401": (r402_flows, 313.15, 3350.0),
            "C-403": (fresh, 313.15, 3300.0),
            "E-404": (fresh, units.get("C-403", {}).get("T_out_K"),
                      p_loop + 350.0),
            "R-403": (_add(fresh, recycle)
                      if fresh and recycle else None,
                      493.15, p_loop),
            "V-402": (converted, t_flash_k, p_loop - 150.0),
            "SP-401": (vapour, t_flash_k, p_loop - 150.0),
            "C-404": (recycle, t_flash_k, p_loop - 200.0),
            "E-405": (converted, point["t_r403_c"] + 273.15,
                      p_loop),
            "E-406": (converted, 393.15, p_loop - 50.0),
            "T-401": (crude, out.get("t401_feed_t_k"), 190.0),
            "T-402": (
                [0.0] * 6 + [t402.get("feed_h2o"),
                             t402.get("feed_meoh")]
                if t402 else None,
                t402.get("feed_T_K"), 161.5),
            "E-410": (_scale(t402["D"]["flows"], 1.0 + 1.55)
                      if t402.get("D") else None,
                      out.get("e410_feed_t_k"), 150.0),
            "E-404bin": (t402["D"]["flows"] if t402.get("D")
                         else None,
                         out.get("e404bin_feed_t_k"), 130.0),
        }
        return table.get(unit, (None, None, None))

    def rec(unit, donor_key, model=None, bip_state="loaded",
            bip_values=None, bip_provenance=BIP_UNREADABLE,
            boundary=False, **kw):
        if donor_key is None:
            readback = {"source_role": "splitter_no_donor_thermo",
                        "k_model": "none", "h_model": "none",
                        "bip_members": {}}
        else:
            readback = thermo[donor_key]
        flows, t_k, p_kpa = (None, None, None) if boundary \
            else chained(unit)
        if boundary:
            reason = BOUNDARY_REASON
        elif out is None:
            reason = PRECHECK_REASON
        else:
            reason = CHAINED_REASON
        r = {"thermo_model": model or readback["k_model"],
             "bip_state": bip_state, "bip_values": bip_values,
             "bip_provenance": bip_provenance,
             "feed_definition": "chained_upstream_outlet",
             "chained_feed_flows": flows,
             "chained_feed_t_k": t_k,
             "chained_feed_p_kpa": p_kpa,
             "chained_reason": reason,
             "readback_donor_thermo": readback}
        r.update(kw)
        return r

    r401_feed = _add(_scale(ng, 0.38), steam)
    units = {
        "C-401": rec("C-401", "compressor", boundary=True,
                     feed_definition="plant_ng_feed",
                     feed_flows=ng, feed_t_k=298.15,
                     feed_p_kpa=2800.0, p_out_kpa=4200.0, eta=0.75),
        "C-402": rec("C-402", "compressor", boundary=True,
                     feed_definition="plant_o2_feed",
                     feed_flows=o2, feed_t_k=298.15,
                     feed_p_kpa=101.0, p_out_kpa=3900.0, eta=0.75),
        "R-401": rec("R-401", "r401", boundary=True,
                     feed_definition="38pct_ng_plus_steam",
                     feed_flows=r401_feed, feed_t_k=653.15,
                     feed_p_kpa=3800.0, thermal_spec="t_out",
                     t_out_spec_k=1123.15, ng_split_frac=0.38),
        "R-402": rec("R-402", "r402",
                     feed_definition="r401_out_plus_bypass_plus_o2",
                     p_kpa=3600.0, thermal_spec="adiabatic",
                     feed_parts_t_k=[1123.15, 653.15, 423.15]),
        "E-401": rec("E-401", "compressor", t_out_spec_k=653.15,
                     p_kpa=4200.0),
        "E-402": rec("E-402", "compressor", t_out_spec_k=573.15,
                     p_kpa=3600.0),
        "E-403": rec("E-403", "compressor", t_out_spec_k=313.15,
                     p_kpa=3500.0),
        "V-401": rec("V-401", "compressor", t_k=313.15,
                     p_kpa=3350.0),
        "C-403": rec("C-403", "compressor", feed_t_k=313.15,
                     p_in_kpa=3300.0, p_out_kpa=p_loop + 350.0,
                     eta=0.75),
        "E-404": rec("E-404", "compressor", t_out_spec_k=318.15,
                     p_kpa=p_loop + 350.0),
        "R-403": rec("R-403", "r403", feed_t_k=493.15,
                     p_kpa=p_loop,
                     t_spec_k=point["t_r403_c"] + 273.15,
                     fixture_total_kmol_h=r403_fixture_total,
                     model_form="isothermal_krea"),
        "V-402": rec("V-402", "compressor", t_k=t_flash_k,
                     p_kpa=p_loop - 150.0),
        "SP-401": rec("SP-401", None, model="none",
                      bip_state="empty", bip_values=[],
                      bip_provenance="no_thermo_splitter",
                      purge_frac=point["purge_frac"]),
        "C-404": rec("C-404", "compressor", feed_t_k=t_flash_k,
                     p_in_kpa=p_loop - 200.0,
                     p_out_kpa=p_loop + 300.0, eta=0.75),
        "E-405": rec("E-405", "compressor",
                     t_in_spec_k=point["t_r403_c"] + 273.15,
                     t_out_spec_k=393.15, p_kpa=p_loop),
        "E-406": rec("E-406", "compressor", t_in_spec_k=393.15,
                     t_out_spec_k=t_flash_k, p_kpa=p_loop - 50.0),
        "T-401": rec("T-401", "t401",
                     feed_definition="letdown_crude_190kpa",
                     feed_p_kpa=190.0,
                     pressure_profile_kpa=[185.0] * 12,
                     stages=12, feed_stage=5, reflux_ratio=1.25,
                     bottoms_frac=0.9047),
        # Donor column basis set in run_t402: par 34 top pressure
        # 145 kPa + par 24 column drop 25 kPa (bottoms 170 kPa),
        # pars 32/33 tray efficiency set by the harness from the
        # Rust calibrated value, column-effective BIPs empty/ideal.
        "T-402": rec(
            "T-402", "t402", bip_state="empty", bip_values=[],
            bip_provenance="empty_ideal_column_effective_measured",
            feed_definition="t401_bottoms_meoh_plus_wash_water_0.06",
            feed_vf=0.0,
            pressure_profile_kpa=[145.0 + 25.0 * j / 59.0
                                  for j in range(60)],
            stages=60, feed_stage=40, efficiency=0.79308685,
            efficiency_provenance=(
                "harness_set_par32_33_from_rust_calibrated_value_"
                "not_donor_basis"),
            reflux_ratio=1.55, distillate_recovery=0.9985),
        "E-410": rec("E-410", "binary",
                     feed_definition="reflux_plus_distillate_vapour",
                     p_kpa=150.0),
        "E-404bin": rec("E-404bin", "binary",
                        feed_definition="distillate_liquid",
                        t_out_spec_k=313.15, p_kpa=130.0),
    }
    return units

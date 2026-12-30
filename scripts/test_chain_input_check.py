"""Deterministic tests for the chain input-basis check.

No ChemCAD needed.  Runnable from the repo root
(``python3 scripts/test_chain_input_check.py``) or from scripts/
(``python3 -m unittest test_chain_input_check``); the sys.path
insert below makes both work.

The synthetic tests prove the check trips on the mismatched T-402
basis (donor 145-to-170 kPa profile, empty BIPs, vapour feed
versus Rust uniform 157.5 kPa solver pressure, fitted NRTL BIPs,
liquid feed).  The production-builder tests call the actual
ChemCAD record builder (chain_input_records.chemcad_inputs, the
builder chemcad_chain_ext delegates to) against the Rust solver
basis and prove it trips on pressure profile and fitted-vs-empty
BIP; the Rust builder itself (eo_core::input_record) is proven by
its Rust unit tests to state the uniform/fitted/calibrated basis.
"""
import copy
import os
import sys
import tempfile
import unittest
import zipfile

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from chain_input_check import UNITS, InputMismatch, check_inputs, require_pass
from chain_input_records import chemcad_inputs

RUST_T402_BIP = [-1.37625, 419.22161, 0.0, 0.14373, 325.59906, 0.0,
                 0.0, 0.0, 0.29189]


def _unit(**kw):
    base = {"thermo_model": "SRK", "bip_state": "loaded",
            "bip_values": [0.01], "bip_provenance": "databank",
            "feed_definition": "chained_upstream_outlet",
            "chained_feed_flows": [100.0, 10.0],
            "chained_feed_t_k": 313.15, "chained_feed_p_kpa": 3300.0,
            "chained_reason": "record_only_test"}
    base.update(kw)
    return base


def matched_inputs():
    """Nominal-point specified basis, identical on both sides."""
    p_loop = 7150.0
    units = {
        "C-401": _unit(feed_definition="plant_ng_feed",
                       feed_flows=[0, 0, 0, 2300.0, 35.0, 0, 0, 0],
                       feed_t_k=298.15, feed_p_kpa=2800.0,
                       p_out_kpa=4200.0, eta=0.75),
        "C-402": _unit(feed_definition="plant_o2_feed",
                       feed_flows=[0, 0, 0, 0, 0, 687.5, 0, 0],
                       feed_t_k=298.15, feed_p_kpa=101.0,
                       p_out_kpa=3900.0, eta=0.75),
        "R-401": _unit(feed_definition="38pct_ng_plus_steam",
                       feed_flows=[0, 0, 0, 874.0, 13.3, 0, 1617.0, 0],
                       feed_t_k=653.15, feed_p_kpa=3800.0,
                       thermal_spec="t_out", t_out_spec_k=1123.15,
                       ng_split_frac=0.38),
        "R-402": _unit(feed_definition="r401_out_plus_bypass_plus_o2",
                       p_kpa=3600.0, thermal_spec="adiabatic",
                       feed_parts_t_k=[1123.15, 653.15, 423.15]),
        "E-401": _unit(t_out_spec_k=653.15, p_kpa=4200.0),
        "E-402": _unit(t_out_spec_k=573.15, p_kpa=3600.0),
        "E-403": _unit(t_out_spec_k=313.15, p_kpa=3500.0),
        "V-401": _unit(t_k=313.15, p_kpa=3350.0),
        "C-403": _unit(feed_t_k=313.15, p_in_kpa=3300.0,
                       p_out_kpa=p_loop + 350.0, eta=0.75),
        "E-404": _unit(t_out_spec_k=318.15, p_kpa=p_loop + 350.0),
        "R-403": _unit(feed_t_k=493.15, p_kpa=p_loop,
                       t_spec_k=528.15,
                       fixture_total_kmol_h=133.809749,
                       model_form="isothermal_krea"),
        "V-402": _unit(t_k=313.15, p_kpa=p_loop - 150.0),
        "SP-401": _unit(purge_frac=0.036),
        "C-404": _unit(feed_t_k=313.15, p_in_kpa=p_loop - 200.0,
                       p_out_kpa=p_loop + 300.0, eta=0.75),
        "E-405": _unit(t_in_spec_k=528.15, t_out_spec_k=393.15,
                       p_kpa=p_loop),
        "E-406": _unit(t_in_spec_k=393.15, t_out_spec_k=313.15,
                       p_kpa=p_loop - 50.0),
        "T-401": _unit(thermo_model="NRTL",
                       feed_definition="letdown_crude_190kpa",
                       feed_p_kpa=190.0,
                       pressure_profile_kpa=[185.0] * 12,
                       stages=12, feed_stage=5, reflux_ratio=1.25,
                       bottoms_frac=0.9047),
        "T-402": _unit(
            thermo_model="NRTL", bip_values=list(RUST_T402_BIP),
            feed_definition="t401_bottoms_meoh_plus_wash_water_0.06",
            feed_vf=0.0,
            pressure_profile_kpa=[157.5] * 60,
            stages=60, feed_stage=40, efficiency=0.79308685,
            efficiency_provenance="calibrated",
            reflux_ratio=1.55, distillate_recovery=0.9985),
        "E-410": _unit(thermo_model="NRTL",
                       feed_definition="reflux_plus_distillate_vapour",
                       p_kpa=150.0),
        "E-404bin": _unit(thermo_model="NRTL",
                          feed_definition="distillate_liquid",
                          t_out_spec_k=313.15, p_kpa=130.0),
    }
    assert set(units) == set(UNITS), set(UNITS) ^ set(units)
    return copy.deepcopy(units), copy.deepcopy(units)


class TestInputCheck(unittest.TestCase):
    def test_matched_basis_passes(self):
        cc, rust = matched_inputs()
        result = check_inputs(cc, rust)
        self.assertTrue(result["passed"], result["mismatches"])
        self.assertTrue(require_pass(result))

    def test_trips_on_old_t402_setup(self):
        """Mismatched setup: donor 145-170 kPa profile / empty
        BIPs / vapour feed versus Rust uniform 157.5 kPa solver
        pressure / fitted NRTL BIPs / liquid feed."""
        cc, rust = matched_inputs()
        cc["T-402"]["pressure_profile_kpa"] = [
            145.0 + 25.0 * j / 59.0 for j in range(60)]
        cc["T-402"]["bip_state"] = "empty"
        cc["T-402"]["bip_values"] = []
        cc["T-402"]["feed_vf"] = 1.0
        result = check_inputs(cc, rust)
        self.assertFalse(result["passed"])
        fields = {(m["unit"], m["field"].split("[")[0])
                  for m in result["mismatches"]}
        self.assertIn(("T-402", "pressure_profile_kpa"), fields)
        self.assertIn(("T-402", "bip_state"), fields)
        self.assertIn(("T-402", "bip_values"), fields)
        self.assertIn(("T-402", "feed_vf"), fields)
        with self.assertRaises(InputMismatch):
            require_pass(result)

    def test_trips_on_pressure_mismatch_only(self):
        cc, rust = matched_inputs()
        cc["T-402"]["pressure_profile_kpa"] = [
            145.0 + 25.0 * j / 59.0 for j in range(60)]
        result = check_inputs(cc, rust)
        self.assertFalse(result["passed"])
        self.assertTrue(all(m["field"].startswith("pressure_profile")
                            for m in result["mismatches"]))

    def test_trips_on_bip_mismatch_only(self):
        cc, rust = matched_inputs()
        cc["T-402"]["bip_state"] = "empty"
        cc["T-402"]["bip_values"] = []
        result = check_inputs(cc, rust)
        self.assertFalse(result["passed"])
        fields = {m["field"].split("[")[0] for m in result["mismatches"]}
        self.assertEqual(fields, {"bip_state", "bip_values"})

    def test_trips_on_calibrated_vs_databank_bip_values(self):
        """Replica principle: fitted Rust BIPs against databank
        ChemCAD BIPs trip even when both sides are loaded NRTL."""
        cc, rust = matched_inputs()
        cc["T-402"]["bip_values"] = [-0.693, 172.987, 0.0, 2.7322,
                                     -617.269, 0.0, 0.0, 0.0, 0.3]
        result = check_inputs(cc, rust)
        self.assertFalse(result["passed"])
        self.assertTrue(all(m["field"].startswith("bip_values")
                            for m in result["mismatches"]))

    def test_unreadable_readback_trips(self):
        cc, rust = matched_inputs()
        cc["R-403"]["p_kpa"] = None
        del cc["V-402"]
        result = check_inputs(cc, rust)
        self.assertFalse(result["passed"])
        units = {m["unit"] for m in result["mismatches"]}
        self.assertEqual(units, {"R-403", "V-402"})

    def test_chained_feed_drift_recorded_not_asserted(self):
        cc, rust = matched_inputs()
        cc["T-402"]["chained_feed_flows"] = [1210.0, 72.0]
        rust["T-402"]["chained_feed_flows"] = [1217.0, 73.0]
        result = check_inputs(cc, rust)
        self.assertTrue(result["passed"], result["mismatches"])
        rec = result["records"]["T-402"]
        self.assertEqual(rec["chemcad"]["chained_feed_flows"],
                         [1210.0, 72.0])
        self.assertEqual(rec["rust"]["chained_feed_flows"],
                         [1217.0, 73.0])


def _donor_fixture(directory, name, k_model):
    path = os.path.join(directory, name + ".ccsim")
    xml = ("<sim><Settings>"
           '<setting type_label="k value option" value="%s"/>'
           '<setting type_label="h model option" value="SRK"/>'
           "</Settings></sim>" % k_model)
    with zipfile.ZipFile(path, "w") as z:
        z.writestr("sim.xml", xml)
        z.writestr("$BIPTBL", b"fixture")
    return path


class TestProductionBuilders(unittest.TestCase):
    """Production ChemCAD builder vs the Rust solver basis.

    The Rust side for non-T-402 units is copied from the ChemCAD
    record so the only mismatches are the T-402 basis fields; the
    Rust T-402 fields are the solver basis proven by the
    eo_core::input_record Rust unit tests (uniform T402_P_KPA
    profile, fitted BIPs, calibrated efficiency provenance).
    """

    def _chemcad_record(self, out=None):
        tmp = tempfile.mkdtemp()
        donors = {role: _donor_fixture(tmp, role, "NRTL")
                  for role in ("compressor", "r401", "r402", "r403",
                               "t401", "binary", "t402")}
        point = {"t_r403_c": 255.0, "purge_frac": 0.036,
                 "p_loop_kpa": 7150.0, "t_flash_c": 40.0}
        return chemcad_inputs(point, out, donors, 133.809749)

    def test_production_chemcad_builder_trips_vs_rust_basis(self):
        cc = self._chemcad_record()
        # Donor basis as actually set in run_t402.
        profile = cc["T-402"]["pressure_profile_kpa"]
        self.assertEqual(len(profile), 60)
        self.assertAlmostEqual(profile[0], 145.0)
        self.assertAlmostEqual(profile[-1], 170.0)
        self.assertEqual(cc["T-402"]["bip_state"], "empty")
        self.assertEqual(cc["T-402"]["bip_values"], [])
        self.assertIn("harness_set",
                      cc["T-402"]["efficiency_provenance"])
        self.assertEqual(
            cc["T-402"]["readback_donor_thermo"]["k_model"], "NRTL")
        # Boundary feeds recorded with values; chained pre-check
        # values absent with the pre-check reason.
        self.assertGreater(cc["C-401"]["feed_flows"][3], 2000.0)
        self.assertEqual(cc["C-401"]["feed_p_kpa"], 2800.0)
        self.assertGreater(cc["C-402"]["feed_flows"][5], 600.0)
        self.assertIsNone(cc["T-402"]["chained_feed_flows"])
        self.assertIn("pre_check", cc["T-402"]["chained_reason"])

        rust = copy.deepcopy(cc)
        rust["T-402"].update(
            thermo_model="NRTL", bip_state="loaded",
            bip_values=list(RUST_T402_BIP),
            bip_provenance="fitted_to_donor_vle_alpha_p1_r3_not_databank",
            pressure_profile_kpa=[157.5] * 60,
            efficiency_provenance=(
                "calibrated_murphree_vs_verified_column_purity"))
        result = check_inputs(cc, rust)
        self.assertFalse(result["passed"])
        fields = {(m["unit"], m["field"].split("[")[0])
                  for m in result["mismatches"]}
        t402_fields = {f for (u, f) in fields if u == "T-402"}
        self.assertEqual(t402_fields, {
            "pressure_profile_kpa", "bip_state", "bip_values",
            "bip_provenance", "efficiency_provenance"})
        # Every other unit trips only on unreadable donor BIP
        # values (extraction needed), nothing else.
        self.assertEqual(
            {f for (u, f) in fields if u != "T-402"}, {"bip_values"})
        with self.assertRaises(InputMismatch):
            require_pass(result)

    def test_production_builder_chained_values_from_outputs(self):
        out = {"units": {"C-401": {"T_out_K": 337.0},
                         "R-401": {"flows": [0.0] * 8},
                         "R-402": {"flows": [10.0] * 8,
                                   "T_out_K": 1100.0},
                         "C-403": {"T_out_K": 400.0}},
               "fresh": [5.0] * 8, "converted": [7.0] * 8,
               "crude": [3.0] * 8, "vapour": [9.0] * 8,
               "recycle": [11.0] * 8, "t401_feed_t_k": 320.0,
               "t402": {"feed_meoh": 100.0, "feed_h2o": 6.0,
                        "feed_T_K": 350.0,
                        "D": {"flows": [0.0] * 7 + [99.0]}},
               "e410_feed_t_k": 351.0, "e404bin_feed_t_k": 347.0}
        cc = self._chemcad_record(out=out)
        self.assertEqual(cc["T-402"]["chained_feed_flows"][7], 100.0)
        self.assertEqual(cc["T-402"]["chained_feed_flows"][6], 6.0)
        self.assertEqual(cc["T-402"]["chained_feed_p_kpa"], 161.5)
        self.assertIn("record_only", cc["T-402"]["chained_reason"])
        rust = copy.deepcopy(cc)
        rust["T-402"]["chained_feed_flows"] = [0.0] * 6 + [7.0, 101.0]
        result = check_inputs(cc, rust)
        rec = result["records"]["T-402"]
        self.assertEqual(rec["chained_delta"]["chained_feed_flows"][7],
                         1.0)

    def test_unreadable_donor_readback_trips(self):
        point = {"t_r403_c": 255.0, "purge_frac": 0.036,
                 "p_loop_kpa": 7150.0, "t_flash_c": 40.0}
        donors = {role: "/nonexistent/%s.ccsim" % role
                  for role in ("compressor", "r401", "r402", "r403",
                               "t401", "binary", "t402")}
        cc = chemcad_inputs(point, None, donors, 133.809749)
        rust = copy.deepcopy(cc)
        result = check_inputs(cc, rust)
        self.assertFalse(result["passed"])
        fields = {m["field"] for m in result["mismatches"]}
        self.assertIn("readback_donor_thermo", fields)

    def test_no_note_exemption(self):
        cc, rust = matched_inputs()
        cc["T-402"]["note_provenance"] = "fitted"
        rust["T-402"]["note_provenance"] = "databank"
        result = check_inputs(cc, rust)
        self.assertFalse(result["passed"])
        self.assertIn("note_provenance",
                      {m["field"] for m in result["mismatches"]})


if __name__ == "__main__":
    unittest.main()

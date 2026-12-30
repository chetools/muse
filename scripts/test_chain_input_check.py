"""Deterministic tests for the chain input-basis check.

No ChemCAD needed.  The central test proves the check trips on the
old T-402 setup (ChemCAD donor uniform 157.5 kPa, empty BIPs,
vapour feed versus Rust 145/170 kPa profile, loaded NRTL BIPs,
liquid feed), with separate negative coverage for a pressure-only
mismatch and a BIP-only mismatch.
"""
import copy
import unittest

from chain_input_check import UNITS, InputMismatch, check_inputs, require_pass

RUST_T402_BIP = [-1.37625, 419.22161, 0.0, 0.14373, 325.59906, 0.0,
                 0.0, 0.0, 0.29189]


def _unit(**kw):
    base = {"thermo_model": "SRK", "bip_state": "loaded",
            "bip_values": [0.01],
            "feed_definition": "chained_upstream_outlet",
            "chained_feed_flows": [100.0, 10.0],
            "chained_feed_t_k": 313.15, "chained_feed_p_kpa": 3300.0}
    base.update(kw)
    return base


def matched_inputs():
    """Nominal-point specified basis, identical on both sides."""
    p_loop = 7150.0
    units = {
        "C-401": _unit(feed_definition="plant_ng_feed",
                       feed_flows=[0, 0, 0, 2300.0, 35.0, 0, 0, 0],
                       feed_t_k=298.15, p_in_kpa=2800.0,
                       p_out_kpa=4200.0, eta=0.75),
        "C-402": _unit(feed_definition="plant_o2_feed",
                       feed_flows=[0, 0, 0, 0, 0, 687.5, 0, 0],
                       feed_t_k=298.15, p_in_kpa=101.0,
                       p_out_kpa=3900.0, eta=0.75),
        "R-401": _unit(feed_definition="38pct_ng_plus_steam",
                       feed_t_k=653.15, p_kpa=3800.0,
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
                       note_model_form="isothermal_krea_vs_jacket_pfr"),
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
            pressure_profile_kpa=[145.0 + 25.0 * j / 59.0
                                  for j in range(60)],
            stages=60, feed_stage=40, efficiency=0.79308685,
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
        """Old setup: uniform 157.5 kPa / empty BIPs / vapour feed
        versus Rust 145-170 kPa profile / NRTL BIPs / liquid feed."""
        cc, rust = matched_inputs()
        cc["T-402"]["pressure_profile_kpa"] = [157.5] * 60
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
        cc["T-402"]["pressure_profile_kpa"] = [157.5] * 60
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


if __name__ == "__main__":
    unittest.main()

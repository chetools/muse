import json, sys, tempfile, unittest
from datetime import date, timedelta
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent))
from guardrails import (vacuous_failures, parse_only_checks, filter_checks, red_proof,
 base_drift_failures, rule_metadata_failures, live_smoke, proof_sheet_failures, png_info, write_minimal_png)
from runner import vacuous_failures as runner_vacuous

KNOWN=["cross_surface_truth_drift","state_signal_contradiction","copy_budget_scope_gap"]
class TestVacuous(unittest.TestCase):
    def test_pass(self): self.assertEqual(vacuous_failures({"new_invariants":[{"id":"a","checked_nodes":2}],"findings":[]}),[])
    def test_zero_fails(self): self.assertEqual(len(vacuous_failures({"new_invariants":[{"id":"a","checked_nodes":0}],"findings":[]})),1)
    def test_runner_matches(self): self.assertEqual(runner_vacuous({"new_invariants":[{"id":"a","checked_nodes":0}],"findings":[]}), vacuous_failures({"new_invariants":[{"id":"a","checked_nodes":0}],"findings":[]}))
class TestOnlyChecks(unittest.TestCase):
    def test_unknown_is_red(self):
        sel,errs=parse_only_checks("bogus",KNOWN); self.assertTrue(errs)
    def test_empty_is_red(self): self.assertTrue(parse_only_checks("",KNOWN)[1])
    def test_filter_exact(self): self.assertEqual(filter_checks(KNOWN,["copy_budget_scope_gap"]),["copy_budget_scope_gap"])
    def test_red_proof(self): self.assertTrue(red_proof(KNOWN,"copy_budget_scope_gap"))
class TestBaseDrift(unittest.TestCase):
    def test_match_prefix(self): self.assertEqual(base_drift_failures({"base_commit_sha":"88f9eec123"},"88f9eec"),[])
    def test_drift(self): self.assertTrue(base_drift_failures({"base_commit_sha":"deadbeef"},"88f9eec"))
    def test_missing(self): self.assertTrue(base_drift_failures({},"88f9eec"))
class TestRuleMetadata(unittest.TestCase):
    def test_fresh_ok(self):
        today=date(2026,12,25); r=[{"id":"r1","created":"2026-12-20","review_by":"2027-01-10","status":"active"}]; self.assertEqual(rule_metadata_failures(r,today=today),[])
    def test_stale_fails(self):
        r=[{"id":"r1","created":"2026-01-01","review_by":"2026-01-20","status":"active"}]; self.assertTrue(rule_metadata_failures(r,today=date(2026,12,25)))
    def test_missing_fields(self): self.assertTrue(rule_metadata_failures([{"id":"x"}],today=date(2026,12,25)))
    def test_window_over_30(self):
        r=[{"id":"r1","created":"2026-12-01","review_by":"2027-02-01","status":"active"}]; self.assertTrue(rule_metadata_failures(r,today=date(2026,12,25)))
class TestLiveSmoke(unittest.TestCase):
    def test_ephemeral_smoke(self):
        with tempfile.TemporaryDirectory() as d:
            Path(d,"index.html").write_text("<h1>hi</h1>"); Path(d,"x.wasm").write_bytes(b"\x00asm")
            res=live_smoke(d); self.assertEqual(res["status"],200); self.assertNotEqual(res["port"],0); self.assertEqual(res["coop"],"same-origin"); self.assertEqual(res["wasm_content_type"],"application/wasm")
class TestProofSheet(unittest.TestCase):
    def test_1to1_ok(self):
        with tempfile.TemporaryDirectory() as d:
            p=Path(d)/"after_proof_sheet.png"; write_minimal_png(p); p.with_suffix(".json").write_text(json.dumps({"tiles":3}))
            self.assertEqual(proof_sheet_failures(p,3),[]); self.assertEqual(png_info(p)["width"],2)
    def test_mismatch(self):
        with tempfile.TemporaryDirectory() as d:
            p=Path(d)/"after_proof_sheet.png"; write_minimal_png(p); p.with_suffix(".json").write_text(json.dumps({"tiles":2}))
            self.assertTrue(proof_sheet_failures(p,3))
    def test_missing(self): self.assertTrue(proof_sheet_failures("/tmp/nope/after_proof_sheet.png",1))
    def test_not_png(self):
        with tempfile.TemporaryDirectory() as d:
            p=Path(d)/"after_proof_sheet.png"; p.write_text("nope"); self.assertTrue(proof_sheet_failures(p,1))
if __name__=="__main__": unittest.main()

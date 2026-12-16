"""Driver tests with a fake transport (no ChemCAD host needed).
Runnable standalone: python3 tests/test_extract.py"""
import json, sys, tempfile
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from vault.extract import (BATCH1_COMPONENTS, build_probe_snippet,
                           parse_probe_output, run_batch1)
from vault.core import OracleMismatch

PROPS = {"Tc_K": 647.1, "Pc_Pa": 22064000.0, "MW": 18.015}

def test_snippet_is_copy_only_and_complete():
    s = build_probe_snippet(BATCH1_COMPONENTS)
    assert "$env:CHEMCAD_SCRATCH" in s and "CHEMCAD.VBServer" in s
    for c in BATCH1_COMPONENTS: assert f"'{c}'" in s
    assert "VAULT_JSON=" in s

def test_parse_probe_output():
    out = "SCRATCH=C:\\x.ccsim\nVAULT_JSON=" + json.dumps([{"name": "Water", "props": PROPS}]) + "\n"
    assert parse_probe_output(out)[0]["props"] == PROPS
    try:
        parse_probe_output("no json here"); raise SystemExit("should have raised")
    except ValueError: pass

def _fake_runner(master, snippet, max_wall_secs=240):
    return [{"name": c, "props": dict(PROPS)} for c in BATCH1_COMPONENTS]

def test_pipeline_seals_and_commits_with_fake_transport():
    import subprocess
    with tempfile.TemporaryDirectory() as td:
        td = Path(td)
        kp = td / "k.txt"
        subprocess.run(["age-keygen", "-o", str(kp)], check=True, capture_output=True)
        pub = [l.split()[-1] for l in kp.read_text().splitlines() if "public key:" in l][0]
        idx = td / "coverage-index.json"; idx.write_text('{"batches":[]}')
        oracle = {c: dict(PROPS) for c in BATCH1_COMPONENTS}
        res = run_batch1("C:\\master.ccsim", td / "work", pub, idx,
                         runner=_fake_runner, live_oracle=oracle)
        shard = td / "work" / "batch-0001.json.zst.age"
        assert shard.exists() and res["bytes"] == shard.stat().st_size
        assert json.loads(idx.read_text())["batches"][-1]["batch"] == "batch-0001"
        # oracle is mandatory
        try:
            run_batch1("C:\\m", td / "w2", pub, idx, runner=_fake_runner, live_oracle=None)
            raise SystemExit("should have raised")
        except ValueError: pass
        # oracle rejects a >0.5% drift
        bad = {c: dict(PROPS) for c in BATCH1_COMPONENTS}
        bad["Water"] = dict(PROPS, Tc_K=PROPS["Tc_K"] * 1.02)
        try:
            run_batch1("C:\\m", td / "w3", pub, idx, runner=_fake_runner, live_oracle=bad)
            raise SystemExit("should have raised")
        except OracleMismatch: pass

if __name__ == "__main__":
    fns = [v for k, v in sorted(globals().items()) if k.startswith("test_")]
    for f in fns: f(); print(f"PASS {f.__name__}", flush=True)
    print(f"{len(fns)}/{len(fns)} passed")

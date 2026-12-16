"""Fault-injection + unit tests. Runnable with pytest or standalone:
python3 tests/test_vault.py  (no third-party deps)."""
import json, subprocess, sys, tempfile
from contextlib import contextmanager
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from vault.core import (BIPState, SparseBIP, OracleMismatch, check_oracle,
                        seal_bytes, canonical_json, commit_shard, bip_pairs)

@contextmanager
def raises(exc):
    try:
        yield
    except exc:
        return
    raise AssertionError(f"expected {exc.__name__}")

def test_three_state_bip():
    SparseBIP("Water","Nitrogen","NRTL",BIPState.MEASURED_NONZERO,params=[1.2,0.0],unit_basis="cal/mol",t_range_k=[273.15,373.15])
    SparseBIP("Water","Nitrogen","SRK",BIPState.EXPLICIT_ZERO,params=[0.0,0.0],unit_basis="-",t_range_k=None)
    m=SparseBIP("Water","Oxygen","PR",BIPState.MISSING_NOT_IN_DB,params=None,unit_basis="-",t_range_k=None)
    assert m.warning_flag
    with raises(ValueError): SparseBIP("a","b","SRK",BIPState.MEASURED_NONZERO,params=[0.0],unit_basis="-",t_range_k=None)
    with raises(ValueError): SparseBIP("a","b","SRK",BIPState.MISSING_NOT_IN_DB,params=[1.0],unit_basis="-",t_range_k=None)
    with raises(ValueError): SparseBIP("a","b","SRK",BIPState.EXPLICIT_ZERO,params=[0.5],unit_basis="-",t_range_k=None)

def test_seal_roundtrip_throwaway_key():
    with tempfile.TemporaryDirectory() as td:
        kp=Path(td)/"k.txt"; subprocess.run(["age-keygen","-o",str(kp)],check=True,capture_output=True)
        pub=[l.split()[-1] for l in kp.read_text().splitlines() if "public key:" in l][0]
        data=canonical_json({"batch_id":1,"x":[1,2]})
        sealed=seal_bytes(data,pub); assert sealed[:4]==b"age-"
        dec=subprocess.run(["age","-d","-i",str(kp)],input=sealed,capture_output=True,check=True).stdout
        plain=subprocess.run(["zstd","-d","-c"],input=dec,capture_output=True,check=True).stdout
        assert json.loads(plain)=={"batch_id":1,"x":[1,2]}
        with raises(ValueError): seal_bytes(data,"not-a-key")

def test_oracle_mismatch_rejection():
    live={"Psat":101325.0,"rho_L":997.0,"Cp_ig":75.3,"H_vap":40650.0}
    check_oracle({k:v*1.004 for k,v in live.items()},live)
    bad=dict(live); bad["Psat"]=live["Psat"]*1.02
    with raises(OracleMismatch): check_oracle(bad,live)
    check_oracle({"K":1.01},{"K":1.0},kind="binary_k")
    with raises(OracleMismatch): check_oracle({"K":1.02},{"K":1.0},kind="binary_k")

def test_atomic_shard_before_index():
    with tempfile.TemporaryDirectory() as td:
        tmp=Path(td); shard=tmp/"shards"; shard.mkdir(); idx=tmp/"coverage-index.json"
        idx.write_text(json.dumps({"extracted_components":[]})); order=[]
        commit_shard(b"AGEBYTES",shard/"batch-0001.json.zst.age",idx,{"batch":1},trace=order.append)
        assert order==["shard_write","shard_verify","index_update"], order
        assert json.loads(idx.read_text())["batches"][-1]=={"batch":1}
        idx2=tmp/"idx2.json"; idx2.write_text('{"extracted_components":[]}')
        def boom(p,t): raise IOError("drive down")
        with raises(IOError): commit_shard(b"X",shard/"batch-0002.json.zst.age",idx2,{"batch":2},trace=order.append,_index_writer=boom)
        assert json.loads(idx2.read_text())=={"extracted_components":[]}

def test_bip_pairs_cross_batch():
    pairs=bip_pairs(["A","B"],["C"])
    assert ("A","B") in pairs and ("A","C") in pairs and ("B","C") in pairs and len(pairs)==3

if __name__=="__main__":
    fns=[v for k,v in sorted(globals().items()) if k.startswith("test_")]
    for f in fns: f(); print(f"PASS {f.__name__}", flush=True)
    print(f"{len(fns)}/{len(fns)} passed")

"""Payload JSON serialization tests (no ChemCAD host needed).

Regression for the round-3 failure: main() died at json.dumps(payload)
with "TypeError: Object of type datetime is not JSON serializable" —
ADODB row values include datetime objects. The payload write in
main() therefore goes through _json_default, which renders
datetime/date as ISO 8601 and falls back to str() otherwise. The
win32 modules host_extract_batch imports at module level are stubbed
so the test runs anywhere. Runnable with pytest or standalone:
python3 tests/test_payload_serialization.py"""
import sys, types
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

for _name in ("win32com", "win32com.client"):
    sys.modules.setdefault(_name, types.ModuleType(_name))

import datetime, json

import vault.host_extract_batch as heb


def _fake_payload():
    """Payload shaped like main()'s, with datetime/date values in a
    fake extracted MAINDATA row (the round-3 failure mode)."""
    comps = {"46": {"guid": "{FAKE-GUID}",
                    "maindata": [{"COMPONENT_NAME": "Nitrogen",
                                  "MOLECULAR_WT": 28.014,
                                  "ROW_STAMP": datetime.datetime(
                                      2026, 12, 17, 12, 30, 5),
                                  "ROW_DATE": datetime.date(2026, 12, 17)}],
                    "library": []}}
    return {"batch": "batch-0001", "component_ids": [46],
            "components": comps, "bips": [], "bips_source": "ppdb:fake",
            "oracle": {"pure_tol": heb.PURE_TOL, "k_tol": heb.K_TOL,
                       "worst_rel": {}, "status": "passed"}}


def test_payload_datetime_row_serializes_to_iso():
    payload = _fake_payload()
    # The unpatched dumps path must fail on this payload...
    try:
        json.dumps(payload)
    except TypeError:
        pass
    else:
        raise AssertionError("plain json.dumps unexpectedly succeeded")
    # ...and the patched path must produce the ISO strings.
    text = json.dumps(payload, default=heb._json_default)
    row = json.loads(text)["components"]["46"]["maindata"][0]
    assert row["ROW_STAMP"] == "2026-12-17T12:30:05", row["ROW_STAMP"]
    assert row["ROW_DATE"] == "2026-12-17", row["ROW_DATE"]
    assert row["MOLECULAR_WT"] == 28.014, row["MOLECULAR_WT"]


def test_json_default_falls_back_to_str():
    class _Odd:
        def __str__(self): return "odd-value"
    assert heb._json_default(_Odd()) == "odd-value"
    assert heb._json_default(datetime.datetime(2026, 1, 2, 3, 4, 5)) \
        == "2026-01-02T03:04:05"


if __name__ == "__main__":
    fns = [v for k, v in sorted(globals().items()) if k.startswith("test_")]
    for f in fns: f(); print(f"PASS {f.__name__}", flush=True)
    print(f"{len(fns)}/{len(fns)} passed")

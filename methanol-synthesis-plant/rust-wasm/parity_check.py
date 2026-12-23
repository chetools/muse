#!/usr/bin/env python3
"""Python-vs-WASM parity for the full explorer payload.

Compares cmd10 (solve), cmd11 (arbitrary 2D sweep) and cmd12 (balance)
against python/explorer_model.py + python/balance.py across the base
case, all 6 presets, design-spec solves, an 11x11 sweep and an
arbitrary-axis sweep. Every numeric field in the payload is compared;
strings, booleans and structure must match exactly (elapsed_ms aside).
Relative error is |wasm - python| / max(1, |python|), so sub-unit
rounded fields are judged on absolute error at the same 1e-3 scale.
Exits nonzero when max relative error exceeds 1e-3 or any string /
structure mismatch is found. Prints a JSON summary line.
"""
import json
import os
import subprocess
import sys
import tempfile

HERE = os.path.dirname(os.path.abspath(__file__))
PLANT = os.path.dirname(HERE)
sys.path.insert(0, os.path.join(PLANT, "python"))
import balance  # noqa: E402
import explorer_model as em  # noqa: E402

DOF = [d["key"] for d in em.DOF_SPECS]
WASM = os.path.join(HERE, "target", "wasm32-unknown-unknown", "release",
                    "methanol_wasm_kernel.wasm")


def inputs_list(d):
    return [float(d[k]) for k in DOF]


def main():
    wasm = sys.argv[1] if len(sys.argv) > 1 else WASM
    if not os.path.exists(wasm):
        raise SystemExit(f"wasm not found: {wasm} (build it first)")
    solves = []
    reference = {"solves": {}, "sweeps": {}, "balance": {}}
    for preset in em.PRESETS:
        name = preset["id"]
        solves.append({"name": name, "inputs": inputs_list(preset["inputs"]),
                       "mode": "forward", "specs": [None, None, None]})
        reference["solves"][name] = {"ok": True,
                                     "result": em.solve_plant(preset["inputs"])}
    design_cases = [
        ("design_t_atr", {"t_atr_c": 1080.0}, [1080.0, None, None]),
        ("design_sn", {"sn_target": 2.05}, [None, 2.05, None]),
        ("design_purity", {"purity_target": 99.91}, [None, None, 99.91]),
        ("design_all", {"t_atr_c": 1020.0, "sn_target": 2.10,
                        "purity_target": 99.92}, [1020.0, 2.10, 99.92]),
        ("design_clamp", {"t_atr_c": 1350.0, "sn_target": 1.60},
         [1350.0, 1.60, None]),
    ]
    for name, specs, spec_list in design_cases:
        solves.append({"name": name, "inputs": inputs_list(em.BASE_INPUTS),
                       "mode": "design_spec", "specs": spec_list})
        reference["solves"][name] = {
            "ok": True,
            "result": em.solve_plant(em.BASE_INPUTS, mode="design_spec",
                                     specs=specs)}
    sweeps = [
        {"name": "sweep_11x11_t_p", "inputs": inputs_list(em.BASE_INPUTS),
         "ax": DOF.index("t_syn_c"), "ay": DOF.index("p_syn_kpa"),
         "x_min": 220.0, "x_max": 295.0, "nx": 11,
         "y_min": 4800.0, "y_max": 9000.0, "ny": 11,
         "mode": "forward", "specs": [None, None, None]},
        {"name": "sweep_arbitrary_reflux_purge",
         "inputs": inputs_list(em.BASE_INPUTS),
         "ax": DOF.index("reflux_ratio"), "ay": DOF.index("purge_frac"),
         "x_min": 0.90, "x_max": 2.80, "nx": 11,
         "y_min": 0.012, "y_max": 0.120, "ny": 11,
         "mode": "forward", "specs": [None, None, None]},
    ]
    for sw in sweeps:
        reference["sweeps"][sw["name"]] = {"ok": True, "sweep": em.run_sweep_2d(
            em.BASE_INPUTS, DOF[sw["ax"]], sw["x_min"], sw["x_max"], sw["nx"],
            DOF[sw["ay"]], sw["y_min"], sw["y_max"], sw["ny"])}
    balance_cases = [
        {"name": "balance_base",
         "inputs": [90000.0, 16000.0, 350000.0, 2000.0, 7000.0]},
        {"name": "balance_bad", "inputs": [-1.0, 16000.0, 350000.0, 2000.0, 7000.0]},
    ]
    reference["balance"]["balance_base"] = {
        "ok": True, "result": balance.run_model(90000.0, 16000.0, 350000.0, 2000.0, 7000.0)}
    try:
        balance.run_model(-1.0, 16000.0, 350000.0, 2000.0, 7000.0)
        reference["balance"]["balance_bad"] = {"ok": True}
    except ValueError as e:
        reference["balance"]["balance_bad"] = {"ok": False, "error": str(e)}

    cases = {"solves": solves, "sweeps": sweeps, "balance": balance_cases}
    with tempfile.TemporaryDirectory() as td:
        cases_path = os.path.join(td, "cases.json")
        out_path = os.path.join(td, "out.json")
        with open(cases_path, "w", encoding="utf-8") as f:
            json.dump(cases, f)
        subprocess.run(["node", os.path.join(HERE, "parity_harness.mjs"),
                        wasm, cases_path, out_path], check=True)
        with open(out_path, encoding="utf-8") as f:
            got = json.load(f)

    stats = {"numeric_fields": 0, "max_rel_err": 0.0, "max_abs_err": 0.0,
             "worst": "", "string_mismatches": [], "structure_mismatches": []}

    def compare(ref, val, path):
        if isinstance(ref, bool) or isinstance(val, bool):
            if ref is not val:
                stats["string_mismatches"].append(f"{path}: {ref!r} != {val!r}")
            return
        if isinstance(ref, (int, float)) and isinstance(val, (int, float)):
            stats["numeric_fields"] += 1
            abs_err = abs(float(val) - float(ref))
            rel_err = abs_err / max(1.0, abs(float(ref)))
            if rel_err > stats["max_rel_err"]:
                stats["max_rel_err"] = rel_err
                stats["worst"] = f"{path}: python={ref} wasm={val}"
            stats["max_abs_err"] = max(stats["max_abs_err"], abs_err)
            return
        if isinstance(ref, dict) and isinstance(val, dict):
            if set(ref) != set(val):
                stats["structure_mismatches"].append(
                    f"{path}: keys python-only={sorted(set(ref)-set(val))} "
                    f"wasm-only={sorted(set(val)-set(ref))}")
            for k in sorted(set(ref) & set(val)):
                if k == "elapsed_ms":
                    continue
                compare(ref[k], val[k], f"{path}.{k}")
            return
        if isinstance(ref, list) and isinstance(val, list):
            if len(ref) != len(val):
                stats["structure_mismatches"].append(
                    f"{path}: len {len(ref)} != {len(val)}")
            for i, (a, b) in enumerate(zip(ref, val)):
                compare(a, b, f"{path}[{i}]")
            return
        if ref != val:
            stats["string_mismatches"].append(f"{path}: {ref!r} != {val!r}")

    for group in ("solves", "sweeps", "balance"):
        for name, ref in reference[group].items():
            compare(ref, got["results"][group][name], f"{group}.{name}")

    lat = sorted(got["solve_latencies_ms"])
    summary = {
        "wasm_bytes": got["wasm_bytes"],
        "cases": {"solves": len(solves), "sweeps": len(sweeps),
                  "balance": len(balance_cases)},
        "numeric_fields_compared": stats["numeric_fields"],
        "max_rel_err": stats["max_rel_err"],
        "max_abs_err": stats["max_abs_err"],
        "worst_field": stats["worst"],
        "string_mismatches": stats["string_mismatches"][:10],
        "structure_mismatches": stats["structure_mismatches"][:10],
        "solve_latency_ms": {
            "p50": lat[len(lat) // 2],
            "p95": lat[min(len(lat) - 1, int(len(lat) * 0.95))],
        },
    }
    print(json.dumps(summary, indent=1))
    ok = (stats["max_rel_err"] <= 1e-3 and not stats["string_mismatches"]
          and not stats["structure_mismatches"])
    print("PARITY:", "PASS" if ok else "FAIL")
    return 0 if ok else 1


if __name__ == "__main__":
    raise SystemExit(main())

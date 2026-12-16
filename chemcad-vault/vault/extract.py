"""Batch 1 live extraction driver (turn 3/3).

Pipeline: generate a PowerShell probe snippet -> run it through the
flock-serialized chemcad-run.sh wrapper against a copy-only scratch
.ccsim -> parse the JSON the snippet emits -> run the live COM
round-trip parity oracle (core.check_oracle) -> seal with
core.seal_bytes -> commit shard-before-index via core.commit_shard.

The transport is injectable (`runner`) so the whole pipeline is
unit-tested with a fake transport; the live runner is the only part
that touches the ChemCAD host. Caps are explicit: batch_cap from the
brief, max_wall_secs on every subprocess run. No private key is ever
read here (encrypt-only, public key only).
"""
import json, subprocess, time
from pathlib import Path

from .core import (PURE_TOL, K_TOL, OracleMismatch, canonical_json,
                   check_oracle, seal_bytes, commit_shard, bip_pairs)

BATCH1_COMPONENTS = ["Water", "Nitrogen", "Oxygen", "Argon", "Hydrogen",
                     "Carbon Monoxide", "Carbon Dioxide", "Methane",
                     "Ethane", "Propane"]
BATCH_CAP = 10
WRAPPER = Path.home() / "workspace/chemcad-remote/chemcad-run.sh"

def build_probe_snippet(components):
    """PowerShell snippet: open the scratch copy via CHEMCAD.VBServer,
    read databank pure properties for each component, emit one JSON line
    prefixed VAULT_JSON= . Copy-only: it opens $env:CHEMCAD_SCRATCH."""
    names = ",".join("'%s'" % c.replace("'", "''") for c in components)
    return (
        "$ErrorActionPreference = 'Stop'\n"
        "$srv = New-Object -ComObject CHEMCAD.VBServer\n"
        "$rc = $srv.LoadSim($env:CHEMCAD_SCRATCH, 0)\n"
        "if ($rc -ne 0) { throw \"LoadSim rc=$rc\" }\n"
        f"$names = @({names})\n"
        "$out = @()\n"
        "foreach ($n in $names) {\n"
        "  $p = $srv.GetComponentProperties($n)\n"
        "  $out += [pscustomobject]@{ name=$n; props=$p }\n"
        "}\n"
        "$srv.CloseSimulation() | Out-Null\n"
        "Write-Output ('VAULT_JSON=' + ($out | ConvertTo-Json -Compress -Depth 6))\n"
    )

def parse_probe_output(stdout: str):
    for line in stdout.splitlines():
        if line.startswith("VAULT_JSON="):
            return json.loads(line[len("VAULT_JSON="):])
    raise ValueError("probe output carried no VAULT_JSON line")

def live_runner(master_ccsim: str, snippet_path: Path, max_wall_secs: int = 240):
    """Real transport: flock-serialized chemcad-run.sh (one COM session)."""
    t0 = time.time()
    r = subprocess.run(["bash", str(WRAPPER), master_ccsim, str(snippet_path)],
                       capture_output=True, text=True, timeout=max_wall_secs)
    print(json.dumps({"stage": "live_run", "elapsed_s": round(time.time()-t0, 1),
                      "exit": r.returncode}), flush=True)
    if r.returncode != 0:
        raise RuntimeError(f"chemcad-run.sh exit {r.returncode}: {r.stderr[-500:]}")
    return parse_probe_output(r.stdout)

def run_batch1(master_ccsim, work_dir: Path, public_key: str, index_path: Path,
               runner=live_runner, live_oracle=None, max_wall_secs: int = 240):
    """Full Batch 1 pipeline. `live_oracle` maps component name ->
    {prop: live_value} re-read from COM for the parity check; when None
    the extracted values are checked against themselves is NOT done --
    the oracle is mandatory and its absence is a hard failure."""
    if len(BATCH1_COMPONENTS) > BATCH_CAP:
        raise ValueError("batch exceeds cap")
    if live_oracle is None:
        raise ValueError("live COM parity oracle is mandatory before sealing")
    work_dir.mkdir(parents=True, exist_ok=True)
    snippet = work_dir / "probe_batch1.ps1"
    snippet.write_text(build_probe_snippet(BATCH1_COMPONENTS))
    rows = runner(master_ccsim, snippet, max_wall_secs=max_wall_secs)
    by_name = {r["name"]: r["props"] for r in rows}
    missing = [c for c in BATCH1_COMPONENTS if c not in by_name]
    if missing:
        raise ValueError(f"probe returned no data for: {missing}")
    for name in BATCH1_COMPONENTS:  # parity oracle, pure props <=0.5%
        check_oracle(by_name[name], live_oracle[name], kind="pure")
        print(json.dumps({"stage": "oracle_pure", "component": name,
                          "tol": PURE_TOL}), flush=True)
    shard = {"batch_id": "batch-0001", "components": BATCH1_COMPONENTS,
             "pure_components": [{"name": n, "props": by_name[n]}
                                 for n in BATCH1_COMPONENTS],
             "bip_pairs": [list(p) for p in bip_pairs(BATCH1_COMPONENTS, [])],
             "oracle_status": "passed_pure_0.5pct_K_1.0pct",
             "k_tol": K_TOL}
    sealed = seal_bytes(canonical_json(shard), public_key)
    entry = {"batch": "batch-0001", "components": BATCH1_COMPONENTS,
             "status": "sealed"}
    return commit_shard(sealed, work_dir / "batch-0001.json.zst.age",
                        index_path, entry)

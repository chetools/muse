---
name: chemcad-process-simulation
description: ChemCAD NXT COM automation, Cloudflare Tunnel fallback, ChemCAD-Property-Vault encrypted archive, sparse BIP accumulation, and chemcad-python_rust parity rules. Use for ChemCAD parity checks, vault queries/extractions, PFD WASM retrofits, or chemcad-python_rust upgrades.
---
# ChemCAD Process Simulation & Property Vault

Workflow and parity rules for ChemCAD NXT automation on `nvidia4060`, `ChemCAD-Property-Vault`, and `chemcad-python_rust`.

## Reference Files (MUST Load Before Executing Matching Workflow)

- **MUST read `references/property-vault.md` before querying, extracting, or decrypting `ChemCAD-Property-Vault` shards:** Drive layout, `<= 10`-component batch accumulation, 3-state BIP flags, round-trip oracle checks, and ephemeral decryption key hygiene.

## Hard Invariants

1. **ChemCAD is reference truth:** When `chemcad-python_rust` or a PFD page disagrees with converged ChemCAD output, update the solver, properties, or page to match ChemCAD.
2. **Public-artifact hygiene:** `ChemCAD-Property-Vault` is strictly for personal/academic offline use (never redistribute or commit to git). Public PFD pages and `.wasm` binaries may embed only anonymized numeric coefficients for that flowsheet, gated by a **0** vendor-name scan in source and decoded `.wasm`.

## ChemCAD NXT Automation Rules

1. **Serialize via `flock` + Cloudflare Tunnel fallback:**
   - Run all ChemCAD jobs under `flock` on copy-only scratch files in `C:\ChemCAD-scratch` (never mutate master `.ccsim`).
   - If `~/workspace/chemcad-remote/chemcad-run.sh` fails with SSH exit 255 (Tailscale/socat `100.126.222.83` via `hatch-egress-proxy:3130` down), fall back to the Named Cloudflare Tunnel (`carlo@ssh.stemunleashed.org` via `~/.local/bin/cloudflared access ssh` and `/home/hatch/.ssh/id_ed25519`), preserving `flock`.
2. **Interactive Session 1 + `LoadSim(scratch_path, 0)`:**
   - Run COM in interactive desktop Session 1 (e.g., Windows scheduled task `/IT`); non-interactive sessions return `rc=100`. If a pre-installed host stub (`ChemCAD-Session1-Runner`) fails, invoke `miniconda3` Python directly via an ad-hoc Session-1 `/IT` scheduled task.
   - Always pass integer `0` as the second arg (`LoadSim(scratch_path, 0)`); `$null`/`None` returns `rc=401` even in Session 1. Release all COM refs before deleting scratch files.
3. **Verified `chemcad.tlb` COM interfaces & `ICompPPData` in-only trap:**
   - `ICHEMCADVBServer` (53 methods) has **no** direct databank/component-list methods (`AttributeError` if probed); inspect `chemcad.tlb` via `pythoncom.LoadTypeLib` (zero-launch) before probing new interfaces.
   - **NEVER extract pure-component correlations or BIPs via `ICompPPData.GetData` or `GetBIP`:** Early-bound `makepy` on `chemcad.tlb` proved both methods declare their `vals` array as **in-only `VT_VARIANT`**, so Python COM cannot read arrays back out. Use `ICompPPData` only for scalar queries (`GetNoComponents`) or writes, `IStreamInfo` for pos-to-ID/name mapping, and `IKValues`/`IFlash` for live K-value/flash parity checks.
4. **1-shot `.ccsim` hydration, `ACE OLEDB 12.0` extraction & convergence verification:**
   - **Hydration:** Mutate a copy-only donor `.ccsim` file—inject Component IDs into `<sim_stem>.xml` (never the first XML, `economics.xml`), **omit `.ppdb`** from the ZIP, and run **one** Session-1 COM pass (`LoadSim(scratch_path, 0)` + `SaveSimulation()`) to auto-hydrate properties and regenerate `.ppdb`.
   - **Property & BIP extraction:** Read the regenerated `.ppdb` (Microsoft Jet/Access DB) directly on `nvidia4060` using the **`ACE OLEDB 12.0`** driver (via `host_extract_batch.py` and the verified `ppdb_schema.json` layout), then validate against live `IKValues`/`IFlash` COM parity checks before encrypting.
   - `GetUnitOpPar(parVal, parID, uid)` reverses argument order vs. `PutUnitOpPar(uid, parID, parVal)`.
   - Never trust `RunJob() == True` alone: require `SSRunAllUnits() == 0`, component mass closure `<= 1e-3 lbmol/h`, and fresh `LoadSim(scratch_path, 0)` reload + re-convergence.

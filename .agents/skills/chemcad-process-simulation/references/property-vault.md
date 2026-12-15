# ChemCAD Encrypted Property Vault (`age` Shards)

## 1. Drive Layout (`ChemCAD-Property-Vault/`)

- `vault-public-key.json`: Encrypt-only `age1...` public key (safe for Muse VM and Drive).
- `coverage-index.json`: Compact (`<5 KB`) plaintext non-sensitive index mapping `CAS -> [formula, shard, model_flags]` (zero numeric property values, no embedded queue).
- `priority-queue.json`: Separate ranked extraction queue (`<= 10` components/batch).
- `shards/batch-NNNN.json.zst.age`: Append-only compressed, public-key-encrypted shards containing pure-component correlations (each tagged with `eq_id`, `units`, and `[T_min_K, T_max_K]`) and sparse BIPs.

## 2. Autonomous Background Accumulation (`<= 10` Components / Batch)

- Run opportunistically via zero-token `runner` (`chemcad_vault_next_batch`) when ChemCAD and Muse VM are idle (below Best Take priority), capped at **<= 10 components per batch** spread over time.
- **1-shot extraction path:** Hydrate all batch components into a copy-only `.ccsim` in one Session-1 COM pass (`LoadSim(scratch_path, 0)` + `SaveSimulation()`), then parse the regenerated `.ppdb` directly on `nvidia4060` with `ACE OLEDB 12.0` (`host_extract_batch.py`)—never probe `ICompPPData.GetData`/`GetBIP` (in-only `VT_VARIANT`).
- Store BIPs sparsely across SRK, PR, NRTL, UNIQUAC, Wilson, and Henry's Law with an explicit **3-state flag** (`measured_nonzero`, `explicit_zero`, `missing_not_in_db`) so solvers never silently assume an unmeasured pair is ideal.
- Read `coverage-index.json` before each batch and also extract **cross-batch sparse BIP deltas** between the new components and all previously indexed components.
- Run an automated **round-trip oracle check** (`Psat`, `rho_L`, `Cp_ig`, `H_vap`, and sample binary `K`-values via `IKValues`/`IFlash` vs. `chemcad-python_rust`) before encrypting and uploading any shard—verifying equation IDs (DIPPR 101/102/105/106/107) and NRTL/EOS BIP unit conventions (`K` vs. `cal/mol`).

## 3. Per-Project Extraction & Key Hygiene

- Check `coverage-index.json` for required project components and binary pairs. If any are missing and ChemCAD is online, automatically queue a targeted `<= 10`-component extraction shard first.
- Decrypt only the required project shards inside Gemini's ephemeral sandbox using the user-authorized decryption key (filed under the user's dedicated Gmail label, marked read and archived out of Inbox), extract only the anonymized numeric coefficients for the current project, discard the key at turn end, and pass only that anonymized subset to Muse.
- Never store the private key in memory, Drive, git, or Muse VM.

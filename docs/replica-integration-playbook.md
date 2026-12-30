# Methanol Synthesis Replica Integration Playbook (Tasks #1–#5)

Last updated: 2026-12-30 | Repo: `chetools/muse` | Canonical Google Doc SSoT: `Methanol Synthesis Simulator State` (`1FD3SYy1QdJTpjdApB_omnmjytTNbB29MHsbiKR1uZ9s`)

This playbook is committed to `chetools/muse` so every Gemini session and Muse (Runner / Wonder) session shares the exact remaining roadmap, confirmed dead ends, host constraints, and Standing Replica Principle rules without re-discovering past failures.

## Baseline (Verified 2026-12-30)

- Production UI (W15): `main @ 486d981a`, deploy `1aff9034` (`methanol-synthesis-plant-chetools.pages.dev/workbench/`). Does NOT yet contain rigorous or replica kernels.
- Standalone drop-in crate: `replica_thermo_dropin/` on `feat/replica-thermo-dropin @ 2562edc3` (4 equation-form modules: `dippr_late`, `nrtl_gamma_phi`, `gibbs_thermo_bridge`, `column_stage_p`; 22/22 blind tests, clippy 0 warnings, `wasm32-unknown-unknown` PASS, 0 vendor hits; caller-injected parameters only).
- Unpushed `nvidia4060` worktrees: `~/worktrees/replica-wave1-loader` (`f1c9efd`, `params.rs` fail-closed loader) and `~/worktrees/replica-wave3d-gibbs` (`42bbccf`, RAND element-potential `gibbs.rs`, dummy-thermo tests only).
- Standing Replica Principle (2026-12-30): Same model form, same vault parameters, same inputs on both sides. Zero fitting, calibration, interpolation, or surrogates. All prior fitted/calibrated parity passes are invalidated. Plaintext parameters live ONLY in host scratch outside git (`C:\ChemCAD-scratch\<job_id>\...`), wiped + verified wiped after use; git/chat/logs carry SHA-256 hashes only.

## Task #1 — Wave 1 Databank Parameter Extraction & Vault Loading (NEXT UP)

- **Current state:** Pure-component extraction via Session-1 `.ccsim` hydration + `Microsoft.ACE.OLEDB.12.0` is proven on `nvidia4060` (`host_extract_batch.py @ 185477f`, `ppdb_schema.json @ 625f06c`). Vault `batch-0001.json.zst.age` holds 7/8 methanol species (`H2, CH4, N2, O2, CO, CO2, H2O`) with **`bips: 0`**. `CH3OH` (CAS `67-56-1`) is `PENDING` in Batch 3; all 28 binary pairs (`NRTL`, `SRK` A/B/C, `Henry`) are unextracted; `params.rs` (`f1c9efd`) fails closed on correlation objects.
- **Confirmed dead ends (DO NOT RETRY):**
  - Master system `.ppdb` direct open (`7.1.0`/`8.2.1 System Components Database.PPDB`) -> `'Not a valid password.'` (`5003031`).
  - Sim `.ppdb` `BIPS` table -> `0` rows across all hydrated sims and 26 shipped examples.
  - COM `ICompPPData.GetData` / `GetBIP` readback -> in-only `VT_VARIANT` in `chemcad.tlb`.
  - Neutral File `BIP SRK` round-trip -> 1-param limit (`Bij` only; drops T-dependent `A, B, C`).
  - `lg-laptop` for `.ppdb`/`CCDB.mdb` reads -> lacks `Microsoft.ACE.OLEDB.12.0`.
- **Host/runtime rules:** Run on `nvidia4060` using `miniconda3` Python (`win32com` + `Microsoft.ACE.OLEDB.12.0`, never system Python 3.14 or Jet 4.0). Prepend `~/.local/bin` to `PATH` for `age`/`zstd`; prepend `~/.cargo/bin` for `cargo`. Split into two short jobs (never pack schema probe + COM + seal + upload into one 600s turn):
  - **#1a (Offline, zero-COM):** Clear stale claim `muse_methanol_replica_parity_20261230_r1`, check C: free space (`7.12 GB` free as of 2026-12-30 07:56 EST), run `ACE OLEDB 12.0` `OpenSchema` on `CCDB.mdb` and `Databases\ppdb.mdb` (names + counts only), and audit `BIPNAMES.SF` + `$SRK.UF` structure/presence (zero raw numeric values).
  - **#1b (Session-1 COM + seal + `params.rs`):** Run `host_extract_batch.py` (`185477f`, not stale `extract.py`) to extract `CH3OH` (Batch 3) + verified 3-state BIPs (`measured_nonzero`, `explicit_zero`, `missing_not_in_db`) validated by live `IKValues`/`IFlash` oracle (`<=0.5%` pure, `<=1.0%` binary K), seal + upload shard before updating `coverage-index.json`, wipe host scratch, and wire correlation loading into `params.rs`.

## Task #2 — Wave 2 Thermo Parity Freeze (Hard Gate Before Unit Ops)

- **Challenges:** Incompatible reference states across existing Rust (`1 bar` vs `1 atm` shifts Gibbs `Delta_G0` by `32.63 J/mol` and methanol `K_p` by `~2.6%`); `MNL031B` uses IG polynomial `Cp` default (not DIPPR) and `NRTL (5 PAR)` with `R` already divided out (`K`) and `No Correction` vapor fugacity default; Henry auto-switches for `T > T_c` only when populated (`psia/mol frac`, `degR`); `GIBS` heat duty uses gas-phase `25 C, 1 atm` path.
- **Instructions:** Freeze `dippr_late`, `nrtl_gamma_phi`, and `gibbs_thermo_bridge` against live `IKValues`/`IFlash`, LATE pure/mixture enthalpies, and Gibbs `mu_i/(RT)` across nominal, perturbed, and held-out points before touching any unit op. Enforce `298.15 K, 1 atm`, 3-state BIPs, and the mandatory pre-comparison COM input-readback gate. STOP on any divergence beyond solver tolerance (never fit).

## Task #3 — Swap Proxies in `eo_sim` / `eo_core` / `plant.rs` / `explorer.rs` (+ R-403 KREA)

- **Challenges:** `main`/`workbench` lack `eo_core/src/units/`. Prior fitted passes are invalidated. **T-402:** mean-P `157.5 kPa` fails non-isobaric donor (`1.2–6.2 bar`), `initial_flag=0` reloads stale SCDS profiles, SCDS ignores `PutBIP`, `n_feed` is 1-based vs `T402_FEED_STAGE` 0-based, continuous stage relaxation has rank-1 singular Jacobian. **R-403:** Excel VB&F user-rate hits `ODE 4813` (`0.35 m` stiff front), `.403` surgery and rev-KREA quench failed (`214 K` err), and `plant.rs` discards `t_peak_k`/`z_peak_m`/`t_profile_k`. **HX:** `CC-THERM` Rating mode consumes outlets (false balance).
- **Instructions:** Consolidate `feat/methanol-gate2-salvage` (`a0fe0574`) + `feat/replica-thermo-dropin` (`2562edc3`) + `gibbs.rs` (`42bbccf`) + `params.rs` (`f1c9efd`). Swap families in order: flash/aux -> HX (verify `CC-THERM` `Simulation` mode) -> `T-402`/`T-401` (`column_stage_p`, cold SCDS init, 3-way hash-diff BIP probe) -> `R-401`/`R-402` (`gibbs_thermo_bridge` -> `gibbs.rs`) -> `R-403` (damped outer fixed-point shooting `alpha=0.2, dz=0.02 m` in `KREA` Mode 4, or `usradd.dll`; export `t_peak_k`/`z_peak_m`/`q_cool_j_s`).

## Task #4 — Off-Grid & Intermediate-State `replica_pass` Gate

- **Tolerances:** Species `<0.5%`, T `<0.5 K`, duty `<1.0%`, vf `<0.1%`, closure `<=1e-2 kmol/h` (Rust) / `<=1e-3 lbmol/h` (COM), `0` vendor hits in `eo_sim/` and `.wasm`.
- **Instructions:** Enforce pre-comparison input readback on every run (feed, full per-stage P profile, active model/BIP hash, specs). Test nominal + perturbed + held-out points AND intermediate states (`K`, `gamma`, `ln_phi`, enthalpies, stage profiles). Require fresh blind verifier (separate from builder, max 2 rounds) grepping for fitted params, lookup tables, and vendor names. Strict verdicts: `replica_pass` / `model_difference_labelled` / `blocked_impossible_proven`.

## Task #5 — WASM Rebuild, Sweep Grids, Playwright Gates & Deploy

- **Challenges:** Gate 2 `r5` WASM hit `p50 = 189.95 ms` (~3x over `55–65 ms` target). Old sweep grids (`46` entries / `5,566` pts) cannot be reused and prior grids had `NaN%`/sign bugs (`S4-03`, `S5-04`). `cloudflare_pages_muse` and `cloudflare_pages_generic` (`wrangler` missing) are broken on `nvidia4060`.
- **Instructions:** Do NOT merge to `main` or deploy without Carlos's separate explicit Wave 6 publication ruling on anonymized coefficients. Rebuild `eo_core.wasm`, profile `p50` vs `55–65 ms`, scan decoded `.wasm` for `0` vendor hits, regenerate `11x11` sweep grids, pass all `.mjs` Playwright gates in `eo_sim/workbench/scripts/` (`W9`, `W12`, `W13`, `W14` 20/20 sharded, `W15`), and deploy only via WSL `npx wrangler` + XDG OAuth or `pages_deploy.py` (`pages_dir: eo_sim` on `methanol-synthesis-plant-chetools`).

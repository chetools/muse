# methanol-rust-wasm-mesh — Turn 1 checkpoint (2026-12-12 18:23:28 EST)

Status: CHECKPOINT (soft budget). Verified scaffold only; the full
kernel is NOT implemented. Nothing pushed, nothing deployed.

## Done and verified this turn
- Worktree/branch feat/methanol-rust-wasm-mesh off main 1f107d5.
- Toolchain verified: rustc/cargo 1.100.1, wasm32-unknown-unknown
  target installed, CARGO_BUILD_JOBS=2, TMPDIR on /home.
- rust-wasm/ crate scaffold: zero dependencies; release profile per
  brief (opt-level 'z', lto=true, panic='abort', strip=true).
- Zero-allocation gamma_nrtl ported on fixed-size [f64; 8] arrays
  (math from in-repo chemcad-python_rust/rust/src/activity.rs,
  which contains 0 vendor-name hits; scaffold source also 0 hits).
- Arena constants MAX_STAGES=100, MAX_COMP=8, MAX_BLOCK=10 and the
  two-tier C-ABI surface (wasm_in_buf_ptr/cap, wasm_out_buf_ptr/len,
  wasm_dispatch cmd 1..7); unimplemented commands return -1, never
  fabricated results. Only cmd 7 (reset_cache) implemented.
- cargo test: 2 passed, 0 failed. Release wasm build succeeds
  (scaffold .wasm 189 bytes).

## Pitfall flagged for turn 2
- strip=true + cdylib produced a 189-byte .wasm: exported C-ABI
  symbols may be stripped/optimised out. First turn-2 check must
  inspect the .wasm export section and fix the profile/export
  retention before building solvers on this scaffold.

## Remaining (turns 2-4)
1. SRK CubicEOS port (eos.rs) on fixed-size arrays, vendor-free.
2. Block-tridiagonal Naphtali-Sandholm MESH solver (m=C+2, Block
   Thomas LU), Tier 1/2/3 continuation strategy per brief.
3. T-402 binary NRTL total condenser with enthalpy balance;
   T-401 8-comp partial condenser (T_cond=45C, P_top=250 kPa);
   remove 0.22*Q_reb_t402 shortcut.
4. Sections A/B (Wegstein, R-403, SRK V-402 flash), balance.run_model,
   CSV/Excel exports; full sweeps in-WASM (cmd 3/4).
5. UI: N_DOF 8->11 (n_stages_t401, reflux_t401, n_stages_t402),
   0-value parse fix, integer-axis dedup, solver_status badge,
   exp-col-profiles drawer, KPI strip unchanged at 6 cards.
6. 1,000-jump adversarial stress test + perf gates (p99 < 5 ms,
   225-pt sweep < 500 ms, constant memory).
7. ChemCAD NXT edge-case verification on nvidia4060 via
   chemcad-run.sh (T-402 base+corners, Grade AA cliff; T-401
   N=15/R=0.50, N=4/R=0.10, N=30/R=3.00); parity table in evidence.json.
   NOTE: suites.yaml has no registered suite for repo_id muse
   (runner tier) — agent-tier verification is manual this task.
8. build_page.py single-file HTML (base64 wasm, no Pyodide CDN),
   verify_page.py 100%, evidence.json with 40-hex head_sha.

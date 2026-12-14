# methanol-rust-wasm-mesh — Turn 3 checkpoint (2026-12-12 19:40:02 EST)

Status: CHECKPOINT (soft budget). Objective item 1 landed and verified; full plant NOT done. Nothing pushed to main, no deploy.

## Verified this turn
- Item 1 DONE: eos.rs (SRK) and mesh.rs (Block Thomas LU) wired into wasm_dispatch as new commands, with a documented little-endian f64 protocol over IN_BUF/OUT_BUF:
  - cmd 8 = SRK Z-factor: input [n, Tc[0..n], Pc[0..n], omega[0..n], x[0..n], T_K, P_Pa, vapour_flag]; output [Z], OUT_LEN=8; invalid input or non-finite Z returns -3.
  - cmd 9 = Block Thomas solve: input [n, m, A, B, C, D] flattened as in mesh::block_thomas; output X (n*m), OUT_LEN=n*m*8; returns the solver code (-2 singular, -3 invalid).
  - Commands 1..6 still return -1 (NOT_IMPLEMENTED) honestly; cmd 7 reset unchanged.
- cargo test: 6 passed, 0 failed (turn 2: 4 passed). New tests: dispatch_srk_wired (Z in 0.9..1.1, truncated input -3) and dispatch_block_thomas_wired (2-stage scalar system solved to x=[1,1] within 1e-9, truncated input -3).
- WASM build: cargo build --release --target wasm32-unknown-unknown with the Cargo.toml profile (opt-level='z', lto=true, panic='abort', strip=true), CARGO_BUILD_JOBS=2, TMPDIR on /home: succeeded; methanol_wasm_kernel.wasm = 27250 bytes (eos/mesh now retained by dispatch, not dead-code eliminated).
- Node.js smoke on the built .wasm: cmd8 rc=0 len=8 Z=0.9983149183305802 (methane-like pure, 300 K, 1 atm, vapour); cmd9 rc=0 len=16 x=[1,1]; cmd1 rc=-1; cmd7 rc=0; memory=1703936 bytes. Note: a DataView held across a dispatch can detach if memory grows — JS callers must re-create the view per access (observed and worked around in the smoke script).
- Vendor-name scan of rust-wasm/src + Cargo.toml: 0 hits.

## Remaining (turns 4-6)
1. Full rigorous MESH residuals + Tier-1/2/3 continuation for T-402 (binary NRTL total condenser, N in [6,100], R in [0.30,5.00], N_f=clamp(round(0.67*N),2,N-1)) and T-401 (8-comp partial condenser, T_cond=45 C at P_top=250 kPa, N in [4,40], R in [0.05,5.00], N_f=clamp(round(0.40*N),2,N-1)) as cmds 1..2.
2. Sections A+B (Wegstein + R-403 + SRK V-402 flash), legacy balance.run_model, 1D/2D sweeps (deduplicated integer axes, 15x15 225-pt in 1 FFI call), CSV/Excel XML exports (cmds 3..6).
3. Full-plant 1,000-jump adversarial stress test (brief gates: residual, closure, p99, 225-pt sweep timing) + constant-memory check. NOT run this turn — the turn-2 kernel stress does not substitute.
4. UI/build_page.py integration (N_DOF 8->11, #exp-col-profiles, Pyodide removal); ChemCAD NXT edge-case verification on nvidia4060.
5. evidence.json + test.log upload to payload folder 1M3xEBE1w9ARo3p-ilvtsj3E46bdDMa-6: NOT done this turn; evidence committed beside this file in rust-wasm/evidence-turn3.json.

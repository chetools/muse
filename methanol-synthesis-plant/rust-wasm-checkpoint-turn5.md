# methanol-rust-wasm-mesh — Turn 5 checkpoint (2026-12-12 21:08:00 EST)

Status: CHECKPOINT (worker time budget, soft-checkpoint rule). Partial MESH implementation landed on feat/methanol-rust-wasm-mesh; the 1e-8 gate is NOT met across the (N,R) grids. Nothing pushed to main, no deploy.

## Landed this turn
- New src/column.rs (~370 lines): generic MESH solver — component M tridiagonals via mesh::block_thomas (m=1), S bubble-point, H envelope flow update with Cp/dHvap enthalpies, NRTL pair via gamma_nrtl (binary MeOH/H2O parameters of the in-repo model).
- T-402 wired as wasm_dispatch cmd 1 (binary, total condenser, 500 kPa, N in [6,100], R in [0.30,5.00], N_f=clamp(round(0.67*N),2,N-1)); T-401 wired as cmd 2 (8 species, partial condenser T_cond=45 C, 250 kPa, N in [4,40], R in [0.05,5.00], N_f=clamp(round(0.40*N),2,N-1)). Invalid ranges return -3; non-converged returns -4.
- Tier-1/2/3 continuation in solve_with_continuation: Tier 1 feed-aligned anchor resampling; Tier 2 damped Wang-Henke sweep (damp 0.7); Tier 3 PTC/LM-shifted restart (damp 0.4, ptc 1.5) + discrete N-continuation (solve N/2, resample up).
- Bug found and fixed during probing: condenser heat-removal sign in the H envelope (E_top now subtracts q_cond); T-402 canonical residual improved 6.8e-1 -> 6.5e-5.
- mesh::block_thomas uses a static arena: cargo tests must run --test-threads=1 (parallel test threads race the arena; WASM target is single-threaded).

## Verified this turn
- cargo test -- --test-threads=1: 9 passed, 0 failed (6 pre-existing + t402_n100_r030_converges [resid 7.7e-11 < 1e-8], t402_canonical_near_converged_checkpoint, t401_probe_reports_residual).
- T-402 probe (single-threaded): N=100,R=0.30 resid 7.7e-11 converged; canonical N=60,R=1.45 resid ~6.5e-5; other grid points 1e-5..1.6e-3 — NOT yet < 1e-8.
- T-401 probe: residuals 2.4e-1 .. 9.6e1 — NOT converged at any probed point.
- Vendor-name hits in rust-wasm src: 0.

## Remaining (for re-dispatch, turn 6)
1. T-402: eliminate the residual plateau (~1e-5..1e-3) — likely flow/enthalpy fixed-point stagnation; add a true Naphtali-Sandholm Newton polish on the reduced (x,T) system using block_thomas with m=C+2, or Anderson acceleration of the Wang-Henke sweep.
2. T-401: debug the partial-condenser stage (S residual at fixed T_cond=45 C and light-component M residuals dominate); verify Henry-K values and DME Antoine against the design basis.
3. Boundary-grid unit tests at 1e-8 for both columns, wasm32-unknown-unknown release build (CARGO_BUILD_JOBS=2, TMPDIR on /home), evidence.json + test.log upload to payload folder 1uKFjkslkd_n8in0r8pl6Sw_jTu_qQ36M — none of these done this turn.

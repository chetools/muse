# Turn 15 checkpoint — Dual AD Jacobian in newton_polish (2026-12-12 23:38 EST)

Landed: Dual-generic stage residual (resid_stage_dual, kvals_dual,
nrtl_pair_gamma_dual, psat_dual, h_liq_dual/h_vap_dual) in column.rs;
newton_polish now assembles its Jacobian by seeding each unknown on the
3-stage stencil (stages s-1, s, s+1) — exact derivatives, O(N*m) stage
evaluations, FD loop removed. dual.rs gained Sub<f64>/Div<f64>.

Verified: AD Jacobian entrywise vs central FD at the T-402 N=30 anchor:
worst error 5.9e-10; J*w action vs FD: 7.2e-9 (new test
ad_jacobian_matches_fd passes, dual test passes).

BLOCKER: with the exact Jacobian, newton_polish makes no progress from
the anchor (resid stays 5.382e-1) while the FD Jacobian converged
(8.2e-14). Full suite: 10 passed / 10 failed (all convergence tests).
Leading suspect: the exact Jacobian has a singular or near-singular
direction that FD noise regularised; Gaussian elimination pivot
threshold 1e-13 may also trip. Next turn: print pivot sequence /
null direction, consider LM diagonal shift in the polish solve.

Not done: wasm32 rebuild, Node cmd3 probe, bench_node.mjs, evidence
upload to payload folder 1BWa_rJpmYNE1y9kM66RnbFSsGhFfYtGe.

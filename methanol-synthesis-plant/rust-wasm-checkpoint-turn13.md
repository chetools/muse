# methanol-rust-wasm-mesh turn 13 checkpoint

Base abfa13e6d6f9fc1251cdb9c4abe2c8d371f76d52. Brief recovered from Drive dispatch file methanol-rust-wasm-mesh__t13.dispatch.json (slug/turn match; brief_yaml null, Doc has no Active Task Brief for this slug - anomaly, same as turns 10-12).

## Reproduced (Node, existing wasm32 release build, 70011 bytes)
- cmd 2 (T-401 canonical, N=12 R=2.0): rc 0, resid 8.5e-14, 320 ms.
- cmd 1 (T-402 canonical): rc 0, resid 7.5e-15.
- cmd 3 (full plant, base inputs): rc -4, resid_t401 = 22.1626, resid_t402 = 1.0e-14, 819-904 ms. Fresh instance: same failure, so NOT state carryover between dispatches.
- cmd 3 output n_crude matches native/Python (MeOH 1806.92 kmol/h): plant Sections A/B are identical in wasm32; divergence is inside the T-401 column solve on the plant crude feed only (canonical feed converges in wasm32).

## Suspects eliminated this turn
- No #[cfg(target_arch="wasm32")] math anywhere in src/; no Instant/thread/HashMap use.
- opt-level experiment: rebuilding with opt-level 3 (Cargo.toml, this commit) gives bit-identical resid_t401 = 22.1626199329684 and 92693-byte .wasm, latency 662 ms vs 904 ms. So not an opt-level 'z' codegen/precision defect; the opt-level 3 change is kept for latency only.

## Remaining
1. Diagnose the in-solver divergence on the plant feed in wasm32 (next suspects: FD-Jacobian step behaviour in newton_polish for the 8-component feed, static ARENA reuse across nested block_thomas calls, wasm32 stack limits in recursive solve_state continuation).
2. After cmd3 base converges (rc 0, both resids < 1e-8): run bench_node.mjs (1000-jump cmd3 stress + cmd6 15x15 sweep), record p50/p95/p99, sweep ms, stress pass/1000, memory-page constancy, .wasm size.
3. Upload final evidence.json + test.log to payload folder 12cRj56eMy9DcMJK9CItrgjhwr3ujvwl2.

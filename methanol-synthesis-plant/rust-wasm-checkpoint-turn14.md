# methanol-rust-wasm-mesh turn 14 checkpoint

Base 3e718a0466764f20ade28f572784744b98b83b82. Brief recovered from Drive dispatch file methanol-rust-wasm-mesh__t14.dispatch.json (slug/turn match; brief_yaml null, Doc has no Active Task Brief for this slug - anomaly, same as turns 10-13).

## Root-cause investigation (brief item 1)
- (a) Input/default mismatch ELIMINATED: lib.rs dispatch_plant with in_len 0 uses PlantInputs::base(), identical to the native test plant_base_columns_converge, which passes natively (resid_t401 3.7e-13). cmd3 in wasm32 returns rc -4, resid_t401 = 22.1626.
- (b) Arena aliasing NOT SUPPORTED: mesh::block_thomas (static ARENA) is called only from wang_henke component sweeps, sequentially, never nested and never inside newton_polish (which builds its own dense Vec matrix). IN_BUF/OUT_BUF are touched only at the dispatch boundary, before/after the solve.
- Remaining suspects, in order: (d) FD-Jacobian noise in newton_polish - absolute steps h=1e-7 (x) and 1e-5 (T, L, V) at plant scale F ~ 1.9e3 kmol/h make the L/V steps ~5e-9 relative, so last-ulp differences between wasm32 libm powf/exp and native glibc can flip step-halving / pivot decisions in the dense Newton solve; (c) recursion depth in solve_state continuation chains on wasm32's smaller stack.

## Landed (brief item 2, foundation)
- src/dual.rs: zero-dependency forward-mode AD type Dual { val, der } with exact +, -, *, /, unary -, exp, ln, powi, powf, sqrt, abs, and f64 scalar ops; registered as pub mod dual in src/lib.rs. Unit test dual_arithmetic_exact passes (cargo test --release dual_ -- --test-threads=1: 1 passed, 0 failed).

## Remaining
1. Make resid_vec / kvals / bubble_t generic over Dual (or add a Dual residual path) and assemble the newton_polish Jacobian from the 3-stage stencil (j-1, j, j+1) with seeded Dual evaluations, replacing the FD loop; keep the dense solve and step-halving unchanged.
2. Rebuild wasm32 --release, Node cmd3 base probe (target rc 0, resid_t401 < 1e-8), then bench_node.mjs 1,000-jump stress + 15x15 sweep if single-solve latency < 30 ms.
3. Full cargo test --release -- --test-threads=1, vendor-name scan of src/ and .wasm, upload evidence.json + test.log to payload folder 1hi7k8MjZdwl0p7j2fZZF1HuEibinb7KY.

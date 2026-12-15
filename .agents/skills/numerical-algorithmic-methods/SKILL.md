---
name: numerical-algorithmic-methods
description: Verified numerical solver, Dual-AD Jacobian, continuation, and Rust-WASM (wasm32) engineering and bug-ledger rules for iterative scientific code.
---
# Numerical and Algorithmic Methods

Durable playbook of verified numerical, algorithmic, and Rust-WASM engineering rules. Apply before coding and update via the Skill Learnings Ledger whenever a new root cause is verified (T0/T1).

## Core Solver Robustness Rules

1. **Explicit termination & convergence guards:** Never write unbounded `while` loops. Enforce hard `max_iter` / `max_nfev` caps, an internal `max_wall_secs` budget, and early stagnation/divergence/NaN detection returning a structured status (`converged`, `stagnated`, `diverged`, `max_nfev`, `wall_budget`, `nfev`, `elapsed_s`, best state/residual).
2. **Flushed structured progress lines:** Emit a compact one-line progress update (`flush=True`) every N iterations or 15–30 s with iteration count, elapsed time, key residuals, and trend.
3. **Hard ceilings + soft checkpoints:** Pair a hard wall-clock ceiling with a soft checkpoint (~75% of ceiling) saving verified progress cleanly; never emit blind keep-alives detached from progress.
4. **No-panic Rust core contract:** Deny `.unwrap()`, `.expect()`, and unchecked slice indexing via Clippy (`#![deny(clippy::unwrap_used, clippy::expect_used, clippy::indexing_slicing)]`). Return `Result<SolveReport, SolverError>` with full telemetry and fuzz extreme `(T, P, z)` corners with `proptest`.

## Differentiation, Linear Algebra, and Continuation

1. **Prefer exact forward-mode Dual-number AD over FD Jacobians:** FD perturbation noise can mask a structural zero pivot on x86_64 while failing on `wasm32`. Gate AD routines with an `ad_jacobian_matches_fd` unit test.
2. **Cache stage-local physics evaluations during Jacobian assembly:** Compute each stage's values and exact Dual partials once per Newton iteration, then assemble sparse/block-tridiagonal blocks with zero redundant physics calls for linear flow columns or neighbors.
3. **Exploit sparsity & banded structure:** Use analytic variable elimination and band-limited or block-tridiagonal solves with far-pivot fallback; use a zero-allocation static workspace arena on `wasm32`.
4. **Unclipped damped Newton + diagonal PTC/LM + subdivided continuation:** Pair unclipped-trace damped Newton with sign-aligned diagonal PTC or Marquardt-scaled adaptive LM plus discrete `R`/`N`-continuation (avoid normal-equation `J^T J` and heavy homotopy). When high-`R` or sharp-split continuation stalls on a steep plateau (e.g., plant-feed distillation at high `N` and `R`), recursively subdivide the stalled continuation step rather than aborting or over-damping Newton (T0 verified: `38a46eb` / `7ca5a0f`, 1000/1000 `wasm32` stress jumps `< 1e-8`). Normalize multi-unit residuals by characteristic scales.
5. **Guard cryogenic/supercritical EOS roots:** Enforce physical low-T floors (e.g., `T_lo = 60 K` for cryogenic ASU) and explicit single-root phase classification.

## Cross-Target Verification & Bug Ledger

1. **Gate every Rust-WASM solver on live Node.js `wasm32` execution:** Verify median/p95 latency benchmarks and multi-hundred-jump random DOF stress tests (iteration caps often need more headroom on `wasm32` than x86_64).
2. **Record runtime bugs in `chemcad-python_rust/SOLVER-BUGS.md`** (reproducer JSON, root cause, regression test, commit SHA) and expose an unobtrusive "Copy bug reproducer" button on browser WASM pages only on error/non-convergence.

# chemcad-python_rust — Verified Solver Bugs & Engineering Ledger

Seeded for Wave CR-1 (No-Panic Unified Rust Core) from verified Linde ASU, Methanol Synthesis, and Ammonia Synthesis (NH3) solver lessons. Every new solver failure mode or ChemCAD parity discrepancy must be appended here with root cause, invariant, and regression test ID.

## Hard Invariants (Wave CR-1)

1. **Zero Panics in Solver Core:** Enforce `#![deny(clippy::unwrap_used, clippy::expect_used, clippy::indexing_slicing)]` across `chemcad-python_rust/rust/src/` and return structured `Result<SolveReport, SolverError>` with diagnostic context.
2. **ChemCAD Is Reference Truth:** Any steady-state mass, energy, K-value, or flash discrepancy against converged ChemCAD NXT output must be resolved in the solver or anonymized flowsheet coefficients, never waved away.
3. **Public Artifact Hygiene:** Zero vendor-name hits in source, tests, or decoded `.wasm` binaries.

## Verified Lessons & Historical Failure Modes

### 1. Methanol Synthesis (Dual-AD + Banded LU + Continuation MESH)
- **Failure Mode:** Finite-difference Jacobians on coupled reactive/distillation MESH columns stall near azeotropes or steep temperature fronts, and dense LU blows wasm32 memory budgets.
- **Verified Fix:** Use stage-local Dual-AD thermodynamic derivative caching with a banded block-tridiagonal LU solver and homotopy/continuation stepping; verified 225/225 sweep convergence and 1,000/1,000 random stress cases `< 1e-8` residual (T-401 max `1.42e-12`, T-402 max `7.80e-12`, median `23.4 ms`, `<= 39` wasm32 pages).

### 2. Linde Cryogenic ASU (High-Pressure / Cryogenic EOS Flash & LNGH Pinch)
- **Failure Mode:** Naive Rachford-Rice or single-phase initialization near the critical/cryogenic boundary diverges or converges to trivial roots; multi-stream LNGH exchangers suffer interior pinch violations when checked only at terminal endpoints.
- **Verified Fix:** Guard phase stability with tangent-plane distance (TPD) checks and bounded Rachford-Rice bracketing; discretize multi-stream LNGH composite curves to enforce minimum interior approach temperature across all segments.

### 3. Ammonia Synthesis (Recycle Tear Scaling & Reaction Equilibrium)
- **Failure Mode:** Unscaled Wegstein/Broyden recycle-tear iterations oscillate when inert purge fractions (Ar, CH4) vary by orders of magnitude relative to H2/N2 feed flows.
- **Verified Fix:** Normalize tear-stream component vectors before Broyden/Anderson acceleration, damp step norms on negative-mole-fraction proposals, and enforce strict element-balance closure (`<= 1e-8` relative).

### 4. Clippy No-Panic Baseline (CR-1 t10)
- **Observation:** `chemcad_rust_test` passes on `main`, while `chemcad_rust_clippy` surfaced 52 lint errors (including `clippy::useless_vec` in `src/flash3.rs` lines 404–414).
- **Next Step:** Clear all 52 Clippy lints in follow-up CR-1 turns on `feat/chemcad-python-rust-cr1`, then enable `#![deny(clippy::unwrap_used, clippy::expect_used, clippy::indexing_slicing)]` and add `proptest` fuzzing over extreme `(T, P, z)` corners.

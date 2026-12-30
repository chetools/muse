# `replica_thermo_dropin`

Zero-dependency, `std`-only, native + `wasm32`-compatible Rust drop-in modules implementing rigorous first-principles thermodynamic and stagewise column equations with caller-injected parameters.

All modules enforce `#![deny(clippy::unwrap_used, clippy::expect_used, clippy::indexing_slicing)]`, contain zero hardcoded species constants, zero fitted offsets, and zero lookup-table interpolation.

## Modules

| Module | Scope | Drop-In Target |
|---|---|---|
| `src/dippr_late.rs` | DIPPR 101 ($P^{\text{sat}}$), 102 ($\mu_v$), 105 ($\rho_L$), 106 ($\Delta H_{\text{vap}}$), 107 (hyperbolic $C_p^{\text{ig}}$ with small-$x$ Taylor guard + exact analytical enthalpy integral), polynomial $C_p^{\text{ig}}$ enthalpy/entropy integrals, and LATE enthalpy path ($H_V(T_b) - H_L(T_b) = \Delta H_{\text{vap}}(T_b)$). | `chetools/muse` DIPPR / enthalpy engine |
| `src/nrtl_gamma_phi.rs` | 5-parameter NRTL ($\tau_{ij} = a_{ij} + b_{ij}/T + c_{ij}\ln T + d_{ij} T$ and $\alpha_{ij} = \alpha_{ij,0} + \alpha_{ij,1} T$), explicit unit conversions (`CalPerMol`/`JPerMol` $\to$ `K`, `Rankine`/`Psia` $\to$ `K`/`Pa`), symmetric and unsymmetric (Henry's-law infinite-dilution $\gamma_i^*$) conventions, and $\gamma\text{-}\phi$ $K$-value evaluation. | `chetools/muse` NRTL / VLE engine |
| `src/gibbs_thermo_bridge.rs` | Exact Gibbs-Helmholtz $\Delta G_f^\circ(T)$ and $\Delta H_f^\circ(T)$ integration from caller-supplied reference formation properties and $C_p^{\text{ig}}$ coefficients, non-ideal chemical potential $\mu_i/(RT)$ with departure fugacity coefficients, and reactor heat-duty closure with departure enthalpy. | `chetools/muse` Gibbs reactor / RGIBBS bridge |
| `src/column_stage_p.rs` | Explicit per-stage pressure profiles (`StagePressureProfile`, rejecting single-scalar mean-pressure shortcuts) and full stagewise MESH residual evaluation (`MeshStageResiduals`) for total/partial condensers, reboilers, and Murphree vapor efficiency $E_{MV}$. | `chetools/muse` distillation MESH solver |

## Independent Verification Suite

Two blind verification test suites (authored independently of the module builders) are included under `tests/`:

- `tests/thermo_verification.rs` (10 integration tests covering `dippr_late` and `nrtl_gamma_phi`)
- `tests/gibbs_mesh_verification.rs` (12 integration tests covering `gibbs_thermo_bridge` and `column_stage_p`)

## Running Verification on `nvidia4060`

```bash
unzip replica_thermo_dropin.zip -d replica_thermo_dropin
cd replica_thermo_dropin
cargo test --all-targets
cargo clippy --all-targets -- -D warnings
cargo check --target wasm32-unknown-unknown
```

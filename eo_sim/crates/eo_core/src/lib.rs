//! Equation-oriented (EO) methanol process simulator core,
//! implemented against the contract in `eo_sim/DESIGN.md`.
//!
//! Phase 2 dispatch default is the full 46-stream Methanol Synthesis
//! plant ([`plant`]): 776 registry variables, 671 scaled residual
//! equations, 105 base pins (DOF 0; the 11 promoted model
//! parameters of P0b are default-pinned), solved simultaneously with a
//! structural degrees-of-freedom (DOF) engine (Hopcroft–Karp matching,
//! Dulmage–Mendelsohn alternating-path swap candidates, block lower
//! triangular ordering), an adjoint sensitivity screen classifying
//! swap candidates `active` / `weak` / `singular`, and subdivided
//! continuation for large edits. The Phase 1 four-unit recycle loop
//! ([`registry`], [`sequential`]) remains available internally for
//! its verification suite. Sequential solvers built from the same
//! shared `eo_physics` routines supply base cases and parity
//! references for both models.

#![deny(clippy::unwrap_used, clippy::expect_used, clippy::indexing_slicing)]

pub mod bounds;
pub mod input_record;
pub mod column;
pub mod json;
pub mod plant;
pub mod linalg;
pub mod registry;
pub mod sequential;
pub mod subflowsheet;
pub mod units;
pub mod sim;
pub mod solver;
pub mod structural;
pub mod wasm;

pub use sim::Sim;
pub use wasm::dispatch_json;

#[cfg(test)]
mod plant_tests;
#[cfg(test)]
mod tests;

//! Equation-oriented (EO) methanol recycle-loop simulator core,
//! implemented against the frozen contract in `eo_sim/DESIGN.md`.
//!
//! Four units — fresh-feed and recycle mixer, equilibrium converter,
//! flash separator, purge/recycle splitter — are solved simultaneously
//! over a registry of 88 variables and 75 scaled residual equations,
//! with a structural degrees-of-freedom (DOF) engine (Hopcroft–Karp
//! matching, Dulmage–Mendelsohn decomposition, block lower triangular
//! ordering) driving pin-and-swap specification changes. The sequential
//! solver in [`sequential`] supplies the base case and parity reference
//! from the same shared `eo_physics` routines.

#![deny(clippy::unwrap_used, clippy::expect_used, clippy::indexing_slicing)]

pub mod json;
pub mod linalg;
pub mod registry;
pub mod sequential;
pub mod sim;
pub mod solver;
pub mod structural;
pub mod wasm;

pub use sim::Sim;
pub use wasm::dispatch_json;

#[cfg(test)]
mod tests;

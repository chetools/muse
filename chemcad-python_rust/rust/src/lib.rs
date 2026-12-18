//! ccr: Rust port of the ChemCAD unit-operation replication library
//! (Python reference in ../python). Zero external dependencies.
//! All quantities SI, as in the Python.

pub mod activity;
pub mod casefile;
pub mod dynamics;
pub mod columns;
pub mod columns_mesh;
pub mod eos;
pub mod exchangers;
pub mod flash;
pub mod flash3;
pub mod flowsheet;
pub mod linalg;
pub mod library_eval;
pub mod reactors;
pub mod solids;
pub mod thermo;
pub mod thermo2;
pub mod units2;
pub mod unifac;
pub mod units;
pub mod round3;
pub mod solver_error;
pub mod dual;

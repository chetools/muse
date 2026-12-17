#![deny(clippy::unwrap_used, clippy::expect_used, clippy::indexing_slicing)]

//! Structured, zero-panic solver error and convergence report types for Wave CR-1.

use std::fmt;

/// Structured error returned by unified Rust-core unit-operation and flash solvers.
#[derive(Debug, Clone, PartialEq)]
pub enum SolverError {
    InvalidInput {
        field: String,
        message: String,
    },
    NonFiniteState {
        stage: Option<usize>,
        variable: String,
    },
    NonConvergence {
        iterations: usize,
        residual: f64,
        tolerance: f64,
    },
    SingularSystem {
        context: String,
    },
    PhaseInstability {
        message: String,
    },
}

impl fmt::Display for SolverError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            SolverError::InvalidInput { field, message } => {
                write!(f, "invalid input '{}': {}", field, message)
            }
            SolverError::NonFiniteState { stage, variable } => match stage {
                Some(s) => write!(f, "non-finite state '{}' at stage {}", variable, s),
                None => write!(f, "non-finite state '{}'", variable),
            },
            SolverError::NonConvergence {
                iterations,
                residual,
                tolerance,
            } => write!(
                f,
                "solver did not converge after {} iterations (residual {:.3e} > tol {:.3e})",
                iterations, residual, tolerance
            ),
            SolverError::SingularSystem { context } => {
                write!(f, "singular linear system in {}", context)
            }
            SolverError::PhaseInstability { message } => {
                write!(f, "phase instability: {}", message)
            }
        }
    }
}

impl std::error::Error for SolverError {}

/// Convergence telemetry and payload returned by fallible CR-1 solvers.
#[derive(Debug, Clone, PartialEq)]
pub struct SolveReport<T> {
    pub value: T,
    pub iterations: usize,
    pub max_residual: f64,
    pub converged: bool,
}

impl<T> SolveReport<T> {
    pub fn converged(value: T, iterations: usize, max_residual: f64) -> Self {
        Self {
            value,
            iterations,
            max_residual,
            converged: true,
        }
    }
}

/// Validates that all values in a slice are finite without panicking or indexing.
pub fn ensure_finite(values: &[f64], variable: &str, stage: Option<usize>) -> Result<(), SolverError> {
    for &v in values {
        if !v.is_finite() {
            return Err(SolverError::NonFiniteState {
                stage,
                variable: variable.to_string(),
            });
        }
    }
    Ok(())
}

/// Validates that a composition vector is non-empty, finite, non-negative, and sums near 1.0.
pub fn validate_mole_fractions(z: &[f64], tol: f64) -> Result<(), SolverError> {
    if z.is_empty() {
        return Err(SolverError::InvalidInput {
            field: "z".to_string(),
            message: "composition vector cannot be empty".to_string(),
        });
    }
    ensure_finite(z, "z", None)?;
    let mut sum = 0.0;
    for &zi in z {
        if zi < -tol {
            return Err(SolverError::InvalidInput {
                field: "z".to_string(),
                message: format!("negative mole fraction {:.3e}", zi),
            });
        }
        sum += zi;
    }
    if (sum - 1.0).abs() > tol {
        return Err(SolverError::InvalidInput {
            field: "z".to_string(),
            message: format!("mole fractions sum to {:.6}, expected 1.0 +/- {:.1e}", sum, tol),
        });
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn valid_mole_fractions_pass() {
        let res = validate_mole_fractions(&[0.21, 0.78, 0.01], 1e-6);
        assert!(res.is_ok());
    }

    #[test]
    fn rejects_non_finite_and_bad_sum() {
        assert!(matches!(
            validate_mole_fractions(&[f64::NAN, 1.0], 1e-6),
            Err(SolverError::NonFiniteState { .. })
        ));
        assert!(matches!(
            validate_mole_fractions(&[0.5, 0.2], 1e-6),
            Err(SolverError::InvalidInput { .. })
        ));
    }

    #[test]
    fn solve_report_and_display_work() {
        let rep = SolveReport::converged(42.0_f64, 7, 1.2e-12);
        assert!(rep.converged);
        assert_eq!(rep.iterations, 7);
        let err = SolverError::NonConvergence {
            iterations: 50,
            residual: 1e-3,
            tolerance: 1e-8,
        };
        assert!(err.to_string().contains("did not converge"));
    }
}

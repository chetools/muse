#![deny(clippy::unwrap_used, clippy::expect_used, clippy::indexing_slicing)]

//! Zero-panic forward-mode Dual numbers for Wave CR-1 analytical Jacobians
//! (Methanol / Linde / NH3 unified Rust-WASM & PyO3 core).

use std::ops::{Add, Div, Mul, Neg, Sub};

use crate::solver_error::SolverError;

/// Forward-mode dual number `(val, der)` representing `f(x) + f'(x) * eps`.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Dual {
    pub val: f64,
    pub der: f64,
}

impl Dual {
    #[inline]
    pub const fn new(val: f64, der: f64) -> Self {
        Self { val, der }
    }

    #[inline]
    pub const fn constant(val: f64) -> Self {
        Self { val, der: 0.0 }
    }

    #[inline]
    pub const fn variable(val: f64) -> Self {
        Self { val, der: 1.0 }
    }

    #[inline]
    pub fn exp(self) -> Self {
        let e = self.val.exp();
        Self {
            val: e,
            der: e * self.der,
        }
    }

    #[inline]
    pub fn checked_ln(self, label: &str) -> Result<Self, SolverError> {
        if !self.val.is_finite() || self.val <= 0.0 {
            return Err(SolverError::InvalidInput {
                field: label.to_string(),
                message: format!("non-positive argument {:.3e} for ln", self.val),
            });
        }
        Ok(Self {
            val: self.val.ln(),
            der: self.der / self.val,
        })
    }

    #[inline]
    pub fn checked_sqrt(self, label: &str) -> Result<Self, SolverError> {
        if !self.val.is_finite() || self.val < 0.0 {
            return Err(SolverError::InvalidInput {
                field: label.to_string(),
                message: format!("negative argument {:.3e} for sqrt", self.val),
            });
        }
        let s = self.val.sqrt();
        let der = if s == 0.0 { 0.0 } else { self.der / (2.0 * s) };
        Ok(Self { val: s, der })
    }

    #[inline]
    pub fn checked_div(self, rhs: Self, label: &str) -> Result<Self, SolverError> {
        if !rhs.val.is_finite() || rhs.val == 0.0 {
            return Err(SolverError::SingularSystem {
                context: format!("division by zero in {}", label),
            });
        }
        Ok(self / rhs)
    }

    #[inline]
    pub fn powi(self, n: i32) -> Self {
        if n == 0 {
            return Self::constant(1.0);
        }
        let v = self.val.powi(n);
        let d = (n as f64) * self.val.powi(n - 1) * self.der;
        Self { val: v, der: d }
    }
}

impl Add for Dual {
    type Output = Self;
    #[inline]
    fn add(self, rhs: Self) -> Self {
        Self {
            val: self.val + rhs.val,
            der: self.der + rhs.der,
        }
    }
}

impl Sub for Dual {
    type Output = Self;
    #[inline]
    fn sub(self, rhs: Self) -> Self {
        Self {
            val: self.val - rhs.val,
            der: self.der - rhs.der,
        }
    }
}

impl Neg for Dual {
    type Output = Self;
    #[inline]
    fn neg(self) -> Self {
        Self {
            val: -self.val,
            der: -self.der,
        }
    }
}

impl Mul for Dual {
    type Output = Self;
    #[inline]
    fn mul(self, rhs: Self) -> Self {
        Self {
            val: self.val * rhs.val,
            der: self.der * rhs.val + self.val * rhs.der,
        }
    }
}

impl Div for Dual {
    type Output = Self;
    #[inline]
    fn div(self, rhs: Self) -> Self {
        let denom = rhs.val * rhs.val;
        Self {
            val: self.val / rhs.val,
            der: (self.der * rhs.val - self.val * rhs.der) / denom,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn antoine_vapor_pressure_derivative_matches_fd() {
        // ln(Psat) = A - B / (T + C)
        let eval = |t: Dual| -> Result<Dual, SolverError> {
            let denom = t + Dual::constant(-46.13);
            let ln_p = Dual::constant(18.3036) - Dual::constant(3816.44).checked_div(denom, "antoine")?;
            Ok(ln_p.exp())
        };
        let t0 = 350.0_f64;
        let h = 1e-6_f64;
        let ad = eval(Dual::variable(t0));
        let f_plus = eval(Dual::constant(t0 + h));
        let f_minus = eval(Dual::constant(t0 - h));
        if let (Ok(ad), Ok(fp), Ok(fm)) = (ad, f_plus, f_minus) {
            let fd = (fp.val - fm.val) / (2.0 * h);
            let rel_err = (ad.der - fd).abs() / fd.abs().max(1.0);
            assert!(rel_err < 1e-8, "rel_err={} too large", rel_err);
        } else {
            panic!("Antoine evaluation failed unexpectedly");
        }
    }

    #[test]
    fn checked_ops_return_structured_errors() {
        assert!(matches!(
            Dual::variable(-1.0).checked_ln("x"),
            Err(SolverError::InvalidInput { .. })
        ));
        assert!(matches!(
            Dual::variable(1.0).checked_div(Dual::constant(0.0), "denom"),
            Err(SolverError::SingularSystem { .. })
        ));
    }
}

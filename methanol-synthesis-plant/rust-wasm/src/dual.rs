//! Forward-mode automatic differentiation (single derivative seed).
//! Zero-dependency; exact +, -, *, /, exp, ln, powi, powf arithmetic on
//! Dual { val, der } so a residual evaluation seeded on one unknown yields
//! that unknown's exact partial derivative to machine precision, with no
//! finite-difference step-size noise. Intended for assembling the
//! Naphtali-Sandholm Jacobian in column.rs stage by stage: the residual of
//! stage j depends only on stages j-1, j, j+1 (3-stage block-tridiagonal
//! stencil), so seeding each stage's unknowns in turn assembles the
//! A_j, B_j, C_j blocks in O(N*m) residual evaluations.
use core::ops::{Add, Div, Mul, Neg, Sub};

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Dual {
    pub val: f64,
    pub der: f64,
}

impl Dual {
    pub fn constant(v: f64) -> Self { Dual { val: v, der: 0.0 } }
    pub fn variable(v: f64) -> Self { Dual { val: v, der: 1.0 } }
    pub fn exp(self) -> Self { let e = self.val.exp(); Dual { val: e, der: e * self.der } }
    pub fn ln(self) -> Self { Dual { val: self.val.ln(), der: self.der / self.val } }
    pub fn powi(self, n: i32) -> Self {
        if n == 0 { return Dual::constant(1.0); }
        Dual { val: self.val.powi(n), der: n as f64 * self.val.powi(n - 1) * self.der }
    }
    pub fn powf(self, p: f64) -> Self {
        Dual { val: self.val.powf(p), der: p * self.val.powf(p - 1.0) * self.der }
    }
    pub fn sqrt(self) -> Self { self.powf(0.5) }
    pub fn abs(self) -> Self { Dual { val: self.val.abs(), der: if self.val < 0.0 { -self.der } else { self.der } } }
}

impl Add for Dual {
    type Output = Self;
    fn add(self, o: Self) -> Self { Dual { val: self.val + o.val, der: self.der + o.der } }
}
impl Sub for Dual {
    type Output = Self;
    fn sub(self, o: Self) -> Self { Dual { val: self.val - o.val, der: self.der - o.der } }
}
impl Mul for Dual {
    type Output = Self;
    fn mul(self, o: Self) -> Self { Dual { val: self.val * o.val, der: self.der * o.val + self.val * o.der } }
}
impl Div for Dual {
    type Output = Self;
    fn div(self, o: Self) -> Self {
        Dual { val: self.val / o.val, der: (self.der * o.val - self.val * o.der) / (o.val * o.val) }
    }
}
impl Neg for Dual {
    type Output = Self;
    fn neg(self) -> Self { Dual { val: -self.val, der: -self.der } }
}
impl Add<f64> for Dual {
    type Output = Self;
    fn add(self, o: f64) -> Self { Dual { val: self.val + o, der: self.der } }
}
impl Mul<f64> for Dual {
    type Output = Self;
    fn mul(self, o: f64) -> Self { Dual { val: self.val * o, der: self.der * o } }
}
impl Sub<f64> for Dual {
    type Output = Self;
    fn sub(self, o: f64) -> Self { Dual { val: self.val - o, der: self.der } }
}
impl Div<f64> for Dual {
    type Output = Self;
    fn div(self, o: f64) -> Self { Dual { val: self.val / o, der: self.der / o } }
}

#[cfg(test)]
mod tests {
    use super::*;
    fn close(a: f64, b: f64) -> bool { (a - b).abs() < 1e-12 * (1.0 + b.abs()) }
    #[test]
    fn dual_arithmetic_exact() {
        let x = Dual::variable(2.0);
        let y = (x * x + x.exp()) / x.ln(); // f = (x^2+e^x)/ln x
        let xv = 2.0f64;
        let fv = (xv * xv + xv.exp()) / xv.ln();
        let dv = ((2.0 * xv + xv.exp()) * xv.ln() - (xv * xv + xv.exp()) / xv) / (xv.ln() * xv.ln());
        assert!(close(y.val, fv) && close(y.der, dv), "val={} der={} want {} {}", y.val, y.der, fv, dv);
        let z = Dual::variable(3.0).powi(3) + Dual::variable(3.0).powf(0.5);
        assert!(close(z.val, 27.0 + 3.0f64.sqrt()));
        assert!(close(z.der, 27.0 + 0.5 / 3.0f64.sqrt()), "pow der={}", z.der);
        let w = -Dual::variable(4.0) - Dual::constant(1.0);
        assert!(close(w.val, -5.0) && close(w.der, -1.0));
    }
}

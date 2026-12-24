//! Forward-mode automatic differentiation (single derivative seed).
//! The `Dual` type lives in the shared `eo_physics` crate
//! (`eo_sim/crates/physics`), generic over its `Scalar` trait alongside
//! `f64`; this module re-exports it so existing call sites are unchanged.
pub use eo_physics::Dual;
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn dual_arithmetic_exact() {
        // Same assertions as the pre-extraction dual.rs test, now against
        // the shared eo_physics::Dual.
        let close = |a: f64, b: f64| (a - b).abs() < 1e-12 * (1.0 + b.abs());
        let x = Dual::variable(2.0);
        let y = (x * x + x.exp()) / x.ln();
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

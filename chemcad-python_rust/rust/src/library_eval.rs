#![deny(clippy::unwrap_used, clippy::expect_used, clippy::indexing_slicing)]

//! Evaluator for ChemCAD databank `LIBRARY` pure-component temperature
//! correlations (the rows extracted into the property vault from the
//! ChemCAD ppdb `LIBRARY` table: `PROPERTY`, `EQUATION`, `MIN_TEMP`,
//! `MAX_TEMP`, `PARAMETER_A` onward).
//!
//! All temperatures are in kelvin (K). The ppdb stores its `MIN_TEMP` /
//! `MAX_TEMP` range limits in ChemCAD internal units (degrees Rankine);
//! the caller converts them to K before building a
//! [`LibraryCorrelation`]. The stored parameters themselves are
//! DIPPR-native SI values and are used exactly as stored.
//!
//! Evidence base (Batch 1 extraction, 10 components, 172 LIBRARY rows,
//! read back from the hydrated master ppdb on 2026-12-17). The
//! PROPERTY-to-EQUATION matrix observed was:
//!
//! | PROPERTY | EQUATION | Identification (verified numerically) |
//! |----------|----------|---------------------------------------|
//! | 1        | 100      | ideal-gas Cp, cal/(mol K) polynomial  |
//! | 2        | 105      | liquid molar density, kmol/m3         |
//! | 3        | 100 / 0  | solid molar density, kmol/m3          |
//! | 4        | 101      | vapor pressure, Pa                    |
//! | 5        | 106      | heat of vaporization, J/kmol          |
//! | 6        | 107 / 100| ideal-gas Cp, J/(kmol K)              |
//! | 7        | 100      | liquid Cp, J/(kmol K)                 |
//! | 8        | 100 / 0  | solid Cp, J/(kmol K)                  |
//! | 9        | 102      | vapor viscosity, Pa s                 |
//! | 10       | 101      | liquid viscosity, Pa s                |
//! | 11       | 100      | liquid thermal conductivity, W/(m K)  |
//! | 12       | 102      | vapor thermal conductivity, W/(m K)   |
//! | 13       | 106      | surface tension, N/m                  |
//! | 14       | 1        | vapor pressure, Antoine form, mmHg    |
//! | 15       | 4        | not identified (see below)            |
//! | 16       | 2        | not identified (see below)            |
//! | 17       | 3        | not identified (populated for water only) |
//! | 18       | 0        | no correlation stored                 |
//!
//! Spot verifications against reference data (water): EQUATION 101 at
//! 373.15 K gives 101333 Pa (reference 101325 Pa); EQUATION 105 at
//! 273.15 K gives 55.583 kmol/m3 (reference 55.51); EQUATION 106 with
//! the heat-of-vaporization parameters at 373.15 K gives 4.081e7 J/kmol
//! (reference 4.066e7) and with the surface-tension parameters at
//! 300 K gives 0.07248 N/m (reference 0.07197); EQUATION 107 at 300 K
//! gives 33583 J/(kmol K) (reference about 33590); EQUATION 102 at
//! 373.15 K gives 1.218e-5 Pa s (reference about 1.22e-5); EQUATION 1
//! at 373.15 K gives 760.3 mmHg (reference 760.0) and for hydrogen at
//! its normal boiling point 20.39 K gives 765 mmHg.
//!
//! Implemented equations (standard DIPPR forms, plus the Antoine
//! form for EQUATION 1):
//!
//! - 100: polynomial, `Y = A + B T + C T^2 + D T^3 + ...` over as many
//!   stored parameters as the row carries.
//! - 101: `ln Y = A + B/T + C ln T + D T^E`.
//! - 102: `Y = A T^B / (1 + C/T + D/T^2)`.
//! - 105: `Y = A / B^(1 + (1 - T/C)^D)`; the `C` parameter is the
//!   DIPPR critical-temperature constant of the fit (647.13 K for
//!   water, against a databank Tc of 647.35 K).
//! - 106: `Y = A (1 - Tr)^(B + C Tr + D Tr^2 + E Tr^3)` with
//!   `Tr = T / Tc`; requires [`LibraryCorrelation::tc`].
//! - 107: `Y = A + B [(C/T) / sinh(C/T)]^2 + D [(E/T) / cosh(E/T)]^2`.
//! - 1: Antoine form, `ln Y = A - B / (T + C)`.
//!
//! Not implemented (returning `Err`), by evidence, not by omission:
//! EQUATION 0 stores no correlation (two of its rows carry stray
//! parameter values but no equation form and zero range). EQUATIONS
//! 2, 3, and 4 serve properties 16, 17, and 15; every such row has an
//! unrecorded (0, 0) temperature range, no in-repo document assigns
//! the properties or the forms, and the stored magnitudes are
//! inconsistent with the standard two-to-four-parameter candidate
//! forms tested against them (Andrade, Sutherland, linear, and
//! power-law families). EQUATION 3 is populated for water only
//! (A = 0.15454, B = 1.11610), which cannot pin a form either. Rather
//! than invent formulas, [`evaluate`] rejects these IDs explicitly;
//! see SOLVER-BUGS.md entry 4.

use crate::solver_error::SolverError;

/// One `LIBRARY` row, ready for evaluation.
#[derive(Debug, Clone, Copy)]
pub struct LibraryCorrelation<'a> {
    /// The row's `EQUATION` id.
    pub equation: i32,
    /// `PARAMETER_A`, `PARAMETER_B`, ... in order. Missing trailing
    /// parameters read as 0.0.
    pub params: &'a [f64],
    /// Lower validity limit in K; 0.0 when the row records none.
    pub t_min: f64,
    /// Upper validity limit in K; 0.0 when the row records none.
    pub t_max: f64,
    /// Critical temperature in K, required by reduced-temperature
    /// forms (EQUATION 106); ignored by the others.
    pub tc: Option<f64>,
}

fn invalid(field: &str, message: String) -> SolverError {
    SolverError::InvalidInput {
        field: field.to_string(),
        message,
    }
}

/// Parameter `idx` (0 = A, 1 = B, ...) or 0.0 when the row stores
/// fewer parameters. Never panics.
fn par(params: &[f64], idx: usize) -> f64 {
    params.get(idx).copied().unwrap_or(0.0)
}

/// `(x / sinh x)`, with the removable limit 1.0 at `x = 0`. For large
/// `x`, `sinh` overflows to `inf` and the ratio correctly tends to 0.
fn sinh_ratio(x: f64) -> f64 {
    if x == 0.0 {
        1.0
    } else {
        x / x.sinh()
    }
}

/// `(x / cosh x)`; 0.0 at `x = 0`, tending to 0 for large `x`.
fn cosh_ratio(x: f64) -> f64 {
    x / x.cosh()
}

/// Evaluate the correlation at temperature `t` (K).
///
/// Returns `Err` (never panics) for a non-finite or non-positive
/// temperature, a temperature outside a recorded validity range,
/// non-finite parameters, a missing critical temperature where a
/// reduced-temperature form needs one, a division by zero inside a
/// form, a non-finite result, and unsupported equation IDs
/// (including 0, 2, 3, and 4; see the module documentation).
pub fn evaluate(corr: &LibraryCorrelation, t: f64) -> Result<f64, SolverError> {
    if !t.is_finite() || t <= 0.0 {
        return Err(invalid(
            "T",
            format!("temperature must be finite and positive, got {}", t),
        ));
    }
    crate::solver_error::ensure_finite(corr.params, "params", None)?;
    let range_recorded = corr.t_min > 0.0 || corr.t_max > 0.0;
    if range_recorded {
        if corr.t_min > 0.0 && corr.t_max > 0.0 && corr.t_min > corr.t_max {
            return Err(invalid(
                "T range",
                format!(
                    "recorded range is inverted: [{}, {}] K",
                    corr.t_min, corr.t_max
                ),
            ));
        }
        if (corr.t_min > 0.0 && t < corr.t_min) || (corr.t_max > 0.0 && t > corr.t_max) {
            return Err(invalid(
                "T",
                format!(
                    "temperature {} K outside recorded range [{}, {}] K",
                    t, corr.t_min, corr.t_max
                ),
            ));
        }
    }
    let p = corr.params;
    let (a, b, c, d, e) = (par(p, 0), par(p, 1), par(p, 2), par(p, 3), par(p, 4));
    let y = match corr.equation {
        // Polynomial in T over every stored parameter (Horner form).
        100 => p.iter().rev().fold(0.0, |acc, &coef| acc * t + coef),
        // ln Y = A + B/T + C ln T + D T^E
        101 => (a + b / t + c * t.ln() + d * t.powf(e)).exp(),
        // Y = A T^B / (1 + C/T + D/T^2)
        102 => {
            let denom = 1.0 + c / t + d / (t * t);
            if denom == 0.0 {
                return Err(invalid(
                    "params",
                    "EQUATION 102 denominator 1 + C/T + D/T^2 is zero".to_string(),
                ));
            }
            a * t.powf(b) / denom
        }
        // Y = A / B^(1 + (1 - T/C)^D); C is the fit's critical-
        // temperature constant.
        105 => {
            if b <= 0.0 {
                return Err(invalid(
                    "params",
                    format!("EQUATION 105 base B must be positive, got {}", b),
                ));
            }
            if c <= 0.0 {
                return Err(invalid(
                    "params",
                    format!(
                        "EQUATION 105 critical-temperature constant C must be positive, got {}",
                        c
                    ),
                ));
            }
            let denom = b.powf(1.0 + (1.0 - t / c).powf(d));
            if denom == 0.0 {
                return Err(invalid(
                    "params",
                    "EQUATION 105 denominator B^(1 + (1 - T/C)^D) is zero".to_string(),
                ));
            }
            a / denom
        }
        // Y = A (1 - Tr)^(B + C Tr + D Tr^2 + E Tr^3), Tr = T / Tc.
        106 => {
            let tc = match corr.tc {
                Some(tc) if tc.is_finite() && tc > 0.0 => tc,
                _ => {
                    return Err(invalid(
                        "Tc",
                        "EQUATION 106 requires a finite positive critical temperature"
                            .to_string(),
                    ))
                }
            };
            let tr = t / tc;
            if tr > 1.0 {
                return Err(invalid(
                    "T",
                    format!(
                        "EQUATION 106 reduced temperature {:.4} exceeds 1 (T = {} K, Tc = {} K)",
                        tr, t, tc
                    ),
                ));
            }
            let q = b + tr * (c + tr * (d + tr * e));
            a * (1.0 - tr).powf(q)
        }
        // Y = A + B [(C/T)/sinh(C/T)]^2 + D [(E/T)/cosh(E/T)]^2
        107 => {
            let s = sinh_ratio(c / t);
            let r = cosh_ratio(e / t);
            a + b * s * s + d * r * r
        }
        // Antoine form: ln Y = A - B / (T + C).
        1 => {
            let denom = t + c;
            if denom == 0.0 {
                return Err(invalid(
                    "params",
                    "EQUATION 1 denominator T + C is zero".to_string(),
                ));
            }
            (a - b / denom).exp()
        }
        other => {
            return Err(invalid(
                "equation",
                format!(
                    "EQUATION {} is not supported by the LIBRARY evaluator \
                     (implemented: 1, 100, 101, 102, 105, 106, 107)",
                    other
                ),
            ));
        }
    };
    if !y.is_finite() {
        return Err(SolverError::NonFiniteState {
            stage: None,
            variable: format!("LIBRARY EQUATION {} value", corr.equation),
        });
    }
    Ok(y)
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Water vapor-pressure row (PROPERTY 4, EQUATION 101); stored
    /// range 491.69..1164.83 degR converted to 273.16..647.13 K.
    fn water_psat() -> LibraryCorrelation<'static> {
        LibraryCorrelation {
            equation: 101,
            params: &[72.55, -7206.7001953125, -7.138500213623047, 4.045999958179891e-06, 2.0],
            t_min: 273.16,
            t_max: 647.13,
            tc: None,
        }
    }

    fn val(corr: &LibraryCorrelation, t: f64) -> f64 {
        match evaluate(corr, t) {
            Ok(v) => v,
            Err(e) => panic!("evaluate({}, {}) failed: {}", corr.equation, t, e),
        }
    }

    fn rel(got: f64, want: f64) -> f64 {
        ((got - want) / want).abs()
    }

    /// Central finite difference of `evaluate` at `t`.
    fn fd(corr: &LibraryCorrelation, t: f64) -> f64 {
        let h = 0.05;
        (val(corr, t + h) - val(corr, t - h)) / (2.0 * h)
    }

    #[test]
    fn eq101_water_vapor_pressure() {
        // Hand arithmetic at 373.15 K: 72.55 - 7206.7/373.15
        // - 7.1385 ln(373.15) + 4.046e-6 * 373.15^2 = 11.5262, and
        // exp(11.5262) = 101333 Pa (reference Psat 101325 Pa).
        let corr = water_psat();
        assert!(rel(val(&corr, 373.15), 101_333.0) < 1e-3);
        assert!(rel(val(&corr, 300.0), 3_552.3) < 1e-3);
        // dY/dT = Y (-B/T^2 + C/T + D E T^(E-1)) = 3612 Pa/K at 373.15 K.
        let (_a, b, c, d, e) = (72.55, -7206.7001953125, -7.138500213623047, 4.045999958179891e-06, 2.0);
        let t = 373.15;
        let dy = val(&corr, t) * (-b / (t * t) + c / t + d * e * t.powf(e - 1.0));
        assert!(rel(fd(&corr, t), dy) < 1e-4, "fd {} vs analytic {}", fd(&corr, t), dy);
    }

    #[test]
    fn eq105_water_liquid_density() {
        // Hand arithmetic at 273.15 K: (1 - 273.15/647.13)^0.081
        // = 0.95653; 0.30542^1.95653 = 0.098198; 5.459/0.098198
        // = 55.583 kmol/m3 (reference 55.51).
        let corr = LibraryCorrelation {
            equation: 105,
            params: &[5.459000110626221, 0.30542001128196716, 647.1300048828125, 0.08100000023841858],
            t_min: 270.0,
            t_max: 340.0,
            tc: None,
        };
        assert!(rel(val(&corr, 273.15), 55.5827) < 1e-3);
        assert!(rel(val(&corr, 300.0), 55.2046) < 1e-3);
        // dY/dT = Y ln(B) (D/C) (1 - T/C)^(D-1).
        let (b, c, d): (f64, f64, f64) = (0.30542001128196716, 647.1300048828125, 0.08100000023841858);
        let t = 300.0;
        let dy = val(&corr, t) * b.ln() * (d / c) * (1.0 - t / c).powf(d - 1.0);
        assert!(rel(fd(&corr, t), dy) < 1e-4);
    }

    #[test]
    fn eq106_water_heat_of_vaporization_and_surface_tension() {
        // Hand arithmetic at 373.15 K, Tc = 647.35 K, Tr = 0.57640:
        // exponent 0.3199 - 0.212 Tr + 0.258 Tr^2 = 0.28345;
        // (1 - Tr)^0.28345 = 0.78375; 5.2053e7 * 0.78375 = 4.0805e7
        // J/kmol (reference 4.066e7).
        let hvap = LibraryCorrelation {
            equation: 106,
            params: &[52_053_000.0, 0.3199000060558319, -0.21199999749660492, 0.257999986410141],
            t_min: 273.16,
            t_max: 647.13,
            tc: Some(647.35),
        };
        assert!(rel(val(&hvap, 373.15), 4.0805e7) < 1e-3);
        assert!(rel(val(&hvap, 300.0), 4.3806e7) < 1e-3);
        // dY/dT = Y [q' ln(1 - Tr) - q/(1 - Tr)] / Tc,
        // q' = C + 2 D Tr + 3 E Tr^2.
        let t = 373.15;
        let tr = t / 647.35;
        let q = 0.3199000060558319 - 0.21199999749660492 * tr + 0.257999986410141 * tr * tr;
        let qp = -0.21199999749660492 + 2.0 * 0.257999986410141 * tr;
        let dy = val(&hvap, t) * (qp * (1.0 - tr).ln() - q / (1.0 - tr)) / 647.35;
        assert!(rel(fd(&hvap, t), dy) < 1e-4);
        // Same equation, surface-tension parameters: at 300 K,
        // exponent 2.717 - 3.554 Tr + 2.047 Tr^2 = 1.9103 at
        // Tr = 0.46340; (1 - Tr)^1.9103 = 0.39116; 0.1855 * 0.39116
        // = 0.07248 N/m (reference 0.07197).
        let sigma = LibraryCorrelation {
            equation: 106,
            params: &[0.18549999594688416, 2.7170000076293945, -3.553999900817871, 2.046999931335449],
            t_min: 273.16,
            t_max: 647.13,
            tc: Some(647.35),
        };
        assert!(rel(val(&sigma, 300.0), 0.07248) < 1e-3);
        assert!(rel(val(&sigma, 373.15), 0.05824) < 1e-3);
    }

    #[test]
    fn eq107_water_ideal_gas_cp() {
        // Hand arithmetic at 300 K: (2609.3/300)/sinh(2609.3/300)
        // = 0.0029151, squared 8.498e-6, times 26798 = 0.2277;
        // (1167.6/300)/cosh(1167.6/300) = 0.15882, squared 0.025224,
        // times 8888 = 224.19; Cp = 33359 + 0.23 + 224.19
        // = 33583 J/(kmol K) (reference about 33590).
        let corr = LibraryCorrelation {
            equation: 107,
            params: &[33359.0, 26798.0, 2609.300048828125, 8888.0, 1167.5999755859375],
            t_min: 100.0,
            t_max: 1500.0,
            tc: None,
        };
        assert!(rel(val(&corr, 300.0), 33_583.3) < 1e-3);
        assert!(rel(val(&corr, 500.0), 35_227.3) < 1e-3);
        // dY/dT via the chain rule on s(u) = u/sinh u, r(v) = v/cosh v
        // with u = C/T, v = E/T:
        // Y' = 2 B s s'(u) (-u/T) + 2 D r r'(v) (-v/T).
        let t: f64 = 400.0;
        let (b, c, d, e): (f64, f64, f64, f64) =
            (26798.0, 2609.300048828125, 8888.0, 1167.5999755859375);
        let u = c / t;
        let v = e / t;
        let s = u / u.sinh();
        let ds = (u.sinh() - u * u.cosh()) / (u.sinh() * u.sinh());
        let r = v / v.cosh();
        let dr = (v.cosh() - v * v.sinh()) / (v.cosh() * v.cosh());
        let dy = 2.0 * b * s * ds * (-u / t) + 2.0 * d * r * dr * (-v / t);
        assert!(rel(fd(&corr, t), dy) < 1e-4, "fd {} vs analytic {}", fd(&corr, t), dy);
    }

    #[test]
    fn eq102_water_vapor_viscosity() {
        // Hand arithmetic at 373.15 K: 373.15^0.498 = 19.087;
        // denominator 1 + 1257.7/373.15 - 19570/373.15^2 = 4.2301;
        // Y = 2.6986e-6 * 19.087 / 4.2301 = 1.2179e-5 Pa s
        // (reference about 1.22e-5).
        let corr = LibraryCorrelation {
            equation: 102,
            params: &[2.69859992840793e-06, 0.49799999594688416, 1257.699951171875, -19570.0],
            t_min: 373.15,
            t_max: 1073.15,
            tc: None,
        };
        assert!(rel(val(&corr, 373.15), 1.2179e-5) < 1e-3);
        // dY/dT = Y (B/T - G'/G), G = 1 + C/T + D/T^2,
        // G' = -C/T^2 - 2D/T^3.
        let (b, c, d) = (0.49799999594688416, 1257.699951171875, -19570.0);
        let t = 500.0;
        let g = 1.0 + c / t + d / (t * t);
        let gp = -c / (t * t) - 2.0 * d / (t * t * t);
        let dy = val(&corr, t) * (b / t - gp / g);
        assert!(rel(fd(&corr, t), dy) < 1e-4);
    }

    #[test]
    fn eq100_polynomial_and_water_liquid_cp() {
        // Trivial hand check: 1 + 2 T + 3 T^2 at T = 2 is 17, and
        // the derivative 2 + 6 T at T = 2 is 14.
        let tri = LibraryCorrelation {
            equation: 100,
            params: &[1.0, 2.0, 3.0],
            t_min: 0.0,
            t_max: 0.0,
            tc: None,
        };
        assert!(rel(val(&tri, 2.0), 17.0) < 1e-12);
        assert!(rel(fd(&tri, 2.0), 14.0) < 1e-5);
        // Water liquid Cp row (PROPERTY 7): hand sum at 300 K is
        // 276370 - 627030 + 731250 - 381132 + 75898 = 75356
        // J/(kmol K) (reference 75290).
        let cpl = LibraryCorrelation {
            equation: 100,
            params: &[276370.0, -2090.10009765625, 8.125, -0.014116000384092331, 9.370100087835453e-06],
            t_min: 273.16,
            t_max: 533.15,
            tc: None,
        };
        assert!(rel(val(&cpl, 300.0), 75_355.8) < 1e-3);
        // dY/dT = B + 2 C T + 3 D T^2 + 4 E T^3 = -14.5 at 300 K.
        let dy = -2090.10009765625 + 2.0 * 8.125 * 300.0
            + 3.0 * -0.014116000384092331 * 300.0 * 300.0
            + 4.0 * 9.370100087835453e-06 * 300.0 * 300.0 * 300.0;
        assert!(rel(fd(&cpl, 300.0), dy) < 1e-3);
    }

    #[test]
    fn eq1_antoine_water_and_hydrogen() {
        // Hand arithmetic at 373.15 K: 18.304 - 3816.4/(373.15 - 46.13)
        // = 6.63377; exp(6.63377) = 760.34 mmHg (reference 760.0).
        // The row records no temperature range (0, 0), as in the ppdb.
        let water = LibraryCorrelation {
            equation: 1,
            params: &[18.304000854492188, 3816.39990234375, -46.130001068115234],
            t_min: 0.0,
            t_max: 0.0,
            tc: None,
        };
        assert!(rel(val(&water, 373.15), 760.34) < 1e-3);
        assert!(rel(val(&water, 298.15), 23.59) < 1e-3);
        // dY/dT = Y B / (T + C)^2.
        let t = 373.15;
        let dy = val(&water, t) * 3816.39990234375 / ((t - 46.130001068115234) * (t - 46.130001068115234));
        assert!(rel(fd(&water, t), dy) < 1e-4);
        // Hydrogen at its normal boiling point 20.39 K:
        // 14.8 - 232.32/(20.39 + 8.08) = 6.63997; exp = 764.97 mmHg.
        let hydrogen = LibraryCorrelation {
            equation: 1,
            params: &[14.800000190734863, 232.32000732421875, 8.079999923706055],
            t_min: 0.0,
            t_max: 0.0,
            tc: None,
        };
        assert!(rel(val(&hydrogen, 20.39), 764.97) < 1e-3);
    }

    #[test]
    fn eq107_zero_characteristic_temperatures() {
        // C = E = 0: sinh_ratio(0) is the limit 1, cosh_ratio(0) is 0,
        // so Y = A + B at any T.
        let corr = LibraryCorrelation {
            equation: 107,
            params: &[100.0, 5.0, 0.0, 7.0, 0.0],
            t_min: 0.0,
            t_max: 0.0,
            tc: None,
        };
        assert!(rel(val(&corr, 300.0), 105.0) < 1e-12);
    }

    #[test]
    fn rejects_out_of_range_and_bad_inputs() {
        let corr = water_psat();
        assert!(evaluate(&corr, 200.0).is_err(), "below t_min");
        assert!(evaluate(&corr, 700.0).is_err(), "above t_max");
        assert!(evaluate(&corr, 0.0).is_err(), "zero T");
        assert!(evaluate(&corr, -5.0).is_err(), "negative T");
        assert!(evaluate(&corr, f64::NAN).is_err(), "NaN T");
        let nan_param = LibraryCorrelation {
            params: &[f64::NAN, 1.0],
            ..water_psat()
        };
        assert!(evaluate(&nan_param, 300.0).is_err(), "NaN parameter");
        let inverted = LibraryCorrelation {
            t_min: 500.0,
            t_max: 400.0,
            ..water_psat()
        };
        assert!(evaluate(&inverted, 450.0).is_err(), "inverted range");
    }

    #[test]
    fn rejects_division_by_zero_and_missing_tc() {
        // EQUATION 102 with 1 + C/T + D/T^2 = 1 - 300/300 = 0.
        let denom_zero = LibraryCorrelation {
            equation: 102,
            params: &[1.0, 0.0, -300.0, 0.0],
            t_min: 0.0,
            t_max: 0.0,
            tc: None,
        };
        assert!(evaluate(&denom_zero, 300.0).is_err());
        // EQUATION 105 with a non-positive base B.
        let bad_base = LibraryCorrelation {
            equation: 105,
            params: &[5.0, 0.0, 647.13, 0.3],
            t_min: 0.0,
            t_max: 0.0,
            tc: None,
        };
        assert!(evaluate(&bad_base, 300.0).is_err());
        // EQUATION 106 without Tc, and with T above Tc.
        let no_tc = LibraryCorrelation {
            equation: 106,
            params: &[1.0, 0.3],
            t_min: 0.0,
            t_max: 0.0,
            tc: None,
        };
        assert!(evaluate(&no_tc, 300.0).is_err());
        let above_tc = LibraryCorrelation { tc: Some(647.35), ..no_tc };
        assert!(evaluate(&above_tc, 700.0).is_err());
        // EQUATION 1 with T + C = 0.
        let antoine_zero = LibraryCorrelation {
            equation: 1,
            params: &[10.0, 100.0, -300.0],
            t_min: 0.0,
            t_max: 0.0,
            tc: None,
        };
        assert!(evaluate(&antoine_zero, 300.0).is_err());
    }

    #[test]
    fn rejects_nonfinite_result() {
        // EQUATION 101 with ln Y = 1000 overflows exp().
        let huge = LibraryCorrelation {
            equation: 101,
            params: &[1000.0, 0.0, 0.0, 0.0, 0.0],
            t_min: 0.0,
            t_max: 0.0,
            tc: None,
        };
        assert!(matches!(
            evaluate(&huge, 300.0),
            Err(SolverError::NonFiniteState { .. })
        ));
    }

    #[test]
    fn unsupported_equations_return_err() {
        for eq in [0, 2, 3, 4, 42, -1] {
            let corr = LibraryCorrelation {
                equation: eq,
                params: &[1.0, 2.0, 3.0, 4.0],
                t_min: 0.0,
                t_max: 0.0,
                tc: Some(500.0),
            };
            assert!(evaluate(&corr, 300.0).is_err(), "equation {}", eq);
        }
    }
}

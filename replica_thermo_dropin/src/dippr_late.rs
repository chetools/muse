//! Pure-component thermodynamic property correlations and the LATE enthalpy path.
//!
//! All correlation coefficients, valid temperature ranges, equation identifiers,
//! and physical units are caller-injected via [`LoadedParams`]. This module
//! contains no hardcoded species data, no fitted offsets, and no lookup tables.
//! It uses only `std` and compiles cleanly on native and `wasm32` targets.

#![deny(clippy::unwrap_used, clippy::expect_used, clippy::indexing_slicing)]

use std::error::Error;
use std::fmt;

/// Reference temperature for the LATE enthalpy path (25 °C).
pub const T_REF_K: f64 = 298.15;

/// Reference pressure for the ideal-gas reference state (1 atm).
pub const P_REF_PA: f64 = 101_325.0;

/// Standard equation identifier for DIPPR 101 (vapor pressure).
pub const EQ_ID_DIPPR_101: u32 = 101;
/// Standard equation identifier for DIPPR 102 (vapor viscosity).
pub const EQ_ID_DIPPR_102: u32 = 102;
/// Standard equation identifier for DIPPR 105 (liquid molar density).
pub const EQ_ID_DIPPR_105: u32 = 105;
/// Standard equation identifier for DIPPR 106 (heat of vaporization).
pub const EQ_ID_DIPPR_106: u32 = 106;
/// Standard equation identifier for DIPPR 107 (ideal-gas heat capacity).
pub const EQ_ID_DIPPR_107: u32 = 107;

/// Threshold below which DIPPR 107 uses Taylor expansions to avoid `0/0`.
const DIPPR_107_SMALL_X: f64 = 1.0e-4;
/// Threshold above which hyperbolic terms underflow `x / sinh(x)` and `x / cosh(x)` to `0.0`.
const DIPPR_107_LARGE_X: f64 = 700.0;

/// Structured error returned by all fail-closed validations and evaluations.
#[derive(Debug, Clone, PartialEq)]
pub enum SolverError {
    /// Temperature is non-finite or non-positive.
    InvalidTemperature { temp_k: f64 },
    /// Temperature lies outside the loaded correlation's `[t_min_k, t_max_k]` bounds.
    TemperatureOutOfRange {
        correlation: &'static str,
        eq_id: u32,
        temp_k: f64,
        t_min_k: f64,
        t_max_k: f64,
    },
    /// Temperature meets or exceeds the critical temperature for a subcritical correlation.
    CriticalTemperatureExceeded {
        correlation: &'static str,
        temp_k: f64,
        tc_k: f64,
    },
    /// Loaded parameter block carries an unexpected equation identifier.
    InvalidEquationId {
        correlation: &'static str,
        expected: u32,
        found: u32,
    },
    /// A correlation parameter or temperature bound is invalid (non-finite or out of domain).
    InvalidParameter {
        correlation: &'static str,
        field: &'static str,
        value: f64,
    },
    /// Evaluated result is non-finite or violates its physical sign domain.
    NonFiniteResult { correlation: &'static str },
    /// Requested correlation was not supplied in [`PureComponentData`].
    MissingCorrelation { name: &'static str },
    /// Pressure is non-finite or non-positive.
    InvalidPressure { pressure_pa: f64 },
    /// Component slice index is out of bounds.
    ComponentIndexOutOfBounds { index: usize, len: usize },
}

impl fmt::Display for SolverError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::InvalidTemperature { temp_k } => {
                write!(f, "invalid temperature: {temp_k} K (must be finite and > 0)")
            }
            Self::TemperatureOutOfRange {
                correlation,
                eq_id,
                temp_k,
                t_min_k,
                t_max_k,
            } => write!(
                f,
                "{correlation} (eq_id={eq_id}): T={temp_k} K outside [{t_min_k}, {t_max_k}] K"
            ),
            Self::CriticalTemperatureExceeded {
                correlation,
                temp_k,
                tc_k,
            } => write!(
                f,
                "{correlation}: T={temp_k} K must be strictly below Tc={tc_k} K"
            ),
            Self::InvalidEquationId {
                correlation,
                expected,
                found,
            } => write!(
                f,
                "{correlation}: unexpected eq_id={found}, expected {expected}"
            ),
            Self::InvalidParameter {
                correlation,
                field,
                value,
            } => write!(f, "{correlation}: invalid parameter {field}={value}"),
            Self::NonFiniteResult { correlation } => {
                write!(f, "{correlation}: evaluation produced non-finite or invalid value")
            }
            Self::MissingCorrelation { name } => {
                write!(f, "missing required correlation: {name}")
            }
            Self::InvalidPressure { pressure_pa } => {
                write!(f, "invalid pressure: {pressure_pa} Pa (must be finite and > 0)")
            }
            Self::ComponentIndexOutOfBounds { index, len } => {
                write!(f, "component index {index} out of bounds for length {len}")
            }
        }
    }
}

impl Error for SolverError {}

/// Explicit temperature input unit stored on [`LoadedParams`].
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum TemperatureUnit {
    Kelvin,
}

/// Explicit pressure output unit for vapor-pressure correlations.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum PressureUnit {
    Pa,
    KPa,
    Bar,
    Atm,
    MmHg,
    Psi,
}

impl PressureUnit {
    /// Converts a pressure value from `self` into SI pascals (`Pa`).
    pub fn to_pa(self, value: f64) -> f64 {
        match self {
            Self::Pa => value,
            Self::KPa => value * 1_000.0,
            Self::Bar => value * 100_000.0,
            Self::Atm => value * P_REF_PA,
            Self::MmHg => value * (P_REF_PA / 760.0),
            Self::Psi => value * 6_894.757_293_168,
        }
    }
}

/// Explicit dynamic viscosity output unit.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ViscosityUnit {
    PaS,
    MPaS,
    Centipoise,
    Poise,
}

impl ViscosityUnit {
    /// Converts a viscosity value from `self` into SI `Pa·s`.
    pub fn to_pa_s(self, value: f64) -> f64 {
        match self {
            Self::PaS => value,
            Self::MPaS | Self::Centipoise => value * 1.0e-3,
            Self::Poise => value * 0.1,
        }
    }
}

/// Explicit molar density output unit.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum MolarDensityUnit {
    MolPerM3,
    KmolPerM3,
    MolPerL,
}

impl MolarDensityUnit {
    /// Converts a molar density value from `self` into SI `mol/m³`.
    pub fn to_mol_m3(self, value: f64) -> f64 {
        match self {
            Self::MolPerM3 => value,
            Self::KmolPerM3 | Self::MolPerL => value * 1_000.0,
        }
    }
}

/// Explicit molar energy output unit (e.g., heat of vaporization, enthalpy).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum EnergyPerMolUnit {
    JPerMol,
    KjPerMol,
    JPerKmol,
    CalPerMol,
    KcalPerMol,
}

impl EnergyPerMolUnit {
    /// Converts a molar energy value from `self` into SI `J/mol`.
    pub fn to_j_mol(self, value: f64) -> f64 {
        match self {
            Self::JPerMol => value,
            Self::KjPerMol => value * 1_000.0,
            Self::JPerKmol => value * 1.0e-3,
            Self::CalPerMol => value * 4.184,
            Self::KcalPerMol => value * 4_184.0,
        }
    }
}

/// Explicit molar heat capacity output unit.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum HeatCapacityUnit {
    JPerMolK,
    KjPerMolK,
    JPerKmolK,
    CalPerMolK,
    KcalPerMolK,
}

impl HeatCapacityUnit {
    /// Converts a molar heat capacity value from `self` into SI `J/(mol·K)`.
    pub fn to_j_mol_k(self, value: f64) -> f64 {
        match self {
            Self::JPerMolK => value,
            Self::KjPerMolK => value * 1_000.0,
            Self::JPerKmolK => value * 1.0e-3,
            Self::CalPerMolK => value * 4.184,
            Self::KcalPerMolK => value * 4_184.0,
        }
    }
}

/// Fail-closed wrapper for caller-injected correlation parameters.
#[derive(Debug, Clone, PartialEq)]
pub struct LoadedParams<C, U> {
    pub eq_id: u32,
    pub t_min_k: f64,
    pub t_max_k: f64,
    pub coeffs: C,
    pub temp_unit: TemperatureUnit,
    pub output_unit: U,
}

impl<C, U> LoadedParams<C, U> {
    /// Validates `eq_id`, temperature-bound metadata, and `temp_k` range.
    pub fn validate_bounds(
        &self,
        correlation: &'static str,
        expected_eq_id: u32,
        temp_k: f64,
    ) -> Result<(), SolverError> {
        if self.eq_id != expected_eq_id {
            return Err(SolverError::InvalidEquationId {
                correlation,
                expected: expected_eq_id,
                found: self.eq_id,
            });
        }
        if !self.t_min_k.is_finite() || self.t_min_k <= 0.0 {
            return Err(SolverError::InvalidParameter {
                correlation,
                field: "t_min_k",
                value: self.t_min_k,
            });
        }
        if !self.t_max_k.is_finite() || self.t_max_k < self.t_min_k {
            return Err(SolverError::InvalidParameter {
                correlation,
                field: "t_max_k",
                value: self.t_max_k,
            });
        }
        validate_temp_k(temp_k)?;
        if temp_k < self.t_min_k || temp_k > self.t_max_k {
            return Err(SolverError::TemperatureOutOfRange {
                correlation,
                eq_id: self.eq_id,
                temp_k,
                t_min_k: self.t_min_k,
                t_max_k: self.t_max_k,
            });
        }
        Ok(())
    }

    /// Validates `eq_id`, temperature-bound metadata, and both endpoints `[t1_k, t2_k]`.
    pub fn validate_range(
        &self,
        correlation: &'static str,
        expected_eq_id: u32,
        t1_k: f64,
        t2_k: f64,
    ) -> Result<(), SolverError> {
        self.validate_bounds(correlation, expected_eq_id, t1_k)?;
        self.validate_bounds(correlation, expected_eq_id, t2_k)
    }
}

fn validate_temp_k(temp_k: f64) -> Result<(), SolverError> {
    if !temp_k.is_finite() || temp_k <= 0.0 {
        return Err(SolverError::InvalidTemperature { temp_k });
    }
    Ok(())
}

fn ensure_finite_param(
    correlation: &'static str,
    field: &'static str,
    value: f64,
) -> Result<(), SolverError> {
    if !value.is_finite() {
        return Err(SolverError::InvalidParameter {
            correlation,
            field,
            value,
        });
    }
    Ok(())
}

fn ensure_positive_result(correlation: &'static str, value: f64) -> Result<f64, SolverError> {
    if !value.is_finite() || value <= 0.0 {
        return Err(SolverError::NonFiniteResult { correlation });
    }
    Ok(value)
}

fn ensure_non_negative_result(correlation: &'static str, value: f64) -> Result<f64, SolverError> {
    if !value.is_finite() || value < 0.0 {
        return Err(SolverError::NonFiniteResult { correlation });
    }
    Ok(value)
}

fn ensure_finite_result(correlation: &'static str, value: f64) -> Result<f64, SolverError> {
    if !value.is_finite() {
        return Err(SolverError::NonFiniteResult { correlation });
    }
    Ok(value)
}

/// DIPPR 101 vapor pressure coefficients: `ln(P) = A + B/T + C*ln(T) + D*T^E`.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Dippr101Coeffs {
    pub a: f64,
    pub b: f64,
    pub c: f64,
    pub d: f64,
    pub e: f64,
}

/// DIPPR 102 vapor viscosity coefficients: `mu_v = A * T^B / (1 + C/T + D/T^2)`.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Dippr102Coeffs {
    pub a: f64,
    pub b: f64,
    pub c: f64,
    pub d: f64,
}

/// DIPPR 105 liquid molar density coefficients: `rho_L = A / B^(1 + (1 - T/C)^D)`.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Dippr105Coeffs {
    pub a: f64,
    pub b: f64,
    pub c: f64,
    pub d: f64,
}

/// DIPPR 106 heat of vaporization coefficients: `dH_vap = A * (1 - Tr)^(B + C*Tr + D*Tr^2 + E*Tr^3)`.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Dippr106Coeffs {
    pub a: f64,
    pub b: f64,
    pub c: f64,
    pub d: f64,
    pub e: f64,
    pub tc_k: f64,
}

/// DIPPR 107 ideal-gas heat capacity coefficients:
/// `Cp = A + B * ((C/T) / sinh(C/T))^2 + D * ((E/T) / cosh(E/T))^2`.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Dippr107Coeffs {
    pub a: f64,
    pub b: f64,
    pub c: f64,
    pub d: f64,
    pub e: f64,
}

/// Degree-4 polynomial heat capacity coefficients: `Cp(T) = sum_{k=0}^{4} c_k * T^k`.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct PolyCpCoeffs {
    pub c: [f64; 5],
}

impl PolyCpCoeffs {
    fn validate(&self, correlation: &'static str) -> Result<(), SolverError> {
        let [c0, c1, c2, c3, c4] = self.c;
        ensure_finite_param(correlation, "c0", c0)?;
        ensure_finite_param(correlation, "c1", c1)?;
        ensure_finite_param(correlation, "c2", c2)?;
        ensure_finite_param(correlation, "c3", c3)?;
        ensure_finite_param(correlation, "c4", c4)?;
        Ok(())
    }

    /// Evaluates the polynomial heat capacity using Horner's method.
    fn eval_raw(&self, correlation: &'static str, temp_k: f64) -> Result<f64, SolverError> {
        self.validate(correlation)?;
        let [c0, c1, c2, c3, c4] = self.c;
        let cp = (((c4 * temp_k + c3) * temp_k + c2) * temp_k + c1) * temp_k + c0;
        ensure_finite_result(correlation, cp)
    }

    /// Exact analytical integral `∫_{t1}^{t2} Cp(T) dT`.
    fn integral_raw(
        &self,
        correlation: &'static str,
        t1_k: f64,
        t2_k: f64,
    ) -> Result<f64, SolverError> {
        self.validate(correlation)?;
        let [c0, c1, c2, c3, c4] = self.c;
        let t1_2 = t1_k * t1_k;
        let t1_3 = t1_2 * t1_k;
        let t1_4 = t1_3 * t1_k;
        let t1_5 = t1_4 * t1_k;

        let t2_2 = t2_k * t2_k;
        let t2_3 = t2_2 * t2_k;
        let t2_4 = t2_3 * t2_k;
        let t2_5 = t2_4 * t2_k;

        let result = c0 * (t2_k - t1_k)
            + (c1 / 2.0) * (t2_2 - t1_2)
            + (c2 / 3.0) * (t2_3 - t1_3)
            + (c3 / 4.0) * (t2_4 - t1_4)
            + (c4 / 5.0) * (t2_5 - t1_5);
        ensure_finite_result(correlation, result)
    }

    /// Exact analytical entropy integral `∫_{t1}^{t2} (Cp(T) / T) dT`.
    fn integral_over_t_raw(
        &self,
        correlation: &'static str,
        t1_k: f64,
        t2_k: f64,
    ) -> Result<f64, SolverError> {
        self.validate(correlation)?;
        let [c0, c1, c2, c3, c4] = self.c;
        let t1_2 = t1_k * t1_k;
        let t1_3 = t1_2 * t1_k;
        let t1_4 = t1_3 * t1_k;

        let t2_2 = t2_k * t2_k;
        let t2_3 = t2_2 * t2_k;
        let t2_4 = t2_3 * t2_k;

        let result = c0 * (t2_k / t1_k).ln()
            + c1 * (t2_k - t1_k)
            + (c2 / 2.0) * (t2_2 - t1_2)
            + (c3 / 3.0) * (t2_3 - t1_3)
            + (c4 / 4.0) * (t2_4 - t1_4);
        ensure_finite_result(correlation, result)
    }
}

/// Evaluates DIPPR 101 vapor pressure and returns SI `Pa`.
pub fn eval_dippr_101(
    params: &LoadedParams<Dippr101Coeffs, PressureUnit>,
    temp_k: f64,
) -> Result<f64, SolverError> {
    const NAME: &str = "DIPPR_101";
    params.validate_bounds(NAME, EQ_ID_DIPPR_101, temp_k)?;
    let c = &params.coeffs;
    ensure_finite_param(NAME, "a", c.a)?;
    ensure_finite_param(NAME, "b", c.b)?;
    ensure_finite_param(NAME, "c", c.c)?;
    ensure_finite_param(NAME, "d", c.d)?;
    ensure_finite_param(NAME, "e", c.e)?;

    let ln_p = c.a + c.b / temp_k + c.c * temp_k.ln() + c.d * temp_k.powf(c.e);
    if !ln_p.is_finite() {
        return Err(SolverError::NonFiniteResult { correlation: NAME });
    }
    let p_native = ln_p.exp();
    let p_pa = params.output_unit.to_pa(p_native);
    ensure_positive_result(NAME, p_pa)
}

/// Evaluates DIPPR 102 vapor dynamic viscosity and returns SI `Pa·s`.
pub fn eval_dippr_102(
    params: &LoadedParams<Dippr102Coeffs, ViscosityUnit>,
    temp_k: f64,
) -> Result<f64, SolverError> {
    const NAME: &str = "DIPPR_102";
    params.validate_bounds(NAME, EQ_ID_DIPPR_102, temp_k)?;
    let c = &params.coeffs;
    ensure_finite_param(NAME, "a", c.a)?;
    ensure_finite_param(NAME, "b", c.b)?;
    ensure_finite_param(NAME, "c", c.c)?;
    ensure_finite_param(NAME, "d", c.d)?;

    let denom = 1.0 + c.c / temp_k + c.d / (temp_k * temp_k);
    if !denom.is_finite() || denom == 0.0 {
        return Err(SolverError::NonFiniteResult { correlation: NAME });
    }
    let mu_native = c.a * temp_k.powf(c.b) / denom;
    let mu_pa_s = params.output_unit.to_pa_s(mu_native);
    ensure_non_negative_result(NAME, mu_pa_s)
}

/// Evaluates DIPPR 105 liquid molar density and returns SI `mol/m³`.
pub fn eval_dippr_105(
    params: &LoadedParams<Dippr105Coeffs, MolarDensityUnit>,
    temp_k: f64,
) -> Result<f64, SolverError> {
    const NAME: &str = "DIPPR_105";
    params.validate_bounds(NAME, EQ_ID_DIPPR_105, temp_k)?;
    let c = &params.coeffs;
    ensure_finite_param(NAME, "a", c.a)?;
    ensure_finite_param(NAME, "b", c.b)?;
    ensure_finite_param(NAME, "c", c.c)?;
    ensure_finite_param(NAME, "d", c.d)?;

    if c.b <= 0.0 {
        return Err(SolverError::InvalidParameter {
            correlation: NAME,
            field: "b",
            value: c.b,
        });
    }
    if c.c <= 0.0 {
        return Err(SolverError::InvalidParameter {
            correlation: NAME,
            field: "c",
            value: c.c,
        });
    }
    if temp_k >= c.c {
        return Err(SolverError::CriticalTemperatureExceeded {
            correlation: NAME,
            temp_k,
            tc_k: c.c,
        });
    }

    let one_minus_tr = 1.0 - temp_k / c.c;
    let exponent = 1.0 + one_minus_tr.powf(c.d);
    let denom = c.b.powf(exponent);
    if !denom.is_finite() || denom <= 0.0 {
        return Err(SolverError::NonFiniteResult { correlation: NAME });
    }
    let rho_native = c.a / denom;
    let rho_mol_m3 = params.output_unit.to_mol_m3(rho_native);
    ensure_positive_result(NAME, rho_mol_m3)
}

/// Evaluates DIPPR 106 heat of vaporization and returns SI `J/mol`.
///
/// Fails closed if `temp_k >= tc_k`.
pub fn eval_dippr_106(
    params: &LoadedParams<Dippr106Coeffs, EnergyPerMolUnit>,
    temp_k: f64,
) -> Result<f64, SolverError> {
    const NAME: &str = "DIPPR_106";
    params.validate_bounds(NAME, EQ_ID_DIPPR_106, temp_k)?;
    let c = &params.coeffs;
    ensure_finite_param(NAME, "a", c.a)?;
    ensure_finite_param(NAME, "b", c.b)?;
    ensure_finite_param(NAME, "c", c.c)?;
    ensure_finite_param(NAME, "d", c.d)?;
    ensure_finite_param(NAME, "e", c.e)?;
    if !c.tc_k.is_finite() || c.tc_k <= 0.0 {
        return Err(SolverError::InvalidParameter {
            correlation: NAME,
            field: "tc_k",
            value: c.tc_k,
        });
    }
    if temp_k >= c.tc_k {
        return Err(SolverError::CriticalTemperatureExceeded {
            correlation: NAME,
            temp_k,
            tc_k: c.tc_k,
        });
    }

    let tr = temp_k / c.tc_k;
    let one_minus_tr = 1.0 - tr;
    let exponent = ((c.e * tr + c.d) * tr + c.c) * tr + c.b;
    let dh_native = c.a * one_minus_tr.powf(exponent);
    let dh_j_mol = params.output_unit.to_j_mol(dh_native);
    ensure_non_negative_result(NAME, dh_j_mol)
}

/// Stable evaluation of `x / sinh(x)` for all finite real `x`.
fn x_over_sinh_x(x: f64) -> f64 {
    let ax = x.abs();
    if ax < DIPPR_107_SMALL_X {
        let x2 = x * x;
        // 1 / (1 + x^2/6 + x^4/120) = 1 - x^2/6 + 7*x^4/360 + O(x^6)
        1.0 - x2 / 6.0 + (7.0 / 360.0) * x2 * x2
    } else if ax > DIPPR_107_LARGE_X {
        0.0
    } else {
        x / x.sinh()
    }
}

/// Stable evaluation of `x / cosh(x)` for all finite real `x`.
fn x_over_cosh_x(x: f64) -> f64 {
    let ax = x.abs();
    if ax < DIPPR_107_SMALL_X {
        let x2 = x * x;
        // x / (1 + x^2/2 + x^4/24) = x * (1 - x^2/2 + 5*x^4/24) + O(x^7)
        x * (1.0 - 0.5 * x2 + (5.0 / 24.0) * x2 * x2)
    } else if ax > DIPPR_107_LARGE_X {
        0.0
    } else {
        x / x.cosh()
    }
}

/// Evaluates DIPPR 107 ideal-gas heat capacity and returns SI `J/(mol·K)`.
pub fn eval_dippr_107(
    params: &LoadedParams<Dippr107Coeffs, HeatCapacityUnit>,
    temp_k: f64,
) -> Result<f64, SolverError> {
    const NAME: &str = "DIPPR_107";
    params.validate_bounds(NAME, EQ_ID_DIPPR_107, temp_k)?;
    let c = &params.coeffs;
    ensure_finite_param(NAME, "a", c.a)?;
    ensure_finite_param(NAME, "b", c.b)?;
    ensure_finite_param(NAME, "c", c.c)?;
    ensure_finite_param(NAME, "d", c.d)?;
    ensure_finite_param(NAME, "e", c.e)?;

    let xc = c.c / temp_k;
    let xe = c.e / temp_k;
    let term_s = x_over_sinh_x(xc);
    let term_c = x_over_cosh_x(xe);

    let cp_native = c.a + c.b * term_s * term_s + c.d * term_c * term_c;
    let cp_j_mol_k = params.output_unit.to_j_mol_k(cp_native);
    ensure_finite_result(NAME, cp_j_mol_k)
}

/// Exact analytical enthalpy integral of DIPPR 107 ideal-gas heat capacity:
/// `∫_{t1}^{t2} Cp(T) dT = A*(t2-t1) + B*C*(coth(C/t2) - coth(C/t1)) - D*E*(tanh(E/t2) - tanh(E/t1))`.
///
/// Uses stable small-`x` and large-`x` asymptotes to avoid `0/0` and overflow.
pub fn eval_dippr_107_integral(
    params: &LoadedParams<Dippr107Coeffs, HeatCapacityUnit>,
    t1_k: f64,
    t2_k: f64,
) -> Result<f64, SolverError> {
    const NAME: &str = "DIPPR_107_INTEGRAL";
    params.validate_range(NAME, EQ_ID_DIPPR_107, t1_k, t2_k)?;
    let c = &params.coeffs;
    ensure_finite_param(NAME, "a", c.a)?;
    ensure_finite_param(NAME, "b", c.b)?;
    ensure_finite_param(NAME, "c", c.c)?;
    ensure_finite_param(NAME, "d", c.d)?;
    ensure_finite_param(NAME, "e", c.e)?;

    let term_a = c.a * (t2_k - t1_k);

    let term_b = if c.c == 0.0 || c.b == 0.0 {
        c.b * (t2_k - t1_k)
    } else {
        let f = |t: f64| -> f64 {
            let x = c.c / t;
            if x.abs() < DIPPR_107_SMALL_X {
                // C * coth(C/T) = T * (1 + x^2/3 - x^4/45)
                let x2 = x * x;
                t * (1.0 + x2 / 3.0 - x2 * x2 / 45.0)
            } else if x.abs() > DIPPR_107_LARGE_X {
                c.c * x.signum()
            } else {
                c.c / x.tanh()
            }
        };
        c.b * (f(t2_k) - f(t1_k))
    };

    let term_d = if c.e == 0.0 || c.d == 0.0 {
        0.0
    } else {
        let g = |t: f64| -> f64 {
            let x = c.e / t;
            if x.abs() < DIPPR_107_SMALL_X {
                // -E * tanh(E/T) = -E * (x - x^3/3 + 2*x^5/15)
                let x2 = x * x;
                -c.e * x * (1.0 - x2 / 3.0 + (2.0 / 15.0) * x2 * x2)
            } else {
                -c.e * x.tanh()
            }
        };
        c.d * (g(t2_k) - g(t1_k))
    };

    let dh_native = term_a + term_b + term_d;
    let dh_j_mol = params.output_unit.to_j_mol_k(dh_native);
    ensure_finite_result(NAME, dh_j_mol)
}

/// Evaluates a degree-4 polynomial ideal-gas `Cp(T)` in SI `J/(mol·K)`.
pub fn eval_poly_ig_cp(
    params: &LoadedParams<PolyCpCoeffs, HeatCapacityUnit>,
    expected_eq_id: u32,
    temp_k: f64,
) -> Result<f64, SolverError> {
    const NAME: &str = "POLY_IG_CP";
    params.validate_bounds(NAME, expected_eq_id, temp_k)?;
    let cp_native = params.coeffs.eval_raw(NAME, temp_k)?;
    ensure_finite_result(NAME, params.output_unit.to_j_mol_k(cp_native))
}

/// Evaluates the exact analytical enthalpy integral `∫_{t1}^{t2} Cp_ig(T) dT` in SI `J/mol`.
pub fn eval_poly_ig_cp_integral(
    params: &LoadedParams<PolyCpCoeffs, HeatCapacityUnit>,
    expected_eq_id: u32,
    t1_k: f64,
    t2_k: f64,
) -> Result<f64, SolverError> {
    const NAME: &str = "POLY_IG_CP_INTEGRAL";
    params.validate_range(NAME, expected_eq_id, t1_k, t2_k)?;
    let dh_native = params.coeffs.integral_raw(NAME, t1_k, t2_k)?;
    ensure_finite_result(NAME, params.output_unit.to_j_mol_k(dh_native))
}

/// Evaluates the exact analytical entropy integral `∫_{t1}^{t2} (Cp_ig(T)/T) dT` in SI `J/(mol·K)`.
pub fn eval_poly_ig_cp_over_t_integral(
    params: &LoadedParams<PolyCpCoeffs, HeatCapacityUnit>,
    expected_eq_id: u32,
    t1_k: f64,
    t2_k: f64,
) -> Result<f64, SolverError> {
    const NAME: &str = "POLY_IG_CP_OVER_T_INTEGRAL";
    params.validate_range(NAME, expected_eq_id, t1_k, t2_k)?;
    let ds_native = params.coeffs.integral_over_t_raw(NAME, t1_k, t2_k)?;
    ensure_finite_result(NAME, params.output_unit.to_j_mol_k(ds_native))
}

/// Evaluates a degree-4 polynomial liquid `Cp(T)` in SI `J/(mol·K)`.
pub fn eval_poly_liquid_cp(
    params: &LoadedParams<PolyCpCoeffs, HeatCapacityUnit>,
    expected_eq_id: u32,
    temp_k: f64,
) -> Result<f64, SolverError> {
    const NAME: &str = "POLY_LIQ_CP";
    params.validate_bounds(NAME, expected_eq_id, temp_k)?;
    let cp_native = params.coeffs.eval_raw(NAME, temp_k)?;
    ensure_finite_result(NAME, params.output_unit.to_j_mol_k(cp_native))
}

/// Evaluates the exact analytical liquid `Cp` integral `∫_{t1}^{t2} Cp_L(T) dT` in SI `J/mol`.
pub fn eval_poly_liquid_cp_integral(
    params: &LoadedParams<PolyCpCoeffs, HeatCapacityUnit>,
    expected_eq_id: u32,
    t1_k: f64,
    t2_k: f64,
) -> Result<f64, SolverError> {
    const NAME: &str = "POLY_LIQ_CP_INTEGRAL";
    params.validate_range(NAME, expected_eq_id, t1_k, t2_k)?;
    let dh_native = params.coeffs.integral_raw(NAME, t1_k, t2_k)?;
    ensure_finite_result(NAME, params.output_unit.to_j_mol_k(dh_native))
}

/// Ideal-gas heat capacity correlation form injected for a component.
#[derive(Debug, Clone, PartialEq)]
pub enum IdealGasCpModel {
    /// Default polynomial ideal-gas `Cp` with its caller-expected `eq_id`.
    Poly {
        expected_eq_id: u32,
        params: LoadedParams<PolyCpCoeffs, HeatCapacityUnit>,
    },
    /// DIPPR 107 ideal-gas `Cp`.
    Dippr107(LoadedParams<Dippr107Coeffs, HeatCapacityUnit>),
}

/// Optional EOS departure enthalpy hook (`H_V(T,P) - H_ig(T)`) for vapor fugacity/EOS modes.
pub trait DepartureEnthalpyHook {
    /// Returns the molar vapor departure enthalpy in `J/mol` at `(temp_k, pressure_pa)`.
    fn vapor_departure_enthalpy_j_mol(
        &self,
        temp_k: f64,
        pressure_pa: f64,
    ) -> Result<f64, SolverError>;
}

/// Trait implemented by pure-component property packages providing SI outputs
/// and the LATE enthalpy path referenced to ideal gas at 298.15 K, 1 atm.
pub trait PurePropertyProvider {
    fn vapor_pressure_pa(&self, temp_k: f64) -> Result<f64, SolverError>;
    fn vapor_viscosity_pa_s(&self, temp_k: f64) -> Result<f64, SolverError>;
    fn liquid_molar_density_mol_m3(&self, temp_k: f64) -> Result<f64, SolverError>;
    fn heat_of_vaporization_j_mol(&self, temp_k: f64) -> Result<f64, SolverError>;
    fn ideal_gas_cp_j_mol_k(&self, temp_k: f64) -> Result<f64, SolverError>;
    fn ideal_gas_enthalpy_integral_j_mol(
        &self,
        t1_k: f64,
        t2_k: f64,
    ) -> Result<f64, SolverError>;
    fn ideal_gas_entropy_integral_j_mol_k(
        &self,
        t1_k: f64,
        t2_k: f64,
    ) -> Result<f64, SolverError>;
    fn liquid_cp_j_mol_k(&self, temp_k: f64) -> Result<f64, SolverError>;
    fn liquid_cp_integral_j_mol(&self, t1_k: f64, t2_k: f64) -> Result<f64, SolverError>;

    /// LATE liquid enthalpy:
    /// `H_L(T) = dHf_ig(298.15 K) - dH_vap(298.15 K) + ∫_{298.15}^{T} Cp_L(T') dT'`.
    fn liquid_enthalpy_late_j_mol(&self, temp_k: f64) -> Result<f64, SolverError>;

    /// LATE vapor enthalpy:
    /// `H_V(T,P) = dHf_ig(298.15 K) - dH_vap(298.15 K) + ∫_{298.15}^{Tb} Cp_L(T') dT'
    ///             + dH_vap(Tb) + ∫_{Tb}^{T} Cp_ig(T') dT' + [H_dep(T,P)]`.
    fn vapor_enthalpy_late_j_mol(
        &self,
        temp_k: f64,
        pressure_pa: f64,
        departure: Option<&dyn DepartureEnthalpyHook>,
    ) -> Result<f64, SolverError>;
}

/// Caller-injected pure-component correlation set for fail-closed evaluation.
#[derive(Debug, Clone, PartialEq)]
pub struct PureComponentData {
    /// Standard ideal-gas enthalpy of formation at 298.15 K, 1 atm (`J/mol`).
    pub hf_ig_298_j_mol: f64,
    /// Normal boiling point used in the LATE vaporization leg (`K`).
    pub tb_k: f64,
    /// DIPPR 101 vapor pressure correlation.
    pub vapor_pressure: Option<LoadedParams<Dippr101Coeffs, PressureUnit>>,
    /// DIPPR 102 vapor viscosity correlation.
    pub vapor_viscosity: Option<LoadedParams<Dippr102Coeffs, ViscosityUnit>>,
    /// DIPPR 105 liquid molar density correlation.
    pub liquid_density: Option<LoadedParams<Dippr105Coeffs, MolarDensityUnit>>,
    /// DIPPR 106 heat of vaporization correlation.
    pub heat_of_vaporization: Option<LoadedParams<Dippr106Coeffs, EnergyPerMolUnit>>,
    /// Ideal-gas heat capacity correlation (polynomial default or DIPPR 107).
    pub ideal_gas_cp: Option<IdealGasCpModel>,
    /// Polynomial liquid heat capacity correlation with its caller-expected `eq_id`.
    pub liquid_cp: Option<(u32, LoadedParams<PolyCpCoeffs, HeatCapacityUnit>)>,
}

impl PurePropertyProvider for PureComponentData {
    fn vapor_pressure_pa(&self, temp_k: f64) -> Result<f64, SolverError> {
        let p = self
            .vapor_pressure
            .as_ref()
            .ok_or(SolverError::MissingCorrelation { name: "DIPPR_101" })?;
        eval_dippr_101(p, temp_k)
    }

    fn vapor_viscosity_pa_s(&self, temp_k: f64) -> Result<f64, SolverError> {
        let p = self
            .vapor_viscosity
            .as_ref()
            .ok_or(SolverError::MissingCorrelation { name: "DIPPR_102" })?;
        eval_dippr_102(p, temp_k)
    }

    fn liquid_molar_density_mol_m3(&self, temp_k: f64) -> Result<f64, SolverError> {
        let p = self
            .liquid_density
            .as_ref()
            .ok_or(SolverError::MissingCorrelation { name: "DIPPR_105" })?;
        eval_dippr_105(p, temp_k)
    }

    fn heat_of_vaporization_j_mol(&self, temp_k: f64) -> Result<f64, SolverError> {
        let p = self
            .heat_of_vaporization
            .as_ref()
            .ok_or(SolverError::MissingCorrelation { name: "DIPPR_106" })?;
        eval_dippr_106(p, temp_k)
    }

    fn ideal_gas_cp_j_mol_k(&self, temp_k: f64) -> Result<f64, SolverError> {
        match self
            .ideal_gas_cp
            .as_ref()
            .ok_or(SolverError::MissingCorrelation { name: "IG_CP" })?
        {
            IdealGasCpModel::Poly {
                expected_eq_id,
                params,
            } => eval_poly_ig_cp(params, *expected_eq_id, temp_k),
            IdealGasCpModel::Dippr107(params) => eval_dippr_107(params, temp_k),
        }
    }

    fn ideal_gas_enthalpy_integral_j_mol(
        &self,
        t1_k: f64,
        t2_k: f64,
    ) -> Result<f64, SolverError> {
        match self
            .ideal_gas_cp
            .as_ref()
            .ok_or(SolverError::MissingCorrelation { name: "IG_CP" })?
        {
            IdealGasCpModel::Poly {
                expected_eq_id,
                params,
            } => eval_poly_ig_cp_integral(params, *expected_eq_id, t1_k, t2_k),
            IdealGasCpModel::Dippr107(params) => eval_dippr_107_integral(params, t1_k, t2_k),
        }
    }

    fn ideal_gas_entropy_integral_j_mol_k(
        &self,
        t1_k: f64,
        t2_k: f64,
    ) -> Result<f64, SolverError> {
        match self
            .ideal_gas_cp
            .as_ref()
            .ok_or(SolverError::MissingCorrelation { name: "IG_CP" })?
        {
            IdealGasCpModel::Poly {
                expected_eq_id,
                params,
            } => eval_poly_ig_cp_over_t_integral(params, *expected_eq_id, t1_k, t2_k),
            IdealGasCpModel::Dippr107(_) => Err(SolverError::MissingCorrelation {
                name: "POLY_IG_CP_FOR_ENTROPY_INTEGRAL",
            }),
        }
    }

    fn liquid_cp_j_mol_k(&self, temp_k: f64) -> Result<f64, SolverError> {
        let (expected_eq_id, params) = self
            .liquid_cp
            .as_ref()
            .ok_or(SolverError::MissingCorrelation { name: "POLY_LIQ_CP" })?;
        eval_poly_liquid_cp(params, *expected_eq_id, temp_k)
    }

    fn liquid_cp_integral_j_mol(&self, t1_k: f64, t2_k: f64) -> Result<f64, SolverError> {
        let (expected_eq_id, params) = self
            .liquid_cp
            .as_ref()
            .ok_or(SolverError::MissingCorrelation { name: "POLY_LIQ_CP" })?;
        eval_poly_liquid_cp_integral(params, *expected_eq_id, t1_k, t2_k)
    }

    fn liquid_enthalpy_late_j_mol(&self, temp_k: f64) -> Result<f64, SolverError> {
        const NAME: &str = "LATE_H_LIQUID";
        ensure_finite_param(NAME, "hf_ig_298_j_mol", self.hf_ig_298_j_mol)?;
        validate_temp_k(temp_k)?;
        let dh_vap_ref = self.heat_of_vaporization_j_mol(T_REF_K)?;
        let int_cp_l = self.liquid_cp_integral_j_mol(T_REF_K, temp_k)?;
        ensure_finite_result(NAME, self.hf_ig_298_j_mol - dh_vap_ref + int_cp_l)
    }

    fn vapor_enthalpy_late_j_mol(
        &self,
        temp_k: f64,
        pressure_pa: f64,
        departure: Option<&dyn DepartureEnthalpyHook>,
    ) -> Result<f64, SolverError> {
        const NAME: &str = "LATE_H_VAPOR";
        ensure_finite_param(NAME, "hf_ig_298_j_mol", self.hf_ig_298_j_mol)?;
        validate_temp_k(self.tb_k)?;
        validate_temp_k(temp_k)?;
        if !pressure_pa.is_finite() || pressure_pa <= 0.0 {
            return Err(SolverError::InvalidPressure { pressure_pa });
        }

        let dh_vap_ref = self.heat_of_vaporization_j_mol(T_REF_K)?;
        let int_cp_l_to_tb = self.liquid_cp_integral_j_mol(T_REF_K, self.tb_k)?;
        let dh_vap_tb = self.heat_of_vaporization_j_mol(self.tb_k)?;
        let int_cp_ig = self.ideal_gas_enthalpy_integral_j_mol(self.tb_k, temp_k)?;
        let h_dep = match departure {
            Some(hook) => ensure_finite_result(
                NAME,
                hook.vapor_departure_enthalpy_j_mol(temp_k, pressure_pa)?,
            )?,
            None => 0.0,
        };

        ensure_finite_result(
            NAME,
            self.hf_ig_298_j_mol - dh_vap_ref + int_cp_l_to_tb + dh_vap_tb + int_cp_ig + h_dep,
        )
    }
}

/// Bounds-checked component lookup returning [`SolverError`] instead of panicking.
pub fn get_component(
    components: &[PureComponentData],
    index: usize,
) -> Result<&PureComponentData, SolverError> {
    components
        .get(index)
        .ok_or(SolverError::ComponentIndexOutOfBounds {
            index,
            len: components.len(),
        })
}

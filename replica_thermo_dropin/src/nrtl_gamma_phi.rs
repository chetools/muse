#![deny(clippy::unwrap_used, clippy::expect_used, clippy::indexing_slicing)]

//! Production zero-panic NRTL (5-parameter) activity coefficient, temperature-dependent
//! Henry's Law supercritical auto-switch, and unified gamma-phi VLE K-value module.
//!
//! All binary parameters, critical temperatures, saturation pressures, and molar volumes
//! are caller-injected. Missing required pairs fail closed via [`SolverError`].

use std::error::Error;
use std::fmt;

/// Universal molar gas constant in J / (mol * K).
const GAS_CONSTANT_J_PER_MOL_K: f64 = 8.314_462_618;
/// Exact thermochemical calorie to Joule conversion factor.
const JOULES_PER_CAL: f64 = 4.184;
/// Exact Rankine-per-Kelvin temperature conversion factor.
const RANKINE_PER_KELVIN: f64 = 9.0 / 5.0;
/// Exact Pascal-per-kilopascal conversion factor.
const PA_PER_KPA: f64 = 1_000.0;
/// Exact Pascal-per-psia conversion factor.
const PA_PER_PSIA: f64 = 6_894.757_293_168_361;

/// Explicit 3-state provenance marker for binary interaction parameters and Henry pairs.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum BipProvenance {
    /// Pair parameter is populated from a measured or regressed non-zero value.
    MeasuredNonZero,
    /// Pair parameter is intentionally verified as zero.
    ExplicitZero,
    /// Pair parameter is absent from the database; lookup MUST fail closed.
    MissingNotInDb,
}

/// Explicit unit convention for the `b_ij` coefficient in the 5-parameter NRTL correlation.
///
/// ```text
/// tau_ij(T_K) = a_ij + b_eff / T_K + c_ij * ln(T_K) + d_ij * T_K
/// ```
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum TauEnergyUnit {
    /// `b_ij` is already in Kelvin (`b_eff = b_ij`).
    Kelvin,
    /// `b_ij` is in cal/mol (`b_eff = b_ij * 4.184 / R`).
    CalPerMol,
    /// `b_ij` is in J/mol (`b_eff = b_ij / R`).
    JPerMol,
}

impl TauEnergyUnit {
    /// Converts `b_ij` to Kelvin using the declared energy unit.
    #[inline]
    pub fn to_kelvin(self, b_value: f64) -> f64 {
        match self {
            Self::Kelvin => b_value,
            Self::CalPerMol => b_value * JOULES_PER_CAL / GAS_CONSTANT_J_PER_MOL_K,
            Self::JPerMol => b_value / GAS_CONSTANT_J_PER_MOL_K,
        }
    }
}

/// Explicit temperature unit convention for Henry's Law correlation evaluation.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum HenryTemperatureUnit {
    /// Evaluate `ln H(T) = A + B/T + C*ln(T) + D*T` with `T` in Kelvin.
    Kelvin,
    /// Evaluate `ln H(T) = A + B/T + C*ln(T) + D*T` with `T` in Rankine.
    Rankine,
}

impl HenryTemperatureUnit {
    /// Converts a temperature in Kelvin to the correlation's native unit.
    #[inline]
    pub fn from_kelvin(self, temperature_k: f64) -> f64 {
        match self {
            Self::Kelvin => temperature_k,
            Self::Rankine => temperature_k * RANKINE_PER_KELVIN,
        }
    }
}

/// Explicit pressure unit convention for Henry's Law correlation output.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum HenryPressureUnit {
    /// Output of `exp(ln H)` is already in Pascals.
    Pa,
    /// Output of `exp(ln H)` is in kilopascals.
    KPa,
    /// Output of `exp(ln H)` is in psia.
    Psia,
}

impl HenryPressureUnit {
    /// Returns the multiplicative factor to convert the declared pressure unit to Pascals.
    #[inline]
    pub fn pa_factor(self) -> f64 {
        match self {
            Self::Pa => 1.0,
            Self::KPa => PA_PER_KPA,
            Self::Psia => PA_PER_PSIA,
        }
    }
}

/// Solvent weighting rule for mixed-solvent Henry's Law constants.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum HenrySolventWeighting {
    /// Weight solvent contributions by solute-free mole fraction.
    MoleFraction,
    /// Weight solvent contributions by solute-free liquid molar volume fraction.
    VolumeFraction,
}

/// Typed, non-panicking error type for NRTL, Henry's Law, and gamma-phi VLE calculations.
#[derive(Debug, Clone, PartialEq)]
pub enum SolverError {
    /// Model was constructed with zero components.
    EmptySystem,
    /// Slice length does not match the model component count.
    DimensionMismatch {
        field: &'static str,
        expected: usize,
        actual: usize,
    },
    /// Required off-diagonal NRTL binary pair is absent or marked `MissingNotInDb`.
    MissingBip { i: usize, j: usize },
    /// Required Henry pair for a supercritical solute in an active solvent is absent or `MissingNotInDb`.
    MissingHenryConstant { solute: usize, solvent: usize },
    /// Temperature is non-positive or non-finite.
    InvalidTemperature { temperature_k: f64 },
    /// Pressure is non-positive or non-finite.
    InvalidPressure { pressure_pa: f64 },
    /// Mole fraction entry is negative or non-finite.
    InvalidComposition { index: usize, value: f64 },
    /// Sum of mole fractions is non-positive or non-finite.
    ZeroCompositionSum,
    /// Parameter value is non-finite or outside a physically valid domain.
    InvalidParameter {
        field: &'static str,
        i: usize,
        j: usize,
        value: f64,
    },
    /// Subcritical saturation pressure is non-positive or non-finite.
    InvalidVaporPressure { index: usize, value: f64 },
    /// Vapor-phase fugacity coefficient is non-positive or non-finite.
    InvalidVaporFugacity { index: usize, value: f64 },
    /// Saturation fugacity coefficient is non-positive or non-finite.
    InvalidSaturationFugacity { index: usize, value: f64 },
    /// Liquid molar volume is negative, non-finite, or missing when required.
    InvalidMolarVolume { index: usize, value: f64 },
    /// Supercritical Henry solute has no active non-Henry solvents for mixing.
    NoSolventsForHenry { solute: usize },
    /// Overflow, underflow, division by zero, or non-finite intermediate result.
    NumericalFailure { context: &'static str },
    /// Error propagated from a caller-provided vapor fugacity provider.
    VaporFugacityProviderError { message: String },
}

impl fmt::Display for SolverError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::EmptySystem => write!(f, "system must contain at least one component"),
            Self::DimensionMismatch {
                field,
                expected,
                actual,
            } => write!(
                f,
                "dimension mismatch for `{field}`: expected {expected}, got {actual}"
            ),
            Self::MissingBip { i, j } => {
                write!(f, "missing required NRTL BIP for pair ({i}, {j})")
            }
            Self::MissingHenryConstant { solute, solvent } => write!(
                f,
                "missing required Henry constant for solute {solute} in solvent {solvent}"
            ),
            Self::InvalidTemperature { temperature_k } => {
                write!(f, "invalid temperature {temperature_k} K (must be finite and > 0)")
            }
            Self::InvalidPressure { pressure_pa } => {
                write!(f, "invalid pressure {pressure_pa} Pa (must be finite and > 0)")
            }
            Self::InvalidComposition { index, value } => {
                write!(f, "invalid composition at index {index}: {value}")
            }
            Self::ZeroCompositionSum => write!(f, "composition sum must be finite and > 0"),
            Self::InvalidParameter {
                field,
                i,
                j,
                value,
            } => write!(f, "invalid parameter `{field}` for pair ({i}, {j}): {value}"),
            Self::InvalidVaporPressure { index, value } => {
                write!(f, "invalid saturation pressure at index {index}: {value} Pa")
            }
            Self::InvalidVaporFugacity { index, value } => {
                write!(f, "invalid vapor fugacity coefficient at index {index}: {value}")
            }
            Self::InvalidSaturationFugacity { index, value } => {
                write!(f, "invalid saturation fugacity coefficient at index {index}: {value}")
            }
            Self::InvalidMolarVolume { index, value } => {
                write!(f, "invalid liquid molar volume at index {index}: {value} m^3/mol")
            }
            Self::NoSolventsForHenry { solute } => {
                write!(f, "no active solvents available for Henry solute {solute}")
            }
            Self::NumericalFailure { context } => {
                write!(f, "numerical failure in {context}")
            }
            Self::VaporFugacityProviderError { message } => {
                write!(f, "vapor fugacity provider error: {message}")
            }
        }
    }
}

impl Error for SolverError {}

/// Directed 5-parameter NRTL interaction entry for pair `(i, j)`.
///
/// Correlations:
/// - `tau_ij(T_K) = a + b_eff / T_K + c * ln(T_K) + d * T_K`
/// - `alpha_ij(T_K) = alpha_0 + alpha_1 * T_K`
/// - `G_ij(T_K) = exp(-alpha_ij(T_K) * tau_ij(T_K))`
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct NrtlPairParams {
    pub a: f64,
    pub b: f64,
    pub c: f64,
    pub d: f64,
    pub alpha_0: f64,
    pub alpha_1: f64,
    pub b_unit: TauEnergyUnit,
    pub provenance: BipProvenance,
}

impl NrtlPairParams {
    /// Creates a verified `MissingNotInDb` sentinel entry.
    pub const fn missing() -> Self {
        Self {
            a: 0.0,
            b: 0.0,
            c: 0.0,
            d: 0.0,
            alpha_0: 0.0,
            alpha_1: 0.0,
            b_unit: TauEnergyUnit::Kelvin,
            provenance: BipProvenance::MissingNotInDb,
        }
    }

    /// Evaluates `(tau_ij, G_ij)` at `temperature_k`, failing closed on `MissingNotInDb`.
    pub fn evaluate(&self, i: usize, j: usize, temperature_k: f64) -> Result<(f64, f64), SolverError> {
        if self.provenance == BipProvenance::MissingNotInDb {
            return Err(SolverError::MissingBip { i, j });
        }
        validate_temperature(temperature_k)?;

        let b_eff = self.b_unit.to_kelvin(self.b);
        let tau = self.a + b_eff / temperature_k + self.c * temperature_k.ln() + self.d * temperature_k;
        if !tau.is_finite() {
            return Err(SolverError::InvalidParameter {
                field: "tau_ij",
                i,
                j,
                value: tau,
            });
        }

        let alpha = self.alpha_0 + self.alpha_1 * temperature_k;
        if !alpha.is_finite() {
            return Err(SolverError::InvalidParameter {
                field: "alpha_ij",
                i,
                j,
                value: alpha,
            });
        }

        let g = (-alpha * tau).exp();
        if !g.is_finite() {
            return Err(SolverError::NumericalFailure {
                context: "exp(-alpha_ij * tau_ij)",
            });
        }

        Ok((tau, g))
    }
}

/// Directed temperature-dependent Henry's Law entry for `(solute, solvent)`.
///
/// Correlation in the declared units:
/// ```text
/// ln H_{i,s}(T_native) = a + b / T_native + c * ln(T_native) + d * T_native
/// ```
/// converted to Pascals upon evaluation.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct HenryPairParams {
    pub a: f64,
    pub b: f64,
    pub c: f64,
    pub d: f64,
    pub temp_unit: HenryTemperatureUnit,
    pub pressure_unit: HenryPressureUnit,
    pub provenance: BipProvenance,
}

impl HenryPairParams {
    /// Creates a verified `MissingNotInDb` sentinel entry.
    pub const fn missing() -> Self {
        Self {
            a: 0.0,
            b: 0.0,
            c: 0.0,
            d: 0.0,
            temp_unit: HenryTemperatureUnit::Kelvin,
            pressure_unit: HenryPressureUnit::Pa,
            provenance: BipProvenance::MissingNotInDb,
        }
    }

    /// Evaluates `ln(H_{i,s} [Pa])` at `temperature_k`, failing closed on `MissingNotInDb`.
    pub fn ln_h_pa(&self, solute: usize, solvent: usize, temperature_k: f64) -> Result<f64, SolverError> {
        if self.provenance == BipProvenance::MissingNotInDb {
            return Err(SolverError::MissingHenryConstant { solute, solvent });
        }
        validate_temperature(temperature_k)?;

        let t_native = self.temp_unit.from_kelvin(temperature_k);
        if t_native <= 0.0 || !t_native.is_finite() {
            return Err(SolverError::InvalidTemperature { temperature_k });
        }

        let ln_h_native = self.a + self.b / t_native + self.c * t_native.ln() + self.d * t_native;
        let ln_h_pa = ln_h_native + self.pressure_unit.pa_factor().ln();
        if !ln_h_pa.is_finite() {
            return Err(SolverError::InvalidParameter {
                field: "ln_h_pa",
                i: solute,
                j: solvent,
                value: ln_h_pa,
            });
        }

        Ok(ln_h_pa)
    }
}

/// Pure-component metadata required for supercritical Henry auto-switch and Poynting factors.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct ComponentProps {
    /// Component critical temperature in Kelvin.
    pub tc_k: f64,
    /// Optional liquid molar volume in m^3 / mol for Poynting and volume-fraction weighting.
    pub liquid_molar_volume_m3_per_mol: Option<f64>,
    /// Optional reference pressure in Pa for the supercritical Henry Poynting factor.
    /// When `None`, the supercritical Poynting factor evaluates to `1.0`.
    pub henry_ref_pressure_pa: Option<f64>,
}

/// Trait abstracting vapor-phase fugacity coefficients `phi_hat_i^V(T, P, y)`.
pub trait VaporFugacityProvider {
    /// Writes `ln(phi_hat_i^V)` into `out` for all components at `(temperature_k, pressure_pa, y)`.
    fn ln_phi_vapor(
        &self,
        temperature_k: f64,
        pressure_pa: f64,
        y: &[f64],
        out: &mut [f64],
    ) -> Result<(), SolverError>;
}

/// Ideal-gas vapor fugacity provider (`phi_hat_i^V = 1.0`, `ln phi_hat_i^V = 0.0`).
#[derive(Debug, Clone, Copy, Default)]
pub struct IdealGasVapor;

impl VaporFugacityProvider for IdealGasVapor {
    fn ln_phi_vapor(
        &self,
        temperature_k: f64,
        pressure_pa: f64,
        y: &[f64],
        out: &mut [f64],
    ) -> Result<(), SolverError> {
        validate_temperature(temperature_k)?;
        validate_pressure(pressure_pa)?;
        if y.len() != out.len() {
            return Err(SolverError::DimensionMismatch {
                field: "ln_phi_vapor.out",
                expected: y.len(),
                actual: out.len(),
            });
        }
        for val in out.iter_mut() {
            *val = 0.0;
        }
        Ok(())
    }
}

/// Closure-backed adapter enabling cubic EOS providers (e.g. SRK `ln_phi`) without external crates.
pub struct ClosureVaporFugacity<F> {
    provider: F,
}

impl<F> ClosureVaporFugacity<F>
where
    F: Fn(f64, f64, &[f64], &mut [f64]) -> Result<(), String>,
{
    /// Wraps a caller-supplied `ln_phi(T_K, P_Pa, y, out)` callback as a [`VaporFugacityProvider`].
    pub fn new(provider: F) -> Self {
        Self { provider }
    }
}

impl<F> VaporFugacityProvider for ClosureVaporFugacity<F>
where
    F: Fn(f64, f64, &[f64], &mut [f64]) -> Result<(), String>,
{
    fn ln_phi_vapor(
        &self,
        temperature_k: f64,
        pressure_pa: f64,
        y: &[f64],
        out: &mut [f64],
    ) -> Result<(), SolverError> {
        validate_temperature(temperature_k)?;
        validate_pressure(pressure_pa)?;
        if y.len() != out.len() {
            return Err(SolverError::DimensionMismatch {
                field: "ln_phi_vapor.out",
                expected: y.len(),
                actual: out.len(),
            });
        }
        (self.provider)(temperature_k, pressure_pa, y, out)
            .map_err(|message| SolverError::VaporFugacityProviderError { message })
    }
}

/// Optional per-component liquid reference inputs for a unified gamma-phi evaluation.
#[derive(Debug, Clone, Copy)]
pub struct VleReferenceInputs<'a> {
    /// Pure-component saturation pressures `P_i^sat(T)` in Pa (required for subcritical species).
    pub p_sat_pa: &'a [f64],
    /// Optional pure-component saturation fugacity coefficients `phi_i^sat(T)`. Defaults to `1.0`.
    pub phi_sat: Option<&'a [f64]>,
    /// Whether to apply Poynting correction factors using `ComponentProps::liquid_molar_volume_m3_per_mol`.
    pub enable_poynting: bool,
}

/// Result of a unified gamma-phi K-value evaluation at `(T, P, x, y)`.
#[derive(Debug, Clone, PartialEq)]
pub struct GammaPhiEvaluation {
    /// Equilibrium ratios `K_i = y_i / x_i`.
    pub k_values: Vec<f64>,
    /// Natural logarithms `ln K_i`.
    pub ln_k_values: Vec<f64>,
    /// Symmetric NRTL activity coefficients `gamma_i` (or unsymmetric `gamma_i*` for Henry species).
    pub gamma_effective: Vec<f64>,
    /// Whether each component switched to Henry's Law (`T > Tc_i` with populated Henry data).
    pub is_henry_component: Vec<bool>,
}

/// Complete multicomponent NRTL + Henry's Law + gamma-phi VLE model.
#[derive(Debug, Clone)]
pub struct NrtlGammaPhiModel {
    n_components: usize,
    components: Vec<ComponentProps>,
    /// Row-major `n x n` matrix of directed NRTL pair parameters `(i, j)`.
    nrtl_pairs: Vec<Option<NrtlPairParams>>,
    /// Row-major `n x n` matrix of directed Henry pair parameters `(solute, solvent)`.
    henry_pairs: Vec<Option<HenryPairParams>>,
    solvent_weighting: HenrySolventWeighting,
}

impl NrtlGammaPhiModel {
    /// Creates a new model with all off-diagonal BIPs initialized as absent (`None`, failing closed).
    pub fn new(
        components: Vec<ComponentProps>,
        solvent_weighting: HenrySolventWeighting,
    ) -> Result<Self, SolverError> {
        let n_components = components.len();
        if n_components == 0 {
            return Err(SolverError::EmptySystem);
        }
        let matrix_len = n_components
            .checked_mul(n_components)
            .ok_or(SolverError::NumericalFailure {
                context: "n_components * n_components overflow",
            })?;
        Ok(Self {
            n_components,
            components,
            nrtl_pairs: vec![None; matrix_len],
            henry_pairs: vec![None; matrix_len],
            solvent_weighting,
        })
    }

    /// Returns the number of components in the model.
    #[inline]
    pub fn n_components(&self) -> usize {
        self.n_components
    }

    /// Registers a directed NRTL pair parameter for `(i, j)`.
    pub fn set_nrtl_pair(
        &mut self,
        i: usize,
        j: usize,
        params: NrtlPairParams,
    ) -> Result<(), SolverError> {
        let idx = self.flat_index(i, j, "nrtl_pairs")?;
        let len = self.nrtl_pairs.len();
        let slot = self
            .nrtl_pairs
            .get_mut(idx)
            .ok_or(SolverError::DimensionMismatch {
                field: "nrtl_pairs",
                expected: len,
                actual: idx,
            })?;
        *slot = Some(params);
        Ok(())
    }

    /// Registers a directed Henry pair parameter for `(solute, solvent)`.
    pub fn set_henry_pair(
        &mut self,
        solute: usize,
        solvent: usize,
        params: HenryPairParams,
    ) -> Result<(), SolverError> {
        let idx = self.flat_index(solute, solvent, "henry_pairs")?;
        let len = self.henry_pairs.len();
        let slot = self
            .henry_pairs
            .get_mut(idx)
            .ok_or(SolverError::DimensionMismatch {
                field: "henry_pairs",
                expected: len,
                actual: idx,
            })?;
        *slot = Some(params);
        Ok(())
    }

    /// Returns `true` if component `i` has at least one populated non-missing Henry pair.
    pub fn has_henry_data(&self, solute: usize) -> Result<bool, SolverError> {
        if solute >= self.n_components {
            return Err(SolverError::DimensionMismatch {
                field: "solute",
                expected: self.n_components,
                actual: solute,
            });
        }
        for solvent in 0..self.n_components {
            if solvent == solute {
                continue;
            }
            let idx = self.flat_index(solute, solvent, "henry_pairs")?;
            if let Some(Some(entry)) = self.henry_pairs.get(idx) {
                if entry.provenance != BipProvenance::MissingNotInDb {
                    return Ok(true);
                }
            }
        }
        Ok(false)
    }

    /// Determines whether component `i` auto-switches to Henry's Law at `temperature_k`.
    pub fn is_supercritical_henry(
        &self,
        component: usize,
        temperature_k: f64,
    ) -> Result<bool, SolverError> {
        validate_temperature(temperature_k)?;
        let props = self
            .components
            .get(component)
            .ok_or(SolverError::DimensionMismatch {
                field: "components",
                expected: self.n_components,
                actual: component,
            })?;
        if !props.tc_k.is_finite() || props.tc_k <= 0.0 {
            return Err(SolverError::InvalidParameter {
                field: "tc_k",
                i: component,
                j: component,
                value: props.tc_k,
            });
        }
        if temperature_k > props.tc_k {
            self.has_henry_data(component)
        } else {
            Ok(false)
        }
    }

    /// Computes symmetric multicomponent NRTL `ln(gamma_i)` into `out` at `(temperature_k, x)`.
    pub fn ln_gamma_nrtl(
        &self,
        temperature_k: f64,
        x: &[f64],
        out: &mut [f64],
    ) -> Result<(), SolverError> {
        validate_temperature(temperature_k)?;
        let x_norm = normalize_composition(x, self.n_components, "x")?;
        if out.len() != self.n_components {
            return Err(SolverError::DimensionMismatch {
                field: "ln_gamma_nrtl.out",
                expected: self.n_components,
                actual: out.len(),
            });
        }
        let (tau, g) = self.evaluate_nrtl_matrices(temperature_k)?;
        self.compute_ln_gamma_from_matrices(&tau, &g, &x_norm, out)
    }

    /// Computes `ln(H_{solute,mix} [Pa])` using the configured solvent-weighting rule.
    pub fn ln_henry_mix_pa(
        &self,
        solute: usize,
        temperature_k: f64,
        x_norm: &[f64],
        is_henry: &[bool],
    ) -> Result<f64, SolverError> {
        validate_temperature(temperature_k)?;
        let weights = self.compute_solvent_weights(solute, x_norm, is_henry)?;
        let mut ln_h_mix = 0.0;
        for (solvent, &w_s) in weights.iter().enumerate() {
            if solvent == solute || w_s <= 0.0 {
                continue;
            }
            let idx = self.flat_index(solute, solvent, "henry_pairs")?;
            let entry = self
                .henry_pairs
                .get(idx)
                .and_then(|opt| opt.as_ref())
                .ok_or(SolverError::MissingHenryConstant { solute, solvent })?;
            let ln_h_s = entry.ln_h_pa(solute, solvent, temperature_k)?;
            ln_h_mix += w_s * ln_h_s;
        }
        if !ln_h_mix.is_finite() {
            return Err(SolverError::NumericalFailure {
                context: "ln_henry_mix_pa accumulation",
            });
        }
        Ok(ln_h_mix)
    }

    /// Evaluates unified gamma-phi equilibrium ratios `K_i` and `ln K_i` at `(T, P, x, y)`.
    pub fn evaluate_k_values<V: VaporFugacityProvider>(
        &self,
        temperature_k: f64,
        pressure_pa: f64,
        x: &[f64],
        y: &[f64],
        refs: VleReferenceInputs<'_>,
        vapor_provider: &V,
    ) -> Result<GammaPhiEvaluation, SolverError> {
        validate_temperature(temperature_k)?;
        validate_pressure(pressure_pa)?;
        let x_norm = normalize_composition(x, self.n_components, "x")?;
        let y_norm = normalize_composition(y, self.n_components, "y")?;
        if refs.p_sat_pa.len() != self.n_components {
            return Err(SolverError::DimensionMismatch {
                field: "p_sat_pa",
                expected: self.n_components,
                actual: refs.p_sat_pa.len(),
            });
        }
        if let Some(phi_sat) = refs.phi_sat {
            if phi_sat.len() != self.n_components {
                return Err(SolverError::DimensionMismatch {
                    field: "phi_sat",
                    expected: self.n_components,
                    actual: phi_sat.len(),
                });
            }
        }

        let (tau, g) = self.evaluate_nrtl_matrices(temperature_k)?;
        let mut ln_gamma_sym = vec![0.0; self.n_components];
        self.compute_ln_gamma_from_matrices(&tau, &g, &x_norm, &mut ln_gamma_sym)?;

        let mut ln_phi_v = vec![0.0; self.n_components];
        vapor_provider.ln_phi_vapor(temperature_k, pressure_pa, &y_norm, &mut ln_phi_v)?;

        let mut is_henry = Vec::with_capacity(self.n_components);
        for i in 0..self.n_components {
            is_henry.push(self.is_supercritical_henry(i, temperature_k)?);
        }

        let mut k_values = Vec::with_capacity(self.n_components);
        let mut ln_k_values = Vec::with_capacity(self.n_components);
        let mut gamma_effective = Vec::with_capacity(self.n_components);
        let mut ln_gamma_inf_buf = vec![0.0; self.n_components];

        for i in 0..self.n_components {
            let ln_phi_vi = *ln_phi_v.get(i).ok_or(SolverError::DimensionMismatch {
                field: "ln_phi_v",
                expected: self.n_components,
                actual: i,
            })?;
            if !ln_phi_vi.is_finite() {
                return Err(SolverError::InvalidVaporFugacity {
                    index: i,
                    value: ln_phi_vi.exp(),
                });
            }

            let ln_gamma_i = *ln_gamma_sym.get(i).ok_or(SolverError::DimensionMismatch {
                field: "ln_gamma_sym",
                expected: self.n_components,
                actual: i,
            })?;
            let henry_flag = *is_henry.get(i).ok_or(SolverError::DimensionMismatch {
                field: "is_henry",
                expected: self.n_components,
                actual: i,
            })?;

            let (ln_k_i, ln_gamma_eff_i) = if henry_flag {
                let solvent_mole_fracs = self.compute_solvent_mole_fractions(i, &x_norm, &is_henry)?;
                self.compute_ln_gamma_from_matrices(
                    &tau,
                    &g,
                    &solvent_mole_fracs,
                    &mut ln_gamma_inf_buf,
                )?;
                let ln_gamma_inf_i = *ln_gamma_inf_buf
                    .get(i)
                    .ok_or(SolverError::DimensionMismatch {
                        field: "ln_gamma_inf_buf",
                        expected: self.n_components,
                        actual: i,
                    })?;
                let ln_gamma_star = ln_gamma_i - ln_gamma_inf_i;
                let ln_h_mix = self.ln_henry_mix_pa(i, temperature_k, &x_norm, &is_henry)?;
                let ln_poynting = self.compute_ln_poynting_henry(
                    i,
                    temperature_k,
                    pressure_pa,
                    refs.enable_poynting,
                )?;
                let ln_k = ln_gamma_star + ln_h_mix + ln_poynting - ln_phi_vi - pressure_pa.ln();
                (ln_k, ln_gamma_star)
            } else {
                let p_sat = *refs.p_sat_pa.get(i).ok_or(SolverError::DimensionMismatch {
                    field: "p_sat_pa",
                    expected: self.n_components,
                    actual: i,
                })?;
                if p_sat <= 0.0 || !p_sat.is_finite() {
                    return Err(SolverError::InvalidVaporPressure {
                        index: i,
                        value: p_sat,
                    });
                }
                let ln_phi_sat = match refs.phi_sat {
                    Some(slice) => {
                        let phi = *slice.get(i).ok_or(SolverError::DimensionMismatch {
                            field: "phi_sat",
                            expected: self.n_components,
                            actual: i,
                        })?;
                        if phi <= 0.0 || !phi.is_finite() {
                            return Err(SolverError::InvalidSaturationFugacity {
                                index: i,
                                value: phi,
                            });
                        }
                        phi.ln()
                    }
                    None => 0.0,
                };
                let ln_poynting = self.compute_ln_poynting_subcritical(
                    i,
                    temperature_k,
                    pressure_pa,
                    p_sat,
                    refs.enable_poynting,
                )?;
                let ln_k = ln_gamma_i + p_sat.ln() + ln_phi_sat + ln_poynting
                    - ln_phi_vi
                    - pressure_pa.ln();
                (ln_k, ln_gamma_i)
            };

            let k_i = ln_k_i.exp();
            let gamma_i = ln_gamma_eff_i.exp();
            if !ln_k_i.is_finite() || !k_i.is_finite() || !gamma_i.is_finite() {
                return Err(SolverError::NumericalFailure {
                    context: "unified gamma-phi K-value exponentiation",
                });
            }

            ln_k_values.push(ln_k_i);
            k_values.push(k_i);
            gamma_effective.push(gamma_i);
        }

        Ok(GammaPhiEvaluation {
            k_values,
            ln_k_values,
            gamma_effective,
            is_henry_component: is_henry,
        })
    }

    /// Returns a closure directly consumable by `flash_tp` and MESH column solvers.
    #[allow(clippy::type_complexity)]
    pub fn k_value_closure<'a, V: VaporFugacityProvider>(
        &'a self,
        vapor_provider: &'a V,
    ) -> impl Fn(f64, f64, &[f64], &[f64], VleReferenceInputs<'_>) -> Result<Vec<f64>, SolverError> + 'a
    {
        move |t_k, p_pa, x, y, refs| {
            self.evaluate_k_values(t_k, p_pa, x, y, refs, vapor_provider)
                .map(|eval| eval.k_values)
        }
    }

    fn flat_index(&self, i: usize, j: usize, field: &'static str) -> Result<usize, SolverError> {
        if i >= self.n_components || j >= self.n_components {
            return Err(SolverError::DimensionMismatch {
                field,
                expected: self.n_components,
                actual: i.max(j),
            });
        }
        i.checked_mul(self.n_components)
            .and_then(|row| row.checked_add(j))
            .ok_or(SolverError::NumericalFailure {
                context: "matrix index overflow",
            })
    }

    fn evaluate_nrtl_matrices(&self, temperature_k: f64) -> Result<(Vec<f64>, Vec<f64>), SolverError> {
        let len = self.nrtl_pairs.len();
        let mut tau = vec![0.0; len];
        let mut g = vec![1.0; len];
        for i in 0..self.n_components {
            for j in 0..self.n_components {
                if i == j {
                    continue;
                }
                let idx = self.flat_index(i, j, "nrtl_pairs")?;
                let pair = self
                    .nrtl_pairs
                    .get(idx)
                    .and_then(|opt| opt.as_ref())
                    .ok_or(SolverError::MissingBip { i, j })?;
                let (tau_ij, g_ij) = pair.evaluate(i, j, temperature_k)?;
                if let Some(t_slot) = tau.get_mut(idx) {
                    *t_slot = tau_ij;
                }
                if let Some(g_slot) = g.get_mut(idx) {
                    *g_slot = g_ij;
                }
            }
        }
        Ok((tau, g))
    }

    fn compute_ln_gamma_from_matrices(
        &self,
        tau: &[f64],
        g: &[f64],
        x_norm: &[f64],
        out: &mut [f64],
    ) -> Result<(), SolverError> {
        let n = self.n_components;
        let mut denom = vec![0.0; n];
        let mut numer = vec![0.0; n];

        for j in 0..n {
            let mut sum_g = 0.0;
            let mut sum_tg = 0.0;
            for k in 0..n {
                let x_k = *x_norm.get(k).ok_or(SolverError::DimensionMismatch {
                    field: "x_norm",
                    expected: n,
                    actual: k,
                })?;
                let idx = self.flat_index(k, j, "nrtl_matrix")?;
                let g_kj = *g.get(idx).ok_or(SolverError::DimensionMismatch {
                    field: "g",
                    expected: g.len(),
                    actual: idx,
                })?;
                let tau_kj = *tau.get(idx).ok_or(SolverError::DimensionMismatch {
                    field: "tau",
                    expected: tau.len(),
                    actual: idx,
                })?;
                sum_g += x_k * g_kj;
                sum_tg += x_k * tau_kj * g_kj;
            }
            if sum_g <= 0.0 || !sum_g.is_finite() || !sum_tg.is_finite() {
                return Err(SolverError::NumericalFailure {
                    context: "NRTL denominator sum_k x_k G_kj",
                });
            }
            if let Some(d_slot) = denom.get_mut(j) {
                *d_slot = sum_g;
            }
            if let Some(n_slot) = numer.get_mut(j) {
                *n_slot = sum_tg;
            }
        }

        for i in 0..n {
            let d_i = *denom.get(i).ok_or(SolverError::DimensionMismatch {
                field: "denom",
                expected: n,
                actual: i,
            })?;
            let n_i = *numer.get(i).ok_or(SolverError::DimensionMismatch {
                field: "numer",
                expected: n,
                actual: i,
            })?;
            let mut term2 = 0.0;
            for j in 0..n {
                let x_j = *x_norm.get(j).ok_or(SolverError::DimensionMismatch {
                    field: "x_norm",
                    expected: n,
                    actual: j,
                })?;
                let d_j = *denom.get(j).ok_or(SolverError::DimensionMismatch {
                    field: "denom",
                    expected: n,
                    actual: j,
                })?;
                let n_j = *numer.get(j).ok_or(SolverError::DimensionMismatch {
                    field: "numer",
                    expected: n,
                    actual: j,
                })?;
                let idx = self.flat_index(i, j, "nrtl_matrix")?;
                let g_ij = *g.get(idx).ok_or(SolverError::DimensionMismatch {
                    field: "g",
                    expected: g.len(),
                    actual: idx,
                })?;
                let tau_ij = *tau.get(idx).ok_or(SolverError::DimensionMismatch {
                    field: "tau",
                    expected: tau.len(),
                    actual: idx,
                })?;
                term2 += (x_j * g_ij / d_j) * (tau_ij - n_j / d_j);
            }
            let ln_gamma_i = n_i / d_i + term2;
            if !ln_gamma_i.is_finite() {
                return Err(SolverError::NumericalFailure {
                    context: "NRTL ln(gamma_i)",
                });
            }
            let out_slot = out.get_mut(i).ok_or(SolverError::DimensionMismatch {
                field: "ln_gamma.out",
                expected: n,
                actual: i,
            })?;
            *out_slot = ln_gamma_i;
        }
        Ok(())
    }

    fn compute_solvent_mole_fractions(
        &self,
        solute: usize,
        x_norm: &[f64],
        is_henry: &[bool],
    ) -> Result<Vec<f64>, SolverError> {
        let mut weights = vec![0.0; self.n_components];
        let mut sum = 0.0;
        for s in 0..self.n_components {
            if s == solute {
                continue;
            }
            let s_is_henry = *is_henry.get(s).ok_or(SolverError::DimensionMismatch {
                field: "is_henry",
                expected: self.n_components,
                actual: s,
            })?;
            if s_is_henry {
                continue;
            }
            let x_s = *x_norm.get(s).ok_or(SolverError::DimensionMismatch {
                field: "x_norm",
                expected: self.n_components,
                actual: s,
            })?;
            if x_s > 0.0 {
                if let Some(slot) = weights.get_mut(s) {
                    *slot = x_s;
                }
                sum += x_s;
            }
        }
        if sum <= 0.0 || !sum.is_finite() {
            return Err(SolverError::NoSolventsForHenry { solute });
        }
        for w in weights.iter_mut() {
            *w /= sum;
        }
        Ok(weights)
    }

    fn compute_solvent_weights(
        &self,
        solute: usize,
        x_norm: &[f64],
        is_henry: &[bool],
    ) -> Result<Vec<f64>, SolverError> {
        let mut weights = self.compute_solvent_mole_fractions(solute, x_norm, is_henry)?;
        if self.solvent_weighting == HenrySolventWeighting::MoleFraction {
            return Ok(weights);
        }

        let mut vol_sum = 0.0;
        for (s, w_s) in weights.iter_mut().enumerate() {
            if *w_s <= 0.0 {
                continue;
            }
            let props = self
                .components
                .get(s)
                .ok_or(SolverError::DimensionMismatch {
                    field: "components",
                    expected: self.n_components,
                    actual: s,
                })?;
            let v_m = props
                .liquid_molar_volume_m3_per_mol
                .ok_or(SolverError::InvalidMolarVolume {
                    index: s,
                    value: f64::NAN,
                })?;
            if v_m <= 0.0 || !v_m.is_finite() {
                return Err(SolverError::InvalidMolarVolume {
                    index: s,
                    value: v_m,
                });
            }
            *w_s *= v_m;
            vol_sum += *w_s;
        }
        if vol_sum <= 0.0 || !vol_sum.is_finite() {
            return Err(SolverError::NoSolventsForHenry { solute });
        }
        for w_s in weights.iter_mut() {
            *w_s /= vol_sum;
        }
        Ok(weights)
    }

    fn compute_ln_poynting_subcritical(
        &self,
        index: usize,
        temperature_k: f64,
        pressure_pa: f64,
        p_sat_pa: f64,
        enable: bool,
    ) -> Result<f64, SolverError> {
        if !enable {
            return Ok(0.0);
        }
        let props = self
            .components
            .get(index)
            .ok_or(SolverError::DimensionMismatch {
                field: "components",
                expected: self.n_components,
                actual: index,
            })?;
        match props.liquid_molar_volume_m3_per_mol {
            Some(v_m) => {
                if v_m < 0.0 || !v_m.is_finite() {
                    return Err(SolverError::InvalidMolarVolume { index, value: v_m });
                }
                let val = v_m * (pressure_pa - p_sat_pa) / (GAS_CONSTANT_J_PER_MOL_K * temperature_k);
                if !val.is_finite() {
                    return Err(SolverError::NumericalFailure {
                        context: "subcritical Poynting factor",
                    });
                }
                Ok(val)
            }
            None => Ok(0.0),
        }
    }

    fn compute_ln_poynting_henry(
        &self,
        index: usize,
        temperature_k: f64,
        pressure_pa: f64,
        enable: bool,
    ) -> Result<f64, SolverError> {
        if !enable {
            return Ok(0.0);
        }
        let props = self
            .components
            .get(index)
            .ok_or(SolverError::DimensionMismatch {
                field: "components",
                expected: self.n_components,
                actual: index,
            })?;
        match (props.liquid_molar_volume_m3_per_mol, props.henry_ref_pressure_pa) {
            (Some(v_m), Some(p_ref)) => {
                if v_m < 0.0 || !v_m.is_finite() {
                    return Err(SolverError::InvalidMolarVolume { index, value: v_m });
                }
                if !p_ref.is_finite() || p_ref < 0.0 {
                    return Err(SolverError::InvalidPressure { pressure_pa: p_ref });
                }
                let val = v_m * (pressure_pa - p_ref) / (GAS_CONSTANT_J_PER_MOL_K * temperature_k);
                if !val.is_finite() {
                    return Err(SolverError::NumericalFailure {
                        context: "supercritical Henry Poynting factor",
                    });
                }
                Ok(val)
            }
            _ => Ok(0.0),
        }
    }
}

fn validate_temperature(temperature_k: f64) -> Result<(), SolverError> {
    if temperature_k <= 0.0 || !temperature_k.is_finite() {
        return Err(SolverError::InvalidTemperature { temperature_k });
    }
    Ok(())
}

fn validate_pressure(pressure_pa: f64) -> Result<(), SolverError> {
    if pressure_pa <= 0.0 || !pressure_pa.is_finite() {
        return Err(SolverError::InvalidPressure { pressure_pa });
    }
    Ok(())
}

fn normalize_composition(
    x: &[f64],
    expected: usize,
    field: &'static str,
) -> Result<Vec<f64>, SolverError> {
    if x.len() != expected {
        return Err(SolverError::DimensionMismatch {
            field,
            expected,
            actual: x.len(),
        });
    }
    let mut sum = 0.0;
    for (index, &val) in x.iter().enumerate() {
        if val < 0.0 || !val.is_finite() {
            return Err(SolverError::InvalidComposition { index, value: val });
        }
        sum += val;
    }
    if sum <= 0.0 || !sum.is_finite() {
        return Err(SolverError::ZeroCompositionSum);
    }
    Ok(x.iter().map(|&v| v / sum).collect())
}

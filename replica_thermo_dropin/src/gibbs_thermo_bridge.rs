#![deny(clippy::unwrap_used, clippy::expect_used, clippy::indexing_slicing)]

use std::error::Error;
use std::fmt;

/// Universal molar gas constant [J / (mol * K)] (CODATA 2018 exact).
pub const R_J_PER_MOL_K: f64 = 8.314_462_618;

/// Standard reference temperature [K] (25.0 C).
pub const T_REF_K: f64 = 298.15;

/// Standard reference pressure [Pa] (1.0 atm).
pub const P_REF_PA: f64 = 101_325.0;

/// Unified fallible error type for thermodynamic bridge evaluations.
#[derive(Debug, Clone, PartialEq)]
pub enum SolverError {
    InvalidInput(String),
    DimensionMismatch {
        expected: usize,
        actual: usize,
        context: &'static str,
    },
    NonFiniteValue {
        context: &'static str,
    },
    NonPositiveValue {
        context: &'static str,
        value: f64,
    },
    NegativeValue {
        context: &'static str,
        value: f64,
    },
    IndexOutOfBounds {
        index: usize,
        len: usize,
        context: &'static str,
    },
    ThermoModelFailure(String),
}

impl fmt::Display for SolverError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::InvalidInput(msg) => write!(f, "invalid input: {msg}"),
            Self::DimensionMismatch {
                expected,
                actual,
                context,
            } => write!(
                f,
                "dimension mismatch in {context}: expected {expected}, got {actual}"
            ),
            Self::NonFiniteValue { context } => {
                write!(f, "non-finite value encountered in {context}")
            }
            Self::NonPositiveValue { context, value } => {
                write!(f, "expected strictly positive value in {context}, got {value}")
            }
            Self::NegativeValue { context, value } => {
                write!(f, "expected non-negative value in {context}, got {value}")
            }
            Self::IndexOutOfBounds {
                index,
                len,
                context,
            } => write!(
                f,
                "index out of bounds in {context}: index {index}, len {len}"
            ),
            Self::ThermoModelFailure(msg) => write!(f, "thermo model failure: {msg}"),
        }
    }
}

impl Error for SolverError {}

#[inline]
fn check_finite(value: f64, context: &'static str) -> Result<f64, SolverError> {
    if value.is_finite() {
        Ok(value)
    } else {
        Err(SolverError::NonFiniteValue { context })
    }
}

#[inline]
fn check_positive(value: f64, context: &'static str) -> Result<f64, SolverError> {
    let v = check_finite(value, context)?;
    if v > 0.0 {
        Ok(v)
    } else {
        Err(SolverError::NonPositiveValue { context, value: v })
    }
}

#[inline]
fn check_non_negative(value: f64, context: &'static str) -> Result<f64, SolverError> {
    let v = check_finite(value, context)?;
    if v >= 0.0 {
        Ok(v)
    } else {
        Err(SolverError::NegativeValue { context, value: v })
    }
}

/// Ideal-gas molar heat capacity polynomial:
/// Cp_ig(T) = c0 + c1*T + c2*T^2 + c3*T^3 + c4*T^4 [J / (mol * K)], T in K.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct IdealGasCpPoly {
    coeffs: [f64; 5],
}

impl IdealGasCpPoly {
    /// Constructs a validated ideal-gas Cp polynomial from caller-supplied coefficients.
    pub fn new(coeffs: [f64; 5]) -> Result<Self, SolverError> {
        for c in coeffs {
            check_finite(c, "IdealGasCpPoly::coeffs")?;
        }
        Ok(Self { coeffs })
    }

    /// Returns the raw polynomial coefficients `[c0, c1, c2, c3, c4]`.
    pub fn coeffs(&self) -> &[f64; 5] {
        &self.coeffs
    }

    /// Evaluates Cp_ig(T) [J / (mol * K)] at temperature `t_k` [K].
    pub fn eval(&self, t_k: f64) -> Result<f64, SolverError> {
        let t = check_positive(t_k, "IdealGasCpPoly::eval(t_k)")?;
        let [c0, c1, c2, c3, c4] = self.coeffs;
        let cp = (((c4 * t + c3) * t + c2) * t + c1) * t + c0;
        check_finite(cp, "IdealGasCpPoly::eval(result)")
    }

    /// Analytical integral of Cp_ig(T') dT' from `t0_k` to `t_k` [J / mol].
    pub fn integral_dt(&self, t0_k: f64, t_k: f64) -> Result<f64, SolverError> {
        let t0 = check_positive(t0_k, "IdealGasCpPoly::integral_dt(t0_k)")?;
        let t = check_positive(t_k, "IdealGasCpPoly::integral_dt(t_k)")?;
        let [c0, c1, c2, c3, c4] = self.coeffs;

        let t0_2 = t0 * t0;
        let t0_3 = t0_2 * t0;
        let t0_4 = t0_3 * t0;
        let t0_5 = t0_4 * t0;

        let t_2 = t * t;
        let t_3 = t_2 * t;
        let t_4 = t_3 * t;
        let t_5 = t_4 * t;

        let res = c0 * (t - t0)
            + 0.5 * c1 * (t_2 - t0_2)
            + (c2 / 3.0) * (t_3 - t0_3)
            + 0.25 * c3 * (t_4 - t0_4)
            + 0.2 * c4 * (t_5 - t0_5);
        check_finite(res, "IdealGasCpPoly::integral_dt(result)")
    }

    /// Analytical integral of (Cp_ig(T') / T') dT' from `t0_k` to `t_k` [J / (mol * K)].
    pub fn integral_over_t_dt(&self, t0_k: f64, t_k: f64) -> Result<f64, SolverError> {
        let t0 = check_positive(t0_k, "IdealGasCpPoly::integral_over_t_dt(t0_k)")?;
        let t = check_positive(t_k, "IdealGasCpPoly::integral_over_t_dt(t_k)")?;
        let [c0, c1, c2, c3, c4] = self.coeffs;

        let t0_2 = t0 * t0;
        let t0_3 = t0_2 * t0;
        let t0_4 = t0_3 * t0;

        let t_2 = t * t;
        let t_3 = t_2 * t;
        let t_4 = t_3 * t;

        let res = c0 * (t / t0).ln()
            + c1 * (t - t0)
            + 0.5 * c2 * (t_2 - t0_2)
            + (c3 / 3.0) * (t_3 - t0_3)
            + 0.25 * c4 * (t_4 - t0_4);
        check_finite(res, "IdealGasCpPoly::integral_over_t_dt(result)")
    }
}

/// Caller-injected thermodynamic parameters for a single species at 298.15 K, 1 atm.
#[derive(Debug, Clone, PartialEq)]
pub struct GibbsSpeciesParams {
    pub name: String,
    pub dhf_298_j_per_mol: f64,
    pub dgf_298_j_per_mol: f64,
    pub cp_ig: IdealGasCpPoly,
    pub eos_tag: Option<String>,
}

impl GibbsSpeciesParams {
    /// Creates a validated species parameter record. Zero species defaults are assumed.
    pub fn new(
        name: String,
        dhf_298_j_per_mol: f64,
        dgf_298_j_per_mol: f64,
        cp_ig: IdealGasCpPoly,
        eos_tag: Option<String>,
    ) -> Result<Self, SolverError> {
        check_finite(dhf_298_j_per_mol, "GibbsSpeciesParams::dhf_298_j_per_mol")?;
        check_finite(dgf_298_j_per_mol, "GibbsSpeciesParams::dgf_298_j_per_mol")?;
        Ok(Self {
            name,
            dhf_298_j_per_mol,
            dgf_298_j_per_mol,
            cp_ig,
            eos_tag,
        })
    }
}

/// Vapor-phase fugacity coefficient model supplying ln(phi_hat_i) and optional
/// mixture enthalpy departure H_dep = H - H_ig.
pub trait VaporFugacityModel {
    /// Returns ln(phi_hat_i) for each component at `(t_k, p_pa, y)`.
    fn ln_phi(&self, t_k: f64, p_pa: f64, y: &[f64]) -> Result<Vec<f64>, SolverError>;

    /// Returns mixture molar enthalpy departure H_dep = H - H_ig [J / mol] at `(t_k, p_pa, y)`.
    /// Defaults to 0.0 for ideal-gas models.
    fn molar_enthalpy_departure_j_per_mol(
        &self,
        _t_k: f64,
        _p_pa: f64,
        _y: &[f64],
    ) -> Result<f64, SolverError> {
        Ok(0.0)
    }
}

/// Ideal-gas fugacity model (ln_phi_i = 0, H_dep = 0).
#[derive(Debug, Default, Clone, Copy, PartialEq, Eq)]
pub struct IdealGasFugacity;

impl VaporFugacityModel for IdealGasFugacity {
    fn ln_phi(&self, t_k: f64, p_pa: f64, y: &[f64]) -> Result<Vec<f64>, SolverError> {
        check_positive(t_k, "IdealGasFugacity::ln_phi(t_k)")?;
        check_positive(p_pa, "IdealGasFugacity::ln_phi(p_pa)")?;
        if y.is_empty() {
            return Err(SolverError::InvalidInput(
                "mole fraction vector y must be non-empty".to_string(),
            ));
        }
        for yi in y {
            check_finite(*yi, "IdealGasFugacity::ln_phi(y_i)")?;
        }
        Ok(vec![0.0; y.len()])
    }
}

/// Thermodynamic interface consumed by Gibbs energy minimization (`minimise<T: GibbsThermo>`).
pub trait GibbsThermo {
    fn n_species(&self) -> usize;

    /// Returns dimensionless standard-state Gibbs energy dG_i^0(T) / (R * T) for each species.
    fn std_gibbs_over_rt(&self, t_k: f64) -> Result<Vec<f64>, SolverError>;

    /// Returns dimensionless chemical potential mu_i(T, P, y) / (R * T) for each species.
    fn mu_over_rt(&self, t_k: f64, p_pa: f64, y: &[f64]) -> Result<Vec<f64>, SolverError>;
}

/// Production `GibbsThermo` bridge backed by caller-injected species parameters
/// and a pluggable `VaporFugacityModel`.
#[derive(Debug, Clone)]
pub struct GibbsThermoBridge<F: VaporFugacityModel> {
    species: Vec<GibbsSpeciesParams>,
    fugacity: F,
    t_ref_k: f64,
    p_ref_pa: f64,
}

impl<F: VaporFugacityModel> GibbsThermoBridge<F> {
    /// Constructs a bridge using the standard 298.15 K, 101325 Pa reference state.
    pub fn new(species: Vec<GibbsSpeciesParams>, fugacity: F) -> Result<Self, SolverError> {
        Self::with_reference_state(species, fugacity, T_REF_K, P_REF_PA)
    }

    /// Constructs a bridge with an explicit reference state `(t_ref_k, p_ref_pa)`.
    pub fn with_reference_state(
        species: Vec<GibbsSpeciesParams>,
        fugacity: F,
        t_ref_k: f64,
        p_ref_pa: f64,
    ) -> Result<Self, SolverError> {
        if species.is_empty() {
            return Err(SolverError::InvalidInput(
                "GibbsThermoBridge requires at least one species".to_string(),
            ));
        }
        let t0 = check_positive(t_ref_k, "GibbsThermoBridge::t_ref_k")?;
        let p0 = check_positive(p_ref_pa, "GibbsThermoBridge::p_ref_pa")?;
        Ok(Self {
            species,
            fugacity,
            t_ref_k: t0,
            p_ref_pa: p0,
        })
    }

    pub fn species(&self) -> &[GibbsSpeciesParams] {
        &self.species
    }

    pub fn fugacity_model(&self) -> &F {
        &self.fugacity
    }

    pub fn t_ref_k(&self) -> f64 {
        self.t_ref_k
    }

    pub fn p_ref_pa(&self) -> f64 {
        self.p_ref_pa
    }

    /// Evaluates ideal-gas molar enthalpy H_i^ig(T) [J / mol] referenced to `t_ref_k`:
    /// H_i^ig(T) = dH_f,i^0(T_0) + integral_{T_0}^{T} Cp_i^ig(T') dT'.
    pub fn molar_ideal_gas_enthalpy_j_per_mol(
        &self,
        species_idx: usize,
        t_k: f64,
    ) -> Result<f64, SolverError> {
        let sp = self
            .species
            .get(species_idx)
            .ok_or(SolverError::IndexOutOfBounds {
                index: species_idx,
                len: self.species.len(),
                context: "GibbsThermoBridge::molar_ideal_gas_enthalpy_j_per_mol",
            })?;
        let dh = sp.cp_ig.integral_dt(self.t_ref_k, t_k)?;
        let h_ig = sp.dhf_298_j_per_mol + dh;
        check_finite(h_ig, "GibbsThermoBridge::molar_ideal_gas_enthalpy_j_per_mol")
    }

    /// Evaluates H_i^ig(T) [J / mol] for all species at temperature `t_k` [K].
    pub fn ideal_gas_enthalpies_j_per_mol(&self, t_k: f64) -> Result<Vec<f64>, SolverError> {
        let t = check_positive(t_k, "GibbsThermoBridge::ideal_gas_enthalpies_j_per_mol(t_k)")?;
        let mut out = Vec::with_capacity(self.species.len());
        for sp in &self.species {
            let dh = sp.cp_ig.integral_dt(self.t_ref_k, t)?;
            let h_ig = sp.dhf_298_j_per_mol + dh;
            out.push(check_finite(h_ig, "ideal_gas_enthalpies_j_per_mol(item)")?);
        }
        Ok(out)
    }

    /// Exact 25 C / 1 atm gas-phase reactor heat duty (App. I p. 26 enthalpy balance):
    /// Q = sum(n_out_i * H_i^ig(T_out)) - sum(n_in_i * H_i^ig(T_in)) + H_dep,out - H_dep,in.
    ///
    /// Computes `H_dep,in` and `H_dep,out` directly from the injected `VaporFugacityModel`.
    pub fn reactor_heat_duty_w(
        &self,
        t_in_k: f64,
        p_in_pa: f64,
        n_in_mol_per_s: &[f64],
        t_out_k: f64,
        p_out_pa: f64,
        n_out_mol_per_s: &[f64],
    ) -> Result<f64, SolverError> {
        check_positive(t_in_k, "reactor_heat_duty_w(t_in_k)")?;
        check_positive(p_in_pa, "reactor_heat_duty_w(p_in_pa)")?;
        check_positive(t_out_k, "reactor_heat_duty_w(t_out_k)")?;
        check_positive(p_out_pa, "reactor_heat_duty_w(p_out_pa)")?;

        let n_sp = self.species.len();
        if n_in_mol_per_s.len() != n_sp {
            return Err(SolverError::DimensionMismatch {
                expected: n_sp,
                actual: n_in_mol_per_s.len(),
                context: "reactor_heat_duty_w(n_in_mol_per_s)",
            });
        }
        if n_out_mol_per_s.len() != n_sp {
            return Err(SolverError::DimensionMismatch {
                expected: n_sp,
                actual: n_out_mol_per_s.len(),
                context: "reactor_heat_duty_w(n_out_mol_per_s)",
            });
        }

        let mut total_in = 0.0_f64;
        for &ni in n_in_mol_per_s {
            total_in += check_non_negative(ni, "reactor_heat_duty_w(n_in_i)")?;
        }
        let mut total_out = 0.0_f64;
        for &ni in n_out_mol_per_s {
            total_out += check_non_negative(ni, "reactor_heat_duty_w(n_out_i)")?;
        }

        let h_dep_in = if total_in > 0.0 {
            let mut y_in = Vec::with_capacity(n_sp);
            for &ni in n_in_mol_per_s {
                y_in.push(ni / total_in);
            }
            let h_dep_molar = self
                .fugacity
                .molar_enthalpy_departure_j_per_mol(t_in_k, p_in_pa, &y_in)?;
            check_finite(h_dep_molar, "reactor_heat_duty_w(h_dep_in_molar)")? * total_in
        } else {
            0.0
        };

        let h_dep_out = if total_out > 0.0 {
            let mut y_out = Vec::with_capacity(n_sp);
            for &ni in n_out_mol_per_s {
                y_out.push(ni / total_out);
            }
            let h_dep_molar = self
                .fugacity
                .molar_enthalpy_departure_j_per_mol(t_out_k, p_out_pa, &y_out)?;
            check_finite(h_dep_molar, "reactor_heat_duty_w(h_dep_out_molar)")? * total_out
        } else {
            0.0
        };

        self.reactor_heat_duty_with_departure_w(
            t_in_k,
            n_in_mol_per_s,
            h_dep_in,
            t_out_k,
            n_out_mol_per_s,
            h_dep_out,
        )
    }

    /// Exact 25 C / 1 atm gas-phase reactor heat duty with caller-supplied total
    /// departure enthalpies `h_dep_in_w` and `h_dep_out_w` [W]:
    /// Q = sum(n_out_i * H_i^ig(T_out)) - sum(n_in_i * H_i^ig(T_in)) + H_dep,out - H_dep,in.
    pub fn reactor_heat_duty_with_departure_w(
        &self,
        t_in_k: f64,
        n_in_mol_per_s: &[f64],
        h_dep_in_w: f64,
        t_out_k: f64,
        n_out_mol_per_s: &[f64],
        h_dep_out_w: f64,
    ) -> Result<f64, SolverError> {
        let n_sp = self.species.len();
        if n_in_mol_per_s.len() != n_sp {
            return Err(SolverError::DimensionMismatch {
                expected: n_sp,
                actual: n_in_mol_per_s.len(),
                context: "reactor_heat_duty_with_departure_w(n_in_mol_per_s)",
            });
        }
        if n_out_mol_per_s.len() != n_sp {
            return Err(SolverError::DimensionMismatch {
                expected: n_sp,
                actual: n_out_mol_per_s.len(),
                context: "reactor_heat_duty_with_departure_w(n_out_mol_per_s)",
            });
        }
        check_finite(h_dep_in_w, "reactor_heat_duty_with_departure_w(h_dep_in_w)")?;
        check_finite(h_dep_out_w, "reactor_heat_duty_with_departure_w(h_dep_out_w)")?;

        let h_ig_in = self.ideal_gas_enthalpies_j_per_mol(t_in_k)?;
        let h_ig_out = self.ideal_gas_enthalpies_j_per_mol(t_out_k)?;

        let mut sum_in = 0.0_f64;
        for (ni, hi) in n_in_mol_per_s.iter().zip(h_ig_in.iter()) {
            let flow = check_non_negative(*ni, "reactor_heat_duty_with_departure_w(n_in_i)")?;
            sum_in += flow * (*hi);
        }
        let mut sum_out = 0.0_f64;
        for (ni, hi) in n_out_mol_per_s.iter().zip(h_ig_out.iter()) {
            let flow = check_non_negative(*ni, "reactor_heat_duty_with_departure_w(n_out_i)")?;
            sum_out += flow * (*hi);
        }

        let duty = sum_out - sum_in + h_dep_out_w - h_dep_in_w;
        check_finite(duty, "reactor_heat_duty_with_departure_w(duty)")
    }
}

impl<F: VaporFugacityModel> GibbsThermo for GibbsThermoBridge<F> {
    fn n_species(&self) -> usize {
        self.species.len()
    }

    fn std_gibbs_over_rt(&self, t_k: f64) -> Result<Vec<f64>, SolverError> {
        let t = check_positive(t_k, "GibbsThermoBridge::std_gibbs_over_rt(t_k)")?;
        let t0 = self.t_ref_k;
        let inv_r = 1.0 / R_J_PER_MOL_K;
        let inv_t_diff = (1.0 / t) - (1.0 / t0);

        let mut out = Vec::with_capacity(self.species.len());
        for sp in &self.species {
            let int_cp_dt = sp.cp_ig.integral_dt(t0, t)?;
            let int_cp_over_t_dt = sp.cp_ig.integral_over_t_dt(t0, t)?;

            let dg_rt = (sp.dgf_298_j_per_mol / (R_J_PER_MOL_K * t0))
                + (sp.dhf_298_j_per_mol * inv_r) * inv_t_diff
                + (int_cp_dt / (R_J_PER_MOL_K * t))
                - (int_cp_over_t_dt * inv_r);
            out.push(check_finite(dg_rt, "std_gibbs_over_rt(item)")?);
        }
        Ok(out)
    }

    fn mu_over_rt(&self, t_k: f64, p_pa: f64, y: &[f64]) -> Result<Vec<f64>, SolverError> {
        let t = check_positive(t_k, "GibbsThermoBridge::mu_over_rt(t_k)")?;
        let p = check_positive(p_pa, "GibbsThermoBridge::mu_over_rt(p_pa)")?;
        let n_sp = self.species.len();

        if y.len() != n_sp {
            return Err(SolverError::DimensionMismatch {
                expected: n_sp,
                actual: y.len(),
                context: "GibbsThermoBridge::mu_over_rt(y)",
            });
        }

        for &yi in y {
            check_positive(yi, "GibbsThermoBridge::mu_over_rt(y_i)")?;
        }

        let dg_rt = self.std_gibbs_over_rt(t)?;
        let ln_phi = self.fugacity.ln_phi(t, p, y)?;
        if ln_phi.len() != n_sp {
            return Err(SolverError::DimensionMismatch {
                expected: n_sp,
                actual: ln_phi.len(),
                context: "GibbsThermoBridge::mu_over_rt(ln_phi)",
            });
        }

        let p_ratio = p / self.p_ref_pa;
        let mut mu = Vec::with_capacity(n_sp);
        for ((dg, yi), lphi) in dg_rt.iter().zip(y.iter()).zip(ln_phi.iter()) {
            let lphi_f = check_finite(*lphi, "GibbsThermoBridge::mu_over_rt(ln_phi_i)")?;
            let term = *dg + ((*yi) * p_ratio).ln() + lphi_f;
            mu.push(check_finite(term, "GibbsThermoBridge::mu_over_rt(result)")?);
        }
        Ok(mu)
    }
}

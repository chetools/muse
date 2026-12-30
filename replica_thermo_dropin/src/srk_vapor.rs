//! Soave–Redlich–Kwong (1972) cubic equation-of-state vapor-phase fugacity and
//! molar enthalpy departure provider.
//!
//! Reference:
//! - Soave, G. (1972), *Equilibrium constants from a modified Redlich-Kwong
//!   equation of state*, Chem. Eng. Sci., 27(6), 1197–1203.
//! - Poling, B. E., Prausnitz, J. M., & O'Connell, J. P. (2001),
//!   *The Properties of Gases and Liquids* (5th ed., Ch. 4 & 5), McGraw-Hill.
//!
//! Implements:
//! - [`crate::nrtl_gamma_phi::VaporFugacityProvider`]
//! - [`crate::gibbs_thermo_bridge::VaporFugacityModel`]
//! - [`crate::dippr_late::DepartureEnthalpyHook`] (via [`PureSrkDepartureHook`])

use crate::dippr_late::{DepartureEnthalpyHook, SolverError as LateSolverError};
use crate::gibbs_thermo_bridge::{
    SolverError as GibbsSolverError, VaporFugacityModel, R_J_PER_MOL_K,
};
use crate::nrtl_gamma_phi::{SolverError as NrtlSolverError, VaporFugacityProvider};
use crate::open_literature_methanol::{srk_kij_matrix, N_SPECIES, SPECIES_META};

/// Exact SRK constant `Omega_a = 1 / (9 * (2^(1/3) - 1))`.
const OMEGA_A: f64 = 0.427_480_233_540_341_4;
/// Exact SRK constant `Omega_b = (2^(1/3) - 1) / 3`.
const OMEGA_B: f64 = 0.086_640_349_964_957_73;

/// Pure-component critical parameters for SRK evaluation.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct SrkComponent {
    pub tc_k: f64,
    pub pc_pa: f64,
    pub omega: f64,
}

/// Multicomponent Soave–Redlich–Kwong vapor-phase EOS model.
#[derive(Debug, Clone, PartialEq)]
pub struct SrkVaporModel {
    components: Vec<SrkComponent>,
    /// Row-major `n x n` symmetric binary interaction matrix `k_ij`.
    kij: Vec<f64>,
}

/// Evaluation snapshot returned by [`SrkVaporModel::evaluate_vapor`].
#[derive(Debug, Clone, PartialEq)]
pub struct SrkVaporState {
    pub z_vapor: f64,
    pub a_mix: f64,
    pub b_mix: f64,
    pub da_mix_dt: f64,
    pub ln_phi: Vec<f64>,
    pub h_dep_j_per_mol: f64,
}

impl SrkVaporModel {
    /// Constructs a validated SRK model with caller-supplied components and `n x n` `k_ij`.
    pub fn new(components: Vec<SrkComponent>, kij: Vec<f64>) -> Result<Self, String> {
        let n = components.len();
        if n == 0 {
            return Err("SRK model requires at least one component".to_string());
        }
        let expected_len = n
            .checked_mul(n)
            .ok_or_else(|| "SRK k_ij matrix dimension overflow".to_string())?;
        if kij.len() != expected_len {
            return Err(format!(
                "SRK k_ij length mismatch: expected {expected_len}, got {}",
                kij.len()
            ));
        }
        for (i, c) in components.iter().enumerate() {
            if !c.tc_k.is_finite() || c.tc_k <= 0.0 {
                return Err(format!("invalid Tc at index {i}: {}", c.tc_k));
            }
            if !c.pc_pa.is_finite() || c.pc_pa <= 0.0 {
                return Err(format!("invalid Pc at index {i}: {}", c.pc_pa));
            }
            if !c.omega.is_finite() {
                return Err(format!("invalid omega at index {i}: {}", c.omega));
            }
        }
        for (idx, &k) in kij.iter().enumerate() {
            if !k.is_finite() {
                return Err(format!("non-finite k_ij at flat index {idx}"));
            }
        }
        Ok(Self { components, kij })
    }

    /// Constructs the canonical 8-species open-literature Methanol Synthesis SRK model.
    pub fn open_literature_methanol() -> Result<Self, String> {
        let components: Vec<SrkComponent> = SPECIES_META
            .iter()
            .map(|m| SrkComponent {
                tc_k: m.tc_k,
                pc_pa: m.pc_pa,
                omega: m.omega,
            })
            .collect();
        let kij_mat = srk_kij_matrix();
        let mut kij = Vec::with_capacity(N_SPECIES * N_SPECIES);
        for row in &kij_mat {
            for &val in row {
                kij.push(val);
            }
        }
        Self::new(components, kij)
    }

    /// Evaluates vapor-phase compressibility `Z`, `ln(phi_hat_i)`, and molar
    /// enthalpy departure `H_dep = H - H_ig` (`J/mol`) at `(t_k, p_pa, y)`.
    pub fn evaluate_vapor(
        &self,
        t_k: f64,
        p_pa: f64,
        y: &[f64],
    ) -> Result<SrkVaporState, String> {
        let n = self.components.len();
        if !t_k.is_finite() || t_k <= 0.0 {
            return Err(format!("invalid temperature {t_k} K"));
        }
        if !p_pa.is_finite() || p_pa <= 0.0 {
            return Err(format!("invalid pressure {p_pa} Pa"));
        }
        if y.len() != n {
            return Err(format!(
                "mole fraction length mismatch: expected {n}, got {}",
                y.len()
            ));
        }

        let mut y_sum = 0.0;
        for (i, &yi) in y.iter().enumerate() {
            if !yi.is_finite() || yi < 0.0 {
                return Err(format!("invalid mole fraction at index {i}: {yi}"));
            }
            y_sum += yi;
        }
        if !y_sum.is_finite() || y_sum <= 0.0 {
            return Err("mole fraction sum must be positive".to_string());
        }

        let mut y_norm = Vec::with_capacity(n);
        for &yi in y {
            y_norm.push(yi / y_sum);
        }

        let mut a_i = Vec::with_capacity(n);
        let mut sqrt_a_i = Vec::with_capacity(n);
        let mut da_i_dt = Vec::with_capacity(n);
        let mut b_i = Vec::with_capacity(n);

        for c in &self.components {
            let m = 0.480 + 1.574 * c.omega - 0.176 * c.omega * c.omega;
            let tr_sqrt = (t_k / c.tc_k).sqrt();
            let sqrt_alpha = 1.0 + m * (1.0 - tr_sqrt);
            let alpha = sqrt_alpha * sqrt_alpha;
            let ac = OMEGA_A * R_J_PER_MOL_K * R_J_PER_MOL_K * c.tc_k * c.tc_k / c.pc_pa;
            let ai = ac * alpha;
            let dai_dt = -ac * m * sqrt_alpha / (t_k * c.tc_k).sqrt();
            let bi = OMEGA_B * R_J_PER_MOL_K * c.tc_k / c.pc_pa;

            a_i.push(ai);
            sqrt_a_i.push(ai.sqrt());
            da_i_dt.push(dai_dt);
            b_i.push(bi);
        }

        let mut a_mix = 0.0;
        let mut da_mix_dt = 0.0;
        let mut b_mix = 0.0;
        let mut sum_y_aij = vec![0.0; n];

        for i in 0..n {
            let yi = y_norm.get(i).copied().unwrap_or(0.0);
            let bi = b_i.get(i).copied().unwrap_or(0.0);
            let sai = sqrt_a_i.get(i).copied().unwrap_or(0.0);
            let dai = da_i_dt.get(i).copied().unwrap_or(0.0);
            b_mix += yi * bi;

            let mut row_acc = 0.0;
            for j in 0..n {
                let yj = y_norm.get(j).copied().unwrap_or(0.0);
                let saj = sqrt_a_i.get(j).copied().unwrap_or(0.0);
                let daj = da_i_dt.get(j).copied().unwrap_or(0.0);
                let kij = self.kij.get(i * n + j).copied().unwrap_or(0.0);

                let aij = (1.0 - kij) * sai * saj;
                row_acc += yj * aij;
                a_mix += yi * yj * aij;

                if sai > 0.0 && saj > 0.0 {
                    let daij_dt = 0.5 * (1.0 - kij) * ((saj / sai) * dai + (sai / saj) * daj);
                    da_mix_dt += yi * yj * daij_dt;
                }
            }
            if let Some(slot) = sum_y_aij.get_mut(i) {
                *slot = row_acc;
            }
        }

        let rt = R_J_PER_MOL_K * t_k;
        let big_a = a_mix * p_pa / (rt * rt);
        let big_b = b_mix * p_pa / rt;

        let z_vapor = solve_srk_vapor_root(big_a, big_b)?;
        let z_minus_b = z_vapor - big_b;
        if !z_minus_b.is_finite() || z_minus_b <= 0.0 {
            return Err(format!("non-physical SRK root Z={z_vapor} <= B={big_b}"));
        }
        let log_term = (1.0 + big_b / z_vapor).ln();
        let a_over_b = if big_b > 0.0 { big_a / big_b } else { 0.0 };

        let mut ln_phi = Vec::with_capacity(n);
        for i in 0..n {
            let bi = b_i.get(i).copied().unwrap_or(0.0);
            let s_aij = sum_y_aij.get(i).copied().unwrap_or(0.0);
            let bi_ratio = if b_mix > 0.0 { bi / b_mix } else { 0.0 };
            let a_ratio = if a_mix > 0.0 {
                2.0 * s_aij / a_mix - bi_ratio
            } else {
                0.0
            };
            let val = bi_ratio * (z_vapor - 1.0) - z_minus_b.ln() - a_over_b * a_ratio * log_term;
            if !val.is_finite() {
                return Err(format!("non-finite ln_phi at index {i}"));
            }
            ln_phi.push(val);
        }

        let h_dep_j_per_mol = if b_mix > 0.0 {
            rt * (z_vapor - 1.0) + ((t_k * da_mix_dt - a_mix) / b_mix) * log_term
        } else {
            0.0
        };
        if !h_dep_j_per_mol.is_finite() {
            return Err("non-finite SRK enthalpy departure".to_string());
        }

        Ok(SrkVaporState {
            z_vapor,
            a_mix,
            b_mix,
            da_mix_dt,
            ln_phi,
            h_dep_j_per_mol,
        })
    }
}

/// Solves `Z^3 - Z^2 + (A - B - B^2)*Z - A*B = 0` for the largest real vapor root `Z > B`.
fn solve_srk_vapor_root(a: f64, b: f64) -> Result<f64, String> {
    let c2 = -1.0;
    let c1 = a - b - b * b;
    let c0 = -a * b;

    // Depressed cubic t^3 + p*t + q = 0 with Z = t - c2/3 = t + 1/3
    let p = c1 - (c2 * c2) / 3.0;
    let q = (2.0 * c2 * c2 * c2) / 27.0 - (c2 * c1) / 3.0 + c0;
    let disc = (q * q) / 4.0 + (p * p * p) / 27.0;

    let mut z = if disc >= 0.0 {
        let s = disc.sqrt();
        let u = (-0.5 * q + s).cbrt();
        let v = (-0.5 * q - s).cbrt();
        u + v + (1.0 / 3.0)
    } else {
        let r = (-p / 3.0).sqrt();
        let cos_arg = (-0.5 * q / (r * r * r)).clamp(-1.0, 1.0);
        let theta = cos_arg.acos();
        let two_pi_3 = 2.0 * core::f64::consts::FRAC_PI_3;
        let z0 = 2.0 * r * (theta / 3.0).cos() + (1.0 / 3.0);
        let z1 = 2.0 * r * ((theta + two_pi_3) / 3.0).cos() + (1.0 / 3.0);
        let z2 = 2.0 * r * ((theta + 2.0 * two_pi_3) / 3.0).cos() + (1.0 / 3.0);
        z0.max(z1).max(z2)
    };

    // Polish with Newton-Raphson for machine-precision root accuracy
    for _ in 0..8 {
        let f = ((z + c2) * z + c1) * z + c0;
        let df = (3.0 * z + 2.0 * c2) * z + c1;
        if df.abs() < 1e-15 {
            break;
        }
        let step = f / df;
        z -= step;
        if step.abs() < 1e-14 {
            break;
        }
    }

    if !z.is_finite() || z <= b {
        return Err(format!("SRK vapor root solver failed (A={a}, B={b}, Z={z})"));
    }
    Ok(z)
}

impl VaporFugacityProvider for SrkVaporModel {
    fn ln_phi_vapor(
        &self,
        temperature_k: f64,
        pressure_pa: f64,
        y: &[f64],
        out: &mut [f64],
    ) -> Result<(), NrtlSolverError> {
        if y.len() != out.len() {
            return Err(NrtlSolverError::DimensionMismatch {
                field: "SrkVaporModel::ln_phi_vapor.out",
                expected: y.len(),
                actual: out.len(),
            });
        }
        let state = self
            .evaluate_vapor(temperature_k, pressure_pa, y)
            .map_err(|message| NrtlSolverError::VaporFugacityProviderError { message })?;
        for (dst, src) in out.iter_mut().zip(state.ln_phi.iter()) {
            *dst = *src;
        }
        Ok(())
    }
}

impl VaporFugacityModel for SrkVaporModel {
    fn ln_phi(&self, t_k: f64, p_pa: f64, y: &[f64]) -> Result<Vec<f64>, GibbsSolverError> {
        let state = self
            .evaluate_vapor(t_k, p_pa, y)
            .map_err(GibbsSolverError::InvalidInput)?;
        Ok(state.ln_phi)
    }

    fn molar_enthalpy_departure_j_per_mol(
        &self,
        t_k: f64,
        p_pa: f64,
        y: &[f64],
    ) -> Result<f64, GibbsSolverError> {
        let state = self
            .evaluate_vapor(t_k, p_pa, y)
            .map_err(GibbsSolverError::InvalidInput)?;
        Ok(state.h_dep_j_per_mol)
    }
}

/// Pure-component SRK departure enthalpy hook for `dippr_late::PurePropertyProvider`.
#[derive(Debug, Clone)]
pub struct PureSrkDepartureHook {
    model: SrkVaporModel,
}

impl PureSrkDepartureHook {
    /// Constructs a pure-component SRK departure hook from `(tc_k, pc_pa, omega)`.
    pub fn new(tc_k: f64, pc_pa: f64, omega: f64) -> Result<Self, String> {
        let model = SrkVaporModel::new(vec![SrkComponent { tc_k, pc_pa, omega }], vec![0.0])?;
        Ok(Self { model })
    }
}

impl DepartureEnthalpyHook for PureSrkDepartureHook {
    fn vapor_departure_enthalpy_j_mol(
        &self,
        temp_k: f64,
        pressure_pa: f64,
    ) -> Result<f64, LateSolverError> {
        let state = self
            .model
            .evaluate_vapor(temp_k, pressure_pa, &[1.0])
            .map_err(|_| LateSolverError::NonFiniteResult {
                correlation: "SRK_PURE_H_DEP",
            })?;
        Ok(state.h_dep_j_per_mol)
    }
}

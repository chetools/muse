#![deny(clippy::unwrap_used, clippy::expect_used, clippy::indexing_slicing)]

use std::error::Error;
use std::fmt;

/// Unified fallible error type for staged column pressure and MESH residual evaluation.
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

/// Explicit per-stage pressure profile [Pa] indexed `0..n_stages`
/// (`0` = condenser / top stage, `n_stages - 1` = reboiler / bottom stage).
#[derive(Debug, Clone, PartialEq)]
pub struct StagePressureProfile {
    pressures_pa: Vec<f64>,
}

impl StagePressureProfile {
    /// Constructs a validated profile from an explicit per-stage pressure vector [Pa].
    pub fn from_stage_pressures(pressures_pa: Vec<f64>) -> Result<Self, SolverError> {
        if pressures_pa.is_empty() {
            return Err(SolverError::InvalidInput(
                "StagePressureProfile requires at least one stage".to_string(),
            ));
        }
        for &p in &pressures_pa {
            check_positive(p, "StagePressureProfile::from_stage_pressures(p_pa)")?;
        }
        Ok(Self { pressures_pa })
    }

    /// Constructs a linear pressure profile from `p_top_pa` (stage `0`)
    /// to `p_bot_pa` (stage `n_stages - 1`).
    pub fn linear_top_to_bottom(
        n_stages: usize,
        p_top_pa: f64,
        p_bot_pa: f64,
    ) -> Result<Self, SolverError> {
        if n_stages == 0 {
            return Err(SolverError::InvalidInput(
                "n_stages must be at least 1".to_string(),
            ));
        }
        let p_top = check_positive(p_top_pa, "StagePressureProfile::linear_top_to_bottom(p_top_pa)")?;
        let p_bot = check_positive(p_bot_pa, "StagePressureProfile::linear_top_to_bottom(p_bot_pa)")?;

        if n_stages == 1 {
            if p_top != p_bot {
                return Err(SolverError::InvalidInput(
                    "for a single stage, p_top_pa and p_bot_pa must match".to_string(),
                ));
            }
            return Ok(Self {
                pressures_pa: vec![p_top],
            });
        }

        let denom = (n_stages - 1) as f64;
        let dp = p_bot - p_top;
        let mut pressures_pa = Vec::with_capacity(n_stages);
        for j in 0..n_stages {
            let p_j = p_top + ((j as f64) / denom) * dp;
            pressures_pa.push(check_positive(
                p_j,
                "StagePressureProfile::linear_top_to_bottom(stage_p)",
            )?);
        }
        Ok(Self { pressures_pa })
    }

    /// Explicitly rejects single-scalar mean pressure shortcuts.
    /// Callers must pass every stage pressure via `from_stage_pressures`
    /// or `linear_top_to_bottom`.
    pub fn from_single_scalar_mean_rejected(_p_mean_pa: f64) -> Result<Self, SolverError> {
        Err(SolverError::InvalidInput(
            "single-scalar mean pressure is not accepted; specify a full per-stage pressure vector"
                .to_string(),
        ))
    }

    pub fn n_stages(&self) -> usize {
        self.pressures_pa.len()
    }

    pub fn stage_pressure_pa(&self, stage_idx: usize) -> Result<f64, SolverError> {
        self.pressures_pa
            .get(stage_idx)
            .copied()
            .ok_or(SolverError::IndexOutOfBounds {
                index: stage_idx,
                len: self.pressures_pa.len(),
                context: "StagePressureProfile::stage_pressure_pa",
            })
    }

    pub fn as_slice(&self) -> &[f64] {
        &self.pressures_pa
    }
}

/// Generalized stage thermodynamic adapter replacing hardcoded vapor-pressure,
/// constant-Cp, or ideal-solution closures.
pub trait StageThermoAdapter {
    /// Returns equilibrium K-values `K_i = y_i / x_i` at `(t_k, p_pa, x, y)`.
    fn k_values(
        &self,
        t_k: f64,
        p_pa: f64,
        x: &[f64],
        y: &[f64],
    ) -> Result<Vec<f64>, SolverError>;

    /// Returns molar liquid enthalpy `h(T, P, x)` [J / mol] at `(t_k, p_pa, x)`.
    fn liquid_enthalpy(&self, t_k: f64, p_pa: f64, x: &[f64]) -> Result<f64, SolverError>;

    /// Returns molar vapor enthalpy `H(T, P, y)` [J / mol] at `(t_k, p_pa, y)`.
    fn vapor_enthalpy(&self, t_k: f64, p_pa: f64, y: &[f64]) -> Result<f64, SolverError>;
}

/// Top condenser configuration.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum CondenserType {
    /// All overhead vapor is condensed; distillate leaves as liquid draw `side_liquid_draw`
    /// and stage 0 vapor flow/draw must be zero.
    Total,
    /// Overhead vapor is partially condensed; vapor distillate leaves as `vapor_flow` / `side_vapor_draw`.
    Partial,
}

/// External feed stream entering an arbitrary stage.
#[derive(Debug, Clone, PartialEq)]
pub struct StageFeedSpec {
    pub stage_idx: usize,
    pub molar_flow: f64,
    pub composition: Vec<f64>,
    pub enthalpy_j_per_mol: f64,
}

impl StageFeedSpec {
    pub fn new(
        stage_idx: usize,
        molar_flow: f64,
        composition: Vec<f64>,
        enthalpy_j_per_mol: f64,
    ) -> Result<Self, SolverError> {
        let flow = check_non_negative(molar_flow, "StageFeedSpec::molar_flow")?;
        check_finite(enthalpy_j_per_mol, "StageFeedSpec::enthalpy_j_per_mol")?;
        if composition.is_empty() {
            return Err(SolverError::InvalidInput(
                "StageFeedSpec composition must be non-empty".to_string(),
            ));
        }
        for &zi in &composition {
            check_non_negative(zi, "StageFeedSpec::composition_i")?;
        }
        Ok(Self {
            stage_idx,
            molar_flow: flow,
            composition,
            enthalpy_j_per_mol,
        })
    }
}

/// Fixed stage operating parameters.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct StageSpec {
    pub side_liquid_draw: f64,
    pub side_vapor_draw: f64,
    /// Net external heat input [W] (positive = heat added, e.g. reboiler; negative = heat removed).
    pub heat_duty_w: f64,
    /// Murphree vapor efficiency `E_MV,j` in `(0.0, 1.0]`.
    pub murphree_vapor_efficiency: f64,
}

impl StageSpec {
    pub fn new(
        side_liquid_draw: f64,
        side_vapor_draw: f64,
        heat_duty_w: f64,
        murphree_vapor_efficiency: f64,
    ) -> Result<Self, SolverError> {
        let u = check_non_negative(side_liquid_draw, "StageSpec::side_liquid_draw")?;
        let w = check_non_negative(side_vapor_draw, "StageSpec::side_vapor_draw")?;
        let q = check_finite(heat_duty_w, "StageSpec::heat_duty_w")?;
        let emv = check_positive(
            murphree_vapor_efficiency,
            "StageSpec::murphree_vapor_efficiency",
        )?;
        if emv > 1.0 {
            return Err(SolverError::InvalidInput(format!(
                "murphree_vapor_efficiency must be in (0, 1], got {emv}"
            )));
        }
        Ok(Self {
            side_liquid_draw: u,
            side_vapor_draw: w,
            heat_duty_w: q,
            murphree_vapor_efficiency: emv,
        })
    }
}

/// Unknown state vector on a single equilibrium stage.
#[derive(Debug, Clone, PartialEq)]
pub struct StageState {
    pub liquid_flow: f64,
    pub vapor_flow: f64,
    pub liquid_comp: Vec<f64>,
    pub vapor_comp: Vec<f64>,
    pub temperature_k: f64,
}

/// Naphtali-Sandholm M, E, S, H residual vectors across all stages.
#[derive(Debug, Clone, PartialEq)]
pub struct MeshStageResidualOutput {
    /// Component material balance residuals `M_{i,j}` indexed `[stage][comp]`.
    pub mass_balance: Vec<Vec<f64>>,
    /// Equilibrium / Murphree-efficiency residuals `E_{i,j}` indexed `[stage][comp]`.
    pub equilibrium: Vec<Vec<f64>>,
    /// Summation residuals `S_j = sum_i(y_{i,j}) - sum_i(x_{i,j})` indexed `[stage]`.
    pub summation: Vec<f64>,
    /// Stage enthalpy balance residuals `H_j` [W] indexed `[stage]`.
    pub energy_balance: Vec<f64>,
}

impl MeshStageResidualOutput {
    /// Returns the infinity norm over all M, E, S, H residuals.
    pub fn max_abs_residual(&self) -> f64 {
        let mut max_val = 0.0_f64;
        for row in &self.mass_balance {
            for &v in row {
                max_val = max_val.max(v.abs());
            }
        }
        for row in &self.equilibrium {
            for &v in row {
                max_val = max_val.max(v.abs());
            }
        }
        for &v in &self.summation {
            max_val = max_val.max(v.abs());
        }
        for &v in &self.energy_balance {
            max_val = max_val.max(v.abs());
        }
        max_val
    }

    /// Returns the Euclidean (L2) norm over all M, E, S, H residuals.
    pub fn l2_norm(&self) -> f64 {
        let mut sum_sq = 0.0_f64;
        for row in &self.mass_balance {
            for &v in row {
                sum_sq += v * v;
            }
        }
        for row in &self.equilibrium {
            for &v in row {
                sum_sq += v * v;
            }
        }
        for &v in &self.summation {
            sum_sq += v * v;
        }
        for &v in &self.energy_balance {
            sum_sq += v * v;
        }
        sum_sq.sqrt()
    }
}

/// Evaluates exact Naphtali-Sandholm M, E, S, H residuals using an explicit
/// per-stage pressure profile and pluggable `StageThermoAdapter` (no CMO or
/// lookup-table shortcuts).
#[derive(Debug, Clone)]
pub struct MeshStageResiduals {
    n_comp: usize,
    condenser_type: CondenserType,
    pressures: StagePressureProfile,
    stage_specs: Vec<StageSpec>,
    feeds: Vec<StageFeedSpec>,
}

impl MeshStageResiduals {
    /// Constructs a validated MESH residual evaluator.
    pub fn new(
        n_comp: usize,
        condenser_type: CondenserType,
        pressures: StagePressureProfile,
        stage_specs: Vec<StageSpec>,
        feeds: Vec<StageFeedSpec>,
    ) -> Result<Self, SolverError> {
        if n_comp == 0 {
            return Err(SolverError::InvalidInput(
                "n_comp must be at least 1".to_string(),
            ));
        }
        let n_stages = pressures.n_stages();
        if n_stages < 2 {
            return Err(SolverError::InvalidInput(
                "MeshStageResiduals requires at least 2 stages (condenser and reboiler)".to_string(),
            ));
        }
        if stage_specs.len() != n_stages {
            return Err(SolverError::DimensionMismatch {
                expected: n_stages,
                actual: stage_specs.len(),
                context: "MeshStageResiduals::stage_specs",
            });
        }
        for spec in &stage_specs {
            check_non_negative(spec.side_liquid_draw, "stage_spec.side_liquid_draw")?;
            check_non_negative(spec.side_vapor_draw, "stage_spec.side_vapor_draw")?;
            check_finite(spec.heat_duty_w, "stage_spec.heat_duty_w")?;
            let emv = check_positive(
                spec.murphree_vapor_efficiency,
                "stage_spec.murphree_vapor_efficiency",
            )?;
            if emv > 1.0 {
                return Err(SolverError::InvalidInput(format!(
                    "murphree_vapor_efficiency must be in (0, 1], got {emv}"
                )));
            }
        }
        for feed in &feeds {
            if feed.stage_idx >= n_stages {
                return Err(SolverError::IndexOutOfBounds {
                    index: feed.stage_idx,
                    len: n_stages,
                    context: "MeshStageResiduals::feeds(stage_idx)",
                });
            }
            if feed.composition.len() != n_comp {
                return Err(SolverError::DimensionMismatch {
                    expected: n_comp,
                    actual: feed.composition.len(),
                    context: "MeshStageResiduals::feeds(composition)",
                });
            }
            check_non_negative(feed.molar_flow, "feed.molar_flow")?;
            check_finite(feed.enthalpy_j_per_mol, "feed.enthalpy_j_per_mol")?;
            for &zi in &feed.composition {
                check_non_negative(zi, "feed.composition_i")?;
            }
        }

        Ok(Self {
            n_comp,
            condenser_type,
            pressures,
            stage_specs,
            feeds,
        })
    }

    pub fn n_stages(&self) -> usize {
        self.pressures.n_stages()
    }

    pub fn n_comp(&self) -> usize {
        self.n_comp
    }

    pub fn condenser_type(&self) -> CondenserType {
        self.condenser_type
    }

    pub fn pressures(&self) -> &StagePressureProfile {
        &self.pressures
    }

    /// Evaluates exact M, E, S, H residuals across all stages for the supplied
    /// `states` vector using per-stage pressure `P_j` and `thermo`.
    pub fn evaluate<T: StageThermoAdapter>(
        &self,
        states: &[StageState],
        thermo: &T,
    ) -> Result<MeshStageResidualOutput, SolverError> {
        let n_stages = self.n_stages();
        let n_comp = self.n_comp;

        if states.len() != n_stages {
            return Err(SolverError::DimensionMismatch {
                expected: n_stages,
                actual: states.len(),
                context: "MeshStageResiduals::evaluate(states)",
            });
        }

        // Validate stage states and enforce total-condenser invariant.
        for (j, st) in states.iter().enumerate() {
            check_non_negative(st.liquid_flow, "stage_state.liquid_flow")?;
            check_non_negative(st.vapor_flow, "stage_state.vapor_flow")?;
            check_positive(st.temperature_k, "stage_state.temperature_k")?;
            if st.liquid_comp.len() != n_comp {
                return Err(SolverError::DimensionMismatch {
                    expected: n_comp,
                    actual: st.liquid_comp.len(),
                    context: "stage_state.liquid_comp",
                });
            }
            if st.vapor_comp.len() != n_comp {
                return Err(SolverError::DimensionMismatch {
                    expected: n_comp,
                    actual: st.vapor_comp.len(),
                    context: "stage_state.vapor_comp",
                });
            }
            for &xi in &st.liquid_comp {
                check_finite(xi, "stage_state.liquid_comp_i")?;
            }
            for &yi in &st.vapor_comp {
                check_finite(yi, "stage_state.vapor_comp_i")?;
            }
            if j == 0 && self.condenser_type == CondenserType::Total {
                let spec0 = self
                    .stage_specs
                    .first()
                    .ok_or(SolverError::IndexOutOfBounds {
                        index: 0,
                        len: self.stage_specs.len(),
                        context: "stage_specs[0]",
                    })?;
                if st.vapor_flow != 0.0 || spec0.side_vapor_draw != 0.0 {
                    return Err(SolverError::InvalidInput(
                        "total condenser requires vapor_flow == 0.0 and side_vapor_draw == 0.0 on stage 0"
                            .to_string(),
                    ));
                }
            }
        }

        // Precompute stage enthalpies and K-values at each stage's explicit P_j.
        let mut h_liq = Vec::with_capacity(n_stages);
        let mut h_vap = Vec::with_capacity(n_stages);
        let mut k_all = Vec::with_capacity(n_stages);

        for (j, st) in states.iter().enumerate() {
            let p_j = self.pressures.stage_pressure_pa(j)?;
            let hl = check_finite(
                thermo.liquid_enthalpy(st.temperature_k, p_j, &st.liquid_comp)?,
                "StageThermoAdapter::liquid_enthalpy",
            )?;
            let hv = check_finite(
                thermo.vapor_enthalpy(st.temperature_k, p_j, &st.vapor_comp)?,
                "StageThermoAdapter::vapor_enthalpy",
            )?;
            let kv = thermo.k_values(st.temperature_k, p_j, &st.liquid_comp, &st.vapor_comp)?;
            if kv.len() != n_comp {
                return Err(SolverError::DimensionMismatch {
                    expected: n_comp,
                    actual: kv.len(),
                    context: "StageThermoAdapter::k_values",
                });
            }
            for &k_i in &kv {
                check_finite(k_i, "StageThermoAdapter::k_values(item)")?;
            }
            h_liq.push(hl);
            h_vap.push(hv);
            k_all.push(kv);
        }

        // Accumulate external feeds per stage.
        let mut feed_comp_flows = vec![vec![0.0_f64; n_comp]; n_stages];
        let mut feed_enthalpy_w = vec![0.0_f64; n_stages];
        for feed in &self.feeds {
            let row = feed_comp_flows
                .get_mut(feed.stage_idx)
                .ok_or(SolverError::IndexOutOfBounds {
                    index: feed.stage_idx,
                    len: n_stages,
                    context: "feed_comp_flows",
                })?;
            for (dst, &zi) in row.iter_mut().zip(feed.composition.iter()) {
                *dst += feed.molar_flow * zi;
            }
            let h_slot = feed_enthalpy_w
                .get_mut(feed.stage_idx)
                .ok_or(SolverError::IndexOutOfBounds {
                    index: feed.stage_idx,
                    len: n_stages,
                    context: "feed_enthalpy_w",
                })?;
            *h_slot += feed.molar_flow * feed.enthalpy_j_per_mol;
        }

        let mut mass_balance = Vec::with_capacity(n_stages);
        let mut equilibrium = Vec::with_capacity(n_stages);
        let mut summation = Vec::with_capacity(n_stages);
        let mut energy_balance = Vec::with_capacity(n_stages);

        for j in 0..n_stages {
            let st = states.get(j).ok_or(SolverError::IndexOutOfBounds {
                index: j,
                len: n_stages,
                context: "states[j]",
            })?;
            let spec = self.stage_specs.get(j).ok_or(SolverError::IndexOutOfBounds {
                index: j,
                len: n_stages,
                context: "stage_specs[j]",
            })?;
            let k_j = k_all.get(j).ok_or(SolverError::IndexOutOfBounds {
                index: j,
                len: n_stages,
                context: "k_all[j]",
            })?;
            let hl_j = *h_liq.get(j).ok_or(SolverError::IndexOutOfBounds {
                index: j,
                len: n_stages,
                context: "h_liq[j]",
            })?;
            let hv_j = *h_vap.get(j).ok_or(SolverError::IndexOutOfBounds {
                index: j,
                len: n_stages,
                context: "h_vap[j]",
            })?;
            let f_comp_j = feed_comp_flows.get(j).ok_or(SolverError::IndexOutOfBounds {
                index: j,
                len: n_stages,
                context: "feed_comp_flows[j]",
            })?;
            let fh_j = *feed_enthalpy_w.get(j).ok_or(SolverError::IndexOutOfBounds {
                index: j,
                len: n_stages,
                context: "feed_enthalpy_w[j]",
            })?;

            let above = if j > 0 { states.get(j - 1) } else { None };
            let below = if j + 1 < n_stages {
                states.get(j + 1)
            } else {
                None
            };
            let hl_above = if j > 0 {
                h_liq.get(j - 1).copied().unwrap_or(0.0)
            } else {
                0.0
            };
            let hv_below = if j + 1 < n_stages {
                h_vap.get(j + 1).copied().unwrap_or(0.0)
            } else {
                0.0
            };

            let l_out_total = st.liquid_flow + spec.side_liquid_draw;
            let v_out_total = st.vapor_flow + spec.side_vapor_draw;

            // M_{i,j}: streams in - streams out.
            let mut m_row = Vec::with_capacity(n_comp);
            let mut e_row = Vec::with_capacity(n_comp);

            let use_murphree = match below {
                Some(_) => !(j == 0 && self.condenser_type == CondenserType::Total),
                None => false,
            };
            let emv = spec.murphree_vapor_efficiency;

            let mut sum_x = 0.0_f64;
            let mut sum_y = 0.0_f64;

            for i in 0..n_comp {
                let x_ij = *st.liquid_comp.get(i).ok_or(SolverError::IndexOutOfBounds {
                    index: i,
                    len: n_comp,
                    context: "liquid_comp[i]",
                })?;
                let y_ij = *st.vapor_comp.get(i).ok_or(SolverError::IndexOutOfBounds {
                    index: i,
                    len: n_comp,
                    context: "vapor_comp[i]",
                })?;
                let k_ij = *k_j.get(i).ok_or(SolverError::IndexOutOfBounds {
                    index: i,
                    len: n_comp,
                    context: "k_j[i]",
                })?;
                let f_ij = *f_comp_j.get(i).ok_or(SolverError::IndexOutOfBounds {
                    index: i,
                    len: n_comp,
                    context: "f_comp_j[i]",
                })?;

                let liq_in = match above {
                    Some(st_up) => {
                        let x_up = *st_up.liquid_comp.get(i).ok_or(SolverError::IndexOutOfBounds {
                            index: i,
                            len: n_comp,
                            context: "st_up.liquid_comp[i]",
                        })?;
                        st_up.liquid_flow * x_up
                    }
                    None => 0.0,
                };
                let (vap_in, y_below_i) = match below {
                    Some(st_dn) => {
                        let y_dn = *st_dn.vapor_comp.get(i).ok_or(SolverError::IndexOutOfBounds {
                            index: i,
                            len: n_comp,
                            context: "st_dn.vapor_comp[i]",
                        })?;
                        (st_dn.vapor_flow * y_dn, y_dn)
                    }
                    None => (0.0, 0.0),
                };

                let m_ij = liq_in + vap_in + f_ij - l_out_total * x_ij - v_out_total * y_ij;
                m_row.push(check_finite(m_ij, "MeshStageResiduals::mass_balance")?);

                // E_{i,j}: Murphree vapor efficiency form when vapor enters from below
                // (except total condenser bubble-point stage 0), equilibrium K_ij * x_ij otherwise.
                let e_ij = if use_murphree {
                    y_ij - (emv * k_ij * x_ij + (1.0 - emv) * y_below_i)
                } else {
                    y_ij - k_ij * x_ij
                };
                e_row.push(check_finite(e_ij, "MeshStageResiduals::equilibrium")?);

                sum_x += x_ij;
                sum_y += y_ij;
            }

            // S_j: Naphtali-Sandholm summation residual.
            let s_j = check_finite(sum_y - sum_x, "MeshStageResiduals::summation")?;

            // H_j: stage energy balance [W] (streams in + Q_j - streams out).
            let h_liq_in = match above {
                Some(st_up) => st_up.liquid_flow * hl_above,
                None => 0.0,
            };
            let h_vap_in = match below {
                Some(st_dn) => st_dn.vapor_flow * hv_below,
                None => 0.0,
            };
            let h_j = h_liq_in + h_vap_in + fh_j + spec.heat_duty_w
                - l_out_total * hl_j
                - v_out_total * hv_j;

            mass_balance.push(m_row);
            equilibrium.push(e_row);
            summation.push(s_j);
            energy_balance.push(check_finite(h_j, "MeshStageResiduals::energy_balance")?);
        }

        Ok(MeshStageResidualOutput {
            mass_balance,
            equilibrium,
            summation,
            energy_balance,
        })
    }
}

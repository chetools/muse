//! Gibbs-energy minimiser for the 8-species methanol system
//! (Wave 3 family D prep, R-401/R-402; WORKFLOW.md section 11.7).
//!
//! Plain meaning: this module finds the composition that minimises
//! total Gibbs energy
//!
//! ```text
//! G(T, P, n) = sum_i n_i [ g_i0(T) + R T ln(phi_i y_i P / P0) ]
//! ```
//!
//! subject to element balances for C, H, O, N and `n_i >= 0`. There is
//! no solid-carbon species and no other condensed species: the donor
//! declares `nsolid = 0`, so carbon formation is impossible by
//! construction here exactly as in the donor (REACTOR_DONORS.md). One
//! fluid phase only; whether the donor reaction-phase setting allows a
//! liquid phase is an open read-back question (see module notes in the
//! wave report), not something this module silently decides.
//!
//! Thermo is supplied through the [`GibbsThermo`] trait: pure-component
//! Gibbs energies `g_i0(T)` on a stated reference pressure `P0`,
//! fugacity coefficients `phi_i(T, P, y)`, and partial molar enthalpies
//! `h_i(T, P, y)` on the same reference state as `g_i0`. No parameter
//! values live in this module and nothing is fitted: in production the
//! trait is implemented in eo_core::replica_thermo from the replica
//! thermo crate (open-literature parameters + SRK vapor fugacity);
//! test numbers are round dummy values, marked test-only.
//!
//! Method: element-potential (RAND) Newton iteration. With
//! `c_i = g_i0/(R T) + ln phi_i + ln(P/P0)`, the optimality conditions
//! are `c_i + ln y_i = sum_e a_ei lambda_e` for every species present,
//! where `a_ei` is the element matrix and `lambda_e` are element
//! potentials divided by `R T`. Hence
//! `n_i = N exp(sum_e a_ei lambda_e - c_i)`, and Newton solves the
//! element balances plus `sum_i n_i = N` for `(lambda, ln N)`.
//! Fugacity coefficients are frozen inside each Newton solve and
//! updated in an outer loop until they stop moving. Species containing
//! an element that is absent from the feed are exactly zero and are
//! excluded, as are the corresponding element potentials; every other
//! species keeps a strictly positive (possibly trace) amount, which is
//! the correct ideal-mixing behaviour, not a floor or a clamp.
//!
//! Units: amounts `n` in mol (any consistent amount unit works; the
//! equations are homogeneous in the amount scale), temperature K,
//! pressure Pa, energies J/mol, duty J (per amount unit fed), duty
//! positive when heat is added to the reactor.
//!

use crate::{NC, R_SI, SPECIES};

/// Number of elements tracked: C, H, O, N, in that order.
pub const NE: usize = 4;
/// Element names in row order of [`ELEMENT_MATRIX`].
pub const ELEMENTS: [&str; NE] = ["C", "H", "O", "N"];
/// Element matrix `a[e][i]`: atoms of element `e` in one molecule of
/// species `i`, species in crate order
/// `[H2, CO, CO2, CH4, N2, O2, H2O, CH3OH]`.
pub const ELEMENT_MATRIX: [[f64; NC]; NE] = [
    // H2   CO   CO2  CH4  N2   O2   H2O  CH3OH
    [0.0, 1.0, 1.0, 1.0, 0.0, 0.0, 0.0, 1.0], // C
    [2.0, 0.0, 0.0, 4.0, 0.0, 0.0, 2.0, 4.0], // H
    [0.0, 1.0, 2.0, 0.0, 0.0, 2.0, 1.0, 1.0], // O
    [0.0, 0.0, 0.0, 0.0, 2.0, 0.0, 0.0, 0.0], // N
];

/// Solver tolerance: scaled element-balance residual at convergence.
const BALANCE_TOL: f64 = 1.0e-12;
/// Solver tolerance: outer fugacity update is done when every
/// `ln phi_i` moves by less than this.
const LN_PHI_TOL: f64 = 1.0e-13;
/// Iteration caps (solver settings, not physical parameters).
const MAX_NEWTON_ITER: usize = 200;
const MAX_OUTER_ITER: usize = 50;
/// Largest Newton step component accepted without scaling; keeps the
/// exponentials in the element-potential form from overshooting.
const MAX_STEP: f64 = 2.0;

/// Everything that can stop a minimisation. Every variant is a hard
/// error: no partial composition is ever returned.
#[derive(Debug, Clone, PartialEq)]
pub enum GibbsError {
    /// Feed, temperature, pressure, or spec is not a physical input.
    InvalidInput(String),
    /// A supplied expected element-total vector does not match the
    /// feed, or a composition does not close the element balances.
    /// This is the negative-control path: wrong balance, no numbers.
    ElementBalanceMismatch(String),
    /// Newton / outer iteration did not reach the solver tolerance.
    NotConverged(String),
    /// Adiabatic solve found no temperature bracket for the enthalpy
    /// balance inside the allowed temperature range.
    NoTemperatureBracket(String),
    /// The thermo supplier failed (for example a loader record is
    /// missing). Fail-closed: never substituted with a default.
    Thermo(String),
}

impl core::fmt::Display for GibbsError {
    fn fmt(&self, f: &mut core::fmt::Formatter<'_>) -> core::fmt::Result {
        match self {
            GibbsError::InvalidInput(m) => write!(f, "invalid Gibbs input: {m}"),
            GibbsError::ElementBalanceMismatch(m) => {
                write!(f, "element balance mismatch: {m}")
            }
            GibbsError::NotConverged(m) => write!(f, "Gibbs minimiser did not converge: {m}"),
            GibbsError::NoTemperatureBracket(m) => {
                write!(f, "no adiabatic temperature bracket: {m}")
            }
            GibbsError::Thermo(m) => write!(f, "thermo supplier failed: {m}"),
        }
    }
}

impl std::error::Error for GibbsError {}

type Result<T> = core::result::Result<T, GibbsError>;

/// Thermo supplier for the minimiser. Implementations must state one
/// reference state and use it consistently for `g0`, `phi`, and `h`:
/// a reference-state offset between them is a model difference, not a
/// tuning knob (WORKFLOW.md sections 11.2 and 11.7).
pub trait GibbsThermo {
    /// Reference pressure `P0` (Pa) for `g_i0`.
    fn reference_pressure_pa(&self) -> f64;
    /// Pure-component Gibbs energies `g_i0(T)` (J/mol) at the
    /// reference pressure, species in crate order.
    fn g0_j_mol(&self, t_k: f64) -> Result<[f64; NC]>;
    /// Natural logarithms of fugacity coefficients `ln phi_i`
    /// (dimensionless) at temperature `t_k` (K), pressure `p_pa`
    /// (Pa), and mole fractions `y`.
    fn ln_phi(&self, t_k: f64, p_pa: f64, y: &[f64; NC]) -> Result<[f64; NC]>;
    /// Partial molar enthalpies `h_i(T, P, y)` (J/mol) on the same
    /// reference state as `g_i0`, so total enthalpy is
    /// `sum_i n_i h_i` including any departure contribution.
    fn h_partial_j_mol(&self, t_k: f64, p_pa: f64, y: &[f64; NC]) -> Result<[f64; NC]>;
}

/// Options for one minimisation.
#[derive(Debug, Clone, Copy, Default)]
pub struct GibbsOptions {
    /// Optional expected element totals `[C, H, O, N]` (mol of atoms).
    /// When supplied, the feed must reproduce them or the solve is
    /// rejected before any numbers are produced. This is how a harness
    /// pins the basis it read back from the donor side.
    pub expected_element_totals: Option<[f64; NE]>,
    /// Species held inert at their feed amount (restricted
    /// equilibrium): excluded from the minimisation, their element
    /// totals are subtracted from the active balances, and they pass
    /// through unchanged. This is how a kinetically suppressed
    /// reaction channel (for example methanation over a methanol
    /// synthesis catalyst) is represented without fitted constants:
    /// the restriction is stated, not hidden in a rate law.
    pub inert_species: [bool; NC],
}

/// Result of one equilibrium solve, with its residuals so a harness
/// can build a convergence certificate (WORKFLOW.md section 11.9).
#[derive(Debug, Clone, PartialEq)]
pub struct GibbsSolution {
    /// Equilibrium amounts `n_i` (mol), crate species order, all >= 0.
    pub n_mol: [f64; NC],
    /// Equilibrium mole fractions `y_i` (dimensionless).
    pub y: [f64; NC],
    /// Total amount `N` (mol).
    pub total_mol: f64,
    /// Total Gibbs energy `G(T, P, n)` (J) at the solution.
    pub g_total_j: f64,
    /// Element totals of the feed `[C, H, O, N]` (mol of atoms).
    pub element_totals_mol: [f64; NE],
    /// Element closure residual of the solution, per element:
    /// `sum_i a_ei n_i - b_e` (mol of atoms).
    pub element_residual_mol: [f64; NE],
    /// Largest scaled element-balance residual at convergence
    /// (dimensionless; the Newton stopping quantity).
    pub max_scaled_balance_residual: f64,
    /// Largest optimality residual
    /// `|c_i + ln y_i - sum_e a_ei lambda_e|` over species present
    /// (dimensionless, in units of `R T`).
    pub max_kkt_residual: f64,
    /// Element potentials `lambda_e` (dimensionless, divided by
    /// `R T`); zero for elements absent from the feed.
    pub element_potentials: [f64; NE],
    /// Newton iterations summed over outer fugacity updates.
    pub newton_iterations: usize,
    /// Outer fugacity updates performed.
    pub outer_iterations: usize,
}

/// R-401 mode result: temperature specified, duty is the output.
#[derive(Debug, Clone, PartialEq)]
pub struct TemperatureSpecifiedResult {
    pub solution: GibbsSolution,
    /// Heat added to the reactor (J per amount fed); positive is
    /// endothermic duty in, negative is heat removed.
    pub duty_j: f64,
    /// Feed enthalpy at the feed state (J).
    pub h_feed_j: f64,
    /// Product enthalpy at the specified temperature (J).
    pub h_product_j: f64,
}

/// R-402 mode result: adiabatic, outlet temperature is the output.
#[derive(Debug, Clone, PartialEq)]
pub struct AdiabaticResult {
    pub solution: GibbsSolution,
    /// Outlet temperature (K) closing the enthalpy balance.
    pub t_out_k: f64,
    /// Enthalpy closure residual `H_product - H_feed` (J); zero up to
    /// the temperature solve tolerance, reported, never hidden.
    pub h_residual_j: f64,
    pub h_feed_j: f64,
    pub h_product_j: f64,
}

/// Element totals `[C, H, O, N]` (mol of atoms) of a composition.
pub fn element_totals(n_mol: &[f64; NC]) -> [f64; NE] {
    let mut b = [0.0; NE];
    for e in 0..NE {
        let mut sum = 0.0;
        for i in 0..NC {
            sum += at2(&ELEMENT_MATRIX, e, i) * at(n_mol, i);
        }
        set(&mut b, e, sum);
    }
    b
}

/// Reject a composition whose element totals differ from `expected`
/// by more than `rel_tol` relative to each element total (absolute
/// floor 1e-12 mol of atoms). Negative control for harnesses: a wrong
/// balance must produce this error, never a comparison.
pub fn check_element_balance(n_mol: &[f64; NC], expected: &[f64; NE], rel_tol: f64) -> Result<()> {
    let got = element_totals(n_mol);
    for e in 0..NE {
        let want = at(expected, e);
        let diff = (at(&got, e) - want).abs();
        if diff > rel_tol * want.abs() + 1.0e-12 {
            return Err(GibbsError::ElementBalanceMismatch(format!(
                "element {} total {} mol of atoms, expected {}",
                at_str(&ELEMENTS, e),
                at(&got, e),
                want
            )));
        }
    }
    Ok(())
}

/// Minimise `G(T, P, n)` for the element totals implied by
/// `feed_mol`. The feed composition itself only sets the element
/// totals (and the Newton starting point); equilibrium does not
/// remember the feed speciation.
pub fn minimise<T: GibbsThermo>(
    thermo: &T,
    feed_mol: &[f64; NC],
    t_k: f64,
    p_pa: f64,
    options: &GibbsOptions,
) -> Result<GibbsSolution> {
    validate_feed(feed_mol)?;
    validate_t_p(t_k, p_pa)?;
    let b_full = element_totals(feed_mol);
    if let Some(expected) = options.expected_element_totals {
        check_element_balance(feed_mol, &expected, 1.0e-9)?;
    }
    // Restricted equilibrium: inert species pass through at feed
    // amount; the minimisation sees only the active element totals.
    let mut inert_mol = [0.0; NC];
    let mut feed_active = [0.0; NC];
    for i in 0..NC {
        if flag(&options.inert_species, i) {
            set(&mut inert_mol, i, at(feed_mol, i));
        } else {
            set(&mut feed_active, i, at(feed_mol, i));
        }
    }
    let b_inert = element_totals(&inert_mol);
    let mut b = [0.0; NE];
    for e in 0..NE {
        set(&mut b, e, at(&b_full, e) - at(&b_inert, e));
    }
    let p0 = thermo.reference_pressure_pa();
    if !(p0.is_finite() && p0 > 0.0) {
        return Err(GibbsError::Thermo(format!(
            "reference pressure {p0} Pa is not positive and finite"
        )));
    }
    let g0 = thermo.g0_j_mol(t_k)?;
    for i in 0..NC {
        if !at(&g0, i).is_finite() {
            return Err(GibbsError::Thermo(format!(
                "g0 for {} is not finite at {t_k} K",
                at_str(&SPECIES, i)
            )));
        }
    }
    // Active elements are those present in the feed; a species that
    // contains an absent element is exactly zero at equilibrium.
    let mut active_element = [false; NE];
    for e in 0..NE {
        if let Some(slot) = active_element.get_mut(e) {
            *slot = at(&b, e) > 0.0;
        }
    }
    let mut active_species = [false; NC];
    for i in 0..NC {
        let mut ok = true;
        for e in 0..NE {
            if at2(&ELEMENT_MATRIX, e, i) > 0.0 && !flag(&active_element, e) {
                ok = false;
            }
        }
        if let Some(slot) = active_species.get_mut(i) {
            *slot = ok && !flag(&options.inert_species, i);
        }
    }

    let rt = R_SI * t_k;
    let ln_p_ratio = (p_pa / p0).ln();
    let feed_total: f64 = feed_mol.iter().sum();
    let mut y = mole_fractions(feed_mol);
    let mut ln_phi = thermo.ln_phi(t_k, p_pa, &y)?;
    check_finite(&ln_phi, "ln phi")?;

    let mut lambda = [0.0; NE];
    let mut ln_total = feed_total.ln();
    let mut started = false;
    let mut n = [0.0; NC];
    let mut newton_iterations = 0usize;
    let mut outer_iterations = 0usize;
    let mut max_scaled = f64::INFINITY;

    for outer in 0..MAX_OUTER_ITER {
        outer_iterations = outer + 1;
        let mut c = [0.0; NC];
        for i in 0..NC {
            set(&mut c, i, at(&g0, i) / rt + at(&ln_phi, i) + ln_p_ratio);
        }
        // First outer iteration: continuation (homotopy) in c from
        // the feed-implied equilibrium, because a cold Newton start
        // can overshoot by orders of magnitude when c spans the
        // range real Gibbs energies span. Later outer iterations
        // warm-start and only fall back to continuation if needed.
        let solved = if !started {
            started = true;
            continuation(&c, &feed_active, &b, &active_element, &active_species)
        } else {
            match newton(&c, &b, &active_element, &active_species, lambda, ln_total) {
                Ok(v) => Ok(v),
                Err(_) => continuation(&c, &feed_active, &b, &active_element, &active_species),
            }
        };
        let (n_new, lambda_new, ln_total_new, iters, scaled) = solved?;
        n = n_new;
        for i in 0..NC {
            let v = at(&n, i) + at(&inert_mol, i);
            set(&mut n, i, v);
        }
        lambda = lambda_new;
        ln_total = ln_total_new;
        newton_iterations += iters;
        max_scaled = scaled;
        y = mole_fractions(&n);
        let ln_phi_new = thermo.ln_phi(t_k, p_pa, &y)?;
        check_finite(&ln_phi_new, "ln phi")?;
        let mut move_max = 0.0f64;
        for i in 0..NC {
            if flag(&active_species, i) {
                move_max = move_max.max((at(&ln_phi_new, i) - at(&ln_phi, i)).abs());
            }
        }
        ln_phi = ln_phi_new;
        if move_max < LN_PHI_TOL {
            break;
        }
        if outer + 1 == MAX_OUTER_ITER {
            return Err(GibbsError::NotConverged(format!(
                "ln phi still moving by {move_max} after {MAX_OUTER_ITER} outer iterations"
            )));
        }
    }

    // Final quantities with the fugacity coefficients at the solution.
    let mut c = [0.0; NC];
    for i in 0..NC {
        set(&mut c, i, at(&g0, i) / rt + at(&ln_phi, i) + ln_p_ratio);
    }
    let total: f64 = n.iter().sum();
    let mut g_total = 0.0;
    let mut max_kkt = 0.0f64;
    for i in 0..NC {
        let ni = at(&n, i);
        if ni > 0.0 {
            g_total += ni * rt * (at(&c, i) + at(&y, i).ln());
            let mut potential = 0.0;
            for e in 0..NE {
                potential += at2(&ELEMENT_MATRIX, e, i) * at(&lambda, e);
            }
            if flag(&active_species, i) {
                max_kkt = max_kkt.max((at(&c, i) + at(&y, i).ln() - potential).abs());
            }
        }
    }
    let totals_out = element_totals(&n);
    let mut residual = [0.0; NE];
    for e in 0..NE {
        set(&mut residual, e, at(&totals_out, e) - at(&b_full, e));
    }
    Ok(GibbsSolution {
        n_mol: n,
        y,
        total_mol: total,
        g_total_j: g_total,
        element_totals_mol: b_full,
        element_residual_mol: residual,
        max_scaled_balance_residual: max_scaled,
        max_kkt_residual: max_kkt,
        element_potentials: lambda,
        newton_iterations,
        outer_iterations,
    })
}

/// R-401 mode: equilibrium at specified outlet temperature and
/// pressure; duty from the enthalpy difference between product at
/// `(t_out_k, p_out_pa)` and feed at `(t_feed_k, p_feed_pa)`.
#[allow(clippy::too_many_arguments)]
pub fn solve_temperature_specified<T: GibbsThermo>(
    thermo: &T,
    feed_mol: &[f64; NC],
    t_feed_k: f64,
    p_feed_pa: f64,
    t_out_k: f64,
    p_out_pa: f64,
    options: &GibbsOptions,
) -> Result<TemperatureSpecifiedResult> {
    validate_feed(feed_mol)?;
    validate_t_p(t_feed_k, p_feed_pa)?;
    let solution = minimise(thermo, feed_mol, t_out_k, p_out_pa, options)?;
    let h_feed = total_enthalpy(thermo, feed_mol, t_feed_k, p_feed_pa)?;
    let h_product = total_enthalpy(thermo, &solution.n_mol, t_out_k, p_out_pa)?;
    Ok(TemperatureSpecifiedResult {
        solution,
        duty_j: h_product - h_feed,
        h_feed_j: h_feed,
        h_product_j: h_product,
    })
}

/// R-402 mode: adiabatic equilibrium. Outlet temperature closes
/// `H_product(T_out, P_out, n_eq(T_out)) = H_feed`, searched inside
/// `[t_min_k, t_max_k]`; no bracket inside that range is an error,
/// never a clamped temperature (a binding clamp would be a different
/// calculation).
#[allow(clippy::too_many_arguments)]
pub fn solve_adiabatic<T: GibbsThermo>(
    thermo: &T,
    feed_mol: &[f64; NC],
    t_feed_k: f64,
    p_feed_pa: f64,
    p_out_pa: f64,
    t_min_k: f64,
    t_max_k: f64,
    options: &GibbsOptions,
) -> Result<AdiabaticResult> {
    validate_feed(feed_mol)?;
    validate_t_p(t_feed_k, p_feed_pa)?;
    if !(t_min_k.is_finite() && t_max_k.is_finite() && t_min_k > 0.0 && t_max_k > t_min_k) {
        return Err(GibbsError::InvalidInput(format!(
            "adiabatic temperature range [{t_min_k}, {t_max_k}] K is not a positive interval"
        )));
    }
    let h_feed = total_enthalpy(thermo, feed_mol, t_feed_k, p_feed_pa)?;
    let residual_at = |t_k: f64| -> Result<f64> {
        let sol = minimise(thermo, feed_mol, t_k, p_out_pa, options)?;
        Ok(total_enthalpy(thermo, &sol.n_mol, t_k, p_out_pa)? - h_feed)
    };
    // Scan a geometric grid for a sign change, then bisect. The scan
    // makes no monotonicity assumption beyond a sign change existing.
    let grid = 100usize;
    let ratio = (t_max_k / t_min_k).powf(1.0 / grid as f64);
    let mut t_prev = t_min_k;
    let mut f_prev = residual_at(t_prev)?;
    if f_prev == 0.0 {
        return finish_adiabatic(thermo, feed_mol, p_out_pa, t_prev, h_feed, options);
    }
    let mut bracket: Option<(f64, f64, f64, f64)> = None;
    for k in 1..=grid {
        let t = if k == grid {
            t_max_k
        } else {
            t_min_k * ratio.powi(k as i32)
        };
        let f = residual_at(t)?;
        if f == 0.0 {
            return finish_adiabatic(thermo, feed_mol, p_out_pa, t, h_feed, options);
        }
        if f_prev * f < 0.0 {
            bracket = Some((t_prev, t, f_prev, f));
            break;
        }
        t_prev = t;
        f_prev = f;
    }
    let (mut lo, mut hi, mut f_lo, _) = match bracket {
        Some(v) => v,
        None => {
            return Err(GibbsError::NoTemperatureBracket(format!(
                "enthalpy residual has no sign change in [{t_min_k}, {t_max_k}] K"
            )))
        }
    };
    for _ in 0..200 {
        let mid = 0.5 * (lo + hi);
        if hi - lo <= 1.0e-10 * mid {
            lo = mid;
            break;
        }
        let f_mid = residual_at(mid)?;
        if f_lo * f_mid <= 0.0 {
            hi = mid;
        } else {
            lo = mid;
            f_lo = f_mid;
        }
    }
    finish_adiabatic(thermo, feed_mol, p_out_pa, 0.5 * (lo + hi), h_feed, options)
}

fn finish_adiabatic<T: GibbsThermo>(
    thermo: &T,
    feed_mol: &[f64; NC],
    p_out_pa: f64,
    t_out_k: f64,
    h_feed: f64,
    options: &GibbsOptions,
) -> Result<AdiabaticResult> {
    let solution = minimise(thermo, feed_mol, t_out_k, p_out_pa, options)?;
    let h_product = total_enthalpy(thermo, &solution.n_mol, t_out_k, p_out_pa)?;
    Ok(AdiabaticResult {
        solution,
        t_out_k,
        h_residual_j: h_product - h_feed,
        h_feed_j: h_feed,
        h_product_j: h_product,
    })
}

/// Total enthalpy `sum_i n_i h_i(T, P, y)` (J).
pub fn total_enthalpy<T: GibbsThermo>(
    thermo: &T,
    n_mol: &[f64; NC],
    t_k: f64,
    p_pa: f64,
) -> Result<f64> {
    validate_t_p(t_k, p_pa)?;
    let y = mole_fractions(n_mol);
    let h = thermo.h_partial_j_mol(t_k, p_pa, &y)?;
    check_finite(&h, "partial molar enthalpy")?;
    let mut sum = 0.0;
    for i in 0..NC {
        sum += at(n_mol, i) * at(&h, i);
    }
    Ok(sum)
}

fn mole_fractions(n_mol: &[f64; NC]) -> [f64; NC] {
    let total: f64 = n_mol.iter().sum();
    let mut y = [0.0; NC];
    if total > 0.0 {
        for i in 0..NC {
            set(&mut y, i, at(n_mol, i) / total);
        }
    }
    y
}

fn validate_feed(feed_mol: &[f64; NC]) -> Result<()> {
    let mut total = 0.0;
    for i in 0..NC {
        let v = at(feed_mol, i);
        if !v.is_finite() || v < 0.0 {
            return Err(GibbsError::InvalidInput(format!(
                "feed amount of {} is {v} mol; amounts must be finite and >= 0",
                at_str(&SPECIES, i)
            )));
        }
        total += v;
    }
    if total <= 0.0 {
        return Err(GibbsError::InvalidInput(
            "feed total is zero; nothing to equilibrate".to_string(),
        ));
    }
    Ok(())
}

fn validate_t_p(t_k: f64, p_pa: f64) -> Result<()> {
    if !(t_k.is_finite() && t_k > 0.0) {
        return Err(GibbsError::InvalidInput(format!(
            "temperature {t_k} K is not positive and finite"
        )));
    }
    if !(p_pa.is_finite() && p_pa > 0.0) {
        return Err(GibbsError::InvalidInput(format!(
            "pressure {p_pa} Pa is not positive and finite"
        )));
    }
    Ok(())
}

fn check_finite(values: &[f64; NC], what: &str) -> Result<()> {
    for i in 0..NC {
        if !at(values, i).is_finite() {
            return Err(GibbsError::Thermo(format!(
                "{what} for {} is not finite",
                at_str(&SPECIES, i)
            )));
        }
    }
    Ok(())
}

/// Continuation solve: track the equilibrium from `c0`, chosen so
/// the feed speciation itself is the equilibrium (`lambda = 0`,
/// `c0_i = -ln y_i` for species present, large for species absent),
/// to the target `c`, in adaptive steps of the interpolation
/// parameter. Each step warm-starts Newton from the previous
/// solution; a failed step is halved and retried from the last good
/// point. This is what makes the element-potential Newton robust
/// when `c` spans tens of units of `R T`, as real formation Gibbs
/// energies do.
#[allow(clippy::type_complexity)]
fn continuation(
    c: &[f64; NC],
    feed_mol: &[f64; NC],
    b: &[f64; NE],
    active_element: &[bool; NE],
    active_species: &[bool; NC],
) -> Result<([f64; NC], [f64; NE], f64, usize, f64)> {
    let y_feed = mole_fractions(feed_mol);
    let feed_total: f64 = feed_mol.iter().sum();
    let mut c0 = [30.0; NC];
    for i in 0..NC {
        if at(feed_mol, i) > 0.0 {
            set(&mut c0, i, -at(&y_feed, i).ln());
        }
    }
    let mut lambda = [0.0; NE];
    let mut ln_total = feed_total.ln();
    let mut alpha_good = -1.0; // no good point yet; first solve is alpha = 0
    let mut alpha = 0.0;
    let mut step = 0.25;
    let mut total_iters = 0usize;
    let mut last: Option<([f64; NC], [f64; NE], f64, usize, f64)>;
    loop {
        let mut c_alpha = [0.0; NC];
        for i in 0..NC {
            set(
                &mut c_alpha,
                i,
                at(&c0, i) + alpha * (at(c, i) - at(&c0, i)),
            );
        }
        match newton(
            &c_alpha,
            b,
            active_element,
            active_species,
            lambda,
            ln_total,
        ) {
            Ok((n, lambda_new, ln_total_new, iters, scaled)) => {
                total_iters += iters;
                lambda = lambda_new;
                ln_total = ln_total_new;
                alpha_good = alpha;
                last = Some((n, lambda, ln_total, total_iters, scaled));
                if alpha >= 1.0 {
                    break;
                }
                alpha = (alpha + step).min(1.0);
                step = (step * 1.5).min(0.5);
            }
            Err(e) => {
                if alpha_good < 0.0 || step < 1.0e-4 {
                    return Err(e);
                }
                // Retry halfway between the last good point and the
                // failed point, warm-started from the last good
                // solution (lambda/ln_total were not overwritten).
                step = (alpha - alpha_good) * 0.5;
                alpha = alpha_good + step;
            }
        }
    }
    match last {
        Some(v) => Ok(v),
        None => Err(GibbsError::NotConverged(
            "continuation produced no solution".to_string(),
        )),
    }
}

fn active_indices(active_element: &[bool; NE]) -> Vec<usize> {
    let mut idx = Vec::new();
    for e in 0..NE {
        if flag(active_element, e) {
            idx.push(e);
        }
    }
    idx
}

/// Newton solve of the element balances at frozen `c`. Unknowns are
/// the active element potentials plus `ln N`; residuals are scaled by
/// the element totals (and by `N` for the total-amount equation).
/// Returns `(n, lambda, ln N, iterations, max scaled residual)`.
#[allow(clippy::type_complexity)]
fn newton(
    c: &[f64; NC],
    b: &[f64; NE],
    active_element: &[bool; NE],
    active_species: &[bool; NC],
    lambda_start: [f64; NE],
    ln_total_start: f64,
) -> Result<([f64; NC], [f64; NE], f64, usize, f64)> {
    let idx = active_indices(active_element);
    let m = idx.len();
    let dim = m + 1;
    let mut x = [0.0; 5];
    for (r, &e) in idx.iter().enumerate() {
        set5(&mut x, r, at(&lambda_start, e));
    }
    set5(&mut x, m, ln_total_start);

    let amounts = |x: &[f64; 5]| -> [f64; NC] {
        let mut n = [0.0; NC];
        for i in 0..NC {
            if flag(active_species, i) {
                let mut w = at5(x, m) - at(c, i);
                for (r, &e) in idx.iter().enumerate() {
                    w += at2(&ELEMENT_MATRIX, e, i) * at5(x, r);
                }
                // exp(-745) underflows to zero, which is the correct
                // trace limit; the cap only guards overflow during
                // damped steps, it never binds at a solution whose
                // amounts are of feed scale.
                set(&mut n, i, w.min(100.0).exp());
            }
        }
        n
    };
    let residuals = |x: &[f64; 5], n: &[f64; NC]| -> [f64; 5] {
        let mut f = [0.0; 5];
        let totals = element_totals(n);
        for (r, &e) in idx.iter().enumerate() {
            set5(&mut f, r, (at(&totals, e) - at(b, e)) / at(b, e));
        }
        let total: f64 = n.iter().sum();
        let big_n = at5(x, m).exp();
        set5(&mut f, m, (total - big_n) / big_n);
        f
    };
    let norm = |f: &[f64; 5]| -> f64 {
        let mut s = 0.0;
        for r in 0..dim {
            s += at5(f, r) * at5(f, r);
        }
        s.sqrt()
    };

    let mut n = amounts(&x);
    let mut f = residuals(&x, &n);
    let mut f_norm = norm(&f);
    let mut iterations = 0usize;
    loop {
        let max_scaled = (0..dim).map(|r| at5(&f, r).abs()).fold(0.0, f64::max);
        if max_scaled < BALANCE_TOL {
            let mut lambda = [0.0; NE];
            for (r, &e) in idx.iter().enumerate() {
                set(&mut lambda, e, at5(&x, r));
            }
            return Ok((n, lambda, at5(&x, m), iterations, max_scaled));
        }
        if iterations >= MAX_NEWTON_ITER {
            return Err(GibbsError::NotConverged(format!(
                "scaled element-balance residual {max_scaled} after {MAX_NEWTON_ITER} Newton iterations"
            )));
        }
        iterations += 1;
        // Jacobian of the scaled residuals.
        let big_n = at5(&x, m).exp();
        let mut jac = [[0.0; 5]; 5];
        for (r, &e) in idx.iter().enumerate() {
            for (s, &g) in idx.iter().enumerate() {
                let mut sum = 0.0;
                for i in 0..NC {
                    sum += at2(&ELEMENT_MATRIX, e, i) * at2(&ELEMENT_MATRIX, g, i) * at(&n, i);
                }
                set2(&mut jac, r, s, sum / at(b, e));
            }
            let mut sum = 0.0;
            for i in 0..NC {
                sum += at2(&ELEMENT_MATRIX, e, i) * at(&n, i);
            }
            set2(&mut jac, r, m, sum / at(b, e));
        }
        for (s, &g) in idx.iter().enumerate() {
            let mut sum = 0.0;
            for i in 0..NC {
                sum += at2(&ELEMENT_MATRIX, g, i) * at(&n, i);
            }
            set2(&mut jac, m, s, sum / big_n);
        }
        // d/d ln N of (sum n - N)/N is zero: sum n and N scale together.
        set2(&mut jac, m, m, 0.0);
        let mut neg_f = [0.0; 5];
        for r in 0..dim {
            set5(&mut neg_f, r, -at5(&f, r));
        }
        let mut step = match solve_linear(&jac, &neg_f, dim) {
            Some(s) => s,
            None => {
                return Err(GibbsError::NotConverged(
                    "singular element-potential Jacobian".to_string(),
                ))
            }
        };
        let step_max = (0..dim).map(|r| at5(&step, r).abs()).fold(0.0, f64::max);
        if step_max > MAX_STEP {
            for r in 0..dim {
                let scaled = at5(&step, r) * MAX_STEP / step_max;
                set5(&mut step, r, scaled);
            }
        }
        // Backtracking line search on the residual norm.
        let mut scale = 1.0;
        let mut accepted = false;
        for _ in 0..40 {
            let mut x_trial = x;
            for r in 0..dim {
                set5(&mut x_trial, r, at5(&x, r) + scale * at5(&step, r));
            }
            let n_trial = amounts(&x_trial);
            let f_trial = residuals(&x_trial, &n_trial);
            let norm_trial = norm(&f_trial);
            if norm_trial.is_finite() && norm_trial < f_norm {
                x = x_trial;
                n = n_trial;
                f = f_trial;
                f_norm = norm_trial;
                accepted = true;
                break;
            }
            scale *= 0.5;
        }
        if !accepted {
            return Err(GibbsError::NotConverged(format!(
                "line search failed at scaled residual {max_scaled}"
            )));
        }
    }
}

/// Gaussian elimination with partial pivoting for the small dense
/// systems here (dimension at most 5). `None` if singular.
fn solve_linear(a_in: &[[f64; 5]; 5], b_in: &[f64; 5], dim: usize) -> Option<[f64; 5]> {
    let mut a = *a_in;
    let mut b = *b_in;
    for col in 0..dim {
        let mut pivot = col;
        let mut best = at2_5(&a, col, col).abs();
        for row in (col + 1)..dim {
            let v = at2_5(&a, row, col).abs();
            if v > best {
                best = v;
                pivot = row;
            }
        }
        if best < 1.0e-300 {
            return None;
        }
        if pivot != col {
            a.swap(col, pivot);
            b.swap(col, pivot);
        }
        let diag = at2_5(&a, col, col);
        for row in (col + 1)..dim {
            let factor = at2_5(&a, row, col) / diag;
            if factor != 0.0 {
                for k in col..dim {
                    let v = at2_5(&a, row, k) - factor * at2_5(&a, col, k);
                    set2(&mut a, row, k, v);
                }
                let v = at5(&b, row) - factor * at5(&b, col);
                set5(&mut b, row, v);
            }
        }
    }
    let mut x = [0.0; 5];
    for row in (0..dim).rev() {
        let mut sum = at5(&b, row);
        for k in (row + 1)..dim {
            sum -= at2_5(&a, row, k) * at5(&x, k);
        }
        set5(&mut x, row, sum / at2_5(&a, row, row));
    }
    Some(x)
}

// Small accessors: this crate denies indexing/slicing, and every index
// here is a loop bound over a fixed-size array, so out-of-range reads
// return the neutral element instead of panicking.
fn at<const N: usize>(a: &[f64; N], i: usize) -> f64 {
    match a.get(i) {
        Some(v) => *v,
        None => 0.0,
    }
}
fn set<const N: usize>(a: &mut [f64; N], i: usize, v: f64) {
    if let Some(slot) = a.get_mut(i) {
        *slot = v;
    }
}
fn at_str<'a, const N: usize>(a: &[&'a str; N], i: usize) -> &'a str {
    match a.get(i) {
        Some(v) => v,
        None => "",
    }
}
fn flag<const N: usize>(a: &[bool; N], i: usize) -> bool {
    match a.get(i) {
        Some(v) => *v,
        None => false,
    }
}
fn at2(a: &[[f64; NC]; NE], e: usize, i: usize) -> f64 {
    match a.get(e) {
        Some(row) => at(row, i),
        None => 0.0,
    }
}
fn at5(a: &[f64; 5], i: usize) -> f64 {
    match a.get(i) {
        Some(v) => *v,
        None => 0.0,
    }
}
fn set5(a: &mut [f64; 5], i: usize, v: f64) {
    set(a, i, v);
}
fn at2_5(a: &[[f64; 5]; 5], r: usize, s: usize) -> f64 {
    match a.get(r) {
        Some(row) => at5(row, s),
        None => 0.0,
    }
}
fn set2(a: &mut [[f64; 5]; 5], r: usize, s: usize, v: f64) {
    if let Some(row) = a.get_mut(r) {
        set(row, s, v);
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{CH4, CO, CO2, H2, H2O, MEOH, N2, O2};

    /// TEST-ONLY dummy thermo. Round invented numbers, not extracted,
    /// not fitted, not physical: they exist so the minimiser's
    /// mathematics can be checked against analytic equilibrium.
    /// CH4, O2, and CH3OH are given absurdly high formation enthalpy
    /// so the water-gas shift is the only reaction that matters in
    /// the analytic test. `g0(T) = h(T) - T s(T)` with constant Cp,
    /// so g0, h, and the adiabatic balance are mutually consistent.
    struct DummyThermo {
        ln_phi_const: [f64; NC],
    }

    // TEST-ONLY dummy values (see above), crate species order.
    const DUMMY_H0: [f64; NC] = [
        0.0,        // H2
        -110_000.0, // CO
        -390_000.0, // CO2
        200_000.0,  // CH4 (suppressed, test-only)
        0.0,        // N2
        200_000.0,  // O2 (suppressed, test-only)
        -240_000.0, // H2O
        200_000.0,  // CH3OH (suppressed, test-only)
    ];
    const DUMMY_S0: [f64; NC] = [130.0, 200.0, 210.0, 190.0, 190.0, 200.0, 190.0, 240.0];
    const DUMMY_CP: [f64; NC] = [30.0, 30.0, 45.0, 50.0, 30.0, 30.0, 40.0, 60.0];
    const DUMMY_T_REF: f64 = 298.15;

    impl DummyThermo {
        fn ideal() -> DummyThermo {
            DummyThermo {
                ln_phi_const: [0.0; NC],
            }
        }
    }

    impl GibbsThermo for DummyThermo {
        fn reference_pressure_pa(&self) -> f64 {
            101_325.0
        }
        fn g0_j_mol(&self, t_k: f64) -> Result<[f64; NC]> {
            let mut g = [0.0; NC];
            for i in 0..NC {
                let h = at(&DUMMY_H0, i) + at(&DUMMY_CP, i) * (t_k - DUMMY_T_REF);
                let s = at(&DUMMY_S0, i) + at(&DUMMY_CP, i) * (t_k / DUMMY_T_REF).ln();
                set(&mut g, i, h - t_k * s);
            }
            Ok(g)
        }
        fn ln_phi(&self, _t_k: f64, _p_pa: f64, _y: &[f64; NC]) -> Result<[f64; NC]> {
            Ok(self.ln_phi_const)
        }
        fn h_partial_j_mol(&self, t_k: f64, _p_pa: f64, _y: &[f64; NC]) -> Result<[f64; NC]> {
            let mut h = [0.0; NC];
            for i in 0..NC {
                set(
                    &mut h,
                    i,
                    at(&DUMMY_H0, i) + at(&DUMMY_CP, i) * (t_k - DUMMY_T_REF),
                );
            }
            Ok(h)
        }
    }

    fn feed(entries: &[(usize, f64)]) -> [f64; NC] {
        let mut n = [0.0; NC];
        for &(i, v) in entries {
            set(&mut n, i, v);
        }
        n
    }

    fn assert_closure(sol: &GibbsSolution, feed_mol: &[f64; NC]) {
        let want = element_totals(feed_mol);
        let got = element_totals(&sol.n_mol);
        for e in 0..NE {
            let tol = 1.0e-9 * at(&want, e).abs() + 1.0e-12;
            assert!(
                (at(&got, e) - at(&want, e)).abs() <= tol,
                "element {} closure: got {} want {}",
                at_str(&ELEMENTS, e),
                at(&got, e),
                at(&want, e)
            );
        }
        assert!(sol.max_scaled_balance_residual < 1.0e-10);
        assert!(
            sol.max_kkt_residual < 1.0e-8,
            "kkt {}",
            sol.max_kkt_residual
        );
        for i in 0..NC {
            assert!(
                at(&sol.n_mol, i) >= 0.0,
                "negative amount for {}",
                at_str(&SPECIES, i)
            );
        }
    }

    /// Analytic one-reaction equilibrium: CO + H2O <-> CO2 + H2 with
    /// every other species suppressed by the dummy thermo. Extent
    /// solves K = xi^2/(1-xi)^2 for a 1+1 mol feed.
    fn analytic_wgs_extent(thermo: &DummyThermo, t_k: f64) -> f64 {
        let g0 = match thermo.g0_j_mol(t_k) {
            Ok(g) => g,
            Err(e) => panic!("dummy g0 failed: {e}"),
        };
        let dg = at(&g0, CO2) + at(&g0, H2) - at(&g0, CO) - at(&g0, H2O);
        let d_ln_phi = at(&thermo.ln_phi_const, CO2) + at(&thermo.ln_phi_const, H2)
            - at(&thermo.ln_phi_const, CO)
            - at(&thermo.ln_phi_const, H2O);
        let k = (-dg / (R_SI * t_k) - d_ln_phi).exp();
        k.sqrt() / (1.0 + k.sqrt())
    }

    #[test]
    fn equilibrium_matches_analytic_one_reaction_case() {
        let thermo = DummyThermo::ideal();
        let feed_mol = feed(&[(CO, 1.0), (H2O, 1.0)]);
        for t_k in [700.0, 1000.0, 1300.0] {
            let sol = minimise(
                &thermo,
                &feed_mol,
                t_k,
                3_800_000.0,
                &GibbsOptions::default(),
            )
            .unwrap_or_else(|e| panic!("minimise failed at {t_k} K: {e}"));
            let xi = analytic_wgs_extent(&thermo, t_k);
            assert!(
                (at(&sol.n_mol, CO2) - xi).abs() < 1.0e-7,
                "T={t_k}: n_CO2 {} vs analytic extent {xi}",
                at(&sol.n_mol, CO2)
            );
            assert!((at(&sol.n_mol, H2) - xi).abs() < 1.0e-7);
            assert!((at(&sol.n_mol, CO) - (1.0 - xi)).abs() < 1.0e-7);
            assert_closure(&sol, &feed_mol);
        }
    }

    #[test]
    fn nonideal_fugacity_shifts_equilibrium_as_analytic() {
        // Constant (composition-independent) ln phi, test-only: the
        // equilibrium constant picks up exp(-sum nu_i ln phi_i).
        let mut ln_phi_const = [0.0; NC];
        set(&mut ln_phi_const, CO2, -0.5);
        set(&mut ln_phi_const, CO, 0.25);
        let thermo = DummyThermo { ln_phi_const };
        let feed_mol = feed(&[(CO, 1.0), (H2O, 1.0)]);
        let t_k = 1000.0;
        let sol = minimise(
            &thermo,
            &feed_mol,
            t_k,
            3_800_000.0,
            &GibbsOptions::default(),
        )
        .unwrap_or_else(|e| panic!("minimise failed: {e}"));
        let xi = analytic_wgs_extent(&thermo, t_k);
        assert!(
            (at(&sol.n_mol, CO2) - xi).abs() < 1.0e-7,
            "n_CO2 {} vs analytic {xi}",
            at(&sol.n_mol, CO2)
        );
        assert_closure(&sol, &feed_mol);
    }

    #[test]
    fn element_closure_for_smr_like_feed() {
        let thermo = DummyThermo::ideal();
        // CH4 + steam + inert, no oxygen, no products in feed.
        let feed_mol = feed(&[(CH4, 1.0), (H2O, 1.85), (N2, 0.05), (CO2, 0.02)]);
        let sol = minimise(
            &thermo,
            &feed_mol,
            1123.15,
            3_800_000.0,
            &GibbsOptions::default(),
        )
        .unwrap_or_else(|e| panic!("minimise failed: {e}"));
        assert_closure(&sol, &feed_mol);
        // Species absent from the feed are created by the minimiser.
        assert!(at(&sol.n_mol, H2) > 0.1);
        assert!(at(&sol.n_mol, CO) > 0.1);
    }

    #[test]
    fn trace_and_absent_species() {
        let thermo = DummyThermo::ideal();
        // No nitrogen anywhere: N2 must be exactly zero, not a floor.
        let feed_mol = feed(&[(CO, 1.0), (H2O, 1.0)]);
        let sol = minimise(
            &thermo,
            &feed_mol,
            1000.0,
            101_325.0,
            &GibbsOptions::default(),
        )
        .unwrap_or_else(|e| panic!("minimise failed: {e}"));
        assert_eq!(at(&sol.n_mol, N2), 0.0);
        // Suppressed species stay at trace level, never negative.
        assert!(at(&sol.n_mol, O2) >= 0.0 && at(&sol.n_mol, O2) < 1.0e-9);
        assert!(at(&sol.n_mol, CH4) >= 0.0 && at(&sol.n_mol, CH4) < 1.0e-9);
        assert!(at(&sol.n_mol, MEOH) >= 0.0 && at(&sol.n_mol, MEOH) < 1.0e-9);
        assert_closure(&sol, &feed_mol);

        // Trace feed species (1e-9 mol) and a pure inert feed.
        let trace_feed = feed(&[(H2, 1.0), (N2, 1.0e-9)]);
        let sol = minimise(
            &thermo,
            &trace_feed,
            1000.0,
            101_325.0,
            &GibbsOptions::default(),
        )
        .unwrap_or_else(|e| panic!("trace minimise failed: {e}"));
        assert_closure(&sol, &trace_feed);
        assert!((at(&sol.n_mol, H2) - 1.0).abs() < 1.0e-12);
        assert!((at(&sol.n_mol, N2) - 1.0e-9).abs() < 1.0e-15);

        let inert_feed = feed(&[(N2, 2.0)]);
        let sol = minimise(
            &thermo,
            &inert_feed,
            1000.0,
            101_325.0,
            &GibbsOptions::default(),
        )
        .unwrap_or_else(|e| panic!("inert minimise failed: {e}"));
        assert_closure(&sol, &inert_feed);
        assert!((at(&sol.n_mol, N2) - 2.0).abs() < 1.0e-12);
    }

    #[test]
    fn gibbs_energy_does_not_increase() {
        let thermo = DummyThermo::ideal();
        let feed_mol = feed(&[(CH4, 1.0), (H2O, 2.0), (O2, 0.1), (N2, 0.4)]);
        let t_k = 1100.0;
        let p_pa = 3_600_000.0;
        let sol = minimise(&thermo, &feed_mol, t_k, p_pa, &GibbsOptions::default())
            .unwrap_or_else(|e| panic!("minimise failed: {e}"));
        assert_closure(&sol, &feed_mol);
        // G of the feed speciation at the same T, P, from the dummy
        // thermo directly.
        let g0 = thermo.g0_j_mol(t_k).unwrap_or_else(|e| panic!("{e}"));
        let y_feed = mole_fractions(&feed_mol);
        let mut g_feed = 0.0;
        for i in 0..NC {
            if at(&feed_mol, i) > 0.0 {
                g_feed += at(&feed_mol, i)
                    * (at(&g0, i) + R_SI * t_k * (at(&y_feed, i) * p_pa / 101_325.0).ln());
            }
        }
        assert!(
            sol.g_total_j <= g_feed + 1.0e-6,
            "G rose: {} -> {}",
            g_feed,
            sol.g_total_j
        );
    }

    #[test]
    fn temperature_specified_duty_closes_enthalpy() {
        let thermo = DummyThermo::ideal();
        let feed_mol = feed(&[(CO, 1.0), (H2O, 1.0)]);
        let out = solve_temperature_specified(
            &thermo,
            &feed_mol,
            800.0,
            3_800_000.0,
            1123.15,
            3_800_000.0,
            &GibbsOptions::default(),
        )
        .unwrap_or_else(|e| panic!("R-401 mode failed: {e}"));
        assert_closure(&out.solution, &feed_mol);
        let h_feed = total_enthalpy(&thermo, &feed_mol, 800.0, 3_800_000.0)
            .unwrap_or_else(|e| panic!("{e}"));
        let h_prod = total_enthalpy(&thermo, &out.solution.n_mol, 1123.15, 3_800_000.0)
            .unwrap_or_else(|e| panic!("{e}"));
        assert!((out.duty_j - (h_prod - h_feed)).abs() < 1.0e-6);
        assert!((out.h_feed_j - h_feed).abs() < 1.0e-9);
        assert!((out.h_product_j - h_prod).abs() < 1.0e-9);
    }

    #[test]
    fn adiabatic_energy_closure_and_temperature_rise() {
        let thermo = DummyThermo::ideal();
        // Water-gas shift is exothermic under the dummy thermo, so
        // the adiabatic outlet must be hotter than the feed.
        let feed_mol = feed(&[(CO, 1.0), (H2O, 1.0)]);
        let out = solve_adiabatic(
            &thermo,
            &feed_mol,
            800.0,
            3_800_000.0,
            3_800_000.0,
            200.0,
            4000.0,
            &GibbsOptions::default(),
        )
        .unwrap_or_else(|e| panic!("R-402 mode failed: {e}"));
        assert_closure(&out.solution, &feed_mol);
        assert!(out.t_out_k > 800.0, "T_out {} did not rise", out.t_out_k);
        let h_feed = total_enthalpy(&thermo, &feed_mol, 800.0, 3_800_000.0)
            .unwrap_or_else(|e| panic!("{e}"));
        let h_prod = total_enthalpy(&thermo, &out.solution.n_mol, out.t_out_k, 3_800_000.0)
            .unwrap_or_else(|e| panic!("{e}"));
        assert!(
            (h_prod - h_feed).abs() <= 1.0e-6 * h_feed.abs(),
            "adiabatic closure: H {h_feed} -> {h_prod}"
        );
        assert!((out.h_residual_j - (h_prod - h_feed)).abs() < 1.0e-6);
    }

    #[test]
    fn wrong_element_balance_is_rejected() {
        let thermo = DummyThermo::ideal();
        let feed_mol = feed(&[(CO, 1.0), (H2O, 1.0)]);
        // Negative control: expected totals that the feed does not
        // have must stop the solve with no composition returned.
        let wrong = GibbsOptions {
            expected_element_totals: Some([2.0, 2.0, 2.0, 0.0]),
            ..GibbsOptions::default()
        };
        match minimise(&thermo, &feed_mol, 1000.0, 101_325.0, &wrong) {
            Err(GibbsError::ElementBalanceMismatch(_)) => {}
            other => panic!("wrong element balance not rejected: {other:?}"),
        }
        // The correct expected totals pass.
        let right = GibbsOptions {
            expected_element_totals: Some(element_totals(&feed_mol)),
            ..GibbsOptions::default()
        };
        assert!(minimise(&thermo, &feed_mol, 1000.0, 101_325.0, &right).is_ok());
        // check_element_balance rejects a perturbed composition.
        let mut perturbed = feed_mol;
        set(&mut perturbed, CO2, 0.5);
        assert!(matches!(
            check_element_balance(&perturbed, &element_totals(&feed_mol), 1.0e-9),
            Err(GibbsError::ElementBalanceMismatch(_))
        ));
        assert!(check_element_balance(&feed_mol, &element_totals(&feed_mol), 1.0e-9).is_ok());
    }

    #[test]
    fn invalid_inputs_are_rejected() {
        let thermo = DummyThermo::ideal();
        let opts = GibbsOptions::default();
        assert!(minimise(&thermo, &[0.0; NC], 1000.0, 101_325.0, &opts).is_err());
        let negative = feed(&[(CO, -1.0), (H2O, 2.0)]);
        assert!(minimise(&thermo, &negative, 1000.0, 101_325.0, &opts).is_err());
        let ok_feed = feed(&[(CO, 1.0), (H2O, 1.0)]);
        assert!(minimise(&thermo, &ok_feed, -5.0, 101_325.0, &opts).is_err());
        assert!(minimise(&thermo, &ok_feed, 1000.0, 0.0, &opts).is_err());
        assert!(solve_adiabatic(
            &thermo, &ok_feed, 800.0, 101_325.0, 101_325.0, 4000.0, 200.0, &opts
        )
        .is_err());
    }
}

//! Equation-oriented (EO) Newton solver: free variables are the unpinned
//! registry variables; the Jacobian of the scaled residuals with
//! respect to the free variables is assembled exactly by forward-mode
//! Dual seeding through the shared `Scalar` physics; a damped Newton
//! iteration with backtracking line search, variable scaling, an
//! explicit iteration cap, and stagnation, divergence, non-finite, and
//! singular-pivot detection returns a structured report. No panics.
//!
//! The solver is model-generic through [`ResidualModel`]: the Phase 1
//! four-unit slice and the Phase 2 full 46-stream plant share it. The
//! adjoint sensitivity screen of `eo_sim/DESIGN.md` Phase 2 also lives
//! here ([`adjoint_sensitivities`]).

use crate::linalg::{solve_dense, solve_least_squares, LmNormal};
use crate::registry::{f_idx, residuals, Variable, FRESH, N_EQS};
use eo_physics::Dual;

/// A residual model the solver and adjoint screen can evaluate: scaled
/// residuals at plain values and at Dual-seeded values (exact partial
/// derivatives), plus the flow variable used to anchor the homogeneous
/// flow-scaling gauge when no flow or extent variable is pinned.
pub struct ResidualModel<'a> {
    pub n_eqs: usize,
    pub residuals_f64: &'a dyn Fn(&[f64]) -> Vec<f64>,
    pub residuals_dual: &'a dyn Fn(&[Dual]) -> Vec<Dual>,
    pub gauge_var: Option<usize>,
    /// Equation incidence (variable indices per equation row) when
    /// available: the Jacobian then seeds graph-coloured column
    /// groups (columns sharing no row seed together), so stage-local
    /// Dual physics is evaluated once per colour per Newton
    /// iteration instead of once per free variable (Phase 3).
    pub incidence: Option<&'a [Vec<usize>]>,
}

/// The Phase 1 four-unit slice as a [`ResidualModel`].
pub fn slice_model<'a>(
    f: &'a dyn Fn(&[f64]) -> Vec<f64>,
    d: &'a dyn Fn(&[Dual]) -> Vec<Dual>,
) -> ResidualModel<'a> {
    ResidualModel {
        n_eqs: N_EQS,
        residuals_f64: f,
        residuals_dual: d,
        gauge_var: Some(f_idx(FRESH)),
        incidence: None,
    }
}

/// Newton iteration cap.
pub const MAX_ITERATIONS: usize = 60;
/// Convergence target on the maximum scaled residual.
pub const RESIDUAL_TOL: f64 = 1e-12;

/// Structured EO solve report.
#[derive(Clone, Debug)]
pub struct SolveReport {
    pub converged: bool,
    pub iterations: usize,
    pub max_residual: f64,
    pub reason: Option<String>,
    /// Registry values at the end of the solve (the converged state when
    /// `converged`, otherwise the last iterate).
    pub values: Vec<f64>,
}

fn max_abs(v: &[f64]) -> f64 {
    v.iter().fold(0.0f64, |acc, x| acc.max(x.abs()))
}

fn merit(v: &[f64]) -> f64 {
    // RMS plus half the maximum scaled residual; non-finite maps to
    // infinity so the line search rejects the step. A pure RMS merit
    // has spurious least-squares plateaus in the T-402 pinch (many
    // methanol balances offset by a constant), where steps that cut
    // the worst residual but raise the RMS slightly are rejected and
    // Newton crawls; the max term keeps those steps attractive.
    let mut sum = 0.0f64;
    let mut worst = 0.0f64;
    for x in v {
        if !x.is_finite() {
            return f64::INFINITY;
        }
        sum += x * x;
        worst = worst.max(x.abs());
    }
    (sum / v.len().max(1) as f64).sqrt() + 0.5 * worst
}

/// Assemble the Jacobian of the residuals with respect to `free`
/// variables at `x`, by Dual seeding one free variable at a time.
/// Returns rows (equations) of columns (free variables), unscaled.
pub fn jacobian(x: &[f64], free: &[usize]) -> Vec<Vec<f64>> {
    let f = |v: &[f64]| residuals::<f64>(v);
    let d = |v: &[Dual]| residuals::<Dual>(v);
    jacobian_model(x, free, &slice_model(&f, &d))
}

/// Jacobian of a model's residuals with respect to `free` variables.
pub fn jacobian_model(
    x: &[f64],
    free: &[usize],
    model: &ResidualModel<'_>,
) -> Vec<Vec<f64>> {
    let mut jac: Vec<Vec<f64>> = vec![vec![0.0; free.len()]; model.n_eqs];
    if let Some(incidence) = model.incidence {
        if incidence.len() == model.n_eqs {
            return jacobian_colored(x, free, model, incidence, jac);
        }
    }
    for (col, &var) in free.iter().enumerate() {
        let mut xd: Vec<Dual> = x.iter().map(|v| Dual::constant(*v)).collect();
        if let Some(slot) = xd.get_mut(var) {
            *slot = Dual::variable(match x.get(var) {
                Some(v) => *v,
                None => 0.0,
            });
        }
        let rd = (model.residuals_dual)(&xd);
        for (row, d) in rd.iter().enumerate() {
            if let Some(jrow) = jac.get_mut(row) {
                if let Some(slot) = jrow.get_mut(col) {
                    *slot = d.der;
                }
            }
        }
    }
    jac
}

/// Jacobian by graph-coloured Dual seeding: free columns that share
/// no equation row are seeded in one residual evaluation; each row's
/// derivative then belongs to the single seeded column in its
/// incidence. Greedy colouring in free-column order.
fn jacobian_colored(
    x: &[f64],
    free: &[usize],
    model: &ResidualModel<'_>,
    incidence: &[Vec<usize>],
    mut jac: Vec<Vec<f64>>,
) -> Vec<Vec<f64>> {
    let n_vars = x.len();
    // Column index per variable (usize::MAX when pinned).
    let mut col_of: Vec<usize> = vec![usize::MAX; n_vars];
    for (col, &var) in free.iter().enumerate() {
        if let Some(slot) = col_of.get_mut(var) {
            *slot = col;
        }
    }
    // Rows per free column.
    let mut col_rows: Vec<Vec<usize>> = vec![Vec::new(); free.len()];
    for (row, vars) in incidence.iter().enumerate() {
        for &var in vars {
            if let Some(&col) = col_of.get(var) {
                if col != usize::MAX {
                    if let Some(rows) = col_rows.get_mut(col) {
                        rows.push(row);
                    }
                }
            }
        }
    }
    // Greedy colouring: a column cannot reuse the colour of any
    // earlier column sharing a row.
    let mut color_of: Vec<usize> = vec![usize::MAX; free.len()];
    let mut n_colors = 0usize;
    for col in 0..free.len() {
        let mut forbidden: Vec<bool> = vec![false; n_colors + 1];
        if let Some(rows) = col_rows.get(col) {
            for &row in rows {
                if let Some(vars) = incidence.get(row) {
                    for &var in vars {
                        if let Some(&other) = col_of.get(var) {
                            if other != usize::MAX && other < col {
                                if let Some(&color) = color_of.get(other) {
                                    if color != usize::MAX {
                                        if let Some(slot) =
                                            forbidden.get_mut(color)
                                        {
                                            *slot = true;
                                        }
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }
        let mut color = 0usize;
        while forbidden.get(color).copied().unwrap_or(false) {
            color += 1;
        }
        if let Some(slot) = color_of.get_mut(col) {
            *slot = color;
        }
        n_colors = n_colors.max(color + 1);
    }
    for color in 0..n_colors {
        let mut xd: Vec<Dual> =
            x.iter().map(|v| Dual::constant(*v)).collect();
        for (col, &var) in free.iter().enumerate() {
            if color_of.get(col).copied() == Some(color) {
                if let Some(slot) = xd.get_mut(var) {
                    *slot = Dual::variable(match x.get(var) {
                        Some(v) => *v,
                        None => 0.0,
                    });
                }
            }
        }
        let rd = (model.residuals_dual)(&xd);
        for (col, _var) in free.iter().enumerate() {
            if color_of.get(col).copied() != Some(color) {
                continue;
            }
            if let Some(rows) = col_rows.get(col) {
                for &row in rows {
                    let der = match rd.get(row) {
                        Some(d) => d.der,
                        None => 0.0,
                    };
                    if let Some(jrow) = jac.get_mut(row) {
                        if let Some(slot) = jrow.get_mut(col) {
                            *slot = der;
                        }
                    }
                }
            }
        }
    }
    jac
}

/// Solve the EO system from guess `x0` with the pinned flags in `vars`
/// (pinned values are taken from `x0` and held fixed). The free-variable
/// count must equal the equation count.
pub fn solve_eo(vars: &[Variable], x0: &[f64]) -> SolveReport {
    let f = |v: &[f64]| residuals::<f64>(v);
    let d = |v: &[Dual]| residuals::<Dual>(v);
    solve_eo_model(vars, x0, &slice_model(&f, &d))
}

/// Solve a model's EO system from guess `x0` with the pinned flags in
/// `vars` (pinned values are taken from `x0` and held fixed).
pub fn solve_eo_model(
    vars: &[Variable],
    x0: &[f64],
    model: &ResidualModel<'_>,
) -> SolveReport {
    solve_eo_model_capped(vars, x0, model, MAX_ITERATIONS)
}

/// [`solve_eo_model`] with a hard Newton iteration cap (the sweep
/// engine's per-point cap, Phase 3).
pub fn solve_eo_model_capped(
    vars: &[Variable],
    x0: &[f64],
    model: &ResidualModel<'_>,
    max_iterations: usize,
) -> SolveReport {
    let free: Vec<usize> = vars
        .iter()
        .enumerate()
        .filter(|(_, v)| !v.pinned)
        .map(|(i, _)| i)
        .collect();
    let mut x: Vec<f64> = x0.to_vec();
    if x.len() != vars.len() {
        return SolveReport {
            converged: false,
            iterations: 0,
            max_residual: f64::INFINITY,
            reason: Some("guess length does not match the registry".to_string()),
            values: x,
        };
    }
    if free.len() != model.n_eqs {
        let r = (model.residuals_f64)(&x);
        return SolveReport {
            converged: false,
            iterations: 0,
            max_residual: max_abs(&r),
            reason: Some(format!(
                "degrees of freedom {}: {} free variables for {} equations",
                free.len() as i64 - model.n_eqs as i64,
                free.len(),
                model.n_eqs
            )),
            values: x,
        };
    }
    for v in &x {
        if !v.is_finite() {
            return SolveReport {
                converged: false,
                iterations: 0,
                max_residual: f64::INFINITY,
                reason: Some("non-finite initial guess".to_string()),
                values: x,
            };
        }
    }
    let scales: Vec<f64> = free
        .iter()
        .map(|&i| match vars.get(i) {
            Some(v) => v.scale,
            None => 1.0,
        })
        .collect();
    let mut r = (model.residuals_f64)(&x);
    let mut r_max = max_abs(&r);
    if !r_max.is_finite() {
        return SolveReport {
            converged: false,
            iterations: 0,
            max_residual: r_max,
            reason: Some("non-finite residual at the initial guess".to_string()),
            values: x,
        };
    }
    // Gauge fixing. Every equation is homogeneous in the stream flows
    // and extents jointly (balances and enthalpy scale with them;
    // summation, equilibrium, split, temperature, and pressure
    // equations are scale-invariant), so when no flow or extent
    // variable is pinned -- pinning a composition and releasing
    // fresh.F is the Phase 1 case -- the Jacobian is singular along
    // the joint scaling direction and the flow scale is numerically
    // free. The damped steps then carry a heavy anchor holding
    // fresh.F at its initial value, which fixes the gauge at the
    // current scale instead of drifting or collapsing along it. A
    // shifted composition target in this configuration is infeasible
    // (compositions are scale-invariant) and reports non-convergence
    // with the last converged state kept by the caller.
    let scale_pinned = vars.iter().any(|v| {
        v.pinned && (v.id.ends_with(".F") || v.id.starts_with("xi_"))
    });
    let gauge_col: Option<usize> = if scale_pinned {
        None
    } else {
        match model.gauge_var {
            Some(gauge) => free.iter().position(|&var| var == gauge),
            None => None,
        }
    };
    let mut iterations = 0usize;
    while r_max >= RESIDUAL_TOL {
        if iterations >= max_iterations {
            return SolveReport {
                converged: false,
                iterations,
                max_residual: r_max,
                reason: Some(format!(
                    "iteration cap {max_iterations} reached at max residual {r_max:.3e}"
                )),
                values: x,
            };
        }
        iterations += 1;
        // Column-scaled Jacobian: J_scaled[i][j] = J[i][j] * scale_j, so
        // the solved step is in units of each variable's typical size.
        let mut jac = jacobian_model(&x, &free, model);
        for row in jac.iter_mut() {
            for (col, entry) in row.iter_mut().enumerate() {
                let s = match scales.get(col) {
                    Some(v) => *v,
                    None => 1.0,
                };
                *entry *= s;
            }
        }
        let neg: Vec<f64> = r.iter().map(|v| -v).collect();
        let current_merit = merit(&r);
        // Unclipped damped Newton with diagonal PTC/LM regularisation
        // (Phase 3): candidate steps are the direct Newton step at
        // fractions 1, 1/2, 1/4, 1/8 and, when none of those cuts the
        // merit decisively, LM steps over a damping grid at full
        // length. The candidate with the lowest merit wins; a step
        // that only improves at a tiny fraction is a stall, and the
        // response is stronger damping, not a crawl. The last resort
        // accepts any improving fraction, so genuinely stiff feasible
        // points still move.
        let mut best: Option<(Vec<f64>, Vec<f64>, f64, f64)> = None;
        let mut tried_any = false;
        let consider = |cand: Option<(Vec<f64>, Vec<f64>, f64, f64)>,
                            best: &mut Option<(Vec<f64>, Vec<f64>, f64, f64)>| {
            if let Some(cand) = cand {
                let better = match best {
                    Some(current) => cand.3 < current.3,
                    None => true,
                };
                if better {
                    *best = Some(cand);
                }
            }
        };
        if gauge_col.is_none() {
            if let Some(step) = solve_dense(&jac, &neg) {
                tried_any = true;
                for lambda in [1.0, 0.7, 0.5, 0.35, 0.25, 0.17, 0.12, 0.08, 0.05] {
                    let cand =
                        eval_step(model, &x, &free, &scales, &step, lambda);
                    consider(cand, &mut best);
                }
            }
        }
        let decisive = match &best {
            Some(cand) => cand.3 < 0.3 * current_merit || cand.2 < RESIDUAL_TOL,
            None => false,
        };
        if !decisive {
            // Damping grid over one shared normal matrix; stop as
            // soon as a candidate cuts the merit decisively.
            let normal = LmNormal::build(&jac, &neg, gauge_col);
            // Wider damping grid on small systems (slice gauge
            // anchoring needs the extremes; each factorisation is
            // cheap there), trimmed grid at full-plant size.
            let mu_grid: &[f64] = if model.n_eqs < 300 {
                &[1e-8, 1e-6, 1e-4, 1e-3, 1e-2, 0.1, 1.0, 10.0, 100.0]
            } else {
                &[1e-6, 1e-4, 1e-3, 1e-2, 0.1, 1.0]
            };
            for &mu_rel in mu_grid {
                let step = match &normal {
                    Some(normal) => normal.solve(mu_rel),
                    None => lm_step(&jac, &neg, mu_rel, gauge_col),
                };
                if let Some(step) = step {
                    tried_any = true;
                    consider(
                        eval_step(model, &x, &free, &scales, &step, 1.0),
                        &mut best,
                    );
                }
            }
        }
        let mut accepted: Option<(Vec<f64>, Vec<f64>, f64, f64)> = match best {
            Some(cand) if cand.3 < current_merit * (1.0 - 1e-4) || cand.2 < RESIDUAL_TOL => {
                Some(cand)
            }
            _ => None,
        };
        if accepted.is_none() {
            // Last resort: any improving fraction of a heavily damped
            // step (gauge anchoring included when active).
            if let Some(step) = lm_step(&jac, &neg, 1e-2, gauge_col) {
                tried_any = true;
                accepted =
                    line_search(model, &x, &free, &scales, &step, current_merit, 0.0)
                        .map(|(cand, cand_r, cand_max, _lambda)| {
                            let cand_merit = merit(&cand_r);
                            (cand, cand_r, cand_max, cand_merit)
                        });
            }
        }
        if !tried_any {
            return SolveReport {
                converged: false,
                iterations,
                max_residual: r_max,
                reason: Some(
                    "singular Jacobian (pivot below 1e-12 of matrix scale)".to_string(),
                ),
                values: x,
            };
        }
        match accepted {
            Some((cand, cand_r, cand_max, _cand_merit)) => {
                if cand_max > 1e12 {
                    return SolveReport {
                        converged: false,
                        iterations,
                        max_residual: cand_max,
                        reason: Some("divergence: max residual above 1e12".to_string()),
                        values: x,
                    };
                }
                x = cand;
                r = cand_r;
                r_max = cand_max;
            }
            None => {
                return SolveReport {
                    converged: false,
                    iterations,
                    max_residual: r_max,
                    reason: Some(format!(
                        "stagnation: line search found no improving step at max residual {r_max:.3e}"
                    )),
                    values: x,
                }
            }
        }
    }
    SolveReport {
        converged: true,
        iterations,
        max_residual: r_max,
        reason: None,
        values: x,
    }
}

/// Backtracking line search along a scaled step. Returns the accepted
/// candidate values, residuals, and maximum residual.
fn line_search(
    model: &ResidualModel<'_>,
    x: &[f64],
    free: &[usize],
    scales: &[f64],
    step_scaled: &[f64],
    current_merit: f64,
    min_lambda: f64,
) -> Option<(Vec<f64>, Vec<f64>, f64, f64)> {
    let mut lambda = 1.0f64;
    for _ in 0..50 {
        if lambda < min_lambda {
            return None;
        }
        let mut cand = x.to_vec();
        for (col, &var) in free.iter().enumerate() {
            let ds = match step_scaled.get(col) {
                Some(v) => *v,
                None => 0.0,
            };
            let s = match scales.get(col) {
                Some(v) => *v,
                None => 1.0,
            };
            if let Some(slot) = cand.get_mut(var) {
                *slot += lambda * ds * s;
            }
        }
        let cand_r = (model.residuals_f64)(&cand);
        let cand_max = max_abs(&cand_r);
        let cand_merit = merit(&cand_r);
        if cand_max.is_finite()
            && (cand_max < RESIDUAL_TOL
                || cand_merit < current_merit * (1.0 - 1e-4 * lambda))
        {
            return Some((cand, cand_r, cand_max, lambda));
        }
        lambda *= 0.5;
    }
    None
}

/// Levenberg-Marquardt damped step: minimises
/// `||J d - neg||^2 + mu_rel * sum_j (||J_:,j|| d_j)^2` over the scaled
/// step `d`, solved as a stacked least-squares problem by QR. The
/// Marquardt column scaling keeps the damping relative to each
/// variable's residual sensitivity. When `gauge_col` is set, a heavy
/// anchor row additionally holds that variable's step at zero (gauge
/// fixing for the homogeneous flow scaling, see `solve_eo`).
fn lm_step(
    jac: &[Vec<f64>],
    neg: &[f64],
    mu_rel: f64,
    gauge_col: Option<usize>,
) -> Option<Vec<f64>> {
    // Normal equations with Marquardt diagonal scaling (fast at
    // full-plant size); QR least squares on the stacked system as
    // fallback when the normal matrix is not positive definite.
    if let Some(normal) = LmNormal::build(jac, neg, gauge_col) {
        if let Some(step) = normal.solve(mu_rel) {
            return Some(step);
        }
    }
    let rows = jac.len();
    let cols = match jac.first() {
        Some(row) => row.len(),
        None => return None,
    };
    let mut col_norm: Vec<f64> = vec![0.0; cols];
    for row in jac {
        for (col, entry) in row.iter().enumerate() {
            if let Some(slot) = col_norm.get_mut(col) {
                *slot += entry * entry;
            }
        }
    }
    for slot in col_norm.iter_mut() {
        *slot = slot.sqrt().max(1e-12);
    }
    let sqrt_mu = mu_rel.sqrt();
    let extra = cols + if gauge_col.is_some() { 1 } else { 0 };
    let mut a: Vec<Vec<f64>> = Vec::with_capacity(rows + extra);
    for row in jac {
        a.push(row.clone());
    }
    for col in 0..cols {
        let mut damp_row = vec![0.0f64; cols];
        if let Some(slot) = damp_row.get_mut(col) {
            let norm = match col_norm.get(col) {
                Some(v) => *v,
                None => 1.0,
            };
            *slot = sqrt_mu * norm;
        }
        a.push(damp_row);
    }
    if let Some(col) = gauge_col {
        let mut anchor_row = vec![0.0f64; cols];
        if let Some(slot) = anchor_row.get_mut(col) {
            let norm = match col_norm.get(col) {
                Some(v) => *v,
                None => 1.0,
            };
            *slot = 1e8 * norm;
        }
        a.push(anchor_row);
    }
    let mut b: Vec<f64> = Vec::with_capacity(rows + extra);
    b.extend_from_slice(neg);
    b.resize(rows + extra, 0.0);
    solve_least_squares(&a, &b)
}

/// Evaluate a scaled step at fraction `lambda`: candidate values,
/// residuals, maximum residual, and merit, when finite.
fn eval_step(
    model: &ResidualModel<'_>,
    x: &[f64],
    free: &[usize],
    scales: &[f64],
    step_scaled: &[f64],
    lambda: f64,
) -> Option<(Vec<f64>, Vec<f64>, f64, f64)> {
    let mut cand = x.to_vec();
    for (col, &var) in free.iter().enumerate() {
        let ds = match step_scaled.get(col) {
            Some(v) => *v,
            None => 0.0,
        };
        let s = match scales.get(col) {
            Some(v) => *v,
            None => 1.0,
        };
        if let Some(slot) = cand.get_mut(var) {
            *slot += lambda * ds * s;
        }
    }
    let cand_r = (model.residuals_f64)(&cand);
    let cand_max = max_abs(&cand_r);
    let cand_merit = merit(&cand_r);
    if cand_max.is_finite() && cand_merit.is_finite() {
        Some((cand, cand_r, cand_max, cand_merit))
    } else {
        None
    }
}

/// One candidate's adjoint sensitivity: target derivative `dy/dp`
/// (target units per candidate units) and operating-span elasticity
/// `E = |(delta_span(p)/scale(y)) (dy/dp)|` (dimensionless, Phase 3:
/// target movement in units of its scale from moving the candidate
/// across its practical operating span).
#[derive(Clone, Debug)]
pub struct Sensitivity {
    pub var: usize,
    pub dy_dp: f64,
    pub elasticity: f64,
}

/// Adjoint sensitivity screen of `eo_sim/DESIGN.md` Phase 2. With
/// `F(x_free, p) = 0` the scaled residuals, `y` the target variable
/// (currently free, row `r` of `x_free`), and `J_free` the Dual-AD
/// Jacobian at the current operating point, one transposed solve
/// `J_free^T v = e_r` gives every candidate sensitivity
/// `dy/dp_k = -v^T (dF/dp_k)`. Returns one [`Sensitivity`] per
/// candidate, in candidate order; `None` when the target is not free
/// or the transposed system cannot be solved even by least squares.
pub fn adjoint_sensitivities(
    vars: &[Variable],
    values: &[f64],
    model: &ResidualModel<'_>,
    target: usize,
    candidates: &[usize],
) -> Option<Vec<Sensitivity>> {
    let free: Vec<usize> = vars
        .iter()
        .enumerate()
        .filter(|(_, v)| !v.pinned)
        .map(|(i, _)| i)
        .collect();
    if free.len() != model.n_eqs {
        return None;
    }
    let row = free.iter().position(|&var| var == target)?;
    let jac = jacobian_model(values, &free, model);
    // Column-scaled Jacobian J_s = J_free D, D = diag(scale of each
    // free variable): the same adjoint system as the DESIGN.md form
    // J_free^T v = e_r, better conditioned at full-plant size. With
    // J_s^T w = e_r, dy/dp_k = -scale(y) w^T (dF/dp_k) and
    // E_k = |delta_span(p_k) w^T (dF/dp_k)|.
    let n = model.n_eqs;
    let mut jt: Vec<Vec<f64>> = vec![vec![0.0; n]; n];
    for (r, jrow) in jac.iter().enumerate() {
        for (c, &entry) in jrow.iter().enumerate() {
            let col_scale = match free.get(c).and_then(|&var| vars.get(var)) {
                Some(var) => var.scale,
                None => 1.0,
            };
            if let Some(trow) = jt.get_mut(c) {
                if let Some(slot) = trow.get_mut(r) {
                    *slot = entry * col_scale;
                }
            }
        }
    }
    let mut e_r: Vec<f64> = vec![0.0; n];
    if let Some(slot) = e_r.get_mut(row) {
        *slot = 1.0;
    }
    // Direct solve with one iterative-refinement step; least-squares
    // (minimum-norm) fallback when the Jacobian is singular along the
    // homogeneous flow-scaling gauge, which is exactly the
    // configuration the screen must classify.
    let v = match solve_dense(&jt, &e_r) {
        Some(v) => {
            let mut residual: Vec<f64> = e_r.clone();
            for (r, jrow) in jt.iter().enumerate() {
                let dot: f64 = jrow.iter().zip(v.iter()).map(|(a, b)| a * b).sum();
                if let Some(slot) = residual.get_mut(r) {
                    *slot -= dot;
                }
            }
            match solve_dense(&jt, &residual) {
                Some(correction) => v
                    .iter()
                    .zip(correction.iter())
                    .map(|(a, b)| a + b)
                    .collect(),
                None => v,
            }
        }
        None => solve_least_squares(&jt, &e_r)?,
    };
    let target_scale = match vars.get(target) {
        Some(var) => var.scale,
        None => return None,
    };
    if !(target_scale > 0.0) {
        return None;
    }
    let mut out: Vec<Sensitivity> = Vec::with_capacity(candidates.len());
    for &candidate in candidates {
        // dF/dp_k by Dual seeding the candidate, x_free held fixed.
        let mut xd: Vec<Dual> = values.iter().map(|val| Dual::constant(*val)).collect();
        if let Some(slot) = xd.get_mut(candidate) {
            *slot = Dual::variable(match values.get(candidate) {
                Some(val) => *val,
                None => 0.0,
            });
        }
        let rd = (model.residuals_dual)(&xd);
        let mut dot = 0.0f64;
        for (vi, d) in v.iter().zip(rd.iter()) {
            dot += vi * d.der;
        }
        let dy_dp = -target_scale * dot;
        let cand_span = match vars.get(candidate) {
            Some(var) => var.span,
            None => 1.0,
        };
        let elasticity = ((cand_span / target_scale) * dy_dp).abs();
        out.push(Sensitivity {
            var: candidate,
            dy_dp,
            elasticity: if elasticity.is_finite() {
                elasticity
            } else {
                0.0
            },
        });
    }
    Some(out)
}

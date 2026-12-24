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

use crate::linalg::{solve_dense, solve_least_squares};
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
    // Root-mean-square scaled residual; non-finite maps to infinity so
    // the line search rejects the step.
    let mut sum = 0.0f64;
    for x in v {
        if !x.is_finite() {
            return f64::INFINITY;
        }
        sum += x * x;
    }
    (sum / v.len().max(1) as f64).sqrt()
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
        if iterations >= MAX_ITERATIONS {
            return SolveReport {
                converged: false,
                iterations,
                max_residual: r_max,
                reason: Some(format!(
                    "iteration cap {MAX_ITERATIONS} reached at max residual {r_max:.3e}"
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
        // Candidate steps, in order: the direct Newton step when the
        // Jacobian is nonsingular and the step stays within one scaled
        // unit per variable, then Levenberg-Marquardt damped steps with
        // growing damping. The damped steps matter when the Jacobian is
        // singular or near-singular along a direction the residuals do
        // not see -- releasing the fresh-feed flow while pinning a
        // composition is the Phase 1 case: every equation is homogeneous
        // in the stream flows and extents jointly, so the flow scale is
        // structurally determined but numerically free, and an undamped
        // step drifts or collapses along that direction. A damped step
        // is the minimum-norm correction and anchors the scale at the
        // current iterate.
        let mut accepted: Option<(Vec<f64>, Vec<f64>, f64, f64)> = None;
        let mut tried_any = false;
        if gauge_col.is_none() {
            if let Some(step) = solve_dense(&jac, &neg) {
                let step_inf = step.iter().fold(0.0f64, |acc, v| acc.max(v.abs()));
                if step_inf <= 1.0 {
                    tried_any = true;
                    accepted = line_search(model, &x, &free, &scales, &step, current_merit, 0.0);
                }
            }
        }
        if accepted.is_none() {
            let mut mu_rel = 1e-10f64;
            for _ in 0..8 {
                if let Some(step) = lm_step(&jac, &neg, mu_rel, gauge_col) {
                    tried_any = true;
                    accepted = line_search(
                        model,
                        &x,
                        &free,
                        &scales,
                        &step,
                        current_merit,
                        0.0,
                    );
                    if accepted.is_some() {
                        break;
                    }
                }
                mu_rel *= 100.0;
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
            Some((cand, cand_r, cand_max, _lambda)) => {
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
        // Gauge anchor: hold the fresh-feed flow at its initial value.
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

/// One candidate's adjoint sensitivity: target derivative `dy/dp`
/// (target units per candidate units) and scaled elasticity
/// `E = |(scale(p)/scale(y)) (dy/dp)|` (dimensionless).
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
    // E_k = |scale(p_k) w^T (dF/dp_k)|.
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
        let cand_scale = match vars.get(candidate) {
            Some(var) => var.scale,
            None => 1.0,
        };
        let elasticity = ((cand_scale / target_scale) * dy_dp).abs();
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

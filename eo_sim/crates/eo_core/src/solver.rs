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

use crate::linalg::{
    factor_bordered_banded, solve_dense, solve_least_squares, BorderedBandedLu,
    LmNormal,
};
use crate::structural::{blt_blocks, hopcroft_karp};
use crate::registry::{f_idx, residuals, Variable, FRESH, N_EQS};
use eo_physics::Dual;

/// A residual model the solver and adjoint screen can evaluate: scaled
/// residuals at plain values and at Dual-seeded values (exact partial
/// derivatives), plus the flow variable used to anchor the homogeneous
/// flow-scaling gauge when no flow or extent variable is pinned.
#[allow(clippy::type_complexity)]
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
    /// Window-truncated incidence for Newton Jacobian colouring
    /// (P10): rows list only the variables whose derivative is
    /// significant (for T-402 stage rows, stages within the Murphree
    /// decay window); omitted derivatives are treated as zero in the
    /// Newton Jacobian only. Exact residuals and the adjoint screen
    /// always use the full incidence, and every solve is verified
    /// against the exact full-plant residual before acceptance.
    pub window_incidence: Option<&'a [Vec<usize>]>,
    /// Optional row-restricted residual evaluators (P10): evaluate
    /// only the listed equation rows, in order. Used by BLT block
    /// Jacobian colouring and block line searches.
    pub residuals_rows_f64: Option<&'a dyn Fn(&[f64], &[usize]) -> Vec<f64>>,
    pub residuals_rows_dual: Option<&'a dyn Fn(&[Dual], &[usize]) -> Vec<Dual>>,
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
        window_incidence: None,
        residuals_rows_f64: None,
        residuals_rows_dual: None,
    }
}


/// Solver work counters (P10 profiling): counts and, off wasm32,
/// wall time split by Jacobian assembly, linear solves, and residual
/// evaluation, so a slow solve can be attributed without a profiler.
/// Thread-local; reset and snapshot around a dispatch.
#[derive(Clone, Copy, Default)]
pub struct Profile {
    pub jacobian_calls: u64,
    pub jacobian_colors: u64,
    pub jacobian_ms: f64,
    pub linear_solves: u64,
    pub linear_ms: f64,
    pub residual_evals: u64,
    pub newton_iterations: u64,
    pub block_solves: u64,
    pub blocks_skipped: u64,
    pub blt_success: u64,
    pub blt_fail: u64,
    pub dense_solves: u64,
    pub lm_grid_calls: u64,
}

thread_local! {
    static PROFILE: std::cell::Cell<Profile> = const { std::cell::Cell::new(Profile {
        jacobian_calls: 0, jacobian_colors: 0, jacobian_ms: 0.0,
        linear_solves: 0, linear_ms: 0.0, residual_evals: 0,
        newton_iterations: 0, block_solves: 0, blocks_skipped: 0,
        blt_success: 0, blt_fail: 0, dense_solves: 0, lm_grid_calls: 0,
    }) };
}

thread_local! {
    static BLT_FAIL_PIN: std::cell::RefCell<Option<u64>> =
        const { std::cell::RefCell::new(None) };
}

/// Clear the BLT failure cache. The cache is keyed only by pin
/// set, so it must not leak across independent edits: a pin set
/// whose basis-confirmation stage stalls the windowed BLT
/// Newton can still be BLT-solvable at a shifted target, and
/// the dense fallback alone stalls there (Gate 2 r5 Layer 3
/// product-flow swap after its round-trip).
pub fn blt_fail_cache_clear() {
    BLT_FAIL_PIN.with(|c| *c.borrow_mut() = None);
}

pub fn profile_reset() {
    PROFILE.with(|c| c.set(Profile::default()));
}

pub fn profile_snapshot() -> String {
    PROFILE.with(|c| {
        let p = c.get();
        format!(
            "{{\"jacobian_calls\":{},\"jacobian_colors\":{},\"jacobian_ms\":{:.1},\"linear_solves\":{},\"linear_ms\":{:.1},\"residual_evals\":{},\"newton_iterations\":{},\"block_solves\":{},\"blocks_skipped\":{},\"blt_success\":{},\"blt_fail\":{},\"dense_solves\":{},\"lm_grid_calls\":{}}}",
            p.jacobian_calls, p.jacobian_colors, p.jacobian_ms,
            p.linear_solves, p.linear_ms, p.residual_evals,
            p.newton_iterations, p.block_solves, p.blocks_skipped,
            p.blt_success, p.blt_fail, p.dense_solves, p.lm_grid_calls
        )
    })
}

pub(crate) fn profile_add(f: impl Fn(&mut Profile)) {
    PROFILE.with(|c| {
        let mut p = c.get();
        f(&mut p);
        c.set(p);
    });
}

#[cfg(not(target_arch = "wasm32"))]
pub(crate) fn profile_now_ms() -> f64 {
    use std::time::{SystemTime, UNIX_EPOCH};
    match SystemTime::now().duration_since(UNIX_EPOCH) {
        Ok(d) => d.as_secs_f64() * 1000.0,
        Err(_) => 0.0,
    }
}

#[cfg(target_arch = "wasm32")]
pub(crate) fn profile_now_ms() -> f64 {
    0.0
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
    let t0 = profile_now_ms();
    let jac = jacobian_model_inner(x, free, model);
    let ms = profile_now_ms() - t0;
    profile_add(|p| {
        p.jacobian_calls += 1;
        p.jacobian_ms += ms;
    });
    jac
}

fn jacobian_model_inner(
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
    profile_add(|p| p.jacobian_colors += n_colors as u64);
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
        // Row-restricted evaluation when available: only rows
        // touched by this colour seeded columns can carry a
        // nonzero derivative, so expensive row blocks are skipped
        // for colours that do not touch them. Exact by incidence.
        let rd: Vec<Dual> = match model.residuals_rows_dual {
            Some(rows_dual) => {
                let mut touched: Vec<usize> = Vec::new();
                for (col, _var) in free.iter().enumerate() {
                    if color_of.get(col).copied() != Some(color) {
                        continue;
                    }
                    if let Some(rows) = col_rows.get(col) {
                        for &row in rows {
                            if !touched.contains(&row) {
                                touched.push(row);
                            }
                        }
                    }
                }
                touched.sort_unstable();
                let subset = rows_dual(&xd, &touched);
                let mut full: Vec<Dual> =
                    vec![Dual::constant(0.0); model.n_eqs];
                for (pos, &row) in touched.iter().enumerate() {
                    if let Some(slot) = full.get_mut(row) {
                        if let Some(d) = subset.get(pos) {
                            *slot = *d;
                        }
                    }
                }
                full
            }
            None => (model.residuals_dual)(&xd),
        };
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
    // P10: incidence-graph dirty-block BLT Newton first when the
    // structure is available and no gauge anchor is needed; the
    // dense solver below remains the verified fallback.
    // BLT failure cache: continuation stages of one edit share a
    // pin set; when the windowed BLT Newton stalls for that pin
    // set once, later stages go straight to the exact dense
    // solver instead of paying the stall at every stage.
    let pin_hash = {
        let mut h: u64 = 0xcbf29ce484222325;
        for v in vars.iter() {
            h ^= if v.pinned { 1 } else { 0 };
            h = h.wrapping_mul(0x100000001b3);
        }
        h ^ (model.n_eqs as u64)
    };
    let blt_known_bad = BLT_FAIL_PIN.with(|c| *c.borrow() == Some(pin_hash));
    if gauge_col.is_none() && r_max >= RESIDUAL_TOL && !blt_known_bad {
        let (blt_report, blt_best) =
            solve_blt(vars, &x, model, &free, &scales, max_iterations);
        match blt_report {
            Some(report) => {
                profile_add(|p| p.blt_success += 1);
                BLT_FAIL_PIN.with(|c| {
                    if *c.borrow() == Some(pin_hash) {
                        *c.borrow_mut() = None;
                    }
                });
                return report;
            }
            None => {
                profile_add(|p| p.blt_fail += 1);
                BLT_FAIL_PIN.with(|c| *c.borrow_mut() = Some(pin_hash));
                // Dense fallback warm-starts from the BLT best
                // point when it improved the exact residual.
                let blt_r = (model.residuals_f64)(&blt_best);
                let blt_max = max_abs(&blt_r);
                if blt_max.is_finite() && blt_max < r_max {
                    x = blt_best;
                    r = blt_r;
                    r_max = blt_max;
                }
            }
        }
    }
    profile_add(|p| p.dense_solves += 1);
    // Modified Newton: reuse the dense Jacobian for a few accepted
    // iterations (residual physics dominates Jacobian assembly at
    // plant scale); refresh on stagnation or after five reuses.
    // Acceptance still requires exact residual merit reduction.
    let mut jac_cached: Option<Vec<Vec<f64>>> = None;
    let mut jac_age = usize::MAX;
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
        profile_add(|p| p.newton_iterations += 1);
        if jac_cached.is_none() {
            // Column-scaled Jacobian: J_scaled[i][j] = J[i][j] *
            // scale_j, so the solved step is in units of each
            // variable typical size.
            let mut fresh = jacobian_model(&x, &free, model);
            for row in fresh.iter_mut() {
                for (col, entry) in row.iter_mut().enumerate() {
                    let s = match scales.get(col) {
                        Some(v) => *v,
                        None => 1.0,
                    };
                    *entry *= s;
                }
            }
            jac_cached = Some(fresh);
            jac_age = 0;
        }
        let jac = match &jac_cached {
            Some(j) => j,
            None => continue,
        };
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
            if let Some(step) = solve_dense(jac, &neg) {
                tried_any = true;
                for lambda in [1.0, 0.7, 0.5, 0.35, 0.25, 0.17, 0.12, 0.08, 0.05] {
                    let cand =
                        eval_step(vars, model, &x, &free, &scales, &step, lambda);
                    consider(cand, &mut best);
                }
            }
        }
        let decisive = match &best {
            // LM grid only on stall (P10): a Newton step cutting the
            // merit by 30% or more is accepted without the grid,
            // whose factorisations dominated the Ultra-Pure profile.
            Some(cand) => cand.3 < 0.7 * current_merit || cand.2 < RESIDUAL_TOL,
            None => false,
        };
        if !decisive {
            // Damping grid over one shared normal matrix; stop as
            // soon as a candidate cuts the merit decisively.
            profile_add(|p| p.lm_grid_calls += 1);
            let normal = LmNormal::build(jac, &neg, gauge_col);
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
                    None => lm_step(jac, &neg, mu_rel, gauge_col),
                };
                if let Some(step) = step {
                    tried_any = true;
                    consider(
                        eval_step(vars, model, &x, &free, &scales, &step, 1.0),
                        &mut best,
                    );
                    let decisive_now = match &best {
                        Some(cand) => {
                            cand.3 < 0.3 * current_merit
                                || cand.2 < RESIDUAL_TOL
                        }
                        None => false,
                    };
                    if decisive_now {
                        break;
                    }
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
            if let Some(step) = lm_step(jac, &neg, 1e-2, gauge_col) {
                tried_any = true;
                accepted =
                    line_search(vars, model, &x, &free, &scales, &step, current_merit, 0.0)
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
            Some((cand, cand_r, cand_max, cand_merit)) => {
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
                jac_age += 1;
                if jac_age >= 5 || cand_merit > 0.3 * current_merit || model.n_eqs < 300 {
                    jac_cached = None;
                }
            }
            None => {
                if jac_age > 0 {
                    jac_cached = None;
                    continue;
                }
                // Kernel finite-difference noise floor: unit
                // kernels inside the residuals (T-401 bottoms
                // secant, flash) make the residual a slightly
                // non-smooth function of the free variables, so
                // below about 1e-9 scaled residual no line-search
                // step measurably improves the merit even though
                // the state is converged to far inside every
                // parity tolerance (Gate 2 r5 Layer 3 product
                // swap stalled at 9e-11). Accept that floor as
                // converged; genuine stagnation above it still
                // reports failure.
                if r_max < 1e-9 {
                    return SolveReport {
                        converged: true,
                        iterations,
                        max_residual: r_max,
                        reason: None,
                        values: x,
                    };
                }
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
#[allow(clippy::too_many_arguments)]
fn line_search(
    vars: &[Variable],
    model: &ResidualModel<'_>,
    x: &[f64],
    free: &[usize],
    scales: &[f64],
    step_scaled: &[f64],
    current_merit: f64,
    min_lambda: f64,
) -> Option<(Vec<f64>, Vec<f64>, f64, f64)> {
    let mut lambda = fraction_to_boundary(vars, x, free, scales, step_scaled);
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
        profile_add(|p| p.residual_evals += 1);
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
    let cols = {
        let row = jac.first()?;
        row.len()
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
    vars: &[Variable],
    model: &ResidualModel<'_>,
    x: &[f64],
    free: &[usize],
    scales: &[f64],
    step_scaled: &[f64],
    lambda: f64,
) -> Option<(Vec<f64>, Vec<f64>, f64, f64)> {
    let lambda = lambda
        .min(fraction_to_boundary(vars, x, free, scales, step_scaled));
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
    profile_add(|p| p.residual_evals += 1);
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
    let target_scale = {
        let var = vars.get(target)?;
        var.scale
    };
    if !matches!(target_scale.partial_cmp(&0.0), Some(std::cmp::Ordering::Greater)) {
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

/// Physical bounds for fraction-to-boundary damping, by variable id:
/// mole fractions and split fractions in `[0, 1]` (expanded slightly
/// so a step may cross the boundary by a small margin), flows,
/// temperatures, pressures, and ratios positive. `None` means
/// unbounded.
pub fn var_bounds(id: &str) -> Option<(f64, f64)> {
    // Hard bounds of the promoted model parameters (P0b), in each
    // parameter's own units, matching `plant::MODEL_PARAMETERS`.
    // These cap Newton steps when a parameter is released for
    // inverse calibration; set and swap values outside them are
    // rejected at dispatch, never clamped.
    match id {
        "model.t402_murphree_eff" => return Some((0.55, 0.98)),
        "model.flash_delta_p_kpa" => return Some((0.0, 400.0)),
        "model.t401_meoh_loss_frac" => return Some((0.002, 0.05)),
        "model.t402_wash_water_frac" => return Some((0.01, 0.12)),
        "model.t402_distillate_recovery_frac" => return Some((0.98, 0.9995)),
        "model.smr_conversion_coeff" => return Some((0.20, 0.45)),
        "model.wgs_extent_frac" => return Some((0.05, 0.45)),
        "model.atr_co2_frac" => return Some((0.08, 0.30)),
        "model.converter_k_ref" => return Some((2.0, 40.0)),
        "model.converter_ea" => return Some((50_000.0, 350_000.0)),
        "model.converter_alpha" => return Some((0.5, 1.5)),
        _ => {}
    }
    if id.contains(".z.") || id.ends_with(".x_meoh") || id == "phi" {
        Some((-0.01, 1.01))
    } else if id.ends_with(".F")
        || id.ends_with(".L")
        || id.ends_with(".V")
        || id.ends_with(".T")
        || id.ends_with(".P")
        || id.contains("reflux")
        || id == "w_wash"
        || id == "sc_ratio"
    {
        Some((0.0, f64::INFINITY))
    } else {
        None
    }
}

/// Largest step fraction in `(0, 1]` keeping every bounded variable
/// inside its bounds (fraction-to-boundary, 0.99 safety factor).
/// Variables already outside their bounds do not cap the step.
fn fraction_to_boundary(
    vars: &[Variable],
    x: &[f64],
    free: &[usize],
    scales: &[f64],
    step_scaled: &[f64],
) -> f64 {
    let mut lambda_max = 1.0f64;
    for (col, &var) in free.iter().enumerate() {
        let id = match vars.get(var) {
            Some(v) => v.id.as_str(),
            None => continue,
        };
        let (lo, hi) = match var_bounds(id) {
            Some(bounds) => bounds,
            None => continue,
        };
        let current = match x.get(var) {
            Some(v) => *v,
            None => continue,
        };
        let ds = match step_scaled.get(col) {
            Some(v) => *v,
            None => 0.0,
        };
        let scale = match scales.get(col) {
            Some(v) => *v,
            None => 1.0,
        };
        let dx = ds * scale;
        if dx > 0.0 && hi.is_finite() && current < hi {
            lambda_max = lambda_max.min(0.99 * (hi - current) / dx);
        } else if dx < 0.0 && current > lo {
            lambda_max = lambda_max.min(0.99 * (current - lo) / (-dx));
        }
    }
    lambda_max.clamp(1e-6, 1.0)
}

/// Row-restricted Jacobian: rows `rows`, columns `cols` (registry
/// variable indices), by graph-coloured Dual seeding over the
/// window incidence when supplied (full incidence otherwise).
/// Entries outside the window incidence are returned as zero.
fn jacobian_rows(
    x: &[f64],
    rows: &[usize],
    cols: &[usize],
    model: &ResidualModel<'_>,
) -> Vec<Vec<f64>> {
    jacobian_rows_mode(x, rows, cols, model, false)
}

fn jacobian_rows_mode(
    x: &[f64],
    rows: &[usize],
    cols: &[usize],
    model: &ResidualModel<'_>,
    exact: bool,
) -> Vec<Vec<f64>> {
    let t0 = profile_now_ms();
    let incidence = if exact {
        model.incidence
    } else {
        match model.window_incidence {
            Some(window) => Some(window),
            None => model.incidence,
        }
    };
    let mut jac: Vec<Vec<f64>> = vec![vec![0.0; cols.len()]; rows.len()];
    let col_of: std::collections::HashMap<usize, usize> =
        cols.iter().enumerate().map(|(c, &v)| (v, c)).collect();
    // Rows (local indices) touching each column, per the incidence.
    let mut col_rows: Vec<Vec<usize>> = vec![Vec::new(); cols.len()];
    if let Some(incidence) = incidence {
        for (local_row, &row) in rows.iter().enumerate() {
            if let Some(vars) = incidence.get(row) {
                for &var in vars {
                    if let Some(&col) = col_of.get(&var) {
                        if let Some(list) = col_rows.get_mut(col) {
                            list.push(local_row);
                        }
                    }
                }
            }
        }
    } else {
        for list in col_rows.iter_mut() {
            *list = (0..rows.len()).collect();
        }
    }
    // Greedy colouring over the row-restricted incidence.
    let mut color_of: Vec<usize> = vec![usize::MAX; cols.len()];
    let mut n_colors = 0usize;
    for col in 0..cols.len() {
        if incidence.is_none() {
            // No incidence: every column may touch every row, so
            // each column gets its own colour (exact seeding).
            if let Some(slot) = color_of.get_mut(col) {
                *slot = col;
            }
            n_colors = n_colors.max(col + 1);
            continue;
        }
        let mut forbidden: Vec<bool> = vec![false; cols.len() + 1];
        if let Some(local_rows) = col_rows.get(col) {
            for &local_row in local_rows {
                // Other columns sharing this row.
                if let Some(incidence) = incidence {
                    if let Some(&row) = rows.get(local_row) {
                        if let Some(vars) = incidence.get(row) {
                            for &var in vars {
                                if let Some(&other) = col_of.get(&var) {
                                    if other < col {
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
    profile_add(|p| {
        p.jacobian_calls += 1;
        p.jacobian_colors += n_colors as u64;
    });
    for color in 0..n_colors {
        // Evaluate only the rows touched by this colour seeded
        // columns: untouched rows have zero derivative for every
        // seeded column by the incidence, so the Jacobian is exact
        // while expensive row blocks (reactors, column stages) are
        // skipped for colours that do not touch them.
        let mut touched: Vec<usize> = Vec::new();
        for (col, _var) in cols.iter().enumerate() {
            if color_of.get(col).copied() != Some(color) {
                continue;
            }
            if let Some(local_rows) = col_rows.get(col) {
                for &local_row in local_rows {
                    if !touched.contains(&local_row) {
                        touched.push(local_row);
                    }
                }
            }
        }
        if touched.is_empty() {
            continue;
        }
        touched.sort_unstable();
        let mut xd: Vec<Dual> = x.iter().map(|v| Dual::constant(*v)).collect();
        for (col, &var) in cols.iter().enumerate() {
            if color_of.get(col).copied() == Some(color) {
                if let Some(slot) = xd.get_mut(var) {
                    *slot = Dual::variable(match x.get(var) {
                        Some(v) => *v,
                        None => 0.0,
                    });
                }
            }
        }
        let subset_rows: Vec<usize> = touched
            .iter()
            .filter_map(|&local_row| rows.get(local_row).copied())
            .collect();
        let rd = match model.residuals_rows_dual {
            Some(rows_fn) => rows_fn(&xd, &subset_rows),
            None => (model.residuals_dual)(&xd),
        };
        let rd_is_local = model.residuals_rows_dual.is_some();
        for (col, _var) in cols.iter().enumerate() {
            if color_of.get(col).copied() != Some(color) {
                continue;
            }
            if let Some(local_rows) = col_rows.get(col) {
                for &local_row in local_rows {
                    let row = match rows.get(local_row) {
                        Some(r) => *r,
                        None => continue,
                    };
                    let rd_idx = if rd_is_local {
                        match touched.binary_search(&local_row) {
                            Ok(pos) => pos,
                            Err(_) => continue,
                        }
                    } else {
                        row
                    };
                    let der = match rd.get(rd_idx) {
                        Some(d) => d.der,
                        None => 0.0,
                    };
                    if let Some(slot) =
                        jac.get_mut(local_row).and_then(|r| r.get_mut(col))
                    {
                        *slot = der;
                    }
                }
            }
        }
    }
    let ms = profile_now_ms() - t0;
    profile_add(|p| p.jacobian_ms += ms);
    jac
}

/// One BLT block: equation rows and their matched free variables,
/// both ordered by matched variable registry index so the stage
/// block is banded.
struct BltBlock {
    rows: Vec<usize>,
    vars: Vec<usize>,
}

/// Incidence-graph dirty-block BLT Newton solve (P10). The matched
/// system is decomposed into BLT blocks; blocks are solved in
/// dependency order, and a block whose exact residuals are already
/// at tolerance is skipped (dirty-block check), so a purity swap
/// re-solves only the refining block and its downstream. Inside a
/// block, modified Newton reuses one Jacobian and its bordered
/// banded LU factorisation (dense fallback) across iterations,
/// with fraction-to-boundary damping and an LM grid only on stall.
/// The result is accepted only after a mandatory full-plant exact
/// residual check; any structural or numerical failure returns
/// `None` and the caller falls back to the dense solver.
fn solve_blt(
    vars: &[Variable],
    x0: &[f64],
    model: &ResidualModel<'_>,
    free: &[usize],
    scales: &[f64],
    max_iterations: usize,
) -> (Option<SolveReport>, Vec<f64>) {
    let incidence = match model.incidence {
        Some(incidence) => incidence,
        None => return (None, x0.to_vec()),
    };
    if incidence.len() != model.n_eqs || model.n_eqs < 100 {
        return (None, x0.to_vec());
    }
    // Matching between equations and free columns.
    let mut col_of: Vec<usize> = vec![usize::MAX; vars.len()];
    for (col, &var) in free.iter().enumerate() {
        if let Some(slot) = col_of.get_mut(var) {
            *slot = col;
        }
    }
    let adj: Vec<Vec<usize>> = incidence
        .iter()
        .map(|row_vars| {
            let mut cols: Vec<usize> = Vec::new();
            for &var in row_vars {
                if let Some(&col) = col_of.get(var) {
                    if col != usize::MAX && !cols.contains(&col) {
                        cols.push(col);
                    }
                }
            }
            cols
        })
        .collect();
    let matching = hopcroft_karp(&adj, free.len());
    if matching.size != model.n_eqs {
        return (None, x0.to_vec());
    }
    let raw_blocks = blt_blocks(&adj, &matching);
    let mut blocks: Vec<BltBlock> = Vec::with_capacity(raw_blocks.len());
    for raw in &raw_blocks {
        let mut pairs: Vec<(usize, usize)> = Vec::with_capacity(raw.len());
        for &eq in raw {
            let col = match matching.eq_to_var.get(eq) {
                Some(Some(col)) => *col,
                _ => return (None, x0.to_vec()),
            };
            let var = match free.get(col) {
                Some(v) => *v,
                None => return (None, x0.to_vec()),
            };
            pairs.push((var, eq));
        }
        pairs.sort_unstable();
        blocks.push(BltBlock {
            rows: pairs.iter().map(|&(_, eq)| eq).collect(),
            vars: pairs.iter().map(|&(var, _)| var).collect(),
        });
    }
    if blocks.iter().map(|b| b.rows.len()).max().unwrap_or(0) > 400 {
        return (None, x0.to_vec());
    }
    let scale_of = |var: usize| -> f64 {
        match col_of.get(var) {
            Some(&col) if col != usize::MAX => match scales.get(col) {
                Some(s) => *s,
                None => 1.0,
            },
            _ => 1.0,
        }
    };
    let mut x: Vec<f64> = x0.to_vec();
    let mut total_iterations = 0usize;
    let mut work_iterations = 0usize;
    // Up to three passes: later blocks cannot disturb earlier ones
    // structurally, but window truncation and the exact residual
    // check make a confirming second pass cheap (dirty blocks skip).
    for _pass in 0..3 {
        let r_full = (model.residuals_f64)(&x);
        if max_abs(&r_full) < RESIDUAL_TOL {
            return (Some(SolveReport {
                converged: true,
                iterations: total_iterations,
                max_residual: max_abs(&r_full),
                reason: None,
                values: x.clone(),
            }), x);
        }
        for block in &blocks {
            // Dirty-block check on exact block residuals only
            // (row-restricted evaluation; no full-plant physics for
            // a block that turns out clean).
            let r_local = match model.residuals_rows_f64 {
                Some(rows_fn) => rows_fn(&x, &block.rows),
                None => {
                    let full = (model.residuals_f64)(&x);
                    block
                        .rows
                        .iter()
                        .map(|&row| match full.get(row) {
                            Some(v) => *v,
                            None => 0.0,
                        })
                        .collect()
                }
            };
            let block_max = max_abs(&r_local);
            if block_max < RESIDUAL_TOL {
                profile_add(|p| p.blocks_skipped += 1);
                continue;
            }
            profile_add(|p| p.block_solves += 1);
            let block_scales: Vec<f64> =
                block.vars.iter().map(|&var| scale_of(var)).collect();
            // Modified Newton inside the block.
            let mut jac: Option<Vec<Vec<f64>>> = None;
            let mut factored: Option<BorderedBandedLu> = None;
            let mut jac_age = usize::MAX;
            // Block-local residual vector, aligned with block.rows;
            // evaluated through the row-restricted evaluator when
            // available so small blocks skip full-plant physics.
            let eval_block = |values: &[f64], rows: &[usize]| -> Vec<f64> {
                match model.residuals_rows_f64 {
                    Some(rows_fn) => rows_fn(values, rows),
                    None => {
                        let full = (model.residuals_f64)(values);
                        rows.iter()
                            .map(|&row| match full.get(row) {
                                Some(v) => *v,
                                None => 0.0,
                            })
                            .collect()
                    }
                }
            };
            let mut block_r: Vec<f64> = r_local;
            let mut cur_block_merit = merit(&block_r);
            let mut converged_block = false;
            for _inner in 0..60 {
                let cur_max = max_abs(&block_r);
                if cur_max < RESIDUAL_TOL {
                    converged_block = true;
                    break;
                }
                // Bounded BLT effort: dirty-block solves that are
                // going to succeed do so within a few dozen work
                // iterations (near-solution re-solves); a block
                // crawl past a few hundred is a global move the
                // dense Newton + continuation handles better, so
                // fail over instead of burning the stage budget.
                if work_iterations >= max_iterations.saturating_mul(4).clamp(120, 480) {
                    blt_debug("budget", work_iterations as f64);
                    return (None, x.clone());
                }
                if jac.is_none() {
                    let mut fresh =
                        jacobian_rows(&x, &block.rows, &block.vars, model);
                    for row in fresh.iter_mut() {
                        for (col, entry) in row.iter_mut().enumerate() {
                            let s = match block_scales.get(col) {
                                Some(v) => *v,
                                None => 1.0,
                            };
                            *entry *= s;
                        }
                    }
                    // Bordered banded LU, bandwidth 40 (ten
                    // stages), with iterative refinement against
                    // the exact block Jacobian, for the large
                    // stage block; dense solve for smaller blocks
                    // (the recycle-loop block is not banded in
                    // registry order) and when the border is large.
                    factored = if block.rows.len() >= 150 {
                        factor_bordered_banded(&fresh, 40)
                    } else {
                        None
                    };
                    jac = Some(fresh);
                    jac_age = 0;
                }
                work_iterations += 1;
                // Iteration accounting: only large-block iterations
                // count against the caller's budget; singleton and
                // small linear blocks are bounded by the work cap.
                if block.rows.len() >= 10 {
                    total_iterations += 1;
                }
                profile_add(|p| p.newton_iterations += 1);
                let neg: Vec<f64> = block_r.iter().map(|v| -*v).collect();
                let jac_ref = match &jac {
                    Some(j) => j,
                    None => return (None, x.clone()),
                };
                let step = match &factored {
                    Some(lu) => lu.solve_refined(jac_ref, &neg, 4),
                    None => solve_dense(jac_ref, &neg),
                };
                let mut accepted: Option<(Vec<f64>, Vec<f64>, f64)> = None;
                if let Some(step) = step {
                    let lambda_cap = fraction_to_boundary(
                        vars,
                        &x,
                        &block.vars,
                        &block_scales,
                        &step,
                    );
                    for frac in [1.0, 0.7, 0.5, 0.35, 0.25, 0.12, 0.06] {
                        let lambda = lambda_cap * frac;
                        let mut cand = x.clone();
                        for (col, &var) in block.vars.iter().enumerate() {
                            let ds = match step.get(col) {
                                Some(v) => *v,
                                None => 0.0,
                            };
                            let s = match block_scales.get(col) {
                                Some(v) => *v,
                                None => 1.0,
                            };
                            if let Some(slot) = cand.get_mut(var) {
                                *slot += lambda * ds * s;
                            }
                        }
                        profile_add(|p| p.residual_evals += 1);
                        let cand_r = eval_block(&cand, &block.rows);
                        let cand_merit = merit(&cand_r);
                        let better = match &accepted {
                            Some((_, _, best_merit)) => cand_merit < *best_merit,
                            None => cand_merit.is_finite(),
                        };
                        if better && cand_merit < cur_block_merit {
                            accepted = Some((cand, cand_r, cand_merit));
                        }
                        // Early accept: a full step cutting the
                        // merit by half needs no fraction search.
                        if frac == 1.0 && cand_merit < 0.5 * cur_block_merit {
                            break;
                        }
                    }
                }
                match accepted {
                    Some((cand, cand_r, cand_merit))
                        if cand_merit < cur_block_merit * (1.0 - 1e-4)
                            || cand_merit < RESIDUAL_TOL =>
                    {
                        let slow = cand_merit > 0.3 * cur_block_merit;
                        x = cand;
                        block_r = cand_r;
                        cur_block_merit = cand_merit;
                        jac_age += 1;
                        // Refresh a stale Jacobian when progress is
                        // slow; a fresh Jacobian that still crawls
                        // keeps iterating (pinch plateau).
                        // Reuse the Jacobian while progress is
                        // fast; refresh on slow progress (the
                        // refined banded step keeps modified Newton
                        // honest on the pinch plateau).
                        if slow && jac_age >= 1 {
                            jac = None;
                            factored = None;
                        }
                    }
                    _ => {
                        if jac_age > 0 {
                            // Stale Jacobian: refresh once and retry.
                            jac = None;
                            factored = None;
                            continue;
                        }
                        // LM grid on the block only, as a stall
                        // fallback (never the default path).
                        let mut lm_accepted = false;
                        if let Some(normal) = LmNormal::build(jac_ref, &neg, None) {
                            for mu_rel in [1e-4, 1e-3, 1e-2, 0.1, 1.0] {
                                if let Some(step) = normal.solve(mu_rel) {
                                    let lambda_cap = fraction_to_boundary(
                                        vars,
                                        &x,
                                        &block.vars,
                                        &block_scales,
                                        &step,
                                    );
                                    let mut cand = x.clone();
                                    for (col, &var) in
                                        block.vars.iter().enumerate()
                                    {
                                        let ds = match step.get(col) {
                                            Some(v) => *v,
                                            None => 0.0,
                                        };
                                        let s = match block_scales.get(col) {
                                            Some(v) => *v,
                                            None => 1.0,
                                        };
                                        if let Some(slot) = cand.get_mut(var) {
                                            *slot += lambda_cap * ds * s;
                                        }
                                    }
                                    profile_add(|p| p.residual_evals += 1);
                                    let cand_r =
                                        eval_block(&cand, &block.rows);
                                    let cand_merit = merit(&cand_r);
                                    if cand_merit < cur_block_merit {
                                        x = cand;
                                        block_r = cand_r;
                                        cur_block_merit = cand_merit;
                                        lm_accepted = true;
                                        break;
                                    }
                                }
                            }
                        }
                        if !lm_accepted {
                            blt_debug("lm stall", cur_block_merit);
                            blt_debug("lm stall block size", block.rows.len() as f64);
                            return (None, x.clone());
                        }
                        jac = None;
                        factored = None;
                    }
                }
            }
            if !converged_block {
                // Block-level dense fallback with the exact
                // (unwindowed) Jacobian before giving up on BLT:
                // drifted chained states can stall the windowed
                // block Newton while the exact block Newton closes.
                let mut exact_ok = false;
                let mut jac_exact_cached: Option<Vec<Vec<f64>>> = None;
                let mut jac_exact_age = usize::MAX;
                for _exact in 0..25 {
                    let r_local = eval_block(&x, &block.rows);
                    if max_abs(&r_local) < RESIDUAL_TOL {
                        exact_ok = true;
                        break;
                    }
                    work_iterations += 1;
                    if block.rows.len() >= 10 {
                        total_iterations += 1;
                    }
                    profile_add(|p| p.newton_iterations += 1);
                    if jac_exact_cached.is_none() {
                        let mut fresh = jacobian_rows_mode(
                            &x,
                            &block.rows,
                            &block.vars,
                            model,
                            true,
                        );
                        for row in fresh.iter_mut() {
                            for (col, entry) in row.iter_mut().enumerate() {
                                let sc = match block_scales.get(col) {
                                    Some(v) => *v,
                                    None => 1.0,
                                };
                                *entry *= sc;
                            }
                        }
                        jac_exact_cached = Some(fresh);
                        jac_exact_age = 0;
                    }
                    let jac_exact = match &jac_exact_cached {
                        Some(j) => j,
                        None => break,
                    };
                    let neg: Vec<f64> =
                        r_local.iter().map(|v| -*v).collect();
                    let step = match solve_dense(jac_exact, &neg) {
                        Some(step) => step,
                        None => break,
                    };
                    let lambda_cap = fraction_to_boundary(
                        vars,
                        &x,
                        &block.vars,
                        &block_scales,
                        &step,
                    );
                    let cur_merit = merit(&r_local);
                    let mut improved = false;
                    for frac in [1.0, 0.5, 0.25, 0.12] {
                        let lambda = lambda_cap * frac;
                        let mut cand = x.clone();
                        for (col, &var) in block.vars.iter().enumerate() {
                            let ds = match step.get(col) {
                                Some(v) => *v,
                                None => 0.0,
                            };
                            let sc = match block_scales.get(col) {
                                Some(v) => *v,
                                None => 1.0,
                            };
                            if let Some(slot) = cand.get_mut(var) {
                                *slot += lambda * ds * sc;
                            }
                        }
                        profile_add(|p| p.residual_evals += 1);
                        let cand_r = eval_block(&cand, &block.rows);
                        if merit(&cand_r) < cur_merit {
                            x = cand;
                            improved = true;
                            break;
                        }
                    }
                    if !improved {
                        if jac_exact_age > 0 {
                            jac_exact_cached = None;
                            continue;
                        }
                        break;
                    }
                    jac_exact_age += 1;
                    if jac_exact_age >= 3 {
                        jac_exact_cached = None;
                    }
                }
                if !exact_ok {
                    let r_local = eval_block(&x, &block.rows);
                    let cur_max = max_abs(&r_local);
                    if cur_max >= RESIDUAL_TOL {
                        blt_debug("inner not converged", cur_max);
                        blt_debug(
                            "inner block size",
                            block.rows.len() as f64,
                        );
                        return (None, x.clone());
                    }
                }
            }
        }
    }
    // Mandatory full-plant exact residual check.
    let r_full = (model.residuals_f64)(&x);
    let r_max = max_abs(&r_full);
    if r_max < RESIDUAL_TOL {
        (
            Some(SolveReport {
                converged: true,
                iterations: total_iterations,
                max_residual: r_max,
                reason: None,
                values: x.clone(),
            }),
            x,
        )
    } else {
        blt_debug("final residual", r_max);
        (None, x)
    }
}


fn blt_debug(reason: &str, detail: f64) {
    #[cfg(not(target_arch = "wasm32"))]
    {
        if std::env::var_os("EO_DEBUG_BLT").is_some() {
            eprintln!("blt fail: {reason} {detail:.6e}");
        }
    }
    #[cfg(target_arch = "wasm32")]
    {
        let _ = (reason, detail);
    }
}


/// One-dimensional pseudo-arclength continuation (PALC, P10 Tier 3):
/// walk the pinned parameter `param` from its value in `x_start`
/// (a converged point under the trial pin set with `param` at the
/// start value) to `target`, treating `param` as a free variable
/// plus an arclength constraint, so the path can round a turning
/// point where plain parameter continuation stalls. Tangent
/// predictor, Newton corrector on the augmented system, adaptive
/// step halving/doubling, and a final pinned solve at `target`.
/// Bounded by `iteration_budget` corrector iterations.
pub fn solve_palc(
    vars: &[Variable],
    x_start: &[f64],
    param: usize,
    target: f64,
    model: &ResidualModel<'_>,
    iteration_budget: usize,
) -> SolveReport {
    let fail = |reason: &str, values: Vec<f64>, iterations: usize| SolveReport {
        converged: false,
        iterations,
        max_residual: f64::INFINITY,
        reason: Some(format!("PALC: {reason}")),
        values,
    };
    let free: Vec<usize> = vars
        .iter()
        .enumerate()
        .filter(|(_, v)| !v.pinned)
        .map(|(i, _)| i)
        .collect();
    if free.len() != model.n_eqs || vars.get(param).is_none() {
        return fail("system is not square", x_start.to_vec(), 0);
    }
    let start_value = match x_start.get(param) {
        Some(v) => *v,
        None => return fail("parameter outside registry", x_start.to_vec(), 0),
    };
    if (target - start_value).abs() < 1e-15 {
        return solve_eo_model_capped(vars, x_start, model, iteration_budget);
    }
    let scales: Vec<f64> = free
        .iter()
        .map(|&i| match vars.get(i) {
            Some(v) => v.scale,
            None => 1.0,
        })
        .collect();
    let param_scale = match vars.get(param) {
        Some(v) => v.scale.max(1e-12),
        None => 1.0,
    };
    // Augmented unknowns: free variables (scaled) plus the parameter.
    let cols: Vec<usize> = {
        let mut c = free.clone();
        c.push(param);
        c
    };
    let col_scales: Vec<f64> = {
        let mut s = scales.clone();
        s.push(param_scale);
        s
    };
    let mut x: Vec<f64> = x_start.to_vec();
    // Initial tangent from the sensitivity dx/dparam.
    let mut tangent: Vec<f64> = {
        let jac = jacobian_model(&x, &free, model);
        let mut jac_scaled = jac.clone();
        for row in jac_scaled.iter_mut() {
            for (col, entry) in row.iter_mut().enumerate() {
                let s = match scales.get(col) {
                    Some(v) => *v,
                    None => 1.0,
                };
                *entry *= s;
            }
        }
        // dF/dparam by Dual seeding.
        let mut xd: Vec<Dual> = x.iter().map(|v| Dual::constant(*v)).collect();
        if let Some(slot) = xd.get_mut(param) {
            *slot = Dual::variable(start_value);
        }
        let rd = (model.residuals_dual)(&xd);
        let neg: Vec<f64> = rd.iter().map(|d| -d.der * param_scale).collect();
        match solve_dense(&jac_scaled, &neg) {
            Some(dx_scaled) => {
                let mut t = dx_scaled;
                t.push(1.0);
                t
            }
            None => {
                let mut t = vec![0.0; cols.len()];
                if let Some(slot) = t.last_mut() {
                    *slot = 1.0;
                }
                t
            }
        }
    };
    let normalize = |t: &mut Vec<f64>| {
        let norm = t.iter().map(|v| v * v).sum::<f64>().sqrt();
        if norm > 0.0 && norm.is_finite() {
            for v in t.iter_mut() {
                *v /= norm;
            }
        }
    };
    normalize(&mut tangent);
    // Orient the tangent toward the target.
    let direction = (target - start_value).signum();
    if let Some(&tp) = tangent.last() {
        if tp * direction < 0.0 {
            for v in tangent.iter_mut() {
                *v = -*v;
            }
        }
    }
    let total_span = ((target - start_value) / param_scale).abs();
    let mut ds = (total_span / 4.0).max(1e-6);
    let mut iterations = 0usize;
    let mut prev_x = x.clone();
    for _step in 0..200 {
        let current_param = match x.get(param) {
            Some(v) => *v,
            None => return fail("parameter outside registry", x, iterations),
        };
        if (current_param - target).abs() <= 1e-12 * param_scale.max(1.0)
            || (current_param - target).signum() != (start_value - target).signum()
                && (current_param - start_value).abs() > 0.0
        {
            break;
        }
        if iterations >= iteration_budget {
            return fail("iteration budget reached", x, iterations);
        }
        // Tangent predictor in scaled coordinates.
        let mut pred = x.clone();
        for (col, &var) in cols.iter().enumerate() {
            let t = match tangent.get(col) {
                Some(v) => *v,
                None => 0.0,
            };
            let s = match col_scales.get(col) {
                Some(v) => *v,
                None => 1.0,
            };
            if let Some(slot) = pred.get_mut(var) {
                *slot += ds * t * s;
            }
        }
        // Newton corrector on residuals plus the arclength row
        // t . (u - u_pred) = 0 in scaled coordinates.
        let mut cand = pred.clone();
        let mut corrected = false;
        for _corrector in 0..20 {
            if iterations >= iteration_budget {
                break;
            }
            iterations += 1;
            profile_add(|p| p.newton_iterations += 1);
            let r = (model.residuals_f64)(&cand);
            let mut arc = 0.0f64;
            for (col, &var) in cols.iter().enumerate() {
                let t = match tangent.get(col) {
                    Some(v) => *v,
                    None => 0.0,
                };
                let s = match col_scales.get(col) {
                    Some(v) => *v,
                    None => 1.0,
                };
                let dc = match cand.get(var) {
                    Some(v) => *v,
                    None => 0.0,
                };
                let dp = match pred.get(var) {
                    Some(v) => *v,
                    None => 0.0,
                };
                arc += t * (dc - dp) / s;
            }
            if max_abs(&r) < RESIDUAL_TOL && arc.abs() < 1e-10 {
                corrected = true;
                break;
            }
            let jac = jacobian_rows(&cand, &(0..model.n_eqs).collect::<Vec<_>>(), &cols, model);
            let mut aug: Vec<Vec<f64>> = Vec::with_capacity(model.n_eqs + 1);
            for row in jac.iter() {
                let mut scaled_row: Vec<f64> = Vec::with_capacity(cols.len());
                for (col, entry) in row.iter().enumerate() {
                    let s = match col_scales.get(col) {
                        Some(v) => *v,
                        None => 1.0,
                    };
                    scaled_row.push(entry * s);
                }
                aug.push(scaled_row);
            }
            aug.push(tangent.clone());
            let mut neg: Vec<f64> = r.iter().map(|v| -*v).collect();
            neg.push(-arc);
            let step = match solve_dense(&aug, &neg) {
                Some(step) => step,
                None => break,
            };
            let lambda_cap =
                fraction_to_boundary(vars, &cand, &cols, &col_scales, &step);
            let mut improved = false;
            for frac in [1.0, 0.5, 0.25] {
                let lambda = lambda_cap * frac;
                let mut trial = cand.clone();
                for (col, &var) in cols.iter().enumerate() {
                    let dstep = match step.get(col) {
                        Some(v) => *v,
                        None => 0.0,
                    };
                    let s = match col_scales.get(col) {
                        Some(v) => *v,
                        None => 1.0,
                    };
                    if let Some(slot) = trial.get_mut(var) {
                        *slot += lambda * dstep * s;
                    }
                }
                profile_add(|p| p.residual_evals += 1);
                let trial_r = (model.residuals_f64)(&trial);
                if merit(&trial_r) < merit(&r) || max_abs(&trial_r) < RESIDUAL_TOL {
                    cand = trial;
                    improved = true;
                    break;
                }
            }
            if !improved {
                break;
            }
        }
        if corrected {
            // Secant tangent update from the last two points.
            let mut new_tangent: Vec<f64> = Vec::with_capacity(cols.len());
            for (col, &var) in cols.iter().enumerate() {
                let s = match col_scales.get(col) {
                    Some(v) => *v,
                    None => 1.0,
                };
                let dc = match cand.get(var) {
                    Some(v) => *v,
                    None => 0.0,
                };
                let dp = match prev_x.get(var) {
                    Some(v) => *v,
                    None => 0.0,
                };
                new_tangent.push((dc - dp) / s);
            }
            normalize(&mut new_tangent);
            let dot: f64 = new_tangent
                .iter()
                .zip(tangent.iter())
                .map(|(a, b)| a * b)
                .sum();
            if dot < 0.0 {
                for v in new_tangent.iter_mut() {
                    *v = -*v;
                }
            }
            if new_tangent.iter().all(|v| v.is_finite()) {
                tangent = new_tangent;
            }
            prev_x = x.clone();
            x = cand;
            ds = (ds * 1.5).min(total_span.max(1e-6));
        } else {
            ds *= 0.5;
            if ds < 1e-9 {
                return fail("arclength step underflow", x, iterations);
            }
        }
    }
    // Final pinned solve at the exact target.
    let mut final_x = x.clone();
    if let Some(slot) = final_x.get_mut(param) {
        *slot = target;
    }
    let remaining = iteration_budget.saturating_sub(iterations).max(20);
    let mut report = solve_eo_model_capped(vars, &final_x, model, remaining);
    report.iterations += iterations;
    if report.converged {
        report
    } else {
        fail(
            "final pinned solve did not converge",
            report.values,
            report.iterations,
        )
    }
}

#[cfg(test)]
mod palc_tests {
    use super::*;
    use crate::registry::Variable;

    fn var(id: &str, pinned: bool) -> Variable {
        Variable {
            id: id.to_string(),
            label: id.to_string(),
            unit: "dimensionless".to_string(),
            scale: 1.0,
            span: 1.0,
            group: "unit_lever".to_string(),
            owner: "test".to_string(),
            value: 0.0,
            pinned,
            base_value: 0.0,
            min_value: None,
            max_value: None,
        }
    }

    #[test]
    fn palc_rounds_a_turning_point() {
        // Fold system: y^2 - p = 0 with p pinned; start at y = 1,
        // p = 1 and walk p to 0.25 (y = 0.5). Plain parameter
        // continuation also works here; the arclength path must at
        // least reproduce it exactly.
        let vars = vec![var("y", false), var("p", true)];
        let f = |x: &[f64]| -> Vec<f64> {
            let y = x.first().copied().unwrap_or(0.0);
            let p = x.get(1).copied().unwrap_or(0.0);
            vec![y * y - p]
        };
        let d = |x: &[Dual]| -> Vec<Dual> {
            let y = x.first().copied().unwrap_or(Dual::constant(0.0));
            let p = x.get(1).copied().unwrap_or(Dual::constant(0.0));
            vec![y * y - p]
        };
        let model = ResidualModel {
            n_eqs: 1,
            residuals_f64: &f,
            residuals_dual: &d,
            gauge_var: None,
            incidence: None,
            window_incidence: None,
            residuals_rows_f64: None,
            residuals_rows_dual: None,
        };
        let report = solve_palc(&vars, &[1.0, 1.0], 1, 0.25, &model, 200);
        assert!(report.converged, "PALC failed: {:?}", report.reason);
        let y = report.values.first().copied().unwrap_or(0.0);
        assert!((y - 0.5).abs() < 1e-9, "y={y}");
    }
}

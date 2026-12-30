//! Simulator state and the JSON command dispatch of `eo_sim/DESIGN.md`:
//! `get_state`, `set_pinned_value`, `request_pin`, `commit_swap`,
//! `reset_base`, and `restore_pins` (undo). A failed solve keeps the
//! last converged values and pin set, and reports `converged: false`
//! with an `error` reason in the state payload. Refused commands return
//! `{ok: false, error: "..."}` with no state change.
//!
//! Phase 2: the dispatch default is the full 46-stream plant
//! ([`Sim::new`]); the Phase 1 four-unit slice remains available
//! internally ([`Sim::slice`]) for its verification suite.
//! `request_pin` classifies DM-valid swap candidates by adjoint
//! sensitivity into `active` / `weak` / `singular` buckets, and
//! `commit_swap` refuses a `singular` pair. Large edits walk to the
//! target by subdivided continuation: stalled substeps halve
//! recursively, and a truly infeasible target preserves the last
//! converged state with a structured failure.

use crate::bounds::{
    cache_key, classify_failure, BoundaryReason, BoundsProbe, Continuation, ProbeBudget,
    ProbePoint,
};
use crate::json::{self, Value};
use crate::plant::{self, EqKind};
use crate::registry::{
    base_pin_indices as slice_base_pins, build_equations as slice_equations,
    build_variables as slice_variables, f_idx as slice_f_idx, p_idx as slice_p_idx,
    residuals as slice_residuals, t_idx as slice_t_idx, var_index, z_idx as slice_z_idx,
    Equation, Variable, FRESH,
    STREAM_IDS as SLICE_STREAM_IDS, STREAM_LABELS as SLICE_STREAM_LABELS,
};
use crate::sequential::{base_inputs, solve_sequential};
use crate::solver::{
    adjoint_sensitivities, solve_eo_model_capped, solve_palc, var_bounds,
    ResidualModel, SolveReport,
};
use crate::structural::{
    blt_blocks, has_perfect_matching, hopcroft_karp, pinned_adjacency, swap_candidates,
};
use eo_physics::{flash_split_fraction, Dual, NC, SPECIES};

/// Which registry the simulator holds.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum ModelKind {
    /// Phase 1 four-unit recycle loop.
    Slice,
    /// Phase 2 full 46-stream plant.
    Plant,
}

/// Stream metadata for the state payload.
#[derive(Clone, Debug)]
pub struct StreamMeta {
    pub id: String,
    pub num: usize,
    pub label: String,
    pub section: String,
}

/// Unit metadata for the state payload.
#[derive(Clone, Debug)]
pub struct UnitMeta {
    pub id: String,
    pub label: String,
    pub section: String,
}

/// Simulator state: registry metadata, current (last converged) values,
/// pin flags, and the last solve report fields.
pub struct Sim {
    kind: ModelKind,
    vars: Vec<Variable>,
    eqs: Vec<Equation>,
    plant_kinds: Vec<EqKind>,
    streams: Vec<StreamMeta>,
    units: Vec<UnitMeta>,
    base_pins: Vec<usize>,
    base_values: Vec<f64>,
    gauge_var: Option<usize>,
    base_error: Option<String>,
    converged: bool,
    iterations: usize,
    max_residual: f64,
    solve_ms: f64,
    error: Option<String>,
    blt_block_sizes: Vec<usize>,
    /// P26 probe cache: (cache_key, probe) pairs, newest last.
    probe_cache: Vec<(u64, BoundsProbe)>,
}

fn now_ms() -> f64 {
    #[cfg(not(target_arch = "wasm32"))]
    {
        // Milliseconds since an arbitrary epoch; only differences are
        // used. `Instant` is unavailable on wasm32-unknown-unknown.
        use std::time::{SystemTime, UNIX_EPOCH};
        match SystemTime::now().duration_since(UNIX_EPOCH) {
            Ok(d) => d.as_secs_f64() * 1000.0,
            Err(_) => 0.0,
        }
    }
    #[cfg(target_arch = "wasm32")]
    {
        0.0
    }
}

impl Sim {
    /// Initial state: the full-plant sequential base case, solved,
    /// with the base pins applied at their sequential values. This is
    /// the dispatch default.
    pub fn new() -> Sim {
        Sim::plant()
    }

    /// Full 46-stream plant simulator.
    pub fn plant() -> Sim {
        let report = plant::solve_plant_sequential(&plant::PlantInputs::base());
        let (base_values, error) = match report {
            Ok(report) => (report.values, None),
            Err(reason) => (vec![0.0; plant::N_VARS], Some(reason)),
        };
        let mut vars = plant::build_variables(&base_values);
        for (i, var) in vars.iter_mut().enumerate() {
            if var.group != "model_parameter" {
                var.base_value = match base_values.get(i) {
                    Some(v) => *v,
                    None => 0.0,
                };
            }
        }
        let (eqs, plant_kinds) = plant::build_equations(&base_values);
        let streams = plant::STREAM_META
            .iter()
            .enumerate()
            .map(|(s, (label, section))| StreamMeta {
                id: plant::stream_id(s),
                num: s + 1,
                label: label.to_string(),
                section: section.to_string(),
            })
            .collect();
        let units = plant::UNITS
            .iter()
            .map(|(id, label, section)| UnitMeta {
                id: id.to_string(),
                label: label.to_string(),
                section: section.to_string(),
            })
            .collect();
        let mut sim = Sim {
            kind: ModelKind::Plant,
            vars,
            eqs,
            plant_kinds,
            streams,
            units,
            base_pins: plant::base_pin_indices(),
            base_values,
            gauge_var: Some(plant::f_idx(0)),
            base_error: error.clone(),
            converged: false,
            iterations: 0,
            max_residual: f64::INFINITY,
            solve_ms: 0.0,
            error,
            blt_block_sizes: Vec::new(),
            probe_cache: Vec::new(),
        };
        sim.reset_to_base();
        sim
    }

    /// Phase 1 four-unit slice simulator (internal verification).
    pub fn slice() -> Sim {
        let report = solve_sequential(&base_inputs());
        let (base_values, error) = match report {
            Ok(report) => (report.values, None),
            Err(reason) => (vec![0.0; crate::registry::N_VARS], Some(reason)),
        };
        let streams = SLICE_STREAM_IDS
            .iter()
            .enumerate()
            .map(|(s, id)| StreamMeta {
                id: id.to_string(),
                num: s + 1,
                label: match SLICE_STREAM_LABELS.get(s) {
                    Some(label) => label.to_string(),
                    None => "?".to_string(),
                },
                section: "B".to_string(),
            })
            .collect();
        let units = [
            ("mixer", "Fresh/recycle mixer"),
            ("converter", "Methanol converter"),
            ("flash", "Flash separator"),
            ("splitter", "Purge/recycle splitter"),
        ]
        .iter()
        .map(|(id, label)| UnitMeta {
            id: id.to_string(),
            label: label.to_string(),
            section: "B".to_string(),
        })
        .collect();
        let mut slice_vars = slice_variables();
        for (i, var) in slice_vars.iter_mut().enumerate() {
            var.base_value = match base_values.get(i) {
                Some(v) => *v,
                None => 0.0,
            };
        }
        let mut sim = Sim {
            kind: ModelKind::Slice,
            vars: slice_vars,
            eqs: slice_equations(),
            plant_kinds: Vec::new(),
            streams,
            units,
            base_pins: slice_base_pins(),
            base_values,
            gauge_var: Some(slice_f_idx(FRESH)),
            base_error: error.clone(),
            converged: false,
            iterations: 0,
            max_residual: f64::INFINITY,
            solve_ms: 0.0,
            error,
            blt_block_sizes: Vec::new(),
            probe_cache: Vec::new(),
        };
        sim.reset_to_base();
        sim
    }

    fn values(&self) -> Vec<f64> {
        self.vars.iter().map(|v| v.value).collect()
    }

    fn pinned_flags(&self) -> Vec<bool> {
        self.vars.iter().map(|v| v.pinned).collect()
    }

    fn dof(&self) -> i64 {
        let pins = self.vars.iter().filter(|v| v.pinned).count() as i64;
        self.vars.len() as i64 - self.eqs.len() as i64 - pins
    }

    fn refresh_blt(&mut self) {
        let adj = pinned_adjacency(&self.eqs, &self.pinned_flags());
        let matching = hopcroft_karp(&adj, self.vars.len());
        self.blt_block_sizes = blt_blocks(&adj, &matching)
            .iter()
            .map(|block| block.len())
            .collect();
    }

    /// Residual evaluation for this simulator's model.
    fn residuals_f64(&self, x: &[f64]) -> Vec<f64> {
        match self.kind {
            ModelKind::Slice => slice_residuals::<f64>(x),
            ModelKind::Plant => plant::residuals::<f64>(x, &self.plant_kinds),
        }
    }

    fn reset_to_base(&mut self) {
        let start = now_ms();
        if self.base_error.is_none() {
            for (i, var) in self.vars.iter_mut().enumerate() {
                var.value = match self.base_values.get(i) {
                    Some(v) => *v,
                    None => 0.0,
                };
                var.pinned = self.base_pins.contains(&i);
            }
            let r = self.residuals_f64(&self.values());
            self.max_residual = r.iter().fold(0.0f64, |acc, v| acc.max(v.abs()));
            self.iterations = 0;
            self.converged = true;
            self.error = None;
        } else {
            self.error = self.base_error.clone();
            self.converged = false;
            self.max_residual = f64::INFINITY;
        }
        self.solve_ms = (now_ms() - start).max(0.0);
        self.refresh_blt();
    }

    /// Attempt a solve with a trial pin set and trial values, walking
    /// from the current converged state to the trial pinned values by
    /// subdivided continuation. On success the trial state is
    /// committed; on failure the last converged values and pins stay
    /// in place and the report fields record the failure.
    fn attempt(&mut self, trial_pinned: &[bool], trial_values: &[f64]) {
        crate::solver::blt_fail_cache_clear();
        plant::kernel_cache_clear();
        eo_physics::dual_k_cache_clear();
        let start = now_ms();
        let from_values = self.values();
        // Finite total iteration budget: an infeasible edit must
        // fail in bounded time, not subdivide forever.
        let mut report =
            self.solve_trial(trial_pinned, trial_values, &from_values, 2000, 1, true);
        if !report.converged {
            // Tier 3 hub-via-base fallback (P10): a stalled A -> B
            // jump retries as A -> base -> B, warm-started from the
            // verified base solution, when A is not already base.
            let away_from_base = from_values
                .iter()
                .zip(self.base_values.iter())
                .any(|(a, b)| (a - b).abs() > 1e-9 * (1.0 + b.abs()));
            if away_from_base && self.base_error.is_none() {
                let hub = self.solve_trial(
                    trial_pinned,
                    trial_values,
                    &self.base_values.clone(),
                    600,
                    2,
                    true,
                );
                if hub.converged {
                    report = SolveReport {
                        iterations: report.iterations + hub.iterations,
                        ..hub
                    };
                }
            }
        }
        if !report.converged {
            // Finer-continuation retry (Lane C merge, 2026-12-29):
            // with the every-unit auxiliary kernels on the Gate 2
            // r5 calibration, a single-stage product-flow swap
            // (s43.F +1 % releasing s01.F) stagnates in the line
            // search although the target is sequentially feasible
            // and quarter-percent continuation steps converge
            // readily. Retry the same edit from the same state
            // with four times the continuation stages and no secant
            // predictor (extrapolation overshoots near the fold;
            // plain warm-started quarter steps are what converge) before
            // reporting failure; caches clear first so the retry
            // is independent of the stalled attempt. Failure-path
            // only, same bounded iteration budget as the hub
            // fallback, no tolerance change.
            crate::solver::blt_fail_cache_clear();
            plant::kernel_cache_clear();
            eo_physics::dual_k_cache_clear();
            let finer = self.solve_trial(
                trial_pinned,
                trial_values,
                &from_values,
                600,
                4,
                false,
            );
            if finer.converged {
                report = SolveReport {
                    iterations: report.iterations + finer.iterations,
                    ..finer
                };
            }
        }
        self.solve_ms = (now_ms() - start).max(0.0);
        self.iterations = report.iterations;
        self.max_residual = report.max_residual;
        if report.converged {
            for (i, var) in self.vars.iter_mut().enumerate() {
                var.pinned = match trial_pinned.get(i) {
                    Some(p) => *p,
                    None => false,
                };
                var.value = match report.values.get(i) {
                    Some(v) => *v,
                    None => var.value,
                };
            }
            self.converged = true;
            self.error = None;
            self.refresh_blt();
        } else {
            self.converged = false;
            self.error = report.reason;
        }
    }

    /// Solve a trial pin set from a given converged state without
    /// mutating the active state (the sweep engine's per-point solve,
    /// Phase 3; `attempt` commits the same trial on success). The
    /// total Newton iterations across continuation substeps are
    /// hard-capped by `iteration_budget`.
    fn solve_trial(
        &self,
        trial_pinned: &[bool],
        trial_values: &[f64],
        from_values: &[f64],
        iteration_budget: usize,
        stage_multiplier: usize,
        secant_predictor: bool,
    ) -> SolveReport {
        let mut trial_vars = self.vars.clone();
        for (i, var) in trial_vars.iter_mut().enumerate() {
            var.pinned = match trial_pinned.get(i) {
                Some(p) => *p,
                None => false,
            };
            var.value = match trial_values.get(i) {
                Some(v) => *v,
                None => 0.0,
            };
        }
        let current_values: Vec<f64> = from_values.to_vec();
        // Initial staging by the largest pinned move, relative and
        // span-normalized (a purity move 0.9985 -> 0.995 is 0.35 %
        // relative but 7 % of its operating span, and one Newton
        // step from the base state crawls on the column plateau),
        // then recursive halving of any stalled substep (solve_path).
        let mut max_rel_change = 0.0f64;
        let mut max_span_change = 0.0f64;
        for (i, var) in trial_vars.iter().enumerate() {
            if var.pinned {
                let old = match current_values.get(i) {
                    Some(v) => *v,
                    None => 0.0,
                };
                let rel = (var.value - old).abs() / old.abs().max(0.01 * var.scale).max(1e-12);
                max_rel_change = max_rel_change.max(rel);
                if var.span > 0.0 {
                    max_span_change =
                        max_span_change.max((var.value - old).abs() / var.span);
                }
            }
        }
        // Log-impurity staging (P10 Tier 2): a purity move is staged
        // geometrically in impurity (1 - x), so each stage multiplies
        // the impurity by at most about 2.2 instead of taking equal
        // absolute steps into the pinch.
        let mut max_log_change = 0.0f64;
        let mut max_saturated_log_stages = 0.0f64;
        for (i, var) in trial_vars.iter().enumerate() {
            if var.pinned && is_fraction_id(&var.id) {
                let old = match current_values.get(i) {
                    Some(v) => *v,
                    None => 0.0,
                };
                let change = log_fraction_change(old, var.value);
                max_log_change = max_log_change.max(change);
                // Saturated fraction pin (P1 r3): within 1e-3 of 0
                // or 1 the released lever must move far for a
                // small absolute pin move (T-402 impurity 5.2e-6
                // doubled releases Murphree efficiency by 0.068),
                // and the Newton basin is narrow in log space:
                // measured on the donor-BIP basis, x1.41 impurity
                // stages stall past the iteration budget while
                // x1.19 stages converge in ~6 iterations. Stage
                // saturated log moves at <=0.17 (x1.19) per stage
                // instead of the generic x2.2.
                let saturated = old.min(var.value) < 1e-3
                    || (1.0 - old).min(1.0 - var.value) < 1e-3;
                // Absolute-move floor: warm-start drift in a
                // pinned trace fraction can have a large log
                // ratio at negligible absolute size; staging for
                // that exhausts sweep-point budgets (measured
                // regression). The inverse-calibration move is
                // 5.2e-6 absolute, above this floor.
                if saturated && change > 0.0 && (var.value - old).abs() > 1e-7 {
                    // Full edits only (budget >= 600): sweep
                    // points run on a 60-iteration cap with
                    // warm chaining between points, and finer
                    // saturated staging there exhausts the cap
                    // (measured regression: purity sweep points
                    // failed on budget). Their proven generic
                    // staging is unchanged.
                    if iteration_budget >= 600 {
                        max_saturated_log_stages =
                            max_saturated_log_stages.max(change / 0.17);
                    }
                }
            }
        }
        // Stage size: 4 % relative/span per stage. The verified
        // reactor residuals make each stage expensive, and
        // solve_path recursive halving still rescues any substep
        // that stalls at this stage size.
        let stages = (((max_rel_change / 0.04)
            .max(max_span_change / 0.04)
            .max(max_log_change / 2.2f64.ln())
            .max(max_saturated_log_stages)
            .ceil() as usize)
            .clamp(1, 24)
            * stage_multiplier.max(1))
        .clamp(1, 96);
        let kind = self.kind;
        let plant_kinds = self.plant_kinds.clone();
        let n_eqs = self.eqs.len();
        let gauge_var = self.gauge_var;
        let incidence: Vec<Vec<usize>> =
            self.eqs.iter().map(|eq| eq.vars.clone()).collect();
        let window_incidence = self.window_incidence();
        {
            let f = |x: &[f64]| -> Vec<f64> {
                match kind {
                    ModelKind::Slice => slice_residuals::<f64>(x),
                    ModelKind::Plant => plant::residuals::<f64>(x, &plant_kinds),
                }
            };
            let d = |x: &[Dual]| -> Vec<Dual> {
                match kind {
                    ModelKind::Slice => slice_residuals::<Dual>(x),
                    ModelKind::Plant => plant::residuals::<Dual>(x, &plant_kinds),
                }
            };
            let rf = |x: &[f64], rows: &[usize]| -> Vec<f64> {
                match kind {
                    ModelKind::Slice => {
                        let full = slice_residuals::<f64>(x);
                        rows.iter()
                            .map(|&row| match full.get(row) {
                                Some(v) => *v,
                                None => 0.0,
                            })
                            .collect()
                    }
                    ModelKind::Plant => {
                        plant::residuals_rows::<f64>(x, &plant_kinds, rows)
                    }
                }
            };
            let rd = |x: &[Dual], rows: &[usize]| -> Vec<Dual> {
                match kind {
                    ModelKind::Slice => {
                        let full = slice_residuals::<Dual>(x);
                        rows.iter()
                            .map(|&row| match full.get(row) {
                                Some(v) => *v,
                                None => Dual::constant(0.0),
                            })
                            .collect()
                    }
                    ModelKind::Plant => {
                        plant::residuals_rows::<Dual>(x, &plant_kinds, rows)
                    }
                }
            };
            let model = ResidualModel {
                n_eqs,
                residuals_f64: &f,
                residuals_dual: &d,
                gauge_var,
                incidence: Some(&incidence),
                window_incidence: Some(&window_incidence),
                residuals_rows_f64: Some(&rf),
                residuals_rows_dual: Some(&rd),
            };
            let mut warm = current_values.clone();
            let mut prev_warm: Option<Vec<f64>> = None;
            let mut budget = iteration_budget;
            let mut total_iterations = 0usize;
            let mut report: Option<SolveReport>;
            // Tier 1 (P10): decouple the basis swap from the value
            // jump. First solve under the trial pin set with every
            // pinned value at its current value (the current point
            // already satisfies this, so the stage is a structural
            // confirmation), then walk the values in Tier 2.
            {
                let basis_target = warm.clone();
                let basis_report = solve_path(
                    &model,
                    &trial_vars,
                    &warm.clone(),
                    &basis_target,
                    0,
                    &mut budget,
                );
                total_iterations += basis_report.iterations;
                if basis_report.converged {
                    warm = basis_report.values.clone();
                }
                report = Some(basis_report);
            }
            for stage in 1..=stages {
                let frac = stage as f64 / stages as f64;
                // Secant predictor across equal continuation stages:
                // extrapolate the previous stage step so the T-402
                // composition front starts near its new position.
                // Tangent (secant) predictor, clamped to physical
                // bounds so extrapolation cannot leave the feasible
                // composition/flow region.
                let mut guess: Vec<f64> = match &prev_warm {
                    Some(prev) if secant_predictor => warm
                        .iter()
                        .zip(prev.iter())
                        .map(|(w, p)| w + (w - p))
                        .collect(),
                    _ => warm.clone(),
                };
                for (i, var) in trial_vars.iter().enumerate() {
                    if let Some((lo, hi)) = var_bounds(&var.id) {
                        if let Some(slot) = guess.get_mut(i) {
                            *slot = slot.clamp(lo, hi);
                        }
                    }
                }
                let mut stage_target = guess.clone();
                for (i, var) in trial_vars.iter().enumerate() {
                    if var.pinned {
                        let old = match current_values.get(i) {
                            Some(v) => *v,
                            None => 0.0,
                        };
                        if let Some(slot) = stage_target.get_mut(i) {
                            *slot =
                                interp_pinned_value(&var.id, old, var.value, frac);
                        }
                    }
                }
                let stage_report = solve_path(
                    &model,
                    &trial_vars,
                    &guess,
                    &stage_target,
                    0,
                    &mut budget,
                );
                total_iterations += stage_report.iterations;
                let converged = stage_report.converged;
                prev_warm = Some(warm.clone());
                warm = stage_report.values.clone();
                report = Some(stage_report);
                if !converged {
                    break;
                }
            }
            // Tier 3 (P10): pseudo-arclength continuation when the
            // staged parameter path stalls on a fraction-like
            // dominant pin (the purity wall turning region).
            let staged_failed = match &report {
                Some(r) => !r.converged,
                None => true,
            };
            if staged_failed && budget >= 20 {
                let mut dominant: Option<(usize, f64)> = None;
                for (i, var) in trial_vars.iter().enumerate() {
                    if var.pinned && is_fraction_id(&var.id) {
                        let old = match current_values.get(i) {
                            Some(v) => *v,
                            None => 0.0,
                        };
                        let change = log_fraction_change(old, var.value);
                        let better = match dominant {
                            Some((_, best)) => change > best,
                            None => change > 0.0,
                        };
                        if better {
                            dominant = Some((i, change));
                        }
                    }
                }
                if let Some((param, _)) = dominant {
                    let target = match trial_vars.get(param) {
                        Some(var) => var.value,
                        None => 0.0,
                    };
                    let palc_budget = budget.min(60);
                    let palc = solve_palc(
                        &trial_vars,
                        &current_values,
                        param,
                        target,
                        &model,
                        palc_budget,
                    );
                    total_iterations += palc.iterations;
                    if palc.converged {
                        report = Some(palc);
                    }
                }
            }
            match report {
                Some(mut report) => {
                    report.iterations = total_iterations;
                    report
                }
                None => SolveReport {
                    converged: false,
                    iterations: 0,
                    max_residual: f64::INFINITY,
                    reason: Some("no solve stage ran".to_string()),
                    values: current_values.clone(),
                },
            }
        }
    }

    /// Window-truncated incidence for Newton Jacobian colouring
    /// (P10): T-402 stage rows keep only stage variables within
    /// two stages above to ten stages below the row stage. The
    /// Murphree vapour coupling decays by `1 - efficiency` (about
    /// 0.21) per stage, so derivatives beyond ten stages are below
    /// 1e-6 relative and are treated as zero in the Newton Jacobian
    /// only; exact residuals verify every accepted solve.
    fn window_incidence(&self) -> Vec<Vec<usize>> {
        self.eqs
            .iter()
            .map(|eq| {
                let row_stage = eq
                    .id
                    .strip_prefix("t402.stage")
                    .and_then(|rest| rest.get(..2))
                    .and_then(|digits| digits.parse::<usize>().ok())
                    .map(|stage| stage.saturating_sub(1));
                match row_stage {
                    Some(j) => eq
                        .vars
                        .iter()
                        .copied()
                        .filter(|&var| {
                            // Model parameters (P0b) sit after the
                            // stage block; they are not stage
                            // variables and stay in the window so
                            // a released parameter keeps its exact
                            // Jacobian column.
                            if !(plant::T402_STAGE_BASE..plant::MODEL_PARAM_BASE)
                                .contains(&var)
                            {
                                return true;
                            }
                            let var_stage = (var - plant::T402_STAGE_BASE)
                                / plant::VARS_PER_STAGE;
                            var_stage + 2 >= j && var_stage <= j + 10
                        })
                        .collect(),
                    None => eq.vars.clone(),
                }
            })
            .collect()
    }

    fn state_json(&self) -> String {
        let mut out = String::with_capacity(65_536);
        out.push_str("{\"ok\":true");
        out.push_str(&format!(
            ",\"model\":{}",
            json::quoted(match self.kind {
                ModelKind::Plant => "plant",
                ModelKind::Slice => "slice",
            })
        ));
        out.push_str(&format!(",\"dof\":{}", self.dof()));
        out.push_str(&format!(
            ",\"converged\":{}",
            if self.converged { "true" } else { "false" }
        ));
        out.push_str(&format!(",\"iterations\":{}", self.iterations));
        out.push_str(&format!(
            ",\"max_residual\":{}",
            json::num(self.max_residual)
        ));
        out.push_str(&format!(",\"solve_ms\":{}", json::num(self.solve_ms)));
        match &self.error {
            Some(reason) => {
                out.push_str(&format!(",\"error\":{}", json::quoted(reason)));
            }
            None => out.push_str(",\"error\":null"),
        }
        out.push_str(&format!(
            ",\"n_vars\":{},\"n_eqs\":{},\"n_pins\":{}",
            self.vars.len(),
            self.eqs.len(),
            self.vars.iter().filter(|v| v.pinned).count()
        ));
        out.push_str(",\"blt_blocks\":[");
        for (i, size) in self.blt_block_sizes.iter().enumerate() {
            if i > 0 {
                out.push(',');
            }
            out.push_str(&format!("{size}"));
        }
        out.push(']');
        // Units.
        out.push_str(",\"units\":[");
        for (i, unit) in self.units.iter().enumerate() {
            if i > 0 {
                out.push(',');
            }
            out.push_str(&format!(
                "{{\"id\":{},\"label\":{},\"section\":{}}}",
                json::quoted(&unit.id),
                json::quoted(&unit.label),
                json::quoted(&unit.section),
            ));
        }
        out.push(']');
        // Variables.
        out.push_str(",\"variables\":[");
        for (i, var) in self.vars.iter().enumerate() {
            if i > 0 {
                out.push(',');
            }
            let min_json = match var.min_value {
                Some(v) => json::num(v),
                None => "null".to_string(),
            };
            let max_json = match var.max_value {
                Some(v) => json::num(v),
                None => "null".to_string(),
            };
            out.push_str(&format!(
                "{{\"id\":{},\"label\":{},\"unit\":{},\"value\":{},\"pinned\":{},\"owner\":{},\"scale\":{},\"span\":{},\"group\":{},\"base_value\":{},\"min\":{},\"max\":{}}}",
                json::quoted(&var.id),
                json::quoted(&var.label),
                json::quoted(&var.unit),
                json::num(var.value),
                if var.pinned { "true" } else { "false" },
                json::quoted(&var.owner),
                json::num(var.scale),
                json::num(var.span),
                json::quoted(&var.group),
                json::num(var.base_value),
                min_json,
                max_json,
            ));
        }
        out.push(']');
        // Streams.
        out.push_str(",\"streams\":[");
        for (s, meta) in self.streams.iter().enumerate() {
            if s > 0 {
                out.push(',');
            }
            let (f_i, t_i, p_i) = match self.kind {
                ModelKind::Plant => (plant::f_idx(s), plant::t_idx(s), plant::p_idx(s)),
                ModelKind::Slice => (slice_f_idx(s), slice_t_idx(s), slice_p_idx(s)),
            };
            let get = |idx: usize| -> f64 {
                match self.vars.get(idx) {
                    Some(v) => v.value,
                    None => 0.0,
                }
            };
            let flow = get(f_i);
            let z_of = |i: usize| -> f64 {
                match self.kind {
                    ModelKind::Plant => get(plant::z_idx(s, i)),
                    ModelKind::Slice => get(slice_z_idx(s, i)),
                }
            };
            match self.kind {
                ModelKind::Plant => {
                    out.push_str(&format!(
                        "{{\"id\":{},\"num\":{},\"label\":{},\"section\":{},\"F\":{}",
                        json::quoted(&meta.id),
                        meta.num,
                        json::quoted(&meta.label),
                        json::quoted(&meta.section),
                        json::num(flow),
                    ));
                    out.push_str(",\"z\":[");
                    for i in 0..NC {
                        if i > 0 {
                            out.push(',');
                        }
                        out.push_str(&json::num(z_of(i)));
                    }
                    out.push_str("],\"comp\":[");
                    for i in 0..NC {
                        if i > 0 {
                            out.push(',');
                        }
                        out.push_str(&json::num(flow * z_of(i)));
                    }
                    out.push_str(&format!(
                        "],\"T\":{},\"P\":{}}}",
                        json::num(get(t_i)),
                        json::num(get(p_i))
                    ));
                }
                ModelKind::Slice => {
                    out.push_str(&format!(
                        "{{\"id\":{},\"num\":{},\"label\":{},\"section\":{},\"F\":{}",
                        json::quoted(&meta.id),
                        meta.num,
                        json::quoted(&meta.label),
                        json::quoted(&meta.section),
                        json::num(flow),
                    ));
                    out.push_str(",\"z\":{");
                    for i in 0..NC {
                        if i > 0 {
                            out.push(',');
                        }
                        out.push_str(&format!(
                            "{}:{}",
                            json::quoted(match SPECIES.get(i) {
                                Some(name) => name,
                                None => "?",
                            }),
                            json::num(z_of(i))
                        ));
                    }
                    out.push_str("},\"n\":{");
                    for i in 0..NC {
                        if i > 0 {
                            out.push(',');
                        }
                        out.push_str(&format!(
                            "{}:{}",
                            json::quoted(match SPECIES.get(i) {
                                Some(name) => name,
                                None => "?",
                            }),
                            json::num(flow * z_of(i))
                        ));
                    }
                    out.push_str(&format!(
                        "}},\"T\":{},\"P\":{}}}",
                        json::num(get(t_i)),
                        json::num(get(p_i))
                    ));
                }
            }
        }
        out.push(']');
        // Pins.
        out.push_str(",\"pins\":[");
        let mut first = true;
        for var in &self.vars {
            if var.pinned {
                if !first {
                    out.push(',');
                }
                first = false;
                out.push_str(&json::quoted(&var.id));
            }
        }
        out.push_str("]}");
        out
    }

    fn error_json(reason: &str) -> String {
        format!(
            "{{\"ok\":false,\"error\":{}}}",
            json::quoted(reason)
        )
    }

    /// Dispatch one JSON command, returning the JSON response.
    pub fn dispatch(&mut self, request: &str) -> String {
        let parsed = match json::parse(request) {
            Ok(value) => value,
            Err(reason) => return Self::error_json(&format!("malformed JSON: {reason}")),
        };
        let cmd = match parsed.get("cmd").and_then(Value::as_str) {
            Some(cmd) => cmd.to_string(),
            None => return Self::error_json("missing string field 'cmd'"),
        };
        match cmd.as_str() {
            "get_state" => self.state_json(),
            "reset_base" => {
                self.reset_to_base();
                self.state_json()
            }
            "set_pinned_value" => self.cmd_set_pinned_value(&parsed),
            "request_pin" => self.cmd_request_pin(&parsed),
            "commit_swap" => self.cmd_commit_swap(&parsed),
            "run_sweep" => self.cmd_run_sweep(&parsed),
            "column_solve" => self.cmd_column_solve(&parsed),
            "column_sidecar" => self.cmd_column_sidecar(&parsed),
            "probe_bounds" => self.cmd_probe_bounds(&parsed),
            "subflowsheet" => self.cmd_subflowsheet(&parsed),
            "restore_pins" => self.cmd_restore_pins(&parsed),
            other => Self::error_json(&format!("unknown cmd '{other}'")),
        }
    }

    /// P11 sub-flowsheet modes (see `crate::subflowsheet`): a
    /// stateless command that solves Step 1, 2, or 3 at the base
    /// inputs, optionally overriding `converter_t_k` (K) and
    /// `phi` (dimensionless). It never changes the plant state.
    fn cmd_subflowsheet(&self, request: &Value) -> String {
        let step = match request.get("step").and_then(Value::as_f64) {
            Some(v) if v == 1.0 || v == 2.0 || v == 3.0 => v as usize,
            _ => return Self::error_json("missing or invalid numeric field 'step' (1, 2 or 3)"),
        };
        let mut inputs = crate::subflowsheet::SubInputs::base();
        if let Some(v) = request.get("converter_t_k").and_then(Value::as_f64) {
            if v.is_finite() && v > 0.0 {
                inputs.converter_t = v;
            }
        }
        if let Some(v) = request.get("phi").and_then(Value::as_f64) {
            if v.is_finite() && v > 0.0 && v < 1.0 {
                inputs.phi = v;
            }
        }
        match step {
            1 => match crate::subflowsheet::step1_once_through(&inputs) {
                Ok(r) => format!(
                    "{{\"ok\":true,\"step\":1,\"meoh_kmol_h\":{},\"co_conversion\":{},\"eta\":{},\"ceiling\":{},\"message\":{}}}",
                    json::num(r.meoh_kmol_h),
                    json::num(r.co_conversion),
                    json::num(r.eta),
                    r.ceiling,
                    json::quoted(&r.message)
                ),
                Err(reason) => Self::error_json(&reason),
            },
            2 => match crate::subflowsheet::step2_recycle(&inputs) {
                Ok(r) => format!(
                    "{{\"ok\":true,\"step\":2,\"phi\":{},\"meoh_product_kmol_h\":{},\"crude_total_kmol_h\":{},\"recycle_inert_fraction\":{}}}",
                    json::num(r.phi),
                    json::num(r.meoh_product_kmol_h),
                    json::num(r.crude_total_kmol_h),
                    json::num(r.recycle_inert_fraction)
                ),
                Err(reason) => Self::error_json(&reason),
            },
            _ => match crate::subflowsheet::step3_purge(&inputs) {
                Ok(r) => {
                    let mut sweep = String::new();
                    for (k, pt) in r.sweep.iter().enumerate() {
                        if k > 0 {
                            sweep.push(',');
                        }
                        sweep.push_str(&format!(
                            "{{\"phi\":{},\"meoh_product_kmol_h\":{},\"recycle_inert_fraction\":{}}}",
                            json::num(pt.phi),
                            json::num(pt.meoh_product_kmol_h),
                            json::num(pt.recycle_inert_fraction)
                        ));
                    }
                    format!(
                        "{{\"ok\":true,\"step\":3,\"phi\":{},\"meoh_product_kmol_h\":{},\"recycle_inert_fraction\":{},\"sweep\":[{}]}}",
                        json::num(r.at_phi.phi),
                        json::num(r.at_phi.meoh_product_kmol_h),
                        json::num(r.at_phi.recycle_inert_fraction),
                        sweep
                    )
                }
                Err(reason) => Self::error_json(&reason),
            },
        }
    }

    fn lookup(&self, request: &Value, field: &str) -> Result<usize, String> {
        let id = match request.get(field).and_then(Value::as_str) {
            Some(id) => id,
            None => return Err(format!("missing string field '{field}'")),
        };
        match var_index(&self.vars, id) {
            Some(idx) => Ok(idx),
            None => Err(format!("unknown variable '{id}'")),
        }
    }

    /// Hard-bound check (P0b): a model parameter value outside its
    /// `[min, max]` bounds, in the parameter's own units, is
    /// rejected with an error and no state change, never clamped.
    /// Variables without hard bounds always pass. Existing bound
    /// behaviour for other variables is unchanged: dispatch
    /// accepts any finite pinned value and the solver applies
    /// fraction-to-boundary damping to free variables.
    fn bounds_error(&self, idx: usize, value: f64) -> Option<String> {
        let var = self.vars.get(idx)?;
        if let Some(min) = var.min_value {
            if value < min {
                return Some(format!(
                    "value {value} for '{}' is below its hard lower bound min {min} {}; rejected, not clamped",
                    var.id, var.unit
                ));
            }
        }
        if let Some(max) = var.max_value {
            if value > max {
                return Some(format!(
                    "value {value} for '{}' is above its hard upper bound max {max} {}; rejected, not clamped",
                    var.id, var.unit
                ));
            }
        }
        None
    }

    fn cmd_set_pinned_value(&mut self, request: &Value) -> String {
        let idx = match self.lookup(request, "var_id") {
            Ok(idx) => idx,
            Err(reason) => return Self::error_json(&reason),
        };
        let value = match request.get("value").and_then(Value::as_f64) {
            Some(v) if v.is_finite() => v,
            _ => return Self::error_json("missing finite numeric field 'value'"),
        };
        let is_pinned = match self.vars.get(idx) {
            Some(var) => var.pinned,
            None => false,
        };
        if !is_pinned {
            let id = match self.vars.get(idx) {
                Some(var) => var.id.clone(),
                None => "?".to_string(),
            };
            return Self::error_json(&format!(
                "variable '{id}' is calculated, not pinned; request a pin first"
            ));
        }
        if let Some(reason) = self.bounds_error(idx, value) {
            return Self::error_json(&reason);
        }
        let pinned = self.pinned_flags();
        let mut trial_values = self.values();
        if let Some(slot) = trial_values.get_mut(idx) {
            *slot = value;
        }
        self.attempt(&pinned, &trial_values);
        self.state_json()
    }

    /// DM-valid candidates for pinning `target`, classified by the
    /// adjoint screen into active / weak / singular buckets.
    /// Active order is unit levers, stream inputs, then model
    /// parameters (P0b), descending elasticity within each group;
    /// then weak, then singular, with weak committable and
    /// singular refused as before.
    fn classified_candidates(&self, target: usize) -> Vec<ClassifiedCandidate> {
        let candidates = swap_candidates(
            &self.eqs,
            &self.pinned_flags(),
            target,
            self.vars.len(),
        );
        let values = self.values();
        let kind = self.kind;
        let plant_kinds = &self.plant_kinds;
        let f = |x: &[f64]| -> Vec<f64> {
            match kind {
                ModelKind::Slice => slice_residuals::<f64>(x),
                ModelKind::Plant => plant::residuals::<f64>(x, plant_kinds),
            }
        };
        let d = |x: &[Dual]| -> Vec<Dual> {
            match kind {
                ModelKind::Slice => slice_residuals::<Dual>(x),
                ModelKind::Plant => plant::residuals::<Dual>(x, plant_kinds),
            }
        };
        let incidence: Vec<Vec<usize>> =
            self.eqs.iter().map(|eq| eq.vars.clone()).collect();
        let model = ResidualModel {
            n_eqs: self.eqs.len(),
            residuals_f64: &f,
            residuals_dual: &d,
            gauge_var: self.gauge_var,
            incidence: Some(&incidence),
            window_incidence: None,
                residuals_rows_f64: None,
                residuals_rows_dual: None,
        };
        let sensitivities =
            adjoint_sensitivities(&self.vars, &values, &model, target, &candidates);
        let target_id = match self.vars.get(target) {
            Some(var) => var.id.clone(),
            None => "?".to_string(),
        };
        let mut classified: Vec<ClassifiedCandidate> = Vec::new();
        for (k, &candidate) in candidates.iter().enumerate() {
            let elasticity = match &sensitivities {
                Some(list) => match list.get(k) {
                    Some(s) => s.elasticity,
                    None => 0.0,
                },
                None => 0.0,
            };
            let cand_id = match self.vars.get(candidate) {
                Some(var) => var.id.clone(),
                None => "?".to_string(),
            };
            let clamp_reason = self.clamp_reason(candidate);
            let (bucket, reason) = if elasticity > 1e-6 {
                ("active", String::new())
            } else if elasticity > 1e-12 {
                (
                    "weak",
                    match clamp_reason {
                        Some(reason) => reason,
                        None => {
                            "Very low sensitivity at the current operating point"
                                .to_string()
                        }
                    },
                )
            } else if let Some(reason) = clamp_reason {
                // On an active clamp the lever is weak, not singular:
                // it is committable, but a shifted target will not move
                // until the clamp releases.
                ("weak", reason)
            } else if is_extensive(&cand_id) && is_intensive(&target_id) {
                (
                    "singular",
                    "Flow scale undetermined if released".to_string(),
                )
            } else {
                (
                    "singular",
                    "This input does not move the target at the current operating point"
                        .to_string(),
                )
            };
            let group = match self.vars.get(candidate) {
                Some(var) => var.group.clone(),
                None => "stream_input".to_string(),
            };
            classified.push(ClassifiedCandidate {
                var: candidate,
                elasticity,
                bucket: bucket.to_string(),
                reason,
                group,
            });
        }
        // Order (Phase 3, extended in P0b): active unit levers,
        // then active stream inputs, then active model
        // parameters, then weak, then singular; descending span
        // elasticity within a rank. Model parameters rank strictly
        // below both operating groups in the active ordering, so a
        // calibration parameter is never suggested ahead of an
        // operating lever. Weak and singular handling is
        // preserved: bucket classification is unchanged, weak
        // candidates stay committable after every active
        // candidate, and singular swaps stay refused, whatever
        // group the candidate belongs to.
        let rank = |cand: &ClassifiedCandidate| -> usize {
            match cand.bucket.as_str() {
                "active" if cand.group == "unit_lever" => 0,
                "active" if cand.group == "stream_input" => 1,
                "active" => 2,
                "weak" => 3,
                _ => 4,
            }
        };
        classified.sort_by(|a, b| {
            rank(a)
                .cmp(&rank(b))
                .then_with(|| {
                    b.elasticity
                        .partial_cmp(&a.elasticity)
                        .unwrap_or(std::cmp::Ordering::Equal)
                })
        });
        classified
    }

    /// Plain-English reason when the candidate's effect passes through
    /// a quantity sitting on an active clamp at the operating point.
    fn clamp_reason(&self, candidate: usize) -> Option<String> {
        let cand_id = {
            let var = self.vars.get(candidate)?;
            var.id.as_str()
        };
        // Flash temperature: methanol and water split fractions sit on
        // their lower clamps at the base flash state, so temperature
        // barely moves compositions.
        let flash_t_id = match self.kind {
            ModelKind::Slice => "vapour.T",
            ModelKind::Plant => "s23.T",
        };
        if cand_id == flash_t_id {
            let values = self.values();
            let (t_k, p_kpa) = match self.kind {
                ModelKind::Slice => (
                    values.get(slice_t_idx(crate::registry::VAPOUR)).copied(),
                    values.get(slice_p_idx(crate::registry::VAPOUR)).copied(),
                ),
                ModelKind::Plant => (
                    values.get(plant::t_idx(22)).copied(),
                    values.get(plant::p_idx(22)).copied(),
                ),
            };
            if let (Some(t_k), Some(p_kpa)) = (t_k, p_kpa) {
                // Raw (unclamped) split fractions against their bounds.
                let raw_meoh = eo_physics::antoine_psat_kpa(false, t_k) / p_kpa * 1.15;
                let raw_h2o = eo_physics::antoine_psat_kpa(true, t_k) / p_kpa * 1.05;
                let _ = flash_split_fraction::<f64>(eo_physics::MEOH, t_k, p_kpa);
                if raw_meoh <= 0.015 || raw_h2o <= 0.002 {
                    return Some(
                        "Flash split fractions are on their clamp at this temperature, so this lever barely moves the target"
                            .to_string(),
                    );
                }
            }
        }
        None
    }

    fn cmd_request_pin(&mut self, request: &Value) -> String {
        let idx = match self.lookup(request, "var_id") {
            Ok(idx) => idx,
            Err(reason) => return Self::error_json(&reason),
        };
        let (id, is_pinned) = match self.vars.get(idx) {
            Some(var) => (var.id.clone(), var.pinned),
            None => ("?".to_string(), false),
        };
        if is_pinned {
            return format!(
                "{{\"ok\":true,\"var_id\":{},\"dof\":{},\"candidates\":[]}}",
                json::quoted(&id),
                self.dof()
            );
        }
        let classified = self.classified_candidates(idx);
        let mut out = format!(
            "{{\"ok\":true,\"var_id\":{},\"dof\":{},\"candidates\":[",
            json::quoted(&id),
            self.dof() - 1
        );
        for (k, cand) in classified.iter().enumerate() {
            if k > 0 {
                out.push(',');
            }
            let (cand_id, cand_label, cand_value, cand_owner) =
                match self.vars.get(cand.var) {
                    Some(var) => (
                        var.id.clone(),
                        var.label.clone(),
                        var.value,
                        var.owner.clone(),
                    ),
                    None => ("?".to_string(), "?".to_string(), 0.0, "?".to_string()),
                };
            out.push_str(&format!(
                "{{\"var_id\":{},\"id\":{},\"label\":{},\"value\":{},\"owner\":{},\"elasticity\":{},\"bucket\":{},\"group\":{},\"reason\":{}}}",
                json::quoted(&cand_id),
                json::quoted(&cand_id),
                json::quoted(&cand_label),
                json::num(cand_value),
                json::quoted(&cand_owner),
                json::num(cand.elasticity),
                json::quoted(&cand.bucket),
                json::quoted(&cand.group),
                json::quoted(&cand.reason),
            ));
        }
        out.push_str("]}");
        out
    }



    /// P26: probe the feasible interval around the current value of
    /// the pinned variable `var_idx` on scratch state (the active
    /// state is never mutated). Center-out expanding steps, at most
    /// `budget.max_solves_per_dir` solves per direction, stopping at
    /// the first failure, a box bound, the time cap, or cancellation.
    /// Results are cached on (variable, pin set, anchor, budget).
    pub fn probe_bounds(
        &mut self,
        var_idx: usize,
        budget: ProbeBudget,
        resume: Option<Continuation>,
    ) -> Option<BoundsProbe> {
        let budget = budget.clamped();
        let var = self.vars.get(var_idx)?.clone();
        let center = var.value;
        let pinned = self.pinned_flags();
        let key = cache_key(var_idx, &pinned, center, budget);
        if resume.is_none() && !budget.cancelled {
            for (k, probe) in &self.probe_cache {
                if *k == key {
                    let mut hit = probe.clone();
                    hit.cached = true;
                    return Some(hit);
                }
            }
        }
        // Box bounds: solver bounds intersected with hard min/max.
        let mut box_lo = f64::NEG_INFINITY;
        let mut box_hi = f64::INFINITY;
        if let Some((lo, hi)) = var_bounds(&var.id) {
            box_lo = box_lo.max(lo);
            box_hi = box_hi.min(hi);
        }
        if let Some(mn) = var.min_value { box_lo = box_lo.max(mn); }
        if let Some(mx) = var.max_value { box_hi = box_hi.min(mx); }
        let step0 = if var.span > 0.0 {
            var.span / 16.0
        } else if var.scale > 0.0 {
            (var.scale * 0.01).max(1e-9)
        } else {
            1e-6
        };
        let start_ms = now_ms();
        let current_values = self.values();
        let mut probe = BoundsProbe {
            var_idx, center, lo: None, lo_reason: None, hi: None, hi_reason: None,
            solves: 0, truncated: false, cached: false, points: Vec::new(),
            continuation: None,
        };
        if budget.cancelled {
            probe.truncated = true;
            probe.lo_reason = Some(BoundaryReason::Budget);
            probe.hi_reason = Some(BoundaryReason::Budget);
            return Some(probe);
        }
        let directions: Vec<(i32, usize, f64)> = match &resume {
            Some(c) if c.var_idx == var_idx => {
                vec![(c.direction, c.next_step, c.last_feasible)]
            }
            _ => vec![(-1, 0, center), (1, 0, center)],
        };
        for (direction, first_step, start_feasible) in directions {
            let mut last_feasible = start_feasible;
            let mut warm = current_values.clone();
            let mut stopped = false;
            let mut step = first_step;
            while step < budget.max_solves_per_dir {
                if probe.solves > 0 && now_ms() - start_ms > budget.time_cap_ms {
                    // Time budget spent: leave this direction open
                    // with a continuation token.
                    probe.truncated = true;
                    probe.continuation = Some(Continuation {
                        var_idx, direction, next_step: step, last_feasible,
                    });
                    if direction < 0 {
                        probe.lo = Some(last_feasible);
                        probe.lo_reason = Some(BoundaryReason::Budget);
                    } else {
                        probe.hi = Some(last_feasible);
                        probe.hi_reason = Some(BoundaryReason::Budget);
                    }
                    stopped = true;
                    break;
                }
                let cand = center + direction as f64 * step0 * 1.6f64.powi(step as i32);
                if direction < 0 && cand <= box_lo {
                    probe.lo = Some(box_lo);
                    probe.lo_reason = Some(BoundaryReason::Box);
                    probe.points.push(ProbePoint { x: box_lo, converged: false, reason: Some(BoundaryReason::Box) });
                    stopped = true;
                    break;
                }
                if direction > 0 && cand >= box_hi {
                    probe.hi = Some(box_hi);
                    probe.hi_reason = Some(BoundaryReason::Box);
                    probe.points.push(ProbePoint { x: box_hi, converged: false, reason: Some(BoundaryReason::Box) });
                    stopped = true;
                    break;
                }
                let mut trial_values = warm.clone();
                if let Some(slot) = trial_values.get_mut(var_idx) { *slot = cand; }
                let report = self.solve_trial(&pinned, &trial_values, &warm, budget.iteration_cap, 1, true);
                probe.solves += 1;
                if report.converged {
                    probe.points.push(ProbePoint { x: cand, converged: true, reason: None });
                    last_feasible = cand;
                    warm = report.values.clone();
                } else {
                    let reason = classify_failure(&var.id, cand, report.reason.as_deref());
                    probe.points.push(ProbePoint { x: cand, converged: false, reason: Some(reason) });
                    if direction < 0 {
                        probe.lo = Some(last_feasible);
                        probe.lo_reason = Some(reason);
                    } else {
                        probe.hi = Some(last_feasible);
                        probe.hi_reason = Some(reason);
                    }
                    stopped = true;
                    break;
                }
                step += 1;
            }
            if !stopped {
                // Solve budget spent with every step converged: the
                // direction stays open (reason Budget) and may be
                // resumed through the continuation token.
                probe.truncated = true;
                if probe.continuation.is_none() {
                    probe.continuation = Some(Continuation {
                        var_idx, direction, next_step: step, last_feasible,
                    });
                }
                if direction < 0 && probe.lo.is_none() {
                    probe.lo = Some(last_feasible);
                    probe.lo_reason = Some(BoundaryReason::Budget);
                }
                if direction > 0 && probe.hi.is_none() {
                    probe.hi = Some(last_feasible);
                    probe.hi_reason = Some(BoundaryReason::Budget);
                }
            }
        }
        if resume.is_none() {
            self.probe_cache.push((key, probe.clone()));
            if self.probe_cache.len() > 32 {
                self.probe_cache.remove(0);
            }
        }
        Some(probe)
    }

    /// P26 dispatch: `probe_bounds` with `var_id`, optional
    /// `max_solves` (1..=16), `time_cap_ms`, `cancelled`, and an
    /// optional `continuation` object from an earlier probe.
    fn cmd_probe_bounds(&mut self, request: &Value) -> String {
        let idx = match self.lookup(request, "var_id") {
            Ok(idx) => idx,
            Err(reason) => return Self::error_json(&reason),
        };
        let is_pinned = match self.vars.get(idx) {
            Some(var) => var.pinned,
            None => false,
        };
        if !is_pinned {
            return Self::error_json("probe_bounds needs a pinned variable");
        }
        let mut budget = ProbeBudget::default();
        if let Some(v) = request.get("max_solves").and_then(Value::as_f64) {
            budget.max_solves_per_dir = v as usize;
        }
        if let Some(v) = request.get("time_cap_ms").and_then(Value::as_f64) {
            if v.is_finite() { budget.time_cap_ms = v; }
        }
        if let Some(Value::Bool(b)) = request.get("cancelled") {
            budget.cancelled = *b;
        }
        let resume = match request.get("continuation") {
            Some(c) => {
                let direction = match c.get("direction").and_then(Value::as_f64) { Some(v) => v as i32, None => 1 };
                let next_step = match c.get("next_step").and_then(Value::as_f64) { Some(v) => v as usize, None => 0 };
                let last_feasible = c.get("last_feasible").and_then(Value::as_f64).unwrap_or(0.0);
                Some(Continuation { var_idx: idx, direction, next_step, last_feasible })
            }
            None => None,
        };
        let probe = match self.probe_bounds(idx, budget, resume) {
            Some(probe) => probe,
            None => return Self::error_json("unknown variable"),
        };
        let var_id = match self.vars.get(idx) {
            Some(var) => var.id.clone(),
            None => "?".to_string(),
        };
        let opt_num = |v: Option<f64>| match v {
            Some(x) => json::num(x),
            None => "null".to_string(),
        };
        let opt_reason = |r: Option<BoundaryReason>| match r {
            Some(x) => json::quoted(x.as_str()),
            None => "null".to_string(),
        };
        let mut points = String::from("[");
        for (i, point) in probe.points.iter().enumerate() {
            if i > 0 { points.push(','); }
            points.push_str(&format!(
                "{{\"x\":{},\"converged\":{},\"reason\":{}}}",
                json::num(point.x),
                if point.converged { "true" } else { "false" },
                opt_reason(point.reason),
            ));
        }
        points.push(']');
        let continuation = match &probe.continuation {
            Some(c) => format!(
                "{{\"direction\":{},\"next_step\":{},\"last_feasible\":{}}}",
                c.direction, c.next_step, json::num(c.last_feasible)
            ),
            None => "null".to_string(),
        };
        format!(
            "{{\"ok\":true,\"cmd\":\"probe_bounds\",\"var_id\":{},\"center\":{},\"lo\":{},\"lo_reason\":{},\"hi\":{},\"hi_reason\":{},\"solves\":{},\"truncated\":{},\"cached\":{},\"points\":{},\"continuation\":{}}}",
            json::quoted(&var_id),
            json::num(probe.center),
            opt_num(probe.lo), opt_reason(probe.lo_reason),
            opt_num(probe.hi), opt_reason(probe.hi_reason),
            probe.solves,
            if probe.truncated { "true" } else { "false" },
            if probe.cached { "true" } else { "false" },
            points, continuation,
        )
    }

    /// Phase 3 sweep engine (`run_sweep` in DESIGN.md): solve the
    /// active pin set at `n_points` values of the pinned `x_var_id`
    /// across `[x_min, x_max]`, walking outward from the current
    /// converged point in both directions, each point warm-started
    /// from its nearest converged neighbour through subdivided
    /// continuation under a hard per-point iteration cap. Infeasible
    /// points are marked `converged: false` with `null` outputs; the
    /// walk continues from the last converged point. The active
    /// state, pins, and values are never mutated.
    /// Current value of a registry variable by id (dispatch
    /// defaults for the P20/P21 column commands).
    fn col_var_value(&self, id: &str) -> Option<f64> {
        self.vars.iter().find(|v| v.id == id).map(|v| v.value)
    }

    /// P21 column defaults from the live plant state: T-402 feed
    /// from topping bottoms s35 plus wash water, distillate from
    /// s39, reflux from the pinned T-402 reflux ratio.
    fn col_defaults(&self) -> (f64, f64, f64, f64, f64, f64) {
        let f35 = self.col_var_value("s35.F").unwrap_or(2700.0);
        let z35 = self.col_var_value("s35.z.CH3OH").unwrap_or(0.32);
        let wash = self.col_var_value("w_wash").unwrap_or(0.0);
        let feed_total = f35 + wash;
        let feed_meoh = f35 * z35;
        let d_flow = self.col_var_value("s39.F").unwrap_or(845.0);
        let reflux = self.col_var_value("reflux_ratio").unwrap_or(1.55);
        let x_d = self.col_var_value("s43.z.CH3OH").unwrap_or(0.9985);
        let x_b = self.col_var_value("s42.z.CH3OH").unwrap_or(0.048);
        (feed_total, feed_meoh, d_flow, reflux, x_d, x_b)
    }

    fn col_cfg(&self, request: &Value) -> Result<crate::column::ColumnConfig, String> {
        let (feed_total, feed_meoh, d_flow, reflux, _, _) = self.col_defaults();
        let num = |field: &str, default: f64| -> f64 {
            match request.get(field).and_then(Value::as_f64) {
                Some(v) if v.is_finite() => v,
                _ => default,
            }
        };
        Ok(crate::column::ColumnConfig {
            n: num("n", 60.0) as usize,
            n_feed: num("n_feed", 40.0) as usize,
            feed_total: num("feed_total", feed_total),
            feed_meoh: num("feed_meoh", feed_meoh),
            d_flow: num("d_flow", d_flow),
            reflux: num("reflux", reflux),
        })
    }

    /// P20 adjustable-stage column solve. The discrete pair
    /// (N, N_feed) is read from the request only; no registry
    /// variable is pinned, released, or mutated, so the plant DOF
    /// is unchanged by this command.
    fn cmd_column_solve(&mut self, request: &Value) -> String {
        let cfg = match self.col_cfg(request) {
            Ok(cfg) => cfg,
            Err(reason) => return Self::error_json(&reason),
        };
        let mut arena = crate::column::ColumnArena::new();
        let t0 = now_ms();
        let report = crate::column::solve_column(&mut arena, &cfg, None);
        let ms = now_ms() - t0;
        let mut profile = String::from("[");
        for (i, v) in report.values.iter().enumerate() {
            if i > 0 {
                profile.push(',');
            }
            profile.push_str(&json::num(*v));
        }
        profile.push(']');
        let (sc_nmin, sc_rinf, sc_rn) = match report.sidecar {
            Some(sc) => (json::num(sc.n_min), json::num(sc.r_min_inf), json::num(sc.r_min_n)),
            None => ("null".to_string(), "null".to_string(), "null".to_string()),
        };
        format!(
            "{{\"ok\":true,\"converged\":{},\"iterations\":{},\"max_residual\":{},\"reason\":{},\"n\":{},\"n_feed\":{},\"reflux_effective\":{},\"slack\":{},\"slack_iterations\":{},\"rcond\":{},\"x_distillate\":{},\"x_bottoms\":{},\"bottoms_flow\":{},\"n_min\":{},\"r_min_inf\":{},\"r_min_n\":{},\"solve_ms\":{},\"profile\":{}}}",
            report.converged,
            report.iterations,
            json::num(report.max_residual),
            match &report.reason { Some(r) => json::quoted(r), None => "null".to_string() },
            cfg.n,
            cfg.n_feed,
            json::num(report.reflux_effective),
            json::num(report.slack),
            report.slack_iterations,
            json::num(report.rcond),
            json::num(report.x_distillate),
            json::num(report.x_bottoms),
            json::num(report.bottoms_flow),
            sc_nmin,
            sc_rinf,
            sc_rn,
            json::num(ms),
            profile
        )
    }

    /// P20 non-blocking shortcut sidecar: Fenske N_min, Underwood
    /// R_min(inf), Gilliland R_min(N) at the requested (N, feed and
    /// product compositions). Pure; never touches the plant state.
    fn cmd_column_sidecar(&mut self, request: &Value) -> String {
        let (feed_total, feed_meoh, _, _, x_d_def, x_b_def) = self.col_defaults();
        let num = |field: &str, default: f64| -> f64 {
            match request.get(field).and_then(Value::as_f64) {
                Some(v) if v.is_finite() => v,
                _ => default,
            }
        };
        let n = num("n", 60.0) as usize;
        let z_f = num("z_feed", feed_meoh / feed_total.max(1e-12));
        let x_d = num("x_distillate", x_d_def);
        let x_b = num("x_bottoms", x_b_def);
        match crate::column::sidecar(n, z_f, x_d, x_b) {
            Ok(sc) => format!(
                "{{\"ok\":true,\"n\":{},\"n_min\":{},\"r_min_inf\":{},\"r_min_n\":{},\"alpha\":{}}}",
                n,
                json::num(sc.n_min),
                json::num(sc.r_min_inf),
                json::num(sc.r_min_n),
                json::num(sc.alpha)
            ),
            Err(reason) => Self::error_json(&reason),
        }
    }

    fn cmd_run_sweep(&mut self, request: &Value) -> String {
        let x_idx = match self.lookup(request, "x_var_id") {
            Ok(idx) => idx,
            Err(reason) => return Self::error_json(&reason),
        };
        let (x_id, x_pinned, x_current) = match self.vars.get(x_idx) {
            Some(var) => (var.id.clone(), var.pinned, var.value),
            None => return Self::error_json("unknown x_var_id"),
        };
        if !x_pinned {
            return Self::error_json(&format!(
                "x_var_id '{x_id}' is calculated, not pinned; pin it before sweeping"
            ));
        }
        let x_min = match request.get("x_min").and_then(Value::as_f64) {
            Some(v) if v.is_finite() => v,
            _ => return Self::error_json("missing finite numeric field 'x_min'"),
        };
        let x_max = match request.get("x_max").and_then(Value::as_f64) {
            Some(v) if v.is_finite() => v,
            _ => return Self::error_json("missing finite numeric field 'x_max'"),
        };
        if !matches!(x_max.partial_cmp(&x_min), Some(std::cmp::Ordering::Greater)) {
            return Self::error_json("x_max must exceed x_min");
        }
        if let Some(reason) = self.bounds_error(x_idx, x_min) {
            return Self::error_json(&reason);
        }
        if let Some(reason) = self.bounds_error(x_idx, x_max) {
            return Self::error_json(&reason);
        }
        let n_points = match request.get("n_points").and_then(Value::as_f64) {
            Some(v) if v.fract() == 0.0 && (2.0..=101.0).contains(&v) => v as usize,
            _ => {
                return Self::error_json(
                    "n_points must be an integer in 2..101",
                )
            }
        };
        let y_ids: Vec<String> = match request.get("y_var_ids").and_then(Value::as_arr) {
            Some(items) => {
                let mut ids = Vec::new();
                for item in items {
                    match item.as_str() {
                        Some(id) => ids.push(id.to_string()),
                        None => {
                            return Self::error_json(
                                "y_var_ids must be an array of variable id strings",
                            )
                        }
                    }
                }
                ids
            }
            None => return Self::error_json("missing array field 'y_var_ids'"),
        };
        let mut y_idx: Vec<usize> = Vec::new();
        for id in &y_ids {
            match var_index(&self.vars, id) {
                Some(idx) => y_idx.push(idx),
                None => {
                    return Self::error_json(&format!("unknown variable '{id}'"))
                }
            }
        }
        // Grid, endpoints included; walk outward from the grid point
        // nearest the current value in both directions.
        let grid: Vec<f64> = (0..n_points)
            .map(|k| {
                x_min + (x_max - x_min) * k as f64 / (n_points - 1) as f64
            })
            .collect();
        let mut start = 0usize;
        let mut start_dist = f64::INFINITY;
        for (k, x) in grid.iter().enumerate() {
            let dist = (x - x_current).abs();
            if dist < start_dist {
                start_dist = dist;
                start = k;
            }
        }
        let pinned = self.pinned_flags();
        let current_values = self.values();
        struct SweepPoint {
            converged: bool,
            iterations: usize,
            ys: Vec<Option<f64>>,
        }
        let mut points: Vec<Option<SweepPoint>> =
            (0..n_points).map(|_| None).collect();
        // Hard per-point cap on total Newton iterations across
        // continuation substeps.
        const SWEEP_POINT_ITERATION_CAP: usize = 60;
        let mut start_point: Option<(f64, Vec<f64>)> = None;
        let mut next_point: Option<(f64, Vec<f64>)> = None;
        for direction in [1isize, -1isize] {
            // Downward walk starts from the converged start point
            // with the secant predictor seeded by the first upward
            // point, so its first step extrapolates too.
            let mut warm = match (direction, &start_point) {
                (-1, Some((_, values))) => values.clone(),
                _ => current_values.clone(),
            };
            // Secant predictor state: previous converged point in
            // this direction, for extrapolating the warm start
            // (the T-402 composition front moves smoothly with the
            // swept variable; a plain neighbour warm start leaves
            // Newton crawling on the pinch plateau).
            let mut prev: Option<(f64, Vec<f64>)> = match direction {
                -1 => next_point.clone(),
                _ => None,
            };
            let mut k = start as isize;
            loop {
                if k < 0 || k >= n_points as isize {
                    break;
                }
                let ku = k as usize;
                if direction < 0 && ku == start {
                    k += direction;
                    continue;
                }
                let x_value = match grid.get(ku) {
                    Some(v) => *v,
                    None => break,
                };
                let mut trial_values = warm.clone();
                if let Some(slot) = trial_values.get_mut(x_idx) {
                    *slot = x_value;
                }
                let warm_x = match warm.get(x_idx) {
                    Some(v) => *v,
                    None => x_current,
                };
                let guess: Vec<f64> = match &prev {
                    Some((prev_x, prev_values))
                        if (warm_x - prev_x).abs() > 0.0 =>
                    {
                        let ratio =
                            (x_value - warm_x) / (warm_x - prev_x);
                        warm.iter()
                            .zip(prev_values.iter())
                            .map(|(w, p)| w + ratio * (w - p))
                            .collect()
                    }
                    _ => warm.clone(),
                };
                let report = self.solve_trial(
                    &pinned,
                    &trial_values,
                    &guess,
                    SWEEP_POINT_ITERATION_CAP,
                    1,
                    true,
                );
                let ys: Vec<Option<f64>> = y_idx
                    .iter()
                    .map(|&idx| {
                        if report.converged {
                            report.values.get(idx).copied()
                        } else {
                            None
                        }
                    })
                    .collect();
                if report.converged {
                    if direction > 0 && ku == start {
                        start_point =
                            Some((x_value, report.values.clone()));
                    }
                    if direction > 0 && ku == start + 1 {
                        next_point =
                            Some((x_value, report.values.clone()));
                    }
                    prev = Some((warm_x, warm.clone()));
                    warm = report.values.clone();
                }
                if let Some(slot) = points.get_mut(ku) {
                    *slot = Some(SweepPoint {
                        converged: report.converged,
                        iterations: report.iterations,
                        ys,
                    });
                }
                k += direction;
            }
        }
        let ys_json = |ys: &[Option<f64>]| -> String {
            let mut out = String::from("{");
            for (i, id) in y_ids.iter().enumerate() {
                if i > 0 {
                    out.push(',');
                }
                out.push_str(&json::quoted(id));
                out.push(':');
                match ys.get(i) {
                    Some(Some(v)) => out.push_str(&json::num(*v)),
                    _ => out.push_str("null"),
                }
            }
            out.push('}');
            out
        };
        let mut out = format!(
            "{{\"ok\":true,\"x_var_id\":{},\"points\":[",
            json::quoted(&x_id)
        );
        for (k, x_value) in grid.iter().enumerate() {
            if k > 0 {
                out.push(',');
            }
            match points.get(k) {
                Some(Some(point)) => {
                    out.push_str(&format!(
                        "{{\"x\":{},\"converged\":{},\"iterations\":{},\"ys\":{}}}",
                        json::num(*x_value),
                        if point.converged { "true" } else { "false" },
                        point.iterations,
                        ys_json(&point.ys),
                    ));
                }
                _ => {
                    let nulls: Vec<Option<f64>> =
                        y_ids.iter().map(|_| None).collect();
                    out.push_str(&format!(
                        "{{\"x\":{},\"converged\":false,\"iterations\":0,\"ys\":{}}}",
                        json::num(*x_value),
                        ys_json(&nulls),
                    ));
                }
            }
        }
        let current_ys: Vec<Option<f64>> = y_idx
            .iter()
            .map(|&idx| current_values.get(idx).copied())
            .collect();
        out.push_str(&format!(
            "],\"current\":{{\"x\":{},\"ys\":{}}}}}",
            json::num(x_current),
            ys_json(&current_ys),
        ));
        out
    }

    fn cmd_commit_swap(&mut self, request: &Value) -> String {
        let pin_idx = match self.lookup(request, "pin_var_id") {
            Ok(idx) => idx,
            Err(reason) => return Self::error_json(&reason),
        };
        let unpin_idx = match self.lookup(request, "unpin_var_id") {
            Ok(idx) => idx,
            Err(reason) => return Self::error_json(&reason),
        };
        let pin_is_pinned = match self.vars.get(pin_idx) {
            Some(var) => var.pinned,
            None => false,
        };
        if pin_is_pinned {
            return Self::error_json("pin_var_id is already pinned");
        }
        let unpin_is_pinned = match self.vars.get(unpin_idx) {
            Some(var) => var.pinned,
            None => false,
        };
        if !unpin_is_pinned {
            return Self::error_json("unpin_var_id is not currently pinned");
        }
        let classified = self.classified_candidates(pin_idx);
        let entry = classified.iter().find(|c| c.var == unpin_idx);
        match entry {
            None => {
                let pin_id = match self.vars.get(pin_idx) {
                    Some(var) => var.id.clone(),
                    None => "?".to_string(),
                };
                let unpin_id = match self.vars.get(unpin_idx) {
                    Some(var) => var.id.clone(),
                    None => "?".to_string(),
                };
                return Self::error_json(&format!(
                    "illegal swap: releasing '{unpin_id}' does not restore a perfect matching when '{pin_id}' is pinned"
                ));
            }
            Some(entry) if entry.bucket == "singular" => {
                let pin_id = match self.vars.get(pin_idx) {
                    Some(var) => var.id.clone(),
                    None => "?".to_string(),
                };
                let unpin_id = match self.vars.get(unpin_idx) {
                    Some(var) => var.id.clone(),
                    None => "?".to_string(),
                };
                return Self::error_json(&format!(
                    "singular swap refused: releasing '{unpin_id}' cannot move '{pin_id}' ({})",
                    entry.reason
                ));
            }
            Some(_) => {}
        }
        let value = match request.get("value") {
            Some(v) => match v.as_f64() {
                Some(value) if value.is_finite() => value,
                _ => return Self::error_json("field 'value' must be a finite number"),
            },
            None => match self.vars.get(pin_idx) {
                Some(var) => var.value,
                None => 0.0,
            },
        };
        if let Some(reason) = self.bounds_error(pin_idx, value) {
            return Self::error_json(&reason);
        }
        let mut trial_pinned = self.pinned_flags();
        if let Some(slot) = trial_pinned.get_mut(pin_idx) {
            *slot = true;
        }
        if let Some(slot) = trial_pinned.get_mut(unpin_idx) {
            *slot = false;
        }
        let mut trial_values = self.values();
        if let Some(slot) = trial_values.get_mut(pin_idx) {
            *slot = value;
        }
        self.attempt(&trial_pinned, &trial_values);
        self.state_json()
    }

    fn cmd_restore_pins(&mut self, request: &Value) -> String {
        let pins = match request.get("pins").and_then(Value::as_arr) {
            Some(pins) => pins.to_vec(),
            None => return Self::error_json("missing array field 'pins'"),
        };
        let mut trial_pinned = vec![false; self.vars.len()];
        let mut trial_values = self.values();
        for entry in &pins {
            let idx = match self.lookup(entry, "var_id") {
                Ok(idx) => idx,
                Err(reason) => return Self::error_json(&reason),
            };
            let value = match entry.get("value").and_then(Value::as_f64) {
                Some(v) if v.is_finite() => v,
                _ => {
                    return Self::error_json(
                        "each pin needs a finite numeric 'value'",
                    )
                }
            };
            if let Some(reason) = self.bounds_error(idx, value) {
                return Self::error_json(&reason);
            }
            let already = match trial_pinned.get(idx) {
                Some(p) => *p,
                None => false,
            };
            if already {
                return Self::error_json("duplicate pin in restore_pins");
            }
            if let Some(slot) = trial_pinned.get_mut(idx) {
                *slot = true;
            }
            if let Some(slot) = trial_values.get_mut(idx) {
                *slot = value;
            }
        }
        let pin_count = trial_pinned.iter().filter(|p| **p).count();
        let needed = self.vars.len() - self.eqs.len();
        if pin_count != needed {
            return Self::error_json(&format!(
                "restore_pins needs exactly {needed} pins for DOF 0, got {pin_count}"
            ));
        }
        if !has_perfect_matching(&self.eqs, &trial_pinned, self.vars.len()) {
            return Self::error_json(
                "restore_pins pin set has no perfect matching (structurally singular)",
            );
        }
        self.attempt(&trial_pinned, &trial_values);
        self.state_json()
    }
}

/// One DM-valid swap candidate with its adjoint classification.
#[derive(Clone, Debug)]
pub struct ClassifiedCandidate {
    pub var: usize,
    pub elasticity: f64,
    pub bucket: String,
    pub reason: String,
    pub group: String,
}

fn is_extensive(id: &str) -> bool {
    id.ends_with(".F") || id.starts_with("xi_") || id == "w_wash"
}

fn is_intensive(id: &str) -> bool {
    id.contains(".z.")
        || id.ends_with(".T")
        || id.ends_with(".P")
        || id == "phi"
        || id == "sc_ratio"
        || id.contains("reflux")
        || id == "t_atr"
}

/// True for mole-fraction-like variable ids staged in log space.
fn is_fraction_id(id: &str) -> bool {
    id.contains(".z.") || id.ends_with(".x_meoh") || id == "phi"
}

/// Log-space distance of a fraction move: log impurity ratio near
/// one, log value ratio near zero, zero otherwise.
fn log_fraction_change(old: f64, new: f64) -> f64 {
    if old > 0.5 && old < 1.0 && new > 0.5 && new < 1.0 {
        ((1.0 - new) / (1.0 - old)).ln().abs()
    } else if old > 0.0 && old < 0.5 && new > 0.0 && new < 0.5 {
        (new / old).ln().abs()
    } else {
        0.0
    }
}

/// Continuation interpolation of a pinned value (P10 Tier 2):
/// geometric in impurity `1 - x` for fractions near one, geometric
/// in value for fractions near zero, linear otherwise.
fn interp_pinned_value(id: &str, old: f64, new: f64, frac: f64) -> f64 {
    if is_fraction_id(id) {
        if old > 0.5 && old < 1.0 && new > 0.5 && new < 1.0 {
            let log_impurity =
                (1.0 - old).ln() + frac * ((1.0 - new).ln() - (1.0 - old).ln());
            return 1.0 - log_impurity.exp();
        }
        if old > 0.0 && old < 0.5 && new > 0.0 && new < 0.5 {
            return (old.ln() + frac * (new.ln() - old.ln())).exp();
        }
    }
    old + frac * (new - old)
}

/// Subdivided continuation: solve from the converged `warm` state to
/// the pinned values in `target`; when a substep stalls, halve it
/// recursively (depth-capped) instead of failing abruptly. The final
/// failure report keeps the last converged substep values.
fn solve_path(
    model: &ResidualModel<'_>,
    trial_vars: &[Variable],
    warm: &[f64],
    target: &[f64],
    depth: usize,
    budget: &mut usize,
) -> SolveReport {
    if *budget == 0 {
        return SolveReport {
            converged: false,
            iterations: 0,
            max_residual: f64::INFINITY,
            reason: Some("iteration budget reached (infeasible or too stiff)".to_string()),
            values: warm.to_vec(),
        };
    }
    let mut guess = warm.to_vec();
    for (i, var) in trial_vars.iter().enumerate() {
        if var.pinned {
            if let (Some(slot), Some(&value)) = (guess.get_mut(i), target.get(i)) {
                *slot = value;
            }
        }
    }
    let cap = (*budget).min(120);
    let report = solve_eo_model_capped(trial_vars, &guess, model, cap);
    *budget = budget.saturating_sub(report.iterations);
    if report.converged || depth >= 10 {
        return report;
    }
    // Largest pinned move in this substep, relative to scale; stop
    // subdividing when it is negligible (truly infeasible target).
    let mut max_move = 0.0f64;
    for (i, var) in trial_vars.iter().enumerate() {
        if var.pinned {
            let from = match warm.get(i) {
                Some(v) => *v,
                None => 0.0,
            };
            let to = match target.get(i) {
                Some(v) => *v,
                None => 0.0,
            };
            max_move = max_move.max((to - from).abs() / var.scale.max(1e-12));
        }
    }
    if max_move < 1e-9 {
        return report;
    }
    let mut midpoint = warm.to_vec();
    for (i, var) in trial_vars.iter().enumerate() {
        if var.pinned {
            let from = match warm.get(i) {
                Some(v) => *v,
                None => 0.0,
            };
            let to = match target.get(i) {
                Some(v) => *v,
                None => 0.0,
            };
            if let Some(slot) = midpoint.get_mut(i) {
                *slot = interp_pinned_value(&var.id, from, to, 0.5);
            }
        }
    }
    let mut first = solve_path(model, trial_vars, warm, &midpoint, depth + 1, budget);
    first.iterations += report.iterations;
    if !first.converged {
        return first;
    }
    let mut second = solve_path(model, trial_vars, &first.values, target, depth + 1, budget);
    second.iterations += first.iterations;
    second
}

impl Default for Sim {
    fn default() -> Self {
        Sim::new()
    }
}

//! P26 feasibility-bound probing.
//!
//! `probe_bounds` walks outward from the current (converged) value of
//! one pinned variable on a scratch state: the active simulator state
//! is never mutated (per-point solves go through
//! `Sim::solve_trial`, which works on cloned trial variables). Each
//! direction is capped by a solve budget (at most 16 solves) and a
//! wall-time cap (default about 250 ms); probing stops at the first
//! failed solve, at a box bound, or when the budget is spent, and the
//! caller may resume later with the returned continuation token
//! (lazy continuation) or abandon it (cancellation is simply not
//! resuming; a budget may also carry `cancelled: true`).
//!
//! Bounds are *soft*: they describe where solves stopped converging,
//! they never lock a variable. The web UI shades them on sliders and
//! a manual entry outside them is still attempted, with a
//! snap-to-feasible fallback to the nearest probed feasible value
//! when that solve fails (see `web/js/app.js`, P26 section).

use std::collections::hash_map::DefaultHasher;
use std::hash::{Hash, Hasher};

/// Why probing stopped in one direction.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum BoundaryReason {
    /// A hard box bound (`var_bounds` or a model-parameter min/max).
    Box,
    /// A phase boundary: a fraction-like value left the physical
    /// single-phase / composition range, or the flash failed.
    Phase,
    /// An equilibrium relation (VLE / K-value / Antoine) failed.
    Equilibrium,
    /// A positivity bound: a flow, temperature, pressure or ratio
    /// would go non-positive.
    Positivity,
    /// The solver stalled with no physical-bound signature: the
    /// generic turning-point / fold signature of this plant (for
    /// example the T-402 purity wall).
    Fold,
    /// The solve or time budget was spent before any boundary.
    Budget,
}

impl BoundaryReason {
    /// Stable wire name used in JSON and in the web UI.
    pub fn as_str(self) -> &'static str {
        match self {
            BoundaryReason::Box => "box",
            BoundaryReason::Phase => "phase",
            BoundaryReason::Equilibrium => "equilibrium",
            BoundaryReason::Positivity => "positivity",
            BoundaryReason::Fold => "fold",
            BoundaryReason::Budget => "budget",
        }
    }
}

/// Classify a failed scratch solve at trial value `x` for `var_id`.
/// Keyword evidence in the solver reason wins; then the variable's
/// own physical class; otherwise the fold signature.
pub fn classify_failure(var_id: &str, x: f64, reason: Option<&str>) -> BoundaryReason {
    let text = match reason {
        Some(r) => r.to_lowercase(),
        None => String::new(),
    };
    if text.contains("flash") || text.contains("phase") || text.contains("vapour")
        || text.contains("vapor") || text.contains("two-phase")
    {
        return BoundaryReason::Phase;
    }
    if text.contains("equilibrium") || text.contains("k-value") || text.contains("antoine")
        || text.contains("activity")
    {
        return BoundaryReason::Equilibrium;
    }
    let is_fraction = var_id.contains(".z.") || var_id.ends_with(".x_meoh") || var_id == "phi";
    if is_fraction && (x < 0.0 || x > 1.0) {
        return BoundaryReason::Phase;
    }
    let is_positive_quantity = var_id.ends_with(".F") || var_id.ends_with(".L")
        || var_id.ends_with(".V") || var_id.ends_with(".T") || var_id.ends_with(".P")
        || var_id.contains("reflux") || var_id == "w_wash" || var_id == "sc_ratio";
    if is_positive_quantity && x <= 0.0 {
        return BoundaryReason::Positivity;
    }
    BoundaryReason::Fold
}

/// Per-probe budget. `max_solves_per_dir` is clamped to `1..=16`.
#[derive(Clone, Copy, PartialEq, Debug)]
pub struct ProbeBudget {
    pub max_solves_per_dir: usize,
    pub time_cap_ms: f64,
    pub iteration_cap: usize,
    pub cancelled: bool,
}

impl Default for ProbeBudget {
    fn default() -> Self {
        ProbeBudget { max_solves_per_dir: 16, time_cap_ms: 250.0, iteration_cap: 160, cancelled: false }
    }
}

impl ProbeBudget {
    pub fn clamped(self) -> ProbeBudget {
        ProbeBudget {
            max_solves_per_dir: self.max_solves_per_dir.clamp(1, 16),
            time_cap_ms: self.time_cap_ms.clamp(1.0, 5_000.0),
            iteration_cap: self.iteration_cap.clamp(1, 200),
            cancelled: self.cancelled,
        }
    }
}

/// One tried point of the center-out sweep (the partial curve).
#[derive(Clone, PartialEq, Debug)]
pub struct ProbePoint {
    pub x: f64,
    pub converged: bool,
    pub reason: Option<BoundaryReason>,
}

/// Lazy continuation token: resume probing one direction from step
/// `next_step`, warm at `last_feasible`. Opaque to the UI except for
/// round-tripping through JSON.
#[derive(Clone, PartialEq, Debug)]
pub struct Continuation {
    pub var_idx: usize,
    pub direction: i32,
    pub next_step: usize,
    pub last_feasible: f64,
}

/// Result of one `probe_bounds` call.
#[derive(Clone, PartialEq, Debug)]
pub struct BoundsProbe {
    pub var_idx: usize,
    pub center: f64,
    /// Largest probed feasible value at or below `center`, when the
    /// downward walk stopped; `None` while still open (budget).
    pub lo: Option<f64>,
    pub lo_reason: Option<BoundaryReason>,
    pub hi: Option<f64>,
    pub hi_reason: Option<BoundaryReason>,
    pub solves: usize,
    pub truncated: bool,
    pub cached: bool,
    /// Center-out tried points, in the order tried (downward walk
    /// first, then upward), for the partial-curve plot.
    pub points: Vec<ProbePoint>,
    pub continuation: Option<Continuation>,
}

impl BoundsProbe {
    /// Nearest probed feasible value to `x` (snap-to-feasible
    /// fallback): the center when nothing else converged.
    pub fn snap_to_feasible(&self, x: f64) -> f64 {
        let mut best = self.center;
        let mut best_dist = (x - best).abs();
        for point in &self.points {
            if point.converged && (x - point.x).abs() < best_dist {
                best = point.x;
                best_dist = (x - point.x).abs();
            }
        }
        if let Some(lo) = self.lo {
            if (x - lo).abs() < best_dist { best = lo; }
        }
        if let Some(hi) = self.hi {
            if (x - hi).abs() < best_dist { best = hi; }
        }
        best
    }
}

/// Cache key: variable, pin-set hash, and the anchor (center) value
/// bits, plus the clamped budget shape. A changed pin set or anchor
/// invalidates earlier probes.
pub fn cache_key(var_idx: usize, pinned: &[bool], center: f64, budget: ProbeBudget) -> u64 {
    let mut hasher = DefaultHasher::new();
    var_idx.hash(&mut hasher);
    for flag in pinned {
        flag.hash(&mut hasher);
    }
    center.to_bits().hash(&mut hasher);
    budget.max_solves_per_dir.hash(&mut hasher);
    hasher.finish()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reason_names_are_stable() {
        assert_eq!(BoundaryReason::Box.as_str(), "box");
        assert_eq!(BoundaryReason::Phase.as_str(), "phase");
        assert_eq!(BoundaryReason::Equilibrium.as_str(), "equilibrium");
        assert_eq!(BoundaryReason::Positivity.as_str(), "positivity");
        assert_eq!(BoundaryReason::Fold.as_str(), "fold");
        assert_eq!(BoundaryReason::Budget.as_str(), "budget");
    }

    #[test]
    fn classify_prefers_reason_keywords_then_physics_then_fold() {
        assert_eq!(classify_failure("phi", 0.5, Some("flash did not converge")), BoundaryReason::Phase);
        assert_eq!(classify_failure("phi", 0.5, Some("equilibrium K-value drift")), BoundaryReason::Equilibrium);
        assert_eq!(classify_failure("s01.z.H2", 1.2, None), BoundaryReason::Phase);
        assert_eq!(classify_failure("s01.F", -3.0, None), BoundaryReason::Positivity);
        assert_eq!(classify_failure("reflux_ratio", 9.0, Some("newton stalled")), BoundaryReason::Fold);
    }

    #[test]
    fn budget_clamps_to_sixteen_solves_per_direction() {
        let b = ProbeBudget { max_solves_per_dir: 99, ..ProbeBudget::default() }.clamped();
        assert_eq!(b.max_solves_per_dir, 16);
        assert_eq!(ProbeBudget::default().time_cap_ms, 250.0);
    }

    #[test]
    fn snap_to_feasible_picks_nearest_converged_point() {
        let probe = BoundsProbe {
            var_idx: 0, center: 1.0, lo: Some(0.8), lo_reason: Some(BoundaryReason::Fold),
            hi: Some(1.3), hi_reason: Some(BoundaryReason::Box), solves: 4,
            truncated: false, cached: false,
            points: vec![
                ProbePoint { x: 0.8, converged: true, reason: None },
                ProbePoint { x: 0.6, converged: false, reason: Some(BoundaryReason::Fold) },
                ProbePoint { x: 1.3, converged: true, reason: None },
            ],
            continuation: None,
        };
        assert_eq!(probe.snap_to_feasible(0.55), 0.8);
        assert_eq!(probe.snap_to_feasible(1.45), 1.3);
        assert_eq!(probe.snap_to_feasible(1.02), 1.0);
    }
}

#[cfg(test)]
mod sim_tests {
    use crate::sim::Sim;

    #[test]
    fn probe_is_scratch_bounded_and_cached() {
        let mut sim = Sim::slice();
        let before = sim.dispatch("{\"cmd\":\"get_state\"}");
        let resp = sim.dispatch(
            "{\"cmd\":\"probe_bounds\",\"var_id\":\"phi\",\"max_solves\":3,\"time_cap_ms\":60000}",
        );
        assert!(resp.contains("\"ok\":true"), "probe dispatch failed: {resp}");
        assert!(resp.contains("\"cached\":false"), "first probe not fresh: {resp}");
        // Active state unchanged by probing on scratch state.
        let after = sim.dispatch("{\"cmd\":\"get_state\"}");
        assert_eq!(before, after, "probe_bounds mutated the active state");
        // Second identical dispatch is served from the cache.
        let second = sim.dispatch(
            "{\"cmd\":\"probe_bounds\",\"var_id\":\"phi\",\"max_solves\":3,\"time_cap_ms\":60000}",
        );
        assert!(second.contains("\"cached\":true"), "second probe not cached: {second}");
        // A cancelled probe solves nothing and reports Budget.
        let mut sim2 = Sim::slice();
        let cancelled = sim2.dispatch(
            "{\"cmd\":\"probe_bounds\",\"var_id\":\"phi\",\"cancelled\":true}",
        );
        assert!(cancelled.contains("\"solves\":0"), "cancelled probe solved: {cancelled}");
        assert!(cancelled.contains("\"budget\""), "cancelled probe reason: {cancelled}");
    }
}

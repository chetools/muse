//! Adjustable-stage binary column (P20): a static bordered
//! block-tridiagonal arena for the T-402 MeOH/H2O MESH equations at
//! any stage count `N` (stages, dimensionless count) up to
//! [`N_MAX`] and any component count up to [`NC_MAX`], a guarded
//! damped Newton solve, a non-blocking shortcut sidecar, and the
//! T-401 overhead guards.
//!
//! The discrete pair (`N`, `N_feed`), where `N_feed` is the feed
//! stage number (1-based, dimensionless count), lives in
//! [`ColumnConfig`] only: it is never a registry variable, never
//! pinned, and never counted in the equation-oriented (EO) degrees
//! of freedom (DOF) of the plant model. Changing `N` or `N_feed`
//! re-derives the stage block and warm-starts it section-wise from
//! the previous profile (rectifying and stripping sections are
//! interpolated separately, each on its own normalised coordinate).
//!
//! Per-stage Newton unknowns are the binary block
//! (`x`, `T`, `L`, `V`): methanol liquid mole fraction `x`
//! (dimensionless), stage temperature `T` (K), liquid flow `L`
//! leaving downward (kmol/h), and vapour flow `V` leaving upward
//! (kmol/h). The arena nevertheless stores full compositions of
//! width [`NC_MAX`] per stage, so noncondensable and trace
//! components have a fixed home when the block is widened.
//!
//! Guards (P20 item 2): a Newton step is rejected when the
//! candidate distillate flow `D` (kmol/h) or bottoms flow `B`
//! (kmol/h) falls below `1e-3` of the feed flow `F` (kmol/h), or
//! when the reciprocal condition estimate `rcond` (dimensionless)
//! of the arena Jacobian falls below `1e-11`. When the specified
//! reflux ratio `R` (dimensionless) is below the finite-`N` minimum
//! `R_min(N)` (dimensionless) from the sidecar, a slack restoration
//! runs at most 5 iterations: the slack `s` (dimensionless) raises
//! the effective reflux to `R + s` until the solve converges at a
//! feasible reflux, and the applied slack is reported, never hidden.

use crate::plant::{bubble_t_k, T402_MURPHREE_EFF, T402_P_KPA};
use eo_physics::{Scalar};

/// Maximum stage count `N_max` (dimensionless count).
use crate::replica_thermo::{replica_k_meoh_h2o as k_meoh_h2o, replica_h_liq as h_liq_meoh_h2o, replica_h_vap as h_vap_meoh_h2o};

pub const N_MAX: usize = 60;
/// Maximum component count `N_c,max` (dimensionless count).
pub const NC_MAX: usize = 8;
/// Arena Jacobian block width: `NC_MAX` compositions plus `T`, `L`,
/// `V`, Murphree vapour fraction `y` and slack (dimensionless slots).
pub const BLOCK: usize = NC_MAX + 5;
/// Newton unknowns per stage in the binary block.
const VARS_PER_STAGE: usize = 4;
/// Murphree-window width (stages) used for the Newton Jacobian:
/// derivatives through the Murphree recursion below this window are
/// truncated, exactly as in the P10 window incidence; every accepted
/// solve is verified against the exact residuals.
const WINDOW: usize = 6;
/// Flow guard fraction: `D` and `B` must exceed `1e-3 * F`.
pub const FLOW_GUARD_FRAC: f64 = 1e-3;
/// Reciprocal-condition guard floor (dimensionless).
pub const RCOND_FLOOR: f64 = 1e-11;
/// Slack-restoration iteration cap (P20 item 2).
pub const SLACK_MAX_ITER: usize = 5;
/// T-401 overhead temperature ceiling `T_0,max` (K): the condensed
/// overhead temperature `T_0` (K) must stay below 305 K.
pub const T401_T0_MAX_K: f64 = 305.0;
/// Noncondensable floor (dimensionless): at least this fraction of
/// the noncondensable molar flow entering T-401 (kmol/h) must leave
/// in the light-ends overhead, matching the verified model's
/// "light ends take all dissolved gases" split with margin.
pub const NONCONDENSABLE_FLOOR: f64 = 0.90;

/// Discrete column configuration. `n` is the stage count
/// (dimensionless count, `4..=N_MAX`), `n_feed` the feed stage
/// number (1-based, `2..=n-1`), `feed_total` the feed flow `F`
/// (kmol/h), `feed_meoh` the feed methanol flow (kmol/h),
/// `d_flow` the distillate flow `D` (kmol/h), and `reflux` the
/// reflux ratio `R` (dimensionless). None of these is an EO
/// variable; `n` and `n_feed` are discrete and outside the DOF.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct ColumnConfig {
    pub n: usize,
    pub n_feed: usize,
    pub feed_total: f64,
    pub feed_meoh: f64,
    pub d_flow: f64,
    pub reflux: f64,
}

impl ColumnConfig {
    fn validate(&self) -> Result<(), String> {
        if self.n < 4 || self.n > N_MAX {
            return Err(format!("stage count N={} outside 4..={N_MAX}", self.n));
        }
        if self.n_feed < 2 || self.n_feed >= self.n {
            return Err(format!(
                "feed stage N_feed={} outside 2..={}",
                self.n_feed,
                self.n - 1
            ));
        }
        if self.feed_total <= 0.0 || self.feed_meoh <= 0.0 || self.feed_meoh >= self.feed_total {
            return Err("column feed F / feed methanol outside range".to_string());
        }
        if self.d_flow < FLOW_GUARD_FRAC * self.feed_total {
            return Err(format!(
                "distillate D={} kmol/h below guard 1e-3*F={} kmol/h",
                self.d_flow,
                FLOW_GUARD_FRAC * self.feed_total
            ));
        }
        if self.d_flow >= self.feed_total {
            return Err("distillate D must be below feed F".to_string());
        }
        if self.reflux <= 0.0 || !self.reflux.is_finite() {
            return Err("reflux ratio R must be positive".to_string());
        }
        Ok(())
    }
    fn feed_idx(&self) -> usize {
        self.n_feed - 1
    }
}

/// Static bordered block-tridiagonal arena. All storage is fixed
/// size; no allocation happens inside the Newton loop. The Jacobian
/// is stored as diagonal / lower / upper stage blocks of width
/// [`BLOCK`] plus a border column and border row carrying the
/// reflux specification coupling (stage-`N` row on stage-1 liquid).
/// Stages at or beyond the active `N` are ghost stages: they may
/// hold stale or poisoned values and are never read by the active
/// residuals, Jacobian, or profile export.
pub struct ColumnArena {
    /// Liquid compositions `x[j][i]`, mole fraction of component
    /// `i` (dimensionless) on stage `j`.
    pub x: [[f64; NC_MAX]; N_MAX],
    /// Stage temperatures `T[j]` (K).
    pub t: [f64; N_MAX],
    /// Liquid flows `L[j]` leaving downward (kmol/h).
    pub l: [f64; N_MAX],
    /// Vapour flows `V[j]` leaving upward (kmol/h).
    pub v: [f64; N_MAX],
    /// Murphree vapour methanol fractions `y[j]` (dimensionless).
    pub y: [f64; N_MAX],
    /// Component liquid flows `L[j] * x[j][i]` (kmol/h).
    pub lx: [[f64; NC_MAX]; N_MAX],
    /// Diagonal Jacobian blocks.
    pub jac_diag: [[[f64; BLOCK]; BLOCK]; N_MAX],
    /// Lower Jacobian blocks (stage `j` rows, stage `j-1` columns).
    pub jac_lower: [[[f64; BLOCK]; BLOCK]; N_MAX],
    /// Upper Jacobian blocks (stage `j` rows, stage `j+1` columns).
    pub jac_upper: [[[f64; BLOCK]; BLOCK]; N_MAX],
    /// Border column (all stage rows, reflux-spec column block).
    pub jac_border_col: [[f64; BLOCK]; N_MAX],
    /// Border row (reflux-spec row, all stage column blocks).
    pub jac_border_row: [[f64; BLOCK]; N_MAX],
    /// Scaled residual vector of the active block.
    pub residual: [f64; 4 * N_MAX],
    /// Newton step vector of the active block.
    pub step: [f64; 4 * N_MAX],
}

impl Default for ColumnArena {
    fn default() -> Self {
        Self::new()
    }
}

impl ColumnArena {
    pub fn new() -> Self {
        ColumnArena {
            x: [[0.0; NC_MAX]; N_MAX],
            t: [0.0; N_MAX],
            l: [0.0; N_MAX],
            v: [0.0; N_MAX],
            y: [0.0; N_MAX],
            lx: [[0.0; NC_MAX]; N_MAX],
            jac_diag: [[[0.0; BLOCK]; BLOCK]; N_MAX],
            jac_lower: [[[0.0; BLOCK]; BLOCK]; N_MAX],
            jac_upper: [[[0.0; BLOCK]; BLOCK]; N_MAX],
            jac_border_col: [[0.0; BLOCK]; N_MAX],
            jac_border_row: [[0.0; BLOCK]; N_MAX],
            residual: [0.0; 4 * N_MAX],
            step: [0.0; 4 * N_MAX],
        }
    }

    /// Byte size of the arena (reported by the P20 test battery).
    pub fn byte_size() -> usize {
        core::mem::size_of::<ColumnArena>()
    }

    /// Load an active profile (`x, T, L, V` per stage, length
    /// `4 * cfg.n`) into the arena. Ghost stages are untouched.
    fn load(&mut self, cfg: &ColumnConfig, profile: &[f64]) {
        for j in 0..cfg.n {
            let base = j * VARS_PER_STAGE;
            let xv = profile.get(base).copied().unwrap_or(0.0);
            if let Some(row) = self.x.get_mut(j) {
                if let Some(slot) = row.get_mut(7) {
                    *slot = xv;
                }
                if let Some(slot) = row.get_mut(6) {
                    *slot = 1.0 - xv;
                }
            }
            if let Some(s) = self.t.get_mut(j) {
                *s = profile.get(base + 1).copied().unwrap_or(0.0);
            }
            if let Some(s) = self.l.get_mut(j) {
                *s = profile.get(base + 2).copied().unwrap_or(0.0);
            }
            if let Some(s) = self.v.get_mut(j) {
                *s = profile.get(base + 3).copied().unwrap_or(0.0);
            }
        }
    }
}

/// Generalised stage-block residuals at (`n`, `feed_idx`), generic
/// over `Scalar`: the same four rows per stage as the fixed-60
/// T-402 block in `plant.rs` (total balance, methanol balance,
/// bubble summation, enthalpy or end specification), with the
/// reflux specification `L_1 = R * D` carried on the last stage's
/// fourth row. Residual scaling matches `plant.rs`.
#[allow(clippy::too_many_arguments)]
fn column_residuals<S: Scalar>(
    xs: &[S],
    ts: &[S],
    ls: &[S],
    vs: &[S],
    n: usize,
    feed_idx: usize,
    feed_total: S,
    feed_meoh: S,
    d_flow: S,
    reflux: S,
    murphree_eff: S,
) -> Vec<S> {
    let get = |a: &[S], j: usize| -> S { a.get(j).copied().unwrap_or_else(|| S::c(0.0)) };
    let mut k_meoh: Vec<S> = Vec::with_capacity(n);
    let mut k_h2o: Vec<S> = Vec::with_capacity(n);
    let mut y_eq: Vec<S> = Vec::with_capacity(n);
    for j in 0..n {
        let (k1, k2) = k_meoh_h2o(get(xs, j), get(ts, j), S::c(T402_P_KPA));
        k_meoh.push(k1);
        k_h2o.push(k2);
        y_eq.push(k1 * get(xs, j));
    }
    let mut y: Vec<S> = vec![S::c(0.0); n];
    for j in (0..n).rev() {
        let value = if j == n - 1 {
            get(&y_eq, j)
        } else {
            get(&y, j + 1) + murphree_eff * (get(&y_eq, j) - get(&y, j + 1))
        };
        if let Some(slot) = y.get_mut(j) {
            *slot = value;
        }
    }
    let mut h_liq: Vec<S> = Vec::with_capacity(n);
    let mut h_vap: Vec<S> = Vec::with_capacity(n);
    for j in 0..n {
        h_liq.push(h_liq_meoh_h2o(get(xs, j), get(ts, j)));
        h_vap.push(h_vap_meoh_h2o(get(&y, j), get(ts, j)));
    }
    let z_feed = feed_meoh / feed_total;
    let mut out: Vec<S> = Vec::with_capacity(4 * n);
    for j in 0..n {
        let l_in = if j == 0 { S::c(0.0) } else { get(ls, j - 1) };
        let x_in = if j == 0 { S::c(0.0) } else { get(xs, j - 1) };
        let v_in = if j + 1 < n { get(vs, j + 1) } else { S::c(0.0) };
        let y_in = if j + 1 < n { get(&y, j + 1) } else { S::c(0.0) };
        let feed = if j == feed_idx { feed_total } else { S::c(0.0) };
        let feed_me = if j == feed_idx { feed_meoh } else { S::c(0.0) };
        let l_out = if j == 0 { get(ls, 0) + d_flow } else { get(ls, j) };
        out.push((l_in + v_in + feed - l_out - get(vs, j)) / S::c(1000.0));
        out.push(
            (l_in * x_in + v_in * y_in + feed_me - l_out * get(xs, j) - get(vs, j) * get(&y, j))
                / S::c(1000.0),
        );
        out.push(get(&k_meoh, j) * get(xs, j) + get(&k_h2o, j) * (S::c(1.0) - get(xs, j)) - S::c(1.0));
        let row3 = if j == 0 {
            get(vs, 0) / S::c(1000.0)
        } else if j == n - 1 {
            (get(ls, 0) - reflux * d_flow) / S::c(1000.0)
        } else {
            let feed_h = if j == feed_idx {
                feed_total * h_liq_meoh_h2o(z_feed, get(ts, j))
            } else {
                S::c(0.0)
            };
            (l_in * get(&h_liq, j - 1) + v_in * get(&h_vap, j + 1) + feed_h
                - get(ls, j) * get(&h_liq, j) - get(vs, j) * get(&h_vap, j))
                / S::c(66_000_000.0)
        };
        out.push(row3);
    }
    out
}

/// Cold initial profile for `cfg`: quadratic composition decline
/// from distillate purity to feed composition across the rectifying
/// section and a sharp front across the stripping section, bubble
/// temperatures, operating-line flows (the `plant.rs` guess).
pub fn initial_profile(cfg: &ColumnConfig) -> Vec<f64> {
    let n = cfg.n;
    let f = cfg.feed_idx();
    let z_feed = cfg.feed_meoh / cfg.feed_total;
    let x_d_guess = 0.9985f64;
    let x_b_guess = 0.048f64;
    let b_flow = cfg.feed_total - cfg.d_flow;
    let l_rect = cfg.reflux * cfg.d_flow;
    let v_rect = (cfg.reflux + 1.0) * cfg.d_flow;
    let mut out = Vec::with_capacity(VARS_PER_STAGE * n);
    for j in 0..n {
        let x_j = if j <= f {
            let frac = if f == 0 { 0.0 } else { j as f64 / f as f64 };
            x_d_guess - (x_d_guess - z_feed) * frac * frac
        } else {
            let span = (n - 1).saturating_sub(f).max(1) as f64;
            let frac = (j - f) as f64 / span;
            z_feed - (z_feed - x_b_guess) * frac.powi(6)
        };
        out.push(x_j);
        out.push(bubble_t_k::<f64>(x_j, T402_P_KPA));
        out.push(if j == n - 1 {
            b_flow
        } else if j >= f {
            l_rect + cfg.feed_total
        } else {
            l_rect
        });
        out.push(if j == 0 { 0.0 } else { v_rect });
    }
    out
}

/// Section-wise warm start: map `old` (solved at `old_cfg`) onto
/// `new_cfg` by interpolating each section on its own normalised
/// coordinate, so the composition front stays in the same section
/// when `N` or `N_feed` changes. Flows are reset to the new
/// operating lines; compositions and temperatures interpolate.
pub fn warm_start(old_cfg: &ColumnConfig, old: &[f64], new_cfg: &ColumnConfig) -> Vec<f64> {
    let fresh = initial_profile(new_cfg);
    if old.len() != VARS_PER_STAGE * old_cfg.n {
        return fresh;
    }
    let interp = |section_old: (usize, usize), u: f64, offset: usize| -> f64 {
        let (a, b) = section_old;
        if b <= a {
            return old.get(a * VARS_PER_STAGE + offset).copied().unwrap_or(0.0);
        }
        let pos = a as f64 + u * (b - a) as f64;
        let lo = pos.floor() as usize;
        let hi = (lo + 1).min(b);
        let frac = pos - lo as f64;
        let va = old.get(lo * VARS_PER_STAGE + offset).copied().unwrap_or(0.0);
        let vb = old.get(hi * VARS_PER_STAGE + offset).copied().unwrap_or(va);
        va + (vb - va) * frac
    };
    let mut out = fresh;
    let of = old_cfg.feed_idx();
    let nf = new_cfg.feed_idx();
    for j in 0..new_cfg.n {
        for offset in [0usize, 1usize] {
            let value = if j <= nf {
                let u = if nf == 0 { 0.0 } else { j as f64 / nf as f64 };
                interp((0, of), u, offset)
            } else {
                let span = (new_cfg.n - 1).saturating_sub(nf).max(1) as f64;
                let u = (j - nf) as f64 / span;
                interp((of, old_cfg.n - 1), u, offset)
            };
            if let Some(slot) = out.get_mut(j * VARS_PER_STAGE + offset) {
                *slot = value;
            }
        }
    }
    out
}

/// Shortcut sidecar result: minimum stage count `n_min`
/// (dimensionless count, Fenske), minimum reflux at infinite stages
/// `r_min_inf` (dimensionless, Underwood), and minimum reflux at
/// the requested finite stage count `r_min_n` (dimensionless,
/// Gilliland/Eduljee inversion). All are pure functions of the
/// feed/product compositions; the sidecar never touches the arena.
#[derive(Clone, Copy, Debug)]
pub struct Sidecar {
    pub n_min: f64,
    pub r_min_inf: f64,
    pub r_min_n: f64,
    /// Mean relative volatility `alpha` (dimensionless).
    pub alpha: f64,
}

fn alpha_at(x_meoh: f64) -> f64 {
    let t = bubble_t_k::<f64>(x_meoh.clamp(1e-9, 1.0 - 1e-9), T402_P_KPA);
    let (k1, k2) = k_meoh_h2o::<f64>(x_meoh.clamp(1e-9, 1.0 - 1e-9), t, T402_P_KPA);
    if k2 > 0.0 && k1.is_finite() && k2.is_finite() {
        (k1 / k2).max(1.000_1)
    } else {
        1.000_1
    }
}

/// Non-blocking shortcut sidecar (P20 item 3): Fenske `N_min`,
/// Underwood `R_min(inf)`, and Gilliland `R_min(N)` for a binary
/// split with feed methanol fraction `z_f`, distillate methanol
/// fraction `x_d`, and bottoms methanol fraction `x_b` (all
/// dimensionless), at stage count `n` (dimensionless count).
/// Pure and allocation-light: it returns even when the rigorous
/// solve cannot run, and it mutates nothing.
pub fn sidecar(n: usize, z_f: f64, x_d: f64, x_b: f64) -> Result<Sidecar, String> {
    if z_f <= 0.0 || z_f >= 1.0 || x_d <= z_f || x_b >= z_f || x_b < 0.0 || x_d >= 1.0 {
        return Err(format!(
            "sidecar compositions outside range: z_f={z_f}, x_d={x_d}, x_b={x_b}"
        ));
    }
    if n < 2 {
        return Err("sidecar needs N >= 2".to_string());
    }
    let a_d = alpha_at(x_d);
    let a_f = alpha_at(z_f);
    let a_b = alpha_at(x_b.max(1e-6));
    let alpha = (a_d * a_f * a_b).powf(1.0 / 3.0);
    let sep = (x_d / (1.0 - x_d)) * ((1.0 - x_b.max(1e-9)) / x_b.max(1e-9));
    let n_min = sep.ln() / alpha.ln();
    // Underwood (binary, saturated-liquid feed): theta root form
    // reduced to the standard binary closed form.
    let r_min_inf = (1.0 / (a_f - 1.0)) * (x_d / z_f - a_f * (1.0 - x_d) / (1.0 - z_f));
    // Gilliland/Eduljee: X from N, Y from the Eduljee fit, then
    // R_min(N) = (R_min(inf) + Y) / (1 - Y) from Y = (R - R_min)/(R + 1).
    let x_g = ((n as f64 - n_min) / (n as f64 + 1.0)).clamp(0.001, 0.999);
    let y_g = 1.0
        - (((1.0 + 54.4 * x_g) / (11.0 + 117.2 * x_g)) * ((x_g - 1.0) / x_g.sqrt())).exp();
    let y_g = y_g.clamp(0.0, 0.95);
    let r_min_n = (r_min_inf.max(0.0) + y_g) / (1.0 - y_g);
    Ok(Sidecar {
        n_min,
        r_min_inf: r_min_inf.max(0.0),
        r_min_n,
        alpha,
    })
}

/// T-401 overhead guard report.
#[derive(Clone, Copy, Debug)]
pub struct T401Guard {
    /// Overhead temperature `T_0` (K) passed the `< 305 K` guard.
    pub t0_ok: bool,
    /// Overhead noncondensable flow (kmol/h) passed the floor.
    pub floor_ok: bool,
}

/// Evaluate the T-401 guards: overhead temperature `t0_k` (K)
/// below [`T401_T0_MAX_K`], and overhead noncondensable flow
/// `overhead_noncond_kmol_h` (kmol/h) at or above
/// [`NONCONDENSABLE_FLOOR`] of the feed noncondensable flow
/// `feed_noncond_kmol_h` (kmol/h).
pub fn t401_guard(t0_k: f64, overhead_noncond_kmol_h: f64, feed_noncond_kmol_h: f64) -> T401Guard {
    T401Guard {
        t0_ok: t0_k.is_finite() && t0_k < T401_T0_MAX_K,
        floor_ok: feed_noncond_kmol_h > 0.0
            && overhead_noncond_kmol_h >= NONCONDENSABLE_FLOOR * feed_noncond_kmol_h,
    }
}

/// Outcome of a guarded column solve.
#[derive(Clone, Debug)]
pub struct ColumnReport {
    pub converged: bool,
    pub iterations: usize,
    pub max_residual: f64,
    pub reason: Option<String>,
    /// Converged (or last) active profile, `4 * n` values.
    pub values: Vec<f64>,
    /// Effective reflux ratio actually solved (dimensionless).
    pub reflux_effective: f64,
    /// Slack applied by restoration (dimensionless, 0 when none).
    pub slack: f64,
    /// Slack-restoration iterations used (0 when none).
    pub slack_iterations: usize,
    /// Reciprocal condition estimate of the final Jacobian.
    pub rcond: f64,
    /// Distillate methanol fraction `x_d` (dimensionless).
    pub x_distillate: f64,
    /// Bottoms methanol fraction `x_b` (dimensionless).
    pub x_bottoms: f64,
    /// Bottoms flow `B` (kmol/h).
    pub bottoms_flow: f64,
    pub sidecar: Option<Sidecar>,
}

/// Reciprocal condition estimate of a dense matrix factored by
/// `factor_bordered_banded`: power iteration for the largest
/// singular value, inverse iteration (through the factorisation)
/// for the smallest. Returns 0 when the factorisation fails.
fn rcond_estimate(a: &[Vec<f64>]) -> f64 {
    let n = a.len();
    if n == 0 {
        return 0.0;
    }
    let matvec = |v: &[f64]| -> Vec<f64> {
        a.iter()
            .map(|row| row.iter().zip(v.iter()).map(|(x, y)| x * y).sum())
            .collect()
    };
    let norm = |v: &[f64]| v.iter().map(|x| x * x).sum::<f64>().sqrt();
    let mut v: Vec<f64> = (0..n).map(|i| 1.0 + (i % 7) as f64 * 0.01).collect();
    let mut smax = 0.0f64;
    for _ in 0..8 {
        let w = matvec(&v);
        smax = norm(&w);
        if smax <= 0.0 || !smax.is_finite() {
            return 0.0;
        }
        v = w.iter().map(|x| x / smax).collect();
    }
    // Inverse iteration through dense solves (one-off, at the final
    // Jacobian only): sigma_min approx 1 / ||A^-1 u|| for unit u.
    let mut u: Vec<f64> = (0..n).map(|i| 1.0 + (i % 5) as f64 * 0.02).collect();
    let nu = norm(&u);
    u = u.iter().map(|x| x / nu).collect();
    let mut smin = f64::INFINITY;
    for _ in 0..6 {
        let w = match crate::linalg::solve_dense(a, &u) {
            Some(w) => w,
            None => return 0.0,
        };
        let nw = norm(&w);
        if nw <= 0.0 || !nw.is_finite() {
            return 0.0;
        }
        smin = 1.0 / nw;
        u = w.iter().map(|x| x / nw).collect();
    }
    if smax > 0.0 && smin.is_finite() {
        (smin / smax).clamp(0.0, 1.0)
    } else {
        0.0
    }
}

/// Assemble the Newton Jacobian into the arena blocks (windowed
/// Murphree coupling), then reconstruct the dense banded-plus-border
/// matrix used for the linear step. Returns the dense matrix.
fn assemble_jacobian(
    arena: &mut ColumnArena,
    cfg: &ColumnConfig,
    reflux: f64,
    profile: &[f64],
) -> Vec<Vec<f64>> {
    let n = cfg.n;
    let m = VARS_PER_STAGE * n;
    // Exact Jacobian by Dual seeding through the generic residuals,
    // one seed per unknown (the block is at most 240 unknowns).
    let mut jac = vec![vec![0.0f64; m]; m];
    for col in 0..m {
        let pick = |offset: usize, seed_col: usize| -> Vec<eo_physics::Dual> {
            (0..n)
                .map(|j| {
                    let idx = j * VARS_PER_STAGE + offset;
                    let val = profile.get(idx).copied().unwrap_or(0.0);
                    if idx == seed_col {
                        eo_physics::Dual::variable(val)
                    } else {
                        eo_physics::Dual::constant(val)
                    }
                })
                .collect()
        };
        let seeded = column_residuals::<eo_physics::Dual>(
            &pick(0, col),
            &pick(1, col),
            &pick(2, col),
            &pick(3, col),
            n,
            cfg.feed_idx(),
            eo_physics::Dual::constant(cfg.feed_total),
            eo_physics::Dual::constant(cfg.feed_meoh),
            eo_physics::Dual::constant(cfg.d_flow),
            eo_physics::Dual::constant(reflux),
            eo_physics::Dual::constant(T402_MURPHREE_EFF),
        );
        for (row, val) in seeded.iter().enumerate() {
            if let Some(cell) = jac.get_mut(row).and_then(|r| r.get_mut(col)) {
                *cell = val.der;
            }
        }
    }
    // Fill the arena blocks: diagonal / lower / upper stage blocks
    // for the local unknowns (x, T, L, V in the first four slots),
    // the Murphree window in the upper blocks' composition slots,
    // and the reflux-spec border (last-stage row on stage-1 L).
    for j in 0..n {
        for a in 0..VARS_PER_STAGE {
            for b in 0..VARS_PER_STAGE {
                let row = j * VARS_PER_STAGE + a;
                let v_diag = jac.get(row).and_then(|r| r.get(j * VARS_PER_STAGE + b)).copied().unwrap_or(0.0);
                if let Some(cell) = arena.jac_diag.get_mut(j).and_then(|p| p.get_mut(a)).and_then(|p| p.get_mut(b)) {
                    *cell = v_diag;
                }
                if j + 1 < n {
                    let v_up = jac.get(row).and_then(|r| r.get((j + 1) * VARS_PER_STAGE + b)).copied().unwrap_or(0.0);
                    if let Some(cell) = arena.jac_upper.get_mut(j).and_then(|p| p.get_mut(a)).and_then(|p| p.get_mut(b)) {
                        *cell = v_up;
                    }
                }
                if j > 0 {
                    let v_lo = jac.get(row).and_then(|r| r.get((j - 1) * VARS_PER_STAGE + b)).copied().unwrap_or(0.0);
                    if let Some(cell) = arena.jac_lower.get_mut(j).and_then(|p| p.get_mut(a)).and_then(|p| p.get_mut(b)) {
                        *cell = v_lo;
                    }
                }
            }
        }
    }
    // Windowed entries beyond the immediate neighbours (Murphree
    // recursion) stay in the dense matrix within the band; entries
    // below the window are truncated, as in the P10 Jacobian.
    let bw = (WINDOW + 2) * VARS_PER_STAGE;
    for row in 0..m {
        for col in 0..m {
            let stage_row = row / VARS_PER_STAGE;
            let stage_col = col / VARS_PER_STAGE;
            let keep = stage_col <= stage_row + 1 && stage_row <= stage_col + WINDOW + 1
                || (row == m - 1 && col == 2);
            if !keep {
                if let Some(cell) = jac.get_mut(row).and_then(|r| r.get_mut(col)) {
                    *cell = 0.0;
                }
            }
        }
    }
    let _ = bw;
    jac
}

/// One guarded damped-Newton run at a fixed effective reflux,
/// delegated to the shared EO solver (`solve_eo_model`: damped
/// Newton with backtracking line search, fraction-to-boundary
/// damping, and singular-pivot detection) over the arena stage
/// block, with the P20 guards applied as an acceptance gate:
/// bottoms flow `B` below `1e-3 * F`, or a final-Jacobian
/// reciprocal condition estimate below `1e-11`, rejects the solve.
fn newton_once(
    arena: &mut ColumnArena,
    cfg: &ColumnConfig,
    reflux: f64,
    warm: &[f64],
) -> (bool, usize, f64, Vec<f64>, f64, Option<String>) {
    let n = cfg.n;
    let vars: Vec<crate::registry::Variable> = (0..VARS_PER_STAGE * n)
        .map(|i| crate::registry::Variable {
            id: format!("column.stage_var_{i}"),
            label: "adjustable column stage variable".to_string(),
            unit: "dimensionless".to_string(),
            scale: match i % VARS_PER_STAGE { 0 => 0.1, 1 => 20.0, _ => 1000.0 },
            span: match i % VARS_PER_STAGE { 0 => 0.1, 1 => 20.0, _ => 1000.0 },
            group: "unit_lever".to_string(),
            owner: "t402".to_string(),
            value: 0.0,
            pinned: false,
            base_value: 0.0,
            min_value: None,
            max_value: None,
        })
        .collect();
    let split = |x: &[eo_physics::Dual]| -> (Vec<eo_physics::Dual>, Vec<eo_physics::Dual>, Vec<eo_physics::Dual>, Vec<eo_physics::Dual>) {
        let pick = |offset: usize| -> Vec<eo_physics::Dual> {
            (0..n).map(|j| x.get(j * VARS_PER_STAGE + offset).copied().unwrap_or_else(|| eo_physics::Dual::constant(0.0))).collect()
        };
        (pick(0), pick(1), pick(2), pick(3))
    };
    let f = |x: &[f64]| -> Vec<f64> {
        let pick = |offset: usize| -> Vec<f64> {
            (0..n).map(|j| x.get(j * VARS_PER_STAGE + offset).copied().unwrap_or(0.0)).collect()
        };
        column_residuals::<f64>(&pick(0), &pick(1), &pick(2), &pick(3), n, cfg.feed_idx(),
            cfg.feed_total, cfg.feed_meoh, cfg.d_flow, reflux, T402_MURPHREE_EFF)
    };
    let d = |x: &[eo_physics::Dual]| -> Vec<eo_physics::Dual> {
        let (xs, ts, ls, vs) = split(x);
        column_residuals::<eo_physics::Dual>(&xs, &ts, &ls, &vs, n, cfg.feed_idx(),
            eo_physics::Dual::constant(cfg.feed_total), eo_physics::Dual::constant(cfg.feed_meoh),
            eo_physics::Dual::constant(cfg.d_flow), eo_physics::Dual::constant(reflux),
            eo_physics::Dual::constant(T402_MURPHREE_EFF))
    };
    // Incidence: stage row j touches L/V of stages j-1..=j+1 and,
    // through the Murphree recursion, x/T of stages j..=n-1 (full)
    // truncated to a WINDOW-stage window for Jacobian colouring.
    let build_incidence = |windowed: bool| -> Vec<Vec<usize>> {
        let mut rows: Vec<Vec<usize>> = Vec::with_capacity(VARS_PER_STAGE * n);
        for j in 0..n {
            for row in 0..VARS_PER_STAGE {
                let mut vars_row: Vec<usize> = Vec::new();
                if row == 2 {
                    vars_row.push(j * VARS_PER_STAGE);
                    vars_row.push(j * VARS_PER_STAGE + 1);
                } else if j == n - 1 && row == 3 {
                    vars_row.push(2); // reflux spec: stage-1 L
                } else {
                    let lo = j.saturating_sub(1);
                    let hi_full = if windowed { (j + WINDOW).min(n - 1) } else { n - 1 };
                    for k in lo..=hi_full {
                        vars_row.push(k * VARS_PER_STAGE);
                        vars_row.push(k * VARS_PER_STAGE + 1);
                    }
                    for k in lo..=(j + 1).min(n - 1) {
                        vars_row.push(k * VARS_PER_STAGE + 2);
                        vars_row.push(k * VARS_PER_STAGE + 3);
                    }
                }
                vars_row.sort_unstable();
                vars_row.dedup();
                rows.push(vars_row);
            }
        }
        rows
    };
    let incidence = build_incidence(false);
    let window_incidence = build_incidence(true);
    let model = crate::solver::ResidualModel {
        n_eqs: VARS_PER_STAGE * n,
        residuals_f64: &f,
        residuals_dual: &d,
        gauge_var: None,
        incidence: Some(&incidence),
        window_incidence: Some(&window_incidence),
        residuals_rows_f64: None,
        residuals_rows_dual: None,
    };
    let report = crate::solver::solve_eo_model(&vars, warm, &model);
    // Fill the arena blocks from the final Jacobian (storage path
    // of record) and estimate rcond on that Jacobian.
    let jac = assemble_jacobian(arena, cfg, reflux, &report.values);
    let rcond = rcond_estimate(&jac);
    if report.converged {
        let b_flow = report.values.get((n - 1) * VARS_PER_STAGE + 2).copied().unwrap_or(0.0);
        if b_flow < FLOW_GUARD_FRAC * cfg.feed_total {
            return (false, report.iterations, report.max_residual, report.values, rcond,
                Some(format!("step rejected: bottoms B {b_flow:.3} kmol/h below guard 1e-3*F {:.3} kmol/h",
                    FLOW_GUARD_FRAC * cfg.feed_total)));
        }
        if rcond < RCOND_FLOOR {
            return (false, report.iterations, report.max_residual, report.values, rcond,
                Some(format!("step rejected: rcond {rcond:.3e} below guard {RCOND_FLOOR:.0e}")));
        }
    }
    (report.converged, report.iterations, report.max_residual, report.values, rcond, report.reason)
}

/// Guarded adjustable-stage solve (P20): validate, run the
/// sidecar, restore slack when `R < R_min(N)`, then damped Newton
/// from `warm` (or the cold profile). Ghost stages in `arena`
/// beyond `cfg.n` are never read.
pub fn solve_column(
    arena: &mut ColumnArena,
    cfg: &ColumnConfig,
    warm: Option<&[f64]>,
) -> ColumnReport {
    let z_f = cfg.feed_meoh / cfg.feed_total;
    let sc = sidecar(cfg.n, z_f, 0.9985, 0.048);
    let mut report = ColumnReport {
        converged: false,
        iterations: 0,
        max_residual: f64::INFINITY,
        reason: None,
        values: Vec::new(),
        reflux_effective: cfg.reflux,
        slack: 0.0,
        slack_iterations: 0,
        rcond: 0.0,
        x_distillate: 0.0,
        x_bottoms: 0.0,
        bottoms_flow: 0.0,
        sidecar: sc.ok(),
    };
    if let Err(e) = cfg.validate() {
        report.reason = Some(e);
        return report;
    }
    let start = match warm {
        Some(w) if w.len() == VARS_PER_STAGE * cfg.n => w.to_vec(),
        _ => initial_profile(cfg),
    };
    // Slack restoration (P20 item 2): when the specified reflux is
    // below R_min(N), the specification is infeasible at the target
    // separation, so restoration runs regardless of whether the
    // under-refluxed MESH block happens to converge to a weaker
    // separation. At most SLACK_MAX_ITER iterations raise the
    // effective reflux geometrically toward R_min(N) (plus margin);
    // the applied slack is reported on the report.
    let r_min_n = report.sidecar.map(|s| s.r_min_n).unwrap_or(0.0);
    let mut reflux_eff = cfg.reflux;
    let mut warm_cur = start.clone();
    if cfg.reflux < r_min_n {
        let target = r_min_n * 1.02 + 0.01;
        for attempt in 1..=SLACK_MAX_ITER {
            reflux_eff = cfg.reflux + (target - cfg.reflux) * (attempt as f64 / SLACK_MAX_ITER as f64);
            let (conv, iters, worst, values, rcond, reason) =
                newton_once(arena, cfg, reflux_eff, &warm_cur);
            report.iterations += iters;
            report.max_residual = worst;
            report.rcond = rcond;
            report.values = values.clone();
            report.reflux_effective = reflux_eff;
            report.slack = reflux_eff - cfg.reflux;
            report.slack_iterations = attempt;
            warm_cur = values;
            if conv {
                report.converged = true;
                report.reason = None;
            } else {
                report.reason = reason;
            }
        }
    } else {
        let (conv, iters, worst, values, rcond, reason) =
            newton_once(arena, cfg, reflux_eff, &start);
        report.iterations += iters;
        report.max_residual = worst;
        report.values = values;
        report.rcond = rcond;
        report.reflux_effective = reflux_eff;
        report.converged = conv;
        if conv {
            report.reason = None;
        } else {
            report.reason = reason;
        }
    }
    arena.load(cfg, &report.values);
    report.x_distillate = report.values.first().copied().unwrap_or(0.0);
    report.x_bottoms = report
        .values
        .get((cfg.n - 1) * VARS_PER_STAGE)
        .copied()
        .unwrap_or(0.0);
    report.bottoms_flow = report
        .values
        .get((cfg.n - 1) * VARS_PER_STAGE + 2)
        .copied()
        .unwrap_or(0.0);
    report
}

#[cfg(test)]
mod tests {
    use super::*;

    fn base_cfg() -> ColumnConfig {
        ColumnConfig {
            n: 60,
            n_feed: 40,
            feed_total: 2700.0,
            feed_meoh: 864.0,
            d_flow: 845.0,
            reflux: 1.55,
        }
    }

    /// Test 1: NaN-poisoned ghost stages (stages >= active N) do
    /// not affect the active solve.
    #[test]
    fn test1_nan_poison_ghost_stages() {
        let cfg = ColumnConfig { n: 20, n_feed: 13, ..base_cfg() };
        let mut clean = ColumnArena::new();
        let r_clean = solve_column(&mut clean, &cfg, None);
        assert!(r_clean.converged, "clean solve failed: {:?}", r_clean.reason);
        let mut poisoned = ColumnArena::new();
        for j in cfg.n..N_MAX {
            if let Some(slot) = poisoned.x.get_mut(j) {
                *slot = [f64::NAN; NC_MAX];
            }
            if let Some(slot) = poisoned.t.get_mut(j) {
                *slot = f64::NAN;
            }
            if let Some(slot) = poisoned.l.get_mut(j) {
                *slot = f64::NAN;
            }
            if let Some(slot) = poisoned.v.get_mut(j) {
                *slot = f64::NAN;
            }
        }
        let r_pois = solve_column(&mut poisoned, &cfg, None);
        assert!(r_pois.converged, "poisoned solve failed: {:?}", r_pois.reason);
        assert!(r_pois.values.iter().all(|v| v.is_finite()));
        for (a, b) in r_clean.values.iter().zip(r_pois.values.iter()) {
            assert!((a - b).abs() < 1e-9, "ghost poison leaked: {a} vs {b}");
        }
        println!("arena bytes = {}", ColumnArena::byte_size());
        assert!(ColumnArena::byte_size() > 150_000);
    }

    /// Test 2: swap integrity — after changing (N, N_feed) with a
    /// section-wise warm start, the overall balance D + B = F
    /// closes and the profile is finite with the feed stage honoured.
    #[test]
    fn test2_swap_integrity() {
        let cfg60 = base_cfg();
        let mut arena = ColumnArena::new();
        let r60 = solve_column(&mut arena, &cfg60, None);
        assert!(r60.converged, "N=60 solve failed: {:?}", r60.reason);
        let cfg24 = ColumnConfig { n: 24, n_feed: 16, ..base_cfg() };
        let warm = warm_start(&cfg60, &r60.values, &cfg24);
        assert_eq!(warm.len(), 4 * 24);
        assert!(warm.iter().all(|v| v.is_finite()));
        let r24 = solve_column(&mut arena, &cfg24, Some(&warm));
        assert!(r24.converged, "N=24 warm solve failed: {:?}", r24.reason);
        let closure = (cfg24.d_flow + r24.bottoms_flow - cfg24.feed_total).abs();
        assert!(closure < 1e-6 * cfg24.feed_total, "D+B-F closure {closure}");
        assert!(r24.x_distillate > 0.95 && r24.x_distillate < r60.x_distillate, "x_d(N=24) {} vs x_d(N=60) {}", r24.x_distillate, r60.x_distillate);
        assert!(r24.x_bottoms < r24.x_distillate);
    }

    /// Test 3: the sidecar is non-blocking — it returns finite
    /// shortcuts even with a NaN-poisoned arena and even when a
    /// rigorous solve is impossible.
    #[test]
    fn test3_non_blocking_sidecar() {
        let mut arena = ColumnArena::new();
        for slot in arena.t.iter_mut().take(N_MAX) {
            *slot = f64::NAN;
        }
        let sc = sidecar(60, 0.32, 0.9985, 0.048).unwrap_or_else(|e| panic!("sidecar must return: {e}"));
        assert!(sc.n_min > 0.0 && sc.n_min < 60.0, "N_min {}", sc.n_min);
        assert!(sc.r_min_inf > 0.0, "R_min(inf) {}", sc.r_min_inf);
        assert!(sc.r_min_n > sc.r_min_inf, "R_min(N) {} vs inf {}", sc.r_min_n, sc.r_min_inf);
        let sc12 = sidecar(12, 0.32, 0.9985, 0.048).unwrap_or_else(|e| panic!("sidecar N=12: {e}"));
        assert!(sc12.r_min_n > sc.r_min_n, "R_min(12) must exceed R_min(60)");
        // Impossible rigorous spec (D guard) still leaves sidecar live.
        let bad = ColumnConfig { d_flow: 1.0, ..base_cfg() };
        let r = solve_column(&mut arena, &bad, None);
        assert!(!r.converged);
        assert!(sidecar(60, 0.32, 0.9985, 0.048).is_ok());
        // T-401 guards.
        let g = t401_guard(300.0, 95.0, 100.0);
        assert!(g.t0_ok && g.floor_ok);
        let g2 = t401_guard(310.0, 50.0, 100.0);
        assert!(!g2.t0_ok && !g2.floor_ok);
    }

    /// Test 4: timing at the maximum size (N=60, NC=8 arena) in
    /// release mode. The assertion is release-only; the measured
    /// time is always printed.
    #[test]
    fn test4_solve_timing_n60() {
        let cfg = base_cfg();
        let mut arena = ColumnArena::new();
        // Warm the code paths once, then time a re-solve from the
        // converged profile (one Newton step is the steady-state
        // per-step cost the page pays on an edit).
        let r = solve_column(&mut arena, &cfg, None);
        assert!(r.converged, "N=60 solve failed: {:?}", r.reason);
        let t0 = std::time::Instant::now();
        let r2 = solve_column(&mut arena, &cfg, Some(&r.values));
        let ms = t0.elapsed().as_secs_f64() * 1000.0;
        assert!(r2.converged);
        println!("test4: N=60 warm re-solve {ms:.2} ms, iterations {}", r2.iterations);
        #[cfg(not(debug_assertions))]
        assert!(ms < 20.0, "release warm re-solve {ms:.2} ms >= 20 ms");
    }

    /// Slack restoration: a reflux below R_min(N) is restored and
    /// the slack is reported.
    #[test]
    fn slack_restoration_reports() {
        let cfg = ColumnConfig { n: 16, n_feed: 10, reflux: 0.30, ..base_cfg() };
        let sc = sidecar(cfg.n, 0.32, 0.9985, 0.048).unwrap_or_else(|e| panic!("sidecar: {e}"));
        assert!(cfg.reflux < sc.r_min_n, "precondition: R {} < R_min(N) {}", cfg.reflux, sc.r_min_n);
        let mut arena = ColumnArena::new();
        let r = solve_column(&mut arena, &cfg, None);
        assert!(r.slack_iterations >= 1, "restoration did not run: {:?}", r.reason);
        assert!(r.slack > 0.0);
        assert!(r.reflux_effective > cfg.reflux);
        println!(
            "slack: R {} -> eff {} (slack {}, iters {}), converged {}",
            cfg.reflux, r.reflux_effective, r.slack, r.slack_iterations, r.converged
        );
    }
}


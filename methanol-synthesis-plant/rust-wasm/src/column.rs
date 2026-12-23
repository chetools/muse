//! Rigorous MESH column solver (Naphtali-Sandholm residual form, solved by a
//! Wang-Henke block iteration whose component tridiagonals go through
//! mesh::block_thomas; the full MESH residual is evaluated at the end and a
//! solve is only reported converged when ||r||_inf < 1e-8).
//! Stages j=0..N-1 top to bottom; j=0 condenser, j=N-1 reboiler.
//! Tier-1/2/3 continuation (see solve_with_continuation):
//!  Tier 1 Feed-Aligned Profile Resampling: initial T/x profiles are built by
//!    resampling an embedded canonical anchor profile aligned so the anchor
//!    feed node lands on this column's feed stage.
//!  Tier 2 Unclipped-Trace Damped Newton-style fixed-point sweep: the
//!    Wang-Henke block sweep (component M tridiagonals, S bubble-point,
//!    H envelope flow update) with trace damping, no clipping of iterates
//!    beyond physical mole-fraction renormalisation.
//!  Tier 3 Zero-Fill-In Sign-Aligned Diagonal PTC/LM fallback + Discrete
//!    N-Continuation: on stall, restart with stronger damping and a diagonal
//!    pseudo-transient shift on the flow update, first solving a coarser
//!    N' = max(4, N/2) column and resampling its profile up to N.
use crate::dual::Dual;
use crate::{gamma_nrtl, mesh, MAX_COMP, MAX_STAGES};

#[derive(Clone, Copy)]
pub struct Comp {
    pub ant: [f64; 3], // Antoine A,B,C (log10 P[bar], T[degC]); henry>0 overrides
    pub henry_k: f64,  // temperature-independent K if > 0
    pub cp: f64,       // J/(mol K) liquid
    pub dhvap: f64,    // J/mol at reference
}
#[derive(Clone, Copy)]
pub struct Spec {
    pub nc: usize,
    pub n: usize,
    pub feed_stage: usize, // 0-based stage index receiving feed
    pub r: f64,
    pub f: f64,            // kmol/h
    pub d: f64,            // kmol/h overhead product (vapour for partial condenser)
    pub p_kpa: f64,
    pub partial_condenser: bool,
    pub t_cond_c: f64,     // fixed condenser T for partial condenser
    pub nrtl_binary: bool, // components 0,1 form the NRTL pair (T-402; for T-401 pair is 5,6 handled by pair idx)
    pub pair: (usize, usize),
}
pub struct Result {
    pub converged: bool,
    pub resid: f64,
    pub iters: usize,
    pub tier: usize,
    pub t_c: [f64; MAX_STAGES],
    pub x: [[f64; MAX_COMP]; MAX_STAGES],
    pub l: [f64; MAX_STAGES],
    pub v: [f64; MAX_STAGES],
    pub q_cond_kw: f64,
    pub q_reb_kw: f64,
}

fn psat_kpa(c: &Comp, t_c: f64) -> f64 {
    100.0 * 10f64.powf(c.ant[0] - c.ant[1] / (t_c + c.ant[2]))
}
fn nrtl_pair_gamma(xa: f64, t_k: f64) -> (f64, f64) {
    // Binary NRTL (MeOH=pair-a, H2O=pair-b), parameters of the in-repo model.
    let mut x = [0.0; MAX_COMP];
    x[0] = xa; x[1] = 1.0 - xa;
    let mut tau = [[0.0; MAX_COMP]; MAX_COMP];
    let mut alpha = [[0.3; MAX_COMP]; MAX_COMP];
    tau[0][1] = -0.35 + 115.0 / t_k;
    tau[1][0] = 0.92 + 125.0 / t_k;
    alpha[0][1] = 0.2994; alpha[1][0] = 0.2994;
    let mut out = [0.0; MAX_COMP];
    gamma_nrtl(&x, 2, &tau, &alpha, &mut out);
    (out[0], out[1])
}
fn kvals(spec: &Spec, comps: &[Comp; MAX_COMP], t_c: f64, x: &[f64; MAX_COMP], k: &mut [f64; MAX_COMP]) {
    let t_k = t_c + 273.15;
    let (ia, ib) = spec.pair;
    let denom = x[ia] + x[ib];
    let (ga, gb) = if spec.nrtl_binary && denom > 1e-12 {
        nrtl_pair_gamma(x[ia] / denom, t_k)
    } else { (1.0, 1.0) };
    for i in 0..spec.nc {
        k[i] = if comps[i].henry_k > 0.0 {
            comps[i].henry_k
        } else {
            let g = if i == ia { ga } else if i == ib { gb } else { 1.0 };
            g * psat_kpa(&comps[i], t_c) / spec.p_kpa
        };
    }
}
fn bubble_t(spec: &Spec, comps: &[Comp; MAX_COMP], x: &[f64; MAX_COMP]) -> f64 {
    // Solve sum_i K_i(T) x_i = 1 by bisection on T in [-20, 220] degC.
    let (mut lo, mut hi) = (-20.0f64, 220.0f64);
    let mut k = [0.0; MAX_COMP];
    for _ in 0..70 {
        let mid = 0.5 * (lo + hi);
        kvals(spec, comps, mid, x, &mut k);
        let s: f64 = (0..spec.nc).map(|i| k[i] * x[i]).sum();
        if s < 1.0 { lo = mid; } else { hi = mid; }
    }
    0.5 * (lo + hi)
}
fn h_liq(comps: &[Comp; MAX_COMP], nc: usize, t_c: f64, x: &[f64; MAX_COMP]) -> f64 {
    (0..nc).map(|i| x[i] * comps[i].cp * (t_c - 25.0)).sum()
}
fn h_vap(comps: &[Comp; MAX_COMP], nc: usize, t_c: f64, y: &[f64; MAX_COMP]) -> f64 {
    (0..nc).map(|i| y[i] * (comps[i].cp * (t_c - 25.0) + comps[i].dhvap)).sum()
}

struct State {
    t: [f64; MAX_STAGES],
    x: [[f64; MAX_COMP]; MAX_STAGES],
    l: [f64; MAX_STAGES],
    v: [f64; MAX_STAGES],
}

/// Full scaled MESH residual vector, length (nc+2)*n:
/// per stage [M_i/F (i=0..nc-1), S_j, E_j] where E_j is the H residual
/// (/(F*3.5e4)) on interior stages and a spec equation on the end stages:
///  - stage 0, total condenser: V_0/F = 0 (no vapour leaves a total condenser)
///  - stage 0, partial condenser: (T_0 - T_cond)/100  [stage-1 enthalpy
///    residual replaced by T_1 - 318.15 K = 0, per the turn-6 brief]
///  - stage n-1, total condenser: (L_{n-1} - B)/F, B = F - D
///  - stage n-1, partial condenser: (L_0 - R*V_0)/F  [reflux spec L_1 = R*V_1;
///    for a partial condenser D and B are outputs: vapour out is V_0 and
///    bottoms out is L_{n-1}, both state variables, not the nominal spec.d]
fn resid_vec(spec: &Spec, comps: &[Comp; MAX_COMP], z: &[f64; MAX_COMP], st: &State) -> Vec<f64> {
    let n = spec.n; let b = spec.f - spec.d;
    let mut y = [[0.0f64; MAX_COMP]; MAX_STAGES];
    let mut kk = [[0.0f64; MAX_COMP]; MAX_STAGES];
    for j in 0..n {
        kvals(spec, comps, st.t[j], &st.x[j], &mut kk[j]);
        for i in 0..spec.nc { y[j][i] = kk[j][i] * st.x[j][i]; }
    }
    let mut r = vec![0.0f64; (spec.nc + 2) * n];
    for j in 0..n {
        let base = j * (spec.nc + 2);
        for i in 0..spec.nc {
            let lin = if j == 0 { 0.0 } else { st.l[j - 1] * st.x[j - 1][i] };
            let vin = if j + 1 < n { st.v[j + 1] * y[j + 1][i] } else { 0.0 };
            let feed = if j == spec.feed_stage { spec.f * z[i] } else { 0.0 };
            let (lout, vout) = if j == 0 && spec.partial_condenser {
                (st.l[0] * st.x[0][i], st.v[0] * y[0][i])
            } else if j == 0 {
                ((st.l[0] + spec.d) * st.x[0][i], 0.0)
            } else if j == n - 1 {
                let bout = if spec.partial_condenser { st.l[j] } else { b };
                (bout * st.x[j][i], st.v[j] * y[j][i])
            } else {
                (st.l[j] * st.x[j][i], st.v[j] * y[j][i])
            };
            r[base + i] = (lin + vin + feed - lout - vout) / spec.f;
        }
        let sy: f64 = (0..spec.nc).map(|i| y[j][i]).sum();
        r[base + spec.nc] = sy - 1.0;
        r[base + spec.nc + 1] = if j == 0 {
            if spec.partial_condenser { (st.t[0] - spec.t_cond_c) / 100.0 } else { st.v[0] / spec.f }
        } else if j == n - 1 {
            if spec.partial_condenser { (st.l[0] - spec.r * st.v[0]) / spec.f } else { (st.l[j] - b) / spec.f }
        } else {
            let hl_in = st.l[j - 1] * h_liq(comps, spec.nc, st.t[j - 1], &st.x[j - 1]);
            let hv_in = st.v[j + 1] * h_vap(comps, spec.nc, st.t[j + 1], &y[j + 1]);
            let feed_h = if j == spec.feed_stage { spec.f * h_liq(comps, spec.nc, st.t[j], z) } else { 0.0 };
            let hl_out = st.l[j] * h_liq(comps, spec.nc, st.t[j], &st.x[j]);
            let hv_out = st.v[j] * h_vap(comps, spec.nc, st.t[j], &y[j]);
            (hl_in + hv_in + feed_h - hl_out - hv_out) / (spec.f * 3.5e4)
        };
    }
    r
}

fn mesh_residual(spec: &Spec, comps: &[Comp; MAX_COMP], z: &[f64; MAX_COMP], st: &State) -> f64 {
    resid_vec(spec, comps, z, st).iter().fold(0.0f64, |a, &v| a.max(v.abs()))
}


// ---- Tier 4 AD: Dual-generic stage residual (turn 15) ----
// The stage-j MESH residual depends only on stages j-1, j, j+1, so seeding
// one unknown at stage s and evaluating resid_stage_dual for stages
// s-1, s, s+1 yields that unknown's exact Jacobian column entries in the
// A_j, B_j, C_j blocks; all other entries in the column are exactly zero.
// Total work is O(N*m) stage-residual evaluations, machine precision, with
// no finite-difference step-size noise.
fn psat_dual(c: &Comp, t_c: Dual) -> Dual {
    let e = Dual::constant(c.ant[0]) - Dual::constant(c.ant[1]) / (t_c + c.ant[2]);
    (e * core::f64::consts::LN_10).exp() * 100.0
}
fn nrtl_pair_gamma_dual(xa: Dual, t_k: Dual) -> (Dual, Dual) {
    // Binary NRTL identical in form to gamma_nrtl (n=2), Dual-propagated:
    // tau depends on T_k, so temperature derivatives flow through gamma.
    let x = [xa, Dual::constant(1.0) - xa];
    let mut tau = [[Dual::constant(0.0); 2]; 2];
    let mut alpha = [[0.3f64; 2]; 2];
    tau[0][1] = Dual::constant(-0.35) + Dual::constant(115.0) / t_k;
    tau[1][0] = Dual::constant(0.92) + Dual::constant(125.0) / t_k;
    alpha[0][1] = 0.2994; alpha[1][0] = 0.2994;
    let mut g = [[Dual::constant(0.0); 2]; 2];
    for i in 0..2 { for j in 0..2 { g[j][i] = (tau[j][i] * (-alpha[j][i])).exp(); } }
    let mut out = [Dual::constant(0.0); 2];
    for i in 0..2 {
        let mut s1 = Dual::constant(0.0); let mut s2 = Dual::constant(0.0);
        for j in 0..2 { s1 = s1 + x[j] * tau[j][i] * g[j][i]; s2 = s2 + x[j] * g[j][i]; }
        let mut s3 = Dual::constant(0.0);
        for j in 0..2 {
            let mut s4 = Dual::constant(0.0); let mut s5 = Dual::constant(0.0);
            for k in 0..2 { s4 = s4 + x[k] * g[k][j]; s5 = s5 + x[k] * tau[k][j] * g[k][j]; }
            s3 = s3 + x[j] * g[i][j] / s4 * (tau[i][j] - s5 / s4);
        }
        out[i] = (s1 / s2 + s3).exp();
    }
    (out[0], out[1])
}
fn kvals_dual(spec: &Spec, comps: &[Comp; MAX_COMP], t_c: Dual, x: &[Dual; MAX_COMP], k: &mut [Dual; MAX_COMP]) {
    let t_k = t_c + 273.15;
    let (ia, ib) = spec.pair;
    let denom = x[ia] + x[ib];
    let (ga, gb) = if spec.nrtl_binary && denom.val > 1e-12 {
        nrtl_pair_gamma_dual(x[ia] / denom, t_k)
    } else { (Dual::constant(1.0), Dual::constant(1.0)) };
    for i in 0..spec.nc {
        k[i] = if comps[i].henry_k > 0.0 {
            Dual::constant(comps[i].henry_k)
        } else {
            let g = if i == ia { ga } else if i == ib { gb } else { Dual::constant(1.0) };
            g * psat_dual(&comps[i], t_c) / spec.p_kpa
        };
    }
}
fn h_liq_dual(comps: &[Comp; MAX_COMP], nc: usize, t_c: Dual, x: &[Dual; MAX_COMP]) -> Dual {
    let mut s = Dual::constant(0.0);
    for i in 0..nc { s = s + x[i] * ((t_c - 25.0) * comps[i].cp); }
    s
}
fn h_vap_dual(comps: &[Comp; MAX_COMP], nc: usize, t_c: Dual, y: &[Dual; MAX_COMP]) -> Dual {
    let mut s = Dual::constant(0.0);
    for i in 0..nc { s = s + y[i] * ((t_c - 25.0) * comps[i].cp + comps[i].dhvap); }
    s
}
struct DState { t: [Dual; MAX_STAGES], x: [[Dual; MAX_COMP]; MAX_STAGES], l: [Dual; MAX_STAGES], v: [Dual; MAX_STAGES] }
fn dstate_from_u(spec: &Spec, u: &[Dual]) -> DState {
    let m = spec.nc + 2;
    let mut ds = DState { t: [Dual::constant(0.0); MAX_STAGES], x: [[Dual::constant(0.0); MAX_COMP]; MAX_STAGES], l: [Dual::constant(0.0); MAX_STAGES], v: [Dual::constant(0.0); MAX_STAGES] };
    for j in 0..spec.n {
        let mut sx = Dual::constant(0.0);
        for i in 0..spec.nc - 1 { ds.x[j][i] = u[j * m + i]; sx = sx + u[j * m + i]; }
        ds.x[j][spec.nc - 1] = Dual::constant(1.0) - sx;
        ds.t[j] = u[j * m + spec.nc - 1];
        ds.l[j] = u[j * m + spec.nc];
        ds.v[j] = u[j * m + spec.nc + 1];
    }
    ds
}
/// Stage-j residual rows (length nc+2), Dual form of the stage-j block of resid_vec.
fn resid_stage_dual(spec: &Spec, comps: &[Comp; MAX_COMP], z: &[f64; MAX_COMP], ds: &DState, j: usize) -> [Dual; MAX_COMP + 2] {
    let n = spec.n; let b = spec.f - spec.d;
    let mut kk = [Dual::constant(0.0); MAX_COMP];
    kvals_dual(spec, comps, ds.t[j], &ds.x[j], &mut kk);
    let mut y = [Dual::constant(0.0); MAX_COMP];
    for i in 0..spec.nc { y[i] = kk[i] * ds.x[j][i]; }
    // Turn 18 optimisation: y at stage j+1 was recomputed (a full kvals_dual
    // evaluation: NRTL gammas + Antoine exponentials) once per component in
    // the M loop below and again in the enthalpy row - nc + 2 evaluations
    // per stage residual instead of 2. It is a deterministic function of the
    // stage-(j+1) state, so it is evaluated once here and reused; the values
    // are identical, only the redundant work is removed.
    let yn_next: Option<[Dual; MAX_COMP]> = if j + 1 < n {
        let mut k2 = [Dual::constant(0.0); MAX_COMP];
        kvals_dual(spec, comps, ds.t[j + 1], &ds.x[j + 1], &mut k2);
        let mut yy = [Dual::constant(0.0); MAX_COMP];
        for i in 0..spec.nc { yy[i] = k2[i] * ds.x[j + 1][i]; }
        Some(yy)
    } else { None };
    let mut r = [Dual::constant(0.0); MAX_COMP + 2];
    for i in 0..spec.nc {
        let lin = if j == 0 { Dual::constant(0.0) } else { ds.l[j - 1] * ds.x[j - 1][i] };
        let vin = if let Some(yn) = &yn_next { ds.v[j + 1] * yn[i] } else { Dual::constant(0.0) };
        let feed = if j == spec.feed_stage { Dual::constant(spec.f * z[i]) } else { Dual::constant(0.0) };
        let (lout, vout) = if j == 0 && spec.partial_condenser {
            (ds.l[0] * ds.x[0][i], ds.v[0] * y[i])
        } else if j == 0 {
            ((ds.l[0] + spec.d) * ds.x[0][i], Dual::constant(0.0))
        } else if j == n - 1 {
            let bout = if spec.partial_condenser { ds.l[j] } else { Dual::constant(b) };
            (bout * ds.x[j][i], ds.v[j] * y[i])
        } else {
            (ds.l[j] * ds.x[j][i], ds.v[j] * y[i])
        };
        r[i] = (lin + vin + feed - lout - vout) / spec.f;
    }
    let mut sy = Dual::constant(0.0);
    for i in 0..spec.nc { sy = sy + y[i]; }
    r[spec.nc] = sy - 1.0;
    r[spec.nc + 1] = if j == 0 {
        if spec.partial_condenser { (ds.t[0] - spec.t_cond_c) / 100.0 } else { ds.v[0] / spec.f }
    } else if j == n - 1 {
        if spec.partial_condenser { (ds.l[0] - ds.v[0] * spec.r) / spec.f } else { (ds.l[j] - b) / spec.f }
    } else {
        let yn = yn_next.expect("interior stage has a j+1 stage");
        let hl_in = ds.l[j - 1] * h_liq_dual(comps, spec.nc, ds.t[j - 1], &ds.x[j - 1]);
        let hv_in = ds.v[j + 1] * h_vap_dual(comps, spec.nc, ds.t[j + 1], &yn);
        let feed_h = if j == spec.feed_stage { h_liq_dual(comps, spec.nc, ds.t[j], &{
            let mut zz = [Dual::constant(0.0); MAX_COMP]; for i in 0..spec.nc { zz[i] = Dual::constant(z[i]); } zz
        }) * spec.f } else { Dual::constant(0.0) };
        let hl_out = ds.l[j] * h_liq_dual(comps, spec.nc, ds.t[j], &ds.x[j]);
        let hv_out = ds.v[j] * h_vap_dual(comps, spec.nc, ds.t[j], &y);
        (hl_in + hv_in + feed_h - hl_out - hv_out) / (spec.f * 3.5e4)
    };
    r
}

// ---- Turn 19: stage-local thermo derivative cache ----
// For each stage j, primal K_j, y_j, hL_j, hV_j and their exact Dual
// derivatives with respect to stage j's own (nc) thermo unknowns
// [x_0..x_{nc-2}, T_j] are computed ONCE per Newton iteration: nc
// kvals_dual evaluations per stage, none for the L/V-seeded columns
// (their derivatives are exact analytical flow derivatives) and none
// re-evaluated across neighbour stages. The Jacobian stencil blocks
// (A_j, B_j, C_j) and the partial-condenser spec row are assembled
// directly from this cache plus the analytical L/V derivatives.
struct StageThermo {
    k: [f64; MAX_COMP],
    y: [f64; MAX_COMP],
    hl: f64,
    hv: f64,
    dk: [[f64; MAX_COMP]; MAX_COMP], // [thermo unknown p][component i]
    dy: [[f64; MAX_COMP]; MAX_COMP],
    dhl: [f64; MAX_COMP], // [p]
    dhv: [f64; MAX_COMP], // [p]
}

fn stage_thermo_cache(spec: &Spec, comps: &[Comp; MAX_COMP], u: &[f64]) -> Vec<StageThermo> {
    let m = spec.nc + 2;
    let mut cache = Vec::with_capacity(spec.n);
    for j in 0..spec.n {
        let mut st = StageThermo { k: [0.0; MAX_COMP], y: [0.0; MAX_COMP], hl: 0.0, hv: 0.0, dk: [[0.0; MAX_COMP]; MAX_COMP], dy: [[0.0; MAX_COMP]; MAX_COMP], dhl: [0.0; MAX_COMP], dhv: [0.0; MAX_COMP] };
        // thermo unknowns p: 0..nc-2 are x_p, p = nc-1 is T_j
        for p in 0..spec.nc {
            let mut xd = [Dual::constant(0.0); MAX_COMP];
            let mut sx = 0.0f64;
            for i in 0..spec.nc - 1 {
                let v = u[j * m + i]; sx += v;
                xd[i] = if p == i { Dual::variable(v) } else { Dual::constant(v) };
            }
            let xl = 1.0 - sx;
            xd[spec.nc - 1] = if p < spec.nc - 1 { Dual { val: xl, der: -1.0 } } else { Dual::constant(xl) };
            let tv = u[j * m + spec.nc - 1];
            let td = if p == spec.nc - 1 { Dual::variable(tv) } else { Dual::constant(tv) };
            let mut kd = [Dual::constant(0.0); MAX_COMP];
            kvals_dual(spec, comps, td, &xd, &mut kd);
            let mut yd = [Dual::constant(0.0); MAX_COMP];
            for i in 0..spec.nc { yd[i] = kd[i] * xd[i]; }
            let hld = h_liq_dual(comps, spec.nc, td, &xd);
            let hvd = h_vap_dual(comps, spec.nc, td, &yd);
            if p == 0 {
                for i in 0..spec.nc { st.k[i] = kd[i].val; st.y[i] = yd[i].val; }
                st.hl = hld.val; st.hv = hvd.val;
            }
            for i in 0..spec.nc { st.dk[p][i] = kd[i].der; st.dy[p][i] = yd[i].der; }
            st.dhl[p] = hld.der; st.dhv[p] = hvd.der;
        }
        cache.push(st);
    }
    cache
}

/// Assemble the full Newton Jacobian from the stage thermo cache.
/// Unknown order per stage: [x_0..x_{nc-2}, T, L, V]; dx_i/dp for a
/// thermo unknown p is +1 (i == p < nc-1), -1 (i == nc-1, p < nc-1),
/// else 0, mirroring x_{nc-1} = 1 - sum in dstate_from_u.
fn assemble_jacobian(spec: &Spec, comps: &[Comp; MAX_COMP], z: &[f64; MAX_COMP], u: &[f64], cache: &[StageThermo]) -> Vec<f64> {
    let _ = comps;
    let m = spec.nc + 2; let n = spec.n; let nu = m * n;
    let b_flow = spec.f - spec.d;
    let mut jac = vec![0.0f64; nu * nu];
    // primal stage state from u
    let mut xs = [[0.0f64; MAX_COMP]; MAX_STAGES];
    let mut ls = [0.0f64; MAX_STAGES]; let mut vs = [0.0f64; MAX_STAGES];
    for j in 0..n {
        let mut sx = 0.0;
        for i in 0..spec.nc - 1 { xs[j][i] = u[j * m + i]; sx += u[j * m + i]; }
        xs[j][spec.nc - 1] = 1.0 - sx;
        ls[j] = u[j * m + spec.nc]; vs[j] = u[j * m + spec.nc + 1];
    }
    let dx = |i: usize, p: usize| -> f64 {
        if p >= spec.nc - 1 { 0.0 } else if i == p { 1.0 } else if i == spec.nc - 1 { -1.0 } else { 0.0 }
    };
    for j in 0..n {
        let base = j * m;
        // ---- M_i rows ----
        for i in 0..spec.nc {
            let row = base + i;
            // lin = L_{j-1} x_{j-1,i}
            if j > 0 {
                for p in 0..spec.nc { jac[row * nu + (j - 1) * m + p] += ls[j - 1] * dx(i, p) / spec.f; }
                jac[row * nu + (j - 1) * m + spec.nc] += xs[j - 1][i] / spec.f;
            }
            // vin = V_{j+1} y_{j+1,i}
            if j + 1 < n {
                for p in 0..spec.nc { jac[row * nu + (j + 1) * m + p] += vs[j + 1] * cache[j + 1].dy[p][i] / spec.f; }
                jac[row * nu + (j + 1) * m + spec.nc + 1] += cache[j + 1].y[i] / spec.f;
            }
            // -(lout + vout), own stage
            let (cl, cv) = if j == 0 && spec.partial_condenser { (1.0, 1.0) }
                else if j == 0 { (1.0, 0.0) }
                else if j == n - 1 { ((if spec.partial_condenser { 1.0 } else { 0.0 }), 1.0) }
                else { (1.0, 1.0) };
            let lcoef = if j == 0 { ls[0] + if spec.partial_condenser { 0.0 } else { spec.d } } else if j == n - 1 && !spec.partial_condenser { b_flow } else { ls[j] };
            for p in 0..spec.nc { jac[row * nu + base + p] -= (lcoef * dx(i, p) + cv * vs[j] * cache[j].dy[p][i]) / spec.f; }
            // L_j derivative: -x_{j,i} when lout carries L_j (cl==1 covers
            // j==0, interior, and partial-condenser last stage; the total-
            // condenser last stage has lout = B * x, cl==0)
            if cl == 1.0 { jac[row * nu + base + spec.nc] -= xs[j][i] / spec.f; }
            if cv == 1.0 { jac[row * nu + base + spec.nc + 1] -= cache[j].y[i] / spec.f; }
        }
        // ---- S row: sum_i y_{j,i} - 1 ----
        let srow = base + spec.nc;
        for p in 0..spec.nc {
            let mut s = 0.0; for i in 0..spec.nc { s += cache[j].dy[p][i]; }
            jac[srow * nu + base + p] += s;
        }
        // ---- E / spec row ----
        let erow = base + spec.nc + 1;
        if j == 0 {
            if spec.partial_condenser { jac[erow * nu + base + spec.nc - 1] += 0.01; }
            else { jac[erow * nu + base + spec.nc + 1] += 1.0 / spec.f; }
        } else if j == n - 1 {
            if spec.partial_condenser {
                jac[erow * nu + spec.nc] += 1.0 / spec.f; // d/d L_0
                jac[erow * nu + spec.nc + 1] -= spec.r / spec.f; // d/d V_0
            } else { jac[erow * nu + base + spec.nc] += 1.0 / spec.f; }
        } else {
            let scale = 1.0 / (spec.f * 3.5e4);
            // + L_{j-1} hL_{j-1}
            for p in 0..spec.nc { jac[erow * nu + (j - 1) * m + p] += ls[j - 1] * cache[j - 1].dhl[p] * scale; }
            jac[erow * nu + (j - 1) * m + spec.nc] += cache[j - 1].hl * scale;
            // + V_{j+1} hV_{j+1}
            for p in 0..spec.nc { jac[erow * nu + (j + 1) * m + p] += vs[j + 1] * cache[j + 1].dhv[p] * scale; }
            jac[erow * nu + (j + 1) * m + spec.nc + 1] += cache[j + 1].hv * scale;
            // + feed enthalpy: F * h_liq(T_j, z), T_j derivative only
            if j == spec.feed_stage {
                let dhdt: f64 = (0..spec.nc).map(|i| z[i] * comps[i].cp).sum();
                jac[erow * nu + base + spec.nc - 1] += spec.f * dhdt * scale;
            }
            // - L_j hL_j - V_j hV_j
            for p in 0..spec.nc { jac[erow * nu + base + p] -= (ls[j] * cache[j].dhl[p] + vs[j] * cache[j].dhv[p]) * scale; }
            jac[erow * nu + base + spec.nc] -= cache[j].hl * scale;
            jac[erow * nu + base + spec.nc + 1] -= cache[j].hv * scale;
        }
    }
    jac
}

// ---- Tier 4: Naphtali-Sandholm Newton polish (AD Jacobian, turn 15) ----
// Unknowns per stage: [x_0..x_{nc-2}, T_j, L_j, V_j] (x_{nc-1} = 1 - sum).
// Dense Gaussian elimination with partial pivoting; damped by step halving
// on ||r||_inf (unclipped-trace damping: no clipping of the iterate beyond
// rejecting steps that leave the physical box).
fn pack(spec: &Spec, st: &State) -> Vec<f64> {
    let m = spec.nc + 2; let mut u = vec![0.0; m * spec.n];
    for j in 0..spec.n {
        for i in 0..spec.nc - 1 { u[j * m + i] = st.x[j][i]; }
        u[j * m + spec.nc - 1] = st.t[j];
        u[j * m + spec.nc] = st.l[j];
        u[j * m + spec.nc + 1] = st.v[j];
    }
    u
}
fn unpack(spec: &Spec, u: &[f64], st: &mut State) -> bool {
    let m = spec.nc + 2;
    for j in 0..spec.n {
        let mut sx = 0.0;
        for i in 0..spec.nc - 1 { st.x[j][i] = u[j * m + i]; sx += u[j * m + i]; }
        st.x[j][spec.nc - 1] = 1.0 - sx;
        st.t[j] = u[j * m + spec.nc - 1];
        st.l[j] = u[j * m + spec.nc];
        st.v[j] = u[j * m + spec.nc + 1];
        if st.t[j] < -50.0 || st.t[j] > 300.0 { return false; }
        for i in 0..spec.nc { if st.x[j][i] < -0.5 || st.x[j][i] > 1.5 { return false; } }
        if st.l[j] < -50.0 || st.l[j] > 5000.0 || st.v[j] < -50.0 || st.v[j] > 5000.0 { return false; }
    }
    true
}
fn solve_dense(a: &mut [f64], nu: usize) -> Option<Vec<f64>> {
    solve_dense_banded(a, nu, nu)
}

// Band-limited Gaussian elimination with partial pivoting on an augmented
// [nu x (nu+1)] matrix (turn 18 optimisation). The caller guarantees the
// matrix is zero outside scalar bandwidth `bw` on each side (the MESH
// Jacobian is block-tridiagonal with block size m = nc + 2, so bw = 2m - 1,
// plus one border row). Partial pivoting only selects rows within the lower
// band (entries below it are zero), so a pivot row's nonzeros extend at most
// to column col + 2*bw; elimination and back-substitution skip columns past
// col + 2*bw + 2, where every entry is exactly zero and every update would
// subtract f * 0. The augmented RHS column (index nu) is always updated.
// Passing bw >= nu reproduces the original dense algorithm exactly.
fn solve_dense_banded(a: &mut [f64], nu: usize, bw: usize) -> Option<Vec<f64>> {
    let reach = 2 * bw + 2;
    // A pivot swap from beyond the band (the partial-condenser border row
    // carries stage-0 entries and can win the pivot search for stage-0
    // columns, turn 18) gives that pivot row full-width extent; from the
    // first far swap onward the elimination and back-substitution run at
    // full width, exactly as the dense algorithm.
    let mut full = bw >= nu;
    for col in 0..nu {
        let mut piv = col; let mut best = a[col * (nu + 1) + col].abs();
        for row in col + 1..nu { let v = a[row * (nu + 1) + col].abs(); if v > best { best = v; piv = row; } }
        if best < 1e-14 { return None; }
        if piv > col + bw { full = true; }
        if piv != col { for k in col..=nu { a.swap(col * (nu + 1) + k, piv * (nu + 1) + k); } }
        let d = a[col * (nu + 1) + col];
        let k_hi = if full { nu - 1 } else { (col + reach).min(nu - 1) };
        for row in col + 1..nu {
            let f = a[row * (nu + 1) + col] / d;
            if f != 0.0 {
                for k in col..=k_hi { let idx = row * (nu + 1) + k; let sub = f * a[col * (nu + 1) + k]; a[idx] -= sub; }
                let idx = row * (nu + 1) + nu; let sub = f * a[col * (nu + 1) + nu]; a[idx] -= sub;
            }
        }
    }
    let mut du = vec![0.0f64; nu];
    for i in (0..nu).rev() {
        let mut ssum = a[i * (nu + 1) + nu];
        let k_hi = if full { nu - 1 } else { (i + reach).min(nu - 1) };
        for k in i + 1..=k_hi { ssum -= a[i * (nu + 1) + k] * du[k]; }
        du[i] = ssum / a[i * (nu + 1) + i];
    }
    Some(du)
}

fn newton_polish(spec: &Spec, comps: &[Comp; MAX_COMP], z: &[f64; MAX_COMP], st: &mut State, max_iter: usize) -> f64 {
    let m = spec.nc + 2; let nu = m * spec.n;
    let mut u = pack(spec, st);
    let mut r = resid_vec(spec, comps, z, st);
    let mut rmax = r.iter().fold(0.0f64, |a, &v| a.max(v.abs()));
    let mut trial = State { t: [0.0; MAX_STAGES], x: [[0.0; MAX_COMP]; MAX_STAGES], l: [0.0; MAX_STAGES], v: [0.0; MAX_STAGES] };
    // Adaptive Levenberg-Marquardt shift (turn 16): lambda decays toward 0 on
    // accepted steps (recovering exact-Newton quadratic convergence) and grows
    // x10 on rejected steps, so a singular or near-singular exact-AD Jacobian
    // direction is regularised instead of aborting the polish on a zero pivot
    // (the pre-turn-16 solver broke out of the iteration when a pivot fell
    // below 1e-13, which FD Jacobian noise had previously masked).
    let mut lambda = 1e-3f64;
    for _ in 0..max_iter {
        if rmax < 1e-11 { break; }
        // AD Jacobian: seed unknown c (stage s = c / m); only residual
        // stages s-1, s, s+1 depend on it (3-stage stencil), so only those
        // rows are evaluated - exact derivatives, O(N*m) stage evaluations.
        // One non-local exception: for a partial condenser the last stage's
        // spec row (L_0 - R*V_0)/F depends on the stage-0 unknowns, so for
        // stage-0 columns that row is filled explicitly; without it the row
        // is identically zero in the assembled Jacobian (structural
        // singularity found in turn 16).
        // Turn 19: Jacobian assembled from the stage-local thermo
        // derivative cache (one thermo evaluation set per stage per
        // iteration) plus exact analytical L/V derivatives; the
        // partial-condenser spec row's stage-0 dependence is written
        // directly by assemble_jacobian. Parity with the per-column
        // Dual assembly is covered by ad_jacobian_matches_fd (the FD
        // reference is independent of both assemblies).
        let cache = stage_thermo_cache(spec, comps, &u);
        let jac = assemble_jacobian(spec, comps, z, &u, &cache);
        // Marquardt column scaling for the LM diagonal shift.
        let mut colnorm = vec![0.0f64; nu];
        for c in 0..nu { let mut s2 = 0.0; for row in 0..nu { s2 += jac[row * nu + c] * jac[row * nu + c]; } colnorm[c] = s2.sqrt().max(1e-12); }
        let mut accepted = false;
        for _try in 0..7 {
            // Solve (J + lambda * diag(colnorm)) du = -r.
            let mut a = vec![0.0f64; nu * (nu + 1)];
            for row in 0..nu { for c in 0..nu { a[row * (nu + 1) + c] = jac[row * nu + c]; } a[row * (nu + 1) + row] += lambda * colnorm[row]; a[row * (nu + 1) + nu] = -r[row]; }
            let du = match solve_dense_banded(&mut a, nu, 2 * m - 1) { Some(d) => d, None => { lambda *= 10.0; continue; } };
            // damped step: halving on ||r||_inf
            let mut alpha = 1.0f64; let mut improved = false;
            for _ls in 0..24 {
                let un: Vec<f64> = u.iter().zip(du.iter()).map(|(a_, d_)| a_ + alpha * d_).collect();
                if unpack(spec, &un, &mut trial) {
                    let rn = resid_vec(spec, comps, z, &trial);
                    let rmn = rn.iter().fold(0.0f64, |a_, &v| a_.max(v.abs()));
                    if rmn < rmax { u = un; r = rn; rmax = rmn; improved = true; break; }
                }
                alpha *= 0.5;
            }
            if improved { accepted = true; lambda = (lambda * 0.3).max(1e-12); break; }
            lambda *= 10.0;
            if lambda > 1e7 { break; }
        }
        if !accepted { break; }
    }
    if unpack(spec, &u, st) { mesh_residual(spec, comps, z, st) } else { rmax }
}

fn anchor_init(spec: &Spec, comps: &[Comp; MAX_COMP], z: &[f64; MAX_COMP]) -> State {
    // Tier 1: canonical anchor nodes (stage fraction, light-key liquid frac of
    // the NRTL pair / of total lights for T-401 approximated by feed profile),
    // resampled with the feed node aligned to spec.feed_stage.
    let n = spec.n;
    let mut st = State { t: [80.0; MAX_STAGES], x: [[0.0; MAX_COMP]; MAX_STAGES], l: [0.0; MAX_STAGES], v: [0.0; MAX_STAGES] };
    let t_top = if spec.partial_condenser { spec.t_cond_c } else { bubble_t(spec, comps, z) - 25.0 };
    let mut xb = *z; xb[spec.pair.0] *= 0.15; let s: f64 = xb.iter().sum(); for v in xb.iter_mut() { *v /= s; }
    let t_bot = bubble_t(spec, comps, &xb);
    for j in 0..n {
        let frac = j as f64 / (n - 1).max(1) as f64;
        // feed-aligned: compress profile above feed, stretch below
        let ff = spec.feed_stage as f64 / (n - 1).max(1) as f64;
        let g = if frac <= ff { 0.55 * frac / ff.max(1e-9) } else { 0.55 + 0.45 * (frac - ff) / (1.0 - ff).max(1e-9) };
        for i in 0..spec.nc { st.x[j][i] = z[i] * (1.0 - g) + xb[i] * g; }
        let sx: f64 = st.x[j].iter().sum(); for i in 0..spec.nc { st.x[j][i] /= sx; }
        // Turn 21: for a partial condenser the bubble-point temperature of
        // the interpolated composition is far above the true top-stage
        // temperature (the top stage is pinned at T_cond), which put the
        // anchor outside Newton's basin and wasted the whole first polish.
        // Use a linear temperature profile from T_top = T_cond to the
        // bottom bubble point instead.
        st.t[j] = if spec.partial_condenser { t_top + (t_bot - t_top) * frac } else { bubble_t(spec, comps, &st.x[j]) };
    }
    // CMO flows. Turn 21: for a partial condenser the overhead vapour flow
    // V_0 is an output, not spec.d (the nominal split). Estimate it from
    // the feed light key: every non-pair component in the feed leaves in
    // the overhead vapour, and the pair (MeOH/H2O) vapour in equilibrium
    // with the stripped top liquid at T_cond adds on top, so
    // V_0 = F * light_frac / (1 - y_pair(T_cond, x_top)).
    let d_eff = if spec.partial_condenser {
        let (ia, ib) = spec.pair;
        let light_frac: f64 = (0..spec.nc).filter(|&i| i != ia && i != ib).map(|i| z[i]).sum::<f64>();
        let pair_sum = (z[ia] + z[ib]).max(1e-12);
        let mut xtop = [0.0f64; MAX_COMP];
        xtop[ia] = z[ia] / pair_sum; xtop[ib] = z[ib] / pair_sum;
        let mut kk = [0.0f64; MAX_COMP];
        kvals(spec, comps, spec.t_cond_c, &xtop, &mut kk);
        let y_pair = kk[ia] * xtop[ia] + kk[ib] * xtop[ib];
        (spec.f * light_frac / (1.0 - y_pair).max(0.2)).clamp(0.005 * spec.f, 0.5 * spec.f)
    } else { spec.d };
    let l_rect = spec.r * d_eff;
    for j in 0..n {
        st.v[j] = if j == 0 { if spec.partial_condenser { d_eff } else { 0.0 } } else { l_rect + d_eff };
        st.l[j] = if j < spec.feed_stage { l_rect } else { l_rect + spec.f };
        if j == n - 1 { st.l[j] = spec.f - d_eff; }
    }
    if spec.partial_condenser { st.l[0] = l_rect; st.v[0] = d_eff; }
    st
}

fn wang_henke(spec: &Spec, comps: &[Comp; MAX_COMP], z: &[f64; MAX_COMP], st: &mut State, damp: f64, ptc: f64, max_iter: usize) -> (f64, usize) {
    let n = spec.n; let b = spec.f - spec.d;
    let mut resid = mesh_residual(spec, comps, z, st);
    let mut it = 0;
    while it < max_iter {
        it += 1;
        // --- M: component tridiagonals via block_thomas (m=1) ---
        let mut kk = [[0.0f64; MAX_COMP]; MAX_STAGES];
        for j in 0..n { kvals(spec, comps, st.t[j], &st.x[j], &mut kk[j]); }
        let mut new_l = st.l; let mut new_x = st.x;
        for i in 0..spec.nc {
            let (mut a, mut bb, mut c, mut d) = ([0.0f64; MAX_STAGES], [0.0f64; MAX_STAGES], [0.0f64; MAX_STAGES], [0.0f64; MAX_STAGES]);
            for j in 0..n {
                let lj = if j == n - 1 { b } else { st.l[j] };
                let s_ij = if lj > 1e-12 { kk[j][i] * st.v[j] / lj } else { 0.0 };
                a[j] = -1.0; bb[j] = 1.0 + s_ij; c[j] = 0.0; d[j] = 0.0;
                if j + 1 < n {
                    let ln = if j + 1 == n - 1 { b } else { st.l[j + 1] };
                    let s_n = if ln > 1e-12 { kk[j + 1][i] * st.v[j + 1] / ln } else { 0.0 };
                    c[j] = -s_n;
                }
                if j == spec.feed_stage { d[j] = spec.f * z[i]; }
            }
            if spec.partial_condenser { bb[0] = 1.0 + kk[0][i] * spec.d / st.l[0].max(1e-12); }
            else { bb[0] = 1.0 + spec.d / st.l[0].max(1e-12); }
            a[0] = 0.0; c[n - 1] = 0.0;
            let mut sol = [0.0f64; MAX_STAGES];
            if mesh::block_thomas(n, 1, &a[..n], &bb[..n], &c[..n], &d[..n], &mut sol[..n]) != 0 { return (resid, it); }
            for j in 0..n { new_x[j][i] = sol[j]; } // temporarily component liquid flows
        }
        for j in 0..n {
            let lj_new: f64 = (0..spec.nc).map(|i| new_x[j][i].max(0.0)).sum();
            let lj = if j == n - 1 { b } else if lj_new > 1e-9 { lj_new } else { st.l[j] };
            for i in 0..spec.nc { new_x[j][i] = if lj > 1e-12 { new_x[j][i].max(0.0) / lj } else { st.x[j][i] }; }
            let sx: f64 = new_x[j].iter().sum(); if sx > 1e-12 { for i in 0..spec.nc { new_x[j][i] /= sx; } }
            if j < n - 1 { new_l[j] = lj; }
        }
        // --- S: bubble temperatures (condenser T fixed if partial) ---
        let mut new_t = st.t;
        for j in 0..n {
            if j == 0 && spec.partial_condenser { new_t[0] = spec.t_cond_c; }
            else { new_t[j] = bubble_t(spec, comps, &new_x[j]); }
        }
        // --- H: envelope flow update, top-down ---
        let mut y0 = [0.0f64; MAX_COMP]; let mut k0 = [0.0f64; MAX_COMP];
        kvals(spec, comps, new_t[0], &new_x[0], &mut k0);
        for i in 0..spec.nc { y0[i] = k0[i] * new_x[0][i]; }
        let hv1 = if n > 1 { let mut y1 = [0.0f64; MAX_COMP]; let mut k1 = [0.0f64; MAX_COMP]; kvals(spec, comps, new_t[1], &new_x[1], &mut k1); for i in 0..spec.nc { y1[i] = k1[i] * new_x[1][i]; } h_vap(comps, spec.nc, new_t[1], &y1) } else { 0.0 };
        let d_enthalpy = if spec.partial_condenser { spec.d * h_vap(comps, spec.nc, new_t[0], &y0) + new_l[0] * h_liq(comps, spec.nc, new_t[0], &new_x[0]) } else { (new_l[0] + spec.d) * h_liq(comps, spec.nc, new_t[0], &new_x[0]) };
        let q_cond = d_enthalpy - st.v[1.min(n - 1)] * hv1; // uses old V1; duty is an output
        let mut e_top = d_enthalpy - if spec.partial_condenser { 0.0 } else { 0.0 } + q_cond * 0.0 + (d_enthalpy - st.v[1.min(n - 1)] * hv1) * 0.0;
        // E_top for envelope below stage j: products enthalpy out top + Qcond - feeds above
        // Q_r (heat removed) = V1*H1 - top outputs = -q_cond (q_cond = outputs - inputs here)
        e_top = spec.d * (if spec.partial_condenser { h_vap(comps, spec.nc, new_t[0], &y0) } else { h_liq(comps, spec.nc, new_t[0], &new_x[0]) }) - q_cond;
        let mut new_v = st.v;
        let t_feed = bubble_t(spec, comps, z);
        let hf_feed = h_liq(comps, spec.nc, t_feed, z);
        for j in 0..n - 1 {
            let f_above = if spec.feed_stage <= j { spec.f } else { 0.0 };
            let net = spec.d - f_above; // V_{j+1} - L_j
            let e = e_top - if spec.feed_stage <= j { spec.f * hf_feed } else { 0.0 };
            let mut ynext = [0.0f64; MAX_COMP]; let mut kn = [0.0f64; MAX_COMP];
            kvals(spec, comps, new_t[j + 1], &new_x[j + 1], &mut kn);
            for i in 0..spec.nc { ynext[i] = kn[i] * new_x[j + 1][i]; }
            let hv_next = h_vap(comps, spec.nc, new_t[j + 1], &ynext);
            let hl_j = h_liq(comps, spec.nc, new_t[j], &new_x[j]);
            let denom = hv_next - hl_j;
            if denom.abs() > 1.0 {
                let v_raw = (e - net * hl_j) / denom;
                let v_t = st.v[j + 1] + damp * (v_raw - st.v[j + 1]) / (1.0 + ptc);
                new_v[j + 1] = v_t.max(1e-6);
                new_l[j] = (new_v[j + 1] - net).max(1e-6);
            }
        }
        if spec.partial_condenser { new_v[0] = spec.d; new_l[0] = spec.r * spec.d; }
        else { new_v[0] = 0.0; }
        new_l[n - 1] = b;
        // damped state update (Tier-2 trace damping; Tier-3 ptc shrinks flow step)
        for j in 0..n {
            st.t[j] += damp * (new_t[j] - st.t[j]);
            for i in 0..spec.nc { st.x[j][i] += damp * (new_x[j][i] - st.x[j][i]); }
            let sx: f64 = st.x[j].iter().sum(); if sx > 1e-12 { for i in 0..spec.nc { st.x[j][i] /= sx; } }
            if j < n - 1 { st.l[j] += damp * (new_l[j] - st.l[j]); }
            st.v[j] += damp * (new_v[j] - st.v[j]);
        }
        let new_resid = mesh_residual(spec, comps, z, st);
        if new_resid < 1e-10 { resid = new_resid; break; }
        if (resid - new_resid).abs() < 1e-13 && it > 60 { resid = new_resid; break; }
        resid = new_resid;
    }
    (resid, it)
}

fn solve_state(spec: &Spec, comps: &[Comp; MAX_COMP], z: &[f64; MAX_COMP]) -> (State, f64, usize, usize) {
    solve_state_inner(spec, comps, z, true)
}
fn solve_state_inner(spec: &Spec, comps: &[Comp; MAX_COMP], z: &[f64; MAX_COMP], allow_high_r_cont: bool) -> (State, f64, usize, usize) {
    let mut total_it = 0usize;
    // Tier 4 first: Newton polish directly from the Tier-1 anchor.
    // Turn 17: polish cap raised 30/40 -> 80 at every call site. Differential
    // native-vs-wasm32 trace showed the plant-feed T-401 polish trajectory is
    // chaotically sensitive to libm-scale differences (no cfg(wasm32) math
    // exists in src/): native converges in ~11 polish iterations, the wasm32
    // trajectory needs more, and the old cap truncated it at resid 4.64e-5,
    // after which every fallback tier also ended above 1e-8. With cap 80 the
    // wasm32 cmd 3 base case converges to resid_t401 = 2.0e-15 (rc 0).
    let mut st = anchor_init(spec, comps, z);
    // Turn 21: no Wang-Henke warm-start before the first polish. A
    // 10-sweep WH warm-start was tried first and broke plant-feed
    // convergence (plant_t401_grid N=12 R=0.80 resid 59.7, 5 test
    // failures): the WH intermediate state is worse for Newton than
    // the improved anchor, whose linear-T / light-key-flow profile
    // (anchor_init) already enters the basin on the first polish.
    let mut resid = newton_polish(spec, comps, z, &mut st, 80);
    let mut tier = 4usize;
    if resid >= 1e-8 {
        // Tier 1 + 2, then polish again
        // Turn 20: Wang-Henke here is only a pre-conditioner for the Newton
        // polish, not the solver of record. The full 400-iteration cascade
        // dominated the plant-feed T-401 trajectory (~200 ms of the 522 ms
        // cmd3 median): WH moves the anchor state into Newton's basin long
        // before it converges itself, so cap pre-conditioning at 20 sweeps
        // and hand off to the polish. Later tiers keep their full WH budgets
        // as robustness fallbacks if this handoff does not converge.
        let mut st2 = anchor_init(spec, comps, z);
        let (r2, it) = wang_henke(spec, comps, z, &mut st2, 0.7, 0.0, 20);
        total_it += it;
        let r2p = newton_polish(spec, comps, z, &mut st2, 80);
        if r2p < resid { resid = r2p; st = st2; tier = 4; } else if r2 < resid && resid >= 1e-8 { let _ = r2; }
    }
    // Turn 30: N-continuation moved BEFORE Tier 3a/3b and the R-continuation
    // chains. Turn 29 pinpointed the fallthrough at N_T401>=24: the direct
    // polish and Tier 1+2 leave resid>=1e-8 there, and the old order then paid
    // for Tier 3a (600 Wang-Henke sweeps), Tier 3b (2x400 sweeps) and, at the
    // plant T-401 R=2.0, the high-R continuation recursive anchor solve before
    // reaching this block (~1.9-2.3 s/pt vs <=0.4 s/pt at N<=22). The coarse
    // full solve is cheap (~N=12) and its resampled polish either converges
    // here or leaves resid unchanged, in which case every later tier still
    // runs exactly as before as a fallback.
    if resid >= 1e-8 && spec.n > 12 {
        // N-continuation via the full solver at a coarser stage count.
        let mut cs = *spec; cs.n = (spec.n / 2).max(12).min(spec.n - 1);
        cs.feed_stage = ((spec.feed_stage as f64 * cs.n as f64 / spec.n as f64) as usize).clamp(1, cs.n - 2);
        let (stc, rc, itc, _tc) = solve_state(&cs, comps, z);
        total_it += itc;
        if rc < 1e-8 {
            let mut stn = anchor_init(spec, comps, z);
            for j in 0..spec.n {
                let pos = j as f64 * (cs.n - 1) as f64 / (spec.n - 1) as f64;
                let lo = pos.floor() as usize; let hi = (lo + 1).min(cs.n - 1); let fr = pos - lo as f64;
                stn.t[j] = stc.t[lo] * (1.0 - fr) + stc.t[hi] * fr;
                for i in 0..spec.nc { stn.x[j][i] = stc.x[lo][i] * (1.0 - fr) + stc.x[hi][i] * fr; }
                stn.l[j] = stc.l[lo] * (1.0 - fr) + stc.l[hi] * fr;
                stn.v[j] = stc.v[lo] * (1.0 - fr) + stc.v[hi] * fr;
            }
            if spec.partial_condenser { stn.t[0] = spec.t_cond_c; }
            let rn = newton_polish(spec, comps, z, &mut stn, 80);
            if rn < resid { resid = rn; st = stn; tier = 4; }
        }
    }
    if resid >= 1e-8 {
        // Tier 3a: PTC/LM diagonal shift, stronger damping, fresh anchor + polish
        let mut st3 = anchor_init(spec, comps, z);
        let (r3, it3) = wang_henke(spec, comps, z, &mut st3, 0.4, 1.5, 600);
        total_it += it3;
        let r3p = newton_polish(spec, comps, z, &mut st3, 80);
        if r3p < resid { resid = r3p; st = st3; tier = 4; } else if r3 < resid { resid = r3; st = st3; tier = 3; }
    }
    if resid >= 1e-8 && spec.n > 8 {
        // Tier 3b: discrete N-continuation: solve coarse column, resample up + polish
        let mut coarse = *spec; coarse.n = (spec.n / 2).max(4);
        coarse.feed_stage = ((spec.feed_stage as f64 * coarse.n as f64 / spec.n as f64) as usize).clamp(1, coarse.n - 2);
        let mut stc = anchor_init(&coarse, comps, z);
        let (rc, itc) = wang_henke(&coarse, comps, z, &mut stc, 0.7, 0.0, 400);
        total_it += itc;
        if rc < 1e-6 {
            let mut stn = anchor_init(spec, comps, z);
            for j in 0..spec.n {
                let pos = j as f64 * (coarse.n - 1) as f64 / (spec.n - 1) as f64;
                let lo = pos.floor() as usize; let hi = (lo + 1).min(coarse.n - 1); let fr = pos - lo as f64;
                stn.t[j] = stc.t[lo] * (1.0 - fr) + stc.t[hi] * fr;
                for i in 0..spec.nc { stn.x[j][i] = stc.x[lo][i] * (1.0 - fr) + stc.x[hi][i] * fr; }
                stn.l[j] = stc.l[lo] * (1.0 - fr) + stc.l[hi] * fr;
                stn.v[j] = stc.v[lo] * (1.0 - fr) + stc.v[hi] * fr;
            }
            let (rn, itn) = wang_henke(spec, comps, z, &mut stn, 0.7, 0.0, 400);
            total_it += itn;
            let rnp = newton_polish(spec, comps, z, &mut stn, 80);
            if rnp < resid { resid = rnp; st = stn; tier = 4; } else if rn < resid { resid = rn; st = stn; tier = 3; }
        }
    }
    if resid >= 1e-8 && spec.r < 2.0 - 1e-9 {
        // R-continuation (turn 10 fix): the old single step via R=0.80 fails
        // on the plant crude feed (Stream 25), because R=0.80 itself stalls
        // there (resid ~27.8). Anchor instead at R=2.0, which converges on
        // that feed, and step down geometrically: 2.0 -> 1.2 -> 0.8 -> 0.4
        // -> 0.15 -> target R, polishing (and, on stall, Wang-Henke +
        // polishing) at each step from the previous step's state.
        let anchors = [2.0f64, 1.2, 0.8, 0.4, 0.15];
        let mut chain = [0.0f64; 6]; let mut nc_chain = 0usize;
        for &r in &anchors { if r > spec.r + 1e-9 { chain[nc_chain] = r; nc_chain += 1; } }
        chain[nc_chain] = spec.r; nc_chain += 1;
        let mut spec_r = *spec; spec_r.r = chain[0];
        let (mut st_cur, mut r_cur, itr, _tr) = solve_state_inner(&spec_r, comps, z, allow_high_r_cont);
        total_it += itr;
        if r_cur < 1e-8 {
            let mut ok = true;
            for &r_next in &chain[1..nc_chain] {
                let mut spec_n = *spec; spec_n.r = r_next;
                let mut stn = core::mem::replace(&mut st_cur, anchor_init(spec, comps, z));
                // Turn 24: for a total condenser the Newton residual
                // carries no reflux-ratio equation (R enters only the
                // anchor / Wang-Henke flow initialisation, and the
                // condenser duty is a free output), so polishing the
                // previous step's state unchanged is a no-op - its
                // R-independent residual is already < 1e-11 and the
                // state keeps the anchor's L0/D (measured: 1.8003 at
                // every target R). Shift the constant-molar-overflow
                // flows by delta = (r_next - r_prev) * D first, so the
                // polish starts from the new reflux level and
                // re-solves to the R-correct solution member. For a
                // partial condenser the residual does carry the reflux
                // spec ((L0 - R*V0)/F on the last stage), so no shift
                // is needed there.
                if !spec.partial_condenser {
                    let delta = (r_next - chain[chain.iter().position(|&v| v == r_next).unwrap() - 1]) * spec.d;
                    for j in 0..spec.n - 1 { stn.l[j] += delta; }
                    for j in 1..spec.n { stn.v[j] += delta; }
                }
                let mut rn = newton_polish(&spec_n, comps, z, &mut stn, 80);
                if rn >= 1e-8 {
                    let (rw, itw) = wang_henke(&spec_n, comps, z, &mut stn, 0.7, 0.0, 400);
                    total_it += itw;
                    let rp = newton_polish(&spec_n, comps, z, &mut stn, 80);
                    rn = rp.min(rw);
                }
                if rn < 1e-8 { st_cur = stn; r_cur = rn; } else { ok = false; break; }
            }
            if ok && r_cur < resid { resid = r_cur; st = st_cur; tier = 4; }
        }
    }
    if resid >= 1e-8 && allow_high_r_cont && spec.r >= 2.0 - 1e-9 {
        // R-continuation upward (turn 24 fix): the previous form anchored
        // at R=2.0, but on the plant-feed T-402 (binary bottoms feed,
        // D = 0.9985 * bottoms MeOH) R=2.0 itself is the first failing
        // point - the direct tiers plateau at resid ~9e-5 for every
        // R >= 2.0 while R=1.8 converges to ~6e-12 - so an anchor at the
        // failing point could never enter the chain. Anchor instead at
        // R=1.8 (last converging R on that feed) and step geometrically
        // (x1.25) up to the target, polishing from the previous step's
        // state at each step, with a Wang-Henke + polish fallback on a
        // stalled step (same pattern as the chain steps below).
        let mut chain = [0.0f64; 40]; let mut nc_chain = 0usize;
        chain[nc_chain] = 1.8; nc_chain += 1;
        loop {
            let prev = chain[nc_chain - 1];
            if prev >= spec.r - 1e-9 { break; }
            // Turn 26 cost cap: step geometrically x1.25 as documented
            // above (the +0.15 additive form took 11 steps to R=3.4,
            // each paying a full polish and possibly a 400-sweep
            // Wang-Henke fallback; x1.25 takes 3: 1.8 -> 2.25 ->
            // 2.8125 -> target). The additive 0.15 is kept as a floor
            // so low targets still advance.
            // Turn 34: at N>=40 the single 1.8 -> 2.2 step lands on the
            // resid402 plateau (3.6e-6..2.7e-5, Turn 33 isolation: all
            // 101 cmd3 failures are R402=2.2 with N402>=40, 0 failures
            // at N402=30), so large-N targets take finer steps
            // (x1.08, +0.05 floor): 1.8 -> 1.944 -> 2.0995 -> 2.2.
            let (step_mul, step_add) = if spec.n >= 40 { (1.08, 0.05) } else { (1.25, 0.15) };
            let next = (prev * step_mul).max(prev + step_add).min(spec.r);
            chain[nc_chain] = next; nc_chain += 1;
            if next >= spec.r - 1e-9 { break; }
        }
        // Anchor state from the full solver at R=1.8 (its earlier tiers
        // converge there on this feed; a fresh anchor polish does not).
        // The recursive call runs with the high-R continuation disabled
        // so the anchor search cannot re-enter this block.
        let mut spec_r = *spec; spec_r.r = chain[0];
        let (mut st_cur, mut r_cur, it_anchor, _ta) = solve_state_inner(&spec_r, comps, z, false);
        total_it += it_anchor;
        if r_cur < 1e-8 {
            let mut ok = true;
            // Turn 35: stalled-step subdivision. The plant-feed T-402 case
            // captured from probe_t34 (z_meoh=0.998324, F=1759.6 kmol/h,
            // D/F=0.9968, N=50, R=2.2) stalls at resid 5.779e-6 on the
            // x1.08 chain while the synthetic feed (z=0.85, D/F=0.82)
            // converges to 3e-12: a single chain step's CMO flow shift can
            // land outside Newton's basin on the sharp plant split. On a
            // stalled step, keep the previous step's state (copied, not
            // moved) and retry via the interval midpoint, recursively,
            // instead of abandoning the chain.
            let mut cur_r = chain[0];
            let mut pending: Vec<f64> = chain[1..nc_chain].to_vec();
            pending.reverse();
            let mut subdiv = 0usize;
            while let Some(r_next) = pending.pop() {
                let mut spec_n = *spec; spec_n.r = r_next;
                let mut stn = State { t: st_cur.t, x: st_cur.x, l: st_cur.l, v: st_cur.v };
                // Turn 24: for a total condenser the Newton residual
                // carries no reflux-ratio equation (R enters only the
                // anchor / Wang-Henke flow initialisation, and the
                // condenser duty is a free output), so polishing the
                // previous step's state unchanged is a no-op - its
                // R-independent residual is already < 1e-11 and the
                // state keeps the anchor's L0/D (measured: 1.8003 at
                // every target R). Shift the constant-molar-overflow
                // flows by delta = (r_next - r_prev) * D first, so the
                // polish starts from the new reflux level and
                // re-solves to the R-correct solution member. For a
                // partial condenser the residual does carry the reflux
                // spec ((L0 - R*V0)/F on the last stage), so no shift
                // is needed there.
                if !spec.partial_condenser {
                    let delta = (r_next - cur_r) * spec.d;
                    for j in 0..spec.n - 1 { stn.l[j] += delta; }
                    for j in 1..spec.n { stn.v[j] += delta; }
                }
                let mut rn = newton_polish(&spec_n, comps, z, &mut stn, 80);
                if rn >= 1e-8 {
                    // Turn 26 cost cap: the Wang-Henke fallback here is
                    // only a pre-conditioner for the re-polish (same
                    // rationale as the Tier-1+2 handoff cap of 20);
                    // 150 sweeps bounds a stalled chain step's cost
                    // instead of the previous 400.
                    let (rw, itw) = wang_henke(&spec_n, comps, z, &mut stn, 0.7, 0.0, 150);
                    total_it += itw;
                    let rp = newton_polish(&spec_n, comps, z, &mut stn, 80);
                    rn = rp.min(rw);
                }
                if rn < 1e-8 { st_cur = stn; r_cur = rn; cur_r = r_next; }
                else if r_next - cur_r > 0.02 && subdiv < 16 {
                    subdiv += 1;
                    pending.push(r_next);
                    pending.push(0.5 * (cur_r + r_next));
                } else { ok = false; break; }
            }
            if ok && r_cur < resid { resid = r_cur; st = st_cur; tier = 4; }
        }
    }
    (st, resid, total_it, tier)
}

pub fn solve_with_continuation(spec: &Spec, comps: &[Comp; MAX_COMP], z: &[f64; MAX_COMP]) -> Result {
    let (st, resid, total_it, tier) = solve_state(spec, comps, z);
    // duties from final state
    let n = spec.n; let b = spec.f - spec.d;
    let mut y = [[0.0f64; MAX_COMP]; MAX_STAGES]; let mut kk = [[0.0f64; MAX_COMP]; MAX_STAGES];
    for j in 0..n { kvals(spec, comps, st.t[j], &st.x[j], &mut kk[j]); for i in 0..spec.nc { y[j][i] = kk[j][i] * st.x[j][i]; } }
    let (d_out, b_out) = if spec.partial_condenser { (st.v[0], st.l[n - 1]) } else { (spec.d, b) };
    let q_cond = if spec.partial_condenser {
        (st.l[0] * h_liq(comps, spec.nc, st.t[0], &st.x[0]) + d_out * h_vap(comps, spec.nc, st.t[0], &y[0]) - st.v[1] * h_vap(comps, spec.nc, st.t[1], &y[1])) / 3600.0
    } else {
        ((st.l[0] + spec.d) * h_liq(comps, spec.nc, st.t[0], &st.x[0]) - st.v[1] * h_vap(comps, spec.nc, st.t[1], &y[1])) / 3600.0
    };
    let q_reb = (b_out * h_liq(comps, spec.nc, st.t[n - 1], &st.x[n - 1]) + st.v[n - 1] * h_vap(comps, spec.nc, st.t[n - 1], &y[n - 1])
        - st.l[n - 2] * h_liq(comps, spec.nc, st.t[n - 2], &st.x[n - 2])) / 3600.0;
    Result { converged: resid < 1e-8, resid, iters: total_it, tier, t_c: st.t, x: st.x, l: st.l, v: st.v, q_cond_kw: q_cond, q_reb_kw: q_reb }
}

pub fn t402_comps() -> [Comp; MAX_COMP] {
    let mut c = [Comp { ant: [0.0; 3], henry_k: 0.0, cp: 80.0, dhvap: 3.5e4 }; MAX_COMP];
    c[0] = Comp { ant: [5.20409, 1581.341, 239.650], henry_k: 0.0, cp: 81.0, dhvap: 35200.0 }; // MeOH
    c[1] = Comp { ant: [5.11564, 1687.537, 230.170], henry_k: 0.0, cp: 75.0, dhvap: 40650.0 }; // H2O
    c
}
pub fn t402_spec(n: usize, r: f64) -> Spec {
    let nf = ((0.67 * n as f64).round() as usize).clamp(2, n - 1);
    Spec { nc: 2, n, feed_stage: nf - 1, r, f: 100.0, d: 82.0, p_kpa: 500.0, partial_condenser: false, t_cond_c: 0.0, nrtl_binary: true, pair: (0, 1) }
}
pub fn t401_comps() -> [Comp; MAX_COMP] {
    // Order: H2, CO, CO2, CH4, N2, MeOH, H2O, DME
    let mut c = [Comp { ant: [0.0; 3], henry_k: 0.0, cp: 30.0, dhvap: 1.0e3 }; MAX_COMP];
    let henry = [300.0, 200.0, 60.0, 150.0, 250.0];
    for i in 0..5 { c[i].henry_k = henry[i]; }
    c[5] = Comp { ant: [5.20409, 1581.341, 239.650], henry_k: 0.0, cp: 81.0, dhvap: 35200.0 };
    c[6] = Comp { ant: [5.11564, 1687.537, 230.170], henry_k: 0.0, cp: 75.0, dhvap: 40650.0 };
    c[7] = Comp { ant: [4.50, 1100.0, 240.0], henry_k: 0.0, cp: 65.0, dhvap: 21000.0 }; // DME (volatile)
    c
}
pub fn t401_spec(n: usize, r: f64) -> Spec {
    let nf = ((0.40 * n as f64).round() as usize).clamp(2, n - 1);
    Spec { nc: 8, n, feed_stage: nf - 1, r, f: 100.0, d: 4.0, p_kpa: 250.0, partial_condenser: true, t_cond_c: 45.0, nrtl_binary: true, pair: (5, 6) }
}
pub fn t401_feed() -> [f64; MAX_COMP] {
    let mut z = [0.0; MAX_COMP];
    let vals = [0.010, 0.005, 0.020, 0.005, 0.002, 0.800, 0.148, 0.010];
    z[..8].copy_from_slice(&vals); z
}
pub fn t402_feed() -> [f64; MAX_COMP] {
    let mut z = [0.0; MAX_COMP]; z[0] = 0.85; z[1] = 0.15; z
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn ad_jacobian_matches_fd() {
        let _guard = crate::solver_test_guard();
        // At the T-402 anchor state, AD column entries must match a central
        // FD reference to FD accuracy, and stencil-zero entries must be 0.
        let spec = t402_spec(6, 1.60); let comps = t402_comps(); let z = t402_feed();
        let st = anchor_init(&spec, &comps, &z);
        let u = pack(&spec, &st); let m = spec.nc + 2; let nu = m * spec.n;
        let mut trial = st;
        for c in [0usize, 1, 2, 3, m + 1, nu - 1] {
            let mut ud: Vec<Dual> = u.iter().map(|&v| Dual::constant(v)).collect();
            ud[c] = Dual::variable(u[c]);
            let ds = dstate_from_u(&spec, &ud);
            let s_stage = c / m;
            let h = if c % m < spec.nc - 1 { 1e-6 } else { 1e-4 };
            let mut up = u.clone(); up[c] += h; assert!(unpack(&spec, &up, &mut trial));
            let rp = resid_vec(&spec, &comps, &z, &trial);
            let mut um = u.clone(); um[c] -= h; assert!(unpack(&spec, &um, &mut trial));
            let rm = resid_vec(&spec, &comps, &z, &trial);
            for jj in 0..spec.n {
                let rows = resid_stage_dual(&spec, &comps, &z, &ds, jj);
                for q in 0..m {
                    let row = jj * m + q;
                    let fd = (rp[row] - rm[row]) / (2.0 * h);
                    if (jj as i32 - s_stage as i32).abs() <= 1 {
                        assert!((rows[q].der - fd).abs() < 1e-4 * (1.0 + fd.abs()), "c={c} row={row} ad={} fd={}", rows[q].der, fd);
                    } else {
                        assert_eq!(rows[q].der, 0.0, "stencil leak c={c} row={row}");
                    }
                }
            }
        }
    }
    #[test]
    fn cached_jacobian_matches_dual_columns() {
        let _guard = crate::solver_test_guard();
        // Turn 19: the cache-assembled Jacobian must match the per-column
        // Dual assembly entry-for-entry, for both a total-condenser
        // (T-402) and a partial-condenser (T-401, non-local spec row) case.
        for (spec, comps, z) in [
            (t402_spec(6, 1.60), t402_comps(), t402_feed()),
            (t401_spec(12, 0.80), t401_comps(), t401_feed()),
        ] {
            let st = anchor_init(&spec, &comps, &z);
            let u = pack(&spec, &st); let m = spec.nc + 2; let nu = m * spec.n;
            let cache = stage_thermo_cache(&spec, &comps, &u);
            let jac = assemble_jacobian(&spec, &comps, &z, &u, &cache);
            for c in 0..nu {
                let s_stage = c / m;
                let mut ud: Vec<Dual> = u.iter().map(|&v| Dual::constant(v)).collect();
                ud[c] = Dual::variable(u[c]);
                let ds = dstate_from_u(&spec, &ud);
                for jj in 0..spec.n {
                    let rows = resid_stage_dual(&spec, &comps, &z, &ds, jj);
                    for q in 0..m {
                        let want = if (jj as i32 - s_stage as i32).abs() <= 1 || (spec.partial_condenser && s_stage == 0 && jj == spec.n - 1) { rows[q].der } else { 0.0 };
                        let got = jac[(jj * m + q) * nu + c];
                        assert!((got - want).abs() < 1e-9 * (1.0 + want.abs()), "row={} c={} cache={} dual={}", jj * m + q, c, got, want);
                    }
                }
            }
        }
    }
    #[test]
    fn t402_canonical_converges() {
        let _guard = crate::solver_test_guard();
        let spec = t402_spec(30, 1.60); let res = solve_with_continuation(&spec, &t402_comps(), &t402_feed());
        println!("T402 canonical N=30 R=1.60 resid={:.3e} it={} xD={:.4}", res.resid, res.iters, res.x[0][0]);
        assert!(res.resid < 1e-8, "resid={}", res.resid);
    }
    #[test]
    fn t402_r22_large_n_converges() {
        let _guard = crate::solver_test_guard();
        // Turn 34 pin: Turn 33 isolated all 101 cmd3 failures to
        // R402=2.2 with N402>=40 (N=50: 65/65, N=40: 36/53, N=30: 0/201),
        // resid402 plateau 3.6e-6..2.7e-5. Pin N=50 and N=40 at R=2.2.
        for &n in &[40usize, 50] {
            let spec = t402_spec(n, 2.20); let res = solve_with_continuation(&spec, &t402_comps(), &t402_feed());
            println!("T402 pin N={} R=2.20 resid={:.3e} it={}", n, res.resid, res.iters);
            assert!(res.resid < 1e-8, "T402 N={} R=2.20 resid={}", n, res.resid);
        }
    }
    #[test]
    fn t402_boundary_grid_converges() {
        let _guard = crate::solver_test_guard();
        for &n in &[6usize, 15, 30, 60, 100] { for &r in &[0.30f64, 1.60, 5.00] {
            let spec = t402_spec(n, r); let res = solve_with_continuation(&spec, &t402_comps(), &t402_feed());
            println!("T402 N={} R={:.2} resid={:.3e}", n, r, res.resid);
            assert!(res.resid < 1e-8, "T402 N={} R={} resid={}", n, r, res.resid);
        } }
    }
    #[test]
    fn t401_canonical_converges() {
        let _guard = crate::solver_test_guard();
        let spec = t401_spec(12, 0.80); let res = solve_with_continuation(&spec, &t401_comps(), &t401_feed());
        println!("T401 canonical N=12 R=0.80 resid={:.3e} it={} T1={:.2} D={:.3} L1={:.3}", res.resid, res.iters, res.t_c[0], res.v[0], res.l[0]);
        assert!(res.resid < 1e-8, "resid={}", res.resid);
        assert!((res.t_c[0] - 45.0).abs() < 1e-6, "T_cond={}", res.t_c[0]);
        assert!((res.l[0] - 0.80 * res.v[0]).abs() / 100.0 < 1e-8, "reflux spec");
    }
    #[test]
    fn t401_boundary_grid_converges() {
        let _guard = crate::solver_test_guard();
        for &n in &[4usize, 12, 25, 40] { for &r in &[0.05f64, 0.80, 5.00] {
            let spec = t401_spec(n, r); let res = solve_with_continuation(&spec, &t401_comps(), &t401_feed());
            println!("T401 N={} R={:.2} resid={:.3e} D={:.3}", n, r, res.resid, res.v[0]);
            assert!(res.resid < 1e-8, "T401 N={} R={} resid={}", n, r, res.resid);
        } }
    }
}

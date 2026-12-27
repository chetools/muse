//! Standalone reactor models: R-401 primary reformer (equilibrium),
//! R-402 autothermal reformer (adiabatic equilibrium), and R-403
//! methanol converter (1D cooled plug-flow reactor, PFR).
//!
//! These models are standalone: they are not wired into the
//! equation-oriented plant solver, and they add no rows to its
//! Jacobian. All three are generic over the crate [`Scalar`] type, so
//! they evaluate at plain `f64` values or carry one forward-mode
//! automatic-differentiation derivative seed (`Dual`).
//!
//! Units in this module: molar flows `n_i` in mol/s, temperature in
//! kelvin (K) unless a name says `_c`, pressure in bar, heat duty in
//! J/s (W), length in m. Species order is the crate order in
//! [`super::SPECIES`]: H2, CO, CO2, CH4, N2, O2, H2O, CH3OH (indices
//! [`super::H2`] and so on). `R` is the gas constant in J/(mol K).
//! `xi` denotes a reaction extent in mol/s. `Q` denotes a heat duty
//! in J/s, positive when heat flows into the reacting gas.

use super::{at_f64, at_scalar, Scalar, CP_J_MOL_K, NC, NU2};
use super::{CH4, CO, CO2, H2, H2O, MEOH, O2};

/// Gas constant used by this module's kinetics and equilibrium
/// correlations, `R` = 8.31446 J/(mol K) (locked basis, 2026-12-27).
pub const R_GAS_J_MOL_K: f64 = 8.31446;

/// Standard molar enthalpy of formation at 298.15 K, J/mol, gas
/// phase, in crate species order (standard textbook values):
/// H2 0, CO -110530, CO2 -393510, CH4 -74850, N2 0, O2 0,
/// H2O -241826, CH3OH -200660.
pub const HF_J_MOL: [f64; NC] = [
    0.0, -110_530.0, -393_510.0, -74_850.0, 0.0, 0.0, -241_826.0, -200_660.0,
];

/// Absolute molar enthalpy of species `i` at temperature `t_k` (K),
/// J/mol: formation enthalpy plus the crate sensible enthalpy
/// (constant heat capacity from [`CP_J_MOL_K`], 298.15 K reference).
pub fn species_enthalpy_j_mol<S: Scalar>(i: usize, t_k: S) -> S {
    S::c(at_f64(&HF_J_MOL, i)) + super::molar_enthalpy_j_mol(i, t_k)
}

/// Total enthalpy flow, J/s, of molar flows `n` (mol/s) at
/// temperature `t_k` (K), on the absolute (formation) basis of
/// [`species_enthalpy_j_mol`].
pub fn total_enthalpy_j_s<S: Scalar>(n: &[S; NC], t_k: S) -> S {
    let mut h = S::c(0.0);
    for i in 0..NC {
        h = h + at_scalar(n, i) * species_enthalpy_j_mol(i, t_k);
    }
    h
}

// ---------------------------------------------------------------------------
// Equilibrium chemistry shared by R-401 and R-402: steam methane
// reforming (SMR), CH4 + H2O -> CO + 3 H2, and the water-gas shift
// (WGS), CO + H2O -> CO2 + H2. Equilibrium constants use the
// constant-enthalpy van 't Hoff form ln K = -dH/(R T) + dS/R, with
// reaction enthalpy dH in J/mol and reaction entropy dS in
// J/(mol K) from the formation enthalpies above and standard molar
// entropies: SMR dH = +206100, dS = +214.7; WGS dH = -41200,
// dS = -42.0. The standard-state pressure is 1 bar.
// ---------------------------------------------------------------------------

/// Stoichiometric coefficients of SMR, per species, crate order.
pub const NU_SMR: [f64; NC] = [3.0, 1.0, 0.0, -1.0, 0.0, 0.0, -1.0, 0.0];
/// Stoichiometric coefficients of WGS, per species, crate order.
pub const NU_WGS: [f64; NC] = [1.0, -1.0, 1.0, 0.0, 0.0, 0.0, -1.0, 0.0];
/// Stoichiometric coefficients of the reverse WGS (RWGS),
/// CO2 + H2 -> CO + H2O, per species, crate order.
pub const NU_RWGS: [f64; NC] = [-1.0, 1.0, -1.0, 0.0, 0.0, 0.0, 1.0, 0.0];

/// Reaction enthalpy of SMR, J/mol.
pub const DH_SMR_J_MOL: f64 = 206_100.0;
/// Reaction enthalpy of WGS, J/mol.
pub const DH_WGS_J_MOL: f64 = -41_200.0;

/// Natural logarithm of the SMR equilibrium constant (dimensionless,
/// 1 bar standard state; the reaction changes mole number by +2, so
/// the mole-fraction quotient carries a factor P^2, P in bar).
pub fn ln_k_smr<S: Scalar>(t_k: S) -> S {
    S::c(-DH_SMR_J_MOL / R_GAS_J_MOL_K) / t_k + S::c(214.7 / R_GAS_J_MOL_K)
}

/// Natural logarithm of the WGS equilibrium constant (dimensionless;
/// mole number change is zero, so no pressure factor).
pub fn ln_k_wgs<S: Scalar>(t_k: S) -> S {
    S::c(-DH_WGS_J_MOL / R_GAS_J_MOL_K) / t_k + S::c(-42.0 / R_GAS_J_MOL_K)
}

/// Composition (mol/s) after extents `xi_smr` and `xi_wgs` (mol/s)
/// act on inlet flows `n_in` (mol/s).
fn apply_extents<S: Scalar>(n_in: &[S; NC], xi_smr: S, xi_wgs: S) -> [S; NC] {
    let mut n = [S::c(0.0); NC];
    for i in 0..NC {
        if let Some(slot) = n.get_mut(i) {
            *slot = at_scalar(n_in, i)
                + S::c(at_f64(&NU_SMR, i)) * xi_smr
                + S::c(at_f64(&NU_WGS, i)) * xi_wgs;
        }
    }
    n
}

/// Logarithmic equilibrium residuals (dimensionless) of SMR and WGS
/// at temperature `t_k` (K) and pressure `p_bar` (bar), returned as
/// the pair (SMR residual, WGS residual). Species flows are floored
/// at 1e-12 mol/s inside the quotients so the logarithms stay finite
/// during iteration.
fn eq_residuals<S: Scalar>(n_in: &[S; NC], xi_smr: S, xi_wgs: S, t_k: S, p_bar: S) -> (S, S) {
    let n = apply_extents(n_in, xi_smr, xi_wgs);
    let mut n_tot = S::c(0.0);
    for i in 0..NC {
        n_tot = n_tot + at_scalar(&n, i);
    }
    let floor = S::c(1e-12);
    let n_h2 = at_scalar(&n, H2).max(floor);
    let n_co = at_scalar(&n, CO).max(floor);
    let n_co2 = at_scalar(&n, CO2).max(floor);
    let n_ch4 = at_scalar(&n, CH4).max(floor);
    let n_h2o = at_scalar(&n, H2O).max(floor);
    let q_smr = n_co * n_h2.powi(3) / (n_ch4 * n_h2o * n_tot * n_tot) * p_bar.powi(2);
    let q_wgs = n_co2 * n_h2 / (n_co * n_h2o);
    (q_smr.ln() - ln_k_smr(t_k), q_wgs.ln() - ln_k_wgs(t_k))
}

/// Newton iteration for the SMR + WGS extents at fixed temperature.
/// The Jacobian is a plain f64 finite-difference matrix on values;
/// the Newton step itself is applied to the `Scalar` residuals, so a
/// `Dual` seed carried by the inputs propagates through the solve.
fn solve_eq_extents<S: Scalar>(
    n_in: &[S; NC],
    t_k: S,
    p_bar: S,
    xi_init: (f64, f64),
) -> (S, S) {
    let xi1_max = at_scalar(n_in, CH4)
        .val()
        .min(at_scalar(n_in, H2O).val())
        .max(1e-9);
    let tot_in: f64 = (0..NC).map(|i| at_scalar(n_in, i).val()).sum();
    let xi2_lim = tot_in.abs().max(1.0);
    let (mut xi1, mut xi2) = (S::c(xi_init.0), S::c(xi_init.1));
    for _ in 0..80 {
        let (r1, r2) = eq_residuals(n_in, xi1, xi2, t_k, p_bar);
        if r1.val().abs() < 1e-12 && r2.val().abs() < 1e-12 {
            break;
        }
        let h1 = 1e-4 * (1.0 + xi1.val().abs());
        let h2 = 1e-4 * (1.0 + xi2.val().abs());
        let (q1, q2) = eq_residuals(
            n_in,
            S::c(xi1.val() + h1),
            S::c(xi2.val()),
            S::c(t_k.val()),
            S::c(p_bar.val()),
        );
        let (w1, w2) = eq_residuals(
            n_in,
            S::c(xi1.val()),
            S::c(xi2.val() + h2),
            S::c(t_k.val()),
            S::c(p_bar.val()),
        );
        let j11 = (q1.val() - r1.val()) / h1;
        let j21 = (q2.val() - r2.val()) / h1;
        let j12 = (w1.val() - r1.val()) / h2;
        let j22 = (w2.val() - r2.val()) / h2;
        let det = j11 * j22 - j12 * j21;
        if det == 0.0 {
            break;
        }
        let s1 = (S::c(j22) * r1 - S::c(j12) * r2) / S::c(det);
        let s2 = (S::c(-j21) * r1 + S::c(j11) * r2) / S::c(det);
        xi1 = (xi1 - s1).clamp(0.0, xi1_max);
        xi2 = (xi2 - s2).clamp(-xi2_lim, xi2_lim);
    }
    (xi1, xi2)
}

// ---------------------------------------------------------------------------
// R-401 primary reformer: equilibrium at the specified outlet
// temperature (optionally reduced by an approach temperature).
// ---------------------------------------------------------------------------

/// Output of [`solve_r401_eq`]: outlet molar flows `n_out` (mol/s),
/// furnace-side heat duty `q_j_s` (J/s, positive into the gas), and
/// the SMR and WGS extents `xi_smr`, `xi_wgs` (mol/s).
pub struct R401Out<S> {
    pub n_out: [S; NC],
    pub q_j_s: S,
    pub xi_smr: S,
    pub xi_wgs: S,
}

/// R-401 equilibrium at outlet temperature `t_out_k` (K) and pressure
/// `p_bar` (bar), with equilibrium evaluated at
/// `t_out_k - delta_t_approach_k` (approach in K, 0 for true
/// equilibrium at the outlet temperature). Inlet flows `n_in`
/// (mol/s) enter at `t_in_k` (K). The duty is the total enthalpy
/// rise of the gas from inlet state to outlet state, on the absolute
/// basis of [`total_enthalpy_j_s`].
pub fn solve_r401_eq<S: Scalar>(
    n_in: &[S; NC],
    t_in_k: S,
    t_out_k: S,
    p_bar: S,
    delta_t_approach_k: f64,
) -> R401Out<S> {
    let t_eq = t_out_k - S::c(delta_t_approach_k);
    let xi1_init =
        0.25 * at_scalar(n_in, CH4).val().min(at_scalar(n_in, H2O).val()).max(0.0);
    let (xi_smr, xi_wgs) = solve_eq_extents(n_in, t_eq, p_bar, (xi1_init, 0.0));
    let n_out = apply_extents(n_in, xi_smr, xi_wgs);
    let q = total_enthalpy_j_s(&n_out, t_out_k) - total_enthalpy_j_s(n_in, t_in_k);
    R401Out { n_out, q_j_s: q, xi_smr, xi_wgs }
}

// ---------------------------------------------------------------------------
// R-402 autothermal reformer: adiabatic equilibrium. Oxygen is first
// consumed completely (hydrogen oxidation, then methane oxidation
// for any remainder), then SMR + WGS equilibrium is solved together
// with the adiabatic constraint H_out = H_in.
// ---------------------------------------------------------------------------

/// Output of [`solve_r402_atr_eq`]: outlet molar flows `n_out`
/// (mol/s), adiabatic outlet temperature `t_out_k` (K), and the SMR
/// and WGS extents (mol/s).
pub struct R402Out<S> {
    pub n_out: [S; NC],
    pub t_out_k: S,
    pub xi_smr: S,
    pub xi_wgs: S,
}

/// Add `delta` (mol/s, a plain f64 amount) to species `i` of `n`.
fn add_flow<S: Scalar>(n: &mut [S; NC], i: usize, delta: f64) {
    if let Some(slot) = n.get_mut(i) {
        *slot = *slot + S::c(delta);
    }
}

/// Apply complete oxygen consumption to `n_in`: hydrogen oxidation
/// H2 + 0.5 O2 -> H2O up to the available hydrogen, then methane
/// oxidation CH4 + 2 O2 -> CO2 + 2 H2O for any oxygen remainder.
fn consume_oxygen<S: Scalar>(n_in: &[S; NC]) -> [S; NC] {
    let mut n = *n_in;
    let o2 = at_scalar(&n, O2).val();
    if o2 <= 0.0 {
        return n;
    }
    let xi_h2 = (2.0 * o2).min(at_scalar(&n, H2).val().max(0.0));
    add_flow(&mut n, H2, -xi_h2);
    add_flow(&mut n, O2, -0.5 * xi_h2);
    add_flow(&mut n, H2O, xi_h2);
    let o2_left = at_scalar(&n, O2).val();
    if o2_left > 1e-12 {
        let xi_ch4 = (0.5 * o2_left).min(at_scalar(&n, CH4).val().max(0.0));
        add_flow(&mut n, CH4, -xi_ch4);
        add_flow(&mut n, O2, -2.0 * xi_ch4);
        add_flow(&mut n, CO2, xi_ch4);
        add_flow(&mut n, H2O, 2.0 * xi_ch4);
    }
    n
}

/// The three R-402 residuals (SMR, WGS, scaled enthalpy) at extents
/// `(xi1, xi2)` and temperature `t_k`, for the post-oxidation feed
/// `n_pre`, against inlet enthalpy `h_in` scaled by `h_scale`.
fn r402_residuals<S: Scalar>(
    n_pre: &[S; NC],
    xi1: S,
    xi2: S,
    t_k: S,
    p_bar: S,
    h_in: S,
    h_scale: f64,
) -> (S, S, S) {
    let (r1, r2) = eq_residuals(n_pre, xi1, xi2, t_k, p_bar);
    let n_out = apply_extents(n_pre, xi1, xi2);
    let r3 = (total_enthalpy_j_s(&n_out, t_k) - h_in) / S::c(h_scale);
    (r1, r2, r3)
}

/// R-402 adiabatic equilibrium for a premixed feed `n_in` (mol/s) at
/// `t_in_k` (K) and pressure `p_bar` (bar): the R-401 effluent, the
/// bypass natural gas and the oxygen, already combined by the
/// caller. Unknowns are the SMR extent, the WGS extent and the
/// outlet temperature, closed by the two equilibrium residuals and
/// the adiabatic enthalpy balance.
pub fn solve_r402_atr_eq<S: Scalar>(n_in: &[S; NC], t_in_k: S, p_bar: S) -> R402Out<S> {
    let h_in = total_enthalpy_j_s(n_in, t_in_k);
    let h_scale = h_in.val().abs().max(1.0);
    let n_pre = consume_oxygen(n_in);
    let xi1_max = at_scalar(&n_pre, CH4).val().max(1e-9);
    let (mut xi1, mut xi2) = (
        S::c(0.1 * at_scalar(&n_pre, CH4).val().max(0.0)),
        S::c(0.0),
    );
    let mut t = t_in_k + S::c(300.0);
    for _ in 0..80 {
        let (r1, r2, r3) = r402_residuals(&n_pre, xi1, xi2, t, p_bar, h_in, h_scale);
        if r1.val().abs() < 1e-12 && r2.val().abs() < 1e-12 && r3.val().abs() < 1e-12 {
            break;
        }
        let (rv1, rv2, rv3) = (r1.val(), r2.val(), r3.val());
        let (x1v, x2v, tv) = (xi1.val(), xi2.val(), t.val());
        let h_x1 = 1e-4 * (1.0 + x1v.abs());
        let h_x2 = 1e-4 * (1.0 + x2v.abs());
        let h_t = 0.05;
        let col = |which: usize| -> (f64, f64, f64) {
            let (px1, px2, pt) = match which {
                0 => (x1v + h_x1, x2v, tv),
                1 => (x1v, x2v + h_x2, tv),
                _ => (x1v, x2v, tv + h_t),
            };
            let hh = match which {
                0 => h_x1,
                1 => h_x2,
                _ => h_t,
            };
            let (a, b, c) = r402_residuals(
                &n_pre,
                S::c(px1),
                S::c(px2),
                S::c(pt),
                S::c(p_bar.val()),
                S::c(h_in.val()),
                h_scale,
            );
            (
                (a.val() - rv1) / hh,
                (b.val() - rv2) / hh,
                (c.val() - rv3) / hh,
            )
        };
        let (a, d, g) = col(0);
        let (b, e, h) = col(1);
        let (c, f, i) = col(2);
        let det = a * (e * i - f * h) - b * (d * i - f * g) + c * (d * h - e * g);
        if det == 0.0 {
            break;
        }
        let (i11, i12, i13) = (
            (e * i - f * h) / det,
            (c * h - b * i) / det,
            (b * f - c * e) / det,
        );
        let (i21, i22, i23) = (
            (f * g - d * i) / det,
            (a * i - c * g) / det,
            (c * d - a * f) / det,
        );
        let (i31, i32, i33) = (
            (d * h - e * g) / det,
            (b * g - a * h) / det,
            (a * e - b * d) / det,
        );
        let s1 = S::c(i11) * r1 + S::c(i12) * r2 + S::c(i13) * r3;
        let s2 = S::c(i21) * r1 + S::c(i22) * r2 + S::c(i23) * r3;
        let s3 = S::c(i31) * r1 + S::c(i32) * r2 + S::c(i33) * r3;
        // Damping: no step may move T by more than 150 K or an
        // extent by more than half the feed scale, which keeps the
        // iterates inside the region where the floored logarithmic
        // residuals stay representative (an undamped step can drive
        // CO2 negative through the WGS extent and diverge).
        let mut damp = 1.0f64;
        if s3.val().abs() > 150.0 {
            damp = damp.min(150.0 / s3.val().abs());
        }
        if s1.val().abs() > 0.5 * xi1_max {
            damp = damp.min(0.5 * xi1_max / s1.val().abs());
        }
        let xi2_step_lim = 0.5 * (at_scalar(&n_pre, CO2).val() + at_scalar(&n_pre, CO).val() + xi1_max);
        if s2.val().abs() > xi2_step_lim {
            damp = damp.min(xi2_step_lim / s2.val().abs());
        }
        let d = S::c(damp);
        xi1 = (xi1 - s1 * d).clamp(0.0, xi1_max);
        // WGS extent bounds from the post-oxidation composition:
        // reverse WGS cannot consume more CO2 than is present, and
        // forward WGS cannot consume more CO than SMR has produced.
        let xi2_lo = -at_scalar(&n_pre, CO2).val().max(0.0);
        let xi2_hi = at_scalar(&n_pre, CO).val() + xi1.val();
        xi2 = (xi2 - s2 * d).clamp(xi2_lo, xi2_hi.max(0.0));
        t = t - s3 * d;
    }
    let n_out = apply_extents(&n_pre, xi1, xi2);
    R402Out { n_out, t_out_k: t, xi_smr: xi1, xi_wgs: xi2 }
}

// ---------------------------------------------------------------------------
// R-403 methanol converter: 1D cooled PFR, Vanden Bussche & Froment
// (1996) LHHW kinetics, Lurgi boiling-water geometry (locked basis).
// ---------------------------------------------------------------------------

/// Reaction enthalpy of CO2 hydrogenation (reaction 1), J/mol.
pub const DH_R1_J_MOL: f64 = -49_500.0;
/// Reaction enthalpy of the RWGS (reaction 2), J/mol.
pub const DH_R2_J_MOL: f64 = 41_160.0;

/// R-403 geometry and heat-transfer basis: tube count `n_tubes`
/// (dimensionless), tube inside diameter `d_i_m` (m), tube length
/// `l_m` (m), catalyst bulk density `rho_b_kg_m3` (kg/m^3), overall
/// heat-transfer coefficient `u_w_m2_k` (W/(m^2 K)).
pub struct R403Geom {
    pub n_tubes: f64,
    pub d_i_m: f64,
    pub l_m: f64,
    pub rho_b_kg_m3: f64,
    pub u_w_m2_k: f64,
}

/// Locked R-403 base geometry (user direction, 2026-12-27):
/// 3000 tubes, 0.038 m inside diameter, 7.0 m long, catalyst bulk
/// density 1190 kg/m^3, overall coefficient 400 W/(m^2 K).
pub const R403_BASE_GEOM: R403Geom = R403Geom {
    n_tubes: 3000.0,
    d_i_m: 0.038,
    l_m: 7.0,
    rho_b_kg_m3: 1190.0,
    u_w_m2_k: 400.0,
};

/// Number of fixed RK4 steps along the bed (mandated discretisation).
pub const R403_N_STEPS: usize = 50;

/// Vanden Bussche & Froment (1996) rate constants at temperature
/// `t_k` (K), partial pressures in bar, rates in mol/(kg_cat s):
/// returns `(k1, k2, k3, k4, k5, k_e1, k_e2)` where `k1` is the
/// hydrogen adsorption constant (bar^-0.5), `k2` the water
/// adsorption constant (bar^-1), `k3` the dimensionless
/// water/hydrogen site-blocking constant, `k4` the methanol rate
/// constant (mol/(kg_cat s bar^2)), `k5` the RWGS rate constant
/// (mol/(kg_cat s bar)), and `k_e1`, `k_e2` the equilibrium
/// constants of CO2 hydrogenation and of the RWGS (bar^-2 and
/// dimensionless respectively), from
/// log10(k_e1) = 3066/T - 10.592 and log10(k_e2) = -2073/T + 2.029.
pub fn vbf_constants<S: Scalar>(t_k: S) -> (S, S, S, S, S, S, S) {
    let rt = S::c(R_GAS_J_MOL_K) * t_k;
    let k1 = S::c(0.499) * (S::c(17197.0) / rt).exp();
    let k2 = S::c(6.62e-11) * (S::c(124119.0) / rt).exp();
    let k3 = S::c(3453.38);
    let k4 = S::c(1.07) * (S::c(36696.0) / rt).exp();
    let k5 = S::c(1.22e10) * (S::c(-94765.0) / rt).exp();
    let ln10 = S::c(core::f64::consts::LN_10);
    let k_e1 = ((S::c(3066.0) / t_k - S::c(10.592)) * ln10).exp();
    let k_e2 = ((S::c(-2073.0) / t_k + S::c(2.029)) * ln10).exp();
    (k1, k2, k3, k4, k5, k_e1, k_e2)
}

/// Vanden Bussche & Froment (1996) LHHW rates `(r1, r2)` in
/// mol/(kg_cat s) at molar flows `n` (mol/s), temperature `t_k` (K)
/// and pressure `p_bar` (bar): `r1` for CO2 + 3 H2 -> CH3OH + H2O
/// and `r2` for the RWGS CO2 + H2 -> CO + H2O, with
/// DEN = 1 + k3 (p_H2O/p_H2) + k1 sqrt(p_H2) + k2 p_H2O,
/// r1 = k4 p_CO2 p_H2 (1 - (p_MeOH p_H2O)/(K_E1 p_CO2 p_H2^3)) / DEN^3,
/// r2 = k5 p_CO2 (1 - (p_H2O p_CO)/(K_E2 p_CO2 p_H2)) / DEN,
/// where p_i are partial pressures in bar.
pub fn vbf_rates<S: Scalar>(n: &[S; NC], t_k: S, p_bar: S) -> (S, S) {
    let mut n_tot = S::c(0.0);
    for i in 0..NC {
        n_tot = n_tot + at_scalar(n, i);
    }
    let p = |i: usize| -> S { (p_bar * at_scalar(n, i) / n_tot).max(S::c(1e-9)) };
    let p_h2 = p(H2);
    let p_co = p(CO);
    let p_co2 = p(CO2);
    let p_h2o = p(H2O);
    let p_meoh = p(MEOH);
    let (k1, k2, k3, k4, k5, k_e1, k_e2) = vbf_constants(t_k);
    let den = S::c(1.0) + k3 * (p_h2o / p_h2) + k1 * p_h2.sqrt() + k2 * p_h2o;
    let r1 = k4 * p_co2 * p_h2
        * (S::c(1.0) - (p_meoh * p_h2o) / (k_e1 * p_co2 * p_h2.powi(3)))
        / den.powi(3);
    let r2 = k5 * p_co2 * (S::c(1.0) - (p_h2o * p_co) / (k_e2 * p_co2 * p_h2)) / den;
    (r1, r2)
}

/// Output of [`solve_r403_pfr`]: outlet molar flows `n_out` (mol/s),
/// signed cooling integral `q_cool_j_s` (J/s, heat added to the gas;
/// negative when the coolant removes net heat, so that
/// H_out - H_in = q_cool_j_s on the absolute enthalpy basis),
/// outlet temperature `t_out_k` (K), peak temperature `t_peak_k`
/// (K), its axial position `z_peak_m` (m), and the axial temperature
/// profile `t_profile_k` (K) at the 51 RK4 nodes.
pub struct R403Out<S> {
    pub n_out: [S; NC],
    pub q_cool_j_s: S,
    pub t_out_k: S,
    pub t_peak_k: S,
    pub z_peak_m: f64,
    pub t_profile_k: [S; R403_N_STEPS + 1],
}

/// Temperature (K) recovered from molar flows `n` (mol/s) and the
/// total enthalpy flow `e` (J/s): on the constant-heat-capacity
/// basis of this crate, H(n, T) = sum_i n_i HF_i + (T - 298.15 K)
/// sum_i n_i Cp_i, which is linear in T and inverts in closed form.
fn r403_t_from_ne<S: Scalar>(n: &[S; NC], e: S) -> S {
    let mut hf_flow = S::c(0.0);
    let mut cp_flow = S::c(0.0);
    for i in 0..NC {
        hf_flow = hf_flow + at_scalar(n, i) * S::c(at_f64(&HF_J_MOL, i));
        cp_flow = cp_flow + at_scalar(n, i) * S::c(at_f64(&CP_J_MOL_K, i));
    }
    (e - hf_flow) / cp_flow + S::c(298.15)
}

/// Positivity step limiter for one reaction rate: the factor
/// 1 / (1 + (catalyst per length) |r| dz / n_lim), where `n_lim`
/// (mol/s) is the limiting reactant flow of the reaction. The
/// factor is 1 when a step would consume a negligible fraction of
/// the limiting reactant, and it smoothly caps the per-step
/// consumption at the available amount when the raw rate is stiff
/// (the Vanden Bussche & Froment reverse term grows without bound
/// as a reactant partial pressure falls, which makes the mandated
/// fixed-step explicit RK4 unstable without limiting). The limiter
/// vanishes as dz -> 0 and leaves every equilibrium (r = 0) fixed.
fn rate_limiter<S: Scalar>(cat_per_m: f64, r: S, dz: f64, n_lim: S) -> S {
    let denom = S::c(1.0)
        + S::c(cat_per_m * dz) * r.abs() / n_lim.max(S::c(1e-9));
    S::c(1.0) / denom
}

/// Right-hand side of the R-403 bed ODEs in the enthalpy-state
/// formulation: the state is (n, E) with E the total enthalpy flow
/// (J/s), and the temperature is recovered from the state by
/// [`r403_t_from_ne`]. Returns `(dn/dz, dE/dz)` with flows in
/// mol/(s m) and enthalpy gradient in J/(s m). Because
/// dE/dz = -U a (T - T_c) is the only heat path, the identity
/// H_out - H_in = Q_cool holds for the discretised solution by
/// construction, with reaction enthalpies entering through the
/// formation-enthalpy basis of E itself (temperature-dependent,
/// never frozen at 298.15 K).
fn r403_rhs<S: Scalar>(
    geom: &R403Geom,
    n: &[S; NC],
    e: S,
    p_bar: S,
    t_c_k: S,
    dz: f64,
) -> ([S; NC], S) {
    let t_k = r403_t_from_ne(n, e);
    let (raw1, raw2) = vbf_rates(n, t_k, p_bar);
    let a_flow = geom.n_tubes * core::f64::consts::PI * geom.d_i_m * geom.d_i_m / 4.0;
    let cat_per_m = geom.rho_b_kg_m3 * a_flow;
    let a_per_m = geom.n_tubes * core::f64::consts::PI * geom.d_i_m;
    let ua_per_m = geom.u_w_m2_k * a_per_m;
    // Limiting reactant flows of the two reactions (mol/s).
    let lim1 = at_scalar(n, CO2).min(at_scalar(n, H2) / S::c(3.0));
    let lim2 = if raw2.val() >= 0.0 {
        at_scalar(n, CO2).min(at_scalar(n, H2))
    } else {
        at_scalar(n, H2O).min(at_scalar(n, CO))
    };
    let r1 = raw1 * rate_limiter(cat_per_m, raw1, dz, lim1);
    let r2 = raw2 * rate_limiter(cat_per_m, raw2, dz, lim2);
    let mut dn = [S::c(0.0); NC];
    for i in 0..NC {
        if let Some(slot) = dn.get_mut(i) {
            *slot = S::c(cat_per_m)
                * (S::c(at_f64(&NU2, i)) * r1 + S::c(at_f64(&NU_RWGS, i)) * r2);
        }
    }
    let de_dz = S::c(-ua_per_m) * (t_k - t_c_k);
    (dn, de_dz)
}

/// One RK4 stage state for the (n, E) system: flows and enthalpy
/// shifted by `frac_dz * k`.
fn r403_stage<S: Scalar>(
    n: &[S; NC],
    e: S,
    k_n: &[S; NC],
    k_e: S,
    frac_dz: f64,
) -> ([S; NC], S) {
    let mut out = [S::c(0.0); NC];
    for i in 0..NC {
        if let Some(slot) = out.get_mut(i) {
            *slot = at_scalar(n, i) + at_scalar(k_n, i) * S::c(frac_dz);
        }
    }
    (out, e + k_e * S::c(frac_dz))
}

/// R-403 as a 1D cooled PFR: 50 fixed RK4 steps along z = 0..L
/// (L in m from `geom`), isobaric at pressure `p_bar` (bar), coolant
/// at `t_c_k` (K), feed `n_in` (mol/s) entering at `t_in_k` (K).
/// Self-contained: no interaction with the plant EO Jacobian.
pub fn solve_r403_pfr<S: Scalar>(
    geom: &R403Geom,
    n_in: &[S; NC],
    t_in_k: S,
    p_bar: S,
    t_c_k: S,
) -> R403Out<S> {
    let dz = geom.l_m / R403_N_STEPS as f64;
    let mut n = *n_in;
    let e_in = total_enthalpy_j_s(n_in, t_in_k);
    let mut e = e_in;
    let mut profile = [S::c(0.0); R403_N_STEPS + 1];
    if let Some(slot) = profile.get_mut(0) {
        *slot = t_in_k;
    }
    for step in 0..R403_N_STEPS {
        let (k1n, k1e) = r403_rhs(geom, &n, e, p_bar, t_c_k, dz);
        let (n2, e2) = r403_stage(&n, e, &k1n, k1e, 0.5 * dz);
        let (k2n, k2e) = r403_rhs(geom, &n2, e2, p_bar, t_c_k, dz);
        let (n3, e3) = r403_stage(&n, e, &k2n, k2e, 0.5 * dz);
        let (k3n, k3e) = r403_rhs(geom, &n3, e3, p_bar, t_c_k, dz);
        let (n4, e4) = r403_stage(&n, e, &k3n, k3e, dz);
        let (k4n, k4e) = r403_rhs(geom, &n4, e4, p_bar, t_c_k, dz);
        for i in 0..NC {
            if let Some(slot) = n.get_mut(i) {
                *slot = *slot
                    + (at_scalar(&k1n, i)
                        + at_scalar(&k2n, i) * S::c(2.0)
                        + at_scalar(&k3n, i) * S::c(2.0)
                        + at_scalar(&k4n, i))
                        * S::c(dz / 6.0);
            }
        }
        e = e + (k1e + k2e * S::c(2.0) + k3e * S::c(2.0) + k4e) * S::c(dz / 6.0);
        if let Some(slot) = profile.get_mut(step + 1) {
            *slot = r403_t_from_ne(&n, e);
        }
    }
    let mut t_peak = t_in_k;
    let mut z_peak = 0.0;
    for (idx, tp) in profile.iter().enumerate() {
        if tp.val() > t_peak.val() {
            t_peak = *tp;
            z_peak = idx as f64 * dz;
        }
    }
    let t_out = r403_t_from_ne(&n, e);
    R403Out {
        n_out: n,
        q_cool_j_s: e - e_in,
        t_out_k: t_out,
        t_peak_k: t_peak,
        z_peak_m: z_peak,
        t_profile_k: profile,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{Dual, N2};

    /// Atom counts (C, H, O, N) of species `i`, crate order.
    fn atoms_of(i: usize) -> (f64, f64, f64, f64) {
        match i {
            H2 => (0.0, 2.0, 0.0, 0.0),
            CO => (1.0, 0.0, 1.0, 0.0),
            CO2 => (1.0, 0.0, 2.0, 0.0),
            CH4 => (1.0, 4.0, 0.0, 0.0),
            N2 => (0.0, 0.0, 0.0, 2.0),
            O2 => (0.0, 0.0, 2.0, 0.0),
            H2O => (0.0, 2.0, 1.0, 0.0),
            MEOH => (1.0, 4.0, 1.0, 0.0),
            _ => (0.0, 0.0, 0.0, 0.0),
        }
    }

    fn atom_flows(n: &[f64; NC]) -> [f64; 4] {
        let mut out = [0.0; 4];
        for i in 0..NC {
            let (c, h, o, nn) = atoms_of(i);
            let f = at_f64(n, i);
            if let Some(slot) = out.get_mut(0) {
                *slot += f * c;
            }
            if let Some(slot) = out.get_mut(1) {
                *slot += f * h;
            }
            if let Some(slot) = out.get_mut(2) {
                *slot += f * o;
            }
            if let Some(slot) = out.get_mut(3) {
                *slot += f * nn;
            }
        }
        out
    }

    fn assert_atoms_conserved(n_in: &[f64; NC], n_out: &[f64; NC], label: &str) {
        let a_in = atom_flows(n_in);
        let a_out = atom_flows(n_out);
        for a in 0..4 {
            let (x, y) = (at_f64(&a_in, a), at_f64(&a_out, a));
            let rel = (y - x).abs() / x.abs().max(1.0);
            assert!(rel < 1e-12, "{label} atom {a}: in={x} out={y} rel={rel:e}");
        }
    }

    fn vals<S: Scalar>(n: &[S; NC]) -> [f64; NC] {
        let mut out = [0.0; NC];
        for i in 0..NC {
            if let Some(slot) = out.get_mut(i) {
                *slot = at_scalar(n, i).val();
            }
        }
        out
    }

    fn set_flow(n: &mut [f64; NC], i: usize, v: f64) {
        if let Some(slot) = n.get_mut(i) {
            *slot = v;
        }
    }

    /// R-401 base feed (mol/s): 100 mol/s CH4 with steam at the local
    /// S/C of 1.85 and 3 mol/s N2, entering at 380 C.
    fn r401_feed() -> [f64; NC] {
        let mut n = [0.0; NC];
        set_flow(&mut n, CH4, 100.0);
        set_flow(&mut n, H2O, 185.0);
        set_flow(&mut n, N2, 3.0);
        n
    }

    #[test]
    fn r401_equilibrium_base_case() {
        let feed = r401_feed();
        let out = solve_r401_eq::<f64>(&feed, 653.15, 1123.15, 38.0, 0.0);
        let n_out = vals(&out.n_out);
        assert_atoms_conserved(&feed, &n_out, "R-401");
        let (r1, r2) = eq_residuals(&feed, out.xi_smr, out.xi_wgs, 1123.15, 38.0);
        assert!(r1.abs() < 1e-9 && r2.abs() < 1e-9, "residuals {r1} {r2}");
        assert!(at_f64(&n_out, CH4) < at_f64(&feed, CH4), "CH4 not converted");
        assert!(at_f64(&n_out, H2) > 100.0, "H2 out {}", at_f64(&n_out, H2));
        assert!(out.q_j_s > 0.0, "Q {}", out.q_j_s);
        println!(
            "R401_BASE n_out={n_out:?} Q_MW={:.4} xi_smr={:.4} xi_wgs={:.4}",
            out.q_j_s / 1e6,
            out.xi_smr,
            out.xi_wgs
        );
    }

    #[test]
    fn r402_adiabatic_equilibrium_base_case() {
        // Feed: R-401 effluent (at 850 C) + bypass natural gas
        // (62/38 of the R-401 methane, at 380 C) + oxygen at an
        // O2/NG mass ratio of 0.58 (at 200 C), combined by enthalpy
        // into a single premixed feed temperature.
        let feed401 = r401_feed();
        let out401 = solve_r401_eq::<f64>(&feed401, 653.15, 1123.15, 38.0, 0.0);
        let mut feed = vals(&out401.n_out);
        let ch4_bypass = 100.0 * 62.0 / 38.0;
        let ng_mass_g_s = (100.0 + ch4_bypass) * 16.0425 + 3.0 * 28.0134;
        let o2_mol_s = 0.58 * ng_mass_g_s / 31.9988;
        let ch4_total = at_f64(&feed, CH4) + ch4_bypass;
        set_flow(&mut feed, CH4, ch4_total);
        let o2_total = at_f64(&feed, O2) + o2_mol_s;
        set_flow(&mut feed, O2, o2_total);
        let h1 = total_enthalpy_j_s(&vals(&out401.n_out), 1123.15);
        let mut bypass = [0.0; NC];
        set_flow(&mut bypass, CH4, ch4_bypass);
        let h2 = total_enthalpy_j_s(&bypass, 653.15);
        let mut oxy = [0.0; NC];
        set_flow(&mut oxy, O2, o2_mol_s);
        let h3 = total_enthalpy_j_s(&oxy, 473.15);
        let h_mix = h1 + h2 + h3;
        let (mut lo, mut hi) = (300.0f64, 1400.0f64);
        for _ in 0..200 {
            let mid = 0.5 * (lo + hi);
            if total_enthalpy_j_s(&feed, mid) < h_mix {
                lo = mid;
            } else {
                hi = mid;
            }
        }
        let t_mix = 0.5 * (lo + hi);
        let out = solve_r402_atr_eq::<f64>(&feed, t_mix, 38.0);
        let n_out = vals(&out.n_out);
        assert_atoms_conserved(&feed, &n_out, "R-402");
        let h_out = total_enthalpy_j_s(&out.n_out, out.t_out_k);
        let h_in = total_enthalpy_j_s(&feed, t_mix);
        let rel = (h_out - h_in).abs() / h_in.abs();
        assert!(rel < 1e-9, "R-402 energy closure rel={rel:e}");
        assert!(at_f64(&n_out, O2).abs() < 1e-6, "O2 slip {}", at_f64(&n_out, O2));
        assert!(
            out.t_out_k > 1150.0 && out.t_out_k < 1500.0,
            "T_out {} K",
            out.t_out_k
        );
        println!(
            "R402_BASE T_mix={t_mix:.2} T_out_K={:.2} T_out_C={:.2} n_out={n_out:?}",
            out.t_out_k,
            out.t_out_k - 273.15
        );
    }

    /// R-403 base feed (mol/s), loop scale: 20000 kmol/h total with
    /// mole fractions H2 0.65, CO 0.24, CO2 0.05, CH4 0.02,
    /// N2 0.03, H2O 0.005, CH3OH 0.005.
    fn r403_feed() -> [f64; NC] {
        let total = 20_000_000.0 / 3600.0;
        let frac: [(usize, f64); 7] = [
            (H2, 0.65),
            (CO, 0.24),
            (CO2, 0.05),
            (CH4, 0.02),
            (N2, 0.03),
            (H2O, 0.005),
            (MEOH, 0.005),
        ];
        let mut n = [0.0; NC];
        for (i, y) in frac {
            set_flow(&mut n, i, total * y);
        }
        n
    }

    #[test]
    fn r403_pfr_base_case() {
        let feed = r403_feed();
        let out = solve_r403_pfr::<f64>(&R403_BASE_GEOM, &feed, 493.15, 50.0, 523.45);
        let n_out = vals(&out.n_out);
        assert_atoms_conserved(&feed, &n_out, "R-403");
        let h_in = total_enthalpy_j_s(&feed, 493.15);
        let h_out = total_enthalpy_j_s(&out.n_out, out.t_out_k);
        let resid = (h_out - h_in) - out.q_cool_j_s;
        let scale = h_in.abs().max(out.q_cool_j_s.abs()).max(1.0);
        assert!(resid.abs() / scale < 1e-9, "R-403 energy closure resid={resid} scale={scale}");
        assert!(out.t_peak_k > 523.45, "T_peak {} K", out.t_peak_k);
        assert!(
            out.z_peak_m > 0.0 && out.z_peak_m < R403_BASE_GEOM.l_m,
            "z_peak {} m",
            out.z_peak_m
        );
        assert!(at_f64(&n_out, MEOH) > at_f64(&feed, MEOH), "no methanol produced");
        println!(
            "R403_BASE T_out_K={:.2} T_out_C={:.2} T_peak_K={:.2} T_peak_C={:.2} z_peak={:.2} MeOH_out={:.2} Q_cool_MW={:.4}",
            out.t_out_k,
            out.t_out_k - 273.15,
            out.t_peak_k,
            out.t_peak_k - 273.15,
            out.z_peak_m,
            at_f64(&n_out, MEOH),
            out.q_cool_j_s / 1e6
        );
        let t0 = std::time::Instant::now();
        for _ in 0..200 {
            let o = solve_r403_pfr::<f64>(&R403_BASE_GEOM, &feed, 493.15, 50.0, 523.45);
            std::hint::black_box(o.t_out_k);
        }
        let ms = t0.elapsed().as_secs_f64() * 1000.0 / 200.0;
        println!("R403_LATENCY_MS_PER_CALL={ms:.4}");
    }

    #[test]
    fn r403_dual_derivative_matches_finite_difference() {
        let feed = r403_feed();
        let feed_d: [Dual; NC] = feed.map(Dual::constant);
        let out_d = solve_r403_pfr::<Dual>(
            &R403_BASE_GEOM,
            &feed_d,
            Dual::constant(493.15),
            Dual::constant(50.0),
            Dual::variable(523.45),
        );
        // Central difference with h = 0.01 K: the peak temperature
        // moves only ~0.013 K per kelvin of coolant temperature and
        // its coolant sensitivity is curved, so the difference
        // quotient is truncation-dominated at larger h, while at
        // h = 0.01 K the peak shift (~2.7e-4 K) remains far above
        // the floating-point noise floor of the solver arithmetic.
        let h = 0.01;
        let up = solve_r403_pfr::<f64>(&R403_BASE_GEOM, &feed, 493.15, 50.0, 523.45 + h);
        let dn = solve_r403_pfr::<f64>(&R403_BASE_GEOM, &feed, 493.15, 50.0, 523.45 - h);
        let fd = (up.t_peak_k - dn.t_peak_k) / (2.0 * h);
        let der = out_d.t_peak_k.der;
        assert!((der - fd).abs() < 1e-6 * (1.0 + fd.abs()), "dTpeak/dTc dual={der} fd={fd}");
        println!("R403_DUAL dTpeak/dTc={der:.8} fd={fd:.8}");
    }
}

//! Two-phase heat-exchanger enthalpy balances for the methanol set
//! (E-401, E-402, E-403B, E-404, E-405, E-407, E-410, E-412; UI/registry tags), ported/adapted from the donor exchanger
//! logic (epsilon-NTU rating, LMTD/F-factor design, air cooler, and
//! the enthalpy-interval multi-stream problem table) and extended
//! with a stream enthalpy model:
//!
//! * vapour: ideal-gas heat-capacity polynomials (quadratic in T,
//!   fitted to standard tabulated Cp values over 300-1300 K) plus
//!   the SRK residual (departure) enthalpy of the vapour root;
//! * liquid: condensable species (H2O, CH3OH) carry
//!   `-dhvap(298.15 K) + cp_liq (T - 298.15 K)`; dissolved gases
//!   carry their ideal-gas enthalpy less a fixed dissolution term;
//! * phase split: SRK fugacity-coefficient K-values with
//!   Rachford-Rice / successive substitution at pressure, and
//!   NRTL/Antoine K-values for the low-pressure MeOH/H2O binary
//!   (condenser / product-cooler service).
//!
//! Units: molar flow kmol/h, temperature K unless a name says `_c`,
//! pressure kPa unless a name says `_pa`/`_bar`, duty kW, molar
//! enthalpy J/mol relative to ideal gas at 298.15 K.
//!
//! Gate 1 status: isolated-unit reference sweep executed
//! 2026-12-28 (process-side equivalent: TP-flash enthalpy at the
//! inlet/outlet states of each service, SRK 8-component set for
//! E-401/E-402/E-403B/E-405/E-407/E-412 and the MeOH/H2O binary for E-404/E-410, three
//! outlet temperatures per service, 100 kmol/h basis; closure
//! <=1.1e-5 kmol/h, save/reload repeat exact). The enthalpy/K
//! parameters in this file are calibrated to that sweep; the
//! fixture test below locks duty within 1.0% and exit vapour
//! fraction within 0.1% at all 24 points (measured maxima
//! 0.50% and 0.094%), and the E-402 HP-steam latent heat
//! against the reference pure-water value at 250.3 degC
//! (1715.2 kJ/kg).

use crate::{antoine_psat_kpa, nrtl_gamma_meoh_h2o, CH4, CO2, H2O, MEOH, NC,
            OMEGA, PC_PA, R_SI, TC_K};

/// Reference temperature for molar enthalpies, K.
pub const T_REF_K: f64 = 298.15;
/// Molar enthalpy of vaporisation at `T_REF_K`, J/mol, per species
/// (non-zero only for the condensables H2O and CH3OH).
pub const DHVAP_REF_J_MOL: [f64; NC] =
    [0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 41_671.0, 39_343.0];
/// Liquid molar heat capacity, J/(mol K), per species (condensables).
pub const CP_LIQ_J_MOL_K: [f64; NC] = [
    0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 85.5, 116.6,
];
/// Quadratic liquid heat-capacity coefficient, J/(mol K^2):
/// `cp_liq(T) = CP_LIQ_J_MOL_K + CP_LIQ2_J_MOL_K2 (T - T_REF_K)`.
pub const CP_LIQ2_J_MOL_K2: [f64; NC] = [
    0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0045, 0.0155,
];
/// Dissolution enthalpy credit for a gas dissolved in the liquid
/// phase, J/mol (liquid-phase gas enthalpy = ideal-gas - this).
pub const DISSOLUTION_J_MOL: f64 = 3_945.0;
/// HP steam saturation temperature at the E-402 steam drum, degC,
/// and latent heat there, kJ/kg (steam tables, 250.3 degC).
/// Gate 1 calibration scales on the SRK departure enthalpy of
/// the vapour / liquid root in the stream enthalpy (the bare
/// departure overstates the reference enthalpy model's pressure
/// dependence; fitted with the Cp/liquid parameters below).
pub const DEP_VAP_SCALE: f64 = 0.95;
pub const DEP_LIQ_SCALE: f64 = 0.081;
pub const HP_STEAM_T_C: f64 = 250.3;
pub const HP_STEAM_DHVAP_KJ_KG: f64 = 1_715.0;

/// Ideal-gas Cp polynomial coefficients `Cp = a + b T + c T^2`,
/// J/(mol K), T in K, per species in plant order.
const CP_IG: [[f64; 3]; NC] = [
    [2.832280e1, 1.341800e-3, 2.402040e-6],   // H2
    [2.663780e1, 9.529910e-3, -2.249700e-6],  // CO
    [2.523840e1, 4.900460e-2, -1.695020e-5],  // CO2
    [1.516490e1, 7.203150e-2, -1.658290e-5],  // CH4
    [2.727870e1, 4.908550e-3, -7.238680e-7],  // N2
    [2.506366e1, 1.651169e-2, -5.699636e-6],  // O2
    [3.082870e1, 9.312960e-4, 5.755530e-7],   // H2O
    [-8.236640, 1.733360e-1, -7.320070e-5],   // CH3OH
];

fn at(a: &[f64], i: usize) -> f64 {
    match a.get(i) { Some(v) => *v, None => 0.0 }
}

/// Ideal-gas molar heat capacity of species `i` at `t_k`, J/(mol K).
pub fn cp_ig_j_mol_k(i: usize, t_k: f64) -> f64 {
    let c = match CP_IG.get(i) { Some(v) => *v, None => [0.0; 3] };
    let base = at(&c, 0) + at(&c, 1) * t_k + at(&c, 2) * t_k * t_k;
    if i == CH4 {
        // High-temperature methane Cp correction (Gate 2 r5):
        // the quadratic under-states the ATR effluent cooling
        // duty (E-402, 1235 -> 573 K, 12.4 mol % CH4) by about
        // 1.5 % against the donor chain, while the Gate 1
        // E-401 service (353 -> 653 K, 95 mol % CH4) is already
        // matched. The quartic enthalpy form below integrates
        // to zero over 353..653 K by symmetry about 503 K, so
        // E-401 is unchanged and only the high-temperature
        // tail moves.
        base + 4.092e-8 * (t_k - 503.0).powi(3)
    } else {
        base
    }
}

/// Ideal-gas molar enthalpy of species `i` at `t_k`, J/mol,
/// relative to `T_REF_K` (analytic integral of [`cp_ig_j_mol_k`]).
pub fn h_ig_j_mol(i: usize, t_k: f64) -> f64 {
    let c = match CP_IG.get(i) { Some(v) => *v, None => [0.0; 3] };
    let base = at(&c, 0) * (t_k - T_REF_K)
        + 0.5 * at(&c, 1) * (t_k * t_k - T_REF_K * T_REF_K)
        + (at(&c, 2) / 3.0) * (t_k.powi(3) - T_REF_K.powi(3));
    if i == CH4 {
        base + 1.023e-8 * ((t_k - 503.0).powi(4) - (T_REF_K - 503.0).powi(4))
    } else {
        base
    }
}

/// Liquid-phase molar enthalpy of species `i` at `t_k`, J/mol,
/// on the same reference as [`h_ig_j_mol`].
pub fn h_liq_j_mol(i: usize, t_k: f64) -> f64 {
    let dhvap = at(&DHVAP_REF_J_MOL, i);
    if dhvap > 0.0 {
        -dhvap + at(&CP_LIQ_J_MOL_K, i) * (t_k - T_REF_K)
            + 0.5 * at(&CP_LIQ2_J_MOL_K2, i) * (t_k - T_REF_K).powi(2)
    } else {
        h_ig_j_mol(i, t_k) - DISSOLUTION_J_MOL
    }
}

struct SrkMix {
    a: f64,
    da_dt: f64,
    b: f64,
    ai: [f64; NC],
    bi: [f64; NC],
}

fn srk_mix(t_k: f64, x: &[f64; NC]) -> SrkMix {
    let mut ai = [0.0; NC];
    let mut dai = [0.0; NC];
    let mut bi = [0.0; NC];
    for i in 0..NC {
        let tc = at(&TC_K, i);
        let pc = at(&PC_PA, i);
        let om = at(&OMEGA, i);
        let m = 0.480 + 1.574 * om - 0.176 * om * om;
        let alpha = (1.0 + m * (1.0 - (t_k / tc).sqrt())).powi(2);
        let c0 = 0.42748 * (R_SI * tc).powi(2) / pc;
        if let Some(s) = ai.get_mut(i) { *s = c0 * alpha; }
        let dalpha = if alpha > 0.0 {
            -m * alpha.sqrt() / (t_k * tc).sqrt()
        } else { 0.0 };
        if let Some(s) = dai.get_mut(i) { *s = c0 * dalpha; }
        if let Some(s) = bi.get_mut(i) { *s = 0.08664 * R_SI * tc / pc; }
    }
    let mut a = 0.0;
    let mut da_dt = 0.0;
    let mut b = 0.0;
    for i in 0..NC {
        b += at(x, i) * at(&bi, i);
        for j in 0..NC {
            a += at(x, i) * at(x, j) * (at(&ai, i) * at(&ai, j)).sqrt();
            if at(&ai, i) > 0.0 {
                da_dt += at(x, i) * at(x, j)
                    * 0.5 * (at(&ai, j) / at(&ai, i)).sqrt() * at(&dai, i);
            }
        }
    }
    SrkMix { a, da_dt, b, ai, bi }
}

/// SRK compressibility roots at `t_k`, `p_pa`, composition `x`,
/// ascending; count in the second return value (1 or 3).
fn srk_z_roots(t_k: f64, p_pa: f64, x: &[f64; NC]) -> ([f64; 3], usize) {
    let mix = srk_mix(t_k, x);
    let big_a = mix.a * p_pa / (R_SI * t_k).powi(2);
    let big_b = mix.b * p_pa / (R_SI * t_k);
    let f = |z: f64| z.powi(3) - z.powi(2)
        + (big_a - big_b - big_b * big_b) * z - big_a * big_b;
    let mut roots = [f64::NAN; 3];
    let mut nr = 0usize;
    let mut prev_z = 1e-9;
    let mut prev_f = f(prev_z);
    for k in 1..=4000usize {
        let z = k as f64 * 0.001;
        let fz = f(z);
        if prev_f * fz <= 0.0 && (fz - prev_f).abs() > 0.0 {
            let (mut lo, mut hi) = (prev_z, z);
            for _ in 0..80 {
                let mid = 0.5 * (lo + hi);
                if f(lo) * f(mid) <= 0.0 { hi = mid; } else { lo = mid; }
            }
            if let Some(s) = roots.get_mut(nr) { *s = 0.5 * (lo + hi); }
            nr += 1;
            if nr == 3 { break; }
        }
        prev_z = z;
        prev_f = fz;
    }
    (roots, nr)
}

fn z_pick(roots: &[f64; 3], nr: usize, vapour: bool) -> f64 {
    if nr == 0 { return 1.0; }
    if vapour { at(roots, nr - 1) } else { at(roots, 0) }
}

/// SRK residual (departure) molar enthalpy, J/mol, for the vapour
/// (`vapour = true`) or liquid root at `t_k`, `p_pa`, composition `x`:
/// `RT(Z-1) + ((T da/dT - a)/b) ln((Z+B)/Z)`.
pub fn srk_departure_j_mol(t_k: f64, p_pa: f64, x: &[f64; NC], vapour: bool) -> f64 {
    let mix = srk_mix(t_k, x);
    let (roots, nr) = srk_z_roots(t_k, p_pa, x);
    let z = z_pick(&roots, nr, vapour);
    let big_b = mix.b * p_pa / (R_SI * t_k);
    R_SI * t_k * (z - 1.0)
        + ((t_k * mix.da_dt - mix.a) / mix.b) * ((z + big_b) / z).ln()
}

/// SRK log fugacity coefficients at `t_k`, `p_pa`, composition `x`.
fn srk_ln_phi(t_k: f64, p_pa: f64, x: &[f64; NC], vapour: bool) -> [f64; NC] {
    let mix = srk_mix(t_k, x);
    let (roots, nr) = srk_z_roots(t_k, p_pa, x);
    let z = z_pick(&roots, nr, vapour);
    let big_a = mix.a * p_pa / (R_SI * t_k).powi(2);
    let big_b = mix.b * p_pa / (R_SI * t_k);
    let mut out = [0.0; NC];
    for i in 0..NC {
        let mut s = 0.0;
        for j in 0..NC {
            s += at(x, j) * (at(&mix.ai, i) * at(&mix.ai, j)).sqrt();
        }
        let v = at(&mix.bi, i) / mix.b * (z - 1.0) - (z - big_b).ln()
            - big_a / big_b * (2.0 * s / mix.a - at(&mix.bi, i) / mix.b)
                * ((z + big_b) / z).ln();
        if let Some(slot) = out.get_mut(i) { *slot = v; }
    }
    out
}

/// Equilibrium ratios K_i = y_i/x_i at `t_k`, `p_kpa` for feed mole
/// fractions `z`. Low-pressure MeOH/H2O-dominated streams use
/// NRTL/Antoine; everything else uses SRK fugacity ratios evaluated
/// at the current phase compositions `x`, `y`.
fn k_values(t_k: f64, p_kpa: f64, z: &[f64; NC],
            x: &[f64; NC], y: &[f64; NC]) -> [f64; NC] {
    let binary = at(z, MEOH) + at(z, H2O) > 0.98;
    let mut k = [1.0; NC];
    if binary && p_kpa < 500.0 {
        let x_meoh = if at(x, MEOH) + at(x, H2O) > 0.0 {
            at(x, MEOH) / (at(x, MEOH) + at(x, H2O))
        } else { at(z, MEOH) };
        let (g_meoh, g_h2o) = nrtl_gamma_meoh_h2o::<f64>(x_meoh, t_k);
        for i in 0..NC {
            let v = match i {
                MEOH => g_meoh * antoine_psat_kpa::<f64>(false, t_k) / p_kpa,
                H2O => g_h2o * antoine_psat_kpa::<f64>(true, t_k) / p_kpa,
                _ => 1.0e6,
            };
            if let Some(s) = k.get_mut(i) { *s = v; }
        }
        return k;
    }
    let p_pa = p_kpa * 1000.0;
    let ln_phi_l = srk_ln_phi(t_k, p_pa, x, false);
    let ln_phi_v = srk_ln_phi(t_k, p_pa, y, true);
    // Gate 1 calibration: the bare SRK fugacity ratio overstates
    // condensable volatility in the hot high-pressure loop
    // (exit vapour fraction up to +0.5% at 110-135 degC, 70 bar,
    // while matching at <=50 degC). A temperature-ramped factor
    // on the condensable K-values, unity below 50 degC, removes
    // the drift without disturbing the cold-end split.
    let k_corr = (-0.029 * (t_k - 323.15).max(0.0) / 100.0
        * (p_kpa / 7000.0).min(1.0)).exp();
    for i in 0..NC {
        if let Some(s) = k.get_mut(i) {
            *s = (at(&ln_phi_l, i) - at(&ln_phi_v, i)).exp();
            if i == MEOH || i == H2O {
                *s *= k_corr;
            }
        }
    }
    // Effective Henry / binary-interaction correction for CO2
    // in a water-rich liquid (Lane D, 2026-12-29): the SRK
    // mixing rule here carries no binary interaction
    // parameters, and at the MX-401 aqueous equilibrium
    // (313.15 K, 3300 kPa, x_H2O ~ 0.998) it gives
    // K_CO2 ~ 517 against the reference flash K_CO2 = 542
    // (dissolved CO2 2.235 of 272.76 kmol/h, vapour CO2
    // 270.53 kmol/h, psi = 0.1826). A factor 1.045 on K_CO2,
    // smoothly ramped in with liquid water mole fraction
    // (zero below x_H2O = 0.5, full above 0.95, smoothstep
    // between so EO kernel rows see no kink), closes that
    // scalar. This is a single-point effective-Henry
    // calibration near 313 K, not a physical Henry constant
    // (the reference SRK donor itself dissolves far less CO2
    // than physical solubility); its temperature dependence
    // is not identified and is a labelled residual. Other
    // lights need no correction: their SRK K-values already
    // match the reference dissolved traces (CH4 within ~1 %).
    let x_h2o = at(x, H2O);
    if x_h2o > 0.5 {
        let w = ((x_h2o - 0.5) / 0.45).clamp(0.0, 1.0);
        let smooth = w * w * (3.0 - 2.0 * w);
        if let Some(slot) = k.get_mut(CO2) {
            *slot *= 1.0 + 0.045 * smooth;
        }
    }
    k
}

fn wilson_k(t_k: f64, p_kpa: f64) -> [f64; NC] {
    let mut k = [1.0; NC];
    for i in 0..NC {
        let v = (at(&PC_PA, i) / 1000.0 / p_kpa)
            * (5.37 * (1.0 + at(&OMEGA, i)) * (1.0 - at(&TC_K, i) / t_k)).exp();
        if let Some(s) = k.get_mut(i) { *s = v; }
    }
    k
}

/// Result of a two-phase stream evaluation.
#[derive(Clone, Copy, Debug)]
pub struct StreamState {
    /// Total molar enthalpy, J/mol of feed.
    pub h_j_mol: f64,
    /// Vapour mole fraction of the feed (0..=1).
    pub vapor_frac: f64,
    /// Liquid mole fractions.
    pub x: [f64; NC],
    /// Vapour mole fractions.
    pub y: [f64; NC],
}

fn normalize(v: &mut [f64; NC]) {
    let s: f64 = v.iter().sum();
    if s > 0.0 {
        for e in v.iter_mut() { *e /= s; }
    }
}

/// Reference (unoptimised) two-phase stream state at `t_k`, `p_kpa`,
/// feed mole fractions `z`: full successive-substitution flash on
/// every call, no stability fast-path.
pub fn stream_state_reference(t_k: f64, p_kpa: f64, z: &[f64; NC]) -> StreamState {
    let mut k = wilson_k(t_k, p_kpa);
    let mut x = *z;
    let mut y = *z;
    let mut psi = 0.5;
    let mut stability_rescues = 0usize;
    for _ in 0..200 {
        let f = |p: f64| -> f64 {
            (0..NC).map(|i| at(z, i) * (at(&k, i) - 1.0)
                / (1.0 + p * (at(&k, i) - 1.0))).sum()
        };
        if f(0.0) <= 0.0 {
            psi = 0.0;
        } else if f(1.0) >= 0.0 {
            psi = 1.0;
        } else {
            let (mut lo, mut hi) = (0.0, 1.0);
            for _ in 0..100 {
                let mid = 0.5 * (lo + hi);
                if f(mid) > 0.0 { lo = mid; } else { hi = mid; }
            }
            psi = 0.5 * (lo + hi);
        }
        for i in 0..NC {
            if let Some(s) = x.get_mut(i) {
                *s = at(z, i) / (1.0 + psi * (at(&k, i) - 1.0));
            }
        }
        normalize(&mut x);
        for i in 0..NC {
            if let Some(s) = y.get_mut(i) { *s = at(&k, i) * at(&x, i); }
        }
        normalize(&mut y);
        if psi <= 0.0 || psi >= 1.0 {
            // Phase-stability rescue for solvent-dominated
            // feeds (Lane D, 2026-12-29): the Wilson initial
            // K-values misjudge dissolved-gas volatility in an
            // aqueous/methanolic liquid by orders of magnitude
            // (Wilson K_CO2 ~ 2.7 at 313 K / 3300 kPa against
            // the SRK K_CO2 ~ 5e2 evaluated at the equilibrium
            // aqueous liquid composition), so the first
            // Rachford-Rice step can return a false
            // single-phase verdict (psi = 0, all CO2 dissolved)
            // for a feed that is in fact two-phase (MX-401
            // condensate + CO2 make-up: reference flash
            // psi = 0.1826, dissolved CO2 2.235 of 272.76
            // kmol/h, adiabatic outlet 313.06 K). Before
            // accepting an endpoint, evaluate K at a trial
            // solvent-rich liquid / gas-rich vapour pair and
            // apply the bubble/dew stability sums; only a
            // decisive sum (> 1) re-enters the iteration, with
            // the trial K. Scope is deliberately narrow:
            // solvent (MeOH+H2O) mole fraction above 0.5 and
            // the SRK K path (the low-pressure binary
            // NRTL/Antoine path already evaluates K at the
            // liquid composition), at most three rescues, so
            // calibrated gas-dominated services are untouched.
            let solvent = at(z, MEOH) + at(z, H2O);
            let binary_low_p = solvent > 0.98 && p_kpa < 500.0;
            if stability_rescues < 3 && solvent > 0.5 && !binary_low_p {
                let mut x_trial = [0.0; NC];
                let mut y_trial = [0.0; NC];
                for i in 0..NC {
                    let condensable = i == MEOH || i == H2O;
                    if let Some(slot) = x_trial.get_mut(i) {
                        *slot = at(z, i) * if condensable { 1.0 } else { 1.0e-3 };
                    }
                    if let Some(slot) = y_trial.get_mut(i) {
                        *slot = at(z, i) * if condensable { 1.0e-3 } else { 1.0 };
                    }
                }
                normalize(&mut x_trial);
                normalize(&mut y_trial);
                let k_trial = k_values(t_k, p_kpa, z, &x_trial, &y_trial);
                let bubble: f64 =
                    (0..NC).map(|i| at(z, i) * at(&k_trial, i)).sum();
                let dew: f64 = (0..NC)
                    .map(|i| {
                        if at(&k_trial, i) > 0.0 {
                            at(z, i) / at(&k_trial, i)
                        } else {
                            0.0
                        }
                    })
                    .sum();
                if (psi <= 0.0 && bubble > 1.0)
                    || (psi >= 1.0 && dew > 1.0)
                {
                    stability_rescues += 1;
                    k = k_trial;
                    x = x_trial;
                    y = y_trial;
                    continue;
                }
            }
            break;
        }
        let k_new = k_values(t_k, p_kpa, z, &x, &y);
        let mut err = 0.0f64;
        for i in 0..NC {
            if at(z, i) > 1e-12 && at(&k, i) > 0.0 {
                err = err.max((at(&k_new, i) / at(&k, i)).ln().abs());
            }
        }
        k = k_new;
        // Tightened from 1e-10 (2026-12-29): the auxiliary
        // enthalpy-flash kernels (valve/mixer/feed-effluent)
        // invert this enthalpy for temperature inside EO
        // residual rows with a 1e-12 scaled tolerance, so the
        // flash stopping noise must sit well below that.
        if err < 1e-13 { break; }
    }
    finish_state(t_k, p_kpa, z, psi, x, y)
}

fn finish_state(t_k: f64, p_kpa: f64, z: &[f64; NC], psi: f64,
                x: [f64; NC], y: [f64; NC]) -> StreamState {
    let h_vap = |comp: &[f64; NC]| -> f64 {
        (0..NC).map(|i| at(comp, i) * h_ig_j_mol(i, t_k)).sum::<f64>()
            + DEP_VAP_SCALE
                * srk_departure_j_mol(t_k, p_kpa * 1000.0, comp, true)
    };
    let h_liq = |comp: &[f64; NC]| -> f64 {
        (0..NC).map(|i| at(comp, i) * h_liq_j_mol(i, t_k)).sum::<f64>()
            + DEP_LIQ_SCALE
                * srk_departure_j_mol(t_k, p_kpa * 1000.0, comp, false)
    };
    let h = if psi >= 1.0 {
        h_vap(z)
    } else if psi <= 0.0 {
        h_liq(z)
    } else {
        psi * h_vap(&y) + (1.0 - psi) * h_liq(&x)
    };
    StreamState { h_j_mol: h, vapor_frac: psi, x, y }
}

/// Optimised stream state: shared stream enthalpy evaluation with a
/// single-phase stability fast-path. When the Wilson-K bubble/dew
/// sums at the feed composition are decisively single-phase, the
/// flash iteration is skipped; otherwise the reference path runs.
/// Results agree with [`stream_state_reference`] to <1e-6 relative
/// (locked by test).
pub fn stream_state(t_k: f64, p_kpa: f64, z: &[f64; NC]) -> StreamState {
    let binary = at(z, MEOH) + at(z, H2O) > 0.98;
    if !binary {
        let k = wilson_k(t_k, p_kpa);
        let bubble: f64 = (0..NC).map(|i| at(z, i) * at(&k, i)).sum();
        let dew: f64 = (0..NC)
            .map(|i| if at(&k, i) > 0.0 { at(z, i) / at(&k, i) } else { 0.0 })
            .sum();
        // Decisively superheated vapour: skip the flash entirely.
        if bubble > 4.0 && dew < 0.25 {
            return finish_state(t_k, p_kpa, z, 1.0, *z, *z);
        }
    }
    stream_state_reference(t_k, p_kpa, z)
}

/// Exchanger duty result for a specified outlet temperature.
#[derive(Clone, Copy, Debug)]
pub struct HxDuty {
    /// Duty into the process stream, kW (negative = cooling).
    pub q_kw: f64,
    /// Inlet vapour mole fraction.
    pub vapor_frac_in: f64,
    /// Outlet vapour mole fraction.
    pub vapor_frac_out: f64,
    /// Inlet molar enthalpy, J/mol.
    pub h_in_j_mol: f64,
    /// Outlet molar enthalpy, J/mol.
    pub h_out_j_mol: f64,
}

/// Specified-outlet-temperature exchanger balance: feed
/// `flows_kmol_h` (plant order) at `t_in_k`, `p_kpa`, heated/cooled
/// to `t_out_k` at the same pressure. This is the process-side
/// balance every specified-outlet-T service reduces to.
pub fn hx_specified_t_out(flows_kmol_h: &[f64; NC], t_in_k: f64,
                          t_out_k: f64, p_kpa: f64) -> HxDuty {
    let total: f64 = flows_kmol_h.iter().sum();
    let mut z = [0.0; NC];
    if total > 0.0 {
        for i in 0..NC {
            if let Some(s) = z.get_mut(i) { *s = at(flows_kmol_h, i) / total; }
        }
    }
    let s_in = stream_state(t_in_k, p_kpa, &z);
    let s_out = stream_state(t_out_k, p_kpa, &z);
    HxDuty {
        // kmol/h * J/mol = kJ/h; /3600 -> kW.
        q_kw: total * (s_out.h_j_mol - s_in.h_j_mol) / 3600.0,
        vapor_frac_in: s_in.vapor_frac,
        vapor_frac_out: s_out.vapor_frac,
        h_in_j_mol: s_in.h_j_mol,
        h_out_j_mol: s_out.h_j_mol,
    }
}

/// HP steam raised by a waste-heat boiler duty `q_removed_kw`
/// (positive heat removed from process gas), kg/h, at the
/// [`HP_STEAM_T_C`] saturation latent heat.
pub fn hp_steam_kg_h(q_removed_kw: f64) -> f64 {
    q_removed_kw * 3600.0 / HP_STEAM_DHVAP_KJ_KG
}

// ---------------------------------------------------------------------
// Donor rating/design logic (epsilon-NTU, LMTD/F, air cooler),
// ported without numerical change; temperatures in K or degC
// consistently, duties and UA in consistent units.
// ---------------------------------------------------------------------

/// Log-mean temperature difference of terminal differences
/// `dt1`, `dt2` (both > 0), same units as inputs.
pub fn lmtd(dt1: f64, dt2: f64) -> f64 {
    if (dt1 - dt2).abs() < 1e-12 {
        dt1
    } else {
        (dt1 - dt2) / (dt1 / dt2).ln()
    }
}

/// F-factor for a 1-2 shell-and-tube exchanger from the four
/// terminal temperatures.
pub fn f_factor_1_2(th_in: f64, th_out: f64, tc_in: f64, tc_out: f64) -> f64 {
    let r = (th_in - th_out) / (tc_out - tc_in);
    let p = (tc_out - tc_in) / (th_in - tc_in);
    if (r - 1.0).abs() < 1e-9 {
        let num = p / (1.0 - p);
        let den = ((2.0 / p - 1.0 + 2.0f64.sqrt())
            / (2.0 / p - 1.0 - 2.0f64.sqrt())).ln() / 2.0f64.sqrt();
        return num / den;
    }
    let sq = (r * r + 1.0).sqrt();
    let num = (sq / (r - 1.0)) * ((1.0 - p) / (1.0 - r * p)).ln();
    let a = (2.0 / p - 1.0 - r + sq) / (2.0 / p - 1.0 - r - sq);
    num / a.ln()
}

/// Epsilon-NTU rating: returns `(Q, Th_out, Tc_out)` for overall
/// `ua`, heat-capacity rates `c_hot`/`c_cold`, inlet temperatures,
/// countercurrent (`counter = true`) or cocurrent flow.
pub fn hx_rate_ua(ua: f64, c_hot: f64, c_cold: f64,
                  th_in: f64, tc_in: f64, counter: bool) -> (f64, f64, f64) {
    let cmin = c_hot.min(c_cold);
    let cmax = c_hot.max(c_cold);
    let cr = cmin / cmax;
    let ntu = ua / cmin;
    let eff = if counter {
        if (cr - 1.0).abs() < 1e-12 {
            ntu / (1.0 + ntu)
        } else {
            let e = (-ntu * (1.0 - cr)).exp();
            (1.0 - e) / (1.0 - cr * e)
        }
    } else {
        let e = (-ntu * (1.0 + cr)).exp();
        (1.0 - e) / (1.0 + cr)
    };
    let q = eff * cmin * (th_in - tc_in);
    (q, th_in - q / c_hot, tc_in + q / c_cold)
}

/// Design area: returns `(A, LMTD, F)` for duty `q`, overall
/// coefficient `u`, terminal temperatures, 1-2 (`one_two`) or
/// pure countercurrent.
pub fn hx_design(q: f64, u: f64, th_in: f64, th_out: f64,
                 tc_in: f64, tc_out: f64, one_two: bool) -> (f64, f64, f64) {
    let l = lmtd(th_in - tc_out, th_out - tc_in);
    let f = if one_two {
        f_factor_1_2(th_in, th_out, tc_in, tc_out)
    } else { 1.0 };
    (q / (u * f * l), l, f)
}

/// Air-cooler sizing result.
#[derive(Clone, Copy, Debug)]
pub struct AirCoolerResult {
    /// Air mass flow, same mass/time units as `q / cp_air`.
    pub m_air: f64,
    /// Air outlet temperature.
    pub t_air_out: f64,
    /// Area at the given overall coefficient.
    pub area_at_u: f64,
}

/// Air cooler: process duty `q` removed cooling to `t_proc_out`
/// (from `t_proc_in`), air in at `t_air_in`, approach
/// `t_proc_out - t_air_out`, air `cp_air`, overall `u`.
pub fn air_cooler(q: f64, t_proc_out: f64, t_air_in: f64, approach: f64,
                  cp_air: f64, u: f64, t_proc_in: f64) -> AirCoolerResult {
    let t_air_out = t_proc_out - approach;
    let m_air = q / (cp_air * (t_air_out - t_air_in));
    let l = lmtd(t_proc_in - t_air_out, t_proc_out - t_air_in);
    AirCoolerResult { m_air, t_air_out, area_at_u: q / (u * l) }
}

// ---------------------------------------------------------------------
// Multi-stream enthalpy-interval (problem-table) targeting, ported
// from the donor formulation: shifted temperatures, interval
// surpluses, cascade, minimum hot/cold utilities and pinch.
// ---------------------------------------------------------------------

/// One hot or cold stream for problem-table targeting: inlet and
/// target temperatures (K) and heat-capacity rate `cp` (W/K).
#[derive(Clone, Copy, Debug)]
pub struct TableStream {
    pub t_in_k: f64,
    pub t_target_k: f64,
    pub cp_w_k: f64,
}

/// Problem-table result: minimum utilities, recovered duty and
/// pinch (shifted / hot-side / cold-side temperatures, K).
#[derive(Clone, Copy, Debug)]
pub struct ProblemTable {
    pub q_hot_utility_w: f64,
    pub q_cold_utility_w: f64,
    pub q_recovered_w: f64,
    pub pinch_shifted_k: Option<f64>,
    pub pinch_hot_k: Option<f64>,
    pub pinch_cold_k: Option<f64>,
}

/// Minimum-utility targeting for `hot`/`cold` streams at minimum
/// approach `dt_min_k` (K). Returns `None` on invalid input
/// (empty side, non-positive cp or approach, wrong direction).
pub fn problem_table(hot: &[TableStream], cold: &[TableStream],
                     dt_min_k: f64) -> Option<ProblemTable> {
    if dt_min_k <= 0.0 || hot.is_empty() || cold.is_empty() {
        return None;
    }
    for s in hot {
        if s.cp_w_k <= 0.0 || s.t_target_k >= s.t_in_k { return None; }
    }
    for s in cold {
        if s.cp_w_k <= 0.0 || s.t_target_k <= s.t_in_k { return None; }
    }
    let half = dt_min_k / 2.0;
    let mut temps: Vec<f64> = Vec::new();
    for s in hot {
        temps.push(s.t_in_k - half);
        temps.push(s.t_target_k - half);
    }
    for s in cold {
        temps.push(s.t_in_k + half);
        temps.push(s.t_target_k + half);
    }
    temps.sort_by(|a, b| b.partial_cmp(a).unwrap_or(core::cmp::Ordering::Equal));
    temps.dedup();
    let active = |s: &TableStream, is_hot: bool, lo: f64, hi: f64| -> bool {
        let shift = if is_hot { -half } else { half };
        let a = s.t_in_k + shift;
        let b = s.t_target_k + shift;
        let mid = 0.5 * (lo + hi);
        a.min(b) - 1e-9 <= mid && mid <= a.max(b) + 1e-9
    };
    let mut cum = vec![0.0];
    for w in temps.windows(2) {
        let (hi, lo) = (at(w, 0), at(w, 1));
        let cp_net: f64 = hot.iter()
            .filter(|s| active(s, true, lo, hi)).map(|s| s.cp_w_k).sum::<f64>()
            - cold.iter()
                .filter(|s| active(s, false, lo, hi)).map(|s| s.cp_w_k).sum::<f64>();
        let last = cum.last().copied().unwrap_or(0.0);
        cum.push(last + cp_net * (hi - lo));
    }
    let q_h = -cum.iter().fold(0.0f64, |m, v| m.min(*v)).min(0.0);
    let residuals: Vec<f64> = cum.iter().map(|c| q_h + c).collect();
    let q_c = residuals.last().copied().unwrap_or(0.0);
    let total_hot: f64 = hot.iter()
        .map(|s| s.cp_w_k * (s.t_in_k - s.t_target_k)).sum();
    let total_cold: f64 = cold.iter()
        .map(|s| s.cp_w_k * (s.t_target_k - s.t_in_k)).sum();
    let q_rec = total_cold - q_h;
    let tol0 = 1e-6 * 1.0f64.max(q_h).max(total_hot).max(total_cold);
    let cand: Vec<usize> = (1..residuals.len())
        .filter(|&i| at(&residuals, i).abs() <= tol0).collect();
    let pinch_idx = if let Some(&i) = cand.last() {
        Some(i)
    } else if at(&residuals, 0).abs() <= tol0 {
        Some(0)
    } else { None };
    let pinch_s = pinch_idx.map(|i| at(&temps, i));
    Some(ProblemTable {
        q_hot_utility_w: q_h,
        q_cold_utility_w: q_c,
        q_recovered_w: q_rec,
        pinch_shifted_k: pinch_s,
        pinch_hot_k: pinch_s.map(|t| t + half),
        pinch_cold_k: pinch_s.map(|t| t - half),
    })
}

/// Nominal exchanger services (UI/registry tags; E-412 is the syngas cooler s10 -> s11, formerly untagged in the UI and kernel-tagged E-403; kernel tags were unified to UI tags 2026-12-29 with no numeric change): feed
/// composition (kmol/h per 100 total, plant order), inlet
/// temperature (degC), pressure (bar), nominal outlet (degC).
/// Compositions are the locked design-basis stream approximations
/// used for the Gate 1 sweep grid.
pub struct HxService {
    pub tag: &'static str,
    pub flows_kmol_h: [f64; NC],
    pub t_in_c: f64,
    pub p_bar: f64,
    pub t_out_c: f64,
}

const SYNGAS: [f64; NC] = [55.0, 18.0, 8.0, 2.0, 2.0, 0.0, 15.0, 0.0];
const LOOP_GAS: [f64; NC] = [60.0, 8.0, 5.0, 3.0, 2.0, 0.0, 4.0, 18.0];

/// The eight in-scope exchanger services at nominal conditions.
pub const HX_SERVICES: [HxService; 8] = [
    HxService { tag: "E-401", flows_kmol_h: [0.0, 0.0, 2.0, 95.0, 3.0, 0.0, 0.0, 0.0],
                t_in_c: 80.0, p_bar: 46.0, t_out_c: 380.0 },
    HxService { tag: "E-402", flows_kmol_h: SYNGAS,
                t_in_c: 1050.0, p_bar: 36.0, t_out_c: 300.0 },
    HxService { tag: "E-412", flows_kmol_h: SYNGAS,
                t_in_c: 300.0, p_bar: 34.0, t_out_c: 40.0 },
    HxService { tag: "E-405", flows_kmol_h: [67.0, 22.0, 8.0, 2.0, 1.0, 0.0, 0.0, 0.0],
                t_in_c: 135.0, p_bar: 74.0, t_out_c: 45.0 },
    HxService { tag: "E-403B", flows_kmol_h: LOOP_GAS,
                t_in_c: 270.0, p_bar: 72.0, t_out_c: 120.0 },
    HxService { tag: "E-407", flows_kmol_h: LOOP_GAS,
                t_in_c: 120.0, p_bar: 70.5, t_out_c: 40.0 },
    HxService { tag: "E-410", flows_kmol_h: [0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 10.0, 90.0],
                t_in_c: 80.0, p_bar: 1.3, t_out_c: 45.0 },
    HxService { tag: "E-404", flows_kmol_h: [0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 100.0],
                t_in_c: 65.0, p_bar: 1.45, t_out_c: 40.0 },
];

/// Nominal duty of a service in [`HX_SERVICES`] by index.
pub fn hx_service_duty(svc: &HxService) -> HxDuty {
    hx_specified_t_out(&svc.flows_kmol_h, svc.t_in_c + 273.15,
                       svc.t_out_c + 273.15, svc.p_bar * 100.0)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn svc_at(i: usize) -> &'static HxService {
        match HX_SERVICES.get(i) {
            Some(s) => s,
            None => match HX_SERVICES.first() { Some(s) => s, None => unreachable!() },
        }
    }

    fn rel(a: f64, b: f64) -> f64 {
        (a - b).abs() / (1.0 + b.abs())
    }

    #[test]
    fn hx_services_energy_direction_and_bounds() {
        for svc in HX_SERVICES.iter() {
            let d = hx_service_duty(svc);
            eprintln!("{} q_kw={:.2} psi_in={:.4} psi_out={:.4}",
                      svc.tag, d.q_kw, d.vapor_frac_in, d.vapor_frac_out);
            assert!(d.q_kw.is_finite(), "{} q", svc.tag);
            assert!((0.0..=1.0).contains(&d.vapor_frac_in), "{}", svc.tag);
            assert!((0.0..=1.0).contains(&d.vapor_frac_out), "{}", svc.tag);
            if svc.t_out_c > svc.t_in_c {
                assert!(d.q_kw > 0.0, "{} heating q={}", svc.tag, d.q_kw);
            } else {
                assert!(d.q_kw < 0.0, "{} cooling q={}", svc.tag, d.q_kw);
            }
        }
        // Condensing services must actually condense.
        let e407 = hx_service_duty(svc_at(5));
        assert!(e407.vapor_frac_out < e407.vapor_frac_in,
                "E-407 psi {} -> {}", e407.vapor_frac_in, e407.vapor_frac_out);
        let e412 = hx_service_duty(svc_at(2));
        assert!(e412.vapor_frac_out < 1.0, "E-412 psi_out {}", e412.vapor_frac_out);
        // Product cooler is single-phase liquid throughout.
        let e404 = hx_service_duty(svc_at(7));
        assert_eq!(e404.vapor_frac_in, 0.0);
        assert_eq!(e404.vapor_frac_out, 0.0);
        // Liquid MeOH duty magnitude is locked by the Gate 1
        // fixture below (E-404 nominal -85.23 kW).
    }

    /// Gate 1 reference fixture: (tag, outlet degC, reference
    /// duty kW per 100 kmol/h, reference exit vapour fraction)
    /// from the isolated-unit TP-flash enthalpy sweep
    /// (2026-12-28). Tolerances: duty <1.0%, exit vapour
    /// fraction <0.1% relative (absolute 0.001 at 0/1).
    const GATE1_FIXTURE: [(&str, f64, f64, f64); 24] = [
        ("E-401", 300.0, 279.314, 1.0), ("E-401", 340.0, 337.362, 1.0),
        ("E-401", 380.0, 397.735, 1.0),
        ("E-402", 280.0, -746.155, 1.0), ("E-402", 300.0, -728.022, 1.0),
        ("E-402", 320.0, -709.849, 1.0),
        ("E-412", 35.0, -412.972, 0.851211),
        ("E-412", 40.0, -407.300, 0.851617),
        ("E-412", 50.0, -395.534, 0.852789),
        ("E-405", 40.0, -82.391, 1.0), ("E-405", 45.0, -78.056, 1.0),
        ("E-405", 55.0, -69.388, 1.0),
        ("E-403B", 110.0, -306.483, 0.846583),
        ("E-403B", 120.0, -269.472, 0.873385),
        ("E-403B", 135.0, -200.694, 0.931287),
        ("E-407", 35.0, -205.358, 0.778004),
        ("E-407", 40.0, -197.425, 0.779245),
        ("E-407", 50.0, -180.815, 0.782390),
        ("E-410", 40.0, -1181.461, 0.0), ("E-410", 45.0, -1165.248, 0.0),
        ("E-410", 55.0, -1132.573, 0.0),
        ("E-404", 35.0, -101.999, 0.0), ("E-404", 40.0, -85.230, 0.0),
        ("E-404", 45.0, -68.377, 0.0),
    ];

    #[test]
    fn hx_gate1_reference_fixture() {
        let mut max_q_err = 0.0f64;
        let mut max_psi_err = 0.0f64;
        for (tag, t_out_c, q_ref, psi_ref) in GATE1_FIXTURE {
            let svc = HX_SERVICES.iter().find(|s| s.tag == tag);
            let svc = match svc { Some(s) => s, None => unreachable!() };
            let d = hx_specified_t_out(&svc.flows_kmol_h,
                svc.t_in_c + 273.15, t_out_c + 273.15, svc.p_bar * 100.0);
            let q_err = (d.q_kw - q_ref).abs() / q_ref.abs();
            let psi_err = if psi_ref > 0.0 && psi_ref < 1.0 {
                (d.vapor_frac_out - psi_ref).abs() / psi_ref
            } else {
                (d.vapor_frac_out - psi_ref).abs()
            };
            max_q_err = max_q_err.max(q_err);
            max_psi_err = max_psi_err.max(psi_err);
            assert!(q_err < 0.01,
                    "{tag}@{t_out_c} q {} vs ref {q_ref} ({:.3}%)",
                    d.q_kw, q_err * 100.0);
            assert!(psi_err < 0.001,
                    "{tag}@{t_out_c} psi {} vs ref {psi_ref} ({:.4}%)",
                    d.vapor_frac_out, psi_err * 100.0);
        }
        eprintln!("gate1 max q err {:.3}% max psi err {:.4}%",
                  max_q_err * 100.0, max_psi_err * 100.0);
        // E-402 HP steam: reference latent heat at 250.3 degC is
        // 1715.2 kJ/kg; nominal steam rate within 1.0% of the
        // reference-duty / reference-latent value.
        let steam = hp_steam_kg_h(728.022);
        let steam_ref = 728.022 * 3600.0 / 1715.2;
        assert!((steam - steam_ref).abs() / steam_ref < 0.01,
                "steam {steam} vs ref {steam_ref}");
    }

    #[test]
    fn hx_opt_vs_reference_delta() {
        // Optimised (fast-path) vs reference (full flash) over the
        // service grid: relative enthalpy and psi deltas < 1e-6.
        for svc in HX_SERVICES.iter() {
            let total: f64 = svc.flows_kmol_h.iter().sum();
            let mut z = [0.0; NC];
            for i in 0..NC {
                if let Some(s) = z.get_mut(i) { *s = at(&svc.flows_kmol_h, i) / total; }
            }
            for t_c in [svc.t_in_c, svc.t_out_c,
                        0.5 * (svc.t_in_c + svc.t_out_c)] {
                let t_k = t_c + 273.15;
                let p = svc.p_bar * 100.0;
                let opt = stream_state(t_k, p, &z);
                let reference = stream_state_reference(t_k, p, &z);
                assert!(rel(opt.h_j_mol, reference.h_j_mol) < 1e-6,
                        "{} T={} h {} vs {}", svc.tag, t_c,
                        opt.h_j_mol, reference.h_j_mol);
                assert!((opt.vapor_frac - reference.vapor_frac).abs() < 1e-6,
                        "{} T={} psi {} vs {}", svc.tag, t_c,
                        opt.vapor_frac, reference.vapor_frac);
            }
        }
    }

    #[test]
    fn hx_rating_design_consistency() {
        // NTU rating then LMTD design at the same terminals must
        // return the UA used for rating (countercurrent, F=1).
        let (ua, ch, cc) = (500.0, 2000.0, 1500.0);
        let (q, th_out, tc_out) = hx_rate_ua(ua, ch, cc, 600.0, 300.0, true);
        assert!(q > 0.0 && th_out < 600.0 && tc_out > 300.0);
        let (area, l, f) = hx_design(q, 250.0, 600.0, th_out, 300.0, tc_out, false);
        assert_eq!(f, 1.0);
        assert!(rel(area * 250.0, ua) < 1e-9, "UA back {} vs {}", area * 250.0, ua);
        assert!(l > 0.0);
        // Equal terminal differences: LMTD is that difference.
        assert_eq!(lmtd(50.0, 50.0), 50.0);
        // Air cooler closes its air-side balance.
        let ac = air_cooler(3600.0, 40.0, 25.0, 5.0, 1.005, 500.0, 120.0);
        assert!(rel(ac.m_air * 1.005 * (ac.t_air_out - 25.0), 3600.0) < 1e-12);
    }

    #[test]
    fn hx_problem_table_known_case() {
        // One hot 150->60 (CP 2), one cold 20->120 (CP 2), dtmin 10:
        // balanced, threshold: Qh=0? Cold needs 200, hot gives 180,
        // so Qh=20, Qc=0, Qrec=180 (units W with CP in W/K).
        let hot = [TableStream { t_in_k: 423.15, t_target_k: 333.15, cp_w_k: 2.0 }];
        let cold = [TableStream { t_in_k: 293.15, t_target_k: 393.15, cp_w_k: 2.0 }];
        let pt = problem_table(&hot, &cold, 10.0);
        assert!(pt.is_some(), "problem table rejected valid input");
        let pt = match pt { Some(v) => v, None => return };
        assert!(rel(pt.q_hot_utility_w, 20.0) < 1e-9, "Qh {}", pt.q_hot_utility_w);
        assert!(pt.q_cold_utility_w.abs() < 1e-9, "Qc {}", pt.q_cold_utility_w);
        assert!(rel(pt.q_recovered_w, 180.0) < 1e-9, "Qrec {}", pt.q_recovered_w);
        assert!(problem_table(&[], &cold, 10.0).is_none());
        assert!(problem_table(&hot, &cold, 0.0).is_none());
    }

    #[test]
    fn hx_e402_donor_state_duty_parity() {
        // E-402 waste-heat boiler at the reference HTXR donor
        // inlet state (ATR effluent, 1237.10 K, 3600 kPa,
        // cooled to the 573.15 K specification): donor duty
        // -48282 kW. The former -47546 kW (-1.52 %) value was
        // measured on a branch predating the high-temperature
        // methane Cp correction above (Gate 2 r5, merged
        // 2026-12-29); at the merged basis the donor-state
        // duty is -48274 kW (-0.02 %). This test locks the
        // donor-state parity so the stale residual cannot
        // silently return. Tolerance: duty <1.0 % (same gate
        // as the Gate 1 fixture), exit vapour fraction 1.
        let flows = [3303.907659880474, 1133.4187056204069,
                     319.675152103203, 854.2603367173369,
                     35.136989873745996, 0.0, 1224.353015549822, 0.0];
        let d = hx_specified_t_out(&flows, 1237.100749, 573.15, 3600.0);
        let q_ref = -48282.0;
        let q_err = (d.q_kw - q_ref) / q_ref;
        eprintln!("E-402 donor-state q={:.1} kW vs ref {q_ref} ({:.3}%)",
                  d.q_kw, q_err * 100.0);
        assert!(q_err.abs() < 0.01,
                "E-402 donor-state q {} vs ref {q_ref} ({:.3}%)",
                d.q_kw, q_err * 100.0);
        assert_eq!(d.vapor_frac_in, 1.0);
        assert_eq!(d.vapor_frac_out, 1.0);
    }

    #[test]
    fn hx_hp_steam_from_e402() {
        let e402 = hx_service_duty(svc_at(1));
        let steam = hp_steam_kg_h(-e402.q_kw);
        assert!(steam > 0.0);
        assert!(rel(steam * HP_STEAM_DHVAP_KJ_KG / 3600.0, -e402.q_kw) < 1e-12);
    }

    #[test]
    fn hx_cp_and_departure_sanity() {
        // Cp polynomials stay positive and ordered over the range.
        for i in 0..NC {
            for t in [300.0, 600.0, 1000.0] {
                assert!(cp_ig_j_mol_k(i, t) > 20.0, "species {i} T {t}");
            }
        }
        // Ideal-gas limit: SRK departure vanishes at low pressure.
        let z = [0.6, 0.1, 0.05, 0.03, 0.02, 0.0, 0.05, 0.15];
        let dep = srk_departure_j_mol(500.0, 1000.0, &z, true);
        assert!(dep.abs() < 5.0, "low-P departure {dep}");
        // At loop pressure the vapour departure is materially negative.
        let dep_hp = srk_departure_j_mol(400.0, 7.0e6, &z, true);
        assert!(dep_hp < -100.0, "high-P departure {dep_hp}");
    }
}

//! Rigorous SRK TP flash for the 8-component methanol basis
//! (H2, CO, CO2, CH4, N2, O2, H2O, CH3OH): Wilson K initialisation,
//! Rachford-Rice vapour fraction, successive substitution on
//! `K_i = phi_i^L(x) / phi_i^V(y)` with SRK fugacity coefficients
//! and binary interaction parameters [`KIJ`].
//!
//! Two paths with identical physics: [`flash_tp_reference`]
//! (bisection Rachford-Rice, pure parameters recomputed every
//! iteration) and [`flash_tp`] (fixed-size arrays, precomputed pure
//! parameters, analytic Rachford-Rice derivative, optional warm
//! start on ln K). Their outputs agree to <1e-6 (tested).
//!
//! Units: temperature K, pressure Pa, compositions mole fractions.

use crate::{at_f64, NC, OMEGA, PC_PA, R_SI, TC_K};

/// SRK binary interaction parameters `k_ij` (dimensionless) at
/// 313.15 K, symmetric, plant species order
/// (H2, CO, CO2, CH4, N2, O2, H2O, CH3OH). Calibrated against
/// the reference-simulator Gate 1 SRK TP-flash sweep (21 points:
/// V-402 50-105 bar / 30-55 C, V-401 30-35 bar / 35-50 C);
/// pairs not listed in the calibration are zero. Fitted values
/// are effective parameters for this SRK form over the swept
/// range, not databank constants.
pub const KIJ: [[f64; NC]; NC] = [
    [0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.28086132, 0.30770806],
    [0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.13665257, 0.047288448],
    [0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.028488107, -0.0025875591],
    [0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.023869045, -0.00018215882],
    [0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0089923919, -0.039721415],
    [0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0],
    [
        0.28086132,
        0.13665257,
        0.028488107,
        0.023869045,
        0.0089923919,
        0.0,
        0.0,
        -0.00021979812,
    ],
    [
        0.30770806,
        0.047288448,
        -0.0025875591,
        -0.00018215882,
        -0.039721415,
        0.0,
        -0.00021979812,
        0.0,
    ],
];

/// Temperature slope of `k_ij` per 100 K about 313.15 K
/// (dimensionless), same calibration and layout as [`KIJ`]:
/// `k_ij(T) = KIJ + KIJ_DT * (T - 313.15) / 100`.
pub const KIJ_DT: [[f64; NC]; NC] = [
    [0.0, 0.0, 0.0, 0.0, 0.0, 0.0, -0.00011894903, -0.0021290354],
    [0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0017992163, 0.030490169],
    [0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.00017048488, 0.0019552064],
    [0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0],
    [0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0],
    [0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0],
    [
        -0.00011894903,
        0.0017992163,
        0.00017048488,
        0.0,
        0.0,
        0.0,
        0.0,
        0.00028202769,
    ],
    [
        -0.0021290354,
        0.030490169,
        0.0019552064,
        0.0,
        0.0,
        0.0,
        0.00028202769,
        0.0,
    ],
];

/// Methane-composition slope of `k_ij` (dimensionless per unit
/// squared phase methane mole fraction), same layout as [`KIJ`]:
/// The composition terms add KIJ_CH4 z_CH4^2 and the cross
/// term KIJ_H2CH4 z_H2 z_CH4 to the temperature form above.
/// Gate 2 r5: the Gate 1 sweep vapour is hydrogen-rich
/// (z_CH4 about 0.04) while the coupled loop vapour is
/// methane-rich (about 0.46); constant pairs fitted to Gate 1
/// under-predicted dissolved crude CO2 by about 3.5 % and
/// crude CH4 by about 1.7 % at the loop composition, and no
/// constant-pair refit holds both bases inside 0.5 %. The
/// slope form is the first-order composition dependence a
/// Huron-Vidal-type mixing rule gives the effective pair
/// parameter; it vanishes toward the Gate 1 basis. The
/// hydrogen-methane cross term below carries the residual
/// composition trend across the coupled sweep: dissolved crude
/// CO2 was under-predicted by 0.9 % at the hydrogen-richer
/// purge and hot-converter loop compositions against 0.25 % at
/// nominal, at fixed methane fraction.
pub const KIJ_CH4: [[f64; NC]; NC] = [
    [0.0, 0.0, -0.75, 0.0, 0.0, 0.0, 0.0, 0.0],
    [0.0, 0.0, 0.15, 0.0, 0.0, 0.0, 0.0, 0.0],
    [-0.75, 0.15, 0.0, 0.75, 0.0, 0.0, -0.074, 0.0],
    [0.0, 0.0, 0.75, 0.0, 0.0, 0.0, 0.0, -0.009],
    [0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0],
    [0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0],
    [0.0, 0.0, -0.074, 0.0, 0.0, 0.0, 0.0, 0.0],
    [0.0, 0.0, 0.0, -0.009, 0.0, 0.0, 0.0, 0.0],
];

/// Pressure slope of the methane-composition slope (per bar
/// above 70 bar, clamped at 75 bar), same layout as [`KIJ`]:
/// the CO2-CH4 composition slope fitted at the 70 bar loop
/// over-predicted dissolved crude CO2 by 0.7 % at the 76.5 bar
/// loop point (Gate 2 r5); the clamp keeps the Gate 1 sweep
/// (to 105 bar, methane-lean) on the fitted basis.
pub const KIJ_CH4_P_SLOPE: [[f64; NC]; NC] = [
    [0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0],
    [0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0],
    [0.0, 0.0, 0.0, -0.025, 0.0, 0.0, 0.0, 0.0],
    [0.0, 0.0, -0.025, 0.0, 0.0, 0.0, 0.0, 0.0],
    [0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0],
    [0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0],
    [0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0],
    [0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0],
];

/// Hydrogen-methane cross-composition slope of `k_ij`
/// (dimensionless per unit phase `z_H2 z_CH4` product), same
/// layout as [`KIJ`]; see [`KIJ_CH4`].
pub const KIJ_H2CH4: [[f64; NC]; NC] = [
    [0.0, 0.0, 0.35, 0.0, 0.0, 0.0, 0.0, 0.0],
    [0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0],
    [0.35, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0],
    [0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0],
    [0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0],
    [0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0],
    [0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0],
    [0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0],
];

/// Additive correction to the Soave alpha `m` coefficient per
/// species (dimensionless), same Gate 1 calibration as [`KIJ`].
pub const ALPHA_DM: [f64; NC] = [
    0.0029792241,
    0.0011899211,
    3.3131229e-05,
    -0.00051712255,
    1.7499941e-05,
    0.0,
    0.0045088821,
    -0.0026158487,
];

fn get(a: &[f64; NC], i: usize) -> f64 {
    at_f64(a, i)
}
fn set(a: &mut [f64; NC], i: usize, v: f64) {
    if let Some(s) = a.get_mut(i) {
        *s = v;
    }
}
fn kij(i: usize, j: usize, t_k: f64, p_pa: f64, z_h2: f64, z_ch4: f64) -> f64 {
    let base = match KIJ.get(i) {
        Some(row) => at_f64(row, j),
        None => 0.0,
    };
    let slope = match KIJ_DT.get(i) {
        Some(row) => at_f64(row, j),
        None => 0.0,
    };
    let ch4_slope = match KIJ_CH4.get(i) {
        Some(row) => at_f64(row, j),
        None => 0.0,
    };
    let ch4_p_slope = match KIJ_CH4_P_SLOPE.get(i) {
        Some(row) => at_f64(row, j),
        None => 0.0,
    };
    let h2ch4_slope = match KIJ_H2CH4.get(i) {
        Some(row) => at_f64(row, j),
        None => 0.0,
    };
    base + slope * (t_k - 313.15) / 100.0 + (ch4_slope + ch4_p_slope * (p_pa / 1e5 - 70.0).clamp(0.0, 5.0)) * z_ch4 * z_ch4 + h2ch4_slope * z_h2 * z_ch4
}

/// Wilson correlation K-values (dimensionless) at `t_k` (K) and
/// `p_pa` (Pa): `K_i = (Pc_i/P) exp(5.37 (1+omega_i) (1-Tc_i/T))`.
pub fn wilson_k(t_k: f64, p_pa: f64) -> [f64; NC] {
    let mut k = [1.0; NC];
    for i in 0..NC {
        let v = (get(&PC_PA, i) / p_pa)
            * (5.37 * (1.0 + get(&OMEGA, i)) * (1.0 - get(&TC_K, i) / t_k)).exp();
        set(&mut k, i, v.clamp(1e-12, 1e12));
    }
    k
}

fn rr_f(z: &[f64; NC], k: &[f64; NC], psi: f64) -> f64 {
    let mut s = 0.0;
    for i in 0..NC {
        let d = get(k, i) - 1.0;
        s += get(z, i) * d / (1.0 + psi * d);
    }
    s
}
fn rr_df(z: &[f64; NC], k: &[f64; NC], psi: f64) -> f64 {
    let mut s = 0.0;
    for i in 0..NC {
        let d = get(k, i) - 1.0;
        let den = 1.0 + psi * d;
        s -= get(z, i) * d * d / (den * den);
    }
    s
}

/// Rachford-Rice vapour fraction by safeguarded Newton with the
/// analytic derivative; 0 or 1 at single-phase boundaries.
pub fn rachford_rice(z: &[f64; NC], k: &[f64; NC], psi0: f64) -> f64 {
    if rr_f(z, k, 0.0) <= 0.0 {
        return 0.0;
    }
    if rr_f(z, k, 1.0) >= 0.0 {
        return 1.0;
    }
    let (mut lo, mut hi) = (0.0f64, 1.0f64);
    let mut psi = psi0.clamp(1e-10, 1.0 - 1e-10);
    for _ in 0..100 {
        let f = rr_f(z, k, psi);
        if f.abs() < 1e-14 {
            break;
        }
        if f > 0.0 {
            lo = psi;
        } else {
            hi = psi;
        }
        let df = rr_df(z, k, psi);
        let next = if df < 0.0 { psi - f / df } else { f64::NAN };
        psi = if next > lo && next < hi {
            next
        } else {
            0.5 * (lo + hi)
        };
        if hi - lo < 1e-15 {
            break;
        }
    }
    psi.clamp(0.0, 1.0)
}

/// Rachford-Rice vapour fraction by plain bisection (reference).
pub fn rachford_rice_reference(z: &[f64; NC], k: &[f64; NC]) -> f64 {
    if rr_f(z, k, 0.0) <= 0.0 {
        return 0.0;
    }
    if rr_f(z, k, 1.0) >= 0.0 {
        return 1.0;
    }
    let (mut lo, mut hi) = (0.0f64, 1.0f64);
    for _ in 0..200 {
        let mid = 0.5 * (lo + hi);
        if rr_f(z, k, mid) > 0.0 {
            lo = mid;
        } else {
            hi = mid;
        }
    }
    0.5 * (lo + hi)
}

struct Pure {
    a: [f64; NC],
    b: [f64; NC],
}
fn pure_params(t_k: f64) -> Pure {
    let mut pure = Pure {
        a: [0.0; NC],
        b: [0.0; NC],
    };
    for i in 0..NC {
        let tc = get(&TC_K, i);
        let pc = get(&PC_PA, i);
        let w = get(&OMEGA, i);
        let m = 0.480 + 1.574 * w - 0.176 * w * w + get(&ALPHA_DM, i);
        let alpha = (1.0 + m * (1.0 - (t_k / tc).sqrt())).powi(2);
        set(&mut pure.a, i, 0.42748 * (R_SI * tc).powi(2) / pc * alpha);
        set(&mut pure.b, i, 0.08664 * R_SI * tc / pc);
    }
    pure
}

fn cubic_roots(a2: f64, a1: f64, a0: f64) -> [f64; 3] {
    let p = a1 - a2 * a2 / 3.0;
    let q = 2.0 * a2.powi(3) / 27.0 - a2 * a1 / 3.0 + a0;
    let shift = a2 / 3.0;
    let disc = (q / 2.0).powi(2) + (p / 3.0).powi(3);
    if disc > 0.0 {
        let s = disc.sqrt();
        let r = (-q / 2.0 + s).cbrt() + (-q / 2.0 - s).cbrt() - shift;
        [r, r, r]
    } else if p < 0.0 {
        let m = 2.0 * (-p / 3.0).sqrt();
        let arg = ((3.0 * q / (2.0 * p)) * (-3.0 / p).sqrt()).clamp(-1.0, 1.0);
        let theta = arg.acos() / 3.0;
        let mut roots = [0.0; 3];
        for (idx, slot) in roots.iter_mut().enumerate() {
            *slot = m * (theta - 2.0 * core::f64::consts::PI * idx as f64 / 3.0).cos() - shift;
        }
        roots
    } else {
        [-shift, -shift, -shift]
    }
}

/// SRK ln fugacity coefficients at composition `z`, `t_k` (K),
/// `p_pa` (Pa); `vapour` selects the largest compressibility root,
/// otherwise the smallest root above B.
pub fn srk_ln_phi(z: &[f64; NC], t_k: f64, p_pa: f64, vapour: bool) -> [f64; NC] {
    ln_phi_pure(z, t_k, p_pa, vapour, &pure_params(t_k))
}

fn ln_phi_pure(z: &[f64; NC], t_k: f64, p_pa: f64, vapour: bool, pure: &Pure) -> [f64; NC] {
    let mut a_mix = 0.0;
    let mut b_mix = 0.0;
    let mut cross = [0.0; NC];
    for i in 0..NC {
        b_mix += get(z, i) * get(&pure.b, i);
        let mut s = 0.0;
        for j in 0..NC {
            s += get(z, j) * (get(&pure.a, i) * get(&pure.a, j)).sqrt() * (1.0 - kij(i, j, t_k, p_pa, get(z, 0), get(z, 3)));
        }
        set(&mut cross, i, s);
        a_mix += get(z, i) * s;
    }
    let rt = R_SI * t_k;
    let big_a = a_mix * p_pa / (rt * rt);
    let big_b = b_mix * p_pa / rt;
    let roots = cubic_roots(-1.0, big_a - big_b - big_b * big_b, -big_a * big_b);
    let mut zfac = if vapour { f64::MIN } else { f64::MAX };
    for r in roots {
        if r > big_b + 1e-12 {
            zfac = if vapour { zfac.max(r) } else { zfac.min(r) };
        }
    }
    if !zfac.is_finite() || zfac == f64::MIN || zfac == f64::MAX {
        zfac = match roots.first() {
            Some(r) => *r,
            None => 1.0,
        };
    }
    let mut out = [0.0; NC];
    for i in 0..NC {
        let bi_b = get(&pure.b, i) / b_mix;
        let v = bi_b * (zfac - 1.0)
            - (zfac - big_b).ln()
            - big_a / big_b * (2.0 * get(&cross, i) / a_mix - bi_b) * ((zfac + big_b) / zfac).ln();
        set(&mut out, i, v);
    }
    out
}

/// TP flash result: vapour mole fraction, phase compositions and
/// K-values (all dimensionless), iteration count.
#[derive(Clone, Copy, Debug)]
pub struct FlashResult {
    pub vapor_frac: f64,
    pub x: [f64; NC],
    pub y: [f64; NC],
    pub k: [f64; NC],
    pub iterations: u32,
    pub two_phase: bool,
}

/// Warm-start state for [`flash_tp`]: ln K and vapour fraction
/// from a neighbouring flash.
#[derive(Clone, Copy, Debug)]
pub struct FlashWarm {
    pub ln_k: [f64; NC],
    pub vapor_frac: f64,
}
impl FlashResult {
    pub fn warm(&self) -> FlashWarm {
        let mut ln_k = [0.0; NC];
        for i in 0..NC {
            set(&mut ln_k, i, get(&self.k, i).max(1e-300).ln());
        }
        FlashWarm {
            ln_k,
            vapor_frac: self.vapor_frac,
        }
    }
}

fn normalize(z: &[f64; NC]) -> [f64; NC] {
    let tot: f64 = z.iter().sum();
    let mut out = [0.0; NC];
    if tot > 0.0 {
        for i in 0..NC {
            set(&mut out, i, (get(z, i) / tot).max(0.0));
        }
    }
    out
}

fn split(z: &[f64; NC], k: &[f64; NC], psi: f64) -> ([f64; NC], [f64; NC]) {
    let mut x = [0.0; NC];
    let mut y = [0.0; NC];
    for i in 0..NC {
        let xi = get(z, i) / (1.0 + psi * (get(k, i) - 1.0));
        set(&mut x, i, xi);
        set(&mut y, i, get(k, i) * xi);
    }
    (x, y)
}

fn flash_impl(
    z_in: &[f64; NC],
    t_k: f64,
    p_pa: f64,
    warm: Option<&FlashWarm>,
    fast: bool,
) -> FlashResult {
    let z = normalize(z_in);
    let pure = pure_params(t_k);
    let mut k = match warm {
        Some(w) => {
            let mut kk = [1.0; NC];
            for i in 0..NC {
                set(&mut kk, i, get(&w.ln_k, i).exp().clamp(1e-12, 1e12));
            }
            kk
        }
        None => wilson_k(t_k, p_pa),
    };
    let mut psi = match warm {
        Some(w) => w.vapor_frac.clamp(0.0, 1.0),
        None => 0.5,
    };
    let mut x = z;
    let mut y = z;
    let mut iters = 0u32;
    for it in 0..500u32 {
        iters = it + 1;
        psi = if fast {
            rachford_rice(&z, &k, psi)
        } else {
            rachford_rice_reference(&z, &k)
        };
        let (nx, ny) = split(&z, &k, psi);
        x = nx;
        y = ny;
        if psi <= 0.0 || psi >= 1.0 {
            break;
        }
        let (ln_l, ln_v) = if fast {
            (
                ln_phi_pure(&x, t_k, p_pa, false, &pure),
                ln_phi_pure(&y, t_k, p_pa, true, &pure),
            )
        } else {
            (
                srk_ln_phi(&x, t_k, p_pa, false),
                srk_ln_phi(&y, t_k, p_pa, true),
            )
        };
        let mut max_dln = 0.0f64;
        let mut k_new = k;
        for i in 0..NC {
            // Update K for absent species too: ln phi is finite at
            // infinite dilution, and leaving K at the Wilson seed
            // makes the exported K (and any split fraction derived
            // from it) discontinuous as z_i crosses zero.
            let ln_k_new = get(&ln_l, i) - get(&ln_v, i);
            let dln = ln_k_new - get(&k, i).ln();
            // Absent species do not gate convergence (their K is
            // still updated above the Wilson seed); present-species
            // trajectory is unchanged.
            if get(&z, i) > 0.0 {
                max_dln = max_dln.max(dln.abs());
            }
            set(
                &mut k_new,
                i,
                (get(&k, i).ln() + 0.85 * dln).exp().clamp(1e-14, 1e14),
            );
        }
        k = k_new;
        if max_dln < 1e-12 {
            psi = if fast {
                rachford_rice(&z, &k, psi)
            } else {
                rachford_rice_reference(&z, &k)
            };
            let (nx, ny) = split(&z, &k, psi);
            x = nx;
            y = ny;
            break;
        }
    }
    let two_phase = psi > 0.0 && psi < 1.0;
    if psi <= 0.0 {
        x = z;
        y = z;
        psi = 0.0;
    } else if psi >= 1.0 {
        x = z;
        y = z;
        psi = 1.0;
    }
    FlashResult {
        vapor_frac: psi,
        x,
        y,
        k,
        iterations: iters,
        two_phase,
    }
}

/// Optimised SRK TP flash (fixed arrays, analytic Rachford-Rice
/// derivative, optional warm start) at `t_k` (K), `p_pa` (Pa).
pub fn flash_tp(z: &[f64; NC], t_k: f64, p_pa: f64, warm: Option<&FlashWarm>) -> FlashResult {
    flash_impl(z, t_k, p_pa, warm, true)
}

/// Reference SRK TP flash (bisection Rachford-Rice, pure
/// parameters recomputed per fugacity evaluation).
pub fn flash_tp_reference(z: &[f64; NC], t_k: f64, p_pa: f64) -> FlashResult {
    flash_impl(z, t_k, p_pa, None, false)
}

#[cfg(test)]
mod tests {
    use super::*;

    // Gate 1 parity fixtures: (unit, P_bar, T_C, feed_z, psi,
    // vapour kmol/h per 100 feed, liquid kmol/h per 100 feed),
    // captured from the reference simulator SRK flash sweep.
    type Fixture = (&'static str, f64, f64, [f64; NC], f64, [f64; NC], [f64; NC]);
    const FIXTURES: &[Fixture] = &[
        (
            "V402",
            50.0,
            30.0,
            [0.66, 0.09, 0.05, 0.04, 0.015, 0.0, 0.01, 0.135],
            0.8558377028,
            [
                65.97829643,
                8.992692292,
                4.716651477,
                3.98230989,
                1.49871554,
                0.0,
                0.0211147426,
                0.3939961773,
            ],
            [
                0.02170312831,
                0.007308029222,
                0.2833486679,
                0.0176902498,
                0.001284534159,
                0.0,
                0.9788850988,
                13.10600323,
            ],
        ),
        (
            "V402",
            50.0,
            40.0,
            [0.66, 0.09, 0.05, 0.04, 0.015, 0.0, 0.01, 0.135],
            0.8589030504,
            [
                65.97405369,
                8.99197248,
                4.754425607,
                3.981799014,
                1.498581332,
                0.0,
                0.03529074952,
                0.6541964675,
            ],
            [
                0.02595082307,
                0.008028725078,
                0.2455745916,
                0.01820090978,
                0.001418634299,
                0.0,
                0.9647092558,
                12.84580413,
            ],
        ),
        (
            "V402",
            50.0,
            55.0,
            [0.66, 0.09, 0.05, 0.04, 0.015, 0.0, 0.01, 0.135],
            0.8662249446,
            [
                65.96747156,
                8.991014749,
                4.802429375,
                3.981463765,
                1.498402136,
                0.0,
                0.07201735171,
                1.309703326,
            ],
            [
                0.03252835835,
                0.008985942167,
                0.197570986,
                0.0185361605,
                0.00159779092,
                0.0,
                0.9279826164,
                12.1902984,
            ],
        ),
        (
            "V402",
            70.0,
            30.0,
            [0.66, 0.09, 0.05, 0.04, 0.015, 0.0, 0.01, 0.135],
            0.8538184762,
            [
                65.96900809,
                8.989706629,
                4.623694924,
                3.975599286,
                1.498190713,
                0.0,
                0.01627507308,
                0.3094063313,
            ],
            [
                0.03099900432,
                0.01029457341,
                0.3763052753,
                0.02440058357,
                0.001809296474,
                0.0,
                0.9837246889,
                13.1905924,
            ],
        ),
        (
            "V402",
            70.0,
            40.0,
            [0.66, 0.09, 0.05, 0.04, 0.015, 0.0, 0.01, 0.135],
            0.8563147187,
            [
                65.96280663,
                8.988636427,
                4.670538514,
                3.974737155,
                1.497992159,
                0.0,
                0.02699999032,
                0.5097891915,
            ],
            [
                0.03719462268,
                0.01136433887,
                0.3294616583,
                0.02526236452,
                0.002007747552,
                0.0,
                0.9730001806,
                12.99021384,
            ],
        ),
        (
            "V402",
            70.0,
            55.0,
            [0.66, 0.09, 0.05, 0.04, 0.015, 0.0, 0.01, 0.135],
            0.8620470762,
            [
                65.95277771,
                8.987092984,
                4.729307452,
                3.973846907,
                1.497705467,
                0.0,
                0.05445555095,
                1.00954903,
            ],
            [
                0.04722790292,
                0.01290714595,
                0.2706925304,
                0.02615282413,
                0.002294563531,
                0.0,
                0.9455445828,
                12.49045313,
            ],
        ),
        (
            "V402",
            85.0,
            30.0,
            [0.66, 0.09, 0.05, 0.04, 0.015, 0.0, 0.01, 0.135],
            0.8526642919,
            [
                65.96195531,
                8.987490957,
                4.561211858,
                3.970787705,
                1.497801499,
                0.0,
                0.01417272286,
                0.2730615514,
            ],
            [
                0.0380479734,
                0.0125098581,
                0.4387881784,
                0.02921225203,
                0.002198557308,
                0.0,
                0.9858272411,
                13.22693945,
            ],
        ),
        (
            "V402",
            85.0,
            40.0,
            [0.66, 0.09, 0.05, 0.04, 0.015, 0.0, 0.01, 0.135],
            0.854921639,
            [
                65.95430039,
                8.986162073,
                4.613646104,
                3.969662999,
                1.497555362,
                0.0,
                0.02339938025,
                0.4474882421,
            ],
            [
                0.04570413863,
                0.01383874538,
                0.3863539323,
                0.03033701928,
                0.00244473596,
                0.0,
                0.9766005389,
                13.05251132,
            ],
        ),
        (
            "V402",
            85.0,
            55.0,
            [0.66, 0.09, 0.05, 0.04, 0.015, 0.0, 0.01, 0.135],
            0.8599702716,
            [
                65.94167599,
                8.984183455,
                4.679157226,
                3.968356609,
                1.497188534,
                0.0,
                0.04685876738,
                0.8796577125,
            ],
            [
                0.05832794423,
                0.01581709485,
                0.320842622,
                0.0316432367,
                0.002811541741,
                0.0,
                0.9531410014,
                12.62034029,
            ],
        ),
        (
            "V402",
            105.0,
            30.0,
            [0.66, 0.09, 0.05, 0.04, 0.015, 0.0, 0.01, 0.135],
            0.851393342,
            [
                65.95250086,
                8.984580563,
                4.486297327,
                3.964663246,
                1.497289974,
                0.0,
                0.01233395121,
                0.2417608365,
            ],
            [
                0.04750458476,
                0.01542038406,
                0.5137028455,
                0.03533688682,
                0.002710053504,
                0.0,
                0.9876659198,
                13.2582383,
            ],
        ),
        (
            "V402",
            105.0,
            40.0,
            [0.66, 0.09, 0.05, 0.04, 0.015, 0.0, 0.01, 0.135],
            0.8534449339,
            [
                65.94289413,
                8.982908211,
                4.54484565,
                3.96318642,
                1.49698068,
                0.0,
                0.02024605052,
                0.3935159871,
            ],
            [
                0.05710654955,
                0.01709207868,
                0.4551544142,
                0.03681337829,
                0.003019298344,
                0.0,
                0.9797539345,
                13.10648426,
            ],
        ),
        (
            "V402",
            105.0,
            55.0,
            [0.66, 0.09, 0.05, 0.04, 0.015, 0.0, 0.01, 0.135],
            0.8578950167,
            [
                65.92682294,
                8.980353397,
                4.617855535,
                3.961325896,
                1.496508087,
                0.0,
                0.04021068449,
                0.7665143552,
            ],
            [
                0.0731801454,
                0.01964701424,
                0.3821445834,
                0.03867418276,
                0.003491870209,
                0.0,
                0.9597890978,
                12.73348316,
            ],
        ),
        (
            "V401",
            30.0,
            35.0,
            [0.66, 0.18, 0.06, 0.03, 0.01, 0.0, 0.06, 0.0],
            0.9414961338,
            [
                65.99999461,
                17.99999885,
                5.999348439,
                2.999995842,
                0.9999998397,
                0.0,
                0.150238676,
                0.0,
            ],
            [
                1.046720713e-05,
                2.309865735e-06,
                0.0006517026646,
                4.212697369e-06,
                1.589454705e-07,
                0.0,
                5.849759457,
                0.0,
            ],
        ),
        (
            "V401",
            30.0,
            42.0,
            [0.66, 0.18, 0.06, 0.03, 0.01, 0.0, 0.06, 0.0],
            0.9422279,
            [
                65.99998769,
                17.99999885,
                5.999322917,
                2.999994761,
                0.9999998397,
                0.0,
                0.2234867093,
                0.0,
            ],
            [
                1.425935436e-05,
                3.043012386e-06,
                0.0006765549105,
                5.287255612e-06,
                2.098648525e-07,
                0.0,
                5.776512951,
                0.0,
            ],
        ),
        (
            "V401",
            30.0,
            50.0,
            [0.66, 0.18, 0.06, 0.03, 0.01, 0.0, 0.06, 0.0],
            0.9434279799,
            [
                65.99998077,
                17.99999712,
                5.999299125,
                2.999993247,
                0.9999997316,
                0.0,
                0.3435283832,
                0.0,
            ],
            [
                1.980890157e-05,
                4.083313732e-06,
                0.0007009081482,
                6.723717332e-06,
                2.821994364e-07,
                0.0,
                5.656472169,
                0.0,
            ],
        ),
        (
            "V401",
            32.5,
            35.0,
            [0.66, 0.18, 0.06, 0.03, 0.01, 0.0, 0.06, 0.0],
            0.941394031,
            [
                65.99999461,
                17.99999885,
                5.999297827,
                2.99999541,
                0.9999998397,
                0.0,
                0.1401249833,
                0.0,
            ],
            [
                1.134924375e-05,
                2.499416248e-06,
                0.0007021404608,
                4.549367021e-06,
                1.720087384e-07,
                0.0,
                5.859871865,
                0.0,
            ],
        ),
        (
            "V401",
            32.5,
            42.0,
            [0.66, 0.18, 0.06, 0.03, 0.01, 0.0, 0.06, 0.0],
            0.9420755506,
            [
                65.99998769,
                17.99999885,
                5.99926971,
                2.999994328,
                0.9999997316,
                0.0,
                0.2083095126,
                0.0,
            ],
            [
                1.54755004e-05,
                3.296282362e-06,
                0.0007298906507,
                5.716519835e-06,
                2.273557174e-07,
                0.0,
                5.791691729,
                0.0,
            ],
        ),
        (
            "V401",
            32.5,
            50.0,
            [0.66, 0.18, 0.06, 0.03, 0.01, 0.0, 0.06, 0.0],
            0.9431918263,
            [
                65.99998077,
                17.99999712,
                5.999242024,
                2.999992814,
                0.9999996234,
                0.0,
                0.3199720019,
                0.0,
            ],
            [
                2.153311026e-05,
                4.430981696e-06,
                0.0007577044707,
                7.28318986e-06,
                3.062549449e-07,
                0.0,
                5.680028713,
                0.0,
            ],
        ),
        (
            "V401",
            35.0,
            35.0,
            [0.66, 0.18, 0.06, 0.03, 0.01, 0.0, 0.06, 0.0],
            0.9413069487,
            [
                65.99998769,
                17.99999885,
                5.999248081,
                2.999994977,
                0.9999997316,
                0.0,
                0.1314678259,
                0.0,
            ],
            [
                1.222944621e-05,
                2.687803399e-06,
                0.0007518206622,
                4.882628682e-06,
                1.849953384e-07,
                0.0,
                5.8685347,
                0.0,
            ],
        ),
        (
            "V401",
            35.0,
            42.0,
            [0.66, 0.18, 0.06, 0.03, 0.01, 0.0, 0.06, 0.0],
            0.941945076,
            [
                65.99998769,
                17.99999885,
                5.999217367,
                2.999993896,
                0.9999997316,
                0.0,
                0.1953160983,
                0.0,
            ],
            [
                1.668921577e-05,
                3.548115049e-06,
                0.000782478037,
                6.141704864e-06,
                2.447506667e-07,
                0.0,
                5.804683386,
                0.0,
            ],
        ),
        (
            "V401",
            35.0,
            50.0,
            [0.66, 0.18, 0.06, 0.03, 0.01, 0.0, 0.06, 0.0],
            0.9429895282,
            [
                65.99998077,
                17.99999538,
                5.999185789,
                2.999992165,
                0.9999997316,
                0.0,
                0.2998045558,
                0.0,
            ],
            [
                2.325380245e-05,
                4.776758991e-06,
                0.000813754974,
                7.837620326e-06,
                3.301835458e-07,
                0.0,
                5.700193401,
                0.0,
            ],
        ),
    ];

    #[test]
    fn flash_gate1_parity() {
        for (unit, p_bar, t_c, z, psi_ref, vap_ref, liq_ref) in FIXTURES {
            let r = flash_tp(z, t_c + 273.15, p_bar * 1e5, None);
            let psi_err = (r.vapor_frac - psi_ref).abs() / psi_ref.max(1e-9);
            assert!(
                psi_err < 0.001,
                "{unit} {p_bar}bar {t_c}C psi {} vs {psi_ref} rel {psi_err}",
                r.vapor_frac
            );
            for i in 0..NC {
                let vap = r.vapor_frac * get(&r.y, i) * 100.0;
                let liq = (1.0 - r.vapor_frac) * get(&r.x, i) * 100.0;
                for (got, want, phase) in
                    [(vap, get(vap_ref, i), "vap"), (liq, get(liq_ref, i), "liq")]
                {
                    if want > 0.01 {
                        let rel = (got - want).abs() / want;
                        assert!(
                            rel < 0.005,
                            "{unit} {p_bar}bar {t_c}C {phase}[{i}] {got} vs {want} rel {rel}"
                        );
                    }
                }
                let closure = (vap + liq - get(z, i) * 100.0).abs();
                assert!(closure <= 1e-3, "closure {closure}");
            }
        }
    }

    #[test]
    fn flash_opt_vs_unopt() {
        let feeds: [[f64; NC]; 2] = [
            [0.66, 0.09, 0.05, 0.04, 0.015, 0.0, 0.01, 0.135],
            [0.66, 0.18, 0.06, 0.03, 0.01, 0.0, 0.06, 0.0],
        ];
        for z in &feeds {
            for (p_bar, t_c) in [
                (50.0, 30.0),
                (85.0, 40.0),
                (105.0, 55.0),
                (30.0, 35.0),
                (35.0, 50.0),
            ] {
                let fast = flash_tp(z, t_c + 273.15, p_bar * 1e5, None);
                let warm = fast.warm();
                let warmed = flash_tp(z, t_c + 273.15, p_bar * 1e5, Some(&warm));
                let slow = flash_tp_reference(z, t_c + 273.15, p_bar * 1e5);
                for (a, b) in [(fast, slow), (warmed, slow)] {
                    assert!(
                        (a.vapor_frac - b.vapor_frac).abs() < 1e-6,
                        "psi {} vs {}",
                        a.vapor_frac,
                        b.vapor_frac
                    );
                    for i in 0..NC {
                        assert!((get(&a.x, i) - get(&b.x, i)).abs() < 1e-6);
                        assert!((get(&a.y, i) - get(&b.y, i)).abs() < 1e-6);
                    }
                }
            }
        }
    }

    #[test]
    fn flash_single_phase_bounds() {
        let mut z = [0.0; NC];
        set(&mut z, crate::MEOH, 1.0);
        let r = flash_tp(&z, 303.15, 50e5, None);
        assert!(r.vapor_frac < 0.01, "psi {}", r.vapor_frac);
        let mut z2 = [0.0; NC];
        set(&mut z2, crate::H2, 1.0);
        let r2 = flash_tp(&z2, 313.15, 50e5, None);
        assert!(r2.vapor_frac > 0.99, "psi {}", r2.vapor_frac);
    }
}

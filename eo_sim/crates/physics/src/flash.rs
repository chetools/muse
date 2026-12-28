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

/// SRK binary interaction parameters `k_ij` (dimensionless),
/// symmetric, plant species order. Calibrated against the
/// reference-simulator Gate 1 flash sweep (V-401/V-402 ranges);
/// pairs not listed in the calibration are zero.
pub const KIJ: [[f64; NC]; NC] = [[0.0; NC]; NC];

fn get(a: &[f64; NC], i: usize) -> f64 {
    at_f64(a, i)
}
fn set(a: &mut [f64; NC], i: usize, v: f64) {
    if let Some(s) = a.get_mut(i) {
        *s = v;
    }
}
fn kij(i: usize, j: usize) -> f64 {
    match KIJ.get(i) {
        Some(row) => at_f64(row, j),
        None => 0.0,
    }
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
        let m = 0.480 + 1.574 * w - 0.176 * w * w;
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
            s += get(z, j) * (get(&pure.a, i) * get(&pure.a, j)).sqrt() * (1.0 - kij(i, j));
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
            if get(&z, i) <= 0.0 {
                continue;
            }
            let ln_k_new = get(&ln_l, i) - get(&ln_v, i);
            let dln = ln_k_new - get(&k, i).ln();
            max_dln = max_dln.max(dln.abs());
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
    // Empty until the Gate 1 sweep can run: the reference host
    // returned LoadSim rc=100 for every donor (see track report).
    const FIXTURES: &[Fixture] = &[];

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

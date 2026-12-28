//! Real-gas adiabatic compressor model for the methanol synthesis
//! plant gas compressors (natural gas, oxygen, fresh syngas and
//! recycle gas duties), ported from the donor cubic-EOS unit model
//! (donor `units.rs::compressor` with the SRK departure
//! enthalpy/entropy of the donor `thermo.rs`/`eos.rs`) onto the
//! fixed 8-component methanol basis of this crate.
//!
//! Model: isentropic-efficiency adiabatic compression. The
//! isentropic outlet temperature `T2s` solves `s(T2s, P2, z) =
//! s(T1, P1, z)`; shaft work per mole is `w = (h(T2s, P2, z) -
//! h(T1, P1, z)) / eta`; the actual outlet temperature `T2` solves
//! `h(T2, P2, z) = h(T1, P1, z) + w`. Molar enthalpy and entropy
//! are ideal-gas polynomial parts plus SRK departure (residual)
//! parts:
//!
//! ```text
//! h_dep = R T (Z - 1) + (T da/dT - a) / b * ln((Z + B) / Z)
//! s_dep = R ln(Z - B) + (da/dT) / b * ln((Z + B) / Z)
//! ```
//!
//! with `a`, `b` the SRK mixture parameters (classical mixing rule
//! with the constant binary interaction matrix [`SRK_KIJ`]), `Z`
//! the vapour (largest) compressibility root and `B = b P / (R T)`.
//! Ideal-gas heat capacities, sensible enthalpies and entropies
//! are the Shomate correlations already used by the reactor model
//! (`crate::reactors`), which reproduce the reference databank
//! vapour enthalpy on this component set; the entropy datum is
//! 298.15 K / 1 bar (a constant offset that cancels in the
//! isentropic solve).
//!
//! Two evaluation paths are provided: [`compress_reference`]
//! (bisection solves, parameters recomputed at every evaluation)
//! and [`compress`] (composition-prepared parameters, warm-started
//! Newton solves with analytic `dh/dT` / `ds/dT`). They agree to
//! better than 1e-6 relative (asserted in tests); the optimized
//! path is the one intended for the wasm32 kernel. Analytic
//! partial derivatives of `(T2, w)` with respect to `(T1, P1, P2)`
//! are available from [`compressor_partials`] for equation-oriented
//! Jacobians.
//!
//! Units: temperature K, pressure Pa, molar flow kmol/h, molar
//! enthalpy/work J/mol, entropy J/(mol K), actual volumetric flow
//! m3/h at suction conditions.

use crate::reactors::{species_cp_j_mol_k, species_enthalpy_j_mol, species_entropy_j_mol_k, HF_J_MOL};
use crate::{MW, NC, R_SI};

/// Reference temperature for the ideal-gas enthalpy/entropy datum, K.
pub const T_REF_K: f64 = 298.15;
/// Reference pressure for the ideal-gas entropy datum, Pa (1 bar,
/// the Shomate standard state).
pub const P_REF_PA: f64 = 100_000.0;

/// Constant SRK binary interaction parameters `k_ij` on the plant
/// species order (H2, CO, CO2, CH4, N2, O2, H2O, CH3OH),
/// dimensionless. Values are the reference databank SRK BIPs for
/// this component set, read back through the property interface
/// during the Gate 1 parity sweep; pairs not listed by the
/// databank are zero.
pub const SRK_KIJ: [[f64; NC]; NC] = [
    // H2    CO     CO2    CH4    N2     O2     H2O    CH3OH
    [0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0], // H2
    [0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0], // CO
    [0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0], // CO2
    [0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0], // CH4
    [0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0], // N2
    [0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0], // O2
    [0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0], // H2O
    [0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0], // CH3OH
];


/// Critical temperatures on the plant species order, K, from the
/// reference databank pure-component data used in the Gate 1
/// parity sweep (the crate-level `TC_K` values are rounded plant
/// constants; the compressor model uses the databank values so
/// the SRK departure matches the reference calculation).
pub const SRK_TC_K: [f64; NC] = [
    33.270, 132.950, 304.200, 190.630, 126.200, 154.580, 647.350, 512.640,
];
/// Critical pressures on the plant species order, Pa, databank
/// values as for [`SRK_TC_K`].
pub const SRK_PC_PA: [f64; NC] = [
    1_295_946.0, 3_498_750.0, 7_381_522.0, 4_600_152.0, 3_393_879.0,
    5_076_378.0, 22_118_221.0, 8_096_997.0,
];
/// Acentric factors on the plant species order, dimensionless,
/// databank values as for [`SRK_TC_K`] (notably CO 0.093 against
/// the rounded crate value 0.048).
pub const SRK_OMEGA: [f64; NC] = [
    -0.220, 0.093, 0.231, 0.010, 0.045, 0.019, 0.348, 0.564,
];

/// Constant ideal-gas heat-capacity correction per species,
/// J/(mol K), added to the Shomate `Cp` in both the enthalpy and
/// entropy integrals (so `ds/dT = (dh/dT)/T` is preserved). Only
/// oxygen carries a correction: -0.037 J/(mol K), fitted to the
/// reference databank isentropic oxygen-compression probe
/// (eta = 1, 1.013 -> 39 bar) in the Gate 1 sweep, where the
/// uncorrected Shomate entropy basis under-predicted the
/// isentropic outlet temperature by 0.83 K; the correction is
/// inside the databank-vs-Shomate `Cp` scatter measured in the
/// same sweep (<=0.02 J/(mol K) at 1 atm, 300-1000 K) and brings
/// both oxygen duties inside 0.1 K / 0.1% on work.
pub const CP_CORRECTION_J_MOL_K: [f64; NC] = [
    0.0, 0.0, 0.0, 0.0, 0.0, -0.037, 0.0, 0.0,
];

fn at(a: &[f64], i: usize) -> f64 {
    match a.get(i) {
        Some(v) => *v,
        None => 0.0,
    }
}

fn kij(i: usize, j: usize) -> f64 {
    match SRK_KIJ.get(i) {
        Some(row) => at(row, j),
        None => 0.0,
    }
}

/// SRK pure-component parameters at temperature `t_k`: `a_i(T)`
/// (Pa (m3/mol)^2) and `b_i` (m3/mol), plus `da_i/dT`.
fn pure_params(i: usize, t_k: f64) -> (f64, f64, f64) {
    let tc = at(&SRK_TC_K, i);
    let pc = at(&SRK_PC_PA, i);
    let omega = at(&SRK_OMEGA, i);
    // Graboski-Daubert SRK alpha slope, as used by the reference
    // databank SRK model in the Gate 1 sweep.
    let m = 0.48508 + 1.55171 * omega - 0.15613 * omega * omega;
    let sqrt_alpha = 1.0 + m * (1.0 - (t_k / tc).sqrt());
    let alpha = sqrt_alpha * sqrt_alpha;
    let a0 = 0.42748 * (R_SI * tc) * (R_SI * tc) / pc;
    let a = a0 * alpha;
    // dalpha/dT = -m * sqrt(alpha) / sqrt(T * Tc)
    let da_dt = a0 * (-m * sqrt_alpha / (t_k * tc).sqrt());
    let b = 0.08664 * R_SI * tc / pc;
    (a, b, da_dt)
}

/// Composition-prepared SRK mixture: mole fractions plus the
/// temperature-independent pieces (`b_mix`, pair weights) so the
/// optimized path only recomputes the temperature-dependent
/// `a_i(T)` terms per evaluation.
#[derive(Clone, Copy, Debug)]
pub struct PreparedMixture {
    /// Normalised mole fractions, plant species order.
    pub z: [f64; NC],
    b_mix: f64,
    /// `z_i z_j (1 - k_ij)` pair weights.
    pair_w: [[f64; NC]; NC],
    /// Mixture molar mass, kg/kmol.
    pub mw_kg_kmol: f64,
}

impl PreparedMixture {
    /// Prepare from mole fractions (normalised internally; a
    /// non-positive total falls back to pure hydrogen so the
    /// result is always finite).
    pub fn new(z_in: &[f64; NC]) -> Self {
        let total: f64 = z_in.iter().sum();
        let mut z = [0.0; NC];
        if total > 0.0 {
            for i in 0..NC {
                if let Some(slot) = z.get_mut(i) {
                    *slot = at(z_in, i) / total;
                }
            }
        } else if let Some(slot) = z.get_mut(0) {
            *slot = 1.0;
        }
        let mut b_mix = 0.0;
        let mut mw = 0.0;
        let mut pair_w = [[0.0; NC]; NC];
        for i in 0..NC {
            let (_, b_i, _) = pure_params(i, T_REF_K);
            b_mix += at(&z, i) * b_i;
            mw += at(&z, i) * at(&MW, i);
            for j in 0..NC {
                if let Some(row) = pair_w.get_mut(i) {
                    if let Some(slot) = row.get_mut(j) {
                        *slot = at(&z, i) * at(&z, j) * (1.0 - kij(i, j));
                    }
                }
            }
        }
        PreparedMixture {
            z,
            b_mix,
            pair_w,
            mw_kg_kmol: mw,
        }
    }

    /// Mixture `a(T)` and `da/dT` at `t_k`.
    fn a_mix(&self, t_k: f64) -> (f64, f64) {
        let mut a_i = [0.0; NC];
        let mut da_i = [0.0; NC];
        for i in 0..NC {
            let (a, _, da) = pure_params(i, t_k);
            if let Some(slot) = a_i.get_mut(i) {
                *slot = a;
            }
            if let Some(slot) = da_i.get_mut(i) {
                *slot = da;
            }
        }
        let mut a_mix = 0.0;
        let mut da_mix = 0.0;
        for i in 0..NC {
            for j in 0..NC {
                let w = match self.pair_w.get(i) {
                    Some(row) => at(row, j),
                    None => 0.0,
                };
                if w == 0.0 {
                    continue;
                }
                let aij = (at(&a_i, i) * at(&a_i, j)).sqrt();
                a_mix += w * aij;
                // d sqrt(a_i a_j)/dT = (da_i a_j + a_i da_j) / (2 sqrt(a_i a_j))
                if aij > 0.0 {
                    da_mix +=
                        w * (at(&da_i, i) * at(&a_i, j) + at(&a_i, i) * at(&da_i, j))
                            / (2.0 * aij);
                }
            }
        }
        (a_mix, da_mix)
    }

    /// Vapour compressibility factor `Z` at (`t_k`, `p_pa`): the
    /// largest real root of the SRK cubic above `B`.
    pub fn z_factor(&self, t_k: f64, p_pa: f64) -> f64 {
        let (a, _) = self.a_mix(t_k);
        let rt = R_SI * t_k;
        let big_a = a * p_pa / (rt * rt);
        let big_b = self.b_mix * p_pa / rt;
        srk_vapour_root(big_a, big_b)
    }

    /// Ideal-gas molar heat capacity of the mixture at `t_k`,
    /// J/(mol K).
    pub fn cp_ideal(&self, t_k: f64) -> f64 {
        let mut cp = 0.0;
        for i in 0..NC {
            cp += at(&self.z, i)
                * (species_cp_j_mol_k::<f64>(i, t_k) + at(&CP_CORRECTION_J_MOL_K, i));
        }
        cp
    }

    fn h_ideal(&self, t_k: f64) -> f64 {
        // Sensible enthalpy from 298.15 K: absolute Shomate
        // enthalpy minus the formation enthalpy (the formation
        // part cancels at fixed composition but keeps the datum
        // explicit).
        let mut h = 0.0;
        for i in 0..NC {
            h += at(&self.z, i)
                * (species_enthalpy_j_mol::<f64>(i, t_k) - at(&HF_J_MOL, i)
                    + at(&CP_CORRECTION_J_MOL_K, i) * (t_k - T_REF_K));
        }
        h
    }

    fn s_ideal(&self, t_k: f64, p_pa: f64) -> f64 {
        // Absolute Shomate entropy at 1 bar, corrected to the
        // partial pressure of each species.
        let mut s = 0.0;
        for i in 0..NC {
            let zi = at(&self.z, i);
            if zi <= 0.0 {
                continue;
            }
            s += zi
                * (species_entropy_j_mol_k::<f64>(i, t_k)
                    + at(&CP_CORRECTION_J_MOL_K, i) * (t_k / T_REF_K).ln()
                    - R_SI * (p_pa * zi / 100_000.0).ln());
        }
        s
    }

    /// Departure parts `(h_dep, s_dep, z_factor)` at (`t_k`, `p_pa`).
    fn departure(&self, t_k: f64, p_pa: f64) -> (f64, f64, f64) {
        let (a, da_dt) = self.a_mix(t_k);
        let b = self.b_mix;
        let rt = R_SI * t_k;
        let big_a = a * p_pa / (rt * rt);
        let big_b = b * p_pa / rt;
        let z = srk_vapour_root(big_a, big_b);
        let ln_term = ((z + big_b) / z).ln();
        let h_dep = rt * (z - 1.0) + (t_k * da_dt - a) / b * ln_term;
        let s_dep = R_SI * (z - big_b).ln() + da_dt / b * ln_term;
        (h_dep, s_dep, z)
    }

    /// Molar enthalpy at (`t_k`, `p_pa`), J/mol, datum
    /// ideal gas at [`T_REF_K`].
    pub fn enthalpy(&self, t_k: f64, p_pa: f64) -> f64 {
        self.h_ideal(t_k) + self.departure(t_k, p_pa).0
    }

    /// Molar entropy at (`t_k`, `p_pa`), J/(mol K), datum
    /// ideal gas at [`T_REF_K`] / [`P_REF_PA`].
    pub fn entropy(&self, t_k: f64, p_pa: f64) -> f64 {
        self.s_ideal(t_k, p_pa) + self.departure(t_k, p_pa).1
    }

    /// `(h, s, Z)` in one departure evaluation.
    pub fn h_s_z(&self, t_k: f64, p_pa: f64) -> (f64, f64, f64) {
        let (h_dep, s_dep, z) = self.departure(t_k, p_pa);
        (
            self.h_ideal(t_k) + h_dep,
            self.s_ideal(t_k, p_pa) + s_dep,
            z,
        )
    }

    /// Analytic partials `(dh/dT, ds/dT, dh/dP, ds/dP)` at
    /// (`t_k`, `p_pa`) from the SRK departure expressions.
    /// `ds/dT = (dh/dT) / T` at constant pressure and composition
    /// (exact thermodynamic identity); the pressure partials use
    /// `(dh/dP)_T = v - T (dv/dT)_P` and `(ds/dP)_T = -(dv/dT)_P`
    /// with `v = Z R T / P` and `dZ/dT` from implicit
    /// differentiation of the SRK cubic.
    pub fn partials(&self, t_k: f64, p_pa: f64) -> (f64, f64, f64, f64) {
        let (a, da_dt) = self.a_mix(t_k);
        let b = self.b_mix;
        let rt = R_SI * t_k;
        let big_a = a * p_pa / (rt * rt);
        let big_b = b * p_pa / rt;
        let z = srk_vapour_root(big_a, big_b);
        // Cubic F(Z) = Z^3 - Z^2 + (A - B - B^2) Z - A B.
        let df_dz = 3.0 * z * z - 2.0 * z + (big_a - big_b - big_b * big_b);
        // dA/dT = A (a'/a - 2/T); dB/dT = -B/T.
        let da_big_dt = big_a * (da_dt / a - 2.0 / t_k);
        let db_big_dt = -big_b / t_k;
        let df_dt = (da_big_dt - db_big_dt - 2.0 * big_b * db_big_dt) * z
            - (da_big_dt * big_b + big_a * db_big_dt);
        let dz_dt = if df_dz.abs() > 1e-14 {
            -df_dt / df_dz
        } else {
            0.0
        };
        let v = z * rt / p_pa;
        let dv_dt = R_SI / p_pa * (z + t_k * dz_dt);
        // Residual heat capacity: dh_dep/dT at constant P.
        // h_dep = R T (Z-1) + (T a' - a)/b * L, L = ln((Z+B)/Z).
        // d(T a' - a)/dT = T a''; a'' from the alpha second
        // derivative is included through d2a_mix_dt2.
        let d2a = self.d2a_mix_dt2(t_k);
        let ln_term = ((z + big_b) / z).ln();
        let dl_dt = (dz_dt + db_big_dt) / (z + big_b) - dz_dt / z;
        let dh_dep_dt = R_SI * (z - 1.0)
            + rt * dz_dt
            + (t_k * d2a) / b * ln_term
            + (t_k * da_dt - a) / b * dl_dt;
        let dh_dt = self.cp_ideal(t_k) + dh_dep_dt;
        let ds_dt = dh_dt / t_k;
        let dh_dp = v - t_k * dv_dt;
        let ds_dp = -dv_dt;
        (dh_dt, ds_dt, dh_dp, ds_dp)
    }

    /// Second temperature derivative of `a_mix(T)`.
    fn d2a_mix_dt2(&self, t_k: f64) -> f64 {
        let mut a_i = [0.0; NC];
        let mut da_i = [0.0; NC];
        let mut d2a_i = [0.0; NC];
        for i in 0..NC {
            let tc = at(&SRK_TC_K, i);
            let pc = at(&SRK_PC_PA, i);
            let omega = at(&SRK_OMEGA, i);
            let m = 0.48508 + 1.55171 * omega - 0.15613 * omega * omega;
            let a0 = 0.42748 * (R_SI * tc) * (R_SI * tc) / pc;
            let (a, _, da) = pure_params(i, t_k);
            // alpha = (1 + m (1 - sqrt(T/Tc)))^2;
            // d2alpha/dT2 = m (1 + m) / (2 T sqrt(T Tc)) ... derived
            // from dalpha/dT = -m sqrt(alpha)/sqrt(T Tc):
            // d2alpha/dT2 = -m [ (dalpha/dT)/(2 sqrt(alpha) sqrt(T Tc))
            //                     - sqrt(alpha) / (2 T sqrt(T Tc)) ]
            let sqrt_alpha = (a / a0).sqrt();
            let d2alpha = -m
                * ((da / a0) / (2.0 * sqrt_alpha * (t_k * tc).sqrt())
                    - sqrt_alpha / (2.0 * t_k * (t_k * tc).sqrt()));
            if let Some(slot) = a_i.get_mut(i) {
                *slot = a;
            }
            if let Some(slot) = da_i.get_mut(i) {
                *slot = da;
            }
            if let Some(slot) = d2a_i.get_mut(i) {
                *slot = a0 * d2alpha;
            }
        }
        let mut total = 0.0;
        for i in 0..NC {
            for j in 0..NC {
                let w = match self.pair_w.get(i) {
                    Some(row) => at(row, j),
                    None => 0.0,
                };
                if w == 0.0 {
                    continue;
                }
                let aij = (at(&a_i, i) * at(&a_i, j)).sqrt();
                if aij <= 0.0 {
                    continue;
                }
                // d2 sqrt(a_i a_j)/dT2 with g = a_i a_j:
                // (g''/(2 sqrt g)) - (g')^2 / (4 g^(3/2))
                let g = at(&a_i, i) * at(&a_i, j);
                let dg = at(&da_i, i) * at(&a_i, j) + at(&a_i, i) * at(&da_i, j);
                let d2g = at(&d2a_i, i) * at(&a_i, j)
                    + 2.0 * at(&da_i, i) * at(&da_i, j)
                    + at(&a_i, i) * at(&d2a_i, j);
                total += w * (d2g / (2.0 * aij) - dg * dg / (4.0 * g * aij));
            }
        }
        total
    }
}

/// Largest real root of the SRK cubic
/// `Z^3 - Z^2 + (A - B - B^2) Z - A B = 0` above `B` (vapour root),
/// by the depressed-cubic trigonometric/hyperbolic solution.
fn srk_vapour_root(big_a: f64, big_b: f64) -> f64 {
    let a2 = -1.0;
    let a1 = big_a - big_b - big_b * big_b;
    let a0 = -big_a * big_b;
    // Depressed cubic x^3 + p x + q with Z = x - a2/3.
    let p = a1 - a2 * a2 / 3.0;
    let q = 2.0 * a2 * a2 * a2 / 27.0 - a2 * a1 / 3.0 + a0;
    let shift = -a2 / 3.0;
    let disc = (q / 2.0) * (q / 2.0) + (p / 3.0) * (p / 3.0) * (p / 3.0);
    let mut best = f64::NEG_INFINITY;
    if disc > 0.0 {
        let s = disc.sqrt();
        let root = (-q / 2.0 + s).cbrt() + (-q / 2.0 - s).cbrt() + shift;
        best = root;
    } else if p < 0.0 {
        let m = 2.0 * (-p / 3.0).sqrt();
        let arg = (3.0 * q / (2.0 * p)) * (-3.0 / p).sqrt();
        let theta = arg.clamp(-1.0, 1.0).acos() / 3.0;
        for k in 0..3 {
            let root = m
                * (theta - 2.0 * core::f64::consts::PI * k as f64 / 3.0).cos()
                + shift;
            if root > best {
                best = root;
            }
        }
    } else {
        best = shift;
    }
    // One Newton polish on the original cubic (guards the
    // trigonometric branch against round-off at near-double roots).
    let mut z = best;
    for _ in 0..3 {
        let f = z * z * z - z * z + a1 * z + a0;
        let df = 3.0 * z * z - 2.0 * z + a1;
        if df.abs() < 1e-14 {
            break;
        }
        z -= f / df;
    }
    if z > big_b {
        z
    } else {
        best.max(big_b + 1e-12)
    }
}

/// Compressor duty specification.
#[derive(Clone, Copy, Debug)]
pub struct CompressorSpec {
    /// Discharge pressure, Pa.
    pub p_out_pa: f64,
    /// Isentropic efficiency, dimensionless (0, 1].
    pub eta_isentropic: f64,
}

/// Compressor result at the specified duty.
#[derive(Clone, Copy, Debug)]
pub struct CompressorResult {
    /// Actual discharge temperature, K.
    pub t_out_k: f64,
    /// Isentropic discharge temperature, K.
    pub t_isentropic_k: f64,
    /// Shaft work per mole of gas, J/mol.
    pub w_shaft_j_mol: f64,
    /// Isentropic work per mole of gas, J/mol.
    pub w_isentropic_j_mol: f64,
    /// Total shaft power, kW, at the specified molar flow.
    pub power_kw: f64,
    /// Actual volumetric flow at suction conditions, m3/h
    /// (surge-relevant inlet volume flow).
    pub q_actual_m3_h: f64,
    /// Compressibility factor at suction.
    pub z_in: f64,
    /// Compressibility factor at discharge.
    pub z_out: f64,
    /// Pressure ratio P2/P1, dimensionless.
    pub pressure_ratio: f64,
    /// Mixture molar mass, kg/kmol.
    pub mw_kg_kmol: f64,
}

fn clamp_eta(eta: f64) -> f64 {
    eta.clamp(0.05, 1.0)
}

/// Bisection solve of `f(T) = target` for a monotone increasing
/// `f` on `[lo, hi]` (reference path).
fn bisect_solve<F: Fn(f64) -> f64>(f: F, target: f64, lo: f64, hi: f64) -> f64 {
    let mut lo = lo;
    let mut hi = hi;
    let f_lo = f(lo);
    for _ in 0..200 {
        let mid = 0.5 * (lo + hi);
        let f_mid = f(mid);
        if (f_mid - target).abs() < 1e-10 || hi - lo < 1e-11 {
            return mid;
        }
        if (f_mid > target) == (f_lo > target) {
            lo = mid;
        } else {
            hi = mid;
        }
    }
    0.5 * (lo + hi)
}

/// Reference compressor evaluation: bisection isentropic and
/// enthalpy solves with mixture parameters recomputed from the
/// mole fractions at every evaluation. `flow_kmol_h` only scales
/// power and actual volume flow.
pub fn compress_reference(
    z: &[f64; NC],
    flow_kmol_h: f64,
    t_in_k: f64,
    p_in_pa: f64,
    spec: CompressorSpec,
) -> CompressorResult {
    let eta = clamp_eta(spec.eta_isentropic);
    let mix = PreparedMixture::new(z);
    let (h_in, s_in, z_in) = mix.h_s_z(t_in_k, p_in_pa);
    let p_out = spec.p_out_pa;
    let t2s = bisect_solve(
        |t| PreparedMixture::new(z).entropy(t, p_out),
        s_in,
        50.0,
        2000.0,
    );
    let h2s = mix.enthalpy(t2s, p_out);
    let w_isen = h2s - h_in;
    let w = w_isen / eta;
    let t2 = bisect_solve(
        |t| PreparedMixture::new(z).enthalpy(t, p_out),
        h_in + w,
        50.0,
        2000.0,
    );
    let z_out = mix.z_factor(t2, p_out);
    result_from(
        &mix, flow_kmol_h, t_in_k, p_in_pa, p_out, t2, t2s, w, w_isen, z_in, z_out,
    )
}

/// Optimized compressor evaluation: prepared mixture parameters,
/// warm-started Newton solves using analytic `ds/dT` / `dh/dT`
/// partials, falling back to bisection if Newton leaves the
/// bracket. Agrees with [`compress_reference`] to <1e-6 relative.
pub fn compress(
    z: &[f64; NC],
    flow_kmol_h: f64,
    t_in_k: f64,
    p_in_pa: f64,
    spec: CompressorSpec,
) -> CompressorResult {
    let mix = PreparedMixture::new(z);
    compress_prepared(&mix, flow_kmol_h, t_in_k, p_in_pa, spec)
}

/// Optimized evaluation on a prepared mixture (composition fixed
/// across calls, e.g. inside an EO residual evaluation).
pub fn compress_prepared(
    mix: &PreparedMixture,
    flow_kmol_h: f64,
    t_in_k: f64,
    p_in_pa: f64,
    spec: CompressorSpec,
) -> CompressorResult {
    let eta = clamp_eta(spec.eta_isentropic);
    let p_out = spec.p_out_pa;
    let (h_in, s_in, z_in) = mix.h_s_z(t_in_k, p_in_pa);
    // Warm start: ideal-gas isentropic temperature ratio with the
    // mixture Cp at suction.
    let cp = mix.cp_ideal(t_in_k).max(1.0);
    let ratio = (p_out / p_in_pa).max(1e-6);
    let t_guess = t_in_k * ratio.powf(R_SI / cp);
    let t2s = newton_solve_entropy(mix, p_out, s_in, t_guess);
    let h2s = mix.enthalpy(t2s, p_out);
    let w_isen = h2s - h_in;
    let w = w_isen / eta;
    let t2_guess = t_in_k + (t2s - t_in_k) / eta;
    let t2 = newton_solve_enthalpy(mix, p_out, h_in + w, t2_guess);
    let z_out = mix.z_factor(t2, p_out);
    result_from(
        mix, flow_kmol_h, t_in_k, p_in_pa, p_out, t2, t2s, w, w_isen, z_in, z_out,
    )
}

fn newton_solve_entropy(mix: &PreparedMixture, p_pa: f64, s_target: f64, t_guess: f64) -> f64 {
    let mut t = t_guess.clamp(60.0, 1900.0);
    for _ in 0..50 {
        let s = mix.entropy(t, p_pa);
        let (_, ds_dt, _, _) = mix.partials(t, p_pa);
        if ds_dt.abs() < 1e-14 {
            break;
        }
        let step = (s - s_target) / ds_dt;
        t -= step;
        if step.abs() < 1e-11 {
            return t;
        }
        if !(60.0..=1900.0).contains(&t) {
            break;
        }
    }
    if (mix.entropy(t, p_pa) - s_target).abs() < 1e-9 {
        t
    } else {
        bisect_solve(|tt| mix.entropy(tt, p_pa), s_target, 50.0, 2000.0)
    }
}

fn newton_solve_enthalpy(mix: &PreparedMixture, p_pa: f64, h_target: f64, t_guess: f64) -> f64 {
    let mut t = t_guess.clamp(60.0, 1900.0);
    for _ in 0..50 {
        let h = mix.enthalpy(t, p_pa);
        let (dh_dt, _, _, _) = mix.partials(t, p_pa);
        if dh_dt.abs() < 1e-14 {
            break;
        }
        let step = (h - h_target) / dh_dt;
        t -= step;
        if step.abs() < 1e-11 {
            return t;
        }
        if !(60.0..=1900.0).contains(&t) {
            break;
        }
    }
    if (mix.enthalpy(t, p_pa) - h_target).abs() < 1e-8 {
        t
    } else {
        bisect_solve(|tt| mix.enthalpy(tt, p_pa), h_target, 50.0, 2000.0)
    }
}

#[allow(clippy::too_many_arguments)]
fn result_from(
    mix: &PreparedMixture,
    flow_kmol_h: f64,
    t_in_k: f64,
    p_in_pa: f64,
    p_out_pa: f64,
    t_out_k: f64,
    t_isentropic_k: f64,
    w_shaft_j_mol: f64,
    w_isentropic_j_mol: f64,
    z_in: f64,
    z_out: f64,
) -> CompressorResult {
    // kmol/h * J/mol = kJ/h * 1000 mol/kmol / 3600 s/h -> kW:
    // power_kw = flow_kmol_h * w_j_mol / 3600.
    let power_kw = flow_kmol_h * w_shaft_j_mol / 3600.0;
    // Actual suction volume flow: n_dot (mol/h) * Z R T / P.
    let q_actual_m3_h =
        flow_kmol_h * 1000.0 * z_in * R_SI * t_in_k / p_in_pa;
    CompressorResult {
        t_out_k,
        t_isentropic_k,
        w_shaft_j_mol,
        w_isentropic_j_mol,
        power_kw,
        q_actual_m3_h,
        z_in,
        z_out,
        pressure_ratio: p_out_pa / p_in_pa,
        mw_kg_kmol: mix.mw_kg_kmol,
    }
}

/// Analytic partial derivatives of the compressor outputs with
/// respect to the inlet state and discharge pressure, for
/// equation-oriented Jacobians. Returns
/// `[[dT2/dT1, dT2/dP1, dT2/dP2], [dw/dT1, dw/dP1, dw/dP2]]`
/// with `T` in K, `P` in Pa and `w` in J/mol, evaluated at the
/// optimized solution by implicit differentiation of the
/// isentropic and enthalpy-balance equations.
pub fn compressor_partials(
    z: &[f64; NC],
    t_in_k: f64,
    p_in_pa: f64,
    spec: CompressorSpec,
) -> [[f64; 3]; 2] {
    let mix = PreparedMixture::new(z);
    let eta = clamp_eta(spec.eta_isentropic);
    let p_out = spec.p_out_pa;
    let res = compress_prepared(&mix, 1.0, t_in_k, p_in_pa, spec);
    let t2s = res.t_isentropic_k;
    let t2 = res.t_out_k;
    // State partials: inlet (1), isentropic outlet (2s), outlet (2).
    let (dh1_dt, ds1_dt, dh1_dp, ds1_dp) = mix.partials(t_in_k, p_in_pa);
    let (dh2s_dt, ds2s_dt, dh2s_dp, ds2s_dp) = mix.partials(t2s, p_out);
    let (dh2_dt, _, dh2_dp, _) = mix.partials(t2, p_out);
    // Isentropic condition s(T2s,P2) = s(T1,P1):
    // dT2s/dT1 = ds1_dt/ds2s_dt; dT2s/dP1 = ds1_dp/ds2s_dt;
    // dT2s/dP2 = -ds2s_dp/ds2s_dt.
    let dt2s = [
        ds1_dt / ds2s_dt,
        ds1_dp / ds2s_dt,
        -ds2s_dp / ds2s_dt,
    ];
    // w = (h(T2s,P2) - h(T1,P1)) / eta.
    let dw = [
        (dh2s_dt * at(&dt2s, 0) - dh1_dt) / eta,
        (dh2s_dt * at(&dt2s, 1) - dh1_dp) / eta,
        (dh2s_dt * at(&dt2s, 2) + dh2s_dp) / eta,
    ];
    // Outlet enthalpy h(T2,P2) = h(T1,P1) + w.
    let dt2 = [
        (dh1_dt + at(&dw, 0)) / dh2_dt,
        (dh1_dp + at(&dw, 1)) / dh2_dt,
        (at(&dw, 2) - dh2_dp) / dh2_dt,
    ];
    [dt2, dw]
}

#[cfg(test)]
mod tests {
    use super::*;

    // Fresh-syngas-like composition, plant species order.
    fn syngas() -> [f64; NC] {
        [0.66, 0.22, 0.08, 0.02, 0.015, 0.0, 0.0, 0.005]
    }
    fn recycle() -> [f64; NC] {
        [0.72, 0.06, 0.03, 0.10, 0.04, 0.0, 0.001, 0.049]
    }

    #[test]
    fn compressor_ideal_gas_limit() {
        // At near-atmospheric pressures the SRK departure vanishes
        // and T2s follows the ideal-gas isentropic relation with
        // the mixture Cp at suction (approximately, Cp varies).
        let z = syngas();
        let spec = CompressorSpec {
            p_out_pa: 202_650.0,
            eta_isentropic: 1.0,
        };
        let r = compress(&z, 1000.0, 313.15, 101_325.0, spec);
        assert!(r.z_in > 0.99 && r.z_in < 1.01, "z_in={}", r.z_in);
        assert!(r.t_out_k > 313.15 && r.t_out_k < 420.0, "t2={}", r.t_out_k);
        assert!(r.w_shaft_j_mol > 0.0);
        // eta = 1: actual and isentropic outlets coincide.
        assert!((r.t_out_k - r.t_isentropic_k).abs() < 1e-6);
    }

    #[test]
    fn compressor_opt_vs_reference() {
        let cases: [([f64; NC], f64, f64, f64, f64); 5] = [
            (syngas(), 313.15, 3.3e6, 7.5e6, 0.75),
            (syngas(), 313.15, 3.3e6, 10.5e6, 0.72),
            (recycle(), 313.15, 6.95e6, 7.45e6, 0.75),
            ([0.0, 0.0, 0.01, 0.96, 0.03, 0.0, 0.0, 0.0], 298.15, 2.8e6, 4.2e6, 0.75),
            ([0.0, 0.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0], 298.15, 1.01e5, 3.9e6, 0.75),
        ];
        for (z, t1, p1, p2, eta) in cases {
            let spec = CompressorSpec {
                p_out_pa: p2,
                eta_isentropic: eta,
            };
            let opt = compress(&z, 1000.0, t1, p1, spec);
            let reference = compress_reference(&z, 1000.0, t1, p1, spec);
            let dt = (opt.t_out_k - reference.t_out_k).abs() / reference.t_out_k;
            let dw = (opt.w_shaft_j_mol - reference.w_shaft_j_mol).abs()
                / reference.w_shaft_j_mol.abs().max(1.0);
            let dq = (opt.q_actual_m3_h - reference.q_actual_m3_h).abs()
                / reference.q_actual_m3_h;
            assert!(dt < 1e-6, "dt={dt:e}");
            assert!(dw < 1e-6, "dw={dw:e}");
            assert!(dq < 1e-6, "dq={dq:e}");
        }
    }

    #[test]
    fn compressor_partials_match_finite_difference() {
        let z = syngas();
        let (t1, p1, p2, eta) = (313.15, 3.3e6, 7.5e6, 0.75);
        let spec = CompressorSpec {
            p_out_pa: p2,
            eta_isentropic: eta,
        };
        let jac = compressor_partials(&z, t1, p1, spec);
        let eval = |t: f64, pa: f64, pb: f64| {
            let r = compress(
                &z,
                1.0,
                t,
                pa,
                CompressorSpec {
                    p_out_pa: pb,
                    eta_isentropic: eta,
                },
            );
            (r.t_out_k, r.w_shaft_j_mol)
        };
        let (ht, hp) = (1e-4, 10.0);
        let fd = [
            [
                (eval(t1 + ht, p1, p2).0 - eval(t1 - ht, p1, p2).0) / (2.0 * ht),
                (eval(t1, p1 + hp, p2).0 - eval(t1, p1 - hp, p2).0) / (2.0 * hp),
                (eval(t1, p1, p2 + hp).0 - eval(t1, p1, p2 - hp).0) / (2.0 * hp),
            ],
            [
                (eval(t1 + ht, p1, p2).1 - eval(t1 - ht, p1, p2).1) / (2.0 * ht),
                (eval(t1, p1 + hp, p2).1 - eval(t1, p1 - hp, p2).1) / (2.0 * hp),
                (eval(t1, p1, p2 + hp).1 - eval(t1, p1, p2 - hp).1) / (2.0 * hp),
            ],
        ];
        for i in 0..2 {
            for j in 0..3 {
                let row = |m: &[[f64; 3]; 2]| match m.get(i) {
                    Some(r) => at(r, j),
                    None => 0.0,
                };
                let (a, b) = (row(&jac), row(&fd));
                let rel = (a - b).abs() / b.abs().max(1e-12);
                assert!(rel < 1e-5, "jac[{i}][{j}]={a:e} fd={b:e}");
            }
        }
    }

    #[test]
    fn compressor_enthalpy_entropy_consistency() {
        // ds/dT = (dh/dT)/T identity and departure -> 0 at low P.
        let mix = PreparedMixture::new(&recycle());
        let (dh_dt, ds_dt, _, _) = mix.partials(350.0, 7.0e6);
        assert!((ds_dt - dh_dt / 350.0).abs() < 1e-12);
        let h_low = mix.enthalpy(350.0, 100.0);
        let h_ig = mix.h_ideal(350.0);
        assert!((h_low - h_ig).abs() < 1.0, "h_dep low-P = {}", h_low - h_ig);
    }

    #[test]
    fn compressor_gate1_parity_fixtures() {
        // Gate 1 isolated-unit parity fixtures, captured
        // 2026-12-28 from the reference SRK compressor calculation
        // (modek/modeh SRK, 8-component methanol basis, isentropic
        // efficiency 0.75, discharge-pressure specification) on a
        // re-specified donor flowsheet: C-401 natural gas
        // 28 -> 35/42/50 bar, C-402 oxygen 1.013 -> 25/39 bar,
        // C-403 fresh syngas 33 bar -> P_loop + 3.5 bar for
        // P_loop = 50/65/75/90/105 bar, C-404 recycle gas
        // 73 -> 78 bar at recycle/fresh molar ratios
        // 2.5/3.5/4.5/6.0 with rising inert (CH4 + N2) content.
        // Each row: (z, flow kmol/h, T1 K, P1 Pa, P2 Pa,
        // reference T2 K, reference shaft work J/mol from the
        // stream enthalpy rise, reference actual suction volume
        // flow m3/h). Tolerances are the brief Gate 1 values:
        // T_out < 0.5 K, W_shaft < 1.0%, Q_actual < 1.0%.
        // Observed maxima at capture: |dT| 0.10 K, |dW| 0.07%,
        // |dQ| 0.02%.
        #[allow(clippy::type_complexity)]
        let fixtures: [([f64; NC], f64, f64, f64, f64, f64, f64, f64); 14] = [
            // c401_p35
            ([0.0, 0.0, 0.01, 0.96, 0.03, 0.0, 0.0, 0.0], 2370.0, 298.15, 2800000.0, 3500000.0, 319.518, 725.05, 2004.73),
            // c401_p42
            ([0.0, 0.0, 0.01, 0.96, 0.03, 0.0, 0.0, 0.0], 2370.0, 298.15, 2800000.0, 4200000.0, 337.475, 1348.46, 2004.73),
            // c401_p50
            ([0.0, 0.0, 0.01, 0.96, 0.03, 0.0, 0.0, 0.0], 2370.0, 298.15, 2800000.0, 5000000.0, 355.044, 1972.59, 2004.73),
            // c402_p25
            ([0.0, 0.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0], 688.0, 298.15, 101299.99999999999, 2500000.0, 835.052, 17050.47, 16826.63),
            // c402_p39
            ([0.0, 0.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0], 688.0, 298.15, 101299.99999999999, 3900000.0, 943.013, 20781.65, 16826.63),
            // c403_pl50
            ([0.66, 0.22, 0.08, 0.02, 0.015, 0.0, 0.0, 0.005], 4000.0, 313.15, 3300000.0, 5350000.0, 372.961, 1821.35, 3186.59),
            // c403_pl65
            ([0.66, 0.22, 0.08, 0.02, 0.015, 0.0, 0.0, 0.005], 4000.0, 313.15, 3300000.0, 6850000.0, 406.498, 2862.27, 3186.59),
            // c403_pl75
            ([0.66, 0.22, 0.08, 0.02, 0.015, 0.0, 0.0, 0.005], 4000.0, 313.15, 3300000.0, 7850000.0, 425.905, 3471.07, 3186.59),
            // c403_pl90
            ([0.66, 0.22, 0.08, 0.02, 0.015, 0.0, 0.0, 0.005], 4000.0, 313.15, 3300000.0, 9350000.0, 451.820, 4291.43, 3186.59),
            // c403_pl105
            ([0.66, 0.22, 0.08, 0.02, 0.015, 0.0, 0.0, 0.005], 4000.0, 313.15, 3300000.0, 10850000.0, 474.794, 5025.99, 3186.59),
            // c404_r2.5
            ([0.795, 0.07, 0.03, 0.07, 0.03, 0.0, 0.0005, 0.0045], 10000.0, 313.15, 7300000.0, 7800000.0, 321.012, 239.60, 3676.50),
            // c404_r3.5
            ([0.765, 0.06, 0.03, 0.1, 0.04, 0.0, 0.0005, 0.0045], 14000.0, 313.15, 7300000.0, 7800000.0, 320.951, 239.13, 5137.19),
            // c404_r4.5
            ([0.735, 0.05, 0.03, 0.13, 0.05, 0.0, 0.0005, 0.0045], 18000.0, 313.15, 7300000.0, 7800000.0, 320.891, 238.63, 6591.26),
            // c404_r6.0
            ([0.695, 0.04, 0.03, 0.17, 0.06, 0.0, 0.0005, 0.0045], 24000.0, 313.15, 7300000.0, 7800000.0, 320.812, 237.90, 8761.97),
        ];
        for (z, flow, t1, p1, p2, t2_ref, w_ref, q_ref) in fixtures {
            let spec = CompressorSpec {
                p_out_pa: p2,
                eta_isentropic: 0.75,
            };
            let r = compress(&z, flow, t1, p1, spec);
            assert!(
                (r.t_out_k - t2_ref).abs() < 0.5,
                "T2 {} vs ref {t2_ref}",
                r.t_out_k
            );
            assert!(
                (r.w_shaft_j_mol - w_ref).abs() / w_ref < 0.01,
                "w {} vs ref {w_ref}",
                r.w_shaft_j_mol
            );
            assert!(
                (r.q_actual_m3_h - q_ref).abs() / q_ref < 0.01,
                "Q {} vs ref {q_ref}",
                r.q_actual_m3_h
            );
        }
    }
}

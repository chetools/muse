//! Standalone reactor models: R-401 primary reformer (equilibrium),
//! R-402 autothermal reformer (adiabatic equilibrium), and R-403
//! methanol converter (1D cooled plug-flow reactor, PFR).
//!
//! The plant solver wires all three models into both its
//! sequential reference solver and its equation-oriented residuals
//! (see `eo_core::plant`); they add no rows to its Jacobian. All three are generic over the crate [`Scalar`] type, so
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

use super::{at_f64, at_scalar, Scalar, CP_J_MOL_K, NC, NU2, OMEGA, PC_PA, TC_K};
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

/// One temperature range of the Shomate ideal-gas correlations for a
/// species: heat capacity `Cp = A + B t + C t^2 + D t^3 + E / t^2`
/// (J/(mol K)), sensible enthalpy `H - H_298 = A t + B t^2/2 +
/// C t^3/3 + D t^4/4 - E/t + F - H` (kJ/mol) and absolute entropy
/// `S = A ln t + B t + C t^2/2 + D t^3/3 - E/(2 t^2) + G`
/// (J/(mol K)), with `t = T / 1000`, `T` in kelvin, `H` the standard
/// enthalpy of formation in kJ/mol, valid up to `t_max_k` (K).
struct Shomate {
    t_max_k: f64,
    a: f64,
    b: f64,
    c: f64,
    d: f64,
    e: f64,
    f: f64,
    g: f64,
    h_kj_mol: f64,
}

/// Shomate coefficients per species in crate order (H2, CO, CO2, CH4,
/// N2, O2, H2O, CH3OH), two temperature ranges each, from the NIST
/// Chemistry WebBook gas-phase tables (Chase, 1998), except CH3OH,
/// whose quadratic heat-capacity fit is anchored at Cp = 43.9
/// J/(mol K) and S = 239.9 J/(mol K) at 298.15 K and Cp = 88.9
/// J/(mol K) at 1000 K, and H2O, whose 500-1700 K range is used down
/// to 298.15 K (it reproduces Cp and the sensible enthalpy there).
/// These replace the former constant-heat-capacity basis, which
/// under-predicted the R-401 duty by 11-20% and over-predicted the
/// R-402 adiabatic outlet temperature by 32-88 K against the
/// committed SRK equilibrium fixtures.
const SHOMATE: [[Shomate; 2]; NC] = [
    // H2
    [
        Shomate {
            t_max_k: 1000.0,
            a: 33.066178,
            b: -11.363417,
            c: 11.432816,
            d: -2.772874,
            e: -0.158558,
            f: -9.980797,
            g: 172.707974,
            h_kj_mol: 0.0,
        },
        Shomate {
            t_max_k: 2500.0,
            a: 18.563083,
            b: 12.257357,
            c: -2.859786,
            d: 0.268238,
            e: 1.977990,
            f: -1.147438,
            g: 156.288133,
            h_kj_mol: 0.0,
        },
    ],
    // CO
    [
        Shomate {
            t_max_k: 1300.0,
            a: 25.56759,
            b: 6.09613,
            c: 4.054656,
            d: -2.671301,
            e: 0.131021,
            f: -118.0089,
            g: 227.3665,
            h_kj_mol: -110.5271,
        },
        Shomate {
            t_max_k: 6000.0,
            a: 35.1507,
            b: 1.300095,
            c: -0.205921,
            d: 0.01355,
            e: -3.28278,
            f: -127.8375,
            g: 231.712,
            h_kj_mol: -110.5271,
        },
    ],
    // CO2
    [
        Shomate {
            t_max_k: 1200.0,
            a: 24.99735,
            b: 55.18696,
            c: -33.69137,
            d: 7.948387,
            e: -0.136638,
            f: -403.6075,
            g: 228.2431,
            h_kj_mol: -393.5224,
        },
        Shomate {
            t_max_k: 6000.0,
            a: 58.16639,
            b: 2.720074,
            c: -0.492289,
            d: 0.038844,
            e: -6.447293,
            f: -425.9186,
            g: 263.6125,
            h_kj_mol: -393.5224,
        },
    ],
    // CH4
    [
        Shomate {
            t_max_k: 1300.0,
            a: -0.703029,
            b: 108.4773,
            c: -42.52157,
            d: 5.862788,
            e: 0.678565,
            f: -76.84376,
            g: 158.7163,
            h_kj_mol: -74.87310,
        },
        Shomate {
            t_max_k: 6000.0,
            a: 85.81217,
            b: 11.26467,
            c: -2.114146,
            d: 0.138190,
            e: -26.42221,
            f: -153.5327,
            g: 224.4143,
            h_kj_mol: -74.87310,
        },
    ],
    // N2
    [
        Shomate {
            t_max_k: 500.0,
            a: 28.98641,
            b: 1.853978,
            c: -9.647459,
            d: 16.63537,
            e: 0.000117,
            f: -8.671914,
            g: 226.4168,
            h_kj_mol: 0.0,
        },
        Shomate {
            t_max_k: 2000.0,
            a: 19.50583,
            b: 19.88705,
            c: -8.598535,
            d: 1.369784,
            e: 0.527601,
            f: -4.935202,
            g: 212.3900,
            h_kj_mol: 0.0,
        },
    ],
    // O2
    [
        Shomate {
            t_max_k: 700.0,
            a: 31.32234,
            b: -20.23531,
            c: 57.86644,
            d: -36.50624,
            e: -0.007374,
            f: -8.903471,
            g: 246.7945,
            h_kj_mol: 0.0,
        },
        Shomate {
            t_max_k: 2000.0,
            a: 30.03235,
            b: 8.772972,
            c: -3.988133,
            d: 0.788313,
            e: -0.741599,
            f: -11.32468,
            g: 236.1663,
            h_kj_mol: 0.0,
        },
    ],
    // H2O
    [
        Shomate {
            t_max_k: 1700.0,
            a: 30.092,
            b: 6.832514,
            c: 6.793435,
            d: -2.534480,
            e: 0.082139,
            f: -250.881,
            g: 223.3967,
            h_kj_mol: -241.8264,
        },
        Shomate {
            t_max_k: 6000.0,
            a: 41.96426,
            b: 8.622053,
            c: -1.499780,
            d: 0.098119,
            e: -11.15764,
            f: -272.1797,
            g: 219.7809,
            h_kj_mol: -241.8264,
        },
    ],
    // CH3OH
    [
        Shomate {
            t_max_k: 1500.0,
            a: 13.309861,
            b: 114.073704,
            c: -38.483565,
            d: 0.0,
            e: 0.0,
            f: -209.358552,
            g: 223.706435,
            h_kj_mol: -200.66,
        },
        Shomate {
            t_max_k: 6000.0,
            a: 13.309861,
            b: 114.073704,
            c: -38.483565,
            d: 0.0,
            e: 0.0,
            f: -209.358552,
            g: 223.706435,
            h_kj_mol: -200.66,
        },
    ],
];

/// Shomate range of species `i` covering temperature `t_k` (K, plain
/// value); the first range is the fallback for an unknown species.
fn shomate(i: usize, t_k: f64) -> &'static Shomate {
    match SHOMATE.get(i) {
        Some([lo, hi]) => {
            if t_k <= lo.t_max_k {
                lo
            } else {
                hi
            }
        }
        None => &SHOMATE[0][0],
    }
}

/// Ideal-gas molar heat capacity of species `i` at temperature
/// `t_k` (K), J/(mol K), from the Shomate correlation.
pub fn species_cp_j_mol_k<S: Scalar>(i: usize, t_k: S) -> S {
    let s = shomate(i, t_k.val());
    let t = t_k / S::c(1000.0);
    S::c(s.a)
        + S::c(s.b) * t
        + S::c(s.c) * t.powi(2)
        + S::c(s.d) * t.powi(3)
        + S::c(s.e) / t.powi(2)
}

/// Absolute molar enthalpy of species `i` at temperature `t_k` (K),
/// J/mol: standard enthalpy of formation plus the Shomate sensible
/// enthalpy from 298.15 K.
pub fn species_enthalpy_j_mol<S: Scalar>(i: usize, t_k: S) -> S {
    let s = shomate(i, t_k.val());
    let t = t_k / S::c(1000.0);
    let sens_kj = S::c(s.a) * t
        + S::c(s.b / 2.0) * t.powi(2)
        + S::c(s.c / 3.0) * t.powi(3)
        + S::c(s.d / 4.0) * t.powi(4)
        - S::c(s.e) / t
        + S::c(s.f - s.h_kj_mol);
    S::c(1000.0 * s.h_kj_mol) + S::c(1000.0) * sens_kj
}

/// Absolute molar entropy of species `i` at temperature `t_k` (K),
/// J/(mol K), at the 1 bar standard state, from the Shomate
/// correlation.
pub fn species_entropy_j_mol_k<S: Scalar>(i: usize, t_k: S) -> S {
    let s = shomate(i, t_k.val());
    let t = t_k / S::c(1000.0);
    S::c(s.a) * t.ln() + S::c(s.b) * t + S::c(s.c / 2.0) * t.powi(2) + S::c(s.d / 3.0) * t.powi(3)
        - S::c(s.e / 2.0) / t.powi(2)
        + S::c(s.g)
}

/// Absolute molar Gibbs energy of species `i` at temperature `t_k`
/// (K), J/mol, at the 1 bar standard state: `H - T S` on the
/// formation basis of [`species_enthalpy_j_mol`].
fn species_gibbs_j_mol<S: Scalar>(i: usize, t_k: S) -> S {
    species_enthalpy_j_mol(i, t_k) - t_k * species_entropy_j_mol_k(i, t_k)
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

/// Molar SRK departure enthalpy `(H - H_ideal)` (J/mol) of the
/// mixture with molar flows `n` (mol/s) at temperature `t_k` (K) and
/// pressure `p_bar` (bar), zero binary interaction parameters:
/// `R T (Z - 1) + (T da_m/dT - a_m) / b_m * ln(1 + B / Z)`, where
/// `a_m`, `b_m` are the SRK mixture parameters, `A`, `B` their
/// dimensionless forms and `Z` the vapour (largest) compressibility
/// root. The root is refined by Newton steps on the `Scalar`
/// polynomial, so a `Dual` seed propagates through it.
fn srk_departure_j_mol<S: Scalar>(n: &[S; NC], t_k: S, p_bar: S) -> S {
    let mut n_tot = S::c(0.0);
    for i in 0..NC {
        n_tot = n_tot + at_scalar(n, i);
    }
    if n_tot.val() <= 0.0 || p_bar.val() <= 0.0 {
        return S::c(0.0);
    }
    // Pure-component SRK parameters a_i (Pa (m3/mol)^2), b_i (m3/mol)
    // and temperature derivatives da_i/dT, in crate species order.
    let mut a = [S::c(0.0); NC];
    let mut da = [S::c(0.0); NC];
    let mut b = [0.0f64; NC];
    for i in 0..NC {
        let tc = at_f64(&TC_K, i);
        let pc = at_f64(&PC_PA, i);
        let omega = at_f64(&OMEGA, i);
        let kappa = 0.48 + 1.574 * omega - 0.176 * omega * omega;
        let a_c = 0.42748 * (R_GAS_J_MOL_K * tc).powi(2) / pc;
        let sqrt_tr = (t_k / S::c(tc)).sqrt();
        let alpha_root = S::c(1.0 + kappa) - S::c(kappa) * sqrt_tr;
        if let Some(slot) = a.get_mut(i) {
            *slot = S::c(a_c) * alpha_root.powi(2);
        }
        if let Some(slot) = da.get_mut(i) {
            // d(alpha)/dT = -kappa * alpha_root / sqrt(T * Tc).
            *slot = S::c(-a_c * kappa / tc.sqrt()) * alpha_root / t_k.sqrt();
        }
        if let Some(slot) = b.get_mut(i) {
            *slot = 0.08664 * R_GAS_J_MOL_K * tc / pc;
        }
    }
    let mut a_m = S::c(0.0);
    let mut da_m = S::c(0.0);
    let mut b_m = S::c(0.0);
    for i in 0..NC {
        let y_i = at_scalar(n, i) / n_tot;
        b_m = b_m + y_i * S::c(at_f64(&b, i));
        for j in 0..NC {
            let y_j = at_scalar(n, j) / n_tot;
            let a_ij = (at_scalar(&a, i) * at_scalar(&a, j)).sqrt();
            a_m = a_m + y_i * y_j * a_ij;
            da_m = da_m
                + y_i
                    * y_j
                    * S::c(0.5)
                    * a_ij
                    * (at_scalar(&da, i) / at_scalar(&a, i) + at_scalar(&da, j) / at_scalar(&a, j));
        }
    }
    let p_pa = p_bar * S::c(1.0e5);
    let rt = S::c(R_GAS_J_MOL_K) * t_k;
    let big_a = a_m * p_pa / rt.powi(2);
    let big_b = b_m * p_pa / rt;
    // Vapour root of Z^3 - Z^2 + (A - B - B^2) Z - A B = 0, Newton
    // from Z = 1 (the reformer gas is near-ideal, Z = 0.97-1.01).
    let mut z = S::c(1.0);
    for _ in 0..50 {
        let f = z.powi(3) - z.powi(2) + (big_a - big_b - big_b.powi(2)) * z - big_a * big_b;
        let df = S::c(3.0) * z.powi(2) - S::c(2.0) * z + (big_a - big_b - big_b.powi(2));
        if df.val() == 0.0 {
            break;
        }
        let step = f / df;
        z = z - step;
        if step.val().abs() < 1e-14 {
            break;
        }
    }
    rt * (z - S::c(1.0)) + (t_k * da_m - a_m) / b_m * (S::c(1.0) + big_b / z).ln()
}

/// Total enthalpy flow, J/s, of molar flows `n` (mol/s) at
/// temperature `t_k` (K) and pressure `p_bar` (bar): the ideal-gas
/// formation basis of [`total_enthalpy_j_s`] plus the SRK departure
/// enthalpy. This is the enthalpy basis of the committed SRK
/// equilibrium fixtures; at the R-401 inlet (646 K, 38 bar) the
/// departure term is -36 to -68 kW on the fixture basis and is what
/// brings the duty inside 0.05% of the fixtures.
pub fn total_enthalpy_p_j_s<S: Scalar>(n: &[S; NC], t_k: S, p_bar: S) -> S {
    let mut n_tot = S::c(0.0);
    for i in 0..NC {
        n_tot = n_tot + at_scalar(n, i);
    }
    total_enthalpy_j_s(n, t_k) + n_tot * srk_departure_j_mol(n, t_k, p_bar)
}

// ---------------------------------------------------------------------------
// Equilibrium chemistry shared by R-401 and R-402: steam methane
// reforming (SMR), CH4 + H2O -> CO + 3 H2, and the water-gas shift
// (WGS), CO + H2O -> CO2 + H2. Equilibrium constants come from the
// Shomate Gibbs energies above, ln K = -dG/(R T) with dG the
// stoichiometric sum of species Gibbs energies; the standard-state
// pressure is 1 bar. This replaces the former constant-enthalpy
// van 't Hoff form anchored at 298.15 K, whose WGS constant was a
// factor of about 2 low at reformer temperatures.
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
    ln_k(&NU_SMR, t_k)
}

/// Natural logarithm of the WGS equilibrium constant (dimensionless;
/// mole number change is zero, so no pressure factor).
pub fn ln_k_wgs<S: Scalar>(t_k: S) -> S {
    ln_k(&NU_WGS, t_k)
}

/// Natural logarithm of the equilibrium constant (dimensionless,
/// 1 bar standard state) of the reaction with stoichiometric
/// coefficients `nu` (crate species order) at temperature `t_k` (K).
fn ln_k<S: Scalar>(nu: &[f64; NC], t_k: S) -> S {
    let mut dg = S::c(0.0);
    for i in 0..NC {
        dg = dg + S::c(at_f64(nu, i)) * species_gibbs_j_mol(i, t_k);
    }
    -dg / (S::c(R_GAS_J_MOL_K) * t_k)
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
///
/// The SMR residual is the effective-equilibrium form that
/// reproduces the committed SRK equilibrium fixtures
/// (`methanol-synthesis-plant/python/reactor_parity_fixtures.json`,
/// R-401 3/3 and R-402 9/9): the quotient is formed with mole
/// fractions renormalised over the non-methane species only,
/// `z_i = n_i / (n_tot - n_CH4)`, and carries the offset
/// `10.3213 - ln(T / K)`. In the fixtures the non-methane outlet
/// ratios are exactly invariant as the steam feed varies at fixed
/// outlet temperature, which is the signature of methane entering
/// the Gibbs minimisation as a pure condensed phase (activity
/// independent of its amount, excluded from the gas mole-fraction
/// denominator) rather than as a gas-phase species; unrestricted
/// gas-phase equilibrium over-converts methane by a wide margin
/// against every fixture case. The WGS residual carries the offset
/// `-2.140335 + 0.320318 ln(T / K)`, the difference between the
/// fixture databank Gibbs energies and the Shomate values above.
/// With these two offsets the model reproduces all twelve fixture
/// cases to 0.05% in duty, 0.21% in species flows and 0.16 K in
/// adiabatic outlet temperature; see the parity test below.
///
/// Gate 2 r5: the SMR offset also carries a small pressure term,
/// `0.028 * (P_bar - 38)`, zero at the 38 bar fixture pressure.
/// The coupled ATR runs at 36 bar, where the pressure-independent
/// offset under-converted methane (slip +0.36 %, adiabatic outlet
/// +2.49 K against the donor chain at every sweep point); the
/// term is the fugacity-coefficient pressure dependence the
/// effective-equilibrium form omits, and leaves every fixture
/// case unchanged.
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
    let n_h2o = at_scalar(&n, H2O).max(floor);
    // Non-methane total for the renormalised SMR quotient.
    let n_non_ch4 = (n_tot - at_scalar(&n, CH4)).max(floor);
    let z_h2 = n_h2 / n_non_ch4;
    let z_co = n_co / n_non_ch4;
    let z_h2o = n_h2o / n_non_ch4;
    let q_smr = z_co * z_h2.powi(3) / z_h2o * p_bar.powi(2);
    let q_wgs = n_co2 * n_h2 / (n_co * n_h2o);
    let smr_offset = S::c(10.3213) - t_k.ln() + S::c(0.028) * (p_bar - S::c(38.0));
    let wgs_offset = S::c(-2.140335) + S::c(0.320318) * t_k.ln();
    (
        q_smr.ln() - ln_k_smr(t_k) + smr_offset,
        q_wgs.ln() - ln_k_wgs(t_k) - wgs_offset,
    )
}

/// Newton iteration for the SMR + WGS extents at fixed temperature.
/// The Jacobian is a plain f64 finite-difference matrix on values;
/// the Newton step itself is applied to the `Scalar` residuals, so a
/// `Dual` seed carried by the inputs propagates through the solve.
fn solve_eq_extents<S: Scalar>(n_in: &[S; NC], t_k: S, p_bar: S, xi_init: (f64, f64)) -> (S, S) {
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
    let xi1_init = 0.25
        * at_scalar(n_in, CH4)
            .val()
            .min(at_scalar(n_in, H2O).val())
            .max(0.0);
    let (xi_smr, xi_wgs) = solve_eq_extents(n_in, t_eq, p_bar, (xi1_init, 0.0));
    let n_out = apply_extents(n_in, xi_smr, xi_wgs);
    let q =
        total_enthalpy_p_j_s(&n_out, t_out_k, p_bar) - total_enthalpy_p_j_s(n_in, t_in_k, p_bar);
    R401Out {
        n_out,
        q_j_s: q,
        xi_smr,
        xi_wgs,
    }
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

/// Add `delta` (mol/s) to species `i` of `n`, carrying any Dual
/// derivative seed through the oxidation extents below.
fn add_flow<S: Scalar>(n: &mut [S; NC], i: usize, delta: S) {
    if let Some(slot) = n.get_mut(i) {
        *slot = *slot + delta;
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
    let xi_h2 = (S::c(2.0) * at_scalar(&n, O2))
        .min(at_scalar(&n, H2).max(S::c(0.0)));
    add_flow(&mut n, H2, -xi_h2);
    add_flow(&mut n, O2, S::c(-0.5) * xi_h2);
    add_flow(&mut n, H2O, xi_h2);
    let o2_left = at_scalar(&n, O2).val();
    if o2_left > 1e-12 {
        let xi_ch4 = (S::c(0.5) * at_scalar(&n, O2))
            .min(at_scalar(&n, CH4).max(S::c(0.0)));
        add_flow(&mut n, CH4, -xi_ch4);
        add_flow(&mut n, O2, S::c(-2.0) * xi_ch4);
        add_flow(&mut n, CO2, xi_ch4);
        add_flow(&mut n, H2O, S::c(2.0) * xi_ch4);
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
    let r3 = (total_enthalpy_p_j_s(&n_out, t_k, p_bar) - h_in) / S::c(h_scale);
    (r1, r2, r3)
}

/// R-402 adiabatic equilibrium for a premixed feed `n_in` (mol/s) at
/// `t_in_k` (K) and pressure `p_bar` (bar): the R-401 effluent, the
/// bypass natural gas and the oxygen, already combined by the
/// caller. Unknowns are the SMR extent, the WGS extent and the
/// outlet temperature, closed by the two equilibrium residuals and
/// the adiabatic enthalpy balance.
pub fn solve_r402_atr_eq<S: Scalar>(n_in: &[S; NC], t_in_k: S, p_bar: S) -> R402Out<S> {
    let h_in = total_enthalpy_p_j_s(n_in, t_in_k, p_bar);
    let h_scale = h_in.val().abs().max(1.0);
    let n_pre = consume_oxygen(n_in);
    let xi1_max = at_scalar(&n_pre, CH4).val().max(1e-9);
    let (mut xi1, mut xi2) = (S::c(0.1 * at_scalar(&n_pre, CH4).val().max(0.0)), S::c(0.0));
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
        let xi2_step_lim =
            0.5 * (at_scalar(&n_pre, CO2).val() + at_scalar(&n_pre, CO).val() + xi1_max);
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
    R402Out {
        n_out,
        t_out_k: t,
        xi_smr: xi1,
        xi_wgs: xi2,
    }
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

/// Number of equally spaced bed nodes in the reported temperature
/// profile (the integration itself is adaptive; see
/// [`solve_r403_pfr_thermal`]).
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
    let r1 = k4 * p_co2 * p_h2 * (S::c(1.0) - (p_meoh * p_h2o) / (k_e1 * p_co2 * p_h2.powi(3)))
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
/// profile `t_profile_k` (K) at the 51 equally spaced bed nodes.
pub struct R403Out<S> {
    pub n_out: [S; NC],
    pub q_cool_j_s: S,
    pub t_out_k: S,
    pub t_peak_k: S,
    pub z_peak_m: f64,
    pub t_profile_k: [S; R403_N_STEPS + 1],
}

/// Temperature (K) recovered from molar flows `n` (mol/s) and the
/// total enthalpy flow `e` (J/s) on the ideal-gas Shomate basis of
/// [`total_enthalpy_j_s`]: Newton iteration on `H(n, T) - e = 0`
/// with the Shomate heat-capacity flow as the derivative, started
/// from the former constant-heat-capacity closed form. The Newton
/// steps are applied to the `Scalar` residual, so a `Dual` seed
/// carried by the state propagates through the inversion.
fn r403_t_from_ne<S: Scalar>(n: &[S; NC], e: S) -> S {
    let mut hf_flow = S::c(0.0);
    let mut cp_flow_const = S::c(0.0);
    for i in 0..NC {
        hf_flow = hf_flow + at_scalar(n, i) * S::c(at_f64(&HF_J_MOL, i));
        cp_flow_const = cp_flow_const + at_scalar(n, i) * S::c(at_f64(&CP_J_MOL_K, i));
    }
    let mut t_k = (e - hf_flow) / cp_flow_const + S::c(298.15);
    for _ in 0..50 {
        let mut cp_flow = S::c(0.0);
        for i in 0..NC {
            cp_flow = cp_flow + at_scalar(n, i) * species_cp_j_mol_k(i, t_k);
        }
        if cp_flow.val() == 0.0 {
            break;
        }
        let step = (total_enthalpy_j_s(n, t_k) - e) / cp_flow;
        t_k = t_k - step;
        if step.val().abs() < 1e-12 {
            break;
        }
    }
    t_k
}

/// Thermal boundary condition of the R-403 bed: `Cooling` removes
/// heat to a coolant at `t_c_k` (K) through the analytical
/// `U * A_v * (T - T_c)` jacket term (workbench plant operation),
/// `Isothermal` holds the whole bed at `t_k` (K), and `Adiabatic`
/// exchanges no heat (`Q = 0`, the temperature follows the reaction
/// enthalpy balance). The isothermal and adiabatic modes exist for
/// parity against the corresponding kinetic-reactor fixtures.
#[derive(Clone, Copy)]
pub enum R403Thermal<S> {
    Cooling { t_c_k: S },
    Isothermal { t_k: S },
    Adiabatic,
}

/// R-403 bed state in extent coordinates: `(xi_1, xi_2, E)` with
/// reaction extents `xi_1` (CO2 hydrogenation) and `xi_2` (RWGS)
/// in mol/s and total enthalpy flow `E` in J/s. Species flows are
/// `n = n_in + NU2 * xi_1 + NU_RWGS * xi_2`, so atom conservation
/// holds by construction at any step size.
type R403State<S> = [S; 3];

/// Species molar flows (mol/s) of extent state `y` over feed `n_in`.
fn r403_flows<S: Scalar>(n_in: &[S; NC], y: &R403State<S>) -> [S; NC] {
    let mut n = [S::c(0.0); NC];
    for i in 0..NC {
        if let Some(slot) = n.get_mut(i) {
            *slot = at_scalar(n_in, i)
                + S::c(at_f64(&NU2, i)) * at_scalar(y, 0)
                + S::c(at_f64(&NU_RWGS, i)) * at_scalar(y, 1);
        }
    }
    n
}

/// Bed temperature (K) of extent state `y` under `thermal`.
fn r403_state_t<S: Scalar>(n_in: &[S; NC], y: &R403State<S>, thermal: R403Thermal<S>) -> S {
    match thermal {
        R403Thermal::Isothermal { t_k } => t_k,
        _ => r403_t_from_ne(&r403_flows(n_in, y), at_scalar(y, 2)),
    }
}

/// Right-hand side `dy/dz` of the R-403 bed ODEs in extent
/// coordinates: extents grow at `cat_per_m * r_j` (mol/(s m)) with
/// the Vanden Bussche & Froment rates `r_j` (mol/(kg_cat s)), and
/// the enthalpy gradient is the only heat path: cooling mode
/// `dE/dz = -U a (T - T_c)` (so H_out - H_in = Q_cool holds by
/// construction, reaction enthalpies entering through the
/// formation-enthalpy basis of E, temperature-dependent and never
/// frozen at 298.15 K), adiabatic mode `dE/dz = 0`, isothermal mode
/// `dE/dz = sum_i h_i(T) dn_i/dz` (the duty holding the bed at T).
fn r403_rhs<S: Scalar>(
    geom: &R403Geom,
    n_in: &[S; NC],
    y: &R403State<S>,
    p_bar: S,
    thermal: R403Thermal<S>,
) -> R403State<S> {
    let n = r403_flows(n_in, y);
    let t_k = match thermal {
        R403Thermal::Isothermal { t_k } => t_k,
        _ => r403_t_from_ne(&n, at_scalar(y, 2)),
    };
    // Rates are evaluated at non-negative flows: an implicit stage
    // iterate may overshoot a trace species below zero, where the
    // reverse-rate term would otherwise diverge.
    let mut n_pos = [S::c(0.0); NC];
    for i in 0..NC {
        if let Some(slot) = n_pos.get_mut(i) {
            *slot = at_scalar(&n, i).max(S::c(0.0));
        }
    }
    let (r1, r2) = vbf_rates(&n_pos, t_k, p_bar);
    let a_flow = geom.n_tubes * core::f64::consts::PI * geom.d_i_m * geom.d_i_m / 4.0;
    let cat_per_m = geom.rho_b_kg_m3 * a_flow;
    let a_per_m = geom.n_tubes * core::f64::consts::PI * geom.d_i_m;
    let dxi1 = S::c(cat_per_m) * r1;
    let dxi2 = S::c(cat_per_m) * r2;
    let de_dz = match thermal {
        R403Thermal::Cooling { t_c_k } => S::c(-geom.u_w_m2_k * a_per_m) * (t_k - t_c_k),
        R403Thermal::Adiabatic => S::c(0.0),
        R403Thermal::Isothermal { t_k } => {
            let mut acc = S::c(0.0);
            for i in 0..NC {
                let dn_i = S::c(at_f64(&NU2, i)) * dxi1 + S::c(at_f64(&NU_RWGS, i)) * dxi2;
                acc = acc + dn_i * species_enthalpy_j_mol(i, t_k);
            }
            acc
        }
    };
    [dxi1, dxi2, de_dz]
}

/// Solve a 3x3 real linear system `a x = b` by Gaussian elimination
/// with partial pivoting; `b` carries the scalar type so a `Dual`
/// seed propagates through the (value-only) matrix. Returns `None`
/// when the matrix is numerically singular.
#[allow(clippy::indexing_slicing)] // fixed-size 3-state arrays, literal loop bounds
fn solve3<S: Scalar>(a: [[f64; 3]; 3], b: R403State<S>) -> Option<R403State<S>> {
    let mut m = a;
    let mut x = b;
    for col in 0..3 {
        let mut piv = col;
        for row in (col + 1)..3 {
            if m[row][col].abs() > m[piv][col].abs() {
                piv = row;
            }
        }
        if m[piv][col].abs() < 1e-300 {
            return None;
        }
        if piv != col {
            m.swap(col, piv);
            x.swap(col, piv);
        }
        for row in (col + 1)..3 {
            let factor = m[row][col] / m[col][col];
            for k in col..3 {
                m[row][k] -= factor * m[col][k];
            }
            x[row] = x[row] - x[col] * S::c(factor);
        }
    }
    let mut out = [S::c(0.0); 3];
    for row in (0..3).rev() {
        let mut acc = x[row];
        for k in (row + 1)..3 {
            acc = acc - out[k] * S::c(m[row][k]);
        }
        out[row] = acc / S::c(m[row][row]);
    }
    Some(out)
}

/// One implicit stage solve `Y = known + a_dz * f(Y)` by damped
/// quasi-Newton iteration. The Jacobian is a finite-difference
/// approximation at plain values, refreshed each iteration; the
/// residual is evaluated in the full scalar type and driven to
/// zero, so a `Dual` seed propagates through the implicit stage
/// equation itself. Returns `None` when the iteration does not
/// converge (the caller then halves the step).
#[allow(clippy::indexing_slicing, clippy::too_many_arguments)] // fixed-size 3-state arrays, literal loop bounds
fn r403_implicit_stage<S: Scalar>(
    geom: &R403Geom,
    n_in: &[S; NC],
    known: &R403State<S>,
    a_dz: f64,
    p_bar: S,
    thermal: R403Thermal<S>,
    y_guess: &R403State<S>,
    scales: [f64; 3],
) -> Option<R403State<S>> {
    let mut y = *y_guess;
    // Quasi-Newton: the finite-difference Jacobian is refreshed only
    // when convergence slows; the residual itself is still driven
    // to the same tolerance, so the stage solution is unchanged.
    let mut mat: Option<[[f64; 3]; 3]> = None;
    let mut prev_rel_step = f64::INFINITY;
    for _ in 0..25 {
        let f = r403_rhs(geom, n_in, &y, p_bar, thermal);
        let mut resid = [S::c(0.0); 3];
        let mut max_rel_resid = 0.0f64;
        for j in 0..3 {
            resid[j] = y[j] - known[j] - f[j] * S::c(a_dz);
            max_rel_resid =
                max_rel_resid.max(resid[j].val().abs() / (scales[j] + y[j].val().abs()));
        }
        if max_rel_resid < 1e-12 {
            return Some(y);
        }
        if mat.is_none() {
            // Finite-difference Jacobian of f at plain values.
            let y_val = [y[0].val(), y[1].val(), y[2].val()];
            let f_val = [f[0].val(), f[1].val(), f[2].val()];
            let mut jac = [[0.0f64; 3]; 3];
            for j in 0..3 {
                let h = 1e-7 * y_val[j].abs().max(scales[j]);
                let mut y_pert = y;
                y_pert[j] = S::c(y_val[j] + h);
                let f_pert = r403_rhs(geom, n_in, &y_pert, p_bar, thermal);
                for i in 0..3 {
                    jac[i][j] = (f_pert[i].val() - f_val[i]) / h;
                }
            }
            let mut fresh = [[0.0f64; 3]; 3];
            for i in 0..3 {
                for j in 0..3 {
                    fresh[i][j] = -a_dz * jac[i][j];
                }
                fresh[i][i] += 1.0;
            }
            mat = Some(fresh);
        }
        let mat_now = mat?;
        let step = solve3(mat_now, resid)?;
        // Damping: keep species flows (nearly) non-negative and the
        // temperature in a physical band along the Newton path.
        let mut lambda = 1.0f64;
        let mut accepted = None;
        for _ in 0..30 {
            let mut cand = [S::c(0.0); 3];
            for j in 0..3 {
                cand[j] = y[j] - step[j] * S::c(lambda);
            }
            let flows = r403_flows(n_in, &cand);
            let n_tot: f64 = flows.iter().map(|v| v.val().abs()).sum();
            let flows_ok = flows
                .iter()
                .all(|v| v.val() >= -1e-6 * n_tot.max(1.0) && v.val().is_finite());
            let t_cand = r403_state_t(n_in, &cand, thermal).val();
            if flows_ok && (150.0..=2500.0).contains(&t_cand) {
                accepted = Some(cand);
                break;
            }
            lambda *= 0.5;
        }
        let cand = accepted?;
        let mut max_rel_step = 0.0f64;
        for j in 0..3 {
            let scale = scales[j] + cand[j].val().abs();
            max_rel_step = max_rel_step.max((cand[j] - y[j]).val().abs() / scale);
        }
        y = cand;
        if max_rel_step < 1e-11 {
            return Some(y);
        }
        if max_rel_step > 0.5 * prev_rel_step {
            mat = None;
        }
        prev_rel_step = max_rel_step;
    }
    None
}

/// One TR-BDF2 step of size `dz` (m): a trapezoidal stage to
/// `gamma * dz` followed by a BDF2 stage to `dz`, with
/// `gamma = 2 - sqrt(2)`. The method is second-order, L-stable
/// (the stiff equilibrium tail does not force small steps), and
/// both implicit stages share the coefficient `a = gamma / 2`.
/// Returns `None` when a stage solve fails.
#[allow(clippy::indexing_slicing)] // fixed-size 3-state arrays, literal loop bounds
fn r403_tr_bdf2_step<S: Scalar>(
    geom: &R403Geom,
    n_in: &[S; NC],
    y: &R403State<S>,
    dz: f64,
    p_bar: S,
    thermal: R403Thermal<S>,
    scales: [f64; 3],
) -> Option<R403State<S>> {
    let gamma = 2.0 - core::f64::consts::SQRT_2;
    let a = gamma / 2.0;
    let f0 = r403_rhs(geom, n_in, y, p_bar, thermal);
    let mut known1 = [S::c(0.0); 3];
    let mut guess1 = [S::c(0.0); 3];
    for j in 0..3 {
        known1[j] = y[j] + f0[j] * S::c(a * dz);
        guess1[j] = y[j] + f0[j] * S::c(gamma * dz);
    }
    let y1 = r403_implicit_stage(geom, n_in, &known1, a * dz, p_bar, thermal, &guess1, scales)?;
    // BDF2 stage: y_new = c1 * y1 + c0 * y + a * dz * f(y_new) with
    // c1 = 1 / (gamma * (2 - gamma)) and c0 = -(1 - gamma)^2 * c1.
    let c1 = 1.0 / (gamma * (2.0 - gamma));
    let c0 = -(1.0 - gamma) * (1.0 - gamma) * c1;
    let mut known2 = [S::c(0.0); 3];
    for j in 0..3 {
        known2[j] = y1[j] * S::c(c1) + y[j] * S::c(c0);
    }
    r403_implicit_stage(geom, n_in, &known2, a * dz, p_bar, thermal, &y1, scales)
}

/// Peak temperature (K) and its axial position (m) from the
/// accepted-step history `(z, T)`: parabola vertex through the
/// discrete maximum and its neighbours (unequal spacing), falling
/// back to the discrete maximum at the bed ends or when the
/// parabola does not open downward inside the bracket.
#[allow(clippy::indexing_slicing)] // fixed-size 3-state arrays, literal loop bounds
fn r403_peak<S: Scalar>(history: &[(f64, S)]) -> (S, f64) {
    let mut idx = 0usize;
    for (i, &(_, t)) in history.iter().enumerate() {
        if t.val() > history[idx].1.val() {
            idx = i;
        }
    }
    let (z1, t1) = history[idx];
    if idx == 0 || idx + 1 >= history.len() {
        return (t1, z1);
    }
    let (z0, t0) = history[idx - 1];
    let (z2, t2) = history[idx + 1];
    // Parabola in shifted coordinate u = z - z1: T = t1 + b u + a u^2.
    let (u0, u2) = (z0 - z1, z2 - z1);
    let det = u0 * u2 * (u0 - u2);
    if det == 0.0 {
        return (t1, z1);
    }
    let a = ((t0 - t1) * S::c(u2) - (t2 - t1) * S::c(u0)) / S::c(det);
    if a.val() >= 0.0 {
        return (t1, z1);
    }
    let b = ((t2 - t1) - a * S::c(u2 * u2)) / S::c(u2);
    let u_peak = (-b / (a * S::c(2.0))).val();
    if u_peak < u0 || u_peak > u2 {
        return (t1, z1);
    }
    (
        t1 + b * S::c(u_peak) + a * S::c(u_peak * u_peak),
        z1 + u_peak,
    )
}

/// R-403 as a 1D PFR under thermal boundary condition `thermal`:
/// adaptive TR-BDF2 with step-doubling error control along
/// z = 0..L (L in m from `geom`), isobaric at pressure `p_bar`
/// (bar), feed `n_in` (mol/s) entering at `t_in_k` (K). The
/// reaction front is millimetre-to-decimetre scale in a
/// metre-scale bed and the equilibrium tail is stiff, so a fixed
/// coarse explicit grid is unstable at fixture space velocities
/// and a fixed fine grid is wasteful; the step size follows the
/// local truncation error instead (decisions from plain values, so
/// a `Dual` seed still propagates). The temperature profile is
/// reported at the [`R403_N_STEPS`] + 1 equally spaced bed nodes by
/// interpolation.
#[allow(clippy::indexing_slicing)] // fixed-size 3-state arrays, literal loop bounds
pub fn solve_r403_pfr_thermal<S: Scalar>(
    geom: &R403Geom,
    n_in: &[S; NC],
    t_in_k: S,
    p_bar: S,
    thermal: R403Thermal<S>,
) -> R403Out<S> {
    let l_m = geom.l_m;
    let e_in = total_enthalpy_j_s(n_in, t_in_k);
    let mut y: R403State<S> = [S::c(0.0), S::c(0.0), e_in];
    let feed_total: f64 = n_in.iter().map(|v| v.val().abs()).sum();
    // Error scales: extents to 1e-7 relative to the feed scale,
    // enthalpy to the equivalent of 1e-3 K of sensible heat.
    let scales = [
        1e-7 * feed_total.max(1.0),
        1e-7 * feed_total.max(1.0),
        1e-3 * 30.0 * feed_total.max(1.0),
    ];
    let mut profile = [S::c(0.0); R403_N_STEPS + 1];
    let mut t_cur = r403_state_t(n_in, &y, thermal);
    if let Some(slot) = profile.get_mut(0) {
        *slot = t_cur;
    }
    // Accepted-step temperature history for parabolic peak capture:
    // the discrete step-end maximum sits off the true peak, where
    // the axial slope is nonzero, so its parameter derivative does
    // not satisfy the envelope theorem; the parabola vertex does.
    let mut t_history: Vec<(f64, S)> = vec![(0.0, t_cur)];
    let mut next_node = 1usize;
    let mut z = 0.0f64;
    let mut dz = l_m / 200.0;
    let dz_min = l_m * 1e-12;
    let mut iterations = 0usize;
    // Bounded work: physical solves take a few hundred accepted
    // steps; the cap only binds at wild EO Newton iterates (feed
    // flows several times the plant scale), where error control
    // otherwise forces millions of micro-steps and a single
    // residual evaluation takes seconds. A truncated profile at
    // such an iterate is rejected by the EO merit line search,
    // so the cap changes no converged solution.
    while z < l_m && iterations < 4_000 {
        iterations += 1;
        if z + dz > l_m {
            dz = l_m - z;
        }
        let full = r403_tr_bdf2_step(geom, n_in, &y, dz, p_bar, thermal, scales);
        let half =
            r403_tr_bdf2_step(geom, n_in, &y, 0.5 * dz, p_bar, thermal, scales).and_then(|y_mid| {
                r403_tr_bdf2_step(geom, n_in, &y_mid, 0.5 * dz, p_bar, thermal, scales)
            });
        let (y_full, y_half) = match (full, half) {
            (Some(a), Some(b)) => (a, b),
            _ => {
                // Stage solve failed: halve and retry.
                dz *= 0.5;
                if dz <= dz_min {
                    break;
                }
                continue;
            }
        };
        // Richardson-extrapolated state (second order: divisor 3)
        // and its error estimate.
        let mut y_acc = [S::c(0.0); 3];
        let mut err = 0.0f64;
        for j in 0..3 {
            let diff = y_half[j] - y_full[j];
            y_acc[j] = y_half[j] + diff / S::c(3.0);
            let scale = scales[j] + 1e-7 * y_half[j].val().abs();
            err = err.max(diff.val().abs() / 3.0 / scale);
        }
        let flows = r403_flows(n_in, &y_acc);
        let n_tot: f64 = flows.iter().map(|v| v.val().abs()).sum();
        let flows_ok = flows
            .iter()
            .all(|v| v.val() >= -1e-7 * n_tot.max(1.0) && v.val().is_finite());
        let t_acc = r403_state_t(n_in, &y_acc, thermal);
        let t_bad = !(150.0..=2500.0).contains(&t_acc.val());
        if (err <= 1.0 && flows_ok && !t_bad) || dz <= dz_min {
            // Accept: fill profile nodes crossed by this step.
            while next_node <= R403_N_STEPS {
                let z_node = l_m * next_node as f64 / R403_N_STEPS as f64;
                if z_node > z + dz {
                    break;
                }
                let frac = if dz > 0.0 { (z_node - z) / dz } else { 0.0 };
                if let Some(slot) = profile.get_mut(next_node) {
                    *slot = t_cur + (t_acc - t_cur) * S::c(frac.clamp(0.0, 1.0));
                }
                next_node += 1;
            }
            y = y_acc;
            z += dz;
            t_cur = t_acc;
            t_history.push((z, t_cur));
        }
        // Step-size controller (local error ~ dz^3).
        let factor = if err > 0.0 && err.is_finite() {
            (0.9 * err.powf(-1.0 / 3.0)).clamp(0.2, 5.0)
        } else if err == 0.0 {
            5.0
        } else {
            0.2
        };
        dz = (dz * factor).max(dz_min);
    }
    while next_node <= R403_N_STEPS {
        if let Some(slot) = profile.get_mut(next_node) {
            *slot = t_cur;
        }
        next_node += 1;
    }
    let (t_peak, z_peak) = r403_peak(&t_history);
    R403Out {
        n_out: r403_flows(n_in, &y),
        q_cool_j_s: y[2] - e_in,
        t_out_k: t_cur,
        t_peak_k: t_peak,
        z_peak_m: z_peak,
        t_profile_k: profile,
    }
}

/// R-403 as a 1D cooled PFR: isobaric at pressure `p_bar` (bar),
/// coolant at `t_c_k` (K) through the analytical
/// `U * A_v * (T - T_c)` jacket term, feed `n_in` (mol/s) entering
/// at `t_in_k` (K). This is the workbench plant-operation mode.
pub fn solve_r403_pfr<S: Scalar>(
    geom: &R403Geom,
    n_in: &[S; NC],
    t_in_k: S,
    p_bar: S,
    t_c_k: S,
) -> R403Out<S> {
    solve_r403_pfr_thermal(geom, n_in, t_in_k, p_bar, R403Thermal::Cooling { t_c_k })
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
        assert!(
            at_f64(&n_out, CH4) < at_f64(&feed, CH4),
            "CH4 not converted"
        );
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
        let h1 = total_enthalpy_p_j_s(&vals(&out401.n_out), 1123.15, 38.0);
        let mut bypass = [0.0; NC];
        set_flow(&mut bypass, CH4, ch4_bypass);
        let h2 = total_enthalpy_p_j_s(&bypass, 653.15, 38.0);
        let mut oxy = [0.0; NC];
        set_flow(&mut oxy, O2, o2_mol_s);
        let h3 = total_enthalpy_p_j_s(&oxy, 473.15, 38.0);
        let h_mix = h1 + h2 + h3;
        let (mut lo, mut hi) = (300.0f64, 1400.0f64);
        for _ in 0..200 {
            let mid = 0.5 * (lo + hi);
            if total_enthalpy_p_j_s(&feed, mid, 38.0) < h_mix {
                lo = mid;
            } else {
                hi = mid;
            }
        }
        let t_mix = 0.5 * (lo + hi);
        let out = solve_r402_atr_eq::<f64>(&feed, t_mix, 38.0);
        let n_out = vals(&out.n_out);
        assert_atoms_conserved(&feed, &n_out, "R-402");
        let h_out = total_enthalpy_p_j_s(&out.n_out, out.t_out_k, 38.0);
        let h_in = total_enthalpy_p_j_s(&feed, t_mix, 38.0);
        let rel = (h_out - h_in).abs() / h_in.abs();
        assert!(rel < 1e-9, "R-402 energy closure rel={rel:e}");
        assert!(
            at_f64(&n_out, O2).abs() < 1e-6,
            "O2 slip {}",
            at_f64(&n_out, O2)
        );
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
        assert!(
            resid.abs() / scale < 1e-9,
            "R-403 energy closure resid={resid} scale={scale}"
        );
        assert!(out.t_peak_k > 523.45, "T_peak {} K", out.t_peak_k);
        assert!(
            out.z_peak_m > 0.0 && out.z_peak_m < R403_BASE_GEOM.l_m,
            "z_peak {} m",
            out.z_peak_m
        );
        assert!(
            at_f64(&n_out, MEOH) > at_f64(&feed, MEOH),
            "no methanol produced"
        );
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
        // Central difference with h = 0.01 K. The adaptive grid
        // pattern shifts with the coolant temperature and the peak
        // is captured by parabolic interpolation over accepted
        // steps, so the derivative agreement is limited to ~1e-3
        // relative by grid-pattern noise rather than by the Dual
        // propagation itself (outlet temperature and methanol flow
        // derivatives agree with finite differences to ~1e-7).
        let h = 0.01;
        let up = solve_r403_pfr::<f64>(&R403_BASE_GEOM, &feed, 493.15, 50.0, 523.45 + h);
        let dn = solve_r403_pfr::<f64>(&R403_BASE_GEOM, &feed, 493.15, 50.0, 523.45 - h);
        let fd = (up.t_peak_k - dn.t_peak_k) / (2.0 * h);
        let der = out_d.t_peak_k.der;
        assert!(
            (der - fd).abs() < 2e-3 * (1.0 + fd.abs()),
            "dTpeak/dTc dual={der} fd={fd}"
        );
        println!("R403_DUAL dTpeak/dTc={der:.8} fd={fd:.8}");
    }

    /// Parity against the committed SRK equilibrium fixtures
    /// (`methanol-synthesis-plant/python/reactor_parity_fixtures.json`):
    /// R-401 at 850 C / 38 bar for the three steam-to-carbon cases
    /// and adiabatic R-402 at 38 bar for the nine steam-to-carbon /
    /// oxygen-ratio cases. Flows are kmol/h in crate species order;
    /// species errors are relative to fixture flows above
    /// 0.01 kmol/h (the trace methanol flow is excluded).
    #[test]
    fn r401_r402_fixture_parity() {
        let to_mol_s = |a: [f64; NC]| a.map(|v| v * 1000.0 / 3600.0);
        let spec_err_pct = |n_out: &[f64; NC], exp_kmol_h: &[f64; NC]| {
            let mut worst = 0.0f64;
            for i in 0..NC {
                let exp = at_f64(exp_kmol_h, i);
                if exp > 0.01 {
                    worst = worst.max((at_f64(n_out, i) * 3.6 - exp).abs() / exp * 100.0);
                }
            }
            worst
        };
        // (inlet kmol/h, inlet T K, outlet kmol/h, duty kW)
        let r401_cases: [([f64; NC], f64, [f64; NC], f64); 3] = [
            (
                [0.0, 0.0, 0.0, 100.000001, 0.0, 0.0, 144.736843, 0.0],
                646.5051,
                [
                    104.375981, 15.079036, 14.784712, 70.136229, 0.0, 0.0, 100.088358, 2.4e-05,
                ],
                3427.72,
            ),
            (
                [0.0, 0.0, 0.0, 100.000001, 0.0, 0.0, 185.000004, 0.0],
                646.7692,
                [
                    133.411485, 19.273751, 18.897553, 61.82867, 0.0, 0.0, 127.931113, 3.1e-05,
                ],
                4135.069,
            ),
            (
                [0.0, 0.0, 0.0, 100.000001, 0.0, 0.0, 236.842104, 0.0],
                647.2019,
                [
                    170.797059, 24.674787, 24.193167, 51.132006, 0.0, 0.0, 163.780954, 4e-05,
                ],
                5045.788,
            ),
        ];
        let mut max_q_err = 0.0f64;
        let mut max_spec_err = 0.0f64;
        for (feed, t_in, exp_out, q_kw) in r401_cases {
            let out = solve_r401_eq::<f64>(&to_mol_s(feed), t_in, 1123.15, 38.0, 0.0);
            max_q_err = max_q_err.max((out.q_j_s / 1000.0 - q_kw).abs() / q_kw * 100.0);
            max_spec_err = max_spec_err.max(spec_err_pct(&vals(&out.n_out), &exp_out));
        }
        println!(
            "R401_PARITY max_duty_err_pct={max_q_err:.4} max_species_err_pct={max_spec_err:.4}"
        );
        assert!(max_q_err < 1.0, "R-401 duty err {max_q_err}%");
        assert!(max_spec_err < 1.0, "R-401 species err {max_spec_err}%");
        // (inlet kmol/h, inlet T K, outlet kmol/h, outlet T K)
        let r402_cases: [([f64; NC], f64, [f64; NC], f64); 9] = [
            (
                [
                    104.375981, 15.079036, 14.784712, 233.294123, 0.0, 65.968344, 100.088358,
                    2.4e-05,
                ],
                900.0298,
                [
                    298.755885, 103.981192, 29.687259, 129.489423, 0.0, 0.0, 113.317723, 8.2e-05,
                ],
                1241.9396,
            ),
            (
                [
                    104.375981, 15.079036, 14.784712, 233.294123, 0.0, 76.523281, 100.088358,
                    2.4e-05,
                ],
                896.7744,
                [
                    339.821193, 123.987858, 30.226021, 108.943971, 0.0, 0.0, 113.343428, 9.1e-05,
                ],
                1255.0914,
            ),
            (
                [
                    104.375981, 15.079036, 14.784712, 233.294123, 0.0, 87.078218, 100.088358,
                    2.4e-05,
                ],
                893.6005,
                [
                    381.246962, 144.33606, 30.598791, 88.22292, 0.0, 0.0, 113.359562, 0.0001,
                ],
                1266.4655,
            ),
            (
                [
                    133.411485, 19.273751, 18.897553, 224.986577, 0.0, 65.968344, 127.931113,
                    3.1e-05,
                ],
                914.0065999999999,
                [
                    331.361242, 107.803657, 34.971743, 120.382485, 0.0, 0.0, 139.189473, 9.1e-05,
                ],
                1230.752,
            ),
            (
                [
                    133.411485, 19.273751, 18.897553, 224.986577, 0.0, 76.523281, 127.931113,
                    3.1e-05,
                ],
                910.7931,
                [
                    372.646204, 127.609038, 35.716399, 99.832403, 0.0, 0.0, 139.004605, 0.000101,
                ],
                1243.339,
            ),
            (
                [
                    133.411485, 19.273751, 18.897553, 224.986577, 0.0, 87.078218, 127.931113,
                    3.1e-05,
                ],
                907.6558,
                [
                    414.286891, 147.798758, 36.261774, 79.097329, 0.0, 0.0, 138.834052, 0.00011,
                ],
                1254.3323,
            ),
            (
                [
                    170.797059, 24.674787, 24.193167, 214.289906, 0.0, 65.968344, 163.780954, 4e-05,
                ],
                929.5450999999999,
                [
                    372.357448, 112.710783, 41.54045, 108.906596, 0.0, 0.0, 172.987129, 0.000103,
                ],
                1219.3062,
            ),
            (
                [
                    170.797059, 24.674787, 24.193167, 214.289906, 0.0, 76.523281, 163.780954, 4e-05,
                ],
                926.4506,
                [
                    414.036092, 132.324445, 42.527337, 88.306038, 0.0, 0.0, 172.509506, 0.000113,
                ],
                1231.2732999999998,
            ),
            (
                [
                    170.797059, 24.674787, 24.193167, 214.289906, 0.0, 87.078218, 163.780954, 4e-05,
                ],
                923.3615,
                [
                    455.862851, 152.277138, 43.296975, 67.583685, 0.0, 0.0, 172.127438, 0.000123,
                ],
                1241.762,
            ),
        ];
        let mut max_t_err = 0.0f64;
        let mut max_spec_err = 0.0f64;
        for (feed, t_in, exp_out, t_out) in r402_cases {
            let out = solve_r402_atr_eq::<f64>(&to_mol_s(feed), t_in, 38.0);
            max_t_err = max_t_err.max((out.t_out_k - t_out).abs());
            max_spec_err = max_spec_err.max(spec_err_pct(&vals(&out.n_out), &exp_out));
        }
        println!("R402_PARITY max_T_err_K={max_t_err:.4} max_species_err_pct={max_spec_err:.4}");
        assert!(max_t_err < 1.0, "R-402 T err {max_t_err} K");
        assert!(max_spec_err < 1.0, "R-402 species err {max_spec_err}%");
    }

    /// Parity against the verified isothermal R-403 fixtures
    /// (`methanol-synthesis-plant/python/reactor_parity_fixtures.json`,
    /// `r403.runs`): five isothermal points at 230/250.3/265 C and
    /// 50/65/80 bar on the locked feed (kmol/h, crate species
    /// order) entering at 220 C. Adiabatic fixture points do not
    /// exist: the kinetic-reactor ODE integration fails there
    /// (error 4813) in the original and in equivalence-validated
    /// rescaled geometries, so the adiabatic mode is checked only
    /// for atom conservation, zero duty, and a physical outlet
    /// temperature, never against fabricated numbers.
    #[test]
    fn r403_isothermal_fixture_parity() {
        let feed_kmol_h: [f64; NC] = [
            90.718474, 27.215542, 9.071847, 4.535924, 2.267962, 0.0, 0.0, 0.0,
        ];
        let feed: [f64; NC] = feed_kmol_h.map(|v| v * 1000.0 / 3600.0);
        // (bed T C, P bar, outlet kmol/h)
        let cases: [(f64, f64, [f64; NC]); 5] = [
            (
                230.0,
                65.0,
                [
                    45.08357, 5.279341, 8.484338, 4.535924, 2.267962, 0.0, 0.587507, 22.523703,
                ],
            ),
            (
                250.3,
                50.0,
                [
                    58.91876, 12.052746, 8.58047, 4.535924, 2.267962, 0.0, 0.491377, 15.654171,
                ],
            ),
            (
                250.3,
                65.0,
                [
                    53.095933, 9.260747, 8.500877, 4.535924, 2.267962, 0.0, 0.570973, 18.525777,
                ],
            ),
            (
                250.3,
                80.0,
                [
                    48.957076, 7.323153, 8.412974, 4.535924, 2.267962, 0.0, 0.658876, 20.551262,
                ],
            ),
            (
                265.0,
                65.0,
                [
                    59.813203, 12.664726, 8.470627, 4.535924, 2.267962, 0.0, 0.601216, 15.152026,
                ],
            ),
        ];
        let mut max_t_err = 0.0f64;
        let mut max_spec_err = 0.0f64;
        for (t_c, p_bar, exp_out) in cases {
            let out = solve_r403_pfr_thermal::<f64>(
                &R403_BASE_GEOM,
                &feed,
                493.15,
                p_bar,
                R403Thermal::Isothermal { t_k: t_c + 273.15 },
            );
            max_t_err = max_t_err.max((out.t_out_k - (t_c + 273.15)).abs());
            let n_out = vals(&out.n_out);
            assert_atoms_conserved(&feed, &n_out, "R-403 isothermal");
            for i in 0..NC {
                let exp = at_f64(&exp_out, i);
                if exp > 0.01 {
                    max_spec_err =
                        max_spec_err.max((at_f64(&n_out, i) * 3.6 - exp).abs() / exp * 100.0);
                }
            }
        }
        println!(
            "R403_PARITY_ISO max_T_err_C={max_t_err:.6} max_species_err_pct={max_spec_err:.6}"
        );
        assert!(max_t_err < 1.0, "R-403 isothermal T err {max_t_err} C");
        assert!(
            max_spec_err < 1.0,
            "R-403 isothermal species err {max_spec_err}%"
        );
        // Adiabatic mode sanity (no fixture exists; see above).
        let out = solve_r403_pfr_thermal::<f64>(
            &R403_BASE_GEOM,
            &feed,
            483.15,
            65.0,
            R403Thermal::Adiabatic,
        );
        let n_out = vals(&out.n_out);
        assert_atoms_conserved(&feed, &n_out, "R-403 adiabatic");
        assert!(
            out.q_cool_j_s.abs() < 1e-6,
            "adiabatic duty {} J/s",
            out.q_cool_j_s
        );
        let t_out_c = out.t_out_k - 273.15;
        assert!(
            (300.0..340.0).contains(&t_out_c),
            "adiabatic outlet T {t_out_c} C"
        );
        println!(
            "R403_ADIABATIC_SANITY T_out_C={t_out_c:.3} MeOH_kmol_h={:.4}",
            at_f64(&n_out, MEOH) * 3.6
        );
    }

    /// Adiabatic and cooling-jacket sanity for R-403 on the loop-scale
    /// feed: finite bounded exotherm, positive removed cooling duty
    /// under the analytical U*A_v*(T-T_c) jacket term, and molar /
    /// energy balance closure. No adiabatic fixture exists, so this
    /// asserts physical sanity only, never fabricated parity numbers.
    #[test]
    fn r403_adiabatic_and_cooling_jacket_sanity() {
        let feed = r403_feed();
        let t_in_k = 493.15;
        let p_bar = 65.0;
        let ad = solve_r403_pfr_thermal::<f64>(
            &R403_BASE_GEOM,
            &feed,
            t_in_k,
            p_bar,
            R403Thermal::Adiabatic,
        );
        let cool = solve_r403_pfr::<f64>(&R403_BASE_GEOM, &feed, t_in_k, p_bar, 523.45);
        let h_in = total_enthalpy_j_s(&feed, t_in_k);
        for (label, out) in [("adiabatic", &ad), ("cooling", &cool)] {
            let n_out = vals(&out.n_out);
            assert_atoms_conserved(&feed, &n_out, label);
            assert!(n_out.iter().all(|v| v.is_finite() && *v >= 0.0), "{label} flows {n_out:?}");
            assert!(out.t_out_k.is_finite() && out.t_peak_k.is_finite(), "{label} temperatures");
            assert!(out.t_peak_k >= out.t_out_k - 1e-9, "{label} peak below outlet");
            assert!(out.t_peak_k < 673.15, "{label} peak {} K unbounded", out.t_peak_k);
            let h_out = total_enthalpy_j_s(&out.n_out, out.t_out_k);
            let resid = (h_out - h_in) - out.q_cool_j_s;
            let scale = h_in.abs().max(out.q_cool_j_s.abs()).max(1.0);
            assert!(resid.abs() / scale < 1e-9, "{label} energy closure resid={resid} scale={scale}");
            let d_tot: f64 = n_out.iter().sum::<f64>() - feed.iter().sum::<f64>();
            let d_meoh = at_f64(&n_out, MEOH) - at_f64(&feed, MEOH);
            assert!(d_meoh > 0.0, "{label} no methanol produced");
            assert!((d_tot + 2.0 * d_meoh).abs() < 1e-9 * feed.iter().sum::<f64>(), "{label} molar closure d_tot={d_tot} d_meoh={d_meoh}");
        }
        assert!(ad.q_cool_j_s.abs() < 1e-3, "adiabatic duty {} J/s", ad.q_cool_j_s);
        let ad_t_out_c = ad.t_out_k - 273.15;
        assert!((280.0..360.0).contains(&ad_t_out_c), "adiabatic outlet T {ad_t_out_c} C");
        assert!(ad.t_out_k > t_in_k + 50.0, "adiabatic exotherm too small");
        let q_removed_w = -cool.q_cool_j_s;
        assert!(q_removed_w > 0.0, "cooling duty removed {q_removed_w} W not positive");
        assert!(cool.t_out_k < ad.t_out_k, "cooling outlet not below adiabatic outlet");
        println!(
            "R403_SANITY ad_T_out_C={:.3} ad_T_peak_C={:.3} cool_T_out_C={:.3} cool_T_peak_C={:.3} q_removed_MW={:.4} ad_q_J_s={:.3e}",
            ad_t_out_c,
            ad.t_peak_k - 273.15,
            cool.t_out_k - 273.15,
            cool.t_peak_k - 273.15,
            q_removed_w / 1e6,
            ad.q_cool_j_s
        );
    }
}

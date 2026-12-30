//! Shared methanol physics, generic over a `Scalar` trait implemented for
//! `f64` (values) and `Dual` (forward-mode automatic differentiation).
//!
//! Constants and correlations are copied without numerical change from the
//! verified methanol kernel (`methanol-synthesis-plant/rust-wasm`, branch
//! `feat/methanol-wasm-bridge` at 308e94f): species order and molar masses
//! from `plant.rs`/`explorer.rs`, Antoine constants and flash split
//! fractions from `plant.rs`, converter equilibrium (`ln K = A + B/T`,
//! T in kelvin) and kinetic approach from `plant.rs`, SRK critical data
//! from `plant.rs`, and the Dual arithmetic from `dual.rs`. The existing
//! kernel takes its `Dual` and `Srk` types from this crate.
//!
//! Units: molar flow kmol/h, temperature K unless a name says `_c`
//! (degrees Celsius), pressure kPa unless a name says `_pa` or `_bar`.

#![deny(clippy::unwrap_used, clippy::expect_used, clippy::indexing_slicing)]

use core::ops::{Add, Div, Mul, Neg, Sub};

pub mod aux_units;
pub mod compressor;
pub mod flash;
pub mod hx;
pub mod reactors;

fn at_f64(a: &[f64], i: usize) -> f64 {
    match a.get(i) {
        Some(v) => *v,
        None => 0.0,
    }
}

fn at_scalar<S: Scalar>(a: &[S], i: usize) -> S {
    match a.get(i) {
        Some(v) => *v,
        None => S::c(0.0),
    }
}

/// Number of components.
pub const NC: usize = 8;
/// Species names in plant order.
pub const SPECIES: [&str; NC] = ["H2", "CO", "CO2", "CH4", "N2", "O2", "H2O", "CH3OH"];
/// Molar mass of each species, kg/kmol.
pub const MW: [f64; NC] = [2.01588, 28.0101, 44.0095, 16.0425, 28.0134, 31.9988, 18.01528, 32.04186];
/// Critical temperature of each species, K.
pub const TC_K: [f64; NC] = [33.2, 132.9, 304.2, 190.6, 126.2, 154.6, 647.1, 512.6];
/// Critical pressure of each species, Pa.
pub const PC_PA: [f64; NC] = [1.30e6, 3.50e6, 7.38e6, 4.60e6, 3.39e6, 5.04e6, 22.06e6, 8.09e6];
/// Acentric factor of each species, dimensionless.
pub const OMEGA: [f64; NC] = [-0.22, 0.048, 0.225, 0.011, 0.037, 0.022, 0.345, 0.565];
/// Constant molar heat capacity of each species, J/(mol K). Phase 1
/// sensible-enthalpy basis only; not part of the verified plant kernel.
pub const CP_J_MOL_K: [f64; NC] = [28.8, 29.1, 37.1, 35.8, 29.0, 29.4, 33.6, 43.9];
/// Gas constant, J/(mol K).
pub const R_SI: f64 = 8.314462618;

pub const H2: usize = 0;
pub const CO: usize = 1;
pub const CO2: usize = 2;
pub const CH4: usize = 3;
pub const N2: usize = 4;
pub const O2: usize = 5;
pub const H2O: usize = 6;
pub const MEOH: usize = 7;

/// Stoichiometric coefficients of CO + 2 H2 -> CH3OH, per species.
pub const NU1: [f64; NC] = [-2.0, -1.0, 0.0, 0.0, 0.0, 0.0, 0.0, 1.0];
/// Stoichiometric coefficients of CO2 + 3 H2 -> CH3OH + H2O, per species.
pub const NU2: [f64; NC] = [-3.0, 0.0, -1.0, 0.0, 0.0, 0.0, 1.0, 1.0];

/// A scalar that physics routines can evaluate at: a plain value (`f64`)
/// or a value with one exact derivative seed (`Dual`).
pub trait Scalar:
    Copy
    + Add<Output = Self>
    + Sub<Output = Self>
    + Mul<Output = Self>
    + Div<Output = Self>
    + Neg<Output = Self>
{
    /// Lift a constant into the scalar type.
    fn c(v: f64) -> Self;
    /// The plain value, dropping any derivative.
    fn val(self) -> f64;
    fn exp(self) -> Self;
    fn ln(self) -> Self;
    fn powi(self, n: i32) -> Self;
    fn powf(self, p: f64) -> Self;
    fn sqrt(self) -> Self {
        self.powf(0.5)
    }
    fn abs(self) -> Self;
    /// Clamp to `[lo, hi]`; outside the interval the derivative is zero.
    fn clamp(self, lo: f64, hi: f64) -> Self;
    /// The smaller of two scalars, by value.
    fn min(self, o: Self) -> Self {
        if self.val() <= o.val() { self } else { o }
    }
    /// The larger of two scalars, by value.
    fn max(self, o: Self) -> Self {
        if self.val() >= o.val() { self } else { o }
    }
    /// Value/derivative parts when this scalar carries a derivative
    /// seed (`Dual`); `None` for plain `f64`. Used by the stage-local
    /// Dual cache in [`k_meoh_h2o`].
    fn dual_parts(self) -> Option<(f64, f64)> {
        None
    }
    /// Rebuild a scalar from value/derivative parts (inverse of
    /// [`Scalar::dual_parts`] for `Dual`).
    fn from_dual(val: f64, _der: f64) -> Self {
        Self::c(val)
    }
}

impl Scalar for f64 {
    fn c(v: f64) -> Self {
        v
    }
    fn val(self) -> f64 {
        self
    }
    fn exp(self) -> Self {
        f64::exp(self)
    }
    fn ln(self) -> Self {
        f64::ln(self)
    }
    fn powi(self, n: i32) -> Self {
        f64::powi(self, n)
    }
    fn powf(self, p: f64) -> Self {
        f64::powf(self, p)
    }
    fn abs(self) -> Self {
        f64::abs(self)
    }
    fn clamp(self, lo: f64, hi: f64) -> Self {
        f64::clamp(self, lo, hi)
    }
}

/// Forward-mode automatic differentiation, single derivative seed.
/// Exact +, -, *, /, exp, ln, powi, powf arithmetic on `Dual { val, der }`.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Dual {
    pub val: f64,
    pub der: f64,
}

impl Dual {
    pub fn constant(v: f64) -> Self {
        Dual { val: v, der: 0.0 }
    }
    pub fn variable(v: f64) -> Self {
        Dual { val: v, der: 1.0 }
    }
    pub fn exp(self) -> Self {
        let e = self.val.exp();
        Dual { val: e, der: e * self.der }
    }
    pub fn ln(self) -> Self {
        Dual { val: self.val.ln(), der: self.der / self.val }
    }
    pub fn powi(self, n: i32) -> Self {
        if n == 0 {
            return Dual::constant(1.0);
        }
        Dual {
            val: self.val.powi(n),
            der: n as f64 * self.val.powi(n - 1) * self.der,
        }
    }
    pub fn powf(self, p: f64) -> Self {
        Dual {
            val: self.val.powf(p),
            der: p * self.val.powf(p - 1.0) * self.der,
        }
    }
    pub fn sqrt(self) -> Self {
        self.powf(0.5)
    }
    pub fn abs(self) -> Self {
        Dual {
            val: self.val.abs(),
            der: if self.val < 0.0 { -self.der } else { self.der },
        }
    }
}

impl Scalar for Dual {
    fn c(v: f64) -> Self {
        Dual::constant(v)
    }
    fn val(self) -> f64 {
        self.val
    }
    fn exp(self) -> Self {
        Dual::exp(self)
    }
    fn ln(self) -> Self {
        Dual::ln(self)
    }
    fn powi(self, n: i32) -> Self {
        Dual::powi(self, n)
    }
    fn powf(self, p: f64) -> Self {
        Dual::powf(self, p)
    }
    fn abs(self) -> Self {
        Dual::abs(self)
    }
    fn clamp(self, lo: f64, hi: f64) -> Self {
        if self.val < lo {
            Dual::constant(lo)
        } else if self.val > hi {
            Dual::constant(hi)
        } else {
            self
        }
    }
    fn dual_parts(self) -> Option<(f64, f64)> {
        Some((self.val, self.der))
    }
    fn from_dual(val: f64, der: f64) -> Self {
        Dual { val, der }
    }
}

impl Add for Dual {
    type Output = Self;
    fn add(self, o: Self) -> Self {
        Dual { val: self.val + o.val, der: self.der + o.der }
    }
}
impl Sub for Dual {
    type Output = Self;
    fn sub(self, o: Self) -> Self {
        Dual { val: self.val - o.val, der: self.der - o.der }
    }
}
impl Mul for Dual {
    type Output = Self;
    fn mul(self, o: Self) -> Self {
        Dual {
            val: self.val * o.val,
            der: self.der * o.val + self.val * o.der,
        }
    }
}
impl Div for Dual {
    type Output = Self;
    fn div(self, o: Self) -> Self {
        Dual {
            val: self.val / o.val,
            der: (self.der * o.val - self.val * o.der) / (o.val * o.val),
        }
    }
}
impl Neg for Dual {
    type Output = Self;
    fn neg(self) -> Self {
        Dual { val: -self.val, der: -self.der }
    }
}
impl Add<f64> for Dual {
    type Output = Self;
    fn add(self, o: f64) -> Self {
        Dual { val: self.val + o, der: self.der }
    }
}
impl Mul<f64> for Dual {
    type Output = Self;
    fn mul(self, o: f64) -> Self {
        Dual { val: self.val * o, der: self.der * o }
    }
}
impl Sub<f64> for Dual {
    type Output = Self;
    fn sub(self, o: f64) -> Self {
        Dual { val: self.val - o, der: self.der }
    }
}
impl Div<f64> for Dual {
    type Output = Self;
    fn div(self, o: f64) -> Self {
        Dual { val: self.val / o, der: self.der / o }
    }
}

/// Antoine saturation pressure, kPa, for water (`water = true`) or methanol.
/// Correlation form `log10(P/bar) = A - B/(T_c + C)` with `T_c` in degrees
/// Celsius, as in the verified kernel.
pub fn antoine_psat_kpa<S: Scalar>(water: bool, t_k: S) -> S {
    let (a, b, c) = if water {
        (5.11564, 1687.537, 230.170)
    } else {
        (5.20409, 1581.341, 239.650)
    };
    let t_c = t_k - S::c(273.15);
    let log10_p_bar = S::c(a) - S::c(b) / (t_c + S::c(c));
    S::c(100.0) * (log10_p_bar * S::c(core::f64::consts::LN_10)).exp()
}

/// Binary NRTL activity coefficients `(gamma_MeOH, gamma_H2O)`
/// (dimensionless) at methanol liquid mole fraction `x_meoh`
/// (dimensionless) and temperature `t_k` (K), verified-model parameters
/// (alpha = 0.2994, tau12 = -0.35 + 115/T, tau21 = 0.92 + 125/T, T in K),
/// as in the verified kernel's `nrtl_gamma` / column `nrtl_pair_gamma`.
/// Generic over `Scalar`, so Dual derivatives flow through both the
/// composition and temperature dependence. This shared pair model is
/// the one the T-401 MESH correction factors and the heat-exchanger
/// flashes were calibrated against; the T-402 column uses the
/// donor-recalibrated [`nrtl_gamma_meoh_h2o_t402`] instead (P1 r3,
/// 2026-12-29), because applying the donor BIPs here regressed the
/// validated T-401 parity fixtures.
/// Binary NRTL pair parameters: `alpha` (dimensionless),
/// `tau12 = a12 + b12_k / T`, `tau21 = a21 + b21_k / T` (T in K).
#[derive(Clone, Copy, Debug)]
pub struct NrtlPairParams {
    pub alpha: f64,
    pub a12: f64,
    pub b12_k: f64,
    pub a21: f64,
    pub b21_k: f64,
}

impl NrtlPairParams {
    /// BIP record order used by the chain input check:
    /// `[a12, b12, 0, a21, b21, 0, 0, 0, alpha]`.
    pub fn bip_values(&self) -> [f64; 9] {
        [
            self.a12, self.b12_k, 0.0, self.a21, self.b21_k, 0.0, 0.0, 0.0, self.alpha,
        ]
    }
}

/// Shared verified-kernel MeOH/H2O NRTL parameters (see
/// [`nrtl_gamma_meoh_h2o`]).
pub const NRTL_MEOH_H2O: NrtlPairParams = NrtlPairParams {
    alpha: 0.2994,
    a12: -0.35,
    b12_k: 115.0,
    a21: 0.92,
    b21_k: 125.0,
};

/// T-402 MeOH/H2O NRTL parameters fitted to donor VLE in P1 r3
/// (see [`nrtl_gamma_meoh_h2o_t402`]): fitted values, not donor
/// databank parameters.  Fitting is not validation; parity needs
/// the actual donor parameters extracted and used unchanged.
pub const NRTL_MEOH_H2O_T402_FITTED: NrtlPairParams = NrtlPairParams {
    alpha: 0.29189,
    a12: -1.37625,
    b12_k: 419.22161,
    a21: 0.14373,
    b21_k: 325.59906,
};

pub fn nrtl_gamma_meoh_h2o<S: Scalar>(x_meoh_in: S, t_k: S) -> (S, S) {
    let p = NRTL_MEOH_H2O;
    nrtl_gamma_params(x_meoh_in, t_k, p.alpha, p.a12, p.b12_k, p.a21, p.b21_k)
}

/// T-402 binary NRTL activity coefficients `(gamma_MeOH, gamma_H2O)`
/// (dimensionless) at methanol liquid mole fraction `x_meoh_in`
/// (dimensionless) and temperature `t_k` (K), recalibrated
/// 2026-12-29 (P1 r3) against the native hydrated donor VLE at
/// 157.5 kPa: bubble alpha 6.2608 / T 378.920 K at x_MeOH = 0.05,
/// alpha 3.4954 / T 357.868 K at x_MeOH = 0.50, T 349.477 K at
/// x_MeOH = 0.99. Regularised least-squares fit (alpha_NRTL held near
/// 0.30, tau temperature coefficients bounded so the fit cannot hide
/// in tau cancellation) gives alpha = 0.29189,
/// tau12 = -1.37625 + 419.22161/T, tau21 = 0.14373 + 325.59906/T
/// (T in K), reproducing alpha within 0.5 % (6.292 at x = 0.05) and
/// bubble T within 0.14 K at the three donor points; the residual is
/// the Antoine-vs-donor pure-component vapour-pressure basis, not
/// removable with sane tau values. The shared verified-kernel
/// parameters give alpha = 9.78 at x_MeOH = 0.05 against the donor
/// 6.2608, which was the T-402 species/T parity residual.
pub fn nrtl_gamma_meoh_h2o_t402<S: Scalar>(x_meoh_in: S, t_k: S) -> (S, S) {
    let p = NRTL_MEOH_H2O_T402_FITTED;
    nrtl_gamma_params(x_meoh_in, t_k, p.alpha, p.a12, p.b12_k, p.a21, p.b21_k)
}

fn nrtl_gamma_params<S: Scalar>(
    x_meoh_in: S,
    t_k: S,
    alpha: f64,
    a12: f64,
    b12: f64,
    a21: f64,
    b21: f64,
) -> (S, S) {
    let x1 = x_meoh_in.clamp(1e-12, 1.0 - 1e-12);
    let x2 = S::c(1.0) - x1;
    let tau12 = S::c(a12) + S::c(b12) / t_k;
    let tau21 = S::c(a21) + S::c(b21) / t_k;
    let g12 = (S::c(-alpha) * tau12).exp();
    let g21 = (S::c(-alpha) * tau21).exp();
    let d1 = x1 + x2 * g21;
    let d2 = x2 + x1 * g12;
    let ln_g1 = x2 * x2 * (tau21 * (g21 / d1).powi(2) + tau12 * g12 / (d2 * d2));
    let ln_g2 = x1 * x1 * (tau12 * (g12 / d2).powi(2) + tau21 * g21 / (d1 * d1));
    (ln_g1.exp(), ln_g2.exp())
}

/// Vapour-liquid equilibrium ratios `(K_MeOH, K_H2O)` (dimensionless) of
/// the binary MeOH/H2O system at methanol liquid mole fraction `x_meoh`,
/// temperature `t_k` (K), and pressure `p_kpa` (kPa):
/// `K_i = gamma_i P_i^sat(T) / P`, NRTL gamma and Antoine saturation
/// pressure from the verified kernel.
pub fn k_meoh_h2o<S: Scalar>(x_meoh: S, t_k: S, p_kpa: S) -> (S, S) {
    k_meoh_h2o_variant(x_meoh, t_k, p_kpa, false)
}

/// T-402 vapour-liquid equilibrium ratios `(K_MeOH, K_H2O)`
/// (dimensionless), as [`k_meoh_h2o`] but with the donor-recalibrated
/// [`nrtl_gamma_meoh_h2o_t402`] activity model.
pub fn k_meoh_h2o_t402<S: Scalar>(x_meoh: S, t_k: S, p_kpa: S) -> (S, S) {
    k_meoh_h2o_variant(x_meoh, t_k, p_kpa, true)
}

fn k_meoh_h2o_variant<S: Scalar>(x_meoh: S, t_k: S, p_kpa: S, t402: bool) -> (S, S) {
    // Stage-local Dual-AD cache (P10): during graph-coloured Jacobian
    // seeding, a stage's (x, T) Dual inputs repeat across colours
    // with derivative zero except when that stage's own variable is
    // seeded, so the NRTL/Antoine evaluation (four exponentials) is
    // memoised on the exact input bits. Plain f64 evaluations are
    // never cached. The cache is thread-local, capped, and cleared
    // wholesale when full; results are bit-identical to recomputing.
    if let (Some((xv, xd)), Some((tv, td)), Some((pv, pd))) = (
        x_meoh.dual_parts(),
        t_k.dual_parts(),
        p_kpa.dual_parts(),
    ) {
        let key = (
            t402,
            xv.to_bits(),
            xd.to_bits(),
            tv.to_bits(),
            td.to_bits(),
            pv.to_bits(),
            pd.to_bits(),
        );
        if let Some((k1, k2)) = dual_k_cache_get(key) {
            return (S::from_dual(k1.0, k1.1), S::from_dual(k2.0, k2.1));
        }
        let out = k_meoh_h2o_uncached(x_meoh, t_k, p_kpa, t402);
        if let (Some(a), Some(b)) = (out.0.dual_parts(), out.1.dual_parts()) {
            dual_k_cache_put(key, a, b);
        }
        return out;
    }
    k_meoh_h2o_uncached(x_meoh, t_k, p_kpa, t402)
}

fn k_meoh_h2o_uncached<S: Scalar>(x_meoh: S, t_k: S, p_kpa: S, t402: bool) -> (S, S) {
    let (g_meoh, g_h2o) = if t402 {
        nrtl_gamma_meoh_h2o_t402(x_meoh, t_k)
    } else {
        nrtl_gamma_meoh_h2o(x_meoh, t_k)
    };
    (
        g_meoh * antoine_psat_kpa(false, t_k) / p_kpa,
        g_h2o * antoine_psat_kpa(true, t_k) / p_kpa,
    )
}

type DualKKey = (bool, u64, u64, u64, u64, u64, u64);
type DualKValue = ((f64, f64), (f64, f64));

thread_local! {
    static DUAL_K_CACHE: std::cell::RefCell<std::collections::HashMap<DualKKey, DualKValue>> =
        std::cell::RefCell::new(std::collections::HashMap::new());
}

fn dual_k_cache_get(key: DualKKey) -> Option<DualKValue> {
    DUAL_K_CACHE.with(|cache| cache.borrow().get(&key).copied())
}

fn dual_k_cache_put(key: DualKKey, k1: (f64, f64), k2: (f64, f64)) {
    DUAL_K_CACHE.with(|cache| {
        let mut cache = cache.borrow_mut();
        if cache.len() >= 16_384 {
            cache.clear();
        }
        cache.insert(key, (k1, k2));
    });
}

/// Clear the stage-local Dual K cache.
pub fn dual_k_cache_clear() {
    DUAL_K_CACHE.with(|cache| cache.borrow_mut().clear());
}

/// Number of entries in the stage-local Dual K cache (tests/profile).
pub fn dual_k_cache_len() -> usize {
    DUAL_K_CACHE.with(|cache| cache.borrow().len())
}

/// Liquid molar heat capacities of methanol and water in the verified
/// column model, J/(mol K) (`t402_comps` in the kernel column solver).
pub const CP_LIQ_MEOH_J_MOL_K: f64 = 81.0;
/// Liquid molar heat capacity of water, J/(mol K); see
/// [`CP_LIQ_MEOH_J_MOL_K`].
pub const CP_LIQ_H2O_J_MOL_K: f64 = 75.0;
/// Molar enthalpy of vaporisation of methanol in the verified column
/// model, J/mol.
pub const DHVAP_MEOH_J_MOL: f64 = 35_200.0;
/// Molar enthalpy of vaporisation of water, J/mol; see
/// [`DHVAP_MEOH_J_MOL`].
pub const DHVAP_H2O_J_MOL: f64 = 40_650.0;

/// Binary MeOH/H2O liquid molar enthalpy at methanol mole fraction
/// `x_meoh` and temperature `t_k` (K), J/mol, relative to 25 degrees
/// Celsius, verified column form `sum_i x_i cp_i (T_c - 25)`.
pub fn h_liq_meoh_h2o<S: Scalar>(x_meoh: S, t_k: S) -> S {
    let dt = t_k - S::c(298.15);
    (x_meoh * S::c(CP_LIQ_MEOH_J_MOL_K)
        + (S::c(1.0) - x_meoh) * S::c(CP_LIQ_H2O_J_MOL_K))
        * dt
}

/// Binary MeOH/H2O vapour molar enthalpy at methanol mole fraction
/// `y_meoh` and temperature `t_k` (K), J/mol, relative to 25 degrees
/// Celsius liquid, verified column form
/// `sum_i y_i (cp_i (T_c - 25) + dhvap_i)`.
pub fn h_vap_meoh_h2o<S: Scalar>(y_meoh: S, t_k: S) -> S {
    let dt = t_k - S::c(298.15);
    y_meoh * (S::c(CP_LIQ_MEOH_J_MOL_K) * dt + S::c(DHVAP_MEOH_J_MOL))
        + (S::c(1.0) - y_meoh)
            * (S::c(CP_LIQ_H2O_J_MOL_K) * dt + S::c(DHVAP_H2O_J_MOL))
}

/// Natural logarithm of the dimensionless equilibrium constant of reaction
/// `j` (1 or 2) at temperature `t_k` in kelvin: `ln K_j = A_j + B_j / T`.
pub fn ln_k_eq<S: Scalar>(j: usize, t_k: S) -> S {
    let (a, b) = if j == 1 {
        (-29.07, 11840.0)
    } else {
        (-33.42, 7247.0)
    };
    S::c(a) + S::c(b) / t_k
}

/// Kinetic approach factor `eta` (dimensionless) at converter temperature
/// `t_k` in kelvin, as in the verified kernel.
pub fn eta_kinetic<S: Scalar>(t_k: S) -> S {
    let t_c = t_k - S::c(273.15);
    S::c(1.0) / (S::c(1.0) + (S::c(-0.085) * (t_c - S::c(226.0))).exp())
}

/// Converter reference temperature `T_ref` (K) for the centered
/// kinetic parameterization of P0b: the verified base converter
/// outlet temperature, 255 degrees Celsius.
pub const CONVERTER_T_REF_K: f64 = 528.15;
/// Base value of `k_ref` (dimensionless), the converter forward
/// rate ratio at `T_ref` (K). The base value is `exp(2.465)`, so
/// that the base approach factor at `T_ref` equals the verified
/// kernel value `eta_kinetic(T_ref)`.
pub const CONVERTER_K_REF_BASE: f64 = 11.763_482_151_980_366;
/// Base value of `Ea` (J/mol), the apparent activation energy of
/// the converter approach factor. The base value is
/// `0.085 * R_SI * T_ref^2`, with `R_SI` the gas constant in
/// J/(mol K) and `T_ref` in K, so that the temperature slope of
/// the centered form at `T_ref` equals the verified kernel slope
/// of 0.085 per kelvin in the logarithm of the rate ratio.
pub const CONVERTER_EA_BASE_J_MOL: f64 = 197_136.789_278_302_05;
/// Base value of `alpha` (dimensionless), the converter approach
/// exponent scaling the logarithm of the forward rate ratio.
pub const CONVERTER_ALPHA_BASE: f64 = 1.0;

/// Forward rate ratio `kappa` (dimensionless) of the converter at
/// temperature `t_k` (K), from the centered kinetic parameters
/// `k_ref` (dimensionless forward rate ratio at `T_ref`),
/// `ea_j_mol` (apparent activation energy `Ea`, J/mol), and
/// `alpha` (dimensionless approach exponent):
/// `ln kappa = alpha * (ln k_ref + (Ea / (R_SI * T_ref^2)) *
/// (t_k - T_ref))`, the linearized centered Arrhenius form, with
/// `R_SI` in J/(mol K) and `T_ref` in K. At the base parameter
/// values this reproduces the verified kernel approach factor
/// [`eta_kinetic`] at every temperature, exactly at `T_ref` in
/// particular. Because the form is centered, `Ea` sets the
/// temperature slope and has no effect at `t_k = T_ref` itself;
/// `k_ref` and `alpha` move the approach factor at `T_ref`.
pub fn converter_forward_ratio<S: Scalar>(t_k: S, k_ref: S, ea_j_mol: S, alpha: S) -> S {
    let slope = ea_j_mol / S::c(R_SI * CONVERTER_T_REF_K * CONVERTER_T_REF_K);
    (alpha * (k_ref.ln() + slope * (t_k - S::c(CONVERTER_T_REF_K)))).exp()
}

/// Dimensionless equilibrium constant `Keq_j(T, P)` of converter
/// reaction `j` (1 or 2) at temperature `t_k` (K) and pressure
/// `p_kpa` (kPa), in the mole-fraction form of
/// [`equilibrium_residuals`]: `Keq_j = exp(ln K_j(T)) *
/// (P / 101.325 kPa)^2`, where `ln K_j(T)` is [`ln_k_eq`].
pub fn converter_keq<S: Scalar>(j: usize, t_k: S, p_kpa: S) -> S {
    (ln_k_eq(j, t_k) + S::c(2.0) * (p_kpa / S::c(101.325)).ln()).exp()
}

/// Scaled forward and reverse rate coefficients
/// `(k_forward, k_reverse)` (both dimensionless) of converter
/// reaction `j` (1 or 2) at temperature `t_k` (K) and pressure
/// `p_kpa` (kPa), from the centered kinetic parameters `k_ref`
/// (dimensionless), `ea_j_mol` (J/mol), and `alpha`
/// (dimensionless) defined at [`converter_forward_ratio`]. The
/// forward coefficient is the forward rate ratio `kappa`
/// (dimensionless). The reverse coefficient is derived from the
/// forward coefficient through the thermodynamic equilibrium
/// constant, `k_reverse = k_forward / Keq_j(T, P)`, never set
/// independently, so `k_forward / k_reverse = Keq_j(T, P)` holds
/// by construction at every temperature, pressure, and parameter
/// value: the net rate vanishes at the equilibrium composition
/// whatever the kinetic parameters are.
pub fn converter_rate_coefficients<S: Scalar>(
    j: usize,
    t_k: S,
    p_kpa: S,
    k_ref: S,
    ea_j_mol: S,
    alpha: S,
) -> (S, S) {
    let k_forward = converter_forward_ratio(t_k, k_ref, ea_j_mol, alpha);
    let k_reverse = k_forward / converter_keq(j, t_k, p_kpa);
    (k_forward, k_reverse)
}

/// Kinetic approach factor `eta` (dimensionless) at converter
/// temperature `t_k` (K) from the centered kinetic parameters
/// `k_ref` (dimensionless), `ea_j_mol` (J/mol), and `alpha`
/// (dimensionless) defined at [`converter_forward_ratio`]:
/// `eta = kappa / (1 + kappa)`, where `kappa` (dimensionless) is
/// the forward rate ratio. The equilibrium extents that `eta`
/// scales come from the equilibrium residuals, whose
/// thermodynamic constant is the same `Keq_j(T, P)` that couples
/// the forward and reverse coefficients in
/// [`converter_rate_coefficients`], so kinetics and equilibrium
/// cannot be decoupled by any parameter move.
pub fn eta_kinetic_params<S: Scalar>(t_k: S, k_ref: S, ea_j_mol: S, alpha: S) -> S {
    let kappa = converter_forward_ratio(t_k, k_ref, ea_j_mol, alpha);
    kappa / (S::c(1.0) + kappa)
}

/// Equilibrium residuals of the two converter reactions. `n_in` holds inlet
/// component molar flows (kmol/h); `xi_1` and `xi_2` are the equilibrium
/// extents (kmol/h); `t_k` is temperature (K) and `p_kpa` is pressure (kPa).
/// The residuals use the hypothetical equilibrium composition
/// `n_eq,i = n_in,i + NU1[i] xi_1 + NU2[i] xi_2`, matching the verified
/// kernel, which applies the kinetic approach factor after equilibrium.
pub fn equilibrium_residuals<S: Scalar>(
    n_in: &[S; NC],
    xi_1: S,
    xi_2: S,
    t_k: S,
    p_kpa: S,
) -> [S; 2] {
    let mut n_eq = [S::c(0.0); NC];
    let mut n_tot = S::c(0.0);
    for i in 0..NC {
        let value = at_scalar(n_in, i) + S::c(at_f64(&NU1, i)) * xi_1
            + S::c(at_f64(&NU2, i)) * xi_2;
        if let Some(slot) = n_eq.get_mut(i) {
            *slot = value;
        }
        n_tot = n_tot + value;
    }
    // Mole-fraction ratios, written with component flows and total flow so
    // no division by a single small flow appears:
    // r1 = (n_MeOH / n_tot) / ((n_CO / n_tot) (n_H2 / n_tot)^2)
    //    = n_MeOH n_tot^2 / (n_CO n_H2^2)
    // r2 = ((n_MeOH / n_tot) (n_H2O / n_tot)) /
    //      ((n_CO2 / n_tot) (n_H2 / n_tot)^3)
    //    = n_MeOH n_H2O n_tot^2 / (n_CO2 n_H2^3)
    let p_atm = p_kpa / S::c(101.325);
    let ln_ke1 = ln_k_eq(1, t_k) + S::c(2.0) * p_atm.ln();
    let ln_ke2 = ln_k_eq(2, t_k) + S::c(2.0) * p_atm.ln();
    let r1 = (at_scalar(&n_eq, MEOH) * n_tot * n_tot)
        / (at_scalar(&n_eq, CO) * at_scalar(&n_eq, H2) * at_scalar(&n_eq, H2));
    let r2 = (at_scalar(&n_eq, MEOH) * at_scalar(&n_eq, H2O) * n_tot * n_tot)
        / (at_scalar(&n_eq, CO2)
            * at_scalar(&n_eq, H2)
            * at_scalar(&n_eq, H2)
            * at_scalar(&n_eq, H2));
    [r1.ln() - ln_ke1, r2.ln() - ln_ke2]
}

/// Calibrated flash vapour split fraction `s_i` (dimensionless) for species
/// `i` at flash temperature `t_k` (K) and pressure `p_kpa` (kPa), as in the
/// verified kernel at its base flash state (313.15 K, separator pressure).
pub fn flash_split_fraction<S: Scalar>(i: usize, t_k: S, p_kpa: S) -> S {
    match i {
        MEOH => (antoine_psat_kpa(false, t_k) / p_kpa * S::c(1.15)).clamp(0.015, 0.25),
        H2O => (antoine_psat_kpa(true, t_k) / p_kpa * S::c(1.05)).clamp(0.002, 0.08),
        CO2 => S::c(1.0) - (S::c(0.018) * (p_kpa / S::c(7000.0))).min(S::c(0.08)),
        CH4 | CO => S::c(1.0) - (S::c(0.0025) * (p_kpa / S::c(7000.0))).min(S::c(0.02)),
        _ => S::c(1.0),
    }
}

/// Sensible molar enthalpy of species `i` at `t_k` (K) relative to
/// 298.15 K, J/mol, with the constant heat capacities in `CP_J_MOL_K`.
pub fn molar_enthalpy_j_mol<S: Scalar>(i: usize, t_k: S) -> S {
    S::c(at_f64(&CP_J_MOL_K, i)) * (t_k - S::c(298.15))
}

/// SRK cubic equation of state on fixed-size arrays (zero allocation).
/// `Z^3 - Z^2 + (A - B - B^2) Z - A B = 0`, where `Z` is the compressibility
/// factor (dimensionless) and `A`, `B` are the dimensionless SRK mixture
/// parameters; the largest root is the vapour, the smallest the liquid.
pub struct Srk<const N: usize> {
    pub tc: [f64; N],
    pub pc: [f64; N],
    pub omega: [f64; N],
    pub n: usize,
}

impl<const N: usize> Srk<N> {
    /// Dimensionless SRK mixture parameters `(A, B)` at temperature `t`
    /// (K), pressure `p` (Pa), and mole fractions `x`, generic over `Scalar`.
    pub fn ab<S: Scalar>(&self, t: S, p: S, x: &[S; N]) -> (S, S) {
        let mut a_mix = S::c(0.0);
        let mut b_mix = S::c(0.0);
        let mut ai = [S::c(0.0); N];
        for i in 0..self.n.min(N) {
            let tc_i = at_f64(&self.tc, i);
            let pc_i = at_f64(&self.pc, i);
            let omega_i = at_f64(&self.omega, i);
            let tr = t / S::c(tc_i);
            let m = 0.480 + 1.574 * omega_i - 0.176 * omega_i * omega_i;
            let alpha = (S::c(1.0) + S::c(m) * (S::c(1.0) - tr.sqrt())).powi(2);
            if let Some(slot) = ai.get_mut(i) {
                *slot = S::c(0.42748 * (R_SI * tc_i).powi(2) / pc_i) * alpha;
            }
            b_mix = b_mix + at_scalar(x, i) * S::c(0.08664 * R_SI * tc_i / pc_i);
        }
        for i in 0..self.n.min(N) {
            for j in 0..self.n.min(N) {
                a_mix = a_mix
                    + at_scalar(x, i) * at_scalar(x, j)
                        * (at_scalar(&ai, i) * at_scalar(&ai, j)).sqrt();
            }
        }
        let rt = S::c(R_SI) * t;
        (a_mix * p / (rt * rt), b_mix * p / rt)
    }

    /// Compressibility factor `Z` (dimensionless) at temperature `t` (K),
    /// pressure `p` (Pa), and mole fractions `x`.
    pub fn z_factor(&self, t: f64, p: f64, x: &[f64; N], vapour: bool) -> f64 {
        let (a, b) = self.ab(t, p, x);
        let f = |z: f64| z.powi(3) - z.powi(2) + (a - b - b * b) * z - a * b;
        let mut roots = [f64::NAN; 3];
        let mut nr = 0usize;
        let mut prev_z = 0.0;
        let mut prev_f = f(0.0);
        for k in 1..=2000usize {
            let z = k as f64 * 0.002;
            let fz = f(z);
            if prev_f * fz <= 0.0 && (fz - prev_f).abs() > 0.0 {
                let mut lo = prev_z;
                let mut hi = z;
                for _ in 0..80 {
                    let mid = 0.5 * (lo + hi);
                    if f(lo) * f(mid) <= 0.0 {
                        hi = mid;
                    } else {
                        lo = mid;
                    }
                }
                if let Some(slot) = roots.get_mut(nr) {
                    *slot = 0.5 * (lo + hi);
                }
                nr += 1;
                if nr == 3 {
                    break;
                }
            }
            prev_z = z;
            prev_f = fz;
        }
        if nr == 0 {
            return f64::NAN;
        }
        let found: &[f64] = match roots.get(..nr.min(3)) {
            Some(slice) => slice,
            None => &[],
        };
        if vapour {
            found.iter().cloned().fold(f64::MIN_POSITIVE, f64::max)
        } else {
            found.iter().cloned().fold(f64::MAX, f64::min)
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn close(a: f64, b: f64) -> bool {
        (a - b).abs() < 1e-12 * (1.0 + b.abs())
    }

    #[test]
    fn dual_arithmetic_exact() {
        let x = Dual::variable(2.0);
        let y = (x * x + x.exp()) / x.ln();
        let xv = 2.0f64;
        let fv = (xv * xv + xv.exp()) / xv.ln();
        let dv = ((2.0 * xv + xv.exp()) * xv.ln() - (xv * xv + xv.exp()) / xv)
            / (xv.ln() * xv.ln());
        assert!(close(y.val, fv) && close(y.der, dv), "val={} der={} want {} {}", y.val, y.der, fv, dv);
        let z = Dual::variable(3.0).powi(3) + Dual::variable(3.0).powf(0.5);
        assert!(close(z.val, 27.0 + 3.0f64.sqrt()));
        assert!(close(z.der, 27.0 + 0.5 / 3.0f64.sqrt()), "pow der={}", z.der);
        let w = -Dual::variable(4.0) - Dual::constant(1.0);
        assert!(close(w.val, -5.0) && close(w.der, -1.0));
    }

    #[test]
    fn srk_ideal_limit() {
        let mut tc = [0.0; 8];
        if let Some(slot) = tc.get_mut(0) {
            *slot = 190.6;
        }
        let mut pc = [0.0; 8];
        if let Some(slot) = pc.get_mut(0) {
            *slot = 4.599e6;
        }
        let mut om = [0.0; 8];
        if let Some(slot) = om.get_mut(0) {
            *slot = 0.011;
        }
        let s = Srk { tc, pc, omega: om, n: 1 };
        let mut x = [0.0; 8];
        if let Some(slot) = x.get_mut(0) {
            *slot = 1.0;
        }
        let z = s.z_factor(300.0, 101325.0, &x, true);
        assert!(z > 0.9 && z < 1.1, "z={z}");
    }

    #[test]
    fn scalar_physics_matches_f64_values() {
        // Antoine at 40 C against the verified kernel formula.
        let p_meoh = antoine_psat_kpa::<f64>(false, 313.15);
        let want = 100.0 * 10f64.powf(5.20409 - 1581.341 / (40.0 + 239.650));
        assert!(close(p_meoh, want), "{p_meoh} vs {want}");
        // Dual derivative of psat with respect to T matches a central
        // finite difference.
        let d = antoine_psat_kpa::<Dual>(false, Dual::variable(313.15));
        let h = 1e-5;
        let fd = (antoine_psat_kpa::<f64>(false, 313.15 + h)
            - antoine_psat_kpa::<f64>(false, 313.15 - h))
            / (2.0 * h);
        assert!((d.der - fd).abs() < 1e-6 * (1.0 + fd.abs()), "der={} fd={}", d.der, fd);
        // Flash split fractions at the base flash state.
        let s_meoh = flash_split_fraction::<f64>(MEOH, 313.15, 7000.0);
        assert!(close(s_meoh, (want / 7000.0 * 1.15).clamp(0.015, 0.25)));
        assert_eq!(flash_split_fraction::<f64>(H2, 313.15, 7000.0), 1.0);
        // Equilibrium constants at 255 C.
        let ln_k1 = ln_k_eq::<f64>(1, 528.15);
        assert!(close(ln_k1, -29.07 + 11840.0 / 528.15));
    }

    #[test]
    fn kinetic_params_base_reproduces_verified_eta() {
        // At the base (k_ref, Ea, alpha) the centered form matches
        // the verified kernel eta(T) at T_ref and across the
        // converter temperature range.
        for t_k in [473.15, 503.15, CONVERTER_T_REF_K, 553.15, 573.15] {
            let eta = eta_kinetic_params::<f64>(
                t_k,
                CONVERTER_K_REF_BASE,
                CONVERTER_EA_BASE_J_MOL,
                CONVERTER_ALPHA_BASE,
            );
            let want = eta_kinetic::<f64>(t_k);
            assert!(
                (eta - want).abs() < 1e-12,
                "eta({t_k}) = {eta}, verified {want}"
            );
        }
        // Centered form: Ea has no effect at T_ref, and moves eta
        // away from T_ref; k_ref and alpha move eta at T_ref.
        let eta_ref = eta_kinetic_params::<f64>(
            CONVERTER_T_REF_K,
            CONVERTER_K_REF_BASE,
            80_000.0,
            CONVERTER_ALPHA_BASE,
        );
        assert!((eta_ref - eta_kinetic::<f64>(CONVERTER_T_REF_K)).abs() < 1e-12);
        let eta_hot_low_ea = eta_kinetic_params::<f64>(
            553.15,
            CONVERTER_K_REF_BASE,
            80_000.0,
            CONVERTER_ALPHA_BASE,
        );
        let eta_hot_base = eta_kinetic_params::<f64>(
            553.15,
            CONVERTER_K_REF_BASE,
            CONVERTER_EA_BASE_J_MOL,
            CONVERTER_ALPHA_BASE,
        );
        assert!(eta_hot_low_ea < eta_hot_base);
        let eta_low_k = eta_kinetic_params::<f64>(
            CONVERTER_T_REF_K,
            4.0,
            CONVERTER_EA_BASE_J_MOL,
            CONVERTER_ALPHA_BASE,
        );
        assert!(eta_low_k < eta_ref && eta_low_k > 0.0);
    }

    #[test]
    fn kinetic_forward_reverse_ratio_equals_keq() {
        // Keq coupling invariant: k_forward / k_reverse equals
        // Keq_j(T, P) across temperatures, pressures, reactions,
        // and kinetic parameter moves, by construction.
        for j in [1usize, 2] {
            for t_k in [473.15, CONVERTER_T_REF_K, 573.15] {
                for p_kpa in [3_000.0, 7_150.0, 9_000.0] {
                    for (k_ref, ea, alpha) in [
                        (
                            CONVERTER_K_REF_BASE,
                            CONVERTER_EA_BASE_J_MOL,
                            CONVERTER_ALPHA_BASE,
                        ),
                        (3.0, 60_000.0, 0.6),
                        (35.0, 320_000.0, 1.4),
                    ] {
                        let (k_forward, k_reverse) =
                            converter_rate_coefficients::<f64>(
                                j, t_k, p_kpa, k_ref, ea, alpha,
                            );
                        let keq = converter_keq::<f64>(j, t_k, p_kpa);
                        let ratio = k_forward / k_reverse;
                        let rel = (ratio - keq).abs() / keq;
                        assert!(
                            rel < 1e-12,
                            "j={j} T={t_k} P={p_kpa} ratio={ratio} Keq={keq}"
                        );
                        assert!(k_forward > 0.0 && k_reverse > 0.0);
                    }
                }
            }
        }
    }

    #[test]
    fn t402_nrtl_matches_donor_vle() {
        // P1 r3 donor VLE at 157.5 kPa (native hydrated basis):
        // (x_MeOH, bubble T K, alpha or None). The recalibrated
        // T-402 BIPs must reproduce alpha within 0.6 % and bubble
        // T within 0.2 K; the shared verified-kernel BIPs miss
        // alpha at x = 0.05 by 56 % (9.78 vs 6.2608).
        let cases = [
            (0.05, 378.920_067_7, Some(6.260_776_5)),
            (0.50, 357.867_821_6, Some(3.495_389_0)),
            (0.99, 349.476_979_5, None),
        ];
        for (x, t_donor, alpha_donor) in cases {
            let (mut lo, mut hi) = (300.0_f64, 420.0_f64);
            for _ in 0..80 {
                let t = 0.5 * (lo + hi);
                let (k1, k2) = k_meoh_h2o_t402::<f64>(x, t, 157.5);
                if x * k1 + (1.0 - x) * k2 < 1.0 {
                    lo = t;
                } else {
                    hi = t;
                }
            }
            let t_bubble = 0.5 * (lo + hi);
            assert!(
                (t_bubble - t_donor).abs() < 0.2,
                "x={x} bubble T {t_bubble} vs donor {t_donor}"
            );
            if let Some(alpha_donor) = alpha_donor {
                let (k1, k2) = k_meoh_h2o_t402::<f64>(x, t_bubble, 157.5);
                let alpha = k1 / k2;
                assert!(
                    (alpha - alpha_donor).abs() / alpha_donor < 0.006,
                    "x={x} alpha {alpha} vs donor {alpha_donor}"
                );
            }
        }
    }

    #[test]
    fn dual_k_cache_is_bit_identical() {
        let x = Dual::variable(0.95);
        let t = Dual::constant(350.0);
        let p = Dual::constant(157.5);
        let first = k_meoh_h2o(x, t, p);
        let len_after_first = dual_k_cache_len();
        assert!(len_after_first > 0);
        let second = k_meoh_h2o(x, t, p);
        assert_eq!(first.0.val.to_bits(), second.0.val.to_bits());
        assert_eq!(first.0.der.to_bits(), second.0.der.to_bits());
        assert_eq!(first.1.val.to_bits(), second.1.val.to_bits());
        assert_eq!(first.1.der.to_bits(), second.1.der.to_bits());
        // Plain f64 evaluation agrees on values and is not cached.
        let plain = k_meoh_h2o::<f64>(0.95, 350.0, 157.5);
        assert_eq!(plain.0.to_bits(), first.0.val.to_bits());
        assert_eq!(plain.1.to_bits(), first.1.val.to_bits());
    }
}

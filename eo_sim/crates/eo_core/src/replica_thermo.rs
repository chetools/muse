//! Wave 3 wiring: replica thermo (open-literature 8-species parameters,
//! SRK vapor fugacity, Gibbs bridge) behind the `eo_physics` RAND Gibbs
//! minimiser, plus the R-403 cooled-mode equilibrium-reactor verification.
//!
//! Species orders differ between the crates and are permuted here, in
//! one place only:
//! - eo order:      [H2, CO, CO2, CH4, N2, O2, H2O, CH3OH]
//! - replica order: [H2, CH4, N2, O2, CO, CO2, H2O, CH3OH]
//!
//! The plant EO residuals stay Dual-AD generic in `eo_physics`; the
//! replica crate is f64-only, so this module is the f64 verification
//! path (equilibrium reactor, closure checks), not a residual rewrite.
//!
//! Absent species: the replica bridge `mu_over_rt` rejects `y_i = 0`
//! (the ln y_i term diverges). This adapter never calls it; it supplies
//! `g0`, `ln_phi`, and `h_partial` separately, and the SRK fugacity
//! route accepts zero mole fractions, so no epsilon trace is needed.

use eo_physics::gibbs::{
    element_totals, minimise, solve_adiabatic, total_enthalpy, GibbsError, GibbsOptions,
    GibbsThermo as RandGibbsThermo, NE,
};
use eo_physics::{MW, NC, R_SI};
use replica_thermo_dropin::gibbs_thermo_bridge::{
    GibbsThermo as ReplicaGibbsThermo, GibbsThermoBridge, VaporFugacityModel,
};
use replica_thermo_dropin::open_literature_methanol::build_gibbs_species;
use replica_thermo_dropin::srk_vapor::SrkVaporModel;

/// eo index -> replica index, eo order [H2, CO, CO2, CH4, N2, O2, H2O, CH3OH].
pub const EO_TO_REPLICA: [usize; NC] = [0, 4, 5, 1, 2, 3, 6, 7];

fn at(a: &[f64; NC], i: usize) -> f64 {
    a.get(i).copied().unwrap_or(0.0)
}

fn set(a: &mut [f64; NC], i: usize, v: f64) {
    if let Some(slot) = a.get_mut(i) {
        *slot = v;
    }
}

/// Permute an eo-order vector into replica order.
pub fn eo_to_replica(v: &[f64; NC]) -> [f64; NC] {
    let mut out = [0.0; NC];
    for (eo_i, &rep_i) in EO_TO_REPLICA.iter().enumerate() {
        set(&mut out, rep_i, at(v, eo_i));
    }
    out
}

/// Permute a replica-order vector into eo order.
pub fn replica_to_eo(v: &[f64; NC]) -> [f64; NC] {
    let mut out = [0.0; NC];
    for (eo_i, &rep_i) in EO_TO_REPLICA.iter().enumerate() {
        set(&mut out, eo_i, at(v, rep_i));
    }
    out
}

fn vec_to_eo(v: &[f64], what: &str) -> Result<[f64; NC], GibbsError> {
    if v.len() != NC {
        return Err(GibbsError::Thermo(format!(
            "{what}: replica returned {} values, expected {NC}",
            v.len()
        )));
    }
    let mut rep = [0.0; NC];
    for (i, &x) in v.iter().enumerate() {
        set(&mut rep, i, x);
    }
    Ok(replica_to_eo(&rep))
}

/// RAND `GibbsThermo` backed by the replica Gibbs bridge + SRK vapor
/// model on the open-literature 8-species parameter set.
pub struct ReplicaGibbsThermoAdapter {
    bridge: GibbsThermoBridge<SrkVaporModel>,
}

impl ReplicaGibbsThermoAdapter {
    pub fn new() -> Result<Self, GibbsError> {
        let species = build_gibbs_species()
            .map_err(|e| GibbsError::Thermo(format!("build_gibbs_species: {e}")))?;
        let srk = SrkVaporModel::open_literature_methanol()
            .map_err(|e| GibbsError::Thermo(format!("SrkVaporModel: {e}")))?;
        let bridge = GibbsThermoBridge::new(species, srk)
            .map_err(|e| GibbsError::Thermo(format!("GibbsThermoBridge::new: {e}")))?;
        Ok(Self { bridge })
    }

    fn ln_phi_replica(
        &self,
        t_k: f64,
        p_pa: f64,
        y_eo: &[f64; NC],
    ) -> Result<[f64; NC], GibbsError> {
        let y_rep = eo_to_replica(y_eo);
        let v = self
            .bridge
            .fugacity_model()
            .ln_phi(t_k, p_pa, &y_rep)
            .map_err(|e| GibbsError::Thermo(format!("srk ln_phi: {e}")))?;
        vec_to_eo(&v, "srk ln_phi")
    }

    fn h_dep_molar(&self, t_k: f64, p_pa: f64, y_eo: &[f64; NC]) -> Result<f64, GibbsError> {
        let y_rep = eo_to_replica(y_eo);
        self.bridge
            .fugacity_model()
            .molar_enthalpy_departure_j_per_mol(t_k, p_pa, &y_rep)
            .map_err(|e| GibbsError::Thermo(format!("srk h_dep: {e}")))
    }
}

impl RandGibbsThermo for ReplicaGibbsThermoAdapter {
    fn reference_pressure_pa(&self) -> f64 {
        self.bridge.p_ref_pa()
    }

    fn g0_j_mol(&self, t_k: f64) -> Result<[f64; NC], GibbsError> {
        let dg_rt = self
            .bridge
            .std_gibbs_over_rt(t_k)
            .map_err(|e| GibbsError::Thermo(format!("std_gibbs_over_rt: {e}")))?;
        let dg_eo = vec_to_eo(&dg_rt, "std_gibbs_over_rt")?;
        let mut out = [0.0; NC];
        for i in 0..NC {
            set(&mut out, i, at(&dg_eo, i) * R_SI * t_k);
        }
        Ok(out)
    }

    fn ln_phi(&self, t_k: f64, p_pa: f64, y: &[f64; NC]) -> Result<[f64; NC], GibbsError> {
        self.ln_phi_replica(t_k, p_pa, y)
    }

    fn h_partial_j_mol(&self, t_k: f64, p_pa: f64, y: &[f64; NC]) -> Result<[f64; NC], GibbsError> {
        let h_ig = self
            .bridge
            .ideal_gas_enthalpies_j_per_mol(t_k)
            .map_err(|e| GibbsError::Thermo(format!("ideal_gas_enthalpies: {e}")))?;
        let mut out = vec_to_eo(&h_ig, "ideal_gas_enthalpies")?;
        // Partial molar departure by forward difference of the total
        // departure N * h_dep_molar(y) with respect to n_i at fixed
        // other amounts (basis N = 1 mol). This is the exact partial
        // of the SRK mixture departure, not an equal allocation.
        let h_dep0 = self.h_dep_molar(t_k, p_pa, y)?;
        let eps = 1.0e-6;
        for i in 0..NC {
            let mut n = *y;
            set(&mut n, i, at(y, i) + eps);
            let total: f64 = n.iter().sum();
            let mut y_pert = [0.0; NC];
            for j in 0..NC {
                set(&mut y_pert, j, at(&n, j) / total);
            }
            let h_dep_pert = self.h_dep_molar(t_k, p_pa, &y_pert)?;
            let partial_dep = ((1.0 + eps) * h_dep_pert - h_dep0) / eps;
            let base = at(&out, i);
            set(&mut out, i, base + partial_dep);
        }
        Ok(out)
    }
}

/// R-403 cooled-mode verification input. Amounts in mol/s, eo order.
#[derive(Debug, Clone, Copy)]
pub struct R403Case {
    pub feed_mol_s: [f64; NC],
    pub t_in_k: f64,
    pub p_pa: f64,
    pub t_cool_k: f64,
    /// Total cooling UA over all segments, W/K.
    pub ua_total_w_k: f64,
    pub segments: usize,
}

/// R-403 cooled-mode verification result.
#[derive(Debug, Clone, Copy)]
pub struct R403Result {
    pub t_out_k: f64,
    pub t_peak_k: f64,
    /// Heat removed by cooling, kW (positive = removed).
    pub q_cool_kw: f64,
    pub n_out_mol_s: [f64; NC],
    /// Largest element-balance closure, kmol of atoms / h.
    pub element_closure_kmol_h: f64,
    /// Mass closure |m_out - m_in|, kg/h.
    pub mass_closure_kg_h: f64,
    pub outer_iterations: usize,
}

/// Nominal converter feed: syngas, 500 K, 75 bar.
pub fn r403_nominal_case() -> R403Case {
    // eo order [H2, CO, CO2, CH4, N2, O2, H2O, CH3OH], mol/s
    R403Case {
        feed_mol_s: [6.5, 1.5, 0.5, 0.3, 0.4, 0.0, 0.1, 0.2],
        t_in_k: 500.0,
        p_pa: 7_500_000.0,
        t_cool_k: 480.0,
        ua_total_w_k: 2_000.0,
        segments: 8,
    }
}

/// Perturbed point: hotter, lower pressure, more CO/CO2, less H2.
pub fn r403_perturbed_case() -> R403Case {
    R403Case {
        feed_mol_s: [6.0, 1.8, 0.7, 0.3, 0.4, 0.0, 0.1, 0.2],
        t_in_k: 515.0,
        p_pa: 6_500_000.0,
        t_cool_k: 485.0,
        ua_total_w_k: 1_600.0,
        segments: 8,
    }
}

fn cool_segment(
    thermo: &ReplicaGibbsThermoAdapter,
    n_mol_s: &[f64; NC],
    t_hot_k: f64,
    p_pa: f64,
    t_cool_k: f64,
    ua_w_k: f64,
) -> Result<(f64, f64), GibbsError> {
    // Heat removed this segment, W; never cool below coolant temperature.
    let q_w = ua_w_k * (t_hot_k - t_cool_k).max(0.0);
    if q_w <= 0.0 {
        return Ok((t_hot_k, 0.0));
    }
    let h_hot = total_enthalpy(thermo, n_mol_s, t_hot_k, p_pa)?;
    let h_target = h_hot - q_w;
    let h_at_cool = total_enthalpy(thermo, n_mol_s, t_cool_k, p_pa)?;
    if h_target <= h_at_cool {
        return Ok((t_cool_k, h_hot - h_at_cool));
    }
    // Bisection: total enthalpy is increasing in T at fixed composition.
    let (mut lo, mut hi) = (t_cool_k, t_hot_k);
    for _ in 0..100 {
        let mid = 0.5 * (lo + hi);
        if hi - lo <= 1.0e-9 * mid {
            break;
        }
        if total_enthalpy(thermo, n_mol_s, mid, p_pa)? < h_target {
            lo = mid;
        } else {
            hi = mid;
        }
    }
    Ok((0.5 * (lo + hi), q_w))
}

/// R-403 cooled-mode verification: cooled equilibrium reactor. Each
/// segment first equilibrates adiabatically (RAND Gibbs minimisation
/// closing the segment enthalpy balance), then rejects heat to the
/// coolant through its share of UA. The segment inlet-temperature
/// profile is closed by damped outer fixed-point iteration. There is
/// no fitted kinetic constant anywhere in this calculation; segment
/// equilibrium approach is the stated model.
pub fn r403_cooled_equilibrium(case: &R403Case) -> Result<R403Result, GibbsError> {
    if case.segments == 0 {
        return Err(GibbsError::InvalidInput(
            "R-403 segments must be >= 1".to_string(),
        ));
    }
    let thermo = ReplicaGibbsThermoAdapter::new()?;
    let options = r403_gibbs_options();
    let ua_seg = case.ua_total_w_k / case.segments as f64;

    // Profile guess: segment inlet temperatures, linear rise.
    let mut profile: Vec<f64> = (0..case.segments)
        .map(|i| case.t_in_k + 5.0 * i as f64)
        .collect();
    let damping = 0.7;
    let mut outer_iterations = 0usize;
    let mut n_out = case.feed_mol_s;
    let mut t_out = case.t_in_k;
    let mut t_peak = case.t_in_k;
    let mut q_cool_w = 0.0;
    let mut converged = false;

    for outer in 0..60 {
        outer_iterations = outer + 1;
        let mut n = case.feed_mol_s;
        let mut t = case.t_in_k;
        let mut new_profile = Vec::with_capacity(case.segments);
        let mut q_sum = 0.0;
        let mut peak = t;
        for _seg in 0..case.segments {
            new_profile.push(t);
            let ad = solve_adiabatic(
                &thermo,
                &n,
                t,
                case.p_pa,
                case.p_pa,
                case.t_cool_k,
                900.0,
                &options,
            )?;
            n = ad.solution.n_mol;
            peak = peak.max(ad.t_out_k);
            let (t_next, q_seg) =
                cool_segment(&thermo, &n, ad.t_out_k, case.p_pa, case.t_cool_k, ua_seg)?;
            q_sum += q_seg;
            t = t_next;
        }
        n_out = n;
        t_out = t;
        t_peak = peak;
        q_cool_w = q_sum;
        let max_diff = profile
            .iter()
            .zip(new_profile.iter())
            .map(|(a, b)| (a - b).abs())
            .fold(0.0_f64, f64::max);
        for (slot, &new_v) in profile.iter_mut().zip(new_profile.iter()) {
            *slot += damping * (new_v - *slot);
        }
        if max_diff <= 1.0e-3 {
            converged = true;
            break;
        }
    }
    if !converged {
        return Err(GibbsError::NotConverged(
            "R-403 damped profile iteration did not reach 1e-3 K".to_string(),
        ));
    }

    let e_in = element_totals(&case.feed_mol_s);
    let e_out = element_totals(&n_out);
    let mut element_closure = 0.0_f64;
    for e in 0..NE {
        let d = (e_out.get(e).copied().unwrap_or(0.0) - e_in.get(e).copied().unwrap_or(0.0)).abs();
        element_closure = element_closure.max(d);
    }
    // mol/s -> kmol/h is x3.6
    let element_closure_kmol_h = element_closure * 3.6;
    let mass_in: f64 = case
        .feed_mol_s
        .iter()
        .zip(MW.iter())
        .map(|(n, mw)| n * mw)
        .sum();
    let mass_out: f64 = n_out.iter().zip(MW.iter()).map(|(n, mw)| n * mw).sum();
    // g/s -> kg/h is x3.6
    let mass_closure_kg_h = (mass_out - mass_in).abs() * 3.6;

    Ok(R403Result {
        t_out_k: t_out,
        t_peak_k: t_peak,
        q_cool_kw: q_cool_w / 1_000.0,
        n_out_mol_s: n_out,
        element_closure_kmol_h,
        mass_closure_kg_h,
        outer_iterations,
    })
}

/// Restricted-equilibrium options for the converter: CH4 and O2 are
/// inert. Unrestricted Gibbs equilibrium over this species set
/// methanates almost completely (CO + 3 H2 -> CH4 + H2O); over a
/// methanol synthesis catalyst that channel is kinetically
/// suppressed, so the converter model is the restricted equilibrium
/// with CH4 as pass-through diluent. The restriction is explicit
/// here, with no fitted rate constant.
pub fn r403_gibbs_options() -> GibbsOptions {
    let mut inert_species = [false; NC];
    // eo order: CH4 = 3, O2 = 5
    if let Some(slot) = inert_species.get_mut(3) {
        *slot = true;
    }
    if let Some(slot) = inert_species.get_mut(5) {
        *slot = true;
    }
    GibbsOptions {
        expected_element_totals: None,
        inert_species,
    }
}

/// Equilibrium composition (eo order, mol) for a feed at T, P through
/// the replica-backed RAND minimiser. Exposed for wiring tests.
pub fn replica_equilibrium(
    feed_mol: &[f64; NC],
    t_k: f64,
    p_pa: f64,
) -> Result<[f64; NC], GibbsError> {
    let thermo = ReplicaGibbsThermoAdapter::new()?;
    let sol = minimise(&thermo, feed_mol, t_k, p_pa, &r403_gibbs_options())?;
    Ok(sol.n_mol)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn permutation_round_trip() {
        let v = [1.0, 2.0, 3.0, 4.0, 5.0, 6.0, 7.0, 8.0];
        assert_eq!(replica_to_eo(&eo_to_replica(&v)), v);
        // H2 stays 0, CO (eo 1) -> replica 4, CH3OH stays 7.
        let rep = eo_to_replica(&v);
        assert_eq!(at(&rep, 0), 1.0);
        assert_eq!(at(&rep, 4), 2.0);
        assert_eq!(at(&rep, 7), 8.0);
    }

    #[test]
    fn gibbs_adapter_element_balance() {
        let case = r403_nominal_case();
        let n_eq = replica_equilibrium(&case.feed_mol_s, 523.15, case.p_pa)
            .unwrap_or_else(|e| panic!("equilibrium failed: {e}"));
        let e_in = element_totals(&case.feed_mol_s);
        let e_out = element_totals(&n_eq);
        for e in 0..NE {
            let d =
                (e_out.get(e).copied().unwrap_or(0.0) - e_in.get(e).copied().unwrap_or(0.0)).abs();
            assert!(d <= 1.0e-6, "element {e} closure {d} mol/s");
        }
        // Methanol must be produced from this syngas at 523 K, 75 bar.
        assert!(at(&n_eq, 7) > at(&case.feed_mol_s, 7));
    }

    #[test]
    fn r403_nominal_converges_and_closes() {
        let r = r403_cooled_equilibrium(&r403_nominal_case())
            .unwrap_or_else(|e| panic!("R-403 nominal failed: {e}"));
        assert!(
            r.element_closure_kmol_h <= 1.0e-2,
            "closure {}",
            r.element_closure_kmol_h
        );
        assert!(r.t_peak_k > r403_nominal_case().t_in_k);
        assert!(r.q_cool_kw > 0.0);
        assert!(at(&r.n_out_mol_s, 7) > 0.2);
    }

    #[test]
    fn r403_perturbed_converges_and_closes() {
        let r = r403_cooled_equilibrium(&r403_perturbed_case())
            .unwrap_or_else(|e| panic!("R-403 perturbed failed: {e}"));
        assert!(
            r.element_closure_kmol_h <= 1.0e-2,
            "closure {}",
            r.element_closure_kmol_h
        );
        assert!(r.q_cool_kw > 0.0);
        assert!(at(&r.n_out_mol_s, 7) > 0.2);
    }
}

// ---------------------------------------------------------------------------
// Wave 3b Option A: Dual-to-f64 chain-rule / central-FD bridge.
//
// The replica crate is f64-only and frozen. Plant residuals are generic
// over `eo_physics::Scalar` (f64 values, Dual for Jacobian seeding). This
// bridge evaluates a replica f64 function at the input values and, for
// every input carrying a nonzero Dual derivative, central-finite-
// differences the replica function (relative step 1e-6) to form the
// gradient; the output derivative is grad . input-derivatives (chain
// rule). Unseeded evaluations cost one replica call.
// ---------------------------------------------------------------------------

use eo_physics::{Scalar, CH4 as EO_CH4, CO as EO_CO, CO2 as EO_CO2, H2O as EO_H2O, MEOH as EO_MEOH};
use replica_thermo_dropin::dippr_late::{PureComponentData, PurePropertyProvider};
use replica_thermo_dropin::nrtl_gamma_phi::{NrtlGammaPhiModel, VleReferenceInputs};
use replica_thermo_dropin::open_literature_methanol::{
    build_nrtl_gamma_phi_model, build_pure_components, IDX_CH3OH, IDX_H2O,
};
use std::sync::OnceLock;

// Central-FD lift of an f64 replica function to Scalar inputs/outputs,
// memoised on exact input bits (Jacobian seeding repeats values).
type FdCache = std::cell::RefCell<std::collections::HashMap<(u8, u64, u64, u64), Vec<f64>>>;
thread_local! {
    static FD_CACHE: FdCache =
        std::cell::RefCell::new(std::collections::HashMap::new());
}

fn cached_eval<F: Fn(&[f64]) -> Vec<f64>>(id: u8, vals: &[f64], f: &F) -> Vec<f64> {
    let key = (
        id,
        vals.first().copied().unwrap_or(0.0).to_bits(),
        vals.get(1).copied().unwrap_or(0.0).to_bits(),
        vals.get(2).copied().unwrap_or(0.0).to_bits(),
    );
    if let Some(v) = FD_CACHE.with(|c| c.borrow().get(&key).cloned()) {
        return v;
    }
    let out = f(vals);
    FD_CACHE.with(|c| {
        let mut cache = c.borrow_mut();
        if cache.len() >= 65_536 {
            cache.clear();
        }
        cache.insert(key, out.clone());
    });
    out
}

pub fn fd_lift<S: Scalar, F: Fn(&[f64]) -> Vec<f64>>(id: u8, inputs: &[S], f: F) -> Vec<S> {
    let vals: Vec<f64> = inputs.iter().map(|v| v.val()).collect();
    let base = cached_eval(id, &vals, &f);
    let mut ders = vec![0.0; base.len()];
    for (i, input) in inputs.iter().enumerate() {
        let der_in = match input.dual_parts() {
            Some((_, d)) => d,
            None => 0.0,
        };
        if der_in == 0.0 {
            continue;
        }
        let v = match vals.get(i) {
            Some(x) => *x,
            None => 0.0,
        };
        let h = 1e-6 * v.abs().max(1e-4); // trace fractions: absolute step must stay << impurity
        let mut plus = vals.clone();
        let mut minus = vals.clone();
        if let Some(slot) = plus.get_mut(i) {
            *slot = v + h;
        }
        if let Some(slot) = minus.get_mut(i) {
            *slot = v - h;
        }
        let fp = cached_eval(id, &plus, &f);
        let fm = cached_eval(id, &minus, &f);
        for (j, dslot) in ders.iter_mut().enumerate() {
            let a = fp.get(j).copied().unwrap_or(0.0);
            let b = fm.get(j).copied().unwrap_or(0.0);
            *dslot += (a - b) / (2.0 * h) * der_in;
        }
    }
    base.iter()
        .zip(ders.iter())
        .map(|(v, d)| S::from_dual(*v, *d))
        .collect()
}

struct ReplicaModels {
    nrtl: NrtlGammaPhiModel,
    pure: [PureComponentData; NC],
    bridge: GibbsThermoBridge<SrkVaporModel>,
    srk: SrkVaporModel,
}

fn models() -> &'static ReplicaModels {
    static MODELS: OnceLock<ReplicaModels> = OnceLock::new();
    MODELS.get_or_init(|| {
        let nrtl = match build_nrtl_gamma_phi_model() {
            Ok(m) => m,
            Err(e) => panic!("build_nrtl_gamma_phi_model: {e}"),
        };
        let species = match build_gibbs_species() {
            Ok(s) => s,
            Err(e) => panic!("build_gibbs_species: {e}"),
        };
        let srk = match SrkVaporModel::open_literature_methanol() {
            Ok(m) => m,
            Err(e) => panic!("SrkVaporModel: {e}"),
        };
        let bridge = match GibbsThermoBridge::new(species, match SrkVaporModel::open_literature_methanol() {
            Ok(m) => m,
            Err(e) => panic!("SrkVaporModel: {e}"),
        }) {
            Ok(b) => b,
            Err(e) => panic!("GibbsThermoBridge::new: {e}"),
        };
        ReplicaModels {
            nrtl,
            pure: build_pure_components(),
            bridge,
            srk,
        }
    })
}

fn pure_comp(idx: usize) -> &'static PureComponentData {
    match models().pure.get(idx) {
        Some(c) => c,
        None => panic!("pure component index {idx} out of range"),
    }
}

/// Replica DIPPR-101 saturation pressure, kPa (water or methanol).
fn psat_kpa_f64(water: bool, t_k: f64) -> f64 {
    let idx = if water { IDX_H2O } else { IDX_CH3OH };
    let t = t_k.clamp(260.0, 500.0);
    match pure_comp(idx).vapor_pressure_pa(t) {
        Ok(p) => p / 1000.0,
        Err(_) => f64::NAN,
    }
}

/// Saturation pressure (kPa) routed through replica DIPPR-101.
pub fn replica_psat_kpa<S: Scalar>(water: bool, t_k: S) -> S {
    let out = fd_lift(if water { 1 } else { 21 }, &[t_k], |v| {
        vec![psat_kpa_f64(water, v.first().copied().unwrap_or(0.0))]
    });
    out.first().copied().unwrap_or_else(|| S::c(f64::NAN))
}

/// d(ln psat)/dT (1/K) at `t_k`, central FD on the replica psat route.
pub fn replica_dln_psat_dt(water: bool, t_k: f64) -> f64 {
    let h = 1e-4 * t_k.abs().max(1.0);
    let a = psat_kpa_f64(water, t_k + h).ln();
    let b = psat_kpa_f64(water, t_k - h).ln();
    (a - b) / (2.0 * h)
}

fn gamma_f64(x_meoh: f64, t_k: f64) -> (f64, f64) {
    let x = x_meoh.clamp(1e-12, 1.0 - 1e-12);
    let mut x_rep = [0.0; NC];
    set(&mut x_rep, IDX_H2O, 1.0 - x);
    set(&mut x_rep, IDX_CH3OH, x);
    let mut ln_g = [0.0; NC];
    match models().nrtl.ln_gamma_nrtl(t_k.clamp(260.0, 500.0), &x_rep, &mut ln_g) {
        Ok(()) => (
            at(&ln_g, IDX_CH3OH).exp(),
            at(&ln_g, IDX_H2O).exp(),
        ),
        Err(_) => (f64::NAN, f64::NAN),
    }
}

/// Binary NRTL gammas `(gamma_MeOH, gamma_H2O)` from the replica model
/// (measured MeOH/H2O pair, explicit-zero elsewhere).
pub fn replica_nrtl_gamma<S: Scalar>(x_meoh: S, t_k: S) -> (S, S) {
    let out = fd_lift(2, &[x_meoh, t_k], |v| {
        let (a, b) = gamma_f64(
            v.first().copied().unwrap_or(0.0),
            v.get(1).copied().unwrap_or(0.0),
        );
        vec![a, b]
    });
    (
        out.first().copied().unwrap_or_else(|| S::c(f64::NAN)),
        out.get(1).copied().unwrap_or_else(|| S::c(f64::NAN)),
    )
}

fn k_f64(x_meoh: f64, t_k: f64, p_kpa: f64) -> (f64, f64) {
    let x = x_meoh.clamp(1e-12, 1.0 - 1e-12);
    let t = t_k.clamp(260.0, 500.0);
    let p_pa = (p_kpa * 1000.0).max(1.0);
    // Ideal-K vapour estimate for the SRK phi evaluation.
    let (g1, g2) = gamma_f64(x, t);
    let k1_id = g1 * psat_kpa_f64(false, t) / p_kpa.max(1e-9);
    let k2_id = g2 * psat_kpa_f64(true, t) / p_kpa.max(1e-9);
    let y1_raw = k1_id * x;
    let y2_raw = k2_id * (1.0 - x);
    let y_tot = (y1_raw + y2_raw).max(1e-300);
    let mut x_rep = [0.0; NC];
    set(&mut x_rep, IDX_H2O, 1.0 - x);
    set(&mut x_rep, IDX_CH3OH, x);
    let mut y_rep = [0.0; NC];
    set(&mut y_rep, IDX_H2O, y2_raw / y_tot);
    set(&mut y_rep, IDX_CH3OH, y1_raw / y_tot);
    let mut p_sat = [1.0e5; NC];
    set(&mut p_sat, IDX_H2O, psat_kpa_f64(true, t) * 1000.0);
    set(&mut p_sat, IDX_CH3OH, psat_kpa_f64(false, t) * 1000.0);
    let refs = VleReferenceInputs {
        p_sat_pa: &p_sat,
        phi_sat: None,
        enable_poynting: false,
    };
    match models()
        .nrtl
        .evaluate_k_values(t, p_pa, &x_rep, &y_rep, refs, &models().srk)
    {
        Ok(eval) => (
            eval.k_values.get(IDX_CH3OH).copied().unwrap_or(f64::NAN),
            eval.k_values.get(IDX_H2O).copied().unwrap_or(f64::NAN),
        ),
        Err(_) => (k1_id, k2_id),
    }
}

/// Binary K values `(K_MeOH, K_H2O)` from replica gamma-phi evaluation
/// (NRTL gamma, DIPPR psat, SRK vapour fugacity).
pub fn replica_k_meoh_h2o<S: Scalar>(x_meoh: S, t_k: S, p_kpa: S) -> (S, S) {
    let out = fd_lift(3, &[x_meoh, t_k, p_kpa], |v| {
        let (a, b) = k_f64(
            v.first().copied().unwrap_or(0.0),
            v.get(1).copied().unwrap_or(0.0),
            v.get(2).copied().unwrap_or(0.0),
        );
        vec![a, b]
    });
    (
        out.first().copied().unwrap_or_else(|| S::c(f64::NAN)),
        out.get(1).copied().unwrap_or_else(|| S::c(f64::NAN)),
    )
}

fn h_liq_pure_f64(idx: usize, t_k: f64) -> f64 {
    // Relative to liquid at 298.15 K (legacy reference frame).
    let c = pure_comp(idx);
    let h = c.liquid_enthalpy_late_j_mol(t_k.clamp(260.0, 500.0));
    let h_ref = c.liquid_enthalpy_late_j_mol(298.15);
    match (h, h_ref) {
        (Ok(a), Ok(b)) => a - b,
        _ => f64::NAN,
    }
}

fn h_vap_pure_f64(idx: usize, t_k: f64) -> f64 {
    // Relative to liquid at 298.15 K (legacy reference frame).
    let c = pure_comp(idx);
    let h = c.vapor_enthalpy_late_j_mol(t_k.clamp(260.0, 500.0), 101_325.0, None);
    let h_ref = c.liquid_enthalpy_late_j_mol(298.15);
    match (h, h_ref) {
        (Ok(a), Ok(b)) => a - b,
        _ => f64::NAN,
    }
}

/// Binary liquid molar enthalpy (J/mol) from replica LATE enthalpies.
pub fn replica_h_liq<S: Scalar>(x_meoh: S, t_k: S) -> S {
    let out = fd_lift(4, &[x_meoh, t_k], |v| {
        let x = v.first().copied().unwrap_or(0.0);
        let t = v.get(1).copied().unwrap_or(0.0);
        vec![x * h_liq_pure_f64(IDX_CH3OH, t) + (1.0 - x) * h_liq_pure_f64(IDX_H2O, t)]
    });
    out.first().copied().unwrap_or_else(|| S::c(f64::NAN))
}

/// Binary vapour molar enthalpy (J/mol) from replica LATE enthalpies.
pub fn replica_h_vap<S: Scalar>(y_meoh: S, t_k: S) -> S {
    let out = fd_lift(5, &[y_meoh, t_k], |v| {
        let y = v.first().copied().unwrap_or(0.0);
        let t = v.get(1).copied().unwrap_or(0.0);
        vec![y * h_vap_pure_f64(IDX_CH3OH, t) + (1.0 - y) * h_vap_pure_f64(IDX_H2O, t)]
    });
    out.first().copied().unwrap_or_else(|| S::c(f64::NAN))
}

/// Sensible molar enthalpy (J/mol) of eo species `i` from replica
/// ideal-gas Cp integral, 298.15 K reference.
pub fn replica_molar_enthalpy<S: Scalar>(i: usize, t_k: S) -> S {
    let rep_idx = EO_TO_REPLICA.get(i).copied().unwrap_or(0);
    let out = fd_lift(30 + (i as u8), &[t_k], |v| {
        let t = v.first().copied().unwrap_or(0.0);
        vec![pure_comp(rep_idx).ideal_gas_enthalpy_integral_j_mol(298.15, t).unwrap_or(f64::NAN)]
    });
    out.first().copied().unwrap_or_else(|| S::c(f64::NAN))
}

fn ln_k_eq_f64(j: usize, t_k: f64) -> f64 {
    // Replica order: H2 0, CO 4, CO2 5, H2O 6, CH3OH 7.
    let dg = match models().bridge.std_gibbs_over_rt(t_k.clamp(260.0, 1200.0)) {
        Ok(v) => v,
        Err(_) => return f64::NAN,
    };
    let g = |i: usize| dg.get(i).copied().unwrap_or(f64::NAN);
    if j == 1 {
        // CO + 2 H2 -> CH3OH
        -(g(7) - g(4) - 2.0 * g(0))
    } else {
        // CO2 + 3 H2 -> CH3OH + H2O
        -(g(7) + g(6) - g(5) - 3.0 * g(0))
    }
}

/// Converter equilibrium residuals with replica ln K (bridge standard
/// Gibbs energies); composition algebra identical to the legacy form.
pub fn replica_equilibrium_residuals<S: Scalar>(
    n_in: &[S; NC],
    xi_1: S,
    xi_2: S,
    t_k: S,
    p_kpa: S,
) -> [S; 2] {
    let mut n_eq = [S::c(0.0); NC];
    let mut n_tot = S::c(0.0);
    for i in 0..NC {
        let nu1 = eo_physics::NU1.get(i).copied().unwrap_or(0.0);
        let nu2 = eo_physics::NU2.get(i).copied().unwrap_or(0.0);
        let value = n_in.get(i).copied().unwrap_or_else(|| S::c(0.0))
            + S::c(nu1) * xi_1
            + S::c(nu2) * xi_2;
        if let Some(slot) = n_eq.get_mut(i) {
            *slot = value;
        }
        n_tot = n_tot + value;
    }
    let at_s = |a: &[S; NC], i: usize| a.get(i).copied().unwrap_or_else(|| S::c(0.0));
    let ln_k1 = fd_lift(7, &[t_k], |v| {
        vec![ln_k_eq_f64(1, v.first().copied().unwrap_or(0.0))]
    })
    .first()
    .copied()
    .unwrap_or_else(|| S::c(f64::NAN));
    let ln_k2 = fd_lift(8, &[t_k], |v| {
        vec![ln_k_eq_f64(2, v.first().copied().unwrap_or(0.0))]
    })
    .first()
    .copied()
    .unwrap_or_else(|| S::c(f64::NAN));
    let p_atm = p_kpa / S::c(101.325);
    let ln_ke1 = ln_k1 + S::c(2.0) * p_atm.ln();
    let ln_ke2 = ln_k2 + S::c(2.0) * p_atm.ln();
    let r1 = (at_s(&n_eq, EO_MEOH) * n_tot * n_tot)
        / (at_s(&n_eq, EO_CO) * at_s(&n_eq, 0) * at_s(&n_eq, 0));
    let r2 = (at_s(&n_eq, EO_MEOH) * at_s(&n_eq, EO_H2O) * n_tot * n_tot)
        / (at_s(&n_eq, EO_CO2)
            * at_s(&n_eq, 0)
            * at_s(&n_eq, 0)
            * at_s(&n_eq, 0));
    [r1.ln() - ln_ke1, r2.ln() - ln_ke2]
}

fn flash_split_f64(i: usize, t_k: f64, p_kpa: f64) -> f64 {
    let p = p_kpa.max(1e-9);
    match i {
        EO_MEOH => (psat_kpa_f64(false, t_k) / p * 1.15).clamp(0.015, 0.25),
        EO_H2O => (psat_kpa_f64(true, t_k) / p * 1.05).clamp(0.002, 0.08),
        EO_CO2 | EO_CH4 | EO_CO => {
            // Dissolved fraction proportional to P/H_mix (replica Henry,
            // 50/50 MeOH/H2O solvent); coefficient calibrated so the
            // dissolved fraction matches the legacy base point
            // (313.15 K, 7000 kPa), same status as the 1.15/1.05 factors.
            let (rep_idx, coeff, cap) = if i == EO_CO2 {
                (5usize, 0.185f64, 0.08f64)
            } else if i == EO_CH4 {
                (1usize, 0.30f64, 0.02f64)
            } else {
                (4usize, 0.51f64, 0.02f64)
            };
            let mut x_rep = [0.0; NC];
            set(&mut x_rep, IDX_H2O, 0.5);
            set(&mut x_rep, IDX_CH3OH, 0.5);
            let mut is_henry = [false; NC];
            if let Some(slot) = is_henry.get_mut(rep_idx) {
                *slot = true;
            }
            let ln_h = models()
                .nrtl
                .ln_henry_mix_pa(rep_idx, t_k.clamp(260.0, 500.0), &x_rep, &is_henry)
                .unwrap_or(f64::NAN);
            let dissolved = (coeff * (p * 1000.0) / ln_h.exp()).min(cap);
            1.0 - dissolved
        }
        _ => 1.0,
    }
}

/// Flash vapour split fraction with replica psat/Henry thermo;
/// legacy calibration factors/clamps retained (documented above).
pub fn replica_flash_split<S: Scalar>(i: usize, t_k: S, p_kpa: S) -> S {
    let out = fd_lift(50 + (i as u8), &[t_k, p_kpa], |v| {
        vec![flash_split_f64(
            i,
            v.first().copied().unwrap_or(0.0),
            v.get(1).copied().unwrap_or(0.0),
        )]
    });
    out.first().copied().unwrap_or_else(|| S::c(f64::NAN))
}

#[cfg(test)]
mod dual_adapter_tests {
    use super::*;
    use eo_physics::Dual;

    #[test]
    fn fd_lift_gradient_matches_analytic() {
        // f(x,y) = x^2 * exp(y); seed dx=1, dy=0 then dx=0, dy=1.
        let f = |v: &[f64]| {
            let x = v.first().copied().unwrap_or(0.0);
            let y = v.get(1).copied().unwrap_or(0.0);
            vec![x * x * y.exp()]
        };
        let out = fd_lift(10, &[Dual { val: 1.3, der: 1.0 }, Dual { val: 0.4, der: 0.0 }], f);
        let o = out.first().copied().unwrap_or(Dual { val: 0.0, der: 0.0 });
        assert!((o.val - 1.3 * 1.3 * 0.4f64.exp()).abs() < 1e-12);
        assert!((o.der - 2.0 * 1.3 * 0.4f64.exp()).abs() < 1e-6, "der {}", o.der);
        let out = fd_lift(11, &[Dual { val: 1.3, der: 0.0 }, Dual { val: 0.4, der: 1.0 }], f);
        let o = out.first().copied().unwrap_or(Dual { val: 0.0, der: 0.0 });
        assert!((o.der - 1.3 * 1.3 * 0.4f64.exp()).abs() < 1e-6, "der {}", o.der);
        // Chain rule: seed both, der = df/dx + 2 df/dy.
        let out = fd_lift(12, &[Dual { val: 1.3, der: 1.0 }, Dual { val: 0.4, der: 2.0 }], f);
        let o = out.first().copied().unwrap_or(Dual { val: 0.0, der: 0.0 });
        let expect = 2.0 * 1.3 * 0.4f64.exp() + 2.0 * 1.3 * 1.3 * 0.4f64.exp();
        assert!((o.der - expect).abs() < 1e-6, "der {} expect {expect}", o.der);
    }

    #[test]
    fn replica_proxy_values_sane() {
        let psat_w = replica_psat_kpa::<f64>(true, 373.15);
        assert!((psat_w - 101.325).abs() < 2.0, "psat_w {psat_w}");
        let (k1, k2) = replica_k_meoh_h2o::<f64>(0.5, 350.0, 157.5);
        assert!(k1 > k2 && k2 > 0.0, "k {k1} {k2}");
        let (g1, g2) = replica_nrtl_gamma::<f64>(0.5, 350.0);
        assert!(g1 > 0.5 && g1 < 3.0 && g2 > 0.5 && g2 < 3.0, "g {g1} {g2}");
        let hl = replica_h_liq::<f64>(0.5, 350.0);
        let hv = replica_h_vap::<f64>(0.5, 350.0);
        assert!(hv > hl + 10_000.0, "hl {hl} hv {hv}");
        let s = replica_flash_split::<f64>(EO_CO2, 313.15, 7000.0);
        assert!((s - 0.982).abs() < 0.01, "s_co2 {s}");
    }
}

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

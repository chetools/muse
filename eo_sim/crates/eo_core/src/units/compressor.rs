//! Equation-oriented wrapper for the plant gas compressors
//! C-401..C-404, on top of the real-gas SRK model in
//! `eo_physics::compressor`.
//!
//! The four duties, in plant stream terms (see `crate::plant`
//! stream/unit metadata):
//!
//! - C-401 natural-gas compressor: s01 -> s02 (28 -> 42 bar base).
//! - C-402 oxygen compressor: s07 -> s08 (1.01 -> 39 bar base).
//! - C-403 fresh-syngas compressor: s15 -> s16, discharge at
//!   synthesis-loop pressure plus the loop-mixer margin
//!   (`P_loop + 3.5 bar` base; Gate 1 sweep `P_loop` 50-105 bar).
//! - C-404 recycle-gas compressor: s27 -> s28, suction at
//!   `P_loop - 2 bar`, discharge at `P_loop + 3 bar` (base), the
//!   surge-relevant duty: actual suction volume flow `Q_actual`
//!   and shaft work are reported for recycle-ratio / inert
//!   molecular-weight sweeps.
//!
//! This module is deliberately not wired into the plant residual
//! assembly yet (that integration is the sequential Gate 2 merge);
//! it provides the unit evaluation, default specifications and
//! residual rows the plant assembly will consume. Pressures here
//! are kPa to match the plant registry, temperatures K, flows
//! kmol/h.

use eo_physics::compressor::{
    compress, compressor_partials, CompressorResult, CompressorSpec,
};
use eo_physics::NC;

/// The four plant gas compressors.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum CompressorId {
    /// C-401 natural-gas compressor (s01 -> s02).
    C401,
    /// C-402 oxygen compressor (s07 -> s08).
    C402,
    /// C-403 fresh-syngas compressor (s15 -> s16).
    C403,
    /// C-404 recycle-gas compressor (s27 -> s28).
    C404,
}

impl CompressorId {
    /// Unit tag as used in the plant documentation.
    pub fn tag(self) -> &'static str {
        match self {
            CompressorId::C401 => "C-401",
            CompressorId::C402 => "C-402",
            CompressorId::C403 => "C-403",
            CompressorId::C404 => "C-404",
        }
    }

    /// Default isentropic efficiency, dimensionless. One common
    /// value for all four machines until vendor curves are
    /// promoted to model parameters.
    pub fn default_eta(self) -> f64 {
        0.75
    }

    /// Default discharge pressure in kPa as a function of the
    /// synthesis-loop pressure `p_loop_kpa` (only C-403/C-404
    /// depend on it), matching the sequential plant base case.
    pub fn default_p_out_kpa(self, p_loop_kpa: f64) -> f64 {
        match self {
            CompressorId::C401 => 4200.0,
            CompressorId::C402 => 3900.0,
            CompressorId::C403 => p_loop_kpa + 350.0,
            CompressorId::C404 => p_loop_kpa + 300.0,
        }
    }
}

/// Inlet state for a compressor evaluation, plant units.
#[derive(Clone, Copy, Debug)]
pub struct CompressorInlet {
    /// Mole fractions, plant species order.
    pub z: [f64; NC],
    /// Molar flow, kmol/h.
    pub flow_kmol_h: f64,
    /// Suction temperature, K.
    pub t_in_k: f64,
    /// Suction pressure, kPa.
    pub p_in_kpa: f64,
}

/// Compressor evaluation in plant units.
#[derive(Clone, Copy, Debug)]
pub struct CompressorUnitResult {
    /// Discharge temperature, K.
    pub t_out_k: f64,
    /// Discharge pressure, kPa (the specification).
    pub p_out_kpa: f64,
    /// Shaft power, kW.
    pub power_kw: f64,
    /// Shaft work per mole, J/mol.
    pub w_shaft_j_mol: f64,
    /// Actual volumetric flow at suction, m3/h.
    pub q_actual_m3_h: f64,
    /// Compressibility factor at suction.
    pub z_in: f64,
    /// Compressibility factor at discharge.
    pub z_out: f64,
    /// Mixture molar mass, kg/kmol.
    pub mw_kg_kmol: f64,
}

impl From<CompressorResult> for CompressorUnitResult {
    fn from(r: CompressorResult) -> Self {
        CompressorUnitResult {
            t_out_k: r.t_out_k,
            p_out_kpa: 0.0,
            power_kw: r.power_kw,
            w_shaft_j_mol: r.w_shaft_j_mol,
            q_actual_m3_h: r.q_actual_m3_h,
            z_in: r.z_in,
            z_out: r.z_out,
            mw_kg_kmol: r.mw_kg_kmol,
        }
    }
}

/// Evaluate one compressor at a specified discharge pressure
/// (kPa) and isentropic efficiency.
pub fn evaluate(
    inlet: &CompressorInlet,
    p_out_kpa: f64,
    eta_isentropic: f64,
) -> CompressorUnitResult {
    let spec = CompressorSpec {
        p_out_pa: p_out_kpa * 1000.0,
        eta_isentropic,
    };
    let r = compress(
        &inlet.z,
        inlet.flow_kmol_h,
        inlet.t_in_k,
        inlet.p_in_kpa * 1000.0,
        spec,
    );
    let mut out = CompressorUnitResult::from(r);
    out.p_out_kpa = p_out_kpa;
    out
}

/// Evaluate one compressor at its default specification for the
/// given synthesis-loop pressure (kPa).
pub fn evaluate_default(
    id: CompressorId,
    inlet: &CompressorInlet,
    p_loop_kpa: f64,
) -> CompressorUnitResult {
    evaluate(
        inlet,
        id.default_p_out_kpa(p_loop_kpa),
        id.default_eta(),
    )
}

/// Residual rows for the EO plant assembly: discharge-temperature
/// and discharge-pressure residuals (scaled: K and kPa) of a
/// candidate outlet state against the rigorous compressor model.
/// Composition and flow residuals are identity rows owned by the
/// plant assembly (component flows pass through unchanged).
pub fn residuals(
    inlet: &CompressorInlet,
    p_out_spec_kpa: f64,
    eta_isentropic: f64,
    t_out_candidate_k: f64,
    p_out_candidate_kpa: f64,
) -> [f64; 2] {
    let r = evaluate(inlet, p_out_spec_kpa, eta_isentropic);
    [
        t_out_candidate_k - r.t_out_k,
        p_out_candidate_kpa - p_out_spec_kpa,
    ]
}

/// Analytic Jacobian rows `d(T_out, w_shaft)/d(T_in, P_in, P_out)`
/// in plant units (K, kPa, J/mol), for the EO Newton assembly.
pub fn jacobian(
    inlet: &CompressorInlet,
    p_out_kpa: f64,
    eta_isentropic: f64,
) -> [[f64; 3]; 2] {
    let spec = CompressorSpec {
        p_out_pa: p_out_kpa * 1000.0,
        eta_isentropic,
    };
    let jac = compressor_partials(
        &inlet.z,
        inlet.t_in_k,
        inlet.p_in_kpa * 1000.0,
        spec,
    );
    // Pressure columns: Pa -> kPa.
    let cell = |i: usize, j: usize| match jac.get(i) {
        Some(row) => match row.get(j) {
            Some(v) => *v,
            None => 0.0,
        },
        None => 0.0,
    };
    [
        [cell(0, 0), cell(0, 1) * 1000.0, cell(0, 2) * 1000.0],
        [cell(1, 0), cell(1, 1) * 1000.0, cell(1, 2) * 1000.0],
    ]
}

#[cfg(test)]
mod tests {
    use super::*;

    fn syngas_inlet() -> CompressorInlet {
        CompressorInlet {
            z: [0.66, 0.22, 0.08, 0.02, 0.015, 0.0, 0.0, 0.005],
            flow_kmol_h: 4000.0,
            t_in_k: 313.15,
            p_in_kpa: 3300.0,
        }
    }

    #[test]
    fn compressor_c403_default_duty() {
        let inlet = syngas_inlet();
        let r = evaluate_default(CompressorId::C403, &inlet, 7150.0);
        assert_eq!(r.p_out_kpa, 7500.0);
        assert!(r.t_out_k > inlet.t_in_k && r.t_out_k < 520.0, "t2={}", r.t_out_k);
        assert!(r.power_kw > 0.0 && r.q_actual_m3_h > 0.0);
        let res = residuals(&inlet, 7500.0, 0.75, r.t_out_k, 7500.0);
        assert!(res[0].abs() < 1e-9 && res[1].abs() < 1e-9);
    }

    #[test]
    fn compressor_c404_recycle_small_boost() {
        let inlet = CompressorInlet {
            z: [0.72, 0.06, 0.03, 0.10, 0.04, 0.0, 0.001, 0.049],
            flow_kmol_h: 16000.0,
            t_in_k: 313.15,
            p_in_kpa: 6950.0,
        };
        let r = evaluate_default(CompressorId::C404, &inlet, 7150.0);
        assert_eq!(r.p_out_kpa, 7450.0);
        // Small pressure ratio: modest temperature rise, large
        // actual volume flow (surge-relevant).
        assert!(r.t_out_k > 313.15 && r.t_out_k < 360.0, "t2={}", r.t_out_k);
        assert!(r.q_actual_m3_h > 1000.0, "q={}", r.q_actual_m3_h);
        assert!(r.mw_kg_kmol > 8.0 && r.mw_kg_kmol < 16.0, "mw={}", r.mw_kg_kmol);
    }

    #[test]
    fn compressor_jacobian_signs() {
        let inlet = syngas_inlet();
        let jac = jacobian(&inlet, 7500.0, 0.75);
        // Hotter suction -> hotter discharge; higher discharge
        // pressure -> hotter discharge and more work; higher
        // suction pressure -> less work.
        let cell = |i: usize, j: usize| match jac.get(i) {
            Some(row) => match row.get(j) {
                Some(v) => *v,
                None => 0.0,
            },
            None => 0.0,
        };
        assert!(cell(0, 0) > 0.0 && cell(0, 2) > 0.0);
        assert!(cell(1, 1) < 0.0 && cell(1, 2) > 0.0);
    }
}

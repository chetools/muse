//! Sub-flowsheet modes for the progressive four-tier presentation
//! (P11): three small flowsheets built from the same shared
//! `eo_physics` routines and the same sequential solver as the
//! verified four-unit slice, so a learner meets the plant one unit
//! at a time before the full equation-oriented (EO) model.
//!
//! Step 1 is the once-through converter R-403 alone. Step 2 adds
//! the V-402 flash condenser and the recycle loop (the purge
//! splitter SP-401 is present at its base purge fraction, held
//! fixed, because nitrogen has no other outlet: with the purge
//! fully closed the loop has no steady state). Step 3 promotes
//! the SP-401 purge fraction to a lever and exposes the inert
//! trade-off. Step 4 is the existing full EO plant; the
//! continuity test in this module checks that Step 3 at the base
//! purge fraction reproduces the sequential base case on which
//! the EO slice is built, and that Step 3 tends to Step 2 as the
//! purge fraction tends to the Step 2 value.
//!
//! Units: molar flow kmol/h, temperature K, pressure kPa,
//! purge fraction dimensionless.

use crate::registry::{f_idx, z_idx, CRUDE, RECYCLE};
use crate::sequential::{base_inputs, solve_extents, solve_sequential, SeqInputs};
use eo_physics::{eta_kinetic, NC, NU1, NU2};

/// Converter outlet temperature (K) above which the equilibrium
/// ceiling message is shown: at and above this temperature the
/// equilibrium extents fall fast enough with temperature that
/// raising the temperature lowers the once-through methanol
/// yield, even though the kinetic approach factor still rises.
use crate::replica_thermo::{replica_flash_split as flash_split_fraction};

pub const CONVERTER_CEILING_T_K: f64 = 553.15;

/// Friendly ceiling message shown on the high-temperature branch.
pub const CEILING_MESSAGE: &str = "This is as far as temperature alone can take you: the converter is up against its equilibrium ceiling. Raising the temperature further makes less methanol, not more, because the equilibrium shifts back toward the reactants. The recycle loop in the next step is what lifts the yield.";

/// Inputs shared by the three sub-flowsheet steps.
#[derive(Clone, Debug)]
pub struct SubInputs {
    /// Fresh component molar flows (kmol/h), species order of
    /// `eo_physics::SPECIES`.
    pub fresh_n: [f64; NC],
    /// Fresh temperature (K).
    pub fresh_t: f64,
    /// Fresh pressure (kPa).
    pub fresh_p: f64,
    /// Converter outlet temperature (K).
    pub converter_t: f64,
    /// Flash temperature (K).
    pub flash_t: f64,
    /// Purge fraction phi (dimensionless).
    pub phi: f64,
}

impl SubInputs {
    /// Base-case sub-flowsheet inputs, identical to the sequential
    /// base inputs.
    pub fn base() -> SubInputs {
        let b = base_inputs();
        SubInputs {
            fresh_n: b.fresh_n,
            fresh_t: b.fresh_t,
            fresh_p: b.fresh_p,
            converter_t: b.converter_t,
            flash_t: b.flash_t,
            phi: b.phi,
        }
    }
    fn as_seq(&self) -> SeqInputs {
        SeqInputs {
            fresh_n: self.fresh_n,
            fresh_t: self.fresh_t,
            fresh_p: self.fresh_p,
            converter_t: self.converter_t,
            flash_t: self.flash_t,
            phi: self.phi,
        }
    }
}

fn at(a: &[f64; NC], i: usize) -> f64 {
    match a.get(i) {
        Some(v) => *v,
        None => 0.0,
    }
}

fn set_at(a: &mut [f64; NC], i: usize, value: f64) {
    if let Some(slot) = a.get_mut(i) {
        *slot = value;
    }
}

/// Step 1 result: once-through converter R-403.
#[derive(Clone, Debug)]
pub struct Step1Report {
    /// Converted component molar flows (kmol/h).
    pub converted_n: [f64; NC],
    /// Equilibrium extents xi_1, xi_2 (kmol/h) before the kinetic
    /// approach factor is applied.
    pub xi: [f64; 2],
    /// Kinetic approach factor eta (dimensionless).
    pub eta: f64,
    /// Methanol in the converted stream (kmol/h).
    pub meoh_kmol_h: f64,
    /// Carbon monoxide conversion (dimensionless, 0 to 1).
    pub co_conversion: f64,
    /// True when the converter temperature is on the
    /// high-temperature branch at or above
    /// [`CONVERTER_CEILING_T_K`].
    pub ceiling: bool,
    /// User-facing message: the ceiling message on the
    /// high-temperature branch, otherwise an empty string.
    pub message: String,
}

/// Step 1: once-through R-403. Fresh feed passes through the
/// converter once; the equilibrium extents come from
/// `eo_physics::equilibrium_residuals` (through
/// `sequential::solve_extents`) and the kinetic approach factor
/// `eo_physics::eta_kinetic` scales them, exactly as in the
/// verified sequential solver.
pub fn step1_once_through(inputs: &SubInputs) -> Result<Step1Report, String> {
    let xi_guess = [0.5 * at(&inputs.fresh_n, 1), 0.0];
    let xi = solve_extents(&inputs.fresh_n, inputs.converter_t, inputs.fresh_p, xi_guess)?;
    let eta = eta_kinetic::<f64>(inputs.converter_t);
    let mut converted_n = [0.0f64; NC];
    for i in 0..NC {
        let reaction = eta
            * (at(&NU1, i) * xi.first().copied().unwrap_or(0.0)
                + at(&NU2, i) * xi.get(1).copied().unwrap_or(0.0));
        set_at(&mut converted_n, i, at(&inputs.fresh_n, i) + reaction);
    }
    let co_in = at(&inputs.fresh_n, 1);
    let co_conversion = if co_in > 0.0 {
        (co_in - at(&converted_n, 1)) / co_in
    } else {
        0.0
    };
    let ceiling = inputs.converter_t >= CONVERTER_CEILING_T_K;
    Ok(Step1Report {
        converted_n,
        xi,
        eta,
        meoh_kmol_h: at(&converted_n, 7),
        co_conversion,
        ceiling,
        message: if ceiling {
            CEILING_MESSAGE.to_string()
        } else {
            String::new()
        },
    })
}

/// Loop result shared by Steps 2 and 3, read off the sequential
/// registry value vector.
#[derive(Clone, Debug)]
pub struct LoopReport {
    /// Purge fraction phi (dimensionless) used for this solve.
    pub phi: f64,
    /// Crude methanol product flow of methanol itself (kmol/h):
    /// total crude flow times its methanol mole fraction.
    pub meoh_product_kmol_h: f64,
    /// Total crude stream molar flow (kmol/h).
    pub crude_total_kmol_h: f64,
    /// Inert (methane plus nitrogen) mole fraction in the recycle
    /// stream (dimensionless).
    pub recycle_inert_fraction: f64,
    /// Tear iterations of the sequential solve.
    pub tear_iterations: usize,
    /// Largest tear residual (kmol/h).
    pub tear_max_residual: f64,
}

fn loop_report(inputs: &SubInputs) -> Result<LoopReport, String> {
    let report = solve_sequential(&inputs.as_seq())?;
    let crude_total = match report.values.get(f_idx(CRUDE)) {
        Some(v) => *v,
        None => 0.0,
    };
    let crude_z_meoh = match report.values.get(z_idx(CRUDE, 7)) {
        Some(v) => *v,
        None => 0.0,
    };
    let inert = match (
        report.values.get(z_idx(RECYCLE, 3)),
        report.values.get(z_idx(RECYCLE, 4)),
    ) {
        (Some(ch4), Some(n2)) => *ch4 + *n2,
        _ => 0.0,
    };
    Ok(LoopReport {
        phi: inputs.phi,
        meoh_product_kmol_h: crude_total * crude_z_meoh,
        crude_total_kmol_h: crude_total,
        recycle_inert_fraction: inert,
        tear_iterations: report.tear_iterations,
        tear_max_residual: report.tear_max_residual,
    })
}

/// Step 2: R-403 plus the V-402 flash condenser and the recycle
/// loop, at the base purge fraction held fixed. Methanol and
/// water condense into the crude stream through
/// `eo_physics::flash_split_fraction`; unconverted gas recycles,
/// which lifts the methanol product flow well above the
/// once-through Step 1 value at the same fresh feed.
pub fn step2_recycle(inputs: &SubInputs) -> Result<LoopReport, String> {
    loop_report(inputs)
}

/// One row of the Step 3 purge trade-off: a purge fraction and
/// the loop outcome at that fraction.
#[derive(Clone, Debug)]
pub struct PurgePoint {
    /// Purge fraction phi (dimensionless).
    pub phi: f64,
    /// Crude methanol product flow (kmol/h).
    pub meoh_product_kmol_h: f64,
    /// Inert mole fraction in the recycle (dimensionless).
    pub recycle_inert_fraction: f64,
}

/// Step 3 result: the loop at the requested purge fraction plus
/// the trade-off sweep around it.
#[derive(Clone, Debug)]
pub struct Step3Report {
    /// Loop outcome at the requested purge fraction.
    pub at_phi: LoopReport,
    /// Trade-off sweep, ordered by increasing purge fraction:
    /// a larger purge fraction lowers the recycle inert fraction
    /// and also lowers the methanol product flow.
    pub sweep: Vec<PurgePoint>,
}

/// Step 3: Step 2 plus SP-401 as a lever. The sweep uses purge
/// fractions 0.01, the base 0.036, and 0.10 (all dimensionless).
pub fn step3_purge(inputs: &SubInputs) -> Result<Step3Report, String> {
    let at_phi = loop_report(inputs)?;
    let mut sweep = Vec::new();
    for phi in [0.01f64, 0.036, 0.10] {
        let mut varied = inputs.clone();
        varied.phi = phi;
        let r = loop_report(&varied)?;
        sweep.push(PurgePoint {
            phi,
            meoh_product_kmol_h: r.meoh_product_kmol_h,
            recycle_inert_fraction: r.recycle_inert_fraction,
        });
    }
    Ok(Step3Report { at_phi, sweep })
}

/// Flash-only crude methanol (kmol/h) for the Step 1 converted
/// stream, used to compare Step 1 and Step 2 on the same basis:
/// the converted stream is flashed at the Step 1 flash state and
/// the liquid methanol is counted.
pub fn step1_crude_meoh_kmol_h(inputs: &SubInputs) -> Result<f64, String> {
    let step1 = step1_once_through(inputs)?;
    let vapour_p = inputs.fresh_p - 150.0;
    let s_meoh = flash_split_fraction::<f64>(7, inputs.flash_t, vapour_p);
    Ok((1.0 - s_meoh) * step1.meoh_kmol_h)
}

#[cfg(test)]
mod subflowsheet_tests {
    use super::*;

    #[test]
    fn step1_base_produces_methanol() {
        let r = match step1_once_through(&SubInputs::base()) {
            Ok(r) => r,
            Err(e) => panic!("step1 failed: {e}"),
        };
        assert!(r.meoh_kmol_h > 100.0, "meoh {}", r.meoh_kmol_h);
        assert!(r.co_conversion > 0.05 && r.co_conversion < 0.95);
        assert!(!r.ceiling);
        assert!(r.message.is_empty());
    }

    #[test]
    fn step1_high_temperature_branch_is_monotonic_and_flagged() {
        // On the high-temperature (reverse-pin) branch, raising
        // the temperature lowers the once-through methanol yield.
        let mut prev = f64::INFINITY;
        for t in [553.15f64, 573.15, 593.15, 613.15] {
            let mut inp = SubInputs::base();
            inp.converter_t = t;
            let r = match step1_once_through(&inp) {
                Ok(r) => r,
                Err(e) => panic!("step1 at {t} K failed: {e}"),
            };
            assert!(r.ceiling, "t={t} should be on ceiling branch");
            assert!(r.message.contains("equilibrium ceiling"));
            assert!(
                r.meoh_kmol_h < prev,
                "yield not monotonic at {t} K: {} !< {prev}",
                r.meoh_kmol_h
            );
            prev = r.meoh_kmol_h;
        }
    }

    #[test]
    fn step2_recycle_gives_real_yield_jump_over_step1() {
        let inp = SubInputs::base();
        let crude1 = match step1_crude_meoh_kmol_h(&inp) {
            Ok(v) => v,
            Err(e) => panic!("step1 crude failed: {e}"),
        };
        let r2 = match step2_recycle(&inp) {
            Ok(r) => r,
            Err(e) => panic!("step2 failed: {e}"),
        };
        assert!(
            r2.meoh_product_kmol_h > 1.5 * crude1,
            "step2 {} vs step1 crude {crude1}",
            r2.meoh_product_kmol_h
        );
        assert!(r2.tear_max_residual < 1e-8);
    }

    #[test]
    fn step3_purge_trade_off() {
        let r3 = match step3_purge(&SubInputs::base()) {
            Ok(r) => r,
            Err(e) => panic!("step3 failed: {e}"),
        };
        assert_eq!(r3.sweep.len(), 3);
        let first = match r3.sweep.first() {
            Some(p) => p,
            None => panic!("empty sweep"),
        };
        let last = match r3.sweep.last() {
            Some(p) => p,
            None => panic!("empty sweep"),
        };
        // More purge: fewer inerts in the recycle, less methanol.
        assert!(last.recycle_inert_fraction < first.recycle_inert_fraction);
        assert!(last.meoh_product_kmol_h < first.meoh_product_kmol_h);
    }

    #[test]
    fn step3_to_step4_continuity() {
        // Step 3 at the base purge fraction reproduces the
        // sequential base case (the state the Step 4 EO slice is
        // built on), and Step 3 at the Step 2 purge fraction
        // reproduces Step 2 exactly: no jump at the tier boundary.
        let inp = SubInputs::base();
        let r2 = match step2_recycle(&inp) {
            Ok(r) => r,
            Err(e) => panic!("step2 failed: {e}"),
        };
        let r3 = match step3_purge(&inp) {
            Ok(r) => r,
            Err(e) => panic!("step3 failed: {e}"),
        };
        let seq = match solve_sequential(&base_inputs()) {
            Ok(r) => r,
            Err(e) => panic!("sequential base failed: {e}"),
        };
        let seq_crude = match (seq.values.get(f_idx(CRUDE)), seq.values.get(z_idx(CRUDE, 7))) {
            (Some(f), Some(z)) => *f * *z,
            _ => panic!("crude indices missing"),
        };
        assert!((r3.at_phi.meoh_product_kmol_h - seq_crude).abs() < 1e-6);
        assert!((r3.at_phi.meoh_product_kmol_h - r2.meoh_product_kmol_h).abs() < 1e-9);
        // Near-continuity in phi: a 0.001 purge move changes the
        // product by less than 1 percent.
        let mut near = SubInputs::base();
        near.phi += 0.001;
        let rn = match step3_purge(&near) {
            Ok(r) => r,
            Err(e) => panic!("step3 near failed: {e}"),
        };
        let rel = (rn.at_phi.meoh_product_kmol_h - r3.at_phi.meoh_product_kmol_h).abs()
            / r3.at_phi.meoh_product_kmol_h;
        assert!(rel < 0.01, "phi continuity rel change {rel}");
    }

    #[test]
    fn wasm_dispatch_subflowsheet_modes() {
        let mut sim = crate::sim::Sim::slice();
        let r1 = sim.dispatch("{\"cmd\":\"subflowsheet\",\"step\":1,\"converter_t_k\":600.0}");
        assert!(r1.contains("\"ceiling\":true"), "{r1}");
        assert!(r1.contains("equilibrium ceiling"), "{r1}");
        let r2 = sim.dispatch("{\"cmd\":\"subflowsheet\",\"step\":2}");
        assert!(r2.contains("\"meoh_product_kmol_h\""), "{r2}");
        let r3 = sim.dispatch("{\"cmd\":\"subflowsheet\",\"step\":3,\"phi\":0.05}");
        assert!(r3.contains("\"sweep\""), "{r3}");
        let bad = sim.dispatch("{\"cmd\":\"subflowsheet\",\"step\":9}");
        assert!(bad.contains("\"ok\":false"), "{bad}");
    }
}

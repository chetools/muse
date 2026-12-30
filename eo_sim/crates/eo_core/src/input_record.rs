//! Rust-side per-unit input-basis record for the fail-closed
//! donor-chain input check (`scripts/chain_input_check.py`).
//!
//! Truthfulness rules (verifier round 2, 2026-12-30): every field
//! states the basis the solver actually uses, derived from the
//! solver constants where a constant exists -- never a literal copy
//! of the donor basis.  In particular T-402 records a *uniform*
//! stage-pressure profile at [`T402_P_KPA`] (the MESH block
//! evaluates VLE at that single pressure), the fitted NRTL
//! parameters actually in use
//! ([`eo_physics::NRTL_MEOH_H2O_T402_FITTED`], fitted to donor VLE
//! in P1 r3, not databank values), and the calibrated Murphree
//! efficiency [`T402_MURPHREE_EFF`] with its provenance.  Against
//! the donor record (145-to-170 kPa profile, empty/ideal
//! column-effective BIPs, harness-set tray efficiency) the check
//! therefore trips on pressure profile, BIP values/provenance and
//! efficiency provenance until actual donor parameters are
//! extracted and used unchanged here (replica principle; fitting
//! is not validation).
//!
//! Boundary feeds (C-401 NG, C-402 O2, R-401 split NG + steam)
//! record composition/flow/T/P derived from [`PlantInputs`] and
//! [`eo_physics::MW`] exactly as `solve_plant_sequential` computes
//! them, and are asserted.  Chained feeds record this side's
//! actual upstream stream state (record-only: each side's feed is
//! its own upstream output; the feed definition is asserted).

use crate::plant::{
    PlantInputs, R401_NG_SPLIT, R403_FIXTURE_FEED_KMOL_H, T401_BOTTOMS_FRACTION, T402_FEED_STAGE,
    T402_MURPHREE_EFF, T402_P_KPA, T402_STAGES,
};

/// Actual state of one plant stream, for chained-feed records.
#[derive(Clone, Copy, Debug)]
pub struct StreamState {
    /// Component molar flows, kmol/h, species order
    /// [H2, CO, CO2, CH4, N2, O2, H2O, CH3OH].
    pub flows: [f64; 8],
    /// Temperature, K.
    pub t_k: f64,
    /// Pressure, kPa.
    pub p_kpa: f64,
}

enum Val {
    S(&'static str),
    N(f64),
    I(i64),
    List(Vec<f64>),
    Null,
}

fn render(v: &Val) -> String {
    match v {
        Val::S(s) => format!("\"{s}\""),
        Val::N(x) => format!("{x:.10}"),
        Val::I(x) => format!("{x}"),
        Val::List(xs) => {
            let parts: Vec<String> = xs.iter().map(|x| format!("{x:.10}")).collect();
            format!("[{}]", parts.join(","))
        }
        Val::Null => "null".to_string(),
    }
}

fn kij_values() -> Vec<f64> {
    eo_physics::flash::KIJ
        .iter()
        .flat_map(|row| row.iter().copied())
        .collect()
}

fn srk_kij_values() -> Vec<f64> {
    eo_physics::compressor::SRK_KIJ
        .iter()
        .flat_map(|row| row.iter().copied())
        .collect()
}

const CHAINED_REASON: &str =
    "chained_upstream_outlet_each_side_own_output_definition_asserted_values_record_only";
const BOUNDARY_REASON: &str = "boundary_feed_values_asserted_not_chained";
const BIP_SOLVER_CONSTANTS: &str = "rust_solver_constants_eo_physics_not_donor_databank";

/// Build the per-unit input record JSON for one sweep point.
/// `stream` resolves a stream id ("s01".."s46") to its actual
/// solved state for chained-feed records; unresolved streams
/// record `null` chained values with the reason.
pub fn inputs_json(inp: &PlantInputs, stream: &dyn Fn(&str) -> Option<StreamState>) -> String {
    let p_loop = inp.p_syn_kpa;
    let t_flash = inp.t_flash_c + 273.15;
    let t_syn = inp.t_syn_c + 273.15;

    // Boundary feeds, derived exactly as solve_plant_sequential.
    let mw = |i: usize| eo_physics::MW.get(i).copied().unwrap_or(0.0);
    let mw_ng = 0.985 * mw(eo_physics::CH4) + 0.015 * mw(eo_physics::N2);
    let n_ng = inp.ng_kg_h / mw_ng;
    let mut ng = [0.0f64; 8];
    if let Some(v) = ng.get_mut(eo_physics::CH4) {
        *v = 0.985 * n_ng;
    }
    if let Some(v) = ng.get_mut(eo_physics::N2) {
        *v = 0.015 * n_ng;
    }
    let mut o2 = [0.0f64; 8];
    if let Some(v) = o2.get_mut(eo_physics::O2) {
        *v = inp.o2_kg_h / mw(eo_physics::O2);
    }
    let mut r401_feed = [0.0f64; 8];
    for (i, v) in ng.iter().enumerate() {
        if let Some(slot) = r401_feed.get_mut(i) {
            *slot = R401_NG_SPLIT * v;
        }
    }
    if let Some(v) = r401_feed.get_mut(eo_physics::H2O) {
        *v = inp.sc_ratio * ng.get(eo_physics::CH4).copied().unwrap_or(0.0);
    }
    // R-402 chained total: R-401 effluent (s06) + bypass NG + O2.
    let r402_chained = stream("s06").map(|s06| {
        let mut flows = s06.flows;
        for (i, v) in flows.iter_mut().enumerate() {
            *v += (1.0 - R401_NG_SPLIT) * ng.get(i).copied().unwrap_or(0.0)
                + o2.get(i).copied().unwrap_or(0.0);
        }
        StreamState {
            flows,
            t_k: f64::NAN,
            p_kpa: 3600.0,
        }
    });

    let kij = kij_values();
    let srk = srk_kij_values();

    // (unit, thermo_model, bip_state, bip_values, bip_provenance,
    //  feed_definition, chained stream id or boundary marker,
    //  extra asserted fields)
    type Unit<'a> = (
        &'a str,
        &'a str,
        &'a str,
        Vec<f64>,
        &'a str,
        &'a str,
        Option<Option<StreamState>>,
        Vec<(&'a str, Val)>,
    );
    let chained = |id: &str| Some(stream(id));
    let units: Vec<Unit> = vec![
        (
            "C-401",
            "SRK",
            "loaded",
            srk.clone(),
            BIP_SOLVER_CONSTANTS,
            "plant_ng_feed",
            None,
            vec![
                ("feed_flows", Val::List(ng.to_vec())),
                ("feed_t_k", Val::N(298.15)),
                ("feed_p_kpa", Val::N(2800.0)),
                ("p_out_kpa", Val::N(4200.0)),
                ("eta", Val::N(0.75)),
            ],
        ),
        (
            "C-402",
            "SRK",
            "loaded",
            srk.clone(),
            BIP_SOLVER_CONSTANTS,
            "plant_o2_feed",
            None,
            vec![
                ("feed_flows", Val::List(o2.to_vec())),
                ("feed_t_k", Val::N(298.15)),
                ("feed_p_kpa", Val::N(101.0)),
                ("p_out_kpa", Val::N(3900.0)),
                ("eta", Val::N(0.75)),
            ],
        ),
        (
            "R-401",
            "SRK_eq_calibrated",
            "loaded",
            kij.clone(),
            BIP_SOLVER_CONSTANTS,
            "38pct_ng_plus_steam",
            None,
            vec![
                ("feed_flows", Val::List(r401_feed.to_vec())),
                ("feed_t_k", Val::N(653.15)),
                ("feed_p_kpa", Val::N(3800.0)),
                ("thermal_spec", Val::S("t_out")),
                ("t_out_spec_k", Val::N(1123.15)),
                ("ng_split_frac", Val::N(R401_NG_SPLIT)),
            ],
        ),
        (
            "R-402",
            "SRK_eq_calibrated",
            "loaded",
            kij.clone(),
            BIP_SOLVER_CONSTANTS,
            "r401_out_plus_bypass_plus_o2",
            Some(r402_chained),
            vec![
                ("p_kpa", Val::N(3600.0)),
                ("thermal_spec", Val::S("adiabatic")),
                ("feed_parts_t_k", Val::List(vec![1123.15, 653.15, 423.15])),
            ],
        ),
        (
            "E-401",
            "SRK",
            "loaded",
            kij.clone(),
            BIP_SOLVER_CONSTANTS,
            "chained_upstream_outlet",
            chained("s02"),
            vec![("t_out_spec_k", Val::N(653.15)), ("p_kpa", Val::N(4200.0))],
        ),
        (
            "E-402",
            "SRK",
            "loaded",
            kij.clone(),
            BIP_SOLVER_CONSTANTS,
            "chained_upstream_outlet",
            chained("s09"),
            vec![("t_out_spec_k", Val::N(573.15)), ("p_kpa", Val::N(3600.0))],
        ),
        (
            "E-403",
            "SRK",
            "loaded",
            kij.clone(),
            BIP_SOLVER_CONSTANTS,
            "chained_upstream_outlet",
            chained("s10"),
            vec![("t_out_spec_k", Val::N(313.15)), ("p_kpa", Val::N(3500.0))],
        ),
        (
            "V-401",
            "SRK",
            "loaded",
            kij.clone(),
            BIP_SOLVER_CONSTANTS,
            "chained_upstream_outlet",
            chained("s11"),
            vec![("t_k", Val::N(313.15)), ("p_kpa", Val::N(3350.0))],
        ),
        (
            "C-403",
            "SRK",
            "loaded",
            srk.clone(),
            BIP_SOLVER_CONSTANTS,
            "chained_upstream_outlet",
            chained("s15"),
            vec![
                ("feed_t_k", Val::N(313.15)),
                ("p_in_kpa", Val::N(3300.0)),
                ("p_out_kpa", Val::N(p_loop + 350.0)),
                ("eta", Val::N(0.75)),
            ],
        ),
        (
            "E-404",
            "SRK",
            "loaded",
            kij.clone(),
            BIP_SOLVER_CONSTANTS,
            "chained_upstream_outlet",
            chained("s16"),
            vec![
                ("t_out_spec_k", Val::N(318.15)),
                ("p_kpa", Val::N(p_loop + 350.0)),
            ],
        ),
        (
            "R-403",
            "LHHW_PFR",
            "loaded",
            kij.clone(),
            BIP_SOLVER_CONSTANTS,
            "chained_upstream_outlet",
            chained("s19"),
            vec![
                ("feed_t_k", Val::N(493.15)),
                ("p_kpa", Val::N(p_loop)),
                ("t_spec_k", Val::N(t_syn)),
                ("fixture_total_kmol_h", Val::N(R403_FIXTURE_FEED_KMOL_H)),
                ("model_form", Val::S("jacket_pfr_coolant_t_spec")),
            ],
        ),
        (
            "V-402",
            "SRK",
            "loaded",
            kij.clone(),
            BIP_SOLVER_CONSTANTS,
            "chained_upstream_outlet",
            chained("s22"),
            vec![("t_k", Val::N(t_flash)), ("p_kpa", Val::N(p_loop - 150.0))],
        ),
        (
            "SP-401",
            "none",
            "empty",
            Vec::new(),
            "no_thermo_splitter",
            "chained_upstream_outlet",
            chained("s23"),
            vec![("purge_frac", Val::N(inp.purge_frac))],
        ),
        (
            "C-404",
            "SRK",
            "loaded",
            srk,
            BIP_SOLVER_CONSTANTS,
            "chained_upstream_outlet",
            chained("s27"),
            vec![
                ("feed_t_k", Val::N(t_flash)),
                ("p_in_kpa", Val::N(p_loop - 200.0)),
                ("p_out_kpa", Val::N(p_loop + 300.0)),
                ("eta", Val::N(0.75)),
            ],
        ),
        (
            "E-405",
            "SRK",
            "loaded",
            kij.clone(),
            BIP_SOLVER_CONSTANTS,
            "chained_upstream_outlet",
            chained("s20"),
            vec![
                ("t_in_spec_k", Val::N(t_syn)),
                ("t_out_spec_k", Val::N(393.15)),
                ("p_kpa", Val::N(p_loop)),
            ],
        ),
        (
            "E-406",
            "SRK",
            "loaded",
            kij,
            BIP_SOLVER_CONSTANTS,
            "chained_upstream_outlet",
            chained("s21"),
            vec![
                ("t_in_spec_k", Val::N(393.15)),
                ("t_out_spec_k", Val::N(t_flash)),
                ("p_kpa", Val::N(p_loop - 50.0)),
            ],
        ),
        (
            "T-401",
            "Henry_NRTL",
            "loaded",
            eo_physics::NRTL_MEOH_H2O.bip_values().to_vec(),
            "verified_kernel_parameters_not_donor_databank",
            "letdown_crude_190kpa",
            chained("s25"),
            vec![
                ("feed_p_kpa", Val::N(190.0)),
                ("pressure_profile_kpa", Val::List(vec![185.0; 12])),
                ("stages", Val::I(12)),
                ("feed_stage", Val::I(5)),
                ("reflux_ratio", Val::N(1.25)),
                ("bottoms_frac", Val::N(T401_BOTTOMS_FRACTION)),
            ],
        ),
        (
            // Uniform solver pressure, fitted BIPs, calibrated
            // efficiency: the actual Rust basis, derived from the
            // solver constants.  This trips against the donor
            // profile/empty BIPs/harness-set efficiency by design.
            "T-402",
            "NRTL",
            "loaded",
            eo_physics::NRTL_MEOH_H2O_T402_FITTED.bip_values().to_vec(),
            "fitted_to_donor_vle_alpha_p1_r3_not_databank",
            "t401_bottoms_meoh_plus_wash_water_0.06",
            chained("s35"),
            vec![
                ("feed_vf", Val::N(0.0)),
                (
                    "pressure_profile_kpa",
                    Val::List(vec![T402_P_KPA; T402_STAGES]),
                ),
                ("stages", Val::I(T402_STAGES as i64)),
                // Solver constant is 0-based; record is 1-based
                // stage numbering as in the donor pars.
                ("feed_stage", Val::I(T402_FEED_STAGE as i64 + 1)),
                ("efficiency", Val::N(T402_MURPHREE_EFF)),
                (
                    "efficiency_provenance",
                    Val::S("calibrated_murphree_vs_verified_column_purity"),
                ),
                ("reflux_ratio", Val::N(inp.reflux_ratio)),
                ("distillate_recovery", Val::N(0.9985)),
            ],
        ),
        (
            "E-410",
            "column_condenser_corr",
            "empty",
            Vec::new(),
            "no_bip_condenser_correlation",
            "reflux_plus_distillate_vapour",
            chained("s36"),
            vec![("p_kpa", Val::N(150.0))],
        ),
        (
            "E-404bin",
            "liquid_cp_corr",
            "empty",
            Vec::new(),
            "no_bip_liquid_cp_correlation",
            "distillate_liquid",
            chained("s37"),
            vec![("t_out_spec_k", Val::N(313.15)), ("p_kpa", Val::N(130.0))],
        ),
    ];

    let mut out = String::from("{");
    for (ui, (unit, model, bip_state, bip_values, bip_prov, feed_def, chained_state, extra)) in
        units.into_iter().enumerate()
    {
        if ui > 0 {
            out.push(',');
        }
        let mut fields: Vec<(&str, Val)> = vec![
            ("thermo_model", Val::S(model)),
            ("bip_state", Val::S(bip_state)),
            ("bip_values", Val::List(bip_values)),
            ("bip_provenance", Val::S(bip_prov)),
            ("feed_definition", Val::S(feed_def)),
        ];
        match chained_state {
            None => {
                fields.push(("chained_feed_flows", Val::Null));
                fields.push(("chained_feed_t_k", Val::Null));
                fields.push(("chained_feed_p_kpa", Val::Null));
                fields.push(("chained_reason", Val::S(BOUNDARY_REASON)));
            }
            Some(Some(state)) => {
                fields.push(("chained_feed_flows", Val::List(state.flows.to_vec())));
                fields.push((
                    "chained_feed_t_k",
                    if state.t_k.is_finite() {
                        Val::N(state.t_k)
                    } else {
                        Val::Null
                    },
                ));
                fields.push(("chained_feed_p_kpa", Val::N(state.p_kpa)));
                fields.push(("chained_reason", Val::S(CHAINED_REASON)));
            }
            Some(None) => {
                fields.push(("chained_feed_flows", Val::Null));
                fields.push(("chained_feed_t_k", Val::Null));
                fields.push(("chained_feed_p_kpa", Val::Null));
                fields.push((
                    "chained_reason",
                    Val::S("chained_stream_state_unresolved_record_only"),
                ));
            }
        }
        fields.extend(extra);
        let rendered: Vec<String> = fields
            .iter()
            .map(|(k, v)| format!("\"{k}\":{}", render(v)))
            .collect();
        out.push_str(&format!("\"{unit}\":{{{}}}", rendered.join(",")));
    }
    out.push('}');
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    fn record() -> String {
        inputs_json(&PlantInputs::base(), &|_| {
            Some(StreamState {
                flows: [1.0; 8],
                t_k: 300.0,
                p_kpa: 100.0,
            })
        })
    }

    #[test]
    fn t402_record_states_actual_solver_basis() {
        let json = record();
        // Uniform profile at the solver constant, 60 stages: the
        // donor 145-to-170 kPa profile must not appear.
        let uniform = vec![format!("{T402_P_KPA:.10}"); T402_STAGES].join(",");
        assert!(json.contains(&format!("\"pressure_profile_kpa\":[{uniform}]")));
        assert!(!json.contains("145.0000000000"));
        assert!(!json.contains("170.0000000000"));
        // Fitted BIP values and provenance, calibrated efficiency.
        for v in eo_physics::NRTL_MEOH_H2O_T402_FITTED.bip_values() {
            assert!(json.contains(&format!("{v:.10}")), "missing BIP {v}");
        }
        assert!(json.contains("fitted_to_donor_vle_alpha_p1_r3_not_databank"));
        assert!(json.contains(&format!("\"efficiency\":{T402_MURPHREE_EFF:.10}")));
        assert!(json.contains("calibrated_murphree_vs_verified_column_purity"));
        assert!(json.contains(&format!("\"stages\":{T402_STAGES}")));
        assert!(json.contains(&format!("\"feed_stage\":{}", T402_FEED_STAGE + 1)));
    }

    #[test]
    fn boundary_feeds_derived_from_plant_inputs() {
        let json = record();
        let inp = PlantInputs::base();
        let mw = |i: usize| eo_physics::MW.get(i).copied().unwrap_or(0.0);
        let mw_ng = 0.985 * mw(eo_physics::CH4) + 0.015 * mw(eo_physics::N2);
        let ch4 = 0.985 * inp.ng_kg_h / mw_ng;
        assert!(json.contains(&format!("{ch4:.10}")));
        let o2 = inp.o2_kg_h / mw(eo_physics::O2);
        assert!(json.contains(&format!("{o2:.10}")));
        assert!(json.contains(BOUNDARY_REASON));
        assert!(json.contains(CHAINED_REASON));
    }
}

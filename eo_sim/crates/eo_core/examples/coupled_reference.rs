//! Export the Rust coupled-plant sequential reference (Gate 2 /
//! extended-chain harness input) as JSON for the five sweep points.
//! Usage: cargo run --release --example coupled_reference -- <out.json>
//! Species order matches the harness SPECIES list:
//! [H2, CO, CO2, CH4, N2, O2, H2O, CH3OH] (eo_physics indices).
use eo_core::plant::{build_variables, solve_plant_sequential, PlantInputs};

fn val(vars: &[eo_core::registry::Variable], values: &[f64], id: &str) -> f64 {
    for (i, v) in vars.iter().enumerate() {
        if v.id == id {
            return values.get(i).copied().unwrap_or(0.0);
        }
    }
    panic!("variable {id} not found");
}


/// Per-unit input record actually used by the Rust sequential
/// plant, for the fail-closed input-basis check
/// (scripts/chain_input_check.py).  Field sets mirror
/// the harness input record.  BIP values
/// are the actual Rust parameter values in use, including fitted
/// sets, so provenance mismatches trip instead of hiding.
fn inputs_json(inp: &PlantInputs) -> String {
    let p_loop = inp.p_syn_kpa;
    let t_flash = inp.t_flash_c + 273.15;
    let t_syn = inp.t_syn_c + 273.15;
    let kij: Vec<String> = eo_physics::flash::KIJ
        .iter()
        .flat_map(|row| row.iter().map(|v| format!("{v:.10}")))
        .collect();
    let kij = kij.join(",");
    let srk_kij: Vec<String> = eo_physics::compressor::SRK_KIJ
        .iter()
        .flat_map(|row| row.iter().map(|v| format!("{v:.10}")))
        .collect();
    let srk_kij = srk_kij.join(",");
    let profile: Vec<String> = (0..60)
        .map(|j| format!("{:.10}", 145.0 + 25.0 * j as f64 / 59.0))
        .collect();
    let profile = profile.join(",");
    let t401_profile = ["185.0"; 12].join(",");
    format!(
        concat!(
            "{{\"C-401\":{{\"thermo_model\":\"SRK\",\"bip_state\":\"loaded\",\"bip_values\":[{srk}],\"feed_definition\":\"plant_ng_feed\",\"chained_feed_flows\":null,\"chained_feed_t_k\":null,\"chained_feed_p_kpa\":null,\"feed_t_k\":298.15,\"p_in_kpa\":2800.0,\"p_out_kpa\":4200.0,\"eta\":0.75}},",
            "\"C-402\":{{\"thermo_model\":\"SRK\",\"bip_state\":\"loaded\",\"bip_values\":[{srk}],\"feed_definition\":\"plant_o2_feed\",\"chained_feed_flows\":null,\"chained_feed_t_k\":null,\"chained_feed_p_kpa\":null,\"feed_t_k\":298.15,\"p_in_kpa\":101.0,\"p_out_kpa\":3900.0,\"eta\":0.75}},",
            "\"R-401\":{{\"thermo_model\":\"SRK_eq_calibrated\",\"bip_state\":\"loaded\",\"bip_values\":[{kij}],\"feed_definition\":\"38pct_ng_plus_steam\",\"chained_feed_flows\":null,\"chained_feed_t_k\":null,\"chained_feed_p_kpa\":null,\"feed_t_k\":653.15,\"p_kpa\":3800.0,\"thermal_spec\":\"t_out\",\"t_out_spec_k\":1123.15,\"ng_split_frac\":0.38}},",
            "\"R-402\":{{\"thermo_model\":\"SRK_eq_calibrated\",\"bip_state\":\"loaded\",\"bip_values\":[{kij}],\"feed_definition\":\"r401_out_plus_bypass_plus_o2\",\"chained_feed_flows\":null,\"chained_feed_t_k\":null,\"chained_feed_p_kpa\":null,\"p_kpa\":3600.0,\"thermal_spec\":\"adiabatic\",\"feed_parts_t_k\":[1123.15,653.15,423.15]}},",
            "\"E-401\":{{\"thermo_model\":\"SRK\",\"bip_state\":\"loaded\",\"bip_values\":[{kij}],\"feed_definition\":\"chained_upstream_outlet\",\"chained_feed_flows\":null,\"chained_feed_t_k\":null,\"chained_feed_p_kpa\":null,\"t_out_spec_k\":653.15,\"p_kpa\":4200.0}},",
            "\"E-402\":{{\"thermo_model\":\"SRK\",\"bip_state\":\"loaded\",\"bip_values\":[{kij}],\"feed_definition\":\"chained_upstream_outlet\",\"chained_feed_flows\":null,\"chained_feed_t_k\":null,\"chained_feed_p_kpa\":null,\"t_out_spec_k\":573.15,\"p_kpa\":3600.0}},",
            "\"E-403\":{{\"thermo_model\":\"SRK\",\"bip_state\":\"loaded\",\"bip_values\":[{kij}],\"feed_definition\":\"chained_upstream_outlet\",\"chained_feed_flows\":null,\"chained_feed_t_k\":null,\"chained_feed_p_kpa\":null,\"t_out_spec_k\":313.15,\"p_kpa\":3500.0}},",
            "\"V-401\":{{\"thermo_model\":\"SRK\",\"bip_state\":\"loaded\",\"bip_values\":[{kij}],\"feed_definition\":\"chained_upstream_outlet\",\"chained_feed_flows\":null,\"chained_feed_t_k\":null,\"chained_feed_p_kpa\":null,\"t_k\":313.15,\"p_kpa\":3350.0}},",
            "\"C-403\":{{\"thermo_model\":\"SRK\",\"bip_state\":\"loaded\",\"bip_values\":[{srk}],\"feed_definition\":\"chained_upstream_outlet\",\"chained_feed_flows\":null,\"chained_feed_t_k\":null,\"chained_feed_p_kpa\":null,\"feed_t_k\":313.15,\"p_in_kpa\":3300.0,\"p_out_kpa\":{p403},\"eta\":0.75}},",
            "\"E-404\":{{\"thermo_model\":\"SRK\",\"bip_state\":\"loaded\",\"bip_values\":[{kij}],\"feed_definition\":\"chained_upstream_outlet\",\"chained_feed_flows\":null,\"chained_feed_t_k\":null,\"chained_feed_p_kpa\":null,\"t_out_spec_k\":318.15,\"p_kpa\":{p403}}},",
            "\"R-403\":{{\"thermo_model\":\"LHHW_PFR\",\"bip_state\":\"loaded\",\"bip_values\":[{kij}],\"feed_definition\":\"chained_upstream_outlet\",\"chained_feed_flows\":null,\"chained_feed_t_k\":null,\"chained_feed_p_kpa\":null,\"feed_t_k\":493.15,\"p_kpa\":{ploop},\"t_spec_k\":{tsyn},\"fixture_total_kmol_h\":133.809749,\"note_model_form\":\"jacket_pfr_coolant_t_spec\"}},",
            "\"V-402\":{{\"thermo_model\":\"SRK\",\"bip_state\":\"loaded\",\"bip_values\":[{kij}],\"feed_definition\":\"chained_upstream_outlet\",\"chained_feed_flows\":null,\"chained_feed_t_k\":null,\"chained_feed_p_kpa\":null,\"t_k\":{tflash},\"p_kpa\":{psep}}},",
            "\"SP-401\":{{\"thermo_model\":\"none\",\"bip_state\":\"empty\",\"bip_values\":[],\"feed_definition\":\"chained_upstream_outlet\",\"chained_feed_flows\":null,\"chained_feed_t_k\":null,\"chained_feed_p_kpa\":null,\"purge_frac\":{purge}}},",
            "\"C-404\":{{\"thermo_model\":\"SRK\",\"bip_state\":\"loaded\",\"bip_values\":[{srk}],\"feed_definition\":\"chained_upstream_outlet\",\"chained_feed_flows\":null,\"chained_feed_t_k\":null,\"chained_feed_p_kpa\":null,\"feed_t_k\":{tflash},\"p_in_kpa\":{pin404},\"p_out_kpa\":{pout404},\"eta\":0.75}},",
            "\"E-405\":{{\"thermo_model\":\"SRK\",\"bip_state\":\"loaded\",\"bip_values\":[{kij}],\"feed_definition\":\"chained_upstream_outlet\",\"chained_feed_flows\":null,\"chained_feed_t_k\":null,\"chained_feed_p_kpa\":null,\"t_in_spec_k\":{tsyn},\"t_out_spec_k\":393.15,\"p_kpa\":{ploop}}},",
            "\"E-406\":{{\"thermo_model\":\"SRK\",\"bip_state\":\"loaded\",\"bip_values\":[{kij}],\"feed_definition\":\"chained_upstream_outlet\",\"chained_feed_flows\":null,\"chained_feed_t_k\":null,\"chained_feed_p_kpa\":null,\"t_in_spec_k\":393.15,\"t_out_spec_k\":{tflash},\"p_kpa\":{pe406}}},",
            "\"T-401\":{{\"thermo_model\":\"Henry_NRTL\",\"bip_state\":\"loaded\",\"bip_values\":[-0.35,115.0,0.0,0.92,125.0,0.0,0.0,0.0,0.2994],\"feed_definition\":\"letdown_crude_190kpa\",\"chained_feed_flows\":null,\"chained_feed_t_k\":null,\"chained_feed_p_kpa\":null,\"feed_p_kpa\":190.0,\"pressure_profile_kpa\":[{t401p}],\"stages\":12,\"feed_stage\":5,\"reflux_ratio\":1.25,\"bottoms_frac\":0.9047}},",
            "\"T-402\":{{\"thermo_model\":\"NRTL\",\"bip_state\":\"loaded\",\"bip_values\":[-1.37625,419.22161,0.0,0.14373,325.59906,0.0,0.0,0.0,0.29189],\"feed_definition\":\"t401_bottoms_meoh_plus_wash_water_0.06\",\"chained_feed_flows\":null,\"chained_feed_t_k\":null,\"chained_feed_p_kpa\":null,\"feed_vf\":0.0,\"pressure_profile_kpa\":[{profile}],\"stages\":60,\"feed_stage\":40,\"efficiency\":0.79308685,\"reflux_ratio\":1.55,\"distillate_recovery\":0.9985,\"note_bip_provenance\":\"fitted_to_donor_vle_alpha_p1_r3_not_databank\",\"note_stage_pressure\":\"mesh_uniform_157.5kpa_bubble_streams_145_170\"}},",
            "\"E-410\":{{\"thermo_model\":\"column_condenser_corr\",\"bip_state\":\"empty\",\"bip_values\":[],\"feed_definition\":\"reflux_plus_distillate_vapour\",\"chained_feed_flows\":null,\"chained_feed_t_k\":null,\"chained_feed_p_kpa\":null,\"p_kpa\":150.0}},",
            "\"E-404bin\":{{\"thermo_model\":\"liquid_cp_corr\",\"bip_state\":\"empty\",\"bip_values\":[],\"feed_definition\":\"distillate_liquid\",\"chained_feed_flows\":null,\"chained_feed_t_k\":null,\"chained_feed_p_kpa\":null,\"t_out_spec_k\":313.15,\"p_kpa\":130.0}}",
            "}}"
        ),
        srk = srk_kij,
        kij = kij,
        profile = profile,
        t401p = t401_profile,
        ploop = p_loop,
        p403 = p_loop + 350.0,
        psep = p_loop - 150.0,
        pin404 = p_loop - 200.0,
        pout404 = p_loop + 300.0,
        pe406 = p_loop - 50.0,
        tflash = t_flash,
        tsyn = t_syn,
        purge = inp.purge_frac,
    )
}

fn main() {
    let out_path = std::env::args().nth(1).expect("output path argument");
    let species = ["H2", "CO", "CO2", "CH4", "N2", "O2", "H2O", "CH3OH"];
    let points: [(&str, PlantInputs); 5] = [
        ("nominal", PlantInputs::base()),
        ("t_r403", PlantInputs { t_syn_c: 265.0, ..PlantInputs::base() }),
        ("purge", PlantInputs { purge_frac: 0.072, ..PlantInputs::base() }),
        ("p_loop", PlantInputs { p_syn_kpa: 7650.0, ..PlantInputs::base() }),
        ("t_flash", PlantInputs { t_flash_c: 50.0, ..PlantInputs::base() }),
    ];
    let mut json = String::from("{\n");
    for (pi, (name, inp)) in points.iter().enumerate() {
        let report = solve_plant_sequential(inp)
            .unwrap_or_else(|e| panic!("sequential plant {name} failed: {e}"));
        let vars = build_variables(&report.values);
        let values = &report.values;
        json.push_str(&format!("\"{name}\": {{\n"));
        json.push_str(&format!(
            "\"vapor_frac_v401\": {:.12}, \"vapor_frac_v402\": {:.12}, \
             \"mass_closure_kmol_h\": {:.6e}, \"tear_iterations\": {},\n",
            report.vapor_frac_v401, report.vapor_frac_v402,
            report.mass_closure_kmol_h, report.tear_iterations
        ));
        json.push_str("\"streams\": {");
        for s in 1..=46usize {
            let id = format!("s{s:02}");
            let f = val(&vars, values, &format!("{id}.F"));
            let flows: Vec<String> = species
                .iter()
                .map(|sp| format!("{:.10}", f * val(&vars, values, &format!("{id}.z.{sp}"))))
                .collect();
            json.push_str(&format!(
                "\"{id}\": [{}]{}",
                flows.join(", "),
                if s < 46 { ", " } else { "" }
            ));
        }
        json.push_str("},\n\"streams_T\": {");
        for s in 1..=46usize {
            let id = format!("s{s:02}");
            json.push_str(&format!(
                "\"{id}\": {:.10}{}",
                val(&vars, values, &format!("{id}.T")),
                if s < 46 { ", " } else { "" }
            ));
        }
        json.push_str("},\n\"streams_P_kPa\": {");
        for s in 1..=46usize {
            let id = format!("s{s:02}");
            json.push_str(&format!(
                "\"{id}\": {:.10}{}",
                val(&vars, values, &format!("{id}.P")),
                if s < 46 { ", " } else { "" }
            ));
        }
        json.push_str("},\n\"compressors\": [");
        for (i, c) in report.compressors.iter().enumerate() {
            json.push_str(&format!(
                "{{\"t_out_k\": {:.10}, \"power_kw\": {:.10}}}{}",
                c.t_out_k,
                c.power_kw,
                if i < 3 { ", " } else { "" }
            ));
        }
        // Harness order E-401..E-406 (chain harness compare):
        // plant hx_duties[0..4] are E-401/E-402/E-412(=chain
        // E-403)/E-405(=chain E-404); chain E-405/E-406 are the
        // specified-T-out converted-stream coolers, computed
        // here on the s20 flows (not plant E-403B/E-407).
        let s20_f = val(&vars, values, "s20.F");
        let mut s20 = [0.0f64; 8];
        for (i, sp) in species.iter().enumerate() {
            s20[i] = s20_f * val(&vars, values, &format!("s20.z.{sp}"));
        }
        let e405 = eo_physics::hx::hx_specified_t_out(
            &s20, inp.t_syn_c + 273.15, 393.15, inp.p_syn_kpa);
        let e406 = eo_physics::hx::hx_specified_t_out(
            &s20, 393.15, inp.t_flash_c + 273.15, inp.p_syn_kpa - 50.0);
        let hx_q = [
            report.hx_duties[0].q_kw, report.hx_duties[1].q_kw,
            report.hx_duties[2].q_kw, report.hx_duties[3].q_kw,
            e405.q_kw, e406.q_kw,
            report.aux.e410_q_cond_kw,
            report.hx_duties[7].q_kw,
        ];
        json.push_str("],\n\"hx_duties\": [");
        for (i, q) in hx_q.iter().enumerate() {
            json.push_str(&format!(
                "{{\"q_kw\": {:.10}}}{}",
                q,
                if i + 1 < hx_q.len() { ", " } else { "" }
            ));
        }
        json.push_str(&format!(
            "],\n\"t401\": {{\"q_cond_kw\": {:.10}, \"q_reb_kw\": {:.10}}},\n",
            report.t401.q_cond_kw, report.t401.q_reb_kw
        ));
        json.push_str(&format!(
            "\"t402\": {{\"q_cond_kw\": {:.10}, \"q_reb_kw\": {:.10}}},\n",
            report.aux.e410_q_cond_kw, report.aux.e411_q_reb_kw
        ));
        json.push_str(&format!("\"inputs\": {}\n", inputs_json(inp)));
        json.push_str(if pi + 1 < points.len() { "},\n" } else { "}\n" });
        eprintln!(
            "{name}: s37.T={:.4} s42.T={:.4} s39.MeOH={:.4} closure={:.3e}",
            val(&vars, values, "s37.T"),
            val(&vars, values, "s42.T"),
            val(&vars, values, "s39.F") * val(&vars, values, "s39.z.CH3OH"),
            report.mass_closure_kmol_h
        );
    }
    json.push_str("}\n");
    std::fs::write(&out_path, json).expect("write output json");
    eprintln!("wrote {out_path}");
}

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
        json.push_str(&format!(
            "\"inputs\": {}\n",
            eo_core::input_record::inputs_json(inp, &|id| {
                let f = val(&vars, values, &format!("{id}.F"));
                let mut flows = [0.0f64; 8];
                for (i, sp) in species.iter().enumerate() {
                    if let Some(slot) = flows.get_mut(i) {
                        *slot = f * val(&vars, values, &format!("{id}.z.{sp}"));
                    }
                }
                Some(eo_core::input_record::StreamState {
                    flows,
                    t_k: val(&vars, values, &format!("{id}.T")),
                    p_kpa: val(&vars, values, &format!("{id}.P")),
                })
            })
        ));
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

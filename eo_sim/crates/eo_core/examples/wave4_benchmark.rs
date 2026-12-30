//! Wave 4 verification / benchmark emitter.
//!
//! Prints one JSON object (stdout) with: the 528.15 K equilibrium
//! lnK convention audit values, a nominal + perturbed full-plant
//! sweep with element closure and intermediate unit states, and
//! open-literature solver outputs at the committed reference
//! fixture operating points (converter equilibrium grid and
//! refining-column reflux grid). Fixture values themselves are
//! merged host-side; this emitter contains no reference data.

use eo_core::column::{solve_column, ColumnArena, ColumnConfig};
use eo_core::plant::{
    bubble_t_k, build_equations, f_idx, p_idx, residuals, solve_plant_sequential, stage_l_idx,
    stage_t_idx, stage_v_idx, stage_x_idx, t_idx, z_idx, PlantInputs, T402_P_KPA, T402_STAGES,
    T_ATR, W_WASH, XI_1, XI_2, XI_SMR, XI_WGS,
};
use eo_core::replica_thermo::{
    replica_equilibrium, replica_equilibrium_residuals, replica_h_liq, replica_h_vap,
    replica_k_meoh_h2o,
};

// eo species order: H2, CO, CO2, CH4, N2, O2, H2O, CH3OH
const ELEMENTS: [[f64; 8]; 4] = [
    [0.0, 1.0, 1.0, 1.0, 0.0, 0.0, 0.0, 1.0], // C
    [2.0, 0.0, 0.0, 4.0, 0.0, 0.0, 2.0, 4.0], // H
    [0.0, 1.0, 2.0, 0.0, 0.0, 2.0, 1.0, 1.0], // O
    [0.0, 0.0, 0.0, 0.0, 2.0, 0.0, 0.0, 0.0], // N
];

fn at(v: &[f64], i: usize) -> f64 {
    v.get(i).copied().unwrap_or(0.0)
}

fn comp(v: &[f64], s: usize, i: usize) -> f64 {
    at(v, f_idx(s)) * at(v, z_idx(s, i))
}

fn num(x: f64) -> String {
    if x.is_finite() {
        format!("{x:.10e}")
    } else {
        "null".to_string()
    }
}

fn stream_json(v: &[f64], s: usize) -> String {
    let comps: Vec<String> = (0..8).map(|i| num(comp(v, s, i))).collect();
    format!(
        "{{\"stream\":\"s{:02}\",\"flow_kmol_h\":{},\"t_k\":{},\"p_kpa\":{},\"comp_kmol_h\":[{}]}}",
        s + 1,
        num(at(v, f_idx(s))),
        num(at(v, t_idx(s))),
        num(at(v, p_idx(s))),
        comps.join(",")
    )
}

/// Largest element closure (kmol of atoms/h) across the plant
/// boundary: feeds s01/s04/s07/s14 plus signed T-402 wash water,
/// products s13/s26/s32/s43/s44.
fn element_closure(v: &[f64]) -> [f64; 4] {
    let mut bal = [0.0f64; 4];
    for (e, row) in ELEMENTS.iter().enumerate() {
        let mut total = 0.0;
        for s in [0usize, 3, 6, 13] {
            for i in 0..8 {
                total += row.get(i).copied().unwrap_or(0.0) * comp(v, s, i);
            }
        }
        // wash water is H2O (species 6), signed make-up input
        total += row.get(6).copied().unwrap_or(0.0) * at(v, W_WASH);
        for s in [12usize, 25, 31, 42, 43] {
            for i in 0..8 {
                total -= row.get(i).copied().unwrap_or(0.0) * comp(v, s, i);
            }
        }
        if let Some(slot) = bal.get_mut(e) {
            *slot = total.abs();
        }
    }
    bal
}

fn plant_point(name: &str, inp: &PlantInputs) -> String {
    let report = match solve_plant_sequential(inp) {
        Ok(r) => r,
        Err(e) => {
            return format!(
                "{{\"name\":\"{name}\",\"converged\":false,\"error\":\"{}\"}}",
                e.replace('"', "'")
            )
        }
    };
    let v = &report.values;
    let closure = element_closure(v);
    let max_closure = closure.iter().copied().fold(0.0f64, f64::max);
    let (_eqs, kinds) = build_equations(v);
    let r = residuals::<f64>(v, &kinds);
    let max_resid = r.iter().map(|x| x.abs()).fold(0.0f64, f64::max);
    // T-402 duties from stage end states (kW).
    let x_d = at(v, stage_x_idx(0));
    let t_top = at(v, stage_t_idx(0));
    let x_b = at(v, stage_x_idx(T402_STAGES - 1));
    let t_bot = at(v, stage_t_idx(T402_STAGES - 1));
    let l0 = at(v, stage_l_idx(0));
    let d_flow = at(v, f_idx(38));
    let boilup = at(v, stage_v_idx(T402_STAGES - 1));
    let (k1_top, _k2_top) = replica_k_meoh_h2o::<f64>(x_d, t_top, T402_P_KPA);
    let y_top = (k1_top * x_d).clamp(0.0, 1.0);
    let (k1_bot, _k2_bot) = replica_k_meoh_h2o::<f64>(x_b, t_bot, T402_P_KPA);
    let y_bot = (k1_bot * x_b).clamp(0.0, 1.0);
    let q_cond_kw = -(l0 + d_flow)
        * (replica_h_vap::<f64>(y_top, t_top) - replica_h_liq::<f64>(x_d, t_top))
        / 3600.0;
    let q_reb_kw =
        boilup * (replica_h_vap::<f64>(y_bot, t_bot) - replica_h_liq::<f64>(x_b, t_bot)) / 3600.0;
    // V-402 vapour fraction and V-401 split.
    let vf_v402 = at(v, f_idx(22)) / (at(v, f_idx(22)) + at(v, f_idx(23))).max(1e-12);
    format!(
        concat!(
            "{{\"name\":\"{name}\",\"converged\":true,\"tear_iterations\":{},",
            "\"inputs\":{{\"ng_kg_h\":{},\"sc_ratio\":{},\"o2_kg_h\":{},\"co2_kg_h\":{},",
            "\"p_syn_kpa\":{},\"t_syn_c\":{},\"purge_frac\":{},\"reflux_ratio\":{}}},",
            "\"element_closure_kmol_h\":[{},{},{},{}],\"max_mass_closure_kmol_h\":{},",
            "\"max_scaled_eo_residual\":{},\"w_wash_kmol_h\":{},",
            "\"units\":{{",
            "\"V-401\":{{\"vapour\":{},\"condensate\":{},\"feed\":{}}},",
            "\"V-402\":{{\"vapour\":{},\"crude\":{},\"feed\":{},\"vapour_fraction\":{}}},",
            "\"R-401\":{{\"effluent\":{},\"xi_smr_kmol_h\":{},\"xi_wgs_kmol_h\":{}}},",
            "\"R-402\":{{\"effluent\":{},\"t_atr_k\":{}}},",
            "\"R-403\":{{\"feed\":{},\"effluent\":{},\"xi_1_kmol_h\":{},\"xi_2_kmol_h\":{}}},",
            "\"T-402\":{{\"x_distillate\":{},\"x_bottoms\":{},\"t_top_k\":{},\"t_bot_k\":{},",
            "\"q_cond_kw\":{},\"q_reb_kw\":{},\"boilup_kmol_h\":{},\"reflux_kmol_h\":{},",
            "\"distillate\":{},\"bottoms\":{}}}}}}}"
        ),
        report.tear_iterations,
        num(inp.ng_kg_h),
        num(inp.sc_ratio),
        num(inp.o2_kg_h),
        num(inp.co2_kg_h),
        num(inp.p_syn_kpa),
        num(inp.t_syn_c),
        num(inp.purge_frac),
        num(inp.reflux_ratio),
        num(closure.first().copied().unwrap_or(0.0)),
        num(closure.get(1).copied().unwrap_or(0.0)),
        num(closure.get(2).copied().unwrap_or(0.0)),
        num(closure.get(3).copied().unwrap_or(0.0)),
        num(max_closure),
        num(max_resid),
        num(at(v, W_WASH)),
        stream_json(v, 11),
        stream_json(v, 12),
        stream_json(v, 10),
        stream_json(v, 22),
        stream_json(v, 23),
        stream_json(v, 21),
        num(vf_v402),
        stream_json(v, 5),
        num(at(v, XI_SMR)),
        num(at(v, XI_WGS)),
        stream_json(v, 8),
        num(at(v, T_ATR)),
        stream_json(v, 18),
        stream_json(v, 19),
        num(at(v, XI_1)),
        num(at(v, XI_2)),
        num(x_d),
        num(x_b),
        num(t_top),
        num(t_bot),
        num(q_cond_kw),
        num(q_reb_kw),
        num(boilup),
        num(l0),
        stream_json(v, 38),
        stream_json(v, 41),
        name = name,
    )
}

fn lnk_audit() -> String {
    // Composition with both mole-fraction ratios r1 = r2 = 1 exactly:
    // H2=10, CO=4, CO2=0.4, CH4=3.6, H2O=1, CH3OH=1, total 20.
    // Then residual_j = -ln K_y,j(T,P) exactly.
    let n: [f64; 8] = [10.0, 4.0, 0.4, 3.6, 0.0, 0.0, 1.0, 1.0];
    let t_k = 528.15;
    let mut parts: Vec<String> = Vec::new();
    for p_kpa in [101.325f64, 7150.0, 7500.0] {
        let r = replica_equilibrium_residuals::<f64>(&n, 0.0, 0.0, t_k, p_kpa);
        let ln_ky1 = -r.first().copied().unwrap_or(f64::NAN);
        let ln_ky2 = -r.get(1).copied().unwrap_or(f64::NAN);
        let ln_p_ratio = (p_kpa / 101.325).ln();
        parts.push(format!(
            "{{\"p_kpa\":{},\"ln_ky_1\":{},\"ln_ky_2\":{},\"ln_k_std_1\":{},\"ln_k_std_2\":{},\"two_ln_p_over_p0\":{}}}",
            num(p_kpa),
            num(ln_ky1),
            num(ln_ky2),
            num(ln_ky1 - 2.0 * ln_p_ratio),
            num(ln_ky2 - 2.0 * ln_p_ratio),
            num(2.0 * ln_p_ratio),
        ));
    }
    // Equilibrium conversion sanity: fixture-style syngas feed.
    let feed: [f64; 8] = [200.0, 60.0, 20.0, 10.0, 5.0, 0.0, 0.0, 0.0];
    let eq = replica_equilibrium(&feed, t_k, 7_500_000.0);
    let (meoh, total) = match eq {
        Ok(n_eq) => (
            n_eq.get(7).copied().unwrap_or(0.0),
            n_eq.iter().sum::<f64>(),
        ),
        Err(_) => (f64::NAN, f64::NAN),
    };
    format!(
        "{{\"t_k\":{},\"points\":[{}],\"eq_meoh_per_295_feed_75bar\":{},\"eq_total_per_295_feed_75bar\":{}}}",
        num(t_k),
        parts.join(","),
        num(meoh),
        num(total),
    )
}

fn r403_grid() -> String {
    // Reference fixture feed (lbmol/h numbers used as mol; the
    // equilibrium composition is scale-invariant).
    let feed: [f64; 8] = [200.0, 60.0, 20.0, 10.0, 5.0, 0.0, 0.0, 0.0];
    let mut parts: Vec<String> = Vec::new();
    for t_c in [230.0f64, 270.0, 290.0] {
        for p_bar in [47.0f64, 71.5, 85.0] {
            let eq = replica_equilibrium(&feed, t_c + 273.15, p_bar * 100_000.0);
            match eq {
                Ok(n_eq) => {
                    let comps: Vec<String> = n_eq.iter().map(|x| num(*x)).collect();
                    parts.push(format!(
                        "{{\"t_c\":{},\"p_bar\":{},\"converged\":true,\"total\":{},\"comp\":[{}]}}",
                        num(t_c),
                        num(p_bar),
                        num(n_eq.iter().sum::<f64>()),
                        comps.join(",")
                    ));
                }
                Err(e) => parts.push(format!(
                    "{{\"t_c\":{},\"p_bar\":{},\"converged\":false,\"error\":\"{}\"}}",
                    num(t_c),
                    num(p_bar),
                    format!("{e}").replace('"', "'")
                )),
            }
        }
    }
    format!("[{}]", parts.join(","))
}

fn t402_grid() -> String {
    // Reference fixture feed/distillate (lbmol/h converted to
    // kmol/h by 0.45359237); reflux grid at the column mean
    // pressure the Rust MESH block is formulated at. The MESH
    // residual scaling is tuned at plant scale (~10^3 kmol/h);
    // composition/temperature are exactly scale-invariant, so
    // solve at 100x and divide flows and duties back by 100.
    // A sharp-front warm profile is used: the cold profile guess
    // in the sequential wrapper is tuned to the plant feed
    // composition (z ~ 0.94) and stagnates at this feed
    // (z ~ 0.73). The strict solver tolerance (scaled residual
    // 1e-12) is not reached at this operating point; the
    // achieved residual is reported, not hidden.
    let lbmol_to_kmol = 0.45359237f64;
    let scale = 100.0f64;
    let feed_total = 29.9766 * lbmol_to_kmol * scale;
    let feed_meoh = 21.9766 * lbmol_to_kmol * scale;
    let d_flow = 21.976601 * lbmol_to_kmol * scale;
    let mut parts: Vec<String> = Vec::new();
    for reflux in [1.45f64, 3.5, 7.5] {
        let mut warm: Vec<f64> = Vec::new();
        for j in 0..T402_STAGES {
            let x = 1.0 / (1.0 + ((j as f64 - 39.0) / 2.0).exp());
            let x = x.clamp(1e-6, 1.0 - 1e-6);
            let t = bubble_t_k::<f64>(x, T402_P_KPA);
            let l = if j == T402_STAGES - 1 {
                feed_total - d_flow
            } else if j >= 39 {
                reflux * d_flow + feed_total
            } else {
                reflux * d_flow
            };
            let v = if j == 0 { 0.0 } else { (reflux + 1.0) * d_flow };
            warm.extend_from_slice(&[x, t, l, v]);
        }
        let mut arena = ColumnArena::default();
        let cfg = ColumnConfig {
            n: T402_STAGES,
            n_feed: 40,
            feed_total,
            feed_meoh,
            d_flow,
            reflux,
        };
        let rep = solve_column(&mut arena, &cfg, Some(&warm));
        let sv = &rep.values;
        let x_d = rep.x_distillate;
        let x_b = rep.x_bottoms;
        let t_top = at(sv, 1);
        let t_bot = at(sv, (T402_STAGES - 1) * 4 + 1);
        let l0 = at(sv, 2);
        let boilup = at(sv, (T402_STAGES - 1) * 4 + 3);
        let (k1_top, _a) = replica_k_meoh_h2o::<f64>(x_d, t_top, T402_P_KPA);
        let y_top = (k1_top * x_d).clamp(0.0, 1.0);
        let (k1_bot, _b) = replica_k_meoh_h2o::<f64>(x_b, t_bot, T402_P_KPA);
        let y_bot = (k1_bot * x_b).clamp(0.0, 1.0);
        let q_cond_kw = -(l0 + d_flow)
            * (replica_h_vap::<f64>(y_top, t_top) - replica_h_liq::<f64>(x_d, t_top))
            / 3600.0
            / scale;
        let q_reb_kw = boilup
            * (replica_h_vap::<f64>(y_bot, t_bot) - replica_h_liq::<f64>(x_b, t_bot))
            / 3600.0
            / scale;
        // Methanol closure at the reported profile, kmol/h at
        // fixture scale.
        let meoh_closure = (d_flow * x_d + rep.bottoms_flow * x_b - feed_meoh).abs() / scale;
        parts.push(format!(
            concat!(
                "{{\"reflux_ratio\":{},\"converged_strict_tol\":{},\"iterations\":{},",
                "\"max_scaled_residual\":{},\"x_distillate\":{},\"x_bottoms_meoh\":{},",
                "\"t_top_k\":{},\"t_bot_k\":{},\"q_cond_kw\":{},\"q_reb_kw\":{},",
                "\"boilup_kmol_h\":{},\"bottoms_kmol_h\":{},\"meoh_closure_kmol_h\":{}}}"
            ),
            num(reflux),
            rep.converged,
            rep.iterations,
            num(rep.max_residual),
            num(x_d),
            num(x_b),
            num(t_top),
            num(t_bot),
            num(q_cond_kw),
            num(q_reb_kw),
            num(boilup / scale),
            num(rep.bottoms_flow / scale),
            num(meoh_closure),
        ));
    }
    format!("[{}]", parts.join(","))
}

fn main() {
    let base = PlantInputs::base();
    let mut points: Vec<(String, PlantInputs)> = vec![("nominal".to_string(), base.clone())];
    let mut add = |name: &str, f: &dyn Fn(&mut PlantInputs)| {
        let mut inp = base.clone();
        f(&mut inp);
        points.push((name.to_string(), inp));
    };
    add("ng_plus5_o2_plus5", &|i: &mut PlantInputs| {
        i.ng_kg_h *= 1.05;
        i.o2_kg_h *= 1.05;
    });
    add("ng_minus5_o2_minus5", &|i: &mut PlantInputs| {
        i.ng_kg_h *= 0.95;
        i.o2_kg_h *= 0.95;
    });
    add("sc_low_co2_high", &|i: &mut PlantInputs| {
        i.sc_ratio = 0.65;
        i.co2_kg_h *= 1.2;
    });
    add("sc_high_co2_low", &|i: &mut PlantInputs| {
        i.sc_ratio = 0.76;
        i.co2_kg_h *= 0.8;
    });
    add("p_low_t_low", &|i: &mut PlantInputs| {
        i.p_syn_kpa = 6500.0;
        i.t_syn_c = 240.0;
    });
    add("p_high_t_high", &|i: &mut PlantInputs| {
        i.p_syn_kpa = 7800.0;
        i.t_syn_c = 270.0;
    });
    add("purge_low_reflux_low", &|i: &mut PlantInputs| {
        i.purge_frac = 0.025;
        i.reflux_ratio = 1.3;
    });
    add("purge_high_reflux_high", &|i: &mut PlantInputs| {
        i.purge_frac = 0.05;
        i.reflux_ratio = 1.9;
    });
    add("offgrid_mixed_1", &|i: &mut PlantInputs| {
        i.ng_kg_h = 36500.0;
        i.sc_ratio = 0.68;
        i.o2_kg_h = 20800.0;
        i.co2_kg_h = 13500.0;
        i.p_syn_kpa = 6900.0;
        i.t_syn_c = 247.0;
        i.purge_frac = 0.031;
        i.reflux_ratio = 1.42;
    });
    add("offgrid_mixed_2", &|i: &mut PlantInputs| {
        i.ng_kg_h = 39750.0;
        i.sc_ratio = 0.735;
        i.o2_kg_h = 23100.0;
        i.co2_kg_h = 10800.0;
        i.p_syn_kpa = 7450.0;
        i.t_syn_c = 263.0;
        i.purge_frac = 0.044;
        i.reflux_ratio = 1.71;
    });
    let sweep: Vec<String> = points
        .iter()
        .map(|(name, inp)| plant_point(name, inp))
        .collect();
    println!(
        "{{\"lnk_audit\":{},\"offgrid_sweep\":[{}],\"r403_grid\":{},\"t402_grid\":{}}}",
        lnk_audit(),
        sweep.join(","),
        r403_grid(),
        t402_grid(),
    );
}

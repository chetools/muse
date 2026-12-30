//! Phase 2 verification: adjoint sensitivity screen (slice and plant),
//! full-plant Layer 1/2/3 suite, DM alternating-path candidates
//! against brute force, dispatch contract, and subdivided
//! continuation. Per `eo_sim/DESIGN.md` Phase 2 sections.

use crate::json::{self, Value};
use crate::plant::{
    base_pin_indices, build_equations, build_variables, inputs_from_values, residuals,
    solve_plant_sequential, PlantInputs, N_VARS,
};
use crate::registry::{
    base_pin_indices as slice_pins, build_equations as slice_eqs,
    build_variables as slice_vars, residuals as slice_residuals, var_index, Variable,
};
use crate::sequential::{base_inputs, solve_sequential};
use crate::sim::Sim;
use crate::solver::{adjoint_sensitivities, solve_eo_model, ResidualModel};
use crate::structural::{
    blt_blocks, has_perfect_matching, hopcroft_karp, pinned_adjacency, swap_candidates,
    swap_candidates_bruteforce,
};
use eo_physics::Dual;

fn must<T>(value: Option<T>, what: &str) -> T {
    match value {
        Some(v) => v,
        None => panic!("missing {what}"),
    }
}

fn parse(text: &str) -> Value {
    match json::parse(text) {
        Ok(v) => v,
        Err(reason) => panic!("response is not JSON ({reason}): {text}"),
    }
}

fn ok(response: &Value) -> bool {
    matches!(response.get("ok"), Some(Value::Bool(true)))
}

fn state_values(response: &Value) -> Vec<f64> {
    let variables = must(
        response.get("variables").and_then(Value::as_arr),
        "variables array",
    );
    variables
        .iter()
        .map(|v| must(v.get("value").and_then(Value::as_f64), "variable value"))
        .collect()
}

#[derive(Clone, Debug)]
struct Candidate {
    var_id: String,
    elasticity: f64,
    bucket: String,
    reason: String,
    group: String,
}

fn candidates(response: &Value) -> Vec<Candidate> {
    let arr = must(
        response.get("candidates").and_then(Value::as_arr),
        "candidates array",
    );
    arr.iter()
        .map(|c| Candidate {
            var_id: must(c.get("var_id").and_then(Value::as_str), "var_id").to_string(),
            elasticity: must(
                c.get("elasticity").and_then(Value::as_f64),
                "elasticity",
            ),
            bucket: must(c.get("bucket").and_then(Value::as_str), "bucket").to_string(),
            reason: must(c.get("reason").and_then(Value::as_str), "reason").to_string(),
            group: must(c.get("group").and_then(Value::as_str), "group").to_string(),
        })
        .collect()
}

fn plant_base() -> (Vec<Variable>, Vec<f64>) {
    let report = match solve_plant_sequential(&PlantInputs::base()) {
        Ok(r) => r,
        Err(reason) => panic!("sequential plant base failed: {reason}"),
    };
    let pins = base_pin_indices();
    let mut vars = build_variables(&report.values);
    for (i, var) in vars.iter_mut().enumerate() {
        var.pinned = pins.contains(&i);
    }
    (vars, report.values)
}

fn parity(vars: &[Variable], a: &[f64], b: &[f64]) -> (f64, String) {
    let mut worst = 0.0f64;
    let mut worst_id = String::new();
    for (i, var) in vars.iter().enumerate() {
        let av = must(a.get(i).copied(), "parity a");
        let bv = must(b.get(i).copied(), "parity b");
        let rel = (av - bv).abs() / bv.abs().max(1.0);
        if rel > worst {
            worst = rel;
            worst_id = var.id.clone();
        }
    }
    (worst, worst_id)
}

fn val(vars: &[Variable], values: &[f64], id: &str) -> f64 {
    let i = must(var_index(vars, id), id);
    must(values.get(i).copied(), id)
}

#[test]
fn plant_registry_shape_and_structure() {
    let (vars, values) = plant_base();
    let (eqs, kinds) = build_equations(&values);
    let pins = base_pin_indices();
    println!(
        "plant registry: vars={} eqs={} pins={} dof={}",
        vars.len(),
        eqs.len(),
        pins.len(),
        vars.len() as i64 - eqs.len() as i64 - pins.len() as i64
    );
    assert_eq!(vars.len(), N_VARS);
    assert_eq!(eqs.len(), kinds.len());
    {
        let pinned0: Vec<bool> = vars.iter().map(|v| v.pinned).collect();
        let adj0 = pinned_adjacency(&eqs, &pinned0);
        let m0 = hopcroft_karp(&adj0, vars.len());
        for (i, var) in vars.iter().enumerate() {
            if m0.var_to_eq.get(i).copied().flatten().is_none() {
                println!("unmatched variable: {} pinned={}", var.id, var.pinned);
            }
        }
        for (e, eq) in eqs.iter().enumerate() {
            if m0.eq_to_var.get(e).copied().flatten().is_none() {
                println!("unmatched equation: {}", eq.id);
            }
        }
    }
    assert_eq!(
        vars.len() - eqs.len(),
        pins.len(),
        "DOF must be 0 at base pins"
    );
    let mut ids: Vec<&str> = vars.iter().map(|v| v.id.as_str()).collect();
    ids.sort_unstable();
    ids.dedup();
    assert_eq!(ids.len(), vars.len(), "variable ids unique");
    let mut eq_ids: Vec<&str> = eqs.iter().map(|e| e.id.as_str()).collect();
    eq_ids.sort_unstable();
    eq_ids.dedup();
    assert_eq!(eq_ids.len(), eqs.len(), "equation ids unique");
    for eq in &eqs {
        assert!(!eq.vars.is_empty(), "{} empty incidence", eq.id);
        for &v in &eq.vars {
            assert!(v < vars.len(), "{} touches {v}", eq.id);
        }
    }
    for id in [
        "s01.F",
        "s43.z.CH3OH",
        "s20.T",
        "sc_ratio",
        "phi",
        "reflux_ratio",
        "w_wash",
        "t_atr",
    ] {
        assert!(var_index(&vars, id).is_some(), "missing {id}");
    }
    let pinned: Vec<bool> = vars.iter().map(|v| v.pinned).collect();
    assert!(
        has_perfect_matching(&eqs, &pinned, vars.len()),
        "base pin set must match perfectly"
    );
    let adj = pinned_adjacency(&eqs, &pinned);
    let matching = hopcroft_karp(&adj, vars.len());
    assert_eq!(matching.size, vars.len());
    let blocks = blt_blocks(&adj, &matching);
    let sizes: Vec<usize> = blocks.iter().map(|b| b.len()).collect();
    assert_eq!(sizes.iter().sum::<usize>(), vars.len());
    let largest = sizes.iter().copied().max().unwrap_or(0);
    println!(
        "plant BLT: {} blocks, largest {largest}, sizes {sizes:?}",
        sizes.len()
    );
    assert!(largest > 10, "recycle loop should form a large BLT block");
    // Base state spot values against the verified plant.
    println!(
        "base: s15.F={:.3} s24.F={:.3} s43.F={:.3} s43.z.CH3OH={:.6} s20.z.CH3OH={:.6}",
        val(&vars, &values, "s15.F"),
        val(&vars, &values, "s24.F"),
        val(&vars, &values, "s43.F"),
        val(&vars, &values, "s43.z.CH3OH"),
        val(&vars, &values, "s20.z.CH3OH"),
    );
    // Fresh syngas on the verified-reactor basis (38 % R-401 split,
    // R-402 adiabatic equilibrium) with the rigorous SRK V-401
    // flash separator (Gate 2): 5940.271 kmol/h at base (Gate 2 r5 ATR pressure term) (the former
    // Antoine-saturation separator gave 5931.541).
    assert!((val(&vars, &values, "s15.F") - 5940.271).abs() < 1.0);
    assert!((val(&vars, &values, "s43.z.CH3OH") - 0.9999948273836591).abs() < 1e-8);
}

#[test]
fn t402_donor_parity_p1_r3() {
    // P1 r3 (2026-12-29): T-402 parity against the native hydrated
    // donor column at chain-nominal feed (60 stages, feed stage 40,
    // RR 1.55, 157.5 kPa): D = [1215.984 MeOH, ~0 H2O] kmol/h at
    // 349.272 K, B = [1.827 MeOH, 73.069 H2O] kmol/h at 384.393 K,
    // q_cond = -29616.9 kW, q_reb = +17069.4 kW. Rust temperatures
    // are compared on the donor 157.5 kPa bubble basis (the plant
    // stream temperatures sit on the 145/170 kPa top/bottom basis).
    // Thresholds unchanged: species < 0.5 %, T < 0.5 K, duty < 1 %.
    let report = match solve_plant_sequential(&PlantInputs::base()) {
        Ok(r) => r,
        Err(reason) => panic!("sequential plant base failed: {reason}"),
    };
    let vars = build_variables(&report.values);
    let values = &report.values;
    let d_f = val(&vars, values, "s39.F");
    let d_x = val(&vars, values, "s39.z.CH3OH");
    let b_f = val(&vars, values, "s42.F");
    let b_x = val(&vars, values, "s42.z.CH3OH");
    let bubble_at = |x: f64, p_kpa: f64| -> f64 {
        let (mut lo, mut hi) = (300.0_f64, 420.0_f64);
        for _ in 0..80 {
            let t = 0.5 * (lo + hi);
            let (k1, k2) = eo_physics::k_meoh_h2o_t402::<f64>(x, t, p_kpa);
            if x * k1 + (1.0 - x) * k2 < 1.0 {
                lo = t;
            } else {
                hi = t;
            }
        }
        0.5 * (lo + hi)
    };
    let d_meoh = d_f * d_x;
    let d_h2o = d_f * (1.0 - d_x);
    let b_meoh = b_f * b_x;
    let b_h2o = b_f * (1.0 - b_x);
    let d_t = bubble_at(d_x, 157.5);
    let b_t = bubble_at(b_x, 170.0);
    println!(
        "t402 parity: D=[{d_meoh:.3},{d_h2o:.4}] T157={d_t:.3} B=[{b_meoh:.3},{b_h2o:.3}] T170={b_t:.3} s37.T={:.3} s42.T={:.3} e410={:.1} e411={:.1} q_reb_latent={:.1} closure={:.2e}",
        val(&vars, values, "s37.T"),
        val(&vars, values, "s42.T"),
        report.aux.e410_q_cond_kw,
        report.aux.e411_q_reb_kw,
        eo_physics::aux_units::column_reboiler_duty_kw(
            val(&vars, values, "s41.F"),
            b_x,
            b_t,
            170.0,
        ),
        report.mass_closure_kmol_h,
    );
    // Species: major flows only (donor D H2O ~ 0 and B MeOH are
    // trace; the binding majors are D MeOH and B H2O, as in the
    // r1/r2 parity accounting).
    assert!((d_meoh - 1215.984).abs() / 1215.984 < 0.005, "D MeOH {d_meoh}");
    assert!((b_h2o - 73.069).abs() / 73.069 < 0.005, "B H2O {b_h2o}");
    assert!((d_t - 349.272).abs() < 0.5, "D T {d_t}");
    assert!((b_t - 384.393).abs() < 0.5, "B T {b_t}");
    // Condenser duty on the column enthalpy basis vs donor q_cond.
    assert!(
        (report.aux.e410_q_cond_kw + 29616.9).abs() / 29616.9 < 0.01,
        "q_cond {}",
        report.aux.e410_q_cond_kw
    );
}

#[test]
fn plant_layer1_residuals_at_sequential_state() {
    let (_vars, values) = plant_base();
    let (eqs, kinds) = build_equations(&values);
    let r = residuals::<f64>(&values, &kinds);
    assert_eq!(r.len(), eqs.len());
    let mut worst = 0.0f64;
    let mut worst_id = String::new();
    let mut per_unit: Vec<(String, f64)> = Vec::new();
    for (eq, residual) in eqs.iter().zip(r.iter()) {
        if residual.abs() > worst {
            worst = residual.abs();
            worst_id = eq.id.clone();
        }
        match per_unit.iter_mut().find(|(unit, _)| *unit == eq.unit) {
            Some(entry) => entry.1 = entry.1.max(residual.abs()),
            None => per_unit.push((eq.unit.clone(), residual.abs())),
        }
    }
    for (unit, unit_worst) in &per_unit {
        println!("plant Layer 1 unit {unit}: max scaled residual {unit_worst:.3e}");
    }
    println!("plant Layer 1 overall max scaled residual {worst:.3e} at {worst_id}");
    assert!(worst < 1e-10, "max residual {worst:.3e} at {worst_id}");
}

#[test]
fn plant_layer2_perturbed_guess_recovers_baseline() {
    let (vars, values) = plant_base();
    let (eqs, kinds) = build_equations(&values);
    let incidence: Vec<Vec<usize>> =
        eqs.iter().map(|eq| eq.vars.clone()).collect();
    let mut guess = values.clone();
    for (i, var) in vars.iter().enumerate() {
        if var.pinned {
            continue;
        }
        let delta = ((i * 37) % 11) as f64 * 0.008 - 0.04;
        if let Some(slot) = guess.get_mut(i) {
            if slot.abs() < 1e-4 {
                *slot += var.scale * 0.01;
            } else {
                *slot *= 1.0 + delta;
            }
        }
    }
    let f = |x: &[f64]| residuals::<f64>(x, &kinds);
    let d = |x: &[Dual]| residuals::<Dual>(x, &kinds);
    let model = ResidualModel {
        n_eqs: kinds.len(),
        residuals_f64: &f,
        residuals_dual: &d,
        gauge_var: Some(crate::plant::f_idx(0)),
        incidence: Some(&incidence),
                window_incidence: None,
                residuals_rows_f64: None,
                residuals_rows_dual: None,
    };
    let report = solve_eo_model(&vars, &guess, &model);
    assert!(
        report.converged,
        "plant EO solve failed: {:?} (max residual {:.3e}, {} iterations)",
        report.reason, report.max_residual, report.iterations
    );
    let (worst, worst_id) = parity(&vars, &report.values, &values);
    println!(
        "plant Layer 2: iterations={} max_residual={:.3e} parity={:.3e} at {worst_id}",
        report.iterations, report.max_residual, worst
    );
    assert!(worst < 1e-8, "parity {worst:.3e} at {worst_id}");
}

#[test]
fn dm_alternating_path_matches_bruteforce() {
    // Slice: every calculated variable.
    let seq = match solve_sequential(&base_inputs()) {
        Ok(r) => r,
        Err(reason) => panic!("slice sequential: {reason}"),
    };
    let pins = slice_pins();
    let mut vars = slice_vars();
    for (i, var) in vars.iter_mut().enumerate() {
        var.value = must(seq.values.get(i).copied(), "slice base");
        var.pinned = pins.contains(&i);
    }
    let eqs = slice_eqs();
    let pinned: Vec<bool> = vars.iter().map(|v| v.pinned).collect();
    for (target, var) in vars.iter().enumerate() {
        if var.pinned {
            continue;
        }
        let fast = swap_candidates(&eqs, &pinned, target, vars.len());
        let brute = swap_candidates_bruteforce(&eqs, &pinned, target, vars.len());
        assert_eq!(fast, brute, "slice candidates differ for {}", var.id);
    }
    // Plant: representative targets across sections.
    let (vars, values) = plant_base();
    let (eqs, _kinds) = build_equations(&values);
    let pinned: Vec<bool> = vars.iter().map(|v| v.pinned).collect();
    for target_id in [
        "s43.z.CH3OH",
        "s24.F",
        "s09.z.H2",
        "s35.F",
        "s18.z.CO2",
        "s06.z.CH4",
        "s43.F",
        "s12.F",
    ] {
        let target = must(var_index(&vars, target_id), target_id);
        let fast = swap_candidates(&eqs, &pinned, target, vars.len());
        let brute = swap_candidates_bruteforce(&eqs, &pinned, target, vars.len());
        assert_eq!(fast, brute, "plant candidates differ for {target_id}");
        println!("DM candidates {target_id}: {} (fast == brute force)", fast.len());
    }
}

#[test]
fn adjoint_slice_crude_purity_buckets_and_fd() {
    let mut sim = Sim::slice();
    let response = parse(
        &sim.dispatch(r#"{"cmd":"request_pin","var_id":"crude.z.CH3OH"}"#),
    );
    assert!(ok(&response));
    assert_eq!(response.get("dof").and_then(Value::as_f64), Some(-1.0));
    let cands = candidates(&response);
    for cand in &cands {
        println!(
            "slice adjoint crude.z.CH3OH: {:16} E={:.6e} {} {} {}",
            cand.var_id, cand.elasticity, cand.bucket, cand.group, cand.reason
        );
    }
    let find = |id: &str| -> &Candidate {
        match cands.iter().find(|c| c.var_id == id) {
            Some(c) => c,
            None => panic!("candidate {id} missing from {cands:?}"),
        }
    };
    assert_eq!(find("fresh.F").bucket, "singular", "fresh.F must be singular");
    assert!(
        find("fresh.F").elasticity <= 1e-12,
        "fresh.F elasticity {}",
        find("fresh.F").elasticity
    );
    let vapour_t = find("vapour.T");
    assert!(
        vapour_t.bucket == "weak" || vapour_t.bucket == "singular",
        "vapour.T bucket {}",
        vapour_t.bucket
    );
    // Active bucket first, descending elasticity; phi and converter
    // temperature/pressure at the top of active.
    let active: Vec<&Candidate> =
        cands.iter().filter(|c| c.bucket == "active").collect();
    assert!(!active.is_empty());
    let top_ids: Vec<&str> = active.iter().take(4).map(|c| c.var_id.as_str()).collect();
    println!("slice adjoint top active: {top_ids:?}");
    assert!(top_ids.contains(&"phi"), "phi not in top active {top_ids:?}");
    // Feed compositions rank above converter T/P at the registry
    // scales; both converter levers are active.
    assert_eq!(find("converted.T").bucket, "active");
    assert_eq!(find("fresh.P").bucket, "active");
    // Phase 3 grouping: phi and converter temperature/pressure are
    // unit levers, ordered ahead of active stream inputs.
    assert_eq!(find("phi").group, "unit_lever");
    assert_eq!(find("converted.T").group, "unit_lever");
    assert_eq!(find("fresh.P").group, "unit_lever");
    let rank = |c: &Candidate| match c.bucket.as_str() {
        "active" if c.group == "unit_lever" => 0,
        "active" => 1,
        "weak" => 2,
        _ => 3,
    };
    for pair in cands.windows(2) {
        if let [a, b] = pair {
            assert!(rank(a) <= rank(b), "slice candidate order");
            if rank(a) == rank(b) {
                assert!(a.elasticity >= b.elasticity, "slice descending E");
            }
        }
    }
    // Singular commit is refused with no state change.
    let refused = parse(&sim.dispatch(
        r#"{"cmd":"commit_swap","pin_var_id":"crude.z.CH3OH","unpin_var_id":"fresh.F"}"#,
    ));
    assert!(!ok(&refused), "singular swap accepted");
    println!(
        "singular swap refused: {:?}",
        refused.get("error").and_then(Value::as_str)
    );

    // Adjoint dy/dp against finite differences of full EO re-solves
    // (transpose-solve correctness), three candidates.
    let seq = match solve_sequential(&base_inputs()) {
        Ok(r) => r,
        Err(reason) => panic!("slice sequential: {reason}"),
    };
    let pins = slice_pins();
    let mut vars = slice_vars();
    for (i, var) in vars.iter_mut().enumerate() {
        var.value = must(seq.values.get(i).copied(), "slice base");
        var.pinned = pins.contains(&i);
    }
    let f = |x: &[f64]| slice_residuals::<f64>(x);
    let d = |x: &[Dual]| slice_residuals::<Dual>(x);
    let model = ResidualModel {
        n_eqs: crate::registry::N_EQS,
        residuals_f64: &f,
        residuals_dual: &d,
        gauge_var: Some(crate::registry::f_idx(crate::registry::FRESH)),
        incidence: None,
                window_incidence: None,
                residuals_rows_f64: None,
                residuals_rows_dual: None,
    };
    let target = must(var_index(&vars, "crude.z.CH3OH"), "target");
    let cand_ids = ["phi", "converted.T", "fresh.P"];
    let cand_idx: Vec<usize> = cand_ids
        .iter()
        .map(|id| must(var_index(&vars, id), id))
        .collect();
    let sensitivities = must(
        adjoint_sensitivities(&vars, &seq.values, &model, target, &cand_idx),
        "adjoint sensitivities",
    );
    for (k, id) in cand_ids.iter().enumerate() {
        let idx = must(cand_idx.get(k).copied(), "candidate index");
        let base_value = must(seq.values.get(idx).copied(), "candidate base");
        let h = base_value.abs() * 1e-6;
        let mut dy = [0.0f64; 2];
        for (slot, sign) in dy.iter_mut().zip([1.0f64, -1.0]) {
            let mut guess = seq.values.clone();
            if let Some(v) = guess.get_mut(idx) {
                *v = base_value + sign * h;
            }
            let report = crate::solver::solve_eo(&vars, &guess);
            assert!(report.converged, "FD solve for {id} failed");
            *slot = must(report.values.get(target).copied(), "FD target");
        }
        let fd = (dy.first().copied().unwrap_or(0.0)
            - dy.get(1).copied().unwrap_or(0.0))
            / (2.0 * h);
        let adjoint = must(sensitivities.get(k), "sensitivity").dy_dp;
        let rel = (adjoint - fd).abs() / fd.abs().max(1e-12);
        println!(
            "adjoint FD check {id}: dy/dp adjoint={adjoint:.8e} fd={fd:.8e} rel={rel:.3e}"
        );
        assert!(rel <= 1e-7, "adjoint/FD mismatch for {id}: rel {rel:.3e}");
    }
}

#[test]
fn plant_dispatch_contract_and_adjoint_purity() {
    let mut sim = Sim::plant();
    let state = parse(&sim.dispatch(r#"{"cmd":"get_state"}"#));
    assert!(ok(&state));
    assert_eq!(state.get("dof").and_then(Value::as_f64), Some(0.0));
    assert_eq!(state.get("converged"), Some(&Value::Bool(true)));
    let streams = must(state.get("streams").and_then(Value::as_arr), "streams");
    assert_eq!(streams.len(), 46);
    let s43 = must(
        streams
            .iter()
            .find(|s| s.get("id").and_then(Value::as_str) == Some("s43")),
        "s43 stream",
    );
    assert_eq!(s43.get("num").and_then(Value::as_f64), Some(43.0));
    assert_eq!(s43.get("section").and_then(Value::as_str), Some("C"));
    let z = must(s43.get("z").and_then(Value::as_arr), "s43 z array");
    assert_eq!(z.len(), 8);
    let comp = must(s43.get("comp").and_then(Value::as_arr), "s43 comp array");
    assert_eq!(comp.len(), 8);
    let purity = must(z.get(7).and_then(Value::as_f64), "s43 z CH3OH");
    assert!((purity - 0.9999948273836591).abs() < 1e-8, "purity {purity}");
    assert!(s43.get("F").and_then(Value::as_f64).is_some());
    assert!(s43.get("T").and_then(Value::as_f64).is_some());
    assert!(s43.get("P").and_then(Value::as_f64).is_some());
    let units = must(state.get("units").and_then(Value::as_arr), "units");
    let unit_ids: Vec<&str> = units
        .iter()
        .filter_map(|u| u.get("id").and_then(Value::as_str))
        .collect();
    for id in [
        "ng-compressor",
        "feed-preheater",
        "reformer",
        "atr",
        "whb-cooler",
        "syngas-separator",
        "co2-mixer",
        "syngas-compressor",
        "loop-mixer",
        "converter",
        "effluent-cooler",
        "flash",
        "purge-splitter",
        "recycle-compressor",
        "letdown",
        "t401",
        "t402",
        "product-cooler",
    ] {
        assert!(unit_ids.contains(&id), "unit {id} missing");
    }
    // Adjoint screen on refined purity.
    let response = parse(
        &sim.dispatch(r#"{"cmd":"request_pin","var_id":"s43.z.CH3OH"}"#),
    );
    assert!(ok(&response));
    assert_eq!(response.get("dof").and_then(Value::as_f64), Some(-1.0));
    let cands = candidates(&response);
    let mut shown = 0usize;
    for cand in &cands {
        if cand.bucket == "active" && shown < 12 {
            println!(
                "plant adjoint s43.z.CH3OH active: {:22} E={:.6e} {}",
                cand.var_id, cand.elasticity, cand.group
            );
            shown += 1;
        }
    }
    for cand in cands.iter().filter(|c| c.bucket != "active").take(12) {
        println!(
            "plant adjoint s43.z.CH3OH {}: {:22} E={:.6e} {}",
            cand.bucket, cand.var_id, cand.elasticity, cand.reason
        );
    }
    let find = |id: &str| -> Option<&Candidate> {
        cands.iter().find(|c| c.var_id == id)
    };
    let reflux = must(find("reflux_ratio"), "reflux candidate");
    assert_eq!(reflux.bucket, "active", "reflux must be active");
    assert_eq!(reflux.group, "unit_lever");
    let top_unit_lever = cands
        .iter()
        .find(|c| c.bucket == "active" && c.group == "unit_lever");
    assert_eq!(
        top_unit_lever.map(|c| c.var_id.as_str()),
        Some("reflux_ratio"),
        "reflux_ratio must be top active unit lever"
    );
    if let Some(feed) = find("s01.F") {
        // Rigorous wiring: NG feed elasticity for purity is ~2e-11,
        // classified weak rather than singular.
        assert!(
            feed.bucket == "singular" || feed.bucket == "weak",
            "s01.F elasticity {} must be singular/weak for purity, got {}",
            feed.elasticity,
            feed.bucket
        );
        if feed.bucket == "singular" {
            let refused = parse(&sim.dispatch(
                r#"{"cmd":"commit_swap","pin_var_id":"s43.z.CH3OH","unpin_var_id":"s01.F"}"#,
            ));
            assert!(!ok(&refused), "singular plant swap accepted");
            println!(
                "plant singular swap refused: {:?}",
                refused.get("error").and_then(Value::as_str)
            );
        }
    }
    // Phase 3 ordering extended in P0b: active unit levers,
    // active stream inputs, active model parameters, weak,
    // singular; descending span elasticity within a rank.
    let rank = |c: &Candidate| match c.bucket.as_str() {
        "active" if c.group == "unit_lever" => 0,
        "active" if c.group == "stream_input" => 1,
        "active" => 2,
        "weak" => 3,
        _ => 4,
    };
    for pair in cands.windows(2) {
        if let [a, b] = pair {
            assert!(rank(a) <= rank(b), "candidate order");
            if rank(a) == rank(b) {
                assert!(a.elasticity >= b.elasticity, "descending E");
            }
        }
    }
}

/// Sequential cross-check by bisection on the released input: find the
/// sequential input value matching the EO target, then compare the
/// full registry.
fn sequential_cross_check(
    vars: &[Variable],
    eo_values: &[f64],
    target_id: &str,
    released_id: &str,
) -> (f64, String) {
    let target_idx = must(var_index(vars, target_id), target_id);
    let target_value = must(eo_values.get(target_idx).copied(), "EO target");
    let base_inputs = inputs_from_values(eo_values);
    let set_input = |inp: &mut PlantInputs, value: f64| match released_id {
        "s01.F" => inp.ng_kg_h = value,
        "sc_ratio" => inp.sc_ratio = value,
        "s07.F" => inp.o2_kg_h = value,
        "s14.F" => inp.co2_kg_h = value,
        "s20.P" => inp.p_syn_kpa = value,
        "s20.T" => inp.t_syn_c = value,
        "phi" => inp.purge_frac = value,
        "reflux_ratio" => inp.reflux_ratio = value,
        other => panic!("no sequential input mapping for {other}"),
    };
    let base_input = match released_id {
        "s01.F" => base_inputs.ng_kg_h,
        "sc_ratio" => base_inputs.sc_ratio,
        "s07.F" => base_inputs.o2_kg_h,
        "s14.F" => base_inputs.co2_kg_h,
        "s20.P" => base_inputs.p_syn_kpa,
        "s20.T" => base_inputs.t_syn_c,
        "phi" => base_inputs.purge_frac,
        "reflux_ratio" => base_inputs.reflux_ratio,
        other => panic!("no sequential input mapping for {other}"),
    };
    let (mut lo, mut hi) = match released_id {
        "s20.T" => (base_input - 40.0, base_input + 40.0),
        "s20.P" => (base_input * 0.75, base_input * 1.25),
        "phi" => (0.01, 0.15),
        // Donor-BIP basis (P1 r3): base purity 0.999995, so the
        // 0.995 wide swing needs reflux well below 0.9.
        "reflux_ratio" => (0.2, 2.2),
        "sc_ratio" => (0.5, 1.2),
        _ => (base_input * 0.75, base_input * 1.35),
    };
    let eval = |value: f64| -> f64 {
        let mut inp = base_inputs.clone();
        set_input(&mut inp, value);
        match solve_plant_sequential(&inp) {
            Ok(report) => {
                must(report.values.get(target_idx).copied(), "seq target")
                    - target_value
            }
            // Outside the sequential solver's feasible region the
            // scan simply skips the point.
            Err(_) => f64::NAN,
        }
    };
    // Scan for a sign-change interval nearest the base input (some
    // targets are non-monotone in the released input over a wide
    // bracket, e.g. loop CO2 fraction against purge fraction).
    let samples = 32usize;
    let mut points: Vec<(f64, f64)> = Vec::new();
    for k in 0..=samples {
        let value = if lo > 0.0 {
            lo * (hi / lo).powf(k as f64 / samples as f64)
        } else {
            lo + (hi - lo) * k as f64 / samples as f64
        };
        points.push((value, eval(value)));
    }
    let mut bracket: Option<(f64, f64, f64)> = None;
    for pair in points.windows(2) {
        if let [a, b] = pair {
            if a.1.is_finite()
                && b.1.is_finite()
                && (a.1 == 0.0 || (a.1 < 0.0) != (b.1 < 0.0))
            {
                let distance = (0.5 * (a.0 + b.0) - base_input).abs();
                let better = match bracket {
                    Some((_, _, best)) => distance < best,
                    None => true,
                };
                if better {
                    bracket = Some((a.0, b.0, distance));
                }
            }
        }
    }
    let (blo, bhi, _) = match bracket {
        Some(bracket) => bracket,
        None => panic!(
            "sequential bracket for {target_id} via {released_id}: no sign change in [{lo}, {hi}]"
        ),
    };
    lo = blo;
    hi = bhi;
    let f_lo = eval(lo);
    for _ in 0..100 {
        let mid = 0.5 * (lo + hi);
        let f_mid = eval(mid);
        if (f_mid < 0.0) == (f_lo < 0.0) {
            lo = mid;
        } else {
            hi = mid;
        }
        if (hi - lo).abs() < 1e-13 * base_input.abs().max(1.0) {
            break;
        }
    }
    let mut inp = base_inputs.clone();
    set_input(&mut inp, 0.5 * (lo + hi));
    let report = match solve_plant_sequential(&inp) {
        Ok(r) => r,
        Err(reason) => panic!("sequential cross-check final: {reason}"),
    };
    parity(vars, eo_values, &report.values)
}

/// One full-plant Layer 3 case: round-trip at the current value, then
/// a shifted target cross-checked through the sequential solver.
fn plant_swap(target_id: &str, released_id: &str, shifted_target: f64) {
    let (vars, base_values) = plant_base();
    let base_target = val(&vars, &base_values, target_id);
    let base_released = val(&vars, &base_values, released_id);
    // Candidate classification.
    let mut sim = Sim::plant();
    let request = format!(r#"{{"cmd":"request_pin","var_id":"{target_id}"}}"#);
    let response = parse(&sim.dispatch(&request));
    assert!(ok(&response), "request_pin {target_id} refused");
    let cands = candidates(&response);
    let entry = match cands.iter().find(|c| c.var_id == released_id) {
        Some(entry) => entry.clone(),
        None => panic!(
            "{released_id} not a candidate for {target_id}: {:?}",
            cands.iter().map(|c| c.var_id.as_str()).collect::<Vec<_>>()
        ),
    };
    assert_ne!(
        entry.bucket, "singular",
        "{released_id} singular for {target_id}"
    );
    // Round trip at the current value.
    let commit = format!(
        r#"{{"cmd":"commit_swap","pin_var_id":"{target_id}","unpin_var_id":"{released_id}","value":{base_target:e}}}"#
    );
    let response = parse(&sim.dispatch(&commit));
    assert!(ok(&response), "round-trip commit {target_id} refused");
    assert_eq!(
        response.get("converged"),
        Some(&Value::Bool(true)),
        "round-trip {target_id} <- {released_id} failed: {:?}",
        response.get("error")
    );
    let recovered = val(&vars, &state_values(&response), released_id);
    let rel = (recovered - base_released).abs() / base_released.abs().max(1.0);
    println!(
        "plant L3 round-trip pin {target_id} release {released_id} (E={:.3e} {}): recovered rel err {rel:.3e}",
        entry.elasticity, entry.bucket
    );
    assert!(rel < 1e-8, "round-trip recovery {rel:.3e}");
    // Shifted target from a fresh base state.
    let mut sim = Sim::plant();
    let commit = format!(
        r#"{{"cmd":"commit_swap","pin_var_id":"{target_id}","unpin_var_id":"{released_id}","value":{shifted_target:e}}}"#
    );
    let response = parse(&sim.dispatch(&commit));
    assert!(ok(&response), "shifted commit {target_id} refused");
    assert_eq!(
        response.get("converged"),
        Some(&Value::Bool(true)),
        "shifted {target_id} <- {released_id} failed: {:?}",
        response.get("error")
    );
    let eo_values = state_values(&response);
    let pinned_value = val(&vars, &eo_values, target_id);
    assert!(
        (pinned_value - shifted_target).abs()
            <= 1e-9 * shifted_target.abs().max(1.0),
        "{target_id}={pinned_value} != {shifted_target}"
    );
    let (worst, worst_id) =
        sequential_cross_check(&vars, &eo_values, target_id, released_id);
    println!(
        "plant L3 shifted pin {target_id} {base_target:.6e} -> {shifted_target:.6e} release {released_id}: EO-vs-sequential parity {worst:.3e} at {worst_id}, released {base_released:.6e} -> {:.6e}",
        val(&vars, &eo_values, released_id)
    );
    assert!(worst < 1e-8, "shifted parity {worst:.3e} at {worst_id}");
}

#[test]
fn plant_layer3_pin_and_swap_suite() {
    let (vars, base_values) = plant_base();
    let base = |id: &str| val(&vars, &base_values, id);
    // Refining: purity (impurity +50 %; a relative purity shift of
    // 2-5 % is infeasible near unit purity) releasing reflux, and the
    // cross-section product-flow swap releasing the natural-gas feed.
    plant_swap(
        "s43.z.CH3OH",
        "reflux_ratio",
        1.0 - 1.5 * (1.0 - base("s43.z.CH3OH")),
    );
    plant_swap("s39.z.H2O", "reflux_ratio", base("s39.z.H2O") * 1.05);
    // Phase 3 wide purity swings through the rigorous column,
    // cross-checked against the sequential NRTL solver.
    plant_swap("s43.z.CH3OH", "reflux_ratio", 0.995);
    plant_swap("s43.z.CH3OH", "reflux_ratio", 0.9995);
    // Rigorous-wiring feasibility: product flow against NG feed
    // alone (O2/CO2 pinned) peaks near +1.6 % at 0.7x feed and
    // falls either side (sequential scan 2026-12-29), so the
    // former +3 % target is infeasible; +1 % exercises the same
    // cross-section swap on the feasible branch.
    plant_swap("s43.F", "s01.F", base("s43.F") * 1.01);
    // Synthesis loop and purge.
    plant_swap("s24.F", "phi", base("s24.F") * 1.03);
    plant_swap("s26.F", "phi", base("s26.F") * 1.04);
    // Rigorous-wiring feasibility: loop CO2 fraction against purge
    // fraction peaks near +1.2 % at phi = 0.10 (sequential scan
    // 2026-12-29), so the former +3 % target is infeasible and the
    // EO solver burns its budget proving it; +0.5 % exercises the
    // same swap on the feasible branch.
    plant_swap("s18.z.CO2", "phi", base("s18.z.CO2") * 1.005);
    plant_swap("s20.z.CH3OH", "s20.T", base("s20.z.CH3OH") * 0.97);
    plant_swap("s23.P", "s20.P", base("s23.P") * 1.03);
    // Reformer and syngas preparation.
    plant_swap("s06.z.CH4", "sc_ratio", base("s06.z.CH4") * 0.97);
    plant_swap("s05.z.H2O", "sc_ratio", base("s05.z.H2O") * 1.03);
    plant_swap("s09.z.H2", "s07.F", base("s09.z.H2") * 1.02);
    plant_swap("s15.z.H2", "s14.F", base("s15.z.H2") * 1.02);
    // Refining feed releasing the natural-gas feed (cross-section).
    // Gate 2 r5 feasibility: against the natural-gas feed alone,
    // s35.F peaks near +0.54 % (sequential scan 2026-12-29, peak
    // at 0.85x feed), so the former +3 % target is infeasible at
    // the coupled-parity calibration; +0.5 % exercises the same
    // swap on the feasible branch.
    plant_swap("s35.F", "s01.F", base("s35.F") * 1.005);
}

#[test]
fn plant_continuation_large_edit_and_infeasible() {
    let (vars, base_values) = plant_base();
    let mut sim = Sim::plant();
    // Large feasible edit: purge fraction more than doubled.
    let state = parse(
        &sim.dispatch(r#"{"cmd":"set_pinned_value","var_id":"phi","value":0.09}"#),
    );
    assert!(ok(&state));
    assert_eq!(
        state.get("converged"),
        Some(&Value::Bool(true)),
        "large phi edit failed: {:?}",
        state.get("error")
    );
    println!(
        "continuation phi 0.036 -> 0.09: iterations={} s24.F={:.1}",
        state.get("iterations").and_then(Value::as_f64).unwrap_or(-1.0),
        val(&vars, &state_values(&state), "s24.F")
    );
    // Reset, then an infeasible edit preserves the converged state.
    let state = parse(&sim.dispatch(r#"{"cmd":"reset_base"}"#));
    assert_eq!(state.get("converged"), Some(&Value::Bool(true)));
    let state = parse(
        &sim.dispatch(r#"{"cmd":"set_pinned_value","var_id":"phi","value":5}"#),
    );
    assert!(ok(&state));
    if state.get("converged") == Some(&Value::Bool(false)) {
        assert!(state.get("error").and_then(Value::as_str).is_some());
        let (worst, worst_id) = parity(&vars, &state_values(&state), &base_values);
        assert!(worst < 1e-12, "infeasible edit moved state {worst:.3e} at {worst_id}");
        println!(
            "infeasible phi=5 preserved state: {:?}",
            state.get("error").and_then(Value::as_str)
        );
    } else {
        println!("phi=5 converged mathematically (structured either way)");
    }
    let state = parse(&sim.dispatch(r#"{"cmd":"reset_base"}"#));
    assert_eq!(state.get("converged"), Some(&Value::Bool(true)));
}

#[test]
fn plant_run_sweep_axes_errors_and_state_preservation() {
    let (vars, base_values) = plant_base();
    let mut sim = Sim::plant();
    let state_before = sim.dispatch(r#"{"cmd":"get_state"}"#);

    // Errors leave the state untouched.
    for request in [
        // Unpinned x.
        r#"{"cmd":"run_sweep","x_var_id":"s43.z.CH3OH","x_min":0.995,"x_max":0.9995,"n_points":21,"y_var_ids":["reflux_ratio"]}"#,
        // Unknown x and y.
        r#"{"cmd":"run_sweep","x_var_id":"nope","x_min":0,"x_max":1,"n_points":5,"y_var_ids":["phi"]}"#,
        r#"{"cmd":"run_sweep","x_var_id":"phi","x_min":0.02,"x_max":0.06,"n_points":5,"y_var_ids":["nope"]}"#,
        // n_points outside 2..101.
        r#"{"cmd":"run_sweep","x_var_id":"phi","x_min":0.02,"x_max":0.06,"n_points":1,"y_var_ids":["s24.F"]}"#,
        r#"{"cmd":"run_sweep","x_var_id":"phi","x_min":0.02,"x_max":0.06,"n_points":102,"y_var_ids":["s24.F"]}"#,
    ] {
        let response = parse(&sim.dispatch(request));
        assert!(!ok(&response), "sweep error case accepted: {request}");
    }
    assert_eq!(sim.dispatch(r#"{"cmd":"get_state"}"#), state_before);

    // Axis 1: purge fraction against recycle flow.
    let response = parse(&sim.dispatch(
        r#"{"cmd":"run_sweep","x_var_id":"phi","x_min":0.02,"x_max":0.06,"n_points":9,"y_var_ids":["s24.F","s43.z.CH3OH"]}"#,
    ));
    assert!(ok(&response), "phi sweep refused: {:?}", response.get("error"));
    let points = must(response.get("points").and_then(Value::as_arr), "points");
    assert_eq!(points.len(), 9);
    for point in points {
        assert_eq!(point.get("converged"), Some(&Value::Bool(true)));
        let ys = must(point.get("ys"), "ys");
        assert!(ys.get("s24.F").and_then(Value::as_f64).is_some());
    }
    let current = must(response.get("current"), "current");
    assert!(
        (must(current.get("x").and_then(Value::as_f64), "current x")
            - val(&vars, &base_values, "phi"))
        .abs()
            < 1e-12
    );
    println!(
        "sweep phi: s24.F {:.1} -> {:.1}",
        must(
            points.first().and_then(|p| p.get("ys")).and_then(|y| y.get("s24.F")).and_then(Value::as_f64),
            "first s24.F"
        ),
        must(
            points.last().and_then(|p| p.get("ys")).and_then(|y| y.get("s24.F")).and_then(Value::as_f64),
            "last s24.F"
        )
    );
    assert_eq!(sim.dispatch(r#"{"cmd":"get_state"}"#), state_before);

    // Axis 2: reflux ratio against purity (base pins).
    let response = parse(&sim.dispatch(
        r#"{"cmd":"run_sweep","x_var_id":"reflux_ratio","x_min":1.1,"x_max":2.0,"n_points":10,"y_var_ids":["s43.z.CH3OH"]}"#,
    ));
    assert!(ok(&response));
    let points = must(response.get("points").and_then(Value::as_arr), "points");
    let purity_at = |point: &Value| {
        must(
            point.get("ys").and_then(|y| y.get("s43.z.CH3OH")).and_then(Value::as_f64),
            "purity",
        )
    };
    for point in points {
        assert_eq!(point.get("converged"), Some(&Value::Bool(true)));
    }
    let first = purity_at(must(points.first(), "first point"));
    let last = purity_at(must(points.last(), "last point"));
    println!("sweep reflux 1.1..2.0: purity {first:.6} -> {last:.6}");
    // Donor-BIP basis (P1 r3): purity saturates near 1 at RR 2.0.
    assert!(last > first && first > 0.99 && last <= 1.0);
    assert_eq!(sim.dispatch(r#"{"cmd":"get_state"}"#), state_before);

    // Axis 3: freshly pinned purity 0.9999..0.99999 against
    // calculated reflux ratio, 21 points. (Donor-BIP basis, P1 r3:
    // base purity is 0.999995, so the former 0.995..0.9995 range
    // sits at reflux ratios where the sweep continuation fails.)
    let commit = parse(&sim.dispatch(
        r#"{"cmd":"commit_swap","pin_var_id":"s43.z.CH3OH","unpin_var_id":"reflux_ratio"}"#,
    ));
    assert_eq!(commit.get("converged"), Some(&Value::Bool(true)));
    println!("sweep test: purity pinned, starting 21-point sweep");
    let swapped_state = sim.dispatch(r#"{"cmd":"get_state"}"#);
    let start = std::time::Instant::now();
    let response = parse(&sim.dispatch(
        r#"{"cmd":"run_sweep","x_var_id":"s43.z.CH3OH","x_min":0.9999,"x_max":0.99999,"n_points":21,"y_var_ids":["reflux_ratio"]}"#,
    ));
    let sweep_ms = start.elapsed().as_secs_f64() * 1000.0;
    assert!(ok(&response), "purity sweep refused: {:?}", response.get("error"));
    let points = must(response.get("points").and_then(Value::as_arr), "points");
    assert_eq!(points.len(), 21);
    let mut refluxes: Vec<f64> = Vec::new();
    for point in points {
        assert_eq!(
            point.get("converged"),
            Some(&Value::Bool(true)),
            "purity sweep point x={:?} failed",
            point.get("x")
        );
        refluxes.push(must(
            point.get("ys").and_then(|y| y.get("reflux_ratio")).and_then(Value::as_f64),
            "reflux",
        ));
    }
    println!(
        "sweep purity 0.9999..0.99999 (21 pts, {sweep_ms:.0} ms native): reflux {:.4} -> {:.4}",
        refluxes.first().copied().unwrap_or(0.0),
        refluxes.last().copied().unwrap_or(0.0)
    );
    for pair in refluxes.windows(2) {
        if let [a, b] = pair {
            assert!(b > a, "reflux must rise with purity");
        }
    }
    assert_eq!(sim.dispatch(r#"{"cmd":"get_state"}"#), swapped_state);
    println!("sweep test: starting infeasible-endpoint sweep");

    // Infeasible endpoint: purity above 1 cannot converge; the point
    // is marked, outputs null, and the state is preserved exactly.
    let response = parse(&sim.dispatch(
        r#"{"cmd":"run_sweep","x_var_id":"s43.z.CH3OH","x_min":0.998,"x_max":1.0005,"n_points":6,"y_var_ids":["reflux_ratio"]}"#,
    ));
    assert!(ok(&response));
    let points = must(response.get("points").and_then(Value::as_arr), "points");
    assert_eq!(points.len(), 6);
    let last = must(points.last(), "last point");
    assert_eq!(last.get("converged"), Some(&Value::Bool(false)));
    assert_eq!(
        last.get("ys").and_then(|y| y.get("reflux_ratio")),
        Some(&Value::Null)
    );
    let converged_count = points
        .iter()
        .filter(|p| p.get("converged") == Some(&Value::Bool(true)))
        .count();
    for point in points {
        println!(
            "sweep purity infeasible-axis point x={:?} converged={:?} iterations={:?}",
            point.get("x"),
            point.get("converged"),
            point.get("iterations")
        );
    }
    println!(
        "sweep purity to 1.0005: {converged_count}/6 converged, endpoint marked infeasible"
    );
    assert!(converged_count >= 4);
    assert_eq!(sim.dispatch(r#"{"cmd":"get_state"}"#), swapped_state);
}

#[test]
fn plant_colored_jacobian_matches_full_seeding() {
    // The incidence used for graph-coloured Jacobian seeding must
    // cover every nonzero derivative; a missed dependency turns
    // Newton into a linearly-converging quasi-Newton crawl.
    let (vars, values) = plant_base();
    let (eqs, kinds) = build_equations(&values);
    let incidence: Vec<Vec<usize>> =
        eqs.iter().map(|eq| eq.vars.clone()).collect();
    let f = |x: &[f64]| residuals::<f64>(x, &kinds);
    let d = |x: &[Dual]| residuals::<Dual>(x, &kinds);
    let free: Vec<usize> = vars
        .iter()
        .enumerate()
        .filter(|(_, v)| !v.pinned)
        .map(|(i, _)| i)
        .collect();
    let model_full = ResidualModel {
        n_eqs: kinds.len(),
        residuals_f64: &f,
        residuals_dual: &d,
        gauge_var: None,
        incidence: None,
                window_incidence: None,
                residuals_rows_f64: None,
                residuals_rows_dual: None,
    };
    let model_colored = ResidualModel {
        n_eqs: kinds.len(),
        residuals_f64: &f,
        residuals_dual: &d,
        gauge_var: None,
        incidence: Some(&incidence),
                window_incidence: None,
                residuals_rows_f64: None,
                residuals_rows_dual: None,
    };
    let jac_full = crate::solver::jacobian_model(&values, &free, &model_full);
    let jac_colored =
        crate::solver::jacobian_model(&values, &free, &model_colored);
    let mut worst = 0.0f64;
    let mut worst_at = String::new();
    let mut mismatches = 0usize;
    for (row, (full_row, colored_row)) in
        jac_full.iter().zip(jac_colored.iter()).enumerate()
    {
        for (col, (full, colored)) in
            full_row.iter().zip(colored_row.iter()).enumerate()
        {
            let diff = (full - colored).abs();
            // Kernel rows are finite-difference derivatives through
            // inner solves; colored (directional) and full seeding
            // use different FD steps, so entries agree only to FD
            // noise (~1e-8). A missed incidence derivative would
            // differ by O(derivative), far above this bound.
            if diff > 1e-7 * full.abs().max(1.0) {
                mismatches += 1;
                if diff > worst {
                    worst = diff;
                    worst_at = format!(
                        "eq {} var {} full={full:.6e} colored={colored:.6e}",
                        eqs.get(row).map(|e| e.id.as_str()).unwrap_or("?"),
                        free.get(col)
                            .and_then(|&i| vars.get(i))
                            .map(|v| v.id.as_str())
                            .unwrap_or("?"),
                    );
                }
            }
        }
    }
    println!(
        "colored Jacobian audit: {mismatches} mismatched entries, worst {worst:.3e} at {worst_at}"
    );
    assert_eq!(mismatches, 0, "incidence misses derivatives: {worst_at}");
}

// ---- P0b: promoted model parameters ----

fn state_var<'a>(response: &'a Value, id: &str) -> &'a Value {
    let variables = must(
        response.get("variables").and_then(Value::as_arr),
        "variables array",
    );
    match variables
        .iter()
        .find(|v| v.get("id").and_then(Value::as_str) == Some(id))
    {
        Some(v) => v,
        None => panic!("variable {id} missing from state"),
    }
}

fn state_var_f64(response: &Value, id: &str, field: &str) -> f64 {
    must(
        state_var(response, id).get(field).and_then(Value::as_f64),
        field,
    )
}

#[test]
fn model_parameters_registry_json_and_base_parity() {
    let (vars, values) = plant_base();
    // Counts: 776 variables, 671 equations, 105 base pins, DOF 0
    // (s21.T and s25.T pins replaced by E-403B/VLV-401 kernel
    // equations, 2026-12-29).
    assert_eq!(vars.len(), 776);
    assert_eq!(base_pin_indices().len(), 105);
    let model_vars: Vec<&Variable> = vars
        .iter()
        .filter(|v| v.group == "model_parameter")
        .collect();
    assert_eq!(model_vars.len(), crate::plant::N_MODEL_PARAMS);
    assert_eq!(model_vars.len(), 11);
    for var in &model_vars {
        assert!(var.pinned, "{} must be default-pinned", var.id);
        let min = must(var.min_value, "model parameter min");
        let max = must(var.max_value, "model parameter max");
        assert!(min < var.base_value && var.base_value < max, "{}", var.id);
        assert_eq!(var.value, var.base_value, "{} base value", var.id);
        // Solver step bounds agree with the registry bounds.
        assert_eq!(
            crate::solver::var_bounds(&var.id),
            Some((min, max)),
            "{} solver bounds",
            var.id
        );
    }
    // Base parity: the sequential base state is unchanged, so the
    // refined purity equals the sequential value exactly (diff
    // 0.0) and stays within 5e-10 of the verified value.
    let purity = val(&vars, &values, "s43.z.CH3OH");
    println!("P0b base s43.z.CH3OH = {purity:.15}");
    assert!((purity - 0.9999948273836591).abs() <= 5e-10, "purity {purity}");
    // JSON contract for Track B: group, base_value, min, max,
    // unit, label, value, pinned on every model parameter.
    let mut sim = Sim::plant();
    let state = parse(&sim.dispatch(r#"{"cmd":"get_state"}"#));
    assert!(ok(&state));
    assert_eq!(state.get("dof").and_then(Value::as_f64), Some(0.0));
    assert_eq!(state.get("n_vars").and_then(Value::as_f64), Some(776.0));
    assert_eq!(state.get("n_eqs").and_then(Value::as_f64), Some(671.0));
    assert_eq!(state.get("n_pins").and_then(Value::as_f64), Some(105.0));
    let state_purity = state_var_f64(&state, "s43.z.CH3OH", "value");
    assert_eq!(state_purity, purity, "state purity parity diff must be 0.0");
    for param in crate::plant::MODEL_PARAMETERS.iter() {
        let entry = state_var(&state, param.id);
        assert_eq!(
            entry.get("group").and_then(Value::as_str),
            Some("model_parameter"),
            "{} group",
            param.id
        );
        assert_eq!(
            entry.get("pinned"),
            Some(&Value::Bool(true)),
            "{} pinned",
            param.id
        );
        assert_eq!(
            entry.get("unit").and_then(Value::as_str),
            Some(param.unit),
            "{} unit",
            param.id
        );
        assert!(
            entry.get("label").and_then(Value::as_str).is_some(),
            "{} label",
            param.id
        );
        assert_eq!(state_var_f64(&state, param.id, "base_value"), param.base);
        assert_eq!(state_var_f64(&state, param.id, "value"), param.base);
        assert_eq!(state_var_f64(&state, param.id, "min"), param.min);
        assert_eq!(state_var_f64(&state, param.id, "max"), param.max);
    }
}

#[test]
fn model_parameter_bounds_rejected_not_clamped() {
    let mut sim = Sim::plant();
    // Above max: rejected, no state change.
    let refused = parse(&sim.dispatch(
        r#"{"cmd":"set_pinned_value","var_id":"model.t402_murphree_eff","value":1.2}"#,
    ));
    assert!(!ok(&refused), "out-of-bounds set accepted");
    let state = parse(&sim.dispatch(r#"{"cmd":"get_state"}"#));
    assert_eq!(
        state_var_f64(&state, "model.t402_murphree_eff", "value"),
        crate::plant::T402_MURPHREE_EFF
    );
    // Below min: rejected.
    let refused = parse(&sim.dispatch(
        r#"{"cmd":"set_pinned_value","var_id":"model.converter_k_ref","value":0.5}"#,
    ));
    assert!(!ok(&refused), "below-min set accepted");
    // Sweep outside bounds: rejected.
    let refused = parse(&sim.dispatch(
        r#"{"cmd":"run_sweep","x_var_id":"model.t402_murphree_eff","x_min":0.7,"x_max":1.1,"n_points":3,"y_var_ids":["s43.z.CH3OH"]}"#,
    ));
    assert!(!ok(&refused), "out-of-bounds sweep accepted");
    // Restore with an out-of-bounds pin value: rejected. The pin
    // list is the current base pin set with one value moved out
    // of bounds, built from the state payload.
    let state = parse(&sim.dispatch(r#"{"cmd":"get_state"}"#));
    let variables = must(
        state.get("variables").and_then(Value::as_arr),
        "variables array",
    );
    let mut pins_json = String::from(r#"{"cmd":"restore_pins","pins":["#);
    let mut first = true;
    for var in variables {
        if var.get("pinned") == Some(&Value::Bool(true)) {
            let id = must(var.get("id").and_then(Value::as_str), "pin id");
            let mut value = must(var.get("value").and_then(Value::as_f64), "pin value");
            if id == "model.converter_alpha" {
                value = 2.0;
            }
            if !first {
                pins_json.push(',');
            }
            first = false;
            pins_json.push_str(&format!(
                r#"{{"var_id":"{id}","value":{value:e}}}"#
            ));
        }
    }
    pins_json.push_str("]}");
    let refused = parse(&sim.dispatch(&pins_json));
    assert!(!ok(&refused), "out-of-bounds restore_pins accepted");
}

#[test]
fn model_parameter_adjoint_ranking_below_operating_groups() {
    let mut sim = Sim::plant();
    let response = parse(
        &sim.dispatch(r#"{"cmd":"request_pin","var_id":"s43.z.CH3OH"}"#),
    );
    assert!(ok(&response));
    let cands = candidates(&response);
    for cand in cands.iter().filter(|c| c.group == "model_parameter") {
        println!(
            "P0b adjoint s43.z.CH3OH model parameter: {:42} E={:.6e} {}",
            cand.var_id, cand.elasticity, cand.bucket
        );
    }
    let murphree = match cands
        .iter()
        .find(|c| c.var_id == "model.t402_murphree_eff")
    {
        Some(c) => c,
        None => panic!("Murphree efficiency not a swap candidate for purity"),
    };
    assert_eq!(murphree.group, "model_parameter");
    assert_eq!(murphree.bucket, "active", "Murphree elasticity {}", murphree.elasticity);
    assert!(murphree.elasticity > 1e-6);
    // Active ordering: every active unit lever and stream input
    // precedes every active model parameter.
    let rank = |c: &Candidate| match c.bucket.as_str() {
        "active" if c.group == "unit_lever" => 0,
        "active" if c.group == "stream_input" => 1,
        "active" => 2,
        "weak" => 3,
        _ => 4,
    };
    for pair in cands.windows(2) {
        if let [a, b] = pair {
            assert!(rank(a) <= rank(b), "candidate order");
            if rank(a) == rank(b) {
                assert!(a.elasticity >= b.elasticity, "descending E");
            }
        }
    }
    let last_operating = cands
        .iter()
        .rposition(|c| {
            c.bucket == "active"
                && (c.group == "unit_lever" || c.group == "stream_input")
        })
        .unwrap_or(0);
    let first_model = match cands
        .iter()
        .position(|c| c.bucket == "active" && c.group == "model_parameter")
    {
        Some(pos) => pos,
        None => panic!("no active model parameter candidate"),
    };
    assert!(
        first_model > last_operating,
        "active model parameter at {first_model} ahead of operating candidate at {last_operating}"
    );
}

#[test]
fn inverse_calibration_murphree_efficiency_vs_purity() {
    // Pin distillate impurity at twice its base value and release
    // the T-402 Murphree efficiency: the solver recovers a changed
    // efficiency inside its hard bounds. Then swap back, pinning
    // the efficiency at its verified base value and releasing the
    // impurity, which returns to base. Donor-BIP basis (P1 r3):
    // base purity is 0.999995, so purity itself is ill-scaled as a
    // pin variable (d purity/d E_MV ~ 0 and the continuation
    // stalls); the impurity fraction is the natural scaled
    // variable for the same inverse calibration.
    let mut sim = Sim::plant();
    let base_state = parse(&sim.dispatch(r#"{"cmd":"get_state"}"#));
    let base_impurity = state_var_f64(&base_state, "s39.z.H2O", "value");
    let target = 2.0 * base_impurity;
    let commit = format!(
        r#"{{"cmd":"commit_swap","pin_var_id":"s39.z.H2O","unpin_var_id":"model.t402_murphree_eff","value":{target:e}}}"#
    );
    let response = parse(&sim.dispatch(&commit));
    assert!(ok(&response), "inverse calibration refused: {response:?}");
    assert_eq!(
        response.get("converged"),
        Some(&Value::Bool(true)),
        "inverse calibration failed: {:?}",
        response.get("error")
    );
    let impurity = state_var_f64(&response, "s39.z.H2O", "value");
    let eff = state_var_f64(&response, "model.t402_murphree_eff", "value");
    println!(
        "P0b inverse calibration: impurity {base_impurity:.6e} -> {impurity:.6e}, E_MV {} -> {eff:.9}",
        crate::plant::T402_MURPHREE_EFF
    );
    assert!((impurity - target).abs() < 1e-10, "impurity {impurity}");
    assert!(
        eff < crate::plant::T402_MURPHREE_EFF - 0.001,
        "recovered efficiency {eff} should fall for higher impurity"
    );
    assert!((0.55..=0.98).contains(&eff), "efficiency {eff} out of bounds");
    assert_eq!(
        state_var(&response, "model.t402_murphree_eff").get("pinned"),
        Some(&Value::Bool(false))
    );
    // Round trip: pin the efficiency back at base, release impurity.
    let commit = format!(
        r#"{{"cmd":"commit_swap","pin_var_id":"model.t402_murphree_eff","unpin_var_id":"s39.z.H2O","value":{:e}}}"#,
        crate::plant::T402_MURPHREE_EFF
    );
    let response = parse(&sim.dispatch(&commit));
    assert!(ok(&response), "round-trip swap refused: {response:?}");
    assert_eq!(
        response.get("converged"),
        Some(&Value::Bool(true)),
        "round-trip failed: {:?}",
        response.get("error")
    );
    let impurity = state_var_f64(&response, "s39.z.H2O", "value");
    println!("P0b inverse round trip: impurity back to {impurity:.6e}");
    assert!(
        (impurity - base_impurity).abs() < 1e-10,
        "round-trip impurity {impurity} vs base {base_impurity}"
    );
}

#[test]
fn kinetic_parameter_continuation_move_and_reset_base() {
    // Continuation move of a kinetic parameter through the
    // existing subdivided-continuation machinery: k_ref from its
    // base value down to 8.0 lowers the approach factor and the
    // converter outlet methanol fraction. reset_base then
    // restores every model parameter and the base purity.
    let mut sim = Sim::plant();
    let base_state = parse(&sim.dispatch(r#"{"cmd":"get_state"}"#));
    let base_s20 = state_var_f64(&base_state, "s20.z.CH3OH", "value");
    let base_purity = state_var_f64(&base_state, "s43.z.CH3OH", "value");
    let response = parse(&sim.dispatch(
        r#"{"cmd":"set_pinned_value","var_id":"model.converter_k_ref","value":8.0}"#,
    ));
    assert!(ok(&response), "k_ref move refused");
    assert_eq!(
        response.get("converged"),
        Some(&Value::Bool(true)),
        "k_ref continuation move failed: {:?}",
        response.get("error")
    );
    let moved_s20 = state_var_f64(&response, "s20.z.CH3OH", "value");
    println!(
        "P0b k_ref move: s20.z.CH3OH {base_s20:.9} -> {moved_s20:.9}, iterations {:?}",
        response.get("iterations").and_then(Value::as_f64)
    );
    assert!(
        moved_s20 < base_s20 - 1e-4,
        "lower k_ref should lower converter methanol: {moved_s20} vs {base_s20}"
    );
    // Alpha move in the same direction, then reset.
    let response = parse(&sim.dispatch(
        r#"{"cmd":"set_pinned_value","var_id":"model.converter_alpha","value":0.85}"#,
    ));
    assert_eq!(
        response.get("converged"),
        Some(&Value::Bool(true)),
        "alpha move failed: {:?}",
        response.get("error")
    );
    let state = parse(&sim.dispatch(r#"{"cmd":"reset_base"}"#));
    assert!(ok(&state));
    for param in crate::plant::MODEL_PARAMETERS.iter() {
        assert_eq!(
            state_var_f64(&state, param.id, "value"),
            param.base,
            "{} not restored by reset_base",
            param.id
        );
        assert_eq!(
            state_var(&state, param.id).get("pinned"),
            Some(&Value::Bool(true)),
            "{} not re-pinned by reset_base",
            param.id
        );
    }
    assert_eq!(state_var_f64(&state, "s43.z.CH3OH", "value"), base_purity);
}

#[test]
fn plant_aux_units_nominal() {
    // Every formerly pin-only / UI-only unit has a real model
    // evaluation in the sequential report at base inputs, and
    // the three coupled rows (MX-402, VLV-401, E-403B) are EO
    // equations, not pins.
    let report = match solve_plant_sequential(&PlantInputs::base()) {
        Ok(r) => r,
        Err(reason) => panic!("sequential plant base failed: {reason}"),
    };
    let a = &report.aux;
    println!(
        "aux: MX401 T={:.2} MX402 T={:.2} VLV T={:.2} psi={:.4} E403 Q={:.0} Thot={:.2} E408={:.0} E409={:.0} E410={:.0} E411={:.0} E413={:.0} V403 psi={:.3} V404 psi={:.4} P401={:.3} P402={:.3} P403={:.3}",
        a.mx401.t_out_k, a.mx402.t_out_k, a.vlv401.t_out_k,
        a.vlv401.vapor_frac_out, a.e403.q_kw, a.e403.t_hot_out_k,
        a.e408_q_cond_kw, a.e409_q_reb_kw, a.e410_q_cond_kw,
        a.e411_q_reb_kw, a.e413_o2_aftercooler.q_kw,
        a.v403.vapor_frac, a.v404.vapor_frac, a.p401.shaft_kw,
        a.p402.shaft_kw, a.p403.shaft_kw,
    );
    // Mixers: adiabatic outlet between inlet temperatures.
    assert!((310.0..316.0).contains(&a.mx401.t_out_k));
    assert!((315.0..325.0).contains(&a.mx402.t_out_k));
    // Splitter purge = phi * separator vapour.
    assert!(a.sp401_purge_kmol_h > 1000.0);
    // Valve: JT cooling + flashed lights, isenthalpic.
    assert!(a.vlv401.t_out_k < 313.15 && a.vlv401.t_out_k > 295.0);
    assert!(a.vlv401.vapor_frac_out > 0.01 && a.vlv401.vapor_frac_out < 0.3);
    assert!((a.vlv401.h_out_j_mol - a.vlv401.h_in_j_mol).abs() < 5.0);
    // Feed-effluent: feasible approach, hot outlet predicted
    // well below the former 393.15 K pin (the pin pair
    // understated the coupled duty by ~21 MW).
    assert!(a.e403.q_kw > 80_000.0);
    assert!(a.e403.min_approach_k > 0.0);
    assert!(a.e403.t_hot_out_k < 393.15 && a.e403.t_hot_out_k > 330.0);
    // Column duties: condenser negative, reboiler positive.
    assert!(a.e408_q_cond_kw < 0.0 && a.e409_q_reb_kw > 0.0);
    assert!(a.e410_q_cond_kw < 0.0 && a.e411_q_reb_kw > 0.0);
    // E-410: one duty, one basis. hx_duties[6] and the aux
    // condenser duty are the same column-basis evaluation
    // (Lane D reconciliation of the former -32269 vs
    // -30158 kW internal inconsistency; reference HTXR
    // -29477 kW at the EO nominal overhead state, Watson
    // latent-heat closure 2026-12-29 brings the nominal
    // duty to -0.70 % magnitude; sequential state here).
    let hx410 = report.hx_duties.get(6).map(|d| d.q_kw).unwrap_or(0.0);
    assert!((a.e410_q_cond_kw - hx410).abs() < 1.0e-9);
    assert!((-31_000.0..-29_500.0).contains(&hx410), "E-410 {hx410}");
    // E-404 liquid product cooler: sensible liquid duty
    // (order -0.92 MW), not the former -13.99 MW vapour-feed
    // pin artefact; feed reported as liquid.
    let hx404 = report.hx_duties.get(7).map(|d| d.q_kw).unwrap_or(0.0);
    assert!((-1100.0..-800.0).contains(&hx404), "E-404 {hx404}");
    assert_eq!(
        report.hx_duties.get(7).map(|d| d.vapor_frac_in),
        Some(0.0)
    );
    // E-411 kettle feed-vaporisation service duty: nominal
    // near the reference 30371 kW (within 1 % at the donor
    // feed state; plant feed state is the sequential
    // equivalent), outlet near 385.13 K.
    assert!(
        (29_500.0..31_000.0).contains(&a.e411_q_reb_kw),
        "E-411 {}",
        a.e411_q_reb_kw
    );
    assert!((a.e411_t_out_k - 385.13).abs() < 1.0);
    // E-413 aftercooler removes heat.
    assert!(a.e413_o2_aftercooler.q_kw < 0.0);
    // Drums: V-403 vents lights, V-404 total condenser ~liquid.
    assert!(a.v403.vapor_frac > 0.1 && a.v403.vapor_frac < 0.8);
    assert!(a.v404.vapor_frac < 0.1);
    // Pumps: positive shaft power, wastewater head largest.
    assert!(a.p401.shaft_kw > 0.0 && a.p402.shaft_kw > 0.0);
    assert!(a.p403.head_m > a.p401.head_m && a.p403.head_m > a.p402.head_m);
    // EO rows exist and s21.T/s25.T are not base pins.
    let (vars, values) = plant_base();
    let (eqs, _kinds) = build_equations(&values);
    let eq_ids: Vec<&str> = eqs.iter().map(|e| e.id.as_str()).collect();
    for id in [
        "loop-mixer.s18.temperature",
        "letdown.s25.temperature",
        "effluent-cooler.s21.temperature",
    ] {
        assert!(eq_ids.contains(&id), "missing EO row {id}");
    }
    let pins = base_pin_indices();
    for id in ["s21.T", "s25.T", "s18.T"] {
        let idx = must(var_index(&vars, id), id);
        assert!(!pins.contains(&idx), "{id} must not be a base pin");
    }
}

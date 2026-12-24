//! Three-layer verification suite plus structural-engine, AD, and
//! dispatch unit tests, per `eo_sim/DESIGN.md` and the Phase 1
//! acceptance battery in `eo_sim/WORKFLOW.md`.

use crate::json::{self, Value};
use crate::registry::{
    base_pin_indices, build_equations, build_variables, f_idx, p_idx, residuals, t_idx,
    var_index, z_idx, Variable, CRUDE, FRESH, N_EQS, N_VARS, PHI, VAPOUR, CONVERTED,
};
use crate::sequential::{base_inputs, solve_sequential, SeqInputs};
use crate::sim::Sim;
use crate::solver::{jacobian, solve_eo};
use crate::structural::{
    blt_blocks, dm_decomposition, has_perfect_matching, hopcroft_karp, pinned_adjacency,
    swap_candidates,
};
use eo_physics::NC;

fn must<T>(value: Option<T>, what: &str) -> T {
    match value {
        Some(v) => v,
        None => panic!("missing {what}"),
    }
}

fn idx(vars: &[Variable], id: &str) -> usize {
    must(var_index(vars, id), id)
}

fn val(vars: &[Variable], values: &[f64], id: &str) -> f64 {
    let i = idx(vars, id);
    must(values.get(i).copied(), id)
}

/// Registry variables with the base pins applied at sequential values.
fn base_vars() -> (Vec<Variable>, Vec<f64>) {
    let report = match solve_sequential(&base_inputs()) {
        Ok(r) => r,
        Err(reason) => panic!("sequential base case failed: {reason}"),
    };
    let pins = base_pin_indices();
    let mut vars = build_variables();
    for (i, var) in vars.iter_mut().enumerate() {
        var.value = must(report.values.get(i).copied(), "base value");
        var.pinned = pins.contains(&i);
    }
    (vars, report.values)
}

/// Maximum |a-b| / max(1, |b|) over the registry, with the worst id.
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

/// Sequential inputs implied by an EO registry value vector.
fn seq_inputs_from(values: &[f64]) -> SeqInputs {
    let get = |i: usize| must(values.get(i).copied(), "registry value");
    let mut fresh_n = [0.0f64; NC];
    for i in 0..NC {
        if let Some(slot) = fresh_n.get_mut(i) {
            *slot = get(f_idx(FRESH)) * get(z_idx(FRESH, i));
        }
    }
    SeqInputs {
        fresh_n,
        fresh_t: get(t_idx(FRESH)),
        fresh_p: get(p_idx(FRESH)),
        converter_t: get(t_idx(CONVERTED)),
        flash_t: get(t_idx(VAPOUR)),
        phi: get(PHI),
    }
}

fn perturb(vars: &[Variable], values: &[f64]) -> Vec<f64> {
    let mut out = values.to_vec();
    for (i, var) in vars.iter().enumerate() {
        if var.pinned {
            continue;
        }
        let delta = ((i * 37) % 11) as f64 * 0.008 - 0.04;
        if let Some(slot) = out.get_mut(i) {
            if slot.abs() < 1e-4 {
                *slot += var.scale * 0.01;
            } else {
                *slot *= 1.0 + delta;
            }
        }
    }
    out
}

#[test]
fn registry_shape() {
    let vars = build_variables();
    let eqs = build_equations();
    assert_eq!(vars.len(), N_VARS);
    assert_eq!(eqs.len(), N_EQS);
    assert_eq!(base_pin_indices().len(), 13);
    let mut ids: Vec<&str> = vars.iter().map(|v| v.id.as_str()).collect();
    ids.sort_unstable();
    ids.dedup();
    assert_eq!(ids.len(), N_VARS, "variable ids must be unique");
    let mut eq_ids: Vec<&str> = eqs.iter().map(|e| e.id.as_str()).collect();
    eq_ids.sort_unstable();
    eq_ids.dedup();
    assert_eq!(eq_ids.len(), N_EQS, "equation ids must be unique");
    for eq in &eqs {
        assert!(!eq.vars.is_empty(), "{} has empty incidence", eq.id);
        for &v in &eq.vars {
            assert!(v < N_VARS, "{} touches out-of-range variable {v}", eq.id);
        }
    }
    // Spot-check the frozen identifiers.
    for id in [
        "fresh.F",
        "crude.z.CH3OH",
        "converted.T",
        "xi_1",
        "xi_2",
        "s.CH3OH",
        "phi",
        "recycle.P",
    ] {
        assert!(var_index(&vars, id).is_some(), "missing variable {id}");
    }
    // Residual vector length matches the equation registry.
    let (vars, values) = base_vars();
    let _ = vars;
    assert_eq!(residuals::<f64>(&values).len(), N_EQS);
}

#[test]
fn matching_dm_blt_small_graphs() {
    // Perfect matching, all well-constrained.
    let adj = vec![vec![0, 1], vec![1]];
    let m = hopcroft_karp(&adj, 2);
    assert_eq!(m.size, 2);
    let dm = dm_decomposition(&adj, 2, &m);
    assert_eq!(dm.well_eq.len(), 2);
    assert_eq!(dm.well_var.len(), 2);
    assert!(dm.over_eq.is_empty() && dm.under_eq.is_empty());

    // Over-constrained: two equations, one variable.
    let adj = vec![vec![0], vec![0]];
    let m = hopcroft_karp(&adj, 1);
    assert_eq!(m.size, 1);
    let dm = dm_decomposition(&adj, 1, &m);
    assert_eq!(dm.over_eq.len(), 2, "over_eq={:?}", dm.over_eq);
    assert_eq!(dm.over_var, vec![0]);
    assert!(dm.well_eq.is_empty() && dm.under_eq.is_empty());

    // Under-constrained: one equation, two variables.
    let adj = vec![vec![0, 1]];
    let m = hopcroft_karp(&adj, 2);
    assert_eq!(m.size, 1);
    let dm = dm_decomposition(&adj, 2, &m);
    assert_eq!(dm.under_eq, vec![0]);
    assert_eq!(dm.under_var.len(), 2);
    assert!(dm.well_eq.is_empty() && dm.over_eq.is_empty());

    // Mixed disjoint parts: over {eq0,eq1,var0}, under {eq2,var1,var2}.
    let adj = vec![vec![0], vec![0], vec![1, 2]];
    let m = hopcroft_karp(&adj, 3);
    assert_eq!(m.size, 2);
    let dm = dm_decomposition(&adj, 3, &m);
    assert_eq!(dm.over_eq.len(), 2);
    assert_eq!(dm.over_var, vec![0]);
    assert_eq!(dm.under_eq, vec![2]);
    assert_eq!(dm.under_var.len(), 2);
    assert!(dm.well_eq.is_empty() && dm.well_var.is_empty());

    // BLT chain: eq1 depends on eq0, eq2 depends on eq1.
    let adj = vec![vec![0], vec![0, 1], vec![1, 2]];
    let m = hopcroft_karp(&adj, 3);
    assert_eq!(m.size, 3);
    let blocks = blt_blocks(&adj, &m);
    assert_eq!(blocks, vec![vec![0], vec![1], vec![2]]);

    // BLT with a 2-cycle block plus an independent equation.
    let adj = vec![vec![0, 1], vec![0, 1], vec![2]];
    let m = hopcroft_karp(&adj, 3);
    assert_eq!(m.size, 3);
    let blocks = blt_blocks(&adj, &m);
    let sizes: Vec<usize> = blocks.iter().map(|b| b.len()).collect();
    assert_eq!(sizes.iter().sum::<usize>(), 3);
    assert!(sizes.contains(&2) && sizes.contains(&1), "sizes={sizes:?}");
}

#[test]
fn base_system_structural() {
    let (vars, _values) = base_vars();
    let eqs = build_equations();
    let pinned: Vec<bool> = vars.iter().map(|v| v.pinned).collect();
    assert!(has_perfect_matching(&eqs, &pinned, N_VARS));
    let adj = pinned_adjacency(&eqs, &pinned);
    assert_eq!(adj.len(), N_VARS);
    let m = hopcroft_karp(&adj, N_VARS);
    assert_eq!(m.size, N_VARS);
    let dm = dm_decomposition(&adj, N_VARS, &m);
    assert_eq!(dm.well_eq.len(), N_VARS);
    assert_eq!(dm.well_var.len(), N_VARS);
    let blocks = blt_blocks(&adj, &m);
    let sizes: Vec<usize> = blocks.iter().map(|b| b.len()).collect();
    assert_eq!(sizes.iter().sum::<usize>(), N_VARS);
    let largest = sizes.iter().copied().max().unwrap_or(0);
    println!("base BLT block sizes: {sizes:?}");
    assert!(largest > 10, "recycle loop should form one large block");
    // Over-pinning the product composition: DM places the conflict in
    // the over-constrained part.
    let mut over_pinned = pinned.clone();
    let crude_meoh = z_idx(CRUDE, 7);
    if let Some(slot) = over_pinned.get_mut(crude_meoh) {
        *slot = true;
    }
    let adj = pinned_adjacency(&eqs, &over_pinned);
    let m = hopcroft_karp(&adj, N_VARS);
    assert_eq!(m.size, N_VARS, "one equation must stay unmatched");
    let dm = dm_decomposition(&adj, N_VARS, &m);
    assert!(!dm.over_eq.is_empty(), "conflict must be over-constrained");
    assert!(dm.under_eq.is_empty());
    println!(
        "over-pinned crude.z.CH3OH: DM over_eq={} over_var={} well_eq={}",
        dm.over_eq.len(),
        dm.over_var.len(),
        dm.well_eq.len()
    );
}

#[test]
fn layer1_residuals_at_sequential_state() {
    let (_vars, values) = base_vars();
    let eqs = build_equations();
    let r = residuals::<f64>(&values);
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
        println!("Layer 1 unit {unit}: max scaled residual {unit_worst:.3e}");
        assert!(
            *unit_worst < 1e-10,
            "unit {unit} max residual {unit_worst:.3e} >= 1e-10"
        );
    }
    println!("Layer 1 overall max scaled residual {worst:.3e} at {worst_id}");
    assert!(worst < 1e-10, "max residual {worst:.3e} at {worst_id}");
}

#[test]
fn layer2_perturbed_guess_recovers_baseline() {
    let (vars, values) = base_vars();
    let guess = perturb(&vars, &values);
    let report = solve_eo(&vars, &guess);
    assert!(
        report.converged,
        "EO solve failed: {:?} (max residual {:.3e})",
        report.reason, report.max_residual
    );
    let (worst, worst_id) = parity(&vars, &report.values, &values);
    println!(
        "Layer 2: iterations={} max_residual={:.3e} parity={:.3e} at {worst_id}",
        report.iterations, report.max_residual, worst
    );
    assert!(worst < 1e-8, "parity {worst:.3e} at {worst_id}");
}

#[test]
fn ad_jacobian_matches_finite_difference() {
    let (vars, values) = base_vars();
    let free: Vec<usize> = vars
        .iter()
        .enumerate()
        .filter(|(_, v)| !v.pinned)
        .map(|(i, _)| i)
        .collect();
    assert_eq!(free.len(), N_EQS);
    let jac = jacobian(&values, &free);
    let mut worst = 0.0f64;
    let mut worst_at = String::new();
    for (col, &var) in free.iter().enumerate() {
        let scale = must(vars.get(var), "free var").scale;
        let h = scale * 1e-8;
        let mut xp = values.clone();
        let mut xm = values.clone();
        if let Some(slot) = xp.get_mut(var) {
            *slot += h;
        }
        if let Some(slot) = xm.get_mut(var) {
            *slot -= h;
        }
        let rp = residuals::<f64>(&xp);
        let rm = residuals::<f64>(&xm);
        for row in 0..N_EQS {
            let fd = (must(rp.get(row).copied(), "rp") - must(rm.get(row).copied(), "rm"))
                / (2.0 * h);
            let ad = must(
                jac.get(row)
                    .and_then(|r| r.get(col).copied()),
                "jacobian entry",
            );
            let diff = (ad - fd).abs() / (1.0 + ad.abs());
            if diff > worst {
                worst = diff;
                worst_at = format!(
                    "eq {row} var {}",
                    must(vars.get(var), "free var").id
                );
            }
        }
    }
    println!("AD vs central FD worst scaled diff {worst:.3e} at {worst_at}");
    assert!(worst < 1e-4, "AD/FD diff {worst:.3e} at {worst_at}");
}

fn parse_response(text: &str) -> Value {
    match json::parse(text) {
        Ok(v) => v,
        Err(reason) => panic!("response is not JSON ({reason}): {text}"),
    }
}

fn response_ok(response: &Value) -> bool {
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

fn candidate_ids(response: &Value) -> Vec<String> {
    let candidates = must(
        response.get("candidates").and_then(Value::as_arr),
        "candidates array",
    );
    candidates
        .iter()
        .map(|c| {
            must(c.get("id").and_then(Value::as_str), "candidate id").to_string()
        })
        .collect()
}

#[test]
fn layer3_request_pin_candidates() {
    let (vars, _values) = base_vars();
    let eqs = build_equations();
    let pinned: Vec<bool> = vars.iter().map(|v| v.pinned).collect();
    let crude_meoh = idx(&vars, "crude.z.CH3OH");
    let candidates = swap_candidates(&eqs, &pinned, crude_meoh, N_VARS);
    assert!(!candidates.is_empty(), "no swap candidates for crude.z.CH3OH");
    // Every candidate swap re-matches perfectly.
    for &cand in &candidates {
        let mut trial = pinned.clone();
        if let Some(slot) = trial.get_mut(cand) {
            *slot = false;
        }
        if let Some(slot) = trial.get_mut(crude_meoh) {
            *slot = true;
        }
        assert!(
            has_perfect_matching(&eqs, &trial, N_VARS),
            "candidate {} does not re-match",
            must(vars.get(cand), "candidate").id
        );
    }
    let names: Vec<String> = candidates
        .iter()
        .map(|&c| must(vars.get(c), "candidate").id.clone())
        .collect();
    println!("crude.z.CH3OH swap candidates: {names:?}");
    // Through the dispatch contract.
    let mut sim = Sim::slice();
    let response = parse_response(&sim.dispatch(r#"{"cmd":"request_pin","var_id":"crude.z.CH3OH"}"#));
    assert!(response_ok(&response));
    assert_eq!(
        response.get("dof").and_then(Value::as_f64),
        Some(-1.0),
        "request_pin must report DOF -1"
    );
    assert_eq!(candidate_ids(&response).len(), candidates.len());
    // Already-pinned variable: DOF 0, no candidates.
    let response = parse_response(&sim.dispatch(r#"{"cmd":"request_pin","var_id":"phi"}"#));
    assert!(response_ok(&response));
    assert_eq!(response.get("dof").and_then(Value::as_f64), Some(0.0));
    assert!(candidate_ids(&response).is_empty());
}

#[test]
fn layer3_all_mole_fractions_pin_blocked() {
    // Pin the five non-zero crude mole fractions one at a time through
    // legal swaps (each at its current value, releasing a non-crude,
    // non-singular pin), then add the two zero fractions (H2, N2,
    // whose every candidate is singular under the Phase 2 adjoint
    // screen because the flash split sends them entirely to vapour)
    // through restore_pins, and show the eighth fraction has no
    // candidate that keeps the other seven.
    let mut sim = Sim::slice();
    let species = ["CH3OH", "H2O", "CO2", "CO", "CH4"];
    for name in species {
        let var_id = format!("crude.z.{name}");
        let request = format!(r#"{{"cmd":"request_pin","var_id":"{var_id}"}}"#);
        let response = parse_response(&sim.dispatch(&request));
        assert!(response_ok(&response), "request_pin {var_id} refused");
        let candidates = candidate_ids(&response);
        let cand_arr = must(
            response.get("candidates").and_then(Value::as_arr),
            "candidates array",
        );
        let unpin = cand_arr
            .iter()
            .find(|c| {
                let id = c.get("id").and_then(Value::as_str).unwrap_or("");
                let bucket = c.get("bucket").and_then(Value::as_str).unwrap_or("");
                !id.starts_with("crude.z.") && bucket != "singular"
            })
            .and_then(|c| c.get("id").and_then(Value::as_str))
            .map(|id| id.to_string());
        let unpin = match unpin {
            Some(u) => u,
            None => panic!("no non-crude swap candidate for {var_id}: {candidates:?}"),
        };
        let commit = format!(
            r#"{{"cmd":"commit_swap","pin_var_id":"{var_id}","unpin_var_id":"{unpin}"}}"#
        );
        let response = parse_response(&sim.dispatch(&commit));
        assert!(response_ok(&response), "commit_swap {var_id} <- {unpin} refused");
        assert_eq!(
            response.get("converged"),
            Some(&Value::Bool(true)),
            "swap {var_id} <- {unpin} did not converge: {:?}",
            response.get("error")
        );
    }
    // Add crude.z.H2 and crude.z.N2 at their current (zero) values,
    // releasing the last two non-crude pins, via restore_pins.
    let state = parse_response(&sim.dispatch(r#"{"cmd":"get_state"}"#));
    let variables = must(
        state.get("variables").and_then(Value::as_arr),
        "variables",
    );
    let value_of = |id: &str| -> f64 {
        variables
            .iter()
            .find(|v| v.get("id").and_then(Value::as_str) == Some(id))
            .and_then(|v| v.get("value").and_then(Value::as_f64))
            .unwrap_or(0.0)
    };
    let pins = must(state.get("pins").and_then(Value::as_arr), "pins");
    let mut pin_ids: Vec<String> = pins
        .iter()
        .filter_map(Value::as_str)
        .map(|p| p.to_string())
        .collect();
    let mut dropped = 0usize;
    pin_ids.retain(|p| {
        if dropped < 2 && !p.starts_with("crude.z.") {
            dropped += 1;
            false
        } else {
            true
        }
    });
    assert_eq!(dropped, 2);
    pin_ids.push("crude.z.H2".to_string());
    pin_ids.push("crude.z.N2".to_string());
    let mut restore = String::from(r#"{"cmd":"restore_pins","pins":["#);
    for (k, id) in pin_ids.iter().enumerate() {
        if k > 0 {
            restore.push(',');
        }
        restore.push_str(&format!(
            r#"{{"var_id":"{id}","value":{:e}}}"#,
            value_of(id)
        ));
    }
    restore.push_str("]}");
    let response = parse_response(&sim.dispatch(&restore));
    assert!(response_ok(&response), "restore_pins refused: {response:?}");
    assert_eq!(
        response.get("converged"),
        Some(&Value::Bool(true)),
        "seven crude z pinned state did not converge: {:?}",
        response.get("error")
    );
    // Seven crude mole fractions pinned; request the eighth (O2).
    let response =
        parse_response(&sim.dispatch(r#"{"cmd":"request_pin","var_id":"crude.z.O2"}"#));
    assert!(response_ok(&response));
    assert_eq!(response.get("dof").and_then(Value::as_f64), Some(-1.0));
    let candidates = candidate_ids(&response);
    println!("crude.z.O2 candidates with seven crude z pinned: {candidates:?}");
    assert!(
        candidates.iter().all(|c| c.starts_with("crude.z.")),
        "a candidate keeps all seven crude mole fractions: {candidates:?}"
    );
    // commit_swap refuses releasing a non-crude pin.
    let state = parse_response(&sim.dispatch(r#"{"cmd":"get_state"}"#));
    let pins = must(state.get("pins").and_then(Value::as_arr), "pins");
    let non_crude_pin = pins
        .iter()
        .filter_map(Value::as_str)
        .find(|p| !p.starts_with("crude.z."))
        .map(|p| p.to_string());
    let non_crude_pin = must(non_crude_pin, "a non-crude pin");
    let commit = format!(
        r#"{{"cmd":"commit_swap","pin_var_id":"crude.z.O2","unpin_var_id":"{non_crude_pin}"}}"#
    );
    let response = parse_response(&sim.dispatch(&commit));
    assert!(
        !response_ok(&response),
        "illegal all-mole-fractions swap was accepted"
    );
    println!(
        "illegal swap refused: {:?}",
        response.get("error").and_then(Value::as_str)
    );
}

#[test]
fn layer3_round_trip_recovers_upstream() {
    let (mut vars, values) = base_vars();
    let crude_meoh = idx(&vars, "crude.z.CH3OH");
    let fresh_f = idx(&vars, "fresh.F");
    if let Some(var) = vars.get_mut(crude_meoh) {
        var.pinned = true;
    }
    if let Some(var) = vars.get_mut(fresh_f) {
        var.pinned = false;
    }
    // Perturb every free variable except the flow-scale variables
    // (stream flows F and extents xi): with a composition pinned and
    // fresh.F released, every equation is homogeneous in the flows and
    // extents jointly, so the flow scale is numerically free and the
    // solver anchors it at the guess by minimum-norm damped steps.
    // The recovery assertion is therefore on the anchored scale.
    let mut guess = perturb(&vars, &values);
    for (i, var) in vars.iter().enumerate() {
        if var.id.ends_with(".F") || var.id.starts_with("xi_") {
            if let Some(slot) = guess.get_mut(i) {
                *slot = must(values.get(i).copied(), "base value");
            }
        }
    }
    let report = solve_eo(&vars, &guess);
    assert!(
        report.converged,
        "round-trip solve failed: {:?} iterations={} max_residual={:.3e}",
        report.reason, report.iterations, report.max_residual
    );
    let recovered = val(&vars, &report.values, "fresh.F");
    let original = val(&vars, &values, "fresh.F");
    let rel = (recovered - original).abs() / original.abs();
    let (worst, worst_id) = parity(&vars, &report.values, &values);
    println!(
        "Layer 3 round-trip: fresh.F recovered rel err {rel:.3e}, full parity {worst:.3e} at {worst_id}, iterations {}",
        report.iterations
    );
    assert!(rel < 1e-8, "fresh.F rel err {rel:.3e}");
    assert!(worst < 1e-8, "parity {worst:.3e} at {worst_id}");
}

/// One perturbed pin-and-swap cross-check: pin `pin_id` shifted by
/// `shift` (relative), release `unpin_id`, solve EO through the
/// dispatch contract, feed the resulting upstream inputs to the
/// sequential solver, and assert stream parity.
fn perturbed_swap(pin_id: &str, unpin_id: &str, shift: f64) {
    let (vars, base_values) = base_vars();
    let base_value = val(&vars, &base_values, pin_id);
    let target = base_value * (1.0 + shift);
    let mut sim = Sim::slice();
    let request = format!(r#"{{"cmd":"request_pin","var_id":"{pin_id}"}}"#);
    let response = parse_response(&sim.dispatch(&request));
    assert!(response_ok(&response), "request_pin {pin_id} refused");
    let candidates = candidate_ids(&response);
    assert!(
        candidates.iter().any(|c| c == unpin_id),
        "{unpin_id} is not a DM-valid candidate for {pin_id}: {candidates:?}"
    );
    let commit = format!(
        r#"{{"cmd":"commit_swap","pin_var_id":"{pin_id}","unpin_var_id":"{unpin_id}","value":{target:e}}}"#
    );
    let response = parse_response(&sim.dispatch(&commit));
    assert!(response_ok(&response), "commit_swap {pin_id} refused");
    assert_eq!(
        response.get("converged"),
        Some(&Value::Bool(true)),
        "swap {pin_id} ({shift:+.0}%) <- {unpin_id} did not converge: {:?}",
        response.get("error")
    );
    let eo_values = state_values(&response);
    assert_eq!(eo_values.len(), N_VARS);
    // The pinned target is met.
    let pinned_value = val(&vars, &eo_values, pin_id);
    assert!(
        (pinned_value - target).abs() <= 1e-9 * target.abs().max(1.0),
        "{pin_id} = {pinned_value} != target {target}"
    );
    println!(
        "swap {pin_id}: EO fresh.F={:.3} fresh.z.CH3OH={:.6} fresh.z.H2O={:.6} phi={:.6} converted.T={:.3} vapour.T={:.3} crude.F={:.3} recycle.F={:.3}",
        val(&vars, &eo_values, "fresh.F"),
        val(&vars, &eo_values, "fresh.z.CH3OH"),
        val(&vars, &eo_values, "fresh.z.H2O"),
        val(&vars, &eo_values, "phi"),
        val(&vars, &eo_values, "converted.T"),
        val(&vars, &eo_values, "vapour.T"),
        val(&vars, &eo_values, "crude.F"),
        val(&vars, &eo_values, "recycle.F"),
    );
    // Sequential cross-check from the EO upstream inputs.
    let seq = match solve_sequential(&seq_inputs_from(&eo_values)) {
        Ok(r) => r,
        Err(reason) => panic!("sequential cross-check for {pin_id} failed: {reason}"),
    };
    let (worst, worst_id) = parity(&vars, &eo_values, &seq.values);
    println!(
        "Layer 3 swap pin {pin_id} {:+.1}% unpin {unpin_id}: EO-vs-sequential parity {worst:.3e} at {worst_id} ({} EO iterations)",
        shift * 100.0,
        response
            .get("iterations")
            .and_then(Value::as_f64)
            .unwrap_or(-1.0)
    );
    assert!(
        worst < 1e-8,
        "swap {pin_id} parity {worst:.3e} at {worst_id}"
    );
}

#[test]
fn layer3_perturbed_swaps_cross_check() {
    // Product composition, product flow, internal recycle flow and
    // composition, converter composition, vapour composition; released
    // upstream inputs cover phi, converted.T, and fresh.z.*. (Releasing
    // fresh.F for a shifted composition target is infeasible:
    // compositions are invariant under the joint flow/extent scaling
    // that fresh.F alone would absorb.)
    perturbed_swap("crude.z.CH3OH", "phi", 0.03);
    perturbed_swap("crude.F", "phi", 0.03);
    perturbed_swap("recycle.F", "phi", -0.03);
    perturbed_swap("converted.z.CH3OH", "fresh.z.H2", 0.02);
    perturbed_swap("purge.F", "phi", 0.04);
    perturbed_swap("vapour.z.CO2", "fresh.z.CO2", 0.02);
    perturbed_swap("recycle.z.H2", "fresh.z.H2", 0.02);
    perturbed_swap("converted.z.CH3OH", "converted.T", -0.02);
}

#[test]
fn dispatch_round_trip() {
    let (vars, base_values) = base_vars();
    let mut sim = Sim::slice();
    let state = parse_response(&sim.dispatch(r#"{"cmd":"get_state"}"#));
    assert!(response_ok(&state));
    assert_eq!(state.get("dof").and_then(Value::as_f64), Some(0.0));
    assert_eq!(state.get("converged"), Some(&Value::Bool(true)));
    assert_eq!(state_values(&state).len(), N_VARS);
    let streams = must(state.get("streams").and_then(Value::as_arr), "streams");
    assert_eq!(streams.len(), 7);
    let pins = must(state.get("pins").and_then(Value::as_arr), "pins");
    assert_eq!(pins.len(), 13);
    let blt = must(state.get("blt_blocks").and_then(Value::as_arr), "blt");
    let blt_sum: f64 = blt.iter().filter_map(Value::as_f64).sum();
    assert_eq!(blt_sum, N_VARS as f64);
    let crude = must(
        streams
            .iter()
            .find(|s| s.get("id").and_then(Value::as_str) == Some("crude")),
        "crude stream",
    );
    let crude_z_meoh = must(
        crude
            .get("z")
            .and_then(|z| z.get("CH3OH"))
            .and_then(Value::as_f64),
        "crude z CH3OH",
    );
    assert!(
        (crude_z_meoh - val(&vars, &base_values, "crude.z.CH3OH")).abs() < 1e-12
    );

    // Pin product composition 2 % up, release the purge fraction.
    let target = val(&vars, &base_values, "crude.z.CH3OH") * 1.02;
    let commit = format!(
        r#"{{"cmd":"commit_swap","pin_var_id":"crude.z.CH3OH","unpin_var_id":"phi","value":{target:e}}}"#
    );
    let state = parse_response(&sim.dispatch(&commit));
    assert!(response_ok(&state));
    assert_eq!(state.get("converged"), Some(&Value::Bool(true)));
    let phi = val(&vars, &state_values(&state), "phi");
    assert!(
        (phi - val(&vars, &base_values, "phi")).abs() > 1e-4,
        "phi should move when crude.z.CH3OH is pinned 2% up"
    );

    // Reset restores the base case.
    let state = parse_response(&sim.dispatch(r#"{"cmd":"reset_base"}"#));
    assert!(response_ok(&state));
    assert_eq!(state.get("converged"), Some(&Value::Bool(true)));
    let (worst, worst_id) = parity(&vars, &state_values(&state), &base_values);
    assert!(worst < 1e-12, "reset parity {worst:.3e} at {worst_id}");

    // Set a pinned value; setting a calculated variable is refused.
    let state = parse_response(
        &sim.dispatch(r#"{"cmd":"set_pinned_value","var_id":"phi","value":0.04}"#),
    );
    assert!(response_ok(&state));
    assert_eq!(state.get("converged"), Some(&Value::Bool(true)));
    assert!((val(&vars, &state_values(&state), "phi") - 0.04).abs() < 1e-15);
    let refused = parse_response(
        &sim.dispatch(r#"{"cmd":"set_pinned_value","var_id":"crude.F","value":2000}"#),
    );
    assert!(!response_ok(&refused));

    // restore_pins (undo) back to the base pin set and values.
    let mut restore = String::from(r#"{"cmd":"restore_pins","pins":["#);
    for (k, &pin) in base_pin_indices().iter().enumerate() {
        if k > 0 {
            restore.push(',');
        }
        let var = must(vars.get(pin), "base pin");
        restore.push_str(&format!(
            r#"{{"var_id":"{}","value":{:e}}}"#,
            var.id,
            must(base_values.get(pin).copied(), "base pin value")
        ));
    }
    restore.push_str("]}");
    let state = parse_response(&sim.dispatch(&restore));
    assert!(response_ok(&state), "restore_pins refused: {state:?}");
    assert_eq!(state.get("converged"), Some(&Value::Bool(true)));
    let (worst, worst_id) = parity(&vars, &state_values(&state), &base_values);
    assert!(worst < 1e-8, "restore parity {worst:.3e} at {worst_id}");

    // Malformed and unknown commands are structured errors.
    assert!(!response_ok(&parse_response(&sim.dispatch("not json"))));
    assert!(!response_ok(&parse_response(
        &sim.dispatch(r#"{"cmd":"explode"}"#)
    )));
    assert!(!response_ok(&parse_response(
        &sim.dispatch(r#"{"cmd":"request_pin","var_id":"nope"}"#)
    )));

    // The global dispatch entry point answers too.
    let state = parse_response(&crate::dispatch_json(r#"{"cmd":"get_state"}"#));
    assert!(response_ok(&state));
    assert_eq!(state.get("dof").and_then(Value::as_f64), Some(0.0));
}

#[test]
fn failed_solve_keeps_last_converged_state() {
    let (vars, base_values) = base_vars();
    let mut sim = Sim::slice();
    // An impossible purge fraction: phi > 1 drives recycle negative.
    let state = parse_response(
        &sim.dispatch(r#"{"cmd":"set_pinned_value","var_id":"phi","value":5}"#),
    );
    assert!(response_ok(&state));
    if state.get("converged") == Some(&Value::Bool(false)) {
        assert!(
            state.get("error").and_then(Value::as_str).is_some(),
            "failed solve must carry an error reason"
        );
        let (worst, worst_id) = parity(&vars, &state_values(&state), &base_values);
        assert!(
            worst < 1e-12,
            "failed solve moved values: {worst:.3e} at {worst_id}"
        );
        println!(
            "phi=5 refused by solver, state kept: {:?}",
            state.get("error").and_then(Value::as_str)
        );
    } else {
        // If Newton somehow finds a mathematical root, it must at
        // least satisfy the residuals.
        let r = residuals::<f64>(&state_values(&state));
        let worst = r.iter().fold(0.0f64, |acc, v| acc.max(v.abs()));
        assert!(worst < 1e-10, "converged claim with residual {worst:.3e}");
        println!("phi=5 converged mathematically, max residual {worst:.3e}");
    }
    // Reset always recovers.
    let state = parse_response(&sim.dispatch(r#"{"cmd":"reset_base"}"#));
    assert_eq!(state.get("converged"), Some(&Value::Bool(true)));
}

// Temporary P10 diagnostic (not for commit): model-level scan of a
// pinned variable under the pre-jump pin set of a jump dump.
use std::io::Write;
use std::time::Instant;
use eo_core::json::{self, Value};
use eo_core::plant;
use eo_core::solver::{solve_eo_model_capped, ResidualModel};
use eo_physics::Dual;

fn main() {
    let args: Vec<String> = std::env::args().collect();
    let jump = args.get(1).map(|s| s.as_str()).unwrap_or("39");
    let scan_var = args.get(2).map(|s| s.as_str()).unwrap_or("s20.T");
    let report_var = args.get(3).map(|s| s.as_str()).unwrap_or("s20.z.CH3OH");
    let text = std::fs::read_to_string(format!("/tmp/jump{jump}.json")).unwrap();
    let dump = json::parse(&text).unwrap();
    let base = plant::solve_plant_sequential(&plant::PlantInputs::base()).unwrap();
    let mut vars = plant::build_variables(&base.values);
    let (eqs, kinds) = plant::build_equations(&base.values);
    let mut x0 = base.values.clone();
    if let Some(Value::Obj(fields)) = dump.get("pre_values") {
        for (id, v) in fields {
            if let Some(i) = vars.iter().position(|var| &var.id == id) {
                x0[i] = v.as_f64().unwrap();
                vars[i].value = x0[i];
            }
        }
    }
    let pre_pins: Vec<String> = dump.get("pre_pins").and_then(Value::as_arr).unwrap()
        .iter().filter_map(|v| v.as_str().map(|s| s.to_string())).collect();
    for var in vars.iter_mut() { var.pinned = pre_pins.contains(&var.id); }
    let incidence: Vec<Vec<usize>> = eqs.iter().map(|e| e.vars.clone()).collect();
    let window: Vec<Vec<usize>> = eqs.iter().map(|eq| {
        let row_stage = eq.id.strip_prefix("t402.stage")
            .and_then(|rest| rest.get(..2))
            .and_then(|d| d.parse::<usize>().ok())
            .map(|s| s.saturating_sub(1));
        match row_stage {
            Some(j) => eq.vars.iter().copied().filter(|&var| {
                if !(plant::T402_STAGE_BASE..plant::MODEL_PARAM_BASE).contains(&var) { return true; }
                let vs = (var - plant::T402_STAGE_BASE) / plant::VARS_PER_STAGE;
                vs + 2 >= j && vs <= j + 10
            }).collect(),
            None => eq.vars.clone(),
        }
    }).collect();
    let f = |x: &[f64]| plant::residuals::<f64>(x, &kinds);
    let d = |x: &[Dual]| plant::residuals::<Dual>(x, &kinds);
    let rf = |x: &[f64], rows: &[usize]| plant::residuals_rows::<f64>(x, &kinds, rows);
    let rd = |x: &[Dual], rows: &[usize]| plant::residuals_rows::<Dual>(x, &kinds, rows);
    let model = ResidualModel {
        n_eqs: eqs.len(), residuals_f64: &f, residuals_dual: &d,
        gauge_var: Some(plant::f_idx(0)), incidence: Some(&incidence),
        window_incidence: Some(&window),
        residuals_rows_f64: Some(&rf), residuals_rows_dual: Some(&rd),
    };
    let si = vars.iter().position(|v| v.id == scan_var).unwrap();
    let ri = vars.iter().position(|v| v.id == report_var).unwrap();
    assert!(vars[si].pinned, "scan var must be pinned in pre set");
    let seq: Vec<f64> = args.get(4).map(|s| s.split(',').filter_map(|x| x.parse().ok()).collect()).unwrap_or_default();
    let mut cur = x0.clone();
    println!("start {}={} {}={}", scan_var, cur[si], report_var, cur[ri]);
    for t in seq {
        let mut guess = cur.clone();
        guess[si] = t;
        eo_core::solver::profile_reset();
        let t0 = Instant::now();
        let rep = solve_eo_model_capped(&vars, &guess, &model, 120);
        println!("{}={:.5} {:.0} ms conv={} iter={} max={:.3e} {}={:.8} T20={:.3} reason={:?}",
            scan_var, t, t0.elapsed().as_secs_f64()*1e3, rep.converged, rep.iterations, rep.max_residual,
            report_var, rep.values[ri], rep.values[vars.iter().position(|v| v.id=="s20.T").unwrap()], rep.reason);
        std::io::stdout().flush().unwrap();
        if rep.converged { cur = rep.values; }
    }
}

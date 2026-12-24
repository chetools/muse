// Temporary P10 diagnostic (not for commit).
use std::time::Instant;
use eo_core::json::{self, Value};
use eo_core::plant;
use eo_core::solver::{solve_eo_model_capped, ResidualModel};
use eo_physics::Dual;

fn main() {
    let args: Vec<String> = std::env::args().collect();
    let jump = args.get(1).map(|s| s.as_str()).unwrap_or("18");
    let stages: usize = args.get(2).and_then(|s| s.parse().ok()).unwrap_or(1);
    let text = std::fs::read_to_string(format!("/tmp/jump{jump}.json")).unwrap();
    let dump = json::parse(&text).unwrap();
    let base = plant::solve_plant_sequential(&plant::PlantInputs::base()).unwrap();
    let mut vars = plant::build_variables(&base.values);
    let (eqs, kinds) = plant::build_equations(&base.values);
    // pre-state values + pins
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
    // trial request
    let req = dump.get("request").unwrap().clone();
    let cmd = req.get("cmd").and_then(Value::as_str).unwrap().to_string();
    let (pin_id, unpin_id, target) = if cmd == "commit_swap" {
        (req.get("pin_var_id").and_then(Value::as_str).unwrap().to_string(),
         Some(req.get("unpin_var_id").and_then(Value::as_str).unwrap().to_string()),
         req.get("value").and_then(Value::as_f64).unwrap())
    } else {
        (req.get("var_id").and_then(Value::as_str).unwrap().to_string(), None,
         req.get("value").and_then(Value::as_f64).unwrap())
    };
    let pin_idx = vars.iter().position(|v| v.id == pin_id).unwrap();
    let target = std::env::var("TARGET_OVERRIDE").ok().and_then(|v| v.parse().ok()).unwrap_or(target);
    let start_val = x0[pin_idx];
    vars[pin_idx].pinned = true;
    if let Some(u) = &unpin_id {
        let ui = vars.iter().position(|v| &v.id == u).unwrap();
        vars[ui].pinned = false;
        println!("unpin {u} pre_value={}", x0[ui]);
    }
    println!("jump{jump} pin {pin_id} {start_val} -> {target} stages={stages} nvars={} neqs={} npins={}",
        vars.len(), eqs.len(), vars.iter().filter(|v| v.pinned).count());
    let incidence: Vec<Vec<usize>> = eqs.iter().map(|e| e.vars.clone()).collect();
    // window incidence replicated from sim.rs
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
    // pre-state residual check (trial pin set, pin at start value)
    let r_pre = f(&x0);
    println!("pre max_res={:.3e}", r_pre.iter().fold(0.0f64, |a, v| a.max(v.abs())));
    if std::env::var_os("PALC").is_some() {
        let budget: usize = std::env::var("PALC_BUDGET").ok().and_then(|v| v.parse().ok()).unwrap_or(200);
        eo_core::solver::profile_reset();
        let t0 = Instant::now();
        let report = eo_core::solver::solve_palc(&vars, &x0, pin_idx, target, &model, budget);
        println!("PALC {:.1} ms converged={} iter={} max_res={:.3e} reason={:?} pin_val={} s20.T={}",
            t0.elapsed().as_secs_f64()*1e3, report.converged, report.iterations, report.max_residual, report.reason,
            report.values[pin_idx], report.values[vars.iter().position(|v| v.id=="s20.T").unwrap()]);
        println!("profile {}", eo_core::solver::profile_snapshot());
        return;
    }
    if std::env::var_os("TR").is_some() {
        // Prototype: Levenberg trust-region from the pre-state guess.
        let free: Vec<usize> = vars.iter().enumerate().filter(|(_,v)| !v.pinned).map(|(i,_)| i).collect();
        let scales: Vec<f64> = free.iter().map(|&i| vars[i].scale).collect();
        let merit = |r: &[f64]| { let mut sum=0.0; for v in r { if !v.is_finite() { return f64::INFINITY; } sum+=v*v; } sum.sqrt() };
        let mut x = x0.clone();
        x[pin_idx] = target;
        let mut r = f(&x);
        let mut r_max = r.iter().fold(0.0f64,|a,v|a.max(v.abs()));
        let mut delta: f64 = std::env::var("TR_DELTA").ok().and_then(|v| v.parse().ok()).unwrap_or(0.05);
        let t0 = Instant::now();
        let mut it = 0usize;
        while r_max >= 1e-12 && it < 400 {
            it += 1;
            let cur_merit = merit(&r);
            let mut jac = eo_core::solver::jacobian_model(&x, &free, &model);
            for row in jac.iter_mut() { for (c,e) in row.iter_mut().enumerate() { *e *= scales[c]; } }
            let neg: Vec<f64> = r.iter().map(|v| -v).collect();
            let normal = eo_core::linalg::LmNormal::build(&jac, &neg, None);
            let mut accepted = false;
            for _try in 0..12 {
                // find step with scaled norm ~ delta: scan mu grid
                let mut chosen: Option<(Vec<f64>, f64)> = None;
                if let Some(n) = &normal {
                    let mut mus: Vec<f64> = Vec::new();
                    let mut mu = 1e-12f64;
                    while mu <= 1e3 { mus.push(mu); mu *= 3.1622776601683795; }
                    let mut best_gap = f64::INFINITY;
                    for m in mus {
                        if let Some(step) = n.solve(m) {
                            let sn = step.iter().map(|v| v*v).sum::<f64>().sqrt();
                            if sn <= delta * 1.3 {
                                let gap = (sn - delta).abs();
                                if gap < best_gap { best_gap = gap; chosen = Some((step, sn)); }
                            }
                        }
                    }
                    if chosen.is_none() {
                        // smallest available step
                        if let Some(step) = n.solve(1e3) { let sn = step.iter().map(|v| v*v).sum::<f64>().sqrt(); chosen = Some((step, sn)); }
                    }
                }
                let (step, sn) = match chosen { Some(v) => v, None => break };
                // candidate with fraction-to-boundary cap via simple clamp of lambda
                let mut cand = x.clone();
                for (c,&var) in free.iter().enumerate() { cand[var] += step[c]*scales[c]; }
                let cand_r = f(&cand);
                let cand_max = cand_r.iter().fold(0.0f64,|a,v|a.max(v.abs()));
                let cand_merit = merit(&cand_r);
                // predicted merit from linear model
                let mut lin = r.clone();
                for (row_i, row) in jac.iter().enumerate() {
                    let mut acc = 0.0;
                    for (c, e) in row.iter().enumerate() { acc += e * step[c]; }
                    if let Some(slot) = lin.get_mut(row_i) { *slot += acc; }
                }
                let pred_merit = merit(&lin);
                let pred_red = cur_merit - pred_merit;
                let act_red = cur_merit - cand_merit;
                let ratio = if pred_red > 0.0 { act_red / pred_red } else { -1.0 };
                if it <= 30 || it % 10 == 0 || cand_max < 1e-12 {
                    println!("tr it={it} try={_try} delta={delta:.2e} sn={sn:.3e} merit={cur_merit:.3e} cand={cand_merit:.3e} pred={pred_merit:.3e} ratio={ratio:.3} max={r_max:.3e}");
                }
                if cand_merit < cur_merit && ratio > 0.0 {
                    x = cand; r = cand_r; r_max = cand_max;
                    if ratio > 0.75 { delta = (delta * 2.5).min(2.0); }
                    accepted = true;
                    break;
                } else {
                    delta /= 4.0;
                    if delta < 1e-12 { break; }
                }
            }
            if !accepted { println!("tr stall it={it} delta={delta:.2e} max={r_max:.3e}"); break; }
        }
        println!("TR {:.0} ms it={} converged={} max={:.3e} s20.T={:.3} z={:.6}", t0.elapsed().as_secs_f64()*1e3, it, r_max < 1e-12, r_max,
            x[vars.iter().position(|v| v.id=="s20.T").unwrap()], x[pin_idx]);
        return;
    }
    let mut guess = x0.clone();
    let mut total_iter = 0usize;
    for stage in 1..=stages {
        let frac = stage as f64 / stages as f64;
        // geometric in impurity for purity-like, else linear (mirror sim)
        let val = if pin_id.contains(".z.") && start_val > 0.5 && target > 0.5 {
            1.0 - ((1.0-start_val).ln() + frac*((1.0-target).ln()-(1.0-start_val).ln())).exp()
        } else { start_val + frac*(target-start_val) };
        guess[pin_idx] = val;
        if std::env::var_os("ANALYZE_PRE").is_some() && stage == 1 {
            let free: Vec<usize> = vars.iter().enumerate().filter(|(_,v)| !v.pinned).map(|(i,_)| i).collect();
            let scales: Vec<f64> = free.iter().map(|&i| vars[i].scale).collect();
            let merit = |r: &[f64]| { let mut sum=0.0; let mut worst=0.0f64; for x in r { if !x.is_finite() { return f64::INFINITY; } sum+=x*x; worst=worst.max(x.abs()); } (sum/r.len() as f64).sqrt()+0.5*worst };
            let r0 = f(&guess); let m0 = merit(&r0);
            println!("pre-guess merit={m0:.3e} max={:.3e}", r0.iter().fold(0.0f64,|a,v|a.max(v.abs())));
            let mut idx: Vec<usize> = (0..r0.len()).collect();
            idx.sort_by(|&a,&b| r0[b].abs().partial_cmp(&r0[a].abs()).unwrap());
            for &i in idx.iter().take(8) { println!("  res {} r={:.3e}", eqs[i].id, r0[i]); }
            let mut jac = eo_core::solver::jacobian_model(&guess, &free, &model);
            for row in jac.iter_mut() { for (c,e) in row.iter_mut().enumerate() { *e *= scales[c]; } }
            let neg: Vec<f64> = r0.iter().map(|v| -v).collect();
            let eval = |step: &[f64], lambda: f64| -> (f64,f64) {
                let mut cand = guess.clone();
                for (c,&var) in free.iter().enumerate() { cand[var] += lambda*step[c]*scales[c]; }
                let r = f(&cand); (merit(&r), r.iter().fold(0.0f64,|a,v|a.max(v.abs())))
            };
            if let Some(step) = eo_core::linalg::solve_dense(&jac, &neg) {
                let sn = step.iter().map(|v| v*v).sum::<f64>().sqrt();
                let mut comps: Vec<(f64,String)> = step.iter().enumerate().map(|(c,&v)| (v.abs(), vars[free[c]].id.clone())).collect();
                comps.sort_by(|a,b| b.0.partial_cmp(&a.0).unwrap());
                println!("newton step norm={sn:.3e} top={:?}", &comps[..8]);
                for lambda in [1.0,0.5,0.25,0.1,0.05,0.02,0.01,0.005,0.002,0.001] {
                    let (m,mx)=eval(&step,lambda); println!("  lambda={lambda:.0e} merit={m:.3e} ratio={:.4} max={mx:.3e}", m/m0);
                }
            } else { println!("newton singular"); }
            if let Some(normal) = eo_core::linalg::LmNormal::build(&jac, &neg, None) {
                for mu in [1e-10,1e-9,1e-8,1e-7,1e-6,1e-5,1e-4,1e-3,1e-2] {
                    if let Some(step)=normal.solve(mu) {
                        let sn=step.iter().map(|v|v*v).sum::<f64>().sqrt();
                        let (m,mx)=eval(&step,1.0); let (m2,_)=eval(&step,0.5);
                        println!("  LM mu={mu:.0e} norm={sn:.3e} merit={m:.3e} ratio={:.4} max={mx:.3e} half={m2:.3e}", m/m0);
                    }
                }
            }
            return;
        }

        eo_core::solver::profile_reset();
        let t0 = Instant::now();
        let report = solve_eo_model_capped(&vars, &guess, &model, 120);
        total_iter += report.iterations;
        println!("stage {stage}/{stages} val={val:.10} {:.1} ms converged={} iter={} max_res={:.3e} reason={:?}",
            t0.elapsed().as_secs_f64()*1e3, report.converged, report.iterations, report.max_residual, report.reason);
        println!("profile {}", eo_core::solver::profile_snapshot());
        guess = report.values.clone();
        for id in ["s01.F","s07.F","sc_ratio","phi","reflux_ratio","s35.F","s35.z.CH3OH","s43.F","s20.T","t_atr","xi_smr","xi_1","xi_2","s09.z.H2","s20.z.CH3OH","w_wash"] {
            if let Some(i)=vars.iter().position(|v| v.id==id) { print!(" {id}={:.6e}", guess[i]); }
        }
        println!();
        if !report.converged {
            // top residuals at stall point
            let r = f(&guess);
            let mut idx: Vec<usize> = (0..r.len()).collect();
            idx.sort_by(|&a, &b| r[b].abs().partial_cmp(&r[a].abs()).unwrap());
            for &i in idx.iter().take(15) {
                println!("  res[{i}] {} unit={} r={:.3e} vars={:?}", eqs[i].id, eqs[i].unit, r[i],
                    eqs[i].vars.iter().map(|&v| format!("{}={:.6e}{}", vars[v].id, guess[v], if vars[v].pinned {"(pin)"} else {""})).collect::<Vec<_>>());
            }
            // variables outside / at bounds
            for (i, var) in vars.iter().enumerate() {
                if let Some((lo, hi)) = eo_core::solver::var_bounds(&var.id) {
                    let v = guess[i];
                    if v < lo || v > hi || (hi.is_finite() && (hi-v).abs() < 1e-9) || (v-lo).abs() < 1e-12 {
                        println!("  bound {} = {:.6e} in [{lo},{hi}] pinned={}", var.id, v, var.pinned);
                    }
                }
            }

            // Step analysis at stall point: exact Jacobian, Newton and
            // wide LM grid, merit vs lambda.
            {
                let free: Vec<usize> = vars.iter().enumerate().filter(|(_,v)| !v.pinned).map(|(i,_)| i).collect();
                let scales: Vec<f64> = free.iter().map(|&i| vars[i].scale).collect();
                let r0 = f(&guess);
                let merit = |r: &[f64]| { let mut sum=0.0; let mut worst=0.0f64; for x in r { sum+=x*x; worst=worst.max(x.abs()); } (sum/r.len() as f64).sqrt()+0.5*worst };
                let m0 = merit(&r0);
                println!("stall analysis: merit={m0:.3e} max={:.3e} free={}", r0.iter().fold(0.0f64,|a,v|a.max(v.abs())), free.len());
                let mut jac = eo_core::solver::jacobian_model(&guess, &free, &model);
                for row in jac.iter_mut() { for (c,e) in row.iter_mut().enumerate() { *e *= scales[c]; } }
                // column norms
                let mut cn: Vec<(f64,String)> = (0..free.len()).map(|c| {
                    (jac.iter().map(|row| row[c]*row[c]).sum::<f64>().sqrt(), vars[free[c]].id.clone())
                }).collect();
                cn.sort_by(|a,b| a.0.partial_cmp(&b.0).unwrap());
                println!("smallest jac col norms: {:?}", &cn[..8]);
                println!("largest jac col norms: {:?}", &cn[cn.len()-4..]);
                let neg: Vec<f64> = r0.iter().map(|v| -v).collect();
                let eval = |step: &[f64], lambda: f64| -> (f64,f64) {
                    let mut cand = guess.clone();
                    for (c,&var) in free.iter().enumerate() { cand[var] += lambda*step[c]*scales[c]; }
                    let r = f(&cand);
                    (merit(&r), r.iter().fold(0.0f64,|a,v|a.max(v.abs())))
                };
                match eo_core::linalg::solve_dense(&jac, &neg) {
                    Some(step) => {
                        let sn = step.iter().map(|v| v*v).sum::<f64>().sqrt();
                        let smax = step.iter().enumerate().max_by(|a,b| a.1.abs().partial_cmp(&b.1.abs()).unwrap()).unwrap();
                        println!("newton step scaled norm={sn:.3e} max={:.3e} at {}", smax.1, vars[free[smax.0]].id);
                        for lambda in [1.0,0.5,0.25,0.1,0.05,0.02,0.01,0.005,0.002,0.001,1e-4,1e-5] {
                            let (m,mx) = eval(&step, lambda);
                            println!("  newton lambda={lambda:.0e} merit={m:.3e} ratio={:.4} max={mx:.3e}", m/m0);
                        }
                    }
                    None => println!("newton solve_dense None (singular)"),
                }
                if let Some(normal) = eo_core::linalg::LmNormal::build(&jac, &neg, None) {
                    for mu in [1e-8,1e-6,1e-4,1e-3,1e-2,0.1,1.0,10.0,100.0,1000.0,1e4] {
                        match normal.solve(mu) {
                            Some(step) => {
                                let sn = step.iter().map(|v| v*v).sum::<f64>().sqrt();
                                let (m,mx) = eval(&step, 1.0);
                                let (m2,_) = eval(&step, 0.5);
                                println!("  LM mu={mu:.0e} stepnorm={sn:.3e} merit={m:.3e} ratio={:.4} max={mx:.3e} merit_half={m2:.3e}", m/m0);
                            }
                            None => println!("  LM mu={mu:.0e} None"),
                        }
                    }
                } else { println!("LmNormal build None"); }
            }

                // Own backtracking Newton from stall point.
                if std::env::var_os("OWN_NEWTON").is_some() {
                    let free: Vec<usize> = vars.iter().enumerate().filter(|(_,v)| !v.pinned).map(|(i,_)| i).collect();
                    let scales: Vec<f64> = free.iter().map(|&i| vars[i].scale).collect();
                    let merit = |r: &[f64]| { let mut sum=0.0; let mut worst=0.0f64; for x in r { if !x.is_finite() { return f64::INFINITY; } sum+=x*x; worst=worst.max(x.abs()); } (sum/r.len() as f64).sqrt()+0.5*worst };
                    let mut x = guess.clone();
                    for it in 0..300 {
                        let r = f(&x); let m = merit(&r); let mx = r.iter().fold(0.0f64,|a,v|a.max(v.abs()));
                        if it % 10 == 0 || mx < 1e-12 { println!("own it={it} merit={m:.3e} max={mx:.3e} s20.T={:.4}", x[vars.iter().position(|v| v.id=="s20.T").unwrap()]); }
                        if mx < 1e-12 { println!("own converged it={it}"); break; }
                        let mut jac = eo_core::solver::jacobian_model(&x, &free, &model);
                        for row in jac.iter_mut() { for (c,e) in row.iter_mut().enumerate() { *e *= scales[c]; } }
                        let neg: Vec<f64> = r.iter().map(|v| -v).collect();
                        // candidate steps: newton + LM fine grid
                        let mut cands: Vec<(String, Vec<f64>)> = Vec::new();
                        if let Some(step) = eo_core::linalg::solve_dense(&jac, &neg) { cands.push(("newton".into(), step)); }
                        if let Some(normal) = eo_core::linalg::LmNormal::build(&jac, &neg, None) {
                            for mu in [3e-9,1e-8,3e-8,1e-7,3e-7,1e-6,3e-6,1e-5] {
                                if let Some(step) = normal.solve(mu) { cands.push((format!("lm{mu:.0e}"), step)); }
                            }
                        }
                        let mut best: Option<(f64, Vec<f64>, String, f64)> = None;
                        for (name, step) in &cands {
                            let mut lambda = 1.0f64;
                            for _ in 0..24 {
                                let mut cand = x.clone();
                                for (c,&var) in free.iter().enumerate() { cand[var] += lambda*step[c]*scales[c]; }
                                let rc = f(&cand); let mc = merit(&rc);
                                if mc.is_finite() && best.as_ref().map(|b| mc < b.0).unwrap_or(true) {
                                    best = Some((mc, cand, name.clone(), lambda));
                                }
                                lambda *= 0.5;
                            }
                        }
                        match best {
                            Some((mc, cand, name, lambda)) if mc < m => {
                                if it % 10 == 0 { println!("  accept {name} lambda={lambda:.2e} merit {m:.3e}->{mc:.3e} ratio={:.4}", mc/m); }
                                x = cand;
                            }
                            _ => { println!("own stall it={it} merit={m:.3e}"); break; }
                        }
                    }
                }
            break;
        }
    }
    println!("total_iter={total_iter}");
}
// (appended marker)

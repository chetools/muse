//! P10 latency bench: Ultra-Pure purity pin swap and the Grade AA to
//! Ultra-Pure one-jump edit, with solver profile counters.
use std::time::Instant;

fn field<'a>(json: &'a str, key: &str) -> &'a str {
    let pat = format!("\"{key}\":");
    match json.find(&pat) {
        Some(i) => {
            let rest = &json[i + pat.len()..];
            let end = rest.find([',', '}']).unwrap_or(rest.len());
            &rest[..end]
        }
        None => "?",
    }
}

fn main() {
    let mut sim = eo_core::Sim::plant();
    let t0 = Instant::now();
    let base = sim.dispatch(r#"{"cmd":"get_state"}"#);
    println!("base {:.1} ms converged={}", t0.elapsed().as_secs_f64() * 1e3, field(&base, "converged"));
    eo_core::solver::profile_reset();
    let t0 = Instant::now();
    let ultra = sim.dispatch(
        r#"{"cmd":"commit_swap","pin_var_id":"s43.z.CH3OH","unpin_var_id":"reflux_ratio","value":0.9995}"#,
    );
    println!(
        "ultra {:.1} ms converged={} iterations={} max_residual={}",
        t0.elapsed().as_secs_f64() * 1e3,
        field(&ultra, "converged"),
        field(&ultra, "iterations"),
        field(&ultra, "max_residual")
    );
    println!("profile {}", eo_core::solver::profile_snapshot());
    sim.dispatch(r#"{"cmd":"reset_base"}"#);
    let aa = sim.dispatch(
        r#"{"cmd":"commit_swap","pin_var_id":"s43.z.CH3OH","unpin_var_id":"reflux_ratio","value":0.9985}"#,
    );
    println!("aa converged={} iterations={}", field(&aa, "converged"), field(&aa, "iterations"));
    eo_core::solver::profile_reset();
    let t0 = Instant::now();
    let jump = sim.dispatch(
        r#"{"cmd":"set_pinned_value","var_id":"s43.z.CH3OH","value":0.9995}"#,
    );
    println!(
        "aa->ultra {:.1} ms converged={} iterations={} max_residual={}",
        t0.elapsed().as_secs_f64() * 1e3,
        field(&jump, "converged"),
        field(&jump, "iterations"),
        field(&jump, "max_residual")
    );
    println!("profile {}", eo_core::solver::profile_snapshot());
    sim.dispatch(r#"{"cmd":"reset_base"}"#);
    eo_core::solver::profile_reset();
    let t0 = Instant::now();
    for i in 0..20 {
        let v = if i % 2 == 0 { "0.037" } else { "0.036" };
        let req = format!(r#"{{"cmd":"set_pinned_value","var_id":"phi","value":{v}}}"#);
        let resp = sim.dispatch(&req);
        if i == 0 {
            println!("phi converged={} iterations={}", field(&resp, "converged"), field(&resp, "iterations"));
        }
    }
    println!("phi x20 {:.1} ms", t0.elapsed().as_secs_f64() * 1e3);
    println!("profile {}", eo_core::solver::profile_snapshot());
}

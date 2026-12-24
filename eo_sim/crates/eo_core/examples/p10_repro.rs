// Temporary P10 repro harness (not for commit): restore pre-jump pin
// set from /tmp/jumpN.json, then dispatch the failing request.
use std::time::Instant;
use eo_core::json::{self, Value};

fn field(resp: &str, key: &str) -> String {
    match json::parse(resp) {
        Ok(v) => match v.get(key) {
            Some(Value::Bool(b)) => b.to_string(),
            Some(Value::Num(n)) => format!("{n:.6e}"),
            Some(Value::Str(s)) => s.clone(),
            Some(_) => "other".into(),
            None => "missing".into(),
        },
        Err(e) => format!("parse err {e}"),
    }
}

fn main() {
    let args: Vec<String> = std::env::args().collect();
    let jump = args.get(1).map(|s| s.as_str()).unwrap_or("18");
    let text = std::fs::read_to_string(format!("/tmp/jump{jump}.json")).unwrap();
    let dump = json::parse(&text).unwrap();
    let mut pins_json = String::from("{\"cmd\":\"restore_pins\",\"pins\":[");
    let mut first = true;
    if let Some(Value::Obj(fields)) = dump.get("pre_pinned_values") {
        for (id, v) in fields {
            if !first { pins_json.push(','); }
            first = false;
            pins_json.push_str(&format!("{{\"var_id\":{},\"value\":{}}}", json::quoted(id), json::num(v.as_f64().unwrap())));
        }
    }
    pins_json.push_str("]}");
    let req = dump.get("request").unwrap().clone();
    let cmd = req.get("cmd").and_then(Value::as_str).unwrap();
    let request = if cmd == "commit_swap" {
        format!("{{\"cmd\":\"commit_swap\",\"pin_var_id\":{},\"unpin_var_id\":{},\"value\":{}}}",
            json::quoted(req.get("pin_var_id").and_then(Value::as_str).unwrap()),
            json::quoted(req.get("unpin_var_id").and_then(Value::as_str).unwrap()),
            json::num(req.get("value").and_then(Value::as_f64).unwrap()))
    } else {
        format!("{{\"cmd\":\"set_pinned_value\",\"var_id\":{},\"value\":{}}}",
            json::quoted(req.get("var_id").and_then(Value::as_str).unwrap()),
            json::num(req.get("value").and_then(Value::as_f64).unwrap()))
    };
    let mut sim = eo_core::Sim::plant();
    eo_core::solver::profile_reset();
    let t0 = Instant::now();
    let resp = sim.dispatch(&pins_json);
    println!("restore jump{jump}: {:.1} ms ok={} converged={} iter={} max_res={} err={}",
        t0.elapsed().as_secs_f64()*1e3, field(&resp,"ok"), field(&resp,"converged"),
        field(&resp,"iterations"), field(&resp,"max_residual"), field(&resp,"error"));
    println!("profile {}", eo_core::solver::profile_snapshot());
    eo_core::solver::profile_reset();
    let t0 = Instant::now();
    let resp = sim.dispatch(&request);
    println!("request jump{jump} {request}: {:.1} ms ok={} converged={} iter={} max_res={} err={}",
        t0.elapsed().as_secs_f64()*1e3, field(&resp,"ok"), field(&resp,"converged"),
        field(&resp,"iterations"), field(&resp,"max_residual"), field(&resp,"error"));
    println!("profile {}", eo_core::solver::profile_snapshot());
    // committed pin value in the response state
    let pin_id = req.get("pin_var_id").and_then(Value::as_str)
        .or_else(|| req.get("var_id").and_then(Value::as_str)).unwrap_or("");
    if let Ok(v) = json::parse(&resp) {
        if let Some(Value::Arr(vars)) = v.get("variables") {
            for var in vars {
                if var.get("id").and_then(Value::as_str) == Some(pin_id) {
                    println!("committed {pin_id} = {:?}", var.get("value").and_then(Value::as_f64));
                }
            }
        }
    }
}

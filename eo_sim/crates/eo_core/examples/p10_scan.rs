// Temporary P10 diagnostic (not for commit): restore a jump dump, then
// scan s20.T under the pre-jump pin set and report s20.z.CH3OH.
use std::time::Instant;
use eo_core::json::{self, Value};

fn var_value(resp: &str, id: &str) -> Option<f64> {
    let v = json::parse(resp).ok()?;
    let vars = v.get("variables")?.as_arr()?;
    for var in vars {
        if var.get("id").and_then(Value::as_str) == Some(id) {
            return var.get("value").and_then(Value::as_f64);
        }
    }
    None
}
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
fn restore(sim: &mut eo_core::Sim, dump: &Value) -> String {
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
    sim.dispatch(&pins_json)
}
fn main() {
    let args: Vec<String> = std::env::args().collect();
    let jump = args.get(1).map(|s| s.as_str()).unwrap_or("39");
    let text = std::fs::read_to_string(format!("/tmp/jump{jump}.json")).unwrap();
    let dump = json::parse(&text).unwrap();
    let mut sim = eo_core::Sim::plant();
    let resp = restore(&mut sim, &dump);
    println!("restore ok={} conv={} z={:?} T={:?}", field(&resp,"ok"), field(&resp,"converged"), var_value(&resp,"s20.z.CH3OH"), var_value(&resp,"s20.T"));
    let seq: Vec<f64> = args.get(2).map(|s| s.split(',').filter_map(|x| x.parse().ok()).collect()).unwrap_or_else(|| vec![533.5219861641526]);
    for t in seq {
        let req = format!("{{\"cmd\":\"set_pinned_value\",\"var_id\":\"s20.T\",\"value\":{}}}", json::num(t));
        let t0 = Instant::now();
        let resp = sim.dispatch(&req);
        println!("T_target={t:.4} {:.0} ms conv={} max={} err={} -> T={:?} z={:?} s43F={:?} s43z={:?} xi2={:?}",
            t0.elapsed().as_secs_f64()*1e3, field(&resp,"converged"), field(&resp,"max_residual"), field(&resp,"error"),
            var_value(&resp,"s20.T"), var_value(&resp,"s20.z.CH3OH"), var_value(&resp,"s43.F"), var_value(&resp,"s43.z.CH3OH"), var_value(&resp,"xi_2"));
    }
}

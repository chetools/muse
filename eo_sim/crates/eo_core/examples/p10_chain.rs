// Temporary native replica of test_p10_stress.mjs (not for commit).
use std::collections::{HashMap, HashSet};
use std::io::Write;
use std::time::Instant;
use eo_core::json::{self, Value};

struct Rng(i32);
impl Rng {
    fn next(&mut self) -> f64 {
        self.0 = self.0.wrapping_add(0x6D2B79F5u32 as i32);
        let a = self.0;
        let mut t = (a ^ ((a as u32 >> 15) as i32)).wrapping_mul(1 | a);
        t = t.wrapping_add((t ^ ((t as u32 >> 7) as i32)).wrapping_mul(61 | t)) ^ t;
        ((t ^ ((t as u32 >> 14) as i32)) as u32) as f64 / 4294967296.0
    }
}

fn sampler(rng: &mut Rng, id: &str, base: f64) -> f64 {
    let uniform = |rng: &mut Rng, lo: f64, hi: f64| lo + rng.next() * (hi - lo);
    match id {
        "s43.z.CH3OH" => 1.0 - (1.0 - base) * uniform(rng, 0.55f64.ln(), 1.8f64.ln()).exp(),
        "reflux_ratio" => uniform(rng, 1.4, 1.75),
        "s39.z.H2O" => base * uniform(rng, 0.93, 1.07),
        "s43.F" | "s35.F" | "s24.F" | "s26.F" => base * uniform(rng, 0.985, 1.015),
        "s01.F" | "s07.F" | "s14.F" => base * uniform(rng, 0.97, 1.03),
        "s18.z.CO2" | "s06.z.CH4" | "s05.z.H2O" => base * uniform(rng, 0.98, 1.02),
        "phi" => uniform(rng, 0.030, 0.044),
        "s20.z.CH3OH" => base * uniform(rng, 0.97, 1.03),
        "s20.T" => uniform(rng, 518.0, 540.0),
        "s23.P" => base * uniform(rng, 0.995, 1.005),
        "s20.P" => uniform(rng, 7000.0, 7300.0),
        "sc_ratio" => uniform(rng, 0.66, 0.75),
        "s09.z.H2" | "s15.z.H2" => base * uniform(rng, 0.99, 1.01),
        _ => panic!("no sampler {id}"),
    }
}

fn pins_of(state: &Value) -> HashSet<String> {
    state.get("pins").and_then(Value::as_arr).unwrap().iter()
        .filter_map(|v| v.as_str().map(|s| s.to_string())).collect()
}
fn var_value(state: &Value, id: &str) -> Option<(f64, bool)> {
    for v in state.get("variables").and_then(Value::as_arr)? {
        if v.get("id").and_then(Value::as_str) == Some(id) {
            let pinned = matches!(v.get("pinned"), Some(Value::Bool(true)));
            return Some((v.get("value").and_then(Value::as_f64)?, pinned));
        }
    }
    None
}

fn main() {
    let args: Vec<String> = std::env::args().collect();
    let n_jumps: usize = args.get(1).and_then(|s| s.parse().ok()).unwrap_or(100);
    let seed: i32 = args.get(2).and_then(|s| s.parse().ok()).unwrap_or(20261224);
    let dump_jump: Option<usize> = args.get(3).and_then(|s| s.parse().ok());
    let pairs: Vec<(&str,&str,i32)> = vec![
        ("s43.z.CH3OH","reflux_ratio",3),("s39.z.H2O","reflux_ratio",1),
        ("s43.F","s01.F",2),("s35.F","s01.F",1),("s24.F","phi",2),
        ("s26.F","phi",1),("s18.z.CO2","phi",1),("s20.z.CH3OH","s20.T",1),
        ("s23.P","s20.P",1),("s06.z.CH4","sc_ratio",1),("s05.z.H2O","sc_ratio",1),
        ("s09.z.H2","s07.F",1),("s15.z.H2","s14.F",1)];
    let edits: Vec<(&str,i32)> = vec![("phi",3),("sc_ratio",2),("reflux_ratio",2),
        ("s01.F",2),("s07.F",1),("s14.F",1),("s20.T",1)];
    let mut pool: Vec<(String,String,i32)> = Vec::new();
    for (pin, rel, w) in &pairs {
        pool.push((pin.to_string(), rel.to_string(), *w));
        pool.push((rel.to_string(), pin.to_string(), *w));
    }
    for (pin, w) in &edits { pool.push((pin.to_string(), pin.to_string(), *w)); }
    let pool_weight: i32 = pool.iter().map(|e| e.2).sum();

    let mut sim = eo_core::Sim::plant();
    let base_state = json::parse(&sim.dispatch(r#"{"cmd":"get_state"}"#)).unwrap();
    let sampler_ids = ["s43.z.CH3OH","reflux_ratio","s39.z.H2O","s43.F","s35.F","s01.F",
        "s24.F","s26.F","s18.z.CO2","phi","s20.z.CH3OH","s20.T","s23.P","s20.P",
        "s06.z.CH4","s05.z.H2O","sc_ratio","s09.z.H2","s07.F","s15.z.H2","s14.F"];
    let mut base_value: HashMap<String,f64> = HashMap::new();
    for id in sampler_ids { base_value.insert(id.to_string(), var_value(&base_state, id).unwrap().0); }

    let mut rng = Rng(seed);
    let mut state = base_state;
    let mut failures = 0usize;
    let started = Instant::now();
    for jump in 0..n_jumps {
        // pickEntry
        let pins = pins_of(&state);
        let mut entry: Option<(String,String,String)> = None;
        for _ in 0..50 {
            let mut r = rng.next() * pool_weight as f64;
            let mut e = pool.last().unwrap().clone();
            for cand in &pool { r -= cand.2 as f64; if r <= 0.0 { e = cand.clone(); break; } }
            if e.0 == e.1 {
                if pins.contains(&e.0) { entry = Some((e.0, e.1, "edit".into())); break; }
            } else if pins.contains(&e.0) {
                entry = Some((e.0, e.1, "edit".into())); break;
            } else if pins.contains(&e.1) {
                entry = Some((e.0, e.1, "swap".into())); break;
            }
        }
        let (pin, release0, mut kind) = entry.expect("no entry");
        let value = sampler(&mut rng, &pin, base_value[&pin]);
        let mut release = release0.clone();
        let request;
        if kind == "edit" {
            request = format!("{{\"cmd\":\"set_pinned_value\",\"var_id\":{},\"value\":{}}}",
                json::quoted(&pin), json::num(value));
        } else {
            if rng.next() < 0.25 {
                let probe_req = format!("{{\"cmd\":\"request_pin\",\"var_id\":{}}}", json::quoted(&pin));
                let probe = json::parse(&sim.dispatch(&probe_req)).unwrap();
                let mut cands: Vec<(String,f64,String)> = Vec::new();
                if let Some(arr) = probe.get("candidates").and_then(Value::as_arr) {
                    for c in arr {
                        let bucket = c.get("bucket").and_then(Value::as_str).unwrap_or("");
                        let elasticity = c.get("elasticity").and_then(Value::as_f64).unwrap_or(0.0);
                        if bucket == "active" && elasticity >= 0.005 {
                            cands.push((c.get("var_id").and_then(Value::as_str).unwrap().to_string(),
                                elasticity,
                                c.get("group").and_then(Value::as_str).unwrap_or("").to_string()));
                        }
                    }
                }
                cands.sort_by(|a,b| {
                    let ra = if a.2=="unit_lever" {0} else {1};
                    let rb = if b.2=="unit_lever" {0} else {1};
                    ra.cmp(&rb).then(b.1.partial_cmp(&a.1).unwrap())
                });
                cands.truncate(6);
                if !cands.is_empty() {
                    let idx = (rng.next() * cands.len() as f64).floor() as usize;
                    release = cands[idx].0.clone();
                    kind = "swap_dynamic".into();
                }
            }
            request = format!("{{\"cmd\":\"commit_swap\",\"pin_var_id\":{},\"unpin_var_id\":{},\"value\":{}}}",
                json::quoted(&pin), json::quoted(&release), json::num(value));
        }
        if dump_jump == Some(jump) {
            let mut pre_pinned = String::new();
            let mut pre_values = String::new();
            let mut first = true;
            for v in state.get("variables").and_then(Value::as_arr).unwrap() {
                let id = v.get("id").and_then(Value::as_str).unwrap();
                let val = v.get("value").and_then(Value::as_f64).unwrap();
                if !first { pre_values.push(','); }
                first = false;
                pre_values.push_str(&format!("{}:{}", json::quoted(id), json::num(val)));
                if matches!(v.get("pinned"), Some(Value::Bool(true))) {
                    if !pre_pinned.is_empty() { pre_pinned.push(','); }
                    pre_pinned.push_str(&format!("{}:{}", json::quoted(id), json::num(val)));
                }
            }
            let pins_json: Vec<String> = state.get("pins").and_then(Value::as_arr).unwrap().iter()
                .map(|v| json::quoted(v.as_str().unwrap())).collect();
            let dump = format!("{{\"jump\":{jump},\"kind\":{},\"request\":{request},\"value\":{},\"pre_pins\":[{}],\"pre_pinned_values\":{{{pre_pinned}}},\"pre_values\":{{{pre_values}}}}}",
                json::quoted(&kind), json::num(value), pins_json.join(","));
            std::fs::write(format!("/tmp/chain_jump{jump}.json"), dump).unwrap();
            println!("DUMPED jump{jump}");
        }
        print!("jump {jump} {kind} pin={pin} release={release} value={value} ... ");
        std::io::stdout().flush().unwrap();
        eo_core::solver::profile_reset();
        let t0 = Instant::now();
        let resp_text = sim.dispatch(&request);
        let ms = t0.elapsed().as_secs_f64() * 1e3;
        let resp = json::parse(&resp_text).unwrap();
        let ok = matches!(resp.get("ok"), Some(Value::Bool(true)));
        let converged = matches!(resp.get("converged"), Some(Value::Bool(true)));
        let dof = resp.get("dof").and_then(Value::as_f64).unwrap_or(-999.0);
        let max_res = resp.get("max_residual").and_then(Value::as_f64).unwrap_or(f64::INFINITY);
        let mut reason: Option<String> = None;
        if !ok { reason = Some(resp.get("error").and_then(Value::as_str).unwrap_or("refused").to_string()); }
        else if !converged { reason = Some(resp.get("error").and_then(Value::as_str).unwrap_or("not converged").to_string()); }
        else if dof != 0.0 { reason = Some(format!("dof={dof}")); }
        else if !(max_res < 1e-6) { reason = Some(format!("max_residual={max_res}")); }
        else {
            match var_value(&resp, &pin) {
                Some((v, true)) if (v - value).abs() <= 1e-9 * value.abs().max(1.0) => {}
                other => reason = Some(format!("pin held check {other:?}")),
            }
        }
        match reason {
            None => { println!("ms={ms:.1} ok"); state = resp; }
            Some(r) => {
                failures += 1;
                println!("ms={ms:.1} FAIL {r}");
                state = json::parse(&sim.dispatch(r#"{"cmd":"reset_base"}"#)).unwrap();
            }
        }
        if ms > 500.0 { println!("  profile {}", eo_core::solver::profile_snapshot()); }
    }
    println!("stress native: {}/{} passed, failures={failures}, total {:.1} s",
        n_jumps - failures, n_jumps, started.elapsed().as_secs_f64());
}

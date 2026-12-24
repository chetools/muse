//! Simulator state and the JSON command dispatch of `eo_sim/DESIGN.md`:
//! `get_state`, `set_pinned_value`, `request_pin`, `commit_swap`,
//! `reset_base`, and `restore_pins` (undo). A failed solve keeps the
//! last converged values and pin set, and reports `converged: false`
//! with an `error` reason in the state payload. Refused commands return
//! `{ok: false, error: "..."}` with no state change.

use crate::json::{self, Value};
use crate::registry::{
    base_pin_indices, build_equations, build_variables, f_idx, p_idx, residuals, t_idx,
    var_index, z_idx, Equation, Variable, N_EQS, N_STREAMS, N_VARS, STREAM_IDS, STREAM_LABELS,
};
use crate::sequential::{base_inputs, solve_sequential};
use crate::solver::solve_eo;
use crate::structural::{
    blt_blocks, has_perfect_matching, hopcroft_karp, pinned_adjacency, swap_candidates,
};
use eo_physics::{NC, SPECIES};

/// Simulator state: registry metadata, current (last converged) values,
/// pin flags, and the last solve report fields.
pub struct Sim {
    vars: Vec<Variable>,
    eqs: Vec<Equation>,
    converged: bool,
    iterations: usize,
    max_residual: f64,
    solve_ms: f64,
    error: Option<String>,
    blt_block_sizes: Vec<usize>,
}

fn now_ms() -> f64 {
    #[cfg(not(target_arch = "wasm32"))]
    {
        // Milliseconds since an arbitrary epoch; only differences are
        // used. `Instant` is unavailable on wasm32-unknown-unknown.
        use std::time::{SystemTime, UNIX_EPOCH};
        match SystemTime::now().duration_since(UNIX_EPOCH) {
            Ok(d) => d.as_secs_f64() * 1000.0,
            Err(_) => 0.0,
        }
    }
    #[cfg(target_arch = "wasm32")]
    {
        0.0
    }
}

impl Sim {
    /// Initial state: the sequential base case, solved, with the 13 base
    /// pins applied at their sequential values.
    pub fn new() -> Sim {
        let mut sim = Sim {
            vars: build_variables(),
            eqs: build_equations(),
            converged: false,
            iterations: 0,
            max_residual: f64::INFINITY,
            solve_ms: 0.0,
            error: None,
            blt_block_sizes: Vec::new(),
        };
        sim.reset_to_base();
        sim
    }

    fn values(&self) -> Vec<f64> {
        self.vars.iter().map(|v| v.value).collect()
    }

    fn pinned_flags(&self) -> Vec<bool> {
        self.vars.iter().map(|v| v.pinned).collect()
    }

    fn dof(&self) -> i64 {
        let pins = self.vars.iter().filter(|v| v.pinned).count() as i64;
        N_VARS as i64 - N_EQS as i64 - pins
    }

    fn refresh_blt(&mut self) {
        let adj = pinned_adjacency(&self.eqs, &self.pinned_flags());
        let matching = hopcroft_karp(&adj, N_VARS);
        self.blt_block_sizes = blt_blocks(&adj, &matching)
            .iter()
            .map(|block| block.len())
            .collect();
    }

    fn reset_to_base(&mut self) {
        let start = now_ms();
        match solve_sequential(&base_inputs()) {
            Ok(report) => {
                let pins = base_pin_indices();
                for (i, var) in self.vars.iter_mut().enumerate() {
                    var.value = match report.values.get(i) {
                        Some(v) => *v,
                        None => 0.0,
                    };
                    var.pinned = pins.contains(&i);
                }
                let r = residuals::<f64>(&self.values());
                self.max_residual = r.iter().fold(0.0f64, |acc, v| acc.max(v.abs()));
                self.iterations = report.tear_iterations;
                self.converged = true;
                self.error = None;
            }
            Err(reason) => {
                self.converged = false;
                self.error = Some(reason);
                self.max_residual = f64::INFINITY;
            }
        }
        self.solve_ms = (now_ms() - start).max(0.0);
        self.refresh_blt();
    }

    /// Attempt a solve with a trial pin set and trial values. On success
    /// the trial state is committed; on failure the last converged
    /// values and pins stay in place and the report fields record the
    /// failure.
    fn attempt(&mut self, trial_pinned: &[bool], trial_values: &[f64]) {
        let mut trial_vars = self.vars.clone();
        for (i, var) in trial_vars.iter_mut().enumerate() {
            var.pinned = match trial_pinned.get(i) {
                Some(p) => *p,
                None => false,
            };
            var.value = match trial_values.get(i) {
                Some(v) => *v,
                None => 0.0,
            };
        }
        // Continuation on the changed pinned values: stage the move
        // from the current converged values to the trial pinned values
        // in steps of about 1 % relative change, warm-starting each
        // stage. Pin-and-swap targets a few percent away (a product
        // flow released against the purge fraction is the stiff case)
        // otherwise crawl along the merit valley and can exhaust the
        // Newton iteration cap from the base guess.
        let current_values = self.values();
        let mut max_rel_change = 0.0f64;
        for (i, var) in trial_vars.iter().enumerate() {
            if var.pinned {
                let old = match current_values.get(i) {
                    Some(v) => *v,
                    None => 0.0,
                };
                let rel = (var.value - old).abs() / old.abs().max(0.01 * var.scale).max(1e-12);
                max_rel_change = max_rel_change.max(rel);
            }
        }
        let stages = ((max_rel_change / 0.01).ceil() as usize).clamp(1, 10);
        let start = now_ms();
        let mut warm = current_values.clone();
        let mut total_iterations = 0usize;
        let mut report = None;
        for stage in 1..=stages {
            let frac = stage as f64 / stages as f64;
            let mut stage_guess = warm.clone();
            for (i, var) in trial_vars.iter().enumerate() {
                if var.pinned {
                    let old = match current_values.get(i) {
                        Some(v) => *v,
                        None => 0.0,
                    };
                    if let Some(slot) = stage_guess.get_mut(i) {
                        *slot = old + frac * (var.value - old);
                    }
                }
            }
            let stage_report = solve_eo(&trial_vars, &stage_guess);
            total_iterations += stage_report.iterations;
            let converged = stage_report.converged;
            warm = stage_report.values.clone();
            report = Some(stage_report);
            if !converged {
                break;
            }
        }
        self.solve_ms = (now_ms() - start).max(0.0);
        self.iterations = total_iterations;
        match report {
            Some(report) => {
                self.max_residual = report.max_residual;
                if report.converged {
                    for (i, var) in self.vars.iter_mut().enumerate() {
                        var.pinned = match trial_pinned.get(i) {
                            Some(p) => *p,
                            None => false,
                        };
                        var.value = match report.values.get(i) {
                            Some(v) => *v,
                            None => var.value,
                        };
                    }
                    self.converged = true;
                    self.error = None;
                    self.refresh_blt();
                } else {
                    self.converged = false;
                    self.error = report.reason;
                }
            }
            None => {
                self.converged = false;
                self.error = Some("no solve stage ran".to_string());
            }
        }
    }

    fn state_json(&self) -> String {
        let mut out = String::with_capacity(16_384);
        out.push_str("{\"ok\":true");
        out.push_str(&format!(",\"dof\":{}", self.dof()));
        out.push_str(&format!(
            ",\"converged\":{}",
            if self.converged { "true" } else { "false" }
        ));
        out.push_str(&format!(",\"iterations\":{}", self.iterations));
        out.push_str(&format!(
            ",\"max_residual\":{}",
            json::num(self.max_residual)
        ));
        out.push_str(&format!(",\"solve_ms\":{}", json::num(self.solve_ms)));
        match &self.error {
            Some(reason) => {
                out.push_str(&format!(",\"error\":{}", json::quoted(reason)));
            }
            None => out.push_str(",\"error\":null"),
        }
        out.push_str(",\"blt_blocks\":[");
        for (i, size) in self.blt_block_sizes.iter().enumerate() {
            if i > 0 {
                out.push(',');
            }
            out.push_str(&format!("{size}"));
        }
        out.push(']');
        // Variables.
        out.push_str(",\"variables\":[");
        for (i, var) in self.vars.iter().enumerate() {
            if i > 0 {
                out.push(',');
            }
            out.push_str(&format!(
                "{{\"id\":{},\"label\":{},\"unit\":{},\"value\":{},\"pinned\":{},\"owner\":{}}}",
                json::quoted(&var.id),
                json::quoted(&var.label),
                json::quoted(&var.unit),
                json::num(var.value),
                if var.pinned { "true" } else { "false" },
                json::quoted(&var.owner),
            ));
        }
        out.push(']');
        // Streams.
        out.push_str(",\"streams\":[");
        for s in 0..N_STREAMS {
            if s > 0 {
                out.push(',');
            }
            let get = |idx: usize| -> f64 {
                match self.vars.get(idx) {
                    Some(v) => v.value,
                    None => 0.0,
                }
            };
            let flow = get(f_idx(s));
            out.push_str(&format!(
                "{{\"id\":{},\"label\":{},\"F\":{}",
                json::quoted(match STREAM_IDS.get(s) {
                    Some(id) => id,
                    None => "?",
                }),
                json::quoted(match STREAM_LABELS.get(s) {
                    Some(label) => label,
                    None => "?",
                }),
                json::num(flow),
            ));
            out.push_str(",\"z\":{");
            for i in 0..NC {
                if i > 0 {
                    out.push(',');
                }
                out.push_str(&format!(
                    "{}:{}",
                    json::quoted(match SPECIES.get(i) {
                        Some(name) => name,
                        None => "?",
                    }),
                    json::num(get(z_idx(s, i)))
                ));
            }
            out.push_str("},\"n\":{");
            for i in 0..NC {
                if i > 0 {
                    out.push(',');
                }
                out.push_str(&format!(
                    "{}:{}",
                    json::quoted(match SPECIES.get(i) {
                        Some(name) => name,
                        None => "?",
                    }),
                    json::num(flow * get(z_idx(s, i)))
                ));
            }
            out.push_str(&format!(
                "}},\"T\":{},\"P\":{}}}",
                json::num(get(t_idx(s))),
                json::num(get(p_idx(s)))
            ));
        }
        out.push(']');
        // Pins.
        out.push_str(",\"pins\":[");
        let mut first = true;
        for var in &self.vars {
            if var.pinned {
                if !first {
                    out.push(',');
                }
                first = false;
                out.push_str(&json::quoted(&var.id));
            }
        }
        out.push_str("]}");
        out
    }

    fn error_json(reason: &str) -> String {
        format!(
            "{{\"ok\":false,\"error\":{}}}",
            json::quoted(reason)
        )
    }

    /// Dispatch one JSON command, returning the JSON response.
    pub fn dispatch(&mut self, request: &str) -> String {
        let parsed = match json::parse(request) {
            Ok(value) => value,
            Err(reason) => return Self::error_json(&format!("malformed JSON: {reason}")),
        };
        let cmd = match parsed.get("cmd").and_then(Value::as_str) {
            Some(cmd) => cmd.to_string(),
            None => return Self::error_json("missing string field 'cmd'"),
        };
        match cmd.as_str() {
            "get_state" => self.state_json(),
            "reset_base" => {
                self.reset_to_base();
                self.state_json()
            }
            "set_pinned_value" => self.cmd_set_pinned_value(&parsed),
            "request_pin" => self.cmd_request_pin(&parsed),
            "commit_swap" => self.cmd_commit_swap(&parsed),
            "restore_pins" => self.cmd_restore_pins(&parsed),
            other => Self::error_json(&format!("unknown cmd '{other}'")),
        }
    }

    fn lookup(&self, request: &Value, field: &str) -> Result<usize, String> {
        let id = match request.get(field).and_then(Value::as_str) {
            Some(id) => id,
            None => return Err(format!("missing string field '{field}'")),
        };
        match var_index(&self.vars, id) {
            Some(idx) => Ok(idx),
            None => Err(format!("unknown variable '{id}'")),
        }
    }

    fn cmd_set_pinned_value(&mut self, request: &Value) -> String {
        let idx = match self.lookup(request, "var_id") {
            Ok(idx) => idx,
            Err(reason) => return Self::error_json(&reason),
        };
        let value = match request.get("value").and_then(Value::as_f64) {
            Some(v) if v.is_finite() => v,
            _ => return Self::error_json("missing finite numeric field 'value'"),
        };
        let is_pinned = match self.vars.get(idx) {
            Some(var) => var.pinned,
            None => false,
        };
        if !is_pinned {
            let id = match self.vars.get(idx) {
                Some(var) => var.id.clone(),
                None => "?".to_string(),
            };
            return Self::error_json(&format!(
                "variable '{id}' is calculated, not pinned; request a pin first"
            ));
        }
        let pinned = self.pinned_flags();
        let mut trial_values = self.values();
        if let Some(slot) = trial_values.get_mut(idx) {
            *slot = value;
        }
        self.attempt(&pinned, &trial_values);
        self.state_json()
    }

    fn cmd_request_pin(&mut self, request: &Value) -> String {
        let idx = match self.lookup(request, "var_id") {
            Ok(idx) => idx,
            Err(reason) => return Self::error_json(&reason),
        };
        let (id, is_pinned) = match self.vars.get(idx) {
            Some(var) => (var.id.clone(), var.pinned),
            None => ("?".to_string(), false),
        };
        if is_pinned {
            return format!(
                "{{\"ok\":true,\"var_id\":{},\"dof\":{},\"candidates\":[]}}",
                json::quoted(&id),
                self.dof()
            );
        }
        let candidates = swap_candidates(&self.eqs, &self.pinned_flags(), idx, N_VARS);
        let mut out = format!(
            "{{\"ok\":true,\"var_id\":{},\"dof\":{},\"candidates\":[",
            json::quoted(&id),
            self.dof() - 1
        );
        for (k, cand) in candidates.iter().enumerate() {
            if k > 0 {
                out.push(',');
            }
            let (cand_id, cand_label, cand_value) = match self.vars.get(*cand) {
                Some(var) => (var.id.clone(), var.label.clone(), var.value),
                None => ("?".to_string(), "?".to_string(), 0.0),
            };
            out.push_str(&format!(
                "{{\"id\":{},\"label\":{},\"value\":{}}}",
                json::quoted(&cand_id),
                json::quoted(&cand_label),
                json::num(cand_value)
            ));
        }
        out.push_str("]}");
        out
    }

    fn cmd_commit_swap(&mut self, request: &Value) -> String {
        let pin_idx = match self.lookup(request, "pin_var_id") {
            Ok(idx) => idx,
            Err(reason) => return Self::error_json(&reason),
        };
        let unpin_idx = match self.lookup(request, "unpin_var_id") {
            Ok(idx) => idx,
            Err(reason) => return Self::error_json(&reason),
        };
        let pin_is_pinned = match self.vars.get(pin_idx) {
            Some(var) => var.pinned,
            None => false,
        };
        if pin_is_pinned {
            return Self::error_json("pin_var_id is already pinned");
        }
        let unpin_is_pinned = match self.vars.get(unpin_idx) {
            Some(var) => var.pinned,
            None => false,
        };
        if !unpin_is_pinned {
            return Self::error_json("unpin_var_id is not currently pinned");
        }
        let candidates = swap_candidates(&self.eqs, &self.pinned_flags(), pin_idx, N_VARS);
        if !candidates.contains(&unpin_idx) {
            let pin_id = match self.vars.get(pin_idx) {
                Some(var) => var.id.clone(),
                None => "?".to_string(),
            };
            let unpin_id = match self.vars.get(unpin_idx) {
                Some(var) => var.id.clone(),
                None => "?".to_string(),
            };
            return Self::error_json(&format!(
                "illegal swap: releasing '{unpin_id}' does not restore a perfect matching when '{pin_id}' is pinned"
            ));
        }
        let value = match request.get("value") {
            Some(v) => match v.as_f64() {
                Some(value) if value.is_finite() => value,
                _ => return Self::error_json("field 'value' must be a finite number"),
            },
            None => match self.vars.get(pin_idx) {
                Some(var) => var.value,
                None => 0.0,
            },
        };
        let mut trial_pinned = self.pinned_flags();
        if let Some(slot) = trial_pinned.get_mut(pin_idx) {
            *slot = true;
        }
        if let Some(slot) = trial_pinned.get_mut(unpin_idx) {
            *slot = false;
        }
        let mut trial_values = self.values();
        if let Some(slot) = trial_values.get_mut(pin_idx) {
            *slot = value;
        }
        self.attempt(&trial_pinned, &trial_values);
        self.state_json()
    }

    fn cmd_restore_pins(&mut self, request: &Value) -> String {
        let pins = match request.get("pins").and_then(Value::as_arr) {
            Some(pins) => pins.to_vec(),
            None => return Self::error_json("missing array field 'pins'"),
        };
        let mut trial_pinned = vec![false; N_VARS];
        let mut trial_values = self.values();
        for entry in &pins {
            let idx = match self.lookup(entry, "var_id") {
                Ok(idx) => idx,
                Err(reason) => return Self::error_json(&reason),
            };
            let value = match entry.get("value").and_then(Value::as_f64) {
                Some(v) if v.is_finite() => v,
                _ => {
                    return Self::error_json(
                        "each pin needs a finite numeric 'value'",
                    )
                }
            };
            let already = match trial_pinned.get(idx) {
                Some(p) => *p,
                None => false,
            };
            if already {
                return Self::error_json("duplicate pin in restore_pins");
            }
            if let Some(slot) = trial_pinned.get_mut(idx) {
                *slot = true;
            }
            if let Some(slot) = trial_values.get_mut(idx) {
                *slot = value;
            }
        }
        let pin_count = trial_pinned.iter().filter(|p| **p).count();
        if N_VARS as i64 - N_EQS as i64 - pin_count as i64 != 0 {
            return Self::error_json(&format!(
                "restore_pins needs exactly {} pins for DOF 0, got {pin_count}",
                N_VARS - N_EQS
            ));
        }
        if !has_perfect_matching(&self.eqs, &trial_pinned, N_VARS) {
            return Self::error_json(
                "restore_pins pin set has no perfect matching (structurally singular)",
            );
        }
        self.attempt(&trial_pinned, &trial_values);
        self.state_json()
    }
}

impl Default for Sim {
    fn default() -> Self {
        Sim::new()
    }
}

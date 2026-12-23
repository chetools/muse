//! Minimal JSON value, serializer and Python-compatible rounding/formatting
//! helpers for the full-payload explorer bridge (cmd 10-13). Zero dependencies.

#[derive(Clone, Debug)]
pub enum J {
    N(f64),
    S(String),
    B(bool),
    Null,
    A(Vec<J>),
    O(Vec<(String, J)>),
}

pub fn n(v: f64) -> J { J::N(v) }
pub fn s(v: &str) -> J { J::S(v.to_string()) }
pub fn b(v: bool) -> J { J::B(v) }
pub fn arr(v: Vec<J>) -> J { J::A(v) }
pub fn obj(v: Vec<(&str, J)>) -> J {
    J::O(v.into_iter().map(|(k, val)| (k.to_string(), val)).collect())
}

impl J {
    pub fn get(&self, key: &str) -> &J {
        match self {
            J::O(pairs) => pairs.iter().find(|(k, _)| k == key).map(|(_, v)| v)
                .unwrap_or_else(|| panic!("missing key {key}")),
            _ => panic!("get({key}) on non-object"),
        }
    }
    pub fn get_opt(&self, key: &str) -> Option<&J> {
        match self {
            J::O(pairs) => pairs.iter().find(|(k, _)| k == key).map(|(_, v)| v),
            _ => None,
        }
    }
    pub fn f(&self, key: &str) -> f64 {
        match self.get(key) { J::N(v) => *v, other => panic!("key {key} not number: {other:?}") }
    }
    pub fn f_or(&self, key: &str, default: f64) -> f64 {
        match self.get_opt(key) { Some(J::N(v)) => *v, _ => default }
    }
    pub fn set(&mut self, key: &str, val: J) {
        if let J::O(pairs) = self {
            if let Some(slot) = pairs.iter_mut().find(|(k, _)| k == key) {
                slot.1 = val;
            } else {
                pairs.push((key.to_string(), val));
            }
        } else { panic!("set({key}) on non-object"); }
    }
    pub fn as_f64(&self) -> f64 {
        match self { J::N(v) => *v, other => panic!("not number: {other:?}") }
    }
    pub fn to_json(&self) -> String {
        let mut out = String::new();
        self.write(&mut out);
        out
    }
    fn write(&self, out: &mut String) {
        match self {
            J::N(v) => {
                if v.is_finite() {
                    // Display gives the shortest round-trip decimal without
                    // exponent notation, which is valid JSON.
                    out.push_str(&format!("{v}"));
                } else {
                    out.push_str("null");
                }
            }
            J::S(v) => write_escaped(v, out),
            J::B(v) => out.push_str(if *v { "true" } else { "false" }),
            J::Null => out.push_str("null"),
            J::A(items) => {
                out.push('[');
                for (i, it) in items.iter().enumerate() {
                    if i > 0 { out.push(','); }
                    it.write(out);
                }
                out.push(']');
            }
            J::O(pairs) => {
                out.push('{');
                for (i, (k, v)) in pairs.iter().enumerate() {
                    if i > 0 { out.push(','); }
                    write_escaped(k, out);
                    out.push(':');
                    v.write(out);
                }
                out.push('}');
            }
        }
    }
}

fn write_escaped(v: &str, out: &mut String) {
    out.push('"');
    for c in v.chars() {
        match c {
            '"' => out.push_str("\\\""),
            '\\' => out.push_str("\\\\"),
            '\n' => out.push_str("\\n"),
            '\r' => out.push_str("\\r"),
            '\t' => out.push_str("\\t"),
            c if (c as u32) < 0x20 => out.push_str(&format!("\\u{:04x}", c as u32)),
            c => out.push(c),
        }
    }
    out.push('"');
}

/// Python round(x, digits): correctly rounded decimal of the binary
/// value, round-half-to-even. Formatting then parsing reproduces that
/// in Rust; scaling by 10^digits first would move boundary cases.
pub fn rnd(x: f64, digits: i32) -> f64 {
    if !x.is_finite() { return x; }
    if digits >= 0 {
        format!("{:.*}", digits as usize, x).parse::<f64>().unwrap_or(x)
    } else {
        let scale = 10f64.powi(-digits);
        rnd(x / scale, 0) * scale
    }
}

/// Python f"{x:,.decimals f}" with thousands separators.
pub fn fmt_c(x: f64, decimals: usize) -> String {
    let raw = format!("{:.*}", decimals, x);
    let (sign, rest) = if let Some(r) = raw.strip_prefix('-') { ("-", r) } else { ("", raw.as_str()) };
    let (int_part, frac_part) = match rest.split_once('.') {
        Some((i, f)) => (i, Some(f)),
        None => (rest, None),
    };
    let mut grouped = String::new();
    for (i, c) in int_part.chars().enumerate() {
        if i > 0 && (int_part.len() - i) % 3 == 0 { grouped.push(','); }
        grouped.push(c);
    }
    match frac_part {
        Some(f) => format!("{sign}{grouped}.{f}"),
        None => format!("{sign}{grouped}"),
    }
}

/// Python f"{x:g}" approximation for the magnitudes used in messages.
pub fn fmt_g(x: f64) -> String {
    if x == x.trunc() && x.abs() < 1e16 {
        format!("{}", x as i64)
    } else {
        let s = format!("{x:.6}");
        s.trim_end_matches('0').trim_end_matches('.').to_string()
    }
}

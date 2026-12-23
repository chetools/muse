//! Full 46-stream explorer: exact Rust port of python/explorer_model.py
//! plus python/balance.py. The Python module remains the reference for
//! build-time prestart data and tests; this port is what runs live in the
//! browser (cmd 10 solve, cmd 11 arbitrary 2D sweep, cmd 12 balance,
//! cmd 13 1D sweep), returning the same JSON payload shape the page
//! already consumes. Parity against the Python reference is checked by
//! rust-wasm/parity_check.py (base, 6 presets, 11x11 sweep, design specs).

use crate::equipment;
use crate::json::{arr, b, fmt_g, n, obj, rnd, s, J};

pub const SPECIES: [&str; 8] = ["H2", "CO", "CO2", "CH4", "N2", "O2", "H2O", "CH3OH"];
pub const MW: [f64; 8] = [2.01588, 28.0101, 44.0095, 16.0425, 28.0134, 31.9988, 18.01528, 32.04186];
const R_GAS: f64 = 8.314462618;

pub const DOF_KEYS: [&str; 8] = ["ng_kg_h", "sc_ratio", "o2_kg_h", "co2_kg_h",
    "p_syn_kpa", "t_syn_c", "purge_frac", "reflux_ratio"];
const DOF_LABELS: [&str; 8] = ["Natural gas feed rate", "Steam-to-carbon molar ratio",
    "Oxygen feed rate (ATR)", "Carbon dioxide make-up rate",
    "Synthesis converter pressure", "Synthesis converter temperature",
    "Loop purge fraction", "Refining column T-402 reflux ratio"];
const DOF_UNITS: [&str; 8] = ["kg/h", "mol/mol", "kg/h", "kg/h", "kPa", "degC", "frac", "mol/mol"];
pub const BASE_INPUTS: [f64; 8] = [38000.0, 0.703, 22000.0, 12000.0, 7150.0, 255.0, 0.036, 1.55];
const DOF_HARD_MIN: [f64; 8] = [15000.0, 0.40, 10000.0, 0.0, 3500.0, 200.0, 0.005, 0.30];
const DOF_HARD_MAX: [f64; 8] = [60000.0, 2.50, 30000.0, 30000.0, 10000.0, 320.0, 0.500, 10.00];
const DOF_STEP: [f64; 8] = [500.0, 0.02, 250.0, 250.0, 100.0, 2.0, 0.002, 0.05];
const DOF_X_LABELS: [&str; 8] = [
    "Natural gas feed rate (kg/h)", "Steam-to-carbon molar ratio (mol/mol)",
    "Oxygen feed rate (ATR) (kg/h)", "Carbon dioxide make-up rate (kg/h)",
    "Synthesis converter pressure (kPa)", "Synthesis converter temperature (degC)",
    "Loop purge fraction (frac)", "Refining column T-402 reflux ratio (mol/mol)"];

fn mw_of(species: &str) -> f64 {
    SPECIES.iter().position(|x| *x == species).map(|i| MW[i]).unwrap_or(0.0)
}
fn sp(v: &J, species: &str) -> f64 { v.f_or(species, 0.0) }
fn sp_obj(vals: [f64; 8]) -> J {
    obj(SPECIES.iter().zip(vals.iter()).map(|(k, v)| (*k, n(*v))).collect())
}
fn sp_sum(v: &J) -> f64 { SPECIES.iter().map(|k| sp(v, k)).sum() }
fn sp_mass(v: &J) -> f64 { SPECIES.iter().map(|k| sp(v, k) * mw_of(k)).sum() }

const STREAM_META: [(&str, &str, &str, &str, Option<&str>); 46] = [
    ("Natural gas feed", "A", "Gas", "Independent Input", Some("ng_kg_h")),
    ("Compressed natural gas", "A", "Gas", "Calculated", Some("ng_kg_h")),
    ("Preheated natural gas", "A", "Gas", "Calculated", Some("ng_kg_h")),
    ("Reformer steam feed", "A", "Vapour", "Mapped Unit Spec", Some("sc_ratio")),
    ("Mixed reformer feed", "A", "Gas", "Calculated", Some("sc_ratio")),
    ("Primary reformer effluent", "A", "Gas", "Calculated", None),
    ("Oxygen feed (suction)", "A", "Gas", "Independent Input", Some("o2_kg_h")),
    ("Compressed oxygen to ATR", "A", "Gas", "Calculated", Some("o2_kg_h")),
    ("ATR effluent (hot syngas)", "A", "Gas", "Calculated", Some("o2_kg_h")),
    ("WHB cooled syngas", "A", "Gas", "Calculated", None),
    ("Cooled wet syngas", "A", "Two-phase", "Calculated", None),
    ("Separated syngas", "A", "Gas", "Calculated", None),
    ("Process condensate", "A", "Liquid", "Calculated", None),
    ("CO2 make-up feed", "A", "Gas", "Independent Input", Some("co2_kg_h")),
    ("Conditioned fresh syngas", "A", "Gas", "Calculated", Some("co2_kg_h")),
    ("Compressed fresh syngas", "B", "Gas", "Mapped Unit Spec", Some("p_syn_kpa")),
    ("Cooled make-up syngas", "B", "Gas", "Calculated", Some("p_syn_kpa")),
    ("Mixed loop gas", "B", "Gas", "Calculated", None),
    ("Preheated converter feed", "B", "Gas", "Calculated", None),
    ("Converter R-403 effluent", "B", "Gas", "Mapped Unit Spec", Some("t_syn_c")),
    ("Partially cooled effluent", "B", "Gas", "Calculated", None),
    ("Cooled separator feed", "B", "Two-phase", "Calculated", None),
    ("Separator V-402 vapour", "B", "Gas", "Calculated", None),
    ("Crude methanol (HP)", "B", "Liquid", "Calculated", None),
    ("Crude methanol (let-down)", "C", "Two-phase", "Calculated", None),
    ("Loop purge gas", "B", "Gas", "Mapped Unit Spec", Some("purge_frac")),
    ("Recycle gas (suction)", "B", "Gas", "Calculated", Some("purge_frac")),
    ("Compressed recycle gas", "B", "Gas", "Calculated", Some("purge_frac")),
    ("T-401 overhead vapour", "C", "Vapour", "Calculated", None),
    ("T-401 condensed overhead", "C", "Two-phase", "Calculated", None),
    ("T-401 reflux (drum out)", "C", "Liquid", "Calculated", None),
    ("Light ends to fuel", "C", "Gas", "Calculated", None),
    ("T-401 bottoms to reboiler", "C", "Liquid", "Calculated", None),
    ("T-401 reboiler boilup", "C", "Vapour", "Calculated", None),
    ("T-401 topping bottoms", "C", "Liquid", "Calculated", None),
    ("T-402 overhead vapour", "C", "Vapour", "Mapped Unit Spec", Some("reflux_ratio")),
    ("T-402 condensed distillate", "C", "Liquid", "Calculated", Some("reflux_ratio")),
    ("T-402 reflux (drum out)", "C", "Liquid", "Mapped Unit Spec", Some("reflux_ratio")),
    ("Refined methanol (warm)", "C", "Liquid", "Calculated", Some("reflux_ratio")),
    ("T-402 bottoms to reboiler", "C", "Liquid", "Calculated", None),
    ("T-402 reboiler boilup", "C", "Vapour", "Calculated", None),
    ("Aqueous bottoms (hot)", "C", "Liquid", "Calculated", None),
    ("Refined methanol product", "C", "Liquid", "Calculated", Some("reflux_ratio")),
    ("Aqueous bottoms (pumped)", "C", "Liquid", "Calculated", None),
    ("T-401 pumped reflux", "C", "Liquid", "Calculated", None),
    ("T-402 pumped reflux", "C", "Liquid", "Mapped Unit Spec", Some("reflux_ratio")),
];

fn solve_r403_equilibrium(n_in: &J, t_c: f64, p_bar: f64, kinetic_approach: bool) -> (J, J) {
    let t_k = t_c + 273.15;
    let p_atm = p_bar / 1.01325;
    let k1 = (-29.07 + 11840.0 / t_k).exp();
    let k2 = (-33.42 + 7247.0 / t_k).exp();
    let ke1 = k1 * p_atm * p_atm;
    let ke2 = k2 * p_atm * p_atm;
    let (nh2, nco, nco2, nch4, nn2, nh2o, nmeoh) = (
        sp(n_in, "H2"), sp(n_in, "CO"), sp(n_in, "CO2"), sp(n_in, "CH4"),
        sp(n_in, "N2"), sp(n_in, "H2O"), sp(n_in, "CH3OH"));
    let ntot0 = nh2 + nco + nco2 + nch4 + nn2 + nh2o + nmeoh;
    if ntot0 <= 1e-12 {
        return (n_in.clone(), obj(vec![("converged", b(true)), ("xi1", n(0.0)), ("xi2", n(0.0))]));
    }
    let solve_xi1 = |x2: f64| -> f64 {
        let lo = -nmeoh - x2 + 1e-12;
        let hi = nco.min((nh2 - 3.0 * x2) / 2.0) - 1e-12;
        if hi <= lo { return lo.max(hi.min(0.0)); }
        let f1 = |x1: f64| -> f64 {
            let c_co = nco - x1;
            let c_h2 = nh2 - 2.0 * x1 - 3.0 * x2;
            let c_me = nmeoh + x1 + x2;
            let nt = ntot0 - 2.0 * (x1 + x2);
            if c_co <= 0.0 || c_h2 <= 0.0 || c_me <= 0.0 || nt <= 0.0 {
                return if x1 > 0.0 { 1e9 } else { -1e9 };
            }
            let lhs = (c_me / nt) / ((c_co / nt) * (c_h2 / nt).powi(2));
            lhs.max(1e-300).ln() - ke1.max(1e-300).ln()
        };
        let (mut a, mut bb) = (lo, hi);
        if f1(a) >= 0.0 { return a; }
        if f1(bb) <= 0.0 { return bb; }
        for _ in 0..32 {
            let m = 0.5 * (a + bb);
            let fm = f1(m);
            if fm.abs() < 1e-8 || (bb - a) < 1e-8 * 1.0f64.max(m.abs()) { return m; }
            if fm < 0.0 { a = m; } else { bb = m; }
        }
        0.5 * (a + bb)
    };
    let solve_xi2 = |x1: f64| -> f64 {
        let lo = (-nh2o).max(-nmeoh - x1) + 1e-12;
        let hi = nco2.min((nh2 - 2.0 * x1) / 3.0) - 1e-12;
        if hi <= lo { return lo.max(hi.min(0.0)); }
        let f2 = |x2: f64| -> f64 {
            let c_co2 = nco2 - x2;
            let c_h2 = nh2 - 2.0 * x1 - 3.0 * x2;
            let c_me = nmeoh + x1 + x2;
            let c_w = nh2o + x2;
            let nt = ntot0 - 2.0 * (x1 + x2);
            if c_co2 <= 0.0 || c_h2 <= 0.0 || c_me <= 0.0 || c_w <= 0.0 || nt <= 0.0 {
                return if x2 > 0.0 { 1e9 } else { -1e9 };
            }
            let lhs = ((c_me / nt) * (c_w / nt)) / ((c_co2 / nt) * (c_h2 / nt).powi(3));
            lhs.max(1e-300).ln() - ke2.max(1e-300).ln()
        };
        let (mut a, mut bb) = (lo, hi);
        if f2(a) >= 0.0 { return a; }
        if f2(bb) <= 0.0 { return bb; }
        for _ in 0..32 {
            let m = 0.5 * (a + bb);
            let fm = f2(m);
            if fm.abs() < 1e-8 || (bb - a) < 1e-8 * 1.0f64.max(m.abs()) { return m; }
            if fm < 0.0 { a = m; } else { bb = m; }
        }
        0.5 * (a + bb)
    };
    let (mut xi1, mut xi2) = (0.0, 0.0);
    let mut converged = false;
    for _ in 0..40 {
        let x1_new = solve_xi1(xi2);
        let x2_new = solve_xi2(x1_new);
        let err = (x1_new - xi1).abs() + (x2_new - xi2).abs();
        xi1 = x1_new;
        xi2 = x2_new;
        if err < 1e-6 * 1.0f64.max(ntot0) { converged = true; break; }
    }
    let mut eta_kin = 1.0;
    if kinetic_approach {
        eta_kin = 1.0 / (1.0 + (-0.085 * (t_c - 226.0)).exp());
        xi1 *= eta_kin;
        xi2 *= eta_kin;
    }
    let n_out = sp_obj([
        0.0f64.max(nh2 - 2.0 * xi1 - 3.0 * xi2),
        0.0f64.max(nco - xi1),
        0.0f64.max(nco2 - xi2),
        nch4, nn2, 0.0,
        0.0f64.max(nh2o + xi2),
        0.0f64.max(nmeoh + xi1 + xi2),
    ]);
    (n_out, obj(vec![("converged", b(converged)), ("xi1", n(xi1)), ("xi2", n(xi2)), ("eta_kin", n(eta_kin))]))
}

fn antoine_psat_kpa(comp: &str, t_c: f64) -> f64 {
    if comp == "CH3OH" {
        100.0 * 10f64.powf(5.20409 - 1581.341 / (t_c + 239.650))
    } else {
        100.0 * 10f64.powf(5.11564 - 1687.537 / (t_c + 230.170))
    }
}

fn nrtl_gamma(x1_in: f64, t_k: f64) -> (f64, f64) {
    let x1 = 1e-12f64.max((1.0f64 - 1e-12).min(x1_in));
    let x2 = 1.0 - x1;
    let alpha = 0.2994;
    let tau12 = -0.35 + 115.0 / t_k;
    let tau21 = 0.92 + 125.0 / t_k;
    let g12 = (-alpha * tau12).exp();
    let g21 = (-alpha * tau21).exp();
    let d1 = x1 + x2 * g21;
    let d2 = x2 + x1 * g12;
    let ln_g1 = x2 * x2 * (tau21 * (g21 / d1).powi(2) + tau12 * g12 / (d2 * d2));
    let ln_g2 = x1 * x1 * (tau12 * (g12 / d2).powi(2) + tau21 * g21 / (d1 * d1));
    (ln_g1.exp(), ln_g2.exp())
}

fn meoh_h2o_bubble(x1: f64, p_kpa: f64) -> (f64, f64) {
    let (mut lo, mut hi) = (40.0, 200.0);
    for _ in 0..32 {
        let mid = 0.5 * (lo + hi);
        let (g1, g2) = nrtl_gamma(x1, mid + 273.15);
        let ptot = x1 * g1 * antoine_psat_kpa("CH3OH", mid)
            + (1.0 - x1) * g2 * antoine_psat_kpa("H2O", mid);
        if ptot < p_kpa { lo = mid; } else { hi = mid; }
    }
    let t_b = 0.5 * (lo + hi);
    let (g1, _) = nrtl_gamma(x1, t_b + 273.15);
    let y1 = 1.0f64.min(0.0f64.max(x1 * g1 * antoine_psat_kpa("CH3OH", t_b) / p_kpa));
    (t_b, y1)
}

fn nrtl_vle_table(p_avg: f64) -> (usize, Vec<f64>, Vec<f64>) {
    let n_tab = 80usize;
    let xs: Vec<f64> = (0..=n_tab).map(|i| i as f64 / n_tab as f64).collect();
    let ys: Vec<f64> = xs.iter().map(|&x| {
        if x <= 0.0 { 0.0 } else if x >= 1.0 { 1.0 } else { meoh_h2o_bubble(x, p_avg).1 }
    }).collect();
    (n_tab, xs, ys)
}

fn solve_t402_nrtl_column(z_meoh: f64, f_kmol_h: f64, d_kmol_h: f64, r: f64,
    p_top_kpa: f64, n_stages: i64, feed_stage: i64, stage_eff: f64) -> J {
    let b_kmol_h = f_kmol_h - d_kmol_h;
    if f_kmol_h <= 0.0 || d_kmol_h <= 0.0 || b_kmol_h <= 0.0 || r <= 0.05 {
        return obj(vec![
            ("converged", b(false)), ("reason", s("invalid_column_rates")),
            ("x_D", n(0.0)), ("x_B", n(1.0)), ("w_meoh_D", n(0.0)), ("w_h2o_B", n(0.0)),
            ("T_top_c", n(65.0)), ("T_bot_c", n(110.0)), ("Q_cond_kw", n(0.0)),
            ("Q_reb_kw", n(0.0)), ("flood_frac", n(0.0))]);
    }
    let mut xd_min = 1e-6f64.max((f_kmol_h * z_meoh - b_kmol_h) / d_kmol_h);
    let mut xd_max = (1.0f64 - 1e-6).min((f_kmol_h * z_meoh) / d_kmol_h);
    if xd_max <= xd_min { xd_min = 1e-5; xd_max = 1.0 - 1e-5; }
    let l_rect = r * d_kmol_h;
    let v_rect = (r + 1.0) * d_kmol_h;
    let l_strip = l_rect + f_kmol_h;
    let v_strip = v_rect;
    let n_eq_rect = 2i64.max(((feed_stage - 1) as f64 * stage_eff).round() as i64);
    let n_eq_strip = 2i64.max(((n_stages - feed_stage + 1) as f64 * stage_eff).round() as i64);
    let p_bot_kpa = p_top_kpa + 25.0;
    let p_avg = 0.5 * (p_top_kpa + p_bot_kpa);
    let (n_tab, xs_tab, ys_tab) = nrtl_vle_table(p_avg);
    let x_eq_from_y = |y_target: f64| -> f64 {
        if y_target <= 0.0 { return 0.0; }
        if y_target >= 1.0 { return 1.0; }
        let (mut lo_i, mut hi_i) = (0usize, n_tab);
        while hi_i - lo_i > 1 {
            let mid = (lo_i + hi_i) / 2;
            if ys_tab[mid] < y_target { lo_i = mid; } else { hi_i = mid; }
        }
        let (y0, y1) = (ys_tab[lo_i], ys_tab[hi_i]);
        if y1 <= y0 { return xs_tab[lo_i]; }
        let t = (y_target - y0) / (y1 - y0);
        xs_tab[lo_i] + t * (xs_tab[hi_i] - xs_tab[lo_i])
    };
    let stage_mismatch = |xd: f64| -> f64 {
        let xb_req = (f_kmol_h * z_meoh - d_kmol_h * xd) / b_kmol_h;
        let mut x_curr = x_eq_from_y(xd);
        let slope_r = l_rect / v_rect;
        let inter_r = (d_kmol_h / v_rect) * xd;
        for _ in 0..(n_eq_rect - 1) {
            let y_next = slope_r * x_curr + inter_r;
            let x_next = x_eq_from_y(y_next);
            if x_next >= x_curr - 1e-12 { return x_curr - xb_req; }
            x_curr = x_next;
            if x_curr <= z_meoh { break; }
        }
        let slope_s = l_strip / v_strip;
        let inter_s = -(b_kmol_h / v_strip) * xb_req;
        for _ in 0..n_eq_strip {
            let y_next = slope_s * x_curr + inter_s;
            if y_next <= 0.0 { x_curr = 0.0; break; }
            let x_next = x_eq_from_y(y_next);
            if x_next >= x_curr - 1e-12 { break; }
            x_curr = x_next;
        }
        x_curr - xb_req
    };
    let (mut a, mut bb) = (xd_min, xd_max);
    let xd_sol = if stage_mismatch(a) >= 0.0 {
        a
    } else if stage_mismatch(bb) <= 0.0 {
        bb
    } else {
        for _ in 0..30 {
            let m = 0.5 * (a + bb);
            let fm = stage_mismatch(m);
            if fm.abs() < 1e-7 || (bb - a) < 1e-7 { a = m; bb = m; break; }
            if fm < 0.0 { a = m; } else { bb = m; }
        }
        0.5 * (a + bb)
    };
    let xb_sol = 0.0f64.max(1.0f64.min((f_kmol_h * z_meoh - d_kmol_h * xd_sol) / b_kmol_h));
    let (t_top_c, _) = meoh_h2o_bubble(xd_sol, p_top_kpa);
    let (t_bot_c, _) = meoh_h2o_bubble(xb_sol, p_bot_kpa);
    let m_me_d = xd_sol * mw_of("CH3OH");
    let m_w_d = (1.0 - xd_sol) * mw_of("H2O");
    let w_meoh_d = m_me_d / (m_me_d + m_w_d);
    let m_me_b = xb_sol * mw_of("CH3OH");
    let m_w_b = (1.0 - xb_sol) * mw_of("H2O");
    let w_h2o_b = m_w_b / (m_me_b + m_w_b);
    let p_corr = 0.85f64.max(1.0 - 0.015 * (p_top_kpa - 145.0) / 100.0);
    let dh_top = (xd_sol * 35200.0 + (1.0 - xd_sol) * 40650.0) * p_corr;
    let dh_bot = (xb_sol * 35200.0 + (1.0 - xb_sol) * 40650.0) * p_corr;
    let q_cond_kw = -(v_rect * dh_top) / 3600.0;
    let q_reb_kw = (v_strip * dh_bot) / 3600.0 * 1.02;
    let v_base = (1.35 + 1.0) * (65000.0 / mw_of("CH3OH"));
    let flood_frac = 0.62 * (v_rect / 1.0f64.max(v_base)) * (145.0 / 80.0f64.max(p_top_kpa)).sqrt();
    obj(vec![
        ("converged", b(true)), ("reason", s("converged")),
        ("x_D", n(xd_sol)), ("x_B", n(xb_sol)),
        ("w_meoh_D", n(w_meoh_d)), ("w_h2o_B", n(w_h2o_b)), ("w_h2o_D", n(1.0 - w_meoh_d)),
        ("T_top_c", n(t_top_c)), ("T_bot_c", n(t_bot_c)),
        ("Q_cond_kw", n(q_cond_kw)), ("Q_reb_kw", n(q_reb_kw)),
        ("L_reflux_kmol_h", n(l_rect)), ("V_boilup_kmol_h", n(v_strip)),
        ("flood_frac", n(flood_frac))])
}

fn polytropic_power_kw(m_kg_h: f64, mw_mix: f64, t_in_c: f64, p_in_kpa: f64,
    p_out_kpa: f64, gamma: f64) -> f64 {
    let (z, eta_p) = (0.98, 0.78);
    if m_kg_h <= 0.0 || p_out_kpa <= p_in_kpa || p_in_kpa <= 0.0 { return 0.0; }
    let pr = p_out_kpa / p_in_kpa;
    let n_stages = if pr <= 3.0 { 1.0 } else if pr <= 9.0 { 2.0 } else { 3.0 };
    let t_in_k = t_in_c + 273.15;
    let m_poly = (gamma - 1.0) / (gamma * eta_p);
    let pr_stage = pr.powf(1.0 / n_stages);
    let m_kg_s = m_kg_h / 3600.0;
    let w_poly = n_stages * (z * R_GAS * t_in_k / 2.0f64.max(mw_mix))
        * (1.0 / m_poly) * (pr_stage.powf(m_poly) - 1.0);
    0.0f64.max((m_kg_s * w_poly) / eta_p)
}

fn stream_dict(sid: usize, mass_kg_h: f64, t_c: f64, p_kpa: f64, n_comp: &J) -> J {
    let (name, section, phase, dof_role, dof_key) = STREAM_META[sid - 1];
    let (mut ntot, mut mol_pct, mut wt_pct, mut mw_mix) = (0.0, obj(vec![]), obj(vec![]), 0.0);
    if sp_sum(n_comp) != 0.0 {
        let mtot = sp_mass(n_comp);
        if mtot > 1e-9 {
            let scale = if mass_kg_h > 0.0 { mass_kg_h / mtot } else { 1.0 };
            let n_scaled: Vec<f64> = SPECIES.iter().map(|k| sp(n_comp, k) * scale).collect();
            ntot = n_scaled.iter().sum();
            mol_pct = obj(SPECIES.iter().zip(n_scaled.iter())
                .filter(|(_, v)| **v > 1e-6)
                .map(|(k, v)| (*k, n(rnd(100.0 * v / 1e-12f64.max(ntot), 3)))).collect());
            wt_pct = obj(SPECIES.iter().zip(n_scaled.iter())
                .filter(|(_, v)| **v > 1e-6)
                .map(|(k, v)| (*k, n(rnd(100.0 * v * mw_of(k) / 1e-12f64.max(mass_kg_h), 3)))).collect());
            mw_mix = mass_kg_h / 1e-12f64.max(ntot);
        }
    }
    obj(vec![
        ("id", n(sid as f64)), ("name", s(name)), ("section", s(section)),
        ("phase", s(phase)), ("dof_role", s(dof_role)),
        ("dof_key", match dof_key { Some(k) => s(k), None => J::Null }),
        ("flow_kg_h", n(rnd(mass_kg_h, 1))), ("molar_kmol_h", n(rnd(ntot, 1))),
        ("mw", n(rnd(mw_mix, 2))), ("T_c", n(rnd(t_c, 2))), ("P_kpa", n(rnd(p_kpa, 1))),
        ("mol_pct", mol_pct), ("wt_pct", wt_pct), ("note", s(""))])
}

pub fn validate_inputs(raw: &[f64; 8]) -> Result<[f64; 8], String> {
    let mut clean = [0.0; 8];
    for i in 0..8 {
        let val = raw[i];
        if !val.is_finite() {
            return Err(format!("{} must be a finite number.", DOF_LABELS[i]));
        }
        if val < DOF_HARD_MIN[i] || val > DOF_HARD_MAX[i] {
            return Err(format!("{} ({} {}) is outside hard physical bounds [{}, {} {}].",
                DOF_LABELS[i], fmt_g(val), DOF_UNITS[i],
                fmt_g(DOF_HARD_MIN[i]), fmt_g(DOF_HARD_MAX[i]), DOF_UNITS[i]));
        }
        clean[i] = val;
    }
    Ok(clean)
}

fn solve_section_a(inp: &[f64; 8]) -> J {
    let (ng_kg, sc, o2_kg, co2_kg) = (inp[0], inp[1], inp[2], inp[3]);
    let mw_ng = 0.985 * mw_of("CH4") + 0.015 * mw_of("N2");
    let n_ng = ng_kg / mw_ng;
    let n_ch4_in = 0.985 * n_ng;
    let n_n2_in = 0.015 * n_ng;
    let n_stm_in = sc * n_ch4_in;
    let steam_kg = n_stm_in * mw_of("H2O");
    let n_o2_in = o2_kg / mw_of("O2");
    let n_co2_add = co2_kg / mw_of("CO2");
    let conv_r401 = 0.55f64.min(0.18f64.max(0.32 * (sc / 0.703).powf(0.35)));
    let xi_smr1 = conv_r401 * n_ch4_in;
    let xi_wgs1 = 0.25 * xi_smr1;
    // Species order H2, CO, CO2, CH4, N2, O2, H2O, CH3OH.
    let n_r401 = sp_obj([3.0 * xi_smr1 + xi_wgs1, xi_smr1 - xi_wgs1, xi_wgs1,
        n_ch4_in - xi_smr1, n_n2_in, 0.0,
        1.0f64.max(n_stm_in - xi_smr1 - xi_wgs1), 0.0]);
    let o2_ref = 22000.0 * (ng_kg / 38000.0);
    let t_atr_c = 750.0f64.max(1350.0f64.min(
        1050.0 + 520.0 * (o2_kg / 1.0f64.max(o2_ref) - 1.0) - 110.0 * (sc - 0.703)));
    let slip_frac = 0.25f64.min(0.005f64.max(0.025 * (-0.0085 * (t_atr_c - 1050.0)).exp()));
    let n_ch4_out = slip_frac * n_ch4_in;
    let c_tot = n_ch4_in;
    let h_tot = 4.0 * n_ch4_in + 2.0 * n_stm_in;
    let o_tot = n_stm_in + 2.0 * n_o2_in;
    let c_ox = 1.0f64.max(c_tot - n_ch4_out);
    let f_co2_atr = 0.45f64.min(0.08f64.max(0.175 + 0.14 * (sc - 0.703) - 0.00025 * (t_atr_c - 1050.0)));
    let n_co2_atr = f_co2_atr * c_ox;
    let n_co_atr = c_ox - n_co2_atr;
    let n_h2o_atr = 1.0f64.max(o_tot - n_co_atr - 2.0 * n_co2_atr);
    let n_h2_atr = 1.0f64.max(0.5 * (h_tot - 4.0 * n_ch4_out - 2.0 * n_h2o_atr));
    let n_atr = sp_obj([n_h2_atr, n_co_atr, n_co2_atr, n_ch4_out, n_n2_in, 0.0, n_h2o_atr, 0.0]);
    let atr_mass = sp_mass(&n_atr);
    let p_sat_w40 = antoine_psat_kpa("H2O", 40.0);
    let n_dry = n_h2_atr + n_co_atr + n_co2_atr + n_ch4_out + n_n2_in;
    let n_w_vap = n_h2o_atr.min(n_dry * (p_sat_w40 / 3350.0));
    let n_cond = 0.0f64.max(n_h2o_atr - n_w_vap);
    let cond_kg = n_cond * mw_of("H2O");
    let mut n_sep = n_atr.clone();
    n_sep.set("H2O", n(n_w_vap));
    let sep_gas_kg = sp_mass(&n_sep);
    let mut n_fresh = n_sep.clone();
    n_fresh.set("CO2", n(sp(&n_fresh, "CO2") + n_co2_add));
    let fresh_kg = sp_mass(&n_fresh);
    let denom_sn = 1e-6f64.max(sp(&n_fresh, "CO") + sp(&n_fresh, "CO2"));
    let s_n = (sp(&n_fresh, "H2") - sp(&n_fresh, "CO2")) / denom_sn;
    let f_smr_split = 0.38;
    let sc_local_r401 = sc / f_smr_split;
    let o2_to_c = n_o2_in / 1.0f64.max(n_ch4_in);
    let q_smr_rxn_kw = 0.0f64.max((xi_smr1 * 206.1 - xi_wgs1 * 41.2) / 3.6);
    let q_smr_sens_kw = ((f_smr_split * ng_kg * 2.8 + steam_kg * 2.15) * (850.0 - 380.0)) / 3600.0;
    let q_r401_abs_kw = q_smr_rxn_kw + q_smr_sens_kw;
    let q_r401_fired_kw = q_r401_abs_kw / 0.85;
    let q_whb_kw = (atr_mass / 3600.0) * 2.15 * 0.0f64.max(t_atr_c - 300.0);
    let stm_gen_whb_kg_h = (q_whb_kw * 3600.0) / 2100.0 * 0.85;
    obj(vec![
        ("f_smr_split", n(f_smr_split)), ("sc_local_r401", n(sc_local_r401)),
        ("o2_to_c", n(o2_to_c)), ("q_r401_abs_kw", n(q_r401_abs_kw)),
        ("q_r401_fired_kw", n(q_r401_fired_kw)),
        ("ng_kg_h", n(ng_kg)), ("steam_kg_h", n(steam_kg)),
        ("o2_kg_h", n(o2_kg)), ("co2_kg_h", n(co2_kg)), ("T_atr_c", n(t_atr_c)),
        ("n_ng", sp_obj([0.0, 0.0, 0.0, n_ch4_in, n_n2_in, 0.0, 0.0, 0.0])),
        ("n_stm", sp_obj([0.0, 0.0, 0.0, 0.0, 0.0, 0.0, n_stm_in, 0.0])),
        ("n_mix_r401", sp_obj([0.0, 0.0, 0.0, n_ch4_in, n_n2_in, 0.0, n_stm_in, 0.0])),
        ("n_r401", n_r401),
        ("n_o2", sp_obj([0.0, 0.0, 0.0, 0.0, 0.0, n_o2_in, 0.0, 0.0])),
        ("n_atr", n_atr), ("atr_mass_kg_h", n(atr_mass)),
        ("n_sep", n_sep), ("sep_gas_kg_h", n(sep_gas_kg)),
        ("n_cond", sp_obj([0.0, 0.0, 0.0, 0.0, 0.0, 0.0, n_cond, 0.0])),
        ("cond_kg_h", n(cond_kg)),
        ("n_co2", sp_obj([0.0, 0.0, n_co2_add, 0.0, 0.0, 0.0, 0.0, 0.0])),
        ("n_fresh", n_fresh), ("fresh_syngas_kg_h", n(fresh_kg)),
        ("S_N", n(s_n)), ("q_whb_kw", n(q_whb_kw)),
        ("stm_gen_whb_kg_h", n(stm_gen_whb_kg_h))])
}

fn solve_section_b(inp: &[f64; 8], sec_a: &J, kinetic_approach: bool) -> J {
    let p_syn_kpa = inp[4];
    let p_syn_bar = p_syn_kpa / 100.0;
    let t_syn_c = inp[5];
    let phi_purge = inp[6];
    let n_fresh = sec_a.get("n_fresh").clone();
    let p_sep_kpa = 1000.0f64.max(p_syn_kpa - 150.0);
    let k_meoh_vap = 0.25f64.min(0.015f64.max(antoine_psat_kpa("CH3OH", 40.0) / p_sep_kpa * 1.15));
    let k_h2o_vap = 0.08f64.min(0.002f64.max(antoine_psat_kpa("H2O", 40.0) / p_sep_kpa * 1.05));
    let f_diss_co2 = 0.08f64.min(0.018 * (p_sep_kpa / 7000.0));
    let f_diss_ch4 = 0.02f64.min(0.0025 * (p_sep_kpa / 7000.0));
    let rec_n2_exact = sp(&n_fresh, "N2") * (1.0 - phi_purge) / 1e-6f64.max(phi_purge);
    let alpha_ch4 = (1.0 - f_diss_ch4) * (1.0 - phi_purge);
    let rec_ch4_exact = sp(&n_fresh, "CH4") * alpha_ch4 / 1e-6f64.max(1.0 - alpha_ch4);
    let inert_mult = 40.0f64.min((1.0 - phi_purge) / 0.005f64.max(phi_purge));
    let mut rec = [0.0; 8];
    for (i, sp_name) in SPECIES.iter().enumerate() {
        rec[i] = match *sp_name {
            "N2" => rec_n2_exact,
            "CH4" => rec_ch4_exact,
            "H2" | "CO" | "CO2" => sp(&n_fresh, sp_name) * 8.0f64.min(0.35 * inert_mult),
            _ => 0.0,
        };
    }
    let mut prev_x: Option<[f64; 8]> = None;
    let mut prev_g: Option<[f64; 8]> = None;
    let max_iter = 100;
    let mut converged = false;
    let mut reason = "max_iter";
    let mut n_feed_r403 = sp_obj([0.0; 8]);
    let mut n_out_r403 = sp_obj([0.0; 8]);
    let mut n_vap = sp_obj([0.0; 8]);
    let mut n_crude = sp_obj([0.0; 8]);
    let mut rxn_meta = obj(vec![]);
    let mut it = 0;
    for iter in 1..=max_iter {
        it = iter;
        let feed: [f64; 8] = std::array::from_fn(|i| sp(&n_fresh, SPECIES[i]) + rec[i]);
        n_feed_r403 = sp_obj(feed);
        let (out, meta) = solve_r403_equilibrium(&n_feed_r403, t_syn_c, p_syn_bar, kinetic_approach);
        n_out_r403 = out;
        rxn_meta = meta;
        let mut crude = [0.0; 8];
        let mut vap = [0.0; 8];
        for (i, sp_name) in SPECIES.iter().enumerate() {
            let val = sp(&n_out_r403, sp_name);
            match *sp_name {
                "CH3OH" => { vap[i] = val * k_meoh_vap; crude[i] = val - vap[i]; }
                "H2O" => { vap[i] = val * k_h2o_vap; crude[i] = val - vap[i]; }
                "CO2" => { crude[i] = val * f_diss_co2; vap[i] = val - crude[i]; }
                "CH4" | "CO" => { crude[i] = val * f_diss_ch4; vap[i] = val - crude[i]; }
                _ => { vap[i] = val; }
            }
        }
        n_crude = sp_obj(crude);
        n_vap = sp_obj(vap);
        let g_rec: [f64; 8] = std::array::from_fn(|i| (1.0 - phi_purge) * vap[i]);
        let total_scale = 1.0f64.max(g_rec.iter().sum());
        let rel_err: f64 = (0..8).map(|i| (g_rec[i] - rec[i]).abs()).sum::<f64>() / total_scale;
        if !rel_err.is_finite() || total_scale > 1e7 {
            return obj(vec![
                ("converged", b(false)), ("reason", s("diverged_inert_runaway")),
                ("iterations", n(it as f64)),
                ("error", s("Recycle loop diverged due to unbounded inert accumulation; raise purge fraction."))]);
        }
        if rel_err < 1e-5 {
            rec = g_rec;
            converged = true;
            reason = "converged";
            break;
        }
        if let (Some(px), Some(pg)) = (prev_x, prev_g) {
            let mut next_rec = [0.0; 8];
            for (i, sp_name) in SPECIES.iter().enumerate() {
                if *sp_name == "N2" { next_rec[i] = rec_n2_exact; continue; }
                if *sp_name == "CH4" { next_rec[i] = rec_ch4_exact; continue; }
                let dx = rec[i] - px[i];
                let dg = g_rec[i] - pg[i];
                let q = if dx.abs() > 1e-9 {
                    let slope = dg / dx;
                    if (1.0 - slope).abs() > 1e-5 {
                        (-15.0f64).max(0.2f64.min(slope / (slope - 1.0)))
                    } else { -5.0 }
                } else { 0.0 };
                next_rec[i] = 0.0f64.max(q * rec[i] + (1.0 - q) * g_rec[i]);
            }
            prev_x = Some(rec);
            prev_g = Some(g_rec);
            rec = next_rec;
        } else {
            prev_x = Some(rec);
            prev_g = Some(g_rec);
            rec = std::array::from_fn(|i| 0.6 * g_rec[i] + 0.4 * rec[i]);
        }
    }
    if !converged {
        return obj(vec![
            ("converged", b(false)), ("reason", s(reason)),
            ("iterations", n(max_iter as f64)),
            ("error", s("Synthesis recycle loop did not converge within 100 iterations; check purge fraction."))]);
    }
    let n_purge = sp_obj(std::array::from_fn(|i| phi_purge * sp(&n_vap, SPECIES[i])));
    let crude_kg = sp_mass(&n_crude);
    let vap_kg = sp_mass(&n_vap);
    let purge_kg = sp_mass(&n_purge);
    let n_rec = sp_obj(rec);
    let rec_kg = sp_mass(&n_rec);
    let conv_feed_kg = sp_mass(&n_feed_r403);
    let co_in = 1e-6f64.max(sp(&n_feed_r403, "CO") + sp(&n_feed_r403, "CO2"));
    let co_out = sp(&n_out_r403, "CO") + sp(&n_out_r403, "CO2");
    let per_pass_conv = 0.0f64.max(100.0 * (co_in - co_out) / co_in);
    let c_fresh = 1e-6f64.max(sp(&n_fresh, "CO") + sp(&n_fresh, "CO2") + sp(&n_fresh, "CH4"));
    let overall_c_eff = 100.0 * sp(&n_crude, "CH3OH") / c_fresh;
    let ntot_feed = 1e-6f64.max(sp_sum(&n_feed_r403));
    let inert_mol_pct = 100.0 * (sp(&n_feed_r403, "CH4") + sp(&n_feed_r403, "N2")) / ntot_feed;
    let q_rxn_kw = 0.0f64.max((rxn_meta.f_or("xi1", 0.0) * 90800.0
        + rxn_meta.f_or("xi2", 0.0) * 49200.0) / 3600.0);
    let stm_gen_r403_kg_h = (q_rxn_kw * 3600.0) / 2100.0 * 0.85;
    obj(vec![
        ("converged", b(true)), ("reason", s("converged")), ("iterations", n(it as f64)),
        ("n_feed_r403", n_feed_r403), ("n_out_r403", n_out_r403),
        ("n_vap", n_vap), ("n_crude", n_crude), ("n_purge", n_purge), ("n_rec", n_rec),
        ("crude_kg_h", n(crude_kg)), ("vap_kg_h", n(vap_kg)),
        ("purge_kg_h", n(purge_kg)), ("recycle_kg_h", n(rec_kg)),
        ("conv_feed_kg_h", n(conv_feed_kg)),
        ("per_pass_co_conv_pct", n(per_pass_conv)),
        ("overall_c_eff_pct", n(overall_c_eff)), ("inert_mol_pct", n(inert_mol_pct)),
        ("q_rxn_kw", n(q_rxn_kw)), ("stm_gen_r403_kg_h", n(stm_gen_r403_kg_h))])
}

fn solve_section_c(inp: &[f64; 8], sec_b: &J) -> J {
    let n_crude = sec_b.get("n_crude").clone();
    let r = inp[7];
    let mut le = [0.0; 8];
    let mut top_bot = [0.0; 8];
    for (i, sp_name) in SPECIES.iter().enumerate() {
        match *sp_name {
            "H2" | "CO" | "CO2" | "CH4" | "N2" | "O2" => le[i] = sp(&n_crude, sp_name),
            "CH3OH" => { le[i] = 0.015 * sp(&n_crude, sp_name); top_bot[i] = sp(&n_crude, sp_name) - le[i]; }
            "H2O" => top_bot[i] = sp(&n_crude, sp_name),
            _ => {}
        }
    }
    let n_le = sp_obj(le);
    let n_top_bot = sp_obj(top_bot);
    let le_kg = sp_mass(&n_le);
    let top_bot_kg = sp_mass(&n_top_bot);
    let n_me_f = 1.0f64.max(sp(&n_top_bot, "CH3OH"));
    let n_w_f = (0.06 * n_me_f).max(sp(&n_top_bot, "H2O"));
    let f_kmol = n_me_f + n_w_f;
    let z_meoh = n_me_f / f_kmol;
    let d_kmol = n_me_f * 0.9985;
    let b_kmol = 0.5f64.max(f_kmol - d_kmol);
    let col = solve_t402_nrtl_column(z_meoh, f_kmol, d_kmol, r, 145.0, 60, 40, 0.78);
    let mut dist = [0.0; 8];
    dist[7] = d_kmol * col.f("x_D");
    dist[6] = d_kmol * (1.0 - col.f("x_D"));
    let mut bot = [0.0; 8];
    bot[7] = b_kmol * col.f("x_B");
    bot[6] = b_kmol * (1.0 - col.f("x_B"));
    let n_dist = sp_obj(dist);
    let n_bot = sp_obj(bot);
    let refined_kg = sp(&n_dist, "CH3OH") * mw_of("CH3OH") + sp(&n_dist, "H2O") * mw_of("H2O");
    let aq_bot_kg = sp(&n_bot, "CH3OH") * mw_of("CH3OH") + sp(&n_bot, "H2O") * mw_of("H2O");
    let reflux_t402_kg = col.f_or("L_reflux_kmol_h", 0.0)
        * (col.f("x_D") * mw_of("CH3OH") + (1.0 - col.f("x_D")) * mw_of("H2O"));
    obj(vec![
        ("n_le", n_le), ("le_kg_h", n(le_kg)),
        ("n_top_bot", n_top_bot), ("top_bot_kg_h", n(top_bot_kg)),
        ("n_dist", n_dist), ("n_bot", n_bot),
        ("refined_kg_h", n(refined_kg)), ("aq_bot_kg_h", n(aq_bot_kg)),
        ("reflux_t402_kg_h", n(reflux_t402_kg)),
        ("q_reb_t401_kw", n(0.22 * col.f("Q_reb_kw"))), ("col", col)])
}

fn assemble_streams(inp: &[f64; 8], sec_a: &J, sec_b: &J, sec_c: &J) -> J {
    let (p_syn, t_syn) = (inp[4], inp[5]);
    let t_atr = sec_a.f("T_atr_c");
    let col = sec_c.get("col");
    let (t_top, t_bot) = (col.f("T_top_c"), col.f("T_bot_c"));
    let ng_kg = sec_a.f("ng_kg_h");
    let stm_kg = sec_a.f("steam_kg_h");
    let mix_r401_kg = ng_kg + stm_kg;
    let o2_kg = sec_a.f("o2_kg_h");
    let atr_kg = sec_a.f("atr_mass_kg_h");
    let sep_kg = sec_a.f("sep_gas_kg_h");
    let cond_kg = sec_a.f("cond_kg_h");
    let co2_kg = sec_a.f("co2_kg_h");
    let fresh_kg = sec_a.f("fresh_syngas_kg_h");
    let conv_kg = sec_b.f("conv_feed_kg_h");
    let vap_kg = sec_b.f("vap_kg_h");
    let crude_kg = sec_b.f("crude_kg_h");
    let purge_kg = sec_b.f("purge_kg_h");
    let rec_kg = sec_b.f("recycle_kg_h");
    let le_kg = sec_c.f("le_kg_h");
    let t401_ref_kg = 1.25 * le_kg;
    let t401_ovh_kg = le_kg + t401_ref_kg;
    let top_bot_kg = sec_c.f("top_bot_kg_h");
    let ref_kg = sec_c.f("refined_kg_h");
    let aq_kg = sec_c.f("aq_bot_kg_h");
    let t402_ref_kg = sec_c.f("reflux_t402_kg_h");
    let t402_ovh_kg = ref_kg + t402_ref_kg;
    let t_mix = (fresh_kg * 45.0 + rec_kg * 55.0) / 1.0f64.max(conv_kg);
    let rows: [(usize, f64, f64, f64, &J); 46] = [
        (1, ng_kg, 25.0, 2800.0, sec_a.get("n_ng")),
        (2, ng_kg, 80.0, 4200.0, sec_a.get("n_ng")),
        (3, ng_kg, 380.0, 4100.0, sec_a.get("n_ng")),
        (4, stm_kg, 380.0, 4200.0, sec_a.get("n_stm")),
        (5, mix_r401_kg, 380.0, 4050.0, sec_a.get("n_mix_r401")),
        (6, mix_r401_kg, 850.0, 3800.0, sec_a.get("n_r401")),
        (7, o2_kg, 25.0, 101.0, sec_a.get("n_o2")),
        (8, o2_kg, 150.0, 3900.0, sec_a.get("n_o2")),
        (9, atr_kg, t_atr, 3600.0, sec_a.get("n_atr")),
        (10, atr_kg, 300.0, 3500.0, sec_a.get("n_atr")),
        (11, atr_kg, 40.0, 3400.0, sec_a.get("n_atr")),
        (12, sep_kg, 40.0, 3350.0, sec_a.get("n_sep")),
        (13, cond_kg, 40.0, 3300.0, sec_a.get("n_cond")),
        (14, co2_kg, 40.0, 3300.0, sec_a.get("n_co2")),
        (15, fresh_kg, 40.0, 3300.0, sec_a.get("n_fresh")),
        (16, fresh_kg, 130.0, p_syn + 350.0, sec_a.get("n_fresh")),
        (17, fresh_kg, 45.0, p_syn + 250.0, sec_a.get("n_fresh")),
        (18, conv_kg, t_mix, p_syn + 200.0, sec_b.get("n_feed_r403")),
        (19, conv_kg, 220.0, p_syn + 150.0, sec_b.get("n_feed_r403")),
        (20, conv_kg, t_syn, p_syn, sec_b.get("n_out_r403")),
        (21, conv_kg, 120.0, p_syn - 50.0, sec_b.get("n_out_r403")),
        (22, conv_kg, 40.0, p_syn - 100.0, sec_b.get("n_out_r403")),
        (23, vap_kg, 40.0, p_syn - 150.0, sec_b.get("n_vap")),
        (24, crude_kg, 40.0, p_syn - 150.0, sec_b.get("n_crude")),
        (25, crude_kg, 42.0, 190.0, sec_b.get("n_crude")),
        (26, purge_kg, 40.0, p_syn - 200.0, sec_b.get("n_purge")),
        (27, rec_kg, 40.0, p_syn - 200.0, sec_b.get("n_rec")),
        (28, rec_kg, 55.0, p_syn + 300.0, sec_b.get("n_rec")),
        (29, t401_ovh_kg, 75.0, 180.0, sec_c.get("n_le")),
        (30, t401_ovh_kg, 55.0, 170.0, sec_c.get("n_le")),
        (31, t401_ref_kg, 55.0, 165.0, sec_c.get("n_le")),
        (32, le_kg, 55.0, 160.0, sec_c.get("n_le")),
        (33, top_bot_kg * 1.11, 95.0, 190.0, sec_c.get("n_top_bot")),
        (34, top_bot_kg * 0.11, 105.0, 185.0, sec_c.get("n_top_bot")),
        (35, top_bot_kg, 100.0, 185.0, sec_c.get("n_top_bot")),
        (36, t402_ovh_kg, t_top + 4.0, 150.0, sec_c.get("n_dist")),
        (37, t402_ovh_kg, t_top, 140.0, sec_c.get("n_dist")),
        (38, t402_ref_kg, t_top, 135.0, sec_c.get("n_dist")),
        (39, ref_kg, t_top, 130.0, sec_c.get("n_dist")),
        (40, aq_kg + t402_ref_kg * 0.35, t_bot - 4.0, 160.0, sec_c.get("n_bot")),
        (41, t402_ref_kg * 0.35, t_bot + 4.0, 155.0, sec_c.get("n_bot")),
        (42, aq_kg, t_bot, 155.0, sec_c.get("n_bot")),
        (43, ref_kg, 40.0, 125.0, sec_c.get("n_dist")),
        (44, aq_kg, t_bot, 900.0, sec_c.get("n_bot")),
        (45, t401_ref_kg, 55.0, 200.0, sec_c.get("n_le")),
        (46, t402_ref_kg, t_top, 170.0, sec_c.get("n_dist")),
    ];
    J::O(rows.iter().map(|(sid, mass, t, p, comp)| {
        (sid.to_string(), stream_dict(*sid, *mass, *t, *p, comp))
    }).collect())
}

fn compute_economics(inp: &[f64; 8], sec_a: &J, sec_b: &J, sec_c: &J, detailed_econ: bool) -> J {
    let h_op = 8000.0;
    let col = sec_c.get("col");
    let grade_aa_pass = col.f("w_meoh_D") >= 0.9990 && col.f_or("w_h2o_D", 1.0) <= 0.0010;
    let p_meoh = if grade_aa_pass { 0.38 } else { 0.22 };
    let rev_meoh_h = sec_c.f("refined_kg_h") * p_meoh;
    let np = sec_b.get("n_purge");
    let lhv_purge_mj_h = sp(np, "H2") * 241.8 + sp(np, "CO") * 283.0
        + sp(np, "CH4") * 802.3 + sp(np, "CH3OH") * 638.1;
    let q_r401_fired_mj_h = sec_a.f("q_r401_fired_kw") * 3.6;
    let purge_to_furnace_mj_h = lhv_purge_mj_h.min(q_r401_fired_mj_h);
    let fuel_deficit_mj_h = 0.0f64.max(q_r401_fired_mj_h - lhv_purge_mj_h);
    let excess_purge_mj_h = 0.0f64.max(lhv_purge_mj_h - q_r401_fired_mj_h);
    let fuel_price_usd_mj = 0.0038;
    let cost_furnace_fuel_h = fuel_deficit_mj_h * fuel_price_usd_mj;
    let rev_purge_h = excess_purge_mj_h * (0.85 * fuel_price_usd_mj);
    let stm_gen = sec_a.f("stm_gen_whb_kg_h") + sec_b.f("stm_gen_r403_kg_h");
    let net_stm = stm_gen - sec_a.f("steam_kg_h");
    let c_stm_unit = 0.018;
    let rev_stm_h = 0.0f64.max(net_stm) * (0.75 * c_stm_unit);
    let cost_stm_h = 0.0f64.max(-net_stm) * c_stm_unit;
    let cost_ng_h = sec_a.f("ng_kg_h") * 0.195;
    let cost_o2_h = sec_a.f("o2_kg_h") * 0.065;
    let cost_co2_h = sec_a.f("co2_kg_h") * 0.030;
    let cost_feed_h = cost_ng_h + cost_furnace_fuel_h + cost_o2_h + cost_co2_h + cost_stm_h;
    let mw_fresh = sec_a.f("fresh_syngas_kg_h") / 1.0f64.max(sp_sum(sec_a.get("n_fresh")));
    let mw_rec = sec_b.f("recycle_kg_h") / 1.0f64.max(sp_sum(sec_b.get("n_rec")));
    let w_c401 = polytropic_power_kw(sec_a.f("ng_kg_h"), 16.2, 25.0, 2800.0, 4200.0, 1.31);
    let w_c402 = polytropic_power_kw(sec_a.f("o2_kg_h"), 32.0, 25.0, 101.0, 3900.0, 1.40);
    let w_c403 = polytropic_power_kw(sec_a.f("fresh_syngas_kg_h"), mw_fresh, 40.0, 3300.0, inp[4] + 350.0, 1.36);
    let w_c404 = polytropic_power_kw(sec_b.f("recycle_kg_h"), mw_rec, 40.0,
        1000.0f64.max(inp[4] - 200.0), inp[4] + 300.0, 1.36);
    let total_comp_kw = w_c401 + w_c402 + w_c403 + w_c404;
    let comp_breakdown = obj(vec![
        ("C-401", n(rnd(w_c401, 1))), ("C-402", n(rnd(w_c402, 1))),
        ("C-403", n(rnd(w_c403, 1))), ("C-404", n(rnd(w_c404, 1)))]);
    let (eq_items, capex_summary) = equipment::size_and_cost_plant(
        inp, sec_a, sec_b, sec_c, &comp_breakdown, detailed_econ);
    let total_elec_kw = (total_comp_kw + capex_summary.f("total_pump_kw")) / 0.95;
    let cost_elec_h = total_elec_kw * 0.075;
    let q_reb_tot_kw = col.f("Q_reb_kw") + sec_c.f("q_reb_t401_kw");
    let cost_lp_stm_h = (q_reb_tot_kw * 3.6 / 2200.0) * 14.0;
    let cost_cw_h = capex_summary.f("total_cw_kw") * 0.0025;
    let cost_util_h = cost_lp_stm_h + cost_cw_h;
    let fixed_opex_yr = capex_summary.f("fixed_opex_usd_yr");
    let capex_ann = capex_summary.f("capex_ann_usd_yr");
    let var_margin_h = rev_meoh_h + rev_purge_h + rev_stm_h - cost_feed_h - cost_elec_h - cost_util_h;
    let var_gross_margin_yr = var_margin_h * h_op;
    let ebitda_yr = var_gross_margin_yr - fixed_opex_yr;
    let nacf_yr = ebitda_yr - capex_ann;
    let annual_meoh_t = 1.0f64.max(sec_c.f("refined_kg_h") * h_op / 1000.0);
    let var_opex_yr = (cost_feed_h + cost_elec_h + cost_util_h - rev_purge_h - rev_stm_h) * h_op;
    let total_opex_yr = var_opex_yr + fixed_opex_yr;
    let prod_cost_usd_t = (total_opex_yr + capex_ann) / annual_meoh_t;
    obj(vec![
        ("grade_aa_pass", b(grade_aa_pass)),
        ("selling_price_usd_kg", n(p_meoh)),
        ("rev_meoh_usd_h", n(rnd(rev_meoh_h, 1))),
        ("rev_purge_usd_h", n(rnd(rev_purge_h, 1))),
        ("rev_stm_usd_h", n(rnd(rev_stm_h, 1))),
        ("cost_ng_usd_h", n(rnd(cost_ng_h, 1))),
        ("cost_furnace_fuel_usd_h", n(rnd(cost_furnace_fuel_h, 1))),
        ("cost_o2_usd_h", n(rnd(cost_o2_h, 1))),
        ("cost_co2_usd_h", n(rnd(cost_co2_h, 1))),
        ("cost_stm_usd_h", n(rnd(cost_stm_h, 1))),
        ("cost_feed_usd_h", n(rnd(cost_feed_h, 1))),
        ("cost_elec_usd_h", n(rnd(cost_elec_h, 1))),
        ("cost_lp_stm_usd_h", n(rnd(cost_lp_stm_h, 1))),
        ("cost_cw_usd_h", n(rnd(cost_cw_h, 1))),
        ("cost_util_usd_h", n(rnd(cost_util_h, 1))),
        ("purge_to_furnace_mw", n(rnd(purge_to_furnace_mj_h / 3600.0, 2))),
        ("r401_fired_mw", n(rnd(sec_a.f("q_r401_fired_kw") / 1000.0, 2))),
        ("total_comp_kw", n(rnd(total_comp_kw, 1))),
        ("comp_breakdown_kw", comp_breakdown),
        ("var_gross_margin_usd_yr", n(rnd(var_gross_margin_yr, 0))),
        ("fixed_opex_usd_yr", n(rnd(fixed_opex_yr, 0))),
        ("ebitda_usd_yr", n(rnd(ebitda_yr, 0))),
        ("capex_ann_usd_yr", n(rnd(capex_ann, 0))),
        ("nacf_usd_yr", n(rnd(nacf_yr, 0))),
        ("prod_cost_usd_t", n(rnd(prod_cost_usd_t, 1))),
        ("capex_summary", capex_summary),
        ("equipment_items", eq_items)])
}

fn compute_safety(inp: &[f64; 8], sec_a: &J, sec_c: &J, spec_warnings: &[String]) -> J {
    let t_syn = inp[5];
    let t_cool = 250.3;
    let s_runaway = (0.0f64.max(t_syn - t_cool) / 40.0)
        .max(0.0f64.max(t_syn - 200.0) / 100.0);
    let s_coke = 1.50 / 0.2f64.max(sec_a.f("sc_local_r401"));
    let s_atr = (0.0f64.max((sec_a.f("T_atr_c") - 850.0) / 250.0))
        .max(sec_a.f_or("o2_to_c", 0.30) / 0.65);
    let p_peak_kpa = inp[4] + 350.0;
    let s_press = p_peak_kpa / 9000.0;
    let s_flood = sec_c.get("col").f_or("flood_frac", 0.0) / 0.85;
    let band = |v: f64| if v > 1.0 { "red" } else if v > 0.85 { "amber" } else { "green" };
    let idx = |v: f64, label: &str, unit: &str| obj(vec![
        ("value", n(rnd(v, 3))), ("band", s(band(v))), ("label", s(label)), ("unit_op", s(unit))]);
    let indices = obj(vec![
        ("S_runaway", idx(s_runaway, "R-403 Runaway & Cu Sintering", "R-403")),
        ("S_coke", idx(s_coke, "R-401 Carbon Deposition (Coking)", "R-401")),
        ("S_atr", idx(s_atr, "R-402 ATR Refractory Ceiling", "R-402")),
        ("S_psv", idx(s_press, "Loop Pressure Integrity (PSV / MAWP)", "C-403 / R-403")),
        ("S_flood", idx(s_flood, "T-402 Hydraulic Flooding", "T-402"))]);
    let mut alarms: Vec<J> = spec_warnings.iter().map(|w| J::S(w.clone())).collect();
    if s_runaway > 0.85 {
        alarms.push(J::S(format!("R-403 at {t_syn:.1} C approaches 300 C copper sintering / Semenov runaway limit (S={s_runaway:.2}).")));
    }
    if s_coke > 0.85 {
        alarms.push(J::S(format!("Low local R-401 S/C ({:.2} vs 1.50 Ni-catalyst floor; overall S/C={:.2}) risks Boudouard coking in R-401 tubes (S={s_coke:.2}).", sec_a.f("sc_local_r401"), inp[1])));
    }
    if s_atr > 0.85 {
        alarms.push(J::S(format!("R-402 ATR exit ({:.0} C) approaches 1,100 C refractory limit (S={s_atr:.2}).", sec_a.f("T_atr_c"))));
    }
    if s_press > 0.85 {
        alarms.push(J::S(format!("Peak loop pressure at C-403 discharge ({p_peak_kpa:.0} kPa) approaches 9,000 kPa MAWP / PSV set (API 520 90% simmer = 8,100 kPa; S={s_press:.2}).")));
    }
    if s_flood > 0.85 {
        alarms.push(J::S(format!("T-402 vapour traffic ({:.0}% flood) approaches 85% flooding ceiling (S={s_flood:.2}).", 100.0 * sec_c.get("col").f_or("flood_frac", 0.0))));
    }
    if sec_c.get("col").f("w_meoh_D") < 0.9990 {
        alarms.push(J::S(format!("IMPCA Grade AA water off-spec ({:.2} wt% < 99.90 wt% MeOH / >0.100 wt% H2O): selling price drops to $0.22/kg.", 100.0 * sec_c.get("col").f("w_meoh_D"))));
    }
    let max_idx = [s_runaway, s_coke, s_atr, s_press, s_flood]
        .iter().map(|v| rnd(*v, 3)).fold(f64::NEG_INFINITY, f64::max);
    obj(vec![
        ("indices", indices), ("max_index", n(max_idx)),
        ("overall_status", s(band(max_idx))), ("alarms", arr(alarms))])
}

/// Design-spec targets in order [t_atr_c, sn_target, purity_target];
/// None means inactive. Mode is "design_spec" only when design_spec is true.
pub fn solve_plant(raw_inputs: &[f64; 8], design_spec: bool,
    specs: [Option<f64>; 3], detailed_econ: bool) -> Result<J, String> {
    let mut inp = validate_inputs(raw_inputs)?;
    let active = if design_spec { specs } else { [None; 3] };
    let mut locked_inputs: Vec<J> = Vec::new();
    let mut spec_warnings: Vec<String> = Vec::new();
    if active.iter().any(|x| x.is_some()) {
        if let Some(t_set) = active[0] {
            locked_inputs.push(s("o2_kg_h"));
            let o2_base_scaled = 22000.0 * (inp[0] / 38000.0);
            let mut o2_req = o2_base_scaled
                * (1.0 + (t_set - 1050.0 + 110.0 * (inp[1] - 0.703)) / 520.0);
            if o2_req < DOF_HARD_MIN[2] || o2_req > DOF_HARD_MAX[2] {
                spec_warnings.push(format!("SPEC_CLAMPED: T_ATR={t_set:.0} C required O2={o2_req:.0} kg/h; clamped to bounds."));
                o2_req = DOF_HARD_MIN[2].max(DOF_HARD_MAX[2].min(o2_req));
            }
            inp[2] = o2_req;
        }
        if let Some(sn_set) = active[1] {
            locked_inputs.push(s("co2_kg_h"));
            let sn_err = |co2_val: f64, inp: &[f64; 8]| -> f64 {
                let mut tmp = *inp;
                tmp[3] = co2_val;
                solve_section_a(&tmp).f("S_N") - sn_set
            };
            let (mut lo, mut hi) = (DOF_HARD_MIN[3], DOF_HARD_MAX[3]);
            let flo = sn_err(lo, &inp);
            let fhi = sn_err(hi, &inp);
            if flo < 0.0 {
                inp[3] = lo;
                spec_warnings.push(format!("SPEC_CLAMPED: S_N={sn_set:.2} unreachable; CO2 clamped at {lo:.0} kg/h."));
            } else if fhi > 0.0 {
                inp[3] = hi;
                spec_warnings.push(format!("SPEC_CLAMPED: S_N={sn_set:.2} unreachable; CO2 clamped at {hi:.0} kg/h."));
            } else {
                for _ in 0..28 {
                    let mid = 0.5 * (lo + hi);
                    if sn_err(mid, &inp) > 0.0 { lo = mid; } else { hi = mid; }
                }
                inp[3] = 0.5 * (lo + hi);
            }
        }
    }
    let sec_a = solve_section_a(&inp);
    let sec_b = solve_section_b(&inp, &sec_a, true);
    let inputs_obj = |inp: &[f64; 8]| obj(DOF_KEYS.iter().zip(inp.iter())
        .map(|(k, v)| (*k, n(rnd(*v, 4)))).collect());
    if !matches!(sec_b.get("converged"), J::B(true)) {
        return Ok(obj(vec![
            ("converged", b(false)),
            ("reason", sec_b.get("reason").clone()),
            ("iterations", sec_b.get("iterations").clone()),
            ("elapsed_ms", n(0.0)),
            ("inputs", obj(DOF_KEYS.iter().zip(inp.iter()).map(|(k, v)| (*k, n(*v))).collect())),
            ("locked_inputs", arr(locked_inputs)),
            ("error", sec_b.get("error").clone())]));
    }
    if let Some(pur_target) = active[2] {
        let pur_set = pur_target / 100.0;
        locked_inputs.push(s("reflux_ratio"));
        let pur_err = |r_val: f64, inp: &[f64; 8]| -> f64 {
            let mut tmp = *inp;
            tmp[7] = r_val;
            solve_section_c(&tmp, &sec_b).get("col").f("w_meoh_D") - pur_set
        };
        let (mut lo, mut hi) = (DOF_HARD_MIN[7], DOF_HARD_MAX[7]);
        if pur_err(hi, &inp) < 0.0 {
            inp[7] = hi;
            spec_warnings.push(format!("SPEC_CLAMPED: Purity {:.2}% unreachable; R clamped at {hi:.2}.", pur_set * 100.0));
        } else if pur_err(lo, &inp) > 0.0 {
            inp[7] = lo;
        } else {
            for _ in 0..22 {
                let mid = 0.5 * (lo + hi);
                if pur_err(mid, &inp) < 0.0 { lo = mid; } else { hi = mid; }
            }
            inp[7] = 0.5 * (lo + hi);
        }
    }
    let sec_c = solve_section_c(&inp, &sec_b);
    let streams = assemble_streams(&inp, &sec_a, &sec_b, &sec_c);
    let econ = compute_economics(&inp, &sec_a, &sec_b, &sec_c, detailed_econ);
    let safety = compute_safety(&inp, &sec_a, &sec_c, &spec_warnings);
    let col = sec_c.get("col");
    let kpis = obj(vec![
        ("refined_meoh_kg_h", n(rnd(sec_c.f("refined_kg_h"), 1))),
        ("crude_meoh_kg_h", n(rnd(sec_b.f("crude_kg_h"), 1))),
        ("fresh_syngas_kg_h", n(rnd(sec_a.f("fresh_syngas_kg_h"), 1))),
        ("recycle_kg_h", n(rnd(sec_b.f("recycle_kg_h"), 1))),
        ("purge_kg_h", n(rnd(sec_b.f("purge_kg_h"), 1))),
        ("recycle_ratio", n(rnd(sec_b.f("recycle_kg_h") / 1.0f64.max(sec_a.f("fresh_syngas_kg_h")), 2))),
        ("per_pass_conv_pct", n(rnd(sec_b.f("per_pass_co_conv_pct"), 1))),
        ("overall_carbon_eff_pct", n(rnd(sec_b.f("overall_c_eff_pct"), 1))),
        ("sn_module", n(rnd(sec_a.f("S_N"), 3))),
        ("t_atr_c", n(rnd(sec_a.f("T_atr_c"), 1))),
        ("steam_feed_kg_h", n(rnd(sec_a.f("steam_kg_h"), 1))),
        ("inert_loop_mol_pct", n(rnd(sec_b.f("inert_mol_pct"), 2))),
        ("meoh_purity_wt_pct", n(rnd(100.0 * col.f("w_meoh_D"), 3))),
        ("water_bottoms_wt_pct", n(rnd(100.0 * col.f("w_h2o_B"), 3))),
        ("grade_aa_pass", econ.get("grade_aa_pass").clone()),
        ("total_comp_kw", n(rnd(econ.f("total_comp_kw"), 1))),
        ("q_reb_t402_kw", n(rnd(col.f("Q_reb_kw"), 1))),
        ("var_margin_musd_yr", n(rnd(econ.f("var_gross_margin_usd_yr") / 1e6, 2))),
        ("ebitda_musd_yr", n(rnd(econ.f("ebitda_usd_yr") / 1e6, 2))),
        ("nacf_musd_yr", n(rnd(econ.f("nacf_usd_yr") / 1e6, 2))),
        ("c_gr_musd", n(rnd(econ.get("capex_summary").f("c_gr_usd") / 1e6, 2))),
        ("sc_local_r401", n(rnd(sec_a.f("sc_local_r401"), 2))),
        ("prod_cost_usd_t", n(rnd(econ.f("prod_cost_usd_t"), 1))),
        ("max_safety_index", n(rnd(safety.f("max_index"), 3))),
        ("safety_status", safety.get("overall_status").clone())]);
    Ok(obj(vec![
        ("converged", b(true)), ("reason", s("converged")),
        ("iterations", sec_b.get("iterations").clone()),
        // The worker stamps the measured wall time over this placeholder.
        ("elapsed_ms", n(0.0)),
        ("mode", s(if design_spec { "design_spec" } else { "forward" })),
        ("inputs", inputs_obj(&inp)),
        ("locked_inputs", arr(locked_inputs)),
        ("spec_warnings", arr(spec_warnings.iter().map(|w| J::S(w.clone())).collect())),
        ("streams", streams), ("kpis", kpis),
        ("economics", econ), ("safety", safety)]))
}

fn extract_metric(res: &J, metric_key: &str) -> J {
    if !matches!(res.get_opt("converged"), Some(J::B(true))) {
        return J::Null;
    }
    if let Some(rest) = metric_key.strip_prefix("stream.") {
        let parts: Vec<&str> = rest.split('.').collect();
        if parts.len() == 2 {
            if let Some(st) = res.get("streams").get_opt(parts[0]) {
                if let Some(v) = st.get_opt(parts[1]) {
                    return v.clone();
                }
            }
        }
    }
    match res.get("kpis").get_opt(metric_key) {
        Some(J::N(v)) => n(*v),
        Some(J::B(v)) => n(if *v { 1.0 } else { 0.0 }),
        _ => J::Null,
    }
}

pub const SWEEP_METRICS: [&str; 7] = ["ebitda_musd_yr", "nacf_musd_yr",
    "refined_meoh_kg_h", "meoh_purity_wt_pct", "total_comp_kw",
    "q_reb_t402_kw", "max_safety_index"];

/// Arbitrary two-parameter sweep over any pair of the 8 DOF, mirroring
/// run_sweep_2d: hard-bound clamping, serpentine traversal, null cells
/// for non-converged points, per-cell reasons.
#[allow(clippy::too_many_arguments)]
pub fn run_sweep_2d(base_inputs: &[f64; 8], param_x: usize, x_min: f64, x_max: f64,
    nx_in: i64, param_y: usize, y_min: f64, y_max: f64, ny_in: i64,
    design_spec: bool, specs: [Option<f64>; 3]) -> J {
    let nx = 5i64.max(31i64.min(nx_in)) as usize;
    let ny = 5i64.max(31i64.min(ny_in)) as usize;
    let xlo = DOF_HARD_MIN[param_x].max(x_min);
    let xhi = DOF_HARD_MAX[param_x].min(x_max);
    let ylo = DOF_HARD_MIN[param_y].max(y_min);
    let yhi = DOF_HARD_MAX[param_y].min(y_max);
    let xs: Vec<f64> = (0..nx).map(|i| xlo + (xhi - xlo) * i as f64 / (nx - 1) as f64).collect();
    let ys: Vec<f64> = (0..ny).map(|j| ylo + (yhi - ylo) * j as f64 / (ny - 1) as f64).collect();
    let mut grids: Vec<Vec<Vec<J>>> = SWEEP_METRICS.iter()
        .map(|_| (0..ny).map(|_| (0..nx).map(|_| J::Null).collect()).collect()).collect();
    let mut reasons: Vec<Vec<J>> = (0..ny).map(|_| (0..nx).map(|_| s("")).collect()).collect();
    let mut converged_count = 0i64;
    for (j, yv) in ys.iter().enumerate() {
        let i_order: Vec<usize> = if j % 2 == 0 {
            (0..nx).collect()
        } else {
            (0..nx).rev().collect()
        };
        for i in i_order {
            let mut inp = *base_inputs;
            inp[param_x] = xs[i];
            inp[param_y] = *yv;
            let r = match solve_plant(&inp, design_spec, specs, true) {
                Ok(r) => r,
                Err(e) => obj(vec![("converged", b(false)), ("reason", J::S(e))]),
            };
            reasons[j][i] = r.get_opt("reason").cloned().unwrap_or_else(|| s("error"));
            if matches!(r.get_opt("converged"), Some(J::B(true))) {
                converged_count += 1;
            }
            for (m, metric) in SWEEP_METRICS.iter().enumerate() {
                grids[m][j][i] = extract_metric(&r, metric);
            }
        }
    }
    obj(vec![
        ("param_x", s(DOF_KEYS[param_x])), ("param_y", s(DOF_KEYS[param_y])),
        ("x_label", s(DOF_X_LABELS[param_x])), ("y_label", s(DOF_X_LABELS[param_y])),
        ("xs", arr(xs.iter().map(|x| n(rnd(*x, 4))).collect())),
        ("ys", arr(ys.iter().map(|y| n(rnd(*y, 4))).collect())),
        ("grids", obj(SWEEP_METRICS.iter().zip(grids.into_iter())
            .map(|(m, g)| (*m, arr(g.into_iter().map(|row| arr(row)).collect()))).collect())),
        ("reasons", arr(reasons.into_iter().map(|row| arr(row)).collect())),
        ("converged_count", n(converged_count as f64)),
        ("total_points", n((nx * ny) as f64))])
}

pub fn run_sweep_1d(base_inputs: &[f64; 8], param_x: usize, x_min: f64, x_max: f64,
    n_pts_in: i64, design_spec: bool, specs: [Option<f64>; 3]) -> J {
    let n_pts = 5i64.max(61i64.min(n_pts_in)) as usize;
    let lo = DOF_HARD_MIN[param_x].max(x_min);
    let mut hi = DOF_HARD_MAX[param_x].min(x_max);
    if hi <= lo { hi = DOF_HARD_MAX[param_x].min(lo + DOF_STEP[param_x]); }
    let xs: Vec<f64> = (0..n_pts).map(|i| lo + (hi - lo) * i as f64 / (n_pts - 1) as f64).collect();
    let metric_keys = ["refined_meoh_kg_h", "ebitda_musd_yr", "meoh_purity_wt_pct", "max_safety_index"];
    let mut series: Vec<Vec<J>> = metric_keys.iter().map(|_| Vec::new()).collect();
    let mut reasons: Vec<J> = Vec::new();
    for xv in &xs {
        let mut inp = *base_inputs;
        inp[param_x] = *xv;
        let r = match solve_plant(&inp, design_spec, specs, true) {
            Ok(r) => r,
            Err(e) => obj(vec![("converged", b(false)), ("reason", J::S(e))]),
        };
        reasons.push(r.get_opt("reason").cloned().unwrap_or_else(|| s("ok")));
        for (m, metric) in metric_keys.iter().enumerate() {
            series[m].push(extract_metric(&r, metric));
        }
    }
    obj(vec![
        ("param_x", s(DOF_KEYS[param_x])),
        ("x_label", s(DOF_X_LABELS[param_x])),
        ("xs", arr(xs.iter().map(|x| n(rnd(*x, 4))).collect())),
        ("series", obj(metric_keys.iter().zip(series.into_iter())
            .map(|(m, v)| (*m, arr(v))).collect())),
        ("reasons", arr(reasons))])
}

/// Legacy five-input balance model (python/balance.py run_model).
pub fn run_balance(fresh: f64, purge: f64, recycle: f64,
    light_ends: f64, aqueous_bottoms: f64) -> Result<J, String> {
    if fresh <= 0.0 {
        return Err("The fresh synthesis gas feed rate must be positive.".to_string());
    }
    if purge < 0.0 {
        return Err("The purge rate must not be negative.".to_string());
    }
    if purge >= fresh {
        return Err("The purge rate must be smaller than the fresh feed rate, so that the crude methanol production is positive.".to_string());
    }
    if recycle < 0.0 {
        return Err("The circulation (recycle) rate must not be negative.".to_string());
    }
    let crude = fresh - purge;
    let converter_feed = fresh + recycle;
    let separator_vapour = converter_feed - crude;
    let loop_obj = obj(vec![
        ("fresh_kg_h", n(fresh)), ("purge_kg_h", n(purge)),
        ("recycle_kg_h", n(recycle)), ("crude_methanol_kg_h", n(crude)),
        ("converter_feed_kg_h", n(converter_feed)),
        ("separator_vapour_kg_h", n(separator_vapour)),
        ("recycle_ratio", n(recycle / fresh)),
        ("formation_per_pass_pct", n(100.0 * crude / converter_feed))]);
    if crude <= 0.0 {
        return Err("The crude methanol rate must be positive.".to_string());
    }
    if light_ends < 0.0 || aqueous_bottoms < 0.0 {
        return Err("The light ends and aqueous bottoms rates must not be negative.".to_string());
    }
    if light_ends + aqueous_bottoms >= crude {
        return Err("The light ends and aqueous bottoms together must be smaller than the crude methanol rate, so that the refined methanol production is positive.".to_string());
    }
    let refined = crude - light_ends - aqueous_bottoms;
    let row = |name: &str, flow: f64| obj(vec![
        ("name", s(name)), ("flow_kg_h", n(flow)),
        ("share_pct", n(100.0 * flow / crude))]);
    let purification = obj(vec![
        ("crude_methanol_kg_h", n(crude)),
        ("refined_methanol_kg_h", n(refined)),
        ("rows", arr(vec![
            row("Refined methanol", refined),
            row("Light ends", light_ends),
            row("Aqueous bottoms", aqueous_bottoms)]))]);
    Ok(obj(vec![("loop", loop_obj), ("purification", purification)]))
}

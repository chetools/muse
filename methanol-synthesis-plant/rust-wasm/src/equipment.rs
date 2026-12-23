//! Bottom-up Turton equipment sizing and bare-module costing: exact Rust
//! port of python/equipment_economics.py (same correlations, same basis and
//! sizing-equation strings, same rounding), so the browser payload matches
//! the Python reference without a Python runtime in the page.

use crate::json::{arr, fmt_c, n, obj, rnd, s, J};

pub const CEPCI_BASE: f64 = 397.0;
pub const CEPCI_CURR: f64 = 800.0;
pub const CEPCI_RATIO: f64 = CEPCI_CURR / CEPCI_BASE;
const R_U: f64 = 8.314462618;

fn cp0_turton(k1: f64, k2: f64, k3: f64, x_val: f64, x_min: f64, x_max: f64) -> (f64, i64, f64) {
    let x_val = x_min.max(x_val);
    let (n_units, x_each) = if x_val > x_max {
        let nu = (x_val / x_max).ceil() as i64;
        (nu, x_min.max(x_val / nu as f64))
    } else {
        (1, x_val)
    };
    let lx = x_each.log10();
    (10f64.powf(k1 + k2 * lx + k3 * lx * lx), n_units, x_each)
}

fn fp_vessel(p_barg: f64, diam_m: f64) -> f64 {
    let p_d = 0.0f64.max(p_barg);
    let d = 0.3f64.max(diam_m);
    let mut denom = 2.0 * (850.0 - 0.6 * (p_d + 1.0));
    if denom <= 10.0 { denom = 10.0; }
    let num = (p_d + 1.0) * d / denom + 0.00315;
    1.0f64.max(num / 0.0063)
}

fn fp_hx(p_barg: f64) -> f64 {
    let p_d = 0.0f64.max(p_barg);
    if p_d <= 5.0 { return 1.0; }
    let lp = p_d.log10();
    1.0f64.max(10f64.powf(0.03881 - 0.11272 * lp + 0.08183 * lp * lp))
}

fn fp_pump(p_barg: f64) -> f64 {
    let p_d = 0.0f64.max(p_barg);
    if p_d <= 10.0 { return 1.0; }
    let lp = p_d.log10();
    1.0f64.max(10f64.powf(-0.3935 + 0.3957 * lp - 0.00226 * lp * lp))
}

fn fp_furnace(p_barg: f64) -> f64 {
    let p_d = 0.0f64.max(p_barg);
    if p_d <= 10.0 { return 1.0; }
    let lp = p_d.log10();
    1.0f64.max(10f64.powf(0.1405 - 0.2698 * lp + 0.1293 * lp * lp))
}

fn lmtd(t_h_in: f64, t_h_out: f64, t_c_in: f64, t_c_out: f64) -> f64 {
    let dt1 = 5.0f64.max(t_h_in - t_c_out);
    let dt2 = 5.0f64.max(t_h_out - t_c_in);
    if (dt1 - dt2).abs() < 1e-3 { 0.5 * (dt1 + dt2) } else { (dt1 - dt2) / (dt1 / dt2).ln() }
}

#[derive(Default)]
struct Extra {
    extra_cbm: f64,
    extra_cbm0: f64,
    catalyst: f64,
    note: String,
}

#[allow(clippy::too_many_arguments)]
fn make_item(
    tag: &str, name: &str, section: &str, category: &str,
    process_basis: String, sizing_eq: String, capacity_label: &str,
    capacity_val: f64, capacity_unit: &str, n_units: i64,
    cp0_2001_each: f64, fm: f64, fp: f64, fbm: f64, fbm0: f64,
    material_note: &str, design_p_bar: f64, design_t_c: f64, extra: Extra,
) -> J {
    let cp0_2024_tot = cp0_2001_each * n_units as f64 * CEPCI_RATIO;
    let cbm_2024 = cp0_2024_tot * fbm + extra.extra_cbm;
    let cbm0_2024 = cp0_2024_tot * fbm0 + extra.extra_cbm0;
    obj(vec![
        ("tag", s(tag)), ("name", s(name)), ("section", s(section)),
        ("category", s(category)), ("process_basis", J::S(process_basis)),
        ("sizing_eq", J::S(sizing_eq)), ("capacity_label", s(capacity_label)),
        ("capacity_val", n(rnd(capacity_val, 2))), ("capacity_unit", s(capacity_unit)),
        ("n_units", n(n_units as f64)),
        ("design_p_bar", n(rnd(design_p_bar, 1))), ("design_t_c", n(rnd(design_t_c, 1))),
        ("material", s(material_note)),
        ("cp0_2001_each_usd", n(rnd(cp0_2001_each, 0))),
        ("cp0_2024_tot_usd", n(rnd(cp0_2024_tot, 0))),
        ("fm", n(rnd(fm, 2))), ("fp", n(rnd(fp, 2))), ("fbm", n(rnd(fbm, 2))),
        ("extra_cbm_2024_usd", n(rnd(extra.extra_cbm, 0))),
        ("catalyst_2024_usd", n(rnd(extra.catalyst, 0))),
        ("extra_note", J::S(extra.note)),
        ("cbm_2024_usd", n(rnd(cbm_2024, 0))),
        ("cbm0_2024_usd", n(rnd(cbm0_2024, 0))),
    ])
}

#[allow(clippy::too_many_arguments)]
fn hx_item(
    tag: &str, name: &str, section: &str, q_kw: f64, u_w_m2k: f64,
    t_h_in: f64, t_h_out: f64, t_c_in: f64, t_c_out: f64,
    p_design_bar: f64, t_design_c: f64, fm: f64, material_note: &str,
    hx_type: &str, ft: f64,
) -> J {
    let q_eff = 100.0f64.max(q_kw.abs());
    let dtlm = lmtd(t_h_in, t_h_out, t_c_in, t_c_out);
    let dt_eff = 5.0f64.max(dtlm * ft);
    let area_m2 = (q_eff * 1000.0) / (u_w_m2k * dt_eff);
    let (k1, k2, k3, x_min, x_max) = if hx_type == "kettle" {
        (4.4646, -0.5277, 0.3955, 10.0, 100.0)
    } else {
        (4.3247, -0.3030, 0.1634, 10.0, 1000.0)
    };
    let (cp0_each, n_shells, a_each) = cp0_turton(k1, k2, k3, area_m2, x_min, x_max);
    let fp = fp_hx(p_design_bar - 1.013);
    let fbm = 1.63 + 1.66 * fm * fp;
    let fbm0 = 1.63 + 1.66;
    let basis = format!("Q = {} kW; hot {t_h_in:.0}->{t_h_out:.0} degC, cold {t_c_in:.0}->{t_c_out:.0} degC (F_T = {ft:.2})", fmt_c(q_eff, 0));
    let eq = format!("A = Q/(U*F_T*DeltaT_lm) = {}e3 / ({u_w_m2k:.0} * {dt_eff:.1} K) = {} m^2 ({n_shells} shell(s) x {} m^2)", fmt_c(q_eff, 0), fmt_c(area_m2, 1), fmt_c(a_each, 1));
    make_item(tag, name, section, "Heat Exchanger", basis, eq,
        "Heat-transfer area", area_m2, "m^2", n_shells, cp0_each, fm, fp, fbm, fbm0,
        material_note, p_design_bar, t_design_c, Extra::default())
}

#[allow(clippy::too_many_arguments)]
fn comp_item(tag: &str, name: &str, section: &str, w_shaft_kw: f64,
    p_in_bar: f64, p_out_bar: f64, t_in_c: f64, fbm: f64, material_note: &str) -> J {
    let eta_p = 0.78;
    let w_shaft = 50.0f64.max(w_shaft_kw);
    let pr = 1.01f64.max(p_out_bar / 0.5f64.max(p_in_bar));
    let stages = if pr <= 3.0 { 1 } else if pr <= 9.0 { 2 } else { 3 };
    let w_fluid = w_shaft * eta_p;
    let (cp0_each, n_units, w_each_fluid) = cp0_turton(2.2897, 1.3604, -0.1027, w_fluid, 450.0, 3000.0);
    let (drv_cp0_each, drv_n, _) = cp0_turton(2.4604, 1.4191, -0.1798, w_shaft, 75.0, 2600.0);
    let drv_cbm_2024 = drv_cp0_each * drv_n as f64 * CEPCI_RATIO * 1.5;
    let fbm0 = 2.8;
    let basis = format!("W_shaft = {} kW (W_fluid = {} kW, {stages}-stage, eta_p = {eta_p:.2}); P: {p_in_bar:.1} -> {p_out_bar:.1} bar", fmt_c(w_shaft, 0), fmt_c(w_fluid, 0));
    let eq = format!("Polytropic W_s = W_fluid / eta_p ({n_units} frame(s) x {} kW fluid; Turton Table A.1 on W_fluid)", fmt_c(w_each_fluid, 0));
    make_item(tag, name, section, "Compressor", basis, eq,
        "Fluid power (Turton)", w_fluid, "kW", n_units, cp0_each,
        fbm / fbm0, 1.0, fbm, fbm0, material_note, p_out_bar * 1.15, t_in_c + 90.0,
        Extra { extra_cbm: drv_cbm_2024, extra_cbm0: drv_cbm_2024, catalyst: 0.0,
            note: format!("Includes {drv_n} electric motor driver(s) sized on W_shaft = {} kW (${:.2}M)", fmt_c(w_shaft, 0), drv_cbm_2024 / 1e6) })
}

#[allow(clippy::too_many_arguments)]
fn vessel_item(tag: &str, name: &str, section: &str, vol_m3: f64, diam_m: f64,
    _len_m: f64, p_design_bar: f64, t_design_c: f64, fm: f64, material_note: &str,
    basis: String, eq: String, orientation: &str, extra: Extra) -> J {
    let (k1, k2, k3, x_min, x_max, b1, b2) = if orientation == "horizontal" {
        (3.5565, 0.3776, 0.0905, 0.1, 628.0, 1.49, 1.52)
    } else {
        (3.4974, 0.4485, 0.1074, 0.3, 520.0, 2.25, 1.82)
    };
    let (cp0_each, n_units, _v_each) = cp0_turton(k1, k2, k3, vol_m3, x_min, x_max);
    let d_each = if n_units > 1 { diam_m / (n_units as f64).powf(1.0 / 3.0) } else { diam_m };
    let fp = fp_vessel(p_design_bar - 1.013, d_each);
    let fbm = b1 + b2 * fm * fp;
    let fbm0 = b1 + b2;
    let category = if tag.starts_with("R-") { "Vessel / Reactor" } else { "Separator / Drum" };
    make_item(tag, name, section, category, basis, eq, "Vessel volume", vol_m3, "m^3",
        n_units, cp0_each, fm, fp, fbm, fbm0, material_note, p_design_bar, t_design_c, extra)
}

#[allow(clippy::too_many_arguments)]
fn column_item(tag: &str, name: &str, section: &str, n_trays: i64, diam_m: f64,
    height_m: f64, p_design_bar: f64, t_design_c: f64, fm_shell: f64,
    material_note: &str, basis: String, eq: String) -> J {
    let vol_m3 = 0.25 * std::f64::consts::PI * diam_m * diam_m * height_m;
    let (cp0_shell, n_shells, _) = cp0_turton(3.4974, 0.4485, 0.1074, vol_m3, 0.3, 520.0);
    let d_shell = if n_shells > 1 { diam_m / (n_shells as f64).sqrt() } else { diam_m };
    let fp = fp_vessel(p_design_bar - 1.013, d_shell);
    let fbm_shell = 2.25 + 1.82 * fm_shell * fp;
    let fbm0_shell = 2.25 + 1.82;
    let tray_area = 0.07f64.max(0.25 * std::f64::consts::PI * diam_m * diam_m);
    let (cp0_tray, n_tray_split, _) = cp0_turton(2.9949, 0.4465, 0.3961, tray_area, 0.07, 12.3);
    let fq = if n_trays >= 20 { 1.0 } else {
        let l = (n_trays as f64).log10();
        10f64.powf(0.4771 + 0.08516 * l - 0.3473 * l * l)
    };
    let tray_cp0_2024 = cp0_tray * n_tray_split as f64 * n_trays as f64 * fq * CEPCI_RATIO;
    let tray_cbm_2024 = tray_cp0_2024 * 1.8;
    let tray_cbm0_2024 = tray_cp0_2024;
    make_item(tag, name, section, "Distillation Column", basis, eq,
        "Column shell volume", vol_m3, "m^3", n_shells, cp0_shell, fm_shell, fp,
        fbm_shell, fbm0_shell, material_note, p_design_bar, t_design_c,
        Extra { extra_cbm: tray_cbm_2024, extra_cbm0: tray_cbm0_2024, catalyst: 0.0,
            note: format!("Includes {n_trays} SS-316 sieve trays (D = {diam_m:.2} m, H = {height_m:.1} m, trays ${:.2}M)", tray_cbm_2024 / 1e6) })
}

fn pump_item(tag: &str, name: &str, section: &str, mass_kg_h: f64, rho_kg_m3: f64,
    dp_kpa: f64, t_c: f64, fm: f64, material_note: &str) -> (J, f64) {
    let v_m3_s = 1e-4f64.max((mass_kg_h / 400.0f64.max(rho_kg_m3)) / 3600.0);
    let w_kw = 1.0f64.max((v_m3_s * dp_kpa) / 0.70);
    let (cp0_each, _, _) = cp0_turton(3.3892, 0.0536, 0.1538, w_kw, 1.0, 300.0);
    let fp = fp_pump(dp_kpa / 100.0);
    let fbm = 1.89 + 1.35 * fm * fp;
    let fbm0 = 1.89 + 1.35;
    let basis = format!("m_dot = {} kg/h (rho = {rho_kg_m3:.0} kg/m^3), DeltaP = {dp_kpa:.0} kPa, eta_p = 0.70", fmt_c(mass_kg_h, 0));
    let eq = format!("W_s = V_dot * DeltaP / eta_p = {:.1} m^3/h * {dp_kpa:.0} kPa / (3600 * 0.70) = {w_kw:.1} kW (1 operating + 1 spare)", v_m3_s * 3600.0);
    let item = make_item(tag, name, section, "Pump", basis, eq, "Shaft power", w_kw, "kW",
        2, cp0_each, fm, fp, fbm, fbm0, material_note,
        5.0f64.max(dp_kpa / 100.0 * 1.5), t_c, Extra::default());
    (item, w_kw)
}

fn species_sum(v: &J) -> f64 {
    match v {
        J::O(pairs) => pairs.iter().map(|(_, x)| x.as_f64()).sum(),
        _ => 0.0,
    }
}

/// Size and price all 28 PFD equipment items + HDS/ZnO guard bed.
/// `inp` is the 8-DOF input array in explorer order; sec_a/sec_b/sec_c and
/// comp_kw are the JSON objects built by the explorer port.
pub fn size_and_cost_plant(inp: &[f64; 8], sec_a: &J, sec_b: &J, sec_c: &J,
    comp_kw: &J, detailed: bool) -> (J, J) {
    let pi = std::f64::consts::PI;
    let mut items: Vec<J> = Vec::new();
    let ng_kg = sec_a.f("ng_kg_h");
    let atr_kg = sec_a.f("atr_mass_kg_h");
    let fresh_kg = sec_a.f("fresh_syngas_kg_h");
    let vap_v402_kg = sec_b.f("vap_kg_h");
    let loop_kg = sec_b.f("conv_feed_kg_h");
    let crude_kg = sec_b.f("crude_kg_h");
    let p_syn_bar = inp[4] / 100.0;
    let t_syn_c = inp[5];
    let t_atr_c = sec_a.f("T_atr_c");
    let col = sec_c.get("col").clone();
    let mut cw_loads: Vec<(&str, f64)> = Vec::new();

    items.push(comp_item("C-401", "Natural gas compressor", "A", comp_kw.f("C-401"), 28.0, 42.0, 25.0, 2.8, "Carbon steel centrifugal"));

    let q_e401 = ng_kg * 2.55 * (380.0 - 80.0) / 3600.0;
    items.push(hx_item("E-401", "Feed preheater", "A", q_e401, 200.0, 520.0, 220.0, 80.0, 380.0, 46.0, 420.0, 1.3, "Cr-Mo alloy shell/tube", "fixed_tube", 0.90));

    let q_r401_abs = sec_a.f("q_r401_abs_kw");
    let q_r401_fired = sec_a.f("q_r401_fired_kw");
    let (cp0_r401, n_r401, q_each_r401) = cp0_turton(3.0680, 0.6597, 0.0194, q_r401_abs, 3000.0, 100000.0);
    let fp_r401 = fp_furnace(40.5);
    let fbm_r401 = 2.19 * 1.4 * fp_r401;
    let cat_r401_usd = 0.045 * (q_r401_abs / 1000.0) * 1e6;
    items.push(make_item("R-401", "Primary reformer", "A", "Vessel / Reactor",
        format!("Absorbed duty Q_abs = {:.1} MW (fired = {:.1} MW at 85% eff.); local S/C = {:.2} (38% NG split)", q_r401_abs / 1000.0, q_r401_fired / 1000.0, sec_a.f("sc_local_r401")),
        format!("Turton reformer furnace sized on Q_abs = {:.1} MW ({n_r401} radiant box(es) x {:.1} MW)", q_r401_abs / 1000.0, q_each_r401 / 1000.0),
        "Absorbed heat duty", q_r401_abs, "kW", n_r401, cp0_r401, 1.4, fp_r401, fbm_r401, 2.19,
        "HK-40 / HP-40 alloy tubes, refractory radiant box", 45.0, 880.0,
        Extra { catalyst: cat_r401_usd,
            note: format!("Initial Ni catalyst fill (${:.2}M) added directly to FCI without OSBL markup", cat_r401_usd / 1e6),
            ..Default::default() }));

    items.push(comp_item("C-402", "Oxygen compressor", "A", comp_kw.f("C-402"), 1.01, 39.0, 25.0, 5.8, "SS-316 / bronze-labyrinth (CGA G-4.4 O2-clean)"));

    let n_atr_tot = 100.0f64.max(species_sum(sec_a.get("n_atr")));
    let v_stp_m3_h = n_atr_tot * 22.414;
    let v_cat_atr = 10.0f64.max(v_stp_m3_h / 5000.0);
    let v_ves_atr = v_cat_atr * 2.2;
    let d_atr = (4.0 * v_ves_atr / (pi * 3.5)).powf(1.0 / 3.0);
    let h_atr = 3.5 * d_atr;
    let burner_atr_cbm = 1.6e6 * (ng_kg / 38000.0).powf(0.6);
    let cat_atr_usd = 1.2e6 * (ng_kg / 38000.0).powf(0.6);
    items.push(vessel_item("R-402", "Autothermal reformer", "A", v_ves_atr, d_atr, h_atr, 42.0, t_atr_c, 2.2,
        "Cr-Mo shell (API RP 941) with high-alumina refractory + O2 burner",
        format!("Syngas = {} kmol/h at {t_atr_c:.0} degC, 36 bar; GHSV = 5,000 h^-1 (STP)", fmt_c(n_atr_tot, 0)),
        format!("V_cat = {}/5,000 = {v_cat_atr:.1} m^3; V_vessel = 2.2*V_cat = {v_ves_atr:.1} m^3 (D={d_atr:.2} m, H={h_atr:.1} m)", fmt_c(v_stp_m3_h, 0)),
        "vertical",
        Extra { extra_cbm: burner_atr_cbm, extra_cbm0: burner_atr_cbm * 0.6, catalyst: cat_atr_usd,
            note: format!("Includes refractory/O2 burner (${:.2}M); graded Ni catalyst (${:.2}M) added directly to FCI", burner_atr_cbm / 1e6, cat_atr_usd / 1e6) }));

    let q_e402 = 15000.0f64.max(sec_a.f("q_whb_kw"));
    items.push(hx_item("E-402", "Waste-heat boiler", "A", q_e402, 320.0, t_atr_c, 300.0, 250.3, 250.3, 45.0, t_atr_c, 2.2, "Cr-Mo alloy fire-tube/bayonet WHB", "fixed_tube", 1.0));

    let q_e403 = atr_kg * 2.1 * (300.0 - 40.0) / 3600.0 + 0.0f64.max(sec_a.f("cond_kg_h")) * 2260.0 / 3600.0;
    cw_loads.push(("E-403", q_e403));
    items.push(hx_item("E-403", "Syngas cooler", "A", q_e403, 280.0, 300.0, 40.0, 25.0, 38.0, 40.0, 300.0, 1.8, "SS-304 tubes (wet CO2 condensate)", "fixed_tube", 0.90));

    let n_sep_gas = 100.0f64.max(species_sum(sec_a.get("n_sep")));
    let mw_sep = sec_a.f("sep_gas_kg_h") / n_sep_gas;
    let rho_g_v401 = (3350.0 * mw_sep) / (R_U * 313.15);
    let v_g_v401 = (sec_a.f("sep_gas_kg_h") / 5.0f64.max(rho_g_v401)) / 3600.0;
    let u_v401 = 0.08 * (1.0f64.max((992.0 - rho_g_v401) / 1.0f64.max(rho_g_v401))).sqrt();
    let d_v401 = 1.2f64.max((4.0 * v_g_v401 / (pi * 0.2f64.max(u_v401))).sqrt());
    let h_v401 = 3.6f64.max(3.0 * d_v401);
    let vol_v401 = 0.25 * pi * d_v401 * d_v401 * h_v401;
    items.push(vessel_item("V-401", "Condensate separator", "A", vol_v401, d_v401, h_v401, 38.0, 60.0, 2.0,
        "SS-304 clad vertical KO drum",
        format!("Wet syngas = {} kg/h (MW={mw_sep:.1}) at 40 degC, 33.5 bar; condensate = {} kg/h", fmt_c(sec_a.f("sep_gas_kg_h"), 0), fmt_c(sec_a.f("cond_kg_h"), 0)),
        format!("Souders-Brown u_max = {u_v401:.2} m/s -> D = {d_v401:.2} m, H = {h_v401:.1} m, V = {vol_v401:.1} m^3"),
        "vertical", Extra::default()));

    items.push(comp_item("C-403", "Synthesis gas compressor", "B", comp_kw.f("C-403"), 33.0, p_syn_bar + 3.5, 40.0, 2.8, "Carbon steel high-pressure barrel"));

    let q_e404 = fresh_kg * 2.8 * (135.0 - 45.0) / 3600.0;
    cw_loads.push(("E-404", q_e404));
    items.push(hx_item("E-404", "Compressor aftercooler", "B", q_e404, 280.0, 135.0, 45.0, 25.0, 38.0, p_syn_bar * 1.15, 160.0, 1.3, "Carbon steel high-P shell/tube", "fixed_tube", 0.90));

    let t_cold_out = 220.0f64.min(170.0f64.max(t_syn_c - 20.0));
    let dt_cold = 20.0f64.max(t_cold_out - 45.0);
    let t_hot_in = (t_cold_out + 15.0).max(t_syn_c);
    let t_hot_out = 65.0f64.max(t_hot_in - dt_cold / 1.05);
    let q_e405 = loop_kg * 2.9 * dt_cold / 3600.0;
    items.push(hx_item("E-405", "Synthesis feed preheater", "B", q_e405, 350.0, t_hot_in, t_hot_out, 45.0, t_cold_out, p_syn_bar * 1.15, 280.0f64.max(t_syn_c + 20.0), 1.8, "Cr-Mo / SS-304 high-P feed/effluent exchanger (API RP 941)", "fixed_tube", 0.90));

    let n_loop_tot = 100.0f64.max(species_sum(sec_b.get("n_feed_r403")));
    let v_stp_loop = n_loop_tot * 22.414;
    let v_cat_r403 = 20.0f64.max(v_stp_loop / 8000.0);
    let v_ves_r403 = v_cat_r403 * 1.60;
    let n_r403_shells: i64 = if v_ves_r403 > 160.0 { 2 } else { 1 };
    let v_r403_each = v_ves_r403 / n_r403_shells as f64;
    let d_r403 = (4.0 * v_r403_each / (pi * 6.0)).powf(1.0 / 3.0);
    let h_r403 = 6.0 * d_r403;
    let cat_r403_usd = v_cat_r403 * 18000.0;
    let (cp0_r403_each, _, _) = cp0_turton(3.4974, 0.4485, 0.1074, v_r403_each, 0.3, 520.0);
    let fp_r403 = fp_vessel(p_syn_bar * 1.15 - 1.013, d_r403);
    let fbm_r403 = 2.25 + 1.82 * 2.2 * fp_r403;
    let q_rxn_kw = 10000.0f64.max(sec_b.f("q_rxn_kw").abs());
    let a_bwr_m2 = (q_rxn_kw * 1000.0) / (400.0 * 10.0f64.max(t_syn_c - 245.0));
    let (cp0_tubes, n_tb, _) = cp0_turton(4.3247, -0.3030, 0.1634, a_bwr_m2, 10.0, 1000.0);
    let bwr_bundle_cbm = cp0_tubes * n_tb as f64 * CEPCI_RATIO * 1.8;
    items.push(make_item("R-403", "Methanol converter", "B", "Vessel / Reactor",
        format!("Loop feed = {} kmol/h at {t_syn_c:.0} degC, {p_syn_bar:.1} bar; Q_rxn = {:.1} MW; GHSV = 8,000 h^-1", fmt_c(n_loop_tot, 0), q_rxn_kw / 1000.0),
        format!("V_cat = {v_cat_r403:.1} m^3; {n_r403_shells} BWR shell(s) (D={d_r403:.2} m, H={h_r403:.1} m, L/D=6.0) + {} m^2 BWR tube bundle", fmt_c(a_bwr_m2, 0)),
        "Reactor shell volume", v_ves_r403, "m^3", n_r403_shells, cp0_r403_each, 2.2, fp_r403, fbm_r403, 2.25 + 1.82,
        "2.25Cr-1Mo shell + SS-316L BWR tubes (API RP 941)", p_syn_bar * 1.15, 300.0f64.max(t_syn_c + 25.0),
        Extra { extra_cbm: bwr_bundle_cbm, extra_cbm0: bwr_bundle_cbm * 0.65, catalyst: cat_r403_usd,
            note: format!("Includes BWR internal tube bundle (${:.2}M); Cu/ZnO/Al2O3 catalyst (${:.2}M) added directly to FCI", bwr_bundle_cbm / 1e6, cat_r403_usd / 1e6) }));

    let q_e406 = loop_kg * 2.8 * 20.0f64.max(t_hot_out - 40.0) / 3600.0 + crude_kg * 1120.0 / 3600.0;
    cw_loads.push(("E-406", q_e406));
    items.push(hx_item("E-406", "Effluent cooler", "B", q_e406, 350.0, t_hot_out, 40.0, 25.0, 38.0, p_syn_bar * 1.15, 130.0f64.max(t_hot_out + 15.0), 1.8, "SS-304 high-P condenser", "fixed_tube", 0.90));

    let mw_vap = vap_v402_kg / 1.0f64.max(species_sum(sec_b.get("n_vap")));
    let rho_g_v402 = 10.0f64.max((inp[4] * mw_vap) / (R_U * 313.15));
    let v_g_v402 = (vap_v402_kg / rho_g_v402) / 3600.0;
    let u_v402 = 0.107 * (1.0f64.max((790.0 - rho_g_v402) / rho_g_v402)).sqrt();
    let d_v402 = 1.6f64.max((4.0 * v_g_v402 / (pi * 0.15f64.max(u_v402))).sqrt());
    let h_v402 = 4.8f64.max(3.5 * d_v402);
    let vol_v402 = 0.25 * pi * d_v402 * d_v402 * h_v402;
    items.push(vessel_item("V-402", "Methanol separator", "B", vol_v402, d_v402, h_v402, p_syn_bar * 1.15, 60.0, 2.0,
        "SS-304 high-pressure vertical flash drum with wire-mesh demister",
        format!("HP flash at 40 degC, {p_syn_bar:.1} bar; crude liquid = {} kg/h, full vapour = {} kg/h", fmt_c(crude_kg, 0), fmt_c(vap_v402_kg, 0)),
        format!("Souders-Brown (demister C_sb=0.107) u_max = {u_v402:.2} m/s -> D = {d_v402:.2} m, H = {h_v402:.1} m, V = {vol_v402:.1} m^3"),
        "vertical", Extra::default()));

    items.push(comp_item("C-404", "Recycle compressor", "B", comp_kw.f("C-404"), 10.0f64.max(p_syn_bar - 2.0), p_syn_bar + 3.0, 40.0, 3.2, "Carbon steel / SS trim high-P barrel circulator"));

    let v_gpm_vlv = (crude_kg / 790.0) * 4.40287;
    let dp_psi_vlv = 100.0f64.max((inp[4] - 190.0) * 0.145038);
    let cv_vlv = 1.35 * v_gpm_vlv * (0.79 / dp_psi_vlv).sqrt();
    let cbm_vlv_2024 = 95000.0 * (10.0f64.max(cv_vlv) / 25.0).powf(0.6);
    items.push(make_item("VLV-401", "Crude methanol let-down valve", "C", "Control Valve",
        format!("Crude MeOH = {} kg/h; DeltaP = {p_syn_bar:.1} -> 1.9 bar ({dp_psi_vlv:.0} psi); LALL ESD blowby guard", fmt_c(crude_kg, 0)),
        format!("Flashing C_v = 1.35 * Q_gpm * sqrt(SG / DeltaP_psi) = {cv_vlv:.1} (anti-cavitation multi-stage trim)"),
        "Flow coefficient C_v", cv_vlv, "gpm/psi^0.5", 1,
        cbm_vlv_2024 / (2.5 * CEPCI_RATIO), 1.8, 1.4, 2.5, 1.5,
        "SS-316 body, Stellite multi-stage flashing trim", p_syn_bar * 1.15, 65.0, Extra::default()));

    let v_rect_kmol_h = (inp[7] + 1.0) * (sec_c.f("refined_kg_h") / 32.04);
    let rho_v_t402 = (145.0 * 32.04) / (R_U * (col.f("T_top_c") + 273.15));
    let rho_l_t402 = 745.0;
    let u_flood_t402 = 0.085 * ((rho_l_t402 - rho_v_t402) / 0.5f64.max(rho_v_t402)).sqrt();
    let v_dot_t402 = (v_rect_kmol_h * 32.04 / 0.5f64.max(rho_v_t402)) / 3600.0;
    let a_col_t402 = v_dot_t402 / (0.80 * u_flood_t402 * 0.88);
    let d_t402_calc = 2.0f64.max((4.0 * a_col_t402 / pi).sqrt());

    let d_t401 = 1.4f64.max(0.55 * d_t402_calc);
    let h_t401 = 20.0 * 0.6 + 4.0;
    items.push(column_item("T-401", "Topping column", "C", 20, d_t401, h_t401, 3.5, 95.0, 1.0,
        "Carbon steel shell, 20 SS-316 sieve trays",
        format!("Crude feed = {} kg/h; light ends = {} kg/h at 160 kPa", fmt_c(crude_kg, 0), fmt_c(sec_c.f("le_kg_h"), 0)),
        format!("20 trays x 0.6 m + 4 m end-space -> H = {h_t401:.1} m, D = {d_t401:.2} m")));

    let q_t401 = 2000.0f64.max(sec_c.f("q_reb_t401_kw"));
    cw_loads.push(("E-407", q_t401 * 0.92));
    items.push(hx_item("E-407", "Topping condenser", "C", q_t401 * 0.92, 850.0, 68.0, 45.0, 25.0, 38.0, 3.5, 80.0, 1.3, "Carbon steel / SS-304 condenser", "fixed_tube", 0.90));
    let v_v403 = 2.0f64.max((0.25 * crude_kg / 790.0) * (5.0 / 60.0) * 2.0);
    let d_v403 = (4.0 * v_v403 / (pi * 3.0)).powf(1.0 / 3.0);
    items.push(vessel_item("V-403", "Topping reflux drum", "C", v_v403, d_v403, 3.0 * d_v403, 3.5, 65.0, 1.0,
        "Carbon steel horizontal reflux drum",
        "5 min liquid residence time at 50% full (160 kPa)".to_string(),
        format!("V = 2 * V_dot_L * 5 min = {v_v403:.1} m^3 (D = {d_v403:.2} m, L = {:.1} m)", 3.0 * d_v403),
        "horizontal", Extra::default()));
    items.push(hx_item("E-408", "Topping reboiler", "C", q_t401, 950.0, 145.0, 145.0, 76.0, 78.0, 5.0, 150.0, 1.3, "Carbon steel vertical thermosyphon reboiler", "fixed_tube", 1.0));
    let (p403, p403_kw) = pump_item("P-403", "Topping reflux pump", "C", 5000.0f64.max(0.25 * crude_kg), 770.0, 300.0, 50.0, 2.3, "SS-316 centrifugal (1+1 spare)");
    items.push(p403);

    let h_t402 = 60.0 * 0.6 + 5.0;
    items.push(column_item("T-402", "Refining column", "C", 60, d_t402_calc, h_t402, 3.5, 115.0, 1.0,
        "Carbon steel shell, 60 SS-316 sieve trays",
        format!("NRTL 60-stage column at 145 kPa top, R = {:.2}, V_rect = {} kmol/h", inp[7], fmt_c(v_rect_kmol_h, 0)),
        format!("Souders-Brown at 80% flood (12% downcomer) -> D = {d_t402_calc:.2} m; 60 trays x 0.6 m + 5 m -> H = {h_t402:.1} m")));

    cw_loads.push(("E-409", col.f("Q_cond_kw").abs()));
    items.push(hx_item("E-409", "Refining condenser", "C", col.f("Q_cond_kw").abs(), 900.0, col.f("T_top_c"), col.f("T_top_c") - 3.0, 25.0, 38.0, 3.5, 85.0, 1.3, "SS-304 tubes (Grade AA product overhead)", "fixed_tube", 0.90));
    let l_t402_tot_kg = sec_c.f("refined_kg_h") + sec_c.f("reflux_t402_kg_h");
    let v_v404 = 4.0f64.max((l_t402_tot_kg / 760.0) * (5.0 / 60.0) * 2.0);
    let d_v404 = (4.0 * v_v404 / (pi * 3.0)).powf(1.0 / 3.0);
    items.push(vessel_item("V-404", "Refining reflux drum", "C", v_v404, d_v404, 3.0 * d_v404, 3.5, 80.0, 1.5,
        "SS-304 horizontal reflux drum (Grade AA service)",
        format!("Overhead liquid (distillate + reflux) = {} kg/h; 5 min holdup at 50% full", fmt_c(l_t402_tot_kg, 0)),
        format!("V = 2 * ({}/760) * (5/60) = {v_v404:.1} m^3 (D = {d_v404:.2} m, L = {:.1} m)", fmt_c(l_t402_tot_kg, 0), 3.0 * d_v404),
        "horizontal", Extra::default()));
    items.push(hx_item("E-410", "Refining reboiler", "C", col.f("Q_reb_kw"), 1000.0, 145.0, 145.0, col.f("T_bot_c"), col.f("T_bot_c") + 2.0, 5.0, 155.0, 1.3, "Carbon steel vertical thermosyphon reboiler", "fixed_tube", 1.0));

    let q_e411 = sec_c.f("refined_kg_h") * 2.65 * 10.0f64.max(col.f("T_top_c") - 40.0) / 3600.0;
    cw_loads.push(("E-411", q_e411));
    items.push(hx_item("E-411", "Refined methanol cooler", "C", q_e411, 550.0, col.f("T_top_c"), 40.0, 25.0, 35.0, 3.5, 85.0, 1.8, "SS-304 product cooler (Grade AA)", "fixed_tube", 0.90));

    let (p402, p402_kw) = pump_item("P-402", "Aqueous bottoms pump", "C", 1000.0f64.max(sec_c.f("aq_bot_kg_h")), 955.0, 745.0, col.f("T_bot_c"), 1.6, "Carbon steel / SS trim (1+1 spare)");
    let (p404, p404_kw) = pump_item("P-404", "Refining reflux pump", "C", 10000.0f64.max(l_t402_tot_kg), 755.0, 350.0, col.f("T_top_c"), 2.3, "SS-316 Grade AA service (1+1 spare)");
    items.push(p402);
    items.push(p404);

    let v_hds = 12.0f64.max((ng_kg / 38000.0) * 28.0);
    let d_hds = (4.0 * v_hds / (pi * 3.0)).powf(1.0 / 3.0);
    let hds_cat = 0.65e6 * (ng_kg / 38000.0);
    items.push(vessel_item("R-400", "HDS / ZnO sulfur guard beds", "A", v_hds, d_hds, 3.0 * d_hds, 46.0, 380.0, 1.8,
        "Cr-Mo alloy (CoMo HDS + ZnO guard vessels, API RP 941)",
        format!("NG feed = {} kg/h at 380 degC, 40.5 bar; reduces H2S < 0.1 ppmv", fmt_c(ng_kg, 0)),
        format!("GHSV = 2,000 h^-1 -> V = {v_hds:.1} m^3 (D = {d_hds:.2} m, H = {:.1} m)", 3.0 * d_hds),
        "vertical",
        Extra { catalyst: hds_cat,
            note: format!("Initial CoMo + ZnO bed charge (${:.2}M) added directly to FCI without OSBL markup", hds_cat / 1e6),
            ..Default::default() }));

    let sum_cp0_2024: f64 = items.iter().map(|it| it.f("cp0_2024_tot_usd")).sum();
    let sum_cbm: f64 = items.iter().map(|it| it.f("cbm_2024_usd")).sum();
    let sum_cbm0: f64 = items.iter().map(|it| it.f("cbm0_2024_usd")).sum();
    let sum_catalyst: f64 = items.iter().map(|it| it.f("catalyst_2024_usd")).sum();
    let contingency_fee = 0.18 * sum_cbm;
    let c_tm = sum_cbm + contingency_fee;
    let aux_osbl = 0.50 * sum_cbm0;
    let c_gr = c_tm + aux_osbl + sum_catalyst;
    let working_cap = 0.10 * c_gr;
    let (i_rate, n_yr) = (0.10f64, 15i32);
    let crf = i_rate * (1.0 + i_rate).powi(n_yr) / ((1.0 + i_rate).powi(n_yr) - 1.0);
    let capex_ann = crf * c_gr;
    let fixed_opex_yr = 0.06 * c_gr;
    let total_cw_kw: f64 = cw_loads.iter().map(|(_, v)| *v).sum();
    let total_pump_kw = p402_kw + p403_kw + p404_kw;
    let n_equipment = items.len();

    let summary = obj(vec![
        ("cepci_base", n(CEPCI_BASE)), ("cepci_curr", n(CEPCI_CURR)),
        ("cepci_year", n(2024.0)), ("n_equipment", n(n_equipment as f64)),
        ("sum_cp0_2024_usd", n(rnd(sum_cp0_2024, 0))),
        ("sum_cbm_2024_usd", n(rnd(sum_cbm, 0))),
        ("sum_cbm0_2024_usd", n(rnd(sum_cbm0, 0))),
        ("sum_catalyst_2024_usd", n(rnd(sum_catalyst, 0))),
        ("contingency_fee_usd", n(rnd(contingency_fee, 0))),
        ("c_tm_usd", n(rnd(c_tm, 0))), ("aux_osbl_usd", n(rnd(aux_osbl, 0))),
        ("c_gr_usd", n(rnd(c_gr, 0))), ("working_cap_usd", n(rnd(working_cap, 0))),
        ("interest_rate", n(i_rate)), ("plant_life_yr", n(n_yr as f64)),
        ("crf", n(rnd(crf, 5))), ("capex_ann_usd_yr", n(rnd(capex_ann, 0))),
        ("fixed_opex_rate", n(0.06)), ("fixed_opex_usd_yr", n(rnd(fixed_opex_yr, 0))),
        ("total_cw_kw", n(rnd(total_cw_kw, 1))),
        ("total_pump_kw", n(rnd(total_pump_kw, 1))),
        ("cw_breakdown_kw", obj(cw_loads.iter().map(|(k, v)| (*k, n(rnd(*v, 1)))).collect())),
    ]);
    (if detailed { arr(items) } else { arr(vec![]) }, summary)
}

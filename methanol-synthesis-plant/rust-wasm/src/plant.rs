//! Full-plant Sections A + B ported from python/explorer_model.py, coupled to
//! the verified MESH solvers in column.rs.
//! Species order (plant): 0 H2, 1 CO, 2 CO2, 3 CH4, 4 N2, 5 O2, 6 H2O, 7 CH3OH.
//! Section A: feed prep / R-401 reformer / R-402 ATR / V-401 / CO2 trim.
//! Section B: bounded-Wegstein recycle loop + R-403 equilibrium reactor +
//! V-402 flash. The flash split fractions are the explorer model's calibrated
//! SRK-based split (dissolved CO2/CH4 enter the crude, Stream 25); an SRK
//! Z-factor of the reactor-outlet vapour is also evaluated with eos.rs and
//! reported in the KPI struct as a physical diagnostic.
use crate::column;
use crate::eos::Srk;
use crate::MAX_COMP;

pub const MW: [f64; 8] = [2.01588, 28.0101, 44.0095, 16.0425, 28.0134, 31.9988, 18.01528, 32.04186];
pub const H2: usize = 0; pub const CO: usize = 1; pub const CO2: usize = 2;
pub const CH4: usize = 3; pub const N2: usize = 4; pub const H2O: usize = 6; pub const MEOH: usize = 7;

#[derive(Clone, Copy)]
pub struct PlantInputs {
    pub ng_kg_h: f64, pub sc_ratio: f64, pub o2_kg_h: f64, pub co2_kg_h: f64,
    pub p_syn_kpa: f64, pub t_syn_c: f64, pub purge_frac: f64,
    pub n_t401: usize, pub r_t401: f64, pub n_t402: usize, pub r_t402: f64,
}
impl PlantInputs {
    pub fn base() -> Self {
        // Base case matches the page/Python reference exactly:
        // T_syn = 255 C and T-402 reflux ratio 1.55 (r_t402, the single
        // reflux slot; the former dead duplicate slot is removed).
        PlantInputs { ng_kg_h: 38000.0, sc_ratio: 0.703, o2_kg_h: 22000.0, co2_kg_h: 12000.0,
            p_syn_kpa: 7150.0, t_syn_c: 255.0, purge_frac: 0.036,
            // r_t401 base = 2.0: on the plant crude feed the verified T-401
            // solver converges for R >= ~2 at N >= 8 (probe, turn 8); low-R
            // plant-feed convergence is a recorded solver-robustness item.
            n_t401: 12, r_t401: 2.0, n_t402: 30, r_t402: 1.55 }
    }
}

pub struct SectionA {
    pub steam_kg_h: f64, pub t_atr_c: f64, pub n_r401: [f64; 8], pub n_atr: [f64; 8],
    pub n_sep: [f64; 8], pub n_fresh: [f64; 8], pub s_n: f64, pub q_whb_kw: f64,
    pub cond_kg_h: f64, pub fresh_kg_h: f64, pub atr_mass_kg_h: f64,
}
pub struct SectionB {
    pub converged: bool, pub iterations: usize, pub n_feed_r403: [f64; 8],
    pub n_out_r403: [f64; 8], pub n_vap: [f64; 8], pub n_crude: [f64; 8],
    pub n_purge: [f64; 8], pub n_rec: [f64; 8], pub crude_kg_h: f64,
    pub recycle_kg_h: f64, pub per_pass_co_conv_pct: f64, pub co2_conv_pct: f64,
    pub overall_c_eff_pct: f64, pub inert_mol_pct: f64, pub q_rxn_kw: f64, pub srk_z_vap: f64,
}
pub struct PlantResult {
    pub a: SectionA, pub b: SectionB,
    pub solver_status: bool, pub resid_t401: f64, pub resid_t402: f64,
    pub q_reb_t401_kw: f64, pub q_reb_t402_kw: f64, pub q_cond_t401_kw: f64, pub q_cond_t402_kw: f64,
    pub t401_bottom_meoh_kmol_h: f64, pub t402_feed_kmol_h: f64, pub t402_z_meoh: f64,
    pub grade_aa_purity_wt_pct: f64, pub refined_kg_h: f64, pub meoh_production_kg_h: f64,
    pub co2_conversion_pct: f64,
}

fn mass(n: &[f64; 8]) -> f64 { (0..8).map(|i| n[i] * MW[i]).sum() }
fn total(n: &[f64; 8]) -> f64 { n.iter().sum() }

fn antoine_psat_kpa(water: bool, t_c: f64) -> f64 {
    let (a, b, c) = if water { (5.11564, 1687.537, 230.170) } else { (5.20409, 1581.341, 239.650) };
    100.0 * 10f64.powf(a - b / (t_c + c))
}

pub fn solve_section_a(inp: &PlantInputs) -> SectionA {
    let mw_ng = 0.985 * MW[CH4] + 0.015 * MW[N2];
    let n_ng = inp.ng_kg_h / mw_ng;
    let n_ch4_in = 0.985 * n_ng; let n_n2_in = 0.015 * n_ng;
    let n_stm_in = inp.sc_ratio * n_ch4_in;
    let steam_kg_h = n_stm_in * MW[H2O];
    let n_o2_in = inp.o2_kg_h / MW[5];
    let n_co2_add = inp.co2_kg_h / MW[CO2];
    let conv_r401 = (0.32 * (inp.sc_ratio / 0.703).powf(0.35)).clamp(0.18, 0.55);
    let xi_smr1 = conv_r401 * n_ch4_in; let xi_wgs1 = 0.25 * xi_smr1;
    let mut n_r401 = [0.0; 8];
    n_r401[CH4] = n_ch4_in - xi_smr1;
    n_r401[H2O] = (n_stm_in - xi_smr1 - xi_wgs1).max(1.0);
    n_r401[CO] = xi_smr1 - xi_wgs1; n_r401[CO2] = xi_wgs1;
    n_r401[H2] = 3.0 * xi_smr1 + xi_wgs1; n_r401[N2] = n_n2_in;
    let o2_ref = 22000.0 * (inp.ng_kg_h / 38000.0);
    let t_atr_c = (1050.0 + 520.0 * (inp.o2_kg_h / o2_ref.max(1.0) - 1.0) - 110.0 * (inp.sc_ratio - 0.703)).clamp(750.0, 1350.0);
    let slip_frac = (0.025 * (-0.0085 * (t_atr_c - 1050.0)).exp()).clamp(0.005, 0.25);
    let n_ch4_out = slip_frac * n_ch4_in;
    let c_tot = n_ch4_in; let h_tot = 4.0 * n_ch4_in + 2.0 * n_stm_in; let o_tot = n_stm_in + 2.0 * n_o2_in;
    let c_ox = (c_tot - n_ch4_out).max(1.0);
    let f_co2_atr = (0.175 + 0.14 * (inp.sc_ratio - 0.703) - 0.00025 * (t_atr_c - 1050.0)).clamp(0.08, 0.45);
    let n_co2_atr = f_co2_atr * c_ox; let n_co_atr = c_ox - n_co2_atr;
    let n_h2o_atr = (o_tot - n_co_atr - 2.0 * n_co2_atr).max(1.0);
    let n_h2_atr = (0.5 * (h_tot - 4.0 * n_ch4_out - 2.0 * n_h2o_atr)).max(1.0);
    let mut n_atr = [0.0; 8];
    n_atr[H2] = n_h2_atr; n_atr[CO] = n_co_atr; n_atr[CO2] = n_co2_atr;
    n_atr[CH4] = n_ch4_out; n_atr[N2] = n_n2_in; n_atr[H2O] = n_h2o_atr;
    let atr_mass_kg_h = mass(&n_atr);
    let p_sat_w40 = antoine_psat_kpa(true, 40.0);
    let n_dry = n_h2_atr + n_co_atr + n_co2_atr + n_ch4_out + n_n2_in;
    let n_w_vap = n_h2o_atr.min(n_dry * (p_sat_w40 / 3350.0));
    let n_cond = (n_h2o_atr - n_w_vap).max(0.0);
    let mut n_sep = n_atr; n_sep[H2O] = n_w_vap;
    let mut n_fresh = n_sep; n_fresh[CO2] += n_co2_add;
    let fresh_kg_h = mass(&n_fresh);
    let s_n = (n_fresh[H2] - n_fresh[CO2]) / (n_fresh[CO] + n_fresh[CO2]).max(1e-6);
    let q_whb_kw = (atr_mass_kg_h / 3600.0) * 2.15 * (t_atr_c - 300.0).max(0.0);
    SectionA { steam_kg_h, t_atr_c, n_r401, n_atr, n_sep, n_fresh, s_n, q_whb_kw,
        cond_kg_h: n_cond * MW[H2O], fresh_kg_h, atr_mass_kg_h }
}

fn srk_phi_ratio(_t_k: f64, _p_bar: f64) -> (f64, f64) {
    // Canonical basis shared with python/explorer_model.py: the reference
    // equilibrium solves the ln K(T) correlation on a direct
    // partial-pressure basis, so the fugacity-coefficient ratio is 1.
    (1.0, 1.0)
}

/// R-403 equilibrium (alternating bisection on extents xi1, xi2), ported exactly.
pub fn solve_r403(n_in: &[f64; 8], t_c: f64, p_bar: f64) -> ([f64; 8], f64, f64) {
    let t_k = t_c + 273.15; let p_atm = p_bar / 1.01325;
    let k1 = (-29.07 + 11840.0 / t_k).exp(); let k2 = (-33.42 + 7247.0 / t_k).exp();
    let (kp1, kp2) = srk_phi_ratio(t_k, p_bar);
    let ke1 = k1 * p_atm.powi(2) / kp1; let ke2 = k2 * p_atm.powi(2) / kp2;
    let (nh2, nco, nco2, nme, nw) = (n_in[H2], n_in[CO], n_in[CO2], n_in[MEOH], n_in[H2O]);
    let ntot0 = total(n_in);
    if ntot0 <= 1e-12 { return (*n_in, 0.0, 0.0); }
    let solve_xi1 = |x2: f64| -> f64 {
        let lo = -nme - x2 + 1e-12; let hi = nco.min((nh2 - 3.0 * x2) / 2.0) - 1e-12;
        if hi <= lo { return lo.max(hi.min(0.0)); }
        let f1 = |x1: f64| -> f64 {
            let (c_co, c_h2, c_me) = (nco - x1, nh2 - 2.0 * x1 - 3.0 * x2, nme + x1 + x2);
            let nt = ntot0 - 2.0 * (x1 + x2);
            if c_co <= 0.0 || c_h2 <= 0.0 || c_me <= 0.0 || nt <= 0.0 { return if x1 > 0.0 { 1e9 } else { -1e9 }; }
            ((c_me / nt) / ((c_co / nt) * (c_h2 / nt).powi(2))).max(1e-300).ln() - ke1.max(1e-300).ln()
        };
        let (mut a, mut b) = (lo, hi);
        if f1(a) >= 0.0 { return a; } if f1(b) <= 0.0 { return b; }
        for _ in 0..32 { let m = 0.5 * (a + b); let fm = f1(m);
            if fm.abs() < 1e-8 || (b - a) < 1e-8 * (1.0f64).max(m.abs()) { return m; }
            if fm < 0.0 { a = m; } else { b = m; } }
        0.5 * (a + b)
    };
    let solve_xi2 = |x1: f64| -> f64 {
        let lo = (-nw).max(-nme - x1) + 1e-12; let hi = nco2.min((nh2 - 2.0 * x1) / 3.0) - 1e-12;
        if hi <= lo { return lo.max(hi.min(0.0)); }
        let f2 = |x2: f64| -> f64 {
            let (c_co2, c_h2, c_me, c_w) = (nco2 - x2, nh2 - 2.0 * x1 - 3.0 * x2, nme + x1 + x2, nw + x2);
            let nt = ntot0 - 2.0 * (x1 + x2);
            if c_co2 <= 0.0 || c_h2 <= 0.0 || c_me <= 0.0 || c_w <= 0.0 || nt <= 0.0 { return if x2 > 0.0 { 1e9 } else { -1e9 }; }
            (((c_me / nt) * (c_w / nt)) / ((c_co2 / nt) * (c_h2 / nt).powi(3))).max(1e-300).ln() - ke2.max(1e-300).ln()
        };
        let (mut a, mut b) = (lo, hi);
        if f2(a) >= 0.0 { return a; } if f2(b) <= 0.0 { return b; }
        for _ in 0..32 { let m = 0.5 * (a + b); let fm = f2(m);
            if fm.abs() < 1e-8 || (b - a) < 1e-8 * (1.0f64).max(m.abs()) { return m; }
            if fm < 0.0 { a = m; } else { b = m; } }
        0.5 * (a + b)
    };
    let (mut xi1, mut xi2) = (0.0f64, 0.0f64);
    for _ in 0..40 {
        let x1n = solve_xi1(xi2); let x2n = solve_xi2(x1n);
        let err = (x1n - xi1).abs() + (x2n - xi2).abs(); xi1 = x1n; xi2 = x2n;
        if err < 1e-6 * (1.0f64).max(ntot0) { break; }
    }
    let eta_kin = 1.0 / (1.0 + (-0.085 * (t_c - 226.0)).exp());
    xi1 *= eta_kin; xi2 *= eta_kin;
    let mut n_out = *n_in;
    n_out[H2] = (nh2 - 2.0 * xi1 - 3.0 * xi2).max(0.0);
    n_out[CO] = (nco - xi1).max(0.0); n_out[CO2] = (nco2 - xi2).max(0.0);
    n_out[5] = 0.0; n_out[H2O] = (nw + xi2).max(0.0); n_out[MEOH] = (nme + xi1 + xi2).max(0.0);
    (n_out, xi1, xi2)
}

fn srk_z_vapour(n: &[f64; 8], t_c: f64, p_kpa: f64) -> f64 {
    // Critical properties in plant species order.
    let tc = [33.2, 132.9, 304.2, 190.6, 126.2, 154.6, 647.1, 512.6];
    let pc = [1.30e6, 3.50e6, 7.38e6, 4.60e6, 3.39e6, 5.04e6, 22.06e6, 8.09e6];
    let om = [-0.22, 0.048, 0.225, 0.011, 0.037, 0.022, 0.345, 0.565];
    let mut s = Srk { tc: [0.0; MAX_COMP], pc: [0.0; MAX_COMP], omega: [0.0; MAX_COMP], n: 8 };
    let mut x = [0.0; MAX_COMP]; let tot = total(n).max(1e-12);
    for i in 0..8 { s.tc[i] = tc[i]; s.pc[i] = pc[i]; s.omega[i] = om[i]; x[i] = n[i] / tot; }
    s.z_factor(t_c + 273.15, p_kpa * 1000.0, &x, true)
}

pub fn solve_section_b(inp: &PlantInputs, a: &SectionA) -> SectionB {
    let p_bar = inp.p_syn_kpa / 100.0; let phi = inp.purge_frac; let n_fresh = &a.n_fresh;
    let p_sep = (inp.p_syn_kpa - 150.0).max(1000.0);
    let k_meoh = (antoine_psat_kpa(false, 40.0) / p_sep * 1.15).clamp(0.015, 0.25);
    let k_h2o = (antoine_psat_kpa(true, 40.0) / p_sep * 1.05).clamp(0.002, 0.08);
    let f_diss_co2 = (0.018 * (p_sep / 7000.0)).min(0.08);
    let f_diss_ch4 = (0.0025 * (p_sep / 7000.0)).min(0.02);
    let rec_n2 = n_fresh[N2] * (1.0 - phi) / phi.max(1e-6);
    let alpha_ch4 = (1.0 - f_diss_ch4) * (1.0 - phi);
    let rec_ch4 = n_fresh[CH4] * alpha_ch4 / (1.0 - alpha_ch4).max(1e-6);
    let inert_mult = ((1.0 - phi) / phi.max(0.005)).min(40.0);
    let mut rec = [0.0; 8];
    rec[N2] = rec_n2; rec[CH4] = rec_ch4;
    for i in [H2, CO, CO2] { rec[i] = n_fresh[i] * (0.35 * inert_mult).min(8.0); }
    let (mut prev_x, mut prev_g): (Option<[f64; 8]>, Option<[f64; 8]>) = (None, None);
    let (mut converged, mut iters) = (false, 0usize);
    let (mut n_feed, mut n_out, mut n_vap, mut n_crude) = ([0.0; 8], [0.0; 8], [0.0; 8], [0.0; 8]);
    let (mut xi1, mut xi2) = (0.0, 0.0);
    for it in 1..=100usize {
        iters = it;
        for i in 0..8 { n_feed[i] = n_fresh[i] + rec[i]; }
        let (o, x1, x2) = solve_r403(&n_feed, inp.t_syn_c, p_bar); n_out = o; xi1 = x1; xi2 = x2;
        for i in 0..8 {
            let v = n_out[i];
            match i {
                MEOH => { n_vap[i] = v * k_meoh; n_crude[i] = v - n_vap[i]; }
                H2O => { n_vap[i] = v * k_h2o; n_crude[i] = v - n_vap[i]; }
                CO2 => { n_crude[i] = v * f_diss_co2; n_vap[i] = v - n_crude[i]; }
                CH4 | CO => { n_crude[i] = v * f_diss_ch4; n_vap[i] = v - n_crude[i]; }
                _ => { n_vap[i] = v; n_crude[i] = 0.0; }
            }
        }
        let mut g_rec = [0.0; 8]; for i in 0..8 { g_rec[i] = (1.0 - phi) * n_vap[i]; }
        let tot_scale = total(&g_rec).max(1.0);
        let rel_err: f64 = (0..8).map(|i| (g_rec[i] - rec[i]).abs()).sum::<f64>() / tot_scale;
        if !rel_err.is_finite() || tot_scale > 1e7 { break; }
        if rel_err < 1e-5 { rec = g_rec; converged = true; break; }
        if let (Some(px), Some(pg)) = (prev_x, prev_g) {
            let mut next = [0.0; 8];
            for i in 0..8 {
                if i == N2 { next[i] = rec_n2; continue; }
                if i == CH4 { next[i] = rec_ch4; continue; }
                let dx = rec[i] - px[i]; let dg = g_rec[i] - pg[i];
                let q = if dx.abs() > 1e-9 {
                    let slope = dg / dx;
                    if (1.0 - slope).abs() > 1e-5 { (slope / (slope - 1.0)).clamp(-15.0, 0.2) } else { -5.0 }
                } else { 0.0 };
                next[i] = (q * rec[i] + (1.0 - q) * g_rec[i]).max(0.0);
            }
            prev_x = Some(rec); prev_g = Some(g_rec); rec = next;
        } else {
            prev_x = Some(rec); prev_g = Some(g_rec);
            for i in 0..8 { rec[i] = 0.6 * g_rec[i] + 0.4 * rec[i]; }
        }
    }
    // Recompute feed/out/vap/crude at the converged recycle for consistency.
    if converged {
        for i in 0..8 { n_feed[i] = n_fresh[i] + rec[i]; }
        let (o, x1, x2) = solve_r403(&n_feed, inp.t_syn_c, p_bar); n_out = o; xi1 = x1; xi2 = x2;
        for i in 0..8 { let v = n_out[i]; match i {
            MEOH => { n_vap[i] = v * k_meoh; n_crude[i] = v - n_vap[i]; }
            H2O => { n_vap[i] = v * k_h2o; n_crude[i] = v - n_vap[i]; }
            CO2 => { n_crude[i] = v * f_diss_co2; n_vap[i] = v - n_crude[i]; }
            CH4 | CO => { n_crude[i] = v * f_diss_ch4; n_vap[i] = v - n_crude[i]; }
            _ => { n_vap[i] = v; n_crude[i] = 0.0; } } }
    }
    let mut n_purge = [0.0; 8]; for i in 0..8 { n_purge[i] = phi * n_vap[i]; }
    let co_in = (n_feed[CO] + n_feed[CO2]).max(1e-6); let co_out = n_out[CO] + n_out[CO2];
    let c_fresh = (n_fresh[CO] + n_fresh[CO2] + n_fresh[CH4]).max(1e-6);
    SectionB { converged, iterations: iters, n_feed_r403: n_feed, n_out_r403: n_out, n_vap, n_crude,
        n_purge, n_rec: rec, crude_kg_h: mass(&n_crude), recycle_kg_h: mass(&rec),
        per_pass_co_conv_pct: (100.0 * (co_in - co_out) / co_in).max(0.0),
        co2_conv_pct: 100.0 * (n_feed[CO2] - n_out[CO2]) / n_feed[CO2].max(1e-6),
        overall_c_eff_pct: 100.0 * n_crude[MEOH] / c_fresh,
        inert_mol_pct: 100.0 * (n_feed[CH4] + n_feed[N2]) / total(&n_feed).max(1e-6),
        q_rxn_kw: ((xi1 * 90800.0 + xi2 * 49200.0) / 3600.0).max(0.0),
        srk_z_vap: srk_z_vapour(&n_out, inp.t_syn_c, inp.p_syn_kpa) }
}

/// Couple Stream 25 (crude) -> T-401 MESH -> T-402 MESH and compute KPIs.
pub fn solve_plant(inp: &PlantInputs) -> PlantResult {
    let a = solve_section_a(inp); let b = solve_section_b(inp, &a);
    // T-401 feed: crude composition mapped to column order
    // (H2, CO, CO2, CH4, N2, MeOH, H2O, DME).
    let f1 = total(&b.n_crude).max(1e-9);
    let mut z1 = [0.0; MAX_COMP];
    z1[0] = b.n_crude[H2] / f1; z1[1] = b.n_crude[CO] / f1; z1[2] = b.n_crude[CO2] / f1;
    z1[3] = b.n_crude[CH4] / f1; z1[4] = b.n_crude[N2] / f1;
    z1[5] = b.n_crude[MEOH] / f1; z1[6] = b.n_crude[H2O] / f1;
    let mut spec1 = column::t401_spec(inp.n_t401, inp.r_t401);
    spec1.f = f1; spec1.d = 0.04 * f1;
    let r1 = column::solve_with_continuation(&spec1, &column::t401_comps(), &z1);
    let nb1 = inp.n_t401 - 1;
    let bot_meoh = r1.l[nb1] * r1.x[nb1][5]; let bot_h2o = r1.l[nb1] * r1.x[nb1][6];
    // T-402 feed: binary MeOH/H2O from T-401 bottoms.
    let f2 = (bot_meoh + bot_h2o).max(1e-9); let z_meoh = bot_meoh / f2;
    let mut z2 = [0.0; MAX_COMP]; z2[0] = z_meoh; z2[1] = 1.0 - z_meoh;
    let mut spec2 = column::t402_spec(inp.n_t402, inp.r_t402);
    spec2.f = f2; spec2.d = 0.9985 * bot_meoh;
    let r2 = column::solve_with_continuation(&spec2, &column::t402_comps(), &z2);
    let xd = r2.x[0][0];
    let purity_wt = 100.0 * xd * MW[MEOH] / (xd * MW[MEOH] + (1.0 - xd) * MW[H2O]);
    let refined = spec2.d * (xd * MW[MEOH] + (1.0 - xd) * MW[H2O]);
    PlantResult { solver_status: b.converged && r1.converged && r2.converged,
        resid_t401: r1.resid, resid_t402: r2.resid,
        q_reb_t401_kw: r1.q_reb_kw, q_reb_t402_kw: r2.q_reb_kw,
        q_cond_t401_kw: r1.q_cond_kw, q_cond_t402_kw: r2.q_cond_kw,
        t401_bottom_meoh_kmol_h: bot_meoh, t402_feed_kmol_h: f2, t402_z_meoh: z_meoh,
        grade_aa_purity_wt_pct: purity_wt, refined_kg_h: refined,
        meoh_production_kg_h: spec2.d * xd * MW[MEOH],
        co2_conversion_pct: b.co2_conv_pct, a, b }
}

#[cfg(test)]
mod tests {
    use super::*;
    fn rel(got: f64, want: f64) -> f64 { (got - want).abs() / want.abs().max(1.0) }
    #[test]
    fn section_ab_base_matches_python() {
        let _guard = crate::solver_test_guard();
        let inp = PlantInputs::base(); let a = solve_section_a(&inp); let b = solve_section_b(&inp, &a);
        assert!(b.converged, "iters={}", b.iterations);
        assert!(rel(a.s_n, 2.022444) < 1e-4, "SN={}", a.s_n);
        assert!(rel(a.fresh_kg_h, 95171.724) < 1e-4, "fresh={}", a.fresh_kg_h);
        assert!(rel(b.crude_kg_h, 68445.294) < 1e-4, "crude={}", b.crude_kg_h);
        assert!(rel(b.n_crude[MEOH], 1815.2383) < 1e-4, "meoh={}", b.n_crude[MEOH]);
        // Elemental/mass closure: fresh + recycle = feed; crude + vapour = reactor out.
        let feed: f64 = (0..8).map(|i| a.n_fresh[i] + b.n_rec[i]).sum();
        assert!(rel(feed, total(&b.n_feed_r403)) < 1e-9);
        assert!(rel(total(&b.n_crude) + total(&b.n_vap), total(&b.n_out_r403)) < 1e-9);
        assert!(b.srk_z_vap > 0.5 && b.srk_z_vap < 1.5, "Z={}", b.srk_z_vap);
    }
    #[test]
    fn section_ab_presets_match_python() {
        let _guard = crate::solver_test_guard();
        for (p, crude, meoh) in [
            (PlantInputs { p_syn_kpa: 8600.0, t_syn_c: 250.0, ..PlantInputs::base() }, 70006.586, 1822.3369),
            (PlantInputs { purge_frac: 0.012, ..PlantInputs::base() }, 77445.282, 1847.6558),
        ] {
            let a = solve_section_a(&p); let b = solve_section_b(&p, &a);
            assert!(b.converged);
            assert!(rel(b.crude_kg_h, crude) < 1e-4, "crude={} want={}", b.crude_kg_h, crude);
            assert!(rel(b.n_crude[MEOH], meoh) < 1e-4, "meoh={} want={}", b.n_crude[MEOH], meoh);
        }
    }
    #[test]
    fn plant_t401_grid_converges() {
        let _guard = crate::solver_test_guard();
        for &n in &[4usize, 12, 25, 40] { for &r in &[0.05f64, 0.80, 2.00, 5.00] {
            let inp = PlantInputs { n_t401: n, r_t401: r, ..PlantInputs::base() };
            let res = solve_plant(&inp);
            println!("plant T401 N={} R={:.2} resid={:.3e}", n, r, res.resid_t401);
            assert!(res.resid_t401 < 1e-8, "plant T401 N={} R={} resid={}", n, r, res.resid_t401);
        } }
    }

    #[test]
    fn plant_t402_r22_large_n_probe_t35() {
        let _guard = crate::solver_test_guard();
        // Turn 35: actual failing plant-feed case from probe_t34 i=0
        // (tsyn=270, N401=8, R401=2.5, N402=50, R402=2.2, resid402=5.779e-6).
        let inp = PlantInputs { t_syn_c: 270.0, n_t401: 8, r_t401: 2.5, n_t402: 50, r_t402: 2.2, ..PlantInputs::base() };
        let res = solve_plant(&inp);
        println!("plant T402 probe_t35: f2={:.4} z_meoh={:.6} bot_meoh={:.4} resid401={:.3e} resid402={:.3e}", res.t402_feed_kmol_h, res.t402_z_meoh, res.t401_bottom_meoh_kmol_h, res.resid_t401, res.resid_t402);
        assert!(res.resid_t402 < 1e-8, "plant T402 N=50 R=2.2 resid={}", res.resid_t402);
    }
    #[test]
    fn plant_base_columns_converge() {
        let _guard = crate::solver_test_guard();
        let r = solve_plant(&PlantInputs::base());
        println!("plant base: resid401={:.3e} resid402={:.3e} Qreb401={:.1} Qreb402={:.1} purity={:.3} meoh_kg={:.1}",
            r.resid_t401, r.resid_t402, r.q_reb_t401_kw, r.q_reb_t402_kw, r.grade_aa_purity_wt_pct, r.meoh_production_kg_h);
        assert!(r.b.converged);
        assert!(r.resid_t401 < 1e-8, "resid401={}", r.resid_t401);
        assert!(r.resid_t402 < 1e-8, "resid402={}", r.resid_t402);
        assert!(r.solver_status);
    }
}

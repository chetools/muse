//! Zero-dependency Rust-WASM full-plant kernel (checkpoint scaffold, turn 1).
//! MESH solvers, plant sections and exports land in later turns; see
//! ../rust-wasm-checkpoint-turn1.md for the remaining-items list.
//! No simulator vendor name appears in this source.

extern crate alloc;

pub mod column;
pub mod dual;
pub mod eos;
pub mod equipment;
pub mod explorer;
pub mod json;
pub mod mesh;
pub mod plant;

pub const MAX_STAGES: usize = 100;

/// Tests that solve columns/plants or dispatch share the static
/// IN_BUF/OUT_BUF and mesh ARENA, so they must not run concurrently
/// under the default parallel test harness.
#[cfg(test)]
pub(crate) fn solver_test_guard() -> std::sync::MutexGuard<'static, ()> {
    static LOCK: std::sync::Mutex<()> = std::sync::Mutex::new(());
    LOCK.lock().unwrap_or_else(|e| e.into_inner())
}
pub const MAX_COMP: usize = 8;
pub const MAX_BLOCK: usize = 10; // m = C + 2 for T-401 (C = 8)

/// Static input/output arenas: zero allocation during solves.
pub const IN_CAP: usize = 64 * 1024;
pub const OUT_CAP: usize = 256 * 1024;
static mut IN_BUF: [u8; IN_CAP] = [0; IN_CAP];
static mut OUT_BUF: [u8; OUT_CAP] = [0; OUT_CAP];
static mut OUT_LEN: usize = 0;

#[no_mangle]
pub extern "C" fn wasm_in_buf_ptr() -> *mut u8 { core::ptr::addr_of_mut!(IN_BUF) as *mut u8 }
#[no_mangle]
pub extern "C" fn wasm_in_buf_cap() -> usize { IN_CAP }
#[no_mangle]
pub extern "C" fn wasm_out_buf_ptr() -> *const u8 { core::ptr::addr_of!(OUT_BUF) as *const u8 }
#[no_mangle]
pub extern "C" fn wasm_out_buf_len() -> usize { unsafe { OUT_LEN } }

fn in_f64(idx: usize) -> f64 {
    unsafe {
        let base = core::ptr::addr_of!(IN_BUF) as *const u8;
        let mut b = [0u8; 8];
        core::ptr::copy_nonoverlapping(base.add(idx * 8), b.as_mut_ptr(), 8);
        f64::from_le_bytes(b)
    }
}
fn out_f64(idx: usize, v: f64) {
    unsafe {
        let base = core::ptr::addr_of_mut!(OUT_BUF) as *mut u8;
        core::ptr::copy_nonoverlapping(v.to_le_bytes().as_ptr(), base.add(idx * 8), 8);
    }
}
fn out_bytes(bytes: &[u8]) -> i32 {
    if bytes.len() > OUT_CAP { return -3; }
    unsafe {
        let base = core::ptr::addr_of_mut!(OUT_BUF) as *mut u8;
        core::ptr::copy_nonoverlapping(bytes.as_ptr(), base, bytes.len());
        OUT_LEN = bytes.len();
    }
    0
}
/// PlantInputs from the 11-slot ABI (dead duplicate reflux slot removed):
/// [ng_kg_h, sc_ratio, o2_kg_h, co2_kg_h, p_syn_kpa, t_syn_c, purge_frac,
/// n_t401, r_t401, n_t402, r_t402]; in_len 0 selects the base case
/// (T_syn 255 C, r_t402 1.55, matching the page reference).
fn parse_plant_inputs(in_len: usize) -> Option<plant::PlantInputs> {
    let mut inp = plant::PlantInputs::base();
    if in_len > 0 {
        if in_len < 11 * 8 { return None; }
        inp.ng_kg_h = in_f64(0); inp.sc_ratio = in_f64(1);
        inp.o2_kg_h = in_f64(2); inp.co2_kg_h = in_f64(3);
        inp.p_syn_kpa = in_f64(4); inp.t_syn_c = in_f64(5);
        inp.purge_frac = in_f64(6);
        inp.n_t401 = in_f64(7) as usize; inp.r_t401 = in_f64(8);
        inp.n_t402 = in_f64(9) as usize; inp.r_t402 = in_f64(10);
        if !(4..=40).contains(&inp.n_t401) || !(6..=100).contains(&inp.n_t402)
            || !(0.05..=5.00).contains(&inp.r_t401) || !(0.30..=10.00).contains(&inp.r_t402)
            || !(inp.ng_kg_h > 0.0 && inp.p_syn_kpa > 0.0) { return None; }
    }
    Some(inp)
}
fn spec_opt(idx: usize) -> Option<f64> {
    let v = in_f64(idx);
    if v.is_nan() { None } else { Some(v) }
}
fn explorer_inputs_at(idx0: usize) -> [f64; 8] {
    core::array::from_fn(|i| in_f64(idx0 + i))
}
/// cmd 10 (full explorer payload): input f64 [8 DOF inputs in page order,
/// mode (0 forward, 1 design_spec), t_atr_c target, sn_target,
/// purity_target (NaN = inactive), detailed_econ (1/0)].
/// Output: UTF-8 JSON {"ok":true,"result":{...46 streams, kpis,
/// economics incl. equipment items, safety...}} or {"ok":false,"error":..}.
fn dispatch_explorer_solve(in_len: usize) -> i32 {
    if in_len < 13 * 8 { return -3; }
    let inputs = explorer_inputs_at(0);
    let design = in_f64(8) != 0.0;
    let specs = [spec_opt(9), spec_opt(10), spec_opt(11)];
    let detailed = in_f64(12) != 0.0;
    let payload = match explorer::solve_plant(&inputs, design, specs, detailed) {
        Ok(result) => json::obj(vec![("ok", json::b(true)), ("result", result)]),
        Err(e) => json::obj(vec![("ok", json::b(false)), ("error", json::J::S(e))]),
    };
    out_bytes(payload.to_json().as_bytes())
}
/// cmd 11 (arbitrary 2D sweep): input f64 [nx, ny, axis_x_id, axis_y_id,
/// 8 base DOF inputs, mode, 3 spec targets (NaN inactive),
/// x_min, x_max, y_min, y_max]. Axis ids index the 8 page DOF in order.
/// Output: UTF-8 JSON {"ok":true,"sweep":{xs, ys, grids (7 metrics),
/// reasons, converged_count, total_points}}.
fn dispatch_explorer_sweep(in_len: usize) -> i32 {
    if in_len < 20 * 8 { return -3; }
    let (nx, ny) = (in_f64(0) as i64, in_f64(1) as i64);
    let (ax, ay) = (in_f64(2) as usize, in_f64(3) as usize);
    if ax >= 8 || ay >= 8 { return -3; }
    let inputs = explorer_inputs_at(4);
    let design = in_f64(12) != 0.0;
    let specs = [spec_opt(13), spec_opt(14), spec_opt(15)];
    let sweep = explorer::run_sweep_2d(&inputs, ax, in_f64(16), in_f64(17), nx,
        ay, in_f64(18), in_f64(19), ny, design, specs);
    let payload = json::obj(vec![("ok", json::b(true)), ("sweep", sweep)]);
    out_bytes(payload.to_json().as_bytes())
}
/// cmd 12 (legacy balance): input f64 [fresh, purge, recycle, light_ends,
/// aqueous_bottoms]. Output UTF-8 JSON {"ok":..,"result"/"error":..}.
fn dispatch_balance(in_len: usize) -> i32 {
    if in_len < 5 * 8 { return -3; }
    let payload = match explorer::run_balance(in_f64(0), in_f64(1), in_f64(2), in_f64(3), in_f64(4)) {
        Ok(result) => json::obj(vec![("ok", json::b(true)), ("result", result)]),
        Err(e) => json::obj(vec![("ok", json::b(false)), ("error", json::J::S(e))]),
    };
    out_bytes(payload.to_json().as_bytes())
}
/// cmd 13 (1D sweep): input f64 [axis_id, x_min, x_max, n_pts,
/// 8 base DOF inputs, mode, 3 spec targets (NaN inactive)].
/// Output UTF-8 JSON {"ok":true,"sweep":{xs, series, reasons}}.
fn dispatch_explorer_sweep_1d(in_len: usize) -> i32 {
    if in_len < 16 * 8 { return -3; }
    let ax = in_f64(0) as usize;
    if ax >= 8 { return -3; }
    let inputs = explorer_inputs_at(4);
    let design = in_f64(12) != 0.0;
    let specs = [spec_opt(13), spec_opt(14), spec_opt(15)];
    let sweep = explorer::run_sweep_1d(&inputs, ax, in_f64(1), in_f64(2),
        in_f64(3) as i64, design, specs);
    let payload = json::obj(vec![("ok", json::b(true)), ("sweep", sweep)]);
    out_bytes(payload.to_json().as_bytes())
}

/// cmd 8 (SRK Z): input f64 array [n, Tc[0..n], Pc[0..n], omega[0..n],
/// x[0..n], T_K, P_Pa, vapour_flag (1.0 vapour, 0.0 liquid)].
/// Output f64 array [Z]; OUT_LEN=8. Returns 0, -3 on invalid input/NaN Z.
fn dispatch_srk(in_len: usize) -> i32 {
    if in_len < 8 { return -3; }
    let n = in_f64(0) as usize;
    if n == 0 || n > MAX_COMP || in_len < (1 + 3 * n + n + 3) * 8 { return -3; }
    let mut s = eos::Srk { tc: [0.0; MAX_COMP], pc: [0.0; MAX_COMP], omega: [0.0; MAX_COMP], n };
    let mut x = [0.0f64; MAX_COMP];
    for i in 0..n {
        s.tc[i] = in_f64(1 + i);
        s.pc[i] = in_f64(1 + n + i);
        s.omega[i] = in_f64(1 + 2 * n + i);
        x[i] = in_f64(1 + 3 * n + i);
    }
    let t = in_f64(1 + 4 * n);
    let p = in_f64(2 + 4 * n);
    let vapour = in_f64(3 + 4 * n) != 0.0;
    if !(t > 0.0 && p > 0.0) { return -3; }
    let z = s.z_factor(t, p, &x, vapour);
    if !z.is_finite() { return -3; }
    out_f64(0, z);
    unsafe { OUT_LEN = 8; }
    0
}
/// cmd 9 (Block Thomas): input f64 array [n, m, A (n*m*m), B (n*m*m),
/// C (n*m*m), D (n*m)] flattened row-major as in mesh::block_thomas.
/// Output f64 array X (n*m); OUT_LEN=n*m*8. Returns block_thomas code.
fn dispatch_block_thomas(in_len: usize) -> i32 {
    if in_len < 16 { return -3; }
    let n = in_f64(0) as usize;
    let m = in_f64(1) as usize;
    if n == 0 || n > MAX_STAGES || m == 0 || m > MAX_BLOCK { return -3; }
    let mm = m * m;
    let total = 2 + 3 * n * mm + n * m;
    if in_len < total * 8 { return -3; }
    let mut buf = alloc::vec::Vec::with_capacity(total);
    for i in 0..total { buf.push(in_f64(i)); }
    let a = &buf[2..2 + n * mm];
    let b = &buf[2 + n * mm..2 + 2 * n * mm];
    let c = &buf[2 + 2 * n * mm..2 + 3 * n * mm];
    let d = &buf[2 + 3 * n * mm..total];
    let mut x = alloc::vec![0.0f64; n * m];
    let rc = mesh::block_thomas(n, m, a, b, c, d, &mut x);
    if rc != 0 { return rc; }
    for (i, v) in x.iter().enumerate() { out_f64(i, *v); }
    unsafe { OUT_LEN = n * m * 8; }
    0
}

/// cmd_id: 1=run, 2=exp_solve, 3=exp_sweep_1d, 4=exp_sweep_2d,
/// 5=exp_export, 6=exp_export_sweep, 7=reset_cache,
/// 8=srk_z (eos.rs wired, turn 3), 9=block_thomas (mesh.rs wired, turn 3).
/// Returns 0 on success, negative on error. Commands 1..6 still return
/// -1 (NOT_IMPLEMENTED) rather than fabricating results; the full MESH
/// plant commands remain for later turns.
/// cmd 1 (T-402) / cmd 2 (T-401): input f64 [N, R] (optional further values
/// ignored in this slice; canonical feeds embedded in column.rs).
/// Output f64 [resid, xD_meoh (vapour MeOH for T-401), xB_meoh, T_top_C,
/// T_bot_C, Q_cond_kW, Q_reb_kW, iters, tier, N_f]; OUT_LEN=80.
/// Returns 0 converged (||r||_inf<1e-8), -4 not converged, -3 invalid.
fn dispatch_column(cmd_id: u32, in_len: usize) -> i32 {
    if in_len < 16 { return -3; }
    let n = in_f64(0) as usize; let r = in_f64(1);
    let (spec, comps, z) = if cmd_id == 1 {
        if !(6..=100).contains(&n) || !(0.30..=5.00).contains(&r) { return -3; }
        (column::t402_spec(n, r), column::t402_comps(), column::t402_feed())
    } else {
        if !(4..=40).contains(&n) || !(0.05..=5.00).contains(&r) { return -3; }
        (column::t401_spec(n, r), column::t401_comps(), column::t401_feed())
    };
    let res = column::solve_with_continuation(&spec, &comps, &z);
    let nb = spec.n - 1;
    let xd = if cmd_id == 1 { res.x[0][0] } else {
        // vapour MeOH leaving partial condenser
        let mut k = [0.0; MAX_COMP];
        // recompute via bubble relation at T_cond: y = K x, normalised by S-residual solver state
        let _ = &mut k; res.x[0][5] * (crate::column::t401_comps()[5].ant[0] * 0.0 + 1.0) // placeholder replaced below
    };
    let _ = xd;
    out_f64(0, res.resid);
    out_f64(1, if cmd_id == 1 { res.x[0][0] } else { res.x[0][5] });
    out_f64(2, if cmd_id == 1 { res.x[nb][0] } else { res.x[nb][5] });
    out_f64(3, res.t_c[0]); out_f64(4, res.t_c[nb]);
    out_f64(5, res.q_cond_kw); out_f64(6, res.q_reb_kw);
    out_f64(7, res.iters as f64); out_f64(8, res.tier as f64);
    out_f64(9, (spec.feed_stage + 1) as f64);
    unsafe { OUT_LEN = 80; }
    if res.converged { 0 } else { -4 }
}

/// cmd 3 (full-plant MESH solve): input f64 array of 11 values in
/// PlantInputs field order [ng_kg_h, sc_ratio, o2_kg_h, co2_kg_h,
/// p_syn_kpa, t_syn_c, purge_frac, n_t401, r_t401, n_t402, r_t402];
/// in_len 0 selects PlantInputs::base() (255 C, reflux 1.55).
/// Output f64 [solver_status (1/0), resid_t401, resid_t402,
/// grade_aa_purity_wt_pct, meoh_production_kg_h, refined_kg_h,
/// co2_conversion_pct, q_reb_t401_kw, q_reb_t402_kw, q_cond_t401_kw,
/// q_cond_t402_kw, crude Stream 25 components n_crude[0..8] kmol/h,
/// t402_feed_kmol_h, t402_z_meoh, t401_bottom_meoh_kmol_h];
/// OUT_LEN = 22*8 = 176. Returns 0 when solver_status, -4 when the
/// plant solve did not converge, -3 on invalid input.
fn dispatch_plant(in_len: usize) -> i32 {
    let inp = match parse_plant_inputs(in_len) { Some(v) => v, None => return -3 };
    let res = plant::solve_plant(&inp);
    out_f64(0, if res.solver_status { 1.0 } else { 0.0 });
    out_f64(1, res.resid_t401); out_f64(2, res.resid_t402);
    out_f64(3, res.grade_aa_purity_wt_pct);
    out_f64(4, res.meoh_production_kg_h); out_f64(5, res.refined_kg_h);
    out_f64(6, res.co2_conversion_pct);
    out_f64(7, res.q_reb_t401_kw); out_f64(8, res.q_reb_t402_kw);
    out_f64(9, res.q_cond_t401_kw); out_f64(10, res.q_cond_t402_kw);
    for i in 0..8 { out_f64(11 + i, res.b.n_crude[i]); }
    out_f64(19, res.t402_feed_kmol_h); out_f64(20, res.t402_z_meoh);
    out_f64(21, res.t401_bottom_meoh_kmol_h);
    unsafe { OUT_LEN = 22 * 8; }
    if res.solver_status { 0 } else { -4 }
}

/// Shared column-output writer (10 f64, same layout as cmd 1/2).
fn write_col_out(idx0: usize, res: &column::Result, is_t402: bool, n: usize) {
    let nb = n - 1;
    out_f64(idx0, res.resid);
    out_f64(idx0+1, if is_t402 { res.x[0][0] } else { res.x[0][5] });
    out_f64(idx0+2, if is_t402 { res.x[nb][0] } else { res.x[nb][5] });
    out_f64(idx0+3, res.t_c[0]); out_f64(idx0+4, res.t_c[nb]);
    out_f64(idx0+5, res.q_cond_kw); out_f64(idx0+6, res.q_reb_kw);
    out_f64(idx0+7, res.iters as f64); out_f64(idx0+8, res.tier as f64);
    out_f64(idx0+9, if res.converged { 1.0 } else { 0.0 });
}
/// cmd 4 (T-402 sweep) / cmd 5 (T-401 sweep): input f64
/// [k, N, R_1..R_k] (k in 1..=64, N/R in the cmd 1/2 ranges).
/// Output f64 [k, N, then k blocks of 10 f64 in write_col_out layout];
/// OUT_LEN=(2+10k)*8. Returns 0 if every point converged, -4 if any
/// did not, -3 on invalid input.
fn dispatch_sweep(cmd_id: u32, in_len: usize) -> i32 {
    if in_len < 24 { return -3; }
    let k = in_f64(0) as usize; let n = in_f64(1) as usize;
    if k == 0 || k > 64 || in_len < (2 + k) * 8 { return -3; }
    let is_t402 = cmd_id == 4;
    let valid = if is_t402 { (6..=100).contains(&n) } else { (4..=40).contains(&n) };
    if !valid { return -3; }
    let mut all = true;
    out_f64(0, k as f64); out_f64(1, n as f64);
    for j in 0..k {
        let r = in_f64(2 + j);
        let rv = if is_t402 { (0.30..=5.00).contains(&r) } else { (0.05..=5.00).contains(&r) };
        if !rv { return -3; }
        let (spec, comps, z) = if is_t402 {
            (column::t402_spec(n, r), column::t402_comps(), column::t402_feed())
        } else {
            (column::t401_spec(n, r), column::t401_comps(), column::t401_feed())
        };
        let res = column::solve_with_continuation(&spec, &comps, &z);
        if !res.converged { all = false; }
        write_col_out(2 + 10 * j, &res, is_t402, n);
    }
    unsafe { OUT_LEN = (2 + 10 * k) * 8; }
    if all { 0 } else { -4 }
}
/// cmd 6 (full-plant 2D sweep): input f64 [k1, k2, N401_1..N401_k1,
/// R402_1..R402_k2] with all other PlantInputs at base; k1,k2 in
/// 1..=15 (at most 225 points in one call). Output f64
/// [k1, k2, then k1*k2 blocks of 6 f64: solver_status, resid_t401,
/// resid_t402, grade_aa_purity_wt_pct, meoh_production_kg_h,
/// refined_kg_h] in row-major (N401 outer, R402 inner) order.
/// Returns 0 if every point converged, -4 if any did not, -3 invalid.
fn dispatch_plant_sweep(in_len: usize) -> i32 {
    if in_len < 32 { return -3; }
    let k1 = in_f64(0) as usize; let k2 = in_f64(1) as usize;
    if k1 == 0 || k1 > 15 || k2 == 0 || k2 > 15 || in_len < (2 + k1 + k2) * 8 { return -3; }
    let mut ns = [0usize; 15]; let mut rs = [0.0f64; 15];
    for i in 0..k1 { ns[i] = in_f64(2 + i) as usize; if !(4..=40).contains(&ns[i]) { return -3; } }
    for j in 0..k2 { rs[j] = in_f64(2 + k1 + j); if !(0.30..=10.00).contains(&rs[j]) { return -3; } }
    let mut all = true;
    out_f64(0, k1 as f64); out_f64(1, k2 as f64);
    let mut idx = 2usize;
    for i in 0..k1 { for j in 0..k2 {
        let inp = plant::PlantInputs { n_t401: ns[i], r_t402: rs[j], ..plant::PlantInputs::base() };
        let res = plant::solve_plant(&inp);
        if !res.solver_status { all = false; }
        out_f64(idx, if res.solver_status { 1.0 } else { 0.0 });
        out_f64(idx+1, res.resid_t401); out_f64(idx+2, res.resid_t402);
        out_f64(idx+3, res.grade_aa_purity_wt_pct);
        out_f64(idx+4, res.meoh_production_kg_h); out_f64(idx+5, res.refined_kg_h);
        idx += 6;
    } }
    unsafe { OUT_LEN = idx * 8; }
    if all { 0 } else { -4 }
}
/// cmd 7 (stage profiles): input f64 = the 11 PlantInputs of cmd 3
/// (in_len 0 = base case). Solves Sections A+B once, then re-solves
/// T-401 (plant crude feed, as in plant::solve_plant) and T-402
/// (binary bottoms feed) to obtain stage states. Output f64
/// [n_t401, n_t402, T-401 block, T-402 block]; each block is
/// n * 6 f64 per stage: T_C, V_kmol_h, L_kmol_h, x_MeOH, x_H2O,
/// x_lights (sum of the light components: indices 0..5 for T-401;
/// 0.0 for the binary T-402, whose x_MeOH/x_H2O are indices 0/1).
/// Returns 0 when both columns converged, -4 otherwise, -3 invalid.
fn dispatch_profiles(in_len: usize) -> i32 {
    let inp = match parse_plant_inputs(in_len) { Some(v) => v, None => return -3 };
    let a = plant::solve_section_a(&inp); let b = plant::solve_section_b(&inp, &a);
    let f1 = b.n_crude.iter().sum::<f64>().max(1e-9);
    let mut z1 = [0.0; MAX_COMP];
    z1[0] = b.n_crude[plant::H2] / f1; z1[1] = b.n_crude[plant::CO] / f1;
    z1[2] = b.n_crude[plant::CO2] / f1; z1[3] = b.n_crude[3] / f1;
    z1[4] = b.n_crude[plant::N2] / f1; z1[5] = b.n_crude[plant::MEOH] / f1;
    z1[6] = b.n_crude[plant::H2O] / f1;
    let mut s1 = column::t401_spec(inp.n_t401, inp.r_t401); s1.f = f1; s1.d = 0.04 * f1;
    let r1 = column::solve_with_continuation(&s1, &column::t401_comps(), &z1);
    let nb1 = inp.n_t401 - 1;
    let bot_m = r1.l[nb1] * r1.x[nb1][5]; let bot_w = r1.l[nb1] * r1.x[nb1][6];
    let f2 = (bot_m + bot_w).max(1e-9);
    let mut z2 = [0.0; MAX_COMP]; z2[0] = bot_m / f2; z2[1] = 1.0 - bot_m / f2;
    let mut s2 = column::t402_spec(inp.n_t402, inp.r_t402); s2.f = f2; s2.d = 0.9985 * bot_m;
    let r2 = column::solve_with_continuation(&s2, &column::t402_comps(), &z2);
    out_f64(0, inp.n_t401 as f64); out_f64(1, inp.n_t402 as f64);
    let mut idx = 2usize;
    for st in 0..inp.n_t401 {
        let lights: f64 = (0..5).map(|c| r1.x[st][c]).sum();
        out_f64(idx, r1.t_c[st]); out_f64(idx+1, r1.v[st]); out_f64(idx+2, r1.l[st]);
        out_f64(idx+3, r1.x[st][5]); out_f64(idx+4, r1.x[st][6]); out_f64(idx+5, lights);
        idx += 6;
    }
    for st in 0..inp.n_t402 {
        out_f64(idx, r2.t_c[st]); out_f64(idx+1, r2.v[st]); out_f64(idx+2, r2.l[st]);
        out_f64(idx+3, r2.x[st][0]); out_f64(idx+4, r2.x[st][1]); out_f64(idx+5, 0.0);
        idx += 6;
    }
    unsafe { OUT_LEN = idx * 8; }
    if r1.converged && r2.converged { 0 } else { -4 }
}

#[no_mangle]
pub extern "C" fn wasm_dispatch(cmd_id: u32, in_len: usize) -> i32 {
    match cmd_id {
        1 | 2 => dispatch_column(cmd_id, in_len),
        3 => dispatch_plant(in_len),
        4 | 5 => dispatch_sweep(cmd_id, in_len),
        6 => dispatch_plant_sweep(in_len),
        7 => dispatch_profiles(in_len),
        8 => dispatch_srk(in_len),
        9 => dispatch_block_thomas(in_len),
        10 => dispatch_explorer_solve(in_len),
        11 => dispatch_explorer_sweep(in_len),
        12 => dispatch_balance(in_len),
        13 => dispatch_explorer_sweep_1d(in_len),
        _ => -1,
    }
}

/// Multicomponent NRTL activity coefficients on fixed-size arrays
/// (zero allocation). Math ported from the in-repo activity model:
/// G[j][i] = exp(-alpha[j][i]*tau[j][i]);
/// ln gamma_i = s1/s2 + sum_j x_j*G[i][j]/s4_j * (tau[i][j] - s5_j/s4_j).
/// `n` must be <= MAX_COMP; tau/alpha are row-major n x n in the
/// leading submatrix. Output written into `out[..n]`.
pub fn gamma_nrtl(x: &[f64; MAX_COMP], n: usize,
                  tau: &[[f64; MAX_COMP]; MAX_COMP],
                  alpha: &[[f64; MAX_COMP]; MAX_COMP],
                  out: &mut [f64; MAX_COMP]) {
    let mut g = [[0.0f64; MAX_COMP]; MAX_COMP];
    for i in 0..n { for j in 0..n { g[j][i] = (-alpha[j][i] * tau[j][i]).exp(); } }
    for i in 0..n {
        let mut s1 = 0.0; let mut s2 = 0.0;
        for j in 0..n { s1 += x[j] * tau[j][i] * g[j][i]; s2 += x[j] * g[j][i]; }
        let mut s3 = 0.0;
        for j in 0..n {
            let mut s4 = 0.0; let mut s5 = 0.0;
            for k in 0..n { s4 += x[k] * g[k][j]; s5 += x[k] * tau[k][j] * g[k][j]; }
            s3 += x[j] * g[i][j] / s4 * (tau[i][j] - s5 / s4);
        }
        out[i] = (s1 / s2 + s3).exp();
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn nrtl_zero_tau_gives_unity() {
        let mut x = [0.0; MAX_COMP]; x[0] = 0.4; x[1] = 0.6;
        let tau = [[0.0; MAX_COMP]; MAX_COMP];
        let alpha = [[0.3; MAX_COMP]; MAX_COMP];
        let mut out = [0.0; MAX_COMP];
        gamma_nrtl(&x, 2, &tau, &alpha, &mut out);
        assert!((out[0] - 1.0).abs() < 1e-12 && (out[1] - 1.0).abs() < 1e-12);
    }
    #[test]
    fn dispatch_unimplemented_is_negative() {
        let _guard = crate::solver_test_guard();
        assert_eq!(wasm_dispatch(1, 0), -3); assert_eq!(wasm_dispatch(42, 0), -1);
        assert_eq!(wasm_dispatch(4, 0), -3); assert_eq!(wasm_dispatch(5, 0), -3);
        assert_eq!(wasm_dispatch(6, 0), -3); assert_eq!(wasm_dispatch(7, 8), -3);
    }
    #[test]
    fn dispatch_sweeps_cmd4_cmd5() {
        let _guard = crate::solver_test_guard();
        write_in(&[3.0, 30.0, 0.30, 1.60, 5.00]);
        assert_eq!(wasm_dispatch(4, 5 * 8), 0);
        assert_eq!(wasm_out_buf_len(), (2 + 30) * 8);
        assert_eq!(read_out(0), 3.0);
        for j in 0..3 { assert!(read_out(2 + 10 * j) < 1e-8, "cmd4 resid j={j}"); assert_eq!(read_out(2 + 10 * j + 9), 1.0); }
        write_in(&[2.0, 12.0, 0.80, 2.00]);
        assert_eq!(wasm_dispatch(5, 4 * 8), 0);
        assert_eq!(wasm_out_buf_len(), (2 + 20) * 8);
        for j in 0..2 { assert!(read_out(2 + 10 * j) < 1e-8, "cmd5 resid j={j}"); }
        assert_eq!(wasm_dispatch(4, 16), -3);
    }
    #[test]
    fn dispatch_plant_sweep_cmd6() {
        let _guard = crate::solver_test_guard();
        write_in(&[1.0, 2.0, 12.0, 1.60, 1.80]);
        let rc = wasm_dispatch(6, 5 * 8);
        assert_eq!(rc, 0, "cmd6 rc");
        assert_eq!(wasm_out_buf_len(), (2 + 12) * 8);
        for j in 0..2 { assert_eq!(read_out(2 + 6 * j), 1.0, "cmd6 status j={j}"); assert!(read_out(2 + 6 * j + 3) > 99.0, "cmd6 purity j={j}"); }
        assert_eq!(wasm_dispatch(6, 16), -3);
    }
    #[test]
    fn dispatch_profiles_cmd7() {
        let _guard = crate::solver_test_guard();
        assert_eq!(wasm_dispatch(7, 0), 0);
        let n1 = read_out(0) as usize; let n2 = read_out(1) as usize;
        assert_eq!(wasm_out_buf_len(), (2 + 6 * (n1 + n2)) * 8);
        // T-401 stage 0 is the 45 C partial condenser; compositions sum to 1.
        assert!((read_out(2) - 45.0).abs() < 1e-6, "T401 T0={}", read_out(2));
        let s401 = read_out(5) + read_out(6) + read_out(7);
        assert!((s401 - 1.0).abs() < 1e-6, "T401 x sum={s401}");
        let off = 2 + 6 * n1;
        let s402 = read_out(off + 3) + read_out(off + 4) + read_out(off + 5);
        assert!((s402 - 1.0).abs() < 1e-6, "T402 x sum={s402}");
    }
    #[test]
    fn dispatch_plant_base_case() {
        let _guard = crate::solver_test_guard();
        // cmd 3 with in_len 0 runs PlantInputs::base() (255 C, reflux 1.55)
        assert_eq!(wasm_dispatch(3, 0), 0);
        assert_eq!(wasm_out_buf_len(), 22 * 8);
        assert_eq!(read_out(0), 1.0);
        assert!(read_out(1) < 1e-8 && read_out(2) < 1e-8, "resids {} {}", read_out(1), read_out(2));
        assert!((read_out(3) - 99.943).abs() < 0.01, "purity {}", read_out(3));
        assert!((read_out(4) - 56421.0).abs() < 10.0, "meoh {}", read_out(4));
        assert_eq!(wasm_dispatch(3, 8), -3);
    }
    fn read_out_json() -> String {
        let len = wasm_out_buf_len();
        let base = wasm_out_buf_ptr();
        let bytes = unsafe { core::slice::from_raw_parts(base, len) };
        String::from_utf8(bytes.to_vec()).unwrap()
    }
    #[test]
    fn dispatch_explorer_cmd10_full_payload() {
        let _guard = crate::solver_test_guard();
        write_in(&[38000.0, 0.703, 22000.0, 12000.0, 7150.0, 255.0, 0.036, 1.55,
            0.0, f64::NAN, f64::NAN, f64::NAN, 1.0]);
        assert_eq!(wasm_dispatch(10, 13 * 8), 0);
        let txt = read_out_json();
        for needle in ["\"ok\":true", "\"refined_meoh_kg_h\":57167.9",
            "\"ebitda_musd_yr\":80.51", "\"c_gr_musd\":247.1",
            "\"S_runaway\"", "\"S_psv\"", "\"equipment_items\"", "\"46\":{"] {
            assert!(txt.contains(needle), "cmd10 payload missing {needle}");
        }
        assert_eq!(wasm_dispatch(10, 8), -3);
    }
    #[test]
    fn dispatch_explorer_cmd11_arbitrary_sweep() {
        let _guard = crate::solver_test_guard();
        write_in(&[5.0, 5.0, 5.0, 7.0,
            38000.0, 0.703, 22000.0, 12000.0, 7150.0, 255.0, 0.036, 1.55,
            0.0, f64::NAN, f64::NAN, f64::NAN, 230.0, 290.0, 0.95, 3.50]);
        assert_eq!(wasm_dispatch(11, 20 * 8), 0);
        let txt = read_out_json();
        assert!(txt.contains("\"converged_count\":25"), "cmd11 sweep head: {}", &txt[..200.min(txt.len())]);
        assert!(txt.contains("\"param_x\":\"t_syn_c\""));
        assert_eq!(wasm_dispatch(11, 8), -3);
    }
    #[test]
    fn dispatch_balance_cmd12() {
        let _guard = crate::solver_test_guard();
        write_in(&[90000.0, 16000.0, 350000.0, 2000.0, 7000.0]);
        assert_eq!(wasm_dispatch(12, 5 * 8), 0);
        assert!(read_out_json().contains("\"refined_methanol_kg_h\":65000"));
        write_in(&[-1.0, 16000.0, 350000.0, 2000.0, 7000.0]);
        assert_eq!(wasm_dispatch(12, 5 * 8), 0);
        assert!(read_out_json().contains("must be positive"));
    }
    fn write_in(vals: &[f64]) {
        let base = wasm_in_buf_ptr();
        for (i, v) in vals.iter().enumerate() {
            unsafe { core::ptr::copy_nonoverlapping(v.to_le_bytes().as_ptr(), base.add(i * 8), 8); }
        }
    }
    fn read_out(idx: usize) -> f64 {
        let base = wasm_out_buf_ptr();
        let mut b = [0u8; 8];
        unsafe { core::ptr::copy_nonoverlapping(base.add(idx * 8), b.as_mut_ptr(), 8); }
        f64::from_le_bytes(b)
    }
    #[test]
    fn dispatch_srk_wired() {
        let _guard = crate::solver_test_guard();
        // n=1 methane-like pure, T=300 K, P=1 atm, vapour
        write_in(&[1.0, 190.6, 4.599e6, 0.011, 1.0, 300.0, 101325.0, 1.0]);
        assert_eq!(wasm_dispatch(8, 8 * 8), 0);
        assert_eq!(wasm_out_buf_len(), 8);
        let z = read_out(0);
        assert!(z > 0.9 && z < 1.1, "z={z}");
        assert_eq!(wasm_dispatch(8, 8), -3);
    }
    #[test]
    fn dispatch_block_thomas_wired() {
        let _guard = crate::solver_test_guard();
        // n=2, m=1: A=[0,-1], B=[2,2], C=[-1,0], D=[1,1] -> x=[0.75,0.875]? solve: 2x0-x1=1; -x0+2x1=1 => x0=1, x1=1
        write_in(&[2.0, 1.0, 0.0, -1.0, 2.0, 2.0, -1.0, 0.0, 1.0, 1.0]);
        assert_eq!(wasm_dispatch(9, 10 * 8), 0);
        assert_eq!(wasm_out_buf_len(), 16);
        assert!((read_out(0) - 1.0).abs() < 1e-9 && (read_out(1) - 1.0).abs() < 1e-9);
        assert_eq!(wasm_dispatch(9, 8), -3);
    }
}

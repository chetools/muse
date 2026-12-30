//! Sequential (flowsheet-order) solver for the same four-unit loop and
//! the same shared physics as the EO residuals: mixer, converter
//! equilibrium extents by a two-variable Newton solve with the kinetic
//! approach factor applied after equilibrium, flash splits, splitter.
//! The recycle component flows are tear variables, converged by a damped
//! Newton iteration (finite-difference Jacobian) far tighter than the EO
//! Layer 1 tolerance, so EO residuals at the sequential state are below
//! 1e-10 after scaling.

use crate::linalg::solve_dense;
use crate::registry::{
    f_idx, p_idx, s_idx, t_idx, z_idx, CONVERTED, CRUDE, FRESH, MIXED, N_VARS, PHI, PURGE,
    RECYCLE, VAPOUR, XI_1, XI_2,
};
use eo_physics::{
    eta_kinetic, Dual, NC, NU1,
    NU2,
};

/// Sequential-solver inputs: fresh component molar flows (kmol/h), fresh
/// temperature (K) and pressure (kPa), converter outlet temperature (K),
/// flash vapour temperature (K), and purge fraction phi (dimensionless).
use crate::replica_thermo::{replica_equilibrium_residuals as equilibrium_residuals, replica_flash_split as flash_split_fraction};

#[derive(Clone, Debug)]
pub struct SeqInputs {
    pub fresh_n: [f64; NC],
    pub fresh_t: f64,
    pub fresh_p: f64,
    pub converter_t: f64,
    pub flash_t: f64,
    pub phi: f64,
}

/// Verified Section A fresh syngas component flows (kmol/h) at the plant
/// base inputs, species order H2, CO, CO2, CH4, N2, O2, H2O, CH3OH.
pub const BASE_FRESH_N: [f64; NC] = [
    5767.642936176567,
    1855.975736379037,
    666.3602240089433,
    57.68378357044404,
    35.137330093671494,
    0.0,
    17.923336276596523,
    0.0,
];

/// Base-case sequential inputs.
pub fn base_inputs() -> SeqInputs {
    SeqInputs {
        fresh_n: BASE_FRESH_N,
        fresh_t: 318.15,
        fresh_p: 7150.0,
        converter_t: 528.15,
        flash_t: 313.15,
        phi: 0.036,
    }
}

/// Sequential solve result: full registry value vector plus diagnostics.
#[derive(Clone, Debug)]
pub struct SeqReport {
    pub values: Vec<f64>,
    pub tear_iterations: usize,
    pub tear_max_residual: f64,
}

fn at(a: &[f64; NC], i: usize) -> f64 {
    match a.get(i) {
        Some(v) => *v,
        None => 0.0,
    }
}

fn set_at(a: &mut [f64; NC], i: usize, value: f64) {
    if let Some(slot) = a.get_mut(i) {
        *slot = value;
    }
}

struct LoopState {
    mixed_n: [f64; NC],
    mixed_t: f64,
    converted_n: [f64; NC],
    vapour_n: [f64; NC],
    crude_n: [f64; NC],
    purge_n: [f64; NC],
    recycle_new: [f64; NC],
    xi: [f64; 2],
    splits: [f64; NC],
    vapour_p: f64,
}

/// Solve the two converter equilibrium residuals for the extents by
/// damped Newton with a Dual-seeded Jacobian. `xi` is a warm start,
/// sanitised so the hypothetical equilibrium composition stays positive
/// in H2, CO, CO2, H2O, and CH3OH (the logarithm arguments).
pub(crate) fn solve_extents(
    n_in: &[f64; NC],
    t_k: f64,
    p_kpa: f64,
    xi_guess: [f64; 2],
) -> Result<[f64; 2], String> {
    let mut xi = xi_guess;
    // Sanitise the guess into the feasible region.
    let xi1_max = 0.95 * at(n_in, 1);
    let xi1_min = -0.9 * at(n_in, 7).max(1.0);
    if let Some(slot) = xi.get_mut(0) {
        *slot = slot.clamp(xi1_min.min(xi1_max), xi1_max.max(xi1_min));
    }
    let xi2_min = -0.9 * at(n_in, 6);
    let xi2_max = 0.95 * at(n_in, 2);
    if let Some(slot) = xi.get_mut(1) {
        *slot = slot.clamp(xi2_min.min(xi2_max), xi2_max.max(xi2_min));
    }
    let feasible = |cand: [f64; 2]| -> bool {
        for i in [0usize, 1, 2, 6, 7] {
            let n_eq = at(n_in, i)
                + at(&NU1, i) * cand.first().copied().unwrap_or(0.0)
                + at(&NU2, i) * cand.get(1).copied().unwrap_or(0.0);
            if !matches!(n_eq.partial_cmp(&0.0), Some(std::cmp::Ordering::Greater)) {
                return false;
            }
        }
        true
    };
    if !feasible(xi) {
        xi = [0.5 * at(n_in, 1), 0.0];
        if !feasible(xi) {
            return Err("converter equilibrium: no feasible extent guess".to_string());
        }
    }
    let residual = |cand: [f64; 2]| -> [f64; 2] {
        let mut n = [0.0f64; NC];
        for i in 0..NC {
            set_at(&mut n, i, at(n_in, i));
        }
        equilibrium_residuals::<f64>(
            &n,
            cand.first().copied().unwrap_or(0.0),
            cand.get(1).copied().unwrap_or(0.0),
            t_k,
            p_kpa,
        )
    };
    for _ in 0..60 {
        let r = residual(xi);
        let r_max = r
            .iter()
            .fold(0.0f64, |acc, v| acc.max(v.abs()));
        if !r_max.is_finite() {
            return Err("converter equilibrium: non-finite residual".to_string());
        }
        if r_max < 1e-14 {
            return Ok(xi);
        }
        // Dual-seeded Jacobian, one seed per extent.
        let mut jac = [[0.0f64; 2]; 2];
        for j in 0..2 {
            let mut n_dual = [Dual::constant(0.0); NC];
            for i in 0..NC {
                if let Some(slot) = n_dual.get_mut(i) {
                    *slot = Dual::constant(at(n_in, i));
                }
            }
            let seed = |k: usize| -> Dual {
                let v = xi.get(k).copied().unwrap_or(0.0);
                if k == j {
                    Dual::variable(v)
                } else {
                    Dual::constant(v)
                }
            };
            let rd = equilibrium_residuals::<Dual>(
                &n_dual,
                seed(0),
                seed(1),
                Dual::constant(t_k),
                Dual::constant(p_kpa),
            );
            for i in 0..2 {
                if let Some(row) = jac.get_mut(i) {
                    if let Some(slot) = row.get_mut(j) {
                        *slot = rd.get(i).map(|d| d.der).unwrap_or(0.0);
                    }
                }
            }
        }
        let a: Vec<Vec<f64>> = jac.iter().map(|row| row.to_vec()).collect();
        let b: Vec<f64> = r.iter().map(|v| -v).collect();
        let step = match solve_dense(&a, &b) {
            Some(s) => s,
            None => return Err("converter equilibrium: singular Jacobian".to_string()),
        };
        let mut lambda = 1.0f64;
        let mut accepted = false;
        for _ in 0..50 {
            let cand = [
                xi.first().copied().unwrap_or(0.0)
                    + lambda * step.first().copied().unwrap_or(0.0),
                xi.get(1).copied().unwrap_or(0.0)
                    + lambda * step.get(1).copied().unwrap_or(0.0),
            ];
            if feasible(cand) {
                let rc = residual(cand);
                let rc_max = rc.iter().fold(0.0f64, |acc, v| acc.max(v.abs()));
                if rc_max.is_finite() && rc_max < r_max {
                    xi = cand;
                    accepted = true;
                    break;
                }
            }
            lambda *= 0.5;
        }
        if !accepted {
            // A tiny residual with no improving step is converged for
            // every downstream purpose; anything else is a failure.
            if r_max < 1e-12 {
                return Ok(xi);
            }
            return Err(format!(
                "converter equilibrium: line search stagnated at residual {r_max:.3e}"
            ));
        }
    }
    Err("converter equilibrium: iteration cap reached".to_string())
}

/// Evaluate the loop once at tear values `recycle_n` (kmol/h).
fn eval_loop(
    inputs: &SeqInputs,
    recycle_n: &[f64; NC],
    xi_warm: &mut [f64; 2],
) -> Result<LoopState, String> {
    let mut mixed_n = [0.0f64; NC];
    for i in 0..NC {
        set_at(&mut mixed_n, i, at(&inputs.fresh_n, i) + at(recycle_n, i));
    }
    // Mixer temperature from the sensible-enthalpy balance on replica
    // ideal-gas enthalpies; recycle enters at the flash temperature.
    let mut h_in = 0.0f64;
    for i in 0..NC {
        h_in += at(&inputs.fresh_n, i)
            * crate::replica_thermo::replica_molar_enthalpy::<f64>(i, inputs.fresh_t)
            + at(recycle_n, i)
                * crate::replica_thermo::replica_molar_enthalpy::<f64>(i, inputs.flash_t);
    }
    let h_mixed = |t: f64| -> f64 {
        let mut h = 0.0f64;
        for i in 0..NC {
            h += at(&mixed_n, i)
                * crate::replica_thermo::replica_molar_enthalpy::<f64>(i, t);
        }
        h
    };
    let (mut lo, mut hi) = (250.0f64, 900.0f64);
    for _ in 0..80 {
        let mid = 0.5 * (lo + hi);
        if h_mixed(mid) < h_in {
            lo = mid;
        } else {
            hi = mid;
        }
    }
    let mixed_t = 0.5 * (lo + hi);
    // Converter.
    let xi = solve_extents(&mixed_n, inputs.converter_t, inputs.fresh_p, *xi_warm)?;
    *xi_warm = xi;
    let eta = eta_kinetic::<f64>(inputs.converter_t);
    let mut converted_n = [0.0f64; NC];
    for i in 0..NC {
        let reaction = eta
            * (at(&NU1, i) * xi.first().copied().unwrap_or(0.0)
                + at(&NU2, i) * xi.get(1).copied().unwrap_or(0.0));
        set_at(&mut converted_n, i, at(&mixed_n, i) + reaction);
    }
    // Flash.
    let vapour_p = inputs.fresh_p - 150.0;
    let mut splits = [0.0f64; NC];
    let mut vapour_n = [0.0f64; NC];
    let mut crude_n = [0.0f64; NC];
    for i in 0..NC {
        let s = flash_split_fraction::<f64>(i, inputs.flash_t, vapour_p);
        set_at(&mut splits, i, s);
        set_at(&mut vapour_n, i, s * at(&converted_n, i));
        set_at(&mut crude_n, i, (1.0 - s) * at(&converted_n, i));
    }
    // Splitter.
    let mut purge_n = [0.0f64; NC];
    let mut recycle_new = [0.0f64; NC];
    for i in 0..NC {
        set_at(&mut purge_n, i, inputs.phi * at(&vapour_n, i));
        set_at(&mut recycle_new, i, (1.0 - inputs.phi) * at(&vapour_n, i));
    }
    Ok(LoopState {
        mixed_n,
        mixed_t,
        converted_n,
        vapour_n,
        crude_n,
        purge_n,
        recycle_new,
        xi,
        splits,
        vapour_p,
    })
}

fn tear_residual(state: &LoopState, recycle_n: &[f64; NC]) -> [f64; NC] {
    let mut r = [0.0f64; NC];
    for i in 0..NC {
        set_at(&mut r, i, at(&state.recycle_new, i) - at(recycle_n, i));
    }
    r
}

fn max_abs(a: &[f64; NC]) -> f64 {
    a.iter().fold(0.0f64, |acc, v| acc.max(v.abs()))
}

/// Solve the sequential loop. Returns the full 88-variable registry value
/// vector. Structured error on non-convergence; iteration caps
/// everywhere; no panics.
pub fn solve_sequential(inputs: &SeqInputs) -> Result<SeqReport, String> {
    for i in 0..NC {
        if !at(&inputs.fresh_n, i).is_finite() {
            return Err("sequential: non-finite fresh component flow".to_string());
        }
    }
    if !(inputs.fresh_t > 0.0
        && inputs.fresh_p > 200.0
        && inputs.converter_t > 0.0
        && inputs.flash_t > 0.0
        && inputs.phi > 0.0
        && inputs.phi < 1.0)
    {
        return Err("sequential: inputs outside the physical range".to_string());
    }
    let fresh_total: f64 = inputs.fresh_n.iter().sum();
    let scale = if fresh_total > 0.0 {
        fresh_total / 8400.72334650526
    } else {
        1.0
    };
    // Tear initial guess, scaled from the base recycle magnitude.
    let base_guess: [f64; NC] = [45000.0, 650.0, 10000.0, 1200.0, 800.0, 0.0, 0.01, 25.0];
    let mut recycle_n = [0.0f64; NC];
    for i in 0..NC {
        set_at(&mut recycle_n, i, at(&base_guess, i) * scale);
    }
    let mut xi_warm = [0.5 * (at(&inputs.fresh_n, 1) + at(&recycle_n, 1)), 0.0];
    let mut state = eval_loop(inputs, &recycle_n, &mut xi_warm)?;
    let mut residual = tear_residual(&state, &recycle_n);
    let mut iterations = 0usize;
    for _ in 0..50 {
        if max_abs(&residual) < 1e-10 {
            break;
        }
        iterations += 1;
        // Finite-difference Jacobian of the tear residual.
        let mut jac: Vec<Vec<f64>> = vec![vec![0.0; NC]; NC];
        for j in 0..NC {
            let h = (1e-7 * at(&recycle_n, j).abs()).max(1e-6);
            let mut perturbed = recycle_n;
            set_at(&mut perturbed, j, at(&recycle_n, j) + h);
            let p_state = eval_loop(inputs, &perturbed, &mut xi_warm)?;
            let p_residual = tear_residual(&p_state, &perturbed);
            for i in 0..NC {
                if let Some(row) = jac.get_mut(i) {
                    if let Some(slot) = row.get_mut(j) {
                        *slot = (at(&p_residual, i) - at(&residual, i)) / h;
                    }
                }
            }
        }
        let neg: Vec<f64> = residual.iter().map(|v| -v).collect();
        let step = match solve_dense(&jac, &neg) {
            Some(s) => s,
            None => return Err("sequential tear: singular Jacobian".to_string()),
        };
        let merit = |r: &[f64; NC]| -> f64 {
            r.iter()
                .map(|v| (v / 1000.0) * (v / 1000.0))
                .sum::<f64>()
                .sqrt()
        };
        let current_merit = merit(&residual);
        let mut lambda = 1.0f64;
        let mut accepted = false;
        for _ in 0..50 {
            let mut cand = [0.0f64; NC];
            let mut non_negative = true;
            for i in 0..NC {
                let v = at(&recycle_n, i)
                    + lambda * step.get(i).copied().unwrap_or(0.0);
                if v < -1e-9 {
                    non_negative = false;
                }
                set_at(&mut cand, i, v.max(0.0));
            }
            if non_negative {
                if let Ok(cand_state) = eval_loop(inputs, &cand, &mut xi_warm) {
                    let cand_residual = tear_residual(&cand_state, &cand);
                    if merit(&cand_residual) < current_merit {
                        recycle_n = cand;
                        state = cand_state;
                        residual = cand_residual;
                        accepted = true;
                        break;
                    }
                }
            }
            lambda *= 0.5;
        }
        if !accepted {
            if max_abs(&residual) < 1e-8 {
                break;
            }
            return Err(format!(
                "sequential tear: line search stagnated at residual {:.3e} kmol/h",
                max_abs(&residual)
            ));
        }
    }
    if max_abs(&residual) >= 1e-8 {
        return Err(format!(
            "sequential tear: iteration cap reached at residual {:.3e} kmol/h",
            max_abs(&residual)
        ));
    }
    // Assemble the registry value vector.
    let mut values = vec![0.0f64; N_VARS];
    let stream_n: [(&[f64; NC], f64, f64); 7] = [
        (&inputs.fresh_n, inputs.fresh_t, inputs.fresh_p),
        (&recycle_n, inputs.flash_t, state.vapour_p),
        (&state.mixed_n, state.mixed_t, inputs.fresh_p),
        (&state.converted_n, inputs.converter_t, inputs.fresh_p),
        (&state.vapour_n, inputs.flash_t, state.vapour_p),
        (&state.crude_n, inputs.flash_t, state.vapour_p),
        (&state.purge_n, inputs.flash_t, state.vapour_p),
    ];
    let order = [FRESH, RECYCLE, MIXED, CONVERTED, VAPOUR, CRUDE, PURGE];
    for (slot, s) in order.iter().enumerate() {
        let (n, t_k, p_kpa) = match stream_n.get(slot) {
            Some(entry) => *entry,
            None => continue,
        };
        let total: f64 = n.iter().sum();
        if !matches!(total.partial_cmp(&0.0), Some(std::cmp::Ordering::Greater)) {
            return Err("sequential: non-positive stream total flow".to_string());
        }
        if let Some(v) = values.get_mut(f_idx(*s)) {
            *v = total;
        }
        for i in 0..NC {
            if let Some(v) = values.get_mut(z_idx(*s, i)) {
                *v = at(n, i) / total;
            }
        }
        if let Some(v) = values.get_mut(t_idx(*s)) {
            *v = t_k;
        }
        if let Some(v) = values.get_mut(p_idx(*s)) {
            *v = p_kpa;
        }
    }
    if let Some(v) = values.get_mut(XI_1) {
        *v = state.xi.first().copied().unwrap_or(0.0);
    }
    if let Some(v) = values.get_mut(XI_2) {
        *v = state.xi.get(1).copied().unwrap_or(0.0);
    }
    for i in 0..NC {
        if let Some(v) = values.get_mut(s_idx(i)) {
            *v = at(&state.splits, i);
        }
    }
    if let Some(v) = values.get_mut(PHI) {
        *v = inputs.phi;
    }
    Ok(SeqReport {
        values,
        tear_iterations: iterations,
        tear_max_residual: max_abs(&residual),
    })
}

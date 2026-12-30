#![deny(clippy::unwrap_used, clippy::expect_used, clippy::indexing_slicing)]

use replica_thermo_dropin::column_stage_p::StagePressureProfile;
use replica_thermo_dropin::dippr_late::{PurePropertyProvider, P_REF_PA};
use replica_thermo_dropin::gibbs_thermo_bridge::{
    GibbsThermo, GibbsThermoBridge, R_J_PER_MOL_K,
};
use replica_thermo_dropin::nrtl_gamma_phi::VleReferenceInputs;
use replica_thermo_dropin::open_literature_methanol::{
    build_gibbs_species, build_nrtl_gamma_phi_model, build_pure_components, IDX_CH3OH, IDX_H2O,
    IDX_N2, IDX_O2, N_SPECIES, SPECIES_META,
};
use replica_thermo_dropin::srk_vapor::{PureSrkDepartureHook, SrkVaporModel};

/// Solves isothermal Rachford-Rice vapor fraction beta in [0, 1] via bounded bisection.
fn solve_rachford_rice(z: &[f64], k: &[f64]) -> f64 {
    let f = |beta: f64| -> f64 {
        z.iter()
            .zip(k.iter())
            .map(|(&zi, &ki)| zi * (ki - 1.0) / (1.0 + beta * (ki - 1.0)))
            .sum()
    };
    let f0 = f(0.0);
    let f1 = f(1.0);
    if f0 <= 0.0 {
        return 0.0;
    }
    if f1 >= 0.0 {
        return 1.0;
    }
    let mut lo = 0.0_f64;
    let mut hi = 1.0_f64;
    for _ in 0..80 {
        let mid = 0.5 * (lo + hi);
        if f(mid) > 0.0 {
            lo = mid;
        } else {
            hi = mid;
        }
    }
    0.5 * (lo + hi)
}

#[test]
fn wave2_srk_thermodynamic_consistency_and_enthalpy_departure() {
    let srk = match SrkVaporModel::open_literature_methanol() {
        Ok(m) => m,
        Err(e) => panic!("SrkVaporModel::open_literature_methanol failed: {e}"),
    };

    // High-pressure methanol synthesis loop syngas at 523.15 K, 70 bar
    let y = [0.64, 0.07, 0.04, 0.0, 0.11, 0.08, 0.01, 0.05];
    let t_k = 523.15;
    let p_pa = 7_000_000.0;

    let st = match srk.evaluate_vapor(t_k, p_pa, &y) {
        Ok(s) => s,
        Err(e) => panic!("SRK evaluate_vapor failed: {e}"),
    };

    assert!(
        st.z_vapor > 0.85 && st.z_vapor < 1.15,
        "unexpected Z_vapor = {}",
        st.z_vapor
    );

    // Exact thermodynamic identity:
    // H_dep = -R * T^2 * d/dT [ sum_i y_i * ln(phi_hat_i) ] at constant (P, y)
    let dt = 1.0e-3;
    let st_plus = match srk.evaluate_vapor(t_k + dt, p_pa, &y) {
        Ok(s) => s,
        Err(e) => panic!("SRK T+dt failed: {e}"),
    };
    let st_minus = match srk.evaluate_vapor(t_k - dt, p_pa, &y) {
        Ok(s) => s,
        Err(e) => panic!("SRK T-dt failed: {e}"),
    };
    let g_dep_over_rt = |ln_phi: &[f64]| -> f64 {
        y.iter().zip(ln_phi.iter()).map(|(&yi, &lp)| yi * lp).sum()
    };
    let d_g_dt = (g_dep_over_rt(&st_plus.ln_phi) - g_dep_over_rt(&st_minus.ln_phi)) / (2.0 * dt);
    let h_dep_num = -R_J_PER_MOL_K * t_k * t_k * d_g_dt;

    let rel_err = ((st.h_dep_j_per_mol - h_dep_num) / h_dep_num.abs().max(1.0)).abs();
    assert!(
        rel_err < 1.0e-5,
        "SRK H_dep mismatch: analytic={} vs numeric={} (rel_err={rel_err})",
        st.h_dep_j_per_mol,
        h_dep_num
    );

    // Ideal-gas limit at P -> 100 Pa
    let st_low_p = match srk.evaluate_vapor(t_k, 100.0, &y) {
        Ok(s) => s,
        Err(e) => panic!("SRK low-P failed: {e}"),
    };
    assert!((st_low_p.z_vapor - 1.0).abs() < 1.0e-5);
    assert!(st_low_p.h_dep_j_per_mol.abs() < 1.0);
}

#[test]
fn wave2_coupled_nrtl_henry_srk_flash_nominal_perturbed_and_held_out() {
    let nrtl = match build_nrtl_gamma_phi_model() {
        Ok(m) => m,
        Err(e) => panic!("build_nrtl_gamma_phi_model failed: {e}"),
    };
    let srk = match SrkVaporModel::open_literature_methanol() {
        Ok(m) => m,
        Err(e) => panic!("SrkVaporModel failed: {e}"),
    };
    let comps = build_pure_components();

    // Nominal V-401 HP flash (313.15 K, 50 bar), perturbed (328.15 K, 65 bar),
    // and held-out V-402 LP flash (313.15 K, 5 bar)
    let cases: [(&str, f64, f64, [f64; N_SPECIES]); 3] = [
        (
            "V-401 nominal (313.15 K, 50 bar)",
            313.15,
            5_000_000.0,
            [0.52, 0.05, 0.03, 0.0, 0.08, 0.06, 0.06, 0.20],
        ),
        (
            "V-401 perturbed (328.15 K, 65 bar)",
            328.15,
            6_500_000.0,
            [0.50, 0.06, 0.03, 0.0, 0.09, 0.07, 0.05, 0.20],
        ),
        (
            "V-402 held-out LP (313.15 K, 5 bar)",
            313.15,
            500_000.0,
            [0.02, 0.01, 0.005, 0.0, 0.01, 0.055, 0.20, 0.70],
        ),
    ];

    for (label, t_k, p_pa, z) in cases {
        let mut p_sat = [1.0e5_f64; N_SPECIES];
        if let (Some(slot), Some(h2o)) = (p_sat.get_mut(IDX_H2O), comps.get(IDX_H2O)) {
            *slot = match h2o.vapor_pressure_pa(t_k) {
                Ok(v) => v,
                Err(e) => panic!("{label}: H2O Psat failed: {e}"),
            };
        }
        if let (Some(slot), Some(meoh)) = (p_sat.get_mut(IDX_CH3OH), comps.get(IDX_CH3OH)) {
            *slot = match meoh.vapor_pressure_pa(t_k) {
                Ok(v) => v,
                Err(e) => panic!("{label}: CH3OH Psat failed: {e}"),
            };
        }

        let mut x = [0.001, 0.001, 0.001, 0.0, 0.001, 0.01, 0.25, 0.736];
        let mut y = [0.65, 0.07, 0.04, 0.0, 0.10, 0.09, 0.01, 0.04];
        let mut beta = 0.5_f64;
        let mut max_k_diff = f64::INFINITY;
        let mut last_k = vec![1.0; N_SPECIES];

        for _ in 0..80 {
            let refs = VleReferenceInputs {
                p_sat_pa: &p_sat,
                phi_sat: None,
                enable_poynting: false,
            };
            let eval = match nrtl.evaluate_k_values(t_k, p_pa, &x, &y, refs, &srk) {
                Ok(res) => res,
                Err(e) => panic!("{label}: evaluate_k_values failed: {e}"),
            };
            beta = solve_rachford_rice(&z, &eval.k_values);
            let mut x_next = [0.0_f64; N_SPECIES];
            let mut y_next = [0.0_f64; N_SPECIES];
            for i in 0..N_SPECIES {
                let zi = z.get(i).copied().unwrap_or(0.0);
                let ki = eval.k_values.get(i).copied().unwrap_or(1.0);
                let denom = 1.0 + beta * (ki - 1.0);
                let xi = zi / denom;
                let yi = ki * xi;
                if let Some(slot) = x_next.get_mut(i) {
                    *slot = xi;
                }
                if let Some(slot) = y_next.get_mut(i) {
                    *slot = yi;
                }
            }
            max_k_diff = eval
                .k_values
                .iter()
                .zip(last_k.iter())
                .map(|(&kn, &ko)| ((kn - ko) / ko.abs().max(1e-12)).abs())
                .fold(0.0_f64, f64::max);
            last_k = eval.k_values;
            x = x_next;
            y = y_next;
            if max_k_diff < 1.0e-9 {
                break;
            }
        }

        assert!(
            max_k_diff < 1.0e-7,
            "{label}: flash did not converge (max_k_diff={max_k_diff})"
        );
        assert!(
            beta > 0.01 && beta < 0.99,
            "{label}: expected two-phase flash, got beta={beta}"
        );

        for i in 0..N_SPECIES {
            let zi = z.get(i).copied().unwrap_or(0.0);
            let xi = x.get(i).copied().unwrap_or(0.0);
            let yi = y.get(i).copied().unwrap_or(0.0);
            let closure = (zi - ((1.0 - beta) * xi + beta * yi)).abs();
            assert!(closure < 1.0e-12, "{label}: species {i} closure={closure}");
        }
        let x_cond = x.get(IDX_CH3OH).copied().unwrap_or(0.0)
            + x.get(IDX_H2O).copied().unwrap_or(0.0);
        assert!(
            x_cond > 0.90,
            "{label}: expected condensables > 90% in liquid, got {x_cond}"
        );
    }
}

#[test]
fn wave2_t402_methanol_water_vle_and_stage_pressure_profile() {
    let nrtl = match build_nrtl_gamma_phi_model() {
        Ok(m) => m,
        Err(e) => panic!("build_nrtl_gamma_phi_model failed: {e}"),
    };
    let srk = match SrkVaporModel::open_literature_methanol() {
        Ok(m) => m,
        Err(e) => panic!("SrkVaporModel failed: {e}"),
    };
    let comps = build_pure_components();

    // T-402 60-stage column pressure profile (1.10 bar condenser -> 1.45 bar reboiler)
    let profile = match StagePressureProfile::linear_top_to_bottom(60, 110_000.0, 145_000.0) {
        Ok(p) => p,
        Err(e) => panic!("StagePressureProfile::linear_top_to_bottom failed: {e}"),
    };
    assert_eq!(profile.n_stages(), 60);
    let p_top = match profile.stage_pressure_pa(0) {
        Ok(v) => v,
        Err(e) => panic!("stage 0 pressure failed: {e}"),
    };
    let p_bot = match profile.stage_pressure_pa(59) {
        Ok(v) => v,
        Err(e) => panic!("stage 59 pressure failed: {e}"),
    };
    assert!((p_top - 110_000.0).abs() < 1e-6);
    assert!((p_bot - 145_000.0).abs() < 1e-3);

    // Bubble-point T-x-y sweep at 1 atm (101,325 Pa) across x_MeOH in [0.1, 0.5, 0.9]
    let targets: [(f64, f64, f64); 3] = [
        (0.10, 360.5, 0.42),
        (0.50, 346.3, 0.78),
        (0.90, 339.2, 0.96),
    ];

    for (x_meoh, t_ref_k, y_ref) in targets {
        let mut x = [0.0_f64; N_SPECIES];
        if let Some(s) = x.get_mut(IDX_CH3OH) {
            *s = x_meoh;
        }
        if let Some(s) = x.get_mut(IDX_H2O) {
            *s = 1.0 - x_meoh;
        }

        let mut lo = 335.0_f64;
        let mut hi = 376.0_f64;
        let mut y_meoh = x_meoh;
        for _ in 0..45 {
            let t_mid = 0.5 * (lo + hi);
            let mut p_sat = [1.0e5_f64; N_SPECIES];
            if let (Some(slot), Some(h2o)) = (p_sat.get_mut(IDX_H2O), comps.get(IDX_H2O)) {
                *slot = match h2o.vapor_pressure_pa(t_mid) {
                    Ok(v) => v,
                    Err(e) => panic!("H2O Psat failed: {e}"),
                };
            }
            if let (Some(slot), Some(meoh)) = (p_sat.get_mut(IDX_CH3OH), comps.get(IDX_CH3OH)) {
                *slot = match meoh.vapor_pressure_pa(t_mid) {
                    Ok(v) => v,
                    Err(e) => panic!("CH3OH Psat failed: {e}"),
                };
            }
            let mut y_guess = [0.0_f64; N_SPECIES];
            if let Some(s) = y_guess.get_mut(IDX_CH3OH) {
                *s = y_meoh;
            }
            if let Some(s) = y_guess.get_mut(IDX_H2O) {
                *s = 1.0 - y_meoh;
            }
            let refs = VleReferenceInputs {
                p_sat_pa: &p_sat,
                phi_sat: None,
                enable_poynting: false,
            };
            let eval = match nrtl.evaluate_k_values(t_mid, P_REF_PA, &x, &y_guess, refs, &srk) {
                Ok(res) => res,
                Err(e) => panic!("bubble-T evaluate_k_values failed: {e}"),
            };
            let k_meoh = eval.k_values.get(IDX_CH3OH).copied().unwrap_or(1.0);
            let k_h2o = eval.k_values.get(IDX_H2O).copied().unwrap_or(1.0);
            let sum_kx = k_meoh * x_meoh + k_h2o * (1.0 - x_meoh);
            y_meoh = (k_meoh * x_meoh / sum_kx).clamp(0.0, 1.0);
            if sum_kx > 1.0 {
                hi = t_mid;
            } else {
                lo = t_mid;
            }
        }
        let t_bub = 0.5 * (lo + hi);
        assert!(
            (t_bub - t_ref_k).abs() < 2.0,
            "x_MeOH={x_meoh}: T_bub={t_bub:.2} K vs ref {t_ref_k:.2} K"
        );
        assert!(
            (y_meoh - y_ref).abs() < 0.04,
            "x_MeOH={x_meoh}: y_MeOH={y_meoh:.4} vs ref {y_ref:.4}"
        );
        assert!(y_meoh > x_meoh, "no azeotrope expected at x_MeOH={x_meoh}");
    }
}

#[test]
fn wave2_gibbs_srk_reformer_and_late_vapor_departure_hook() {
    let species = match build_gibbs_species() {
        Ok(s) => s,
        Err(e) => panic!("build_gibbs_species failed: {e}"),
    };
    let srk = match SrkVaporModel::open_literature_methanol() {
        Ok(m) => m,
        Err(e) => panic!("SrkVaporModel failed: {e}"),
    };
    let bridge = match GibbsThermoBridge::new(species, srk) {
        Ok(b) => b,
        Err(e) => panic!("GibbsThermoBridge::new failed: {e}"),
    };

    // Reformer R-402 conditions: 1123.15 K, 25 bar, 1 mol/s feed -> SMR conversion
    let n_in = [0.05, 0.25, 0.01, 0.0, 0.02, 0.02, 0.65, 0.0];
    let n_out = [0.65, 0.05, 0.01, 1.0e-12, 0.17, 0.07, 0.40, 1.0e-12];
    let q_w = match bridge.reactor_heat_duty_w(
        800.0,
        2_500_000.0,
        &n_in,
        1_123.15,
        2_500_000.0,
        &n_out,
    ) {
        Ok(q) => q,
        Err(e) => panic!("reactor_heat_duty_w failed: {e}"),
    };
    assert!(q_w > 40_000.0, "expected endothermic reformer duty > 40 kW, got {q_w}");

    let y_out: Vec<f64> = {
        let tot: f64 = n_out.iter().sum();
        n_out.iter().map(|&v| v / tot).collect()
    };
    let mu = match bridge.mu_over_rt(1_123.15, 2_500_000.0, &y_out) {
        Ok(v) => v,
        Err(e) => panic!("mu_over_rt failed: {e}"),
    };
    assert_eq!(mu.len(), N_SPECIES);
    assert!(mu.get(IDX_O2).is_some());
    assert!(mu.get(IDX_N2).is_some());

    // Verify PureSrkDepartureHook wired into dippr_late::PurePropertyProvider for CH3OH
    let comps = build_pure_components();
    let meoh = match comps.get(IDX_CH3OH) {
        Some(c) => c,
        None => panic!("missing CH3OH"),
    };
    let meoh_meta = match SPECIES_META.get(IDX_CH3OH) {
        Some(m) => m,
        None => panic!("missing CH3OH meta"),
    };
    let hook = match PureSrkDepartureHook::new(meoh_meta.tc_k, meoh_meta.pc_pa, meoh_meta.omega) {
        Ok(h) => h,
        Err(e) => panic!("PureSrkDepartureHook failed: {e}"),
    };
    let h_ig = match meoh.vapor_enthalpy_late_j_mol(500.0, 5_000_000.0, None) {
        Ok(v) => v,
        Err(e) => panic!("H_V ideal failed: {e}"),
    };
    let h_real = match meoh.vapor_enthalpy_late_j_mol(500.0, 5_000_000.0, Some(&hook)) {
        Ok(v) => v,
        Err(e) => panic!("H_V SRK failed: {e}"),
    };
    assert!(
        h_real < h_ig - 2_000.0,
        "expected negative SRK H_dep for CH3OH near critical point: H_real={h_real}, H_ig={h_ig}"
    );
}

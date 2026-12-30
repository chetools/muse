#![deny(clippy::unwrap_used, clippy::expect_used, clippy::indexing_slicing)]

//! Zero-panic integration tests for `replica_thermo_dropin::dippr_late` and
//! `replica_thermo_dropin::nrtl_gamma_phi`.
//!
//! Covers nominal evaluations, small-x Taylor continuity, central finite-difference
//! integral derivatives, LATE enthalpy path consistency, NRTL Gibbs-Duhem identity,
//! pure-component limits, unit conversions, Henry's Law conversions and unsymmetric
//! infinite-dilution limits, off-grid ternary checks, and fail-closed error paths.

use replica_thermo_dropin::dippr_late::{
    eval_dippr_101, eval_dippr_102, eval_dippr_105, eval_dippr_106, eval_dippr_107,
    eval_dippr_107_integral, eval_poly_ig_cp, eval_poly_ig_cp_integral,
    eval_poly_ig_cp_over_t_integral, get_component, Dippr101Coeffs, Dippr102Coeffs,
    Dippr105Coeffs, Dippr106Coeffs, Dippr107Coeffs, EnergyPerMolUnit, HeatCapacityUnit,
    IdealGasCpModel, LoadedParams, MolarDensityUnit, PolyCpCoeffs, PressureUnit,
    PureComponentData, PurePropertyProvider, SolverError as DipprError, TemperatureUnit,
    ViscosityUnit, EQ_ID_DIPPR_101, EQ_ID_DIPPR_102, EQ_ID_DIPPR_105, EQ_ID_DIPPR_106,
    EQ_ID_DIPPR_107, T_REF_K,
};
use replica_thermo_dropin::nrtl_gamma_phi::{
    BipProvenance, ComponentProps, HenryPairParams, HenryPressureUnit, HenrySolventWeighting,
    HenryTemperatureUnit, IdealGasVapor, NrtlGammaPhiModel, NrtlPairParams,
    SolverError as NrtlError, TauEnergyUnit, VleReferenceInputs,
};

fn rel_err(got: f64, expected: f64) -> f64 {
    let denom = expected.abs().max(1.0);
    (got - expected).abs() / denom
}

fn synthetic_dippr_107() -> LoadedParams<Dippr107Coeffs, HeatCapacityUnit> {
    LoadedParams {
        eq_id: EQ_ID_DIPPR_107,
        t_min_k: 100.0,
        t_max_k: 2000.0,
        coeffs: Dippr107Coeffs {
            a: 33.0,
            b: 88.0,
            c: 1500.0,
            d: 52.0,
            e: 720.0,
        },
        temp_unit: TemperatureUnit::Kelvin,
        output_unit: HeatCapacityUnit::JPerMolK,
    }
}

fn build_binary_nrtl_model() -> Result<NrtlGammaPhiModel, NrtlError> {
    let mut model = NrtlGammaPhiModel::new(
        vec![
            ComponentProps {
                tc_k: 513.9,
                liquid_molar_volume_m3_per_mol: Some(5.8e-5),
                henry_ref_pressure_pa: None,
            },
            ComponentProps {
                tc_k: 647.1,
                liquid_molar_volume_m3_per_mol: Some(1.8e-5),
                henry_ref_pressure_pa: None,
            },
        ],
        HenrySolventWeighting::MoleFraction,
    )?;
    model.set_nrtl_pair(
        0,
        1,
        NrtlPairParams {
            a: 1.2,
            b: -320.0,
            c: -0.15,
            d: 0.0004,
            alpha_0: 0.28,
            alpha_1: 0.0002,
            b_unit: TauEnergyUnit::Kelvin,
            provenance: BipProvenance::MeasuredNonZero,
        },
    )?;
    model.set_nrtl_pair(
        1,
        0,
        NrtlPairParams {
            a: -0.8,
            b: 510.0,
            c: 0.12,
            d: -0.0003,
            alpha_0: 0.28,
            alpha_1: 0.0002,
            b_unit: TauEnergyUnit::Kelvin,
            provenance: BipProvenance::MeasuredNonZero,
        },
    )?;
    Ok(model)
}

#[test]
fn dippr_101_102_105_106_nominal_formulas() -> Result<(), DipprError> {
    let p101 = LoadedParams {
        eq_id: EQ_ID_DIPPR_101,
        t_min_k: 200.0,
        t_max_k: 600.0,
        coeffs: Dippr101Coeffs {
            a: 50.0,
            b: -4500.0,
            c: -5.0,
            d: 1.0e-6,
            e: 2.0,
        },
        temp_unit: TemperatureUnit::Kelvin,
        output_unit: PressureUnit::Pa,
    };
    let t = 350.0;
    let got_p = eval_dippr_101(&p101, t)?;
    let exp_p = (50.0 - 4500.0 / t - 5.0 * t.ln() + 1.0e-6 * t * t).exp();
    assert!(rel_err(got_p, exp_p) < 1.0e-13);

    let p102 = LoadedParams {
        eq_id: EQ_ID_DIPPR_102,
        t_min_k: 200.0,
        t_max_k: 800.0,
        coeffs: Dippr102Coeffs {
            a: 1.2e-6,
            b: 0.72,
            c: 120.0,
            d: 3500.0,
        },
        temp_unit: TemperatureUnit::Kelvin,
        output_unit: ViscosityUnit::PaS,
    };
    let got_mu = eval_dippr_102(&p102, 400.0)?;
    let exp_mu = 1.2e-6 * 400.0_f64.powf(0.72) / (1.0 + 120.0 / 400.0 + 3500.0 / 160_000.0);
    assert!(rel_err(got_mu, exp_mu) < 1.0e-13);

    let p105 = LoadedParams {
        eq_id: EQ_ID_DIPPR_105,
        t_min_k: 200.0,
        t_max_k: 570.0,
        coeffs: Dippr105Coeffs {
            a: 1.1,
            b: 0.26,
            c: 580.0,
            d: 0.285,
        },
        temp_unit: TemperatureUnit::Kelvin,
        output_unit: MolarDensityUnit::MolPerM3,
    };
    let got_rho = eval_dippr_105(&p105, 320.0)?;
    let exp_rho = 1.1_f64 / 0.26_f64.powf(1.0_f64 + (1.0_f64 - 320.0_f64 / 580.0_f64).powf(0.285_f64));
    assert!(rel_err(got_rho, exp_rho) < 1.0e-13);

    let p106 = LoadedParams {
        eq_id: EQ_ID_DIPPR_106,
        t_min_k: 200.0,
        t_max_k: 590.0,
        coeffs: Dippr106Coeffs {
            a: 50_000.0,
            b: 0.35,
            c: -0.05,
            d: 0.02,
            e: 0.01,
            tc_k: 600.0,
        },
        temp_unit: TemperatureUnit::Kelvin,
        output_unit: EnergyPerMolUnit::JPerMol,
    };
    let tr: f64 = 375.0 / 600.0;
    let got_dh = eval_dippr_106(&p106, 375.0)?;
    let exp_dh = 50_000.0_f64 * (1.0_f64 - tr).powf(0.35 - 0.05 * tr + 0.02 * tr * tr + 0.01 * tr.powi(3));
    assert!(rel_err(got_dh, exp_dh) < 1.0e-13);
    Ok(())
}

#[test]
fn dippr_107_small_x_taylor_continuity() -> Result<(), DipprError> {
    let params = LoadedParams {
        eq_id: EQ_ID_DIPPR_107,
        t_min_k: 1.0,
        t_max_k: 1.0e7,
        coeffs: Dippr107Coeffs {
            a: 30.0,
            b: 40.0,
            c: 1.0,
            d: 20.0,
            e: 1.0,
        },
        temp_unit: TemperatureUnit::Kelvin,
        output_unit: HeatCapacityUnit::JPerMolK,
    };
    for x in [1.0e-5_f64, 9.999e-5_f64, 1.0001e-4_f64, 1.0e-3_f64] {
        let t = 1.0 / x;
        let got = eval_dippr_107(&params, t)?;
        let ts = x / x.sinh();
        let tc = x / x.cosh();
        let expected = 30.0 + 40.0 * ts * ts + 20.0 * tc * tc;
        assert!(rel_err(got, expected) < 1.0e-12);
    }
    Ok(())
}

#[test]
fn dippr_107_integral_derivative_matches_cp() -> Result<(), DipprError> {
    let params = synthetic_dippr_107();
    let h = 1.0e-3;
    for t in [250.0, 350.0, 500.0, 900.0, 1500.0] {
        let i_plus = eval_dippr_107_integral(&params, T_REF_K, t + h)?;
        let i_minus = eval_dippr_107_integral(&params, T_REF_K, t - h)?;
        let deriv = (i_plus - i_minus) / (2.0 * h);
        let cp = eval_dippr_107(&params, t)?;
        assert!(rel_err(deriv, cp) < 1.0e-9);
    }
    Ok(())
}

#[test]
fn poly_cp_enthalpy_and_entropy_integrals() -> Result<(), DipprError> {
    let params = LoadedParams {
        eq_id: 1,
        t_min_k: 200.0,
        t_max_k: 1000.0,
        coeffs: PolyCpCoeffs {
            c: [32.0, 0.05, -1.2e-5, 3.0e-9, -2.0e-13],
        },
        temp_unit: TemperatureUnit::Kelvin,
        output_unit: HeatCapacityUnit::JPerMolK,
    };
    let h = 1.0e-3;
    for t in [300.0, 450.0, 700.0] {
        let cp = eval_poly_ig_cp(&params, 1, t)?;
        let dh_plus = eval_poly_ig_cp_integral(&params, 1, T_REF_K, t + h)?;
        let dh_minus = eval_poly_ig_cp_integral(&params, 1, T_REF_K, t - h)?;
        assert!(rel_err((dh_plus - dh_minus) / (2.0 * h), cp) < 1.0e-9);

        let ds_plus = eval_poly_ig_cp_over_t_integral(&params, 1, T_REF_K, t + h)?;
        let ds_minus = eval_poly_ig_cp_over_t_integral(&params, 1, T_REF_K, t - h)?;
        assert!(rel_err((ds_plus - ds_minus) / (2.0 * h), cp / t) < 1.0e-9);
    }
    Ok(())
}

#[test]
fn late_enthalpy_path_consistency_at_tb() -> Result<(), DipprError> {
    let tb_k = 373.15;
    let comp = PureComponentData {
        hf_ig_298_j_mol: -241_826.0,
        tb_k,
        vapor_pressure: None,
        vapor_viscosity: None,
        liquid_density: None,
        heat_of_vaporization: Some(LoadedParams {
            eq_id: EQ_ID_DIPPR_106,
            t_min_k: 250.0,
            t_max_k: 640.0,
            coeffs: Dippr106Coeffs {
                a: 50_000.0,
                b: 0.35,
                c: -0.05,
                d: 0.02,
                e: 0.01,
                tc_k: 647.1,
            },
            temp_unit: TemperatureUnit::Kelvin,
            output_unit: EnergyPerMolUnit::JPerMol,
        }),
        ideal_gas_cp: Some(IdealGasCpModel::Dippr107(synthetic_dippr_107())),
        liquid_cp: Some((
            10,
            LoadedParams {
                eq_id: 10,
                t_min_k: 250.0,
                t_max_k: 500.0,
                coeffs: PolyCpCoeffs {
                    c: [75.0, -0.01, 2.0e-5, 0.0, 0.0],
                },
                temp_unit: TemperatureUnit::Kelvin,
                output_unit: HeatCapacityUnit::JPerMolK,
            },
        )),
    };
    let h_l = comp.liquid_enthalpy_late_j_mol(tb_k)?;
    let h_v = comp.vapor_enthalpy_late_j_mol(tb_k, 101_325.0, None)?;
    let dh_vap = comp.heat_of_vaporization_j_mol(tb_k)?;
    assert!(((h_v - h_l) - dh_vap).abs() < 1.0e-9);
    Ok(())
}

#[test]
fn dippr_fail_closed_error_paths() {
    let p106 = LoadedParams {
        eq_id: EQ_ID_DIPPR_106,
        t_min_k: 200.0,
        t_max_k: 700.0,
        coeffs: Dippr106Coeffs {
            a: 50_000.0,
            b: 0.35,
            c: 0.0,
            d: 0.0,
            e: 0.0,
            tc_k: 600.0,
        },
        temp_unit: TemperatureUnit::Kelvin,
        output_unit: EnergyPerMolUnit::JPerMol,
    };
    assert!(matches!(
        eval_dippr_106(&p106, 600.0),
        Err(DipprError::CriticalTemperatureExceeded { .. })
    ));
    assert!(matches!(
        eval_dippr_106(&p106, 150.0),
        Err(DipprError::TemperatureOutOfRange { .. })
    ));
    let comps: [PureComponentData; 0] = [];
    assert!(matches!(
        get_component(&comps, 0),
        Err(DipprError::ComponentIndexOutOfBounds { index: 0, len: 0 })
    ));
}

#[test]
fn nrtl_pure_limit_and_gibbs_duhem() -> Result<(), NrtlError> {
    let model = build_binary_nrtl_model()?;
    let t = 353.15;
    let mut out = [0.0_f64; 2];

    model.ln_gamma_nrtl(t, &[1.0, 0.0], &mut out)?;
    let g0 = out.first().copied().unwrap_or(f64::NAN);
    assert!(g0.abs() < 1.0e-14);

    model.ln_gamma_nrtl(t, &[0.0, 1.0], &mut out)?;
    let g1 = out.get(1).copied().unwrap_or(f64::NAN);
    assert!(g1.abs() < 1.0e-14);

    let dx = 1.0e-6;
    let mut out_p = [0.0_f64; 2];
    let mut out_m = [0.0_f64; 2];
    for x1 in [0.05_f64, 0.173, 0.37, 0.521, 0.742, 0.91] {
        model.ln_gamma_nrtl(t, &[x1 + dx, 1.0 - (x1 + dx)], &mut out_p)?;
        model.ln_gamma_nrtl(t, &[x1 - dx, 1.0 - (x1 - dx)], &mut out_m)?;
        let d0 = (out_p.first().copied().unwrap_or(f64::NAN)
            - out_m.first().copied().unwrap_or(f64::NAN))
            / (2.0 * dx);
        let d1 = (out_p.get(1).copied().unwrap_or(f64::NAN)
            - out_m.get(1).copied().unwrap_or(f64::NAN))
            / (2.0 * dx);
        assert!((x1 * d0 + (1.0 - x1) * d1).abs() < 1.0e-9);
    }
    Ok(())
}

#[test]
fn nrtl_unit_conversions_and_missing_bip_fail_closed() -> Result<(), NrtlError> {
    let b_k = 400.0;
    let r = 8.314_462_618;
    let b_j = b_k * r;
    let b_cal = b_j / 4.184;
    assert!((TauEnergyUnit::CalPerMol.to_kelvin(b_cal) - b_k).abs() < 1.0e-12);
    assert!((TauEnergyUnit::JPerMol.to_kelvin(b_j) - b_k).abs() < 1.0e-12);

    let missing = NrtlPairParams::missing();
    assert!(matches!(
        missing.evaluate(0, 1, 300.0),
        Err(NrtlError::MissingBip { i: 0, j: 1 })
    ));

    let empty = NrtlGammaPhiModel::new(vec![], HenrySolventWeighting::MoleFraction);
    assert!(matches!(empty, Err(NrtlError::EmptySystem)));
    Ok(())
}

#[test]
fn henry_rankine_psia_conversion_and_unsymmetric_limit() -> Result<(), NrtlError> {
    let t_k = 310.15;
    let h_pair = HenryPairParams {
        a: 10.5,
        b: -2500.0,
        c: -1.2,
        d: 0.001,
        temp_unit: HenryTemperatureUnit::Rankine,
        pressure_unit: HenryPressureUnit::Psia,
        provenance: BipProvenance::MeasuredNonZero,
    };
    let t_r: f64 = t_k * (9.0_f64 / 5.0_f64);
    let expected_ln_h =
        (10.5 - 2500.0 / t_r - 1.2 * t_r.ln() + 0.001 * t_r) + 6_894.757_293_168_361_f64.ln();
    assert!((h_pair.ln_h_pa(0, 1, t_k)? - expected_ln_h).abs() < 1.0e-12);

    let mut model = NrtlGammaPhiModel::new(
        vec![
            ComponentProps {
                tc_k: 190.56,
                liquid_molar_volume_m3_per_mol: Some(3.5e-5),
                henry_ref_pressure_pa: None,
            },
            ComponentProps {
                tc_k: 647.1,
                liquid_molar_volume_m3_per_mol: Some(1.8e-5),
                henry_ref_pressure_pa: None,
            },
        ],
        HenrySolventWeighting::MoleFraction,
    )?;
    model.set_nrtl_pair(
        0,
        1,
        NrtlPairParams {
            a: 0.4,
            b: 120.0,
            c: 0.0,
            d: 0.0,
            alpha_0: 0.3,
            alpha_1: 0.0,
            b_unit: TauEnergyUnit::Kelvin,
            provenance: BipProvenance::MeasuredNonZero,
        },
    )?;
    model.set_nrtl_pair(
        1,
        0,
        NrtlPairParams {
            a: -0.2,
            b: 250.0,
            c: 0.0,
            d: 0.0,
            alpha_0: 0.3,
            alpha_1: 0.0,
            b_unit: TauEnergyUnit::Kelvin,
            provenance: BipProvenance::MeasuredNonZero,
        },
    )?;
    model.set_henry_pair(0, 1, h_pair)?;

    let eval = model.evaluate_k_values(
        t_k,
        101_325.0,
        &[1.0e-10, 1.0 - 1.0e-10],
        &[0.5, 0.5],
        VleReferenceInputs {
            p_sat_pa: &[1.0e7, 6_000.0],
            phi_sat: None,
            enable_poynting: false,
        },
        &IdealGasVapor,
    )?;
    let gamma_star = eval.gamma_effective.first().copied().unwrap_or(f64::NAN);
    assert!(eval.is_henry_component.first().copied().unwrap_or(false));
    assert!((gamma_star - 1.0).abs() < 1.0e-8);
    Ok(())
}

#[test]
fn off_grid_ternary_gibbs_duhem() -> Result<(), NrtlError> {
    let t_k = 338.77;
    let mut model = NrtlGammaPhiModel::new(
        vec![
            ComponentProps {
                tc_k: 510.0,
                liquid_molar_volume_m3_per_mol: None,
                henry_ref_pressure_pa: None,
            },
            ComponentProps {
                tc_k: 560.0,
                liquid_molar_volume_m3_per_mol: None,
                henry_ref_pressure_pa: None,
            },
            ComponentProps {
                tc_k: 640.0,
                liquid_molar_volume_m3_per_mol: None,
                henry_ref_pressure_pa: None,
            },
        ],
        HenrySolventWeighting::MoleFraction,
    )?;
    let pairs = [
        (0, 1, 0.95, -120.0),
        (0, 2, -0.45, 210.0),
        (1, 0, -0.31, 310.0),
        (1, 2, 0.62, -90.0),
        (2, 0, 1.15, -180.0),
        (2, 1, -0.18, 140.0),
    ];
    for (i, j, a, b) in pairs {
        model.set_nrtl_pair(
            i,
            j,
            NrtlPairParams {
                a,
                b,
                c: 0.0,
                d: 0.0,
                alpha_0: 0.3,
                alpha_1: 0.0,
                b_unit: TauEnergyUnit::Kelvin,
                provenance: BipProvenance::MeasuredNonZero,
            },
        )?;
    }
    let eps = 1.0e-6;
    let x = [0.23_f64, 0.41, 0.36];
    let mut out_p = [0.0_f64; 3];
    let mut out_m = [0.0_f64; 3];
    model.ln_gamma_nrtl(t_k, &[0.23 + eps, 0.41 - eps, 0.36], &mut out_p)?;
    model.ln_gamma_nrtl(t_k, &[0.23 - eps, 0.41 + eps, 0.36], &mut out_m)?;
    let mut gd = 0.0;
    for i in 0..3 {
        let xi = x.get(i).copied().unwrap_or(0.0);
        let dp = out_p.get(i).copied().unwrap_or(f64::NAN);
        let dm = out_m.get(i).copied().unwrap_or(f64::NAN);
        gd += xi * (dp - dm) / (2.0 * eps);
    }
    assert!(gd.abs() < 1.0e-9);
    Ok(())
}

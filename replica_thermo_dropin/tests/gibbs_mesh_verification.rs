#![deny(clippy::unwrap_used, clippy::expect_used, clippy::indexing_slicing)]

use std::error::Error;

use replica_thermo_dropin::column_stage_p::{
    CondenserType, MeshStageResiduals, StageFeedSpec, StagePressureProfile, StageSpec, StageState,
    StageThermoAdapter,
};
use replica_thermo_dropin::gibbs_thermo_bridge::{
    GibbsSpeciesParams, GibbsThermo, GibbsThermoBridge, IdealGasCpPoly, IdealGasFugacity,
    VaporFugacityModel, P_REF_PA, R_J_PER_MOL_K, T_REF_K,
};

type TestResult = Result<(), Box<dyn Error>>;

struct SyntheticNonIdealFugacity;

impl VaporFugacityModel for SyntheticNonIdealFugacity {
    fn ln_phi(
        &self,
        t_k: f64,
        p_pa: f64,
        y: &[f64],
    ) -> Result<Vec<f64>, replica_thermo_dropin::gibbs_thermo_bridge::SolverError> {
        let p_bar = p_pa / 1.0e5;
        let y0 = y.first().copied().unwrap_or(0.0);
        let y1 = y.get(1).copied().unwrap_or(0.0);
        let y2 = y.get(2).copied().unwrap_or(0.0);
        Ok(vec![
            -0.015 * p_bar * (300.0 / t_k) * (1.0 - y0).powi(2),
            -0.008 * p_bar * (300.0 / t_k) * (1.0 - y1).powi(2),
            0.012 * p_bar * (300.0 / t_k) * (1.0 - y2).powi(2),
        ])
    }

    fn molar_enthalpy_departure_j_per_mol(
        &self,
        t_k: f64,
        p_pa: f64,
        y: &[f64],
    ) -> Result<f64, replica_thermo_dropin::gibbs_thermo_bridge::SolverError> {
        let y0 = y.first().copied().unwrap_or(0.0);
        Ok(-125.0 * (p_pa / 1.0e5) * (300.0 / t_k) * (1.0 + 0.2 * y0))
    }
}

struct SyntheticColumnThermo;

impl StageThermoAdapter for SyntheticColumnThermo {
    fn k_values(
        &self,
        t_k: f64,
        p_pa: f64,
        _x: &[f64],
        _y: &[f64],
    ) -> Result<Vec<f64>, replica_thermo_dropin::column_stage_p::SolverError> {
        let scale = 101_325.0 / p_pa;
        Ok(vec![1.8 * scale * (t_k / 350.0), 0.7 * scale * (t_k / 350.0)])
    }

    fn liquid_enthalpy(
        &self,
        t_k: f64,
        _p_pa: f64,
        x: &[f64],
    ) -> Result<f64, replica_thermo_dropin::column_stage_p::SolverError> {
        let x0 = x.first().copied().unwrap_or(0.0);
        Ok(1_000.0 + 80.0 * (t_k - 300.0) + 200.0 * x0)
    }

    fn vapor_enthalpy(
        &self,
        t_k: f64,
        _p_pa: f64,
        y: &[f64],
    ) -> Result<f64, replica_thermo_dropin::column_stage_p::SolverError> {
        let y0 = y.first().copied().unwrap_or(0.0);
        Ok(30_000.0 + 40.0 * (t_k - 300.0) + 500.0 * y0)
    }
}

fn sample_species() -> Result<Vec<GibbsSpeciesParams>, Box<dyn Error>> {
    Ok(vec![
        GibbsSpeciesParams::new(
            "A".to_string(),
            -74_520.0,
            -50_460.0,
            IdealGasCpPoly::new([19.25, 5.21e-2, 1.197e-5, -1.132e-8, 1.2e-12])?,
            None,
        )?,
        GibbsSpeciesParams::new(
            "B".to_string(),
            -241_826.0,
            -228_572.0,
            IdealGasCpPoly::new([32.24, 1.924e-3, 1.055e-5, -3.596e-9, -4.5e-13])?,
            None,
        )?,
        GibbsSpeciesParams::new(
            "C".to_string(),
            -110_525.0,
            -137_169.0,
            IdealGasCpPoly::new([30.87, -1.285e-2, 2.789e-5, -1.272e-8, 9.0e-13])?,
            None,
        )?,
    ])
}

#[test]
fn test_gibbs_helmholtz_derivative_identity() -> TestResult {
    let bridge = GibbsThermoBridge::new(sample_species()?, SyntheticNonIdealFugacity)?;
    let temps = [298.15_f64, 350.0, 473.7, 650.25, 923.4, 1200.0];
    let mut max_rel_err = 0.0_f64;

    for t in temps {
        let h = 1.0e-6 * t;
        let dg_p = bridge.std_gibbs_over_rt(t + h)?;
        let dg_m = bridge.std_gibbs_over_rt(t - h)?;
        let h_ig = bridge.ideal_gas_enthalpies_j_per_mol(t)?;
        for ((gp, gm), hi) in dg_p.iter().zip(dg_m.iter()).zip(h_ig.iter()) {
            let fd = (*gp - *gm) / (2.0 * h);
            let exact = -(*hi) / (R_J_PER_MOL_K * t * t);
            let rel_err = (fd - exact).abs() / exact.abs().max(1.0e-30);
            max_rel_err = max_rel_err.max(rel_err);
        }
    }
    assert!(
        max_rel_err < 1.0e-9,
        "Gibbs-Helmholtz max relative error too large: {max_rel_err:.3e}"
    );
    Ok(())
}

#[test]
fn test_gibbs_reference_state_298k() -> TestResult {
    let species = sample_species()?;
    let bridge = GibbsThermoBridge::new(species.clone(), IdealGasFugacity)?;
    let dg = bridge.std_gibbs_over_rt(T_REF_K)?;
    let h_ig = bridge.ideal_gas_enthalpies_j_per_mol(T_REF_K)?;

    for ((sp, dgi), hi) in species.iter().zip(dg.iter()).zip(h_ig.iter()) {
        let expected_dg = sp.dgf_298_j_per_mol / (R_J_PER_MOL_K * T_REF_K);
        assert!((*dgi - expected_dg).abs() < 1.0e-12);
        assert!((*hi - sp.dhf_298_j_per_mol).abs() < 1.0e-12);
    }
    Ok(())
}

#[test]
fn test_reactor_heat_duty_with_departure() -> TestResult {
    let species = sample_species()?;
    let fug = SyntheticNonIdealFugacity;
    let bridge = GibbsThermoBridge::new(species.clone(), SyntheticNonIdealFugacity)?;

    let n_in = [2.0_f64, 3.0, 0.5];
    let n_out = [1.2_f64, 2.2, 1.3];
    let t_in = 400.0;
    let p_in = 5.0e5;
    let t_out = 750.0;
    let p_out = 4.5e5;

    let q = bridge.reactor_heat_duty_w(t_in, p_in, &n_in, t_out, p_out, &n_out)?;
    let tot_in: f64 = n_in.iter().sum();
    let tot_out: f64 = n_out.iter().sum();
    let y_in: Vec<f64> = n_in.iter().map(|ni| ni / tot_in).collect();
    let y_out: Vec<f64> = n_out.iter().map(|ni| ni / tot_out).collect();

    let h_in = bridge.ideal_gas_enthalpies_j_per_mol(t_in)?;
    let h_out = bridge.ideal_gas_enthalpies_j_per_mol(t_out)?;
    let sum_in: f64 = n_in.iter().zip(h_in.iter()).map(|(n, h)| n * h).sum();
    let sum_out: f64 = n_out.iter().zip(h_out.iter()).map(|(n, h)| n * h).sum();
    let h_dep_in = fug.molar_enthalpy_departure_j_per_mol(t_in, p_in, &y_in)? * tot_in;
    let h_dep_out = fug.molar_enthalpy_departure_j_per_mol(t_out, p_out, &y_out)? * tot_out;
    let q_expected = sum_out - sum_in + h_dep_out - h_dep_in;

    let rel_err = (q - q_expected).abs() / q_expected.abs().max(1.0);
    assert!(rel_err < 1.0e-14, "heat duty rel_err={rel_err:.3e}");
    Ok(())
}

#[test]
fn test_reactor_heat_duty_rejects_bad_inputs() -> TestResult {
    let bridge = GibbsThermoBridge::new(sample_species()?, IdealGasFugacity)?;
    assert!(bridge
        .reactor_heat_duty_w(300.0, 1.0e5, &[1.0, 1.0], 400.0, 1.0e5, &[1.0, 1.0, 1.0])
        .is_err());
    assert!(bridge
        .reactor_heat_duty_w(-10.0, 1.0e5, &[1.0, 1.0, 1.0], 400.0, 1.0e5, &[1.0, 1.0, 1.0])
        .is_err());
    assert!(bridge
        .reactor_heat_duty_w(300.0, 1.0e5, &[-0.1, 1.0, 1.0], 400.0, 1.0e5, &[1.0, 1.0, 1.0])
        .is_err());
    Ok(())
}

#[test]
fn test_kkt_chemical_potential_nonideal_equilibrium() -> TestResult {
    let species = vec![
        GibbsSpeciesParams::new(
            "A".to_string(),
            -50_000.0,
            -20_000.0,
            IdealGasCpPoly::new([30.0, 0.01, 0.0, 0.0, 0.0])?,
            None,
        )?,
        GibbsSpeciesParams::new(
            "B".to_string(),
            -40_000.0,
            -15_000.0,
            IdealGasCpPoly::new([35.0, 0.005, 0.0, 0.0, 0.0])?,
            None,
        )?,
        GibbsSpeciesParams::new(
            "C".to_string(),
            -95_000.0,
            -32_000.0,
            IdealGasCpPoly::new([60.0, 0.012, 0.0, 0.0, 0.0])?,
            None,
        )?,
    ];
    let bridge = GibbsThermoBridge::new(species, SyntheticNonIdealFugacity)?;
    let t_eq = 700.0;
    let p_eq = 10.0e5;
    let n0 = [2.0_f64, 2.5, 0.5];

    let delta_mu = |xi: f64| -> Result<f64, Box<dyn Error>> {
        let n = [n0[0] - xi, n0[1] - xi, n0[2] + xi];
        let tot: f64 = n.iter().sum();
        let y = [n[0] / tot, n[1] / tot, n[2] / tot];
        let mu = bridge.mu_over_rt(t_eq, p_eq, &y)?;
        let mu0 = mu.first().copied().ok_or("missing mu0")?;
        let mu1 = mu.get(1).copied().ok_or("missing mu1")?;
        let mu2 = mu.get(2).copied().ok_or("missing mu2")?;
        Ok(mu2 - mu0 - mu1)
    };

    let mut lo = 1.0e-6_f64;
    let mut hi = 1.999_999_f64;
    let mut flo = delta_mu(lo)?;
    let fhi = delta_mu(hi)?;
    assert!(flo * fhi < 0.0);

    for _ in 0..100 {
        let mid = 0.5 * (lo + hi);
        let fmid = delta_mu(mid)?;
        if flo * fmid <= 0.0 {
            hi = mid;
        } else {
            lo = mid;
            flo = fmid;
        }
    }
    let xi_star = 0.5 * (lo + hi);
    assert!(delta_mu(xi_star)?.abs() < 1.0e-12);

    let n = [n0[0] - xi_star, n0[1] - xi_star, n0[2] + xi_star];
    let tot: f64 = n.iter().sum();
    let y = [n[0] / tot, n[1] / tot, n[2] / tot];
    let dg = bridge.std_gibbs_over_rt(t_eq)?;
    let lp = bridge.fugacity_model().ln_phi(t_eq, p_eq, &y)?;
    let dg0 = dg.first().copied().ok_or("missing dg0")?;
    let dg1 = dg.get(1).copied().ok_or("missing dg1")?;
    let dg2 = dg.get(2).copied().ok_or("missing dg2")?;
    let lp0 = lp.first().copied().ok_or("missing lp0")?;
    let lp1 = lp.get(1).copied().ok_or("missing lp1")?;
    let lp2 = lp.get(2).copied().ok_or("missing lp2")?;
    let ka_dg = (-(dg2 - dg0 - dg1)).exp();
    let p_ratio = p_eq / P_REF_PA;
    let ka_y = (y[2] * lp2.exp() * p_ratio) / ((y[0] * lp0.exp() * p_ratio) * (y[1] * lp1.exp() * p_ratio));
    assert!((ka_dg - ka_y).abs() / ka_dg < 1.0e-12);
    Ok(())
}

#[test]
fn test_mu_over_rt_rejects_nonpositive_mole_fraction() -> TestResult {
    let bridge = GibbsThermoBridge::new(sample_species()?, IdealGasFugacity)?;
    assert!(bridge.mu_over_rt(300.0, 1.0e5, &[0.0, 0.5, 0.5]).is_err());
    assert!(bridge.mu_over_rt(300.0, 1.0e5, &[-0.1, 0.6, 0.5]).is_err());
    Ok(())
}

#[test]
fn test_stage_pressure_profile_linear_and_rejections() -> TestResult {
    let prof = StagePressureProfile::linear_top_to_bottom(5, 101_325.0, 141_325.0)?;
    assert_eq!(prof.n_stages(), 5);
    assert_eq!(prof.stage_pressure_pa(0)?, 101_325.0);
    assert_eq!(prof.stage_pressure_pa(4)?, 141_325.0);
    for j in 0..4 {
        let dp = prof.stage_pressure_pa(j + 1)? - prof.stage_pressure_pa(j)?;
        assert!((dp - 10_000.0).abs() < 1.0e-9);
    }

    assert!(StagePressureProfile::from_single_scalar_mean_rejected(120_000.0).is_err());
    assert!(StagePressureProfile::from_stage_pressures(vec![]).is_err());
    assert!(StagePressureProfile::from_stage_pressures(vec![0.0, 100.0]).is_err());
    assert!(StagePressureProfile::from_stage_pressures(vec![-1.0, 100.0]).is_err());
    assert!(StagePressureProfile::from_stage_pressures(vec![f64::NAN, 100.0]).is_err());
    assert!(StagePressureProfile::from_stage_pressures(vec![f64::INFINITY, 100.0]).is_err());
    assert!(StagePressureProfile::linear_top_to_bottom(1, 100.0, 105.0).is_err());
    Ok(())
}

fn check_mesh_closure(condenser_type: CondenserType, emv: [f64; 4]) -> TestResult {
    let n_stages = 4_usize;
    let n_comp = 2_usize;
    let p_vec = vec![100_000.0, 112_000.0, 125_000.0, 140_000.0];
    let pressures = StagePressureProfile::from_stage_pressures(p_vec.clone())?;
    let thermo = SyntheticColumnThermo;

    let x_list = [
        vec![0.80, 0.20],
        vec![0.65, 0.35],
        vec![0.45, 0.55],
        vec![0.25, 0.75],
    ];
    let mut temps = vec![0.0_f64; n_stages];
    let mut y_list: Vec<Vec<f64>> = vec![vec![0.0; n_comp]; n_stages];

    for j in (0..n_stages).rev() {
        let p_j = p_vec.get(j).copied().ok_or("missing p_j")?;
        let x_j = x_list.get(j).ok_or("missing x_j")?;
        let x0 = x_j.first().copied().ok_or("missing x0")?;
        let x1 = x_j.get(1).copied().ok_or("missing x1")?;
        let scale = 101_325.0 / p_j;
        let t_j = 350.0 / (scale * (1.8 * x0 + 0.7 * x1));
        if let Some(slot) = temps.get_mut(j) {
            *slot = t_j;
        }
        let kv = thermo.k_values(t_j, p_j, x_j, &[0.5, 0.5])?;
        let use_m = j + 1 < n_stages && !(j == 0 && condenser_type == CondenserType::Total);
        let emv_j = emv.get(j).copied().ok_or("missing emv_j")?;
        let y_below = if j + 1 < n_stages {
            y_list.get(j + 1).cloned().unwrap_or_else(|| vec![0.0; n_comp])
        } else {
            vec![0.0; n_comp]
        };
        let mut y_j = vec![0.0_f64; n_comp];
        for ((dst, k_i), (x_i, yb_i)) in y_j
            .iter_mut()
            .zip(kv.iter())
            .zip(x_j.iter().zip(y_below.iter()))
        {
            *dst = if use_m {
                emv_j * (*k_i) * (*x_i) + (1.0 - emv_j) * (*yb_i)
            } else {
                (*k_i) * (*x_i)
            };
        }
        if let Some(slot) = y_list.get_mut(j) {
            *slot = y_j;
        }
    }

    let l_flow = [3.0_f64, 3.2, 4.5, 1.8];
    let v_flow = match condenser_type {
        CondenserType::Total => [0.0_f64, 4.0, 3.8, 3.5],
        CondenserType::Partial => [1.0_f64, 4.0, 3.8, 3.5],
    };
    let u_draw = [1.0_f64, 0.2, 0.0, 0.5];
    let w_draw = [0.0_f64, 0.0, 0.1, 0.0];

    let mut feeds = Vec::with_capacity(n_stages);
    for j in 0..n_stages {
        let mut need = vec![0.0_f64; n_comp];
        for i in 0..n_comp {
            let liq_in = if j > 0 {
                l_flow.get(j - 1).copied().unwrap_or(0.0)
                    * x_list
                        .get(j - 1)
                        .and_then(|r| r.get(i))
                        .copied()
                        .unwrap_or(0.0)
            } else {
                0.0
            };
            let vap_in = if j + 1 < n_stages {
                v_flow.get(j + 1).copied().unwrap_or(0.0)
                    * y_list
                        .get(j + 1)
                        .and_then(|r| r.get(i))
                        .copied()
                        .unwrap_or(0.0)
            } else {
                0.0
            };
            let l_out = l_flow.get(j).copied().unwrap_or(0.0) + u_draw.get(j).copied().unwrap_or(0.0);
            let v_out = v_flow.get(j).copied().unwrap_or(0.0) + w_draw.get(j).copied().unwrap_or(0.0);
            let x_ij = x_list.get(j).and_then(|r| r.get(i)).copied().unwrap_or(0.0);
            let y_ij = y_list.get(j).and_then(|r| r.get(i)).copied().unwrap_or(0.0);
            if let Some(slot) = need.get_mut(i) {
                *slot = (l_out * x_ij + v_out * y_ij - liq_in - vap_in).max(0.0);
            }
        }
        feeds.push(StageFeedSpec::new(j, 1.0, need, 15_000.0 + 1_000.0 * (j as f64))?);
    }

    let mut stage_specs = Vec::with_capacity(n_stages);
    let mut states = Vec::with_capacity(n_stages);
    let mut max_q = 0.0_f64;

    for j in 0..n_stages {
        let p_j = p_vec.get(j).copied().ok_or("missing p_j")?;
        let t_j = temps.get(j).copied().ok_or("missing t_j")?;
        let x_j = x_list.get(j).ok_or("missing x_j")?.clone();
        let y_j = y_list.get(j).ok_or("missing y_j")?.clone();
        let l_j = l_flow.get(j).copied().unwrap_or(0.0);
        let v_j = v_flow.get(j).copied().unwrap_or(0.0);
        let u_j = u_draw.get(j).copied().unwrap_or(0.0);
        let w_j = w_draw.get(j).copied().unwrap_or(0.0);
        let emv_j = emv.get(j).copied().unwrap_or(1.0);

        let h_l_in = if j > 0 {
            let p_up = p_vec.get(j - 1).copied().ok_or("missing p_up")?;
            let t_up = temps.get(j - 1).copied().ok_or("missing t_up")?;
            let x_up = x_list.get(j - 1).ok_or("missing x_up")?;
            l_flow.get(j - 1).copied().unwrap_or(0.0) * thermo.liquid_enthalpy(t_up, p_up, x_up)?
        } else {
            0.0
        };
        let h_v_in = if j + 1 < n_stages {
            let p_dn = p_vec.get(j + 1).copied().ok_or("missing p_dn")?;
            let t_dn = temps.get(j + 1).copied().ok_or("missing t_dn")?;
            let y_dn = y_list.get(j + 1).ok_or("missing y_dn")?;
            v_flow.get(j + 1).copied().unwrap_or(0.0) * thermo.vapor_enthalpy(t_dn, p_dn, y_dn)?
        } else {
            0.0
        };
        let fd_h = feeds
            .get(j)
            .map(|f| f.molar_flow * f.enthalpy_j_per_mol)
            .unwrap_or(0.0);
        let h_l_out = (l_j + u_j) * thermo.liquid_enthalpy(t_j, p_j, &x_j)?;
        let h_v_out = (v_j + w_j) * thermo.vapor_enthalpy(t_j, p_j, &y_j)?;
        let q_j = h_l_out + h_v_out - h_l_in - h_v_in - fd_h;
        max_q = max_q.max(q_j.abs());

        stage_specs.push(StageSpec::new(u_j, w_j, q_j, emv_j)?);
        states.push(StageState {
            liquid_flow: l_j,
            vapor_flow: v_j,
            liquid_comp: x_j,
            vapor_comp: y_j,
            temperature_k: t_j,
        });
    }

    let mesh = MeshStageResiduals::new(n_comp, condenser_type, pressures, stage_specs, feeds)?;
    let out = mesh.evaluate(&states, &thermo)?;
    for row in &out.equilibrium {
        for &e in row {
            assert!(e.abs() < 1.0e-12, "equilibrium residual too large: {e:.3e}");
        }
    }
    for &s in &out.summation {
        assert!(s.abs() < 1.0e-12, "summation residual too large: {s:.3e}");
    }
    for &h in &out.energy_balance {
        assert!(
            h.abs() / max_q.max(1.0) < 1.0e-14,
            "relative enthalpy residual too large: {h:.3e}"
        );
    }
    Ok(())
}

#[test]
fn test_mesh_total_condenser_emv_1_closure() -> TestResult {
    check_mesh_closure(CondenserType::Total, [1.0, 1.0, 1.0, 1.0])
}

#[test]
fn test_mesh_total_condenser_emv_075_closure() -> TestResult {
    check_mesh_closure(CondenserType::Total, [1.0, 0.75, 0.75, 1.0])
}

#[test]
fn test_mesh_partial_condenser_emv_1_closure() -> TestResult {
    check_mesh_closure(CondenserType::Partial, [1.0, 1.0, 1.0, 1.0])
}

#[test]
fn test_mesh_partial_condenser_emv_075_closure() -> TestResult {
    check_mesh_closure(CondenserType::Partial, [0.75, 0.75, 0.75, 1.0])
}

#[test]
fn test_mesh_rejects_invalid_condenser_and_bounds() -> TestResult {
    let pressures = StagePressureProfile::from_stage_pressures(vec![100_000.0, 110_000.0])?;
    let specs = vec![
        StageSpec::new(1.0, 0.0, 0.0, 1.0)?,
        StageSpec::new(0.0, 0.0, 0.0, 1.0)?,
    ];
    let mesh = MeshStageResiduals::new(2, CondenserType::Total, pressures, specs, vec![])?;
    let bad_states = vec![
        StageState {
            liquid_flow: 3.0,
            vapor_flow: 0.1,
            liquid_comp: vec![0.8, 0.2],
            vapor_comp: vec![0.8, 0.2],
            temperature_k: 350.0,
        },
        StageState {
            liquid_flow: 3.0,
            vapor_flow: 4.0,
            liquid_comp: vec![0.5, 0.5],
            vapor_comp: vec![0.5, 0.5],
            temperature_k: 360.0,
        },
    ];
    assert!(mesh.evaluate(&bad_states, &SyntheticColumnThermo).is_err());
    assert!(StageSpec::new(0.0, 0.0, 0.0, 0.0).is_err());
    assert!(StageSpec::new(0.0, 0.0, 0.0, 1.01).is_err());
    Ok(())
}

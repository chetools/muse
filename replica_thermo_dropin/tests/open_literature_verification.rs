#![deny(clippy::unwrap_used, clippy::expect_used, clippy::indexing_slicing)]

use replica_thermo_dropin::dippr_late::{PurePropertyProvider, P_REF_PA, T_REF_K};
use replica_thermo_dropin::gibbs_thermo_bridge::{
    GibbsThermo, GibbsThermoBridge, IdealGasFugacity, R_J_PER_MOL_K,
};
use replica_thermo_dropin::nrtl_gamma_phi::{IdealGasVapor, VleReferenceInputs};
use replica_thermo_dropin::open_literature_methanol::{
    build_gibbs_species, build_nrtl_gamma_phi_model, build_pure_components, srk_kij_matrix,
    IDX_CH3OH, IDX_CH4, IDX_CO, IDX_CO2, IDX_H2, IDX_H2O, IDX_N2, IDX_O2, N_SPECIES, SPECIES_META,
};

#[test]
fn pure_water_and_methanol_boiling_points_and_latent_heats() {
    let comps = build_pure_components();
    let h2o = match comps.get(IDX_H2O) {
        Some(c) => c,
        None => panic!("missing H2O component"),
    };
    let meoh = match comps.get(IDX_CH3OH) {
        Some(c) => c,
        None => panic!("missing CH3OH component"),
    };

    // Normal boiling point vapor pressure sanity (< 1% of 101325 Pa)
    let p_h2o_tb = match h2o.vapor_pressure_pa(373.15) {
        Ok(v) => v,
        Err(e) => panic!("H2O Psat failed: {e}"),
    };
    assert!(
        ((p_h2o_tb - P_REF_PA) / P_REF_PA).abs() < 0.01,
        "H2O Psat(373.15 K) = {p_h2o_tb}"
    );

    let p_meoh_tb = match meoh.vapor_pressure_pa(337.69) {
        Ok(v) => v,
        Err(e) => panic!("CH3OH Psat failed: {e}"),
    };
    assert!(
        ((p_meoh_tb - P_REF_PA) / P_REF_PA).abs() < 0.01,
        "CH3OH Psat(337.69 K) = {p_meoh_tb}"
    );

    // Heat of vaporization at 298.15 K vs NIST reference
    let dhv_h2o = match h2o.heat_of_vaporization_j_mol(T_REF_K) {
        Ok(v) => v,
        Err(e) => panic!("H2O dHvap failed: {e}"),
    };
    assert!((dhv_h2o - 43_990.0).abs() < 250.0, "H2O dHvap = {dhv_h2o}");

    let dhv_meoh = match meoh.heat_of_vaporization_j_mol(T_REF_K) {
        Ok(v) => v,
        Err(e) => panic!("CH3OH dHvap failed: {e}"),
    };
    assert!(
        (dhv_meoh - 37_430.0).abs() < 50.0,
        "CH3OH dHvap = {dhv_meoh}"
    );

    // LATE enthalpy continuity: H_V(Tb) - H_L(Tb) == dH_vap(Tb)
    let h_l_meoh = match meoh.liquid_enthalpy_late_j_mol(337.69) {
        Ok(v) => v,
        Err(e) => panic!("CH3OH H_L failed: {e}"),
    };
    let h_v_meoh = match meoh.vapor_enthalpy_late_j_mol(337.69, P_REF_PA, None) {
        Ok(v) => v,
        Err(e) => panic!("CH3OH H_V failed: {e}"),
    };
    let dhv_meoh_tb = match meoh.heat_of_vaporization_j_mol(337.69) {
        Ok(v) => v,
        Err(e) => panic!("CH3OH dHvap(Tb) failed: {e}"),
    };
    assert!(
        ((h_v_meoh - h_l_meoh) - dhv_meoh_tb).abs() < 1e-6,
        "LATE enthalpy jump mismatch: {} vs {}",
        h_v_meoh - h_l_meoh,
        dhv_meoh_tb
    );
}

#[test]
fn ideal_gas_cp_and_gibbs_reaction_thermochemistry() {
    let species = match build_gibbs_species() {
        Ok(s) => s,
        Err(e) => panic!("build_gibbs_species failed: {e}"),
    };
    assert_eq!(species.len(), N_SPECIES);

    let bridge = match GibbsThermoBridge::new(species, IdealGasFugacity) {
        Ok(b) => b,
        Err(e) => panic!("GibbsThermoBridge::new failed: {e}"),
    };

    // Check standard dimensionless Gibbs energies at 298.15 K for SMR, WGS, and MeOH synthesis
    let g_rt = match bridge.std_gibbs_over_rt(T_REF_K) {
        Ok(v) => v,
        Err(e) => panic!("std_gibbs_over_rt failed: {e}"),
    };
    let rt = R_J_PER_MOL_K * T_REF_K;
    let get_g = |idx: usize| -> f64 {
        match g_rt.get(idx) {
            Some(&val) => val * rt,
            None => panic!("missing species index {idx}"),
        }
    };

    // SMR: CH4 + H2O -> CO + 3 H2 (strongly endergonic at 298 K: +141.9 kJ/mol)
    let dg_smr = get_g(IDX_CO) + 3.0 * get_g(IDX_H2) - get_g(IDX_CH4) - get_g(IDX_H2O);
    assert!(
        (dg_smr - 141_912.0).abs() < 200.0,
        "SMR dG(298.15 K) = {dg_smr}"
    );

    // WGS: CO + H2O -> CO2 + H2 (-28.64 kJ/mol)
    let dg_wgs = get_g(IDX_CO2) + get_g(IDX_H2) - get_g(IDX_CO) - get_g(IDX_H2O);
    assert!(
        (dg_wgs - (-28_638.0)).abs() < 200.0,
        "WGS dG(298.15 K) = {dg_wgs}"
    );

    // CO -> MeOH: CO + 2 H2 -> CH3OH (-25.16 kJ/mol)
    let dg_meoh_co = get_g(IDX_CH3OH) - get_g(IDX_CO) - 2.0 * get_g(IDX_H2);
    assert!(
        (dg_meoh_co - (-25_160.0)).abs() < 200.0,
        "CO->MeOH dG(298.15 K) = {dg_meoh_co}"
    );

    // At 1100 K (reformer conditions), SMR must flip exergonic (dG_rxn < 0)
    let g_rt_1100 = match bridge.std_gibbs_over_rt(1_100.0) {
        Ok(v) => v,
        Err(e) => panic!("std_gibbs_over_rt(1100 K) failed: {e}"),
    };
    let get_g_1100 = |idx: usize| -> f64 {
        match g_rt_1100.get(idx) {
            Some(&val) => val * R_J_PER_MOL_K * 1_100.0,
            None => panic!("missing species index {idx}"),
        }
    };
    let dg_smr_1100 =
        get_g_1100(IDX_CO) + 3.0 * get_g_1100(IDX_H2) - get_g_1100(IDX_CH4) - get_g_1100(IDX_H2O);
    assert!(
        dg_smr_1100 < -40_000.0,
        "SMR should be strongly spontaneous at 1100 K, got {dg_smr_1100}"
    );
}

#[test]
fn nrtl_methanol_water_and_supercritical_henry_flash_k_values() {
    let model = match build_nrtl_gamma_phi_model() {
        Ok(m) => m,
        Err(e) => panic!("build_nrtl_gamma_phi_model failed: {e}"),
    };
    let comps = build_pure_components();

    let t_k = 345.0;
    let p_pa = 5_000_000.0; // 50 bar high-pressure flash separator

    // Saturation pressures for condensables (H2O, CH3OH); dummy positive values for supercritical species
    let mut p_sat = [1.0e5_f64; N_SPECIES];
    if let (Some(slot), Some(h2o)) = (p_sat.get_mut(IDX_H2O), comps.get(IDX_H2O)) {
        *slot = match h2o.vapor_pressure_pa(t_k) {
            Ok(v) => v,
            Err(e) => panic!("H2O Psat failed: {e}"),
        };
    }
    if let (Some(slot), Some(meoh)) = (p_sat.get_mut(IDX_CH3OH), comps.get(IDX_CH3OH)) {
        *slot = match meoh.vapor_pressure_pa(t_k) {
            Ok(v) => v,
            Err(e) => panic!("CH3OH Psat failed: {e}"),
        };
    }

    // Typical crude methanol flash liquid: ~75% CH3OH, 20% H2O, 5% dissolved light gases
    let x = [0.005, 0.005, 0.002, 0.0001, 0.005, 0.0329, 0.20, 0.75];
    let y = [0.65, 0.08, 0.04, 0.0001, 0.10, 0.09, 0.005, 0.0349];

    let refs = VleReferenceInputs {
        p_sat_pa: &p_sat,
        phi_sat: None,
        enable_poynting: false,
    };
    let eval = match model.evaluate_k_values(t_k, p_pa, &x, &y, refs, &IdealGasVapor) {
        Ok(res) => res,
        Err(e) => panic!("evaluate_k_values failed: {e}"),
    };

    // All 6 light gases (T=345 K > Tc) must auto-switch to Henry's Law; H2O & CH3OH stay NRTL
    for idx in [IDX_H2, IDX_CH4, IDX_N2, IDX_O2, IDX_CO, IDX_CO2] {
        assert_eq!(eval.is_henry_component.get(idx), Some(&true));
    }
    assert_eq!(eval.is_henry_component.get(IDX_H2O), Some(&false));
    assert_eq!(eval.is_henry_component.get(IDX_CH3OH), Some(&false));

    // Physical volatility ordering at 345 K, 50 bar:
    // K_H2 > K_CO > K_CO2 >> K_CH3OH > K_H2O
    let k_h2 = eval.k_values.get(IDX_H2).copied().unwrap_or(0.0);
    let k_co = eval.k_values.get(IDX_CO).copied().unwrap_or(0.0);
    let k_co2 = eval.k_values.get(IDX_CO2).copied().unwrap_or(0.0);
    let k_meoh = eval.k_values.get(IDX_CH3OH).copied().unwrap_or(0.0);
    let k_h2o = eval.k_values.get(IDX_H2O).copied().unwrap_or(0.0);

    assert!(k_h2 > k_co, "expected K_H2 ({k_h2}) > K_CO ({k_co})");
    assert!(k_co > k_co2, "expected K_CO ({k_co}) > K_CO2 ({k_co2})");
    assert!(k_co2 > 1.0, "expected K_CO2 ({k_co2}) > 1.0 at 50 bar");
    assert!(
        k_meoh > k_h2o && k_h2o > 0.0,
        "expected K_CH3OH ({k_meoh}) > K_H2O ({k_h2o}) > 0"
    );
}

#[test]
fn srk_kij_matrix_is_symmetric_and_metadata_consistent() {
    let kij = srk_kij_matrix();
    for (i, row) in kij.iter().enumerate() {
        for (j, &val) in row.iter().enumerate() {
            let sym = kij.get(j).and_then(|r| r.get(i)).copied().unwrap_or(f64::NAN);
            assert!(
                (val - sym).abs() < 1e-12,
                "k_ij not symmetric at ({i}, {j}): {val} vs {sym}"
            );
            if i == j {
                assert!((val - 0.0).abs() < 1e-12, "diagonal k_ii != 0 at {i}");
            }
        }
    }
    assert_eq!(SPECIES_META.len(), N_SPECIES);
}

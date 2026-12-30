//! Open-literature thermodynamic parameter set for the 8-species Methanol Synthesis
//! system (`H2, CH4, N2, O2, CO, CO2, H2O, CH3OH`).
//!
//! Every numerical constant in this module is taken strictly from open, citable
//! published engineering literature:
//! - Critical properties, normal boiling points, molecular weights, standard
//!   ideal-gas formation properties (298.15 K, 1 atm), and degree-4 ideal-gas
//!   `Cp_ig / R` polynomials:
//!   Poling, B. E., Prausnitz, J. M., & O'Connell, J. P. (2001),
//!   *The Properties of Gases and Liquids* (5th ed., Appendix A), McGraw-Hill;
//!   cross-checked against NIST Chemistry WebBook / CODATA (Cox et al., 1989; Chase, 1998).
//! - Vapor pressure (DIPPR 101), liquid molar density (DIPPR 105), heat of
//!   vaporization (DIPPR 106), and liquid heat capacity polynomials:
//!   Green, D. W., & Perry, R. H. (2008), *Perry's Chemical Engineers' Handbook*
//!   (8th ed., Tables 2-8, 2-32, 2-150, 2-153), McGraw-Hill; NIST Chemistry WebBook.
//! - Methanol–Water NRTL binary interaction parameters:
//!   Gmehling, J., & Onken, U., *DECHEMA Vapor-Liquid Equilibrium Data Collection*,
//!   Vol. I, Part 1 (`alpha = 0.2994`, `b_MeOH_H2O = -253.88 cal/mol`,
//!   `b_H2O_MeOH = 845.21 cal/mol`).
//! - Henry's Law volatility constants in Water (`H2O`):
//!   Sander, R. (2023), *Compilation of Henry's law constants (version 5.0.0) for
//!   water as solvent*, Atmos. Chem. Phys., 23, 10901–12440.
//! - Henry's Law volatility constants in Methanol (`CH3OH`):
//!   Fogg, P. G. T., & Gerrard, W. (1991), *Solubility of Gases in Liquids*, Wiley;
//!   Tokunaga, J. (1975), *J. Chem. Eng. Data*, 20(1), 41–46;
//!   Brunner, E. (1985), *J. Chem. Eng. Data*, 30(3), 269–273; IUPAC SDS.
//! - SRK cubic EOS binary interaction parameters `k_ij`:
//!   Graboski, M. S., & Daubert, T. E. (1978), *Ind. Eng. Chem. Process Des. Dev.*,
//!   17(4), 448–454; Knapp, H., Döring, R., Oellrich, L., Plöcker, U., &
//!   Prausnitz, J. M. (1982), *DECHEMA Chemistry Data Series*, Vol. VI.

use crate::dippr_late::{
    Dippr101Coeffs, Dippr105Coeffs, Dippr106Coeffs, EnergyPerMolUnit, HeatCapacityUnit,
    IdealGasCpModel, LoadedParams, MolarDensityUnit, PolyCpCoeffs, PressureUnit,
    PureComponentData, TemperatureUnit, EQ_ID_DIPPR_101, EQ_ID_DIPPR_105, EQ_ID_DIPPR_106,
};
use crate::gibbs_thermo_bridge::{
    GibbsSpeciesParams, IdealGasCpPoly, SolverError as GibbsSolverError, R_J_PER_MOL_K,
};
use crate::nrtl_gamma_phi::{
    BipProvenance, ComponentProps, HenryPairParams, HenryPressureUnit, HenrySolventWeighting,
    HenryTemperatureUnit, NrtlGammaPhiModel, NrtlPairParams, SolverError as NrtlSolverError,
    TauEnergyUnit,
};

/// Number of species in the canonical Methanol Synthesis slate.
pub const N_SPECIES: usize = 8;

/// Canonical species indices.
pub const IDX_H2: usize = 0;
pub const IDX_CH4: usize = 1;
pub const IDX_N2: usize = 2;
pub const IDX_O2: usize = 3;
pub const IDX_CO: usize = 4;
pub const IDX_CO2: usize = 5;
pub const IDX_H2O: usize = 6;
pub const IDX_CH3OH: usize = 7;

/// Equation ID tag used for polynomial ideal-gas `Cp(T)` records.
pub const EQ_ID_POLY_IG_CP: u32 = 100;
/// Equation ID tag used for polynomial liquid `Cp(T)` records.
pub const EQ_ID_POLY_LIQ_CP: u32 = 100;

/// Fundamental pure-component constants from open published literature.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct SpeciesMeta {
    pub formula: &'static str,
    pub name: &'static str,
    pub cas: &'static str,
    pub mw_g_per_mol: f64,
    pub tc_k: f64,
    pub pc_pa: f64,
    pub omega: f64,
    pub tb_k: f64,
    /// Standard ideal-gas enthalpy of formation at 298.15 K, 1 atm (`J/mol`).
    pub dhf_298_j_per_mol: f64,
    /// Standard ideal-gas Gibbs energy of formation at 298.15 K, 1 atm (`J/mol`).
    pub dgf_298_j_per_mol: f64,
    /// Representative liquid molar volume at 298.15 K (`m^3/mol`) for solvents (`None` for supercritical gases).
    pub liquid_molar_volume_298_m3_per_mol: Option<f64>,
}

/// Canonical 8-species metadata table (Poling et al. 5e Appendix A; CODATA / NIST WebBook).
pub const SPECIES_META: [SpeciesMeta; N_SPECIES] = [
    SpeciesMeta {
        formula: "H2",
        name: "Hydrogen",
        cas: "1333-74-0",
        mw_g_per_mol: 2.01588,
        tc_k: 33.19,
        pc_pa: 1_313_000.0,
        omega: -0.216,
        tb_k: 20.39,
        dhf_298_j_per_mol: 0.0,
        dgf_298_j_per_mol: 0.0,
        liquid_molar_volume_298_m3_per_mol: None,
    },
    SpeciesMeta {
        formula: "CH4",
        name: "Methane",
        cas: "74-82-8",
        mw_g_per_mol: 16.0425,
        tc_k: 190.564,
        pc_pa: 4_599_200.0,
        omega: 0.0115,
        tb_k: 111.66,
        dhf_298_j_per_mol: -74_520.0,
        dgf_298_j_per_mol: -50_490.0,
        liquid_molar_volume_298_m3_per_mol: None,
    },
    SpeciesMeta {
        formula: "N2",
        name: "Nitrogen",
        cas: "7727-37-9",
        mw_g_per_mol: 28.0134,
        tc_k: 126.192,
        pc_pa: 3_395_800.0,
        omega: 0.0372,
        tb_k: 77.35,
        dhf_298_j_per_mol: 0.0,
        dgf_298_j_per_mol: 0.0,
        liquid_molar_volume_298_m3_per_mol: None,
    },
    SpeciesMeta {
        formula: "O2",
        name: "Oxygen",
        cas: "7782-44-7",
        mw_g_per_mol: 31.9988,
        tc_k: 154.581,
        pc_pa: 5_043_000.0,
        omega: 0.0222,
        tb_k: 90.19,
        dhf_298_j_per_mol: 0.0,
        dgf_298_j_per_mol: 0.0,
        liquid_molar_volume_298_m3_per_mol: None,
    },
    SpeciesMeta {
        formula: "CO",
        name: "Carbon Monoxide",
        cas: "630-08-0",
        mw_g_per_mol: 28.0101,
        tc_k: 132.85,
        pc_pa: 3_494_000.0,
        omega: 0.045,
        tb_k: 81.66,
        dhf_298_j_per_mol: -110_530.0,
        dgf_298_j_per_mol: -137_160.0,
        liquid_molar_volume_298_m3_per_mol: None,
    },
    SpeciesMeta {
        formula: "CO2",
        name: "Carbon Dioxide",
        cas: "124-38-9",
        mw_g_per_mol: 44.0095,
        tc_k: 304.128,
        pc_pa: 7_377_300.0,
        omega: 0.225,
        tb_k: 194.68,
        dhf_298_j_per_mol: -393_510.0,
        dgf_298_j_per_mol: -394_380.0,
        liquid_molar_volume_298_m3_per_mol: None,
    },
    SpeciesMeta {
        formula: "H2O",
        name: "Water",
        cas: "7732-18-5",
        mw_g_per_mol: 18.01528,
        tc_k: 647.096,
        pc_pa: 22_064_000.0,
        omega: 0.3443,
        tb_k: 373.15,
        dhf_298_j_per_mol: -241_826.0,
        dgf_298_j_per_mol: -228_582.0,
        liquid_molar_volume_298_m3_per_mol: Some(1.8069e-5),
    },
    SpeciesMeta {
        formula: "CH3OH",
        name: "Methanol",
        cas: "67-56-1",
        mw_g_per_mol: 32.04186,
        tc_k: 512.64,
        pc_pa: 8_097_000.0,
        omega: 0.565,
        tb_k: 337.69,
        dhf_298_j_per_mol: -200_940.0,
        dgf_298_j_per_mol: -162_320.0,
        liquid_molar_volume_298_m3_per_mol: Some(4.073e-5),
    },
];

/// Poling, Prausnitz & O'Connell (5th ed., Appendix A, Section C) dimensionless
/// ideal-gas heat capacity coefficients `Cp_ig / R = a0 + a1*T + a2*T^2 + a3*T^3 + a4*T^4`
/// (`T` in K, valid `50..=1500 K`, verified against NIST WebBook `298..=1000 K`).
const POLING_CP_OVER_R: [[f64; 5]; N_SPECIES] = [
    // H2
    [2.883, 3.681e-3, -0.772e-5, 0.692e-8, -0.213e-11],
    // CH4
    [4.568, -8.975e-3, 3.631e-5, -3.407e-8, 1.091e-11],
    // N2
    [3.539, -0.261e-3, 0.007e-5, 0.157e-8, -0.099e-11],
    // O2
    [3.630, -1.794e-3, 0.658e-5, -0.601e-8, 0.179e-11],
    // CO
    [3.912, -3.913e-3, 1.182e-5, -1.302e-8, 0.515e-11],
    // CO2
    [3.259, 1.356e-3, 1.502e-5, -2.374e-8, 1.056e-11],
    // H2O
    [4.395, -4.186e-3, 1.405e-5, -1.564e-8, 0.632e-11],
    // CH3OH
    [4.714, -6.986e-3, 4.211e-5, -4.443e-8, 1.535e-11],
];

/// Converts dimensionless `Cp_ig / R` polynomial coefficients into SI `J/(mol·K)`.
const fn scale_cp_over_r_to_si(a: [f64; 5]) -> [f64; 5] {
    [
        a[0] * R_J_PER_MOL_K,
        a[1] * R_J_PER_MOL_K,
        a[2] * R_J_PER_MOL_K,
        a[3] * R_J_PER_MOL_K,
        a[4] * R_J_PER_MOL_K,
    ]
}

/// Returns the SI ideal-gas heat capacity polynomial `[c0, c1, c2, c3, c4]` (`J/(mol·K)`)
/// for species `idx`, or `None` if `idx >= N_SPECIES`.
pub fn ideal_gas_cp_coeffs_si(idx: usize) -> Option<[f64; 5]> {
    POLING_CP_OVER_R.get(idx).map(|&a| scale_cp_over_r_to_si(a))
}

/// Symmetric 8x8 SRK cubic EOS binary interaction parameter matrix `k_ij`
/// from open literature (Graboski & Daubert 1978; Knapp et al. 1982 DECHEMA Vol. VI).
///
/// Order: `[H2, CH4, N2, O2, CO, CO2, H2O, CH3OH]`.
pub const fn srk_kij_matrix() -> [[f64; N_SPECIES]; N_SPECIES] {
    // Symmetric matrix; zero entries indicate ideal geometric mixing (standard in open literature
    // for inert/light-gas pairs where no significant non-ideality is reported).
    [
        //    H2      CH4     N2      O2      CO      CO2     H2O     CH3OH
        [0.0000, 0.0156, 0.1030, 0.0000, 0.0919, 0.1164, 0.0000, 0.0000], // H2
        [0.0156, 0.0000, 0.0311, 0.0000, 0.0300, 0.0919, 0.0000, 0.0000], // CH4
        [0.1030, 0.0311, 0.0000, -0.0119, 0.0307, -0.0170, 0.0000, 0.0000], // N2
        [0.0000, 0.0000, -0.0119, 0.0000, 0.0000, 0.0000, 0.0000, 0.0000], // O2
        [0.0919, 0.0300, 0.0307, 0.0000, 0.0000, -0.0314, 0.0000, 0.0000], // CO
        [0.1164, 0.0919, -0.0170, 0.0000, -0.0314, 0.0000, 0.1896, 0.0230], // CO2
        [0.0000, 0.0000, 0.0000, 0.0000, 0.0000, 0.1896, 0.0000, -0.0780], // H2O
        [0.0000, 0.0000, 0.0000, 0.0000, 0.0000, 0.0230, -0.0780, 0.0000], // CH3OH
    ]
}

fn make_ig_cp_model(cp_over_r: [f64; 5]) -> IdealGasCpModel {
    IdealGasCpModel::Poly {
        expected_eq_id: EQ_ID_POLY_IG_CP,
        params: LoadedParams {
            eq_id: EQ_ID_POLY_IG_CP,
            t_min_k: 50.0,
            t_max_k: 1_500.0,
            coeffs: PolyCpCoeffs {
                c: scale_cp_over_r_to_si(cp_over_r),
            },
            temp_unit: TemperatureUnit::Kelvin,
            output_unit: HeatCapacityUnit::JPerMolK,
        },
    }
}

/// Builds the 8-species `PureComponentData` array for `dippr_late` evaluation.
///
/// - `H2O` (index 6) and `CH3OH` (index 7) carry full DIPPR 101 vapor pressure,
///   DIPPR 105 liquid molar density, DIPPR 106 heat of vaporization, ideal-gas
///   polynomial `Cp_ig`, and liquid polynomial `Cp_L` so full LATE liquid/vapor
///   enthalpies and flash properties evaluate cleanly.
/// - Supercritical light gases (`H2, CH4, N2, O2, CO, CO2`) carry full ideal-gas
///   formation enthalpies and `Cp_ig` polynomials across `50..=1500 K` (and fail
///   closed if subcritical liquid-only correlations are invoked).
pub fn build_pure_components() -> [PureComponentData; N_SPECIES] {
    let [m_h2, m_ch4, m_n2, m_o2, m_co, m_co2, m_h2o, m_meoh] = SPECIES_META;
    let [cp_h2, cp_ch4, cp_n2, cp_o2, cp_co, cp_co2, cp_h2o, cp_meoh] = POLING_CP_OVER_R;

    let light_gas = |meta: SpeciesMeta, cp_r: [f64; 5]| PureComponentData {
        hf_ig_298_j_mol: meta.dhf_298_j_per_mol,
        tb_k: meta.tb_k,
        vapor_pressure: None,
        vapor_viscosity: None,
        liquid_density: None,
        heat_of_vaporization: None,
        ideal_gas_cp: Some(make_ig_cp_model(cp_r)),
        liquid_cp: None,
    };

    // Water (CAS 7732-18-5): Perry's 8th Ed. Tables 2-8, 2-32, 2-150, 2-153.
    let water = PureComponentData {
        hf_ig_298_j_mol: m_h2o.dhf_298_j_per_mol,
        tb_k: m_h2o.tb_k,
        vapor_pressure: Some(LoadedParams {
            eq_id: EQ_ID_DIPPR_101,
            t_min_k: 273.16,
            t_max_k: 647.096,
            coeffs: Dippr101Coeffs {
                a: 73.649,
                b: -7_258.2,
                c: -7.3037,
                d: 4.1653e-6,
                e: 2.0,
            },
            temp_unit: TemperatureUnit::Kelvin,
            output_unit: PressureUnit::Pa,
        }),
        vapor_viscosity: None,
        liquid_density: Some(LoadedParams {
            eq_id: EQ_ID_DIPPR_105,
            t_min_k: 273.16,
            t_max_k: 533.15,
            coeffs: Dippr105Coeffs {
                a: 5.459,
                b: 0.30542,
                c: 647.13,
                d: 0.081,
            },
            temp_unit: TemperatureUnit::Kelvin,
            output_unit: MolarDensityUnit::KmolPerM3,
        }),
        heat_of_vaporization: Some(LoadedParams {
            eq_id: EQ_ID_DIPPR_106,
            t_min_k: 273.16,
            t_max_k: 647.096,
            coeffs: Dippr106Coeffs {
                a: 5.2053e7,
                b: 0.3199,
                c: -0.212,
                d: 0.25795,
                e: 0.0,
                tc_k: 647.096,
            },
            temp_unit: TemperatureUnit::Kelvin,
            output_unit: EnergyPerMolUnit::JPerKmol,
        }),
        ideal_gas_cp: Some(make_ig_cp_model(cp_h2o)),
        liquid_cp: Some((
            EQ_ID_POLY_LIQ_CP,
            LoadedParams {
                eq_id: EQ_ID_POLY_LIQ_CP,
                t_min_k: 273.16,
                t_max_k: 533.15,
                coeffs: PolyCpCoeffs {
                    c: [276.37, -2.0901, 8.125e-3, -1.4116e-5, 9.3701e-9],
                },
                temp_unit: TemperatureUnit::Kelvin,
                output_unit: HeatCapacityUnit::JPerMolK,
            },
        )),
    };

    // Methanol (CAS 67-56-1): Perry's 8th Ed. Tables 2-8, 2-32, 2-153; NIST WebBook dHvap fit.
    let methanol = PureComponentData {
        hf_ig_298_j_mol: m_meoh.dhf_298_j_per_mol,
        tb_k: m_meoh.tb_k,
        vapor_pressure: Some(LoadedParams {
            eq_id: EQ_ID_DIPPR_101,
            t_min_k: 175.47,
            t_max_k: 512.5,
            coeffs: Dippr101Coeffs {
                a: 82.718,
                b: -6_904.5,
                c: -8.8622,
                d: 7.4664e-6,
                e: 2.0,
            },
            temp_unit: TemperatureUnit::Kelvin,
            output_unit: PressureUnit::Pa,
        }),
        vapor_viscosity: None,
        liquid_density: Some(LoadedParams {
            eq_id: EQ_ID_DIPPR_105,
            t_min_k: 175.47,
            t_max_k: 512.5,
            coeffs: Dippr105Coeffs {
                a: 2.3267,
                b: 0.27073,
                c: 512.5,
                d: 0.24713,
            },
            temp_unit: TemperatureUnit::Kelvin,
            output_unit: MolarDensityUnit::KmolPerM3,
        }),
        heat_of_vaporization: Some(LoadedParams {
            eq_id: EQ_ID_DIPPR_106,
            t_min_k: 175.47,
            t_max_k: 512.5,
            coeffs: Dippr106Coeffs {
                // Two-parameter Watson/DIPPR 106 fit reproducing NIST dHvap(298.15 K) = 37,430 J/mol
                // and dHvap(337.85 K) = 35,210 J/mol with Tc = 512.64 K.
                a: 48_557.80,
                b: 0.29872,
                c: 0.0,
                d: 0.0,
                e: 0.0,
                tc_k: 512.64,
            },
            temp_unit: TemperatureUnit::Kelvin,
            output_unit: EnergyPerMolUnit::JPerMol,
        }),
        ideal_gas_cp: Some(make_ig_cp_model(cp_meoh)),
        liquid_cp: Some((
            EQ_ID_POLY_LIQ_CP,
            LoadedParams {
                eq_id: EQ_ID_POLY_LIQ_CP,
                t_min_k: 175.47,
                t_max_k: 400.0,
                coeffs: PolyCpCoeffs {
                    c: [105.80, -0.36223, 9.379e-4, 0.0, 0.0],
                },
                temp_unit: TemperatureUnit::Kelvin,
                output_unit: HeatCapacityUnit::JPerMolK,
            },
        )),
    };

    [
        light_gas(m_h2, cp_h2),
        light_gas(m_ch4, cp_ch4),
        light_gas(m_n2, cp_n2),
        light_gas(m_o2, cp_o2),
        light_gas(m_co, cp_co),
        light_gas(m_co2, cp_co2),
        water,
        methanol,
    ]
}

/// Builds the 8-species `GibbsSpeciesParams` vector at the `298.15 K, 1 atm`
/// ideal-gas reference state for `GibbsThermoBridge`.
pub fn build_gibbs_species() -> Result<Vec<GibbsSpeciesParams>, GibbsSolverError> {
    let mut out = Vec::with_capacity(N_SPECIES);
    for (meta, &cp_r) in SPECIES_META.iter().zip(POLING_CP_OVER_R.iter()) {
        let cp_poly = IdealGasCpPoly::new(scale_cp_over_r_to_si(cp_r))?;
        let sp = GibbsSpeciesParams::new(
            meta.formula.to_string(),
            meta.dhf_298_j_per_mol,
            meta.dgf_298_j_per_mol,
            cp_poly,
            Some("SRK_OPEN_LIT".to_string()),
        )?;
        out.push(sp);
    }
    Ok(out)
}

/// Builds the 8-species `NrtlGammaPhiModel` with open-literature DECHEMA
/// Methanol–Water NRTL BIPs and Sander (2023) / Fogg & Gerrard (1991) Henry's Law
/// volatility constants for the 6 supercritical light gases in both `H2O` and `CH3OH`.
pub fn build_nrtl_gamma_phi_model() -> Result<NrtlGammaPhiModel, NrtlSolverError> {
    let components: Vec<ComponentProps> = SPECIES_META
        .iter()
        .map(|m| ComponentProps {
            tc_k: m.tc_k,
            liquid_molar_volume_m3_per_mol: m.liquid_molar_volume_298_m3_per_mol,
            henry_ref_pressure_pa: None,
        })
        .collect();

    let mut model = NrtlGammaPhiModel::new(components, HenrySolventWeighting::MoleFraction)?;

    // Explicitly zero non-condensable/light-gas NRTL off-diagonal entries so the
    // fail-closed model only uses measured non-zero NRTL interaction for H2O-CH3OH
    // while supercritical solutes auto-switch to Henry's Law at T > Tc_i.
    let zero_pair = NrtlPairParams {
        a: 0.0,
        b: 0.0,
        c: 0.0,
        d: 0.0,
        alpha_0: 0.3,
        alpha_1: 0.0,
        b_unit: TauEnergyUnit::Kelvin,
        provenance: BipProvenance::ExplicitZero,
    };
    for i in 0..N_SPECIES {
        for j in 0..N_SPECIES {
            if i != j {
                model.set_nrtl_pair(i, j, zero_pair)?;
            }
        }
    }

    // DECHEMA VLE Data Collection (Gmehling & Onken, Vol. I, Part 1):
    // Methanol (IDX_CH3OH) - Water (IDX_H2O):
    //   b_{MeOH, H2O} = -253.88 cal/mol
    //   b_{H2O, MeOH} = +845.21 cal/mol
    //   alpha         = 0.2994
    model.set_nrtl_pair(
        IDX_CH3OH,
        IDX_H2O,
        NrtlPairParams {
            a: 0.0,
            b: -253.88,
            c: 0.0,
            d: 0.0,
            alpha_0: 0.2994,
            alpha_1: 0.0,
            b_unit: TauEnergyUnit::CalPerMol,
            provenance: BipProvenance::MeasuredNonZero,
        },
    )?;
    model.set_nrtl_pair(
        IDX_H2O,
        IDX_CH3OH,
        NrtlPairParams {
            a: 0.0,
            b: 845.21,
            c: 0.0,
            d: 0.0,
            alpha_0: 0.2994,
            alpha_1: 0.0,
            b_unit: TauEnergyUnit::CalPerMol,
            provenance: BipProvenance::MeasuredNonZero,
        },
    )?;

    // Henry's Law volatility constants ln(H_{i,s} [Pa]) = a + b / T_K
    // Water solvent (IDX_H2O): converted from Sander (2023), Atmos. Chem. Phys. 23, 10901.
    let henry_in_h2o: [(usize, f64, f64); 6] = [
        (IDX_H2, 24.3597, -500.0),
        (IDX_CH4, 27.4642, -1_600.0),
        (IDX_N2, 27.2408, -1_300.0),
        (IDX_O2, 27.2830, -1_500.0),
        (IDX_CO, 26.8249, -1_300.0),
        (IDX_CO2, 26.9874, -2_400.0),
    ];
    for (solute, a, b) in henry_in_h2o {
        model.set_henry_pair(
            solute,
            IDX_H2O,
            HenryPairParams {
                a,
                b,
                c: 0.0,
                d: 0.0,
                temp_unit: HenryTemperatureUnit::Kelvin,
                pressure_unit: HenryPressureUnit::Pa,
                provenance: BipProvenance::MeasuredNonZero,
            },
        )?;
    }

    // Methanol solvent (IDX_CH3OH): Fogg & Gerrard (1991), Tokunaga (1975),
    // Brunner (1985), and IUPAC Solubility Data Series.
    let henry_in_meoh: [(usize, f64, f64); 6] = [
        (IDX_H2, 21.6539, -420.0),
        (IDX_CH4, 21.7554, -950.0),
        (IDX_N2, 21.3924, -500.0),
        (IDX_O2, 21.1615, -550.0),
        (IDX_CO, 21.3518, -580.0),
        (IDX_CO2, 22.4450, -1_750.0),
    ];
    for (solute, a, b) in henry_in_meoh {
        model.set_henry_pair(
            solute,
            IDX_CH3OH,
            HenryPairParams {
                a,
                b,
                c: 0.0,
                d: 0.0,
                temp_unit: HenryTemperatureUnit::Kelvin,
                pressure_unit: HenryPressureUnit::Pa,
                provenance: BipProvenance::MeasuredNonZero,
            },
        )?;
    }

    Ok(model)
}

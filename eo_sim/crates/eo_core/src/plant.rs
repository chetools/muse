//! Full 46-stream Methanol Synthesis plant on `eo_core` (Phase 2):
//! registry, scaled residual equations generic over `Scalar`, and the
//! sequential (flowsheet-order) reference solver that supplies the
//! base case `x^(0)` and the Layer 2/3 parity reference.
//!
//! Stream numbering, names, and section letters follow `STREAM_META`
//! in the verified plant model (`methanol-synthesis-plant`); the
//! sequential formulas are ported from its `explorer.rs` /
//! `explorer_model.py` Section A/B/C solvers and stream assembly, with
//! three balance-closure adaptations, each inactive or explicit at the
//! base case:
//!
//! - Inactive `max`/`min` floors in the sequential correlations
//!   (reformer water floor, ATR atom-balance floors, column feed
//!   floors) are dropped so the EO residuals are the same smooth
//!   functions the sequential solver evaluates.
//! - The T-402 feed water floor `max(0.06 * MeOH, H2O)` of the
//!   sequential model becomes an explicit registry variable `w_wash`
//!   (T-402 feed water make-up, kmol/h) entering the column unit, so
//!   every stream balance closes while the column feed composition and
//!   refined purity match the verified model.
//! - The T-402 column is the rigorous tray-level NRTL MESH block of
//!   Phase 3 (`eo_sim/DESIGN.md`): 60 stages (stage 1 total condenser,
//!   stage 40 feed, stage 60 reboiler) at the verified model's mean
//!   pressure 157.5 kPa, binary MeOH/H2O with the donor-recalibrated
//!   NRTL BIPs of `eo_physics::nrtl_gamma_meoh_h2o_t402` (P1 r3,
//!   2026-12-29; base distillate purity 0.999994827 at reflux ratio
//!   1.55, matching the donor column species/T/duty within the parity
//!   thresholds). The Murphree vapour efficiency was originally
//!   calibrated so the base purity matched the verified NRTL column
//!   (0.998511436) on the former shared BIPs. The verified explorer's 0.78 is
//!   an equilibrium-stage fraction in its McCabe-Thiele stepping, not
//!   a Murphree efficiency; the calibrated Murphree value is
//!   [`T402_MURPHREE_EFF`]. Stage variables carry owner `t402`.
//!
//! Species order is the plant order (H2, CO, CO2, CH4, N2, O2, H2O,
//! CH3OH); molar flows are kmol/h, temperature K, pressure kPa.
//!
//! Gate 2 coupled wiring: V-401/V-402 are the rigorous SRK TP flash
//! (`eo_physics::flash` via `crate::units::flash`, exported
//! `vapor_frac`), C-401..C-404 the real-gas SRK compressors
//! (`crate::units::compressor`; discharge temperatures of C-401,
//! C-403 and C-404 are EO equations replacing their temperature
//! pins, C-402 discharge is cooled to the 150 C ATR oxygen
//! specification and reported; the C-402 discharge cooler is
//! E-413), the specified-outlet-temperature exchangers (UI tags
//! E-401, E-402, E-404, E-405, E-407, E-410, E-412) the two-phase
//! enthalpy balances
//! (`eo_physics::hx`, duties in the sequential report), and T-401
//! the rigorous 12-stage MESH column (`crate::units::t401_mesh`,
//! reflux ratio 1.25, 185 kPa, bottoms fraction 0.9047 of crude
//! feed, condenser temperature floating). No shortcut or
//! interpolated unit-op stub remains in this module: the former
//! Antoine water-saturation separator, calibrated flash split
//! fractions and T-401 loss-fraction split are replaced by the
//! kernels above in both the sequential solver and the EO
//! residuals (kernel outputs enter residuals as cached values, so
//! Dual derivatives through those rows are the explicit-assignment
//! part only).
//!
//! Reactor wiring (r5): R-401, R-402 and R-403 are the verified
//! eo_physics reactors models in both the sequential solver and
//! the EO residuals, evaluated once per residual call and cached
//! across rows. The natural-gas feed splits 38 % to R-401 with all
//! steam (local steam-to-carbon 1.85 at base) and 62 % bypasses to
//! R-402 at 380 C, matching the locked reactor fixture basis; the
//! registry stream set is unchanged, so s05 is the R-401 feed and
//! the bypass enters the ATR balance directly from s03. R-403 runs
//! the analytical cooling-jacket mode at the locked fixture
//! space velocity (see [`R403_FIXTURE_FEED_KMOL_H`]) with coolant
//! at the pinned converter temperature T_s20. The promoted
//! reformer / ATR /
//! converter model parameters remain as calibration factors that
//! are exactly unity at their base values.
//!
//! Auxiliary units (2026-12-29, `crate::units::aux`): no unit is
//! left pin-only. MX-402 is adiabatic enthalpy-flash mixing
//! (EO `MixTemp` kernel row, replacing mass-weighted T), VLV-401
//! is an isenthalpic let-down flash (s25.T is an EO kernel row,
//! not a pin; the T-401 feed temperature is the predicted JT
//! outlet), and E-403A/E-403B are ONE coupled feed-effluent
//! exchanger (cold outlet s19.T specified, hot outlet s21.T an
//! EO kernel row, not a pin). MX-401, SP-401, drums V-403/V-404,
//! pumps P-401/P-402/P-403, column condenser/reboiler duties
//! E-408/E-409/E-410/E-411 and the E-413 oxygen aftercooler are
//! evaluated in the sequential report (`PlantSeqReport::aux`);
//! their stream T/P specifications are unchanged, so they move
//! no converged plant number. Kernel exchanger tags equal UI
//! tags keyed by stream pair (E-412 = syngas cooler s10 -> s11,
//! formerly untagged).

use crate::linalg::solve_dense;
use crate::registry::{Equation, Variable};
use crate::units::compressor::{
    evaluate_default, CompressorId, CompressorInlet, CompressorUnitResult,
};
use crate::units::flash::{flash_separator, StreamState as FlashStreamState};
use crate::units::t401_mesh::{
    solve_t401, solve_t401_reference, T401Arena, T401Result, T401Spec,
};
use crate::units::aux::{
    binary_liquid_cooler_duty_kw, column_condenser_duty_kw,
    column_vapour_enthalpy_j_mol,
    feed_effluent_hx, kettle_reboiler_duty, mixer_adiabatic,
    pump_liquid, reflux_drum, splitter, valve_letdown,
    DrumResult, FeedEffluentResult, MixerInlet, MixerResult, PumpResult,
    ValveResult, PUMP_ETA_DEFAULT,
};
use eo_physics::hx::{hx_specified_t_out, HxDuty};
use eo_physics::reactors::{
    solve_r401_eq, solve_r402_atr_eq, solve_r403_pfr, species_cp_j_mol_k,
    total_enthalpy_p_j_s, R403_BASE_GEOM,
};
use eo_physics::{
    antoine_psat_kpa, eta_kinetic_params, h_liq_meoh_h2o,
    h_vap_meoh_h2o, k_meoh_h2o_t402, nrtl_gamma_meoh_h2o_t402, Scalar, CH4, CO, CO2,
    CONVERTER_ALPHA_BASE, CONVERTER_EA_BASE_J_MOL, CONVERTER_K_REF_BASE, H2, H2O,
    MEOH, MW, N2, NC, O2, SPECIES,
};

/// Number of streams.
pub const N_STREAMS: usize = 46;
/// Variables per stream: F, z[8], T, P.
pub const VARS_PER_STREAM: usize = 11;
/// Stream variables total.
pub const N_STREAM_VARS: usize = N_STREAMS * VARS_PER_STREAM;
/// Unit-variable indices, after the stream variables.
pub const SC_RATIO: usize = N_STREAM_VARS;
pub const XI_SMR: usize = N_STREAM_VARS + 1;
pub const XI_WGS: usize = N_STREAM_VARS + 2;
pub const T_ATR: usize = N_STREAM_VARS + 3;
pub const XI_1: usize = N_STREAM_VARS + 4;
pub const XI_2: usize = N_STREAM_VARS + 5;
/// Flash vapour split fraction s_i index base (8 variables).
pub const SPLIT_BASE: usize = N_STREAM_VARS + 6;
pub const PHI: usize = N_STREAM_VARS + 14;
pub const T401_REFLUX_RATIO: usize = N_STREAM_VARS + 15;
pub const T401_BOILUP_RATIO: usize = N_STREAM_VARS + 16;
pub const REFLUX_RATIO: usize = N_STREAM_VARS + 17;
pub const W_WASH: usize = N_STREAM_VARS + 18;
/// T-402 stage count (stage 1 total condenser, stage 60 reboiler),
/// the verified explorer column's 60 stages.
pub const T402_STAGES: usize = 60;
/// T-402 feed stage, 0-based (stage 40 of 60, verified explorer).
pub const T402_FEED_STAGE: usize = 39;
/// T-402 mean stage pressure, kPa: the verified explorer evaluates
/// its NRTL VLE at the mean of top (145 kPa) and bottom (170 kPa).
pub const T402_P_KPA: f64 = 157.5;
/// T-402 Murphree vapour efficiency (dimensionless), originally
/// calibrated so the rigorous MESH block reproduced the verified
/// NRTL column base distillate purity 0.998511436 at reflux ratio
/// 1.55 on the former shared BIPs; on the donor-recalibrated T-402
/// BIPs (P1 r3) the same efficiency gives base purity 0.999994827,
/// matching the donor column.
pub const T402_MURPHREE_EFF: f64 = 0.793_086_85;
/// First T-402 stage variable index; per stage `x_meoh, T, L, V`.
pub const T402_STAGE_BASE: usize = N_STREAM_VARS + 19;
/// Variables per T-402 stage.
pub const VARS_PER_STAGE: usize = 4;
/// First model-parameter variable index (P0b). Model parameters
/// are appended after the stage block so every pre-existing
/// registry index is unchanged.
pub const MODEL_PARAM_BASE: usize = T402_STAGE_BASE + T402_STAGES * VARS_PER_STAGE;
/// Number of promoted model parameters (P0b): eight macroscopic
/// calibration parameters plus the three centered converter
/// kinetic parameters `k_ref`, `Ea`, and `alpha` defined in
/// `eo_physics`.
pub const N_MODEL_PARAMS: usize = 11;
/// Total registry variables: 506 stream + 19 unit + 240 stage +
/// 11 model parameters.
pub const N_VARS: usize = MODEL_PARAM_BASE + N_MODEL_PARAMS;
/// Registry index of the T-402 Murphree vapour efficiency
/// `E_MV` (dimensionless).
pub const PARAM_T402_MURPHREE_EFF: usize = MODEL_PARAM_BASE;
/// Registry index of the flash separator pressure drop
/// `delta_P_flash` (kPa) from converter outlet to separator
/// vapour.
pub const PARAM_FLASH_DELTA_P: usize = MODEL_PARAM_BASE + 1;
/// Registry index of the T-401 methanol loss fraction
/// `f_loss_T401` (dimensionless), the fraction of crude methanol
/// leaving in the T-401 light ends.
pub const PARAM_T401_MEOH_LOSS_FRAC: usize = MODEL_PARAM_BASE + 2;
/// Registry index of the T-402 wash-water factor `f_wash`
/// (dimensionless): feed water make-up per unit feed methanol,
/// before subtracting feed water already present.
pub const PARAM_T402_WASH_WATER_FRAC: usize = MODEL_PARAM_BASE + 3;
/// Registry index of the T-402 distillate recovery factor
/// `f_rec_T402` (dimensionless): distillate flow per unit feed
/// methanol flow.
pub const PARAM_T402_DISTILLATE_RECOVERY_FRAC: usize = MODEL_PARAM_BASE + 4;
/// Registry index of the primary reformer steam-reforming
/// conversion coefficient `c_SMR` (dimensionless) at the base
/// steam-to-carbon ratio.
pub const PARAM_SMR_CONVERSION_COEFF: usize = MODEL_PARAM_BASE + 5;
/// Registry index of the reformer water-gas-shift extent
/// fraction `f_WGS` (dimensionless), the shift extent per unit
/// steam-reforming extent.
pub const PARAM_WGS_EXTENT_FRAC: usize = MODEL_PARAM_BASE + 6;
/// Registry index of the ATR carbon-dioxide fraction base value
/// `f_CO2_ATR` (dimensionless), the fraction of oxidized carbon
/// leaving the ATR as carbon dioxide at base conditions.
pub const PARAM_ATR_CO2_FRAC: usize = MODEL_PARAM_BASE + 7;
/// Registry index of the converter kinetic reference rate ratio
/// `k_ref` (dimensionless) at `T_ref` (K).
pub const PARAM_CONVERTER_K_REF: usize = MODEL_PARAM_BASE + 8;
/// Registry index of the converter apparent activation energy
/// `Ea` (J/mol).
pub const PARAM_CONVERTER_EA: usize = MODEL_PARAM_BASE + 9;
/// Registry index of the converter approach exponent `alpha`
/// (dimensionless).
pub const PARAM_CONVERTER_ALPHA: usize = MODEL_PARAM_BASE + 10;

/// One promoted model parameter (P0b): a macroscopic calibration
/// constant of the verified model, promoted to a default-pinned
/// registry variable in group `model_parameter`, with hard bounds
/// `min` and `max` in the parameter's own units. A set or swap
/// value outside `[min, max]` is rejected, never clamped. At
/// `base` the equations reproduce the verified base case exactly.
/// No raw Antoine or NRTL coefficient is promoted; the kinetic
/// parameters stay coupled to the thermodynamic equilibrium
/// constant through `eo_physics::converter_rate_coefficients`.
#[derive(Clone, Copy, Debug)]
pub struct ModelParameter {
    pub id: &'static str,
    pub label: &'static str,
    pub unit: &'static str,
    pub scale: f64,
    pub span: f64,
    pub owner: &'static str,
    pub base: f64,
    pub min: f64,
    pub max: f64,
}

/// The promoted model parameters, in registry order starting at
/// [`MODEL_PARAM_BASE`]. Candidates named in the P0b brief that do
/// not exist in this model (compressor isentropic efficiencies,
/// exchanger approach temperatures, heat-loss factors) are
/// substituted by real macroscopic calibration constants that do
/// enter the equations: the T-401 methanol loss fraction, the
/// T-402 wash-water and distillate recovery factors, the reformer
/// conversion coefficient and shift extent fraction, and the ATR
/// carbon-dioxide fraction. The flash pressure drop is the
/// delta-P factor of the brief.
pub const MODEL_PARAMETERS: [ModelParameter; N_MODEL_PARAMS] = [
    ModelParameter {
        id: "model.t402_murphree_eff",
        label: "T-402 Murphree vapour efficiency E_MV (dimensionless)",
        unit: "dimensionless",
        scale: 0.1,
        span: 0.1,
        owner: "t402",
        base: T402_MURPHREE_EFF,
        min: 0.55,
        max: 0.98,
    },
    ModelParameter {
        id: "model.flash_delta_p_kpa",
        label: "Flash separator pressure drop delta_P_flash from converter outlet to separator vapour (kPa)",
        unit: "kPa",
        scale: 100.0,
        span: 100.0,
        owner: "flash",
        base: 150.0,
        min: 0.0,
        max: 400.0,
    },
    ModelParameter {
        id: "model.t401_meoh_loss_frac",
        label: "T-401 methanol loss fraction f_loss_T401 to light ends (dimensionless)",
        unit: "dimensionless",
        scale: 0.01,
        span: 0.01,
        owner: "t401",
        base: 0.015,
        min: 0.002,
        max: 0.05,
    },
    ModelParameter {
        id: "model.t402_wash_water_frac",
        label: "T-402 wash-water factor f_wash, feed water make-up per unit feed methanol before feed-water credit (dimensionless)",
        unit: "dimensionless",
        scale: 0.02,
        span: 0.03,
        owner: "t402",
        base: 0.06,
        min: 0.01,
        max: 0.12,
    },
    ModelParameter {
        id: "model.t402_distillate_recovery_frac",
        label: "T-402 distillate recovery factor f_rec_T402, distillate flow per unit feed methanol flow (dimensionless)",
        unit: "dimensionless",
        scale: 0.01,
        span: 0.005,
        owner: "t402",
        base: 0.9985,
        min: 0.98,
        max: 0.9995,
    },
    ModelParameter {
        id: "model.smr_conversion_coeff",
        label: "Primary reformer extent calibration coefficient c_SMR, unity-scaled at base 0.32 (dimensionless)",
        unit: "dimensionless",
        scale: 0.1,
        span: 0.1,
        owner: "reformer",
        base: 0.32,
        min: 0.20,
        max: 0.45,
    },
    ModelParameter {
        id: "model.wgs_extent_frac",
        label: "Reformer shift extent calibration fraction f_WGS, unity-scaled at base 0.25 (dimensionless)",
        unit: "dimensionless",
        scale: 0.1,
        span: 0.1,
        owner: "reformer",
        base: 0.25,
        min: 0.05,
        max: 0.45,
    },
    ModelParameter {
        id: "model.atr_co2_frac",
        label: "ATR approach calibration fraction f_CO2_ATR, unity-scaled at base 0.175 (dimensionless)",
        unit: "dimensionless",
        scale: 0.05,
        span: 0.05,
        owner: "atr",
        base: 0.175,
        min: 0.08,
        max: 0.30,
    },
    ModelParameter {
        id: "model.converter_k_ref",
        label: "Converter kinetic reference rate ratio k_ref at T_ref = 528.15 K (dimensionless)",
        unit: "dimensionless",
        scale: 5.0,
        span: 5.0,
        owner: "converter",
        base: CONVERTER_K_REF_BASE,
        min: 2.0,
        max: 40.0,
    },
    ModelParameter {
        id: "model.converter_ea",
        label: "Converter apparent activation energy Ea (J/mol); centered form, sets temperature slope, no effect at T_ref = 528.15 K",
        unit: "J/mol",
        scale: 50_000.0,
        span: 50_000.0,
        owner: "converter",
        base: CONVERTER_EA_BASE_J_MOL,
        min: 50_000.0,
        max: 350_000.0,
    },
    ModelParameter {
        id: "model.converter_alpha",
        label: "Converter approach exponent alpha scaling the logarithm of the forward rate ratio (dimensionless)",
        unit: "dimensionless",
        scale: 0.2,
        span: 0.2,
        owner: "converter",
        base: CONVERTER_ALPHA_BASE,
        min: 0.5,
        max: 1.5,
    },
];


/// Registry index of T-402 stage `j` (0-based) liquid methanol mole
/// fraction `x_j` (dimensionless).
pub fn stage_x_idx(j: usize) -> usize {
    T402_STAGE_BASE + j * VARS_PER_STAGE
}
/// Registry index of T-402 stage `j` temperature `T_j` (K).
pub fn stage_t_idx(j: usize) -> usize {
    T402_STAGE_BASE + j * VARS_PER_STAGE + 1
}
/// Registry index of T-402 stage `j` liquid flow `L_j` (kmol/h)
/// leaving the stage downward.
pub fn stage_l_idx(j: usize) -> usize {
    T402_STAGE_BASE + j * VARS_PER_STAGE + 2
}
/// Registry index of T-402 stage `j` vapour flow `V_j` (kmol/h)
/// leaving the stage upward.
pub fn stage_v_idx(j: usize) -> usize {
    T402_STAGE_BASE + j * VARS_PER_STAGE + 3
}

/// Registry index of stream `s` (0-based) total molar flow F (kmol/h).
pub fn f_idx(s: usize) -> usize {
    s * VARS_PER_STREAM
}
/// Registry index of stream `s` mole fraction of species `i`.
pub fn z_idx(s: usize, i: usize) -> usize {
    s * VARS_PER_STREAM + 1 + i
}
/// Registry index of stream `s` temperature T (K).
pub fn t_idx(s: usize) -> usize {
    s * VARS_PER_STREAM + 9
}
/// Registry index of stream `s` pressure P (kPa).
pub fn p_idx(s: usize) -> usize {
    s * VARS_PER_STREAM + 10
}
/// Registry index of flash vapour split fraction s_i.
pub fn s_idx(i: usize) -> usize {
    SPLIT_BASE + i
}
/// Stream identifier `s01`..`s46` for 0-based stream `s`.
pub fn stream_id(s: usize) -> String {
    format!("s{:02}", s + 1)
}

/// Stream metadata: label and section letter, `STREAM_META` order.
pub const STREAM_META: [(&str, &str); N_STREAMS] = [
    ("Natural gas feed", "A"),
    ("Compressed natural gas", "A"),
    ("Preheated natural gas", "A"),
    ("Reformer steam feed", "A"),
    ("Mixed reformer feed", "A"),
    ("Primary reformer effluent", "A"),
    ("Oxygen feed (suction)", "A"),
    ("Compressed oxygen to ATR", "A"),
    ("ATR effluent (hot syngas)", "A"),
    ("WHB cooled syngas", "A"),
    ("Cooled wet syngas", "A"),
    ("Separated syngas", "A"),
    ("Process condensate", "A"),
    ("CO2 make-up feed", "A"),
    ("Conditioned fresh syngas", "A"),
    ("Compressed fresh syngas", "B"),
    ("Cooled make-up syngas", "B"),
    ("Mixed loop gas", "B"),
    ("Preheated converter feed", "B"),
    ("Converter R-403 effluent", "B"),
    ("Partially cooled effluent", "B"),
    ("Cooled separator feed", "B"),
    ("Separator V-402 vapour", "B"),
    ("Crude methanol (HP)", "B"),
    ("Crude methanol (let-down)", "C"),
    ("Loop purge gas", "B"),
    ("Recycle gas (suction)", "B"),
    ("Compressed recycle gas", "B"),
    ("T-401 overhead vapour", "C"),
    ("T-401 condensed overhead", "C"),
    ("T-401 reflux (drum out)", "C"),
    ("Light ends to fuel", "C"),
    ("T-401 bottoms to reboiler", "C"),
    ("T-401 reboiler boilup", "C"),
    ("T-401 topping bottoms", "C"),
    ("T-402 overhead vapour", "C"),
    ("T-402 condensed distillate", "C"),
    ("T-402 reflux (drum out)", "C"),
    ("Refined methanol (warm)", "C"),
    ("T-402 bottoms to reboiler", "C"),
    ("T-402 reboiler boilup", "C"),
    ("Aqueous bottoms (hot)", "C"),
    ("Refined methanol product", "C"),
    ("Aqueous bottoms (pumped)", "C"),
    ("T-401 pumped reflux", "C"),
    ("T-402 pumped reflux", "C"),
];

/// Unit metadata: identifier, label, section letter.
pub const UNITS: [(&str, &str, &str); 18] = [
    ("ng-compressor", "Natural gas compressor", "A"),
    ("feed-preheater", "Feed preheater", "A"),
    ("reformer", "Primary reformer R-401", "A"),
    ("atr", "Autothermal reformer R-402", "A"),
    ("whb-cooler", "Waste-heat boiler and cooler", "A"),
    ("syngas-separator", "Syngas separator V-401", "A"),
    ("co2-mixer", "CO2 make-up mixer", "A"),
    ("syngas-compressor", "Fresh syngas compressor", "B"),
    ("loop-mixer", "Synthesis loop mixer", "B"),
    ("converter", "Methanol converter R-403", "B"),
    ("effluent-cooler", "Converter effluent cooler", "B"),
    ("flash", "Separator V-402 (flash)", "B"),
    ("purge-splitter", "Purge/recycle splitter", "B"),
    ("recycle-compressor", "Recycle gas compressor", "B"),
    ("letdown", "Crude let-down valve", "C"),
    ("t401", "Topping column T-401", "C"),
    ("t402", "Refining column T-402", "C"),
    ("product-cooler", "Refined methanol cooler", "C"),
];

fn species_name(i: usize) -> &'static str {
    match SPECIES.get(i) {
        Some(name) => name,
        None => "?",
    }
}

fn at<S: Scalar>(a: &[S; NC], i: usize) -> S {
    match a.get(i) {
        Some(v) => *v,
        None => S::c(0.0),
    }
}

fn set_at(a: &mut [f64; NC], i: usize, value: f64) {
    if let Some(slot) = a.get_mut(i) {
        *slot = value;
    }
}

fn mw(i: usize) -> f64 {
    match MW.get(i) {
        Some(v) => *v,
        None => 0.0,
    }
}

/// Build the registry at base values (scales from the base
/// magnitudes, so Newton steps are relative; spans are the practical
/// operating ranges of Phase 3, groups the lever classification:
/// feed-stream variables are `stream_input`, unit specifications
/// (including pinned stream temperature/pressure specifications and
/// the converter/flash temperatures) are `unit_lever`).
pub fn build_variables(base: &[f64]) -> Vec<Variable> {
    let base_at = |idx: usize| -> f64 {
        match base.get(idx) {
            Some(v) => *v,
            None => 0.0,
        }
    };
    let mut vars: Vec<Variable> = Vec::with_capacity(N_VARS);
    for s in 0..N_STREAMS {
        let (label, _section) = match STREAM_META.get(s) {
            Some(meta) => *meta,
            None => ("?", "?"),
        };
        let id = stream_id(s);
        vars.push(Variable {
            id: format!("{id}.F"),
            label: format!("{label} total molar flow F"),
            unit: "kmol/h".to_string(),
            scale: base_at(f_idx(s)).abs().max(10.0),
            span: (0.1 * base_at(f_idx(s)).abs()).max(10.0),
            group: "stream_input".to_string(),
            owner: id.clone(),
            value: base_at(f_idx(s)),
            pinned: false,
            base_value: 0.0,
            min_value: None,
            max_value: None,
        });
        for i in 0..NC {
            vars.push(Variable {
                id: format!("{id}.z.{}", species_name(i)),
                label: format!("{label} mole fraction z of {}", species_name(i)),
                unit: "dimensionless".to_string(),
                scale: 0.1,
                span: 0.05,
                group: "stream_input".to_string(),
                owner: id.clone(),
                value: base_at(z_idx(s, i)),
                pinned: false,
                base_value: 0.0,
                min_value: None,
                max_value: None,
            });
        }
        let feed_stream = matches!(s, 0 | 3 | 6 | 13);
        let tp_group = if feed_stream {
            "stream_input"
        } else {
            "unit_lever"
        };
        let t_span = if s == 19 { 30.0 } else { 20.0 };
        vars.push(Variable {
            id: format!("{id}.T"),
            label: format!("{label} temperature T"),
            unit: "K".to_string(),
            scale: 100.0,
            span: t_span,
            group: tp_group.to_string(),
            owner: id.clone(),
            value: base_at(t_idx(s)),
            pinned: false,
            base_value: 0.0,
            min_value: None,
            max_value: None,
        });
        vars.push(Variable {
            id: format!("{id}.P"),
            label: format!("{label} pressure P"),
            unit: "kPa".to_string(),
            scale: if base_at(p_idx(s)) > 1000.0 {
                1000.0
            } else {
                100.0
            },
            span: if base_at(p_idx(s)) > 1000.0 {
                1000.0
            } else {
                50.0
            },
            group: tp_group.to_string(),
            owner: id.clone(),
            value: base_at(p_idx(s)),
            pinned: false,
            base_value: 0.0,
            min_value: None,
            max_value: None,
        });
    }
    let unit_vars: [(&str, &str, &str, f64, f64, &str); 19] = [
        (
            "sc_ratio",
            "Steam-to-carbon molar ratio sc_ratio",
            "dimensionless",
            0.2,
            0.2,
            "reformer",
        ),
        (
            "xi_smr",
            "Reformer steam-reforming extent xi_smr of CH4 + H2O -> CO + 3 H2",
            "kmol/h",
            500.0,
            500.0,
            "reformer",
        ),
        (
            "xi_wgs",
            "Reformer water-gas-shift extent xi_wgs of CO + H2O -> CO2 + H2",
            "kmol/h",
            100.0,
            100.0,
            "reformer",
        ),
        (
            "t_atr",
            "ATR outlet temperature t_atr",
            "K",
            100.0,
            50.0,
            "atr",
        ),
        (
            "xi_1",
            "Converter extent xi_1 of CO + 2 H2 -> CH3OH",
            "kmol/h",
            2000.0,
            500.0,
            "converter",
        ),
        (
            "xi_2",
            "Converter extent xi_2 of CO2 + 3 H2 -> CH3OH + H2O",
            "kmol/h",
            200.0,
            200.0,
            "converter",
        ),
        (
            "s.H2",
            "Flash vapour split fraction s of H2",
            "dimensionless",
            0.1,
            0.1,
            "flash",
        ),
        (
            "s.CO",
            "Flash vapour split fraction s of CO",
            "dimensionless",
            0.1,
            0.1,
            "flash",
        ),
        (
            "s.CO2",
            "Flash vapour split fraction s of CO2",
            "dimensionless",
            0.1,
            0.1,
            "flash",
        ),
        (
            "s.CH4",
            "Flash vapour split fraction s of CH4",
            "dimensionless",
            0.1,
            0.1,
            "flash",
        ),
        (
            "s.N2",
            "Flash vapour split fraction s of N2",
            "dimensionless",
            0.1,
            0.1,
            "flash",
        ),
        (
            "s.O2",
            "Flash vapour split fraction s of O2",
            "dimensionless",
            0.1,
            0.1,
            "flash",
        ),
        (
            "s.H2O",
            "Flash vapour split fraction s of H2O",
            "dimensionless",
            0.1,
            0.1,
            "flash",
        ),
        (
            "s.CH3OH",
            "Flash vapour split fraction s of CH3OH",
            "dimensionless",
            0.1,
            0.1,
            "flash",
        ),
        (
            "phi",
            "Purge fraction phi of separator vapour",
            "dimensionless",
            0.05,
            0.05,
            "purge-splitter",
        ),
        (
            "t401_reflux_ratio",
            "T-401 reflux ratio (reflux per light-ends flow)",
            "dimensionless",
            0.5,
            0.5,
            "t401",
        ),
        (
            "t401_boilup_ratio",
            "T-401 boilup ratio (boilup per bottoms flow)",
            "dimensionless",
            0.05,
            0.05,
            "t401",
        ),
        (
            "reflux_ratio",
            "T-402 reflux ratio (reflux per distillate flow)",
            "dimensionless",
            1.0,
            1.0,
            "t402",
        ),
        (
            "w_wash",
            "T-402 feed water make-up w_wash",
            "kmol/h",
            100.0,
            50.0,
            "t402",
        ),
    ];
    for (k, (id, label, unit, scale, span, owner)) in unit_vars.iter().enumerate() {
        vars.push(Variable {
            id: id.to_string(),
            label: label.to_string(),
            unit: unit.to_string(),
            scale: *scale,
            span: *span,
            group: "unit_lever".to_string(),
            owner: owner.to_string(),
            value: base_at(N_STREAM_VARS + k),
            pinned: false,
            base_value: 0.0,
            min_value: None,
            max_value: None,
        });
    }
    // T-402 stage variables, owner `t402`.
    for j in 0..T402_STAGES {
        let stage = j + 1;
        let stage_vars: [(String, String, &str, f64, f64, usize); VARS_PER_STAGE] = [
            (
                format!("t402.stage{stage:02}.x_meoh"),
                format!("T-402 stage {stage} liquid methanol mole fraction x"),
                "dimensionless",
                0.1,
                0.1,
                stage_x_idx(j),
            ),
            (
                format!("t402.stage{stage:02}.T"),
                format!("T-402 stage {stage} temperature T"),
                "K",
                20.0,
                20.0,
                stage_t_idx(j),
            ),
            (
                format!("t402.stage{stage:02}.L"),
                format!("T-402 stage {stage} liquid flow L leaving downward"),
                "kmol/h",
                1000.0,
                1000.0,
                stage_l_idx(j),
            ),
            (
                format!("t402.stage{stage:02}.V"),
                format!("T-402 stage {stage} vapour flow V leaving upward"),
                "kmol/h",
                1000.0,
                1000.0,
                stage_v_idx(j),
            ),
        ];
        for (id, label, unit, scale, span, idx) in stage_vars {
            vars.push(Variable {
                id,
                label,
                unit: unit.to_string(),
                scale,
                span,
                group: "unit_lever".to_string(),
                owner: "t402".to_string(),
                value: base_at(idx),
                pinned: false,
                base_value: 0.0,
                min_value: None,
                max_value: None,
            });
        }
    }
    // Model parameters (P0b), group `model_parameter`, appended
    // after the stage block. Each carries its verified base value
    // and hard bounds; all are pinned at base (see
    // `base_pin_indices`), so DOF stays 0 with no new equations.
    for (k, param) in MODEL_PARAMETERS.iter().enumerate() {
        vars.push(Variable {
            id: param.id.to_string(),
            label: param.label.to_string(),
            unit: param.unit.to_string(),
            scale: param.scale,
            span: param.span,
            group: "model_parameter".to_string(),
            owner: param.owner.to_string(),
            value: base_at(MODEL_PARAM_BASE + k),
            pinned: false,
            base_value: param.base,
            min_value: Some(param.min),
            max_value: Some(param.max),
        });
    }
    // Verified base value of every non-parameter variable, from
    // the sequential base state this registry was built at.
    for (i, var) in vars.iter_mut().enumerate() {
        if var.group != "model_parameter" {
            var.base_value = base_at(i);
        }
    }
    vars
}

/// Base-case pinned variable indices: feed flows/compositions/
/// temperatures/pressures, unit specifications (steam-to-carbon ratio,
/// converter temperature and pressure, purge fraction, reflux ratios),
/// and the mapped stream temperature/pressure specifications of the
/// verified stream assembly. DOF is 0 against the equation registry.
pub fn base_pin_indices() -> Vec<usize> {
    let mut pins: Vec<usize> = Vec::new();
    // Feed streams: s01 natural gas (CH3OH auto-balance remainder),
    // s04 steam (flow from sc_ratio; H2O remainder), s07 oxygen
    // (O2 remainder), s14 CO2 make-up (CO2 remainder).
    let feed = |pins: &mut Vec<usize>, s: usize, remainder: usize, pin_flow: bool| {
        if pin_flow {
            pins.push(f_idx(s));
        }
        for i in 0..NC {
            if i != remainder {
                pins.push(z_idx(s, i));
            }
        }
        pins.push(t_idx(s));
        pins.push(p_idx(s));
    };
    feed(&mut pins, 0, MEOH, true);
    feed(&mut pins, 3, H2O, false);
    feed(&mut pins, 6, O2, true);
    feed(&mut pins, 13, CO2, true);
    pins.push(SC_RATIO);
    pins.push(PHI);
    pins.push(T401_REFLUX_RATIO);
    pins.push(REFLUX_RATIO);
    // Stream temperature/pressure specifications (0-based stream,
    // pin T, pin P); the rest follow from unit equations.
    let tp_specs: [(usize, bool, bool); 46] = [
        (0, false, false),   // s01 feed pins above
        (1, false, true),    // s02 T from C-401 compressor
        (2, true, true),     // s03
        (3, false, false),   // s04 feed pins above
        (4, true, true),     // s05
        (5, true, true),     // s06
        (6, false, false),   // s07 feed pins above
        (7, true, true),     // s08
        (8, false, true),    // s09 T from t_atr
        (9, true, true),     // s10
        (10, true, true),    // s11
        (11, true, true),    // s12
        (12, true, true),    // s13
        (13, false, false),  // s14 feed pins above
        (14, true, true),    // s15
        (15, false, false),  // s16 T from C-403, P from converter
        (16, true, false),   // s17
        (17, false, false),  // s18 MX-402 adiabatic-mix T, P from converter
        (18, true, false),   // s19
        (19, true, true),    // s20 converter T, P (plant inputs)
        (20, false, false),  // s21 T from E-403B feed-effluent kernel
        (21, true, false),   // s22
        (22, true, false),   // s23 flash T; P from converter
        (23, false, false),  // s24 = s23 T, P
        (24, false, true),   // s25 T from VLV-401 JT kernel, P pin
        (25, false, false),  // s26 purge T, P equations
        (26, false, false),  // s27 recycle T, P equations
        (27, false, false),  // s28 T from C-404 compressor
        (28, true, true),    // s29
        (29, true, true),    // s30
        (30, true, true),    // s31
        (31, true, true),    // s32
        (32, false, true),   // s33 T from T-401 MESH bottom
        (33, false, true),   // s34 T from T-401 MESH bottom
        (34, false, true),   // s35 T from T-401 MESH bottom
        (35, false, true),   // s36 T = T37 + 4 K
        (36, false, true),   // s37 T bubble point
        (37, false, true),   // s38 T = T37
        (38, false, true),   // s39 T = T37
        (39, false, true),   // s40 T = T42 - 4 K
        (40, false, true),   // s41 T = T42 + 4 K
        (41, false, true),   // s42 T bubble point
        (42, true, true),    // s43 product cooler outlet
        (43, false, true),   // s44 T = T42
        (44, true, true),    // s45
        (45, false, true),   // s46 T = T37
    ];
    for (s, pin_t, pin_p) in tp_specs {
        if pin_t {
            pins.push(t_idx(s));
        }
        if pin_p {
            pins.push(p_idx(s));
        }
    }
    // Model parameters (P0b) are default-pinned at their verified
    // base values; releasing one requires pinning a target in
    // exchange (inverse calibration), so DOF stays 0.
    for k in 0..N_MODEL_PARAMS {
        pins.push(MODEL_PARAM_BASE + k);
    }
    pins
}

/// One residual equation form. Stream indices are 0-based; `scale` is
/// the divisor making the residual dimensionless (component balances
/// divide by a tenth of the outlet stream base flow, so scaled
/// Jacobian entries are order one).
#[derive(Clone, Debug)]
pub enum EqKind {
    Summation { s: usize },
    /// F_out z_out,i - F_in z_in,i = 0.
    CopyComp { out: usize, inp: usize, i: usize, scale: f64 },
    /// F_out z_out,i - F_a z_a,i - F_b z_b,i = 0.
    MixComp { out: usize, a: usize, b: usize, i: usize, scale: f64 },
    /// F_out z_out,i - k F_in z_in,i = 0, k a registry variable
    /// (or 1 - k when `complement`).
    RatioComp {
        out: usize,
        inp: usize,
        i: usize,
        var: usize,
        complement: bool,
        scale: f64,
    },
    /// F_out z_out,i - k F_in z_in,i = 0, k constant.
    ConstRatioComp { out: usize, inp: usize, i: usize, k: f64, scale: f64 },
    /// F_s z_s,i = 0 (species absent).
    ZeroComp { s: usize, i: usize, scale: f64 },
    /// (T_a - T_b - offset) / 100 = 0, temperatures K.
    TempEq { a: usize, b: usize, offset: f64 },
    /// (P_a - P_b - offset) / scale = 0, pressures kPa.
    PressEq { a: usize, b: usize, offset: f64, scale: f64 },
    /// Flash separator pressure from the promoted pressure drop
    /// `delta_P_flash` (kPa, model parameter):
    /// `(P_s23 - P_s20 + delta_P_flash) / 100 = 0`, pressures kPa.
    FlashDeltaP,
    /// Loop-mixer MX-402 temperature: adiabatic enthalpy-flash
    /// mixing of s17 and s28 at s18 pressure (kernel row).
    MixTemp,
    /// Let-down valve VLV-401 outlet temperature s25.T:
    /// isenthalpic flash of s24 to s25 pressure (kernel row).
    ValveTemp,
    /// Feed-effluent exchanger E-403B hot outlet temperature
    /// s21.T: coupled balance with cold pass E-403A heating
    /// s18 to the s19 specification (kernel row).
    FeedEffluentTemp,
    /// Steam flow from the steam-to-carbon ratio.
    ScRatio,
    /// R-401 feed component: 38 % of s03 plus all of s04 steam.
    ReformerFeedComp { i: usize, scale: f64 },
    /// Reformer extents from the verified R-401 equilibrium model.
    XiSmr,
    XiWgs,
    /// Reformer effluent component balance with extents.
    ReformerComp { i: usize, scale: f64 },
    /// ATR outlet temperature from the verified R-402 model.
    Tatr,
    /// ATR effluent temperature equals t_atr.
    AtrStreamTemp,
    /// ATR effluent component from the verified R-402 model.
    AtrComp { i: usize, scale: f64 },
    /// V-401 separator vapour component from the rigorous SRK TP
    /// flash of the cooled wet syngas s11 at s12 T/P.
    SepVapComp { i: usize, scale: f64 },
    /// V-401 condensate component from the same flash.
    SepLiqComp { i: usize, scale: f64 },
    /// Compressor discharge temperature from the rigorous SRK
    /// compressor model: unit 0 = C-401 (s01 -> s02), 2 = C-403
    /// (s15 -> s16), 3 = C-404 (s27 -> s28). C-402 discharge is
    /// cooled to the ATR oxygen specification, so it carries no
    /// registry temperature equation.
    CompressorTemp { unit: usize },
    /// T-401 overhead (light ends s32) component from the rigorous
    /// 12-stage MESH column on the let-down crude s25.
    T401OverComp { i: usize, scale: f64 },
    /// T-401 bottoms (s35) component from the same MESH solve.
    T401BotComp { i: usize, scale: f64 },
    /// T-401 reflux (s31) component: condenser liquid L0 at the
    /// stage-0 liquid composition, from the same MESH solve.
    T401RefluxComp { i: usize, scale: f64 },
    /// T-401 boilup (s34) component: bottoms component scaled by
    /// the MESH boilup ratio V_last / B, from the same MESH solve.
    T401BoilupComp { i: usize, scale: f64 },
    /// Boilup-ratio definition: t401_boilup_ratio - F_s34 / F_s35.
    /// The ratio is calculated, not pinned: pinning it at the base
    /// sequential value breaks EO-vs-sequential parity off base,
    /// where the MESH boilup ratio moves.
    T401BoilupRatioDef,
    /// T-401 bottoms temperature (s33/s34/s35) from the MESH
    /// last-stage temperature, scaled by 100 K.
    /// Calculated, not pinned at the base value (same parity
    /// reason as the boilup ratio).
    T401BottomTemp { s: usize },
    /// Converter component balance from the verified R-403 PFR.
    ConverterComp { i: usize, scale: f64 },
    /// Converter extent definition j (1 or 2) from the R-403 outlet.
    ConverterEq { j: usize },
    /// Flash vapour component from the split fraction.
    FlashVapComp { i: usize, scale: f64 },
    /// Flash liquid component balance.
    FlashLiqComp { i: usize, scale: f64 },
    /// Split-fraction definition: s_i minus the rigorous SRK TP
    /// flash vapour split of species i for the separator feed s22
    /// at s23 T/P.
    SplitDef { i: usize },
    /// T-402 feed water make-up definition.
    WashWater,
    /// T-402 distillate flow specification.
    DistFlow,
    /// T-402 MESH stage residual: stage `j` (0-based), row 0 total
    /// balance, 1 methanol balance, 2 bubble-point summation
    /// `K_MeOH x + K_H2O (1-x) - 1`, 3 enthalpy balance (interior
    /// stages), condenser vapour specification `V_1 = 0` (stage 1),
    /// or bottoms coupling `L_60 - F_s42` (stage 60). Evaluated from
    /// the cached stage block, see [`stage_block_residuals`].
    Stage { j: usize, row: usize },
    /// T-402 condenser liquid composition equals distillate
    /// composition: `x_1 - z_s39,CH3OH = 0`.
    StageX0Distillate,
    /// T-402 condenser liquid flow equals reflux stream flow:
    /// `L_1 - F_s38 = 0`.
    StageL0Reflux,
    /// T-402 bottoms composition equals reboiler liquid composition:
    /// `z_s42,CH3OH - x_60 = 0`.
    StageBottomsComp,
    /// T-402 boilup stream flow equals reboiler vapour flow:
    /// `F_s41 - V_60 = 0`.
    BoilupFlow,
    /// T-402 boilup composition equals bottoms composition:
    /// `z_s41,CH3OH - x_60 = 0`.
    BoilupCompZ,
    /// Bubble-point temperature of a binary MeOH/H2O stream:
    /// T_s - T_bubble(z_s,CH3OH, p_kpa) = 0.
    BubbleTemp { s: usize, z_stream: usize, p_kpa: f64 },
}

struct EqBuilder {
    eqs: Vec<Equation>,
    kinds: Vec<EqKind>,
    base: Vec<f64>,
}

impl EqBuilder {
    fn push(&mut self, id: String, unit: &str, vars: Vec<usize>, kind: EqKind) {
        let scale = match &kind {
            EqKind::CopyComp { scale, .. }
            | EqKind::MixComp { scale, .. }
            | EqKind::RatioComp { scale, .. }
            | EqKind::ConstRatioComp { scale, .. }
            | EqKind::ZeroComp { scale, .. }
            | EqKind::PressEq { scale, .. }
            | EqKind::ReformerFeedComp { scale, .. }
            | EqKind::ReformerComp { scale, .. }
            | EqKind::AtrComp { scale, .. }
            | EqKind::SepVapComp { scale, .. }
            | EqKind::SepLiqComp { scale, .. }
            | EqKind::T401OverComp { scale, .. }
            | EqKind::T401BotComp { scale, .. }
            | EqKind::T401RefluxComp { scale, .. }
            | EqKind::T401BoilupComp { scale, .. }
            | EqKind::ConverterComp { scale, .. }
            | EqKind::FlashVapComp { scale, .. }
            | EqKind::FlashLiqComp { scale, .. } => *scale,
            _ => 1.0,
        };
        self.eqs.push(Equation {
            id,
            unit: unit.to_string(),
            vars,
            scale,
        });
        self.kinds.push(kind);
    }

    fn comp_scale(&self, out: usize) -> f64 {
        let flow = match self.base.get(f_idx(out)) {
            Some(v) => v.abs(),
            None => 0.0,
        };
        (0.1 * flow).max(10.0)
    }

    fn summation(&mut self, s: usize) {
        self.push(
            format!("summation.{}", stream_id(s)),
            "summation",
            (0..NC).map(|i| z_idx(s, i)).collect(),
            EqKind::Summation { s },
        );
    }

    fn copy_comp(&mut self, unit: &str, out: usize, inp: usize) {
        for i in 0..NC {
            let scale = self.comp_scale(out);
            self.push(
                format!("{unit}.{}.balance.{}", stream_id(out), species_name(i)),
                unit,
                vec![f_idx(out), z_idx(out, i), f_idx(inp), z_idx(inp, i)],
                EqKind::CopyComp { out, inp, i, scale },
            );
        }
    }

    fn mix_comp(&mut self, unit: &str, out: usize, a: usize, b: usize) {
        for i in 0..NC {
            let scale = self.comp_scale(out);
            self.push(
                format!("{unit}.{}.balance.{}", stream_id(out), species_name(i)),
                unit,
                vec![
                    f_idx(out),
                    z_idx(out, i),
                    f_idx(a),
                    z_idx(a, i),
                    f_idx(b),
                    z_idx(b, i),
                ],
                EqKind::MixComp { out, a, b, i, scale },
            );
        }
    }

    fn ratio_comp(
        &mut self,
        unit: &str,
        out: usize,
        inp: usize,
        var: usize,
        complement: bool,
    ) {
        for i in 0..NC {
            let scale = self.comp_scale(out);
            self.push(
                format!("{unit}.{}.balance.{}", stream_id(out), species_name(i)),
                unit,
                vec![f_idx(out), z_idx(out, i), var, f_idx(inp), z_idx(inp, i)],
                EqKind::RatioComp { out, inp, i, var, complement, scale },
            );
        }
    }

    fn temp_eq(&mut self, unit: &str, a: usize, b: usize, offset: f64) {
        self.push(
            format!("{unit}.{}.temperature", stream_id(a)),
            unit,
            vec![t_idx(a), t_idx(b)],
            EqKind::TempEq { a, b, offset },
        );
    }

    fn press_eq(&mut self, unit: &str, a: usize, b: usize, offset: f64) {
        let scale = if offset.abs() > 500.0 { 1000.0 } else { 100.0 };
        self.push(
            format!("{unit}.{}.pressure", stream_id(a)),
            unit,
            vec![p_idx(a), p_idx(b)],
            EqKind::PressEq { a, b, offset, scale },
        );
    }
}

/// Build the equation registry and residual forms at base values.
/// Equation count equals variables minus base pins (DOF 0).
///
/// Registry variable indices touched by T-402 stage `j` (0-based)
/// MESH row `row` (0 total, 1 methanol, 2 bubble point, 3 enthalpy
/// or end specification). The Murphree vapour leaving stage j
/// depends on the equilibrium vapour of every stage at and below j
/// (decaying by (1 - efficiency) per stage), so balance and
/// enthalpy rows touch x/T of stages j..60; the bubble row is local.
pub fn stage_row_vars(j: usize, row: usize) -> Vec<usize> {
    if row == 2 {
        return vec![stage_x_idx(j), stage_t_idx(j)];
    }
    if row == 3 && j == 0 {
        return vec![stage_v_idx(0)];
    }
    if row == 3 && j == T402_STAGES - 1 {
        return vec![stage_l_idx(j), f_idx(41)];
    }
    let mut vars: Vec<usize> = Vec::new();
    if j > 0 {
        vars.push(stage_l_idx(j - 1));
        vars.push(stage_x_idx(j - 1));
        vars.push(stage_t_idx(j - 1));
    }
    if j + 1 < T402_STAGES {
        vars.push(stage_v_idx(j + 1));
    }
    for k in j..T402_STAGES {
        vars.push(stage_x_idx(k));
        vars.push(stage_t_idx(k));
    }
    vars.push(stage_l_idx(j));
    vars.push(stage_v_idx(j));
    // The Murphree vapour composition in every balance and
    // enthalpy row depends on the promoted efficiency `E_MV`
    // (dimensionless, model parameter). The bubble row and the
    // two end specifications returned above do not.
    vars.push(PARAM_T402_MURPHREE_EFF);
    if j == 0 {
        vars.push(f_idx(38));
    }
    if j == T402_FEED_STAGE {
        vars.push(f_idx(34));
        vars.push(z_idx(34, MEOH));
        vars.push(W_WASH);
    }
    vars
}

pub fn build_equations(base: &[f64]) -> (Vec<Equation>, Vec<EqKind>) {
    let mut b = EqBuilder {
        eqs: Vec::new(),
        kinds: Vec::new(),
        base: base.to_vec(),
    };
    for s in 0..N_STREAMS {
        b.summation(s);
    }
    // Section A.
    b.copy_comp("ng-compressor", 1, 0); // s02 = s01
    {
        let mut vars = vec![t_idx(1), f_idx(0), t_idx(0), p_idx(0), p_idx(1)];
        for k in 0..NC { vars.push(z_idx(0, k)); }
        b.push("ng-compressor.s02.temperature".to_string(), "ng-compressor", vars,
               EqKind::CompressorTemp { unit: 0 });
    }
    b.copy_comp("feed-preheater", 2, 1); // s03 = s02
    // Steam flow from sc_ratio (s04 composition pinned, H2O remainder).
    b.push(
        "reformer.steam_flow".to_string(),
        "reformer",
        vec![f_idx(3), z_idx(3, H2O), SC_RATIO, f_idx(2), z_idx(2, CH4)],
        EqKind::ScRatio,
    );
    // s05 R-401 feed: 38 % of the preheated natural gas s03 plus all
    // steam s04; the remaining 62 % bypasses to R-402 (fixture basis).
    for i in 0..NC {
        let scale = b.comp_scale(4);
        b.push(
            format!("reformer.{}.balance.{}", stream_id(4), species_name(i)),
            "reformer",
            vec![f_idx(4), z_idx(4, i), f_idx(2), z_idx(2, i), f_idx(3), z_idx(3, i)],
            EqKind::ReformerFeedComp { i, scale },
        );
    }
    {
        let mut vars = vec![XI_SMR, f_idx(4), t_idx(4), t_idx(5), p_idx(5), PARAM_SMR_CONVERSION_COEFF];
        for k in 0..NC { vars.push(z_idx(4, k)); }
        b.push("reformer.xi_smr".to_string(), "reformer", vars, EqKind::XiSmr);
    }
    {
        let mut vars = vec![XI_WGS, f_idx(4), t_idx(4), t_idx(5), p_idx(5), PARAM_WGS_EXTENT_FRAC];
        for k in 0..NC { vars.push(z_idx(4, k)); }
        b.push("reformer.xi_wgs".to_string(), "reformer", vars, EqKind::XiWgs);
    }
    for i in 0..NC {
        let scale = b.comp_scale(5);
        let mut vars = vec![f_idx(5), z_idx(5, i), f_idx(4), z_idx(4, i)];
        // Stoichiometric incidence: SMR touches CH4/H2O/CO/H2, WGS
        // touches CO/H2O/CO2/H2.
        if [H2, CO, CH4, H2O].contains(&i) {
            vars.push(XI_SMR);
        }
        if [H2, CO, CO2, H2O].contains(&i) {
            vars.push(XI_WGS);
        }
        b.push(
            format!("reformer.s06.balance.{}", species_name(i)),
            "reformer",
            vars,
            EqKind::ReformerComp { i, scale },
        );
    }
    b.copy_comp("atr", 7, 6); // s08 = s07 (oxygen compression)
    // R-402 feed: R-401 effluent s06 + 62 % bypass of s03 + oxygen
    // s08, enthalpy-mixed; outlet temperature and composition from
    // the verified adiabatic equilibrium model.
    let atr_feed_vars = |head: Vec<usize>| -> Vec<usize> {
        let mut vars = head;
        for stream in [5usize, 2, 7] {
            vars.push(f_idx(stream));
            vars.push(t_idx(stream));
            for k in 0..NC { vars.push(z_idx(stream, k)); }
        }
        vars.push(p_idx(8));
        vars.push(PARAM_ATR_CO2_FRAC);
        vars
    };
    b.push(
        "atr.t_atr".to_string(),
        "atr",
        atr_feed_vars(vec![T_ATR]),
        EqKind::Tatr,
    );
    b.push(
        "atr.s09.temperature".to_string(),
        "atr",
        vec![t_idx(8), T_ATR],
        EqKind::AtrStreamTemp,
    );
    for i in 0..NC {
        let scale = b.comp_scale(8);
        b.push(
            format!("atr.s09.balance.{}", species_name(i)),
            "atr",
            atr_feed_vars(vec![f_idx(8), z_idx(8, i)]),
            EqKind::AtrComp { i, scale },
        );
    }
    b.copy_comp("whb-cooler", 9, 8); // s10 = s09
    b.copy_comp("whb-cooler", 10, 9); // s11 = s10
    // Separator V-401: rigorous SRK TP flash of s11 at s12 T/P;
    // vapour s12 and condensate s13 component flows are the flash
    // phase flows.
    for i in 0..NC {
        let scale = b.comp_scale(11);
        let mut vars = vec![f_idx(11), z_idx(11, i), f_idx(10), t_idx(11), p_idx(11)];
        for k in 0..NC { vars.push(z_idx(10, k)); }
        b.push(
            format!("syngas-separator.s12.balance.{}", species_name(i)),
            "syngas-separator",
            vars,
            EqKind::SepVapComp { i, scale },
        );
    }
    for i in 0..NC {
        let scale = b.comp_scale(12);
        let mut vars = vec![f_idx(12), z_idx(12, i), f_idx(10), t_idx(11), p_idx(11)];
        for k in 0..NC { vars.push(z_idx(10, k)); }
        b.push(
            format!("syngas-separator.s13.balance.{}", species_name(i)),
            "syngas-separator",
            vars,
            EqKind::SepLiqComp { i, scale },
        );
    }
    b.mix_comp("co2-mixer", 14, 11, 13); // s15 = s12 + s14
    // Section B.
    b.copy_comp("syngas-compressor", 15, 14); // s16 = s15
    b.press_eq("syngas-compressor", 15, 19, 350.0);
    {
        let mut vars = vec![t_idx(15), f_idx(14), t_idx(14), p_idx(14), p_idx(15)];
        for k in 0..NC { vars.push(z_idx(14, k)); }
        b.push("syngas-compressor.s16.temperature".to_string(), "syngas-compressor", vars,
               EqKind::CompressorTemp { unit: 2 });
    }
    b.copy_comp("syngas-compressor", 16, 15); // s17 = s16
    b.press_eq("syngas-compressor", 16, 19, 250.0);
    b.mix_comp("loop-mixer", 17, 16, 27); // s18 = s17 + s28
    {
        let mut vars = vec![t_idx(17), t_idx(16), t_idx(27), p_idx(16), p_idx(27), p_idx(17)];
        for s in [16usize, 27, 17] {
            vars.push(f_idx(s));
            for i in 0..NC {
                vars.push(z_idx(s, i));
            }
        }
        b.push(
            "loop-mixer.s18.temperature".to_string(),
            "loop-mixer",
            vars,
            EqKind::MixTemp,
        );
    }
    b.press_eq("loop-mixer", 17, 19, 200.0);
    b.copy_comp("loop-mixer", 18, 17); // s19 = s18
    b.press_eq("loop-mixer", 18, 19, 150.0);
    // Converter s19 -> s20: verified R-403 cooling-jacket PFR.
    let conv_feed_vars = |head: Vec<usize>| -> Vec<usize> {
        let mut vars = head;
        vars.push(f_idx(18));
        for k in 0..NC { vars.push(z_idx(18, k)); }
        vars.push(t_idx(18));
        vars.push(t_idx(19));
        vars.push(p_idx(19));
        vars.push(PARAM_CONVERTER_K_REF);
        vars.push(PARAM_CONVERTER_EA);
        vars.push(PARAM_CONVERTER_ALPHA);
        vars
    };
    for i in 0..NC {
        let scale = b.comp_scale(19);
        b.push(
            format!("converter.s20.balance.{}", species_name(i)),
            "converter",
            conv_feed_vars(vec![f_idx(19), z_idx(19, i)]),
            EqKind::ConverterComp { i, scale },
        );
    }
    for j in 1..=2usize {
        b.push(
            format!("converter.equilibrium.{j}"),
            "converter",
            conv_feed_vars(vec![XI_1, XI_2]),
            EqKind::ConverterEq { j },
        );
    }
    b.copy_comp("effluent-cooler", 20, 19); // s21 = s20
    {
        // E-403A/E-403B one exchanger: cold s18 -> s19 spec,
        // hot s20 -> s21 predicted.
        let mut vars = vec![
            t_idx(20), t_idx(17), t_idx(18), t_idx(19),
            p_idx(18), p_idx(19), f_idx(17), f_idx(19),
        ];
        for k in 0..NC {
            vars.push(z_idx(17, k));
            vars.push(z_idx(19, k));
        }
        b.push(
            "effluent-cooler.s21.temperature".to_string(),
            "effluent-cooler",
            vars,
            EqKind::FeedEffluentTemp,
        );
    }
    b.press_eq("effluent-cooler", 20, 19, -50.0);
    b.copy_comp("effluent-cooler", 21, 20); // s22 = s21
    b.press_eq("effluent-cooler", 21, 19, -100.0);
    // Flash s22 -> s23 vapour + s24 liquid.
    b.push(
        "flash.s23.pressure".to_string(),
        "flash",
        vec![p_idx(22), p_idx(19), PARAM_FLASH_DELTA_P],
        EqKind::FlashDeltaP,
    );
    for i in 0..NC {
        let scale = b.comp_scale(22);
        b.push(
            format!("flash.s23.balance.{}", species_name(i)),
            "flash",
            vec![f_idx(22), z_idx(22, i), s_idx(i), f_idx(21), z_idx(21, i)],
            EqKind::FlashVapComp { i, scale },
        );
    }
    for i in 0..NC {
        let scale = b.comp_scale(23);
        b.push(
            format!("flash.s24.balance.{}", species_name(i)),
            "flash",
            vec![
                f_idx(23),
                z_idx(23, i),
                f_idx(21),
                z_idx(21, i),
                f_idx(22),
                z_idx(22, i),
            ],
            EqKind::FlashLiqComp { i, scale },
        );
    }
    for i in 0..NC {
        b.push(
            format!("flash.split_fraction.{}", species_name(i)),
            "flash",
            {
                let mut vars = vec![s_idx(i), t_idx(22), p_idx(22), f_idx(21)];
                for k in 0..NC { vars.push(z_idx(21, k)); }
                vars
            },
            EqKind::SplitDef { i },
        );
    }
    b.temp_eq("flash", 23, 22, 0.0);
    b.press_eq("flash", 23, 22, 0.0);
    b.copy_comp("letdown", 24, 23); // s25 = s24
    {
        let mut vars = vec![t_idx(24), t_idx(23), p_idx(23), p_idx(24), f_idx(23)];
        for k in 0..NC { vars.push(z_idx(23, k)); }
        b.push(
            "letdown.s25.temperature".to_string(),
            "letdown",
            vars,
            EqKind::ValveTemp,
        );
    }
    // Purge/recycle splitter on s23.
    b.ratio_comp("purge-splitter", 25, 22, PHI, false); // s26 = phi s23
    b.temp_eq("purge-splitter", 25, 22, 0.0);
    b.press_eq("purge-splitter", 25, 19, -200.0);
    b.ratio_comp("purge-splitter", 26, 22, PHI, true); // s27 = (1-phi) s23
    b.temp_eq("purge-splitter", 26, 22, 0.0);
    b.press_eq("purge-splitter", 26, 19, -200.0);
    b.copy_comp("recycle-compressor", 27, 26); // s28 = s27
    b.press_eq("recycle-compressor", 27, 19, 300.0);
    {
        let mut vars = vec![t_idx(27), f_idx(26), t_idx(26), p_idx(26), p_idx(27)];
        for k in 0..NC { vars.push(z_idx(26, k)); }
        b.push("recycle-compressor.s28.temperature".to_string(), "recycle-compressor", vars,
               EqKind::CompressorTemp { unit: 3 });
    }
    // Section C: T-401 topping, rigorous 12-stage MESH column on
    // the let-down crude s25 (reflux ratio registry variable,
    // condenser temperature s30.T, pressure s35.P). Light ends s32
    // and bottoms s35 component flows are the MESH products.
    for i in 0..NC {
        let scale = b.comp_scale(31);
        let mut vars = vec![f_idx(31), z_idx(31, i), f_idx(24), T401_REFLUX_RATIO, t_idx(29), p_idx(34)];
        for k in 0..NC { vars.push(z_idx(24, k)); }
        b.push(
            format!("t401.s32.balance.{}", species_name(i)),
            "t401",
            vars,
            EqKind::T401OverComp { i, scale },
        );
    }
    for i in 0..NC {
        let scale = b.comp_scale(30);
        let mut vars = vec![f_idx(30), z_idx(30, i), f_idx(24), T401_REFLUX_RATIO, t_idx(29), p_idx(34)];
        for k in 0..NC { vars.push(z_idx(24, k)); }
        b.push(
            format!("t401.s31.balance.{}", species_name(i)),
            "t401",
            vars,
            EqKind::T401RefluxComp { i, scale },
        );
    }
    b.mix_comp("t401", 28, 30, 31); // s29 overhead = reflux + light ends
    b.copy_comp("t401", 29, 28); // s30 condensed overhead
    b.copy_comp("t401", 44, 30); // s45 pumped reflux
    for i in 0..NC {
        let scale = b.comp_scale(34);
        let mut vars = vec![f_idx(34), z_idx(34, i), f_idx(24), T401_REFLUX_RATIO, t_idx(29), p_idx(34)];
        for k in 0..NC { vars.push(z_idx(24, k)); }
        b.push(
            format!("t401.s35.balance.{}", species_name(i)),
            "t401",
            vars,
            EqKind::T401BotComp { i, scale },
        );
    }
    for i in 0..NC {
        let scale = b.comp_scale(33);
        let mut vars = vec![f_idx(33), z_idx(33, i), f_idx(24), T401_REFLUX_RATIO, t_idx(29), p_idx(34)];
        for k in 0..NC { vars.push(z_idx(24, k)); }
        b.push(
            format!("t401.s34.balance.{}", species_name(i)),
            "t401",
            vars,
            EqKind::T401BoilupComp { i, scale },
        );
    }
    for s_idx in [32usize, 33, 34] {
        let mut vars = vec![t_idx(s_idx), f_idx(24), T401_REFLUX_RATIO, t_idx(29), p_idx(34)];
        for k in 0..NC { vars.push(z_idx(24, k)); }
        b.push(
            format!("t401.s{:02}.temperature", s_idx + 1),
            "t401",
            vars,
            EqKind::T401BottomTemp { s: s_idx },
        );
    }
    b.push(
        "t401.boilup_ratio".to_string(),
        "t401",
        vec![T401_BOILUP_RATIO, f_idx(33), f_idx(34)],
        EqKind::T401BoilupRatioDef,
    );
    b.mix_comp("t401", 32, 33, 34); // s33 bottoms to reboiler
    // T-402 refining: rigorous tray-level NRTL MESH block.
    b.push(
        "t402.w_wash".to_string(),
        "t402",
        vec![W_WASH, f_idx(34), z_idx(34, MEOH), z_idx(34, H2O), PARAM_T402_WASH_WATER_FRAC],
        EqKind::WashWater,
    );
    b.push(
        "t402.distillate_flow".to_string(),
        "t402",
        vec![f_idx(38), f_idx(34), z_idx(34, MEOH), PARAM_T402_DISTILLATE_RECOVERY_FRAC],
        EqKind::DistFlow,
    );
    // Stage MESH residuals. Incidence: the Murphree vapour leaving
    // stage j depends on the equilibrium vapour of every stage at and
    // below j (decaying by (1 - efficiency) per stage), so total,
    // methanol, and enthalpy rows touch x/T of stages j..60 and
    // j+1..60 through the entering vapour; the bubble row is local.
    for j in 0..T402_STAGES {
        let stage = j + 1;
        for (row, row_name) in [
            (0usize, "total_balance"),
            (1, "methanol_balance"),
            (2, "bubble_point"),
            (3, "enthalpy_or_spec"),
        ] {
            b.push(
                format!("t402.stage{stage:02}.{row_name}"),
                "t402",
                stage_row_vars(j, row),
                EqKind::Stage { j, row },
            );
        }
    }
    // Couplings to the stream registry.
    b.push(
        "t402.condenser_composition".to_string(),
        "t402",
        vec![stage_x_idx(0), z_idx(38, MEOH)],
        EqKind::StageX0Distillate,
    );
    b.push(
        "t402.condenser_reflux_flow".to_string(),
        "t402",
        vec![stage_l_idx(0), f_idx(37)],
        EqKind::StageL0Reflux,
    );
    b.push(
        "t402.bottoms_composition".to_string(),
        "t402",
        vec![z_idx(41, MEOH), stage_x_idx(T402_STAGES - 1)],
        EqKind::StageBottomsComp,
    );
    // Distillate s39: binary MeOH/H2O (purity from the condenser stage
    // composition, flow from the distillate specification, summation
    // closes z).
    for i in 0..NC {
        if i != H2O && i != MEOH {
            let scale = b.comp_scale(38);
            b.push(
                format!("t402.s39.balance.{}", species_name(i)),
                "t402",
                vec![f_idx(38), z_idx(38, i)],
                EqKind::ZeroComp { s: 38, i, scale },
            );
        }
    }
    // Bottoms s42: binary; flow and composition from the reboiler
    // stage (stage-60 enthalpy/spec row and bottoms coupling above),
    // summation closes z.
    for i in 0..NC {
        if i != H2O && i != MEOH {
            let scale = b.comp_scale(41);
            b.push(
                format!("t402.s42.balance.{}", species_name(i)),
                "t402",
                vec![f_idx(41), z_idx(41, i)],
                EqKind::ZeroComp { s: 41, i, scale },
            );
        }
    }
    b.ratio_comp("t402", 37, 38, REFLUX_RATIO, false); // s38 reflux
    b.mix_comp("t402", 35, 37, 38); // s36 overhead vapour
    b.copy_comp("t402", 36, 35); // s37 condensed distillate
    b.copy_comp("t402", 45, 37); // s46 pumped reflux
    b.copy_comp("product-cooler", 42, 38); // s43 refined product
    // Boilup s41: reboiler vapour flow at bottoms composition.
    b.push(
        "t402.s41.flow".to_string(),
        "t402",
        vec![f_idx(40), stage_v_idx(T402_STAGES - 1)],
        EqKind::BoilupFlow,
    );
    b.push(
        "t402.s41.composition".to_string(),
        "t402",
        vec![z_idx(40, MEOH), stage_x_idx(T402_STAGES - 1)],
        EqKind::BoilupCompZ,
    );
    for i in 0..NC {
        if i != H2O && i != MEOH {
            let scale = b.comp_scale(40);
            b.push(
                format!("t402.s41.balance.{}", species_name(i)),
                "t402",
                vec![f_idx(40), z_idx(40, i)],
                EqKind::ZeroComp { s: 40, i, scale },
            );
        }
    }
    b.mix_comp("t402", 39, 40, 41); // s40 bottoms to reboiler
    b.copy_comp("t402", 43, 41); // s44 aqueous bottoms pumped
    // Column temperatures: bubble points and fixed offsets.
    b.push(
        "t402.s37.temperature".to_string(),
        "t402",
        vec![t_idx(36), z_idx(38, MEOH)],
        EqKind::BubbleTemp { s: 36, z_stream: 38, p_kpa: 145.0 },
    );
    b.temp_eq("t402", 35, 36, 4.0);
    b.temp_eq("t402", 37, 36, 0.0);
    b.temp_eq("t402", 38, 36, 0.0);
    b.temp_eq("t402", 45, 36, 0.0);
    b.push(
        "t402.s42.temperature".to_string(),
        "t402",
        vec![t_idx(41), z_idx(41, MEOH)],
        EqKind::BubbleTemp { s: 41, z_stream: 41, p_kpa: 170.0 },
    );
    b.temp_eq("t402", 39, 41, -4.0);
    b.temp_eq("t402", 40, 41, 4.0);
    b.temp_eq("t402", 43, 41, 0.0);
    (b.eqs, b.kinds)
}

fn gv<S: Scalar>(x: &[S], idx: usize) -> S {
    match x.get(idx) {
        Some(v) => *v,
        None => S::c(0.0),
    }
}

/// Component molar flow of species `i` in stream `s`, kmol/h.
fn comp<S: Scalar>(x: &[S], s: usize, i: usize) -> S {
    gv(x, f_idx(s)) * gv(x, z_idx(s, i))
}

/// Natural-gas fraction routed to R-401 (locked fixture basis); the
/// remainder bypasses R-401 and enters R-402 directly.
pub const R401_NG_SPLIT: f64 = 0.38;
/// Coolant offset below the pinned converter temperature s20.T, K.
/// Zero since Gate 2 r5: at the fixture space velocity below, a
/// jacket held at the specification temperature reproduces the
/// isothermal donor conversion at every coupled sweep point
/// (the bed equilibrates to the coolant over the fixture-length
/// bed). The former 10 K offset compensated two scale errors
/// that cancelled at the nominal point only: the plant feed ran
/// through the unscaled fixture geometry (space velocity about
/// 400x the fixture basis) while the donor chain scaled its
/// feed to the fixture total, and the donor unit pressure sat
/// at its 65 bar default instead of the loop pressure.
pub const R403_COOLANT_OFFSET_K: f64 = 0.0;
/// Fixture feed total (kmol/h) the locked R-403 geometry
/// ([`R403_BASE_GEOM`], 3000 tubes) is sized for: the Gate 1
/// parity fixture feed. The plant converter is that geometry
/// scaled in parallel to the plant throughput, so the kernel
/// normalises the feed to this total, solves the fixture bed,
/// and scales the outlet back; catalyst inventory and jacket
/// area per unit feed are the fixture values at every operating
/// point, matching the donor chain's fixture-scale evaluation.
pub const R403_FIXTURE_FEED_KMOL_H: f64 = 133.809749;
/// T-401 bottoms fraction of crude feed (plant design basis,
/// the donor column specification alongside reflux 1.25).
pub const T401_BOTTOMS_FRACTION: f64 = 0.9047;

fn at_s<S: Scalar>(a: &[S; NC], i: usize) -> S {
    match a.get(i) {
        Some(v) => *v,
        None => S::c(0.0),
    }
}

/// Component flows of stream `s` (kmol/h) as an array.
fn comp_array<S: Scalar>(x: &[S], s: usize) -> [S; NC] {
    let mut out = [S::c(0.0); NC];
    for i in 0..NC {
        if let Some(slot) = out.get_mut(i) {
            *slot = comp(x, s, i);
        }
    }
    out
}

/// kmol/h to mol/s (factor 1000/3600).
fn to_mol_s<S: Scalar>(n: &[S; NC]) -> [S; NC] {
    let mut out = [S::c(0.0); NC];
    for i in 0..NC {
        if let Some(slot) = out.get_mut(i) {
            *slot = at_s(n, i) * S::c(1000.0 / 3600.0);
        }
    }
    out
}

/// mol/s to kmol/h (factor 3.6).
fn to_kmol_h<S: Scalar>(n: &[S; NC]) -> [S; NC] {
    let mut out = [S::c(0.0); NC];
    for i in 0..NC {
        if let Some(slot) = out.get_mut(i) {
            *slot = at_s(n, i) * S::c(3.6);
        }
    }
    out
}

/// R-403 plant outlet (kmol/h) for feed `feed_kmol_h` entering at
/// `t_in_k` (K) and `p_bar` (bar) with converter specification
/// temperature `t_spec_k` (K): fixture-space-velocity jacket PFR
/// per [`R403_FIXTURE_FEED_KMOL_H`], coolant at the specification
/// temperature. The normalisation is a smooth function of the
/// feed, so `Dual` derivatives propagate through it.
fn r403_plant_out_kmol_h<S: Scalar>(
    feed_kmol_h: &[S; NC],
    t_in_k: S,
    p_bar: S,
    t_spec_k: S,
) -> [S; NC] {
    let mut total = S::c(0.0);
    for i in 0..NC {
        total = total + at_s(feed_kmol_h, i);
    }
    if total.val() <= 1e-9 || total.val().is_nan() {
        return *feed_kmol_h;
    }
    let scale = S::c(R403_FIXTURE_FEED_KMOL_H) / total;
    let feed_mol_s = to_mol_s(feed_kmol_h);
    let mut scaled = [S::c(0.0); NC];
    for i in 0..NC {
        if let Some(slot) = scaled.get_mut(i) {
            *slot = at_s(&feed_mol_s, i) * scale;
        }
    }
    let out = solve_r403_pfr(
        &R403_BASE_GEOM,
        &scaled,
        t_in_k,
        p_bar,
        t_spec_k - S::c(R403_COOLANT_OFFSET_K),
    );
    let out_kmol_h = to_kmol_h(&out.n_out);
    let mut reactor_out = [S::c(0.0); NC];
    for i in 0..NC {
        if let Some(slot) = reactor_out.get_mut(i) {
            *slot = at_s(&out_kmol_h, i) / scale;
        }
    }
    reactor_out
}

/// T-401 solve on the plant specification (reflux + bottoms
/// fraction [`T401_BOTTOMS_FRACTION`]): the MESH kernel takes a
/// condenser temperature, so iterate it (secant, warm-started
/// from the specification's initial `t_cond_k`) until the
/// bottoms rate meets the fraction. At the donor overhead
/// temperature the kernel overhead composition already matches
/// the donor column to about 0.1 % (Gate 2 r5); the former fixed
/// 326.0 K condenser specification let the bottoms fraction
/// drift with crude composition and overstated or understated
/// overhead methanol by up to about 17 % off-nominal.
fn solve_t401_bottoms_spec(spec: &T401Spec) -> T401Result {
    let target_b = T401_BOTTOMS_FRACTION * spec.feed_kmol_h;
    let mut arena = T401Arena::new();
    let mut t_cond = spec.t_cond_k.clamp(305.0, 345.0);
    let mut prev: Option<(f64, f64)> = None;
    let mut best: Option<T401Result> = None;
    let mut warm: Option<[f64; crate::units::t401_mesh::N_UNKNOWNS]> = None;
    for _ in 0..6 {
        let mut trial = *spec;
        trial.t_cond_k = t_cond;
        let mut out = solve_t401(&trial, &mut arena, warm.as_ref());
        if !out.converged {
            let reference = solve_t401_reference(&trial);
            if reference.converged || reference.max_residual < out.max_residual {
                out = reference;
            }
        }
        let err = out.b_kmol_h - target_b;
        if out.converged {
            warm = Some(out.profile());
        }
        let done = out.converged && err.abs() <= 2e-5 * spec.feed_kmol_h.max(1.0);
        if best
            .as_ref()
            .map(|b| err.abs() < (b.b_kmol_h - target_b).abs())
            .unwrap_or(true)
        {
            best = Some(out);
        }
        if done {
            break;
        }
        // Bottoms rate falls as condenser temperature rises;
        // secant step with a bounded move, bisection-like
        // fallback slope from the nominal sensitivity.
        let slope = match prev {
            Some((t_prev, err_prev)) if (t_cond - t_prev).abs() > 1e-9 => {
                (err - err_prev) / (t_cond - t_prev)
            }
            _ => -0.02 * spec.feed_kmol_h,
        };
        prev = Some((t_cond, err));
        let step = if slope.abs() > 1e-9 {
            (-err / slope).clamp(-3.0, 3.0)
        } else {
            0.0
        };
        if step.abs() < 1e-7 {
            break;
        }
        t_cond = (t_cond + step).clamp(305.0, 345.0);
    }
    match best {
        Some(out) => out,
        None => solve_t401_reference(spec),
    }
}

/// Enthalpy-mixed temperature (K) of feed parts (mol/s at their own
/// temperatures) combined into `feed` (mol/s) at pressure `p_bar`:
/// Newton on the total-enthalpy balance with a plain-value heat
/// capacity slope, so Dual derivatives flow through the residual.
fn mix_temperature<S: Scalar>(
    parts: &[([S; NC], S)],
    feed: &[S; NC],
    p_bar: S,
) -> S {
    let mut h_mix = S::c(0.0);
    for (n, t_k) in parts {
        h_mix = h_mix + total_enthalpy_p_j_s(n, *t_k, p_bar);
    }
    let mut t_k = S::c(900.0);
    for _ in 0..50 {
        let mut cp_flow = 0.0f64;
        for i in 0..NC {
            cp_flow += at_s(feed, i).val() * species_cp_j_mol_k(i, t_k).val();
        }
        if cp_flow == 0.0 {
            break;
        }
        let step = (total_enthalpy_p_j_s(feed, t_k, p_bar) - h_mix) / S::c(cp_flow);
        t_k = t_k - step;
        if step.val().abs() < 1e-12 {
            break;
        }
    }
    t_k
}

/// Cached verified-reactor outputs for one residual evaluation, in
/// plant units (kmol/h, K). Only the blocks whose rows are selected
/// are evaluated; the rest stay zero.
struct ReactorBlock<S> {
    xi_smr_kmol_h: S,
    xi_wgs_kmol_h: S,
    atr_out_kmol_h: [S; NC],
    atr_t_out_k: S,
    conv_out_kmol_h: [S; NC],
    conv_d_co_kmol_h: S,
    conv_d_meoh_kmol_h: S,
}

fn reactor_block<S: Scalar>(
    x: &[S],
    need_r401: bool,
    need_atr: bool,
    need_conv: bool,
) -> ReactorBlock<S> {
    let mut block = ReactorBlock {
        xi_smr_kmol_h: S::c(0.0),
        xi_wgs_kmol_h: S::c(0.0),
        atr_out_kmol_h: [S::c(0.0); NC],
        atr_t_out_k: S::c(0.0),
        conv_out_kmol_h: [S::c(0.0); NC],
        conv_d_co_kmol_h: S::c(0.0),
        conv_d_meoh_kmol_h: S::c(0.0),
    };
    if need_r401 {
        let feed = to_mol_s(&comp_array(x, 4));
        let out = solve_r401_eq(
            &feed,
            gv(x, t_idx(4)),
            gv(x, t_idx(5)),
            gv(x, p_idx(5)) / S::c(100.0),
            0.0,
        );
        // Promoted calibration coefficients, unity at base values.
        block.xi_smr_kmol_h =
            out.xi_smr * S::c(3.6) * (gv(x, PARAM_SMR_CONVERSION_COEFF) / S::c(0.32));
        block.xi_wgs_kmol_h =
            out.xi_wgs * S::c(3.6) * (gv(x, PARAM_WGS_EXTENT_FRAC) / S::c(0.25));
    }
    if need_atr {
        let effluent = comp_array(x, 5);
        let ng = comp_array(x, 2);
        let oxy = comp_array(x, 7);
        let mut bypass = [S::c(0.0); NC];
        let mut feed_kmol_h = [S::c(0.0); NC];
        for i in 0..NC {
            if let Some(slot) = bypass.get_mut(i) {
                *slot = at_s(&ng, i) * S::c(1.0 - R401_NG_SPLIT);
            }
            if let Some(slot) = feed_kmol_h.get_mut(i) {
                *slot = at_s(&effluent, i) + at_s(&bypass, i) + at_s(&oxy, i);
            }
        }
        let feed = to_mol_s(&feed_kmol_h);
        let p_bar = gv(x, p_idx(8)) / S::c(100.0);
        let t_mix = mix_temperature(
            &[
                (to_mol_s(&effluent), gv(x, t_idx(5))),
                (to_mol_s(&bypass), gv(x, t_idx(2))),
                (to_mol_s(&oxy), gv(x, t_idx(7))),
            ],
            &feed,
            p_bar,
        );
        let out = solve_r402_atr_eq(&feed, t_mix, p_bar);
        let reactor_out = to_kmol_h(&out.n_out);
        // Approach calibration, unity at the base parameter value:
        // blend feed to reactor outlet so atoms stay conserved.
        let f = gv(x, PARAM_ATR_CO2_FRAC) / S::c(0.175);
        for i in 0..NC {
            if let Some(slot) = block.atr_out_kmol_h.get_mut(i) {
                *slot = at_s(&feed_kmol_h, i)
                    + f * (at_s(&reactor_out, i) - at_s(&feed_kmol_h, i));
            }
        }
        block.atr_t_out_k = t_mix + f * (out.t_out_k - t_mix);
    }
    if need_conv {
        let feed_kmol_h = comp_array(x, 18);
        let t_spec_k = gv(x, t_idx(19));
        let reactor_out = r403_plant_out_kmol_h(
            &feed_kmol_h,
            gv(x, t_idx(18)),
            gv(x, p_idx(19)) / S::c(100.0),
            t_spec_k,
        );
        // Kinetic calibration activity, unity at base parameters:
        // approach-factor ratio blending feed to PFR outlet.
        let eta = eta_kinetic_params(
            t_spec_k,
            gv(x, PARAM_CONVERTER_K_REF),
            gv(x, PARAM_CONVERTER_EA),
            gv(x, PARAM_CONVERTER_ALPHA),
        );
        let eta_base = eta_kinetic_params(
            t_spec_k,
            S::c(CONVERTER_K_REF_BASE),
            S::c(CONVERTER_EA_BASE_J_MOL),
            S::c(CONVERTER_ALPHA_BASE),
        );
        let activity = eta / eta_base;
        for i in 0..NC {
            if let Some(slot) = block.conv_out_kmol_h.get_mut(i) {
                *slot = at_s(&feed_kmol_h, i)
                    + activity * (at_s(&reactor_out, i) - at_s(&feed_kmol_h, i));
            }
        }
        block.conv_d_co_kmol_h =
            at_s(&block.conv_out_kmol_h, CO) - at_s(&feed_kmol_h, CO);
        block.conv_d_meoh_kmol_h =
            at_s(&block.conv_out_kmol_h, MEOH) - at_s(&feed_kmol_h, MEOH);
    }
    block
}

/// Antoine boiling point (degrees Celsius) of water or methanol at
/// pressure `p_kpa`; constants as in `eo_physics::antoine_psat_kpa`.
fn boiling_point_c(water: bool, p_kpa: f64) -> f64 {
    let (a, b, c) = if water {
        (5.11564, 1687.537, 230.170)
    } else {
        (5.20409, 1581.341, 239.650)
    };
    b / (a - (p_kpa / 100.0).log10()) - c
}

/// Bubble-point temperature (K) of a binary MeOH/H2O liquid at methanol
/// (T-402 donor-recalibrated NRTL basis; every caller is a T-402
/// stream or stage)
/// mole fraction `x1` and pressure `p_kpa`, by unrolled Newton
/// iteration on `x1 gamma1 psat1 + (1-x1) gamma2 psat2 = p` so Dual
/// derivatives flow through the converged iteration.
pub fn bubble_t_k<S: Scalar>(x1_in: S, p_kpa: f64) -> S {
    let x1 = x1_in.clamp(1e-9, 1.0 - 1e-9);
    let x2 = S::c(1.0) - x1;
    let bp_m = boiling_point_c(false, p_kpa);
    let bp_w = boiling_point_c(true, p_kpa);
    let mut t_c = x1 * S::c(bp_m) + x2 * S::c(bp_w);
    // d ln psat / dT = ln(10) B / (T_c + C)^2 for each Antoine set.
    for _ in 0..6 {
        let t_k = t_c + S::c(273.15);
        let (g1, g2) = nrtl_gamma_meoh_h2o_t402(x1, t_k);
        let p1 = x1 * g1 * antoine_psat_kpa(false, t_k);
        let p2 = x2 * g2 * antoine_psat_kpa(true, t_k);
        let p_calc = p1 + p2;
        let slope1 = S::c(core::f64::consts::LN_10 * 1581.341)
            / (t_c + S::c(239.650)).powi(2);
        let slope2 = S::c(core::f64::consts::LN_10 * 1687.537)
            / (t_c + S::c(230.170)).powi(2);
        let slope = (p1 * slope1 + p2 * slope2) / p_calc;
        t_c = t_c + (S::c(p_kpa) / p_calc).ln() / slope;
    }
    t_c + S::c(273.15)
}

/// T-402 MESH stage-block residuals, generic over `Scalar`.
///
/// Stage state arrays are indexed by stage `j` (0-based, stage 1 is
/// the total condenser, stage 60 the reboiler): `xs[j]` liquid
/// methanol mole fraction, `ts[j]` temperature (K), `ls[j]` liquid
/// flow leaving downward (kmol/h), `vs[j]` vapour flow leaving
/// upward (kmol/h). Boundary quantities: `feed_total` and `feed_meoh`
/// are the column feed total and methanol flows (kmol/h, entering
/// stage 40), `d_flow` the distillate flow (kmol/h, leaving the
/// condenser with the reflux `ls[0]`), and `spec_row` the stage-60
/// fourth-row specification value: the bottoms stream flow in the
/// registry form (`L_60 - spec_row = 0`), or `reflux_ratio * d_flow`
/// with the row replaced by `L_1 - spec_row = 0` in the sequential
/// standalone form (`spec_is_reflux`).
///
/// Stage-local physics (NRTL K values, Murphree vapour composition,
/// liquid/vapour enthalpies) is evaluated once per call into cached
/// arrays and reused by every stage row: the Murphree recursion
/// `y_j = y_{j+1} + E_MV (K_j x_j - y_{j+1})` runs upward from the
/// reboiler, where `y_60 = K_60 x_60`, and `E_MV` (dimensionless)
/// is the Murphree vapour efficiency `murphree_eff`, generic over
/// `Scalar` so Dual derivatives flow through the promoted model
/// parameter. Residual scaling: balances
/// divide by 1 000 kmol/h, enthalpy by 6.6e7 (kmol/h)(J/mol), the
/// bubble summation is dimensionless.
#[allow(clippy::too_many_arguments)]
pub fn stage_block_residuals<S: Scalar>(
    xs: &[S],
    ts: &[S],
    ls: &[S],
    vs: &[S],
    feed_total: S,
    feed_meoh: S,
    d_flow: S,
    spec_row: S,
    spec_is_reflux: bool,
    murphree_eff: S,
) -> Vec<S> {
    let n = T402_STAGES;
    let get = |a: &[S], j: usize| -> S {
        match a.get(j) {
            Some(v) => *v,
            None => S::c(0.0),
        }
    };
    // Cached stage-local physics, once per evaluation.
    let mut k_meoh: Vec<S> = Vec::with_capacity(n);
    let mut k_h2o: Vec<S> = Vec::with_capacity(n);
    let mut y_eq: Vec<S> = Vec::with_capacity(n);
    for j in 0..n {
        let (k1, k2) = k_meoh_h2o_t402(get(xs, j), get(ts, j), S::c(T402_P_KPA));
        k_meoh.push(k1);
        k_h2o.push(k2);
        y_eq.push(k1 * get(xs, j));
    }
    let mut y: Vec<S> = vec![S::c(0.0); n];
    let eff = murphree_eff;
    for j in (0..n).rev() {
        let value = if j == n - 1 {
            get(&y_eq, j)
        } else {
            get(&y, j + 1) + eff * (get(&y_eq, j) - get(&y, j + 1))
        };
        if let Some(slot) = y.get_mut(j) {
            *slot = value;
        }
    }
    let mut h_liq: Vec<S> = Vec::with_capacity(n);
    let mut h_vap: Vec<S> = Vec::with_capacity(n);
    for j in 0..n {
        h_liq.push(h_liq_meoh_h2o(get(xs, j), get(ts, j)));
        h_vap.push(h_vap_meoh_h2o(get(&y, j), get(ts, j)));
    }
    let z_feed = feed_meoh / feed_total;
    let mut out: Vec<S> = Vec::with_capacity(4 * n);
    for j in 0..n {
        let l_in = if j == 0 { S::c(0.0) } else { get(ls, j - 1) };
        let x_in = if j == 0 { S::c(0.0) } else { get(xs, j - 1) };
        let v_in = if j + 1 < n { get(vs, j + 1) } else { S::c(0.0) };
        let y_in = if j + 1 < n { get(&y, j + 1) } else { S::c(0.0) };
        let feed = if j == T402_FEED_STAGE {
            feed_total
        } else {
            S::c(0.0)
        };
        let feed_me = if j == T402_FEED_STAGE {
            feed_meoh
        } else {
            S::c(0.0)
        };
        let l_out = if j == 0 {
            get(ls, 0) + d_flow
        } else {
            get(ls, j)
        };
        // Row 0: total material balance.
        out.push((l_in + v_in + feed - l_out - get(vs, j)) / S::c(1000.0));
        // Row 1: methanol material balance.
        out.push(
            (l_in * x_in + v_in * y_in + feed_me - l_out * get(xs, j)
                - get(vs, j) * get(&y, j))
                / S::c(1000.0),
        );
        // Row 2: bubble-point summation.
        out.push(
            get(&k_meoh, j) * get(xs, j)
                + get(&k_h2o, j) * (S::c(1.0) - get(xs, j))
                - S::c(1.0),
        );
        // Row 3: enthalpy balance, or an end specification.
        let row3 = if j == 0 {
            get(vs, 0) / S::c(1000.0)
        } else if j == n - 1 {
            if spec_is_reflux {
                (get(ls, 0) - spec_row) / S::c(1000.0)
            } else {
                (get(ls, j) - spec_row) / S::c(100.0)
            }
        } else {
            let feed_h = if j == T402_FEED_STAGE {
                feed_total * h_liq_meoh_h2o(z_feed, get(ts, j))
            } else {
                S::c(0.0)
            };
            (l_in * get(&h_liq, j - 1)
                + v_in * get(&h_vap, j + 1)
                + feed_h
                - get(ls, j) * get(&h_liq, j)
                - get(vs, j) * get(&h_vap, j))
                / S::c(66_000_000.0)
        };
        out.push(row3);
    }
    out
}

/// Stage-block residuals at registry values `x`: feed from topping
/// bottoms s35 plus wash water, distillate flow from s39, bottoms
/// specification from s42 flow.
fn registry_stage_residuals<S: Scalar>(x: &[S]) -> Vec<S> {
    let xs: Vec<S> = (0..T402_STAGES).map(|j| gv(x, stage_x_idx(j))).collect();
    let ts: Vec<S> = (0..T402_STAGES).map(|j| gv(x, stage_t_idx(j))).collect();
    let ls: Vec<S> = (0..T402_STAGES).map(|j| gv(x, stage_l_idx(j))).collect();
    let vs: Vec<S> = (0..T402_STAGES).map(|j| gv(x, stage_v_idx(j))).collect();
    stage_block_residuals(
        &xs,
        &ts,
        &ls,
        &vs,
        gv(x, f_idx(34)) + gv(x, W_WASH),
        comp(x, 34, MEOH),
        gv(x, f_idx(38)),
        gv(x, f_idx(41)),
        false,
        gv(x, PARAM_T402_MURPHREE_EFF),
    )
}

/// Evaluate all scaled residuals at registry values `x`, generic over
/// `Scalar`. Output order matches [`build_equations`].
pub fn residuals<S: Scalar>(x: &[S], kinds: &[EqKind]) -> Vec<S> {
    residuals_impl(x, kinds, None)
}

/// Row-restricted residuals (P10): evaluate only the equations in
/// `rows`, in the given order. The T-402 stage block physics runs
/// only when a selected row is a stage row, so Jacobian colouring
/// and line searches for small BLT blocks do not pay for full-plant
/// physics. Values are identical to the corresponding entries of
/// [`residuals`].
pub fn residuals_rows<S: Scalar>(
    x: &[S],
    kinds: &[EqKind],
    rows: &[usize],
) -> Vec<S> {
    residuals_impl(x, kinds, Some(rows))
}


/// Rigorous flash phase component flows (kmol/h) and vapour
/// fraction for a feed component-flow array at `t_k`, `p_kpa`,
/// from the SRK TP flash kernel.
fn flash_phases(
    feed_kmol_h: &[f64; NC],
    t_k: f64,
    p_kpa: f64,
) -> ([f64; NC], [f64; NC], f64, [f64; NC]) {
    let feed = FlashStreamState {
        flows_kmol_h: *feed_kmol_h,
        t_k,
        p_kpa,
        vapor_frac: 0.0,
    };
    let (vap, liq, result) = flash_separator(&feed, None);
    (
        vap.flows_kmol_h,
        liq.flows_kmol_h,
        result.vapor_frac,
        result.k,
    )
}

/// Vapour split fraction of species `i`: vapour/feed component
/// flow, with the trace-species limit `psi K / (1 + psi (K - 1))`
/// when the feed carries none of the species (the split is then
/// defined by the equilibrium ratio, not 0/0).
fn flash_split(feed_i: f64, vap_i: f64, psi: f64, k_i: f64) -> f64 {
    if feed_i.abs() > 1e-12 {
        vap_i / feed_i
    } else {
        let denom = 1.0 + psi * (k_i - 1.0);
        if denom.abs() > 1e-12 {
            (psi * k_i / denom).clamp(0.0, 1.0)
        } else {
            0.0
        }
    }
}

/// Component flows (kmol/h, plain values) of stream `s`.
fn comp_array_val<S: Scalar>(x: &[S], s: usize) -> [f64; NC] {
    let mut out = [0.0; NC];
    for i in 0..NC {
        if let Some(slot) = out.get_mut(i) {
            *slot = comp(x, s, i).val();
        }
    }
    out
}

/// Cached Gate 2 kernel outputs for one residual evaluation:
/// V-401/V-402 flash phase flows, T-401 MESH products and
/// compressor discharge temperatures. Only blocks whose rows are
/// selected are evaluated.
#[derive(Clone, Copy)]
struct KernelBlock<S> {
    sep_vap: [S; NC],
    sep_liq: [S; NC],
    flash_split: [S; NC],
    t401_over: [S; NC],
    t401_bot: [S; NC],
    t401_reflux: [S; NC],
    t401_boilup: [S; NC],
    t401_bottom_t: S,
    comp_t_out: [S; 4],
    /// MX-402 adiabatic outlet temperature, K.
    mix_t: S,
    /// VLV-401 isenthalpic outlet temperature, K.
    valve_t: S,
    /// E-403B predicted hot outlet temperature, K.
    fe_hot_t: S,
}

thread_local! {
    /// Value-keyed kernel cache: Dual Jacobian seeding evaluates
    /// residuals many times at the same plain values, and the
    /// kernel outputs depend only on those values.
    static KERNEL_CACHE: core::cell::RefCell<Option<(Vec<u64>, KernelBlock<f64>)>> =
        const { core::cell::RefCell::new(None) };
}

/// Project a kernel feed composition onto the mole-fraction
/// simplex: trace species the EO Newton iterate carries at a
/// tiny negative value (an absent species stepped by numerical
/// noise, e.g. s25.z.O2 by -1e-18) clamp to zero and the rest
/// renormalise to sum to one. Without the projection the
/// T-401 specification validator rejects the spec outright and
/// the kernel returns zero products, an O(1) discontinuity in
/// the EO residuals that no line search can step across (the
/// s35.F pin-and-swap stagnation). The projection is the
/// identity at physical compositions, so converged solutions
/// and sequential parity are unchanged; the EO summation rows
/// still enforce the exact registry composition.
/// Clear the value-keyed kernel cache. Called at the start of
/// each simulator edit so a solve never depends on cache state
/// left by an earlier edit or a sequential cross-check in the
/// same thread (Gate 2 r5 Layer 3 product-flow swap converged
/// in a fresh process but stalled after preceding swaps).
pub(crate) fn kernel_cache_clear() {
    KERNEL_CACHE.with(|cache| *cache.borrow_mut() = None);
}

fn simplex_project(z: &mut [f64; NC]) {
    let mut sum = 0.0f64;
    for v in z.iter_mut() {
        *v = v.max(0.0);
        sum += *v;
    }
    if sum > 0.0 {
        for v in z.iter_mut() {
            *v /= sum;
        }
    }
}

fn kernel_block_f64(
    x: &[f64],
    need_sep: bool,
    need_flash: bool,
    need_t401: bool,
    need_comp: [bool; 4],
    need_aux: [bool; 3],
    use_cache: bool,
) -> KernelBlock<f64> {
    // Cache key over every plain value the kernels read.
    let mut key: Vec<u64> = Vec::with_capacity(64);
    key.push(need_sep as u64);
    key.push(need_flash as u64);
    key.push(need_t401 as u64);
    for flag in need_comp {
        key.push(flag as u64);
    }
    for flag in need_aux {
        key.push(flag as u64);
    }
    if need_aux.first().copied().unwrap_or(false) {
        for s in [16usize, 27] {
            for v in comp_array_val(x, s) {
                key.push(v.to_bits());
            }
            key.push(gv(x, t_idx(s)).val().to_bits());
            key.push(gv(x, p_idx(s)).val().to_bits());
        }
        key.push(gv(x, p_idx(17)).val().to_bits());
    }
    if need_aux.get(1).copied().unwrap_or(false) {
        for v in comp_array_val(x, 23) {
            key.push(v.to_bits());
        }
        key.push(gv(x, t_idx(23)).val().to_bits());
        key.push(gv(x, p_idx(23)).val().to_bits());
        key.push(gv(x, p_idx(24)).val().to_bits());
    }
    if need_aux.get(2).copied().unwrap_or(false) {
        for s in [17usize, 19] {
            for v in comp_array_val(x, s) {
                key.push(v.to_bits());
            }
        }
        for idx in [t_idx(17), t_idx(18), p_idx(18), t_idx(19), p_idx(19)] {
            key.push(gv(x, idx).val().to_bits());
        }
    }
    if need_sep {
        for v in comp_array_val(x, 10) {
            key.push(v.to_bits());
        }
        key.push(gv(x, t_idx(11)).val().to_bits());
        key.push(gv(x, p_idx(11)).val().to_bits());
    }
    if need_flash {
        for v in comp_array_val(x, 21) {
            key.push(v.to_bits());
        }
        key.push(gv(x, t_idx(22)).val().to_bits());
        key.push(gv(x, p_idx(22)).val().to_bits());
    }
    if need_t401 {
        for v in comp_array_val(x, 24) {
            key.push(v.to_bits());
        }
        key.push(gv(x, T401_REFLUX_RATIO).val().to_bits());
        key.push(gv(x, t_idx(29)).val().to_bits());
        key.push(gv(x, p_idx(34)).val().to_bits());
        key.push(gv(x, t_idx(24)).val().to_bits());
    }
    for (unit, s_in, s_out) in [(0usize, 0usize, 1usize), (2, 14, 15), (3, 26, 27)] {
        if need_comp.get(unit).copied().unwrap_or(false) {
            for v in comp_array_val(x, s_in) {
                key.push(v.to_bits());
            }
            key.push(gv(x, t_idx(s_in)).val().to_bits());
            key.push(gv(x, p_idx(s_in)).val().to_bits());
            key.push(gv(x, p_idx(s_out)).val().to_bits());
        }
    }
    let cached = KERNEL_CACHE.with(|cache| {
        let cache = cache.borrow();
        match cache.as_ref() {
            Some((k, block)) if *k == key => Some(*block),
            _ => None,
        }
    });
    if use_cache {
    if let Some(block) = cached {
        return block;
    }
    }
    let mut block = KernelBlock {
        sep_vap: [0.0; NC],
        sep_liq: [0.0; NC],
        flash_split: [0.0; NC],
        t401_over: [0.0; NC],
        t401_bot: [0.0; NC],
        t401_reflux: [0.0; NC],
        t401_boilup: [0.0; NC],
        t401_bottom_t: 0.0,
        comp_t_out: [0.0; 4],
        mix_t: 0.0,
        valve_t: 0.0,
        fe_hot_t: 0.0,
    };
    if need_sep {
        let mut feed = comp_array_val(x, 10);
        for v in feed.iter_mut() {
            *v = v.max(0.0);
        }
        let (vap, liq, _psi, _k) = flash_phases(
            &feed,
            gv(x, t_idx(11)).val(),
            gv(x, p_idx(11)).val(),
        );
        block.sep_vap = vap;
        block.sep_liq = liq;
    }
    if need_flash {
        let mut feed = comp_array_val(x, 21);
        for v in feed.iter_mut() {
            *v = v.max(0.0);
        }
        let (vap, _liq, psi, k_flash) = flash_phases(
            &feed,
            gv(x, t_idx(22)).val(),
            gv(x, p_idx(22)).val(),
        );
        for i in 0..NC {
            if let Some(slot) = block.flash_split.get_mut(i) {
                *slot = flash_split(at(&feed, i), at(&vap, i), psi, at(&k_flash, i));
            }
        }
    }
    if need_t401 {
        let feed = comp_array_val(x, 24);
        let total: f64 = feed.iter().sum();
        let mut z = [0.0; NC];
        if total > 0.0 {
            for i in 0..NC {
                if let Some(slot) = z.get_mut(i) {
                    *slot = at(&feed, i) / total;
                }
            }
        }
        simplex_project(&mut z);
        let spec = T401Spec {
            feed_kmol_h: total.max(1e-9),
            z,
            reflux: gv(x, T401_REFLUX_RATIO).val().max(1e-6),
            p_kpa: gv(x, p_idx(34)).val().max(1.0),
            t_cond_k: gv(x, t_idx(29)).val().max(305.0),
            feed_t_k: gv(x, t_idx(24)).val().max(250.0),
        };
        // Plant specification is reflux + bottoms fraction; the
        // pinned s30 temperature only seeds the condenser
        // iteration (see solve_t401_bottoms_spec, which retries
        // unconverged trials on the reference path).
        let out = solve_t401_bottoms_spec(&spec);
        block.t401_bottom_t = out.t_k.last().copied().unwrap_or(373.15);
        for i in 0..NC {
            if let Some(slot) = block.t401_over.get_mut(i) {
                *slot = out.d_kmol_h * at(&out.y_overhead, i);
            }
            if let Some(slot) = block.t401_bot.get_mut(i) {
                *slot = out.b_kmol_h * at(&out.x_bottoms, i);
            }
            if let Some(slot) = block.t401_reflux.get_mut(i) {
                let x0 = out.x.first().map(|row| at(row, i)).unwrap_or(0.0);
                *slot = out.l_kmol_h.first().copied().unwrap_or(0.0) * x0;
            }
            if let Some(slot) = block.t401_boilup.get_mut(i) {
                // Sequential form: bottoms component scaled by the
                // MESH boilup ratio V_last / B.
                let ratio = out.v_kmol_h.last().copied().unwrap_or(0.0)
                    / out.b_kmol_h.max(1e-12);
                *slot = out.b_kmol_h * at(&out.x_bottoms, i) * ratio;
            }
        }
    }
    // Auxiliary kernels: MX-402 adiabatic mix (s17 + s28 at
    // s18 pressure), VLV-401 isenthalpic let-down (s24 to s25
    // pressure), E-403A/B feed-effluent (cold s18 to s19 spec,
    // hot s20 predicted outlet). Negative trace flows from EO
    // Newton iterates clamp to zero, as in the flash kernels.
    let clamped = |s: usize| -> [f64; NC] {
        let mut feed = comp_array_val(x, s);
        for v in feed.iter_mut() {
            *v = v.max(0.0);
        }
        feed
    };
    if need_aux.first().copied().unwrap_or(false) {
        block.mix_t = mixer_adiabatic(
            &[
                MixerInlet {
                    flows_kmol_h: clamped(16),
                    t_k: gv(x, t_idx(16)).val(),
                    p_kpa: gv(x, p_idx(16)).val(),
                },
                MixerInlet {
                    flows_kmol_h: clamped(27),
                    t_k: gv(x, t_idx(27)).val(),
                    p_kpa: gv(x, p_idx(27)).val(),
                },
            ],
            gv(x, p_idx(17)).val(),
        )
        .t_out_k;
    }
    if need_aux.get(1).copied().unwrap_or(false) {
        block.valve_t = valve_letdown(
            &clamped(23),
            gv(x, t_idx(23)).val(),
            gv(x, p_idx(23)).val(),
            gv(x, p_idx(24)).val(),
        )
        .t_out_k;
    }
    if need_aux.get(2).copied().unwrap_or(false) {
        block.fe_hot_t = feed_effluent_hx(
            &clamped(17),
            gv(x, t_idx(17)).val(),
            gv(x, t_idx(18)).val(),
            gv(x, p_idx(18)).val(),
            &clamped(19),
            gv(x, t_idx(19)).val(),
            gv(x, p_idx(19)).val(),
        )
        .t_hot_out_k;
    }
    // Compressor discharge temperatures: (id, inlet stream,
    // outlet stream) for C-401, C-403, C-404.
    let duties = [
        (CompressorId::C401, 0usize, 1usize),
        (CompressorId::C403, 14usize, 15usize),
        (CompressorId::C404, 26usize, 27usize),
    ];
    for (id, s_in, s_out) in duties {
        let unit = match id {
            CompressorId::C401 => 0,
            CompressorId::C403 => 2,
            _ => 3,
        };
        if !need_comp.get(unit).copied().unwrap_or(false) {
            continue;
        }
        let feed = comp_array_val(x, s_in);
        let total: f64 = feed.iter().sum();
        let mut z = [0.0; NC];
        if total > 0.0 {
            for i in 0..NC {
                if let Some(slot) = z.get_mut(i) {
                    *slot = at(&feed, i) / total;
                }
            }
        }
        simplex_project(&mut z);
        let inlet = CompressorInlet {
            z,
            flow_kmol_h: total,
            t_in_k: gv(x, t_idx(s_in)).val(),
            p_in_kpa: gv(x, p_idx(s_in)).val(),
        };
        // Discharge pressure is the outlet stream pressure; the
        // loop pressure argument only sets defaults, overridden
        // here by evaluating at the registry outlet pressure.
        let p_loop = gv(x, p_idx(s_out)).val()
            - match id {
                CompressorId::C403 => 350.0,
                CompressorId::C404 => 300.0,
                _ => 0.0,
            };
        let out = evaluate_default(id, &inlet, p_loop);
        if let Some(slot) = block.comp_t_out.get_mut(unit) {
            *slot = out.t_out_k;
        }
    }
    if use_cache {
        KERNEL_CACHE.with(|cache| {
            *cache.borrow_mut() = Some((key, block));
        });
    }
    block
}

fn kernel_block<S: Scalar>(x: &[S], need_sep: bool, need_flash: bool, need_t401: bool, need_comp: [bool; 4], need_aux: [bool; 3]) -> KernelBlock<S> {
    let vals: Vec<f64> = x.iter().map(|v| v.val()).collect();
    let base = kernel_block_f64(&vals, need_sep, need_flash, need_t401, need_comp, need_aux, true);
    let ders: Vec<f64> = x.iter().map(|v| v.dual_parts().map(|p| p.1).unwrap_or(0.0)).collect();
    let nz: Vec<usize> = ders.iter().enumerate().filter(|(_, d)| **d != 0.0).map(|(i, _)| i).collect();
    // Skip the perturbed kernel evaluation when no seeded variable
    // is a kernel input: the FD derivative is then exactly zero.
    // Most Jacobian columns touch no kernel input, and each
    // perturbed evaluation re-runs the flash/T-401/compressor
    // inner solves.
    let stream_comp = |i: usize, s: usize| {
        i == f_idx(s) || (0..NC).any(|k| i == z_idx(s, k))
    };
    let seeded_sep = need_sep
        && nz.iter().any(|&i| stream_comp(i, 10) || i == t_idx(11) || i == p_idx(11));
    let seeded_flash = need_flash
        && nz.iter().any(|&i| stream_comp(i, 21) || i == t_idx(22) || i == p_idx(22));
    let seeded_t401 = need_t401
        && nz.iter().any(|&i| {
            stream_comp(i, 24) || i == T401_REFLUX_RATIO || i == t_idx(29) || i == p_idx(34)
        });
    let mut seeded_comp = [false; 4];
    for (unit, s_in, s_out) in [(0usize, 0usize, 1usize), (2, 14, 15), (3, 26, 27)] {
        if need_comp.get(unit).copied().unwrap_or(false)
            && nz.iter().any(|&i| {
                stream_comp(i, s_in) || i == t_idx(s_in) || i == p_idx(s_in) || i == p_idx(s_out)
            })
        {
            if let Some(slot) = seeded_comp.get_mut(unit) {
                *slot = true;
            }
        }
    }
    let seeded_aux = [
        need_aux.first().copied().unwrap_or(false)
            && nz.iter().any(|&i| {
                stream_comp(i, 16) || stream_comp(i, 27)
                    || i == t_idx(16) || i == t_idx(27)
                    || i == p_idx(16) || i == p_idx(27) || i == p_idx(17)
            }),
        need_aux.get(1).copied().unwrap_or(false)
            && nz.iter().any(|&i| {
                stream_comp(i, 23) || i == t_idx(23)
                    || i == p_idx(23) || i == p_idx(24)
            }),
        need_aux.get(2).copied().unwrap_or(false)
            && nz.iter().any(|&i| {
                stream_comp(i, 17) || stream_comp(i, 19)
                    || i == t_idx(17) || i == t_idx(18) || i == p_idx(18)
                    || i == t_idx(19) || i == p_idx(19)
            }),
    ];
    let seeded_kernel_input = seeded_sep
        || seeded_flash
        || seeded_t401
        || seeded_comp.iter().any(|f| *f)
        || seeded_aux.iter().any(|f| *f);
    if nz.is_empty() || !seeded_kernel_input {
        return KernelBlock {
            sep_vap: {
                let mut it = base.sep_vap.iter();
                core::array::from_fn(|_| match it.next() {
                    Some(b) => S::c(*b),
                    None => S::c(0.0),
                })
            },
            sep_liq: {
                let mut it = base.sep_liq.iter();
                core::array::from_fn(|_| match it.next() {
                    Some(b) => S::c(*b),
                    None => S::c(0.0),
                })
            },
            flash_split: {
                let mut it = base.flash_split.iter();
                core::array::from_fn(|_| match it.next() {
                    Some(b) => S::c(*b),
                    None => S::c(0.0),
                })
            },
            t401_over: {
                let mut it = base.t401_over.iter();
                core::array::from_fn(|_| match it.next() {
                    Some(b) => S::c(*b),
                    None => S::c(0.0),
                })
            },
            t401_bot: {
                let mut it = base.t401_bot.iter();
                core::array::from_fn(|_| match it.next() {
                    Some(b) => S::c(*b),
                    None => S::c(0.0),
                })
            },
            t401_boilup: {
                let mut it = base.t401_boilup.iter();
                core::array::from_fn(|_| match it.next() {
                    Some(b) => S::c(*b),
                    None => S::c(0.0),
                })
            },
            t401_bottom_t: S::c(base.t401_bottom_t),
            t401_reflux: {
                let mut it = base.t401_reflux.iter();
                core::array::from_fn(|_| match it.next() {
                    Some(b) => S::c(*b),
                    None => S::c(0.0),
                })
            },
            comp_t_out: {
                let mut it = base.comp_t_out.iter();
                core::array::from_fn(|_| match it.next() {
                    Some(b) => S::c(*b),
                    None => S::c(0.0),
                })
            },
            mix_t: S::c(base.mix_t),
            valve_t: S::c(base.valve_t),
            fe_hot_t: S::c(base.fe_hot_t),
        };
    }
    // FD step 5e-5 relative: kernel inner solves (MESH, flash)
    // carry iteration noise that swamps smaller steps in weakly
    // sensitive outputs (T-401 bottom temperature at 1e-6, T-401
    // bottoms methanol at 1e-5), stagnating the s43.F and s35.F
    // swaps; 5e-5 clears the noise floor on both.
    let (pert_vals, scale) = if nz.len() == 1 {
        let i = nz.first().copied().unwrap_or(0);
        let vi = vals.get(i).copied().unwrap_or(0.0);
        let di = ders.get(i).copied().unwrap_or(0.0);
        let h = 5e-5 * vi.abs().max(1.0);
        let mut pv = vals.clone();
        if let Some(v) = pv.get_mut(i) {
            *v += h;
        }
        (pv, di / h)
    } else {
        let h = 5e-5;
        (vals.iter().zip(&ders).map(|(v, d)| v + h * d).collect::<Vec<f64>>(), 1.0 / h)
    };
    // Perturbed evaluation runs only the kernels whose inputs are
    // seeded; unseeded blocks keep base values (zero derivative).
    let mut pert = kernel_block_f64(
        &pert_vals,
        seeded_sep,
        seeded_flash,
        seeded_t401,
        seeded_comp,
        seeded_aux,
        false,
    );
    if !seeded_sep {
        pert.sep_vap = base.sep_vap;
        pert.sep_liq = base.sep_liq;
    }
    if !seeded_flash {
        pert.flash_split = base.flash_split;
    }
    if !seeded_t401 {
        pert.t401_over = base.t401_over;
        pert.t401_bot = base.t401_bot;
        pert.t401_reflux = base.t401_reflux;
        pert.t401_boilup = base.t401_boilup;
        pert.t401_bottom_t = base.t401_bottom_t;
    }
    if !seeded_aux.first().copied().unwrap_or(false) {
        pert.mix_t = base.mix_t;
    }
    if !seeded_aux.get(1).copied().unwrap_or(false) {
        pert.valve_t = base.valve_t;
    }
    if !seeded_aux.get(2).copied().unwrap_or(false) {
        pert.fe_hot_t = base.fe_hot_t;
    }
    for unit in 0..4 {
        if !seeded_comp.get(unit).copied().unwrap_or(false) {
            if let (Some(slot), Some(v)) = (
                pert.comp_t_out.get_mut(unit),
                base.comp_t_out.get(unit),
            ) {
                *slot = *v;
            }
        }
    }
    // Auxiliary enthalpy-flash kernels have high curvature in
    // temperature (flash vapour fraction), so their FD
    // derivatives use central differences; forward differences
    // disagreed with colored seeding by ~5e-7 (truncation, not
    // noise). Other kernels keep the forward form above.
    let aux_derivs: [f64; 3] = if seeded_aux.iter().any(|f| *f) {
        let minus_vals: Vec<f64> = if nz.len() == 1 {
            let i = nz.first().copied().unwrap_or(0);
            let vi = vals.get(i).copied().unwrap_or(0.0);
            let h = 5e-5 * vi.abs().max(1.0);
            let mut mv = vals.clone();
            if let Some(v) = mv.get_mut(i) {
                *v -= h;
            }
            mv
        } else {
            vals.iter()
                .zip(&ders)
                .map(|(v, d)| v - 5e-5 * d)
                .collect::<Vec<f64>>()
        };
        let minus = kernel_block_f64(
            &minus_vals,
            false,
            false,
            false,
            [false; 4],
            seeded_aux,
            false,
        );
        [
            if seeded_aux.first().copied().unwrap_or(false) {
                (pert.mix_t - minus.mix_t) * scale / 2.0
            } else {
                0.0
            },
            if seeded_aux.get(1).copied().unwrap_or(false) {
                (pert.valve_t - minus.valve_t) * scale / 2.0
            } else {
                0.0
            },
            if seeded_aux.get(2).copied().unwrap_or(false) {
                (pert.fe_hot_t - minus.fe_hot_t) * scale / 2.0
            } else {
                0.0
            },
        ]
    } else {
        [0.0; 3]
    };
    KernelBlock {
            sep_vap: {
                let mut it = base.sep_vap.iter().zip(pert.sep_vap.iter());
                core::array::from_fn(|_| match it.next() {
                    Some((b, q)) => S::from_dual(*b, (*q - *b) * scale),
                    None => S::c(0.0),
                })
            },
            sep_liq: {
                let mut it = base.sep_liq.iter().zip(pert.sep_liq.iter());
                core::array::from_fn(|_| match it.next() {
                    Some((b, q)) => S::from_dual(*b, (*q - *b) * scale),
                    None => S::c(0.0),
                })
            },
            flash_split: {
                let mut it = base.flash_split.iter().zip(pert.flash_split.iter());
                core::array::from_fn(|_| match it.next() {
                    Some((b, q)) => S::from_dual(*b, (*q - *b) * scale),
                    None => S::c(0.0),
                })
            },
            t401_over: {
                let mut it = base.t401_over.iter().zip(pert.t401_over.iter());
                core::array::from_fn(|_| match it.next() {
                    Some((b, q)) => S::from_dual(*b, (*q - *b) * scale),
                    None => S::c(0.0),
                })
            },
            t401_bot: {
                let mut it = base.t401_bot.iter().zip(pert.t401_bot.iter());
                core::array::from_fn(|_| match it.next() {
                    Some((b, q)) => S::from_dual(*b, (*q - *b) * scale),
                    None => S::c(0.0),
                })
            },
            t401_boilup: {
                let mut it = base.t401_boilup.iter().zip(pert.t401_boilup.iter());
                core::array::from_fn(|_| match it.next() {
                    Some((b, q)) => S::from_dual(*b, (*q - *b) * scale),
                    None => S::c(0.0),
                })
            },
            t401_bottom_t: S::from_dual(
                base.t401_bottom_t,
                (pert.t401_bottom_t - base.t401_bottom_t) * scale,
            ),
            t401_reflux: {
                let mut it = base.t401_reflux.iter().zip(pert.t401_reflux.iter());
                core::array::from_fn(|_| match it.next() {
                    Some((b, q)) => S::from_dual(*b, (*q - *b) * scale),
                    None => S::c(0.0),
                })
            },
            comp_t_out: {
                let mut it = base.comp_t_out.iter().zip(pert.comp_t_out.iter());
                core::array::from_fn(|_| match it.next() {
                    Some((b, q)) => S::from_dual(*b, (*q - *b) * scale),
                    None => S::c(0.0),
                })
            },
            mix_t: S::from_dual(base.mix_t, aux_derivs.first().copied().unwrap_or(0.0)),
            valve_t: S::from_dual(
                base.valve_t,
                aux_derivs.get(1).copied().unwrap_or(0.0),
            ),
            fe_hot_t: S::from_dual(
                base.fe_hot_t,
                aux_derivs.get(2).copied().unwrap_or(0.0),
            ),
    }
}


fn residuals_impl<S: Scalar>(
    x: &[S],
    kinds: &[EqKind],
    rows: Option<&[usize]>,
) -> Vec<S> {
    // Stage-local T-402 physics is evaluated once per residual call
    // (the cached stage block), not once per stage equation.
    let need_stage = match rows {
        Some(rows) => rows
            .iter()
            .any(|&r| matches!(kinds.get(r), Some(EqKind::Stage { .. }))),
        None => true,
    };
    let stage_block = if need_stage {
        registry_stage_residuals(x)
    } else {
        Vec::new()
    };
    // Verified reactor models, evaluated once per call for the
    // selected rows only (row-restricted Jacobian colouring and
    // block line searches do not pay for unselected reactors).
    let (mut need_r401, mut need_atr, mut need_conv) =
        (rows.is_none(), rows.is_none(), rows.is_none());
    if let Some(rows) = rows {
        for &r in rows {
            match kinds.get(r) {
                Some(EqKind::XiSmr) | Some(EqKind::XiWgs) => need_r401 = true,
                Some(EqKind::Tatr) | Some(EqKind::AtrComp { .. }) => need_atr = true,
                Some(EqKind::ConverterComp { .. })
                | Some(EqKind::ConverterEq { .. }) => need_conv = true,
                _ => {}
            }
        }
    }
    let reactors = reactor_block(x, need_r401, need_atr, need_conv);
    // Gate 2 kernels, evaluated once per call for selected rows.
    let (mut need_sep, mut need_flash, mut need_t401) =
        (rows.is_none(), rows.is_none(), rows.is_none());
    let mut need_comp = [rows.is_none(); 4];
    let mut need_aux = [rows.is_none(); 3];
    if let Some(rows) = rows {
        for &r in rows {
            match kinds.get(r) {
                Some(EqKind::SepVapComp { .. })
                | Some(EqKind::SepLiqComp { .. }) => need_sep = true,
                Some(EqKind::SplitDef { .. }) => need_flash = true,
                Some(EqKind::T401OverComp { .. })
                | Some(EqKind::T401BotComp { .. })
                | Some(EqKind::T401RefluxComp { .. })
                | Some(EqKind::T401BoilupComp { .. })
                | Some(EqKind::T401BottomTemp { .. }) => need_t401 = true,
                Some(EqKind::CompressorTemp { unit }) => {
                    if let Some(slot) = need_comp.get_mut(*unit) {
                        *slot = true;
                    }
                }
                Some(EqKind::MixTemp) => {
                    if let Some(slot) = need_aux.get_mut(0) {
                        *slot = true;
                    }
                }
                Some(EqKind::ValveTemp) => {
                    if let Some(slot) = need_aux.get_mut(1) {
                        *slot = true;
                    }
                }
                Some(EqKind::FeedEffluentTemp) => {
                    if let Some(slot) = need_aux.get_mut(2) {
                        *slot = true;
                    }
                }
                _ => {}
            }
        }
    }
    let kernels = kernel_block(x, need_sep, need_flash, need_t401, need_comp, need_aux);
    let n_out = match rows {
        Some(rows) => rows.len(),
        None => kinds.len(),
    };
    let mut out: Vec<S> = Vec::with_capacity(n_out);
    for idx in 0..n_out {
        let kind = match rows {
            Some(rows) => match rows.get(idx).and_then(|&r| kinds.get(r)) {
                Some(kind) => kind,
                None => {
                    out.push(S::c(0.0));
                    continue;
                }
            },
            None => match kinds.get(idx) {
                Some(kind) => kind,
                None => continue,
            },
        };
        let r = match kind {
            EqKind::Summation { s } => {
                let mut sum = S::c(0.0);
                for i in 0..NC {
                    sum = sum + gv(x, z_idx(*s, i));
                }
                sum - S::c(1.0)
            }
            EqKind::CopyComp { out: o, inp, i, scale } => {
                (comp(x, *o, *i) - comp(x, *inp, *i)) / S::c(*scale)
            }
            EqKind::MixComp { out: o, a, b, i, scale } => {
                (comp(x, *o, *i) - comp(x, *a, *i) - comp(x, *b, *i)) / S::c(*scale)
            }
            EqKind::RatioComp { out: o, inp, i, var, complement, scale } => {
                let k = if *complement {
                    S::c(1.0) - gv(x, *var)
                } else {
                    gv(x, *var)
                };
                (comp(x, *o, *i) - k * comp(x, *inp, *i)) / S::c(*scale)
            }
            EqKind::ConstRatioComp { out: o, inp, i, k, scale } => {
                (comp(x, *o, *i) - S::c(*k) * comp(x, *inp, *i)) / S::c(*scale)
            }
            EqKind::ZeroComp { s, i, scale } => comp(x, *s, *i) / S::c(*scale),
            EqKind::TempEq { a, b, offset } => {
                (gv(x, t_idx(*a)) - gv(x, t_idx(*b)) - S::c(*offset)) / S::c(100.0)
            }
            EqKind::PressEq { a, b, offset, scale } => {
                (gv(x, p_idx(*a)) - gv(x, p_idx(*b)) - S::c(*offset)) / S::c(*scale)
            }
            EqKind::FlashDeltaP => {
                (gv(x, p_idx(22)) - gv(x, p_idx(19)) + gv(x, PARAM_FLASH_DELTA_P))
                    / S::c(100.0)
            }
            EqKind::MixTemp => {
                // MX-402: s18 (index 17) adiabatic enthalpy-flash
                // mix of s17 (16) and s28 (27, C-404 discharge),
                // kernel row on the two-phase enthalpy basis.
                (gv(x, t_idx(17)) - kernels.mix_t) / S::c(100.0)
            }
            EqKind::ValveTemp => {
                // VLV-401: s25 (index 24) isenthalpic let-down
                // of s24 (23) to s25 pressure, kernel row.
                (gv(x, t_idx(24)) - kernels.valve_t) / S::c(100.0)
            }
            EqKind::FeedEffluentTemp => {
                // E-403B: s21 (index 20) predicted hot outlet of
                // the coupled feed-effluent exchanger, kernel row.
                (gv(x, t_idx(20)) - kernels.fe_hot_t) / S::c(100.0)
            }
            EqKind::ScRatio => {
                (comp(x, 3, H2O) - gv(x, SC_RATIO) * comp(x, 2, CH4)) / S::c(1000.0)
            }
            EqKind::ReformerFeedComp { i, scale } => {
                (comp(x, 4, *i)
                    - S::c(R401_NG_SPLIT) * comp(x, 2, *i)
                    - comp(x, 3, *i))
                    / S::c(*scale)
            }
            EqKind::XiSmr => {
                (gv(x, XI_SMR) - reactors.xi_smr_kmol_h) / S::c(1000.0)
            }
            EqKind::XiWgs => {
                (gv(x, XI_WGS) - reactors.xi_wgs_kmol_h) / S::c(1000.0)
            }
            EqKind::ReformerComp { i, scale } => {
                // SMR: CH4 + H2O -> CO + 3 H2. WGS: CO + H2O -> CO2 + H2.
                let nu_smr = match *i {
                    H2 => 3.0,
                    CO => 1.0,
                    CH4 => -1.0,
                    H2O => -1.0,
                    _ => 0.0,
                };
                let nu_wgs = match *i {
                    H2 => 1.0,
                    CO => -1.0,
                    CO2 => 1.0,
                    H2O => -1.0,
                    _ => 0.0,
                };
                (comp(x, 5, *i)
                    - comp(x, 4, *i)
                    - S::c(nu_smr) * gv(x, XI_SMR)
                    - S::c(nu_wgs) * gv(x, XI_WGS))
                    / S::c(*scale)
            }
            EqKind::Tatr => {
                (gv(x, T_ATR) - reactors.atr_t_out_k) / S::c(100.0)
            }
            EqKind::AtrStreamTemp => (gv(x, t_idx(8)) - gv(x, T_ATR)) / S::c(100.0),
            EqKind::AtrComp { i, scale } => {
                (comp(x, 8, *i) - at_s(&reactors.atr_out_kmol_h, *i)) / S::c(*scale)
            }
            EqKind::SepVapComp { i, scale } => {
                (comp(x, 11, *i) - at(&kernels.sep_vap, *i)) / S::c(*scale)
            }
            EqKind::SepLiqComp { i, scale } => {
                (comp(x, 12, *i) - at(&kernels.sep_liq, *i)) / S::c(*scale)
            }
            EqKind::CompressorTemp { unit } => {
                let (s_out, t_kernel) = match *unit {
                    0 => (1usize, kernels.comp_t_out.first().copied().unwrap_or(S::c(0.0))),
                    2 => (15usize, kernels.comp_t_out.get(2).copied().unwrap_or(S::c(0.0))),
                    _ => (27usize, kernels.comp_t_out.get(3).copied().unwrap_or(S::c(0.0))),
                };
                (gv(x, t_idx(s_out)) - t_kernel) / S::c(100.0)
            }
            EqKind::T401OverComp { i, scale } => {
                (comp(x, 31, *i) - at(&kernels.t401_over, *i)) / S::c(*scale)
            }
            EqKind::T401BotComp { i, scale } => {
                (comp(x, 34, *i) - at(&kernels.t401_bot, *i)) / S::c(*scale)
            }
            EqKind::T401RefluxComp { i, scale } => {
                (comp(x, 30, *i) - at(&kernels.t401_reflux, *i)) / S::c(*scale)
            }
            EqKind::T401BoilupComp { i, scale } => {
                (comp(x, 33, *i) - at(&kernels.t401_boilup, *i)) / S::c(*scale)
            }
            EqKind::T401BottomTemp { s } => {
                (gv(x, t_idx(*s)) - kernels.t401_bottom_t) / S::c(100.0)
            }
            EqKind::T401BoilupRatioDef => {
                gv(x, T401_BOILUP_RATIO) - gv(x, f_idx(33)) / gv(x, f_idx(34))
            }
            EqKind::ConverterComp { i, scale } => {
                (comp(x, 19, *i) - at_s(&reactors.conv_out_kmol_h, *i)) / S::c(*scale)
            }
            EqKind::ConverterEq { j } => {
                // Registry extents in the NU1/NU2 basis from the PFR
                // outlet: xi_1 = -dCO, xi_2 = dCH3OH + dCO (kmol/h).
                if *j == 1 {
                    (gv(x, XI_1) + reactors.conv_d_co_kmol_h) / S::c(1000.0)
                } else {
                    (gv(x, XI_2)
                        - (reactors.conv_d_meoh_kmol_h + reactors.conv_d_co_kmol_h))
                        / S::c(1000.0)
                }
            }
            EqKind::FlashVapComp { i, scale } => {
                (comp(x, 22, *i) - gv(x, s_idx(*i)) * comp(x, 21, *i)) / S::c(*scale)
            }
            EqKind::FlashLiqComp { i, scale } => {
                (comp(x, 23, *i) - (comp(x, 21, *i) - comp(x, 22, *i))) / S::c(*scale)
            }
            EqKind::SplitDef { i } => {
                gv(x, s_idx(*i)) - at(&kernels.flash_split, *i)
            }
            EqKind::WashWater => {
                (gv(x, W_WASH) - gv(x, PARAM_T402_WASH_WATER_FRAC) * comp(x, 34, MEOH) + comp(x, 34, H2O))
                    / S::c(100.0)
            }
            EqKind::DistFlow => {
                (gv(x, f_idx(38)) - gv(x, PARAM_T402_DISTILLATE_RECOVERY_FRAC) * comp(x, 34, MEOH)) / S::c(1000.0)
            }
            EqKind::Stage { j, row } => match stage_block.get(4 * j + row) {
                Some(v) => *v,
                None => S::c(0.0),
            },
            EqKind::StageX0Distillate => {
                (gv(x, stage_x_idx(0)) - gv(x, z_idx(38, MEOH))) / S::c(0.01)
            }
            EqKind::StageL0Reflux => {
                (gv(x, stage_l_idx(0)) - gv(x, f_idx(37))) / S::c(1000.0)
            }
            EqKind::StageBottomsComp => {
                (gv(x, z_idx(41, MEOH))
                    - gv(x, stage_x_idx(T402_STAGES - 1)))
                    / S::c(0.01)
            }
            EqKind::BoilupFlow => {
                (gv(x, f_idx(40)) - gv(x, stage_v_idx(T402_STAGES - 1)))
                    / S::c(1000.0)
            }
            EqKind::BoilupCompZ => {
                (gv(x, z_idx(40, MEOH))
                    - gv(x, stage_x_idx(T402_STAGES - 1)))
                    / S::c(0.01)
            }
            EqKind::BubbleTemp { s, z_stream, p_kpa } => {
                (gv(x, t_idx(*s)) - bubble_t_k(gv(x, z_idx(*z_stream, MEOH)), *p_kpa))
                    / S::c(100.0)
            }
        };
        out.push(r);
    }
    out
}

/// Sequential plant inputs: the eight verified plant degrees of
/// freedom (natural-gas, steam-to-carbon, oxygen, CO2 make-up,
/// synthesis pressure and temperature, purge fraction, T-402 reflux
/// ratio).
#[derive(Clone, Debug)]
pub struct PlantInputs {
    pub ng_kg_h: f64,
    pub sc_ratio: f64,
    pub o2_kg_h: f64,
    pub co2_kg_h: f64,
    pub p_syn_kpa: f64,
    pub t_syn_c: f64,
    pub purge_frac: f64,
    pub reflux_ratio: f64,
    /// Separator V-402 flash temperature, degrees Celsius.
    pub t_flash_c: f64,
}

impl PlantInputs {
    pub fn base() -> PlantInputs {
        PlantInputs {
            ng_kg_h: 38000.0,
            sc_ratio: 0.703,
            o2_kg_h: 22000.0,
            co2_kg_h: 12000.0,
            p_syn_kpa: 7150.0,
            t_syn_c: 255.0,
            purge_frac: 0.036,
            reflux_ratio: 1.55,
            t_flash_c: 40.0,
        }
    }
}

/// Sequential plant result: full registry value vector plus the
/// Gate 2 coupled unit evaluations (flash vapour fractions,
/// compressor duties, exchanger duties, T-401 MESH result and the
/// overall molar closure).
#[derive(Clone, Debug)]
pub struct PlantSeqReport {
    pub values: Vec<f64>,
    pub tear_iterations: usize,
    /// V-401 separator feed vapour mole fraction.
    pub vapor_frac_v401: f64,
    /// V-402 separator feed vapour mole fraction.
    pub vapor_frac_v402: f64,
    /// C-401..C-404 evaluations in tag order.
    pub compressors: [CompressorUnitResult; 4],
    /// Specified-outlet-T exchanger duties (kW into process) in
    /// stream-pair order, UI tags: [E-401 s02->s03, E-402
    /// s09->s10, E-412 s10->s11, E-405 s16->s17, E-403B
    /// s20->s21 (coupled feed-effluent, see `aux.e403`),
    /// E-407 s21->s22, E-410 s36->s37, E-404 s39->s43].
    pub hx_duties: [HxDuty; 8],
    /// Auxiliary-unit evaluations: every formerly pin-only /
    /// UI-only unit (MX-401, MX-402, SP-401, VLV-401,
    /// E-403A/E-403B, E-408, E-409, E-410, E-411, E-413,
    /// V-403, V-404, P-401, P-402, P-403).
    pub aux: AuxUnitsReport,
    /// T-401 MESH solve on the let-down crude.
    pub t401: T401Result,
    /// Overall atom-balance closure: largest absolute C/H/O/N
    /// atom imbalance (feeds + wash water minus condensate,
    /// purge, light ends, distillate and bottoms), kmol of
    /// atoms/h; zero at a closed balance. (Total molar flow is
    /// not conserved across the reactors.)
    pub mass_closure_kmol_h: f64,
}

/// Auxiliary-unit report: real model evaluations for every
/// unit that previously had no Rust model or only a stream
/// T/P pin. Duties/powers in kW into the process (condensers
/// negative), temperatures K, pressures kPa.
#[derive(Clone, Debug)]
pub struct AuxUnitsReport {
    /// MX-401 CO2 make-up mixer (adiabatic; s15.T stays the
    /// 313.15 K specification, this is its model check).
    pub mx401: MixerResult,
    /// MX-402 loop mixer (adiabatic; sets s18.T).
    pub mx402: MixerResult,
    /// SP-401 purge flow, kmol/h (splitter model).
    pub sp401_purge_kmol_h: f64,
    /// VLV-401 let-down valve (isenthalpic; sets s25.T and the
    /// T-401 feed temperature).
    pub vlv401: ValveResult,
    /// E-403A/E-403B coupled feed-effluent exchanger (cold
    /// outlet specified, hot outlet predicted; sets s21.T).
    pub e403: FeedEffluentResult,
    /// E-408 T-401 partial-condenser duty from the MESH block.
    pub e408_q_cond_kw: f64,
    /// E-409 T-401 kettle-reboiler duty from the MESH block.
    pub e409_q_reb_kw: f64,
    /// E-410 T-402 total-condenser duty from MESH overhead
    /// flows on the column enthalpy basis (identical to
    /// `hx_duties[6]` by construction).
    pub e410_q_cond_kw: f64,
    /// E-411 T-402 kettle-reboiler duty on the exchanger
    /// feed-vaporisation service definition
    /// (`kettle_reboiler_duty`), not the latent-only MESH
    /// boilup cross-check.
    pub e411_q_reb_kw: f64,
    /// E-411 kettle outlet temperature at the boilup vapour
    /// fraction, K.
    pub e411_t_out_k: f64,
    /// E-413 oxygen aftercooler: C-402 discharge cooled to
    /// the 150 degC ATR oxygen specification (s08).
    pub e413_o2_aftercooler: HxDuty,
    /// V-403 T-401 reflux drum flash at 326 K / 165 kPa.
    pub v403: DrumResult,
    /// V-404 T-402 reflux drum flash at distillate bubble T.
    pub v404: DrumResult,
    /// P-401 T-401 reflux pump, 165 -> 200 kPa.
    pub p401: PumpResult,
    /// P-402 T-402 reflux pump, 135 -> 170 kPa.
    pub p402: PumpResult,
    /// P-403 wastewater pump, 155 -> 900 kPa.
    pub p403: PumpResult,
}

fn total(n: &[f64; NC]) -> f64 {
    n.iter().sum()
}

fn add(a: &[f64; NC], b: &[f64; NC]) -> [f64; NC] {
    let mut out = [0.0; NC];
    for i in 0..NC {
        set_at(&mut out, i, at(a, i) + at(b, i));
    }
    out
}

fn scale_n(a: &[f64; NC], k: f64) -> [f64; NC] {
    let mut out = [0.0; NC];
    for i in 0..NC {
        set_at(&mut out, i, at(a, i) * k);
    }
    out
}

/// Sequential T-402 result: stage profile in registry order
/// (`x, T, L, V` per stage) and the product compositions.
#[derive(Clone, Debug)]
pub struct T402SeqReport {
    pub stage_values: Vec<f64>,
    pub x_distillate: f64,
    pub x_bottoms: f64,
    pub bottoms_flow: f64,
    pub boilup_flow: f64,
    pub iterations: usize,
}

/// Solve the rigorous T-402 MESH block sequentially: feed total and
/// methanol flows (kmol/h), distillate flow (kmol/h), and reflux
/// ratio specified; damped Newton (the EO solver, with its diagonal
/// PTC/LM fallback) on the 240 stage variables from a McCabe-Thiele
/// stepping initial profile, with reflux continuation from the base
/// ratio 1.55 as a fallback. The same stage residuals as the EO
/// registry, so Layer 1 residuals at this state are at round-off.
pub fn solve_t402_mesh(
    feed_total: f64,
    feed_meoh: f64,
    d_flow: f64,
    reflux_ratio: f64,
) -> Result<T402SeqReport, String> {
    if !(feed_total > 0.0 && feed_meoh > 0.0 && d_flow > 0.0 && reflux_ratio > 0.0)
        || d_flow >= feed_total
    {
        return Err("sequential T-402: feed/distillate/reflux outside range".to_string());
    }
    let n = T402_STAGES;
    let b_flow = feed_total - d_flow;
    // Initial profile: quadratic decline from distillate purity to
    // feed composition across the rectifying section, then a sharp
    // composition front in the last stripping stages to the bottoms
    // composition. (Operating-line stepping overshoots the front into
    // the stripping section at 60 stages and Newton falls into a
    // spurious least-squares point there.)
    let x_d_guess = 0.9985f64;
    let x_b_guess = 0.048f64;
    let z_feed = feed_meoh / feed_total;
    let l_rect = reflux_ratio * d_flow;
    let v_rect = (reflux_ratio + 1.0) * d_flow;
    let mut guess = vec![0.0f64; VARS_PER_STAGE * n];
    for j in 0..n {
        let x_j = if j <= T402_FEED_STAGE {
            let frac = j as f64 / T402_FEED_STAGE as f64;
            x_d_guess - (x_d_guess - z_feed) * frac * frac
        } else {
            let frac = (j - T402_FEED_STAGE) as f64
                / (n - 1 - T402_FEED_STAGE) as f64;
            z_feed - (z_feed - x_b_guess) * frac.powi(6)
        };
        let entries = [
            x_j,
            bubble_t_k::<f64>(x_j, T402_P_KPA),
            if j == n - 1 {
                b_flow
            } else if j >= T402_FEED_STAGE {
                l_rect + feed_total
            } else {
                l_rect
            },
            if j == 0 { 0.0 } else { v_rect },
        ];
        for (k, value) in entries.iter().enumerate() {
            if let Some(slot) = guess.get_mut(j * VARS_PER_STAGE + k) {
                *slot = *value;
            }
        }
    }
    let vars: Vec<Variable> = (0..VARS_PER_STAGE * n)
        .map(|i| Variable {
            id: format!("t402.stage_var_{i}"),
            label: "T-402 stage variable".to_string(),
            unit: "dimensionless".to_string(),
            scale: match i % VARS_PER_STAGE {
                0 => 0.1,
                1 => 20.0,
                _ => 1000.0,
            },
            span: match i % VARS_PER_STAGE {
                0 => 0.1,
                1 => 20.0,
                _ => 1000.0,
            },
            group: "unit_lever".to_string(),
            owner: "t402".to_string(),
            value: 0.0,
            pinned: false,
            base_value: 0.0,
            min_value: None,
            max_value: None,
        })
        .collect();
    let solve_at = |reflux: f64, eff: f64, warm: &[f64]| -> crate::solver::SolveReport {
        let split = |x: &[f64]| -> (Vec<f64>, Vec<f64>, Vec<f64>, Vec<f64>) {
            let pick = |offset: usize| -> Vec<f64> {
                (0..n)
                    .map(|j| {
                        x.get(j * VARS_PER_STAGE + offset)
                            .copied()
                            .unwrap_or(0.0)
                    })
                    .collect()
            };
            (pick(0), pick(1), pick(2), pick(3))
        };
        let f = |x: &[f64]| -> Vec<f64> {
            let (xs, ts, ls, vs) = split(x);
            stage_block_residuals::<f64>(
                &xs,
                &ts,
                &ls,
                &vs,
                feed_total,
                feed_meoh,
                d_flow,
                reflux * d_flow,
                true,
                eff,
            )
        };
        let d = |x: &[eo_physics::Dual]| -> Vec<eo_physics::Dual> {
            let pick = |offset: usize| -> Vec<eo_physics::Dual> {
                (0..n)
                    .map(|j| {
                        x.get(j * VARS_PER_STAGE + offset)
                            .copied()
                            .unwrap_or_else(|| eo_physics::Dual::constant(0.0))
                    })
                    .collect()
            };
            stage_block_residuals::<eo_physics::Dual>(
                &pick(0),
                &pick(1),
                &pick(2),
                &pick(3),
                eo_physics::Dual::constant(feed_total),
                eo_physics::Dual::constant(feed_meoh),
                eo_physics::Dual::constant(d_flow),
                eo_physics::Dual::constant(reflux * d_flow),
                true,
                eo_physics::Dual::constant(eff),
            )
        };
        // Standalone incidence: registry stage rows shifted to the
        // block, except the reboiler row, which here carries the
        // reflux specification on stage 1 liquid instead of the
        // bottoms-flow specification.
        let incidence: Vec<Vec<usize>> = (0..n)
            .flat_map(|j| {
                (0..VARS_PER_STAGE).map(move |row| {
                    if j == n - 1 && row == 3 {
                        vec![stage_l_idx(0) - T402_STAGE_BASE]
                    } else {
                        stage_row_vars(j, row)
                            .iter()
                            .filter(|&&idx| (T402_STAGE_BASE..MODEL_PARAM_BASE).contains(&idx))
                            .map(|&idx| idx - T402_STAGE_BASE)
                            .collect::<Vec<usize>>()
                    }
                })
            })
            .collect();
        let model = crate::solver::ResidualModel {
            n_eqs: VARS_PER_STAGE * n,
            residuals_f64: &f,
            residuals_dual: &d,
            gauge_var: None,
            incidence: Some(&incidence),
                window_incidence: None,
                residuals_rows_f64: None,
                residuals_rows_dual: None,
        };
        crate::solver::solve_eo_model(&vars, warm, &model)
    };
    // Direct solve at the calibrated efficiency from the profile
    // initial guess; efficiency homotopy from equilibrium stages
    // (efficiency 1) as fallback.
    // Away from the base reflux ratio the profile guess puts the
    // composition front in the wrong section and Newton crawls on a
    // least-squares plateau; walk reflux from the base ratio in
    // steps of at most 0.1, warm-starting each step.
    let mut report = if (reflux_ratio - 1.55).abs() > 0.3 {
        let base_report = solve_at(1.55, T402_MURPHREE_EFF, &guess);
        let mut warm = base_report.values.clone();
        let mut walked = base_report;
        if walked.converged {
            let steps =
                ((reflux_ratio - 1.55).abs() / 0.1).ceil() as usize;
            for step in 1..=steps.max(1) {
                let reflux = 1.55
                    + (reflux_ratio - 1.55) * step as f64
                        / steps.max(1) as f64;
                walked = solve_at(reflux, T402_MURPHREE_EFF, &warm);
                if !walked.converged {
                    break;
                }
                warm = walked.values.clone();
            }
        }
        walked
    } else {
        solve_at(reflux_ratio, T402_MURPHREE_EFF, &guess)
    };
    let mut homotopy = false;
    if !report.converged {
        report = solve_at(reflux_ratio, 1.0, &guess);
        homotopy = report.converged;
    }
    if homotopy {
        let mut warm = report.values.clone();
        let mut eff_from = 1.0f64;
        for eff_to in [0.95, 0.9, 0.85, T402_MURPHREE_EFF] {
            let mut substeps = 1usize;
            loop {
                let mut ok = true;
                let mut sub_warm = warm.clone();
                for step in 1..=substeps {
                    let eff = eff_from
                        + (eff_to - eff_from) * step as f64 / substeps as f64;
                    report = solve_at(reflux_ratio, eff, &sub_warm);
                    if !report.converged {
                        ok = false;
                        break;
                    }
                    sub_warm = report.values.clone();
                }
                if ok {
                    warm = sub_warm;
                    break;
                }
                substeps *= 4;
                if substeps > 256 {
                    break;
                }
            }
            if !report.converged {
                break;
            }
            eff_from = eff_to;
        }
    }
    if !report.converged && (reflux_ratio - 1.55).abs() > 1e-9 {
        // Reflux continuation from the base ratio, warm-started
        // from the base-ratio solution.
        let base_report = solve_at(1.55, T402_MURPHREE_EFF, &guess);
        let mut warm = if base_report.converged {
            base_report.values.clone()
        } else {
            guess.clone()
        };
        let steps = 16usize;
        for step in 1..=steps {
            let reflux = 1.55 + (reflux_ratio - 1.55) * step as f64 / steps as f64;
            report = solve_at(reflux, T402_MURPHREE_EFF, &warm);
            if !report.converged {
                break;
            }
            warm = report.values.clone();
        }
    }
    if !report.converged {
        return Err(format!(
            "sequential T-402 MESH failed: {} (max residual {:.3e})",
            report.reason.unwrap_or_else(|| "unknown".to_string()),
            report.max_residual
        ));
    }
    let values = report.values;
    let at_stage = |j: usize, offset: usize| -> f64 {
        values
            .get(j * VARS_PER_STAGE + offset)
            .copied()
            .unwrap_or(0.0)
    };
    Ok(T402SeqReport {
        x_distillate: at_stage(0, 0),
        x_bottoms: at_stage(n - 1, 0),
        bottoms_flow: at_stage(n - 1, 2),
        boilup_flow: at_stage(n - 1, 3),
        stage_values: values,
        iterations: report.iterations,
    })
}

/// Solve the full plant sequentially (flowsheet order): Section A
/// reformer/ATR/separator correlations, Section B synthesis loop with
/// the recycle component flows as tear variables converged by damped
/// Newton to below 1e-10 kmol/h, Section C topping split and the
/// rigorous T-402 MESH block solved by Newton. The same
/// smooth functions as the EO residuals, so Layer 1 residuals at this
/// state are at round-off level.
#[allow(clippy::type_complexity)]
pub fn solve_plant_sequential(inp: &PlantInputs) -> Result<PlantSeqReport, String> {
    let inputs = [
        inp.ng_kg_h,
        inp.sc_ratio,
        inp.o2_kg_h,
        inp.co2_kg_h,
        inp.p_syn_kpa,
        inp.t_syn_c,
        inp.purge_frac,
        inp.reflux_ratio,
        inp.t_flash_c,
    ];
    if inputs.iter().any(|v| !v.is_finite())
        || inp.ng_kg_h <= 0.0
        || inp.sc_ratio <= 0.0
        || inp.o2_kg_h < 0.0
        || inp.co2_kg_h < 0.0
        || inp.p_syn_kpa <= 200.0
        || inp.purge_frac <= 0.0
        || inp.purge_frac >= 1.0
        || inp.reflux_ratio <= 0.0
        || inp.t_flash_c <= -50.0
        || inp.t_flash_c >= 200.0
    {
        return Err("sequential plant: inputs outside the physical range".to_string());
    }
    // ---- Section A: verified R-401 / R-402 reactor models ----
    let mw_ng = 0.985 * mw(CH4) + 0.015 * mw(N2);
    let n_ng = inp.ng_kg_h / mw_ng;
    let n_ch4_in = 0.985 * n_ng;
    let n_n2_in = 0.015 * n_ng;
    let n_stm_in = inp.sc_ratio * n_ch4_in;
    let n_o2_in = inp.o2_kg_h / mw(O2);
    let n_co2_add = inp.co2_kg_h / mw(CO2);
    // 38 % of natural gas plus all steam to R-401 (fixture basis).
    let mut n_r401_feed = [0.0; NC];
    set_at(&mut n_r401_feed, CH4, R401_NG_SPLIT * n_ch4_in);
    set_at(&mut n_r401_feed, N2, R401_NG_SPLIT * n_n2_in);
    set_at(&mut n_r401_feed, H2O, n_stm_in);
    let r401 = solve_r401_eq::<f64>(
        &to_mol_s(&n_r401_feed),
        653.15,
        1123.15,
        38.0,
        0.0,
    );
    let xi_smr = r401.xi_smr * 3.6;
    let xi_wgs = r401.xi_wgs * 3.6;
    let n_r401 = to_kmol_h(&r401.n_out);
    // R-402 feed: R-401 effluent + 62 % bypass gas at 380 C + oxygen
    // at 150 C, enthalpy-mixed, adiabatic equilibrium at 36 bar.
    let mut n_bypass = [0.0; NC];
    set_at(&mut n_bypass, CH4, (1.0 - R401_NG_SPLIT) * n_ch4_in);
    set_at(&mut n_bypass, N2, (1.0 - R401_NG_SPLIT) * n_n2_in);
    let mut n_oxy = [0.0; NC];
    set_at(&mut n_oxy, O2, n_o2_in);
    let n_atr_feed = add(&add(&n_r401, &n_bypass), &n_oxy);
    let t_mix_k = mix_temperature::<f64>(
        &[
            (to_mol_s(&n_r401), 1123.15),
            (to_mol_s(&n_bypass), 653.15),
            (to_mol_s(&n_oxy), 423.15),
        ],
        &to_mol_s(&n_atr_feed),
        36.0,
    );
    let r402 = solve_r402_atr_eq::<f64>(&to_mol_s(&n_atr_feed), t_mix_k, 36.0);
    let t_atr_c = r402.t_out_k - 273.15;
    let n_atr = to_kmol_h(&r402.n_out);
    // V-401 syngas separator: rigorous SRK TP flash of the cooled
    // wet syngas at 40 C / 33.5 bar (s12 specification).
    let (n_sep, n_cond, vapor_frac_v401, _k401) =
        flash_phases(&n_atr, 313.15, 3350.0);
    let mut n_fresh = n_sep;
    let fresh_co2 = at(&n_fresh, CO2) + n_co2_add;
    set_at(&mut n_fresh, CO2, fresh_co2);
    // ---- Section B: recycle tear Newton ----
    let t_conv_k = inp.t_syn_c + 273.15;
    let t_flash_k = inp.t_flash_c + 273.15;
    let p_sep = inp.p_syn_kpa - 150.0;
    let phi = inp.purge_frac;
    let eval_loop = |recycle: &[f64; NC]|
     -> Result<
        (
            [f64; NC],
            [f64; NC],
            [f64; NC],
            [f64; NC],
            [f64; NC],
            [f64; 2],
            [f64; NC],
            f64,
        ),
        String,
    > {
        let feed = add(&n_fresh, recycle);
        // Verified R-403 cooling-jacket PFR at fixture space
        // velocity: feed at 220 C, coolant at the converter
        // temperature specification.
        let converted = r403_plant_out_kmol_h::<f64>(
            &feed,
            493.15,
            inp.p_syn_kpa / 100.0,
            t_conv_k,
        );
        let d_co = at(&converted, CO) - at(&feed, CO);
        let d_meoh = at(&converted, MEOH) - at(&feed, MEOH);
        let xi = [-d_co, d_meoh + d_co];
        // V-402 methanol separator: rigorous SRK TP flash at the
        // flash temperature / separator pressure.
        let (vapour, crude, vapor_frac, k_flash) =
            flash_phases(&converted, t_flash_k, p_sep);
        let mut splits = [0.0; NC];
        for i in 0..NC {
            set_at(
                &mut splits,
                i,
                flash_split(
                    at(&converted, i),
                    at(&vapour, i),
                    vapor_frac,
                    at(&k_flash, i),
                ),
            );
        }
        let recycle_new = scale_n(&vapour, 1.0 - phi);
        Ok((
            feed, converted, vapour, crude, recycle_new, xi, splits,
            vapor_frac,
        ))
    };
    let fresh_total = total(&n_fresh);
    let scale = fresh_total / 5940.271;
    // Base-case recycle component flows (kmol/h) on the reactor
    // basis, scaled by fresh syngas flow for off-base inputs.
    let base_guess: [f64; NC] = [
        12729.2, 3356.9, 6488.3, 22147.8, 934.0, 0.0, 44.3, 352.0,
    ];
    let mut recycle = scale_n(&base_guess, scale);
    let mut state = eval_loop(&recycle)?;
    let tear_residual = |st: &(
        [f64; NC],
        [f64; NC],
        [f64; NC],
        [f64; NC],
        [f64; NC],
        [f64; 2],
        [f64; NC],
        f64,
    ),
                         rec: &[f64; NC]|
     -> [f64; NC] {
        let mut r = [0.0; NC];
        for i in 0..NC {
            set_at(&mut r, i, at(&st.4, i) - at(rec, i));
        }
        r
    };
    let mut residual = tear_residual(&state, &recycle);
    let mut tear_iterations = 0usize;
    // Newton tear with a finite-difference Jacobian refreshed only
    // on stagnation and Broyden rank-1 updates between refreshes:
    // each tear evaluation runs the R-403 PFR, so the former
    // Jacobian-per-iteration form would dominate solve latency.
    // Warm-start tear Jacobian measured by finite differences at
    // the base recycle (rows: residual species, columns: recycle
    // species); Broyden updates carry it off base, with a fresh
    // finite-difference Jacobian on stagnation or slow progress.
    let base_jac: [[f64; NC]; NC] = [
        [-0.168657, -0.188628, -0.017629, 0.034360, 0.037625, 0.037386, 1.433202, 0.837836],
        [-0.029325, -0.217810, 0.050844, 0.013400, 0.015257, 0.015125, -0.513740, 0.358917],
        [-0.024177, 0.055998, -0.092492, 0.002453, 0.002303, 0.002310, 0.806306, 0.038691],
        [0.0, 0.0, 0.0, -0.038410, 0.0, 0.0, 0.0, 0.0],
        [0.0, 0.0, 0.0, 0.0, -0.036000, 0.0, 0.0, 0.0],
        [0.0, 0.0, 0.0, 0.0, 0.0, -0.036000, 0.0, 0.0],
        [0.000049, -0.000114, 0.000080, -0.000005, -0.000005, -0.000005, -0.999714, -0.000079],
        [0.000810, 0.001842, -0.000167, -0.000239, -0.000265, -0.000263, -0.004591, -0.991528],
    ];
    let mut jac: Option<Vec<Vec<f64>>> =
        Some(base_jac.iter().map(|row| row.to_vec()).collect());
    let mut fd_refreshes = 0usize;
    for _ in 0..50 {
        let r_max = residual.iter().fold(0.0f64, |acc, v| acc.max(v.abs()));
        if r_max < 1e-10 {
            break;
        }
        tear_iterations += 1;
        if jac.is_none() {
            fd_refreshes += 1;
            let mut fresh_jac: Vec<Vec<f64>> = vec![vec![0.0; NC]; NC];
            for j in 0..NC {
                let h = (1e-7 * at(&recycle, j).abs()).max(1e-6);
                let mut perturbed = recycle;
                set_at(&mut perturbed, j, at(&recycle, j) + h);
                let p_state = eval_loop(&perturbed)?;
                let p_residual = tear_residual(&p_state, &perturbed);
                for i in 0..NC {
                    if let Some(row) = fresh_jac.get_mut(i) {
                        if let Some(slot) = row.get_mut(j) {
                            *slot = (at(&p_residual, i) - at(&residual, i)) / h;
                        }
                    }
                }
            }
            jac = Some(fresh_jac);
        }
        let neg: Vec<f64> = residual.iter().map(|v| -v).collect();
        let step = match jac.as_ref().and_then(|j| solve_dense(j, &neg)) {
            Some(step) => step,
            None => {
                if fd_refreshes < 3 {
                    jac = None;
                    continue;
                }
                return Err("sequential plant tear: singular Jacobian".to_string());
            }
        };
        let merit = |r: &[f64; NC]| -> f64 {
            r.iter().map(|v| (v / 1000.0) * (v / 1000.0)).sum::<f64>().sqrt()
        };
        let current_merit = merit(&residual);
        let mut lambda = 1.0f64;
        let mut accepted = false;
        for _ in 0..50 {
            let mut cand = [0.0; NC];
            let mut non_negative = true;
            for i in 0..NC {
                let v = at(&recycle, i) + lambda * step.get(i).copied().unwrap_or(0.0);
                if v < -1e-9 {
                    non_negative = false;
                }
                set_at(&mut cand, i, v.max(0.0));
            }
            if non_negative {
                if let Ok(cand_state) = eval_loop(&cand) {
                    let cand_residual = tear_residual(&cand_state, &cand);
                    if merit(&cand_residual) < current_merit {
                        // Broyden update J += (y - J s) s^T / (s^T s).
                        if let Some(j) = jac.as_mut() {
                            let mut s_vec = [0.0; NC];
                            let mut y_vec = [0.0; NC];
                            for i in 0..NC {
                                set_at(&mut s_vec, i, at(&cand, i) - at(&recycle, i));
                                set_at(&mut y_vec, i, at(&cand_residual, i) - at(&residual, i));
                            }
                            let denom: f64 = s_vec.iter().map(|v| v * v).sum();
                            if denom > 0.0 {
                                for i in 0..NC {
                                    let js: f64 = (0..NC)
                                        .map(|k| {
                                            j.get(i)
                                                .and_then(|row| row.get(k))
                                                .copied()
                                                .unwrap_or(0.0)
                                                * at(&s_vec, k)
                                        })
                                        .sum();
                                    let coeff = (at(&y_vec, i) - js) / denom;
                                    if let Some(row) = j.get_mut(i) {
                                        for k in 0..NC {
                                            if let Some(slot) = row.get_mut(k) {
                                                *slot += coeff * at(&s_vec, k);
                                            }
                                        }
                                    }
                                }
                            }
                        }
                        recycle = cand;
                        state = cand_state;
                        residual = cand_residual;
                        accepted = true;
                        break;
                    }
                }
            }
            lambda *= 0.5;
        }
        if accepted && tear_iterations == 12 && fd_refreshes == 0 {
            jac = None;
        }
        if !accepted {
            if fd_refreshes < 3 {
                jac = None;
                continue;
            }
            let r_max = residual.iter().fold(0.0f64, |acc, v| acc.max(v.abs()));
            if r_max < 1e-8 {
                break;
            }
            return Err(format!(
                "sequential plant tear: line search stagnated at residual {r_max:.3e} kmol/h"
            ));
        }
    }
    let r_max = residual.iter().fold(0.0f64, |acc, v| acc.max(v.abs()));
    if r_max >= 1e-8 {
        return Err(format!(
            "sequential plant tear: iteration cap reached at residual {r_max:.3e} kmol/h"
        ));
    }
    let (n_feed, n_converted, n_vapour, n_crude, _recycle_new, xi, splits, vapor_frac_v402) =
        state;
    // SP-401 purge splitter model (exact closure).
    let sp401 = splitter(&n_vapour, phi);
    let n_purge = sp401.branch_kmol_h;
    // ---- Section C: T-401 topping, rigorous 12-stage MESH ----
    let crude_total = total(&n_crude);
    let mut crude_z = [0.0; NC];
    for i in 0..NC {
        set_at(&mut crude_z, i, at(&n_crude, i) / crude_total);
    }
    // VLV-401 let-down valve: isenthalpic flash of the crude
    // from separator pressure to the T-401 feed pressure; the
    // predicted outlet temperature is the column feed
    // temperature (replacing the former separator-T + 2 K pin).
    let vlv401 = valve_letdown(&n_crude, t_flash_k, p_sep, 190.0);
    let t401_spec = T401Spec {
        feed_kmol_h: crude_total,
        z: crude_z,
        reflux: 1.25,
        p_kpa: 185.0,
        // Donor specification is reflux + bottoms rate; the
        // condenser temperature floats (325.95 K at the nominal
        // crude, measured Gate 2 r4). 326.0 K only seeds the
        // bottoms-fraction iteration.
        t_cond_k: 326.0,
        // Let-down crude s25 enters at the VLV-401 predicted
        // Joule-Thomson outlet temperature.
        feed_t_k: vlv401.t_out_k,
    };
    let t401 = solve_t401_bottoms_spec(&t401_spec);
    if !t401.converged {
        return Err(format!(
            "sequential plant T-401 MESH did not converge: {:?}",
            t401.reason
        ));
    }
    let mut n_le = [0.0; NC];
    let mut n_top_bot = [0.0; NC];
    let mut n_reflux401 = [0.0; NC];
    for i in 0..NC {
        set_at(&mut n_le, i, t401.d_kmol_h * at(&t401.y_overhead, i));
        set_at(&mut n_top_bot, i, t401.b_kmol_h * at(&t401.x_bottoms, i));
        let x0 = t401.x.first().map(|row| at(row, i)).unwrap_or(0.0);
        set_at(
            &mut n_reflux401,
            i,
            t401.l_kmol_h.first().copied().unwrap_or(0.0) * x0,
        );
    }
    let t401_boilup_ratio =
        t401.v_kmol_h.last().copied().unwrap_or(0.0) / t401.b_kmol_h.max(1e-12);
    let n_boilup401 = scale_n(&n_top_bot, t401_boilup_ratio);
    let t401_overhead = add(&n_le, &n_reflux401);
    let t401_bottom_k = t401.t_k.last().copied().unwrap_or(373.15);
    let me_feed = at(&n_top_bot, MEOH);
    let w_wash = 0.06 * me_feed - at(&n_top_bot, H2O);
    let f_col = total(&n_top_bot) + w_wash;
    let d_flow = 0.9985 * me_feed;
    let column = solve_t402_mesh(f_col, me_feed, d_flow, inp.reflux_ratio)?;
    let x_d = column.x_distillate;
    let x_b = column.x_bottoms;
    let mut n_dist = [0.0; NC];
    set_at(&mut n_dist, MEOH, d_flow * x_d);
    set_at(&mut n_dist, H2O, d_flow * (1.0 - x_d));
    let mut n_bot = [0.0; NC];
    set_at(&mut n_bot, MEOH, column.bottoms_flow * x_b);
    set_at(&mut n_bot, H2O, column.bottoms_flow * (1.0 - x_b));
    let t_top_k = bubble_t_k::<f64>(x_d, 145.0);
    let t_bot_k = bubble_t_k::<f64>(x_b, 170.0);
    let n_reflux402 = scale_n(&n_dist, inp.reflux_ratio);
    let n_boilup = scale_n(
        &n_bot,
        column.boilup_flow / total(&n_bot).max(1e-12),
    );
    // ---- Assemble streams (component flows, T K, P kPa) ----
    let mut n_ng_stream = [0.0; NC];
    set_at(&mut n_ng_stream, CH4, n_ch4_in);
    set_at(&mut n_ng_stream, N2, n_n2_in);
    let mut n_stm_stream = [0.0; NC];
    set_at(&mut n_stm_stream, H2O, n_stm_in);
    let mut n_o2_stream = [0.0; NC];
    set_at(&mut n_o2_stream, O2, n_o2_in);
    let n_cond_stream = n_cond;
    let mut n_co2_stream = [0.0; NC];
    set_at(&mut n_co2_stream, CO2, n_co2_add);
    let p_syn = inp.p_syn_kpa;
    // ---- Compressors C-401..C-404 (rigorous SRK) ----
    let comp_inlet = |flows: &[f64; NC], t_k: f64, p_kpa: f64| {
        let tot = total(flows);
        let mut z = [0.0; NC];
        for i in 0..NC {
            set_at(&mut z, i, at(flows, i) / tot.max(1e-12));
        }
        CompressorInlet {
            z,
            flow_kmol_h: tot,
            t_in_k: t_k,
            p_in_kpa: p_kpa,
        }
    };
    let compressors = [
        evaluate_default(
            CompressorId::C401,
            &comp_inlet(&n_ng_stream, 298.15, 2800.0),
            p_syn,
        ),
        evaluate_default(
            CompressorId::C402,
            &comp_inlet(&n_o2_stream, 298.15, 101.0),
            p_syn,
        ),
        evaluate_default(
            CompressorId::C403,
            &comp_inlet(&n_fresh, 313.15, 3300.0),
            p_syn,
        ),
        evaluate_default(
            CompressorId::C404,
            &comp_inlet(&recycle, t_flash_k, p_syn - 200.0),
            p_syn,
        ),
    ];
    let t_c401 = compressors.first().map(|c| c.t_out_k).unwrap_or(353.15);
    let t_c403 = compressors.get(2).map(|c| c.t_out_k).unwrap_or(403.15);
    let t_c404 = compressors.get(3).map(|c| c.t_out_k).unwrap_or(328.15);
    // MX-402 adiabatic enthalpy-flash mixing (replaces the
    // former mass-weighted temperature); sets s18.T.
    let mx402 = mixer_adiabatic(
        &[
            MixerInlet {
                flows_kmol_h: n_fresh,
                t_k: 318.15,
                p_kpa: p_syn + 250.0,
            },
            MixerInlet {
                flows_kmol_h: recycle,
                t_k: t_c404,
                p_kpa: p_syn + 300.0,
            },
        ],
        p_syn + 200.0,
    );
    // E-403A/E-403B ONE feed-effluent exchanger: cold pass
    // heats the mixed feed to the 220 degC converter-feed
    // specification, hot pass outlet s21.T is predicted.
    let e403 = feed_effluent_hx(
        &n_feed,
        mx402.t_out_k,
        493.15,
        p_syn + 150.0,
        &n_converted,
        t_conv_k,
        p_syn,
    );
    let t_s21_k = e403.t_hot_out_k;
    // ---- Exchangers (two-phase enthalpy, UI tags) ----
    let hx_duties = [
        // E-401 feed preheater s02 -> s03.
        hx_specified_t_out(&n_ng_stream, t_c401, 653.15, 4200.0),
        // E-402 waste-heat boiler s09 -> s10. Donor-state
        // parity closed (P1 r2, 2026-12-29): at the reference
        // HTXR donor inlet (1237.10 K, 3600 kPa) the duty is
        // -48274 kW against the donor -48282 kW (-0.02 %),
        // locked by `hx_e402_donor_state_duty_parity` in the
        // physics crate; the sequential nominal state here
        // gives about -48089 kW. The formerly labelled
        // -47546 kW / -1.52 % residual was measured before
        // the Gate 2 r5 high-temperature methane Cp
        // correction merged into this basis and was stale at
        // the merged head; no enthalpy-basis change was
        // needed (the Gate 1 fixture basis stays locked).
        hx_specified_t_out(&n_atr, t_atr_c + 273.15, 573.15, 3600.0),
        // E-412 syngas cooler s10 -> s11 (formerly untagged).
        hx_specified_t_out(&n_atr, 573.15, 313.15, 3500.0),
        // E-405 syngas aftercooler s16 -> s17.
        hx_specified_t_out(&n_fresh, t_c403, 318.15, p_syn + 350.0),
        // E-403B feed-effluent hot pass s20 -> s21: duty from
        // the coupled exchanger balance (into the hot stream,
        // hence negative), outlet predicted above.
        HxDuty {
            q_kw: -e403.q_kw,
            vapor_frac_in: 1.0,
            vapor_frac_out: e403.vapor_frac_hot_out,
            h_in_j_mol: 0.0,
            h_out_j_mol: 0.0,
        },
        // E-407 loop cooler/condenser s21 -> s22.
        hx_specified_t_out(&n_converted, t_s21_k, t_flash_k, p_syn - 50.0),
        // E-410 T-402 condenser s36 -> s37, on the verified
        // MeOH/H2O column enthalpy basis (the same
        // `column_condenser_duty_kw` as `aux.e410_q_cond_kw`,
        // so the two reported duties are identical by
        // construction; Lane D, 2026-12-29). The former
        // stream-enthalpy route gave -32269 kW against the
        // column-basis -30158 kW and the reference HTXR
        // -29477 kW: the SRK stream basis overstates the
        // methanol latent heat in low-pressure binary
        // condenser service. P1 HTXR closure (2026-12-29):
        // Watson-corrected latent heat at the overhead
        // temperature in `column_condenser_duty_kw` moves
        // the nominal duty from -30158 kW (+2.31 %
        // magnitude) to about -29270 kW (-0.70 %), inside
        // the 1 % threshold; the binary donor carries no
        // NRTL BIPs (zero-BIP donor, Lane B2), so a residual
        // BIP contribution may still move when donor BIPs
        // are loaded.
        HxDuty {
            q_kw: column_condenser_duty_kw(
                total(&add(&n_reflux402, &n_dist)),
                x_d,
                t_top_k + 4.0,
                x_d,
                t_top_k,
            ),
            vapor_frac_in: 1.0,
            vapor_frac_out: 0.0,
            h_in_j_mol: column_vapour_enthalpy_j_mol(x_d, t_top_k + 4.0),
            h_out_j_mol: h_liq_meoh_h2o::<f64>(x_d, t_top_k),
        },
        // E-404 refined-methanol product cooler s39 -> s43:
        // liquid sensible cooling with temperature-dependent
        // liquid Cp (see `binary_liquid_cooler_duty_kw` for
        // the vapour-feed pin artefact this replaces; P1
        // HTXR closure 2026-12-29: nominal about -978 kW,
        // within 1 % of the extrapolated reference
        // liquid-feed diagnostic ~-975 kW, formerly
        // -916 kW / -6 % on constant Cp).
        {
            let (q_kw, h_in_j_mol, h_out_j_mol) =
                binary_liquid_cooler_duty_kw(&n_dist, t_top_k, 313.15);
            HxDuty {
                q_kw,
                vapor_frac_in: 0.0,
                vapor_frac_out: 0.0,
                h_in_j_mol,
                h_out_j_mol,
            }
        },
    ];
    // ---- Auxiliary units: drums, pumps, column duties ----
    let t_c402 = compressors.get(1).map(|c| c.t_out_k).unwrap_or(423.15);
    // E-411 kettle service: feed is boilup + bottoms at the
    // bottoms composition, entering at the s40 state
    // (t_bot - 4 K, 160 kPa), vaporised to the boilup
    // fraction. See `kettle_reboiler_duty` for the service
    // definition against the reference HTXR donor.
    let e411_feed_kmol_h = column.boilup_flow + column.bottoms_flow;
    let e411 = kettle_reboiler_duty(
        e411_feed_kmol_h,
        x_b,
        t_bot_k - 4.0,
        160.0,
        if e411_feed_kmol_h > 0.0 {
            column.boilup_flow / e411_feed_kmol_h
        } else {
            0.0
        },
    );
    let aux = AuxUnitsReport {
        mx401: mixer_adiabatic(
            &[
                MixerInlet {
                    flows_kmol_h: n_sep,
                    t_k: 313.15,
                    p_kpa: 3350.0,
                },
                MixerInlet {
                    flows_kmol_h: n_co2_stream,
                    t_k: 313.15,
                    p_kpa: 3300.0,
                },
            ],
            3300.0,
        ),
        mx402,
        sp401_purge_kmol_h: total(&n_purge),
        vlv401,
        e403,
        e408_q_cond_kw: t401.q_cond_kw,
        e409_q_reb_kw: t401.q_reb_kw,
        e410_q_cond_kw: column_condenser_duty_kw(
            total(&add(&n_reflux402, &n_dist)),
            x_d,
            t_top_k + 4.0,
            x_d,
            t_top_k,
        ),
        e411_q_reb_kw: e411.q_kw,
        e411_t_out_k: e411.t_out_k,
        e413_o2_aftercooler: hx_specified_t_out(
            &n_o2_stream,
            t_c402,
            423.15,
            3900.0,
        ),
        v403: reflux_drum(&t401_overhead, 326.0, 165.0),
        // Total-condenser drum: the feed is saturated liquid
        // at the distillate bubble temperature (145 kPa basis),
        // where a TP flash vapour fraction is ill-posed
        // (psi -> 1 numerically). Evaluated with 1 K of
        // condenser-to-drum subcooling, the physical drum
        // state: essentially all liquid.
        v404: reflux_drum(&add(&n_reflux402, &n_dist), t_top_k - 1.0, 145.0),
        p401: pump_liquid(&n_reflux401, 326.0, 165.0, 200.0, PUMP_ETA_DEFAULT),
        p402: pump_liquid(&n_reflux402, t_top_k, 135.0, 170.0, PUMP_ETA_DEFAULT),
        p403: pump_liquid(&n_bot, t_bot_k, 155.0, 900.0, PUMP_ETA_DEFAULT),
    };
    let streams: [([f64; NC], f64, f64); N_STREAMS] = [
        (n_ng_stream, 298.15, 2800.0),
        (n_ng_stream, t_c401, 4200.0),
        (n_ng_stream, 653.15, 4100.0),
        (n_stm_stream, 653.15, 4200.0),
        (n_r401_feed, 653.15, 4050.0),
        (n_r401, 1123.15, 3800.0),
        (n_o2_stream, 298.15, 101.0),
        (n_o2_stream, 423.15, 3900.0),
        (n_atr, t_atr_c + 273.15, 3600.0),
        (n_atr, 573.15, 3500.0),
        (n_atr, 313.15, 3400.0),
        (n_sep, 313.15, 3350.0),
        (n_cond_stream, 313.15, 3300.0),
        (n_co2_stream, 313.15, 3300.0),
        (n_fresh, 313.15, 3300.0),
        (n_fresh, t_c403, p_syn + 350.0),
        (n_fresh, 318.15, p_syn + 250.0),
        (n_feed, mx402.t_out_k, p_syn + 200.0),
        (n_feed, 493.15, p_syn + 150.0),
        (n_converted, t_conv_k, p_syn),
        (n_converted, t_s21_k, p_syn - 50.0),
        (n_converted, t_flash_k, p_syn - 100.0),
        (n_vapour, t_flash_k, p_sep),
        (n_crude, t_flash_k, p_sep),
        (n_crude, vlv401.t_out_k, 190.0),
        (n_purge, t_flash_k, p_syn - 200.0),
        (recycle, t_flash_k, p_syn - 200.0),
        (recycle, t_c404, p_syn + 300.0),
        (t401_overhead, 348.15, 180.0),
        (t401_overhead, 326.0, 170.0),
        (n_reflux401, 326.0, 165.0),
        (n_le, 326.0, 160.0),
        (
            add(&n_boilup401, &n_top_bot),
            t401_bottom_k,
            190.0,
        ),
        (n_boilup401, t401_bottom_k, 185.0),
        (n_top_bot, t401_bottom_k, 185.0),
        (
            add(&n_reflux402, &n_dist),
            t_top_k + 4.0,
            150.0,
        ),
        (add(&n_reflux402, &n_dist), t_top_k, 140.0),
        (n_reflux402, t_top_k, 135.0),
        (n_dist, t_top_k, 130.0),
        (add(&n_boilup, &n_bot), t_bot_k - 4.0, 160.0),
        (n_boilup, t_bot_k + 4.0, 155.0),
        (n_bot, t_bot_k, 155.0),
        (n_dist, 313.15, 125.0),
        (n_bot, t_bot_k, 900.0),
        (n_reflux401, 326.0, 200.0),
        (n_reflux402, t_top_k, 170.0),
    ];
    let mut values = vec![0.0f64; N_VARS];
    for (s, (n, t_k, p_kpa)) in streams.iter().enumerate() {
        let flow = total(n);
        if !matches!(flow.partial_cmp(&0.0), Some(std::cmp::Ordering::Greater)) {
            return Err(format!(
                "sequential plant: non-positive flow in stream {}",
                s + 1
            ));
        }
        if let Some(slot) = values.get_mut(f_idx(s)) {
            *slot = flow;
        }
        for i in 0..NC {
            if let Some(slot) = values.get_mut(z_idx(s, i)) {
                *slot = at(n, i) / flow;
            }
        }
        if let Some(slot) = values.get_mut(t_idx(s)) {
            *slot = *t_k;
        }
        if let Some(slot) = values.get_mut(p_idx(s)) {
            *slot = *p_kpa;
        }
    }
    let unit_values: [(usize, f64); 11] = [
        (SC_RATIO, inp.sc_ratio),
        (XI_SMR, xi_smr),
        (XI_WGS, xi_wgs),
        (T_ATR, t_atr_c + 273.15),
        (XI_1, xi.first().copied().unwrap_or(0.0)),
        (XI_2, xi.get(1).copied().unwrap_or(0.0)),
        (PHI, phi),
        (T401_REFLUX_RATIO, 1.25),
        (T401_BOILUP_RATIO, t401_boilup_ratio),
        (REFLUX_RATIO, inp.reflux_ratio),
        (W_WASH, w_wash),
    ];
    for (idx, value) in unit_values {
        if let Some(slot) = values.get_mut(idx) {
            *slot = value;
        }
    }
    for i in 0..NC {
        if let Some(slot) = values.get_mut(s_idx(i)) {
            *slot = at(&splits, i);
        }
    }
    for (k, value) in column.stage_values.iter().enumerate() {
        if let Some(slot) = values.get_mut(T402_STAGE_BASE + k) {
            *slot = *value;
        }
    }
    // Model parameters (P0b) at their verified base values: the
    // sequential formulas above use the same constants, so the EO
    // residuals at this state are unchanged.
    for (k, param) in MODEL_PARAMETERS.iter().enumerate() {
        if let Some(slot) = values.get_mut(MODEL_PARAM_BASE + k) {
            *slot = param.base;
        }
    }
    // Atom vectors (C, H, O, N) per species in plant order.
    let atoms: [[f64; 4]; NC] = [
        [0.0, 2.0, 0.0, 0.0], // H2
        [1.0, 0.0, 1.0, 0.0], // CO
        [1.0, 0.0, 2.0, 0.0], // CO2
        [1.0, 4.0, 0.0, 0.0], // CH4
        [0.0, 0.0, 0.0, 2.0], // N2
        [0.0, 0.0, 2.0, 0.0], // O2
        [0.0, 2.0, 1.0, 0.0], // H2O
        [1.0, 4.0, 1.0, 0.0], // CH3OH
    ];
    let mut wash = [0.0; NC];
    set_at(&mut wash, H2O, w_wash);
    let mut imbalance = [0.0; 4];
    for (flows, sign) in [
        (&n_ng_stream, 1.0),
        (&n_stm_stream, 1.0),
        (&n_o2_stream, 1.0),
        (&n_co2_stream, 1.0),
        (&wash, 1.0),
        (&n_cond_stream, -1.0),
        (&n_purge, -1.0),
        (&n_le, -1.0),
        (&n_dist, -1.0),
        (&n_bot, -1.0),
    ] {
        for i in 0..NC {
            for (a, slot) in imbalance.iter_mut().enumerate() {
                *slot += sign
                    * at(flows, i)
                    * atoms.get(i).and_then(|row| row.get(a)).copied().unwrap_or(0.0);
            }
        }
    }
    let mass_closure_kmol_h = imbalance
        .iter()
        .fold(0.0f64, |acc, v| acc.max(v.abs()));
    Ok(PlantSeqReport {
        values,
        tear_iterations,
        vapor_frac_v401,
        vapor_frac_v402,
        compressors,
        hx_duties,
        aux,
        t401,
        mass_closure_kmol_h,
    })
}

/// Sequential inputs implied by an EO registry value vector (feed mass
/// flows from the feed streams, converter temperature/pressure, purge
/// fraction, reflux ratio).
pub fn inputs_from_values(values: &[f64]) -> PlantInputs {
    let get = |idx: usize| -> f64 {
        match values.get(idx) {
            Some(v) => *v,
            None => 0.0,
        }
    };
    let mass = |s: usize| -> f64 {
        (0..NC)
            .map(|i| get(f_idx(s)) * get(z_idx(s, i)) * mw(i))
            .sum()
    };
    PlantInputs {
        ng_kg_h: mass(0),
        sc_ratio: get(SC_RATIO),
        o2_kg_h: mass(6),
        co2_kg_h: mass(13),
        p_syn_kpa: get(p_idx(19)),
        t_syn_c: get(t_idx(19)) - 273.15,
        purge_frac: get(PHI),
        reflux_ratio: get(REFLUX_RATIO),
        t_flash_c: get(t_idx(22)) - 273.15,
    }
}

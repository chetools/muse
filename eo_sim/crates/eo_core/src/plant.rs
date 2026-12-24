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
//!   (reformer water floor, ATR atom-balance floors, separator water
//!   `min`, column feed floors) are dropped so the EO residuals are the
//!   same smooth functions the sequential solver evaluates; clamps that
//!   are active at the base case (flash split fractions) are kept
//!   through `Scalar::clamp`.
//! - The T-402 feed water floor `max(0.06 * MeOH, H2O)` of the
//!   sequential model becomes an explicit registry variable `w_wash`
//!   (T-402 feed water make-up, kmol/h) entering the column unit, so
//!   every stream balance closes while the column feed composition and
//!   refined purity match the verified model.
//! - The T-402 column enters through a smooth Fenske-shaped
//!   input-output equation (separation factor against an effective
//!   stage count linear in reflux ratio, NRTL/Antoine relative
//!   volatility at the feed composition), calibrated to the verified
//!   NRTL stage-stepping column at the base case, instead of the
//!   discontinuous stage-mismatch residual. Reflux ratio and product
//!   purity are registry variables, per `eo_sim/DESIGN.md`.
//!
//! Species order is the plant order (H2, CO, CO2, CH4, N2, O2, H2O,
//! CH3OH); molar flows are kmol/h, temperature K, pressure kPa.

use crate::linalg::solve_dense;
use crate::registry::{Equation, Variable};
use crate::sequential::solve_extents;
use eo_physics::{
    antoine_psat_kpa, equilibrium_residuals, eta_kinetic, flash_split_fraction, Scalar, CH4,
    CO, CO2, H2, H2O, MEOH, MW, N2, NC, NU1, NU2, O2, SPECIES,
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
/// Total registry variables: 506 stream + 19 unit.
pub const N_VARS: usize = N_STREAM_VARS + 19;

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

fn mw(i: usize) -> f64 {
    match MW.get(i) {
        Some(v) => *v,
        None => 0.0,
    }
}

/// Build the 525-variable registry at base values (scales from the base
/// magnitudes, so Newton steps and elasticities are relative).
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
            owner: id.clone(),
            value: base_at(f_idx(s)),
            pinned: false,
        });
        for i in 0..NC {
            vars.push(Variable {
                id: format!("{id}.z.{}", species_name(i)),
                label: format!("{label} mole fraction z of {}", species_name(i)),
                unit: "dimensionless".to_string(),
                scale: 0.1,
                owner: id.clone(),
                value: base_at(z_idx(s, i)),
                pinned: false,
            });
        }
        vars.push(Variable {
            id: format!("{id}.T"),
            label: format!("{label} temperature T"),
            unit: "K".to_string(),
            scale: 100.0,
            owner: id.clone(),
            value: base_at(t_idx(s)),
            pinned: false,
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
            owner: id.clone(),
            value: base_at(p_idx(s)),
            pinned: false,
        });
    }
    let unit_vars: [(&str, &str, &str, f64, &str); 19] = [
        (
            "sc_ratio",
            "Steam-to-carbon molar ratio sc_ratio",
            "dimensionless",
            0.2,
            "reformer",
        ),
        (
            "xi_smr",
            "Reformer steam-reforming extent xi_smr of CH4 + H2O -> CO + 3 H2",
            "kmol/h",
            500.0,
            "reformer",
        ),
        (
            "xi_wgs",
            "Reformer water-gas-shift extent xi_wgs of CO + H2O -> CO2 + H2",
            "kmol/h",
            100.0,
            "reformer",
        ),
        (
            "t_atr",
            "ATR outlet temperature t_atr",
            "K",
            100.0,
            "atr",
        ),
        (
            "xi_1",
            "Converter extent xi_1 of CO + 2 H2 -> CH3OH",
            "kmol/h",
            2000.0,
            "converter",
        ),
        (
            "xi_2",
            "Converter extent xi_2 of CO2 + 3 H2 -> CH3OH + H2O",
            "kmol/h",
            200.0,
            "converter",
        ),
        (
            "s.H2",
            "Flash vapour split fraction s of H2",
            "dimensionless",
            0.1,
            "flash",
        ),
        (
            "s.CO",
            "Flash vapour split fraction s of CO",
            "dimensionless",
            0.1,
            "flash",
        ),
        (
            "s.CO2",
            "Flash vapour split fraction s of CO2",
            "dimensionless",
            0.1,
            "flash",
        ),
        (
            "s.CH4",
            "Flash vapour split fraction s of CH4",
            "dimensionless",
            0.1,
            "flash",
        ),
        (
            "s.N2",
            "Flash vapour split fraction s of N2",
            "dimensionless",
            0.1,
            "flash",
        ),
        (
            "s.O2",
            "Flash vapour split fraction s of O2",
            "dimensionless",
            0.1,
            "flash",
        ),
        (
            "s.H2O",
            "Flash vapour split fraction s of H2O",
            "dimensionless",
            0.1,
            "flash",
        ),
        (
            "s.CH3OH",
            "Flash vapour split fraction s of CH3OH",
            "dimensionless",
            0.1,
            "flash",
        ),
        (
            "phi",
            "Purge fraction phi of separator vapour",
            "dimensionless",
            0.05,
            "purge-splitter",
        ),
        (
            "t401_reflux_ratio",
            "T-401 reflux ratio (reflux per light-ends flow)",
            "dimensionless",
            0.5,
            "t401",
        ),
        (
            "t401_boilup_ratio",
            "T-401 boilup ratio (boilup per bottoms flow)",
            "dimensionless",
            0.05,
            "t401",
        ),
        (
            "reflux_ratio",
            "T-402 reflux ratio (reflux per distillate flow)",
            "dimensionless",
            1.0,
            "t402",
        ),
        (
            "w_wash",
            "T-402 feed water make-up w_wash",
            "kmol/h",
            100.0,
            "t402",
        ),
    ];
    for (k, (id, label, unit, scale, owner)) in unit_vars.iter().enumerate() {
        vars.push(Variable {
            id: id.to_string(),
            label: label.to_string(),
            unit: unit.to_string(),
            scale: *scale,
            owner: owner.to_string(),
            value: base_at(N_STREAM_VARS + k),
            pinned: false,
        });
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
    pins.push(T401_BOILUP_RATIO);
    pins.push(REFLUX_RATIO);
    // Stream temperature/pressure specifications (0-based stream,
    // pin T, pin P); the rest follow from unit equations.
    let tp_specs: [(usize, bool, bool); 46] = [
        (0, false, false),   // s01 feed pins above
        (1, true, true),     // s02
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
        (15, true, false),   // s16 P from converter pressure
        (16, true, false),   // s17
        (17, false, false),  // s18 mixer T, P from converter
        (18, true, false),   // s19
        (19, true, true),    // s20 converter T, P (plant inputs)
        (20, true, false),   // s21
        (21, true, false),   // s22
        (22, true, false),   // s23 flash T; P from converter
        (23, false, false),  // s24 = s23 T, P
        (24, true, true),    // s25 let-down
        (25, false, false),  // s26 purge T, P equations
        (26, false, false),  // s27 recycle T, P equations
        (27, true, false),   // s28
        (28, true, true),    // s29
        (29, true, true),    // s30
        (30, true, true),    // s31
        (31, true, true),    // s32
        (32, true, true),    // s33
        (33, true, true),    // s34
        (34, true, true),    // s35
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
    /// Loop-mixer temperature: mass-weighted inlet temperature.
    MixTemp,
    /// Steam flow from the steam-to-carbon ratio.
    ScRatio,
    /// Reformer extents from the conversion correlation.
    XiSmr,
    XiWgs,
    /// Reformer effluent component balance with extents.
    ReformerComp { i: usize, scale: f64 },
    /// ATR outlet temperature correlation.
    Tatr,
    /// ATR effluent temperature equals t_atr.
    AtrStreamTemp,
    /// ATR effluent component from atom balances and correlations.
    AtrComp { i: usize, scale: f64 },
    /// Separated syngas water content (saturation at 40 C).
    SepWater { scale: f64 },
    /// Condensate water balance.
    CondWater { scale: f64 },
    /// Converter component balance with equilibrium extents and the
    /// kinetic approach factor.
    ConverterComp { i: usize, scale: f64 },
    /// Converter equilibrium residual j (1 or 2).
    ConverterEq { j: usize },
    /// Flash vapour component from the split fraction.
    FlashVapComp { i: usize, scale: f64 },
    /// Flash liquid component balance.
    FlashLiqComp { i: usize, scale: f64 },
    /// Split-fraction definition s_i - f_i(T, P) = 0.
    SplitDef { i: usize },
    /// T-402 feed water make-up definition.
    WashWater,
    /// T-402 distillate flow specification.
    DistFlow,
    /// T-402 column input-output (Fenske-shaped) equation.
    ColumnIo,
    /// T-402 bottoms component balance (i = H2O or CH3OH).
    BottomsComp { i: usize, scale: f64 },
    /// T-402 boilup component: 0.35 of reflux mass at bottoms
    /// composition.
    BoilupComp { i: usize, scale: f64 },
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
            | EqKind::ReformerComp { scale, .. }
            | EqKind::AtrComp { scale, .. }
            | EqKind::SepWater { scale }
            | EqKind::CondWater { scale }
            | EqKind::ConverterComp { scale, .. }
            | EqKind::FlashVapComp { scale, .. }
            | EqKind::FlashLiqComp { scale, .. }
            | EqKind::BottomsComp { scale, .. }
            | EqKind::BoilupComp { scale, .. } => *scale,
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
    b.copy_comp("feed-preheater", 2, 1); // s03 = s02
    // Steam flow from sc_ratio (s04 composition pinned, H2O remainder).
    b.push(
        "reformer.steam_flow".to_string(),
        "reformer",
        vec![f_idx(3), z_idx(3, H2O), SC_RATIO, f_idx(2), z_idx(2, CH4)],
        EqKind::ScRatio,
    );
    b.mix_comp("reformer", 4, 2, 3); // s05 = s03 + s04
    b.push(
        "reformer.xi_smr".to_string(),
        "reformer",
        vec![XI_SMR, SC_RATIO, f_idx(4), z_idx(4, CH4)],
        EqKind::XiSmr,
    );
    b.push(
        "reformer.xi_wgs".to_string(),
        "reformer",
        vec![XI_WGS, XI_SMR],
        EqKind::XiWgs,
    );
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
    {
        // t_atr correlation: oxygen-to-natural-gas mass ratio and
        // steam-to-carbon ratio.
        let mut vars = vec![T_ATR, f_idx(7), z_idx(7, O2), SC_RATIO, f_idx(0)];
        for i in 0..NC {
            vars.push(z_idx(0, i));
        }
        b.push("atr.t_atr".to_string(), "atr", vars, EqKind::Tatr);
    }
    b.push(
        "atr.s09.temperature".to_string(),
        "atr",
        vec![t_idx(8), T_ATR],
        EqKind::AtrStreamTemp,
    );
    for i in 0..NC {
        let scale = b.comp_scale(8);
        let vars = if i == O2 || i == MEOH {
            vec![f_idx(8), z_idx(8, i)]
        } else {
            let mut vars = vec![f_idx(8), z_idx(8, i), f_idx(5), f_idx(7), z_idx(7, O2), T_ATR, SC_RATIO];
            for k in 0..NC {
                vars.push(z_idx(5, k));
            }
            vars
        };
        b.push(
            format!("atr.s09.balance.{}", species_name(i)),
            "atr",
            vars,
            EqKind::AtrComp { i, scale },
        );
    }
    b.copy_comp("whb-cooler", 9, 8); // s10 = s09
    b.copy_comp("whb-cooler", 10, 9); // s11 = s10
    // Separator: s12 dry components copy s11, water saturates.
    for i in 0..NC {
        let scale = b.comp_scale(11);
        if i == H2O {
            let mut vars = vec![f_idx(11), z_idx(11, H2O), f_idx(10)];
            for k in 0..NC {
                if k != H2O {
                    vars.push(z_idx(10, k));
                }
            }
            b.push(
                "syngas-separator.s12.balance.H2O".to_string(),
                "syngas-separator",
                vars,
                EqKind::SepWater { scale },
            );
        } else {
            b.push(
                format!("syngas-separator.s12.balance.{}", species_name(i)),
                "syngas-separator",
                vec![f_idx(11), z_idx(11, i), f_idx(10), z_idx(10, i)],
                EqKind::CopyComp { out: 11, inp: 10, i, scale },
            );
        }
    }
    // Condensate s13: water balance, other species absent.
    for i in 0..NC {
        let scale = b.comp_scale(12);
        if i == H2O {
            b.push(
                "syngas-separator.s13.balance.H2O".to_string(),
                "syngas-separator",
                vec![
                    f_idx(12),
                    z_idx(12, H2O),
                    f_idx(10),
                    z_idx(10, H2O),
                    f_idx(11),
                    z_idx(11, H2O),
                ],
                EqKind::CondWater { scale },
            );
        } else {
            b.push(
                format!("syngas-separator.s13.balance.{}", species_name(i)),
                "syngas-separator",
                vec![f_idx(12), z_idx(12, i)],
                EqKind::ZeroComp { s: 12, i, scale },
            );
        }
    }
    b.mix_comp("co2-mixer", 14, 11, 13); // s15 = s12 + s14
    // Section B.
    b.copy_comp("syngas-compressor", 15, 14); // s16 = s15
    b.press_eq("syngas-compressor", 15, 19, 350.0);
    b.copy_comp("syngas-compressor", 16, 15); // s17 = s16
    b.press_eq("syngas-compressor", 16, 19, 250.0);
    b.mix_comp("loop-mixer", 17, 16, 27); // s18 = s17 + s28
    {
        let mut vars = vec![t_idx(17)];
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
    // Converter s19 -> s20.
    for i in 0..NC {
        let scale = b.comp_scale(19);
        let mut vars = vec![f_idx(19), z_idx(19, i), f_idx(18), z_idx(18, i)];
        let nu1 = match NU1.get(i) {
            Some(v) => *v,
            None => 0.0,
        };
        let nu2 = match NU2.get(i) {
            Some(v) => *v,
            None => 0.0,
        };
        if nu1 != 0.0 || nu2 != 0.0 {
            vars.push(t_idx(19));
            if nu1 != 0.0 {
                vars.push(XI_1);
            }
            if nu2 != 0.0 {
                vars.push(XI_2);
            }
        }
        b.push(
            format!("converter.s20.balance.{}", species_name(i)),
            "converter",
            vars,
            EqKind::ConverterComp { i, scale },
        );
    }
    for j in 1..=2usize {
        let mut vars = vec![f_idx(18)];
        for i in 0..NC {
            vars.push(z_idx(18, i));
        }
        vars.push(XI_1);
        vars.push(XI_2);
        vars.push(t_idx(19));
        vars.push(p_idx(19));
        b.push(
            format!("converter.equilibrium.{j}"),
            "converter",
            vars,
            EqKind::ConverterEq { j },
        );
    }
    b.copy_comp("effluent-cooler", 20, 19); // s21 = s20
    b.press_eq("effluent-cooler", 20, 19, -50.0);
    b.copy_comp("effluent-cooler", 21, 20); // s22 = s21
    b.press_eq("effluent-cooler", 21, 19, -100.0);
    // Flash s22 -> s23 vapour + s24 liquid.
    b.press_eq("flash", 22, 19, -150.0);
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
            vec![s_idx(i), t_idx(22), p_idx(22)],
            EqKind::SplitDef { i },
        );
    }
    b.temp_eq("flash", 23, 22, 0.0);
    b.press_eq("flash", 23, 22, 0.0);
    b.copy_comp("letdown", 24, 23); // s25 = s24
    // Purge/recycle splitter on s23.
    b.ratio_comp("purge-splitter", 25, 22, PHI, false); // s26 = phi s23
    b.temp_eq("purge-splitter", 25, 22, 0.0);
    b.press_eq("purge-splitter", 25, 19, -200.0);
    b.ratio_comp("purge-splitter", 26, 22, PHI, true); // s27 = (1-phi) s23
    b.temp_eq("purge-splitter", 26, 22, 0.0);
    b.press_eq("purge-splitter", 26, 19, -200.0);
    b.copy_comp("recycle-compressor", 27, 26); // s28 = s27
    b.press_eq("recycle-compressor", 27, 19, 300.0);
    // Section C: T-401 topping. Light ends s32 take all dissolved
    // gases and 1.5 % of the methanol; bottoms s35 take the rest.
    for i in 0..NC {
        let scale = b.comp_scale(31);
        if i == H2O {
            b.push(
                "t401.s32.balance.H2O".to_string(),
                "t401",
                vec![f_idx(31), z_idx(31, i)],
                EqKind::ZeroComp { s: 31, i, scale },
            );
        } else if i == MEOH {
            b.push(
                "t401.s32.balance.CH3OH".to_string(),
                "t401",
                vec![f_idx(31), z_idx(31, i), f_idx(24), z_idx(24, i)],
                EqKind::ConstRatioComp { out: 31, inp: 24, i, k: 0.015, scale },
            );
        } else {
            b.push(
                format!("t401.s32.balance.{}", species_name(i)),
                "t401",
                vec![f_idx(31), z_idx(31, i), f_idx(24), z_idx(24, i)],
                EqKind::CopyComp { out: 31, inp: 24, i, scale },
            );
        }
    }
    b.ratio_comp("t401", 30, 31, T401_REFLUX_RATIO, false); // s31 reflux
    b.mix_comp("t401", 28, 30, 31); // s29 overhead = reflux + light ends
    b.copy_comp("t401", 29, 28); // s30 condensed overhead
    b.copy_comp("t401", 44, 30); // s45 pumped reflux
    for i in 0..NC {
        let scale = b.comp_scale(34);
        if i == MEOH {
            b.push(
                "t401.s35.balance.CH3OH".to_string(),
                "t401",
                vec![f_idx(34), z_idx(34, i), f_idx(24), z_idx(24, i)],
                EqKind::ConstRatioComp { out: 34, inp: 24, i, k: 0.985, scale },
            );
        } else if i == H2O {
            b.push(
                "t401.s35.balance.H2O".to_string(),
                "t401",
                vec![f_idx(34), z_idx(34, i), f_idx(24), z_idx(24, i)],
                EqKind::CopyComp { out: 34, inp: 24, i, scale },
            );
        } else {
            b.push(
                format!("t401.s35.balance.{}", species_name(i)),
                "t401",
                vec![f_idx(34), z_idx(34, i)],
                EqKind::ZeroComp { s: 34, i, scale },
            );
        }
    }
    b.ratio_comp("t401", 33, 34, T401_BOILUP_RATIO, false); // s34 boilup
    b.mix_comp("t401", 32, 33, 34); // s33 bottoms to reboiler
    // T-402 refining.
    b.push(
        "t402.w_wash".to_string(),
        "t402",
        vec![W_WASH, f_idx(34), z_idx(34, MEOH), z_idx(34, H2O)],
        EqKind::WashWater,
    );
    b.push(
        "t402.distillate_flow".to_string(),
        "t402",
        vec![f_idx(38), f_idx(34), z_idx(34, MEOH)],
        EqKind::DistFlow,
    );
    b.push(
        "t402.column_io".to_string(),
        "t402",
        vec![
            z_idx(38, MEOH),
            f_idx(38),
            f_idx(34),
            z_idx(34, MEOH),
            W_WASH,
            REFLUX_RATIO,
        ],
        EqKind::ColumnIo,
    );
    // Distillate s39: binary MeOH/H2O (purity from column equation,
    // flow from the distillate specification, summation closes z).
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
    // Bottoms s42: binary, component balances against feed + wash.
    for i in 0..NC {
        let scale = b.comp_scale(41);
        if i == MEOH || i == H2O {
            let mut vars = vec![
                f_idx(41),
                z_idx(41, i),
                f_idx(38),
                z_idx(38, i),
                f_idx(34),
                z_idx(34, i),
            ];
            if i == H2O {
                vars.push(W_WASH);
            }
            b.push(
                format!("t402.s42.balance.{}", species_name(i)),
                "t402",
                vars,
                EqKind::BottomsComp { i, scale },
            );
        } else {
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
    for i in 0..NC {
        let scale = b.comp_scale(40);
        let mut vars = vec![f_idx(40), z_idx(40, i), f_idx(37), z_idx(41, i)];
        for k in 0..NC {
            vars.push(z_idx(38, k));
            vars.push(z_idx(41, k));
        }
        b.push(
            format!("t402.s41.balance.{}", species_name(i)),
            "t402",
            vars,
            EqKind::BoilupComp { i, scale },
        );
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

/// Mass flow of stream `s`, kg/h.
fn mass_flow<S: Scalar>(x: &[S], s: usize) -> S {
    let mut total = S::c(0.0);
    for i in 0..NC {
        total = total + comp(x, s, i) * S::c(mw(i));
    }
    total
}

/// NRTL activity coefficients (gamma_MeOH, gamma_H2O) at methanol mole
/// fraction `x1` and temperature `t_k` (K), verified-model parameters.
fn nrtl_gamma<S: Scalar>(x1_in: S, t_k: S) -> (S, S) {
    let x1 = x1_in.clamp(1e-12, 1.0 - 1e-12);
    let x2 = S::c(1.0) - x1;
    let alpha = 0.2994;
    let tau12 = S::c(-0.35) + S::c(115.0) / t_k;
    let tau21 = S::c(0.92) + S::c(125.0) / t_k;
    let g12 = (S::c(-alpha) * tau12).exp();
    let g21 = (S::c(-alpha) * tau21).exp();
    let d1 = x1 + x2 * g21;
    let d2 = x2 + x1 * g12;
    let ln_g1 = x2 * x2 * (tau21 * (g21 / d1).powi(2) + tau12 * g12 / (d2 * d2));
    let ln_g2 = x1 * x1 * (tau12 * (g12 / d2).powi(2) + tau21 * g21 / (d1 * d1));
    (ln_g1.exp(), ln_g2.exp())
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
        let (g1, g2) = nrtl_gamma(x1, t_k);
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

/// MeOH/H2O relative volatility at methanol mole fraction `x1` and the
/// column mean pressure 157.5 kPa, NRTL/Antoine at the approximate
/// bubble temperature (linear boiling-point interpolation).
fn alpha_meoh_h2o<S: Scalar>(x1_in: S) -> S {
    let x1 = x1_in.clamp(1e-9, 1.0 - 1e-9);
    let bp_m = boiling_point_c(false, 157.5);
    let bp_w = boiling_point_c(true, 157.5);
    let t_c = x1 * S::c(bp_m) + (S::c(1.0) - x1) * S::c(bp_w);
    let t_k = t_c + S::c(273.15);
    let (g1, g2) = nrtl_gamma(x1, t_k);
    (g1 * antoine_psat_kpa(false, t_k)) / (g2 * antoine_psat_kpa(true, t_k))
}

/// Effective stage count intercept: `N_eff = NEFF0 + 9 * reflux_ratio`,
/// calibrated so the column equation reproduces the verified NRTL
/// column distillate purity at the base case.
pub const NEFF0: f64 = 2.76;

/// T-402 column input-output residual (dimensionless, divided by 10):
/// Fenske separation factor between distillate purity `x_d` and
/// bottoms methanol fraction `x_b` (from the component balance)
/// against `N_eff ln alpha` at the feed composition. `me_feed` is the
/// methanol feed flow (kmol/h), `f_col` the total column feed
/// including wash water, `d_flow` the distillate flow.
fn column_io_residual<S: Scalar>(
    x_d_in: S,
    me_feed: S,
    f_col: S,
    d_flow: S,
    reflux: S,
) -> S {
    // Soft clamps (smooth maximum with a 1e-7 floor) so Newton steps
    // that overshoot purity 1 keep a usable derivative.
    let soft_floor = |v: S| -> S {
        let eps = S::c(1e-7);
        S::c(0.5) * (v + (v * v + S::c(4.0) * eps * eps).sqrt())
    };
    let q_d = soft_floor(S::c(1.0) - x_d_in);
    let x_d = S::c(1.0) - q_d;
    let x_b_raw = (me_feed - d_flow * x_d) / (f_col - d_flow);
    let x_b = S::c(1.0) - soft_floor(S::c(1.0) - soft_floor(x_b_raw));
    let z_feed = me_feed / f_col;
    let n_eff = S::c(NEFF0) + S::c(9.0) * reflux;
    let separation =
        (x_d / (S::c(1.0) - x_d)).ln() + ((S::c(1.0) - x_b) / x_b).ln();
    (separation - n_eff * alpha_meoh_h2o(z_feed).ln()) / S::c(10.0)
}

/// Evaluate all scaled residuals at registry values `x`, generic over
/// `Scalar`. Output order matches [`build_equations`].
pub fn residuals<S: Scalar>(x: &[S], kinds: &[EqKind]) -> Vec<S> {
    let mut out: Vec<S> = Vec::with_capacity(kinds.len());
    for kind in kinds {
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
            EqKind::MixTemp => {
                // s18 (index 17) from s17 (16) at 45 C and s28 (27) at
                // 55 C, mass-weighted, as in the stream assembly.
                let m17 = mass_flow(x, 16);
                let m28 = mass_flow(x, 27);
                let m18 = mass_flow(x, 17);
                ((gv(x, t_idx(17)) - S::c(273.15)) * m18
                    - S::c(45.0) * m17
                    - S::c(55.0) * m28)
                    / S::c(80_000_000.0)
            }
            EqKind::ScRatio => {
                (comp(x, 3, H2O) - gv(x, SC_RATIO) * comp(x, 2, CH4)) / S::c(1000.0)
            }
            EqKind::XiSmr => {
                let conv = (S::c(0.32) * (gv(x, SC_RATIO) / S::c(0.703)).powf(0.35))
                    .clamp(0.18, 0.55);
                (gv(x, XI_SMR) - conv * comp(x, 4, CH4)) / S::c(1000.0)
            }
            EqKind::XiWgs => {
                (gv(x, XI_WGS) - S::c(0.25) * gv(x, XI_SMR)) / S::c(1000.0)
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
                let o2_kg = comp(x, 7, O2) * S::c(mw(O2));
                let ng_kg = mass_flow(x, 0);
                let o2_ref = S::c(22000.0) * (ng_kg / S::c(38000.0));
                let t_atr_c = (S::c(1050.0)
                    + S::c(520.0) * (o2_kg / o2_ref - S::c(1.0))
                    - S::c(110.0) * (gv(x, SC_RATIO) - S::c(0.703)))
                .clamp(750.0, 1350.0);
                (gv(x, T_ATR) - (t_atr_c + S::c(273.15))) / S::c(100.0)
            }
            EqKind::AtrStreamTemp => (gv(x, t_idx(8)) - gv(x, T_ATR)) / S::c(100.0),
            EqKind::AtrComp { i, scale } => {
                // Atom totals from reformer effluent s06 plus oxygen s08.
                let c_tot = comp(x, 5, CO) + comp(x, 5, CO2) + comp(x, 5, CH4)
                    + comp(x, 5, MEOH);
                let h_tot = S::c(2.0) * comp(x, 5, H2)
                    + S::c(4.0) * comp(x, 5, CH4)
                    + S::c(2.0) * comp(x, 5, H2O)
                    + S::c(4.0) * comp(x, 5, MEOH);
                let o_tot = comp(x, 5, CO)
                    + S::c(2.0) * comp(x, 5, CO2)
                    + comp(x, 5, H2O)
                    + comp(x, 5, MEOH)
                    + S::c(2.0) * comp(x, 7, O2);
                let t_atr_c = gv(x, T_ATR) - S::c(273.15);
                let slip = (S::c(0.025)
                    * (S::c(-0.0085) * (t_atr_c - S::c(1050.0))).exp())
                .clamp(0.005, 0.25);
                let ch4_out = slip * c_tot;
                let c_ox = c_tot - ch4_out;
                let f_co2 = (S::c(0.175)
                    + S::c(0.14) * (gv(x, SC_RATIO) - S::c(0.703))
                    - S::c(0.00025) * (t_atr_c - S::c(1050.0)))
                .clamp(0.08, 0.45);
                let co2_out = f_co2 * c_ox;
                let co_out = c_ox - co2_out;
                let h2o_out = o_tot - co_out - S::c(2.0) * co2_out;
                let h2_out =
                    S::c(0.5) * (h_tot - S::c(4.0) * ch4_out - S::c(2.0) * h2o_out);
                let formula = match *i {
                    H2 => h2_out,
                    CO => co_out,
                    CO2 => co2_out,
                    CH4 => ch4_out,
                    N2 => comp(x, 5, N2),
                    H2O => h2o_out,
                    _ => S::c(0.0),
                };
                (comp(x, 8, *i) - formula) / S::c(*scale)
            }
            EqKind::SepWater { scale } => {
                let mut n_dry = S::c(0.0);
                for k in 0..NC {
                    if k != H2O {
                        n_dry = n_dry + comp(x, 10, k);
                    }
                }
                let psat = antoine_psat_kpa(true, S::c(313.15));
                (comp(x, 11, H2O) - n_dry * psat / S::c(3350.0)) / S::c(*scale)
            }
            EqKind::CondWater { scale } => {
                (comp(x, 12, H2O) - (comp(x, 10, H2O) - comp(x, 11, H2O)))
                    / S::c(*scale)
            }
            EqKind::ConverterComp { i, scale } => {
                let eta = eta_kinetic(gv(x, t_idx(19)));
                let nu1 = match NU1.get(*i) {
                    Some(v) => *v,
                    None => 0.0,
                };
                let nu2 = match NU2.get(*i) {
                    Some(v) => *v,
                    None => 0.0,
                };
                let reaction =
                    eta * (S::c(nu1) * gv(x, XI_1) + S::c(nu2) * gv(x, XI_2));
                (comp(x, 19, *i) - comp(x, 18, *i) - reaction) / S::c(*scale)
            }
            EqKind::ConverterEq { j } => {
                let mut n_in = [S::c(0.0); NC];
                for i in 0..NC {
                    if let Some(slot) = n_in.get_mut(i) {
                        *slot = comp(x, 18, i);
                    }
                }
                let eq = equilibrium_residuals(
                    &n_in,
                    gv(x, XI_1),
                    gv(x, XI_2),
                    gv(x, t_idx(19)),
                    gv(x, p_idx(19)),
                );
                match eq.get(if *j == 1 { 0 } else { 1 }) {
                    Some(v) => *v,
                    None => S::c(0.0),
                }
            }
            EqKind::FlashVapComp { i, scale } => {
                (comp(x, 22, *i) - gv(x, s_idx(*i)) * comp(x, 21, *i)) / S::c(*scale)
            }
            EqKind::FlashLiqComp { i, scale } => {
                (comp(x, 23, *i) - (comp(x, 21, *i) - comp(x, 22, *i))) / S::c(*scale)
            }
            EqKind::SplitDef { i } => {
                gv(x, s_idx(*i))
                    - flash_split_fraction(*i, gv(x, t_idx(22)), gv(x, p_idx(22)))
            }
            EqKind::WashWater => {
                (gv(x, W_WASH) - S::c(0.06) * comp(x, 34, MEOH) + comp(x, 34, H2O))
                    / S::c(100.0)
            }
            EqKind::DistFlow => {
                (gv(x, f_idx(38)) - S::c(0.9985) * comp(x, 34, MEOH)) / S::c(1000.0)
            }
            EqKind::ColumnIo => column_io_residual(
                gv(x, z_idx(38, MEOH)),
                comp(x, 34, MEOH),
                gv(x, f_idx(34)) + gv(x, W_WASH),
                gv(x, f_idx(38)),
                gv(x, REFLUX_RATIO),
            ),
            EqKind::BottomsComp { i, scale } => {
                let wash = if *i == H2O { gv(x, W_WASH) } else { S::c(0.0) };
                (comp(x, 41, *i) + comp(x, 38, *i) - comp(x, 34, *i) - wash)
                    / S::c(*scale)
            }
            EqKind::BoilupComp { i, scale } => {
                // F41 z41,i = 0.35 * F38 * (MW_dist / MW_bot) * z42,i.
                let mut mw_dist = S::c(0.0);
                let mut mw_bot = S::c(0.0);
                for k in 0..NC {
                    mw_dist = mw_dist + gv(x, z_idx(38, k)) * S::c(mw(k));
                    mw_bot = mw_bot + gv(x, z_idx(41, k)) * S::c(mw(k));
                }
                (comp(x, 40, *i)
                    - S::c(0.35) * gv(x, f_idx(37)) * (mw_dist / mw_bot)
                        * gv(x, z_idx(41, *i)))
                    / S::c(*scale)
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
        }
    }
}

/// Sequential plant result: full registry value vector.
#[derive(Clone, Debug)]
pub struct PlantSeqReport {
    pub values: Vec<f64>,
    pub tear_iterations: usize,
}

fn total(n: &[f64; NC]) -> f64 {
    n.iter().sum()
}

fn mass_of(n: &[f64; NC]) -> f64 {
    (0..NC).map(|i| at(n, i) * mw(i)).sum()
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

/// Solve the full plant sequentially (flowsheet order): Section A
/// reformer/ATR/separator correlations, Section B synthesis loop with
/// the recycle component flows as tear variables converged by damped
/// Newton to below 1e-10 kmol/h, Section C topping split and the
/// T-402 column input-output equation solved by bisection. The same
/// smooth functions as the EO residuals, so Layer 1 residuals at this
/// state are at round-off level.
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
    {
        return Err("sequential plant: inputs outside the physical range".to_string());
    }
    // ---- Section A ----
    let mw_ng = 0.985 * mw(CH4) + 0.015 * mw(N2);
    let n_ng = inp.ng_kg_h / mw_ng;
    let n_ch4_in = 0.985 * n_ng;
    let n_n2_in = 0.015 * n_ng;
    let n_stm_in = inp.sc_ratio * n_ch4_in;
    let n_o2_in = inp.o2_kg_h / mw(O2);
    let n_co2_add = inp.co2_kg_h / mw(CO2);
    let conv_r401 = (0.32 * (inp.sc_ratio / 0.703).powf(0.35)).clamp(0.18, 0.55);
    let xi_smr = conv_r401 * n_ch4_in;
    let xi_wgs = 0.25 * xi_smr;
    let mut n_r401 = [0.0; NC];
    set_at(&mut n_r401, H2, 3.0 * xi_smr + xi_wgs);
    set_at(&mut n_r401, CO, xi_smr - xi_wgs);
    set_at(&mut n_r401, CO2, xi_wgs);
    set_at(&mut n_r401, CH4, n_ch4_in - xi_smr);
    set_at(&mut n_r401, N2, n_n2_in);
    set_at(&mut n_r401, H2O, n_stm_in - xi_smr - xi_wgs);
    let o2_ref = 22000.0 * (inp.ng_kg_h / 38000.0);
    let t_atr_c = (1050.0 + 520.0 * (inp.o2_kg_h / o2_ref.max(1.0) - 1.0)
        - 110.0 * (inp.sc_ratio - 0.703))
        .clamp(750.0, 1350.0);
    let slip_frac = (0.025 * (-0.0085 * (t_atr_c - 1050.0)).exp()).clamp(0.005, 0.25);
    let n_ch4_out = slip_frac * n_ch4_in;
    let c_tot = n_ch4_in;
    let h_tot = 4.0 * n_ch4_in + 2.0 * n_stm_in;
    let o_tot = n_stm_in + 2.0 * n_o2_in;
    let c_ox = c_tot - n_ch4_out;
    let f_co2_atr = (0.175 + 0.14 * (inp.sc_ratio - 0.703)
        - 0.00025 * (t_atr_c - 1050.0))
        .clamp(0.08, 0.45);
    let n_co2_atr = f_co2_atr * c_ox;
    let n_co_atr = c_ox - n_co2_atr;
    let n_h2o_atr = o_tot - n_co_atr - 2.0 * n_co2_atr;
    let n_h2_atr = 0.5 * (h_tot - 4.0 * n_ch4_out - 2.0 * n_h2o_atr);
    let mut n_atr = [0.0; NC];
    set_at(&mut n_atr, H2, n_h2_atr);
    set_at(&mut n_atr, CO, n_co_atr);
    set_at(&mut n_atr, CO2, n_co2_atr);
    set_at(&mut n_atr, CH4, n_ch4_out);
    set_at(&mut n_atr, N2, n_n2_in);
    set_at(&mut n_atr, H2O, n_h2o_atr);
    let psat_w40 = antoine_psat_kpa(true, 313.15);
    let n_dry = n_h2_atr + n_co_atr + n_co2_atr + n_ch4_out + n_n2_in;
    let n_w_vap = n_dry * (psat_w40 / 3350.0);
    let n_cond = n_h2o_atr - n_w_vap;
    let mut n_sep = n_atr;
    set_at(&mut n_sep, H2O, n_w_vap);
    let mut n_fresh = n_sep;
    let fresh_co2 = at(&n_fresh, CO2) + n_co2_add;
    set_at(&mut n_fresh, CO2, fresh_co2);
    // ---- Section B: recycle tear Newton ----
    let t_conv_k = inp.t_syn_c + 273.15;
    let p_sep = inp.p_syn_kpa - 150.0;
    let phi = inp.purge_frac;
    let eval_loop = |recycle: &[f64; NC],
                     xi_warm: &mut [f64; 2]|
     -> Result<([f64; NC], [f64; NC], [f64; NC], [f64; NC], [f64; NC], [f64; 2], [f64; NC]), String> {
        let feed = add(&n_fresh, recycle);
        let xi = solve_extents(&feed, t_conv_k, inp.p_syn_kpa, *xi_warm)?;
        *xi_warm = xi;
        let eta = eta_kinetic::<f64>(t_conv_k);
        let mut converted = [0.0; NC];
        for i in 0..NC {
            let nu1 = match NU1.get(i) {
                Some(v) => *v,
                None => 0.0,
            };
            let nu2 = match NU2.get(i) {
                Some(v) => *v,
                None => 0.0,
            };
            let reaction = eta
                * (nu1 * xi.first().copied().unwrap_or(0.0)
                    + nu2 * xi.get(1).copied().unwrap_or(0.0));
            set_at(&mut converted, i, at(&feed, i) + reaction);
        }
        let mut splits = [0.0; NC];
        let mut vapour = [0.0; NC];
        let mut crude = [0.0; NC];
        for i in 0..NC {
            let s = flash_split_fraction::<f64>(i, 313.15, p_sep);
            set_at(&mut splits, i, s);
            set_at(&mut vapour, i, s * at(&converted, i));
            set_at(&mut crude, i, (1.0 - s) * at(&converted, i));
        }
        let recycle_new = scale_n(&vapour, 1.0 - phi);
        Ok((feed, converted, vapour, crude, recycle_new, xi, splits))
    };
    let fresh_total = total(&n_fresh);
    let scale = fresh_total / 8400.72334650526;
    let base_guess: [f64; NC] = [
        59673.0, 678.0, 12516.0, 1498.0, 976.0, 0.0, 3.0, 28.0,
    ];
    let mut recycle = scale_n(&base_guess, scale);
    let mut xi_warm = [0.5 * (at(&n_fresh, CO) + at(&recycle, CO)), 0.0];
    let mut state = eval_loop(&recycle, &mut xi_warm)?;
    let tear_residual = |st: &([f64; NC], [f64; NC], [f64; NC], [f64; NC], [f64; NC], [f64; 2], [f64; NC]),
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
    for _ in 0..50 {
        let r_max = residual.iter().fold(0.0f64, |acc, v| acc.max(v.abs()));
        if r_max < 1e-10 {
            break;
        }
        tear_iterations += 1;
        let mut jac: Vec<Vec<f64>> = vec![vec![0.0; NC]; NC];
        for j in 0..NC {
            let h = (1e-7 * at(&recycle, j).abs()).max(1e-6);
            let mut perturbed = recycle;
            set_at(&mut perturbed, j, at(&recycle, j) + h);
            let p_state = eval_loop(&perturbed, &mut xi_warm)?;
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
            None => return Err("sequential plant tear: singular Jacobian".to_string()),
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
                if let Ok(cand_state) = eval_loop(&cand, &mut xi_warm) {
                    let cand_residual = tear_residual(&cand_state, &cand);
                    if merit(&cand_residual) < current_merit {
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
        if !accepted {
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
    let (n_feed, n_converted, n_vapour, n_crude, _recycle_new, xi, splits) = state;
    let n_purge = scale_n(&n_vapour, phi);
    // ---- Section C ----
    let mut n_le = [0.0; NC];
    let mut n_top_bot = [0.0; NC];
    for i in 0..NC {
        match i {
            MEOH => {
                set_at(&mut n_le, i, 0.015 * at(&n_crude, i));
                set_at(&mut n_top_bot, i, 0.985 * at(&n_crude, i));
            }
            H2O => set_at(&mut n_top_bot, i, at(&n_crude, i)),
            _ => set_at(&mut n_le, i, at(&n_crude, i)),
        }
    }
    let me_feed = at(&n_top_bot, MEOH);
    let w_wash = 0.06 * me_feed - at(&n_top_bot, H2O);
    let f_col = total(&n_top_bot) + w_wash;
    let d_flow = 0.9985 * me_feed;
    // Distillate purity from the column input-output equation.
    let column_residual = |x_d: f64| -> f64 {
        column_io_residual::<f64>(x_d, me_feed, f_col, d_flow, inp.reflux_ratio)
    };
    let (mut lo, mut hi) = (1e-12f64, 1.0 - 1e-12);
    if column_residual(lo) > 0.0 {
        return Err("sequential plant column: purity root not bracketed".to_string());
    }
    if column_residual(hi) < 0.0 {
        // Reflux so high the distillate is pure to the soft-clamp
        // floor; purity is 1 at every reported precision.
        lo = hi;
    }
    for _ in 0..200 {
        let mid = 0.5 * (lo + hi);
        if column_residual(mid) < 0.0 {
            lo = mid;
        } else {
            hi = mid;
        }
        if hi - lo < 1e-15 {
            break;
        }
    }
    let x_d = 0.5 * (lo + hi);
    let mut n_dist = [0.0; NC];
    set_at(&mut n_dist, MEOH, d_flow * x_d);
    set_at(&mut n_dist, H2O, d_flow * (1.0 - x_d));
    let mut n_bot = [0.0; NC];
    set_at(&mut n_bot, MEOH, me_feed - at(&n_dist, MEOH));
    set_at(
        &mut n_bot,
        H2O,
        at(&n_top_bot, H2O) + w_wash - at(&n_dist, H2O),
    );
    let x_b = if total(&n_bot) > 0.0 {
        at(&n_bot, MEOH) / total(&n_bot)
    } else {
        0.0
    };
    let t_top_k = bubble_t_k::<f64>(x_d, 145.0);
    let t_bot_k = bubble_t_k::<f64>(x_b, 170.0);
    let n_reflux402 = scale_n(&n_dist, inp.reflux_ratio);
    let mw_dist = mass_of(&n_dist) / total(&n_dist).max(1e-12);
    let mw_bot = mass_of(&n_bot) / total(&n_bot).max(1e-12);
    let f_boilup = 0.35 * total(&n_reflux402) * mw_dist / mw_bot.max(1e-12);
    let n_boilup = scale_n(&n_bot, f_boilup / total(&n_bot).max(1e-12));
    // ---- Assemble streams (component flows, T K, P kPa) ----
    let mut n_ng_stream = [0.0; NC];
    set_at(&mut n_ng_stream, CH4, n_ch4_in);
    set_at(&mut n_ng_stream, N2, n_n2_in);
    let mut n_stm_stream = [0.0; NC];
    set_at(&mut n_stm_stream, H2O, n_stm_in);
    let mut n_o2_stream = [0.0; NC];
    set_at(&mut n_o2_stream, O2, n_o2_in);
    let mut n_cond_stream = [0.0; NC];
    set_at(&mut n_cond_stream, H2O, n_cond);
    let mut n_co2_stream = [0.0; NC];
    set_at(&mut n_co2_stream, CO2, n_co2_add);
    let t_mix_c = (mass_of(&n_fresh) * 45.0 + mass_of(&recycle) * 55.0)
        / mass_of(&n_feed).max(1.0);
    let p_syn = inp.p_syn_kpa;
    let streams: [([f64; NC], f64, f64); N_STREAMS] = [
        (n_ng_stream, 298.15, 2800.0),
        (n_ng_stream, 353.15, 4200.0),
        (n_ng_stream, 653.15, 4100.0),
        (n_stm_stream, 653.15, 4200.0),
        (add(&n_ng_stream, &n_stm_stream), 653.15, 4050.0),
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
        (n_fresh, 403.15, p_syn + 350.0),
        (n_fresh, 318.15, p_syn + 250.0),
        (n_feed, t_mix_c + 273.15, p_syn + 200.0),
        (n_feed, 493.15, p_syn + 150.0),
        (n_converted, t_conv_k, p_syn),
        (n_converted, 393.15, p_syn - 50.0),
        (n_converted, 313.15, p_syn - 100.0),
        (n_vapour, 313.15, p_sep),
        (n_crude, 313.15, p_sep),
        (n_crude, 315.15, 190.0),
        (n_purge, 313.15, p_syn - 200.0),
        (recycle, 313.15, p_syn - 200.0),
        (recycle, 328.15, p_syn + 300.0),
        (scale_n(&n_le, 2.25), 348.15, 180.0),
        (scale_n(&n_le, 2.25), 328.15, 170.0),
        (scale_n(&n_le, 1.25), 328.15, 165.0),
        (n_le, 328.15, 160.0),
        (scale_n(&n_top_bot, 1.11), 368.15, 190.0),
        (scale_n(&n_top_bot, 0.11), 378.15, 185.0),
        (n_top_bot, 373.15, 185.0),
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
        (scale_n(&n_le, 1.25), 328.15, 200.0),
        (n_reflux402, t_top_k, 170.0),
    ];
    let mut values = vec![0.0f64; N_VARS];
    for (s, (n, t_k, p_kpa)) in streams.iter().enumerate() {
        let flow = total(n);
        if !(flow > 0.0) {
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
        (T401_BOILUP_RATIO, 0.11),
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
    Ok(PlantSeqReport {
        values,
        tear_iterations,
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
    }
}

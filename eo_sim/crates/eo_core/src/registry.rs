//! Variable and equation registry for the four-unit recycle loop, exactly
//! as frozen in `eo_sim/DESIGN.md`: 7 streams, 88 variables, 75 equations.
//!
//! Stream state is `(F, z_1..z_Nc, T, P)`: total molar flow `F` (kmol/h),
//! mole fractions `z_i` (dimensionless), temperature `T` (K), pressure `P`
//! (kPa). Residuals are dimensionless after scaling: component balances
//! divide by 10 000 kmol/h, temperatures by 100 K, pressures by 1 000 kPa,
//! and summation, equilibrium, and split residuals are dimensionless.

use eo_physics::{
    eta_kinetic, Scalar, NC,
    NU1, NU2, SPECIES,
};

/// Number of streams.
use crate::replica_thermo::{replica_equilibrium_residuals as equilibrium_residuals, replica_flash_split as flash_split_fraction, replica_molar_enthalpy as molar_enthalpy_j_mol};

pub const N_STREAMS: usize = 7;
/// Number of registry variables.
pub const N_VARS: usize = 88;
/// Number of model equations.
pub const N_EQS: usize = 75;

pub const FRESH: usize = 0;
pub const RECYCLE: usize = 1;
pub const MIXED: usize = 2;
pub const CONVERTED: usize = 3;
pub const VAPOUR: usize = 4;
pub const CRUDE: usize = 5;
pub const PURGE: usize = 6;

/// Stream identifiers in registry order.
pub const STREAM_IDS: [&str; N_STREAMS] = [
    "fresh", "recycle", "mixed", "converted", "vapour", "crude", "purge",
];
/// Stream labels in registry order.
pub const STREAM_LABELS: [&str; N_STREAMS] = [
    "Fresh feed",
    "Recycle",
    "Converter feed (mixed)",
    "Converter outlet",
    "Flash vapour",
    "Crude methanol (liquid)",
    "Purge",
];

/// Variables per stream: F, z[8], T, P.
pub const VARS_PER_STREAM: usize = 11;
/// Index of converter extent xi_1 (kmol/h).
pub const XI_1: usize = 77;
/// Index of converter extent xi_2 (kmol/h).
pub const XI_2: usize = 78;
/// Index of purge fraction phi (dimensionless).
pub const PHI: usize = 87;

/// Registry index of stream `s` total molar flow F (kmol/h).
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
/// Registry index of flash vapour split fraction s_i for species `i`.
pub fn s_idx(i: usize) -> usize {
    79 + i
}

/// One registry variable.
#[derive(Clone, Debug)]
pub struct Variable {
    pub id: String,
    pub label: String,
    pub unit: String,
    /// Typical magnitude, used for Newton column scaling.
    pub scale: f64,
    /// Practical operating span `delta_span` in the variable's own
    /// units (Phase 3): the range an operator would actually move it,
    /// used to normalise adjoint elasticity.
    pub span: f64,
    /// Lever group: `"unit_lever"` for a unit operating specification
    /// (ratio, fraction, unit outlet temperature/pressure),
    /// `"stream_input"` for a feed-stream input, or
    /// `"model_parameter"` for a promoted macroscopic calibration
    /// parameter (plant model only, P0b). In adjoint screening the
    /// active ordering is `unit_lever`, then `stream_input`, then
    /// `model_parameter`.
    pub group: String,
    /// Owning stream identifier, or unit identifier for unit variables.
    pub owner: String,
    pub value: f64,
    pub pinned: bool,
    /// Verified base-case value of the variable, in the variable's
    /// own units. For a model parameter this is the calibration
    /// value at which the model reproduces the verified base case.
    pub base_value: f64,
    /// Hard lower bound `min` in the variable's own units, when the
    /// variable carries one (model parameters do). A set or swap
    /// value below `min` is rejected, never clamped.
    pub min_value: Option<f64>,
    /// Hard upper bound `max` in the variable's own units, when the
    /// variable carries one (model parameters do). A set or swap
    /// value above `max` is rejected, never clamped.
    pub max_value: Option<f64>,
}

/// One model equation: identity, owning unit, incidence row (variable
/// indices it touches), and the residual divisor that makes the residual
/// dimensionless. Residual values come from [`residuals`], whose output
/// order matches the equation order from [`build_equations`].
#[derive(Clone, Debug)]
pub struct Equation {
    pub id: String,
    pub unit: String,
    pub vars: Vec<usize>,
    pub scale: f64,
}

fn species_name(i: usize) -> &'static str {
    match SPECIES.get(i) {
        Some(name) => name,
        None => "?",
    }
}

fn stream_id(s: usize) -> &'static str {
    match STREAM_IDS.get(s) {
        Some(id) => id,
        None => "?",
    }
}

fn stream_label(s: usize) -> &'static str {
    match STREAM_LABELS.get(s) {
        Some(label) => label,
        None => "?",
    }
}

/// Build the 88-variable registry with zero values and no pins.
pub fn build_variables() -> Vec<Variable> {
    let mut vars: Vec<Variable> = Vec::with_capacity(N_VARS);
    for s in 0..N_STREAMS {
        vars.push(Variable {
            id: format!("{}.F", stream_id(s)),
            label: format!("{} total molar flow F", stream_label(s)),
            unit: "kmol/h".to_string(),
            scale: 20_000.0,
            span: 2_000.0,
            group: "stream_input".to_string(),
            owner: stream_id(s).to_string(),
            value: 0.0,
            pinned: false,
            base_value: 0.0,
            min_value: None,
            max_value: None,
        });
        for i in 0..NC {
            vars.push(Variable {
                id: format!("{}.z.{}", stream_id(s), species_name(i)),
                label: format!(
                    "{} mole fraction z of {}",
                    stream_label(s),
                    species_name(i)
                ),
                unit: "dimensionless".to_string(),
                scale: 0.1,
                span: 0.05,
                group: "stream_input".to_string(),
                owner: stream_id(s).to_string(),
                value: 0.0,
                pinned: false,
                base_value: 0.0,
                min_value: None,
                max_value: None,
            });
        }
        // Converter outlet and flash vapour temperatures are unit
        // operating specifications; the fresh pressure sets the loop
        // (converter) pressure, so it is a unit lever too. The fresh
        // temperature is a feed-stream input.
        let t_group = if s == CONVERTED || s == VAPOUR {
            "unit_lever"
        } else {
            "stream_input"
        };
        let t_span = if s == CONVERTED { 30.0 } else { 20.0 };
        vars.push(Variable {
            id: format!("{}.T", stream_id(s)),
            label: format!("{} temperature T", stream_label(s)),
            unit: "K".to_string(),
            scale: 100.0,
            span: t_span,
            group: t_group.to_string(),
            owner: stream_id(s).to_string(),
            value: 0.0,
            pinned: false,
            base_value: 0.0,
            min_value: None,
            max_value: None,
        });
        let p_group = if s == FRESH || s == CONVERTED || s == VAPOUR {
            "unit_lever"
        } else {
            "stream_input"
        };
        vars.push(Variable {
            id: format!("{}.P", stream_id(s)),
            label: format!("{} pressure P", stream_label(s)),
            unit: "kPa".to_string(),
            scale: 1_000.0,
            span: 1_000.0,
            group: p_group.to_string(),
            owner: stream_id(s).to_string(),
            value: 0.0,
            pinned: false,
            base_value: 0.0,
            min_value: None,
            max_value: None,
        });
    }
    vars.push(Variable {
        id: "xi_1".to_string(),
        label: "Converter extent xi_1 of CO + 2 H2 -> CH3OH".to_string(),
        unit: "kmol/h".to_string(),
        scale: 2_000.0,
        span: 500.0,
        group: "unit_lever".to_string(),
        owner: "converter".to_string(),
        value: 0.0,
        pinned: false,
        base_value: 0.0,
        min_value: None,
        max_value: None,
    });
    vars.push(Variable {
        id: "xi_2".to_string(),
        label: "Converter extent xi_2 of CO2 + 3 H2 -> CH3OH + H2O".to_string(),
        unit: "kmol/h".to_string(),
        scale: 200.0,
        span: 50.0,
        group: "unit_lever".to_string(),
        owner: "converter".to_string(),
        value: 0.0,
        pinned: false,
        base_value: 0.0,
        min_value: None,
        max_value: None,
    });
    for i in 0..NC {
        vars.push(Variable {
            id: format!("s.{}", species_name(i)),
            label: format!(
                "Flash vapour split fraction s of {}",
                species_name(i)
            ),
            unit: "dimensionless".to_string(),
            scale: 0.1,
            span: 0.1,
            group: "unit_lever".to_string(),
            owner: "flash".to_string(),
            value: 0.0,
            pinned: false,
            base_value: 0.0,
            min_value: None,
            max_value: None,
        });
    }
    vars.push(Variable {
        id: "phi".to_string(),
        label: "Purge fraction phi of flash vapour".to_string(),
        unit: "dimensionless".to_string(),
        scale: 0.05,
        span: 0.05,
        group: "unit_lever".to_string(),
        owner: "splitter".to_string(),
        value: 0.0,
        pinned: false,
        base_value: 0.0,
        min_value: None,
        max_value: None,
    });
    vars
}

/// Registry index of the variable with identifier `id`, if present.
pub fn var_index(vars: &[Variable], id: &str) -> Option<usize> {
    vars.iter().position(|v| v.id == id)
}

fn nu(nu_row: &[f64; NC], i: usize) -> f64 {
    match nu_row.get(i) {
        Some(v) => *v,
        None => 0.0,
    }
}

/// Build the 75-equation registry in residual-evaluation order.
pub fn build_equations() -> Vec<Equation> {
    let mut eqs: Vec<Equation> = Vec::with_capacity(N_EQS);
    // Summation (7).
    for s in 0..N_STREAMS {
        eqs.push(Equation {
            id: format!("summation.{}", stream_id(s)),
            unit: "summation".to_string(),
            vars: (0..NC).map(|i| z_idx(s, i)).collect(),
            scale: 1.0,
        });
    }
    // Mixer component balances (8).
    for i in 0..NC {
        eqs.push(Equation {
            id: format!("mixer.balance.{}", species_name(i)),
            unit: "mixer".to_string(),
            vars: vec![
                f_idx(MIXED),
                z_idx(MIXED, i),
                f_idx(FRESH),
                z_idx(FRESH, i),
                f_idx(RECYCLE),
                z_idx(RECYCLE, i),
            ],
            scale: 10_000.0,
        });
    }
    // Mixer sensible-enthalpy balance (1).
    {
        let mut vars: Vec<usize> = Vec::new();
        for s in [FRESH, RECYCLE, MIXED] {
            vars.push(f_idx(s));
            for i in 0..NC {
                vars.push(z_idx(s, i));
            }
            vars.push(t_idx(s));
        }
        eqs.push(Equation {
            id: "mixer.enthalpy".to_string(),
            unit: "mixer".to_string(),
            vars,
            scale: 30_000_000.0,
        });
    }
    // Mixer pressure (1).
    eqs.push(Equation {
        id: "mixer.pressure".to_string(),
        unit: "mixer".to_string(),
        vars: vec![p_idx(MIXED), p_idx(FRESH)],
        scale: 1_000.0,
    });
    // Converter component balances (8).
    for i in 0..NC {
        let mut vars = vec![
            f_idx(CONVERTED),
            z_idx(CONVERTED, i),
            f_idx(MIXED),
            z_idx(MIXED, i),
        ];
        if nu(&NU1, i) != 0.0 || nu(&NU2, i) != 0.0 {
            vars.push(t_idx(CONVERTED));
            if nu(&NU1, i) != 0.0 {
                vars.push(XI_1);
            }
            if nu(&NU2, i) != 0.0 {
                vars.push(XI_2);
            }
        }
        eqs.push(Equation {
            id: format!("converter.balance.{}", species_name(i)),
            unit: "converter".to_string(),
            vars,
            scale: 10_000.0,
        });
    }
    // Converter pressure (1).
    eqs.push(Equation {
        id: "converter.pressure".to_string(),
        unit: "converter".to_string(),
        vars: vec![p_idx(CONVERTED), p_idx(MIXED)],
        scale: 1_000.0,
    });
    // Converter equilibrium residuals (2). The hypothetical equilibrium
    // composition uses every mixed component flow through the total.
    for j in 1..=2usize {
        let mut vars = vec![f_idx(MIXED)];
        for i in 0..NC {
            vars.push(z_idx(MIXED, i));
        }
        vars.push(XI_1);
        vars.push(XI_2);
        vars.push(t_idx(CONVERTED));
        vars.push(p_idx(CONVERTED));
        eqs.push(Equation {
            id: format!("converter.equilibrium.{j}"),
            unit: "converter".to_string(),
            vars,
            scale: 1.0,
        });
    }
    // Flash component balances (8).
    for i in 0..NC {
        eqs.push(Equation {
            id: format!("flash.balance.{}", species_name(i)),
            unit: "flash".to_string(),
            vars: vec![
                f_idx(CONVERTED),
                z_idx(CONVERTED, i),
                f_idx(VAPOUR),
                z_idx(VAPOUR, i),
                f_idx(CRUDE),
                z_idx(CRUDE, i),
            ],
            scale: 10_000.0,
        });
    }
    // Flash vapour split equations (8).
    for i in 0..NC {
        eqs.push(Equation {
            id: format!("flash.split.{}", species_name(i)),
            unit: "flash".to_string(),
            vars: vec![
                f_idx(VAPOUR),
                z_idx(VAPOUR, i),
                s_idx(i),
                f_idx(CONVERTED),
                z_idx(CONVERTED, i),
            ],
            scale: 10_000.0,
        });
    }
    // Flash split-fraction definitions (8).
    for i in 0..NC {
        eqs.push(Equation {
            id: format!("flash.split_fraction.{}", species_name(i)),
            unit: "flash".to_string(),
            vars: vec![s_idx(i), t_idx(VAPOUR), p_idx(VAPOUR)],
            scale: 1.0,
        });
    }
    // Flash temperature and pressures (3).
    eqs.push(Equation {
        id: "flash.temperature".to_string(),
        unit: "flash".to_string(),
        vars: vec![t_idx(CRUDE), t_idx(VAPOUR)],
        scale: 100.0,
    });
    eqs.push(Equation {
        id: "flash.pressure_vapour".to_string(),
        unit: "flash".to_string(),
        vars: vec![p_idx(VAPOUR), p_idx(CONVERTED)],
        scale: 1_000.0,
    });
    eqs.push(Equation {
        id: "flash.pressure_crude".to_string(),
        unit: "flash".to_string(),
        vars: vec![p_idx(CRUDE), p_idx(VAPOUR)],
        scale: 1_000.0,
    });
    // Splitter purge component equations (8).
    for i in 0..NC {
        eqs.push(Equation {
            id: format!("splitter.purge.{}", species_name(i)),
            unit: "splitter".to_string(),
            vars: vec![
                f_idx(PURGE),
                z_idx(PURGE, i),
                PHI,
                f_idx(VAPOUR),
                z_idx(VAPOUR, i),
            ],
            scale: 10_000.0,
        });
    }
    // Splitter recycle component equations (8).
    for i in 0..NC {
        eqs.push(Equation {
            id: format!("splitter.recycle.{}", species_name(i)),
            unit: "splitter".to_string(),
            vars: vec![
                f_idx(RECYCLE),
                z_idx(RECYCLE, i),
                PHI,
                f_idx(VAPOUR),
                z_idx(VAPOUR, i),
            ],
            scale: 10_000.0,
        });
    }
    // Splitter temperatures and pressures (4).
    eqs.push(Equation {
        id: "splitter.temperature_purge".to_string(),
        unit: "splitter".to_string(),
        vars: vec![t_idx(PURGE), t_idx(VAPOUR)],
        scale: 100.0,
    });
    eqs.push(Equation {
        id: "splitter.temperature_recycle".to_string(),
        unit: "splitter".to_string(),
        vars: vec![t_idx(RECYCLE), t_idx(VAPOUR)],
        scale: 100.0,
    });
    eqs.push(Equation {
        id: "splitter.pressure_purge".to_string(),
        unit: "splitter".to_string(),
        vars: vec![p_idx(PURGE), p_idx(VAPOUR)],
        scale: 1_000.0,
    });
    eqs.push(Equation {
        id: "splitter.pressure_recycle".to_string(),
        unit: "splitter".to_string(),
        vars: vec![p_idx(RECYCLE), p_idx(VAPOUR)],
        scale: 1_000.0,
    });
    eqs
}

fn gv<S: Scalar>(x: &[S], idx: usize) -> S {
    match x.get(idx) {
        Some(v) => *v,
        None => S::c(0.0),
    }
}

/// Component molar flow of species `i` in stream `s`, kmol/h.
fn comp_flow<S: Scalar>(x: &[S], s: usize, i: usize) -> S {
    gv(x, f_idx(s)) * gv(x, z_idx(s, i))
}

/// Evaluate all 75 scaled residuals at registry values `x`, generic over
/// `Scalar` so the same code serves values (`f64`) and Dual-seeded
/// Jacobian assembly. Output order matches [`build_equations`].
pub fn residuals<S: Scalar>(x: &[S]) -> Vec<S> {
    let mut out: Vec<S> = Vec::with_capacity(N_EQS);
    // Summation.
    for s in 0..N_STREAMS {
        let mut sum = S::c(0.0);
        for i in 0..NC {
            sum = sum + gv(x, z_idx(s, i));
        }
        out.push(sum - S::c(1.0));
    }
    // Mixer balances.
    for i in 0..NC {
        let r = comp_flow(x, MIXED, i) - comp_flow(x, FRESH, i) - comp_flow(x, RECYCLE, i);
        out.push(r / S::c(10_000.0));
    }
    // Mixer sensible-enthalpy balance. Molar enthalpy (J/mol) times
    // component flow (kmol/h); the common factor 1 000 mol/kmol is
    // absorbed in the 3e7 divisor, which is 10 000 kmol/h times a
    // 30 J/(mol K) heat capacity times 100 K.
    {
        let mut h = S::c(0.0);
        for i in 0..NC {
            h = h + comp_flow(x, MIXED, i) * molar_enthalpy_j_mol(i, gv(x, t_idx(MIXED)))
                - comp_flow(x, FRESH, i) * molar_enthalpy_j_mol(i, gv(x, t_idx(FRESH)))
                - comp_flow(x, RECYCLE, i) * molar_enthalpy_j_mol(i, gv(x, t_idx(RECYCLE)));
        }
        out.push(h / S::c(30_000_000.0));
    }
    // Mixer pressure.
    out.push((gv(x, p_idx(MIXED)) - gv(x, p_idx(FRESH))) / S::c(1_000.0));
    // Converter balances.
    {
        let eta = eta_kinetic(gv(x, t_idx(CONVERTED)));
        for i in 0..NC {
            let reaction =
                eta * (S::c(nu(&NU1, i)) * gv(x, XI_1) + S::c(nu(&NU2, i)) * gv(x, XI_2));
            let r = comp_flow(x, CONVERTED, i) - comp_flow(x, MIXED, i) - reaction;
            out.push(r / S::c(10_000.0));
        }
    }
    // Converter pressure.
    out.push((gv(x, p_idx(CONVERTED)) - gv(x, p_idx(MIXED))) / S::c(1_000.0));
    // Converter equilibrium residuals.
    {
        let mut n_in = [S::c(0.0); NC];
        for i in 0..NC {
            if let Some(slot) = n_in.get_mut(i) {
                *slot = comp_flow(x, MIXED, i);
            }
        }
        let eq = equilibrium_residuals(
            &n_in,
            gv(x, XI_1),
            gv(x, XI_2),
            gv(x, t_idx(CONVERTED)),
            gv(x, p_idx(CONVERTED)),
        );
        out.push(gv(&eq, 0));
        out.push(gv(&eq, 1));
    }
    // Flash balances.
    for i in 0..NC {
        let r =
            comp_flow(x, CONVERTED, i) - comp_flow(x, VAPOUR, i) - comp_flow(x, CRUDE, i);
        out.push(r / S::c(10_000.0));
    }
    // Flash vapour split equations.
    for i in 0..NC {
        let r = comp_flow(x, VAPOUR, i) - gv(x, s_idx(i)) * comp_flow(x, CONVERTED, i);
        out.push(r / S::c(10_000.0));
    }
    // Flash split-fraction definitions.
    for i in 0..NC {
        let f = flash_split_fraction(i, gv(x, t_idx(VAPOUR)), gv(x, p_idx(VAPOUR)));
        out.push(gv(x, s_idx(i)) - f);
    }
    // Flash temperature and pressures.
    out.push((gv(x, t_idx(CRUDE)) - gv(x, t_idx(VAPOUR))) / S::c(100.0));
    out.push(
        (gv(x, p_idx(VAPOUR)) - (gv(x, p_idx(CONVERTED)) - S::c(150.0))) / S::c(1_000.0),
    );
    out.push((gv(x, p_idx(CRUDE)) - gv(x, p_idx(VAPOUR))) / S::c(1_000.0));
    // Splitter purge equations.
    for i in 0..NC {
        let r = comp_flow(x, PURGE, i) - gv(x, PHI) * comp_flow(x, VAPOUR, i);
        out.push(r / S::c(10_000.0));
    }
    // Splitter recycle equations.
    for i in 0..NC {
        let r = comp_flow(x, RECYCLE, i)
            - (S::c(1.0) - gv(x, PHI)) * comp_flow(x, VAPOUR, i);
        out.push(r / S::c(10_000.0));
    }
    // Splitter temperatures and pressures.
    out.push((gv(x, t_idx(PURGE)) - gv(x, t_idx(VAPOUR))) / S::c(100.0));
    out.push((gv(x, t_idx(RECYCLE)) - gv(x, t_idx(VAPOUR))) / S::c(100.0));
    out.push((gv(x, p_idx(PURGE)) - gv(x, p_idx(VAPOUR))) / S::c(1_000.0));
    out.push((gv(x, p_idx(RECYCLE)) - gv(x, p_idx(VAPOUR))) / S::c(1_000.0));
    out
}

/// The 13 base-case pinned variable indices: fresh flow, seven fresh mole
/// fractions (CH3OH is the auto-balance remainder), fresh temperature and
/// pressure, converter outlet temperature, flash vapour temperature, phi.
pub fn base_pin_indices() -> Vec<usize> {
    let mut pins = vec![f_idx(FRESH)];
    for i in 0..NC - 1 {
        pins.push(z_idx(FRESH, i));
    }
    pins.push(t_idx(FRESH));
    pins.push(p_idx(FRESH));
    pins.push(t_idx(CONVERTED));
    pins.push(t_idx(VAPOUR));
    pins.push(PHI);
    pins
}

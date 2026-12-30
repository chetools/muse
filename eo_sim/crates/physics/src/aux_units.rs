//! Auxiliary unit models completing the 31-unit registry: every
//! unit that previously had no Rust model, or only a stream
//! temperature/pressure pin, gets a real balance here.
//!
//! * P-401 / P-402 / P-403 liquid pumps: incompressible-liquid
//!   head, shaft power and temperature rise at a stated hydraulic
//!   efficiency ([`pump_liquid`]).
//! * VLV-401 high-pressure let-down valve: isenthalpic
//!   (Joule-Thomson) flash to the outlet pressure
//!   ([`valve_letdown`]), replacing the former outlet-T pin.
//! * MX-401 / MX-402 mixers: adiabatic enthalpy-flash mixing
//!   ([`mixer_adiabatic`]), replacing the former mass-weighted
//!   outlet temperature.
//! * SP-401 purge splitter: split-fraction model with closure
//!   ([`splitter`]).
//! * V-403 / V-404 reflux drums: two-phase TP flash of the
//!   condensed overhead at drum T/P ([`reflux_drum`]).
//! * E-403A/E-403B feed-effluent exchanger: ONE two-stream
//!   exchanger ([`feed_effluent_hx`]); the cold-pass outlet
//!   temperature is specified and the hot-pass outlet is
//!   predicted from the coupled balance, so the two passes can
//!   no longer be pinned inconsistently.
//! * E-408 / E-409 / E-410 / E-411 column condenser and kettle
//!   reboiler duties surfaced from the column MESH stage flows
//!   and the verified MeOH/H2O enthalpy basis
//!   ([`column_condenser_duty_kw`], [`column_reboiler_duty_kw`]).
//! * E-412 syngas cooler (s10 -> s11) and E-413 oxygen
//!   aftercooler (C-402 discharge cooled to the 150 degC ATR
//!   oxygen specification): previously untagged services, now
//!   assigned registry tags and modelled as specified-outlet-T
//!   two-phase enthalpy balances like the other coolers. Their
//!   nominal services live in [`crate::hx::HX_SERVICES`]
//!   (E-412) and in the plant duty report (E-413, whose inlet is
//!   the live C-402 discharge state).
//!
//! Tag unification (2026-12-29): kernel exchanger tags now equal
//! the UI/registry tags, keyed by stream pair. The former kernel
//! tags E-404/E-405/E-406/E-407/E-411 were UI E-405/E-403B/
//! E-407/E-410/E-404 respectively; the former kernel E-403
//! syngas cooler had no UI tag and is now E-412. No duty number
//! changed in the retagging; only labels moved.
//!
//! All phase/enthalpy evaluations reuse the Gate 1 calibrated
//! two-phase stream model in [`crate::hx`] (`stream_state`), so
//! these units are on exactly the same enthalpy basis as the
//! E-401..E-413 cooler/heater duties. Units: molar flow kmol/h,
//! temperature K, pressure kPa, duty/power kW, molar enthalpy
//! J/mol relative to ideal gas at 298.15 K.

use crate::hx::{lmtd, stream_state};
use crate::{
    h_liq_meoh_h2o, h_vap_meoh_h2o, k_meoh_h2o, CP_LIQ_H2O_J_MOL_K, CP_LIQ_MEOH_J_MOL_K,
    DHVAP_H2O_J_MOL, DHVAP_MEOH_J_MOL, H2O, MEOH, MW, NC, TC_K,
};

fn at(a: &[f64], i: usize) -> f64 {
    match a.get(i) {
        Some(v) => *v,
        None => 0.0,
    }
}

fn set_at(a: &mut [f64; NC], i: usize, v: f64) {
    if let Some(s) = a.get_mut(i) {
        *s = v;
    }
}

fn total(flows: &[f64; NC]) -> f64 {
    flows.iter().sum()
}

fn mole_fracs(flows: &[f64; NC]) -> [f64; NC] {
    let tot = total(flows);
    let mut z = [0.0; NC];
    if tot > 0.0 {
        for i in 0..NC {
            set_at(&mut z, i, at(flows, i) / tot);
        }
    }
    z
}

/// Solve `stream_state(t, p_kpa, z).h_j_mol = h_target` for `t`
/// by bisection on [t_lo, t_hi]. Stream enthalpy is monotone
/// increasing in T on this basis (sensible + latent), including
/// across the two-phase region, so bisection is bracket-safe.
/// Returns the clamped endpoint when the target lies outside
/// the bracket (documented saturation, never NaN).
pub fn temperature_at_enthalpy(
    h_target_j_mol: f64,
    p_kpa: f64,
    z: &[f64; NC],
    t_lo_k: f64,
    t_hi_k: f64,
) -> f64 {
    let h_lo = stream_state(t_lo_k, p_kpa, z).h_j_mol;
    if h_target_j_mol <= h_lo {
        return t_lo_k;
    }
    let h_hi = stream_state(t_hi_k, p_kpa, z).h_j_mol;
    if h_target_j_mol >= h_hi {
        return t_hi_k;
    }
    let (mut lo, mut hi) = (t_lo_k, t_hi_k);
    for _ in 0..80 {
        let mid = 0.5 * (lo + hi);
        if stream_state(mid, p_kpa, z).h_j_mol < h_target_j_mol {
            lo = mid;
        } else {
            hi = mid;
        }
    }
    0.5 * (lo + hi)
}

// ---------------------------------------------------------------------
// Liquid pumps P-401 / P-402 / P-403
// ---------------------------------------------------------------------

/// Default hydraulic efficiency for the reflux/wastewater
/// pumps (stated assumption; no donor pump curve exists yet).
pub const PUMP_ETA_DEFAULT: f64 = 0.75;
/// Liquid densities at the 298.15 K reference, kg/m3, per
/// species in plant order. Only the condensables occur in pump
/// service; gas entries are nominal liquid densities so a stray
/// dissolved-gas mole fraction still yields a finite mixture
/// density. Temperature dependence is in
/// [`liquid_density_kg_m3`]: a constant density overstates pump
/// shaft power by 4-6 % at reflux/wastewater temperatures
/// (326-378 K), where the reference simulator liquid densities
/// are 764.7 / 747.4 / 927.5 kg/m3 for P-401 / P-402 / P-403
/// against 795.7 / 791.1 / 975.9 kg/m3 for the constant-density
/// model (Lane B2 diagnostics, 2026-12-29).
pub const RHO_LIQ_KG_M3: [f64; NC] = [
    71.0,   // H2 (liquid, nominal)
    789.0,  // CO (liquid, nominal)
    1100.0, // CO2 (liquid, nominal)
    422.0,  // CH4 (liquid, nominal)
    808.0,  // N2 (liquid, nominal)
    1141.0, // O2 (liquid, nominal)
    997.0,  // H2O
    791.0,  // CH3OH
];
/// Volumetric thermal-expansion coefficient of liquid methanol,
/// 1/K (standard tabulated value near ambient, 1.19e-3 /K).
pub const ALPHA_MEOH_PER_K: f64 = 1.19e-3;

/// Liquid density of species `i` at `t_k`, kg/m3.
///
/// Correlation (pump-service range, roughly 290-385 K):
/// methanol and the nominal dissolved-gas entries use linear
/// thermal expansion about 298.15 K,
/// `rho(T) = rho_ref (1 - alpha (T - 298.15))` with
/// [`ALPHA_MEOH_PER_K`] for methanol and a nominal 1.0e-3 /K
/// for the gas entries (their mass fraction in pump service is
/// negligible); water uses the quadratic
/// `997 - 0.25 dT - 0.0035 dT^2` (dT from 298.15 K), a fit to
/// the standard saturated-liquid densities 997 / 988 / 975 /
/// 958 kg/m3 at 25 / 50 / 75 / 100 degC, because the water
/// expansion coefficient itself grows strongly with T. The
/// expansion factor is clamped so extrapolated temperatures
/// stay finite and positive.
pub fn liquid_density_kg_m3(i: usize, t_k: f64) -> f64 {
    let dt = t_k - 298.15;
    if i == H2O {
        (997.0 - 0.25 * dt - 0.0035 * dt * dt).max(500.0)
    } else {
        let alpha = if i == MEOH { ALPHA_MEOH_PER_K } else { 1.0e-3 };
        at(&RHO_LIQ_KG_M3, i) * (1.0 - alpha * dt).clamp(0.5, 1.1)
    }
}
/// Liquid mass heat capacities, J/(kg K), per species in plant
/// order (condensables at pump-service temperatures).
pub const CP_LIQ_J_KG_K: [f64; NC] = [
    9700.0, 2000.0, 2000.0, 3400.0, 2000.0, 1700.0, 4180.0, 2530.0,
];

/// Pump result: shaft power, head, outlet temperature and the
/// mixture properties used, so the calculation is auditable.
#[derive(Clone, Copy, Debug)]
pub struct PumpResult {
    /// Shaft power into the fluid, kW.
    pub shaft_kw: f64,
    /// Hydraulic (useful) power, kW: `eta * shaft_kw`.
    pub hydraulic_kw: f64,
    /// Head rise, m of liquid.
    pub head_m: f64,
    /// Outlet temperature, K (inlet + dissipated-loss rise).
    pub t_out_k: f64,
    /// Mixture liquid density, kg/m3 (mass-fraction harmonic).
    pub rho_kg_m3: f64,
    /// Mass flow, kg/h.
    pub mass_kg_h: f64,
}

/// Incompressible-liquid pump: feed `flows_kmol_h` at `t_in_k`,
/// `p_in_kpa`, discharged at `p_out_kpa` with hydraulic
/// efficiency `eta`, with the temperature-dependent liquid
/// density of [`liquid_density_kg_m3`] at `t_in_k`
/// (mass-fraction harmonic mixture). Shaft power
/// `m_dot dP / (rho eta)`; the
/// fraction `(1 - eta)` of shaft work dissipates as heat in the
/// liquid, giving the outlet temperature rise. Composition and
/// molar flow pass through unchanged (closure is exact).
pub fn pump_liquid(
    flows_kmol_h: &[f64; NC],
    t_in_k: f64,
    p_in_kpa: f64,
    p_out_kpa: f64,
    eta: f64,
) -> PumpResult {
    let eta = eta.clamp(0.05, 1.0);
    let mut mass_kg_h = 0.0;
    let mut inv_rho = 0.0;
    let mut cp_mass = 0.0;
    for i in 0..NC {
        let m_i = at(flows_kmol_h, i) * at(&MW, i);
        mass_kg_h += m_i;
        inv_rho += m_i / liquid_density_kg_m3(i, t_in_k).max(1.0);
        cp_mass += m_i * at(&CP_LIQ_J_KG_K, i);
    }
    let rho = if inv_rho > 0.0 {
        mass_kg_h / inv_rho
    } else {
        800.0
    };
    let cp = if mass_kg_h > 0.0 {
        cp_mass / mass_kg_h
    } else {
        2500.0
    };
    let dp_pa = (p_out_kpa - p_in_kpa) * 1000.0;
    let m_dot_kg_s = mass_kg_h / 3600.0;
    let hydraulic_kw = m_dot_kg_s * dp_pa / rho / 1000.0;
    let shaft_kw = hydraulic_kw / eta;
    let head_m = dp_pa / (rho * 9.80665);
    // Dissipated shaft work heats the liquid adiabatically.
    let dt_k = if m_dot_kg_s > 0.0 && cp > 0.0 {
        (shaft_kw - hydraulic_kw) * 1000.0 / (m_dot_kg_s * cp)
    } else {
        0.0
    };
    PumpResult {
        shaft_kw,
        hydraulic_kw,
        head_m,
        t_out_k: t_in_k + dt_k,
        rho_kg_m3: rho,
        mass_kg_h,
    }
}

// ---------------------------------------------------------------------
// Let-down valve VLV-401 (isenthalpic / Joule-Thomson flash)
// ---------------------------------------------------------------------

/// Valve result: outlet state after isenthalpic expansion.
#[derive(Clone, Copy, Debug)]
pub struct ValveResult {
    /// Outlet temperature, K (predicted, not pinned).
    pub t_out_k: f64,
    /// Outlet vapour mole fraction (flashed lights).
    pub vapor_frac_out: f64,
    /// Outlet vapour component flows, kmol/h.
    pub vapour_kmol_h: [f64; NC],
    /// Outlet liquid component flows, kmol/h.
    pub liquid_kmol_h: [f64; NC],
    /// Inlet molar enthalpy, J/mol.
    pub h_in_j_mol: f64,
    /// Outlet molar enthalpy, J/mol (equals inlet: closure).
    pub h_out_j_mol: f64,
}

/// Isenthalpic throttling valve: feed `flows_kmol_h` at
/// `t_in_k`, `p_in_kpa` expanded to `p_out_kpa` with no shaft
/// work and no heat loss, so molar enthalpy is conserved and
/// the outlet temperature / flashed vapour follow from the
/// two-phase stream model. This replaces the former
/// "separator T + 2 K" outlet-temperature pin on VLV-401.
pub fn valve_letdown(
    flows_kmol_h: &[f64; NC],
    t_in_k: f64,
    p_in_kpa: f64,
    p_out_kpa: f64,
) -> ValveResult {
    let z = mole_fracs(flows_kmol_h);
    let h_in = stream_state(t_in_k, p_in_kpa, &z).h_j_mol;
    // Bracket generously: JT cooling of a liquid crude is a few
    // K; a gas-rich feed can cool far more.
    let t_out = temperature_at_enthalpy(
        h_in,
        p_out_kpa,
        &z,
        (t_in_k - 120.0).max(200.0),
        t_in_k + 20.0,
    );
    let st = stream_state(t_out, p_out_kpa, &z);
    let tot = total(flows_kmol_h);
    let mut vapour = [0.0; NC];
    let mut liquid = [0.0; NC];
    for i in 0..NC {
        set_at(&mut vapour, i, tot * st.vapor_frac * at(&st.y, i));
        set_at(&mut liquid, i, tot * (1.0 - st.vapor_frac) * at(&st.x, i));
    }
    ValveResult {
        t_out_k: t_out,
        vapor_frac_out: st.vapor_frac,
        vapour_kmol_h: vapour,
        liquid_kmol_h: liquid,
        h_in_j_mol: h_in,
        h_out_j_mol: st.h_j_mol,
    }
}

// ---------------------------------------------------------------------
// Adiabatic mixers MX-401 / MX-402
// ---------------------------------------------------------------------

/// One mixer inlet: component flows at its own T/P.
#[derive(Clone, Copy, Debug)]
pub struct MixerInlet {
    pub flows_kmol_h: [f64; NC],
    pub t_k: f64,
    pub p_kpa: f64,
}

/// Mixer result: combined flow and adiabatic outlet state.
#[derive(Clone, Copy, Debug)]
pub struct MixerResult {
    pub flows_kmol_h: [f64; NC],
    /// Adiabatic outlet temperature at `p_out_kpa`, K.
    pub t_out_k: f64,
    /// Outlet vapour mole fraction at the mixed state.
    pub vapor_frac_out: f64,
    /// Mixed molar enthalpy, J/mol (flow-weighted inlets).
    pub h_mix_j_mol: f64,
}

/// Adiabatic mixer: inlets combined at `p_out_kpa` with no heat
/// loss; outlet temperature from the enthalpy balance on the
/// two-phase stream model. This replaces the former
/// mass-weighted outlet temperature (MX-402), which ignored
/// heat-capacity differences and any condensation on mixing.
pub fn mixer_adiabatic(inlets: &[MixerInlet], p_out_kpa: f64) -> MixerResult {
    let mut flows = [0.0; NC];
    let mut h_flow = 0.0; // kmol/h * J/mol
    let mut t_min = f64::INFINITY;
    let mut t_max = f64::NEG_INFINITY;
    for inlet in inlets {
        let z = mole_fracs(&inlet.flows_kmol_h);
        let h = stream_state(inlet.t_k, inlet.p_kpa, &z).h_j_mol;
        h_flow += total(&inlet.flows_kmol_h) * h;
        t_min = t_min.min(inlet.t_k);
        t_max = t_max.max(inlet.t_k);
        for i in 0..NC {
            let v = at(&flows, i) + at(&inlet.flows_kmol_h, i);
            set_at(&mut flows, i, v);
        }
    }
    let tot = total(&flows);
    let h_mix = if tot > 0.0 { h_flow / tot } else { 0.0 };
    let z = mole_fracs(&flows);
    let (lo, hi) = if t_min.is_finite() && t_max.is_finite() {
        ((t_min - 60.0).max(200.0), t_max + 60.0)
    } else {
        (250.0, 600.0)
    };
    let t_out = temperature_at_enthalpy(h_mix, p_out_kpa, &z, lo, hi);
    let st = stream_state(t_out, p_out_kpa, &z);
    MixerResult {
        flows_kmol_h: flows,
        t_out_k: t_out,
        vapor_frac_out: st.vapor_frac,
        h_mix_j_mol: h_mix,
    }
}

// ---------------------------------------------------------------------
// Splitter SP-401
// ---------------------------------------------------------------------

/// Splitter result: the two outlet component-flow vectors.
#[derive(Clone, Copy, Debug)]
pub struct SplitterResult {
    /// Fraction-`phi` outlet (purge), kmol/h per species.
    pub branch_kmol_h: [f64; NC],
    /// Remainder outlet (recycle), kmol/h per species.
    pub remainder_kmol_h: [f64; NC],
}

/// Ideal splitter: `phi` of every component to the branch,
/// the rest to the remainder; T/P and composition unchanged
/// on both outlets. Closure `branch + remainder = feed` is
/// exact by construction.
pub fn splitter(flows_kmol_h: &[f64; NC], phi: f64) -> SplitterResult {
    let phi = phi.clamp(0.0, 1.0);
    let mut branch = [0.0; NC];
    let mut remainder = [0.0; NC];
    for i in 0..NC {
        set_at(&mut branch, i, phi * at(flows_kmol_h, i));
        set_at(&mut remainder, i, at(flows_kmol_h, i) - at(&branch, i));
    }
    SplitterResult {
        branch_kmol_h: branch,
        remainder_kmol_h: remainder,
    }
}

// ---------------------------------------------------------------------
// Reflux drums V-403 / V-404 (TP flash at drum T/P)
// ---------------------------------------------------------------------

/// Drum result: equilibrium vapour/liquid split at drum T/P.
#[derive(Clone, Copy, Debug)]
pub struct DrumResult {
    /// Vapour mole fraction of the drum feed.
    pub vapor_frac: f64,
    /// Vapour (vent / light-ends) component flows, kmol/h.
    pub vapour_kmol_h: [f64; NC],
    /// Liquid (reflux + product draw) component flows, kmol/h.
    pub liquid_kmol_h: [f64; NC],
    /// Liquid methanol mole fraction.
    pub x_meoh_liquid: f64,
    /// Vapour methanol mole fraction.
    pub y_meoh_vapour: f64,
}

/// Reflux drum: condensed overhead `flows_kmol_h` flashed at
/// drum `t_k`, `p_kpa` on the two-phase stream model. For
/// V-403 the vapour is the light-ends vent and the liquid is
/// reflux; for V-404 (total condenser) the vapour fraction
/// should come out at ~0, which is itself a model check.
pub fn reflux_drum(flows_kmol_h: &[f64; NC], t_k: f64, p_kpa: f64) -> DrumResult {
    let z = mole_fracs(flows_kmol_h);
    let st = stream_state(t_k, p_kpa, &z);
    let tot = total(flows_kmol_h);
    let mut vapour = [0.0; NC];
    let mut liquid = [0.0; NC];
    for i in 0..NC {
        set_at(&mut vapour, i, tot * st.vapor_frac * at(&st.y, i));
        set_at(&mut liquid, i, tot * (1.0 - st.vapor_frac) * at(&st.x, i));
    }
    DrumResult {
        vapor_frac: st.vapor_frac,
        vapour_kmol_h: vapour,
        liquid_kmol_h: liquid,
        x_meoh_liquid: at(&st.x, MEOH),
        y_meoh_vapour: at(&st.y, MEOH),
    }
}

// ---------------------------------------------------------------------
// Feed-effluent exchanger E-403A (cold pass) / E-403B (hot pass)
// ---------------------------------------------------------------------

/// Two-stream exchanger result with the cold outlet specified.
#[derive(Clone, Copy, Debug)]
pub struct FeedEffluentResult {
    /// Duty transferred hot -> cold, kW (positive).
    pub q_kw: f64,
    /// Predicted hot-pass outlet temperature, K.
    pub t_hot_out_k: f64,
    /// Hot-pass outlet vapour mole fraction.
    pub vapor_frac_hot_out: f64,
    /// Cold-pass outlet vapour mole fraction.
    pub vapor_frac_cold_out: f64,
    /// Log-mean temperature difference, K (countercurrent).
    pub lmtd_k: f64,
    /// Implied UA = Q / LMTD, kW/K.
    pub ua_kw_k: f64,
    /// Smallest terminal approach, K (negative = temperature
    /// cross, i.e. the cold-outlet specification is infeasible
    /// for this exchanger alone and needs trim heating).
    pub min_approach_k: f64,
}

/// ONE two-stream feed-effluent exchanger: cold feed
/// `cold_kmol_h` heated from `t_cold_in_k` to the specified
/// `t_cold_out_k` at `p_cold_kpa` (E-403A, converter feed
/// specification); hot effluent `hot_kmol_h` enters at
/// `t_hot_in_k`, `p_hot_kpa` (E-403B) and its outlet
/// temperature is PREDICTED from the coupled enthalpy balance.
/// Pinning both outlets (the former model) silently created or
/// destroyed the duty mismatch; here any mismatch shows up as
/// a moved hot outlet / approach instead.
pub fn feed_effluent_hx(
    cold_kmol_h: &[f64; NC],
    t_cold_in_k: f64,
    t_cold_out_k: f64,
    p_cold_kpa: f64,
    hot_kmol_h: &[f64; NC],
    t_hot_in_k: f64,
    p_hot_kpa: f64,
) -> FeedEffluentResult {
    let z_cold = mole_fracs(cold_kmol_h);
    let z_hot = mole_fracs(hot_kmol_h);
    let cold_in = stream_state(t_cold_in_k, p_cold_kpa, &z_cold);
    let cold_out = stream_state(t_cold_out_k, p_cold_kpa, &z_cold);
    let hot_in = stream_state(t_hot_in_k, p_hot_kpa, &z_hot);
    let f_cold = total(cold_kmol_h);
    let f_hot = total(hot_kmol_h);
    // kmol/h * J/mol = kJ/h; /3600 -> kW.
    let q_kw = f_cold * (cold_out.h_j_mol - cold_in.h_j_mol) / 3600.0;
    let h_hot_out = if f_hot > 0.0 {
        hot_in.h_j_mol - q_kw * 3600.0 / f_hot
    } else {
        hot_in.h_j_mol
    };
    let t_hot_out = temperature_at_enthalpy(h_hot_out, p_hot_kpa, &z_hot, 220.0, t_hot_in_k + 20.0);
    let hot_out = stream_state(t_hot_out, p_hot_kpa, &z_hot);
    let dt_hot_end = t_hot_in_k - t_cold_out_k;
    let dt_cold_end = t_hot_out - t_cold_in_k;
    let lmtd_k = if dt_hot_end > 0.0 && dt_cold_end > 0.0 {
        lmtd(dt_hot_end, dt_cold_end)
    } else {
        0.0
    };
    FeedEffluentResult {
        q_kw,
        t_hot_out_k: t_hot_out,
        vapor_frac_hot_out: hot_out.vapor_frac,
        vapor_frac_cold_out: cold_out.vapor_frac,
        lmtd_k,
        ua_kw_k: if lmtd_k > 0.0 { q_kw / lmtd_k } else { 0.0 },
        min_approach_k: dt_hot_end.min(dt_cold_end),
    }
}

// ---------------------------------------------------------------------
// Column condenser / kettle reboiler duties (E-408..E-411)
// ---------------------------------------------------------------------

/// Binary MeOH/H2O vapour molar enthalpy, J/mol, on the
/// column liquid reference with Watson-corrected latent
/// heat at `t_k` (see [`column_condenser_duty_kw`]).
pub fn column_vapour_enthalpy_j_mol(y_meoh: f64, t_k: f64) -> f64 {
    let y = y_meoh.clamp(0.0, 1.0);
    let dhvap = y * dhvap_watson_j_mol(DHVAP_MEOH_J_MOL, 337.7, at(&TC_K, MEOH), t_k)
        + (1.0 - y) * dhvap_watson_j_mol(DHVAP_H2O_J_MOL, 373.15, at(&TC_K, H2O), t_k);
    h_liq_meoh_h2o::<f64>(y, t_k) + dhvap
}

/// Condenser duty (kW into the process, negative = heat
/// removed) from the MESH overhead: vapour `v_overhead_kmol_h`
/// at methanol mole fraction `y_meoh` and top temperature
/// `t_top_k` condensed to liquid at `x_meoh_liquid`,
/// `t_cond_k`, on the verified MeOH/H2O enthalpy basis used by
/// the column stage balances. For a partial condenser
/// (E-408) the vapour leaving is the light-ends vent, handled
/// by the T-401 MESH `q_cond_kw`; this form is the total-
/// condenser duty (E-410) and an independent cross-check.
pub fn column_condenser_duty_kw(
    v_overhead_kmol_h: f64,
    y_meoh: f64,
    t_top_k: f64,
    x_meoh_liquid: f64,
    t_cond_k: f64,
) -> f64 {
    // Watson-corrected latent heat at the vapour inlet
    // temperature (P1 HTXR closure, 2026-12-29): the column
    // MESH basis carries temperature-independent latent heats
    // at the normal boiling points (MeOH 35.2 kJ/mol at
    // 337.7 K), but the E-410 overhead condenses at ~347 K,
    // where the methanol latent heat has fallen ~3 %. Using
    // the boiling-point value overstated the condenser duty
    // by +2.31 % in magnitude against the reference HTXR
    // donor (-30158 vs -29477 kW at the nominal overhead
    // state); the Watson form (same correction as the E-411
    // kettle service) brings it to -0.70 %. Service-local:
    // the MESH stage balances keep the constant-latent basis.
    let h_vap = column_vapour_enthalpy_j_mol(y_meoh, t_top_k);
    let h_liq = h_liq_meoh_h2o::<f64>(x_meoh_liquid, t_cond_k);
    v_overhead_kmol_h * (h_liq - h_vap) / 3600.0
}

/// Kettle reboiler duty (kW into the process, positive) from
/// the MESH boilup: vapour `v_boilup_kmol_h` generated from
/// bottoms liquid at methanol mole fraction `x_meoh_bottoms`
/// and bottom temperature `t_bottom_k`; vapour composition
/// from the MeOH/H2O K-values at `p_kpa`. Surfaces E-409
/// (cross-check on the T-401 MESH `q_reb_kw`) and E-411
/// (T-402, whose MESH block carries no separate duty field).
pub fn column_reboiler_duty_kw(
    v_boilup_kmol_h: f64,
    x_meoh_bottoms: f64,
    t_bottom_k: f64,
    p_kpa: f64,
) -> f64 {
    let (k_meoh, _k_h2o) = k_meoh_h2o::<f64>(x_meoh_bottoms, t_bottom_k, p_kpa);
    let y_meoh = (k_meoh * x_meoh_bottoms).clamp(0.0, 1.0);
    let h_vap = h_vap_meoh_h2o::<f64>(y_meoh, t_bottom_k);
    let h_liq = h_liq_meoh_h2o::<f64>(x_meoh_bottoms, t_bottom_k);
    v_boilup_kmol_h * (h_vap - h_liq) / 3600.0
}

/// Kettle-reboiler service result (feed-vaporisation basis).
#[derive(Clone, Copy, Debug)]
pub struct KettleReboilerResult {
    /// Duty into the process, kW (positive).
    pub q_kw: f64,
    /// Equilibrium outlet temperature at the specified outlet
    /// vapour fraction, K.
    pub t_out_k: f64,
    /// Outlet liquid methanol mole fraction.
    pub x_meoh_liquid: f64,
    /// Outlet vapour methanol mole fraction.
    pub y_meoh_vapour: f64,
}

/// Watson-correlation latent heat at `t_k`, J/mol, from the
/// column-basis latent heat `dhvap_ref` at its normal boiling
/// point `t_bp_k`: `dhvap(T) = dhvap_ref *
/// ((1 - T/Tc) / (1 - Tbp/Tc))^0.38`. The column MESH basis
/// carries temperature-independent latent heats (MeOH
/// 35.2 kJ/mol at 337.7 K, H2O 40.65 kJ/mol at 373.15 K);
/// a kettle service whose outlet sits ~12 K above the water
/// boiling point needs the temperature correction, which is
/// the standard Watson form, not a fitted factor.
fn dhvap_watson_j_mol(dhvap_ref: f64, t_bp_k: f64, tc_k: f64, t_k: f64) -> f64 {
    let num = (1.0 - t_k / tc_k).max(1.0e-9);
    let den = (1.0 - t_bp_k / tc_k).max(1.0e-9);
    dhvap_ref * (num / den).powf(0.38)
}

/// Kettle reboiler duty on the exchanger-service definition
/// (Lane D, 2026-12-29): liquid feed `feed_kmol_h` at methanol
/// mole fraction `x_meoh_feed`, `t_feed_k`, `p_kpa` is heated
/// and partially vaporised to the specified outlet vapour
/// fraction `vapor_frac_out` (boilup / feed); the outlet
/// temperature and phase compositions follow from the binary
/// NRTL/Antoine equilibrium, and the duty is the full
/// enthalpy rise of the feed stream (sensible heat of the
/// whole feed to the outlet temperature plus latent heat of
/// the vaporised fraction, Watson-corrected to the outlet
/// temperature).
///
/// This is the service the reference HTXR donor specifies
/// for E-411 (feed 2757.13 kmol/h at x_MeOH = 0.048558,
/// 373.817 K, 160 kPa, outlet vapour fraction 0.973232,
/// duty 30371 kW, outlet 385.13 K). The former
/// [`column_reboiler_duty_kw`] latent-only form (boilup flow
/// times latent heat at the bottoms state, 28958 kW, -4.7 %)
/// omits the feed sensible heat and is retained only as the
/// MESH boilup cross-check (E-409); it is not the E-411
/// exchanger service duty.
pub fn kettle_reboiler_duty(
    feed_kmol_h: f64,
    x_meoh_feed: f64,
    t_feed_k: f64,
    p_kpa: f64,
    vapor_frac_out: f64,
) -> KettleReboilerResult {
    let z = x_meoh_feed.clamp(0.0, 1.0);
    let psi = vapor_frac_out.clamp(0.0, 1.0);
    // Rachford-Rice residual at given T and psi, with the
    // liquid composition iterated to consistency with the
    // NRTL K-values (K depends on x_MeOH).
    let rr = |t_k: f64| -> (f64, f64, f64) {
        let mut x = z;
        let mut k_meoh = 1.0;
        let mut k_h2o = 1.0;
        for _ in 0..100 {
            let (km, kw) = k_meoh_h2o::<f64>(x, t_k, p_kpa);
            k_meoh = km;
            k_h2o = kw;
            let xm = z / (1.0 + psi * (km - 1.0));
            let xw = (1.0 - z) / (1.0 + psi * (kw - 1.0));
            let x_new = if xm + xw > 0.0 { xm / (xm + xw) } else { z };
            if (x_new - x).abs() < 1.0e-14 {
                x = x_new;
                break;
            }
            x = x_new;
        }
        let resid = z * (k_meoh - 1.0) / (1.0 + psi * (k_meoh - 1.0))
            + (1.0 - z) * (k_h2o - 1.0) / (1.0 + psi * (k_h2o - 1.0));
        (resid, x, k_meoh)
    };
    // Bisection: residual increases with T (K-values grow).
    let (mut lo, mut hi) = (280.0_f64, 450.0_f64);
    for _ in 0..100 {
        let mid = 0.5 * (lo + hi);
        if rr(mid).0 < 0.0 {
            lo = mid;
        } else {
            hi = mid;
        }
    }
    let t_out = 0.5 * (lo + hi);
    let (_, x_liq, k_meoh) = rr(t_out);
    let y_vap = (k_meoh * x_liq).clamp(0.0, 1.0);
    let dt_out = t_out - 298.15;
    let dhvap_meoh = dhvap_watson_j_mol(DHVAP_MEOH_J_MOL, 337.7, at(&TC_K, MEOH), t_out);
    let dhvap_h2o = dhvap_watson_j_mol(DHVAP_H2O_J_MOL, 373.15, at(&TC_K, H2O), t_out);
    let h_vap = y_vap * (CP_LIQ_MEOH_J_MOL_K * dt_out + dhvap_meoh)
        + (1.0 - y_vap) * (CP_LIQ_H2O_J_MOL_K * dt_out + dhvap_h2o);
    let h_liq_out = h_liq_meoh_h2o::<f64>(x_liq, t_out);
    let h_feed = h_liq_meoh_h2o::<f64>(z, t_feed_k);
    let h_out = psi * h_vap + (1.0 - psi) * h_liq_out;
    KettleReboilerResult {
        q_kw: feed_kmol_h * (h_out - h_feed) / 3600.0,
        t_out_k: t_out,
        x_meoh_liquid: x_liq,
        y_meoh_vapour: y_vap,
    }
}

/// Binary MeOH/H2O liquid-cooler duty, kW into the process
/// (negative = cooling), with inlet/outlet molar enthalpies
/// J/mol on the column liquid basis: feed `flows_kmol_h`
/// treated as liquid throughout, cooled/heated from
/// `t_in_k` to `t_out_k` at its MeOH/(MeOH+H2O) composition.
///
/// Service definition for E-404 (Lane D, 2026-12-29): the
/// refined-methanol product leaves the T-402 reflux drum as
/// liquid, but the plant stream pins carry it at
/// s39.T = s37.T = 347.105 K while the pressure pins step
/// down to 130 kPa, above the bubble point at that pressure,
/// so an equilibrium-flash duty (`hx_specified_t_out`)
/// vaporises the feed on paper and reports a condensing
/// duty (-13990 kW) for a liquid product cooler; the
/// reference HTXR donor fed at the same pinned state flashes
/// likewise (-12537 kW), while its liquid-feed diagnostic
/// (330 -> 313.15 K) gives -484 kW, i.e. sensible liquid
/// cooling only. The pin pair itself is retained (stream
/// table / Gate 2 basis unchanged); the duty service is the
/// liquid sensible cooling with temperature-dependent
/// liquid Cp (see below); extrapolating the reference
/// liquid diagnostic to 347.105 -> 313.15 K implies about
/// -975 kW, matched within 1 % on that basis.
pub fn binary_liquid_cooler_duty_kw(
    flows_kmol_h: &[f64; NC],
    t_in_k: f64,
    t_out_k: f64,
) -> (f64, f64, f64) {
    let meoh = at(flows_kmol_h, MEOH);
    let h2o = at(flows_kmol_h, H2O);
    let x_meoh = if meoh + h2o > 0.0 {
        meoh / (meoh + h2o)
    } else {
        0.0
    };
    // Temperature-dependent liquid heat capacity (P1 HTXR
    // closure, 2026-12-29): the column basis constant
    // 81 J/(mol K) is the 298 K methanol value; liquid
    // methanol Cp rises to ~89 J/(mol K) at the 347 K
    // product-cooler inlet (slope 0.17 J/(mol K^2); water
    // 75 -> ~76, slope 0.015). The constant-Cp form
    // understated the duty by ~6 % against the reference
    // liquid-feed diagnostic extrapolated to the pinned
    // inlet state (-916 vs ~-975 kW); with Cp(T) the nominal
    // duty is -978 kW (-0.3 %). The extrapolation itself
    // assumes constant Cp from the 330 K diagnostic point,
    // so part of the original -6 % was extrapolation/spec
    // mismatch, not model defect; the diagnostic point
    // (330 -> 313.15 K, -484 kW) is reproduced within
    // ~1.5 % on this basis. Service-local: MESH balances
    // keep the constant-Cp column basis.
    let h_liq_cp_t = |t_k: f64| -> f64 {
        let dt = t_k - 298.15;
        x_meoh * (CP_LIQ_MEOH_J_MOL_K * dt + 0.5 * 0.17 * dt * dt)
            + (1.0 - x_meoh) * (CP_LIQ_H2O_J_MOL_K * dt + 0.5 * 0.015 * dt * dt)
    };
    let h_in = h_liq_cp_t(t_in_k);
    let h_out = h_liq_cp_t(t_out_k);
    (total(flows_kmol_h) * (h_out - h_in) / 3600.0, h_in, h_out)
}

/// Species index sanity anchor (water is the other binary
/// component in every column duty above).
pub const COLUMN_BINARY: (usize, usize) = (MEOH, H2O);

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{CH4, CO, CO2, H2, N2};

    fn flows(pairs: &[(usize, f64)]) -> [f64; NC] {
        let mut f = [0.0; NC];
        for (i, v) in pairs {
            set_at(&mut f, *i, *v);
        }
        f
    }

    fn closure_err(feed: &[f64; NC], a: &[f64; NC], b: &[f64; NC]) -> f64 {
        (0..NC)
            .map(|i| (at(feed, i) - at(a, i) - at(b, i)).abs())
            .fold(0.0f64, f64::max)
    }

    #[test]
    fn pump_nominal_and_perturbed() {
        // P-401-like: reflux liquid ~90% MeOH, 165 -> 200 kPa.
        let feed = flows(&[(MEOH, 450.0), (H2O, 50.0)]);
        let r = pump_liquid(&feed, 326.0, 165.0, 200.0, PUMP_ETA_DEFAULT);
        eprintln!(
            "P-401-like shaft={:.4} kW head={:.2} m rho={:.1} dT={:.5} K",
            r.shaft_kw,
            r.head_m,
            r.rho_kg_m3,
            r.t_out_k - 326.0
        );
        assert!(r.shaft_kw > 0.0 && r.head_m > 0.0);
        assert!((r.hydraulic_kw - PUMP_ETA_DEFAULT * r.shaft_kw).abs() < 1e-12);
        assert!(r.t_out_k >= 326.0 && r.t_out_k < 326.1);
        assert!((760.0..790.0).contains(&r.rho_kg_m3));
        // Perturbed: double flow and double dP -> ~4x shaft.
        let feed2 = flows(&[(MEOH, 900.0), (H2O, 100.0)]);
        let r2 = pump_liquid(&feed2, 326.0, 165.0, 235.0, PUMP_ETA_DEFAULT);
        assert!((r2.shaft_kw / r.shaft_kw - 4.0).abs() < 0.01);
        // P-403-like wastewater: mostly water, 155 -> 900 kPa.
        let ww = flows(&[(MEOH, 20.0), (H2O, 480.0)]);
        let r3 = pump_liquid(&ww, 373.15, 155.0, 900.0, PUMP_ETA_DEFAULT);
        eprintln!(
            "P-403-like shaft={:.3} kW head={:.1} m rho={:.1}",
            r3.shaft_kw, r3.head_m, r3.rho_kg_m3
        );
        assert!(r3.shaft_kw > r.shaft_kw);
        assert!((920.0..960.0).contains(&r3.rho_kg_m3));
        // Zero dP -> zero power, no temperature rise.
        let r0 = pump_liquid(&feed, 326.0, 200.0, 200.0, PUMP_ETA_DEFAULT);
        assert_eq!(r0.shaft_kw, 0.0);
        assert_eq!(r0.t_out_k, 326.0);
    }

    #[test]
    fn valve_letdown_crude_nominal_and_perturbed() {
        // VLV-401-like crude: MeOH/H2O liquid with dissolved
        // lights at separator conditions, let down to ~1.9 bar.
        let crude = flows(&[
            (H2, 30.0),
            (CO, 10.0),
            (CO2, 60.0),
            (CH4, 20.0),
            (N2, 2.0),
            (H2O, 250.0),
            (MEOH, 1250.0),
        ]);
        let r = valve_letdown(&crude, 313.15, 7000.0, 190.0);
        eprintln!(
            "VLV-401-like T_out={:.2} K psi_out={:.4} dh={:.2} J/mol",
            r.t_out_k,
            r.vapor_frac_out,
            r.h_out_j_mol - r.h_in_j_mol
        );
        // Isenthalpic closure and material closure.
        assert!((r.h_out_j_mol - r.h_in_j_mol).abs() < 5.0);
        assert!(closure_err(&crude, &r.vapour_kmol_h, &r.liquid_kmol_h) < 1e-6);
        // Lights flash: some vapour, outlet not hotter than
        // inlet by more than numerical slack.
        assert!(r.vapor_frac_out > 0.0 && r.vapor_frac_out < 0.5);
        assert!(r.t_out_k < 320.0 && r.t_out_k > 270.0);
        // Perturbed: warmer crude flashes more vapour.
        let warm = valve_letdown(&crude, 333.15, 7000.0, 190.0);
        assert!(warm.vapor_frac_out > r.vapor_frac_out);
        assert!(warm.t_out_k > r.t_out_k);
        // No pressure drop: outlet state ~ inlet state.
        let none = valve_letdown(&crude, 313.15, 7000.0, 7000.0);
        assert!((none.t_out_k - 313.15).abs() < 1.0);
    }

    #[test]
    fn mixer_adiabatic_nominal_and_perturbed() {
        // MX-402-like: fresh syngas 45 degC + hot recycle.
        let fresh = flows(&[
            (H2, 3300.0),
            (CO, 1300.0),
            (CO2, 800.0),
            (CH4, 120.0),
            (N2, 60.0),
            (MEOH, 5.0),
        ]);
        let recycle = flows(&[
            (H2, 12500.0),
            (CO, 3500.0),
            (CO2, 5500.0),
            (CH4, 21000.0),
            (N2, 940.0),
            (MEOH, 20.0),
        ]);
        let r = mixer_adiabatic(
            &[
                MixerInlet {
                    flows_kmol_h: fresh,
                    t_k: 318.15,
                    p_kpa: 7400.0,
                },
                MixerInlet {
                    flows_kmol_h: recycle,
                    t_k: 328.15,
                    p_kpa: 7450.0,
                },
            ],
            7350.0,
        );
        eprintln!(
            "MX-402-like T_out={:.2} K psi={:.4}",
            r.t_out_k, r.vapor_frac_out
        );
        assert!(r.t_out_k > 318.15 && r.t_out_k < 328.15);
        for i in 0..NC {
            assert!((at(&r.flows_kmol_h, i) - at(&fresh, i) - at(&recycle, i)).abs() < 1e-9);
        }
        // Enthalpy closure at the reported outlet state.
        let z = mole_fracs(&r.flows_kmol_h);
        let h_out = stream_state(r.t_out_k, 7350.0, &z).h_j_mol;
        assert!((h_out - r.h_mix_j_mol).abs() < 5.0);
        // Perturbed: hotter recycle -> hotter mix, monotonically.
        let hot = mixer_adiabatic(
            &[
                MixerInlet {
                    flows_kmol_h: fresh,
                    t_k: 318.15,
                    p_kpa: 7400.0,
                },
                MixerInlet {
                    flows_kmol_h: recycle,
                    t_k: 348.15,
                    p_kpa: 7450.0,
                },
            ],
            7350.0,
        );
        assert!(hot.t_out_k > r.t_out_k);
        // MX-401-like: CO2 make-up into separator vapour, both
        // 40 degC -> mix stays at ~40 degC.
        let sep = flows(&[
            (H2, 3300.0),
            (CO, 1300.0),
            (CO2, 530.0),
            (CH4, 120.0),
            (N2, 60.0),
        ]);
        let co2 = flows(&[(CO2, 273.0)]);
        let m401 = mixer_adiabatic(
            &[
                MixerInlet {
                    flows_kmol_h: sep,
                    t_k: 313.15,
                    p_kpa: 3350.0,
                },
                MixerInlet {
                    flows_kmol_h: co2,
                    t_k: 313.15,
                    p_kpa: 3350.0,
                },
            ],
            3300.0,
        );
        assert!((m401.t_out_k - 313.15).abs() < 2.0);
    }

    #[test]
    fn splitter_closure_and_bounds() {
        let feed = flows(&[(H2, 1000.0), (CH4, 500.0), (MEOH, 3.0)]);
        let r = splitter(&feed, 0.036);
        assert!(closure_err(&feed, &r.branch_kmol_h, &r.remainder_kmol_h) < 1e-12);
        assert!((at(&r.branch_kmol_h, H2) - 36.0).abs() < 1e-12);
        let all = splitter(&feed, 1.0);
        assert_eq!(total(&all.remainder_kmol_h), 0.0);
        let none = splitter(&feed, 0.0);
        assert_eq!(total(&none.branch_kmol_h), 0.0);
    }

    #[test]
    fn reflux_drums_nominal_and_perturbed() {
        // V-403-like: T-401 overhead (MeOH + lights) at drum
        // 326 K / 165 kPa: lights vent, MeOH mostly liquid.
        let overhead = flows(&[
            (H2, 25.0),
            (CO, 8.0),
            (CO2, 55.0),
            (CH4, 18.0),
            (N2, 2.0),
            (H2O, 15.0),
            (MEOH, 480.0),
        ]);
        let r = reflux_drum(&overhead, 326.0, 165.0);
        eprintln!(
            "V-403-like psi={:.4} xMeOH_liq={:.4} yMeOH_vap={:.4}",
            r.vapor_frac, r.x_meoh_liquid, r.y_meoh_vapour
        );
        assert!(closure_err(&overhead, &r.vapour_kmol_h, &r.liquid_kmol_h) < 1e-6);
        assert!(r.vapor_frac > 0.0 && r.vapor_frac < 0.6);
        assert!(r.x_meoh_liquid > 0.7);
        // Perturbed: hotter drum vaporises more.
        let hot = reflux_drum(&overhead, 340.0, 165.0);
        assert!(hot.vapor_frac > r.vapor_frac);
        // V-404-like: total-condenser liquid ~99.85% MeOH at
        // bubble point: vapour fraction ~0.
        let dist = flows(&[(MEOH, 998.5), (H2O, 1.5)]);
        let d = reflux_drum(&dist, 337.0, 140.0);
        eprintln!("V-404-like psi={:.5}", d.vapor_frac);
        assert!(d.vapor_frac < 0.05);
        assert!(closure_err(&dist, &d.vapour_kmol_h, &d.liquid_kmol_h) < 1e-6);
    }

    #[test]
    fn feed_effluent_coupled_balance() {
        // E-403A/B-like loop gas: cold feed heated to 220 degC,
        // hot effluent in at 255 degC, outlet predicted.
        let cold = flows(&[
            (H2, 15800.0),
            (CO, 4800.0),
            (CO2, 6300.0),
            (CH4, 21100.0),
            (N2, 1000.0),
            (H2O, 10.0),
            (MEOH, 25.0),
        ]);
        let hot = flows(&[
            (H2, 13200.0),
            (CO, 3400.0),
            (CO2, 5700.0),
            (CH4, 21100.0),
            (N2, 1000.0),
            (H2O, 350.0),
            (MEOH, 1450.0),
        ]);
        let r = feed_effluent_hx(&cold, 325.0, 493.15, 7300.0, &hot, 528.15, 7150.0);
        eprintln!(
            "E-403A/B-like Q={:.1} kW T_hot_out={:.2} K LMTD={:.2} UA={:.1} approach={:.2}",
            r.q_kw, r.t_hot_out_k, r.lmtd_k, r.ua_kw_k, r.min_approach_k
        );
        assert!(r.q_kw > 0.0);
        assert!(r.t_hot_out_k < 528.15 && r.t_hot_out_k > 325.0);
        assert!(r.min_approach_k > 0.0);
        assert!(r.ua_kw_k > 0.0);
        // Energy closure: hot-side enthalpy drop = Q.
        let z_hot = mole_fracs(&hot);
        let dh = stream_state(528.15, 7150.0, &z_hot).h_j_mol
            - stream_state(r.t_hot_out_k, 7150.0, &z_hot).h_j_mol;
        let q_hot = total(&hot) * dh / 3600.0;
        assert!((q_hot - r.q_kw).abs() / r.q_kw < 0.01);
        // Perturbed: lower cold-outlet spec -> less duty,
        // hotter predicted hot outlet.
        let less = feed_effluent_hx(&cold, 325.0, 473.15, 7300.0, &hot, 528.15, 7150.0);
        assert!(less.q_kw < r.q_kw);
        assert!(less.t_hot_out_k > r.t_hot_out_k);
    }

    #[test]
    fn column_condenser_reboiler_duties() {
        // E-410-like total condenser: overhead vapour 2.55x
        // distillate at ~99.85% MeOH.
        let q_cond = column_condenser_duty_kw(3400.0, 0.9985, 341.0, 0.9985, 337.0);
        eprintln!("E-410-like q_cond={q_cond:.1} kW");
        assert!(q_cond < 0.0);
        // Latent-heat scale: ~35.2 kJ/mol MeOH.
        let per_mol = -q_cond * 3600.0 / 3400.0;
        assert!((30_000.0..42_000.0).contains(&per_mol));
        // E-411-like kettle: boilup from water-rich bottoms.
        let q_reb = column_reboiler_duty_kw(3400.0, 0.02, 383.0, 157.5);
        eprintln!("E-411-like q_reb={q_reb:.1} kW");
        assert!(q_reb > 0.0);
        let per_mol_reb = q_reb * 3600.0 / 3400.0;
        assert!((30_000.0..48_000.0).contains(&per_mol_reb));
        // Perturbed: more boilup -> proportionally more duty.
        let q2 = column_reboiler_duty_kw(6800.0, 0.02, 383.0, 157.5);
        assert!((q2 / q_reb - 2.0).abs() < 1e-9);
        // E-409-like: MeOH-rich bottoms (T-401 xB ~0.81).
        let q409 = column_reboiler_duty_kw(1600.0, 0.81, 355.0, 185.0);
        assert!(q409 > 0.0);
    }

    #[test]
    fn lane_d_nominal_reference_scalars() {
        // Lane B/B2 nominal reference scalars (2026-12-29),
        // thresholds species < 0.5 %, T < 0.5 K, duty/work
        // < 1 %. Reference = donor simulator evaluations.
        let rel = |a: f64, b: f64| (a - b).abs() / b.abs();
        // Pumps: reference liquid densities 764.7 / 747.4 /
        // 927.5 kg/m3; reference shaft implied by the
        // constant-density model shaft scaled by rho ratio
        // (shaft ~ 1/rho at fixed flow, dP, eta).
        let p401 = pump_liquid(
            &flows(&[
                (H2, 0.005669),
                (CO, 0.004913),
                (CO2, 1.551857),
                (CH4, 0.191809),
                (N2, 0.001134),
                (H2O, 5.195660),
                (MEOH, 182.023283),
            ]),
            326.0,
            165.0,
            200.0,
            PUMP_ETA_DEFAULT,
        );
        assert!(
            rel(p401.rho_kg_m3, 764.7) < 0.01,
            "p401 rho {}",
            p401.rho_kg_m3
        );
        assert!(rel(p401.shaft_kw, 0.097702 * 795.74 / 764.7) < 0.01);
        let p402 = pump_liquid(
            &flows(&[(H2O, 2.765521), (MEOH, 1854.535477)]),
            347.104983,
            135.0,
            170.0,
            PUMP_ETA_DEFAULT,
        );
        assert!(
            rel(p402.rho_kg_m3, 747.4) < 0.01,
            "p402 rho {}",
            p402.rho_kg_m3
        );
        assert!(rel(p402.shaft_kw, 0.974472 * 791.14 / 747.4) < 0.01);
        let p403 = pump_liquid(
            &flows(&[(H2O, 70.219860), (MEOH, 3.583756)]),
            377.816897,
            155.0,
            900.0,
            PUMP_ETA_DEFAULT,
        );
        assert!(
            rel(p403.rho_kg_m3, 927.5) < 0.01,
            "p403 rho {}",
            p403.rho_kg_m3
        );
        assert!(rel(p403.shaft_kw, 0.390161 * 975.85 / 927.5) < 0.01);
        // Density falls with temperature for both condensables.
        assert!(liquid_density_kg_m3(MEOH, 347.0) < liquid_density_kg_m3(MEOH, 326.0));
        assert!(liquid_density_kg_m3(H2O, 377.0) < liquid_density_kg_m3(H2O, 326.0));

        // MX-401 donor case: condensate + CO2 make-up, both
        // 313.15 K / 3300 kPa. Reference adiabatic outlet
        // 313.06 K, psi 0.182551, vapour CO2 270.528 kmol/h,
        // dissolved CO2 2.235 kmol/h.
        let mx = mixer_adiabatic(
            &[
                MixerInlet {
                    flows_kmol_h: flows(&[
                        (H2, 0.002426),
                        (CO2, 0.094633),
                        (CH4, 0.004853),
                        (H2O, 1213.140123),
                    ]),
                    t_k: 313.15,
                    p_kpa: 3300.0,
                },
                MixerInlet {
                    flows_kmol_h: flows(&[(CO2, 272.668401)]),
                    t_k: 313.15,
                    p_kpa: 3300.0,
                },
            ],
            3300.0,
        );
        eprintln!(
            "MX-401 donor T={:.3} psi={:.6}",
            mx.t_out_k, mx.vapor_frac_out
        );
        assert!((mx.t_out_k - 313.06).abs() < 0.5);
        assert!(rel(mx.vapor_frac_out, 0.182551) < 0.005);
        let z = mole_fracs(&mx.flows_kmol_h);
        let st = stream_state(mx.t_out_k, 3300.0, &z);
        let tot = total(&mx.flows_kmol_h);
        let vap_co2 = tot * st.vapor_frac * at(&st.y, CO2);
        let liq_co2 = tot * (1.0 - st.vapor_frac) * at(&st.x, CO2);
        eprintln!("MX-401 CO2 vap={vap_co2:.3} liq={liq_co2:.3}");
        assert!(rel(vap_co2, 270.528) < 0.005);
        assert!(rel(liq_co2, 2.235) < 0.005);

        // E-411 kettle service: reference duty 30371 kW,
        // outlet 385.131 K at outlet vapour fraction
        // 0.973232 (feed 2757.131 kmol/h, x_MeOH 0.048558,
        // 373.817 K, 160 kPa).
        let e411 =
            kettle_reboiler_duty(2757.130623, 0.048558, 373.816897, 160.0, 0.9732315947265474);
        eprintln!("E-411 kettle q={:.1} T={:.3}", e411.q_kw, e411.t_out_k);
        assert!(rel(e411.q_kw, 30371.0) < 0.01);
        assert!((e411.t_out_k - 385.131).abs() < 0.5);
        // Latent-only cross-check stays the smaller number.
        let latent = column_reboiler_duty_kw(2683.327, 0.048558, 377.817, 157.5);
        assert!(latent < e411.q_kw);

        // E-404 liquid product cooler: sensible duty only,
        // order -0.92 MW, not the -13.99 MW vapour-feed
        // flash artefact.
        let (q404, _, _) = binary_liquid_cooler_duty_kw(
            &flows(&[(H2O, 1.784207), (MEOH, 1196.474501)]),
            347.104983,
            313.15,
        );
        eprintln!("E-404 liquid q={q404:.1}");
        assert!((-1000.0..-850.0).contains(&q404));
        // P1 HTXR closure: within 1 % of the reference
        // liquid-feed diagnostic extrapolated to the pinned
        // inlet state (~-975 kW; constant-Cp form gave
        // -916 kW, -6 %).
        assert!(rel(q404, -975.0) < 0.01, "E-404 {q404} vs -975");
        // E-410 total condenser at the nominal overhead
        // state (reflux + distillate 3055.6 kmol/h, x_D
        // 0.9985, vapour 351.105 K -> liquid 347.105 K):
        // reference HTXR duty -29477 kW; Watson latent heat
        // brings the former -30158 kW (+2.31 % magnitude)
        // inside the 1 % duty threshold.
        let q410 = column_condenser_duty_kw(3055.6, 0.9985, 351.105, 0.9985, 347.105);
        eprintln!("E-410 condenser q={q410:.1}");
        assert!(rel(q410, -29477.0) < 0.01, "E-410 {q410} vs -29477");
    }
}

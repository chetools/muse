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
use crate::{h_liq_meoh_h2o, h_vap_meoh_h2o, k_meoh_h2o, H2O, MEOH, MW, NC};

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
/// Liquid densities at ~25-65 degC, kg/m3, per species in plant
/// order. Only the condensables occur in pump service; gas
/// entries are nominal liquid densities so a stray dissolved-gas
/// mole fraction still yields a finite mixture density.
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
/// efficiency `eta`. Shaft power `m_dot dP / (rho eta)`; the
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
        inv_rho += m_i / at(&RHO_LIQ_KG_M3, i).max(1.0);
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
    let h_vap = h_vap_meoh_h2o::<f64>(y_meoh, t_top_k);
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
        assert!((780.0..830.0).contains(&r.rho_kg_m3));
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
        assert!((950.0..1000.0).contains(&r3.rho_kg_m3));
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
}

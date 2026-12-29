//! Heat-exchanger unit wrappers (UI tags E-401, E-402, E-403B, E-404, E-405, E-407, E-410, E-412) over
//! `eo_physics::hx`: specified-outlet-temperature enthalpy
//! balances, epsilon-NTU rating, LMTD/F design, air-cooler sizing,
//! multi-stream problem-table targeting, and E-402 HP-steam
//! raising. Process-side only; no plant wiring changes in this
//! track (coupled integration is a later wave).

pub use eo_physics::hx::{
    air_cooler, f_factor_1_2, hp_steam_kg_h, hx_design, hx_rate_ua,
    hx_service_duty, hx_specified_t_out, lmtd, problem_table,
    stream_state, stream_state_reference, AirCoolerResult, HxDuty,
    HxService, ProblemTable, StreamState, TableStream, HP_STEAM_DHVAP_KJ_KG,
    HP_STEAM_T_C, HX_SERVICES,
};

/// Nominal duty (kW into the process stream, vapour fractions) for
/// an exchanger tag in [`HX_SERVICES`], e.g. `"E-402"`.
/// `None` for an unknown tag.
pub fn nominal_duty_by_tag(tag: &str) -> Option<HxDuty> {
    HX_SERVICES.iter().find(|s| s.tag == tag).map(hx_service_duty)
}

/// HP steam raised at nominal E-402 conditions, kg/h per
/// 100 kmol/h of reformed gas.
pub fn e402_nominal_steam_kg_h() -> f64 {
    match nominal_duty_by_tag("E-402") {
        Some(d) => hp_steam_kg_h(-d.q_kw),
        None => 0.0,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn hx_units_nominal_duties() {
        for svc in HX_SERVICES.iter() {
            let d = nominal_duty_by_tag(svc.tag);
            assert!(d.is_some(), "{}", svc.tag);
            if let Some(d) = d {
                assert!(d.q_kw.is_finite() && d.q_kw != 0.0, "{}", svc.tag);
            }
        }
        assert!(nominal_duty_by_tag("E-999").is_none());
        assert!(e402_nominal_steam_kg_h() > 0.0);
    }
}

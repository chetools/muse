//! Auxiliary unit wrappers over `eo_physics::aux_units`:
//! pumps P-401/P-402/P-403, let-down valve VLV-401, mixers
//! MX-401/MX-402, splitter SP-401, reflux drums V-403/V-404,
//! the coupled feed-effluent exchanger E-403A/E-403B, and the
//! column condenser/reboiler duties E-408..E-411. E-412
//! (syngas cooler) and E-413 (oxygen aftercooler) are
//! specified-outlet-T services in the plant duty report.

pub use eo_physics::aux_units::{
    column_condenser_duty_kw, column_reboiler_duty_kw, feed_effluent_hx,
    mixer_adiabatic, pump_liquid, reflux_drum, splitter,
    temperature_at_enthalpy, valve_letdown, DrumResult,
    FeedEffluentResult, MixerInlet, MixerResult, PumpResult,
    SplitterResult, ValveResult, PUMP_ETA_DEFAULT,
};

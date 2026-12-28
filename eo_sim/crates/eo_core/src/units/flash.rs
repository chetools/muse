//! Separator flash units V-401 (syngas separator) and V-402
//! (methanol separator) on the rigorous SRK TP flash in
//! `eo_physics::flash`, plus the stream state carrying the
//! exported vapour fraction.

use eo_physics::flash::{flash_tp, FlashResult, FlashWarm};
use eo_physics::NC;

/// Stream state: component molar flows (kmol/h, plant species
/// order), temperature (K), pressure (kPa) and vapour mole
/// fraction (dimensionless, 0 liquid .. 1 vapour).
#[derive(Clone, Copy, Debug)]
pub struct StreamState {
    pub flows_kmol_h: [f64; NC],
    pub t_k: f64,
    pub p_kpa: f64,
    pub vapor_frac: f64,
}

impl StreamState {
    pub fn total_kmol_h(&self) -> f64 {
        self.flows_kmol_h.iter().sum()
    }
    /// Mole fractions (dimensionless); all zero for an empty stream.
    pub fn mole_frac(&self) -> [f64; NC] {
        let tot = self.total_kmol_h();
        let mut z = [0.0; NC];
        if tot > 0.0 {
            for (slot, f) in z.iter_mut().zip(self.flows_kmol_h.iter()) {
                *slot = f / tot;
            }
        }
        z
    }
}

/// Flash `feed` at its own temperature/pressure; returns
/// (vapour, liquid) stream states and the flash result, whose
/// `vapor_frac` is the feed stream exported vapour fraction.
pub fn flash_separator(
    feed: &StreamState,
    warm: Option<&FlashWarm>,
) -> (StreamState, StreamState, FlashResult) {
    let z = feed.mole_frac();
    let result = flash_tp(&z, feed.t_k, feed.p_kpa * 1000.0, warm);
    let tot = feed.total_kmol_h();
    let mut vap_flows = [0.0; NC];
    let mut liq_flows = [0.0; NC];
    for i in 0..NC {
        if let (Some(v), Some(l)) = (vap_flows.get_mut(i), liq_flows.get_mut(i)) {
            let y = result.y.get(i).copied().unwrap_or(0.0);
            let x = result.x.get(i).copied().unwrap_or(0.0);
            *v = result.vapor_frac * tot * y;
            *l = (1.0 - result.vapor_frac) * tot * x;
        }
    }
    (
        StreamState {
            flows_kmol_h: vap_flows,
            t_k: feed.t_k,
            p_kpa: feed.p_kpa,
            vapor_frac: 1.0,
        },
        StreamState {
            flows_kmol_h: liq_flows,
            t_k: feed.t_k,
            p_kpa: feed.p_kpa,
            vapor_frac: 0.0,
        },
        result,
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn flash_separator_v402_balance() {
        let feed = StreamState {
            flows_kmol_h: [660.0, 90.0, 50.0, 40.0, 15.0, 0.0, 10.0, 135.0],
            t_k: 313.15,
            p_kpa: 8500.0,
            vapor_frac: 0.0,
        };
        let (vap, liq, result) = flash_separator(&feed, None);
        assert!(result.vapor_frac > 0.5 && result.vapor_frac < 1.0);
        assert_eq!(vap.vapor_frac, 1.0);
        assert_eq!(liq.vapor_frac, 0.0);
        for i in 0..NC {
            let bal = vap.flows_kmol_h.get(i).copied().unwrap_or(0.0)
                + liq.flows_kmol_h.get(i).copied().unwrap_or(0.0);
            let want = feed.flows_kmol_h.get(i).copied().unwrap_or(0.0);
            assert!((bal - want).abs() <= 1e-3, "species {i}: {bal} vs {want}");
        }
    }
}

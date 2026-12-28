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
    #[test]
    fn flash_separator_gate1_fixture() {
        // Reference-simulator Gate 1 point V402 85 bar 40 C,
        // feed scaled to 1000 kmol/h (fixture table in
        // eo_physics::flash tests holds the 100 kmol/h basis).
        let feed = StreamState {
            flows_kmol_h: [660.0, 90.0, 50.0, 40.0, 15.0, 0.0, 10.0, 135.0],
            t_k: 313.15,
            p_kpa: 8500.0,
            vapor_frac: 0.0,
        };
        let (vap, liq, result) = flash_separator(&feed, None);
        let psi_ref = 0.854921639;
        assert!(
            (result.vapor_frac - psi_ref).abs() / psi_ref < 0.001,
            "psi {} vs {psi_ref}",
            result.vapor_frac
        );
        let vap_ref = [
            659.5430039,
            89.86162073,
            46.13646104,
            39.69662999,
            14.97555362,
            0.0,
            0.2339938025,
            4.474882421,
        ];
        let liq_ref = [
            0.4570413863,
            0.1383874538,
            3.863539323,
            0.3033701928,
            0.0244473596,
            0.0,
            9.766005389,
            130.5251132,
        ];
        for i in 0..NC {
            for (got, want) in [
                (
                    vap.flows_kmol_h.get(i).copied().unwrap_or(0.0),
                    vap_ref.get(i).copied().unwrap_or(0.0),
                ),
                (
                    liq.flows_kmol_h.get(i).copied().unwrap_or(0.0),
                    liq_ref.get(i).copied().unwrap_or(0.0),
                ),
            ] {
                if want > 0.1 {
                    assert!(
                        (got - want).abs() / want < 0.005,
                        "species {i}: {got} vs {want}"
                    );
                }
            }
        }
    }
}

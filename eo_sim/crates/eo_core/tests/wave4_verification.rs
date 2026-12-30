//! Wave 4 verification gate: 528.15 K equilibrium lnK convention
//! audit and nominal + perturbed full-plant sweep with element
//! closure and intermediate unit states (V-401, V-402, R-401,
//! R-402, R-403, T-402).

use eo_core::plant::{
    f_idx, solve_plant_sequential, stage_t_idx, stage_x_idx, t_idx, z_idx, PlantInputs,
    T402_STAGES, W_WASH,
};
use eo_core::replica_thermo::{replica_equilibrium, replica_equilibrium_residuals};

// eo species order: H2, CO, CO2, CH4, N2, O2, H2O, CH3OH
const ELEMENTS: [[f64; 8]; 4] = [
    [0.0, 1.0, 1.0, 1.0, 0.0, 0.0, 0.0, 1.0], // C
    [2.0, 0.0, 0.0, 4.0, 0.0, 0.0, 2.0, 4.0], // H
    [0.0, 1.0, 2.0, 0.0, 0.0, 2.0, 1.0, 1.0], // O
    [0.0, 0.0, 0.0, 0.0, 2.0, 0.0, 0.0, 0.0], // N
];

fn at(v: &[f64], i: usize) -> f64 {
    v.get(i).copied().unwrap_or(0.0)
}

fn comp(v: &[f64], s: usize, i: usize) -> f64 {
    at(v, f_idx(s)) * at(v, z_idx(s, i))
}

fn max_element_closure(v: &[f64]) -> f64 {
    let mut worst = 0.0f64;
    for row in ELEMENTS.iter() {
        let mut total = 0.0;
        for s in [0usize, 3, 6, 13] {
            for i in 0..8 {
                total += row.get(i).copied().unwrap_or(0.0) * comp(v, s, i);
            }
        }
        total += row.get(6).copied().unwrap_or(0.0) * at(v, W_WASH);
        for s in [12usize, 25, 31, 42, 43] {
            for i in 0..8 {
                total -= row.get(i).copied().unwrap_or(0.0) * comp(v, s, i);
            }
        }
        worst = worst.max(total.abs());
    }
    worst
}

#[test]
fn lnk_528k_convention_is_kp_to_ky_with_p0_one_atm() {
    // Composition with both mole-fraction ratios r1 = r2 = 1
    // exactly, so residual_j = -ln K_y,j(T, P).
    let n: [f64; 8] = [10.0, 4.0, 0.4, 3.6, 0.0, 0.0, 1.0, 1.0];
    let t_k = 528.15;
    let mut ln_k_std = [0.0f64; 2];
    for (k, p_kpa) in [101.325f64, 7150.0, 7500.0].iter().enumerate() {
        let r = replica_equilibrium_residuals::<f64>(&n, 0.0, 0.0, t_k, *p_kpa);
        for j in 0..2 {
            // Both reactions have dnu = -2, so
            // ln K_y = ln K_std + 2 ln(P / p0), p0 = 101.325 kPa
            // (the bridge standard state is 298.15 K, 101325 Pa).
            let ln_ky = -r.get(j).copied().unwrap_or(f64::NAN);
            let recovered = ln_ky - 2.0 * (*p_kpa / 101.325).ln();
            assert!(recovered.is_finite(), "lnK j={j} P={p_kpa} not finite");
            if k == 0 {
                if let Some(slot) = ln_k_std.get_mut(j) {
                    *slot = recovered;
                }
            } else {
                let base = ln_k_std.get(j).copied().unwrap_or(f64::NAN);
                assert!(
                    (recovered - base).abs() < 1e-9,
                    "lnK_std j={j} must be pressure-invariant: {recovered} vs {base}"
                );
            }
        }
    }
    // Physical magnitudes at 528.15 K from standard Gibbs energies:
    // CO + 2 H2 -> CH3OH and CO2 + 3 H2 -> CH3OH + H2O.
    let ln_k1 = ln_k_std.first().copied().unwrap_or(f64::NAN);
    let ln_k2 = ln_k_std.get(1).copied().unwrap_or(f64::NAN);
    assert!((-7.0..-5.5).contains(&ln_k1), "lnK1(528K) = {ln_k1}");
    assert!((-11.5..-10.0).contains(&ln_k2), "lnK2(528K) = {ln_k2}");
    // At 75 bar the mole-fraction constant is shifted by
    // 2 ln(7500/101.325) = 8.6087 (not 2 ln 75 = 8.6350; the
    // standard pressure is 1 atm, not 1 bar).
    let r75 = replica_equilibrium_residuals::<f64>(&n, 0.0, 0.0, t_k, 7500.0);
    let ln_ky1_75 = -r75.first().copied().unwrap_or(f64::NAN);
    assert!(
        (ln_ky1_75 - ln_k1 - 8.608_650_254).abs() < 1e-6,
        "75 bar shift {}",
        ln_ky1_75 - ln_k1
    );
    // Equilibrium conversion sanity for a syngas feed at 75 bar.
    let feed: [f64; 8] = [200.0, 60.0, 20.0, 10.0, 5.0, 0.0, 0.0, 0.0];
    let n_eq = match replica_equilibrium(&feed, t_k, 7_500_000.0) {
        Ok(v) => v,
        Err(e) => panic!("equilibrium failed: {e}"),
    };
    let meoh = n_eq.get(7).copied().unwrap_or(0.0);
    assert!(
        (40.0..55.0).contains(&meoh),
        "equilibrium CH3OH per 295 feed at 528K/75bar = {meoh}"
    );
}

#[test]
fn offgrid_plant_sweep_closes_and_intermediate_states_are_physical() {
    let base = PlantInputs::base();
    let mut cases: Vec<(String, PlantInputs)> = vec![("nominal".to_string(), base.clone())];
    let mut add = |name: &str, f: &dyn Fn(&mut PlantInputs)| {
        let mut inp = base.clone();
        f(&mut inp);
        cases.push((name.to_string(), inp));
    };
    add("ng_o2_plus5", &|i: &mut PlantInputs| {
        i.ng_kg_h *= 1.05;
        i.o2_kg_h *= 1.05;
    });
    add("ng_o2_minus5", &|i: &mut PlantInputs| {
        i.ng_kg_h *= 0.95;
        i.o2_kg_h *= 0.95;
    });
    add("sc_low_co2_high", &|i: &mut PlantInputs| {
        i.sc_ratio = 0.65;
        i.co2_kg_h *= 1.2;
    });
    add("sc_high_co2_low", &|i: &mut PlantInputs| {
        i.sc_ratio = 0.76;
        i.co2_kg_h *= 0.8;
    });
    add("p_low_t_low", &|i: &mut PlantInputs| {
        i.p_syn_kpa = 6500.0;
        i.t_syn_c = 240.0;
    });
    add("p_high_t_high", &|i: &mut PlantInputs| {
        i.p_syn_kpa = 7800.0;
        i.t_syn_c = 270.0;
    });
    add("purge_reflux_corners", &|i: &mut PlantInputs| {
        i.purge_frac = 0.05;
        i.reflux_ratio = 1.3;
    });
    add("offgrid_mixed", &|i: &mut PlantInputs| {
        i.ng_kg_h = 36500.0;
        i.sc_ratio = 0.68;
        i.o2_kg_h = 20800.0;
        i.co2_kg_h = 13500.0;
        i.p_syn_kpa = 6900.0;
        i.t_syn_c = 247.0;
        i.purge_frac = 0.031;
        i.reflux_ratio = 1.42;
    });
    assert!(cases.len() >= 7, "nominal + at least 6 perturbed points");
    for (name, inp) in &cases {
        let report = match solve_plant_sequential(inp) {
            Ok(r) => r,
            Err(e) => panic!("{name}: sequential plant failed: {e}"),
        };
        let v = &report.values;
        let closure = max_element_closure(v);
        assert!(
            closure <= 1e-2,
            "{name}: element closure {closure:.3e} kmol/h exceeds 1e-2"
        );
        // Intermediate states: every named unit outlet is a
        // positive, finite stream at a physical temperature.
        // V-401 vapour s12 / condensate s13, V-402 vapour s23 /
        // crude s24, R-401 effluent s06, R-402 effluent s09,
        // R-403 effluent s20, T-402 distillate s39 / bottoms s42.
        for s in [11usize, 12, 22, 23, 5, 8, 19, 38, 41] {
            let flow = at(v, f_idx(s));
            let t = at(v, t_idx(s));
            assert!(
                flow.is_finite() && flow > 0.0,
                "{name}: stream s{:02} flow {flow}",
                s + 1
            );
            assert!(
                t.is_finite() && (250.0..1600.0).contains(&t),
                "{name}: stream s{:02} T {t} K",
                s + 1
            );
            for i in 0..8 {
                let z = at(v, z_idx(s, i));
                assert!(
                    z.is_finite() && (-1e-9..=1.0 + 1e-9).contains(&z),
                    "{name}: stream s{:02} species {i} z {z}",
                    s + 1
                );
            }
        }
        // V-402 vapour fraction is a genuine split.
        let vf = at(v, f_idx(22)) / (at(v, f_idx(22)) + at(v, f_idx(23)));
        assert!((0.5..0.99).contains(&vf), "{name}: V-402 vf {vf}");
        // R-403 makes methanol across the converter.
        assert!(
            comp(v, 19, 7) > comp(v, 18, 7),
            "{name}: R-403 CH3OH {} -> {}",
            comp(v, 18, 7),
            comp(v, 19, 7)
        );
        // T-402 stage profile ends: purified top, lean bottom,
        // temperature rising down the column.
        let x_d = at(v, stage_x_idx(0));
        let x_b = at(v, stage_x_idx(T402_STAGES - 1));
        let t_top = at(v, stage_t_idx(0));
        let t_bot = at(v, stage_t_idx(T402_STAGES - 1));
        assert!(x_d > 0.99, "{name}: T-402 x_d {x_d}");
        assert!(x_b < 0.1, "{name}: T-402 x_b {x_b}");
        assert!(t_bot > t_top, "{name}: T-402 T {t_top} -> {t_bot}");
    }
}

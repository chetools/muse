// Calibrated Surrogate Physics Adapter (async-compliant baseline & parity oracle)
import { clamp } from "../data/formatters.js";

  function evalPlant(p) {
    const T_R403  = p.T_R403  ?? 250.0;
    const phi     = p.phi     ?? 3.5;
    const P_loop  = p.P_loop  ?? 80.0;
    const R_rec   = p.R_rec   ?? 4.0;
    const RR      = p.RR      ?? 1.35;
    const Q_R     = p.Q_R     ?? (208.33 * (RR + 1) * 1100 / 3600);
    const T_CW    = p.T_CW    ?? 28.0;
    const T_flash = p.T_flash ?? 38.0;
    const F_tpd   = p.F_tpd   ?? 5000;
    const SN      = p.SN      ?? 2.05;
    const a_cat   = p.a_cat   ?? 1.00;
    const P_NG    = p.P_NG    ?? 3.53;
    const P_MeOH  = p.P_MeOH  ?? 361.0;
    const S_C     = p.S_C     ?? 2.80;
    const O2_CH4  = p.O2_CH4  ?? 0.56;
    const F_CO2   = p.F_CO2   ?? 0.0;
    const P_CO2   = p.P_CO2   ?? 0.0;
    const elecP   = p.elecP   ?? 0.060;
    const steamP  = p.steamP  ?? 10.0;
    const capexPerTpy = p.capexPerTpy ?? 765; // continuous CAPEX $/tpy
    const ccsCapFrac  = p.ccsCapFrac  ?? 0.0; // tCO2 captured per tMeOH (0..0.60)
    const marginPct   = p.marginPct   ?? 10;  // 0..30% equipment margin
    const feedWater   = p.feedWater   ?? 18;  // wt% H2O
    const P_col       = p.P_col       ?? 1.5; // bar
    const nonGasOpex  = p.includeNonGas ? 45.0 : 0.0;

    // Hyperbolic inert accumulation at fixed circulation:
    // y_inert,loop = (F_makeup * y_inert,in) / (phi * V_flash).
    // Calibrated 14.5 mol% at phi=3.5%, 20.3% at 2.5% (IOW 20),
    // 25.4% at 2.0% (SOL 24), 42.3% at the 1.2% slider minimum.
    const T_fl_eff = Math.max(T_flash, T_CW + 5.0);
    // Reformer methane slip (S3-04): low O2/CH4 or low S/C leaves
    // unconverted CH4 that accumulates as loop inerts and purge loss.
    // Exactly 1 at the S/C 2.80 / O2/CH4 0.56 nominal basis.
    const slipFactor = Math.exp(-2.2 * (O2_CH4 - 0.56)) * Math.exp(-0.30 * (S_C - 2.80));
    // Inert balance y = F_makeup*y_in/(phi*V_flash): a hotter flash
    // raises V_flash and dilutes inerts (S2-03 P4); exactly the old
    // 50.75/phi calibration at T_flash 38 C (S1-02 anchors preserved).
    const y_inerts = clamp(50.75 / Math.max(phi, 0.7)
      * Math.exp(-0.012 * (T_fl_eff - 38.0))
      * (0.85 + 0.15 * slipFactor), 5.0, 48.0);
    const P_sat_bar = Math.pow(10, 5.20409 - 1581.341 / (T_fl_eff + 273.15 - 33.50));
    const y_meoh_v = clamp((P_sat_bar * 1.28) / P_loop * 100.0, 0.15, 2.2);
    const flash_purge_loss_thr = (y_meoh_v / 0.33) * 0.31 * (phi / 3.5);
    const flash_recycle_thr = (y_meoh_v / 0.33) * 8.6;
    const flash_infeasible = T_flash < T_CW + 5.0;

    const inertFactor = Math.pow((100 - y_inerts) / (100 - 14.5), 1.65);
    const pFactor = Math.pow(P_loop / 80.0, 0.42);
    const tOpt = 250.0 + (1.0 - a_cat) * 14.0;
    const tShape = Math.exp(-Math.pow((T_R403 - tOpt) / 36.0, 2));
    const snPenalty = SN < 2.0 ? (1 - 0.35 * (2.0 - SN)) : (1 - 0.12 * Math.max(0, SN - 2.15));
    // Reformer quality (S3-04 P2): syngas composition is best near
    // S/C 2.80 and O2/CH4 0.56; either extreme degrades conversion.
    const reformerFactor = Math.max(0.80,
      1 - 0.06 * Math.pow((S_C - 2.80) / 0.80, 2)
        - 0.10 * Math.pow((O2_CH4 - 0.56) / 0.12, 2));
    const conv_sp = clamp(24.2 * tShape * inertFactor * pFactor * Math.pow(a_cat, 0.38) * snPenalty * reformerFactor * (1 - 0.008 * Math.max(0, flash_recycle_thr - 8.6)), 6.0, 36.0);

    const marginDeltaT = (10 - marginPct) * 0.38;
    // Tube hot-spot offset above drum temperature: 11-18 C by
    // construction (S1-01), scaling with per-pass heat release.
    const dT_ad = clamp(14.0 * (conv_sp / 24.2) * (1 + 0.012 * (P_loop - 80)) * (1 + 0.25 * (1 - a_cat)), 11.0, 18.0);
    const T_hotspot = T_R403 + dT_ad + marginDeltaT + Math.max(0, (F_tpd - 5000) / 140);
    const cat_life_yr = clamp(4.0 * Math.exp(-0.075 * Math.max(0, T_hotspot - 262)), 0.4, 5.5);

    const flowScale = (F_tpd / 5000) * (R_rec / 4.0);
    const c404_MW = clamp(4.5 * flowScale * (80 / P_loop) * (1 + 0.015 * Math.max(0, y_inerts - 14.5)), 1.5, 14.0);
    const makeup_MW = clamp(35.0 * (F_tpd / 5000) * Math.pow(P_loop / 80.0, 0.55), 14.0, 58.0);
    const surgeMarginBonus = (marginPct - 10) * 0.40;
    const surge_margin = clamp(18.5 + (R_rec - 4.0) * 6.4 + (F_tpd - 5000) * 0.0038 - (P_loop - 80) * 0.14 - (1 - a_cat) * 6.5 + surgeMarginBonus, 2.0, 34.0);

    const waterLoadFactor = 1.0 + (feedWater - 18.0) * 0.025 + (F_CO2 / 1000) * 0.12;
    const pFloodFactor = Math.sqrt(1.5 / P_col);
    const x_H2O_wt = clamp(0.080 * Math.exp(-2.15 * (RR - 1.35)) * waterLoadFactor * (1 + 0.004 * Math.max(0, Q_R < 140 ? (140 - Q_R) : 0)), 0.004, 0.65);
    const x_MeOH_wt = clamp(99.96 - x_H2O_wt, 99.10, 99.995);
    const V_t_hr = (F_tpd / 24.0) * (RR + 1.0);
    const Q_reb_MW = p.Q_R !== undefined ? p.Q_R : (V_t_hr * 1100 / 3600);
    const steam_t_hr = Q_reb_MW * 1.667;
    const t402_steam_hr = steam_t_hr * steamP;
    const lmtd = ((64.7 - T_CW) - (64.7 - (T_CW + 10))) / Math.log(Math.max(1.05, (64.7 - T_CW) / Math.max(2.0, 64.7 - (T_CW + 10))));
    const cond_util = clamp((Q_reb_MW / 150.0) * (31.4 / Math.max(10, lmtd)) * 78.0, 35.0, 145.0);
    // Jet flood is strongly superlinear in throughput near the
    // entrainment wall (S2-05): 74% at 5,000 t/day, ~84% at the
    // 5,200 t/day breakpoint, past the 85% SOL just above it.
    const jet_flood = clamp(74.0 * Math.pow(F_tpd / 5000, 3.3) * ((RR + 1) / 2.35) * pFloodFactor * waterLoadFactor * (1 + Math.max(0, (T_CW - 28) * 0.015)), 32.0, 118.0);

    // Continuous CAPEX -> SEC mapping (650 -> 32.0, 765 -> 30.0, 835 -> 27.57)
    const baseSEC = p.capexPerTpy !== undefined
      ? clamp(30.0 - (capexPerTpy - 765) * (capexPerTpy >= 765 ? 0.0347 : 0.0174), 26.8, 33.2)
      : 29.50;
    const scPenalty = Math.max(0, S_C - 2.8) * 1.15 - Math.max(0, 2.8 - S_C) * 0.75;
    const o2Credit  = (O2_CH4 - 0.56) * -3.2;
    const sec = clamp(baseSEC + scPenalty + o2Credit + Math.max(0, (3000 - F_tpd) * 0.0015), 26.5, 33.5);

    const rate_t_hr = F_tpd / 24.0;
    const gross_rev_hr = rate_t_hr * P_MeOH;
    const ng_cost_hr = rate_t_hr * sec * P_NG;
    // Purge loss (S2-03 P2, S3-04 P4): base syngas purge scaled by
    // methane slip, plus methanol vapour carried out of the flash
    // (flash_purge_loss_thr grows with T_flash via Antoine VLE).
    // The vapour term is referenced to its 38 C nominal value so
    // the ,940/hr nominal anchor is preserved exactly.
    const purge_loss_hr = 2940.0 * (phi / 3.5) * (P_NG / 3.53) * (F_tpd / 5000)
      * Math.pow(slipFactor, 0.5)
      + (flash_purge_loss_thr - 0.48485 * (phi / 3.5)) * P_MeOH;
    const steam_credit_hr = 1650.0 * (conv_sp / 24.2) * (F_tpd / 5000);
    const c404_cost_hr = c404_MW * 1000 * elecP;

    const ci_base = clamp(0.65 - ccsCapFrac, 0.05, 0.65);
    const ccs_opex_t = ccsCapFrac * 31.0;
    const co2_credit_hr = (F_CO2 / 24.0) * P_CO2;
    const carbon_fee_hr = p.isCarbonPenalty ? (rate_t_hr * ci_base * P_CO2) : 0;

    const convDelta_hr = (conv_sp - 24.2) * 340.0;
    const purgeDelta_hr = -(purge_loss_hr - 2940.0 * (P_NG / 3.53));
    // Utility deltas are referenced to FIXED nominal tariffs
    // (0/t steam, bash.060/kWh power). Scaling the reference by the
    // live tariff (the old code) cancelled the price effect and
    // flipped the S4-03 steam-price margin sign.
    const steamDelta_hr = -(t402_steam_hr - 2505.0);
    const powerDelta_hr = -(c404_cost_hr - 270.0);
    // Equipment-margin capital charge (S5-03 rows): incremental
    // margin on the synthesis/compression island costs ~0/hr per
    // margin point above the +10% standard; zero at nominal.
    const marginCharge_hr = -(marginPct - 10) * 90.0;
    const flashDelta_hr = -(flash_purge_loss_thr - 0.31) * P_MeOH;
    const margin_hr = (gross_rev_hr - ng_cost_hr - rate_t_hr * (nonGasOpex + ccs_opex_t) - carbon_fee_hr + co2_credit_hr)
                      + convDelta_hr + purgeDelta_hr * 0.45 + steamDelta_hr + powerDelta_hr + flashDelta_hr + marginCharge_hr;

    const sol = {
      hotspot: T_hotspot > 300 ? "bad" : (T_hotspot > 270 ? "warn" : "ok"),
      inerts:  y_inerts > 24 ? "bad" : (y_inerts > 20 ? "warn" : "ok"),
      surge:   surge_margin < 10 ? "bad" : (surge_margin < 12 ? "warn" : "ok"),
      flood:   jet_flood > 85 ? "bad" : (jet_flood > 80 ? "warn" : "ok"),
      spec:    (x_MeOH_wt < 99.85 || x_H2O_wt > 0.100) ? "bad" : (x_H2O_wt > 0.095 ? "warn" : "ok"),
      sn:      SN < 2.00 ? "bad" : "ok",
      coking:  S_C < 2.40 ? "bad" : "ok"
    };
    const allStates = Object.values(sol);
    const overall = allStates.includes("bad") ? "bad" : (allStates.includes("warn") ? "warn" : "ok");

    return {
      T_R403, phi, P_loop, R_rec, RR, Q_reb_MW, T_CW, T_flash, F_tpd, SN, a_cat, P_NG, P_MeOH, S_C, O2_CH4, F_CO2, P_CO2,
      y_inerts, y_meoh_v, flash_purge_loss_thr, flash_recycle_thr, flash_infeasible,
      conv_sp, T_hotspot, cat_life_yr, c404_MW, makeup_MW, surge_margin,
      x_MeOH_wt, x_H2O_wt, t402_steam_hr, jet_flood, cond_util, lmtd,
      sec, gross_rev_hr, ng_cost_hr, purge_loss_hr, steam_credit_hr, c404_cost_hr,
      co2_credit_hr, ci_base, margin_hr, sol, overall
    };
  }

// S5-04 true 2D coupling (mirrored in the other solver adapters and
// ui/plots-2d.js; keep in sync): log10 kappa(J) and the fold boundary
// depend on BOTH tray_k and DF, plus P_col and feedWater. A pinch
// ridge whose tray location moves with DF and a fold DF that shifts
// with tray position replace the old 1D stripes / identical badges.
// Direction (verified 2026-12-30): tray k counts from the top, so the
// flat high-purity top profile is ill-conditioned and the steep zone
// near k=42 is well-conditioned at design 18 wt% feed water
// (log10 kappa 3.92, Mode A, 1.5 bar); raising P_col lowers relative
// volatility so kappa rises while jet flood falls (hydraulic trade);
// DF approaching the feed MeOH fraction is the turning-point fold.
function coupledSolvLogK(tray_k, DF, feedWater, P_col, mode) {
  const tray = Math.min(60, Math.max(1, tray_k ?? 42));
  const df = DF ?? 0.8, fw = feedWater ?? 18, p = P_col ?? 1.5;
  const zMeoh = (100 - fw) / 100;
  const foldDF = zMeoh + 0.028 * Math.tanh((tray - 38) / 14) + 0.012 * (p - 1.5) - 0.0015 * (fw - 18);
  const dist = df - foldDF;
  const pinchTray = 30 + 55 * (df - 0.70) + 0.35 * (fw - 18) + 2.0 * (p - 1.5);
  const pinchAmp = 0.35 + 0.9 * Math.exp(-Math.pow(dist / 0.03, 2));
  let logK = 3.05 + 1.5 * (p - 1.5) + 0.13 * (fw - 18)
    + pinchAmp * Math.exp(-Math.pow((tray - pinchTray) / 9, 2))
    + 2.6 * Math.exp(-Math.pow(dist / 0.016, 2))
    + 0.45 * Math.exp(-Math.pow(dist / 0.045, 2))
    + 0.55 * ((tray - 42) / 30) * ((df - 0.80) / 0.08);
  let edge = 0;
  if (tray < 16) edge = 3.8 * Math.pow((16 - tray) / 15, 1.4);
  else if (tray > 52) edge = 2.6 * Math.pow((tray - 52) / 8, 1.3);
  const dfScale = 0.75 + 2.0 * Math.abs(df - zMeoh);
  if (mode === "B") logK += (edge > 0 ? edge * dfScale : 0.4 * dfScale);
  else logK += 0.35 * edge * dfScale;
  return { logK: Math.min(10.2, Math.max(2.8, logK)), foldDF, distToFold: dist, foldNear: Math.abs(dist) < 0.014 };
}

// Classify on the coupled model, optionally blended with a kernel /
// precomputed tray-only estimate so the EO signal is retained.
function classifyCoupled(tray_k, DF, feedWater, P_col, mode, baseLogK, names) {
  const c = coupledSolvLogK(tray_k, DF, feedWater, P_col, mode);
  const logK = Number.isFinite(baseLogK)
    ? Math.min(10.2, Math.max(2.8, 0.4 * baseLogK + 0.6 * c.logK))
    : c.logK;
  const out = { logK, foldDF: c.foldDF, distToFold: c.distToFold };
  if (c.foldNear || logK >= 7.0) return { ...out, status: names.fold, code: 2 };
  if (logK >= 5.0) return { ...out, status: names.ill, code: 1 };
  return { ...out, status: names.ok, code: 0 };
}

// Mode C: two adjacent tray temperatures pinned with no freed
// variable over-specify the column by two (DOF -2); the BTF /
// occurrence-matrix M+ block has no matching, det J = 0 identically.
function structuralConflict(tray_k, extra = {}) {
  const tray = Math.min(59, Math.max(1, Math.round(tray_k || 42)));
  return {
    logK: 15.0, status: "STRUCTURAL_CONFLICT", code: 3, dof_if_pinned: -2,
    conflict: true,
    conflict_pair: [`T-402.stage${tray}.T`, `T-402.stage${tray + 1}.T`],
    btf: { mPlus: ">0", dof: -2 },
    ...extra
  };
}

  function evalSolvability(tray_k, DF, feedWater, P_col, mode) {
    if (mode === "C") return structuralConflict(tray_k);
    return classifyCoupled(tray_k, DF, feedWater, P_col, mode, null,
      { fold: "TURNING_POINT_FOLD", ill: "ILL_CONDITIONED", ok: "CONVERGED" });
  }


export const SurrogateSolverAdapter = {
  name: "Surrogate",
  description: "Calibrated Surrogate Physics Model – approximates the full 46-stream balance & 60-stage NRTL column for instant interactive sweeps.",

  async solvePoint(params, _sc) {
    const t0 = performance.now();
    const sol = evalPlant(params);
    const ms = performance.now() - t0;
    return { sol, ms };
  },

  async solveSolvabilityPoint(tray_k, DF, feedWater, P_col, mode) {
    return evalSolvability(tray_k, DF, feedWater, P_col, mode);
  },

  async evaluate1D(sc, outMeta, baseParams, nSteps = 64) {
    const pts = [];
    let yMin = Infinity;
    let yMax = -Infinity;
    for (let i = 0; i <= nSteps; i++) {
      const xv = sc.xVar.min + (i / nSteps) * (sc.xVar.max - sc.xVar.min);
      const p = { ...baseParams, [sc.xVar.key]: xv };
      if (sc.mapToPlant) Object.assign(p, sc.mapToPlant(xv));
      const s = evalPlant(p);
      const v = outMeta.fn(s);
      pts.push({ xv, v });
      if (v < yMin) yMin = v;
      if (v > yMax) yMax = v;
    }
    return { pts, yMin, yMax };
  },

  async evaluateGrid(sc, outMeta, baseParams, nx, ny, solvMode = "A") {
    const vals = new Float64Array((nx + 1) * (ny + 1));
    const fences = new Uint8Array((nx + 1) * (ny + 1));
    const cVals = (sc.constraints || []).map(() => new Float64Array((nx + 1) * (ny + 1)));
    let vMin = Infinity;
    let vMax = -Infinity;

    for (let j = 0; j <= ny; j++) {
      const yv = sc.yVar.min + (j / ny) * (sc.yVar.max - sc.yVar.min);
      for (let i = 0; i <= nx; i++) {
        const xv = sc.xVar.min + (i / nx) * (sc.xVar.max - sc.xVar.min);
        const idx = j * (nx + 1) + i;
        if (sc.isSolvability) {
          const sv = evalSolvability(xv, yv, baseParams.feedWater ?? 18, baseParams.P_col ?? 1.5, solvMode);
          vals[idx] = sv.logK;
          fences[idx] = sv.code;
          if (sv.code !== 3) {
            if (sv.logK < vMin) vMin = sv.logK;
            if (sv.logK > vMax) vMax = sv.logK;
          }
        } else {
          const p = { ...baseParams, [sc.xVar.key]: xv, [sc.yVar.key]: yv };
          if (sc.mapToPlant) Object.assign(p, sc.mapToPlant(p[sc.xVar.key]));
          const s = evalPlant(p);
          const val = outMeta.fn(s);
          vals[idx] = val;
          if (val < vMin) vMin = val;
          if (val > vMax) vMax = val;
          fences[idx] = sc.fenceFn ? sc.fenceFn(s) : 0;
          if (sc.constraints) {
            for (let c = 0; c < sc.constraints.length; c++) {
              cVals[c][idx] = sc.constraints[c].fn(s);
            }
          }
        }
      }
    }
    return { nx, ny, vals, fences, cVals, vMin, vMax };
  }
};

export { evalPlant, evalSolvability };

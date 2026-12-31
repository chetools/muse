// Build & QA tab (key: verification): open-literature thermo parameters, governing
// equations (KaTeX, vendored locally), and Rust-vs-reference-model
// benchmark. Presentation layer only: internal provenance strings in the
// data (filenames, raw config keys, audit notes) are not shown to students.
import { VERIFICATION_DATA as D } from "./data/verification-data.js";

const esc = (s) => String(s == null ? "" : s)
  .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const fmt = (v, d = 4) => (typeof v === "number" && isFinite(v))
  ? Number(v.toPrecision(d)).toString() : esc(v);
const TABLE = "width:100%;border-collapse:collapse;font-size:11px";
const TH = "text-align:left;padding:3px 4px;border-bottom:1px solid var(--border,#cbd5e1);white-space:nowrap";
const TD = "padding:3px 4px;border-bottom:1px solid var(--border,#e2e8f0);white-space:nowrap";
const wrap = (inner) => `<div style="overflow-x:auto;max-width:100%">${inner}</div>`;
const table = (head, rows) => wrap(`<table style="${TABLE}"><thead><tr>${
  head.map((h) => `<th style="${TH}">${h}</th>`).join("")}</tr></thead><tbody>${
  rows.map((r) => `<tr>${r.map((c) => `<td style="${TD}">${c}</td>`).join("")}</tr>`).join("")
  }</tbody></table>`);
const eq = (tex) => `<div class="eq-callout" data-tex="${esc(tex)}" style="overflow-x:auto;max-width:100%;padding:6px 2px"></div>`;
const sec = (title, inner) => `<div class="reader-section"><h3>${title}</h3>${inner}</div>`;
// Data notes were written as internal audit records. Keep their factual
// sentences, but strip internal references (task tags, audit verdicts) and
// use the tab's own "reference model" vocabulary instead of internal terms.
const studentNote = (s) => esc(String(s == null ? "" : s)
  .replace(/^CORRECT, no fix applied\.\s*/, "")
  .replace(/\s*\(Task #\d+[^)]*\)/g, "")
  .replace(/\bhero grid\b/gi, "grid")
  .replace(/\bin SECTION_[A-Z]\b/g, "in the reference model")
  .replace(/\breplica\s+/gi, "")
  .replace(/\bP_top\b/g, "top pressure")
  .replace(/\bT_top\b/g, "top temperature")
  .replace(/\bfixture\b/gi, (m) => (m[0] === "F" ? "Reference" : "reference")));

const EQUATIONS = [
  String.raw`P=\frac{RT}{V-b}-\frac{a\,\alpha(T)}{V(V+b)}\quad\text{(SRK)}`,
  String.raw`a=0.42747\frac{R^{2}T_c^{2}}{P_c},\qquad b=0.08664\frac{RT_c}{P_c}`,
  String.raw`\sqrt{\alpha}=1+m\left(1-\sqrt{T_r}\right),\quad m=0.480+1.574\,\omega-0.176\,\omega^{2}`,
  String.raw`a_{\mathrm{mix}}=\sum_i\sum_j y_i y_j\sqrt{a_i a_j}\,(1-k_{ij}),\qquad b_{\mathrm{mix}}=\sum_i y_i b_i`,
  String.raw`\ln\hat{\varphi}_i=\frac{b_i}{b_{\mathrm{mix}}}(Z-1)-\ln(Z-B)-\frac{A}{B}\left(\frac{2\sum_j y_j a_{ij}}{a_{\mathrm{mix}}}-\frac{b_i}{b_{\mathrm{mix}}}\right)\ln\!\left(1+\frac{B}{Z}\right)`,
  String.raw`\frac{C_{p,i}^{\mathrm{ig}}(T)}{R}=a_0+a_1T+a_2T^{2}+a_3T^{3}+a_4T^{4}`,
  String.raw`\Delta_r G^{\circ}(T)=\sum_i \nu_i\left[\Delta_f G_i^{\circ}(298.15)+\int_{298.15}^{T}\!\!\left(C_{p,i}^{\mathrm{ig}}-T\frac{dC_{p,i}^{\mathrm{ig}}}{dT}\right)\frac{dT}{T}\right]`,
  String.raw`\ln K^{\circ}(T)=-\frac{\Delta_r G^{\circ}(T)}{RT},\qquad \ln K_y=\ln K^{\circ}+2\ln\!\left(\frac{P}{p^{\circ}}\right)\;\;(\Delta\nu=-2)`,
  String.raw`\mathrm{CO}+2\,\mathrm{H_2}\rightleftharpoons\mathrm{CH_3OH},\qquad \mathrm{CO_2}+3\,\mathrm{H_2}\rightleftharpoons\mathrm{CH_3OH}+\mathrm{H_2O}`,
  String.raw`\tau_{ij}=\frac{b_{ij}}{RT},\qquad G_{ij}=\exp(-\alpha_{ij}\tau_{ij})\quad\text{(NRTL)}`,
  String.raw`\ln\gamma_i=\frac{\sum_j x_j\tau_{ji}G_{ji}}{\sum_k x_kG_{ki}}+\sum_j\frac{x_jG_{ij}}{\sum_k x_kG_{kj}}\left(\tau_{ij}-\frac{\sum_m x_m\tau_{mj}G_{mj}}{\sum_k x_kG_{kj}}\right)`,
  String.raw`y_iP\hat{\varphi}_i=x_i\gamma_iP_i^{\mathrm{sat}}(T)\quad\text{(gamma--phi)},\qquad y_iP=x_iH_{i,s}(T)\quad\text{(Henry)}`,
  String.raw`\ln H_{i,s}(T)=a_{i,s}+\frac{b_{i,s}}{T}\;\;[\mathrm{Pa}]`,
  String.raw`\ln P^{\mathrm{sat}}=A+\frac{B}{T}+C\ln T+DT^{E}\quad\text{(DIPPR 101, Pa, K)}`,
  String.raw`\rho_L=\frac{A}{B^{\,1+(1-T/C)^{D}}}\quad\text{(DIPPR 105)},\qquad \Delta H^{\mathrm{vap}}=A\left(1-T_r\right)^{B+CT_r+DT_r^{2}+ET_r^{3}}\quad\text{(DIPPR 106)}`,
  String.raw`L_{j-1}x_{j-1,i}+V_{j+1}y_{j+1,i}+F_jz_{j,i}=L_jx_{j,i}+V_jy_{j,i}\quad\text{(MESH material)}`,
  String.raw`y_{j,i}=E_{\mathrm{MV}}\,K_{j,i}x_{j,i}+(1-E_{\mathrm{MV}})\,y_{j+1,i},\qquad \sum_i x_{j,i}=\sum_i y_{j,i}=1`,
];

const CITATIONS = [
  "Poling, B. E., Prausnitz, J. M. &amp; O'Connell, J. P. (2001). <i>The Properties of Gases and Liquids</i>, 5th ed., Appendix A. McGraw-Hill. — critical properties, formation properties, ideal-gas Cp polynomials.",
  "Green, D. W. &amp; Perry, R. H. (2008). <i>Perry's Chemical Engineers' Handbook</i>, 8th ed., Tables 2-8, 2-32, 2-150, 2-153. McGraw-Hill. — DIPPR 101/105/106 and liquid Cp coefficients.",
  "Gmehling, J. &amp; Onken, U. <i>DECHEMA Vapor-Liquid Equilibrium Data Collection</i>, Vol. I, Part 1. — methanol–water NRTL parameters (alpha = 0.2994).",
  "Sander, R. (2023). Compilation of Henry's law constants (version 5.0.0) for water as solvent. <i>Atmos. Chem. Phys.</i> 23, 10901–12440. doi:10.5194/acp-23-10901-2023. — Henry constants in water.",
  "Fogg, P. G. T. &amp; Gerrard, W. (1991). <i>Solubility of Gases in Liquids</i>. Wiley. — Henry constants in methanol.",
  "Tokunaga, J. (1975). Solubilities of oxygen, nitrogen, and carbon dioxide in aqueous alcohol solutions. <i>J. Chem. Eng. Data</i> 20(1), 41–46.",
  "Brunner, E. (1985). Solubility of hydrogen in 10 organic solvents at 298.15, 323.15, and 373.15 K. <i>J. Chem. Eng. Data</i> 30(3), 269–273.",
  "Graboski, M. S. &amp; Daubert, T. E. (1978). A modified Soave equation of state for phase equilibrium calculations. 2. Systems containing CO2, H2S, N2, and CO. <i>Ind. Eng. Chem. Process Des. Dev.</i> 17(4), 448–454. — SRK kij / alpha form.",
  "Knapp, H., Döring, R., Oellrich, L., Plöcker, U. &amp; Prausnitz, J. M. (1982). <i>DECHEMA Chemistry Data Series</i>, Vol. VI. — SRK kij.",
  "NIST Chemistry WebBook (NIST Standard Reference Database 69) and CODATA key values. — cross-check of formation properties and vapor pressures.",
];

export function verificationTabHtml() {
  const b = D.benchmark, cfg = b.chemcad_model_configuration;
  const speciesRows = D.species.map((s) => [esc(s.formula), esc(s.cas), fmt(s.mw, 6),
    fmt(s.tc, 6), fmt(s.pc_bar, 6), fmt(s.omega, 4), fmt(s.tb, 6), fmt(s.dhf_kj, 6), fmt(s.dgf_kj, 6)]);
  const cpRows = D.species.map((s, i) => [esc(s.formula),
    ...D.cp_over_r[i].map((v) => fmt(v, 5))]);
  const kijRows = [];
  D.species.forEach((si, i) => D.species.forEach((sj, j) => {
    if (j > i && D.srk_kij[i][j] !== 0)
      kijRows.push([`${esc(si.formula)}–${esc(sj.formula)}`, fmt(D.srk_kij[i][j], 4)]);
  }));
  const henryRows = D.henry.henry_in_h2o.map((h, i) => [esc(h[0]), fmt(h[1], 6), fmt(h[2], 6),
    fmt(D.henry.henry_in_meoh[i][1], 6), fmt(D.henry.henry_in_meoh[i][2], 6)]);
  const dipprNames = ["H2O DIPPR 101 Psat", "H2O DIPPR 105 rhoL", "H2O DIPPR 106 dHvap",
    "CH3OH DIPPR 101 Psat", "CH3OH DIPPR 105 rhoL", "CH3OH DIPPR 106 dHvap"];
  const dipprRows = D.dippr.map((c, i) => [dipprNames[i],
    ["a", "b", "c", "d", "e", "tc_k"].filter((k) => k in c)
      .map((k) => `${k === "tc_k" ? "Tc K" : k}=${fmt(c[k], 7)}`).join(", ")]);
  const r403Rows = b.r403_points.map((p) => [fmt(p.t_c, 4), fmt(p.p_bar, 4),
    fmt(p.rust_total_per_295_feed, 7), fmt(p.reference_total_lbmol_h, 7), fmt(p.total_delta_pct, 5)]);
  const t402Rows = b.t402_points.map((p) => [fmt(p.reflux_ratio, 4),
    fmt(p.rust.x_distillate, 7), fmt(p.reference.x_distillate_meoh, 7),
    fmt(p.rust.t_top_k - 273.15, 6), fmt(p.reference.t_top_c, 6),
    fmt(p.rust.t_bot_k - 273.15, 6), fmt(p.reference.t_bot_c, 6),
    fmt(p.rust.q_reb_kw, 7), fmt(p.reference.q_reb_kw, 7)]);
  // Curated reference-model configuration: the factual settings, without
  // internal file names, simulator codes, or run-status strings.
  const ab = cfg.section_ab_r403, cc = cfg.section_c_t402;
  const feedComponents = (o) => Object.entries(o)
    .map(([k, v]) => `${esc(k)} ${fmt(v, 6)}`).join(", ");
  const abRows = [
    ["Thermo", esc(ab.thermo)],
    ["R-403 conditions", `T ${fmt(ab.unit_op_conditions.T_C, 4)} °C, P ${fmt(ab.unit_op_conditions.P_psia, 7)} psia`],
    ["Feed", `T ${fmt(ab.feed_stream_1.T_C, 4)} °C, P ${fmt(ab.feed_stream_1.P_bar, 4)} bar, total ${fmt(ab.feed_stream_1.total_lbmol_h, 6)} lbmol/h`],
    ["Feed components (lbmol/h)", feedComponents(ab.feed_stream_1.components_lbmol_h)],
  ];
  const ccRows = [
    ["Thermo", esc(cc.thermo)],
    ["Column", `${fmt(cc.column.stages, 4)} stages, feed stage ${fmt(cc.column.feed_stage, 4)}, top pressure ${fmt(cc.column.P_top_bar, 4)} bar (${fmt(cc.column.P_top_psia, 8)} psia), R ${fmt(cc.column.R, 4)}, B ${fmt(cc.column.B_lbmol_h, 4)} lbmol/h`],
    ["Feed", `T ${fmt(cc.feed_stream.T_C, 4)} °C, P ${fmt(cc.feed_stream.P_bar, 4)} bar (${fmt(cc.feed_stream.P_psia, 6)} psia), total ${fmt(cc.feed_stream.total_lbmol_h, 7)} lbmol/h`],
    ["Feed components (lbmol/h)", feedComponents(cc.feed_stream.components_lbmol_h)],
    ["Grid pressures (bar)", cc.hero_grid_pressures_bar.map((v) => fmt(v, 4)).join(", ")],
    ["Grid reflux ratios", cc.hero_grid_reflux_ratios.map((v) => fmt(v, 4)).join(", ")],
  ];
  // Of the internal provenance note, only this sentence describes the models.
  const cfgNote = /Two decoupled models, not one integrated flowsheet\./.test(cfg.source || "")
    ? "Two decoupled models, not one integrated flowsheet." : "";

  return `<style>#guide-body .eq-callout{overflow-x:auto;max-width:100%}#guide-body .katex-display{overflow-x:auto;overflow-y:hidden;max-width:100%;margin:0.4em 0}#guide-body p,#guide-body li{overflow-wrap:anywhere}</style><h2 style="margin:2px 0 8px">Build &amp; QA</h2>
  <p style="font-size:12px;color:var(--ink-muted,#64748b);margin:0 0 8px">How this model was built and checked. Students: the verdict and governing equations (SRK and NRTL thermodynamics, MESH tray equations, solved by the EO kernel). Faculty: open Technical provenance for parameters, benchmark tables and reference-model configuration.</p>
  <div class="reader-section" style="border-left:3px solid var(--accent,#2563eb);padding-left:8px">
    <p><b>Verdict: labelled model-form differences</b> — the Rust open-literature model is
    verified for internal consistency (off-grid gate ${D.offgrid.points_passed}/${D.offgrid.points_total},
    max element closure ${fmt(D.offgrid.max_mass_closure_kmol_h, 4)} kmol/h vs limit
    ${fmt(D.offgrid.closure_limit_kmol_h, 3)}), and benchmarked unit-by-unit against the
    reference model below. Deltas are dominated by labelled model-form
    differences, not fitted away; this is not claimed as exact agreement.</p>
  </div>
  ${sec("Governing equations", EQUATIONS.map(eq).join(""))}
  <details class="reader-section" data-provenance="1"><summary style="cursor:pointer;font-weight:700">Technical provenance for faculty — parameters, benchmark tables and reference-model configuration</summary>
  ${sec("Pure-component parameters (298.15 K, 1 atm formation)",
    table(["Species", "CAS", "MW g/mol", "Tc K", "Pc bar", "omega", "Tb K", "dHf kJ/mol", "dGf kJ/mol"], speciesRows))}
  ${sec("Ideal-gas heat capacity Cp/R polynomial coefficients (50–1500 K)",
    table(["Species", "a0", "a1", "a2", "a3", "a4"], cpRows))}
  ${sec("SRK binary interaction parameters kij (non-zero pairs; all other pairs 0)",
    table(["Pair", "kij"], kijRows))}
  ${sec("Methanol–water NRTL and Henry constants",
    `<p>NRTL alpha = ${D.nrtl.alpha}; b(CH3OH,H2O) = ${D.nrtl.b_meoh_h2o_cal_mol} cal/mol;
     b(H2O,CH3OH) = ${D.nrtl.b_h2o_meoh_cal_mol} cal/mol. All other NRTL pairs are
     explicitly zero; supercritical solutes use Henry's law.</p>` +
    table(["Solute", "a in H2O", "b in H2O (K)", "a in CH3OH", "b in CH3OH (K)"], henryRows))}
  ${sec("DIPPR correlation coefficients (H2O, CH3OH)", table(["Correlation", "Coefficients"], dipprRows))}
  ${sec("Equilibrium-constant audit at 528.15 K",
    `<p>${studentNote(D.lnk.verdict)}</p>` + table(["Quantity", "Value"], [
      ["ln K° CO hydrogenation", fmt(D.lnk.ln_k_std_1_co_hydrogenation, 11)],
      ["ln K° CO2 hydrogenation", fmt(D.lnk.ln_k_std_2_co2_hydrogenation, 11)],
      ["2 ln(P/p°) at 75 bar", fmt(D.lnk.two_ln_p_over_p0_at_75bar, 11)],
      ["ln Ky CO at 75 bar", fmt(D.lnk.ln_ky_1_at_75bar, 11)],
      ["ln Ky CO2 at 75 bar", fmt(D.lnk.ln_ky_2_at_75bar, 11)],
      ["Equilibrium CH3OH per 295 feed", fmt(D.lnk.equilibrium_meoh_per_295_feed_528k_75bar, 8)],
    ]))}
  ${sec("Off-grid and intermediate-state gate",
    `<p>${D.offgrid.points_passed}/${D.offgrid.points_total} operating points passed
     (nominal + perturbed); intermediate units checked:
     ${esc(D.offgrid.intermediate_units_checked.join(", "))}. Max scaled EO residual
     ${fmt(D.offgrid.max_scaled_eo_residual, 4)}. ${studentNote(D.offgrid.energy_closure_note)}</p>`)}
  ${sec("Rust vs reference model: R-403 (per 295 feed)",
    table(["T °C", "P bar", "Rust total", "Reference total", "Delta %"], r403Rows) +
    `<p>Max species delta ${fmt(b.summary.r403_max_species_delta_pct, 6)}%;
     max total delta ${fmt(b.summary.r403_max_total_delta_pct, 6)}%.</p>`)}
  ${sec("Rust vs reference model: T-402",
    table(["Reflux", "Rust xD", "Ref xD", "Rust Ttop °C", "Ref Ttop °C", "Rust Tbot °C", "Ref Tbot °C", "Rust Qreb kW", "Ref Qreb kW"], t402Rows) +
    `<p>Max T delta ${fmt(b.summary.max_t_delta_k_vs_ref, 7)} K; max species delta
     ${fmt(b.summary.max_species_delta_pct_vs_ref, 7)}%; max duty delta
     ${fmt(b.summary.max_duty_delta_pct_vs_ref, 7)}%. ${studentNote(b.summary.interpretation)}</p>`)}
  ${sec("Reference (ChemCAD NXT) model configuration",
    `${cfgNote ? `<p>${esc(cfgNote)}</p>` : ""}
     <h4>Section A/B — R-403</h4>${table(["Item", "Value"], abRows)}
     <p>Reaction set: ${studentNote(ab.reaction_set_inferred_from_fixture)}</p>
     <h4>Section C — T-402</h4>${table(["Item", "Value"], ccRows)}
     <p>Pressure profile: ${studentNote(cc.pressure_profile_note)}</p>
     <h4>Rust model</h4><p>${studentNote(b.rust_model_configuration.r403)}</p>
     <p>${studentNote(b.rust_model_configuration.t402)}</p>`)}
  </details>
  ${sec("Verified references", `<ol style="padding-left:18px;margin:6px 0">${
    CITATIONS.map((c) => `<li style="margin-bottom:4px">${c}</li>`).join("")}</ol>`)}`;
}

export function renderVerificationMath(body) {
  if (!body || typeof window === "undefined" || !window.katex) return 0;
  let n = 0;
  body.querySelectorAll("[data-tex]").forEach((el) => {
    window.katex.render(el.getAttribute("data-tex"), el,
      { displayMode: true, throwOnError: false, strict: false });
    n++;
  });
  return n;
}

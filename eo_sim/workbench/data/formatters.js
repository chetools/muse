// Shared formatting and label helpers (pure functions, zero DOM/solver dependencies)

export const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

export const fmt = (v, d = 1) => (Number.isFinite(v) ? v.toFixed(d) : "–");

export const fmtUSD = (v, suffix = "/hr") => {
  if (!Number.isFinite(v)) return "–";
  const sign = v < 0 ? "-" : "";
  return `${sign}$${Math.round(Math.abs(v)).toLocaleString("en-US")}${suffix}`;
};

const VAR_SUBSCRIPTS = [
  [/T_hotspot/g, "<i>T</i><sub>hotspot</sub>"], [/T_hot\b/g, "<i>T</i><sub>hot</sub>"],
  [/T_R403/g, "<i>T</i><sub>R-403</sub>"], [/T_flash/g, "<i>T</i><sub>flash</sub>"],
  [/T_CW/g, "<i>T</i><sub>CW</sub>"], [/P_loop/g, "<i>P</i><sub>loop</sub>"],
  [/P_col/g, "<i>P</i><sub>col</sub>"], [/F_MeOH/g, "<i>F</i><sub>MeOH</sub>"],
  [/F_CO2/g, "<i>F</i><sub>CO₂</sub>"], [/Q_R\b/g, "<i>Q</i><sub>R</sub>"],
  [/R_rec/g, "<i>R</i><sub>rec</sub>"], [/a_cat/g, "<i>a</i><sub>cat</sub>"],
  [/x_MeOH,D/g, "<i>x</i><sub>MeOH,D</sub>"], [/log10\s*κ\(J\)/g, "log<sub>10</sub> κ(<i>J</i>)"],
  [/F_product/g, "<i>F</i><sub>product</sub>"], [/F_NG/g, "<i>F</i><sub>NG</sub>"],
  [/x_MeOH,D/g, "<i>x</i><sub>MeOH,D</sub>"], [/x_MeOH/g, "<i>x</i><sub>MeOH</sub>"],
  [/x_H2O/g, "<i>x</i><sub>H₂O</sub>"], [/y_MeOH,v/g, "<i>y</i><sub>MeOH,v</sub>"],
  [/P_sat/g, "<i>P</i><sub>sat</sub>"], [/T_CW/g, "<i>T</i><sub>CW</sub>"],
  [/CH3OH/g, "CH<sub>3</sub>OH"], [/CH4/g, "CH<sub>4</sub>"],
  [/CO2/g, "CO<sub>2</sub>"], [/H2O/g, "H<sub>2</sub>O"],
  [/H2\b/g, "H<sub>2</sub>"], [/N2\b/g, "N<sub>2</sub>"],
  [/log10/g, "log<sub>10</sub>"],
];
export function varLabelHtml(raw) {
  let s = String(raw || "");
  for (const [re, html] of VAR_SUBSCRIPTS) s = s.replace(re, html);
  return s;
}
export function cleanVarLabel(raw) {
  if (!raw) return "";
  const plain = raw
    .replace(/^Var\s*\d+\s*(\([^)]*\))?\s*:\s*/i, "")
    .replace(/\s*\((X|Y|Cols|Rows)\)\s*$/i, "")
    .replace(/\s*3-STOP\s*/ig, "")
    .trim();
  return varLabelHtml(plain);
}
// Number + unit kept together (non-breaking space, tabular numerals via CSS).
export const numUnit = (value, unit) =>
  unit ? `<span class="num-unit">${value}\u00A0${unit}</span>` : `<span class="num-unit">${value}</span>`;
export const fmtWithUnit = (v, d, unit) => numUnit(fmt(v, d), unit);
// HTML variant for innerHTML contexts; fmtUSD stays plain for textContent/SVG/canvas.
export const fmtUSDHtml = (v, suffix = "/hr") => `<span class="num-unit">${fmtUSD(v, suffix)}</span>`;

export function axisTitle(v) {
  // Canvas axis text: strip any subscript HTML back to plain text.
  const base = cleanVarLabel(v.label).replace(/<[^>]+>/g, "");
  return v.unit ? `${base} (${v.unit})` : base;
}

export function fmtTickVal(val, step) {
  const dec = step <= 0.05 + 1e-12 ? 2 : (step < 1 ? 1 : 0);
  return Math.abs(val) >= 1000 ? Math.round(val).toString() : val.toFixed(dec);
}

// Plant Operating Margin reporting basis: the solver carries an hourly
// margin rate (margin_hr, $/hr); the workbench reports it as Gross /
// Plant Operating Margin in $MM/yr at 8,400 hr/yr on-stream and in
// $/t MeOH at the live methanol rate. Unit-level $/hr figures (e.g.
// E-411 reboiler steam) stay $/hr and are labelled utility cost.
export const ON_STREAM_HR_PER_YR = 8400;
export const fmtOperatingMarginAnnual = (marginHr) => {
  if (!Number.isFinite(marginHr)) return "–";
  const mmYr = (marginHr * ON_STREAM_HR_PER_YR) / 1e6;
  const sign = mmYr < 0 ? "-" : "";
  return `${sign}$${Math.abs(mmYr).toFixed(1)}MM/yr`;
};
export const fmtOperatingMarginPerTonne = (marginHr, rateTpd = 5000) => {
  if (!Number.isFinite(marginHr) || !Number.isFinite(rateTpd) || rateTpd <= 0) return "–";
  const perT = marginHr / (rateTpd / 24);
  const sign = perT < 0 ? "-" : "";
  return `${sign}$${Math.round(Math.abs(perT)).toLocaleString("en-US")}/t MeOH`;
};
export const fmtOperatingMarginHtml = (marginHr, rateTpd = 5000) =>
  `<span class="num-unit">${fmtOperatingMarginAnnual(marginHr)}</span>` +
  ` (<span class="num-unit">${fmtOperatingMarginPerTonne(marginHr, rateTpd)}</span>` +
  ` at ${ON_STREAM_HR_PER_YR.toLocaleString("en-US")} hr/yr on-stream)`;

// Single-boundary SI <-> UI Unit Registry for the Advanced (EO) Spec-Swap Explorer.
//
// Kernel SI units (K, kPa, mol/mol or dimensionless fractions, kmol/h, J/mol) are
// ALWAYS the sole source of truth in state, worker payloads, and drag-and-drop data.
// Convert strictly at the UI boundary via toDisplay() / toKernel() and always expose
// raw SI values on hover via formatSiTooltip().
//
// Verified eo_core.wasm unit quirk:
//   eo_core.wasm emits kernel units from ['kmol/h', 'dimensionless', 'K', 'kPa', 'J/mol'].
//   Mole fractions (t402.stageXX.x_meoh, sXX.z.*, phi) report unit 'dimensionless',
//   NOT 'mol/mol'. classifyUnit() inspects both varId and kernelUnit.

const MOLE_FRAC_RE = /(\.x_meoh$|\.z\.[A-Za-z0-9]+$|^phi$)/;
const T402_STAGE_RE = /^t402\.stage(\d+)\.([A-Za-z0-9_]+)$/;
const T401_STAGE_RE = /^t401\.stage(\d+)\.([A-Za-z0-9_]+)$/;
const STREAM_RE = /^s(\d+)\.([A-Za-z0-9_.]+)$/;

function classifyUnit(varId, kernelUnit) {
  const id = String(varId || "");
  const u = String(kernelUnit || "").trim();
  if (u === "K") {
    return { kind: "temp", siUnit: "K", uiUnit: "°C", chipSuffix: " °C", decimals: 1 };
  }
  if (u === "kPa") {
    return { kind: "press", siUnit: "kPa", uiUnit: "bar", chipSuffix: " bar", decimals: 2 };
  }
  if (u === "mol/mol" || (u === "dimensionless" && MOLE_FRAC_RE.test(id)) || (!u && MOLE_FRAC_RE.test(id))) {
    return { kind: "frac", siUnit: u || "mol/mol", uiUnit: "mol%", chipSuffix: "%", decimals: 2 };
  }
  if (u === "kmol/h") {
    return { kind: "flow", siUnit: "kmol/h", uiUnit: "kmol/h", chipSuffix: " kmol/h", decimals: 1 };
  }
  if (u === "J/mol") {
    return { kind: "enthalpy", siUnit: "J/mol", uiUnit: "kJ/mol", chipSuffix: " kJ/mol", decimals: 2 };
  }
  return { kind: "other", siUnit: u || "—", uiUnit: u || "—", chipSuffix: u && u !== "dimensionless" ? ` ${u}` : "", decimals: 3 };
}

function roundClean(n, maxDec = 10) {
  if (!Number.isFinite(n)) return n;
  return Number(n.toFixed(maxDec));
}

export function toDisplay(varId, siVal, kernelUnit) {
  const v = Number(siVal);
  if (!Number.isFinite(v)) return NaN;
  const spec = classifyUnit(varId, kernelUnit);
  if (spec.kind === "temp") return roundClean(v - 273.15, 6);
  if (spec.kind === "press") return roundClean(v / 100, 6);
  if (spec.kind === "frac") return roundClean(v * 100, 6);
  if (spec.kind === "enthalpy") return roundClean(v / 1000, 6);
  return v;
}

export function toKernel(varId, uiVal, kernelUnit) {
  const v = Number(uiVal);
  if (!Number.isFinite(v)) return NaN;
  const spec = classifyUnit(varId, kernelUnit);
  if (spec.kind === "temp") return roundClean(v + 273.15, 8);
  if (spec.kind === "press") return roundClean(v * 100, 8);
  if (spec.kind === "frac") return roundClean(v / 100, 8);
  if (spec.kind === "enthalpy") return roundClean(v * 1000, 8);
  return v;
}

export function uiUnit(varId, kernelUnit) {
  return classifyUnit(varId, kernelUnit).uiUnit;
}

export function siUnit(varId, kernelUnit) {
  return classifyUnit(varId, kernelUnit).siUnit;
}

export function decimalsFor(varId, kernelUnit) {
  return classifyUnit(varId, kernelUnit).decimals;
}

export function formatValue(varId, siVal, kernelUnit, opts = {}) {
  const disp = toDisplay(varId, siVal, kernelUnit);
  if (!Number.isFinite(disp)) return "—";
  const spec = classifyUnit(varId, kernelUnit);
  const dec = Number.isInteger(opts.decimals) ? opts.decimals : spec.decimals;
  const numStr = disp.toFixed(dec);
  if (opts.withUnit === false) return numStr;
  return `${numStr}${spec.chipSuffix}`;
}

export function shortVarLabel(varId) {
  const id = String(varId || "");
  let m = id.match(T402_STAGE_RE);
  if (m) {
    const stg = Number(m[1]);
    const field = m[2] === "x_meoh" ? "x" : m[2];
    return `T402.${field}[${stg}]`;
  }
  m = id.match(T401_STAGE_RE);
  if (m) {
    const stg = Number(m[1]);
    const field = m[2] === "x_meoh" ? "x" : m[2];
    return `T401.${field}[${stg}]`;
  }
  m = id.match(STREAM_RE);
  if (m) {
    const num = m[1].padStart(2, "0");
    return `S${num}.${m[2]}`;
  }
  if (id === "reflux_ratio") return "RR";
  if (id === "phi") return "phi";
  return id.length > 16 ? id.slice(0, 15) + "…" : id;
}

export function formatChip(varId, siVal, kernelUnit) {
  const label = shortVarLabel(varId);
  const disp = toDisplay(varId, siVal, kernelUnit);
  if (!Number.isFinite(disp)) return `${label} —`;
  const spec = classifyUnit(varId, kernelUnit);
  const dec = spec.kind === "frac" ? 1 : spec.decimals;
  return `${label} ${disp.toFixed(dec)}${spec.chipSuffix}`;
}

export function formatSiTooltip(varId, siVal, kernelUnit) {
  const v = Number(siVal);
  const spec = classifyUnit(varId, kernelUnit);
  if (!Number.isFinite(v)) return `${varId} (SI)`;
  return `${v.toPrecision(6)} ${spec.siUnit} (SI)`;
}

export function formatRange(varId, loSi, hiSi, kernelUnit) {
  const loStr = formatValue(varId, loSi, kernelUnit, { withUnit: false });
  const hiStr = formatValue(varId, hiSi, kernelUnit, { withUnit: false });
  const u = uiUnit(varId, kernelUnit);
  return `[${loStr}, ${hiStr}] ${u}`;
}

export const UnitRegistry = {
  classifyUnit,
  toDisplay,
  toKernel,
  uiUnit,
  siUnit,
  decimalsFor,
  formatValue,
  shortVarLabel,
  formatChip,
  formatSiTooltip,
  formatRange,
};

export default UnitRegistry;

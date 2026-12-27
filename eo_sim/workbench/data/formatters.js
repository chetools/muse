// Shared formatting and label helpers (pure functions, zero DOM/solver dependencies)

export const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

export const fmt = (v, d = 1) => (Number.isFinite(v) ? v.toFixed(d) : "—");

export const fmtUSD = (v, suffix = "/hr") => {
  if (!Number.isFinite(v)) return "—";
  const sign = v < 0 ? "-" : "";
  return `${sign}$${Math.round(Math.abs(v)).toLocaleString("en-US")}${suffix}`;
};

export function cleanVarLabel(raw) {
  if (!raw) return "";
  return raw
    .replace(/^Var\s*\d+\s*(\([^)]*\))?\s*:\s*/i, "")
    .replace(/\s*\((X|Y|Cols|Rows)\)\s*$/i, "")
    .replace(/\s*3-STOP\s*/ig, "")
    .trim();
}

export function axisTitle(v) {
  const base = cleanVarLabel(v.label);
  return v.unit ? `${base} (${v.unit})` : base;
}

export function fmtTickVal(val, step) {
  const dec = step < 0.05 ? 2 : (step < 1 ? 1 : 0);
  return Math.abs(val) >= 1000 ? Math.round(val).toString() : val.toFixed(dec);
}

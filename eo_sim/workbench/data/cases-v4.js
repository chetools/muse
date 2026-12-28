// W9 Track B: 20-case Capstone Playbook catalog in frozen WorkbenchCase schema.
// Source of truth: ./scenarios.js (SCENARIOS[20], CHAPTERS) — imported, never edited.
// Join interface: ES module; exports CASES_V4 + pure buildCases(scenarios, chapters).
// In browser: window.W9_CASES = CASES_V4; window.W9Bridge?.setCases(CASES_V4).
import { SCENARIOS, CHAPTERS } from "./scenarios.js";

const DIM_BADGE = {
  1: "1-Var · 2×2",
  2: "2-Var · 2×2 1:1",
  3: "3-Var · 2×2 1:1",
  4: "4-Var · 1×3 1:1",
  5: "5-Var · 3×3 1:1",
};

// Catalog KPI aliases -> frozen KPI ids.
const KPI_ALIAS = { water: "h2o", compMW: "comp", purgeLoss: "purge" };
const FROZEN_KPIS = ["margin", "hotspot", "conv", "inerts", "flood", "h2o", "steam", "comp", "surge", "purge"];
const PIN_FILL = ["margin", "hotspot", "conv", "inerts"];

// Section A / C unit sets for primarySection fallback (else secB).
const SEC_A = new Set(["C-401", "E-401", "R-401", "C-402", "R-402", "E-402", "V-401", "MX-401"]);
const SEC_C = new Set(["T-401", "E-408", "V-403", "P-401", "E-409", "T-402", "E-410", "V-404", "P-402", "E-404", "E-411", "P-403"]);

// Hand-shortened labels where word-boundary truncation of shortTitle reads badly.
// Every short label (override or derived) is <= 27 chars so it fits the fixed
// 216px #btn-case-label with 0px jitter; smoke asserts length + uniqueness.
const SHORT_OVERRIDE = {
  "S2-01": "S2-01 · Temp vs Purge",
  "S2-03": "S2-03 · CW vs Flash T",
  "S2-04": "S2-04 · Loop P vs Surge",
  "S3-04": "S3-04 · S/C × O₂/CH₄",
  "S3-05": "S3-05 · Slump vs Surge",
  "S4-01": "S4-01 · Carbon Credits",
  "S5-02": "S5-02 · CCS vs Carbon Fee",
  "S5-04": "S5-04 · Tray Spec Conflict",
};

// Breakpoint jump targets, derived from each scenario's flip/story thresholds
// (numeric threshold in flip -> that value; regime stop -> the stop that flips
// the regime). x/y/slice are on-step and within axis bounds (smoke asserts).
// headline/explanation are derived from flip text in buildCases().
const BREAKPOINTS = {
  // flip: above ~256-260 °C drum (hotspot >270 °C) equilibrium/sintering bite.
  "S1-01": { label: "⚡ Breakpoint @ 260 °C", x: 260 },
  // flip: below φ=2.5% crosses 20.3 mol% inerts (amber IOW).
  "S1-02": { label: "⚡ Breakpoint @ φ 2.5%", x: 2.5 },
  // flip: 99.88 -> 99.99 wt% steam wall + 85% jet-flood breach.
  "S1-03": { label: "⚡ Breakpoint @ 99.99 wt%", x: 99.99 },
  // flip: peak 250-255 °C, bounded by inerts below φ=2.5%.
  "S2-01": { label: "⚡ Breakpoint @ 255 °C, φ 2.5%", x: 255, y: 2.5 },
  // flip: R > 1.80 burns steam and breaches 85% flood; corridor Q_R top 165 MW.
  "S2-02": { label: "⚡ Breakpoint @ R 1.80", x: 1.8, y: 164 },
  // flip: above T_flash = 45 °C costs ~$1,500/hr+; story CW hits 36 °C.
  "S2-03": { label: "⚡ Breakpoint @ Flash 45 °C", x: 36, y: 45 },
  // flip: R_rec < 2.6-2.8 breaches 10% API 617 surge.
  "S2-04": { label: "⚡ Breakpoint @ Recycle 2.7", x: 80, y: 2.7 },
  // flip: >5,200 t/day floods T-402 (>85%).
  "S2-05": { label: "⚡ Breakpoint @ 5,200 t/day", x: 5200, y: 80 },
  // flip: below SN = 2.00 optimal purge shifts to 8-10%.
  "S3-01": { label: "⚡ Breakpoint @ SN 1.95", x: 250.5, y: 9, slice: 1.95 },
  // flip: above T_CW = 32 °C cut rate to ~4,500 t/day, keep RR >= 1.15.
  "S3-02": { label: "⚡ Breakpoint @ CW 32 °C", x: 1.3, y: 4500, slice: 32 },
  // flip/story: activity halves (EOR); +10 bar over 75 bar base beats overheating.
  "S3-03": { label: "⚡ Breakpoint @ a_cat 0.50", x: 250.5, y: 85, slice: 0.5 },
  // flip: above ~$11.65/MMBtu gas loses cash; never cut S/C below 2.40 (coking).
  "S3-04": { label: "⚡ Breakpoint @ $11.65/MMBtu", x: 2.4, y: 0.56, slice: 11.7 },
  // flip: below ~$280/t netback trim recycle to the 10% surge floor.
  "S3-05": { label: "⚡ Breakpoint @ $280/t", x: 75, y: 2.6, slice: 280 },
  // flip: credits win above $42-55/t CO2 -> middle stop $50/t; x at 1,050 t/day flood limit.
  "S4-01": { label: "⚡ Breakpoint @ $50/t CO₂", x: 1050, y: 5, slice: 75, colIdx: 1 },
  // story/flip: EOR column (a_cat 0.45) forces drum temp up toward sintering.
  "S4-02": { label: "⚡ Breakpoint @ EOR a_cat 0.45", x: 262, y: 5, slice: 75, colIdx: 0 },
  // flip: RR 1.60 -> 1.20 saves $36.5k/day at $38/t steam (high stop).
  "S4-03": { label: "⚡ Breakpoint @ $38/t steam", x: 1.2, y: 75, slice: 5, colIdx: 2 },
  // flip: +$120M integration pays back <=4.0 yr only when NG >= $7.06/MMBtu
  // -> high NG stop ($12) is the first stop past the flip; mid CAPEX row.
  "S5-01": { label: "⚡ Breakpoint @ NG ≥$7.06", x: 256, y: 5, slice: 2.05, colIdx: 2, rowIdx: 1 },
  // story: at $90/t CO2 (EU ETS) full CCS capture (0.58 t/t) beats unabated.
  "S5-02": { label: "⚡ Breakpoint @ $90/t CO₂", x: 70, y: 5, slice: 150, colIdx: 2, rowIdx: 2 },
  // story/flip: EOR column (a_cat 0.48) + Standard +10% margin row pays back
  // in 45-75 avoided outage days.
  "S5-03": { label: "⚡ Breakpoint @ EOR +10% margin", x: 262, y: 5, slice: 70, colIdx: 0, rowIdx: 1 },
  // flip: 1.5 bar optimal (middle col stop); Mode B on top trays spikes κ > 1e7.
  // No zVar in catalog -> slice: null (frozen selectCase hides slice control).
  "S5-04": { label: "⚡ Breakpoint @ Tray 55", x: 55, y: 0.8, colIdx: 1, rowIdx: 1 },
};

const stripHtml = (s) => String(s ?? "").replace(/<[^>]*>/g, "").replace(/\s+/g, " ").trim();

function cleanAxisLabel(label) {
  return String(label ?? "")
    .replace(/^Var \d+ \((?:Cols|Rows)\):\s*/, "")
    .replace(/^Var \d+:\s*/, "")
    .replace(/\s*\((?:X|Y)\)\s*$/, "")
    .trim();
}

function axisSpec(v) {
  if (!v) return null;
  return {
    key: v.key,
    label: cleanAxisLabel(v.label),
    unit: v.unit ?? "",
    min: v.min,
    max: v.max,
    base: v.base,
    step: v.step,
    isTemp: v.unit === "°C",
  };
}

function fmtForUnit(unit) {
  switch (unit) {
    case "$/t": return (v) => `$${v}/t`;
    case "$/t CO₂": return (v) => `$${v}/t CO₂`;
    case "$/MMBtu": return (v) => `$${Number(v).toFixed(2)}`;
    case "$/t/yr capacity": return (v) => `$${Math.round(v)}`;
    case "t/t": return (v) => Number(v).toFixed(2);
    case "%": return (v) => `${v}%`;
    case "wt%": return (v) => `${v} wt%`;
    case "bar": return (v) => `${v} bar`;
    case "": return (v) => String(Number(Number(v).toFixed(2)));
    default: return (v) => `${v} ${unit}`.trim();
  }
}

function stopAxis(v) {
  if (!v) return null;
  return {
    key: v.key,
    label: cleanAxisLabel(v.label),
    unit: v.unit ?? "",
    min: v.min,
    max: v.max,
    step: v.step,
    stops: [...v.stops],
    fmt: fmtForUnit(v.unit ?? ""),
    activeIdx: 1, // existing app default: middle stop
  };
}

function shortLabel(s) {
  if (SHORT_OVERRIDE[s.id]) return SHORT_OVERRIDE[s.id];
  const prefix = `${s.id} · `;
  const budget = 27 - prefix.length;
  const words = String(s.shortTitle ?? "").split(/\s+/);
  let out = "";
  for (const w of words) {
    const next = out ? `${out} ${w}` : w;
    if (next.length > budget) break;
    out = next;
  }
  if (!out) out = words[0].slice(0, budget);
  return prefix + out;
}

function primarySection(s) {
  if (s.zoomView === "refining") return "secC";
  if (s.zoomView === "synthesis" || s.zoomView === "fit") return "secB";
  const first = (s.activeUnits ?? [])[0];
  if (SEC_A.has(first)) return "secA";
  if (SEC_C.has(first)) return "secC";
  return "secB";
}

function defaultPins(s) {
  const pins = [];
  for (const k of s.defaultOutputs ?? []) {
    const mapped = KPI_ALIAS[k] ?? k;
    if (FROZEN_KPIS.includes(mapped) && !pins.includes(mapped)) pins.push(mapped);
  }
  for (const k of PIN_FILL) {
    if (pins.length >= 4) break;
    if (!pins.includes(k)) pins.push(k);
  }
  return pins.slice(0, 4);
}

function splitFlip(flip, story) {
  const text = stripHtml(flip);
  const m = text.match(/^(.+?[.!?])\s+([A-Z(].*)$/s);
  let headline = m ? m[1] : text;
  let explanation = m ? m[2] : stripHtml(story);
  if (headline.length > 140) {
    const cut = headline.slice(0, 140);
    headline = cut.slice(0, cut.lastIndexOf(" ")).trim();
    if (!explanation || explanation === stripHtml(story)) {
      explanation = text.slice(headline.length).trim() || stripHtml(story);
    }
  }
  return { headline, explanation };
}

function breakpointFor(s) {
  const spec = BREAKPOINTS[s.id];
  const { headline, explanation } = splitFlip(s.flip, s.story);
  if (spec) return { ...spec, headline, explanation };
  // Fallback for unknown ids: base + 65% toward max, rounded to step.
  const at = (v) => {
    if (!v) return undefined;
    const raw = v.base + 0.65 * (v.max - v.base);
    return Math.round(raw / v.step) * v.step;
  };
  const bp = { label: "⚡ Breakpoint", x: at(s.xVar), headline, explanation };
  if (s.yVar) bp.y = at(s.yVar);
  if (s.zVar) bp.slice = at(s.zVar);
  if (s.var4) bp.colIdx = 2;
  if (s.var5) bp.rowIdx = 1;
  return bp;
}

export function buildCases(scenarios, chapters) {
  const chapterTitle = new Map((chapters ?? []).map((c) => [c.tier, c.title]));
  return (scenarios ?? []).map((s) => {
    const pins = defaultPins(s);
    const firstOut = KPI_ALIAS[(s.defaultOutputs ?? [])[0]] ?? (s.defaultOutputs ?? [])[0];
    return {
      id: s.id,
      tier: s.tier,
      dimBadge: DIM_BADGE[s.tier],
      chapter: `Ch. ${s.tier} · ${chapterTitle.get(s.tier) ?? ""}`.trim(),
      title: s.title,
      short: shortLabel(s),
      primarySection: primarySection(s),
      x: axisSpec(s.xVar),
      y: axisSpec(s.yVar),
      // S5-04 has no zVar: slice null; params come from col/row keys
      // (P_col / feedWater). Frozen selectCase hides the slice control.
      slice: axisSpec(s.zVar),
      colAxis: stopAxis(s.var4),
      rowAxis: stopAxis(s.var5),
      activeUnits: [...(s.activeUnits ?? [])],
      defaultPins: pins,
      defaultContourVar: s.tier >= 4 ? (firstOut || "margin") : "margin",
      breakpoint: breakpointFor(s),
      summary: stripHtml(s.story),
      // Carry-through for the Textbook/Guide drawer (Track C).
      activeStreams: [...(s.activeStreams ?? [])],
      story: s.story,
      flip: s.flip,
      deep: s.deep,
      isSpecSwap: !!s.isSpecSwap,
      swapNote: s.swapNote ?? null,
      swapBadge: s.swapBadge ?? null,
      varsHint: s.varsHint,
      ...(s.modes ? { modes: s.modes, isSolvability: !!s.isSolvability } : {}),
    };
  });
}

export const CASES_V4 = buildCases(SCENARIOS, CHAPTERS);

if (typeof window !== "undefined") {
  window.W9_CASES = CASES_V4;
  window.W9Bridge?.setCases?.(CASES_V4);
}

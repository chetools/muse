// W9 Track B smoke: validate cases-v4.js catalog (20 cases, frozen schema).
// Usage (from eo_sim/workbench): node scripts/smoke_w9_track_b.mjs --port 4182
// --port accepted for harness parity; validation is pure data (no server).
import { CASES_V4, buildCases } from "../data/cases-v4.js";
import { SCENARIOS, CHAPTERS } from "../data/scenarios.js";

const FROZEN_KPIS = new Set(["margin", "hotspot", "conv", "inerts", "flood", "h2o", "steam", "comp", "surge", "purge"]);
const EXPECTED_IDS = [
  "S1-01", "S1-02", "S1-03",
  "S2-01", "S2-02", "S2-03", "S2-04", "S2-05",
  "S3-01", "S3-02", "S3-03", "S3-04", "S3-05",
  "S4-01", "S4-02", "S4-03",
  "S5-01", "S5-02", "S5-03", "S5-04",
];

const fails = [];
const check = (cond, msg) => { if (!cond) fails.push(msg); };
const inBounds = (v, ax) => typeof v === "number" && v >= ax.min - 1e-9 && v <= ax.max + 1e-9;

check(Array.isArray(CASES_V4) && CASES_V4.length === 20, `count=${CASES_V4?.length}`);
check(JSON.stringify(CASES_V4.map((c) => c.id)) === JSON.stringify(EXPECTED_IDS), "id order");
check(buildCases(SCENARIOS, CHAPTERS).length === 20, "buildCases pure rebuild");

const shorts = new Set();
let maxShort = 0, maxBpLabel = 0, maxHeadline = 0;
for (const c of CASES_V4) {
  const p = c.id;
  check(c.tier >= 1 && c.tier <= 5, `${p} tier`);
  check(!!c.dimBadge && !!c.chapter && !!c.title, `${p} badge/chapter/title`);
  check(["secA", "secB", "secC"].includes(c.primarySection), `${p} primarySection=${c.primarySection}`);
  // short label fits fixed 216px #btn-case-label (<=27 chars), unique.
  check(c.short.length <= 27, `${p} short len ${c.short.length}: ${c.short}`);
  check(!shorts.has(c.short), `${p} short dup: ${c.short}`);
  shorts.add(c.short);
  maxShort = Math.max(maxShort, c.short.length);
  // axes by tier
  check(!!c.x?.key && inBounds(c.x.base, c.x), `${p} x axis`);
  check(c.tier === 1 ? c.y === null : !!c.y?.key && inBounds(c.y.base, c.y), `${p} y axis`);
  if (c.id === "S5-04") check(c.slice === null, "S5-04 slice null");
  else check(c.tier <= 2 ? c.slice === null : !!c.slice?.key && inBounds(c.slice.base, c.slice), `${p} slice axis`);
  for (const [name, ax] of [["x", c.x], ["y", c.y], ["slice", c.slice]]) {
    if (!ax) continue;
    check(ax.isTemp === (ax.unit === "°C"), `${p} ${name} isTemp`);
    check(!/\((X|Y)\)$/.test(ax.label) && !/^Var \d/.test(ax.label), `${p} ${name} label: ${ax.label}`);
  }
  // stop axes
  check(c.tier >= 4 ? c.colAxis?.stops?.length === 3 : c.colAxis === null, `${p} colAxis`);
  check(c.tier >= 5 ? c.rowAxis?.stops?.length === 3 : c.rowAxis === null, `${p} rowAxis`);
  for (const ax of [c.colAxis, c.rowAxis]) {
    if (!ax) continue;
    check(typeof ax.fmt === "function" && ax.stops.every((v) => typeof ax.fmt(v) === "string" && ax.fmt(v).length > 0), `${p} fmt ${ax.key}`);
    check(ax.activeIdx === 1, `${p} activeIdx ${ax.key}`);
    check(!/^Var \d/.test(ax.label), `${p} stop label: ${ax.label}`);
  }
  // pins / units / contour
  check(c.defaultPins.length === 4 && c.defaultPins.every((k) => FROZEN_KPIS.has(k)), `${p} pins ${c.defaultPins}`);
  check(new Set(c.defaultPins).size === 4, `${p} pins unique`);
  check(c.activeUnits.length > 0, `${p} activeUnits`);
  check(FROZEN_KPIS.has(c.defaultContourVar), `${p} contour ${c.defaultContourVar}`);
  if (c.id === "S5-04") check(c.defaultContourVar === "flood", "S5-04 contour flood");
  // breakpoint data side of #btn-breakpoint jump
  const bp = c.breakpoint;
  check(bp.label.startsWith("⚡") && bp.label.length <= 30, `${p} bp label len ${bp.label.length}: ${bp.label}`);
  maxBpLabel = Math.max(maxBpLabel, bp.label.length);
  check(inBounds(bp.x, c.x), `${p} bp.x=${bp.x} outside [${c.x.min},${c.x.max}]`);
  if (c.y) check(inBounds(bp.y, c.y), `${p} bp.y=${bp.y}`);
  if (c.slice) check(inBounds(bp.slice, c.slice), `${p} bp.slice=${bp.slice}`);
  if (c.colAxis) check(Number.isInteger(bp.colIdx) && bp.colIdx >= 0 && bp.colIdx <= 2, `${p} bp.colIdx=${bp.colIdx}`);
  if (c.rowAxis) check(Number.isInteger(bp.rowIdx) && bp.rowIdx >= 0 && bp.rowIdx <= 2, `${p} bp.rowIdx=${bp.rowIdx}`);
  check(bp.headline.length > 0 && bp.headline.length <= 140, `${p} headline len ${bp.headline.length}`);
  maxHeadline = Math.max(maxHeadline, bp.headline.length);
  check(bp.explanation.length > 0, `${p} explanation`);
  check(c.summary.length > 0 && !/<[^>]*>/.test(c.summary), `${p} summary`);
}

const tiers = {};
for (const c of CASES_V4) tiers[c.tier] = (tiers[c.tier] ?? 0) + 1;
console.log(JSON.stringify({
  track: "B", cases: CASES_V4.length, tiers,
  maxShort, maxBpLabel, maxHeadline,
  sections: Object.fromEntries(["secA", "secB", "secC"].map((s) => [s, CASES_V4.filter((c) => c.primarySection === s).length])),
  fails: fails.length, failList: fails,
}));
process.exit(fails.length ? 1 : 0);

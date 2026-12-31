// W9 Track C: 4-tab Textbook / Guide-Model drawer renderer.
//
// renderDrawer(ctx) fills the frozen guide drawer from real case data:
//   Guide       learning objective, process narrative, clickable domino
//               chips (unit + stream), operating trade-offs, check question
//   Breakpoints breakpoint headline/explanation, Jump/Reset, live
//               Base vs Live delta table (swept vars + key KPIs)
//   Metrics     10-KPI Base/Live/Delta/IOW/SOL/Status table plus the live
//               Selected Unit/Stream Inspector (solver stream T/P/flows/
//               composition, vapor fraction reported honestly)
//   Model       live EO solver stats, governing equations, physics summary
//
// ctx = { case, state, VARIABLES, getVar, evalVar, checkLimit, bridge }
//   case      Track B case (or repo scenario): id, title, chapter, dimBadge,
//             story, flip, deep, activeUnits, activeStreams,
//             breakpoint {label, headline, explanation, ...},
//             x/y/slice/col/row axes {key,label,unit,base}
//             (repo xVar/yVar/zVar/var4/var5 shapes also accepted)
//   state     guideTab (guide|breakpoints|metrics|model; readerTab aliases
//             metric->metrics, system->model, flip->breakpoints accepted),
//             values, selectedUnit, selectedStream, lastSolution
//   VARIABLES KPI/variable definitions evalVar understands (array or map)
//   evalVar(v) live value, evalVar(v, baseOverrides) base value
//   checkLimit(keyOrVar, value) -> status string/boolean/object (optional)
//   bridge    jumpToUnit(unitId), jumpToStream(sid), jumpBreakpoint(),
//             resetBase(), renderGuideContent()
//
// Textbook content comes from ctx.textbook, else window.W9_TEXTBOOK[case.id]
// (built by data/textbook-v4.js), else is derived inline from the case
// story/flip/deep so the drawer never shows placeholder text once a case is
// present. Returns true when it rendered, false only when there is no case
// content yet (caller may show its loading placeholder) or no drawer DOM.
//
// DOM targets: #guide-header-title + #guide-body (frozen v4 shell), with
// #reader-breadcrumb + #reader-body accepted as the same drawer under its
// repo names. Only existing frozen classes (reader-section, reader-lead,
// eq-callout, trap-callout, btn) and inline styles are used; no new CSS.
// Importing this module touches no DOM except publishing window.W9Drawer
// in a browser.

import { verificationTabHtml, renderVerificationMath } from "./verification-v5.js";
import { solve1DBreakpoint, LIMIT_PRESETS, computeFeasibleTable, solveTargetState } from "./solver/breakpoint-solver.js";

export const KPI_DEFS = [
  { key: "margin",  aliases: ["margin"],                    label: "Plant Operating Margin", unit: "$MM/yr", dec: 1, iow: "—",          sol: "$0MM/yr",   dir: "low" },
  { key: "hotspot", aliases: ["hotspot", "hotSpot"],        label: "R-403 Hot Spot",         unit: "°C",     dec: 1, iow: "270 °C",     sol: "300 °C",    dir: "high", iowVal: 270, solVal: 300 },
  { key: "conv",    aliases: ["conv", "conversion"],        label: "Single-Pass Conversion", unit: "%",      dec: 1, iow: "—",          sol: "—",         dir: "low" },
  { key: "inerts",  aliases: ["inerts"],                    label: "Loop Inerts",            unit: "mol%",   dec: 1, iow: "20 mol%",    sol: "24 mol%",   dir: "high", iowVal: 20, solVal: 24 },
  { key: "flood",   aliases: ["flood", "jetFlood"],         label: "T-402 Jet Flood",        unit: "%",      dec: 1, iow: "80%",        sol: "85%",       dir: "high", iowVal: 80, solVal: 85 },
  { key: "h2o",     aliases: ["h2o", "water", "x_H2O_wt"],  label: "Distillate Water",       unit: "wt%",    dec: 3, iow: "0.095 wt%",  sol: "0.100 wt%", dir: "high", iowVal: 0.095, solVal: 0.1 },
  { key: "steam",   aliases: ["steam"],                     label: "E-411 Steam Cost",       unit: "$/hr",   dec: 0, iow: "—",          sol: "—",         dir: "high" },
  { key: "comp",    aliases: ["comp", "compMW"],            label: "Compression Power",      unit: "MW",     dec: 1, iow: "—",          sol: "—",         dir: "high" },
  { key: "surge",   aliases: ["surge", "surgeMargin"],      label: "C-404 Surge Margin",     unit: "%",      dec: 1, iow: "12%",        sol: "10%",       dir: "low",  iowVal: 12, solVal: 10 },
  { key: "purge",   aliases: ["purge", "purgeLoss"],        label: "Purge Gas Loss",         unit: "$/hr",   dec: 0, iow: "—",          sol: "—",         dir: "high" }
];
const BREAKPOINT_KPIS = ["margin", "hotspot", "inerts", "flood", "h2o", "surge", "purge"];
// W10 join fix: on S5-04 the flood slot carries log10 kappa(J), not Jet
// Flood % (T2 solver/index relabel). Drawer tables must say so, with the
// conditioning IOW/SOL (5/7) instead of the flood 80/85 thresholds.
function displayDef(caseObj, def) {
  if (caseObj && caseObj.id === "S5-04" && def.key === "flood") {
    return { ...def, label: "log10 \u03ba(J) Conditioning", unit: "log10 \u03ba",
      dec: 2, iow: "5.0", sol: "7.0", iowVal: 5, solVal: 7 };
  }
  return def;
}
const SPECIES = ["CH4", "H2O", "CO", "CO2", "H2", "CH3OH", "N2"];

// Escape everything, then restore only <sub>/<sup>/<i> inline markup.
export function sanitizeHtml(text) {
  return String(text == null ? "" : text)
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/&lt;(\/?(?:sub|sup|i))&gt;/gi, "<$1>");
}
// Frozen shell has no KaTeX: render guide equations as clean Unicode text.
// Every LaTeX construct in content/scenario-guides.json is converted (never
// silently dropped): operators (<, >, ≤, ≥, ∝, ⇌, →, ∂, φ) survive, and no
// raw backslash escape reaches the Model tab.
const LATEX_WORDS = {
  propto: "∝", rightleftharpoons: "⇌", le: "≤", leq: "≤", ge: "≥", geq: "≥",
  approx: "≈", times: "×", cdot: "·", Delta: "Δ", delta: "δ", phi: "φ",
  varphi: "φ", tau: "τ", kappa: "κ", partial: "∂", to: "→",
  rightarrow: "→", leftarrow: "←", implies: "⇒", iff: "⇔", equiv: "≡",
  lesssim: "≲", gtrsim: "≳", circ: "°", infty: "∞", neq: "≠", ne: "≠",
  alpha: "α", beta: "β", gamma: "γ", lambda: "λ", mu: "μ", nu: "ν",
  rho: "ρ", sigma: "σ", theta: "θ", omega: "ω", Omega: "Ω", sum: "Σ",
  prod: "Π", int: "∫", pm: "±", mp: "∓", sim: "∼", cong: "≅",
  quad: "  ", qquad: "    ", ln: "ln", exp: "exp", log: "log",
  max: "max", min: "min", det: "det", lim: "lim", sin: "sin", cos: "cos",
  tan: "tan", deg: "°", prime: "′"
};
const SUB_MAP = { "0": "₀", "1": "₁", "2": "₂", "3": "₃", "4": "₄", "5": "₅",
  "6": "₆", "7": "₇", "8": "₈", "9": "₉", a: "ₐ", e: "ₑ", h: "ₕ", i: "ᵢ",
  j: "ⱼ", k: "ₖ", l: "ₗ", m: "ₘ", n: "ₙ", o: "ₒ", p: "ₚ", r: "ᵣ", s: "ₛ",
  t: "ₜ", u: "ᵤ", v: "ᵥ", x: "ₓ", "+": "₊", "-": "₋", "=": "₌",
  "(": "₍", ")": "₎", ",": ",", ".": "." };
const SUP_MAP = { "0": "⁰", "1": "¹", "2": "²", "3": "³", "4": "⁴", "5": "⁵",
  "6": "⁶", "7": "⁷", "8": "⁸", "9": "⁹", a: "ᵃ", b: "ᵇ", c: "ᶜ", d: "ᵈ",
  e: "ᵉ", f: "ᶠ", g: "ᵍ", h: "ʰ", i: "ⁱ", j: "ʲ", k: "ᵏ", l: "ˡ", m: "ᵐ",
  n: "ⁿ", o: "ᵒ", p: "ᵖ", r: "ʳ", s: "ˢ", t: "ᵗ", u: "ᵘ", v: "ᵛ", w: "ʷ",
  x: "ˣ", y: "ʸ", z: "ᶻ", "+": "⁺", "-": "⁻", "=": "⁼", "(": "⁽", ")": "⁾",
  ",": ",", ".": "." };

// Read a balanced {...} group starting at s[i] === "{"; returns [inner, nextIdx].
function braceGroup(s, i) {
  let depth = 0;
  for (let j = i; j < s.length; j++) {
    if (s[j] === "{") depth++;
    else if (s[j] === "}" && --depth === 0) return [s.slice(i + 1, j), j + 1];
  }
  return [s.slice(i + 1), s.length];
}

// Innermost-first \frac{a}{b} -> (a)/(b) and \sqrt{a} -> √(a), balanced braces.
function expandFracSqrt(s) {
  let out = s, guard = 0;
  while (guard++ < 40) {
    const m = out.match(/\\(frac|sqrt)\s*\{/);
    if (!m) break;
    const start = m.index, open = start + m[0].length - 1;
    const [a, afterA] = braceGroup(out, open);
    if (m[1] === "sqrt") {
      out = out.slice(0, start) + "√(" + a + ")" + out.slice(afterA);
    } else {
      const rest = out.slice(afterA);
      const m2 = rest.match(/^\s*\{/);
      if (!m2) { out = out.slice(0, start) + "(" + a + ")" + rest; continue; }
      const [b, afterB] = braceGroup(out, afterA + m2[0].length - 1);
      out = out.slice(0, start) + "(" + a + ")/(" + b + ")" + out.slice(afterB);
    }
  }
  return out;
}

function scriptConvert(s, marker, map) {
  // _{...} / ^{...} (and single-char _x / ^x) to Unicode sub/superscripts
  // when every character maps; otherwise keep a readable _x / ^x form.
  let out = "", i = 0;
  while (i < s.length) {
    if (s[i] === marker && i + 1 < s.length) {
      let inner, next;
      if (s[i + 1] === "{") { [inner, next] = braceGroup(s, i + 1); }
      else { inner = s[i + 1]; next = i + 2; }
      inner = inner.trim();
      const chars = [...inner];
      if (chars.length && chars.every(c => map[c] !== undefined)) {
        out += chars.map(c => map[c]).join("");
      } else {
        out += marker + inner;
      }
      i = next;
    } else { out += s[i++]; }
  }
  return out;
}

export function plainFormula(f) {
  let s = String(f || "");
  s = s.replace(/\\\$/g, "\u0002").replace(/\$\$/g, "").replace(/\$/g, "");
  // Environments: aligned/array rows become lines; alignment & becomes space.
  s = s.replace(/\\begin\{(?:aligned|array|align|gathered|cases)\}(?:\{[^{}]*\})?/g, "");
  s = s.replace(/\\end\{(?:aligned|array|align|gathered|cases)\}/g, "");
  s = s.replace(/\\\\/g, "\n").replace(/&/g, " ");
  // \text{...} / \mathrm{...} unwrap (balanced, innermost via repeat).
  for (let k = 0; k < 6; k++) {
    const next = s.replace(/\\(?:text|mathrm|mathbf|mathit|operatorname)\{([^{}]*)\}/g, "$1");
    if (next === s) break; s = next;
  }
  s = expandFracSqrt(s);
  s = s.replace(/\\dot\s*([A-Za-z])/g, "$1̇");
  s = s.replace(/\\(?:left|right|big|Big|bigg|Bigg|bigl|bigr|Bigl|Bigr)\b/g, "");
  // Spacing / escaped punctuation commands.
  s = s.replace(/\\[,;:!]/g, " ").replace(/\\ /g, " ")
       .replace(/\\%/g, "%").replace(/\u0002/g, "$").replace(/\\&/g, "&")
       .replace(/\\_/g, "_").replace(/\\#/g, "#");
  // Named commands to Unicode (word commands first, longest-safe via regex).
  s = s.replace(/\\([A-Za-z]+)/g, (m, w) =>
    Object.prototype.hasOwnProperty.call(LATEX_WORDS, w) ? LATEX_WORDS[w] : w);
  s = s.replace(/\^°/g, "°").replace(/(\d)(max|min|ln|exp|log|det)\(/g, "$1 $2(");
  s = scriptConvert(s, "_", SUB_MAP);
  s = scriptConvert(s, "^", SUP_MAP);
  s = s.replace(/[{}]/g, "").replace(/\\/g, "");
  return s.split("\n").map(line => line.replace(/[ \t]+/g, " ").trim())
          .filter(Boolean).join("\n").trim();
}

const esc = sanitizeHtml;

function isNum(v) { return typeof v === "number" && Number.isFinite(v); }
function fmtVal(v, dec) {
  if (!isNum(v)) return "—";
  return v.toLocaleString("en-US", {
    minimumFractionDigits: dec, maximumFractionDigits: dec
  });
}
function fmtDelta(v, dec) {
  if (!isNum(v)) return "—";
  const sign = v > 0 ? "+" : v < 0 ? "−" : "";
  return sign + fmtVal(Math.abs(v), dec);
}
function decForStep(step) {
  const s = Math.abs(Number(step) || 0);
  return s >= 1 ? 0 : s >= 0.1 ? 1 : s >= 0.01 ? 2 : 3;
}

const CARD = "padding:12px;border:1px solid var(--border-subtle,#e2e8f0);" +
  "border-radius:8px;background:var(--bg-subtle,#f8fafc);margin:10px 0";
const TABLE = "width:100%;border-collapse:collapse;font-size:12px;margin:8px 0";
const TH = "padding:4px 6px;text-align:right;border-bottom:1px solid " +
  "var(--border-subtle,#e2e8f0);color:var(--ink-muted,#64748b);font-weight:600";
const THL = TH.replace("text-align:right", "text-align:left");
const TD = "padding:4px 6px;text-align:right;border-bottom:1px solid " +
  "var(--border-subtle,#e2e8f0);font-variant-numeric:tabular-nums";
const TDL = TD.replace("text-align:right", "text-align:left");
const MTABLE = "width:100%;border-collapse:collapse;font-size:10.5px;margin:8px 0;table-layout:auto";
const MTH = "padding:3px 3px;text-align:right;border-bottom:1px solid var(--border-subtle,#e2e8f0);color:var(--ink-muted,#64748b);font-weight:600;white-space:nowrap";
const MTHL = MTH.replace("text-align:right", "text-align:left");
const MTD = "padding:3px 3px;text-align:right;border-bottom:1px solid var(--border-subtle,#e2e8f0);font-variant-numeric:tabular-nums;white-space:nowrap";
const MTDL = MTD.replace("text-align:right", "text-align:left").replace("white-space:nowrap", "white-space:normal");
const BTN = "display:inline-block;padding:5px 12px;margin-right:6px;border:1px solid var(--border-strong,#cbd5e1);border-radius:7px;background:var(--bg-surface,#ffffff);color:var(--text-primary,#0f172a);font-size:12px;font-weight:600;cursor:pointer";
const BTN_PRIMARY = BTN.replace("background:var(--bg-surface,#ffffff)", "background:var(--accent,#1d4ed8)").replace("color:var(--text-primary,#0f172a)", "color:#ffffff").replace("border:1px solid var(--border-strong,#cbd5e1)", "border:1px solid var(--accent,#1d4ed8)");
function cleanRawLabel(txt) { return String(txt || "").replace(/a_cat/g, "catalyst activity"); }
const CHIP = "display:inline-block;padding:3px 9px;margin:2px 4px 2px 0;" +
  "border:1px solid var(--accent-border,#bfdbfe);border-radius:999px;" +
  "background:var(--accent-soft,#eff6ff);color:var(--accent-strong,#1d4ed8);" +
  "font-size:12px;font-weight:600;cursor:pointer";

function solverResult(ctx) {
  if (ctx && ctx.solverResult) return ctx.solverResult;
  if (typeof window !== "undefined" && window.W9Solver) {
    return window.W9Solver.lastResult || null;
  }
  return null;
}
function solverBase(ctx) {
  if (ctx && ctx.solverBaseResult) return ctx.solverBaseResult;
  if (typeof window !== "undefined" && window.W9Solver) {
    return window.W9Solver.baseResult || null;
  }
  return null;
}

function textbookFor(ctx, caseObj) {
  if (ctx && ctx.textbook) {
    if (ctx.textbook[caseObj.id]) return ctx.textbook[caseObj.id];
    if (ctx.textbook.learningObjective) return ctx.textbook;
  }
  if (typeof window !== "undefined" && window.W9_TEXTBOOK &&
      window.W9_TEXTBOOK[caseObj.id]) {
    return window.W9_TEXTBOOK[caseObj.id];
  }
  if (!caseObj.story && !caseObj.flip) return null;
  // Inline derivation from the case itself (textbook module still loading).
  const deep = Array.isArray(caseObj.deep) ? caseObj.deep : [];
  const units = (caseObj.activeUnits || []).slice(0, 5);
  const streams = caseObj.activeStreams || [];
  return {
    learningObjective: caseObj.story || caseObj.flip || "",
    processNarrative: caseObj.story || "",
    dominoChain: units.map((unitId, i) => {
      const d = deep[i] || deep[deep.length - 1] || {};
      const step = {
        step: i + 1, unitId,
        mechanism: d.p ? `${d.h ? d.h + ": " : ""}${d.p}` : (caseObj.flip || "")
      };
      if (streams[i]) step.streamSid = streams[i];
      return step;
    }),
    governingEquations: deep
      .filter(d => d && d.p && String(d.p).includes("="))
      .map(d => ({ name: d.h || "Case relation", formula: d.p, note: "" })),
    operatingTradeoffs: [caseObj.flip].filter(Boolean),
    studentCheckQuestion: {
      prompt: `Predict before you sweep: in "${caseObj.title || caseObj.id}", which response moves first past the breakpoint, and which limit binds?`,
      answer: caseObj.flip || ""
    }
  };
}

function axesFor(caseObj, state) {
  const raw = [
    ["X", caseObj.x || caseObj.xVar],
    ["Y", caseObj.y || caseObj.yVar],
    ["Slice", caseObj.slice || caseObj.zVar],
    ["Col", caseObj.colAxis || caseObj.col || caseObj.var4],
    ["Row", caseObj.rowAxis || caseObj.row || caseObj.var5]
  ];
  const axes = [];
  for (const [role, axis] of raw) {
    if (!axis || !axis.key) continue;
    let live;
    if (role === "X" && state && isNum(state.xVal)) live = state.xVal;
    else if (role === "Y" && state && isNum(state.yVal)) live = state.yVal;
    else if (role === "Slice" && state && isNum(state.sliceVal)) live = state.sliceVal;
    else if (role === "Col" && Array.isArray(axis.stops)) live = axis.stops[axis.activeIdx ?? 1];
    else if (role === "Row" && Array.isArray(axis.stops)) live = axis.stops[axis.activeIdx ?? 1];
    else if (state && state.values && isNum(state.values[axis.key])) {
      live = state.values[axis.key];
    } else if (role === "Col" && state && Array.isArray(state.var4Stops)) {
      live = state.var4Stops[state.activeMatrixCol];
    } else if (role === "Row" && state && Array.isArray(state.var5Stops)) {
      live = state.var5Stops[state.activeMatrixRow];
    }
    const stops = Array.isArray(axis.stops) ? axis.stops : null;
    const base = isNum(axis.base) ? axis.base
      : stops ? stops[Math.min(1, stops.length - 1)] : undefined;
    axes.push({
      role, key: axis.key,
      label: axis.label || axis.key,
      unit: axis.unit || "",
      base, live: isNum(live) ? live : base,
      dec: decForStep(axis.step)
    });
  }
  return axes;
}

function varDefFor(ctx, def) {
  const vars = ctx && ctx.VARIABLES;
  if (!vars) return null;
  const list = Array.isArray(vars) ? vars : Object.values(vars);
  return list.find(v => v && def.aliases.includes(v.key || v.id)) || null;
}

function evalKpi(ctx, def, baseOverrides) {
  // 1) Caller evaluator (live: evalVar(v); base: evalVar(v, overrides)).
  if (ctx && typeof ctx.evalVar === "function") {
    const v = varDefFor(ctx, def);
    const tries = v ? [[v, baseOverrides], [def.key, baseOverrides]]
                    : [[def.key, baseOverrides]];
    for (const args of tries) {
      try {
        let out;
        if (baseOverrides && typeof args[0] === "object") {
          // Frozen shell evalVar(v,x,y,slice,col,row): map base
          // overrides (keyed by solver param) onto case axes.
          const c = ctx.case || {};
          const ax = (a) => a && a.key && isNum(baseOverrides[a.key])
            ? baseOverrides[a.key]
            : (a && Array.isArray(a.stops) ? a.stops[a.activeIdx ?? 1]
               : (a ? a.base : null));
          out = ctx.evalVar(args[0], ax(c.x), ax(c.y), ax(c.slice),
                            ax(c.colAxis), ax(c.rowAxis));
        } else {
          out = baseOverrides ? ctx.evalVar(args[0], args[1])
                              : ctx.evalVar(args[0]);
        }
        if (isNum(out)) return out;
        if (out && isNum(out.value)) return out.value;
      } catch (_) { /* fall through to solver values */ }
    }
  }
  // 2) Solver result KPIs (live) / base result KPIs (base).
  const result = baseOverrides ? solverBase(ctx) : solverResult(ctx);
  if (result && result.kpis) {
    for (const alias of def.aliases) {
      if (isNum(result.kpis[alias])) return result.kpis[alias];
    }
  }
  // 3) Live solution object already on state (known field names only).
  if (!baseOverrides && ctx && ctx.state && ctx.state.lastSolution) {
    const sol = ctx.state.lastSolution;
    const fields = {
      margin: isNum(sol.margin_hr) ? sol.margin_hr * 8400 / 1e6 : undefined,
      hotspot: sol.T_hotspot, inerts: sol.y_inerts, flood: sol.jet_flood,
      h2o: sol.x_H2O_wt, steam: sol.t402_steam_hr,
      surge: sol.surge_margin, purge: sol.purge_loss_hr
    };
    if (isNum(fields[def.key])) return fields[def.key];
  }
  return null;
}

function kpiStatus(ctx, def, live, caseObj) {
  if (!isNum(live)) return "—";
  const isLogK = caseObj && caseObj.id === "S5-04" && def.key === "flood";
  if (!isLogK && ctx && typeof ctx.checkLimit === "function") {
    const v = varDefFor(ctx, def);
    for (const arg of [def.key, v]) {
      if (arg == null) continue;
      try {
        const out = ctx.checkLimit(arg, live);
        if (typeof out === "string" && out) return out;
        if (typeof out === "boolean") return out ? "SOL" : "OK";
        if (out && typeof out === "object") {
          const s = out.status || out.level || out.state;
          if (s) return String(s);
          if (out.sol || out.breached) return "SOL";
          if (out.iow || out.warn) return "IOW";
          if (out.ok) return "OK";
        }
      } catch (_) { /* use built-in thresholds */ }
    }
  }
  if (def.dir === "high") {
    if (isNum(def.solVal) && live >= def.solVal) return "SOL";
    if (isNum(def.iowVal) && live >= def.iowVal) return "IOW";
  } else {
    if (isNum(def.solVal) && live <= def.solVal) return "SOL";
    if (isNum(def.iowVal) && live <= def.iowVal) return "IOW";
  }
  if (def.key === "margin" && live < 0) return "SOL";
  return "OK";
}

function statusStyle(status) {
  const s = String(status).toUpperCase();
  if (s.includes("SOL") || s.includes("BREACH") || s.includes("BAD")) {
    return "color:var(--bad,#dc2626);font-weight:700";
  }
  if (s.includes("IOW") || s.includes("WARN") || s.includes("AMBER")) {
    return "color:var(--amber,#d97706);font-weight:700";
  }
  if (s === "OK" || s.includes("SAFE")) return "color:var(--ok,#16a34a);font-weight:600";
  return "";
}

function paragraphs(text) {
  return String(text || "").split(/\n\s*\n/).filter(p => p.trim())
    .map(p => `<p>${esc(p.trim())}</p>`).join("");
}

function breakpointCardHtml(ctx, caseObj, tb) {
  const bp = caseObj.breakpoint || null;
  const axes = axesFor(caseObj, ctx.state || {});
  const baseOverrides = {};
  axes.forEach(a => { if (isNum(a.base)) baseOverrides[a.key] = a.base; });

  if (!bp) {
    return `<section id="guide-breakpoint-card" data-guide-section="breakpoint" style="${CARD}">
      <strong>Scenario breakpoint</strong>
      <p style="margin:6px 0;color:var(--ink-muted,#64748b)">No breakpoint preset is configured for this scenario.</p>
      <div style="margin-top:8px">
        <button type="button" style="${BTN_PRIMARY};opacity:0.45;cursor:not-allowed" data-w9-play-breakpoint="1" disabled>Play to breakpoint</button>
        <button type="button" style="${BTN}" data-w9-reset-base="1">Reset to base</button>
      </div>
    </section>`;
  }

  const headline = bp.headline || bp.label ||
    String(caseObj.flip || "").split(/(?<=[.!?])\s/)[0] || "Breakpoint";
  const explanation = bp.explanation ||
    (tb.operatingTradeoffs && tb.operatingTradeoffs[0]) || caseObj.flip || "";

  // Explicit from -> to summary for every axis that changes from base to breakpoint
  const transitions = [];
  const bpOverrides = { ...baseOverrides };
  const targetForAxis = (a) => {
    if (a.role === "X" && isNum(bp.x)) return bp.x;
    if (a.role === "Y" && isNum(bp.y ?? bp.yVal)) return bp.y ?? bp.yVal;
    if (a.role === "Slice" && isNum(bp.slice ?? bp.sliceVal)) return bp.slice ?? bp.sliceVal;
    if (a.role === "Col" && isNum(bp.colIdx) && caseObj.colAxis && caseObj.colAxis.stops) return caseObj.colAxis.stops[bp.colIdx];
    if (a.role === "Row" && isNum(bp.rowIdx) && caseObj.rowAxis && caseObj.rowAxis.stops) return caseObj.rowAxis.stops[bp.rowIdx];
    return a.base;
  };
  axes.forEach(a => {
    const tgt = targetForAxis(a);
    if (isNum(tgt)) bpOverrides[a.key] = tgt;
    if (isNum(a.base) && isNum(tgt) && Math.abs(tgt - a.base) > 1e-6) {
      const unitStr = a.unit ? ` ${a.unit}` : "";
      transitions.push(`${a.label}: ${fmtVal(a.base, a.dec)}${unitStr} \u2192 ${fmtVal(tgt, a.dec)}${unitStr}`);
    }
  });

  // Identify binding limit note at breakpoint
  let limitNote = "";
  for (const key of BREAKPOINT_KPIS) {
    const def = displayDef(caseObj, KPI_DEFS.find(d => d.key === key));
    const bpVal = evalKpi(ctx, def, bpOverrides);
    const st = kpiStatus(ctx, def, bpVal, caseObj);
    if (st === "SOL" || st === "IOW") {
      limitNote = `${def.label} reaches ${fmtVal(bpVal, def.dec)} ${def.unit} (${st === "SOL" ? "red SOL" : "amber IOW"}: ${st === "SOL" ? def.sol : def.iow})`;
      break;
    }
  }

  const axisRows = axes.map(a => `<tr>
      <td style="${TDL}">${esc(a.role)} · ${esc(a.label)}${a.unit ? ` (${esc(a.unit)})` : ""}</td>
      <td style="${TD}">${fmtVal(a.base, a.dec)}</td>
      <td style="${TD}" data-bp-live-axis="${esc(a.role.toLowerCase())}">${fmtVal(a.live, a.dec)}</td>
    </tr>`).join("");

  const kpiRows = BREAKPOINT_KPIS.map(key => {
    const def = displayDef(caseObj, KPI_DEFS.find(d => d.key === key));
    const base = evalKpi(ctx, def, baseOverrides);
    const live = evalKpi(ctx, def, null);
    return `<tr>
      <td style="${TDL}">${esc(def.label)} (${esc(def.unit)})</td>
      <td style="${TD}">${fmtVal(base, def.dec)}</td>
      <td style="${TD}" data-bp-live-kpi="${esc(def.key)}">${fmtVal(live, def.dec)}</td>
    </tr>`;
  }).join("");

  return `<section id="guide-breakpoint-card" style="${CARD};border-color:var(--warn,#b45309);border-left:4px solid var(--warn,#b45309);background:var(--warn-soft,#fffbeb)">
      <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;flex-wrap:wrap">
        <strong>${esc(cleanRawLabel(bp.label || "Scenario breakpoint"))}</strong>
        <span class="wb-surface-chip">Plots</span>
      </div>
      ${transitions.length ? `<div style="margin:6px 0;font-family:var(--mono);font-size:11.5px;font-weight:700;color:var(--warn,#b45309)">${esc(transitions.join(" · "))}</div>` : ""}
      ${limitNote ? `<p style="margin:3px 0 6px;font-size:11.5px;color:var(--text-primary,#0f172a)"><strong>Binding limit:</strong> ${esc(limitNote)}</p>` : ""}
      <p class="reader-lead" style="margin:6px 0;border:none;padding:0;font-style:normal">${esc(cleanRawLabel(headline))}</p>
      <p style="margin:6px 0;font-size:12px">${esc(explanation)}</p>
      <div style="margin:8px 0">
        <button type="button" style="${BTN_PRIMARY}" data-w9-play-breakpoint="1">Play to breakpoint</button>
        <button type="button" style="${BTN}" data-w9-reset-base="1">Reset to base</button>
      </div>
      <details style="margin-top:6px"><summary style="cursor:pointer;font-size:11.5px;font-weight:600">Base vs Live readout</summary>
        <table style="${TABLE}"><thead><tr>
          <th style="${THL}">Variable / Response</th><th style="${TH}">Base</th><th style="${TH}">Live</th>
        </tr></thead><tbody>${axisRows}${kpiRows}</tbody></table>
      </details>
    </section>`;
}

function guideTabHtml(ctx, caseObj, tb) {
  const chapter = caseObj.chapter ||
    (caseObj.tier ? `Chapter ${caseObj.tier}` : "");
  const dimBadge = caseObj.dimBadge || caseObj.dimLabel || "";
  const meta = [chapter, dimBadge, caseObj.navLabel].filter(Boolean).join(" · ");
  const domino = (tb.dominoChain || []).map(step => `
    <div style="margin:8px 0">
      <button type="button" style="${CHIP}" data-domino-unit="${esc(step.unitId)}"${
        step.streamSid ? ` data-domino-stream="${esc(step.streamSid)}"` : ""
      } aria-label="Highlight ${esc(step.unitId)}${step.streamSid ? " / " + esc(step.streamSid) : ""} on the PFD">${
        esc(step.step)}. ${esc(step.unitId)}${step.streamSid ? " · " + esc(step.streamSid) : ""}</button>
      <span>${esc(step.mechanism)}</span>
    </div>`).join("");
  const tradeoffs = (tb.operatingTradeoffs || [])
    .map(t => `<li style="margin:6px 0">${esc(t)}</li>`).join("");
  const check = tb.studentCheckQuestion || {};
  return `
    ${meta ? `<p style="color:var(--ink-muted,#64748b);font-size:12px;margin:0 0 6px">${esc(meta)}</p>` : ""}
    <h2 style="margin:2px 0 8px">${esc(caseObj.id)} · ${esc(caseObj.title || "")}</h2>
    ${w12GuideSectionsHtml(caseObj)}
    ${breakpointCardHtml(ctx, caseObj, tb)}
    <div style="${CARD}">
      <strong>Learning objective</strong>
      <p class="reader-lead" style="margin:6px 0 0">${esc(tb.learningObjective)}</p>
    </div>
    <div class="reader-section">
      <h3>Process narrative</h3>
      ${paragraphs(tb.processNarrative)}
    </div>
    <div class="reader-section">
      <h3>Domino chain: click a chip to focus the PFD</h3>
      ${domino || "<p>No active units recorded for this case.</p>"}
    </div>
    <div class="reader-section">
      <h3>Operating trade-offs</h3>
      <ul style="margin:6px 0;padding-left:18px">${tradeoffs}</ul>
    </div>
    <div class="reader-section">
      <h3>Check yourself</h3>
      <p>${esc(check.prompt || "")}</p>
      <details><summary style="cursor:pointer;font-weight:600">Reveal answer</summary>
      <p style="margin:6px 0">${esc(check.answer || "")}</p></details>
    </div>`;
}

function breakpointsTabHtml(ctx, caseObj, tb) {
  const bp = caseObj.breakpoint || {};
  const headline = bp.headline || bp.label ||
    String(caseObj.flip || "").split(/(?<=[.!?])\s/)[0] || "Breakpoint";
  const explanation = bp.explanation ||
    (tb.operatingTradeoffs && tb.operatingTradeoffs[0]) || caseObj.flip || "";
  const axes = axesFor(caseObj, ctx.state || {});
  const baseOverrides = {};
  axes.forEach(a => { if (isNum(a.base)) baseOverrides[a.key] = a.base; });

  const axisRows = axes.map(a => `<tr>
      <td style="${TDL}">${esc(a.role)} · ${esc(a.label)}${a.unit ? ` (${esc(a.unit)})` : ""}</td>
      <td style="${TD}">${fmtVal(a.base, a.dec)}</td>
      <td style="${TD}">${fmtVal(a.live, a.dec)}</td>
      <td style="${TD}">${isNum(a.base) && isNum(a.live) ? fmtDelta(a.live - a.base, a.dec) : "—"}</td>
    </tr>`).join("");

  const kpiRows = BREAKPOINT_KPIS.map(key => {
    const def = displayDef(caseObj, KPI_DEFS.find(d => d.key === key));
    const base = evalKpi(ctx, def, baseOverrides);
    const live = evalKpi(ctx, def, null);
    return `<tr>
      <td style="${TDL}">${esc(def.label)} (${esc(def.unit)})</td>
      <td style="${TD}">${fmtVal(base, def.dec)}</td>
      <td style="${TD}">${fmtVal(live, def.dec)}</td>
      <td style="${TD}">${isNum(base) && isNum(live) ? fmtDelta(live - base, def.dec) : "—"}</td>
    </tr>`;
  }).join("");

  return `
    <h2 style="margin:2px 0 8px">Breakpoint · ${esc(caseObj.id)}</h2>
    ${w12ExplainerHtml("breakpoints")}
    <div style="${CARD}">
      <strong>${esc(cleanRawLabel(bp.label || "Economic / operating breakpoint"))}</strong>
      <p class="reader-lead" style="margin:6px 0">${esc(cleanRawLabel(headline))}</p>
      <p style="margin:6px 0">${esc(explanation)}</p>
      <div style="margin-top:8px">
        <button type="button" style="${BTN_PRIMARY}" data-w9-jump-breakpoint="1">Jump to breakpoint</button>
        <button type="button" style="${BTN}" data-w9-reset-base="1">Reset to base</button>
      </div>
    </div>
    <div class="reader-section">
      <h3>Base vs Live — swept variables</h3>
      <table style="${TABLE}"><thead><tr>
        <th style="${THL}">Variable</th><th style="${TH}">Base</th>
        <th style="${TH}">Live</th><th style="${TH}">Δ Live − Base</th>
      </tr></thead><tbody>${axisRows || `<tr><td style="${TDL}" colspan="4">No swept variables on this case.</td></tr>`}</tbody></table>
    </div>
    <div class="reader-section">
      <h3>Base vs Live — key responses</h3>
      <table style="${TABLE}"><thead><tr>
        <th style="${THL}">Response</th><th style="${TH}">Base</th>
        <th style="${TH}">Live</th><th style="${TH}">Δ Live − Base</th>
      </tr></thead><tbody>${kpiRows}</tbody></table>
      <p style="font-size:12px;color:var(--ink-muted,#64748b)">Deltas update live as you drag the swept variables; Jump moves the operating point onto the breakpoint, Reset returns it to the case base.</p>
    </div>`;
}

function inspectorHtml(ctx, caseObj) {
  const state = ctx.state || {};
  const result = solverResult(ctx);
  const sid = state.selectedStream || state.selectedStreamId || null;
  if (sid && result && result.streams && result.streams[sid]) {
    const s = result.streams[sid];
    const comp = s.composition || {};
    const compRows = SPECIES.map(sp => {
      const v = comp[sp];
      const pct = isNum(v) ? (Math.abs(v) <= 1.5 ? v * 100 : v) : null;
      return `<tr><td style="${TDL}">${esc(sp)}</td><td style="${TD}">${fmtVal(pct, 2)}</td></tr>`;
    }).join("");
    return `
    <div class="reader-section">
      <h3>Selected stream inspector · ${esc(sid)}${s.name ? " · " + esc(s.name) : ""}</h3>
      <table style="${TABLE}"><tbody>
        <tr><td style="${TDL}">Section</td><td style="${TD}">${esc(s.sec || "—")}</td></tr>
        <tr><td style="${TDL}">Temperature</td><td style="${TD}">${fmtVal(s.tempC, 1)} °C</td></tr>
        <tr><td style="${TDL}">Pressure</td><td style="${TD}">${fmtVal(s.pressureBar, 2)} bar</td></tr>
        <tr><td style="${TDL}">Molar flow</td><td style="${TD}">${fmtVal(s.molarFlowKmolHr, 1)} kmol/hr</td></tr>
        <tr><td style="${TDL}">Mass flow</td><td style="${TD}">${fmtVal(s.massFlowKgHr, 0)} kg/hr</td></tr>
        <tr><td style="${TDL}">Vapor fraction</td><td style="${TD}">${
          isNum(s.vaporFrac) ? fmtVal(s.vaporFrac, 3) : "n/a (not exported by kernel)"}</td></tr>
      </tbody></table>
      <h4 style="margin:8px 0 4px">Composition (mol%)</h4>
      <table style="${TABLE}"><thead><tr><th style="${THL}">Species</th><th style="${TH}">mol%</th></tr></thead>
      <tbody>${compRows}</tbody></table>
    </div>`;
  }
  const unitId = state.selectedUnit || (caseObj.activeUnits || [])[0] || "R-403";
  const unit = result && result.units ? result.units[unitId] : null;
  const UNIT_KEY_LABELS = {
    outletStream: ["Outlet stream", "", null], tempC: ["Temperature", " °C", 1],
    pressureBar: ["Pressure", " bar", 2], molarFlowKmolHr: ["Molar flow", " kmol/hr", 1],
    massFlowKgHr: ["Mass flow", " kg/hr", 0], vaporFrac: ["Vapor fraction", "", 3],
    dutyMW: ["Duty", " MW", 2], powerMW: ["Power", " MW", 2],
    flowKmolHr: ["Molar flow", " kmol/hr", 1], conversionPct: ["Conversion", " %", 1], kpiValue: ["KPI value", "", 1], status: ["Status", "", null]
  };
  const UNIT_KEY_HIDE = new Set(["id", "title", "sec", "varId", "name", "key"]);
  const humanKey = (k) => (UNIT_KEY_LABELS[k] && UNIT_KEY_LABELS[k][0]) ||
    k.replace(/([a-z0-9])([A-Z])/g, "$1 $2").replace(/_/g, " ")
     .replace(/^./, (ch) => ch.toUpperCase());
  const unitRows = unit && typeof unit === "object"
    ? Object.entries(unit)
        .filter(([k, v]) => !UNIT_KEY_HIDE.has(k) && (isNum(v) || typeof v === "string"))
        .slice(0, 12)
        .map(([k, v]) => {
          const meta = UNIT_KEY_LABELS[k] || [null, "", null];
          const dec = meta[2] != null ? meta[2] : (Math.abs(v) < 10 ? 3 : 1);
          const shown = isNum(v) ? fmtVal(v, dec) + meta[1] : esc(v);
          return `<tr><td style="${TDL}">${esc(humanKey(k))}</td><td style="${TD}">${shown}</td></tr>`;
        }).join("")
    : "";
  const kpis = result && result.kpis ? result.kpis : {};
  return `
    <div class="reader-section">
      <h3>Selected unit inspector · ${esc(unitId)}</h3>
      ${sid && !result ? `<p>Stream ${esc(sid)} selected; solver stream data is still loading.</p>` : ""}
      ${unitRows
        ? `<table style="${TABLE}"><tbody>${unitRows}</tbody></table>`
        : `<p>${result ? "No solver record for this unit in the latest result."
                        : "Solver loading — unit values appear with the first EO result."}</p>`}
      <p style="font-size:12px;color:var(--ink-muted,#64748b)">Plant margin ${
        isNum(kpis.margin) ? (kpis.margin < 0 ? "-$" : "$") + fmtVal(Math.abs(kpis.margin), 1) + "MM/yr" : "—"} ·
        hot spot ${isNum(kpis.hotspot) ? fmtVal(kpis.hotspot, 1) + " °C" : "—"} ·
        click any stream on the PFD for its T / P / flow / composition.</p>
    </div>`;
}

function metricsTabHtml(ctx, caseObj) {
  const axes = axesFor(caseObj, ctx.state || {});
  const baseOverrides = {};
  axes.forEach(a => { if (isNum(a.base)) baseOverrides[a.key] = a.base; });
  const selectedKpi = (ctx.state && ctx.state.metricsSelectedKpi) || "";
  const rows = KPI_DEFS.map(rawDef => {
    const def = displayDef(caseObj, rawDef);
    const base = evalKpi(ctx, def, baseOverrides);
    const live = evalKpi(ctx, def, null);
    const status = kpiStatus(ctx, def, live, caseObj);
    const isSel = selectedKpi === def.key;
    return `<tr data-metrics-kpi="${esc(def.key)}" tabindex="0" aria-selected="${isSel ? "true" : "false"}" class="${isSel ? "wb-metric-row-active" : ""}">
      <td style="${MTDL}">${esc(def.label)} (${esc(def.unit)})</td>
      <td style="${MTD}">${fmtVal(base, def.dec)}</td>
      <td style="${MTD}">${fmtVal(live, def.dec)}</td>
      <td style="${MTD}">${isNum(base) && isNum(live) ? fmtDelta(live - base, def.dec) : "—"}</td>
      <td style="${MTD}">${esc(def.iow)}</td>
      <td style="${MTD}">${esc(def.sol)}</td>
      <td style="${MTD};${statusStyle(status)}">${esc(status)}</td>
    </tr>`;
  }).join("");
  return `
    <h2 style="margin:2px 0 8px">Metrics · ${esc(caseObj.id)}</h2>
    <p style="font-size:12px;margin:0 0 8px;padding:7px 10px;border-radius:8px;background:var(--accent-soft,#eff6ff);border:1px solid var(--accent-border,#93c5fd);color:var(--text-primary,#0f172a)">These 10 rows correspond directly to the <strong>2×5 readout boxes</strong> outlined at the top-left of the plots. Hover or click any row to highlight its box.</p>
    ${w12ExplainerHtml("metrics")}
    <div class="reader-section">
      <h3>Plant responses: Base / Live / Δ vs IOW &amp; SOL</h3>
      <table style="${MTABLE}"><thead><tr>
        <th style="${MTHL}">KPI</th><th style="${MTH}">Base</th><th style="${MTH}">Live</th>
        <th style="${MTH}">Δ</th><th style="${MTH}">IOW</th><th style="${MTH}">SOL</th>
        <th style="${MTH}">Status</th>
      </tr></thead><tbody>${rows}</tbody></table>
      <p style="font-size:12px;color:var(--ink-muted,#64748b)">IOW = Integrity Operating Window (amber warning); SOL = Safe Operating Limit (red, never operate beyond). Values update live with the swept variables.</p>
    </div>
    ${inspectorHtml(ctx, caseObj)}`;
}

const PHYSICS_SUMMARY = [
  { id: "phys-reforming", name: "Reforming", units: ["R-401", "R-402"], streams: [], text: "SMR + ATR syngas generation; steam-to-carbon ratio guards against coking (S/C SOL 2.40) and sets the stoichiometric number SN ≈ 2.05 into the loop." },
  { id: "phys-kinetics", name: "Synthesis kinetics", units: ["R-403", "E-403A", "E-403B"], streams: ["s19", "s20"], text: "Bussche-Froment Cu/ZnO/Al2O3 kinetics for CO and CO2 hydrogenation in R-403, equilibrium-limited at high drum temperature; hot spot, not drum gauge, drives sintering." },
  { id: "phys-flash", name: "Flash / loop balance", units: ["V-402", "E-407", "SP-401"], streams: ["s23", "s26", "s27"], text: "PR/SRK fugacity flash in V-402 splits crude methanol from recycle gas; loop inerts follow the 1/φ purge hyperbola and dilute reactant partial pressures." },
  { id: "phys-refining", name: "Refining", units: ["T-402", "E-411", "E-404"], streams: ["s35", "s43"], text: "NRTL MESH column T-402 with Fair jet-flood hydraulics; reflux ratio trades E-411 steam against distillate water and flood margin." },
  { id: "phys-comp", name: "Compression", units: ["C-404"], streams: ["s27", "s28"], text: "C-404 recycle compressor on its head-flow curve with API 617 surge margin (IOW 12%, SOL 10%)." },
  { id: "phys-econ", name: "Economics", units: [], streams: [], text: "Operating margin = methanol revenue + CO2 credits - feed/fuel gas - steam, power and purge losses, at 8,400 hr/yr." }
];

function inferEqTargets(eq, caseObj) {
  const txt = `${eq.name || ""} ${eq.formula || ""} ${eq.note || ""}`;
  const found = [];
  const rx = /\b(?:R|E|T|V|C|P|SP|MX|VLV)-40\d[AB]?\b/g;
  let m;
  while ((m = rx.exec(txt))) {
    if (!found.includes(m[0])) found.push(m[0]);
  }
  if (!found.length) {
    if (/reflux|flood|NRTL|distill|reboil|T-402/i.test(txt)) found.push("T-402", "E-411");
    else if (/purge|inert|recycle/i.test(txt)) found.push("SP-401", "C-404");
    else if (/flash|V-402|cool/i.test(txt)) found.push("V-402", "E-407");
    else if (/reform|SMR|ATR|coking|S\/C/i.test(txt)) found.push("R-401", "R-402");
    else if (/surge|compress/i.test(txt)) found.push("C-404");
    else if (/rate|Arrhenius|kinet|hot\s*spot|convert|R-403/i.test(txt)) found.push("R-403");
    else if (caseObj && Array.isArray(caseObj.activeUnits) && caseObj.activeUnits.length) {
      found.push(...caseObj.activeUnits.slice(0, 2));
    }
  }
  return found;
}

function modelTabHtml(ctx, caseObj, tb) {
  const activeId = (ctx.state && ctx.state.modelActiveId) || "";
  const result = solverResult(ctx);
  const statsRows = result ? `
        <tr><td style="${TDL}">Converged</td><td style="${TD}">${result.converged ? "yes" : "no"}</td></tr>
        <tr><td style="${TDL}">Residual norm</td><td style="${TD}">${
          isNum(result.residualNorm) ? result.residualNorm.toExponential(2) : "—"}</td></tr>
        <tr><td style="${TDL}">Degrees of freedom</td><td style="${TD}">${fmtVal(result.dof, 0)}</td></tr>
        <tr><td style="${TDL}">Variables / equations / fixed specs</td><td style="${TD}">${
          fmtVal(result.totalVars, 0)} / ${fmtVal(result.totalEqns, 0)} / ${fmtVal(result.fixedSpecs, 0)}</td></tr>
        <tr><td style="${TDL}">Units / streams in result</td><td style="${TD}">${
          result.units ? Object.keys(result.units).length : "—"} / ${
          result.streams ? Object.keys(result.streams).length : "—"}</td></tr>
        <tr><td style="${TDL}">Solve time</td><td style="${TD}">${
          isNum(result.solveMs) ? fmtVal(result.solveMs, 1) + " ms" : "—"}</td></tr>
        <tr><td style="${TDL}">Source</td><td style="${TD}">${esc(result.source || "Rust EO kernel (WASM)")}</td></tr>`
    : `<tr><td style="${TDL}" colspan="2">Solver loading; live EO statistics appear with the first kernel result.</td></tr>`;
  const equations = (tb.governingEquations || []).map((eq, i) => {
    const mid = `eq-${i}`;
    const units = inferEqTargets(eq, caseObj);
    const act = activeId === mid;
    return `
      <div class="wb-model-item${act ? " wb-model-active" : ""}" style="margin:8px 0" tabindex="0" role="button" aria-pressed="${act ? "true" : "false"}"
        data-model-id="${mid}" data-model-units="${esc(units.join(","))}" data-model-streams="">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:6px">
          <strong>${esc(eq.name)}</strong>
          <span class="wb-surface-chip">${units.length ? esc(units.join(", ")) : "All"}</span>
        </div>
        <div class="eq-callout mono" style="margin:4px 0;font-size:11px;white-space:pre-wrap">${esc(plainFormula(eq.formula))}</div>
        ${eq.note ? `<p style="font-size:12px;color:var(--ink-muted,#64748b);margin:2px 0">${esc(eq.note)}</p>` : ""}
      </div>`;
  }).join("");
  const physics = PHYSICS_SUMMARY.map(item => {
    const act = activeId === item.id;
    return `<li class="wb-model-item${act ? " wb-model-active" : ""}" style="margin:6px 0;list-style:none" tabindex="0" role="button" aria-pressed="${act ? "true" : "false"}"
      data-model-id="${item.id}" data-model-units="${esc(item.units.join(","))}" data-model-streams="${esc(item.streams.join(","))}">
      <div style="display:flex;align-items:center;justify-content:space-between;gap:6px">
        <strong>${esc(item.name)}</strong>
        <span class="wb-surface-chip">${item.units.length ? esc(item.units.join(", ")) : "Plant-wide"}</span>
      </div>
      <div style="margin-top:3px;font-size:12px">${esc(item.text)}</div>
    </li>`;
  }).join("");
  const eoAct = activeId === "eo-summary";
  return `
    <h2 style="margin:2px 0 8px">Model · ${esc(caseObj.id)}</h2>
    <p style="font-size:12px;color:var(--ink-muted,#64748b);margin:0 0 8px">Click any equation, physics summary, or calculation card below to highlight its linked equipment on the PFD on the left.</p>
    <div class="reader-section">
      <h3>Live equation-oriented solver</h3>
      <div class="wb-model-item${eoAct ? " wb-model-active" : ""}" tabindex="0" role="button" aria-pressed="${eoAct ? "true" : "false"}"
        data-model-id="eo-summary" data-model-units="" data-model-streams="">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:6px">
          <strong>Global flowsheet summary</strong>
          <span class="wb-surface-chip">All Plant</span>
        </div>
        <table style="${TABLE}"><tbody>${statsRows}</tbody></table>
        <p style="font-size:12px;color:var(--ink-muted,#64748b);margin:4px 0 0">All 31 units and 46 streams are solved simultaneously; click here to clear dimming and view the full plant.</p>
      </div>
    </div>
    <div class="reader-section">
      <h3>Governing equations for this case</h3>
      ${equations || "<p>No case equations recorded.</p>"}
    </div>
    <div class="reader-section">
      <h3>Plant physics in the kernel</h3>
      <ul style="margin:6px 0;padding-left:0">${physics}</ul>
    </div>
    <div class="reader-section" id="calc-docs-root">
      <h3>Rust/WASM Calculation Reference</h3>
      <p style="font-size:12px;color:var(--ink-muted,#64748b);margin:0 0 8px">Every number on the workbench is solved live in the browser by the compiled Rust Equation-Oriented (EO) WebAssembly kernel. Each unit model below lists its governing balances, assumptions, numerical method, and what failure or singularity means.</p>

      <div id="calc-pfr" class="calc-doc-card wb-model-item${activeId === "calc-pfr" ? " wb-model-active" : ""}" style="margin:10px 0" tabindex="0" role="button" aria-pressed="${activeId === "calc-pfr" ? "true" : "false"}" data-model-id="calc-pfr" data-model-units="R-403" data-model-streams="s19,s20">
        <h4 style="margin:0 0 4px;font-size:13px">1. PFR Kinetics &amp; Energy Balance (R-403 Boiling-Water Reactor)</h4>
        <p style="margin:3px 0;font-size:12px"><strong>Governing balances:</strong> Axial plug-flow mole balances for CO, CO₂, H₂, CH₃OH, H₂O, and inerts coupled to the tubular energy balance with shell-side boiling-water heat removal (U·A·(T − T_drum)).</p>
        <p style="margin:3px 0;font-size:12px"><strong>Assumptions:</strong> 1-D pseudo-homogeneous catalytic bed, Bussche-Froment LHHW rate law on Cu/ZnO/Al₂O₃, negligible axial dispersion, uniform shell drum temperature T_drum.</p>
        <p style="margin:3px 0;font-size:12px"><strong>Numerical method:</strong> Discretized axial collocation/integration embedded directly inside the global EO Newton-Raphson residual vector with analytical/dual-number Jacobian entries.</p>
        <p style="margin:3px 0;font-size:12px"><strong>Failure / singularity meaning:</strong> Above 270 °C (IOW) copper crystallites sinter; above 300 °C (SOL) exothermic heat generation outruns shell heat removal, causing thermal runaway or an equilibrium-limited fold where small T_drum changes sharply collapse conversion.</p>
      </div>

      <div id="calc-mesh" class="calc-doc-card wb-model-item${activeId === "calc-mesh" ? " wb-model-active" : ""}" style="margin:10px 0" tabindex="0" role="button" aria-pressed="${activeId === "calc-mesh" ? "true" : "false"}" data-model-id="calc-mesh" data-model-units="T-401,T-402" data-model-streams="s35,s43">
        <h4 style="margin:0 0 4px;font-size:13px">2. MESH Distillation Column (T-401 Topping &amp; T-402 60-Stage Refining)</h4>
        <p style="margin:3px 0;font-size:12px"><strong>Governing balances:</strong> Stage-by-stage Material (M), Equilibrium (E), Summation (S), and Heat (H) balances across 60 equilibrium stages plus Fair jet-flooding hydraulic correlation for tray capacity.</p>
        <p style="margin:3px 0;font-size:12px"><strong>Assumptions:</strong> Equilibrium stages with NRTL liquid activity coefficients for methanol-water non-ideality, constant stage pressure drop, total condenser (E-404) and partial thermosiphon reboiler (E-411).</p>
        <p style="margin:3px 0;font-size:12px"><strong>Numerical method:</strong> Simultaneous block-tridiagonal / sparse EO Newton solve of all stage temperatures, flows, and compositions alongside column specifications.</p>
        <p style="margin:3px 0;font-size:12px"><strong>Failure / singularity meaning:</strong> Jet flood above 80% (IOW) or 85% (SOL) indicates liquid entrainment and hydraulic flooding; distillate water above 0.100 wt% (SOL) breaches Grade AA purity. Specifying insensitive or conflicting tray temperatures drives the column Jacobian singular.</p>
      </div>

      <div id="calc-vle" class="calc-doc-card wb-model-item${activeId === "calc-vle" ? " wb-model-active" : ""}" style="margin:10px 0" tabindex="0" role="button" aria-pressed="${activeId === "calc-vle" ? "true" : "false"}" data-model-id="calc-vle" data-model-units="V-402,E-407" data-model-streams="s22,s23,s24">
        <h4 style="margin:0 0 4px;font-size:13px">3. VLE / High-Pressure Flash Equilibrium (V-402)</h4>
        <p style="margin:3px 0;font-size:12px"><strong>Governing balances:</strong> Component mole balances z_i = V·y_i + L·x_i, phase equilibrium y_i = K_i(T, P, x, y)·x_i, Rachford-Rice vapor fraction balance, and flash enthalpy closure.</p>
        <p style="margin:3px 0;font-size:12px"><strong>Assumptions:</strong> Cubic equation-of-state (PR/SRK) vapor fugacities with non-ideal liquid fugacities; cooling-water approach enforces T_flash ≥ T_CW + 5 °C without mechanical refrigeration.</p>
        <p style="margin:3px 0;font-size:12px"><strong>Numerical method:</strong> Simultaneous EO flash equations solved with bounded Rachford-Rice initialization inside the Rust WASM kernel.</p>
        <p style="margin:3px 0;font-size:12px"><strong>Failure / singularity meaning:</strong> "Flash Infeasible" occurs when the requested T_flash violates the cooling-water thermal approach (T_flash &lt; T_CW + 5 °C), meaning heat exchanger E-407 cannot reject heat to available cooling water.</p>
      </div>

      <div id="calc-jacobian" class="calc-doc-card wb-model-item${activeId === "calc-jacobian" ? " wb-model-active" : ""}" style="margin:10px 0" tabindex="0" role="button" aria-pressed="${activeId === "calc-jacobian" ? "true" : "false"}" data-model-id="calc-jacobian" data-model-units="T-402" data-model-streams="">
        <h4 style="margin:0 0 4px;font-size:13px">4. EO Jacobian, log₁₀ κ(J) Conditioning, Singularity &amp; Spec Modes A / B / C</h4>
        <p style="margin:3px 0;font-size:12px"><strong>Governing balances:</strong> The entire flowsheet is written as F(x) = 0 with zero degrees of freedom (DOF = 0: variables = equations + fixed specifications). Each Newton step solves J(x)·Δx = −F(x), where J = ∂F/∂x is the flowsheet Jacobian.</p>
        <p style="margin:3px 0;font-size:12px"><strong>Conditioning &amp; Spec Modes (Case S5-04):</strong></p>
        <ul style="margin:3px 0 4px;padding-left:18px;font-size:12px">
          <li><strong>A: Well-Posed</strong>: Standard reflux/distillate specification. Jacobian is well-conditioned (log₁₀ κ(J) ≈ 3.9, far below IOW 6.0 and SOL 8.0).</li>
          <li><strong>B: 1-Tray Temp</strong>: Replaces one standard spec with a single tray temperature T_k. Near the top of T-402 (k ≤ 7) where purity is flat, temperature barely responds to reflux, causing ill-conditioning (log₁₀ κ(J) &gt; 7, approaching a numerical fold).</li>
          <li><strong>C: 2-Tray Conflict</strong>: Fixes two adjacent tray temperatures (T_k and T_{k+1}). This over-constrains the local VLE/energy block and leaves another block under-specified, creating a Dulmage-Mendelsohn <strong>Structural Conflict</strong> (|M⁺| &gt; 0, det(J) ≡ 0 identically).</li>
        </ul>
        <p style="margin:3px 0;font-size:12px"><strong>Failure / singularity meaning:</strong> <strong>Singular / Fold</strong> (hatched region, log₁₀ κ(J) ≥ 8) means J cannot be inverted accurately, so Newton steps blow up or diverge. <strong>Structural Conflict</strong> means the specification set is mathematically inconsistent, so no initial guess or solver tuning can solve it until a conflicting spec is replaced.</p>
      </div>

      <div id="calc-recycle" class="calc-doc-card wb-model-item${activeId === "calc-recycle" ? " wb-model-active" : ""}" style="margin:10px 0" tabindex="0" role="button" aria-pressed="${activeId === "calc-recycle" ? "true" : "false"}" data-model-id="calc-recycle" data-model-units="SP-401,C-404,MX-402" data-model-streams="s26,s27,s28">
        <h4 style="margin:0 0 4px;font-size:13px">5. Recycle Loop Closure &amp; Compressor Surge (SP-401, C-404, MX-402)</h4>
        <p style="margin:3px 0;font-size:12px"><strong>Governing balances:</strong> Overall loop inert balance (inerts in make-up gas = inerts leaving purge stream S-26, scaling as 1/φ), recycle mixer mass/enthalpy balance, and C-404 polytropic head-flow curve.</p>
        <p style="margin:3px 0;font-size:12px"><strong>Assumptions:</strong> Steady-state tear-free EO closure (no sequential tear-stream oscillation), API 617 centrifugal compressor surge boundary at 10% SOL (12% IOW).</p>
        <p style="margin:3px 0;font-size:12px"><strong>Numerical method:</strong> Closed simultaneously inside the global sparse LU factorization of J(x) rather than successive substitution.</p>
        <p style="margin:3px 0;font-size:12px"><strong>Failure / singularity meaning:</strong> Pinching purge φ too low drives loop inerts past 20 mol% (IOW) / 24 mol% (SOL), choking reactor partial pressures; cutting recycle flow too far pushes C-404 below 10% surge margin, risking aerodynamic flow reversal and compressor trip.</p>
      </div>

      <div id="calc-heat" class="calc-doc-card wb-model-item${activeId === "calc-heat" ? " wb-model-active" : ""}" style="margin:10px 0" tabindex="0" role="button" aria-pressed="${activeId === "calc-heat" ? "true" : "false"}" data-model-id="calc-heat" data-model-units="E-403A,E-403B,E-407,E-404,E-411" data-model-streams="">
        <h4 style="margin:0 0 4px;font-size:13px">6. Heat Integration &amp; Utilities (E-403A/B FEHE, E-407, E-404, E-411)</h4>
        <p style="margin:3px 0;font-size:12px"><strong>Governing balances:</strong> Counter-current exchanger energy balances Q = U·A·ΔT_lm = m·Δh for the feed-effluent heat exchanger (FEHE), cooling-water trim coolers, overhead condenser, and steam reboiler.</p>
        <p style="margin:3px 0;font-size:12px"><strong>Assumptions:</strong> Fixed exchanger UA areas, positive approach temperature ΔT_min ≥ 5 °C, utility pricing at plant steam, power, and cooling-water rates (8,400 hr/yr).</p>
        <p style="margin:3px 0;font-size:12px"><strong>Numerical method:</strong> Coupled directly into the EO residual equations so FEHE duty adjusts simultaneously with reactor conversion and recycle flow.</p>
        <p style="margin:3px 0;font-size:12px"><strong>Failure / singularity meaning:</strong> Rising cooling-water temperature T_CW pinches E-407 and E-404 driving force, forcing higher flash temperature or reduced column throughput to avoid condenser bottlenecking and tray flooding.</p>
      </div>
    </div>
    <div id="build-qa-section" class="reader-section" style="border-top:1px solid var(--border,#cbd5e1);padding-top:12px;margin-top:14px">
      ${verificationTabHtml()}
    </div>`;
}

function normalizeTab(raw) {
  const t = String(raw || "guide").toLowerCase();
  if (t === "metric" || t === "metrics") return "metrics";
  if (t === "system" || t === "model" || t === "verification" || t === "verify") return "model";
  return "guide";
}

export function renderDrawer(ctx) {
  if (!ctx || typeof document === "undefined") return false;
  const caseObj = ctx.case || ctx.scenario || ctx.currentCase;
  if (!caseObj || !caseObj.id) return false;
  const tb = textbookFor(ctx, caseObj);
  if (!tb) return false;
  const body = document.getElementById("guide-body") ||
    document.getElementById("reader-body");
  if (!body) return false;
  const state = ctx.state || {};
  const tab = normalizeTab(state.guideTab || state.readerTab || ctx.tab);
  const bridge = ctx.bridge ||
    (typeof window !== "undefined" ? window.W9Bridge : null) || {};

  const titleEl = document.getElementById("guide-header-title") ||
    document.getElementById("reader-breadcrumb");
  if (titleEl) titleEl.textContent = `${caseObj.id} · ${caseObj.title || ""}`;

  if (typeof document.querySelectorAll === "function") {
    document.querySelectorAll("[data-guide-tab]").forEach(el => {
      const active = normalizeTab(el.dataset && el.dataset.guideTab) === tab;
      if (el.classList) el.classList.toggle("active", active);
      if (el.setAttribute) el.setAttribute("aria-selected", active ? "true" : "false");
    });
    document.querySelectorAll("[data-rtab]").forEach(el => {
      const active = normalizeTab(el.dataset && el.dataset.rtab) === tab;
      if (el.classList) el.classList.toggle("active", active);
    });
  }

  body.innerHTML =
    tab === "breakpoints" ? breakpointsTabHtml(ctx, caseObj, tb)
    : tab === "metrics" ? metricsTabHtml(ctx, caseObj)
    : tab === "model" ? modelTabHtml(ctx, caseObj, tb)
    : tab === "verification" ? verificationTabHtml()
    : guideTabHtml(ctx, caseObj, tb);

  if (typeof body.querySelectorAll === "function") {
    body.querySelectorAll("[data-domino-unit]").forEach(btn => {
      btn.addEventListener("click", () => {
        const unitId = btn.dataset.dominoUnit;
        const sid = btn.dataset.dominoStream;
        try {
          if (typeof bridge.setDrawerLeftPane === "function") bridge.setDrawerLeftPane("pfd", false);
          if (typeof bridge.jumpToUnit === "function") bridge.jumpToUnit(unitId, { persistent: true });
          else if (typeof bridge.selectUnit === "function") bridge.selectUnit(unitId);
          if (sid && typeof bridge.jumpToStream === "function") bridge.jumpToStream(sid);
        } catch (_) { /* PFD focus is best-effort; never break the drawer */ }
      });
    });
    body.querySelectorAll("[data-w9-play-breakpoint], [data-w9-jump-breakpoint]").forEach(btn => {
      btn.addEventListener("click", () => {
        try {
          if (btn.disabled) return;
          if (typeof bridge.playBreakpoint === "function") bridge.playBreakpoint();
          else if (typeof bridge.jumpBreakpoint === "function") bridge.jumpBreakpoint();
        } catch (_) {}
      });
    });
    body.querySelectorAll("[data-w9-reset-base]").forEach(btn => {
      btn.addEventListener("click", () => {
        try {
          if (typeof bridge.resetBase === "function") bridge.resetBase();
          else if (typeof bridge.reset === "function") bridge.reset();
        } catch (_) {}
      });
    });
    // Clickable Model equations / physics / calculation cards (persistent PFD highlight)
    body.querySelectorAll("[data-model-units]").forEach(el => {
      const activateModel = () => {
        const st = w12State();
        const mid = el.dataset.modelId || "";
        const units = (el.dataset.modelUnits || "").split(",").map(s => s.trim()).filter(Boolean);
        const streams = (el.dataset.modelStreams || "").split(",").map(s => s.trim()).filter(Boolean);
        st.modelActiveId = mid;
        st.modelHighlightUnits = units;
        st.modelHighlightStreams = streams;
        body.querySelectorAll("[data-model-units]").forEach(item => {
          const isAct = item === el;
          item.classList.toggle("wb-model-active", isAct);
          item.setAttribute("aria-pressed", isAct ? "true" : "false");
        });
        if (typeof bridge.setDrawerLeftPane === "function") bridge.setDrawerLeftPane("pfd", false);
        if (units.length && typeof bridge.jumpToUnit === "function") {
          const uMeta = (bridge.UNIT_META && bridge.UNIT_META[units[0]]) || null;
          if (uMeta && uMeta.sec) {
            const pfdBtn = document.querySelector(`[data-pfd-view="${uMeta.sec}"]`);
            if (pfdBtn && !pfdBtn.classList.contains("active")) pfdBtn.click();
          }
        }
        if (typeof window.syncPersistentHighlights === "function") window.syncPersistentHighlights();
      };
      el.addEventListener("click", activateModel);
      el.addEventListener("keydown", (e) => {
        if (e.key === "Enter" || e.key === " ") { e.preventDefault(); activateModel(); }
      });
    });
    // Metrics rows: hover + click cross-highlight against top-left #kpi-ribbon
    body.querySelectorAll("tr[data-metrics-kpi]").forEach(row => {
      const key = row.dataset.metricsKpi;
      const chipFor = () => document.querySelector(`#kpi-ribbon .kpi-chip[data-var-id="${key}"]`);
      row.addEventListener("mouseenter", () => {
        const ch = chipFor();
        if (ch) ch.classList.add("cross-hover");
      });
      row.addEventListener("mouseleave", () => {
        const ch = chipFor();
        if (ch && w12State().metricsSelectedKpi !== key) ch.classList.remove("cross-hover");
      });
      const toggleMetric = () => {
        const st = w12State();
        st.metricsSelectedKpi = st.metricsSelectedKpi === key ? "" : key;
        body.querySelectorAll("tr[data-metrics-kpi]").forEach(r => {
          const act = r.dataset.metricsKpi === st.metricsSelectedKpi;
          r.classList.toggle("wb-metric-row-active", act);
          r.setAttribute("aria-selected", act ? "true" : "false");
        });
        document.querySelectorAll("#kpi-ribbon .kpi-chip").forEach(ch => {
          const act = ch.dataset.varId === st.metricsSelectedKpi;
          ch.classList.toggle("metrics-selected", act);
          ch.classList.toggle("cross-hover", act);
        });
      };
      row.addEventListener("click", toggleMetric);
      row.addEventListener("keydown", (e) => {
        if (e.key === "Enter" || e.key === " ") { e.preventDefault(); toggleMetric(); }
      });
    });
    // Guide clickable tour sections & Resume Tour bar
    body.querySelectorAll("[data-guide-section][data-w12-step]").forEach(secEl => {
      const activateSec = () => {
        const stepIdx = Math.max(0, (parseInt(secEl.dataset.w12Step, 10) || 1) - 1);
        const steps = w12Steps(caseObj.id);
        const step = steps[stepIdx];
        if (!step) return;
        W12.tourCaseId = caseObj.id;
        W12.tourStep = stepIdx;
        const st = w12State();
        const isPfdStep = step.targetType === "pfd-unit";
        st.drawerLeftPane = isPfdStep ? "pfd" : "plots";
        st.drawerLeftManual = false;
        if (isPfdStep && step.targetId) {
          st.guideHighlightUnits = [step.targetId];
          st.guideHighlightStreams = [];
          if (step.pfdFocus) {
            const pfdBtn = document.querySelector(`[data-pfd-view="${step.pfdFocus}"]`);
            if (pfdBtn && !pfdBtn.classList.contains("active")) pfdBtn.click();
          }
        } else {
          st.guideHighlightUnits = [];
          st.guideHighlightStreams = [];
        }
        body.querySelectorAll("[data-guide-section][data-w12-step]").forEach(s => {
          const active = Number(s.dataset.w12Step) === stepIdx + 1;
          s.classList.toggle("w12-essay-active", active);
          s.style.borderColor = active ? "var(--accent,#1d4ed8)" : "";
          s.style.boxShadow = active ? "0 0 0 2px var(--accent-border,#93c5fd)" : "";
        });
        const stepLbl = body.querySelector("#w12-guide-step-lbl");
        if (stepLbl) stepLbl.textContent = `Step ${stepIdx + 1} / ${steps.length}`;
        if (typeof window.syncWorkbenchUI === "function") {
          window.syncWorkbenchUI({ preserveLeftPane: true, forceRedraw: true });
        }
        if (typeof window.syncPersistentHighlights === "function") {
          window.syncPersistentHighlights();
        }
        w12SyncUrl();
      };
      secEl.addEventListener("click", activateSec);
      secEl.addEventListener("keydown", (e) => {
        if (e.key === "Enter" || e.key === " ") { e.preventDefault(); activateSec(); }
      });
    });
    const resumeBtn = body.querySelector("#btn-guide-resume-tour");
    if (resumeBtn) {
      resumeBtn.addEventListener("click", () => {
        if (typeof bridge.closeDrawers === "function") bridge.closeDrawers();
        W12.tourOpen = true;
        w12ResumeTour();
      });
    }
    const startTourBtn = body.querySelector("#btn-guide-start-tour");
    if (startTourBtn) {
      startTourBtn.addEventListener("click", () => {
        if (typeof bridge.closeDrawers === "function") bridge.closeDrawers();
        w12StartTourForCase(caseObj.id);
      });
    }
    const gPrev = body.querySelector("#btn-guide-prev-step");
    if (gPrev) gPrev.addEventListener("click", () => {
      const idx = Math.max(0, W12.tourStep - 1);
      const target = body.querySelector(`[data-guide-section][data-w12-step="${idx + 1}"]`);
      if (target) target.click();
    });
    const gNext = body.querySelector("#btn-guide-next-step");
    if (gNext) gNext.addEventListener("click", () => {
      const steps = w12Steps(caseObj.id);
      const idx = Math.min(steps.length - 1, W12.tourStep + 1);
      const target = body.querySelector(`[data-guide-section][data-w12-step="${idx + 1}"]`);
      if (target) target.click();
    });
  }
  glossifyElement(body);
  if (tab === "model") renderVerificationMath(body);
  if (typeof w12AfterDrawerRender === "function")
    w12AfterDrawerRender(tab);
  if (typeof window.syncPersistentHighlights === "function")
    window.syncPersistentHighlights();
  return true;
}

function guideIsOpen(state) {
  if (state && (state.guideOpen || state.readerOpen)) return true;
  if (typeof document === "undefined") return false;
  const el = document.getElementById("guide-drawer") ||
    document.getElementById("inline-textbook-panel");
  if (!el) return false;
  if (el.classList && (el.classList.contains("drawer-open") ||
      el.classList.contains("open"))) return true;
  return el.getAttribute && el.getAttribute("aria-hidden") === "false";
}

function rerenderIfOpen(ctx) {
  const bridge = (ctx && ctx.bridge) ||
    (typeof window !== "undefined" ? window.W9Bridge : null);
  if (!guideIsOpen(ctx && ctx.state)) return false;
  if (bridge && typeof bridge.renderGuideContent === "function") {
    try { bridge.renderGuideContent(); return true; } catch (_) { return false; }
  }
  return ctx ? renderDrawer(ctx) : false;
}

export function onCaseChange(ctx) { return rerenderIfOpen(ctx); }
export function onSelectUnit(ctx) {
  const state = ctx && ctx.state;
  if (state && normalizeTab(state.guideTab || state.readerTab) !== "metrics") {
    return false;
  }
  return rerenderIfOpen(ctx);
}
export function onSelectStream(ctx) { return onSelectUnit(ctx); }

// Idempotent: writes the live stream T/P/flow into the PFD inspector metric
// slot when a stream is selected and solver data exists. Safe to call on
// every solve; Track A may write the same slot with the same values.
export function augmentInspector(ctx) {
  if (typeof document === "undefined") return false;
  const state = (ctx && ctx.state) || {};
  const sid = state.selectedStream || state.selectedStreamId;
  if (!sid) return false;
  const result = solverResult(ctx || {});
  const stream = result && result.streams ? result.streams[sid] : null;
  if (!stream) return false;
  const el = document.getElementById("insp-unit-metric");
  if (!el) return false;
  const text = `${sid}: ${fmtVal(stream.tempC, 1)} °C · ` +
    `${fmtVal(stream.pressureBar, 2)} bar · ` +
    `${fmtVal(stream.molarFlowKmolHr, 1)} kmol/hr`;
  if (el.textContent !== text) el.textContent = text;
  return true;
}

export const W9Drawer = {
  render: renderDrawer,
  renderDrawer,
  onCaseChange,
  onSelectUnit,
  onSelectStream,
  augmentInspector
};

if (typeof window !== "undefined") {
  window.W9Drawer = W9Drawer;
}

// =========================================================================
// W12 T1: shareable URL state, 20-scenario anchored bubble tour synced 1:1
// with the Guide drawer essay sections, 31-unit textbook pop-outs, 11-KPI
// hover/pin cards, Metrics/Breakpoints explainers, pointer-only sliders,
// strict pop-out mutual exclusion and LIFO Escape. Overlay only: PFD
// sections A/B/C are never hidden or erased by any W12 surface.
// Data: ./data/encyclopedia-v4.json (31 units / 11 kpis / 20 scenario
// bubbles) + ./content/scenario-guides.json (canonical essay prose; bubble
// and drawer section bodies are generated from the same string by
// construction via w12GuideSectionText, never duplicated).
// =========================================================================
const W12 = {
  enc: null, guides: null, ready: false,
  tourOpen: true, tourStep: 0, tourCaseId: null,
  // One-narrator state machine (MW-001..MW-003): tourOpen is the intent;
  // tourPausedBy ("intro" | "drawer" | null) says which surface currently
  // owns narration instead. A paused tour keeps its step, hides its
  // bubble/ring, and resumes when the owner yields. deferredGuideTab
  // remembers a Guide drawer that was open when the intro took over, so
  // it can be restored (with the tour paused behind it) at hand-off.
  // pfdPin is an explicit ?pfd= view the tour must not override until
  // the user steps the tour (MW-004); pfdPinFromIntro marks a pin taken
  // at intro start purely to hold the shared URL steady during beats.
  tourPausedBy: null, deferredGuideTab: null,
  pfdPin: null, pfdPinFromIntro: false,
  popoutUnit: null, kpiKey: null, kpiPinned: false, kpiHoverTimer: null,
  kpiCloseTimer: null, kpiHoverSuppressKey: null, sliderDown: false,
  theme: "light", themeInUrl: false, mode: null,
  lastUrl: "", lastCopiedUrl: "", escStack: [], escPrev: {},
  hydrated: false, scrollDrawerOnRender: false
};
const W12_KPI_KEYS = ["margin", "hotspot", "conv", "inerts", "flood", "h2o",
  "steam", "comp", "surge", "purge", "kappa"];
function w12Bridge() {
  return (typeof window !== "undefined" && window.W9Bridge) || null;
}
function w12State() {
  const b = w12Bridge();
  return (b && b.getState && b.getState()) || {};
}
function w12Case() {
  const b = w12Bridge();
  return (b && b.getCase && b.getCase()) || null;
}
function w12El(id) { return document.getElementById(id); }
function w12FmtNum(v) {
  if (!isNum(v)) return "";
  return String(parseFloat(Number(v).toFixed(4)));
}
function w12Clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }
// ---- One narrator at a time: intro > drawer > tour (MW-001..MW-003) ----
function w12IntroActive() {
  if (typeof document === "undefined") return false;
  if (document.body &&
      document.body.classList.contains("w15-onboarding-active"))
    return true;
  const w15 = typeof window !== "undefined" && window.W15Onboarding;
  return !!(w15 && w15.isActive && w15.isActive());
}
function w12DrawerOpen() {
  const st = w12State();
  return !!(st.guideOpen || st.playbookOpen);
}
function w12HideTourBubble() {
  const b = w12El("w12-bubble"), r = w12El("w12-ring"), ls = w12El("w12-leader-svg"), ll = w12El("w12-leader-line"), ld = w12El("w12-leader-dot");
  if (b) b.hidden = true;
  if (r) r.hidden = true;
  if (ls) ls.hidden = true;
  if (ll) ll.hidden = true;
  if (ld) ld.hidden = true;
}
function w12PauseTour(reason) {
  if (!W12.tourOpen) { W12.tourPausedBy = null; return false; }
  W12.tourPausedBy = reason;
  w12HideTourBubble();
  w12SyncTourBtn();
  return true;
}
function w12ResumeTour() {
  if (!W12.tourOpen || !W12.tourPausedBy) return false;
  const wasIntro = W12.tourPausedBy === "intro";
  W12.tourPausedBy = null;
  // Intro hand-off gives the tour PFD ownership; resuming from behind
  // the Guide drawer does not (the shared ?pfd= view stays pinned
  // until the user actually steps the tour).
  if (wasIntro) { W12.pfdPin = null; W12.pfdPinFromIntro = false; }
  if (W12.ready) w12RenderTour(); else w12SyncTourBtn();
  return true;
}
// Reconcile tour visibility with whoever owns narration right now.
// Called from the 300 ms poll and the W15 intro start/finish events,
// so no opener path (button, edge tab, Breakpoint, bridge, URL) can
// leave two narrators on screen.
function w12ReconcileNarrator() {
  if (!W12.tourOpen) { W12.tourPausedBy = null; return; }
  if (w12IntroActive()) {
    if (W12.tourPausedBy !== "intro") w12PauseTour("intro");
  } else if (w12DrawerOpen()) {
    if (W12.tourPausedBy !== "drawer") w12PauseTour("drawer");
  } else if (W12.tourPausedBy) {
    w12ResumeTour();
  }
}
// W13: honest Tour button state (never claims running during intro or behind drawer).
function w12SyncTourBtn() {
  const btn = typeof document !== "undefined" && w12El("btn-tour");
  if (!btn) return;
  const c = w12Case();
  const n = c ? w12Steps(c.id).length : 0;
  const introOn = w12IntroActive();
  const pausedByDrawer = !!(W12.tourOpen && !introOn && (W12.tourPausedBy === "drawer" || w12DrawerOpen()));
  const trulyRunning = !!(W12.tourOpen && !introOn && !pausedByDrawer && !W12.tourPausedBy);
  let label = "Start Tour";
  if (trulyRunning) label = n ? `Tour ${W12.tourStep + 1}/${n}` : "Tour";
  else if (pausedByDrawer) label = n ? `Resume Tour (${W12.tourStep + 1}/${n})` : "Resume Tour";
  if (btn.textContent.trim() !== label) btn.textContent = label;
  btn.classList.toggle("w13-tour-active", trulyRunning);
  btn.setAttribute("aria-pressed", trulyRunning ? "true" : "false");
}
function w12SyncCaseTourButtons() {
  if (typeof document === "undefined" || !W12.enc) return;
  document.querySelectorAll(".w13-case-tour-btn[data-start-tour]")
    .forEach(btn => {
      const n = w12Steps(btn.dataset.startTour).length;
      if (!n) return;
      const label = `Start Tour (${n} steps)`;
      if (btn.textContent !== label) btn.textContent = label;
    });
}
function w12SyncUnitActive() {
  if (typeof document === "undefined") return;
  if (typeof window.syncPersistentHighlights === "function") {
    window.syncPersistentHighlights();
    return;
  }
  document.querySelectorAll(".pfd-unit.w12-unit-active").forEach(el => {
    if (!W12.popoutUnit || el.dataset.unit !== W12.popoutUnit)
      el.classList.remove("w12-unit-active");
  });
  if (W12.popoutUnit)
    document.querySelectorAll(
      `.pfd-unit[data-unit="${W12.popoutUnit}"]`)
      .forEach(el => el.classList.add("w12-unit-active"));
}
function w12KpiHoverSuppressed() {
  return !!(W12.sliderDown || W12.tourOpen || W12.popoutUnit);
}


// ---- MW-025 acronym glosses + MW-011 tab label + MW-016 concise bubble ----
// First load-bearing use per surface gets a hover/tap abbr gloss; later
// uses stay plain so prose is not bloated. Canonical map also lives in
// data/encyclopedia-v4.json (acronymGlossary); this copy is the fallback
// before that fetch resolves.
const ACRONYM_GLOSSARY = {
  "IOW": "Integrity Operating Window — amber warning band; investigate before it becomes a limit breach.",
  "SOL": "Safe Operating Limit — red limit; never operate beyond it.",
  "DOF": "Degrees of freedom — variables minus independent equations and fixed specifications; zero means exactly specified.",
  "SN": "Stoichiometric number, (H2 - CO2)/(CO + CO2) in synthesis gas; about 2.05 suits methanol synthesis.",
  "SEC": "Specific energy consumption — energy used per tonne of methanol produced.",
  "FEHE": "Feed-effluent heat exchanger — hot reactor effluent preheats the incoming feed.",
  "BWR": "Boiling-water reactor — methanol converter cooled by boiling water, raising steam and capping the hot spot.",
  "EO": "Equation-oriented — all unit equations solved simultaneously, not unit by unit.",
  "MESH": "Material, Equilibrium, Summation and Heat equations written for every column tray.",
  "kappa(J)": "Condition number of the Jacobian — how strongly small specification changes amplify into solution changes.",
  "SOR": "Start of run — fresh catalyst, highest activity.",
  "MOR": "Middle of run — aged catalyst, part-way through its life.",
  "EOR": "End of run — spent catalyst, lowest activity before change-out.",
  "45Q": "U.S. tax credit paid per tonne of CO2 captured and stored or used.",
  "NRTL": "Non-random two-liquid activity-coefficient model for liquid-phase non-ideality.",
  "SRK": "Soave-Redlich-Kwong equation of state for gas-phase fugacity.",
  "WHB": "Waste-heat boiler — raises steam from hot process gas.",
  "CAPEX": "Capital expenditure — one-off cost to build the plant.",
  "NPV": "Net present value — discounted future cash flows minus investment; positive creates value.",
  "IMPCA": "International Methanol Producers and Consumers Association — source of the reference methanol price."
};
function acronymGlossary() {
  const fromEnc = W12.enc && W12.enc.acronymGlossary;
  return (fromEnc && typeof fromEnc === "object") ? fromEnc : ACRONYM_GLOSSARY;
}
function w12OpenCalcDoc(anchorId) {
  const b = w12Bridge();
  if (b && b.openGuide) b.openGuide("model");
  else {
    const tabBtn = document.querySelector("[data-guide-tab='model']");
    if (tabBtn) tabBtn.click();
  }
  w12HideGlossTip();
  if (anchorId) {
    setTimeout(() => {
      const target = document.getElementById(anchorId);
      if (target) target.scrollIntoView({ behavior: "smooth", block: "start" });
    }, 120);
  }
}
if (typeof window !== "undefined") window.W12OpenCalcDoc = w12OpenCalcDoc;

function w12HideGlossTip() {
  const tip = typeof document !== "undefined" && document.getElementById("w12-gloss-tip");
  if (tip) {
    tip.hidden = true;
    tip.dataset.pinned = "0";
  }
}

function w12EnsureGlossUi() {
  if (typeof document === "undefined" || document.getElementById("w12-gloss-ui")) return;
  const st = document.createElement("style"); st.id = "w12-gloss-ui";
  st.textContent = "abbr.w12-gloss{text-decoration:underline dotted;" +
    "text-underline-offset:2px;cursor:help}" +
    "#w12-gloss-tip{position:fixed;z-index:95;max-width:min(340px,calc(100vw - 16px));" +
    "max-height:calc(100dvh - 16px);overflow-y:auto;padding:8px 11px;" +
    "border-radius:8px;font-size:12px;line-height:1.45;pointer-events:auto;" +
    "background:var(--bg-surface,#fff);color:var(--text-primary,#0f172a);" +
    "border:1.4px solid var(--accent,#1d4ed8);box-shadow:0 8px 24px rgba(15,23,42,.25)}" +
    "#w12-gloss-tip .wb-pop-title{font-weight:700;margin-bottom:3px;font-size:12.5px}" +
    "#w12-gloss-tip .wb-pop-row{margin:3px 0;font-size:11.5px}" +
    "#w12-gloss-tip .wb-pop-link{display:inline-block;margin-top:5px;color:var(--accent,#1d4ed8);" +
    "font-weight:600;text-decoration:underline;cursor:pointer;background:none;border:0;padding:0;font-size:11.5px}";
  document.head.appendChild(st);
  const tip = document.createElement("div");
  tip.id = "w12-gloss-tip"; tip.hidden = true; tip.setAttribute("role", "tooltip");
  document.body.appendChild(tip);
  let hideTimer = null;
  let activeTrigger = null;

  const positionTip = (el) => {
    const vw = window.innerWidth, vh = window.innerHeight;
    const r = el.getBoundingClientRect();
    const tw = tip.offsetWidth || 260;
    const th = tip.offsetHeight || 60;
    const left = Math.max(8, Math.min(r.left, vw - tw - 8));
    let top = r.bottom + 8;
    if (top + th > vh - 8) {
      top = Math.max(8, r.top - th - 8);
    }
    top = Math.max(8, Math.min(top, vh - th - 8));
    tip.style.left = Math.round(left) + "px";
    tip.style.top = Math.round(top) + "px";
  };

  const show = (el, pinned = false) => {
    clearTimeout(hideTimer);
    if (!el) return;
    // Enforce Singleton Overlay Rule: close any open KPI card or unit popout
    if (typeof w12CloseKpiCard === "function") w12CloseKpiCard();
    if (typeof w12ClosePopout === "function") w12ClosePopout();
    const htmlPayload = el.dataset.popoverHtml;
    const plainText = el.dataset.gloss || "";
    if (!htmlPayload && !plainText) return;
    if (htmlPayload) tip.innerHTML = htmlPayload;
    else tip.textContent = plainText;
    activeTrigger = el;
    tip.dataset.pinned = pinned ? "1" : "0";
    tip.hidden = false;
    positionTip(el);
    // Wire any Guide jump links inside rich popover
    tip.querySelectorAll("[data-calc-doc]").forEach(btn => {
      btn.addEventListener("click", (ev) => {
        ev.stopPropagation();
        w12OpenCalcDoc(btn.getAttribute("data-calc-doc"));
      });
    });
  };
  const hide = () => {
    clearTimeout(hideTimer);
    tip.hidden = true;
    tip.dataset.pinned = "0";
    activeTrigger = null;
  };
  const scheduleHide = () => {
    clearTimeout(hideTimer);
    if (tip.dataset.pinned === "1") return;
    hideTimer = setTimeout(hide, 140);
  };

  tip.addEventListener("mouseenter", () => clearTimeout(hideTimer));
  tip.addEventListener("mouseleave", scheduleHide);

  const TRIGGER_SEL = "abbr.w12-gloss, [data-gloss], [data-popover-html]";
  document.addEventListener("mouseover", (e) => {
    if (window._wbSuppressHoverUntil && Date.now() < window._wbSuppressHoverUntil) return;
    const el = e.target.closest && e.target.closest(TRIGGER_SEL);
    if (el) { show(el, false); return; }
    if (e.target.closest && e.target.closest("#w12-gloss-tip")) { clearTimeout(hideTimer); return; }
    scheduleHide();
  });
  document.addEventListener("focusin", (e) => {
    const el = e.target.closest && e.target.closest(TRIGGER_SEL);
    if (el) show(el, false);
  });
  document.addEventListener("focusout", (e) => {
    if (!tip.contains(e.relatedTarget)) scheduleHide();
  });
  document.addEventListener("click", (e) => {
    if (e.target.closest && e.target.closest("#w12-gloss-tip")) return;
    const el = e.target.closest && e.target.closest(TRIGGER_SEL);
    if (el) {
      if (el.hasAttribute("data-solv-mode")) { hide(); return; }
      if (!tip.hidden && activeTrigger === el && tip.dataset.pinned === "1") hide();
      else show(el, true);
    } else {
      hide();
      if (!e.target.closest(".kpi-chip, #w12-kpi-card") && typeof w12CloseKpiCard === "function") {
        window._wbSuppressKpiHoverUntil = Date.now() + 400;
        w12CloseKpiCard();
      }
    }
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") hide();
  });
  window.addEventListener("scroll", hide, true);
  window.addEventListener("resize", hide);
  if (typeof window !== "undefined") window.WBPopover = { show, hide };
}
function glossifyElement(root) {
  if (!root || typeof document === "undefined" ||
      typeof document.createTreeWalker !== "function") return 0;
  w12EnsureGlossUi();
  const gloss = acronymGlossary();
  const terms = Object.keys(gloss).sort((a, b) => b.length - a.length);
  const seen = new Set(); let wired = 0;
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode: (n) => {
      const par = n.parentElement;
      if (!par || !n.nodeValue || !n.nodeValue.trim())
        return NodeFilter.FILTER_REJECT;
      if (par.closest("button, code, abbr, script, style, .katex, [data-tex]"))
        return NodeFilter.FILTER_REJECT;
      return NodeFilter.FILTER_ACCEPT;
    }
  });
  const nodes = []; while (walker.nextNode()) nodes.push(walker.currentNode);
  for (const startNode of nodes) {
    let node = startNode;
    for (const term of terms) {
      if (seen.has(term) || !node.parentNode) continue;
      const pat = term === "kappa(J)"
        ? /(?:kappa|κ)\s*\(J\)/
        : new RegExp("\\b" + term.replace(/[^A-Za-z0-9]/g,
            "\\" + String.fromCharCode(36) + "&") + "\\b");
      const m = pat.exec(node.nodeValue);
      if (!m) continue;
      const abbr = document.createElement("abbr");
      abbr.className = "w12-gloss"; abbr.tabIndex = 0;
      abbr.dataset.gloss = gloss[term];
      abbr.dataset.acronym = term;
      abbr.setAttribute("aria-label", m[0] + ": " + gloss[term]);
      abbr.textContent = m[0];
      const after = document.createTextNode(
        node.nodeValue.slice(m.index + m[0].length));
      node.nodeValue = node.nodeValue.slice(0, m.index);
      node.parentNode.insertBefore(abbr, node.nextSibling);
      node.parentNode.insertBefore(after, abbr.nextSibling);
      seen.add(term); wired++;
      node = after;
    }
  }
  return wired;
}
function relabelVerificationTab() {
  if (typeof document === "undefined") return false;
  let ok = false;
  document.querySelectorAll(
    "[data-guide-tab=verification], [data-rtab=verification]")
    .forEach(el => {
      if (el.textContent.trim() !== "Build & QA") el.textContent = "Build & QA";
      el.setAttribute("aria-label", "Build & QA");
      ok = el.textContent.trim() === "Build & QA";
    });
  return ok;
}
function w12ConciseBubbleText(full) {
  const rawText = String(full || "").replace(/\s+/g, " ").trim();
  if (!rawText) return { text: "", words: 0, truncated: false };
  // Protect decimal points in numbers from the sentence split,
  // else bubbles end mid-number.
  const text = rawText.replace(/((?:\b[A-Z]\.){2,})/g, m => m.replace(/\./g, "\u0001")).replace(/(\d)\.(\d)/g, "$1\u0001$2");
  const sentences = text.match(/[^.!?]+[.!?]+[")\]]*\s*|[^.!?]+$/g) || [text];
  const picked = []; let words = 0;
  for (const raw of sentences) {
    const sent = raw.trim(); if (!sent) continue;
    const n = sent.split(/\s+/).length;
    if (picked.length && (picked.length >= 3 || words + n > 60)) break;
    if (!picked.length && n > 60) {
      return { text: sent.split(/\s+/).slice(0, 57).join(" ").replace(//g, ".") + " …",
        words: 57, truncated: true };
    }
    picked.push(sent); words += n;
    if (picked.length >= 2 && words >= 40) break;
  }
  const joined = picked.join(" ").replace(//g, ".");
  return { text: joined, words: words, truncated: joined.length < rawText.length };
}

// ---- Essay section model: single source for bubble + Guide drawer ----
function w12GuideSectionText(caseId, section) {
  const g = (W12.guides && W12.guides[caseId]) || null;
  const tb = (typeof window !== "undefined" && window.W9_TEXTBOOK &&
    window.W9_TEXTBOOK[caseId]) || null;
  const join = (v) => Array.isArray(v) ? v.filter(Boolean).join("\n\n")
    : String(v || "");
  if (g) {
    if (section === "hook")
      return [g.curiosityHook, g.stakesTeaser].filter(Boolean).join("\n\n");
    if (section === "physics")
      return String(g.processNarrative || "").split(/\n\s*\n/)[0] || "";
    if (section === "kpis") return join(g.operatingTradeoffs);
    if (section === "action") return join(g.whyTheseVariables);
    if (section === "breakpoint") return join(g.commercialFlipDeepDive);
    if (section === "takeaway") return String(g.cardSummary || "");
  }
  if (tb) {
    if (section === "hook") return String(tb.learningObjective || "");
    if (section === "physics")
      return String(tb.processNarrative || "").split(/\n\s*\n/)[0] || "";
    if (section === "kpis" || section === "action")
      return join(tb.operatingTradeoffs);
    if (section === "breakpoint")
      return (tb.dominoChain || []).map(s => s.mechanism).join("\n\n");
    if (section === "takeaway")
      return String((tb.studentCheckQuestion || {}).prompt || "");
  }
  return "";
}
function w12Steps(caseId) {
  const sb = W12.enc && W12.enc.scenarioBubbles &&
    W12.enc.scenarioBubbles[caseId];
  return (sb && Array.isArray(sb.steps)) ? sb.steps : [];
}
function w12GuideSectionsHtml(caseObj) {
  if (!caseObj || !caseObj.id) return "";
  const steps = w12Steps(caseObj.id);
  if (!steps.length)
    return `<div data-w12-essay="loading" style="font-size:12px;` +
      `color:var(--ink-muted,#64748b)">Loading guided tour sections…</div>`;
  const activeStepNum = W12.tourCaseId === caseObj.id ? W12.tourStep + 1 : 1;
  const pausedBar = W12.tourOpen
    ? `<div id="w12-guide-tour-bar">
         <div style="display:flex;align-items:center;gap:6px">
           <button type="button" id="btn-guide-prev-step" style="${BTN};margin:0;padding:3px 8px;font-size:11px">← Prev</button>
           <strong id="w12-guide-step-lbl" class="mono">Step ${activeStepNum} / ${steps.length}</strong>
           <button type="button" id="btn-guide-next-step" style="${BTN};margin:0;padding:3px 8px;font-size:11px">Next →</button>
         </div>
         <button type="button" id="btn-guide-resume-tour" style="${BTN_PRIMARY};margin:0;padding:4px 10px;font-size:11px">Resume Tour (${activeStepNum}/${steps.length})</button>
       </div>`
    : `<div id="w12-guide-tour-bar">
         <span id="w12-guide-step-lbl" class="mono" style="font-weight:700">Step ${activeStepNum} / ${steps.length}</span>
         <button type="button" id="btn-guide-start-tour" style="${BTN_PRIMARY};margin:0;padding:4px 10px;font-size:11px">Start Bubble Tour</button>
       </div>`;
  const secs = steps.map((s, i) => {
    const surfaceLbl = s.targetType === "pfd-unit" ? "PFD" : "Plots";
    return `<section data-guide-section="${esc(s.guideSection)}" data-w12-step="${i + 1}"
      tabindex="0" role="button" class="w12-essay-section"
      style="border:1px solid var(--border,#e2e8f0);border-radius:10px;padding:10px 12px;margin:10px 0;background:var(--bg-surface,#ffffff)">
      <div style="display:flex;align-items:center;justify-content:space-between;gap:6px">
        <h3 style="margin:0 0 6px;font-size:12.5px">${i + 1}. ${esc(s.title)}</h3>
        <span class="wb-surface-chip">${surfaceLbl}</span>
      </div>
      <div class="w12-essay-body" style="white-space:pre-wrap">${esc(
        s.body || w12GuideSectionText(caseObj.id, s.guideSection))}</div>
    </section>`;
  }).join("");
  return `<div data-w12-essay="1">${pausedBar}<p style="font-size:11.5px;` +
    `color:var(--ink-muted,#64748b);margin:4px 0 8px">Click any step below to sync the companion pane (${steps.length} steps).</p>${secs}</div>`;
}
function w12ExplainerHtml(tab) {
  const src = !W12.enc ? null
    : tab === "metrics" ? W12.enc.metricsTab : W12.enc.breakpointsTab;
  if (!src) return "";
  const parts = [];
  for (const [k, v] of Object.entries(src)) {
    if (typeof v === "string" && v.trim())
      parts.push(`<p style="margin:6px 0">${esc(v)}</p>`);
    else if (Array.isArray(v) && v.length)
      parts.push(`<ul style="margin:6px 0;padding-left:18px">` +
        v.map(x => `<li style="margin:4px 0">${esc(x)}</li>`).join("") +
        `</ul>`);
  }
  if (!parts.length) return "";
  return `<div data-w12-explainer="${tab}" style="${CARD}">` +
    `<strong>${tab === "metrics" ? "How to read these metrics"
      : "How breakpoints work"}</strong>${parts.join("")}</div>`;
}
function w12AfterDrawerRender(tab) {
  try {
    if (tab !== "guide") return;
    const c = w12Case();
    if (!c || !W12.tourOpen) return;
    const body = w12El("guide-body");
    if (!body) return;
    body.querySelectorAll("[data-guide-section]").forEach(el => {
      const active = Number(el.dataset.w12Step) === W12.tourStep + 1 &&
        W12.tourCaseId === c.id;
      el.classList.toggle("w12-essay-active", active);
      el.style.borderColor = active ? "var(--accent,#1d4ed8)" : "";
      el.style.boxShadow = active
        ? "0 0 0 2px var(--accent-border,#93c5fd)" : "";
      if (active && W12.scrollDrawerOnRender)
        el.scrollIntoView({ block: "nearest", behavior: "smooth" });
    });
    W12.scrollDrawerOnRender = false;
  } catch (_) { /* drawer sync is best-effort */ }
}

// ---- Overlay DOM ----
function w12EnsureOverlay() {
  if (typeof document === "undefined" || w12El("w12-overlay")) return;
  const ov = document.createElement("div");
  ov.id = "w12-overlay";
  ov.innerHTML = `
    <svg id="w12-leader-svg" aria-hidden="true" hidden style="position:fixed;inset:0;width:100vw;height:100vh;pointer-events:none;z-index:44">
      <line id="w12-leader-line" x1="0" y1="0" x2="0" y2="0" stroke="var(--accent,#1d4ed8)" stroke-width="1.6" stroke-dasharray="4 3" hidden />
      <circle id="w12-leader-dot" cx="0" cy="0" r="3.5" fill="var(--accent,#1d4ed8)" hidden />
    </svg>
    <div id="w12-ring" data-w12-ring="1" hidden></div>
    <div id="w12-bubble" data-w12-bubble="1" role="dialog"
      aria-label="Guided tour bubble" hidden>
      <svg id="w12-beak" data-w12-beak="1" width="24" height="40"
        viewBox="0 0 24 40" aria-hidden="true">
        <path d="M1 1 L23 20 L1 39 Q9 20 1 1 Z"
          fill="var(--bg-surface,#ffffff)" stroke="var(--accent,#1d4ed8)"
          stroke-width="1.6" stroke-linejoin="round"/>
      </svg>
      <div class="w12-bubble-head">
        <span class="w12-bubble-head-left">
          <span class="w14-grip" aria-hidden="true">⠿</span>
          <span id="w12-bubble-anchor" class="w12-bubble-anchor"></span>
        </span>
        <span class="w12-bubble-head-actions">
          <button type="button" id="w12-bubble-peek"
            aria-label="Hold to peek behind the bubble"><svg viewBox="0 0 24 24"
              fill="none" stroke="currentColor" stroke-width="1.8"
              aria-hidden="true"><path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12Z"/><circle cx="12" cy="12" r="3"/></svg></button>
          <button type="button" id="w12-bubble-close"
            aria-label="Close tour">✕</button>
        </span>
      </div>
      <div id="w12-bubble-title" class="w12-bubble-title"></div>
      <div id="w12-bubble-body" class="w12-bubble-body"></div>
      <div class="w12-bubble-foot">
        <button type="button" id="w12-bubble-exit">Exit</button>
        <button type="button" id="w12-bubble-prev">← Prev</button>
        <span id="w12-bubble-ind" data-w12-indicator="1"></span>
        <button type="button" id="w12-bubble-next">Next →</button>
      </div>
      <div class="w12-bubble-hint">Drag header to peek · hold Space to fade · ← → step · Esc exit</div>
    </div>
    <div id="w12-popout" data-w12-popout="1" role="dialog" hidden></div>
    <div id="w12-kpi-card" data-w12-kpi-card="1" role="dialog" hidden></div>`;
  document.body.appendChild(ov);
  w12El("w12-bubble-prev").addEventListener("click",
    () => w12SetTourStep(W12.tourStep - 1));
  w12El("w12-bubble-next").addEventListener("click", () => {
    const c = w12Case();
    const steps = c ? w12Steps(c.id) : [];
    if (steps.length && W12.tourStep >= steps.length - 1) w12CloseTour();
    else w12SetTourStep(W12.tourStep + 1);
  });
  w12El("w12-bubble-exit").addEventListener("click", () => w12CloseTour());
  w12El("w12-bubble-close").addEventListener("click", () => w12CloseTour());

  // W14 drag-to-peek (header only, spring-back) + hold-to-peek
  // (eye button / Spacebar). Bubble is placed by left/top with no
  // placement transform, so drag composes translate3d on top (zero CLS).
  const bubble = w12El("w12-bubble"), beak = w12El("w12-beak"),
    head = bubble.querySelector(".w12-bubble-head"),
    peekBtn = w12El("w12-bubble-peek");
  const peek = { space: false, button: false };
  const drag = { id: null, x0: 0, y0: 0, baseDx: 0, baseDy: 0,
    dx: 0, dy: 0 };
  let springTimer = 0;
  const reducedMotion = () => !!(window.matchMedia &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  function applyDragPeek() { // peek wins over drag opacity
    if (peek.space || peek.button) {
      bubble.style.opacity = "0.08";
      bubble.style.pointerEvents = "none";
      // Keep the held eye button reachable so its hold can end cleanly.
      peekBtn.style.pointerEvents =
        peek.button && !peek.space ? "auto" : "";
    } else {
      bubble.style.opacity = drag.id !== null ? "0.9" : "";
      bubble.style.pointerEvents = "";
      peekBtn.style.pointerEvents = "";
    }
    bubble.dataset.peek = peek.space || peek.button ? "1" : "0";
  }
  function setPeek(source, on) {
    if (peek[source] === on) return;
    peek[source] = on;
    applyDragPeek();
  }
  bubble._w14ResetDragPeek = () => {
    clearTimeout(springTimer);
    drag.id = null; drag.dx = 0; drag.dy = 0;
    peek.space = false; peek.button = false;
    bubble.classList.remove("w14-dragging");
    bubble.style.transform = ""; bubble.style.transition = "";
    if (beak) beak.style.opacity = "";
    applyDragPeek();
  };
  head.addEventListener("pointerdown", (e) => {
    if (e.button !== undefined && e.button !== 0) return;
    if (e.target.closest && e.target.closest("button")) return;
    clearTimeout(springTimer);
    // Compose with any in-flight spring-back offset: no jump on re-grab.
    let baseDx = 0, baseDy = 0;
    const m = /matrix\(([^)]+)\)/.exec(
      getComputedStyle(bubble).transform || "");
    if (m) {
      const parts = m[1].split(",").map(Number);
      if (parts.length === 6) { baseDx = parts[4] || 0; baseDy = parts[5] || 0; }
    }
    drag.id = e.pointerId; drag.x0 = e.clientX; drag.y0 = e.clientY;
    drag.baseDx = baseDx; drag.baseDy = baseDy;
    drag.dx = baseDx; drag.dy = baseDy;
    bubble.style.transition = "none";
    bubble.classList.add("w14-dragging");
    try { head.setPointerCapture(e.pointerId); } catch (_) {}
    applyDragPeek();
    e.preventDefault();
  });
  head.addEventListener("pointermove", (e) => {
    if (drag.id === null || e.pointerId !== drag.id) return;
    drag.dx = drag.baseDx + e.clientX - drag.x0;
    drag.dy = drag.baseDy + e.clientY - drag.y0;
    bubble.style.transform =
      `translate3d(${drag.dx}px, ${drag.dy}px, 0)`;
    if (beak) beak.style.opacity =
      Math.hypot(drag.dx, drag.dy) > 8 ? "0" : "";
  });
  const endDrag = (e) => {
    if (drag.id === null || e.pointerId !== drag.id) return;
    try { head.releasePointerCapture(e.pointerId); } catch (_) {}
    drag.id = null;
    bubble.classList.remove("w14-dragging");
    if (beak) beak.style.opacity = "";
    applyDragPeek();
    if (reducedMotion() || (drag.dx === 0 && drag.dy === 0)) {
      bubble.style.transform = ""; bubble.style.transition = "";
      return;
    }
    bubble.style.transition =
      "transform 320ms cubic-bezier(0.34, 1.56, 0.64, 1), opacity 150ms ease";
    void bubble.offsetWidth; // commit transition before springing
    bubble.style.transform = "translate3d(0px, 0px, 0)";
    clearTimeout(springTimer);
    springTimer = setTimeout(() => {
      if (drag.id === null) {
        bubble.style.transform = ""; bubble.style.transition = "";
      }
    }, 360);
  };
  head.addEventListener("pointerup", endDrag);
  head.addEventListener("pointercancel", endDrag);

  peekBtn.addEventListener("pointerdown", (e) => {
    if (e.button !== undefined && e.button !== 0) return;
    try { peekBtn.setPointerCapture(e.pointerId); } catch (_) {}
    setPeek("button", true);
    e.preventDefault();
  });
  const endButtonPeek = () => setPeek("button", false);
  peekBtn.addEventListener("pointerup", endButtonPeek);
  peekBtn.addEventListener("pointercancel", endButtonPeek);
  peekBtn.addEventListener("pointerleave", endButtonPeek);
  window.addEventListener("pointerup", endButtonPeek);
  window.addEventListener("pointercancel", endButtonPeek);

  const isSpace = (e) => e.key === " " || e.key === "Spacebar" ||
    e.code === "Space";
  window.addEventListener("keydown", (e) => {
    if (!isSpace(e)) return;
    if (e.repeat) { if (peek.space) e.preventDefault(); return; }
    if (!W12.tourOpen || bubble.hidden) return;
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const t = e.target, tag = ((t && t.tagName) || "").toLowerCase();
    if (tag === "input" || tag === "select" || tag === "textarea" ||
        (t && t.isContentEditable)) return;
    e.preventDefault();
    setPeek("space", true);
  });
  window.addEventListener("keyup", (e) => {
    if (!isSpace(e) || !peek.space) return;
    e.preventDefault(); // do not activate a focused button on release
    setPeek("space", false);
  });
  window.addEventListener("blur", () => {
    setPeek("space", false); setPeek("button", false);
  });
}

// ---- Target resolution + anchored placement ----
function w12VisibleRect(el) {
  if (!el || !el.getBoundingClientRect) return null;
  const r = el.getBoundingClientRect();
  if (r.width < 4 || r.height < 4) return null;
  if (r.bottom < 0 || r.top > window.innerHeight ||
      r.right < 0 || r.left > window.innerWidth) return null;
  return r;
}
function w12TargetEl(step) {
  if (!step) return null;
  if (step.targetType === "pfd-unit") {
    const sels = ["#pfd-svg-stacked", "#pfd-svg-wide", "#pfd-svg-folded"];
    let best = null, bestArea = 0;
    for (const s of sels) {
      const el = document.querySelector(
        `${s} .pfd-unit[data-unit="${step.targetId}"]`);
      const r = w12VisibleRect(el);
      if (r && r.width * r.height > bestArea) {
        best = el; bestArea = r.width * r.height;
      }
    }
    if (best) return best;
    return document.querySelector(
      `.pfd-unit[data-unit="${step.targetId}"]`);
  }
  if (step.targetType === "plot-primary" ||
      step.targetType === "plot-secondary") {
    const slot = step.targetId === "P2" ? "1" : "0";
    return document.querySelector(`.plot-card[data-slot="${slot}"]`) ||
      document.querySelector("#plot-surface .plot-card.active-regime") ||
      document.querySelector("#plot-surface .plot-card");
  }
  if (step.targetType === "slider-x") return w12El("x-slider");
  if (step.targetType === "breakpoint-btn") return w12El("btn-breakpoint");
  return null;
}
function w12EnsureTargetSurface(step) {
  if (!step) return false;
  const st = w12State();
  const isPlotTarget = step.targetType === "plot-primary" || step.targetType === "plot-secondary";
  const isPfdTarget = step.targetType === "pfd-unit";
  if (isPlotTarget && st.layoutMode === "pfd") {
    const splitBtn = document.querySelector('[data-layout="split"]');
    if (splitBtn) { splitBtn.click(); return true; }
  }
  if (isPfdTarget && st.layoutMode === "plots") {
    const pfdPane = w12El("pfd-pane");
    const pfdRect = pfdPane ? pfdPane.getBoundingClientRect() : null;
    const pfdHidden = !pfdPane || window.getComputedStyle(pfdPane).display === "none" || !pfdRect || pfdRect.width < 120;
    if (pfdHidden || !w12VisibleRect(w12TargetEl(step))) {
      const splitBtn = document.querySelector('[data-layout="split"]');
      if (splitBtn) { splitBtn.click(); return true; }
    }
  }
  if (isPfdTarget && st.layoutMode === "pfd" && !w12VisibleRect(w12TargetEl(step))) {
    const splitBtn = document.querySelector('[data-layout="split"]');
    if (splitBtn) { splitBtn.click(); return true; }
  }
  return false;
}
function w12PositionBubbleFallback(step, reason) {
  const bubble = w12El("w12-bubble"), ring = w12El("w12-ring"),
    beak = w12El("w12-beak"), leaderSvg = w12El("w12-leader-svg"),
    leaderLine = w12El("w12-leader-line"), leaderDot = w12El("w12-leader-dot");
  if (!bubble) return;
  if (beak) beak.style.display = "none";
  if (ring) ring.hidden = true;
  if (leaderSvg) leaderSvg.hidden = true;
  if (leaderLine) leaderLine.hidden = true;
  if (leaderDot) leaderDot.hidden = true;
  const vw = window.innerWidth, vh = window.innerHeight;
  const bw = Math.min(348, vw - 16);
  bubble.style.width = bw + "px";
  bubble.style.maxHeight = Math.floor(Math.min(vh - 116, vh * 0.6)) + "px";
  bubble.dataset.fallback = "1";
  bubble.dataset.overlapPx2 = "0";
  bubble.hidden = false;
  const bh = bubble.offsetHeight || 200;
  bubble.style.left = w12Clamp((vw - bw) / 2, 8, Math.max(8, vw - bw - 8)) + "px";
  bubble.style.top = w12Clamp(vh - bh - 48, 80, Math.max(80, vh - bh - 8)) + "px";
  console.warn("[W12 Tour] Fallback docked card:", {
    caseId: w12Case()?.id,
    step: W12.tourStep + 1,
    targetType: step?.targetType,
    targetId: step?.targetId,
    reason
  });
}
function w12ApplyPfdFocus(focus) {
  const st = w12State();
  if (!focus || st.pfdView === focus || st.layoutMode === "pfd") return false;
  const btn = document.querySelector(`[data-pfd-view="${focus}"]`);
  if (!btn) return false;
  btn.click();
  return true;
}
function w12PositionBubble(step, targetRect) {
  const bubble = w12El("w12-bubble"), ring = w12El("w12-ring"),
    beak = w12El("w12-beak");
  if (!bubble || !targetRect) return;
  const vw = window.innerWidth, vh = window.innerHeight, gap = 26;
  const portrait = vh > vw;
  // MW-016 concise portrait sizing: narrower, height-capped bubble in
  // portrait so it can sit beside/above/below its target instead of
  // covering it; shrink further only if no zero-overlap spot exists.
  const widths = portrait
    ? [Math.min(300, vw - 16), Math.min(262, vw - 16), Math.min(224, vw - 16)]
    : [Math.min(348, vw - 16), Math.min(308, vw - 16), Math.min(286, vw - 16)];
  const tcx = targetRect.left + targetRect.width / 2;
  const tcy = targetRect.top + targetRect.height / 2;
  w12HideGlossTip();
  w12CloseKpiCard();
  w12ClosePopout();
  const rectOv = (bx, by, bw, bh, r) => Math.max(0,
      Math.min(bx + bw, r.right) - Math.max(bx, r.left)) *
    Math.max(0, Math.min(by + bh, r.bottom) - Math.max(by, r.top));
  const overlapArea = (bx, by, bw, bh) => rectOv(bx, by, bw, bh, targetRect);
  // Collect visible plot tiles and key header/footer text bars to avoid occluding them
  const plotRects = [];
  document.querySelectorAll(".plot-card, .s4-panel, .s5-cell, #plots-grid").forEach(el => {
    const st = window.getComputedStyle(el);
    if (st.display === "none" || st.visibility === "hidden") return;
    const r = el.getBoundingClientRect();
    if (r.width > 40 && r.height > 40) plotRects.push(r);
  });
  const textBarRects = [];
  document.querySelectorAll("#pfd-pane .pfd-mini-card, #pfd-pane header, #pfd-bottom-bar, #pfd-top-bar, #pfd-active-sec-header, #pfd-active-sec-footer, .pfd-active-head, .kpi-ribbon, #kpi-ribbon").forEach(el => {
    const st = window.getComputedStyle(el);
    if (st.display === "none" || st.visibility === "hidden") return;
    const r = el.getBoundingClientRect();
    if (r.width > 30 && r.height > 14) textBarRects.push(r);
  });
  const plotOvArea = (bx, by, bw, bh) => plotRects.reduce((acc, r) => acc + rectOv(bx, by, bw, bh, r), 0);
  const kpiBarRects = [];
  document.querySelectorAll("#kpi-ribbon, header, #console-bar, #pfd-active-sec-header, #pfd-active-sec-footer").forEach(el => {
    const st = window.getComputedStyle(el);
    if (st.display === "none" || st.visibility === "hidden") return;
    const r = el.getBoundingClientRect();
    if (r.width > 30 && r.height > 14) kpiBarRects.push(r);
  });
  const barOvArea = (bx, by, bw, bh) => textBarRects.reduce((acc, r) => acc + rectOv(bx, by, bw, bh, r), 0);
  const kpiOvArea = (bx, by, bw, bh) => kpiBarRects.reduce((acc, r) => acc + rectOv(bx, by, bw, bh, r), 0);
  const pfdEl = document.getElementById("pfd-pane");
  const pfdRect = pfdEl && window.getComputedStyle(pfdEl).display !== "none" ? pfdEl.getBoundingClientRect() : null;

  let best = null;
  for (const bw of widths) {
    bubble.style.width = bw + "px";
    bubble.style.maxHeight = Math.floor(portrait
      ? Math.min(vh - 116, vh * 0.55) : vh - 116) + "px";
    bubble.hidden = false;
    const bh = bubble.offsetHeight || 220;
    const clampX = (x) => w12Clamp(x, 8, Math.max(8, vw - bw - 8));
    const clampY = (y) => w12Clamp(y, 8, Math.max(8, vh - bh - 8));
    let px, py, pdir;
    if (step.placement === "left-of-pfd") {
      pdir = "right"; px = targetRect.left - bw - gap; py = tcy - bh / 2;
      if (px < 8) { px = targetRect.right + gap; pdir = "left"; }
    } else if (step.placement === "right-of-plots") {
      pdir = "left"; px = targetRect.right + gap; py = tcy - bh / 2;
      if (px + bw > vw - 8) { px = targetRect.left - bw - gap; pdir = "right"; }
    } else {
      pdir = "up"; px = tcx - bw / 2; py = targetRect.bottom + gap;
      if (py + bh > vh - 8) { py = targetRect.top - bh - gap; pdir = "down"; }
    }
    const cands = [
      [clampX(px), clampY(py), pdir],
      [clampX(tcx - bw / 2), clampY(targetRect.bottom + gap), "up"],
      [clampX(tcx - bw / 2), clampY(targetRect.top - bh - gap), "down"],
      [clampX(targetRect.right + gap), clampY(tcy - bh / 2), "left"],
      [clampX(targetRect.left - bw - gap), clampY(tcy - bh / 2), "right"],
      [Math.max(8, vw - bw - 8), clampY(vh - bh - 48), "left"],
      [Math.max(8, vw - bw - 8), clampY(120), "left"],
      [8, clampY(vh - bh - 48), "right"],
      [8, clampY(120), "right"]
    ];
    if (pfdRect && pfdRect.width > bw + 16) {
      cands.push([clampX(pfdRect.right - bw - 12), clampY(pfdRect.bottom - bh - 44), "left"]);
      cands.push([clampX(pfdRect.left + 12), clampY(pfdRect.bottom - bh - 44), "right"]);
      if (portrait) {
        cands.push([clampX(pfdRect.left + 8), clampY(pfdRect.bottom - bh - 34), "right"]);
        cands.push([clampX(pfdRect.right - bw - 8), clampY(pfdRect.bottom - bh - 34), "left"]);
      }
      cands.push([clampX(pfdRect.right - bw - 12), clampY(pfdRect.top + 60), "left"]);
    }
    const scored = cands.map(c => {
      const tOv = overlapArea(c[0], c[1], bw, bh);
      const pOv = plotOvArea(c[0], c[1], bw, bh);
      const bOv = barOvArea(c[0], c[1], bw, bh);
      const kpiOv = kpiOvArea(c[0], c[1], bw, bh);
      return {
        c,
        ov: tOv,
        penalty: tOv * 500 + kpiOv * 300 + bOv * 40 + pOv * 10,
        dist: Math.hypot(c[0] + bw / 2 - tcx, c[1] + bh / 2 - tcy)
      };
    });
    scored.sort((a, b) => (a.penalty - b.penalty) || (a.dist - b.dist));
    const pick = scored[0];
    if (!best || pick.penalty < best.penalty) {
      best = { x: pick.c[0], y: pick.c[1], dir: pick.c[2], bw, bh, ov: pick.ov, penalty: pick.penalty };
    }
    if (best.penalty === 0) break;
  }
  const x = best.x, y = best.y, dir = best.dir, bw = best.bw, bh = best.bh;
  bubble.style.width = bw + "px";
  bubble.dataset.overlapPx2 = String(Math.round(best.ov));
  bubble.dataset.portrait = portrait ? "1" : "0";
  // R2-1: keep anchorLabel direction-agnostic (never rewrite to POINTING LEFT/RIGHT/UP/DOWN).
  const ringRect = { left: targetRect.left - 5, top: targetRect.top - 5,
    right: targetRect.right + 5, bottom: targetRect.bottom + 5 };
  let snap = false;
  if (!bubble.hidden && !bubble.style.transform) {
    const cur = bubble.getBoundingClientRect();
    if (cur.width > 0 && (Math.abs(cur.left - x) > 1 ||
        Math.abs(cur.top - y) > 1)) {
      for (let i = 0; i <= 20 && !snap; i++) {
        const t = i / 20;
        const l = cur.left + (x - cur.left) * t;
        const tp = cur.top + (y - cur.top) * t;
        const ox = Math.min(l + bw, ringRect.right) -
          Math.max(l, ringRect.left);
        const oy = Math.min(tp + bh, ringRect.bottom) -
          Math.max(tp, ringRect.top);
        if (ox > 1 && oy > 1) snap = true;
      }
    }
  }
  if (snap) {
    const prevTransition = bubble.style.transition;
    bubble.style.transition = "none";
    bubble.style.left = x + "px";
    bubble.style.top = y + "px";
    void bubble.offsetWidth;
    bubble.style.transition = prevTransition;
  } else {
    bubble.style.left = x + "px";
    bubble.style.top = y + "px";
  }
  bubble.dataset.placement = step.placement;
  bubble.dataset.beakDir = dir;
  // R2-1: Show caret only when tip sits within 16px of target edge; otherwise hide caret and draw SVG leader line.
  let tipX = x + bw / 2, tipY = y + bh / 2;
  if (dir === "right") { tipX = x + bw + 21; tipY = y + w12Clamp(tcy - y, 34, Math.max(34, bh - 34)); }
  else if (dir === "left") { tipX = x - 21; tipY = y + w12Clamp(tcy - y, 34, Math.max(34, bh - 34)); }
  else if (dir === "up") { tipX = x + w12Clamp(tcx - x, 26, Math.max(26, bw - 26)); tipY = y - 31; }
  else { tipX = x + w12Clamp(tcx - x, 26, Math.max(26, bw - 26)); tipY = y + bh + 31; }
  const cdx = Math.max(targetRect.left - tipX, 0, tipX - targetRect.right);
  const cdy = Math.max(targetRect.top - tipY, 0, tipY - targetRect.bottom);
  const caretDist = Math.hypot(cdx, cdy);
  const leaderSvg = w12El("w12-leader-svg");
  const leaderLine = w12El("w12-leader-line");
  const leaderDot = w12El("w12-leader-dot");
  if (caretDist <= 16) {
    beak.style.display = "";
    beak.style.transform = dir === "right" ? "rotate(0deg)"
      : dir === "left" ? "rotate(180deg)"
      : dir === "up" ? "rotate(-90deg)" : "rotate(90deg)";
    if (dir === "right" || dir === "left") {
      beak.style.left = dir === "right" ? (bw - 3) + "px" : "-21px";
      beak.style.top = w12Clamp(tcy - y - 20, 14, Math.max(14, bh - 54)) + "px";
    } else {
      beak.style.top = dir === "up" ? "-31px" : (bh - 9) + "px";
      beak.style.left = w12Clamp(tcx - x - 12, 14, Math.max(14, bw - 38)) + "px";
    }
    if (leaderSvg) leaderSvg.hidden = true;
    if (leaderLine) leaderLine.hidden = true;
    if (leaderDot) leaderDot.hidden = true;
  } else {
    beak.style.display = "none";
    if (leaderSvg && leaderLine && leaderDot) {
      const startX = w12Clamp(tcx, x + 8, x + bw - 8);
      const startY = w12Clamp(tcy, y + 8, y + bh - 8);
      const endX = w12Clamp(startX, targetRect.left, targetRect.right);
      const endY = w12Clamp(startY, targetRect.top, targetRect.bottom);
      leaderLine.setAttribute("x1", String(Math.round(startX)));
      leaderLine.setAttribute("y1", String(Math.round(startY)));
      leaderLine.setAttribute("x2", String(Math.round(endX)));
      leaderLine.setAttribute("y2", String(Math.round(endY)));
      leaderDot.setAttribute("cx", String(Math.round(endX)));
      leaderDot.setAttribute("cy", String(Math.round(endY)));
      leaderSvg.hidden = false;
      leaderLine.hidden = false;
      leaderDot.hidden = false;
    }
  }
  ring.hidden = false;
  ring.style.left = (targetRect.left - 5) + "px";
  ring.style.top = (targetRect.top - 5) + "px";
  ring.style.width = (targetRect.width + 10) + "px";
  ring.style.height = (targetRect.height + 10) + "px";
}
function w12RenderTour() {
  w12EnsureOverlay();
  const bubble = w12El("w12-bubble"), ring = w12El("w12-ring");
  const c = w12Case();
  if (!bubble || !c || !W12.enc) { w12SyncTourBtn(); return; }
  // MW-001/MW-003: while the intro or a drawer owns narration the tour
  // waits, hidden, at its current step. Returning before the anchor
  // text is set also means a hidden target is never announced (MW-002).
  if (W12.tourOpen && (w12IntroActive() || w12DrawerOpen())) {
    w12PauseTour(w12IntroActive() ? "intro" : "drawer");
    // Keep paused identity/text in sync with the current case so a
    // case switch behind the Guide never leaves a stale bubble
    // (dataset/body) that resume or parity checks would read.
    const psteps = w12Steps(c.id);
    if (psteps.length) {
      W12.tourCaseId = c.id;
      W12.tourStep = w12Clamp(W12.tourStep, 0, psteps.length - 1);
      const pstep = psteps[W12.tourStep];
      const pbody = w12El("w12-bubble-body");
      const pconcise = w12ConciseBubbleText(
        w12GuideSectionText(c.id, pstep.guideSection));
      pbody.textContent = pconcise.text;
      pbody.dataset.bubbleWords = String(pconcise.words);
      pbody.dataset.truncated = pconcise.truncated ? "1" : "0";
      glossifyElement(pbody);
      pbody.dataset.guideSection = pstep.guideSection;
      bubble.dataset.caseId = c.id;
      bubble.dataset.step = String(W12.tourStep + 1);
      bubble.dataset.guideSection = pstep.guideSection;
      bubble.dataset.targetType = pstep.targetType;
      bubble.dataset.targetId = pstep.targetId;
    }
    w12SyncUrl();
    return;
  }
  W12.tourPausedBy = null;
  if (W12.tourCaseId !== c.id) {
    W12.tourCaseId = c.id;
    W12.tourStep = w12Clamp(W12.tourStep, 0,
      Math.max(0, w12Steps(c.id).length - 1));
    w12ClosePopout(); w12CloseKpiCard();
  }
  const steps = w12Steps(c.id);
  if (!W12.tourOpen || !steps.length) {
    bubble.hidden = true; if (ring) ring.hidden = true;
    w12SyncTourBtn();
    return;
  }
  W12.tourStep = w12Clamp(W12.tourStep, 0, steps.length - 1);
  const step = steps[W12.tourStep];
  w12El("w12-bubble-anchor").textContent = step.anchorLabel || "";
  w12El("w12-bubble-title").textContent = step.title || "";
  const bodyEl = w12El("w12-bubble-body");
  const concise = w12ConciseBubbleText(
    step.body || w12GuideSectionText(c.id, step.guideSection));
  bodyEl.textContent = concise.text;
  bodyEl.dataset.bubbleWords = String(concise.words);
  bodyEl.dataset.truncated = concise.truncated ? "1" : "0";
  glossifyElement(bodyEl);
  bodyEl.dataset.guideSection = step.guideSection;
  bubble.dataset.caseId = c.id;
  bubble.dataset.step = String(W12.tourStep + 1);
  bubble.dataset.guideSection = step.guideSection;
  bubble.dataset.targetType = step.targetType;
  bubble.dataset.targetId = step.targetId;
  w12El("w12-bubble-ind").textContent =
    `Step ${W12.tourStep + 1} / ${steps.length}`;
  w12El("w12-bubble-prev").disabled = W12.tourStep <= 0;
  const nextBtn = w12El("w12-bubble-next");
  const isFinal = W12.tourStep >= steps.length - 1;
  nextBtn.disabled = false; // final step: clickable Finish closes tour
  nextBtn.textContent = isFinal ? "Finish ✓" : "Next →";
  w12SyncTourBtn();
  if (typeof window.syncPersistentHighlights === "function") window.syncPersistentHighlights();
  // MW-004: an explicit ?pfd= view outranks the step's pfdFocus until
  // the user steps the tour; re-renders (resize, poll, drawer resume)
  // must not rewrite it.
  const layoutMoved = w12EnsureTargetSurface(step);
  const pfdMoved = !W12.pfdPin && w12ApplyPfdFocus(step.pfdFocus);
  const moved = layoutMoved || pfdMoved;
  const place = () => {
    try {
      // The owner may have changed while placement was deferred.
      if (!W12.tourOpen || w12IntroActive() || w12DrawerOpen()) {
        w12ReconcileNarrator();
        return;
      }
      const el = w12TargetEl(step);
      if (el && el.scrollIntoView) {
        const pre = el.getBoundingClientRect ? el.getBoundingClientRect() : null;
        if (pre && (pre.top < 0 || pre.bottom > window.innerHeight || pre.left < 0 || pre.right > window.innerWidth)) {
          try { el.scrollIntoView({ block: "nearest", inline: "nearest" }); } catch (_) {}
        }
      }
      const r = w12VisibleRect(el);
      if (r) {
        delete bubble.dataset.fallback;
        w12PositionBubble(step, r);
      } else {
        // R3-1: never vanish or dismiss the tour when a target is unavailable.
        w12PositionBubbleFallback(step, "target-unavailable");
      }
    } catch (err) {
      console.warn("[W12 Tour] Placement error, using fallback dock:", err);
      w12PositionBubbleFallback(step, "exception");
    }
  };
  if (moved) setTimeout(place, 120); else requestAnimationFrame(place);
  W12.scrollDrawerOnRender = true;
  const st = w12State();
  if (st.guideOpen && normalizeTab(st.guideTab) === "guide")
    w12AfterDrawerRender("guide");
  else W12.scrollDrawerOnRender = false;
  w12SyncUrl();
}
function w12SetTourStep(n) {
  try {
    const c = w12Case();
    if (!c) return;
    const steps = w12Steps(c.id);
    if (!steps.length) return;
    W12.tourOpen = true;
    W12.tourStep = w12Clamp(n, 0, steps.length - 1);
    // Stepping is the user handing PFD ownership to the tour (MW-004).
    W12.pfdPin = null; W12.pfdPinFromIntro = false;
    w12RenderTour();
    // While paused behind the Guide, keep its essay section in sync.
    const st = w12State();
    if (W12.tourPausedBy === "drawer" && st.guideOpen &&
        normalizeTab(st.guideTab) === "guide") {
      W12.scrollDrawerOnRender = true;
      w12AfterDrawerRender("guide");
    }
  } catch (err) {
    console.warn("[W12 Tour] Step transition error:", err);
    const bubble = w12El("w12-bubble");
    if (bubble) bubble.hidden = false;
  }
}
function w12CloseTour() {
  W12.tourOpen = false;
  W12.tourStep = 0;
  W12.tourPausedBy = null;
  w12HideTourBubble();
  const b = w12El("w12-bubble");
  if (b && b._w14ResetDragPeek) b._w14ResetDragPeek();
  if (typeof window.syncPersistentHighlights === "function") window.syncPersistentHighlights();
  w12SyncTourBtn();
  w12SyncUrl();
}
function w12OpenTour() {
  const c = w12Case();
  const steps = c ? w12Steps(c.id) : [];
  if (!W12.tourOpen || (steps.length && W12.tourStep >= steps.length - 1)) {
    W12.tourStep = 0;
  }
  W12.tourOpen = true;
  W12.pfdPin = null; W12.pfdPinFromIntro = false;
  // If the intro or a drawer owns narration, render pauses the tour
  // behind it instead of stacking a second narrator.
  w12RenderTour();
  w12SyncTourBtn();
}
function w12StartTourForCase(caseId) {
  W12.tourOpen = true;
  W12.tourStep = 0;
  W12.pfdPin = null; W12.pfdPinFromIntro = false;
  if (caseId) W12.tourCaseId = caseId;
  w12ClosePopout(); w12CloseKpiCard();
  w12RenderTour();
  w12SyncTourBtn();
}

// ---- Unit pop-out + KPI card (strict mutual exclusion) ----
function w12PlaceCard(el, anchorRect, width) {
  const w = Math.min(width, window.innerWidth - 16);
  el.style.width = w + "px";
  el.hidden = false;
  const h = el.offsetHeight || 260;
  let x = anchorRect ? anchorRect.left : (window.innerWidth - w) / 2;
  let y = anchorRect ? anchorRect.bottom + 10 : 110;
  if (y + h > window.innerHeight - 8 && anchorRect)
    y = anchorRect.top - h - 10;
  x = w12Clamp(x, 8, Math.max(8, window.innerWidth - w - 8));
  y = w12Clamp(y, 100, Math.max(100, window.innerHeight - h - 8));
  // W13: never cover the anchor (re-clicking the same unit/KPI must
  // toggle its card closed, so the anchor stays clickable).
  if (anchorRect && anchorRect.right !== undefined &&
      x < anchorRect.right && x + w > anchorRect.left &&
      y < anchorRect.bottom && y + h > anchorRect.top) {
    if (anchorRect.right + 10 + w <= window.innerWidth - 8)
      x = anchorRect.right + 10;
    else if (anchorRect.left - 10 - w >= 8)
      x = anchorRect.left - 10 - w;
  }
  // For KPI cards on desktop split view, dock cleanly over the PFD diagram
  // canvas area (outside plot tiles and PFD header/footer bars) so zero text
  // or plot headers are occluded while keeping the KPI ribbon clickable.
  if (el.id === "w12-kpi-card") {
    const pfdEl = document.getElementById("pfd-pane");
    const pfdR = pfdEl && window.getComputedStyle(pfdEl).display !== "none" ? pfdEl.getBoundingClientRect() : null;
    const activeHdr = document.getElementById("pfd-active-sec-header");
    const hdrBot = activeHdr && window.getComputedStyle(activeHdr).display !== "none" ? activeHdr.getBoundingClientRect().bottom : 0;
    const botBar = document.getElementById("pfd-bottom-bar");
    const botTop = botBar ? botBar.getBoundingClientRect().top : window.innerHeight - 36;
    const streamFoot = document.getElementById("pfd-active-sec-footer");
    const footTop = streamFoot && window.getComputedStyle(streamFoot).display !== "none" ? streamFoot.getBoundingClientRect().top : botTop;
    const safeTop = Math.max(100, hdrBot + 10);
    const safeBot = Math.min(botTop, footTop) - 10;
    if (pfdR && pfdR.width >= w + 24 && safeBot - safeTop >= 180) {
      const availH = Math.floor(safeBot - safeTop);
      el.style.maxHeight = availH + "px";
      el.style.overflowY = "auto";
      const effH = Math.min(h, availH);
      x = w12Clamp(pfdR.right - w - 36, 8, window.innerWidth - w - 36);
      y = w12Clamp(safeTop, 8, Math.max(8, safeBot - effH));
    }
  }
  el.style.left = x + "px";
  el.style.top = y + "px";
}
function w12ClosePopout(restoreFocus) {
  const trig = W12.popoutTrigger;
  W12.popoutUnit = null;
  W12.popoutTrigger = null;
  const el = w12El("w12-popout");
  if (el) el.hidden = true;
  w12SyncUnitActive();
  if (restoreFocus && trig && trig.isConnected && typeof trig.focus === "function") {
    try { trig.focus(); } catch (_) {}
  }
}
function w12CloseKpiCard(restoreFocus) {
  clearTimeout(W12.kpiHoverTimer); clearTimeout(W12.kpiCloseTimer);
  const trig = W12.kpiTrigger;
  W12.kpiKey = null; W12.kpiPinned = false;
  const _brClose = w12Bridge();
  if (_brClose && _brClose.setKpiCardOpen) _brClose.setKpiCardOpen(null);
  W12.kpiTrigger = null;
  const el = w12El("w12-kpi-card");
  if (el) el.hidden = true;
  if (restoreFocus && trig && trig.isConnected && typeof trig.focus === "function") {
    try { trig.focus(); } catch (_) {}
  }
}
function w12OpenUnitPopout(uid, anchorRect, triggerEl) {
  w12EnsureOverlay();
  const u = W12.enc && W12.enc.units && W12.enc.units[uid];
  const el = w12El("w12-popout");
  if (!u || !el) return false;
  w12HideGlossTip();
  w12CloseKpiCard(); // one pop-out at a time
  W12.popoutUnit = uid;
  W12.popoutTrigger = triggerEl || document.activeElement;
  const rawTitle = (u.title || "").trim();
  const uidEsc = uid.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const headTitle = rawTitle && new RegExp("^" + uidEsc + "(?:\\s*[:·\\-]|\\s|$)").test(rawTitle)
    ? rawTitle
    : (rawTitle ? `${uid}: ${rawTitle}` : uid);
  const sec = (h, t) => t ? `<div class="w12-card-sec"><h4>${h}</h4>` +
    `<div style="white-space:pre-wrap">${esc(t)}</div></div>` : "";
  el.innerHTML = `
    <div class="w12-card-head"><strong>${esc(headTitle)}</strong>
      <button type="button" data-w12-close aria-label="Close">✕</button></div>
    ${u.role ? `<p class="w12-card-role">${esc(u.role)}</p>` : ""}
    ${sec("Why it exists", u.whyItExists)}
    ${sec("What it does", u.whatItDoes)}
    ${sec("Why we care", u.whyWeCare)}
    ${sec("Plant fit", u.plantFit)}
    ${sec("Real-world nuance", u.realWorldNuance)}
    <div style="margin-top:8px;padding-top:6px;border-top:1px solid var(--border,#e2e8f0)">
      <button type="button" class="wb-calc-link" data-calc-anchor="${/^R-403/.test(uid) ? 'calc-pfr' : /^T-40/.test(uid) ? 'calc-mesh' : /^V-402/.test(uid) ? 'calc-vle' : /^(C-404|SP-401|MX-402)/.test(uid) ? 'calc-recycle' : /^E-/.test(uid) ? 'calc-heat' : 'calc-jacobian'}" style="font-size:11.5px;font-weight:600;color:var(--accent,#1d4ed8);background:none;border:0;padding:0;cursor:pointer;text-decoration:underline">How this unit is calculated in Rust/WASM →</button>
    </div>
    <div class="w12-card-foot">
      <span class="w12-card-hint">Click outside or press Esc to close</span>
      <button type="button" class="w12-card-close-btn" data-w12-close>Close</button>
    </div>`;
  glossifyElement(el);
  el.dataset.unit = uid;
  el.querySelectorAll("[data-w12-close]").forEach(btn =>
    btn.addEventListener("click", () => w12ClosePopout(true)));
  const uCalcBtn = el.querySelector("[data-calc-anchor]");
  if (uCalcBtn) uCalcBtn.addEventListener("click", () => { w12ClosePopout(false); w12OpenCalcDoc(uCalcBtn.getAttribute("data-calc-anchor")); });
  w12SyncUnitActive();
  w12PlaceCard(el, anchorRect, 380);
  return true;
}
function w12KpiKeyFor(varId) {
  const c = w12Case();
  if (varId === "flood" && c && c.id === "S5-04") return "kappa";
  return W12_KPI_KEYS.includes(varId) ? varId : null;
}
function w12OpenKpiCard(key, anchorRect, pinned, triggerEl) {
  if (!pinned && window._wbSuppressKpiHoverUntil && Date.now() < window._wbSuppressKpiHoverUntil) return false;
  w12EnsureOverlay();
  const k = W12.enc && W12.enc.kpis && W12.enc.kpis[key];
  const el = w12El("w12-kpi-card");
  if (!k || !el) return false;
  w12HideGlossTip();
  if (W12.popoutUnit) w12ClosePopout(false); // one pop-out at a time
  clearTimeout(W12.kpiCloseTimer);
  W12.kpiKey = key;
  if (pinned) {
    W12.kpiPinned = true;
    W12.kpiTrigger = triggerEl || document.activeElement;
    const _brOpen = w12Bridge();
    if (_brOpen && _brOpen.setKpiCardOpen) _brOpen.setKpiCardOpen(key === "kappa" ? "flood" : key);
  }
  const sec = (h, t) => t ? `<div class="w12-card-sec"><h4>${h}</h4>` +
    `<div style="white-space:pre-wrap">${esc(t)}</div></div>` : "";
  const brTarget = w12Bridge();
  const cTarget = w12Case();
  const targetVarId = key === "kappa" ? "flood" : key;
  const vTarget = brTarget && brTarget.getVar ? brTarget.getVar(targetVarId) : null;
  const stTarget = brTarget && brTarget.getState ? brTarget.getState() : null;
  const bTarget = stTarget && stTarget.feasibleBounds ? stTarget.feasibleBounds[targetVarId] : null;
  const epTarget = stTarget && stTarget.kpiEndpoints ? stTarget.kpiEndpoints[targetVarId] : null;
  const hasTargetMeta = !!(brTarget && cTarget && vTarget && bTarget && epTarget);
  const isSens = !!(hasTargetMeta && bTarget.isSensitive);
  const isLogKTarget = !!(hasTargetMeta && brTarget.isLogK && brTarget.isLogK(vTarget));
  const unitTxt = isLogKTarget ? "" : (vTarget && vTarget.unit ? vTarget.unit : "");
  const fmtBare = (val) => brTarget.fmtBareVar ? brTarget.fmtBareVar(vTarget, val) : String(val);

  let targetStripHtml = "";
  const buildPresetPillsHtml = (bObj) => {
    const list = (!isLogKTarget && bObj && Array.isArray(bObj.limitHits))
      ? bObj.limitHits.filter(h => !h.isMaskBoundary && Number.isFinite(h.val))
      : [];
    return list.map(pr => `<button type="button" class="wb-target-pill ${esc(pr.kind || "")}" data-wb-ep-preset="${esc(String(pr.val))}">${esc(pr.label)} ${esc(String(pr.val))}</button>`).join("");
  };
  if (hasTargetMeta && !isSens) {
    targetStripHtml = `<div class="wb-target-strip wb-target-const" data-wb-target-strip="1">Constant across current controls (${esc(brTarget.fmtVar(vTarget, epTarget.valA))}).</div>`;
  } else if (hasTargetMeta && isSens && W12.kpiPinned) {
    const canPlay = Math.abs(epTarget.valB - epTarget.valA) > (bTarget.tol || 0.05);
    const hasY = !!(cTarget.y);
    const hasS = !!(cTarget.slice);
    const axState = epTarget.axes || { x: true, y: hasY, s: false };
    const fmtPath = () => {
      const a = epTarget.stateA, b = epTarget.stateB;
      const parts = [];
      if (Math.abs(b.x - a.x) > 1e-6) parts.push(`${cTarget.x.label}: ${a.x.toFixed(1)} → ${b.x.toFixed(1)} ${cTarget.x.unit || ""}`.trim());
      if (hasY && Math.abs(b.y - a.y) > 1e-6) parts.push(`${cTarget.y.label}: ${a.y.toFixed(1)} → ${b.y.toFixed(1)} ${cTarget.y.unit || ""}`.trim());
      if (hasS && axState.s && Math.abs(b.s - a.s) > 1e-6) parts.push(`${cTarget.slice.label}: ${a.s.toFixed(2)} → ${b.s.toFixed(2)}`);
      return parts.length ? parts.join(" · ") : "Set distinct L and U values (or drag L/U directly on the KPI box).";
    };
    targetStripHtml = `
      <div class="wb-target-strip" data-wb-target-strip="1">
        <div class="wb-target-row">
          <span class="wb-target-label">L</span>
          <input type="number" step="any" class="wb-target-input" data-wb-ep-input="A" value="${esc(fmtBare(Math.min(epTarget.valA, epTarget.valB)))}" aria-label="Lower bound (L)" />
          <span class="wb-target-label">⇄ U</span>
          <input type="number" step="any" class="wb-target-input" data-wb-ep-input="B" value="${esc(fmtBare(Math.max(epTarget.valA, epTarget.valB)))}" aria-label="Upper bound (U)" />
          ${unitTxt ? `<span class="wb-target-unit">${esc(unitTxt)}</span>` : ""}
        </div>
        <div class="wb-target-row">
          <span class="wb-target-result" data-wb-feasible-lbl>Feasible: ${esc(fmtBare(bTarget.feasibleMin))} – ${esc(fmtBare(bTarget.feasibleMax))}${unitTxt ? " " + esc(unitTxt) : ""}</span>
          <span data-wb-presets-wrap>${buildPresetPillsHtml(bTarget)}</span>
        </div>
        ${hasY ? `
        <div class="wb-target-row" data-wb-axis-row>
          <span class="wb-target-label">Vary:</span>
          <button type="button" class="wb-target-pill${axState.x ? " active" : ""}" data-wb-ep-axis="x" aria-pressed="${axState.x ? "true" : "false"}">${esc(cTarget.x.short || "X")}</button>
          <button type="button" class="wb-target-pill${axState.y ? " active" : ""}" data-wb-ep-axis="y" aria-pressed="${axState.y ? "true" : "false"}">${esc(cTarget.y.short || "Y")}</button>
          ${hasS ? `<button type="button" class="wb-target-pill${axState.s ? " active" : ""}" data-wb-ep-axis="s" aria-pressed="${axState.s ? "true" : "false"}">${esc(cTarget.slice.short || "Slice")}</button>` : ""}
        </div>` : ""}
        <div class="wb-target-note" data-wb-clamp-note style="display:${epTarget.clampNote ? "block" : "none"};font-size:10.5px;color:var(--warn,#b45309);margin-top:2px;">${esc(epTarget.clampNote || "")}</div>
        <div class="wb-target-row">
          <span class="wb-target-result" data-wb-ep-path>${esc(fmtPath())}</span>
          <button type="button" class="wb-target-btn" data-wb-ep-play ${canPlay ? "" : "disabled"}>Play L ⇄ U</button>
          <button type="button" class="wb-target-btn secondary" data-wb-ep-reset>Reset</button>
        </div>
      </div>`;
  }

  el.innerHTML = `
    <div class="w12-card-head"><strong>${esc(k.title || key)}</strong>
      <span class="w12-card-pin">${W12.kpiPinned ? "pinned" : "hover"}</span>
      <button type="button" data-w12-close aria-label="Close">✕</button></div>
    ${targetStripHtml}
    ${sec("In plain English", k.plainMeaning)}
    ${sec("How it is computed", k.howComputed)}
    ${sec("Limits", k.limits)}
    ${sec("What moves it", k.whatMovesIt)}
    ${sec("Why engineers care", k.whyEngineersCare)}
    <div style="margin-top:8px;padding-top:6px;border-top:1px solid var(--border,#e2e8f0)">
      <button type="button" class="wb-calc-link" data-calc-anchor="${key === 'hotspot' || key === 'conv' ? 'calc-pfr' : key === 'flood' || key === 'water' || key === 'steam' ? 'calc-mesh' : key === 'kappa' ? 'calc-jacobian' : key === 'inerts' || key === 'surge' || key === 'purge' || key === 'comp' ? 'calc-recycle' : 'calc-heat'}" style="font-size:11.5px;font-weight:600;color:var(--accent,#1d4ed8);background:none;border:0;padding:0;cursor:pointer;text-decoration:underline">Explain Rust/WASM calculation in Guide →</button>
    </div>
    <div class="w12-card-foot">
      <span class="w12-card-hint">Click outside or press Esc to close</span>
      <button type="button" class="w12-card-close-btn" data-w12-close>Close</button>
    </div>`;
  el.querySelectorAll(".w12-card-sec").forEach(secEl => glossifyElement(secEl));
  if (hasTargetMeta && isSens && W12.kpiPinned) {
    const strip = el.querySelector("[data-wb-target-strip]");
    const inpA = strip.querySelector('[data-wb-ep-input="A"]');
    const inpB = strip.querySelector('[data-wb-ep-input="B"]');
    const pathEl = strip.querySelector("[data-wb-ep-path]");
    const playBtn = strip.querySelector("[data-wb-ep-play]");
    const resetBtn = strip.querySelector("[data-wb-ep-reset]");
    let lastSide = "B";

    const presetsWrap = strip.querySelector("[data-wb-presets-wrap]");
    const clampNoteEl = strip.querySelector("[data-wb-clamp-note]");
    const feasibleLbl = strip.querySelector("[data-wb-feasible-lbl]");
    const bindPresetButtons = () => {
      if (!presetsWrap) return;
      presetsWrap.querySelectorAll("[data-wb-ep-preset]").forEach(btn => {
        btn.addEventListener("click", (e) => {
          e.stopPropagation();
          const val = parseFloat(btn.getAttribute("data-wb-ep-preset"));
          brTarget.setKpiEndpointValue(targetVarId, lastSide, val, { applyLive: false, forceActive: true });
          syncStrip();
        });
      });
    };
    const syncStrip = () => {
      const b = brTarget.getState().feasibleBounds[targetVarId];
      const ep = brTarget.getState().kpiEndpoints[targetVarId];
      if (!b || !ep) return;
      const axNow = ep.axes || { x: true, y: !!cTarget.y, s: false };
      if (document.activeElement !== inpA) inpA.value = fmtBare(Math.min(ep.valA, ep.valB));
      if (document.activeElement !== inpB) inpB.value = fmtBare(Math.max(ep.valA, ep.valB));
      if (feasibleLbl) feasibleLbl.textContent = `Feasible: ${fmtBare(b.feasibleMin)} – ${fmtBare(b.feasibleMax)}${unitTxt ? " " + unitTxt : ""}`;
      if (clampNoteEl) {
        clampNoteEl.textContent = ep.clampNote || "";
        clampNoteEl.style.display = ep.clampNote ? "block" : "none";
      }
      playBtn.disabled = !ep.boundsActive || Math.abs(ep.valB - ep.valA) <= (b.tol || 0.05);
      strip.querySelectorAll("[data-wb-ep-axis]").forEach(btn => {
        const axKey = btn.getAttribute("data-wb-ep-axis");
        const on = !!axNow[axKey];
        btn.classList.toggle("active", on);
        btn.setAttribute("aria-pressed", on ? "true" : "false");
      });
      const a = ep.stateA, bb = ep.stateB;
      const parts = [];
      if (Math.abs(bb.x - a.x) > 1e-6) parts.push(`${cTarget.x.label}: ${a.x.toFixed(1)} → ${bb.x.toFixed(1)} ${cTarget.x.unit || ""}`.trim());
      if (cTarget.y && Math.abs(bb.y - a.y) > 1e-6) parts.push(`${cTarget.y.label}: ${a.y.toFixed(1)} → ${bb.y.toFixed(1)} ${cTarget.y.unit || ""}`.trim());
      if (cTarget.slice && axNow.s && Math.abs(bb.s - a.s) > 1e-6) parts.push(`${cTarget.slice.label}: ${a.s.toFixed(2)} → ${bb.s.toFixed(2)}`);
      pathEl.textContent = parts.length ? parts.join(" · ") : "Set distinct L and U values (or drag L/U directly on the KPI box).";
    };
    const applyInput = (side, inp) => {
      lastSide = side;
      const raw = parseFloat(inp.value);
      const b = brTarget.getState().feasibleBounds[targetVarId];
      if (!Number.isFinite(raw) || !b) return;
      const clamped = Math.min(b.feasibleMax, Math.max(b.feasibleMin, raw));
      brTarget.setKpiEndpointValue(targetVarId, side, clamped, { applyLive: false, forceActive: true });
      syncStrip();
    };
    inpA.addEventListener("focus", () => { lastSide = "A"; });
    inpB.addEventListener("focus", () => { lastSide = "B"; });
    inpA.addEventListener("change", () => applyInput("A", inpA));
    inpB.addEventListener("change", () => applyInput("B", inpB));
    bindPresetButtons();
    strip.querySelectorAll("[data-wb-ep-axis]").forEach(btn => {
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        const axKey = btn.getAttribute("data-wb-ep-axis");
        const curEp = brTarget.getState().kpiEndpoints[targetVarId];
        const curAxes = { ...(curEp?.axes || { x: true, y: !!cTarget.y, s: false }) };
        const activeCount = (curAxes.x ? 1 : 0) + (curAxes.y ? 1 : 0) + (curAxes.s ? 1 : 0);
        // Enforce at least 1 active axis
        if (curAxes[axKey] && activeCount <= 1) return;
        curAxes[axKey] = !curAxes[axKey];
        brTarget.setKpiEndpointMode(targetVarId, { axes: curAxes });
        const nb = brTarget.getState().feasibleBounds[targetVarId];
        if (presetsWrap) {
          presetsWrap.innerHTML = buildPresetPillsHtml(nb);
          bindPresetButtons();
        }
        syncStrip();
      });
    });
    playBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      brTarget.sweepKpiEndpoints(targetVarId);
    });
    resetBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      brTarget.resetKpiEndpoints(targetVarId);
      syncStrip();
    });
  }
  el.dataset.kpi = key;
  el.querySelectorAll("[data-w12-close]").forEach(btn =>
    btn.addEventListener("click", () => w12CloseKpiCard(true)));
  const kCalcBtn = el.querySelector("[data-calc-anchor]");
  if (kCalcBtn) kCalcBtn.addEventListener("click", () => { w12CloseKpiCard(false); w12OpenCalcDoc(kCalcBtn.getAttribute("data-calc-anchor")); });
  // Anchor below the whole KPI ribbon so the card never covers the chips
  // it is explaining (hover must be able to move chip to chip).
  const ribbon = w12El("kpi-ribbon");
  if (anchorRect && ribbon) {
    const rr = ribbon.getBoundingClientRect();
    if (anchorRect.top >= rr.top - 2 && anchorRect.bottom <= rr.bottom + 2)
      anchorRect = { left: anchorRect.left, top: rr.top, bottom: rr.bottom };
  }
  w12PlaceCard(el, anchorRect, 360);
  return true;
}

// ---- Shareable URL state ----
function w12PfdParam() {
  const st = w12State();
  // MW-004: intro beats move the PFD for their own narration; the
  // shared URL keeps the pinned view instead of rewriting ?pfd=B to
  // the beat's fit/secA/secC and back.
  let v = (W12.pfdPin && w12IntroActive()) ? W12.pfdPin
    // Focus PFD forces pfdView="fit" live; serialize the split view it
    // will return to, so ?layout=pfd&pfd=B reconstructs both.
    : (st.layoutMode === "pfd" && st.lastSplitView) ? st.lastSplitView
    : (st.pfdView || "secB");
  return v === "secA" ? "A" : v === "secC" ? "C" : v === "fit" ? "fit" : "B";
}
function w12CurrentMode() {
  const c = w12Case();
  if (c && c.id === "S5-04" && window.W9Solver &&
      typeof window.W9Solver.getSolvMode === "function") {
    try { return window.W9Solver.getSolvMode() || W12.mode || "A"; }
    catch (_) { /* fall through */ }
  }
  return W12.mode;
}
function w12SyncUrl() {
  if (!W12.hydrated) return; // never clobber incoming share params
  try {
    const c = w12Case(), st = w12State();
    if (!c || !c.id) return;
    const p = new URLSearchParams();
    p.set("case", c.id);
    p.set("x", w12FmtNum(st.xVal));
    if (c.y) p.set("y", w12FmtNum(st.yVal));
    if (c.slice) p.set("slice", w12FmtNum(st.sliceVal));
    const mode = w12CurrentMode();
    if (mode && (c.id === "S5-04" || W12.mode)) p.set("mode", mode);
    if (c.rowAxis) p.set("row", String(c.rowAxis.activeIdx));
    if (c.colAxis) p.set("col", String(c.colAxis.activeIdx));
    p.set("pfd", w12PfdParam());
    // MW-004: layout mode and Guide drawer open/tab are view state.
    // A Guide deferred behind the intro still serializes as open: it
    // is the view the recipient lands in once the intro hands off.
    if (st.layoutMode && st.layoutMode !== "split")
      p.set("layout", st.layoutMode);
    if (st.guideOpen || W12.deferredGuideTab) p.set("guide", "1");
    const tab = normalizeTab(W12.deferredGuideTab || st.guideTab);
    if (tab !== "guide") p.set("tab", tab);
    if (W12.theme === "dark" || W12.themeInUrl) p.set("theme", W12.theme);
    // MW-004 wave2: pins/contour/slot/modal/selection/playbook, only
    // when non-default so ordinary URLs stay short.
    if (c.tier <= 3 && Array.isArray(st.pins) &&
        st.pins.join(",") !== (c.defaultPins || []).join(","))
      p.set("pins", st.pins.join(","));
    if (c.tier >= 4 && st.contourVar &&
        st.contourVar !== (c.defaultContourVar || "margin"))
      p.set("ctr", st.contourVar);
    if (st.targetSlot) p.set("slot", String(st.targetSlot));
    if (st.modalSlot !== null && st.modalSlot !== undefined)
      p.set("modal", String(st.modalSlot));
    if (st.selectedUnit && st.selectedUnit !== (c.activeUnits || [])[0])
      p.set("unit", st.selectedUnit);
    if (st.selectedStream) p.set("stream", st.selectedStream);
    if (st.playbookOpen && !st.guideOpen) p.set("playbook", "1");
    // Paused/deferred tours serialize at their step, not "off".
    p.set("tour", W12.tourOpen ? String(W12.tourStep + 1) : "off");
    // Preserve onboarding state so shared links open the exact intro step.
    if (w12IntroActive() && window.W15Onboarding && window.W15Onboarding.getCurrentStep) {
      p.set("intro", "1");
      p.set("intro_step", String(window.W15Onboarding.getCurrentStep()));
    } else {
      const incoming = new URLSearchParams(window.location.search);
      if (incoming.get("skip_intro") === "1") p.set("skip_intro", "1");
    }
    const qs = "?" + p.toString();
    if (qs !== window.location.search) {
      window.history.replaceState(null, "",
        window.location.pathname + qs + window.location.hash);
    }
    W12.lastUrl = window.location.href;
  } catch (_) { /* URL sync never breaks the workbench */ }
}
function w12ApplyMode(mode) {
  if (!mode) return;
  W12.mode = mode;
  const btn = document.querySelector(`[data-solv-mode="${mode}"]`);
  if (btn) { btn.click(); return; }
  let tries = 0;
  const tick = () => {
    const b2 = document.querySelector(`[data-solv-mode="${mode}"]`);
    if (b2) { b2.click(); return; }
    if (window.W9Solver && window.W9Solver.setSolvMode) {
      try { window.W9Solver.setSolvMode(mode); } catch (_) {}
      const br = w12Bridge();
      if (br && br.renderAll) br.renderAll();
      return;
    }
    if (++tries < 25) setTimeout(tick, 200);
  };
  tick();
}
function w12HydrateFromUrl() {
  const br = w12Bridge();
  const cases = (typeof window !== "undefined" && window.W9_CASES) || null;
  if (!br || !cases || !cases.length) return false;
  const p = new URLSearchParams(window.location.search);
  const caseId = p.get("case");
  let idx = caseId ? cases.findIndex(c => c.id === caseId) : -1;
  if (idx < 0) idx = Math.min(w12State().caseIdx || 0, cases.length - 1);
  const c = cases[idx];
  const row = parseInt(p.get("row"), 10), col = parseInt(p.get("col"), 10);
  br.selectCase(idx);
  if (c.rowAxis && Number.isFinite(row))
    c.rowAxis.activeIdx = w12Clamp(row, 0, c.rowAxis.stops.length - 1);
  if (c.colAxis && Number.isFinite(col))
    c.colAxis.activeIdx = w12Clamp(col, 0, c.colAxis.stops.length - 1);
  const st = w12State();
  const num = (name, axis, key, sliderId) => {
    const v = parseFloat(p.get(name));
    if (!Number.isFinite(v) || !axis) return;
    st[key] = w12Clamp(v, axis.min, axis.max);
    const s = w12El(sliderId);
    if (s) s.value = st[key];
  };
  num("x", c.x, "xVal", "x-slider");
  num("y", c.y, "yVal", "y-slider");
  num("slice", c.slice, "sliceVal", "slice-slider");
  if (p.get("theme")) {
    W12.themeInUrl = true;
    W12.theme = p.get("theme") === "dark" ? "dark" : "light";
    document.documentElement.dataset.theme = W12.theme;
  }
  const tour = p.get("tour");
  if (tour === "off") W12.tourOpen = false;
  else {
    W12.tourOpen = true;
    const t = parseInt(tour, 10);
    W12.tourStep = Number.isFinite(t) ? Math.max(0, t - 1) : 0;
  }
  W12.tourCaseId = c.id;
  const pfd = (p.get("pfd") || "").toUpperCase();
  const focus = pfd === "A" ? "secA" : pfd === "B" ? "secB"
    : pfd === "C" ? "secC" : pfd === "FIT" ? "fit" : null;
  if (focus) {
    // Pin before applying: tour renders, intro beats and resizes must
    // not rewrite the shared section (MW-004). Applied while still in
    // split layout so it also becomes the Focus-PFD return view.
    W12.pfdPin = focus;
    W12.pfdPinFromIntro = false;
    w12ApplyPfdFocus(focus);
    if (focus !== "fit" && w12State().layoutMode !== "pfd")
      w12State().lastSplitView = focus;
  }
  // MW-004: layout mode, then Guide tab/open. Guide opens last so the
  // tour pauses behind it (one narrator) instead of covering its
  // target; if the intro then boots, W15 defers the Guide and it is
  // restored at hand-off. Absent guide= means closed (the default).
  const layout = (p.get("layout") || "").toLowerCase();
  if (["split", "plots", "pfd"].includes(layout) &&
      layout !== w12State().layoutMode) {
    const layoutBtn = document.querySelector(
      `[data-layout="${layout}"]`);
    if (layoutBtn) layoutBtn.click();
  }
  if (p.get("tab")) {
    const tab = normalizeTab(p.get("tab"));
    if (br.setGuideTab) br.setGuideTab(tab);
    else w12State().guideTab = tab;
  }
  // MW-004 wave2 hydrate (after selectCase reset, validated, direct
  // assignment — jumpTo* would move PFD/flash/drawer side effects).
  const varIds = new Set(((br.VARIABLES) || []).map(v => v.id));
  const pinsParam = (p.get("pins") || "").split(",").filter(Boolean);
  if (c.tier <= 3 && pinsParam.length === 4 &&
      pinsParam.every(id => varIds.has(id))) {
    w12State().pins = pinsParam;
    if (br.buildPlotSurface) br.buildPlotSurface();
  }
  if (c.tier >= 4 && p.get("ctr") && varIds.has(p.get("ctr"))) {
    w12State().contourVar = p.get("ctr");
    if (br.buildPlotSurface) br.buildPlotSurface();
  }
  const slot = parseInt(p.get("slot"), 10);
  if (Number.isFinite(slot) && slot >= 0 && slot <= 3)
    w12State().targetSlot = slot;
  if (p.get("unit") && br.UNIT_META && br.UNIT_META[p.get("unit")])
    w12State().selectedUnit = p.get("unit");
  if (p.get("stream") && br.STREAM_INDEX_MAP &&
      br.STREAM_INDEX_MAP[p.get("stream")])
    w12State().selectedStream = p.get("stream");
  if (p.get("playbook") === "1" && p.get("guide") !== "1" && br.openDrawer) {
    br.openDrawer("playbook");
    if (W12.tourOpen) W12.tourPausedBy = "drawer";
  }
  if (p.get("guide") === "1" && br.openDrawer) {
    br.openDrawer("guide");
    if (W12.tourOpen) W12.tourPausedBy = "drawer";
  }
  const modal = parseInt(p.get("modal"), 10);
  if (c.tier <= 3 && Number.isFinite(modal) && modal >= 0 && modal <= 3 &&
      br.openExpandModal) br.openExpandModal(modal);
  if (p.get("mode")) w12ApplyMode(p.get("mode").toUpperCase());
  if (br.renderAll) br.renderAll();
  if (br.renderLiveValues) br.renderLiveValues();
  W12.hydrated = true;
  w12SyncUrl();
  return true;
}

// ---- LIFO Escape stack ----
function w12EscWatchers() {
  const st = w12State();
  return [
    ["popout", () => !!W12.popoutUnit, () => w12ClosePopout(true)],
    ["kpi", () => !!W12.kpiKey, () => w12CloseKpiCard(true)],
    // A paused tour is not a visible layer: Escape belongs to the
    // intro/drawer that owns narration, not the tour behind it.
    ["tour", () => W12.tourOpen && W12.ready && !W12.tourPausedBy &&
      !w12IntroActive() && !w12DrawerOpen(), w12CloseTour],
    ["guide", () => !!st.guideOpen,
      () => { const b = w12Bridge(); if (b) b.closeDrawers(true); }],
    ["playbook", () => !!st.playbookOpen,
      () => { const b = w12Bridge(); if (b) b.closeDrawers(); }],
    ["picker", () => { const e = w12El("pfd-picker-backdrop");
        return !!(e && e.classList.contains("open")); },
      () => { const e = w12El("pfd-picker-backdrop");
        if (e) e.dispatchEvent(new MouseEvent("click",
          { bubbles: true })); }],
    ["expand", () => { const e = w12El("expand-modal");
        return !!(e && e.classList.contains("open")); },
      () => { const e = w12El("btn-close-modal"); if (e) e.click(); }],
    ["stops", () => { const e = w12El("stops-modal");
        return !!(e && e.classList.contains("open")); },
      () => { const e = w12El("btn-close-stops"); if (e) e.click(); }]
  ];
}
function w12EscPoll() {
  for (const [id, isOpen] of w12EscWatchers()) {
    let open = false;
    try { open = !!isOpen(); } catch (_) {}
    if (open && !W12.escPrev[id]) {
      W12.escStack = W12.escStack.filter(x => x !== id);
      W12.escStack.push(id);
    } else if (!open) {
      W12.escStack = W12.escStack.filter(x => x !== id);
    }
    W12.escPrev[id] = open;
  }
}
function w12HandleEscape() {
  w12EscPoll();
  const watchers = Object.fromEntries(
    w12EscWatchers().map(([id, isOpen, close]) => [id, { isOpen, close }]));
  while (W12.escStack.length) {
    const id = W12.escStack[W12.escStack.length - 1];
    const w = watchers[id];
    if (w && w.isOpen()) { w.close(); w12EscPoll(); return true; }
    W12.escStack.pop();
  }
  return false;
}

// ---- Wiring ----
function w12IsTextEntry(t) {
  if (!t) return false;
  if (t.isContentEditable) return true;
  const tag = (t.tagName || "").toLowerCase();
  if (tag === "textarea" || tag === "select") return true;
  if (tag === "input")
    return !["range", "button", "checkbox", "radio"].includes(
      (t.type || "").toLowerCase());
  return false;
}
function w12Init() {
  if (typeof document === "undefined" || W12._inited) return;
  W12._inited = true;
  w12EnsureOverlay();
  relabelVerificationTab();
  // Guide drawer starts closed (W12 supersedes W11 auto-open), unless
  // hydration below reopens it from an explicit ?guide=1.
  const br0 = w12Bridge();
  if (br0 && w12State().guideOpen) br0.closeDrawers();

  // Auto-exit Process Intro on explicit opener click (no dead clicks),
  // and pause the tour synchronously before the drawer opens.
  document.addEventListener("click", (e) => {
    const opener = e.target.closest && e.target.closest(
      "#btn-open-guide, #guide-edge-tab, #btn-breakpoint, " +
      "#btn-open-playbook, #btn-case-label");
    if (!opener) return;
    if (w12IntroActive()) {
      if (W12.tourOpen) w12PauseTour("drawer");
      if (window.W15Onboarding && window.W15Onboarding.finish) {
        window.W15Onboarding.finish({ startScenarioTour: false, skipReset: true, nextOwner: "drawer" });
      }
      return;
    }
    if (W12.tourOpen) w12PauseTour("drawer");
  }, true);

  // W15 intro hand-off: defer tour (and an open Guide) at intro start,
  // restore exactly one narrator at intro finish.
  window.addEventListener("w15:intro-start", (e) => {
    const d = (e && e.detail) || {};
    if (d.guideOpen) W12.deferredGuideTab = normalizeTab(d.guideTab);
    if (!W12.pfdPin) {
      W12.pfdPin = w12State().pfdView || "secB";
      W12.pfdPinFromIntro = true;
    }
    if (W12.tourOpen) w12PauseTour("intro");
    w12SyncUrl();
  });
  window.addEventListener("w15:intro-finish", (e) => {
    const nextOwner = (e && e.detail && e.detail.nextOwner) || null;
    if (nextOwner === "drawer") {
      W12.deferredGuideTab = null;
      if (W12.pfdPinFromIntro) { W12.pfdPin = null; W12.pfdPinFromIntro = false; }
      if (W12.tourOpen) w12PauseTour("drawer");
      w12SyncUrl();
      return;
    }
    if (W12.deferredGuideTab) {
      const tab = W12.deferredGuideTab;
      W12.deferredGuideTab = null;
      if (W12.pfdPin) w12ApplyPfdFocus(W12.pfdPin);
      if (W12.pfdPinFromIntro) {
        W12.pfdPin = null; W12.pfdPinFromIntro = false;
      }
      const br = w12Bridge();
      if (br && br.setGuideTab) br.setGuideTab(tab);
      if (br && br.openDrawer) br.openDrawer("guide");
      if (W12.tourOpen) w12PauseTour("drawer");
      w12SyncUrl();
      return;
    }
    w12ReconcileNarrator();
    w12SyncUrl();
  });

  const tourBtn = w12El("btn-tour");
  if (tourBtn) tourBtn.addEventListener("click", () => {
    if (w12IntroActive()) {
      if (window.W15Onboarding && window.W15Onboarding.finish) {
        window.W15Onboarding.finish({ startScenarioTour: false, skipReset: true, nextOwner: "tour" });
      }
      w12OpenTour();
      return;
    }
    if (W12.tourOpen && (W12.tourPausedBy === "drawer" || w12DrawerOpen())) {
      const br = w12Bridge();
      if (br && br.closeDrawers) br.closeDrawers();
      w12ResumeTour();
      return;
    }
    if (W12.tourOpen) w12CloseTour(); else w12OpenTour();
  });
  w12SyncTourBtn();
  document.addEventListener("w13:start-tour", (e) => {
    w12StartTourForCase(e && e.detail && e.detail.caseId);
  });
  // W13: KPI hover is suppressed while a slider is being dragged.
  document.addEventListener("pointerdown", (e) => {
    const t = e.target;
    if (t && t.closest && t.closest('input[type="range"]')) {
      W12.sliderDown = true;
      clearTimeout(W12.kpiHoverTimer);
      if (W12.kpiKey && !W12.kpiPinned) w12CloseKpiCard();
    }
  }, true);
  const sliderUp = () => { W12.sliderDown = false; };
  window.addEventListener("pointerup", sliderUp, true);
  window.addEventListener("pointercancel", sliderUp, true);

  // Pointer-only sliders + tour arrows + LIFO Escape (capture phase).
  window.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      if (w12HandleEscape()) { e.preventDefault(); e.stopPropagation(); }
      return;
    }
    const t = e.target;
    const isRange = t && (t.tagName || "").toLowerCase() === "input" &&
      (t.type || "").toLowerCase() === "range";
    if (isRange && ["ArrowUp", "ArrowDown", "Home", "End",
        "PageUp", "PageDown"].includes(e.key)) {
      e.preventDefault(); // sliders are pointer-only
      return;
    }
    if ((e.key === "ArrowLeft" || e.key === "ArrowRight") &&
        !w12IsTextEntry(t) && !e.metaKey && !e.ctrlKey && !e.altKey) {
      // MW-001: during the intro, arrows belong to the beats alone;
      // do not also step the deferred tour behind them.
      if (w12IntroActive()) return;
      e.preventDefault(); // arrows step the tour, never the sliders
      if (W12.tourOpen && !W12.tourPausedBy && !w12DrawerOpen())
        w12SetTourStep(W12.tourStep + (e.key === "ArrowRight" ? 1 : -1));
    }
  }, true);

  // Unit pop-out: any PFD unit click (focus, panoramic, folded, mini).
  // W13: re-clicking the same unit toggles its pop-out closed.
  document.addEventListener("click", (e) => {
    const unitEl = e.target.closest &&
      e.target.closest(".pfd-unit[data-unit]");
    if (unitEl) {
      if (W12.popoutUnit === unitEl.dataset.unit) w12ClosePopout(true);
      else w12OpenUnitPopout(unitEl.dataset.unit,
        unitEl.getBoundingClientRect(), unitEl);
      return;
    }
    // Stream hit-paths overlay some unit centres (e.g. T-402): a click
    // inside a visible unit bounds still opens its textbook pop-out.
    if (e.target.closest && e.target.closest(".pfd-stream-hit")) {
      let best = null, bestArea = Infinity;
      document.querySelectorAll(".pfd-unit[data-unit]").forEach(el => {
        const r = el.getBoundingClientRect();
        const area = r.width * r.height;
        if (area > 600 && e.clientX >= r.left && e.clientX <= r.right &&
            e.clientY >= r.top && e.clientY <= r.bottom &&
            area < bestArea) { best = el; bestArea = area; }
      });
      if (best) {
        if (W12.popoutUnit === best.dataset.unit) w12ClosePopout(true);
        else w12OpenUnitPopout(best.dataset.unit,
          best.getBoundingClientRect(), best);
        return;
      }
    }
    if (window._wbSuppressChipClickUntil && Date.now() < window._wbSuppressChipClickUntil) return;
    if (e.target.closest && e.target.closest("[data-sweep-trigger]")) return;
    const chip = e.target.closest &&
      e.target.closest(".kpi-chip[data-var-id]");
    if (chip) {
      const key = w12KpiKeyFor(chip.dataset.varId);
      if (key && W12.kpiKey === key && W12.kpiPinned) {
        // W13: re-clicking the pinned KPI toggles it closed; suppress
        // hover-reopen until the pointer leaves this chip.
        W12.kpiHoverSuppressKey = key;
        w12CloseKpiCard(true);
      } else if (key) {
        W12.kpiHoverSuppressKey = null;
        clearTimeout(W12.kpiHoverTimer);
        w12OpenKpiCard(key, chip.getBoundingClientRect(), true, chip);
      }
      return;
    }
    // R3-2: clicking anywhere outside a non-blocking pop-up dismisses it.
    if (W12.popoutUnit && !(e.target.closest && e.target.closest("#w12-popout"))) {
      w12ClosePopout(false);
    }
    if (W12.kpiKey && !(e.target.closest && e.target.closest("#w12-kpi-card"))) {
      w12CloseKpiCard(false);
    }
  });
  // KPI hover card (unpinned follows hover; pinned stays).
  // W13: opens after 480ms dwell, 220ms close grace, suppressed while
  // dragging a slider or while the tour / unit pop-out is open.
  document.addEventListener("mouseover", (e) => {
    const chip = e.target.closest &&
      e.target.closest(".kpi-chip[data-var-id]");
    if (chip) {
      const key = w12KpiKeyFor(chip.dataset.varId);
      clearTimeout(W12.kpiCloseTimer);
      if (!key || key === W12.kpiHoverSuppressKey) return;
      if (W12.kpiKey === key) return; // already showing this KPI
      if (w12KpiHoverSuppressed()) {
        clearTimeout(W12.kpiHoverTimer);
        return;
      }
      clearTimeout(W12.kpiHoverTimer);
      const rect = chip.getBoundingClientRect();
      W12.kpiHoverTimer = setTimeout(() => {
        if (!w12KpiHoverSuppressed() &&
            key !== W12.kpiHoverSuppressKey)
          w12OpenKpiCard(key, rect, false);
      }, 480);
      return;
    }
    if (e.target.closest && e.target.closest("#w12-kpi-card")) {
      clearTimeout(W12.kpiCloseTimer);
      return;
    }
    W12.kpiHoverSuppressKey = null;
    clearTimeout(W12.kpiHoverTimer);
    if (W12.kpiKey && !W12.kpiPinned) {
      clearTimeout(W12.kpiCloseTimer);
      W12.kpiCloseTimer = setTimeout(() => {
        if (W12.kpiKey && !W12.kpiPinned) w12CloseKpiCard();
      }, 220);
    }
  });
  window.addEventListener("resize", () => {
    if (W12.tourOpen && W12.ready) w12RenderTour();
  });

  // Hydrate once bridge + cases exist; then keep URL live by polling
  // (state changes arrive via many existing paths).
  let tries = 0;
  const hydrateTick = () => {
    if (w12HydrateFromUrl()) { if (W12.ready) w12RenderTour(); return; }
    if (++tries < 50) setTimeout(hydrateTick, 100);
  };
  hydrateTick();
  let lastCaseId = null;
  setInterval(() => {
    w12EscPoll();
    const c = w12Case();
    // Intro preview beats switch cases (S1-01 -> S5-04 -> S1-01); that
    // must not reset a tour deferred behind the intro (MW-001/MW-002).
    if (c && lastCaseId && c.id !== lastCaseId && W12.ready &&
        !w12IntroActive()) {
      W12.tourStep = 0;
      W12.tourCaseId = null; // w12RenderTour resets per-case surfaces
      W12.pfdPin = null; W12.pfdPinFromIntro = false;
      w12RenderTour();
    }
    if (c) lastCaseId = c.id;
    // Backstop for every opener/closer path, and placement retry for
    // a step whose target was hidden when it was reached (MW-002).
    w12ReconcileNarrator();
    const bubble = w12El("w12-bubble");
    if (W12.ready && W12.tourOpen && !W12.tourPausedBy &&
        bubble && bubble.hidden)
      w12RenderTour();
    w12SyncTourBtn();
    w12SyncCaseTourButtons();
    w12SyncUnitActive();
    w12SyncUrl();
  }, 300);

  // Load encyclopedia + canonical essay prose.
  const encUrl = new URL("./data/encyclopedia-v4.json", import.meta.url);
  const guidesUrl = new URL("./content/scenario-guides.json",
    import.meta.url);
  Promise.all([
    fetch(encUrl).then(r => r.ok ? r.json() : null).catch(() => null),
    fetch(guidesUrl).then(r => r.ok ? r.json() : null).catch(() => null)
  ]).then(([enc, guides]) => {
    W12.enc = enc;
    W12.guides = guides;
    W12.ready = !!enc;
    if (typeof window !== "undefined") {
      window.__W12_READY = W12.ready;
      window.__W12_GET_ACTIVE_STEP = () => {
    const c = w12Case();
    if (!c) return null;
    const steps = w12Steps(c.id);
    if (!steps.length) return null;
    return steps[w12Clamp(W12.tourStep, 0, steps.length - 1)] || null;
  };
  window.W12 = {
        counts: () => ({
          units: W12.enc ? Object.keys(W12.enc.units || {}).length : 0,
          kpis: W12.enc ? Object.keys(W12.enc.kpis || {}).length : 0,
          cases: W12.enc
            ? Object.keys(W12.enc.scenarioBubbles || {}).length : 0,
          steps: W12.enc ? Object.values(W12.enc.scenarioBubbles || {})
            .reduce((a, v) => a + (v.steps || []).length, 0) : 0
        }),
        state: () => ({
          tourOpen: W12.tourOpen, tourStep: W12.tourStep,
          tourPausedBy: W12.tourPausedBy,
          deferredGuideTab: W12.deferredGuideTab, pfdPin: W12.pfdPin,
          tourCaseId: W12.tourCaseId, popoutUnit: W12.popoutUnit,
          kpiKey: W12.kpiKey, kpiPinned: W12.kpiPinned,
          theme: W12.theme, mode: w12CurrentMode(),
          escStack: [...W12.escStack], lastCopiedUrl: W12.lastCopiedUrl
        }),
        setTourStep: w12SetTourStep, openTour: w12OpenTour,
        startTourForCase: w12StartTourForCase,
        pauseTour: w12PauseTour, resumeTour: w12ResumeTour,
        closeTour: w12CloseTour, openUnit: (uid) =>
          w12OpenUnitPopout(uid, null),
        openKpi: (key) => w12OpenKpiCard(key, null, true),
        closePopout: w12ClosePopout, closeKpi: w12CloseKpiCard,
        syncUrl: w12SyncUrl, syncTourBtn: w12SyncTourBtn, sectionText: w12GuideSectionText
      };
    }
    if (window.W9Bridge && window.W9Bridge.setFeasibleEngine) {
      window.W9Bridge.setFeasibleEngine({ computeFeasibleTable, solveTargetState, LIMIT_PRESETS });
    }
    w12SyncCaseTourButtons();
    w12SyncTourBtn();
    const br = w12Bridge();
    if (br && w12State().guideOpen && br.renderGuideContent)
      br.renderGuideContent();
    if (W12.hydrated) w12RenderTour();
    else {
      let t2 = 0;
      const wait = () => {
        if (W12.hydrated) { w12RenderTour(); return; }
        if (++t2 < 50) setTimeout(wait, 100);
      };
      wait();
    }
  });
}
if (typeof window !== "undefined" && typeof document !== "undefined") {
  if (document.readyState === "loading")
    document.addEventListener("DOMContentLoaded", w12Init);
  else w12Init();
}

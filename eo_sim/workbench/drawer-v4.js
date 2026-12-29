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

function guideTabHtml(ctx, caseObj, tb) {
  const chapter = caseObj.chapter ||
    (caseObj.tier ? `Chapter ${caseObj.tier}` : "");
  const dimBadge = caseObj.dimBadge || caseObj.dimLabel || "";
  const meta = [chapter, dimBadge, caseObj.navLabel].filter(Boolean).join(" · ");
  const domino = (tb.dominoChain || []).map(step => `
    <div style="margin:8px 0">
      <button type="button" style="${CHIP}" data-domino-unit="${esc(step.unitId)}"${
        step.streamSid ? ` data-domino-stream="${esc(step.streamSid)}"` : ""
      } title="Highlight ${esc(step.unitId)}${step.streamSid ? " / " + esc(step.streamSid) : ""} on the PFD">${
        esc(step.step)}. ${esc(step.unitId)}${step.streamSid ? " · " + esc(step.streamSid) : ""}</button>
      <span>${esc(step.mechanism)}</span>
    </div>`).join("");
  const tradeoffs = (tb.operatingTradeoffs || [])
    .map(t => `<li style="margin:6px 0">${esc(t)}</li>`).join("");
  const check = tb.studentCheckQuestion || {};
  return `
    ${meta ? `<p style="color:var(--ink-muted,#64748b);font-size:12px;margin:0 0 6px">${esc(meta)}</p>` : ""}
    <h2 style="margin:2px 0 8px">${esc(caseObj.id)} · ${esc(caseObj.title || "")}</h2>
    <div style="${CARD}">
      <strong>Learning objective</strong>
      <p class="reader-lead" style="margin:6px 0 0">${esc(tb.learningObjective)}</p>
    </div>
    <div class="reader-section">
      <h3>Process narrative</h3>
      ${paragraphs(tb.processNarrative)}
    </div>
    <div class="reader-section">
      <h3>Domino chain — click a chip to focus the PFD</h3>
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
  const rows = KPI_DEFS.map(rawDef => {
    const def = displayDef(caseObj, rawDef);
    const base = evalKpi(ctx, def, baseOverrides);
    const live = evalKpi(ctx, def, null);
    const status = kpiStatus(ctx, def, live, caseObj);
    return `<tr>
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
    <div class="reader-section">
      <h3>Plant responses — Base / Live / Δ vs IOW &amp; SOL</h3>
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
  ["Reforming", "SMR + ATR syngas generation; steam-to-carbon ratio guards against coking (S/C SOL 2.40) and sets the stoichiometric number SN ≈ 2.05 into the loop."],
  ["Synthesis kinetics", "Bussche–Froment Cu/ZnO/Al2O3 kinetics for CO and CO2 hydrogenation in R-403, equilibrium-limited at high drum temperature; hot spot, not drum gauge, drives sintering."],
  ["Flash / loop balance", "PR/SRK fugacity flash in V-402 splits crude methanol from recycle gas; loop inerts follow the 1/φ purge hyperbola and dilute reactant partial pressures."],
  ["Refining", "NRTL MESH column T-402 with Fair jet-flood hydraulics; reflux ratio trades E-411 steam against distillate water and flood margin."],
  ["Compression", "C-404 recycle compressor on its head–flow curve with API 617 surge margin (IOW 12%, SOL 10%)."],
  ["Economics", "Operating margin = methanol revenue + CO2 credits − feed/fuel gas − steam, power and purge losses, at 8,400 hr/yr."]
];

function modelTabHtml(ctx, caseObj, tb) {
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
    : `<tr><td style="${TDL}" colspan="2">Solver loading — live EO statistics appear with the first kernel result.</td></tr>`;
  const equations = (tb.governingEquations || []).map(eq => `
      <div style="margin:8px 0">
        <strong>${esc(eq.name)}</strong>
        <div class="eq-callout mono" style="margin:4px 0;font-size:11px;white-space:pre-wrap">${esc(plainFormula(eq.formula))}</div>
        ${eq.note ? `<p style="font-size:12px;color:var(--ink-muted,#64748b);margin:2px 0">${esc(eq.note)}</p>` : ""}
      </div>`).join("");
  const physics = PHYSICS_SUMMARY.map(([name, text]) =>
    `<li style="margin:6px 0"><strong>${esc(name)}:</strong> ${esc(text)}</li>`).join("");
  return `
    <h2 style="margin:2px 0 8px">Model · ${esc(caseObj.id)}</h2>
    <div class="reader-section">
      <h3>Live equation-oriented solver</h3>
      <table style="${TABLE}"><tbody>${statsRows}</tbody></table>
      <p style="font-size:12px;color:var(--ink-muted,#64748b)">All 31 units and 46 streams are solved simultaneously; the fixed specifications exactly close the degrees of freedom (DOF = 0 in rating mode, spec swaps re-close it by freeing a different variable).</p>
    </div>
    <div class="reader-section">
      <h3>Governing equations for this case</h3>
      ${equations || "<p>No case equations recorded.</p>"}
    </div>
    <div class="reader-section">
      <h3>Plant physics in the kernel</h3>
      <ul style="margin:6px 0;padding-left:18px">${physics}</ul>
    </div>`;
}

function normalizeTab(raw) {
  const t = String(raw || "guide").toLowerCase();
  if (t === "metric" || t === "metrics") return "metrics";
  if (t === "system" || t === "model") return "model";
  if (t === "flip" || t === "breakpoint" || t === "breakpoints") return "breakpoints";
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
    : guideTabHtml(ctx, caseObj, tb);

  if (typeof body.querySelectorAll === "function") {
    body.querySelectorAll("[data-domino-unit]").forEach(btn => {
      btn.addEventListener("click", () => {
        const unitId = btn.dataset.dominoUnit;
        const sid = btn.dataset.dominoStream;
        try {
          if (typeof bridge.jumpToUnit === "function") bridge.jumpToUnit(unitId);
          else if (typeof bridge.selectUnit === "function") bridge.selectUnit(unitId);
          if (sid && typeof bridge.jumpToStream === "function") bridge.jumpToStream(sid);
        } catch (_) { /* PFD focus is best-effort; never break the drawer */ }
      });
    });
    body.querySelectorAll("[data-w9-jump-breakpoint]").forEach(btn => {
      btn.addEventListener("click", () => {
        try {
          if (typeof bridge.jumpBreakpoint === "function") bridge.jumpBreakpoint();
          else if (typeof bridge.jumpToBreakpoint === "function") bridge.jumpToBreakpoint();
          else if (typeof document.dispatchEvent === "function" &&
                   typeof CustomEvent === "function") {
            document.dispatchEvent(new CustomEvent("wb:jump-breakpoint"));
          }
        } catch (_) {}
      });
    });
    body.querySelectorAll("[data-w9-reset-base]").forEach(btn => {
      btn.addEventListener("click", () => {
        try {
          if (typeof bridge.resetBase === "function") bridge.resetBase();
          else if (typeof bridge.reset === "function") bridge.reset();
          else if (typeof document.dispatchEvent === "function" &&
                   typeof CustomEvent === "function") {
            document.dispatchEvent(new CustomEvent("wb:reset-base"));
          }
        } catch (_) {}
      });
    });
  }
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

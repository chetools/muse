// W9 Track C: CaseTextbook data for all 20 Capstone Playbook cases.
//
// Pure builder: buildTextbook(scenarios, guides) -> { caseId: CaseTextbook }
// where CaseTextbook = {
//   learningObjective, processNarrative,
//   dominoChain: [{ step, unitId, streamSid?, mechanism }],
//   governingEquations: [{ name, formula, note }],
//   operatingTradeoffs: [string],
//   studentCheckQuestion: { prompt, answer }
// }
// All text is derived from the repo's own case data (data/scenarios.js:
// story / flip / deep / activeUnits / activeStreams) and textbook guides
// (content/scenario-guides.json: curiosityHook, stakesTeaser,
// commercialRelevance, whyTheseVariables, commercialFlipDeepDive,
// equations, practitionerTrap). Nothing is invented per case: when a guide
// field is missing the builder falls back to the case story/flip/deep text.
//
// Stored text keeps only <sub>/<sup>/<i> inline markup (attributes dropped);
// every other tag is stripped and HTML entities are decoded, so the drawer
// can escape-then-restore those three tags safely. Equation formulae keep
// their $$...$$ LaTeX so KaTeX (already loaded by the page) can typeset
// them, and they stay readable as plain text if it does not run.
//
// Browser bootstrap (bottom): fetches the guides JSON, builds the textbook,
// publishes window.W9_TEXTBOOK and asks the bridge to re-render the guide
// drawer. Guarded so importing this module in Node has no side effects
// beyond the static SCENARIOS import.
import { SCENARIOS } from "./scenarios.js";

export const UNIT_IDS = [
  "C-401", "E-401", "R-401", "C-402", "R-402", "E-402", "V-401", "MX-401",
  "C-403", "E-405", "MX-402", "E-403A", "R-403", "E-403B", "E-407", "V-402",
  "SP-401", "C-404", "VLV-401", "T-401", "E-408", "V-403", "P-401", "E-409",
  "T-402", "E-410", "V-404", "P-402", "E-404", "E-411", "P-403"
];
const UNIT_SET = new Set(UNIT_IDS);
const STREAM_RE = /^s(0[1-9]|[1-3][0-9]|4[0-6])$/;

const ENTITIES = {
  amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ",
  minus: "−", ndash: "–", mdash: "—", hellip: "…",
  phi: "φ", Delta: "Δ", delta: "δ", alpha: "α", beta: "β",
  times: "×", middot: "·", deg: "°", le: "≤", ge: "≥", ne: "≠",
  approx: "≈", rarr: "→", infin: "∞", sup2: "²", sup3: "³"
};

export function decodeEntities(text) {
  return String(text == null ? "" : text)
    .replace(/&#(\d+);/g, (_, n) => {
      const code = Number(n);
      return code > 0 && code < 0x110000 ? String.fromCodePoint(code) : "";
    })
    .replace(/&#x([0-9a-fA-F]+);/g, (_, n) => {
      const code = parseInt(n, 16);
      return code > 0 && code < 0x110000 ? String.fromCodePoint(code) : "";
    })
    .replace(/&([A-Za-z][A-Za-z0-9]+);/g, (m, name) =>
      Object.prototype.hasOwnProperty.call(ENTITIES, name) ? ENTITIES[name] : m);
}

// Strip every tag except <sub>/<sup>/<i> (attributes dropped), decode
// entities, collapse whitespace. Paragraph breaks (\n\n) are preserved
// when the caller joins blocks before cleaning each block separately.
export function cleanText(html) {
  const kept = String(html == null ? "" : html)
    .replace(/<\s*br\s*\/?\s*>/gi, " ")
    .replace(/<(\/?)(sub|sup|i)(?:\s[^>]*)?>/gi, "<$1$2>")
    .replace(/<\/?[a-zA-Z][^>]*>/g, "");  // tags only; bare < > operators survive
  return decodeEntities(kept).replace(/[ \t\r\n]+/g, " ").trim();
}

function asArray(value) {
  if (Array.isArray(value)) return value.filter(v => v != null && String(v).trim() !== "");
  if (value == null || String(value).trim() === "") return [];
  return [value];
}

function sentences(text) {
  // Protect decimal points (0.562, $7.06) so they are not sentence breaks.
  const plain = cleanText(text).replace(/<\/?(?:sub|sup|i)>/gi, "")
    .replace(/(\d)\.(\d)/g, "$1\u0001$2");
  const parts = plain.match(/[^.!?]+[.!?]+["')\]]*\s*/g) || (plain ? [plain] : []);
  return parts.map(s => s.replace(/\u0001/g, ".").trim())
    .filter(s => s.length > 25);
}

function firstSentence(text) {
  const list = sentences(text);
  return list.length ? list[0] : cleanText(text);
}

// Guide equations arrive as HTML strings:
//   <strong>Name:</strong> $$formula$$ <span class="eq-symbols">note</span>
// Normalize to { name, formula, note } strings.
export function normalizeEquation(raw, index) {
  if (raw && typeof raw === "object") {
    const name = cleanText(raw.name || raw.title || `Equation ${index + 1}`);
    const formula = cleanText(raw.formula || raw.eq || raw.text || "");
    const note = cleanText(raw.note || raw.symbols || raw.desc || "");
    return formula ? { name: name.replace(/:$/, ""), formula, note } : null;
  }
  let html = String(raw == null ? "" : raw);
  let name = "";
  let note = "";
  const strong = html.match(/<strong[^>]*>([\s\S]*?)<\/strong>/i);
  if (strong) {
    name = cleanText(strong[1]).replace(/:$/, "");
    html = html.replace(strong[0], " ");
  }
  const symbols = html.match(/<span[^>]*class="[^"]*eq-symbols[^"]*"[^>]*>([\s\S]*?)<\/span>/i);
  if (symbols) {
    note = cleanText(symbols[1]);
    html = html.replace(symbols[0], " ");
  }
  const formula = cleanText(html);
  if (!formula) return null;
  return { name: name || `Governing relation ${index + 1}`, formula, note };
}

function equationsFor(sc, guide) {
  const out = [];
  asArray(guide && guide.equations).forEach((raw, i) => {
    const eq = normalizeEquation(raw, i);
    if (eq) out.push(eq);
  });
  if (!out.length) {
    // Deep-dive entries that state a relation (contain '=') are the next
    // case-specific source before any generic fallback.
    asArray(sc.deep).forEach((d, i) => {
      const p = d && (d.p || d.text || d.body);
      if (p && String(p).includes("=")) {
        out.push({
          name: cleanText((d && (d.h || d.heading)) || `Case relation ${i + 1}`),
          formula: cleanText(p),
          note: ""
        });
      }
    });
  }
  return out;
}

// Units for the domino chain: the case's activeUnits first (max 5), then
// any other plant unit the case text itself names, in mention order.
function dominoUnits(sc, guide) {
  const units = [];
  const push = id => {
    if (UNIT_SET.has(id) && !units.includes(id) && units.length < 5) units.push(id);
  };
  asArray(sc.activeUnits).forEach(push);
  if (units.length < 5) {
    const haystack = [
      sc.story, sc.flip,
      ...asArray(sc.deep).map(d => `${(d && d.h) || ""} ${(d && d.p) || ""}`),
      guide && guide.practitionerTrap,
      ...asArray(guide && guide.commercialFlipDeepDive)
    ].join(" ");
    const mentions = haystack.match(/\b(?:MX|SP|VLV|[CEPRTV])-\d{3}[AB]?\b/g) || [];
    mentions.forEach(push);
  }
  return units;
}

// Case-specific mechanism sentences, most specific source first: deep-dive
// entries (heading + paragraph), flip deep-dive sentences, story, flip.
function mechanismPool(sc, guide) {
  const pool = [];
  const add = text => {
    const t = cleanText(text);
    if (t && !pool.includes(t)) pool.push(t);
  };
  asArray(sc.deep).forEach(d => {
    if (!d) return;
    const h = cleanText(d.h || d.heading || "");
    const p = cleanText(d.p || d.text || d.body || "");
    if (p) add(h ? `${h}: ${p}` : p);
  });
  asArray(guide && guide.commercialFlipDeepDive).forEach(p =>
    sentences(p).forEach(add));
  sentences(sc.story).forEach(add);
  sentences(sc.flip).forEach(add);
  asArray(guide && guide.whyTheseVariables).forEach(p =>
    sentences(p).forEach(add));
  return pool;
}

function buildCase(sc, guide, stats) {
  const g = guide || {};
  const story = cleanText(sc.story || "");
  const flip = cleanText(sc.flip || "");

  const learningObjective =
    (typeof g.learningObjective === "string" && g.learningObjective.trim()
      ? g.learningObjective : "") ||
    cleanText(g.curiosityHook || "") ||
    cleanText(g.stakesTeaser || "") ||
    firstSentence(story) ||
    cleanText(sc.title || sc.id || "");

  const narrativeBlocks = [
    story,
    ...asArray(g.whyTheseVariables).map(cleanText),
    ...asArray(g.commercialRelevance).map(cleanText)
  ].filter(Boolean);
  const processNarrative =
    (typeof g.processNarrative === "string" && g.processNarrative.trim()
      ? g.processNarrative
      : narrativeBlocks.length ? narrativeBlocks.join("\n\n") : flip);

  const units = dominoUnits(sc, g);
  const streams = asArray(sc.activeStreams).filter(s => STREAM_RE.test(String(s)));
  const pool = mechanismPool(sc, g);
  // Rewritten guide domino chain verbatim (all steps, never truncated).
  const guideDomino = Array.isArray(g.dominoChain) && g.dominoChain.length &&
    g.dominoChain.every(s => s && s.unitId && s.mechanism)
    ? g.dominoChain.map((s, i) => ({
        step: Number(s.step) || i + 1,
        unitId: String(s.unitId),
        ...(s.streamSid !== undefined ? { streamSid: s.streamSid === null ? null : String(s.streamSid) } : {}),
        mechanism: String(s.mechanism)
      }))
    : null;
  const dominoChain = guideDomino || units.map((unitId, i) => {
    const step = {
      step: i + 1,
      unitId,
      mechanism: pool[i] || pool[pool.length - 1] || story || flip
    };
    if (streams[i]) step.streamSid = String(streams[i]);
    return step;
  });

  let governingEquations = equationsFor(sc, g);
  if (!governingEquations.length) {
    stats.fallbackEquations += 1;
    governingEquations = [{
      name: "Equation-oriented plant balance",
      formula: "$$F_{\\mathrm{out}} - F_{\\mathrm{in}} + \\sum \\nu_i r_i V = 0$$",
      note: "Steady-state molar balance solved simultaneously with the energy balance and phase-equilibrium relations across all 46 streams."
    }];
  }

  const tradeoffs = asArray(g.operatingTradeoffs)
    .map(t => String(t)).filter(t => t.trim());
  const addTradeoff = text => {
    const t = cleanText(text);
    if (t && !tradeoffs.includes(t)) tradeoffs.push(t);
  };
  if (!tradeoffs.length) {
    addTradeoff(flip);
    addTradeoff(g.practitionerTrap || "");
  }
  const deepDive = asArray(g.commercialFlipDeepDive);
  if (!asArray(g.operatingTradeoffs).length && deepDive.length) {
    addTradeoff(firstSentence(deepDive[0]));
  }
  if (!tradeoffs.length && story) addTradeoff(story);

  const breakpoint = sc.breakpoint || {};
  const prompt = breakpoint.headline
    ? `Predict before you jump: ${cleanText(breakpoint.headline)} Which response moves first, which limit binds, and what happens to Plant Operating Margin?`
    : `Predict before you sweep: in "${cleanText(sc.title || sc.id)}", which response moves first as you push past the breakpoint, which limit binds, and what happens to Plant Operating Margin?`;
  const studentCheckQuestion =
    g.checkYourself && g.checkYourself.prompt && g.checkYourself.answer
      ? { prompt: String(g.checkYourself.prompt),
          answer: String(g.checkYourself.answer) }
      : { prompt, answer: flip || cleanText(g.stakesTeaser || "") || story };

  return {
    learningObjective,
    processNarrative,
    dominoChain,
    governingEquations,
    operatingTradeoffs: tradeoffs,
    studentCheckQuestion
  };
}

// scenarios: array of case objects (repo SCENARIOS or Track B cases carrying
// the same story/flip/deep/activeUnits/activeStreams fields).
// guides: map caseId -> guide object from content/scenario-guides.json
// (may be empty; the builder then derives everything from the cases).
export function buildTextbook(scenarios, guides) {
  const list = Array.isArray(scenarios) ? scenarios : [];
  const guideMap = guides && typeof guides === "object" ? guides : {};
  const stats = { cases: 0, fallbackEquations: 0 };
  const textbook = {};
  for (const sc of list) {
    if (!sc || !sc.id) continue;
    textbook[sc.id] = buildCase(sc, guideMap[sc.id], stats);
    stats.cases += 1;
  }
  Object.defineProperty(textbook, "__stats", {
    value: stats, enumerable: false, writable: false
  });
  buildTextbook.lastStats = stats;
  return textbook;
}
buildTextbook.lastStats = { cases: 0, fallbackEquations: 0 };

export default buildTextbook;

// ---- Browser bootstrap (no-op in Node) ----
if (typeof window !== "undefined" && typeof fetch === "function") {
  const guidesUrl = new URL("../content/scenario-guides.json", import.meta.url);
  fetch(guidesUrl)
    .then(res => (res.ok ? res.json() : {}))
    .catch(() => ({}))
    .then(guides => {
      window.W9_TEXTBOOK = buildTextbook(SCENARIOS, guides || {});
      try {
        if (window.W9Bridge && typeof window.W9Bridge.renderGuideContent === "function") {
          window.W9Bridge.renderGuideContent();
        }
      } catch (_) { /* drawer re-renders on next open; never break the page */ }
    })
    .catch(() => {
      // Last-resort: story-derived textbook so the drawer still renders.
      try { window.W9_TEXTBOOK = buildTextbook(SCENARIOS, {}); } catch (_) {}
    });
}

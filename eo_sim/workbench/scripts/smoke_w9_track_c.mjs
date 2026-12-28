// W9 Track C smoke: CaseTextbook builder + 4-tab drawer renderer.
// Usage (from eo_sim/workbench): node scripts/smoke_w9_track_c.mjs --port 4183
// The port is accepted for the track harness; this smoke is pure Node
// (no server) and finishes well under the 60 s track budget.
import { readFileSync } from "node:fs";
import { SCENARIOS } from "../data/scenarios.js";

const portArg = process.argv.indexOf("--port");
const port = portArg >= 0 ? Number(process.argv[portArg + 1]) : null;

const failures = [];
const check = (cond, label) => { if (!cond) failures.push(label); };

// --- Minimal DOM stub, installed before importing the drawer so its
// browser bootstrap path (window.W9Drawer) is exercised too. ---
function makeEl() {
  return {
    innerHTML: "", textContent: "", dataset: {},
    classList: { toggle() {}, contains: () => false, add() {}, remove() {} },
    setAttribute() {}, getAttribute: () => null,
    addEventListener(type, fn) { (this._listeners ||= {})[type] = fn; },
    querySelectorAll: () => []
  };
}
const els = {
  "guide-body": makeEl(), "guide-header-title": makeEl(),
  "insp-unit-metric": makeEl(), "guide-drawer": makeEl()
};
globalThis.window = globalThis;
globalThis.document = {
  getElementById: id => els[id] || null,
  querySelectorAll: () => [],
  dispatchEvent: () => true
};

const { buildTextbook, UNIT_IDS } = await import("../data/textbook-v4.js");
const drawer = await import("../drawer-v4.js");

const guides = JSON.parse(readFileSync(
  new URL("../content/scenario-guides.json", import.meta.url), "utf8"));
const textbook = buildTextbook(SCENARIOS, guides);
const stats = textbook.__stats || buildTextbook.lastStats;

check(SCENARIOS.length === 20, `scenarios=${SCENARIOS.length}`);
check(Object.keys(textbook).length === 20,
  `textbookCases=${Object.keys(textbook).length}`);

const unitSet = new Set(UNIT_IDS);
check(UNIT_IDS.length === 31, `unitIds=${UNIT_IDS.length}`);
let dominoSteps = 0, equations = 0, tradeoffs = 0, minNarrative = Infinity;
for (const sc of SCENARIOS) {
  const tb = textbook[sc.id];
  check(!!tb, `${sc.id} missing`);
  if (!tb) continue;
  check(tb.learningObjective.trim().length > 10, `${sc.id} learningObjective`);
  check(tb.processNarrative.trim().length > 100, `${sc.id} processNarrative`);
  minNarrative = Math.min(minNarrative, tb.processNarrative.length);
  check(tb.dominoChain.length >= 1 && tb.dominoChain.length <= 5,
    `${sc.id} dominoChain=${tb.dominoChain.length}`);
  tb.dominoChain.forEach((step, i) => {
    dominoSteps += 1;
    check(step.step === i + 1, `${sc.id} domino step order`);
    check(unitSet.has(step.unitId), `${sc.id} domino unit ${step.unitId}`);
    if (step.streamSid) {
      check(/^s(0[1-9]|[1-3][0-9]|4[0-6])$/.test(step.streamSid),
        `${sc.id} domino stream ${step.streamSid}`);
    }
    check(step.mechanism.trim().length > 20, `${sc.id} domino mechanism`);
  });
  check(tb.governingEquations.length >= 1, `${sc.id} equations`);
  tb.governingEquations.forEach(eq => {
    equations += 1;
    check(!!eq.name && !!eq.formula, `${sc.id} equation shape`);
  });
  check(tb.operatingTradeoffs.length >= 1, `${sc.id} tradeoffs`);
  tradeoffs += tb.operatingTradeoffs.length;
  check(tb.studentCheckQuestion.prompt.length > 10 &&
        tb.studentCheckQuestion.answer.length > 10,
    `${sc.id} checkQuestion`);
}

// No placeholder text anywhere in the built data or the two sources.
const textbookJson = JSON.stringify(textbook);
const drawerSrc = readFileSync(new URL("../drawer-v4.js", import.meta.url), "utf8");
const textbookSrc = readFileSync(
  new URL("../data/textbook-v4.js", import.meta.url), "utf8");
for (const bad of ["Container-Aware", "UI-demo", "lorem", "TODO placeholder"]) {
  check(!textbookJson.includes(bad), `textbook contains ${bad}`);
  check(!drawerSrc.includes(bad), `drawer source contains ${bad}`);
  check(!textbookSrc.includes(bad), `textbook source contains ${bad}`);
}

// --- Drawer rendering: all 4 tabs against a fake solver + bridge. ---
globalThis.W9_TEXTBOOK = textbook;
const caseObj = {
  ...SCENARIOS[0],
  chapter: "Chapter 1 · Single-Knob Dominoes",
  dimBadge: SCENARIOS[0].dimLabel,
  breakpoint: {
    label: "Economic breakpoint",
    headline: "Above ~256-260 °C drum temp the hot spot crosses 270 °C.",
    explanation: SCENARIOS[0].flip
  }
};
const VARIABLES = drawer.KPI_DEFS.map(d => ({
  key: d.key, baseVal: 100, liveVal: 110
}));
const evalVar = (v, base) => (base ? v.baseVal : v.liveVal);
const checkLimit = () => "OK";
const calls = [];
const bridge = {
  jumpToUnit: id => calls.push(`unit:${id}`),
  jumpToStream: sid => calls.push(`stream:${sid}`),
  jumpBreakpoint: () => calls.push("jumpBreakpoint"),
  resetBase: () => calls.push("resetBase"),
  renderGuideContent: () => calls.push("renderGuideContent")
};
globalThis.W9Solver = {
  lastResult: {
    converged: true, residualNorm: 1.2e-9, dof: 0,
    totalVars: 776, totalEqns: 662, fixedSpecs: 114, solveMs: 4.2,
    source: "smoke",
    kpis: { margin: 449.4, hotspot: 262, conv: 21, inerts: 14.5, flood: 62,
            h2o: 0.08, steam: 2505, comp: 18.2, surge: 22, purge: 2940 },
    units: { "R-403": { tempC: 250, conversionPct: 21 } },
    streams: {
      s18: { code: "s18", name: "Converter feed", sec: "B", tempC: 220,
             pressureBar: 80, molarFlowKmolHr: 12345, massFlowKgHr: 210000,
             vaporFrac: null,
             composition: { CH4: 0.08, H2O: 0.01, CO: 0.12, CO2: 0.04,
                            H2: 0.66, CH3OH: 0.05, N2: 0.04 } }
    }
  }
};

const state = {
  guideTab: "guide", values: { T_R403: 258 },
  selectedUnit: "R-403", selectedStream: "s18", guideOpen: true
};
const ctx = { case: caseObj, state, VARIABLES, evalVar, checkLimit, bridge };
check(typeof globalThis.W9Drawer?.render === "function", "window.W9Drawer.render");

const tabExpect = {
  guide: ["Learning objective", "Domino chain", "data-domino-unit=\"R-403\"",
          "Operating trade-offs", "Check yourself"],
  breakpoints: ["Breakpoint", "data-w9-jump-breakpoint", "data-w9-reset-base",
                "Base vs Live", "Δ Live − Base"],
  metrics: ["Plant Operating Margin", "Selected stream inspector",
            "n/a (not exported by kernel)", "Composition (mol%)", "CH3OH"],
  model: ["Live equation-oriented solver", "776 / 662 / 114",
          "Governing equations", "Bussche"]
};
for (const [tab, needles] of Object.entries(tabExpect)) {
  state.guideTab = tab;
  const ok = drawer.renderDrawer(ctx);
  check(ok === true, `render ${tab} returned ${ok}`);
  for (const needle of needles) {
    check(els["guide-body"].innerHTML.includes(needle),
      `${tab} missing: ${needle}`);
  }
  check(!els["guide-body"].innerHTML.includes("Container-Aware"),
    `${tab} placeholder`);
}
check(els["guide-header-title"].textContent.startsWith("S1-01 · "),
  "guide header title");

// Domino chip wiring: capture buttons the renderer binds to.
state.guideTab = "guide";
const buttons = [];
els["guide-body"].querySelectorAll = sel => {
  if (sel !== "[data-domino-unit]") return [];
  const btn = makeEl();
  btn.dataset = { dominoUnit: "R-403", dominoStream: "s18" };
  buttons.push(btn);
  return [btn];
};
drawer.renderDrawer(ctx);
check(buttons.length === 1 && typeof buttons[0]._listeners?.click === "function",
  "domino chip listener");
buttons[0]._listeners.click();
check(calls.includes("unit:R-403") && calls.includes("stream:s18"),
  `domino bridge calls: ${calls.join(",")}`);
els["guide-body"].querySelectorAll = () => [];

// Inspector augmentation is idempotent.
check(drawer.augmentInspector(ctx) === true, "augmentInspector");
const inspText = els["insp-unit-metric"].textContent;
check(inspText.includes("s18") && inspText.includes("220.0 °C"),
  `inspector text: ${inspText}`);
drawer.augmentInspector(ctx);
check(els["insp-unit-metric"].textContent === inspText, "augmentInspector idempotent");

// Metrics re-render on selection change only when guide is open on metrics.
state.guideTab = "metrics";
check(drawer.onSelectStream(ctx) === true, "onSelectStream rerender");
state.guideTab = "guide";
check(drawer.onSelectUnit(ctx) === false, "onSelectUnit guide tab no-op");

// Empty case -> false (caller keeps its loading placeholder).
check(drawer.renderDrawer({ case: { id: "S9-99" }, state }) === false,
  "empty case returns false");

const result = {
  ok: failures.length === 0,
  port,
  cases: Object.keys(textbook).length,
  dominoSteps, equations, tradeoffs,
  fallbackEquations: stats.fallbackEquations,
  minNarrativeChars: minNarrative,
  tabsRendered: Object.keys(tabExpect).length,
  failures
};
console.log(JSON.stringify(result));
process.exit(failures.length ? 1 : 0);

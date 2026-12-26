// P25: Grade 10 "Not Just Chemistry" and AI Reality pass.
// Identifiers, defined at first use:
//   R-403 is the methanol converter (unit id converter), defined
//   as the reactor where synthesis gas becomes methanol.
//   T-402 is the refining column, with 60 trays and feed stage 40.
//   s19 is stream 19, R-403 feed. s20 is stream 20, R-403 effluent.
//   s26 is stream 26, purge gas. s27 is stream 27, recycle gas.
//   s42 is stream 42, liquid near the T-402 reboiler zone.
//   s43 is stream 43, refined methanol product.
//   phi is purge fraction (dimensionless), pinned as variable phi.
//   F is molar flow (kmol/h). z is mole fraction (mol/mol).
//   n is component molar flow (kmol/h). Q is heat duty (MW).
//   T_C is temperature (degC). Tk is absolute temperature (K),
//   with Tk equal to T_C plus 273.15.
//   SPECIES order in z and comp arrays is H2, CO, CO2, CH4, N2,
//   O2, H2O, CH3OH, matching js/app.js.
//   A rung is one audience level: 1 Grade 10 and Grade 12 first
//   look, 2 Year 2, 3 Year 4, 4 Professor. Grade 10 framing in
//   this file is gated strictly to Rung 1.
//   OPEX is operating expenditure (USD/h basis in this file).
//   CAPEX is capital expenditure. OPEX and CAPEX are defined
//   here before the Impact lens text uses either term.
//   A case is one deterministic Verify the AI Suggestion entry
//   in AI_CASES. A lens is one named KPI view: SI, Scale, Impact.
// Data-driven design: SCALE_CUES, RUNG1_COPY, AI_CASES,
// TEACHER_PRESETS and GUARDRAILS are plain data tables. A later
// pass changes data only, with no change to rendering code.
// Zero solver edits: this file reads eo:solved state and calls
// window.__eo.setPinned(var_id, value) only, matching
// js/p18_missions.js. Zero new SVG nodes: the spotlight preset
// adds one CSS class to the existing PFD svg element only.
(function () {
  "use strict";
  var SPECIES = ["H2", "CO", "CO2", "CH4", "N2", "O2", "H2O", "CH3OH"];
  var MEOH_MOLAR_MASS_KG_PER_KMOL = 32.04;

  // Guardrail 1: hardware counts only, no anti-chemistry framing.
  // Guardrail 2: Rung 1 gating only, no Rung 2 to 4 framing.
  // Guardrail 3: Impact margin labelled OPEX only, CAPEX excluded.
  // Guardrail 4: AI cases use plant-specific numerical boundaries.
  // Guardrail 5: teacher card capped at 150 words, no slogans.
  // Guardrail 6: one overlay or mission active at a time in
  // Rung 1, max 4 visible KPIs, zero added SVG text nodes.
  var GUARDRAILS = [
    "hardware-counts-only",
    "rung-1-gated",
    "opex-only-margin-disclosure",
    "plant-specific-ai-cases-ci-parity",
    "teacher-card-150-word-cap",
    "mutual-exclusion-and-fold-safety"
  ];

  var SCALE_CUES = [
    { id: "loop-pressure", match: "pressure",
      cue: "Loop pressure near 75 bar, about 35 times car tire pressure." },
    { id: "t402-trays", match: "T-402",
      cue: "T-402 has 60 trays, about a 10-story tower." },
    { id: "r403-core", match: "R-403",
      cue: "R-403 is 1 reactor. The plant around R-403 has 19 separation, heat, and recycle units." }
  ];

  // One short sentence per step, 1-for-1 against P19 step copy.
  var RUNG1_COPY = [
    { step: 1, key: "converter-t",
      text: "In a lab flask, one pass ends the story; in a 2,000 t/day plant, unreacted feed returns through the recycle loop." },
    { step: 2, key: "flash-p",
      text: "In a lab flask, reaction heat escapes to air; in a plant, reaction heat is recovered as steam." },
    { step: 3, key: "purge-phi",
      text: "In a lab flask, vented gas is gone; in a plant, a closed purge lets inert gas build up until conversion falls." },
    { step: 4, key: "separation",
      text: "In a lab flask, a mixed liquid stays mixed; in a plant, a 60-tray column separates methanol from water." }
  ];

  var ASK_BACKWARDS_CUE =
    "Ask Backwards: start from a target product rate, then ask which pin must move.";

  var SOLVER_REALITY_LINE =
    "This page solves 662 equations in 10 ms. Engineers stopped being human calculators decades ago; the real job is deciding trade-offs between safety, cost, and energy.";

  // Teacher and parent card body: 90 words by count,
  // under the 150-word cap in GUARDRAILS entry 5.
  var TEACHER_CARD_TEXT =
    "Software solves the plant equations in milliseconds. Licensed engineers own the decisions around steel, pressure, heat, and safety, plus the trade-offs between cost, energy, and risk. Chemical engineering reaches far beyond oil: semiconductors, batteries, biopharma, clean fuels, food, and water treatment all run on the same conservation laws. Each preset link below opens a 10 to 15 minute classroom activity with zero preparation. Conservation of Mass follows atoms through the recycle loop. Thermochemistry follows reaction heat into steam. Verify AI Against Physics tests a tempting shortcut against solved plant balances.";

  var TEACHER_PRESETS = [
    { label: "Conservation of Mass", href: "?rung=1#overview" },
    { label: "Thermochemistry", href: "?rung=1#overview" },
    { label: "Verify AI Against Physics", href: "?rung=1#overview" }
  ];

  function fmt(v, d) {
    if (v == null || !isFinite(v)) return "pending";
    return Number(v).toLocaleString("en-US", {
      minimumFractionDigits: d, maximumFractionDigits: d });
  }
  function $(sel) { try { return document.querySelector(sel); } catch (e) { return null; } }
  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }
  function getRung() {
    try {
      if (window.ProgressiveUI && window.ProgressiveUI.getRung) {
        var r = Number(window.ProgressiveUI.getRung());
        if (r >= 1 && r <= 4) return r;
      }
    } catch (e) {}
    var body = document.body && document.body.getAttribute("data-rung");
    if (body && Number(body) >= 1 && Number(body) <= 4) return Number(body);
    var q = new URLSearchParams(location.search).get("rung");
    if (q && Number(q) >= 1 && Number(q) <= 4) return Number(q);
    return 1;
  }
  // P27: rung visit tracking and Step indicator sync. A visited
  // rung is one rung value (1 to 4) recorded in sessionStorage
  // under the key p27-rungs-visited, stored as a JSON array.
  function recordRungVisit(rung) {
    var visited = [];
    try {
      var raw = window.sessionStorage.getItem("p27-rungs-visited");
      if (raw) visited = JSON.parse(raw);
      if (!Array.isArray(visited)) visited = [];
      if (visited.indexOf(rung) < 0) visited.push(rung);
      window.sessionStorage.setItem("p27-rungs-visited", JSON.stringify(visited));
    } catch (e) {}
    var count = visited.length;
    document.querySelectorAll("[data-p27-rungs-visited], #p27-rungs-visited").forEach(function (n) {
      n.textContent = String(count);
    });
    var prog = document.getElementById("p23-progress");
    if (prog) prog.textContent = "Rungs visited: " + count + " of 4.";
    return count;
  }
  function syncStepIndicators(rung) {
    if (document.body) document.body.setAttribute("data-p27-step", String(rung));
    document.querySelectorAll("[data-p19-step], [data-p25-step]").forEach(function (n) {
      var step = Number(n.getAttribute("data-p19-step") || n.getAttribute("data-p25-step"));
      var on = step === rung;
      n.classList.toggle("p27-step-active", on);
      if (on) n.setAttribute("aria-current", "step");
      else n.removeAttribute("aria-current");
    });
    return recordRungVisit(rung);
  }
  function solvedState(detail) {
    if (detail) {
      if (detail.state && detail.state.streams) return detail.state;
      if (detail.streams) return detail;
      if (detail.result && detail.result.streams) return detail.result;
    }
    try {
      if (window.__eo && typeof window.__eo.getState === "function") {
        var s = window.__eo.getState(); if (s) return s;
      }
    } catch (e) {}
    return window.__EO_STATE__ || null;
  }
  function streamById(st, id) {
    var list = st && Array.isArray(st.streams) ? st.streams : [];
    for (var i = 0; i < list.length; i++) if (list[i].id === id) return list[i];
    return null;
  }
  function varById(st, id) {
    var list = st && Array.isArray(st.variables) ? st.variables : [];
    for (var i = 0; i < list.length; i++) if (list[i].id === id) return list[i];
    return null;
  }
  function zOf(s, sp) {
    if (!s) return null;
    var idx = SPECIES.indexOf(sp);
    if (Array.isArray(s.z)) { var v = s.z[idx]; return typeof v === "number" ? v : null; }
    if (s.z && typeof s.z[sp] === "number") return s.z[sp];
    return null;
  }
  function nOf(s, sp) {
    if (!s) return null;
    var idx = SPECIES.indexOf(sp);
    if (Array.isArray(s.comp)) { var c = s.comp[idx]; if (typeof c === "number") return c; }
    if (s.comp && typeof s.comp[sp] === "number") return s.comp[sp];
    var z = zOf(s, sp);
    return (z != null && typeof s.F === "number") ? s.F * z : null;
  }
  function carbonFlow(s) {
    if (!s) return null;
    var total = 0, seen = false;
    ["CO", "CO2", "CH4", "CH3OH"].forEach(function (sp) {
      var v = nOf(s, sp); if (v != null) { total += v; seen = true; }
    });
    return seen ? total : null;
  }
  function reboilerMW(st) {
    var v = varById(st, "t402.stage60.V");
    var s42 = streamById(st, "s42");
    if (!v || typeof v.value !== "number" || !s42) return null;
    var x = zOf(s42, "CH3OH");
    if (x == null) return null;
    var dh = x * 35200 + (1 - x) * 40650;
    return v.value * dh * 1.02 / 3.6e6;
  }
  function computeImpact(st) {
    var m = { mwPerTon: null, purgeCarbonLossPct: null, margin: null };
    if (!st) return m;
    var meoh = nOf(streamById(st, "s43"), "CH3OH");
    var q = reboilerMW(st);
    if (q != null && meoh != null && meoh > 0) {
      var tPerH = meoh * MEOH_MOLAR_MASS_KG_PER_KMOL / 1000;
      if (tPerH > 0) m.mwPerTon = q / tPerH;
    }
    var purgeC = carbonFlow(streamById(st, "s26"));
    if (purgeC != null && meoh != null && (purgeC + meoh) > 0) {
      m.purgeCarbonLossPct = purgeC / (purgeC + meoh) * 100;
    }
    // Margin stays pending until price inputs exist in page data.
    // A margin number without a stated price basis is not shown.
    return m;
  }
  function recycleInerts(st) {
    var s27 = streamById(st, "s27");
    var a = zOf(s27, "CH4"), b = zOf(s27, "N2");
    return (a == null || b == null) ? null : a + b;
  }
  function perPassConversion(st) {
    var feed = streamById(st, "s19"), out = streamById(st, "s20");
    if (!feed || !out) return null;
    var cin = (nOf(feed, "CO") || 0) + (nOf(feed, "CO2") || 0);
    var cout = (nOf(out, "CO") || 0) + (nOf(out, "CO2") || 0);
    if (!cin) return null;
    return (cin - cout) / cin;
  }

  var AI_CASES = [
    {
      id: "ai-purge-close", pin: "phi", value: 0,
      title: "Close the purge vent and keep all hydrogen in the loop",
      limit: "Inert ceiling: recycle gas inert mole fraction (CH4 plus N2 in s27) at or below 0.150 mol/mol.",
      evaluate: function (st, base) {
        var inerts = recycleInerts(st), prod = nOf(streamById(st, "s43"), "CH3OH");
        if (inerts == null) return { status: "pending", detail: "Waiting for a solve with recycle gas s27." };
        var breached = inerts > 0.150;
        var fell = (prod != null && base.product != null && prod < base.product * 0.98);
        if (breached || fell) return { status: "limit-hit",
          detail: "Recycle inerts " + fmt(inerts, 3) + " mol/mol against a 0.150 mol/mol ceiling. Inert gas accumulates pass after pass, dilutes reactants, and conversion falls. Conservation of mass sets the limit." };
        return { status: "holding", detail: "Recycle inerts " + fmt(inerts, 3) + " mol/mol, at or below the 0.150 mol/mol ceiling." };
      }
    },
    {
      id: "ai-purity-push", pin: "s43.z.CH3OH", value: 0.9995,
      title: "Push T-402 purity to 99.95% for a cleaner product",
      limit: "Reboiler cliff: T-402 reboiler duty rise above 25% over the pre-run solved value marks the pinch wall.",
      evaluate: function (st, base) {
        var q = reboilerMW(st);
        if (q == null || base.reboiler == null || !base.reboiler) return { status: "pending", detail: "Waiting for a solve with T-402 boilup and s42 composition." };
        var pct = (q - base.reboiler) / base.reboiler * 100;
        if (pct > 25) return { status: "limit-hit",
          detail: "Reboiler duty rose " + fmt(pct, 1) + "%, past the 25% cliff line. The last step in purity sits at the T-402 pinch, and cooling water demand climbs with boilup. Energy balance sets the limit." };
        return { status: "holding", detail: "Reboiler duty change " + fmt(pct, 1) + "% against a 25% cliff line." };
      }
    },
    {
      id: "ai-reactor-heat", pin: "s20.T", value: 593.15,
      title: "Raise R-403 temperature to 320 \u00b0C (593 K) for faster reaction",
      limit: "Rate and equilibrium crossover: per-pass conversion at 320 \u00b0C (593 K) falls below the pre-run solved value once equilibrium caps conversion.",
      evaluate: function (st, base) {
        var conv = perPassConversion(st);
        if (conv == null || base.conversion == null) return { status: "pending", detail: "Waiting for a solve with s19 and s20 carbon flows." };
        if (conv < base.conversion * 0.98) return { status: "limit-hit",
          detail: "Per-pass conversion fell to " + fmt(conv * 100, 1) + "% from " + fmt(base.conversion * 100, 1) + "%. Rate rises with temperature, and equilibrium conversion falls with temperature. Past the crossover, equilibrium sets the limit." };
        return { status: "holding", detail: "Per-pass conversion " + fmt(conv * 100, 1) + "% against a pre-run value of " + fmt(base.conversion * 100, 1) + "%." };
      }
    }
  ];

  var ui = { spotlight: false, activeCase: null, caseBase: null, lastState: null };

  function setSpotlight(on) {
    ui.spotlight = !!on;
    if (ui.spotlight) {
      // Mutual exclusion: clear P23 flow and thermal overlays.
      try {
        if (window.PfdOverlays) {
          if (window.PfdOverlays.state && window.PfdOverlays.state.flow) window.PfdOverlays.setFlow(false);
          if (window.PfdOverlays.state && window.PfdOverlays.state.thermal) window.PfdOverlays.setThermal(false);
        }
      } catch (e) {}
      if (ui.activeCase) ui.activeCase = null;
    }
    document.querySelectorAll("svg.pfd").forEach(function (svg) {
      svg.classList.toggle("p25-spotlight-on", ui.spotlight);
      svg.setAttribute("data-p25-spotlight", ui.spotlight ? "converter" : "off");
    });
    var btn = document.getElementById("p25-spotlight-toggle");
    if (btn) {
      btn.setAttribute("aria-pressed", ui.spotlight ? "true" : "false");
      btn.classList.toggle("is-on", ui.spotlight);
    }
  }

  function extendImpactLens() {
    try {
      var reg = window.P19Wonder && window.P19Wonder.KPI_LENSES;
      if (!reg || !Array.isArray(reg.order)) return false;
      if (reg.order.indexOf("impact") < 0) reg.order.push("impact");
      return reg.order.indexOf("impact") >= 0;
    } catch (e) { return false; }
  }

  function applyCopySwap() {
    var host = document.getElementById("p19-first-shift");
    if (!host) return;
    RUNG1_COPY.forEach(function (entry) {
      var item = host.querySelector("[data-p19-step=\"" + entry.step + "\"]");
      if (!item) return;
      var span = item.querySelector(".p19-shift-text");
      if (span && span.textContent !== entry.text) span.textContent = entry.text;
    });
    if (!document.getElementById("p25-ask-backwards")) {
      var cue = el("p", "p25-ask-backwards", ASK_BACKWARDS_CUE);
      cue.id = "p25-ask-backwards";
      host.appendChild(cue);
    }
  }

  function applySolverLine() {
    var existing = document.getElementById("p25-solver-reality");
    if (getRung() !== 1) { if (existing) existing.remove(); return; }
    if (existing) return;
    var topbar = document.querySelector("header.topbar");
    if (!topbar || !topbar.parentNode) return;
    // P26-1: the solver-reality line lives in its own sub-bar directly
    // below the topbar, never inside the single-row header.topbar, so
    // the topbar cannot overflow horizontally at 1440px or 1280px.
    var line = el("div", "p25-solver-reality", SOLVER_REALITY_LINE);
    line.id = "p25-solver-reality";
    topbar.parentNode.insertBefore(line, topbar.nextSibling);
  }

  function buildPanel() {
    if (document.getElementById("p25-grade10")) return document.getElementById("p25-grade10");
    var host = document.querySelector("section.inspector") || document.getElementById("inspector");
    if (!host) return null;
    var root = document.createElement("details");
    root.id = "p25-grade10";
    root.className = "p25-panel";
    root.setAttribute("data-p25-panel", "1");
    var html = "";
    html += "<summary class=\"p25-summary\">Grade 10: Not Just Chemistry</summary>";
    html += "<div class=\"p25-body\">";
    html += "<p class=\"p25-line\">1 Reactor, 19 Plant Units</p>";
    html += "<button type=\"button\" class=\"p25-btn\" id=\"p25-spotlight-toggle\" aria-pressed=\"false\">Spotlight R-403</button>";
    html += "<ul class=\"p25-cues\">";
    SCALE_CUES.forEach(function (c) {
      html += "<li data-p25-cue=\"" + c.id + "\">" + c.cue + "</li>";
    });
    html += "</ul>";
    html += "<h4 class=\"p25-subtitle\">Impact lens</h4>";
    html += "<p class=\"p25-line\" id=\"p25-impact\" title=\"Basis: MW per ton from T-402 reboiler duty divided by product t/h. Purge carbon loss from carbon in s26 over carbon in s26 plus methanol carbon in s43. Margin basis stated in the margin line.\">Impact values pending a solve.</p>";
    html += "<p class=\"p25-line\" id=\"p25-margin\">Indicative Operating Margin: pending price inputs. OPEX only; excludes CAPEX. Basis: product t/h times a price input in USD/t, minus reboiler MWh/h times an energy price input in USD/MWh.</p>";
    html += "<h4 class=\"p25-subtitle\">Verify the AI Suggestion</h4>";
    AI_CASES.forEach(function (c) {
      html += "<div class=\"p25-case\" data-p25-case=\"" + c.id + "\">"
        + "<p class=\"p25-line\"><strong>Suggestion:</strong> " + c.title + ".</p>"
        + "<p class=\"p25-line\">" + c.limit + "</p>"
        + "<button type=\"button\" class=\"p25-btn\" data-p25-run=\"" + c.id + "\">Run and verify</button>"
        + "<p class=\"p25-line\" data-p25-case-result role=\"status\">Not run yet.</p></div>";
    });
    html += "<details class=\"p25-teacher\" id=\"p25-teacher-card\">"
      + "<summary class=\"p25-teacher-summary\">For Teachers &amp; Parents</summary>"
      + "<p class=\"p25-line\">" + TEACHER_CARD_TEXT + "</p>"
      + "<ul class=\"p25-presets\">";
    TEACHER_PRESETS.forEach(function (p) {
      html += "<li><a href=\"" + p.href + "\">" + p.label + "</a></li>";
    });
    html += "</ul></details>";
    html += "</div>";
    root.innerHTML = html;
    host.appendChild(root);
    var spot = document.getElementById("p25-spotlight-toggle");
    if (spot) spot.addEventListener("click", function () { setSpotlight(!ui.spotlight); });
    root.querySelectorAll("[data-p25-run]").forEach(function (btn) {
      btn.addEventListener("click", function () { runCase(btn.getAttribute("data-p25-run")); });
    });
    return root;
  }

  function runCase(id) {
    var found = null;
    AI_CASES.forEach(function (c) { if (c.id === id) found = c; });
    if (!found) return false;
    // Mutual exclusion: one mission or overlay active at a time.
    if (ui.spotlight) setSpotlight(false);
    var st = solvedState(null);
    ui.caseBase = st ? {
      product: nOf(streamById(st, "s43"), "CH3OH"),
      reboiler: reboilerMW(st),
      conversion: perPassConversion(st)
    } : { product: null, reboiler: null, conversion: null };
    ui.activeCase = found;
    var card = document.querySelector("[data-p25-case=\"" + id + "\"]");
    var line = card ? card.querySelector("[data-p25-case-result]") : null;
    if (line) line.textContent = "Running the suggestion against solved plant balances. Result follows the next solve.";
    try {
      if (window.__eo && typeof window.__eo.setPinned === "function") {
        var p = window.__eo.setPinned(found.pin, found.value);
        if (p && typeof p.catch === "function") p.catch(function () {});
      }
    } catch (e) {}
    return true;
  }

  function renderImpact(st) {
    var line = document.getElementById("p25-impact");
    if (!line || !st) return;
    var m = computeImpact(st);
    line.textContent = "Impact: energy " + fmt(m.mwPerTon, 3)
      + " MWh/t, purge carbon loss " + fmt(m.purgeCarbonLossPct, 2)
      + "%. Basis in the tooltip on this line.";
  }

  function renderCaseResult(st) {
    if (!ui.activeCase || !st) return;
    var result = ui.activeCase.evaluate(st, ui.caseBase || {});
    var card = document.querySelector("[data-p25-case=\"" + ui.activeCase.id + "\"]");
    var line = card ? card.querySelector("[data-p25-case-result]") : null;
    if (line) line.textContent = result.detail;
    if (card) card.setAttribute("data-p25-case-status", result.status);
  }

  function syncRung() {
    var panel = document.getElementById("p25-grade10");
    var rung = getRung();
    syncStepIndicators(rung);
    if (panel) panel.hidden = rung !== 1;
    if (rung !== 1) {
      if (ui.spotlight) setSpotlight(false);
      var ab = document.getElementById("p25-ask-backwards");
      if (ab) ab.remove();
    } else {
      applyCopySwap();
    }
    applySolverLine();
  }

  function applySolved(detail) {
    var st = solvedState(detail);
    if (st) ui.lastState = st;
    if (!document.getElementById("p25-grade10")) buildPanel();
    extendImpactLens();
    syncRung();
    if (ui.spotlight) setSpotlight(true);
    if (ui.lastState) { renderImpact(ui.lastState); renderCaseResult(ui.lastState); }
    return ui.lastState;
  }

  function init() {
    buildPanel();
    extendImpactLens();
    syncRung();
    if (window.__EO_STATE__) applySolved(null);
  }
  document.addEventListener("eo:solved", function (ev) {
    applySolved(ev && ev.detail ? ev.detail : null);
  });
  window.addEventListener("hashchange", function () { syncRung(); });
  window.addEventListener("popstate", function () { syncRung(); });
  if (window.MutationObserver && document.body) {
    var obs = new MutationObserver(function () { syncRung(); });
    obs.observe(document.body, { attributes: true, attributeFilter: ["data-rung"] });
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();

  window.P25Grade10 = {
    GUARDRAILS: GUARDRAILS,
    SCALE_CUES: SCALE_CUES,
    RUNG1_COPY: RUNG1_COPY,
    AI_CASES: AI_CASES,
    TEACHER_PRESETS: TEACHER_PRESETS,
    TEACHER_CARD_TEXT: TEACHER_CARD_TEXT,
    SOLVER_REALITY_LINE: SOLVER_REALITY_LINE,
    ASK_BACKWARDS_CUE: ASK_BACKWARDS_CUE,
    setSpotlight: setSpotlight,
    runCase: runCase,
    computeImpact: computeImpact,
    applySolved: applySolved,
    recordRungVisit: recordRungVisit,
    syncStepIndicators: syncStepIndicators,
    getRung: getRung
  };
})();

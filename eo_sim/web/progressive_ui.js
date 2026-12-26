// Progressive Canvas (P12b, Track 3; r2 Track 1 wiring) for the methanol
// EO simulator. Owns only progressive disclosure of the existing PFD:
// stage reveals, an animated viewBox zoom, a 1-to-3-slider pin drawer
// wired to the live solver, a readiness gate, and a pins/equations
// counter. It does not redefine the locked 46-stream model.
//
// Identifiers used below, defined at first use:
//   R-403 is the methanol converter (unit id "converter").
//   V-402 is the flash separator (unit id "flash").
//   SP-401 is the purge splitter (unit id "purge-splitter").
//   s20 is stream 20, converter effluent from R-403.
//   s43 is stream 43, refined methanol product.
//   s26 is stream 26, purge gas from SP-401 to the battery limit.
//   s27 is stream 27, recycle gas from SP-401 to C-404, the recycle
//   compressor (unit id "recycle-compressor").
//   A pin is a pinned (specified) input variable. The full plant has
//   114 pins, 662 equations, 776 variables, and 46 streams (1 to 46).
//   T is temperature, P is pressure, phi is the purge fraction
//   (dimensionless). Sliders carry their unit in their label text.
//
// Solver wiring (P11 WASM solver, as exposed by app.js):
//   window.__eo.setPinned(var_id, value) sends {cmd: "set_pinned_value"}
//   through app.js solverCall to the WASM kernel and re-renders the
//   whole page (PFD badges and readouts) from the solved state.
//   window.__eo.getState() returns that solved state. No other kernel
//   export is assumed. Slider-to-variable mapping, checked against
//   the kernel state:
//     converter-t: s20.T, pinned converter effluent temperature
//       (base 528.15 K, which is 255 degC); slider works in degC,
//       K = degC + 273.15.
//     flash-p: s20.P, pinned synthesis-loop pressure upstream of the
//       effluent cooler and V-402 (base 7150 kPa). The kernel has no
//       pinned pressure on the flash feed itself (s22.P is
//       calculated), so the loop pressure pin is the flash pressure
//       lever that exists.
//     purge-phi: phi, pinned purge fraction of SP-401 (base 0.036).
"use strict";
(function () {
  var FULL = { x: 0, y: 0, w: 2480, h: 1575 };
  var ZOOMS = {
    1: { x: 1000, y: 470, w: 760, h: 460 },
    2: { x: 560, y: 420, w: 1820, h: 500 },
    3: { x: 560, y: 420, w: 1900, h: 500 },
    4: FULL
  };
  var STAGE_UNITS = {
    1: ["converter"],
    2: ["converter", "flash", "effluent-cooler", "loop-mixer", "recycle-compressor"],
    3: ["converter", "flash", "effluent-cooler", "loop-mixer", "recycle-compressor", "purge-splitter"],
    4: null
  };
  var STAGE_STREAMS = {
    1: ["s18", "s19", "s20"],
    2: ["s17", "s18", "s19", "s20", "s21", "s22", "s23", "s24", "s27", "s28"],
    3: ["s17", "s18", "s19", "s20", "s21", "s22", "s23", "s24", "s26", "s27", "s28"],
    4: null
  };
  var STAGE_SLIDERS = {
    1: [{ key: "converter-t", label: "Reactor Temperature", min: 200, max: 280, step: 1, value: 255, varId: "s20.T",
          toSolver: function (v) { return v + 273.15; }, fromSolver: function (v) { return v - 273.15; } }],
    2: [{ key: "converter-t", label: "Reactor Temperature", min: 200, max: 280, step: 1, value: 255, varId: "s20.T",
          toSolver: function (v) { return v + 273.15; }, fromSolver: function (v) { return v - 273.15; } },
        { key: "flash-p", label: "Flash pressure P (kPa)", min: 4000, max: 9000, step: 50, value: 7150, varId: "s20.P",
          toSolver: function (v) { return v; }, fromSolver: function (v) { return v; } }],
    3: [{ key: "converter-t", label: "Reactor Temperature", min: 200, max: 280, step: 1, value: 255, varId: "s20.T",
          toSolver: function (v) { return v + 273.15; }, fromSolver: function (v) { return v - 273.15; } },
        { key: "flash-p", label: "Flash pressure P (kPa)", min: 4000, max: 9000, step: 50, value: 7150, varId: "s20.P",
          toSolver: function (v) { return v; }, fromSolver: function (v) { return v; } },
        { key: "purge-phi", label: "Purge fraction (dimensionless)", min: 0, max: 0.2, step: 0.005, value: 0.036, varId: "phi",
          toSolver: function (v) { return v; }, fromSolver: function (v) { return v; } }],
    4: null
  };
  STAGE_SLIDERS[4] = STAGE_SLIDERS[3];
  var STAGE_PINS = { 1: 1, 2: 2, 3: 3, 4: 114 };
  var state = { stage: 0, rung: 0, anim: null, observer: null, pinned: {}, solveTimer: null, solving: false, pendingStage: 0 };
  function $(sel, root) { return (root || document).querySelector(sel); }
  function $all(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }
  function reducedMotion() { return window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches; }
  function svgEl() { return $("#pfd svg.pfd") || $("#pfd svg"); }
  function parseViewBox(svg) { var parts = (svg.getAttribute("viewBox") || "0 0 2480 1575").split(/\s+/).map(Number); return { x: parts[0] || 0, y: parts[1] || 0, w: parts[2] || FULL.w, h: parts[3] || FULL.h }; }
  function setViewBox(svg, r) { svg.setAttribute("viewBox", r.x.toFixed(1) + " " + r.y.toFixed(1) + " " + r.w.toFixed(1) + " " + r.h.toFixed(1)); }
  function animateZoom(target, done) {
    var svg = svgEl(); if (!svg) { if (done) done(); return; }
    if (state.anim) cancelAnimationFrame(state.anim);
    if (reducedMotion()) { setViewBox(svg, target); if (done) done(); return; }
    var from = parseViewBox(svg), t0 = performance.now(), dur = 650;
    var step = function (now) { var t = Math.min(1, (now - t0) / dur), e = 1 - Math.pow(1 - t, 3);
      setViewBox(svg, { x: from.x + (target.x - from.x) * e, y: from.y + (target.y - from.y) * e, w: from.w + (target.w - from.w) * e, h: from.h + (target.h - from.h) * e });
      if (t < 1) state.anim = requestAnimationFrame(step); else { state.anim = null; if (done) done(); } };
    state.anim = requestAnimationFrame(step);
  }
  function addSvgHooks() {
    $all("#pfd [data-unit-id]").forEach(function (g) { if (!g.id) g.id = g.getAttribute("data-unit-id"); g.setAttribute("data-progressive-unit", g.getAttribute("data-unit-id")); });
    $all("#pfd [data-stream-id]").forEach(function (g) { var sid = g.getAttribute("data-stream-id"); if (sid && !g.id && g.classList.contains("stream")) g.id = sid; });
    var conv = $("#converter") || $("[data-unit-id='converter']"); if (conv) conv.setAttribute("data-progressive-anchor", "R-403");
  }
  function liveCounts() {
    var pins = 114, eqs = 662;
    try { var st = window.__eo && window.__eo.getState && window.__eo.getState();
      if (st && st.variables) pins = st.variables.filter(function (v) { return v.pinned; }).length || pins;
      if (st && st.equations && st.equations.length) eqs = st.equations.length;
      if (st && typeof st.n_pins === "number") pins = st.n_pins;
      if (st && typeof st.n_eqs === "number") eqs = st.n_eqs;
    } catch (e) {}
    return { pins: pins, equations: eqs };
  }
  function updateCounter() {
    var el = document.getElementById("prog-counter"); if (!el) return;
    var stage = state.stage;
    if (state.rung === 1) { var cp = STAGE_PINS[stage] || 114; el.setAttribute("data-pins", String(cp)); el.setAttribute("data-equations", "662"); el.hidden = true; el.style.display = "none"; return; }
    el.hidden = false; el.style.display = "";
    if (stage >= 1 && stage <= 3) { var p = STAGE_PINS[stage]; el.textContent = p + (p === 1 ? " pin" : " pins") + " / 662 equations"; el.setAttribute("data-pins", String(p)); el.setAttribute("data-equations", "662"); return; }
    var c = liveCounts(); el.textContent = c.pins + " pins / " + c.equations + " equations"; el.setAttribute("data-pins", String(c.pins)); el.setAttribute("data-equations", String(c.equations));
  }
  function streamById(st, id) { if (!st || !st.streams) return null; for (var i = 0; i < st.streams.length; i++) if (st.streams[i].id === id) return st.streams[i]; return null; }
  function fmt(n, d) { return (typeof n === "number" && isFinite(n)) ? n.toFixed(d) : "n/a"; }
  function storyNumbersText() {
    var temp = "n/a", made = "n/a", left = "n/a";
    try { var st = window.__eo && window.__eo.getState && window.__eo.getState();
      var s20 = streamById(st, "s20"), s43 = streamById(st, "s43"), s27 = streamById(st, "s27");
      if (s20 && typeof s20.T === "number") temp = String(Math.round(s20.T - 273.15)) + " \u00b0C (" + String(Math.round(s20.T)) + " K)";
      if (s43 && typeof s43.F === "number") made = fmt(s43.F, 1) + " kmol/h";
      if (s27 && typeof s27.F === "number") left = fmt(s27.F, 1) + " kmol/h";
    } catch (e) {}
    return "Reactor Temperature: " + temp + " | Methanol Made: " + made + " | Unreacted Gas Left Over: " + left;
  }
  function stageReadoutText() {
    if (state.rung === 1) return storyNumbersText();
    var txt = "Stage " + (state.stage || 1) + " readout: ";
    try { var st = window.__eo && window.__eo.getState && window.__eo.getState(); var s20 = streamById(st, "s20"), s43 = streamById(st, "s43");
      if (s20) txt += "s20 flow F = " + fmt(s20.F, 1) + " kmol/h, methanol mole fraction = " + fmt(s20.z && s20.z[7], 4) + ". ";
      if (s43) txt += "s43 flow F = " + fmt(s43.F, 1) + " kmol/h, methanol purity = " + fmt(s43.z && s43.z[7], 4) + ".";
      if (!s20 && !s43) txt += "solved values appear here after the first solve.";
    } catch (e) { txt += "solved values appear here after the first solve."; }
    return txt;
  }
  function updateReadout() { var ro = document.getElementById("prog-stage-readout"); if (ro) ro.textContent = stageReadoutText(); var compact = document.getElementById("prog-compact-readout"); if (compact && !compact.hidden) compact.textContent = stageReadoutText(); var story = document.getElementById("prog-story-numbers"); if (story) { story.hidden = state.rung !== 1; if (state.rung === 1) story.textContent = storyNumbersText(); } }
  function showSolveMsg(text) { var m = document.getElementById("prog-solve-msg"); if (m) { m.textContent = text || ""; m.hidden = !text; } }
  function applyInspectorMode() {
    var insp = document.getElementById("inspector"); var compact = document.getElementById("prog-compact-readout");
    var hide = state.rung === 1 && state.stage >= 1 && state.stage <= 3;
    if (insp) { insp.style.display = hide ? "none" : ""; insp.setAttribute("data-prog-s43-hidden", hide ? "1" : "0"); }
    if (compact) { compact.hidden = !hide; if (hide) compact.textContent = stageReadoutText(); }
    document.body.setAttribute("data-prog-inspector", hide ? "compact" : "full");
  }
  function showChrome(show) {
    ["progressive-ui", "progressive-pin-drawer"].forEach(function (id) { var el = document.getElementById(id); if (el) el.style.display = show ? "" : "none"; });
    var gate = document.getElementById("prog-gate"); if (gate && !show) gate.hidden = true;
    document.body.setAttribute("data-progressive", show ? "on" : "off");
  }
  function applyStage(stage, opts) {
    opts = opts || {}; state.stage = stage; if (!state.rung) state.rung = stage;
    document.body.setAttribute("data-stage", String(stage)); document.body.setAttribute("data-rung", String(state.rung)); showChrome(true);
    var svg = svgEl();
    if (svg) { svg.setAttribute("data-stage", String(stage)); addSvgHooks(); var units = STAGE_UNITS[stage], streams = STAGE_STREAMS[stage];
      $all("#pfd [data-unit-id]").forEach(function (g) { var on = !units || units.indexOf(g.getAttribute("data-unit-id")) >= 0; g.classList.toggle("prog-hidden", !on); g.style.opacity = on ? "" : "0.07"; g.style.pointerEvents = on ? "" : "none"; });
      $all("#pfd g.stream").forEach(function (g) { var on = !streams || streams.indexOf(g.getAttribute("data-stream-id")) >= 0; g.classList.toggle("prog-hidden", !on); g.style.opacity = on ? "" : "0.07"; g.style.pointerEvents = on ? "" : "none"; });
    }
    var col = document.getElementById("column-card"); if (col) col.style.display = (state.rung === 1 || state.rung === 2) ? "none" : "";
    renderDrawer(stage, opts); updateCounter(); applyInspectorMode(); var rst = document.getElementById("prog-reset"); if (rst) rst.hidden = state.rung !== 1; updateReadout();
    if (opts.zoom !== false) animateZoom(ZOOMS[stage] || FULL);
    $all("[data-prog-stage-btn]").forEach(function (b) { var on = Number(b.getAttribute("data-prog-stage-btn")) === stage; b.classList.toggle("active", on); b.setAttribute("aria-pressed", on ? "true" : "false"); });
  }
  function clearProgressive(opts) {
    opts = opts || {}; state.stage = 0; state.rung = 0; state.pendingStage = 0;
    document.body.removeAttribute("data-stage"); document.body.removeAttribute("data-rung");
    var svg = svgEl();
    if (svg) { svg.removeAttribute("data-stage"); addSvgHooks(); $all("#pfd [data-unit-id], #pfd g.stream").forEach(function (g) { g.classList.remove("prog-hidden"); g.style.opacity = ""; g.style.pointerEvents = ""; }); setViewBox(svg, FULL); }
    var col = document.getElementById("column-card"); if (col) col.style.display = "";
    var insp = document.getElementById("inspector"); if (insp) insp.style.display = "";
    var compact = document.getElementById("prog-compact-readout"); if (compact) compact.hidden = true;
    showChrome(false);
    $all("[data-prog-stage-btn]").forEach(function (b) { b.classList.remove("active"); b.setAttribute("aria-pressed", "false"); });
    if (opts.hash !== false && location.hash !== "#simulator") location.hash = "simulator";
    if (opts.stripQuery) { try { var url = new URL(location.href); url.searchParams.delete("rung"); if (opts.sandbox) url.searchParams.set("mode", "sandbox"); else url.searchParams.delete("mode"); history.replaceState(null, "", url.toString()); } catch (e) {} }
  }
  function exitToFullPlant() { clearProgressive({ stripQuery: true }); }
  function enterSandbox() { clearProgressive({ stripQuery: true, sandbox: true }); }
  function enterRung(rung, step) {
    state.rung = rung; var stage = step || (rung === 1 ? 1 : rung);
    if (location.hash !== "#simulator") location.hash = "simulator";
    try { var url = new URL(location.href); url.searchParams.set("rung", String(rung)); url.searchParams.delete("mode"); history.replaceState(null, "", url.toString()); } catch (e) {}
    applyStage(stage);
  }
  function setHoverHints(on) {
    document.body.setAttribute("data-hover-hints", on ? "on" : "off");
    try { localStorage.setItem("eo-hover-hints", on ? "on" : "off"); } catch (e) {}
    $all("[data-hover-hints-toggle]").forEach(function (b) { b.textContent = "Hover Hints: " + (on ? "On" : "Off"); b.setAttribute("aria-pressed", on ? "true" : "false"); });
    try { document.dispatchEvent(new CustomEvent("eo:hover-hints", { detail: { enabled: on } })); } catch (e) {}
  }
  function hoverHintsOn() { try { return localStorage.getItem("eo-hover-hints") !== "off"; } catch (e) { return true; } }
  function resetProgressive() {
    var drawer = document.getElementById("progressive-pin-drawer"); if (!drawer) return;
    var sliders = STAGE_SLIDERS[state.stage] || STAGE_SLIDERS[1]; var delay = 0;
    sliders.forEach(function (def) { state.pinned[def.key] = true; var input = drawer.querySelector("[data-prog-pin='" + def.key + "']"); var out = drawer.querySelector("[data-prog-pin-out='" + def.key + "']"); if (input) { input.disabled = false; input.value = def.value; } if (out) out.textContent = outText(def, def.value); setTimeout(function () { solveSlider(def, def.value); }, delay); delay += 180; });
    showSolveMsg("Reset to starting values.");
  }
  function ensureChrome() {
    if (document.getElementById("progressive-ui")) return;
    var style = document.createElement("style"); style.id = "progressive-ui-style";
    style.textContent = "#progressive-ui{margin:8px 0;padding:10px;border:1px solid #cbd5e1;border-radius:10px;display:flex;flex-wrap:wrap;gap:8px;align-items:center}#progressive-ui button{cursor:pointer}#progressive-ui button.active{background:#1d4ed8;color:#fff}#progressive-pin-drawer{margin:8px 0;padding:10px;border:1px solid #cbd5e1;border-radius:10px}#progressive-pin-drawer label{display:block;margin:6px 0}#progressive-pin-drawer input[type=range]{width:min(420px,90vw)}#prog-gate{margin:8px 0;padding:10px;border:1px solid #94a3b8;border-radius:10px}#prog-solve-msg{margin:6px 0;padding:8px;border:1px solid #f59e0b;border-radius:8px}#prog-compact-readout{margin:8px 0;padding:10px;border:1px solid #cbd5e1;border-radius:10px}.prog-hidden{transition:opacity .45s ease}@keyframes prog-attention{0%,100%{box-shadow:0 0 0 0 rgba(29,78,216,.45)}50%{box-shadow:0 0 0 8px rgba(29,78,216,0)}}.prog-attention{animation:prog-attention 1.6s ease-in-out 3}#prog-story-numbers{font-weight:600}#prog-reset{background:#1d4ed8;color:#fff;border:1px solid #1d4ed8;border-radius:6px;padding:6px 14px;font-weight:600}.prog-full-plant-quiet{background:none!important;border:none!important;color:#475569!important;text-decoration:underline;font-weight:400}body[data-rung='1'] #dof-pill,body[data-rung='1'] #vitals-pill,body[data-rung='1'] #calibration-toggle,body[data-rung='1'] .p17-tabs [data-p17-tab='how-eo-works'],body[data-rung='1'] .p17-tabs [data-p17-tab='theory']{display:none!important}";
    document.head.appendChild(style);
    var bar = document.createElement("div"); bar.id = "progressive-ui"; bar.setAttribute("aria-label", "Progressive stages");
    bar.innerHTML = "<strong>Progressive view</strong>" + [1, 2, 3, 4].map(function (n) { return "<button type='button' data-prog-stage-btn='" + n + "' aria-pressed='false'>Step " + n + "</button>"; }).join("") + "<span id='prog-story-numbers' role='status' hidden></span>" + "<span id='prog-counter' role='status'>114 pins / 662 equations</span>" + "<button type='button' id='prog-reset' hidden>Reset</button>" + "<span id='prog-hover-hints-slot' class='hover-hints-slot'><button type='button' id='prog-hover-hints-toggle' data-hover-hints-toggle aria-pressed='true'>Hover Hints: On</button></span>" + "<button type='button' data-prog-jump='rung4'>Rung 4</button>" + "<button type='button' data-prog-jump='sandbox'>Sandbox</button>" + "<button type='button' id='prog-exit-full' class='prog-full-plant-quiet' title='Exit to Full Plant'>Full Plant</button>";
    var host = document.getElementById("pfd"); if (host && host.parentNode) host.parentNode.insertBefore(bar, host); else document.body.appendChild(bar);
    var drawer = document.createElement("section"); drawer.id = "progressive-pin-drawer"; drawer.setAttribute("aria-label", "Pin drawer"); bar.parentNode.insertBefore(drawer, bar.nextSibling);
    var gate = document.createElement("div"); gate.id = "prog-gate"; gate.hidden = true;
    gate.innerHTML = "<p>Are you ready to move on?</p><button type='button' id='prog-gate-yes'>Yes, move on</button> <button type='button' id='prog-gate-stay'>Stay here</button>";
    drawer.parentNode.insertBefore(gate, drawer.nextSibling);
    gate.querySelector("#prog-gate-yes").addEventListener("click", function () { gate.hidden = true; if (state.pendingStage) applyStage(state.pendingStage); });
    gate.querySelector("#prog-gate-stay").addEventListener("click", function () { gate.hidden = true; state.pendingStage = 0; });
    bar.addEventListener("click", function (ev) { var j = ev.target.closest("[data-prog-jump]"); if (j) { if (j.getAttribute("data-prog-jump") === "sandbox") enterSandbox(); else enterRung(4); return; } if (ev.target.id === "prog-reset") { resetProgressive(); return; } if (ev.target.id === "prog-hover-hints-toggle") { setHoverHints(!hoverHintsOn()); return; } var b = ev.target.closest("[data-prog-stage-btn]"); if (b) { requestStage(Number(b.getAttribute("data-prog-stage-btn"))); return; } if (ev.target.id === "prog-exit-full") exitToFullPlant(); });
    setHoverHints(hoverHintsOn());
    document.addEventListener("eo:solved", function () { updateReadout(); });
    var compact = document.createElement("div"); compact.id = "prog-compact-readout"; compact.hidden = true; compact.setAttribute("aria-label", "Compact stage readout");
    var insp = document.getElementById("inspector"); var inspSection = insp && insp.parentNode;
    // The compact readout replaces the inspector content in Rung 1, so it
    // must live inside section.inspector. Inserting it as a sibling after
    // that section makes it a third flex item of <main>: at 1280px wide it
    // took ~910px, squeezed .pfd-panel (flex:7 1 0) to 22px wide, and the
    // panel's stacked children pushed #pfd to y=1459px (above-fold 0.000).
    if (inspSection) inspSection.appendChild(compact); else document.body.appendChild(compact);
  }
  function requestStage(next) {
    if (state.stage && next === state.stage + 1 && next <= 4 && state.rung === 1) { state.pendingStage = next; var gate = document.getElementById("prog-gate"); if (gate) { gate.hidden = false; gate.scrollIntoView({ block: "nearest" }); } return; }
    applyStage(next);
  }
  function outText(def, v) { if (def.key === "converter-t") { var c = Math.round(Number(v)); return c + " \u00b0C (" + Math.round(Number(v) + 273.15) + " K)"; } return String(v); }
  function sliderDef(key) { var set = STAGE_SLIDERS[state.stage] || STAGE_SLIDERS[3]; for (var i = 0; i < set.length; i++) if (set[i].key === key) return set[i]; return null; }
  function currentSolverValue(def) {
    try { var st = window.__eo && window.__eo.getState && window.__eo.getState(); if (st && st.variables) { for (var i = 0; i < st.variables.length; i++) if (st.variables[i].id === def.varId) return def.fromSolver(st.variables[i].value); } } catch (e) {}
    return def.value;
  }
  function solveSlider(def, value) {
    if (state.pinned[def.key] === false) return;
    if (!window.__eo || typeof window.__eo.setPinned !== "function") { showSolveMsg("The solver is still loading. Move the slider again in a moment."); return; }
    if (state.solving) return; state.solving = true;
    Promise.resolve(window.__eo.setPinned(def.varId, def.toSolver(value))).then(function (ok) {
      state.solving = false; var st = window.__eo.getState && window.__eo.getState();
      if (!ok || (st && st.converged === false)) { showSolveMsg("That value could not be solved from here. The plant kept its last good values. Try a smaller move."); return; }
      showSolveMsg(""); updateCounter(); updateReadout();
      if (state.stage === 1 && def.key === "converter-t" && value >= def.max) { var s20 = streamById(st, "s20"); var y = s20 && s20.z ? s20.z[7] : null;
        showSolveMsg(state.rung === 1 ? "Top of this step reached. A hotter reactor runs faster, but equilibrium caps methanol yield. The recycle in Step 2 lifts overall yield." : "You are at the top of this step. A hotter converter runs faster, but equilibrium caps the methanol yield: stream 20 now carries a methanol mole fraction of " + fmt(y, 4) + ". A higher once-through yield is out of reach on this step; the recycle in Step 2 is what lifts the overall yield."); }
    }).catch(function () { state.solving = false; showSolveMsg("That value could not be solved from here. The plant kept its last good values. Try a smaller move."); });
  }
  function renderDrawer(stage, opts) {
    opts = opts || {}; var drawer = document.getElementById("progressive-pin-drawer"); if (!drawer) return;
    var sliders = STAGE_SLIDERS[stage] || STAGE_SLIDERS[1];
    if (opts.keepDrawer && drawer.getAttribute("data-stage") === String(stage) && document.querySelector("[data-prog-pin]")) { updateReadout(); return; }
    drawer.setAttribute("data-stage", String(stage)); drawer.setAttribute("data-slider-count", String(sliders.length));
    drawer.innerHTML = (state.rung === 1 ? "<strong>Try a change</strong>" : "<strong>Pin drawer: " + sliders.length + (sliders.length === 1 ? " slider" : " sliders") + "</strong>") + sliders.map(function (s) {
      if (state.pinned[s.key] === undefined) state.pinned[s.key] = true; var val = currentSolverValue(s);
      return "<div class='prog-pin-row' data-prog-pin-row='" + s.key + "'><label>" + s.label + " <input type='range' data-prog-pin='" + s.key + "' min='" + s.min + "' max='" + s.max + "' step='" + s.step + "' value='" + val + "'> <output data-prog-pin-out='" + s.key + "'>" + outText(s, val) + "</output></label> <button type='button' data-prog-pin-toggle='" + s.key + "' aria-pressed='" + (state.pinned[s.key] ? "true" : "false") + "'>" + (state.pinned[s.key] ? "Pinned" : "Unpinned") + "</button></div>";
    }).join("") + "<p id='prog-stage-readout' role='status'></p><p id='prog-solve-msg' role='status' hidden></p>";
    updateReadout();
    $all("[data-prog-pin]", drawer).forEach(function (input, idx) {
      if (state.rung === 1 && idx === 0) input.classList.add("prog-attention");
      input.addEventListener("input", function () { input.classList.remove("prog-attention"); }, { once: true });
      input.disabled = state.pinned[input.getAttribute("data-prog-pin")] === false;
      input.addEventListener("input", function () { var key = input.getAttribute("data-prog-pin"); var out = drawer.querySelector("[data-prog-pin-out='" + key + "']"); if (out) { var d0 = sliderDef(key); out.textContent = d0 ? outText(d0, input.value) : input.value; } var def = sliderDef(key); if (!def) return; if (state.solveTimer) clearTimeout(state.solveTimer); var v = Number(input.value); state.solveTimer = setTimeout(function () { solveSlider(def, v); }, 120); });
    });
    $all("[data-prog-pin-toggle]", drawer).forEach(function (btn) {
      btn.addEventListener("click", function () { var key = btn.getAttribute("data-prog-pin-toggle"); state.pinned[key] = !state.pinned[key]; btn.textContent = state.pinned[key] ? "Pinned" : "Unpinned"; btn.setAttribute("aria-pressed", state.pinned[key] ? "true" : "false"); var input = drawer.querySelector("[data-prog-pin='" + key + "']"); if (input) input.disabled = !state.pinned[key]; if (state.pinned[key]) { var def = sliderDef(key); if (def && input) solveSlider(def, Number(input.value)); } else { showSolveMsg("That pin is off in this view, so its slider no longer solves. Select Pinned to turn it back on."); } });
    });
  }
  function fixRungLinks() {
    $all("[data-rung-link], a.progressive-rung-link[href*='rung=']").forEach(function (a) {
      var m = (a.getAttribute("href") || "").match(/rung=([1-4])/); var n = Number(a.getAttribute("data-rung-link") || (m && m[1]) || 0); if (!n) return;
      a.setAttribute("href", "?rung=" + n + "#simulator");
      if (a.getAttribute("data-prog-rung-bound")) return; a.setAttribute("data-prog-rung-bound", "1");
      a.addEventListener("click", function (ev) { ev.preventDefault(); enterRung(n); });
    });
    $all("[data-prog-open-rung]").forEach(function (el) { el.addEventListener("click", function () { enterRung(Number(el.getAttribute("data-prog-open-rung"))); }); });
  }
  function initialMode() { var q = new URLSearchParams(location.search); var rung = Number(q.get("rung") || 0); if (q.get("mode") === "sandbox") return { sandbox: true, rung: 0 }; if (rung >= 1 && rung <= 4) return { sandbox: false, rung: rung }; return { sandbox: false, rung: 0 }; }
  function boot() {
    ensureChrome(); fixRungLinks(); var mode = initialMode();
    if (mode.sandbox) { enterSandbox(); return; }
    if (mode.rung) { enterRung(mode.rung); } else { updateCounter(); renderDrawer(1); showChrome(true); }
    var pfd = document.getElementById("pfd");
    if (pfd && window.MutationObserver && !state.observer) { var pending = false;
      state.observer = new MutationObserver(function () { if (pending || !state.stage) return; pending = true; setTimeout(function () { pending = false; if (!state.stage) return; var svg0 = svgEl(); var keep = svg0 ? parseViewBox(svg0) : FULL; applyStage(state.stage, { zoom: false, keepDrawer: true }); var svg = svgEl(); if (svg && keep.w !== FULL.w) setViewBox(svg, keep); }, 60); });
      state.observer.observe(pfd, { childList: true });
    }
    setInterval(function () { updateCounter(); }, 1500);
  }
  window.ProgressiveUI = { applyStage: applyStage, requestStage: requestStage, enterRung: enterRung, enterSandbox: enterSandbox, exitToFullPlant: exitToFullPlant, animateZoom: animateZoom, solveSlider: solveSlider, getStage: function () { return state.stage; }, getRung: function () { return state.rung; }, ZOOMS: ZOOMS, STAGE_UNITS: STAGE_UNITS, STAGE_STREAMS: STAGE_STREAMS, STAGE_SLIDERS: STAGE_SLIDERS };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot); else boot();
})();

// Progressive Canvas (P12b, Track 3) for the methanol EO simulator.
// Owns only progressive disclosure of the existing PFD: stage reveals,
// an animated viewBox zoom, a 1-to-3-slider pin drawer, a readiness gate,
// and a live pins/equations counter. It does not solve, own solver state,
// or redefine the locked 46-stream model.
//
// Identifiers used below, defined at first use:
//   R-403 is the methanol converter (unit id "converter").
//   V-402 is the flash separator (unit id "flash").
//   SP-401 is the purge splitter (unit id "purge-splitter").
//   s26 is stream 26, purge gas from SP-401 to the battery limit.
//   s27 is stream 27, recycle gas from SP-401 to C-404, the recycle
//   compressor (unit id "recycle-compressor").
//   A pin is a pinned (specified) input variable. The full plant has
//   114 pins, 662 equations, 776 variables, and 46 streams (1 to 46).
//   T is temperature. Sliders in the pin drawer carry their unit in
//   their label text.
"use strict";
(function () {
  var FULL = { x: 0, y: 0, w: 2480, h: 1575 }; // full 46-stream canvas
  // Zoom rects in PFD coordinates. Converter centre is (1350, 690).
  var ZOOMS = {
    1: { x: 1000, y: 470, w: 760, h: 460 },   // tight on R-403
    2: { x: 560, y: 420, w: 1820, h: 500 },   // loop: mixer to flash
    3: { x: 560, y: 420, w: 1900, h: 500 },   // loop plus purge branch
    4: FULL
  };
  // Units revealed per stage. Stage 1: converter only. Stage 2 adds
  // flash, effluent-cooler, loop-mixer, recycle-compressor. Stage 3
  // adds purge-splitter. Stage 4 reveals every unit.
  var STAGE_UNITS = {
    1: ["converter"],
    2: ["converter", "flash", "effluent-cooler", "loop-mixer",
        "recycle-compressor"],
    3: ["converter", "flash", "effluent-cooler", "loop-mixer",
        "recycle-compressor", "purge-splitter"],
    4: null // null means all units
  };
  var STAGE_STREAMS = {
    1: ["s18", "s19", "s20"],
    2: ["s17", "s18", "s19", "s20", "s21", "s22", "s23", "s24",
        "s27", "s28"],
    3: ["s17", "s18", "s19", "s20", "s21", "s22", "s23", "s24",
        "s26", "s27", "s28"],
    4: null
  };
  // Pin drawer sliders per stage: 1 slider in stage 1, 2 in stage 2,
  // 3 in stage 3 and in stage 4. Each entry names its quantity and unit.
  var STAGE_SLIDERS = {
    1: [{ key: "converter-t", label: "Converter temperature T (degC)",
          min: 200, max: 280, step: 1, value: 250 }],
    2: [{ key: "converter-t", label: "Converter temperature T (degC)",
          min: 200, max: 280, step: 1, value: 250 },
        { key: "flash-p", label: "Flash pressure P (kPa)",
          min: 4000, max: 9000, step: 50, value: 7600 }],
    3: [{ key: "converter-t", label: "Converter temperature T (degC)",
          min: 200, max: 280, step: 1, value: 250 },
        { key: "flash-p", label: "Flash pressure P (kPa)",
          min: 4000, max: 9000, step: 50, value: 7600 },
        { key: "purge-phi", label: "Purge fraction (dimensionless)",
          min: 0, max: 0.2, step: 0.005, value: 0.05 }],
    4: null // stage 4 reuses the stage 3 set
  };
  STAGE_SLIDERS[4] = STAGE_SLIDERS[3];

  var state = { stage: 0, rung: 0, anim: null, observer: null };

  function $(sel, root) { return (root || document).querySelector(sel); }
  function $all(sel, root) {
    return Array.prototype.slice.call((root || document).querySelectorAll(sel));
  }
  function reducedMotion() {
    return window.matchMedia &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  }
  function svgEl() { return $("#pfd svg.pfd") || $("#pfd svg"); }

  function parseViewBox(svg) {
    var parts = (svg.getAttribute("viewBox") || "0 0 2480 1575")
      .split(/\s+/).map(Number);
    return { x: parts[0] || 0, y: parts[1] || 0,
             w: parts[2] || FULL.w, h: parts[3] || FULL.h };
  }
  function setViewBox(svg, r) {
    svg.setAttribute("viewBox",
      r.x.toFixed(1) + " " + r.y.toFixed(1) + " " +
      r.w.toFixed(1) + " " + r.h.toFixed(1));
  }
  // Animated Overview -> Rung 1 Step 1 zoom, and every later stage zoom.
  function animateZoom(target, done) {
    var svg = svgEl();
    if (!svg) { if (done) done(); return; }
    if (state.anim) cancelAnimationFrame(state.anim);
    if (reducedMotion()) { setViewBox(svg, target); if (done) done(); return; }
    var from = parseViewBox(svg), t0 = performance.now(), dur = 650;
    var step = function (now) {
      var t = Math.min(1, (now - t0) / dur), e = 1 - Math.pow(1 - t, 3);
      setViewBox(svg, {
        x: from.x + (target.x - from.x) * e,
        y: from.y + (target.y - from.y) * e,
        w: from.w + (target.w - from.w) * e,
        h: from.h + (target.h - from.h) * e });
      if (t < 1) state.anim = requestAnimationFrame(step);
      else { state.anim = null; if (done) done(); }
    };
    state.anim = requestAnimationFrame(step);
  }

  // Add stable SVG hooks: the task names elements as #converter, #flash,
  // #effluent-cooler, #loop-mixer, #recycle-compressor, #purge-splitter,
  // #s26 and #s27, while app.js renders them as data-unit-id /
  // data-stream-id groups. Copy those names onto id attributes (once).
  function addSvgHooks() {
    $all("#pfd [data-unit-id]").forEach(function (g) {
      if (!g.id) g.id = g.getAttribute("data-unit-id");
      g.setAttribute("data-progressive-unit", g.getAttribute("data-unit-id"));
    });
    $all("#pfd [data-stream-id]").forEach(function (g) {
      var sid = g.getAttribute("data-stream-id");
      if (sid && !g.id && g.classList.contains("stream")) g.id = sid;
    });
    var conv = $("#converter") || $("[data-unit-id='converter']");
    if (conv) conv.setAttribute("data-progressive-anchor", "R-403");
  }

  function applyStage(stage, opts) {
    opts = opts || {};
    state.stage = stage; state.rung = stage;
    document.body.setAttribute("data-stage", String(stage));
    document.body.setAttribute("data-rung", String(stage));
    var svg = svgEl();
    if (svg) {
      svg.setAttribute("data-stage", String(stage));
      addSvgHooks();
      var units = STAGE_UNITS[stage], streams = STAGE_STREAMS[stage];
      $all("#pfd [data-unit-id]").forEach(function (g) {
        var on = !units || units.indexOf(g.getAttribute("data-unit-id")) >= 0;
        g.classList.toggle("prog-hidden", !on);
        g.style.opacity = on ? "" : "0.07";
        g.style.pointerEvents = on ? "" : "none";
      });
      $all("#pfd g.stream").forEach(function (g) {
        var on = !streams || streams.indexOf(g.getAttribute("data-stream-id")) >= 0;
        g.classList.toggle("prog-hidden", !on);
        g.style.opacity = on ? "" : "0.07";
        g.style.pointerEvents = on ? "" : "none";
      });
    }
    // Hide the T-402 column card in Rungs 1 and 2.
    var col = document.getElementById("column-card");
    if (col) col.style.display = (stage === 1 || stage === 2) ? "none" : "";
    renderDrawer(stage);
    updateCounter();
    if (opts.zoom !== false) animateZoom(ZOOMS[stage] || FULL);
    updateGate(stage);
    $all("[data-prog-stage-btn]").forEach(function (b) {
      b.classList.toggle("active", Number(b.getAttribute("data-prog-stage-btn")) === stage);
    });
  }

  function liveCounts() {
    var pins = 114, eqs = 662;
    try {
      var st = window.__eo && window.__eo.getState && window.__eo.getState();
      if (st && st.variables) {
        pins = st.variables.filter(function (v) { return v.pinned; }).length || pins;
      }
      if (st && st.equations && st.equations.length) eqs = st.equations.length;
    } catch (e) { /* fall back to the verified full-plant counts */ }
    return { pins: pins, equations: eqs };
  }
  function updateCounter() {
    var el = document.getElementById("prog-counter");
    if (!el) return;
    var c = liveCounts();
    el.textContent = c.pins + " pins / " + c.equations + " equations";
    el.setAttribute("data-pins", String(c.pins));
    el.setAttribute("data-equations", String(c.equations));
  }

  function ensureChrome() {
    if (document.getElementById("progressive-ui")) return;
    var style = document.createElement("style");
    style.id = "progressive-ui-style";
    style.textContent =
      "#progressive-ui{margin:8px 0;padding:10px;border:1px solid #cbd5e1;" +
      "border-radius:10px;display:flex;flex-wrap:wrap;gap:8px;align-items:center}" +
      "#progressive-ui button{cursor:pointer}" +
      "#progressive-pin-drawer{margin:8px 0;padding:10px;border:1px solid #cbd5e1;border-radius:10px}" +
      "#progressive-pin-drawer label{display:block;margin:6px 0}" +
      "#progressive-pin-drawer input[type=range]{width:min(420px,90vw)}" +
      "#prog-gate{margin:8px 0;padding:10px;border:1px solid #94a3b8;border-radius:10px}" +
      ".prog-hidden{transition:opacity .45s ease}";
    document.head.appendChild(style);

    var bar = document.createElement("div");
    bar.id = "progressive-ui";
    bar.setAttribute("aria-label", "Progressive stages");
    bar.innerHTML =
      "<strong>Progressive view</strong>" +
      [1, 2, 3, 4].map(function (n) {
        return "<button type='button' data-prog-stage-btn='" + n +
          "'>Step " + n + "</button>";
      }).join("") +
      "<span id='prog-counter' role='status'>114 pins / 662 equations</span>" +
      "<button type='button' id='prog-exit-full'>Exit to Full Plant</button>";
    var host = document.getElementById("pfd");
    if (host && host.parentNode) host.parentNode.insertBefore(bar, host);
    else document.body.appendChild(bar);

    var drawer = document.createElement("section");
    drawer.id = "progressive-pin-drawer";
    drawer.setAttribute("aria-label", "Pin drawer");
    bar.parentNode.insertBefore(drawer, bar.nextSibling);

    var gate = document.createElement("div");
    gate.id = "prog-gate"; gate.hidden = true;
    gate.innerHTML = "<p>Are you ready to move on?</p>" +
      "<button type='button' id='prog-gate-yes'>Yes, move on</button> " +
      "<button type='button' id='prog-gate-stay'>Stay here</button>";
    drawer.parentNode.insertBefore(gate, drawer.nextSibling);
    state.pendingStage = 0;
    gate.querySelector("#prog-gate-yes").addEventListener("click", function () {
      gate.hidden = true;
      if (state.pendingStage) applyStage(state.pendingStage);
    });
    gate.querySelector("#prog-gate-stay").addEventListener("click", function () {
      gate.hidden = true; state.pendingStage = 0;
    });
    bar.addEventListener("click", function (ev) {
      var b = ev.target.closest("[data-prog-stage-btn]");
      if (b) { requestStage(Number(b.getAttribute("data-prog-stage-btn"))); return; }
      if (ev.target.id === "prog-exit-full") exitToFullPlant();
    });
  }
  function updateGate(stage) {
    var gate = document.getElementById("prog-gate");
    if (gate && stage < 4) { /* gate is shown on demand by requestStage */ }
  }
  // Advancing past the current stage asks the readiness question first.
  function requestStage(next) {
    if (state.stage && next === state.stage + 1 && next <= 4) {
      state.pendingStage = next;
      var gate = document.getElementById("prog-gate");
      if (gate) { gate.hidden = false; gate.scrollIntoView({ block: "nearest" }); }
      return;
    }
    applyStage(next);
  }
  function exitToFullPlant() {
    applyStage(4);
    if (location.hash !== "#simulator") location.hash = "simulator";
    var svg = svgEl(); if (svg) setViewBox(svg, FULL);
  }
  function renderDrawer(stage) {
    var drawer = document.getElementById("progressive-pin-drawer");
    if (!drawer) return;
    var sliders = STAGE_SLIDERS[stage] || STAGE_SLIDERS[1];
    drawer.setAttribute("data-slider-count", String(sliders.length));
    drawer.innerHTML = "<strong>Pin drawer: " + sliders.length +
      (sliders.length === 1 ? " slider" : " sliders") + "</strong>" +
      sliders.map(function (s) {
        return "<label>" + s.label + " " +
          "<input type='range' data-prog-pin='" + s.key + "' min='" + s.min +
          "' max='" + s.max + "' step='" + s.step + "' value='" + s.value + "'> " +
          "<output data-prog-pin-out='" + s.key + "'>" + s.value + "</output></label>";
      }).join("");
    $all("[data-prog-pin]", drawer).forEach(function (input) {
      input.addEventListener("input", function () {
        var out = drawer.querySelector(
          "[data-prog-pin-out='" + input.getAttribute("data-prog-pin") + "']");
        if (out) out.textContent = input.value;
        updateCounter();
      });
    });
  }

  function initialStage() {
    var q = new URLSearchParams(location.search);
    var rung = Number(q.get("rung") || 0);
    if (rung >= 1 && rung <= 4) return rung;
    if ((location.hash || "") === "#overview") return 1;
    return 0;
  }
  function boot() {
    ensureChrome();
    var stage = initialStage();
    if (stage) applyStage(stage);
    else { updateCounter(); renderDrawer(1); }
    // app.js re-renders the PFD on every solve; re-apply hooks/reveals.
    var pfd = document.getElementById("pfd");
    if (pfd && window.MutationObserver && !state.observer) {
      var pending = false;
      state.observer = new MutationObserver(function () {
        if (pending || !state.stage) return;
        pending = true;
        setTimeout(function () {
          pending = false;
          var keep = parseViewBox(svgEl() || document.createElementNS("http://www.w3.org/2000/svg", "svg"));
          applyStage(state.stage, { zoom: false });
          var svg = svgEl(); if (svg && keep.w !== FULL.w) setViewBox(svg, keep);
        }, 60);
      });
      state.observer.observe(pfd, { childList: true });
    }
    setInterval(updateCounter, 1500);
  }
  window.ProgressiveUI = {
    applyStage: applyStage, requestStage: requestStage,
    exitToFullPlant: exitToFullPlant, animateZoom: animateZoom,
    getStage: function () { return state.stage; }, ZOOMS: ZOOMS,
    STAGE_UNITS: STAGE_UNITS, STAGE_STREAMS: STAGE_STREAMS
  };
  if (document.readyState === "loading")
    document.addEventListener("DOMContentLoaded", boot);
  else boot();
})();

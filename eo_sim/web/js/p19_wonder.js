// P19: Grade 12 Wonder and Relevance upgrades.
// Identifiers, defined at first use:
//   T_C is R-403 converter temperature (degC). Tk is absolute
//   temperature (K), with Tk equal to T_C plus 273.15.
//   F is molar flow (kmol/h). Q is heat duty (MW).
//   s20 is stream 20, R-403 effluent. s26 is stream 26, purge gas.
//   s42 is stream 42, liquid near the T-402 reboiler zone.
//   s43 is stream 43, refined methanol product.
//   z is mole fraction (mol/mol, dimensionless). comp is component
//   molar flow (kmol/h). Species order in z and comp arrays is
//   H2, CO, CO2, CH4, N2, O2, H2O, CH3OH, matching js/app.js.
//   A lens is one named KPI view in the KPI_LENSES registry.
//   A rung is one audience level. Rung 1 is the first-look level.
// Data-driven design: KPI_LENSES and FIRST_SHIFT_FRAMING are plain
// data tables. A later pass adds a lens or a framing entry as data,
// with no change to rendering code. Rendering is defensive: each
// mount point is optional, and a missing node ends that mount only.
(function () {
  "use strict";

  var SPECIES = ["H2", "CO", "CO2", "CH4", "N2", "O2", "H2O", "CH3OH"];
  var MEOH_INDEX = 7;
  var MEOH_MOLAR_MASS_KG_PER_KMOL = 32.04;
  var DEFAULT_T_C = 255;

  var DESTINATIONS = [
    { label: "Methanol", note: "Plant product, stream s43" },
    { label: "Windshield washer fluid", note: "Freeze protection in road vehicles" },
    { label: "Furniture and plywood resins", note: "Adhesive resin feedstock" },
    { label: "Polyester textiles", note: "Fiber and fabric feedstock chain" },
    { label: "Green methanol fuel", note: "Fuel for container ships" }
  ];

  // Scale bases, stated beside each converted value at render time.
  // Truck basis: 25 t per tanker truck. Heating basis: 2 kW mean
  // heating load per home. Bottle and ship figures stay out of the
  // KPI set, since a defensible single basis is not available here.
  var KPI_LENSES = {
    order: ["plant", "scale"],
    extensible: ["impact"],
    lenses: {
      plant: {
        id: "plant", label: "Plant", cycle: true,
        kpis: [
          { id: "meoh_kmol_h", label: "Methanol made", unit: "kmol/h",
            basis: "Solved s43 methanol component flow.",
            value: function (m) { return m.meohKmolH; }, digits: 1 },
          { id: "r403_t_c", label: "R-403 temperature", unit: "degC",
            basis: "Solved s20 temperature, converted from K.",
            value: function (m) { return m.tC; }, digits: 0 },
          { id: "product_kg_h", label: "Product mass rate", unit: "kg/h",
            basis: "Methanol kmol/h times 32.04 kg/kmol.",
            value: function (m) { return m.productKgH; }, digits: 0 },
          { id: "reboiler_mw", label: "T-402 reboiler duty", unit: "MW",
            basis: "Stage 60 vapor flow times stage 42 latent heat, factor 1.02.",
            value: function (m) { return m.reboilerMW; }, digits: 2 }
        ]
      },
      scale: {
        id: "scale", label: "Scale", cycle: true,
        kpis: [
          { id: "product_t_day", label: "Product mass", unit: "t/day",
            basis: "Product kg/h times 24 h/day, divided by 1000 kg/t.",
            value: function (m) { return m.productTDay; }, digits: 1 },
          { id: "trucks_day", label: "Tanker trucks filled", unit: "trucks/day",
            basis: "Product t/day divided by 25 t per tanker truck.",
            value: function (m) { return m.trucksDay; }, digits: 1 },
          { id: "homes_heated", label: "Homes heated by reboiler duty", unit: "homes",
            basis: "Reboiler MW times 1000 kW/MW, divided by 2 kW per home.",
            value: function (m) { return m.homesHeated; }, digits: 0 }
        ]
      },
      impact: {
        id: "impact", label: "Impact", cycle: false, extensible: true,
        note: "P25-ready registry entry. Addition to the toggle cycle is a one-line change to KPI_LENSES.order.",
        kpis: [
          { id: "mw_per_ton", label: "Reboiler energy per ton", unit: "MWh/t",
            basis: "Reboiler MW divided by product t/h. Energy basis only.",
            value: function (m) { return m.mwPerTon; }, digits: 3 },
          { id: "purge_carbon_loss_pct", label: "Purge carbon loss", unit: "%",
            basis: "Carbon in purge s26 divided by carbon in purge s26 plus methanol carbon in s43, times 100.",
            value: function (m) { return m.purgeCarbonLossPct; }, digits: 2 },
          { id: "operating_margin", label: "Indicative Operating Margin", unit: "USD/h",
            basis: "OPEX only; excludes CAPEX. Basis: product t/h times a price input in USD/t, minus reboiler MWh/h times an energy price input in USD/MWh. Price inputs live in KPI_LENSES.impactAssumptions and need confirmation before display.",
            value: function (m) { return m.operatingMarginUsdH; }, digits: 0 }
        ],
        impactAssumptions: { productPriceUsdPerT: null, energyPriceUsdPerMwh: null }
      }
    }
  };

  // Each entry holds exactly two sentences and one Rung 1 step key.
  // A later copy swap replaces text in this table only.
  var FIRST_SHIFT_FRAMING = [
    { step: 1, key: "converter-t", title: "Reactor temperature decision",
      text: "A shift log shows conversion falling after a cool night, and a temperature raise looks like a fast fix. Past the peak, equilibrium caps conversion and extra heat buys less methanol at higher risk." },
    { step: 2, key: "flash-p", title: "Loop pressure decision",
      text: "A gauge shows loop pressure drifting down, and lower pressure eases load on rotating equipment. Lower pressure also weakens condensation and reaction driving force, so separation and conversion move in the opposite direction." },
    { step: 3, key: "purge-phi", title: "Purge vent decision",
      text: "Closing a purge vent keeps more hydrogen in the loop, and a first glance suggests a clear gain. Inert gas then builds up pass after pass, dilutes reactants, and pushes conversion down until venting restores balance." },
    { step: 4, key: "separation", title: "Column purity decision",
      text: "A product sample sits just under a purity target, and extra reboiler heat looks like a direct cure. Extra heat raises energy cost across a full shift, so a small purity gain can carry a large utility bill." }
  ];

  var state = { lens: "plant", tC: DEFAULT_T_C, metrics: null };

  function $(sel, root) {
    try { return (root || document).querySelector(sel); } catch (e) { return null; }
  }
  function isNum(v) { return typeof v === "number" && isFinite(v); }
  function fmt(v, d) {
    if (!isNum(v)) return "pending";
    return Number(v).toLocaleString("en-US", {
      minimumFractionDigits: d, maximumFractionDigits: d });
  }
  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }

  function solvedState(detail) {
    var st = null;
    try {
      if (detail && detail.state) st = detail.state;
      else if (detail && (detail.streams || detail.variables)) st = detail;
      if (!st && typeof window.__EO_STATE__ !== "undefined") st = window.__EO_STATE__;
      if (!st && window.__eo && typeof window.__eo.getState === "function") st = window.__eo.getState();
    } catch (e) { st = null; }
    return st;
  }
  function streamById(st, id) {
    if (!st || !st.streams) return null;
    for (var i = 0; i < st.streams.length; i++) {
      if (st.streams[i] && st.streams[i].id === id) return st.streams[i];
    }
    return null;
  }
  function varById(st, id) {
    if (!st || !st.variables) return null;
    for (var i = 0; i < st.variables.length; i++) {
      if (st.variables[i] && st.variables[i].id === id) return st.variables[i];
    }
    return null;
  }
  function zOf(s, idx) {
    if (!s) return null;
    if (Array.isArray(s.z) && isNum(s.z[idx])) return s.z[idx];
    if (s.z && isNum(s.z[SPECIES[idx]])) return s.z[SPECIES[idx]];
    return null;
  }
  function nOf(s, idx) {
    if (!s) return null;
    if (Array.isArray(s.comp) && isNum(s.comp[idx])) return s.comp[idx];
    if (s.comp && isNum(s.comp[SPECIES[idx]])) return s.comp[SPECIES[idx]];
    var z = zOf(s, idx);
    return (z != null && isNum(s.F)) ? s.F * z : null;
  }
  function carbonFlow(s) {
    if (!s) return null;
    var total = 0, seen = false;
    [1, 2, 3, 7].forEach(function (idx) {
      var v = nOf(s, idx);
      if (isNum(v)) { total += v; seen = true; }
    });
    return seen ? total : null;
  }
  function reboilerMW(st) {
    var v = varById(st, "t402.stage60.V");
    var s42 = streamById(st, "s42");
    if (!v || !isNum(v.value) || !s42) return null;
    var x = zOf(s42, MEOH_INDEX);
    if (x == null) return null;
    var dh = x * 35200 + (1 - x) * 40650;
    return v.value * dh * 1.02 / 3.6e6;
  }

  function computeMetrics(st) {
    var m = { tC: state.tC, meohKmolH: null, productKgH: null,
      productTDay: null, trucksDay: null, reboilerMW: null,
      homesHeated: null, mwPerTon: null, purgeCarbonLossPct: null,
      operatingMarginUsdH: null };
    if (!st) return m;
    var s20 = streamById(st, "s20");
    if (s20 && isNum(s20.T)) m.tC = s20.T - 273.15;
    var tv = varById(st, "s20.T");
    if (tv && isNum(tv.value)) m.tC = tv.value - 273.15;
    state.tC = m.tC;
    m.meohKmolH = nOf(streamById(st, "s43"), MEOH_INDEX);
    if (isNum(m.meohKmolH)) {
      m.productKgH = m.meohKmolH * MEOH_MOLAR_MASS_KG_PER_KMOL;
      m.productTDay = m.productKgH * 24 / 1000;
      m.trucksDay = m.productTDay / 25;
    }
    m.reboilerMW = reboilerMW(st);
    if (isNum(m.reboilerMW)) m.homesHeated = m.reboilerMW * 1000 / 2;
    if (isNum(m.reboilerMW) && isNum(m.productTDay) && m.productTDay > 0) {
      m.mwPerTon = m.reboilerMW / (m.productTDay / 24);
    }
    var purgeC = carbonFlow(streamById(st, "s26"));
    if (isNum(purgeC) && isNum(m.meohKmolH) && (purgeC + m.meohKmolH) > 0) {
      m.purgeCarbonLossPct = purgeC / (purgeC + m.meohKmolH) * 100;
    }
    var a = KPI_LENSES.lenses.impact.impactAssumptions;
    if (a && isNum(a.productPriceUsdPerT) && isNum(a.energyPriceUsdPerMwh)
        && isNum(m.productTDay) && isNum(m.reboilerMW)) {
      m.operatingMarginUsdH = (m.productTDay / 24) * a.productPriceUsdPerT
        - m.reboilerMW * a.energyPriceUsdPerMwh;
    }
    return m;
  }

  // Schematic teaching curves, stated as shape only on the plot.
  // Rate rises with T_C. Equilibrium conversion falls with T_C.
  // Plotted conversion proxy is the lower of the two curves, and
  // the lower curve traces a volcano peak near the crossing point.
  function rateCurve(tC) { return 1 / (1 + Math.exp(-(tC - 238) / 17)); }
  function eqCurve(tC) { return 1 / (1 + Math.exp((tC - 262) / 19)); }
  function proxyCurve(tC) { return Math.min(rateCurve(tC), eqCurve(tC)); }

  function plotSvg(tC) {
    var W = 280, H = 150, L = 30, R = 8, T = 12, B = 24;
    var x0 = 190, x1 = 330;
    function X(t) { return L + (t - x0) / (x1 - x0) * (W - L - R); }
    function Y(v) { return (H - B) - v * (H - T - B); }
    function path(fn) {
      var d = "";
      for (var t = x0; t <= x1; t += 4) {
        d += (d ? " L" : "M") + X(t).toFixed(1) + " " + Y(fn(t)).toFixed(1);
      }
      return d;
    }
    var peakT = x0, peakV = -1;
    for (var t = x0; t <= x1; t += 1) {
      var v = proxyCurve(t);
      if (v > peakV) { peakV = v; peakT = t; }
    }
    var cur = Math.max(x0, Math.min(x1, isNum(tC) ? tC : DEFAULT_T_C));
    var s = "";
    s += "<svg viewBox=\"0 0 " + W + " " + H + "\" role=\"img\" aria-label=\"Speed vs Ceiling plot\" class=\"p19-plot-svg\">";
    s += "<line x1=\"" + L + "\" y1=\"" + (H - B) + "\" x2=\"" + (W - R) + "\" y2=\"" + (H - B) + "\" class=\"p19-axis\"/>";
    s += "<line x1=\"" + L + "\" y1=\"" + T + "\" x2=\"" + L + "\" y2=\"" + (H - B) + "\" class=\"p19-axis\"/>";
    s += "<path d=\"" + path(rateCurve) + "\" class=\"p19-curve-rate\" fill=\"none\"/>";
    s += "<path d=\"" + path(eqCurve) + "\" class=\"p19-curve-eq\" fill=\"none\"/>";
    s += "<path d=\"" + path(proxyCurve) + "\" class=\"p19-curve-proxy\" fill=\"none\"/>";
    s += "<circle cx=\"" + X(peakT) + "\" cy=\"" + Y(peakV) + "\" r=\"3.5\" class=\"p19-peak\"/>";
    s += "<line x1=\"" + X(cur) + "\" y1=\"" + T + "\" x2=\"" + X(cur) + "\" y2=\"" + (H - B) + "\" class=\"p19-marker\"/>";
    s += "<circle cx=\"" + X(cur) + "\" cy=\"" + Y(proxyCurve(cur)) + "\" r=\"3.5\" class=\"p19-current\"/>";
    s += "<text x=\"" + L + "\" y=\"" + (H - 8) + "\" class=\"p19-plot-text\">190 degC</text>";
    s += "<text x=\"" + (W - R - 44) + "\" y=\"" + (H - 8) + "\" class=\"p19-plot-text\">330 degC</text>";
    s += "<text x=\"" + (W - R - 58) + "\" y=\"" + (T + 8) + "\" class=\"p19-plot-text\">Speed</text>";
    s += "<text x=\"" + (W - R - 58) + "\" y=\"" + (T + 22) + "\" class=\"p19-plot-text\">Ceiling</text>";
    s += "</svg>";
    return s;
  }

  function renderStrip() {
    var host = $("#panel-overview");
    if (!host || document.getElementById("p19-wonder-strip")) return;
    var wrap = el("section", "p19-strip-wrap");
    wrap.id = "p19-wonder-strip";
    wrap.setAttribute("aria-label", "Where This Molecule Goes");
    var title = el("h2", "p19-strip-title", "Where This Molecule Goes");
    wrap.appendChild(title);
    var row = el("div", "p19-strip");
    DESTINATIONS.forEach(function (d, i) {
      if (i > 0) row.appendChild(el("span", "p19-arrow", "\u2192"));
      var chip = el("div", "p19-chip" + (i === 0 ? " p19-chip-source" : ""));
      chip.appendChild(el("span", "p19-chip-label", d.label));
      chip.appendChild(el("span", "p19-chip-note", d.note));
      row.appendChild(chip);
    });
    wrap.appendChild(row);
    host.appendChild(wrap);
  }

  function currentRung() {
    try {
      if (window.ProgressiveUI && typeof window.ProgressiveUI.getRung === "function") {
        var pr = Number(window.ProgressiveUI.getRung() || 0);
        if (pr >= 1 && pr <= 4) return pr;
      }
      var body = document.body && document.body.getAttribute("data-rung");
      if (body && Number(body) >= 1 && Number(body) <= 4) return Number(body);
      var q = new URLSearchParams(location.search).get("rung");
      if (q && Number(q) >= 1 && Number(q) <= 4) return Number(q);
    } catch (e) {}
    return 0;
  }

  // P27: rung visit tracking, Step indicator sync, and the
  // progressive exit link scope. A visited rung is one rung
  // value (1 to 4) recorded in sessionStorage under the key
  // p27-rungs-visited, stored as a JSON array.
  function recordRungVisit(rung) {
    if (!(rung >= 1 && rung <= 4)) return 0;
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
    if (document.body && rung >= 1 && rung <= 4) {
      document.body.setAttribute("data-p27-step", String(rung));
    }
    document.querySelectorAll("[data-p19-step], [data-p25-step]").forEach(function (n) {
      var step = Number(n.getAttribute("data-p19-step") || n.getAttribute("data-p25-step"));
      var on = step === rung;
      n.classList.toggle("p27-step-active", on);
      if (on) n.setAttribute("aria-current", "step");
      else n.removeAttribute("aria-current");
    });
    return recordRungVisit(rung);
  }
  // P27: the Exit to Full Plant link (a.progressive-exit in
  // index.html) has no meaning on Overview before a rung is
  // chosen, so hide it there and restore it once a rung is
  // present. Only an inline display set by this function is
  // ever cleared, tracked by data-p27-hidden.
  function syncProgressiveExit() {
    var links = document.querySelectorAll("a.progressive-exit, .progressive-exit");
    if (!links.length) return;
    var hasRung = false;
    try { hasRung = new URLSearchParams(location.search).has("rung"); } catch (e) {}
    var hash = (location.hash || "").replace(/^#/, "");
    var onOverview = hash === "" || hash === "overview" || hash === "panel-overview";
    links.forEach(function (a) {
      if (!hasRung && onOverview) {
        a.setAttribute("data-p27-hidden", "1");
        a.style.display = "none";
      } else if (a.getAttribute("data-p27-hidden") === "1") {
        a.style.display = "";
        a.removeAttribute("data-p27-hidden");
      }
    });
  }
  function syncRungState() {
    var rung = currentRung();
    syncStepIndicators(rung);
    syncProgressiveExit();
    return rung;
  }

  function renderShift() {
    var old = document.getElementById("p19-first-shift");
    if (currentRung() !== 1) { if (old) old.remove(); return; }
    if (old) return;
    var host = $("#rung-chemistry") || $("#panel-overview");
    if (!host) return;
    var wrap = el("section", "p19-shift");
    wrap.id = "p19-first-shift";
    wrap.setAttribute("aria-label", "Your First Shift");
    wrap.appendChild(el("h3", "p19-shift-title", "Your First Shift"));
    FIRST_SHIFT_FRAMING.forEach(function (f) {
      var item = el("div", "p19-shift-item");
      item.setAttribute("data-p19-step", String(f.step));
      item.setAttribute("data-p19-key", f.key);
      item.appendChild(el("strong", "p19-shift-step",
        "Step " + f.step + ": " + f.title + ". "));
      item.appendChild(el("span", "p19-shift-text", f.text));
      wrap.appendChild(item);
    });
    host.appendChild(wrap);
  }

  function mountPoint() {
    return $("#inspector") || $("#progressive-pin-drawer")
      || $("#panel-overview") || document.body;
  }

  function renderPanel() {
    var host = mountPoint();
    if (!host) return;
    var wrap = document.getElementById("p19-wonder-panel");
    if (!wrap) {
      wrap = el("section", "p19-panel");
      wrap.id = "p19-wonder-panel";
      wrap.setAttribute("aria-label", "Speed vs Ceiling and KPI lens");
      var head = el("div", "p19-panel-head");
      head.appendChild(el("h3", "p19-panel-title", "Speed vs Ceiling"));
      var toggle = el("button", "p19-lens-toggle", "Lens: Plant");
      toggle.type = "button";
      toggle.id = "p19-lens-toggle";
      toggle.setAttribute("aria-label", "Switch KPI lens");
      toggle.addEventListener("click", function () {
        var order = KPI_LENSES.order;
        var i = order.indexOf(state.lens);
        state.lens = order[(i + 1) % order.length];
        renderPanel();
      });
      head.appendChild(toggle);
      wrap.appendChild(head);
      var plot = el("div", "p19-plot");
      plot.id = "p19-rate-eq-plot";
      wrap.appendChild(plot);
      wrap.appendChild(el("p", "p19-plot-note",
        "Curves show shape only. Solved plant values come from the latest solve. Peak marks the crossing of rate speed and equilibrium ceiling."));
      var kpis = el("div", "p19-kpis");
      kpis.id = "p19-kpis";
      wrap.appendChild(kpis);
      host.appendChild(wrap);
    } else if (wrap.parentNode !== host && host.id === "progressive-pin-drawer"
               && wrap.parentNode === document.body) {
      host.appendChild(wrap);
    }
    var plotHost = document.getElementById("p19-rate-eq-plot");
    if (plotHost) plotHost.innerHTML = plotSvg(state.tC);
    var toggleBtn = document.getElementById("p19-lens-toggle");
    var lens = KPI_LENSES.lenses[state.lens] || KPI_LENSES.lenses.plant;
    if (toggleBtn) toggleBtn.textContent = "Lens: " + lens.label;
    var kpiHost = document.getElementById("p19-kpis");
    if (kpiHost) {
      kpiHost.innerHTML = "";
      var m = state.metrics || computeMetrics(solvedState(null));
      lens.kpis.slice(0, 4).forEach(function (k) {
        var card = el("div", "p19-kpi");
        card.setAttribute("data-p19-kpi", k.id);
        card.title = k.basis;
        card.appendChild(el("span", "p19-kpi-value", fmt(k.value(m), k.digits) + " " + k.unit));
        card.appendChild(el("span", "p19-kpi-label", k.label));
        card.appendChild(el("span", "p19-kpi-basis", k.basis));
        kpiHost.appendChild(card);
      });
    }
  }

  function render() {
    renderStrip();
    renderPanel();
    renderShift();
    syncRungState();
  }

  function applySolved(detail) {
    state.metrics = computeMetrics(solvedState(detail));
    render();
  }

  function init() {
    render();
    document.addEventListener("eo:solved", function (ev) {
      applySolved(ev && ev.detail ? ev.detail : null);
    });
    document.addEventListener("input", function (ev) {
      var t = ev && ev.target;
      if (!t || t.type !== "range") return;
      var v = Number(t.value);
      if (!isNum(v)) return;
      var min = Number(t.min), max = Number(t.max);
      if (isNum(min) && isNum(max) && min >= 150 && max <= 400) {
        state.tC = v;
        var plotHost = document.getElementById("p19-rate-eq-plot");
        if (plotHost) plotHost.innerHTML = plotSvg(state.tC);
      }
    });
    window.addEventListener("hashchange", function () { renderShift(); syncRungState(); });
    window.addEventListener("popstate", function () { renderShift(); syncRungState(); });
    try {
      if (document.body && window.MutationObserver) {
        var obs = new MutationObserver(function () { renderShift(); syncRungState(); });
        obs.observe(document.body, { attributes: true, attributeFilter: ["data-rung"] });
      }
    } catch (e) {}
    applySolved(null);
  }

  window.P19Wonder = {
    currentRung: currentRung,
    recordRungVisit: recordRungVisit,
    syncStepIndicators: syncStepIndicators,
    syncProgressiveExit: syncProgressiveExit,
    syncRungState: syncRungState,
    KPI_LENSES: KPI_LENSES,
    FIRST_SHIFT_FRAMING: FIRST_SHIFT_FRAMING,
    DESTINATIONS: DESTINATIONS,
    render: render,
    applySolved: applySolved
  };

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else { init(); }
})();

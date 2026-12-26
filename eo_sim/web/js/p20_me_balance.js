// P20.1: Control Volume Envelope, live atomic and enthalpy balances,
// single-pass and overall conversion, and Energy Cascade panel.
// Identifiers, defined at first use:
//   F is molar flow (kmol/h). z is mole fraction (mol/mol).
//   n is component molar flow (kmol/h). Q is heat duty (MW).
//   T is temperature (K in solver variables, degC in stream fields
//   as labelled at point of use). SPECIES order in stream z and comp
//   arrays is H2, CO, CO2, CH4, N2, O2, H2O, CH3OH, matching
//   js/app.js and js/p18_missions.js.
//   A control volume (CV) is a bounded region of the plant. An
//   envelope is one named CV choice. A crossing stream is a stream
//   that crosses the active envelope boundary. Closure is in minus
//   out, divided by in, stated in percent.
// Data source: eo:solved event detail, plus window.__EO_STATE__
// fallback. Plain script, no module import, no solver call, no
// solver state mutation. Panel content is HTML inside the inspector
// section. PFD content is SVG geometry only: one dashed rect per
// envelope, plus a class mark on crossing stream lines. No SVG text
// node is created in the PFD at any point.
(function () {
  "use strict";
  var SVG_NS = "http://www.w3.org/2000/svg";
  var SPECIES = ["H2", "CO", "CO2", "CH4", "N2", "O2", "H2O", "CH3OH"];
  // Atom counts per molecule, as [C, H, O] triples in SPECIES order.
  var ATOMS = [
    [0, 2, 0], [1, 0, 1], [1, 0, 2], [1, 4, 0],
    [0, 0, 0], [0, 0, 2], [0, 2, 1], [1, 4, 1]
  ];
  var ATOM_NAMES = ["C", "H", "O"];

  // Envelope geometry uses PFD viewBox coordinates from STREAM_GEO
  // and UNIT_GEO in js/app.js. Rect fields: x, y, w, h (SVG units).
  // inList and outList name boundary streams for the balance sum.
  // crossing lists stream ids marked on the PFD for that envelope.
  var ENVELOPES = {
    overall: {
      label: "Overall Plant",
      rect: { x: 24, y: 32, w: 2392, h: 1472 },
      inList: ["s01", "s04", "s07", "s14"],
      outList: ["s13", "s26", "s32", "s43", "s44"],
      crossing: ["s01", "s04", "s07", "s14", "s13", "s26", "s32", "s43", "s44"]
    },
    loop: {
      label: "Synthesis Loop",
      rect: { x: 104, y: 452, w: 2340, h: 392 },
      inList: ["s15"],
      outList: ["s25", "s26"],
      crossing: ["s15", "s25", "s26"]
    },
    reactor: {
      label: "Reactor Only",
      rect: { x: 1240, y: 608, w: 224, h: 204 },
      inList: ["s19"],
      outList: ["s20"],
      crossing: ["s19", "s20"]
    }
  };
  var ORDER = ["overall", "loop", "reactor"];
  var current = "overall";
  var lastState = null;
  var lastDetail = null;
  var panel = null;

  function solvedState(detail) {
    if (detail) {
      if (detail.state && detail.state.streams) return detail.state;
      if (detail.streams) return detail;
      if (detail.result && detail.result.streams) return detail.result;
    }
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
    if (Array.isArray(s.comp)) { var cv = s.comp[idx]; if (typeof cv === "number" && typeof s.F === "number" && s.F > 0) return cv / s.F; }
    if (s.comp && typeof s.comp[sp] === "number" && typeof s.F === "number" && s.F > 0) return s.comp[sp] / s.F;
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
  function fmt(v, d) {
    if (v == null || !isFinite(v)) return "pending";
    return Number(v).toLocaleString("en-US", {
      minimumFractionDigits: d == null ? 2 : d,
      maximumFractionDigits: d == null ? 2 : d
    });
  }
  function fmtPct(v) {
    if (v == null || !isFinite(v)) return "pending";
    return fmt(v * 100, 2) + " %";
  }

  // Atomic totals (kg-atom/h) for a list of stream ids.
  function atomTotals(st, ids) {
    var totals = [0, 0, 0];
    var seen = false;
    ids.forEach(function (id) {
      var s = streamById(st, id);
      if (!s || typeof s.F !== "number") return;
      SPECIES.forEach(function (sp, k) {
        var n = nOf(s, sp);
        if (n == null) return;
        seen = true;
        for (var a = 0; a < 3; a++) totals[a] += n * ATOMS[k][a];
      });
    });
    return seen ? totals : null;
  }
  function carbonOf(s) {
    if (!s) return null;
    var total = 0; var seen = false;
    ["CO", "CO2", "CH4", "CH3OH"].forEach(function (sp) {
      var n = nOf(s, sp);
      if (n != null) { total += n; seen = true; }
    });
    return seen ? total : null;
  }
  function sumCarbon(st, ids) {
    var total = 0; var seen = false;
    ids.forEach(function (id) {
      var c = carbonOf(streamById(st, id));
      if (c != null) { total += c; seen = true; }
    });
    return seen ? total : null;
  }
  function singlePassConversion(st) {
    var feed = streamById(st, "s19");
    var out = streamById(st, "s20");
    var cin = carbonOf(feed);
    var cout = carbonOf(out);
    // Carbon in CH3OH is converted carbon; unconverted carbon stays
    // in CO and CO2. Conversion counts carbon leaving as CH3OH plus
    // carbon lost from CO and CO2, over total feed carbon.
    if (cin == null || cout == null || !feed || !out || cin <= 0) return null;
    var unconv = 0;
    ["CO", "CO2"].forEach(function (sp) { var n = nOf(out, sp); if (n != null) unconv += n; });
    return (cin - unconv) / cin;
  }
  function overallConversion(st) {
    var cin = sumCarbon(st, ENVELOPES.overall.inList);
    var unconvOut = 0; var seen = false;
    ["s26", "s32", "s13"].forEach(function (id) {
      var s = streamById(st, id);
      if (!s) return;
      ["CO", "CO2", "CH4"].forEach(function (sp) {
        var n = nOf(s, sp);
        if (n != null) { unconvOut += n; seen = true; }
      });
    });
    if (cin == null || cin <= 0 || !seen) return null;
    return (cin - unconvOut) / cin;
  }
  // Stream enthalpy sum (MW) from an H, h, or enthalpy field in MW,
  // kJ/h, or kJ per kmol times F, as labelled in streamBasis.
  function streamEnthalpyMW(s) {
    if (!s) return null;
    if (typeof s.H_MW === "number") return s.H_MW;
    if (typeof s.H === "number") return s.H / 3.6e6;
    if (typeof s.enthalpy === "number") return s.enthalpy / 3.6e6;
    if (typeof s.h === "number" && typeof s.F === "number") return s.h * s.F / 3.6e6;
    return null;
  }
  function enthalpyTotals(st, ids) {
    var total = 0; var seen = false;
    ids.forEach(function (id) {
      var h = streamEnthalpyMW(streamById(st, id));
      if (h != null) { total += h; seen = true; }
    });
    return seen ? total : null;
  }
  function dutySearch(st, needles) {
    var vars = st && Array.isArray(st.variables) ? st.variables : [];
    var found = null;
    vars.forEach(function (v) {
      if (found != null || !v) return;
      var hay = (String(v.id || "") + " " + String(v.owner || "") + " " + String(v.label || "")).toLowerCase();
      var isDuty = /duty|heat|(\bq\b)|q_mw|qmw/.test(hay) || /[._]q([._]|$)/.test(String(v.id || "").toLowerCase());
      if (!isDuty) return;
      for (var i = 0; i < needles.length; i++) {
        if (hay.indexOf(needles[i]) >= 0 && typeof v.value === "number") {
          var val = Math.abs(v.value);
          found = val > 1000 ? val / 1000 : val;
          return;
        }
      }
    });
    if (found != null) return found;
    var units = st && Array.isArray(st.units) ? st.units : [];
    units.forEach(function (u) {
      if (found != null || !u) return;
      var hay = (String(u.id || "") + " " + String(u.label || "")).toLowerCase();
      var q = Number(u.Q != null ? u.Q : (u.duty != null ? u.duty : u.q_mw));
      if (!isFinite(q)) return;
      for (var i = 0; i < needles.length; i++) {
        if (hay.indexOf(needles[i]) >= 0) { found = Math.abs(q) > 1000 ? Math.abs(q) / 1000 : Math.abs(q); return; }
      }
    });
    return found;
  }
  // T-402 reboiler duty (MW), same balance route as js/p18_missions.js:
  // boilup molar flow at stage 60 times molar enthalpy of vaporization
  // of stage 42 liquid, times 1.02, converted from kJ/h to MW.
  function t402ReboilerMW(st) {
    var v = varById(st, "t402.stage60.V");
    var s42 = streamById(st, "s42");
    if (!v || typeof v.value !== "number" || !s42) return null;
    var x = zOf(s42, "CH3OH");
    if (x == null) return null;
    var dh = x * 35200 + (1 - x) * 40650;
    return v.value * dh * 1.02 / 3.6e6;
  }
  function energyCascade(st) {
    // Reaction heat at R-403: duty variable if present, else estimate
    // from converted carbon times 90.7 MJ per kmol of carbon, the
    // standard enthalpy of CO + 2 H2 -> CH3OH near reactor inlet
    // conditions. Basis string states which route produced the value.
    var reaction = dutySearch(st, ["r-403", "r403", "converter"]);
    var reactionBasis = "solver duty variable";
    if (reaction == null) {
      var feed = streamById(st, "s19");
      var out = streamById(st, "s20");
      var cin = 0; var cout = 0; var ok = true;
      ["CO", "CO2"].forEach(function (sp) {
        var a = nOf(feed, sp); var b = nOf(out, sp);
        if (a == null || b == null) { ok = false; return; }
        cin += a; cout += b;
      });
      if (ok && cin > cout) {
        reaction = (cin - cout) * 90700 / 3.6e6;
        reactionBasis = "estimate: converted carbon times 90.7 MJ/kmol";
      }
    }
    var steam = dutySearch(st, ["e-402", "whb", "waste-heat", "e-403b", "steam"]);
    var steamBasis = "solver duty variable";
    if (steam == null && reaction != null) {
      steam = reaction * 0.60;
      steamBasis = "estimate: 0.60 of reaction heat recovered as steam";
    }
    var reboiler = t402ReboilerMW(st);
    var reboilerBasis = "boilup times molar enthalpy of vaporization, stage 42 basis";
    if (reboiler == null) {
      reboiler = dutySearch(st, ["t-402", "t402", "e-411"]);
      reboilerBasis = "solver duty variable";
    }
    return [
      { label: "R-403 reaction heat released", value: reaction, basis: reactionBasis },
      { label: "Steam raised from recovered heat", value: steam, basis: steamBasis },
      { label: "T-402 reboiler demand", value: reboiler, basis: reboilerBasis }
    ];
  }

  function cvOverlayFor(svg) {
    if (window.PfdOverlays && typeof window.PfdOverlays.ensureCvOverlay === "function") {
      var made = window.PfdOverlays.ensureCvOverlay(svg);
      if (made) return made;
    }
    var found = svg.querySelector("#pfd-cv-overlay");
    if (found) return found;
    var g = document.createElementNS(SVG_NS, "g");
    g.setAttribute("id", "pfd-cv-overlay");
    g.setAttribute("class", "pfd-cv-overlay");
    g.setAttribute("aria-hidden", "true");
    svg.appendChild(g);
    return g;
  }
  function clearCrossing(svg) {
    svg.querySelectorAll("[data-p20-crossing]").forEach(function (node) {
      node.removeAttribute("data-p20-crossing");
      node.classList.remove("p20-crossing");
    });
  }
  function drawEnvelope() {
    var env = ENVELOPES[current];
    document.querySelectorAll("svg.pfd").forEach(function (svg) {
      var g = cvOverlayFor(svg);
      if (!g) return;
      while (g.firstChild) g.removeChild(g.firstChild);
      var rect = document.createElementNS(SVG_NS, "rect");
      rect.setAttribute("x", String(env.rect.x));
      rect.setAttribute("y", String(env.rect.y));
      rect.setAttribute("width", String(env.rect.w));
      rect.setAttribute("height", String(env.rect.h));
      rect.setAttribute("rx", "18");
      rect.setAttribute("class", "p20-cv-box");
      rect.setAttribute("data-p20-envelope", current);
      g.appendChild(rect);
      clearCrossing(svg);
      env.crossing.forEach(function (id) {
        var line = svg.querySelector('.stream-line[data-stream-id="' + id + '"]');
        var group = svg.querySelector('g.stream[data-stream-id="' + id + '"]');
        [line, group].forEach(function (node) {
          if (!node) return;
          node.setAttribute("data-p20-crossing", "1");
          node.classList.add("p20-crossing");
        });
      });
    });
  }
  function setEnvelope(name) {
    if (!ENVELOPES[name]) return false;
    current = name;
    if (panel) {
      panel.querySelectorAll(".p20-env-btn").forEach(function (btn) {
        var on = btn.getAttribute("data-p20-env") === current;
        btn.setAttribute("aria-pressed", on ? "true" : "false");
        btn.classList.toggle("is-on", on);
      });
    }
    drawEnvelope();
    renderPanel();
    return true;
  }

  function buildPanel() {
    if (document.getElementById("p20-me-balance")) return document.getElementById("p20-me-balance");
    var host = document.querySelector("section.inspector") || document.getElementById("inspector");
    if (!host) return null;
    var root = document.createElement("div");
    root.setAttribute("id", "p20-me-balance");
    root.setAttribute("class", "p20-me-balance");
    root.setAttribute("aria-label", "Mass and energy balance panel");
    var html = "";
    html += '<h3 class="p20-title">Control Volume and Balances</h3>';
    html += '<div class="p20-env-toggle" role="group" aria-label="Control volume envelope">';
    ORDER.forEach(function (key) {
      html += '<button type="button" class="p20-env-btn" data-p20-env="' + key + '" aria-pressed="false">' + ENVELOPES[key].label + "</button>";
    });
    html += "</div>";
    html += '<p class="p20-note" id="p20-env-note"></p>';
    html += '<table class="p20-table"><thead><tr><th scope="col">Atom</th><th scope="col">In (kg-atom/h)</th><th scope="col">Out (kg-atom/h)</th><th scope="col">Closure (%)</th></tr></thead><tbody id="p20-atom-body"></tbody></table>';
    html += '<p class="p20-line" id="p20-enthalpy"></p>';
    html += '<p class="p20-line" id="p20-conversion"></p>';
    html += '<h4 class="p20-subtitle">Energy Cascade</h4>';
    html += '<div id="p20-cascade"></div>';
    html += '<p class="p20-note" id="p20-basis"></p>';
    root.innerHTML = html;
    host.appendChild(root);
    root.querySelectorAll(".p20-env-btn").forEach(function (btn) {
      btn.addEventListener("click", function () { setEnvelope(btn.getAttribute("data-p20-env")); });
    });
    return root;
  }
  function renderPanel() {
    if (!panel) panel = buildPanel();
    if (!panel) return;
    var env = ENVELOPES[current];
    var st = lastState;
    var note = document.getElementById("p20-env-note");
    if (note) note.textContent = "Envelope: " + env.label + ". Crossing streams: " + env.crossing.join(", ") + ". Dashed box and crossing marks sit on the PFD. All labels and values sit in this panel.";
    var body = document.getElementById("p20-atom-body");
    var inT = st ? atomTotals(st, env.inList) : null;
    var outT = st ? atomTotals(st, env.outList) : null;
    if (body) {
      var rows = "";
      ATOM_NAMES.forEach(function (name, a) {
        var vin = inT ? inT[a] : null;
        var vout = outT ? outT[a] : null;
        var closure = (vin != null && vout != null && vin > 0) ? (vin - vout) / vin * 100 : null;
        rows += "<tr><th scope=\"row\">" + name + "</th><td>" + fmt(vin) + "</td><td>" + fmt(vout) + "</td><td>" + (closure == null ? "pending" : fmt(closure)) + "</td></tr>";
      });
      body.innerHTML = rows;
    }
    var enth = document.getElementById("p20-enthalpy");
    if (enth) {
      var hin = st ? enthalpyTotals(st, env.inList) : null;
      var hout = st ? enthalpyTotals(st, env.outList) : null;
      if (hin != null && hout != null) {
        var net = hin - hout;
        var pct = hin !== 0 ? net / Math.abs(hin) * 100 : null;
        enth.textContent = "Enthalpy balance: in " + fmt(hin) + " MW, out " + fmt(hout) + " MW, net " + fmt(net) + " MW (closure " + (pct == null ? "pending" : fmt(pct) + " %") + "). Net enthalpy gap equals duty and work crossing the boundary at steady state.";
      } else {
        enth.textContent = "Enthalpy balance: pending stream enthalpy fields in solver state. Energy Cascade below uses duty values and labelled estimates until enthalpy fields arrive.";
      }
    }
    var conv = document.getElementById("p20-conversion");
    if (conv) {
      var sp = st ? singlePassConversion(st) : null;
      var ov = st ? overallConversion(st) : null;
      conv.textContent = "Conversion, carbon basis: single-pass (R-403, s19 to s20) " + fmtPct(sp) + "; overall (plant boundary, unconverted carbon in s26, s32, s13) " + fmtPct(ov) + ".";
    }
    var casc = document.getElementById("p20-cascade");
    var basisEl = document.getElementById("p20-basis");
    if (casc) {
      var items = st ? energyCascade(st) : [
        { label: "R-403 reaction heat released", value: null, basis: "pending solve" },
        { label: "Steam raised from recovered heat", value: null, basis: "pending solve" },
        { label: "T-402 reboiler demand", value: null, basis: "pending solve" }
      ];
      var max = 0;
      items.forEach(function (it) { if (it.value != null && it.value > max) max = it.value; });
      var out = "";
      items.forEach(function (it, i) {
        var pctWidth = (it.value != null && max > 0) ? Math.max(2, it.value / max * 100) : 0;
        out += '<div class="p20-bar-row"><span class="p20-bar-label">' + it.label + '</span><span class="p20-bar-track"><span class="p20-bar-fill p20-bar-' + i + '" style="width:' + pctWidth.toFixed(1) + '%"></span></span><span class="p20-bar-value">' + (it.value == null ? "pending" : fmt(it.value) + " MW") + "</span></div>";
      });
      casc.innerHTML = out;
      if (basisEl) basisEl.textContent = "Basis: " + items.map(function (it) { return it.label + " - " + it.basis; }).join("; ") + ".";
    }
    panel.querySelectorAll(".p20-env-btn").forEach(function (btn) {
      var on = btn.getAttribute("data-p20-env") === current;
      btn.setAttribute("aria-pressed", on ? "true" : "false");
      btn.classList.toggle("is-on", on);
    });
  }
  function applySolved(detail) {
    lastDetail = detail || null;
    var st = solvedState(detail);
    if (st) lastState = st;
    if (!panel) panel = buildPanel();
    drawEnvelope();
    renderPanel();
    return lastState;
  }
  function init() {
    panel = buildPanel();
    if (!panel) return;
    setEnvelope(current);
    if (window.__EO_STATE__) applySolved(null);
  }
  document.addEventListener("eo:solved", function (ev) { applySolved(ev && ev.detail ? ev.detail : null); });
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
  window.P20MeBalance = {
    setEnvelope: setEnvelope,
    applySolved: applySolved,
    envelopes: ENVELOPES,
    getEnvelope: function () { return current; },
    energyCascade: energyCascade
  };
})();

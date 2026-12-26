// P23: Live ISO 10628-2 PFD data-overlay toggles.
// Flow / Loop-Scale overlay: stream line width scales with molar flow.
// Thermal / Heat-Duty overlay: equipment outline tint scales with
// temperature level or heat duty magnitude.
// Reserved layer for P20: g#pfd-cv-overlay stays empty in P23.
// Data source: eo:solved event detail, plus window.__EO_STATE__ fallback.
// Plain script, no module import, no solver call, no state mutation.
(function () {
  "use strict";
  var SVG_NS = "http://www.w3.org/2000/svg";
  var state = { flow: false, thermal: false, last: null };
  var BASE_WIDTH = 2.6;

  function solvedState(detail) {
    if (!detail) return window.__EO_STATE__ || null;
    if (detail.state && detail.state.streams) return detail.state;
    if (detail.streams) return detail;
    if (detail.result && detail.result.streams) return detail.result;
    return window.__EO_STATE__ || null;
  }
  function streamsOf(data) {
    return data && Array.isArray(data.streams) ? data.streams : [];
  }
  function freshFeedFlow(data, detail) {
    if (detail && Number(detail.referenceFlow) > 0) return Number(detail.referenceFlow);
    if (detail && Number(detail.freshFeedFlow) > 0) return Number(detail.freshFeedFlow);
    var list = streamsOf(data);
    for (var i = 0; i < list.length; i++) {
      if (list[i].id === "s01" && Number(list[i].F) > 0) return Number(list[i].F);
    }
    var min = null;
    list.forEach(function (s) {
      var f = Number(s.F);
      if (f > 0 && (min === null || f < min)) min = f;
    });
    return min;
  }
  function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }
  function fmtRatio(r) { return (r >= 10 ? r.toFixed(0) : r.toFixed(1)) + "x fresh feed"; }
  function fmtFlow(f) { return Number(f).toLocaleString("en-US", { maximumFractionDigits: 1 }) + " kmol/h"; }

  function ensureCvOverlay(svg) {
    if (!svg) return null;
    var found = svg.querySelector("#pfd-cv-overlay");
    if (found) return found;
    var g = document.createElementNS(SVG_NS, "g");
    g.setAttribute("id", "pfd-cv-overlay");
    g.setAttribute("class", "pfd-cv-overlay");
    g.setAttribute("data-reserved-for", "P20");
    g.setAttribute("data-overlay-reserved", "control-volume");
    g.setAttribute("aria-hidden", "true");
    svg.appendChild(g);
    return g;
  }
  function ensureAllCvOverlays() {
    document.querySelectorAll("svg.pfd").forEach(function (svg) { ensureCvOverlay(svg); });
  }
  function layer(svg, id, cls) {
    var found = svg.querySelector("#" + id);
    if (found) return found;
    var g = document.createElementNS(SVG_NS, "g");
    g.setAttribute("id", id);
    g.setAttribute("class", cls);
    g.setAttribute("aria-hidden", "true");
    var cv = ensureCvOverlay(svg);
    svg.insertBefore(g, cv);
    return g;
  }
  function clearLayer(svg, id) {
    var found = svg.querySelector("#" + id);
    if (found) found.parentNode.removeChild(found);
  }

  function applyFlow(data) {
    var ref = freshFeedFlow(data, state.lastDetail);
    document.querySelectorAll("svg.pfd").forEach(function (svg) {
      ensureCvOverlay(svg);
      clearLayer(svg, "pfd-flow-overlay");
      var badges = layer(svg, "pfd-flow-overlay", "pfd-overlay-layer pfd-flow-layer");
      streamsOf(data).forEach(function (s) {
        var f = Number(s.F);
        if (!(f > 0)) return;
        var line = svg.querySelector('.stream-line[data-stream-id="' + s.id + '"]');
        var group = svg.querySelector('g.stream[data-stream-id="' + s.id + '"]');
        var ratio = ref > 0 ? f / ref : 1;
        var width = clamp(BASE_WIDTH * Math.sqrt(ratio || 1), 1.2, 8);
        if (line) {
          line.style.strokeWidth = width.toFixed(2);
          line.setAttribute("data-overlay-flow-width", width.toFixed(2));
          line.setAttribute("data-overlay-flow-ratio", ratio.toFixed(3));
        }
        if (group) {
          group.setAttribute("data-overlay-flow-ratio", ratio.toFixed(3));
          group.classList.add("pfd-flow-on");
        }
        if (line && ratio >= 1.5) {
          try {
            var len = line.getTotalLength();
            var pt = line.getPointAtLength(len * 0.5);
            var text = document.createElementNS(SVG_NS, "text");
            text.setAttribute("x", String(pt.x + 8));
            text.setAttribute("y", String(pt.y - 8));
            text.setAttribute("class", "pfd-flow-badge-text");
            text.setAttribute("data-stream-id", s.id);
            text.textContent = fmtRatio(ratio);
            text.setAttribute("aria-label", s.id + " flow " + fmtFlow(f) + ", " + fmtRatio(ratio));
            badges.appendChild(text);
          } catch (e) { /* Path geometry unavailable before layout. Badge skip is safe. */ }
        }
      });
    });
  }
  function clearFlow() {
    document.querySelectorAll("svg.pfd").forEach(function (svg) {
      clearLayer(svg, "pfd-flow-overlay");
      svg.querySelectorAll(".stream-line").forEach(function (line) {
        line.style.strokeWidth = "";
        line.removeAttribute("data-overlay-flow-width");
        line.removeAttribute("data-overlay-flow-ratio");
      });
      svg.querySelectorAll("g.stream.pfd-flow-on").forEach(function (g) {
        g.classList.remove("pfd-flow-on");
        g.removeAttribute("data-overlay-flow-ratio");
      });
    });
  }

  function thermalScores(data) {
    var scores = {};
    var vars = data && Array.isArray(data.variables) ? data.variables : [];
    vars.forEach(function (v) {
      if (!v || !v.owner) return;
      var id = String(v.id || "");
      var label = String(v.label || "").toLowerCase();
      var val = Number(v.value);
      if (!Number.isFinite(val)) return;
      if (!scores[v.owner]) scores[v.owner] = { tempK: null, dutyMW: null };
      if (id.endsWith(".T") && val > 200 && val < 1500) {
        scores[v.owner].tempK = scores[v.owner].tempK === null ? val : Math.max(scores[v.owner].tempK, val);
      }
      if (/duty/.test(label) || /(^|[._])q($|[._])/.test(id.toLowerCase()) || /heat/.test(label)) {
        var mw = Math.abs(val) > 1000 ? Math.abs(val) / 1000 : Math.abs(val);
        scores[v.owner].dutyMW = scores[v.owner].dutyMW === null ? mw : Math.max(scores[v.owner].dutyMW, mw);
      }
    });
    var units = data && Array.isArray(data.units) ? data.units : [];
    units.forEach(function (u) {
      if (!u || !u.id) return;
      var t = Number(u.T != null ? u.T : (u.temperature != null ? u.temperature : u.tempK));
      var q = Number(u.Q != null ? u.Q : (u.duty != null ? u.duty : (u.heat_duty != null ? u.heat_duty : u.q_mw)));
      if (!scores[u.id]) scores[u.id] = { tempK: null, dutyMW: null };
      if (Number.isFinite(t) && t > 200 && t < 1500) scores[u.id].tempK = t;
      if (Number.isFinite(q)) scores[u.id].dutyMW = Math.abs(q);
    });
    return scores;
  }
  function thermalLevel(score) {
    var level = 0;
    if (score.tempK !== null) level = Math.max(level, clamp(Math.round((score.tempK - 300) / 60), 0, 5));
    if (score.dutyMW !== null) level = Math.max(level, clamp(Math.round(Math.log10(score.dutyMW + 1) * 3), 0, 5));
    return clamp(level, 0, 5);
  }
  function applyThermal(data) {
    var scores = thermalScores(data || {});
    document.querySelectorAll("svg.pfd").forEach(function (svg) {
      ensureCvOverlay(svg);
      svg.querySelectorAll("g.unit[data-unit-id]").forEach(function (g) {
        var uid = g.getAttribute("data-unit-id");
        var score = scores[uid];
        if (!score) return;
        var level = thermalLevel(score);
        if (level <= 0) return;
        g.classList.add("pfd-thermal-on");
        g.classList.add("pfd-thermal-" + level);
        g.setAttribute("data-overlay-thermal-level", String(level));
        if (score.tempK !== null) g.setAttribute("data-overlay-thermal-temp-c", (score.tempK - 273.15).toFixed(1));
        if (score.dutyMW !== null) g.setAttribute("data-overlay-thermal-duty-mw", score.dutyMW.toFixed(3));
      });
    });
  }
  function clearThermal() {
    document.querySelectorAll("g.unit.pfd-thermal-on").forEach(function (g) {
      for (var i = 1; i <= 5; i++) g.classList.remove("pfd-thermal-" + i);
      g.classList.remove("pfd-thermal-on");
      g.removeAttribute("data-overlay-thermal-level");
      g.removeAttribute("data-overlay-thermal-temp-c");
      g.removeAttribute("data-overlay-thermal-duty-mw");
    });
  }

  function syncButtons() {
    var flowBtn = document.getElementById("pfd-overlay-flow-toggle");
    var thBtn = document.getElementById("pfd-overlay-thermal-toggle");
    if (flowBtn) { flowBtn.setAttribute("aria-pressed", state.flow ? "true" : "false"); flowBtn.classList.toggle("is-on", state.flow); }
    if (thBtn) { thBtn.setAttribute("aria-pressed", state.thermal ? "true" : "false"); thBtn.classList.toggle("is-on", state.thermal); }
    var legend = document.getElementById("pfd-overlays-legend");
    if (legend) {
      var parts = [];
      if (state.flow) parts.push("Flow: line width by molar flow, badge shows ratio to fresh feed.");
      if (state.thermal) parts.push("Thermal: outline tint by temperature level or heat duty, flat tint only, ISO 10628-2 line art preserved.");
      legend.textContent = parts.join(" ");
      legend.hidden = parts.length === 0;
    }
    var host = document.getElementById("pfd-overlays-controls");
    if (host) host.setAttribute("data-flow-on", state.flow ? "1" : "0"), host.setAttribute("data-thermal-on", state.thermal ? "1" : "0");
  }
  var applying = false;
  var reapplyQueued = false;
  function applyAll() {
    if (applying) { reapplyQueued = true; return; }
    applying = true;
    if (observer) observer.disconnect();
    try {
      ensureAllCvOverlays();
      var data = solvedState(state.lastDetail) || state.last;
      if (state.flow && data) applyFlow(data); else if (!state.flow) clearFlow();
      if (state.thermal && data) applyThermal(data); else if (!state.thermal) clearThermal();
      ensureAllCvOverlays();
      syncButtons();
    } finally {
      applying = false;
      watchPfd();
      if (reapplyQueued) { reapplyQueued = false; scheduleApply(); }
    }
  }
  function setFlow(on) { state.flow = !!on; applyAll(); }
  function setThermal(on) { state.thermal = !!on; applyAll(); }

  function ensureControls() {
    if (document.getElementById("pfd-overlays-controls")) { syncButtons(); return; }
    var toolbar = document.querySelector(".pfd-toolbar");
    var pfd = document.getElementById("pfd");
    if (!toolbar && !pfd) return;
    var wrap = document.createElement("div");
    wrap.id = "pfd-overlays-controls";
    wrap.className = "pfd-overlays-controls";
    wrap.setAttribute("role", "group");
    wrap.setAttribute("aria-label", "PFD data overlays");
    wrap.setAttribute("data-p23-overlays", "1");
    var label = document.createElement("span");
    label.className = "pfd-overlays-label";
    label.textContent = "Overlays:";
    var b1 = document.createElement("button");
    b1.type = "button"; b1.id = "pfd-overlay-flow-toggle";
    b1.className = "pfd-overlay-toggle"; b1.textContent = "Flow / Loop-Scale";
    b1.setAttribute("aria-pressed", "false"); b1.setAttribute("data-pfd-overlay", "flow");
    b1.addEventListener("click", function () { setFlow(!state.flow); });
    var b2 = document.createElement("button");
    b2.type = "button"; b2.id = "pfd-overlay-thermal-toggle";
    b2.className = "pfd-overlay-toggle"; b2.textContent = "Thermal / Heat-Duty";
    b2.setAttribute("aria-pressed", "false"); b2.setAttribute("data-pfd-overlay", "thermal");
    b2.addEventListener("click", function () { setThermal(!state.thermal); });
    var legend = document.createElement("span");
    legend.id = "pfd-overlays-legend"; legend.className = "pfd-overlays-legend"; legend.hidden = true;
    legend.setAttribute("aria-live", "polite");
    wrap.appendChild(label); wrap.appendChild(b1); wrap.appendChild(b2); wrap.appendChild(legend);
    if (toolbar && toolbar.parentNode) toolbar.parentNode.insertBefore(wrap, toolbar.nextSibling);
    else if (pfd && pfd.parentNode) pfd.parentNode.insertBefore(wrap, pfd);
    syncButtons();
  }

  document.addEventListener("eo:solved", function (ev) {
    state.lastDetail = ev && ev.detail ? ev.detail : null;
    var data = solvedState(state.lastDetail);
    if (data) state.last = data;
    ensureControls();
    // PFD markup rebuild follows solve render. Reapply after rebuild settles.
    applyAll();
    setTimeout(applyAll, 0);
    setTimeout(applyAll, 50);
  });
  var observer = null;
  var observedHost = null;
  var applyScheduled = false;
  function isOverlayNode(node) {
    if (!node || node.nodeType !== 1) return false;
    if (node.id === "pfd-flow-overlay" || node.id === "pfd-cv-overlay") return true;
    var cls = String(node.getAttribute && node.getAttribute("class") || "");
    return /(^|\s)(pfd-overlay-layer|pfd-cv-overlay|pfd-flow-badge-text)(\s|$)/.test(cls);
  }
  function isOverlayMutation(m) {
    var nodes = [];
    m.addedNodes.forEach(function (n) { nodes.push(n); });
    m.removedNodes.forEach(function (n) { nodes.push(n); });
    if (!nodes.length) return true;
    if (m.target && isOverlayNode(m.target)) return true;
    return nodes.every(isOverlayNode);
  }
  function scheduleApply() {
    if (applyScheduled || applying) return;
    applyScheduled = true;
    setTimeout(function () {
      applyScheduled = false;
      if (applying) return;
      ensureControls();
      if (state.flow || state.thermal) applyAll(); else ensureAllCvOverlays();
    }, 0);
  }
  function watchPfd() {
    var host = document.getElementById("pfd");
    if (!host || !window.MutationObserver) return;
    if (observer && observedHost === host) {
      observer.observe(host, { childList: true, subtree: true });
      return;
    }
    if (observer) observer.disconnect();
    observedHost = host;
    observer = new MutationObserver(function (mutations) {
      if (applying) return;
      var external = mutations.some(function (m) { return !isOverlayMutation(m); });
      if (external) scheduleApply();
    });
    observer.observe(host, { childList: true, subtree: true });
  }
  function init() { ensureControls(); ensureAllCvOverlays(); watchPfd(); var data = solvedState(null); if (data) { state.last = data; } }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init); else init();
  window.PfdOverlays = { setFlow: setFlow, setThermal: setThermal, toggleFlow: function () { setFlow(!state.flow); }, toggleThermal: function () { setThermal(!state.thermal); }, apply: applyAll, ensureCvOverlay: ensureCvOverlay, ensureControls: ensureControls, state: state };
})();

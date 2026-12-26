// P28: Grade 12 UX lock. One header persona selector, rung launch CTAs
// with real visit tracking, Grade 12 subtraction, and the Story 1
// camera / inspector / anti-spoiler state machine.
// Contract: eo_sim/docs/ux/GRADE12_CONTRACT.md. Ledger: UX-001..UX-007.
// R-403 is the methanol converter (unit id "converter"). s20 is stream
// 20 (converter effluent), s43 is stream 43 (methanol product), s27 is
// stream 27 (recycle gas). T is temperature; values read in kelvin (K)
// from the solver state and shown in degrees Celsius (degC) and K.
"use strict";
(function () {
  var VISITS_KEY = "p28-rungs-visited";
  var story = { active: false, baseTemp: null, base: null, lockedViewBox: null, sliderHome: null };

  function $(s, r) { return (r || document).querySelector(s); }
  function $all(s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); }
  function persona() {
    var sel = document.getElementById("route-picker");
    return sel ? sel.value : "grade-12";
  }
  function isG12() { return persona() === "grade-12"; }

  /* ---------- UX-003: real rung visit tracking ---------- */
  function getVisits() {
    try {
      var v = JSON.parse(localStorage.getItem(VISITS_KEY) || "[]");
      return Array.isArray(v) ? v.filter(function (n) { return n >= 1 && n <= 4; }) : [];
    } catch (e) { return []; }
  }
  function renderProgress() {
    var n = getVisits().length;
    var el = document.getElementById("p23-progress");
    if (el) el.textContent = "Rungs visited: " + n + " of 4.";
    $all(".p23-rung").forEach(function (card, i) {
      var on = getVisits().indexOf(i + 1) >= 0;
      card.classList.toggle("p28-visited", on);
      var cta = card.querySelector(".p28-rung-cta");
      if (cta) cta.textContent = "Start Rung " + (i + 1) + (on ? " \u2713" : "");
    });
  }
  function recordVisit(n) {
    var v = getVisits();
    if (v.indexOf(n) < 0) { v.push(n); try { localStorage.setItem(VISITS_KEY, JSON.stringify(v)); } catch (e) {} }
    renderProgress();
  }

  /* ---------- UX-002: rung launch CTAs ---------- */
  function ensureCtas() {
    $all(".p23-rung").forEach(function (card, i) {
      if (card.querySelector(".p28-rung-cta")) return;
      var n = i + 1;
      var b = document.createElement("button");
      b.type = "button"; b.className = "p28-rung-cta btn primary";
      b.textContent = "Start Rung " + n;
      b.setAttribute("data-p28-rung-cta", String(n));
      b.addEventListener("click", function (ev) {
        ev.stopPropagation();
        recordVisit(n);
        if (window.ProgressiveUI && window.ProgressiveUI.enterRung) window.ProgressiveUI.enterRung(n);
        else location.href = "?rung=" + n + "#simulator";
      });
      card.appendChild(b);
    });
    // Remove the dead-end launcher copy on the R-403 balance card.
    $all(".p23-rung .p23-layer1").forEach(function (p) {
      if (p.textContent.indexOf("launcher cards below") >= 0) {
        p.textContent = p.textContent.replace(/\s*Open R-403 in the simulator from the launcher cards below\.?/, "");
      }
    });
    renderProgress();
  }

  /* ---------- UX-005: legend corner button + Full Plant link ---------- */
  function ensureLegendBtn() {
    if (document.getElementById("p28-legend-btn")) return;
    var panel = $(".pfd-toolbar") || $(".pfd-panel"); if (!panel) return;
    var b = document.createElement("button");
    b.type = "button"; b.id = "p28-legend-btn"; b.textContent = "?";
    b.title = "Symbols, pin legend, and sections A, B, C";
    b.setAttribute("aria-label", "Symbols, pin legend, and sections A, B, C");
    b.addEventListener("click", function () {
      var d = $(".symbols-details");
      if (d) { d.classList.toggle("p28-open"); if (d.classList.contains("p28-open")) d.open = true; }
    });
    panel.appendChild(b);
  }
  function ensureFullPlantLink() {
    if (document.getElementById("p28-full-plant-link")) return;
    var toolbar = $(".pfd-toolbar"); if (!toolbar) return;
    var a = document.createElement("a");
    a.id = "p28-full-plant-link"; a.href = "#simulator";
    a.textContent = "Full Plant (Advanced)"; a.className = "p28-full-plant-link";
    a.addEventListener("click", function (ev) {
      ev.preventDefault();
      endStory();
      if (window.ProgressiveUI && window.ProgressiveUI.exitToFullPlant) window.ProgressiveUI.exitToFullPlant();
    });
    toolbar.appendChild(a);
  }

  /* ---------- persona application ---------- */
  function applyPersona() {
    document.body.classList.toggle("p28-g12", isG12());
    if (!isG12()) endStory();
  }

  /* ---------- UX-004 / UX-007: Story 1 ---------- */
  function streamById(st, id) {
    if (!st || !st.streams) return null;
    for (var i = 0; i < st.streams.length; i++) if (st.streams[i].id === id) return st.streams[i];
    return null;
  }
  function metrics() {
    var m = { tempC: null, tempK: null, made: null, left: null };
    try {
      var st = window.__eo && window.__eo.getState && window.__eo.getState();
      var s20 = streamById(st, "s20"), s43 = streamById(st, "s43"), s27 = streamById(st, "s27");
      if (s20 && typeof s20.T === "number") { m.tempK = s20.T; m.tempC = s20.T - 273.15; }
      if (s43 && typeof s43.F === "number") m.made = s43.F;
      if (s27 && typeof s27.F === "number") m.left = s27.F;
    } catch (e) {}
    return m;
  }
  function fmt(v, d) { return (typeof v === "number" && isFinite(v)) ? v.toFixed(d) : "n/a"; }
  var SUMMARY_TITLES = {
    "R-403": "R-403 converter (Grade 12 summary)",
    "V-402": "V-402 flash separator (Grade 12 summary)",
    "T-402": "T-402 distillation column (Grade 12 summary)"
  };
  var FOCUS_TITLES = {
    "R-403": "Reactor R-403 focus view",
    "V-402": "Flash separator V-402 focus view",
    "T-402": "Distillation column T-402 focus view"
  };
  var summaryUnit = "R-403";
  var summaryActive = false;
  function setPfdHeader(text) {
    var h = document.querySelector(".pfd-panel h2"); if (!h) return;
    if (!h.getAttribute("data-p28-orig")) h.setAttribute("data-p28-orig", h.textContent);
    if (text) h.textContent = text;
    else if (h.getAttribute("data-p28-orig")) h.textContent = h.getAttribute("data-p28-orig");
  }
  function streamFlow(id) {
    try {
      var st = window.__eo && window.__eo.getState && window.__eo.getState();
      var s = streamById(st, id);
      return s && typeof s.F === "number" ? s.F : null;
    } catch (e) { return null; }
  }
  function streamPurity(id) {
    try {
      var st = window.__eo && window.__eo.getState && window.__eo.getState();
      var s = streamById(st, id);
      return s && s.z && typeof s.z[7] === "number" ? s.z[7] : null;
    } catch (e) { return null; }
  }
  function renderSummaryCard(unit) {
    var card = document.getElementById("p28-r403-card"); if (!card) return;
    if (!SUMMARY_TITLES[unit]) unit = "R-403";
    summaryUnit = unit;
    var rows;
    if (unit === "V-402") {
      rows = [["Separator Feed Flow", fmt(streamFlow("s22"), 1) + " kmol/h"],
              ["Vapor Flow from V-402", fmt(streamFlow("s23"), 1) + " kmol/h"],
              ["Crude Methanol Liquid Flow", fmt(streamFlow("s24"), 1) + " kmol/h"]];
    } else if (unit === "T-402") {
      rows = [["Refined Methanol Flow", fmt(streamFlow("s43"), 1) + " kmol/h"],
              ["Methanol Purity", fmt(streamPurity("s43"), 4) + " mol/mol"],
              ["Aqueous Bottoms Flow", fmt(streamFlow("s42"), 1) + " kmol/h"]];
    } else {
      var m = metrics();
      rows = [["Reactor Temperature", fmt(m.tempC, 0) + " \u00b0C (" + fmt(m.tempK, 0) + " K)"],
              ["Methanol Made", fmt(m.made, 1) + " kmol/h"],
              ["Unreacted Gas Left Over", fmt(m.left, 1) + " kmol/h"]];
    }
    card.innerHTML = "<h2>" + SUMMARY_TITLES[unit] + "</h2>" + rows.map(function (r) {
      return "<div class='var-row'><span class='var-label'><b>" + r[0] + "</b></span><span class='var-value'>" + r[1] + "</span></div>";
    }).join("");
    card.setAttribute("data-p28-summary-unit", unit);
    setPfdHeader(FOCUS_TITLES[unit]);
  }
  function renderR403Card() { renderSummaryCard("R-403"); }
  function ensureSummaryCard() {
    var insp = document.getElementById("inspector");
    var section = insp && insp.parentNode;
    if (section && !document.getElementById("p28-r403-card")) {
      var card = document.createElement("div");
      card.id = "p28-r403-card"; card.className = "p28-r403-card";
      if (section.firstChild) section.insertBefore(card, section.firstChild); else section.appendChild(card);
    }
    if (insp) insp.style.display = "none";
  }
  function removeSummaryCard() {
    summaryActive = false;
    removeSummaryCard();
    setPfdHeader(null);
  }
  function syncP26Story() {
    if (!isG12()) return;
    var c = document.getElementById("p26-story-card");
    if (!c || c.hidden || c.offsetParent === null) {
      if (summaryActive && !story.active) removeSummaryCard();
      return;
    }
    var unit = c.getAttribute("data-p26-story");
    if (!unit || !SUMMARY_TITLES[unit]) return;
    if (unit === "R-403" && story.active) return;
    ensureSummaryCard();
    summaryActive = true;
    renderSummaryCard(unit);
  }
  function focusR403() {
    var svg = $("#pfd svg"); var conv = $("#pfd [data-unit-id='converter']");
    if (!svg || !conv || !conv.getBBox) return;
    var bb = conv.getBBox();
    var cx = bb.x + bb.width / 2, cy = bb.y + bb.height / 2;
    var w = 760, h = 460;
    var r = { x: Math.max(0, Math.min(2480 - w, cx - w / 2)), y: Math.max(0, Math.min(1575 - h, cy - h / 2)), w: w, h: h };
    story.lockedViewBox = r.x + " " + r.y + " " + r.w + " " + r.h;
    if (window.ProgressiveUI && window.ProgressiveUI.animateZoom) window.ProgressiveUI.animateZoom(r);
    else svg.setAttribute("viewBox", r.x + " " + r.y + " " + r.w + " " + r.h);
    // Dim sections A (top band) and C (bottom band) to opacity 0.25.
    $all("#pfd [data-unit-id], #pfd g.stream").forEach(function (g) {
      try {
        var b = g.getBBox(); var cyy = b.y + b.height / 2;
        if (g.getAttribute("data-unit-id") === "converter") { g.style.opacity = ""; return; }
        if (cyy < 400 || cyy > 900) g.style.opacity = "0.25";
      } catch (e) {}
    });
  }
  function ensureStoryPanel() {
    var panel = document.getElementById("p28-story1");
    if (panel) return panel;
    var host = $(".pfd-panel"); var pfd = document.getElementById("pfd");
    if (!host || !pfd) return null;
    panel = document.createElement("section");
    panel.id = "p28-story1"; panel.className = "p28-story1";
    panel.setAttribute("aria-label", "Story 1: Does hotter always mean faster?");
    panel.innerHTML =
      "<p id='p28-story1-prompt'>Does hotter always mean faster?<br>" +
      "Move the converter temperature slider below. Temperature is shown in \u00b0C (K).</p>" +
      "<div id='p28-story1-reveal' hidden>" +
      "<p id='p28-story1-delta' role='status'></p>" +
      "<p id='p28-story1-takeaway'>Raising the temperature makes the reaction run faster, but methanol formation releases heat, so Le Chatelier's principle pushes the equilibrium backward. The result is a faster reactor that converts less of its feed on each pass.</p>" +
      "<p><button type='button' id='p28-story1-next'>Next 2-minute question</button> " +
      "<button type='button' id='p28-story1-back'>Back to Overview</button></p></div>";
    host.insertBefore(panel, pfd);
    panel.querySelector("#p28-story1-back").addEventListener("click", function () { endStory(); location.hash = "overview"; });
    panel.querySelector("#p28-story1-next").addEventListener("click", function () {
      endStory();
      if (window.__p26OpenStory) window.__p26OpenStory("V-402");
    });
    return panel;
  }
  function fixSliderLabel() {
    $all("#progressive-pin-drawer label").forEach(function (lab) {
      if (lab.querySelector("[data-prog-pin='converter-t']")) {
        lab.childNodes.forEach(function (n) {
          if (n.nodeType === 3 && n.textContent.indexOf("Converter temperature") >= 0) {
            n.textContent = "Reactor Temperature ";
          }
        });
      }
    });
  }
  function lockViewBox() {
    if (!story.active || !story.lockedViewBox) return;
    var svg = $("#pfd svg"); if (!svg) return;
    if (svg.getAttribute("viewBox") !== story.lockedViewBox) svg.setAttribute("viewBox", story.lockedViewBox);
  }
  function moveSliderIntoStory(panel) {
    var slider = document.querySelector("[data-prog-pin='converter-t']");
    if (!slider || !panel) return;
    var lab = slider.closest ? slider.closest("label") : null;
    if (!lab || panel.contains(lab)) return;
    if (!story.sliderHome) story.sliderHome = { parent: lab.parentNode, next: lab.nextSibling };
    var prompt = document.getElementById("p28-story1-prompt");
    if (prompt && prompt.nextSibling) panel.insertBefore(lab, prompt.nextSibling); else panel.appendChild(lab);
    lab.id = "p28-story-slider";
  }
  function restoreSlider() {
    var lab = document.getElementById("p28-story-slider");
    if (lab && story.sliderHome && story.sliderHome.parent) {
      if (story.sliderHome.next) story.sliderHome.parent.insertBefore(lab, story.sliderHome.next);
      else story.sliderHome.parent.appendChild(lab);
    }
    story.sliderHome = null;
  }
  function openStory1() {
    window.scrollTo(0, 0);
    story.active = true; story.base = metrics(); story.baseTemp = story.base.tempC;
    if (story.baseTemp === null) {
      var iv = setInterval(function () {
        if (!story.active || story.baseTemp !== null) { clearInterval(iv); return; }
        var m = metrics(); if (m.tempC !== null) { story.base = m; story.baseTemp = m.tempC; clearInterval(iv); }
      }, 400);
    }
    document.body.classList.add("p28-story1");
    if ((location.hash || "") !== "#simulator") location.hash = "simulator";
    if (window.ProgressiveUI && window.ProgressiveUI.enterRung) window.ProgressiveUI.enterRung(1);
    if (story.baseTemp === null) {
      var sl = document.querySelector("[data-prog-pin='converter-t']");
      if (sl) story.baseTemp = Number(sl.value);
    }
    var panel = ensureStoryPanel(); if (panel) { panel.hidden = false; moveSliderIntoStory(panel); }
    var reveal = document.getElementById("p28-story1-reveal"); if (reveal) reveal.hidden = true;
    // Inspector: Grade 12 summary card replaces the stream inspector.
    ensureSummaryCard();
    summaryActive = true;
    renderSummaryCard("R-403");
    updateSliderReadout();
    fixSliderLabel();
    setTimeout(focusR403, 60);
    setTimeout(focusR403, 750);
  }
  function endStory() {
    if (!story.active) return;
    story.active = false; story.base = null; story.baseTemp = null; story.lockedViewBox = null; restoreSlider();
    document.body.classList.remove("p28-story1");
    var panel = document.getElementById("p28-story1"); if (panel) panel.hidden = true;
    var card = document.getElementById("p28-r403-card"); if (card) card.remove();
    var insp = document.getElementById("inspector"); if (insp) insp.style.display = "";
    $all("#pfd [data-unit-id], #pfd g.stream").forEach(function (g) { g.style.opacity = ""; });
  }
  function tempDelta(now, base) {
    if (typeof now.tempC !== "number" || typeof base.tempC !== "number") return "Reactor Temperature: Base n/a, Now n/a \u00b0C (K)";
    var dlt = now.tempC - base.tempC;
    return "Reactor Temperature: Base " + fmt(base.tempC, 0) + " \u00b0C (" + fmt(base.tempC + 273.15, 0) + " K), Now " + fmt(now.tempC, 0) + " \u00b0C (" + fmt(now.tempC + 273.15, 0) + " K) (" + (dlt >= 0 ? "+" : "") + fmt(dlt, 0) + " \u00b0C)";
  }
  function updateSliderReadout() {
    var slider = document.querySelector("[data-prog-pin='converter-t']"); if (!slider) return;
    var out = document.querySelector("[data-prog-pin-out='converter-t']"); if (!out) return;
    var v = Number(slider.value); if (!isFinite(v)) return;
    out.textContent = Math.round(v) + " \u00b0C (" + Math.round(v + 273.15) + " K)";
  }
  function onSliderInput(ev) {
    if (!story.active) return;
    lockViewBox();
    var t = ev.target;
    if (!t || t.getAttribute("data-prog-pin") !== "converter-t") return;
    var v = Number(t.value);
    if (story.baseTemp === null || story.baseTemp === undefined) { story.baseTemp = v; story.base = metrics(); return; }
    if (Math.abs(v - story.baseTemp) < 5) return;
    var reveal = document.getElementById("p28-story1-reveal"); if (!reveal) return;
    var now = metrics(); var base = story.base || {};
    function delta(label, a, b, unit, d) {
      if (typeof a !== "number" || typeof b !== "number") return label + ": Base n/a, Now n/a " + unit;
      var dlt = a - b;
      return label + ": Base " + fmt(b, d) + ", Now " + fmt(a, d) + " (" + (dlt >= 0 ? "+" : "") + fmt(dlt, d) + ") " + unit;
    }
    var el = document.getElementById("p28-story1-delta");
    if (el) el.textContent = "Base vs Now. " +
      tempDelta(now, base) + ". " +
      delta("Methanol Made", now.made, base.made, "kmol/h", 1) + ". " +
      delta("Unreacted Gas Left Over", now.left, base.left, "kmol/h", 1) + ".";
    reveal.hidden = false;
    renderR403Card();
    ensureBadgeVisible();
  }
  function ensureBadgeVisible() {
    // Invariant 0: after the Le Chatelier reveal opens, the stream 20
    // R-403 effluent badge must sit fully inside the viewport. Scroll
    // by exactly the overflow, and only when there is overflow.
    setTimeout(function () {
      if (!story.active) return;
      var badge = document.querySelector("#pfd g.stream[data-stream-id='s20'] .badge-box");
      if (!badge || !badge.getBoundingClientRect) return;
      var r = badge.getBoundingClientRect();
      var over = r.bottom - (window.innerHeight - 8);
      if (over > 0) window.scrollBy(0, over);
    }, 120);
  }
  function refreshReveal() {
    var reveal = document.getElementById("p28-story1-reveal");
    if (!story.active || !reveal || reveal.hidden || !story.base) return;
    var now = metrics(); var base = story.base;
    function delta(label, a, b, unit, d) {
      if (typeof a !== "number" || typeof b !== "number") return label + ": Base n/a, Now n/a " + unit;
      var dlt = a - b;
      return label + ": Base " + fmt(b, d) + ", Now " + fmt(a, d) + " (" + (dlt >= 0 ? "+" : "") + fmt(dlt, d) + ") " + unit;
    }
    var el = document.getElementById("p28-story1-delta");
    if (el) el.textContent = "Base vs Now. " +
      tempDelta(now, base) + ". " +
      delta("Methanol Made", now.made, base.made, "kmol/h", 1) + ". " +
      delta("Unreacted Gas Left Over", now.left, base.left, "kmol/h", 1) + ".";
    ensureBadgeVisible();
  }

  function boot() {
    applyPersona();
    ensureCtas();
    ensureLegendBtn();
    ensureFullPlantLink();
    renderProgress();
    var sel = document.getElementById("route-picker");
    if (sel) sel.addEventListener("change", function () { setTimeout(applyPersona, 0); });
    document.addEventListener("click", function (ev) {
      var card = ev.target && ev.target.closest ? ev.target.closest("[data-launcher-unit='R-403']") : null;
      if (card && isG12()) { ev.preventDefault(); ev.stopPropagation(); openStory1(); }
    }, true);
    document.addEventListener("input", onSliderInput, true);
    document.addEventListener("input", function (ev) {
      if (ev.target && ev.target.getAttribute && ev.target.getAttribute("data-prog-pin") === "converter-t") setTimeout(updateSliderReadout, 0);
    }, false);
    document.addEventListener("eo:solved", function () {
      if (story.active) { lockViewBox(); renderSummaryCard("R-403"); refreshReveal(); }
      else if (summaryActive) renderSummaryCard(summaryUnit);
      updateSliderReadout();
    });
    document.addEventListener("click", function (ev) {
      var fit = ev.target && ev.target.closest ? ev.target.closest("[data-view='fit']") : null;
      if (fit) story.lockedViewBox = null;
    }, true);
    setInterval(renderProgress, 700);
    setInterval(syncP26Story, 600);
    window.__p28OpenStory1 = openStory1;
    window.__p28EndStory = endStory;
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
  else boot();
})();

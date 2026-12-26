// P17 outreach shell: 4-tab persistent navigation (Overview / Simulator /
// How EO Works / Theory) over the existing EO simulator. Hash routing:
// #overview, #simulator, #how-eo-works, #theory. No-hash defaults to the
// simulator, preserving every pre-P17 behaviour and deep link.
(function () {
  "use strict";
  var ROUTES = ["overview", "simulator", "how-eo-works", "theory"];
  var explainerMounted = false;
  var theoryBuilt = false;
  function simNodes() {
    return document.querySelectorAll(
      "#flowsheet-view, #studio-view, #drawer, #studio-kpi-bar, body > footer");
  }
  function panelFor(route) {
    return document.getElementById("panel-" + route);
  }
  function buildTheory() {
    if (theoryBuilt) return; theoryBuilt = true;
    var host = document.getElementById("theory-content");
    if (!host) return;
    var parity = document.querySelector("#parity-backdrop .modal");
    if (parity) {
      var sec = document.createElement("section");
      sec.innerHTML = "<h3>Calibration, parity, and model scope</h3>";
      sec.appendChild(parity.cloneNode(true));
      sec.querySelectorAll("[id]").forEach(function (n) {
        n.id = "theory-" + n.id; });
      var close = sec.querySelector(".modal-close");
      if (close) close.remove();
      host.appendChild(sec);
    }
    var layer2 = document.querySelector("#onboarding .start-layer2");
    if (layer2) {
      var sec2 = document.createElement("section");
      sec2.innerHTML = "<h3>Layer 2: engineering scope</h3>";
      var clone = layer2.cloneNode(true);
      clone.open = true;
      sec2.appendChild(clone);
      host.appendChild(sec2);
    }
  }
  function mountExplainer() {
    if (explainerMounted) return; explainerMounted = true;
    var host = document.getElementById("how-eo-mount");
    if (host && window.EoExplainer && window.EoExplainer.mount) {
      window.EoExplainer.mount(host, { headingLevel: 2 });
    }
  }
  function hoverOn() { try { return localStorage.getItem("eo-hover-hints") !== "off"; } catch (e) { return true; } }
  function setHover(on) {
    document.body.setAttribute("data-hover-hints", on ? "on" : "off");
    try { localStorage.setItem("eo-hover-hints", on ? "on" : "off"); } catch (e) {}
    document.querySelectorAll("[data-hover-hints-toggle]").forEach(function (b) { b.textContent = "Hover Hints: " + (on ? "On" : "Off"); b.setAttribute("aria-pressed", on ? "true" : "false"); });
    try { document.dispatchEvent(new CustomEvent("eo:hover-hints", { detail: { enabled: on } })); } catch (e) {}
  }
  function ensureShellSlots() {
    var tabs = document.querySelector(".p17-tabs");
    if (tabs && !document.getElementById("p17-hover-hints-slot")) {
      var slot = document.createElement("span");
      slot.id = "p17-hover-hints-slot"; slot.className = "p17-hover-hints-slot";
      slot.innerHTML = "<button type='button' id='p17-hover-hints-toggle' data-hover-hints-toggle aria-pressed='true'>Hover Hints: On</button>";
      tabs.appendChild(slot);
      slot.querySelector("button").addEventListener("click", function () { setHover(!hoverOn()); });
      var jump = document.createElement("span"); jump.className = "p17-jump-links";
      jump.innerHTML = "<button type='button' data-p17-jump='rung4'>Rung 4</button> <button type='button' data-p17-jump='sandbox'>Sandbox</button>";
      tabs.appendChild(jump);
      jump.querySelectorAll("[data-p17-jump]").forEach(function (b) {
        b.addEventListener("click", function () {
          var kind = b.getAttribute("data-p17-jump");
          if (kind === "sandbox") { if (window.ProgressiveUI && window.ProgressiveUI.enterSandbox) window.ProgressiveUI.enterSandbox(); else location.href = "?mode=sandbox#simulator"; }
          else { if (window.ProgressiveUI && window.ProgressiveUI.enterRung) window.ProgressiveUI.enterRung(4); else location.href = "?rung=4#simulator"; }
          location.hash = "simulator";
        });
      });
      setHover(hoverOn());
    }
  }
  function trimOverview() {
    var panel = document.getElementById("panel-overview");
    if (!panel || panel.getAttribute("data-p17-trimmed") === "1") return;
    panel.setAttribute("data-p17-trimmed", "1");
    var prog = document.getElementById("progressive-overview");
    var lead = document.createElement("p");
    lead.id = "p17-curiosity-lead"; lead.className = "p17-curiosity-lead";
    lead.textContent = "Can a hotter reactor make more methanol, or less? Start with Rung 1, move one slider, and watch the story numbers answer.";
    var h1 = panel.querySelector("h1");
    if (h1 && h1.parentNode) h1.parentNode.insertBefore(lead, h1.nextSibling);
    if (prog && lead.parentNode) lead.parentNode.insertBefore(prog, lead.nextSibling);
    var counter = document.getElementById("progressive-counter");
    if (counter) { counter.hidden = true; counter.setAttribute("data-p17-stripped", "1"); }
    if (prog && !document.getElementById("p17-story-teaser")) {
      var teaser = document.createElement("p"); teaser.id = "p17-story-teaser"; teaser.className = "p17-story-teaser";
      teaser.textContent = "Rung 1 story numbers: Reactor Temperature, Methanol Made, Unreacted Gas Left Over.";
      prog.insertBefore(teaser, prog.firstChild);
    }
  }
  function apply() {
    var route = (location.hash || "#simulator").slice(1);
    if (ROUTES.indexOf(route) < 0) route = "simulator";
    document.querySelectorAll("[data-p17-tab]").forEach(function (b) {
      var on = b.dataset.p17Tab === route;
      b.classList.toggle("active", on);
      b.setAttribute("aria-selected", on ? "true" : "false");
    });
    ROUTES.forEach(function (r) {
      if (r === "simulator") return;
      var p = panelFor(r);
      if (p) p.hidden = (r !== route);
    });
    simNodes().forEach(function (n) {
      if (route === "simulator") n.removeAttribute("data-p17-hidden");
      else n.setAttribute("data-p17-hidden", "1");
    });
    ensureShellSlots(); if (route === "overview") trimOverview();
    if (route === "how-eo-works") mountExplainer();
    if (route === "theory") buildTheory();
    if (route !== "simulator") window.scrollTo(0, 0);
  }
  document.querySelectorAll("[data-p17-tab]").forEach(function (b) {
    b.addEventListener("click", function () {
      location.hash = b.dataset.p17Tab;
    });
  });
  document.querySelectorAll("[data-launcher-unit]").forEach(function (card) {
    card.addEventListener("click", function () {
      var unit = card.dataset.launcherUnit;
      location.hash = "simulator";
      apply();
      if (window.__eo && window.__eo.select) {
        try { window.__eo.select(unit); } catch (e) {}
      }
      var coach = document.getElementById("tutorial-launcher-top");
      if (coach) coach.click();
    });
  });
  window.addEventListener("hashchange", apply);
  if (document.readyState === "loading")
    document.addEventListener("DOMContentLoaded", apply);
  else apply();
})();

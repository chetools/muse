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

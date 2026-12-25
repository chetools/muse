// P23 curiosity ladder: "From Chemistry to Chemical Engineering".
// Title constant consumed by P24 (do not rename without updating P24).
"use strict";
var P23_LADDER_TITLE = "From Chemistry to Chemical Engineering";
window.P23_LADDER_TITLE = P23_LADDER_TITLE;
var P24_SUBTITLE = "From Chemical Reactions to Plant-Scale Chemical Engineering";
window.P24_SUBTITLE = P24_SUBTITLE;
var P24_RUNGS = [
  { id: "rung-chemistry", label: "Reaction Foundations", time: "3 to 5 min",
    audience: "High-school and introductory chemistry students",
    scope: "Synthesis gas (CO, CO\u2082, H\u2082) stoichiometry, equilibrium limits, and why a single reactor pass cannot convert all feed into methanol (CH\u2083OH)." },
  { id: "rung-r403-balance", label: "Flowsheet and Recycle Balances", time: "10 to 15 min",
    audience: "First- and second-year engineering students",
    scope: "Reading the Process Flow Diagram (PFD), closing recycle loops, and balancing inert-gas purge against raw-material loss." },
  { id: "rung-recycle-unitops", label: "Unit Operations and Separation Limits", time: "25 to 45 min",
    audience: "Junior chemical engineering students",
    scope: "Reactor thermal management, vapor-liquid equilibrium (VLE), and distillation trade-offs between stage count, reflux ratio, and reboiler duty." },
  { id: "rung-full-plant-eo", label: "Equation-Oriented Plant Optimization", time: "1 to 3+ hr",
    audience: "Senior chemical engineering students, faculty, and process engineers",
    scope: "Full Equation-Oriented (EO) pin-and-swap Degrees of Freedom (DOF) reconfiguration, adjoint sensitivity screening, continuation sweeps, and thermodynamic pinch bounds." }
];
window.P24_RUNGS = P24_RUNGS;
var P23_RUNGS = ["rung-chemistry", "rung-r403-balance", "rung-recycle-unitops", "rung-full-plant-eo"];
window.P23_RUNGS = P23_RUNGS;
(function () {
  function apply() {
    var title = document.getElementById("p23-ladder-title");
    if (title) title.textContent = P23_LADDER_TITLE;
    var subtitle = document.getElementById("p24-subtitle");
    if (subtitle) subtitle.textContent = P24_SUBTITLE;
    P24_RUNGS.forEach(function (rung, i) {
      var card = document.getElementById(rung.id);
      if (!card) return;
      var h = card.querySelector("h3");
      if (h) h.textContent = "Rung " + (i + 1) + ": " + rung.label;
      var t = card.querySelector(".p23-time");
      if (t) t.textContent = "Time: " + rung.time;
      var a = card.querySelector(".p23-audience");
      if (a) a.textContent = "Target audience: " + rung.audience;
      var s = card.querySelector(".p23-scope");
      if (s) s.textContent = "Scope: " + rung.scope;
    });
    var visited = {};
    document.querySelectorAll("[data-p23-rung]").forEach(function (card) {
      card.addEventListener("click", function () {
        visited[card.dataset.p23Rung] = true;
        card.classList.add("p23-visited");
        var n = Object.keys(visited).length;
        var status = document.getElementById("p23-progress");
        if (status) status.textContent = "Rungs visited: " + n + " of " + P23_RUNGS.length + ".";
      });
    });
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", apply);
  else apply();
})();

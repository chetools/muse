// P23 curiosity ladder: "From Chemistry to Chemical Engineering".
// Title constant consumed by P24 (do not rename without updating P24).
"use strict";
var P23_LADDER_TITLE = "From Chemistry to Chemical Engineering";
window.P23_LADDER_TITLE = P23_LADDER_TITLE;
var P23_RUNGS = ["rung-chemistry", "rung-r403-balance", "rung-recycle-unitops", "rung-full-plant-eo"];
window.P23_RUNGS = P23_RUNGS;
(function () {
  function apply() {
    var title = document.getElementById("p23-ladder-title");
    if (title) title.textContent = P23_LADDER_TITLE;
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

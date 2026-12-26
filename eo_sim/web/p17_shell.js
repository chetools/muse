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
    // P26-1: Hover Hints / Rung 4 / Sandbox are rendered exactly once,
    // by the Progressive view bar in progressive_ui.js. The tab bar
    // must not render a second duplicate set.
    setHover(hoverOn());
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

  // P26-2: distinct 3-beat story continuations for the Overview cards.
  var STORIES = {
    "R-403": {
      unit: "R-403", headline: "Does hotter always mean faster?",
      lever: "Reactor temperature at converter R-403 (K; \u00b0C shown alongside)",
      beats: [
        "Beat 1 \u2014 Zoom: the simulator is zoomed onto converter R-403, the methanol synthesis reactor. This story asks: Does hotter always mean faster?",
        "Beat 2 \u2014 Focused lever: move the reactor temperature at R-403, the focused lever for this story, a few degrees and re-solve.",
        "Beat 3 \u2014 Before/after tradeoff: before the move, rate and equilibrium are balanced at the base case; after raising temperature, the reaction rate rises but the equilibrium methanol yield per pass falls, because methanol formation releases heat and Le Chatelier's principle pushes equilibrium backward. Hotter is faster, not necessarily more methanol."
      ],
      tradeoff: "Before: base-case reactor temperature. After: higher rate, lower equilibrium conversion per pass at R-403.",
      nextUnit: "V-402", nextHeadline: "What happens if you close the vent?"
    },
    "V-402": {
      unit: "V-402", headline: "What happens if you close the vent?",
      lever: "Purge fraction \u03c6 (dimensionless) at separator V-402, the vent/purge split of the recycle gas",
      beats: [
        "Beat 1 \u2014 Zoom: the simulator is zoomed onto separator V-402, where condensed methanol leaves and unreacted gas splits between recycle and the vent (purge). This story asks: What happens if you close the vent?",
        "Beat 2 \u2014 Focused lever: lower the purge fraction \u03c6 at V-402, the focused lever for this story, toward closed and re-solve.",
        "Beat 3 \u2014 Before/after tradeoff: before the move, the vent carries away a small stream of hydrogen and carbon monoxide with the inerts; after closing it, less reactant is lost, but methane and nitrogen inerts accumulate in the loop, diluting the reactants and lowering conversion per pass at R-403."
      ],
      tradeoff: "Before: purge open, inerts leave with some reactant loss. After: vent closed, reactants are kept but inerts build up in the recycle loop around V-402.",
      nextUnit: "T-402", nextHeadline: "How much heat does extra purity cost?"
    },
    "T-402": {
      unit: "T-402", headline: "How much heat does extra purity cost?",
      lever: "Reflux ratio R (dimensionless) of refining column T-402, with reboiler duty (MW) as the heat readout",
      beats: [
        "Beat 1 \u2014 Zoom: the simulator is zoomed onto refining column T-402, the 60-stage column that separates methanol from water. This story asks: How much heat does extra purity cost?",
        "Beat 2 \u2014 Focused lever: pin the stream 43 product purity higher and let the reflux ratio R of T-402, the focused lever for this story, re-solve, watching reboiler duty.",
        "Beat 3 \u2014 Before/after tradeoff: before the move, T-402 makes the base 0.9985 methanol mole fraction (IMPCA Grade AA) at base reflux and duty; after pushing purity toward 0.9995, each extra increment of purity costs a disproportionately larger reflux and reboiler duty, so heat cost rises steeply near the purity wall."
      ],
      tradeoff: "Before: base purity 0.9985 at base reflux ratio and reboiler duty. After: higher purity from T-402 at materially higher reflux and heat duty.",
      nextUnit: "R-403", nextHeadline: "Does hotter always mean faster?"
    }
  };
  function ensureP26Style() {
    if (document.getElementById("p26-t2-style")) return;
    var st = document.createElement("style"); st.id = "p26-t2-style";
    st.textContent = "body:not([data-p17-route='simulator']) #p18-missions{display:none !important}" +
      ".p26-story-card{margin:10px 0;padding:12px 14px;border:2px solid #1d4ed8;border-radius:10px;background:#eff6ff;color:#0f172a}" +
      ".p26-story-card h3{margin:0 0 6px}.p26-story-card ol{margin:6px 0;padding-left:22px}.p26-story-card button{cursor:pointer;margin-right:8px}";
    (document.head || document.documentElement).appendChild(st);
  }
  function closeOverlays() {
    var player = document.getElementById("tutorial-player");
    if (player && !player.hidden) {
      if (window.__eo && window.__eo.tutorial && window.__eo.tutorial.close) { try { window.__eo.tutorial.close(); } catch (e) {} }
      player.hidden = true;
    }
    document.body.classList.remove("coach-open");
    var ring = document.getElementById("tutorial-spotlight");
    if (ring) ring.hidden = true;
    var parity = document.getElementById("parity-backdrop");
    if (parity && !parity.hidden) {
      if (window.__eo && window.__eo.closeParity) { try { window.__eo.closeParity(false); } catch (e) {} }
      parity.hidden = true;
    }
  }
  function removeDuplicateStoryList() {
    var panel = document.getElementById("panel-overview");
    if (!panel) return;
    var cards = panel.querySelector(".p17-cards");
    if (!cards) return;
    var heads = ["Does hotter always mean faster?", "What happens if you close the vent?", "How much heat does extra purity cost?"];
    panel.querySelectorAll("ul, ol").forEach(function (list) {
      if (cards.contains(list)) return;
      var t = list.textContent || "";
      var hits = heads.filter(function (h) { return t.indexOf(h) >= 0; }).length;
      if (hits >= 2) list.remove();
    });
  }
  function renderStory(story) {
    var host = document.getElementById("flowsheet-view");
    if (!host) return;
    var card = document.getElementById("p26-story-card");
    if (!card) {
      card = document.createElement("section");
      card.id = "p26-story-card"; card.className = "p26-story-card";
      card.setAttribute("aria-label", "Two-minute story continuation");
      host.insertBefore(card, host.firstChild);
    }
    card.hidden = false;
    card.setAttribute("data-p26-story", story.unit);
    card.setAttribute("data-story-unit", story.unit);
    card.innerHTML =
      "<h3 data-p26-headline>" + story.headline + "</h3>" +
      "<p data-p26-zoom>Zoomed onto unit " + story.unit + ". Focused lever: " + story.lever + ".</p>" +
      "<ol data-p26-beats>" + story.beats.map(function (b) { return "<li>" + b + "</li>"; }).join("") + "</ol>" +
      "<p data-p26-tradeoff>" + story.tradeoff + "</p>" +
      "<p><button type='button' data-p26-next data-next-unit='" + story.nextUnit + "'>Next 2-minute question: " + story.nextHeadline + "</button>" +
      "<button type='button' data-p26-back>Back to Overview</button></p>";
    card.querySelector("[data-p26-next]").addEventListener("click", function () { openStory(story.nextUnit); });
    card.querySelector("[data-p26-back]").addEventListener("click", function () {
      card.hidden = true; location.hash = "overview";
    });
    if (card.scrollIntoView) card.scrollIntoView({ block: "nearest" });
  }
  function openStory(unit) {
    var story = STORIES[unit];
    if (!story) return;
    if ((location.hash || "") !== "#simulator") location.hash = "simulator";
    apply();
    renderStory(story);
    if (window.__eo && window.__eo.select) { try { window.__eo.select(unit); } catch (e) {} }
  }
  window.__p26OpenStory = openStory;
  function apply() {
    ensureP26Style();
    var rawRoute = (location.hash || "#simulator").slice(1);
    var route = rawRoute;
    if (route === "simulator-studio" || route === "studio") route = "simulator";
    if (ROUTES.indexOf(route) < 0) route = "simulator";
    document.body.setAttribute("data-p17-route", route);
    if (route !== "simulator") closeOverlays();
    var p18 = document.getElementById("p18-missions");
    if (p18) p18.hidden = (route !== "simulator");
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
    var tourMount = document.getElementById("tour-mount");
    if (tourMount) tourMount.hidden = (route !== "simulator");
    ensureShellSlots(); if (route === "overview") { trimOverview(); removeDuplicateStoryList(); }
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
    card.addEventListener("click", function () { openStory(card.dataset.launcherUnit); });
  });
  window.addEventListener("hashchange", apply);
  if (document.readyState === "loading")
    document.addEventListener("DOMContentLoaded", apply);
  else apply();
})();

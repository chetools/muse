// Guided tour engine (P5). Plain script, no build step.
// Routes, caps and dwell parameters follow eo_sim/objectives.yaml
// and eo_sim/P4_GUIDED_TOUR_SPEC.md sections 2 and 3.
(function () {
  "use strict";
  var ROUTES = {
    "grade-12": { layer: "surface", cap: 55, wpm: 110, chunk: 3.5, orient: 2.0 },
    "hs-teacher": { layer: "surface", cap: 55, wpm: 140, chunk: 3.0, orient: 1.5 },
    "cheme-yr2": { layer: "intermediate", cap: 75, wpm: 160, chunk: 2.5, orient: 1.5 },
    "cheme-yr4": { layer: "intermediate", cap: 85, wpm: 180, chunk: 2.0, orient: 1.0 },
    "cheme-prof": { layer: "deep_math", cap: 100, wpm: 200, chunk: 1.5, orient: 1.0 },
    "skeptical-cheme-prof": { layer: "deep_math", cap: 100, wpm: 190, chunk: 1.5, orient: 1.0 }
  };
  function wordsOf(t) { return t.trim().split(/\s+/).filter(Boolean).length; }
  function dwell(route, words, chunks, orient) {
    var r = ROUTES[route];
    return words / (r.wpm / 60) + chunks * r.chunk + (orient ? r.orient : 0);
  }
  function beat(route, id, anchor, tab, action, text, chunks, checkpoint) {
    var w = wordsOf(text);
    var hasOrient = !!(tab || (action && action.type && action.type !== "none"));
    return { id: id, route: route, layer: ROUTES[route].layer, anchor: anchor,
      tab: tab || null, action: action || { type: "none" }, card_text: text,
      words: w, novel_chunks: chunks,
      required_dwell_sec: Math.round(dwell(route, w, chunks, hasOrient) * 10) / 10,
      checkpoint: checkpoint || null };
  }
  var B = [];
  // grade-12 full track (surface, cap 55, at most 4 chunks)
  B.push(beat("grade-12", "g12-1", "#pfd", null, { type: "fit" },
    "This plant makes liquid methanol, a fuel and chemical building block. Natural gas and steam enter at the left. The diagram shows every pipe and vessel in one picture.", 3, "landing_hook"));
  B.push(beat("grade-12", "g12-2", "#pfd", null, { type: "synthesis" },
    "Gas that does not react goes around again. A recycle loop sends leftover gas back to the reactor. Only a small purge stream leaves, so little material is wasted.", 2, null));
  B.push(beat("grade-12", "g12-3", "#pfd", null, { type: "inspect-stream-43" },
    "Blue numbers with a pin are fixed inputs. Dark numbers are calculated outputs. Select a stream badge on the diagram to inspect its flow, temperature, and makeup.", 3, "interactive_causality"));
  B.push(beat("grade-12", "g12-4", "#pfd", null, { type: "refining" },
    "Two columns clean the methanol at the right. The first column removes light gases. The second column separates water, so the product stream reaches high purity.", 2, null));
  B.push(beat("grade-12", "g12-5", "#pfd", null, { type: "fit" },
    "That ends the short tour. Use Step to move one card at a time, or select any stream or vessel to explore the plant at a personal pace.", 1, null));
  // hs-teacher full track (surface, cap 55)
  B.push(beat("hs-teacher", "hst-1", "#pfd", null, { type: "fit" },
    "Class demo: this sealed plant turns natural gas and steam into liquid methanol. Start at the left of the diagram and follow the numbered streams to the product at the right.", 3, "landing_hook"));
  B.push(beat("hs-teacher", "hst-2", "#pfd", null, { type: "synthesis" },
    "Pause here. Ask the class why leftover gas returns to the reactor. The recycle loop raises overall conversion while a small purge prevents inert gas from building up.", 3, null));
  B.push(beat("hs-teacher", "hst-3", "#pfd", null, { type: "inspect-stream-43" },
    "Blue pinned values are fixed inputs and dark values are calculated outputs. Select a stream badge together and read its flow in kmol/h, where kmol/h means kilomoles per hour.", 4, "interactive_causality"));
  B.push(beat("hs-teacher", "hst-4", "#pfd", null, { type: "refining" },
    "Step through the two refining columns. Each column boils the mixture and condenses vapor at the top, so methanol leaves purer after each stage. Purity is a mole fraction, dimensionless.", 4, null));
  B.push(beat("hs-teacher", "hst-5", "#pfd", null, { type: "fit" },
    "Close the demo by changing one pinned input with the Step controls paused. The whole diagram updates at once, which shows cause and effect across the full plant.", 2, null));
  // Route stubs for the remaining routes (full audit in a later item)
  B.push(beat("cheme-yr2", "yr2-1", "#pfd", null, { type: "none" },
    "Fixed inputs carry a blue value plus pin marker. Calculated outputs carry a dark value, no pin marker. Pinning a target releases exactly one admissible input. Degrees of freedom stay at zero.", 4, "interactive_causality"));
  B.push(beat("cheme-yr2", "yr2-2", "#pfd", null, { type: "none" },
    "A pinned purity target of 0.9995 on stream 43 raises reflux and reboiler duty on T-402 and lowers methanol loss in bottoms. Recycle propagates the change around the synthesis loop.", 4, "eo_pin_and_swap_clarity"));
  B.push(beat("cheme-yr4", "yr4-1", "#pfd", null, { type: "none" },
    "Candidate ranking uses adjoint elasticity magnitude, largest first, after structural admissibility screening. Elasticity E_k (dimensionless) is the span-normalized change in the pin target when candidate k moves across its practical operating span.", 4, "eo_pin_and_swap_clarity"));
  B.push(beat("cheme-yr4", "yr4-2", "#pfd", null, { type: "none" },
    "Pinning a calculated variable requires releasing one pinned input, keeping degrees of freedom at zero. The released input is selected from admissible candidates only, so the equation count and variable count stay balanced.", 3, null));
  B.push(beat("cheme-prof", "prof-1", "#pfd", null, { type: "none" },
    "T-401 is input-output level (specified reflux and boilup ratios; drum and reboiler splits share one composition), and T-402 is a 60-stage NRTL MESH column with feed stage 40 and Murphree vapor efficiency E_MV equals 0.7931.", 4, "rigor_and_assumptions"));
  B.push(beat("cheme-prof", "prof-2", "#pfd", null, { type: "none" },
    "The model holds 776 variables and 662 equations with 114 pinned inputs, so degrees of freedom equal zero. Adjoint elasticity ranks release candidates by magnitude. One ranked list from the base case gives the largest candidates first for classroom inspection.", 4, null));
  B.push(beat("skeptical-cheme-prof", "skep-1", "#pfd", null, { type: "none" },
    "T-401 is input-output level (specified reflux and boilup ratios; drum and reboiler splits share one composition), and T-402 is a 60-stage NRTL MESH column with feed stage 40 and Murphree vapor efficiency E_MV equals 0.7931.", 4, "rigor_and_assumptions"));
  B.push(beat("skeptical-cheme-prof", "skep-2", "#pfd", null, { type: "none" },
    "Extreme sweeps that cross a physical fold trigger a role alert rollback and restore the last converged state. The tour pauses on that alert and ends the beat with a rollback card instead of describing stale state.", 3, null));

  var state = { playing: false, route: "grade-12", beat_id: null, beat_index: -1,
    actual_dwell_sec: 0, required_dwell_sec: 0 };
  var speed = 1.0, timer = null, beatStarted = 0, elapsedBeforePause = 0;
  var card = null, textEl = null, listEl = null;

  function beats(route) { return B.filter(function (b) { return b.route === route; }); }
  function currentBeat() {
    var bs = beats(state.route);
    return (state.beat_index >= 0 && state.beat_index < bs.length) ? bs[state.beat_index] : null;
  }
  function solverBusy() {
    if (window.__EO_TOUR_SOLVER_BUSY__) return true;
    var t = document.getElementById("vitals-text");
    return !!(t && /solving/i.test(t.textContent || ""));
  }
  function alertActive() {
    var els = document.querySelectorAll('[role="alert"]');
    for (var i = 0; i < els.length; i++) {
      if (!els[i].hidden && (els[i].textContent || "").trim()) return true;
    }
    return false;
  }
  function emit() {
    var b = currentBeat();
    document.dispatchEvent(new CustomEvent("eo-tour-beat", { detail: {
      beat_id: b ? b.id : null, route: state.route,
      actual_dwell_sec: state.actual_dwell_sec,
      required_dwell_sec: state.required_dwell_sec } }));
  }
  function render() {
    if (!card) buildCard();
    var b = currentBeat();
    card.hidden = !b;
    if (!b) return;
    card.setAttribute("data-tour-beat", b.id);
    card.setAttribute("data-tour-route", b.route);
    card.setAttribute("data-tour-layer", b.layer);
    textEl.textContent = b.card_text;
    var meta = card.querySelector(".tour-meta");
    if (meta) meta.textContent = b.id + " | " + b.layer + " | " +
      b.words + " words | dwell " + b.required_dwell_sec + " s";
    if (listEl) {
      listEl.innerHTML = "";
      beats(state.route).forEach(function (bb, i) {
        var li = document.createElement("li");
        var btn = document.createElement("button");
        btn.type = "button"; btn.textContent = bb.id;
        btn.addEventListener("click", function () { jump(bb.id); });
        if (i === state.beat_index) btn.setAttribute("aria-current", "true");
        li.appendChild(btn); listEl.appendChild(li);
      });
    }
  }
  function stopTimer() { if (timer) { clearTimeout(timer); timer = null; } }
  function schedule() {
    stopTimer();
    if (!state.playing) return;
    var b = currentBeat(); if (!b) return;
    var needMs = Math.max(0, (b.required_dwell_sec / speed) * 1000 - elapsedBeforePause);
    beatStarted = Date.now();
    timer = setTimeout(function () { tick(); }, needMs);
  }
  function tick() {
    // F1 guard: pause on solver busy or alert rollback, resume check later.
    if (solverBusy() || alertActive()) {
      elapsedBeforePause += Date.now() - beatStarted;
      timer = setTimeout(function () { tick(); }, 500);
      beatStarted = Date.now();
      return;
    }
    var b = currentBeat(); if (!b) { pause(); return; }
    state.actual_dwell_sec = Math.round(((elapsedBeforePause + (Date.now() - beatStarted)) / 1000) * 10) / 10;
    state.required_dwell_sec = b.required_dwell_sec;
    emit();
    step(1);
  }
  function runAction(a) {
    if (!a || !a.type || a.type === "none") return;
    try {
      if (a.type === "fit" || a.type === "synthesis" || a.type === "refining") {
        if (window.__eo && window.__eo.fitSection) window.__eo.fitSection(a.type);
        else { var pill = document.querySelector('[data-view="' + a.type + '"]'); if (pill) pill.click(); }
      } else if (a.type === "inspect-stream-43") {
        if (window.__eo && window.__eo.select) window.__eo.select("s43");
        else { var el = document.querySelector('#pfd [data-owner="s43"]');
          if (el) el.dispatchEvent(new MouseEvent("click", { bubbles: true })); }
      }
    } catch (e) { /* live action is best-effort; card still shows */ }
  }
  function syncPills() {
    document.querySelectorAll("[data-tour-persona]").forEach(function (b) {
      var on = b.getAttribute("data-tour-persona") === state.route;
      b.classList.toggle("active", on);
      b.setAttribute("aria-pressed", on ? "true" : "false");
    });
  }
  function show(index) {
    var bs = beats(state.route);
    if (!bs.length) return;
    state.beat_index = Math.max(0, Math.min(bs.length - 1, index));
    var b = bs[state.beat_index];
    state.beat_id = b.id; state.required_dwell_sec = b.required_dwell_sec;
    state.actual_dwell_sec = 0; elapsedBeforePause = 0;
    if (b.tab) {
      var tab = document.querySelector('[data-p17-tab="' + b.tab + '"]');
      if (tab) tab.click();
    }
    document.dispatchEvent(new CustomEvent("eo-tour-start", { detail: { beat_id: b.id, route: state.route } }));
    runAction(b.action);
    syncPills();
    render(); schedule();
  }
  function start(route) {
    if (route && ROUTES[route]) state.route = route;
    var sel = document.getElementById("route-picker");
    if (sel) sel.value = state.route;
    state.playing = !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    show(0);
    if (!state.playing) render();
  }
  function pause() { state.playing = false; stopTimer(); render(); }
  function resume() {
    if (!currentBeat()) { start(state.route); return; }
    state.playing = true; schedule(); render();
  }
  function step(n) {
    var bs = beats(state.route);
    var next = state.beat_index + n;
    if (next >= bs.length) { pause(); state.beat_index = bs.length - 1; render(); return currentBeat(); }
    if (next < 0) next = 0;
    show(next); return currentBeat();
  }
  function jump(id) {
    var bs = beats(state.route);
    for (var i = 0; i < bs.length; i++) if (bs[i].id === id) { show(i); return bs[i]; }
    return null;
  }
  function setSpeed(x) {
    var allowed = [0.75, 1.0, 1.25, 1.5];
    if (allowed.indexOf(x) >= 0) { speed = x; if (state.playing) schedule(); }
    return speed;
  }
  function buildCard() {
    var mount = document.getElementById("tour-mount") || document.body;
    card = document.createElement("section");
    card.id = "eo-tour-card"; card.className = "tour-card"; card.hidden = true;
    card.setAttribute("data-tour-card", "");
    card.setAttribute("aria-label", "Guided tour");
    card.tabIndex = 0;
    card.innerHTML = '<p class="tour-meta"></p><p class="tour-text"></p>' +
      '<div class="tour-controls">' +
      '<button type="button" data-tour-act="play">Play</button>' +
      '<button type="button" data-tour-act="pause">Pause</button>' +
      '<button type="button" data-tour-act="back">Step Back</button>' +
      '<button type="button" data-tour-act="fwd">Next</button>' +
      '<label>Speed <select data-tour-speed>' +
      '<option>0.75</option><option selected>1</option><option>1.25</option><option>1.5</option>' +
      '</select></label></div><ul class="tour-jump"></ul>';
    mount.appendChild(card);
    textEl = card.querySelector(".tour-text");
    listEl = card.querySelector(".tour-jump");
    card.addEventListener("click", function (ev) {
      var act = ev.target.getAttribute && ev.target.getAttribute("data-tour-act");
      if (act === "play") resume(); else if (act === "pause") pause();
      else if (act === "fwd") step(1); else if (act === "back") step(-1);
    });
    card.querySelector("[data-tour-speed]").addEventListener("change", function (ev) {
      setSpeed(parseFloat(ev.target.value));
    });
    card.addEventListener("keydown", function (ev) {
      if (ev.code === "Space") { ev.preventDefault(); state.playing ? pause() : resume(); }
      if (ev.key === "Escape") { pause(); document.dispatchEvent(new CustomEvent("eo-tour-escape", {})); }
    });
  }
  document.addEventListener("DOMContentLoaded", function () {
    buildCard();
    var sel = document.getElementById("route-picker");
    if (sel) sel.addEventListener("change", function () { state.route = sel.value; pause(); state.beat_index = -1; render(); });
    var btn = document.getElementById("tour-start-btn");
    if (btn) btn.addEventListener("click", function () { start(state.route); });
    document.querySelectorAll("[data-tour-persona]").forEach(function (b) {
      b.addEventListener("click", function () { start(b.getAttribute("data-tour-persona")); });
    });
    syncPills();
  });
  window.__EO_TOUR__ = { start: start, pause: pause, resume: resume, step: step,
    jump: jump, setSpeed: setSpeed, currentBeat: currentBeat, beats: beats, state: state };
})();

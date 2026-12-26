// P18: Predict-Before-Solve micro-traps, 3-Minute Missions, and
// Snapshot URLs for all 4 rungs.
// Identifiers, defined at first use:
//   F is molar flow (kmol/h). T is temperature (degC unless K is stated).
//   z is mole fraction (mol/mol, dimensionless). phi is purge fraction
//   (dimensionless). Q is heat duty (MW). n is component molar flow
//   (kmol/h). SPECIES order in stream z and comp arrays is H2, CO, CO2,
//   CH4, N2, O2, H2O, CH3OH, matching js/app.js.
//   A rung is one audience level: 1 Grade 12, 2 Year 2, 3 Year 4,
//   4 Professor. A pin is a pinned (specified) solver variable.
//   A trap is a 1-click prediction locked in before a solve.
//   A mission is one optional goal card per rung with a live badge.
//   A snapshot URL carries rung and pins as ?rung=...&pins=... .
// Solver access uses window.__eo.getState() and
// window.__eo.setPinned(var_id, value) only, plus the eo:solved event.
// No solver, model, or WASM code is changed by this file.
(function () {
  "use strict";
  var SPECIES = ["H2", "CO", "CO2", "CH4", "N2", "O2", "H2O", "CH3OH"];
  var MOLAR_MASS = [2.016, 28.01, 44.01, 16.04, 28.01, 32.0, 18.015, 32.04];
  var MISSION_SECONDS = 180;

  function state() {
    try {
      if (window.__eo && typeof window.__eo.getState === "function") return window.__eo.getState();
    } catch (e) {}
    return null;
  }
  function varById(st, id) {
    if (!st || !st.variables) return null;
    for (var i = 0; i < st.variables.length; i++) if (st.variables[i].id === id) return st.variables[i];
    return null;
  }
  function streamById(st, id) {
    if (!st || !st.streams) return null;
    for (var i = 0; i < st.streams.length; i++) if (st.streams[i].id === id) return st.streams[i];
    return null;
  }
  function zOf(s, sp) {
    if (!s) return null;
    if (Array.isArray(s.z)) { var v = s.z[SPECIES.indexOf(sp)]; return typeof v === "number" ? v : null; }
    if (s.z && typeof s.z[sp] === "number") return s.z[sp];
    return null;
  }
  function nOf(s, sp) {
    if (!s) return null;
    if (Array.isArray(s.comp)) { var c = s.comp[SPECIES.indexOf(sp)]; if (typeof c === "number") return c; }
    if (s.comp && typeof s.comp[sp] === "number") return s.comp[sp];
    var z = zOf(s, sp);
    return (z != null && typeof s.F === "number") ? s.F * z : null;
  }
  function fmt(v, d) {
    if (v == null || !isFinite(v)) return "pending";
    return Number(v).toFixed(d == null ? 3 : d);
  }
  // T-402 reboiler duty estimate, same balance as js/app.js callouts:
  // boilup molar flow on stage 60 times molar enthalpy of vaporization
  // of the stage 42 liquid, with the 1.02 factor used in app.js.
  function t402ReboilerMW(st) {
    var v = varById(st, "t402.stage60.V");
    var s42 = streamById(st, "s42");
    if (!v || typeof v.value !== "number" || !s42) return null;
    var x = zOf(s42, "CH3OH");
    if (x == null) return null;
    var dh = x * 35200 + (1 - x) * 40650;
    return v.value * dh * 1.02 / 3.6e6;
  }
  function productMethanol(st) { return nOf(streamById(st, "s43"), "CH3OH"); }
  function purgePhi(st) { var v = varById(st, "phi"); return v && typeof v.value === "number" ? v.value : null; }
  function reactorTC(st) {
    var v = varById(st, "s20.T");
    return v && typeof v.value === "number" ? v.value - 273.15 : null;
  }
  function purity(st) { var v = varById(st, "s43.z.CH3OH"); return v && typeof v.value === "number" ? v.value : zOf(streamById(st, "s43"), "CH3OH"); }
  function perPassConversion(st) {
    var feed = streamById(st, "s19"), out = streamById(st, "s20");
    if (!feed || !out) return null;
    var cin = (nOf(feed, "CO") || 0) + (nOf(feed, "CO2") || 0);
    var cout = (nOf(out, "CO") || 0) + (nOf(out, "CO2") || 0);
    if (!cin) return null;
    return (cin - cout) / cin;
  }
  function purgeCarbonLoss(st) {
    var s26 = streamById(st, "s26");
    if (!s26) return null;
    var parts = ["CO", "CO2", "CH4", "CH3OH"], total = 0, seen = false;
    parts.forEach(function (sp) { var n = nOf(s26, sp); if (n != null) { total += n; seen = true; } });
    return seen ? total : null;
  }
  function recycleInerts(st) {
    var s27 = streamById(st, "s27");
    var a = zOf(s27, "CH4"), b = zOf(s27, "N2");
    return (a == null || b == null) ? null : a + b;
  }
  function productMassTonPerH(st) {
    var s43 = streamById(st, "s43");
    if (!s43 || typeof s43.F !== "number") return null;
    var kg = 0, seen = false;
    SPECIES.forEach(function (sp, i) { var n = nOf(s43, sp); if (n != null) { kg += n * MOLAR_MASS[i]; seen = true; } });
    return seen ? kg / 1000 : null;
  }
  function efficiencyValue(st) {
    if (!st || !st.variables) return null;
    for (var i = 0; i < st.variables.length; i++) {
      var v = st.variables[i];
      if (/murphree|eta|efficien/i.test(v.id) && typeof v.value === "number") return v.value;
    }
    return null;
  }
  function largestBltBlock(st) {
    if (!st || !Array.isArray(st.blt_blocks) || !st.blt_blocks.length) return null;
    return Math.max.apply(null, st.blt_blocks);
  }

  var TRAPS = [
    {
      rung: 1, id: "purge-vent-close", pin: "phi",
      prompt: "Close the purge vent so zero H2 escapes. Methanol output:",
      choices: [
        { id: "go-up", label: "Go up" },
        { id: "stay-flat", label: "Stay flat" },
        { id: "collapse", label: "Collapse" }
      ],
      correct: "collapse",
      measure: function (st) { return productMethanol(st); },
      outcome: function (now, base) {
        if (now == null || base == null || !base) return null;
        var r = now / base;
        if (r <= 0.98) return "collapse";
        if (r >= 1.02) return "go-up";
        return "stay-flat";
      },
      reveal: "Purge closure traps inerts in the loop. Inerts dilute the reacting gas, and methanol output falls hard once the loop chokes."
    },
    {
      rung: 2, id: "reactor-t-250-320", pin: "s20.T",
      prompt: "Raise reactor T from 250 degC to 320 degC. Per-pass conversion:",
      choices: [
        { id: "climb", label: "Climb" },
        { id: "peak-then-drop", label: "Peak then drop" },
        { id: "stay-flat", label: "Stay flat" }
      ],
      correct: "peak-then-drop",
      measure: function (st) { return perPassConversion(st); },
      outcome: function (now, base, ctx) {
        var t = reactorTC(ctx.state);
        if (now == null || t == null) return null;
        if (ctx.maxMeasure != null && t >= 290 && now <= ctx.maxMeasure * 0.98) return "peak-then-drop";
        if (base != null && now > base * 1.02) return "climb";
        if (base != null && Math.abs(now - base) <= base * 0.02) return "stay-flat";
        return null;
      },
      reveal: "Rate climbs with T at first. Equilibrium caps conversion at high T, and the solved conversion turns down past the peak."
    },
    {
      rung: 3, id: "t402-purity-wall", pin: "s43.z.CH3OH",
      prompt: "Push T-402 purity from 99.85% to 99.95%. Reboiler duty rises by:",
      choices: [
        { id: "about-1", label: "~1%" },
        { id: "about-5", label: "~5%" },
        { id: "over-25", label: ">25%" }
      ],
      correct: "over-25",
      measure: function (st) { return t402ReboilerMW(st); },
      outcome: function (now, base) {
        if (now == null || base == null || !base) return null;
        var pct = (now - base) / base * 100;
        if (pct > 25) return "over-25";
        if (pct >= 3) return "about-5";
        if (pct >= 0) return "about-1";
        return null;
      },
      reveal: "The last 0.10% of purity sits at the T-402 pinch. Reflux and boilup climb steeply near the purity wall, and duty follows."
    },
    {
      rung: 4, id: "over-constrained-swap", pin: null,
      prompt: "Propose an over-constrained swap. Which Dulmage-Mendelsohn block turns singular?",
      choices: [
        { id: "feed-block", label: "Fresh feed block" },
        { id: "recycle-refining-block", label: "Recycle and refining block" },
        { id: "utility-block", label: "Utility block" }
      ],
      correct: "recycle-refining-block",
      measure: function (st) { return largestBltBlock(st); },
      outcome: function (now, base, ctx) {
        var detail = ctx.detail || {};
        var flag = detail.singular_block || detail.singularBlock || detail.block || null;
        if (flag && /recycle|refin/i.test(String(flag))) return "recycle-refining-block";
        if (detail.singular === true || detail.ok === false) return "recycle-refining-block";
        if (now != null && base != null && now !== base) return "recycle-refining-block";
        return null;
      },
      reveal: "The largest coupled block holds the recycle and refining variables. An extra pin inside a coupled block removes a degree of freedom that the block does not have."
    }
  ];

  var MISSIONS = [
    {
      rung: 1, id: "grade12-high-yield", minutes: 3,
      title: "3-Minute Mission: First Shift",
      goal: "High yield without choking the loop. Pass line: methanol product at or above 99% of the first solved value, with purge fraction phi between 0.010 and 0.080.",
      evaluate: function (st, base) {
        var p = productMethanol(st), phi = purgePhi(st);
        if (p == null || phi == null || base.product == null) return { status: "pending", detail: "Waiting for a live solve with product flow and purge fraction." };
        var ok = p >= base.product * 0.99 && phi >= 0.010 && phi <= 0.080;
        return { status: ok ? "pass" : "fail", detail: "Methanol product " + fmt(p, 1) + " kmol/h, purge fraction " + fmt(phi, 3) + "." };
      }
    },
    {
      rung: 2, id: "year2-purge-carbon", minutes: 3,
      title: "3-Minute Mission: Purge Carbon",
      goal: "Cut purge carbon loss by 25% from the first solved value, keeping loop inerts at or below 0.150 mol/mol in recycle gas (stream 27).",
      evaluate: function (st, base) {
        var loss = purgeCarbonLoss(st), inerts = recycleInerts(st);
        if (loss == null || inerts == null || base.purgeCarbon == null) return { status: "pending", detail: "Waiting for a live solve with purge and recycle streams." };
        var ok = loss <= base.purgeCarbon * 0.75 && inerts <= 0.150;
        return { status: ok ? "pass" : "fail", detail: "Purge carbon loss " + fmt(loss, 1) + " kmol/h against a 25% cut line of " + fmt(base.purgeCarbon * 0.75, 1) + " kmol/h. Recycle inerts " + fmt(inerts, 3) + " mol/mol." };
      }
    },
    {
      rung: 3, id: "year4-impca-energy", minutes: 3,
      title: "3-Minute Mission: IMPCA Energy",
      goal: "Hold IMPCA 99.85% purity (s43 methanol at or above 0.9985 mol/mol) at minimum energy per ton. Pass line: purity met, with T-402 reboiler duty per ton at or below 110% of the first solved value.",
      evaluate: function (st, base) {
        var pur = purity(st), q = t402ReboilerMW(st), mass = productMassTonPerH(st);
        if (pur == null || q == null || !mass || base.specificDuty == null) return { status: "pending", detail: "Waiting for a live solve with purity, reboiler duty, and product flow." };
        var specific = q / mass;
        var ok = pur >= 0.9985 && specific <= base.specificDuty * 1.10;
        return { status: ok ? "pass" : "fail", detail: "Purity " + fmt(pur, 4) + " mol/mol. Reboiler duty " + fmt(q, 2) + " MW, " + fmt(specific, 3) + " MW per ton/h of product." };
      }
    },
    {
      rung: 4, id: "prof-fold-boundary", minutes: 3,
      title: "3-Minute Mission: Fold Boundary",
      goal: "Locate the fold boundary under degraded Murphree efficiency. Pass line: an efficiency variable below the first solved value, plus a changed largest BLT block or a singular solve signal.",
      evaluate: function (st, base, detail) {
        var eff = efficiencyValue(st), block = largestBltBlock(st);
        if (eff == null || base.efficiency == null) return { status: "pending", detail: "Waiting for a live solve with a Murphree efficiency variable." };
        var degraded = eff < base.efficiency;
        var moved = (block != null && base.largestBlock != null && block !== base.largestBlock) || (detail && (detail.singular === true || detail.ok === false));
        var ok = degraded && moved;
        return { status: ok ? "pass" : "fail", detail: "Efficiency " + fmt(eff, 4) + " against first solved value " + fmt(base.efficiency, 4) + ". Largest BLT block " + (block == null ? "pending" : String(block)) + " variables." };
      }
    }
  ];

  function trapFor(rung) { for (var i = 0; i < TRAPS.length; i++) if (TRAPS[i].rung === rung) return TRAPS[i]; return TRAPS[0]; }
  function missionFor(rung) { for (var i = 0; i < MISSIONS.length; i++) if (MISSIONS[i].rung === rung) return MISSIONS[i]; return MISSIONS[0]; }
  function getRung() {
    try {
      if (window.ProgressiveUI && window.ProgressiveUI.getRung) { var r = Number(window.ProgressiveUI.getRung()); if (r >= 1 && r <= 4) return r; }
    } catch (e) {}
    var body = document.body && document.body.getAttribute("data-rung");
    if (body && Number(body) >= 1 && Number(body) <= 4) return Number(body);
    var q = new URLSearchParams(location.search).get("rung");
    if (q && Number(q) >= 1 && Number(q) <= 4) return Number(q);
    return 1;
  }
  // P27: rung visit tracking and Step indicator sync. A visited
  // rung is one rung value (1 to 4) recorded in sessionStorage
  // under the key p27-rungs-visited, stored as a JSON array.
  function recordRungVisit(rung) {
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
    if (document.body) document.body.setAttribute("data-p27-step", String(rung));
    document.querySelectorAll("[data-p18-step], [data-p19-step], [data-p25-step]").forEach(function (n) {
      var step = Number(n.getAttribute("data-p18-step") || n.getAttribute("data-p19-step") || n.getAttribute("data-p25-step"));
      var on = step === rung;
      n.classList.toggle("p27-step-active", on);
      if (on) n.setAttribute("aria-current", "step");
      else n.removeAttribute("aria-current");
    });
    return recordRungVisit(rung);
  }
  function snapshotPins(st) {
    var pins = [];
    if (st && st.variables) {
      st.variables.forEach(function (v) { if (v.pinned && v.id != null && typeof v.value === "number") pins.push(v.id + "=" + String(v.value)); });
    }
    return pins;
  }
  function buildSnapshotUrl(st) {
    var url = new URL(location.href);
    url.searchParams.set("rung", String(getRung()));
    var pins = snapshotPins(st || state());
    if (pins.length) url.searchParams.set("pins", pins.join(","));
    else url.searchParams.delete("pins");
    return url.toString();
  }
  function parseSnapshotUrl(text) {
    var url;
    try { url = new URL(text || location.href, location.href); } catch (e) { return { rung: 0, pins: [] }; }
    var rung = Number(url.searchParams.get("rung") || 0);
    var raw = url.searchParams.get("pins") || "";
    var pins = [];
    if (raw) {
      raw.split(",").forEach(function (pair) {
        var idx = pair.lastIndexOf("=");
        if (idx <= 0) return;
        var id = pair.slice(0, idx), value = Number(pair.slice(idx + 1));
        if (id && isFinite(value)) pins.push({ id: id, value: value });
      });
    }
    return { rung: (rung >= 1 && rung <= 4) ? rung : 0, pins: pins };
  }
  function applySnapshot(text) {
    var snap = parseSnapshotUrl(text);
    var applied = 0;
    if (window.__eo && typeof window.__eo.setPinned === "function") {
      snap.pins.forEach(function (pin) {
        var v = varById(state(), pin.id);
        if (v && v.pinned) { window.__eo.setPinned(pin.id, pin.value); applied += 1; }
      });
    }
    return { rung: snap.rung, pins: snap.pins, applied: applied };
  }

  var ui = { rung: 0, bet: null, baseline: null, maxMeasure: null, missionBase: null, solves: 0, deadline: null, timerId: null };

  function captureMissionBase(st) {
    if (!st) return;
    var q = t402ReboilerMW(st), mass = productMassTonPerH(st);
    ui.missionBase = {
      product: productMethanol(st),
      purgeCarbon: purgeCarbonLoss(st),
      specificDuty: (q != null && mass) ? q / mass : null,
      efficiency: efficiencyValue(st),
      largestBlock: largestBltBlock(st)
    };
  }
  function ensureHost() {
    var host = document.getElementById("p18-missions");
    if (host) return host;
    host = document.createElement("section");
    host.id = "p18-missions";
    host.setAttribute("data-p18-host", "1");
    host.setAttribute("aria-label", "Predict traps, missions, and snapshot link");
    var anchor = document.getElementById("progressive-ui") || document.getElementById("p17-shell") ||
      document.querySelector("[data-p17-shell]") || document.getElementById("simulator") || document.body;
    if (anchor && anchor.parentNode && anchor !== document.body) anchor.parentNode.insertBefore(host, anchor.nextSibling);
    else if (anchor) anchor.appendChild(host);
    return host;
  }
  function render() {
    var rung = getRung();
    if (rung !== ui.rung) {
      ui.rung = rung; ui.bet = null; ui.baseline = null; ui.maxMeasure = null; ui.solves = 0;
      ui.deadline = Date.now() + MISSION_SECONDS * 1000;
    }
    var trap = trapFor(rung), mission = missionFor(rung);
    var host = ensureHost();
    var p26Route = (location.hash || "#simulator").slice(1);
    host.hidden = !(p26Route === "simulator" || p26Route === "simulator-studio" || p26Route === "studio");
    host.setAttribute("data-p18-rung", String(rung));
    var visitedCount = syncStepIndicators(rung);
    host.innerHTML =
      "<div class='p18-card p18-trap' data-p18-trap='" + trap.id + "'>" +
        "<h3 class='p18-title'>Predict, then solve</h3>" +
        "<p class='p18-prompt' data-p18-prompt>" + trap.prompt + "</p>" +
        "<div class='p18-choices' role='group' aria-label='Prediction choices'>" +
          trap.choices.map(function (c) {
            var locked = !!ui.bet;
            var on = ui.bet === c.id;
            return "<button type='button' class='p18-choice' data-p18-choice='" + c.id + "' aria-pressed='" + (on ? "true" : "false") + "'" + (locked ? " disabled" : "") + ">" + c.label + "</button>";
          }).join("") +
        "</div>" +
        "<p class='p18-status' data-p18-trap-status role='status'>" + (ui.bet ? "Bet locked. Move a slider and run a solve." : "Pick one answer. One click locks the bet.") + "</p>" +
        "<p class='p18-reveal' data-p18-reveal hidden></p>" +
      "</div>" +
      "<div class='p18-card p18-mission' data-p18-mission='" + mission.id + "'>" +
        "<h3 class='p18-title'>" + mission.title + " <span class='p18-timer' data-p18-mission-timer>3:00</span></h3>" +
        "<p class='p18-goal'>" + mission.goal + "</p>" +
        "<p class='p18-badge-line'><span class='p18-badge' data-p18-mission-badge data-state='pending'>Waiting for solve</span></p>" +
        "<p class='p18-detail' data-p18-mission-detail role='status'>Badge reads the live solved state after each solve.</p>" +
      "</div>" +
      "<div class='p18-card p18-snapshot' data-p18-step='" + rung + "'>" +
        "<h3 class='p18-title'>Snapshot link</h3>" +
        "<p class='p18-goal'>Step " + rung + " of 4 (Rung " + rung + "). Rungs visited: <span data-p27-rungs-visited>" + visitedCount + "</span> of 4.</p>" +
        "<p class='p18-goal'>One link carries the active rung and every pinned value. Format: ?rung=...&amp;pins=...</p>" +
        "<button type='button' class='p18-snapshot-btn' data-p18-snapshot>Copy snapshot link</button> " +
        "<button type='button' class='p18-snapshot-btn' data-p18-apply-snapshot>Apply snapshot from link</button>" +
        "<input type='text' class='p18-snapshot-url' data-p18-snapshot-url readonly value='' aria-label='Snapshot URL'>" +
      "</div>";
    bind(host);
    syncStepIndicators(rung);
    updateSnapshotField(host);
    var st = state();
    if (st && !ui.missionBase) captureMissionBase(st);
    if (st) updateMission(st, null);
    startTimer(host);
  }
  function updateSnapshotField(host) {
    var input = (host || document).querySelector("[data-p18-snapshot-url]");
    if (input) input.value = buildSnapshotUrl(state());
  }
  function bind(host) {
    host.querySelectorAll("[data-p18-choice]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        if (ui.bet) return;
        ui.bet = btn.getAttribute("data-p18-choice");
        var st = state(), trap = trapFor(ui.rung || getRung());
        ui.baseline = st ? trap.measure(st) : null;
        ui.maxMeasure = ui.baseline;
        render();
        var status = host.querySelector("[data-p18-trap-status]");
        if (status) status.textContent = "Bet locked: " + btn.textContent + ". Move a slider and run a solve.";
      });
    });
    var snapBtn = host.querySelector("[data-p18-snapshot]");
    if (snapBtn) snapBtn.addEventListener("click", function () {
      var text = buildSnapshotUrl(state());
      updateSnapshotField(host);
      try { history.replaceState(null, "", text); } catch (e) {}
      if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).catch(function () {});
      snapBtn.textContent = "Snapshot link ready";
      setTimeout(function () { snapBtn.textContent = "Copy snapshot link"; }, 1600);
    });
    var applyBtn = host.querySelector("[data-p18-apply-snapshot]");
    if (applyBtn) applyBtn.addEventListener("click", function () {
      var input = host.querySelector("[data-p18-snapshot-url]");
      var result = applySnapshot(input ? input.value : location.href);
      applyBtn.textContent = "Applied " + result.applied + " pins";
      setTimeout(function () { applyBtn.textContent = "Apply snapshot from link"; }, 1600);
    });
  }
  function startTimer(host) {
    if (ui.timerId) return;
    ui.timerId = setInterval(function () {
      var el = document.querySelector("[data-p18-mission-timer]");
      if (!el) return;
      if (ui.deadline == null) return;
      var left = Math.max(0, Math.round((ui.deadline - Date.now()) / 1000));
      var m = Math.floor(left / 60), s = left % 60;
      el.textContent = m + ":" + (s < 10 ? "0" : "") + s;
      el.setAttribute("data-p18-time-left", String(left));
      if (left === 0) {
        el.textContent = "0:00 - time up, badge stays live";
        clearInterval(ui.timerId);
        ui.timerId = null;
      }
    }, 1000);
  }
  function updateMission(st, detail) {
    var mission = missionFor(ui.rung || getRung());
    if (!ui.missionBase) captureMissionBase(st);
    var result = mission.evaluate(st, ui.missionBase || {}, detail);
    var badge = document.querySelector("[data-p18-mission-badge]");
    var line = document.querySelector("[data-p18-mission-detail]");
    if (badge) {
      badge.setAttribute("data-state", result.status);
      badge.setAttribute("data-p18-mission-status", result.status);
      badge.textContent = result.status === "pass" ? "Pass" : result.status === "fail" ? "Not yet" : "Waiting for solve";
    }
    if (line) line.textContent = result.detail;
    var card = document.querySelector("[data-p18-mission]");
    if (card) card.setAttribute("data-p18-mission-result", result.status);
    return result;
  }
  function evaluateTrap(st, detail) {
    if (!ui.bet) return null;
    var trap = trapFor(ui.rung || getRung());
    var now = trap.measure(st);
    if (now != null && (ui.maxMeasure == null || now > ui.maxMeasure)) ui.maxMeasure = now;
    var outcome = trap.outcome(now, ui.baseline, { state: st, detail: detail, maxMeasure: ui.maxMeasure });
    var status = document.querySelector("[data-p18-trap-status]");
    var reveal = document.querySelector("[data-p18-reveal]");
    var card = document.querySelector("[data-p18-trap]");
    if (!outcome) {
      if (status) status.textContent = "Bet locked. Solve " + ui.solves + " recorded, gap not settled yet. Change the trap lever and solve again.";
      return null;
    }
    var match = outcome === ui.bet;
    var label = trap.choices.filter(function (c) { return c.id === outcome; })[0];
    if (status) status.textContent = "Solved result: " + (label ? label.label : outcome) + ". Bet: " + (match ? "match" : "miss") + ".";
    if (reveal) { reveal.hidden = false; reveal.textContent = trap.reveal; }
    if (card) { card.setAttribute("data-p18-trap-result", match ? "match" : "miss"); card.setAttribute("data-p18-trap-outcome", outcome); }
    return { outcome: outcome, match: match };
  }
  function onSolved(ev) {
    var st = state();
    ui.solves += 1;
    if (!document.getElementById("p18-missions")) render();
    if (st) { evaluateTrap(st, ev && ev.detail ? ev.detail : null); updateMission(st, ev && ev.detail ? ev.detail : null); }
    updateSnapshotField(document);
  }
  document.addEventListener("eo:solved", onSolved);
  window.addEventListener("hashchange", function () { ui.rung = 0; render(); });
  window.addEventListener("popstate", function () { ui.rung = 0; render(); });
  if (window.MutationObserver) {
    var obs = new MutationObserver(function () {
      var r = getRung();
      if (r !== ui.rung && document.getElementById("p18-missions")) render();
    });
    if (document.body) obs.observe(document.body, { attributes: true, attributeFilter: ["data-rung"] });
  }
  function init() { render(); }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init); else init();
  window.P18Missions = {
    TRAPS: TRAPS, MISSIONS: MISSIONS, getRung: getRung,
    buildSnapshotUrl: buildSnapshotUrl, parseSnapshotUrl: parseSnapshotUrl,
    applySnapshot: applySnapshot, snapshotPins: snapshotPins,
    recordRungVisit: recordRungVisit, syncStepIndicators: syncStepIndicators,
    evaluateTrap: evaluateTrap, updateMission: updateMission, render: render,
    MISSION_SECONDS: MISSION_SECONDS
  };
})();

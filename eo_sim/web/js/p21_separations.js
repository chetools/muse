// P21: Year 4 Separations and Capstone panel for column T-402.
// Identifiers, defined at first use:
//   N is stage count (dimensionless count). Stage index j runs
//   from 1 at the condenser end to N at the reboiler end.
//   N_feed is feed stage index (dimensionless count), counted
//   from the condenser end. Feed enters on stage N_feed.
//   x_j is liquid methanol mole fraction on stage j (mol/mol).
//   w_j is liquid water mole fraction on stage j (mol/mol).
//   T_j is temperature on stage j (K in the column profile,
//   degC in stream tables after conversion by subtracting 273.15).
//   L_j is liquid molar flow leaving stage j (kmol/h).
//   V_j is vapor molar flow leaving stage j (kmol/h).
//   The column profile is a flat array with 4 values per stage,
//   in the order x_j, T_j, L_j, V_j, as returned by column_solve.
//   E_M is Murphree tray efficiency (dimensionless, 0 to 1).
//   N_eff is effective stage count (dimensionless count), set to
//   the nearest integer to N times E_M. N_eff is the stage count
//   passed to column_solve for a sensitivity case. Feed stage for
//   a sensitivity case scales by the same factor E_M, rounded and
//   clamped to the valid range for N_eff.
//   R is reflux ratio (dimensionless). R_eff is effective reflux
//   ratio returned by column_solve (dimensionless).
//   N_min is minimum stage count from the Fenske shortcut
//   (dimensionless count). R_min_inf is minimum reflux ratio at
//   infinite stages from the Underwood shortcut (dimensionless).
//   R_min_N is minimum reflux ratio at N stages from the
//   Gilliland correlation (dimensionless). alpha is relative
//   volatility (dimensionless). column_sidecar returns N_min,
//   R_min_inf, R_min_N, and alpha.
//   x_D is distillate methanol mole fraction (mol/mol).
//   x_B is bottoms methanol mole fraction (mol/mol).
//   B is bottoms molar flow (kmol/h).
//   Q_reb is a reboiler duty proxy (MW), computed as the vapor
//   flow from the reboiler stage (kmol/h) times a molar enthalpy
//   of vaporization (kJ/kmol) times 1.02, divided by 3.6e6
//   (kJ/h per MW). The molar enthalpy of vaporization uses the
//   stage 42 basis from the plant panel: 35200 kJ/kmol for
//   methanol and 40650 kJ/kmol for water, weighted by x_B.
//   A pinch stage is a stage where the change in x between
//   successive stages is below 0.005 mol/mol. A pinch zone is a
//   run of at least 3 pinch stages.
//   F is stream molar flow (kmol/h). z is stream mole fraction
//   (mol/mol). comp is component molar flow (kmol/h). SPECIES
//   order in z and comp arrays is H2, CO, CO2, CH4, N2, O2,
//   H2O, CH3OH, matching js/app.js.
//   P_MeOH is refined methanol product component flow (kmol/h),
//   taken from stream s43 comp for CH3OH.
// Solver access: window.__eo.adapter.call routes a request to
// the single active solver kernel, as documented in js/app.js.
// Commands used here are column_solve and column_sidecar only.
// Plant state comes from the eo:solved event detail and from
// window.__EO_STATE__. No plant pin is set or released here, and
// no solver state is mutated by the export or counterfactual
// calculations. The counterfactual section is a stoichiometric
// estimate at the solved product rate, labelled as an estimate
// at the point of display. Panel mounts inside the right-hand
// inspector as a collapsed card. No PFD node is created.
(function () {
  "use strict";
  var SPECIES = ["H2", "CO", "CO2", "CH4", "N2", "O2", "H2O", "CH3OH"];
  var MEOH = 7;
  var DEFAULT_N = 60;
  var DEFAULT_FEED = 40;
  var PINCH_DX = 0.005;
  var state = {
    plant: null, solve: null, sidecar: null, busy: false,
    error: "", sens: [], sensBusy: false
  };
  var panel = null;

  function $(sel, root) { return (root || document).querySelector(sel); }
  function isNum(v) { return typeof v === "number" && isFinite(v); }
  function fmt(v, d) {
    if (!isNum(v)) return "pending";
    return Number(v).toLocaleString("en-US", {
      minimumFractionDigits: d == null ? 2 : d,
      maximumFractionDigits: d == null ? 2 : d
    });
  }
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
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
  function zOf(s, idx) {
    if (!s) return null;
    if (Array.isArray(s.z)) return isNum(s.z[idx]) ? s.z[idx] : null;
    if (s.z && isNum(s.z[SPECIES[idx]])) return s.z[SPECIES[idx]];
    return null;
  }
  function nOf(s, idx) {
    if (!s) return null;
    if (Array.isArray(s.comp)) return isNum(s.comp[idx]) ? s.comp[idx] : null;
    if (s.comp && isNum(s.comp[SPECIES[idx]])) return s.comp[SPECIES[idx]];
    var z = zOf(s, idx);
    return (z != null && isNum(s.F)) ? s.F * z : null;
  }
  function currentRung() {
    try {
      var b = document.body && document.body.getAttribute("data-rung");
      if (b) return Number(b);
      var q = new URLSearchParams(location.search).get("rung");
      if (q) return Number(q);
      if (window.ProgressiveUI && typeof window.ProgressiveUI.getRung === "function") {
        return Number(window.ProgressiveUI.getRung() || 0);
      }
    } catch (e) {}
    return 0;
  }
  function solverCall(req) {
    if (window.__eo && window.__eo.adapter && typeof window.__eo.adapter.call === "function") {
      return window.__eo.adapter.call(req);
    }
    return Promise.resolve({ ok: false, error: "solver bridge unavailable" });
  }
  function profileStages(solve) {
    var out = [];
    if (!solve || !Array.isArray(solve.profile)) return out;
    var n = Number(solve.n) || Math.floor(solve.profile.length / 4);
    for (var j = 0; j < n; j++) {
      var base = j * 4;
      out.push({
        j: j + 1,
        x: solve.profile[base],
        T: solve.profile[base + 1],
        L: solve.profile[base + 2],
        V: solve.profile[base + 3]
      });
    }
    return out;
  }
  function pinchZones(stages) {
    var zones = [], run = [];
    for (var i = 1; i < stages.length; i++) {
      var dx = Math.abs(stages[i].x - stages[i - 1].x);
      if (isNum(dx) && dx < PINCH_DX) { run.push(stages[i].j); }
      else { if (run.length >= 3) zones.push(run.slice()); run = []; }
    }
    if (run.length >= 3) zones.push(run.slice());
    return zones;
  }
  function reboilerProxy(solve, stages) {
    if (!solve || !stages.length) return null;
    var last = stages[stages.length - 1];
    var v = isNum(last.V) && last.V > 0 ? last.V : null;
    if (v == null) {
      for (var i = stages.length - 1; i >= 0; i--) {
        if (isNum(stages[i].V) && stages[i].V > 0) { v = stages[i].V; break; }
      }
    }
    if (v == null || !isNum(solve.x_bottoms)) return null;
    var dh = solve.x_bottoms * 35200 + (1 - solve.x_bottoms) * 40650;
    return v * dh * 1.02 / 3.6e6;
  }
  function inputs() {
    var nEl = $("#p21-n"), fEl = $("#p21-feed"), eEl = $("#p21-eff"), rEl = $("#p21-reflux");
    var n = Math.round(Number(nEl && nEl.value) || DEFAULT_N);
    n = Math.min(60, Math.max(4, n));
    var f = Math.round(Number(fEl && fEl.value) || DEFAULT_FEED);
    f = Math.min(n - 1, Math.max(2, f));
    var eff = Number(eEl && eEl.value);
    if (!isNum(eff)) eff = 1;
    eff = Math.min(1, Math.max(0.4, eff));
    var reflux = Number(rEl && rEl.value);
    if (!isNum(reflux) || reflux <= 0) reflux = null;
    if (nEl) nEl.value = n;
    if (fEl) { fEl.value = f; fEl.max = n - 1; }
    if (eEl) eEl.value = eff.toFixed(2);
    return { n: n, feed: f, eff: eff, reflux: reflux };
  }
  function effCase(inp, eff, feed) {
    var nEff = Math.max(4, Math.round(inp.n * eff));
    var fEff = Math.round(feed * eff);
    fEff = Math.min(nEff - 1, Math.max(2, fEff));
    return { n: nEff, feed: fEff, eff: eff };
  }

  function plotSvg(stages, feedStage) {
    if (!stages.length) return '<p class="p21-note">Profile: pending column solve.</p>';
    var W = 640, H = 300, L = 52, R = 52, T = 14, B = 34;
    var tMin = Infinity, tMax = -Infinity;
    stages.forEach(function (s) {
      if (isNum(s.T)) { if (s.T < tMin) tMin = s.T; if (s.T > tMax) tMax = s.T; }
    });
    if (!isFinite(tMin) || tMax <= tMin) { tMin = 300; tMax = 400; }
    function X(j) { return L + (j - 1) / Math.max(1, stages.length - 1) * (W - L - R); }
    function Yx(v) { return (H - B) - Math.max(0, Math.min(1, v)) * (H - T - B); }
    function Yt(v) { return (H - B) - (v - tMin) / (tMax - tMin) * (H - T - B); }
    function path(key, fn) {
      var d = "";
      stages.forEach(function (s, i) {
        var v = key === "T" ? s.T : (key === "w" ? (isNum(s.x) ? 1 - s.x : null) : s.x);
        if (!isNum(v)) return;
        d += (d ? " L" : "M") + X(s.j).toFixed(1) + " " + fn(v).toFixed(1);
      });
      return d;
    }
    var zones = pinchZones(stages);
    var s = "";
    s += '<svg viewBox="0 0 ' + W + " " + H + '" class="p21-plot-svg" role="img" aria-label="T-402 tray profile plot">';
    zones.forEach(function (z) {
      s += '<rect x="' + X(z[0]).toFixed(1) + '" y="' + T + '" width="' +
        Math.max(2, X(z[z.length - 1]) - X(z[0])).toFixed(1) + '" height="' + (H - T - B) +
        '" class="p21-pinch"/>';
    });
    s += '<line x1="' + L + '" y1="' + (H - B) + '" x2="' + (W - R) + '" y2="' + (H - B) + '" class="p21-axis"/>';
    s += '<line x1="' + L + '" y1="' + T + '" x2="' + L + '" y2="' + (H - B) + '" class="p21-axis"/>';
    s += '<line x1="' + (W - R) + '" y1="' + T + '" x2="' + (W - R) + '" y2="' + (H - B) + '" class="p21-axis"/>';
    if (feedStage >= 1 && feedStage <= stages.length) {
      s += '<line x1="' + X(feedStage) + '" y1="' + T + '" x2="' + X(feedStage) + '" y2="' + (H - B) + '" class="p21-feed-line"/>';
      s += '<text x="' + (X(feedStage) + 4) + '" y="' + (T + 10) + '" class="p21-plot-text">Feed stage ' + feedStage + "</text>";
    }
    s += '<path d="' + path("x", Yx) + '" class="p21-line-meoh" fill="none"/>';
    s += '<path d="' + path("w", Yx) + '" class="p21-line-water" fill="none"/>';
    s += '<path d="' + path("T", Yt) + '" class="p21-line-temp" fill="none"/>';
    s += '<text x="' + L + '" y="' + (H - 8) + '" class="p21-plot-text">Stage 1 (condenser end) to stage ' + stages.length + " (reboiler end)</text>";
    s += '<text x="' + (W - R - 120) + '" y="' + (T + 10) + '" class="p21-plot-text">T range ' + fmt(tMin, 0) + " to " + fmt(tMax, 0) + " K</text>";
    s += "</svg>";
    var zoneText = zones.length
      ? zones.map(function (z) { return "stages " + z[0] + " to " + z[z.length - 1]; }).join("; ")
      : "none detected at the 0.005 mol/mol threshold";
    s += '<p class="p21-note">Lines: methanol x_j (mol/mol, left axis, 0 to 1), water w_j = 1 minus x_j (mol/mol, binary basis, left axis), temperature T_j (K, right scale, range stated on the plot). Shaded bands: pinch zones (' + esc(zoneText) + ").</p>";
    return s;
  }

  function buildPanel() {
    if (document.getElementById("p21-separations")) return document.getElementById("p21-separations");
    var host = document.querySelector("section.inspector") || document.getElementById("inspector");
    if (!host) return null;
    var root = document.createElement("details");
    root.setAttribute("id", "p21-separations");
    root.setAttribute("class", "p21-separations");
    root.setAttribute("aria-label", "Year 4 separations and capstone panel");
    var html = "";
    html += "<summary class=\"p21-summary\">T-402 Separations and Capstone (P21)</summary>";
    html += '<div class="p21-body">';
    html += '<p class="p21-note">Live 60-stage T-402 profile at the base stage count. Stage count N, feed stage N_feed, Murphree efficiency E_M, and reflux ratio R are set in the controls. A sensitivity case uses effective stage count N_eff in place of N.</p>';
    html += '<div class="p21-controls">';
    html += '<label class="p21-field">N (stages)<input id="p21-n" type="number" min="4" max="60" step="1" value="60"></label>';
    html += '<label class="p21-field">N_feed (stage)<input id="p21-feed" type="number" min="2" max="59" step="1" value="40"></label>';
    html += '<label class="p21-field">E_M (dimensionless)<input id="p21-eff" type="number" min="0.40" max="1.00" step="0.05" value="1.00"></label>';
    html += '<label class="p21-field">R (dimensionless)<input id="p21-reflux" type="number" min="0.10" step="0.05" placeholder="solved"></label>';
    html += "</div>";
    html += '<div class="p21-actions"><button type="button" class="p21-btn" id="p21-run">Solve profile</button>';
    html += '<button type="button" class="p21-btn" id="p21-sens-run">Run sensitivity lab</button></div>';
    html += '<p class="p21-line" id="p21-status" aria-live="polite">Profile: pending column solve.</p>';
    html += '<div id="p21-plot"></div>';
    html += '<p class="p21-line" id="p21-readout"></p>';
    html += '<p class="p21-line" id="p21-sidecar"></p>';
    html += '<h4 class="p21-subtitle">Feed-Stage and Efficiency Sensitivity</h4>';
    html += '<div id="p21-sens"><p class="p21-note">Sensitivity: pending. Cases vary E_M at 0.70, 0.85, and 1.00, and N_feed at the set value minus 5, the set value, and the set value plus 5, clamped to the valid range. Penalty columns report change in R_eff and change in Q_reb against the E_M = 1.00, set-feed case.</p></div>';
    html += '<h4 class="p21-subtitle">Grey Syngas and Green e-Methanol Counterfactual</h4>';
    html += '<div class="p21-controls"><label class="p21-field">Hydrogen price (USD/kg)<input id="p21-h2-price" type="number" min="0" step="0.5" value="3.0"></label></div>';
    html += '<div id="p21-counter"></div>';
    html += '<h4 class="p21-subtitle">Stream Table and KPI Export</h4>';
    html += '<div class="p21-actions"><button type="button" class="p21-btn" id="p21-csv">Download CSV</button>';
    html += '<button type="button" class="p21-btn" id="p21-md">Download Markdown</button>';
    html += '<button type="button" class="p21-btn" id="p21-copy-md">Copy Markdown</button></div>';
    html += '<p class="p21-line" id="p21-export-status">Export: pending solved plant state.</p>';
    html += "</div>";
    root.innerHTML = html;
    host.appendChild(root);
    $("#p21-run", root).addEventListener("click", runSolve);
    $("#p21-sens-run", root).addEventListener("click", runSensitivity);
    $("#p21-csv", root).addEventListener("click", function () { download("methanol-stream-table.csv", streamCsv(), "text/csv"); });
    $("#p21-md", root).addEventListener("click", function () { download("methanol-stream-table.md", streamMarkdown(), "text/markdown"); });
    $("#p21-copy-md", root).addEventListener("click", copyMarkdown);
    var price = $("#p21-h2-price", root);
    if (price) price.addEventListener("input", renderCounter);
    return root;
  }

  function renderSolve() {
    var status = document.getElementById("p21-status");
    var plot = document.getElementById("p21-plot");
    var readout = document.getElementById("p21-readout");
    var side = document.getElementById("p21-sidecar");
    if (!status) return;
    if (state.error) { status.textContent = "Column solve failed: " + state.error; return; }
    if (!state.solve) { status.textContent = state.busy ? "Column solve running." : "Profile: pending column solve."; return; }
    var r = state.solve;
    var stages = profileStages(r);
    status.textContent = "Column solve: converged = " + String(!!r.converged) +
      ", N = " + fmt(r.n, 0) + ", N_feed = " + fmt(r.n_feed, 0) +
      ", R_eff = " + fmt(r.reflux_effective, 3) + ", solve time = " + fmt(r.solve_ms, 1) + " ms.";
    if (plot) plot.innerHTML = plotSvg(stages, Number(r.n_feed) || DEFAULT_FEED);
    if (readout) {
      readout.textContent = "x_D = " + fmt(r.x_distillate, 5) + " mol/mol; x_B = " + fmt(r.x_bottoms, 5) +
        " mol/mol; B = " + fmt(r.bottoms_flow, 1) + " kmol/h; Q_reb proxy = " + fmt(reboilerProxy(r, stages), 2) +
        " MW (basis stated in the header note of the source file); rcond = " + fmt(r.rcond, 3) + ".";
    }
    if (side) {
      var sc = state.sidecar || r;
      side.textContent = "Shortcut sidecar: N_min = " + fmt(sc.n_min, 2) + " stages; R_min_inf = " +
        fmt(sc.r_min_inf, 3) + "; R_min_N = " + fmt(sc.r_min_n, 3) +
        (isNum(sc.alpha) ? "; alpha = " + fmt(sc.alpha, 3) : "") + ".";
    }
  }
  function renderSens() {
    var host = document.getElementById("p21-sens");
    if (!host) return;
    if (!state.sens.length) return;
    var base = null;
    state.sens.forEach(function (row) { if (row.isBase) base = row; });
    var html = '<table class="p21-table"><thead><tr><th scope="col">Case</th><th scope="col">N_eff</th><th scope="col">N_feed</th><th scope="col">R_eff</th><th scope="col">Delta R_eff</th><th scope="col">Q_reb proxy (MW)</th><th scope="col">Delta Q_reb (MW)</th><th scope="col">x_D (mol/mol)</th></tr></thead><tbody>';
    state.sens.forEach(function (row) {
      var dR = (base && isNum(row.reflux) && isNum(base.reflux)) ? row.reflux - base.reflux : null;
      var dQ = (base && isNum(row.qreb) && isNum(base.qreb)) ? row.qreb - base.qreb : null;
      html += "<tr><td>" + esc(row.label) + "</td><td>" + fmt(row.n, 0) + "</td><td>" + fmt(row.feed, 0) +
        "</td><td>" + fmt(row.reflux, 3) + "</td><td>" + fmt(dR, 3) + "</td><td>" + fmt(row.qreb, 2) +
        "</td><td>" + fmt(dQ, 2) + "</td><td>" + fmt(row.xd, 5) + "</td></tr>";
    });
    html += "</tbody></table>";
    html += '<p class="p21-note">As purity approaches 0.9995 mol/mol, the pinch zone widens and the penalties in R_eff and Q_reb grow faster than the purity gain. Table values come from column_solve at each case stage count and feed stage.</p>';
    host.innerHTML = html;
  }
  function renderCounter() {
    var host = document.getElementById("p21-counter");
    if (!host) return;
    var st = state.plant;
    var s43 = st ? streamById(st, "s43") : null;
    var pMeoh = s43 ? nOf(s43, MEOH) : null;
    var priceEl = document.getElementById("p21-h2-price");
    var h2Price = priceEl ? Number(priceEl.value) : NaN;
    if (!isNum(h2Price) || h2Price < 0) h2Price = 3;
    if (!isNum(pMeoh) || pMeoh <= 0) {
      host.innerHTML = '<p class="p21-note">Counterfactual: pending solved product rate from stream s43.</p>';
      return;
    }
    // Stoichiometric estimate for CO2 + 3 H2 -> CH3OH + H2O:
    // per 1 kmol methanol, feed is 1 kmol CO2 and 3 kmol H2,
    // and water byproduct is 1 kmol. Molar masses (kg/kmol):
    // H2 2.016, CO2 44.01, H2O 18.015, CH3OH 32.04.
    var h2KmolH = 3 * pMeoh, co2KmolH = pMeoh, h2oKmolH = pMeoh;
    var h2KgH = h2KmolH * 2.016;
    var h2CostH = h2KgH * h2Price;
    var meohTH = pMeoh * 32.04 / 1000;
    var h2CostT = meohTH > 0 ? h2CostH / meohTH : null;
    var s42 = st ? streamById(st, "s42") : null;
    var greyWater = s42 && isNum(s42.F) ? s42.F : null;
    var html = '<table class="p21-table"><thead><tr><th scope="col">Item (per hour at solved product rate)</th><th scope="col">Grey syngas plant (solved)</th><th scope="col">Green e-methanol estimate</th></tr></thead><tbody>';
    html += "<tr><td>Methanol product P_MeOH (kmol/h)</td><td>" + fmt(pMeoh, 1) + "</td><td>" + fmt(pMeoh, 1) + " (same rate)</td></tr>";
    html += "<tr><td>Hydrogen feed (kmol/h)</td><td>from syngas, solved streams</td><td>" + fmt(h2KmolH, 1) + "</td></tr>";
    html += "<tr><td>Carbon dioxide feed (kmol/h)</td><td>from syngas, solved streams</td><td>" + fmt(co2KmolH, 1) + "</td></tr>";
    html += "<tr><td>Water load to separation (kmol/h)</td><td>s42 flow = " + fmt(greyWater, 1) + "</td><td>reaction water = " + fmt(h2oKmolH, 1) + ", added to feed water</td></tr>";
    html += "<tr><td>Hydrogen cost (USD/h)</td><td>inside syngas cost</td><td>" + fmt(h2CostH, 0) + " at " + fmt(h2Price, 2) + " USD/kg</td></tr>";
    html += "<tr><td>Hydrogen cost (USD/t methanol)</td><td>inside syngas cost</td><td>" + fmt(h2CostT, 0) + "</td></tr>";
    html += "</tbody></table>";
    html += '<p class="p21-note">Estimate basis: reaction CO2 + 3 H2 -&gt; CH3OH + H2O at the solved product rate, with no conversion loss. Higher water per unit methanol raises the liquid load on T-402 and raises Q_reb at fixed purity. Hydrogen price sensitivity is linear in the hydrogen price input, at fixed product rate.</p>';
    host.innerHTML = html;
  }
  function renderExportStatus() {
    var elx = document.getElementById("p21-export-status");
    if (!elx) return;
    var n = state.plant && Array.isArray(state.plant.streams) ? state.plant.streams.length : 0;
    elx.textContent = n ? "Export: " + n + " streams in the solved state, ready for CSV and Markdown download." : "Export: pending solved plant state.";
  }
  function renderAll() {
    if (!panel) panel = buildPanel();
    if (!panel) return;
    var rung = currentRung();
    panel.style.display = (rung === 1 || rung === 2) ? "none" : "";
    renderSolve(); renderSens(); renderCounter(); renderExportStatus();
  }

  function runSolve() {
    if (state.busy) return Promise.resolve(null);
    var inp = inputs();
    var c = effCase(inp, inp.eff, inp.feed);
    state.busy = true; state.error = ""; renderSolve();
    var req = { cmd: "column_solve", n: c.n, n_feed: c.feed };
    if (inp.reflux != null) req.reflux = inp.reflux;
    return solverCall(req).then(function (r) {
      state.busy = false;
      if (!r || !r.ok) { state.error = (r && r.error) || "no response"; renderSolve(); return r; }
      state.solve = r;
      return solverCall({ cmd: "column_sidecar", n: c.n }).then(function (sc) {
        if (sc && sc.ok) state.sidecar = sc;
        renderSolve(); return r;
      });
    }).catch(function (e) {
      state.busy = false; state.error = String(e && e.message || e); renderSolve(); return null;
    });
  }
  function runSensitivity() {
    if (state.sensBusy) return Promise.resolve([]);
    var inp = inputs();
    var feeds = [];
    [inp.feed - 5, inp.feed, inp.feed + 5].forEach(function (f) {
      var cf = Math.min(inp.n - 1, Math.max(2, f));
      if (feeds.indexOf(cf) < 0) feeds.push(cf);
    });
    var cases = [];
    [0.70, 0.85, 1.00].forEach(function (eff) {
      feeds.forEach(function (f) {
        var c = effCase(inp, eff, f);
        cases.push({ label: "E_M " + eff.toFixed(2) + ", feed " + f, n: c.n, feed: c.feed, eff: eff, isBase: eff === 1 && f === inp.feed });
      });
    });
    state.sensBusy = true;
    var chain = Promise.resolve([]);
    cases.forEach(function (c) {
      chain = chain.then(function (rows) {
        var req = { cmd: "column_solve", n: c.n, n_feed: c.feed };
        if (inp.reflux != null) req.reflux = inp.reflux;
        return solverCall(req).then(function (r) {
          if (r && r.ok) {
            var stages = profileStages(r);
            rows.push({ label: c.label, n: c.n, feed: c.feed, reflux: r.reflux_effective, qreb: reboilerProxy(r, stages), xd: r.x_distillate, isBase: c.isBase });
          }
          return rows;
        }).catch(function () { return rows; });
      });
    });
    return chain.then(function (rows) {
      state.sensBusy = false; state.sens = rows; renderSens(); return rows;
    });
  }

  function streamRows() {
    var st = state.plant;
    if (!st || !Array.isArray(st.streams)) return [];
    return st.streams.map(function (s) {
      var row = {
        id: s.id || "", label: s.label || "",
        F: isNum(s.F) ? s.F : null,
        T_C: isNum(s.T) ? s.T - 273.15 : null,
        P: isNum(s.P) ? s.P : null, z: []
      };
      for (var i = 0; i < SPECIES.length; i++) row.z.push(zOf(s, i));
      return row;
    });
  }
  function csvCell(v) {
    var t = v == null ? "" : String(v);
    return /[",\n]/.test(t) ? '"' + t.replace(/"/g, '""') + '"' : t;
  }
  function streamCsv() {
    var head = ["stream", "label", "F_kmol_h", "T_degC", "P_kPa"].concat(SPECIES.map(function (sp) { return "z_" + sp; }));
    var lines = [head.join(",")];
    streamRows().forEach(function (r) {
      var cells = [r.id, r.label, isNum(r.F) ? r.F.toFixed(4) : "", isNum(r.T_C) ? r.T_C.toFixed(2) : "", isNum(r.P) ? r.P.toFixed(1) : ""]
        .concat(r.z.map(function (z) { return isNum(z) ? z.toFixed(6) : ""; }));
      lines.push(cells.map(csvCell).join(","));
    });
    return lines.join("\n") + "\n";
  }
  function streamMarkdown() {
    var lines = [];
    lines.push("# Methanol plant stream table");
    lines.push("");
    lines.push("F is molar flow (kmol/h). T is temperature (degC). P is pressure (kPa). z columns are mole fractions (mol/mol).");
    lines.push("");
    if (state.solve) {
      lines.push("T-402 column solve: N = " + fmt(state.solve.n, 0) + ", N_feed = " + fmt(state.solve.n_feed, 0) +
        ", R_eff = " + fmt(state.solve.reflux_effective, 3) + ", x_D = " + fmt(state.solve.x_distillate, 5) +
        " mol/mol, x_B = " + fmt(state.solve.x_bottoms, 5) + " mol/mol, B = " + fmt(state.solve.bottoms_flow, 1) + " kmol/h.");
      lines.push("");
    }
    lines.push("| Stream | Label | F (kmol/h) | T (degC) | P (kPa) | " + SPECIES.join(" | ") + " |");
    lines.push("|---|---|---|---|---|" + SPECIES.map(function () { return "---"; }).join("|") + "|");
    streamRows().forEach(function (r) {
      lines.push("| " + r.id + " | " + String(r.label).replace(/\|/g, "/") + " | " +
        (isNum(r.F) ? r.F.toFixed(2) : "") + " | " + (isNum(r.T_C) ? r.T_C.toFixed(1) : "") + " | " +
        (isNum(r.P) ? r.P.toFixed(0) : "") + " | " + r.z.map(function (z) { return isNum(z) ? z.toFixed(4) : ""; }).join(" | ") + " |");
    });
    lines.push("");
    return lines.join("\n");
  }
  function download(name, text, mime) {
    var st = document.getElementById("p21-export-status");
    if (!state.plant) { if (st) st.textContent = "Export: pending solved plant state, download held."; return false; }
    try {
      var blob = new Blob([text], { type: mime + ";charset=utf-8" });
      var url = URL.createObjectURL(blob);
      var a = document.createElement("a");
      a.href = url; a.download = name;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(function () { URL.revokeObjectURL(url); }, 500);
      if (st) st.textContent = "Export: downloaded " + name + " (" + text.length + " characters).";
      return true;
    } catch (e) {
      if (st) st.textContent = "Export failed: " + String(e && e.message || e);
      return false;
    }
  }
  function copyMarkdown() {
    var st = document.getElementById("p21-export-status");
    if (!state.plant) { if (st) st.textContent = "Export: pending solved plant state, copy held."; return Promise.resolve(false); }
    var text = streamMarkdown();
    if (navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
      return navigator.clipboard.writeText(text).then(function () {
        if (st) st.textContent = "Export: Markdown copied (" + text.length + " characters).";
        return true;
      }).catch(function () { return download("methanol-stream-table.md", text, "text/markdown"); });
    }
    return Promise.resolve(download("methanol-stream-table.md", text, "text/markdown"));
  }

  function applySolved(detail) {
    var st = solvedState(detail);
    if (st) state.plant = st;
    renderAll();
  }
  function init() {
    panel = buildPanel();
    if (!panel) return;
    var rv = varById(window.__EO_STATE__ || null, "reflux_ratio");
    var rEl = document.getElementById("p21-reflux");
    if (rEl && rv && isNum(rv.value)) rEl.value = Number(rv.value).toFixed(2);
    renderAll();
    if (window.__EO_STATE__) applySolved(null);
  }
  document.addEventListener("eo:solved", function (ev) { applySolved(ev && ev.detail ? ev.detail : null); });
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
  window.P21Separations = {
    runSolve: runSolve,
    runSensitivity: runSensitivity,
    profileStages: profileStages,
    pinchZones: pinchZones,
    reboilerProxy: reboilerProxy,
    streamCsv: streamCsv,
    streamMarkdown: streamMarkdown,
    applySolved: applySolved,
    getState: function () { return state; }
  };
})();

// P22: Faculty and PSE Internals lab (Rung 4 and Sandbox).
// Identifiers, defined at first use:
//   J is the scaled Jacobian matrix (dimensionless after registry
//   scaling). J has n_eqs rows and n_vars columns. Base plant values
//   are n_eqs equal to 662 and n_vars equal to 776, read live from
//   state fields n_eqs and n_vars when present.
//   A BLT block is one diagonal block in the block lower triangular
//   (BLT) form from the Dulmage-Mendelsohn decomposition, a structural
//   matching of equations to variables. blt_blocks is the live list
//   of BLT block sizes (variable count per block, dimensionless).
//   y is one calculated (unpinned) variable, the tornado target.
//   u_k is pinned candidate k (dimensionless index k), a pinned
//   variable that a swap could release. E_k is the normalized
//   elasticity of candidate k (dimensionless), defined as
//   E_k = |(scale(u_k) / scale(y)) * (dy / du_k)|, with scale(.)
//   the registry Newton scale of the named variable. E_k appears
//   in visible copy only in the whitelisted symbol form E_k.
//   A candidate is one entry in a request_pin response, with fields
//   var_id (identifier), label (display name), value (candidate
//   units), elasticity (E_k), bucket (active, weak, or singular),
//   group (unit_lever, stream_input, or model_parameter), owner
//   (owning stream or unit), and reason (plain text, singular only).
//   A sweep point is one entry in a run_sweep response, with fields
//   x (swept pinned value, swept variable units), converged (true
//   or false), iterations (Newton iteration count, dimensionless),
//   and ys (map from recorded variable identifier to value or null).
//   A fold is a sweep point where the converged branch ends or the
//   slope of y against x changes sign, marking a fold candidate.
//   A snapshot URL carries rung and pins as ?rung=...&pins=... ,
//   the P18 format from js/p18_missions.js.
// Solver access: window.__eo.getState() for live state,
// window.__eo.adapter.call for request_pin and run_sweep dispatch,
// plus the eo:solved event. No solver, model, or WASM code changes.
// Mount rule: panel mounts only inside the right-hand Inspector
// section as a collapsed card. Panel never mounts in the top pin
// drawer and never mounts above the PFD canvas.
(function () {
  "use strict";

  var FALLBACK_N_EQS = 662;
  var FALLBACK_N_VARS = 776;
  var TORNADO_LIMIT = 6;
  var SWEEP_DEFAULT_POINTS = 21;

  var TEACH_PROMPTS = [
    { rung: 2, mode: null, title: "Rung 2 lab, 15 minutes",
      prompt: "Lab prompt: record the pinned set, change one pinned flow value, and state the sign of the change in product methanol flow from the solved balance. Close with the stream table row that proves the stated sign." },
    { rung: 3, mode: null, title: "Rung 3 lab, 15 minutes",
      prompt: "Lab prompt: open the adjoint tornado for product purity, rank the top three levers by E_k, and state the physical path from the strongest lever to product purity through the column balance." },
    { rung: 4, mode: "sandbox", title: "Rung 4 lab, 15 minutes",
      prompt: "Lab prompt: trace a continuation sweep toward a fold candidate, record the last converged point, and name the BLT block that contains the swept variable and the recorded variable." }
  ];

  var ui = {
    state: null, targetId: null, candidates: null, tornadoError: "",
    sweepXId: null, sweepYId: null, sweepResult: null, sweepError: "",
    blockIndex: -1, busyTornado: false, busySweep: false
  };

  function $(sel, root) {
    try { return (root || document).querySelector(sel); } catch (e) { return null; }
  }
  function isNum(v) { return typeof v === "number" && isFinite(v); }
  function fmt(v, d) {
    if (!isNum(v)) return "pending";
    return Number(v).toLocaleString("en-US", {
      minimumFractionDigits: d == null ? 3 : d,
      maximumFractionDigits: d == null ? 3 : d });
  }
  function fmtSci(v) {
    if (!isNum(v)) return "pending";
    return Number(v).toExponential(2);
  }
  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }
  function esc(s) {
    return String(s == null ? "" : s).replace(/&/g, "&amp;")
      .replace(/</g, "&lt;").replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }
  // Display name: label field first, else identifier with
  // underscores replaced by spaces, so raw snake case identifiers
  // never reach visible copy.
  function displayName(v) {
    if (!v) return "pending variable";
    var label = typeof v === "string" ? v : (v.label || v.var_id || v.id || "");
    var clean = String(label || "pending variable").replace(/_/g, " ").trim();
    return clean || "pending variable";
  }
  function candId(c) { return c ? (c.var_id || c.id || "") : ""; }
  function candElasticity(c) {
    return c && isNum(c.elasticity) ? Math.abs(c.elasticity) : 0;
  }

  function solvedState(detail) {
    var st = null;
    try {
      if (detail && detail.state) st = detail.state;
      else if (detail && (detail.streams || detail.variables)) st = detail;
      if (!st && typeof window.__EO_STATE__ !== "undefined") st = window.__EO_STATE__;
      if (!st && window.__eo && typeof window.__eo.getState === "function") st = window.__eo.getState();
    } catch (e) { st = null; }
    return st;
  }
  function varById(st, id) {
    if (!st || !Array.isArray(st.variables)) return null;
    for (var i = 0; i < st.variables.length; i++) {
      if (st.variables[i] && st.variables[i].id === id) return st.variables[i];
    }
    return null;
  }
  function adapterCall(request) {
    try {
      if (window.__eo && window.__eo.adapter &&
          typeof window.__eo.adapter.call === "function") {
        return window.__eo.adapter.call(request);
      }
    } catch (e) {}
    return Promise.resolve({ ok: false, error: "solver adapter unavailable" });
  }
  function currentRung() {
    try {
      if (window.ProgressiveUI && typeof window.ProgressiveUI.getRung === "function") {
        var r = Number(window.ProgressiveUI.getRung());
        if (r >= 1 && r <= 4) return r;
      }
      var body = document.body && document.body.getAttribute("data-rung");
      if (body && Number(body) >= 1 && Number(body) <= 4) return Number(body);
      var q = new URLSearchParams(location.search).get("rung");
      if (q && Number(q) >= 1 && Number(q) <= 4) return Number(q);
    } catch (e) {}
    return 4;
  }

  // ---- BLT spy-plot (pure helpers, exported for smoke tests) ----
  // Block layout: cumulative start offsets from block sizes.
  function blockLayout(blocks) {
    var out = [], start = 0;
    (blocks || []).forEach(function (size, i) {
      var s = isNum(size) && size > 0 ? size : 0;
      out.push({ index: i, start: start, size: s, end: start + s });
      start += s;
    });
    return { blocks: out, total: start };
  }
  // Deterministic hash (dimensionless) for schematic dot placement
  // inside a block. Block extents stay exact from block sizes; dot
  // positions inside a block carry no incidence claim.
  function hash01(text) {
    var h = 2166136261;
    var s = String(text || "");
    for (var i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i); h = (h * 16777619) >>> 0;
    }
    return (h % 10000) / 10000;
  }
  function spyPlotSvg(st, selectedIndex) {
    var nEqs = st && isNum(st.n_eqs) ? st.n_eqs : FALLBACK_N_EQS;
    var nVars = st && isNum(st.n_vars) ? st.n_vars : FALLBACK_N_VARS;
    var blocks = st && Array.isArray(st.blt_blocks) ? st.blt_blocks : [];
    var layout = blockLayout(blocks);
    var W = 300, H = 240, L = 34, R = 6, T = 8, B = 22;
    var plotW = W - L - R, plotH = H - T - B;
    var colTotal = Math.max(layout.total, 1);
    function X(c) { return L + c / colTotal * plotW; }
    function Y(r) { return T + r / Math.max(nEqs, 1) * plotH; }
    var s = "";
    s += "<svg viewBox=\"0 0 " + W + " " + H + "\" role=\"img\" aria-label=\"Jacobian sparsity and BLT block plot\" class=\"p22-spy-svg\">";
    s += "<rect x=\"" + L + "\" y=\"" + T + "\" width=\"" + plotW + "\" height=\"" + plotH + "\" class=\"p22-spy-frame\"/>";
    s += "<text x=\"" + L + "\" y=\"" + (H - 6) + "\" class=\"p22-spy-text\">columns: variables, total " + fmt(colTotal, 0) + " of " + fmt(nVars, 0) + "</text>";
    s += "<text x=\"4\" y=\"" + (T + 10) + "\" class=\"p22-spy-text\">rows</text>";
    s += "<text x=\"4\" y=\"" + (T + 22) + "\" class=\"p22-spy-text\">" + fmt(nEqs, 0) + "</text>";
    if (!blocks.length) {
      s += "<text x=\"" + (L + 8) + "\" y=\"" + (T + 20) + "\" class=\"p22-spy-text\">BLT blocks pending: state has no block list yet.</text>";
    }
    layout.blocks.forEach(function (b) {
      if (!b.size) return;
      var x = X(b.start), y = Y(Math.min(b.start, nEqs));
      var w = Math.max(1.5, X(b.end) - x), h = Math.max(1.5, Y(Math.min(b.end, nEqs)) - y);
      var cls = "p22-spy-block" + (b.index === selectedIndex ? " is-selected" : "");
      s += "<rect data-p22-block=\"" + b.index + "\" x=\"" + x.toFixed(1) + "\" y=\"" + y.toFixed(1) +
        "\" width=\"" + w.toFixed(1) + "\" height=\"" + h.toFixed(1) + "\" class=\"" + cls + "\">" +
        "<title>BLT block " + (b.index + 1) + ", size " + b.size + ", start " + b.start + "</title></rect>";
      // Schematic density dots: count scales with block size,
      // capped for legibility. Extents remain the exact claim.
      var dots = Math.min(14, Math.max(1, Math.round(Math.sqrt(b.size))));
      for (var d = 0; d < dots; d++) {
        var dx = x + hash01(b.index + ":" + d + ":x") * w;
        var dy = y + hash01(b.index + ":" + d + ":y") * h;
        s += "<circle cx=\"" + dx.toFixed(1) + "\" cy=\"" + dy.toFixed(1) + "\" r=\"1.1\" class=\"p22-spy-dot\"/>";
      }
    });
    // Owner incidence marks: one tick per owning unit or stream on
    // the top edge, placed by hash of the owner name. Tick order is
    // schematic; the tick set is the live owner set from state.
    if (st && Array.isArray(st.variables)) {
      var owners = {};
      st.variables.forEach(function (v) { if (v && v.owner) owners[v.owner] = true; });
      Object.keys(owners).sort().forEach(function (owner) {
        var tx = L + hash01("owner:" + owner) * plotW;
        s += "<line x1=\"" + tx.toFixed(1) + "\" y1=\"" + (T - 3) + "\" x2=\"" + tx.toFixed(1) + "\" y2=\"" + T + "\" class=\"p22-spy-tick\"><title>" + esc(owner) + "</title></line>";
      });
    }
    s += "</svg>";
    return s;
  }
  function blockSummary(st, index) {
    var blocks = st && Array.isArray(st.blt_blocks) ? st.blt_blocks : [];
    var layout = blockLayout(blocks);
    if (index < 0 || index >= layout.blocks.length) {
      var largest = 0;
      blocks.forEach(function (b) { if (isNum(b) && b > largest) largest = b; });
      return "BLT blocks: " + blocks.length + ". Largest block: " + largest +
        " variables. Block extents on the plot are exact from live block sizes. Dot positions inside a block are schematic density only.";
    }
    var b = layout.blocks[index];
    return "BLT block " + (b.index + 1) + " of " + layout.blocks.length +
      ": size " + b.size + " variables, rows and columns " + b.start +
      " to " + Math.max(b.start, b.end - 1) + ".";
  }

  // ---- Adjoint elasticity tornado (pure helpers) ----
  function topElasticities(candidates, limit) {
    var list = (candidates || []).filter(function (c) {
      return c && isNum(c.elasticity);
    }).slice();
    list.sort(function (a, b) { return candElasticity(b) - candElasticity(a); });
    return list.slice(0, limit || TORNADO_LIMIT);
  }
  function tornadoHtml(candidates, targetName) {
    var top = topElasticities(candidates, TORNADO_LIMIT);
    if (!top.length) {
      return "<p class=\"p22-note\">Tornado pending: run the adjoint screen for a calculated variable.</p>";
    }
    var max = candElasticity(top[0]) || 1;
    var out = "<p class=\"p22-note\">Target: " + esc(targetName) +
      ". Bars show E_k, normalized to the strongest candidate. Bucket and group come from the single-solve adjoint screen.</p>";
    top.forEach(function (c) {
      var pct = Math.max(2, candElasticity(c) / max * 100);
      out += "<div class=\"p22-bar-row\"><span class=\"p22-bar-label\">" + esc(displayName(c)) +
        "</span><span class=\"p22-bar-track\"><span class=\"p22-bar-fill p22-bucket-" + esc(c.bucket || "active") +
        "\" style=\"width:" + pct.toFixed(1) + "%\"></span></span><span class=\"p22-bar-value\">" +
        fmtSci(c.elasticity) + "</span></div>";
      out += "<p class=\"p22-bar-meta\">bucket " + esc(c.bucket || "pending") +
        ", group " + esc(displayName(c.group || "")) +
        (c.owner ? ", owner " + esc(displayName(c.owner)) : "") +
        (c.bucket === "singular" && c.reason ? ". Note: " + esc(c.reason) : "") + "</p>";
    });
    return out;
  }

  // ---- Continuation sweep and fold detection (pure helpers) ----
  function detectFold(points, yId) {
    if (!Array.isArray(points) || points.length < 2) return null;
    var prevSlope = null, lastConverged = -1;
    for (var i = 0; i < points.length; i++) {
      var p = points[i];
      if (p && p.converged) lastConverged = i;
      if (!p || !p.converged) {
        if (lastConverged >= 0) {
          return { kind: "branch-end", index: lastConverged, point: points[lastConverged],
            note: "First non-converged point follows index " + lastConverged + ". Last converged point is the fold candidate." };
        }
        continue;
      }
      if (i > 0 && points[i - 1] && points[i - 1].converged && yId) {
        var x0 = points[i - 1].x, x1 = p.x;
        var y0 = points[i - 1].ys ? points[i - 1].ys[yId] : null;
        var y1 = p.ys ? p.ys[yId] : null;
        if (isNum(x0) && isNum(x1) && isNum(y0) && isNum(y1) && x1 !== x0) {
          var slope = (y1 - y0) / (x1 - x0);
          if (prevSlope != null && slope !== 0 && prevSlope !== 0 &&
              Math.sign(slope) !== Math.sign(prevSlope)) {
            return { kind: "slope-sign-change", index: i - 1, point: points[i - 1],
              note: "Slope of the recorded variable against the swept variable changes sign after index " + (i - 1) + ". Point at index " + (i - 1) + " is the fold candidate." };
          }
          if (slope !== 0) prevSlope = slope;
        }
      }
    }
    return null;
  }
  function sweepSvg(points, yId) {
    var W = 300, H = 170, L = 36, R = 8, T = 10, B = 24;
    var conv = (points || []).filter(function (p) {
      return p && isNum(p.x) && p.ys && isNum(p.ys[yId]);
    });
    var s = "<svg viewBox=\"0 0 " + W + " " + H + "\" role=\"img\" aria-label=\"Continuation sweep plot\" class=\"p22-sweep-svg\">";
    s += "<rect x=\"" + L + "\" y=\"" + T + "\" width=\"" + (W - L - R) + "\" height=\"" + (H - T - B) + "\" class=\"p22-spy-frame\"/>";
    if (conv.length < 2) {
      s += "<text x=\"" + (L + 8) + "\" y=\"" + (T + 20) + "\" class=\"p22-spy-text\">Sweep plot pending: fewer than two converged points.</text></svg>";
      return s;
    }
    var xs = conv.map(function (p) { return p.x; });
    var ys = conv.map(function (p) { return p.ys[yId]; });
    var xMin = Math.min.apply(null, xs), xMax = Math.max.apply(null, xs);
    var yMin = Math.min.apply(null, ys), yMax = Math.max.apply(null, ys);
    if (xMax === xMin) { xMax = xMin + 1; }
    if (yMax === yMin) { yMax = yMin + 1; }
    function X(v) { return L + (v - xMin) / (xMax - xMin) * (W - L - R); }
    function Y(v) { return (H - B) - (v - yMin) / (yMax - yMin) * (H - T - B); }
    var d = "";
    conv.forEach(function (p, i) {
      d += (i ? " L" : "M") + X(p.x).toFixed(1) + " " + Y(p.ys[yId]).toFixed(1);
    });
    s += "<path d=\"" + d + "\" class=\"p22-sweep-line\" fill=\"none\"/>";
    (points || []).forEach(function (p) {
      if (!p || !isNum(p.x)) return;
      if (p.converged && p.ys && isNum(p.ys[yId])) {
        s += "<circle cx=\"" + X(p.x).toFixed(1) + "\" cy=\"" + Y(p.ys[yId]).toFixed(1) + "\" r=\"2.2\" class=\"p22-sweep-pt\"/>";
      } else if (isNum(p.x)) {
        s += "<circle cx=\"" + X(p.x).toFixed(1) + "\" cy=\"" + (H - B - 4) + "\" r=\"2.2\" class=\"p22-sweep-fail\"/>";
      }
    });
    var fold = detectFold(points, yId);
    if (fold && fold.point && isNum(fold.point.x) && fold.point.ys && isNum(fold.point.ys[yId])) {
      s += "<circle cx=\"" + X(fold.point.x).toFixed(1) + "\" cy=\"" + Y(fold.point.ys[yId]).toFixed(1) + "\" r=\"5\" class=\"p22-sweep-fold\"/>";
    }
    s += "<text x=\"" + L + "\" y=\"" + (H - 6) + "\" class=\"p22-spy-text\">x from " + fmt(xMin, 4) + " to " + fmt(xMax, 4) + "</text>";
    s += "</svg>";
    return s;
  }
  function sweepSummary(result, yId) {
    if (!result || !Array.isArray(result.points)) return "Sweep pending.";
    var pts = result.points;
    var conv = pts.filter(function (p) { return p && p.converged; });
    var maxIter = 0;
    pts.forEach(function (p) { if (p && isNum(p.iterations) && p.iterations > maxIter) maxIter = p.iterations; });
    var fold = detectFold(pts, yId);
    var out = "Sweep points: " + pts.length + ". Converged: " + conv.length +
      ". Maximum Newton iteration count at one point: " + maxIter +
      ". Iteration count stands in for conditioning in the panel, since the sweep response carries no residual field per point.";
    if (fold) out += " Fold: " + fold.note;
    else out += " Fold: none detected in the returned points.";
    if (result.current && isNum(result.current.x)) out += " Start point x: " + fmt(result.current.x, 4) + ".";
    return out;
  }

  // ---- Teach With This Plant: P18 snapshot URLs ----
  function snapshotPins(st) {
    var pins = [];
    if (st && Array.isArray(st.variables)) {
      st.variables.forEach(function (v) {
        if (v && v.pinned && v.id != null && isNum(v.value)) pins.push(v.id + "=" + String(v.value));
      });
    }
    return pins;
  }
  function buildTeachLinks(st) {
    return TEACH_PROMPTS.map(function (item) {
      var url = null;
      try {
        url = new URL(location.href);
        url.searchParams.set("rung", String(item.rung));
        if (item.mode) url.searchParams.set("mode", item.mode);
        var pins = snapshotPins(st);
        if (pins.length) url.searchParams.set("pins", pins.join(","));
        else url.searchParams.delete("pins");
      } catch (e) { url = null; }
      return { rung: item.rung, mode: item.mode, title: item.title,
        prompt: item.prompt, url: url ? url.toString() : "" };
    });
  }
  function teachHtml(st) {
    var links = buildTeachLinks(st);
    var out = "<p class=\"p22-note\">Faculty drawer. Each link uses the P18 snapshot format, with rung and pinned values in the address. Paste a link into an assignment or a lecture slide.</p>";
    links.forEach(function (item, i) {
      out += "<div class=\"p22-teach-item\"><h5 class=\"p22-subtitle\">" + esc(item.title) + "</h5>" +
        "<p class=\"p22-note\">" + esc(item.prompt) + "</p>" +
        (item.url ? "<a class=\"p22-teach-link\" data-p22-teach=\"" + i + "\" href=\"" + esc(item.url) + "\">Snapshot link, rung " + item.rung + (item.mode ? ", mode " + esc(item.mode) : "") + "</a>" : "<p class=\"p22-note\">Link pending: address unavailable.</p>") +
        "</div>";
    });
    out += "<p class=\"p22-note\">Model boundary: steady-state plant model, verified base parity in the solver record. Scope ends at the steady-state balance model; dynamic response and equipment sizing stay outside the panel.</p>";
    return out;
  }

  // ---- Panel mount and rendering ----
  function mountPoint() {
    return $("section.inspector") || $("#inspector") || null;
  }
  function varOptions(st, pinnedWanted, selectedId) {
    if (!st || !Array.isArray(st.variables)) return "";
    var out = "";
    st.variables.forEach(function (v) {
      if (!v || !v.id) return;
      if (Boolean(v.pinned) !== pinnedWanted) return;
      out += "<option value=\"" + esc(v.id) + "\"" +
        (v.id === selectedId ? " selected" : "") + ">" +
        esc(displayName(v)) + " (" + esc(v.id) + ")</option>";
    });
    return out;
  }
  function defaultTarget(st) {
    if (!st || !Array.isArray(st.variables)) return null;
    var pref = varById(st, "s43.z.CH3OH");
    if (pref && !pref.pinned) return pref.id;
    for (var i = 0; i < st.variables.length; i++) {
      if (st.variables[i] && !st.variables[i].pinned) return st.variables[i].id;
    }
    return null;
  }
  function defaultSweepX(st) {
    if (!st || !Array.isArray(st.variables)) return null;
    var pref = varById(st, "s43.z.CH3OH");
    if (pref && pref.pinned) return pref.id;
    for (var i = 0; i < st.variables.length; i++) {
      if (st.variables[i] && st.variables[i].pinned) return st.variables[i].id;
    }
    return null;
  }
  function buildPanel() {
    var existing = document.getElementById("p22-pse-lab");
    if (existing) return existing;
    var host = mountPoint();
    if (!host) return null;
    var root = el("details", "p22-panel");
    root.id = "p22-pse-lab";
    root.setAttribute("aria-label", "How EO Works: faculty and PSE internals lab");
    var summary = el("summary", "p22-summary", "How EO Works: PSE Internals Lab");
    root.appendChild(summary);
    var body = el("div", "p22-body");
    body.innerHTML =
      "<p class=\"p22-note\">Rung 4 and Sandbox card. Sections: Jacobian sparsity and BLT blocks, adjoint elasticity tornado, continuation sweep, faculty snapshot kit.</p>" +
      "<h4 class=\"p22-subtitle\">Jacobian Sparsity and BLT Blocks</h4>" +
      "<div id=\"p22-spy\"></div><p class=\"p22-note\" id=\"p22-block-note\"></p>" +
      "<h4 class=\"p22-subtitle\">Adjoint Elasticity Tornado</h4>" +
      "<label class=\"p22-label\">Calculated target variable <select id=\"p22-target\" class=\"p22-select\"></select></label>" +
      "<button type=\"button\" class=\"p22-btn\" id=\"p22-tornado-btn\">Run adjoint screen</button>" +
      "<p class=\"p22-note\" id=\"p22-tornado-status\"></p><div id=\"p22-tornado\"></div>" +
      "<h4 class=\"p22-subtitle\">Continuation and Fold Explorer</h4>" +
      "<label class=\"p22-label\">Swept pinned variable <select id=\"p22-sweep-x\" class=\"p22-select\"></select></label>" +
      "<label class=\"p22-label\">Recorded calculated variable <select id=\"p22-sweep-y\" class=\"p22-select\"></select></label>" +
      "<div class=\"p22-row\"><label class=\"p22-label\">Minimum <input type=\"number\" step=\"any\" id=\"p22-sweep-min\" class=\"p22-input\"></label>" +
      "<label class=\"p22-label\">Maximum <input type=\"number\" step=\"any\" id=\"p22-sweep-max\" class=\"p22-input\"></label>" +
      "<label class=\"p22-label\">Points <input type=\"number\" step=\"1\" min=\"2\" max=\"101\" id=\"p22-sweep-n\" class=\"p22-input\" value=\"" + SWEEP_DEFAULT_POINTS + "\"></label></div>" +
      "<button type=\"button\" class=\"p22-btn\" id=\"p22-sweep-btn\">Run sweep</button>" +
      "<p class=\"p22-note\" id=\"p22-sweep-status\"></p><div id=\"p22-sweep-plot\"></div><p class=\"p22-note\" id=\"p22-sweep-note\"></p>" +
      "<h4 class=\"p22-subtitle\">Teach With This Plant</h4><div id=\"p22-teach\"></div>";
    root.appendChild(body);
    host.appendChild(root);
    var tornadoBtn = document.getElementById("p22-tornado-btn");
    if (tornadoBtn) tornadoBtn.addEventListener("click", runTornado);
    var sweepBtn = document.getElementById("p22-sweep-btn");
    if (sweepBtn) sweepBtn.addEventListener("click", runSweepExplorer);
    var targetSel = document.getElementById("p22-target");
    if (targetSel) targetSel.addEventListener("change", function () {
      ui.targetId = targetSel.value; ui.candidates = null; renderTornado();
    });
    var spyHost = document.getElementById("p22-spy");
    if (spyHost) spyHost.addEventListener("click", function (ev) {
      var node = ev.target && ev.target.closest ? ev.target.closest("[data-p22-block]") : null;
      if (!node) return;
      ui.blockIndex = Number(node.getAttribute("data-p22-block"));
      renderSpy();
    });
    return root;
  }
  function renderSpy() {
    var host = document.getElementById("p22-spy");
    if (host) host.innerHTML = spyPlotSvg(ui.state, ui.blockIndex);
    var note = document.getElementById("p22-block-note");
    if (note) note.textContent = blockSummary(ui.state, ui.blockIndex);
  }
  function renderTornado() {
    var host = document.getElementById("p22-tornado");
    var status = document.getElementById("p22-tornado-status");
    if (status) {
      status.textContent = ui.busyTornado ? "Adjoint screen running." :
        (ui.tornadoError ? "Adjoint screen failed: " + ui.tornadoError :
          (ui.candidates ? "Adjoint screen complete. Candidates: " + ui.candidates.length + "." :
            "Adjoint screen pending. Select a target, then run the screen. A click on a calculated value in the inspector sets a target in the main page; the select in the panel mirrors that target list."));
    }
    if (host) {
      var target = ui.targetId ? varById(ui.state, ui.targetId) : null;
      host.innerHTML = ui.candidates ? tornadoHtml(ui.candidates, displayName(target || ui.targetId || "")) :
        "<p class=\"p22-note\">Tornado pending: run the adjoint screen for a calculated variable.</p>";
    }
  }
  function renderSweep() {
    var plot = document.getElementById("p22-sweep-plot");
    var note = document.getElementById("p22-sweep-note");
    var status = document.getElementById("p22-sweep-status");
    if (status) status.textContent = ui.busySweep ? "Sweep running." :
      (ui.sweepError ? "Sweep failed: " + ui.sweepError : (ui.sweepResult ? "Sweep complete." : "Sweep pending."));
    if (plot) plot.innerHTML = ui.sweepResult ? sweepSvg(ui.sweepResult.points, ui.sweepYId) : "";
    if (note) note.textContent = ui.sweepResult ? sweepSummary(ui.sweepResult, ui.sweepYId) : "Sweep note pending.";
  }
  function fillSelects() {
    var st = ui.state;
    var targetSel = document.getElementById("p22-target");
    if (targetSel && st) {
      if (!ui.targetId) ui.targetId = defaultTarget(st);
      targetSel.innerHTML = varOptions(st, false, ui.targetId);
      if (ui.targetId) targetSel.value = ui.targetId;
    }
    var xSel = document.getElementById("p22-sweep-x");
    if (xSel && st) {
      if (!ui.sweepXId) ui.sweepXId = defaultSweepX(st);
      xSel.innerHTML = varOptions(st, true, ui.sweepXId);
      if (ui.sweepXId) xSel.value = ui.sweepXId;
      xSel.onchange = function () { ui.sweepXId = xSel.value; fillSweepBounds(); };
    }
    var ySel = document.getElementById("p22-sweep-y");
    if (ySel && st) {
      if (!ui.sweepYId) {
        var ry = varById(st, "reflux_ratio");
        ui.sweepYId = ry && !ry.pinned ? ry.id : defaultTarget(st);
      }
      ySel.innerHTML = varOptions(st, false, ui.sweepYId);
      if (ui.sweepYId) ySel.value = ui.sweepYId;
      ySel.onchange = function () { ui.sweepYId = ySel.value; };
    }
    fillSweepBounds();
  }
  function fillSweepBounds() {
    var st = ui.state; if (!st || !ui.sweepXId) return;
    var v = varById(st, ui.sweepXId); if (!v || !isNum(v.value)) return;
    var minEl = document.getElementById("p22-sweep-min");
    var maxEl = document.getElementById("p22-sweep-max");
    if (!minEl || !maxEl || minEl.value) return;
    var span = isNum(v.span) && v.span > 0 ? v.span : Math.abs(v.value) * 0.2 || 0.1;
    minEl.value = String(Number((v.value - span / 2).toPrecision(8)));
    maxEl.value = String(Number((v.value + span / 2).toPrecision(8)));
  }
  function renderTeach() {
    var host = document.getElementById("p22-teach");
    if (host) host.innerHTML = teachHtml(ui.state);
  }
  function renderAll() {
    if (!buildPanel()) return;
    fillSelects(); renderSpy(); renderTornado(); renderSweep(); renderTeach();
  }
  function runTornado() {
    var sel = document.getElementById("p22-target");
    if (sel && sel.value) ui.targetId = sel.value;
    if (!ui.targetId) { ui.tornadoError = "no calculated target available"; renderTornado(); return Promise.resolve(null); }
    ui.busyTornado = true; ui.tornadoError = ""; renderTornado();
    return Promise.resolve(adapterCall({ cmd: "request_pin", var_id: ui.targetId })).then(function (resp) {
      ui.busyTornado = false;
      if (!resp || resp.ok === false) { ui.tornadoError = (resp && resp.error) || "no response"; ui.candidates = null; }
      else { ui.candidates = Array.isArray(resp.candidates) ? resp.candidates : []; }
      renderTornado();
      return resp;
    }).catch(function (e) {
      ui.busyTornado = false; ui.tornadoError = String(e && e.message || e); renderTornado(); return null;
    });
  }
  function runSweepExplorer() {
    var xSel = document.getElementById("p22-sweep-x");
    var ySel = document.getElementById("p22-sweep-y");
    if (xSel && xSel.value) ui.sweepXId = xSel.value;
    if (ySel && ySel.value) ui.sweepYId = ySel.value;
    var minEl = document.getElementById("p22-sweep-min");
    var maxEl = document.getElementById("p22-sweep-max");
    var nEl = document.getElementById("p22-sweep-n");
    var xmin = minEl ? Number(minEl.value) : NaN;
    var xmax = maxEl ? Number(maxEl.value) : NaN;
    var n = nEl ? Number(nEl.value) : SWEEP_DEFAULT_POINTS;
    if (!ui.sweepXId || !ui.sweepYId || !isNum(xmin) || !isNum(xmax) || !(xmax > xmin)) {
      ui.sweepError = "finite bounds with maximum greater than minimum are required"; renderSweep(); return Promise.resolve(null);
    }
    if (!isNum(n)) n = SWEEP_DEFAULT_POINTS;
    n = Math.min(101, Math.max(2, Math.round(n)));
    ui.busySweep = true; ui.sweepError = ""; renderSweep();
    return Promise.resolve(adapterCall({ cmd: "run_sweep", x_var_id: ui.sweepXId,
      x_min: xmin, x_max: xmax, n_points: n, y_var_ids: [ui.sweepYId] })).then(function (resp) {
      ui.busySweep = false;
      if (!resp || resp.ok === false) { ui.sweepError = (resp && resp.error) || "no response"; ui.sweepResult = null; }
      else ui.sweepResult = resp;
      renderSweep(); return resp;
    }).catch(function (e) {
      ui.busySweep = false; ui.sweepError = String(e && e.message || e); renderSweep(); return null;
    });
  }
  function applySolved(detail) {
    var st = solvedState(detail);
    if (st) ui.state = st;
    renderAll();
    return ui.state;
  }
  function init() { renderAll(); if (window.__EO_STATE__) applySolved(null); }
  document.addEventListener("eo:solved", function (ev) { applySolved(ev && ev.detail ? ev.detail : null); });
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
  window.P22PseLab = {
    applySolved: applySolved, render: renderAll,
    blockLayout: blockLayout, spyPlotSvg: spyPlotSvg, blockSummary: blockSummary,
    topElasticities: topElasticities, tornadoHtml: tornadoHtml,
    detectFold: detectFold, sweepSvg: sweepSvg, sweepSummary: sweepSummary,
    buildTeachLinks: buildTeachLinks, snapshotPins: snapshotPins,
    runTornado: runTornado, runSweepExplorer: runSweepExplorer,
    teachPrompts: TEACH_PROMPTS
  };
})();

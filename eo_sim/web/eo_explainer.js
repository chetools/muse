/*
 * eo_explainer.js - reusable Equation-Oriented (EO) / Lever Strength (E_k)
 * explainer module for the Methanol EO simulator.
 *
 * Primary loading mode: classic script.
 *   <script src="eo_explainer.js"></script>
 *   window.EoExplainer.open({ trigger: buttonElement });
 *
 * ES module use: a single file cannot contain an export statement and still
 * parse as a classic script, so named ES exports are not provided. A module
 * can still load the file for its side effect and then read the global:
 *   import "./eo_explainer.js";
 *   const EoExplainer = globalThis.EoExplainer;
 * CommonJS-style loaders also receive the API through module.exports.
 *
 * API:
 *   EoExplainer.open(options)          Show the overlay dialog.
 *     options.trigger                  Element (or selector) that opened the
 *                                      dialog; focus returns there on close.
 *     options.onClose                  Optional callback run after close.
 *     options.detailsOpen              Start Layer 2 expanded (default false).
 *   EoExplainer.close()                Close the overlay dialog.
 *   EoExplainer.isOpen()               True while the overlay dialog is open.
 *   EoExplainer.mount(container, options)
 *                                      Render the inline version into an
 *                                      element (or selector) for reuse, for
 *                                      example in a future tab panel.
 *     options.headingLevel             2, 3, or 4 (default 2).
 *     options.detailsOpen              Start Layer 2 expanded (default false).
 *     Returns { root, destroy } where destroy() removes the inline version.
 *   EoExplainer.attachTrigger(button, options)
 *                                      Wire a button (or selector) to open
 *                                      the overlay. Returns a detach function.
 *
 * The module is self-contained: styles are injected once, and opening the
 * overlay touches no application state and no DOM outside its own overlay,
 * so an active pin-and-swap selection is preserved while reading.
 */
(function (global) {
  "use strict";

  var STYLE_ID = "eo-explainer-styles";
  var instanceCount = 0;
  var overlay = null;
  var lastTrigger = null;
  var onCloseCallback = null;

  var CSS = [
    ".eo-explainer-backdrop{position:fixed;inset:0;z-index:1000;",
    "background:rgba(24,32,44,.52);display:flex;align-items:center;",
    "justify-content:center;padding:12px;box-sizing:border-box}",
    ".eo-explainer-dialog,.eo-explainer-inline{box-sizing:border-box;",
    "background:var(--panel,#ffffff);color:var(--ink,#23272e);",
    "border:1px solid var(--line,#c9d1dc);border-radius:10px;",
    "font-family:-apple-system,\"Segoe UI\",Roboto,\"Helvetica Neue\",Arial,sans-serif;",
    "font-size:15px;line-height:1.55;overflow-wrap:anywhere}",
    ".eo-explainer-dialog{width:min(720px,calc(100vw - 24px));",
    "max-height:calc(100vh - 24px);max-height:calc(100dvh - 24px);",
    "overflow:auto;padding:20px 22px 22px;",
    "box-shadow:0 18px 48px rgba(20,30,50,.32)}",
    ".eo-explainer-inline{width:100%;max-width:720px;padding:18px 20px 20px}",
    ".eo-explainer-head{display:flex;align-items:flex-start;gap:12px}",
    ".eo-explainer-title{margin:0;flex:1 1 auto;font-size:20px;",
    "line-height:1.3;font-weight:650}",
    ".eo-explainer-close{flex:0 0 auto;min-width:44px;min-height:44px;",
    "border:1px solid var(--line,#c9d1dc);border-radius:8px;",
    "background:var(--panel,#ffffff);color:var(--ink,#23272e);",
    "font:inherit;font-size:20px;line-height:1;cursor:pointer}",
    ".eo-explainer-close:hover{border-color:var(--blue,#1456c8);",
    "color:var(--blue-dark,#0d3f96)}",
    ".eo-explainer-close:focus-visible,.eo-explainer-summary:focus-visible{",
    "outline:2px solid var(--blue,#1456c8);outline-offset:2px}",
    ".eo-explainer-body p{margin:12px 0 0}",
    ".eo-explainer-details{margin-top:18px;border-top:1px solid var(--line,#c9d1dc);",
    "padding-top:14px}",
    ".eo-explainer-summary{cursor:pointer;font-weight:650;",
    "color:var(--blue-dark,#0d3f96);min-height:44px;display:flex;",
    "align-items:center}",
    ".eo-explainer-details h3,.eo-explainer-details h4,.eo-explainer-details h5{",
    "margin:18px 0 0;font-size:16px;line-height:1.35}",
    ".eo-explainer-equation{margin:10px 0 0;padding:10px 14px;",
    "background:var(--blue-bg,#e8f0fd);border-radius:8px;",
    "font-family:Georgia,\"Times New Roman\",serif;font-size:16px;",
    "text-align:center;overflow-wrap:anywhere}",
    "@media (max-width:560px){.eo-explainer-dialog{padding:16px 16px 18px}",
    ".eo-explainer-inline{padding:14px 14px 16px}",
    ".eo-explainer-title{font-size:18px}}",
    "@media (prefers-reduced-motion:reduce){",
    ".eo-explainer-backdrop,.eo-explainer-dialog{transition:none;animation:none}}"
  ].join("");

  function ensureStyles() {
    if (typeof document === "undefined") { return; }
    if (document.getElementById(STYLE_ID)) { return; }
    var style = document.createElement("style");
    style.id = STYLE_ID;
    style.textContent = CSS;
    document.head.appendChild(style);
  }

  function clampHeadingLevel(level) {
    var value = parseInt(level, 10);
    if (value === 3 || value === 4) { return value; }
    return 2;
  }

  /*
   * One HTML builder shared by the overlay dialog and the inline mount.
   * Layer 1 copy is verbatim. Layer 2 uses a formal register with no
   * first- or second-person pronouns, and every symbol is defined at
   * first use with units where applicable.
   */
  function buildHtml(options) {
    var opts = options || {};
    var headingLevel = clampHeadingLevel(opts.headingLevel);
    var subLevel = Math.min(headingLevel + 1, 6);
    var titleId = opts.titleId;
    var detailsOpen = opts.detailsOpen ? " open" : "";
    var closeButton = opts.showClose
      ? "<button class=\"eo-explainer-close\" type=\"button\" " +
        "data-eo-explainer-close aria-label=\"Close explainer\">&times;</button>"
      : "";

    return "" +
      "<div class=\"eo-explainer-head\">" +
        "<h" + headingLevel + " class=\"eo-explainer-title\" id=\"" + titleId + "\">" +
          "What is EO / E_k?" +
        "</h" + headingLevel + ">" +
        closeButton +
      "</div>" +
      "<div class=\"eo-explainer-body\">" +
        "<p>Traditional simulators run sequentially: you fix inputs, march unit by unit, and iterate until your product hits spec. An Equation-Oriented (EO) simulator solves all mass, energy, and equilibrium equations at once, letting you pin a target output directly.</p>" +
        "<p>To stay solvable, degrees of freedom must remain zero (DOF = 0). Whenever you pin one target, such as 99.95% CH3OH purity, we unpin one operating lever, such as the T-402 reflux ratio, so the solver computes it.</p>" +
        "<p>Not every lever moves your target equally. Lever Strength (E_k) ranks how strongly each pinned input shifts your chosen output across its normal operating range. A high E_k means a small, practical adjustment moves the target easily.</p>" +
        "<p>A near-zero E_k warns that a lever barely touches your target or forces an extreme swing. Pick a high-E_k operating lever from the ranked list, run the swap, and watch the flowsheet rebalance in real time.</p>" +
        "<details class=\"eo-explainer-details\"" + detailsOpen + ">" +
          "<summary class=\"eo-explainer-summary\">Go Deeper / Show the Math</summary>" +

          "<h" + subLevel + ">Span-Normalized Elasticity</h" + subLevel + ">" +
          "<p>Let y denote the target output, with units set by the target quantity (for example, dimensionless for a mole fraction target, or kelvin for a temperature target), and let u_k denote the candidate pinned input indexed by k, with units set by the input quantity (for example, dimensionless for a reflux ratio, or watts for a duty). Let \u0394 denote a practical operating span, so \u0394u_k denotes the practical operating span of u_k, in the units of u_k, and \u0394y denotes the target scale or span, in the units of y. Let dy/du_k denote the local sensitivity of y to u_k, in units of y per unit of u_k. Lever Strength E_k, dimensionless, follows from span normalization:</p>" +
          "<p class=\"eo-explainer-equation\">E_k = |dy/du_k| * (\u0394u_k / \u0394y)</p>" +
          "<p>E_k &gt;= 0.1 indicates a strong lever: a change across a modest fraction of \u0394u_k produces a change comparable to \u0394y. E_k &lt;&lt; 1e-2 indicates a weak lever: even a change across the full span \u0394u_k produces a change far below \u0394y. Intermediate values require case-by-case judgment against operating limits.</p>" +
          "<p>Local linearization caveat: dy/du_k holds at the current operating point only. Large moves, active bounds, phase changes, or strong nonlinearity can change dy/du_k and therefore E_k, so ranking after a large swap requires recomputation at the new operating point.</p>" +

          "<h" + subLevel + ">Single-Solve Adjoint Screening Across All 114 Inputs</h" + subLevel + ">" +
          "<p>Let n denote the number of residual equations, n = 662, dimensionless as a count. Let x denote the state vector of 662 solved variables, with mixed units set by each variable, and let u denote the input vector of 114 candidate pinned inputs, with mixed units set by each input. Let F denote the residual vector function, with 662 components and mixed units set by each balance or equilibrium relation. The solved state satisfies:</p>" +
          "<p class=\"eo-explainer-equation\">F(x, u) = 0</p>" +
          "<p>Let J_x denote the Jacobian of F with respect to x, a 662 by 662 matrix, and let J_u denote the Jacobian of F with respect to u, a 662 by 114 matrix; entries carry units of a residual component per unit of the corresponding variable. Let dx/du denote the sensitivity matrix of x with respect to u, with 662 rows and 114 columns. Differentiation of F(x, u) = 0 gives:</p>" +
          "<p class=\"eo-explainer-equation\">J_x dx/du + J_u = 0</p>" +
          "<p>Let e_y denote the unit selector vector for y, dimensionless, with entry 1 at the position of y in x and entry 0 elsewhere, so y equals the selected component of x. Let lambda denote the adjoint vector, with 662 components and formal adjoint units set by the adjoint equation. Let the superscript T denote matrix transposition, and let dy/du denote the row vector of sensitivities of y to all 114 components of u, in units of y per unit of each input. The adjoint equation and the resulting sensitivity row are:</p>" +
          "<p class=\"eo-explainer-equation\">J_x^T lambda = e_y</p>" +
          "<p class=\"eo-explainer-equation\">dy/du = -lambda^T J_u</p>" +
          "<p>Factorization reuse: the LU decomposition of J_x, meaning a lower-triangular and upper-triangular factorization of J_x, remains available from the nonlinear solve. A single transposed triangular solve sequence with the stored factors gives lambda, without refactorization and without 114 separate perturbed solves. Multiplication of lambda^T by J_u then gives all 114 sensitivities in one row, and span normalization converts each sensitivity to an E_k value for ranking.</p>" +

          "<h" + subLevel + ">Hopcroft-Karp Matching and Dulmage-Mendelsohn Screening</h" + subLevel + ">" +
          "<p>Structural screening precedes numerical ranking. A bipartite graph links each equation node to each variable node appearing in the corresponding equation. Hopcroft-Karp maximum matching pairs equations with distinct variables so that the number of matched pairs reaches the maximum attainable value. A complete matching is a necessary condition for a structurally nonsingular equation system, and a necessary condition only, since numerical nonsingularity requires a further check. Dulmage-Mendelsohn decomposition then partitions equations and variables into overconstrained, exactly constrained, and underconstrained parts, exposing subsets with structural singularity before numerical factorization.</p>" +
          "<p>A further numerical screen blocks scale-degenerate swaps. Pinning a mole fraction, dimensionless, while unpinning fresh feed flow, in mol/s, leaves a scale-invariance direction: uniform scaling of all molar flows leaves every mole fraction unchanged, so the pinned mole fraction supplies no information about absolute flow scale. The corresponding Jacobian direction is singular, and the swap is blocked rather than ranked.</p>" +

          "<h" + subLevel + ">Separating Model and Calibration Parameters from Unit Operating Levers</h" + subLevel + ">" +
          "<p>Calibration parameters adjust model fidelity. Examples include tray efficiency, dimensionless, a heat-transfer coefficient multiplier, dimensionless, and a reaction-rate multiplier, dimensionless. Adjustment during calibration fits model predictions to plant measurements. Unit operating levers are manipulated inputs. Examples include reflux ratio, dimensionless, reboiler duty, in watts, and fresh feed flow, in mol/s. Adjustment during operation moves the plant, or a simulated plant state, toward a target.</p>" +
          "<p>Optimization and calibration therefore differ in purpose. Calibration changes the model to match observed behavior; optimization changes operating levers to improve an objective under constraints.</p>" +
          "<p>Pinning either class consumes one degree of freedom, and unpinning either class releases one degree of freedom, so DOF accounting applies identically. Interpretation differs: a high E_k for a calibration parameter signals strong model sensitivity and possible identifiability value during fitting, whereas a high E_k for an operating lever signals practical control authority during operation. Ranking lists keep the two classes separate so that a calibration parameter is never presented as a routine operating move.</p>" +
        "</details>" +
      "</div>";
  }

  function resolveElement(target) {
    if (!target) { return null; }
    if (typeof target === "string") {
      return document.querySelector(target);
    }
    return target;
  }

  function isOpen() {
    return overlay !== null;
  }

  // Opening or closing the explainer must not leave a glossary
  // popover painted over it (or leave the explainer's own close
  // step fighting a popover that re-opened behind it): dismiss any
  // glossary popover explicitly on both transitions.
  function hideGlossaryPopovers() {
    var gp = global.GlossaryPopovers || global.EOGlossaryPopovers;
    if (gp && typeof gp.hide === "function") {
      gp.hide(false, true);
    }
  }

  function focusableElements(root) {
    var nodes = root.querySelectorAll(
      "button:not([disabled]), summary, a[href], " +
      "input:not([disabled]), select:not([disabled]), " +
      "textarea:not([disabled]), [tabindex]:not([tabindex=\"-1\"])"
    );
    var visible = [];
    for (var i = 0; i < nodes.length; i += 1) {
      if (nodes[i].offsetParent !== null || nodes[i] === document.activeElement) {
        visible.push(nodes[i]);
      }
    }
    return visible;
  }

  function onKeydown(event) {
    if (!overlay) { return; }
    if (event.key === "Escape" || event.key === "Esc") {
      event.preventDefault();
      close();
      return;
    }
    if (event.key !== "Tab") { return; }
    var items = focusableElements(overlay);
    if (items.length === 0) {
      event.preventDefault();
      return;
    }
    var first = items[0];
    var last = items[items.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  }

  function open(options) {
    var opts = options || {};
    hideGlossaryPopovers();
    ensureStyles();
    if (overlay) {
      var existingClose = overlay.querySelector("[data-eo-explainer-close]");
      if (existingClose) { existingClose.focus(); }
      return overlay;
    }
    instanceCount += 1;
    var titleId = "eo-explainer-title-" + instanceCount;

    var backdrop = document.createElement("div");
    backdrop.className = "eo-explainer-backdrop";

    var dialog = document.createElement("div");
    dialog.className = "eo-explainer-dialog";
    dialog.setAttribute("role", "dialog");
    dialog.setAttribute("aria-modal", "true");
    dialog.setAttribute("aria-labelledby", titleId);
    dialog.innerHTML = buildHtml({
      headingLevel: opts.headingLevel,
      detailsOpen: opts.detailsOpen,
      showClose: true,
      titleId: titleId
    });

    backdrop.appendChild(dialog);
    backdrop.addEventListener("click", function (event) {
      if (event.target === backdrop) { close(); }
    });
    var closeButton = dialog.querySelector("[data-eo-explainer-close]");
    if (closeButton) {
      closeButton.addEventListener("click", function () { close(); });
    }

    lastTrigger = resolveElement(opts.trigger) || document.activeElement;
    onCloseCallback = typeof opts.onClose === "function" ? opts.onClose : null;
    overlay = backdrop;
    document.body.appendChild(backdrop);
    document.addEventListener("keydown", onKeydown, true);
    if (closeButton) { closeButton.focus(); }
    return backdrop;
  }

  function close() {
    hideGlossaryPopovers();
    if (!overlay) { return; }
    var trigger = lastTrigger;
    var callback = onCloseCallback;
    document.removeEventListener("keydown", onKeydown, true);
    if (overlay.parentNode) {
      overlay.parentNode.removeChild(overlay);
    }
    overlay = null;
    lastTrigger = null;
    onCloseCallback = null;
    if (trigger && typeof trigger.focus === "function" &&
        document.contains(trigger)) {
      trigger.focus();
    }
    if (callback) { callback(); }
  }

  function mount(container, options) {
    var opts = options || {};
    ensureStyles();
    var target = resolveElement(container);
    if (!target) {
      throw new Error("EoExplainer.mount: container not found");
    }
    instanceCount += 1;
    var titleId = "eo-explainer-title-" + instanceCount;
    var root = document.createElement("section");
    root.className = "eo-explainer-inline";
    root.setAttribute("aria-labelledby", titleId);
    root.innerHTML = buildHtml({
      headingLevel: opts.headingLevel,
      detailsOpen: opts.detailsOpen,
      showClose: false,
      titleId: titleId
    });
    target.appendChild(root);
    return {
      root: root,
      destroy: function () {
        if (root.parentNode) { root.parentNode.removeChild(root); }
      }
    };
  }

  function attachTrigger(button, options) {
    var opts = options || {};
    var target = resolveElement(button);
    if (!target) {
      throw new Error("EoExplainer.attachTrigger: button not found");
    }
    function handler() {
      var openOptions = {};
      var key;
      for (key in opts) {
        if (Object.prototype.hasOwnProperty.call(opts, key)) {
          openOptions[key] = opts[key];
        }
      }
      if (!openOptions.trigger) { openOptions.trigger = target; }
      open(openOptions);
    }
    target.addEventListener("click", handler);
    return function detach() {
      target.removeEventListener("click", handler);
    };
  }

  var api = {
    open: open,
    close: close,
    mount: mount,
    isOpen: isOpen,
    attachTrigger: attachTrigger
  };

  global.EoExplainer = api;
  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  }
})(typeof globalThis !== "undefined" ? globalThis : this);

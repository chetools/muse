// P24.2 UI feel: 3-state grammar, post-solve delta flashes, pin contrast,
// keyboard commit and revert, ghost-baseline deltas.
// State names: idle, hover, selected. Flash duration: 600 ms.
(function () {
  "use strict";
  var FLASH_MS = 600;
  var CLICKABLE = "[data-ui-feel],[data-unit-id],[data-stream-id]," +
    ".pfd-unit,.stream-hit,.var-row,.pin-item,.kpi,[data-kpi]";
  var VALUE_SEL = "[data-ui-key],[data-ui-value],[data-var-id]," +
    ".kpi,[data-kpi],.badge-line,.stream-value";
  var selectedEl = null;
  var baseline = new Map();
  var timers = new Map();

  function keyOf(el) {
    return el.getAttribute("data-ui-key") || el.getAttribute("data-var-id") ||
      el.getAttribute("data-kpi") || el.id || null;
  }
  function unitOf(el) {
    return el.getAttribute("data-ui-unit") || "";
  }
  function parseNum(text) {
    if (text == null) return null;
    var m = String(text).replace(/,/g, "").match(/-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/);
    return m ? Number(m[0]) : null;
  }
  function currentValue(el) {
    var raw = el.getAttribute("data-ui-value");
    if (raw != null && raw !== "") return parseNum(raw);
    return parseNum(el.textContent);
  }
  function fmtDelta(d, unit) {
    var sign = d > 0 ? "+" : "";
    var mag = Math.abs(d) >= 100 ? d.toFixed(0) : Math.abs(d) >= 1 ? d.toFixed(1) : d.toFixed(3);
    var body = (d > 0 ? "+" : "-") + (Math.abs(d) >= 100 ? Math.abs(d).toFixed(0) : Math.abs(d) >= 1 ? Math.abs(d).toFixed(1) : Math.abs(d).toFixed(3));
    if (sign === "") body = mag === "0.0" || mag === "0" ? "0" : "-" + mag;
    if (d === 0) body = "0";
    return unit ? body + " " + unit : body;
  }
  function clearTimer(key) {
    if (timers.has(key)) { clearTimeout(timers.get(key)); timers.delete(key); }
  }
  function removeChip(el) {
    var chip = el.querySelector ? el.querySelector(".ui-feel-delta-chip") : null;
    if (chip && chip.parentNode) chip.parentNode.removeChild(chip);
    var ghost = el.querySelector ? el.querySelector(".ui-feel-ghost") : null;
    if (ghost && ghost.parentNode) ghost.parentNode.removeChild(ghost);
  }
  function flash(el, oldVal, newVal) {
    if (!el || oldVal == null || newVal == null || oldVal === newVal) return;
    var d = newVal - oldVal;
    var up = d > 0;
    var key = keyOf(el) || String(Math.random());
    clearTimer(key); removeChip(el);
    el.classList.remove("ui-feel-flash-up", "ui-feel-flash-down");
    void el.offsetWidth;
    el.classList.add(up ? "ui-feel-flash-up" : "ui-feel-flash-down");
    el.setAttribute("data-ui-feel-state", "flash");
    var chip = document.createElement("span");
    chip.className = "ui-feel-delta-chip " + (up ? "is-up" : "is-down");
    chip.textContent = fmtDelta(d, unitOf(el));
    chip.setAttribute("aria-hidden", "true");
    el.appendChild(chip);
    var ghost = document.createElement("span");
    ghost.className = "ui-feel-ghost";
    ghost.textContent = "was " + oldVal;
    ghost.setAttribute("aria-hidden", "true");
    el.appendChild(ghost);
    timers.set(key, setTimeout(function () {
      el.classList.remove("ui-feel-flash-up", "ui-feel-flash-down");
      if (el !== selectedEl) el.setAttribute("data-ui-feel-state", "idle");
      removeChip(el); timers.delete(key);
    }, FLASH_MS));
  }
  function snapshotBaseline(root) {
    (root || document).querySelectorAll(VALUE_SEL).forEach(function (el) {
      var k = keyOf(el); var v = currentValue(el);
      if (k && v != null) baseline.set(k, v);
    });
  }
  function applySolved(detail) {
    var values = detail && (detail.values || detail.changes || detail.kpis) || null;
    if (values && !Array.isArray(values) && typeof values === "object") {
      Object.keys(values).forEach(function (k) {
        var entry = values[k];
        var nv = typeof entry === "number" ? entry : parseNum(entry && entry.value != null ? entry.value : entry);
        var el = document.querySelector('[data-ui-key="' + k + '"],[data-var-id="' + k + '"],[data-kpi="' + k + '"]');
        if (el && nv != null) flash(el, baseline.has(k) ? baseline.get(k) : currentValue(el), nv);
      });
    }
    if (Array.isArray(values)) {
      values.forEach(function (entry) {
        if (!entry) return;
        var k = entry.id || entry.key || entry.var_id;
        var el = k ? document.querySelector('[data-ui-key="' + k + '"],[data-var-id="' + k + '"]') : null;
        var nv = entry.value != null ? Number(entry.value) : null;
        var ov = entry.old_value != null ? Number(entry.old_value) : (k && baseline.has(k) ? baseline.get(k) : null);
        if (el && nv != null && ov != null) flash(el, ov, nv);
      });
    }
    document.querySelectorAll(VALUE_SEL).forEach(function (el) {
      var k = keyOf(el); if (!k || !baseline.has(k)) return;
      var nv = currentValue(el); if (nv != null) flash(el, baseline.get(k), nv);
    });
    snapshotBaseline(document);
    markPinContrast(document);
  }
  function markPinContrast(root) {
    (root || document).querySelectorAll(".var-row, [data-pinned], td.pinned, .badge-line").forEach(function (el) {
      var pinned = el.classList.contains("pinned") || el.getAttribute("data-pinned") === "true";
      el.classList.toggle("ui-feel-pinned", pinned);
      el.classList.toggle("ui-feel-calc", !pinned);
    });
  }
  function clearSelected() {
    if (selectedEl) {
      selectedEl.classList.remove("ui-feel-selected");
      selectedEl.setAttribute("data-ui-feel-state", "idle");
      selectedEl.removeAttribute("aria-selected");
    }
    selectedEl = null;
    document.querySelectorAll(".ui-feel-dimmed").forEach(function (el) { el.classList.remove("ui-feel-dimmed"); });
    var host = document.querySelector("[data-ui-feel-host]");
    if (host) host.classList.remove("ui-feel-has-selected");
  }
  function setSelected(el) {
    if (selectedEl === el) { clearSelected(); return; }
    clearSelected(); selectedEl = el;
    el.classList.add("ui-feel-selected"); el.classList.remove("ui-feel-hover");
    el.setAttribute("data-ui-feel-state", "selected"); el.setAttribute("aria-selected", "true");
    var host = el.closest("[data-ui-feel-host]") || document.body;
    if (host && host.classList) host.classList.add("ui-feel-has-selected");
    document.querySelectorAll(CLICKABLE).forEach(function (other) {
      if (other !== el) other.classList.add("ui-feel-dimmed");
    });
  }
  function bind(root) {
    (root || document).querySelectorAll(CLICKABLE).forEach(function (el) {
      if (el.dataset.uiFeelBound === "1") return; el.dataset.uiFeelBound = "1";
      if (!el.hasAttribute("data-ui-feel-state")) el.setAttribute("data-ui-feel-state", "idle");
      el.addEventListener("mouseenter", function () {
        if (el !== selectedEl) { el.classList.add("ui-feel-hover"); el.setAttribute("data-ui-feel-state", "hover"); }
      });
      el.addEventListener("mouseleave", function () {
        el.classList.remove("ui-feel-hover");
        if (el !== selectedEl) el.setAttribute("data-ui-feel-state", "idle");
      });
      el.addEventListener("click", function () { setSelected(el); });
      el.addEventListener("keydown", function (ev) {
        if (ev.key === "Enter" && ev.target === el) { ev.preventDefault(); setSelected(el); }
      });
    });
    (root || document).querySelectorAll("input[data-ui-input], .var-row input, input[data-var-id]").forEach(function (input) {
      if (input.dataset.uiFeelKeyBound === "1") return; input.dataset.uiFeelKeyBound = "1";
      if (input.dataset.uiFeelBaseline == null && input.value !== "") input.dataset.uiFeelBaseline = input.value;
      input.addEventListener("focus", function () { input.dataset.uiFeelBaseline = input.value; });
      input.addEventListener("keydown", function (ev) {
        if (ev.key === "Enter") {
          ev.preventDefault();
          var oldVal = parseNum(input.dataset.uiFeelBaseline); var newVal = parseNum(input.value);
          input.dataset.uiFeelBaseline = input.value;
          document.dispatchEvent(new CustomEvent("eo:pin-commit", { detail: { id: input.getAttribute("data-var-id") || input.id || null, value: newVal, old_value: oldVal } }));
          var row = input.closest(".var-row") || input.parentElement;
          if (row && oldVal != null && newVal != null) flash(row, oldVal, newVal);
          input.blur();
        } else if (ev.key === "Escape") {
          ev.preventDefault();
          var base = input.dataset.uiFeelBaseline;
          if (base != null) {
            var row2 = input.closest(".var-row") || input.parentElement;
            var cur = parseNum(input.value); var baseNum = parseNum(base);
            input.value = base;
            if (row2 && cur != null && baseNum != null) flash(row2, cur, baseNum);
          }
          input.blur();
        }
      });
    });
    markPinContrast(root || document);
  }
  document.addEventListener("keydown", function (ev) { if (ev.key === "Escape") clearSelected(); });
  document.addEventListener("eo:solved", function (ev) { applySolved(ev && ev.detail ? ev.detail : null); });
  function init() { snapshotBaseline(document); bind(document); }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init); else init();
  window.UiFeel = { setSelected: setSelected, clearSelected: clearSelected, flash: flash, snapshotBaseline: snapshotBaseline, applySolved: applySolved, markPinContrast: markPinContrast, bind: bind, FLASH_MS: FLASH_MS };
})();

// Model and Calibration drawer (P0b). Self-contained module: it
// injects its own styles, toggle button, modified-model badge, and
// drawer section, so the host page needs only an import, a mount
// call, and one update line in its render funnel. It lists solver
// variables whose group is "model_parameter" and edits them through
// the host callbacks, which dispatch set_pinned_value and
// reset_base on the one active kernel. No solver traffic originates
// here, so pin sets, undo history, and Stop and Revert stay owned
// by the host application.
//
// Expected variable fields: id, label, unit, value, pinned, and,
// when the solver supplies them, base_value, min, and max. Missing
// base_value falls back to the first value seen for that parameter;
// missing bounds fall back to a display-only slider range with no
// clamping, so the drawer still works against a solver build that
// predates model parameters (it then lists none and hides the
// badge). Elasticity is shown only when a screening candidate or
// the variable itself carries a finite elasticity value; otherwise
// a dash is shown. No elasticity is ever estimated here.

const REL_TOL = 1e-9;
const DEBOUNCE_MS = 350;

export function modelParameters(state) {
  if (!state || !Array.isArray(state.variables)) return [];
  return state.variables.filter(v => v && v.group === "model_parameter");
}

export function baseValue(param, seenBase) {
  if (Number.isFinite(param.base_value)) return param.base_value;
  if (seenBase && Number.isFinite(seenBase.get(param.id))) {
    return seenBase.get(param.id);
  }
  return param.value;
}

// Modified means the current value differs from the verified base
// value by more than REL_TOL times max(1, absolute base value), in
// the parameter unit. The max(1, ...) term keeps the test sane for
// parameters whose base value is zero.
export function isModified(param, seenBase) {
  const base = baseValue(param, seenBase);
  if (!Number.isFinite(param.value) || !Number.isFinite(base)) return false;
  return Math.abs(param.value - base) >
    REL_TOL * Math.max(1, Math.abs(base));
}

export function boundsOf(param) {
  const hasMin = Number.isFinite(param.min);
  const hasMax = Number.isFinite(param.max);
  if (hasMin && hasMax && param.max > param.min) {
    return { min: param.min, max: param.max, hard: true };
  }
  const v = Number.isFinite(param.value) ? param.value : 0;
  const half = Math.abs(v) > 0 ? Math.abs(v) * 0.5 : 1;
  return {
    min: hasMin ? param.min : v - half,
    max: hasMax ? param.max : v + half,
    hard: false,
  };
}

export function clampToBounds(param, value) {
  const b = boundsOf(param);
  if (!b.hard) return value;
  return Math.min(b.max, Math.max(b.min, value));
}

export function stepOf(param) {
  const b = boundsOf(param);
  const span = b.max - b.min;
  if (!(span > 0)) return "any";
  const raw = span / 200;
  const mag = Math.pow(10, Math.floor(Math.log10(raw)));
  const norm = raw / mag;
  const nice = norm < 1.5 ? 1 : norm < 3.5 ? 2 : norm < 7.5 ? 5 : 10;
  return nice * mag;
}

const esc = s => String(s).replace(/[&<>"]/g,
  c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

function fmtNum(v) {
  if (!Number.isFinite(v)) return "-";
  if (v === 0) return "0";
  const a = Math.abs(v);
  if (a < 1e-4 || a >= 1e7) return v.toExponential(4);
  return Number(v.toPrecision(8)).toLocaleString("en-US",
    { maximumFractionDigits: 8 });
}

function inputText(v) {
  return Number.isFinite(v) ? String(Number(v.toPrecision(10))) : "";
}

function fmtElasticity(e) {
  if (!Number.isFinite(e)) return "-";
  if (e === 0) return "0";
  if (Math.abs(e) >= 0.01) return Number(e.toPrecision(3)).toString();
  return e.toExponential(2);
}

/* Plain-English labels, duplicated from the host application
   because this module is standalone. Approved labels are exact;
   the generic cleaner strips raw snake_case names and duplicated
   unit parentheticals from any other kernel label. */
const LABEL_BY_ID = {
  "model.t402_murphree_eff": "Murphree vapor efficiency (E_MV)",
  "model.t402_wash_water_frac": "Wash-water ratio",
  "model.t402_distillate_recovery_frac":
    "T-402 distillate recovery factor",
  "model.flash_delta_p_kpa": "Flash drum pressure drop (Delta P)",
  "model.compressor_eta_is":
    "Compressor isentropic efficiency (eta_is)",
  "model.exchanger_approach_k":
    "Exchanger approach temperature (Delta T_app)",
  "model.reactor_heat_loss_frac": "Reactor heat-loss fraction",
  "model.t401_meoh_loss_frac": "T-401 methanol loss fraction",
  "model.smr_conversion_coeff":
    "Primary reformer steam-reforming conversion coefficient",
  "model.wgs_extent_frac":
    "Reformer water-gas-shift extent fraction",
  "model.atr_co2_frac":
    "Autothermal reformer (ATR) carbon dioxide fraction",
  "model.converter_k_ref": "Converter kinetic reference rate ratio",
  "model.converter_ea": "Converter apparent activation energy",
  "model.converter_alpha": "Converter approach exponent",
};
function cleanLabelText(text, unit) {
  const t = String(text || "").toLowerCase();
  if (/murphree/.test(t)) return LABEL_BY_ID["model.t402_murphree_eff"];
  if (/flash/.test(t) && /pressure drop/.test(t))
    return LABEL_BY_ID["model.flash_delta_p_kpa"];
  if (/compressor/.test(t) && /isentropic/.test(t))
    return LABEL_BY_ID["model.compressor_eta_is"];
  if (/exchanger/.test(t) && /approach/.test(t))
    return LABEL_BY_ID["model.exchanger_approach_k"];
  if (/reactor/.test(t) && /heat[- ]loss/.test(t))
    return LABEL_BY_ID["model.reactor_heat_loss_frac"];
  if (/wash[- ]water/.test(t) && /(ratio|factor)/.test(t))
    return LABEL_BY_ID["model.t402_wash_water_frac"];
  if (/distillate recovery/.test(t))
    return LABEL_BY_ID["model.t402_distillate_recovery_frac"];
  let out = String(text || "")
    .replace(/\bvapour\b/g, "vapor").replace(/\bVapour\b/g, "Vapor")
    .replace(/\bT_ref\b/g, "reference temperature")
    .replace(/\bexponent alpha\b/g, "exponent")
    .replace(/\benergy Ea\b/g, "energy")
    .replace(/\b[A-Za-z][A-Za-z0-9]*(?:_[A-Za-z0-9]+)+\b/g, "")
    .replace(/\b(flow) (?:L|V) (leaving)\b/g, "$1 $2");
  const units = ["dimensionless", "kPa", "kmol/h", "J/mol", "bar",
                 "MW", "K"];
  if (unit) units.unshift(unit);
  for (const u of units) out = out.split("(" + u + ")").join("");
  const seen = new Set();
  out = out.replace(/\(([^()]*)\)/g, (whole, inner) => {
    const key = inner.trim().toLowerCase();
    if (!key || seen.has(key)) return "";
    seen.add(key);
    return whole;
  });
  out = out.replace(/\s+/g, " ").replace(/\s+([,;:])/g, "$1")
    .replace(/,\s*,/g, ",").trim().replace(/[,;:]$/, "").trim();
  const dup = out.match(/^(.+?)\s*\(([^()]*)\)$/);
  if (dup && dup[1].trim().toLowerCase() ===
      dup[2].trim().toLowerCase()) out = dup[1].trim();
  return out;
}
function cleanParamLabel(param) {
  if (!param) return "Parameter";
  if (LABEL_BY_ID[param.id]) return LABEL_BY_ID[param.id];
  const cleaned = cleanLabelText(param.label || "", param.unit);
  if (cleaned) return cleaned;
  const tail = String(param.id || "").split(".").pop() || "";
  const words = tail.replace(/_/g, " ").trim();
  return words ? words.charAt(0).toUpperCase() + words.slice(1)
               : "Parameter";
}

const STYLE = `
.calib-bar{display:flex;flex-wrap:wrap;margin:10px 16px 0;max-width:100%}
.calib-bar[hidden]{display:none}
.calib-toggle{white-space:nowrap}
.calib-badge{display:block;width:calc(100% - 32px);margin:10px 16px 0;
  padding:8px 14px;text-align:left;font:inherit;font-weight:650;
  box-sizing:border-box;max-width:calc(100% - 32px);height:auto;
  overflow-wrap:anywhere;white-space:normal;
  color:#7c4a03;background:#fdf0e0;border:1.5px solid #d97706;
  border-radius:var(--radius,8px);cursor:pointer}
.calib-badge:hover{background:#fbe3c2}
.calib-badge[hidden]{display:none}
.calib-drawer{margin:12px 16px 0;padding:12px 14px;box-sizing:border-box;
  max-width:calc(100% - 32px);height:auto;overflow:visible;
  background:var(--panel,#fff);border:1px solid var(--line,#c9d1dc);
  border-radius:var(--radius,8px);color:var(--ink,#23272e)}
.calib-drawer[hidden]{display:none}
.calib-drawer h2{font-size:15px;margin:2px 0 6px}
.calib-help{font-size:13px;color:var(--muted,#5b6470);margin:0 0 10px;
  max-width:min(110ch,100%);overflow-wrap:anywhere}
.calib-status{font-size:13px;min-height:18px;margin:0 0 8px;
  color:var(--muted,#5b6470);max-width:100%;height:auto;
  overflow-wrap:anywhere}
.calib-status.error{color:var(--bad,#a11c1c)}
.calib-row{display:grid;gap:6px 14px;align-items:center;
  grid-template-columns:minmax(0,2fr) minmax(0,1.6fr) auto auto;
  padding:9px 0;border-top:1px solid #e3e8ef;box-sizing:border-box;
  max-width:100%;height:auto;min-height:0}
.calib-row:first-of-type{border-top:none}
.calib-name{font-weight:650;font-size:14px;min-width:0;max-width:100%;
  overflow-wrap:anywhere}
.calib-meta{display:block;font-size:12.5px;font-weight:400;
  color:var(--muted,#5b6470);font-variant-numeric:tabular-nums;
  min-width:0;max-width:100%;overflow-wrap:anywhere}
.calib-meta .calib-offbase{color:#7c4a03;font-weight:650}
.calib-slider{width:100%;min-width:0}
.calib-entry{display:flex;align-items:center;gap:6px;flex-wrap:wrap;
  min-width:0;max-width:100%}
.calib-entry input{width:130px;max-width:100%;min-width:0;box-sizing:border-box;
  font:inherit;padding:4px 7px;
  border:1px solid var(--line,#c9d1dc);border-radius:6px;
  font-variant-numeric:tabular-nums}
.calib-unit{font-size:13px;color:var(--muted,#5b6470)}
.calib-elast{font-size:12.5px;color:var(--muted,#5b6470);
  white-space:normal;overflow-wrap:anywhere;
  font-variant-numeric:tabular-nums;min-width:0;max-width:100%}
.calib-empty{font-size:13.5px;color:var(--muted,#5b6470);margin:4px 0}
.calib-foot{display:flex;flex-wrap:wrap;gap:10px;align-items:center;
  margin-top:10px}
.calib-reset{font:inherit;padding:5px 12px;border-radius:6px;
  border:1px solid #d97706;background:#fdf0e0;color:#7c4a03;
  font-weight:650;cursor:pointer}
.calib-reset:disabled{opacity:.55;cursor:default}
@media (max-width:767px){
  .calib-bar{margin:10px 10px 0}
  .calib-badge{width:calc(100% - 20px);max-width:calc(100% - 20px);
    margin:10px 10px 0}
  .calib-drawer{margin:12px 10px 0;padding:10px;
    max-width:calc(100% - 20px)}
  .calib-row{grid-template-columns:minmax(0,1fr)}
  .calib-elast{min-width:0;white-space:normal}
  .calib-entry input{width:112px}
}
`;

export function mountCalibrationDrawer(ctx) {
  const host = ctx || {};
  if (!document.getElementById("calibration-drawer-style")) {
    const style = document.createElement("style");
    style.id = "calibration-drawer-style";
    style.textContent = STYLE;
    document.head.appendChild(style);
  }

  const toggle = document.createElement("button");
  toggle.id = "calibration-toggle";
  toggle.className = "btn calib-toggle";
  toggle.type = "button";
  toggle.textContent = "Model & Calibration";
  toggle.setAttribute("aria-expanded", "false");
  toggle.setAttribute("aria-controls", "calibration-drawer");

  const badge = document.createElement("button");
  badge.id = "calibration-badge";
  badge.className = "calib-badge";
  badge.type = "button";
  badge.hidden = true;
  badge.textContent = "Model Modified (Reset to Verified Base)";
  badge.title = "A model parameter differs from its verified base " +
    "value. Activate to reset the whole plant to the verified " +
    "base case.";

  const drawer = document.createElement("section");
  drawer.id = "calibration-drawer";
  drawer.className = "calib-drawer";
  drawer.hidden = true;
  drawer.setAttribute("aria-label", "Model and calibration parameters");
  drawer.innerHTML =
    "<h2>Model &amp; Calibration</h2>" +
    '<p class="calib-help">Each row is one calibration parameter ' +
    "of the plant model, with current and verified base values in " +
    "the unit named in the row: dimensionless for efficiencies and " +
    "factors, kelvin (K) for approach temperatures. Controls clamp " +
    "to the allowed range shown. A parameter counts as modified " +
    "when it differs from its base value by more than 1e-9 times " +
    "max(1, absolute base value), in the parameter unit. Elasticity " +
    "(dimensionless) is the span-normalized sensitivity from the " +
    "most recent pin screening; a dash means no screening value is " +
    "held. Editing a parameter re-solves the whole plant at zero " +
    "degrees of freedom.</p>" +
    '<p class="calib-status" id="calibration-status" ' +
    'aria-live="polite"></p>' +
    '<div id="calibration-rows"></div>' +
    '<div class="calib-foot">' +
    '<button class="calib-reset" id="calibration-reset" type="button">' +
    "Reset to Verified Base</button>" +
    "</div>";

  // Placement: toggle bar, badge, and drawer all sit in normal
  // flow directly below the header, so none of them ever covers a
  // top bar control (Active Inputs, Undo, Reset) at any width. The
  // toggle bar stays hidden until the solver exposes at least one
  // model parameter.
  const bar = document.createElement("div");
  bar.className = "calib-bar";
  bar.hidden = true;
  // P6: the toggle mounts inside the topbar itself (no orphan row);
  // the drawer stays a closed-by-default overlay after the topbar.
  toggle.hidden = true;
  const topbar = document.querySelector("header.topbar");
  if (topbar && topbar.parentNode) {
    topbar.appendChild(toggle);
    topbar.after(drawer);
    topbar.after(badge);
    document.body.appendChild(bar);
  } else {
    bar.appendChild(toggle);
    document.body.appendChild(bar);
    document.body.appendChild(badge);
    document.body.appendChild(drawer);
  }

  const rowsEl = drawer.querySelector("#calibration-rows");
  const statusEl = drawer.querySelector("#calibration-status");
  const resetBtn = drawer.querySelector("#calibration-reset");

  let params = [];
  let elasticityById = new Map();
  const seenBase = new Map();
  const rowEls = new Map();
  const preview = new Map();
  const timers = new Map();
  const desired = new Map();
  let busy = false;
  let open = false;

  function setStatus(text, isError) {
    statusEl.textContent = text || "";
    statusEl.className = "calib-status" + (isError ? " error" : "");
  }

  function effectiveValue(param) {
    return preview.has(param.id) ? preview.get(param.id) : param.value;
  }

  function anyModified() {
    return params.some(p =>
      isModified({ ...p, value: effectiveValue(p) }, seenBase));
  }

  function refreshBadge() {
    bar.hidden = true;
    toggle.hidden = !params.length && !open;
    badge.hidden = !anyModified();
    resetBtn.disabled = busy || !anyModified();
  }

  function elasticityOf(param) {
    if (elasticityById.has(param.id)) return elasticityById.get(param.id);
    return Number.isFinite(param.elasticity) ? param.elasticity : NaN;
  }

  function buildRow(param) {
    const b = boundsOf(param);
    const unit = param.unit || "dimensionless";
    const name = cleanParamLabel(param);
    const row = document.createElement("div");
    row.className = "calib-row";
    row.dataset.paramId = param.id;
    row.innerHTML =
      '<label class="calib-name">' + esc(name) +
      '<span class="calib-meta"></span></label>' +
      '<input class="calib-slider" type="range" min="' + b.min +
      '" max="' + b.max + '" step="' + stepOf(param) + '"' +
      ' aria-label="' + esc(name) +
      " slider, " + esc(unit) + '">' +
      '<span class="calib-entry">' +
      '<input class="calib-number" type="number" step="any"' +
      (b.hard ? ' min="' + b.min + '" max="' + b.max + '"' : "") +
      ' aria-label="' + esc(name) +
      " value, " + esc(unit) + '">' +
      '<span class="calib-unit">' + esc(unit) + "</span></span>" +
      '<span class="calib-elast"></span>';
    const els = {
      row,
      meta: row.querySelector(".calib-meta"),
      slider: row.querySelector(".calib-slider"),
      number: row.querySelector(".calib-number"),
      elast: row.querySelector(".calib-elast"),
    };
    els.slider.addEventListener("input", () => {
      const v = clampToBounds(param, Number(els.slider.value));
      if (!Number.isFinite(v)) return;
      preview.set(param.id, v);
      els.number.value = inputText(v);
      paintRow(param, els);
      refreshBadge();
      schedule(param.id, v);
    });
    els.number.addEventListener("change", () => {
      const raw = els.number.value.trim();
      const v0 = Number(raw);
      if (raw === "" || !Number.isFinite(v0)) {
        setStatus("Invalid value for " + name +
          ": enter a finite number in " + unit + ".", true);
        els.number.value = inputText(effectiveValue(param));
        return;
      }
      const v = clampToBounds(param, v0);
      if (v !== v0) {
        setStatus("Value clamped to the allowed range " +
          fmtNum(boundsOf(param).min) + " to " +
          fmtNum(boundsOf(param).max) + " " + unit + ".", false);
      }
      preview.set(param.id, v);
      els.slider.value = String(v);
      els.number.value = inputText(v);
      paintRow(param, els);
      refreshBadge();
      schedule(param.id, v, true);
    });
    return els;
  }

  function paintRow(param, els) {
    const unit = param.unit || "dimensionless";
    const base = baseValue(param, seenBase);
    const value = effectiveValue(param);
    const b = boundsOf(param);
    const off = isModified({ ...param, value }, seenBase);
    let meta = "base " + fmtNum(base) +
      " · current " + fmtNum(value);
    if (b.hard) {
      meta += " · allowed " + fmtNum(b.min) + " to " +
        fmtNum(b.max);
    } else {
      meta += " · allowed range not supplied by solver";
    }
    meta += " (" + unit + ")";
    if (!param.pinned) {
      meta += " · released in a swap, not editable until pinned again";
    }
    els.meta.innerHTML = esc(meta) +
      (off ? ' · <span class="calib-offbase">modified</span>' : "");
    const editable = !!param.pinned && !busy;
    els.slider.disabled = !editable;
    els.number.disabled = !editable;
    if (document.activeElement !== els.slider) {
      els.slider.value = String(value);
    }
    if (document.activeElement !== els.number) {
      els.number.value = inputText(value);
    }
    els.elast.textContent = "elasticity " +
      fmtElasticity(elasticityOf(param)) + " (dimensionless)";
  }

  function render() {
    const ids = params.map(p => p.id).join("\n");
    if (render._ids !== ids) {
      render._ids = ids;
      rowsEl.innerHTML = "";
      rowEls.clear();
      if (!params.length) {
        rowsEl.innerHTML = '<p class="calib-empty">No model ' +
          "parameters are exposed by the current solver state. " +
          "This drawer lists them when the solver provides " +
          "variables in the model parameter group.</p>";
      }
      for (const param of params) {
        const els = buildRow(param);
        rowEls.set(param.id, els);
        rowsEl.appendChild(els.row);
      }
    }
    for (const param of params) {
      const els = rowEls.get(param.id);
      if (els) paintRow(param, els);
    }
    refreshBadge();
  }

  function schedule(id, value, immediate) {
    desired.set(id, value);
    if (timers.has(id)) clearTimeout(timers.get(id));
    if (immediate) {
      void drain();
    } else {
      timers.set(id, setTimeout(() => { void drain(); }, DEBOUNCE_MS));
    }
  }

  async function drain() {
    if (busy) return;
    const next = desired.entries().next();
    if (next.done) return;
    const [id, value] = next.value;
    desired.delete(id);
    const param = params.find(p => p.id === id);
    if (!param) { preview.delete(id); return drain(); }
    if (!param.pinned) {
      preview.delete(id);
      setStatus(cleanParamLabel(param) + " is released in a swap and " +
        "cannot be set directly. Reset to the verified base or pin " +
        "it again first.", true);
      render();
      return drain();
    }
    if (typeof host.setPinned !== "function") {
      preview.delete(id);
      setStatus("No solver dispatch is wired to this drawer.", true);
      render();
      return;
    }
    busy = true;
    setStatus("Solving with " + cleanParamLabel(param) + " set to " +
      fmtNum(value) + " " + (param.unit || "dimensionless") + " ...");
    render();
    let ok = false;
    try {
      ok = await host.setPinned(id, value);
    } catch (e) {
      ok = false;
    }
    busy = false;
    preview.delete(id);
    if (ok) {
      setStatus("Solved. " + cleanParamLabel(param) + " is " +
        fmtNum(value) + " " + (param.unit || "dimensionless") + ".");
    } else {
      setStatus("The solver did not accept that change; the " +
        "previous converged state stands. See the message above " +
        "the flowsheet.", true);
    }
    render();
    return drain();
  }

  async function resetToBase() {
    if (busy || typeof host.resetBase !== "function") return;
    busy = true;
    desired.clear();
    preview.clear();
    setStatus("Resetting to the verified base case ...");
    render();
    try {
      await host.resetBase();
      setStatus("Reset to the verified base case.");
    } catch (e) {
      setStatus("Reset did not complete; see the message above " +
        "the flowsheet.", true);
    }
    busy = false;
    render();
  }

  function closeDrawer() {
    open = false;
    drawer.hidden = true;
    drawer.classList.remove("calib-drawer-overlay");
    toggle.setAttribute("aria-expanded", "false");
  }
  // P5 F4: closed by default, overlay when open, close on tab
  // change and on tour start; never persisted across tabs.
  document.addEventListener("click", (ev) => {
    if (ev.target && ev.target.closest &&
        (ev.target.closest("[data-p17-tab]") ||
         ev.target.closest("[data-mode]") ||
         ev.target.closest(".drawer-tab"))) closeDrawer();
  });
  document.addEventListener("eo-tour-start", closeDrawer);
  toggle.addEventListener("click", () => {
    open = !open;
    drawer.hidden = !open;
    drawer.classList.toggle("calib-drawer-overlay", open);
    toggle.setAttribute("aria-expanded", open ? "true" : "false");
    if (open) render();
  });
  badge.addEventListener("click", () => { void resetToBase(); });
  resetBtn.addEventListener("click", () => { void resetToBase(); });

  // Host render funnel calls update(state, candidates) after every
  // solve. candidates is the live swap screening list, or null when
  // no screening is active; omit it to keep the previous values.
  function update(state, candidates) {
    params = modelParameters(state);
    for (const p of params) {
      if (!seenBase.has(p.id) && Number.isFinite(p.value)) {
        seenBase.set(p.id, p.value);
      }
    }
    if (candidates === null) {
      elasticityById = new Map();
    } else if (Array.isArray(candidates)) {
      elasticityById = new Map();
      for (const c of candidates) {
        const id = c && (c.var_id || c.id);
        if (id && Number.isFinite(c.elasticity)) {
          elasticityById.set(id, c.elasticity);
        }
      }
    }
    render();
  }

  render();
  return { update, toggle, badge, drawer };
}

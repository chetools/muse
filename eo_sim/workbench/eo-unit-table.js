// Advanced (EO) Mode UI Controller & PFD-Docked Unit Variable Table.
//
// Features:
//   * Explicit Advanced (EO) toggle (#btn-advanced-eo) gating all Phase 2 UI.
//   * 1-row #eo-custom-strip below the untouched 2x5 #kpi-ribbon, mirrored as
//     #eo-custom-strip-pfd below #pfd-top-bar whenever #plots-pane is hidden
//     (Focus PFD and Guide-on-PFD modes).
//   * 1 active Spec-Swap + up to 4 Watch slots (atomic replace when pinning a
//     new chip; S1-03 scenario swap rendered as a locked chip).
//   * PFD-docked #eo-unit-table with shared Scalar Grid (all 31 units) plus
//     pivoted 60-stage T-402 matrix (top-down 1 (Cond) to 60 (Reb), Key Stages
//     default with FEED and live SENS = argmax |T[i+1] - T[i]|, 1-click All 60
//     toggle, dual-curve T/x_MeOH SVG sparkline).
//   * Pointer-Events drag-and-drop (6px threshold, position: fixed ghost on
//     document.body) + click (<6px) inline click-to-type + keyboard + button.
//   * Dedicated spec-swap-worker client with monotonic swapEpoch cancellation
//     and chunked probe_bounds continuation.

import { UnitRegistry } from "./solver/unit-registry.js";
import { createSpecSwapClient } from "./solver/spec-swap-client.js";
import { setActiveSwap, pinsFor as wasmPinsFor } from "./solver/wasm-adapter.js";
import { UNIT_OUTLET_STREAM, scenarioFor, paramsFor } from "./solver-adapter.js";

const EO_MAPPED_KEYS = new Set(["T_R403", "phi", "RR", "T_flash", "P_loop"]);
const EO_UNMAPPED_KEYS = new Set([
  "R_rec", "Q_R", "T_CW", "SN", "a_cat", "O2_CH4", "S_C", "F_tpd", "P_col",
  "P_NG", "capexPerTpy", "P_CO2", "ccsCapFrac", "marginPct", "P_MeOH", "P_steam", "P_elec",
]);
const KERNEL_PIN_TO_SLIDER = {
  reflux_ratio: { key: "RR", label: "RR" },
  phi: { key: "phi", label: "phi" },
  "s20.T": { key: "T_R403", label: "T_R403" },
  "s20.P": { key: "P_loop", label: "P_loop" },
  "s22.T": { key: "T_flash", label: "T_flash" },
  "s23.T": { key: "T_flash", label: "T_flash" },
};
const UNIT_OWNER_MAP = {
  "T-402": { owners: ["t402"], streams: ["s35", "s36", "s42", "s43", "s46"], hasStages: true },
  "T-401": { owners: ["t401"], streams: ["s25", "s29", "s35"] },
  "R-403": { owners: ["converter"], streams: ["s19", "s20"] },
  "V-402": { owners: ["flash"], streams: ["s22", "s23", "s24"] },
  "SP-401": { owners: ["purge-splitter"], streams: ["s23", "s26", "s27"] },
  "R-401": { owners: ["reformer"], streams: ["s05", "s06"] },
  "R-402": { owners: ["atr"], streams: ["s08", "s09"] },
};
const T402_FEED_STAGE = 30;
const MAX_CHIPS = 5;

const eoState = {
  enabled: false,
  initialized: false,
  varsById: new Map(),
  allVars: [],
  watchChips: [],      // [{ id, unit, value, pinned?, locked? }]
  activeSwap: null,    // { pin_var_id, unpin_var_id, unit, unpin_unit, before, after, bounds, epoch, iterations, max_residual, dof, n_pins, converged, locked }
  staleSurrogate: false,
  selectedUnit: null,
  tableOpen: false,
  showAllStages: false,
  deltaOpen: false,
  pickerVarId: null,
  pickerCandidates: [],
  pickerMessage: "",
  topology: "auto",    // "auto" | "1d-2x2" | "2d-contour" | "3d-3x3"
  plotSource: "surrogate", // "surrogate" | "eo-preview"
  progressive: { active: false, solved: 0, total: 0, values: null, done: true },
};

const client = createSpecSwapClient({
  wasmUrl: new URL("../web/eo_core.wasm", import.meta.url).href,
});

function bridge() {
  return window.W9Bridge;
}

function getVarMeta(varId) {
  return eoState.varsById.get(varId) || { id: varId, unit: "", value: NaN, pinned: false, owner: "" };
}

function currentKernelPins(excludeId) {
  const b = bridge();
  if (!b) return [];
  const c = b.getCase();
  const st = b.getState();
  const sc = scenarioFor(c);
  const col = c.colAxis ? c.colAxis.stops[c.colAxis.activeIdx] : null;
  const row = c.rowAxis ? c.rowAxis.stops[c.rowAxis.activeIdx] : null;
  const params = paramsFor(c, st.xVal, st.yVal, st.sliceVal, col, row);
  const sw = excludeId ? { unpin_var_id: excludeId } : (eoState.activeSwap || null);
  return wasmPinsFor(params, sc, sw);
}

function watchIdsList() {
  const ids = new Set();
  for (const ch of eoState.watchChips) ids.add(ch.id);
  if (eoState.activeSwap && eoState.activeSwap.pin_var_id) ids.add(eoState.activeSwap.pin_var_id);
  if (eoState.activeSwap && eoState.activeSwap.unpin_var_id) ids.add(eoState.activeSwap.unpin_var_id);
  return [...ids];
}

function syncFreedSliderLock() {
  const b = bridge();
  if (!b) return;
  const c = b.getCase();
  const freedId = eoState.activeSwap && !eoState.activeSwap.locked ? eoState.activeSwap.unpin_var_id : null;
  const freedMapping = freedId ? KERNEL_PIN_TO_SLIDER[freedId] : null;
  const freedKey = freedMapping ? freedMapping.key : null;

  [["x", c.x], ["y", c.y], ["slice", c.slice]].forEach(([role, axis]) => {
    const wrap = document.getElementById(`${role}-ctrl-wrap`);
    const slider = document.getElementById(`${role}-slider`);
    if (!wrap || !slider) return;
    const isFreed = !!(axis && freedKey && axis.key === freedKey);
    slider.disabled = isFreed;
    wrap.classList.toggle("eo-slider-freed", isFreed);
    let badge = wrap.querySelector(".eo-freed-badge");
    if (isFreed) {
      if (!badge) {
        badge = document.createElement("span");
        badge.className = "eo-freed-badge";
        badge.textContent = "EO-calc";
        badge.title = `Released to Calculated by active Spec-Swap (${eoState.activeSwap.pin_var_id})`;
        wrap.appendChild(badge);
      }
    } else if (badge) {
      badge.remove();
    }
  });
}

function updateScenarioLockedChip() {
  const b = bridge();
  if (!b || !eoState.enabled) return;
  const c = b.getCase();
  const isS103 = !!(c && c.id === "S1-03" && c.isSpecSwap);
  if (isS103) {
    if (!eoState.activeSwap || !eoState.activeSwap.locked) {
      const m = getVarMeta("s43.z.CH3OH");
      const um = getVarMeta("reflux_ratio");
      eoState.activeSwap = {
        pin_var_id: "s43.z.CH3OH",
        unpin_var_id: "reflux_ratio",
        unit: m.unit || "dimensionless",
        unpin_unit: um.unit || "dimensionless",
        before: { pin: m.value, unpin: um.value },
        after: { pin: m.value, unpin: um.value },
        bounds: null,
        epoch: client.getEpoch(),
        iterations: 0,
        max_residual: 0,
        dof: 0,
        n_pins: 114,
        converged: true,
        locked: true,
      };
    }
  } else if (eoState.activeSwap && eoState.activeSwap.locked) {
    eoState.activeSwap = null;
    setActiveSwap(null);
  }
}

async function ensureInitialized() {
  if (eoState.initialized) return;
  const res = await client.listVars();
  if (res && Array.isArray(res.variables)) {
    eoState.allVars = res.variables;
    eoState.varsById = new Map(res.variables.map((v) => [v.id, v]));
    eoState.initialized = true;
  }
}

function addWatchChip(varId) {
  if (!varId || !eoState.enabled) return false;
  if (eoState.activeSwap && eoState.activeSwap.pin_var_id === varId) return true;
  if (eoState.watchChips.some((c) => c.id === varId)) return true;
  const meta = getVarMeta(varId);
  const maxWatch = eoState.activeSwap ? MAX_CHIPS - 1 : MAX_CHIPS;
  if (eoState.watchChips.length >= maxWatch) {
    eoState.watchChips.shift();
  }
  eoState.watchChips.push({ id: varId, unit: meta.unit || "", value: meta.value });
  renderAllStrips();
  if (eoState.tableOpen) renderUnitTable();
  return true;
}

function removeWatchChip(varId) {
  eoState.watchChips = eoState.watchChips.filter((c) => c.id !== varId);
  renderAllStrips();
  if (eoState.tableOpen) renderUnitTable();
}

function applyWatchMap(watch) {
  if (!watch || typeof watch !== "object") return;
  for (const [id, val] of Object.entries(watch)) {
    if (!Number.isFinite(val)) continue;
    const m = eoState.varsById.get(id);
    if (m) m.value = val;
    const ch = eoState.watchChips.find((x) => x.id === id);
    if (ch) ch.value = val;
  }
}

async function refreshWatchFromMappedSlider(changedKey) {
  if (!eoState.enabled) return;
  if (changedKey && EO_UNMAPPED_KEYS.has(changedKey) && !EO_MAPPED_KEYS.has(changedKey)) {
    eoState.staleSurrogate = true;
    renderAllStrips();
    return;
  }
  if (changedKey && EO_MAPPED_KEYS.has(changedKey)) {
    eoState.staleSurrogate = false;
  }
  const watchIds = watchIdsList();
  if (!watchIds.length) {
    renderAllStrips();
    return;
  }
  try {
    const sw = eoState.activeSwap && !eoState.activeSwap.locked
      ? {
          pin_var_id: eoState.activeSwap.pin_var_id,
          unpin_var_id: eoState.activeSwap.unpin_var_id,
          value: eoState.activeSwap.after.pin,
        }
      : null;
    const res = await client.watchState({
      pins: currentKernelPins(sw ? sw.unpin_var_id : null),
      swap: sw,
      watchIds,
    });
    if (res && res.ok && res.watch) {
      applyWatchMap(res.watch);
      if (eoState.activeSwap && Number.isFinite(res.watch[eoState.activeSwap.unpin_var_id])) {
        eoState.activeSwap.after.unpin = res.watch[eoState.activeSwap.unpin_var_id];
      }
      renderAllStrips();
      if (eoState.deltaOpen) renderDeltaCard();
    }
  } catch (_) {
    // Keep last known values
  }
}

async function openPinPickerFor(varId) {
  if (!eoState.enabled) return;
  if (eoState.activeSwap && eoState.activeSwap.locked) {
    eoState.pickerVarId = varId;
    eoState.pickerCandidates = [];
    eoState.pickerMessage = "S1-03 has a locked scenario Spec-Swap (s43.z.CH3OH ↔ RR). Switch scenarios or unpin to stack another swap.";
    eoState.deltaOpen = true;
    renderDeltaCard();
    return;
  }
  eoState.pickerVarId = varId;
  eoState.pickerCandidates = [];
  eoState.pickerMessage = "Querying Dulmage-Mendelsohn elasticity candidates…";
  eoState.deltaOpen = true;
  renderDeltaCard();
  try {
    const rp = await client.requestPin(varId, currentKernelPins(null));
    if (eoState.pickerVarId !== varId) return;
    if (!rp || !rp.ok) {
      eoState.pickerMessage = (rp && rp.error) || "request_pin refused this variable.";
      renderDeltaCard();
      return;
    }
    eoState.pickerCandidates = (rp.candidates || []).slice(0, 18);
    eoState.pickerMessage = "";
    renderDeltaCard();
  } catch (err) {
    eoState.pickerMessage = String(err.message || err);
    renderDeltaCard();
  }
}

function singularExplanation(pinVarId, cand) {
  const m = pinVarId.match(/^t402\.stage(\d+)\.(T|x_meoh)$/);
  const cm = (cand.var_id || cand.id || "").match(/^t402\.stage(\d+)\.(T|x_meoh)$/);
  if (m && cm && m[1] === cm[1] && m[2] !== cm[2]) {
    return `Dependent T-x pair at Stage ${Number(m[1])} (Gibbs phase rule at fixed P)`;
  }
  return cand.reason || "Structurally singular matching (Dulmage-Mendelsohn rank check)";
}

async function executeSpecSwap(pinVarId, unpinVarId, targetValueOpt) {
  // Atomic replace: demote prior pinned chip to Watch and unlock its freed slider
  const prevSwap = eoState.activeSwap && !eoState.activeSwap.locked ? eoState.activeSwap : null;
  if (prevSwap && prevSwap.pin_var_id !== pinVarId) {
    if (!eoState.watchChips.some((c) => c.id === prevSwap.pin_var_id)) {
      eoState.watchChips.unshift({
        id: prevSwap.pin_var_id,
        unit: prevSwap.unit || "",
        value: prevSwap.after.pin,
      });
    }
  }
  eoState.watchChips = eoState.watchChips.filter((c) => c.id !== pinVarId);
  while (eoState.watchChips.length > MAX_CHIPS - 1) eoState.watchChips.pop();

  const meta = getVarMeta(pinVarId);
  const startVal = Number.isFinite(targetValueOpt) ? targetValueOpt : meta.value;
  eoState.pickerMessage = "Committing zero-move Spec-Swap…";
  eoState.pickerVarId = null;
  eoState.pickerCandidates = [];

  const pins = currentKernelPins(unpinVarId);
  const watchIds = watchIdsList();
  const res = await client.commitSwap({
    pin_var_id: pinVarId,
    unpin_var_id: unpinVarId,
    value: startVal,
    pins,
    watchIds,
  });

  if (res.stale) return;
  if (!res.ok) {
    eoState.pickerMessage = res.error || "commit_swap refused";
    eoState.deltaOpen = true;
    renderDeltaCard();
    return;
  }

  eoState.pickerMessage = "";
  eoState.staleSurrogate = false;
  eoState.activeSwap = {
    pin_var_id: pinVarId,
    unpin_var_id: unpinVarId,
    unit: res.unit || meta.unit || "",
    unpin_unit: res.unpin_unit || getVarMeta(unpinVarId).unit || "",
    before: res.before || { pin: startVal, unpin: NaN },
    after: res.after || { pin: startVal, unpin: NaN },
    bounds: null,
    probing: true,
    epoch: res.epoch,
    iterations: res.iterations ?? 0,
    max_residual: res.max_residual ?? null,
    dof: res.dof ?? 0,
    n_pins: res.n_pins ?? 114,
    converged: !!res.converged,
    locked: false,
  };
  applyWatchMap(res.watch);
  setActiveSwap({
    pin_var_id: pinVarId,
    unpin_var_id: unpinVarId,
    value: eoState.activeSwap.after.pin,
  });
  syncFreedSliderLock();
  eoState.deltaOpen = true;
  renderAllStrips();
  renderDeltaCard();

  // Start progressive probe_bounds in the dedicated worker
  const myEpoch = res.epoch;
  client.probeBoundsProgressive({
    var_id: pinVarId,
    epoch: myEpoch,
    maxChunks: 8,
    maxSolves: 6,
    timeCapMs: 150,
    onChunk: (chunk) => {
      if (!eoState.activeSwap || eoState.activeSwap.epoch !== myEpoch) return;
      eoState.activeSwap.bounds = {
        lo: chunk.lo,
        hi: chunk.hi,
        center: chunk.center,
        lo_reason: chunk.lo_reason || "",
        hi_reason: chunk.hi_reason || "",
        solves: chunk.totalSolves || chunk.solves || 0,
        truncated: !!chunk.truncated,
        continuation: chunk.continuation || null,
      };
      eoState.activeSwap.probing = !!(chunk.truncated && chunk.continuation && false);
      renderDeltaCard();
    },
  }).then((finalChunk) => {
    if (!eoState.activeSwap || eoState.activeSwap.epoch !== myEpoch) return;
    eoState.activeSwap.probing = false;
    if (finalChunk && finalChunk.ok) {
      eoState.activeSwap.bounds = {
        lo: finalChunk.lo,
        hi: finalChunk.hi,
        center: finalChunk.center,
        lo_reason: finalChunk.lo_reason || "",
        hi_reason: finalChunk.hi_reason || "",
        solves: finalChunk.totalSolves || finalChunk.solves || 0,
        truncated: !!finalChunk.truncated,
        continuation: finalChunk.continuation || null,
      };
    }
    renderDeltaCard();
  }).catch(() => {
    if (eoState.activeSwap && eoState.activeSwap.epoch === myEpoch) {
      eoState.activeSwap.probing = false;
      renderDeltaCard();
    }
  });
}

async function setActiveTargetSi(newSiValue) {
  const sw = eoState.activeSwap;
  if (!sw || sw.locked) return;
  let val = Number(newSiValue);
  if (!Number.isFinite(val)) return;
  if (sw.bounds && Number.isFinite(sw.bounds.lo) && Number.isFinite(sw.bounds.hi)) {
    val = Math.max(sw.bounds.lo, Math.min(sw.bounds.hi, val));
  }
  const myEpoch = sw.epoch;
  const res = await client.setTargetValue({
    var_id: sw.pin_var_id,
    unpin_var_id: sw.unpin_var_id,
    value: val,
    watchIds: watchIdsList(),
  });
  if (res.stale || !eoState.activeSwap || eoState.activeSwap.epoch !== myEpoch) return;
  if (res.ok) {
    eoState.activeSwap.after = res.after || { pin: val, unpin: eoState.activeSwap.after.unpin };
    eoState.activeSwap.iterations = res.iterations ?? 0;
    eoState.activeSwap.max_residual = res.max_residual ?? null;
    eoState.activeSwap.dof = res.dof ?? 0;
    eoState.activeSwap.n_pins = res.n_pins ?? 114;
    eoState.activeSwap.converged = !!res.converged;
    applyWatchMap(res.watch);
    setActiveSwap({
      pin_var_id: sw.pin_var_id,
      unpin_var_id: sw.unpin_var_id,
      value: eoState.activeSwap.after.pin,
    });
    renderAllStrips();
    renderDeltaCard();
  }
}

async function clearActiveSwap() {
  if (eoState.activeSwap && eoState.activeSwap.locked) return;
  const prev = eoState.activeSwap;
  eoState.activeSwap = null;
  eoState.pickerVarId = null;
  eoState.pickerCandidates = [];
  eoState.pickerMessage = "";
  setActiveSwap(null);
  syncFreedSliderLock();
  if (prev && !eoState.watchChips.some((c) => c.id === prev.pin_var_id)) {
    eoState.watchChips.unshift({ id: prev.pin_var_id, unit: prev.unit, value: prev.before.pin });
    while (eoState.watchChips.length > MAX_CHIPS) eoState.watchChips.pop();
  }
  eoState.deltaOpen = false;
  try { await client.resetBase(); } catch (_) {}
  renderAllStrips();
  renderDeltaCard();
}

// =========================================================================
// Rendering: #eo-custom-strip & mirrored #eo-custom-strip-pfd
// =========================================================================
function buildChipEl(chip, isSwap, compact) {
  const wrap = document.createElement("div");
  wrap.className = "eo-chip" + (isSwap ? " eo-chip-swap" : "") + (chip.locked ? " eo-chip-locked" : "");
  wrap.dataset.eoChipId = chip.id;
  wrap.draggable = !chip.locked;
  wrap.title = `${UnitRegistry.formatSiTooltip(chip.id, chip.value, chip.unit)} · Click role badge to assign Plot (Z), X, Y, Slice, Pin, or drag onto an axis.`;
  wrap.addEventListener("dragstart", (e) => {
    if (e.dataTransfer) {
      e.dataTransfer.setData("text/x-eo-var", chip.id);
      e.dataTransfer.effectAllowed = "copyMove";
    }
  });

  const badge = document.createElement("button");
  badge.type = "button";
  badge.className = "eo-chip-role";
  const studioRoleLbl = window.EOStudio?.getRoleLabel?.(chip.id);
  const roleText = chip.locked ? "Lock" : isSwap ? "Spec" : (studioRoleLbl || "Watch");
  badge.textContent = roleText;
  badge.title = chip.locked ? "Locked scenario swap" : "Click to assign role: Plot (Z), X, Y, Slice, Pin, or Remove";
  badge.style.cursor = chip.locked ? "default" : "pointer";
  badge.style.border = "none";
  if (!chip.locked) {
    badge.addEventListener("click", (e) => {
      e.stopPropagation();
      if (window.EOStudio?.openRoleMenu) {
        window.EOStudio.openRoleMenu(chip.id, wrap);
      } else {
        openPinPickerFor(chip.id);
      }
    });
  }
  wrap.appendChild(badge);

  const lbl = document.createElement("span");
  lbl.className = "eo-chip-lbl";
  lbl.textContent = UnitRegistry.shortVarLabel(chip.id);
  wrap.appendChild(lbl);

  const valBtn = document.createElement("span");
  valBtn.className = "eo-chip-val mono";
  valBtn.textContent = UnitRegistry.formatValue(chip.id, chip.value, chip.unit, { decimals: UnitRegistry.classifyUnit(chip.id, chip.unit).kind === "frac" ? 1 : undefined });
  valBtn.title = `Click to type exact value (${UnitRegistry.formatSiTooltip(chip.id, chip.value, chip.unit)})`;
  valBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    const b = bridge();
    if (!b || !b.openInlineNumberEditor) return;
    if (isSwap && !chip.locked) {
      const uiVal = UnitRegistry.toDisplay(chip.id, chip.value, chip.unit);
      const minUi = eoState.activeSwap?.bounds ? UnitRegistry.toDisplay(chip.id, eoState.activeSwap.bounds.lo, chip.unit) : -Infinity;
      const maxUi = eoState.activeSwap?.bounds ? UnitRegistry.toDisplay(chip.id, eoState.activeSwap.bounds.hi, chip.unit) : Infinity;
      b.openInlineNumberEditor(valBtn, {
        value: uiVal,
        min: minUi,
        max: maxUi,
        ariaLabel: `${chip.id} (${UnitRegistry.uiUnit(chip.id, chip.unit)})`,
        onCommit: (nextUi) => {
          const nextSi = UnitRegistry.toKernel(chip.id, nextUi, chip.unit);
          setActiveTargetSi(nextSi);
        },
        onCancel: () => renderAllStrips(),
      });
    } else if (!isSwap) {
      openPinPickerFor(chip.id);
    }
  });
  wrap.appendChild(valBtn);

  if (!compact || isSwap) {
    const actionBtn = document.createElement("button");
    actionBtn.type = "button";
    actionBtn.className = "eo-chip-btn";
    if (chip.locked) {
      actionBtn.textContent = "🔒";
      actionBtn.title = "Locked S1-03 scenario swap";
      actionBtn.disabled = true;
    } else if (isSwap) {
      actionBtn.textContent = "Δ";
      actionBtn.title = "Open Before -> After EO State card";
      actionBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        eoState.deltaOpen = !eoState.deltaOpen;
        renderDeltaCard();
      });
    } else {
      actionBtn.textContent = "Specify";
      actionBtn.title = "Promote watch chip to active Spec-Swap";
      actionBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        openPinPickerFor(chip.id);
      });
    }
    wrap.appendChild(actionBtn);
  }

  if (!chip.locked && !isSwap) {
    const rmBtn = document.createElement("button");
    rmBtn.type = "button";
    rmBtn.className = "eo-chip-x";
    rmBtn.textContent = "×";
    rmBtn.title = "Remove watch chip";
    rmBtn.setAttribute("aria-label", `Remove ${chip.id}`);
    rmBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      removeWatchChip(chip.id);
    });
    wrap.appendChild(rmBtn);
  }
  return wrap;
}

function renderStripInto(container, compact) {
  if (!container) return;
  container.innerHTML = "";
  const tag = document.createElement("span");
  tag.className = "eo-strip-tag";
  tag.textContent = compact ? "EO" : "EO Strip";
  container.appendChild(tag);

  let count = 0;
  if (eoState.activeSwap) {
    const sw = eoState.activeSwap;
    container.appendChild(
      buildChipEl({ id: sw.pin_var_id, unit: sw.unit, value: sw.after.pin, locked: sw.locked }, true, compact)
    );
    count++;
  }
  for (const ch of eoState.watchChips) {
    container.appendChild(buildChipEl(ch, false, compact));
    count++;
  }

  if (count === 0) {
    const hint = document.createElement("span");
    hint.className = "eo-strip-hint";
    hint.textContent = compact
      ? "Drag unit var or click +"
      : "Click a PFD unit (e.g. T-402) and drag any cell here or click + to watch / Spec-Swap";
    container.appendChild(hint);
  }

  if (eoState.staleSurrogate) {
    const stale = document.createElement("span");
    stale.className = "eo-stale-badge";
    stale.textContent = "Surrogate-only edit · EO specified values unchanged";
    container.appendChild(stale);
  }
}

function renderAllStrips() {
  // Unified ribbon replaces the separate dashed EO STRIP row.
  const s1 = document.getElementById("eo-custom-strip");
  const s2 = document.getElementById("eo-custom-strip-pfd");
  if (s1) s1.innerHTML = "";
  if (s2) s2.innerHTML = "";
}

// =========================================================================
// Rendering: #eo-delta-card (Before -> After + Candidate Picker + Bounds)
// =========================================================================
function renderDeltaCard() {
  const card = document.getElementById("eo-delta-card");
  if (!card) return;
  if (!eoState.enabled || !eoState.deltaOpen) {
    card.classList.add("hidden");
    return;
  }
  card.classList.remove("hidden");
  card.innerHTML = "";

  const head = document.createElement("div");
  head.className = "eo-delta-head";
  const banner = document.createElement("span");
  banner.className = "eo-kernel-banner";
  banner.textContent = "EO Kernel (776 vars, WASM)";
  head.appendChild(banner);
  const closeBtn = document.createElement("button");
  closeBtn.type = "button";
  closeBtn.className = "eo-chip-x";
  closeBtn.textContent = "×";
  closeBtn.title = "Close EO State card";
  closeBtn.addEventListener("click", () => {
    eoState.deltaOpen = false;
    eoState.pickerVarId = null;
    renderDeltaCard();
  });
  head.appendChild(closeBtn);
  card.appendChild(head);

  if (eoState.pickerMessage) {
    const msg = document.createElement("div");
    msg.className = "eo-delta-msg";
    msg.textContent = eoState.pickerMessage;
    card.appendChild(msg);
  }

  if (eoState.pickerVarId && eoState.pickerCandidates.length) {
    const title = document.createElement("div");
    title.className = "eo-delta-sub";
    title.textContent = `Choose specified variable to release for ${eoState.pickerVarId}:`;
    card.appendChild(title);

    const list = document.createElement("div");
    list.className = "eo-cand-list";
    for (const cand of eoState.pickerCandidates) {
      const cid = cand.var_id || cand.id;
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = `eo-cand-item eo-bucket-${cand.bucket}`;
      const elStr = Number.isFinite(cand.elasticity) ? cand.elasticity.toExponential(1) : "—";
      btn.innerHTML = `<span class="mono font-bold">${cid}</span><span class="eo-bucket-pill">${cand.bucket}</span><span class="mono text-[10px]">e=${elStr}</span>`;
      btn.addEventListener("click", () => {
        if (cand.bucket === "singular") {
          eoState.pickerMessage = singularExplanation(eoState.pickerVarId, cand);
          renderDeltaCard();
          return;
        }
        executeSpecSwap(eoState.pickerVarId, cid);
      });
      list.appendChild(btn);
    }
    card.appendChild(list);
    return;
  }

  const sw = eoState.activeSwap;
  if (!sw) return;

  const grid = document.createElement("div");
  grid.className = "eo-delta-grid mono";
  const pinUnitUi = UnitRegistry.uiUnit(sw.pin_var_id, sw.unit);
  const unpinUnitUi = UnitRegistry.uiUnit(sw.unpin_var_id, sw.unpin_unit);
  grid.innerHTML = `
    <div class="eo-dg-hdr">Var</div><div class="eo-dg-hdr">Before</div><div class="eo-dg-hdr">After</div>
    <div title="${UnitRegistry.formatSiTooltip(sw.pin_var_id, sw.after.pin, sw.unit)}"><strong>${UnitRegistry.shortVarLabel(sw.pin_var_id)}</strong> (${pinUnitUi})</div>
    <div>${UnitRegistry.formatValue(sw.pin_var_id, sw.before.pin, sw.unit, { withUnit: false })}</div>
    <div class="font-bold text-blue-700">${UnitRegistry.formatValue(sw.pin_var_id, sw.after.pin, sw.unit, { withUnit: false })}</div>
    <div title="${UnitRegistry.formatSiTooltip(sw.unpin_var_id, sw.after.unpin, sw.unpin_unit)}"><strong>${UnitRegistry.shortVarLabel(sw.unpin_var_id)}</strong> (freed, ${unpinUnitUi})</div>
    <div>${UnitRegistry.formatValue(sw.unpin_var_id, sw.before.unpin, sw.unpin_unit, { withUnit: false })}</div>
    <div>${UnitRegistry.formatValue(sw.unpin_var_id, sw.after.unpin, sw.unpin_unit, { withUnit: false })}</div>
  `;
  card.appendChild(grid);

  const meta = document.createElement("div");
  meta.className = "eo-delta-meta mono";
  const resStr = Number.isFinite(sw.max_residual) ? sw.max_residual.toExponential(1) : "—";
  meta.textContent = `dof=${sw.dof} · pins=${sw.n_pins} · iter=${sw.iterations} · max_res=${resStr} · ${sw.converged ? "converged" : "diverged"}`;
  card.appendChild(meta);

  if (sw.bounds) {
    const bRow = document.createElement("div");
    bRow.className = "eo-bounds-box";
    const rTxt = UnitRegistry.formatRange(sw.pin_var_id, sw.bounds.lo, sw.bounds.hi, sw.unit);
    bRow.innerHTML = `<div class="text-[10.5px] font-semibold">Connected feasible range (from current point): <span class="mono">${rTxt}</span></div>
      <div class="flex items-center gap-1.5 text-[10px] mt-1">
        <span class="eo-reason-badge">lo: ${sw.bounds.lo_reason || "—"}</span>
        <span class="eo-reason-badge">hi: ${sw.bounds.hi_reason || "—"}</span>
        <span class="mono text-slate-500">${sw.bounds.solves || 0} solves</span>
      </div>`;

    if (!sw.locked && sw.bounds.hi > sw.bounds.lo) {
      const sl = document.createElement("input");
      sl.type = "range";
      sl.className = "console-slider w-full mt-1.5";
      sl.min = String(sw.bounds.lo);
      sl.max = String(sw.bounds.hi);
      sl.step = String((sw.bounds.hi - sw.bounds.lo) / 100);
      sl.value = String(sw.after.pin);
      sl.addEventListener("change", () => setActiveTargetSi(parseFloat(sl.value)));
      bRow.appendChild(sl);
    }

    if (sw.bounds.truncated && sw.bounds.continuation) {
      const more = document.createElement("button");
      more.type = "button";
      more.className = "eo-action-btn mt-1";
      more.textContent = "Probe further";
      more.addEventListener("click", () => {
        client.probeFurther({
          var_id: sw.pin_var_id,
          epoch: sw.epoch,
          continuation: sw.bounds.continuation,
          onChunk: (chunk) => {
            if (!eoState.activeSwap || eoState.activeSwap.epoch !== sw.epoch) return;
            eoState.activeSwap.bounds = {
              lo: chunk.lo, hi: chunk.hi, center: chunk.center,
              lo_reason: chunk.lo_reason || "", hi_reason: chunk.hi_reason || "",
              solves: (sw.bounds.solves || 0) + (chunk.solves || 0),
              truncated: !!chunk.truncated, continuation: chunk.continuation || null,
            };
            renderDeltaCard();
          },
        });
      });
      bRow.appendChild(more);
    }
    card.appendChild(bRow);
  } else if (sw.probing) {
    const p = document.createElement("div");
    p.className = "eo-delta-msg";
    p.textContent = "Probing connected feasible bounds…";
    card.appendChild(p);
  }

  if (!sw.locked) {
    const foot = document.createElement("div");
    foot.className = "flex justify-end gap-1.5 mt-1.5";
    const rst = document.createElement("button");
    rst.type = "button";
    rst.className = "eo-action-btn";
    rst.textContent = "Unpin / Reset";
    rst.addEventListener("click", clearActiveSwap);
    foot.appendChild(rst);
    card.appendChild(foot);
  }
}

// =========================================================================
// Pointer-Events Drag-and-Drop (6px threshold) + Click-to-Type + + Button
// =========================================================================
function bindDraggableVarCell(el, varId, unit, siVal, isPinned, onClickFallback) {
  el.dataset.eoVarId = varId;
  el.dataset.eoUnit = unit || "";
  el.style.touchAction = "none";
  let drag = null;
  let ghost = null;
  let hoveredStrip = null;

  const setStripHover = (target) => {
    if (hoveredStrip && hoveredStrip !== target) hoveredStrip.classList.remove("eo-drop-hover");
    hoveredStrip = target;
    if (hoveredStrip) hoveredStrip.classList.add("eo-drop-hover");
  };

  el.addEventListener("pointerdown", (e) => {
    if (e.button !== 0) return;
    if (e.target && e.target.closest && e.target.closest("button, input")) return;
    drag = { id: e.pointerId, x0: e.clientX, y0: e.clientY, active: false };
    try { el.setPointerCapture(e.pointerId); } catch (_) {}
  });

  el.addEventListener("pointermove", (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    const dist = Math.hypot(e.clientX - drag.x0, e.clientY - drag.y0);
    if (!drag.active && dist >= 6) {
      drag.active = true;
      ghost = document.createElement("div");
      ghost.className = "eo-drag-ghost";
      ghost.textContent = UnitRegistry.formatChip(varId, siVal, unit);
      document.body.appendChild(ghost);
    }
    if (ghost) {
      ghost.style.transform = `translate3d(${Math.round(e.clientX + 12)}px, ${Math.round(e.clientY + 12)}px, 0)`;
      const els = document.elementsFromPoint ? document.elementsFromPoint(e.clientX, e.clientY) : [];
      const strip = els.find((node) => node.id === "eo-custom-strip" || node.id === "eo-custom-strip-pfd") || null;
      setStripHover(strip);
    }
  });

  const finish = (e, cancelled) => {
    if (!drag || (e && e.pointerId !== drag.id)) return;
    const wasDrag = drag.active;
    if (wasDrag && !cancelled && hoveredStrip) {
      addWatchChip(varId);
    } else if (!wasDrag && !cancelled) {
      if (typeof onClickFallback === "function") onClickFallback();
    }
    if (ghost) { ghost.remove(); ghost = null; }
    setStripHover(null);
    drag = null;
  };
  el.addEventListener("pointerup", (e) => finish(e, false));
  el.addEventListener("pointercancel", (e) => finish(e, true));
}

// =========================================================================
// Unit Variable Table (Shared Scalar Grid + Pivoted 60-Stage T-402 Matrix)
// =========================================================================
function buildT402Sparkline(stages) {
  if (!stages.length) return "";
  const W = 180, H = 34, pad = 2;
  const temps = stages.map((s) => s.T_C);
  const xs = stages.map((s) => s.x_pct);
  const tMin = Math.min(...temps), tMax = Math.max(...temps);
  const xMin = Math.min(...xs), xMax = Math.max(...xs);
  const sx = (i) => (pad + (i / Math.max(1, stages.length - 1)) * (W - 2 * pad)).toFixed(1);
  const syT = (v) => (H - pad - ((v - tMin) / Math.max(1e-6, tMax - tMin)) * (H - 2 * pad)).toFixed(1);
  const syX = (v) => (H - pad - ((v - xMin) / Math.max(1e-6, xMax - xMin)) * (H - 2 * pad)).toFixed(1);
  const dT = stages.map((s, i) => `${i === 0 ? "M" : "L"}${sx(i)},${syT(s.T_C)}`).join(" ");
  const dX = stages.map((s, i) => `${i === 0 ? "M" : "L"}${sx(i)},${syX(s.x_pct)}`).join(" ");
  return `<svg class="eo-sparkline" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" aria-label="T-402 T and x_MeOH stage profile">
    <path d="${dT}" fill="none" stroke="#c2410c" stroke-width="1.4"/>
    <path d="${dX}" fill="none" stroke="#1d4ed8" stroke-width="1.4"/>
  </svg>`;
}

function renderUnitTable() {
  const panel = document.getElementById("eo-unit-table");
  if (!panel) return;
  if (!eoState.enabled || !eoState.tableOpen || !eoState.selectedUnit) {
    panel.classList.add("hidden");
    return;
  }
  panel.classList.remove("hidden");
  panel.innerHTML = "";

  const uid = eoState.selectedUnit;
  const mapInfo = UNIT_OWNER_MAP[uid] || {
    owners: [],
    streams: UNIT_OUTLET_STREAM[uid] ? [UNIT_OUTLET_STREAM[uid]] : [],
    hasStages: false,
  };

  const head = document.createElement("div");
  head.className = "eo-ut-head";
  const title = document.createElement("div");
  title.className = "flex items-center gap-2";
  title.innerHTML = `<span class="mono font-bold text-[11px]">${uid}</span><span class="text-[10px] text-slate-500">EO Variables</span>`;
  head.appendChild(title);

  const controls = document.createElement("div");
  controls.className = "flex items-center gap-1.5";
  if (mapInfo.hasStages) {
    const toggleBtn = document.createElement("button");
    toggleBtn.type = "button";
    toggleBtn.className = "pill-btn" + (eoState.showAllStages ? " active" : "");
    toggleBtn.textContent = eoState.showAllStages ? "Key Stages" : "All 60";
    toggleBtn.addEventListener("click", () => {
      eoState.showAllStages = !eoState.showAllStages;
      renderUnitTable();
    });
    controls.appendChild(toggleBtn);
  }
  const closeBtn = document.createElement("button");
  closeBtn.type = "button";
  closeBtn.className = "eo-chip-x";
  closeBtn.textContent = "×";
  closeBtn.title = "Collapse Unit Table";
  closeBtn.addEventListener("click", () => {
    eoState.tableOpen = false;
    renderUnitTable();
  });
  controls.appendChild(closeBtn);
  head.appendChild(controls);
  panel.appendChild(head);

  const body = document.createElement("div");
  body.className = "eo-ut-body";

  // 1) T-402 Pivoted 60-stage Matrix
  if (uid === "T-402" && eoState.varsById.has("t402.stage01.T")) {
    const stages = [];
    for (let i = 1; i <= 60; i++) {
      const p = String(i).padStart(2, "0");
      const vT = getVarMeta(`t402.stage${p}.T`);
      const vX = getVarMeta(`t402.stage${p}.x_meoh`);
      const vL = getVarMeta(`t402.stage${p}.L`);
      const vV = getVarMeta(`t402.stage${p}.V`);
      stages.push({
        n: i,
        p,
        vT,
        vX,
        vL,
        vV,
        T_C: UnitRegistry.toDisplay(vT.id, vT.value, vT.unit),
        x_pct: UnitRegistry.toDisplay(vX.id, vX.value, vX.unit),
      });
    }
    let sensStage = 1;
    let maxDt = -1;
    for (let i = 0; i < 59; i++) {
      const dt = Math.abs(stages[i + 1].T_C - stages[i].T_C);
      if (dt > maxDt) { maxDt = dt; sensStage = i + 1; }
    }

    const sparkWrap = document.createElement("div");
    sparkWrap.className = "eo-spark-wrap";
    sparkWrap.innerHTML = `${buildT402Sparkline(stages)}<span class="text-[9.5px] text-slate-500">Top: 1 (Cond) · <span style="color:#c2410c">T</span> / <span style="color:#1d4ed8">x_MeOH</span> · SENS=${sensStage}</span>`;
    body.appendChild(sparkWrap);

    const keySet = new Set([1, 10, 20, T402_FEED_STAGE, sensStage, 45, 55, 60]);
    const visible = eoState.showAllStages ? stages : stages.filter((s) => keySet.has(s.n));

    const tbl = document.createElement("table");
    tbl.className = "eo-ut-table";
    tbl.innerHTML = `<thead><tr><th>Stage</th><th>T (°C)</th><th>x_MeOH (mol%)</th><th>L (kmol/h)</th><th>V (kmol/h)</th></tr></thead>`;
    const tbody = document.createElement("tbody");

    for (const s of visible) {
      const tr = document.createElement("tr");
      tr.dataset.stage = String(s.n);
      const tdStg = document.createElement("td");
      tdStg.className = "mono font-semibold whitespace-nowrap";
      let stgLbl = String(s.n);
      if (s.n === 1) stgLbl = "1 (Cond)";
      else if (s.n === 60) stgLbl = "60 (Reb)";
      if (s.n === T402_FEED_STAGE) stgLbl += " FEED";
      if (s.n === sensStage) stgLbl += " SENS";
      tdStg.textContent = stgLbl;
      tr.appendChild(tdStg);

      [s.vT, s.vX, s.vL, s.vV].forEach((vm) => {
        const td = document.createElement("td");
        td.className = "eo-ut-cell mono";
        td.title = `Drag to EO Strip or click to Pin/Type · ${UnitRegistry.formatSiTooltip(vm.id, vm.value, vm.unit)}`;
        const valSpan = document.createElement("span");
        valSpan.textContent = UnitRegistry.formatValue(vm.id, vm.value, vm.unit, { withUnit: false });
        td.appendChild(valSpan);

        const plus = document.createElement("button");
        plus.type = "button";
        const inStrip = eoState.watchChips.some((c) => c.id === vm.id) || (eoState.activeSwap && eoState.activeSwap.pin_var_id === vm.id);
        plus.className = "eo-add-btn" + (inStrip ? " added" : "");
        plus.textContent = inStrip ? "✓" : "+";
        plus.setAttribute("aria-label", `Add ${vm.id} to EO Strip`);
        plus.addEventListener("click", (ev) => {
          ev.stopPropagation();
          if (inStrip) removeWatchChip(vm.id);
          else addWatchChip(vm.id);
        });
        td.appendChild(plus);

        bindDraggableVarCell(td, vm.id, vm.unit, vm.value, vm.pinned, () => {
          addWatchChip(vm.id);
          openPinPickerFor(vm.id);
        });
        tr.appendChild(td);
      });
      tbody.appendChild(tr);
    }
    tbl.appendChild(tbody);
    body.appendChild(tbl);
  }

  // 2) Scalar Grid (shared shell for all units)
  const ownerSet = new Set(mapInfo.owners);
  const streamSet = new Set(mapInfo.streams);
  const scalars = eoState.allVars.filter((v) => {
    if (/^t402\.stage/.test(v.id)) return false;
    return ownerSet.has(v.owner) || streamSet.has(v.owner);
  }).slice(0, 24);

  if (scalars.length) {
    const sLbl = document.createElement("div");
    sLbl.className = "eo-ut-subhdr";
    sLbl.textContent = uid === "T-402" ? "Scalars & Boundary Streams" : `Scalars & Streams (${scalars.length})`;
    body.appendChild(sLbl);

    const stbl = document.createElement("table");
    stbl.className = "eo-ut-table";
    stbl.innerHTML = `<thead><tr><th>Var</th><th>Value</th><th>Unit</th><th>Role</th><th></th></tr></thead>`;
    const stbody = document.createElement("tbody");
    for (const vm of scalars) {
      const tr = document.createElement("tr");
      const tdId = document.createElement("td");
      tdId.className = "mono";
      tdId.textContent = UnitRegistry.shortVarLabel(vm.id);
      tdId.title = vm.id;
      const tdVal = document.createElement("td");
      tdVal.className = "mono eo-ut-cell";
      tdVal.textContent = UnitRegistry.formatValue(vm.id, vm.value, vm.unit, { withUnit: false });
      tdVal.title = UnitRegistry.formatSiTooltip(vm.id, vm.value, vm.unit);
      bindDraggableVarCell(tdVal, vm.id, vm.unit, vm.value, vm.pinned, () => {
        addWatchChip(vm.id);
        openPinPickerFor(vm.id);
      });
      const tdUnit = document.createElement("td");
      tdUnit.className = "text-[10px] text-slate-500";
      tdUnit.textContent = UnitRegistry.uiUnit(vm.id, vm.unit);
      const tdRole = document.createElement("td");
      tdRole.innerHTML = `<span class="eo-role-pill ${vm.pinned ? "pinned" : "free"}">${vm.pinned ? "Pin" : "Free"}</span>`;
      const tdAct = document.createElement("td");
      const inStrip = eoState.watchChips.some((c) => c.id === vm.id) || (eoState.activeSwap && eoState.activeSwap.pin_var_id === vm.id);
      const plus = document.createElement("button");
      plus.type = "button";
      plus.className = "eo-add-btn" + (inStrip ? " added" : "");
      plus.textContent = inStrip ? "✓" : "+";
      plus.setAttribute("aria-label", `Add ${vm.id} to EO Strip`);
      plus.addEventListener("click", (ev) => {
        ev.stopPropagation();
        if (inStrip) removeWatchChip(vm.id);
        else addWatchChip(vm.id);
      });
      tdAct.appendChild(plus);
      tr.append(tdId, tdVal, tdUnit, tdRole, tdAct);
      stbody.appendChild(tr);
    }
    stbl.appendChild(stbody);
    body.appendChild(stbl);
  }
  panel.appendChild(body);
}

// =========================================================================
// Progressive In-Plot EO Preview Hook
// =========================================================================
function startProgressivePreview() {
  const b = bridge();
  if (!b || !eoState.enabled) return;
  const c = b.getCase();
  const st = b.getState();
  const is2D = !!(c.y && Number.isFinite(c.y.min) && Number.isFinite(c.y.max));
  const nx = is2D ? 5 : 15;
  const ny = is2D ? 5 : 0;
  const points = [];
  for (let j = 0; j <= ny; j++) {
    const yv = is2D ? c.y.min + (j / ny) * (c.y.max - c.y.min) : null;
    for (let i = 0; i <= nx; i++) {
      const xv = c.x.min + (i / nx) * (c.x.max - c.x.min);
      const params = paramsFor(c, xv, yv, st.sliceVal, null, null);
      points.push({ index: j * (nx + 1) + i, pins: wasmPinsFor(params, scenarioFor(c)), swap: null });
    }
  }
  const values = new Float32Array(points.length);
  values.fill(NaN);
  eoState.progressive = { active: true, solved: 0, total: points.length, nx, ny, values, done: false };
  window.__eoProgressiveState = eoState.progressive;
  b.renderLiveValues({ skipSchedulePoint: true });

  client.runProgressiveSweep({
    points,
    varId: "t402.stage45.x_meoh",
    chunkSize: 4,
    onChunk: ({ solved, total, done, chunk }) => {
      for (const item of chunk) {
        eoState.progressive.values[item.index] = item.ok ? item.value : NaN;
      }
      eoState.progressive.solved = solved;
      eoState.progressive.total = total;
      eoState.progressive.done = done;
      window.__eoProgressiveState = eoState.progressive;
      b.renderLiveValues({ skipSchedulePoint: true });
    },
  });
}

function stopProgressivePreview() {
  client.cancelSweep();
  eoState.progressive = { active: false, solved: 0, total: 0, values: null, done: true };
  window.__eoProgressiveState = null;
  bridge()?.renderLiveValues?.({ skipSchedulePoint: true });
}

// =========================================================================
// Toggle Advanced (EO) ON / OFF
// =========================================================================
async function setAdvancedMode(on) {
  eoState.enabled = !!on;
  document.body.classList.toggle("eo-advanced-on", eoState.enabled);
  const btn = document.getElementById("btn-advanced-eo");
  if (btn) {
    btn.classList.toggle("wb-btn-active", eoState.enabled);
    btn.setAttribute("aria-pressed", eoState.enabled ? "true" : "false");
  }
  if (eoState.enabled) {
    if (window.W15Onboarding?.isActive?.()) {
      window.W15Onboarding.finish?.({ startScenarioTour: false, skipReset: true, nextOwner: "eo" });
    }
    try {
      await ensureInitialized();
      updateScenarioLockedChip();
      renderAllStrips();
      if (eoState.selectedUnit) renderUnitTable();
      syncFreedSliderLock();
    } catch (err) {
      eoState.pickerMessage = "Failed to initialize EO kernel: " + String(err.message || err);
    }
  } else {
    stopProgressivePreview();
    eoState.activeSwap = null;
    eoState.watchChips = [];
    eoState.tableOpen = false;
    eoState.deltaOpen = false;
    eoState.staleSurrogate = false;
    eoState.pickerVarId = null;
    eoState.pickerCandidates = [];
    setActiveSwap(null);
    syncFreedSliderLock();
    try { await client.resetBase(); } catch (_) {}
    renderAllStrips();
    renderDeltaCard();
    renderUnitTable();
  }
  bridge()?.syncPfdOrientation?.();
  bridge()?.renderLiveValues?.({ skipSchedulePoint: true });
}

function wireControls() {
  const toggleBtn = document.getElementById("btn-advanced-eo");
  if (toggleBtn && !toggleBtn.dataset.eoBound) {
    toggleBtn.dataset.eoBound = "1";
    toggleBtn.addEventListener("click", () => {
      if (window.EOStudio && !document.body.classList.contains("eo-custom-launched")) {
        if (window.EOStudio.isOpen()) window.EOStudio.close();
        else window.EOStudio.open();
      } else {
        setAdvancedMode(!eoState.enabled);
      }
    });
  }

  // Plot-mode bar controls
  document.querySelectorAll("[data-eo-topo]").forEach((btn) => {
    btn.addEventListener("click", () => {
      eoState.topology = btn.dataset.eoTopo;
      document.querySelectorAll("[data-eo-topo]").forEach((b) => b.classList.toggle("active", b === btn));
    });
  });
  document.querySelectorAll("[data-eo-src]").forEach((btn) => {
    btn.addEventListener("click", () => {
      eoState.plotSource = btn.dataset.eoSrc;
      document.querySelectorAll("[data-eo-src]").forEach((b) => b.classList.toggle("active", b === btn));
      if (eoState.plotSource === "eo-preview") startProgressivePreview();
      else stopProgressivePreview();
    });
  });

  // Listen to PFD unit clicks to dock Unit Variable Table when Advanced (EO) is ON
  document.querySelectorAll("#pfd-pane .pfd-unit[data-unit]").forEach((el) => {
    el.addEventListener("click", () => {
      if (!eoState.enabled) return;
      eoState.selectedUnit = el.dataset.unit;
      eoState.tableOpen = true;
      ensureInitialized().then(() => {
        renderUnitTable();
        bridge()?.syncPfdOrientation?.();
      });
    });
  });

  // Detect mapped vs unmapped console slider edits for stale-watch honesty
  const checkStaleFor = (role) => {
    if (!eoState.enabled) return;
    const b = bridge();
    if (!b) return;
    const ax = b.getAxisSpec(role);
    if (ax && ax.key) refreshWatchFromMappedSlider(ax.key);
  };
  document.getElementById("x-slider")?.addEventListener("change", () => checkStaleFor("x"));
  document.getElementById("y-slider")?.addEventListener("change", () => checkStaleFor("y"));
  document.getElementById("slice-slider")?.addEventListener("change", () => checkStaleFor("slice"));

  renderAllStrips();
}

export const EOUnitTable = {
  setAdvancedMode,
  isEnabled: () => eoState.enabled,
  openUnit: async (uid) => {
    if (!eoState.enabled) await setAdvancedMode(true);
    await ensureInitialized();
    eoState.selectedUnit = uid;
    eoState.tableOpen = true;
    renderUnitTable();
    bridge()?.syncPfdOrientation?.();
  },
  addWatchChip,
  removeWatchChip,
  refreshStrips: renderAllStrips,
  syncFromStudio: ({ watchChips = [], activeSwap = null } = {}) => {
    eoState.enabled = true;
    eoState.watchChips = watchChips.map((id) => {
      const m = getVarMeta(id);
      return { id, unit: m.unit || "", value: m.value };
    });
    if (activeSwap) {
      eoState.activeSwap = {
        pin_var_id: activeSwap.pin_var_id,
        unpin_var_id: activeSwap.unpin_var_id,
        unit: activeSwap.unit || "",
        unpin_unit: activeSwap.unpin_unit || "",
        before: activeSwap.before || { pin: activeSwap.value, unpin: NaN },
        after: activeSwap.after || { pin: activeSwap.value, unpin: NaN },
        bounds: null,
        epoch: client.getEpoch(),
        iterations: activeSwap.iterations ?? 0,
        max_residual: activeSwap.max_residual ?? null,
        dof: 0,
        n_pins: 114,
        converged: !!activeSwap.converged,
        locked: false,
      };
    } else {
      eoState.activeSwap = null;
    }
    ensureInitialized().then(() => {
      renderAllStrips();
    }).catch(() => renderAllStrips());
  },
  pinVar: openPinPickerFor,
  executeSpecSwap,
  clearActiveSwap,
  startProgressivePreview,
  stopProgressivePreview,
  getState: () => eoState,
  onCaseChange: () => {
    if (!eoState.enabled) return;
    updateScenarioLockedChip();
    syncFreedSliderLock();
    eoState.staleSurrogate = false;
    stopProgressivePreview();
    renderAllStrips();
    renderDeltaCard();
  },
};

if (typeof window !== "undefined") {
  window.EOUnitTable = EOUnitTable;
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", wireControls, { once: true });
  } else {
    wireControls();
  }
}

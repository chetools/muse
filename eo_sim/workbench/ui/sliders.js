// Compute-aware sliders (Tier A live-drag vs Tier B preview-release) & 3-stop editor
import { clamp, fmt, cleanVarLabel } from "../data/formatters.js";
import { state } from "./state.js";

  function mountSlider(container, cfg, currentVal, roleInfo, isHeavy, onLivePoint, onCommit) {
    const dec = cfg.step < 0.05 ? 2 : (cfg.step < 1 ? 1 : 0);
    const pct = clamp((currentVal - cfg.min) / (cfg.max - cfg.min), 0, 1) * 100;
    const cleanName = cleanVarLabel(cfg.label);
    container.innerHTML = `
      <div class="fixed-row-top">
        <span class="var-name"><span class="role-badge ${roleInfo.cls}">${roleInfo.text}</span><span>${cleanName}</span></span>
        <span class="var-val-display">${fmt(currentVal, dec)}${cfg.unit ? " " + cfg.unit : ""}</span>
      </div>
      <div class="hover-track-wrap">
        <div class="track-tooltip"></div>
        <div class="hover-track-rail">
          <div class="hover-track-fill" style="width:${pct}%"></div>
          <div class="track-thumb" style="left:${pct}%"></div>
          <div class="track-ghost"></div>
        </div>
      </div>
      <input class="native-range" type="range" min="${cfg.min}" max="${cfg.max}" step="${cfg.step}" value="${currentVal}" aria-label="${cleanName}">
      <div class="slider-bounds">
        <span>${cfg.min}${cfg.unit ? " " + cfg.unit : ""}</span>
        <span class="tier-hint-tag">${isHeavy ? "drag preview · release to sweep" : "drag live"}</span>
        <span>${cfg.max}${cfg.unit ? " " + cfg.unit : ""}</span>
      </div>
    `;
    const wrap = container.querySelector(".hover-track-wrap");
    const rail = container.querySelector(".hover-track-rail");
    const fill = container.querySelector(".hover-track-fill");
    const thumb = container.querySelector(".track-thumb");
    const ghost = container.querySelector(".track-ghost");
    const tip = container.querySelector(".track-tooltip");
    const valDisp = container.querySelector(".var-val-display");
    let lastPreviewVal = currentVal;
    const native = container.querySelector(".native-range");
    const syncNative = (v) => { if (native && parseFloat(native.value) !== v) native.value = v; };
    if (native) {
      const applyNative = (commit) => {
        const v = clamp(parseFloat(native.value), cfg.min, cfg.max);
        if (!isFinite(v)) return;
        const f = (v - cfg.min) / (cfg.max - cfg.min);
        fill.style.width = `${f * 100}%`;
        thumb.style.left = `${f * 100}%`;
        valDisp.textContent = `${fmt(v, dec)}${cfg.unit ? " " + cfg.unit : ""}`;
        lastPreviewVal = v;
        onLivePoint(v);
        if (commit) onCommit(v);
      };
      native.addEventListener("input", () => applyNative(false));
      native.addEventListener("change", () => applyNative(true));
    }

    const calcFromEvent = (e) => {
      const rect = rail.getBoundingClientRect();
      const f = clamp((e.clientX - rect.left) / rect.width, 0, 1);
      const raw = cfg.min + f * (cfg.max - cfg.min);
      const snapped = clamp(Math.round(raw / cfg.step) * cfg.step, cfg.min, cfg.max);
      const snappedF = (snapped - cfg.min) / (cfg.max - cfg.min);
      return { snapped, snappedF };
    };

    let dragging = false;

    wrap.addEventListener("pointerdown", (e) => {
      if (e.button !== 0) return;
      dragging = true;
      try { wrap.setPointerCapture(e.pointerId); } catch (_) {}
      const { snapped, snappedF } = calcFromEvent(e);
      lastPreviewVal = snapped;
      if (isHeavy) {
        ghost.style.display = "block";
        ghost.style.left = `${snappedF * 100}%`;
        tip.style.display = "block";
        tip.style.left = `${clamp(snappedF * 100, 14, 86)}%`;
        tip.textContent = `Release → ${fmt(snapped, dec)}${cfg.unit ? " " + cfg.unit : ""}`;
      } else {
        fill.style.width = `${snappedF * 100}%`;
        thumb.style.left = `${snappedF * 100}%`;
        valDisp.textContent = `${fmt(snapped, dec)}${cfg.unit ? " " + cfg.unit : ""}`;
        syncNative(snapped); onLivePoint(snapped);
      }
    });

    wrap.addEventListener("pointermove", (e) => {
      const { snapped, snappedF } = calcFromEvent(e);
      if (dragging) {
        lastPreviewVal = snapped;
        if (isHeavy) {
          ghost.style.display = "block";
          ghost.style.left = `${snappedF * 100}%`;
          tip.style.display = "block";
          tip.style.left = `${clamp(snappedF * 100, 14, 86)}%`;
          tip.textContent = `Release → ${fmt(snapped, dec)}${cfg.unit ? " " + cfg.unit : ""}`;
        } else {
          fill.style.width = `${snappedF * 100}%`;
          thumb.style.left = `${snappedF * 100}%`;
          valDisp.textContent = `${fmt(snapped, dec)}${cfg.unit ? " " + cfg.unit : ""}`;
          syncNative(snapped); onLivePoint(snapped);
        }
      } else {
        ghost.style.display = "block";
        ghost.style.left = `${snappedF * 100}%`;
        tip.style.display = "block";
        tip.style.left = `${clamp(snappedF * 100, 14, 86)}%`;
        tip.textContent = `${fmt(snapped, dec)}${cfg.unit ? " " + cfg.unit : ""}`;
      }
    });

    wrap.addEventListener("pointerup", () => {
      if (!dragging) return;
      dragging = false;
      ghost.style.display = "none";
      tip.style.display = "none";
      syncNative(lastPreviewVal); onCommit(lastPreviewVal);
    });

    const cancelSliderDrag = () => {
      if (!dragging) return;
      dragging = false;
      ghost.style.display = "none";
      tip.style.display = "none";
    };
    wrap.addEventListener("pointercancel", cancelSliderDrag);
    wrap.addEventListener("lostpointercapture", cancelSliderDrag);

    wrap.addEventListener("pointerleave", () => {
      if (dragging) return;
      ghost.style.display = "none";
      tip.style.display = "none";
    });
  }

  function mountSegmentedThreeStop(container, cfg, stops, activeIdx, roleInfo, editKey, onSelectIdx, onUpdateStops, onToggleEdit) {
    const cleanName = cleanVarLabel(cfg.label);
    const keys = ["L", "M", "H"];
    const isEditing = !!state.editingStops[editKey];

    container.innerHTML = `
      <div class="fixed-row-top">
        <span class="var-name"><span class="role-badge ${roleInfo.cls}">${roleInfo.text}</span><span>${cleanName}</span></span>
        <span class="var-val-right">
          <span class="var-val-display">${cfg.fmtStop(stops[activeIdx])}</span>
          <button type="button" class="edit-stops-btn">${isEditing ? "Done" : "Edit"}</button>
        </span>
      </div>
      <div class="seg-group" role="group" aria-label="${cleanName}">
        ${stops.map((v, i) => `
          <button type="button" class="seg-btn ${i === activeIdx ? "active" : ""}" data-sidx="${i}">
            <span class="seg-k">${keys[i]}</span>
            <span class="seg-v">${cfg.fmtStop(v)}</span>
          </button>
        `).join("")}
      </div>
      ${isEditing ? `
        <div class="stops-editor">
          <div class="stops-editor-row">
            ${stops.map((v, i) => `
              <div class="stop-input-box">
                <label>${keys[i]} (${cfg.min}–${cfg.max})</label>
                <input type="number" step="${cfg.step}" min="${cfg.min}" max="${cfg.max}" value="${v}" data-eidx="${i}">
              </div>
            `).join("")}
          </div>
          <div class="stops-editor-actions">
            <span class="stops-err" data-serr></span>
            <span style="display:inline-flex;gap:6px;align-items:center">
              <button type="button" class="edit-stops-btn" data-reset-stops>Reset</button>
              <button type="button" class="btn sm active" data-apply-stops>Apply</button>
            </span>
          </div>
        </div>
      ` : ""}
    `;

    container.querySelectorAll(".seg-btn").forEach(btn => {
      btn.addEventListener("click", () => onSelectIdx(parseInt(btn.dataset.sidx, 10)));
    });
    container.querySelector(".edit-stops-btn").addEventListener("click", () => {
      state.editingStops[editKey] = !state.editingStops[editKey];
      if (onToggleEdit) onToggleEdit();
    });

    if (isEditing) {
      const inputs = Array.from(container.querySelectorAll("input[data-eidx]"));
      const errEl = container.querySelector("[data-serr]");
      // Blur fires before the Apply click lands, so the same edit
      // would commit twice (two heavy sweeps) without this guard:
      // each distinct stop triple commits at most once per mount.
      let committedKey = null;
      const tryCommit = () => {
        const vals = inputs.map(inp => parseFloat(inp.value));
        if (vals.some(v => !Number.isFinite(v))) { errEl.textContent = "Enter valid numbers"; return; }
        if (vals[0] < cfg.min || vals[2] > cfg.max || !(vals[0] < vals[1] && vals[1] < vals[2])) {
          errEl.textContent = `Require ${cfg.min} ≤ L < M < H ≤ ${cfg.max}`;
          return;
        }
        errEl.textContent = "";
        const key = vals.join("|");
        if (key === committedKey) return;
        committedKey = key;
        if (vals.some((v, idx) => Math.abs(v - stops[idx]) > 1e-9)) {
          onUpdateStops(vals);
        }
      };
      inputs.forEach(inp => {
        inp.addEventListener("keydown", e => { if (e.key === "Enter") { e.preventDefault(); tryCommit(); } });
        inp.addEventListener("blur", tryCommit);
      });
      container.querySelector("[data-apply-stops]").addEventListener("click", tryCommit);
      container.querySelector("[data-reset-stops]").addEventListener("click", () => onUpdateStops([...cfg.stops]));
    }
  }

export { mountSlider, mountSegmentedThreeStop };

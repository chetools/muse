// Pure 2D contour + constraint fence + crosshair canvas renderer
// (zero direct solver calls). Wave 5: strict 1:1 square inner box,
// Whisper Ice / Pure White / Delta Base palettes, slope-adaptive
// anti-crowding marching-squares contours, unshaded IOW/SOL
// iso-contours over the surface (HANDOFF_SPEC Section 5.3).
import { clamp, fmtTickVal } from "../data/formatters.js";
import { state } from "./state.js";
import {
  setupHiDpiCanvas, niceStep, cleanTicks, plotTokens, applyPlotCssVars,
  badgeStyle, cleanAxisTitle, squarePlotBox, resolvePaletteName,
  paletteColor, PLOT_PALETTES
} from "./plots-1d.js";

// Two-layer shared-lattice contour stepper (kept for the app banner
// and fixed-scale bookkeeping): minor step from the typical intra-cell
// span so matrix cells stay comparable on one lattice.
function chooseMatrixContourStep(grids, targetPerCell = 5) {
  const ranges = (grids || [])
    .flat()
    .map(g => (g && Number.isFinite(g.vMin) && Number.isFinite(g.vMax)) ? g.vMax - g.vMin : NaN)
    .filter(r => Number.isFinite(r) && r > 1e-12)
    .sort((a, b) => a - b);
  if (!ranges.length) return { minor: 1, major: 4, step: 1, refRange: 0 };
  const quantile = q => {
    const pos = q * (ranges.length - 1);
    const lo = Math.floor(pos), hi = Math.ceil(pos);
    return ranges[lo] + (ranges[hi] - ranges[lo]) * (pos - lo);
  };
  const refRange = ranges[ranges.length - 1] / ranges[0] > 3 ? quantile(0.25) : quantile(0.5);
  const minor = niceStep(refRange, targetPerCell);
  const major = minor * 2;
  return { minor, major, step: minor, refRange };
}

// S5-04 coupled conditioning model, mirrored in the three solver
// adapters (keep in sync): log10 kappa(J) and the fold boundary depend
// on BOTH tray_k and DF (plus P_col and feedWater) through a pinch
// ridge whose tray location moves with DF and a fold DF that shifts
// with tray position, so contours are genuinely 2D.
function coupledSolvLogK(tray_k, DF, feedWater, P_col, mode) {
  const tray = Math.min(60, Math.max(1, tray_k ?? 42));
  const df = DF ?? 0.8, fw = feedWater ?? 18, p = P_col ?? 1.5;
  const zMeoh = (100 - fw) / 100;
  const foldDF = zMeoh + 0.028 * Math.tanh((tray - 38) / 14) + 0.012 * (p - 1.5) - 0.0015 * (fw - 18);
  const dist = df - foldDF;
  const pinchTray = 30 + 55 * (df - 0.70) + 0.35 * (fw - 18) + 2.0 * (p - 1.5);
  const pinchAmp = 0.35 + 0.9 * Math.exp(-Math.pow(dist / 0.03, 2));
  let logK = 3.05 + 1.5 * (p - 1.5) + 0.13 * (fw - 18)
    + pinchAmp * Math.exp(-Math.pow((tray - pinchTray) / 9, 2))
    + 2.6 * Math.exp(-Math.pow(dist / 0.016, 2))
    + 0.45 * Math.exp(-Math.pow(dist / 0.045, 2))
    + 0.55 * ((tray - 42) / 30) * ((df - 0.80) / 0.08);
  let edge = 0;
  if (tray < 16) edge = 3.8 * Math.pow((16 - tray) / 15, 1.4);
  else if (tray > 52) edge = 2.6 * Math.pow((tray - 52) / 8, 1.3);
  const dfScale = 0.75 + 2.0 * Math.abs(df - zMeoh);
  if (mode === "B") logK += (edge > 0 ? edge * dfScale : 0.4 * dfScale);
  else logK += 0.35 * edge * dfScale;
  return { logK: Math.min(10.2, Math.max(2.8, logK)), foldDF, distToFold: dist, foldNear: Math.abs(dist) < 0.014 };
}

function rectsOverlap(a, b, pad = 2) {
  return a.x - pad < b.x + b.w && a.x + a.w + pad > b.x &&
         a.y - pad < b.y + b.h && a.y + a.h + pad > b.y;
}

function fitFont(ctx, text, maxW, basePx, weight = "bold", family = "sans-serif") {
  let px = basePx;
  ctx.font = weight + " " + px + "px " + family;
  while (px > 6 && ctx.measureText(text).width > maxW) {
    px -= 0.5;
    ctx.font = weight + " " + px + "px " + family;
  }
  return px;
}

// Bilinear resample of a nodal solver field onto the rendering grid
// (res = 52 normal, 36 compact per spec). Interpolation of solver
// output only; no new physics is evaluated here.
function resampleField(arr, nx, ny, res) {
  if (!arr || nx < 1 || ny < 1) return null;
  const out = new Float64Array((res + 1) * (res + 1));
  for (let j = 0; j <= res; j++) {
    const gy = (j / res) * ny;
    const j0 = Math.min(ny - 1, Math.floor(gy)), fj = gy - j0;
    for (let i = 0; i <= res; i++) {
      const gx = (i / res) * nx;
      const i0 = Math.min(nx - 1, Math.floor(gx)), fi = gx - i0;
      const a = arr[j0 * (nx + 1) + i0], b = arr[j0 * (nx + 1) + i0 + 1];
      const c = arr[(j0 + 1) * (nx + 1) + i0], d = arr[(j0 + 1) * (nx + 1) + i0 + 1];
      out[j * (res + 1) + i] = a * (1 - fi) * (1 - fj) + b * fi * (1 - fj) +
        c * (1 - fi) * fj + d * fi * fj;
    }
  }
  return out;
}

// Central-difference gradient magnitude field + its maximum.
function gradientMagnitude(arr, res) {
  const g = new Float64Array((res + 1) * (res + 1));
  let maxG = 0;
  const at = (i, j) => arr[clamp(j, 0, res) * (res + 1) + clamp(i, 0, res)];
  for (let j = 0; j <= res; j++) {
    for (let i = 0; i <= res; i++) {
      const dgx = (at(i + 1, j) - at(i - 1, j)) / 2;
      const dgy = (at(i, j + 1) - at(i, j - 1)) / 2;
      const m = Math.hypot(dgx, dgy);
      g[j * (res + 1) + i] = m;
      if (m > maxG) maxG = m;
    }
  }
  return { gMag: g, maxG };
}

// Constraint badge labels with proper Unicode subscripts.
function badgeLabel(label) {
  return String(label).replace(/H2O/g, "H\u2082O").replace(/CH4/g, "CH\u2084");
}

// Mode C structural view: BTF / occurrence-matrix conflict inset plus
// the 1D log10 kappa(J) vs tray k profile (light paper colours).
function drawModeCInset(octx, ox, oy, size, compact) {
  const T = {
    labelBg: "#ffffff", bad: "#dc2626", badBg: "rgba(254,226,226,0.9)",
    labelInkA: "#0f172a", labelInkB: "#475569", axis: "#94a3b8",
    bg: "#f8fafc", label: "#475569", warn: "#b45309", contourA: "#1d4ed8"
  };
  const tray = Math.min(59, Math.max(1, Math.round(state.values.tray_k || 42)));
  const pair = ["T-402.stage" + tray + ".T", "T-402.stage" + (tray + 1) + ".T"];
  const px = ox + 4, py = oy + 4, pw = size - 8, ph = size - 8;
  octx.fillStyle = T.labelBg;
  octx.fillRect(px, py, pw, ph);
  octx.strokeStyle = T.bad; octx.lineWidth = 1.2;
  octx.strokeRect(px, py, pw, ph);
  octx.textAlign = "left"; octx.textBaseline = "top";
  octx.fillStyle = T.bad;
  fitFont(octx, "BTF / M+ conflict", pw - 10, compact ? 9 : 11);
  octx.fillText("BTF / M+ conflict", px + 5, py + 4);
  octx.fillStyle = T.labelInkA;
  const pairLines = compact ? [pair[0], "vs " + pair[1]] : [pair[0] + " vs " + pair[1]];
  let ty = py + (compact ? 15 : 18);
  for (const line of pairLines) {
    fitFont(octx, line, pw - 10, compact ? 8 : 9.5, "bold", "monospace");
    octx.fillText(line, px + 5, ty);
    ty += compact ? 9.5 : 12;
  }
  octx.fillStyle = T.labelInkB;
  fitFont(octx, "DOF -2 \u00b7 det J = 0", pw - 10, compact ? 7.5 : 9, "normal");
  octx.fillText("DOF -2 \u00b7 det J = 0", px + 5, ty);
  ty += compact ? 10 : 13;
  const matW = Math.min(pw * 0.52, compact ? 58 : 84);
  const matH = Math.max(26, ph * 0.30);
  const mx = px + 6, my = ty + 2;
  const cols = 4, rows = 4, cwM = matW / cols, chM = matH / rows;
  const pattern = [[1,1,0,1],[1,1,1,0],[0,1,1,1],[1,0,1,1]];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const hl = c === 1 || c === 2;
      octx.fillStyle = hl ? T.badBg : T.bg;
      octx.fillRect(mx + c * cwM, my + r * chM, cwM - 1, chM - 1);
      octx.strokeStyle = hl ? T.bad : T.axis; octx.lineWidth = hl ? 1.1 : 0.6;
      octx.strokeRect(mx + c * cwM, my + r * chM, cwM - 1, chM - 1);
      if (pattern[r][c]) {
        octx.fillStyle = hl ? T.bad : T.label;
        octx.font = "bold " + Math.max(6, Math.min(9, chM - 2)) + "px monospace";
        octx.textAlign = "center"; octx.textBaseline = "middle";
        octx.fillText("\u00d7", mx + (c + 0.5) * cwM, my + (r + 0.5) * chM);
      }
    }
  }
  octx.fillStyle = T.bad;
  octx.textAlign = "left"; octx.textBaseline = "top";
  fitFont(octx, "M+ > 0", pw - matW - 16, compact ? 8.5 : 10.5);
  octx.fillText("M+ > 0", mx + matW + 6, my + 2);
  octx.fillStyle = T.labelInkB;
  fitFont(octx, "no matching", pw - matW - 16, compact ? 7.5 : 9, "normal");
  octx.fillText("no matching", mx + matW + 6, my + (compact ? 13 : 16));
  fitFont(octx, "exists", pw - matW - 16, compact ? 7.5 : 9, "normal");
  octx.fillText("exists", mx + matW + 6, my + (compact ? 22 : 27));
  const profY0 = my + matH + (compact ? 12 : 16);
  const profH = py + ph - profY0 - 5;
  if (profH > 18) {
    const gx = px + 6, gw = pw - 12;
    octx.fillStyle = T.labelInkB;
    fitFont(octx, "log10 \u03ba(J) vs tray k", gw, compact ? 7.5 : 9, "normal");
    octx.fillText("log10 \u03ba(J) vs tray k", gx, profY0 - (compact ? 10 : 13));
    const yLo = 2.8, yHi = 8.0;
    const X = k => gx + ((k - 1) / 59) * gw;
    const Y = v => profY0 + profH - ((Math.min(yHi, Math.max(yLo, v)) - yLo) / (yHi - yLo)) * profH;
    octx.strokeStyle = T.axis; octx.lineWidth = 0.8;
    octx.strokeRect(gx, profY0, gw, profH);
    octx.strokeStyle = T.warn; octx.setLineDash([3, 3]);
    octx.beginPath(); octx.moveTo(gx, Y(5)); octx.lineTo(gx + gw, Y(5)); octx.stroke();
    octx.strokeStyle = T.bad;
    octx.beginPath(); octx.moveTo(gx, Y(7)); octx.lineTo(gx + gw, Y(7)); octx.stroke();
    octx.setLineDash([]);
    octx.strokeStyle = T.contourA; octx.lineWidth = 1.4;
    octx.beginPath();
    for (let k = 1; k <= 60; k++) {
      const v = coupledSolvLogK(k, state.values.DF, state.values.feedWater, state.values.P_col, "B").logK;
      if (k === 1) octx.moveTo(X(k), Y(v)); else octx.lineTo(X(k), Y(v));
    }
    octx.stroke();
    octx.strokeStyle = T.bad; octx.lineWidth = 1.1; octx.setLineDash([3, 2]);
    for (const k of [tray, tray + 1]) {
      octx.beginPath(); octx.moveTo(X(k), profY0); octx.lineTo(X(k), profY0 + profH); octx.stroke();
    }
    octx.setLineDash([]);
  }
}

// Shared colorbar for S4 (horizontal) and S5 (vertical). Track 4
// wires one canvas per strip/matrix; opts: orientation, vMin, vMax,
// palette, fmt (value formatter), label.
function drawColorbar(canvas, opts = {}) {
  if (!canvas) return;
  const tok = plotTokens();
  const palette = resolvePaletteName(opts.palette);
  const vertical = opts.orientation === "vertical";
  const vMin = Number.isFinite(opts.vMin) ? opts.vMin : 0;
  const vMax = Number.isFinite(opts.vMax) && opts.vMax > vMin ? opts.vMax : vMin + 1;
  const fmt = typeof opts.fmt === "function" ? opts.fmt : (v => String(Math.round(v * 10) / 10));
  const { ctx, w, h } = setupHiDpiCanvas(canvas);
  ctx.clearRect(0, 0, w, h);
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, w, h);
  const pad = 4, labelH = vertical ? 0 : 14, labelW = vertical ? 34 : 0;
  const bx = pad, by = pad;
  const bw = Math.max(8, w - pad * 2 - labelW);
  const bh = Math.max(8, h - pad * 2 - labelH);
  const stops = PLOT_PALETTES[palette];
  const grad = vertical ? ctx.createLinearGradient(0, by + bh, 0, by)
    : ctx.createLinearGradient(bx, 0, bx + bw, 0);
  stops.forEach((c, i) => {
    grad.addColorStop(stops.length === 1 ? 0 : i / (stops.length - 1),
      "rgb(" + c[0] + "," + c[1] + "," + c[2] + ")");
  });
  ctx.fillStyle = grad;
  ctx.fillRect(bx, by, bw, bh);
  ctx.strokeStyle = tok.axis; ctx.lineWidth = 1;
  ctx.strokeRect(bx, by, bw, bh);
  ctx.font = "10px monospace"; ctx.fillStyle = tok.axisInk;
  const ticks = [vMin, (vMin + vMax) / 2, vMax];
  ticks.forEach((v, i) => {
    const t = i / 2;
    if (vertical) {
      ctx.textAlign = "left"; ctx.textBaseline = "middle";
      ctx.fillText(fmt(v), bx + bw + 4, by + bh - t * bh);
    } else {
      ctx.textAlign = i === 0 ? "left" : i === 2 ? "right" : "center";
      ctx.textBaseline = "top";
      ctx.fillText(fmt(v), bx + t * bw, by + bh + 2);
    }
  });
  canvas.dataset.palette = palette;
  canvas.dataset.colorbar = vertical ? "vertical" : "horizontal";
  if (opts.label) canvas.dataset.colorbarLabel = opts.label;
}

// Per-regime range summary for the S4 Regime Shift Summary card;
// Track 4 renders the returned rows.
function regimeShiftSummary(grids, outMeta) {
  return (grids || []).map((g, i) => ({
    index: i,
    vMin: g ? g.vMin : NaN,
    vMax: g ? g.vMax : NaN,
    mid: g && Number.isFinite(g.vMin) && Number.isFinite(g.vMax) ? (g.vMin + g.vMax) / 2 : NaN,
    label: outMeta ? outMeta.label : ""
  }));
}

function drawContourPlot(canvas, sc, outMeta, precomputedGrid, opts = {}) {
  const tok = plotTokens();
  applyPlotCssVars(canvas, tok);
  canvas.dataset.plotTheme = "light";
  const palette = resolvePaletteName(opts.palette);
  canvas.dataset.palette = palette;
  canvas._lastContour = { sc, outMeta, grid: precomputedGrid, opts };
  const compact = !!opts.compact;
  const showXTicks = opts.showXTicks !== undefined ? opts.showXTicks : true;
  const showYTicks = opts.showYTicks !== undefined ? opts.showYTicks : true;
  const modeC = !!(sc.isSolvability && state.solvMode === "C");
  canvas.dataset.showXTicks = showXTicks ? "1" : "0";
  canvas.dataset.showYTicks = showYTicks ? "1" : "0";

  const { ctx, w, h } = setupHiDpiCanvas(canvas);
  const padL = showYTicks ? 56 : 10;
  const padB = showXTicks ? 42 : 10;
  const box = squarePlotBox(w, h, padL, 8, 8, padB);
  const ox = box.ox, oy = box.oy, size = box.side;
  canvas._plotBox = { ox, oy, size };
  canvas.dataset.squareSide = String(Math.round(size));

  const grid = precomputedGrid;
  if (!grid) return;
  const { nx, ny, vals, fences, cVals } = grid;
  const vMin = opts.fixedScale ? opts.fixedScale.vMin : grid.vMin;
  const vMax = opts.fixedScale ? opts.fixedScale.vMax : grid.vMax;

  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  if (!canvas._offscreen) canvas._offscreen = document.createElement("canvas");
  const off = canvas._offscreen;
  off.width = Math.floor(w * dpr);
  off.height = Math.floor(h * dpr);
  const octx = off.getContext("2d");
  octx.setTransform(dpr, 0, 0, dpr, 0, 0);

  // Clean white paper surround and interior.
  octx.clearRect(0, 0, w, h);
  octx.fillStyle = "#ffffff";
  octx.fillRect(0, 0, w, h);
  octx.fillRect(ox, oy, size, size);

  const res = compact ? 36 : 52;
  const field = resampleField(vals, nx, ny, res);
  const xPx = i => ox + (i / res) * size;
  const yPx = j => oy + size - (j / res) * size;
  const interp = (a, b, lv) => (Math.abs(b - a) < 1e-9 ? 0.5 : clamp((lv - a) / (b - a), 0, 1));

  // Palette surface: cell colours from the resampled solver field.
  // rdbu is centred on the base value (opts.baseValue, else midrange).
  const baseValue = Number.isFinite(opts.baseValue) ? opts.baseValue
    : Number.isFinite(grid.baseValue) ? grid.baseValue : (vMin + vMax) / 2;
  const normT = v => {
    if (!(vMax > vMin)) return 0;
    if (palette === "rdbu") {
      const span = Math.max(Math.abs(vMax - baseValue), Math.abs(vMin - baseValue), 1e-12);
      return clamp(0.5 + 0.5 * ((v - baseValue) / span), 0, 1);
    }
    return clamp((v - vMin) / (vMax - vMin), 0, 1);
  };
  if (!modeC && field && Number.isFinite(vMin) && vMax > vMin) {
    const cw = size / res;
    for (let j = 0; j < res; j++) {
      for (let i = 0; i < res; i++) {
        const v = (field[j * (res + 1) + i] + field[j * (res + 1) + i + 1] +
          field[(j + 1) * (res + 1) + i] + field[(j + 1) * (res + 1) + i + 1]) / 4;
        if (!Number.isFinite(v)) continue;
        octx.fillStyle = paletteColor(palette, normT(v));
        octx.fillRect(ox + i * cw, oy + size - (j + 1) * cw, cw + 0.5, cw + 0.5);
      }
    }
  }

  // Marching-squares segments for one level; each segment carries its
  // cell indices so slope-adaptive styling can read the gradient.
  const fieldSegs = (arr, lv) => {
    const segs = [];
    if (!arr) return segs;
    for (let j = 0; j < res; j++) {
      for (let i = 0; i < res; i++) {
        const v0 = arr[j * (res + 1) + i];
        const v1 = arr[j * (res + 1) + i + 1];
        const v2 = arr[(j + 1) * (res + 1) + i + 1];
        const v3 = arr[(j + 1) * (res + 1) + i];
        const pts = [];
        if ((v0 < lv) !== (v1 < lv)) pts.push([xPx(i + interp(v0, v1, lv)), yPx(j)]);
        if ((v1 < lv) !== (v2 < lv)) pts.push([xPx(i + 1), yPx(j + interp(v1, v2, lv))]);
        if ((v2 < lv) !== (v3 < lv)) pts.push([xPx(i + interp(v3, v2, lv)), yPx(j + 1)]);
        if ((v3 < lv) !== (v0 < lv)) pts.push([xPx(i), yPx(j + interp(v0, v3, lv))]);
        if (pts.length >= 2) segs.push([pts[0][0], pts[0][1], pts[1][0], pts[1][1], i, j]);
        if (pts.length >= 4) segs.push([pts[2][0], pts[2][1], pts[3][0], pts[3][1], i, j]);
      }
    }
    return segs;
  };

  if (modeC) {
    drawModeCInset(octx, ox, oy, size, compact);
    canvas.dataset.regionIow = "0";
    canvas.dataset.regionSol = "0";
    canvas.dataset.contourLevels = "0";
    canvas.dataset.labeledContours = "0";
  } else if (Number.isFinite(vMin)) {
    const fx = clamp((state.values[sc.xVar.key] - sc.xVar.min) / (sc.xVar.max - sc.xVar.min), 0, 1);
    const fy = clamp((state.values[sc.yVar.key] - sc.yVar.min) / (sc.yVar.max - sc.yVar.min), 0, 1);
    const cx = ox + fx * size, cy = oy + (1 - fy) * size;
    const placedLabels = [{ x: cx - 18, y: cy - 18, w: 36, h: 36 }];

    const badgeTier = (label, idx) => {
      if (/Flood = 85/.test(label)) return { hFrac: 0.88, nudge: 14 };
      if (/Flood = 80|80% IOW/.test(label)) return { hFrac: 0.64, nudge: 0 };
      if (/H\u2082O|H2O/.test(label)) return { hFrac: 0.38, nudge: -14 };
      return { hFrac: [0.88, 0.64, 0.38, 0.52][idx % 4], nudge: idx % 2 ? -14 : 14 };
    };
    const placeBadge = (segs, label, pref, idx = 0) => {
      const fontPx = compact ? 10.5 : 11;
      octx.font = "600 " + fontPx + "px sans-serif";
      const tw = octx.measureText(label).width + 10;
      const th = compact ? 16 : 17;
      const tier = badgeTier(label, idx);
      const targetY = oy + (1 - tier.hFrac) * size;
      const byDist = segs
        .map(sg => ({ x: (sg[0] + sg[2]) / 2, y: (sg[1] + sg[3]) / 2 }))
        .sort((a, b) => Math.abs(a.y - targetY) - Math.abs(b.y - targetY));
      const candidates = [];
      for (const pt of byDist.slice(0, 24)) {
        for (const dx of [tier.nudge, 0, -tier.nudge, tier.nudge * 2, -tier.nudge * 2]) {
          for (const dy of [0, 18, -18, 36, -36]) candidates.push({ x: pt.x + dx, y: pt.y + dy });
        }
      }
      for (const cfx of [0.5, 0.3, 0.7, 0.18, 0.82]) {
        candidates.push({ x: ox + cfx * size + tier.nudge, y: targetY });
      }
      for (const c of candidates) {
        const bx = clamp(c.x, ox + tw / 2 + 3, Math.max(ox + tw / 2 + 3, ox + size - tw / 2 - 3));
        const by = clamp(c.y, oy + th / 2 + 3, Math.max(oy + th / 2 + 3, oy + size - th / 2 - 3));
        const rect = { x: bx - tw / 2, y: by - th / 2, w: tw, h: th };
        if (!placedLabels.some(p => rectsOverlap(rect, p))) {
          placedLabels.push(rect);
          return { ...rect, cx: bx, cy: by };
        }
      }
      let bx = pref === "right" ? ox + size - tw / 2 - 3 : ox + tw / 2 + 3;
      let by = clamp(targetY, oy + th / 2 + 3, oy + size - th / 2 - 3);
      let rect = { x: bx - tw / 2, y: by - th / 2, w: tw, h: th };
      while (placedLabels.some(p => rectsOverlap(rect, p)) && by + 18 < oy + size - th / 2) {
        by += 18;
        rect = { x: bx - tw / 2, y: by - th / 2, w: tw, h: th };
      }
      placedLabels.push(rect);
      return { ...rect, cx: bx, cy: by };
    };

    // Constraint iso-contours and badges. IOW amber dashed, SOL red
    // solid, drawn directly over the palette surface with no shaded
    // region underneath.
    const badges = [];
    let anyIow = false, anySol = false;
    const addBadge = (segs, label, isBad, idx) => {
      if (!segs.length) return;
      if (isBad) anySol = true; else anyIow = true;
      const bs = badgeStyle(tok, label, isBad ? "bad" : "warn");
      badges.push({
        segs, label, dashed: !isBad,
        color: isBad ? "#dc2626" : "#b45309",
        bg: bs.bg, fg: bs.fg,
        rect: size >= 95 ? placeBadge(segs, label, idx % 2 === 0 ? "left" : "right", idx) : null
      });
    };
    if (!sc.isSolvability && sc.constraints && sc.constraints.length > 0 && cVals) {
      sc.constraints.forEach((con, cIdx) => {
        if (!cVals[cIdx]) return;
        const cf = resampleField(cVals[cIdx], nx, ny, res);
        let label = badgeLabel(con.label);
        if (/Flood = 80/.test(label) && size < 320) label = "80% IOW";
        addBadge(fieldSegs(cf, 0), label, con.kind === "bad", cIdx);
      });
    } else if (sc.isSolvability && fences) {
      const capped = Float64Array.from(fences, f => Math.min(f, 2));
      const ff = resampleField(capped, nx, ny, res);
      addBadge(fieldSegs(ff, 1.5), "Fold", true, 0);
      addBadge(fieldSegs(ff, 0.5), "Ill-Cond", false, 1);
    } else if (fences) {
      const capped = Float64Array.from(fences, f => Math.min(f, 2));
      const ff = resampleField(capped, nx, ny, res);
      addBadge(fieldSegs(ff, 0.5), "IOW", false, 0);
      addBadge(fieldSegs(ff, 1.5), "SOL", true, 1);
    }
    canvas.dataset.regionIow = anyIow ? "1" : "0";
    canvas.dataset.regionSol = anySol ? "1" : "0";

    // Slope-adaptive anti-crowding contours (spec formulas verbatim).
    let rangeLo = vMin, rangeHi = vMax, localDelta = false;
    if (opts.fixedScale && Number.isFinite(grid.vMin) && Number.isFinite(grid.vMax) &&
        grid.vMax > grid.vMin + 1e-12 && vMax > vMin &&
        (grid.vMax - grid.vMin) < 0.08 * (vMax - vMin)) {
      rangeLo = grid.vMin; rangeHi = grid.vMax; localDelta = true;
    }
    canvas.dataset.localDelta = localDelta ? "1" : "";
    const nLevels = compact ? 7 : 10;
    const levels = [];
    if (field && rangeHi > rangeLo + 1e-12) {
      for (let k = 0; k < nLevels; k++) {
        const lv = rangeLo + ((k + 1) / (nLevels + 1)) * (rangeHi - rangeLo);
        const segs = fieldSegs(field, lv);
        if (segs.length) levels.push({ lv, segs, isMajor: k % 2 === 0 });
      }
    }
    const { gMag, maxG } = field ? gradientMagnitude(field, res) : { gMag: null, maxG: 0 };
    canvas.dataset.maxGradient = String(Math.round(maxG * 1000) / 1000);
    for (const { segs, isMajor } of levels) {
      for (const s of segs) {
        const g = gMag ? gMag[s[5] * (res + 1) + s[4]] : 0;
        const magNorm = maxG > 0 ? Math.min(1, g / (maxG * 0.72)) : 0;
        if (isMajor) {
          octx.lineWidth = Math.max(compact ? 0.55 : 0.72, (compact ? 1.1 : 1.38) - 0.62 * magNorm);
          octx.strokeStyle = "rgba(21,50,87," + Math.max(0.42, 0.90 - 0.44 * magNorm).toFixed(3) + ")";
        } else {
          octx.lineWidth = Math.max(0.28, (compact ? 0.65 : 0.88) - 0.58 * magNorm);
          octx.strokeStyle = "rgba(21,50,87," + Math.max(0.14, 0.46 - 0.32 * magNorm).toFixed(3) + ")";
        }
        octx.beginPath(); octx.moveTo(s[0], s[1]); octx.lineTo(s[2], s[3]); octx.stroke();
      }
    }
    canvas.dataset.contourLevels = String(levels.length);

    // Inline numeric labels on major contours (non-compact), white
    // halo, #153257 ink. Fall back to minor labels if fewer than two
    // majors could be placed.
    const labelledTxt = new Set();
    let labelledCount = 0;
    const placeContourLabel = ({ lv, segs }) => {
      const txt = sc.isSolvability ? lv.toFixed(1) : outMeta.cFmt(lv);
      if (labelledTxt.has(txt)) return false;
      octx.font = "600 11px monospace";
      const tw = octx.measureText(txt).width + 8;
      const th = 16;
      let chosen = null;
      for (const frac of [0.2, 0.35, 0.5, 0.65, 0.8]) {
        const s = segs[Math.floor((segs.length - 1) * frac)];
        const lx = clamp((s[0] + s[2]) / 2, ox + tw / 2 + 2,
          Math.max(ox + tw / 2 + 2, ox + size - tw / 2 - 2));
        const ly = clamp((s[1] + s[3]) / 2, oy + th / 2 + 2,
          Math.max(oy + th / 2 + 2, oy + size - th / 2 - 2));
        const rect = { x: lx - tw / 2, y: ly - th / 2, w: tw, h: th };
        if (!chosen) chosen = { rect, lx, ly };
        if (placedLabels.some(p => rectsOverlap(rect, p))) continue;
        chosen = { rect, lx, ly };
        break;
      }
      if (!chosen) return false;
      placedLabels.push(chosen.rect);
      octx.fillStyle = "rgba(255,255,255,0.92)";
      octx.fillRect(chosen.rect.x, chosen.rect.y, tw, th);
      octx.fillStyle = "#153257";
      octx.textAlign = "center"; octx.textBaseline = "middle";
      octx.fillText(txt, chosen.lx, chosen.ly + 0.5);
      labelledTxt.add(txt);
      labelledCount++;
      return true;
    };
    if (!compact) {
      for (const level of levels) if (level.isMajor) placeContourLabel(level);
      if (labelledCount < 2) {
        const minors = levels.filter(l => !l.isMajor);
        const order = minors.length > 2
          ? [minors[0], minors[minors.length - 1], ...minors.slice(1, -1)]
          : minors;
        for (const level of order) {
          if (labelledCount >= 2) break;
          placeContourLabel(level);
        }
      }
    }
    canvas.dataset.labeledContours = String(labelledCount);

    // Constraint lines + badges on top of contours.
    for (const b of badges) {
      octx.strokeStyle = b.color;
      octx.lineWidth = b.dashed ? 1.5 : 2.0;
      octx.setLineDash(b.dashed ? [4, 3] : []);
      octx.beginPath();
      for (const s of b.segs) { octx.moveTo(s[0], s[1]); octx.lineTo(s[2], s[3]); }
      octx.stroke();
      octx.setLineDash([]);
      if (b.rect) {
        octx.fillStyle = b.bg;
        octx.fillRect(b.rect.x, b.rect.y, b.rect.w, b.rect.h);
        octx.strokeStyle = b.color; octx.lineWidth = 0.9;
        octx.strokeRect(b.rect.x, b.rect.y, b.rect.w, b.rect.h);
        octx.fillStyle = b.fg || b.color;
        octx.font = compact ? "600 10.5px sans-serif" : "600 11px sans-serif";
        octx.textAlign = "center"; octx.textBaseline = "middle";
        octx.fillText(b.label, b.rect.cx, b.rect.cy + 0.5);
      }
    }

    if (!(vMax > vMin + 1e-6)) {
      const txt = "flat \u00b7 " + (sc.isSolvability ? vMin.toFixed(1) : outMeta.cFmt(vMin));
      octx.font = "600 11px monospace";
      const tw = octx.measureText(txt).width + 10;
      octx.fillStyle = tok.majPillBg;
      octx.fillRect(ox + size - tw - 6, oy + 6, tw, 17);
      octx.strokeStyle = tok.majPillBd; octx.lineWidth = 0.8;
      octx.strokeRect(ox + size - tw - 6, oy + 6, tw, 17);
      octx.fillStyle = tok.majPillFg;
      octx.textAlign = "center"; octx.textBaseline = "middle";
      octx.fillText(txt, ox + size - tw / 2 - 6, oy + 15);
      canvas.dataset.flatField = txt;
    } else canvas.dataset.flatField = "";
    canvas.dataset.badgeRects = JSON.stringify(badges.filter(b => b.rect).map(b => ({
      label: b.label, x: Math.round(b.rect.x), y: Math.round(b.rect.y),
      w: Math.round(b.rect.w), h: Math.round(b.rect.h) })));
    canvas.dataset.opDot = JSON.stringify({ x: Math.round(cx), y: Math.round(cy) });
    if (localDelta) {
      const txt = "(local \u0394)";
      octx.font = "bold 8px sans-serif";
      const tw = octx.measureText(txt).width + 6;
      octx.fillStyle = "rgba(255,255,255,0.92)";
      octx.fillRect(ox + 3, oy + 3, tw, 12);
      octx.fillStyle = "#153257";
      octx.textAlign = "left"; octx.textBaseline = "middle";
      octx.fillText(txt, ox + 6, oy + 9.5);
    }
  }

  // Square frame; deduplicated outer axes: x ticks/title only when
  // showXTicks (bottom row), y ticks/title only when showYTicks
  // (left column). Callers already pass those flags per S4/S5 cell.
  octx.strokeStyle = tok.axis; octx.lineWidth = 1;
  octx.strokeRect(ox, oy, size, size);
  const nTicks = compact ? 3 : 4;
  octx.strokeStyle = tok.axis; octx.lineWidth = 1;
  if (showXTicks) {
    octx.font = "11px monospace"; octx.fillStyle = tok.axisInk;
    octx.textBaseline = "top";
    const { vals: tickVals, step: tickStep } = cleanTicks(sc.xVar.min, sc.xVar.max, nTicks);
    for (const val of tickVals) {
      const frac = (val - sc.xVar.min) / (sc.xVar.max - sc.xVar.min);
      const tx = ox + frac * size;
      octx.beginPath(); octx.moveTo(tx, oy + size); octx.lineTo(tx, oy + size + 3.5); octx.stroke();
      octx.textAlign = frac <= 0.01 ? "left" : (frac >= 0.99 ? "right" : "center");
      octx.fillText(fmtTickVal(val, tickStep), tx, oy + size + 5);
    }
    octx.font = "600 12px sans-serif";
    octx.fillStyle = tok.titleInk;
    octx.textAlign = "center"; octx.textBaseline = "top";
    octx.fillText(cleanAxisTitle(sc.xVar), ox + size / 2, oy + size + 21);
  }
  canvas.dataset.xAxisTitle = cleanAxisTitle(sc.xVar);
  if (showYTicks && sc.yVar) {
    octx.font = "11px monospace"; octx.fillStyle = tok.axisInk;
    octx.textAlign = "right"; octx.textBaseline = "middle";
    const { vals: tickVals, step: tickStep } = cleanTicks(sc.yVar.min, sc.yVar.max, nTicks);
    for (const val of tickVals) {
      const frac = (val - sc.yVar.min) / (sc.yVar.max - sc.yVar.min);
      const ty = oy + (1 - frac) * size;
      octx.beginPath(); octx.moveTo(ox, ty); octx.lineTo(ox - 3.5, ty); octx.stroke();
      octx.fillText(fmtTickVal(val, tickStep), ox - 5, ty);
    }
    octx.font = "600 12px sans-serif";
    octx.fillStyle = tok.titleInk;
    octx.save();
    octx.translate(Math.max(8, ox - 44), oy + size / 2);
    octx.rotate(-Math.PI / 2);
    octx.textAlign = "center"; octx.textBaseline = "middle";
    octx.fillText(cleanAxisTitle(sc.yVar), 0, 0);
    octx.restore();
    canvas.dataset.yAxisTitle = cleanAxisTitle(sc.yVar);
  } else {
    canvas.dataset.yAxisTitle = sc.yVar ? cleanAxisTitle(sc.yVar) : "";
  }

  drawCrosshairOverlay(canvas, sc, compact);
}

function drawCrosshairOverlay(canvas, sc, compact = false) {
  if (!canvas || !canvas._offscreen || !canvas._plotBox) return;
  const tokNow = plotTokens();
  // Current palette comes from live state (wb:palette updates it
  // before redraw), never from the stale opts captured when the
  // offscreen bitmap was first drawn.
  const paletteNow = resolvePaletteName();
  if (canvas._lastContour && canvas.dataset.palette !== paletteNow) {
    const last = canvas._lastContour;
    drawContourPlot(canvas, last.sc, last.outMeta, last.grid,
      { ...last.opts, palette: paletteNow });
    return;
  }
  const { ctx, w, h } = setupHiDpiCanvas(canvas);
  ctx.clearRect(0, 0, w, h);
  ctx.drawImage(canvas._offscreen, 0, 0, w, h);
  const { ox, oy, size } = canvas._plotBox;
  const fxOf = (v, varDef) => clamp((v - varDef.min) / (varDef.max - varDef.min), 0, 1);

  // Base ghost circle.
  if (sc.xVar.base !== undefined && sc.yVar && sc.yVar.base !== undefined) {
    const bx = ox + fxOf(sc.xVar.base, sc.xVar) * size;
    const by = oy + (1 - fxOf(sc.yVar.base, sc.yVar)) * size;
    ctx.beginPath(); ctx.arc(bx, by, compact ? 3.5 : 4.5, 0, Math.PI * 2);
    ctx.fillStyle = "#ffffff"; ctx.fill();
    ctx.lineWidth = 1.6; ctx.strokeStyle = "#475569"; ctx.stroke();
    canvas.dataset.baseMarker = "ghost";
  }

  // Live crosshair point: blue dot with white ring, dashed guides.
  const fx = fxOf(state.values[sc.xVar.key], sc.xVar);
  const fy = fxOf(state.values[sc.yVar.key], sc.yVar);
  const cx = ox + fx * size;
  const cy = oy + (1 - fy) * size;
  ctx.strokeStyle = tokNow.crosshair; ctx.lineWidth = 1; ctx.setLineDash([4, 3]);
  ctx.beginPath();
  ctx.moveTo(cx, oy); ctx.lineTo(cx, oy + size);
  ctx.moveTo(ox, cy); ctx.lineTo(ox + size, cy);
  ctx.stroke(); ctx.setLineDash([]);
  ctx.beginPath();
  ctx.arc(cx, cy, compact ? 4 : 5, 0, Math.PI * 2);
  ctx.fillStyle = "#1d4ed8"; ctx.fill();
  ctx.lineWidth = 2; ctx.strokeStyle = "#ffffff"; ctx.stroke();
}

export { drawContourPlot, drawCrosshairOverlay, chooseMatrixContourStep, drawColorbar, regimeShiftSummary };

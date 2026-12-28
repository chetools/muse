// Pure 2D contour + constraint fence + crosshair canvas renderer (zero direct solver calls)
import { clamp, fmtTickVal } from "../data/formatters.js";
import { state } from "./state.js";
import { setupHiDpiCanvas, niceStep, cleanTicks, plotTokens, applyPlotCssVars, badgeStyle, cleanAxisTitle } from "./plots-1d.js";
import { plotTheme } from "./theme.js";

// Two-layer shared-lattice contour stepper: choose the minor step from
// the typical intra-cell span (median, or 25th percentile when cell
// ranges vary by more than 3x) so every matrix cell shows 4-6+
// contours on one comparable lattice k * minor. Major lines (bold,
// labelled) sit every 2 minors, so a standard plot shows 2-4 labelled
// majors and majors stay on round 1-2-5 values (minor 1/2/5 -> major
// 2/4/10). Cells where fewer than 2 majors cross fall back to
// labelling minor contours (see drawContourPlot).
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
  ctx.font = `${weight} ${px}px ${family}`;
  while (px > 6 && ctx.measureText(text).width > maxW) {
    px -= 0.5;
    ctx.font = `${weight} ${px}px ${family}`;
  }
  return px;
}

// ---- IOW / SOL region fills ----
// Deep Graphite (Control Room HMI): constraint regions are clean
// veil/tint fills painted on the canvas (see drawContourPlot) with
// ZERO diagonal cross-hatching. Any legacy SVG hatch overlay is
// cleared here so a theme redraw can never resurrect it.
function setHatchOverlay(canvas, w, h, iowD, solD, tok) {
  const parent = canvas.parentElement;
  const svg = parent && parent.querySelector(":scope > svg.contour-hatch-overlay");
  if (svg) svg.innerHTML = "";
  canvas.dataset.hatchIow = "0";
  canvas.dataset.hatchSol = "0";
  canvas.dataset.regionIow = iowD ? "1" : "0";
  canvas.dataset.regionSol = solD ? "1" : "0";
}

// Marching-squares filled-region path: polygon of the part of each
// grid cell where the nodal field exceeds thr, with linearly
// interpolated edge crossings. Adjacent cells share crossings, so the
// union boundary is a smooth polyline through the field, not steps.
function regionPath(arr, nx, ny, xPx, yPx, thr) {
  let d = "";
  const corner = (i, j) => [arr[j * (nx + 1) + i], xPx(i), yPx(j)];
  for (let j = 0; j < ny; j++) {
    for (let i = 0; i < nx; i++) {
      const cs = [corner(i, j), corner(i + 1, j), corner(i + 1, j + 1), corner(i, j + 1)];
      const poly = [];
      for (let e = 0; e < 4; e++) {
        const a = cs[e], b = cs[(e + 1) % 4];
        if (a[0] > thr) poly.push([a[1], a[2]]);
        if ((a[0] > thr) !== (b[0] > thr)) {
          const t = clamp((thr - a[0]) / (b[0] - a[0]), 0, 1);
          poly.push([a[1] + t * (b[1] - a[1]), a[2] + t * (b[2] - a[2])]);
        }
      }
      if (poly.length >= 3) {
        d += "M" + poly.map(p => p[0].toFixed(1) + "," + p[1].toFixed(1)).join("L") + "Z";
      }
    }
  }
  return d;
}

// Constraint badge labels with proper Unicode subscripts.
function badgeLabel(label) {
  return String(label).replace(/H2O/g, "H\u2082O").replace(/CH4/g, "CH\u2084");
}

// Mode C structural view: BTF / occurrence-matrix M+ conflict inset
// plus the 1D log10 kappa(J) vs tray k profile, naming the exact
// conflicting pair, instead of a blank hatched box.
function drawModeCInset(octx, T, ox, oy, size, compact) {
  const tray = Math.min(59, Math.max(1, Math.round(state.values.tray_k || 42)));
  const pair = [`T-402.stage${tray}.T`, `T-402.stage${tray + 1}.T`];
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
  const pairLines = compact ? [pair[0], `vs ${pair[1]}`] : [`${pair[0]} vs ${pair[1]}`];
  let ty = py + (compact ? 15 : 18);
  for (const line of pairLines) {
    fitFont(octx, line, pw - 10, compact ? 8 : 9.5, "bold", "monospace");
    octx.fillText(line, px + 5, ty);
    ty += compact ? 9.5 : 12;
  }
  octx.fillStyle = T.labelInkB;
  fitFont(octx, "DOF -2 · det J = 0", pw - 10, compact ? 7.5 : 9, "normal");
  octx.fillText("DOF -2 · det J = 0", px + 5, ty);
  ty += compact ? 10 : 13;

  // Occurrence matrix: X = variable occurs in equation; the two
  // highlighted columns are the over-specified adjacent tray temps.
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
        octx.font = `bold ${Math.max(6, Math.min(9, chM - 2))}px monospace`;
        octx.textAlign = "center"; octx.textBaseline = "middle";
        octx.fillText("×", mx + (c + 0.5) * cwM, my + (r + 0.5) * chM);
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

  // 1D profile: log10 kappa(J) vs tray k at the current D/F.
  const profY0 = my + matH + (compact ? 12 : 16);
  const profH = py + ph - profY0 - 5;
  if (profH > 18) {
    const gx = px + 6, gw = pw - 12;
    octx.fillStyle = T.labelInkB;
    fitFont(octx, "log10 κ(J) vs tray k", gw, compact ? 7.5 : 9, "normal");
    octx.fillText("log10 κ(J) vs tray k", gx, profY0 - (compact ? 10 : 13));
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

function drawContourPlot(canvas, sc, outMeta, precomputedGrid, opts = {}) {
  const T = plotTheme();
  const tok = plotTokens();
  applyPlotCssVars(canvas, tok);
  canvas.dataset.plotTheme = tok.dark ? "dark" : "light";
  // Remember the last full draw so a theme toggle (which only asks
  // for a crosshair redraw) can repaint the offscreen in the new
  // theme instead of leaving a stale Light/Dark background.
  canvas._lastContour = { sc, outMeta, grid: precomputedGrid, opts };
  const compact = !!opts.compact;
  const showXTicks = opts.showXTicks !== undefined ? opts.showXTicks : true;
  const showYTicks = opts.showYTicks !== undefined ? opts.showYTicks : true;
  const modeC = !!(sc.isSolvability && state.solvMode === "C");

  const { ctx, w, h } = setupHiDpiCanvas(canvas);
  const padL = showYTicks ? 56 : 10;
  // >=38px bottom padding: 11px x-ticks + 12px x-axis title with
  // units never clip at 100% zoom.
  const padB = showXTicks ? 42 : 26;
  const padR = 8, padT = 8;

  const availW = Math.max(55, w - padL - padR);
  const availH = Math.max(55, h - padT - padB);
  const size = Math.min(availW, availH);
  const ox = Math.floor(padL + (availW - size) / 2);
  const oy = Math.floor(padT + (availH - size) / 2);
  canvas._plotBox = { ox, oy, size };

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

  octx.clearRect(0, 0, w, h);
  // Deep Graphite: --bg-plot #141B24 surround, clean elevated
  // feasible window #1A242F (+5% teal tint, zero hatching). SOL/IOW
  // veils are painted over the feasible fill below.
  octx.fillStyle = tok.bg;
  octx.fillRect(0, 0, w, h);
  octx.fillStyle = tok.feasible;
  octx.fillRect(ox, oy, size, size);
  octx.fillStyle = tok.feasibleTint;
  octx.fillRect(ox, oy, size, size);

  octx.strokeStyle = tok.grid; octx.lineWidth = 1;
  for (let k = 1; k < 4; k++) {
    const d = (k / 4) * size;
    octx.beginPath();
    octx.moveTo(ox + d, oy); octx.lineTo(ox + d, oy + size);
    octx.moveTo(ox, oy + d); octx.lineTo(ox + size, oy + d);
    octx.stroke();
  }

  const xPx = i => ox + (i / nx) * size;
  const yPx = j => oy + size - (j / ny) * size;
  const interp = (a, b, lv) => (Math.abs(b - a) < 1e-9 ? 0.5 : clamp((lv - a) / (b - a), 0, 1));

  // Prefer the continuous constraint fields (boundary matches the
  // badge line); fall back to the fence field (thr 0.5 / 1.5).
  if (modeC) {
    setHatchOverlay(canvas, w, h, "", "", tok);
  } else {
    // IOW/SOL regions as smooth marching-squares polygons filled
    // with clean veil/tint (Flood: #0C1016 veil + 9% #DC4C56;
    // H2O: veil + 8% #7AA8E8; IOW: rgba(229,168,59,0.10)).
    // Zero diagonal cross-hatching in either theme.
    let iowD = "", solD = "";
    const fills = [];
    if (!sc.isSolvability && sc.constraints && sc.constraints.length && cVals && cVals.length) {
      sc.constraints.forEach((con, cIdx) => {
        if (!cVals[cIdx]) return;
        const d = regionPath(cVals[cIdx], nx, ny, xPx, yPx, 0);
        if (!d) return;
        const bs = badgeStyle(tok, con.label, con.kind);
        fills.push({ d, fill: bs.fill, veil: con.kind === "bad" });
        if (con.kind === "bad") solD += d; else iowD += d;
      });
    } else if (fences) {
      const capped = Float64Array.from(fences, f => Math.min(f, 2));
      iowD = regionPath(capped, nx, ny, xPx, yPx, 0.5);
      solD = regionPath(capped, nx, ny, xPx, yPx, 1.5);
      if (iowD) fills.push({ d: iowD, fill: tok.iowFill, veil: false });
      if (solD) fills.push({ d: solD, fill: tok.solFill, veil: true });
    }
    // IOW tint first, then SOL veil+tint on top.
    for (const f of [...fills.filter(f => !f.veil), ...fills.filter(f => f.veil)]) {
      const path = new Path2D(f.d);
      if (f.veil) { octx.fillStyle = tok.solVeil; octx.fill(path); }
      octx.fillStyle = f.fill; octx.fill(path);
    }
    setHatchOverlay(canvas, w, h, iowD, solD, tok);
  }

  // Marching-squares segments for one level of a nodal field.
  const fieldSegs = (arr, lv) => {
    const segs = [];
    for (let j = 0; j < ny; j++) {
      for (let i = 0; i < nx; i++) {
        const v0 = arr[j * (nx + 1) + i];
        const v1 = arr[j * (nx + 1) + i + 1];
        const v2 = arr[(j + 1) * (nx + 1) + i + 1];
        const v3 = arr[(j + 1) * (nx + 1) + i];
        const pts = [];
        if ((v0 < lv) !== (v1 < lv)) pts.push([xPx(i + interp(v0, v1, lv)), yPx(j)]);
        if ((v1 < lv) !== (v2 < lv)) pts.push([xPx(i + 1), yPx(j + interp(v1, v2, lv))]);
        if ((v2 < lv) !== (v3 < lv)) pts.push([xPx(i + interp(v3, v2, lv)), yPx(j + 1)]);
        if ((v3 < lv) !== (v0 < lv)) pts.push([xPx(i), yPx(j + interp(v0, v3, lv))]);
        if (pts.length >= 2) segs.push([pts[0][0], pts[0][1], pts[1][0], pts[1][1]]);
      }
    }
    return segs;
  };
  const fenceEdgeSegs = (targetLvl) => {
    const segs = [];
    for (let j = 0; j < ny; j++) {
      for (let i = 0; i < nx; i++) {
        const f0 = fences[j * (nx + 1) + i] >= targetLvl ? 1 : 0;
        const f1 = fences[j * (nx + 1) + i + 1] >= targetLvl ? 1 : 0;
        const f2 = fences[(j + 1) * (nx + 1) + i + 1] >= targetLvl ? 1 : 0;
        const f3 = fences[(j + 1) * (nx + 1) + i] >= targetLvl ? 1 : 0;
        const pts = [];
        if (f0 !== f1) pts.push([xPx(i + 0.5), yPx(j)]);
        if (f1 !== f2) pts.push([xPx(i + 1), yPx(j + 0.5)]);
        if (f2 !== f3) pts.push([xPx(i + 0.5), yPx(j + 1)]);
        if (f3 !== f0) pts.push([xPx(i), yPx(j + 0.5)]);
        if (pts.length >= 2) segs.push([pts[0][0], pts[0][1], pts[1][0], pts[1][1]]);
      }
    }
    return segs;
  };

  if (modeC) {
    drawModeCInset(octx, T, ox, oy, size, compact);
  } else if (Number.isFinite(vMin)) { // flat fields still get constraint lines/badges
    // Collision-aware labels: seed placed rects with the crosshair
    // exclusion zone, then constraint badges, before contour labels.
    const fx = clamp((state.values[sc.xVar.key] - sc.xVar.min) / (sc.xVar.max - sc.xVar.min), 0, 1);
    const fy = clamp((state.values[sc.yVar.key] - sc.yVar.min) / (sc.yVar.max - sc.yVar.min), 0, 1);
    const cx = ox + fx * size, cy = oy + (1 - fy) * size;
    const placedLabels = [{ x: cx - 18, y: cy - 18, w: 36, h: 36 }]; // +/-18px op-dot buffer

    // 3-tier vertical stagger for clustered constraint badges:
    // Flood = 85% near 88% height (nudged right), Flood = 80% near
    // 64%, H2O = 0.100 wt% near 38% (nudged left); other constraints
    // take the same tiers in order. Badges sit on their own line
    // (nearest segment to the tier height) and must clear every
    // placed label plus the +/-18px operating-point buffer.
    const badgeTier = (label, idx) => {
      if (/Flood = 85/.test(label)) return { hFrac: 0.88, nudge: 14 };
      if (/Flood = 80|80% IOW/.test(label)) return { hFrac: 0.64, nudge: 0 };
      if (/H\u2082O|H2O/.test(label)) return { hFrac: 0.38, nudge: -14 };
      return { hFrac: [0.88, 0.64, 0.38, 0.52][idx % 4], nudge: idx % 2 ? -14 : 14 };
    };
    const placeBadge = (segs, label, pref, idx = 0) => {
      const fontPx = compact ? 10.5 : 11;
      octx.font = `600 ${fontPx}px sans-serif`;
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
          for (const dy of [0, 18, -18, 36, -36]) {
            candidates.push({ x: pt.x + dx, y: pt.y + dy });
          }
        }
      }
      // Tier-height anchors as a fallback if the line is far away.
      for (const fx of [0.5, 0.3, 0.7, 0.18, 0.82]) {
        candidates.push({ x: ox + fx * size + tier.nudge, y: targetY });
      }
      for (const c of candidates) {
        const bx = clamp(c.x, ox + tw / 2 + 3,
          Math.max(ox + tw / 2 + 3, ox + size - tw / 2 - 3));
        const by = clamp(c.y, oy + th / 2 + 3,
          Math.max(oy + th / 2 + 3, oy + size - th / 2 - 3));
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

    // Precompute constraint / fence badges so contour labels avoid them.
    const badges = [];
    if (!sc.isSolvability && sc.constraints && sc.constraints.length > 0) {
      sc.constraints.forEach((con, cIdx) => {
        const segs = fieldSegs(cVals[cIdx], 0);
        if (!segs.length) return;
        const isBad = con.kind === "bad";
        let label = badgeLabel(con.label);
        if (/Flood = 80/.test(label) && size < 320) label = "80% IOW";
        const bs = badgeStyle(tok, con.label, con.kind);
        badges.push({
          segs, label, dashed: !isBad,
          color: bs.stroke, bg: bs.bg, fg: bs.fg,
          rect: size >= 95 ? placeBadge(segs, label, cIdx % 2 === 0 ? "left" : "right", cIdx) : null
        });
      });
    } else if (sc.isSolvability) {
      // Fold left-aligned, Ill-Cond right-aligned: never "Foldnd".
      const foldSegs = fenceEdgeSegs(2);
      if (foldSegs.length) {
        badges.push({
          segs: foldSegs, label: "Fold", dashed: false, color: tok.solStroke, bg: tok.badgeBadBg, fg: tok.badgeBadFg,
          rect: size >= 95 ? placeBadge(foldSegs, "Fold", "left", 0) : null
        });
      }
      const illSegs = fenceEdgeSegs(1);
      if (illSegs.length) {
        badges.push({
          segs: illSegs, label: "Ill-Cond", dashed: true, color: tok.iowStroke, bg: tok.badgeWarnBg, fg: tok.badgeWarnFg,
          rect: size >= 95 ? placeBadge(illSegs, "Ill-Cond", "right", 1) : null
        });
      }
    }

    // Shared lattice, with a local-step fallback for flat cells.
    let minor, major, localDelta = false;
    if (opts.fixedScale && (opts.fixedScale.minor || opts.fixedScale.step)) {
      minor = opts.fixedScale.minor || opts.fixedScale.step;
      major = opts.fixedScale.major || minor * 4;
      const cellMin = grid.vMin, cellMax = grid.vMax;
      if (Number.isFinite(cellMin) && Number.isFinite(cellMax) && cellMax > cellMin + 1e-12) {
        const latticeCount = Math.floor(cellMax / minor) - Math.ceil(cellMin / minor) + 1;
        if (latticeCount < 3) {
          const local = chooseMatrixContourStep([grid], 5);
          minor = local.minor; major = local.major; localDelta = true;
        }
      }
    } else {
      const chosen = chooseMatrixContourStep([grid], compact ? 5 : 6);
      minor = chosen.minor; major = chosen.major;
    }
    canvas.dataset.localDelta = localDelta ? "1" : "";
    const ratio = Math.max(1, Math.round(major / minor));
    const rangeLo = localDelta ? grid.vMin : vMin;
    const rangeHi = localDelta ? grid.vMax : vMax;

    // Collect contour levels crossing the visible frame; refine the
    // minor step if fewer than 2 distinct levels cross (flat cell).
    let levels = [];
    for (let refine = 0; refine < 4; refine++) {
      levels = [];
      const kStart = Math.ceil(rangeLo / minor - 1e-9);
      const kEnd = Math.floor(rangeHi / minor + 1e-9);
      for (let k = kStart; k <= kEnd; k++) {
        const lv = Number((k * minor).toPrecision(12));
        const segs = fieldSegs(vals, lv);
        if (segs.length) levels.push({ lv, segs, isMajor: ((k % ratio) + ratio) % ratio === 0 });
      }
      if (levels.length >= 2) break;
      minor /= 2;
    }
    for (const { segs, isMajor } of levels) {
      octx.strokeStyle = isMajor ? tok.majStroke : tok.minStroke;
      octx.lineWidth = isMajor ? 1.75 : 1;
      octx.beginPath();
      for (const s of segs) { octx.moveTo(s[0], s[1]); octx.lineTo(s[2], s[3]); }
      octx.stroke();
    }
    canvas.dataset.contourLevels = String(levels.length);

    // Label majors first; if fewer than 2 distinct values end up
    // labelled (shared-scale cell, flat corner), label minor contours
    // too so slope direction is always unmistakable. Placement tries
    // 5 positions along the contour, then forces a clamped pill.
    const labelledTxt = new Set();
    let labelledCount = 0;
    const placeContourLabel = ({ lv, segs, isMajor }) => {
      const txt = sc.isSolvability ? lv.toFixed(1) : outMeta.cFmt(lv);
      if (labelledTxt.has(txt)) return false;
      octx.font = compact ? "600 10.5px monospace" : "600 11px monospace";
      const tw = octx.measureText(txt).width + 8;
      const th = compact ? 15 : 16;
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
      octx.fillStyle = isMajor ? tok.majPillBg : tok.minPillBg;
      octx.fillRect(chosen.rect.x, chosen.rect.y, tw, th);
      octx.strokeStyle = isMajor ? tok.majPillBd : tok.minPillBd;
      octx.lineWidth = 0.8;
      octx.strokeRect(chosen.rect.x, chosen.rect.y, tw, th);
      octx.fillStyle = isMajor ? tok.majPillFg : tok.minPillFg;
      octx.textAlign = "center"; octx.textBaseline = "middle";
      octx.fillText(txt, chosen.lx, chosen.ly + 0.5);
      labelledTxt.add(txt);
      labelledCount++;
      return true;
    };
    for (const level of levels) if (level.isMajor) placeContourLabel(level);
    if (labelledCount < 2) {
      // Spread minor picks across the value range, not adjacent lines.
      const minors = levels.filter(l => !l.isMajor);
      const order = minors.length > 2
        ? [minors[0], minors[minors.length - 1], ...minors.slice(1, -1)]
        : minors;
      for (const level of order) {
        if (labelledCount >= 2) break;
        placeContourLabel(level);
      }
    }
    canvas.dataset.labeledContours = String(labelledCount);

    // Constraint lines + badges on top of contours.
    for (const b of badges) {
      octx.strokeStyle = b.color;
      octx.lineWidth = b.dashed ? 1.5 : 2;
      octx.setLineDash(b.dashed ? [5, 3] : []);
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
      // Flat response in these axes (e.g. Specific Energy Intensity
      // vs reflux/reboiler): name the constant instead of blank plot.
      const txt = `flat · ${sc.isSolvability ? vMin.toFixed(1) : outMeta.cFmt(vMin)}`;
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
      const txt = "(local Δ)";
      octx.font = "bold 8px sans-serif";
      const tw = octx.measureText(txt).width + 6;
      octx.fillStyle = T.labelBg;
      octx.fillRect(ox + 3, oy + 3, tw, 12);
      octx.fillStyle = T.labelInkA;
      octx.textAlign = "left"; octx.textBaseline = "middle";
      octx.fillText(txt, ox + 6, oy + 9.5);
    }
  }

  octx.strokeStyle = T.axis; octx.lineWidth = 1.2;
  octx.strokeRect(ox, oy, size, size);
  const nTicks = compact ? 3 : 4;
  octx.fillStyle = T.label; octx.strokeStyle = T.axis; octx.lineWidth = 1;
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
  }
  if (showYTicks) {
    octx.font = "11px monospace"; octx.fillStyle = tok.axisInk;
    octx.textAlign = "right"; octx.textBaseline = "middle";
    const { vals: tickVals, step: tickStep } = cleanTicks(sc.yVar.min, sc.yVar.max, nTicks);
    for (const val of tickVals) {
      const frac = (val - sc.yVar.min) / (sc.yVar.max - sc.yVar.min);
      const ty = oy + (1 - frac) * size;
      octx.beginPath(); octx.moveTo(ox, ty); octx.lineTo(ox - 3.5, ty); octx.stroke();
      octx.fillText(fmtTickVal(val, tickStep), ox - 5, ty);
    }
  }

  // Explicit axis titles with units (12px floor). Y title carries
  // the missing unit on e.g. the 120-240 MW reboiler axis.
  octx.font = "600 12px sans-serif";
  octx.fillStyle = tok.titleInk;
  octx.textAlign = "center"; octx.textBaseline = "top";
  octx.fillText(cleanAxisTitle(sc.xVar), ox + size / 2,
    oy + size + (showXTicks ? 21 : 5));
  canvas.dataset.xAxisTitle = cleanAxisTitle(sc.xVar);
  if (showYTicks && sc.yVar) {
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
  // Theme toggled since the offscreen was painted: full repaint in
  // the new theme (bg, contours, hatch) from the stored last draw.
  const tokNow = plotTokens();
  if (canvas._lastContour &&
      canvas.dataset.plotTheme !== (tokNow.dark ? "dark" : "light")) {
    const last = canvas._lastContour;
    drawContourPlot(canvas, last.sc, last.outMeta, last.grid, last.opts);
    return;
  }
  const { ctx, w, h } = setupHiDpiCanvas(canvas);
  ctx.clearRect(0, 0, w, h);
  ctx.drawImage(canvas._offscreen, 0, 0, w, h);

  const { ox, oy, size } = canvas._plotBox;
  const fx = clamp((state.values[sc.xVar.key] - sc.xVar.min) / (sc.xVar.max - sc.xVar.min), 0, 1);
  const fy = clamp((state.values[sc.yVar.key] - sc.yVar.min) / (sc.yVar.max - sc.yVar.min), 0, 1);
  const cx = ox + fx * size;
  const cy = oy + (1 - fy) * size;

  ctx.strokeStyle = tokNow.crosshair; ctx.lineWidth = 1; ctx.setLineDash([4, 3]);
  ctx.beginPath();
  ctx.moveTo(cx, oy); ctx.lineTo(cx, oy + size);
  ctx.moveTo(ox, cy); ctx.lineTo(ox + size, cy);
  ctx.stroke(); ctx.setLineDash([]);

  ctx.beginPath();
  ctx.arc(cx, cy, (compact ? 4 : 5) + 2.5, 0, Math.PI * 2);
  ctx.fillStyle = tokNow.opHalo; ctx.fill();
  ctx.beginPath();
  ctx.arc(cx, cy, compact ? 4 : 5, 0, Math.PI * 2);
  ctx.fillStyle = tokNow.opDot; ctx.fill();
  ctx.lineWidth = 2; ctx.strokeStyle = tokNow.opRing; ctx.stroke();
}

export { drawContourPlot, drawCrosshairOverlay, chooseMatrixContourStep };

// Pure 2D contour + constraint fence + crosshair canvas renderer (zero direct solver calls)
import { clamp, fmtTickVal } from "../data/formatters.js";
import { state } from "./state.js";
import { setupHiDpiCanvas, niceStep } from "./plots-1d.js";
import { plotTheme } from "./theme.js";

// Two-layer shared-lattice contour stepper: choose the minor step from
// the typical intra-cell span (median, or 25th percentile when cell
// ranges vary by more than 3x) so every matrix cell shows >= 4-5
// contours on one comparable lattice k * minor. Major lines (bold,
// labelled) sit every 4 minors, or every 5 when the minor's leading
// digit is 2 (so majors land on round 1-2-5 values too).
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
  const leading = minor / Math.pow(10, Math.floor(Math.log10(minor)));
  const major = minor * (Math.abs(leading - 2) < 0.01 ? 5 : 4);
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

// Clean round axis ticks: nice 1-2-5 values inside [min, max] instead
// of fractional positions of an odd range (no 323 / 266 / 209 ticks).
function cleanTicks(min, max, target = 3) {
  const step = niceStep(max - min, target);
  const vals = [];
  for (let v = Math.ceil(min / step) * step; v <= max + 1e-9; v += step) {
    vals.push(Number(v.toPrecision(12)));
  }
  if (vals.length < 2) return { vals: [min, max], step: (max - min) / target };
  return { vals, step };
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
  const compact = !!opts.compact;
  const showXTicks = opts.showXTicks !== undefined ? opts.showXTicks : true;
  const showYTicks = opts.showYTicks !== undefined ? opts.showYTicks : true;
  const modeC = !!(sc.isSolvability && state.solvMode === "C");

  const { ctx, w, h } = setupHiDpiCanvas(canvas);
  const padL = showYTicks ? 32 : 8;
  const padB = showXTicks ? 19 : 8;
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
  octx.fillStyle = T.bg;
  octx.fillRect(ox, oy, size, size);

  const cw = size / nx, ch = size / ny;
  if (!modeC) {
    for (let j = 0; j < ny; j++) {
      const py = oy + size - (j + 1) * ch;
      for (let i = 0; i < nx; i++) {
        const px = ox + i * cw;
        const f = fences[j * (nx + 1) + i];
        if (f === 3) {
          octx.fillStyle = T.empty;
          octx.fillRect(px, py, cw + 0.5, ch + 0.5);
          octx.strokeStyle = T.emptyLine; octx.lineWidth = 0.8;
          octx.beginPath(); octx.moveTo(px, py + ch); octx.lineTo(px + cw, py); octx.stroke();
        } else if (f === 2) {
          octx.fillStyle = T.fenceBad;
          octx.fillRect(px, py, cw + 0.5, ch + 0.5);
        } else if (f === 1) {
          octx.fillStyle = T.fenceWarn;
          octx.fillRect(px, py, cw + 0.5, ch + 0.5);
        }
      }
    }
  }

  octx.strokeStyle = T.grid; octx.lineWidth = 1;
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
  } else if (Number.isFinite(vMin) && vMax > vMin + 1e-6) {
    // Collision-aware labels: seed placed rects with the crosshair
    // exclusion zone, then constraint badges, before contour labels.
    const fx = clamp((state.values[sc.xVar.key] - sc.xVar.min) / (sc.xVar.max - sc.xVar.min), 0, 1);
    const fy = clamp((state.values[sc.yVar.key] - sc.yVar.min) / (sc.yVar.max - sc.yVar.min), 0, 1);
    const cx = ox + fx * size, cy = oy + (1 - fy) * size;
    const placedLabels = [{ x: cx - 12, y: cy - 12, w: 24, h: 24 }];

    const placeBadge = (segs, label, pref) => {
      octx.font = compact ? "bold 8px sans-serif" : "bold 9px sans-serif";
      const tw = octx.measureText(label).width + 7;
      const th = compact ? 11.5 : 13.5;
      const fracs = pref === "left" ? [0.2, 0.35, 0.5, 0.65, 0.8]
        : pref === "right" ? [0.8, 0.65, 0.5, 0.35, 0.2]
        : [0.5, 0.35, 0.65, 0.2, 0.8];
      for (const frac of fracs) {
        for (const dy of [0, 16, -16, 32, -32]) {
          const s = segs[Math.floor((segs.length - 1) * frac)];
          const bx = clamp((s[0] + s[2]) / 2, ox + tw / 2 + 3, ox + size - tw / 2 - 3);
          const by = clamp((s[1] + s[3]) / 2 + dy, oy + th / 2 + 3, oy + size - th / 2 - 3);
          const rect = { x: bx - tw / 2, y: by - th / 2, w: tw, h: th };
          if (!placedLabels.some(p => rectsOverlap(rect, p))) {
            placedLabels.push(rect);
            return { ...rect, cx: bx, cy: by };
          }
        }
      }
      // Forced fallback: left-aligned Fold / right-aligned Ill-Cond,
      // stacked with a >= 16 px vertical gap if they would overlap.
      let bx = pref === "right" ? ox + size - tw / 2 - 3 : ox + tw / 2 + 3;
      let by = oy + th / 2 + 3;
      let rect = { x: bx - tw / 2, y: by - th / 2, w: tw, h: th };
      while (placedLabels.some(p => rectsOverlap(rect, p)) && by + 16 < oy + size - th / 2) {
        by += 16;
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
        badges.push({
          segs, label: con.label, dashed: !isBad,
          color: isBad ? T.bad : T.warn, bg: isBad ? T.badBg : T.warnBg,
          rect: size >= 95 ? placeBadge(segs, con.label, cIdx % 2 === 0 ? "left" : "right") : null
        });
      });
    } else if (sc.isSolvability) {
      // Fold left-aligned, Ill-Cond right-aligned: never "Foldnd".
      const foldSegs = fenceEdgeSegs(2);
      if (foldSegs.length) {
        badges.push({
          segs: foldSegs, label: "Fold", dashed: false, color: T.bad, bg: T.badBg,
          rect: size >= 95 ? placeBadge(foldSegs, "Fold", "left") : null
        });
      }
      const illSegs = fenceEdgeSegs(1);
      if (illSegs.length) {
        badges.push({
          segs: illSegs, label: "Ill-Cond", dashed: true, color: T.warn, bg: T.warnBg,
          rect: size >= 95 ? placeBadge(illSegs, "Ill-Cond", "right") : null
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
    const kStart = Math.ceil(rangeLo / minor - 1e-9);
    const kEnd = Math.floor(rangeHi / minor + 1e-9);

    const majorLabels = [];
    for (let k = kStart; k <= kEnd; k++) {
      const lv = Number((k * minor).toPrecision(12));
      const isMajor = ((k % ratio) + ratio) % ratio === 0;
      const segs = fieldSegs(vals, lv);
      if (!segs.length) continue;
      octx.strokeStyle = isMajor ? T.contourA : T.contourB;
      octx.globalAlpha = isMajor ? 1 : 0.45;
      octx.lineWidth = isMajor ? (compact ? 1.5 : 1.9) : (compact ? 0.55 : 0.7);
      octx.beginPath();
      for (const s of segs) { octx.moveTo(s[0], s[1]); octx.lineTo(s[2], s[3]); }
      octx.stroke();
      octx.globalAlpha = 1;
      if (isMajor) majorLabels.push({ lv, segs });
    }
    if (!majorLabels.length && kEnd >= kStart) {
      const kMid = Math.floor((kStart + kEnd) / 2);
      const lv = Number((kMid * minor).toPrecision(12));
      const segs = fieldSegs(vals, lv);
      if (segs.length) majorLabels.push({ lv, segs });
    }

    // Bold major labels at 5 candidate positions along each contour.
    for (const { lv, segs } of majorLabels) {
      const txt = sc.isSolvability ? lv.toFixed(1) : outMeta.cFmt(lv);
      octx.font = compact ? "bold 9px monospace" : "bold 10px monospace";
      const tw = octx.measureText(txt).width + 5;
      const th = compact ? 11 : 13;
      for (const frac of [0.2, 0.35, 0.5, 0.65, 0.8]) {
        const s = segs[Math.floor((segs.length - 1) * frac)];
        const lx = clamp((s[0] + s[2]) / 2, ox + tw / 2 + 2, ox + size - tw / 2 - 2);
        const ly = clamp((s[1] + s[3]) / 2, oy + th / 2 + 2, oy + size - th / 2 - 2);
        const rect = { x: lx - tw / 2, y: ly - th / 2, w: tw, h: th };
        if (placedLabels.some(p => rectsOverlap(rect, p))) continue;
        placedLabels.push(rect);
        octx.fillStyle = T.labelBg;
        octx.fillRect(rect.x, rect.y, tw, th);
        octx.fillStyle = T.labelInkA;
        octx.textAlign = "center"; octx.textBaseline = "middle";
        octx.fillText(txt, lx, ly + 0.5);
        break;
      }
    }

    // Constraint lines + badges on top of contours.
    for (const b of badges) {
      octx.strokeStyle = b.color;
      octx.lineWidth = compact ? 1.5 : 2.0;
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
        octx.fillStyle = b.color;
        octx.font = compact ? "bold 8px sans-serif" : "bold 9px sans-serif";
        octx.textAlign = "center"; octx.textBaseline = "middle";
        octx.fillText(b.label, b.rect.cx, b.rect.cy + 0.5);
      }
    }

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
  const nTicks = compact ? 2 : 3;
  octx.fillStyle = T.label; octx.strokeStyle = T.axis; octx.lineWidth = 1;
  if (showXTicks) {
    octx.font = compact ? "9px monospace" : "9.5px monospace";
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
    octx.font = compact ? "9px monospace" : "9.5px monospace";
    octx.textAlign = "right"; octx.textBaseline = "middle";
    const { vals: tickVals, step: tickStep } = cleanTicks(sc.yVar.min, sc.yVar.max, nTicks);
    for (const val of tickVals) {
      const frac = (val - sc.yVar.min) / (sc.yVar.max - sc.yVar.min);
      const ty = oy + (1 - frac) * size;
      octx.beginPath(); octx.moveTo(ox, ty); octx.lineTo(ox - 3.5, ty); octx.stroke();
      octx.fillText(fmtTickVal(val, tickStep), ox - 5, ty);
    }
  }

  drawCrosshairOverlay(canvas, sc, compact);
}

function drawCrosshairOverlay(canvas, sc, compact = false) {
  if (!canvas || !canvas._offscreen || !canvas._plotBox) return;
  const { ctx, w, h } = setupHiDpiCanvas(canvas);
  ctx.clearRect(0, 0, w, h);
  ctx.drawImage(canvas._offscreen, 0, 0, w, h);

  const { ox, oy, size } = canvas._plotBox;
  const fx = clamp((state.values[sc.xVar.key] - sc.xVar.min) / (sc.xVar.max - sc.xVar.min), 0, 1);
  const fy = clamp((state.values[sc.yVar.key] - sc.yVar.min) / (sc.yVar.max - sc.yVar.min), 0, 1);
  const cx = ox + fx * size;
  const cy = oy + (1 - fy) * size;

  ctx.strokeStyle = plotTheme().crossBlue; ctx.lineWidth = 1; ctx.setLineDash([4, 3]);
  ctx.beginPath();
  ctx.moveTo(cx, oy); ctx.lineTo(cx, oy + size);
  ctx.moveTo(ox, cy); ctx.lineTo(ox + size, cy);
  ctx.stroke(); ctx.setLineDash([]);

  ctx.beginPath();
  ctx.arc(cx, cy, compact ? 4 : 5, 0, Math.PI * 2);
  ctx.fillStyle = plotTheme().blue; ctx.fill();
  ctx.lineWidth = 2; ctx.strokeStyle = plotTheme().dotRing; ctx.stroke();
}

export { drawContourPlot, drawCrosshairOverlay, chooseMatrixContourStep };

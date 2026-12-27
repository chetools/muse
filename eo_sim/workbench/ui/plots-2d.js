// Pure 2D contour + constraint fence + crosshair canvas renderer (zero direct solver calls)
import { clamp, fmtTickVal } from "../data/formatters.js";
import { state } from "./state.js";
import { setupHiDpiCanvas, niceStep } from "./plots-1d.js";

  function drawContourPlot(canvas, sc, outMeta, precomputedGrid, opts = {}) {
    const compact = !!opts.compact;
    const showXTicks = opts.showXTicks !== undefined ? opts.showXTicks : true;
    const showYTicks = opts.showYTicks !== undefined ? opts.showYTicks : true;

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
    octx.fillStyle = "#ffffff";
    octx.fillRect(ox, oy, size, size);

    const cw = size / nx, ch = size / ny;
    for (let j = 0; j < ny; j++) {
      const py = oy + size - (j + 1) * ch;
      for (let i = 0; i < nx; i++) {
        const px = ox + i * cw;
        const f = fences[j * (nx + 1) + i];
        if (f === 3) {
          octx.fillStyle = "#e2e8f0";
          octx.fillRect(px, py, cw + 0.5, ch + 0.5);
          octx.strokeStyle = "#64748b"; octx.lineWidth = 0.8;
          octx.beginPath(); octx.moveTo(px, py + ch); octx.lineTo(px + cw, py); octx.stroke();
        } else if (f === 2) {
          octx.fillStyle = "rgba(220, 38, 38, 0.13)";
          octx.fillRect(px, py, cw + 0.5, ch + 0.5);
        } else if (f === 1) {
          octx.fillStyle = "rgba(245, 158, 11, 0.13)";
          octx.fillRect(px, py, cw + 0.5, ch + 0.5);
        }
      }
    }

    octx.strokeStyle = "#edf2f7"; octx.lineWidth = 1;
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

    const placedLabels = [];
    if (!(sc.isSolvability && state.solvMode === "C") && Number.isFinite(vMin) && vMax > vMin + 1e-6) {
      const step = opts.fixedScale ? opts.fixedScale.step : niceStep(vMax - vMin, compact ? 4 : 6);
      const startL = Math.ceil(vMin / step) * step;
      const levels = [];
      for (let lv = startL; lv <= vMax + 1e-9; lv += step) levels.push(lv);

      octx.lineWidth = compact ? 1.1 : 1.4;
      levels.forEach((lv, lIdx) => {
        const segs = [];
        octx.strokeStyle = lIdx % 2 === 0 ? "#1e3a8a" : "#475569";
        octx.beginPath();
        for (let j = 0; j < ny; j++) {
          for (let i = 0; i < nx; i++) {
            const v0 = vals[j * (nx + 1) + i];
            const v1 = vals[j * (nx + 1) + i + 1];
            const v2 = vals[(j + 1) * (nx + 1) + i + 1];
            const v3 = vals[(j + 1) * (nx + 1) + i];
            const pts = [];
            if ((v0 < lv) !== (v1 < lv)) pts.push([xPx(i + interp(v0, v1, lv)), yPx(j)]);
            if ((v1 < lv) !== (v2 < lv)) pts.push([xPx(i + 1), yPx(j + interp(v1, v2, lv))]);
            if ((v2 < lv) !== (v3 < lv)) pts.push([xPx(i + interp(v3, v2, lv)), yPx(j + 1)]);
            if ((v3 < lv) !== (v0 < lv)) pts.push([xPx(i), yPx(j + interp(v0, v3, lv))]);
            if (pts.length >= 2) {
              octx.moveTo(pts[0][0], pts[0][1]);
              octx.lineTo(pts[1][0], pts[1][1]);
              segs.push([(pts[0][0] + pts[1][0]) / 2, (pts[0][1] + pts[1][1]) / 2]);
            }
          }
        }
        octx.stroke();

        if (segs.length > 0) {
          const mid = segs[Math.floor(segs.length * 0.52)];
          const lx = clamp(mid[0], ox + 18, ox + size - 18);
          const ly = clamp(mid[1], oy + 10, oy + size - 10);
          const tooClose = placedLabels.some(p => Math.hypot(p[0] - lx, p[1] - ly) < (compact ? 22 : 28));
          if (!tooClose) {
            placedLabels.push([lx, ly]);
            const txt = sc.isSolvability ? lv.toFixed(1) : outMeta.cFmt(lv);
            octx.font = compact ? "bold 9px monospace" : "bold 10px monospace";
            const tw = octx.measureText(txt).width + 5;
            const th = compact ? 11 : 13;
            octx.fillStyle = "rgba(255, 255, 255, 0.92)";
            octx.fillRect(lx - tw / 2, ly - th / 2, tw, th);
            octx.fillStyle = lIdx % 2 === 0 ? "#0f2966" : "#334155";
            octx.textAlign = "center"; octx.textBaseline = "middle";
            octx.fillText(txt, lx, ly + 0.5);
          }
        }
      });

      const placedTags = [];
      if (!sc.isSolvability && sc.constraints && sc.constraints.length > 0) {
        sc.constraints.forEach((con, cIdx) => {
          const arr = cVals[cIdx];
          const isBad = con.kind === "bad";
          const color = isBad ? "#b91c1c" : "#b45f06";
          const bgCol = isBad ? "rgba(251,236,236,0.95)" : "rgba(253,240,224,0.95)";
          const segs = [];
          octx.strokeStyle = color;
          octx.lineWidth = compact ? 1.5 : 2.0;
          octx.setLineDash(isBad ? [] : [5, 3]);
          octx.beginPath();
          for (let j = 0; j < ny; j++) {
            for (let i = 0; i < nx; i++) {
              const v0 = arr[j * (nx + 1) + i];
              const v1 = arr[j * (nx + 1) + i + 1];
              const v2 = arr[(j + 1) * (nx + 1) + i + 1];
              const v3 = arr[(j + 1) * (nx + 1) + i];
              const pts = [];
              if ((v0 < 0) !== (v1 < 0)) pts.push([xPx(i + interp(v0, v1, 0)), yPx(j)]);
              if ((v1 < 0) !== (v2 < 0)) pts.push([xPx(i + 1), yPx(j + interp(v1, v2, 0))]);
              if ((v2 < 0) !== (v3 < 0)) pts.push([xPx(i + interp(v3, v2, 0)), yPx(j + 1)]);
              if ((v3 < 0) !== (v0 < 0)) pts.push([xPx(i), yPx(j + interp(v0, v3, 0))]);
              if (pts.length >= 2) {
                octx.moveTo(pts[0][0], pts[0][1]);
                octx.lineTo(pts[1][0], pts[1][1]);
                segs.push([(pts[0][0] + pts[1][0]) / 2, (pts[0][1] + pts[1][1]) / 2]);
              }
            }
          }
          octx.stroke();
          octx.setLineDash([]);

          if (segs.length > 0 && size >= 95) {
            const frac = (cIdx % 2 === 0) ? 0.30 : 0.72;
            const pt = segs[Math.floor(segs.length * frac)];
            octx.font = compact ? "bold 8px sans-serif" : "bold 9px sans-serif";
            const tw = octx.measureText(con.label).width + 7;
            const th = compact ? 11.5 : 13.5;
            const tx = clamp(pt[0], ox + tw / 2 + 3, ox + size - tw / 2 - 3);
            const ty = clamp(pt[1], oy + th / 2 + 3, oy + size - th / 2 - 3);
            const collides = placedTags.some(p => Math.abs(p[0] - tx) < tw * 0.8 && Math.abs(p[1] - ty) < th + 2);
            if (!collides) {
              placedTags.push([tx, ty]);
              octx.fillStyle = bgCol;
              octx.fillRect(tx - tw / 2, ty - th / 2, tw, th);
              octx.strokeStyle = color; octx.lineWidth = 0.9;
              octx.strokeRect(tx - tw / 2, ty - th / 2, tw, th);
              octx.fillStyle = color;
              octx.textAlign = "center"; octx.textBaseline = "middle";
              octx.fillText(con.label, tx, ty + 0.5);
            }
          }
        });
      } else if (sc.isSolvability) {
        const drawNumEdge = (targetLvl, color, bgCol, tagTxt, dashed) => {
          const edgePts = [];
          octx.strokeStyle = color; octx.lineWidth = 1.6; octx.setLineDash(dashed ? [4, 3] : []);
          octx.beginPath();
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
              if (pts.length >= 2) {
                octx.moveTo(pts[0][0], pts[0][1]); octx.lineTo(pts[1][0], pts[1][1]);
                edgePts.push([(pts[0][0] + pts[1][0]) / 2, (pts[0][1] + pts[1][1]) / 2]);
              }
            }
          }
          octx.stroke(); octx.setLineDash([]);
          if (edgePts.length > 0 && size >= 95) {
            const pt = edgePts[Math.floor(edgePts.length * 0.5)];
            octx.font = "bold 8px sans-serif";
            const tw = octx.measureText(tagTxt).width + 6;
            const tx = clamp(pt[0], ox + tw / 2 + 2, ox + size - tw / 2 - 2);
            const ty = clamp(pt[1], oy + 8, oy + size - 8);
            octx.fillStyle = bgCol; octx.fillRect(tx - tw / 2, ty - 6, tw, 12);
            octx.strokeStyle = color; octx.lineWidth = 0.9; octx.strokeRect(tx - tw / 2, ty - 6, tw, 12);
            octx.fillStyle = color; octx.textAlign = "center"; octx.textBaseline = "middle";
            octx.fillText(tagTxt, tx, ty + 0.5);
          }
        };
        drawNumEdge(1, "#b45f06", "rgba(253,240,224,0.95)", "Ill-Cond", true);
        drawNumEdge(2, "#b91c1c", "rgba(251,236,236,0.95)", "Fold", false);
      }
    }

    octx.strokeStyle = "#94a3b8"; octx.lineWidth = 1.2;
    octx.strokeRect(ox, oy, size, size);
    const nTicks = compact ? 2 : 3;
    octx.fillStyle = "#475569"; octx.strokeStyle = "#94a3b8"; octx.lineWidth = 1;
    if (showXTicks) {
      octx.font = compact ? "9px monospace" : "9.5px monospace";
      octx.textBaseline = "top";
      for (let t = 0; t <= nTicks; t++) {
        const frac = t / nTicks;
        const tx = ox + frac * size;
        const val = sc.xVar.min + frac * (sc.xVar.max - sc.xVar.min);
        octx.beginPath(); octx.moveTo(tx, oy + size); octx.lineTo(tx, oy + size + 3.5); octx.stroke();
        octx.textAlign = t === 0 ? "left" : (t === nTicks ? "right" : "center");
        octx.fillText(fmtTickVal(val, sc.xVar.step), tx, oy + size + 5);
      }
    }
    if (showYTicks) {
      octx.font = compact ? "9px monospace" : "9.5px monospace";
      octx.textAlign = "right"; octx.textBaseline = "middle";
      for (let t = 0; t <= nTicks; t++) {
        const frac = t / nTicks;
        const ty = oy + (1 - frac) * size;
        const val = sc.yVar.min + frac * (sc.yVar.max - sc.yVar.min);
        octx.beginPath(); octx.moveTo(ox, ty); octx.lineTo(ox - 3.5, ty); octx.stroke();
        octx.fillText(fmtTickVal(val, sc.yVar.step), ox - 5, ty);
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

    ctx.strokeStyle = "rgba(20, 86, 200, 0.55)"; ctx.lineWidth = 1; ctx.setLineDash([4, 3]);
    ctx.beginPath();
    ctx.moveTo(cx, oy); ctx.lineTo(cx, oy + size);
    ctx.moveTo(ox, cy); ctx.lineTo(ox + size, cy);
    ctx.stroke(); ctx.setLineDash([]);

    ctx.beginPath();
    ctx.arc(cx, cy, compact ? 4 : 5, 0, Math.PI * 2);
    ctx.fillStyle = "#1456c8"; ctx.fill();
    ctx.lineWidth = 2; ctx.strokeStyle = "#ffffff"; ctx.stroke();
  }

export { drawContourPlot, drawCrosshairOverlay };

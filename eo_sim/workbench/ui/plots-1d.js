// Pure 1D sensitivity curve canvas renderer (zero direct solver calls)
import { clamp, fmtTickVal } from "../data/formatters.js";
import { state } from "./state.js";

export function setupHiDpiCanvas(canvas) {
  const rect = canvas.getBoundingClientRect();
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const w = Math.max(110, Math.floor(rect.width));
  const h = Math.max(95, Math.floor(rect.height));
  if (canvas.width !== Math.floor(w * dpr) || canvas.height !== Math.floor(h * dpr)) {
    canvas.width = Math.floor(w * dpr);
    canvas.height = Math.floor(h * dpr);
  }
  const ctx = canvas.getContext("2d");
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  return { ctx, w, h };
}

export function niceStep(range, targetLines = 6) {
  if (range <= 0 || !Number.isFinite(range)) return 1;
  const rough = range / targetLines;
  const pow10 = Math.pow(10, Math.floor(Math.log10(rough)));
  const norm = rough / pow10;
  let mult = 1;
  if (norm < 1.5) mult = 1;
  else if (norm < 3.5) mult = 2;
  else if (norm < 7.5) mult = 5;
  else mult = 10;
  return mult * pow10;
}

export function draw1DCurvePlot(canvas, sc, outMeta, curve, curSol, showXTicks) {
  const { ctx, w, h } = setupHiDpiCanvas(canvas);
  const padL = 52, padR = 12, padT = 10, padB = showXTicks ? 22 : 10;
  const pw = Math.max(60, w - padL - padR);
  const ph = Math.max(50, h - padT - padB);
  canvas._plotBox = { ox: padL, oy: padT, pw, ph };

  ctx.clearRect(0, 0, w, h);
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(padL, padT, pw, ph);

  const pts = curve.pts;
  let yMin = curve.yMin;
  let yMax = curve.yMax;
  if (outMeta.warn !== undefined) { yMax = Math.max(yMax, outMeta.warn * 1.03); yMin = Math.min(yMin, outMeta.warn * 0.97); }
  if (outMeta.bad  !== undefined) { yMax = Math.max(yMax, outMeta.bad * 1.04); }
  if (outMeta.badLow !== undefined) { yMin = Math.min(yMin, outMeta.badLow * 0.96); }
  const yPad = (yMax - yMin) * 0.12 || 1;
  yMin -= yPad; yMax += yPad;

  const xPx = x => padL + ((x - sc.xVar.min) / (sc.xVar.max - sc.xVar.min)) * pw;
  const yPx = y => padT + (1 - (y - yMin) / (yMax - yMin)) * ph;

  ctx.strokeStyle = "#edf2f7"; ctx.lineWidth = 1;
  for (let g = 1; g < 4; g++) {
    const gy = padT + (g / 4) * ph;
    ctx.beginPath(); ctx.moveTo(padL, gy); ctx.lineTo(padL + pw, gy); ctx.stroke();
    const gx = padL + (g / 4) * pw;
    ctx.beginPath(); ctx.moveTo(gx, padT); ctx.lineTo(gx, padT + ph); ctx.stroke();
  }

  const drawHLimit = (val, isBad, isLow) => {
    if (val === undefined || val < yMin || val > yMax) return;
    const py = yPx(val);
    if (isBad) {
      ctx.fillStyle = "rgba(220, 38, 38, 0.10)";
      if (isLow) ctx.fillRect(padL, py, pw, Math.max(0, padT + ph - py));
      else ctx.fillRect(padL, padT, pw, Math.max(0, py - padT));
    }
    const col = isBad ? "#dc2626" : "#d97706";
    ctx.strokeStyle = col;
    ctx.lineWidth = 1.5;
    ctx.setLineDash(isBad ? [] : [5, 3]);
    ctx.beginPath(); ctx.moveTo(padL, py); ctx.lineTo(padL + pw, py); ctx.stroke();
    ctx.setLineDash([]);

    const tag = `${isBad ? "SOL" : "IOW"} ${outMeta.cFmt(val)}`;
    ctx.font = "bold 9px sans-serif";
    const tw = ctx.measureText(tag).width + 7;
    const tx = isBad ? (padL + pw - tw - 4) : (padL + 4);
    const ty = clamp(py - 7, padT + 7, padT + ph - 7);
    ctx.fillStyle = isBad ? "rgba(251,236,236,0.96)" : "rgba(253,240,224,0.96)";
    ctx.fillRect(tx, ty - 6, tw, 12);
    ctx.strokeStyle = col; ctx.lineWidth = 0.9;
    ctx.strokeRect(tx, ty - 6, tw, 12);
    ctx.fillStyle = isBad ? "#991b1b" : "#92400e";
    ctx.textAlign = "center"; ctx.textBaseline = "middle";
    ctx.fillText(tag, tx + tw / 2, ty + 0.5);
  };
  drawHLimit(outMeta.warn, false, false);
  drawHLimit(outMeta.warnLow, false, true);
  drawHLimit(outMeta.bad, true, false);
  drawHLimit(outMeta.badLow, true, true);

  ctx.strokeStyle = "#1456c8"; ctx.lineWidth = 2.4;
  ctx.beginPath();
  pts.forEach((p, idx) => idx === 0 ? ctx.moveTo(xPx(p.xv), yPx(p.v)) : ctx.lineTo(xPx(p.xv), yPx(p.v)));
  ctx.stroke();

  const curX = state.values[sc.xVar.key];
  const cx = xPx(curX);
  const cy = yPx(outMeta.fn(curSol));
  ctx.strokeStyle = "rgba(15, 23, 42, 0.72)"; ctx.lineWidth = 1.3; ctx.setLineDash([4, 3]);
  ctx.beginPath(); ctx.moveTo(cx, padT); ctx.lineTo(cx, padT + ph); ctx.stroke(); ctx.setLineDash([]);
  ctx.beginPath(); ctx.arc(cx, cy, 4.8, 0, Math.PI * 2);
  ctx.fillStyle = "#1456c8"; ctx.fill(); ctx.lineWidth = 2; ctx.strokeStyle = "#ffffff"; ctx.stroke();

  ctx.strokeStyle = "#94a3b8"; ctx.lineWidth = 1.1; ctx.strokeRect(padL, padT, pw, ph);
  ctx.font = "9.5px monospace"; ctx.fillStyle = "#475569"; ctx.textAlign = "right"; ctx.textBaseline = "middle";
  for (let t = 0; t <= 2; t++) {
    const frac = t / 2;
    const ty = padT + (1 - frac) * ph;
    ctx.beginPath(); ctx.moveTo(padL, ty); ctx.lineTo(padL - 3.5, ty); ctx.stroke();
    ctx.fillText(outMeta.cFmt(yMin + frac * (yMax - yMin)), padL - 5, ty);
  }
  if (showXTicks) {
    ctx.textBaseline = "top";
    for (let t = 0; t <= 4; t++) {
      const frac = t / 4;
      const tx = padL + frac * pw;
      const xv = sc.xVar.min + frac * (sc.xVar.max - sc.xVar.min);
      ctx.beginPath(); ctx.moveTo(tx, padT + ph); ctx.lineTo(tx, padT + ph + 3.5); ctx.stroke();
      ctx.textAlign = t === 0 ? "left" : (t === 4 ? "right" : "center");
      ctx.fillText(fmtTickVal(xv, sc.xVar.step), tx, padT + ph + 5);
    }
  }
}

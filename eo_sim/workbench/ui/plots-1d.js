// Pure 1D sensitivity curve canvas renderer (zero direct solver calls)
import { clamp, fmtTickVal, axisTitle } from "../data/formatters.js";
import { state } from "./state.js";
import { plotTheme } from "./theme.js";

// Wave 2 theme tokens for contour/curve plots (spec values). Read at
// draw time from the document theme so a Light/Dark toggle recolors
// on redraw. plots-2d.js imports this so both renderers agree.
export function plotTokens() {
  const dark = typeof document !== "undefined" &&
    document.documentElement.dataset.theme === "dark";
  if (dark) {
    return {
      dark: true,
      bg: "#0F172A", grid: "rgba(148,163,184,0.12)",
      majStroke: "#93C5FD", majPillBg: "rgba(15,23,42,0.92)",
      majPillFg: "#F1F5F9", majPillBd: "#334155",
      minStroke: "rgba(147,197,253,0.28)", minPillBg: "rgba(15,23,42,0.82)",
      minPillFg: "#94A3B8", minPillBd: "#334155",
      iowStroke: "#FB923C", iowHatch: "rgba(251,146,60,0.22)",
      solStroke: "#F87171", solHatch: "rgba(248,113,113,0.24)",
      opDot: "#38BDF8", opRing: "#0F172A"
    };
  }
  return {
    dark: false,
    bg: "#F8FAFC", grid: "rgba(15,23,42,0.08)",
    majStroke: "#1E3A5F", majPillBg: "rgba(255,255,255,0.94)",
    majPillFg: "#0F172A", majPillBd: "#CBD5E1",
    minStroke: "rgba(30,58,95,0.34)", minPillBg: "rgba(248,250,252,0.88)",
    minPillFg: "#475569", minPillBd: "#CBD5E1",
    iowStroke: "#D97706", iowHatch: "rgba(234,88,12,0.24)",
    solStroke: "#DC2626", solHatch: "rgba(220,38,38,0.26)",
    opDot: "#0284C7", opRing: "#FFFFFF"
  };
}

// Mirror the tokens into CSS custom properties on the canvas element
// so surrounding chrome / inspection sees the same values the canvas
// was painted with.
export function applyPlotCssVars(el, tok) {
  if (!el || !el.style) return;
  const vars = {
    "--plot-bg": tok.bg, "--plot-grid": tok.grid,
    "--contour-maj-stroke": tok.majStroke,
    "--contour-maj-pill-bg": tok.majPillBg,
    "--contour-maj-pill-fg": tok.majPillFg,
    "--contour-maj-pill-bd": tok.majPillBd,
    "--contour-min-stroke": tok.minStroke,
    "--contour-min-pill-bg": tok.minPillBg,
    "--contour-min-pill-fg": tok.minPillFg,
    "--iow-stroke": tok.iowStroke, "--iow-hatch": tok.iowHatch,
    "--sol-stroke": tok.solStroke, "--sol-hatch": tok.solHatch,
    "--op-dot": tok.opDot, "--op-ring": tok.opRing
  };
  for (const [k, v] of Object.entries(vars)) el.style.setProperty(k, v);
}

// Clean round axis ticks: nice 1-2-5 values inside [min, max] instead
// of fractional positions of an odd range (2, 4, 6, 8 for phi
// 1.2-8.0, not 1.2, 2.9, 4.6, 6.3, 8.0).
export function cleanTicks(min, max, target = 4) {
  const step = niceStep(max - min, target);
  const vals = [];
  for (let v = Math.ceil(min / step - 1e-9) * step; v <= max + 1e-9; v += step) {
    vals.push(Number(v.toPrecision(12)));
  }
  if (vals.length < 2) return { vals: [min, max], step: (max - min) / target };
  return { vals, step };
}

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
  const T = plotTheme();
  const tok = plotTokens();
  applyPlotCssVars(canvas, tok);
  canvas.dataset.plotTheme = tok.dark ? "dark" : "light";
  const { ctx, w, h } = setupHiDpiCanvas(canvas);
  // Room for round x ticks plus an explicit x-axis title on every plot.
  const padL = 52, padR = 12, padT = 10, padB = 36;
  const pw = Math.max(60, w - padL - padR);
  const ph = Math.max(50, h - padT - padB);
  canvas._plotBox = { ox: padL, oy: padT, pw, ph };

  ctx.clearRect(0, 0, w, h);
  ctx.fillStyle = tok.bg;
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

  const xTicks = cleanTicks(sc.xVar.min, sc.xVar.max, 4);
  const yTicks = cleanTicks(yMin, yMax, 4);
  ctx.strokeStyle = tok.grid; ctx.lineWidth = 1;
  for (const v of yTicks.vals) {
    const gy = yPx(v);
    ctx.beginPath(); ctx.moveTo(padL, gy); ctx.lineTo(padL + pw, gy); ctx.stroke();
  }
  for (const v of xTicks.vals) {
    const gx = xPx(v);
    ctx.beginPath(); ctx.moveTo(gx, padT); ctx.lineTo(gx, padT + ph); ctx.stroke();
  }

  const drawHLimit = (val, isBad, isLow) => {
    if (val === undefined || val < yMin || val > yMax) return;
    const py = yPx(val);
    if (isBad) {
      // Diagonal hatch over the forbidden region, not a solid block.
      const ry = isLow ? py : padT;
      const rh = isLow ? Math.max(0, padT + ph - py) : Math.max(0, py - padT);
      ctx.save();
      ctx.beginPath(); ctx.rect(padL, ry, pw, rh); ctx.clip();
      ctx.strokeStyle = tok.solHatch; ctx.lineWidth = 2.2;
      ctx.beginPath();
      for (let d = -rh; d < pw + rh; d += 7) {
        ctx.moveTo(padL + d, ry + rh);
        ctx.lineTo(padL + d + rh, ry);
      }
      ctx.stroke();
      ctx.restore();
    }
    const col = isBad ? tok.solStroke : tok.iowStroke;
    ctx.strokeStyle = col;
    ctx.lineWidth = 1.5;
    ctx.setLineDash(isBad ? [] : [5, 3]);
    ctx.beginPath(); ctx.moveTo(padL, py); ctx.lineTo(padL + pw, py); ctx.stroke();
    ctx.setLineDash([]);

    const tag = `${isBad ? "SOL" : "IOW"} ${outMeta.cFmt(val)}`;
    ctx.font = "bold 9px sans-serif";
    const tw = ctx.measureText(tag).width + 7;
    const tx = clamp(isBad ? (padL + pw - tw - 4) : (padL + 4),
      padL + 2, Math.max(padL + 2, padL + pw - tw - 2));
    const ty = clamp(py - 7, padT + 7, padT + ph - 7);
    ctx.fillStyle = isBad ? T.badBg : T.warnBg;
    ctx.fillRect(tx, ty - 6, tw, 12);
    ctx.strokeStyle = col; ctx.lineWidth = 0.9;
    ctx.strokeRect(tx, ty - 6, tw, 12);
    ctx.fillStyle = isBad ? T.badInk : T.warnInk;
    ctx.textAlign = "center"; ctx.textBaseline = "middle";
    ctx.fillText(tag, tx + tw / 2, ty + 0.5);
  };
  drawHLimit(outMeta.warn, false, false);
  drawHLimit(outMeta.warnLow, false, true);
  drawHLimit(outMeta.bad, true, false);
  drawHLimit(outMeta.badLow, true, true);

  ctx.strokeStyle = T.blue; ctx.lineWidth = 2.4;
  ctx.beginPath();
  pts.forEach((p, idx) => idx === 0 ? ctx.moveTo(xPx(p.xv), yPx(p.v)) : ctx.lineTo(xPx(p.xv), yPx(p.v)));
  ctx.stroke();

  const curX = state.values[sc.xVar.key];
  const cx = xPx(curX);
  const cy = yPx(outMeta.fn(curSol));
  ctx.strokeStyle = T.cross; ctx.lineWidth = 1.3; ctx.setLineDash([4, 3]);
  ctx.beginPath(); ctx.moveTo(cx, padT); ctx.lineTo(cx, padT + ph); ctx.stroke(); ctx.setLineDash([]);
  ctx.beginPath(); ctx.arc(cx, cy, 4.8, 0, Math.PI * 2);
  ctx.fillStyle = tok.opDot; ctx.fill(); ctx.lineWidth = 2; ctx.strokeStyle = tok.opRing; ctx.stroke();

  ctx.strokeStyle = T.axis; ctx.lineWidth = 1.1; ctx.strokeRect(padL, padT, pw, ph);
  ctx.font = "9.5px monospace"; ctx.fillStyle = T.label; ctx.textAlign = "right"; ctx.textBaseline = "middle";
  for (const v of yTicks.vals) {
    const ty = yPx(v);
    ctx.beginPath(); ctx.moveTo(padL, ty); ctx.lineTo(padL - 3.5, ty); ctx.stroke();
    ctx.fillText(outMeta.cFmt(v), padL - 5, ty);
  }
  // Round x ticks + explicit axis title with units on every plot.
  ctx.textBaseline = "top";
  for (const val of xTicks.vals) {
    const tx = xPx(val);
    ctx.beginPath(); ctx.moveTo(tx, padT + ph); ctx.lineTo(tx, padT + ph + 3.5); ctx.stroke();
    const frac = (val - sc.xVar.min) / (sc.xVar.max - sc.xVar.min);
    ctx.textAlign = frac <= 0.01 ? "left" : (frac >= 0.99 ? "right" : "center");
    ctx.fillText(fmtTickVal(val, xTicks.step), tx, padT + ph + 5);
  }
  ctx.font = "bold 10px sans-serif";
  ctx.fillStyle = T.label;
  ctx.textAlign = "center"; ctx.textBaseline = "top";
  ctx.fillText(axisTitle(sc.xVar), padL + pw / 2, padT + ph + 19);
  canvas.dataset.xAxisTitle = axisTitle(sc.xVar);
}

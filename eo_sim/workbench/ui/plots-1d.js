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
    // Deep Graphite (Control Room HMI): clean elevated feasible
    // window, veil+tint SOL/IOW regions, ZERO cross-hatching.
    return {
      dark: true,
      bgApp: "#0B0F14", bgCard: "#111720", bg: "#141B24",
      grid: "#263342", feasible: "#1A242F",
      feasibleTint: "rgba(45,212,191,0.05)",
      majStroke: "#8AB4D6", majPillBg: "rgba(15,22,32,0.95)",
      majPillFg: "#E6EEF6", majPillBd: "#3A5068",
      minStroke: "#4E6A85", minPillBg: "rgba(15,22,32,0.95)",
      minPillFg: "#E6EEF6", minPillBd: "#3A5068",
      iowStroke: "#E5A83B", iowFill: "rgba(229,168,59,0.10)",
      iowHatch: "rgba(229,168,59,0.10)",
      solStroke: "#E86B74", solFill: "rgba(220,76,86,0.09)",
      solVeil: "rgba(12,16,22,0.55)", solHatch: "rgba(220,76,86,0.09)",
      floodStroke: "#E86B74", floodFill: "rgba(220,76,86,0.09)",
      h2oStroke: "#7AA8E8", h2oFill: "rgba(122,168,232,0.08)",
      badgeBadBg: "rgba(42,20,24,0.95)", badgeBadFg: "#F9B4B9",
      badgeWarnBg: "rgba(38,30,15,0.95)", badgeWarnFg: "#F5D082",
      badgeH2oBg: "rgba(19,31,46,0.95)", badgeH2oFg: "#B8D4F7",
      curve: "#38BDF8",
      opDot: "#38BDF8", opRing: "#E0F2FE", opHalo: "#0B0F14",
      crosshair: "rgba(56,189,248,0.55)",
      axisInk: "#A7B8CC", titleInk: "#D7E3F0"
    };
  }
  return {
    dark: false,
    bgApp: "#F1F5F9", bgCard: "#FFFFFF", bg: "#EEF2F7",
    grid: "rgba(15,23,42,0.10)", feasible: "#FFFFFF",
    feasibleTint: "rgba(13,148,136,0.04)",
    majStroke: "#1E3A5F", majPillBg: "rgba(255,255,255,0.95)",
    majPillFg: "#0F172A", majPillBd: "#64748B",
    minStroke: "#4A6582", minPillBg: "rgba(255,255,255,0.95)",
    minPillFg: "#1E293B", minPillBd: "#64748B",
    iowStroke: "#B45309", iowFill: "rgba(217,119,6,0.12)",
    iowHatch: "rgba(217,119,6,0.12)",
    solStroke: "#B91C1C", solFill: "rgba(220,38,38,0.10)",
    solVeil: "rgba(255,255,255,0.25)", solHatch: "rgba(220,38,38,0.10)",
    floodStroke: "#B91C1C", floodFill: "rgba(220,38,38,0.10)",
    h2oStroke: "#1D4ED8", h2oFill: "rgba(37,99,235,0.10)",
    badgeBadBg: "rgba(254,226,226,0.95)", badgeBadFg: "#7F1D1D",
    badgeWarnBg: "rgba(254,243,199,0.95)", badgeWarnFg: "#713F12",
    badgeH2oBg: "rgba(219,234,254,0.95)", badgeH2oFg: "#1E3A8A",
    curve: "#1456C8",
    opDot: "#0284C7", opRing: "#FFFFFF", opHalo: "#0F172A",
    crosshair: "rgba(2,132,199,0.55)",
    axisInk: "#334155", titleInk: "#0F172A"
  };
}

// Badge colours by constraint family (Flood SOL / IOW / H2O SOL),
// shared by the 1D limit tags and the 2D constraint badges.
export function badgeStyle(tok, label, kind) {
  const l = String(label || "");
  if (/H\u2082O|H2O/.test(l)) return { bg: tok.badgeH2oBg, fg: tok.badgeH2oFg, stroke: tok.h2oStroke, fill: tok.h2oFill };
  if (kind === "bad") return { bg: tok.badgeBadBg, fg: tok.badgeBadFg, stroke: tok.floodStroke, fill: tok.floodFill };
  return { bg: tok.badgeWarnBg, fg: tok.badgeWarnFg, stroke: tok.iowStroke, fill: tok.iowFill };
}

// Clean canvas axis title: drop the "(X)"/"(Y)" role suffix, keep unit.
export function cleanAxisTitle(v) {
  return axisTitle(v).replace(/ \([XY]\)(?= \()/, "").replace(/ \([XY]\)$/, "");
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
    "--op-dot": tok.opDot, "--op-ring": tok.opRing,
    "--bg-app": tok.bgApp, "--bg-card": tok.bgCard, "--bg-plot": tok.bg,
    "--grid-major": tok.grid, "--feasible-window": tok.feasible,
    "--iow-fill": tok.iowFill, "--sol-fill": tok.solFill,
    "--h2o-stroke": tok.h2oStroke, "--crosshair": tok.crosshair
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
  const padL = 62, padR = 12, padT = 10, padB = 42;
  const pw = Math.max(60, w - padL - padR);
  const ph = Math.max(50, h - padT - padB);
  canvas._plotBox = { ox: padL, oy: padT, pw, ph };

  ctx.clearRect(0, 0, w, h);
  ctx.fillStyle = tok.bg;
  ctx.fillRect(0, 0, w, h);
  // Clean elevated feasible window (no hatching in either theme).
  ctx.fillStyle = tok.feasible;
  ctx.fillRect(padL, padT, pw, ph);
  ctx.fillStyle = tok.feasibleTint;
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
    {
      // SOL: dark veil + tint. IOW: amber tint. No hatching.
      const ry = isLow ? py : padT;
      const rh = isLow ? Math.max(0, padT + ph - py) : Math.max(0, py - padT);
      if (isBad) { ctx.fillStyle = tok.solVeil; ctx.fillRect(padL, ry, pw, rh); }
      ctx.fillStyle = isBad ? tok.solFill : tok.iowFill;
      ctx.fillRect(padL, ry, pw, rh);
    }
    const col = isBad ? tok.solStroke : tok.iowStroke;
    ctx.strokeStyle = col;
    ctx.lineWidth = isBad ? 2 : 1.5;
    ctx.setLineDash(isBad ? [] : [5, 3]);
    ctx.beginPath(); ctx.moveTo(padL, py); ctx.lineTo(padL + pw, py); ctx.stroke();
    ctx.setLineDash([]);

    const tag = `${isBad ? "SOL" : "IOW"} ${outMeta.cFmt(val)}`;
    ctx.font = "600 10.5px sans-serif";
    const tw = ctx.measureText(tag).width + 9;
    const tx = clamp(isBad ? (padL + pw - tw - 4) : (padL + 4),
      padL + 2, Math.max(padL + 2, padL + pw - tw - 2));
    const ty = clamp(py - 9, padT + 9, padT + ph - 9);
    const bs = badgeStyle(tok, outMeta.label, isBad ? "bad" : "warn");
    ctx.fillStyle = bs.bg;
    ctx.fillRect(tx, ty - 8, tw, 16);
    ctx.strokeStyle = col; ctx.lineWidth = 0.9;
    ctx.strokeRect(tx, ty - 8, tw, 16);
    ctx.fillStyle = bs.fg;
    ctx.textAlign = "center"; ctx.textBaseline = "middle";
    ctx.fillText(tag, tx + tw / 2, ty + 0.5);
  };
  drawHLimit(outMeta.warn, false, false);
  drawHLimit(outMeta.warnLow, false, true);
  drawHLimit(outMeta.bad, true, false);
  drawHLimit(outMeta.badLow, true, true);

  ctx.strokeStyle = tok.curve; ctx.lineWidth = 2.4;
  ctx.beginPath();
  pts.forEach((p, idx) => idx === 0 ? ctx.moveTo(xPx(p.xv), yPx(p.v)) : ctx.lineTo(xPx(p.xv), yPx(p.v)));
  ctx.stroke();

  const curX = state.values[sc.xVar.key];
  const cx = xPx(curX);
  const cy = yPx(outMeta.fn(curSol));
  ctx.strokeStyle = tok.crosshair; ctx.lineWidth = 1.3; ctx.setLineDash([4, 3]);
  ctx.beginPath(); ctx.moveTo(cx, padT); ctx.lineTo(cx, padT + ph); ctx.stroke(); ctx.setLineDash([]);
  ctx.beginPath(); ctx.arc(cx, cy, 7, 0, Math.PI * 2);
  ctx.fillStyle = tok.opHalo; ctx.fill();
  ctx.beginPath(); ctx.arc(cx, cy, 4.8, 0, Math.PI * 2);
  ctx.fillStyle = tok.opDot; ctx.fill(); ctx.lineWidth = 2; ctx.strokeStyle = tok.opRing; ctx.stroke();
  canvas.dataset.opDot = JSON.stringify({ x: Math.round(cx), y: Math.round(cy) });

  ctx.strokeStyle = T.axis; ctx.lineWidth = 1.1; ctx.strokeRect(padL, padT, pw, ph);
  ctx.font = "11px monospace"; ctx.fillStyle = tok.axisInk; ctx.textAlign = "right"; ctx.textBaseline = "middle";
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
  ctx.font = "600 12px sans-serif";
  ctx.fillStyle = tok.titleInk;
  ctx.textAlign = "center"; ctx.textBaseline = "top";
  ctx.fillText(cleanAxisTitle(sc.xVar), padL + pw / 2, padT + ph + 21);
  canvas.dataset.xAxisTitle = cleanAxisTitle(sc.xVar);
  // Y-axis title with unit (response label carries the unit).
  // Shorten an over-long y title rather than clip it (SEI label).
  let yTitle = outMeta.label || "";
  for (const cand of [yTitle, yTitle.replace(" MeOH", ""), outMeta.short || yTitle]) {
    yTitle = cand;
    if (ctx.measureText(cand).width <= ph - 4) break;
  }
  ctx.save();
  ctx.translate(13, padT + ph / 2);
  ctx.rotate(-Math.PI / 2);
  ctx.textAlign = "center"; ctx.textBaseline = "middle";
  ctx.fillText(yTitle, 0, 0);
  ctx.restore();
  canvas.dataset.yAxisTitle = yTitle;
}

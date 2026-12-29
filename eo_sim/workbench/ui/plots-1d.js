// Pure 1D sensitivity curve canvas renderer (zero direct solver calls)
// Wave 5: light-only clean paper, strict 1:1 square inner plot box,
// unshaded interior, 3.5px right-edge severity rail, regime-colored
// curve segments. Shared palette/geometry helpers for plots-2d.js.
import { clamp, fmtTickVal, axisTitle } from "../data/formatters.js";
import { state } from "./state.js";

// Approved contour palettes (HANDOFF_SPEC Section 5.3). State names
// are exactly whisper | ink | rdbu; whisper is the default.
export const PLOT_PALETTES = {
  whisper: [[255,255,255],[244,249,255],[226,239,254],[202,226,252],[174,209,248]],
  ink: [[255,255,255],[255,255,255]],
  rdbu: [[186,218,248],[226,240,252],[255,255,255],[253,231,235],[246,192,202]]
};

export function resolvePaletteName(explicit) {
  const cand = explicit || state.palette ||
    (typeof document !== "undefined" && document.documentElement.dataset.palette) ||
    "whisper";
  return Object.prototype.hasOwnProperty.call(PLOT_PALETTES, cand) ? cand : "whisper";
}

// Interpolated palette color at t in [0,1] as an rgb() string.
export function paletteColor(name, t) {
  const stops = PLOT_PALETTES[resolvePaletteName(name)];
  const x = clamp(Number.isFinite(t) ? t : 0, 0, 1) * (stops.length - 1);
  const i = Math.min(stops.length - 2, Math.floor(x));
  const f = x - i;
  const a = stops[i], b = stops[i + 1];
  const c = a.map((v, k) => Math.round(v + (b[k] - v) * f));
  return "rgb(" + c[0] + "," + c[1] + "," + c[2] + ")";
}

// Light-only plot tokens (Daylight Engineering Paper): the
// canonical theme is light, so every draw uses these values.
export function plotTokens() {
  return {
    bgApp: "#f8fafc", bgCard: "#ffffff", bg: "#ffffff",
    grid: "rgba(15,23,42,0.08)", axis: "#94a3b8", feasible: "#ffffff",
    majStroke: "#153257", majPillBg: "rgba(255,255,255,0.92)",
    majPillFg: "#153257", majPillBd: "rgba(21,50,87,0.35)",
    minStroke: "#153257", minPillBg: "rgba(255,255,255,0.92)",
    minPillFg: "#153257", minPillBd: "rgba(21,50,87,0.25)",
    iowStroke: "#b45309", solStroke: "#b91c1c", solStroke2d: "#dc2626",
    floodStroke: "#b91c1c", h2oStroke: "#1d4ed8",
    badgeBadBg: "rgba(254,226,226,0.95)", badgeBadFg: "#7f1d1d",
    badgeWarnBg: "rgba(254,243,199,0.95)", badgeWarnFg: "#713f12",
    badgeH2oBg: "rgba(219,234,254,0.95)", badgeH2oFg: "#1e3a8a",
    curveSafe: "#1d4ed8", curveIow: "#b45309", curveSol: "#b91c1c",
    curve: "#1d4ed8", peak: "#15803d",
    railSafe: "rgba(15,23,42,0.09)", railIow: "#b45309", railSol: "#b91c1c",
    opDot: "#1d4ed8", opRing: "#ffffff", opHalo: "#ffffff",
    crosshair: "rgba(29,78,216,0.45)",
    axisInk: "#334155", titleInk: "#0f172a"
  };
}

// Badge colours by constraint family, shared by 1D tags and 2D badges.
export function badgeStyle(tok, label, kind) {
  const l = String(label || "");
  if (/H\u2082O|H2O/.test(l)) return { bg: tok.badgeH2oBg, fg: tok.badgeH2oFg, stroke: tok.h2oStroke };
  if (kind === "bad") return { bg: tok.badgeBadBg, fg: tok.badgeBadFg, stroke: tok.floodStroke };
  return { bg: tok.badgeWarnBg, fg: tok.badgeWarnFg, stroke: tok.iowStroke };
}

// Clean canvas axis title: drop the (X)/(Y) role suffix, keep unit.
export function cleanAxisTitle(v) {
  return axisTitle(v).replace(/ \([XY]\)(?= \()/, "").replace(/ \([XY]\)$/, "");
}

// Mirror tokens into CSS custom properties on the canvas element.
export function applyPlotCssVars(el, tok) {
  if (!el || !el.style) return;
  const vars = {
    "--plot-bg": tok.bg, "--plot-grid": tok.grid, "--plot-axis": tok.axis,
    "--contour-maj-stroke": tok.majStroke,
    "--contour-maj-pill-bg": tok.majPillBg,
    "--contour-maj-pill-fg": tok.majPillFg,
    "--contour-maj-pill-bd": tok.majPillBd,
    "--contour-min-stroke": tok.minStroke,
    "--contour-min-pill-bg": tok.minPillBg,
    "--contour-min-pill-fg": tok.minPillFg,
    "--iow-stroke": tok.iowStroke, "--sol-stroke": tok.solStroke,
    "--op-dot": tok.opDot, "--op-ring": tok.opRing,
    "--bg-app": tok.bgApp, "--bg-card": tok.bgCard, "--bg-plot": tok.bg,
    "--grid-major": tok.grid, "--feasible-window": tok.feasible,
    "--h2o-stroke": tok.h2oStroke, "--crosshair": tok.crosshair
  };
  for (const [k, v] of Object.entries(vars)) el.style.setProperty(k, v);
}

// Clean round axis ticks: nice 1-2-5 values inside [min, max].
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

// Strict 1:1 square inner plot box centred in the padded area.
// Card-level square sizing is container-query CSS (Track 1); this
// guarantees the drawn plot area is pixel-exact square regardless.
export function squarePlotBox(w, h, padL, padR, padT, padB) {
  const availW = Math.max(55, w - padL - padR);
  const availH = Math.max(55, h - padT - padB);
  const side = Math.min(availW, availH);
  return {
    ox: Math.floor(padL + (availW - side) / 2),
    oy: Math.floor(padT + (availH - side) / 2),
    side, pw: side, ph: side
  };
}

// Regime of a response value against IOW (warn) / SOL (bad) limits,
// high-side and low-side. Returns safe | iow | sol.
export function regimeOf(outMeta, v) {
  if (!Number.isFinite(v)) return "safe";
  if (outMeta.bad !== undefined && v >= outMeta.bad) return "sol";
  if (outMeta.badLow !== undefined && v <= outMeta.badLow) return "sol";
  if (outMeta.warn !== undefined && v >= outMeta.warn) return "iow";
  if (outMeta.warnLow !== undefined && v <= outMeta.warnLow) return "iow";
  return "safe";
}

export function regimeColor(tok, regime) {
  return regime === "sol" ? tok.curveSol : regime === "iow" ? tok.curveIow : tok.curveSafe;
}

export function draw1DCurvePlot(canvas, sc, outMeta, curve, curSol, showXTicks) {
  const tok = plotTokens();
  applyPlotCssVars(canvas, tok);
  canvas.dataset.plotTheme = "light";
  canvas.dataset.palette = resolvePaletteName();
  const { ctx, w, h } = setupHiDpiCanvas(canvas);
  const box = squarePlotBox(w, h, 70, 12, 10, 42);
  const padL = box.ox, padT = box.oy, pw = box.pw, ph = box.ph;
  canvas._plotBox = { ox: padL, oy: padT, pw, ph, size: box.side };
  canvas.dataset.squareSide = String(Math.round(box.side));

  // Unshaded clean paper: pure white interior, no shaded bands.
  ctx.clearRect(0, 0, w, h);
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, w, h);
  ctx.fillRect(padL, padT, pw, ph);

  const pts = curve.pts;
  let yMin = curve.yMin;
  let yMax = curve.yMax;
  if (outMeta.warn !== undefined) { yMax = Math.max(yMax, outMeta.warn * 1.03); yMin = Math.min(yMin, outMeta.warn * 0.97); }
  if (outMeta.bad !== undefined) { yMax = Math.max(yMax, outMeta.bad * 1.04); }
  if (outMeta.badLow !== undefined) { yMin = Math.min(yMin, outMeta.badLow * 0.96); }
  if (outMeta.warnLow !== undefined) { yMin = Math.min(yMin, outMeta.warnLow * 0.97); }
  const yPad = (yMax - yMin) * 0.12 || 1;
  yMin -= yPad; yMax += yPad;

  const xPx = x => padL + ((x - sc.xVar.min) / (sc.xVar.max - sc.xVar.min)) * pw;
  const yPx = y => padT + (1 - (y - yMin) / (yMax - yMin)) * ph;
  const yClampPx = y => clamp(yPx(y), padT, padT + ph);

  // Two subtle horizontal gridlines only.
  ctx.strokeStyle = tok.grid; ctx.lineWidth = 1;
  for (const frac of [1 / 3, 2 / 3]) {
    const gy = padT + frac * ph;
    ctx.beginPath(); ctx.moveTo(padL, gy); ctx.lineTo(padL + pw, gy); ctx.stroke();
  }

  const hasLimits = [outMeta.warn, outMeta.warnLow, outMeta.bad, outMeta.badLow]
    .some(v => v !== undefined);
  const railX = padL + pw - 3.5;
  canvas.dataset.severityRail = hasLimits ? "3.5" : "0";

  // Threshold hairlines terminating at railX - 3, 8.5px labels above.
  const drawHairline = (val, isBad) => {
    if (val === undefined || val < yMin || val > yMax) return;
    const py = yPx(val);
    ctx.strokeStyle = isBad ? tok.solStroke : tok.iowStroke;
    ctx.lineWidth = isBad ? 1.3 : 1.15;
    ctx.setLineDash(isBad ? [] : [4, 3]);
    ctx.beginPath(); ctx.moveTo(padL, py); ctx.lineTo(railX - 3, py); ctx.stroke();
    ctx.setLineDash([]);
    const tag = (isBad ? "SOL " : "IOW ") + outMeta.cFmt(val);
    ctx.font = "600 8.5px sans-serif";
    ctx.textAlign = "right"; ctx.textBaseline = "bottom";
    const lx = railX - 5, ly = Math.max(padT + 9, py - 2);
    ctx.fillStyle = "rgba(255,255,255,0.92)";
    const tw = ctx.measureText(tag).width;
    ctx.fillRect(lx - tw - 2, ly - 10, tw + 4, 11);
    ctx.fillStyle = isBad ? tok.solStroke : tok.iowStroke;
    ctx.fillText(tag, lx, ly);
  };
  drawHairline(outMeta.warn, false);
  drawHairline(outMeta.warnLow, false);
  drawHairline(outMeta.bad, true);
  drawHairline(outMeta.badLow, true);

  // Regime-colored curve, segment by segment.
  ctx.lineWidth = 2.2; ctx.lineCap = "round"; ctx.lineJoin = "round";
  for (let i = 1; i < pts.length; i++) {
    const mid = (pts[i - 1].v + pts[i].v) / 2;
    ctx.strokeStyle = regimeColor(tok, regimeOf(outMeta, mid));
    ctx.beginPath();
    ctx.moveTo(xPx(pts[i - 1].xv), yPx(pts[i - 1].v));
    ctx.lineTo(xPx(pts[i].xv), yPx(pts[i].v));
    ctx.stroke();
  }
  ctx.lineCap = "butt";

  // Right-edge severity rail: 3.5px vertical bar, safe/IOW/SOL spans.
  if (hasLimits) {
    ctx.fillStyle = tok.railSafe;
    ctx.fillRect(railX, padT, 3.5, ph);
    const span = (vLo, vHi, color) => {
      const top = yClampPx(vHi), bot = yClampPx(vLo);
      if (bot > top) { ctx.fillStyle = color; ctx.fillRect(railX, top, 3.5, bot - top); }
    };
    if (outMeta.warn !== undefined) span(outMeta.warn, outMeta.bad !== undefined ? outMeta.bad : yMax, tok.railIow);
    if (outMeta.bad !== undefined) span(outMeta.bad, yMax, tok.railSol);
    if (outMeta.warnLow !== undefined) span(outMeta.badLow !== undefined ? outMeta.badLow : yMin, outMeta.warnLow, tok.railIow);
    if (outMeta.badLow !== undefined) span(yMin, outMeta.badLow, tok.railSol);
  }

  // Base-case ghost circle at the base x value (interpolated curve y).
  const interpY = x => {
    if (!pts.length) return NaN;
    if (x <= pts[0].xv) return pts[0].v;
    for (let i = 1; i < pts.length; i++) {
      if (x <= pts[i].xv) {
        const a = pts[i - 1], b = pts[i];
        const t = (x - a.xv) / Math.max(1e-12, b.xv - a.xv);
        return a.v + (b.v - a.v) * t;
      }
    }
    return pts[pts.length - 1].v;
  };
  if (sc.xVar.base !== undefined && pts.length) {
    const bx = xPx(sc.xVar.base), by = yPx(interpY(sc.xVar.base));
    ctx.beginPath(); ctx.arc(bx, by, 4.5, 0, Math.PI * 2);
    ctx.fillStyle = "#ffffff"; ctx.fill();
    ctx.lineWidth = 1.6; ctx.strokeStyle = "#475569"; ctx.stroke();
    canvas.dataset.baseMarker = "ghost";
  }

  // Peak optimum diamond on non-monotonic Margin / Conv. curves.
  canvas.dataset.peakMarker = "";
  if ((outMeta.id === "margin" || outMeta.id === "conv") && pts.length > 4) {
    let pk = 0;
    for (let i = 1; i < pts.length; i++) if (pts[i].v > pts[pk].v) pk = i;
    const range = Math.max(...pts.map(p => p.v)) - Math.min(...pts.map(p => p.v));
    const interior = pk > 0 && pk < pts.length - 1;
    const aboveEnds = pts[pk].v > Math.max(pts[0].v, pts[pts.length - 1].v) + 0.02 * (range || 1);
    if (interior && aboveEnds) {
      const px = xPx(pts[pk].xv), py = yPx(pts[pk].v), r = 5;
      ctx.beginPath();
      ctx.moveTo(px, py - r); ctx.lineTo(px + r, py);
      ctx.lineTo(px, py + r); ctx.lineTo(px - r, py);
      ctx.closePath();
      ctx.fillStyle = tok.peak; ctx.fill();
      ctx.lineWidth = 1.2; ctx.strokeStyle = "#ffffff"; ctx.stroke();
      canvas.dataset.peakMarker = "diamond";
    }
  }

  // Live operating point with dashed drop-lines to both axes.
  const curX = state.values[sc.xVar.key];
  const curV = outMeta.fn(curSol);
  const cx = xPx(curX), cy = yPx(curV);
  const liveRegime = regimeOf(outMeta, curV);
  canvas.dataset.regime = liveRegime;
  ctx.strokeStyle = tok.crosshair; ctx.lineWidth = 1; ctx.setLineDash([4, 3]);
  ctx.beginPath();
  ctx.moveTo(cx, cy); ctx.lineTo(cx, padT + ph);
  ctx.moveTo(padL, cy); ctx.lineTo(cx, cy);
  ctx.stroke(); ctx.setLineDash([]);
  ctx.beginPath(); ctx.arc(cx, cy, 5, 0, Math.PI * 2);
  ctx.fillStyle = regimeColor(tok, liveRegime); ctx.fill();
  ctx.lineWidth = 2; ctx.strokeStyle = "#ffffff"; ctx.stroke();
  canvas.dataset.opDot = JSON.stringify({ x: Math.round(cx), y: Math.round(cy) });

  // Despined open-L frame: left and bottom spines only, 1px.
  ctx.strokeStyle = tok.axis; ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(padL, padT); ctx.lineTo(padL, padT + ph); ctx.lineTo(padL + pw, padT + ph);
  ctx.stroke();

  const xTicks = cleanTicks(sc.xVar.min, sc.xVar.max, 4);
  const yTicks = cleanTicks(yMin, yMax, 4);
  ctx.font = "11px monospace"; ctx.fillStyle = tok.axisInk;
  ctx.textAlign = "right"; ctx.textBaseline = "middle";
  for (const v of yTicks.vals) {
    const ty = yPx(v);
    ctx.beginPath(); ctx.moveTo(padL, ty); ctx.lineTo(padL - 3.5, ty); ctx.stroke();
    ctx.fillText(outMeta.cFmt(v), padL - 5, ty);
  }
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
  let yTitle = outMeta.label || "";
  for (const cand of [yTitle, yTitle.replace(" MeOH", ""), outMeta.short || yTitle]) {
    yTitle = cand;
    if (ctx.measureText(cand).width <= ph - 8) break;
  }
  // Guarantee the rotated Y title fits the plot height (900x700
  // left-edge clipping): shrink the font, then ellipsize, rather
  // than letting either end run off the canvas.
  let yFontPx = 12;
  while (yFontPx > 9 && ctx.measureText(yTitle).width > ph - 8) {
    yFontPx -= 1;
    ctx.font = `600 ${yFontPx}px sans-serif`;
  }
  while (yTitle.length > 4 && ctx.measureText(yTitle).width > ph - 8) {
    yTitle = yTitle.slice(0, -2).trimEnd() + "\u2026";
  }
  ctx.save();
  ctx.translate(14, padT + ph / 2);
  ctx.rotate(-Math.PI / 2);
  ctx.textAlign = "center"; ctx.textBaseline = "middle";
  ctx.fillText(yTitle, 0, 0);
  ctx.restore();
  canvas.dataset.yAxisTitle = yTitle;
}

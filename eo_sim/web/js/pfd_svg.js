// ISO 10628-2 style vector equipment glyphs for the flowsheet.
// Line-art symbols drawn inside each unit's existing geometry box,
// with standardized port anchors at the box edge midpoints. The
// flowsheet keeps ownership of labels, selection, and pin badges;
// this module only draws the equipment outline and internals.
const esc = s => String(s).replace(/[&<>"]/g,
  c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

// Equipment tag and symbol kind per flowsheet unit id. Tags follow
// the plant numbering: R reactors, C compressors, E exchangers,
// V vessels, T columns, VLV valves.
export const UNIT_TAGS = {
  "ng-compressor": ["C-401", "compressor"],
  "feed-preheater": ["E-401", "exchanger"],
  "reformer": ["R-401", "reactor-fired"],
  "atr": ["R-402", "reactor"],
  "whb-cooler": ["E-402", "exchanger"],
  "syngas-separator": ["V-401", "vessel"],
  "co2-mixer": ["MX-401", "mixer"],
  "syngas-compressor": ["C-403", "compressor"],
  "loop-mixer": ["MX-402", "mixer"],
  "converter": ["R-403", "reactor-bed"],
  "effluent-cooler": ["E-403B", "exchanger"],
  "flash": ["V-402", "vessel"],
  "purge-splitter": ["SP-401", "splitter"],
  "recycle-compressor": ["C-404", "compressor"],
  "letdown": ["VLV-401", "valve"],
  "t401": ["T-401", "column"],
  "t402": ["T-402", "column"],
  "product-cooler": ["E-404", "exchanger"],
};

export function auxKind(label) {
  const text = String(label).toLowerCase();
  if (text.includes("compressor")) return "compressor";
  if (text.includes("condenser")) return "condenser";
  if (text.includes("reboiler")) return "reboiler";
  if (text.includes("drum")) return "drum";
  if (text.includes("pump")) return "pump";
  return "exchanger";
}

function ports(x, y, w, h) {
  const pts = [[x, y + h / 2], [x + w, y + h / 2],
               [x + w / 2, y], [x + w / 2, y + h]];
  return pts.map(([px, py]) =>
    `<circle class="port-anchor" cx="${px}" cy="${py}" r="4"/>`)
    .join("");
}

function column(x, y, w, h, uid) {
  const cx = x + w / 2, rx = Math.min(w / 2 - 8, 62);
  const top = y + 14, bottom = y + h - 14;
  let trays = "";
  for (let ty = top + 52; ty < bottom - 26; ty += 30) {
    trays += `<line class="glyph-internal" x1="${cx - rx + 6}" ` +
      `y1="${ty}" x2="${cx + rx - 6}" y2="${ty}"/>` +
      `<line class="glyph-internal" x1="${cx - rx + 6}" y1="${ty}" ` +
      `x2="${cx - rx + 6}" y2="${ty + 9}"/>`;
  }
  return `<path class="glyph-outline" d="M${cx - rx},${top + 26} ` +
    `Q${cx},${top - 16} ${cx + rx},${top + 26} ` +
    `L${cx + rx},${bottom - 26} Q${cx},${bottom + 16} ` +
    `${cx - rx},${bottom - 26} Z"/>` + trays +
    `<line class="glyph-nozzle" x1="${cx}" y1="${y}" x2="${cx}" ` +
    `y2="${top + 4}"/>` +
    `<line class="glyph-nozzle" x1="${cx}" y1="${bottom - 4}" ` +
    `x2="${cx}" y2="${y + h}"/>` +
    `<line class="glyph-nozzle" x1="${x}" ` +
    `y1="${y + h * 0.436}" ` +
    `x2="${cx - rx}" y2="${y + h * 0.436}"/>` +
    `<line class="glyph-nozzle" x1="${cx + rx}" y1="${y + h * 0.256}" ` +
    `x2="${x + w}" y2="${y + h * 0.256}"/>`;
}

function reactor(x, y, w, h, kind) {
  const cx = x + w / 2, cy = y + h / 2;
  const rx = w / 2 - 10, ry = h / 2 - 8;
  let internals = "";
  if (kind === "reactor-bed") {
    for (let i = -2; i <= 2; i++) {
      internals += `<line class="glyph-internal" ` +
        `x1="${cx + i * rx / 3}" y1="${cy - ry + 12}" ` +
        `x2="${cx + i * rx / 3}" y2="${cy + ry - 12}"/>`;
    }
  } else if (kind === "reactor-fired") {
    internals = `<path class="glyph-internal" d="M${x + 16},${y + h - 14} ` +
      `l10,-16 l10,16 l10,-16 l10,16 l10,-16 l10,16 ` +
      `l10,-16 l10,16 l10,-16 l10,16"/>` +
      `<line class="glyph-internal" x1="${x + 14}" y1="${cy - 6}" ` +
      `x2="${x + w - 14}" y2="${cy - 6}"/>`;
  } else {
    internals = `<circle class="glyph-internal-fill" cx="${cx}" ` +
      `cy="${cy}" r="${Math.min(rx, ry) * 0.42}"/>`;
  }
  return `<rect class="glyph-outline" x="${x + 6}" y="${y + 6}" ` +
    `width="${w - 12}" height="${h - 12}" rx="${Math.min(26, ry)}"/>` +
    internals;
}

function compressor(x, y, w, h, uid) {
  const cx = x + w / 2, cy = y + h / 2, r = Math.min(w, h) / 2 - 8;
  const nozzle = (x1, y1, x2, y2) =>
    `<line class="glyph-nozzle" x1="${x1}" y1="${y1}" x2="${x2}" ` +
    `y2="${y2}"/>`;
  const west = nozzle(x, cy, cx - r, cy);
  const east = nozzle(cx + r, cy, x + w, cy);
  const north = nozzle(cx, cy - r, cx, y);
  const south = nozzle(cx, cy + r, cx, y + h);
  const ports = uid === "recycle-compressor" ? east + south
    : (uid === "syngas-compressor" || uid === "ng-compressor")
      ? west + east : west + north;
  return `<circle class="glyph-outline" cx="${cx}" cy="${cy}" ` +
    `r="${r}"/>` +
    `<path class="glyph-internal" d="M${cx - r * 0.55},${cy + r * 0.6} ` +
    `L${cx + r * 0.55},${cy + r * 0.6} L${cx + r * 0.3},${cy - r * 0.6} ` +
    `L${cx - r * 0.3},${cy - r * 0.6} Z"/>` + ports;
}

function exchanger(x, y, w, h, kind) {
  const cx = x + w / 2, cy = y + h / 2, r = Math.min(w, h) / 2 - 8;
  let inner = `<path class="glyph-internal" d="M${cx - r * 0.7},${cy} ` +
    `l${r * 0.35},${-r * 0.55} l${r * 0.35},${r * 1.1} ` +
    `l${r * 0.35},${-r * 1.1} l${r * 0.35},${r * 0.55}"/>`;
  if (kind === "condenser" || kind === "reboiler") {
    inner += `<path class="glyph-internal" d="M${x + 12},${y + h - 12} ` +
      `q8,-14 16,0 q8,14 16,0 q8,-14 16,0 q8,14 16,0"/>`;
  }
  return `<rect class="glyph-outline" x="${x + 6}" y="${y + 6}" ` +
    `width="${w - 12}" height="${h - 12}" rx="10"/>` + inner +
    `<line class="glyph-nozzle" x1="${x}" y1="${cy}" x2="${x + 6}" ` +
    `y2="${cy}"/>` +
    `<line class="glyph-nozzle" x1="${x + w - 6}" y1="${cy}" ` +
    `x2="${x + w}" y2="${cy}"/>`;
}

function vessel(x, y, w, h, uid) {
  const cx = x + w / 2;
  const rx = h < 90 ? h * 0.32
    : Math.min(w / 2 - 10, Math.max(24, h * 0.42));
  const head = Math.min(22, h * 0.22);
  const top = y + 10, bottom = y + h - 10;
  const level = y + h * 0.68;
  return `<path class="glyph-outline" d="M${cx - rx},${top + head} ` +
    `Q${cx},${top - 14} ${cx + rx},${top + head} L${cx + rx},${bottom - head} ` +
    `Q${cx},${bottom + 14} ${cx - rx},${bottom - head} Z"/>` +
    `<path class="glyph-liquid" d="M${cx - rx + 3},${level} ` +
    `L${cx + rx - 3},${level} L${cx + rx - 3},${bottom - head - 2} ` +
    `Q${cx},${bottom + 10} ${cx - rx + 3},${bottom - head - 2} Z"/>` +
    `<line class="glyph-internal" x1="${cx - rx + 3}" y1="${level}" ` +
    `x2="${cx + rx - 3}" y2="${level}"/>` +
    `<line class="glyph-nozzle" x1="${x}" y1="${y + h * 0.72}" ` +
    `x2="${cx - rx}" y2="${y + h * 0.72}"/>` +
    (uid === "flash"
      ? `<line class="glyph-nozzle" x1="${cx}" y1="${y}" ` +
        `x2="${cx}" y2="${top + 4}"/>`
      : `<line class="glyph-nozzle" x1="${cx + rx}" ` +
        `y1="${y + h * 0.72}" x2="${x + w}" y2="${y + h * 0.72}"/>`) +
    `<line class="glyph-nozzle" x1="${cx}" y1="${bottom - 4}" ` +
    `x2="${cx}" y2="${y + h}"/>`;
}

function kettle(x, y, w, h) {
  const cy = y + h / 2, ry = h / 2 - 6;
  let bundle = "";
  for (let i = 0; i < 3; i++) {
    bundle += `<circle class="glyph-internal" cx="${x + 22 + i * 16}" ` +
      `cy="${cy + 6}" r="6"/>`;
  }
  return `<rect class="glyph-outline" x="${x + 4}" y="${cy - ry}" ` +
    `width="${w - 8}" height="${2 * ry}" rx="${ry}"/>` + bundle +
    `<line class="glyph-internal" x1="${x + w - 26}" y1="${cy - ry + 8}" ` +
    `x2="${x + w - 26}" y2="${cy + ry - 6}"/>` +
    `<line class="glyph-internal" x1="${x + 10}" y1="${cy - 4}" ` +
    `x2="${x + w - 12}" y2="${cy - 4}"/>`;
}

function drum(x, y, w, h) {
  const cy = y + h / 2, ry = h / 2 - 8;
  return `<rect class="glyph-outline" x="${x + 6}" y="${cy - ry}" ` +
    `width="${w - 12}" height="${2 * ry}" rx="${ry}"/>` +
    `<line class="glyph-internal" x1="${x + 12}" y1="${cy + ry * 0.25}" ` +
    `x2="${x + w - 12}" y2="${cy + ry * 0.25}"/>`;
}

function pump(x, y, w, h) {
  const cx = x + w / 2, cy = y + h / 2, r = Math.min(w, h) / 2 - 7;
  return `<circle class="glyph-outline" cx="${cx}" cy="${cy}" ` +
    `r="${r}"/>` +
    `<path class="glyph-internal-fill" d="M${cx},${cy - r * 0.72} ` +
    `L${cx + r * 0.66},${cy + r * 0.5} L${cx - r * 0.66},${cy + r * 0.5} Z"/>`;
}

function mixer(x, y, w, h) {
  const cx = x + w / 2, cy = y + h / 2, r = Math.min(w, h) / 2 - 8;
  return `<circle class="glyph-outline" cx="${cx}" cy="${cy}" ` +
    `r="${r}"/>` +
    `<line class="glyph-nozzle" x1="${x}" y1="${cy}" x2="${cx - r}" ` +
    `y2="${cy}"/>` +
    `<line class="glyph-nozzle" x1="${cx + r}" y1="${cy}" ` +
    `x2="${x + w}" y2="${cy}"/>` +
    `<line class="glyph-nozzle" x1="${cx}" y1="${cy - r}" x2="${cx}" ` +
    `y2="${y}"/>` +
    `<line class="glyph-internal" x1="${cx - r * 0.7}" ` +
    `y1="${cy - r * 0.7}" x2="${cx + r * 0.7}" y2="${cy + r * 0.7}"/>` +
    `<line class="glyph-internal" x1="${cx - r * 0.7}" ` +
    `y1="${cy + r * 0.7}" x2="${cx + r * 0.7}" y2="${cy - r * 0.7}"/>`;
}

function splitter(x, y, w, h) {
  const cx = x + w / 2, cy = y + h / 2;
  return `<line class="glyph-internal" x1="${x}" y1="${cy}" ` +
    `x2="${x + w}" y2="${cy}"/>` +
    `<line class="glyph-internal" x1="${cx}" y1="${cy}" ` +
    `x2="${cx}" y2="${y + h}"/>` +
    `<circle class="tee-dot" cx="${cx}" cy="${cy}" r="3"/>`;
}

function valve(x, y, w, h) {
  const cx = x + w / 2, cy = y + h / 2;
  const rx = Math.min(w / 2 - 10, 46), ry = Math.min(h / 2 - 10, 24);
  return `<path class="glyph-outline" d="M${cx - rx},${cy - ry} ` +
    `L${cx + rx},${cy + ry} L${cx + rx},${cy - ry} ` +
    `L${cx - rx},${cy + ry} Z"/>` +
    `<line class="glyph-nozzle" x1="${x}" y1="${cy}" ` +
    `x2="${cx - rx}" y2="${cy}"/>` +
    `<line class="glyph-nozzle" x1="${cx + rx}" y1="${cy}" ` +
    `x2="${x + w}" y2="${cy}"/>` +
    `<line class="glyph-nozzle" x1="${cx}" y1="${cy}" x2="${cx}" ` +
    `y2="${y + 8}"/>` +
    `<line class="glyph-internal" x1="${cx - 16}" y1="${y + 8}" ` +
    `x2="${cx + 16}" y2="${y + 8}"/>`;
}

const DRAW = {
  "column": column,
  "reactor": (x, y, w, h) => reactor(x, y, w, h, "reactor"),
  "reactor-fired": (x, y, w, h) => reactor(x, y, w, h, "reactor-fired"),
  "reactor-bed": (x, y, w, h) => reactor(x, y, w, h, "reactor-bed"),
  "compressor": (x, y, w, h, uid) => compressor(x, y, w, h, uid),
  "exchanger": (x, y, w, h) => exchanger(x, y, w, h, "exchanger"),
  "condenser": (x, y, w, h) => exchanger(x, y, w, h, "condenser"),
  "reboiler": kettle,
  "vessel": (x, y, w, h, uid) => vessel(x, y, w, h, uid),
  "drum": drum,
  "pump": pump,
  "mixer": mixer,
  "splitter": splitter,
  "valve": valve,
};

export function glyphSvg(kind, geo, title) {
  const draw = DRAW[kind] || exchanger;
  return `<g class="unit-glyph" data-kind="${esc(kind)}">` +
    `<title>${esc(title || kind)}</title>` +
    draw(geo.x, geo.y, geo.w, geo.h) + "</g>";
}

export function unitGlyphSvg(uid, geo, title) {
  const [tag, kind] = UNIT_TAGS[uid] || [uid, "exchanger"];
  return `<g class="unit-glyph" data-unit="${esc(uid)}" ` +
    `data-unit-id="${esc(uid)}" data-tag="${esc(tag)}" ` +
    `data-kind="${esc(kind)}">` +
    `<title>${esc(title || tag)}</title>` +
    (DRAW[kind] || exchanger)(geo.x, geo.y, geo.w, geo.h, uid) + "</g>";
}

export function pinBadge(x, y, count) {
  if (!count) return "";
  return `<g class="pin-badge" transform="translate(${x},${y})">` +
    `<circle r="13"/><text y="4">${count}</text></g>`;
}

// Standardized port anchors for one geometry box, following the
// ISO 10628-2 convention that process connections meet the symbol
// outline at defined points. Anchors sit at the edge midpoints for
// horizontal equipment and at the top and bottom centerlines for
// columns and vessels, matching the stream routing geometry.
export function portAnchors(geo, kind) {
  const cx = geo.x + geo.w / 2;
  const cy = geo.y + geo.h / 2;
  const vertical = kind === "column" || kind === "vessel";
  return {
    north: { x: cx, y: geo.y },
    south: { x: cx, y: geo.y + geo.h },
    west: { x: geo.x, y: vertical ? geo.y + geo.h * 0.25 : cy },
    east: { x: geo.x + geo.w, y: vertical ? geo.y + geo.h * 0.25 : cy },
    westLow: { x: geo.x, y: geo.y + geo.h * 0.8 },
    eastLow: { x: geo.x + geo.w, y: geo.y + geo.h * 0.8 },
  };
}

// Shared SVG definitions for the flowsheet: stream arrowheads in
// the normal and selected states. Marker geometry is in user space
// (scale 1): length L_a = 12 px, width W_a = 9 px, base at -0.5 px,
// tip at +12 px from the path end, so a path ending at
// P_port + L_a * n_world (n_world = outward unit normal) places
// the tip exactly on the port.
export const ARROW = { length: 12, width: 9 };
export function pfdDefs() {
  const marker = (id, cls) =>
    `<marker id="${id}" viewBox="-0.5 0 12.5 9" refX="0" refY="4.5" ` +
    `markerWidth="12.5" markerHeight="9" markerUnits="userSpaceOnUse" ` +
    `orient="auto"><path d="M-0.5,0 L12,4.5 L-0.5,9 z" ` +
    `class="pfd-arrow-head${cls}"/></marker>`;
  return "<defs>" + marker("arrow", "") +
    marker("arrow-selected", " selected") + "</defs>";
}

// Parse an orthogonal M/L path into subpaths of [x, y] points.
export function parsePathPoints(d) {
  const subpaths = [];
  let current = null;
  for (const m of String(d).matchAll(/([ML])\s*(-?[\d.]+)[ ,](-?[\d.]+)/g)) {
    const pt = [Number(m[2]), Number(m[3])];
    if (m[1] === "M" || !current) { current = [pt]; subpaths.push(current); }
    else current.push(pt);
  }
  return subpaths;
}

function dedupeCollinear(points) {
  const out = [];
  for (const pt of points) {
    const prev = out[out.length - 1];
    if (prev && prev[0] === pt[0] && prev[1] === pt[1]) continue;
    out.push(pt);
    while (out.length >= 3) {
      const [a, b, c] = out.slice(-3);
      const cross = (b[0] - a[0]) * (c[1] - b[1]) -
        (b[1] - a[1]) * (c[0] - b[0]);
      const dot = (b[0] - a[0]) * (c[0] - b[0]) +
        (b[1] - a[1]) * (c[1] - b[1]);
      if (cross === 0 && dot > 0) out.splice(out.length - 2, 1);
      else break;
    }
  }
  return out;
}

// Deterministic stream geometry: collinear points removed, final
// segment shortened by the arrow length when its lead-in is at
// least L_a + 12 px, so the marker tip lands on the end port.
// Shorter final segments carry no arrowhead (logged as telemetry
// by the audit oracle) rather than a colliding marker.
export function streamPathGeometry(d) {
  const subpaths = parsePathPoints(d).map(dedupeCollinear);
  const last = subpaths[subpaths.length - 1];
  const tip = last[last.length - 1];
  const prev = last[last.length - 2] || tip;
  const dx = tip[0] - prev[0], dy = tip[1] - prev[1];
  const lead = Math.hypot(dx, dy);
  const dir = lead > 0 ? [dx / lead, dy / lead] : [1, 0];
  const arrow = lead >= ARROW.length + 12;
  if (arrow) {
    last[last.length - 1] = [tip[0] - ARROW.length * dir[0],
                             tip[1] - ARROW.length * dir[1]];
  }
  const path = subpaths.map(pts =>
    pts.map((pt, i) => (i ? "L" : "M") + pt[0] + "," + pt[1]).join(" ")
  ).join(" ");
  return { d: path, arrow, tip, dir, lead,
           start: subpaths[0][0],
           startDir: (() => {
             const a = subpaths[0][0], b = subpaths[0][1] || a;
             const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
             return [(b[0] - a[0]) / l, (b[1] - a[1]) / l];
           })() };
}

// Single source of truth for PFD ports. Every stream endpoint is
// assigned to the nearest equipment box (unit or auxiliary glyph)
// or to the battery-limit boundary; the registry entry carries
// the port point, direction, and outward normal. Rendering and
// the audit oracle both read this registry, never ad-hoc geometry.
export function buildPortRegistry(unitGeo, glyphs, streamGeo) {
  const boxes = [];
  for (const [uid, u] of Object.entries(unitGeo)) {
    boxes.push({ id: uid, x: u.x, y: u.y, w: u.w, h: u.h });
  }
  for (const g of glyphs) {
    const slug = g.label.toLowerCase().replace(/[^a-z0-9]+/g, "-");
    boxes.push({ id: g.owner + ":" + slug, x: g.x, y: g.y,
                 w: g.w, h: g.h });
  }
  const nearest = pt => {
    let best = null, bestDist = Infinity;
    for (const b of boxes) {
      const cx = Math.min(Math.max(pt[0], b.x), b.x + b.w);
      const cy = Math.min(Math.max(pt[1], b.y), b.y + b.h);
      const dist = Math.hypot(pt[0] - cx, pt[1] - cy);
      if (dist < bestDist) { bestDist = dist; best = b; }
    }
    return bestDist <= 60 ? best.id : "boundary";
  };
  const registry = [];
  for (const [sid, g] of Object.entries(streamGeo)) {
    const geo = streamPathGeometry(g.d);
    registry.push({ id: sid + ":out", unitId: nearest(geo.start),
      streamId: sid, dir: "out", x: geo.start[0], y: geo.start[1],
      normal: geo.startDir });
    registry.push({ id: sid + ":in", unitId: nearest(geo.tip),
      streamId: sid, dir: "in", x: geo.tip[0], y: geo.tip[1],
      normal: [-geo.dir[0], -geo.dir[1]] });
  }
  return registry;
}

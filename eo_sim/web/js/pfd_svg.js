// ISO 10628-2 style vector equipment glyphs for the flowsheet.
// Each symbol body is centered on its process centerline and the
// stream pipes terminate flush on the body outline: there are no
// floating connection dots and no stub gaps. The flowsheet keeps
// ownership of labels, selection, and pin badges; this module
// only draws the equipment outline and internals.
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


// Symbol body geometry. geo is the equipment layout box; opts
// carries the symbol center (cx, cy, px), the flow direction for
// oriented symbols, and body extents for vessels and columns.
// Uniform ISO sizes: heat exchangers 44 px diameter, centrifugal
// compressors 36 px, centrifugal pumps 32 px.
function center(geo, opts) {
  return [opts.cx ?? geo.x + geo.w / 2, opts.cy ?? geo.y + geo.h / 2];
}

function column(geo, opts) {
  const [cx] = center(geo, opts);
  const rx = opts.rx ?? 62, top = opts.top, bottom = opts.bottom;
  let trays = "";
  for (let ty = top + 70; ty < bottom - 40; ty += 30) {
    trays += `<line class="glyph-internal" x1="${cx - rx + 6}" ` +
      `y1="${ty}" x2="${cx + rx - 6}" y2="${ty}"/>` +
      `<line class="glyph-internal" x1="${cx - rx + 6}" y1="${ty}" ` +
      `x2="${cx - rx + 6}" y2="${ty + 9}"/>`;
  }
  return `<path class="glyph-outline" d="M${cx - rx},${top + 30} ` +
    `Q${cx},${top - 30} ${cx + rx},${top + 30} ` +
    `L${cx + rx},${bottom - 30} Q${cx},${bottom + 30} ` +
    `${cx - rx},${bottom - 30} Z"/>` + trays;
}

function reactor(geo, opts, kind) {
  const [cx, cy] = center(geo, opts);
  const w = opts.bodyW ?? 132, h = opts.bodyH ?? 56;
  const x = cx - w / 2, y = cy - h / 2;
  let internals = "";
  if (kind === "reactor-bed") {
    for (let i = -2; i <= 2; i++) {
      internals += `<line class="glyph-internal" ` +
        `x1="${cx + i * w / 6}" y1="${y + 12}" ` +
        `x2="${cx + i * w / 6}" y2="${y + h - 12}"/>`;
    }
  } else if (kind === "reactor-fired") {
    internals = `<path class="glyph-internal" d="M${x + 12},${y + h - 10} ` +
      `l9,-14 l9,14 l9,-14 l9,14 l9,-14 l9,14 l9,-14 l9,14 ` +
      `l9,-14 l9,14 l9,-14 l9,14"/>` +
      `<line class="glyph-internal" x1="${x + 10}" y1="${cy - 8}" ` +
      `x2="${x + w - 10}" y2="${cy - 8}"/>`;
  } else {
    internals = `<circle class="glyph-internal-fill" cx="${cx}" ` +
      `cy="${cy}" r="${Math.min(w, h) * 0.3}"/>`;
  }
  return `<rect class="glyph-outline" x="${x}" y="${y}" ` +
    `width="${w}" height="${h}" rx="18"/>` + internals;
}

function compressor(geo, opts) {
  const [cx, cy] = center(geo, opts), r = 18;
  // Converging trapezoid: wide inlet face, narrow discharge face,
  // axis along the actual flow direction.
  const wide = 11, narrow = 6, half = 10;
  let pts;
  if (opts.flow === "west") {
    pts = [[cx + half, cy - wide], [cx + half, cy + wide],
           [cx - half, cy + narrow], [cx - half, cy - narrow]];
  } else if (opts.flow === "south") {
    pts = [[cx - wide, cy - half], [cx + wide, cy - half],
           [cx + narrow, cy + half], [cx - narrow, cy + half]];
  } else {
    pts = [[cx - half, cy - wide], [cx - half, cy + wide],
           [cx + half, cy + narrow], [cx + half, cy - narrow]];
  }
  const d = "M" + pts.map(pt => pt.join(",")).join(" L") + " Z";
  return `<circle class="glyph-outline" cx="${cx}" cy="${cy}" ` +
    `r="${r}"/><path class="glyph-internal" d="${d}"/>`;
}

function exchanger(geo, opts) {
  const [cx, cy] = center(geo, opts), r = 22;
  return `<circle class="glyph-outline" cx="${cx}" cy="${cy}" ` +
    `r="${r}"/>` +
    `<path class="glyph-internal" d="M${cx - 15},${cy} ` +
    `l7.5,-12 l7.5,24 l7.5,-24 l7.5,12"/>`;
}

function vessel(geo, opts) {
  const [cx, cy] = center(geo, opts);
  const rx = opts.rx ?? 45, top = opts.top, bottom = opts.bottom;
  const level = cy + (bottom - cy) * 0.45;
  return `<path class="glyph-outline" d="M${cx - rx},${top + 24} ` +
    `Q${cx},${top - 24} ${cx + rx},${top + 24} ` +
    `L${cx + rx},${bottom - 24} Q${cx},${bottom + 24} ` +
    `${cx - rx},${bottom - 24} Z"/>` +
    `<path class="glyph-liquid" d="M${cx - rx + 3},${level} ` +
    `L${cx + rx - 3},${level} L${cx + rx - 3},${bottom - 26} ` +
    `Q${cx},${bottom + 18} ${cx - rx + 3},${bottom - 26} Z"/>` +
    `<line class="glyph-internal" x1="${cx - rx + 3}" y1="${level}" ` +
    `x2="${cx + rx - 3}" y2="${level}"/>`;
}

function kettle(geo, opts) {
  const [cx, cy] = center(geo, opts);
  const w = 162, h = 72, x = cx - w / 2, y = cy - h / 2;
  let bundle = "";
  for (let i = 0; i < 3; i++) {
    bundle += `<circle class="glyph-internal" cx="${x + 24 + i * 18}" ` +
      `cy="${cy + 8}" r="7"/>`;
  }
  return `<rect class="glyph-outline" x="${x}" y="${y}" ` +
    `width="${w}" height="${h}" rx="36"/>` + bundle +
    `<line class="glyph-internal" x1="${x + w - 30}" y1="${y + 10}" ` +
    `x2="${x + w - 30}" y2="${y + h - 10}"/>` +
    `<line class="glyph-internal" x1="${x + 12}" y1="${cy - 6}" ` +
    `x2="${x + w - 14}" y2="${cy - 6}"/>`;
}

function drum(geo, opts) {
  const [cx, cy] = center(geo, opts);
  const w = 96, h = 44;
  return `<rect class="glyph-outline" x="${cx - w / 2}" ` +
    `y="${cy - h / 2}" width="${w}" height="${h}" rx="22"/>` +
    `<line class="glyph-internal" x1="${cx - w / 2 + 8}" ` +
    `y1="${cy + 8}" x2="${cx + w / 2 - 8}" y2="${cy + 8}"/>`;
}

function pump(geo, opts) {
  const [cx, cy] = center(geo, opts), r = 16;
  const dir = opts.flow === "east" ? 1 : -1;
  // Impeller triangle pointing toward the tangential discharge
  // side, volute arc on that side, and base feet below the body.
  const tri = `M${cx + dir * 10},${cy} L${cx - dir * 7},${cy - 9} ` +
    `L${cx - dir * 7},${cy + 9} Z`;
  const footY = cy + r + 4;
  return `<circle class="glyph-outline" cx="${cx}" cy="${cy}" ` +
    `r="${r}"/><path class="glyph-internal-fill" d="${tri}"/>` +
    `<path class="glyph-internal" d="M${cx + dir * r},${cy - 6} ` +
    `q${dir * 5},6 0,12"/>` +
    `<line class="glyph-internal" x1="${cx - 9}" y1="${cy + r - 3}" ` +
    `x2="${cx - 9}" y2="${footY}"/>` +
    `<line class="glyph-internal" x1="${cx + 9}" y1="${cy + r - 3}" ` +
    `x2="${cx + 9}" y2="${footY}"/>` +
    `<line class="glyph-internal" x1="${cx - 20}" y1="${footY}" ` +
    `x2="${cx + 20}" y2="${footY}"/>`;
}

function mixer(geo, opts) {
  const [cx, cy] = center(geo, opts), r = 18;
  const a = r * 0.7;
  return `<circle class="glyph-outline" cx="${cx}" cy="${cy}" ` +
    `r="${r}"/>` +
    `<line class="glyph-internal" x1="${cx - a}" y1="${cy - a}" ` +
    `x2="${cx + a}" y2="${cy + a}"/>` +
    `<line class="glyph-internal" x1="${cx - a}" y1="${cy + a}" ` +
    `x2="${cx + a}" y2="${cy - a}"/>`;
}

function splitter(geo, opts) {
  const [cx, cy] = center(geo, opts);
  return `<circle class="tee-dot" cx="${cx}" ` +
    `cy="${cy}" r="3"/>`;
}

function valve(geo, opts) {
  const [cx, cy] = center(geo, opts), rx = 32, ry = 22;
  // Bowtie along the pipe axis; actuator stem perpendicular to
  // flow, pointing up, never plumbed through.
  return `<path class="glyph-outline" d="M${cx - rx},${cy - ry} ` +
    `L${cx + rx},${cy + ry} L${cx + rx},${cy - ry} ` +
    `L${cx - rx},${cy + ry} Z"/>` +
    `<line class="glyph-nozzle" data-valve-stem="1" x1="${cx}" ` +
    `y1="${cy}" x2="${cx}" y2="${cy - 34}"/>` +
    `<line class="glyph-internal" x1="${cx - 16}" y1="${cy - 34}" ` +
    `x2="${cx + 16}" y2="${cy - 34}"/>`;
}

const DRAW = {
  "column": column,
  "reactor": (geo, opts) => reactor(geo, opts, "reactor"),
  "reactor-fired": (geo, opts) => reactor(geo, opts, "reactor-fired"),
  "reactor-bed": (geo, opts) => reactor(geo, opts, "reactor-bed"),
  "compressor": compressor,
  "exchanger": exchanger,
  "condenser": exchanger,
  "reboiler": kettle,
  "vessel": vessel,
  "drum": drum,
  "pump": pump,
  "mixer": mixer,
  "splitter": splitter,
  "valve": valve,
};

const DIAMETER = { exchanger: 44, condenser: 44, compressor: 36,
                   pump: 32, mixer: 36 };

function glyphGroup(kind, geo, title, opts, extra) {
  const [cx, cy] = center(geo, opts);
  const diameter = DIAMETER[kind];
  return `<g class="unit-glyph" data-kind="${esc(kind)}" ` +
    `data-cx="${cx}" data-cy="${cy}" ` +
    (opts.flow ? `data-flow="${esc(opts.flow)}" ` : "") +
    (diameter ? `data-diameter="${diameter}" ` : "") +
    (extra || "") + `><title>${esc(title || kind)}</title>` +
    (DRAW[kind] || exchanger)(geo, opts) + "</g>";
}

export function glyphSvg(kind, geo, title, opts = {}) {
  return glyphGroup(kind, geo, title, opts, "");
}

export function unitGlyphSvg(uid, geo, title, opts = {}) {
  const [tag, kind] = UNIT_TAGS[uid] || [uid, "exchanger"];
  return glyphGroup(kind, geo, title || tag, opts,
    `data-unit="${esc(uid)}" data-unit-id="${esc(uid)}" ` +
    `data-tag="${esc(tag)}" `);
}

export function pinBadge(x, y, count, uid) {
  if (!count) return "";
  return `<g class="pin-badge" data-pin-unit="${esc(uid || "")}" ` +
    `transform="translate(${x},${y})">` +
    `<circle r="13"/><text y="4">${count}</text></g>`;
}

// Shared SVG definitions for the flowsheet: stream arrowheads in
// the normal and selected states. Marker geometry is in user space
// (scale 1): length L_a = 12 px, width W_a = 9 px, base at -0.5 px,
// tip at +12 px from the path end, so a path ending at
// P_port + L_a * n_world (n_world = outward unit normal) places
// the tip exactly on the equipment wall.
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
// least L_a + 12 px, so the marker tip lands on the equipment wall.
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

// Single source of truth for PFD stream endpoints. Every stream
// endpoint is assigned to the nearest equipment box (unit or
// auxiliary glyph) or to the battery-limit boundary; the entry
// carries the endpoint, direction, and outward normal. The audit
// oracle reads this registry; endpoints are data only and are
// never drawn as floating dots.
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

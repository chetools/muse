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
  "effluent-cooler": ["E-403", "exchanger"],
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

function column(x, y, w, h) {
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
    `<line class="glyph-nozzle" x1="${x}" y1="${y + h * 0.62}" ` +
    `x2="${cx - rx}" y2="${y + h * 0.62}"/>`;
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

function compressor(x, y, w, h) {
  const cx = x + w / 2, cy = y + h / 2, r = Math.min(w, h) / 2 - 8;
  return `<circle class="glyph-outline" cx="${cx}" cy="${cy}" ` +
    `r="${r}"/>` +
    `<path class="glyph-internal" d="M${cx - r * 0.55},${cy + r * 0.6} ` +
    `L${cx + r * 0.55},${cy + r * 0.6} L${cx + r * 0.3},${cy - r * 0.6} ` +
    `L${cx - r * 0.3},${cy - r * 0.6} Z"/>` +
    `<line class="glyph-nozzle" x1="${x}" y1="${cy}" x2="${cx - r}" ` +
    `y2="${cy}"/>` +
    `<line class="glyph-nozzle" x1="${cx}" y1="${cy - r}" x2="${cx}" ` +
    `y2="${y}"/>`;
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

function vessel(x, y, w, h) {
  const cx = x + w / 2, rx = Math.min(w / 2 - 10, 56);
  const top = y + 10, bottom = y + h - 10;
  const level = y + h * 0.68;
  return `<path class="glyph-outline" d="M${cx - rx},${top + 22} ` +
    `Q${cx},${top - 14} ${cx + rx},${top + 22} L${cx + rx},${bottom - 22} ` +
    `Q${cx},${bottom + 14} ${cx - rx},${bottom - 22} Z"/>` +
    `<path class="glyph-liquid" d="M${cx - rx + 3},${level} ` +
    `L${cx + rx - 3},${level} L${cx + rx - 3},${bottom - 24} ` +
    `Q${cx},${bottom + 10} ${cx - rx + 3},${bottom - 24} Z"/>` +
    `<line class="glyph-internal" x1="${cx - rx + 3}" y1="${level}" ` +
    `x2="${cx + rx - 3}" y2="${level}"/>`;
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
    `<line class="glyph-internal" x1="${cx - r * 0.7}" ` +
    `y1="${cy - r * 0.7}" x2="${cx + r * 0.7}" y2="${cy + r * 0.7}"/>` +
    `<line class="glyph-internal" x1="${cx - r * 0.7}" ` +
    `y1="${cy + r * 0.7}" x2="${cx + r * 0.7}" y2="${cy - r * 0.7}"/>`;
}

function splitter(x, y, w, h) {
  const cx = x + w / 2, cy = y + h / 2;
  const rx = Math.min(w / 2 - 8, 52), ry = h / 2 - 8;
  return `<path class="glyph-outline" d="M${cx - rx},${cy} ` +
    `L${cx},${cy - ry} L${cx + rx},${cy} L${cx},${cy + ry} Z"/>` +
    `<circle class="glyph-internal-fill" cx="${cx}" cy="${cy}" r="5"/>`;
}

function valve(x, y, w, h) {
  const cx = x + w / 2, cy = y + h / 2;
  const rx = Math.min(w / 2 - 10, 46), ry = Math.min(h / 2 - 10, 24);
  return `<path class="glyph-outline" d="M${cx - rx},${cy - ry} ` +
    `L${cx + rx},${cy + ry} L${cx + rx},${cy - ry} ` +
    `L${cx - rx},${cy + ry} Z"/>` +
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
  "compressor": compressor,
  "exchanger": (x, y, w, h) => exchanger(x, y, w, h, "exchanger"),
  "condenser": (x, y, w, h) => exchanger(x, y, w, h, "condenser"),
  "reboiler": (x, y, w, h) => exchanger(x, y, w, h, "reboiler"),
  "vessel": vessel,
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
    draw(geo.x, geo.y, geo.w, geo.h) +
    ports(geo.x, geo.y, geo.w, geo.h) + "</g>";
}

export function unitGlyphSvg(uid, geo, title) {
  const [tag, kind] = UNIT_TAGS[uid] || [uid, "exchanger"];
  return `<g class="unit-glyph" data-unit="${esc(uid)}" ` +
    `data-tag="${esc(tag)}" data-kind="${esc(kind)}">` +
    `<title>${esc(title || tag)}</title>` +
    (DRAW[kind] || exchanger)(geo.x, geo.y, geo.w, geo.h) +
    ports(geo.x, geo.y, geo.w, geo.h) + "</g>";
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
// the normal and selected states. Kept in this module so every
// symbol and line style on the diagram comes from one library.
export function pfdDefs() {
  return `<defs>` +
    `<marker id="pfd-arrow" viewBox="0 0 10 10" refX="9" refY="5" ` +
    `markerWidth="7" markerHeight="7" orient="auto-start-reverse">` +
    `<path d="M0,0 L10,5 L0,10 z" class="pfd-arrow-head"/></marker>` +
    `<marker id="pfd-arrow-selected" viewBox="0 0 10 10" refX="9" ` +
    `refY="5" markerWidth="7" markerHeight="7" ` +
    `orient="auto-start-reverse">` +
    `<path d="M0,0 L10,5 L0,10 z" ` +
    `class="pfd-arrow-head selected"/></marker></defs>`;
}

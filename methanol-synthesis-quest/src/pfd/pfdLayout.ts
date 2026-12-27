// Live PFD geometry extracted verbatim from eo_sim/web/js/app.js and
// eo_sim/web/js/pfd_svg.js on origin/main (CANVAS, UNIT_GEO, STREAM_GEO,
// GLYPHS, UNIT_TAGS). Coordinates are SVG user units on a 2480 x 1575 canvas.
const CANVAS = { w: 2480, h: 1575 };
export const PFD_VIEWBOX = `0 0 ${CANVAS.w} ${CANVAS.h}`;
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
  "trim-cooler": ["E-407", "exchanger"],
  "fehe": ["E-403A", "exchanger"],};
export const UNIT_GEO = {
  "ng-compressor":       { x: 300, y: 216, w: 150, h: 110, cx: 375, cy: 250, flow: "east", lines: ["NG compressor"], sub: "natural gas" },
  "feed-preheater":      { x: 610, y: 216, w: 150, h: 110, cx: 685, cy: 250, pin: [614, 226], lines: ["Feed preheater"], sub: "NG preheat" },
  "reformer":            { x: 920, y: 216, w: 160, h: 110, cx: 1000, cy: 250, bodyW: 132, bodyH: 56, lines: ["Primary reformer"], sub: "steam reforming" },
  "atr":                 { x: 1240, y: 216, w: 150, h: 110, cx: 1315, cy: 250, bodyW: 132, bodyH: 56, pin: [1228, 226], lines: ["ATR"], sub: "autothermal reformer" },
  "whb-cooler":          { x: 1550, y: 216, w: 150, h: 110, cx: 1625, cy: 250, lines: ["WHB / cooler"], sub: "waste-heat boiler" },
  "syngas-separator":    { x: 1860, y: 190, w: 150, h: 140, cx: 1935, cy: 250, top: 210, bottom: 290, rx: 45,
                           plate: { x: 1990, y: 288, w: 140, h: 28 }, lines: ["Syngas separator"], sub: "gas / condensate" },
  "co2-mixer":           { x: 2170, y: 216, w: 140, h: 110, cx: 2240, cy: 250, lines: ["CO₂ mixer"], sub: "CO₂ make-up" },
  "syngas-compressor":   { x: 170, y: 656, w: 150, h: 110, cx: 245, cy: 690, flow: "east", lines: ["Syngas comp."], sub: "fresh syngas" },
  "loop-mixer":          { x: 690, y: 656, w: 140, h: 110, cx: 760, cy: 690, lines: ["Loop mixer"], sub: "make-up + recycle" },
  "converter":           { x: 1270, y: 640, w: 160, h: 155, cx: 1350, cy: 690, bodyW: 132, bodyH: 110,
                           plate: { x: 1270, y: 755, w: 160, h: 28 }, lines: ["Converter"], sub: "ξ₁, ξ₂ (kmol/h)" },
  "effluent-cooler":     { x: 1580, y: 656, w: 140, h: 110, cx: 1650, cy: 690, lines: ["effluent cooler"], sub: "heat recovery" },
  "flash":               { x: 2090, y: 615, w: 150, h: 150, cx: 2165, cy: 690, top: 625, bottom: 755, rx: 45,
                           plate: { x: 1982, y: 720, w: 130, h: 28 }, pin: [2106, 590], lines: ["Flash separator"], sub: "sᵢ (dimensionless)" },
  "purge-splitter":      { x: 2095, y: 471, w: 140, h: 110, cx: 2165, cy: 505,
                           plate: { x: 1935, y: 620, w: 140, h: 40 }, pin: [2055, 479],
                           lines: ["Purge splitter"], sub: "φ (dimensionless)" },
  "recycle-compressor":  { x: 685, y: 471, w: 150, h: 110, cx: 760, cy: 505, flow: "west",
                           plate: { x: 790, y: 465, w: 150, h: 28 }, lines: ["Recycle comp."], sub: "recycle gas" },
  "letdown":             { x: 2095, y: 793, w: 190, h: 88, cx: 2230, cy: 809,
                           plate: { x: 2095, y: 839, w: 190, h: 28 }, pin: [2115, 803], lines: ["Crude let-down"], sub: "pressure let-down" },
  "t401":                { x: 560, y: 1050, w: 170, h: 320, cx: 645, cy: 1210, top: 1065, bottom: 1355, rx: 62,
                           plate: { x: 430, y: 1280, w: 140, h: 28 }, lines: ["T-401"], sub: "topping column", column: true },
  "t402":                { x: 1330, y: 1050, w: 170, h: 320, cx: 1415, cy: 1210, top: 1065, bottom: 1355, rx: 62,
                           plate: { x: 1200, y: 1280, w: 140, h: 28 }, lines: ["T-402"], sub: "R (dimensionless)", column: true },
  "product-cooler":      { x: 1980, y: 951, w: 150, h: 110, cx: 2055, cy: 990, lines: ["Product cooler"], sub: "refined methanol" },
  "trim-cooler":         { x: 1870, y: 651, w: 70, h: 78, cx: 1905, cy: 690, lines: ["E-407 cooler"], sub: "trim cooler" },
  "fehe":                { x: 980, y: 638, w: 140, h: 104, cx: 1050, cy: 690, lines: ["E-403A preheater"], sub: "paired with E-403B" }};
export const STREAM_GEO = {
  s01: { d: "M40,250 L357,250", b: [45, 150], k: "CH4", short: "Natural gas" },
  s02: { d: "M393,250 L663,250", b: [455, 150], k: "CH4", short: "Compressed NG" },
  s03: { d: "M707,250 L880,250", b: [720, 140], k: "CH4", short: "Preheated NG" },
  s04: { d: "M880,55 L880,250", b: [735, 60], k: "H2O", short: "Reformer steam" },
  s05: { d: "M880,250 L934,250", b: [768, 290], k: "CH4", short: "Mixed feed" },
  s06: { d: "M1066,250 L1249,250", b: [1090, 290], k: "H2", short: "Reformer effluent" },
  s07: { d: "M1215,103 L1215,156", b: [1045, 42], k: "O2", short: "Oxygen feed" },
  s08: { d: "M1215,192 L1215,250", b: [1272, 128], k: "O2", short: "Compressed O₂" },
  s09: { d: "M1381,250 L1603,250", b: [1415, 138], k: "H2", short: "ATR effluent" },
  s10: { d: "M1647,250 L1818,250", b: [1695, 140], k: "H2", short: "WHB syngas", hideBadge: true },
  s11: { d: "M1818,250 L1890,250", b: [1705, 290], k: "H2", short: "Wet syngas" },
  s12: { d: "M1980,250 L2222,250", b: [2025, 140], k: "H2", short: "Separated syngas" },
  s13: { d: "M1935,290 L1935,410", b: [1865, 328], k: "H2O", short: "Condensate" },
  s14: { d: "M2240,80 L2240,232", b: [2255, 70], k: "CO2", short: "CO₂ make-up" },
  s15: { d: "M2258,250 L2360,250 M124,690 L227,690", b: [2248, 340], k: "H2", short: "Fresh syngas",
         flags: [{ label: "To B: 15", x: 2360, y: 236, color: "#6d28d9" },
                 { label: "From A: 15", x: 36, y: 676, color: "#6d28d9" }] },
  s16: { d: "M263,690 L483,690", b: [320, 772], k: "H2", short: "Compr. fresh" },
  s17: { d: "M527,690 L742,690", b: [545, 555], k: "H2", short: "Cooled make-up" },
  s18: { d: "M778,690 L1028,690", b: [835, 760], k: "H2", short: "Mixed loop gas" },
  s19: { d: "M1072,690 L1284,690", b: [1125, 555], k: "H2", short: "Converter feed" },
  s20: { d: "M1416,690 L1628,690", b: [1435, 760], k: "CH3OH", short: "R-403 effluent" },
  s21: { d: "M1672,690 L1883,690", b: [1725, 555], k: "CH3OH", short: "Partly cooled" },
  s22: { d: "M1927,690 L2120,690", b: [1945, 760], k: "CH3OH", short: "Separator feed" },
  s23: { d: "M2165,625 L2165,505", b: [1950, 545], leader: [2088, 579, 2165, 594], k: "H2", short: "V-402 vapor" },
  s24: { d: "M2165,755 L2165,809 L2198,809", b: [2245, 700], leader: [2245, 734, 2172, 779], k: "CH3OH", short: "Crude (HP)" },
  s25: { d: "M2262,809 L2295,809 M476,1170 L583,1170", b: [350, 1020], k: "CH3OH", short: "Crude let-down",
         flags: [{ label: "To C: 25", x: 2295, y: 795, color: "#0f766e" },
                 { label: "From B: 25", x: 388, y: 1156, color: "#0f766e" }] },
  s26: { d: "M2165,505 L2425,505", b: [2280, 530], k: "H2", short: "Purge gas" },
  s27: { d: "M2165,505 L778,505", b: [1350, 520], k: "H2", short: "Recycle gas" },
  s28: { d: "M760,523 L760,672", b: [840, 550], leader: [840, 590, 762, 590], k: "H2", short: "Compr. recycle" },
  s29: { d: "M645,1065 L645,990 L818,990", b: [545, 940], k: "CH3OH", short: "T-401 overhead" },
  s30: { d: "M862,990 L1012,990", b: [885, 1053], leader: [920, 1053, 920, 990], k: "CH3OH", short: "Condensed OH" },
  s31: { d: "M1060,1012 L1060,1106", b: [1105, 1045], k: "CH3OH", short: "T-401 reflux" },
  s32: { d: "M1060,968 L1060,940 L1210,940", b: [1125, 960], leader: [1194, 960, 1194, 940], k: "CH4", short: "Light ends" },
  s33: { d: "M645,1355 L645,1387", b: [405, 1385], k: "CH3OH", short: "T-401 bottoms" },
  s34: { d: "M726,1423 L780,1423 L780,1320 L707,1320", b: [800, 1240], k: "CH3OH", short: "T-401 boilup" },
  s35: { d: "M780,1423 L1180,1423 L1180,1170 L1353,1170", b: [960, 1335], k: "CH3OH", short: "Topping bottoms" },
  s36: { d: "M1415,1065 L1415,990 L1588,990", b: [1385, 935], k: "CH3OH", short: "T-402 overhead" },
  s37: { d: "M1632,990 L1782,990", b: [1655, 1053], leader: [1690, 1053, 1690, 990], k: "CH3OH", short: "Condensed dist." },
  s38: { d: "M1830,1012 L1830,1106", b: [1885, 1157], leaderPts: [[1885, 1191], [1872, 1191], [1872, 1100], [1830, 1100]], k: "CH3OH", short: "T-402 reflux" },
  s39: { d: "M1878,990 L2033,990", b: [1905, 1075], k: "CH3OH", short: "Refined (warm)" },
  s40: { d: "M1415,1355 L1415,1387", b: [1145, 1440], leaderPts: [[1283, 1440], [1300, 1440], [1300, 1378], [1415, 1378]], k: "CH3OH", short: "T-402 bottoms" },
  s41: { d: "M1496,1423 L1550,1423 L1550,1320 L1477,1320", b: [1565, 1315], k: "CH3OH", short: "T-402 boilup" },
  s42: { d: "M1496,1423 L1496,1440 L1639,1440", b: [1470, 1467], k: "H2O", short: "Aqueous bottoms" },
  s43: { d: "M2077,990 L2400,990", b: [2145, 1035], k: "CH3OH", short: "Refined methanol" },
  s44: { d: "M1671,1440 L1970,1440", b: [1720, 1465], k: "H2O", short: "Aqueous pumped" },
  s45: { d: "M1044,1122 L707,1122", b: [790, 1145], k: "CH3OH", short: "Pumped reflux" },
  s46: { d: "M1814,1122 L1477,1122", b: [1560, 1190], k: "CH3OH", short: "Pumped reflux" }};
export const GLYPHS = [
  { owner: "atr", tag: "C-402", x: 1160, y: 132, w: 110, h: 78, cx: 1215, cy: 174, flow: "south",
    plate: { x: 1090, y: 204, w: 110, h: 28 }, label: "C-402 compressor" },
  { owner: "syngas-compressor", tag: "E-405", x: 470, y: 651, w: 70, h: 78, cx: 505, cy: 690,
    plate: { x: 445, y: 716, w: 120, h: 28 }, label: "E-405 cooler" },
  { owner: "effluent-cooler", tag: "E-403A", x: 980, y: 638, w: 140, h: 104, cx: 1050, cy: 690,
    plate: { x: 980, y: 716, w: 140, h: 40 }, label: "E-403A preheater", sub: "paired with E-403B" },
  { owner: "effluent-cooler", tag: "E-407", x: 1870, y: 651, w: 70, h: 78, cx: 1905, cy: 690,
    plate: { x: 1840, y: 716, w: 130, h: 28 }, label: "E-407 cooler" },
  { owner: "t401", tag: "E-408", x: 770, y: 946, w: 140, h: 88, cx: 840, cy: 990,
    plate: { x: 770, y: 1016, w: 140, h: 28 }, label: "E-408 condenser" },
  { owner: "t401", tag: "V-403", x: 1000, y: 941, w: 120, h: 98, cx: 1060, cy: 990,
    plate: { x: 930, y: 1016, w: 120, h: 28 }, label: "V-403 reflux drum" },
  { owner: "t401", tag: "P-401", x: 1030, y: 1086, w: 70, h: 72, cx: 1060, cy: 1122, flow: "west",
    plate: { x: 1030, y: 1146, w: 70, h: 28 }, label: "P-401 pump" },
  { owner: "t401", tag: "E-409", x: 560, y: 1381, w: 170, h: 84, cx: 645, cy: 1423,
    plate: { x: 550, y: 1468, w: 132, h: 28 }, label: "E-409 reboiler" },
  { owner: "t402", tag: "E-410", x: 1540, y: 946, w: 140, h: 88, cx: 1610, cy: 990,
    plate: { x: 1540, y: 1016, w: 140, h: 28 }, label: "E-410 condenser" },
  { owner: "t402", tag: "V-404", x: 1770, y: 941, w: 120, h: 98, cx: 1830, cy: 990,
    plate: { x: 1700, y: 1016, w: 120, h: 28 }, label: "V-404 reflux drum" },
  { owner: "t402", tag: "P-402", x: 1800, y: 1086, w: 64, h: 72, cx: 1830, cy: 1122, flow: "west",
    plate: { x: 1800, y: 1146, w: 64, h: 28 }, label: "P-402 pump" },
  { owner: "t402", tag: "E-411", x: 1330, y: 1381, w: 170, h: 84, cx: 1415, cy: 1423,
    plate: { x: 1320, y: 1468, w: 132, h: 28 }, label: "E-411 reboiler" },
  { owner: "t402", tag: "P-403", x: 1620, y: 1404, w: 70, h: 72, cx: 1655, cy: 1440, flow: "east",
    plate: { x: 1620, y: 1464, w: 70, h: 28 }, label: "P-403 pump" }];
export const CANONICAL_TAGS_31: string[] = ["C-401", "C-402", "C-403", "C-404", "E-401", "E-402", "E-403A", "E-403B", "E-404", "E-405", "E-407", "E-408", "E-409", "E-410", "E-411", "MX-401", "MX-402", "P-401", "P-402", "P-403", "R-401", "R-402", "R-403", "SP-401", "T-401", "T-402", "V-401", "V-402", "V-403", "V-404", "VLV-401"];

export type PfdScopeId =
  | "scope_a_one_pass"
  | "scope_b_recycle"
  | "scope_c_synthesis_purification"
  | "scope_d_full_plant";

export interface ViewBoxRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface UnitBoxGeo {
  x: number;
  y: number;
  w: number;
  h: number;
  cx: number;
  cy: number;
}

export const FULL_PLANT_VIEWBOX_RECT: ViewBoxRect = { x: 8, y: 18, width: 2464, height: 1539 };

// Focused Band B / Band B+C / Full-Plant framing boxes in canonical 2480x1575 SVG user units.
// Sized with clearance for SOL halos, below-unit KPI pills, and boundary stream stubs.
// Every scope box encloses the active units, stream paths and stream badges (STREAM_GEO b + 138x68)
// with padding: Scope A reaches the S-24 badge (right edge 2383), Scope B the S-26 purge path (2425),
// Scope C the S-25 stub (x 476), the S-43 path (2400) and the Band C bottom badges (bottom edge 1535).
export const SCOPE_VIEWBOXES: Record<PfdScopeId, ViewBoxRect> = {
  scope_a_one_pass: { x: 800, y: 480, w: 1620, h: 440 },
  scope_b_recycle: { x: 500, y: 430, w: 1960, h: 480 },
  scope_c_synthesis_purification: { x: 430, y: 445, w: 2000, h: 1105 },
  scope_d_full_plant: FULL_PLANT_VIEWBOX_RECT,
};

export const SCOPE_ACTIVE_UNITS: Record<PfdScopeId, readonly string[]> = {
  scope_a_one_pass: ["R-403", "E-403B", "V-402", "E-407"],
  scope_b_recycle: ["MX-402", "R-403", "E-403B", "V-402", "SP-401", "C-404", "E-403A", "E-407"],
  scope_c_synthesis_purification: [
    "MX-402", "R-403", "E-403B", "V-402", "SP-401", "C-404", "VLV-401", "T-401", "T-402", "E-404",
    "E-403A", "E-407", "E-408", "V-403", "P-401", "E-409", "E-410", "V-404", "P-402", "E-411", "P-403",
  ],
  scope_d_full_plant: CANONICAL_TAGS_31,
};

export const SCOPE_ACTIVE_STREAMS: Record<PfdScopeId, readonly string[]> = {
  scope_a_one_pass: ["s18", "s19", "s20", "s21", "s22", "s23", "s24"],
  scope_b_recycle: ["s17", "s18", "s19", "s20", "s21", "s22", "s23", "s24", "s26", "s27", "s28"],
  scope_c_synthesis_purification: [
    "s17", "s18", "s19", "s20", "s21", "s22", "s23", "s24", "s25", "s26",
    "s27", "s28", "s29", "s30", "s31", "s32", "s33", "s34", "s35", "s36",
    "s37", "s38", "s39", "s40", "s41", "s42", "s43", "s44", "s45", "s46",
  ],
  scope_d_full_plant: Object.keys(STREAM_GEO),
};

const TAG_TO_UNIT_ID: Record<string, string> = Object.fromEntries(
  Object.entries(UNIT_TAGS).map(([id, [tag]]) => [tag, id])
);

const GLYPH_BY_TAG: Record<string, UnitBoxGeo> = Object.fromEntries(
  GLYPHS.map((g) => [g.tag, { x: g.x, y: g.y, w: g.w, h: g.h, cx: g.cx, cy: g.cy }])
);

export function getUnitGeo(unitId: string, tag?: string): UnitBoxGeo | null {
  const byId = (UNIT_GEO as Record<string, UnitBoxGeo | undefined>)[unitId];
  if (byId) return byId;
  if (tag) {
    const mappedId = TAG_TO_UNIT_ID[tag];
    if (mappedId) {
      const byMapped = (UNIT_GEO as Record<string, UnitBoxGeo | undefined>)[mappedId];
      if (byMapped) return byMapped;
    }
    const byGlyph = GLYPH_BY_TAG[tag];
    if (byGlyph) return byGlyph;
  }
  return GLYPH_BY_TAG[unitId] ?? null;
}

export function normalizeStreamId(id: string): string {
  return id.toLowerCase().replace("-", "");
}

export function computeScopeViewBox(
  scope?: PfdScopeId,
  showFullPlant?: boolean
): ViewBoxRect {
  if (showFullPlant || !scope || scope === "scope_d_full_plant") {
    return FULL_PLANT_VIEWBOX_RECT;
  }
  return SCOPE_VIEWBOXES[scope] ?? FULL_PLANT_VIEWBOX_RECT;
}

export function formatViewBox(rect: ViewBoxRect): string {
  return `${Math.round(rect.x)} ${Math.round(rect.y)} ${Math.round(rect.width)} ${Math.round(rect.height)}`;
} ${rect.y.toFixed(1)} ${rect.w.toFixed(1)} ${rect.h.toFixed(1)}`;
}

export function interpolateViewBox(from: ViewBoxRect, to: ViewBoxRect, t: number): ViewBoxRect {
  const clamped = Math.max(0, Math.min(1, t));
  const eased = clamped < 0.5
    ? 4 * clamped * clamped * clamped
    : 1 - Math.pow(-2 * clamped + 2, 3) / 2;
  return {
    x: from.x + (to.x - from.x) * eased,
    y: from.y + (to.y - from.y) * eased,
    w: from.w + (to.w - from.w) * eased,
    h: from.h + (to.h - from.h) * eased,
  };
}

export function getScopeBandCount(scope?: PfdScopeId, showFullPlant?: boolean): 1 | 2 | 3 {
  if (showFullPlant || !scope || scope === "scope_d_full_plant") {
    return 3;
  }
  if (scope === "scope_c_synthesis_purification") {
    return 2;
  }
  return 1;
}

export function isScopeBandAVisible(scope?: PfdScopeId, showFullPlant?: boolean): boolean {
  return getScopeBandCount(scope, showFullPlant) === 3;
}

// Flowsheet application: PFD pin-and-swap workspace, inspector,
// stream table, plotter, mode switch, vitals, and studio shell.
// Scenario dashboards, glossary portal, and glyph library live
// in sibling modules under js/.
import { adapter } from "./eo_client.js";
/* P0b calibration drawer mount hook (1 of 4): import. */
import { mountCalibrationDrawer } from "./calibration_drawer.js";
import { registerGlossary, hideGlossary, initGlossary }
  from "./glossary.js";
import { GLOSSARY } from "./glossary_data.js";
import { MODULES } from "./modules_data.js";
import { mountScenario1 } from "./scenario1.js";
import { mountScenario2 } from "./scenario2.js";
import { mountScenario3 } from "./scenario3.js";
import { initTutorial } from "./tutorial.js";
import { unitGlyphSvg, glyphSvg, auxKind, UNIT_TAGS, pinBadge,
         pfdDefs, buildPortRegistry, streamPathGeometry,
         parsePathPoints }
  from "./pfd_svg.js";
import { computeYAxisDomain, flatBadgeText } from "./yaxis.js";

/* Page logic. Talks to the solver only through the solver bridge
   below (solverCall), which routes the DESIGN.md JSON contract
   (get_state, set_pinned_value, request_pin, commit_swap, reset_base,
   restore_pins, run_sweep) to a Web Worker holding its own kernel
   instance, falling back to the main-thread adapter in eo_client.js
   when a worker cannot start. Variables carry span (practical
   operating span, variable units) and group (unit_lever/stream_input).
   request_pin candidates carry var_id, label, value, elasticity
   (span-normalized E_k, dimensionless), bucket (active/weak/singular),
   group, and reason, ordered active unit_lever, active stream_input
   (each descending E_k), weak, singular. run_sweep returns points with
   converged flags and ys, plus the current operating point. */
const SPECIES = ["H2", "CO", "CO2", "CH4", "N2", "O2", "H2O", "CH3OH"];
const SPECIES_DISPLAY = { H2: "H₂", CO: "CO", CO2: "CO₂", CH4: "CH₄",
                          N2: "N₂", O2: "O₂", H2O: "H₂O", CH3OH: "CH₃OH" };
const SPECIES_NAME = { H2: "hydrogen", CO: "carbon monoxide", CO2: "carbon dioxide",
                       CH4: "methane", N2: "nitrogen", O2: "oxygen",
                       H2O: "water", CH3OH: "methanol" };
const PIN_SVG = '<svg class="pin-icon" width="11" height="11" viewBox="0 0 12 12" ' +
  'aria-hidden="true"><path d="M7.5 1 L11 4.5 L8.6 5.4 L7.6 8.4 L6.4 7.2 L3.2 10.4 ' +
  'L1.6 8.8 L4.8 5.6 L3.6 4.4 L6.6 3.4 Z" fill="currentColor"/></svg>';
const CANVAS = { w: 2480, h: 1575 };
const SECTION_RECTS = {
  fit:       { x: 0, y: 0,   w: CANVAS.w, h: CANVAS.h },
  /* Quick-jump rects center on each section's main equipment at a
     readable zoom; the rest of the section is a pan away. */
  reformer:  { x: 480, y: 20,  w: 1420, h: 425 },
  synthesis: { x: 120, y: 445, w: 2240, h: 470 },
  refining:  { x: 430, y: 915, w: 1600, h: 645 }
};

/* PFD geometry. Stream path d, badge top-left b (badge is 138 x 68),
   key species k for the badge mole fraction, short badge title.
   Section B reads left to right along the forward spine, with the
   recycle returning right to left along the top corridor. Streams
   15 and 25 cross bands on matched continuation flags: each path
   has two subpaths, one ending at the outgoing flag and one
   starting at the matching incoming flag. */
const STREAM_GEO = {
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
  s46: { d: "M1814,1122 L1477,1122", b: [1560, 1190], k: "CH3OH", short: "Pumped reflux" }
};

/* Equipment tag each stream endpoint terminates on, flush against
   that symbol body outline. "junction" endpoints meet another
   stream at a tee; "boundary" endpoints leave the plant. The
   audit oracle verifies wall contact for every tag target. */
const ENDPOINT_TARGETS = {
  s01: ["boundary", "C-401"], s02: ["C-401", "E-401"],
  s03: ["E-401", "junction"], s04: ["boundary", "junction"],
  s05: ["junction", "R-401"], s06: ["R-401", "R-402"],
  s07: ["boundary", "C-402"], s08: ["C-402", "junction"],
  s09: ["R-402", "E-402"], s10: ["E-402", "junction"],
  s11: ["junction", "V-401"], s12: ["V-401", "MX-401"],
  s13: ["V-401", "boundary"], s14: ["boundary", "MX-401"],
  s15: ["MX-401", "C-403"], s16: ["C-403", "E-405"],
  s17: ["E-405", "MX-402"], s18: ["MX-402", "E-403A"],
  s19: ["E-403A", "R-403"], s20: ["R-403", "E-403B"],
  s21: ["E-403B", "E-407"], s22: ["E-407", "V-402"],
  s23: ["V-402", "SP-401"], s24: ["V-402", "VLV-401"],
  s25: ["VLV-401", "T-401"], s26: ["SP-401", "boundary"],
  s27: ["SP-401", "C-404"], s28: ["C-404", "MX-402"],
  s29: ["T-401", "E-408"], s30: ["E-408", "V-403"],
  s31: ["V-403", "P-401"], s32: ["V-403", "boundary"],
  s33: ["T-401", "E-409"], s34: ["E-409", "T-401"],
  s35: ["junction", "T-402"], s36: ["T-402", "E-410"],
  s37: ["E-410", "V-404"], s38: ["V-404", "P-402"],
  s39: ["V-404", "E-404"], s40: ["T-402", "E-411"],
  s41: ["E-411", "T-402"], s42: ["junction", "P-403"],
  s43: ["E-404", "boundary"], s44: ["P-403", "boundary"],
  s45: ["P-401", "T-401"], s46: ["P-402", "T-402"]
};
/* Unit boxes: x, y, w, h, diagram label lines, sub-label. The inspector
   title comes from the kernel unit label; these lines only fit the box. */
const UNIT_GEO = {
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
  "product-cooler":      { x: 1980, y: 951, w: 150, h: 110, cx: 2055, cy: 990, lines: ["Product cooler"], sub: "refined methanol" }
};
/* Auxiliary equipment drawn as smaller glyphs; selecting one inspects the
   owning unit (condensers, drums, pumps, and reboilers belong to their
   column; the loop-gas preheater and make-up cooler are heat-recovery
   exchangers of the effluent cooler / syngas compressor trains). */
const GLYPHS = [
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
    plate: { x: 1620, y: 1464, w: 70, h: 28 }, label: "P-403 pump" }
];
/* Streams connected to each unit, for the unit inspector. */
const UNIT_STREAMS = {
  "ng-compressor": ["s01", "s02"],
  "feed-preheater": ["s02", "s03"],
  "reformer": ["s03", "s04", "s05", "s06"],
  "atr": ["s06", "s07", "s08", "s09"],
  "whb-cooler": ["s09", "s10", "s11"],
  "syngas-separator": ["s11", "s12", "s13"],
  "co2-mixer": ["s12", "s14", "s15"],
  "syngas-compressor": ["s15", "s16", "s17"],
  "loop-mixer": ["s17", "s28", "s18"],
  "converter": ["s18", "s19", "s20"],
  "effluent-cooler": ["s18", "s19", "s20", "s21", "s22"],
  "flash": ["s22", "s23", "s24"],
  "purge-splitter": ["s23", "s26", "s27"],
  "recycle-compressor": ["s27", "s28"],
  "letdown": ["s24", "s25"],
  "t401": ["s25", "s29", "s30", "s31", "s32", "s33", "s34", "s35", "s45"],
  "t402": ["s35", "s36", "s37", "s38", "s39", "s40", "s41", "s42", "s44", "s46"],
  "product-cooler": ["s39", "s43"]
};

/* Port registry: the single source of truth for stream endpoints,
   shared by rendering and the audit oracle. */
const PORT_REGISTRY = buildPortRegistry(UNIT_GEO, GLYPHS, STREAM_GEO);
const PORT_BY_ID = Object.fromEntries(PORT_REGISTRY.map(p => [p.id, p]));
/* Live P (bar) and Q (MW) callouts. Anchors are parametric along
   the named stream path (fraction t of path length) or fixed at a
   unit; boxes expand away from the pipe after fonts load. Q values
   are live estimates: reboiler and condenser duties from boilup /
   overhead flow times molar enthalpy of vaporization
   (methanol 35,200 J/mol, water 40,650 J/mol). Sensible duties
   (E-403B hot side, E-405, E-407) use constant molar heat
   capacities; E-404 uses liquid heat capacities (methanol
   81 J/(mol K), water 75 J/(mol K)). No duty is exported by the
   solver: E-408 has no phase-split enthalpy in the payload, so
   no E-408 duty is shown. Utility tags are generic; no utility
   supply or return temperature is specified by the model. */
const CP_J_MOL_K = [28.8, 29.1, 37.1, 35.8, 29.0, 29.4, 33.6, 43.9];
const dhVap = xMeoh => xMeoh * 35200 + (1 - xMeoh) * 40650;
function calloutLines(id) {
  const s = sid => streamById(sid);
  if (id.startsWith("P:")) {
    const stream = s(id.slice(2));
    return ["P = " + (stream.P / 100).toFixed(2) + " bar"];
  }
  if (id === "Q:t402-reboiler") {
    const v = varById("t402.stage60.V");
    const q = v.value * dhVap(s("s42").z[7]) * 1.02 / 3.6e6;
    return ["Q = " + q.toFixed(1) + " MW", "Utility: heating (generic)"];
  }
  if (id === "Q:t401-reboiler") {
    const q = s("s34").F * dhVap(s("s33").z[7]) / 3.6e6;
    return ["Q = " + q.toFixed(1) + " MW", "Utility: heating (generic)"];
  }
  if (id === "Q:t402-condenser") {
    const q = s("s36").F * dhVap(s("s36").z[7]) / 3.6e6;
    return ["Q = " + q.toFixed(1) + " MW", "Utility: cooling (generic)"];
  }
  const sensibleQ = (hotId, coldId) => {
    const hot = s(hotId), cold = s(coldId);
    const cpFlow = hot.comp.reduce(
      (sum, n, i) => sum + n * CP_J_MOL_K[i], 0);
    return cpFlow * (hot.T - cold.T) / 3.6e6;
  };
  if (id === "Q:e403b") {
    const q = sensibleQ("s20", "s21");
    return ["Q = " + q.toFixed(1) + " MW (sensible, hot side)",
            "Process heat recovery (paired with E-403A, s18 -> s19)"];
  }
  if (id === "Q:e405") {
    return ["Q = " + sensibleQ("s16", "s17").toFixed(1) + " MW"];
  }
  if (id === "Q:e407") {
    return ["Q = " + sensibleQ("s21", "s22").toFixed(1) + " MW"];
  }
  if (id === "Q:e404") {
    const warm = s("s39"), cold = s("s43");
    const cpLiq = warm.z[7] * 81 + (1 - warm.z[7]) * 75;
    const q = warm.F * cpLiq * (warm.T - cold.T) / 3.6e6;
    return ["Q = " + q.toFixed(1) + " MW"];
  }
  return [id];
}
const CALLOUTS = [
  { id: "P:s25", at: [520, 1170], box: [465, 1098], align: "left" },
  { id: "P:s19", stream: "s19", t: 0.5, box: [1130, 630], align: "left" },
  { id: "P:s35", stream: "s35", t: 0.82, box: [1195, 1200], align: "left" },
  { id: "P:s43", stream: "s43", t: 0.55, box: [2200, 940], align: "left" },
  { id: "Q:t401-reboiler", at: [728, 1445], box: [110, 1478],
    align: "left", leaderPts: [[728, 1445], [755, 1445], [755, 1540],
      [202, 1540], [202, 1522]] },
  { id: "Q:t402-reboiler", at: [1334, 1423], box: [2050, 1458],
    align: "left", leaderPts: [[1334, 1423], [1310, 1423], [1310, 1540],
      [2142, 1540], [2142, 1502]] },
  { id: "Q:t402-condenser", at: [1610, 1044], box: [1540, 1135],
    align: "left" },
  { id: "Q:e403b", at: [1672, 690], box: [1430, 835], align: "left",
    leaderPts: [[1672, 690], [1800, 720], [1800, 857], [1774, 857]] },
  { id: "Q:e405", at: [505, 744], box: [470, 760], align: "left" },
  { id: "Q:e407", at: [1883, 690], box: [1725, 635], align: "left" },
  { id: "Q:e404", at: [2055, 1059], box: [2056, 1110], align: "left" },
];
function parametricPoint(sid, t) {
  const pts = parsePathPoints(STREAM_GEO[sid].d).flat();
  let total = 0;
  const segs = [];
  for (let i = 1; i < pts.length; i++) {
    const len = Math.hypot(pts[i][0] - pts[i - 1][0],
                           pts[i][1] - pts[i - 1][1]);
    segs.push([pts[i - 1], pts[i], len]);
    total += len;
  }
  let target = t * total;
  for (const [a, b, len] of segs) {
    if (target <= len) {
      const f = len ? target / len : 0;
      return [a[0] + f * (b[0] - a[0]), a[1] + f * (b[1] - a[1])];
    }
    target -= len;
  }
  return pts[pts.length - 1];
}
const HALO_CROSSINGS = [];  // Band B unwind leaves no stream crossings

/* Union bounding box of bands, badges, equipment, and stream points;
   the fit view is this box, so headers and badges are never clipped
   by a hand-set canvas rectangle. */
function contentBBox() {
  let x0 = 20, y0 = 30, x1 = CANVAS.w - 20, y1 = 1545;
  for (const g of Object.values(STREAM_GEO)) {
    if (g.hideBadge) continue;
    x0 = Math.min(x0, g.b[0]); y0 = Math.min(y0, g.b[1]);
    x1 = Math.max(x1, g.b[0] + 138); y1 = Math.max(y1, g.b[1] + 68);
  }
  const pad = 12;
  return { x: x0 - pad, y: y0 - pad,
           w: x1 - x0 + 2 * pad, h: y1 - y0 + 2 * pad };
}
SECTION_RECTS.fit = contentBBox();

let currentState = null;      // last state payload from the adapter
/* Solver labels use British spelling in places; rendered text is
   US English, so labels are normalized on ingest. */
const usEnglish = text => String(text || "")
  .replace(/\bvapour\b/g, "vapor").replace(/\bVapour\b/g, "Vapor")
  .replace(/normalised/g, "normalized");
function normalizeState(resp) {
  for (const item of [...(resp.streams || []), ...(resp.units || []),
                      ...(resp.variables || [])]) {
    if (item.label) item.label = usEnglish(item.label);
  }
  return resp;
}
Object.defineProperty(window, "__EO_STATE__",
  { get: () => currentState, configurable: true });
Object.defineProperty(window, "__EO_PORTS__",
  { get: () => PORT_REGISTRY, configurable: true });
let selectedOwner = "s43";    // stream id or unit id shown in the inspector
let basis = "mole";           // "mole" (z_i + F) or "component" (n_i)
let swapMode = null;          // {varId, label, candidates:[{var_id,label,value,elasticity,bucket,reason}]}
/* P0b calibration drawer mount hook (2 of 4): handle. */
let calibrationDrawer = null;
let history = [];             // stack of pin sets [{var_id, value}, ...]
let popoverOpen = false;
let drawerOpen = false;
let weakOpen = false;         // "Low sensitivity here" expansion state
let singularOpen = true;      // blocked-candidate list expansion state
let drawerTab = "table";      // "table" | "units" | "plotter"
let focusActive = false;      // PFD focus dimming after explicit selection
let activeViewPill = null;
let plot = { xId: null, yId: null, y2Id: "", xmin: null, xmax: null, n: 21, tight: false,
             result: null, bounds: null, error: "", busy: false, sig: "", yFilter: "" };
/* P26 soft feasibility bounds, keyed by variable id: the result of
   the kernel probe_bounds command (probed feasible interval, the
   BoundaryReason at each end, and the center-out tried points).
   Soft only: shading and guidance, never an input lock. */
const softBounds = {};
let view = { ...SECTION_RECTS.fit };  // SVG viewBox, survives re-renders

const $ = id => document.getElementById(id);
const esc = s => String(s).replace(/[&<>"']/g,
  c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const varById = id => currentState.variables.find(v => v.id === id);
const streamById = id => currentState.streams.find(s => s.id === id);
const unitById = id => (currentState.units || []).find(u => u.id === id);
const candId = c => c.var_id || c.id;
const candBucket = c => (c.bucket === "weak" || c.bucket === "singular") ? c.bucket : "active";
const candGroup = c => {
  if (c.group === "unit_lever" || c.group === "stream_input" ||
      c.group === "model_parameter") return c.group;
  const v = varById(candId(c));
  return v && (v.group === "stream_input" || v.group === "model_parameter")
    ? v.group : "unit_lever";
};
const groupLabel = g => g === "stream_input" ? "Stream Feed Inputs"
  : g === "model_parameter" ? "Model & Calibration Parameters"
  : "Unit Operating Levers";
function streamNum(s) {
  if (Number.isFinite(s.num)) return s.num;
  const m = String(s.id).match(/(\d+)$/);
  return m ? Number(m[1]) : 0;
}
function streamTitle(s) {
  return streamNum(s) + " · " + cleanLabelText(s.label);
}
function ownerLabel(id) {
  const s = streamById(id);
  if (s) return streamTitle(s);
  const u = unitById(id);
  if (u) return cleanLabelText(u.label);
  return id;
}
/* Stream composition accessors: z and comp are arrays in species order
   (object form tolerated for robustness). */
function zOf(s, sp) {
  if (Array.isArray(s.z)) return s.z[SPECIES.indexOf(sp)];
  return s.z ? s.z[sp] : 0;
}
function nOf(s, sp) {
  if (Array.isArray(s.comp)) return s.comp[SPECIES.indexOf(sp)];
  if (s.comp) return s.comp[sp];
  if (Array.isArray(s.n)) return s.n[SPECIES.indexOf(sp)];
  if (s.n) return s.n[sp];
  return s.F * zOf(s, sp);
}

/* ---------- formatting ---------- */
function fmtGrouped(v, decimals) {
  return v.toLocaleString("en-US",
    { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
}
function fmtF(v) { return fmtGrouped(v, Math.abs(v) >= 1000 ? 0 : 1); }
function fmtZ(v) {
  if (!Number.isFinite(v)) return String(v);
  if (Math.abs(v) < 5e-13) return "0";
  if (Math.abs(v) < 0.0001) return v.toExponential(3);
  return Number(v.toPrecision(5)).toString();
}
function fmtBadgeZ(v) {
  if (!Number.isFinite(v)) return String(v);
  if (v > 0.99) return v.toFixed(4);
  if (v >= 0.01) return v.toFixed(3);
  if (v >= 0.0005) return v.toFixed(3);
  return v === 0 ? "0.000" : v.toExponential(1);
}
function fmtCelsius(kelvin) { return (kelvin - 273.15).toFixed(1); }
function fmtElasticity(e) {
  if (!Number.isFinite(e)) return "-";
  if (e === 0) return "0";
  if (e >= 0.01) return Number(e.toPrecision(3)).toString();
  return e.toExponential(2);
}
function fmtVarValue(v) {
  if (v.id.endsWith(".F")) return fmtF(v.value);
  if (v.id.includes(".z.") || v.id.startsWith("s.") || v.id === "phi" ||
      v.id === "reflux_ratio") return fmtZ(v.value);
  if (v.id.endsWith(".T")) return v.value.toFixed(2);
  if (v.id.endsWith(".P")) return fmtGrouped(v.value, 0);
  if (Math.abs(v.value) < 0.01 && v.value !== 0) return fmtZ(v.value);
  return fmtGrouped(v.value, Math.abs(v.value) >= 100 ? 1 : 3);
}
function inputValue(v) { return Number(v.value.toPrecision(10)).toString(); }
/* Plain-English display labels. Kernel labels carry raw variable
   names and duplicated units; every visible surface (inspector,
   swap banner, candidate cards, popover, tooltips, messages,
   plotter) goes through cleanVarLabel or cleanLabelText so no raw
   snake_case name reaches the page. Approved labels are exact. */
const LABEL_BY_ID = {
  "reflux_ratio": "T-402 reflux ratio (R)",
  "model.t402_murphree_eff": "Murphree vapor efficiency (E_MV)",
  "model.t402_wash_water_frac": "Wash-water ratio",
  "model.t402_distillate_recovery_frac":
    "T-402 distillate recovery factor",
  "model.flash_delta_p_kpa": "Flash drum pressure drop (Delta P)",
  "phi": "Recycle purge fraction",
  "model.compressor_eta_is":
    "Compressor isentropic efficiency (eta_is)",
  "model.exchanger_approach_k":
    "Exchanger approach temperature (Delta T_app)",
  "model.reactor_heat_loss_frac": "Reactor heat-loss fraction",
  "model.t401_meoh_loss_frac": "T-401 methanol loss fraction",
  "model.smr_conversion_coeff":
    "Primary reformer steam-reforming conversion coefficient",
  "model.wgs_extent_frac":
    "Reformer water-gas-shift extent fraction",
  "model.atr_co2_frac":
    "Autothermal reformer (ATR) carbon dioxide fraction",
  "model.converter_k_ref": "Converter kinetic reference rate ratio",
  "model.converter_ea": "Converter apparent activation energy",
  "model.converter_alpha": "Converter approach exponent",
  "sc_ratio": "Steam-to-carbon molar ratio",
  "xi_smr": "Reformer steam-reforming extent",
  "xi_wgs": "Reformer water-gas-shift extent",
  "t_atr": "Autothermal reformer (ATR) outlet temperature",
  "xi_1": "Converter extent (\u03be\u2081)",
  "xi_2": "Converter extent (\u03be\u2082)",
  "t401_reflux_ratio": "T-401 reflux ratio",
  "t401_boilup_ratio": "T-401 boilup ratio",
  "w_wash": "T-402 feed water make-up flow",
};
const DETAIL_BY_ID = {
  "reflux_ratio": "reflux flow per unit distillate flow",
  "model.t402_murphree_eff":
    "actual tray composition change divided by the equilibrium " +
    "change, on T-402 trays",
  "model.t402_wash_water_frac":
    "feed water make-up per unit feed methanol, before " +
    "feed-water credit",
  "model.t402_distillate_recovery_frac":
    "distillate flow per unit feed methanol flow",
  "model.flash_delta_p_kpa":
    "converter outlet to separator vapor",
  "model.t401_meoh_loss_frac": "fraction lost to light ends",
  "model.smr_conversion_coeff": "at the base steam-to-carbon ratio",
  "model.wgs_extent_frac":
    "shift extent per unit steam-reforming extent",
  "model.atr_co2_frac":
    "fraction of oxidized carbon leaving as carbon dioxide " +
    "at base conditions",
  "model.converter_k_ref":
    "rate ratio at the reference temperature 528.15 K",
  "model.converter_ea":
    "sets the temperature slope; no effect at the reference " +
    "temperature 528.15 K",
  "model.converter_alpha":
    "scales the logarithm of the forward rate ratio",
  "sc_ratio": "steam molar flow per unit methane molar flow in feed",
  "xi_smr": "extent of CH\u2084 + H\u2082O \u2192 CO + 3 H\u2082",
  "xi_wgs": "extent of CO + H\u2082O \u2192 CO\u2082 + H\u2082",
  "xi_1": "extent of CO + 2 H\u2082 \u2192 CH\u2083OH",
  "xi_2":
    "extent of CO\u2082 + 3 H\u2082 \u2192 CH\u2083OH + H\u2082O",
  "t401_reflux_ratio": "reflux flow per unit light-ends flow",
  "t401_boilup_ratio": "boilup flow per unit bottoms flow",
};
function formulaSubscripts(text) {
  return String(text || "")
    .replace(/CH3OH/g, "CH\u2083OH").replace(/H2O/g, "H\u2082O")
    .replace(/CO2/g, "CO\u2082").replace(/CH4/g, "CH\u2084")
    .replace(/\bH2\b/g, "H\u2082").replace(/\bN2\b/g, "N\u2082")
    .replace(/\bO2\b/g, "O\u2082").replace(/\s*->\s*/g, " \u2192 ");
}
function approvedPhraseLabel(text) {
  const t = String(text || "").toLowerCase();
  if (/murphree/.test(t)) return LABEL_BY_ID["model.t402_murphree_eff"];
  if (/flash/.test(t) && /pressure drop/.test(t))
    return LABEL_BY_ID["model.flash_delta_p_kpa"];
  if (/compressor/.test(t) && /isentropic/.test(t))
    return LABEL_BY_ID["model.compressor_eta_is"];
  if (/exchanger/.test(t) && /approach/.test(t))
    return LABEL_BY_ID["model.exchanger_approach_k"];
  if (/reactor/.test(t) && /heat[- ]loss/.test(t))
    return LABEL_BY_ID["model.reactor_heat_loss_frac"];
  if (/wash[- ]water/.test(t) && /(ratio|factor)/.test(t))
    return LABEL_BY_ID["model.t402_wash_water_frac"];
  if (/distillate recovery/.test(t))
    return LABEL_BY_ID["model.t402_distillate_recovery_frac"];
  if (/purge fraction/.test(t)) return LABEL_BY_ID["phi"];
  if (/t-402 reflux ratio/.test(t)) return LABEL_BY_ID["reflux_ratio"];
  return null;
}
function cleanLabelText(text, unit) {
  const approved = approvedPhraseLabel(text);
  if (approved) return approved;
  let out = formulaSubscripts(usEnglish(text));
  out = out.replace(/\bT_ref\b/g, "reference temperature")
    .replace(/\bexponent alpha\b/g, "exponent")
    .replace(/\benergy Ea\b/g, "energy")
    .replace(/\bfraction phi\b/g, "fraction")
    .replace(/\b[A-Za-z][A-Za-z0-9]*(?:_[A-Za-z0-9]+)+\b/g, "")
    .replace(/\b(flow) (?:L|V) (leaving)\b/g, "$1 $2")
    .replace(/\bs\.([A-Za-z0-9]+)\b/g, "s($1)");
  const units = ["dimensionless", "kPa", "kmol/h", "J/mol", "bar",
                 "MW", "K"];
  if (unit) units.unshift(unit);
  for (const u of units) {
    out = out.split("(" + u + ")").join("");
  }
  const seen = new Set();
  out = out.replace(/\(([^()]*)\)/g, (whole, inner) => {
    const key = inner.trim().toLowerCase();
    if (!key || seen.has(key)) return "";
    seen.add(key);
    return whole;
  });
  out = out.replace(/\s+/g, " ").replace(/\s+([,;:])/g, "$1")
    .replace(/,\s*,/g, ",").trim().replace(/[,;:]$/, "").trim();
  const dup = out.match(/^(.+?)\s*\(([^()]*)\)$/);
  if (dup && dup[1].trim().toLowerCase() ===
      dup[2].trim().toLowerCase()) out = dup[1].trim();
  out = out.replace(/\s+(F|T|P|x|y|z|Q|L|V)$/, "");
  return out;
}
function cleanProse(text) {
  const keep = ["E_MV", "eta_is", "T_app", "E_k"];
  let out = formulaSubscripts(usEnglish(text));
  keep.forEach((token, i) => {
    out = out.split(token).join("\u0001" + i + "\u0002");
  });
  out = out
    .replace(/\b([A-Za-z][A-Za-z0-9]*(?:_[A-Za-z0-9]+)+)\b/g,
             token => token.replace(/_/g, " "))
    .replace(/\s+/g, " ").trim();
  keep.forEach((token, i) => {
    out = out.split("\u0001" + i + "\u0002").join(token);
  });
  return out;
}
function humanizeId(id) {
  const tail = String(id || "").split(".").pop() || "";
  const words = tail.replace(/_/g, " ").trim();
  return words ? words.charAt(0).toUpperCase() + words.slice(1)
               : "Variable";
}
function cleanVarLabel(v) {
  if (!v) return "Variable";
  if (LABEL_BY_ID[v.id]) return LABEL_BY_ID[v.id];
  if (v.id.includes(".stage"))
    return cleanLabelText(v.label || "", v.unit) || humanizeId(v.id);
  const sym = varSymbol(v.id);
  if (sym !== v.id) return ownerLabel(v.owner) + " " + sym;
  return cleanLabelText(v.label || "", v.unit) || humanizeId(v.id);
}
function varSymbol(id) {
  if (id.endsWith(".F")) return "F";
  if (id.endsWith(".T")) return "T";
  if (id.endsWith(".P")) return "P";
  const z = id.match(/\.z\.(\w+)$/);
  if (z && SPECIES_DISPLAY[z[1]]) return "z(" + SPECIES_DISPLAY[z[1]] + ")";
  const s = id.match(/^s\.(\w+)$/);
  if (s && SPECIES_DISPLAY[s[1]]) return "s(" + SPECIES_DISPLAY[s[1]] + ")";
  if (id === "phi") return "φ";
  if (id === "reflux_ratio") return "R";
  if (id === "xi_1") return "ξ₁";
  if (id === "xi_2") return "ξ₂";
  return id;
}
function varDescription(v) {
  if (DETAIL_BY_ID[v.id]) return DETAIL_BY_ID[v.id];
  if (v.id.endsWith(".F")) return "total molar flow";
  if (v.id.endsWith(".T")) return "temperature";
  if (v.id.endsWith(".P")) return "pressure";
  const z = v.id.match(/\.z\.(\w+)$/);
  if (z && SPECIES_NAME[z[1]]) return SPECIES_NAME[z[1]] + " mole fraction";
  const s = v.id.match(/^s\.(\w+)$/);
  if (s && SPECIES_NAME[s[1]]) return SPECIES_NAME[s[1]] + " fraction in vapor";
  if (v.id === "phi") return "fraction of separator vapor leaving as purge";
  if (LABEL_BY_ID[v.id]) return "";
  return cleanLabelText(v.label || "", v.unit);
}
function varDisplayLabel(v) { return cleanVarLabel(v); }
function unitDisplay(unit) { return unit || "dimensionless"; }

/* ---------- messages ---------- */
function showMessage(text, kind) {
  const el = $("message");
  el.textContent = cleanProse(text);
  el.className = "message active" + (kind ? " " + kind : "");
  el.setAttribute("role", kind === "error" ? "alert" : "status");
}
function clearMessage() { $("message").className = "message"; $("message").textContent = ""; }

/* ---------- PFD rendering ---------- */
function candidateFor(id) {
  return swapMode ? swapMode.candidates.find(c => candId(c) === id) : null;
}
function activeOwners() {
  const owners = new Set();
  if (!swapMode) return owners;
  for (const c of swapMode.candidates) {
    if (candBucket(c) !== "active") continue;
    const v = varById(candId(c));
    if (v) owners.add(v.owner);
  }
  return owners;
}
function ownerClasses(owner) {
  let cls = "";
  if (focusActive && !swapMode && owner === selectedOwner)
    cls += " selected";
  if (swapMode) {
    const target = varById(swapMode.varId);
    if (target && owner === target.owner) cls += " target-owner";
    else if (activeOwners().has(owner)) cls += " candidate-owner";
    else cls += " dimmed";
  } else if (focusActive && owner !== selectedOwner) {
    cls += " focus-dim";
  }
  return cls;
}
function pinMark(pinned, x, y) {
  return pinned
    ? '<g transform="translate(' + x + "," + (y - 10) + ') scale(0.9)">' +
      '<path d="M7.5 1 L11 4.5 L8.6 5.4 L7.6 8.4 L6.4 7.2 L3.2 10.4 L1.6 8.8 ' +
      'L4.8 5.6 L3.6 4.4 L6.6 3.4 Z" fill="#1456c8"/></g>' : "";
}
/* Point where the straight leader from anchor to the callout box
   center crosses the box edge, so the dashed leader stops at the
   box instead of crossing it. */
function clipLeaderToBox(anchor, bx, by, bw, bh) {
  const cx = bx + bw / 2, cy = by + bh / 2;
  const dx = cx - anchor[0], dy = cy - anchor[1];
  let t = 1;
  if (dx > 0) t = Math.min(t, (bx - anchor[0]) / dx);
  else if (dx < 0) t = Math.min(t, (bx + bw - anchor[0]) / dx);
  if (dy > 0) t = Math.min(t, (by - anchor[1]) / dy);
  else if (dy < 0) t = Math.min(t, (by + bh - anchor[1]) / dy);
  t = Math.max(0, Math.min(1, t));
  return [anchor[0] + dx * t, anchor[1] + dy * t];
}
function ownerBBox(owner, forPan) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  const add = (x, y, w, h) => { x0 = Math.min(x0, x); y0 = Math.min(y0, y);
    x1 = Math.max(x1, x + w); y1 = Math.max(y1, y + h); };
  const g = STREAM_GEO[owner];
  if (g) {
    if (!g.hideBadge) add(g.b[0], g.b[1], 138, 68);
    if (forPan || g.hideBadge)
      for (const pt of parsePathPoints(g.d).flat()) add(pt[0], pt[1], 0, 0);
  } else if (UNIT_GEO[owner]) {
    const u = UNIT_GEO[owner]; add(u.x, u.y, u.w, u.h);
    if (u.plate) add(u.plate.x, u.plate.y, u.plate.w, u.plate.h);
    for (const gl of GLYPHS) if (gl.owner === owner) {
      add(gl.x, gl.y, gl.w, gl.h);
      if (gl.plate) add(gl.plate.x, gl.plate.y, gl.plate.w, gl.plate.h);
    }
  }
  if (!Number.isFinite(x0)) return null;
  return { x: x0, y: y0, w: Math.max(x1 - x0, 1), h: Math.max(y1 - y0, 1) };
}
function sectionPillFor(owner) {
  const s = streamById(owner), u = unitById(owner);
  const sec = (s && s.section) || (u && u.section) || "";
  return { A: "reformer", B: "synthesis", C: "refining" }[sec] || null;
}
function setActivePill(name) {
  activeViewPill = name;
  document.querySelectorAll("[data-view]").forEach(btn => {
    const on = btn.dataset.view === name;
    btn.classList.toggle("active", on);
    btn.setAttribute("aria-pressed", on ? "true" : "false");
  });
  updateClearFocusPill();
}
function updateClearFocusPill() {
  const btn = $("clear-focus-btn");
  if (btn) btn.hidden = !(focusActive || activeViewPill);
}
/* Clear PFD focus: full brightness, no halo or dimming, no active
   section pill. The inspector keeps showing selectedOwner, and a
   live swap is never cancelled by clearing focus. */
function clearFocus() {
  if (!focusActive && !activeViewPill) return false;
  focusActive = false;
  setActivePill(null);
  if (currentState) renderAll();
  else updateClearFocusPill();
  return true;
}
function panToOwner(owner, animate) {
  const bb = ownerBBox(owner, true);
  if (!bb) return;
  const w = Math.max(bb.w + 160, 1000), h = Math.max(bb.h + 160, 560);
  fitRect({ x: bb.x + bb.w / 2 - w / 2, y: bb.y + bb.h / 2 - h / 2, w, h },
          animate !== false, { phoneCrop: false });
  setActivePill(sectionPillFor(owner));
}
function renderPfd() {
  let svg = '<svg class="pfd" viewBox="' + view.x + " " + view.y + " " + view.w + " " +
    view.h + '" preserveAspectRatio="xMidYMid meet" role="group" ' +
    'aria-label="Full-plant process flow diagram, streams 1 to 46">' +
    pfdDefs();
  const bands = [
    { y: 30, h: 400, label: "A: Reformer / syngas preparation", lx: 50 },
    { y: 455, h: 445, label: "B: Synthesis loop", lx: 50 },
    { y: 925, h: 620, label: "C: Purification", lx: 50, ly: 955 }
  ];
  for (const band of bands) {
    svg += '<rect class="section-band" x="20" y="' + band.y + '" width="' +
      (CANVAS.w - 40) + '" height="' + band.h + '" rx="12"/>' +
      '<text class="section-label' + (focusActive && !swapMode ? ' focus-dim-el' : '') + '" x="' + band.lx + '" y="' + (band.ly || band.y + 30) + '">' +
      esc(band.label) + "</text>";
  }
  const fitText = (text, width, perChar) => {
    const estimated = text.length * perChar;
    return estimated > width
      ? ' textLength="' + width + '" lengthAdjust="spacingAndGlyphs"' : "";
  };
  const streams = [...currentState.streams].sort((a, b) => streamNum(a) - streamNum(b));
  for (const s of streams) {
    const g = STREAM_GEO[s.id];
    if (!g) continue;
    const [bx, by] = g.b, bw = 138;
    const fVar = varById(s.id + ".F"), tVar = varById(s.id + ".T"),
          zVar = varById(s.id + ".z." + g.k);
    const fPinned = !!(fVar && fVar.pinned), tPinned = !!(tVar && tVar.pinned),
          zPinned = !!(zVar && zVar.pinned);
    const geo = streamPathGeometry(g.d);
    const fromPort = PORT_BY_ID[s.id + ":out"];
    const toPort = PORT_BY_ID[s.id + ":in"];
    svg += '<g class="stream' + ownerClasses(s.id) + '" data-owner="' + esc(s.id) +
      '" data-stream-id="' + esc(s.id) + '">' +
      '<path class="stream-line" data-stream-id="' + esc(s.id) +
      '" data-from-port="' + esc(fromPort.id) + '" data-to-port="' +
      esc(toPort.id) + '" data-from-target="' +
      esc(ENDPOINT_TARGETS[s.id][0]) + '" data-to-target="' +
      esc(ENDPOINT_TARGETS[s.id][1]) +
      '" stroke-linecap="butt" d="' + geo.d + '"' +
      (geo.arrow ? ' marker-end="url(#arrow)"' : "") + '/>' +
      '<path class="stream-hit" d="' + g.d + '"><title>' + esc(streamTitle(s)) +
      " stream</title></path>" +
      (g.leaderPts ? '<polyline class="badge-leader" points="' +
        g.leaderPts.map(p => p[0] + "," + p[1]).join(" ") + '"/>' :
       g.leader ? '<line class="badge-leader" x1="' + g.leader[0] + '" y1="' + g.leader[1] +
        '" x2="' + g.leader[2] + '" y2="' + g.leader[3] + '"/>' : '') +
      (g.hideBadge ? "" :
      '<rect class="badge-box" x="' + bx + '" y="' + by + '" width="' + bw +
      '" height="68" rx="18"><title>' + esc(streamTitle(s)) + " stream</title></rect>" +
      '<text class="badge-title" x="' + (bx + 8) + '" y="' + (by + 16) + '"' +
      fitText(streamNum(s) + " " + g.short, 122, 7.2) + '>' +
      streamNum(s) + " " + esc(g.short) + "</text>" +
      '<text class="badge-line' + (fPinned ? " pinned" : "") + '" x="' + (bx + 8) +
      '" y="' + (by + 33) + '">F = ' + fmtF(s.F) + " kmol/h</text>" +
      pinMark(fPinned, bx + bw - 16, by + 33) +
      '<text class="badge-line' + (tPinned ? " pinned" : "") + '" x="' + (bx + 8) +
      '" y="' + (by + 49) + '">T = ' + fmtCelsius(s.T) + " °C</text>" +
      pinMark(tPinned, bx + bw - 16, by + 49) +
      '<text class="badge-line' + (zPinned ? " pinned" : "") + '" x="' + (bx + 8) +
      '" y="' + (by + 64) + '">z(' + SPECIES_DISPLAY[g.k] + ") = " +
      fmtBadgeZ(zOf(s, g.k)) + "</text>" + pinMark(zPinned, bx + bw - 16, by + 64)) +
      (g.flags || []).map(flag =>
        '<g class="continuation-flag" data-continuation="' +
        streamNum(s) + '" data-flag="' + esc(flag.label) + '">' +
        '<rect class="continuation-flag-box" x="' + flag.x + '" y="' +
        flag.y + '" width="88" height="28" rx="14" fill="' +
        flag.color + '"><title>' + esc(flag.label) +
        " continuation flag</title></rect>" +
        '<text class="continuation-flag-text" x="' + (flag.x + 44) +
        '" y="' + (flag.y + 18) + '">' + esc(flag.label) +
        "</text></g>").join("") +
      "</g>";
  }
  for (const glyph of GLYPHS) {
    const plate = glyph.plate ||
      { x: glyph.x, y: glyph.y + glyph.h - 30, w: glyph.w, h: 28 };
    svg += '<g class="unit' + ownerClasses(glyph.owner) + '" data-owner="' +
      esc(glyph.owner) + '" data-unit-id="' + esc(glyph.owner) +
      '" data-equipment-tag="' + esc(glyph.tag) +
      '" data-equip-x="' + glyph.x + '" data-equip-y="' + glyph.y +
      '" data-equip-w="' + glyph.w + '" data-equip-h="' + glyph.h + '">' +
      glyphSvg(auxKind(glyph.label), glyph,
        ownerLabel(glyph.owner) + ": " + glyph.label, glyph) +
      '<rect class="unit-label-plate" data-unit-id="' + esc(glyph.owner) +
      '" data-plate-tag="' + esc(glyph.tag) +
      '" x="' + plate.x + '" y="' + plate.y +
      '" width="' + plate.w + '" height="' + plate.h + '" rx="7"/>' +
      '<text class="unit-sub glyph-label" x="' + (plate.x + plate.w / 2) +
      '" y="' + (plate.y + (glyph.sub ? 16 : 18)) + '"' +
      fitText(glyph.label, plate.w - 12, 6.1) + '>' + esc(glyph.label) +
      "</text>" +
      (glyph.sub
        ? '<text class="unit-sub glyph-sub" x="' +
          (plate.x + plate.w / 2) + '" y="' + (plate.y + 32) + '"' +
          fitText(glyph.sub, plate.w - 12, 5.9) + '>' +
          esc(glyph.sub) + "</text>"
        : "") +
      "</g>";
  }
  for (const [uid, u] of Object.entries(UNIT_GEO)) {
    const tag = (UNIT_TAGS[uid] || [uid])[0];
    const name = u.column ? tag : tag + " " + u.lines.join(" ");
    const plate = u.plate ||
      { x: u.x, y: u.y + u.h - 30, w: u.w, h: 28 };
    const pinnedCount = currentState.variables.filter(
      v => v.owner === uid && v.pinned).length;
    const pin = u.pin || [u.x - 4, u.y + 10];
    svg += '<g class="unit' + ownerClasses(uid) + '" data-owner="' + esc(uid) +
      '" data-unit-id="' + esc(uid) + '" data-equipment-tag="' +
      esc(tag) + '" data-equip-x="' + u.x + '" data-equip-y="' + u.y +
      '" data-equip-w="' + u.w + '" data-equip-h="' + u.h + '">' +
      unitGlyphSvg(uid, u, ownerLabel(uid), u) +
      '<rect class="unit-label-plate" data-unit-id="' + esc(uid) +
      '" data-plate-tag="' + esc(tag) +
      '" x="' + plate.x + '" y="' + plate.y +
      '" width="' + plate.w + '" height="' + plate.h + '" rx="8"/>' +
      '<text class="unit-label" x="' + (plate.x + plate.w / 2) + '" y="' +
      (plate.y + (plate.h > 32 ? 17 : 12)) + '"' +
      fitText(name, plate.w - 12, 6.7) + '>' +
      esc(name) + "</text>" +
      '<text class="unit-sub" x="' + (plate.x + plate.w / 2) + '" y="' +
      (plate.y + (plate.h > 32 ? 33 : 24)) + '"' +
      fitText(u.sub, plate.w - 12, 5.9) + '>' +
      esc(u.sub) + "</text>" +
      pinBadge(pin[0], pin[1], pinnedCount, uid) + "</g>";
  }
  for (const halo of HALO_CROSSINGS) {
    svg += '<rect class="halo-crossing" data-over="' + halo.over +
      '" data-under="' + halo.under + '" x="' + (halo.x - 9) +
      '" y="' + (halo.y - 9) + '" width="18" height="18"/>' +
      '<line class="halo-over" x1="' + halo.x +
      '" y1="' + (halo.y - 9) + '" x2="' + halo.x + '" y2="' +
      (halo.y + 9) + '"/>';
  }
  svg += '<g class="spec-legend' + (focusActive && !swapMode ? ' focus-dim-el' : '') + '" data-spec-legend="1">' +
    '<rect class="spec-legend-box" x="2035" y="1185" width="410" ' +
    'height="225" rx="12"/>' +
    '<text class="spec-legend-title" x="2055" y="1218">' +
    'Legend and scope</text>' +
    '<circle class="legend-pin-badge" cx="2068" cy="1248" r="11"/>' +
    '<text class="legend-pin-num spec-legend-pin-num" x="2068" ' +
    'y="1252">1</text>' +
    '<text class="spec-legend-text" x="2090" y="1253">' +
    'Blue pin badge: pinned inputs on unit</text>' +
    '<text class="spec-legend-text spec-legend-blue" x="2055" ' +
    'y="1283">Blue badge line: pinned input (editable)</text>' +
    '<text class="spec-legend-text" x="2055" y="1313">' +
    'Dark badge line: calculated value</text>' +
    '<text class="spec-legend-text" x="2055" y="1343">' +
    'T-401: I/O shortcut; T-402: 60-stage NRTL MESH</text>' +
    '<text class="spec-legend-text" x="2055" y="1373">' +
    'Q (MW): live sensible or latent estimate</text>' +
    '<text class="spec-legend-text" x="2055" y="1403">' +
    'E-408 duty: not exported by solver</text></g>' +
    '<text class="terminal-label' + (focusActive && !swapMode ? ' focus-dim-el' : '') + '" data-terminal="s26" x="2305" ' +
    'y="493">battery limit</text>' +
    '<text class="terminal-label' + (focusActive && !swapMode ? ' focus-dim-el' : '') + '" data-terminal="s13" x="1950" ' +
    'y="418">battery limit</text>' +
    '<text class="terminal-label' + (focusActive && !swapMode ? ' focus-dim-el' : '') + '" data-terminal="s32" x="1240" ' +
    'y="948">to fuel (battery limit)</text>' +
    '<text class="terminal-label' + (focusActive && !swapMode ? ' focus-dim-el' : '') + '" data-terminal="s44" x="1885" ' +
    'y="1428">battery limit</text>';
  for (const callout of CALLOUTS) {
    const lines = calloutLines(callout.id);
    const anchorPt = callout.stream
      ? parametricPoint(callout.stream, callout.t) : callout.at;
    const [bx, by] = callout.box;
    const estW = Math.max(...lines.map(l => l.length)) * 6.4 + 18;
    const boxH = lines.length * 16 + 12;
    svg += '<g class="pfd-callout' + (focusActive && !swapMode ? ' focus-dim-el' : '') + '" data-callout="' + esc(callout.id) +
      '" data-anchor-x="' + anchorPt[0].toFixed(1) +
      '" data-anchor-y="' + anchorPt[1].toFixed(1) + '">' +
      (callout.leaderPts
        ? '<polyline class="callout-leader" points="' +
          callout.leaderPts.map(p => p[0] + "," + p[1]).join(" ") + '"/>'
        : (() => { const end = clipLeaderToBox(anchorPt, bx, by, estW, boxH);
            return '<line class="callout-leader" x1="' + anchorPt[0] +
              '" y1="' + anchorPt[1] + '" x2="' + end[0].toFixed(1) +
              '" y2="' + end[1].toFixed(1) + '"/>'; })()) +
      '<rect class="callout-box" x="' + bx + '" y="' + by +
      '" width="' + estW + '" height="' + boxH + '" rx="7"/>' +
      lines.map((line, i) =>
        '<text class="callout-text" x="' + (bx + 9) + '" y="' +
        (by + 19 + i * 16) + '">' + esc(line) + "</text>").join("") +
      "</g>";
  }
  if (focusActive && !swapMode) {
    const bb = ownerBBox(selectedOwner, false);
    if (bb) {
      const pad = 10;
      svg += '<g class="focus-halo-wrap" aria-hidden="true">' +
        '<rect class="focus-halo" x="' + (bb.x - pad) + '" y="' + (bb.y - pad) +
        '" width="' + (bb.w + pad * 2) + '" height="' + (bb.h + pad * 2) +
        '" rx="16"/>' +
        '<circle class="focus-beacon" cx="' + (bb.x + bb.w + pad) +
        '" cy="' + (bb.y - pad) + '" r="9"/></g>';
    }
  }
  svg += "</svg>";
  $("pfd").innerHTML = svg;
  updateClearFocusPill();
  document.fonts.ready.then(() => {
    for (const group of document.querySelectorAll(".pfd-callout")) {
      const rect = group.querySelector(".callout-box");
      const texts = [...group.querySelectorAll(".callout-text")];
      if (!rect || !texts.length) continue;
      const width = Math.max(
        ...texts.map(el => el.getComputedTextLength())) + 18;
      rect.setAttribute("width", width.toFixed(1));
      const leader = group.querySelector("line.callout-leader");
      if (leader) {
        const end = clipLeaderToBox(
          [+group.dataset.anchorX, +group.dataset.anchorY],
          +rect.getAttribute("x"), +rect.getAttribute("y"),
          width, +rect.getAttribute("height"));
        leader.setAttribute("x2", end[0].toFixed(1));
        leader.setAttribute("y2", end[1].toFixed(1));
      }
    }
  });
}

/* ---------- pan / zoom ---------- */
function applyView() {
  const svg = $("pfd").querySelector("svg.pfd");
  if (svg) svg.setAttribute("viewBox",
    view.x + " " + view.y + " " + view.w + " " + view.h);
}
function clampView() {
  view.w = Math.min(Math.max(view.w, 260), CANVAS.w * 1.15);
  view.h = Math.min(Math.max(view.h, 160), CANVAS.h * 1.15);
  view.x = Math.min(Math.max(view.x, -220), CANVAS.w - view.w + 220);
  view.y = Math.min(Math.max(view.y, -160), CANVAS.h - view.h + 160);
}
function fitRect(rect, animate, opts) {
  const box = $("pfd").getBoundingClientRect();
  const boxAspect = box.width > 0 && box.height > 0 ? box.width / box.height : 1.4;
  const aspect = Math.min(Math.max(boxAspect, 1.1), 2.4);
  let w = rect.w, h = rect.h;
  const phoneCrop = rect !== SECTION_RECTS.fit &&
    !(opts && opts.phoneCrop === false);
  if (phoneCrop && boxAspect < 1) {  // phone section: crop to readable width
    w = Math.min(rect.w, 950); h = w / boxAspect;
  } else if (w / h > aspect) h = w / aspect;   // expand, never crop
  else w = h * aspect;
  const target = { x: rect.x + rect.w / 2 - w / 2, y: rect.y + rect.h / 2 - h / 2, w, h };
  if (!animate || window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
    view = target; clampView(); applyView(); return;
  }
  const from = { ...view }, t0 = performance.now(), dur = 420;
  const step = now => {
    const t = Math.min(1, (now - t0) / dur), e = 1 - Math.pow(1 - t, 3);
    view = { x: from.x + (target.x - from.x) * e,
             y: from.y + (target.y - from.y) * e,
             w: from.w + (target.w - from.w) * e,
             h: from.h + (target.h - from.h) * e };
    applyView();
    if (t < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}
function zoomAt(factor, clientX, clientY) {
  setActivePill(null);
  const box = $("pfd").getBoundingClientRect();
  const fx = clientX === undefined ? 0.5 : (clientX - box.left) / box.width;
  const fy = clientY === undefined ? 0.5 : (clientY - box.top) / box.height;
  const cx = view.x + fx * view.w, cy = view.y + fy * view.h;
  view.w *= factor; view.h *= factor;
  clampView();
  view.x = cx - fx * view.w; view.y = cy - fy * view.h;
  clampView(); applyView();
}
function initPanZoom() {
  const el = $("pfd");
  const pointers = new Map();
  let dragStart = null, pinchDist = 0, moved = false;
  el.addEventListener("wheel", event => {
    event.preventDefault();
    zoomAt(event.deltaY > 0 ? 1.14 : 1 / 1.14, event.clientX, event.clientY);
  }, { passive: false });
  el.addEventListener("pointerdown", event => {
    pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (pointers.size === 1) {
      dragStart = { x: event.clientX, y: event.clientY, view: { ...view } };
      moved = false;
    } else if (pointers.size === 2) {
      const [a, b] = [...pointers.values()];
      pinchDist = Math.hypot(a.x - b.x, a.y - b.y);
      dragStart = null;
    }
  });
  el.addEventListener("pointermove", event => {
    if (!pointers.has(event.pointerId)) return;
    pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    const box = el.getBoundingClientRect();
    if (pointers.size === 2) {
      const [a, b] = [...pointers.values()];
      const dist = Math.hypot(a.x - b.x, a.y - b.y);
      if (pinchDist > 0 && dist > 0) {
        zoomAt(pinchDist / dist, (a.x + b.x) / 2, (a.y + b.y) / 2);
        moved = true;
      }
      pinchDist = dist;
      return;
    }
    if (!dragStart) return;
    const dx = event.clientX - dragStart.x, dy = event.clientY - dragStart.y;
    if (Math.hypot(dx, dy) > 4) { moved = true; el.classList.add("dragging"); }
    if (moved) {
      setActivePill(null);
      view.x = dragStart.view.x - dx / box.width * dragStart.view.w;
      view.y = dragStart.view.y - dy / box.height * dragStart.view.h;
      clampView(); applyView();
    }
  });
  const endPointer = event => {
    pointers.delete(event.pointerId);
    if (pointers.size === 0) {
      dragStart = null;
      el.classList.remove("dragging");
      if (moved) {           // swallow the click that ends a pan/pinch
        const swallow = e => { e.stopPropagation(); e.preventDefault(); };
        el.addEventListener("click", swallow, { capture: true, once: true });
        setTimeout(() => el.removeEventListener("click", swallow, { capture: true }), 350);
        moved = false;
      }
    }
  };
  el.addEventListener("pointerup", endPointer);
  el.addEventListener("pointercancel", endPointer);
}

/* ---------- inspector ---------- */
function varRow(v, opts) {
  opts = opts || {};
  const cand = candidateFor(v.id);
  const bucket = cand ? candBucket(cand) : null;
  let valueHtml;
  if (v.pinned) {
    valueHtml = '<input type="text" inputmode="decimal" data-edit="' + esc(v.id) +
      '" value="' + inputValue(v) + '" aria-label="' + esc(varDisplayLabel(v)) +
      ' pinned value in ' + esc(unitDisplay(v.unit)) + '">';
  } else {
    valueHtml = '<span class="var-value">' + fmtVarValue(v) + "</span>";
  }
  let extra = "";
  if (v.id.endsWith(".T")) {
    extra = '<span class="sub">= ' + fmtCelsius(v.value) + " °C</span>";
  }
  let action;
  if (bucket === "active" || bucket === "weak") {
    action = '<button class="release-btn' + (bucket === "weak" ? " weak" : "") +
      '" data-release="' + esc(v.id) + '">Release this pin</button>';
  } else if (bucket === "singular") {
    action = '<button class="blocked-btn" disabled title="' +
      esc(cleanProse(cand.reason ||
        "Cannot move the target at this operating point.")) +
      '">Blocked</button>';
  } else if (v.pinned) {
    action = '<span class="pinned-tag">' + PIN_SVG + " Pinned</span>";
  } else {
    action = '<button class="pin-btn" data-pin="' + esc(v.id) + '"' +
      (swapMode ? " disabled" : "") + ' aria-label="Pin ' +
      esc(varDisplayLabel(v)) + '">' + PIN_SVG + " Pin</button>";
  }
  const rowTitle = opts.label ? cleanLabelText(opts.label, v.unit) ||
      opts.label : varSymbol(v.id);
  let rowDetail = varDescription(v);
  const titleKey = rowTitle.toLowerCase();
  const detailKey = rowDetail.toLowerCase();
  if (rowDetail && (detailKey === titleKey ||
      detailKey.includes(titleKey) || titleKey.includes(detailKey)))
    rowDetail = "";
  let html = '<div class="var-row' + (v.pinned ? " pinned" : "") +
    (bucket === "active" ? " candidate-row" : bucket === "weak" ? " weak-row" : "") + '">' +
    '<span class="var-label"><b>' + esc(rowTitle) + "</b>" +
    (rowDetail ? ": " + esc(rowDetail) : "") + extra + "</span>" +
    valueHtml +
    '<span class="var-unit">' + esc(unitDisplay(v.unit)) + "</span>" +
    (cand ? '<span class="group-tag">' + esc(groupLabel(candGroup(cand))) + "</span>" : "") +
    action + "</div>";
  if (bucket === "weak" || bucket === "singular") {
    html += '<div class="row-reason">' +
      esc(cleanProse(cand.reason || (bucket === "weak"
        ? "Low sensitivity at this operating point."
        : "Cannot move the target at this operating point."))) +
      " (E<sub>k</sub> = " + fmtElasticity(cand.elasticity) + ", dimensionless)</div>";
  }
  return html;
}
function basisToggleHtml() {
  return '<div class="basis-toggle" role="group" aria-label="Composition basis">' +
    '<button data-basis="mole" class="' + (basis === "mole" ? "active" : "") +
    '">Mole Fraction + Total Flow</button>' +
    '<button data-basis="component" class="' + (basis === "component" ? "active" : "") +
    '">Component Molar Flows</button></div>';
}
function streamInspector(sid) {
  const s = streamById(sid);
  let html = "<h2>" + esc(streamTitle(s)) + " stream</h2>" +
    '<p class="owner-kind">Section ' + esc(s.section || "") +
    ' stream state (F, z<sub>i</sub>, T, P) with Σ<sub>i</sub> z<sub>i</sub> = 1</p>' +
    basisToggleHtml();
  const fVar = varById(sid + ".F"), tVar = varById(sid + ".T"), pVar = varById(sid + ".P");
  if (basis === "mole") {
    if (fVar) html += varRow(fVar);
    if (tVar) html += varRow(tVar);
    if (pVar) html += varRow(pVar);
    html += "<h3>Composition: mole fractions z<sub>i</sub> (dimensionless)</h3>";
    for (const sp of SPECIES) {
      const v = varById(sid + ".z." + sp);
      if (v) html += varRow(v);
    }
    let remainder = null;
    const meoh = varById(sid + ".z.CH3OH");
    if (meoh && !meoh.pinned) remainder = "CH3OH";
    else remainder = SPECIES.find(sp => {
      const v = varById(sid + ".z." + sp); return v && !v.pinned;
    }) || null;
    const sumZ = SPECIES.reduce((acc, sp) => acc + zOf(s, sp), 0);
    const pinnedSum = SPECIES
      .filter(sp => { const v = varById(sid + ".z." + sp); return v && v.pinned; })
      .reduce((acc, sp) => acc + zOf(s, sp), 0);
    if (remainder) {
      html += '<div class="remainder-row"><b>Auto-Balance (Remainder)</b>: z(' +
        SPECIES_DISPLAY[remainder] + ") = " + fmtZ(zOf(s, remainder)) +
        " = 1 − Σ(other z<sub>i</sub>); Σ<sub>i</sub> z<sub>i</sub> = " +
        sumZ.toFixed(6) + ".</div>";
    } else {
      html += '<div class="remainder-row"><b>Auto-Balance (Remainder)</b>: ' +
        "1 − Σ(pinned z<sub>i</sub>) = " + fmtZ(1 - pinnedSum) +
        "; Σ<sub>i</sub> z<sub>i</sub> = " + sumZ.toFixed(6) + ".</div>";
    }
  } else {
    if (tVar) html += varRow(tVar);
    if (pVar) html += varRow(pVar);
    html += "<h3>Composition: component molar flows n<sub>i</sub> (kmol/h)</h3>" +
      '<p class="note">n<sub>i</sub> = F·z<sub>i</sub>. A component flow is shown blue ' +
      "when both F and z<sub>i</sub> are pinned. Switch to the mole-fraction basis " +
      "to pin z<sub>i</sub>.</p>";
    const fPinned = !!(fVar && fVar.pinned);
    for (const sp of SPECIES) {
      const zVar = varById(sid + ".z." + sp);
      const blue = fPinned && !!(zVar && zVar.pinned);
      html += '<div class="var-row' + (blue ? " pinned" : "") + '">' +
        '<span class="var-label"><b>n(' + SPECIES_DISPLAY[sp] + ")</b>: " +
        esc(SPECIES_NAME[sp]) + "</span>" +
        '<span class="var-value">' + fmtF(nOf(s, sp)) + "</span>" +
        '<span class="var-unit">kmol/h</span>' +
        (blue ? '<span class="pinned-tag">' + PIN_SVG + " Pinned</span>" : "") + "</div>";
    }
    if (fVar) html += varRow(fVar);
    const sumN = SPECIES.reduce((acc, sp) => acc + nOf(s, sp), 0);
    html += '<div class="remainder-row"><b>Auto-Balance (Remainder)</b>: ' +
      "Σ<sub>i</sub> n<sub>i</sub> = " + fmtF(sumN) + " kmol/h = F; " +
      "Σ<sub>i</sub> z<sub>i</sub> = 1 by construction.</div>";
  }
  return html;
}
function streamSummaryRow(sid) {
  const s = streamById(sid);
  if (!s) return "";
  return '<button class="summary-row" data-select-owner="' + esc(sid) + '"><span><b>' +
    esc(streamTitle(s)) + '</b></span><span>F = ' + fmtF(s.F) + " kmol/h · T = " +
    fmtCelsius(s.T) + " °C · P = " + fmtGrouped(s.P, 0) + " kPa</span></button>";
}
function unitInspector(uid) {
  const unit = unitById(uid);
  const label = unit ? cleanLabelText(unit.label)
    : (UNIT_GEO[uid] ? UNIT_GEO[uid].lines.join(" ") : uid);
  let html = "<h2>" + esc(label) + "</h2>" +
    '<p class="owner-kind">Unit' + (unit && unit.section ? ": section " + esc(unit.section) : "") +
    "</p>";
  const unitVars = currentState.variables.filter(v => v.owner === uid);
  if (unitVars.length) {
    html += "<h3>Unit variables</h3>";
    const row = v => varRow(v, { label: cleanVarLabel(v) });
    const stageLike = v => /(^|[._-])(stage|tray)\d*([._-]|$)|\.(x|y)\.|_j\d|\.j\d/i
      .test(v.id) || /\bstage\b|\btray\b/i.test(v.label || "");
    if (unitVars.length > 14) {
      const specs = unitVars.filter(v => v.pinned || v.group === "unit_lever" || !stageLike(v));
      const stage = unitVars.filter(v => !specs.includes(v));
      for (const v of specs) html += row(v);
      if (stage.length) {
        html += '<details class="stage-vars"><summary>Stage variables (' +
          stage.length + "): tray compositions, temperatures, and flows</summary>" +
          stage.map(row).join("") + "</details>";
      }
    } else {
      for (const v of unitVars) html += row(v);
    }
  } else {
    html += '<p class="note">No unit variables; select a connected stream to pin ' +
      "its F, z<sub>i</sub>, T, or P.</p>";
  }
  const connected = UNIT_STREAMS[uid] || [];
  if (connected.length) {
    html += "<h3>Connected streams</h3>";
    for (const sid of connected) html += streamSummaryRow(sid);
  }
  if (uid === "effluent-cooler") {
    html += '<p class="note">Heat recovery: converter effluent (streams 20–22) ' +
      "preheats the mixed loop gas (stream 18 to stream 19).</p>";
  }
  if (uid === "t401" || uid === "t402") {
    html += '<p class="note">Condenser, reflux drum, reflux pump, and reboiler ' +
      "are drawn beside the column and inspect as part of this unit.</p>";
  }
  return html;
}
function renderInspector() {
  $("inspector").innerHTML = streamById(selectedOwner)
    ? streamInspector(selectedOwner) : unitInspector(selectedOwner);
}

/* ---------- status bar, popover, swap banner, stream table ---------- */
function renderStatus() {
  const pill = $("dof-pill");
  const dof = swapMode ? -1 : currentState.dof;
  if (swapMode) {
    pill.textContent = "DOF: -1 (Release 1 pin)";
    pill.className = "dof-pill release";
  } else if (!currentState.converged) {
    pill.textContent = "DOF: " + dof + " (Not converged)";
    pill.className = "dof-pill failed";
  } else if (dof === 0) {
    pill.textContent = "DOF: 0 (Solved)";
    pill.className = "dof-pill solved";
  } else if (dof < 0) {
    pill.textContent = "DOF: " + dof + " (Release " + (-dof) + " pin" + (dof < -1 ? "s" : "") + ")";
    pill.className = "dof-pill release";
  } else {
    pill.textContent = "DOF: " + dof + " (Pin " + dof + " more)";
    pill.className = "dof-pill release";
  }
  const parts = [];
  if (currentState.iterations !== undefined) {
    parts.push(currentState.iterations + " Newton iteration" + (currentState.iterations === 1 ? "" : "s"));
  }
  if (currentState.max_residual !== undefined) {
    parts.push("max residual " + Number(currentState.max_residual).toExponential(2));
  }
  if (currentState.solve_ms !== undefined) {
    parts.push(Number(currentState.solve_ms).toFixed(1) + " ms");
  }
  if (Array.isArray(currentState.blt_blocks) && currentState.blt_blocks.length) {
    const blt = currentState.blt_blocks;
    parts.push("BLT: " + blt.length + " blocks, largest " + Math.max(...blt));
  }
  $("solve-info").textContent = parts.join(" · ");
  $("undo-btn").disabled = history.length === 0;
  document.body.dataset.eoDof = String(dof);
  document.body.dataset.eoConverged = currentState.converged ? "1" : "0";
  renderVitals();
}
function renderPopover() {
  const pop = $("active-inputs-popover");
  $("active-inputs-btn").setAttribute("aria-expanded", popoverOpen ? "true" : "false");
  pop.hidden = !popoverOpen;
  if (!popoverOpen) return;
  let html = "<h2>Active Inputs (" + currentState.pins.length + " pinned)</h2>";
  for (const id of currentState.pins) {
    const v = varById(id);
    if (!v) continue;
    const cand = candidateFor(id);
    html += '<button class="pin-item' + (cand ? " cand-" + candBucket(cand) : "") +
      '" data-select-owner="' + esc(v.owner) + '"><span>' + PIN_SVG + " " +
      esc(varDisplayLabel(v)) + (cand ? ' <span class="group-tag">' +
        esc(groupLabel(candGroup(cand))) + "</span>" : "") +
      '</span><span class="val">' + fmtVarValue(v) + " " +
      esc(unitDisplay(v.unit)) + "</span></button>";
  }
  html += '<p class="note">Select an input to inspect its stream or unit.</p>';
  pop.innerHTML = html;
}
function candidateCard(c, maxElasticity) {
  const v = varById(candId(c));
  const bucket = candBucket(c);
  const label = v ? varDisplayLabel(v)
    : (cleanLabelText(c.label || "") || humanizeId(candId(c)));
  const value = v ? fmtVarValue(v) + " " + unitDisplay(v.unit)
                  : (Number.isFinite(c.value) ? fmtZ(c.value) : "");
  let html = '<button class="candidate-btn ' + bucket + '" data-release="' +
    esc(candId(c)) + '"' + (bucket === "singular" ? " disabled" : "") + ">" +
    '<span class="cand-head"><span>' + esc(label) + '</span><span class="val">= ' +
    esc(value) + "</span></span>";
  if (bucket === "active") {
    /* Log-scaled bar: active E_k spans 1e-6 (floor) to the strongest lever. */
    const e = Number.isFinite(c.elasticity) ? Math.max(c.elasticity, 1e-12) : 1e-12;
    const top = Math.max(Math.log10(maxElasticity || e), -5.9);
    const pct = Math.min(100, Math.max(6,
      6 + 94 * (Math.log10(e) + 6) / (top + 6)));
    html += '<span class="sens"><span class="sens-bar"><span style="width:' +
      pct.toFixed(1) + '%"></span></span><span>E<sub>k</sub> = ' +
      fmtElasticity(c.elasticity) + "</span></span>";
  } else {
    html += '<span class="cand-reason">' +
      esc(cleanProse(c.reason || (bucket === "weak"
        ? "Low sensitivity at this operating point."
        : "Cannot move the target at this operating point."))) +
      " (E<sub>k</sub> = " + fmtElasticity(c.elasticity) + ", dimensionless)</span>";
  }
  return html + "</button>";
}
function renderSwapBanner() {
  const banner = $("swap-banner");
  if (!swapMode) { banner.className = "swap-banner"; banner.innerHTML = ""; return; }
  const active = swapMode.candidates.filter(c => candBucket(c) === "active");
  const weak = swapMode.candidates.filter(c => candBucket(c) === "weak");
  const singular = swapMode.candidates.filter(c => candBucket(c) === "singular");
  const maxE = active.reduce((m, c) =>
    Math.max(m, Number.isFinite(c.elasticity) ? c.elasticity : 0), 0);
  let html = '<div class="swap-title">Release 1 pin to fix ' + esc(swapMode.label) +
    '</div><div class="swap-note">Highlighted inputs on the diagram can move this ' +
    "target; unit operating levers are listed before stream feed inputs, each " +
    "strongest first by E<sub>k</sub> (span-normalized elasticity, " +
    "dimensionless). Select one to complete the swap; the flowsheet re-solves " +
    "immediately at DOF = 0.</div>";
  if (active.length) {
    for (const group of ["unit_lever", "stream_input", "model_parameter"]) {
      const inGroup = active.filter(c => candGroup(c) === group);
      if (!inGroup.length) continue;
      html += '<div class="group-head">' + groupLabel(group) + "</div>" +
        '<div class="candidate-grid">' +
        inGroup.map(c => candidateCard(c, maxE)).join("") + "</div>";
    }
  } else {
    html += '<p class="swap-note">No pinned input can move this target strongly ' +
      "at this operating point.</p>";
  }
  if (weak.length) {
    html += '<div class="bucket-head"><button class="bucket-toggle" id="weak-toggle" ' +
      'aria-expanded="' + (weakOpen ? "true" : "false") + '">' +
      (weakOpen ? "▾" : "▸") + " Low sensitivity here (" + weak.length +
      ")</button></div>";
    if (weakOpen) {
      html += '<div class="candidate-grid">' +
        weak.map(c => candidateCard(c, maxE)).join("") + "</div>";
    }
  }
  if (singular.length) {
    html += '<div class="bucket-head"><button class="bucket-toggle" id="singular-toggle" ' +
      'aria-expanded="' + (singularOpen ? "true" : "false") + '">' +
      (singularOpen ? "▾" : "▸") + " Blocked: cannot move this target (" +
      singular.length + ")</button></div>";
    if (singularOpen) {
      html += '<div class="candidate-grid">' +
        singular.map(c => candidateCard(c, maxE)).join("") + "</div>";
    }
  }
  html += '<button class="btn" id="swap-cancel">Cancel swap</button>' +
    ' <button class="btn" id="eo-help-trigger" type="button">' +
    "What is EO / E_k?</button>";
  banner.className = "swap-banner active";
  banner.innerHTML = html;
  if (window.EoExplainer) {
    window.EoExplainer.attachTrigger($("eo-help-trigger"));
  }
}
function renderStreamTable() {
  $("drawer-basis-note").textContent = basis === "mole"
    ? "Columns: F (kmol/h), T (°C), P (kPa), z_i (dimensionless). Blue cells are pinned."
    : "Columns: F (kmol/h), T (°C), P (kPa), n_i (kmol/h). Blue cells are pinned.";
  $("drawer-toggle").textContent = drawerOpen ? "Hide drawer"
    : drawerTab === "units" ? "Show unit ops table"
    : drawerTab === "plotter" ? "Show plotter" : "Show stream table";
  $("drawer-toggle").setAttribute("aria-expanded", drawerOpen ? "true" : "false");
  $("drawer").className = "drawer" + (drawerOpen ? " open" : "");
  let html = '<table class="stream-table"><thead><tr><th>Stream</th><th>Section</th>' +
    "<th>F (kmol/h)</th><th>T (°C)</th><th>P (kPa)</th>";
  for (const sp of SPECIES) {
    html += "<th>" + (basis === "mole" ? "z(" : "n(") + SPECIES_DISPLAY[sp] + ")" +
      (basis === "mole" ? "" : " (kmol/h)") + "</th>";
  }
  html += "</tr></thead><tbody>";
  const streams = [...currentState.streams].sort((a, b) => streamNum(a) - streamNum(b));
  for (const s of streams) {
    const cell = (pinned, text) =>
      '<td class="' + (pinned ? "pinned" : "") + '">' + text + "</td>";
    const pinnedOf = suffix => {
      const v = varById(s.id + suffix);
      return !!(v && v.pinned);
    };
    html += '<tr data-select-owner="' + esc(s.id) + '"' +
      (focusActive && s.id === selectedOwner ? ' class="selected"' : "") +
      '><td class="stream-name-cell">' + esc(streamTitle(s)) + "</td>" +
      "<td>" + esc(s.section || "") + "</td>" +
      cell(pinnedOf(".F"), fmtF(s.F)) +
      cell(pinnedOf(".T"), fmtCelsius(s.T)) +
      cell(pinnedOf(".P"), fmtGrouped(s.P, 0));
    for (const sp of SPECIES) {
      if (basis === "mole") {
        html += cell(pinnedOf(".z." + sp), fmtZ(zOf(s, sp)));
      } else {
        html += cell(pinnedOf(".F") && pinnedOf(".z." + sp), fmtF(nOf(s, sp)));
      }
    }
    html += "</tr>";
  }
  html += "</tbody></table>";
  $("stream-table").innerHTML = html;
}
function renderUnitTable() {
  const names = { A: "A: Reformer / syngas preparation",
                  B: "B: Synthesis loop", C: "C: Purification" };
  let html = '<table class="stream-table unit-table"><thead><tr>' +
    "<th>Unit</th><th>Section</th><th>Connected streams</th>" +
    "<th>Pinned inputs</th><th>Unit variables</th></tr></thead><tbody>";
  for (const sec of ["A", "B", "C"]) {
    const units = (currentState.units || []).filter(u => u.section === sec);
    if (!units.length) continue;
    html += '<tr class="unit-group-head"><td colspan="5">' +
      esc(names[sec]) + "</td></tr>";
    for (const u of units) {
      const vars = currentState.variables.filter(v => v.owner === u.id);
      const pinned = vars.filter(v => v.pinned).length;
      const streams = (UNIT_STREAMS[u.id] || [])
        .map(sid => sid.replace(/^s0?/, "")).join(", ");
      const tag = (UNIT_TAGS[u.id] || [u.id])[0];
      html += '<tr data-select-owner="' + esc(u.id) + '" tabindex="0"' +
        (focusActive && u.id === selectedOwner ? ' class="selected"' : "") +
        '><td class="stream-name-cell">' + esc(tag) + " \u00b7 " +
        esc(cleanLabelText(u.label)) + "</td><td>" + esc(sec) + "</td><td>" +
        esc(streams) + "</td><td>" + pinned + "</td><td>" +
        vars.length + "</td></tr>";
    }
  }
  html += "</tbody></table>";
  $("unit-table").innerHTML = html;
}
/* ---------- P26 feasibility bounds (probe_bounds) ---------- */
async function probeSoftBounds(varId) {
  if (softBounds[varId]) return softBounds[varId];
  let resp;
  try {
    resp = await solverCall({ cmd: "probe_bounds", var_id: varId,
      max_solves: 6, time_cap_ms: 250 });
  } catch (e) { resp = { ok: false, error: String(e && e.message || e) }; }
  if (resp && resp.ok) softBounds[varId] = resp;
  return resp;
}
/* Snap-to-feasible fallback: nearest of the probed feasible limits
   and the current center. Used only after a manual entry outside the
   soft bounds was attempted as entered and its solve failed. */
function snapToFeasible(probe, value) {
  const candidates = [probe.center, probe.lo, probe.hi]
    .filter(x => Number.isFinite(x));
  let best = probe.center;
  for (const c of candidates) {
    if (Math.abs(value - c) < Math.abs(value - best)) best = c;
  }
  return best;
}
function outsideSoftBounds(probe, value) {
  if (!probe || !probe.ok) return false;
  return (Number.isFinite(probe.lo) && value < probe.lo) ||
         (Number.isFinite(probe.hi) && value > probe.hi);
}

/* ---------- plotter (run_sweep) ---------- */
function isFractionVar(v) {
  return v.id.includes(".z.") || v.id.startsWith("s.") || v.id === "phi" ||
    /mole fraction|fraction/i.test(v.label || "") && unitDisplay(v.unit) === "dimensionless";
}
function autoBounds(v) {
  const span = Number.isFinite(v.span) && v.span > 0 ? v.span
    : (Math.abs(v.value) > 0 ? Math.abs(v.value) * 0.2 : 0.1);
  let lo, hi;
  if (isFractionVar(v) && v.value > 0.9) { lo = v.value - 0.8 * span; hi = v.value + 0.2 * span; }
  else if (isFractionVar(v) && v.value < 0.1) { lo = v.value - 0.2 * span; hi = v.value + 0.8 * span; }
  else { lo = v.value - span / 2; hi = v.value + span / 2; }
  if (isFractionVar(v)) { lo = Math.max(0, lo); hi = Math.min(1, hi); }
  if (v.id.endsWith(".F") || v.id.endsWith(".P") || v.id.endsWith(".T") ||
      v.id === "reflux_ratio") {
    lo = Math.max(lo, v.value > 0 ? v.value * 0.05 : 0);
  }
  if (!(hi > lo)) { lo = v.value - span / 2; hi = v.value + span / 2; }
  const trim = x => Number(x.toPrecision(8));
  return [trim(lo), trim(hi)];
}
function groupedOptions(vars, selectedId, filter) {
  const byOwner = new Map();
  for (const v of vars) {
    const text = varDisplayLabel(v) + " (" + unitDisplay(v.unit) + ")";
    if (filter && !text.toLowerCase().includes(filter) &&
        !v.id.toLowerCase().includes(filter)) continue;
    if (!byOwner.has(v.owner)) byOwner.set(v.owner, []);
    byOwner.get(v.owner).push('<option value="' + esc(v.id) + '"' +
      (v.id === selectedId ? " selected" : "") + ">" + esc(text) + "</option>");
  }
  let html = "";
  for (const [owner, opts] of byOwner) {
    html += '<optgroup label="' + esc(ownerLabel(owner)) + '">' + opts.join("") + "</optgroup>";
  }
  return html;
}
function fmtAxis(v) {
  if (!Number.isFinite(v)) return "-";
  if (v !== 0 && (Math.abs(v) < 0.001 || Math.abs(v) >= 100000)) return v.toExponential(2);
  return Number(v.toPrecision(5)).toString();
}
function renderPlotter() {
  const pinned = currentState.variables.filter(v => v.pinned);
  const calculated = currentState.variables.filter(v => !v.pinned);
  if (!pinned.some(v => v.id === plot.xId)) {
    const pick = pinned.find(v => v.id === "s43.z.CH3OH") ||
      pinned.find(v => v.id === "reflux_ratio") || pinned[0];
    plot.xId = pick ? pick.id : null;
    if (pick) [plot.xmin, plot.xmax] = autoBounds(pick);
    plot.result = null;
  }
  if (!calculated.some(v => v.id === plot.yId)) {
    const pick = calculated.find(v => v.id === "reflux_ratio") ||
      calculated.find(v => v.id === "s43.z.CH3OH") || calculated[0];
    plot.yId = pick ? pick.id : null;
  }
  if (plot.y2Id && !calculated.some(v => v.id === plot.y2Id)) plot.y2Id = "";
  const sig = pinned.map(v => v.id).join(",") + "|" + calculated.length + "|" + plot.yFilter;
  if (sig !== plot.sig) {
    plot.sig = sig;
    $("plot-x").innerHTML = groupedOptions(pinned, plot.xId, "");
    $("plot-y").innerHTML = groupedOptions(calculated, plot.yId, plot.yFilter);
    $("plot-y2").innerHTML = '<option value="">None</option>' +
      groupedOptions(calculated, plot.y2Id, plot.yFilter);
    $("plot-x").value = plot.xId || "";
    $("plot-y").value = plot.yId || "";
    $("plot-y2").value = plot.y2Id || "";
  }
  const xv = varById(plot.xId);
  const unit = xv ? "(" + unitDisplay(xv.unit) + ")" : "";
  $("plot-xmin-unit").textContent = unit;
  $("plot-xmax-unit").textContent = unit;
  if (document.activeElement !== $("plot-xmin")) $("plot-xmin").value = plot.xmin ?? "";
  if (document.activeElement !== $("plot-xmax")) $("plot-xmax").value = plot.xmax ?? "";
  if (document.activeElement !== $("plot-n")) $("plot-n").value = plot.n;
  $("plot-run").disabled = plot.busy || !plot.xId || !plot.yId;
  $("plot-run").textContent = plot.busy ? "Running sweep…" : "Run sweep";
  $("plot-error").textContent = plot.error || "";
  const tightEl = $("plot-tight"); if (tightEl) tightEl.checked = !!plot.tight;
  renderPlotChart();
}
function renderPlotChart() {
  const host = $("plot-chart");
  const res = plot.result;
  if (!res || !res.points || !res.points.length) {
    host.innerHTML = '<p class="plot-note">No sweep yet. Choose X and Y, then Run sweep.</p>';
    $("plot-readout").textContent = "";
    return;
  }
  const xv = varById(res.x_var_id) || varById(plot.xId);
  const traces = [{ id: plot.yId, color: "#1456c8", axis: "left" }];
  if (plot.y2Id) traces.push({ id: plot.y2Id, color: "#b45f06", axis: "right" });
  const W = 920, H = 430, mL = 92, mR = plot.y2Id ? 92 : 28, mT = 34, mB = 64;
  const xs = res.points.map(p => p.x).concat(res.current ? [res.current.x] : []);
  let xLo = Math.min(...xs), xHi = Math.max(...xs);
  if (xHi === xLo) { xLo -= 1; xHi += 1; }
  const X = x => mL + (x - xLo) / (xHi - xLo) * (W - mL - mR);
  const scales = {};
  for (const tr of traces) {
    const vals = res.points.filter(p => p.converged && Number.isFinite(p.ys[tr.id]))
      .map(p => p.ys[tr.id]);
    if (res.current && Number.isFinite(res.current.ys[tr.id])) vals.push(res.current.ys[tr.id]);
    const tv = varById(tr.id);
    const dom = computeYAxisDomain(vals, { unit: tv ? tv.unit : "", tight: plot.tight, isFraction: tv ? isFractionVar(tv) : false });
    let lo = dom.lo, hi = dom.hi;
    scales[tr.id] = { lo, hi, domain: dom, Y: y => mT + (hi - y) / (hi - lo) * (H - mT - mB) };
  }
  let svg = '<svg viewBox="0 0 ' + W + " " + H + '" role="img" aria-label="Sweep curve">';
  for (let i = 0; i <= 4; i++) {
    const fx = xLo + (xHi - xLo) * i / 4, px = X(fx);
    svg += '<line x1="' + px + '" y1="' + mT + '" x2="' + px + '" y2="' + (H - mB) +
      '" stroke="#e3e8f0"/><text x="' + px + '" y="' + (H - mB + 20) +
      '" text-anchor="middle" font-size="13" fill="#5a6577">' + fmtAxis(fx) + "</text>";
    for (const tr of traces) {
      const sc = scales[tr.id], fy = sc.lo + (sc.hi - sc.lo) * i / 4, py = sc.Y(fy);
      if (tr.axis === "left") {
        svg += '<line x1="' + mL + '" y1="' + py + '" x2="' + (W - mR) + '" y2="' + py +
          '" stroke="#e3e8f0"/><text x="' + (mL - 8) + '" y="' + (py + 4) +
          '" text-anchor="end" font-size="13" fill="' + tr.color + '">' + fmtAxis(fy) + "</text>";
      } else {
        svg += '<text x="' + (W - mR + 8) + '" y="' + (py + 4) +
          '" font-size="13" fill="' + tr.color + '">' + fmtAxis(fy) + "</text>";
      }
    }
  }
  svg += '<rect x="' + mL + '" y="' + mT + '" width="' + (W - mL - mR) + '" height="' +
    (H - mT - mB) + '" fill="none" stroke="#b9c4d4"/>';
  // P26 soft bounds: shade the regions outside the probed feasible
  // interval and mark each boundary with its BoundaryReason. The
  // shading is guidance only; the sweep inputs are never clamped.
  const pb = plot.bounds;
  if (pb && pb.ok) {
    const band = (from, to) => {
      const a = Math.max(mL, X(Math.min(from, to))), b = Math.min(W - mR, X(Math.max(from, to)));
      if (b > a) svg += '<rect x="' + a + '" y="' + mT + '" width="' + (b - a) +
        '" height="' + (H - mT - mB) + '" fill="#b3261e" fill-opacity="0.07"/>';
    };
    if (Number.isFinite(pb.lo)) band(xLo, pb.lo);
    if (Number.isFinite(pb.hi)) band(pb.hi, xHi);
    for (const [edge, reason] of [[pb.lo, pb.lo_reason], [pb.hi, pb.hi_reason]]) {
      if (!Number.isFinite(edge) || edge < xLo || edge > xHi) continue;
      const px = X(edge);
      svg += '<line x1="' + px + '" y1="' + mT + '" x2="' + px + '" y2="' + (H - mB) +
        '" stroke="#b3261e" stroke-width="2" stroke-dasharray="6 3"/>' +
        '<path d="M' + px + " " + (mT + 2) + " l6 9 l-6 9 l-6 -9 z" +
        '" fill="#b3261e"><title>Soft feasibility limit at X = ' + fmtAxis(edge) +
        " (boundary: " + esc(reason || "unknown") +
        '). Manual entry beyond it is still attempted.</title></path>';
    }
  }
  const xLabel = (xv ? varDisplayLabel(xv) : humanizeId(res.x_var_id)) + " (" +
    unitDisplay(xv ? xv.unit : "") + ")";
  svg += '<text x="' + ((mL + W - mR) / 2) + '" y="' + (H - 12) +
    '" text-anchor="middle" font-size="14">X: ' + esc(xLabel) + "</text>";
  traces.forEach((tr, ti) => {
    const v = varById(tr.id);
    const label = "Y" + (ti + 1) + ": " +
      (v ? varDisplayLabel(v) : humanizeId(tr.id)) +
      " (" + unitDisplay(v ? v.unit : "") + ")";
    const tx = tr.axis === "left" ? 20 : W - 20;
    svg += '<text x="' + tx + '" y="' + (H / 2) + '" text-anchor="middle" font-size="14" ' +
      'fill="' + tr.color + '" transform="rotate(' + (tr.axis === "left" ? -90 : 90) +
      " " + tx + " " + (H / 2) + ')">' + esc(label) + "</text>";
    const sc = scales[tr.id];
    let segment = [];
    const flush = () => {
      if (segment.length > 1) {
        svg += '<polyline fill="none" stroke="' + tr.color + '" stroke-width="2.4" points="' +
          segment.join(" ") + '"/>';
      }
      segment = [];
    };
    for (const p of res.points) {
      if (p.converged && Number.isFinite(p.ys[tr.id])) {
        segment.push(X(p.x).toFixed(1) + "," + sc.Y(p.ys[tr.id]).toFixed(1));
        svg += '<circle cx="' + X(p.x) + '" cy="' + sc.Y(p.ys[tr.id]) + '" r="3.2" fill="' +
          tr.color + '"/>';
      } else flush();
    }
    flush();
  });
  let infeasible = 0;
  for (const p of res.points) {
    if (!p.converged) {
      infeasible++;
      const px = X(p.x), py = H - mB;
      svg += '<path d="M' + (px - 6) + " " + (py - 12) + " L" + (px + 6) + " " + py +
        " M" + (px + 6) + " " + (py - 12) + " L" + (px - 6) + " " + py +
        '" stroke="#b3261e" stroke-width="2.4"><title>Infeasible at X = ' +
        fmtAxis(p.x) + "</title></path>";
    }
  }
  if (res.current && Number.isFinite(res.current.ys[plot.yId])) {
    const cx = X(res.current.x), cy = scales[plot.yId].Y(res.current.ys[plot.yId]);
    svg += '<line x1="' + cx + '" y1="' + mT + '" x2="' + cx + '" y2="' + (H - mB) +
      '" stroke="#1456c8" stroke-dasharray="4 4" opacity="0.55"/>' +
      '<circle id="plot-current-marker" cx="' + cx + '" cy="' + cy +
      '" r="7" fill="none" stroke="#1456c8" stroke-width="2.6"/>' +
      '<circle cx="' + cx + '" cy="' + cy + '" r="2.6" fill="#1456c8"/>' +
      '<text x="' + (cx + 11) + '" y="' + (cy - 9) + '" font-size="13" fill="#1456c8">' +
      "current operating point</text>";
  }
  svg += '<g id="plot-crosshair" visibility="hidden">' +
    '<line id="plot-cross-v" y1="' + mT + '" y2="' + (H - mB) +
    '" stroke="#3a424e" stroke-dasharray="3 3"/>' +
    '<line id="plot-cross-h" x1="' + mL + '" x2="' + (W - mR) +
    '" stroke="#3a424e" stroke-dasharray="3 3"/></g>' +
    '<rect id="plot-hover" x="' + mL + '" y="' + mT + '" width="' + (W - mL - mR) +
    '" height="' + (H - mT - mB) + '" fill="#ffffff" fill-opacity="0" ' +
    'pointer-events="all"/></svg>';
  host.innerHTML = svg;
  const badge = $("plot-flat-badge");
  if (badge) { const fd = traces.map(tr => scales[tr.id].domain).find(d => d && d.flat); const fv = fd ? varById(traces[0].id) : null; badge.textContent = fd ? flatBadgeText(fd, fv ? unitDisplay(fv.unit) : "") : ""; badge.hidden = !fd; }
  const okCount = res.points.filter(p => p.converged).length;
  $("plot-status").textContent = "Sweep of " + xLabel + ": " + okCount + " of " +
    res.points.length + " points converged" +
    (infeasible ? "; " + infeasible + " infeasible point" + (infeasible > 1 ? "s" : "") +
      " marked × on the X axis, curve not connected across." : ".") +
    (pb && pb.ok ? " Soft feasibility limits from the soft-bound probe: " +
      fmtAxis(pb.lo) + " (" + (pb.lo_reason || "?") + ") to " + fmtAxis(pb.hi) +
      " (" + (pb.hi_reason || "?") + "); the curve is partial where it" +
      " stops at a shaded limit." : "") +
    " Plant state unchanged (probing and sweeping use scratch state).";
  const hover = host.querySelector("#plot-hover");
  const cross = host.querySelector("#plot-crosshair");
  const onMove = event => {
    const rect = host.querySelector("svg").getBoundingClientRect();
    const px = (event.clientX - rect.left) / rect.width * W;
    const xVal = xLo + (px - mL) / (W - mL - mR) * (xHi - xLo);
    let best = null;
    for (const p of res.points) {
      if (!best || Math.abs(p.x - xVal) < Math.abs(best.x - xVal)) best = p;
    }
    if (!best) return;
    const bx = X(best.x);
    cross.setAttribute("visibility", "visible");
    const vLine = host.querySelector("#plot-cross-v");
    vLine.setAttribute("x1", bx); vLine.setAttribute("x2", bx);
    const hLine = host.querySelector("#plot-cross-h");
    if (best.converged && Number.isFinite(best.ys[plot.yId])) {
      const by = scales[plot.yId].Y(best.ys[plot.yId]);
      hLine.setAttribute("y1", by); hLine.setAttribute("y2", by);
      hLine.setAttribute("visibility", "visible");
    } else hLine.setAttribute("visibility", "hidden");
    const parts = ["X = " + fmtAxis(best.x) + " " + unitDisplay(xv ? xv.unit : "")];
    for (const tr of traces) {
      const v = varById(tr.id);
      parts.push((v ? varDisplayLabel(v) : humanizeId(tr.id)) + " = " +
        (best.converged && Number.isFinite(best.ys[tr.id])
          ? fmtAxis(best.ys[tr.id]) + " " + unitDisplay(v ? v.unit : "")
          : "infeasible"));
    }
    $("plot-readout").textContent = parts.join(" · ");
  };
  hover.addEventListener("pointermove", onMove);
  hover.addEventListener("pointerleave", () => {
    cross.setAttribute("visibility", "hidden");
  });
}
async function runSweep() {
  const xv = varById(plot.xId);
  if (!xv || !xv.pinned) { plot.error = "Choose a currently pinned X variable."; renderPlotter(); return; }
  const xmin = Number($("plot-xmin").value), xmax = Number($("plot-xmax").value);
  let n = Math.round(Number($("plot-n").value));
  if (!Number.isFinite(xmin) || !Number.isFinite(xmax) || !(xmax > xmin)) {
    plot.error = "Enter finite X bounds with maximum greater than minimum (" +
      unitDisplay(xv.unit) + ")."; renderPlotter(); return;
  }
  if (!Number.isFinite(n)) n = 21;
  n = Math.min(101, Math.max(2, n));
  plot.xmin = xmin; plot.xmax = xmax; plot.n = n;
  plot.error = ""; plot.busy = true;
  $("plot-status").textContent = "Running sweep (" + n + " points)…";
  renderPlotter();
  await new Promise(r => requestAnimationFrame(() => setTimeout(r, 30)));
  const yIds = [plot.yId, ...(plot.y2Id ? [plot.y2Id] : [])];
  let resp;
  try {
    // run_sweep goes through the bridge (one active kernel) with a
    // snapshot, so Stop & Revert can interrupt a long sweep too.
    resp = await solverCall({ cmd: "run_sweep", x_var_id: plot.xId,
      x_min: xmin, x_max: xmax, n_points: n, y_var_ids: yIds },
      { snapshot: takeSnapshot(), caps: SWEEP_CAPS });
  } catch (e) { resp = { ok: false, error: String(e && e.message || e) }; }
  plot.busy = false;
  if (resp && resp.stopped) {
    plot.error = "";
    plot.result = null;
    renderPlotter();
    return;
  }
  if (!resp || resp.ok === false) {
    plot.error = "Sweep failed: " + ((resp && resp.error) || "no response");
    plot.result = null;
  } else {
    plot.result = resp;
    // P26: probe the feasible interval of the swept variable on
    // scratch state and shade the soft limits on the chart. A failed
    // probe leaves the sweep result untouched.
    plot.bounds = null;
    const probe = await probeSoftBounds(plot.xId);
    if (probe && probe.ok && plot.result === resp) plot.bounds = probe;
  }
  renderPlotter();
}
function renderDrawer() {
  document.querySelectorAll("[data-drawer-tab]").forEach(btn => {
    const active = btn.dataset.drawerTab === drawerTab;
    btn.classList.toggle("active", active);
    btn.setAttribute("aria-selected", active ? "true" : "false");
  });
  $("stream-table").hidden = drawerTab !== "table";
  $("unit-table").hidden = drawerTab !== "units";
  $("plotter").hidden = drawerTab !== "plotter";
  $("drawer-basis-note").hidden = drawerTab !== "table";
  renderStreamTable();
  renderUnitTable();
  if (drawerTab === "plotter") renderPlotter();
}

function renderAll() {
  /* P0b calibration drawer mount hook (3 of 4): state update. */
  if (calibrationDrawer) {
    calibrationDrawer.update(currentState,
      swapMode ? swapMode.candidates : null);
  }
  renderStatus();
  renderPfd();
  renderInspector();
  renderSwapBanner();
  renderPopover();
  renderDrawer();
}

/* ---------- solver bridge: worker, caps, Stop & Revert (P10) ----------
   All solver traffic goes through solverCall, which serializes calls
   onto solver_worker.js (its own kernel instance) so a long solve
   never blocks the page. request_pin and run_sweep use the same
   bridge as mutate: a second kernel instance would hold a divergent
   pin set, so there is exactly one active kernel at a time. Calls
   that change state (mutate, undo, run_sweep) pass a pre-solve
   snapshot; while one is in flight the Stop & Revert button is
   visible, and stopping terminates the worker (the only hard stop
   for a synchronous WASM call), restores the snapshot state and pin
   set, respawns a clean worker, and replays restore_pins so the new
   kernel matches the restored state. If Worker construction fails,
   calls fall back to the main-thread adapter and no Stop button is
   offered, because a main-thread solve cannot be interrupted.
   Caps: nfev bounds dispatches per solve_seq_id sequence in the
   worker; wall_ms bounds one dispatch, enforced by a main-thread
   watchdog that stops and reverts, with the worker reporting
   cap_exceeded as a backstop. Adjust SOLVER_CAPS / SWEEP_CAPS here;
   run_sweep gets a larger wall budget because it solves many points
   in one dispatch. */
const SOLVER_CAPS = { nfev: 16, wall_ms: 20000 };
const SWEEP_CAPS = { nfev: 16, wall_ms: 60000 };
let solverWorker = null;
let workerFailed = false;     // permanent fallback to adapter.call
let workerErrorCount = 0;
let workerNeedsSync = false;  // fresh kernel must replay lastKernelPins
let adapterNeedsSync = false; // same, for the fallback adapter kernel
let lastKernelPins = null;    // [{var_id, value}] last known in kernel
let solveSeq = 0;             // monotonic solve_seq_id source
let solveGeneration = 0;      // bumped on stop; queued solves go stale
let pendingSolve = null;      // {seq, resolve, snapshot, timer, revert}
let callChain = Promise.resolve();
let stopBtn = null;

const deepClone = value => (typeof structuredClone === "function"
  ? structuredClone(value) : JSON.parse(JSON.stringify(value)));

function ensureStopButton() {
  if (stopBtn) return stopBtn;
  stopBtn = document.createElement("button");
  stopBtn.id = "stop-revert-btn";
  stopBtn.className = "btn";
  stopBtn.type = "button";
  stopBtn.textContent = "Stop & Revert";
  stopBtn.title = "Stop the running solve and restore the " +
    "previous converged state";
  stopBtn.hidden = true;
  stopBtn.disabled = true;
  stopBtn.addEventListener("click", () => { stopAndRevert("user"); });
  const resetBtn = $("reset-btn");
  if (resetBtn && resetBtn.parentNode) {
    resetBtn.after(stopBtn);
  } else {
    stopBtn.style.position = "fixed";
    stopBtn.style.top = "12px";
    stopBtn.style.right = "12px";
    stopBtn.style.zIndex = "9999";
    document.body.appendChild(stopBtn);
  }
  return stopBtn;
}
function setStopVisible(visible) {
  const btn = ensureStopButton();
  btn.hidden = !visible;
  btn.disabled = !visible;
}
ensureStopButton();

function spawnSolverWorker() {
  try {
    const worker = new Worker(
      new URL("./solver_worker.js", import.meta.url),
      { type: "module" });
    worker.onmessage = onWorkerMessage;
    worker.onerror = onWorkerError;
    return worker;
  } catch (e) {
    return null;
  }
}
function onWorkerMessage(event) {
  const msg = event.data || {};
  // Stale responses (from a terminated or superseded solve) are
  // dropped: only the pending solve_seq_id may resolve a call.
  if (!pendingSolve || msg.solve_seq_id !== pendingSolve.seq) return;
  const pending = pendingSolve;
  pendingSolve = null;
  if (pending.timer) clearTimeout(pending.timer);
  setStopVisible(false);
  if (msg.type === "result") {
    pending.resolve(msg.response);
  } else if (msg.error === "cap_exceeded") {
    pending.resolve({ ok: false, capExceeded: true, cap: msg.cap,
                      error: "cap_exceeded", response: msg.response });
  } else {
    pending.resolve({ ok: false,
                      error: msg.error || "solver worker error" });
  }
}
function onWorkerError() {
  workerErrorCount += 1;
  if (solverWorker) { solverWorker.terminate(); solverWorker = null; }
  workerNeedsSync = true;
  if (workerErrorCount >= 2) workerFailed = true;
  if (pendingSolve) {
    const pending = pendingSolve;
    pendingSolve = null;
    if (pending.timer) clearTimeout(pending.timer);
    setStopVisible(false);
    pending.resolve({ ok: false, error: "solver worker failed" });
  }
}

/* One dispatch to the worker. Snapshot calls arm the wall-time
   watchdog and show Stop & Revert; the returned promise resolves
   with {ok:false, stopped:true} when stopped, after the revert
   replay has finished, so serialized callers never race the
   respawned kernel. */
function dispatchToWorker(request, caps, snapshot) {
  return new Promise(resolve => {
    const seq = ++solveSeq;
    const pending = { seq, resolve, snapshot: snapshot || null,
                      timer: null, revert: null };
    pendingSolve = pending;
    if (snapshot) {
      setStopVisible(true);
      pending.timer = setTimeout(
        () => { stopAndRevert("timeout"); }, caps.wall_ms);
    }
    solverWorker.postMessage({ type: "call", solve_seq_id: seq,
                               request, caps });
  });
}

/* Restore a pre-solve snapshot after a stop or a cap overrun:
   put back the converged state, pin set, and undo history, then
   replay restore_pins on the (possibly respawned) kernel so its
   state matches what the page shows. */
async function revertToSnapshot(snapshot, message, terminateWorker, kind) {
  const msgKind = kind || "ok";
  solveGeneration += 1;
  if (terminateWorker && solverWorker) {
    solverWorker.terminate();
    solverWorker = null;
  }
  currentState = deepClone(snapshot.state);
  history = deepClone(snapshot.history);
  swapMode = null;
  lastKernelPins = deepClone(snapshot.pins);
  setStopVisible(false);
  renderAll();
  showMessage(message, msgKind);
  let resp = null;
  try {
    if (!workerFailed && !solverWorker) solverWorker = spawnSolverWorker();
    if (solverWorker) {
      workerNeedsSync = false;
      resp = await dispatchToWorker(
        { cmd: "restore_pins", pins: deepClone(snapshot.pins) },
        SOLVER_CAPS, null);
    } else {
      workerFailed = true;
      adapterNeedsSync = false;
      resp = await adapter.call(
        { cmd: "restore_pins", pins: deepClone(snapshot.pins) });
    }
  } catch (e) {
    resp = { ok: false, error: String(e && e.message || e) };
  }
  if (resp && resp.ok && Array.isArray(resp.pins)) {
    currentState = normalizeState(resp);
    renderAll();
    showMessage(message, msgKind);
  } else if (resp && !resp.ok) {
    showMessage(message + " The solver kernel could not replay the " +
      "restored pin set (" + (resp.error || "no response") +
      "); reset to the base case before the next edit.", "error");
    workerNeedsSync = true;
    adapterNeedsSync = true;
  }
}

function stopAndRevert(reason) {
  const pending = pendingSolve;
  if (!pending || !pending.snapshot) return false;
  pendingSolve = null;
  if (pending.timer) clearTimeout(pending.timer);
  const message = reason === "timeout"
    ? "Solve stopped: it exceeded the time limit. " +
      "Restored the previous converged state."
    : "Solve stopped. Restored the previous converged state.";
  pending.revert = revertToSnapshot(pending.snapshot, message, true);
  pending.resolve({ ok: false, stopped: true, error: "stopped",
                    revert: pending.revert });
  return true;
}

async function dispatchCall(request, options) {
  const caps = options.caps || SOLVER_CAPS;
  const snapshot = options.snapshot || null;
  if (!workerFailed && !solverWorker) {
    solverWorker = spawnSolverWorker();
    if (!solverWorker) workerFailed = true;
  }
  let resp;
  if (solverWorker && !workerFailed) {
    if (workerNeedsSync && lastKernelPins) {
      workerNeedsSync = false;
      await dispatchToWorker(
        { cmd: "restore_pins", pins: deepClone(lastKernelPins) },
        SOLVER_CAPS, null);
    }
    resp = await dispatchToWorker(request, caps, snapshot);
  } else {
    // Main-thread fallback: no Stop button, the solve runs to
    // completion on the page thread as before P10.
    if (adapterNeedsSync && lastKernelPins) {
      adapterNeedsSync = false;
      await adapter.call(
        { cmd: "restore_pins", pins: deepClone(lastKernelPins) });
    }
    resp = await adapter.call(request);
  }
  if (resp && resp.stopped) {
    if (resp.revert) await resp.revert;
    return resp;
  }
  if (resp && resp.capExceeded && snapshot) {
    // The dispatch ran past its wall-time cap and the kernel state
    // moved; revert to the pre-solve snapshot like a manual stop.
    await revertToSnapshot(snapshot,
      "Solve stopped: it exceeded the time limit. " +
      "Restored the previous converged state.", false);
    return { ok: false, stopped: true, error: "stopped" };
  }
  if (resp && resp.ok && Array.isArray(resp.pins) &&
      Array.isArray(resp.variables)) {
    lastKernelPins = resp.pins.map(id => {
      const v = resp.variables.find(item => item.id === id);
      return { var_id: id, value: v ? v.value : 0 };
    });
  }
  return resp;
}

/* Serialized solver entry point. options.snapshot (from
   takeSnapshot) enables Stop & Revert and the watchdog for this
   call; options.caps overrides SOLVER_CAPS. A queued snapshot call
   that was enqueued before a stop is stale and never dispatches. */
function solverCall(request, options) {
  const opts = options || {};
  const generation = solveGeneration;
  const run = () => {
    if (opts.snapshot && generation !== solveGeneration) {
      return { ok: false, stopped: true, error: "stopped" };
    }
    return dispatchCall(request, opts);
  };
  const result = callChain.then(run, run);
  callChain = result.then(() => undefined, () => undefined);
  return result;
}
/* Adapter-shaped view of the bridge for scenario modules and test
   hooks, so external callers share the one active kernel instead
   of starting a divergent main-thread instance. */
const bridgeAdapter = { call: request => solverCall(request) };

/* ---------- actions (all solver traffic goes through solverCall) ---------- */
function snapshotPins() {
  return currentState.pins.map(id => ({ var_id: id, value: varById(id).value }));
}
/* Deep-cloned pre-solve snapshot: pinned inputs, converged solution,
   and undo history, restored verbatim by Stop & Revert. */
function takeSnapshot() {
  return { state: deepClone(currentState), pins: snapshotPins(),
           history: deepClone(history) };
}
async function applyStateResponse(resp, successText) {
  if (!resp || resp.ok === false) {
    showMessage("Solver error: " + ((resp && resp.error) || "no response"), "error");
    return false;
  }
  currentState = normalizeState(resp);
  renderAll();
  if (!currentState.converged) {
    showMessage("Solve did not converge, so no success result is shown. "
      + "Restore the previous converged state or reset to the base case; "
      + "keep each input in its valid range (positive flows, temperatures "
      + "and pressures; fractions between 0 and 1).", "error");
    return true;
  }
  document.dispatchEvent(new CustomEvent("eo:solved", {
    detail: {state: currentState, streams: currentState.streams,
             variables: currentState.variables,
             values: currentState.variables, converged: true}}));
  if (successText) showMessage(successText, "ok");
  return true;
}
async function mutate(request, successText) {
  const snapshot = takeSnapshot();
  history.push(deepClone(snapshot.pins));
  let resp;
  try { resp = await solverCall(request, { snapshot }); }
  catch (e) { resp = { ok: false, error: String(e && e.message || e) }; }
  if (resp && resp.stopped) {
    // Stop & Revert already restored state, pins, and history.
    renderStatus();
    return false;
  }
  if (resp && resp.ok && resp.converged === false) {
    // Non-converged solve: roll back to the pre-solve snapshot and
    // surface a role="alert" warning; never pair converged === false
    // with a green success / "re-solved" message.
    history.pop();
    await revertToSnapshot(snapshot,
      "Solve did not converge for the new value. Restored the previous "
      + "converged state; no change was kept. Enter a value in the valid "
      + "range for the input (positive flows, temperatures and pressures; "
      + "fractions between 0 and 1) and try again.", false, "error");
    return false;
  }
  const ok = await applyStateResponse(resp, successText);
  if (!ok) { history.pop(); renderStatus(); }
  return ok;
}
function validatePinnedValue(v, raw) {
  const value = Number(raw);
  if (raw.trim() === "" || !Number.isFinite(value)) {
    return { error: "Invalid value for " + varDisplayLabel(v) +
      ": enter a finite number in " + unitDisplay(v.unit) + "." };
  }
  if (v.id.endsWith(".F") && value <= 0) {
    return { error: "Invalid value: F (total molar flow, kmol/h) must be positive." };
  }
  if ((v.id.includes(".z.") || v.id.startsWith("s.") || v.id === "phi") &&
      (value < 0 || value > 1)) {
    return { error: "Invalid value: " + varSymbol(v.id) +
      " is a fraction (dimensionless) and must lie between 0 and 1." };
  }
  if (v.id === "reflux_ratio" && value < 0) {
    return { error: "Invalid value: R (reflux ratio, dimensionless) must not be negative." };
  }
  if (v.id.endsWith(".T") && value <= 0) {
    return { error: "Invalid value: T (temperature, K) must be positive." };
  }
  if (v.id.endsWith(".P") && value <= 0) {
    return { error: "Invalid value: P (pressure, kPa) must be positive." };
  }
  return { value };
}
async function onEditPinned(varId, raw, inputEl) {
  const v = varById(varId);
  const check = validatePinnedValue(v, raw);
  if (check.error) {
    showMessage(check.error + " No change was sent to the solver.", "error");
    inputEl.value = inputValue(v);
    return;
  }
  if (check.value === v.value) return;
  clearMessage();
  // P26: a value outside the probed soft bounds is still attempted
  // exactly as entered (bounds never hard-lock manual input). Only
  // when that solve fails do we fall back to the nearest probed
  // feasible value, and say so.
  const probe = softBounds[varId];
  const g12TempEdit = varId === "s20.T" && document.body.classList.contains("p28-g12");
  const ok = await mutate({ cmd: "set_pinned_value", var_id: varId, value: check.value },
    g12TempEdit
      ? "Reactor temperature set to " + Math.round(check.value - 273.15) + " \u00b0C (" + Math.round(check.value) + " K); flowsheet re-solved."
      : varDisplayLabel(v) + " set to " + check.value + " " + unitDisplay(v.unit) +
        "; flowsheet re-solved.");
  if (!ok && outsideSoftBounds(probe, check.value)) {
    const snapped = snapToFeasible(probe, check.value);
    if (Number.isFinite(snapped) && snapped !== check.value && snapped !== v.value) {
      showMessage("The entered value lies outside the probed feasible " +
        "range and did not converge; snapped to the nearest probed " +
        "feasible value " + snapped + " " + unitDisplay(v.unit) + ".", "error");
      await mutate({ cmd: "set_pinned_value", var_id: varId, value: snapped },
        varDisplayLabel(v) + " set to " + snapped + " " + unitDisplay(v.unit) +
        " (snap-to-feasible fallback); flowsheet re-solved.");
    }
  }
}
async function onRequestPin(varId) {
  const v = varById(varId);
  let resp;
  // request_pin is read-only screening; it still goes through the
  // bridge so candidates reflect the one active kernel state, but
  // without a snapshot there is nothing to revert, so no Stop
  // button is shown for it.
  try { resp = await solverCall({ cmd: "request_pin", var_id: varId }); }
  catch (e) { resp = { ok: false, error: String(e && e.message || e) }; }
  if (!resp || resp.ok === false) {
    showMessage("Cannot pin " + varDisplayLabel(v) + ": " +
      ((resp && resp.error) || "no response"), "error");
    return;
  }
  if (!resp.candidates || resp.candidates.length === 0) {
    showMessage("Cannot pin " + varDisplayLabel(v) +
      ": no pinned input can be released in exchange (no valid swap), " +
      "so the specification would be over-constrained (DOF = -1).", "error");
    return;
  }
  clearMessage();
  focusActive = false;
  weakOpen = false;
  singularOpen = true;
  swapMode = { varId,
               label: varDisplayLabel(v) + " = " +
                      fmtVarValue(v) + " " + unitDisplay(v.unit),
               candidates: resp.candidates };
  renderAll();
  $("swap-banner").scrollIntoView({ block: "nearest" });
}
async function onCommitSwap(unpinId) {
  if (!swapMode) return;
  const cand = candidateFor(unpinId);
  if (cand && candBucket(cand) === "singular") {
    const diagTarget = varById(swapMode.varId);
    const diag = (window.P20SwapDiag && window.P20SwapDiag.blocked)
      ? window.P20SwapDiag.blocked(cand, diagTarget ? {label: varDisplayLabel(diagTarget), unit: diagTarget.unit} : null) : null;
    showMessage("Blocked: " + cleanProse(diag || cand.reason ||
      "that input cannot move the target at this operating point."), "error");
    return;
  }
  const pinVar = varById(swapMode.varId);
  const unpinVar = varById(unpinId);
  const request = { cmd: "commit_swap", pin_var_id: swapMode.varId,
                    unpin_var_id: unpinId };
  swapMode = null;
  if (pinVar) selectedOwner = pinVar.owner;
  await mutate(request,
    "Pinned " + (pinVar ? varDisplayLabel(pinVar)
                          : humanizeId(request.pin_var_id)) +
    " and released " + (unpinVar ? varDisplayLabel(unpinVar)
                                  : humanizeId(unpinId)) +
    "; flowsheet re-solved at DOF = 0.");
}
function selectOwner(owner, opts) {
  if (!streamById(owner) && !unitById(owner) && !UNIT_GEO[owner]) return;
  selectedOwner = owner;
  if (!opts || opts.focus !== false) focusActive = true;
  renderAll();
  if (opts && opts.pan) panToOwner(owner);
}


/* ---------- P1 workspace: modes, vitals, parity modal, chips, glossary ---------- */
let workspaceMode = "flowsheet";
let studioScenario = "grade";
function fmtResidual(r) {
  return Number.isFinite(r) ? Number(r).toExponential(1) : "n/a";
}
function renderVitals() {
  if (!currentState) return;
  const ms = Number(currentState.solve_ms);
  const msText = Number.isFinite(ms) ? (ms >= 10 ? ms.toFixed(0) : ms.toFixed(1)) : "?";
  const status = swapMode ? "release 1 pin"
    : (currentState.converged ? "solved" : "not converged");
  $("vitals-text").textContent = "EO | " + status + " | " + msText +
    " ms | res " + fmtResidual(Number(currentState.max_residual));
  $("vitals-pill").className = "vitals-pill" +
    (swapMode ? " release" : (currentState.converged ? "" : " failed"));
  $("parity-live").textContent = "Live: " + status + ", solve " + msText +
    " ms, largest scaled residual " +
    fmtResidual(Number(currentState.max_residual)) + ".";
  const purity = varById("s43.z.CH3OH");
  const reflux = varById("reflux_ratio");
  if (purity) $("studio-purity").textContent = Number(purity.value).toFixed(6);
  if (reflux) $("studio-reflux").textContent = Number(reflux.value).toFixed(4);
  $("studio-dof").textContent = String(swapMode ? -1 : currentState.dof);
  $("studio-residual").textContent =
    fmtResidual(Number(currentState.max_residual));
  const kpiBar = $("studio-kpi-bar");
  if (kpiBar && purity && reflux) {
    kpiBar.textContent = "Purity " +
      Number(purity.value).toFixed(4) + " mol/mol | R " +
      Number(reflux.value).toFixed(3) + " | DOF " +
      (swapMode ? -1 : currentState.dof) + " | res " +
      fmtResidual(Number(currentState.max_residual));
  }
  $("chip-ultrapure").classList.toggle("active",
    !!(purity && purity.pinned && Math.abs(purity.value - 0.9995) < 1e-12));
}
/* ---------- P27 Track B: modality, scoping, hash ---------- */
function p27Route() {
  var h = (location.hash || "").replace(/^#/, "");
  if (h === "simulator-studio" || h === "studio") return "simulator";
  if (["overview", "simulator", "how-eo-works", "theory"].indexOf(h) >= 0) return h;
  var b = document.body && document.body.getAttribute("data-p17-route");
  return b || "simulator";
}
function p27IsSandbox() {
  try { return new URLSearchParams(location.search).get("mode") === "sandbox"; }
  catch (e) { return false; }
}
function p27StripSandbox() {
  if (!p27IsSandbox()) { p27UpdateSandboxBadge(); return; }
  try {
    var url = new URL(location.href);
    url.searchParams.delete("mode");
    window.history.replaceState(null, "", url.toString());
  } catch (e) { /* URL unavailable; badge refresh still applies */ }
  p27UpdateSandboxBadge();
}
function p27UpdateSandboxBadge() {
  var on = p27IsSandbox();
  var badge = document.getElementById("p27-sandbox-badge");
  if (on && !badge) {
    var bar = document.querySelector("header.topbar");
    if (!bar) return;
    badge = document.createElement("span");
    badge.id = "p27-sandbox-badge";
    badge.className = "p27-sandbox-badge";
    badge.setAttribute("role", "status");
    badge.innerHTML = "Sandbox active " +
      "<button type=\"button\" id=\"p27-exit-sandbox\">Exit Sandbox</button>";
    bar.appendChild(badge);
    badge.querySelector("#p27-exit-sandbox").addEventListener("click", function () {
      p27StripSandbox();
      if (window.ProgressiveUI && window.ProgressiveUI.exitToFullPlant) {
        try { window.ProgressiveUI.exitToFullPlant(); } catch (e) {}
      }
      p27UpdateSandboxBadge();
    });
  }
  if (badge) badge.hidden = !on;
  document.body.classList.toggle("p27-sandbox", on);
}
function p27SetSimulatorHash(studio) {
  var target = studio ? "#simulator-studio" : "#simulator";
  if ((location.hash || "") !== target) {
    try { window.history.pushState(null, "", target); } catch (e) { location.hash = target; }
    if ((location.hash || "") !== target) location.hash = target;
  }
}
var P27_SIM_CONTROLS = [".mode-switch", "#tutorial-launcher-top", "#vitals-pill",
  "#dof-pill", "#solve-info", ".popover-wrap", "#undo-btn", "#reset-btn",
  ".route-picker-label", "#tour-start-btn", "#calibration-toggle"];
function applyTabScoping() {
  var route = p27Route();
  var isSim = route === "simulator";
  if (route === "overview") {
    p27StripSandbox();
    setTimeout(function () { if (p27Route() === "overview") p27StripSandbox(); }, 60);
    setTimeout(function () { if (p27Route() === "overview") p27StripSandbox(); }, 300);
  }
  if (!isSim) {
    if (swapMode) { swapMode = null; try { renderAll(); } catch (e) {} }
    if (window.__EO_TOUR__ && window.__EO_TOUR__.closeTour) {
      try { window.__EO_TOUR__.closeTour(); } catch (e) {}
    }
    var mount = document.getElementById("tour-mount");
    if (mount) mount.hidden = true;
    if (popoverOpen) { popoverOpen = false; try { renderPopover(); } catch (e) {} }
  }
  P27_SIM_CONTROLS.forEach(function (sel) {
    document.querySelectorAll(sel).forEach(function (el) {
      el.hidden = !isSim;
      if ("disabled" in el && el.id !== "undo-btn") el.disabled = !isSim;
      el.setAttribute("aria-hidden", isSim ? "false" : "true");
    });
  });
  var undo = document.getElementById("undo-btn");
  if (undo && isSim) { try { renderStatus(); } catch (e) {} }
  p27UpdateSandboxBadge();
  return isSim;
}
document.addEventListener("click", function (ev) {
  var t = ev.target && ev.target.closest ? ev.target : null;
  if (!t) return;
  if (t.closest("#tutorial-run")) {
    p27SetSimulatorHash(workspaceMode === "studio");
    return;
  }
  if (t.closest("#s1-inspect, #s2-inspect, #s3-inspect") ||
      (t.closest("button") && /Inspect This State/.test(t.closest("button").textContent || ""))) {
    p27SetSimulatorHash(false);
    return;
  }
  if (t.closest("#tour-start-btn")) {
    if (p27Route() !== "simulator") p27SetSimulatorHash(false);
  }
}, true);
window.addEventListener("hashchange", function () { setTimeout(applyTabScoping, 0); });
if (window.MutationObserver && document.body) {
  new MutationObserver(function () { applyTabScoping(); })
    .observe(document.body, { attributes: true, attributeFilter: ["data-p17-route"] });
}
function setMode(mode, opts) {
  workspaceMode = mode === "studio" ? "studio" : "flowsheet";
  if (opts && opts.pushHash) {
    var targetHash = workspaceMode === "studio" ? "#simulator-studio" : "#simulator";
    if ((location.hash || "") !== targetHash) {
      try { history.pushState(null, "", targetHash); } catch (e) { location.hash = targetHash; }
    }
  }
  $("flowsheet-view").hidden = workspaceMode !== "flowsheet";
  $("studio-view").hidden = workspaceMode !== "studio";
  document.querySelectorAll("[data-mode]").forEach(btn => {
    const active = btn.dataset.mode === workspaceMode;
    btn.classList.toggle("active", active);
    btn.setAttribute("aria-selected", active ? "true" : "false");
  });
  document.body.dataset.eoMode = workspaceMode;
applyTabScoping();

  $("studio-kpi-bar").hidden = workspaceMode !== "studio";
  hideGlossary();
  if (workspaceMode === "studio") mountActiveScenario();
}
function setScenario(name) {
  studioScenario = name;
  document.querySelectorAll("[data-scenario]").forEach(btn => {
    const active = btn.dataset.scenario === name;
    btn.classList.toggle("active", active);
    btn.setAttribute("aria-selected", active ? "true" : "false");
  });
  document.querySelectorAll("[data-scenario-panel]").forEach(panel => {
    panel.hidden = panel.dataset.scenarioPanel !== name;
  });
  const guideModule = { grade: "module2", feedstock: "module3",
                        utility: "module4" }[name];
  if (guideModule) showGuideModule(guideModule);
  mountActiveScenario();
}
let coachSuspendedByParity = false;
function openParity() {
  renderVitals();
  const player = $("tutorial-player");
  if (player && !player.hidden) {
    player.hidden = true;
    document.body.classList.remove("coach-open");
    coachSuspendedByParity = true;
  }
  $("parity-backdrop").hidden = false;
  $("parity-close").focus();
}
function closeParity(restoreCoach) {
  const wasOpen = !$("parity-backdrop").hidden;
  $("parity-backdrop").hidden = true;
  if (coachSuspendedByParity) {
    coachSuspendedByParity = false;
    if (restoreCoach !== false) {
      const player = $("tutorial-player");
      if (player) {
        player.hidden = false;
        document.body.classList.add("coach-open");
        if (tutorialRef && tutorialRef.refresh) tutorialRef.refresh();
      }
    }
  } else if (wasOpen && restoreCoach !== false &&
             document.activeElement === $("parity-close")) {
    $("vitals-pill").focus();
  }
}
async function withChipBusy(id, work) {
  const btn = $(id);
  const label = btn.textContent;
  btn.disabled = true;
  btn.textContent = "Solving\u2026";
  await new Promise(r => requestAnimationFrame(() => setTimeout(r, 30)));
  try { await work(); }
  finally { btn.disabled = false; btn.textContent = label; }
}
async function chipUltraPure() {
  if (!currentState || swapMode) return;
  const purity = varById("s43.z.CH3OH");
  const reflux = varById("reflux_ratio");
  selectedOwner = "s43";
  clearMessage();
  if (purity.pinned) {
    if (Math.abs(purity.value - 0.9995) < 1e-12) { renderAll(); return; }
    await mutate({ cmd: "set_pinned_value", var_id: "s43.z.CH3OH", value: 0.9995 },
      "Product purity pinned at 0.9995 (Ultra-Pure); T-402 reflux re-solved.");
  } else if (reflux.pinned) {
    await mutate({ cmd: "commit_swap", pin_var_id: "s43.z.CH3OH",
                   unpin_var_id: "reflux_ratio", value: 0.9995 },
      "Product purity pinned at 0.9995 (Ultra-Pure) and T-402 reflux released; flowsheet re-solved.");
  } else {
    const ok = await mutate({ cmd: "reset_base" },
      "Reset to the verified base case before the Ultra-Pure swap.");
    if (ok) await chipUltraPure();
  }
}
async function chipAdjoint() {
  if (!currentState || swapMode) return;
  selectedOwner = "s43";
  const purity = varById("s43.z.CH3OH");
  if (purity.pinned) {
    renderAll();
    showMessage("Product purity is already pinned, so its levers are the " +
      "calculated variables. Reset to the base case to screen pinned " +
      "inputs by adjoint elasticity.", "ok");
    return;
  }
  await onRequestPin("s43.z.CH3OH");
}
async function chipBase() {
  if (!currentState) return;
  swapMode = null; popoverOpen = false; selectedOwner = "s43";
  await mutate({ cmd: "reset_base" },
    "Reset to the verified base case: stream 43 methanol mole fraction " +
    "0.9985 (IMPCA Grade AA), T-402 reflux pinned.");
}

/* Glossary portal: one fixed element on document.body, above every
   scrollable container and modal, so entries never clip. Modules 1 to 4
   register further terms through window.EOGlossary.register without
   touching this code. Each entry has definition, location, significance. */
/* Glossary entries: built-ins first, then the compiled module
   glossary overrides same-named terms. Portal behavior lives
   in js/glossary.js. */
registerGlossary({
  "Degrees of Freedom": {
    definition: "The number of independent values that must be fixed before every other value in the plant is determined. Here 776 variables minus 662 equations gives 114.",
    location: "Plant-wide: the 114 pinned inputs are spread across feed, unit, and stream specifications inside the battery limits.",
    significance: "At zero degrees of freedom the plant is exactly specified. Pinning one more value requires releasing one pinned input, or the specification contradicts itself."
  },
  "Pin-and-Swap": {
    definition: "Fixing a calculated variable at a chosen value (the pin) while releasing one previously pinned input to be calculated instead (the swap).",
    location: "Any stream or unit in the 46-stream plant, for example pinning stream 43 purity and releasing T-402 reflux ratio.",
    significance: "The specification changes without over-constraining the plant, so questions such as the reflux needed for a purity grade get a direct solved answer."
  },
  "BLT Decomposition": {
    definition: "Block lower triangular decomposition: ordering the equations so they form blocks that can be solved in sequence, each block depending only on earlier blocks and itself.",
    location: "Inside the solver for this plant: 203 blocks, with the largest block holding 250 coupled variables from the recycle and refining sections.",
    significance: "Small blocks solve quickly and a failure is localised to one block, while the largest block marks where the plant coupling is genuinely simultaneous."
  },
  "Murphree Efficiency": {
    definition: "The ratio of the actual composition change across a tray to the change that would occur if the leaving streams reached equilibrium. Dimensionless, between 0 and 1.",
    location: "Refining column T-402, applied on all 60 trays with feed on stage 40; calibrated value 0.79308685.",
    significance: "Lower efficiency means each tray separates less, so the same product purity needs more reflux and more reboiler duty."
  },
  "Adjoint Elasticity": {
    definition: "A sensitivity from one transposed solve of the whole plant: how strongly a pinned input moves a chosen target when the input crosses its practical operating span. Dimensionless.",
    location: "Computed plant-wide for the selected target, for example stream 43 purity, ranking unit levers before stream feed inputs.",
    significance: "It screens all 114 pinned inputs at once, separating levers that can hold a specification from inputs that barely move it or cannot move it at all."
  },
  "IMPCA Grade AA": {
    definition: "The refined methanol product grade used as the base specification in this workspace, at a methanol mole fraction of 0.9985 in the product.",
    location: "Stream 43, the refined methanol leaving the product cooler after T-402.",
    significance: "It is the saleable purity target: falling below it downgrades the product, and exceeding it toward 0.9995 costs extra reflux and duty."
  }
});
registerGlossary(GLOSSARY);
initGlossary();

document.querySelectorAll("[data-mode]").forEach(btn => {
  btn.addEventListener("click", () => setMode(btn.dataset.mode, { pushHash: true }));
});
window.addEventListener("hashchange", () => {
  if (location.hash === "#simulator-studio" || location.hash === "#studio") setMode("studio");
  else if (location.hash === "#simulator") setMode("flowsheet");
});
if (location.hash === "#simulator-studio" || location.hash === "#studio") setMode("studio");
document.querySelectorAll("[data-scenario]").forEach(btn => {
  btn.addEventListener("click", () => setScenario(btn.dataset.scenario));
});
$("vitals-pill").addEventListener("click", openParity);
$("parity-close").addEventListener("click", closeParity);
$("parity-backdrop").addEventListener("click", event => {
  if (event.target === $("parity-backdrop")) closeParity();
});
$("chip-ultrapure").addEventListener("click",
  () => withChipBusy("chip-ultrapure", chipUltraPure));
$("chip-adjoint").addEventListener("click",
  () => withChipBusy("chip-adjoint", chipAdjoint));
$("chip-base").addEventListener("click",
  () => withChipBusy("chip-base", chipBase));
function setStartHere(open) {
  $("onboarding").hidden = !open;
  $("start-here-toggle").setAttribute("aria-expanded",
    open ? "true" : "false");
}
$("onboarding-dismiss").addEventListener("click", () => setStartHere(false));
$("start-here-toggle").addEventListener("click", () =>
  setStartHere($("onboarding").hidden));
$("start-coach").addEventListener("click", () =>
  $("tutorial-launcher-top").click());
if (window.ResizeObserver) {
  new ResizeObserver(() => {
    const h = document.querySelector("header.topbar").offsetHeight;
    document.documentElement.style.setProperty("--topbar-h", h + "px");
  }).observe(document.querySelector("header.topbar"));
}
document.body.dataset.eoMode = workspaceMode;

/* ---------- events ---------- */
document.addEventListener("click", async event => {
  if (event.target.closest("#clear-focus-btn")) {
    clearFocus(); return;
  }
  const viewBtn = event.target.closest("[data-view]");
  if (viewBtn) {
    focusActive = false;
    setActivePill(viewBtn.dataset.view);
    renderPfd();
    fitRect(SECTION_RECTS[viewBtn.dataset.view], true);
    return;
  }
  const zoomBtn = event.target.closest("[data-zoom]");
  if (zoomBtn) { zoomAt(zoomBtn.dataset.zoom === "in" ? 1 / 1.3 : 1.3); return; }
  if (event.target.closest("#weak-toggle")) {
    weakOpen = !weakOpen; renderSwapBanner(); return;
  }
  if (event.target.closest("#singular-toggle")) {
    singularOpen = !singularOpen; renderSwapBanner(); return;
  }
  const pinBtn = event.target.closest("[data-pin]");
  if (pinBtn && !pinBtn.disabled) { await onRequestPin(pinBtn.dataset.pin); return; }
  const releaseBtn = event.target.closest("[data-release]");
  if (releaseBtn && !releaseBtn.disabled) {
    await onCommitSwap(releaseBtn.dataset.release); return;
  }
  if (event.target.closest("#swap-cancel")) {
    swapMode = null; clearMessage(); renderAll(); return;
  }
  const basisBtn = event.target.closest("[data-basis]");
  if (basisBtn) { basis = basisBtn.dataset.basis; renderAll(); return; }
  const ownerEl = event.target.closest("[data-select-owner]");
  if (ownerEl) {
    popoverOpen = false;
    const inTable = ownerEl.closest("#stream-table, #unit-table");
    selectOwner(ownerEl.dataset.selectOwner,
                inTable ? { focus: true, pan: true } : undefined);
    return;
  }
  const pfdEl = event.target.closest("#pfd [data-owner]");
  if (pfdEl) {
    if (focusActive && !swapMode &&
        pfdEl.dataset.owner === selectedOwner) clearFocus();
    else selectOwner(pfdEl.dataset.owner);
    return;
  }
  if (event.target.closest("#pfd")) {
    /* Empty diagram space. Pan and pinch drags over 4 px never
       reach here: initPanZoom swallows the click that ends them. */
    if (popoverOpen) { popoverOpen = false; renderPopover(); }
    clearFocus();
    return;
  }
  if (event.target.closest("#active-inputs-btn")) {
    popoverOpen = !popoverOpen; renderPopover();
    if (popoverOpen) {
      // Anchor must be on screen with its popover; nearest is a
      // no-op when the button is already visible.
      $("active-inputs-btn").scrollIntoView({ block: "nearest" });
    }
    return;
  }
  if (popoverOpen && !event.target.closest("#active-inputs-popover")) {
    popoverOpen = false; renderPopover();
  }
});
// The Active Inputs popover is anchored to the top bar; page
// scroll strands it away from its anchor, so close on scroll
// (scrolling inside the popover itself keeps it open).
window.addEventListener("scroll", event => {
  if (!popoverOpen) return;
  const pop = $("active-inputs-popover");
  if (pop && event.target instanceof Node && pop.contains(event.target)) return;
  popoverOpen = false; renderPopover();
}, { passive: true, capture: true });
document.addEventListener("keydown", event => {
  if (event.key === "Escape") {
    const t = event.target;
    const tag = t && t.tagName;
    if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" ||
        (t && t.isContentEditable)) return;
    const parity = $("parity-backdrop");
    if (parity && !parity.hidden) {
      event.preventDefault();
      closeParity(false);
      parity.hidden = true;
      $("vitals-pill").focus();
      return;
    }
    const player = $("tutorial-player");
    const gloss = $("glossary-tooltip");
    if ((parity && !parity.hidden) || (player && !player.hidden) ||
        (gloss && !gloss.hidden)) return;
    if (clearFocus()) event.preventDefault();
    return;
  }
  if (event.key !== "Enter" && event.key !== " ") return;
  const row = event.target.closest &&
    event.target.closest("tr[data-select-owner]");
  if (!row) return;
  event.preventDefault();
  selectOwner(row.dataset.selectOwner, { focus: true, pan: true });
});
document.addEventListener("change", async event => {
  const input = event.target.closest("[data-edit]");
  if (input) await onEditPinned(input.dataset.edit, input.value, input);
});
$("undo-btn").addEventListener("click", async () => {
  if (!history.length) return;
  const snapshot = takeSnapshot();
  const previous = history.pop();
  swapMode = null;
  let resp;
  try {
    resp = await solverCall({ cmd: "restore_pins", pins: previous },
                            { snapshot });
  }
  catch (e) { resp = { ok: false, error: String(e && e.message || e) }; }
  if (resp && resp.stopped) { renderStatus(); return; }
  const ok = await applyStateResponse(resp, "Undid the last change; previous pin set restored.");
  if (!ok) { history.push(previous); renderStatus(); }
});
$("reset-btn").addEventListener("click", async () => {
  swapMode = null; popoverOpen = false; p27StripSandbox();
  await mutate({ cmd: "reset_base" }, "Reset to the base case (DOF = 0).");
});
document.querySelectorAll("[data-drawer-tab]").forEach(btn => {
  btn.addEventListener("click", () => {
    drawerTab = btn.dataset.drawerTab; drawerOpen = true; renderDrawer();
  });
});
$("drawer-toggle").addEventListener("click", () => {
  drawerOpen = !drawerOpen; renderDrawer();
});
$("plot-x").addEventListener("change", e => {
  plot.xId = e.target.value;
  const v = varById(plot.xId);
  if (v) [plot.xmin, plot.xmax] = autoBounds(v);
  plot.result = null; plot.error = ""; renderPlotter();
});
$("plot-y").addEventListener("change", e => { plot.yId = e.target.value; });
$("plot-y2").addEventListener("change", e => { plot.y2Id = e.target.value; });
$("plot-y-search").addEventListener("input", e => {
  plot.yFilter = e.target.value.trim().toLowerCase(); plot.sig = ""; renderPlotter();
});
$("plot-run").addEventListener("click", runSweep);
const tightToggle = $("plot-tight"); if (tightToggle) tightToggle.addEventListener("change", e => { plot.tight = e.target.checked; renderPlotChart(); });


/* ---------- textbook guide drawer and scenario mounting ---------- */
let grounding = null;
const mountedScenarios = {};
function showGuideModule(id) {
  const mod = MODULES.find(m => m.id === id) || MODULES[0];
  document.querySelectorAll("[data-guide-module]").forEach(btn => {
    btn.classList.toggle("active", btn.dataset.guideModule === mod.id);
  });
  $("guide-body").innerHTML = mod.html;
  $("guide-drawer").dataset.module = mod.id;
}
async function pinPurity(value) {
  if (!currentState || swapMode) return false;
  const purity = varById("s43.z.CH3OH");
  const reflux = varById("reflux_ratio");
  selectedOwner = "s43";
  if (purity.pinned) {
    if (Math.abs(purity.value - value) < 1e-12) { renderAll(); return true; }
    return mutate({ cmd: "set_pinned_value", var_id: "s43.z.CH3OH",
                    value },
      "Product purity pinned at " + value +
      " mol/mol; T-402 reflux re-solved.");
  }
  if (reflux.pinned) {
    return mutate({ cmd: "commit_swap", pin_var_id: "s43.z.CH3OH",
                    unpin_var_id: "reflux_ratio", value },
      "Product purity pinned at " + value +
      " mol/mol and T-402 reflux released; flowsheet re-solved.");
  }
  const ok = await mutate({ cmd: "reset_base" },
    "Reset to the verified base case before the purity swap.");
  return ok ? pinPurity(value) : false;
}
async function setPinnedValue(id, value) {
  const v = varById(id);
  if (!v || !v.pinned) return false;
  if (Math.abs(v.value - value) < 1e-12) return true;
  const g12Temp = id === "s20.T" && document.body.classList.contains("p28-g12");
  return mutate({ cmd: "set_pinned_value", var_id: id, value },
    g12Temp
      ? "Reactor temperature set to " + Math.round(value - 273.15) + " \u00b0C (" + Math.round(value) + " K); flowsheet re-solved."
      : "Set " + varDisplayLabel(v) + " to " + value + " " +
        unitDisplay(v.unit) + "; flowsheet re-solved.");
}
const scenarioCtx = {
  adapter: bridgeAdapter,
  get grounding() { return grounding; },
  getState: () => currentState,
  setMode, select: selectOwner, pinPurity,
  setPinned: setPinnedValue,
};
/* P0b calibration drawer mount hook (4 of 4): mount. Edits go
   through setPinnedValue (set_pinned_value) and chipBase
   (reset_base), so history, snapshots, and messages match every
   other pinned edit. */
calibrationDrawer = mountCalibrationDrawer({
  getState: () => currentState,
  setPinned: setPinnedValue,
  resetBase: chipBase,
});
function mountActiveScenario() {
  if (!grounding || workspaceMode !== "studio") return;
  const mounts = { grade: ["s1-root", mountScenario1],
                   feedstock: ["s2-root", mountScenario2],
                   utility: ["s3-root", mountScenario3] };
  const entry = mounts[studioScenario];
  if (!entry || mountedScenarios[studioScenario]) return;
  mountedScenarios[studioScenario] = true;
  entry[1]($(entry[0]), scenarioCtx);
}
$("guide-toggle").addEventListener("click", () => {
  const drawer = $("guide-drawer");
  drawer.hidden = !drawer.hidden;
  $("guide-toggle").setAttribute("aria-expanded",
    drawer.hidden ? "false" : "true");
});
document.querySelectorAll("[data-guide-module]").forEach(btn => {
  btn.addEventListener("click", () => {
    $("guide-drawer").hidden = false;
    showGuideModule(btn.dataset.guideModule);
  });
});
document.querySelectorAll("[data-guide-open]").forEach(btn => {
  btn.addEventListener("click", () => {
    setMode("studio");
    $("guide-drawer").hidden = false;
    showGuideModule(btn.dataset.guideOpen);
  });
});
showGuideModule("module1");
function fitSection(name) {
  setActivePill(name);
  fitRect(SECTION_RECTS[name] || SECTION_RECTS.fit, false);
}
let tutorialRef = null;
const tutorial = initTutorial({
  modules: MODULES,
  glossary: GLOSSARY,
  ctx: {
    setMode, setScenario, select: selectOwner, pinPurity,
    resetBase: chipBase, requestPin: onRequestPin,
    cancelSwap: () => { swapMode = null; renderAll(); },
    openPlotter: () => { drawerTab = "plotter"; drawerOpen = true;
                         renderDrawer(); },
    runSweep,
    fitSection, panToOwner,
    openParity, closeParity, hideGlossary,
  },
});
tutorialRef = tutorial;

/* ---------- boot ---------- */
window.__eo = { adapter: bridgeAdapter, getState: () => currentState, select: selectOwner,
                clearFocus,
                requestPin: onRequestPin, runSweep,
                openPlotter: () => { drawerTab = "plotter"; drawerOpen = true; renderDrawer(); },
                getPlot: () => plot,
                fitSection,
                setMode, setScenario, openParity, closeParity,
                registerGlossary,
                getGrounding: () => grounding,
                pinPurity, setPinned: setPinnedValue, tutorial };
initPanZoom();
(async () => {
  let resp;
  try { resp = await solverCall({ cmd: "get_state" }); }
  catch (e) { resp = { ok: false, error: String(e && e.message || e) }; }
  if (!resp || resp.ok === false) {
    showMessage("Solver failed to start: " + ((resp && resp.error) || "no response"), "error");
    return;
  }
  currentState = normalizeState(resp);
  if (!streamById(selectedOwner) && currentState.streams.length) {
    selectedOwner = currentState.streams[currentState.streams.length - 1].id;
  }
  renderAll();
  if (currentState.converged) {
    document.dispatchEvent(new CustomEvent("eo:solved", {
      detail: {state: currentState, streams: currentState.streams,
               variables: currentState.variables,
               values: currentState.variables, converged: true}}));
  }
  try {
    const resp2 = await fetch("data/grounding.json");
    if (resp2.ok) grounding = await resp2.json();
  } catch (e) { grounding = null; }
  mountActiveScenario();
  setActivePill(null);
  document.body.dataset.eoReady = "1";
})();

/* ---------- P21: 3-Zone Column Card (adjustable stages) ---------- */
const colCard = {
  n: 60, nFeed: 40, busy: false, started: false,
  sidecar: null, sweep: [], solve: null, error: "",
};
function colClampBounds() {
  let n = Math.round(Number($("col-n").value) || 60);
  n = Math.min(60, Math.max(4, n));
  let f = Math.round(Number($("col-feed").value) || 40);
  f = Math.min(n - 1, Math.max(2, f));
  colCard.n = n; colCard.nFeed = f;
  $("col-n").value = n; $("col-feed").value = f;
  $("col-feed").max = n - 1;
  return { n, f };
}
function colOutwardNs(n0) {
  const out = [n0];
  for (let d = 1; out.length < 25 && (n0 + d <= 60 || n0 - d >= 8); d++) {
    if (n0 + d <= 60 && out.length < 25) out.push(n0 + d);
    if (n0 - d >= 8 && out.length < 25) out.push(n0 - d);
  }
  return out;
}
async function colRefresh() {
  if (colCard.busy) return;
  colCard.busy = true; colCard.error = "";
  const { n } = colClampBounds();
  try {
    const sc = await solverCall({ cmd: "column_sidecar", n });
    if (!sc.ok) throw new Error(sc.error || "sidecar failed");
    colCard.sidecar = sc;
    const pts = [];
    for (const k of colOutwardNs(n)) {
      const r = await solverCall({ cmd: "column_sidecar", n: k });
      if (r.ok) pts.push({ n: k, rMinN: r.r_min_n, rMinInf: r.r_min_inf, nMin: r.n_min });
    }
    pts.sort((a, b) => a.n - b.n);
    colCard.sweep = pts;
    $("col-status").textContent =
      "Minimum stage count = " + fmtAxis(sc.n_min) + " stages; minimum reflux ratio at infinite stages = " + fmtAxis(sc.r_min_inf) +
      "; minimum reflux ratio at " + n + " stages = " + fmtAxis(sc.r_min_n) + " (dimensionless reflux ratios).";
  } catch (e) {
    colCard.error = String(e && e.message || e);
  }
  colCard.busy = false;
  colRender();
}
async function colSolve() {
  if (colCard.busy) return;
  const { n, f } = colClampBounds();
  colCard.busy = true; colCard.error = "";
  $("col-status").textContent = "Solving " + n + "-stage column, feed on stage " + f + "…";
  try {
    const r = await solverCall({ cmd: "column_solve", n, n_feed: f });
    if (!r.ok) throw new Error(r.error || "column solve failed");
    colCard.solve = r;
    $("col-status").textContent =
      "Column solve: converged = " + r.converged + ", iterations = " + r.iterations +
      ", max residual = " + fmtAxis(r.max_residual) + ", solve time = " + fmtAxis(r.solve_ms) + " ms.";
    $("col-readout").textContent =
      "distillate mole fraction = " + fmtAxis(r.x_distillate) + " mol/mol; bottoms mole fraction = " + fmtAxis(r.x_bottoms) +
      " mol/mol; bottoms B = " + fmtAxis(r.bottoms_flow) + " kmol/h; effective reflux = " +
      fmtAxis(r.reflux_effective) + "; slack = " + fmtAxis(r.slack) +
      " (restoration iterations " + r.slack_iterations + "); rcond = " + fmtAxis(r.rcond) + ".";
  } catch (e) {
    colCard.error = String(e && e.message || e);
  }
  colCard.busy = false;
  colRender();
}
async function colOptimizeFeed() {
  if (colCard.busy) return;
  const { n } = colClampBounds();
  colCard.busy = true; colCard.error = "";
  $("col-status").textContent = "Optimizing feed stage over candidate stages…";
  try {
    const cand = [];
    const step = Math.max(1, Math.floor((n - 2) / 12));
    for (let f = 2; f <= n - 1; f += step) cand.push(f);
    if (cand[cand.length - 1] !== n - 1) cand.push(n - 1);
    let best = null;
    for (const f of cand) {
      const r = await solverCall({ cmd: "column_solve", n, n_feed: f });
      if (r.ok && r.converged && (!best || r.x_distillate > best.x)) best = { f, x: r.x_distillate };
    }
    if (!best) throw new Error("no candidate feed stage converged");
    colCard.nFeed = best.f; $("col-feed").value = best.f;
    $("col-status").textContent =
      "Optimize feed stage: best feed stage " + best.f + " of " + n +
      " (distillate mole fraction = " + fmtAxis(best.x) + " mol/mol, " + cand.length + " candidates).";
  } catch (e) {
    colCard.error = String(e && e.message || e);
  }
  colCard.busy = false;
  colRender();
}
function colRender() {
  const host = $("col-chart");
  if (!host) return;
  $("col-error").textContent = colCard.error || "";
  $("col-dof").textContent = "Discrete DOF: 2/2 set (N, feed stage), plant EO DOF unchanged";
  const pts = colCard.sweep;
  if (!pts.length) { host.innerHTML = '<p class="plot-note">Loading shortcut sweep…</p>'; return; }
  const rAnchor = pts[0].rMinInf;
  const rDataMax = Math.max(...pts.map(p => p.rMinN)) * 1.15;
  const yMax = Math.min(rDataMax, 5 * rAnchor);
  const yMin = 0;
  const W = 640, H = 300, L = 56, R = 12, T = 14, B = 34;
  const xs = k => L + (k - 8) / (60 - 8) * (W - L - R);
  const ys = v => T + (yMax - Math.min(v, yMax)) / (yMax - yMin) * (H - T - B);
  let svg = '<svg viewBox="0 0 ' + W + " " + H + '" width="100%" role="img" aria-label="Minimum reflux against stage count">';
  svg += '<defs><pattern id="col-hatch" width="7" height="7" patternTransform="rotate(45)" patternUnits="userSpaceOnUse">' +
    '<rect width="7" height="7" fill="transparent"/><line x1="0" y1="0" x2="0" y2="7" stroke="#b00" stroke-width="1.4"/></pattern></defs>';
  const area = pts.map((p, i) => (i ? "L" : "M") + xs(p.n).toFixed(1) + "," + ys(p.rMinN).toFixed(1)).join(" ") +
    " L" + xs(pts[pts.length - 1].n).toFixed(1) + "," + ys(yMin).toFixed(1) +
    " L" + xs(pts[0].n).toFixed(1) + "," + ys(yMin).toFixed(1) + " Z";
  svg += '<path d="' + area + '" fill="url(#col-hatch)" opacity="0.35"/>';
  svg += '<path d="' + pts.map((p, i) => (i ? "L" : "M") + xs(p.n).toFixed(1) + "," + ys(p.rMinN).toFixed(1)).join(" ") +
    '" fill="none" stroke="#06c" stroke-width="2"/>';
  svg += '<line x1="' + L + '" y1="' + ys(rAnchor) + '" x2="' + (W - R) + '" y2="' + ys(rAnchor) +
    '" stroke="#888" stroke-width="1" stroke-dasharray="2 3"/>';
  svg += '<text x="' + (W - R - 150) + '" y="' + (ys(rAnchor) - 4) + '" font-size="11">Min. reflux at infinite stages</text>';
  const cur = pts.find(p => p.n === colCard.n) || colCard.sidecar;
  const curR = cur ? cur.rMinN : null;
  if (curR !== null && curR !== undefined) {
    svg += '<line x1="' + L + '" y1="' + ys(curR) + '" x2="' + (W - R) + '" y2="' + ys(curR) +
      '" stroke="#06c" stroke-width="1" stroke-dasharray="2 3"/>';
    svg += '<text x="' + (L + 4) + '" y="' + (ys(curR) - 4) + '" font-size="11">Min. reflux at selected stage count</text>';
    const rv = varById("reflux_ratio");
    const rCur = rv ? rv.value : null;
    if (rCur !== null && rCur < curR) {
      svg += '<line x1="' + xs(colCard.n) + '" y1="' + ys(rCur) + '" x2="' + xs(colCard.n) + '" y2="' + ys(curR) +
        '" stroke="#b00" stroke-width="2" stroke-dasharray="5 3"/>';
      svg += '<text x="' + (xs(colCard.n) + 4) + '" y="' + ys((rCur + curR) / 2) + '" font-size="11">slack branch</text>';
    }
    svg += '<circle cx="' + xs(colCard.n) + '" cy="' + ys(curR) + '" r="4" fill="#06c"/>';
  }
  svg += '<text x="' + L + '" y="' + (H - 8) + '" font-size="11">Stages 8 to 60; reflux ratio (dimensionless), clipped at 5 times the infinite-stage minimum</text>';
  svg += "</svg>";
  host.innerHTML = svg;
}
(function colInit() {
  const q = new URLSearchParams(location.search);
  const qn = Math.round(Number(q.get("colN")) || 60);
  colCard.n = Math.min(60, Math.max(4, qn));
  const qf = Math.round(Number(q.get("colFeed")) || 40);
  colCard.nFeed = Math.min(colCard.n - 1, Math.max(2, qf));
  const boot = () => {
    if (!$("col-n")) return;
    $("col-n").value = colCard.n; $("col-feed").value = colCard.nFeed;
    $("col-n").addEventListener("change", () => { colClampBounds(); colRefresh(); });
    $("col-feed").addEventListener("change", () => { colClampBounds(); });
    $("col-solve").addEventListener("click", colSolve);
    $("col-optimize").addEventListener("click", colOptimizeFeed);
    colRefresh();
  };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
  else boot();
})();

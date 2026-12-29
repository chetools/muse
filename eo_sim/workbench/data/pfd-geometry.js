// PFD Geometry: Exact 46 streams, 18 primary units, 13 auxiliary glyphs

export const CANVAS = { w: 2480, h: 1575 };
// Section views span the full band width (with padding) so band labels,
// boundary flags and utility labels are never cropped by a section zoom.
export const SECTION_RECTS = {
    fit:       { x: 0, y: 0,   w: 2480, h: 1575 },
    reformer:  { x: 8, y: 8,   w: 2464, h: 437 },
    synthesis: { x: 8, y: 440, w: 2464, h: 470 },
    refining:  { x: 8, y: 908, w: 2464, h: 659 }
  };

export const STREAM_GEO = {
    s01: { d: "M40,250 L357,250" }, s02: { d: "M393,250 L663,250" }, s03: { d: "M707,250 L880,250" },
    s04: { d: "M880,55 L880,250" }, s05: { d: "M880,250 L934,250" }, s06: { d: "M1066,250 L1249,250" },
    s07: { d: "M1215,103 L1215,156" }, s08: { d: "M1215,192 L1215,250" }, s09: { d: "M1381,250 L1603,250" },
    s10: { d: "M1647,250 L1818,250" }, s11: { d: "M1818,250 L1890,250" }, s12: { d: "M1980,250 L2222,250" },
    s13: { d: "M1935,290 L1935,410" }, s14: { d: "M2240,80 L2240,232" },
    s15: { d: "M2258,250 L2360,250 M124,690 L227,690", flags: [{ label: "To B: 15", x: 2334, y: 236, color: "#6d28d9" }, { label: "From A: 15", x: 24, y: 676, color: "#6d28d9" }] },
    s16: { d: "M263,690 L483,690" }, s17: { d: "M527,690 L742,690" }, s18: { d: "M778,690 L1028,690" },
    s19: { d: "M1072,690 L1284,690" }, s20: { d: "M1416,690 L1628,690" }, s21: { d: "M1672,690 L1883,690" },
    s22: { d: "M1927,690 L2120,690" }, s23: { d: "M2165,625 L2165,505" }, s24: { d: "M2165,755 L2165,809 L2198,809" },
    s25: { d: "M2262,809 L2295,809 M476,1170 L583,1170", flags: [{ label: "To C: 25", x: 2295, y: 795, color: "#0f766e" }, { label: "From B: 25", x: 368, y: 1156, color: "#0f766e" }] },
    s26: { d: "M2165,505 L2425,505" }, s27: { d: "M2165,505 L778,505" }, s28: { d: "M760,523 L760,672" },
    s29: { d: "M645,1065 L645,990 L818,990" }, s30: { d: "M862,990 L1012,990" }, s31: { d: "M1060,1012 L1060,1106" },
    s32: { d: "M1060,968 L1060,940 L1210,940" }, s33: { d: "M645,1355 L645,1401" },
    s34: { d: "M663,1412 L780,1412 L780,1320 L707,1320" }, s35: { d: "M645,1445 L645,1462 L1180,1462 L1180,1170 L1353,1170" },
    s36: { d: "M1415,1065 L1415,990 L1588,990" }, s37: { d: "M1632,990 L1782,990" }, s38: { d: "M1830,1012 L1830,1106" },
    s39: { d: "M1878,990 L2033,990" }, s40: { d: "M1415,1355 L1415,1401" },
    s41: { d: "M1433,1412 L1550,1412 L1550,1320 L1477,1320" }, s42: { d: "M1415,1445 L1415,1464 L1610,1464 L1610,1440 L1639,1440" },
    s43: { d: "M2077,990 L2400,990" }, s44: { d: "M1671,1440 L1970,1440" }, s45: { d: "M1044,1122 L707,1122" }, s46: { d: "M1814,1122 L1477,1122" }
  };

// Stream-tag centre overrides: resolve callout/label collisions and keep
// tag 1 inside the Section-A zoom viewport (x >= 240).
export const TAG_POS = {
    s01: { x: 302, y: 250 },   // was 198 (cropped by Section-A viewBox x=240)
    s04: { x: 846, y: 108 },   // clear of S/C KPI pill (x 859-1141, y 158-194)
    s23: { x: 2165, y: 598 },  // clear of SP-401 / Purge Splitter label
    s24: { x: 1965, y: 782 },  // clear of V-402 / HP Flash label
    s08: { x: 1215, y: 234 },  // clear of C-402 aux label
    s42: { x: 1512, y: 1450 }  // clear of T-402 KPI pill
  };

export const UNITS = [
    { id: "C-401", sec: "A", kind: "compressor", cx: 375, cy: 250, label: "NG Comp.", desc: "Compresses natural gas feedstock (Stream 1) to reformer pressure." },
    { id: "E-401", sec: "A", kind: "exchanger",  cx: 685, cy: 250, label: "Feed Preheater", desc: "Preheats compressed natural gas ahead of steam mixing." },
    { id: "R-401", sec: "A", kind: "reactor",    cx: 1000, cy: 250, w: 132, h: 56, label: "Primary SMR", desc: "Steam Methane Reformer. Keep S/C >= 2.4 to prevent Boudouard coking." },
    { id: "R-402", sec: "A", kind: "reactor",    cx: 1315, cy: 250, w: 132, h: 56, label: "ATR", desc: "Autothermal Reformer tuning syngas Stoichiometric Number (SN = 2.05 base)." },
    { id: "E-402", sec: "A", kind: "exchanger",  cx: 1625, cy: 250, label: "WHB / Cooler", desc: "Waste Heat Boiler recovering reforming heat as HP steam." },
    { id: "V-401", sec: "A", kind: "vessel",     cx: 1935, cy: 250, top: 210, bottom: 290, rx: 45, label: "Syngas KO", desc: "Condensate knockout drum removing process water from syngas." },
    { id: "MX-401",sec: "A", kind: "mixer",      cx: 2240, cy: 250, label: "CO2 Mixer", desc: "Blends imported CO2 make-up (Stream 14) into fresh syngas." },
    { id: "C-403", sec: "B", kind: "compressor", cx: 245, cy: 690, label: "Syngas Comp.", desc: "Multi-stage make-up syngas compressor (~35 MW)." },
    { id: "MX-402",sec: "B", kind: "mixer",      cx: 760, cy: 690, label: "Loop Mixer", desc: "Combines fresh make-up syngas with C-404 recycle gas." },
    { id: "R-403", sec: "B", kind: "reactor-bed",cx: 1350, cy: 690, w: 132, h: 110, label: "Converter", desc: "Cu/ZnO/Al2O3 Boiling-Water Converter. IOW > 270 °C warning, SOL > 300 °C sintering." },
    { id: "E-403B",sec: "B", kind: "exchanger",  cx: 1650, cy: 690, label: "FEHE Cooler", desc: "Feed-effluent heat exchanger paired with E-403A." },
    { id: "V-402", sec: "B", kind: "vessel",     cx: 2165, cy: 690, top: 625, bottom: 755, rx: 45, label: "HP Flash", desc: "High-pressure flash separator condensing crude liquid methanol." },
    { id: "SP-401",sec: "B", kind: "splitter",   cx: 2165, cy: 505, label: "Purge Splitter", desc: "Vents purge fraction φ to control loop inerts. IOW > 20 mol%, SOL > 24 mol%." },
    { id: "C-404", sec: "B", kind: "compressor", cx: 760, cy: 505, label: "Recycle Comp.", desc: "Centrifugal recycle compressor. API 617 hard limit: Surge Margin >= 10%." },
    { id: "VLV-401",sec:"B", kind: "valve",      cx: 2230, cy: 809, label: "Let-Down", desc: "Pressure let-down valve feeding crude methanol to Section C." },
    { id: "T-401", sec: "C", kind: "column",     cx: 645, cy: 1210, top: 1065, bottom: 1355, rx: 62, label: "Topping", desc: "Light-ends topping column removing dissolved gases." },
    { id: "T-402", sec: "C", kind: "column",     cx: 1415, cy: 1210, top: 1065, bottom: 1355, rx: 62, label: "Refining", desc: "60-stage NRTL MESH column. Grade AA >= 99.85 wt% MeOH, <= 0.100 wt% H2O, <= 85% flood." },
    { id: "E-404", sec: "C", kind: "exchanger",  cx: 2055, cy: 990, label: "Product Cooler", desc: "Final product cooler delivering refined Grade AA methanol (Stream 43)." }
  ];

export const AUX_GLYPHS = [
    { tag: "C-402", owner: "R-402", kind: "compressor", cx: 1215, cy: 174 },
    { tag: "E-405", owner: "C-403", kind: "exchanger",  cx: 505,  cy: 690 },
    { tag: "E-403A",owner: "E-403B",kind: "exchanger",  cx: 1050, cy: 690 },
    { tag: "E-407", owner: "V-402", kind: "exchanger",  cx: 1905, cy: 690 },
    { tag: "E-408", owner: "T-401", kind: "exchanger",  cx: 840,  cy: 990 },
    { tag: "V-403", owner: "T-401", kind: "drum",       cx: 1060, cy: 990 },
    { tag: "P-401", owner: "T-401", kind: "pump",       cx: 1060, cy: 1122 },
    { tag: "E-409", owner: "T-401", kind: "exchanger",  cx: 645,  cy: 1423 },
    { tag: "E-410", owner: "T-402", kind: "exchanger",  cx: 1610, cy: 990 },
    { tag: "V-404", owner: "T-402", kind: "drum",       cx: 1830, cy: 990 },
    { tag: "P-402", owner: "T-402", kind: "pump",       cx: 1830, cy: 1122 },
    { tag: "E-411", owner: "T-402", kind: "exchanger",  cx: 1415, cy: 1423 },
    { tag: "P-403", owner: "T-402", kind: "pump",       cx: 1655, cy: 1440 }
  ];

// Boundary / utility stubs (dashed, labelled)
export const UTILITY_STUBS = [
    { label: "LP Steam",   d: "M618,1492 L618,1444", lx: 618,  ly: 1512 },
    { label: "LP Steam",   d: "M1388,1492 L1388,1444", lx: 1388, ly: 1512 },
    { label: "CW in",      d: "M2175,1052 L2175,1014", lx: 2175, ly: 1074 },
    { label: "CW out",     d: "M2078,966 L2078,928",  lx: 2012, ly: 950 },
    { label: "Light Ends", d: "M1210,940 L1296,940",  lx: 1253, ly: 968 },
    { label: "Wastewater", d: "M1970,1440 L2076,1440", lx: 2023, ly: 1466 }
  ];

// Stream table on the 5,000 t/day refined-methanol basis (S-43 = 5,000 t/day).
// comp = top-4 mole fractions (mol%). mw -> molar flow = tpd*1000/24/mw kmol/hr.
const S = (name, phase, T, P, tpd, mw, vf, comp, from, to) =>
  ({ name, phase, T, P, tpd, mw, vf, comp, from, to });
export const STREAM_INFO = {
    s01: S("Natural Gas Feed","V",25,25,3100,17.5,1,"CH4 94.0 · C2H6 3.5 · CO2 1.5 · N2 1.0","Battery limit","C-401"),
    s02: S("Compressed NG","V",120,32,3100,17.5,1,"CH4 94.0 · C2H6 3.5 · CO2 1.5 · N2 1.0","C-401","E-401"),
    s03: S("Preheated NG","V",380,31,3100,17.5,1,"CH4 94.0 · C2H6 3.5 · CO2 1.5 · N2 1.0","E-401","Steam mixer"),
    s04: S("Process Steam","V",420,32,8800,18.0,1,"H2O 100.0","Steam header","Steam mixer"),
    s05: S("NG + Steam Mix","V",500,30,11900,17.9,1,"H2O 74.7 · CH4 25.0 · CO2 0.2 · N2 0.1","Steam mixer","R-401"),
    s06: S("SMR Effluent","V",820,26,11900,12.4,1,"H2 52.0 · H2O 30.0 · CO 11.0 · CH4 4.0","R-401","R-402"),
    s07: S("Oxygen Feed","V",25,30,2600,32.0,1,"O2 99.5 · N2 0.5","ASU","C-402"),
    s08: S("Compressed O2","V",180,28,2600,32.0,1,"O2 99.5 · N2 0.5","C-402","R-402"),
    s09: S("ATR Effluent","V",1020,24,14500,11.6,1,"H2 58.0 · CO 16.0 · H2O 15.0 · CO2 8.0","R-402","E-402"),
    s10: S("Cooled Syngas","V",180,23,14500,11.6,0.82,"H2 58.0 · CO 16.0 · H2O 15.0 · CO2 8.0","E-402","V-401"),
    s11: S("Dry Syngas","V",45,22,9800,9.8,1,"H2 68.0 · CO 19.0 · CO2 9.4 · CH4 2.0","V-401","MX-401"),
    s12: S("Fresh Syngas","V",45,22,11300,10.6,1,"H2 64.0 · CO 17.5 · CO2 15.0 · CH4 1.9","MX-401","Section B"),
    s13: S("Process Condensate","L",45,22,4600,18.1,0,"H2O 98.5 · MeOH 1.0 · CO2 0.5","V-401","Condensate treatment"),
    s14: S("CO2 Make-Up","V",30,24,1500,44.0,1,"CO2 99.0 · N2 1.0","CO2 import","MX-401"),
    s15: S("Fresh Syngas to Loop","V",45,22,11300,10.6,1,"H2 64.0 · CO 17.5 · CO2 15.0 · CH4 1.9","Section A","C-403"),
    s16: S("Compressed Make-Up","V",150,82,11300,10.6,1,"H2 64.0 · CO 17.5 · CO2 15.0 · CH4 1.9","C-403","E-405"),
    s17: S("Cooled Make-Up","V",60,81,11300,10.6,1,"H2 64.0 · CO 17.5 · CO2 15.0 · CH4 1.9","E-405","MX-402"),
    s18: S("Loop Feed Gas","V",65,80,38500,11.9,1,"H2 62.0 · CO 13.0 · CO2 7.0 · MeOH 4.0","MX-402","E-403A"),
    s19: S("Preheated Loop Gas","V",220,79,38500,11.9,1,"H2 62.0 · CO 13.0 · CO2 7.0 · MeOH 4.0","E-403A","R-403"),
    s20: S("Converter Effluent","V",255,77,38500,13.4,1,"H2 52.0 · MeOH 16.0 · CO 9.0 · H2O 5.0","R-403","E-403B"),
    s21: S("Cooled Effluent","2Φ",90,76,38500,13.4,0.72,"H2 52.0 · MeOH 16.0 · CO 9.0 · H2O 5.0","E-403B","E-407"),
    s22: S("Condensed Effluent","2Φ",40,75,38500,13.4,0.68,"H2 52.0 · MeOH 16.0 · CO 9.0 · H2O 5.0","E-407","V-402"),
    s23: S("Flash Vapor","V",40,75,31500,10.2,1,"H2 66.0 · CO 11.5 · CO2 6.0 · CH4 5.0","V-402","SP-401"),
    s24: S("Crude Methanol","L",40,75,7000,29.5,0,"MeOH 82.0 · H2O 14.0 · CO2 2.5 · CH4 0.8","V-402","VLV-401"),
    s25: S("Crude to Refining","2Φ",38,6,7000,29.5,0.06,"MeOH 82.0 · H2O 14.0 · CO2 2.5 · CH4 0.8","VLV-401","T-401"),
    s26: S("Purge Gas","V",40,75,900,10.2,1,"H2 66.0 · CO 11.5 · CO2 6.0 · CH4 5.0","SP-401","Fuel gas"),
    s27: S("Recycle Gas","V",40,75,30600,10.2,1,"H2 66.0 · CO 11.5 · CO2 6.0 · CH4 5.0","SP-401","C-404"),
    s28: S("Boosted Recycle","V",75,81,30600,10.2,1,"H2 66.0 · CO 11.5 · CO2 6.0 · CH4 5.0","C-404","MX-402"),
    s29: S("T-401 Overhead Vapor","V",68,1.6,650,30.0,1,"MeOH 78.0 · H2O 8.0 · CO2 6.0 · CH4 4.0","T-401","E-408"),
    s30: S("T-401 Condensate","2Φ",40,1.5,650,30.0,0.12,"MeOH 78.0 · H2O 8.0 · CO2 6.0 · CH4 4.0","E-408","V-403"),
    s31: S("T-401 Reflux Liquid","L",40,1.5,480,31.0,0,"MeOH 90.0 · H2O 7.0 · CO2 1.5 · CH4 0.8","V-403","P-401"),
    s32: S("Light Ends Vent","V",40,1.5,170,28.0,1,"CO2 38.0 · CH4 26.0 · MeOH 20.0 · H2 10.0","V-403","Light Ends"),
    s33: S("T-401 Bottoms to Reboiler","L",96,1.8,11030,29.8,0,"MeOH 80.0 · H2O 19.5 · MeOH-heavies 0.5","T-401","E-409"),
    s34: S("E-409 Vapor Boil-Up","V",98,1.8,4200,29.6,1,"MeOH 84.0 · H2O 15.5 · CO2 0.3","E-409","T-401 sump"),
    s35: S("Topped Crude to T-402","L",96,1.8,6830,29.9,0,"MeOH 80.5 · H2O 19.0 · heavies 0.5","E-409","T-402"),
    s36: S("T-402 Overhead Vapor","V",66,1.4,6800,31.9,1,"MeOH 99.2 · H2O 0.6 · CO2 0.1","T-402","E-410"),
    s37: S("T-402 Condensate","L",42,1.3,6800,31.9,0,"MeOH 99.2 · H2O 0.6 · CO2 0.1","E-410","V-404"),
    s38: S("T-402 Reflux Liquid","L",42,1.3,1800,31.9,0,"MeOH 99.2 · H2O 0.6 · CO2 0.1","V-404","P-402"),
    s39: S("Refined Methanol","L",42,1.3,5000,32.0,0,"MeOH 99.85 · H2O 0.10 · heavies 0.05","V-404","E-404"),
    s40: S("T-402 Bottoms to Reboiler","L",108,1.7,9200,22.5,0,"H2O 62.0 · MeOH 37.0 · heavies 1.0","T-402","E-411"),
    s41: S("E-411 Vapor Boil-Up","V",110,1.7,7400,24.0,1,"H2O 55.0 · MeOH 44.0 · heavies 1.0","E-411","T-402 sump"),
    s42: S("T-402 Bottoms Water","L",108,1.7,1800,18.6,0,"H2O 96.0 · MeOH 3.5 · heavies 0.5","E-411","P-403"),
    s43: S("Grade AA Methanol Product","L",30,3,5000,32.0,0,"MeOH 99.85 · H2O 0.10 · heavies 0.05","E-404","Product storage"),
    s44: S("Wastewater","L",45,4,1800,18.6,0,"H2O 96.0 · MeOH 3.5 · heavies 0.5","P-403","Wastewater"),
    s45: S("T-401 Reflux Return","L",42,3,480,31.0,0,"MeOH 90.0 · H2O 7.0 · CO2 1.5 · CH4 0.8","P-401","T-401"),
    s46: S("T-402 Reflux Return","L",44,3,1800,31.9,0,"MeOH 99.2 · H2O 0.6 · CO2 0.1","P-402","T-402")
  };


// ---- Wave 5 Track 3: dual-SVG container-aware layouts ----
// Stacked: section headers at absolute x=72, continuation arrows at x=54,
// so a vertical continuation line can never cross a section title.
// Wide: panoramic sections side by side, headers offset +72 per section.
export const PFD_LAYOUTS = {
  stacked: {
    id: "pfd-svg-stacked", beaconId: "pfd-hover-beacon-stacked", viewBox: "0 0 560 760", w: 560, h: 760,
    boxW: 68, boxH: 44, headerX: 72, arrowX: 54,
    colX: [84, 164, 244, 324, 404, 484],
    rowY: { 0: 52, 1: 100, 2: 188 }, midLane: 144, bottomLane: 218,
    sections: {
      A: { x: 8, y: 8, w: 544, h: 232, title: "A · REFORMER & SYNGAS" },
      B: { x: 8, y: 264, w: 544, h: 232, title: "B · SYNTHESIS LOOP" },
      C: { x: 8, y: 520, w: 544, h: 232, title: "C · REFINING" }
    }
  },
  wide: {
    id: "pfd-svg-wide", beaconId: "pfd-hover-beacon-wide", viewBox: "0 0 1320 390", w: 1320, h: 390,
    boxW: 60, boxH: 44, headerX: 72, arrowX: 24,
    colX: [76, 140, 204, 268, 332, 396],
    rowY: { 0: 76, 1: 132, 2: 264 }, midLane: 198, bottomLane: 340,
    sections: {
      A: { x: 8, y: 8, w: 432, h: 374, title: "A · REFORMER & SYNGAS" },
      B: { x: 448, y: 8, w: 432, h: 374, title: "B · SYNTHESIS LOOP" },
      C: { x: 888, y: 8, w: 424, h: 374, title: "C · REFINING" }
    }
  }
};

// Grid cell (section, column, row) for all 18 primary + 13 auxiliary units.
export const UNIT_GRID = {
  "C-401": { sec: "A", col: 0, row: 1 }, "E-401": { sec: "A", col: 1, row: 1 },
  "R-401": { sec: "A", col: 2, row: 1 }, "R-402": { sec: "A", col: 3, row: 1 },
  "E-402": { sec: "A", col: 4, row: 1 }, "C-402": { sec: "A", col: 3, row: 0 },
  "V-401": { sec: "A", col: 3, row: 2 }, "MX-401": { sec: "A", col: 2, row: 2 },
  "C-403": { sec: "B", col: 0, row: 1 }, "E-405": { sec: "B", col: 1, row: 1 },
  "MX-402": { sec: "B", col: 2, row: 1 }, "E-403A": { sec: "B", col: 3, row: 1 },
  "R-403": { sec: "B", col: 4, row: 1 }, "E-403B": { sec: "B", col: 5, row: 1 },
  "VLV-401": { sec: "B", col: 0, row: 2 }, "C-404": { sec: "B", col: 1, row: 2 },
  "SP-401": { sec: "B", col: 3, row: 2 }, "V-402": { sec: "B", col: 4, row: 2 },
  "E-407": { sec: "B", col: 5, row: 2 },
  "T-401": { sec: "C", col: 0, row: 1 }, "E-408": { sec: "C", col: 1, row: 1 },
  "V-403": { sec: "C", col: 2, row: 1 }, "T-402": { sec: "C", col: 3, row: 1 },
  "E-410": { sec: "C", col: 4, row: 1 }, "V-404": { sec: "C", col: 5, row: 1 },
  "E-409": { sec: "C", col: 0, row: 2 }, "P-401": { sec: "C", col: 1, row: 2 },
  "P-403": { sec: "C", col: 2, row: 2 }, "E-411": { sec: "C", col: 3, row: 2 },
  "P-402": { sec: "C", col: 4, row: 2 }, "E-404": { sec: "C", col: 5, row: 2 }
};

export const UNIT_SHORT = {
  "C-401": "NG Comp.", "E-401": "Preheater", "R-401": "Primary SMR",
  "R-402": "ATR", "E-402": "WHB / Cooler", "C-402": "O2 Comp.",
  "V-401": "Syngas KO", "MX-401": "CO2 Mixer", "C-403": "Syngas Comp.",
  "E-405": "Intercooler", "MX-402": "Loop Mixer", "E-403A": "FEHE Heater",
  "R-403": "Converter", "E-403B": "FEHE Cooler", "VLV-401": "Let-Down",
  "C-404": "Recycle Comp.", "SP-401": "Purge Split", "V-402": "HP Flash",
  "E-407": "Condenser", "T-401": "Topping", "E-408": "Condenser",
  "V-403": "Reflux Drum", "T-402": "Refining", "E-410": "Condenser",
  "V-404": "Reflux Drum", "E-409": "Reboiler", "P-401": "Reflux Pump",
  "P-403": "Bottoms Pump", "E-411": "Reboiler", "P-402": "Reflux Pump",
  "E-404": "Product Cool."
};

// Routing endpoints for all 46 streams (null = battery limit / off-page).
export const STREAM_ENDPOINTS = {
  s01: [null, "C-401"], s02: ["C-401", "E-401"], s03: ["E-401", "R-401"],
  s04: [null, "R-401"], s05: ["E-401", "R-401"], s06: ["R-401", "R-402"],
  s07: [null, "C-402"], s08: ["C-402", "R-402"], s09: ["R-402", "E-402"],
  s10: ["E-402", "V-401"], s11: ["V-401", "MX-401"], s12: ["MX-401", null],
  s13: ["V-401", null], s14: [null, "MX-401"], s15: ["MX-401", "C-403"],
  s16: ["C-403", "E-405"], s17: ["E-405", "MX-402"], s18: ["MX-402", "E-403A"],
  s19: ["E-403A", "R-403"], s20: ["R-403", "E-403B"], s21: ["E-403B", "E-407"],
  s22: ["E-407", "V-402"], s23: ["V-402", "SP-401"], s24: ["V-402", "VLV-401"],
  s25: ["VLV-401", "T-401"], s26: ["SP-401", null], s27: ["SP-401", "C-404"],
  s28: ["C-404", "MX-402"], s29: ["T-401", "E-408"], s30: ["E-408", "V-403"],
  s31: ["V-403", "P-401"], s32: ["V-403", null], s33: ["T-401", "E-409"],
  s34: ["E-409", "T-401"], s35: ["E-409", "T-402"], s36: ["T-402", "E-410"],
  s37: ["E-410", "V-404"], s38: ["V-404", "P-402"], s39: ["V-404", "E-404"],
  s40: ["T-402", "E-411"], s41: ["E-411", "T-402"], s42: ["E-411", "P-403"],
  s43: ["E-404", null], s44: ["P-403", null], s45: ["P-401", "T-401"],
  s46: ["P-402", "T-402"]
};

// Semantic stream aliases used by KPI/plot hover spotlight.
export const SEMANTIC_STREAMS = { purge: "s26", product: "s43", recycle: "s27" };

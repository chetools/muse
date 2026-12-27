// PFD Geometry: Exact 46 streams, 18 primary units, 13 auxiliary glyphs

export const CANVAS = { w: 2480, h: 1575 };
export const SECTION_RECTS = {
    fit:       { x: 0,   y: 0,   w: 2480, h: 1575 },
    reformer:  { x: 240, y: 20,  w: 2140, h: 420 },
    synthesis: { x: 110, y: 445, w: 2330, h: 465 },
    refining:  { x: 380, y: 915, w: 2050, h: 640 }
  };

export const STREAM_GEO = {
    s01: { d: "M40,250 L357,250" }, s02: { d: "M393,250 L663,250" }, s03: { d: "M707,250 L880,250" },
    s04: { d: "M880,55 L880,250" }, s05: { d: "M880,250 L934,250" }, s06: { d: "M1066,250 L1249,250" },
    s07: { d: "M1215,103 L1215,156" }, s08: { d: "M1215,192 L1215,250" }, s09: { d: "M1381,250 L1603,250" },
    s10: { d: "M1647,250 L1818,250" }, s11: { d: "M1818,250 L1890,250" }, s12: { d: "M1980,250 L2222,250" },
    s13: { d: "M1935,290 L1935,410" }, s14: { d: "M2240,80 L2240,232" },
    s15: { d: "M2258,250 L2360,250 M124,690 L227,690", flags: [{ label: "To B: 15", x: 2360, y: 236, color: "#6d28d9" }, { label: "From A: 15", x: 36, y: 676, color: "#6d28d9" }] },
    s16: { d: "M263,690 L483,690" }, s17: { d: "M527,690 L742,690" }, s18: { d: "M778,690 L1028,690" },
    s19: { d: "M1072,690 L1284,690" }, s20: { d: "M1416,690 L1628,690" }, s21: { d: "M1672,690 L1883,690" },
    s22: { d: "M1927,690 L2120,690" }, s23: { d: "M2165,625 L2165,505" }, s24: { d: "M2165,755 L2165,809 L2198,809" },
    s25: { d: "M2262,809 L2295,809 M476,1170 L583,1170", flags: [{ label: "To C: 25", x: 2295, y: 795, color: "#0f766e" }, { label: "From B: 25", x: 388, y: 1156, color: "#0f766e" }] },
    s26: { d: "M2165,505 L2425,505" }, s27: { d: "M2165,505 L778,505" }, s28: { d: "M760,523 L760,672" },
    s29: { d: "M645,1065 L645,990 L818,990" }, s30: { d: "M862,990 L1012,990" }, s31: { d: "M1060,1012 L1060,1106" },
    s32: { d: "M1060,968 L1060,940 L1210,940" }, s33: { d: "M645,1355 L645,1387" },
    s34: { d: "M726,1423 L780,1423 L780,1320 L707,1320" }, s35: { d: "M780,1423 L1180,1423 L1180,1170 L1353,1170" },
    s36: { d: "M1415,1065 L1415,990 L1588,990" }, s37: { d: "M1632,990 L1782,990" }, s38: { d: "M1830,1012 L1830,1106" },
    s39: { d: "M1878,990 L2033,990" }, s40: { d: "M1415,1355 L1415,1387" },
    s41: { d: "M1496,1423 L1550,1423 L1550,1320 L1477,1320" }, s42: { d: "M1496,1423 L1496,1440 L1639,1440" },
    s43: { d: "M2077,990 L2400,990" }, s44: { d: "M1671,1440 L1970,1440" }, s45: { d: "M1044,1122 L707,1122" }, s46: { d: "M1814,1122 L1477,1122" }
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
    { id: "R-403", sec: "B", kind: "reactor-bed",cx: 1350, cy: 690, w: 132, h: 110, label: "Converter", desc: "Cu/ZnO/Al2O3 Boiling-Water Converter. SOL: >270 °C warn, >300 °C sintering." },
    { id: "E-403B",sec: "B", kind: "exchanger",  cx: 1650, cy: 690, label: "FEHE Cooler", desc: "Feed-effluent heat exchanger paired with E-403A." },
    { id: "V-402", sec: "B", kind: "vessel",     cx: 2165, cy: 690, top: 625, bottom: 755, rx: 45, label: "HP Flash", desc: "High-pressure flash separator condensing crude liquid methanol." },
    { id: "SP-401",sec: "B", kind: "splitter",   cx: 2165, cy: 505, label: "Purge Splitter", desc: "Vents purge fraction φ to keep loop inerts <20–24 mol%." },
    { id: "C-404", sec: "B", kind: "compressor", cx: 760, cy: 505, label: "Recycle Comp.", desc: "Centrifugal recycle compressor. API 617 hard limit: Surge Margin >= 10%." },
    { id: "VLV-401",sec:"B", kind: "valve",      cx: 2230, cy: 809, label: "Let-Down", desc: "Pressure let-down valve feeding crude methanol to Section C." },
    { id: "T-401", sec: "C", kind: "column",     cx: 645, cy: 1210, top: 1065, bottom: 1355, rx: 62, label: "T-401 Topping", desc: "Light-ends topping column removing dissolved gases." },
    { id: "T-402", sec: "C", kind: "column",     cx: 1415, cy: 1210, top: 1065, bottom: 1355, rx: 62, label: "T-402 Refining", desc: "60-stage NRTL MESH column. Grade AA >= 99.85 wt% MeOH, <= 0.100 wt% H2O, <= 85% flood." },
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

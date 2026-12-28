// All 20 scenarios, chapters, and physical constraint fences
import { clamp } from "./formatters.js";

export const CONSTRAINTS = {
    hotspot_iow: { kind: "warn", label: "Hot-spot = 270 °C", fn: s => s.T_hotspot - 270 },
    hotspot_sol: { kind: "bad",  label: "Hot-spot = 300 °C", fn: s => s.T_hotspot - 300 },
    inerts_iow:  { kind: "warn", label: "Inerts = 20%",  fn: s => s.y_inerts - 20 },
    inerts_sol:  { kind: "bad",  label: "Inerts = 24%",  fn: s => s.y_inerts - 24 },
    flood_iow:   { kind: "warn", label: "Flood = 80%",   fn: s => s.jet_flood - 80 },
    flood_sol:   { kind: "bad",  label: "Flood = 85%",   fn: s => s.jet_flood - 85 },
    h2o_sol:     { kind: "bad",  label: "H₂O = 0.100 wt%",   fn: s => s.x_H2O_wt - 0.100 },
    surge_iow:   { kind: "warn", label: "Surge = 12%",   fn: s => 12 - s.surge_margin },
    surge_sol:   { kind: "bad",  label: "Surge = 10%",   fn: s => 10 - s.surge_margin },
    flash_sol:   { kind: "bad",  label: "Flash = CW + 5 °C",fn: s => (s.T_CW + 5.0) - s.T_flash },
    flash_iow:   { kind: "warn", label: "Flash = 45 °C",fn: s => s.T_flash - 45.0 },
    coking_sol:  { kind: "bad",  label: "S/C = 2.40",    fn: s => 2.40 - s.S_C },
    margin_zero: { kind: "warn", label: "Operating Margin = $0MM/yr",   fn: s => -s.margin_hr },
    sn_sol:      { kind: "bad",  label: "SN = 2.00",     fn: s => 2.00 - s.SN },
    co2_sol:     { kind: "bad",  label: "CO₂ = 1,050 t/day",fn: s => s.F_CO2 - 1050 },
    co2_750_sol: { kind: "bad",  label: "CO₂ = 750 t/day", fn: s => s.F_CO2 - 750 }
  };

// Verified EO nominal basis (Step 2), scaled to the unified
// 5,000 t/day (~208.3 t/hr) plant basis: eo_core.wasm converged point
// at the nominal Workbench pins (T_R403 = 250.0 degC, purge phi =
// 3.5%, T-402 reflux ratio RR = 1.35, T_flash = 38 degC). Product
// rate, purity, inerts and reactor outlet are kernel outputs; the
// reboiler duty is the worker derivation from the T-402 boilup.
export const EO_NOMINAL_BASIS = {
  product_tpd: 5000,
  Q_reb_MW: 136.3,
  RR: 1.35,
  x_MeOH_wt: 99.822,
  x_H2O_wt: 0.178,
  y_inerts_pct: 3.07,
  T_reactor_out_C: 250.0,
  phi_pct: 3.5,
  T_flash_C: 38.0
};

export const SCENARIOS = [
    // --- 1-VARIABLE (Curated 4-plot coupled sets) ---
    {
      id: "S1-01", tier: 1, dimLabel: "1-Var · 2×2 Coupled Curves",
      title: "The Single-Knob Domino Effect (Reactor Temperature)", shortTitle: "Reactor Temperature Domino",
      varsHint: "<i>T</i><sub>R-403</sub> (220–280 °C)", activeUnits: ["R-403", "E-403B", "V-402", "SP-401", "C-404"],
      activeStreams: ["s18","s19","s20","s21","s22","s23","s24","s26","s27"], zoomView: "synthesis", isSpecSwap: false,
      story: "Raising R-403 steam-drum temperature speeds up reaction rate at first, then hits exothermic equilibrium and copper sintering (270 °C warning, 300 °C limit).",
      flip: "Economic breakpoint: Above ~256-260 °C drum temp (hot spot >270 °C), equilibrium loss and sintering cost $1,000-$2,500/hr. Above 300 °C risks a $0.53M-$0.88M/day outage.",
      xVar: { key: "T_R403", label: "R-403 Drum Temp", unit: "°C", min: 220, max: 280, step: 0.5, base: 250 },
      defaultOutputs: ["margin", "hotspot", "conv", "inerts"],
      deep: [
        { h: "Chemistry & Equilibrium", p: "CO + 2 H<sub>2</sub> ⇌ CH<sub>3</sub>OH (ΔH° = -90.6 kJ/mol). Van 't Hoff lowers <i>K</i><sub>eq</sub> as T rises while Arrhenius accelerates forward rate." },
        { h: "Practitioner Trap", p: "Bumping drum temp near end-of-run hides catalyst aging briefly but accelerates thermal sintering above 270 °C." }
      ]
    },
    {
      id: "S1-02", tier: 1, dimLabel: "1-Var · 2×2 Coupled Curves",
      title: "Why Pinching the Purge Valve Backfires", shortTitle: "Purge Valve Inert Snowball",
      varsHint: "φ purge (1.2–8.0%)", activeUnits: ["SP-401", "V-402", "C-404", "R-403"],
      activeStreams: ["s22","s23","s26","s27","s28","s18","s19","s20"], zoomView: "synthesis", isSpecSwap: false,
      story: "Pinching purge valve SP-401 to save fuel gas traps non-condensable inerts (CH<sub>4</sub>, N<sub>2</sub>, Ar), driving a 1/φ accumulation cliff (>20-24 mol%) that dilutes reactants and chokes R-403.",
      flip: "Operating limits: Below φ = 2.5% crosses 20.3 mol% inerts (amber IOW); below 2.1% breaches 24 mol% (red SOL). Above 5.5% wastes $1,260-$2,100/hr of active syngas.",
      xVar: { key: "phi", label: "SP-401 Purge Fraction φ", unit: "%", min: 1.2, max: 8.0, step: 0.1, base: 3.5 },
      defaultOutputs: ["margin", "inerts", "purgeLoss", "conv"],
      deep: [
        { h: "Hyperbolic Inert Balance", p: "y(inert, loop) = (F(make-up) · y(inert, in)) / (φ · V(flash)): 14.5% at 3.5%, 20.2% at 2.5%, 25.3% at 2.0%." },
        { h: "Cubic Driving-Force Penalty", p: "Diluting reactants imposes a (1 - y(inert))³ penalty on equilibrium driving force while raising C-404 density." }
      ]
    },
    {
      id: "S1-03", tier: 1, dimLabel: "1-Var · 2×2 Coupled Curves",
      title: "Why Chasing 99.99% Purity Destroys Operating Margin", shortTitle: "99.99% Purity Steam Wall",
      varsHint: "x(MeOH, distillate) (99.50–99.99 wt%)", activeUnits: ["T-402", "E-404"],
      activeStreams: ["s35","s36","s37","s38","s39","s40","s41","s43","s46"], zoomView: "refining",
      isSpecSwap: true, swapBadge: "Spec Swap: x(MeOH)",
      swapNote: "Design-Mode Specification Swap: Fixed T-402 overhead purity x(MeOH, distillate) and freed Reflux Ratio R at DOF = 0.",
      story: "IMPCA Grade AA pays the same $361/t at 99.88 wt% or 99.99 wt%. Over-purifying drives E-411 reboiler steam up sharply and pushes T-402 past 85% jet flood for $0/t extra revenue.",
      flip: "Economic breakpoint: Pushing 99.88 -> 99.99 wt% raises E-411 steam cost from $2,505/hr to $3,731/hr (+$1,226/hr, +$10.3M/yr) for $0/t extra revenue and breaches 85% jet flood.",
      xVar: { key: "x_target", label: "Target Purity", unit: "wt%", min: 99.50, max: 99.99, step: 0.01, base: 99.88 },
      mapToPlant: (x) => ({ RR: clamp(0.95 + 0.40 * Math.pow(Math.max(0.01, (x - 99.45) / 0.43), 1.35) + (x > 99.88 ? Math.pow((x - 99.88) / 0.088, 2.1) * 0.95 : 0), 0.95, 3.3) }),
      defaultOutputs: ["steam", "flood", "water", "margin"],
      deep: [
        { h: "NRTL Pinch", p: "Near pure methanol, the NRTL VLE curve pinches against the operating line, making each decade of water removal exponentially costly." },
        { h: "IMPCA Grade AA", p: "≥ 99.85 wt% MeOH and ≤ 0.100 wt% H₂O. Failing either box downgrades the entire tank." }
      ]
    },

    // --- 2-VARIABLE ---
    {
      id: "S2-01", tier: 2, dimLabel: "2-Var · 2×2 Square Contours",
      title: "The Reactor-and-Purge Dance", shortTitle: "Reactor Temp vs. Purge",
      varsHint: "<i>T</i><sub>R-403</sub> × φ purge", activeUnits: ["R-403", "SP-401", "V-402", "C-404"],
      activeStreams: ["s18","s19","s20","s22","s23","s26","s27","s28"], zoomView: "synthesis", isSpecSwap: false,
      story: "Sweep R-403 drum temperature against SP-401 purge fraction to locate the peak-margin zone inside the 270 °C hot-spot warning and 20 mol% inert floor.",
      flip: "Operating limits: Peak margin sits near 250-255 °C and φ = 3.0-4.0%, bounded by 270 °C sintering on the right and 20% inerts below φ = 2.5%.",
      xVar: { key: "T_R403", label: "R-403 Drum Temp (X)", unit: "°C", min: 230, max: 275, step: 0.5, base: 250 },
      yVar: { key: "phi",    label: "SP-401 Purge φ (Y)",  unit: "%",  min: 1.5, max: 7.0, step: 0.1, base: 3.5 },
      defaultOutputs: ["margin", "hotspot", "inerts", "conv"],
      constraints: [CONSTRAINTS.hotspot_iow, CONSTRAINTS.hotspot_sol, CONSTRAINTS.inerts_iow, CONSTRAINTS.inerts_sol],
      fenceFn: s => s.sol.hotspot === "bad" || s.sol.inerts === "bad" ? 2 : (s.sol.hotspot === "warn" || s.sol.inerts === "warn" ? 1 : 0),
      deep: [{ h: "Coupled Balance", p: "Inerts dilute reactant partial pressures while higher partial pressure increases exothermic heat release." }]
    },
    {
      id: "S2-02", tier: 2, dimLabel: "2-Var · 2×2 Square Contours",
      title: "The Distillation Tug-of-War (Reflux vs. Reboiler Duty)", shortTitle: "Reflux vs. Reboiler Duty",
      varsHint: "R (T-402) × reboiler duty (MW)", activeUnits: ["T-402", "E-411"],
      activeStreams: ["s35","s36","s37","s38","s39","s40","s41","s42","s43","s46"], zoomView: "refining", isSpecSwap: false,
      story: "On 60-stage tower T-402, low reflux or boilup misses Grade AA water (0.100 wt%), while excess reflux burns steam and floods trays (>85%).",
      flip: "Economic breakpoint: Safe corridor sits near R = 1.25-1.60, Q_R = 145-165 MW. R > 1.80 burns +$480-$1,226/hr and breaches 85% flood.",
      xVar: { key: "RR",  label: "T-402 Reflux R (X)",    unit: "",   min: 0.90, max: 3.00, step: 0.05, base: 1.35 },
      yVar: { key: "Q_R", label: "Reboiler Duty (Y)", unit: "MW", min: 120,  max: 250,  step: 2,    base: 150 },
      defaultOutputs: ["margin", "water", "steam", "flood"],
      constraints: [CONSTRAINTS.flood_iow, CONSTRAINTS.flood_sol, CONSTRAINTS.h2o_sol],
      fenceFn: s => s.sol.spec === "bad" || s.sol.flood === "bad" ? 2 : (s.sol.flood === "warn" ? 1 : 0),
      deep: [{ h: "Column 2-DOF", p: "Rating Mode fixes (R, reboiler duty); Design Mode swaps to (x(MeOH, distillate), x(MeOH, bottoms)) at DOF = 0." }]
    },
    {
      id: "S2-03", tier: 2, dimLabel: "2-Var · 2×2 Square Contours",
      title: "A Hot Texas July Afternoon (Cooling Water vs. Flash)", shortTitle: "Cooling Water vs. Flash",
      varsHint: "Cooling-water T × Flash T (°C)", activeUnits: ["V-402", "E-407", "SP-401", "R-403"],
      activeStreams: ["s20","s21","s22","s23","s24","s26","s27"], zoomView: "synthesis", isSpecSwap: false,
      story: "When summer cooling water hits 36 °C, V-402 flash temperature rises, doubling methanol vapor lost to purge and recycling methanol back to R-403.",
      flip: "Economic breakpoint: Above T_flash = 45 °C costs ~$1,500/hr+ in purge and conversion loss; lower-right triangle (T_flash < T_CW + 5 °C) is physically impossible without refrigeration.",
      xVar: { key: "T_CW",    label: "Cooling Water Temp (X)",  unit: "°C", min: 22, max: 38, step: 0.5, base: 28 },
      yVar: { key: "T_flash", label: "V-402 Flash Temp (Y)", unit: "°C", min: 30, max: 55, step: 0.5, base: 38 },
      defaultOutputs: ["margin", "purgeLoss", "conv", "inerts"],
      constraints: [CONSTRAINTS.flash_iow, CONSTRAINTS.flash_sol],
      fenceFn: s => s.flash_infeasible ? 2 : (s.T_flash > 45 ? 1 : 0),
      deep: [{ h: "Antoine VLE", p: "Every 5 °C rise in <i>T</i><sub>flash</sub> multiplies methanol vapor pressure by ~1.25–1.30×." }]
    },
    {
      id: "S2-04", tier: 2, dimLabel: "2-Var · 2×2 Square Contours",
      title: "Pushing Pressure vs. Compressor Surge", shortTitle: "Loop Pressure vs. C-404 Surge",
      varsHint: "Loop P (bar) × Recycle ratio", activeUnits: ["C-404", "C-403", "R-403", "MX-402"],
      activeStreams: ["s15","s16","s17","s18","s19","s20","s27","s28"], zoomView: "synthesis", isSpecSwap: false,
      story: "Higher loop pressure lifts Le Chatelier conversion, but lowering recycle ratio to save power drives compressor C-404 below the 10% API 617 surge limit.",
      flip: "Operating limit: R_rec < 2.6-2.8 breaches 10% API 617 surge, triggering anti-surge bypass waste or a $0.53M-$0.88M/day trip.",
      xVar: { key: "P_loop", label: "Loop Pressure (X)", unit: "bar", min: 55,  max: 105, step: 1,   base: 80 },
      yVar: { key: "R_rec",  label: "Recycle Ratio (Y)",  unit: "",    min: 2.0, max: 6.0, step: 0.1, base: 4.0 },
      defaultOutputs: ["margin", "conv", "compMW", "surge"],
      constraints: [CONSTRAINTS.surge_iow, CONSTRAINTS.surge_sol],
      fenceFn: s => s.sol.surge === "bad" ? 2 : (s.sol.surge === "warn" ? 1 : 0),
      deep: [{ h: "Le Chatelier & API 617", p: "Raising <i>P</i><sub>loop</sub> from 60 to 80 bar multiplies P² driving force by 1.78×; C-404 requires ≥10% surge margin." }]
    },
    {
      id: "S2-05", tier: 2, dimLabel: "2-Var · Reverse-DOF Spec Swap",
      title: "Design-Backwards (Specify the Product, Solve the Plant)", shortTitle: "Design-Backwards (methanol product rate)",
      varsHint: "<i>F</i><sub>MeOH</sub> (t/day) × loop pressure (bar)", activeUnits: ["C-401", "R-401", "R-403", "C-404", "T-402", "E-404"],
      activeStreams: ["s01","s05","s15","s19","s20","s24","s35","s43"], zoomView: "fit",
      isSpecSwap: true, swapBadge: "Spec Swap: MeOH product rate",
      swapNote: "Reverse-DOF Specification Swap: Freed natural gas feed (Stream 1) and fixed refined methanol product rate (Stream 43) at DOF = 0.",
      story: "Fix a customer order (2,500-5,500 t/day) and solve backwards for natural-gas feed. The map exposes both the ~5,200 t/day T-402 flood ceiling and the ~2,800-3,100 t/day C-404 surge floor.",
      flip: "Operating limits: >5,200 t/day floods T-402 (>85%); <2,800-3,100 t/day (pressure-dependent) pushes C-404 below 10% API 617 surge.",
      xVar: { key: "F_tpd",  label: "Product Rate (X)",  unit: "t/day", min: 2500, max: 5500, step: 50, base: 5000 },
      yVar: { key: "P_loop", label: "Loop Pressure (Y)", unit: "bar", min: 60,   max: 100,  step: 1,  base: 80 },
      defaultOutputs: ["margin", "flood", "surge", "conv"],
      constraints: [CONSTRAINTS.flood_iow, CONSTRAINTS.flood_sol, CONSTRAINTS.surge_iow, CONSTRAINTS.surge_sol],
      fenceFn: s => s.sol.flood === "bad" || s.sol.surge === "bad" ? 2 : (s.sol.flood === "warn" || s.sol.surge === "warn" ? 1 : 0),
      deep: [{ h: "Reverse-DOF Swap", p: "Maintains 776 - 662 = 114 Fixed specifications by swapping <i>F</i><sub>NG</sub> (Stream 1) for <i>F</i><sub>MeOH</sub> (Stream 43)." }]
    },

    // --- 3-VARIABLE DYNAMIC ---
    {
      id: "S3-01", tier: 3, dimLabel: "3-Var · Dynamic 2×2 Contours",
      title: "Balancing the Synthesis Loop When Syngas Drifts", shortTitle: "Syngas SN Drift",
      varsHint: "Drum T × φ | Slice: SN", activeUnits: ["R-401", "R-402", "R-403", "SP-401", "V-402"],
      activeStreams: ["s06","s09","s15","s18","s19","s20","s23","s26","s27"], zoomView: "synthesis", isSpecSwap: false,
      story: "When syngas Stoichiometric Number (SN) drifts below 2.00, excess CO triggers wax fouling and metal carbonyl poisoning, forcing higher purge and lower drum temperature.",
      flip: "Operating limit: Below SN = 2.00, optimal purge shifts from 3.5-5% to 8-10% to flush excess CO.",
      xVar: { key: "T_R403", label: "R-403 Drum Temp (X)", unit: "°C", min: 237, max: 266, step: 0.5, base: 250.4 },
      yVar: { key: "phi",    label: "Purge Fraction φ (Y)", unit: "%", min: 2.0, max: 14.0, step: 0.2, base: 5.0 },
      zVar: { key: "SN",     label: "Var 3: Syngas SN", unit: "", min: 1.85, max: 2.25, step: 0.01, base: 2.05 },
      defaultOutputs: ["margin", "inerts", "hotspot", "purgeLoss"],
      constraints: [CONSTRAINTS.hotspot_iow, CONSTRAINTS.hotspot_sol, CONSTRAINTS.inerts_iow, CONSTRAINTS.inerts_sol],
      fenceFn: s => s.SN < 2.0 || s.sol.hotspot === "bad" || s.sol.inerts === "bad" ? 2 : (s.sol.hotspot === "warn" || s.sol.inerts === "warn" ? 1 : 0),
      deep: [{ h: "SN Floor", p: "SN = (H₂ - CO<sub>2</sub>)/(CO + CO<sub>2</sub>) ≥ 2.00 prevents wax and Fe/Ni carbonyl poisoning." }]
    },
    {
      id: "S3-02", tier: 3, dimLabel: "3-Var · Dynamic 2×2 Contours",
      title: "Summer Heat Wave on the Refining Tower", shortTitle: "T-402 Summer Heat Wave",
      varsHint: "RR × <i>F</i><sub>MeOH</sub> | Slice: cooling-water T", activeUnits: ["T-402", "T-401", "E-404"],
      activeStreams: ["s25","s35","s36","s37","s38","s39","s40","s41","s43"], zoomView: "refining", isSpecSwap: false,
      story: "At 36 °C Gulf Coast cooling water, T-402 condenser LMTD drops 41%, squeezing the Grade AA, non-flooding operating region into a narrow sliver.",
      flip: "Operating limit: Above T_CW = 32 °C and 82% flood, cutting rate to ~4,500 t/day beats dropping reflux below 1.15 (off-spec water).",
      xVar: { key: "RR",    label: "T-402 Reflux RR (X)", unit: "", min: 1.00, max: 2.00, step: 0.02, base: 1.30 },
      yVar: { key: "F_tpd", label: "Refined Rate (Y)", unit: "t/day", min: 3000, max: 5200, step: 50, base: 5000 },
      zVar: { key: "T_CW",  label: "Var 3: Cooling Water Temp", unit: "°C", min: 18, max: 36, step: 0.5, base: 28 },
      defaultOutputs: ["margin", "flood", "water", "steam"],
      constraints: [CONSTRAINTS.flood_iow, CONSTRAINTS.flood_sol, CONSTRAINTS.h2o_sol],
      fenceFn: s => s.sol.flood === "bad" || s.sol.spec === "bad" ? 2 : (s.sol.flood === "warn" ? 1 : 0),
      deep: [{ h: "Condenser LMTD", p: "Drops from 39.5 °C (20 °C CW) to 23.3 °C (36 °C CW) at 64.7 °C methanol condensation." }]
    },
    {
      id: "S3-03", tier: 3, dimLabel: "3-Var · Dynamic 2×2 Contours",
      title: "Racing the Clock as the Copper Catalyst Ages", shortTitle: "Aging Cu Catalyst",
      varsHint: "Drum T × Loop P | Slice: catalyst activity", activeUnits: ["R-403", "C-404", "C-403"],
      activeStreams: ["s16","s17","s18","s19","s20","s27","s28"], zoomView: "synthesis", isSpecSwap: false,
      story: "As Cu/ZnO/Al<sub>2</sub>O<sub>3</sub> activity halves over four years, raising loop pressure to 85-90 bar beats overheating the bed by ~10:1 in cash flow.",
      flip: "Economic breakpoint: +10 bar loop pressure costs ~$3k-$6.5k/day vs. $40k-$64k/day lost from a 5% rate cut.",
      xVar: { key: "T_R403", label: "R-403 Drum Temp (X)", unit: "°C", min: 230, max: 268, step: 0.5, base: 250.4 },
      yVar: { key: "P_loop", label: "Loop Pressure (Y)",   unit: "bar", min: 55, max: 90, step: 1, base: 75 },
      zVar: { key: "a_cat",  label: "Var 3: Catalyst Activity", unit: "", min: 0.45, max: 1.00, step: 0.01, base: 1.00 },
      defaultOutputs: ["margin", "conv", "hotspot", "compMW"],
      constraints: [CONSTRAINTS.hotspot_iow, CONSTRAINTS.hotspot_sol],
      fenceFn: s => s.sol.hotspot === "bad" ? 2 : (s.sol.hotspot === "warn" ? 1 : 0),
      deep: [{ h: "Sintering Law", p: "d<i>a</i><sub>cat</sub>/dt = -k<sub>d0</sub>·exp(-E<sub>d</sub>/(R·<i>T</i><sub>hotspot</sub>))·<i>a</i><sub>cat</sub>^n accelerates steeply past 270 °C." }]
    },
    {
      id: "S3-04", tier: 3, dimLabel: "3-Var · Dynamic 2×2 Contours",
      title: "Reformer Tug-of-War: Cheap US vs. Global Gas", shortTitle: "Reformer S/C × O₂/CH₄",
      varsHint: "Reformer S/C × ATR O₂/CH₄ | Slice: gas price", activeUnits: ["R-401", "R-402", "E-402", "E-401"],
      activeStreams: ["s01","s02","s03","s04","s05","s06","s07","s08","s09","s10"], zoomView: "reformer", isSpecSwap: false,
      story: "At $3.53/MMBtu USGC gas, a generous steam-to-carbon ratio is affordable. At $12.00/MMBtu LNG, every 1.0 MMBtu/t of efficiency is worth $60,000/day.",
      flip: "Economic breakpoint: Above ~$11.65/MMBtu gas, a 31 MMBtu/t plant loses cash on gas alone. Never cut S/C below 2.40 (coking).",
      xVar: { key: "S_C",    label: "Reformer Steam/Carbon S/C (X)", unit: "", min: 2.20, max: 3.60, step: 0.04, base: 2.80 },
      yVar: { key: "O2_CH4", label: "ATR O₂/CH₄ Ratio (Y)",     unit: "", min: 0.45, max: 0.68, step: 0.01, base: 0.56 },
      zVar: { key: "P_NG",   label: "Var 3: Natural Gas Price", unit: "$/MMBtu", min: 2.20, max: 12.00, step: 0.10, base: 3.53 },
      defaultOutputs: ["margin", "conv", "hotspot", "purgeLoss"],
      constraints: [CONSTRAINTS.coking_sol, CONSTRAINTS.margin_zero],
      fenceFn: s => s.sol.coking === "bad" ? 2 : (s.margin_hr < 0 ? 1 : 0),
      deep: [{ h: "Boudouard Coking", p: "Below S/C = 2.40, 2CO ⇌ C(s) + CO<sub>2</sub> deposits carbon on SMR tubes." }]
    },
    {
      id: "S3-05", tier: 3, dimLabel: "3-Var · Dynamic 2×2 Contours",
      title: "Pushing Operating Margin vs. Compressor Surge in a Slump", shortTitle: "Market Slump vs. Surge",
      varsHint: "Loop P × Recycle ratio | Slice: MeOH price", activeUnits: ["C-404", "C-403", "R-403"],
      activeStreams: ["s16","s17","s18","s19","s20","s27","s28"], zoomView: "synthesis", isSpecSwap: false,
      story: "In a $450/t boom, extra compressor MW pays back quickly. At $250/t, trimming recycle power pushes C-404 down to its 10% API 617 surge floor.",
      flip: "Economic breakpoint: Below ~$280/t netback, cutting recycle power beats chasing marginal conversion down to C-404's 10% surge floor.",
      xVar: { key: "P_loop", label: "Loop Pressure (X)", unit: "bar", min: 55,  max: 90,  step: 1,   base: 75 },
      yVar: { key: "R_rec",  label: "Recycle Ratio (Y)",  unit: "",    min: 2.0, max: 5.5, step: 0.1, base: 3.8 },
      zVar: { key: "P_MeOH", label: "Var 3: Methanol Netback",  unit: "$/t", min: 250, max: 450, step: 5,   base: 361 },
      defaultOutputs: ["margin", "surge", "compMW", "conv"],
      constraints: [CONSTRAINTS.surge_iow, CONSTRAINTS.surge_sol],
      fenceFn: s => s.sol.surge === "bad" ? 2 : (s.sol.surge === "warn" ? 1 : 0),
      deep: [{ h: "API 617 Surge", p: "Anti-surge bypass opens at SM = 10%, burning shaft power with zero forward product gain." }]
    },

    // --- 4-VARIABLE ---
    {
      id: "S4-01", tier: 4, dimLabel: "4-Var · 1×3 Regime Contours",
      title: "When Carbon Credits Turn Imported CO₂ Into Operating Margin", shortTitle: "Carbon Credits × CO₂ Inj.",
      varsHint: "CO₂ price regimes × CO₂ injection × φ | Loop P", activeUnits: ["MX-401", "R-403", "SP-401", "T-402"],
      activeStreams: ["s14","s15","s18","s19","s20","s26","s35","s43"], zoomView: "fit", isSpecSwap: false,
      story: "At $0/t CO<sub>2</sub>, imported CO<sub>2</sub> adds H<sub>2</sub> demand and T-402 water load. At $85/t CO<sub>2</sub> (U.S. 45Q), a profitable operating region opens between 700 and 1,050 t/day CO<sub>2</sub>.",
      flip: "Economic breakpoint: Above $42-$55/t CO<sub>2</sub>, credits outweigh extra H<sub>2</sub> and T-402 steam, up to the 1,050 t/day CO<sub>2</sub> and 85% jet-flood limits.",
      xVar: { key: "F_CO2",  label: "CO₂ Injection (X)", unit: "t/day", min: 0, max: 1200, step: 25, base: 400 },
      yVar: { key: "phi",    label: "Purge Fraction φ (Y)",    unit: "%",   min: 2.0, max: 14.0, step: 0.2, base: 5.0 },
      zVar: { key: "P_loop", label: "Var 3: Loop Pressure",    unit: "bar", min: 55, max: 90, step: 1, base: 75 },
      var4: { key: "P_CO2",  label: "Var 4 (Cols): Carbon Credit", unit: "$/t", min: 0, max: 120, step: 5, stops: [0, 50, 85], fmtStop: v => `$${Math.round(v)}/t` },
      defaultOutputs: ["margin"],
      constraints: [CONSTRAINTS.inerts_iow, CONSTRAINTS.flood_sol, CONSTRAINTS.co2_sol],
      fenceFn: s => s.sol.flood === "bad" || s.F_CO2 > 1050 ? 2 : (s.sol.inerts === "warn" || s.sol.flood === "warn" ? 1 : 0),
      deep: [{ h: "CO<sub>2</sub> Water Load", p: "1.374 t CO<sub>2</sub>/t MeOH generates 0.562 t H₂O/t MeOH that T-402 must separate." }]
    },
    {
      id: "S4-02", tier: 4, dimLabel: "4-Var · 1×3 Regime Contours",
      title: "Timing the Catalyst Turnaround Across Four Years", shortTitle: "SOR / MOR / EOR Turnaround",
      varsHint: "Catalyst-age regimes × Drum T × φ | Loop P", activeUnits: ["R-403", "SP-401", "C-404"],
      activeStreams: ["s18","s19","s20","s23","s26","s27","s28"], zoomView: "synthesis", isSpecSwap: false,
      story: "Compare depleted EOR, mid-run MOR, and fresh SOR catalyst side by side as the safe margin region shrinks against the 270/300 °C hot-spot limits.",
      flip: "Economic breakpoint: A 14-day turnaround costs $7.4M-$12.3M. Once EOR forces a 10% rate cut, lost margin equals that turnaround cost every 80-130 days.",
      xVar: { key: "T_R403", label: "R-403 Drum Temp (X)", unit: "°C", min: 237, max: 266, step: 0.5, base: 250.4 },
      yVar: { key: "phi",    label: "Purge Fraction φ (Y)", unit: "%", min: 2.0, max: 14.0, step: 0.2, base: 5.0 },
      zVar: { key: "P_loop", label: "Var 3: Loop Pressure", unit: "bar", min: 55, max: 90, step: 1, base: 75 },
      var4: { key: "a_cat",  label: "Var 4 (Cols): Catalyst Activity", unit: "", min: 0.40, max: 1.00, step: 0.02, stops: [0.45, 0.72, 1.00], fmtStop: v => `a=${v.toFixed(2)}` },
      defaultOutputs: ["margin"],
      constraints: [CONSTRAINTS.hotspot_iow, CONSTRAINTS.hotspot_sol, CONSTRAINTS.inerts_iow, CONSTRAINTS.inerts_sol],
      fenceFn: s => s.sol.hotspot === "bad" || s.sol.inerts === "bad" ? 2 : (s.sol.hotspot === "warn" || s.sol.inerts === "warn" ? 1 : 0),
      deep: [{ h: "Pressure vs. Temp", p: "+10 bar <i>P</i><sub>loop</sub> restores driving force without exponential thermal sintering." }]
    },
    {
      id: "S4-03", tier: 4, dimLabel: "4-Var · 1×3 Regime Contours",
      title: "Plant-Wide Utility Chess: Power, Steam, and Purge", shortTitle: "Utility Chess (Power & Steam)",
      varsHint: "Steam-price regimes × RR × Loop P | φ", activeUnits: ["T-402", "C-404", "SP-401", "R-403"],
      activeStreams: ["s18","s20","s26","s27","s28","s35","s36","s41","s43"], zoomView: "fit", isSpecSwap: false,
      story: "Low utility prices tolerate extra reflux and pressure margin. When steam and grid power spike, optimal operation shifts left against the tight reflux spec.",
      flip: "Economic breakpoint: Cutting RR from 1.60 to 1.20 saves $9.6k/day at $10/t steam vs. $36.5k/day at $38/t steam.",
      xVar: { key: "RR",     label: "T-402 Reflux RR (X)", unit: "", min: 1.00, max: 2.00, step: 0.02, base: 1.30 },
      yVar: { key: "P_loop", label: "Loop Pressure (Y)",   unit: "bar", min: 55, max: 90, step: 1, base: 75 },
      zVar: { key: "phi",    label: "Var 3: Purge Fraction φ", unit: "%", min: 2.0, max: 14.0, step: 0.2, base: 5.0 },
      var4: { key: "steamP", label: "Var 4 (Cols): Steam Price", unit: "$/t", min: 8, max: 45, step: 1, stops: [10, 18, 38], fmtStop: v => `$${Math.round(v)}/t`, extraPatch: v => ({ elecP: 0.035 + (v - 10) * 0.0037 }) },
      defaultOutputs: ["margin"],
      constraints: [CONSTRAINTS.flood_iow, CONSTRAINTS.flood_sol, CONSTRAINTS.h2o_sol, CONSTRAINTS.surge_sol],
      fenceFn: s => s.sol.spec === "bad" || s.sol.flood === "bad" || s.sol.surge === "bad" ? 2 : (s.sol.flood === "warn" ? 1 : 0),
      deep: [{ h: "Plant-Wide Objective", p: "Balances T-402 steam, C-404 power, and SP-401 purge fuel credit simultaneously." }]
    },

    // --- 5-VARIABLE ---
    {
      id: "S5-01", tier: 5, dimLabel: "5-Var · 3×3 Square Matrix",
      title: "Build Cheap or Build Smart? (CAPEX vs. Gas Price)", shortTitle: "CAPEX vs. NG Price ($7.06 Flip)",
      varsHint: "NG$ Cols × CAPEX Rows | Slice: SN", activeUnits: ["E-402", "E-403B", "R-401", "R-403", "SP-401"],
      activeStreams: ["s01","s05","s09","s18","s19","s20","s26","s43"], zoomView: "fit", isSpecSwap: false,
      story: "At $3.53/MMBtu gas, a +$120M heat-integration upgrade has an 8.0 yr payback. At $12.00/MMBtu LNG, payback drops to 2.35 yr.",
      flip: "Economic breakpoint: +$120M heat integration clears a ≤ 4.0 yr simple payback only when NG ≥ $7.06/MMBtu.",
      xVar: { key: "T_R403", label: "R-403 Drum Temp (X)", unit: "°C", min: 242, max: 270, step: 0.5, base: 256 },
      yVar: { key: "phi",    label: "Purge Fraction φ (Y)", unit: "%", min: 2.0, max: 15.0, step: 0.2, base: 5.0 },
      zVar: { key: "SN",     label: "Var 3: Syngas SN", unit: "", min: 1.90, max: 2.35, step: 0.01, base: 2.05 },
      var4: { key: "P_NG",        label: "Var 4 (Cols): NG Price",    unit: "$/MMBtu", min: 1.50, max: 14.00, step: 0.25, stops: [2.20, 3.53, 12.00], fmtStop: v => `$${v.toFixed(2)}`, extraPatch: () => ({ includeNonGas: true }) },
      var5: { key: "capexPerTpy", label: "Var 5 (Rows): CAPEX Tier",  unit: "$/t/yr capacity",   min: 600,  max: 900,   step: 10,   stops: [650, 765, 835],     fmtStop: v => `$${Math.round(v)}/t/yr`, extraPatch: () => ({ includeNonGas: true }) },
      defaultOutputs: ["margin"],
      constraints: [CONSTRAINTS.hotspot_iow, CONSTRAINTS.hotspot_sol, CONSTRAINTS.inerts_iow],
      fenceFn: s => s.SN < 2.0 || s.sol.hotspot === "bad" ? 2 : (s.sol.hotspot === "warn" || s.sol.inerts === "warn" ? 1 : 0),
      deep: [{ h: "$7.06/MMBtu Flip", p: "τ<sub>inc</sub> = $120M / (4.249M MMBtu/yr × <i>P</i><sub>NG</sub>) ≤ 4.0 yr  ⟺  <i>P</i><sub>NG</sub> ≥ $7.06/MMBtu." }]
    },
    {
      id: "S5-02", tier: 5, dimLabel: "5-Var · 3×3 Square Matrix",
      title: "Pay the Carbon Fee or Capture the CO₂?", shortTitle: "CCS Capture vs. Carbon Price",
      varsHint: "CO₂ price cols × CCS rows | Slice: CO₂ injection", activeUnits: ["R-401", "R-402", "MX-401", "R-403", "SP-401"],
      activeStreams: ["s06","s09","s14","s15","s18","s20","s26"], zoomView: "fit", isSpecSwap: false,
      story: "At $0/t CO<sub>2</sub>, CCS adds cost with zero return. At $90/t CO<sub>2</sub> (EU ETS), Full ATR Blue CCS beats unabated operation by $7,129/hr (6.35 yr payback).",
      flip: "Decision thresholds: Operating breakeven is $31-$43/t CO<sub>2</sub>; a 4.0 yr greenfield CAPEX payback needs $125-$140/t CO<sub>2</sub>.",
      xVar: { key: "P_loop", label: "Loop Pressure (X)", unit: "bar", min: 50, max: 80, step: 1, base: 70 },
      yVar: { key: "phi",    label: "Purge Fraction φ (Y)", unit: "%", min: 3.0, max: 14.0, step: 0.2, base: 5.0 },
      zVar: { key: "F_CO2",  label: "Var 3: CO₂ Make-Up", unit: "t/day", min: 0, max: 900, step: 25, base: 150 },
      var4: { key: "P_CO2",      label: "Var 4 (Cols): Carbon Fee",    unit: "$/t CO₂", min: 0, max: 140, step: 5, stops: [0, 50, 90], fmtStop: v => `$${Math.round(v)}/t`, extraPatch: () => ({ includeNonGas: true, isCarbonPenalty: true }) },
      var5: { key: "ccsCapFrac", label: "Var 5 (Rows): CCS Capture",   unit: "t/t",    min: 0, max: 0.60, step: 0.02, stops: [0.00, 0.28, 0.58], fmtStop: v => `${v.toFixed(2)} t/t`, extraPatch: () => ({ includeNonGas: true, isCarbonPenalty: true }) },
      defaultOutputs: ["margin"],
      constraints: [CONSTRAINTS.inerts_iow, CONSTRAINTS.inerts_sol],
      fenceFn: s => s.F_CO2 > 750 || s.sol.inerts === "bad" ? 2 : (s.sol.inerts === "warn" ? 1 : 0),
      deep: [{ h: "45Q vs. EU ETS", p: "EU ETS charges per tonne emitted; US 45Q ($85/tCO<sub>2</sub>) pays per tonne captured." }]
    },
    {
      id: "S5-03", tier: 5, dimLabel: "5-Var · 3×3 Square Matrix",
      title: "Buy Breathing Room or Ride the Edge?", shortTitle: "Equipment Margin vs. Catalyst Age",
      varsHint: "Catalyst activity cols × Margin % rows | Loop P", activeUnits: ["R-403", "C-404", "SP-401"],
      activeStreams: ["s18","s19","s20","s23","s26","s27","s28"], zoomView: "synthesis", isSpecSwap: false,
      story: "A +0% Tight plant looks cheap on Day 1, then loses its safe operating window by Year 4 EOR between 300 °C sintering and 10% compressor surge.",
      flip: "Economic breakpoint: At $0.53M-$0.88M/day outage loss, +10% Standard margin pays back in 45-75 avoided outage days.",
      xVar: { key: "T_R403", label: "R-403 Drum Temp (X)", unit: "°C", min: 247, max: 271, step: 0.5, base: 254 },
      yVar: { key: "phi",    label: "Purge Fraction φ (Y)", unit: "%", min: 2.0, max: 15.0, step: 0.2, base: 5.0 },
      zVar: { key: "P_loop", label: "Var 3: Loop Pressure", unit: "bar", min: 55, max: 85, step: 1, base: 70 },
      var4: { key: "a_cat",     label: "Var 4 (Cols): Catalyst Activity", unit: "",  min: 0.40, max: 1.00, step: 0.02, stops: [0.48, 0.72, 1.00], fmtStop: v => `a=${v.toFixed(2)}`, extraPatch: () => ({ includeNonGas: true }) },
      var5: { key: "marginPct", label: "Var 5 (Rows): Equip. Margin",     unit: "%", min: 0,    max: 30,   step: 1,    stops: [0, 10, 25],        fmtStop: v => `+${Math.round(v)}%`, extraPatch: () => ({ includeNonGas: true }) },
      defaultOutputs: ["margin"],
      constraints: [CONSTRAINTS.hotspot_iow, CONSTRAINTS.hotspot_sol, CONSTRAINTS.surge_sol],
      fenceFn: s => s.sol.hotspot === "bad" || s.sol.surge === "bad" ? 2 : (s.sol.hotspot === "warn" || s.sol.surge === "warn" ? 1 : 0),
      deep: [{ h: "Active-Set Swap", p: "In Tight EOR, fixing <i>T</i><sub>hot</sub> = 270 °C and freeing <i>F</i><sub>MeOH</sub> computes maximum safe derated throughput." }]
    },
    {
      id: "S5-04", tier: 5, dimLabel: "5-Var · 3×3 Solvability Matrix",
      title: "Why You Cannot Fix Two Neighboring Trays at Once", shortTitle: "T-402 Dulmage-Mendelsohn EO",
      varsHint: "Column P cols × Feed H₂O rows | Mode A/B/C", activeUnits: ["T-402", "T-401", "E-404"],
      activeStreams: ["s35","s36","s37","s38","s39","s40","s41","s42","s43","s46"], zoomView: "refining",
      isSpecSwap: true, swapBadge: "Spec Swap: T-402 Trays",
      swapNote: "Column specification swap: toggle Mode A (well-posed), Mode B (single tray temperature Tₖ), or Mode C (adjacent trays Tₖ, Tₖ₊₁ → Dulmage–Mendelsohn structural conflict).",
      story: "Fixing two adjacent tray temperatures in T-402 creates a Dulmage-Mendelsohn structural conflict (|M<sup>+</sup>| > 0) that no initial guess can solve.",
      flip: "Solvability boundary: 1.5 bar is optimal (~71% flood, log<sub>10</sub> κ ≈ 3.4). Mode B on top trays spikes κ > 10<sup>7</sup>; Mode C is structurally singular (det(J) ≡ 0).",
      xVar: { key: "tray_k", label: "Specified Tray k (X)", unit: "stg", min: 1, max: 60, step: 1, base: 42 },
      yVar: { key: "DF",     label: "Distillate/Feed D/F (Y)", unit: "", min: 0.70, max: 0.86, step: 0.01, base: 0.80 },
      var4: { key: "P_col",     label: "Var 4 (Cols): Column Pressure", unit: "bar", min: 1.0, max: 2.5, step: 0.1, stops: [1.1, 1.5, 2.2], fmtStop: v => `${v.toFixed(1)} bar` },
      var5: { key: "feedWater", label: "Var 5 (Rows): Feed Water",      unit: "wt%", min: 14,  max: 28,  step: 1,   stops: [18, 22, 25],    fmtStop: v => `${Math.round(v)}% H₂O` },
      isSolvability: true,
      modes: [
        { id: "A", label: "Mode A: Well-Posed" },
        { id: "B", label: "Mode B: Ill-Cond (tray k)" },
        { id: "C", label: "Mode C: CONFLICT (trays k, k+1)" }
      ],
      defaultOutputs: ["flood"],
      deep: [{ h: "Dulmage-Mendelsohn", p: "Fixing adjacent trays yields |M+| > 0 → det(J) = 0 identically regardless of initial guess." }]
    }
  ];


export const CHAPTERS = [
    { tier: 1, num: 'Ch. 1', title: 'Single-Knob Dominoes', sub: '3 cases · 1D coupled curves' },
    { tier: 2, num: 'Ch. 2', title: 'Two-Knob Trade-Offs', sub: '5 cases · 2D contours & spec swaps' },
    { tier: 3, num: 'Ch. 3', title: 'Moving Targets & Slices', sub: '5 cases · Aging, markets & heat waves' },
    { tier: 4, num: 'Ch. 4', title: 'Regime Shifts', sub: '3 cases · Credits, turnarounds & utilities' },
    { tier: 5, num: 'Ch. 5', title: 'Boardroom & Solvability', sub: '4 cases · CAPEX, CCS & EO matrices' }
  ];

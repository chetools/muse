// Compiled from the module glossary tables by eo_stage_gate.py --stage 1.
// Edit the Markdown sources, then rerun the gate.
export const GLOSSARY = {
 "BLT decomposition": {
  "definition": "Block lower triangular ordering of equations into sequentially solvable blocks",
  "location": "Solver internal ordering for this plant",
  "modules": [
   "module1"
  ],
  "significance": "Localizes failures and exposes the genuinely simultaneous core"
 },
 "Carbon lost to purge": {
  "definition": "Carbon in purge gas as carbon monoxide, carbon dioxide, methane, and methanol",
  "location": "Purge stream s26",
  "modules": [
   "module3"
  ],
  "significance": "Base value 20.54% of feed carbon sets the Module 4 carbon cost"
 },
 "Disturbance rejection": {
  "definition": "Control action that offsets an external feed or load change",
  "location": "Purge splitter and feed measurement",
  "modules": [
   "module3"
  ],
  "significance": "Purge action lowers loop inert fraction at a carbon-loss cost"
 },
 "IMPCA Grade AA": {
  "definition": "Commercial methanol specification with water ceiling 0.100 wt%",
  "location": "Distillate s43 sales boundary, $380/t",
  "modules": [
   "module2"
  ],
  "significance": "Price step boundary at 0.99822 mol/mol binary basis"
 },
 "MESH": {
  "definition": "Stage equations for material balance, equilibrium, summation, and enthalpy",
  "location": "Refining column T-402, 60 stages",
  "modules": [
   "module3",
   "module4"
  ],
  "significance": "Couples stage composition, temperature, liquid flow, and vapor flow"
 },
 "McCabe-Thiele": {
  "definition": "Graphical stage stepping between equilibrium curve and operating lines at constant molar overflow",
  "location": "T-402 rectifying and stripping sections",
  "modules": [
   "module2"
  ],
  "significance": "Predicts pinch compression near pure methanol"
 },
 "Murphree efficiency": {
  "definition": "Actual vapor composition change on a stage divided by the equilibrium change",
  "location": "Refining column T-402 stages",
  "modules": [
   "module3",
   "module4"
  ],
  "significance": "Calibrated value 0.79308685 reproduces base distillate purity"
 },
 "Murphree tray efficiency": {
  "definition": "Actual tray composition change divided by the equilibrium composition change",
  "location": "Every T-402 stage, calibrated value 0.79308685",
  "modules": [
   "module1",
   "module2"
  ],
  "significance": "Lower efficiency steepens the reflux cost of purity"
 },
 "NRTL": {
  "definition": "Activity-coefficient model for non-ideal liquid mixtures",
  "location": "Refining column T-402 liquid phase",
  "modules": [
   "module3",
   "module4"
  ],
  "significance": "Sets methanol-water vapor-liquid equilibrium on each stage"
 },
 "NRTL MESH": {
  "definition": "Tray material, equilibrium, summation, and enthalpy equations with NRTL activity coefficients",
  "location": "Refining column T-402, 60 stages, feed stage 40",
  "modules": [
   "module1",
   "module2"
  ],
  "significance": "Tray-level purity, profile, and duty answers for refining"
 },
 "Overall carbon yield": {
  "definition": "Product methanol carbon divided by feed carbon",
  "location": "Plant boundary, <span class=\"math\">Y<sub><span class=\"chem\">C</span></sub></span>",
  "modules": [
   "module3"
  ],
  "significance": "Base value 69.09% measures carbon recovery after all losses"
 },
 "Single-pass conversion": {
  "definition": "Carbon oxides consumed in one converter pass over carbon oxides entering",
  "location": "Converter R-403, streams s19 and s20",
  "modules": [
   "module3"
  ],
  "significance": "Base value 11.92% explains the need for large recycle"
 },
 "adjoint elasticity": {
  "definition": "Span-normalized sensitivity of a target to a candidate input from one transposed solve",
  "location": "Ranked across all 114 pinned inputs per target",
  "modules": [
   "module1",
   "module2",
   "module3",
   "module4"
  ],
  "significance": "Screens every lever at once before any swap is attempted"
 },
 "boilup": {
  "definition": "Vapor generated in the reboiler and returned to the column base",
  "location": "T-402 stage 60, stream s41",
  "modules": [
   "module2",
   "module4"
  ],
  "significance": "Proportional driver of reboiler duty"
 },
 "carbon price": {
  "definition": "Charge per ton of carbon dioxide emitted",
  "location": "Purge plus light-ends carbon boundary",
  "modules": [
   "module4"
  ],
  "significance": "Raises yield value and favors low purge"
 },
 "degrees of freedom": {
  "definition": "Independent values requiring specification before the remaining values follow from the equations",
  "location": "Whole plant: 776 variables minus 662 equations gives 114",
  "modules": [
   "module1"
  ],
  "significance": "Zero degrees of freedom marks an exactly specified, solvable plant"
 },
 "equation-oriented": {
  "definition": "Simultaneous solution of all model equations as one system, without a fixed unit calculation order",
  "location": "All 46 streams and 60 T-402 stages in one solve",
  "modules": [
   "module1"
  ],
  "significance": "Specification exchange needs no tear-stream iteration order"
 },
 "exclusion zone": {
  "definition": "Operating region barred by an equipment or safety limit",
  "location": "Installed-equipment boundary, absent from the model",
  "modules": [
   "module3"
  ],
  "significance": "No verified zone exists in the model grid"
 },
 "flooding": {
  "definition": "Hydraulic limit where rising vapor prevents liquid downflow and separation collapses",
  "location": "T-402 trays; no rating in the model, illustrative vapor ceiling 5,300 kmol/h",
  "modules": [
   "module2"
  ],
  "significance": "Ultra-pure grade reaches 95.3% of the illustrative ceiling"
 },
 "heat integration": {
  "definition": "Recovery of process heat into steam or feed preheat",
  "location": "Waste-heat boiler and converter steam system",
  "modules": [
   "module4"
  ],
  "significance": "Excluded from gross <span class=\"math\">E<sub><span class=\"chem\">spec</span></sub></span>; net import sits lower at integrated sites"
 },
 "inert accumulation": {
  "definition": "Buildup of methane and nitrogen in a recycle loop",
  "location": "Synthesis loop, streams s18 to s28",
  "modules": [
   "module4"
  ],
  "significance": "Raises circulation and recycle compression at low purge"
 },
 "inert drift": {
  "definition": "Slow rise in non-reacting nitrogen fraction in pipeline natural gas",
  "location": "Stream s01, natural-gas feed",
  "modules": [
   "module3"
  ],
  "significance": "Raises loop inert fraction and lowers hydrogen partial pressure"
 },
 "input-output level": {
  "definition": "Unit representation by stream balances and a separation specification, without internals",
  "location": "Topping column T-401",
  "modules": [
   "module1"
  ],
  "significance": "Stream-level answers only; no tray profile exists for T-401"
 },
 "iso-margin line": {
  "definition": "Line of equal margin on the frontier plane",
  "location": "Slope set by utility price over yield value",
  "modules": [
   "module4"
  ],
  "significance": "Tangency with the frontier marks the optimum"
 },
 "iso-purity operating window": {
  "definition": "Feed, load, and purge combinations holding product purity at the pinned value",
  "location": "Product stream s43 boundary",
  "modules": [
   "module3"
  ],
  "significance": "Separates material-balance feasibility from equipment feasibility"
 },
 "iso-spec Pareto frontier": {
  "definition": "Converged points at one product specification, with yield gains available only through higher specific energy",
  "location": "Whole plant at pinned s43 purity",
  "modules": [
   "module4"
  ],
  "significance": "Defines the feasible trade-off set that prices select from"
 },
 "light ends": {
  "definition": "Volatile overhead stream from topping",
  "location": "T-401 overhead to fuel, stream s32",
  "modules": [
   "module4"
  ],
  "significance": "Carries 262.11 kmol/h of carbon at the base point"
 },
 "partial pressure": {
  "definition": "Component mole fraction multiplied by total pressure",
  "location": "Converter feed stream s19 at <span class=\"math\">7,300 <span class=\"chem\">kPa</span></span>",
  "modules": [
   "module3"
  ],
  "significance": "Hydrogen partial pressure drives synthesis rate and equilibrium approach"
 },
 "pin": {
  "definition": "A variable fixed at a chosen value, counting against the specification budget",
  "location": "114 pinned inputs at the base case",
  "modules": [
   "module1"
  ],
  "significance": "Pins state the operating question the solve answers"
 },
 "pin-and-swap": {
  "definition": "Pinning a calculated variable while releasing one pinned input to be calculated",
  "location": "Example: purity pinned in s43, T-402 reflux released",
  "modules": [
   "module1"
  ],
  "significance": "Specification changes at constant zero degrees of freedom"
 },
 "purity wall": {
  "definition": "Nonlinear reflux and duty climb for the final tenths of a percent of purity",
  "location": "T-402 across 0.9950 to 0.9995 mol/mol",
  "modules": [
   "module2"
  ],
  "significance": "Marginal reflux cost grows by factor near 3.8"
 },
 "rectifying pinch zone": {
  "definition": "Column region where equilibrium and operating lines nearly touch, so stages separate very little",
  "location": "T-402 stages 1 to 10, near 349.35 K",
  "modules": [
   "module2"
  ],
  "significance": "Forces reflux growth at high purity"
 },
 "recycle-to-fresh-feed ratio": {
  "definition": "Recycle gas flow divided by conditioned fresh syngas flow",
  "location": "Synthesis loop, streams s27 and s17",
  "modules": [
   "module3"
  ],
  "significance": "Base value 8.65 shows circulation scale relative to fresh feed"
 },
 "sequential-modular": {
  "definition": "Unit-by-unit solution in flowsheet order with recycle tear streams iterated to closure",
  "location": "Conventional flowsheet calculation route",
  "modules": [
   "module1"
  ],
  "significance": "Calculation order fixes most specifications inside unit blocks"
 },
 "span-normalized": {
  "definition": "Scaled by practical lever span and target scale",
  "location": "Elasticity definition in Module 4",
  "modules": [
   "module4"
  ],
  "significance": "Compares unlike units on one ranking"
 },
 "steam-to-carbon ratio": {
  "definition": "Moles of reformer steam per mole of feed carbon",
  "location": "R-401 feed, base value 0.703",
  "modules": [
   "module4"
  ],
  "significance": "Strongest unit lever on product rate"
 },
 "stripping section": {
  "definition": "Column section below the feed stage, where rising vapor strips methanol from descending liquid",
  "location": "T-402 stages 41 to 60",
  "modules": [
   "module2"
  ],
  "significance": "Sets bottoms methanol loss"
 },
 "structural analysis": {
  "definition": "Matching equations to variables and decomposing the system into solvable blocks",
  "location": "203 blocks, largest block 250 coupled variables",
  "modules": [
   "module1"
  ],
  "significance": "Separates admissible swaps from structurally impossible swaps"
 },
 "tangent condition": {
  "definition": "Slope balance where marginal yield value equals utility price",
  "location": "(<span class=\"math\">E<sub><span class=\"chem\">spec</span></sub></span>, <span class=\"math\">Y<sub><span class=\"chem\">C</span></sub></span>) plane, Eq. (2)",
  "modules": [
   "module4"
  ],
  "significance": "Locates the profit-maximizing purge setting"
 },
 "topping column": {
  "definition": "First distillation column removing light ends and dissolved gases from crude methanol",
  "location": "T-401, input-output model boundary",
  "modules": [
   "module2"
  ],
  "significance": "Delivers topped crude at 0.997618 mol/mol to T-402"
 },
 "turndown": {
  "definition": "Deliberate operation below nominal design throughput",
  "location": "Whole plant, load factor <span class=\"math\">\u03c6<sub><span class=\"chem\">load</span></sub></span>",
  "modules": [
   "module3"
  ],
  "significance": "Scales flows in the model; physical minimum-flow limits sit outside the model"
 },
 "wash water": {
  "definition": "Clean water added to crude feed to absorb soluble impurities and set column water balance",
  "location": "T-402 feed, 103.01 kmol/h nominal",
  "modules": [
   "module2"
  ],
  "significance": "Sets bottoms water rate and stripping load"
 }
};

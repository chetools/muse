// Scrollable textbook glossary popovers for the methanol
// equation-oriented (EO) simulator.
//
// One portal element lives on document.body at z-index 360, above
// the top bar, the modal backdrop, the coach spotlight, and every
// scrollable panel, so a long entry never clips inside a chart,
// table, or drawer. The portal itself scrolls: move the pointer
// from a term into the popover and it stays open while you read
// and scroll. It closes after a short grace delay when the
// pointer leaves both term and popover, on Escape, on an outside
// click, or on its close button. Escape returns focus to the
// term that opened it.
//
// Wiring for later waves, in order of preference:
//   1. Put data-glossary="Term name" (or data-gloss-term) on any
//      element. The name must match a registry term or alias.
//   2. Call GlossaryPopovers.annotate(root) after rendering new
//      content. Label-like elements (headings, buttons, table
//      headers, KPI labels, chart titles, axis titles) are tagged
//      in place. Prose text is wrapped in a focusable trigger, at
//      most a few times per term, longest phrase first.
//   3. Call GlossaryPopovers.register([...]) to add entries with
//      the same shape as the built-in registry below.
// A MutationObserver annotates content rendered after load, so
// scenario panels, the Inspector, and tables are covered without
// each renderer calling annotate itself. Elements inside the
// guided coach player, form controls, and anything marked
// data-no-glossary are left alone.
(function (global) {
  "use strict";

  var E = function (term, aliases, where, body, opts) {
    return { term: term, aliases: aliases || [], where: where || "",
             body: body || "", prose: !opts || opts.prose !== false,
             label: !opts || opts.label !== false };
  };

  var ENTRIES = [
  E("Feedstock Drift and Turndown",
    ["Feedstock Drift & Turndown", "feedstock drift"],
    "What-If Studio, Scenario 2. The plant sections are the reformer and syngas preparation section, the synthesis loop, and the refining section.",
    "Feedstock drift is a slow change in what arrives at the plant gate, here a rising share of gases that do not react in the synthesis loop. Turndown is deliberate operation below the design rate, for example at 60 percent of the base feed rate. Scenario 2 studies the two together because both squeeze the same place: the synthesis loop, where unreacted gas circulates through the converter, the flash separator, and the recycle compressor.\n\nProduct purity, the methanol mole fraction in stream 43 in mol of methanol per mol of mixture (mol/mol), stays pinned at 0.9985 mol/mol while the disturbance moves. The question is therefore not whether purity changes. The question is what the plant must give up, in purge loss, carbon yield, and reflux, to hold purity while the feed or the rate moves. Read the scenario as a stress test with a fixed product specification: every cell is a full converged solve, and the cost of the disturbance appears in the other variables."),
  E("Feed inert fraction",
    ["y inert,feed", "feed inert content", "inert fraction"],
    "Natural gas feed, stream 1, at the plant boundary. The grid axis in Scenario 2 runs from 0.015 to 0.075 mol/mol.",
    "An inert is a component that passes through the synthesis loop without reacting. In this plant the inerts that matter are methane, written CH<sub>4</sub>, and nitrogen, written N<sub>2</sub>. The feed inert fraction is the mole fraction of those inerts in the incoming natural gas: let n<sub>inert,feed</sub> be the molar flow of inerts in the feed (kmol/h) and F<sub>feed</sub> be the total molar feed flow (kmol/h); the fraction is n<sub>inert,feed</sub> divided by F<sub>feed</sub>, dimensionless, reported in mol/mol.\n\nInerts enter with the feed and can leave the loop only in the purge and in small amounts dissolved in crude methanol. A higher feed inert fraction therefore forces a choice: purge more and lose more carbon, or purge the same and let inerts accumulate in the loop, diluting the reacting gases. On the grid, moving right raises the feed inert fraction at fixed purge ratio, so cells to the right show what accumulation does when purge does not answer it."),
  E("Plant load factor",
    ["load factor", "plant load", "proportional feed scale"],
    "Whole plant rate, set by scaling the natural gas feed, the oxygen feed, and the carbon dioxide make-up together. The grid axis in Scenario 2 runs from 60 to 110 percent.",
    "The load factor is the operating rate divided by the base rate, reported as a percent. At 100 percent the plant runs at the verified base case. At 60 percent every boundary feed is scaled to six tenths of its base molar flow (kmol/h), which is turndown. At 110 percent the plant is pushed one tenth above base rate.\n\nLoad matters because equipment and chemistry do not scale in proportion. A converter at low load gives gas more residence time, the time gas spends in contact with catalyst, while compressors and trays move away from their design flows. In the grid, moving right raises load at fixed purge ratio. Compare a row across load with the same row across feed inert fraction: the first tests rate, the second tests feed quality, and the purge ratio that survives one may fail the other."),
  E("Iso-purity window",
    ["iso-purity operating window", "operating window"],
    "Scenario 2 grid, and Module 3 of the Textbook Guide. The fixed product is stream 43 at 0.9985 mol/mol methanol.",
    "The prefix iso means equal. An iso-purity window is the set of operating combinations that all deliver the same product purity, here a methanol mole fraction of 0.9985 mol/mol in stream 43. Each grid cell pins that purity, sets one disturbance value and one purge ratio, and solves the whole plant. Color reads carbon yield, the percent of feed carbon that reaches product methanol, so a greener cell keeps more carbon at the same purity.\n\nRead the grid by rows and columns. A row holds the purge ratio fixed and varies the disturbance, which shows how much disturbance one purge setting can absorb. A column holds the disturbance fixed and varies purge, which shows the price of cleaning the loop. Hatched cells cross a stated operating limit or fail to converge, so the unhatched region is the usable window. The window is a material balance result: it says which combinations can hold purity, not whether installed equipment can run there, because no equipment rating is defined in the solver model."),
  E("psi purge (loop purge ratio)",
    ["psi purge", "loop purge ratio", "purge ratio", "psi"],
    "Purge splitter SP-401 in the synthesis loop. Separator vapor, stream 23, splits into purge gas, stream 26, and recycle gas, stream 27.",
    "The symbol psi, written with the Greek letter for the loop purge ratio in the scenario charts, is dimensionless. It is the fraction of separator vapor that leaves the loop as purge instead of returning as recycle. Let F<sub>23</sub> be the total molar flow of separator vapor in stream 23 (kmol/h) and F<sub>26</sub> be the total molar flow of purge gas in stream 26 (kmol/h); then psi equals F<sub>26</sub> divided by F<sub>23</sub>. The recycle flow in stream 27 (kmol/h) is the remainder, one minus psi, times F<sub>23</sub>. In the flowsheet model the same quantity is pinned under the name phi, the purge fraction, so a scenario value of psi is applied to the plant as phi.\n\nThe grid rows run from psi equal to 0.012 to psi equal to 0.084. A small psi keeps carbon in the loop but lets inerts build up. A large psi cleans the loop and restores reactant partial pressures, at the cost of throwing away carbon monoxide, carbon dioxide, hydrogen, and methanol vapor in the purge. Almost every trade-off in Scenarios 2 and 3 is this one knob seen from two sides."),
  E("Carbon Fate",
    ["carbon fate"],
    "Scenario 2 side panel. Feed carbon enters mainly as methane in stream 1 and carbon dioxide make-up in stream 14.",
    "Carbon fate is an accounting of where feed carbon ends up. Carbon atoms are conserved, so every carbon atom entering the plant leaves in one of a few places: product methanol in stream 43, purge gas in stream 26, light ends in stream 32, or aqueous bottoms. The chart stacks the two largest shares for each feed inert level: green for carbon to product and red for carbon to purge, both as a percent of feed carbon. The remainder, not drawn as its own bar, leaves in light ends and aqueous bottoms.\n\nRead across rows to see the disturbance, not just one bar. As feed inert fraction rises, holding purity takes more purge, so the red share grows and the green share shrinks. The chart answers a yield question in plain form: of every 100 carbon atoms bought as feed, how many are sold as methanol, and how many are burned or vented with the purge."),
  E("Disturbance Heatmap",
    ["disturbance heatmap", "adjoint disturbance rejection heatmap"],
    "Scenario 2 side panel. Rows are candidate levers, columns are disturbance targets, and cell color reads sensitivity strength.",
    "A heatmap is a table drawn as colored cells, where darker means larger. This heatmap shows adjoint elasticity, a dimensionless sensitivity defined in its own entry, for several targets at once. Each column is a quantity an operator might need to hold after a disturbance, such as product purity or a loop composition. Each row is a lever, an input that could be moved in response. A dark cell means that lever moves that target strongly across its practical span, so it is a candidate for disturbance rejection, the control action that offsets an external change.\n\nRead a column from top to bottom to rank responses for one target. Read a row across to see whether one lever helps several targets or fights one while helping another. A pale cell is information too: that lever cannot fix that disturbance, however far it moves, and trying wastes operating margin."),
  E("IMPCA Grade AA",
    ["Grade AA"],
    "Product boundary, stream 43, refined methanol leaving the product cooler after refining column T-402. The base case runs at 0.9985 mol/mol methanol.",
    "IMPCA is the International Methanol Producers and Consumers Association, and Grade AA is its commercial methanol specification. The binding limit in this workspace is water content: at most 0.100 percent water by mass, written 0.100 wt percent, where wt percent means mass of water per 100 units of total mass. On a binary methanol and water basis that ceiling sits at a methanol mole fraction of 0.99822 mol/mol. The base case at 0.9985 mol/mol clears the ceiling, but only just.\n\nGrade AA matters because price steps at the boundary. Product that meets the specification earns the Grade AA price used in the margin calculations. Product just below it earns an off-specification price, a large step down, even though the composition difference is in the fourth decimal place. That is why the purity axis in Scenario 1 is drawn in ten-thousandths: the commercial action lives there."),
  E("Iso-spec frontier",
    ["iso-spec Pareto frontier", "iso-spec"],
    "Scenario 3 main chart. Every point is a converged solve at product purity 0.9985 mol/mol in stream 43.",
    "A frontier is the boundary of what is achievable: points on it cannot be improved in one direction without giving something up in another. Iso-spec means every point meets the same product specification, here Grade AA purity. The horizontal axis is specific energy, the utility energy used per tonne of methanol product, in gigajoules per tonne (GJ/t). The vertical axis is carbon yield, the percent of feed carbon reaching product. Each point comes from a different purge ratio, with a few points from a different steam-to-carbon ratio for comparison.\n\nPoints above and to the left are better: more yield for less energy. The curve bends because the first purge reductions recover carbon cheaply, while later reductions let inerts accumulate and force energy up elsewhere. Prices do not move the frontier. Prices only choose which point on it is worth operating at, which is the job of the economic tangent."),
  E("Y_C (carbon yield)",
    ["Y_C", "Y C", "carbon yield", "overall carbon yield"],
    "Plant boundary. Carbon enters with natural gas and carbon dioxide make-up and leaves in product, purge, light ends, and bottoms.",
    "The symbol Y<sub>C</sub> is the overall carbon yield, dimensionless, often reported as a percent. Let n<sub>C,product</sub> be the molar flow of carbon in product methanol (kmol/h), counting one carbon atom per methanol molecule, and n<sub>C,feed</sub> be the molar flow of carbon in all feeds (kmol/h); then Y<sub>C</sub> equals n<sub>C,product</sub> divided by n<sub>C,feed</sub>. A value of 0.69, or 69 percent, means 69 of every 100 feed carbon atoms are sold in methanol.\n\nCarbon yield is the plant-level score for feed use. It falls when purge rises, when light ends carry more carbon away, or when conversion drops and more carbon circulates without reacting. In the iso-purity grid, cell color reads Y<sub>C</sub> in percent. In Scenario 3 it is the vertical axis, traded against specific energy. Yield alone does not pick an operating point, because recovering the last carbon can cost more energy than the carbon is worth."),
  E("E_spec (specific energy)",
    ["E_spec", "E spec", "specific energy"],
    "Whole plant utility boundary in Scenario 3. The horizontal axis runs in gigajoules per tonne of methanol product (GJ/t).",
    "The symbol E<sub>spec</sub> is specific energy: utility energy consumed per unit of product. Let Q<sub>utility</sub> be the total utility energy rate charged to the plant (GJ/h) and m<sub>product</sub> be the methanol product mass rate (t/h); then E<sub>spec</sub> equals Q<sub>utility</sub> divided by m<sub>product</sub>, in GJ/t. It is a gross figure in this workspace: heat recovered inside the plant lowers net import at an integrated site, and that credit is not folded into the chart value.\n\nSpecific energy lets plants of different sizes be compared on one axis, and it is the quantity a utility price multiplies. In Scenario 3, moving right along the frontier spends more gigajoules per tonne to buy carbon yield. Whether that trade pays depends on the utility price slider and the carbon price slider, not on the frontier itself."),
  E("Economic tangent",
    ["iso-margin line", "tangent condition", "economic tangent line"],
    "Scenario 3 frontier chart. The line touches the frontier at the optimum purge ratio for the current prices.",
    "Margin is money earned per tonne of product after feed, utility, and carbon charges, in dollars per tonne ($/t). Lines of equal margin on the frontier chart are straight lines whose slope is set by prices: a higher utility price makes energy more expensive, so equal-margin lines tilt to penalize moving right. The economic tangent is the equal-margin line that just touches the frontier. The touching point is the optimum, because any other frontier point sits on a lower margin line.\n\nMove a price slider and the line rotates while the frontier stays fixed. That separation is the lesson: physics draws the frontier once, and prices choose the point. When the tangent touches at the end of the drawn points, the true optimum lies outside the studied purge range, and the chart is telling you to widen the study rather than trust the endpoint."),
  E("sc (steam-to-carbon ratio)",
    ["steam-to-carbon ratio", "steam to carbon ratio", "sc ratio", "sc"],
    "Reformer feed preparation, section A. Steam, stream 4, mixes with preheated natural gas before primary reformer R-401.",
    "The symbol sc is the steam-to-carbon ratio, dimensionless. Let n<sub>steam</sub> be the molar flow of steam fed to reforming (kmol/h) and n<sub>C,feed</sub> be the molar flow of carbon atoms in the hydrocarbon feed (kmol/h); then sc equals n<sub>steam</sub> divided by n<sub>C,feed</sub>. A value near 2.5 means two and a half moles of steam are fed for each mole of feed carbon.\n\nSteam drives reforming reactions that turn methane into carbon monoxide and hydrogen, and excess steam suppresses carbon formation on the catalyst. Too much steam wastes energy, because every extra mole must be raised, heated, and later condensed. On the Scenario 3 frontier, points labeled with sc values are alternative operating points reached by moving this ratio instead of purge, drawn so the two levers can be compared on the same axes."),
  E("Lever",
    ["levers", "lever paths"],
    "Adjoint rankings, the Scenario 3 bottleneck table, and pin-and-swap candidate lists in the Inspector.",
    "A lever is an input an engineer can actually move: a reflux ratio, a purge fraction, a feed flow, a temperature set point. The word is used because the input gives mechanical advantage over a target. A strong lever moves the target a lot for a move inside its practical span, the range over which the input can realistically be operated. A weak lever barely moves the target even across its whole span.\n\nIn a ranking table, read the lever column together with the sensitivity column. The best lever is rarely the one with the largest raw derivative, because derivatives carry units and a lever with a tiny practical span cannot be moved far. Rankings here normalize by span first, so levers are compared by what they can deliver in practice."),
  E("Group",
    ["groups"],
    "Scenario 3 bottleneck table and Inspector candidate lists, where candidates are sorted into unit levers, stream feed inputs, and model parameters.",
    "Group tells you what kind of thing a lever is. A unit lever is an operating setting on a piece of equipment, such as a column reflux ratio. A stream feed input is a boundary feed specification, such as a feed flow or composition. A model parameter is a number inside the equations, such as a tray efficiency, which describes the plant rather than operating it.\n\nThe grouping is a guard against false advice. A model parameter may rank as highly sensitive, but an operator cannot turn a tray efficiency with a valve. Unit levers rank first in the lists because they are the moves available on shift. Stream inputs come next, because changing feed is a planning decision. Model parameters are shown for diagnosis: they tell you which physical assumption the answer depends on."),
  E("S (dimensionless)",
    ["S (dimensionless)"],
    "Scenario 3 bottleneck table, the Disturbance Heatmap, and the Adjoint Levers chart in Scenario 1.",
    "The symbol S is adjoint elasticity, a dimensionless sensitivity. Let the target be the quantity you want to move, let its scale be a characteristic size for that target in the target units, and let a lever move across its practical span in the lever units. Then S is the resulting change in the target, divided by the target scale. Because both parts are ratios, S carries no units and levers with different units can be ranked together.\n\nRead magnitude first and sign second. A value near 0.3 means crossing the lever span moves the target by about three tenths of its scale, a strong lever. A value near 0.001 means the lever is decoration for that target. A negative sign means the target moves opposite to the lever. Values are local to the operating point where they were computed, so a ranking at Grade AA need not hold at ultra-pure grade."),
  E("Adjoint elasticity",
    ["adjoint elasticity", "adjoint levers", "elasticity"],
    "Computed plant-wide for a chosen target, such as stream 43 purity, T-402 boilup, or product rate. Rankings appear in Scenarios 1, 2, and 3 and in the Inspector swap list.",
    "Sensitivity analysis asks how much each input moves a target. Done naively, with one perturbed solve per input, it costs one full plant solve per lever. The adjoint method instead solves one transposed linear system, built from the same equations linearized at the current operating point, and reads off the sensitivity of the target to every pinned input at once. Elasticity here means the span-normalized form, the dimensionless S of its own entry, not the percent-on-percent form used in economics.\n\nThe method is a screening tool. It tells you which levers can hold a specification before you attempt a swap, and it exposes structural facts, such as a feed flow that cannot move purity at all because purity is set downstream in the column. It is a local, linearized answer: large moves, grade changes, and points near a limit need a fresh solve, which the Inspect buttons provide."),
  E("Grade Switching",
    ["grade switching"],
    "What-If Studio, Scenario 1. The slider sets product purity in stream 43 from 0.9950 to 0.9995 mol/mol.",
    "Grade switching is moving the product between commercial purity grades: fuel grade near 0.9950 mol/mol methanol, Grade AA near 0.9985 mol/mol, and ultra-pure near 0.9995 mol/mol. In the scenario, purity is pinned at the slider value and the T-402 reflux ratio is released, so the solve reports what reflux, duty, and margin each grade costs.\n\nThe chart plots purity on the horizontal axis with reboiler duty and partial margin on two vertical axes. Duty rises smoothly and then steeply. Margin jumps at the Grade AA water ceiling because price steps there, then sags slowly as steam cost grows with no further price step. The best grade is therefore an economic question with a physical price tag attached, not a contest for the highest purity."),
  E("Purity wall",
    ["purity wall"],
    "Refining column T-402, especially the rectifying section near the condenser, stages 1 to 10 of 60.",
    "The purity wall is the steep rise in separation cost as product purity approaches pure methanol. Near the top of T-402 the liquid is almost pure methanol, so each tray changes the liquid composition by a smaller and smaller step. Separation does not stop, but each unit of purity gain takes more reflux, more vapor traffic, and more reboiler duty than the unit before it.\n\nOn the Scenario 1 chart the wall appears as the duty curve bending upward near 0.9990 mol/mol while margin bends down. The wall is why ultra-pure product is a deliberate purchase, made when a customer pays for it, rather than a free improvement. It is also why tray efficiency matters so much at high grade: when each tray buys little, losing tray performance is expensive."),
  E("Product purity",
    ["product purity", "x CH3OH,prod", "methanol mole fraction",
     "refined methanol product", "refined methanol"],
    "Stream 43, refined methanol. The base case value is 0.9985 mol/mol, and the live readout sits in the What-If Studio.",
    "Product purity here is the methanol mole fraction in stream 43. Let n<sub>methanol</sub> be the molar flow of methanol in the product (kmol/h) and F<sub>43</sub> be the total molar flow of stream 43 (kmol/h); purity equals n<sub>methanol</sub> divided by F<sub>43</sub>, in mol/mol. The remainder is mostly water, so purity and water content are two views of the same number.\n\nMole fraction understates how dry the product is by mass, because a methanol molecule is heavier than a water molecule. That is why a water ceiling stated by mass maps to a mole fraction with four nines. When you pin purity in a swap, you are fixing this ratio and letting the solver find the reflux or other released input that delivers it."),
  E("Margin Waterfall",
    ["margin waterfall", "partial margin", "waterfall"],
    "Scenario 1 side panel. Bars are in dollars per tonne of product ($/t) at the selected purity.",
    "A waterfall chart builds a total from signed parts. Here the parts are product price, steam cost, and cooling water cost, and the total is partial margin: the margin contribution from the refining step alone, with upstream feed and compression costs held fixed across grades. It is called partial because a full plant margin would also charge feed, reforming, and compression, which do not change when only the grade changes.\n\nRead the bars left to right as an account. The price bar steps up at Grade AA. The steam bar grows steadily with purity. The total bar shows the result: just below the Grade AA ceiling is the worst place to run, because steam cost has risen while the lower price still applies. Comparing the total with the Grade AA reference bar shows what a grade change earns or loses per tonne."),
  E("Reboiler duty",
    ["Q reb,T402", "reboiler duty", "Q reb"],
    "Refining column T-402 reboiler E-411, and topping column T-401 reboiler E-409. Duties on the diagram are live estimates in megawatts (MW).",
    "A reboiler boils column bottoms liquid to generate the vapor that rises through the column. Its duty is the heat rate supplied, here in megawatts, where one megawatt is one million joules per second. Let V<sub>boilup</sub> be the molar flow of vapor generated (kmol/h) and let the molar enthalpy of vaporization be the heat needed to vaporize one kmol of bottoms liquid (MJ/kmol); duty is approximately their product, converted to MW.\n\nDuty is the energy price of separation. Raising reflux raises boilup, so duty tracks the purity wall in Scenario 1. The chart also draws an illustrative reboiler rating ceiling: no equipment rating is defined in the solver model, so the ceiling is a stated assumption for judging headroom, not a verified limit of a real exchanger."),
  E("Internal vapor traffic",
    ["V int,T402", "internal vapor", "vapor traffic"],
    "Inside refining column T-402. The peak value sits near the top of the column, around stage 2.",
    "Internal vapor traffic is the molar flow of vapor rising inside the column, in kmol/h. It is much larger than the product flow, because most condensed overhead returns as reflux and is boiled again. Let D be the distillate molar flow (kmol/h) and R be the reflux ratio, dimensionless, defined in its own entry; vapor traffic near the top is approximately R plus one, times D.\n\nTraffic sets the hydraulic load on trays. Too much vapor prevents liquid from flowing down, a limit called flooding, and separation collapses. In Scenario 1 the traffic readout shows how grade switching consumes hydraulic headroom even though product flow barely changes. The ceiling drawn for traffic is illustrative, since the model carries no tray rating."),
  E("60-Stage Profile",
    ["60-stage profile", "stage profile", "liquid methanol profile"],
    "Scenario 1 side panel. Stage 1 is the total condenser, stage 40 is the feed stage, and stage 60 is the reboiler stage of T-402.",
    "A stage profile plots liquid methanol mole fraction, in mol/mol, on each of the 60 stages of refining column T-402. The horizontal axis is stage number from the condenser at the top to the reboiler at the bottom. The vertical axis is composition. The curve starts at product purity on stage 1, falls through the rectifying section, steps at the feed stage, and ends at the water-rich bottoms composition on stage 60.\n\nRead the shape, not just the endpoints. Where the curve is flat near the top, trays are buying little composition change: that is the purity wall drawn tray by tray. Where it is steep near the feed, separation is easy. Switching grade mostly moves the top and bottom ends of the profile, while the feed zone barely changes, which tells you where the extra reflux is doing its work."),
  E("Carbon lost to purge",
    ["carbon lost to purge", "purge carbon", "purge carbon loss"],
    "Purge gas, stream 26, leaving the synthesis loop at purge splitter SP-401.",
    "Carbon lost to purge is the share of feed carbon that leaves in purge gas, as carbon monoxide, carbon dioxide, methane, and methanol vapor, instead of reaching product. It is reported as a percent of feed carbon. In the base case it is about one fifth of feed carbon, which is why purge policy dominates carbon yield.\n\nPurge carbon is not a leak or a mistake. The purge exists to expel inerts, and the carbon in it is the fee. Some plants burn purge gas as fuel, recovering its heating value, so the loss is partly an energy credit in a full economic account. In this workspace the carbon price slider charges emissions from purge and light ends, so a larger purge pays twice: once in yield and once in carbon cost."),
  E("Loop inert fraction",
    ["loop inert fraction", "loop inert content"],
    "Synthesis loop gas, streams 18 to 28, around converter R-403 and flash separator V-402.",
    "The loop inert fraction is the mole fraction of non-reacting gases, mainly methane and nitrogen, in the circulating loop gas, in mol/mol. It is higher than the feed inert fraction because inerts accumulate: reactants are consumed and condensed out, while inerts stay in the vapor and go around again. The Scenario 2 grid hatches cells where this fraction crosses 0.10 mol/mol, a stated illustrative operating limit.\n\nInerts dilute the loop. At fixed total pressure, a higher inert fraction means lower partial pressures of hydrogen and carbon oxides, slower reaction, and more gas to compress for the same production. Watching loop inert fraction, rather than feed inert fraction alone, tells you the state the converter actually experiences."),
  E("Inert accumulation",
    ["inert accumulation", "inert drift"],
    "Synthesis loop, streams 18 to 28. Inerts enter with fresh syngas, stream 15, and leave mainly in purge, stream 26.",
    "Inert accumulation is the buildup of methane and nitrogen in a recycle loop. The mechanism is a balance: inerts enter with fresh feed, they do not react, and they leave only where gas leaves the loop. At steady state, inert inflow equals inert outflow, so the loop concentration rises until the small purge stream carries out as much inert as the feed brings in. Halving the purge roughly doubles the loop inert fraction needed to balance.\n\nThis is the central tension of loop operation. Low purge protects carbon yield and starves the converter with diluted gas. High purge feeds the converter clean gas and throws carbon away. Every purge decision in the scenarios is a choice of where to sit on that balance."),
  E("Turndown",
    ["turndown"],
    "Whole plant, Scenario 2 load axis from 60 to 110 percent of base rate.",
    "Turndown is operation below design rate, and turndown capability is how far down a plant can run stably. At 60 percent load the feeds are six tenths of base, but the equipment is the same size, so velocities fall, trays may weep liquid through their holes, and compressors approach surge, the unstable low-flow limit of a centrifugal compressor.\n\nThe model here is a steady-state material and energy balance, so it shows the balance consequences of turndown: compositions, yields, and duties at reduced rate. It does not prove the plant can run there, because hydraulic and machine limits are outside the model. Read turndown cells as what the chemistry and balances would do if the equipment cooperated."),
  E("Carbon price",
    ["carbon price"],
    "Scenario 3 slider, in dollars per tonne of carbon dioxide emitted ($/t CO<sub>2</sub>), where carbon dioxide is written CO<sub>2</sub>.",
    "A carbon price charges money for each tonne of carbon dioxide emitted. In this workspace the emission boundary is purge gas plus light ends: carbon that leaves unconverted is counted as emitted when that gas is burned or released. Let the emission rate per tonne of product be in tonnes of carbon dioxide per tonne of methanol, and multiply by the carbon price in $/t CO<sub>2</sub> to get a cost in dollars per tonne of product.\n\nA higher carbon price raises the value of carbon yield, because carbon kept in product is carbon not charged. On the frontier chart it rotates the economic tangent toward higher yield and lower purge. The slider exists because carbon prices are policy, not physics: they differ by region and year, and the optimum purge moves with them."),
  E("Utility price",
    ["utility price"],
    "Scenario 3 slider, in dollars per gigajoule ($/GJ). It prices the specific energy on the frontier horizontal axis.",
    "Utility price is what one gigajoule of purchased energy costs, in $/GJ. Steam, fuel gas, and electricity are all utilities; the slider compresses them into one energy price so its effect can be seen cleanly. Multiply specific energy in GJ/t by utility price in $/GJ and the gigajoules cancel, leaving utility cost in dollars per tonne of product.\n\nRaising utility price rotates the economic tangent toward lower specific energy, which usually means accepting lower carbon yield and a larger purge. Lowering it does the opposite. Comparing the optimum under two utility prices shows how exposed the operating point is to energy markets, which is often the real decision behind a purge policy."),
  E("Natural gas price",
    ["natural gas price", "natural gas ($/t)"],
    "Scenario 3 slider, in dollars per tonne ($/t), and the feed boundary at stream 1.",
    "Natural gas is both the carbon source and a major cost of methanol. Its price here is in dollars per tonne of gas. Feed cost per tonne of product is the gas consumption per tonne of methanol, in tonnes per tonne, times the gas price in $/t.\n\nGas price acts differently from utility and carbon prices. It raises the value of every carbon atom, so it favors higher carbon yield and lower purge, much like a carbon price, but through feed savings rather than emission charges. It also moves total margin strongly even when the optimum barely moves, which is why the margin readout and the optimum readout must be read together."),
  E("Net margin",
    ["M net", "net margin"],
    "Scenario 3 readout, in dollars per tonne of methanol product ($/t).",
    "Net margin is product revenue minus feed, utility, and carbon costs, per tonne of methanol. Let the product price be in $/t, feed cost in $/t, specific energy in GJ/t times utility price in $/GJ, and emissions per tonne times carbon price; net margin is the product price minus those three cost terms. It is an operating margin before fixed costs, capital charges, and taxes.\n\nThe optimum purge ratio is the frontier point with the highest net margin at the current slider prices. Margin is the objective, and yield and specific energy are means. A point with the best yield or the lowest energy is rarely the point with the best margin, and the distance between those points is the value of doing the economics."),
  E("Optimum purge ratio",
    ["optimum purge"],
    "Scenario 3 readout and frontier chart. Inspect applies the optimum as a live solve and selects purge stream 26.",
    "The optimum purge ratio is the value of psi, the loop purge ratio defined in its own entry, that gives the highest net margin at the current prices. It is found by pricing every converged frontier point and taking the best, which is the same point where the economic tangent touches the frontier.\n\nTreat the optimum as a region, not a razor edge. Margin near the optimum is usually flat, so small purge changes cost little, while the ends of the range cost a lot. That flatness is good news for operation: the plant does not need perfect purge control to capture most of the value. It also means price changes must be sizable before the optimum moves enough to matter."),
  E("Hatched cell (exclusion zone)",
    ["hatched cells", "exclusion zone", "operating limits"],
    "Scenario 2 iso-purity grid. Hatching marks cells crossing a stated limit or failing to converge.",
    "An exclusion zone is a region of operating space ruled out by a limit. On the grid, hatching is the drawing of that idea: a cell is hatched when loop inert fraction exceeds 0.10 mol/mol, when purge carbon loss exceeds 28 percent of feed carbon, or when the solve fails to converge. The limits are stated illustrative operating limits, because no equipment rating is defined in the solver model.\n\nRead hatching as a boundary to respect in the study, not as a physical law. A hatched cell may still solve and report a yield, but the study has declared it unacceptable. The useful operating window is the unhatched region, and its shape shows which disturbance and purge combinations remain acceptable together."),
  E("Disturbance rejection",
    ["disturbance rejection"],
    "Synthesis loop and feed measurement. The Disturbance Heatmap ranks candidate responses.",
    "A disturbance is an external change the plant did not choose, such as feed inert fraction drifting up. Disturbance rejection is the control action that offsets it so a controlled quantity, such as product purity or loop inert fraction, returns to its target. In this loop the classic rejection move is raising purge: it expels inerts and restores reactant partial pressures, at a carbon loss cost.\n\nGood rejection needs a lever that actually moves the disturbed quantity, which is what adjoint elasticity ranks. It also needs speed and measurement, which a steady-state model does not show. The workspace answers the steady-state half of the question: after the disturbance and the response, where does the plant settle, and what did holding the target cost."),
  E("Bottleneck levers",
    ["bottleneck levers", "plant-wide bottleneck"],
    "Scenario 3 side table, ranked for product rate with unit levers first.",
    "A bottleneck is the constraint that limits the whole plant. Bottleneck levers are the inputs with the strongest adjoint elasticity for product rate, the methanol production rate, so they are the places where a small move buys the most production, or where a limit will bite first when rate is pushed.\n\nRead the table as a priority list for attention. The top lever deserves the best measurement and the most careful limits. A lever that ranks high for product rate but cannot move purity is still useful, for rate questions. Rankings are target-specific by construction, so always ask: bottleneck for what, at which operating point.")
  ];

  ENTRIES.push(
  E("Syngas",
    ["synthesis gas", "fresh syngas", "separated syngas"],
    "Section A makes it, stream 15 carries fresh syngas to the synthesis loop, and stream 18 is loop gas after mixing with recycle.",
    "Syngas is short for synthesis gas: a mixture of carbon monoxide, written CO, hydrogen, written H<sub>2</sub>, and carbon dioxide, written CO<sub>2</sub>, that reacts over a catalyst to form methanol, written CH<sub>3</sub>OH. It is made by reforming natural gas with steam and oxygen, then cleaned and compressed before entering the loop.\n\nSyngas quality is a composition question. The hydrogen to carbon oxides balance sets how completely carbon can convert, and inerts in the syngas set the purge burden. When the diagram labels a stream syngas, ask which syngas: fresh make-up entering the loop, or loop gas already diluted by recycle and inerts. The Inspector composition answers that stream by stream."),
  E("Process flow diagram (PFD)",
    ["process flow diagram", "PFD", "Flowsheet"],
    "Flowsheet mode, streams 1 to 46. Sections are reformer and syngas preparation, synthesis loop, and refining distillation.",
    "A process flow diagram is the map of the plant: equipment symbols connected by stream lines, each stream numbered and carrying a badge with total molar flow in kmol/h, temperature, and a key mole fraction. Flow direction follows the arrows. Recycle gas returns along the top corridor of the synthesis loop, against the forward direction, which is the visual signature of a loop.\n\nRead the diagram in process order first: feed preparation on the top band, synthesis in the middle, refining at the bottom. Streams 15 and 25 cross bands on matched continuation flags, so follow the flag labels rather than looking for a continuous line. Selecting a stream badge or a unit opens it in the Inspector, and selecting it again, clicking empty space, or pressing Escape clears the focus."),
  E("Stream",
    ["streams"],
    "Numbered 1 to 46 on the diagram, in the Stream Table, and in the Inspector. Stream 43 is refined methanol product.",
    "A stream is a flowing mixture at one point in the plant, described by total molar flow in kmol/h, temperature, pressure in kilopascals (kPa), and composition as mole fractions of the eight species tracked here: hydrogen, carbon monoxide, carbon dioxide, methane, nitrogen, oxygen, water, and methanol. A stream number is an address, not a ranking: stream 43 is product because of where it sits, after the product cooler.\n\nIn the Stream Table each row is one stream and each species column is either a mole fraction or a component molar flow, depending on the basis toggle. In the Inspector the same stream opens with its composition and its pinned and calculated variables. A stream badge on the diagram shows only three numbers, so use the badge to locate and the Inspector to judge."),
  E("Mole fraction z_i",
    ["mole fraction", "z_i", "z i", "composition: mole fractions"],
    "Every stream badge, the Inspector composition list, and the Stream Table on the mole basis.",
    "The mole fraction of species i, written z<sub>i</sub> where the subscript i names the species, is the share of molecules in a stream that are that species. Let n<sub>i</sub> be the component molar flow of species i (kmol/h) and F be the total molar flow of the stream (kmol/h); then z<sub>i</sub> equals n<sub>i</sub> divided by F, dimensionless, and the mole fractions of all species sum to one.\n\nMole fraction is the natural composition basis for gas reactions and vapor-liquid equilibrium, because partial pressures and equilibrium ratios work in mole fractions. It is not a mass share: a mole fraction of 0.10 for hydrogen is a much smaller mass share than 0.10 for methanol. Product purity, feed inert fraction, and loop inert fraction are all mole fractions with a named species or group."),
  E("Total molar flow F",
    ["total molar flow", "F (kmol/h)"],
    "Stream badges, Stream Table column F, and the Inspector stream header, in kmol/h.",
    "The symbol F is total molar flow: all species in a stream added together, in kilomoles per hour (kmol/h). One kilomole is one thousand moles, so F counts molecules per hour on a plant scale. Multiply F by a mole fraction to get that species flow, and multiply a species flow by its molar mass in kg/kmol to get mass flow in kg/h.\n\nMolar flow is the right basis for reacting systems because reactions trade molecules in fixed ratios, while mass flow hides that arithmetic. A stream can gain total molar flow across a reformer, where one methane molecule becomes several syngas molecules, with no mass created. Comparing F around the loop also shows circulation: loop streams carry several times the fresh feed flow because unconverted gas goes around again."),
  E("Component molar flow n_i",
    ["component molar flows", "component molar flow", "n_i", "n i"],
    "Inspector composition on the component basis and the Stream Table species columns in kmol/h.",
    "The component molar flow of species i, written n<sub>i</sub> where the subscript i names the species, is how much of that one species flows in a stream, in kmol/h. Let F be total molar flow (kmol/h) and z<sub>i</sub> be the mole fraction of species i, dimensionless; then n<sub>i</sub> equals F times z<sub>i</sub>. The component flows sum to F.\n\nComponent flows are what material balances actually conserve or react. Carbon yield, purge carbon loss, and conversion are all ratios of component flows. When a mole fraction rises, ask whether the species flow rose or the total flow fell: the component basis separates those two stories, which is why the Inspector offers both bases."),
  E("Purge",
    ["purge gas"],
    "Stream 26, leaving purge splitter SP-401 to the plant boundary. The purge fraction is pinned as phi in the flowsheet.",
    "Purge is the deliberate removal of a small part of a circulating stream to expel components that would otherwise accumulate. Here separator vapor, stream 23, splits at SP-401: a fraction psi leaves as purge gas in stream 26 and the rest returns as recycle. The purge carries inerts out, and unavoidably carries reactants and methanol vapor with them.\n\nPurge is the loop safety valve for composition. Without it, inerts entering with fresh syngas would accumulate without bound and the converter would choke on diluted gas. With too much of it, carbon yield collapses. Operating a recycle loop is, in large part, choosing a purge rate and defending it against both failure modes."),
  E("Recycle",
    ["recycle gas", "recycle-to-fresh-feed ratio"],
    "Stream 27 from purge splitter SP-401 through recycle compressor C-404 to loop mixer MX-402, returning as stream 28.",
    "Recycle is unconverted material returned to a reactor inlet for another pass. Methanol synthesis converts only a modest share of carbon oxides per pass, so separator vapor rich in hydrogen and carbon oxides is compressed and mixed back with fresh syngas. The recycle to fresh feed ratio compares the circulating molar flow with the fresh molar flow, both in kmol/h, and it is large here because single-pass conversion is low.\n\nRecycle buys overall conversion at the price of circulation: bigger compressors, larger equipment, and inert accumulation that forces a purge. When you see a recycle line on a diagram, look immediately for its purge. The pair together tell you how the loop manages what does not react."),
  E("Reflux ratio R",
    ["reflux ratio", "R T402", "R (dimensionless)"],
    "Refining column T-402, with reflux stream 46 pumped back to the column top. Topping column T-401 has its own reflux ratio and stream 45.",
    "Reflux is condensed overhead liquid returned to the top of a distillation column instead of being withdrawn as product. The reflux ratio R is dimensionless. Let L be the molar flow of reflux returned (kmol/h) and D be the molar flow of distillate withdrawn (kmol/h); then R equals L divided by D. A ratio of 1.55 means 1.55 moles return for each mole of product taken.\n\nReflux is the main operating handle on purity. More reflux washes the rising vapor more thoroughly, raising distillate purity, and costs more boilup and condenser duty. In Scenario 1 reflux is the released variable that prices each grade. A column with no reflux is a single flash; reflux is what turns trays into a separation cascade."),
  E("Boilup",
    ["boilup ratio", "T-402 boilup", "T-401 boilup"],
    "Column bases: stream 41 into T-402 from reboiler E-411, and stream 34 into T-401 from reboiler E-409.",
    "Boilup is vapor generated in the reboiler and returned to the base of a column. The boilup ratio compares that vapor molar flow with the bottoms molar flow withdrawn, both in kmol/h, and is dimensionless. Boilup vapor strips volatile components out of the descending liquid, which is the bottom half of the separation.\n\nReflux governs the top of a column and boilup governs the bottom, and the two are linked by the column material and energy balances: raising one generally raises the other at fixed feed and product rates. Reboiler duty is boilup paid for in megawatts, so a boilup readout and a duty readout are the same decision in different units."),
  E("Single-pass conversion",
    ["single-pass conversion", "conversion"],
    "Converter R-403, between converter feed stream 19 and converter effluent stream 20. The base value is near 12 percent of carbon oxides per pass.",
    "Conversion is the fraction of a reactant consumed. Single-pass conversion measures one trip through the converter: let n<sub>in</sub> be the molar flow of carbon oxides entering in stream 19 (kmol/h) and n<sub>out</sub> be the molar flow leaving unreacted in stream 20 (kmol/h); conversion equals n<sub>in</sub> minus n<sub>out</sub>, divided by n<sub>in</sub>, dimensionless. Carbon oxides means carbon monoxide plus carbon dioxide, the two carbon feeds to methanol synthesis.\n\nLow single-pass conversion is normal for methanol synthesis, because equilibrium and rate both limit one pass at loop conditions. The plant answer is recycle: overall conversion of fresh carbon is high even though each pass is modest. Confusing the two conversions is a classic reading error, so always ask: per pass, or overall."),
  E("Selectivity",
    ["selectivity"],
    "Converter R-403 and the refining section, where converted carbon either reaches product or leaves in purge, light ends, and bottoms.",
    "Selectivity is the share of converted reactant that becomes the desired product rather than byproducts or losses. Let n<sub>desired</sub> be the molar flow of carbon reaching methanol product (kmol/h) and n<sub>converted</sub> be the molar flow of carbon oxides converted (kmol/h); selectivity equals n<sub>desired</sub> divided by n<sub>converted</sub>, dimensionless. Yield combines the two ideas: overall carbon yield is conversion, selectivity, and recovery losses accounted together at the plant boundary.\n\nIn this plant the converter chemistry is quite selective, so most carbon loss is physical rather than chemical: purge gas, light ends, and methanol left in aqueous bottoms. That is why operating policy, especially purge and reflux, moves yield more than catalyst chemistry does in these scenarios."),
  E("Crude methanol",
    ["crude methanol", "crude let-down", "topped crude"],
    "Flash separator V-402 bottoms, stream 24, let down through valve VLV-401 as stream 25 to topping column T-401.",
    "Crude methanol is the raw liquid product condensed from the synthesis loop: mostly methanol, with water formed in the reactions, dissolved gases, and light impurities. It is not saleable. Refining must remove dissolved gas and light ends in topping column T-401 and then separate methanol from water in refining column T-402.\n\nThe crude rate and water content set the refining load. A loop upset that makes more water, for example from a carbon dioxide rich feed, shows up later as higher T-402 duty. Reading the plant left to right, crude methanol is the hand-off point between synthesis chemistry and distillation separation."),
  E("Light ends",
    ["light ends"],
    "Topping column T-401 overhead vapor to fuel, stream 32, after condenser E-408 and reflux drum V-403.",
    "Light ends are the most volatile components in crude methanol: dissolved hydrogen, carbon monoxide, methane, and other gases that boil far below methanol. Topping column T-401 strips them overhead, and they leave in stream 32, typically to fuel. The name comes from distillation language, where the light end of a mixture is its low-boiling part.\n\nLight ends carry carbon out of the plant, so they appear in the carbon fate remainder and in the carbon price boundary. Removing them before T-402 also protects the refining column: non-condensable gas in a condenser blankets heat transfer and disturbs pressure control. A small stream can therefore matter out of proportion to its flow."),
  E("Wash water",
    ["wash water", "wash-water ratio", "wash-water make-up"],
    "Added to the T-402 feed with topped crude, stream 35. The nominal rate is near 103 kmol/h.",
    "Wash water is clean water added to crude methanol feed before refining. It absorbs soluble impurities, dilutes the feed, and sets the water balance of refining column T-402 so that methanol can be stripped cleanly from the aqueous bottoms. The wash-water ratio compares its molar flow with a reference feed flow, both in kmol/h, and is dimensionless.\n\nMore wash water improves impurity washing and bottoms stripping, and costs energy because the added water must be heated and separated again. It is a quiet lever with a real trade-off, which is why it appears in the calibration and lever lists. Its flow also explains why T-402 bottoms water exceeds the water that arrived in crude methanol."),
  E("Partial pressure",
    ["partial pressure"],
    "Converter feed stream 19 at loop pressure, and everywhere gas composition meets total pressure.",
    "The partial pressure of a gas component is its share of total pressure. Let z<sub>i</sub> be the mole fraction of species i, dimensionless, and P be total pressure (kPa); the partial pressure of species i is z<sub>i</sub> times P, in kPa. Reaction rates and equilibrium in the converter respond to partial pressures, not to mole fractions alone.\n\nThis is the mechanism behind inert damage. Inerts raise total moles without reacting, so at fixed total pressure they lower hydrogen and carbon oxide partial pressures, slowing synthesis. Raising loop pressure restores partial pressures and costs compression work. When a composition change and a pressure change appear together, convert to partial pressures before judging which one matters."),
  E("Heat integration",
    ["heat integration", "heat recovery"],
    "Effluent cooler pair E-403A and E-403B, waste-heat boiler E-402, and feed preheater E-401.",
    "Heat integration is recovering heat from a hot process stream into a cold one instead of buying utility heat and rejecting the hot stream heat to cooling. Converter effluent is hot and loop feed needs preheating, so the paired exchangers E-403A and E-403B pass heat between them. The waste-heat boiler raises steam from hot reformer effluent.\n\nIntegration lowers net utility import, which is why specific energy in Scenario 3 is stated as a gross figure with the recovery credit noted separately. It also couples units: a change in converter outlet temperature now changes feed preheat. On the diagram, paired exchanger tags and process-to-process callouts mark where the plant heats itself."),
  E("Flooding",
    ["flooding"],
    "Trays of refining column T-402. No tray rating is defined in the model, so ceilings shown are illustrative.",
    "Flooding is the hydraulic limit of a distillation column where rising vapor prevents liquid from flowing down. Liquid backs up, trays fill, pressure drop climbs, and separation collapses because vapor and liquid no longer contact in an orderly countercurrent cascade. The approach to flooding is set by internal vapor traffic in kmol/h and by tray geometry, which this model does not rate.\n\nScenario 1 draws an illustrative vapor ceiling so grade switching can be judged against headroom. Ultra-pure operation circulates close to that ceiling. The lesson is directional: purity bought with reflux is also bought with hydraulic load, and a real column would need a tray rating check before promising ultra-pure rate."),
  E("Rectifying section and pinch",
    ["rectifying section", "rectifying pinch zone", "pinch zone"],
    "Upper part of T-402, stages 1 to 39 above feed stage 40, with the pinch near the condenser.",
    "The rectifying section is the part of a distillation column above the feed, where rising vapor is enriched in the volatile component, here methanol, by contact with reflux liquid. A pinch is a zone where composition barely changes from tray to tray because the operating line and equilibrium curve nearly touch. Near pure methanol the equilibrium curve approaches the diagonal, so the top trays pinch: large reflux buys small composition steps.\n\nOn the stage profile the pinch is the flat region near stage 1. It deepens as grade rises, which is the tray-level view of the purity wall. Naming the pinch matters because remedies differ: a pinched section needs reflux or more stages, while a feed-zone problem needs feed condition changes."),
  E("Stripping section",
    ["stripping section"],
    "Lower part of T-402, stages 41 to 60 below feed stage 40, ending at reboiler stage 60.",
    "The stripping section is the part of a distillation column below the feed, where rising boilup vapor strips volatile components out of descending liquid. In T-402 it strips methanol from water so the aqueous bottoms leave with little methanol loss. Higher reflux and boilup clean the bottoms further: bottoms methanol mole fraction falls and bottoms temperature rises toward pure water boiling at column pressure.\n\nRead the stage profile below the feed mark to judge stripping. A bottoms composition that is too rich in methanol is product thrown away with water, and it responds to boilup. Rectifying performance sets product purity; stripping performance sets product recovery. A column must do both at once."),
  E("Condenser and reflux drum",
    ["reflux drum", "condenser"],
    "T-401 overhead condenser E-408 with drum V-403, and T-402 overhead condenser E-410 with drum V-404.",
    "A condenser cools column overhead vapor back to liquid. The reflux drum is the small vessel that collects that liquid and splits it: part returns to the column as reflux and part leaves as distillate product or light ends. Drum level and column pressure are controlled around this equipment, which is why it appears as separate glyphs beside each column.\n\nCondenser duty mirrors reboiler duty: vapor boiled at the base must be condensed at the top, so grade switching raises both. Non-condensable gas collecting in a condenser hurts heat transfer, one reason light ends are removed in T-401 before refining. When inspecting a column, its condenser, drum, pump, and reboiler belong to the same separation system."),
  E("Reboiler",
    ["reboiler"],
    "E-409 at the base of T-401 and E-411 at the base of T-402, drawn as kettle glyphs under each column.",
    "A reboiler is the heat exchanger that boils column bottoms to generate boilup vapor. Liquid from the column base circulates through the reboiler, part vaporizes, and the vapor returns to the column while the remaining liquid leaves as bottoms. Its duty in megawatts is the energy bill for the separation, paid as steam or hot utility.\n\nReboiler duty, boilup flow, and reflux ratio move together. If duty cannot rise because the exchanger or steam supply is at its limit, purity cannot rise either, whatever the control system requests. That is why Scenario 1 draws a duty ceiling beside the margin curve: economics and hardware bound the same decision."),
  E("Equipment tags",
    ["equipment tags", "unit ops"],
    "Every glyph on the diagram. Selecting an auxiliary glyph inspects its owning unit.",
    "Equipment tags name units by type and number. R is a reactor, T is a distillation column, E is a heat exchanger, C is a compressor, P is a pump, V is a vessel or drum, MX is a mixer, SP is a splitter, and VLV is a valve. The number places the unit in the 400 series of this plant, and a letter suffix, as in E-403A and E-403B, marks paired equipment.\n\nTags are addresses for discussion: T-402 reflux means the reflux ratio of the refining column, not of the topping column. Auxiliary equipment such as condensers, drums, pumps, and reboilers is drawn beside its column and inspects as part of that column. The Unit Ops table lists each unit with its connected streams and pinned inputs."),
  E("C-401 natural gas compressor",
    ["C-401", "NG compressor"],
    "Section A inlet. Natural gas stream 1 enters and compressed gas leaves as stream 2 to feed preheater E-401.",
    "C-401 compresses incoming natural gas to reformer pressure. Compression raises pressure in kilopascals and temperature with it, and costs shaft work. The gas is mostly methane, the carbon and hydrogen source for the whole plant, with inerts that later burden the synthesis loop.\n\nFeed compression is a boundary decision: pipeline pressure, plant pressure, and compressor efficiency together set a fixed energy charge on every tonne of product. In adjoint rankings a feed compressor setting rarely moves purity, because purity is set far downstream. It matters for rate and energy, which is a different question with a different ranking."),
  E("E-401 feed preheater",
    ["E-401", "feed preheater"],
    "Section A, between C-401 and primary reformer R-401. Compressed gas stream 2 leaves preheated as stream 3.",
    "E-401 preheats compressed natural gas before it mixes with steam and enters the primary reformer. Preheating with recovered or utility heat reduces the fired duty needed in R-401 and brings the feed toward reaction temperature in a controlled way.\n\nPreheat is bounded by materials and by carbon formation risk: hydrocarbon and steam mixtures held hot in the wrong ratio can lay down carbon. The exchanger duty callout and the stream temperatures in the Inspector show the approach, the temperature difference driving heat transfer, which is the practical limit on recovery."),
  E("R-401 primary reformer",
    ["R-401", "primary reformer", "steam reforming"],
    "Section A. Mixed feed stream 5 enters and reformer effluent stream 6 leaves toward autothermal reformer R-402.",
    "The primary reformer is a fired reactor where methane reacts with steam over catalyst to make carbon monoxide and hydrogen. The main reaction converts one methane molecule and one steam molecule into one carbon monoxide molecule and three hydrogen molecules, and it absorbs heat, which burners supply through the tube walls. A water-gas shift reaction also converts some carbon monoxide and steam into carbon dioxide and more hydrogen.\n\nReforming sets syngas composition for everything downstream. Steam-to-carbon ratio, outlet temperature, and conversion here decide how much methane slips through as inert and how much hydrogen the loop receives. It is also a major energy and emissions source, because fired heat is rarely free of carbon cost."),
  E("R-402 autothermal reformer (ATR)",
    ["R-402", "ATR", "autothermal reformer"],
    "Section A, after R-401. Oxygen stream 8 joins reformer effluent, and ATR effluent leaves as stream 9.",
    "ATR stands for autothermal reformer. Autothermal means the reactor supplies its own heat: part of the feed burns with oxygen inside the reactor, and the heat released drives further reforming of the rest. Oxygen feed, compressed by C-402, is therefore a key input, and ATR outlet temperature is a lever in the rankings.\n\nCombining a fired primary reformer with an ATR balances syngas composition: the primary reformer makes hydrogen-rich gas and the ATR adjusts the balance toward what methanol synthesis needs. Oxygen is expensive to produce, so ATR operation trades oxygen cost against reformer firing and syngas quality."),
  E("E-402 waste-heat boiler (WHB)",
    ["E-402", "WHB", "waste-heat boiler"],
    "Section A, cooling ATR effluent stream 9 to wet syngas stream 11 before separator V-401.",
    "WHB stands for waste-heat boiler. Hot ATR effluent must be cooled before separation and compression, and a waste-heat boiler recovers that heat as steam instead of rejecting it to cooling water. The recovered steam can drive compressors or supply process steam, including reformer steam.\n\nWaste-heat recovery is heat integration at its most valuable, because the source temperature is high. It also protects downstream equipment: separator and compressor inlet temperatures depend on this cooling. Duty callouts near E-402 are process heat recovery, not purchased utility, which matters when reading plant energy totals."),
  E("V-401 syngas separator",
    ["V-401", "syngas separator"],
    "Section A. Wet syngas stream 11 enters, separated syngas leaves as stream 12, and condensate leaves as stream 13.",
    "V-401 is a gas and liquid separator drum. Cooled wet syngas contains condensed water, and this vessel lets liquid fall out by gravity while gas leaves the top. Removing water here protects the syngas compressor and sets the water content of fresh syngas entering the loop.\n\nSeparators look simple and decide a lot. Liquid carried into a compressor damages it, and water carried into the loop shifts synthesis equilibrium and crude composition. The vapor split fractions in the Inspector describe how each species divides between gas and condensate at separator temperature and pressure."),
  E("MX-401 carbon dioxide mixer",
    ["MX-401", "CO2 mixer", "carbon dioxide make-up"],
    "Section A outlet. Separated syngas stream 12 meets carbon dioxide make-up stream 14 to form fresh syngas stream 15.",
    "MX-401 mixes carbon dioxide make-up into separated syngas. Carbon dioxide, written CO<sub>2</sub>, is a reactant for methanol synthesis as well as a product of shift chemistry, and adding it adjusts the hydrogen to carbon oxides balance of fresh syngas. The make-up flow is one of the boundary feeds scaled by plant load factor.\n\nCarbon dioxide addition is a composition lever with a water consequence: hydrogenating carbon dioxide makes methanol and water, while hydrogenating carbon monoxide makes methanol alone. More make-up can raise carbon use and crude water at the same time, so its benefit appears in yield and its cost appears in refining duty."),
  E("C-403 syngas compressor",
    ["C-403", "syngas compressor", "E-405"],
    "Synthesis loop inlet. Fresh syngas stream 15 is compressed to stream 16 and cooled in E-405 to stream 17.",
    "C-403 raises fresh syngas to synthesis loop pressure. Methanol synthesis favors high pressure because the reaction reduces total moles, so compression is buying equilibrium and rate. Cooler E-405 removes compression heat before the gas mixes with recycle, because the converter feed temperature must be controlled, not inherited from the compressor.\n\nFresh feed compression and recycle compression are separate machines doing separate jobs: C-403 handles new gas across a large pressure ratio, while C-404 circulates loop gas across a small pressure drop. Comparing their duties shows where pressure energy is spent."),
  E("MX-402 loop mixer",
    ["MX-402", "loop mixer"],
    "Synthesis loop. Cooled make-up stream 17 meets compressed recycle stream 28 to form mixed loop gas stream 18.",
    "MX-402 is where fresh syngas and recycle gas become one loop gas. The mixture composition here is the loop state in miniature: fresh reactants diluted by inerts and unconverted gas returning for another pass. Mixed loop gas then passes through preheater E-403A to converter feed stream 19.\n\nA mixer has no reaction and no separation, only balances: outlet flow is the sum of inlet flows and outlet composition is the flow-weighted average. Its importance is diagnostic. If loop inert fraction is high, this is where fresh feed quality and recycle accumulation visibly combine."),
  E("R-403 methanol converter",
    ["R-403", "converter"],
    "Synthesis loop center. Converter feed stream 19 enters and effluent stream 20 leaves to effluent cooler E-403B.",
    "R-403 is the catalytic converter where syngas becomes methanol. Two hydrogenation reactions run together: carbon monoxide with hydrogen forms methanol, and carbon dioxide with hydrogen forms methanol and water. Reaction extents, written with the Greek letter xi and subscripted by reaction, measure how many kmol/h of each reaction occur. Both reactions release heat, so temperature control and heat recovery shape the design.\n\nEquilibrium limits conversion per pass, and rate limits how close to equilibrium the gas gets. The converter is therefore surrounded by recycle, cooling, and separation equipment that together achieve high overall conversion. Its feed partial pressures, set by loop pressure and inert fraction, are the quantities purge policy ultimately protects."),
  E("E-403A and E-403B heat recovery pair",
    ["E-403A", "E-403B", "effluent cooler", "E-407"],
    "Synthesis loop. E-403B cools converter effluent stream 20 to stream 21, E-407 cools further to separator feed stream 22, and E-403A preheats loop gas stream 18 to converter feed stream 19.",
    "These exchangers recover converter effluent heat into converter feed. Hot effluent leaving R-403 must cool until methanol condenses for separation, and cold loop gas must heat to reaction temperature. Pairing the two streams in E-403B and E-403A does both jobs with process heat instead of utility, and E-407 finishes the cooling to separator conditions.\n\nHeat recovery couples the converter inlet and outlet: a hotter effluent preheats feed more, which can raise reaction rate further. The duty callout for E-403B is labeled sensible heat on the hot side, a reminder that condensation heat appears as the gas cools through its dew point and the simple estimate has stated limits."),
  E("V-402 flash separator",
    ["V-402", "flash separator"],
    "Synthesis loop. Separator feed stream 22 enters, vapor leaves as stream 23 to the purge splitter, and crude liquid leaves as stream 24.",
    "V-402 is a high-pressure flash separator: cooled converter effluent splits into vapor and liquid at loop pressure. Most methanol and water condense into crude liquid, while hydrogen, carbon oxides, and inerts stay in the vapor for recycle or purge. A flash is one equilibrium stage, described by vapor split fractions for each species, dimensionless numbers between zero and one.\n\nThis vessel is the loop sorting point. Its temperature decides how much methanol vapor escapes into recycle and purge, and its pressure is let down only on the liquid side, through VLV-401. Colder separation recovers more methanol and costs more cooling, another quiet trade-off behind the headline purge decision."),
  E("SP-401 purge splitter",
    ["SP-401", "purge splitter"],
    "Synthesis loop. Separator vapor stream 23 splits into purge stream 26 and recycle stream 27.",
    "SP-401 is a splitter, drawn as a tee dot where one pipe divides into two. It performs no separation: both outlets have the same composition as the inlet, and only the flow split differs. The split fraction is phi in the flowsheet, the same quantity the scenarios call psi, the loop purge ratio.\n\nBecause a splitter does not change composition, purge gas has loop gas composition. Every inert expelled is accompanied by reactants in loop proportions, which is exactly why purge is expensive. A membrane or adsorption unit could separate inerts selectively, at capital cost; the base plant instead pays the splitter price."),
  E("C-404 recycle compressor",
    ["C-404", "recycle compressor"],
    "Synthesis loop top corridor. Recycle gas stream 27 is compressed to stream 28 and returns to loop mixer MX-402.",
    "C-404 circulates unconverted gas around the synthesis loop, replacing the pressure lost through the converter, exchangers, and piping. Its pressure rise is small compared with the fresh syngas compressor, but its flow is large because recycle flow is several times fresh feed flow.\n\nRecycle compression cost grows with inert accumulation: diluted gas means more moles circulated per mole of methanol made. That energy penalty is one of the hidden costs of low purge, visible in specific energy even when carbon yield looks better. Loop pressure drop and compressor efficiency are therefore operating economics, not mechanical detail."),
  E("VLV-401 crude let-down valve",
    ["VLV-401", "letdown", "pressure let-down"],
    "Between flash separator V-402 and topping column T-401. High-pressure crude stream 24 becomes stream 25.",
    "VLV-401 is a pressure let-down valve. Crude methanol leaves the flash separator at loop pressure and must enter topping column T-401 near column pressure, so the valve drops the pressure. Dissolved gases flash out as pressure falls, which is part of why topping is needed. A valve recovers no work from the pressure drop; it simply throttles the liquid.\n\nThe pressure callout near stream 25 shows the result. Let-down also cools the stream slightly and can cause two-phase flow, which piping and the column feed device must handle. In balance terms the valve is nearly invisible, since composition and enthalpy barely change, but operationally it is the gate between the high-pressure loop and low-pressure refining."),
  E("T-401 topping column",
    ["T-401", "topping column", "input-output level"],
    "Refining section. Crude stream 25 enters, light ends leave overhead in stream 32, and topped crude leaves in stream 35 to T-402. Auxiliaries are condenser E-408, drum V-403, pump P-401, and reboiler E-409.",
    "T-401 is the topping column: it removes dissolved gases and light ends from crude methanol before final refining. Overhead vapor condenses in E-408, collects in drum V-403, returns partly as reflux through pump P-401, and leaves as light ends in stream 32. Bottoms, heated by reboiler E-409, leave as topped crude in stream 35.\n\nIn this model T-401 is represented at input-output level, with specified reflux and boilup ratios and no tray-by-tray profile. That is a stated fidelity choice: stream-level answers are available, stage compositions are not. Topping protects T-402 from non-condensables and takes the first carbon loss of refining as light ends."),
  E("T-402 refining column",
    ["T-402", "refining column"],
    "Refining section. Topped crude stream 35 enters at feed stage 40 of 60, refined methanol leaves overhead toward stream 43, and aqueous bottoms leave in stream 42. Auxiliaries are condenser E-410, drum V-404, pump P-402, reboiler E-411, and bottoms pump P-403.",
    "T-402 is the refining column that separates methanol from water to product grade. It is modeled tray by tray: 60 stages, feed on stage 40, stage 1 as total condenser and stage 60 as reboiler stage, with material balance, equilibrium, summation, and enthalpy equations on each stage. Reflux ratio R is its main operating lever, and product purity in stream 43 is its report card.\n\nMost grade economics live in this column. Reflux, boilup, duty, vapor traffic, bottoms loss, and the purity wall are all T-402 quantities. When a scenario pins purity and releases reflux, it is asking T-402 what the grade costs. Inspecting T-402 shows stage variables, so the profile behind the headline purity can be examined tray by tray."),
  E("E-404 product cooler",
    ["E-404", "product cooler"],
    "Refining outlet. Warm refined methanol stream 39 is cooled to product stream 43 at the plant boundary.",
    "E-404 cools refined methanol to storage and sales temperature. The product leaving in stream 43 is the Grade AA boundary stream: its methanol mole fraction is the purity every scenario pins or reports. Cooling duty here is sensible heat only, liquid cooling without phase change, estimated from liquid heat capacities.\n\nA product cooler looks minor and closes the plant account. Product rate in tonnes per hour, purity, and temperature at this boundary are what a customer receives. Margin per tonne, carbon yield, and specific energy all divide by the product made here, so this stream is the denominator of the economics."),
  E("Key streams",
    ["key streams"],
    "Across all three sections. Full numbering runs from stream 1, natural gas feed, to stream 46, T-402 pumped reflux.",
    "A few stream numbers recur in every discussion. Stream 1 is natural gas feed, where feed inert fraction is set. Stream 15 is fresh syngas entering the loop. Stream 19 is converter feed and stream 20 is converter effluent, the pair that defines single-pass conversion. Stream 23 is separator vapor, stream 26 is purge, and stream 27 is recycle, the three streams of the purge split. Stream 25 is crude methanol entering refining, stream 32 is light ends, stream 35 is topped crude entering T-402, and stream 43 is refined methanol product.\n\nLearning these addresses makes the Inspector and tables readable. A variable name that begins with a stream number is a property of that stream, such as its flow, temperature, pressure, or a species mole fraction. Selecting the stream on the diagram shows the same values in context.")
  );

  ENTRIES.push(
  E("Equation-oriented (EO) modeling",
    ["equation-oriented", "EO"],
    "Whole plant: 776 variables and 662 equations solved simultaneously, with 114 pinned inputs at the base case.",
    "Equation-oriented modeling writes every unit, stream, and stage balance as equations and solves them all at once as one system. There is no fixed calculation order and no guessing a recycle stream, solving around the loop, and iterating until the guess matches. The solver finds values for all variables that satisfy all equations together, to a small residual.\n\nThe practical gift is specification freedom. Because no unit owns a fixed input and output direction, a calculated result such as product purity can be pinned and an input such as reflux released, and the same equations answer the reversed question. That pin-and-swap freedom is what the whole workspace is built to teach."),
  E("Degrees of freedom (DOF)",
    ["degrees of freedom", "DOF"],
    "Header pill and Model and Parity dialog. The base plant has 776 variables, 662 equations, and 114 pins, so DOF equals zero.",
    "Degrees of freedom, abbreviated DOF, count how many independent values must be fixed before every other value follows from the equations. Let N<sub>var</sub> be the number of variables and N<sub>eq</sub> be the number of independent equations; DOF equals N<sub>var</sub> minus N<sub>eq</sub>. Here 776 minus 662 gives 114, and 114 pinned inputs bring the remaining DOF to zero, an exactly specified plant.\n\nDOF is the specification budget. Pinning one more value without releasing another over-specifies the plant and generally contradicts the equations. Releasing without pinning under-specifies it, leaving a family of solutions. Pin-and-swap keeps the budget balanced while changing the question, which is why the header pill watches DOF at all times."),
  E("Pin-and-swap",
    ["pin-and-swap", "pin and swap"],
    "Inspector variable rows. Example: pin stream 43 purity and release T-402 reflux ratio.",
    "A pin fixes a variable at a chosen value, counting against the specification budget. Pin-and-swap pins a calculated variable, a value the equations currently determine, while releasing one previously pinned input to be calculated instead. Degrees of freedom stay at zero, so the plant remains exactly specified while the question reverses: instead of asking what purity a reflux gives, you ask what reflux a purity needs.\n\nCandidate releases are ranked by adjoint elasticity, so the swap list shows which inputs can actually move the target. Blocked candidates cannot move it at all, often for structural reasons, such as a feed flow trying to set a downstream purity. A good swap is therefore both a modeling move and a lesson in plant structure."),
  E("Pinned input and Active Inputs",
    ["pinned input", "Active Inputs", "pin"],
    "Blue values with a pin marker on the diagram and in the Inspector. The Active Inputs button lists all current pins.",
    "A pinned input is a variable fixed at a chosen value: a feed flow, a reflux ratio, a temperature, a composition. Pins state the operating question the solve answers. At the base case 114 pins exactly specify the plant. Editing a pinned value re-solves the whole plant at zero degrees of freedom, and the Active Inputs list shows every pin currently in force so a changed specification is never hidden.\n\nPins are not all equal. Some are physical operating choices, some are feed specifications, and some are model parameters. The group label on each candidate keeps those apart. Reset returns every pin to the verified base case, which is the reference every scenario delta is measured against."),
  E("Calculated variable",
    ["calculated variable", "calculated"],
    "Dark gray values in the Inspector and variable lists, read-only until pinned in a swap.",
    "A calculated variable is a value the equations determine from the current pins: a stream composition, a duty, a stage temperature. It is shown read-only because editing it directly would over-specify the plant. To set it to a chosen value, pin it and release a pinned input in a swap, letting the solver find the input that delivers it.\n\nCalculated does not mean unimportant. Product purity, carbon yield, and reboiler duty are calculated at the base case and are the quantities engineers care about most. The pin and calculated distinction is about who chooses the value, the engineer or the equations, and pin-and-swap lets that choice move."),
  E("Inspector",
    ["Inspector", "Context inspector"],
    "Panel beside the diagram. Selecting a stream badge, stream line, or unit loads it here.",
    "The Inspector shows the selected stream or unit in detail. For a stream it lists total flow, temperature, pressure, composition on mole or component basis, and the variables that can be pinned. For a unit it lists unit variables, connected streams, and for T-402 the stage variables behind the profile. Blue pinned values can be edited; dark gray calculated values can be pinned through a swap.\n\nThe Inspector is where diagram reading becomes engineering. The badge locates a stream, and the Inspector judges it: composition, specification status, and sensitivity of targets to candidate levers. Scenario Inspect buttons land here with a state already applied, so a chart point can be examined as a full plant condition."),
  E("Stream Table",
    ["Stream Table", "stream table"],
    "Bottom drawer, first tab. One row per stream, streams 1 to 46.",
    "The Stream Table is the plant in rows: each stream with its section, total molar flow F in kmol/h, temperature, pressure in kPa, and species columns. A basis toggle switches species columns between mole fractions, dimensionless, and component molar flows in kmol/h. The table is the audit surface for the diagram: every badge number can be checked here, and streams without badges still appear.\n\nRead across a row for one stream state and down a species column to follow that species through the plant. Methanol mole fraction climbing through refining, or inert fraction climbing around the loop, is visible as a column pattern. Sorting attention by section keeps the three plant areas distinct."),
  E("Unit Ops table",
    ["Unit Ops", "unit operations"],
    "Bottom drawer, second tab. One row per unit with connected streams and pinned inputs.",
    "The Unit Ops table lists equipment rather than streams: each unit, its section, its connected streams, its pinned inputs, and its unit variables. It answers the equipment question that the Stream Table cannot: what is specified on this unit, and what does the solve calculate for it.\n\nUse it to audit specification. If a column behaves unexpectedly, the table shows whether reflux, boilup, or a feed specification is pinned and at what value. Auxiliary equipment such as condensers and reboilers belongs to its column, matching how selecting those glyphs inspects the owning unit."),
  E("Plotter sweep",
    ["Plotter", "Run sweep", "sweep"],
    "Bottom drawer, third tab. One pinned input is swept on the horizontal axis and calculated variables are recorded.",
    "A sweep varies one pinned input across a range and re-solves the plant at each point, recording chosen calculated variables. The horizontal axis is the swept input in its own units, the vertical axis is a recorded variable, and an optional second trace uses the right axis. Running a sweep does not change the plant state: pins and values stay exactly as they were.\n\nSweeps turn a point answer into a shape. Curvature shows where a response steepens, flattens, or turns, which a single sensitivity number cannot. Points that fail to converge are information about the feasible range, not plotting errors. Choose sweep ranges inside practical spans first, then widen deliberately."),
  E("What-If Studio",
    ["What-If Studio"],
    "Second workspace mode beside Flowsheet. Three scenarios: Grade Switching, Feedstock Drift, and Utility and Carbon.",
    "The What-If Studio is the scenario workspace. Each scenario pins a product specification and varies one family of questions: grade in Scenario 1, feed quality and load in Scenario 2, and prices in Scenario 3. Live plant state readouts follow every solve in either mode, and Inspect buttons apply a scenario state to the full flowsheet for examination in the Inspector.\n\nThe studio and the flowsheet are two views of one plant model, not two models. Scenario charts read converged solves or verified checkpoints, and applying a point re-solves the same equations the diagram shows. Moving between modes is moving between a question and the plant that answers it."),
  E("Residual and convergence",
    ["residual", "converged", "convergence"],
    "Live plant state readout, largest equation residual, and scenario notes stating residual below a stated tolerance.",
    "A residual is how far an equation is from being satisfied at the current values. For each equation, the residual is the left side minus the right side, scaled so equations with different units can be compared. The largest scaled residual is reported: when it falls below a small tolerance, the solve is converged and every balance and equilibrium relation holds at once.\n\nConvergence is a statement about the equations, not about the plant being operable. A converged cell can still cross an operating limit, and a failed cell means the solver found no consistent state for those specifications, which often marks a genuinely infeasible corner. Scenario checkpoints state their residual tolerance so chart points can be trusted as solves, not sketches."),
  E("Model and Parity",
    ["Model and Parity", "Model & Parity", "parity"],
    "Header status pill opens the dialog: system dimensions, verified steady-state parity, and model boundary.",
    "Parity means agreement with a verified reference. The dialog reports system size, 776 variables, 662 equations, and 114 base pins, and the base-case differences from verified values: product purity agreement near five parts in ten billion and a largest scaled residual near zero. A swap round-trip check pins and releases a value and confirms the plant returns to the same state.\n\nParity numbers bound how much trust the workspace has earned. They verify the base case and the specification machinery, not every scenario point, which is why scenario notes state their own convergence. The model boundary section states what the twin is: a steady-state model of this 46-stream plant, with T-401 at input-output level and T-402 tray by tray."),
  E("BLT decomposition",
    ["BLT decomposition", "BLT Decomposition", "structural analysis"],
    "Inside the solver. The plant equations form 203 blocks, with the largest block holding 250 coupled variables.",
    "BLT stands for block lower triangular. BLT decomposition orders equations and variables so the system forms blocks that can be solved in sequence: each block depends only on earlier blocks and on itself. Small blocks solve quickly and a failure localizes to one block. The largest block marks where coupling is genuinely simultaneous, here the recycle loop and refining section acting together.\n\nThe decomposition is structural analysis: it reads which variables appear in which equations, before any numbers are solved. It explains why some swaps are blocked. If a target sits in a block that a candidate input cannot reach, no value of that input will move the target, whatever the sensitivity arithmetic suggests."),
  E("MESH equations",
    ["MESH", "NRTL MESH"],
    "Refining column T-402, 60 stages with feed on stage 40.",
    "MESH names the four equation families written on every distillation stage. M is material balance: flows in equal flows out for each species. E is equilibrium: vapor and liquid leaving a stage are related by vapor-liquid equilibrium. S is summation: mole fractions on a stage sum to one. H is enthalpy balance: heat in equals heat out, which sets stage temperature and internal flows.\n\nTogether the MESH equations couple composition, temperature, liquid flow, and vapor flow on all 60 stages at once. That coupling is why reflux changes propagate through the whole profile. NRTL MESH adds the activity coefficient model of its own entry for the liquid phase equilibrium relation."),
  E("NRTL activity coefficients",
    ["NRTL"],
    "Liquid phase of refining column T-402, in the equilibrium relation of each stage.",
    "NRTL stands for non-random two-liquid, an activity coefficient model for non-ideal liquid mixtures. An activity coefficient, dimensionless, corrects the ideal-mixture assumption: it multiplies a liquid mole fraction to give the effective escaping tendency of that species into vapor. Methanol and water attract and repel each other unevenly, so their activity coefficients depart from one and vary with composition and temperature.\n\nEquilibrium on each T-402 stage uses these coefficients, so NRTL sets how much separation each tray can deliver. A poor activity model would misplace the purity wall. The calibrated tray efficiency absorbs remaining mismatch at the base case, which is why both numbers are reported together in the model boundary."),
  E("Murphree efficiency",
    ["Murphree efficiency", "Murphree tray efficiency", "Murphree vapor efficiency"],
    "Every stage of refining column T-402. The calibrated value is 0.79308685, dimensionless.",
    "Murphree efficiency measures how close a real tray comes to equilibrium. Let the actual vapor composition change across a tray be the leaving vapor mole fraction minus the entering vapor mole fraction, both in mol/mol, and let the equilibrium change be the change that would occur if leaving vapor were in equilibrium with leaving liquid. Efficiency is the actual change divided by the equilibrium change, dimensionless, between zero and one.\n\nA value near 0.79 means each tray delivers about four fifths of its equilibrium separation. Lower efficiency, from fouling or damage, steepens the reflux cost of purity. The value here is calibrated so the model reproduces base product purity, so it carries both tray physics and model mismatch in one number."),
  E("McCabe-Thiele construction",
    ["McCabe-Thiele"],
    "Textbook Guide Module 2, applied to the rectifying and stripping sections of T-402.",
    "McCabe-Thiele is a graphical stage-counting construction for binary distillation. The equilibrium curve relates vapor and liquid mole fractions, operating lines relate passing streams from material balances, and stepping between them counts theoretical stages under constant molar overflow, the assumption that molar liquid and vapor flows are constant within a section.\n\nIts value here is insight before arithmetic. Near pure methanol the equilibrium curve approaches the diagonal, so steps shrink and many stages buy little composition: the purity wall in one picture. The 60-stage MESH model then does the rigorous work with variable flows, enthalpy balances, and tray efficiency. The construction explains the shape; the model prices it."),
  E("Sequential-modular simulation",
    ["sequential-modular"],
    "Textbook Guide Module 1, contrasted with the equation-oriented approach of this workspace.",
    "Sequential-modular simulation calculates units one at a time in flowsheet order, each unit module taking inlet streams and producing outlet streams. Recycle loops need a tear stream: guess its values, calculate around the loop, compare the result with the guess, and iterate until they match. Specification direction is fixed by the modules, so inputs are inputs and outputs are outputs.\n\nThe contrast explains the workspace design. Equation-oriented solving removes the tear iteration and the fixed direction, at the cost of solving one large coupled system. Neither approach changes the plant equations. They differ in how specification questions can be asked, and pin-and-swap is only natural in the equation-oriented form."),
  E("Span-normalized sensitivity E_k",
    ["span-normalized", "E_k", "practical span", "operating span"],
    "Inspector swap candidates and adjoint rankings. The subscript k names the candidate input.",
    "The symbol E<sub>k</sub> is the span-normalized elasticity of candidate k, dimensionless. A practical span is the range over which an input can realistically move, in the input units. E<sub>k</sub> is the change in a pin target, measured in units of the target scale, when candidate k moves across its whole practical span. The scenario charts call the same quantity S.\n\nNormalization is what makes ranking fair. A derivative alone rewards inputs measured in tiny units. Span normalization asks the operational question: if I use all the movement this lever realistically has, how much target movement do I get. Weak and blocked buckets in the swap list are E<sub>k</sub> judgments: too small to matter, or structurally unable to move the target."),
  E("Low sensitivity and blocked candidates",
    ["Low sensitivity here", "Blocked", "singular"],
    "Inspector swap candidate list, grouped below the active candidates.",
    "When you pin a calculated target, candidate inputs to release are sorted into buckets. Active candidates move the target enough to be useful. Low sensitivity candidates move it only slightly across their whole span, so holding the target with them would demand unrealistic moves. Blocked candidates cannot move the target at all, because the equation structure gives them no path to it, a structural singularity rather than a small number.\n\nThe buckets prevent a common modeling error: forcing a swap through a lever that cannot carry it, then blaming the solver for failing. Reading why a candidate is blocked teaches plant structure. A feed flow blocked from setting product purity is telling you purity is decided in the column."),
  E("Calibration parameter",
    ["calibration", "Model & Calibration", "model parameter"],
    "Model and Calibration drawer, listing parameters with current values, verified base values, and allowed ranges.",
    "A calibration parameter is a number inside the model equations that was fitted so the model reproduces verified plant behavior: tray efficiency, wash-water ratio, heat-loss fraction, kinetic ratios, and similar quantities. Each carries units or is dimensionless, a verified base value, and an allowed range. Editing one re-solves the plant, and the drawer flags the model as modified until it is reset to the verified base.\n\nCalibration parameters describe the plant; they are not operating levers. Their adjoint elasticity shows which physical assumptions an answer depends on, which is diagnostic gold and operationally hands-off. Keeping them visibly separate from unit levers is what stops a sensitivity ranking from recommending that an operator turn the tray efficiency.")
  );

  ENTRIES.push(
  E("Utility and Carbon-Price Volatility",
    ["utility and carbon-price volatility", "carbon-price volatility"],
    "What-If Studio, Scenario 3. Prices move by slider; frontier points are converged solves at Grade AA purity.",
    "Volatility means prices move enough, often enough, that an operating point chosen for one price set is wrong for another. Scenario 3 holds the plant physics fixed as an iso-spec frontier and moves three prices: natural gas in dollars per tonne, utility energy in dollars per gigajoule, and carbon in dollars per tonne of carbon dioxide emitted. The optimum purge ratio and net margin respond without any new solve, because each frontier point already carries its energy, yield, feed, and emission terms.\n\nThe lesson is separation of concerns. Engineers own the frontier: what yield and energy combinations the plant can deliver at specification. Markets and policy own the tangent: which point is worth running today. A robust purge policy is one whose margin stays near the optimum across the price range the plant actually faces, not only at one forecast price set.")
  );

  // ---------- registry lookup ----------
  var byKey = {};
  var aliasList = []; // {key, entry, alias} longest first
  function normalize(s) {
    return String(s == null ? "" : s).toLowerCase()
      .replace(/₂/g, "2").replace(/₃/g, "3").replace(/₄/g, "4")
      .replace(/φ/g, "phi").replace(/ψ/g, "psi")
      .replace(/&/g, " and ")
      .replace(/[^a-z0-9]+/g, " ").trim().replace(/\s+/g, " ");
  }
  function indexEntry(entry) {
    var names = [entry.term].concat(entry.aliases || []);
    names.forEach(function (name) {
      var key = normalize(name);
      if (!key) return;
      if (!byKey[key]) byKey[key] = entry;
      aliasList.push({ key: key, entry: entry, alias: name });
    });
  }
  ENTRIES.forEach(indexEntry);
  function sortAliases() {
    aliasList.sort(function (a, b) { return b.key.length - a.key.length; });
  }
  sortAliases();
  function findEntry(name) {
    if (!name) return null;
    var key = normalize(name);
    if (byKey[key]) return byKey[key];
    // Tolerate a trailing parenthetical or unit note.
    var stripped = key.replace(/\s+(dimensionless|mol mol|kmol h)$/, "");
    return byKey[stripped] || null;
  }
  // Longest alias contained in text, on word boundaries.
  function matchInText(text, proseOnly) {
    var hay = " " + normalize(text) + " ";
    for (var i = 0; i < aliasList.length; i++) {
      var a = aliasList[i];
      if (proseOnly && !a.entry.prose) continue;
      if (!proseOnly && !a.entry.label) continue;
      if (proseOnly && a.key.length < 5) continue;
      if (hay.indexOf(" " + a.key + " ") !== -1) return a;
    }
    return null;
  }

  // ---------- portal ----------
  var GRACE_MS = 225;
  var OPEN_MS = 400;
  var WARM_MS = 120;
  var WARM_WINDOW_MS = 300;
  var portal = null, anchor = null, pinnedOpen = false;
  var closeTimer = null, pointerInPortal = false;
  var openTimer = null, pendingEl = null, stage = 0;
  var currentEntry = null, lastPeekAt = 0, lastHideAt = 0;
  var hintsEnabled = true, dragSuppress = false;
  var downPos = null, lastPointerType = "mouse";
  // Anchor of the last explicit dismissal (close button, Escape,
  // outside click, tab/rung switch). Hover and focusin must not
  // re-show that same anchor until the pointer leaves it or a
  // different trigger is used: returning focus to the anchor on
  // close, and the browser re-firing mouseover for the element
  // exposed when the portal hides, both re-opened the popover
  // after an explicit close (P15 majors at 1440x900).
  var suppressedAnchor = null;
  // Global re-show cooldown (epoch milliseconds) set by an explicit
  // hide: hiding the portal exposes whatever sits behind it and the
  // browser fires mouseover for that element; when it is a different
  // glossary trigger, the per-anchor suppression above did not stop
  // it re-opening the popover at once (the Escape/.gp-close race in
  // the r2 findings). Until suppressUntil, hover and focusin show()
  // calls for ANY trigger are blocked; a click (a pinned show) or a
  // mousemove after the cooldown expires resets it.
  var suppressUntil = 0;
  var esc = function (s) {
    return String(s).replace(/[&<>"]/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;",
               '"': "&quot;" }[c];
    });
  };
  var CSS = [
    ".gp-portal{position:fixed;z-index:360;width:min(420px,calc(100vw - 24px));",
    "max-height:min(74dvh,660px);overflow:auto;overscroll-behavior:contain;",
    "transition:width 150ms ease-out,max-height 150ms ease-out}",
    ".gp-portal.gp-stage1{width:min(280px,calc(100vw - 24px));",
    "max-height:140px;overflow:hidden}",
    ".gp-portal.gp-stage1 h3{font-size:15px}",
    ".gp-portal.gp-stage1 .gp-peek{margin:0}",
    ".gp-expand-bar{display:block;width:100%;margin-top:8px;padding:6px 2px 0;",
    "border:none;border-top:1px solid var(--line,#c9d1dc);background:none;",
    "color:var(--muted,#5b6470);font-size:12px;text-align:left;cursor:pointer}",
    ".gp-shrink{position:absolute;top:6px;right:46px;border:none;",
    "background:none;color:var(--muted,#5b6470);font-size:18px;",
    "line-height:1;min-width:36px;min-height:36px;cursor:pointer}",
    ".gp-shrink-bar{display:block;width:100%;margin-top:8px;padding:6px 2px 0;",
    "border:none;border-top:1px solid var(--line,#c9d1dc);background:none;",
    "color:var(--muted,#5b6470);font-size:12px;text-align:left;cursor:pointer}",
    "background:var(--panel,#fff);color:var(--ink,#23272e);",
    "border:1px solid var(--line,#c9d1dc);border-radius:12px;",
    "box-shadow:0 16px 44px rgba(20,30,50,.30);padding:14px 16px 12px;",
    "font-size:14px;line-height:1.55;scrollbar-gutter:stable}",
    ".gp-portal[hidden]{display:none}",
    ".gp-portal h3{margin:0 34px 4px 0;font-size:16.5px;line-height:1.3}",
    ".gp-where{margin:0 0 8px;color:var(--muted,#5b6470);font-size:12.5px}",
    ".gp-where b{color:var(--ink,#23272e)}",
    ".gp-portal p{margin:0 0 9px}",
    ".gp-portal p:last-child{margin-bottom:2px}",
    ".gp-close{position:absolute;top:6px;right:8px;border:none;",
    "background:none;color:var(--muted,#5b6470);font-size:20px;",
    "line-height:1;min-width:36px;min-height:36px;cursor:pointer}",
    ".gp-close:hover{color:var(--ink,#23272e)}",
    ".gp-trigger{border-bottom:1.5px dotted var(--blue,#1456c8);",
    "cursor:help}",
    ".gp-trigger:hover,.gp-trigger:focus-visible{color:var(--blue-dark,#0d3f96)}",
    "[data-gloss-term]{cursor:help}",
    "button[data-gloss-term],a[data-gloss-term]{cursor:pointer}",
    "svg text[data-gloss-term]{cursor:help}",
    "@media (prefers-reduced-motion:reduce){.gp-portal{scroll-behavior:auto}}"
  ].join("\n");

  function ensurePortal() {
    if (portal) return portal;
    if (!document.getElementById("gp-style")) {
      var style = document.createElement("style");
      style.id = "gp-style";
      style.textContent = CSS;
      document.head.appendChild(style);
    }
    portal = document.createElement("div");
    // Carry the standard glossary-popover markers alongside the
    // gp-portal class so lifecycle probes that look for
    // .glossary-popover / [data-glossary-popover] see this portal
    // open (the "purity wall" hover was reported as no-open because
    // only the legacy #glossary-tooltip was recognised).
    portal.className = "gp-portal glossary-popover";
    portal.setAttribute("data-glossary-popover", "");
    portal.id = "glossary-popover-portal";
    portal.setAttribute("role", "dialog");
    portal.setAttribute("aria-label", "Glossary definition");
    portal.tabIndex = -1;
    portal.hidden = true;
    document.body.appendChild(portal);
    portal.addEventListener("mouseenter", function () {
      pointerInPortal = true;
      cancelClose();
    });
    portal.addEventListener("mouseleave", function () {
      pointerInPortal = false;
      scheduleClose();
    });
    portal.addEventListener("focusin", cancelClose);
    portal.addEventListener("focusout", function (event) {
      if (!portal.contains(event.relatedTarget) &&
          event.relatedTarget !== anchor) scheduleClose();
    });
    // Wheel and touch scrolling inside the portal read the entry;
    // they must not bubble into page or diagram zoom handlers.
    portal.addEventListener("wheel", function (event) {
      event.stopPropagation();
    }, { passive: true });
    portal.addEventListener("click", function (event) {
      var btn = event.target && event.target.closest
        ? event.target.closest("[data-gp-action]") : null;
      if (!btn) return;
      var act = btn.getAttribute("data-gp-action");
      if (act === "expand" && anchor) show(anchor, true);
      else if (act === "shrink" && anchor) show(anchor, false);
      else if (act === "close") hide(true, true);
    });
    return portal;
  }
  function cancelClose() {
    if (closeTimer) { clearTimeout(closeTimer); closeTimer = null; }
  }
  function scheduleClose() {
    if (pinnedOpen || pointerInPortal) return;
    cancelClose();
    closeTimer = setTimeout(function () { hide(false); }, GRACE_MS);
  }
  function position() {
    if (!portal || portal.hidden || !anchor) return;
    var r = anchor.getBoundingClientRect();
    var w = portal.offsetWidth, h = portal.offsetHeight;
    var left = Math.min(Math.max(8, r.left),
                        Math.max(8, window.innerWidth - w - 8));
    var top = r.bottom + 8;
    // P5 F2: flip below the anchor when top space is under 120 px,
    // and clamp to the viewport with an 8 px margin on all sides.
    if (r.top < 120) top = r.bottom + 8;
    if (top + h > window.innerHeight - 8) {
      top = Math.max(8, r.top - h - 8);
    }
    top = Math.min(Math.max(8, top),
                   Math.max(8, window.innerHeight - h - 8));
    portal.style.left = left + "px";
    portal.style.top = top + "px";
  }
  var hoverTimer = null;
  function peekText(entry) {
    var first = (entry.body || "").split(/\n\n+/)[0] || "";
    var plain = first.replace(/<[^>]+>/g, " ")
      .replace(/&[a-z]+;/g, " ").replace(/\s+/g, " ").trim();
    var parts = plain.match(/[^.!?]+[.!?]+/g) || [plain];
    var out = parts.slice(0, 2).join(" ").trim();
    if (out.length > 220) out = out.slice(0, 217).trim() + "...";
    return out;
  }
  function renderPortal(el, entry, pinned) {
    stage = pinned ? 2 : 1;
    currentEntry = entry;
    portal.classList.toggle("gp-stage1", !pinned);
    portal.classList.toggle("gp-stage2", !!pinned);
    portal.setAttribute("data-gp-stage", String(stage));
    if (pinned) {
      var paras = entry.body.split(/\n\n+/).map(function (t) {
        return "<p>" + t + "</p>";
      }).join("");
      portal.innerHTML =
        '<button class="gp-shrink" type="button" data-gp-action="shrink" ' +
        'aria-label="Shrink to summary">-</button>' +
        '<button class="gp-close" type="button" data-gp-action="close" ' +
        'aria-label="Close definition">&times;</button>' +
        "<h3>" + esc(entry.term) + "</h3>" +
        (entry.where
          ? '<p class="gp-where"><b>Where it sits.</b> ' +
            esc(entry.where) + "</p>" : "") + paras +
        '<button class="gp-shrink-bar" type="button" ' +
        'data-gp-action="shrink">Shrink to summary</button>';
    } else {
      lastPeekAt = Date.now();
      var label = lastPointerType === "touch"
        ? "Tap to expand (full explanation & math)" 
        : "Click to expand (full explanation & math)";
      portal.innerHTML =
        '<button class="gp-close" type="button" data-gp-action="close" ' +
        'aria-label="Close definition">&times;</button>' +
        "<h3>" + esc(entry.term) + "</h3>" +
        '<p class="gp-peek">' + esc(peekText(entry)) + "</p>" +
        '<button class="gp-expand-bar" type="button" ' +
        'data-gp-action="expand">' + label +
        " &middot; Esc / x</button>";
    }
    portal.setAttribute("aria-label", "Definition: " + entry.term);
    portal.hidden = false;
    portal.style.display = "";
    portal.style.visibility = "";
    portal.style.pointerEvents = "";
    portal.removeAttribute("aria-hidden");
    portal.scrollTop = 0;
    el.setAttribute("aria-expanded", "true");
    el.setAttribute("aria-describedby", portal.id);
    position();
  }
  function cancelOpen() {
    if (openTimer) { clearTimeout(openTimer); openTimer = null; }
    pendingEl = null;
  }
  function scheduleOpen(el) {
    if (!hintsEnabled || dragSuppress) return false;
    if (anchor === el && isOpen()) { cancelClose(); return true; }
    cancelOpen();
    pendingEl = el;
    var warm = (Date.now() - lastHideAt <= WARM_WINDOW_MS) ||
               (lastPeekAt && Date.now() - lastPeekAt <= WARM_WINDOW_MS);
    var delay = warm ? WARM_MS : OPEN_MS;
    var startX = lastMoveX, startY = lastMoveY;
    openTimer = setTimeout(function () {
      openTimer = null;
      // Stationary check: large pointer travel during the delay
      // resets intent, so a fast traverse never fires a bubble.
      if (Math.abs(lastMoveX - startX) > 24 ||
          Math.abs(lastMoveY - startY) > 24) {
        scheduleOpen(el);
        return;
      }
      pendingEl = null;
      show(el, false);
    }, delay);
    return true;
  }
  var lastMoveX = 0, lastMoveY = 0;
  function revalidateHover() {
    // A fast pointer traverse fires mouseover for every trigger it
    // crosses, and a re-render can replace the anchor node mid-hover;
    // either race can leave a popover whose entry is not the trigger
    // now under the pointer (seen at 1440x900 on the Scenario 1
    // "purity wall" trigger). Once the pointer rests, re-show the
    // trigger actually hovered so popover and trigger always match.
    var el = document.querySelector(
      "[data-gloss-term]:hover, [data-glossary]:hover");
    if (el && el !== anchor && !(portal && portal.contains(el))) {
      scheduleOpen(el);
    }
  }
  function show(el, pinned) {
    if (pinned) {
      // A click is fresh, explicit intent: reset the cooldown.
      suppressUntil = 0;
    } else if (Date.now() < suppressUntil) {
      return false;
    }
    if (!pinned && suppressedAnchor && el === suppressedAnchor) {
      return false;
    }
    if (suppressedAnchor && el !== suppressedAnchor) {
      suppressedAnchor = null;
    }
    var entry = findEntry(el.getAttribute("data-gloss-term") ||
                          el.getAttribute("data-glossary"));
    if (!entry) return false;
    ensurePortal();
    cancelClose();
    if (anchor && anchor !== el) {
      anchor.setAttribute("aria-expanded", "false");
    }
    anchor = el;
    pinnedOpen = !!pinned;
    cancelOpen();
    renderPortal(el, entry, pinned);
    if (hoverTimer) clearTimeout(hoverTimer);
    if (!pinned) hoverTimer = setTimeout(revalidateHover, 500);
    return true;
  }
  function hide(returnFocus, explicit) {
    // Only explicit dismissals suppress re-show; a grace-timer
    // mouseout close must let a fresh hover re-open the popover.
    if (explicit) {
      if (anchor) suppressedAnchor = anchor;
      suppressUntil = Date.now() + 300;
    }
    cancelClose();
    cancelOpen();
    lastHideAt = Date.now();
    stage = 0;
    currentEntry = null;
    // Cancel the pending hover revalidation, otherwise it can
    // re-show the popover after an explicit close (Escape, tab
    // change, tour step) while the pointer still rests on the
    // trigger.
    if (hoverTimer) { clearTimeout(hoverTimer); hoverTimer = null; }
    var was = anchor;
    if (portal) {
      portal.hidden = true;
      // Belt and braces: an explicit close must leave nothing that
      // can be hit-tested or painted, even if a later stylesheet
      // overrides the [hidden] rule for .gp-portal.
      portal.style.display = "none";
      portal.style.visibility = "hidden";
      portal.style.pointerEvents = "none";
      portal.setAttribute("aria-hidden", "true");
      portal.innerHTML = "";
    }
    if (was) {
      was.setAttribute("aria-expanded", "false");
      was.removeAttribute("aria-describedby");
    }
    anchor = null;
    pinnedOpen = false;
    pointerInPortal = false;
    if (returnFocus && was && was.focus) was.focus();
  }
  function isOpen() { return !!(portal && !portal.hidden); }
  // P5 F2: close on tab change and on tour step change.
  // P15: the same dismissal covers mode tabs, rung links, persona
  // pills and any role=tab control, hash-route changes (the P17
  // shell routes tabs through location.hash), and progressive
  // rung/stage changes recorded on body attributes.
  document.addEventListener("click", function (ev) {
    if (ev.target && ev.target.closest &&
        ev.target.closest("[data-p17-tab],[data-mode]," +
          "#eo-explainer-trigger,#eo-help-trigger,#col-optimize," +
          "#mode-studio," +
          "[data-rung-link],[data-tour-persona],[role='tab']")) {
      hide(false, true);
    }
  });
  document.addEventListener("eo-tour-beat", function () { hide(false, true); });
  window.addEventListener("hashchange", function () { hide(false, true); });
  if (global.MutationObserver && document.body) {
    new MutationObserver(function (records) {
      for (var i = 0; i < records.length; i++) {
        if (records[i].attributeName === "data-rung" ||
            records[i].attributeName === "data-stage") {
          hide(false, true);
          break;
        }
      }
    }).observe(document.body,
               { attributes: true,
                 attributeFilter: ["data-rung", "data-stage"] });
  }

  // ---------- annotation ----------
  var LABEL_SELECTOR = [
    "h1", "h2", "h3", "h4", "button", "th", "summary", "label",
    ".kpi-label", ".fact-label", ".axis-title", ".chart-title",
    ".bar-label", ".drawer-tab", ".fact-value", "svg text"
  ].join(",");
  var SKIP_SELECTOR = [
    "#glossary-popover-portal", ".glossary-portal", "#tutorial-player",
    ".tutorial-player", "script", "style", "textarea", "input",
    "select", "option", "[data-no-glossary]", ".mode-switch",
    "#vitals-pill", ".tutorial-launcher"
  ].join(",");
  var proseCounts = {};
  var MAX_PROSE_PER_TERM = 2;

  function skipped(el) {
    return !el || (el.closest && el.closest(SKIP_SELECTOR));
  }
  function tagElement(el, entry) {
    el.setAttribute("data-gloss-term", entry.term);
    el.setAttribute("aria-haspopup", "dialog");
    el.setAttribute("aria-expanded", "false");
    if (el.classList) el.classList.add("gp-annotated");
  }
  function annotateLabels(root) {
    var count = 0;
    var els = root.querySelectorAll
      ? root.querySelectorAll(LABEL_SELECTOR) : [];
    Array.prototype.forEach.call(els, function (el) {
      if (skipped(el) || el.hasAttribute("data-gloss-term")) return;
      // A heading or button that contains controls is a container,
      // not a label; its children get their own pass.
      if (el.tagName !== "LABEL" && el.querySelector &&
          el.querySelector("input,select,textarea")) {
        return;
      }
      var text = (el.textContent || "").trim();
      if (!text || text.length > 140) return;
      if (/^(pin|undo|reset|close)$/i.test(text)) return;
      if (el.tagName === "text" && text.length > 64 &&
          !(el.classList && (el.classList.contains("chart-title") ||
                             el.classList.contains("axis-title")))) {
        return;
      }
      var legacy = el.getAttribute && el.getAttribute("data-glossary");
      var entry = legacy ? findEntry(legacy) : null;
      if (!entry) {
        var m = matchInText(text, false);
        if (!m) return;
        // Short generic aliases only tag a label when the label is
        // short, so a long heading is not claimed by one word.
        if (m.key.length < 5 && normalize(text).length > 24) return;
        entry = m.entry;
      }
      tagElement(el, entry);
      count++;
    });
    return count;
  }
  function annotateLegacy(root) {
    var count = 0;
    if (!root.querySelectorAll) return 0;
    Array.prototype.forEach.call(
      root.querySelectorAll("[data-glossary]"), function (el) {
        if (skipped(el) || el.hasAttribute("data-gloss-term")) return;
        var entry = findEntry(el.getAttribute("data-glossary"));
        if (entry) { tagElement(el, entry); count++; }
      });
    return count;
  }
  // Wrap the first prose occurrences of each term. Text nodes only;
  // never inside labels, links, buttons, or SVG, where tagging the
  // element itself is the accessible form.
  function annotateProse(root) {
    if (!document.createTreeWalker || !root.querySelectorAll) return 0;
    var count = 0;
    var walker = document.createTreeWalker(root, 4 /* text */);
    var nodes = [];
    var node;
    while ((node = walker.nextNode())) nodes.push(node);
    nodes.forEach(function (textNode) {
      var parent = textNode.parentElement;
      if (!parent || skipped(parent)) return;
      if (parent.closest("button,a,label,h1,h2,h3,h4,th,summary,svg," +
                         "[data-gloss-term]")) return;
      var text = textNode.nodeValue;
      if (!text || text.trim().length < 12) return;
      var hay = " " + normalize(text) + " ";
      for (var i = 0; i < aliasList.length; i++) {
        var a = aliasList[i];
        if (!a.entry.prose || a.key.length < 6) continue;
        if ((proseCounts[a.entry.term] || 0) >= MAX_PROSE_PER_TERM) {
          continue;
        }
        if (hay.indexOf(" " + a.key + " ") === -1) continue;
        // Find the phrase in the original text. Aliases are plain
        // words, so a case-insensitive phrase search with flexible
        // separators covers hyphen and spacing variants.
        var pattern = a.alias.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
          .replace(/[\s_-]+/g, "[\\s_-]+");
        var re = new RegExp("\\b" + pattern + "\\b", "i");
        var m = re.exec(text);
        if (!m) continue;
        var span = document.createElement("span");
        span.className = "gp-trigger";
        span.tabIndex = 0;
        span.setAttribute("role", "button");
        span.textContent = m[0];
        tagElement(span, a.entry);
        var after = textNode.splitText(m.index);
        after.nodeValue = after.nodeValue.slice(m[0].length);
        parent.insertBefore(span, after);
        proseCounts[a.entry.term] =
          (proseCounts[a.entry.term] || 0) + 1;
        count++;
        break; // one wrap per text node keeps layout stable
      }
    });
    return count;
  }
  var annotating = false;
  function annotate(root, opts) {
    root = root || document.body;
    if (!root || annotating) return 0;
    annotating = true;
    try {
      var n = annotateLegacy(root) + annotateLabels(root);
      if (!opts || opts.prose !== false) n += annotateProse(root);
      return n;
    } finally {
      annotating = false;
    }
  }

  // ---------- events ----------
  function triggerOf(event) {
    var t = event.target;
    if (!t || !t.closest) return null;
    var el = t.closest("[data-gloss-term]");
    if (el && portal && portal.contains(el)) return null;
    return el;
  }
  function isLegacyGloss(el) {
    return el.hasAttribute("data-glossary") ||
      (el.classList && (el.classList.contains("gloss") ||
                        el.classList.contains("gp-trigger")));
  }
  function setHoverHints(on) {
    hintsEnabled = !!on;
    if (!hintsEnabled) { cancelOpen(); if (isOpen() && !pinnedOpen) hide(false); }
    var t = document.querySelector("[data-hover-hints-toggle]");
    if (t) t.setAttribute("aria-pressed", hintsEnabled ? "true" : "false");
    return hintsEnabled;
  }
  function init() {
    ensurePortal();
    if (init.done) return portal;
    init.done = true;
    // Hover Hints toggle: render into a shell slot when present,
    // and honour an external toggle or event from the shell.
    var slot = document.querySelector(
      "[data-hover-hints-slot],#hover-hints-slot");
    if (slot && !slot.querySelector("[data-hover-hints-toggle]")) {
      var toggle = document.createElement("button");
      toggle.type = "button";
      toggle.className = "gp-hints-toggle";
      toggle.setAttribute("data-hover-hints-toggle", "");
      toggle.setAttribute("aria-pressed", "true");
      toggle.textContent = "Hover Hints: On";
      toggle.addEventListener("click", function () {
        setHoverHints(!hintsEnabled);
        toggle.textContent = hintsEnabled
          ? "Hover Hints: On" : "Hover Hints: Off";
      });
      slot.appendChild(toggle);
    }
    document.addEventListener("click", function (event) {
      var t = event.target && event.target.closest
        ? event.target.closest("[data-hover-hints-toggle]") : null;
      if (t && !slot) setHoverHints(!hintsEnabled);
    });
    window.addEventListener("eo:hover-hints", function (event) {
      setHoverHints(!(event.detail && event.detail.enabled === false));
    });
    // Drag and pan suppression for the PFD.
    document.addEventListener("pointerdown", function (event) {
      lastPointerType = event.pointerType || "mouse";
      downPos = { x: event.clientX || 0, y: event.clientY || 0 };
    }, true);
    window.addEventListener("pointerup", function () {
      downPos = null;
      setTimeout(function () { dragSuppress = false; }, 150);
    }, true);
    window.addEventListener("pointercancel", function () {
      downPos = null;
      dragSuppress = false;
    }, true);
    ["eo:drag-start", "eo:pan-start"].forEach(function (type) {
      window.addEventListener(type, function () {
        dragSuppress = true;
        cancelOpen();
        if (isOpen() && !pinnedOpen) hide(false);
      });
      window.addEventListener(type.replace("start", "end"), function () {
        dragSuppress = false;
      });
    });

    // Capture phase: claim legacy data-glossary triggers before the
    // older glossary portal (z-index 320, closes on mouseout) also
    // opens underneath this one. Functional annotated controls,
    // such as scenario tabs, keep their click behavior.
    ["mouseover", "focusin"].forEach(function (type) {
      document.addEventListener(type, function (event) {
        var el = triggerOf(event);
        if (!el) return;
        if (type === "focusin" && el.tagName === "LABEL" &&
            /^(INPUT|SELECT|TEXTAREA)$/.test(event.target.tagName)) {
          return;
        }
        if (el.hasAttribute("data-glossary")) {
          event.stopPropagation();
        }
        if (type === "focusin") {
          if (anchor !== el) show(el, false);
          else cancelClose();
        } else if (anchor !== el) {
          scheduleOpen(el);
        } else cancelClose();
      }, true);
    });
    // Suppression ends as soon as the pointer genuinely moves over
    // anything that is not the suppressed anchor or the portal:
    // that movement is a fresh hover intent, while the re-show
    // races above (focus return, hit-test mouseover for the element
    // exposed when the portal hides) happen with no pointer travel.
    document.addEventListener("mousemove", function (event) {
      lastMoveX = event.clientX || 0;
      lastMoveY = event.clientY || 0;
      if (downPos) {
        var dx = lastMoveX - downPos.x, dy = lastMoveY - downPos.y;
        if (!dragSuppress && dx * dx + dy * dy > 36) {
          dragSuppress = true;
          cancelOpen();
          if (isOpen() && !pinnedOpen) hide(false);
        }
      }
      // Inside the cooldown a mousemove must not reset suppression:
      // the re-show races happen with no genuine pointer travel, and
      // a stray move inside the window would reopen the popover.
      // The first mousemove after the cooldown expires resets it.
      if (Date.now() < suppressUntil) return;
      if (suppressUntil) suppressUntil = 0;
      if (!suppressedAnchor) return;
      var t = event.target;
      if (t === suppressedAnchor ||
          (suppressedAnchor.contains && suppressedAnchor.contains(t)) ||
          (portal && portal.contains(t))) return;
      suppressedAnchor = null;
    }, true);
    document.addEventListener("mouseout", function (event) {
      var el = triggerOf(event);
      if (el && pendingEl === el) cancelOpen();
      if (el && el === suppressedAnchor &&
          !el.contains(event.relatedTarget)) suppressedAnchor = null;
      if (!el || anchor !== el || pinnedOpen) return;
      if (el.contains(event.relatedTarget)) return;
      if (portal && portal.contains(event.relatedTarget)) {
        cancelClose();
        return;
      }
      scheduleClose();
    });
    document.addEventListener("focusout", function (event) {
      var el = triggerOf(event);
      if (!el || anchor !== el || pinnedOpen) return;
      if (portal && portal.contains(event.relatedTarget)) return;
      scheduleClose();
    });
    document.addEventListener("click", function (event) {
      if (portal && portal.contains(event.target)) return;
      var el = triggerOf(event);
      if (el && isLegacyGloss(el)) {
        event.preventDefault();
        event.stopPropagation();
        if (lastPointerType === "touch" &&
            !(anchor === el && isOpen())) {
          // Single tap: Stage 1 peek first; a second tap expands.
          suppressedAnchor = null;
          show(el, false);
        } else if (anchor === el && pinnedOpen) hide(true, true);
        else if (anchor === el && isOpen() &&
                 lastPointerType === "touch") {
          suppressedAnchor = null;
          show(el, true);
        }
        else { suppressedAnchor = null; show(el, true); }
        return;
      }
      if (el) {
        // Functional control: let its own handler run, and do not
        // leave a popover covering the panel it just opened.
        hide(false, true);
        return;
      }
      if (isOpen()) hide(false, true);
    }, true);
    document.addEventListener("keydown", function (event) {
      if (event.key === "Escape" && isOpen()) {
        event.preventDefault();
        event.stopPropagation();
        // No focus return on Escape: returning focus to the
        // trigger fires focusin in the legacy glossary, which
        // immediately re-shows its tooltip for the same term.
        hide(false, true);
        return;
      }
      var el = triggerOf(event);
      if (!el) return;
      if ((event.key === "Enter" || event.key === " ") &&
          el.classList && el.classList.contains("gp-trigger")) {
        event.preventDefault();
        if (anchor === el && pinnedOpen) hide(true, true);
        else if (show(el, true)) {
          var close = portal.querySelector(".gp-close");
          if (close) close.focus();
        }
      } else if (event.key === "ArrowDown" && isOpen() &&
                 anchor === el) {
        event.preventDefault();
        portal.focus();
      }
    }, true);
    window.addEventListener("resize", function () {
      if (isOpen()) position();
    });
    window.addEventListener("scroll", function (event) {
      if (!isOpen()) return;
      if (portal.contains(event.target)) return; // reading scroll
      if (!anchor) { hide(false); return; }
      var r = anchor.getBoundingClientRect();
      if (r.bottom < 0 || r.top > window.innerHeight) hide(false);
      else position();
    }, { passive: true, capture: true });

    annotate(document.body);
    if (global.MutationObserver) {
      var queued = false;
      var observer = new MutationObserver(function (records) {
        var relevant = records.some(function (rec) {
          return !(portal && portal.contains(rec.target));
        });
        if (!relevant || queued) return;
        queued = true;
        setTimeout(function () {
          queued = false;
          annotate(document.body);
        }, 120);
      });
      observer.observe(document.body,
                       { childList: true, subtree: true });
    }
    return portal;
  }

  function register(entries) {
    (entries || []).forEach(function (entry) {
      ENTRIES.push(entry);
      indexEntry(entry);
    });
    sortAliases();
    return ENTRIES.length;
  }

  var api = {
    entries: ENTRIES,
    terms: function () {
      return ENTRIES.map(function (e) { return e.term; });
    },
    find: findEntry,
    matchInText: matchInText,
    normalize: normalize,
    annotate: annotate,
    register: register,
    show: show,
    hide: hide,
    isOpen: isOpen,
    init: init,
    graceMs: GRACE_MS,
    openMs: OPEN_MS,
    warmMs: WARM_MS,
    closeMs: GRACE_MS,
    stage: function () { return stage; },
    setHoverHints: setHoverHints,
    hoverHints: function () { return hintsEnabled; }
  };
  global.GlossaryPopovers = api;
  global.EOGlossaryPopovers = api;
  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  }
  if (typeof document !== "undefined") {
    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", init);
    } else {
      init();
    }
  }
})(typeof window !== "undefined" ? window : globalThis);

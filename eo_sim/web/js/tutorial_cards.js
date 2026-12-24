// Layer 1 guided-tutorial cards: one scannable card per step, in a
// direct peer voice. The complete module text for each step stays
// available in the collapsed Layer 2 details block built by
// tutorial.js, so no derivation or verified number is lost.
// Numbers here are copied from the module text and grounding data.
const g = (term, label) =>
  `<button class="gloss" type="button" data-glossary="${term}">` +
  `${label || term}</button>`;
const meoh = `<span class="math"><span class="chem">CH<sub>3</sub>OH</span></span>`;
const water = `<span class="math"><span class="chem">H<sub>2</sub>O</span></span>`;
const co2 = `<span class="math"><span class="chem">CO<sub>2</sub></span></span>`;

export const TUTORIAL_CARDS = {
  module1: [
    `<p>Why does product purity come out of the solve instead of going in as an input? You are looking at 765 variables, 662 equations, and exactly 103 ${g("degrees of freedom")} to specify.</p>
     <p>Press Run Step and watch stream 43 in the refining section. We pinned feed, temperature, pressure, splits, and reflux, so purity settled at 0.998511 mol/mol.</p>
     <p>That is the ${g("equation-oriented")} bargain: you choose the 103 specifications, and the equations decide everything else at once. Change the specification set, and you change the question.</p>`,
    `<p>Can you demand purer product and let the plant tell you what it costs? Yes, if you swap one ${g("pin")} for another and keep the count at 103.</p>
     <p>Run Step pins purity at 0.9986 mol/mol and releases T-402 reflux. Watch T-402 take the strain, just as reflux reaches 1.830 at 0.9995 mol/mol.</p>
     <p>We call that a ${g("pin-and-swap")}. Swap back, and purity returns with a round-trip error near 8.9e-16 mol/mol, so comparisons stay honest.</p>`,
    `<p>Why will the solver refuse some swaps before it even starts iterating? Because structure, not effort, decides whether a released variable can influence your target.</p>
     <p>Run Step screens every release candidate for the purity pin. Watch the candidate list: reflux is the sole active lever, separator temperature is weak, and 35 candidates are singular.</p>
     <p>Fresh feed flow is the classic trap. It sets plant scale, while purity is scale invariant, so ${g("structural analysis")} blocks that swap with a stated reason.</p>`,
    `<p>Once several swaps are allowed, which lever actually moves your target most? We rank candidates by ${g("adjoint elasticity")}, one transposed solve for the whole plant.</p>
     <p>Run Step opens the Plotter sweep. Watch the curve respond as the pinned input moves, then compare that slope with the elasticity ranking for purity.</p>
     <p>Reflux carries elasticity 0.0579 and stands alone among unit levers. Span normalisation lets you compare a temperature, a split, and a reflux ratio fairly.</p>`,
    `<p>How much should you trust these numbers, and where does the model stop? That boundary matters before you quote any result in a design discussion.</p>
     <p>Run Step opens Model and Parity. Watch the dimensions and residuals: base purity differs from the verified reference by only 4.9e-10 mol/mol.</p>
     <p>T-402 is a rigorous 60-stage ${g("NRTL MESH")} column, while T-401 stays at ${g("input-output level")}. Dynamics, ratings, and prices sit outside unless stated as assumptions.</p>`,
    `<p>Can you read the specification state straight off the flowsheet? Yes: blue pinned values accept edits, and dark calculated values accept a pin request.</p>
     <p>Run Step centres the synthesis loop on converter R-403. Watch the pin markers, then open a calculated value to see ranked release candidates and blocked reasons.</p>
     <p>We keep the same discipline in every scenario: name the pin, name the release, and check the residual. A result without that statement cannot be checked.</p>`,
  ],
  module2: [
    `<p>Why can 99.85 mol% pass a grade while 99.70 mol% fails it? Because buyers specify water by mass, and ${meoh} at 32.04 kg/kmol outweighs ${water} at 18.02 kg/kmol.</p>
     <p>Run Step sets the purity cursor to 0.9970 mol/mol. Watch the lever panel and grade labels: that point is 99.831 wt% and misses the ${g("IMPCA Grade AA")} water ceiling.</p>
     <table class="mini-table"><tr><th>Grade</th> <th>mol/mol</th> <th>wt%</th></tr>
     <tr><td>Fuel</td> <td>0.995</td> <td>99.718</td></tr>
     <tr><td>Grade AA</td> <td>0.9985</td> <td>99.916</td></tr>
     <tr><td>Ultra-pure</td> <td>0.9995</td> <td>99.972</td></tr></table>`,
    `<p>Why does each extra tray near the condenser separate less and less? Near pure ${meoh}, the equilibrium curve hugs the diagonal, so composition crawls.</p>
     <p>Run Step moves the cursor to 0.9990 mol/mol, past the knee. Watch the duty curve steepen while the top-stage composition step shrinks toward 0.000259 mol/mol at ultra-pure grade.</p>
     <p>That is the ${g("rectifying pinch zone")} at work. The feed zone barely notices the grade change, but the column top and reboiler pay for it.</p>`,
    `<p>What does the last 0.10 mol% of purity really cost you? Much more reflux than the first 0.20 mol%, and the curve shows why.</p>
     <p>Run Step opens the 60-stage profile. Watch stages 1 to 10 flatten near 349.3 K, then compare reflux and duty across the checkpoints below.</p>
     <table class="mini-table"><tr><th>Purity</th> <th>Reflux</th> <th>Duty (MW)</th></tr>
     <tr><td>0.9950</td> <td>1.216</td> <td>40.66</td></tr>
     <tr><td>0.9985</td> <td>1.548</td> <td>45.72</td></tr>
     <tr><td>0.9995</td> <td>1.830</td> <td>50.28</td></tr></table>`,
    `<p>Does pushing purity also rescue product from the bottoms? Yes, but the rescue saturates early, and that timing should shape your operating choice.</p>
     <p>Run Step opens the adjoint lever ranking. Watch reflux lead for purity, then trace bottoms loss falling from 11.61 kmol/h at fuel grade to 3.57 kmol/h at ultra-pure grade.</p>
     <p>Fuel to Grade AA recovers 6.25 kmol/h of ${meoh}. Grade AA to ultra-pure recovers only 1.79 kmol/h, at a larger reflux increment.</p>`,
    `<p>Where is the worst seat in the house? Just below the water ceiling, where you pay more steam and still collect the off-specification price.</p>
     <p>Run Step opens the margin waterfall. Watch the $160/t price step at Grade AA dwarf the steam and cooling charges that slope upward with reflux.</p>
     <table class="mini-table"><tr><th>Purity</th> <th>Price ($/t)</th> <th>Margin ($/t)</th></tr>
     <tr><td>0.9970</td> <td>220</td> <td>200.98</td></tr>
     <tr><td>0.9985</td> <td>380</td> <td>359.73</td></tr>
     <tr><td>0.9995</td> <td>380</td> <td>357.70</td></tr></table>`,
    `<p>When does a purity target become a hardware problem? When vapour traffic and reboiler duty approach their ceilings, leaving no room for a feed surge.</p>
     <p>Run Step applies Grade AA as a live pin-and-swap and opens T-402. Watch reflux settle near 1.548, then compare traffic with the illustrative ceilings below.</p>
     <table class="mini-table"><tr><th>Grade</th> <th>Vapour (kmol/h)</th> <th>Ceiling use</th></tr>
     <tr><td>Fuel</td> <td>3,956.73</td> <td>74.6%</td></tr>
     <tr><td>Grade AA</td> <td>4,549.03</td> <td>85.8%</td></tr>
     <tr><td>Ultra-pure</td> <td>5,051.70</td> <td>95.3%</td></tr></table>`,
  ],
  module3: [
    `<p>Why does a plant with only 11.92% ${g("Single-pass conversion", "single-pass conversion")} still recover 69.09% of feed carbon? Because recycle gives unconverted gas many more chances.</p>
     <p>Run Step opens the feedstock grid at fixed 0.9985 mol/mol purity. Watch recycle flow near 72,672.72 kmol/h against fresh syngas near 8,400.72 kmol/h, a ratio of 8.65.</p>
     <p>We hold purity pinned throughout, so drift tests the loop and purge, not the refining column. Carbon lost to purge already reaches 529.92 kmol C/h.</p>`,
    `<p>What happens when pipeline gas brings more inerts with it? Inerts have almost no chemical outlet, so they accumulate until purge carries them out.</p>
     <p>Run Step switches the grid to plant load, then return to inert fraction. Watch reactor-inlet inerts rise from 0.03056 to 0.06089 mol/mol as feed inerts reach 0.0500 mol/mol.</p>
     <table class="mini-table"><tr><th>Feed inerts</th> <th>Loop inerts</th> <th>Hydrogen (kPa)</th></tr>
     <tr><td>0.0150</td> <td>0.03056</td> <td>5,700.49</td></tr>
     <tr><td>0.0300</td> <td>0.04346</td> <td>5,607.31</td></tr>
     <tr><td>0.0500</td> <td>0.06089</td> <td>5,481.34</td></tr></table>`,
    `<p>Can you turn the plant down to 60% and keep the same chemistry? In this model, yes: proportional scaling leaves compositions, conversion, and yield unchanged.</p>
     <p>Run Step opens the disturbance heatmap. Watch product flow scale from 57,118.91 kg/h toward 34,271.35 kg/h at 60% load while ${g("Overall carbon yield", "carbon yield")} stays 69.09%.</p>
     <p>That ${g("turndown")} result maps the material-balance envelope, not installed equipment. Cutting purge at low load recovers carbon, but recycle flow refuses to scale down.</p>`,
    `<p>Where does the operating window actually close? At low purge, circulation capacity binds; at high purge, carbon and hydrogen loss bind.</p>
     <p>Run Step opens the carbon fate waterfall. Watch purge carbon climb to 659.47 kmol C/h when drift correction pushes purge ratio to 0.0750.</p>
     <p>Feed nitrogen dominates loop nitrogen, with elasticity 0.400, while purge ranks fourth at 0.0259. Measure feed composition first, then adjust purge, and leave reflux last.</p>`,
  ],
  module4: [
    `<p>Where does carbon accounting end and economics begin? At the same boundary line, once you attach a price to every stream crossing it.</p>
     <p>Run Step opens the utility scenario at zero carbon price. Watch the frontier: base purge ratio 0.036, carbon yield 69.09%, and specific energy 8.59 GJ/t.</p>
     <p>We hold purity at 0.9985 mol/mol and let purge ratio parameterise the ${g("iso-spec Pareto frontier")}. Physics draws the frontier; prices choose your point on it.</p>`,
    `<p>Why not simply purge less and keep more carbon? You can, but inerts accumulate and recycle compression charges you for the retention.</p>
     <p>Run Step sets carbon price to 60 $/t ${co2}. Watch the optimum purge ratio rotate as recycle flow and compression respond along the frontier.</p>
     <table class="mini-table"><tr><th>Purge ratio</th> <th>Yield</th> <th>Energy (GJ/t)</th></tr>
     <tr><td>0.012</td> <td>70.33%</td> <td>8.99</td></tr>
     <tr><td>0.036</td> <td>69.09%</td> <td>8.59</td></tr>
     <tr><td>0.070</td> <td>67.96%</td> <td>8.54</td></tr></table>`,
    `<p>How do you pick the best point on a curved frontier? You match slopes: utility price against the value of one more point of carbon yield.</p>
     <p>Run Step raises natural gas to 300 $/t. Watch the margin optimum re-solve, then open the math below for the margin equation and ${g("tangent condition")}.</p>
     <p>Higher utility price moves you toward lower energy and higher purge. Higher ${g("carbon price")} raises yield value and moves you toward lower purge.</p>`,
    `<p>Can the same plant have three different optima? Yes, when gas, utility, and carbon prices rotate the margin line across one fixed frontier.</p>
     <p>Run Step raises utility price to 15 $/GJ. Watch T-402 duty respond in the lever traces, then compare the three price regimes below.</p>
     <table class="mini-table"><tr><th>Regime</th> <th>Optimum purge</th> <th>Margin ($/t)</th></tr>
     <tr><td>A cheap energy</td> <td>0.012</td> <td>185.92</td></tr>
     <tr><td>B dear energy</td> <td>0.036</td> <td>55.31</td></tr>
     <tr><td>C dear gas, carbon</td> <td>0.012</td> <td>38.70</td></tr></table>`,
    `<p>Which handle moves the plant most per practical span? It depends on your target: reformer steam leads product rate, while reflux dominates refining duty.</p>
     <p>Run Step sets carbon price to 120 $/t ${co2}. Watch the bottleneck table stay in view: steam-to-carbon elasticity 0.0453, purge 0.0256, converter temperature 0.00575.</p>
     <p>For T-402 ${g("boilup")}, reflux elasticity reaches 0.327, about seven times the next lever. Steam-price volatility therefore points first at reflux discipline.</p>`,
    `<p>What should you remember when prices swing next quarter? Volatility rotates your optimum; it does not move the frontier underneath you.</p>
     <p>Run Step applies the optimum purge ratio to the live plant and opens the purge stream. Watch the flowsheet state update at the same pinned purity.</p>
     <p>We separate physics from prices for a reason. Degrees of freedom define what floats, grade defines the pin, and prices select where you operate.</p>`,
  ],
};

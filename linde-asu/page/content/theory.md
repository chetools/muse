## Introduction

An air separation unit (ASU) separates air into a gaseous oxygen product, a gaseous nitrogen product and a crude argon product by cryogenic rectification (repeated counter-current contact of rising vapour and descending liquid in a column, each contact enriching the vapour in the more volatile component): the air is compressed, purified, cooled to near its dew point (the temperature at which the first liquid forms on cooling) and distilled in a pair of coupled columns, the arrangement shown in Fig. T0 below. No chemical reaction takes place; the separation is physical, and its cost is the work of compression and refrigeration.

Air separation is the standard route to oxygen and nitrogen at large scale and high purity. Both quantities are computed by the model of this page, and key points are stated in terms of them.

Fig. T0 is the whole plant on one diagram, the map for everything that follows. Read from the left: the main air compressor C-101 and its aftercooler E-101 prepare the air, the molecular sieve unit V-101 removes the water and carbon dioxide that would freeze in the cold section, and the main heat exchanger E-102 cools the air against the returning products, with part of the air expanded in the turbine X-101 to supply the refrigeration. The separation itself is the coupled pair at the centre, the pressure column T-101 and the low-pressure column T-102 joined by the main condenser/reboiler E-103, with the crude argon column T-103 and its condenser E-105 at the right; the subcoolers E-104 and E-106 and the throttling valves VLV-101 and VLV-102 complete the cold box. The gaseous products leave through the main heat exchanger, giving up their cold to the feed on the way out; the liquid products leave cold.

## Key points

Quantities in this section are in the units of the App panel: flow rates in kilomoles per hour (kmol/h) or tonnes per day (t/d), power in kilowatts (kW), specific power in kilowatt-hours per tonne of contained oxygen (kWh/t), pressure in kilopascals (kPa), temperatures in kelvin (K) and cost in United States dollars (USD). Five quantities used in the key points are fixed here. The minimum work of separation is the least work input that can produce the specified products from the feed at the ambient temperature. The second-law efficiency is the minimum work divided by the total power. Specific power is the total power divided by the contained oxygen production rate. Unit cost is the sum of the three annual terms divided by the annual contained oxygen production. A saturation temperature estimate is the temperature at which a pure component condenses at a stated pressure, estimated from the Clausius–Clapeyron equation. Default inputs are a feed flow rate of 1000 kmol/h, an oxygen recovery of 0.943, a nitrogen recovery of 0.573, an argon recovery of 0.90, product purities of 99.0, 99.5 and 90.0 mol percent, a compressor discharge pressure of 600 kPa and an electricity price of 0.07 USD/kWh.

1. Recoveries and purities fix the products; the waste stream closes the balance, and feasibility is the check. Each product flow rate follows from a recovery and a purity, and each waste component flow rate is what remains of the feed. In the App, raise the oxygen recovery from 0.943 to 0.97. Contained oxygen rate rises from 151.8 t/d to 156.1 t/d and oxygen product rate from 153.1 t/d to 157.5 t/d, waste oxygen flow rate falls from 8.2 kmol/h to 2.6 kmol/h, and, because compressor power does not depend on the recovery, specific power falls from 250.2 kWh/t to 243.3 kWh/t. Then set both the oxygen and the nitrogen recoveries to 1.0: the waste nitrogen and oxygen flow rates become negative (−51.1 kmol/h and −5.4 kmol/h) and the results include the infeasibility notice, because the products would withdraw more of each component than the feed contains.
2. Compressor work grows with the logarithm of the pressure ratio, not with the pressure. The discharge pressure also fixes the pressure level of the pressure column, and with it the nitrogen saturation temperature at which the main condenser/reboiler of the Process panel operates. Experiment in the App: raise the compressor discharge pressure from 600 kPa to 1200 kPa. Total power rises from 1582 kW to 2198 kW, a factor of 1.39 for a doubling of pressure, and specific power rises from 250.2 kWh/t to 347.6 kWh/t, moving out of the reported commercial range of 200 kWh/t to 260 kWh/t for gaseous product. Nitrogen saturation estimate at the discharge pressure rises from 97.4 K at 600 kPa (96.4 K at the pressure-column pressure of 560 kPa, the value the saturation section derives) to 108.3 K, further above the oxygen saturation estimate of 92.7 K at the low-pressure column pressure: pressure is what makes condensation of nitrogen against boiling oxygen possible.
3. A purity change at fixed recovery moves the product total, not the contained oxygen, the power or the unit cost. Purity divides the recovered component flow rate to give the product total, and the remainder of the product is its assigned impurity. App change: lower the oxygen product purity from 99.0 mol percent to 95.0 mol percent. Oxygen product flow rate rises from 199.6 kmol/h to 208.0 kmol/h (153.1 t/d to 158.8 t/d) while contained oxygen rate stays at 151.8 t/d, specific power stays at 250.2 kWh/t and unit cost stays at 61.8 USD/t; minimum work falls from 52.1 kWh/t to 48.9 kWh/t, because a less pure product is a less complete separation. The model computes no purity penalty on the power; a penalty reported for real plants is stated in the compressor section.
4. Minimum work rises as the separation sharpens, and the plant converts about one fifth of its power into separation work at the default inputs. Minimum work of separation is 330 kW at the default inputs against a total power of 1582 kW, a second-law efficiency of 0.21. Test in the App: raise the oxygen recovery from 0.943 to 0.97 and the nitrogen recovery from 0.573 to 0.85 together. Gaseous nitrogen product rate rises from 302.6 t/d to 449.0 t/d, minimum work rises from 330 kW to 345 kW (52.1 kWh/t to 53.1 kWh/t), and second-law efficiency rises from 0.208 to 0.218: more complete recovery is more separation, and the entropy-of-mixing sum charges for it.
5. Scale dilutes the capital cost and leaves the specific power unchanged. Capital cost grows with capacity to the power 0.70, while the compressor equation is linear in flow rate. App experiment: raise the feed flow rate from 1000 kmol/h to 4000 kmol/h. Contained oxygen capacity rises from 151.8 t/d to 607.1 t/d, capital cost rises from 16.7 million USD to 44.2 million USD (a factor of 2.65 for a factor of four in capacity), unit cost falls from 61.8 USD/t to 46.7 USD/t, and specific power stays at 250.2 kWh/t. The unit-cost-against-capacity chart of the App shows the same dilution as a curve.

## How the demonstration is done

The App panel is the demonstration. Its inputs are the feed flow rate, the three recoveries, the two liquid settings and the three purities (the Feed and product slate group), the compressor discharge pressure and the isothermal efficiency (the Compressor group), and the electricity price (the Electricity group). Its outputs are the metric cards (product rates, contained oxygen, total power, specific power, minimum work, second-law efficiency, the two saturation-temperature estimates, capital cost and unit cost), the component flow rate table, the chart of component flow rates by stream, and the chart of unit cost against capacity. Every guided experiment above changes inputs of one group and reads the effect off those outputs. The physical route for each key point comes from the Process panel:

| Key point | Process sections |
|---|---|
| 1. Recoveries and purities fix the products | Low-pressure column (T-102); Crude argon column (T-103) and condenser (E-105); Products and battery limits |
| 2. Compressor work and the pressure level | Main air compression (C-101); Main condenser/reboiler (E-103) |
| 3. Purity at fixed recovery | Low-pressure column (T-102); Products and battery limits |
| 4. Minimum work and second-law efficiency | Pressure column (T-101); Low-pressure column (T-102) |
| 5. Scale and capital dilution | Process overview; Products and battery limits |

Balance, power, minimum-work, saturation and cost sections derive the five key points in turn, after a statement of what the model does not compute; a validation section records the checks the construction passes.

## Scope of the model

The page computes a component-balance model of the process shown on the diagram, an isothermal estimate of the compressor power, the minimum work of separation and the second-law efficiency for the product slate the balance specifies, a saturation-temperature estimate for the main condenser/reboiler, and a scaling estimate of cost. The model computes no column internals (no stage-by-stage rectification, no temperature profiles and no hydraulic quantities); product flow rates follow from specified recoveries and purities, and every other quantity follows from those flow rates. Only what the App tab and the Code panel compute is derived in this panel. Physical explanation of the separation itself — vapour–liquid equilibrium, rectification and refrigeration — stands in the Process section, where the claims are made.

## Component balances and product flow rates

Feed flow rate is denoted $F$ (kmol/h). Feed component molar flow rates (kmol/h) are the products of $F$ and the mole fractions of dry air for nitrogen (N2), oxygen (O2) and argon (Ar): 0.7809, 0.2095 and 0.0093, renormalised to a sum of one after the trace gases are assigned to the nitrogen fraction.

For each product, the recovered component is fixed by a recovery. Oxygen recovery, denoted $R_{O2}$, is the fraction of the feed oxygen flow rate that leaves in the oxygen product; the nitrogen recovery $R_{N2}$ and the argon recovery $R_{Ar}$ are defined in the same way for the nitrogen and crude argon products. A purity fixes the total product flow rate: for the oxygen product, with oxygen purity denoted $x_{O2}$ (mol percent), the oxygen component flow rate is divided by $x_{O2}/100$ to give the product total, and the remainder is assigned to nitrogen, following the impurity assignment of the stream table of the diagram (oxygen product impurity nitrogen; nitrogen product impurity oxygen; crude argon impurity split equally between nitrogen and oxygen). The model has five product streams. The oxygen product total is split by the oxygen liquid fraction (the fraction of the oxygen product taken as liquid oxygen, default 0.25) into gaseous and liquid oxygen products. The nitrogen recovery fixes the gaseous nitrogen product. The liquid nitrogen product flow rate is the liquid nitrogen fraction of the feed (the liquid nitrogen product flow rate as a fraction of the feed flow rate, default 0.05) at a fixed composition of mole fractions 0.97 nitrogen, 0.02 oxygen and 0.01 argon. The crude argon product follows its recovery.

Waste component flow rates are then determined, not specified: for each component, waste flow rate equals the feed flow rate minus the five product flow rates. The waste stream of the model is stream 19 of the diagram, the waste nitrogen draw of the low-pressure column; its computed total at the default inputs, 291.2 kmol/h, differs from the 290 kmol/h of the diagram by the renormalisation of the feed composition stated above. Overall and per-component balances close exactly by construction, and the verification value of the construction is the feasibility test: a negative waste component shows that the specified recoveries and purities are jointly infeasible, because the products would withdraw more of that component than the feed contains.

Worked example. Take a feed flow rate $F$ of 1000 kmol/h, an oxygen recovery $R_{O2}$ of 0.943 and an oxygen purity $x_{O2}$ of 99.0 mol percent. Feed oxygen flow rate is

$$1000 \times 0.2095 = 209.5 \tag{1}$$

in kmol/h, renormalised in the model to 209.6 kmol/h. Oxygen component flow rate in the oxygen product is

$$0.943 \times 209.6 = 197.6 \tag{2}$$

in kmol/h. Division by the purity as a fraction,

$$197.6 / 0.990 \tag{3}$$

gives an oxygen product flow rate of 199.6 kmol/h. The calculated value is the sample value of the diagram, 200 kmol/h, to the precision of the drawing; the difference is the rounding of the sample basis.

## Mass flow rates and production rates

The mass flow rate of a stream (kg/h) is the sum over components of the component molar flow rate multiplied by the component molar mass (kg/kmol): nitrogen 28.013, oxygen 31.999 and argon 39.948. A production rate in tonnes per day (t/d) is the mass flow rate multiplied by 24 and divided by 1000. The contained oxygen rate is the production rate of the oxygen component alone within the oxygen product stream; it is the capacity basis used for the specific power and the unit cost, so that a change of product purity does not disguise itself as a change of capacity.

## Compressor power from the isothermal equation

The main air compressor power is derived from the work of compression per kilomole. For a reversible change at constant temperature, shaft work input per kilomole, denoted $dw$ (kJ/kmol), equals the pressure $p$ (kPa) multiplied by the decrease of the molar volume $V$ (m3/kmol, on the same kilomole basis as the gas constant below), with the sign taken so that compression is a positive input:

$$dw = -p \, dV \tag{4}$$

For an ideal gas at constant temperature $T_1$ (K), the molar volume is

$$V = R \, T_1 / p \tag{5}$$

where $R$ is the universal gas constant (8.314 kJ/(kmol K)). Substitution gives

$$dV = -R \, T_1 \, dp / p^2 \tag{6}$$

and the work per kilomole becomes

$$dw = R \, T_1 \, dp / p \tag{7}$$

Integration from the suction pressure $p_1$ (kPa) to the discharge pressure $p_2$ (kPa) gives the isothermal work per kilomole,

$$R \, T_1 \ln(p_2/p_1) \tag{8}$$

where $\ln$ denotes the natural logarithm. Work accumulates in equal increments of the logarithm of pressure, not of pressure: doubling the pressure ratio adds a fixed increment of work rather than doubling the work.

Multiplication by the molar flow rate and division by the isothermal efficiency gives the main air compressor power, denoted $P_{MAC}$ (kW):

$$P_{MAC} = \frac{\dot{n} \, R \, T_1 \, \ln(p_2/p_1)}{\eta_{iso}} \tag{9}$$

where $\dot{n}$ is the molar flow rate (kmol/s) and $\eta_{iso}$ is the isothermal efficiency, defined as the isothermal ideal power divided by the actual power, which accounts for the departure of a real intercooled multi-stage machine from the isothermal ideal. The isothermal equation is the appropriate idealisation for an intercooled compressor, whose stage outlets are returned toward the suction temperature by the intercoolers. Molar flow rate $\dot{n}$ is the feed flow rate $F$ (kmol/h) divided by 3600 s/h. At the default basis,

$$\dot{n} = 1000 / 3600 = 0.278 \tag{10}$$

in kmol/s.

Worked example. At the default inputs ($\dot{n} = 0.278$ kmol/s, $T_1 = 293$ K, $p_2 = 600$ kPa, $p_1 = 101$ kPa, $\eta_{iso} = 0.80$), Eq. (9) gives

$$P_{MAC} = 0.2778 \times 8.314 \times 293 \times \ln(600/101) / 0.80 = 1507 \tag{11}$$

in kW. The App tab displays that value for the compressor power, before the corrections of the next paragraph.

Total plant power, denoted $P$ (kW), is the compressor power corrected by two stated fractions: an auxiliary fraction (default 0.10) for cooling-water circulation, purification regeneration heating and product handling, and an expansion turbine work credit (default 0.05) for the shaft work recovered at the turboexpander. Both fractions are empirical allowances of the model, stated as fractions of the compressor power; neither is computed from the expander stream of the diagram, and a change in either fraction moves the total power in direct proportion. Specific power (kWh/t) is the total power divided by the contained oxygen production rate (t/h). At the default inputs total power is 1582 kW and specific power is 250 kWh/t. Reported values for commercial cryogenic plants lie in the range of approximately 200 to 260 kWh per tonne of oxygen at purities of 95 to 99.5 mol percent [8][9][10] (Economics section); the default inputs give a value at the upper part of that range, because the isothermal efficiency and the pressure are set conservatively. The model computes no purity penalty: compressor power depends on the feed flow rate alone, so a change of oxygen purity at fixed recovery leaves the specific power unchanged, against the penalty of approximately one fifth between 95 and 99.5 mol percent reported in the cited study [9]. The purity input is used only where the balance uses it, in the product flow rates.

## Minimum work of separation and second-law efficiency

Minimum work of separation is the least work input that can produce the specified products from the feed at the ambient temperature, for an ideal-gas mixture. Mixing is the reverse of separation: the entropy increase on mixing the separated components back into the feed mixture, reversed in sign, sets the minimum work. By the second law, the least work input that reverses that entropy increase is the ambient temperature multiplied by the increase. For one stream, the mixing sum is the sum over components of the component molar flow rate multiplied by the natural logarithm of its mole fraction within that stream. Minimum work, denoted $W_{min}$ (kW), is the gas constant multiplied by the ambient temperature, taken as the suction temperature $T_1$, multiplied by the increase of the mixing sum from feed to products:

$$W_{min} = \frac{R \, T_1}{3600} \left[ \sum_{products} \sum_j n_j \ln x_j \; - \; \sum_j n_{j,feed} \ln x_{j,feed} \right] \tag{12}$$

where $n_j$ is the component molar flow rate (kmol/h) in the stream indicated, $x_j$ is the mole fraction of component $j$ within that stream, the product sum runs over the gaseous oxygen, liquid oxygen, gaseous nitrogen, liquid nitrogen, crude argon and waste streams, and the factor 3600 converts hours to seconds. Each product is less mixed than the feed, so each product mixing sum is closer to zero than the feed sum and the bracket is positive.

Worked example. At the default inputs the feed mixing sum is −564.0 kmol/h and the sum over the product and waste streams is −77.4 kmol/h, an increase of 486.6 kmol/h. Eq. (12) gives $W_{min} = 330$ kW, which divided by the contained oxygen production rate of 6.32 t/h gives a minimum specific work of 52.1 kWh/t. This value lies within the range of approximately 51 to 53 kWh/t reported for cryogenic air separation [8], computed here for the product slate of the model rather than quoted. Complete separation of the same feed into pure components would require 382 kW, which is 60.3 kWh/t on the same contained oxygen basis; the specified products require less because the waste stream remains a mixture and the products are not pure.

Second-law efficiency, denoted $\eta_{II}$ (dimensionless), is the minimum work divided by the total power:

$$\eta_{II} = \frac{W_{min}}{P} \tag{13}$$

At the default inputs,

$$\eta_{II} = 330 / 1582 = 0.21 \tag{14}$$

Across the reported commercial range of specific power, 200 to 260 kWh/t, second-law efficiency of a cryogenic plant on this basis lies between approximately 0.20 and 0.26. The difference between total power and minimum work is the sum of the irreversibilities of the plant: compressor inefficiency, heat transfer across finite temperature differences in the main heat exchanger, throttling, pressure drop and heat leak into the cold box. The model does not apportion the difference among those terms.

## Saturation temperature at the condenser/reboiler pressures

The main condenser/reboiler of the Process section operates because the saturation temperature of nitrogen at the pressure-column pressure exceeds the saturation temperature of oxygen at the low-pressure column pressure. The model estimates both temperatures from the integrated Clausius–Clapeyron equation, which relates the vapour pressure $p^*$ (kPa) of a pure component to temperature under the assumptions that the vapour is an ideal gas, the liquid volume is negligible against the vapour volume, and the latent heat of vaporisation, denoted $\Delta H_{vap}$ (kJ/mol), is constant over the interval:

$$\ln \frac{p^*_b}{p^*_a} = -\frac{\Delta H_{vap}}{R_m} \left( \frac{1}{T_b} - \frac{1}{T_a} \right) \tag{15}$$

where $R_m$ is the universal gas constant on a molar basis (8.314 J/(mol K)) and the subscripts a and b denote two saturation states, with $T_a$ as the anchor saturation temperature (77.4 K for nitrogen, 90.2 K for oxygen). Anchoring state a at the normal boiling point (nitrogen 77.4 K at 101.325 kPa, $\Delta H_{vap} = 5.57$ kJ/mol; oxygen 90.2 K at 101.325 kPa, $\Delta H_{vap} = 6.82$ kJ/mol [40]) and solving Eq. (15) for the temperature at the column pressure gives the estimate. This section evaluates the nitrogen estimate at the pressure-column pressure of 560 kPa, while the App reports the estimate at the compressor discharge pressure (600 kPa at the defaults, giving 97.4 K); the two values are the same relation at two pressures. At 560 kPa the nitrogen estimate is 96.4 K and at 130 kPa the oxygen estimate is 92.7 K, a pure-component difference of 3.7 K. Equation-of-state values are 95.5 K and 92.6 K [40], a difference of 2.8 K; the constant-latent-heat assumption accounts for most of the difference between the two estimates. Mixture saturation temperatures do not close the gap: an equation-of-state calculation for the overhead vapour of the sample basis (97 mol percent nitrogen) at 560 kPa gives a dew point of 96.1 K and a bubble point of 95.7 K, and for the sump liquid (99 mol percent oxygen) at 130 kPa a bubble point of 92.6 K [40], a difference of approximately 3.1 to 3.5 K, wider than the pure-component equation-of-state difference because the less volatile oxygen in the condensing vapour raises its dew point. The operating temperature difference of the exchanger, 1 K to 2 K [26], is smaller than that difference because the local pressures at the two sides of the exchanger are not the two column pressures used here: the sump stands above the low-pressure column top pressure by the column pressure drop and the liquid head, and the pressure-column top stands below the discharge pressure. The approach is set by the choice of the local pressures, not by the purity of the streams. The App tab reports the two estimates at the compressor discharge pressure and at the low-pressure column pressure of the model (default 130 kPa).

Fig. T1 plots Eq. (15) for the two components over the working range of the plant. At any one temperature the nitrogen curve stands above the oxygen curve: nitrogen has the higher vapour pressure, which is the fact the separation uses. The two marked column points are the estimates of this section, nitrogen at 96.4 K and 560 kPa and oxygen at 92.7 K and 130 kPa. Read against the curves, the pressure of the lower column moves the nitrogen point up its curve until it stands 3.7 K above the oxygen point, and that difference drives the heat flow of the main condenser/reboiler. At atmospheric pressure the order of the two marked boiling points is the reverse (77.4 K against 90.2 K), and heat could not flow from condensing nitrogen to boiling oxygen at all. The form of the chart follows the vapour-pressure chart of the Linde history brochure [41]; the curves are computed from Eq. (15) and the anchor data [40], not traced from the brochure.


## Capital cost scaling and unit cost

The capital cost estimate, denoted $C$ (USD), scales a reference plant by capacity:

$$C = C_{ref} \left( \frac{Q}{Q_{ref}} \right)^{e} \tag{16}$$

where $Q$ is the contained oxygen capacity (t/d) of the case, $Q_{ref}$ is the reference capacity (2470 t/d), $C_{ref}$ is the reference capital cost (118 million USD in 2018 dollars, the 2018 Lipetsk project of approximately 100 million euros at the 2018 average exchange rate of 1.18 USD per euro [39], for a plant of 72,000 normal cubic metres per hour (Nm3/h)) and $e$ is the capacity exponent (0.70). A normal cubic metre is the volume of a gas at 0 degrees Celsius and 101.325 kPa; at the density of oxygen under those conditions, 1.429 kg/Nm3, reference capacity is

$$72{,}000 \times 1.429 \times 24 / 1000 = 2470 \tag{17}$$

in t/d. The exponent expresses that cost grows more slowly than capacity, because vessel wall area, instrumentation, controls and site works do not double when throughput doubles [37][38]. Doubling capacity at an exponent of 0.70 multiplies cost by $2^{0.70} = 1.62$ and reduces capital cost per tonne of capacity by approximately 19 percent. The scaling relation is used only within a single-train configuration; a capacity that requires parallel trains does not follow the relation. This exponent is a modelling assumption of this page, taken from the general chemical-plant range of 0.6 to 0.7 [37][38]: verified sources collected for the Economics section contain project cost points but no air-separation-specific scaling exponent, and the page states the assumption wherever the estimate is used. All capital costs of the model are in 2018 dollars; escalation to a later year multiplies a cost by the ratio of the Chemical Engineering Plant Cost Index of the later year to that of 2018, and no escalation is applied in the model.

Annual costs combine three terms. Electricity cost is the total power multiplied by the operating hours per year (default 8000 h/yr, an availability of 91.3 percent of the 8760 hours of a year) and the electricity price (USD/kWh). Non-electricity operating cost is taken as a fraction (default 0.04) of the capital cost per year; the fraction is anchored to a commercial report of maintenance at 2 to 4 percent of capital cost per year [17], and its use for maintenance, labour and consumables together is an assumption of the model, stated here and in the Economics section. The capital charge is the capital cost multiplied by the capital recovery factor, which annualises an investment at discount rate $i$ over a plant life of $n$ years (yr). The capital recovery factor, denoted $CRF$ (1/yr), follows from the annuity condition that $n$ equal annual charges $A$ (USD/yr), discounted at the rate $i$, repay the investment $C$:

$$C = A \sum_{k=1}^{n} (1+i)^{-k} \tag{18}$$

where $k$ is the year index. The sum is a geometric series with the closed form

$$\left[1 - (1+i)^{-n}\right] / i \tag{19}$$

Solving for the ratio $A / C$ gives

$$CRF = \frac{i \, (1+i)^{n}}{(1+i)^{n} - 1} \tag{20}$$

At the default inputs ($i = 0.08$, $n = 25$ yr), $CRF = 0.0937$ per year: annual charge is 9.37 percent of the capital cost, against 4.00 percent for interest-free spreading over the same life, which is the limit of Eq. (20) as $i$ approaches zero, $CRF \to 1/n$.

Worked example. At the default inputs contained oxygen capacity is 151.8 t/d, and Eq. (16) gives a capital cost of

$$118 \times (151.8/2470)^{0.70} = 16.7 \tag{21}$$

in million USD. Annual terms are the capital charge,

$$0.0937 \times 16.7 = 1.57 \tag{22}$$

in million USD/yr; the electricity cost,

$$1582 \times 8000 \times 0.07 = 0.89 \tag{23}$$

in million USD/yr; and the non-electricity operating cost,

$$0.04 \times 16.7 = 0.67 \tag{24}$$

in million USD/yr. Annual contained oxygen production is

$$151.8 \times 8000 / 24 = 50{,}589 \tag{25}$$

in t/yr. Division of each annual term by the annual production gives the unit cost by term: capital charge 31.0 USD/t, electricity 17.5 USD/t and non-electricity operating cost 13.2 USD/t, a unit cost of 61.8 USD/t in 2018 dollars, with all cost allocated to the oxygen product and no credit for the nitrogen or argon products. Unit cost (USD/t) in general is the sum of the three annual terms divided by the annual contained oxygen production (t/yr). The capacity sweep of the App tab varies the feed flow rate so that contained oxygen capacity takes each swept value, holding all other inputs fixed; specific power is invariant along the sweep because the compressor equation is linear in flow rate, and decline of the unit cost along the sweep is the dilution of the scaled capital cost. In a real plant the specific power also falls with size, because larger compressors and cold boxes are more efficient; the model does not compute that effect, and the sweep understates the benefit of scale on the energy term.

## Validation

The model is validated by construction checks and limiting cases, all executed in the Code panel walkthrough. Products plus waste reproduce the feed to a maximum error below $10^{-6}$ kmol/h, as the closure check asserts. The anchor check reproduces the sample basis of the diagram: at a feed flow rate of 1000 kmol/h, an oxygen recovery of 0.943 and an oxygen purity of 99.0 mol percent, oxygen product flow rate is 199.6 kmol/h against the 200 kmol/h of the drawing. The reported range is reproduced by the minimum-work check: at the default inputs Eq. (12) gives 52.1 kWh/t, within the approximately 51 to 53 kWh/t of the cited sources [8]. The saturation check evaluates the Clausius–Clapeyron relation at 560 kPa and 130 kPa against the equation-of-state values of the cited source [40], reproducing them to within 1.0 K for nitrogen and 0.1 K for oxygen. At an oxygen recovery of zero the oxygen product vanishes. At oxygen and nitrogen recoveries of one, the feasibility flag is false, as the Theory section predicts.

## Conclusion and discussion

Five key points reduce the plant to the quantities that decide its design. The product slate is a balance statement before it is a separation result (key point 1): recoveries and purities fix every product flow rate, the waste stream absorbs the remainder, and a negative waste component is the signal that a specification cannot be met from air. The energy bill is set at the compressor (key point 2): work accumulates with the logarithm of the pressure ratio, and the same pressure level is what allows nitrogen to condense against boiling oxygen in the condenser/reboiler, so pressure is chosen by the separation and paid for in power. Purity and recovery are not interchangeable levers (key points 3 and 4): at fixed recovery a lower purity only dilutes the product with its impurity, while a higher recovery is a sharper separation, charged for in minimum work; the second-law efficiency of about 0.21 at the default inputs measures how far the real plant, at 250.2 kWh/t, stands above the 52.1 kWh/t minimum. Scale acts on cost alone within this model (key point 5): unit cost falls from 61.8 USD/t to 46.7 USD/t between 151.8 t/d and 607.1 t/d of contained oxygen because capital cost grows with the 0.70 power of capacity, while specific power, linear in flow rate, does not move. The limits of these statements are the limits stated in the scope section: the model computes no column internals and no purity penalty on power, so guided experiments show the structure of the trade-offs, and cited plant data of the Economics panel supply the magnitudes the model omits.

The App panel follows. The Theory panel has derived the balances, the compressor power, the minimum work, the saturation estimates and the cost scaling, and each key point has named the input change that demonstrates it; the App panel carries out those changes over the full input ranges, so that the reader sees the derived relations as computed results rather than as single design-basis values.

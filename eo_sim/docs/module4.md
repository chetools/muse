# Module 4: Utility and Carbon-Price Volatility

Carbon accounting ends at a boundary line. Economics begins at the same line, with a price attached to every stream crossing the line. Module 3 carbon-fate accounting extends into Module 4, with product purity held fixed and operating choices priced by carbon destination. The central object is an [iso-spec Pareto frontier]: converged operating points at one product specification, arranged so that carbon yield rises only through higher specific energy consumption. A [tangent condition] on that frontier selects the profit-maximizing point for stated natural-gas, steam, and carbon prices.

## Model Boundary and Energy Boundary

The plant model is a steady-state digital twin of the 46-stream methanol plant, with input-output T-401. The refining column T-402 enters as a 60-stage [NRTL] [MESH] column with feed on stage 40 and calibrated [Murphree efficiency] 0.79308685, dimensionless. Product methanol purity $x_{\mathrm{CH_3OH},\mathrm{prod}}$ (mol/mol) stays pinned at 0.9985 mol/mol in stream s43. Refining reflux ratio $R_{\mathrm{T402}}$ (dimensionless) floats to hold that pin and settles at 1.548. Loop purge ratio $\psi_{\mathrm{purge}}$ (dimensionless), the purge fraction of separator vapor, serves as the frontier parameter.

Specific energy $E_{\mathrm{spec}}$ ($\mathrm{GJ/t\ CH_3OH}$) counts gross thermal and shaft energy per metric ton of refined methanol. The boundary grants no [heat integration] credit for waste-heat boiler steam or converter steam, and feedstock chemical energy stays outside $E_{\mathrm{spec}}$ because feedstock enters the margin as purchased mass.

At the base point, $\psi_{\mathrm{purge}}$ equals 0.036. Feed carbon enters at 2,580.02 kmol/h: 2,307.35 kmol/h as methane carbon in natural gas and 272.67 kmol/h as carbon dioxide make-up. Refined product carries 1,782.63 kmol/h of methanol, equal to 57.17 t/h of product stream. Carbon yield $Y_{\mathrm{C}}$ (%), the fraction of feed carbon recovered in product methanol, equals 69.09%. Purge gas removes 529.92 kmol/h of carbon, [light ends] remove 262.11 kmol/h, and aqueous bottoms remove 5.36 kmol/h.

Base duties set frontier scale. R-401 fired duty equals 73.24 MW, refining reboiler duty $Q_{\mathrm{reb,T402}}$ ($\mathrm{MW}$) equals 45.72 MW, and topping reboiler duty equals 1.97 MW. Compression totals 15.48 MW: recycle gas 4.64 MW, fresh syngas 7.23 MW, oxygen 2.74 MW, and natural gas 0.87 MW. Total thermal and shaft power equals 136.40 MW, and division by 57.17 t/h gives $E_{\mathrm{spec}}$ equal to 8.59 $\mathrm{GJ/t\ CH_3OH}$.

## Purge, Recycle Compression, and Frontier Convexity

Purge flow performs two opposed services. Purge expels methane and nitrogen inerts, and purge also expels hydrogen, carbon monoxide, carbon dioxide, and methanol vapor. Cutting $\psi_{\mathrm{purge}}$ from 0.036 to 0.012 retains more carbon oxides in the loop. Product methanol rises to 1,814.49 kmol/h, $Y_{\mathrm{C}}$ rises to 70.33%, and purge carbon loss falls to 318.61 kmol/h.

Retention has a mechanical price. [Inert accumulation] raises loop circulation: recycle gas flow rises from 72,673 kmol/h to 199,632 kmol/h, and recycle compression rises from 4.64 MW to 12.75 MW. Crude methanol flow rises, T-402 [boilup] rises from 3,995 kmol/h to 4,067 kmol/h, and $Q_{\mathrm{reb,T402}}$ rises to 46.53 MW. Higher product rate dilutes fixed reformer duty across more tons, and dilution loses to compression growth: $E_{\mathrm{spec}}$ rises from 8.59 to 8.99 $\mathrm{GJ/t\ CH_3OH}$.

The opposite move exposes the flat end of the frontier. Raising $\psi_{\mathrm{purge}}$ to 0.070 cuts recycle flow to 38,431 kmol/h and recycle compression to 2.45 MW. Carbon yield falls to 67.96%, while $E_{\mathrm{spec}}$ falls only to 8.54 $\mathrm{GJ/t\ CH_3OH}$. Slope therefore steepens at high yield. The segment from $\psi_{\mathrm{purge}}$ equal to 0.070 to the base point gains 1.13 percentage points of $Y_{\mathrm{C}}$ for 0.047 $\mathrm{GJ/t\ CH_3OH}$ of added $E_{\mathrm{spec}}$. The segment from the base point to 0.012 gains 1.24 percentage points for 0.405 $\mathrm{GJ/t\ CH_3OH}$.

## Margin Equation and Tangent Condition

Net operating margin $M_{\mathrm{net}}$ ($\mathrm{\$/t\ CH_3OH}$) prices the frontier through Eq. (1).

$$M_{\mathrm{net}} = P_{\mathrm{CH_3OH}} - C_{\mathrm{feed}} - p_{E} E_{\mathrm{spec}} - p_{\mathrm{C}} e_{\mathrm{C}} \tag{1}$$

In Eq. (1), $P_{\mathrm{CH_3OH}}$ ($\mathrm{\$/t\ CH_3OH}$) is methanol selling price, $C_{\mathrm{feed}}$ ($\mathrm{\$/t\ CH_3OH}$) is feedstock cost per ton covering natural gas, oxygen, and carbon dioxide make-up, $p_{E}$ ($\mathrm{\$/GJ}$) is blended utility price for thermal and shaft energy, $p_{\mathrm{C}}$ ($\mathrm{\$/t\ CO_2}$) is [carbon price], and $e_{\mathrm{C}}$ ($\mathrm{t\ CO_2/t\ CH_3OH}$) is purge plus light-ends carbon as carbon dioxide per ton of product.

Differentiation of Eq. (1) along the frontier gives Eq. (2), where $V_{Y}$ ($\mathrm{\$/t\ CH_3OH}$ per percentage point) is the combined feedstock-dilution and carbon-price value of one added percentage point of $Y_{\mathrm{C}}$.

$$p_{E} = V_{Y} \frac{\mathrm{d}Y_{\mathrm{C}}}{\mathrm{d}E_{\mathrm{spec}}} \tag{2}$$

Eq. (2) is a slope balance on the ($E_{\mathrm{spec}}$, $Y_{\mathrm{C}}$) plane. An [iso-margin line] has slope set by utility price divided by yield value, and the optimum sits at tangency between that line and the convex frontier. Higher $p_{E}$ steepens the line and moves tangency toward lower $E_{\mathrm{spec}}$ and higher $\psi_{\mathrm{purge}}$. Higher $p_{\mathrm{C}}$ raises $V_{Y}$, flattens the line, and moves tangency toward higher yield and lower purge.

Finite differences bracket tangency without curve fitting. Between $\psi_{\mathrm{purge}}$ equal to 0.045 and the base point, frontier slope equals 9.97 percentage points per $\mathrm{GJ/t\ CH_3OH}$. Between the base point and 0.030, slope falls to 5.98 percentage points per $\mathrm{GJ/t\ CH_3OH}$. Near the base point, $V_{Y}$ equals about 2.7 $\mathrm{\$/t\ CH_3OH}$ per percentage point under the high-steam regime defined next. Eq. (2) then gives break-even utility prices near 27 $\mathrm{\$/GJ}$ on the low-yield side and near 16 $\mathrm{\$/GJ}$ on the high-yield side.

## Price Regimes and Optimum Rotation

Three illustrative price regimes price the same eight converged frontier points. Every regime sets $P_{\mathrm{CH_3OH}}$ at 380 $\mathrm{\$/t\ CH_3OH}$, oxygen at 65 $/t, and carbon dioxide make-up at 30 $/t. Regime A sets natural gas at 195 $/t, $p_{E}$ at 4 $\mathrm{\$/GJ}$, and $p_{\mathrm{C}}$ at 0 $\mathrm{\$/t\ CO_2}$. Regime B sets natural gas at 195 $/t, $p_{E}$ at 18 $\mathrm{\$/GJ}$, and $p_{\mathrm{C}}$ at 15 $\mathrm{\$/t\ CO_2}$. Regime C sets natural gas at 350 $/t, $p_{E}$ at 4 $\mathrm{\$/GJ}$, and $p_{\mathrm{C}}$ at 80 $\mathrm{\$/t\ CO_2}$.

Regime A rewards carbon retention and barely charges for compression. Margin peaks at the lowest tested purge ratio, 0.012, with $M_{\mathrm{net}}$ equal to 185.92 $\mathrm{\$/t\ CH_3OH}$, against 184.71 $\mathrm{\$/t\ CH_3OH}$ at the base point and 182.22 $\mathrm{\$/t\ CH_3OH}$ at $\psi_{\mathrm{purge}}$ equal to 0.070.

Regime B charges energy at 18 $\mathrm{\$/GJ}$ and moves the optimum to the base point. Margin equals 51.37 $\mathrm{\$/t\ CH_3OH}$ at $\psi_{\mathrm{purge}}$ equal to 0.012, rises to 55.31 $\mathrm{\$/t\ CH_3OH}$ at the base point, and falls to 52.99 $\mathrm{\$/t\ CH_3OH}$ at 0.070.

Regime C reverses the rotation. Expensive natural gas and an 80 $\mathrm{\$/t\ CO_2}$ carbon price raise yield value until compression cost again becomes secondary. Margin peaks at $\psi_{\mathrm{purge}}$ equal to 0.012, at 38.70 $\mathrm{\$/t\ CH_3OH}$, against 32.90 $\mathrm{\$/t\ CH_3OH}$ at the base point. Carbon intensity $e_{\mathrm{C}}$ falls from 0.610 $\mathrm{t\ CO_2/t\ CH_3OH}$ at the base point to 0.575 $\mathrm{t\ CO_2/t\ CH_3OH}$ at low purge, and feedstock dilution adds a second reward.

## Bottleneck Elasticities Across Plant Sections

[Adjoint elasticity] screening covers a wider question: which physical handle moves product rate or refining duty most, per practical operating span, at the base iso-purity point. Adjoint elasticity $S$ (dimensionless) here is [span-normalized] target movement in units of target scale from moving one lever across a practical span.

For product rate in stream s43, [steam-to-carbon ratio] in the reformer ranks first, with $S$ equal to 0.0453. Purge ratio ranks second at 0.0256. Converter outlet temperature ranks third at 0.00575, and converter pressure ranks fourth at 0.00349. Reformer steam supply moves product rate about 1.8 times as strongly as purge setting.

For T-402 boilup flow in stream s41, the duty proxy behind $Q_{\mathrm{reb,T402}}$, reflux ratio dominates with $S$ equal to 0.327. Steam-to-carbon ratio ranks second at 0.0453, purge ratio third at 0.0256, and converter temperature and pressure follow at 0.00575 and 0.00349. Reflux elasticity exceeds the next lever by a factor of about seven. Steam-price volatility points first at reflux discipline, subject to the purity pin: reflux is the floating variable holding $x_{\mathrm{CH_3OH},\mathrm{prod}}$ at 0.9985 mol/mol, so reflux reduction at fixed purity requires a compensating change elsewhere.

## Operating Reading of Price Volatility

Price volatility rotates the optimum; price volatility does not move the frontier. Frontier position comes from physics: inert accumulation, recycle compression, boilup, and fixed-duty dilution at pinned purity. Optimum position comes from prices through Eq. (2). Low utility price with zero carbon price selects low purge and high circulation. High steam price selects base purge and accepts purge carbon loss as the cheaper loss. High natural-gas price with high carbon price selects low purge again, through feedstock dilution and carbon intensity.

The four-module sequence closes at that separation between physics and prices. Degrees-of-freedom closure defines which variables float. Grade-switching analysis defines the purity pin and reflux cost of holding grade. Inert-turndown analysis defines feasible loop operation. Utility and carbon-price analysis prices movement inside the feasible, iso-spec region, with reformer steam, purge ratio, and refining reflux as the handles carrying the largest measured effect.

## Module 4 Interactive Hover Glossary

| Term | Plain-English Definition | Plant Location / Economic Boundary | Operational Significance |
| --- | --- | --- | --- |
| iso-spec Pareto frontier | Converged points at one product specification, with yield gains available only through higher specific energy | Whole plant at pinned s43 purity | Defines the feasible trade-off set that prices select from |
| tangent condition | Slope balance where marginal yield value equals utility price | ($E_{\mathrm{spec}}$, $Y_{\mathrm{C}}$) plane, Eq. (2) | Locates the profit-maximizing purge setting |
| NRTL | Activity-coefficient model for liquid-phase nonideality | T-402 methanol and water separation | Sets stage equilibrium behind the purity pin |
| MESH | Material, equilibrium, summation, and enthalpy equations per stage | 60-stage T-402 model | Governs reflux and boilup response to feed changes |
| Murphree efficiency | Stage vapor composition approach toward equilibrium, as a fraction | T-402 stages, value 0.79308685 | Calibrates separation strength against plant basis |
| heat integration | Recovery of process heat into steam or feed preheat | Waste-heat boiler and converter steam system | Excluded from gross $E_{\mathrm{spec}}$; net import sits lower at integrated sites |
| light ends | Volatile overhead stream from topping | T-401 overhead to fuel, stream s32 | Carries 262.11 kmol/h of carbon at the base point |
| boilup | Vapor generated in a reboiler and returned to a column | T-402 stream s41; T-401 stream s34 | Sets reboiler duty through latent heat |
| inert accumulation | Buildup of methane and nitrogen in a recycle loop | Synthesis loop, streams s18 to s28 | Raises circulation and recycle compression at low purge |
| carbon price | Charge per ton of carbon dioxide emitted | Purge plus light-ends carbon boundary | Raises yield value and favors low purge |
| iso-margin line | Line of equal margin on the frontier plane | Slope set by utility price over yield value | Tangency with the frontier marks the optimum |
| adjoint elasticity | Target sensitivity from one transposed linear solve | Base iso-purity point, all plant sections | Ranks handles without repeated plant re-solves |
| span-normalized | Scaled by practical lever span and target scale | Elasticity definition in Module 4 | Compares unlike units on one ranking |
| steam-to-carbon ratio | Moles of reformer steam per mole of feed carbon | R-401 feed, base value 0.703 | Strongest unit lever on product rate |

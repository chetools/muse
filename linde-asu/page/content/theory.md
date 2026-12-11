## Introduction

This panel derives the equation-of-state thermodynamics, unit-operation energy balances, stage-by-stage cryogenic rectification equations, four-stream heat-exchanger pinch calculations, flowsheet tear convergence, minimum work of separation and cost-scaling relations computed by the Linde air separation unit (ASU) solver. An air separation unit separates dry air into nitrogen, oxygen and argon by cryogenic rectification, in which rising vapour contacts descending liquid across equilibrium stages (Fig. T1). Because the separation is physical, compressor electricity and cold-box capital investment govern the unit cost.

Fig. T1 maps the plant from left to right. The main air compressor C-101 and its aftercooler E-101 raise ambient air to column pressure and return it to near-ambient temperature; the molecular sieve adsorber V-101 removes water vapour and carbon dioxide that would freeze below 273 K. Downstream of the divider DIV-101, the main heat exchanger E-102 cools the air streams against returning cold products while the turboexpander X-101 expands the side stream to supply refrigeration. Separation takes place in the high-pressure column T-101 and the low-pressure column T-102 joined by the main condenser/reboiler E-103, with throttling valves VLV-101 and VLV-102 reducing liquid pressures between columns. Returning gaseous nitrogen and vaporised oxygen warm through E-102 to recover refrigeration.

## Nomenclature

Each symbol is defined at first use in the text and collected here with its SI unit.

| Symbol | Quantity | Unit |
| :--- | :--- | :--- |
| $a(T),\, b$ | Peng–Robinson attraction and covolume parameters | $\mathrm{Pa\cdot m^6/mol^2},\, \mathrm{m^3/mol}$ |
| $C,\, C_{\mathrm{ref}}$ | Capital cost and reference plant capital cost | USD |
| $C_{p,i}^{\mathrm{ig}}$ | Ideal-gas molar heat capacity of component $i$ | $\mathrm{J/(mol\cdot K)}$ |
| $\mathrm{CRF}$ | Capital recovery factor | $\mathrm{yr^{-1}}$ |
| $D,\, V_{\mathrm{top}}$ | T-101 liquid distillate and T-102 overhead vapour flow rates | $\mathrm{mol/s}$ |
| $F_j,\, L_j,\, V_j$ | Stage $j$ feed, leaving liquid and leaving vapour molar flow rates | $\mathrm{mol/s}$ |
| $h,\, h^{\mathrm{dep}}$ | Molar enthalpy and molar enthalpy departure | $\mathrm{J/mol}$ |
| $K_i$ | Vapour–liquid equilibrium ratio of component $i$ ($y_i/x_i$) | dimensionless |
| $k_{ij}$ | Binary interaction parameter between components $i$ and $j$ | dimensionless |
| $M_{\mathrm{O_2}},\, M_{\mathrm{ref}}$ | Contained oxygen capacity and reference capacity | $\mathrm{t/d}$ |
| $\dot{n}$ | Stream total molar flow rate | $\mathrm{mol/s}$ |
| $P,\, P_{c,i}$ | Pressure and critical pressure of component $i$ | $\mathrm{Pa}$ |
| $Q,\, Q_{\mathrm{cond}},\, Q_{\mathrm{reb}}$ | Heat duty, condenser duty and reboiler duty | $\mathrm{W}$ |
| $R$ | Universal gas constant ($8.3144626$) | $\mathrm{J/(mol\cdot K)}$ |
| $s,\, s^{\mathrm{dep}}$ | Molar entropy and molar entropy departure | $\mathrm{J/(mol\cdot K)}$ |
| $T,\, T_{c,i}$ | Temperature and critical temperature of component $i$ | $\mathrm{K}$ |
| $U_j,\, W_j$ | Stage $j$ liquid and vapour side-draw molar flow rates | $\mathrm{mol/s}$ |
| $v$ | Molar volume | $\mathrm{m^3/mol}$ |
| $W_{\mathrm{comp}},\, W_{\mathrm{exp}}$ | Compressor shaft work input and expander shaft work output | $\mathrm{W}$ |
| $W_{\mathrm{min}}$ | Ideal-gas minimum work of separation | $\mathrm{W}$ |
| $x_i,\, y_i,\, z_i$ | Liquid, vapour and overall mole fractions of component $i$ | dimensionless |
| $\Delta H_{\mathrm{vap}}$ | Pure-component latent heat of vaporisation | $\mathrm{J/mol}$ |
| $\Delta T_{\min}$ | Minimum temperature approach (pinch) in E-102 | $\mathrm{K}$ |
| $\eta_s,\, \eta_{\mathrm{iso}},\, \eta_{\mathrm{II}}$ | Isentropic, isothermal and second-law efficiencies | dimensionless |
| $\hat{\phi}_i^L,\, \hat{\phi}_i^V$ | Liquid and vapour fugacity coefficients of component $i$ | dimensionless |
| $\psi$ | Molar vapour fraction | dimensionless |
| $\omega_i$ | Pitzer acentric factor of component $i$ | dimensionless |

## Model boundaries and assumptions

The unit-operation solver computes steady-state material, equilibrium, summation and enthalpy balances for the 13-unit, 16-stream Linde double-column nitrogen–oxygen–argon flowsheet (C-101, E-101, DIV-101, E-102, X-101, VLV-101, VLV-102, T-101, T-102 and E-103) using the Peng–Robinson (PR) equation of state [47]. Dry air enters as a ternary mixture of nitrogen ($\mathrm{N_2}$), oxygen ($\mathrm{O_2}$) and argon ($\mathrm{Ar}$).

Four physical effects are omitted from the flowsheet solver. Front-end water and carbon dioxide adsorption (V-101) is omitted because the simulation begins with dry, carbon-dioxide-free air. Column tray hydraulics and pressure-drop correlations are omitted because each stage is modelled as a theoretical vapour–liquid equilibrium stage at a specified pressure profile. Heat leak into the cold box is omitted because all cryogenic vessels and valves are treated as adiabatic. The crude argon side column (T-103, E-105) is excluded from the 13-unit double-column flowsheet and is described in the Process panel.

Thermal coupling across the main condenser/reboiler E-103 requires an explicit distinction between two operating bases. In the reference ChemCAD fixture (`Linde_ASU.ccsim`), T-101 and T-102 are converged as uncoupled columns: T-101 rejects $1117.14\ \mathrm{kW}$ in its condenser ($1109.58\ \mathrm{kW}$ under coupled PR), while T-102 absorbs $864.30\ \mathrm{kW}$ in its reboiler ($856.64\ \mathrm{kW}$ under coupled PR), leaving a $+253\ \mathrm{kW}$ ($+22.6\%$) condenser excess. In that uncoupled basis, oxygen leaves T-102 as saturated liquid (stream S13) and absorbs $297.23\ \mathrm{kW}$ to boil inside E-102. Under strict thermal coupling ($Q_{\mathrm{cond,T\text{-}101}} = Q_{\mathrm{reb,T\text{-}102}}$), the duties balance either by vaporising stream S13 inside E-103 to draw gaseous oxygen or by lowering the feed vapour fraction of stream S6 leaving E-102 by approximately 0.18.

## Equation of state and cryogenic phase equilibria

Fluid volumetric, thermal and phase-equilibrium properties are computed from the Peng–Robinson cubic equation of state [47], which relates pressure $P$ ($\mathrm{Pa}$), temperature $T$ ($\mathrm{K}$) and molar volume $v$ ($\mathrm{m^3/mol}$) as

$$P = \frac{R T}{v - b} - \frac{a(T)}{v(v + b) + b(v - b)} \tag{1}$$

where $R = 8.3144626\ \mathrm{J/(mol\cdot K)}$ is the universal gas constant, $a(T)$ ($\mathrm{Pa\cdot m^6/mol^2}$) is the temperature-dependent mixture attraction parameter and $b$ ($\mathrm{m^3/mol}$) is the mixture covolume. Pure-component parameters follow from critical temperature $T_{c,i}$ ($\mathrm{K}$), critical pressure $P_{c,i}$ ($\mathrm{Pa}$) and acentric factor $\omega_i$:

$$a_i(T) = 0.45724\,\frac{R^2 T_{c,i}^2}{P_{c,i}}\,\alpha_i(T), \qquad b_i = 0.07780\,\frac{R T_{c,i}}{P_{c,i}} \tag{2}$$

with $\alpha_i(T) = \left[1 + \kappa_i\left(1 - \sqrt{T/T_{c,i}}\right)\right]^2$ and $\kappa_i = 0.37464 + 1.54226\,\omega_i - 0.26992\,\omega_i^2$. Mixture parameters use van der Waals one-fluid mixing rules with symmetric binary interaction parameters $k_{ij}$:

$$a(T) = \sum_{i=1}^{N_c}\sum_{j=1}^{N_c} x_i x_j \sqrt{a_i(T)\,a_j(T)}\,(1 - k_{ij}), \qquad b = \sum_{i=1}^{N_c} x_i b_i \tag{3}$$

where $N_c = 3$ is the number of components and $x_i$ is the mole fraction of component $i$ in the phase under evaluation. Pure-component critical constants [48] and ideal-gas heat capacity coefficients $C_{p,i}^{\mathrm{ig}}(T) = c_0 + c_1 T + c_2 T^2 + c_3 T^3$ in $\mathrm{J/(mol\cdot K)}$ fitted across 60–600 K are listed below; binary interaction parameters are $k_{\mathrm{N_2\text{-}O_2}} = -0.0119$, $k_{\mathrm{N_2\text{-}Ar}} = -0.0026$ and $k_{\mathrm{O_2\text{-}Ar}} = 0.0104$.

| Component | $T_c$ ($\mathrm{K}$) | $P_c$ ($10^5\ \mathrm{Pa}$) | $\omega$ | $c_0$ | $c_1$ ($10^{-3}$) | $c_2$ ($10^{-6}$) | $c_3$ ($10^{-9}$) |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| Nitrogen ($\mathrm{N_2}$) | 126.20 | 33.98 | 0.0377 | 29.073819 | 0.7581661 | $-5.498111$ | 11.880 |
| Oxygen ($\mathrm{O_2}$) | 154.58 | 50.43 | 0.0222 | 29.416942 | $-5.457868$ | 20.49671 | $-6.459$ |
| Argon ($\mathrm{Ar}$) | 150.86 | 48.98 | $-0.0022$ | 20.786156 | 0.0 | 0.0 | 0.0 |

Across 81–558 K, these polynomials match the ChemCAD DIPPR 107 ideal-gas vapour enthalpies to within 0.006–0.037%. Selecting PR over Soave–Redlich–Kwong (SRK) is decisive for cryogenic air: on feed stream S1 ($298.15\ \mathrm{K}$, $101.3\ \mathrm{kPa}$) and compressed air stream S3 ($298.15\ \mathrm{K}$, $595.0\ \mathrm{kPa}$), PR reproduces the stored ChemCAD enthalpies ($-2268.7\ \mathrm{W}$ and $-13{,}232.0\ \mathrm{W}$) to $+0.009\%$ and $+0.005\%$, whereas SRK deviates by $+17.2\%$ and $+17.1\%$.

Molar enthalpy $h$ ($\mathrm{J/mol}$) and molar entropy $s$ ($\mathrm{J/(mol\cdot K)}$) combine the ideal-gas contribution from reference state $(T_{\mathrm{ref}}, P_{\mathrm{ref}})$ with the analytical PR departure functions $h^{\mathrm{dep}}$ and $s^{\mathrm{dep}}$:

$$h(T, P, \mathbf{z}) = \sum_{i=1}^{N_c} z_i \int_{T_{\mathrm{ref}}}^{T} C_{p,i}^{\mathrm{ig}}(T')\,dT' + h^{\mathrm{dep}}(T, P, \mathbf{z}) \tag{4}$$

$$s(T, P, \mathbf{z}) = \sum_{i=1}^{N_c} z_i \left[\int_{T_{\mathrm{ref}}}^{T} \frac{C_{p,i}^{\mathrm{ig}}(T')}{T'}\,dT' - R \ln\!\left(\frac{z_i P}{P_{\mathrm{ref}}}\right)\right] + s^{\mathrm{dep}}(T, P, \mathbf{z}) \tag{5}$$

where $\mathbf{z}$ is the overall mole-fraction vector. At vapour–liquid equilibrium, component fugacities match across phases ($\hat{f}_i^V = \hat{f}_i^L$), giving the equilibrium ratio $K_i = y_i / x_i = \hat{\phi}_i^L / \hat{\phi}_i^V$, where $\hat{\phi}_i^L$ and $\hat{\phi}_i^V$ are the liquid and vapour fugacity coefficients from Eq. (1). Given overall composition $\mathbf{z}$ and equilibrium ratios $K_i$, the molar vapour fraction $\psi$ satisfies the Rachford–Rice equation:

$$\sum_{i=1}^{N_c} \frac{z_i (K_i - 1)}{1 + \psi (K_i - 1)} = 0 \tag{6}$$

Three numerical safeguards are required for cryogenic air. First, temperature lower bounds in enthalpy-pressure ($PH$) flashes and stage solvers must be lowered to $T_{\mathrm{lo}} = 60\ \mathrm{K}$ (above the $63.15\ \mathrm{K}$ nitrogen triple point and below the $79.5\ \mathrm{K}$ valve outlet); a $100\text{–}120\ \mathrm{K}$ hydrocarbon floor causes cryogenic flashes to diverge. Second, bubble-point and dew-point root searches cap the upper bracket at the subcritical pseudocritical limit $\min(T_{\mathrm{hi}}, \max(1.05\sum z_i T_{c,i}, 0.999\max_i T_{c,i}))$ with a 24-point coarse scan. Third, when the cubic compressibility polynomial returns a single real root (supercritical air or single-phase vapour), the phase is classified by reduced volume ($v / b > 3.0 \Rightarrow \psi = 1.0$) so single-phase vapour is never misclassified as liquid.

## Compression, aftercooling, expansion and throttling

Rotating machinery is solved from real-gas PR entropy and enthalpy balances rather than ideal-gas polytropic formulas. For the main air compressor C-101 (operating from $P_{\mathrm{in}}$ to $P_{\mathrm{out}}$ at isentropic efficiency $\eta_s$), the reversible outlet temperature $T_{\mathrm{out},s}$ satisfies the constant-entropy condition

$$s(T_{\mathrm{out},s}, P_{\mathrm{out}}, \mathbf{z}) = s(T_{\mathrm{in}}, P_{\mathrm{in}}, \mathbf{z}) \tag{7}$$

Actual outlet enthalpy $h_{\mathrm{out}}$ and compressor shaft work input $W_{\mathrm{comp}}$ ($\mathrm{W}$) then follow from the definition of isentropic efficiency:

$$h_{\mathrm{out}} = h_{\mathrm{in}} + \frac{h_{\mathrm{out},s} - h_{\mathrm{in}}}{\eta_s}, \qquad W_{\mathrm{comp}} = \dot{n}\,(h_{\mathrm{out}} - h_{\mathrm{in}}) \tag{8}$$

where $\dot{n}$ ($\mathrm{mol/s}$) is the total molar flow rate. Inverting Eq. (4) at $(h_{\mathrm{out}}, P_{\mathrm{out}})$ yields the actual discharge temperature $T_{\mathrm{out}}$. For the turboexpander X-101, shaft work is extracted rather than supplied, so $\eta_s$ multiplies the isentropic enthalpy drop:

$$h_{\mathrm{out}} = h_{\mathrm{in}} - \eta_s\,(h_{\mathrm{in}} - h_{\mathrm{out},s}), \qquad W_{\mathrm{exp}} = \dot{n}\,(h_{\mathrm{in}} - h_{\mathrm{out}}) \tag{9}$$

Worked check. On the ChemCAD fixture basis, C-101 ($\eta_s = 0.75$) yields $T_{\mathrm{out}} = 557.48\ \mathrm{K}$ and $W_{\mathrm{comp}} = 2126.19\ \mathrm{kW}$ against stored values of $557.67\ \mathrm{K}$ ($-0.19\ \mathrm{K}$) and $2128.14\ \mathrm{kW}$ ($-0.09\%$). Turboexpander X-101 ($\eta_s = 0.80$) yields $T_{\mathrm{out}} = 108.45\ \mathrm{K}$ ($\psi = 1.0$) and $W_{\mathrm{exp}} = 40.01\ \mathrm{kW}$ against $108.44\ \mathrm{K}$ ($+0.01\ \mathrm{K}$) and $40.04\ \mathrm{kW}$ ($-0.06\%$).

To interpret how discharge pressure affects multi-stage intercooled compression, the reversible isothermal ideal-gas work provides an analytical reference:

$$P_{\mathrm{MAC,iso}} = \frac{\dot{n}\, R\, T_1 \ln(P_2 / P_1)}{\eta_{\mathrm{iso}}} \tag{10}$$

where $T_1$ ($\mathrm{K}$) is the suction temperature, $P_1$ and $P_2$ ($\mathrm{Pa}$) are the suction and discharge pressures and $\eta_{\mathrm{iso}}$ is the isothermal efficiency. Eq. (10) applies to ideal-gas intercooled compression and shows that compression work grows with the logarithm of the pressure ratio rather than linearly with pressure.

Aftercooler E-101 cools the compressed air to $T_{\mathrm{out}} = 298.15\ \mathrm{K}$ at constant pressure (or fixed pressure drop), rejecting heat duty $Q = \dot{n}(h_{\mathrm{out}} - h_{\mathrm{in}}) = -2137.21\ \mathrm{kW}$ ($-2138.92\ \mathrm{kW}$ standalone) against $-2139.10\ \mathrm{kW}$ in the fixture ($+0.09\%$). Divider DIV-101 splits stream S3 adiabatically at fixed molar fractions (0.8800 to S4, 0.1200 to S5).

Throttling valves VLV-101 (stream S8 to S9) and VLV-102 (stream S11 to S12) execute adiabatic, zero-work Joule–Thomson expansions governed by the isenthalpic $PH$ flash

$$h(T_{\mathrm{out}}, P_{\mathrm{out}}, \mathbf{z}) = h(T_{\mathrm{in}}, P_{\mathrm{in}}, \mathbf{z}) \tag{11}$$

Because cryogenic liquids enter near their bubble points at column pressure, lowering pressure across the valve flashes roughly 17% of the stream to vapour and cools the two-phase mixture by 16–17 K. Passing the PR bubble-point enthalpy of the upstream column outlet into Eq. (11) yields $82.86\ \mathrm{K}$ and $\psi = 0.1694$ for VLV-101 (fixture $83.00\ \mathrm{K}$, $0.1685$) and $79.49\ \mathrm{K}$ and $\psi = 0.1742$ for VLV-102 (fixture $79.73\ \mathrm{K}$, $0.1741$). Note that passing an unadjusted external temperature directly into a temperature–pressure flash for a narrow-boiling saturated liquid can flip its phase because a $0.2\ \mathrm{K}$ difference in predicted bubble point crosses the phase boundary; passing upstream enthalpy removes this sensitivity in a coupled flowsheet.

## Cryogenic stage-by-stage rectification (MESH equations)

Both distillation columns are solved rigorously by simultaneous Material, Equilibrium, Summation and Enthalpy (MESH) equations on $N$ equilibrium stages numbered bottom-up ($j = 0$ at the bottom stage to $j = N - 1$ at the top stage). On each stage $j$, the residual system is:

$$L_{j+1} x_{i,j+1} + V_{j-1} y_{i,j-1} + F_j z_{i,j} - (L_j + U_j) x_{i,j} - (V_j + W_j) y_{i,j} = 0 \tag{12a}$$

$$y_{i,j} - K_{i,j}(T_j, P_j, \mathbf{x}_j, \mathbf{y}_j)\, x_{i,j} = 0 \tag{12b}$$

$$\sum_{i=1}^{N_c} x_{i,j} - 1 = 0, \qquad \sum_{i=1}^{N_c} y_{i,j} - 1 = 0 \tag{12c}$$

$$L_{j+1} h_{j+1}^L + V_{j-1} h_{j-1}^V + F_j h_{F,j} - (L_j + U_j) h_j^L - (V_j + W_j) h_j^V + Q_j = 0 \tag{12d}$$

where $L_j$ and $V_j$ ($\mathrm{mol/s}$) are the liquid and vapour flows leaving stage $j$, $F_j$ is the feed flow entering stage $j$ with composition $z_{i,j}$ and arbitrary-phase molar enthalpy $h_{F,j}$ ($\mathrm{J/mol}$), $U_j$ and $W_j$ are liquid and vapour side draws, $h_j^L$ and $h_j^V$ are the equilibrium phase enthalpies from Eq. (4) and $Q_j$ ($\mathrm{W}$) is the external heat input on stage $j$ (zero on adiabatic trays).

Unlike a conventional hydrocarbon column with two degrees of freedom (both reboiler and condenser), each Linde column has a single degree of freedom:

- **High-pressure column T-101** (`has_reboiler=False`, `has_condenser=True`, 20 trays plus total condenser): vapour–liquid air feed S6 enters stage 0, supplying the rising vapour directly without a reboiler. Specifying liquid distillate $D = 103.8268\ \mathrm{mol/s}$ (or condenser duty $Q_{\mathrm{cond}}$) closes the square system.
- **Low-pressure column T-102** (`has_reboiler=True`, `has_condenser=False`, reboiler plus 35 trays): three feeds enter at distinct heights (throttled liquid nitrogen S12 at stage 35 providing top reflux, expanded air S7 at stage 24 and throttled rich liquid S9 at stage 19) without an overhead condenser. Specifying overhead vapour $V_{\mathrm{top}} = 233.2758\ \mathrm{mol/s}$ (or reboiler duty $Q_{\mathrm{reb}}$) closes the square system.

Three numerical adaptations stabilize convergence for cryogenic air. Stage enthalpy residuals in Eq. (12d) are scaled by a cryogenic latent-heat scale $\lambda_{\mathrm{scale}} \approx 6\ \mathrm{kJ/mol}$ (roughly one-fifth of hydrocarbon values) so enthalpy and material residuals share unit magnitude. Feed enthalpies $h_{F,j}$ are passed directly from upstream PH/TP states to preserve two-phase feed quality. The solver constructs an $O(N)$ hybrid dense Jacobian—exact analytical derivatives with respect to $L_j, V_j, Q_{\mathrm{reb}}$ and $D$ combined with stage-local finite differences with respect to $x_{i,j}$ and $T_j$—and solves the resulting system by trust-region nonlinear least squares. On the ChemCAD fixture basis, T-101 converges to maximum material and enthalpy residuals of $1.59\times 10^{-12}\ \mathrm{mol/s}$ and $9.78\times 10^{-9}\ \mathrm{W}$, and T-102 converges to $2.20\times 10^{-11}\ \mathrm{mol/s}$ and $2.71\times 10^{-7}\ \mathrm{W}$.

Heat transfer across the main condenser/reboiler E-103 requires the condensing nitrogen at the top of T-101 to stand at a higher temperature than the boiling oxygen at the bottom of T-102. At atmospheric pressure, pure nitrogen boils at $77.4\ \mathrm{K}$ while pure oxygen boils at $90.2\ \mathrm{K}$, so heat would flow in the wrong direction. Raising T-101 to approximately $560\ \mathrm{kPa}$ lifts nitrogen's saturation temperature above oxygen's at approximately $130\ \mathrm{kPa}$, producing a positive temperature driving force $\Delta T_{\mathrm{E\text{-}103}} = T_{\mathrm{cond,T\text{-}101}} - T_{\mathrm{reb,T\text{-}102}} = +3.21\ \mathrm{K}$ under PR ($95.71\ \mathrm{K}$ against $92.50\ \mathrm{K}$) compared with $+3.59\ \mathrm{K}$ in the fixture ($95.89\ \mathrm{K}$ against $92.31\ \mathrm{K}$). The integrated Clausius–Clapeyron relation provides the pure-component vapour-pressure picture plotted in Fig. T2:

$$\ln \frac{p_b^*}{p_a^*} = -\frac{\Delta H_{\mathrm{vap}}}{R}\left(\frac{1}{T_b} - \frac{1}{T_a}\right) \tag{13}$$

where $p_a^*$ and $p_b^*$ ($\mathrm{Pa}$) are pure-component vapour pressures at saturation temperatures $T_a$ and $T_b$ ($\mathrm{K}$) and $\Delta H_{\mathrm{vap}}$ ($\mathrm{J/mol}$) is the constant latent heat of vaporisation ($5570\ \mathrm{J/mol}$ for nitrogen at $77.4\ \mathrm{K}$; $6820\ \mathrm{J/mol}$ for oxygen at $90.2\ \mathrm{K}$ [40]). Eq. (13) applies to pure components with ideal vapour and constant latent heat; at $560\ \mathrm{kPa}$ and $130\ \mathrm{kPa}$ it estimates $96.4\ \mathrm{K}$ and $92.7\ \mathrm{K}$ ($\Delta T = 3.7\ \mathrm{K}$), whereas the PR mixture MESH calculation accounts for both real-gas compressibility and the presence of oxygen and argon.

## Multi-stream main heat exchanger and flowsheet convergence

Main heat exchanger E-102 exchanges heat simultaneously among two hot passes (main air S4 $\to$ S6 and turbine air S5 $\to$ S16) and two cold passes (low-pressure nitrogen S10 $\to$ S14 and liquid oxygen S13 $\to$ S15). Overall adiabatic energy conservation equates the total enthalpy released by the hot passes to that absorbed by the cold passes:

$$\sum_{k \in \mathrm{hot}} \dot{n}_k\,(h_{k,\mathrm{in}} - h_{k,\mathrm{out}}) = \sum_{m \in \mathrm{cold}} \dot{n}_m\,(h_{m,\mathrm{out}} - h_{m,\mathrm{in}}) \tag{14}$$

Because both partial condensation of main air (S4 $\to$ S6) and boiling of liquid oxygen (S13 $\to$ S15) occur inside E-102, constant-heat-capacity methods cannot detect internal pinches. The EOS-backed solver (`solve_lngh_eos`) therefore discretizes every pass in enthalpy space with a linear pressure profile from inlet to outlet, evaluating a PR $PH$ flash (with $T_{\mathrm{lo}} = 60\ \mathrm{K}$) at each grid point to construct the hot and cold composite temperature–enthalpy curves $T_{\mathrm{hot}}(H)$ and $T_{\mathrm{cold}}(H)$. Feasibility requires a positive approach across the entire enthalpy domain:

$$\Delta T_{\min} = \min_{0 \le H \le Q_{\mathrm{tot}}} \left[T_{\mathrm{hot}}(H) - T_{\mathrm{cold}}(H)\right] > 0 \tag{15}$$

On the ChemCAD fixture, total hot duty ($1605.19\ \mathrm{kW}$ from S4 $\to$ S6 plus $143.79\ \mathrm{kW}$ from S5 $\to$ S16, totalling $1748.98\ \mathrm{kW}$) balances total cold duty ($1451.75\ \mathrm{kW}$ for S10 $\to$ S14 plus $297.23\ \mathrm{kW}$ for S13 $\to$ S15, totalling $1748.98\ \mathrm{kW}$) to within $0.20\ \mathrm{W}$. Stream S15 leaves as saturated vapour at $92.14\ \mathrm{K}$ (a slight drop from $92.31\ \mathrm{K}$ caused by the $5\ \mathrm{kPa}$ pressure drop) because vaporising $44.50\ \mathrm{mol/s}$ of $99.5\%$ oxygen and warming the nitrogen stream exhausts the available hot duty. No temperature cross occurs: the global pinch is $\Delta T_{\min} = 5.00\ \mathrm{K}$ at the warm end ($298.15\ \mathrm{K}$ vs. $293.15\ \mathrm{K}$), an interior local minimum of $\Delta T = 8.02\ \mathrm{K}$ ($8.10\ \mathrm{K}$ standalone) occurs where the oxygen boiling plateau meets main-air partial condensation, and the cold-end approach is $19.15\ \mathrm{K}$. Solving Eq. (14) for the unknown outlet state of stream S6 (with $T_{16} = 153.15\ \mathrm{K}$, $T_{14} = 293.15\ \mathrm{K}$ and $\psi_{15} = 1.0$) yields $T_6 = 100.13\ \mathrm{K}$ and $\psi_6 = 0.8905$ against $100.15\ \mathrm{K}$ ($-0.02\ \mathrm{K}$) and $0.8920$ in ChemCAD, with $<10^{-3}\ \mathrm{W}$ energy imbalance.

Flowsheet topology allows the entire 13-unit recycle network to be converged by tearing a single stream. Because the compression and expansion train (C-101 $\to$ E-101 $\to$ DIV-101 $\to$ X-101) is acyclic when $T_{16}$ is specified, tearing stream S6 (one scalar variable, $T_6$) yields a clean sequential-modular execution order: T-101 $\to$ VLV-101 and VLV-102 $\to$ E-103/T-102 $\to$ E-102, closing back onto S6. Bounded Wegstein acceleration with scaled residual checking converges the tear loop in 2 iterations from a perturbed guess of $T_6 = 115\ \mathrm{K}$.

## Minimum work of separation, second-law efficiency and unit cost

To benchmark the real-gas flowsheet power against the thermodynamic limit, the ideal-gas minimum work of separation $W_{\mathrm{min}}$ ($\mathrm{W}$) evaluates the entropy decrease from ambient feed air to the separated products and waste stream at ambient temperature $T_1$:

$$W_{\mathrm{min}} = R\,T_1 \left[\sum_{\mathrm{out}} \sum_{i=1}^{N_c} \dot{n}_{i,\mathrm{out}} \ln x_{i,\mathrm{out}} - \sum_{i=1}^{N_c} \dot{n}_{i,\mathrm{feed}} \ln x_{i,\mathrm{feed}}\right] \tag{16}$$

where $\dot{n}_{i,\mathrm{out}}$ ($\mathrm{mol/s}$) and $x_{i,\mathrm{out}}$ are the component molar flow rate and mole fraction in each leaving product and waste stream. Second-law efficiency is the ratio of minimum work to net plant power $P_{\mathrm{net}}$ ($\mathrm{W}$):

$$\eta_{\mathrm{II}} = \frac{W_{\mathrm{min}}}{P_{\mathrm{net}}} \tag{17}$$

On the reference plant slate ($1000\ \mathrm{kmol/h}$ dry air, $94.3\%$ oxygen recovery at $99.0\ \mathrm{mol\%}$ purity), Eq. (16) gives $W_{\mathrm{min}} = 330\ \mathrm{kW}$ ($52.1\ \mathrm{kWh/t}$ of contained oxygen, within the $51\text{–}53\ \mathrm{kWh/t}$ benchmark [8]). Against reported commercial cryogenic specific power of $200\text{–}260\ \mathrm{kWh/t}$ [8][9][10], Eq. (17) gives $\eta_{\mathrm{II}} = 0.20\text{–}0.26$, with the gap between $P_{\mathrm{net}}$ and $W_{\mathrm{min}}$ representing compressor inefficiency, finite temperature differences in E-102 and E-103, valve throttling and pressure drops.

Capital cost $C$ (2018 USD) scales from a single-train commercial reference plant ($C_{\mathrm{ref}} = 118\ \mathrm{million\ USD}$ at $M_{\mathrm{ref}} = 2470\ \mathrm{t/d}$ contained oxygen, corresponding to $72{,}000\ \mathrm{Nm^3/h}$ [15][39]) by the six-tenths-family capacity exponent $e = 0.70$ [37][38]:

$$C = C_{\mathrm{ref}} \left(\frac{M_{\mathrm{O_2}}}{M_{\mathrm{ref}}}\right)^e, \qquad \mathrm{CRF} = \frac{i\,(1+i)^n}{(1+i)^n - 1} \tag{18}$$

where $M_{\mathrm{O_2}}$ ($\mathrm{t/d}$) is the contained oxygen capacity, $\mathrm{CRF}$ ($\mathrm{yr^{-1}}$) is the capital recovery factor at discount rate $i$ (default $0.08$) over plant life $n$ (default $25\ \mathrm{yr}$, giving $\mathrm{CRF} = 0.0937\ \mathrm{yr^{-1}}$). Eq. (18) applies only within a single-train plant configuration. Annualised unit cost (USD/t contained oxygen) sums the annual capital charge ($\mathrm{CRF}\cdot C$), annual electricity cost ($8000\ \mathrm{h/yr}$ multiplied by plant power and electricity price) and non-electricity operating cost ($0.04\,C$ [17]), divided by annual contained oxygen production.

## Validation against ChemCAD

Every unit operation in the cryogenic solver was verified against the converged 16-stream, 13-unit ChemCAD Linde ASU fixture (`flowsheet-linde-asu-stored.json`).

| Unit | Operation | PR Solver | ChemCAD Fixture | Difference |
| :--- | :--- | :--- | :--- | :--- |
| C-101 (Unit 1) | Compressor ($\eta_s = 0.75$) | $557.48\ \mathrm{K}$, $2126.19\ \mathrm{kW}$ | $557.67\ \mathrm{K}$, $2128.14\ \mathrm{kW}$ | $-0.19\ \mathrm{K}$, $-0.09\%$ |
| E-101 (Unit 2) | Aftercooler ($298.15\ \mathrm{K}$) | $-2137.21\ \mathrm{kW}$ | $-2139.10\ \mathrm{kW}$ | $+0.09\%$ |
| DIV-101 (Unit 13) | Divider (3 $\to$ 4, 5) | 0.8800 / 0.1200 | 0.8800 / 0.1200 | $<10^{-5}\ \mathrm{mol/s}$ |
| X-101 (Unit 5) | Expander ($\eta_s = 0.80$) | $108.45\ \mathrm{K}$, $40.01\ \mathrm{kW}$ | $108.44\ \mathrm{K}$, $40.04\ \mathrm{kW}$ | $+0.01\ \mathrm{K}$, $-0.06\%$ |
| VLV-101 (Unit 12) | JT valve (8 $\to$ 9) | $82.86\ \mathrm{K}$, $\psi = 0.1694$ | $83.00\ \mathrm{K}$, $\psi = 0.1685$ | $-0.14\ \mathrm{K}$, $+0.0009$ |
| VLV-102 (Unit 11) | JT valve (11 $\to$ 12) | $79.49\ \mathrm{K}$, $\psi = 0.1742$ | $79.73\ \mathrm{K}$, $\psi = 0.1741$ | $-0.24\ \mathrm{K}$, $+0.0001$ |
| T-101 (HP Col) | 20 trays + cond ($D = 103.83\ \mathrm{mol/s}$) | $95.71\text{–}99.59\ \mathrm{K}$, $1109.58\ \mathrm{kW}$ | $95.89\text{–}99.67\ \mathrm{K}$, $1117.14\ \mathrm{kW}$ | $-0.18\ \mathrm{K}$, $-0.68\%$ |
| T-102 (LP Col) | Reb + 35 trays ($V_{\mathrm{top}} = 233.28\ \mathrm{mol/s}$) | $80.98\text{–}92.50\ \mathrm{K}$, $856.64\ \mathrm{kW}$ | $81.12\text{–}92.31\ \mathrm{K}$, $864.30\ \mathrm{kW}$ | $-0.14\ \mathrm{K}$, $-0.89\%$ |
| E-102 (Unit 3) | 4-stream LNGH (solving S6) | S6: $100.13\ \mathrm{K}$, $\psi = 0.8905$ | S6: $100.15\ \mathrm{K}$, $\psi = 0.8920$ | $-0.02\ \mathrm{K}$, $-0.0014$ |

Product compositions agree across both columns: T-101 overhead S11 reaches $0.9949/0.0025/0.0027$ ($\mathrm{N_2/O_2/Ar}$) against $0.9950/0.0017/0.0033$; T-101 bottoms S8 reaches $0.6234/0.3624/0.0142$ against $0.6233/0.3629/0.0138$; T-102 overhead S10 reaches $0.9302/0.0596/0.0102$ against $0.9302/0.0597/0.0101$; and T-102 bottoms S13 reaches $0.0000/0.9952/0.0048$ against $0.0000/0.9950/0.0050$. Across all nine units, outlet temperatures match ChemCAD to within $0.01\text{–}0.24\ \mathrm{K}$ and duties and shaft works match to within $0.06\text{–}0.89\%$.

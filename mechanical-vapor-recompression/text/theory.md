# Theory

Evaporation separates a solvent from a solution by boiling the
solvent off, and the heat that does it is the latent heat of
every kilogram boiled. A steam-driven evaporator pays that heat
once, in live steam, and throws the vapour's latent heat away to
cooling water. Mechanical vapour recompression (MVR) instead
compresses the vapour the evaporator has just raised, so that
the vapour condenses a few kelvin hotter than it boiled and
gives its latent heat back to the same evaporator through the heating element. MVR is the standard choice where a large evaporation duty runs continuously at a small temperature lift — concentration and
crystallisation duties of the kind the Process panel describes
— and the design questions are quantitative ones: how much work
a given lift costs, how much heat-transfer area a given lift
buys, and where the comparison against live steam lands. Those
are the questions this page answers with a live model.

## Key points

Six relations organise everything that follows. Temperature lift $\Delta T_{lift}$, in K, is the difference between the condensing temperature on the heating side and the saturation temperature of pure water at the separator pressure — the rise
in saturation temperature the compression must impart to the
vapour (section 4 splits it into its three parts); the pressure ratio $r_p$, the
compressor discharge pressure divided by its suction pressure,
is dimensionless; the specific energy $e_{sp}$, in kWh per
tonne of water evaporated, and the coefficient of performance
(COP), dimensionless, the heating element duty divided by the
electric power, are the two figures of merit; and the heat-transfer area $A$, in
m², is what the lift buys in hardware. Values quoted in this
opening are at the design basis — an evaporation rate of
5,000 kg/h at 80 °C, a lift of 10 K and an isentropic
efficiency of 0.75 — unless a guided experiment changes them. Each item below is a preview of a design outcome; the section named in the item derives that outcome.

1. **The lift sets the pressure ratio, and the ratio sets the work.** Raising the vapour's condensing temperature by the lift means raising its saturation pressure from the suction pressure to the discharge pressure (section 2), and the isentropic work grows with the ratio of the two (section 5). In the App, raise the temperature lift from 10 K to 20 K: pressure ratio rises from 1.49 to 2.16, electric power rises from 133.1 kW to 270.7 kW, specific energy rises from 26.6 kWh/t to 54.1 kWh/t, and COP decreases from 24.1 to 11.8, at an unchanged heating element duty of 3,204 kW.
2. **Only part of the lift transfers heat.** Of the 10 K lift, 2 K is the boiling-point elevation of the solution and 1 K is an allowance for pressure-drop and desuperheating losses, so the temperature difference that actually drives heat across the heating element wall, $\Delta T_{tr}$, in K, is 7 K, and the area follows from the duty divided by that difference (sections 4 and 6). A smaller lift can be tested in the App by lowering the temperature lift from 10 K to 5 K: transfer difference decreases from 7 K to 2 K, area rises from 183.1 m² to 640.7 m², and COP rises from 24.1 to 48.6 — a smaller lift is cheaper to run and dearer to build.
3. **At a fixed lift, a hotter evaporator is cheaper to compress.** The saturation pressure curve of water steepens as temperature rises, so the same temperature interval is a smaller pressure ratio at a higher temperature (section 2), and a smaller ratio is less work per kilogram (section 5). Raising the evaporator temperature in the App from 80 °C to 100 °C gives the temperature effect: suction pressure rises from 43.6 kPa to 94.3 kPa, pressure ratio decreases from 1.49 to 1.42, actual compression work decreases from 91.0 kJ/kg to 84.6 kJ/kg, and specific energy decreases from 26.6 kWh/t to 24.7 kWh/t.
4. **The compressor efficiency divides the work, and changes nothing else.** The actual specific work is the isentropic work divided by the isentropic efficiency $\eta_{is}$, dimensionless (section 5); the pressures, the duty and the area are set before the efficiency enters. For the efficiency alone, lower the compressor isentropic efficiency in the App from 0.75 to 0.60: actual work rises from 91.0 kJ/kg to 113.8 kJ/kg, electric power rises from 133.1 kW to 166.3 kW, and COP decreases from 24.1 to 19.3, while pressure ratio stays at 1.49, heating element duty at 3,204 kW and area at 183.1 m².
5. **Scale changes every flow and power in proportion, and no intensive quantity.** The model is linear in the evaporation rate: the feed is five times the evaporation and the concentrate four times it (section 1), and the duty, the powers and the area are each the evaporation rate times a per-kilogram quantity (sections 3, 5 and 6). Scale can be tested in the App by raising the evaporation rate from 5,000 kg/h to 10,000 kg/h: feed rises from 25,000 kg/h to 50,000 kg/h, heating element duty from 3,204 kW to 6,407 kW, electric power from 133.1 kW to 266.1 kW and area from 183.1 m² to 366.1 m², while COP stays at 24.1 and specific energy at 26.6 kWh/t.
6. **Prices move the payback, and nothing physical.** The App compares the MVR plant's annual electricity cost with the live-steam cost of a steam-driven single-effect evaporator doing the same duty, and the simple payback is the installed capital divided by the annual saving. Prices can be tested in the App by raising the electricity price from 0.10 USD/kWh to 0.20 USD/kWh: annual MVR cost rises from 106,459 USD/yr to 212,918 USD/yr and payback lengthens from 1.22 yr to 1.34 yr; no pressure, flow, duty or area changes, and the cost chart shows the MVR bar doubling while the steam bar stands.

## How the demonstration is done

App panel inputs are the evaporation rate, the evaporator temperature, the temperature
lift and the compressor isentropic efficiency, together with
three economics assumptions: the electricity price, the steam
price and the operating hours. Its outputs are the metric cards
(electric power, COP, specific energy, heating element duty, pressure
ratio and simple payback), the derived-quantities table
(suction and discharge pressures, condensing temperature,
transfer temperature difference, isentropic and actual work,
discharge temperature, the vapour temperature after the trim
cooler, shaft power, heat-transfer area,
condensing-side duty, trim cooler duty, feed, concentrate, condensate and the
live-steam flow of the single-effect alternative), the chart of
specific energy against temperature lift with the current point
marked, and the chart of annual operating cost, MVR against
steam. Every guided experiment above changes one of those
inputs and reads the effect off those outputs. The Process
panel supplies the physical route each key point refers to:

| Key point | Process sections |
|---|---|
| 1. Lift, ratio and work | MVR compressor; Heating element, condensate and heat recovery |
| 2. Only part of the lift transfers heat | Falling-film evaporator and separator; Heating element, condensate and heat recovery |
| 3. A hotter evaporator compresses cheaper | Falling-film evaporator and separator; Condensate preheater |
| 4. Efficiency divides the work | MVR compressor |
| 5. Scale is proportional | The process in one view; Products and battery limits |
| 6. Prices move the payback | Economics panel; the App cost chart |

## 1. The balance structure

A single steady state of the plant on the Process sheet is computed by the model. Its inputs are the evaporation rate $\dot{m}_{evap}$, in
kg/h; the evaporator (boiling) temperature $T_{evap}$, in °C; the
total temperature lift $\Delta T_{lift}$, in K; and the compressor
isentropic efficiency $\eta_{is}$, dimensionless. Every other
quantity is derived from these four, in the order of the sections
below, and the App panel displays the derived quantities of
sections 2 to 7.

One design-basis assumption fixes the mass balance: the evaporation fraction $f$, the evaporated mass flow divided by the
feed mass flow, is $f = 0.20$. The feed mass flow $\dot{m}_{feed}$,
in kg/h, the concentrate mass flow $\dot{m}_{conc}$, in kg/h, and
the condensate mass flow $\dot{m}_{cond}$, in kg/h, then follow by
definition and by the overall balance:

$$\dot{m}_{feed} = \frac{\dot{m}_{evap}}{f}, \qquad
\dot{m}_{conc} = \dot{m}_{feed} - \dot{m}_{evap}, \qquad
\dot{m}_{cond} = \dot{m}_{evap} \tag{1}$$

The condensate equals the evaporation because all vapour raised
in the separator is compressed and condensed in the heating element:
vapour is neither vented (the non-condensable vent carries gases,
not steam, in the model's balance) nor accumulated at steady
state. At the design basis the three relations give
25,000 kg/h of feed, 20,000 kg/h of concentrate and 5,000 kg/h of
condensate, and the overall balance closes exactly:
$\dot{m}_{feed} = \dot{m}_{conc} + \dot{m}_{cond}$.

## 2. Saturation pressure: the Antoine equation

Compression is useful only because saturation temperature rises
with pressure. Saturation pressure of water $p^{sat}$, in kPa, is needed at two temperatures: the boiling temperature,
which sets the compressor suction pressure, and the condensing
temperature, which sets the discharge pressure. It uses the
Antoine equation, an empirical three-constant relation between
saturation pressure and temperature $T$, in °C:

$$\log_{10}\left(\frac{p^{sat}}{\mathrm{kPa}}\right) =
A_{Ant} - \frac{B}{C + T} \tag{2}$$

where $A_{Ant}$, $B$ and $C$ are empirical constants for water: $A_{Ant}$ is
dimensionless, and $B$ and $C$ are in °C. The model uses the
constants tabulated in Perry's Chemical Engineers' Handbook [1]
for pressure in kPa: $A_{Ant} = 7.19621$,
$B = 1730.63$ °C, $C = 233.426$ °C below 99 °C, and
$A_{Ant} = 7.26509$, $B = 1810.94$ °C, $C = 244.485$ °C from 99 °C
upward, so the equation gives the pressure directly in kPa.
Against the steam tables [2], the correlation checks as follows: at 60 °C the equation gives 19.9 kPa against a table value of 19.94 kPa; at 80 °C, 47.3 kPa against 47.39 kPa; at 100 °C,
101.9 kPa against 101.33 kPa. Agreement within 1% at all three temperatures is asserted by the model's tests. The Antoine equation is a
fit, not a law; the IAPWS formulation [2] is the primary standard
where higher accuracy is required, and the Theory text uses the
fit because its error is small next to the efficiency and
coefficient assumptions of sections 5 and 6.

Step by step at the design basis: the solution boils at
$T_{evap} = 80$ °C, and pure water at the separator pressure
saturates 2 K lower, at 78 °C, by the boiling-point elevation of
section 4, so the suction pressure is
$p_1 = p^{sat}(78\ \mathrm{°C}) = 43.6$ kPa. Condensing temperature is 88 °C (section 4 builds it from the boiling temperature, the transfer difference and the loss allowance), giving the discharge pressure
$p_2 = p^{sat}(88\ \mathrm{°C}) = 64.9$ kPa.

### Saturation pressure across the lift

Figure T1 plots Eq. (2) over the operating range and marks the
three suction–discharge pairs of key point 3. Each dotted
segment joins the suction point of one evaporator temperature —
a filled circle at the pure-water saturation temperature
$T_{evap} - \Delta T_{BPE}$ — to its discharge point, an open
square at the condensing temperature; the ratio $r_p$ printed
beside the segment is the pressure ratio of Eq. (8) at that
temperature, and the orange pair is the design case worked above.
The steepening of the curve is the whole content of key point 3:
the same 10 K lift spans a ratio of 1.57 at a 60 °C evaporator
and only 1.42 at 100 °C.

[[FIG_T1]]

Fig. T1 | The same 10 K lift is a smaller pressure ratio at a higher temperature. Saturation pressure of water from Eq. (2), with the Antoine constants of ref [1] checked against ref [2]; suction points (filled circles) and discharge points (open squares) at evaporator temperatures of 60 °C, 80 °C (design, orange) and 100 °C, each pair joined across the 10 K lift of section 4.

## 3. Latent heat and the heating element duty

The specific latent heat of vaporisation $h_{fg}$, in kJ/kg, is
the heat that must be supplied to evaporate one kilogram of liquid
at constant temperature. It decreases as temperature rises and reaches zero at the critical point. The model uses the linear fit

$$h_{fg} = 2501 - 2.43\,T \tag{3}$$

with $T$ in °C and $h_{fg}$ in kJ/kg. At 80 °C the fit gives
2306.6 kJ/kg against the steam-table value 2308.8 kJ/kg [2], an
error of 0.1%, asserted in the model's tests.

Heating element duty $Q$, in kW, is the heat the condensing vapour must deliver. A steady-flow energy balance on the evaporator,
with the feed entering at its boiling point (the preheater of the
Process panel brings it there), the concentrate leaving at the
boiling point, and no heat loss term in the model, leaves a single
term: the heat to vaporise $\dot{m}_{evap}$:

$$Q = \frac{\dot{m}_{evap}}{3600}\,h_{fg}(T_{evap}) \tag{4}$$

where the factor 3600 converts kg/h to kg/s so that kg/s times
kJ/kg gives kJ/s, which is kW. At the design basis,
$Q = (5000/3600) \times 2306.6 = 3203.6$ kW.

What the preheater removes is shown by the general form of the balance.
If the feed entered at a temperature $T_{in}$, in °C, below its
boiling point, the duty would have a feed sensible-heat term,

$$Q = \frac{1}{3600}\left[\dot{m}_{evap}\,h_{fg}(T_{evap}) +
\dot{m}_{feed}\,c_{p}\,(T_{evap} - T_{in})\right] \tag{5}$$

where $c_{p}$, in kJ/(kg K), is the specific heat capacity of the
feed liquid, 4.18 kJ/(kg K) for a water-like feed. At the design
basis $T_{in} = T_{evap}$ and the second term is zero. When the term is present, it is not small: a feed 25 K cold, with
$c_{p} = 4.18$ kJ/(kg K), would add
$25000 \times 4.18 \times 25/3600 = 725.7$ kW, about 23% of the
duty, which is why the preheat train is part of the process and
not an accessory.

The vapour stream gives up more than $Q$ between the discharge
state and the condensate state. The compressed vapour
arrives superheated (section 5), so before and while it condenses
it also gives up its superheat. The heat released by the vapour
stream on the condensing side, $Q_{cond}$, in kW, is

$$Q_{cond} = \frac{\dot{m}_{evap}}{3600}\left[
h_{fg}(T_{cond}) + c_{p,v}\,(T_2 - T_{cond})\right] \tag{6}$$

where $c_{p,v} = 2.0$ kJ/(kg K) is the specific heat capacity of
superheated steam near 100 °C, $T_{cond}$, in °C, is the
condensing temperature, and $T_2$, in °C, is the compressor
discharge temperature of section 5. At the design basis
$Q_{cond} = 3290.2$ kW, which exceeds $Q$ by 86.6 kW. The two
duties are the two sides of one wall, and they close as follows.
The heat transferred through the wall is the heat the boiling
side absorbs, and the boiling side's duty is $Q$: the area of
section 6 and the COP of section 7 are both reckoned on $Q$.
$Q_{cond}$ is a stream duty — the enthalpy the vapour stream
gives up in reaching condensate at $T_{cond}$ — not a second
wall duty. Its two parts run in opposite directions against
$Q$: the latent heat released at the condensing temperature,
$\dot{m}_{evap}\,h_{fg}(T_{cond})/3600 = 3176.6$ kW, falls short
of $Q$ because $h_{fg}$ decreases as temperature rises, and the
superheat term, $\dot{m}_{evap}\,c_{p,v}\,(T_2 - T_{cond})/3600 =
113.6$ kW, more than replaces the shortfall. In the model the
superheat term is accounted inside $Q_{cond}$: it is the
$c_{p,v}\,(T_2 - T_{cond})$ term of Eq. (6), the condensing-side
duty the model computes alongside $Q$. At steady state the
surplus cannot accumulate, and the plant rejects it before the
vapour reaches the element. The trim cooler E-103 on the
vapour line between the compressor and the heating element
(Process panel) cools the discharge vapour against cooling
water, rejecting the trim cooler duty $Q_{cool}$, in kW,
defined by $Q_{cool} = Q_{cond} - Q$: 86.6 kW at the design
basis. The cooler removes only superheat: it cools the vapour
from $T_2 = 128.9$ °C to 97.7 °C. The superheat still carried
at 97.7 °C, $c_{p,v}$ times the 9.7 K above $T_{cond}$, is
19.4 kJ/kg, which exactly offsets the latent-heat shortfall
per kilogram, $h_{fg}(T_{evap}) - h_{fg}(T_{cond}) =
19.4$ kJ/kg; the vapour stream's remaining enthalpy drop to
condensate at $T_{cond}$ is therefore $Q$ itself, and the two
sides of the element close term by term. Neither duty may be
substituted for the other: a balance that set
$Q_{cond} = Q$ would omit the superheat term
from the vapour stream, and a balance that also transferred
$Q_{cond}$ through the wall would count the superheat twice.

## 4. The temperature lift, split into its three parts

The lift $\Delta T_{lift}$, in K, is the difference between the
condensing temperature and the saturation temperature of pure
water at the separator pressure — equivalently, the boiling
temperature of the solution plus the transfer difference and the
loss allowance defined below, since the boiling temperature
itself sits one boiling-point elevation above that saturation
temperature. It is the
single most important number in the process, because the
compressor work of section 5 grows with it while the heat
circulated is fixed by the duty. Lift is spent in three places, and the model keeps the three terms separate:

$$\Delta T_{lift} = \Delta T_{BPE} + \Delta T_{tr} + \Delta T_{loss} \tag{7}$$

where $\Delta T_{BPE}$, in K, is the boiling-point elevation — the
amount by which the solution's boiling temperature exceeds the
saturation temperature of pure water at the separator pressure.
The vapour raised over a solution at its boiling point is pure
water vapour at the separator pressure, so its saturation
temperature is the pure-water value; the compressor must lift the
vapour over the elevation before any useful temperature
difference exists. The model takes $\Delta T_{BPE} = 2$ K, the
design-basis value for a dilute aqueous feed. The second term
$\Delta T_{tr}$, in K, is the heat-transfer temperature difference
across the tube wall, the only productive part of the lift: it
drives the duty of section 3 through the area relation of
section 6. The third term $\Delta T_{loss} = 1$ K is an allowance
for pressure drops in the vapour main and heating element and for the
approach lost in desuperheating. At the design basis,
$\Delta T_{lift} = 10$ K splits as $2 + 7 + 1$ K: the vapour is
raised over the 2 K elevation, condenses at
$80 + 7 + 1 = 88$ °C, and only the 7 K transfers heat.

Conflating the three terms is the standard error in first
estimates of MVR duty: a designer who takes the whole 10 K as
transfer difference undersizes the area by the factor 10/7, and a
designer who forgets the boiling-point elevation undersizes the
compressor by the pressure ratio belonging to 2 K — at 80 °C,
about 9% more ratio. Input range for the lift in the model, 5–20 K, with the fixed 3 K of elevation and losses, keeps the transfer difference between 2 K and 17 K over the whole range.

### The lift as a temperature ladder

Figure T2 draws the split of Eq. (7) as a ladder of temperature
levels at the design basis. The three brackets on the left are
the three terms of the lift: the boiling-point elevation
$\Delta T_{BPE}$ between the saturation temperature of pure
water (78 °C) and the boiling temperature of the solution
(80 °C); the transfer difference $\Delta T_{tr}$ across the tube
wall; and the loss allowance $\Delta T_{loss}$ between the top of
the transfer difference (87 °C, the dotted level) and the
condensing temperature (88 °C). Above the condensing level, the
dashed bracket and dashed level are the compressor discharge
temperature of section 5, 128.9 °C, so the bracket spans the
discharge superheat, $T_2$ minus the condensing temperature:
40.9 K. That is the superheat at the compressor discharge, not
at the heating element: the trim cooler E-103 of section 3
removes the surplus part of it on the vapour line, and the
vapour arrives at the heating element at 97.7 °C, carrying
9.7 K of superheat — the superheat on which section 3's
term-by-term closure of the condensing-side balance rests.
The three-part split —
boiling-point rise, heat-transfer temperature difference and
vapour-piping pressure drop — is stated in the same form in
evaporator supplier practice [13], and the lift so defined is
the quantity that MVR placement and energy studies work with
[14].

[[FIG_T2]]

Fig. T2 | Of the 10 K lift, only the 7 K transfer difference drives heat across the wall. Temperature levels at the design basis; the dotted 87 °C level is the condensing temperature less the loss allowance, and the dashed level is the superheated discharge of section 5.

## 5. Compression work, step by step

The pressure ratio $r_p$, dimensionless, is set by the two
saturation pressures of section 2:

$$r_p = \frac{p_2}{p_1} =
\frac{p^{sat}(T_{cond})}{p^{sat}(T_{evap} - \Delta T_{BPE})} \tag{8}$$

where $T_{cond} = T_{evap} + \Delta T_{tr} + \Delta T_{loss}$ is
the condensing temperature of section 4, and the denominator is
the saturation pressure at the pure-water saturation temperature
belonging to the separator pressure.

At the design basis $r_p = 64.9/43.6 = 1.49$. Note what the ratio
depends on: at fixed lift, the ratio is larger at low temperature
than at high, because the saturation curve steepens with
temperature. At 60 °C, the same 10 K lift needs a ratio of 1.57; at 100 °C, 1.42. Low-temperature evaporation is therefore more
expensive in compression work per kilogram than the lift alone
suggests — one reason vacuum MVR is not free.

The isentropic specific work $w_s$, in kJ/kg, is the work of the
reversible adiabatic (constant-entropy) compression from $p_1$ to
$p_2$. For an ideal gas with a constant ratio of specific heats
$k$, dimensionless, the isentropic relation between the absolute
temperature $T$, in K, and the pressure is
$T\,p^{-(k-1)/k} = $ constant, and integrating the
steady-flow work $\int v\,dp$, where $v$, in m$^{3}$/kg, is the
specific volume and $v = R T/p$ for an ideal gas, gives

$$w_s = \frac{k}{k-1}\,R\,T_1\left(r_p^{(k-1)/k} - 1\right) \tag{9}$$

where $R = 462$ J/(kg K) is the specific gas constant of steam
(the universal gas constant divided by the molar mass of water),
$T_1$, in K, is the suction temperature (353.15 K at the design
basis), and $k = 1.33$ for steam. The same integration gives the isentropic discharge temperature $T_{2s}$, in K:

$$T_{2s} = T_1\,r_p^{(k-1)/k} \tag{10}$$

Step by step at the design basis: the exponent is
$(k-1)/k = 0.248$; $r_p^{0.248} = 1.104$; so
$T_{2s} = 353.15 \times 1.104 = 389.8$ K (116.6 °C) and
$w_s = (1.33/0.33) \times 462 \times 353.15 \times 0.104 /
1000 = 68.3$ kJ/kg, the division by 1000 converting J/kg to kJ/kg.

Two qualifications belong with the ideal-gas form. First, steam
at these pressures is close to ideal: the compressibility factor
$Z$, dimensionless, defined by $p v = Z R T$, is about 0.98 at the
suction condition, so the ideal-gas work is within a few percent
of an enthalpy-based calculation from the steam tables [2];
a design calculation for purchase would use the enthalpy form
$w_s = h_{2s} - h_1$, with the specific enthalpies $h$, in kJ/kg,
read at $(p_1, T_1)$ and at $(p_2, s_1)$, where $s$, in
kJ/(kg K), is the specific entropy, held constant along the
isentropic path. Second, the vapour enters already superheated
— it leaves the separator at the boiling temperature, 80 °C at
the design basis, one boiling-point elevation (2 K) above the
saturation temperature at the suction pressure (sections 2
and 7) — and the isentropic discharge is superheated further,
so the whole path stays in the superheated region and no
condensation occurs inside the machine at the design point —
wet compression would risk droplet erosion of the impeller.

The actual specific work $w$, in kJ/kg, follows from the
isentropic efficiency $\eta_{is}$, dimensionless, defined as the
isentropic work divided by the actual work for the same pressure
ratio:

$$w = \frac{w_s}{\eta_{is}}, \qquad
T_2 = T_1 + \frac{T_{2s} - T_1}{\eta_{is}} \tag{11}$$

The second relation applies the same efficiency to the
temperature rise, which is exact for an ideal gas with constant
$c_{p,v}$. At the design basis, with $\eta_{is} = 0.75$:
$w = 68.3/0.75 = 91.0$ kJ/kg, and
$T_2 = 353.15 + 36.6/0.75 = 402.0$ K $= 128.9$ °C. The discharge
superheat — $T_2$ minus the condensing temperature — is 40.9 K,
the superheat that section 3's condensing-side balance spends.

::: detail Why the ideal-gas form is used, and when it is not enough
The ideal-gas form is used because it is closed: every quantity in
it is defined on this page, and at the pressures of evaporation
duty its error against the steam tables is a few percent, smaller
than the uncertainty in the efficiency and the overall coefficient
that the model also carries. For a purchased machine the
manufacturer works from the enthalpy form with steam-table
properties and a tested compressor map, and guarantees the shaft
power; the balance structure of this page is unchanged when those
values replace the model's, because sections 6 and 7 take the
specific work and the efficiency as inputs to everything that
follows.
:::

The shaft power $W_{shaft}$, in kW, is the specific work times
the mass flow, and the electric power $P_{el}$, in kW, divides by
the motor efficiency $\eta_{mot} = 0.95$, dimensionless:

$$W_{shaft} = \frac{\dot{m}_{evap}}{3600}\,w, \qquad
P_{el} = \frac{W_{shaft}}{\eta_{mot}} \tag{12}$$

At the design basis $W_{shaft} = 126.4$ kW and
$P_{el} = 133.1$ kW. Comparison gives the process its point: 133.1 kW of electricity circulates 3,203.6 kW of heat.

## 6. Heat-transfer area

Duty crosses the tube wall under the transfer difference $\Delta T_{tr}$ of section 4. The rate equation $Q = U A
\Delta T_{tr}$, with $Q$ in W in this form, $U$ the overall
heat-transfer coefficient in W/(m$^{2}$ K), and $A$ the
heat-transfer area in m$^{2}$, gives

$$A = \frac{1000\,Q}{U\,\Delta T_{tr}} \tag{13}$$

where the factor 1000 converts $Q$ from kW to W. With the assumed
$U = 2500$ W/(m$^{2}$ K) and $\Delta T_{tr} = 7$ K, the design
basis gives $A = 183.1$ m$^{2}$. The equation also states the
design trade directly: halving the transfer difference doubles
the area but cuts the lift, and with it the compressor power, so
an MVR evaporator is an economic balance between steel and
electricity, struck in the Economics panel.

### Temperature profile across the tube wall

The transfer difference $\Delta T_{tr}$ of Eq. (13) is spent
across three resistances in series between the condensing vapour
and the boiling liquid: the condensing film on the outer wall,
the tube wall itself, and the boiling film on the inner wall
[3]. Figure T3 draws the temperature profile across those
layers. The model does not split $U$ into the three coefficients,
so the falls across the individual layers in Fig. T3 are
qualitative; only the end temperatures of the transfer
difference, 87 °C and 80 °C, and their difference,
$\Delta T_{tr} = 7$ K, are model quantities. The 87 °C level is
the top of the transfer difference in Fig. T2: the condensing
temperature itself is 88 °C, and the 1 K between the two is the
loss allowance $\Delta T_{loss}$ of section 4 — pressure drop in
the vapour main and heating element, and the approach lost in
desuperheating — which sits outside the transfer difference.
The fouled panel adds a scale layer on the boiling side, where
scale forms (Process panel, Operating issues). Its temperature
drop $\Delta T_{scale}$, in K, the part of the total difference
consumed by the scale layer, is drawn at an illustrative 2 K;
because the boiling temperature and the duty are unchanged, the
condensing temperature rises by that drop, from 88 °C to 90 °C.
That rise is extra lift bought from the compressor: fouling is
paid for as electricity, which is the mechanism the Process
panel describes.

[[FIG_T3]]

Fig. T3 | The transfer difference is spent across the condensing film, the tube wall and the boiling film; a scale layer spends part of it and pushes the condensing temperature up. Falls across the individual layers are qualitative — the model carries the single overall coefficient $U$ of Eq. (13); the end temperatures and the 7 K total are the design basis. In panel b the scale drop $\Delta T_{scale}$ is an illustrative 2 K.

## 7. Coefficient of performance and specific energy

Coefficient of performance COP, dimensionless, of the MVR heat pump is the heat delivered to the boiling liquid divided by the electric power consumed:

$$\mathrm{COP} = \frac{Q}{P_{el}} \tag{14}$$

At the design basis COP $= 3203.6/133.1 = 24.1$. The limit on any
heat pump working between the condensing temperature
$T_{cond}$, in K, and the saturation temperature at the separator
pressure $T_{sat}$, in K (78 °C at the design basis, the boiling
temperature less the boiling-point elevation), is the Carnot
coefficient of performance,

$$\mathrm{COP}_{Carnot} = \frac{T_{cond}}
{T_{cond} - T_{sat}} = \frac{T_{cond}}{\Delta T_{lift}} \tag{15}$$

where the second equality uses the definition of the lift in
section 4, $\Delta T_{lift} = T_{cond} - T_{sat}$. At the
design basis the Carnot value is $361.15/10 = 36.1$. The model's COP
is 67% of the Carnot value; the gap is the compressor and motor
efficiencies and the superheat loss of sections 3 and 5. Two
limiting cases check the behaviour. The first is this model's
own lower limit. The boiling-point elevation and the loss
allowance of section 4 are fixed, and together they take 3 K
of any lift, so the transfer difference
$\Delta T_{tr} = \Delta T_{lift} - 3$ K reaches zero at a lift
of 3 K. There the area of section 6 tends to infinity, because
no finite exchanger can transfer the duty at no temperature
difference, while the model COP stays finite: the relations of
sections 2 and 5, extended to a 3 K lift, give a pressure
ratio of 1.13, an electric power of 39.4 kW and a COP of
81.3, still below the Carnot value of 118 at that lift. Below
a 3 K lift the transfer difference is negative and the model
has no solution, so the input range of section 1 begins at
5 K; at that smallest lift in range the model gives a COP of
48.6, still below its Carnot limit of 71.2. The Carnot limit
itself tends to infinity as the lift tends to zero, but that
is a property of Eq. (15), not of this model: the fixed 3 K
of elevation and losses holds the model away from zero lift,
and its COP does not follow the Carnot limit there. As the lift grows, the COP decreases roughly in inverse proportion to the lift; at a 20 K lift the model COP is 11.8. MVR is a small-lift technology: at a separation of a few kelvin between the vapour and the boiling liquid it costs less than multi-effect evaporation, and at a large separation multi-effect evaporation, which spends steam across many effects, costs less.

### The cycle on a temperature–entropy diagram

Figure T4 collects sections 2 to 7 into one cycle on
temperature–entropy coordinates, with $s$ the specific entropy
defined in section 5. Point 1 is the vapour leaving the
separator (80 °C, 43.6 kPa), at the boiling temperature of the
solution — the suction temperature $T_1 = 353.15$ K of
section 5. It does not lie on the dome: pure water at 43.6 kPa
saturates at 78 °C (section 2), so point 1 stands one
boiling-point elevation, 2 K, to the superheated side of the
saturated-vapour boundary. The saturated state at 78 °C and
43.6 kPa is a different state — the $T_{sat}$ of the Carnot
limit above, which fixes the separator pressure; it is not the
state the compressor receives. Compression is the vertical,
constant-entropy rise to point 2s, the isentropic discharge
(116.6 °C, Eq. (10)); the actual machine, at $\eta_{is} = 0.75$,
ends at point 2 (128.9 °C, Eq. (11)), displaced to higher
entropy. From point 2 the vapour passes through the trim cooler E-103
of section 3, which removes the surplus part of its superheat
against cooling water and brings it to 97.7 °C on the same
leg; it then desuperheats the rest of the way to point 3,
saturated vapour at the condensing condition (88 °C, 64.9 kPa),
inside the heating element, and condenses at constant temperature to point 4, and the
condensate gives up heat in the preheater and leaves it at
point 5 (83 °C, the preheater outlet temperature of the Process
panel). There is no
throttling leg: the condensate is not expanded back, because the
evaporator and the heating element are one vessel served by one
compressor, not two machines joined by a valve. The diagram is
schematic — the dome and the entropy scale are not computed from
the steam tables [2] — but every temperature and pressure marked
on it is a model value or follows from the preheater balance
stated in the Process panel, and the two COP values annotated on it
are Eqs. (14) and (15) at the design basis [2][3].

[[FIG_T4]]

Fig. T4 | One loop of the heat pump: compression raises the vapour from the separator condition to the condensing condition, and condensation returns its latent heat to the boiling liquid. Schematic temperature–entropy diagram; the dome and the entropy scale are not to scale, and all marked temperatures and pressures are design-basis values from the model or the preheater balance. COP from Eq. (14); Carnot limit from Eq. (15).

$$e_{sp} = \frac{P_{el}}{\dot{m}_{evap}/1000} \tag{16}$$

At the design basis $e_{sp} = 133.1/5 = 26.6$ kWh/t. This is the
figure of merit quoted for MVR plants; vendor and textbook values
for well-designed plants at small lifts run from about
10 kWh/t upward, rising with lift [3][5], and the App panel's
chart shows the model's $e_{sp}$ across the lift range at the
current inputs.

A steam-driven single-effect evaporator evaporates about 0.9 kg of water per
kilogram of live steam — its economy, dimensionless, the ratio of
water evaporated to steam consumed, is below 1 because the
condensing steam's latent heat is released at a higher
temperature, where $h_{fg}$ is smaller, and because of losses.
The live-steam flow $\dot{m}_{steam}$, in kg/h, for the same duty
is therefore $\dot{m}_{evap}/0.9 = 5,555.6$ kg/h at the design
basis. A multi-effect train raises the economy roughly in
proportion to the number of effects; thermal vapour recompression
(TVR), in which a steam jet entrains part of the vapour, sits
between single-effect and MVR. At stated prices, the MVR case is priced against the single-effect case in the Economics panel.

## 8. What the model does not compute

The model is a balance and heat-pump model of one effect. It has
no hydraulics (the separator and tubes are not sized beyond the
area of section 6), no concentration-dependent properties (the
boiling-point elevation is the fixed design-basis value of
section 4, not a function of concentration), and no compressor
map (the efficiency is an input, not a function of flow and
ratio, so surge and turndown appear in the Process text, not in
the numbers). Temperatures and pressures beyond the saturation
relations of section 2 are not computed. These limits are stated
so that the numbers are used inside their scope.

## Conclusion and discussion

Six key points reduce to one chain. Key point 1 chooses
the lift, and with it the pressure ratio and the compression
work; key point 2 then splits that lift, and only the part
left after the boiling-point elevation and the losses drives
heat across the heating element wall, which is why the same choice
that raises the running cost lowers the area. Key point 3
places the operating temperature on that chain: at a higher
evaporator temperature the same lift is a smaller ratio and
less work, which is one reason MVR duties are run as hot as
the product allows. Key point 4 prices the machine itself —
the efficiency divides the work and touches nothing upstream
of it — and key point 5 states that none of these choices
interacts with scale: double the evaporation and every flow,
duty, power and area doubles, while the COP and the specific
energy, the two numbers that judge the design, stand. Key
point 6 closes the account in money: the physics fixes the
electric power, the prices turn it into an annual cost, and
the payback compares that cost with the steam the same duty
would have burned.

Two limits bound the account, both from section 8. In the model, the boiling-point elevation, the loss allowance, the overall heat-transfer coefficient and the compressor efficiency are held fixed at stated values, so the guided experiments
show the effect of the four App inputs exactly and the effect
of those fixed quantities not at all; a design study would
next vary the coefficient and the elevation, which enter the
area and the transfer difference directly. And the model is
one effect at one steady state: it computes the balance, the
compression and the comparison, and it does not size the
separator, the tubes or the compressor, whose behaviour the
Process panel describes. Within those limits, every number in
the App panel traces to a section of this panel.

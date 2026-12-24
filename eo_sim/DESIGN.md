# Methanol EO simulator — Phase 1 design

## Scope and basis

Phase 1 covers one recycle loop of the methanol synthesis plant: a mixer
joining fresh syngas with recycle gas, an equilibrium converter, a flash
separator producing crude methanol liquid and vapour, and a splitter
dividing the vapour into purge and recycle. The equation-oriented (EO)
formulation solves every unit equation simultaneously. A sequential solver
for the same loop, built from the same physics routines, supplies the base
case and the parity reference. The 46-stream plant, distillation, economics,
and safety models are outside Phase 1.

Species follow the verified plant order, with index `i` running over
`N_c = 8` components: H2, CO, CO2, CH4, N2, O2, H2O, CH3OH. Molar flows use
kmol/h, the plant basis; temperature `T` uses kelvin (K) in the registry
and degrees Celsius only in page labels; pressure `P` uses kilopascals
(kPa). The shared physics crate `eo_physics` holds the species data, the
Antoine vapour-pressure correlation, the converter equilibrium and kinetic
approach correlations, the calibrated flash split fractions, sensible
enthalpy, and the Soave–Redlich–Kwong (SRK) equation of state, each copied
from the verified methanol kernel on `feat/methanol-wasm-bridge`
(`308e94f`) without numerical change. Every physics routine is generic over
a `Scalar` trait implemented for `f64` (values) and for `Dual` (forward-mode
automatic differentiation, one derivative seed). The existing methanol
kernel takes its `Dual` type and SRK type from `eo_physics`; its ABI, page,
and parity behaviour are otherwise untouched.

## Variable and equation registry

A stream state is `(F, z_1..z_Nc, T, P)`, where `F` is total molar flow
(kmol/h), `z_i` is the mole fraction of component `i` (dimensionless), `T`
is temperature (K), and `P` is pressure (kPa). Seven streams carry the
loop: `fresh`, `recycle`, `mixed` (converter feed), `converted` (converter
outlet), `vapour` (flash vapour), `crude` (flash liquid, the product), and
`purge`. Each stream contributes one summation equation
`sum_i z_i - 1 = 0`.

Unit variables complete the registry: converter reaction extents `xi_1` and
`xi_2` (kmol/h) for CO + 2 H2 -> CH3OH and CO2 + 3 H2 -> CH3OH + H2O;
flash vapour split fractions `s_i` (dimensionless), the fraction of
component `i` leaving in the vapour; and purge fraction `phi`
(dimensionless), the fraction of flash vapour leaving as purge. The
registry holds 88 variables: 77 stream variables, 2 extents, 8 split
fractions, and `phi`.

A `Variable` record carries an identifier (`fresh.F`, `crude.z.CH3OH`,
`phi`, and so on), a label, a unit, a scale for Newton normalisation, a
current value, and a pinned flag. An `Equation` record carries an
identifier, the unit it belongs to, the identifiers of the variables it
touches (its incidence row), a residual scale, and a residual function
generic over `Scalar`. Residuals are dimensionless after scaling: component
balances divide by 10 000 kmol/h, temperatures by 100 K, pressures by
1 000 kPa.

The 75 model equations are:

- Summation (7): `sum_i z_i - 1 = 0` per stream.
- Mixer (10): component balances
  `F_mixed z_mixed,i - F_fresh z_fresh,i - F_recycle z_recycle,i = 0`;
  a sensible-enthalpy balance fixing `T_mixed` from the two inlet streams
  with constant molar heat capacities; `P_mixed - P_fresh = 0`.
- Converter (11): component balances
  `F_converted z_converted,i - F_mixed z_mixed,i - eta (nu_1,i xi_1 +
  nu_2,i xi_2) = 0`, where `nu_1,i` and `nu_2,i` are the stoichiometric
  coefficients of component `i` in the two reactions and `eta`
  (dimensionless) is the kinetic approach factor at `T_converted`, copied
  from the verified kernel; `P_converted - P_mixed = 0`; and two
  equilibrium residuals. The equilibrium residuals use the hypothetical
  equilibrium composition `n_eq,i = F_mixed z_mixed,i + nu_1,i xi_1 +
  nu_2,i xi_2` (kmol/h), exactly as the sequential kernel applies `eta`
  after solving equilibrium: each residual is the logarithm of the
  mole-fraction ratio for its reaction, minus the logarithm of
  `K_j(T_converted) (P_converted / 101.325 kPa)^2`, where `K_j` is the
  dimensionless equilibrium constant of reaction `j` from the verified
  `ln K_j = A_j + B_j / T` correlation, with `A_j` dimensionless and
  `B_j` in kelvin.
- Flash (27): component balances
  `F_converted z_converted,i - F_vapour z_vapour,i - F_crude z_crude,i = 0`;
  vapour split equations `F_vapour z_vapour,i - s_i F_converted
  z_converted,i = 0`; split-fraction definitions `s_i - f_i(T_vapour,
  P_vapour) = 0`, where `f_i` is the calibrated split fraction from the
  verified kernel (Antoine-based for CH3OH and H2O, dissolved-gas fractions
  for CO2, CH4, and CO, unity for H2, N2, and O2); `T_crude - T_vapour = 0`;
  `P_vapour - (P_converted - 150 kPa) = 0`; `P_crude - P_vapour = 0`.
- Splitter (20): purge component equations
  `F_purge z_purge,i - phi F_vapour z_vapour,i = 0`; recycle component
  equations `F_recycle z_recycle,i - (1 - phi) F_vapour z_vapour,i = 0`;
  `T_purge - T_vapour = 0`; `T_recycle - T_vapour = 0`;
  `P_purge - P_vapour = 0`; `P_recycle - P_vapour = 0`.

Degrees of freedom (DOF) are `88 - 75 - (number of pins)`. The base case
pins 13 variables, so DOF is 0: fresh flow, seven fresh mole fractions
(CH3OH is the auto-balance remainder), fresh temperature (318.15 K), fresh
pressure (7 150 kPa), converter outlet temperature (528.15 K), flash vapour
temperature (313.15 K), and `phi` (0.036). Fresh base values come from the
verified Section A fresh syngas at the plant base inputs (total
8 400.723 kmol/h).

## Structural DOF engine

The incidence structure is a sparse bipartite graph between equations
(including one pin equation per pinned variable) and variables. Four
algorithms operate on it:

- Hopcroft–Karp maximum bipartite matching assigns each equation a distinct
  variable it can determine. A perfect matching of the pinned system is the
  structural condition for a square, solvable specification.
- Dulmage–Mendelsohn (DM) decomposition partitions equations and variables
  into over-constrained, well-constrained, and under-constrained parts from
  the alternating-path reachability of unmatched vertices in a maximum
  matching. DOF below 0 places the conflicting pins in the over-constrained
  part; DOF above 0 leaves free variables in the under-constrained part.
- Tarjan strongly connected components (SCC) of the matched equation–variable
  digraph, topologically ordered, give the block lower triangular (BLT)
  ordering: diagonal blocks are the simultaneous subsystems (the recycle
  loop forms one large block), and off-block equations solve in sequence.
  Phase 1 reports the BLT block sizes in the state and uses the ordering
  for diagnostics; the Newton solve itself is dense over the free variables.
- Pin-and-swap candidates: requesting a pin on a calculated variable makes
  DOF = -1. A pinned variable is a valid swap candidate when releasing it
  and pinning the requested variable restores a perfect matching. Candidates
  are computed exactly by re-running the matching for each pinned variable
  with the swap applied, which is the operational form of the DM
  alternating-path criterion at this size (13 pins). Illegal specifications
  fail the same test: pinning every mole fraction of one stream leaves its
  summation equation with no free variable, so the last such pin has no
  valid swap that keeps the other seven, and `commit_swap` refuses any pair
  that is not in the candidate set.

## Solver

The free variables `x_free` are the unpinned registry variables. The
Jacobian of the 75 residuals with respect to `x_free` is assembled exactly
by forward-mode Dual seeding, one seed per free variable, through the
shared `Scalar` physics. A damped Newton iteration with backtracking line
search, variable and residual scaling, an explicit iteration cap (60), and
stagnation, divergence, non-finite, and singular-pivot detection returns a
structured report: converged flag, iteration count, maximum scaled
residual, and a failure reason when not converged. The EO core denies
`unwrap`, `expect`, and unchecked indexing by lint; every failure path
returns a value. A failed solve leaves the last converged state in place
and reports the failure in the state payload.

One structural candidate class needs a numerical guard. Every equation is
homogeneous in the stream flows and extents jointly, so pinning a
composition and releasing the fresh flow is structurally valid, while the
flow scale itself is then undetermined and a shifted composition target is
infeasible at any scale. The solver detects a specification with no pinned
flow or extent and anchors the fresh flow at its current value during the
iteration; the round trip then recovers the released flow exactly, and a
shifted composition edit in that configuration reports non-convergence and
keeps the last converged state. Whether such candidates carry an annotation
in the page is a Phase 2 decision. Other candidates can be structurally
valid and numerically weak (a split fraction at its clamp makes flash
temperature a weak lever on composition); failure there is likewise
structured and state-preserving, and candidates are not filtered.

The sequential solver evaluates the same loop in flowsheet order: mixer,
converter equilibrium extents by a two-variable Newton solve, kinetic
approach, flash splits, splitter, with the recycle component flows as tear
variables converged by a damped Newton iteration on the tear residual to a
tolerance far tighter than the plant kernel's stopping rule, so that EO
residuals at the sequential state are below 1e-10 after scaling. It takes
the same pinned inputs as the EO base case (fresh component flows from
`F` and `z`, temperatures, pressure, `phi`) and returns every stream state
and unit variable in registry form.

## Solver-to-interface contract

The kernel exposes one JSON command channel. In WASM, the page writes a
UTF-8 JSON request into the input buffer and reads a UTF-8 JSON response
from the output buffer, through exported buffer pointers and one dispatch
function returning a status code. Natively, the same dispatch is a Rust
function taking and returning strings, which is what the tests drive.

Requests carry a `cmd` field:

- `get_state`: returns the full state (below), solving first if the pins
  changed since the last solve.
- `set_pinned_value` with `var_id` and `value`: sets a pinned variable to a
  new value and re-solves. Setting an unpinned variable is an error.
- `request_pin` with `var_id`: for a calculated variable, returns
  `dof: -1` and the DM-valid swap candidates (variable identifiers with
  labels and current values). For an already pinned variable, returns
  `dof: 0` and no candidates. No state changes.
- `commit_swap` with `pin_var_id`, `unpin_var_id`, and optional `value`:
  pins the requested variable (at `value`, or its current value), releases
  the candidate, re-solves, and returns the new state. A pair outside the
  candidate set is refused with an error and no state change.
- `reset_base`: restores the 13 base pins and values and re-solves.
- `restore_pins` with a `pins` array of `{var_id, value}`: replaces the pin
  set wholesale after a matching check; the page uses it for undo.

The state payload carries `dof`, `converged`, `iterations`,
`max_residual`, `solve_ms`, `blt_blocks` (block sizes), `variables` (every
registry variable with identifier, label, unit, value, pinned flag, and
owning stream or unit), `streams` (per stream: flow, mole fractions,
component molar flows, temperature, pressure), and `pins` (the pinned
identifiers). Errors return `{ok: false, error: "..."}` with no state
change. Successful responses return `{ok: true, ...}`.

## Page

`eo_sim/web/index.html` is a standalone page with the compiled WASM kernel
embedded; `eo_sim/web/app.html` is its source template and
`eo_sim/tools/build_page.py` performs the embedding. Layout and interaction
follow the Phase 1 specification: PFD canvas near 70 % width with clickable
streams and units and two-to-three-metric badges; blue with a pin marker for
pinned (editable) values and dark grey for calculated values, everywhere;
a context inspector near 30 % width for the clicked stream or unit, with a
composition section, an explicit auto-balance remainder row, and a basis
toggle between mole fraction with total flow and component molar flows; a
top status bar with the live DOF pill, an active-inputs popover, undo, and
reset; guided swap mode that dims non-swappable items and highlights only
valid candidates; and a collapsible stream-table drawer, closed by default.
Every symbol shown on the page is defined in place with its unit.

## Phase 2: adjoint sensitivity screening in `request_pin`

Phase 1 returned every DM-valid swap candidate unranked, including
structurally valid candidates that cannot move the requested target
(homogeneous flow scaling) or can barely move it (a split fraction at its
clamp). Phase 2 classifies each candidate by how strongly it moves the
target at the current operating point, with one adjoint solve for all
candidates.

Notation: `F(x_free, p) = 0` is the scaled residual vector (dimensionless),
where `x_free` is the vector of currently unpinned variables and `p` is the
vector of currently pinned variables. The target is the calculated variable
`y` (the variable named in `request_pin`), which occupies row `r` of
`x_free`; `e_r` is the unit vector selecting that row. `J_free` is the
Jacobian of `F` with respect to `x_free` at the current operating point,
assembled by the same Dual-AD seeding as the Newton solve (dimensionless
after the registry scaling). The adjoint vector `v` (dimensionless) solves
the single transposed system `J_free^T v = e_r`. For each DM-valid
candidate `p_k` (a currently pinned variable that may be released), the
target sensitivity is `dy/dp_k = -v^T (dF/dp_k)`, where `dF/dp_k` is the
Dual-AD partial derivative of the residuals with respect to `p_k` with
`x_free` held fixed. The scaled elasticity of candidate `k` is
`E_k = |(scale(p_k) / scale(y)) (dy/dp_k)|` (dimensionless), where
`scale(.)` is the registry Newton scale of the named variable; `E_k` reads
as the fractional change in `y`, in units of its own scale, per fractional
change in `p_k`, in units of its scale.

Classification, applied to every DM-valid candidate:

- `active`: `E_k > 1e-6`. Sorted descending by `E_k`, strongest physical
  lever first. Only `active` candidates are highlighted on the PFD.
- `weak`: `1e-12 < E_k <= 1e-6`, or the candidate's effect passes through a
  split fraction or similar quantity sitting on an active clamp at the
  operating point. Shown muted/collapsed with a reason; still committable.
- `singular`: `E_k <= 1e-12`. Blocked in the page with a plain-English
  reason (for example "Flow scale undetermined if released" when releasing
  the last extensive flowrate while pinning an intensive composition);
  `commit_swap` refuses a `singular` pair. The homogeneous-flow anchor of
  Phase 1 remains as a solver guard behind this classification.

Each candidate in the `request_pin` payload gains three fields:
`elasticity` (`E_k`, dimensionless), `bucket` (`active`, `weak`, or
`singular`), and `reason` (a one-line plain-English string, empty for
`active`). Candidate order in the payload is `active` first (descending
`E_k`), then `weak`, then `singular`. The classification is verified first
on the Phase 1 four-unit loop: pinning `crude.z.CH3OH` marks `fresh.F`
`singular`, clamped `vapour.T` `weak` or `singular`, and ranks purge
fraction `phi` and converter temperature/pressure at the top of `active`.

Large edits use subdivided continuation: `set_pinned_value` and
`commit_swap` walk from the current converged state to the target value in
recursive substeps, halving any substep whose Newton solve stalls, so a
large feasible edit converges through intermediate states instead of
failing abruptly. A truly infeasible target still fails with a structured
report and the last converged state preserved, exactly as in Phase 1.

## Phase 2: full-plant schema

The registry grows from the four-unit loop to the full ChemCAD-verified
46-stream Methanol Synthesis plant, mapped section by section onto
`eo_core` and reusing the verified Rust thermo and MESH routines through
`eo_physics`. The existing kernel's Antoine and equilibrium code stays
untouched unless an extraction is backed by `0.0` parity tests. Stream
numbering, names, and section letters follow the verified plant stream
metadata (`STREAM_META` in the plant model): Section A, reformer and
syngas preparation (streams 1-15: natural-gas feed, compression and
preheat, reformer steam, primary reformer, oxygen feed and compression,
autothermal reformer, waste-heat boiler and cooling, syngas separation,
process condensate, carbon-dioxide make-up, conditioned fresh syngas);
compression of fresh and recycle gas (streams 16, 28, with 17 the cooled
make-up); Section B, the synthesis loop (streams 18-24 and 26-28: mixed
loop gas, preheated converter feed, converter R-403 effluent, cooling,
separator V-402 vapour and crude methanol, purge and recycle); flash and
separation (streams 23-25, crude let-down into refining); Section C,
refining distillation (streams 29-46: topping column T-401 with overhead,
condenser, reflux, light ends, reboiler and bottoms; refining column T-402
with overhead, condensed distillate, reflux, refined methanol product,
reboiler, aqueous bottoms, and pumped refluxes); purge and recycle
(streams 26-28) close the loop. Column internals enter through the
verified MESH routines; where a full tray-by-tray EO registry would
duplicate a verified routine without adding a pinnable degree of freedom,
the column is represented by its verified input-output equations with
reflux ratio and product purity as registry variables.

The initial guess `x^(0)` (the full registry state vector at iteration
zero) is the verified sequential Methanol Synthesis solver's base-case
solution, so Layer 1 residuals start at the sequential state. Base pins
are the plant base inputs (natural-gas, oxygen, and carbon-dioxide feeds,
steam-to-carbon ratio, synthesis pressure and temperature, purge fraction,
reflux ratio, and the remaining mapped unit specifications), giving DOF 0.
Layer 1 requires maximum scaled residual below `1e-10` at that state;
Layer 2 requires perturbed-guess parity against the sequential kernel
below `1e-8` across all streams and units; Layer 3 requires at least ten
full-plant pin-and-swap tests spanning reformer, synthesis loop, purge,
and refining, including cross-section swaps such as pinning final refined
methanol purity and releasing reflux or a feed, with `singular` and `weak`
candidates classified and excluded from `active`, round-trip recovery
below `1e-8`, and 2-5 % shifted targets cross-checked through the
sequential solver below `1e-8`. The page shows the full-plant PFD with
pan/zoom, fit-to-view, and section quick-jump pills, keeping the Phase 1
canvas/inspector split and every Phase 1 interaction rule.

## Phase 3: rigorous tray-level NRTL MESH for T-402

Phase 2 represented refining column T-402 by a smooth Fenske-shaped
input-output equation calibrated to the verified column (base refined
methanol mole fraction 0.998504 against the verified 0.998511). Phase 3
replaces that surrogate with the verified tray-level
material-equilibrium-summation-enthalpy (MESH) residual block itself, in
`eo_core`, reusing the verified non-random two-liquid (NRTL) activity and
thermo physics through `eo_physics`. The existing methanol kernel is not
modified; its parity stays exactly `0.0`.

Notation for one stage `j` of `N_t` stages (dimensionless count, the
verified column's stage count and feed stage): `L_j` and `V_j` are liquid
and vapour molar flows leaving stage `j` (kmol/h); `x_{j,i}` and `y_{j,i}`
are liquid and vapour mole fractions of component `i` (dimensionless);
`T_j` is stage temperature (K); `P_j` is stage pressure (kPa); `Q_j` is
stage heat input (kW, nonzero only at condenser and reboiler);
`K_{j,i}` is the vapour-liquid equilibrium ratio of component `i` on
stage `j` (dimensionless), `K_{j,i} = gamma_{j,i} P_i^sat(T_j) / P_j`,
where `gamma_{j,i}` is the NRTL activity coefficient (dimensionless) and
`P_i^sat(T_j)` is the Antoine saturation pressure of component `i` at
`T_j` (kPa). The MESH residuals per stage are the component material
balances, the equilibrium relations `y_{j,i} - K_{j,i} x_{j,i} = 0`, the
summation equations `sum_i x_{j,i} - 1 = 0` and `sum_i y_{j,i} - 1 = 0`,
and the enthalpy balance, with feed, reflux, distillate, and bottoms
streams coupling the block to streams 35-46 of the registry. Stage
variables enter the registry with owner `t402`, so the structural engine,
BLT ordering, and pin-and-swap machinery treat the column as part of the
same simultaneous system; reflux ratio `reflux_ratio` (dimensionless)
remains a registry variable and a base pin.

Performance rules keep WASM solves fast at the larger registry size.
Stage-local Dual-AD physics (NRTL activity coefficients, saturation
pressures, enthalpies and their derivatives) is evaluated once per Newton
iteration and cached, not once per residual or Jacobian column. The
column block's block-tridiagonal structure (each stage couples only to its
neighbours) is exploited inside the BLT solve, by sparse or
block-elimination linear algebra, rather than dense factorisation of the
whole enlarged Jacobian where that would dominate. The Newton iteration
is unclipped damped Newton with diagonal pseudo-transient continuation /
Levenberg-Marquardt (PTC/LM) regularisation: a diagonal damping term,
scaled per variable, is added when the plain step stalls and relaxed as
the residual falls, instead of clipping variable values. Combined with
the recursively subdivided continuation of Phase 2, high-reflux and
sharp-split purity targets (refined methanol mole fraction from 0.995 to
0.9995) converge through intermediate states rather than stalling, and a
truly infeasible target still preserves the last converged state.

Acceptance: base-case `s43.z.CH3OH` matches the verified NRTL column value
0.998511 to below `1e-8`; Layer 1 residual below `1e-10` at the sequential
base state with the rigorous column in both solvers; Layer 2
perturbed-guess parity below `1e-8`; Layer 3 at least 13 pin-and-swap
round-trips and shifted cross-checks, including the 0.995 to 0.9995
purity swing cross-checked through the sequential NRTL solver to
`<= 1e-8`.

## Phase 3: operating-span elasticity and lever grouping

Phase 2 elasticity normalised a candidate by its registry scale, which
for a temperature is an absolute-temperature scale (for example 528 K)
rather than the range an operator would actually move it. Phase 3
normalises by practical operating span. Each registry variable carries
`span`, its practical operating span `delta_span(p_k)` in the variable's
own units (for example tens of kelvin for a unit temperature, of order
0.1 for a purge fraction, of order unity for a reflux ratio), assigned in
the registry alongside the Newton scale and reported in the state payload
as `span`. The candidate elasticity becomes
`E_k = |(delta_span(p_k) / scale(y)) (dy/dp_k)|` (dimensionless), with
`y`, `scale(y)`, and `dy/dp_k` as defined in Phase 2; `E_k` now reads as
the target movement, in units of its scale, from moving candidate `k`
across its practical span. Bucket thresholds are unchanged (`active`
above `1e-6`, `weak` to `1e-12` or on an active clamp, `singular` at or
below `1e-12`, singular swaps refused).

Each candidate also carries `group`: `unit_lever` for a unit operating
specification (a ratio, fraction, or unit outlet temperature/pressure
specification such as `phi`, `reflux_ratio`, converter temperature and
pressure), or `stream_input` for a feed-stream input (an inlet stream
flow, composition, temperature, or pressure). The tag is a registry
property of the variable. Candidate order in the `request_pin` payload is
`active` first, with `unit_lever` candidates ahead of `stream_input`
candidates inside `active`, each group sorted descending by
span-normalised `E_k`; then `weak`, then `singular`. The page displays
the two active groups under "Unit Operating Levers" and "Stream Feed
Inputs". Acceptance: on the four-unit slice, `phi` and converter
temperature/pressure rank in `unit_lever`; on the full plant,
`reflux_ratio` remains the top `active` `unit_lever` for `s43.z.CH3OH`
and `s01.F` remains `singular`. Adjoint sensitivities are cross-checked
against finite differences to `<= 1e-7` relative.

## Phase 3: on-demand X-vs-Y continuation sweep

The dispatcher gains `run_sweep` with fields `x_var_id` (a currently
pinned variable), `x_min` and `x_max` (sweep bounds in the variable's
units), `n_points` (point count), and `y_var_ids` (calculated variables
to record). The sweep walks outward from the current converged point in
both directions along the `x` grid, each point solved by subdivided
continuation from its nearest converged neighbour with a hard per-point
iteration cap, so a sweep cannot stall the page. A point that cannot
converge within its cap, or whose target is infeasible, is marked
infeasible in the response and the walk continues from the last converged
point where possible; infeasible endpoints are reported, never silently
dropped or extrapolated. The sweep is read-only with respect to the
active plant: on return, pins, values, and the converged state are
exactly as before the call, whether or not every point converged.

Response: `{ok: true, x_var_id, points: [{x, converged, iterations,
ys: {<y_var_id>: value or null}}], current: {x, ys: {...}}}`, where `x`
is the swept variable's value at the point, `ys` maps each requested
`y_var_id` to its converged value (`null` when infeasible), and `current`
is the operating point the sweep started from, for the page's marker. A
request naming an unpinned `x_var_id`, an unknown variable, or
`n_points` outside 2-101 is an error with no state change. The page's
Plotter tab (in the collapsible bottom drawer, beside Stream Table,
closed by default) offers only currently pinned variables on the X axis,
any calculated variable on Y with an optional second trace, auto-filled
bounds from the variable's `span`, and renders the curve with the current
operating point marked, hover readout, and infeasible points indicated.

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

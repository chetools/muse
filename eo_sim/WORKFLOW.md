# Workflow — Methanol EO simulator, Phase 1

## Outcome

A working four-unit recycle slice (fresh-feed and recycle mixer, converter,
flash separator, purge and recycle splitter) solved equation-oriented (EO),
with a structural degrees-of-freedom (DOF) engine, a pin-and-swap interface,
and a process-flow-diagram (PFD) page bound to the compiled WebAssembly
(WASM) kernel. The existing methanol synthesis pages, WASM application
programming interface (ABI), and parity tests keep their behaviour.

## Frozen specification / interface contract

`eo_sim/DESIGN.md` is the frozen contract for this round: variable and
equation registry, DOF engine, solver, sequential base case, and the
solver-to-interface JSON contract (`get_state`, `set_pinned_value`,
`request_pin`, `commit_swap`, `reset_base`, plus `restore_pins` for undo).
The base branch is `feat/methanol-wasm-bridge` at `308e94f`; work lands on
`feat/eo-dof-simulator`. `main` and `feat/methanol-wasm-bridge` are not
modified. Scope is the four-unit slice only; the 46-stream plant is out of
scope.

Pitfalls named before building, each with a falsifiable check:

- A shared-physics extraction silently changes the existing kernel.
  Check: the existing crate passes its full test suite and the page parity
  check after the extraction, with the same test count as the baseline
  (26 tests, recorded before any edit).
- The EO residuals and the sequential solver encode different physics, so
  parity passes by construction in one and fails in the other.
  Check: Layer 1 evaluates every EO residual at the sequential solution;
  Layer 3 feeds EO-derived upstream inputs back into the sequential solver.
- Structural DOF analysis admits a swap that is numerically singular, or
  blocks a legal swap. Check: swap candidates are verified by a perfect
  matching of the swapped system, and the all-mole-fractions pin on one
  stream is refused.
- Newton iteration diverges or panics on perturbed guesses or extreme pins.
  Check: perturbed-guess tests, explicit iteration caps, structured error
  returns, and denied `unwrap`/`expect`/indexing lints in the EO core.
- The page renders a mock instead of the kernel. Check: the shipped page
  embeds the compiled WASM bytes, contains no mock adapter, and a headless
  browser run drives pin, swap, re-solve, and reset with zero page errors.

## Acceptance battery — defined before building

1. Existing regression: `cargo test --release` in
   `methanol-synthesis-plant/rust-wasm` passes in full; the methanol page
   parity check passes where its tooling runs on this machine.
2. Layer 1: every EO unit residual block at the converged sequential state
   has maximum scaled residual below 1e-10.
3. Layer 2: EO pinned to the sequential inputs, from a perturbed guess,
   reproduces every stream and unit variable of the sequential baseline to
   relative error below 1e-8.
4. Layer 3: pin request on a calculated product mole fraction reports
   DOF = -1 with matching-verified swap candidates; pinning all mole
   fractions of one stream is blocked; a pin-and-swap round trip recovers
   the released upstream input to relative error below 1e-8; at least five
   distinct swaps shifted by 2–5 % cross-check EO against the sequential
   solver to relative error below 1e-8.
5. Native and `wasm32-unknown-unknown` builds of the EO workspace pass;
   the WASM kernel is exercised from Node.js with a reported solve latency.
6. Headless browser smoke test: base case boots, product stream click,
   methanol mole-fraction pin, swap mode highlights only valid candidates,
   unpin re-solves with updated badges, reset restores the base case, zero
   console or page errors. Desktop and phone-width screenshots are
   inspected.

## Bottleneck and pattern

Bottleneck: breadth, once the contract is frozen. Pattern: Swarm with two
parallel tracks (Track A, Rust/WASM EO and DOF core; Track B, PFD page)
under one coordinator, then a coordinator-run integration and verification
gate. The coordinator owns `DESIGN.md`, the shared physics crate, the
existing-crate rewiring, integration, commit, and push.

## Split and context budget

- Coordinator (Step 1): `eo_sim/DESIGN.md`, `eo_sim/WORKFLOW.md`,
  `eo_sim/crates/physics/**`, the workspace manifest, and the minimal
  rewiring of `methanol-synthesis-plant/rust-wasm` (`Cargo.toml`,
  `src/dual.rs`, `src/eos.rs`) onto the shared physics crate.
- Track A: `eo_sim/crates/eo_core/**` only. Receives `DESIGN.md` and the
  physics crate interface. Does not touch the web page or the existing
  methanol crate.
- Track B: `eo_sim/web/**` only. Receives `DESIGN.md` (interface contract
  and user-experience rules). Builds against a mock adapter with the same
  contract; the coordinator replaces the mock with the WASM binding.
- Verification: the coordinator re-runs every gate after integration; a
  track report alone is not evidence.

## Round freeze and backlog

Requirements arriving mid-round go to the backlog here and enter only if
they block this round's acceptance. Backlog: empty at freeze.

## Stopping rule

The run stops at the Phase 1 verification gate: all six acceptance items
checked by the coordinator, work committed and pushed on
`feat/eo-dof-simulator`, and a compact report delivered. A failed gate is
reported with its evidence instead of a completion claim.

## Handoff threshold

Two track spawns plus at most two repair spawns. Beyond that, the
coordinator continues from `DESIGN.md`, this file, and the committed tree.

## Delivery record

Pattern as run: Swarm, two parallel tracks under one coordinator. Step 1
(coordinator): branch from `feat/methanol-wasm-bridge` at `308e94f`,
`DESIGN.md`, shared `eo_physics` crate, existing kernel rewired onto it for
`Dual`/`Srk` only, baseline and post-extraction regression both 26/26.
Track A built `crates/eo_core` (registry, structural engine, sequential and
EO solvers, JSON dispatch, WASM exports, 12 tests). Track B built
`web/app.html` against the contract mock (headless-verified at desktop and
phone widths). Integration (coordinator): mock replaced by the embedded
WASM binding via `tools/build_page.py`; every gate re-run by the
coordinator, not taken from track reports.

Gate results at delivery: existing kernel 26/26 tests and page parity
13,935 numeric fields at maximum relative error 0.0; EO workspace 12/12
core and 3/3 physics tests; Layer 1 maximum scaled residual 1.78e-15;
Layer 2 parity 2.6e-15; Layer 3 round-trip exact, eight perturbed swaps
cross-checked at parity at most 4.3e-14; Node WASM contract round trip
passes, re-solve latency p50 about 2.3 ms; browser smoke test passes with
zero console or page errors, desktop and phone screenshots inspected (two
display defects found and fixed: near-zero mole fractions, BLT summary).
Clippy is not installed for this toolchain, so the denied-lint gate is
enforced by the crate-root attributes and a manual grep, not by a clippy
run; that check remains open for an environment with clippy.

Freeze exceptions: none. Open before Phase 2: annotate or filter
structurally valid but numerically weak swap candidates (homogeneous
flow-scale case in `DESIGN.md`); extract the remaining duplicated
Antoine/equilibrium code in the existing kernel onto `eo_physics`; decide
the 46-stream registry and column equation blocks.

# Methanol EO simulator — Phase 3

Equation-oriented (EO) full 46-stream methanol synthesis plant (reformer
and syngas preparation, compression, synthesis loop, flash/separation,
refining distillation, purge/recycle) with a structural
degrees-of-freedom engine, rigorous tray-level NRTL MESH for T-402,
span-normalised adjoint screening of swap candidates
(`active` / `weak` / `singular`, grouped unit levers before stream
inputs), an on-demand X-vs-Y continuation sweep (`run_sweep`), and a
PFD-first pin-and-swap page with a Plotter tab. The Phase 1 four-unit slice remains in the test suite. Design and
contract: `DESIGN.md`. Run record: `WORKFLOW.md`.

## Layout

- `crates/physics` — shared `eo_physics` crate: `Scalar` trait over `f64`
  and `Dual`, species data, Antoine, equilibrium, flash splits, enthalpy,
  SRK. The existing methanol kernel takes its `Dual` and `Srk` types here.
- `crates/eo_core` — registry, Hopcroft–Karp / Dulmage–Mendelsohn / BLT
  structural engine, sequential solver, damped Newton EO solver, JSON
  dispatch, WASM exports (`eo_dispatch` over static buffers).
- `web/app.html` — page source template (adapter placeholder, no mock).
- `web/index.html` — standalone page with the compiled WASM kernel embedded
  bound directly to the kernel. Open it in a browser.
- `tools/` — page builder, Node kernel check, headless browser smoke test.

## Build and verify

```bash
export PATH="$HOME/.cargo/bin:$PATH"
cd eo_sim
cargo test --release
cargo build --release --target wasm32-unknown-unknown -p eo_core
node tools/node_check.mjs target/wasm32-unknown-unknown/release/eo_core.wasm
python3 tools/build_page.py
python3 tools/browser_smoke.py   # needs Playwright with Chromium
```

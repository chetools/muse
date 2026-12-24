# Methanol EO simulator — Phase 1

Equation-oriented (EO) four-unit recycle slice of the methanol synthesis
plant (mixer, converter, flash separator, purge/recycle splitter) with a
structural degrees-of-freedom engine and a pin-and-swap page. Design and
contract: `DESIGN.md`. Run record: `WORKFLOW.md`.

## Layout

- `crates/physics` — shared `eo_physics` crate: `Scalar` trait over `f64`
  and `Dual`, species data, Antoine, equilibrium, flash splits, enthalpy,
  SRK. The existing methanol kernel takes its `Dual` and `Srk` types here.
- `crates/eo_core` — registry, Hopcroft–Karp / Dulmage–Mendelsohn / BLT
  structural engine, sequential solver, damped Newton EO solver, JSON
  dispatch, WASM exports (`eo_dispatch` over static buffers).
- `web/app.html` — page source template with a development mock adapter.
- `web/index.html` — standalone page with the compiled WASM kernel embedded
  and the mock replaced by the direct binding. Open it in a browser.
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

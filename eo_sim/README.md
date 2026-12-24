# Methanol EO simulator

Equation-oriented (EO) full 46-stream methanol synthesis plant (reformer
and syngas preparation, compression, synthesis loop, flash/separation,
refining distillation, purge/recycle) with a structural
degrees-of-freedom engine, rigorous tray-level NRTL MESH for T-402,
span-normalised adjoint screening of swap candidates
(`active` / `weak` / `singular`, grouped unit levers before stream
inputs), an on-demand X-vs-Y continuation sweep (`run_sweep`), a
PFD-first pin-and-swap Flowsheet view, and a What-If Studio with three
scenario dashboards and a four-module textbook guide. Design and
contract: `DESIGN.md`. Run record: `WORKFLOW.md`.

## Layout

- `crates/physics`: shared physics crate: `Scalar` trait over `f64`
  and `Dual`, species data, Antoine, equilibrium, flash splits, enthalpy,
  SRK.
- `crates/eo_core`: registry, structural engine (matching, BLT
  decomposition), sequential solver, damped Newton EO solver, JSON
  dispatch, compiled-kernel exports (`eo_dispatch` over static buffers).
- `web/index.html`: page shell. ES modules under `web/js/` carry the
  flowsheet application (`app.js`), solver client (`eo_client.js`),
  glossary portal (`glossary.js`, `glossary_data.js`), textbook guide
  (`modules_data.js`), scenario dashboards (`scenario1.js`,
  `scenario2.js`, `scenario3.js`), grid worker (`eo_worker.js`), and
  equipment glyphs (`pfd_svg.js`). Styles sit in `web/css/`. Verified
  solver checkpoints sit in `web/data/grounding.json`. The compiled
  kernel sits beside the page as `web/eo_core.wasm`, byte-identical to
  the cargo build output.
- `docs/module1.md` to `docs/module4.md`: textbook modules. The stage
  gate lints the Markdown and compiles `web/js/modules_data.js` and
  `web/js/glossary_data.js` from it.
- `tools/`: Python stage gate, page preparation, Node kernel check,
  headless browser smoke test.

## Build and verify

```bash
export PATH="$HOME/.cargo/bin:$PATH"
cd eo_sim
cargo test --release
cargo build --release --target wasm32-unknown-unknown -p eo_core
node tools/node_check.mjs target/wasm32-unknown-unknown/release/eo_core.wasm
python3 tools/build_page.py
python3 tools/browser_smoke.py   # needs Playwright with Chromium
python3 tools/eo_stage_gate.py --stage 7
python3 -m http.server --directory web 8000
```

Open `http://127.0.0.1:8000/` after starting the static server. ES
modules and the grid worker require HTTP serving; file URLs do not load.

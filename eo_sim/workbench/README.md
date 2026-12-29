# Methanol Synthesis Workbench (Modular Source)

Standalone modular front-end for the 5,000 tpd IMPCA Grade AA **Methanol Synthesis Workbench**, designed to branch cleanly off `chetools/muse` (`main @ 57670bb`, `eo_core/` + `eo_physics/` + `eo_sim/web/eo_core.wasm`).

## Zero-Context-Rot Editing Rules

- **Textbook copy (`content/*.json` — 90.4 KB):** Never load into UI or Rust/WASM coding sessions. Loaded lazily at runtime by `ui/reader-drawer.js`.
- **Styling (`styles/*.css` — 51.9 KB):** Edit only the matching stylesheet (`workbench.css`, `pfd.css`, or `reader.css`).
- **Rust/WASM solver integration (`solver/`):** Only read `solver/contract.js` and implement `solver/wasm-adapter.js` (starting from `solver/wasm-adapter.stub.js`). Keep `solver/surrogate-adapter.js` intact as a parity oracle and fallback.
- **UI & plots (`ui/*.js`):** Pure view modules; 100% of physics calls flow through `getActiveSolver()` from `solver/contract.js` (zero direct `evalPlant` / `evalSolvability` leaks).

## Running Locally

Serve with any static HTTP server (ES modules + JSON fetch require HTTP, not `file://`):

```bash
python3 -m http.server 8080
# Open http://localhost:8080/
```

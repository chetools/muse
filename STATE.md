# Methanol Synthesis & ChemCAD Vault - Living Project State

Last updated: 2026-12-22 EST | Single-Writer SSoT: Git `STATE.md` (<800 words)

## Goal & Audience
Flagship UC Chemical Engineering educational web app (`chetools/muse`, `methanol-synthesis-plant/`) pairing an interactive PFD-104 flowsheet, fast verified balance and Plant Explorer calculations, and Rust-WASM MESH simulation against offline ChemCAD NXT reference runs (`ChemCAD-Property-Vault`, strictly personal/academic offline only).

## Active Artifacts (Pointers)
- **Repo:** `chetools/muse` (checkout at `~/workspace/muse`; `methanol-synthesis-plant/` merged from `feat/methanol-uc-showcase-stage1-3` @ `270d99386e34`)
- **Live Pages URL:** `https://methanol-synthesis-plant-chetools.pages.dev/` (HTTP 200 live; fresh `v16` deploy pending local `wrangler` auth)
- **Built Bundle:** `methanol-synthesis-plant/dist/methanol-synthesis-plant-v16.html` (1,288,816 bytes; zero vendor strings, zero em-dashes)
- **Verification Suite:** `build_page.py`, `verify_page.py`, `python/test_balance.py`, `python/test_simulator_reference.py`, `python/test_explorer_model.py`, `ux_audit_phase1.py` (venv: `~/.cache/methanol-venv/`)
- **Repo Protocols:** `AGENTS.md` (single-directory ownership and explicit-path staging) and `CLAUDE.md`

## Locked State
1. **Stage 1-3 UC Showcase Merged (`270d99386e34`):** UC palette and Inter font (Viridis removed), PFD-first tab order (PFD, Plant Explorer, Supporting Theory & Calibration), 7 tabs present, 89 KaTeX formulas rendered strictly, 23 citations checked, zero em-dashes, and zero ChemCAD vendor strings in public HTML/theory.
2. **Verification Matrix GREEN (2026-12-22):**
   - `build_page.py`: PASS (boot compile guard + listing/payload byte-identity).
   - `verify_page.py`: ALL PASS (61 checks).
   - `test_balance.py`: PASS.
   - `test_simulator_reference.py`: PASS.
   - `test_explorer_model.py`: `225/225` 2D sweep convergence in `0.659 s`.
   - `ux_audit_phase1.py`: `5/5` viewports PASS (`1440x900`, `1024x768`, `768x1024`, `390x844`, `390x664`, `0px` overflow).
3. **ChemCAD Property Vault Boundary:** `ChemCAD-Property-Vault` Batches 2-3 remain strictly personal/academic offline reference data. Never probe `ICompPPData.GetData`/`GetBIP` (use 1-shot `.ccsim` hydration + `ACE OLEDB 12.0` on `.ppdb`, serialized via D1 lease and `Global\ChemCAD_COM_Mutex`), and never leak vendor names into public source, HTML, or `.wasm`.
4. **Live Deploy Gate:** `https://methanol-synthesis-plant-chetools.pages.dev/` returns HTTP 200; deploying the newly built `dist/methanol-synthesis-plant-v16.html` from WSL2 requires authenticating `wrangler login` (local WSL2 `wrangler 4.176.2` is currently logged out).

## Explicitly Rejected
- Exposing ChemCAD / vendor names in public source, HTML, docs, or `.wasm` outputs.
- Em-dashes in rendered prose or theory text.
- `git add -A` or `git add .` from the `chetools/muse` repo root (violates `AGENTS.md`).

## Next Action
1. Authenticate `wrangler login` on WSL2 and deploy `methanol-synthesis-plant/dist/methanol-synthesis-plant-v16.html` (as `index.html`) to `methanol-synthesis-plant-chetools`, then confirm HTTP 200 live.
2. Complete remaining `.ccsim` Hero 3x3 parity verification against ChemCAD Vault Batches 2-3 offline, then proceed to UC UI/UX polish and demo video.

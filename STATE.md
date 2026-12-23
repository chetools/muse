# Methanol Synthesis & ChemCAD Vault - Living Project State

Last updated: 2026-12-23 14:19 EST | Single-Writer SSoT: Git `STATE.md` (<800 words)

## Goal & Audience
Flagship UC Chemical Engineering educational web app (`chetools/muse`, `methanol-synthesis-plant/`) pairing an interactive PFD-104 flowsheet, fast verified balance and Plant Explorer calculations, and Rust-WASM MESH simulation against offline ChemCAD NXT reference runs (`ChemCAD-Property-Vault`, strictly personal/academic offline only).

## Active Artifacts (Pointers)
- **Repo:** `chetools/muse` (checkout at `~/workspace/muse`; `methanol-synthesis-plant/` merged from `feat/methanol-uc-showcase-stage1-3` @ `270d99386e34`)
- **Live Pages URL:** `https://methanol-synthesis-plant-chetools.pages.dev/` (HTTP 200 live, `v16` deployed 2026-12-22 via deployment `0d844872`, 1,289,223 bytes)
- **Built Bundle:** `methanol-synthesis-plant/dist/methanol-synthesis-plant-v16.html` (1,288,816 bytes; zero vendor strings, zero em-dashes)
- **Verification Suite:** `build_page.py`, `verify_page.py`, `lint_style.py`, `python/test_balance.py`, `python/test_simulator_reference.py`, `python/test_explorer_model.py`, `ux_audit_phase1.py` (venv: `~/.cache/methanol-venv/`)
- **Repo Protocols:** `AGENTS.md` (single-directory ownership and explicit-path staging) and `CLAUDE.md`
- **Drive Mirror (Gemini Web):** [Methanol Synthesis Program State](https://docs.google.com/document/d/1588MU0tPKzfcR4shPPrZxxqDNi6WM8Qs1gFad8Cqylk/edit) (folder: [Methanol Synthesis State](https://drive.google.com/drive/folders/1k4nGvleZ6pTW7fBXoAPZSYruCfF90Eol); split layout: Antigravity refreshes Part 1 from Git, Gemini Web writes Part 2)
- **Writing Style Guide:** `methanol-synthesis-plant/WRITING_STYLE.md` (impersonal, active-subject, proof-first engineering prose for a skeptical ChemE professor; zero personal pronouns, zero em-dashes, strict anti-AI bans, KaTeX notation, grounded units/trade-offs)
- **Content & Writing Outline:** `methanol-synthesis-plant/CONTENT_OUTLINE.md` (Child Doc: [Methanol Synthesis Content & Writing State](https://docs.google.com/document/d/18_1mnLWvISQaYhM7_19sVivWYpcLQ7gYhChCB_m9ebo/edit); educational-first restructure, mass-flow PFD outline, Plant Explorer prompts, Dual-View PFD unit locators, section status, anti-rot rules, decisions log)
- **Writing Orchestration & Decision Ledger:** `methanol-synthesis-plant/WRITING_LEDGER.md` (multi-audience craft rules, 2-Layer Routing Rule, adaptive 2/3-reviewer blind pipeline, append-only `Do-Not-Reopen` decisions ledger `L-01`..`L-19`)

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
4. **Hero 3x3 ChemCAD NXT Parity Verified (`2026-12-23`, `LG-LAPTOP` via Agent Bridge):** 18/18 reference points converged (`SSRunAllUnits rc=0`, reload persistence verified): `sim_ab_srk.ccsim` R-403 SRK 3x3 (`230/270/290 C` x `47/71.5/85 bar`, 9/9; recalibrated `_srk_phi_ratio` to `1.0` -> max `CH3OH` error `0.0002%`, down from `+7.69%`) and `sim_c_nrtl.ccsim` T-402 NRTL 3x3 (`1.45/3.0/5.0 bar` x `R=1.45/3.5/7.5`, 9/9; closure `<= 1.57e-4 lbmol/h`, `Q_reb` within `0.7%-6.6%`). Recorded in `simulator_reference.py` and gated in `test_simulator_reference.py`.
5. **Live Deploy Gate (GREEN, 2026-12-22):** `dist/methanol-synthesis-plant-v16.html` deployed to `https://methanol-synthesis-plant-chetools.pages.dev/` (deployment `0d844872`, verified HTTP 200).
6. **Writing, Glossary & PFD Locator Overhaul Complete (Step 0 + Passes 1-6, 2026-12-23):** Executed all 6 passes under the adaptive 2/3-reviewer blind pipeline (`WRITING_LEDGER.md` `L-01`..`L-19`). Added `lint_style.py` wired into `verify_page.py`; cleaned header/subtitle/footer/PFD intro (`59` words); added `python/term_notes.py` (`28` glossary notes + `28` Dual-View Local Zoom + Global Minimap SVG unit locators); rewrote `Process description`, Section A, Sections B & C, and `Synthesis loop behaviour` in `theory.md` (Hess-consistent 298 K reactions, `.table-wrap` mobile fix, physical-role-first equipment naming, unified `O-M-232K / IMPCA Grade AA`); cleaned `Plant Explorer` copy and added the collapsible 4-prompt Guided Study Strip + `Model basis` jump; completed Pass 6 whole-document continuity audit. Verification GREEN: `lint_style.py --strict` `0` errors / `0` warnings (down from `25`), 62 verify checks, `220+` KaTeX formulas, `23/23` citations, `225/225` sweep, 5/5 Playwright viewports (`0px` overflow), and interactive popover + study-strip checks PASS.

7. **Salvage Merge and Tutorial 1 on `feat/methanol-reconcile-t1` (2026-12-23):** Merged `salvage/methanol-antigravity-20261223` (`98e2e01`, Tutorials 2 and 3, equipment economics, 18/18 parity basis) into `origin/main` (`bd11bfa`); added hover glossary, live tutorial pointer, and a plain-English Tutorial 1. Branch only; no deploy.

## Explicitly Rejected
- Exposing ChemCAD / vendor names in public source, HTML, docs, or `.wasm` outputs.
- Em-dashes in rendered prose or theory text.
- `git add -A` or `git add .` from the `chetools/muse` repo root (violates `AGENTS.md`).

## Next Action
1. Review `feat/methanol-reconcile-t1`, then deploy the rebuilt `dist/methanol-synthesis-plant-v16.html` to `https://methanol-synthesis-plant-chetools.pages.dev/` only after confirmation, and spot-check on desktop and mobile.
2. Record final UC UI/UX walkthrough / demo video.
3. Unblock BestTake Teacher Presentation P2/P4/P5.

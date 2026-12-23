# Methanol Synthesis & ChemCAD Vault - Living Project State

Last updated: 2026-12-23 07:57 EST | Single-Writer SSoT: Git `STATE.md` (<800 words)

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
- **Writing Orchestration & Decision Ledger:** `methanol-synthesis-plant/WRITING_LEDGER.md` (multi-audience craft rules, 2-Layer Routing Rule, 4-stage Writer -> 4 Blind Reviewers -> Revisor -> Gate pipeline, append-only `Do-Not-Reopen` decisions ledger `L-01`..`L-06`)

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
6. **Writing & Glossary Step 0 Complete (2026-12-23):** Folded first-use clarity, zero internal UI jargon, and 25-to-40-term hover/tap pop-up glossary spec into `WRITING_STYLE.md` and `CONTENT_OUTLINE.md`. Added deterministic `lint_style.py` wired into `verify_page.py` (0 hard errors; 25 advisory warnings baselined across `theory.md` and `template.html`); full build, 62 verify checks, balance/reference/explorer tests (`225/225`), and 5/5 Playwright viewports (`0px` overflow) PASS.

## Explicitly Rejected
- Exposing ChemCAD / vendor names in public source, HTML, docs, or `.wasm` outputs.
- Em-dashes in rendered prose or theory text.
- `git add -A` or `git add .` from the `chetools/muse` repo root (violates `AGENTS.md`).

## Next Action
1. Execute Pass 1 from `methanol-synthesis-plant/CONTENT_OUTLINE.md` using the protocol in `WRITING_LEDGER.md`: header/chrome cleanup, 40- to 60-word constraint-first `PFD` landing intro (`template.html`), hover/tap term glossary (`python/term_notes.py`), and Dual-View PFD unit tag locators (Local Zoom + Global Minimap from inline SVG).
2. Continue section-scoped Passes 2 through 6 (`theory.md` overview/reactions, Section A, Sections B & C, `Plant Explorer` copy/study strip, cross-tab audit) until `lint_style.py --strict` is clean.
3. Proceed to final UC UI/UX polish and demo video, then unblock BestTake Teacher Presentation P2/P4/P5.

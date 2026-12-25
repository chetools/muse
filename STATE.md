# Methanol Synthesis Simulator - Repo State Pointer

Last updated: 2026-12-25 13:20 EST

**Canonical SSoT (Read FIRST, Write Back):** [Methanol Synthesis Simulator State](https://docs.google.com/document/d/1FD3SYy1QdJTpjdApB_omnmjytTNbB29MHsbiKR1uZ9s/edit) (`1FD3SYy1QdJTpjdApB_omnmjytTNbB29MHsbiKR1uZ9s`)

## Active vs. Frozen Path Map
- **Active Web App & Production Source:** `eo_sim/` -> `https://methanol-synthesis-plant-chetools.pages.dev/` (`main @ a1aaa5a0`, rollback tags `v17-pre-p20-p26 -> ce8c31db`, `v16-pre-eo -> dac039c3`).
- **Staging Preview:** `feat/eo-post-cutover-20261225` -> `https://methanol-eo-chetools.pages.dev/`.
- **Shared Physics & Tests (KEEP):** `eo_physics/`, `eo_core/`, `methanol-synthesis-plant/python/test_balance.py`, `methanol-synthesis-plant/python/test_simulator_reference.py`, and offline `ChemCAD-Property-Vault` calibration references.
- **Frozen Legacy v16 Frontend (DO NOT EDIT):** `methanol-synthesis-plant/template.html`, `dist/`, `shots/`, `CONTENT_OUTLINE.md` (superseded by `eo_sim/`).
- **Writing & Repo Protocols:** `methanol-synthesis-plant/WRITING_STYLE.md`, `methanol-synthesis-plant/WRITING_LEDGER.md`, `AGENTS.md`, `CLAUDE.md` (never run `git add -A` or `git add .` from repo root).

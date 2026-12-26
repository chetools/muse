# CHANGE_LOG — Methanol Synthesis Quest Contracts

## v1.2.0 — 2026-12-26 (Adversarial Skeptical Audit Hardening — 0 P0s)
- Removed all `"5th-Year"` references; strictly 4 tiers (`Grade 12`, `2nd-Year`, `4th-Year`, `PhD`).
- Banned internal cognitive-theory jargon (`Cowan`, `K=4`) from all user-facing UI/copy (`glossary.locked.json`).
- Recursively cleaned ALL string fields across `copy.locked.json` (beats, pointer_demo, learn_more, try_it_yourself, flowsheet_scope, sol_copy, microcopy):
  - Resolved all 397 raw `[unit/stream/sol/eq:*]` tokens cleanly; structured `learn_more.inline_links` (`{type, id, match_text}`) with zero `eq` links in `G12-01..G12-03`.
  - Fixed all remaining `E-402` -> `E-403B`, `S-14/S-15` -> `S-18/S-19` in `G12-01`/`G12-03`, and split all 14 `E-403A/B` occurrences into `E-403A` & `E-403B`.
  - Eliminated all leaked banned terms (`1x1 curve`, `1x1`, `ripple bar`, `independent variable(s)`, `dependent variable(s)`, `EO model` in Grade 12).
  - Added structured `chapter` (`{id, title}`) and spiral `recall_link` to all 31/31 paths, plus `graduation_prompt.grade_12_to_year_2`.
- Locked all Slice 0 zero-entropy assets into `contracts/` and `locks.sha256` (`sol_bindings.locked.json`, `objectives.locked.yaml`, `sizing_engine.locked.js`, `sizing_trace_schema.locked.json`).
- Locked numeric per-tier dwell constants (`WPM` 150/175/200, `t_orient`, `t_chunk`, `t_visual_settle`, `45s` stall cap), WebWorker (`solver.worker.ts`, `60-100ms` throttle, `5x5->10x10->15x15` progressive grids), `STRUCTURAL_CONFLICT` 1-tap Undo + freeze Tab 2/4 at `Last Valid`, 4-file `ag_frozen_seam`, and nameless cursor rule.
- Documented `base_sha` progression (`57670bb` -> `b15ba2e9`) in `ACTIVE_CONTRACT.yaml`.

## v1.1.0 — 2026-12-26 (Zero-Loss Brainstorming Completeness)
- Added `PLOT_AND_EO_PARITY_CONTRACT.md` (5-Fixed-Variable / 6-Tier Plot Matrix, Bidirectional Collapse/Unfold, PFD-Plot Lockstep, Full Original EO Parity) and `[data-zone="eo-native-workbench"]`.

## v1.0.0 — 2026-12-26 (Initial Freeze)
- Quarantined Master Spec (`UPSTREAM EXPLORATION ONLY`, Sections 1–7 `[SUPERSEDED by S8 on 2026-12-26]`) and compiled initial `contracts/` bundle.

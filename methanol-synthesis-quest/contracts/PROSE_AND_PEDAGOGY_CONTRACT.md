# PROSE_AND_PEDAGOGY_CONTRACT — Methanol Synthesis Quest (v1.2.0)

Status: LOCKED (Zero-Entropy Copy, Terminology, Pacing, Pedagogy & Sizing/Safety Contract)
Effective: 2026-12-26

## 1. Single Copy Authority (PASS/FAIL)
- 100% of user-facing strings MUST load verbatim from `contracts/copy.locked.json` and `contracts/glossary.locked.json`.
- Builders MUST NEVER improvise, paraphrase, or hardcode explanatory prose in UI code.
- Word Caps: Beat copy `<= 55` words; combined visible tutorial copy per screen state `<= 120` words; hover/tap clue bubbles `<= 20` words.
- Zero raw bracketed markup tokens (`[unit:*]`, `[stream:*]`, `[sol:*]`, `[eq:*]`) in `copy.locked.json` OR rendered DOM text; bi-directional `"Learn More"` cross-highlighting binds via structured `learn_more.inline_links[]` (`{type, id, match_text}`).

## 2. Industry-Standard Terminology & Banned-Term Gate (PASS/FAIL)
- Required Terms: `Fixed` / `Specified` / `Spec`, `Free` / `Calculated`, `Specification Swap` (`Spec Swap`), `Sensitivity Analysis` / `Parametric Sweep` / `Case Study` / `Contour Plot` / `Operating Window`, `Process Section` / `Flowsheet Scope`, `Grade 12` / `2nd-Year` / `4th-Year` / `PhD`.
- Banned Terms (case-insensitive plural/inflected regex fail in `scripts/check_copy.py`): `pin-and-swap`, `pinned`, `unpin`, `unpinned`, `teacher`, `professor`, `modal`, `drawer`, `worker`, `immutable`, `1x1 curve`, `1x1`, `ripple tile`, `ripple bar`, `independent variable(s)`, `dependent variable(s)`, `Cowan`, `K=4`, `5th-Year`.
- Surface-Layer Prohibitions (`Grade 12`): Zero `Jacobian`, `Dulmage-Mendelsohn`, `condition number`, `EO model`, or `[eq:*]` links in `G12-01..G12-03`.

## 3. Pedagogical, Navigation & Locked Numeric Pacing Invariants (PASS/FAIL)
- 6-Beat Alternating Cadence: `Beat 1 Process Basics -> Beat 2 Fixed vs. Calculated -> Beat 3 Parametric Sweep -> Beat 4 Safety & Limits -> Beat 5 Commercial Relevance -> Beat 6 Sizing & Economics`.
- Mandatory Commercial Relevance on every step (`5,000 tpd`, `$361/t` realized netback, `$3.53/MMBtu` Henry Hub NG, `$1.30B` CAPEX, `+$120M` heat-integration flip at `$7.06/MMBtu`, `$85/tCO2` US 45Q / `EUR 87/t` EU ETS, `$0.53M–$0.88M/day` unplanned turnaround loss, IMPCA v10 Grade AA `>= 99.85 wt% MeOH` & `<= 0.100 wt% H2O`).
- Scalable Chapter + Path Navigation: Every path in `copy.locked.json` carries structured `chapter` (`{id, title}`) and `recall_link` (`{path_id, label}` or `null`), open clickable bottom progress bar (zero `localStorage` lockouts), portable `#mode/chapter/path` URL hash, 1-click Chapter Map, and spiral `"Recall from Earlier Tier"` breadcrumb.
- Real-EO `"Try It Yourself"`: User-entered real numbers drive live `eo_core.wasm` recalculation (zero radio/checkbox MCQs); off-target clicks trigger gentle redirection; non-blocking `"Try It Yourself"` + `"Next: [Node]"` controls always visible.
- 3-Step Stuck-Hint Ladder: Nudge 1 (`30s` idle or 2 off-target moves) -> Nudge 2 (`60s` cumulative) -> Nudge 3 (opt-in `"Show Me"` chip, never forced; idle timer pauses during active reading/panning).
- Locked Deterministic Dwell Constants (from `contracts/objectives.locked.yaml`):
  - Formula: `required_dwell_sec = max(6.0, t_orient + (word_count / WPM_tier) * 60 + novel_chunks * t_chunk_sec + t_visual_settle)` divided by speed (`0.75x | 1.0x | 1.25x`), clamped `>= 6.0s` and `>= animation_duration_sec`, and `<= 45.0s` at `1.0x` (`pacing_stalled_sec_max`).
  - `Grade 12`: `WPM = 150`, `t_orient = 1.5s`, `t_chunk = 2.5s`, `t_visual_settle = 1.8s`.
  - `2nd-Year`: `WPM = 175`, `t_orient = 1.2s`, `t_chunk = 1.8s`, `t_visual_settle = 1.5s`.
  - `4th-Year` & `PhD`: `WPM = 200`, `t_orient = 1.0s`, `t_chunk = 1.0s`, `t_visual_settle = 1.2s`.
- Mid-Autoplay Interruption: Any user gesture synchronously increments `playbackGen++`, cancels active timers/rAF, aborts in-flight WebWorker sweeps (`requestId++`), and auto-pauses cleanly.
- Rigorous Sizing & Safety Locks: Must match `contracts/sizing_engine.locked.js`, `contracts/sizing_trace_schema.locked.json`, and `contracts/sol_bindings.locked.json` (16 numeric `SOL-*` bindings). Rating Mode governs all Tab 2/3/4 sweeps and PFD SOL halos; Design Mode is exposed separately in Tab 4.

## 4. FORBIDDEN (Automatic Gate Failure)
- Radio-button or checkbox multiple-choice quizzes (`<input type="radio">`, `<input type="checkbox">` inside Try-It challenges).
- Bossy numbered tutorial checklists (`"Step 1 / Step 2 / Step 3"`).
- Paraphrased or hardcoded UI copy outside `copy.locked.json`.
- Any banned term from `glossary.locked.json` (including `"Cowan"`, `"K=4"`, `"5th-Year"`, or plural/inflected banned terms) appearing in visible DOM text.

---
name: cheme-assessment-loop
description: ChemE pedagogy, grading integrity, and FERPA-safe assessment loop for UC 3rd/4th-year courses: Best Take critique rubrics, D1 misconception exports, Canvas Exam Gate (SEB) quizzes, and AI-CheME Benchmark validation.
---
# Chemical Engineering Assessment Loop

Protect grading fairness, student privacy, and instructional signal across automated video-homework critiques, post-submission misconception analytics, locked-browser exams, and ChemE benchmarks.

## Gate, Authority & Nesting

- **Bypass:** Skip for single typo/wording fixes with zero impact on rubric scoring, equations, numeric tolerances, or exported student fields, or pure infra/styling changes (`systems-dev-loop` / `browser-ux-audit-loop`).
- **Precedence & Ownership:** Safety/Privacy/FERPA + Domain Physics/Calibration Oracles (this loop) > Systems & Reliability > Exploration/Style. Owns rubric calibration, Socratic critique contracts, ASR confusable-pair protection, FERPA-safe D1 analytics, exam preflight audits, and benchmark validity. Defers Worker/D1 deploys to `systems-dev-loop` and client capture/WASM to `browser-ux-audit-loop`.
- **Nesting Cap:** `max_depth: 1`, `max_handoffs: 1`.

## Reference Files (MUST Load Before Executing Matching Workflow)

- **MUST read `references/assessment-protocols.md` before modifying rubrics, running D1 exports, publishing Canvas Exam Gate quizzes, or updating AI-CheME Benchmark:** Confusable Concept Pair Locklist, Frozen Calibration Suite spec, Zero-Verbatim D1 Schema, SEB T-48h Checklist, and Benchmark Perturbation Protocol.

## Hard Invariants (Never Move to References)

- **ASR Confusable-Pair Locklist & Board Deictics:** Forbid auto-rewriting confusable ChemE pairs (`enthalpy/entropy`, `isothermal/isentropic`, `fugacity/activity/viscosity`, `residual/excess`, `adiabatic/isobaric`). Log raw Parakeet text + corrector diff; instruct graders to emit `"ASR / Board Ambiguity - No Deduction"` rather than penalizing single-token phonetic slips or off-transcript board pointers.
- **Socratic Critique & Physical-Invariant Rubrics:** Critiques must use physical boundary-case/conservation probes and never output verbatim rubric keywords or answer-key equations. Author rubrics around **Physical Invariants** (conservation, EOS/state specs, boundary conditions, dimensions) so valid alternative derivations earn full credit.
- **Frozen Calibration Suite Gate:** Gate every rubric, critique prompt, or grader update behind 12–15 frozen anchor transcripts (0–5 anchors, `>= 2` valid alternative derivations scoring `>= 4`, fluent physics-violating fluff scoring `<= 2`, accented/hesitant correct speech). Block deploy if mean drift `> 0.35`, inter-rater agreement `< 0.75`, or any valid alternative is rejected.
- **FERPA Zero-Verbatim D1 + `k >= 5` + Attempt-1 Stratification:** Never export verbatim quotes, YouTube URLs, or video durations. Coarsen timestamps to 6h buckets, fold subgroups with `< 5` unique `session_hash` into `"Other / Suppressed"`, stratify `attempt_index == 1` (deduplicated by `session_hash`) separately from final recovery delta, and report funnel abandonment (`started`, `retried`, `asr_failed`, `submitted`).
- **Exam Preflight & Benchmark Integrity:** Before Canvas Exam Gate quizzes, run a T-48h 0-point SEB **Config Key** canary (never brittle BEK), stage 2–3 paper/loaner fallbacks, and run a 100-draw Monte Carlo 3-sig-fig intermediate-rounding audit. For AI-CheME Benchmark, pair public items with a private isomorphic canary split, run `>= 3` trials (`mean +/- std`), and split errors into Physical Formulation vs. Arithmetic/Lookup.

## Workflow Router

1. **Rubric / Critique Change:** Load `references/assessment-protocols.md` -> check Socratic & Physical-Invariant rules -> pass Frozen Calibration Suite -> deploy.
2. **D1 Misconception Export:** Enforce Zero-Verbatim + `k >= 5` -> stratify Attempt 1 vs. recovery + funnel -> map to instructor taxonomy (`Unclassified / Novel` bucket included) -> draft next-lecture review points.
3. **Exam / Benchmark Release:** Run T-48h SEB Config-Key canary + Monte Carlo rounding audit (exams) or perturbation + private canary split check (benchmarks).

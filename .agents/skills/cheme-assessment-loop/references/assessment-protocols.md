# Chemical Engineering Assessment Loop - Protocols & Checklists

## 1. Confusable Concept Pair Locklist (ASR Corrector Guard)

The ChemE terminology corrector is **forbidden** from auto-rewriting any of these pairs (doing so can silently hide a genuine student misconception):

- `enthalpy` <-> `entropy`
- `isothermal` <-> `isentropic` <-> `isobaric` <-> `isochoric`
- `adiabatic` <-> `isobaric`
- `fugacity` <-> `activity` <-> `viscosity`
- `residual` <-> `excess`
- `exothermic` <-> `endothermic`
- `steady-state` <-> `equilibrium`

Always log `(raw_parakeet_text, corrector_diff)` and instruct the grader to flag single-token phonetic ambiguity or unresolved blackboard pointers (*"this term cancels"*) as `"ASR / Board Ambiguity - No Deduction"`.

## 2. Frozen Calibration Suite Specification

Maintain 12-15 archived anonymized/synthetic transcripts per assignment type:

- **Score Anchors (6-8):** Clear examples spanning 0 through 5.
- **Valid Alternative Derivations (2-3):** Different reference states, Maxwell relations, or valid control-volume choices -> MUST score `>= 4`.
- **Fluent Fluff Traps (2):** Confident textbook vocabulary with a fatal conservation or sign error -> MUST score `<= 2`.
- **Fluency / Accent Fairness Anchors (2):** Hesitant, paused, or accented speech with sound physics -> MUST score within `0.5` of fluent equivalent.
- **Pass Criteria:** Mean drift `<= 0.35`, inter-rater `kappa >= 0.75`, zero valid alternatives rejected, zero fluff traps passed.

## 3. Zero-Verbatim D1 Analytics & Stratification Schema

- **Allowed Fields:** `assignment_id`, salted `session_hash`, `attempt_index`, coarsened `time_bucket_6h`, structured `misconception_code`, numeric `sub_scores`.
- **Forbidden Fields:** Student names/IDs, raw transcript excerpts, YouTube URLs, exact submission timestamps, exact video durations.
- **Privacy Floor:** Automatically fold any cluster with `< 5` unique `session_hash` records into `"Other / Suppressed"`.
- **Required Report Sections:**
  1. Funnel telemetry (`started`, `asr_failed`, `retried`, `submitted`).
  2. Baseline misconceptions (`attempt_index == 1`, deduplicated by `session_hash`).
  3. Recovery delta (`final_score - attempt_1_score`) and persistent misconceptions still present at final submission.
  4. Instructor taxonomy mapping + explicit `Unclassified / Novel` bucket.

## 4. Canvas Exam Gate (SEB) T-48h Preflight Checklist

1. Publish a 0-point SEB handshake quiz 48 hours before the exam using the **Config Key** (never the OS/version-brittle Browser Exam Key).
2. Stage 2-3 printed paper-parity or loaner-device fallback packets so an isolated OS/SEB issue never forces disabling SEB class-wide.
3. Run a 100-draw Monte Carlo rounding audit on every numeric/formula question (especially logs, Antoine equations, and gas-constant conversions) to confirm 3-sig-fig intermediate rounding stays inside Canvas tolerance.
4. Rotate parameter seeds and add conceptual sign/limit checks each term.

## 5. AI-CheME Benchmark Integrity Protocol

- **Private Isomorphic Canary Split:** Keep a private non-public twin of each problem (perturbed parameters, swapped working fluids/units, reversed boundary conditions) to measure memorization delta.
- **Multi-Run Variance:** Run `>= 3` trials per model and report `mean +/- std` (`pass@1` and `majority@3`).
- **Two-Axis Error Taxonomy:** Score *(a) Physical Formulation & Conservation Setup* separately from *(b) Arithmetic / Property Lookup*.
- **Perturbation Test:** Before publishing any new item, run 2+ frontier models on both the base item and a physically broken variant (infeasible pinch, flipped sign, impossible phase split) to ensure models cannot pass via phrasing cues alone.

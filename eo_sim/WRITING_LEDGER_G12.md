# Methanol Simulator Grade 12 Writing Orchestration & Decision Ledger

Status: Passes 0 to 3 Complete (2026-12-25) | Core: `WRITING_CORE.md` | Delta: `style_deltas/grade-12.md` | Fact Sheet: `FACT_SHEET.yaml` | Distilled Beats: `tour_content/grade-12.json` (11/11 PASS)

## 1. Per-Pass 4-Stage Distillation Pipeline (1 Revision Round Max)
1. **Stage 1 (Fresh Writer):** Loads `writing-skills` (`SKILL.md`, `textbook.md`, `ai-check.md`), `WRITING_CORE.md`, `style_deltas/grade-12.md`, `FACT_SHEET.yaml`, and this Ledger. Outputs calm textbook Layer 1 cards (`<= 55` words), direct Layer 2 pop-ups (`35 to 60` words, no forced analogies), and impersonal Layer 3 basis notes.
2. **Stage 2 (2 Parallel Blind Reviewers, no author rationale shown):**
   - **Grade 12 Student (Average Working Memory):** 4-slot eviction buffer, 3 closed-book / value-perturbed probes, Unstated Leap Check, and stumble tags `(a) overload`, `(b) term -> pop-up`, `(c) missing causal step -> Layer 1`.
   - **ChemE Professor (Truth-Under-Simplification Guard + Textbook Ear):** Audits false physics, Fact Sheet parity, Layer 1 vs. Layer 3 consistency, AND `ai-check.md` textbook cadence (varied openings, zero repeated clause frames or trailing-participle closers). Explicitly barred from adding college jargon to Layer 1.
3. **Stage 3 (Fresh Revisor):** Reconciles under the 3-Layer Routing Rule, preserves locked decisions, and appends new distilled rules below.
4. **Stage 4 (Deterministic Gate):** Runs `lint_audience_style.py --check-docs`, `--persona grade-12 --tour-json eo_sim/tour_content/grade-12.json`, and `lint_audience_style_selftest.py` (exit 0 required).

## 2. Append-Only Locked Decisions & Distilled Rules Ledger

| ID | Date | Scope | Locked Decision / Distilled Rule | Routing | Status |
| :--- | :--- | :--- | :--- | :--- | :--- |
| G12-01 | 2026-12-25 | Pass 0 | Core + Thin Audience Delta (`WRITING_CORE.md <= 60` lines, `style_deltas/*.md <= 45` lines, explicit `overrides:`); skip `cheme-yr3` (`cheme-yr2` and `cheme-yr4` bracket it). | Architecture | Do-Not-Reopen |
| G12-02 | 2026-12-25 | Pass 0 | Dual `K = 4` across all tiers: `novel_terms <= 4` AND `active_load <= 4` (1 balanced reaction = 1 chunk; 1 number+unit/range = 1 anchor). | Linter + Core | Do-Not-Reopen |
| G12-03 | 2026-12-25 | Pass 0 | Unify WPM and `chunk_processing_sec` in `eo_sim/objectives.yaml` (conservative classroom WPM from `P4_GUIDED_TOUR_SPEC.md` 3.1). | `objectives.yaml` | Do-Not-Reopen |
| G12-04 | 2026-12-25 | Pass 0 | Every audience delta carries the 4-part Maturity Block (Prerequisites, 3-Bucket Terminology, Reasoning Ceiling, Truth-Under-Simplification Guard). | Deltas | Do-Not-Reopen |
| G12-05 | 2026-12-25 | Pass 0 | Keep `eo_sim/FACT_SHEET.yaml` as single numeric source bridging canonical values and approved surface rounded equivalents. | Fact Sheet | Do-Not-Reopen |
| G12-06 | 2026-12-25 | Pass 1 | Bridge everyday feed names to formulas (`natural gas, mostly methane (CH4)`) and state incomplete conversion before referencing unreacted carryover. | Delta (`grade-12`) | Do-Not-Reopen |
| G12-07 | 2026-12-25 | Pass 1 | Split multi-mechanism process steps (secondary reforming vs. two-step cooling/knockout) into separate Layer 1 beats so `K = 4` holds and thermal regimes never conflate. | Core + Delta | Do-Not-Reopen |
| G12-08 | 2026-12-25 | Pass 1 | Omit unexplained forward stoichiometry/ratio-tuning claims from Layer 1 unless that same beat explains the target ratio. | Delta (`grade-12`) | Do-Not-Reopen |
| G12-09 | 2026-12-25 | Pass 1 | Guard system-boundary wording (`continuous` vs. `sealed`) and match Layer 3 reaction names to enthalpy signs (`RWGS` for `+41.2 kJ/mol`). | Core + Delta | Do-Not-Reopen |
| G12-10 | 2026-12-25 | Pass 1b | Load `writing-skills` + `textbook.md` + `ai-check.md` *during* distillation (not bolted on at the end): vary openings/rhythm, end on short landing sentences, ban forced `like X... Unlike X` pop-up analogies. | Core + Linter | Do-Not-Reopen |
| G12-11 | 2026-12-25 | Pass 1b | Say `mass` (never bare `flow`) for conservation across reacting units, since molar/volumetric flow is not conserved when reactions change mole count. | Core + Delta | Do-Not-Reopen |
| G12-12 | 2026-12-25 | Pass 2-3 | Sequence tour beats in true mass-flow order (`reactor -> cooler -> flash drum -> recycle -> purge -> distillation`) so overhead recycle gas and crude liquid physically split before downstream beats. | Core + Delta | Do-Not-Reopen |
| G12-13 | 2026-12-25 | Pass 2-3 | Keep equipment roles physically distinct: upstream coolers chill gas before the flash drum separates phases; purge lines draw gas to fuel gas/recovery (never "vent to air"). | Core + Delta | Do-Not-Reopen |
| G12-14 | 2026-12-25 | Pass 2-3 | Ground water formation via CO2 in the reactor beat; describe H2/CO as far too volatile to liquefy at 40 °C (not supercritical condensation); explain why stacked trays enrich methanol-rich vapor step by step to >99.8%. | Delta (`grade-12`) | Do-Not-Reopen |
| G12-15 | 2026-12-25 | Pass 2-3 | Eliminate trailing-participle closers in Layer 2 pop-ups and vary adjacent Layer 1 closing sentences (`<Subject> protects/keeps <benefit>`). | Core + Linter | Do-Not-Reopen |

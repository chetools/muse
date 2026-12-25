# Methanol Simulator Grade 12 Writing Orchestration & Decision Ledger

Status: Pass 0 Ready (2026-12-25) | Core: `WRITING_CORE.md` | Delta: `style_deltas/grade-12.md` | Fact Sheet: `FACT_SHEET.yaml` | Objectives: `objectives.yaml`

## 1. Per-Pass 4-Stage Distillation Pipeline (1 Revision Round Max)
1. **Stage 1 (Fresh Writer):** Loads `WRITING_CORE.md`, `style_deltas/grade-12.md`, `FACT_SHEET.yaml`, this Ledger, and the pass's target beats. Outputs Layer 1 tour cards (`<= 55` words), Layer 2 pop-up candidates, and Layer 3 basis notes.
2. **Stage 2 (2 Parallel Blind Reviewers, no author rationale shown):**
   - **Grade 12 Student (Average Working Memory):** Reads one beat at a time through a 4-slot eviction buffer. Must output:
     1. A strict **literal-text-only 2-sentence paraphrase** (using only facts stated in the beat).
     2. Answers to **3 closed-book probes** from `objectives.yaml` (including >= 1 value-perturbed check).
     3. An **Unstated Leap Check** flagging any reasoning step outside `grade-12` Prerequisites.
     4. Stumble tags: `(a) overload (>4 chunks/active items)`, `(b) unfamiliar term -> Layer 2 pop-up`, or `(c) missing causal step -> Layer 1 fix`.
   - **ChemE Professor (Truth-Under-Simplification Guard):** Audits strictly for false physics, missing analogy bounds, Fact Sheet / unit accuracy, and Layer 1 vs. Layer 3 consistency. Explicitly barred from adding college jargon to Layer 1.
3. **Stage 3 (Fresh Revisor):** Reconciles both reviews under the 3-Layer Routing Rule, rejects any edit reopening a `Do-Not-Reopen` entry, and appends new locked decisions below.
4. **Stage 4 (Deterministic Gate):** Runs `python3 eo_sim/tools/lint_audience_style.py --persona grade-12 ...` and `lint_audience_style_selftest.py` (exit 0 required) before commit.

## 2. Planned Distillation Passes (`grade-12` for P5)
- **Pass 0:** Core + `grade-12` delta + `FACT_SHEET.yaml` + unified `objectives.yaml` WPM table + calibrated `lint_audience_style.py`.
- **Pass 1:** Opening hook + Feed Conditioning & Reforming (natural gas + steam -> syngas).
- **Pass 2:** Synthesis Loop, Recycle & Purge (why unreacted gas loops back and why a small purge prevents inert buildup).
- **Pass 3:** Cooling, Flash & Purification (`V-402`, `T-401`, `T-402`, product purity, honest scope boundary) + final continuity check.

## 3. Append-Only Locked Decisions Ledger

| ID | Date | Scope | Locked Decision | Routing | Status |
| :--- | :--- | :--- | :--- | :--- | :--- |
| G12-01 | 2026-12-25 | Global | Core + Thin Audience Delta architecture: `WRITING_CORE.md` (<= 60 lines) + `style_deltas/<persona>.md` (<= 45 lines) with explicit `overrides:` precedence; skip separate `cheme-yr3` tier (`cheme-yr2` and `cheme-yr4` bracket it). | Architecture | Do-Not-Reopen |
| G12-02 | 2026-12-25 | Global | Enforce Dual `K = 4` across all tiers: `novel_terms <= 4` (by `L_tier`) AND `active_load <= 4` (distinct numeric anchors, variable swaps, or equipment tags per beat; 1 balanced reaction = 1 chunk; 1 number+unit/range = 1 anchor) plus minimum-substance floor (1 cause->effect + 1 grounded anchor). | Linter + Core | Do-Not-Reopen |
| G12-03 | 2026-12-25 | Global | Unify WPM and `chunk_processing_sec` in `eo_sim/objectives.yaml` as single source of truth (using conservative classroom WPM from `P4_GUIDED_TOUR_SPEC.md`: `grade-12: 110`, `hs-teacher: 140`, `cheme-yr2: 160`, `cheme-yr4: 180`, `cheme-prof: 200`, `skeptical-cheme-prof: 190`). | `objectives.yaml` | Do-Not-Reopen |
| G12-04 | 2026-12-25 | Global | Every audience delta must carry the 4-part Maturity Block (Assumed Prerequisites, 3-Bucket Terminology Policy, Reasoning & Math Ceiling, Truth-Under-Simplification Guard). | Deltas | Do-Not-Reopen |
| G12-05 | 2026-12-25 | Global | Keep `eo_sim/FACT_SHEET.yaml` as the single numeric source of truth bridging canonical values and approved surface rounded equivalents so Layer 1 and Layer 3 never drift. | Fact Sheet | Do-Not-Reopen |

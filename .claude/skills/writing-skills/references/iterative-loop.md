# Iterative Multi-Perspective Wrapper (Add-On)

This module wraps the existing `technical-writing` package (`SKILL.md`, `ai-check.md`, `evidence.md`, `lint_prose.py`, `check_draft.py`). It does **not** define or override style, register, notation, typography, citation, or subtraction rules.

## Authority Boundary

- **Rulebook authority:** `SKILL.md`, `ai-check.md`, and `evidence.md` remain the sole authority for register (Rule 1), brevity vs. qualification (Rule 2), standard-notation exceptions such as H, NH₃, and CO₂ (Rule 4), limit/omission grammar (Rule 32), ISO 80000 typography (Rule 33), citation verification (Rule 35 / C7), covering/commit messages (Rules 36–37), and zero-quota subtraction (`ai-check.md` Step 10).
- **What this wrapper adds:** Only what deterministic linters and single-pass checklists cannot test:
  1. **Blind comprehension** by fresh readers with no access to author intent or the fact base.
  2. **Assumed-knowledge calibration** (preventing floor violations, ceiling jumps, and zoom whiplash across target audiences).
  3. **Logical spine and prerequisite order** across paragraphs.
  4. **Anti-oscillation memory** via `decision_log.json`.
  5. **Automated gating** through `lint_prose.py` and `check_draft.py` after every rewrite.
- **Addressing stiffness without breaking Rule 1:** If a framing section (Introduction, Discussion, Conclusion) reads as stiff, fix nominalization, passive voice, and bureaucratic openers using concrete grammatical subjects within Rule 1. Do not introduce figurative idioms, unsourced stakes, or persuasion; adopt first-person plural (`we`) or section-level register shifts only where explicitly supported by `evidence.md`.

## Information Boundaries

| Role | Sees Draft | Sees Rulebook (`SKILL.md`, `ai-check.md`) | Sees `invariants.json` | Sees `decision_log.json` | Sees Reader Reports |
| --- | --- | --- | --- | --- | --- |
| **Blind Readers (Parallel)** | Yes | **No** | **No** | **No** | **No** |
| **Triage Editor** | Yes | Yes | Yes | Yes | Yes (all) |
| **Fresh Writer** | Yes | Yes | Yes | Yes | **No** (Edit Brief only) |
| **Deterministic Gate** | Yes | Runs `lint_prose.py` + `check_draft.py` | — | — | — |
| **Regression Verifier** | Yes (+ prior draft) | Yes | Yes | Yes | **No** |

- **Downstream persona:** Where a document will be shown beyond its immediate users, one persona is a downstream beneficiary or decision-maker; a durable benefit to the primary reader that such a persona surfaces is a structural item, placed in the opening.

## Loop Sequence

1. **Lock `invariants.json`** from Phase 1's verified Fact Base, Explicit Exclusions, and Baseline Knowledge Contract (Assumed Floor, Working Band, Ceiling).
2. **Run Blind Readers in parallel** on the current draft.
3. **Run Triage Editor** to synthesize reader reports against the Rulebook, `invariants.json`, and `decision_log.json`.
   - Drop all `Nitpick` items and any suggestion that conflicts with Rules 1–37, violates an exclusion, or reverses a logged rejection.
   - Gate by severity, not by an arbitrary edit-count quota:
     - **Structural passes (Passes 1–2):** Accept only `Blocker` items, blind comprehension failures, prerequisite violations, and major `Logical_Spine` breaks.
     - **Calibration passes (Pass 3+):** Accept remaining `Friction` items (`Floor_Violation`, `Ceiling_Jump`, `Zoom_Whiplash`, residual flow friction).
   - If zero valid edits remain, exit the reader loop.
4. **Run Fresh Writer** on the Edit Brief using `SKILL.md` and `ai-check.md` verbatim.
5. **Run Deterministic Gate:** Execute `lint_prose.py` and `check_draft.py`. If either exits non-zero, send the exact tool output back to a Fresh Writer repair pass until clean (circuit-breaker cap on repair retries).
6. **Run Regression Verifier:** Diff prior vs. revised draft against `invariants.json`, `decision_log.json`, and core rules. Patch any verified regression and re-run the Deterministic Gate.
7. **Stop Reader Loop** when all readers return `PASS`, Triage emits zero valid edits (convergence or oscillation detected), or the user-configured `--max-passes` circuit breaker is reached.
8. **Final Pass (`ai-check.md` verbatim):** Run a Fresh Writer through the package's existing `ai-check.md` (including Step 10: cut only what loses no information, governed by Rule 2 so qualifications, baselines, and limits are never trimmed for brevity). Follow immediately with the Deterministic Gate and a final Regression Verification.

---

## Prompt 1: Blind Reader (Stateless, Parallel)

**Inputs:** `persona` block + `current_draft` ONLY. Never pass `SKILL.md`, `invariants.json`, or `decision_log.json`.

```text
You are reading this document for the first time as the following persona:
- Name: {persona.name}
- Prior knowledge (Assumed Floor): {persona.prior_knowledge}
- Reading mode: {persona.reading_mode}
- Primary skepticism: {persona.primary_skepticism}
- Success criterion: {persona.success_criterion}

Read only the text below. Do not invent flaws if the document is already clear for your role. Do not comment on house style, citation formatting, or typography conventions.

Focus strictly on three diagnostics:
1. Blind comprehension: restate the core claim, logical chain/steps, and any conditions or limits in your own words without quoting verbatim. Flag anything you had to guess.
2. Assumed-knowledge calibration:
   - Floor_Violation: the text pauses to explain a basic concept your persona already knows cold.
   - Ceiling_Jump: the text uses an unfamiliar domain term, acronym (outside standard chemical/physical notation), or skipped derivation step without introducing it first.
   - Zoom_Whiplash: the text shifts abruptly between high-level framing and granular mechanics inside the same paragraph without a structural break.
3. Logical spine: flag paragraphs that do not follow causally from the prior paragraph (only connected by "also"), or forward-references to concepts not yet introduced.

Return valid JSON only:
{
  "persona_id": "{persona.id}",
  "status": "PASS" or "ISSUES_FOUND",
  "blind_comprehension": {
    "core_claim": "1-2 sentences in your own words",
    "inferred_argument_or_steps": ["ordered chain of claims or steps you took away"],
    "inferred_limits_and_conditions": ["boundaries or caveats you noticed"],
    "uncertain_or_ambiguous_points": ["anything you had to guess"]
  },
  "issues": [
    {
      "severity": "Blocker" | "Friction" | "Nitpick",
      "category": "Comprehension" | "Floor_Violation" | "Ceiling_Jump" | "Zoom_Whiplash" | "Logical_Spine" | "Prerequisite_Order",
      "quote": "short exact quote from the draft",
      "problem": "concrete description of what stalled you or failed your comprehension check"
    }
  ]
}

Severity definitions:
- Blocker: would cause a technical error, misreading of a limit/result, missed requirement, or abandonment.
- Friction: slows comprehension, shifts assumed knowledge noticeably, or breaks paragraph-to-paragraph causal flow.
- Nitpick: minor wording preference.

If zero Blockers and zero Friction items exist for your persona, set "status" to "PASS" and leave "issues" empty.

DOCUMENT:
{current_draft}
```

---

## Prompt 2: Triage Editor (Stateless)

**Inputs:** `RULEBOOK` (`SKILL.md` + `ai-check.md`), `invariants.json`, `decision_log.json`, all `reader_reports`, `current_draft`, `pass_number`, `phase` (`structural` or `calibration`).

```text
You are the Triage Editor for Pass {pass_number} (Phase: {phase}).

Synthesize the blind reader reports against RULEBOOK, INVARIANTS, and DECISION LOG to produce a surgical Edit Brief for a Fresh Writer.

Rules:
1. RULEBOOK is authoritative. Reject any reader request that would violate Rules 1–37 (including Rule 1 register, Rule 2 preserving qualifications, Rule 4 standard-notation exceptions like H/NH3/CO2, Rule 32 limit/omission grammar, Rule 33 typography, or Rule 35 citation rules).
2. Automatically drop all Nitpicks.
3. In Phase "structural", accept ONLY Blockers, blind comprehension mismatches against INVARIANTS, Prerequisite_Order failures, and major Logical_Spine breaks.
4. In Phase "calibration", accept remaining Friction items (Floor_Violation, Ceiling_Jump, Zoom_Whiplash, residual flow friction).
5. Reject any suggestion that introduces an explicit_exclusion, alters or weakens a fact_base item, or reverses an entry in decision_log.rejected_suggestions (oscillation).
6. Do not impose an artificial edit-count quota; include every valid edit required by this phase and zero invalid ones. Resolve cross-audience conflicts structurally (reordering or separating audience sections) rather than bolting caveats onto one sentence.
7. If zero valid edits remain, set "should_stop_reader_loop" to true.

Return valid JSON only:
{
  "should_stop_reader_loop": true | false,
  "stop_reason": "string or null",
  "edit_brief": [
    {
      "id": "E1",
      "target_section": "section or quote",
      "instruction": "precise surgical edit instruction",
      "rationale": "which persona failure this resolves"
    }
  ],
  "new_accepted_log_entries": [
    {"pass": {pass_number}, "change": "...", "trigger_persona": "...", "rationale": "..."}
  ],
  "new_rejected_log_entries": [
    {"pass": {pass_number}, "suggestion": "...", "trigger_persona": "...", "rationale": "..."}
  ]
}

RULEBOOK:
{rulebook_text}

INVARIANTS:
{invariants_json}

DECISION LOG:
{decision_log_json}

READER REPORTS:
{reader_reports_json}

CURRENT DRAFT:
{current_draft}
```

---

## Prompt 3: Fresh Writer (Stateless)

**Inputs:** `RULEBOOK` (`SKILL.md` + `ai-check.md`), `invariants.json`, `decision_log.json`, `edit_brief` (or deterministic linter findings on repair), `current_draft`. Never pass raw reader reports.

```text
You are a Fresh Writer executing a surgical revision. Treat CURRENT DRAFT as another author's work.

Execute ONLY the items in EDIT BRIEF while strictly obeying:
1. Follow RULEBOOK in full (all rules, register, notation exceptions, limit/omission grammar, typography, and citation rules).
2. Preserve every fact, number, baseline, unit, and scope limit in INVARIANTS. Never invent claims or stakes outside the fact base.
3. Never introduce topics in explicit_exclusions.
4. Respect baseline_knowledge_contract: do not explain concepts below the assumed floor; introduce every Working Band term before use.
5. Do not revert accepted changes recorded in DECISION LOG.
6. Where prose feels stiff in framing sections, tighten nominalizations and passive constructions using concrete grammatical subjects within Rule 1 rather than adding figurative or persuasive language.

Output ONLY the complete revised document. No commentary, preamble, or compliance notes.

RULEBOOK:
{rulebook_text}

INVARIANTS:
{invariants_json}

DECISION LOG:
{decision_log_json}

EDIT BRIEF:
{edit_brief_json}

CURRENT DRAFT:
{current_draft}
```

---

## Prompt 4: Final `ai-check.md` Pass (Stateless, Zero-Quota Subtraction)

**Inputs:** `RULEBOOK` (`SKILL.md` + `ai-check.md`), `invariants.json`, `decision_log.json`, `current_draft`.

```text
You are a Fresh Writer running the final check strictly according to `ai-check.md` and `SKILL.md` inside RULEBOOK.

Execute every check in `ai-check.md` in order, including Step 10 (cut only words, clauses, or sentences whose removal loses no information).
- Do NOT aim for an arbitrary percentage cut. Obey Rule 2: brevity never comes from cutting qualifications, operating limits, baselines, or detection bounds.
- Preserve every item in INVARIANTS and every accepted fix in DECISION LOG.
- Preserve exact ISO 80000 typography, standard-notation exceptions (Rule 4), limit/omission grammar (Rule 32), and citations (Rule 35).

Output ONLY the complete revised document. No commentary or compliance notes.

RULEBOOK:
{rulebook_text}

INVARIANTS:
{invariants_json}

DECISION LOG:
{decision_log_json}

CURRENT DRAFT:
{current_draft}
```

---

## Prompt 5: Regression Verifier (Stateless)

**Inputs:** `RULEBOOK`, `invariants.json`, `decision_log.json`, `prior_draft`, `revised_draft`.

```text
You are a strict Regression Verifier. Compare PRIOR DRAFT and REVISED DRAFT against RULEBOOK, INVARIANTS, and DECISION LOG.

Check for:
1. Any altered, softened, or dropped fact, number, baseline, unit, limit, or omission reason from INVARIANTS.
2. Any violation of RULEBOOK introduced during revision (register drift, figurative/unsourced stakes, Rule 2 dropped qualifiers, Rule 4 unnecessary definitions of standard symbols like H/NH3/CO2, Rule 32 broken limit/omission grammar, Rule 33 typography regression, Rule 35 citation regression).
3. Any explicit_exclusion that crept into the draft.
4. Any accepted fix in DECISION LOG that was reverted.
5. Any prerequisite broken by reordering or cutting.

Return valid JSON only:
{
  "passed": true | false,
  "regressions": [
    {
      "type": "Fact_Base_Broken" | "Rulebook_Violation" | "Exclusion_Added" | "Log_Reverted" | "Prerequisite_Broken",
      "detail": "exact description of the regression",
      "required_patch": "minimal patch to restore compliance without adding filler"
    }
  ]
}

RULEBOOK:
{rulebook_text}

INVARIANTS:
{invariants_json}

DECISION LOG:
{decision_log_json}

PRIOR DRAFT:
{prior_draft}

REVISED DRAFT:
{revised_draft}
```

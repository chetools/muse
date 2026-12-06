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
  6. **An invocation gauge** that decides when the loop runs and when direct work is used instead, and a skeleton audit before the first full-draft loop.
  7. **A late Voice & Economy pass**, run separately after content passes close.
  8. **A fact-check escalation** (see Fact-Check Escalation below): a material factual question that the locked fact base cannot settle is held, researched online against primary sources, reported to the user, and only then corrected in the draft and the fact base — or, where the check is inconclusive and the claim is retained, marked as unresolved in the document itself and closed as retained-and-marked.
- **Addressing stiffness without breaking Rule 1:** If a framing section (Introduction, Discussion, Conclusion) reads as stiff, fix nominalization, passive voice, and bureaucratic openers using concrete grammatical subjects within Rule 1. Do not introduce figurative idioms, unsourced stakes, or persuasion; adopt first-person plural (`we`) or section-level register shifts only where explicitly supported by `evidence.md`.

## Invocation Gauge

Decide whether to run this loop before any drafting or spawning, and state the decision and its grounds in the covering message.

- **Run the loop** when at least two of these hold: (a) the document exceeds about 1,500 words or five sections and will undergo more than one revision round; (b) the audience contract spans a wide floor-to-ceiling range, so one text must serve readers far apart in prior knowledge; (c) the document is published, assigned, submitted, or sent externally, and a missed comprehension or rigor defect is costly to recall; (d) comprehension, rigor, logical flow, and voice can fail independently, so no single reader tests them all; (e) a single-pass check has already missed a defect in this document or one of its type.
- **Work directly**, with the core progression pass and the `ai-check.md` revision pass only, when any of these dominates: the document is under about 800 words with one audience and low stakes; the work is one dependent chain that cannot be briefed in independent pieces; the fact base is not yet locked, so critics would test a moving target; or coordination would cost more than the revision itself.
- **Escalate mid-work** from direct work to the loop when a single-pass check finds a Blocker, both progression-pass flag classes at once, or an inconsistency between sections.
- **Stop** under the stopping rule in the Loop Sequence. A fresh reader pair raising no Blocker and no Friction item satisfies it, provided no fact-check item is held unresolved; `until satisfied` does not.

## Scope, Necessity and Subtraction Gates (stated 2026-12-06, standing)

These gates govern what the loop may add. They exist because an audience panel, left ungated, asks for more detail wherever a reader can imagine a question, and triage that treats every such request as a defect produces text that teaches ordinary matters at the length its own subject deserves. Origin: the iterative review of an app's student guidance kept adding step-by-step tuition in ordinary computing — copying files, answering an operating system's replace prompt — because critics asked for it and no gate asked whether it belonged.

1. **Locked scope statement.** Before the first reader pass, the coordinator records, with the locked fact base, a scope statement in three parts: what the document is responsible for explaining; what the audience may be assumed to know, beyond the Baseline Knowledge Contract where the two differ; and what belongs to someone else — another document, the reader's operating system or tools, or ordinary practice the audience already has. The statement is part of `invariants.json` for the run. A finding whose remedy lies outside the scope statement is rejected at triage by default, and the rejection is logged against the scope statement, not against the reader who raised it.
2. **Necessity gate at triage.** Every finding is classified before it is accepted: (a) wrong or misleading as written; (b) missing and load-bearing — the document's own task or argument fails without it; or (c) detail beyond scope — correct, possibly useful, and not the document's to teach. Only classes (a) and (b) are fixed. A critic's request for more detail is not by itself evidence that the detail belongs; the Triage Editor names the load the detail would carry, or classifies the finding (c) and rejects it. Readers may raise class (c) material under the category `Out_Of_Scope_Detail` so that triage, not the reader, makes the call.
3. **Subtraction critic.** Alongside the audience panel in each pass, a Subtraction Critic (Prompt 8) reads the draft with a removal-only brief: what can be deleted without loss; what explains what the audience plainly knows; what narrates a step that the reader's operating system, controls, or instruments already carry. The Subtraction Critic proposes no additions. Its accepted findings are executed as deletions, and a deletion that removes a load-bearing claim is a regression under Prompt 6, not a fix.
4. **Task success as the stopping measure.** Where the document instructs a task, a finding is material only where the reader performing that task actually stopped, erred, or chose wrong — not where the reader imagines a hesitation might occur. Reader reports on a task document state the point of actual failure, or state that the task was completed. A pass in which no reader fails the task satisfies the stopping rule even if questions remain open; the remaining questions are logged and reported, not fixed by accretion.
5. **Accretion check each cycle.** The draft's word count at the start of the run and at the close of every pass is part of the regression record, recorded in `decision_log.json`. Growth between passes requires a named load-bearing reason, recorded with the count. An Edit Brief item whose fix adds text states what the fix removes, or why nothing in the affected passage can be removed. The Regression Verifier reports growth with no recorded reason, or growth whose recorded reason is a class (c) finding, as a regression of type `Accretion_Growth`.
6. **Whole-reading final pass.** Before delivery, one fresh reader reads the complete text in order, as its audience, and judges proportion alone: how much of the document is its own subject, and how much is tuition in ordinary matters the scope statement assigns elsewhere. A proportion finding is triaged under the necessity gate like any other; where it is accepted, the remedy is deletion or a whole-section rewrite from a claim inventory, never an appended qualification.

## Fact-Check Escalation (stated 2026-12-06, standing)

A reader can suspect a fact; a reader cannot settle one. When a factual question arises in the loop, it is not resolved by reader agreement, by the Triage Editor's judgement, or by rewriting around it. It is held, researched, reported, and then corrected, in that order.

**Trigger.** An item is held for fact-checking when all four hold: (a) the claim is factual and checkable — a value, a direction or ordering, a mechanism, a property, a date, an attribution, or a validity limit; (b) it is material — correcting it would change any stated value, direction, or account that a reader could rely on, in the passage itself, in a table, figure, or caption, or in any later passage, conclusion, or safety statement that uses it; materiality is judged on the draft as written, not on the final conclusion alone, and where materiality is in doubt the item is held; (c) the locked fact base and the project's own primary sources do not already settle it *at the state the draft states it*; and (d) at least one of: the draft contradicts itself on the claim; a `Domain_Rigor` Blocker asserts the claim is wrong or unsupported, where "unsupported" is grounded in a source the Triage Editor can point to as absent — from the fact base or from the draft's citations — and not in a reader's unfamiliarity alone; two sources or two readers disagree on it; a quantitative claim is stated at a state (temperature, pressure, composition, or basis) different from the state its source supports; the claim carries no source at all; or the Triage Editor's own check of the draft against the fact base, made at every triage whether or not a reader flagged the claim, finds the claim absent from the fact base. Style, calibration, and a reader's unfamiliarity alone never trigger a hold. A claim already verified in the fact base, with its source recorded, is not re-researched — unless that source supports it at a different state from the draft's, in which case the state mismatch overrides the exemption and the item is held.

**Hold.** The Triage Editor classifies the item `Held—Fact_Check`, records it in `decision_log.json` under `held_items` and in `fact_check_queue.json`, kept with the loop's records, and excludes it from the Edit Brief. The hold stops the writing, not only the held passage: while any held item is unresolved, no Fresh Writer pass, Voice & Economy pass, or Final Pass runs at all, on any part of the draft, because a verdict can change the fact base on which other edits rest. A loop with an unresolved held item has not converged: the stopping rule in the Loop Sequence cannot be met, and no delivery, publication, or report of readiness is made from that draft.

**Research.** The coordinator — never a Blind Reader, the Triage Editor, or the Fresh Writer — starts online research on each held item as soon as it is held, without waiting for the user to ask. Each held item is researched by its own clean-context sub-agent (Prompt 7), run in parallel where there are several, and a researcher receives the claim, its exact quote, and its state and conditions, and nothing else from the loop: not the draft, not the reader reports, not `invariants.json`, not `decision_log.json`, and not any other held item's verdict. A researcher settles its fact and returns its verdict record; a researcher never edits the draft, and its work neither enters nor alters the loop's context beyond that record. The writing waits for the verdict records: the loop resumes only when every held item of the pass has returned one. Sources are taken in this order: the publisher, standards-body, or agency record for the claim; a calculation from an equation of state or a first-principles derivation, computed at the claim's own state, for a quantitative claim; a peer-reviewed or textbook publisher source. A secondary source may locate a primary source but does not settle a claim, a search-result snippet settles nothing, and agreement between models or between secondary summaries is not verification. Every source consulted is recorded with the exact facts read in it; only those recorded facts may enter the correction. For a quantitative claim the verdict record names the property method or equation of state, the composition basis, and the reference state used, and states the agreement between the publisher record and the calculation; where the two disagree beyond rounding, the verdict is inconclusive, not a choice between them.

**Report.** Before the correction is applied, the held items are pointed out to the user in the covering message, one entry per item: the claim as the draft states it, why it was suspected, the research verdict (confirmed, corrected, or inconclusive), the source or calculation the verdict rests on, the corrected statement where the verdict is corrected, and every other passage that uses the claim. Reporting is part of the run, not a separate request for the research to be done.

**Implement.** The coordinator applies the correction; no other role does. After the report, the correction is applied in the same run, unless the user has directed that differences be shown before anything is applied, in which case application waits on the user's approval and the held item stays open. Before correcting, the coordinator searches the full text — every panel and file of the document — for every occurrence of the claim, including a rounded form, a unit-converted form, a table entry or figure caption carrying it, and any passage, number, or conclusion derived from it; that search, not the Triage Editor's `used_elsewhere` list alone, fixes the occurrence list. Application is complete only when all of these are done: the fact base in `invariants.json` is updated (the corrected fact, its status, and its source); every occurrence on that list is corrected to the same value, direction, and wording basis, and every derived passage is recomputed or restated from the corrected fact; any citation the correction needs is added or fixed under Rule 35; the held item is closed in `decision_log.json` under one of the closed statuses — `closed-corrected`, with its verdict, its source, and its corrected statement; `retained-and-marked`, under Unresolved concerns in the document below; or `cut` — any other status, or a missing verdict, leaves the item unresolved; and the Regression Verifier re-checks every occurrence, not only the passage that raised the hold (for a retained item, that every retained occurrence carries its mark). Non-held edits accepted in the same pass as a hold are deferred, not applied and not logged as accepted, until the loop resumes. A verdict of inconclusive does not leave the claim standing: where the verified scope is empty, the claim is cut or held for the user's decision; where a scope is verified, a claim the document's argument needs is held for the user's decision, and any other claim is cut or restated within the verified scope — and the covering message says which. Where a claim is retained after an inconclusive verdict, on either ground the next paragraph names, it is retained only as marked there.

**Unresolved concerns in the document (stated 2026-12-06, standing).** A factual check that cannot resolve a concern does not end with the covering message. Where a claim is retained in the delivered document after an inconclusive verdict — by the user's decision, or because the claim is itself part of the record the document reports, as where a reported value's basis, source, or uncertainty is the point that could not be settled — the document points the unresolved concern out in its own text, at the point of the claim: what could not be verified — the claim or value itself named in the mark — what check was attempted, named as in the verdict record (the record consulted, or the calculation run, with its identifier), and that the concern remains unresolved. Where the claim is load-bearing in a later passage or in the closing, that passage or the closing carries the mark as well; a mark confined to a work-remaining or limitations list does not discharge a claim stated without one in the body or the closing. A retained claim whose unresolved concern the document does not mark is a defect of the same standing as an uncorrected error, and the Regression Verifier checks for the mark at every retained occurrence. Before an item is closed as retained-and-marked, the coordinator repeats the Implement occurrence search for the retained claim; the log entry records every occurrence found, the ground of retention (the user's decision, or that the claim is part of the record the document reports — a record-ground retention is reported to the user in the covering message on the same footing as a corrected item), and, for each occurrence, its mark's location and exact text (`mark_location`, `mark_quote`). No later pass — Fresh Writer, Voice & Economy, or Final — edits, softens, shortens, moves, or removes a mark; a mark is a qualification under Rule 2. Before delivery, on the loop and work-directly paths alike, a Regression Verifier pass (Prompt 6) runs on the delivered draft for every item closed as retained-and-marked in that document's log. A retained-and-marked closure closes the item for the stopping rule and the delivery bar: the item is not unresolved once its marks stand in the delivered text and are recorded; what remains open is the concern, which the document itself carries. It is not closed as resolved.

## Standard Roster

A loop run uses, as the document requires: a Target-Floor Reader; a Working-Band Reader; a Skeptical Domain Peer, whose skepticism is rigor — hand-waving, an unstated boundary condition, a simplification that misleads, a missing validity limit, or a factual gap; and, where the document will be shown beyond its immediate users, the downstream persona of the Authority Boundary. A Subtraction Critic (Prompt 8) runs alongside the panel in every pass, under the Scope, Necessity and Subtraction Gates; it is a member of the panel for spawning purposes and is not a reader persona. The Voice & Economy Critic is not a member of this roster: that critic runs separately and late, under step 8 of the Loop Sequence, after structural and calibration edits have closed.

## Information Boundaries

| Role | Sees Draft | Sees Rulebook (`SKILL.md`, `ai-check.md`) | Sees `invariants.json` | Sees `decision_log.json` | Sees Reader Reports |
| --- | --- | --- | --- | --- | --- |
| **Blind Readers (Parallel)** | Yes | **No** | **No** | **No** | **No** |
| **Voice & Economy Critic (Late, Separate)** | Yes | **No** | **No** | **No** | **No** |
| **Triage Editor** | Yes | Yes | Yes | Yes | Yes (all) |
| **Fresh Writer** | Yes | Yes | Yes | Yes | **No** (Edit Brief only) |
| **Deterministic Gate** | Yes | Runs `lint_prose.py` + `check_draft.py` | — | — | — |
| **Regression Verifier** | Yes (+ prior draft) | Yes | Yes | Yes | **No** |

- **Downstream persona:** Where a document will be shown beyond its immediate users, one persona is a downstream beneficiary or decision-maker; a durable benefit to the primary reader that such a persona surfaces is a structural item, placed in the opening.

## Loop Sequence

The gauge decision above and steps 0 and 1 are performed before `tools/run_loop.py` is invoked. The runner implements steps 2 to 9.

0. **Lock `invariants.json`** from the verified Fact Base, Explicit Exclusions, and Baseline Knowledge Contract (Assumed Floor, Working Band, Ceiling) assembled during drafting. The lock includes the scope statement of the Scope, Necessity and Subtraction Gates — what the document explains, what the audience may be assumed to know, and what belongs to someone else — and the draft's word count at the start of the run, recorded in `decision_log.json` as the first entry of the accretion record.
1. **Audit the skeleton first.** Run one logical-spine pass on the outline alone — headings and the argument chain, with no prose — through a Blind Reader and the Triage Editor. Fix a missing premise, a reversed order, or an uneven jump in detail at this stage, and lock the outline before a full draft is looped. For a document that already exists in prose and enters the loop after earlier revision rounds, the skeleton audit is run on a claim inventory of the existing text (structure.md S11, step 2) as well as on its outline: a claim with two homes in the existing text is a skeleton defect, fixed by assigning its home in the locked outline before any prose pass, so that reader passes test the unified structure and not the accreted one. A document whose outline was fixed by the drafting procedure that produced it may enter at step 2.
2. **Run Blind Readers in parallel** on the current draft, with the Subtraction Critic (Prompt 8) spawned alongside them on the same draft.
3. **Run Triage Editor** to synthesize reader reports against the Rulebook, `invariants.json`, and `decision_log.json`. Every finding passes the necessity gate of the Scope, Necessity and Subtraction Gates before the severity gates below are applied: a finding classified as detail beyond scope is rejected and logged, whatever its severity, and a Subtraction Critic finding is briefed as a deletion, never as an addition.
   - Drop all `Nitpick` items and any suggestion that conflicts with Rules 1–38, violates an exclusion, or reverses a logged rejection.
   - Gate by severity, not by an arbitrary edit-count quota:
     - **Structural passes (Passes 1–2):** Accept only `Blocker` items, blind comprehension failures, prerequisite violations, and major `Logical_Spine` breaks.
     - **Calibration passes (Pass 3+):** Accept remaining `Friction` items (`Floor_Violation`, `Ceiling_Jump`, `Zoom_Whiplash`, `Cognitive_Load`, `Epistemic_Precision`, `Duplicate_Home`, `Double_Introduction`, `Detached_Qualification`, `Provenance_First`, `Heading_Fragment_Opening`, `Patch_Seam`, residual flow friction). `Domain_Rigor` Blockers are accepted in every phase, on the same footing as blind comprehension failures.
     - **Voice phase (step 8 only):** Accept only `Voice` and `Economy` Blockers and Friction items from the Voice & Economy Critic; reject any content, logic, calibration, or rigor suggestion, those passes having closed.
   - Classify any item meeting the Fact-Check Escalation trigger as `Held—Fact_Check`: record it under `held_items`, exclude it from the Edit Brief, and start its research at once, by a clean-context researcher sub-agent per item. If any item is held, steps 4–9 do not run in this pass: the writing waits until every verdict has returned, been reported, and been entered in the fact base, and the loop then resumes at step 2. A held item is neither an accepted edit nor a rejected suggestion, and it is never dropped as a Nitpick.
   - If zero valid edits remain, exit the reader loop.
4. **Run Fresh Writer** on the Edit Brief using `SKILL.md` and `ai-check.md` verbatim.
5. **Run Deterministic Gate:** Execute `lint_prose.py` and `check_draft.py`. If either exits non-zero, send the exact tool output back to a Fresh Writer repair pass until clean (circuit-breaker cap on repair retries).
6. **Run Regression Verifier:** Diff prior vs. revised draft against `invariants.json`, `decision_log.json`, and core rules. Patch any verified regression, re-run the Deterministic Gate, and re-run the Regression Verifier on the patched draft; a patch the verifier has not re-checked does not ship.
7. **Stop Reader Loop** when all readers return `PASS`, when a fresh reader pair run after the last revision raises no Blocker and no Friction item, when Triage emits zero valid edits (convergence or oscillation detected), or when the user-configured `--max-passes` circuit breaker is reached. For a document that instructs a task, the task-success measure of the Scope, Necessity and Subtraction Gates also stops the loop: a pass in which no reader stopped, erred, or chose wrong while performing the task satisfies this step even if questions remain, and those questions are logged and reported rather than fixed. At the close of every pass the draft's word count is recorded in `decision_log.json`; growth since the previous pass carries its named load-bearing reason there, or the pass does not close. No stop condition is met while a `held_items` entry is unresolved: the loop pauses on the held item, its research, report, and correction run under Fact-Check Escalation, and the loop then resumes at step 2 on the corrected draft.
8. **Voice & Economy Pass (separate, late):** After the reader loop stops, run the Voice & Economy Critic (Prompt 4) on the revised draft alone. That critic flags synthetic prose habits and wasted words only; its findings go through the Triage Editor in the `voice` phase, under the same rules as reader reports, and any accepted finding is executed by a Fresh Writer. A content pass run after this step, other than the Final Pass of step 9, returns the draft to this step; the Final Pass is exempt, because `ai-check.md` carries its own AI-pattern scan and the Final Pass is the last pass.
9. **Final Pass (`ai-check.md` verbatim):** Run a Fresh Writer through the package's existing `ai-check.md` (including Step 10: cut only what loses no information, governed by Rule 2 so qualifications, baselines, and limits are never trimmed for brevity). Follow immediately with the Deterministic Gate and a final Regression Verification. Before this step runs, the whole-reading final pass of the Scope, Necessity and Subtraction Gates is run: one fresh reader reads the complete text in order and judges proportion — the document's own subject against tuition in ordinary matters — and any accepted proportion finding is executed before the Final Pass, so that the Final Pass runs on the proportioned text.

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
4. Domain rigor (the Skeptical Domain Peer's primary diagnostic; any reader may raise it): flag hand-waving, an unstated boundary condition, a simplification that becomes technically misleading, a missing validity limit, or a factual gap.
5. Cognitive-load pacing: flag a dense stretch of abstraction that runs on with no concrete anchor — a number, a short worked example, a figure, or a limiting case — by which the reader can verify understanding before the next rise in detail.
6. Epistemic precision: flag a passage that presents an established principle, an approximation, a rule of thumb, and an open question at the same certainty, or that states a model or claim without stating where it stops holding.
7. Accretion: flag a passage that reads as pieces joined rather than one account, under these categories:
   - Duplicate_Home: the same claim, definition, limit, or scope statement is stated in full more than once, in the same or different words.
   - Double_Introduction: a subject, system, or document is introduced — named, defined, and framed — more than once, as if for the first time each time.
   - Detached_Qualification: a qualification stands in a different passage from the claim it bounds, or the same qualification is stated twice, or a claim's limit is given only in a later passage (a closing, a limits list) and not at the claim.
   - Provenance_First: how the subject was produced, developed, or versioned is narrated before, or at greater length than, what it is and how it operates now.
   - Heading_Fragment_Opening: a paragraph opens with a label or noun phrase standing as a sentence, announcing its topic instead of stating a claim.
   - Patch_Seam: two joined blocks differ in register, reference form, naming, or level of detail for no content reason, or a passage's order follows the order in which its parts were written rather than the order in which a reader needs them.
   Judge these against the whole document, not the passage alone: a Duplicate_Home finding names both homes.
8. Scope and task performance:
   - Out_Of_Scope_Detail: the text teaches, or you find yourself wanting it to teach, a matter that is ordinary practice for your persona or that belongs to your tools rather than to this document's subject. Report it as this category and let triage decide; do not frame it as a comprehension failure.
   - Where the document instructs a task, perform the task as you read. Report the point where you actually stopped, erred, or chose wrong, or state in your comprehension record that you completed the task. An imagined hesitation — a place where a reader might pause — is not a finding.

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
      "category": "Comprehension" | "Floor_Violation" | "Ceiling_Jump" | "Zoom_Whiplash" | "Logical_Spine" | "Prerequisite_Order" | "Domain_Rigor" | "Cognitive_Load" | "Epistemic_Precision" | "Duplicate_Home" | "Double_Introduction" | "Detached_Qualification" | "Provenance_First" | "Heading_Fragment_Opening" | "Patch_Seam" | "Out_Of_Scope_Detail",
      "quote": "short exact quote from the draft",
      "problem": "concrete description of what stalled you or failed your comprehension check"
    }
  ]
}

Severity definitions:
- Blocker: would cause a technical error, misreading of a limit/result, missed requirement, or abandonment.
- Friction: slows comprehension, shifts assumed knowledge noticeably, or breaks paragraph-to-paragraph causal flow.
- Nitpick: minor wording preference.

A Duplicate_Home or Detached_Qualification finding in front matter is at least Friction, and is a Blocker where the two statements differ in a qualifier, a number, or a scope a reader could act on. A Provenance_First finding is a Blocker where the operation of the subject is not stated in the opening at all.

If zero Blockers and zero Friction items exist for your persona, set "status" to "PASS" and leave "issues" empty.

DOCUMENT:
{current_draft}
```

---

## Prompt 2: Triage Editor (Stateless)

**Inputs:** `RULEBOOK` (`SKILL.md` + `ai-check.md`), `invariants.json`, `decision_log.json`, all `reader_reports`, `current_draft`, `pass_number`, `phase` (`structural`, `calibration`, or `voice`).

```text
You are the Triage Editor for Pass {pass_number} (Phase: {phase}).

Synthesize the blind reader reports against RULEBOOK, INVARIANTS, and DECISION LOG to produce an Edit Brief for a Fresh Writer.

Rules:
1. RULEBOOK is authoritative. Reject any reader request that would violate Rules 1–38 (including Rule 1 register, Rule 2 preserving qualifications, Rule 4 standard-notation exceptions like H/NH3/CO2, Rule 32 limit/omission grammar, Rule 33 typography, or Rule 35 citation rules).
2. Automatically drop all Nitpicks.
3. In Phase "structural", accept ONLY Blockers, blind comprehension mismatches against INVARIANTS, Prerequisite_Order failures, and major Logical_Spine breaks.
4. In Phase "calibration", accept remaining Friction items (Floor_Violation, Ceiling_Jump, Zoom_Whiplash, Cognitive_Load, Epistemic_Precision, Duplicate_Home, Double_Introduction, Detached_Qualification, Provenance_First, Heading_Fragment_Opening, Patch_Seam, residual flow friction). Accept Domain_Rigor Blockers in every phase.
5. Reject any suggestion that introduces an explicit_exclusion, alters or weakens a fact_base item, or reverses an entry in decision_log.rejected_suggestions (oscillation).
6. Do not impose an artificial edit-count quota; include every valid edit required by this phase and zero invalid ones. Resolve cross-audience conflicts structurally (reordering or separating audience sections) rather than bolting caveats onto one sentence.
7. Accretion findings (Duplicate_Home, Double_Introduction, Detached_Qualification, Provenance_First, Heading_Fragment_Opening, Patch_Seam) are never classified as Nitpicks: rule 2's automatic Nitpick drop does not apply to a finding in these categories, and this rule is evaluated before rule 2. They are never resolved by an Edit Brief item that appends text. Where two or more accretion findings fall in one section, or one Duplicate_Home or Detached_Qualification finding spans front matter and body, the Edit Brief item for that section is a whole-section rewrite from a claim inventory (structure.md S11), naming the section and the inventory operation, not a list of sentence edits. A single Heading_Fragment_Opening or Patch_Seam finding in one paragraph may be briefed as a whole-paragraph rewrite under the Fresh Writer's existing rule 7.
8. In Phase "voice", accept ONLY Voice and Economy Blockers and Friction items from the Voice & Economy Critic; reject any content, logic, calibration, or rigor suggestion, those passes having closed. Rule 10 is the single exception to this rule: a factual item surfacing in the voice phase is classified as held, not rejected and not accepted as an edit.
9. If zero valid edits remain, set "should_stop_reader_loop" to true.
10. Classify an item as held, in "held_items", not in the Edit Brief, when it meets the Fact-Check Escalation trigger: a material, checkable claim that the fact base and the project's own primary sources do not settle at the state the draft states it, raised by an internal contradiction, a Domain_Rigor Blocker, a disagreement between sources or readers, a claim stated at a state its source does not support, a claim with no source, or your own check of the draft against the fact base. Rule 10 is evaluated before rule 2's Nitpick drop and before the phase gates of rules 3, 4, and 8: a factual suspicion is classified first, whatever severity a reader gave it. A held item keeps "should_stop_reader_loop" false in substance: the loop pauses on it for research, report, and correction before any stop, and non-held edits from the same pass are deferred, not logged as accepted.
11. Necessity gate (evaluated after rule 10 and before the phase gates of rules 3, 4, and 8): classify every remaining item as (a) wrong or misleading as written, (b) missing and load-bearing — the document's task or argument fails without it — or (c) detail beyond the locked scope statement in INVARIANTS. Accept only classes (a) and (b). Class (c) items, including every Out_Of_Scope_Detail finding and every reader request whose only ground is that more detail could be given, are rejected and logged against the scope statement. For a document that instructs a task, an item is class (b) only where a reader actually stopped, erred, or chose wrong performing the task; imagined hesitation is class (c). A Subtraction Critic finding is accepted as a deletion only: it enters the Edit Brief as a removal, never as an addition. An Edit Brief item that adds text states what it removes, or why nothing in the affected passage can be removed, and names the load-bearing reason for the growth; that reason is recorded in the log entry for the accretion record.

Return valid JSON only:
{
  "should_stop_reader_loop": true | false,
  "stop_reason": "string or null",
  "edit_brief": [
    {
      "id": "E1",
      "target_section": "section or quote",
      "instruction": "precise edit instruction; where structure or clarity in a paragraph is at issue, name the paragraph to be rewritten cleanly, not a sentence to be patched",
      "rationale": "which persona failure this resolves"
    }
  ],
  "new_accepted_log_entries": [
    {"pass": {pass_number}, "change": "...", "trigger_persona": "...", "rationale": "..."}
  ],
  "new_rejected_log_entries": [
    {"pass": {pass_number}, "suggestion": "...", "trigger_persona": "...", "rationale": "..."}
  ],
  "held_items": [
    {"claim": "...", "quote": "short exact quote from the draft", "draft_state": "the state and conditions at which the draft states the claim", "source_state": "the state the recorded source supports, or null if no source is recorded", "trigger": "contradiction | domain_rigor_blocker | disagreement | state_mismatch | no_source | absent_from_fact_base", "used_elsewhere": ["section or panel that also uses the claim"], "status": "held", "verdict": null, "source": null, "corrected_statement": null, "retention_ground": null, "mark_location": null, "mark_quote": null}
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
You are a Fresh Writer executing a revision. Treat CURRENT DRAFT as another author's work.

Execute ONLY the items in EDIT BRIEF while strictly obeying:
1. Follow RULEBOOK in full (all rules, register, notation exceptions, limit/omission grammar, typography, and citation rules).
2. Preserve every fact, number, baseline, unit, and scope limit in INVARIANTS. Never invent claims or stakes outside the fact base.
3. Never introduce topics in explicit_exclusions.
4. Respect baseline_knowledge_contract: do not explain concepts below the assumed floor; introduce every Working Band term before use.
5. Do not revert accepted changes recorded in DECISION LOG.
6. Where prose feels stiff in framing sections, tighten nominalizations and passive constructions using concrete grammatical subjects within Rule 1 rather than adding figurative or persuasive language.
7. Where an Edit Brief item touches the structure or clarity of a paragraph, rewrite that whole paragraph cleanly from the brief. Do not splice isolated sentence patches into an existing paragraph.
8. Where an Edit Brief item directs a whole-section rewrite for accretion, do not edit the section's existing prose at all. Build the claim inventory the brief names (every claim in the section, with every qualifier stated for it anywhere in the document), assign each claim the one home the brief or the inventory order fixes, outline the section from the inventory, and write the section new from the outline under the RULEBOOK. Reuse an existing sentence only where it already states its claim at its assigned home with all its qualifiers. A claim not in the inventory is not written; a claim in the inventory is written once. The protections of rule 9 (the held-passage protection) apply inside a rewritten section exactly as outside it: a held passage is carried into its home verbatim, and a retained-and-marked mark is carried verbatim, at the claim's home.
9. Never edit, soften, or delete a passage whose claim stands in DECISION LOG under held_items with status "held". A paragraph containing such a passage is not rewritten under rule 7 while the hold is open. The same protection covers a mark of an unresolved concern for an item closed as "retained-and-marked": never edit, soften, shorten, move, or delete the mark in any pass.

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

## Prompt 4: Voice & Economy Critic (Stateless, Late)

**Inputs:** `current_draft` ONLY, after the reader loop has stopped. Never run in parallel with the Blind Readers, and never before structural and calibration edits have closed.

```text
You are the Voice & Economy Critic, reading this document for the first time, after its content has settled.

Flag only:
1. Synthetic prose habits: uniform sentence lengths across a passage, throat-clearing openings, hedged non-commitments, generic intensifiers, and predictable three-part parallelisms.
2. Wasted words: a paragraph, sentence, or clause whose removal loses no information, redundant framing, and signposting that announces the text's own moves.
3. Rhythm breaks left by earlier patching: a sentence whose form or register differs from the paragraph around it for no content reason.
4. Joined-block seams: a place where two blocks written at different times meet — a change of register, reference form, or naming with no content reason, or a claim restated at the join. Report the seam with category "Economy". Do not propose a repair, and at triage do not execute one in this phase: a seam item is carried to the next content pass as a Patch_Seam finding under Prompt 2 rule 7 (Prompt 2, rule 7). The repair for a seam is a rewrite of the joined passage, briefed in a content phase, not in this one.

Do not flag content, logic, calibration, or rigor, except that a restated claim at a seam is flagged under item 4 as a seam, without judging the claim itself; those passes have closed for every other purpose. Do not flag a mark of an unresolved concern for an item closed as retained-and-marked: a mark is a qualification under Rule 2, not wasted words or a hedged non-commitment. Do not rewrite the text. Return valid JSON only, in this form: {"issues": [{"severity": "Blocker" | "Friction", "category": "Voice" | "Economy", "quote": "short exact quote", "problem": "concrete description of the habit or waste"}]}. Severity is Blocker only where a habit cluster makes a passage read as boilerplate, otherwise Friction.

DOCUMENT:
{current_draft}
```

---

## Prompt 5: Final `ai-check.md` Pass (Stateless, Zero-Quota Subtraction)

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

## Prompt 6: Regression Verifier (Stateless)

**Inputs:** `RULEBOOK`, `invariants.json`, `decision_log.json`, `prior_draft`, `revised_draft`.

```text
You are a strict Regression Verifier. Compare PRIOR DRAFT and REVISED DRAFT against RULEBOOK, INVARIANTS, and DECISION LOG.

Check for:
1. Any altered, softened, or dropped fact, number, baseline, unit, limit, or omission reason from INVARIANTS.
2. Any violation of RULEBOOK introduced during revision (register drift, figurative/unsourced stakes, Rule 2 dropped qualifiers, Rule 4 unnecessary definitions of standard symbols like H/NH3/CO2, Rule 32 broken limit/omission grammar, Rule 33 typography regression, Rule 35 citation regression).
3. Any explicit_exclusion that crept into the draft.
4. Any accepted fix in DECISION LOG that was reverted.
5. Any prerequisite broken by reordering or cutting.
6. For every held item closed in DECISION LOG with a corrected statement: any remaining occurrence of the superseded claim in REVISED DRAFT — in its original, rounded, unit-converted, paraphrased, or derived form, including a table entry, a figure caption, or a conclusion computed from it — that does not match the corrected statement.
7. For every held item closed in DECISION LOG as retained-and-marked (verdict inconclusive, claim retained): any retained occurrence of the claim in REVISED DRAFT — in its original, rounded, unit-converted, paraphrased, or derived form, including a table entry, a figure caption, or a conclusion computed from it — that does not carry, at its point of statement, the document's own mark of the unresolved concern: what could not be verified (the claim or value named), what check was attempted (named as in the verdict record, with its identifier), and that the concern remains unresolved. The recorded mark_quote must appear verbatim in REVISED DRAFT at the recorded mark_location; its absence is an Unmarked_Retained_Claim. Where the document spans several files or panels, REVISED DRAFT is every file or panel that carries the claim or its mark. Report each unmarked occurrence as type "Unmarked_Retained_Claim"; the patch for one adds or moves the mark only and never deletes or rewords the retained claim.
8. Claim homes and claim survival, wherever the revision rewrote a passage (and, for any passage the Edit Brief identified as accreted, whether or not it was rewritten): (a) every claim in the PRIOR DRAFT's passage stands in the REVISED DRAFT — a claim absent from the revision, or present only with a qualifier, number, condition, or limit dropped, is a regression of type "Claim_Lost_In_Rewrite"; the comparison is against the prior draft's claims, not only against INVARIANTS, because structural, scope, and framing claims are claims and are not all in INVARIANTS; (b) no claim stands in full in two passages of the REVISED DRAFT, or twice in one passage — each claim has exactly one home, stated once, and a second full statement, in the same or different words, in another passage or in the same one, is a regression of type "Duplicate_Claim_Home", naming both homes (or the one passage, where both statements stand in it); a restatement that adds scope, a condition, or a limit (Rule 15) is not a second home, and a reference by name is not a statement; (c) every qualification in the REVISED DRAFT stands in the same passage as the claim it bounds, unless the claim's home itself carries the qualification by reference to a named standard or section.
9. Accretion growth: compare the word counts of PRIOR DRAFT and REVISED DRAFT against the accretion record in DECISION LOG. Growth is a regression of type "Accretion_Growth" where DECISION LOG records no load-bearing reason for it, or where the recorded reason rests on a finding the necessity gate classified as detail beyond scope. A deletion executed from the Subtraction Critic that removes a load-bearing claim is reported under check 8(a) as "Claim_Lost_In_Rewrite", not excused as economy.

Return valid JSON only:
{
  "passed": true | false,
  "regressions": [
    {
      "type": "Fact_Base_Broken" | "Rulebook_Violation" | "Exclusion_Added" | "Log_Reverted" | "Prerequisite_Broken" | "Uncorrected_Occurrence" | "Unmarked_Retained_Claim" | "Claim_Lost_In_Rewrite" | "Duplicate_Claim_Home" | "Accretion_Growth",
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

---

## Prompt 7: Fact-Check Researcher (Stateless, Clean Context)

**Inputs:** one held item only — its claim, exact quote, the state at which the draft states it, and the state its recorded source supports (or the record that no source is recorded). Never pass the draft as a whole, the reader reports, `invariants.json`, or `decision_log.json`. The researcher settles the fact; the researcher does not edit the draft.

```text
You are a Fact-Check Researcher settling one held claim from online primary sources.

CLAIM:
{claim}

AS STATED (exact quote):
{quote}

STATE AT WHICH THE DRAFT STATES THE CLAIM:
{draft_state}

STATE THE RECORDED SOURCE SUPPORTS (or "no source recorded"):
{source_state}

Work:
1. Find the publisher, standards-body, or agency record for this claim and read it. For a quantitative claim, also compute the value from an equation of state or a first-principles derivation at the draft's stated state above — never carry a value from a different state, and check the draft's state against the source's state before computing.
2. Record every source you actually read, with the exact facts read in it. A search-result snippet is not a source read. A secondary summary may be recorded as the route to a primary source, never as the settling source. For a calculation, record the property method or equation of state, the composition basis, and the reference state, and the agreement between the record and the calculation; a disagreement beyond rounding makes the verdict inconclusive.
3. Give one verdict: "confirmed" (the claim as stated is correct at its state), "corrected" (state the correct value, direction, or account, at the same state), or "inconclusive" (state exactly what the sources did and did not settle, and the scope that is verified — which may be empty).

Return valid JSON only:
{
  "claim": "...",
  "verdict": "confirmed" | "corrected" | "inconclusive",
  "corrected_statement": "the claim as it should stand, or null",
  "sources": [
    {"source": "publisher, standard, agency, or calculation, with its identifier (DOI, standard number, or full calculation inputs)", "facts_read": ["exact fact read or computed, with its state"]}
  ],
  "verified_scope": "the state, range, or conditions within which the verdict holds"
}
```

---

## Prompt 8: Subtraction Critic (Stateless, Removal-Only)

**Inputs:** `current_draft` and the locked scope statement ONLY. Spawned alongside the Blind Readers in every pass, by the coordinator; the runner does not spawn this critic, as it does not spawn the Fact-Check Researcher of Prompt 7. Never pass reader reports, `invariants.json` beyond the scope statement, or `decision_log.json`.

```text
You are the Subtraction Critic, reading this document for the first time with a removal-only brief. You propose deletions and nothing else: no additions, no replacements that lengthen the text, no requests for more detail.

SCOPE STATEMENT (what this document is responsible for explaining; what its audience may be assumed to know; what belongs to someone else):
{scope_statement}

Flag only:
1. A passage, sentence, or clause whose removal loses nothing the document's task or argument needs.
2. A passage that explains what the audience, under the scope statement, plainly knows already.
3. A passage that narrates a step the reader's operating system, controls, or instruments already carry — a prompt the system shows, a default the tool applies — where the document's own subject does not turn on that step.
4. A passage whose subject the scope statement assigns to someone else.

For each item, quote the passage and state in one sentence what, if anything, a reader would lose by its removal; where the honest answer is nothing, say so. Do not judge accuracy, logic, or register, and do not flag a qualification, a limit, or a mark of an unresolved concern: those are never deletions under this brief. Return valid JSON only, in this form: {"issues": [{"severity": "Blocker" | "Friction", "category": "Subtraction", "quote": "short exact quote", "problem": "what the passage costs and what its removal loses"}]}. Severity is Blocker only where the passage teaches another subject at a length rivalling the document's own, otherwise Friction.

DOCUMENT:
{current_draft}
```

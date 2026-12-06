#!/usr/bin/env python3
"""
Stateless multi-perspective wrapper around an existing technical-writing package.
Reads SKILL.md / ai-check.md verbatim and gates every edit through lint_prose.py
and check_draft.py (or any custom shell commands). Zero third-party dependencies.

Example:
  export LLM_API_KEY="your-key"
  export LLM_BASE_URL="https://openrouter.ai/api/v1"   # optional
  export LLM_MODEL="anthropic/claude-sonnet-4"         # optional

Run from the package root (the directory holding SKILL.md):

  python3 tools/run_loop.py \
    --draft draft.md \
    --invariants invariants.example.json \
    --rule-files SKILL.md references/ai-check.md \
    --check-cmds "python3 tools/lint_prose.py {draft} --strict" "python3 tools/check_draft.py {draft}" \
    --out-dir ./loop_out

Check-command notes (verified against the package tools):
  lint_prose.py exits 0 unless --strict is given, so --strict is required for
  it to gate. check_draft.py exits 0 always (2 on a usage error), so
  run_deterministic_checks below also treats its printed flag lines as a
  gate failure (excluding its "not-applicable" notices, which report a
  check not run and are counted in its summary but are not flags).

Fact-check holds: when Triage classifies an item Held—Fact_Check
(iterative-loop.md, Fact-Check Escalation), the runner writes
fact_check_queue.json and decision_log.json and exits with code 3.
The runner cannot research online; the coordinator researches the
held items against primary sources, reports them to the user,
corrects the fact base and every occurrence, and re-runs the loop.
A claim retained after an inconclusive verdict is closed in the log
as retained-and-marked: the delivered document itself must point out
the unresolved concern at the point of the claim, and the Regression
Verifier checks for that mark (check 7).
"""

import argparse
import concurrent.futures
import json
import os
import re
import shlex
import subprocess
import sys
import urllib.error
import urllib.request
from pathlib import Path
from typing import Any, Dict, List, Tuple

# The whole set of statuses that closes a held fact-check item. Any other
# status, or a missing verdict, leaves the item unresolved and the loop
# paused (exit 3). See iterative-loop.md, Fact-Check Escalation.
CLOSED_STATUSES = ("closed-corrected", "retained-and-marked", "cut")


def call_llm(
    prompt: str,
    model: str,
    api_key: str,
    base_url: str,
    temperature: float = 0.2,
    expect_json: bool = False,
) -> str:
    url = base_url.rstrip("/") + "/chat/completions"
    payload: Dict[str, Any] = {
        "model": model,
        "temperature": temperature,
        "messages": [{"role": "user", "content": prompt}],
    }
    if expect_json:
        payload["response_format"] = {"type": "json_object"}

    req = urllib.request.Request(
        url,
        data=json.dumps(payload).encode("utf-8"),
        headers={
            "Content-Type": "application/json",
            "Authorization": f"Bearer {api_key}",
        },
        method="POST",
    )
    try:
        with urllib.request.urlopen(req, timeout=180) as resp:
            body = json.loads(resp.read().decode("utf-8"))
            return body["choices"][0]["message"]["content"].strip()
    except urllib.error.HTTPError as exc:
        err_text = exc.read().decode("utf-8", errors="replace")
        raise RuntimeError(f"API error {exc.code}: {err_text}") from exc


def parse_json(raw: str) -> Dict[str, Any]:
    text = raw.strip()
    if text.startswith("```"):
        lines = text.splitlines()
        if lines[0].startswith("```"):
            lines = lines[1:]
        if lines and lines[-1].strip() == "```":
            lines = lines[:-1]
        text = "\n".join(lines).strip()
    return json.loads(text)


def load_rulebook(paths: List[str]) -> str:
    chunks = []
    for p in paths:
        path = Path(p)
        chunks.append(f"=== {path.name} ===\n{path.read_text(encoding='utf-8')}")
    return "\n\n".join(chunks)


def run_deterministic_checks(draft_path: Path, check_cmds: List[str]) -> Tuple[bool, List[Dict[str, Any]]]:
    failures = []
    quoted = shlex.quote(str(draft_path))
    for template in check_cmds:
        cmd = template.format(draft=quoted)
        proc = subprocess.run(cmd, shell=True, capture_output=True, text=True)
        # The package checkers print one line per flag ("file:line: kind: ...")
        # plus a trailing "N flags" summary. lint_prose.py exits 1 on flags
        # only under --strict and check_draft.py exits 0 always, so flag lines
        # are a gate failure in their own right. check_draft.py counts its
        # "not-applicable" notices (a check not run, e.g. no abstract heading)
        # in that summary; those kinds are not flags and never gate.
        flag_kinds = [
            m.group(1)
            for line in proc.stdout.splitlines()
            if (m := re.search(r":\d+: ([a-z][a-z-]*): ", line))
        ]
        real_flags = [k for k in flag_kinds if not k.endswith("-not-applicable")]
        if proc.returncode != 0 or real_flags:
            failures.append(
                {
                    "command": cmd,
                    "returncode": proc.returncode,
                    "stdout": proc.stdout.strip(),
                    "stderr": proc.stderr.strip(),
                }
            )
    return (len(failures) == 0), failures


def reader_prompt(persona: Dict[str, Any], draft: str) -> str:
    return f"""You are reading this document for the first time as the following persona:
- Name: {persona['name']}
- Prior knowledge (Assumed Floor): {persona['prior_knowledge']}
- Reading mode: {persona['reading_mode']}
- Primary skepticism: {persona['primary_skepticism']}
- Success criterion: {persona['success_criterion']}

Read only the text below. Do not invent flaws if the document is already clear for your role. Do not comment on house style, citation formatting, or typography conventions.

Focus strictly on:
1. Blind comprehension (core claim, logical chain/steps, limits/conditions in your own words without quoting verbatim).
2. Assumed-knowledge calibration (Floor_Violation, Ceiling_Jump, Zoom_Whiplash).
3. Logical spine and Prerequisite_Order across paragraphs.
4. Domain_Rigor: hand-waving, an unstated boundary condition, a simplification that becomes technically misleading, a missing validity limit, or a factual gap. The Skeptical Domain Peer persona raises this as its primary diagnostic; any reader may raise it.
5. Cognitive_Load: a dense stretch of abstraction with no concrete anchor (a number, a short worked example, a figure, or a limiting case) before the next rise in detail.
6. Epistemic_Precision: an established principle, an approximation, a rule of thumb, and an open question presented at the same certainty, or a model or claim stated without where it stops holding.
7. Accretion: a passage that reads as pieces joined rather than one account, under these categories: Duplicate_Home (the same claim, definition, limit, or scope statement stated in full more than once, in the same or different words); Double_Introduction (a subject, system, or document introduced — named, defined, and framed — more than once, as if for the first time each time); Detached_Qualification (a qualification standing in a different passage from the claim it bounds, or the same qualification stated twice, or a claim's limit given only in a later passage — a closing, a limits list — and not at the claim); Provenance_First (how the subject was produced, developed, or versioned narrated before, or at greater length than, what it is and how it operates now); Heading_Fragment_Opening (a paragraph opening with a label or noun phrase standing as a sentence, announcing its topic instead of stating a claim); Patch_Seam (two joined blocks differing in register, reference form, naming, or level of detail for no content reason, or a passage's order following the order in which its parts were written rather than the order in which a reader needs them). Judge these against the whole document, not the passage alone: a Duplicate_Home finding names both homes.
8. Out_Of_Scope_Detail and task performance: report, under the category Out_Of_Scope_Detail, a passage that teaches — or that you find yourself wanting the text to teach — a matter that is ordinary practice for your persona or belongs to your tools rather than to this document's subject; triage decides, and it is not a comprehension failure. Where the document instructs a task, perform the task as you read: report the point where you actually stopped, erred, or chose wrong, or state that you completed it. An imagined hesitation is not a finding.

Return valid JSON only:
{{
  "persona_id": "{persona['id']}",
  "status": "PASS" or "ISSUES_FOUND",
  "blind_comprehension": {{
    "core_claim": "1-2 sentences in your own words",
    "inferred_argument_or_steps": ["ordered chain of claims or steps"],
    "inferred_limits_and_conditions": ["boundaries or caveats noticed"],
    "uncertain_or_ambiguous_points": ["anything you had to guess"]
  }},
  "issues": [
    {{
      "severity": "Blocker" | "Friction" | "Nitpick",
      "category": "Comprehension" | "Floor_Violation" | "Ceiling_Jump" | "Zoom_Whiplash" | "Logical_Spine" | "Prerequisite_Order" | "Domain_Rigor" | "Cognitive_Load" | "Epistemic_Precision" | "Duplicate_Home" | "Double_Introduction" | "Detached_Qualification" | "Provenance_First" | "Heading_Fragment_Opening" | "Patch_Seam" | "Out_Of_Scope_Detail",
      "quote": "short exact quote",
      "problem": "concrete description of the stall or comprehension failure"
    }}
  ]
}}

If zero Blockers and zero Friction items exist for your persona, set status to "PASS" and leave "issues" empty.

Severity definitions:
- Blocker: would cause a technical error, misreading of a limit/result, missed requirement, or abandonment.
- Friction: slows comprehension, shifts assumed knowledge noticeably, or breaks paragraph-to-paragraph causal flow.
- Nitpick: minor wording preference.

Accretion severity: a Duplicate_Home or Detached_Qualification finding in front matter is at least Friction, and is a Blocker where the two statements differ in a qualifier, a number, or a scope a reader could act on. A Provenance_First finding is a Blocker where the operation of the subject is not stated in the opening at all.

DOCUMENT:
{draft}
"""


def triage_prompt(
    pass_num: int,
    phase: str,
    rulebook: str,
    invariants: Dict[str, Any],
    decision_log: Dict[str, Any],
    reports: List[Dict[str, Any]],
    draft: str,
) -> str:
    return f"""You are the Triage Editor for Pass {pass_num} (Phase: {phase}).

Synthesize the blind reader reports against RULEBOOK, INVARIANTS, and DECISION LOG to produce an Edit Brief.

Rules:
1. RULEBOOK is authoritative. Reject any request that violates Rules 1-38 (including register, preserving qualifications, standard-notation exceptions like H/NH3/CO2, limit/omission grammar, ISO 80000 typography, and citation rules).
2. Automatically drop all Nitpicks.
3. In Phase "structural", accept ONLY Blockers, blind comprehension mismatches against INVARIANTS, Prerequisite_Order failures, and major Logical_Spine breaks.
4. In Phase "calibration", accept remaining Friction items (Floor_Violation, Ceiling_Jump, Zoom_Whiplash, Cognitive_Load, Epistemic_Precision, Duplicate_Home, Double_Introduction, Detached_Qualification, Provenance_First, Heading_Fragment_Opening, Patch_Seam, residual flow friction). Accept Domain_Rigor Blockers in every phase.
5. Reject any suggestion that adds an explicit_exclusion, weakens a fact_base item, or reverses an entry in decision_log.rejected_suggestions.
6. No arbitrary edit-count quota: include every valid edit for this phase and zero invalid ones. Resolve cross-audience conflicts structurally rather than bolting caveats onto one sentence.
7. Accretion findings (Duplicate_Home, Double_Introduction, Detached_Qualification, Provenance_First, Heading_Fragment_Opening, Patch_Seam) are never classified as Nitpicks: rule 2's automatic Nitpick drop does not apply to a finding in these categories, and this rule is evaluated before rule 2. They are never resolved by an Edit Brief item that appends text. Where two or more accretion findings fall in one section, or one Duplicate_Home or Detached_Qualification finding spans front matter and body, the Edit Brief item for that section is a whole-section rewrite from a claim inventory (structure.md S11), naming the section and the inventory operation, not a list of sentence edits. A single Heading_Fragment_Opening or Patch_Seam finding in one paragraph may be briefed as a whole-paragraph rewrite under the Fresh Writer's rule 7.
8. In Phase "voice", accept ONLY Voice and Economy Blockers and Friction items from the Voice & Economy Critic; reject any content, logic, calibration, or rigor suggestion, those passes having closed. Rule 10 is the single exception: a factual item surfacing in the voice phase is classified as held, not rejected and not accepted as an edit.
9. If zero valid edits remain, set should_stop_reader_loop to true.
10. Classify an item as held, in held_items and not in the Edit Brief, when it meets the Fact-Check Escalation trigger in iterative-loop.md: a material, checkable claim that the fact base and the project's own primary sources do not settle at the state the draft states it, raised by an internal contradiction, a Domain_Rigor Blocker, a disagreement between sources or readers, a claim stated at a state its source does not support, a claim with no source, or your own check of the draft against the fact base (made at every triage, whether or not a reader flagged the claim). Evaluate rule 10 before the Nitpick drop (rule 2) and before the phase gates (rules 3, 4, 8). The runner cannot research: a held item pauses the loop for the coordinator's online research, report, and correction, and non-held edits from the same pass are deferred, not logged as accepted.
11. Necessity gate (evaluated after rule 10 and before the phase gates of rules 3, 4 and 8): classify every remaining item as (a) wrong or misleading as written, (b) missing and load-bearing — the document's task or argument fails without it — or (c) detail beyond the locked scope statement in INVARIANTS. Accept only classes (a) and (b); class (c), including every Out_Of_Scope_Detail finding and every request whose only ground is that more detail could be given, is rejected and logged against the scope statement. For a task document, an item is class (b) only where a reader actually stopped, erred, or chose wrong performing the task. An Edit Brief item that adds text states what it removes, or why nothing in the affected passage can be removed, and names the load-bearing reason for the growth; record that reason in the item's log entry for the accretion record.

Return valid JSON only:
{{
  "should_stop_reader_loop": true | false,
  "stop_reason": "string or null",
  "edit_brief": [
    {{"id": "E1", "target_section": "...", "instruction": "precise edit instruction; where structure or clarity in a paragraph is at issue, name the paragraph to be rewritten cleanly, not a sentence to be patched", "rationale": "..."}}
  ],
  "new_accepted_log_entries": [
    {{"pass": {pass_num}, "change": "...", "trigger_persona": "...", "rationale": "..."}}
  ],
  "new_rejected_log_entries": [
    {{"pass": {pass_num}, "suggestion": "...", "trigger_persona": "...", "rationale": "..."}}
  ],
  "held_items": [
    {{"claim": "...", "quote": "short exact quote", "draft_state": "state at which the draft states the claim", "source_state": "state the recorded source supports, or null", "trigger": "contradiction | domain_rigor_blocker | disagreement | state_mismatch | no_source | absent_from_fact_base", "used_elsewhere": ["section or panel that also uses the claim"], "status": "held", "verdict": null, "source": null, "corrected_statement": null, "retention_ground": null, "mark_location": null, "mark_quote": null}}
  ]
}}

RULEBOOK:
{rulebook}

INVARIANTS:
{json.dumps(invariants, indent=2)}

DECISION LOG:
{json.dumps(decision_log, indent=2)}

READER REPORTS:
{json.dumps(reports, indent=2)}

CURRENT DRAFT:
{draft}
"""


def writer_prompt(
    rulebook: str,
    invariants: Dict[str, Any],
    decision_log: Dict[str, Any],
    edit_brief: List[Dict[str, Any]],
    draft: str,
) -> str:
    return f"""You are a Fresh Writer executing a revision. Treat CURRENT DRAFT as another author's work.

Execute ONLY the items in EDIT BRIEF while strictly obeying:
1. Follow RULEBOOK in full (all rules, register, notation exceptions, limit/omission grammar, typography, and citation rules).
2. Preserve every fact, number, baseline, unit, and scope limit in INVARIANTS. Never invent claims or stakes outside the fact base.
3. Never introduce explicit_exclusions.
4. Respect baseline_knowledge_contract: do not explain below the assumed floor; introduce every Working Band term before use.
5. Do not revert accepted changes in DECISION LOG.
6. Where framing prose feels stiff, tighten nominalizations and passive constructions using concrete subjects within Rule 1 rather than adding figurative or persuasive language.
7. Where an Edit Brief item touches the structure or clarity of a paragraph, rewrite that whole paragraph cleanly from the brief. Do not splice isolated sentence patches into an existing paragraph.
8. Where an Edit Brief item directs a whole-section rewrite for accretion, do not edit the section's existing prose at all. Build the claim inventory the brief names (every claim in the section, with every qualifier stated for it anywhere in the document), assign each claim the one home the brief or the inventory order fixes, outline the section from the inventory, and write the section new from the outline under RULEBOOK. Reuse an existing sentence only where it already states its claim at its assigned home with all its qualifiers. A claim not in the inventory is not written; a claim in the inventory is written once. The protections of rule 9 (held passages and retained-and-marked marks) apply inside a rewritten section exactly as outside it: a held passage is carried into its home verbatim, and a retained-and-marked mark is carried verbatim, at the claim's home.
9. Never edit, soften, or delete a passage whose claim stands in DECISION LOG under held_items with status "held"; a paragraph containing such a passage is not rewritten under rule 7 while the hold is open. The same protection covers a mark of an unresolved concern for an item closed as "retained-and-marked": never edit, soften, shorten, move, or delete the mark in any pass.

Output ONLY the complete revised document. No commentary or compliance notes.

RULEBOOK:
{rulebook}

INVARIANTS:
{json.dumps(invariants, indent=2)}

DECISION LOG:
{json.dumps(decision_log, indent=2)}

EDIT BRIEF:
{json.dumps(edit_brief, indent=2)}

CURRENT DRAFT:
{draft}
"""


def voice_prompt(draft: str) -> str:
    return f"""You are the Voice & Economy Critic, reading this document for the first time, after its content has settled.

Flag only:
1. Synthetic prose habits: uniform sentence lengths across a passage, throat-clearing openings, hedged non-commitments, generic intensifiers, and predictable three-part parallelisms.
2. Wasted words: a paragraph, sentence, or clause whose removal loses no information, redundant framing, and signposting that announces the text's own moves.
3. Rhythm breaks left by earlier patching: a sentence whose form or register differs from the paragraph around it for no content reason.
4. Joined-block seams: a place where two blocks written at different times meet — a change of register, reference form, or naming with no content reason, or a claim restated at the join. Report the seam with category "Economy". Do not propose a repair, and at triage do not execute one in this phase: a seam item is carried to the next content pass as a Patch_Seam finding under the Triage Editor's accretion rule (rule 7). The repair for a seam is a rewrite of the joined passage, briefed in a content phase, not in this one.

Do not flag content, logic, calibration, or rigor, except that a restated claim at a seam is flagged under item 4 as a seam, without judging the claim itself; those passes have closed for every other purpose. Do not flag a mark of an unresolved concern for an item closed as retained-and-marked: a mark is a qualification under Rule 2, not wasted words or a hedged non-commitment. Do not rewrite the text. Severity is Blocker only where a habit cluster makes a passage read as boilerplate, otherwise Friction.

Return valid JSON only:
{{
  "issues": [
    {{"severity": "Blocker" | "Friction", "category": "Voice" | "Economy", "quote": "short exact quote", "problem": "concrete description of the habit or waste"}}
  ]
}}

DOCUMENT:
{draft}
"""


def final_aicheck_prompt(
    rulebook: str,
    invariants: Dict[str, Any],
    decision_log: Dict[str, Any],
    draft: str,
) -> str:
    return f"""You are a Fresh Writer running the final check strictly according to `ai-check.md` and `SKILL.md` in RULEBOOK.

Execute every check in `ai-check.md`, including Step 10 (cut only words, clauses, or sentences whose removal loses no information).
- Do NOT target an arbitrary percentage cut. Obey Rule 2: brevity never comes from cutting qualifications, operating limits, baselines, or detection bounds.
- Preserve every item in INVARIANTS and every accepted fix in DECISION LOG.
- Preserve exact ISO 80000 typography, Rule 4 standard-notation exceptions, Rule 32 limit/omission grammar, and Rule 35 citations.

Output ONLY the complete revised document. No commentary or compliance notes.

RULEBOOK:
{rulebook}

INVARIANTS:
{json.dumps(invariants, indent=2)}

DECISION LOG:
{json.dumps(decision_log, indent=2)}

CURRENT DRAFT:
{draft}
"""


def verifier_prompt(
    rulebook: str,
    invariants: Dict[str, Any],
    decision_log: Dict[str, Any],
    prior_draft: str,
    revised_draft: str,
) -> str:
    return f"""You are a strict Regression Verifier. Compare PRIOR DRAFT and REVISED DRAFT against RULEBOOK, INVARIANTS, and DECISION LOG.

Check for:
1. Any altered, softened, or dropped fact, number, baseline, unit, limit, or omission reason from INVARIANTS.
2. Any RULEBOOK violation introduced during revision (register drift, figurative/unsourced stakes, Rule 2 dropped qualifiers, Rule 4 unnecessary definitions of standard symbols, Rule 32 grammar, Rule 33 typography, Rule 35 citations).
3. Any explicit_exclusion added.
4. Any accepted DECISION LOG fix reverted.
5. Any prerequisite broken by reordering or cutting.
6. For every held item closed in DECISION LOG with a corrected statement: any remaining occurrence of the superseded claim in REVISED DRAFT — original, rounded, unit-converted, paraphrased, or derived form, including a table entry, a figure caption, or a conclusion computed from it — that does not match the corrected statement.
7. For every held item closed in DECISION LOG as retained-and-marked (verdict inconclusive, claim retained): any retained occurrence of the claim in REVISED DRAFT — in its original, rounded, unit-converted, paraphrased, or derived form, including a table entry, a figure caption, or a conclusion computed from it — that does not carry, at its point of statement, the document's own mark of the unresolved concern: what could not be verified (the claim or value named), what check was attempted (named as in the verdict record, with its identifier), and that the concern remains unresolved. The recorded mark_quote must appear verbatim in REVISED DRAFT at the recorded mark_location; its absence is an Unmarked_Retained_Claim. Where the document spans several files or panels, REVISED DRAFT is every file or panel that carries the claim or its mark. Report each unmarked occurrence as type "Unmarked_Retained_Claim"; the patch for one adds or moves the mark only and never deletes or rewords the retained claim.
8. Claim homes and claim survival, wherever the revision rewrote a passage (and, for any passage the Edit Brief identified as accreted, whether or not it was rewritten): (a) every claim in the PRIOR DRAFT's passage stands in the REVISED DRAFT — a claim absent from the revision, or present only with a qualifier, number, condition, or limit dropped, is a regression of type "Claim_Lost_In_Rewrite"; the comparison is against the prior draft's claims, not only against INVARIANTS, because structural, scope, and framing claims are claims and are not all in INVARIANTS; (b) no claim stands in full in two passages of the REVISED DRAFT, or twice in one passage — each claim has exactly one home, stated once, and a second full statement, in the same or different words, in another passage or in the same one, is a regression of type "Duplicate_Claim_Home", naming both homes (or the one passage, where both statements stand in it); a restatement that adds scope, a condition, or a limit (Rule 15) is not a second home, and a reference by name is not a statement; (c) every qualification in the REVISED DRAFT stands in the same passage as the claim it bounds, unless the claim's home itself carries the qualification by reference to a named standard or section.
9. Accretion growth: the PRIOR DRAFT has {len(prior_draft.split())} words and the REVISED DRAFT has {len(revised_draft.split())} words. Where the revised draft is longer, growth is a regression of type "Accretion_Growth" unless DECISION LOG records a named load-bearing reason for it, and it is a regression in any case where the recorded reason rests on a finding the necessity gate classified as detail beyond scope.

Return valid JSON only:
{{
  "passed": true | false,
  "regressions": [
    {{"type": "Fact_Base_Broken" | "Rulebook_Violation" | "Exclusion_Added" | "Log_Reverted" | "Prerequisite_Broken" | "Uncorrected_Occurrence" | "Unmarked_Retained_Claim" | "Claim_Lost_In_Rewrite" | "Duplicate_Claim_Home" | "Accretion_Growth", "detail": "...", "required_patch": "..."}}
  ]
}}

RULEBOOK:
{rulebook}

INVARIANTS:
{json.dumps(invariants, indent=2)}

DECISION LOG:
{json.dumps(decision_log, indent=2)}

PRIOR DRAFT:
{prior_draft}

REVISED DRAFT:
{revised_draft}
"""


def gate_and_verify(
    label: str,
    prior_draft: str,
    candidate_draft: str,
    rulebook: str,
    invariants: Dict[str, Any],
    decision_log: Dict[str, Any],
    check_cmds: List[str],
    out_dir: Path,
    model: str,
    api_key: str,
    base_url: str,
    max_repairs: int = 2,
) -> str:
    draft = candidate_draft
    tmp_path = out_dir / f"_candidate_{label}.md"

    # 1. Deterministic linter/check gate
    if check_cmds:
        for attempt in range(max_repairs + 1):
            tmp_path.write_text(draft, encoding="utf-8")
            ok, failures = run_deterministic_checks(tmp_path, check_cmds)
            (out_dir / f"lint_{label}_try{attempt}.json").write_text(
                json.dumps({"passed": ok, "failures": failures}, indent=2), encoding="utf-8"
            )
            if ok:
                break
            if attempt == max_repairs:
                print(f"[{label}] Warning: deterministic checks still failing after {max_repairs} repairs.")
                break
            print(f"[{label}] Deterministic gate failed ({len(failures)} command(s)); repairing...")
            repair_brief = [
                {
                    "id": f"LINT{i+1}",
                    "target_section": f["command"],
                    "instruction": f"Fix all findings reported by deterministic checker:\n{f['stdout']}\n{f['stderr']}",
                    "rationale": "Deterministic package gate failure",
                }
                for i, f in enumerate(failures)
            ]
            draft = call_llm(
                writer_prompt(rulebook, invariants, decision_log, repair_brief, draft),
                model=model,
                api_key=api_key,
                base_url=base_url,
                temperature=0.1,
            )

    # 2. LLM Regression Verifier. A patch is itself verified: patch and
    # re-verify until the verifier passes or the repair cap is reached.
    # A patched draft the verifier has not re-checked never ships.
    for attempt in range(max_repairs + 1):
        v_raw = call_llm(
            verifier_prompt(rulebook, invariants, decision_log, prior_draft, draft),
            model=model,
            api_key=api_key,
            base_url=base_url,
            temperature=0.0,
            expect_json=True,
        )
        verification = parse_json(v_raw)
        suffix = "" if attempt == 0 else f"_postpatch{attempt}"
        (out_dir / f"verify_{label}{suffix}.json").write_text(json.dumps(verification, indent=2), encoding="utf-8")
        if verification.get("passed", False):
            break
        if attempt == max_repairs:
            print(f"[{label}] Warning: regression verifier still failing after {max_repairs} patches.")
            break
        print(f"[{label}] Regression verifier flagged issues; patching...")
        patch_brief = [
            {
                "id": f"REG{i+1}",
                "target_section": r.get("type", "regression"),
                "instruction": r.get("required_patch", r.get("detail", "")),
                "rationale": r.get("detail", "Restore invariant or rulebook compliance"),
            }
            for i, r in enumerate(verification.get("regressions", []))
        ]
        draft = call_llm(
            writer_prompt(rulebook, invariants, decision_log, patch_brief, draft),
            model=model,
            api_key=api_key,
            base_url=base_url,
            temperature=0.1,
        )
        if check_cmds:
            tmp_path.write_text(draft, encoding="utf-8")
            ok, failures = run_deterministic_checks(tmp_path, check_cmds)
            (out_dir / f"lint_{label}_postpatch{attempt + 1}.json").write_text(
                json.dumps({"passed": ok, "failures": failures}, indent=2), encoding="utf-8"
            )

    if tmp_path.exists():
        tmp_path.unlink()
    return draft


def exit_on_holds(
    held_items: List[Dict[str, Any]],
    pass_label: str,
    current_draft: str,
    decision_log: Dict[str, Any],
    log_path: Path,
    out_dir: Path,
) -> None:
    """Fact-Check Escalation: record the hold and stop distinctly (exit 3).

    The runner cannot research online. It never edits around a held claim,
    never logs the same pass's non-held edits as accepted, and never lets
    the draft proceed to delivery. The queue file always carries every
    unresolved held item in the decision log, not only this pass's batch.
    The coordinator researches the items with clean-context researcher
    sub-agents, reports them to the user, corrects the fact base and every
    occurrence, closes each item in decision_log.json under one of the
    closed statuses — "closed-corrected" (with verdict, source, and
    corrected_statement), "retained-and-marked" (inconclusive verdict,
    claim retained; with retention_ground, mark_location, and
    mark_quote), or "cut" — and re-runs the loop. Any other status, or a
    missing verdict, leaves the item unresolved: CLOSED_STATUSES is the
    whole set that releases a hold.
    """
    for item in held_items:
        item.setdefault("pass", pass_label)
        item.setdefault("status", "held")
    decision_log.setdefault("held_items", []).extend(held_items)
    log_path.write_text(json.dumps(decision_log, indent=2), encoding="utf-8")
    unresolved = [i for i in decision_log["held_items"] if i.get("status") not in CLOSED_STATUSES or not i.get("verdict")]
    (out_dir / "fact_check_queue.json").write_text(json.dumps(unresolved, indent=2), encoding="utf-8")
    (out_dir / f"draft_{pass_label}_held.md").write_text(current_draft, encoding="utf-8")
    print(f"[{pass_label}] {len(held_items)} item(s) held for fact-checking; queue: {out_dir / 'fact_check_queue.json'}")
    print("Loop paused, not converged. Research, report, and correct the held items, then re-run on the corrected draft.")
    sys.exit(3)


def main() -> None:
    parser = argparse.ArgumentParser(description="Stateless multi-perspective wrapper for technical-writing package.")
    parser.add_argument("--draft", required=True, help="Path to initial draft.")
    parser.add_argument("--invariants", required=True, help="Path to invariants.json.")
    parser.add_argument("--rule-files", nargs="+", required=True, help="Authoritative rule files (e.g., SKILL.md ai-check.md).")
    parser.add_argument("--check-cmds", nargs="*", default=[], help="Deterministic check commands using {draft} placeholder.")
    parser.add_argument("--out-dir", default="loop_out", help="Output directory for pass artifacts and decision_log.json.")
    parser.add_argument("--max-passes", type=int, default=4, help="Execution circuit-breaker cap for reader passes.")
    parser.add_argument("--model", default=os.environ.get("LLM_MODEL", "gpt-4.1"), help="Model identifier.")
    parser.add_argument("--base-url", default=os.environ.get("LLM_BASE_URL", "https://api.openai.com/v1"), help="OpenAI-compatible base URL.")
    args = parser.parse_args()

    api_key = os.environ.get("LLM_API_KEY") or os.environ.get("OPENAI_API_KEY")
    if not api_key:
        sys.exit("Error: set LLM_API_KEY or OPENAI_API_KEY.")

    out_dir = Path(args.out_dir)
    out_dir.mkdir(parents=True, exist_ok=True)

    rulebook = load_rulebook(args.rule_files)
    invariants = json.loads(Path(args.invariants).read_text(encoding="utf-8"))
    personas = invariants.get("personas", [])
    if not personas:
        sys.exit("Error: invariants.json must define at least one persona.")

    current_draft = Path(args.draft).read_text(encoding="utf-8")
    (out_dir / "draft_pass_0.md").write_text(current_draft, encoding="utf-8")

    log_path = out_dir / "decision_log.json"
    # A re-run after a fact-check hold must not erase the record it has to
    # close: load the existing log, and refuse to proceed while any held
    # item in it is still unresolved.
    if log_path.exists():
        decision_log: Dict[str, Any] = json.loads(log_path.read_text(encoding="utf-8"))
        decision_log.setdefault("accepted_changes", [])
        decision_log.setdefault("rejected_suggestions", [])
        decision_log.setdefault("held_items", [])
        unresolved = [i for i in decision_log["held_items"] if i.get("status") not in CLOSED_STATUSES or not i.get("verdict")]
        if unresolved:
            (out_dir / "fact_check_queue.json").write_text(json.dumps(unresolved, indent=2), encoding="utf-8")
            print(f"{len(unresolved)} held item(s) from a previous run are still unresolved; queue: {out_dir / 'fact_check_queue.json'}")
            print("Loop paused, not converged. Research, report, correct, and close the held items in decision_log.json, then re-run.")
            sys.exit(3)
    else:
        decision_log = {"pass_count": 0, "accepted_changes": [], "rejected_suggestions": [], "held_items": []}

    for pass_num in range(1, args.max_passes + 1):
        phase = "structural" if pass_num <= 2 else "calibration"
        print(f"[Pass {pass_num}/{args.max_passes}] Running {len(personas)} blind readers ({phase})...")

        def _read(p: Dict[str, Any]) -> Dict[str, Any]:
            raw = call_llm(
                reader_prompt(p, current_draft),
                model=args.model,
                api_key=api_key,
                base_url=args.base_url,
                temperature=0.1,
                expect_json=True,
            )
            return parse_json(raw)

        with concurrent.futures.ThreadPoolExecutor(max_workers=len(personas)) as pool:
            reports = list(pool.map(_read, personas))

        (out_dir / f"readers_pass_{pass_num}.json").write_text(json.dumps(reports, indent=2), encoding="utf-8")

        # Triage runs even when every reader returns PASS: its own check of
        # the draft against the fact base can still raise a fact-check hold
        # no reader flagged, and a hold must never be bypassed by the
        # all-PASS path.
        print(f"[Pass {pass_num}] Running Triage Editor...")
        triage = parse_json(
            call_llm(
                triage_prompt(pass_num, phase, rulebook, invariants, decision_log, reports, current_draft),
                model=args.model,
                api_key=api_key,
                base_url=args.base_url,
                temperature=0.1,
                expect_json=True,
            )
        )
        (out_dir / f"triage_pass_{pass_num}.json").write_text(json.dumps(triage, indent=2), encoding="utf-8")

        # Holds are handled before any log extension: a held pass applies
        # nothing, so its non-held edits are deferred and must not be
        # recorded as accepted changes the draft does not contain.
        held_items = triage.get("held_items", [])
        if held_items:
            exit_on_holds(held_items, f"pass_{pass_num}", current_draft, decision_log, log_path, out_dir)

        decision_log["pass_count"] = pass_num
        decision_log["accepted_changes"].extend(triage.get("new_accepted_log_entries", []))
        decision_log["rejected_suggestions"].extend(triage.get("new_rejected_log_entries", []))
        log_path.write_text(json.dumps(decision_log, indent=2), encoding="utf-8")

        edit_brief = triage.get("edit_brief", [])
        if triage.get("should_stop_reader_loop") or not edit_brief:
            print(f"[Pass {pass_num}] Stopping reader loop: {triage.get('stop_reason', 'no valid edits')}")
            break

        print(f"[Pass {pass_num}] Running Fresh Writer ({len(edit_brief)} edit(s))...")
        prior = current_draft
        revised = call_llm(
            writer_prompt(rulebook, invariants, decision_log, edit_brief, prior),
            model=args.model,
            api_key=api_key,
            base_url=args.base_url,
            temperature=0.25,
        )

        current_draft = gate_and_verify(
            label=f"pass_{pass_num}",
            prior_draft=prior,
            candidate_draft=revised,
            rulebook=rulebook,
            invariants=invariants,
            decision_log=decision_log,
            check_cmds=args.check_cmds,
            out_dir=out_dir,
            model=args.model,
            api_key=api_key,
            base_url=args.base_url,
        )
        (out_dir / f"draft_pass_{pass_num}.md").write_text(current_draft, encoding="utf-8")

    print("[Voice Pass] Running Voice & Economy Critic (separate, late)...")
    voice_raw = call_llm(
        voice_prompt(current_draft),
        model=args.model,
        api_key=api_key,
        base_url=args.base_url,
        temperature=0.1,
        expect_json=True,
    )
    voice = parse_json(voice_raw)
    (out_dir / "voice_pass.json").write_text(json.dumps(voice, indent=2), encoding="utf-8")
    voice_issues = [i for i in voice.get("issues", []) if i.get("severity") in ("Blocker", "Friction")]
    voice_brief = []
    if voice_issues:
        voice_report = {"persona_id": "voice_economy_critic", "status": "ISSUES_FOUND", "issues": voice_issues}
        voice_triage = parse_json(
            call_llm(
                triage_prompt(decision_log.get("pass_count", 0) + 1, "voice", rulebook, invariants, decision_log, [voice_report], current_draft),
                model=args.model,
                api_key=api_key,
                base_url=args.base_url,
                temperature=0.1,
                expect_json=True,
            )
        )
        (out_dir / "voice_triage.json").write_text(json.dumps(voice_triage, indent=2), encoding="utf-8")
        voice_held = voice_triage.get("held_items", [])
        if voice_held:
            exit_on_holds(voice_held, "voice_pass", current_draft, decision_log, log_path, out_dir)
        decision_log["accepted_changes"].extend(voice_triage.get("new_accepted_log_entries", []))
        decision_log["rejected_suggestions"].extend(voice_triage.get("new_rejected_log_entries", []))
        log_path.write_text(json.dumps(decision_log, indent=2), encoding="utf-8")
        if not voice_triage.get("should_stop_reader_loop"):
            voice_brief = voice_triage.get("edit_brief", [])
    if voice_brief:
        prior = current_draft
        revised = call_llm(
            writer_prompt(rulebook, invariants, decision_log, voice_brief, prior),
            model=args.model,
            api_key=api_key,
            base_url=args.base_url,
            temperature=0.2,
        )
        current_draft = gate_and_verify(
            label="voice_pass",
            prior_draft=prior,
            candidate_draft=revised,
            rulebook=rulebook,
            invariants=invariants,
            decision_log=decision_log,
            check_cmds=args.check_cmds,
            out_dir=out_dir,
            model=args.model,
            api_key=api_key,
            base_url=args.base_url,
        )
        (out_dir / "draft_pass_voice.md").write_text(current_draft, encoding="utf-8")

    # Final ai-check pass is exempt from a further voice pass: ai-check.md carries
    # its own AI-pattern scan, and the final pass is the last pass (iterative-loop.md step 8).
    print("[Final Pass] Running package ai-check.md pass (zero-quota subtraction)...")
    pre_final = current_draft
    polished = call_llm(
        final_aicheck_prompt(rulebook, invariants, decision_log, pre_final),
        model=args.model,
        api_key=api_key,
        base_url=args.base_url,
        temperature=0.2,
    )
    polished = gate_and_verify(
        label="final_aicheck",
        prior_draft=pre_final,
        candidate_draft=polished,
        rulebook=rulebook,
        invariants=invariants,
        decision_log=decision_log,
        check_cmds=args.check_cmds,
        out_dir=out_dir,
        model=args.model,
        api_key=api_key,
        base_url=args.base_url,
    )

    final_path = out_dir / "draft_final.md"
    final_path.write_text(polished, encoding="utf-8")
    print(f"Done. Final draft: {final_path}")
    print(f"Decision log: {log_path}")


if __name__ == "__main__":
    main()

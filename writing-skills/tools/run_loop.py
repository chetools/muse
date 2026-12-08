#!/usr/bin/env python3
"""
Stateless multi-perspective wrapper around the existing writing-skills package.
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

Ledger architecture (iterative-loop.md steps 1A, 2, 2A, 2B): before
any reader runs, the runner extracts the document's commitments
ledger (commitments_ledger.json) and builds the risk-ranked sentence
inventory mechanically (risk_inventory.json). Each pass then runs,
beside the breadth readers, a Self-Consistency Reader against the
ledger (Track 1 at triage), a Prosecution/Defence pair arguing
whether the document does what it says it does (Track 2), one
Depth Reader brief in its Ledger-Derived variant form rotating across ledger entries, and Depth
Readers who are focused-in-context: whole document plus ledger, one
assigned passage each. For invariants with "published": true, every
risk-ranked inventory sentence is a Depth Pass target.

Invocation Gauge and three-tier routing (iterative-loop.md, Invocation
Gauge): the runner does not implement the gauge — the coordinator scores
the five standing gauge conditions before invoking it. The tiers are
recorded here so prose and code do not diverge: 0-1 conditions -> Tier 1
(direct work, the writing standard applied in full, escalate to Tier 2
on a Blocker); 2-3 conditions -> Tier 2; 4-5 conditions -> Tier 3.
External publication is one of the five conditions. A Tier 3 override
applies only where external publication is also high-consequence
(canonical public documents, peer-reviewed work, or legal/regulatory
reliance). Tiers govern loop depth only; the standard applies in full
at every tier.

Depth-invariant roles: the commitments ledger, the Self-Consistency
Reader, the Subtraction Critic, the Discovery Reader and the Scan Reader
run at Tier 2 and Tier 3 alike. Tier 3 adds panel breadth (the Skeptical
Domain Peer, the Prosecution/Defence pair, full Depth Pass coverage),
the visual and proportion gates, and the convergence external-family
read. No other standing role is demoted by tier.

Role roster (streamlined form): Tier 2 carries 11 role types — Blind
Reader, Discovery Reader, Scan Reader, Subtraction Critic,
Self-Consistency Reader, Depth Reader (per passage; the Ledger-Derived
brief is a variant brief of this role, not a separate role type),
Triage Editor, Fresh Writer (including the final check pass),
Deterministic Gate, Regression Verifier, and Voice and Economy Critic
(late and separate). Tier 3 carries 16 role types in total, adding the
Skeptical Domain Peer persona, the Prosecution and Defence pair, the
Fact-Check Researcher, the Final Fresh Reader, and the External-family
Reader. The Rewrite Challenger is retired: its longest-passage
tightening function is held by the Voice and Economy Critic for
passages surviving to the late pass, and its retirement is the
replacement recorded for the cross-model routing obligation below.

Per-run artifacts are nine: invariants.json, decision_log.json,
commitments_ledger.json, risk_inventory.json, fact_check_queue.json,
the Edit Brief with its synthesis brief (one record), the reader
reports, the claim inventory, and convergence_handoff.md. The
escaped-defect log is not a per-run artifact: it is a cross-run
calibration record, its triggers unchanged.

Cross-model diversity (Tier 3 pilot): at Tier 3 only, the Stage 2
Discovery Reader is routed to a different model family from the family
running the rest of the loop, as a three-run pilot; its findings are
triaged in the same pass under the two-track rule. Tier 2 carries no
routing. The step 11 external-family closing read is unchanged. The
decision log records "cross_model_diversity": false where every reader
ran in one model family, states that status in the convergence
handoff, and records each reader's model family and blindness basis
("reader_records") together with the pilot's evidence measures
("cross_model_pilot": diverse-only accepted findings, the Discovery
Reader's rejection rate against the run average, and escaped-defect
class matches).

Gemini-round additions: where invariants carry a "taxonomy_axis_table"
for a multi-axis procedure, one Depth Reader brief in its Ledger-Derived
variant form in the run is
generated from that table instead of from a single ledger entry;
a Scan Reader runs per pass on headings and bullet openings, and on
cross-reference entries (the pointing sentence plus the target
heading and lead-in), only; and the convergence handoff for a published
page lists the prescribed external-family closing read as done or
pending (invariants "external_family_read").

Round 2 additions: the Regression Verifier's fidelity check
(verifier_prompt item 10A) is a restatement-equivalence test, widened
from compression fidelity to any restatement of a rule, procedure,
system, threshold, or role, run against an optional "rule_inventory"
invariants key (an extension of the S11 claim inventory, on the
"claim_inventory" precedent): where no rule inventory is recorded,
the prompts state the test as not run, never as passed. Triage's
fidelity referral (triage_prompt item 15) covers the same widened
scope. The Scan Reader's view and prompt gain a pointer-following
extension: cross-reference entries listing the pointing sentence with
its target heading and lead-in only. The convergence handoff carries
the mandatory execution-record fields — "execution_mode", the
blindness basis, and "deviations_from_prescribed_form" (a list, or
"none") — alongside "cross_model_diversity"; a field the run's
records do not supply is stated in the handoff as not recorded, and
a handoff missing a mandatory field is incomplete.

Scope — caller-supplied vs runner-enforced: documentation-level
parity applies only to pre-run orchestration inputs that this runner
does not execute. Those inputs are caller-supplied
(coordinator-supplied):
  - gauge scoring;
  - tier selection;
  - roster dispatch;
  - the execution record a coordinator-run form supplies from
    outside this runner (execution mode, blindness basis, and any
    deviations from the prescribed form), which the runner records
    and states in the handoff but does not itself determine.
Everything this runner does execute is runner-enforced in executable
code with fixtures, not documentation:
  - prompts;
  - probe answer-key isolation;
  - verifier and deterministic checks, including the
    restatement-equivalence test of item 10A and its rule_inventory
    wiring;
  - handoff fields, including "cross_model_diversity",
    "execution_mode", the blindness basis, and
    "deviations_from_prescribed_form";
  - per-reader execution records ("reader_records": reader, model,
    model family, and blindness basis) and, at Tier 3, the
    cross-model pilot evidence record ("cross_model_pilot");
  - hold-classification records.
An item in the first list is therefore an intentional scope boundary,
not a missing implementation of an item in the second.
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

# Document types (Proposal 5): the document_type enum is stated in
# invariants.example.json and validated nowhere in this runner; it is
# recorded here only so the code and the example cannot diverge.
DOCUMENT_TYPES = ("stem_paper", "technical_report", "essay", "tutorial", "business_memo", "explainer_guide")


def _is_tier3(invariants: Dict[str, Any]) -> bool:
    """True where INVARIANTS records Tier 3 (3, "Tier 3", or "tier_3")."""
    tier = invariants.get("tier")
    return tier == 3 or (isinstance(tier, str) and tier.strip().lower() in ("3", "tier 3", "tier_3", "tier3"))


def _model_family(model: str) -> str:
    """Model family of a model identifier: the part before the first "/"
    or "-", lower-cased (for example "anthropic" for
    "anthropic/claude-sonnet-4"). A routing datum, not a judgement."""
    return re.split(r"[/\-_]", str(model).strip().lower(), maxsplit=1)[0] if model else ""


# Blindness basis per reader kind: what the reader was not shown. Blind
# readers see the draft alone; ledger-holding readers see the draft and
# the ledger; the Scan Reader sees the restricted scan view only.
BLINDNESS_BASIS = {
    "blind_reader": "draft only; no rulebook, no decision log, no author intent, no other reader's report",
    "discovery_reader": "draft and audience only; no defect taxonomy, no rulebook, no decision log",
    "depth_reader": "whole draft and commitments ledger; one assigned passage; no decision log",
    "depth_reader_point_in_text_variant": "truncated draft only, in two views: truncated at the construct's first use (definition and section points) and at the end of the construct's authoritative home (boundary-case routing); the construct's boundary cases; no text past either truncation point, no commitments ledger, no decision log, no rule files, no defect taxonomy",
    "depth_reader_ledger_variant": "whole draft and one ledger entry (or the taxonomy axis table); no decision log",
    "self_consistency_reader": "draft and commitments ledger only",
    "prosecution_reader": "draft and commitments ledger only",
    "defence_reader": "draft, commitments ledger, and the prosecution case it answers",
    "scan_reader": "scan view only (headings, bullet openings, cross-reference entries); no body text, no rulebook, no decision log",
    "voice_economy_critic": "draft only, late pass; no decision log",
}


def record_reader(
    decision_log: Dict[str, Any],
    pass_num: Any,
    reader: str,
    model: str,
    blindness_basis: str,
) -> None:
    """Append one per-reader execution record to the decision log:
    reader, pass, model, model family, and blindness basis."""
    decision_log.setdefault("reader_records", []).append(
        {
            "pass": pass_num,
            "reader": reader,
            "model": model,
            "model_family": _model_family(model),
            "blindness_basis": blindness_basis,
        }
    )


def build_synthesis_brief(edit_brief: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
    """Group an itemised Edit Brief into a synthesis brief: one directive
    per affected section, naming the items it covers. Used for briefs
    this runner builds itself (deterministic-gate repairs and
    prose-seam repairs); the Triage Editor's own synthesis
    brief arrives in its triage output and is passed through unchanged."""
    sections: Dict[str, Dict[str, Any]] = {}
    for item in edit_brief or []:
        section = item.get("target_section") or "(unspecified section)"
        entry = sections.setdefault(
            section, {"section": section, "directive": "", "item_ids": []}
        )
        entry["item_ids"].append(item.get("id", ""))
        instruction = item.get("instruction", "")
        entry["directive"] = (
            f"{entry['directive']} {instruction}".strip() if entry["directive"] else instruction
        )
    return list(sections.values())


def pilot_evidence_record(
    reports: List[Dict[str, Any]],
    triage: Dict[str, Any],
    discovery_model_family: str,
) -> Dict[str, Any]:
    """Cross-model pilot evidence for one pass (Tier 3 only): the
    diverse-only accepted findings (accepted log entries triggered by
    the differently-routed Discovery Reader), that reader's rejection
    rate against the run average for the pass, and any escaped-defect
    class matches the triage output records for its findings."""
    accepted = triage.get("new_accepted_log_entries", []) or []
    rejected = triage.get("new_rejected_log_entries", []) or []

    def _rate(entries_ok: int, entries_no: int):
        total = entries_ok + entries_no
        return (entries_no / total) if total else None

    disc_ok = [e for e in accepted if e.get("trigger_persona") == "discovery_reader"]
    disc_no = [e for e in rejected if e.get("trigger_persona") == "discovery_reader"]
    pilot_block = triage.get("cross_model_pilot_evidence") or {}
    return {
        "reader": "discovery_reader",
        "model_family": discovery_model_family,
        "diverse_only_accepted_findings": disc_ok,
        "discovery_reader_rejection_rate": _rate(len(disc_ok), len(disc_no)),
        "run_average_rejection_rate": _rate(len(accepted), len(rejected)),
        "escaped_defect_class_matches": pilot_block.get("escaped_defect_class_matches", []),
    }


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
9. Exception channel: where a threshold rule would shield an item — a single instance of a pattern that is a defect only in clusters, a lone item below a frequency threshold — you may still file a one-line report under the category Notable_Despite_Rule, quoting the item, without argument. Position weighting: an instance in a title, a first line, a standfirst, or a closing sentence is always reportable under this category, whatever its frequency, because prominence multiplies effect.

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
      "category": "Comprehension" | "Floor_Violation" | "Ceiling_Jump" | "Zoom_Whiplash" | "Logical_Spine" | "Prerequisite_Order" | "Domain_Rigor" | "Cognitive_Load" | "Epistemic_Precision" | "Duplicate_Home" | "Double_Introduction" | "Detached_Qualification" | "Provenance_First" | "Heading_Fragment_Opening" | "Patch_Seam" | "Out_Of_Scope_Detail" | "Notable_Despite_Rule",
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


def depth_prompt(passage: str, audience: str, draft: str = "", ledger: str = "") -> str:
    # Focused-in-context (iterative-loop.md step 2A, Prompt 9): the reader
    # receives the whole document and the commitments ledger and interrogates
    # one assigned passage, the rest serving as evidence. The earlier
    # isolated-passage form of this prompt is superseded.
    return f"""You are reading as a member of this document's intended audience: {audience}

The whole document is below, with its commitments ledger. Your entire assignment is one passage of it, marked ASSIGNED PASSAGE. Read that passage closely, more than once. The rest of the document is your evidence: you may cite any other part of it against the assigned passage — a claim it qualifies elsewhere, a commitment in the ledger it sits badly with, an audience it addresses differently elsewhere.

What are the issues with this passage?

Report anything that strikes you as wrong, weak, awkward, or machine-made: a claim stronger than its support, a sentence that joins pieces rather than stating one thought, a qualification sitting awkwardly against its claim, actors missing from the grammar, a phrase no person addressing people would write, a metaphor doing no work. No list of defect classes is supplied, and none is needed: if you can name what fails, report it, quoting the words that fail. Taste stated as taste is permitted. Do not invent flaws if the passage is sound for its audience; a sound passage is reported as sound. Report only on the assigned passage: faults elsewhere in the document are another reader's assignment.

Table cells are units: where the assigned passage is a table cell, or stands in a table, judge the cell as a unit in its own right, not as a fragment of the row or paragraph around it. Pairs of cells in one column claiming the same property are mandatory Depth targets: where the assigned passage is one cell of such a pair, or the document and ledger show such a pair, report the pair — quote both cells, name the property both claim, and state whether the two statements agree, differ in a qualifier, a number, or a scope, or duplicate one another.

Return valid JSON only:
{{
  "persona_id": "depth_reader",
  "status": "PASS" or "ISSUES_FOUND",
  "issues": [
    {{"severity": "Blocker" | "Friction" | "Nitpick", "category": "the reader's own words where no standard category fits", "quote": "short exact quote", "problem": "what fails in the passage"}}
  ]
}}

ASSIGNED PASSAGE:
{passage}

COMMITMENTS LEDGER:
{ledger}

DOCUMENT:
{draft}
"""


def truncate_at_first_use(draft: str, target: Dict[str, Any]) -> str:
    """Truncate DRAFT at the first use named by a first_use_targets entry.

    An entry naming a "marker" truncates at the end of that marker's
    first occurrence. An entry naming "truncate_at_section" truncates at
    the end of the section whose heading carries that name (the next
    heading of the same or a higher level ends the truncated text). An
    entry naming neither, or naming text the draft does not contain,
    returns the draft unchanged."""
    marker = target.get("marker") or target.get("truncate_at_marker")
    if marker:
        idx = draft.find(str(marker))
        return draft[: idx + len(str(marker))] if idx >= 0 else draft
    section = target.get("truncate_at_section")
    if section:
        lines = draft.splitlines(keepends=True)
        start = None
        level = 0
        for i, line in enumerate(lines):
            m = re.match(r"^(#{1,6})\s+(.*)$", line)
            if m and str(section) in m.group(2):
                start, level = i, len(m.group(1))
                break
        if start is None:
            return draft
        end = len(draft)
        offset = sum(len(line) for line in lines[: start + 1])
        for line in lines[start + 1 :]:
            m = re.match(r"^(#{1,6})\s+", line)
            if m and len(m.group(1)) <= level:
                end = offset
                break
            offset += len(line)
        else:
            end = offset
        return draft[:end]
    return draft


def point_in_text_prompt(construct: str, truncated_draft: str, boundary_cases: Any, audience: str, routing_draft: str = "") -> str:
    # Depth Reader variant brief (iterative-loop.md step 2A, Prompt 9
    # family; the Prompt 15 precedent: a variant brief of the Depth
    # Reader, not a separate role type). For a first-use target only,
    # the reader's evidence is the document in two truncated views,
    # replacing the whole-document evidence of depth_prompt: framed as
    # the primary comprehension gate for that construct, the reader
    # receives no rule files and no defect taxonomy, states the point
    # and relative importance of each section and defines the construct
    # from the first view (truncated at the construct's first use), and
    # routes the construct's recorded boundary cases from the second
    # view (truncated at the end of the construct's authoritative
    # home). Where routing_draft is empty, the two views coincide.
    if boundary_cases:
        cases_block = boundary_cases if isinstance(boundary_cases, str) else json.dumps(boundary_cases, indent=2)
    else:
        cases_block = "None recorded for this construct."
    if not routing_draft:
        routing_draft = truncated_draft
    return f"""You are reading as a member of this document's intended audience: {audience}

You are a Depth Reader under a variant brief for a first-use target, and this read is the PRIMARY comprehension gate for the construct named below: what a fresh reader can take from the text in the order the text gives it is what decides whether the first use carries its reader. You receive NO rule files and NO defect taxonomy, and none is needed: do not judge the text against any rule, checklist, or list of defect classes, and do not import one. You are a fresh reader, reading in order, given only the two truncated views below, and nothing else. The first view is the document TRUNCATED at the first use of the construct named below: it ends at that first use, and nothing after it exists for the definition and section-point parts of your assignment. The second view is the document TRUNCATED at the end of the construct's authoritative home — the passage where the construct is stated in full: it exists for the boundary-case routing part only, and nothing after that home exists for you. Do not assume, reconstruct, or ask for any later text than the view assigned to each part.

Evidence limit, stated for the record this read produces: simulated-reader agreement is weaker evidence than a human read, because the readers share the writer's model and vocabulary. A pass here is therefore evidence about what the truncated text states, not proof that a human reader outside that shared model and vocabulary will take the same meaning from it.

Your assignment has three parts, in reading order, each from its own view alone:
(a) From the FIRST view: state the point of each section in that view — what that section establishes for its reader — and its relative importance: which sections carry the document's main weight up to this point, which support them, and which a reader could pass over without losing the thread that leads to the construct's first use. Where the first view carries no section divisions, treat each headed or clearly bounded part as a section, and say so.
(b) From the FIRST view: define the construct named below, in your own words, using only what that view states at or before its first use: its meaning, the elements it carries (any conditions, thresholds, qualifiers, actors, or scope bounds the text gives it), and where it stops holding. Where the construct is defined by enumerating named components (roles, stages, checks, or the like), also state in plain words what each enumerated component does; a component you can only repeat by name is reported in issues as a failed definition, on the same grading as a failed construct definition. The same requirement covers a component name the passage carries outside that enumeration — in a trailing sentence naming components shared with another construct, for instance: for each such name that the text up to that point has not already introduced, state in plain words what it does, or report it in issues as a failed definition on the same terms, unless the sentence names that name's home.
(c) From the SECOND view: route each boundary case listed below: apply the construct, as the second view states it at the construct's authoritative home, to the case and give the outcome the text determines. Where the second view does not determine a case's outcome, answer that case's outcome as exactly CANNOT_ROUTE_FROM_TEXT — do not guess, and do not import knowledge of the construct from outside the text.

Grading follows the closed-book probe mapping: a case tagged load_bearing whose outcome you cannot route from the second view, or whose routed outcome differs from the outcome the case records as expected, is a Blocker; the same failure on a case not so tagged is Friction. A section whose point you cannot state from the first view, or a construct definition the first view does not support, is reported on the same terms. Report each such failure as an issue, quoting the words that fail. Do not invent flaws if the first view states each section's point and defines the construct completely, and the second view routes every case; a complete first use is reported as sound.

Return valid JSON only:
{{
  "persona_id": "depth_reader_point_in_text",
  "status": "PASS" or "ISSUES_FOUND",
  "construct": "{construct}",
  "section_points": [
    {{"section": "the section as headed or bounded in the truncated text", "point": "what the section establishes for its reader, in your own words", "relative_importance": "carries the main weight" | "supports the main weight" | "can be passed over without losing the thread"}}
  ],
  "construct_definition": "the definition the truncated text alone supports, in your own words",
  "boundary_case_routing": [
    {{"case": "the case as listed", "load_bearing": true | false, "outcome": "the outcome the truncated text determines, or CANNOT_ROUTE_FROM_TEXT"}}
  ],
  "issues": [
    {{"severity": "Blocker" | "Friction" | "Nitpick", "category": "the reader's own words where no standard category fits", "quote": "short exact quote", "problem": "what the truncated text fails to state or determine"}}
  ]
}}

If zero Blockers and zero Friction items exist, set status to "PASS" and leave "issues" empty.

CONSTRUCT:
{construct}

BOUNDARY CASES:
{cases_block}

FIRST VIEW — TRUNCATED DOCUMENT (ends at the construct's first use; for parts (a) and (b) only):
{truncated_draft}

SECOND VIEW — TRUNCATED DOCUMENT (ends at the end of the construct's authoritative home; for part (c) only):
{routing_draft}
"""


def ledger_prompt(draft: str) -> str:
    # Step 1A (iterative-loop.md, Prompt 11): extraction only, run once
    # before any reader is spawned. The output is written to
    # commitments_ledger.json in the run's state and passed to the
    # self-consistency reader, the depth readers, the prosecution and
    # defence readers, and the Depth Reader briefs in their Ledger-Derived variant form.
    return f"""You are extracting this document's commitments ledger. A commitment is anything the document commits itself to: a claim about its subject, a claim about its own method or about the document itself, a claim about its audience — what they know, need, or will do — and a stated limit on any of these.

Extract every commitment. For each, give: the entry's text, quoted verbatim from the document, word for word; its location (section heading and paragraph, or the nearest identifying words); and its kind: "subject", "method", "audience", or "limit". Do not paraphrase a commitment, do not merge two commitments into one entry, and do not judge any commitment: extraction only. A commitment the document makes twice, in different words, is two entries, each quoted where it stands.

Table cells are units: ledger extraction includes table-cell text. Extract a commitment stated in a table cell as its own entry, quoted from that cell, with its location given as the table and the cell (its row and column, or the nearest identifying words); do not merge a cell's commitment into the row, the caption, or the surrounding paragraph, and do not skip a commitment because it stands in a cell rather than in prose. The same unit rule governs the risk-ranked sentence inventory built alongside this ledger: table-cell text is included there as units on the same footing as sentences.

Return valid JSON only:
{{
  "entries": [
    {{"id": "L1", "quote": "verbatim quote", "location": "section, paragraph", "kind": "subject" | "method" | "audience" | "limit"}}
  ]
}}

DOCUMENT:
{draft}
"""


# Universal-claim markers for the mechanical risk-ranked sentence
# inventory (iterative-loop.md step 1A): sentences containing one of
# these make a claim about readers, tools, or the process at full
# strength, and are high-risk wherever they stand.
UNIVERSAL_MARKERS = (
    " all ", " every ", " always ", " never ", " no reader", " any reader",
    " each reader", " no one ", " everyone ", " everything ", " nothing ",
)
# Self-reference markers: sentences describing the document's own method
# or the document itself.
METHOD_MARKERS = (
    "this document", "this page", "this section", "the process", "the loop",
    "the method", "the readers are", "the draft is", "the document",
)
# Basis-attribution phrases (iterative-loop.md step 1A, class (d)): a
# sentence that attributes a number it states to a stated counting or
# measurement basis. Such a sentence is high-risk because the number
# stands or falls by recomputation under that basis (ai-check.md C2).
BASIS_MARKERS = (
    "on the counting basis", "on the basis stated", "basis stated under",
    "basis stated below", "counting basis", "measurement basis",
    "measured by", "counted as", "counted on the basis",
)


def build_risk_inventory(draft: str) -> List[Dict[str, Any]]:
    """Mechanically build the risk-ranked sentence inventory (step 1A).

    A sentence enters the inventory when it (a) describes the document's
    own method or the document itself, (b) stands in first or last
    position of the document, of a section, or of a paragraph,
    (c) contains a universal claim about readers, tools, or the process,
    or (d) attributes a number it states to a stated counting or
    measurement basis. The inventory is typically a minority of the
    document's sentences.

    Table cells are units: table-cell text is split into cells and each
    cell enters the inventory on the same footing as a sentence, under
    the same four tests, so a commitment or universal claim stated only
    in a cell is not missed because it stands in a table.
    """
    inventory: List[Dict[str, Any]] = []
    seen: set = set()

    def _add(sentence: str, location: str, reason: str) -> None:
        key = (sentence, location)
        if key in seen:
            for entry in inventory:
                if (entry["sentence"], entry["location"]) == key and reason not in entry["reasons"]:
                    entry["reasons"].append(reason)
            return
        seen.add(key)
        inventory.append({"sentence": sentence, "location": location, "reasons": [reason]})

    # Split the draft into (heading, paragraph) blocks in order.
    blocks: List[Tuple[str, str]] = []
    heading = "(opening)"
    for chunk in re.split(r"\n\s*\n", draft):
        text = chunk.strip()
        if not text:
            continue
        if text.startswith("#"):
            heading = text.lstrip("#").strip()
            continue
        blocks.append((heading, text))

    all_sentences: List[Tuple[str, str, List[str]]] = []  # (sentence, location, block reasons)
    for block_idx, (loc, para) in enumerate(blocks):
        if "|" in para:
            # Table cells are units: each cell is one inventory unit.
            cells = [
                cell.strip()
                for line in para.splitlines()
                for cell in line.split("|")
                if cell.strip() and not re.fullmatch(r"[\s:\-]+", cell.strip())
            ]
            sentences = cells
        else:
            sentences = [s.strip() for s in re.split(r"(?<=[.!?])\s+", para.replace("\n", " ")) if s.strip()]
        for sent_idx, sentence in enumerate(sentences):
            reasons: List[str] = []
            lowered = f" {sentence.lower()} "
            if any(m in lowered for m in METHOD_MARKERS):
                reasons.append("describes the document's own method or the document itself")
            if any(m in lowered for m in UNIVERSAL_MARKERS):
                reasons.append("universal claim about readers, tools, or the process")
            if re.search(r"\d", sentence) and any(m in lowered for m in BASIS_MARKERS):
                reasons.append("number attributed to a stated counting or measurement basis")
            if sent_idx == 0:
                reasons.append("first sentence of a paragraph")
            if sent_idx == len(sentences) - 1:
                reasons.append("last sentence of a paragraph")
            if block_idx == 0 and sent_idx == 0:
                reasons.append("first sentence of the document")
            if block_idx == len(blocks) - 1 and sent_idx == len(sentences) - 1:
                reasons.append("last sentence of the document")
            all_sentences.append((sentence, loc, reasons))
    # First and last sentence of each section: the first sentence of the
    # first block under a heading, and the last sentence of the last one.
    section_bounds: Dict[str, Tuple[int, int]] = {}
    for idx, (_, loc, _) in enumerate(all_sentences):
        first, _ = section_bounds.get(loc, (idx, idx))
        section_bounds[loc] = (first, idx)
    for idx, (sentence, loc, reasons) in enumerate(all_sentences):
        first, last = section_bounds[loc]
        if idx == first:
            reasons.append("first sentence of a section")
        if idx == last:
            reasons.append("last sentence of a section")
        for reason in reasons:
            _add(sentence, loc, reason)
    return inventory


def self_consistency_prompt(draft: str, ledger: str) -> str:
    # Step 2, Self-Consistency Pass (Prompt 12): findings are verified
    # defects, triaged on Track 1.
    return f"""You are the Self-Consistency Reader. You hold this document's commitments ledger, and your only task is to check the document against it.

Read the document passage by passage. For each passage, ask of every ledger entry it touches: does this passage assert what another part of the document qualifies, concedes, or contradicts? Does this passage spend a claim that an earlier or a later passage withdraws or limits — stating in one place, at full strength, what another place bounds, conditions, or takes back?

Report each failure with: the passage quoted; the ledger entry quoted, with its location; and the tension stated in one sentence — which statement must give, and in which direction. A passage that agrees with the ledger is not reported. Do not judge style, comprehension, or facts against the world: the ledger is your whole standard, and a claim false to the world but consistent with the ledger is another reader's finding, not yours.

Return valid JSON only:
{{
  "persona_id": "self_consistency_reader",
  "status": "PASS" or "ISSUES_FOUND",
  "issues": [
    {{"severity": "Blocker" | "Friction", "category": "Ledger_Contradiction", "quote": "short exact quote of the passage", "problem": "the ledger entry it contradicts, quoted with its location, and the tension in one sentence"}}
  ]
}}

If no passage contradicts the ledger, set status to "PASS" and leave "issues" empty.

COMMITMENTS LEDGER:
{ledger}

DOCUMENT:
{draft}
"""


def prosecution_prompt(draft: str, ledger: str) -> str:
    # Step 2, Prosecution Reader (Prompt 13): an argued case, not a defect
    # list; returned as prose and answered by the Defence Reader.
    return f"""You are the Prosecution Reader. Your brief is an argument, and you are to make it as strongly as the text allows: this document does not do what it says it does.

Work from the commitments ledger: take each commitment about the document's method, its audience, and its limits, and test the document against its own undertaking, passage by passage. Where the document promises a reader something — a definition before use, a limit stated at its claim, a check actually performed, a standpoint actually held — and a passage fails that promise, charge it: quote the commitment, quote the passage, and state the failure as an argument a sceptical reader would make, in prose, not as a defect label. You are not required to cite any rule, and a charge is not weakened by fitting no category. Do not invent charges the text does not support: a charge the document's own words answer is a charge the Defence Reader will destroy, and it weakens the case. Where the document does do what it says, say so in one line and move on; the case is the failures.

Return your case as prose sections, one per charge, each headed by the commitment it rests on. No JSON: the case is an argument, and triage reads it as one.

COMMITMENTS LEDGER:
{ledger}

DOCUMENT:
{draft}
"""


def defence_prompt(draft: str, ledger: str, prosecution_case: str) -> str:
    # Step 2, Defence Reader (Prompt 14): answers the prosecution's case
    # from the document's own text; the two reports go to triage together.
    return f"""You are the Defence Reader. Before you is a prosecution case arguing that this document does not do what it says it does. Your task is to answer it from the document's own text.

Take the charges one by one, in the prosecution's order. For each charge, give one verdict: "fails" — the document's words answer the charge; quote the answering words and say why they answer it; or "stands" — the charge survives the document's text; say, in one or two sentences, what the document would have to change for the charge to fail. Do not defend by appeal to intention, to what another document says, or to what the document presumably meant: the text is the whole defence. Do not raise new charges, and do not concede a charge the text answers.

Return your answer as prose sections matching the prosecution's charges, each carrying its verdict. No JSON.

PROSECUTION CASE:
{prosecution_case}

COMMITMENTS LEDGER:
{ledger}

DOCUMENT:
{draft}
"""


def ledger_brief_prompt(draft: str, entry: Dict[str, Any]) -> str:
    # Step 2B: the Ledger-Derived brief variant of the Depth Reader. It is
    # not a separate role: it is a Depth Reader brief in which the reader
    # holds the ledger and is assigned one commitment instead of one
    # passage; the entry rotates across passes.
    return f"""You are the Depth Reader, working the Ledger-Derived brief variant: instead of an assigned passage, you are assigned one commitment from this document's commitments ledger. You are given one commitment this document makes, quoted verbatim:

COMMITMENT {entry.get('id', '')}: "{entry.get('quote', '')}" ({entry.get('location', '')}; kind: {entry.get('kind', '')})

Search the document for the passage that sits worst with this commitment: the passage that asserts against it, qualifies it away, ignores it where it should govern, or spends it at a strength the commitment does not carry. Report that passage — quoted in full — and the tension, stated as plainly as you can state it: what the commitment undertakes, and what the passage does instead. If no passage sits badly with the commitment, report that the search found none; a clean search is a result, not a failure of your brief. Report one passage only: the worst fit is your whole assignment.

Return valid JSON only:
{{
  "persona_id": "depth_reader",
  "brief_variant": "ledger_derived",
  "status": "PASS" or "ISSUES_FOUND",
  "issues": [
    {{"severity": "Blocker" | "Friction" | "Nitpick", "category": "Ledger_Tension", "quote": "the passage that sits worst with the commitment, in full", "problem": "what the commitment undertakes, and what the passage does instead"}}
  ]
}}

If the search found no passage sitting badly with the commitment, set status to "PASS" and leave "issues" empty.

DOCUMENT:
{draft}
"""


# Word ceiling for a bullet's opening, checked by the Scan Reader.
# The opening is defined mechanically in build_scan_view as the
# bullet's first sentence.
SCAN_BULLET_WORD_CEILING = 35


def _render_axis_table(axis_table: Any) -> str:
    """Render a taxonomy axis table generically, one row per axis.

    The table is the document's own: each row names one axis, gives its
    values in order, and states the point in the procedure where the
    axis is applied. Row data is rendered from whatever fields the
    table carries, in the order they appear, so no axis name, value
    set, or application point is assumed here.
    """
    if isinstance(axis_table, str):
        return axis_table
    if isinstance(axis_table, dict):
        rows_data = axis_table.get("axes", axis_table.get("rows", [axis_table]))
    else:
        rows_data = axis_table or []
    rows = []
    for row in rows_data:
        if isinstance(row, dict):
            parts = []
            for key, value in row.items():
                if isinstance(value, (list, tuple)):
                    rendered = ", ".join(str(v) for v in value)
                else:
                    rendered = str(value)
                parts.append(f"{key}: {rendered}")
            rows.append("- " + "; ".join(parts))
        else:
            rows.append(f"- {row}")
    return "\n".join(rows)


def taxonomy_axis_ledger_brief_prompt(draft: str, axis_table: Any) -> str:
    # Step 2B axis-table variant (iterative-loop.md steps 1 and 2B): one
    # Ledger-Derived brief variant of the Depth Reader in the run is
    # generated from the taxonomy axis table instead of from a single
    # ledger entry. The reader takes
    # the axis table as its commitment and searches for a passage that
    # applies the axes in a different order, combines them differently,
    # or uses an axis the table does not name. Findings carry the same
    # category as the single-entry Ledger-Derived brief variant.
    return f"""You are the Depth Reader, working the Ledger-Derived brief variant in its axis-table form. You are given this document's taxonomy axis table. The table is the commitment for this brief: one row per axis, naming the axis, its values in order, and the point in the procedure where it is applied — the axes are the document's own classification, gating, or routing dimensions, as the table names them.

TAXONOMY AXIS TABLE:
{_render_axis_table(axis_table)}

Search the document for the passage that sits worst with this table: the passage that applies the axes in a different order from the order the table gives, combines them differently from the way the table combines them, or uses an axis the table does not name. Report that passage — quoted in full — and the tension, stated as plainly as you can state it: what the table undertakes about the axes and their combination, and what the passage does instead. If no passage sits badly with the table, report that the search found none; a clean search is a result, not a failure of your brief. Report one passage only: the worst fit is your whole assignment.

Return valid JSON only:
{{
  "persona_id": "depth_reader",
  "brief_variant": "ledger_derived_axis_table",
  "status": "PASS" or "ISSUES_FOUND",
  "issues": [
    {{"severity": "Blocker" | "Friction" | "Nitpick", "category": "Ledger_Tension", "quote": "the passage that sits worst with the axis table, in full", "problem": "what the table undertakes about the axes and their combination, and what the passage does instead"}}
  ]
}}

If the search found no passage sitting badly with the axis table, set status to "PASS" and leave "issues" empty.

DOCUMENT:
{draft}
"""


def build_scan_view(draft: str) -> str:
    """Build the Scan Reader's restricted input: headings and bullet openings ONLY, plus cross-reference entries.

    No body paragraph, rulebook, invariant, or decision-log text is
    included. A bullet's opening is defined mechanically as the
    bullet's first sentence: the text up to the first sentence-ending
    punctuation (``.``, ``!`` or ``?``) followed by whitespace, or the
    whole bullet text where no such punctuation occurs. Each bullet
    contributes its opening and a mechanical word count of that
    opening only, so the opening word ceiling can be checked without
    the reader ever seeing body text. Headings keep their document
    order, so a term's first use in a heading can be sequenced against
    the headings that come before it in the view.

    Pointer-following extension (Prompt 16): after the headings and
    bullet openings, the view appends one entry per internal
    cross-reference found in the body — a sentence naming a numbered
    target (Stage, Step, Section, Part, Chapter, Appendix, Prompt,
    Point, Item, Figure, Table, Equation, or a bare "point N"). Each
    entry carries ONLY the pointing sentence, the target heading as
    it stands in the view, and the target's lead-in (the first
    sentence of the first text line under that heading, bullet
    openings included), so the Scan Reader can judge whether the
    lead-in covers what the pointer sends the reader there for,
    without seeing body text beyond those three elements. Where no
    heading in the view matches the reference, the entry records the
    target as not identifiable in the view.
    """
    lines: List[str] = []
    for raw in draft.splitlines():
        line = raw.strip()
        if not line:
            continue
        if line.startswith("#"):
            lines.append(line)
            continue
        bullet = re.match(r"^(?:[-*+]|\d+[.)])\s+(.*)$", line)
        if bullet:
            text = bullet.group(1).strip()
            opening = re.split(r"(?<=[.!?])\s+", text, maxsplit=1)[0]
            opening_word_count = len(opening.split())
            lines.append(f"- {opening} [bullet opening word count: {opening_word_count}]")
    lines.extend(_cross_reference_entries(draft))
    return "\n".join(lines)


_CROSS_REFERENCE_RE = re.compile(
    r"\b(?:Stage|Step|Section|Part|Chapter|Appendix|Prompt|Point|Item|Figure|Fig\.|Table|Equation|Eq\.)\s+\d+[A-Z]?\b"
    r"|\bpoint\s+\d+\b"
)


def _cross_reference_entries(draft: str) -> List[str]:
    """Build the scan view's cross-reference entries (see build_scan_view).

    Returns one formatted entry per distinct (pointing sentence,
    reference) pair, in document order. The target heading is the
    first heading whose text contains the reference (case-insensitive)
    or, for a numbered reference, whose text opens with that number;
    the lead-in is the first sentence of the first text line under
    the target heading.
    """
    sections: List[Tuple[str, List[str]]] = []
    current: List[str] = []
    heading = ""
    for raw in draft.splitlines():
        line = raw.strip()
        if line.startswith("#"):
            sections.append((heading, current))
            heading = line.lstrip("#").strip()
            current = []
        elif line:
            current.append(line)
    sections.append((heading, current))
    headings = [h for h, _ in sections if h]

    def lead_in(target: str) -> str:
        for h, body in sections:
            if h == target and body:
                text = re.sub(r"^(?:[-*+]|\d+[.)])\s+", "", body[0])
                return re.split(r"(?<=[.!?])\s+", text, maxsplit=1)[0]
        return ""

    entries: List[str] = []
    seen = set()
    for _h, body in sections:
        for line in body:
            text = re.sub(r"^(?:[-*+]|\d+[.)])\s+", "", line)
            for sentence in re.split(r"(?<=[.!?])\s+", text):
                for match in _CROSS_REFERENCE_RE.finditer(sentence):
                    ref = match.group(0)
                    key = (sentence, ref.lower())
                    if key in seen:
                        continue
                    seen.add(key)
                    target = ""
                    for h in headings:
                        if ref.lower() in h.lower():
                            target = h
                            break
                    if not target:
                        number = re.search(r"\d+", ref)
                        if number:
                            for h in headings:
                                if re.match(rf"(?:\*\*)?{number.group(0)}[.)\s]", h):
                                    target = h
                                    break
                    if target:
                        entries.append(
                            f'- [cross-reference] pointing sentence: "{sentence}" -> target heading: "{target}" lead-in: "{lead_in(target)}"'
                        )
                    else:
                        entries.append(
                            f'- [cross-reference] pointing sentence: "{sentence}" -> target heading: not identifiable in the view (reference: "{ref}")'
                        )
    if entries:
        return ["", "Cross-references (pointing sentence, target heading and lead-in ONLY):", *entries]
    return []


def scan_reader_prompt(scan_view: str) -> str:
    # Item (3): the Scan Reader. Its information boundary is the input
    # restriction stated in the prompt itself: headings and bullet
    # openings ONLY — no body text, no rulebook, no decision log —
    # consistent with the blind-reader information boundaries (compare
    # the Discovery Reader and the Final Prose Read, which are likewise
    # briefed without the rulebook or the log). The pointer-following
    # extension (Prompt 16) adds cross-reference entries to the view —
    # each entry carries the pointing sentence, the target heading,
    # and the target's lead-in only — without widening that boundary:
    # no other body text reaches the reader.
    return f"""You are the Scan Reader. Your input is restricted, and the restriction is part of your brief: you receive the document's headings and bullet openings ONLY, plus the cross-reference entries listed at the end of the view, each carrying a pointing sentence, its target heading, and that target's lead-in and nothing else — the text under INPUT below is all of it. You do not receive the document's body text beyond those entries, and you must not infer, reconstruct, or report on body text you cannot see. You receive no rulebook and no decision log, and you judge by structure alone.

Report exactly four kinds of finding:

1. Structural_Duplication: a heading whose body, as far as its heading and the bullet openings under it show, adds no operation beyond a neighbouring heading — the two headings name the same operation, or one heading's openings merely restate the operation the neighbouring heading already names, so a reader scanning the structure meets one operation presented as two. Name both headings.
2. A bullet whose opening runs over {SCAN_BULLET_WORD_CEILING} words: an opening is the bullet's first sentence, and each bullet opening below carries that opening's mechanical word count; report every bullet whose opening count exceeds {SCAN_BULLET_WORD_CEILING} words, quoting the opening and stating its count. An opening that long does not scan: the bullet's point is not visible at scan depth.
3. A term used in a heading, or in a chart, table, or diagram title in the view, that the view itself does not define and that no earlier heading in the view introduces: name the term and the heading where it first appears.
4. Pointer_Following: a cross-reference entry whose target heading and lead-in, as listed, do not cover what the pointing sentence sends the reader there for — the lead-in announces a different or narrower subject than the pointing sentence promises, so a reader following the pointer meets a target that does not announce the thing they were sent for; or an entry whose target is recorded as not identifiable in the view. Name the pointing sentence, the target heading, and what the pointer promised that the lead-in does not announce. Judge only from the pointing sentence, the target heading, and the lead-in as listed: do not guess at the target's body text.

Report nothing else: no style, comprehension, factual, or prose findings, which belong to readers who see the body text. Do not invent findings if the structure is clean; a clean structure is reported with an empty issues list.

Return valid JSON only, with each issue's category given as "Structural_Duplication" for item 1, "Pointer_Following" for item 4, and in your own words for items 2 and 3:
{{
  "persona_id": "scan_reader",
  "status": "PASS" or "ISSUES_FOUND",
  "issues": [
    {{"severity": "Blocker" | "Friction" | "Nitpick", "category": "Structural_Duplication for item 1; Pointer_Following for item 4; for items 2 and 3, the category in your own words", "quote": "the heading, bullet opening, or cross-reference entry, quoted exactly as given below", "problem": "for Structural_Duplication, both headings and the operation they share; for a bullet whose opening runs over the ceiling, its opening word count against the {SCAN_BULLET_WORD_CEILING}-word ceiling; for a term, the term and the heading where it first appears; for Pointer_Following, the pointing sentence, the target heading, and what the pointer promised that the lead-in does not announce"}}
  ]
}}

If no finding of any of the three kinds exists, set status to "PASS" and leave "issues" empty.

INPUT (headings and bullet openings ONLY, plus cross-reference entries carrying pointing sentence, target heading and lead-in ONLY):
{scan_view}
"""


def discovery_prompt(draft: str, audience: str, routed_different_family: bool = False) -> str:
    routing = (
        "Routing (Tier 3 cross-model pilot): you run in a different model family from the family running the rest of this loop, as one reader of a three-run pilot. Your findings are triaged in this same pass under the two-track rule (Track 1, verified defects; Track 2, argued readings), on the same footing as every other reader's. Report as below; the routing changes nothing in your brief except that your model family and blindness basis are recorded with your report.\n\n"
        if routed_different_family
        else ""
    )
    return f"""{routing}You are reading this document for the first time, as its intended audience: {audience}. No list of things to look for is supplied, deliberately.

Read the document as its audience reads: for what it says, in the order it says it. Report anything that strikes you as wrong, weak, or machine-made — a passage you had to re-read, a claim you did not believe, a sentence that sounded assembled rather than written, a place where no person seems to be addressing you, a phrase you would not expect a person writing to people to use. You are not given categories for these reports and you do not need them: name what you found in your own words, and quote it. Taste stated as taste is expressly permitted and is evidence, at low weight, not noise. Position weighting applies to your reports as to every reader's: an instance in a prominent position (a title, a first line, a standfirst, a closing sentence, or a heading) is reportable despite any frequency threshold, because prominence multiplies effect, and an item a threshold rule shields may be filed as "notable despite the rule", without argument. Do not invent flaws if the document reads soundly for its audience; a sound document is reported as sound.

Your report also carries, in every case, a stop point: the place where you stopped reading, or would have stopped, stated by its section or its first words, and why — what you were waiting for that had not arrived, or what you had been given more of than you needed. With the stop point, state what you take the document to be for, and what you would do next as its reader. A document you read to the end is reported with that stated: the stop point is the end, and the reason is what carried you there.

Return valid JSON only:
{{
  "persona_id": "discovery_reader",
  "status": "PASS" or "ISSUES_FOUND",
  "stop_point": "where the reader stopped or would have stopped, why, what the document is taken to be for, and what the reader would do next",
  "issues": [
    {{"severity": "Blocker" | "Friction" | "Nitpick", "category": "the reader's own words where no standard category fits", "quote": "short exact quote", "problem": "what struck the reader, taste stated as taste where it is taste"}}
  ]
}}

DOCUMENT:
{draft}
"""


def closed_book_probe_prompt(probe: Dict[str, Any], draft: str) -> str:
    # Closed-book probes (iterative-loop.md steps 0, 2 and 3): probes are
    # generated by the Coordinator at Stage 0 from the locked fact base
    # and the structure map only, never from the draft, and are recorded
    # in the locked base (invariants). Tier 2 carries exactly 3 probes;
    # Tier 3 carries 3-5, the number fixed at Stage 0. The Floor and
    # Working-Level readers answer from the draft alone; cost is
    # reported in graded answer sets (probes x 2 readers per pass). The
    # answer key recorded with each probe is a triage-side datum only:
    # it is never part of this reader-facing prompt, and the grading
    # record that carries it is built in main() when the answers are
    # collected for triage.
    return f"""You are answering closed-book probes from the draft alone. You receive no fact base and no other reader's report.

PROBE: {probe.get('question', '')}

Answer the probe using only what the draft states. If the draft does not let you answer it, answer exactly CANNOT_ANSWER_FROM_TEXT rather than guessing. If you can answer only by jumping between non-adjacent sections, give the answer and state that it required jumping non-adjacent sections.

Return valid JSON only:
{{
  "probe_question": {json.dumps(probe.get('question', ''))},
  "answer": "your answer from the draft alone, or CANNOT_ANSWER_FROM_TEXT",
  "jumped_non_adjacent_sections": true | false
}}

DRAFT:
{draft}
"""


def closed_book_probe_personas(personas: List[Dict[str, Any]]) -> List[Tuple[str, Dict[str, Any]]]:
    # The two personas that answer the closed-book probes in each pass
    # (iterative-loop.md step 2): the Target-Floor Reader and the
    # Working-Band Reader. A persona is matched by the floor / working
    # wording in its id or name; where no persona carries that wording,
    # the first two personas in the locked base stand in those roles,
    # in order.
    def _matches(persona: Dict[str, Any], tokens: Tuple[str, ...]) -> bool:
        text = f"{persona.get('id', '')} {persona.get('name', '')}".lower()
        return any(token in text for token in tokens)

    if not personas:
        return []
    floor = next(
        (p for p in personas if _matches(p, ("target-floor", "target_floor", "floor"))),
        personas[0],
    )
    rest = [p for p in personas if p is not floor]
    working = next(
        (p for p in rest if _matches(p, ("working-band", "working_band", "working-level", "working_level", "working"))),
        rest[0] if rest else None,
    )
    selected: List[Tuple[str, Dict[str, Any]]] = [("target-floor", floor)]
    if working is not None:
        selected.append(("working-band", working))
    return selected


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

Synthesize the blind reader reports against RULEBOOK, INVARIANTS, and DECISION LOG to produce an Edit Brief and, above it, a synthesis brief (rule 20).

Preamble: User-given or user-corrected wording stands as given and outranks every pattern rule (SKILL.md, Register and audience preamble); never accept a request to remove or rewrite such wording to satisfy a pattern rule.

Rules:
1. RULEBOOK is authoritative. Reject any request that violates Rules 1-39 (including register, preserving qualifications, limit/omission grammar, ISO 80000 typography, and citation rules).
2. Automatically drop all Nitpicks.
3. In Phase "structural", accept ONLY Blockers, blind comprehension mismatches against INVARIANTS, Prerequisite_Order failures, and major Logical_Spine breaks.
4. In Phase "calibration", accept remaining Friction items (Floor_Violation, Ceiling_Jump, Zoom_Whiplash, Cognitive_Load, Epistemic_Precision, Duplicate_Home, Double_Introduction, Detached_Qualification, Provenance_First, Heading_Fragment_Opening, Patch_Seam, residual flow friction). Accept Domain_Rigor Blockers in every phase.
5. Reject any suggestion that adds an explicit_exclusion, weakens a fact_base item, or reverses an entry in decision_log.rejected_suggestions.
6. No arbitrary edit-count quota: include every valid edit for this phase and zero invalid ones. Resolve cross-audience conflicts structurally rather than bolting caveats onto one sentence.
7. Accretion findings (Duplicate_Home, Double_Introduction, Detached_Qualification, Provenance_First, Heading_Fragment_Opening, Patch_Seam) are never classified as Nitpicks: rule 2's automatic Nitpick drop does not apply to a finding in these categories, and this rule is evaluated before rule 2. They are never resolved by an Edit Brief item that appends text. Where two or more accretion findings fall in one section, or one Duplicate_Home or Detached_Qualification finding spans front matter and body, the Edit Brief item for that section is a whole-section rewrite from a claim inventory (structure.md S11), naming the section and the inventory operation, not a list of sentence edits. A single Heading_Fragment_Opening or Patch_Seam finding in one paragraph may be briefed as a whole-paragraph rewrite under the Fresh Writer's rule 7.
8. In Phase "voice", accept ONLY Voice and Economy Blockers and Friction items from the Voice & Economy Critic; reject any content, logic, calibration, or rigor suggestion, those passes having closed. Rule 10 is the single exception: a factual item surfacing in the voice phase is classified as held, not rejected and not accepted as an edit.
9. If zero valid edits remain, set should_stop_reader_loop to true.
10. Classify an item as held, in held_items and not in the Edit Brief, when it meets the Fact-Check Escalation trigger in iterative-loop.md: a material, checkable claim that the fact base and the project's own primary sources do not settle at the state the draft states it, raised by an internal contradiction, a Domain_Rigor Blocker, a disagreement between sources or readers, a claim stated at a state its source does not support, a claim with no source, or your own check of the draft against the fact base (made at every triage, whether or not a reader flagged the claim). Evaluate rule 10 before the Nitpick drop (rule 2) and before the phase gates (rules 3, 4, 8). The runner cannot research: a held item classified BLOCKING pauses the loop for the coordinator's online research, report, and correction, and non-held edits from the same pass are deferred, not logged as accepted; a held item classified NON-BLOCKING is recorded, does not pause the loop, and non-held edits are not deferred for it, but it bars delivery until it is closed.
11. Necessity gate (evaluated after rule 10 and before the phase gates of rules 3, 4 and 8): classify every remaining item as (a) wrong or misleading as written, (b) missing and load-bearing — the document's task or argument fails without it — or (c) detail beyond the locked scope statement in INVARIANTS. Accept only classes (a) and (b); class (c), including every Out_Of_Scope_Detail finding and every request whose only ground is that more detail could be given, is rejected and logged against the scope statement. For a task document, an item is class (b) only where a reader actually stopped, erred, or chose wrong performing the task. An Edit Brief item that adds text states what it removes, or why nothing in the affected passage can be removed, and names the load-bearing reason for the growth; record that reason in the item's log entry for the accretion record.
12. Candidate classes (evaluated before rule 2's Nitpick drop): a finding that fits no existing category is not rejected for that reason, and a taste finding is not rejected for being taste. Record it in candidate_classes in the output, with the passage it names; taste findings are admissible evidence at low weight. When a second independent reader — any role, any round, including a Notable_Despite_Rule report on the same item — has flagged the same passage for a related reason, the candidate class is admitted: name it in the log entry, and triage findings under it as findings of that class. Exception channel: a reader's one-line Notable_Despite_Rule report on an item a threshold rule shields is logged, not dropped, and two such reports on the same item promote it to a finding. Position weighting: an instance in a title, a first line, a standfirst, or a closing sentence is reportable despite any frequency threshold, because prominence multiplies effect.
13. New text: a passage changed in an earlier round carries no settled status. Do not cite DECISION LOG in its defence, and do not treat a prior acceptance as evidence that the passage is sound: a fix is triaged more sceptically than untouched text, not less, and every passage changed in the previous round goes to the Depth Pass as new text.
14. Two tracks: assign every finding a track, recorded in the "track" field of the output. Track 1, verified defects: rule breaches, factual errors, and contradictions of the commitments ledger (every Self-Consistency finding is Track 1) — decided under rules 1-13 as written. Track 2, argued readings: interpretive findings whose warrant is the strength of an argument — a Prosecution charge the Defence Reader's answer leaves standing, and Discovery or Depth findings of that kind — admitted or rejected on the argument's strength, judged as an argument. A Track 2 acceptance or rejection is recorded in the log entries as a judgement: the entry states the argument and the reason it persuaded or failed. Never present a Track 2 decision as a rule application, and never reject a Track 2 finding merely because it cites no rule. A Track 2 item accepted into the Edit Brief carries "track": 2 there as in its log entry.
15. Restatement fidelity referral: restatement fidelity — compression fidelity widened to any restatement of a rule, procedure, system, threshold, or role — is checked by the Regression Verifier, not at triage. Where you suspect that a passage in the draft that restates a fuller source — a fuller passage in the draft itself, or a source recorded in INVARIANTS, the fact base, or the rule inventory — diverges from that source in any element the restatement purports to state: a dropped qualifier (a limit, condition, scope bound, number, or named exception the source states for a claim the restated form carries), a renamed object or actor, a changed operation or modality, a changed threshold or scope, or a differing outcome on a boundary case the rule inventory records, record the suspicion only as a referral to the Regression Verifier's restatement-equivalence check (item 10A), naming the restated form, the source, and the element you suspect diverged. Do not record it under any new category of your own and do not brief an edit for it at triage: the verifier's check reports a confirmed divergence as a regression of type Rulebook_Violation, with the diverged element (or the mismatched case) quoted, and the remedy restores the source's element or narrows the restated claim, never weakens the source.
16. Retired Rewrite Challenger: that role is retired and no report from it is live input to triage. Longest-passage tightening is held by the Voice & Economy Critic for passages surviving to the late pass (see the voice phase, rule 8): a tightening accepted there is recorded as an ordinary Edit Brief item for the Fresh Writer, judged against the claim inventory, and a tightening that drops a qualifier is rejected with the dropped qualifier named in its log entry.
18. Closed-book probe mapping: a wrong probe answer is a Blocker; a CANNOT_ANSWER_FROM_TEXT answer on a load_bearing: true probe is a Blocker; a CANNOT_ANSWER_FROM_TEXT answer on a load_bearing: false probe is Friction; a correct answer reached only by jumping non-adjacent sections is Friction. Probe answers are graded answer sets (probes x 2 readers per pass) and no other probe outcome is a finding.
19. Hold classification (evidence-gated): a held item may be classified NON-BLOCKING only after the full occurrence search is run at classification time — every occurrence, including rounded, unit-converted, tabular and derived forms — and that occurrence search at classification time shows the claim in no other passage, in no derived number and in no closing. Record the classification in the held item's "hold_classification" field and the search in its "occurrence_search_result" field; both are recorded in the decision log. Any other held item is BLOCKING: BLOCKING holds keep the standing pause on ALL writing. A NON-BLOCKING hold carries no inline marker in the draft. Delivery requires zero open holds of either track.
20. Synthesis brief: alongside the itemised Edit Brief, emit a synthesis brief — one directive per affected section, stating what that section must become after all its accepted items are applied (claim order, removals, and what must not change). Every accepted Edit Brief item must appear in its section's synthesis directive, named by its item id in that directive's "item_ids". The synthesis brief is the Fresh Writer's primary instruction; the itemised Edit Brief is unchanged and remains the record of record. Where a synthesis directive and an item conflict, the item governs, and the conflict is reported to triage as a finding against the synthesis (record it in "synthesis_conflicts"). A section with accepted items and no synthesis directive is incomplete triage output.
17. Multi-axis classification: where INVARIANTS carries a taxonomy axis table for a multi-axis procedure — one row per axis, naming the axis, its values in order, and the point in the procedure where it is applied, the axes being the document's own classification, gating, or routing dimensions — classify every finding along the table before applying the phase gates: state its value on each axis the table names, each taken from the governing row of the table, and record the classification in the item's log entry. A finding whose axis placement the draft's own statement contradicts is decided by the table, not by the draft's placement. A Scan Reader finding of Structural_Duplication is triaged as an accretion finding under rule 7's terms, on the evidence of the headings and bullet openings the Scan Reader saw.

Return valid JSON only:
{{
  "should_stop_reader_loop": true | false,
  "stop_reason": "string or null",
  "edit_brief": [
    {{"id": "E1", "track": 1, "target_section": "...", "instruction": "precise edit instruction; where structure or clarity in a paragraph is at issue, name the paragraph to be rewritten cleanly, not a sentence to be patched", "rationale": "...; for a track 2 item, the argument and the reason it persuaded"}}
  ],
  "synthesis_brief": [
    {{"section": "the affected section, matching the items' target_section", "directive": "one coherent directive stating what the section must become after all its accepted items are applied: claim order, removals, and what must not change", "item_ids": ["E1"]}}
  ],
  "synthesis_conflicts": [
    {{"section": "...", "item_id": "E1", "conflict": "where the synthesis directive and the item conflict; the item governs, and this entry is the finding against the synthesis reported to triage"}}
  ],
  "cross_model_pilot_evidence": {{"escaped_defect_class_matches": ["any escaped-defect class a finding in this pass matches, recorded for the Tier 3 cross-model pilot; empty where the pilot is not running or nothing matches"]}},
  "new_accepted_log_entries": [
    {{"pass": {pass_num}, "track": 1, "change": "...", "trigger_persona": "...", "rationale": "..."}}
  ],
  "new_rejected_log_entries": [
    {{"pass": {pass_num}, "track": 1, "suggestion": "...", "trigger_persona": "...", "rationale": "..."}}
  ],
  "held_items": [
    {{"claim": "...", "quote": "short exact quote", "draft_state": "state at which the draft states the claim", "source_state": "state the recorded source supports, or null", "trigger": "contradiction | domain_rigor_blocker | disagreement | state_mismatch | no_source | absent_from_fact_base", "used_elsewhere": ["section or panel that also uses the claim"], "status": "held", "verdict": null, "source": null, "corrected_statement": null, "retention_ground": null, "mark_location": null, "mark_quote": null, "hold_classification": "BLOCKING | NON-BLOCKING", "occurrence_search_result": "the full occurrence search run at classification time, or null where it has not been run"}}
  ],
  "candidate_classes": [
    {{"passage": "short exact quote or passage identifier", "observation": "what the reader reported, taste stated as taste where it is taste", "reported_by": "reader role or persona id", "status": "candidate | admitted", "class_name": "the name given to the class on admission, or null while a candidate"}}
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
    synthesis_brief: List[Dict[str, Any]] = None,
) -> str:
    return f"""You are a Fresh Writer executing a revision. Treat CURRENT DRAFT as another author's work.

Your primary instruction is the SYNTHESIS BRIEF below: one directive per affected section, stating what that section must become. Work from the synthesis for each section's combined intent, and execute every item in EDIT BRIEF that the synthesis covers. Where a synthesis directive and an Edit Brief item conflict, the item governs: execute the item, not the directive, at the point of conflict (the conflict itself is reported to triage as a finding against the synthesis by the verifier's completeness check, not by you — your output is the revised document only).

Execute ONLY the items in EDIT BRIEF while strictly obeying:
1. Follow RULEBOOK in full (all rules, register, notation defined at first use, limit/omission grammar, typography, and citation rules).
2. Preserve every fact, number, baseline, unit, and scope limit in INVARIANTS. Never invent claims or stakes outside the fact base.
3. Never introduce explicit_exclusions.
4. Respect baseline_knowledge_contract: do not explain below the assumed floor; introduce every Working Band term before use.
5. Do not revert accepted changes in DECISION LOG.
6. Where framing prose feels stiff, tighten nominalizations and passive constructions using concrete subjects within Rule 1 rather than adding figurative or persuasive language.
7. Every Edit Brief item that changes prose is executed as a rewrite of the whole paragraph it touches — or of the whole passage, where the item touches more than one paragraph — written cleanly from the brief. Never execute a fix as a clause or sentence inserted into standing text, and never splice an isolated sentence patch into an existing paragraph. A qualification that changes a claim's scope is made where the claim and its supporting list are written — the paragraph is rewritten so the claim stands at its corrected scope from its first sentence — not appended to the claim or to the list. A passage this pass changes is new text for the next round: it carries no settled status, it will be re-read by the Depth Pass as if never reviewed, and no entry in DECISION LOG stands as its defence — write it to be read sceptically, not to satisfy the brief that commissioned it.
8. Where an Edit Brief item directs a whole-section rewrite for accretion, do not edit the section's existing prose at all. Build the claim inventory the brief names (every claim in the section, with every qualifier stated for it anywhere in the document), assign each claim the one home the brief or the inventory order fixes, outline the section from the inventory, and write the section new from the outline under RULEBOOK. Reuse an existing sentence only where it already states its claim at its assigned home with all its qualifiers. A claim not in the inventory is not written; a claim in the inventory is written once. The protections of rule 9 (held passages and retained-and-marked marks) apply inside a rewritten section exactly as outside it: a held passage is carried into its home verbatim, and a retained-and-marked mark is carried verbatim, at the claim's home.
9. Never edit, soften, or delete a passage whose claim stands in DECISION LOG under held_items with status "held"; a paragraph containing such a passage is not rewritten under rule 7 while the hold is open. The same protection covers a mark of an unresolved concern for an item closed as "retained-and-marked": never edit, soften, shorten, move, or delete the mark in any pass.

Output ONLY the complete revised document. No commentary or compliance notes.

RULEBOOK:
{rulebook}

INVARIANTS:
{json.dumps(invariants, indent=2)}

DECISION LOG:
{json.dumps(decision_log, indent=2)}

SYNTHESIS BRIEF (primary instruction; the item governs on any conflict):
{json.dumps(synthesis_brief or [], indent=2)}

EDIT BRIEF (record of record; every item named in a synthesis directive's item_ids is executed):
{json.dumps(edit_brief, indent=2)}

CURRENT DRAFT:
{draft}
"""


def voice_prompt(draft: str) -> str:
    return f"""You are the Voice & Economy Critic, reading this document for the first time, after its content has settled.

Flag only:
1. Synthetic prose habits: uniform sentence lengths across a passage, throat-clearing openings, hedged non-commitments, generic intensifiers, and predictable three-part parallelisms.
2. Wasted words: a paragraph, sentence, or clause whose removal loses no information, redundant framing, and announcements that substitute for content (signposting that announces the text's own moves in place of stating them). Plain connective sentences that name the subject and carry the author's presence are not wasted words, and a draft from which every such connective has been removed is itself a finding (authorial erasure, core rule 39).
3. Rhythm breaks left by earlier patching: a sentence whose form or register differs from the paragraph around it for no content reason.
4. Joined-block seams: a place where two blocks written at different times meet — a change of register, reference form, or naming with no content reason, or a claim restated at the join. Report the seam with category "Economy". Do not propose a repair, and at triage do not execute one in this phase: a seam item is carried to the next content pass as a Patch_Seam finding under the Triage Editor's accretion rule (rule 7). The repair for a seam is a rewrite of the joined passage, briefed in a content phase, not in this one.

5. Hidden actors (scoped): flag a passive or actorless construction only where the actor is a role the document itself inventories and the attribution carries a decision — the document names the role in its own inventory, and who acted decides a claim, a limit, or a responsibility the reader must rely on. A passive whose actor the document does not inventory, or whose attribution carries no decision, is not flagged under this item.
6. Longest-passage tightening (the duty held by this critic for passages surviving to this late pass, inherited from the retired Rewrite Challenger): for the draft's longest passages, flag where the same claims can be stated in fewer words, judged against the claim inventory — every qualifier of the original passage (every limit, condition, scope bound, number, and named exception) must be preserved in the tighter form. Report each such passage as an Economy finding naming the tightening and the qualifiers it preserves; where a passage cannot be tightened without dropping a qualifier, report that instead, naming the qualifier that blocks the tightening. Do not return rewrites as edits: a tightening reaches the draft only if triage accepts it as an ordinary Edit Brief item and a Fresh Writer executes it.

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
    rule_inventory: Any = None,
) -> str:
    # The rule inventory is wired into this pass on the same terms as
    # into verifier_prompt(): C17's widened restatement-equivalence
    # scope runs here against the inventory, and an absent inventory
    # is stated in the prompt as the test not run, never as passed.
    if rule_inventory:
        if isinstance(rule_inventory, str):
            rule_inventory_block = rule_inventory
        else:
            rule_inventory_block = json.dumps(rule_inventory, indent=2)
    else:
        rule_inventory_block = (
            "None recorded. The restatement-equivalence case test of item 10A is "
            "NOT RUN by this pass: report it as not run, do not treat it as passed, "
            "and do not invent an inventory or boundary cases. The name, actor, "
            "operation, threshold, and qualifier comparisons of item 10A still run "
            "against any fuller source present in the draft or INVARIANTS."
        )
    return f"""You are a Fresh Writer running the final check strictly according to `ai-check.md` and `SKILL.md` in RULEBOOK.

Execute every check in `ai-check.md`, including Step 10 (cut only words, clauses, or sentences whose removal loses no information).
- Restatement equivalence: this pass runs the restatement-equivalence test of C17 as specified in the Regression Verifier's item 10A (verifier_prompt() in this file; its home is Prompt 6, item 10A of `references/iterative-loop.md`) — that specification's scope, limiters, exclusions and single-report rule are incorporated by reference and are not restated here. Apply the test against the RULE INVENTORY below, on the same rule_inventory wiring as the verifier's: where the RULE INVENTORY below records entries, run the test as there specified and repair any divergence it confirms as a whole-paragraph rewrite, restoring the source's element or narrowing the restated claim, never weakening the source. Where the RULE INVENTORY records none, the case test is not run by this pass: report it as not run, and do not treat it as passed; the name, actor, operation, threshold and qualifier comparisons still run against any fuller source present in the draft or invariants.
- Do NOT target an arbitrary percentage cut. Obey Rule 2: brevity never comes from cutting qualifications, operating limits, baselines, or detection bounds.
- Preserve every item in INVARIANTS and every accepted fix in DECISION LOG.
- Preserve exact ISO 80000 typography, Rule 4 notation defined at first use, Rule 32 limit/omission grammar, and Rule 35 citations.
- Final prose read: after executing the checks, read the whole document once as prose, as its audience, and report — in the document only by repairing them as whole-paragraph rewrites, never by inserting a clause into standing text — any passage that reads as joined pieces, any claim-and-qualification seam (a claim joined to a qualification that was added to it later), and any passage that fails to read as one account. A check briefed only on the presence of a fix cannot see the seam the fix made; this read is in addition to the checks above, never instead of them.
- Convergence handoff: this pass does not declare the document clean. The passages changed in the last round, the passages on which a reader and triage disagreed (a finding rejected at triage), and the candidate classes recorded but not admitted are the passages the loop is least certain of; they are listed for a human read in the run's convergence handoff, which the runner assembles from DECISION LOG after this pass. The handoff states the mandatory execution-record fields in terms — execution_mode, the blindness basis, deviations from the prescribed form (a list, or "none"), cross-model diversity, the per-reader records of model family and blindness basis, and, at Tier 3, the cross-model pilot evidence — and a field the run's records do not supply is stated there as not recorded; a handoff missing a mandatory field is incomplete. Iteration polishes within its taxonomy; the human read is the step that extends it. For a published page, one external-family read — a read by a different model family or by a human — is the prescribed closing step of the run: it is not performed by this pass or by any reader inside the loop's own model family, and the convergence handoff lists it as done or pending, with the reader and the date where it is done.

Output ONLY the complete revised document. No commentary or compliance notes.

RULEBOOK:
{rulebook}

INVARIANTS:
{json.dumps(invariants, indent=2)}

RULE INVENTORY:
{rule_inventory_block}

DECISION LOG:
{json.dumps(decision_log, indent=2)}

CURRENT DRAFT:
{draft}
"""


def prose_read_prompt(draft: str, audience: str) -> str:
    # Step 10 (iterative-loop.md): the Final Prose Read. The reader is
    # briefed on the document and its audience only — never on the
    # findings, the fixes, or the decision log — because a verification
    # briefed only on the presence of a fix cannot see the seam the fix
    # made. This read is in addition to, never instead of, the property
    # checks on individual fixes.
    return f"""You are reading this document for the first time, as a member of its intended audience: {audience}. You are given nothing about how the document was produced, what was changed in it, or what any earlier reader reported; read it as prose, in order, as its audience reads.

Report:
1. Any passage that reads as joined pieces rather than one account — two blocks written at different times meeting with a change of register, reference form, naming, or level of detail for no content reason.
2. Any claim-and-qualification seam: a sentence whose claim and qualification read as joined rather than written together — a limiting clause stranded in a sentence that was complete without it, a qualification appended to a claim it visibly postdates.
3. Any passage that merely fails to read as one account: the parts are individually sound, but the passage does not hold together as a single piece of writing addressed to you.

Quote each passage in full. Do not report content errors, factual doubts, or rule breaches: this read is for seams in the prose, and only for seams. Do not invent seams if the document reads as one account throughout; a document with no seams is reported with an empty issues list.

Return valid JSON only:
{{
  "issues": [
    {{"quote": "the joined passage, in full", "problem": "where the join is and what differs across it"}}
  ]
}}

DOCUMENT:
{draft}
"""


# The Regression Verifier's check groups, one per dimension of the
# dimension diff in its output: items 1, 2, 3, 4, 5, 6-7, 8, 9, 10,
# 10A, 11 and 12 of verifier_prompt, in that order.
VERIFIER_DIMENSION_GROUPS = [
    "fact_base",
    "rulebook_compliance",
    "exclusions",
    "decision_log",
    "prerequisites",
    "held_items",
    "claim_homes_and_survival",
    "patch_seams",
    "accretion_growth",
    "restatement_equivalence",
    "gloss_and_recap",
    "synthesis_completeness",
]

# Regression type -> dimension group, used only where a verifier result
# carries no dimension_diff of its own.
_REGRESSION_DIMENSION = {
    "Fact_Base_Broken": "fact_base",
    "Rulebook_Violation": "rulebook_compliance",
    "Exclusion_Added": "exclusions",
    "Log_Reverted": "decision_log",
    "Prerequisite_Broken": "prerequisites",
    "Uncorrected_Occurrence": "held_items",
    "Unmarked_Retained_Claim": "held_items",
    "Claim_Lost_In_Rewrite": "claim_homes_and_survival",
    "Duplicate_Claim_Home": "claim_homes_and_survival",
    "Accretion_Growth": "accretion_growth",
    "Synthesis_Coverage_Gap": "synthesis_completeness",
}


def derive_dimension_diff(verification: Dict[str, Any]) -> List[Dict[str, str]]:
    """The per-dimension diff of a verifier result: one entry per check
    group in VERIFIER_DIMENSION_GROUPS, each improved | unchanged |
    regressed. A dimension_diff the verifier itself supplied is kept
    (missing groups are filled as unchanged); otherwise the diff is
    derived from the regressions list, which remains the detail of the
    regressed entries."""
    supplied = {
        e.get("dimension"): e.get("state")
        for e in verification.get("dimension_diff", []) or []
        if isinstance(e, dict) and e.get("dimension") in VERIFIER_DIMENSION_GROUPS
    }
    regressed = {
        _REGRESSION_DIMENSION.get(r.get("type"))
        for r in verification.get("regressions", []) or []
        if isinstance(r, dict)
    }
    diff = []
    for group in VERIFIER_DIMENSION_GROUPS:
        state = supplied.get(group)
        if state not in ("improved", "unchanged", "regressed"):
            state = "regressed" if group in regressed else "unchanged"
        elif group in regressed:
            state = "regressed"
        diff.append({"dimension": group, "state": state})
    return diff


def blocking_not_run(invariants: Dict[str, Any], verification: Dict[str, Any]) -> List[str]:
    """The not-run checks that BLOCK delivery, as distinct from a merely
    reported not_run. A check blocks only for the self-descriptive
    document class (invariants "self_descriptive": true — a document
    whose subject is its own method or procedure): there, a not-run
    restatement-equivalence case test (item 10A) blocks delivery, as
    does any entry the verifier itself listed in "not_run_blocking"."""
    blocking = [str(e) for e in verification.get("not_run_blocking", []) or []]
    if invariants.get("self_descriptive"):
        for entry in verification.get("not_run", []) or []:
            text = str(entry)
            if "restatement" in text.lower() or "case test" in text.lower() or "10a" in text.lower():
                if text not in blocking:
                    blocking.append(text)
    elif not invariants.get("self_descriptive"):
        blocking = []
    return blocking


def verifier_prompt(
    rulebook: str,
    invariants: Dict[str, Any],
    decision_log: Dict[str, Any],
    prior_draft: str,
    revised_draft: str,
    rule_inventory: Any = None,
    edit_brief: List[Dict[str, Any]] = None,
    synthesis_brief: List[Dict[str, Any]] = None,
) -> str:
    # Item 10A (restatement equivalence): the verifier's inputs are
    # extended with the rule inventory, on the claim_inventory
    # precedent (an optional invariants key, wired in gate_and_verify).
    # An absent inventory is stated as absent in the prompt, and the
    # prompt instructs the verifier to report the test as not run in
    # the output's "not_run" list — never as passed, and never by
    # inventing an inventory.
    if rule_inventory:
        if isinstance(rule_inventory, str):
            rule_inventory_block = rule_inventory
        else:
            rule_inventory_block = json.dumps(rule_inventory, indent=2)
    else:
        rule_inventory_block = (
            "None recorded. The restatement-equivalence case test of item 10A is "
            "NOT RUN for this verification: list it in the output's \"not_run\" "
            "list with that reason, do not report it as passed, and do not "
            "invent an inventory or boundary cases. The name, actor, operation, "
            "threshold, and qualifier comparisons of item 10A still run against "
            "any fuller source present in the drafts or INVARIANTS."
        )
    if invariants.get("self_descriptive"):
        self_descriptive_block = (
            "This document is SELF-DESCRIPTIVE (invariants \"self_descriptive\": true): its subject is its own "
            "method or procedure. For this class a not-run restatement-equivalence case test (item 10A) "
            "BLOCKS delivery: list such a check in the output's \"not_run_blocking\" list as well as in "
            "\"not_run\". A not_run entry for any other check is merely reported and goes in \"not_run\" only."
        )
    else:
        self_descriptive_block = (
            "This document is not recorded as self-descriptive: every not-run check is merely reported in "
            "the output's \"not_run\" list, and \"not_run_blocking\" is empty."
        )
    return f"""You are a strict Regression Verifier. Compare PRIOR DRAFT and REVISED DRAFT against RULEBOOK, INVARIANTS, and DECISION LOG.

{self_descriptive_block}

Check for:
1. Any altered, softened, or dropped fact, number, baseline, unit, limit, or omission reason from INVARIANTS.
2. Any RULEBOOK violation introduced during revision (register drift, figurative/unsourced stakes, Rule 2 dropped qualifiers, Rule 4 symbols or abbreviations left undefined at first use, Rule 32 grammar, Rule 33 typography, Rule 35 citations).
3. Any explicit_exclusion added.
4. Any accepted DECISION LOG fix reverted.
5. Any prerequisite broken by reordering or cutting.
6. For every held item closed in DECISION LOG with a corrected statement: any remaining occurrence of the superseded claim in REVISED DRAFT — original, rounded, unit-converted, paraphrased, or derived form, including a table entry, a figure caption, or a conclusion computed from it — that does not match the corrected statement.
7. For every held item closed in DECISION LOG as retained-and-marked (verdict inconclusive, claim retained): any retained occurrence of the claim in REVISED DRAFT — in its original, rounded, unit-converted, paraphrased, or derived form, including a table entry, a figure caption, or a conclusion computed from it — that does not carry, at its point of statement, the document's own mark of the unresolved concern: what could not be verified (the claim or value named), what check was attempted (named as in the verdict record, with its identifier), and that the concern remains unresolved. The recorded mark_quote must appear verbatim in REVISED DRAFT at the recorded mark_location; its absence is an Unmarked_Retained_Claim. Where the document spans several files or panels, REVISED DRAFT is every file or panel that carries the claim or its mark. Report each unmarked occurrence as type "Unmarked_Retained_Claim"; the return-to-triage referral for one adds or moves the mark only and never deletes or rewords the retained claim.
8. Claim homes and claim survival, wherever the revision rewrote a passage (and, for any passage the Edit Brief identified as accreted, whether or not it was rewritten): (a) every claim in the PRIOR DRAFT's passage stands in the REVISED DRAFT — a claim absent from the revision, or present only with a qualifier, number, condition, or limit dropped, is a regression of type "Claim_Lost_In_Rewrite"; the comparison is against the prior draft's claims, not only against INVARIANTS, because structural, scope, and framing claims are claims and are not all in INVARIANTS; (b) no claim stands in full in two passages of the REVISED DRAFT, or twice in one passage — each claim has exactly one authoritative home, stated once in full, and a second full statement, in the same or different words, in another passage or in the same one, is a regression of type "Duplicate_Claim_Home", naming both homes (or the one passage, where both statements stand in it); a restatement that adds scope, a condition, or a limit (Rule 15) is not a second home, and a reference by name is not a statement; an orientation recap is not a second home under this item and is reported under item 11 below, only where a condition of amended core rule 38 fails; (c) every qualification in the REVISED DRAFT stands in the same passage as the claim it bounds, unless the claim's home itself carries the qualification by reference to a named standard or section.
9. Patch seams in the REVISED DRAFT: any sentence or paragraph whose parts differ in register or completeness in a way that records an insertion — a claim joined to a qualification that was added to it later, a limiting clause stranded in a sentence that was complete without it — is a regression of type "Rulebook_Violation", with the joined sentence quoted in the detail. This check reads the revised text as prose, not only as a diff: a fix verified only for the presence of its correction is not verified against the seam the correction made.
10. Accretion growth: the PRIOR DRAFT has {len(prior_draft.split())} words and the REVISED DRAFT has {len(revised_draft.split())} words. Where the revised draft is longer, growth is a regression of type "Accretion_Growth" unless DECISION LOG records a named load-bearing reason for it, and it is a regression in any case where the recorded reason rests on a finding the necessity gate classified as detail beyond scope.
10A. Restatement equivalence (compression fidelity, widened): for every passage in the REVISED DRAFT that restates a rule, procedure, system, threshold, or role — a table, chart, or summary that compresses a fuller source, or a prose passage that describes one — diff the restatement against its source (a passage of the document, its governing reference, or the RULE INVENTORY below) for fidelity in every element the restatement purports to state: names, actors, operations and their modality, thresholds, and qualifiers (a qualifier, condition, limit, or scope bound present in the source for a claim the restatement carries, and absent from the restatement, is a dropped qualifier). Names are checked against the inventory's role-typed canonical names (each recorded with its role: rule name, measure, trigger/condition, or generic threshold): a name finding arises only where two names occupy the same role for the same referent, and the recorded canonical aliases — rule 10 short forms, rule 28 henceforth names, rule 4 expansions and abbreviations, and S7A plain descriptors (a descriptor is not a competing name) — are not renamings; the mapping governs the lexical name only, not determiners or the rule 39 indefinite presentation. An actor mismatch counts only where the actor is a role the source inventories, keyed by role and stage together, and the attribution carries a decision, a limit, or a responsibility. The operation's class is a diagnostic recorded in the inventory, never a finding in itself; modality is a checked element, and a modality difference (permitted, required, or prohibited, as the source states it) is a finding only where it changes an outcome on a boundary case. Report a restatement defect once, under head C1 by way of head C17 of `references/ai-check.md`; heads C3, C4 and C6 do not separately report the same instance. Case test: apply the source rule and the restatement separately to the boundary cases recorded in the RULE INVENTORY (generated at Stage 0, each tagged load_bearing): a differing outcome on any case is a regression of type "Rulebook_Violation", with the mismatched case quoted in the detail, the restatement quoted, and the return-to-triage referral restoring the source's outcome — restoring the dropped or diverged element, or narrowing the restated claim to the scope its remaining qualifiers support. An outcome the restatement does not let you determine is graded by the case's load_bearing tag under the closed-book probe mapping (a Blocker where the tag is true, Friction where it is false); where the source states no determinate threshold, use only the source's stated instances, and record an indeterminacy as a source ambiguity, not a regression. Scope limiters: the case test binds only a passage that is the operative home of the rule it restates, and only the elements that passage purports to state; a pure omission is not a regression under this item. A sentence in definition form — a sentence that presents itself as the definition of a term the document also defines elsewhere — purports to state the rule wherever it stands, and is bound by this item; it is not a gloss, a pointer, or a recap for the purposes of the exclusions in this item. An omission-only finding — a qualifier dropped for a claim the restatement does carry — is a regression under this item, carrying the Friction default. Where the RULE INVENTORY records a form of a rule as retired by name, a restatement matching that retired form is a regression under this item, of Blocker grade where the retired and current forms give different outcomes. Glosses, pointers, previews, headings, cross-references, anchor labels, and type-frame restatements are excluded from the case test: they are regressions under this item only where they give a contrary outcome or use a competing name. Where the RULE INVENTORY below records none, the case test is not run: list it in the output's "not_run" list with that reason, and do not report it as passed.
11. Gloss check (core rule 38 in SKILL.md is the home of this exception; this check applies it and does not restate it in full): a restatement is a permitted gloss, not a Duplicate_Home / Duplicate_Claim_Home second home, only if all three parts hold — (i) it is 3-6 words, parenthetical, at the point of reuse, with a pointer to its home; (ii) it restates a definition, a symbol or a figure, never a bounded claim; and (iii) it carries no qualifier, condition or validity bound. A restatement failing any part is triaged as a second home and reported as a Duplicate_Claim_Home regression.
Orientation recap (amended core rule 38, distinct from the gloss exception above, which stays intact on its own terms): a recap is a permitted orientation restatement, not a Duplicate_Claim_Home second home, only if all four conditions hold — (a) it stands in a summary or at a section opening; (b) it states no bounded claim in full (the claim and its outcome in brief, with no qualifiers, numbers, or limits); (c) it names its home by reference; and (d) it gives no contrary outcome. A recap failing any one condition, or carrying a qualifier, a number, or a wider scope than its home, is reported as a second home, as a Duplicate_Claim_Home regression, on the same terms as any other second full statement.
12. Synthesis completeness: every accepted Edit Brief item in the SYNTHESIS BRIEF / EDIT BRIEF record below must appear in its section's synthesis directive (named in that directive's "item_ids", with the directive covering the item's instruction). An accepted item missing from its section's synthesis, or a section with accepted items and no synthesis directive, is a regression of type "Synthesis_Coverage_Gap", naming the item and its section; a conflict between a synthesis directive and an item it covers is likewise reported under this type, with the item governing. Where no synthesis brief was supplied for this verification, list this check in "not_run" with that reason.

A regression is a return-to-triage referral, not a patch instruction: it names what triage must take up in the next batch, and no field of this output commissions a patch of the revised draft.

Return valid JSON only:
{{
  "passed": true | false,
  "dimension_diff": [
    {{"dimension": "fact_base" | "rulebook_compliance" | "exclusions" | "decision_log" | "prerequisites" | "held_items" | "claim_homes_and_survival" | "patch_seams" | "accretion_growth" | "restatement_equivalence" | "gloss_and_recap" | "synthesis_completeness", "state": "improved" | "unchanged" | "regressed"}}
  ],
  "regressions": [
    {{"type": "Fact_Base_Broken" | "Rulebook_Violation" | "Exclusion_Added" | "Log_Reverted" | "Prerequisite_Broken" | "Uncorrected_Occurrence" | "Unmarked_Retained_Claim" | "Claim_Lost_In_Rewrite" | "Duplicate_Claim_Home" | "Accretion_Growth" | "Synthesis_Coverage_Gap", "section": "the section of the revised draft the regression stands in", "detail": "...", "return_to_triage": "the referral triage takes up in the next batch to restore compliance"}}
  ],
  "not_run": ["each check that was not run, with the reason; empty where every check ran"],
  "not_run_blocking": ["each not-run check that blocks delivery, under the self-descriptive rule stated above; empty for a document that is not self-descriptive, and empty where every blocking-class check ran"]
}}

The "dimension_diff" carries exactly one entry per check group, in the order the groups are listed in its schema: items 1, 2, 3, 4, 5, 6-7, 8, 9, 10, 10A, 11 and 12. The "regressions" list is the detail of the entries whose state is "regressed"; a dimension with a regression is never reported as improved or unchanged.

RULEBOOK:
{rulebook}

INVARIANTS:
{json.dumps(invariants, indent=2)}

RULE INVENTORY:
{rule_inventory_block}

SYNTHESIS BRIEF:
{json.dumps(synthesis_brief or [], indent=2)}

EDIT BRIEF:
{json.dumps(edit_brief or [], indent=2)}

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
    edit_brief: List[Dict[str, Any]] = None,
    synthesis_brief: List[Dict[str, Any]] = None,
) -> Tuple[str, Dict[str, Any]]:
    """Gate a candidate draft and verify it against the prior draft.

    Returns (draft, gate_status). The deterministic-gate repair loop
    (step 1 below) is unchanged and is expressly outside the batch rule:
    its inputs are tool output, not findings. The Regression Verifier
    (step 2) no longer commissions sequential patches: on failure the
    draft is returned with gate_status["blocked"] true, the dimension
    diff, the regressions (each carrying its return_to_triage referral)
    and any blocking not_run entries, and the draft is not deliverable.
    A later batch formed at triage, not a patch commissioned here, is
    what takes a regression up."""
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
                writer_prompt(rulebook, invariants, decision_log, repair_brief, draft, build_synthesis_brief(repair_brief)),
                model=model,
                api_key=api_key,
                base_url=base_url,
                temperature=0.1,
            )

    # 2. LLM Regression Verifier, run once on the candidate as a whole.
    # A verifier regression returns to triage for the next batch; it
    # does not commission a patch here, and no sequential patch loop
    # follows it. On any regressed dimension, or on a blocking not_run,
    # the status is BLOCKED and the returned draft is not deliverable.
    v_raw = call_llm(
        verifier_prompt(rulebook, invariants, decision_log, prior_draft, draft, invariants.get("rule_inventory"), edit_brief, synthesis_brief),
        model=model,
        api_key=api_key,
        base_url=base_url,
        temperature=0.0,
        expect_json=True,
    )
    verification = parse_json(v_raw)
    dimension_diff = derive_dimension_diff(verification)
    verification["dimension_diff"] = dimension_diff
    not_run_blocking = blocking_not_run(invariants, verification)
    verification["not_run_blocking"] = not_run_blocking
    (out_dir / f"verify_{label}.json").write_text(json.dumps(verification, indent=2), encoding="utf-8")
    regressed = [e["dimension"] for e in dimension_diff if e["state"] == "regressed"]
    blocked = bool(not verification.get("passed", False) or regressed or not_run_blocking)
    gate_status: Dict[str, Any] = {
        "blocked": blocked,
        "passed": bool(verification.get("passed", False)) and not blocked,
        "dimension_diff": dimension_diff,
        "regressions": verification.get("regressions", []) or [],
        "not_run": verification.get("not_run", []) or [],
        "not_run_blocking": not_run_blocking,
    }
    if blocked:
        print(f"[{label}] BLOCKED: regression verifier failed; draft is not deliverable. Dimension diff: {json.dumps(dimension_diff)}")
        if not_run_blocking:
            print(f"[{label}] BLOCKED: blocking not_run (self-descriptive document): {not_run_blocking}")
    if tmp_path.exists():
        tmp_path.unlink()
    return draft, gate_status


def exit_if_verifier_blocked(label: str, gate_status: Dict[str, Any]) -> None:
    """Terminal-stage caller handling for a blocked gate status: print
    the BLOCKED status with the regression diff and stop (exit 4), so
    the draft is not delivered. Pass-loop callers do not use this: a
    regression there returns to triage for the next batch, and the
    delivery bar in main() bars delivery while a block stands."""
    if gate_status.get("blocked"):
        print(f"[{label}] BLOCKED: not deliverable. Dimension diff: {json.dumps(gate_status.get('dimension_diff', []))}")
        sys.exit(4)


def all_nonblocking(held_items: List[Dict[str, Any]]) -> bool:
    """True only where every held item is evidence-gated NON-BLOCKING:
    classified NON-BLOCKING and carrying the full occurrence search run
    at classification time. Such a batch does not pause all writing, but
    it still bars delivery while any item remains open."""
    return bool(held_items) and all(
        i.get("hold_classification") == "NON-BLOCKING" and i.get("occurrence_search_result")
        for i in held_items
    )


def record_nonblocking_holds(
    held_items: List[Dict[str, Any]],
    pass_label: str,
    decision_log: Dict[str, Any],
    log_path: Path,
    out_dir: Path,
) -> None:
    """Record a NON-BLOCKING batch in the decision log and queue without
    pausing the loop; the delivery check in main() still requires zero
    open holds of either track before a final draft is written."""
    for item in held_items:
        item.setdefault("pass", pass_label)
        item.setdefault("status", "held")
    decision_log.setdefault("held_items", []).extend(held_items)
    log_path.write_text(json.dumps(decision_log, indent=2), encoding="utf-8")
    unresolved = [i for i in decision_log["held_items"] if i.get("status") not in CLOSED_STATUSES or not i.get("verdict")]
    (out_dir / "fact_check_queue.json").write_text(json.dumps(unresolved, indent=2), encoding="utf-8")
    print(f"[{pass_label}] {len(held_items)} NON-BLOCKING held item(s) recorded; writing continues, delivery remains barred while any hold is open.")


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
        # Evidence-gated classification: a NON-BLOCKING classification is
        # honoured only where the held-item record carries the full
        # occurrence search run at classification time; otherwise the
        # item is BLOCKING and keeps the standing pause on all writing.
        if item.get("hold_classification") != "NON-BLOCKING" or not item.get("occurrence_search_result"):
            item["hold_classification"] = "BLOCKING"
        item.setdefault("occurrence_search_result", None)
    decision_log.setdefault("held_items", []).extend(held_items)
    log_path.write_text(json.dumps(decision_log, indent=2), encoding="utf-8")
    unresolved = [i for i in decision_log["held_items"] if i.get("status") not in CLOSED_STATUSES or not i.get("verdict")]
    (out_dir / "fact_check_queue.json").write_text(json.dumps(unresolved, indent=2), encoding="utf-8")
    (out_dir / f"draft_{pass_label}_held.md").write_text(current_draft, encoding="utf-8")
    print(f"[{pass_label}] {len(held_items)} item(s) held for fact-checking; queue: {out_dir / 'fact_check_queue.json'}")
    print("Loop paused, not converged. Research, report, and correct the held items, then re-run on the corrected draft.")
    sys.exit(3)


def main() -> None:
    parser = argparse.ArgumentParser(description="Stateless multi-perspective wrapper for the writing-skills package.")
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
    # Closed-book probes recorded in the locked base at Stage 0
    # (invariants "probes"); each pass the target-floor and working-band
    # readers answer them from the draft alone (see the probe block in
    # the reader pass below).
    probes: List[Dict[str, Any]] = invariants.get("probes", []) or []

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
        decision_log.setdefault("candidate_classes", [])
        decision_log.setdefault("cross_model_diversity", False)
        decision_log.setdefault("reader_records", [])
        decision_log.setdefault("cross_model_pilot", None)
        unresolved = [i for i in decision_log["held_items"] if i.get("status") not in CLOSED_STATUSES or not i.get("verdict")]
        if unresolved:
            (out_dir / "fact_check_queue.json").write_text(json.dumps(unresolved, indent=2), encoding="utf-8")
            print(f"{len(unresolved)} held item(s) from a previous run are still unresolved; queue: {out_dir / 'fact_check_queue.json'}")
            print("Loop paused, not converged. Research, report, correct, and close the held items in decision_log.json, then re-run.")
            sys.exit(3)
    else:
        decision_log = {"pass_count": 0, "accepted_changes": [], "rejected_suggestions": [], "held_items": [], "candidate_classes": [], "cross_model_diversity": False, "reader_records": [], "cross_model_pilot": None}

    # Step 1A: Ledger Extraction (Prompt 11) runs once, before any reader
    # is spawned. The ledger is written to the run's state
    # (commitments_ledger.json) and passed to the self-consistency
    # reader, the depth readers, the prosecution and defence readers, and
    # the Depth Reader briefs in their Ledger-Derived variant form. The risk-ranked sentence inventory is
    # built mechanically from the same draft; for a document to be
    # published (invariants "published": true), every inventory sentence
    # becomes a Depth Pass target in each pass.
    print("[Step 1A] Extracting commitments ledger and building risk-ranked sentence inventory...")
    ledger_data = parse_json(
        call_llm(
            ledger_prompt(current_draft),
            model=args.model,
            api_key=api_key,
            base_url=args.base_url,
            temperature=0.1,
            expect_json=True,
        )
    )
    ledger_entries: List[Dict[str, Any]] = ledger_data.get("entries", [])
    ledger_text = json.dumps(ledger_data, indent=2)
    (out_dir / "commitments_ledger.json").write_text(ledger_text, encoding="utf-8")
    risk_inventory = build_risk_inventory(current_draft)
    (out_dir / "risk_inventory.json").write_text(json.dumps(risk_inventory, indent=2), encoding="utf-8")
    published = bool(invariants.get("published", False))
    print(f"[Step 1A] {len(ledger_entries)} ledger entries; {len(risk_inventory)} risk-ranked sentences (published: {published}).")
    # Step 2B axis-table brief state: at most one such brief runs in the
    # whole run, replacing one single-entry Ledger-Derived variant brief.
    axis_brief_done = False
    # Verifier-block and fix-born recurrence state (steps 6-7): a gate
    # block left unresolved by the last batch bars delivery at the
    # delivery bar below; blocking not_run entries are accumulated for
    # the same bar; and a regression whose section stands in the batch's
    # impact set and whose (section, type) was not a finding before
    # that batch is fix-born, counted per section in the decision log.
    unresolved_gate_block: Dict[str, Any] = {}
    blocking_not_run_entries: List[str] = []
    findings_before_batch: set = set()
    recurrence_counts: Dict[str, int] = decision_log.setdefault("fix_born_recurrence", {})

    for pass_num in range(1, args.max_passes + 1):
        phase = "structural" if pass_num <= 2 else "calibration"
        print(f"[Pass {pass_num}/{args.max_passes}] Running {len(personas)} blind readers ({phase})...")

        def _read(p: Dict[str, Any]) -> Dict[str, Any]:
            record_reader(decision_log, pass_num, f"blind_reader:{p.get('id', '')}", args.model, BLINDNESS_BASIS["blind_reader"])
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

        # Closed-book probes (step 2): in the same pass, the target-floor
        # and working-band readers each answer the Stage 0 probes from
        # the draft alone, via closed_book_probe_prompt. The reader-facing
        # prompt carries no answer key; the record appended here is the
        # triage-side grading record, and it alone carries each probe's
        # expected_answer, fact_base_source and load_bearing tag, so
        # triage grades the answers under rule 18. The record is part of
        # `reports`, so it reaches triage with the reader reports and is
        # written to readers_pass_<n>.json with them.
        if probes:
            probe_answers: List[Dict[str, Any]] = []
            for probe_label, probe_persona in closed_book_probe_personas(personas):
                for probe in probes:
                    probe_result = parse_json(
                        call_llm(
                            closed_book_probe_prompt(probe, current_draft),
                            model=args.model,
                            api_key=api_key,
                            base_url=args.base_url,
                            temperature=0.1,
                            expect_json=True,
                        )
                    )
                    probe_answers.append(
                        {
                            "persona_id": probe_persona.get("id", probe_label),
                            "probe_persona": probe_label,
                            "probe_question": probe.get("question", ""),
                            "load_bearing": bool(probe.get("load_bearing", False)),
                            "expected_answer": probe.get("expected_answer", ""),
                            "fact_base_source": probe.get("fact_base_source", ""),
                            "answer": probe_result.get("answer", ""),
                            "jumped_non_adjacent_sections": probe_result.get(
                                "jumped_non_adjacent_sections", False
                            ),
                        }
                    )
            reports.append(
                {
                    "persona_id": "closed_book_probes",
                    "status": "ISSUES_FOUND" if probe_answers else "PASS",
                    "probe_answers": probe_answers,
                }
            )

        # Discovery Reader (no taxonomy) and Depth Pass (one assigned
        # passage per reader, focused-in-context, open brief) run
        # alongside the breadth readers; their reports enter triage on
        # the same footing (iterative-loop.md steps 2 and 2A). For a
        # published document, every risk-ranked inventory sentence is a
        # Depth Pass target in addition to the recorded depth passages.
        audience = invariants.get("audience", "its intended audience")
        # Cross-model pilot (Tier 3 only, three runs): the Stage 2
        # Discovery Reader is routed to a different model family where
        # INVARIANTS records a "discovery_model" distinct from the run
        # model; Tier 2 carries no routing, and where no distinct model
        # is recorded the reader runs on the run model and the pilot
        # record states that. The step 11 closing read is unchanged.
        tier3 = _is_tier3(invariants)
        discovery_model = (invariants.get("discovery_model") or args.model) if tier3 else args.model
        discovery_routed = bool(tier3 and discovery_model != args.model)
        if discovery_routed:
            decision_log["cross_model_diversity"] = True
        record_reader(decision_log, pass_num, "discovery_reader", discovery_model, BLINDNESS_BASIS["discovery_reader"])
        discovery = parse_json(
            call_llm(
                discovery_prompt(current_draft, audience, routed_different_family=discovery_routed),
                model=discovery_model,
                api_key=api_key,
                base_url=args.base_url,
                temperature=0.1,
                expect_json=True,
            )
        )
        discovery.setdefault("model_family", _model_family(discovery_model))
        discovery.setdefault("blindness_basis", BLINDNESS_BASIS["discovery_reader"])
        reports.append(discovery)
        depth_targets: List[str] = list(invariants.get("depth_passages", []))
        if published:
            for inv_entry in risk_inventory:
                if inv_entry["sentence"] not in depth_targets:
                    depth_targets.append(inv_entry["sentence"])
        depth_reports = []
        for passage in depth_targets:
            record_reader(decision_log, pass_num, "depth_reader", args.model, BLINDNESS_BASIS["depth_reader"])
            depth_reports.append(
                parse_json(
                    call_llm(
                        depth_prompt(passage, audience, current_draft, ledger_text),
                        model=args.model,
                        api_key=api_key,
                        base_url=args.base_url,
                        temperature=0.1,
                        expect_json=True,
                    )
                )
            )
        reports.extend(depth_reports)
        # Point-in-text reads (step 2A, Depth Reader variant brief):
        # for each first-use target recorded in INVARIANTS under
        # "first_use_targets" ({construct, truncate_at_section or
        # marker, boundary_cases, and optionally home_section or
        # home_marker naming the construct's authoritative home}), one
        # reader receives ONLY the draft in two truncated views — at
        # the construct's first use (definition and section points) and
        # at the end of the construct's authoritative home (boundary-
        # case routing) — as the primary comprehension gate for that
        # construct, alongside the depth reads above. A target naming
        # no home reuses the first-use view for routing. The
        # truncations are recorded per reader in the decision log's
        # reader_records (blindness basis: truncated draft) and on the
        # report itself.
        for target in invariants.get("first_use_targets", []) or []:
            if not isinstance(target, dict):
                continue
            construct = str(target.get("construct", ""))
            if not construct:
                continue
            truncated = truncate_at_first_use(current_draft, target)
            home_target: Dict[str, Any] = {}
            if target.get("home_section"):
                home_target["truncate_at_section"] = target["home_section"]
            if target.get("home_marker"):
                home_target["marker"] = target["home_marker"]
            routing_truncated = truncate_at_first_use(current_draft, home_target) if home_target else truncated
            record_reader(
                decision_log,
                pass_num,
                "depth_reader_point_in_text",
                args.model,
                BLINDNESS_BASIS["depth_reader_point_in_text_variant"] + f"; first view truncated at first use of {construct!r}, routing view truncated at the end of its authoritative home",
            )
            pit_report = parse_json(
                call_llm(
                    point_in_text_prompt(construct, truncated, target.get("boundary_cases", []), audience, routing_truncated),
                    model=args.model,
                    api_key=api_key,
                    base_url=args.base_url,
                    temperature=0.1,
                    expect_json=True,
                )
            )
            pit_report.setdefault("persona_id", "depth_reader_point_in_text")
            pit_report["first_use_target"] = construct
            pit_report["truncation"] = {
                "basis": "truncated draft, two views",
                "truncate_at_section": target.get("truncate_at_section"),
                "marker": target.get("marker") or target.get("truncate_at_marker"),
                "truncated_chars": len(truncated),
                "routing_home_section": target.get("home_section"),
                "routing_home_marker": target.get("home_marker"),
                "routing_truncated_chars": len(routing_truncated),
            }
            pit_report.setdefault("blindness_basis", BLINDNESS_BASIS["depth_reader_point_in_text_variant"])
            reports.append(pit_report)

        # Ledger roles (step 2): the Self-Consistency Pass (Prompt 12,
        # Track 1), the Prosecution Reader (Prompt 13) and Defence Reader
        # (Prompt 14) pair — the defence runs after the prosecution and
        # receives its case — and one Depth Reader brief in its
        # Ledger-Derived variant form (step 2B) whose entry rotates
        # across passes.
        record_reader(decision_log, pass_num, "self_consistency_reader", args.model, BLINDNESS_BASIS["self_consistency_reader"])
        reports.append(
            parse_json(
                call_llm(
                    self_consistency_prompt(current_draft, ledger_text),
                    model=args.model,
                    api_key=api_key,
                    base_url=args.base_url,
                    temperature=0.1,
                    expect_json=True,
                )
            )
        )
        record_reader(decision_log, pass_num, "prosecution_reader", args.model, BLINDNESS_BASIS["prosecution_reader"])
        prosecution_case = call_llm(
            prosecution_prompt(current_draft, ledger_text),
            model=args.model,
            api_key=api_key,
            base_url=args.base_url,
            temperature=0.1,
        )
        reports.append({"persona_id": "prosecution_reader", "status": "ISSUES_FOUND", "case": prosecution_case})
        record_reader(decision_log, pass_num, "defence_reader", args.model, BLINDNESS_BASIS["defence_reader"])
        defence_answer = call_llm(
            defence_prompt(current_draft, ledger_text, prosecution_case),
            model=args.model,
            api_key=api_key,
            base_url=args.base_url,
            temperature=0.1,
        )
        reports.append({"persona_id": "defence_reader", "status": "ISSUES_FOUND", "answer": defence_answer})
        # Depth Reader, Ledger-Derived brief variant (step 2B): one per
        # pass, its entry rotating across passes. Where INVARIANTS
        # carries a taxonomy axis table for a multi-axis procedure, one
        # such variant brief in the run is generated from that table
        # instead of from a single ledger entry: on the first pass the
        # axis-table brief REPLACES that pass's single-entry brief (it
        # is not run in addition to it), and later passes return to the
        # rotating single-entry briefs.
        axis_table = invariants.get("taxonomy_axis_table")
        if axis_table and not axis_brief_done:
            axis_brief_done = True
            record_reader(decision_log, pass_num, "depth_reader", args.model, BLINDNESS_BASIS["depth_reader_ledger_variant"])
            reports.append(
                parse_json(
                    call_llm(
                        taxonomy_axis_ledger_brief_prompt(current_draft, axis_table),
                        model=args.model,
                        api_key=api_key,
                        base_url=args.base_url,
                        temperature=0.1,
                        expect_json=True,
                    )
                )
            )
        elif ledger_entries:
            record_reader(decision_log, pass_num, "depth_reader", args.model, BLINDNESS_BASIS["depth_reader_ledger_variant"])
            ledger_entry = ledger_entries[(pass_num - 1) % len(ledger_entries)]
            reports.append(
                parse_json(
                    call_llm(
                        ledger_brief_prompt(current_draft, ledger_entry),
                        model=args.model,
                        api_key=api_key,
                        base_url=args.base_url,
                        temperature=0.1,
                        expect_json=True,
                    )
                )
            )

        # Scan Reader (item 3): receives the scan view only — headings and
        # bullet openings, plus cross-reference entries (pointing sentence,
        # target heading and lead-in only), built by build_scan_view —
        # never the draft, the rulebook, or the decision log.
        scan_view = build_scan_view(current_draft)
        if scan_view:
            record_reader(decision_log, pass_num, "scan_reader", args.model, BLINDNESS_BASIS["scan_reader"])
            reports.append(
                parse_json(
                    call_llm(
                        scan_reader_prompt(scan_view),
                        model=args.model,
                        api_key=api_key,
                        base_url=args.base_url,
                        temperature=0.1,
                        expect_json=True,
                    )
                )
            )

        # The Rewrite Challenger is retired: no challenger report is
        # generated or appended here. Longest-passage tightening is held
        # by the Voice & Economy Critic in the late voice pass below.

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
        # Cross-model pilot evidence (Tier 3 only): record this pass's
        # diverse-only accepted findings, the Discovery Reader's
        # rejection rate against the run average, and any escaped-defect
        # class matches, in the decision log and in the triage record.
        if tier3:
            pilot_record = pilot_evidence_record(reports, triage, _model_family(discovery_model))
            pilot_record["pass"] = pass_num
            pilot_record["routed_different_family"] = discovery_routed
            pilot = decision_log.get("cross_model_pilot") or {
                "pilot_runs_target": 3,
                "reader": "discovery_reader",
                "tier": 3,
                "evidence": [],
            }
            pilot["evidence"] = [e for e in pilot.get("evidence", []) if e.get("pass") != pass_num] + [pilot_record]
            decision_log["cross_model_pilot"] = pilot
            triage["cross_model_pilot_evidence_record"] = pilot_record
        (out_dir / f"triage_pass_{pass_num}.json").write_text(json.dumps(triage, indent=2), encoding="utf-8")

        # Holds are handled before any log extension: a held pass applies
        # nothing, so its non-held edits are deferred and must not be
        # recorded as accepted changes the draft does not contain.
        held_items = triage.get("held_items", [])
        if held_items and all_nonblocking(held_items):
            record_nonblocking_holds(held_items, f"pass_{pass_num}", decision_log, log_path, out_dir)
            held_items = []
        if held_items:
            exit_on_holds(held_items, f"pass_{pass_num}", current_draft, decision_log, log_path, out_dir)

        decision_log["pass_count"] = pass_num
        decision_log["accepted_changes"].extend(triage.get("new_accepted_log_entries", []))
        decision_log["rejected_suggestions"].extend(triage.get("new_rejected_log_entries", []))
        decision_log.setdefault("candidate_classes", []).extend(triage.get("candidate_classes", []))
        log_path.write_text(json.dumps(decision_log, indent=2), encoding="utf-8")

        edit_brief = triage.get("edit_brief", [])
        synthesis_brief = triage.get("synthesis_brief", [])
        if triage.get("should_stop_reader_loop") or not edit_brief:
            print(f"[Pass {pass_num}] Stopping reader loop: {triage.get('stop_reason', 'no valid edits')}")
            break

        print(f"[Pass {pass_num}] Running Fresh Writer ({len(edit_brief)} edit(s))...")
        prior = current_draft
        revised = call_llm(
            writer_prompt(rulebook, invariants, decision_log, edit_brief, prior, synthesis_brief),
            model=args.model,
            api_key=api_key,
            base_url=args.base_url,
            temperature=0.25,
        )

        current_draft, gate_status = gate_and_verify(
            label=f"pass_{pass_num}",
            edit_brief=edit_brief,
            synthesis_brief=synthesis_brief,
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
        # A verifier regression returns to triage for the next batch:
        # the block is recorded in the decision log (dimension diff,
        # regressions with their return_to_triage referrals, blocking
        # not_run entries), where the next pass's triage receives it.
        # The blocked draft is not deliverable: the block stands in
        # unresolved_gate_block until a later batch's gate clears it,
        # and the delivery bar below bars delivery while it stands.
        decision_log.setdefault("verifier_blocks", []).append(
            {
                "pass": pass_num,
                "label": f"pass_{pass_num}",
                "blocked": gate_status.get("blocked", False),
                "dimension_diff": gate_status.get("dimension_diff", []),
                "regressions": gate_status.get("regressions", []),
                "not_run": gate_status.get("not_run", []),
                "not_run_blocking": gate_status.get("not_run_blocking", []),
            }
        )
        unresolved_gate_block = gate_status if gate_status.get("blocked") else {}
        for entry in gate_status.get("not_run_blocking", []) or []:
            if str(entry) not in blocking_not_run_entries:
                blocking_not_run_entries.append(str(entry))
        # Fix-born recurrence (circuit breaker, step 7): a regression
        # whose section appeared in this batch's impact set (the Edit
        # Brief and synthesis brief sections) and whose (section, type)
        # was not a finding before this batch is fix-born; counts are
        # per section. At count 2 the run stops patching and the remedy
        # is a structural rewrite of that section from its claim
        # inventory.
        impact_sections = {
            str(i.get("target_section") or "") for i in edit_brief or []
        } | {
            str(s.get("section") or "") for s in synthesis_brief or []
        }
        impact_sections.discard("")
        regression_keys = {
            (
                str(r.get("section") or r.get("target_section") or r.get("type", "")),
                str(r.get("type", "")),
            )
            for r in gate_status.get("regressions", []) or []
            if isinstance(r, dict)
        }
        fix_born_sections = sorted(
            {sec for (sec, _typ) in regression_keys if sec in impact_sections and (sec, _typ) not in findings_before_batch}
        )
        for sec in fix_born_sections:
            recurrence_counts[sec] = int(recurrence_counts.get(sec, 0)) + 1
        findings_before_batch = regression_keys
        decision_log["fix_born_recurrence"] = recurrence_counts
        log_path.write_text(json.dumps(decision_log, indent=2), encoding="utf-8")
        tripped_sections = [sec for sec in fix_born_sections if recurrence_counts.get(sec, 0) >= 2]
        if tripped_sections:
            decision_log["circuit_breaker"] = {
                "tripped": True,
                "sections": tripped_sections,
                "fix_born_recurrence": {sec: recurrence_counts[sec] for sec in tripped_sections},
                "remedy": "structural rewrite of the affected section from its claim inventory; patching stops",
            }
            log_path.write_text(json.dumps(decision_log, indent=2), encoding="utf-8")
            (out_dir / "convergence_handoff.md").write_text(
                "# Convergence handoff\n\n"
                "## Circuit breaker\n"
                f"- The circuit breaker has tripped for section(s): {', '.join(tripped_sections)}. "
                "A fix-born regression has recurred in the same section for the second time; the run stops patching, "
                "and the remedy is a structural rewrite of that section from its claim inventory. "
                "The draft is not delivered.\n",
                encoding="utf-8",
            )
            print(f"[Pass {pass_num}] Circuit breaker tripped for section(s): {', '.join(tripped_sections)}; patching stops. Remedy: structural rewrite of the affected section from its claim inventory.")
            sys.exit(4)
        if gate_status.get("blocked"):
            print(f"[Pass {pass_num}] Verifier block recorded; regressions return to triage for the next batch. This draft is not deliverable while the block stands.")

    print("[Voice Pass] Running Voice & Economy Critic (separate, late)...")
    record_reader(decision_log, decision_log.get("pass_count", 0) + 1, "voice_economy_critic", args.model, BLINDNESS_BASIS["voice_economy_critic"])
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
    voice_synthesis: List[Dict[str, Any]] = []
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
        if voice_held and all_nonblocking(voice_held):
            record_nonblocking_holds(voice_held, "voice_pass", decision_log, log_path, out_dir)
            voice_held = []
        if voice_held:
            exit_on_holds(voice_held, "voice_pass", current_draft, decision_log, log_path, out_dir)
        decision_log["accepted_changes"].extend(voice_triage.get("new_accepted_log_entries", []))
        decision_log["rejected_suggestions"].extend(voice_triage.get("new_rejected_log_entries", []))
        decision_log.setdefault("candidate_classes", []).extend(voice_triage.get("candidate_classes", []))
        log_path.write_text(json.dumps(decision_log, indent=2), encoding="utf-8")
        if not voice_triage.get("should_stop_reader_loop"):
            voice_brief = voice_triage.get("edit_brief", [])
            voice_synthesis = voice_triage.get("synthesis_brief", [])
    if voice_brief:
        prior = current_draft
        revised = call_llm(
            writer_prompt(rulebook, invariants, decision_log, voice_brief, prior, voice_synthesis),
            model=args.model,
            api_key=api_key,
            base_url=args.base_url,
            temperature=0.2,
        )
        current_draft, voice_gate_status = gate_and_verify(
            label="voice_pass",
            edit_brief=voice_brief,
            synthesis_brief=voice_synthesis,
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
        exit_if_verifier_blocked("voice_pass", voice_gate_status)
        (out_dir / "draft_pass_voice.md").write_text(current_draft, encoding="utf-8")

    # Final ai-check pass is exempt from a further voice pass: ai-check.md carries
    # its own AI-pattern scan, and the final pass is the last pass (iterative-loop.md step 8).
    print("[Final Pass] Running package ai-check.md pass (zero-quota subtraction)...")
    pre_final = current_draft
    polished = call_llm(
        final_aicheck_prompt(rulebook, invariants, decision_log, pre_final, invariants.get("rule_inventory")),
        model=args.model,
        api_key=api_key,
        base_url=args.base_url,
        temperature=0.2,
    )
    polished, final_gate_status = gate_and_verify(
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
    exit_if_verifier_blocked("final_aicheck", final_gate_status)

    # Final Prose Read (iterative-loop.md step 10): after the last fix and
    # before delivery, a fresh reader briefed on the document and its
    # audience only — not on the findings, the fixes, or the decision
    # log — reads the whole document as prose and reports seams. A writer
    # repairs the reported seams as whole-paragraph rewrites through the
    # gate, and the prose read then runs once more on the revised
    # document; the second report is recorded with the run's artifacts.
    print("[Final Prose Read] Reading the whole document as prose (step 10)...")
    prose_audience = invariants.get("audience", "its intended audience")
    for prose_round in (1, 2):
        prose_report = parse_json(
            call_llm(
                prose_read_prompt(polished, prose_audience),
                model=args.model,
                api_key=api_key,
                base_url=args.base_url,
                temperature=0.1,
                expect_json=True,
            )
        )
        (out_dir / f"prose_read_{prose_round}.json").write_text(
            json.dumps(prose_report, indent=2), encoding="utf-8"
        )
        prose_issues = prose_report.get("issues", [])
        if not prose_issues:
            print(f"[Final Prose Read] Round {prose_round}: no seams reported.")
            break
        if prose_round == 2:
            print(f"[Final Prose Read] Round 2: {len(prose_issues)} seam(s) reported on the revised document; recorded in prose_read_2.json.")
            break
        print(f"[Final Prose Read] Round 1: {len(prose_issues)} seam(s) reported; repairing...")
        prose_brief = [
            {
                "id": f"SEAM{i+1}",
                "target_section": issue.get("quote", "prose seam"),
                "instruction": (
                    "Rewrite the whole paragraph containing this passage so it reads as one account, "
                    f"removing the seam: {issue.get('problem', '')} Passage: {issue.get('quote', '')}"
                ),
                "rationale": "Final Prose Read seam (iterative-loop.md step 10)",
            }
            for i, issue in enumerate(prose_issues)
        ]
        prose_prior = polished
        prose_revised = call_llm(
            writer_prompt(rulebook, invariants, decision_log, prose_brief, prose_prior, build_synthesis_brief(prose_brief)),
            model=args.model,
            api_key=api_key,
            base_url=args.base_url,
            temperature=0.2,
        )
        polished, prose_gate_status = gate_and_verify(
            label="prose_read",
            edit_brief=prose_brief,
            synthesis_brief=build_synthesis_brief(prose_brief),
            prior_draft=prose_prior,
            candidate_draft=prose_revised,
            rulebook=rulebook,
            invariants=invariants,
            decision_log=decision_log,
            check_cmds=args.check_cmds,
            out_dir=out_dir,
            model=args.model,
            api_key=api_key,
            base_url=args.base_url,
        )
        exit_if_verifier_blocked("prose_read", prose_gate_status)
        (out_dir / "draft_pass_prose.md").write_text(polished, encoding="utf-8")

    # Delivery requires zero open holds of either track (BLOCKING or
    # NON-BLOCKING): a run reaching this point has exited on BLOCKING
    # holds, and any NON-BLOCKING hold still open in the log bars
    # delivery on the same terms.
    open_holds = [i for i in decision_log.get("held_items", []) if i.get("status") not in CLOSED_STATUSES or not i.get("verdict")]
    if open_holds:
        print(f"{len(open_holds)} held item(s) are still open; delivery requires zero open holds of either track.")
        sys.exit(3)

    # Delivery bar, on the same pattern as the open-holds bar above: a
    # verifier block no later batch cleared bars delivery, and — for a
    # self-descriptive document (invariants "self_descriptive": true) —
    # a blocking not_run restatement-equivalence test bars delivery.
    if unresolved_gate_block.get("blocked"):
        print(f"BLOCKED: the regression verifier's block from the last batch stands; delivery is barred. Dimension diff: {json.dumps(unresolved_gate_block.get('dimension_diff', []))}")
        sys.exit(4)
    if invariants.get("self_descriptive") and blocking_not_run_entries:
        print(f"BLOCKED: {len(blocking_not_run_entries)} not-run restatement-equivalence test(s) block delivery for this self-descriptive document: {blocking_not_run_entries}")
        sys.exit(4)

    final_path = out_dir / "draft_final.md"
    final_path.write_text(polished, encoding="utf-8")

    # Convergence handoff (iterative-loop.md step 11): the loop does not
    # declare the work clean. The passages it is least certain of — those
    # changed in the last round, those on which a reader and triage
    # disagreed (a finding rejected at triage, recorded as a rejected
    # suggestion), and candidate classes recorded but not admitted — are
    # listed for a human read.
    last_pass = decision_log.get("pass_count", 0)
    changed_last = [
        e.get("change", str(e)) for e in decision_log.get("accepted_changes", []) if e.get("pass") == last_pass
    ]
    disagreed = [e.get("suggestion", str(e)) for e in decision_log.get("rejected_suggestions", [])]
    candidates = [
        e.get("passage", str(e)) for e in decision_log.get("candidate_classes", []) if e.get("status") != "admitted"
    ]
    # External-family read (item 6): for a published page, one read by a
    # different model family or by a human is the prescribed closing
    # step. INVARIANTS records it under "external_family_read" — a dict
    # with "status": "done" and the reader/date, or any other value,
    # which the handoff lists as pending. The loop's own readers never
    # discharge it.
    external_read = invariants.get("external_family_read")
    if isinstance(external_read, dict) and external_read.get("status") == "done":
        external_line = (
            f"done — {external_read.get('reader', 'external reader')}"
            + (f", {external_read['date']}" if external_read.get("date") else "")
        )
    else:
        external_line = "pending — no external-family read (a different model family or a human) is recorded for this run"
    # Cross-model diversity (logging only): the handoff states the
    # status recorded in the decision log, in terms.
    reader_records = decision_log.get("reader_records", []) or []
    reader_record_lines = [
        f"reader_records: {len(reader_records)} reader execution(s) recorded with model family and blindness basis in decision_log.json."
    ] + [
        f"- {r.get('reader', '')} (pass {r.get('pass', '')}): model {r.get('model', '')}, family {r.get('model_family', '')}; blindness basis: {r.get('blindness_basis', '')}"
        for r in reader_records
    ]
    pilot = decision_log.get("cross_model_pilot")
    if pilot:
        pilot_lines = ["cross_model_pilot: Tier 3 three-run pilot, Stage 2 Discovery Reader routed to a different model family; evidence per pass in decision_log.json (diverse-only accepted findings, Discovery Reader rejection rate vs run average, escaped-defect class matches)."]
        for ev in pilot.get("evidence", []):
            pilot_lines.append(
                f"- pass {ev.get('pass', '')}: routed_different_family: {ev.get('routed_different_family')}; "
                f"diverse-only accepted findings: {len(ev.get('diverse_only_accepted_findings', []))}; "
                f"discovery rejection rate: {ev.get('discovery_reader_rejection_rate')}; "
                f"run average rejection rate: {ev.get('run_average_rejection_rate')}; "
                f"escaped-defect class matches: {ev.get('escaped_defect_class_matches', [])}"
            )
    else:
        pilot_lines = ["cross_model_pilot: not recorded — no Tier 3 pilot ran in this run."]
    diversity_value = decision_log.get("cross_model_diversity", False)
    if diversity_value:
        diversity_line = "cross_model_diversity: true — readers ran in more than one model family; the families are recorded in the decision log."
    else:
        diversity_line = "cross_model_diversity: false — no reader ran in a different model family; every reader ran in one model family."
    # Execution record (mandatory handoff fields, iterative-loop.md
    # step 11): execution_mode, the blindness basis, and deviations
    # from the prescribed form, alongside cross-model diversity. The
    # values are read from the decision log first and from INVARIANTS
    # second (a coordinator-run form records them in invariants; this
    # runner records them in the log where they are supplied there).
    # A field neither record supplies is stated as not recorded, and
    # the handoff is incomplete without it — it is never silently
    # omitted or defaulted to a value the run did not record.
    execution_mode = decision_log.get("execution_mode") or invariants.get("execution_mode")
    if execution_mode:
        execution_mode_line = f"execution_mode: {execution_mode}"
    else:
        execution_mode_line = "execution_mode: not recorded — this handoff is incomplete without it."
    blindness_basis = decision_log.get("blindness_basis") or invariants.get("blindness_basis")
    if blindness_basis:
        blindness_line = f"blindness_basis: {blindness_basis}"
    else:
        blindness_line = "blindness_basis: not recorded — this handoff is incomplete without it."
    deviations = decision_log.get("deviations_from_prescribed_form")
    if deviations is None:
        deviations = invariants.get("deviations_from_prescribed_form")
    if deviations is None:
        deviations_line = "deviations_from_prescribed_form: not recorded — this handoff is incomplete without it."
    elif deviations:
        deviations_line = "deviations_from_prescribed_form: " + "; ".join(str(d) for d in deviations)
    else:
        deviations_line = "deviations_from_prescribed_form: none"
    handoff_lines = [
        "# Convergence handoff",
        "",
        "The loop has converged; it does not declare the work clean. Iteration polishes within its taxonomy; the human read is the step that extends it. The passages below are the ones the loop is least certain of, listed for a human read.",
        "",
        "## Changed in the last round (new text, read as never reviewed)",
        *[f"- {c}" for c in changed_last],
        "",
        "## Passages on which a reader and triage disagreed (findings rejected at triage)",
        *[f"- {d}" for d in disagreed],
        "",
        "## Candidate classes not yet admitted",
        *[f"- {c}" for c in candidates],
        "",
        "## Execution record (mandatory fields)",
        f"- {execution_mode_line}",
        f"- {blindness_line}",
        f"- {deviations_line}",
        "",
        "## Cross-model diversity",
        f"- Status: {diversity_line}",
        "",
        "## Reader records (model family and blindness basis, per reader)",
        *reader_record_lines,
        "",
        "## Cross-model pilot evidence (Tier 3)",
        *pilot_lines,
        "",
        *(
            [
                "## Circuit breaker",
                f"- The circuit breaker has tripped for section(s): {', '.join(decision_log['circuit_breaker'].get('sections', []))}. Patching has stopped; the remedy is a structural rewrite of the affected section from its claim inventory.",
                "",
            ]
            if decision_log.get("circuit_breaker")
            else []
        ),
        "## Escaped-defect calibration (after delivery)",
        "- An escaped defect — a real reader's reported failure on a delivered document — is logged in the live log in the user's workspace (template: escaped-defects-template.yaml in the package). The escaped-defect log is a cross-run calibration record, not one of this run's nine per-run artifacts. Review trigger: every 5 delivered documents or 3 escaped defects. A defect class escaping twice is promoted (a deterministic check if mechanical; a probe-generation item if conceptual). A role is demoted or removed only with zero accepted findings at any severity across the review window, demonstrable coverage by another named instrument, and the user's explicit confirmation.",
        "",
        *(
            [
                "## External-family read (prescribed closing step for a published page)",
                f"- Status: {external_line}",
                "",
            ]
            if published
            else []
        ),
    ]
    handoff_path = out_dir / "convergence_handoff.md"
    handoff_path.write_text("\n".join(handoff_lines), encoding="utf-8")
    print(f"Done. Final draft: {final_path}")
    print(f"Decision log: {log_path}")
    print(f"Convergence handoff: {handoff_path}")


if __name__ == "__main__":
    main()

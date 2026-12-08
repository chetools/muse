#!/usr/bin/env python3
"""
Stateless multi-perspective wrapper for the Editorial Loop skill.
Prompt text lives only in tools/prompts/*.md and is loaded at runtime; this file holds no prompt bodies.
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
Reader. The retired tightening role is retired: its longest-passage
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
PROMPT_DIR = Path(__file__).resolve().parent / "prompts"
SPEC_AUDIT = False  # set from --spec-audit in main(); gates the rule_inventory / self_descriptive case-testing stages


def load_prompt_text(name: str) -> str:
    """Load one prompt template from tools/prompts/ at runtime."""
    return (PROMPT_DIR / name).read_text(encoding="utf-8")


def _render_prompt(name: str, values: Dict[str, Any]) -> str:
    text = load_prompt_text(name)
    for key, value in values.items():
        text = text.replace("${" + key + "}", str(value))
    return text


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
    return _render_prompt("blind_reader.md", {"persona_name": (persona['name']), "persona_prior_knowledge": (persona['prior_knowledge']), "persona_reading_mode": (persona['reading_mode']), "persona_primary_skepticism": (persona['primary_skepticism']), "persona_success_criterion": (persona['success_criterion']), "persona_id": (persona['id']), "draft": (draft)})


def depth_prompt(passage: str, audience: str, draft: str = "", ledger: str = "") -> str:
    return _render_prompt("depth_reader.md", {"audience": (audience), "passage": (passage), "ledger": (ledger), "draft": (draft)})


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
    return _render_prompt("point_in_text.md", {"audience": (audience), "construct": (construct), "construct_2": (construct), "cases_block": (cases_block), "truncated_draft": (truncated_draft), "routing_draft": (routing_draft)})


def ledger_prompt(draft: str) -> str:
    return _render_prompt("ledger_extraction.md", {"draft": (draft)})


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
    return _render_prompt("self_consistency.md", {"ledger": (ledger), "draft": (draft)})


def prosecution_prompt(draft: str, ledger: str) -> str:
    return _render_prompt("prosecution.md", {"ledger": (ledger), "draft": (draft)})


def defence_prompt(draft: str, ledger: str, prosecution_case: str) -> str:
    return _render_prompt("defence.md", {"prosecution_case": (prosecution_case), "ledger": (ledger), "draft": (draft)})


def ledger_brief_prompt(draft: str, entry: Dict[str, Any]) -> str:
    return _render_prompt("ledger_brief.md", {"entry_get_id": (entry.get('id', '')), "entry_get_quote": (entry.get('quote', '')), "entry_get_location": (entry.get('location', '')), "entry_get_kind": (entry.get('kind', '')), "draft": (draft)})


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
    return _render_prompt("taxonomy_axis_ledger_brief.md", {"render_axis_table_axis_table": (_render_axis_table(axis_table)), "draft": (draft)})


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
    return _render_prompt("scan_reader.md", {"SCAN_BULLET_WORD_CEILING": (SCAN_BULLET_WORD_CEILING), "SCAN_BULLET_WORD_CEILING_2": (SCAN_BULLET_WORD_CEILING), "SCAN_BULLET_WORD_CEILING_3": (SCAN_BULLET_WORD_CEILING), "scan_view": (scan_view)})


def discovery_prompt(draft: str, audience: str, routed_different_family: bool = False) -> str:
    routing = (
        "Routing (Tier 3 cross-model pilot): you run in a different model family from the family running the rest of this loop, as one reader of a three-run pilot. Your findings are triaged in this same pass under the two-track rule (Track 1, verified defects; Track 2, argued readings), on the same footing as every other reader's. Report as below; the routing changes nothing in your brief except that your model family and blindness basis are recorded with your report.\n\n"
        if routed_different_family
        else ""
    )
    return _render_prompt("discovery_reader.md", {"routing": (routing), "audience": (audience), "draft": (draft)})


def closed_book_probe_prompt(probe: Dict[str, Any], draft: str) -> str:
    return _render_prompt("closed_book_probe.md", {"probe_get_question": (probe.get('question', '')), "json_dumps_probe_get_question": (json.dumps(probe.get('question', ''))), "draft": (draft)})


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
    return _render_prompt("triage_editor.md", {"pass_num": (pass_num), "phase": (phase), "pass_num_2": (pass_num), "pass_num_3": (pass_num), "rulebook": (rulebook), "json_dumps_invariants_indent_2": (json.dumps(invariants, indent=2)), "json_dumps_decision_log_indent_2": (json.dumps(decision_log, indent=2)), "json_dumps_reports_indent_2": (json.dumps(reports, indent=2)), "draft": (draft)})


def writer_prompt(
    rulebook: str,
    invariants: Dict[str, Any],
    decision_log: Dict[str, Any],
    edit_brief: List[Dict[str, Any]],
    draft: str,
    synthesis_brief: List[Dict[str, Any]] = None,
) -> str:
    return _render_prompt("fresh_writer.md", {"rulebook": (rulebook), "json_dumps_invariants_indent_2": (json.dumps(invariants, indent=2)), "json_dumps_decision_log_indent_2": (json.dumps(decision_log, indent=2)), "json_dumps_synthesis_brief_or_indent_2": (json.dumps(synthesis_brief or [], indent=2)), "json_dumps_edit_brief_indent_2": (json.dumps(edit_brief, indent=2)), "draft": (draft)})


def voice_prompt(draft: str) -> str:
    return _render_prompt("voice_economy.md", {"draft": (draft)})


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
    return _render_prompt("final_aicheck.md", {"rulebook": (rulebook), "json_dumps_invariants_indent_2": (json.dumps(invariants, indent=2)), "rule_inventory_block": (rule_inventory_block), "json_dumps_decision_log_indent_2": (json.dumps(decision_log, indent=2)), "draft": (draft)})


def prose_read_prompt(draft: str, audience: str) -> str:
    return _render_prompt("final_prose_read.md", {"audience": (audience), "draft": (draft)})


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
    return _render_prompt("regression_verifier.md", {"self_descriptive_block": (self_descriptive_block), "len_prior_draft_split": (len(prior_draft.split())), "len_revised_draft_split": (len(revised_draft.split())), "rulebook": (rulebook), "json_dumps_invariants_indent_2": (json.dumps(invariants, indent=2)), "rule_inventory_block": (rule_inventory_block), "json_dumps_synthesis_brief_or_indent_2": (json.dumps(synthesis_brief or [], indent=2)), "json_dumps_edit_brief_or_indent_2": (json.dumps(edit_brief or [], indent=2)), "json_dumps_decision_log_indent_2": (json.dumps(decision_log, indent=2)), "prior_draft": (prior_draft), "revised_draft": (revised_draft)})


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
        verifier_prompt(rulebook, invariants, decision_log, prior_draft, draft, (invariants.get("rule_inventory") if SPEC_AUDIT else None), edit_brief, synthesis_brief),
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
    parser.add_argument("--spec-audit", action="store_true", help="Opt-in preset: enable the rule_inventory / self_descriptive case-testing stages in the verifier and final check prompts (default off).")
    parser.add_argument("--max-passes", type=int, default=4, help="Execution circuit-breaker cap for reader passes.")
    parser.add_argument("--model", default=os.environ.get("LLM_MODEL", "gpt-4.1"), help="Model identifier.")
    parser.add_argument("--base-url", default=os.environ.get("LLM_BASE_URL", "https://api.openai.com/v1"), help="OpenAI-compatible base URL.")
    args = parser.parse_args()
    global SPEC_AUDIT
    SPEC_AUDIT = bool(args.spec_audit)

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

        # The retired tightening role is retired: no challenger report is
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
        final_aicheck_prompt(rulebook, invariants, decision_log, pre_final, (invariants.get("rule_inventory") if SPEC_AUDIT else None)),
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

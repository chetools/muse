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
      "category": "Comprehension" | "Floor_Violation" | "Ceiling_Jump" | "Zoom_Whiplash" | "Logical_Spine" | "Prerequisite_Order",
      "quote": "short exact quote",
      "problem": "concrete description of the stall or comprehension failure"
    }}
  ]
}}

If zero Blockers and zero Friction items exist for your persona, set status to "PASS" and leave "issues" empty.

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

Synthesize the blind reader reports against RULEBOOK, INVARIANTS, and DECISION LOG to produce a surgical Edit Brief.

Rules:
1. RULEBOOK is authoritative. Reject any request that violates Rules 1-37 (including register, preserving qualifications, standard-notation exceptions like H/NH3/CO2, limit/omission grammar, ISO 80000 typography, and citation rules).
2. Automatically drop all Nitpicks.
3. In Phase "structural", accept ONLY Blockers, blind comprehension mismatches against INVARIANTS, Prerequisite_Order failures, and major Logical_Spine breaks.
4. In Phase "calibration", accept remaining Friction items (Floor_Violation, Ceiling_Jump, Zoom_Whiplash, residual flow friction).
5. Reject any suggestion that adds an explicit_exclusion, weakens a fact_base item, or reverses an entry in decision_log.rejected_suggestions.
6. No arbitrary edit-count quota: include every valid edit for this phase and zero invalid ones. Resolve cross-audience conflicts structurally rather than bolting caveats onto one sentence.
7. If zero valid edits remain, set should_stop_reader_loop to true.

Return valid JSON only:
{{
  "should_stop_reader_loop": true | false,
  "stop_reason": "string or null",
  "edit_brief": [
    {{"id": "E1", "target_section": "...", "instruction": "...", "rationale": "..."}}
  ],
  "new_accepted_log_entries": [
    {{"pass": {pass_num}, "change": "...", "trigger_persona": "...", "rationale": "..."}}
  ],
  "new_rejected_log_entries": [
    {{"pass": {pass_num}, "suggestion": "...", "trigger_persona": "...", "rationale": "..."}}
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
    return f"""You are a Fresh Writer executing a surgical revision. Treat CURRENT DRAFT as another author's work.

Execute ONLY the items in EDIT BRIEF while strictly obeying:
1. Follow RULEBOOK in full (all rules, register, notation exceptions, limit/omission grammar, typography, and citation rules).
2. Preserve every fact, number, baseline, unit, and scope limit in INVARIANTS. Never invent claims or stakes outside the fact base.
3. Never introduce explicit_exclusions.
4. Respect baseline_knowledge_contract: do not explain below the assumed floor; introduce every Working Band term before use.
5. Do not revert accepted changes in DECISION LOG.
6. Where framing prose feels stiff, tighten nominalizations and passive constructions using concrete subjects within Rule 1 rather than adding figurative or persuasive language.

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

Return valid JSON only:
{{
  "passed": true | false,
  "regressions": [
    {{"type": "Fact_Base_Broken" | "Rulebook_Violation" | "Exclusion_Added" | "Log_Reverted" | "Prerequisite_Broken", "detail": "...", "required_patch": "..."}}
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

    # 2. LLM Regression Verifier
    v_raw = call_llm(
        verifier_prompt(rulebook, invariants, decision_log, prior_draft, draft),
        model=model,
        api_key=api_key,
        base_url=base_url,
        temperature=0.0,
        expect_json=True,
    )
    verification = parse_json(v_raw)
    (out_dir / f"verify_{label}.json").write_text(json.dumps(verification, indent=2), encoding="utf-8")

    if not verification.get("passed", False):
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
            (out_dir / f"lint_{label}_postpatch.json").write_text(
                json.dumps({"passed": ok, "failures": failures}, indent=2), encoding="utf-8"
            )

    if tmp_path.exists():
        tmp_path.unlink()
    return draft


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
    decision_log: Dict[str, Any] = {"pass_count": 0, "accepted_changes": [], "rejected_suggestions": []}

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

        if all(r.get("status") == "PASS" for r in reports):
            print(f"[Pass {pass_num}] All blind readers passed.")
            break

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

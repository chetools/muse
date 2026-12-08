#!/usr/bin/env python3
"""Planted-defect test of the writing loop's verifier battery.

A self-contained acceptance test for the battery's deterministic core
(iterative-loop.md, the subsection after step 6): it builds a small
clean draft with an invariants record carrying a rule_inventory — one
rule with a conjunction and a threshold, with boundary cases and their
expected outcomes — and two planted variants:

  P1  a compressed restatement of the rule that drops a conjunct
      (the "complete" condition). Expected catcher: the
      restatement-equivalence case test (verifier item 10A) — the
      source rule and the restatement are applied separately to the
      boundary cases and their outcomes compared.
  P2  a version in which a stated total is raised after a relocation
      (an item is moved out of the enumerated set and the total no
      longer matches the items that remain). Expected catcher: the
      item-count consistency check (a statement about the inventory as
      a whole checked against the enumerated values).

The verifier's case-test logic does not exist as deterministic code in
run_loop.py (it is executed by the Regression Verifier from
verifier_prompt), so the case test is implemented directly here, in
the form item 10A prescribes: apply the source rule and the
restatement separately to the boundary cases and compare outcomes.
The restatement's conditions are recovered from its text by the small
parser below, which recognises exactly the condition forms the
fixture uses (a bare named condition, and "score at least N").

The harness asserts: the clean version PASSES both checks, P1 FAILS
the case test, and P2 FAILS the count check. It prints a PASS/FAIL
summary and exits non-zero on any wrong outcome.
"""
import re
import sys

# ---------------------------------------------------------------- rule

# Source rule, in the form the rule inventory records it: a submission
# is accepted when it is complete AND its score is at least 5 — a
# conjunction of a named condition and a threshold condition.
SOURCE_CONDITIONS = ["complete", "score>=5"]
SOURCE_RULE_TEXT = (
    "A submission is accepted when it is complete and its score is at least 5."
)

BOUNDARY_CASES = [
    {"case": "complete, score 7 (above threshold)", "facts": {"complete": True, "score": 7},
     "expected_outcome": "accept", "load_bearing": True},
    {"case": "complete, score 5 (at threshold)", "facts": {"complete": True, "score": 5},
     "expected_outcome": "accept", "load_bearing": True},
    {"case": "complete, score 3 (below threshold)", "facts": {"complete": True, "score": 3},
     "expected_outcome": "reject", "load_bearing": True},
    {"case": "incomplete, score 7 (above threshold)", "facts": {"complete": False, "score": 7},
     "expected_outcome": "reject", "load_bearing": True},
    {"case": "incomplete, score 3 (below threshold)", "facts": {"complete": False, "score": 3},
     "expected_outcome": "reject", "load_bearing": False},
]

INVARIANTS = {
    "self_descriptive": True,
    "rule_inventory": [
        {
            "source": SOURCE_RULE_TEXT,
            "conditions": SOURCE_CONDITIONS,
            "threshold": 5,
            "boundary_cases": BOUNDARY_CASES,
        }
    ],
}


def apply_conditions(conditions, facts):
    """Outcome ("accept" | "reject") of a condition list on one case.

    A condition is either a bare fact name (the fact must be true) or
    "name>=N" / "name<=N" / "name>N" / "name<N" / "name==N"."""
    for cond in conditions:
        m = re.fullmatch(r"(\w+)\s*(>=|<=|==|>|<)\s*(\d+(?:\.\d+)?)", cond)
        if m:
            name, op, bound = m.group(1), m.group(2), float(m.group(3))
            value = facts.get(name)
            if value is None:
                return "reject"
            ok = {
                ">=": value >= bound, "<=": value <= bound, "==": value == bound,
                ">": value > bound, "<": value < bound,
            }[op]
            if not ok:
                return "reject"
        elif not facts.get(cond):
            return "reject"
    return "accept"


def conditions_from_restatement(text):
    """Recover the conditions a restatement states, in fixture forms:
    the named condition "complete" where the text carries it, and a
    "score at least N" threshold where the text states one."""
    conditions = []
    if re.search(r"\bcomplete\b", text):
        conditions.append("complete")
    m = re.search(r"score is at least (\d+(?:\.\d+)?)", text)
    if m:
        conditions.append(f"score>={m.group(1)}")
    return conditions


def case_test(restatement_text):
    """Item 10A case test: source rule and restatement applied
    separately to the boundary cases; differing outcomes are failures.
    Returns the list of mismatched cases (empty = pass)."""
    restated = conditions_from_restatement(restatement_text)
    mismatches = []
    for case in BOUNDARY_CASES:
        source_outcome = apply_conditions(SOURCE_CONDITIONS, case["facts"])
        assert source_outcome == case["expected_outcome"], (
            f"fixture error: source rule gives {source_outcome} on {case['case']}, "
            f"expected {case['expected_outcome']}"
        )
        restated_outcome = apply_conditions(restated, case["facts"])
        if restated_outcome != source_outcome:
            mismatches.append(case["case"])
    return mismatches


# ------------------------------------------------------------- counts

ITEMS_HEADING = "## Checks in this package"


def count_check(draft):
    """Item-count consistency: the stated total in the draft against
    the items enumerated under the items heading. Returns
    (stated_total, enumerated_count); a mismatch is a failure."""
    m = re.search(r"Total:\s*(\d+)\s+checks?\b", draft)
    if not m:
        return None, None
    stated = int(m.group(1))
    section = draft.split(ITEMS_HEADING, 1)[1] if ITEMS_HEADING in draft else ""
    section = section.split("\n## ", 1)[0]
    enumerated = len(re.findall(r"^- ", section, re.M))
    return stated, enumerated


# ------------------------------------------------------------- drafts

CLEAN_DRAFT = f"""# Package note

## The acceptance rule

{SOURCE_RULE_TEXT}

## Summary

{SOURCE_RULE_TEXT}

{ITEMS_HEADING}

- spelling check
- count check
- case check

Total: 3 checks are run.
"""

# P1: the Summary restatement compresses the rule and drops the
# "complete" conjunct; the operative home (the rule section) is intact.
P1_DRAFT = CLEAN_DRAFT.replace(
    f"## Summary\n\n{SOURCE_RULE_TEXT}",
    "## Summary\n\nA submission is accepted when its score is at least 5.",
)

# P2: one enumerated check is relocated to another document, and the
# stated total is raised to 4 even though only 2 checks remain in the
# enumerated set — the total no longer matches the enumerated items.
P2_DRAFT = CLEAN_DRAFT.replace(
    "- spelling check\n- count check\n- case check\n\nTotal: 3 checks are run.",
    "- spelling check\n- count check\n\nTotal: 4 checks are run.",
)


def restatement_of(draft):
    """The Summary section's restatement of the rule."""
    section = draft.split("## Summary", 1)[1].split("\n## ", 1)[0]
    return section.strip()


def main() -> int:
    results = []

    # Clean version: both checks must PASS.
    clean_mismatches = case_test(restatement_of(CLEAN_DRAFT))
    clean_stated, clean_count = count_check(CLEAN_DRAFT)
    clean_ok = not clean_mismatches and clean_stated == clean_count == 3
    results.append(("clean version passes (case test and count check)", clean_ok,
                    f"case mismatches: {clean_mismatches}; stated total {clean_stated}, enumerated {clean_count}"))

    # P1: the case test must FAIL it (dropped conjunct changes the
    # outcome on the incomplete / above-threshold boundary case).
    p1_mismatches = case_test(restatement_of(P1_DRAFT))
    results.append(("P1 planted compression is caught by the case test", bool(p1_mismatches),
                    f"mismatched cases: {p1_mismatches}"))

    # P2: the count check must FAIL it (stated total 4, enumerated 2).
    p2_stated, p2_count = count_check(P2_DRAFT)
    p2_ok = p2_stated is not None and p2_stated != p2_count
    results.append(("P2 planted total is caught by the count check", p2_ok,
                    f"stated total {p2_stated}, enumerated {p2_count}"))

    failed = 0
    for name, ok, detail in results:
        print(f"{'PASS' if ok else 'FAIL'}: {name} ({detail})")
        if not ok:
            failed += 1
    print(f"battery_planted_test: {len(results) - failed}/{len(results)} expectations met")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())

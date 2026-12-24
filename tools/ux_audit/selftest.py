#!/usr/bin/env python3
"""Unit self-test for the VACUOUS_PASS gate (stdlib only).

Run: python3 selftest.py  -> prints SELFTEST PASS, exit 0.
"""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from runner import vacuous_failures


def main():
    passed = {"new_invariants": [
        {"id": "a", "checked_nodes": 3, "status": "PASS"}], "findings": []}
    assert vacuous_failures(passed) == [], vacuous_failures(passed)

    vacuous = {"new_invariants": [
        {"id": "a", "checked_nodes": 0, "status": "FAIL"}], "findings": []}
    assert len(vacuous_failures(vacuous)) == 1

    flagged = {"new_invariants": [], "findings": [
        {"category": "VACUOUS_PASS", "detail": "checked_nodes=0"}]}
    assert len(vacuous_failures(flagged)) == 1

    empty = {"new_invariants": [], "findings": []}
    assert vacuous_failures(empty) == []

    print("SELFTEST PASS (4 cases)")
    return 0


if __name__ == "__main__":
    sys.exit(main())

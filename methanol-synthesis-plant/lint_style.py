#!/usr/bin/env python3
"""Deterministic prose style linter for methanol-synthesis-plant.

Enforces WRITING_STYLE.md hard bans (exit 1 on violation):
  - zero em-dashes (U+2014)
  - zero personal pronouns (we/our/you/your/I/my/us)
  - zero banned AI hype words
  - zero simulator vendor names

Flags advisory items (printed as WARN; exit 1 only with --strict):
  - meta-signposts ("This section states...", "In this section...")
  - English word equations ("carbon monoxide + 2 hydrogen", "methanol + water")
  - internal UI / software-stack jargon scheduled for removal in Passes 1 & 5
"""
from __future__ import annotations

import argparse
import ast
import html
import os
import re
import sys
from dataclasses import dataclass
from pathlib import Path
from typing import List, Tuple

HERE = Path(__file__).resolve().parent

BANNED_HYPE_RE = re.compile(
    r"\b(?:"
    r"crucial|robust|intricate|interplay|landscape|tapestry|pivotal|"
    r"delve|delves|delved|delving|"
    r"showcase|showcases|showcased|showcasing|"
    r"underscore|underscores|underscored|underscoring|"
    r"highlight|highlights|highlighted|highlighting|"
    r"ensure|ensures|ensured|ensuring|"
    r"notable|notably|groundbreaking|impressive|impressively|"
    r"seamless|seamlessly"
    r")\b",
    re.IGNORECASE,
)

# Narrow UI-action allowlist in template.html so literal PFD visual highlighting
# does not false-positive as prose hype before Pass 5 copy cleanup.
UI_HIGHLIGHT_ALLOW_RE = re.compile(
    r"(?:clear\s+highlight|highlight\s+(?:topology|coupled|on\s+pfd))",
    re.IGNORECASE,
)

PRONOUN_CI_RE = re.compile(
    r"\b(?:we|our|ours|ourselves|you|your|yours|yourself|yourselves|my|mine|myself)\b",
    re.IGNORECASE,
)
PRONOUN_US_RE = re.compile(r"\bus\b")
PRONOUN_I_RE = re.compile(r"\bI\b")
ROMAN_I_BEFORE_RE = re.compile(
    r"\b(?:Stage|Phase|Section|Part|Type|Grade|Class|Table|Figure|Fig\.|Eq\.|"
    r"Case|Group|Method|Option|Series|Tier|Level|Model|Regime|Zone|Stream|"
    r"Loop|Train|Step|Pass|Column|Reactor|Appendix|Chapter|Volume|Vol\.|No\.)\s+$"
)
ROMAN_I_AFTER_RE = re.compile(r"^(?:\s*[-–/]\s*|\s*(?:,|and|or|to)\s+II\b)")

# Vendor tokens assembled from parts so this file holds no literal vendor name.
VENDOR_TOKENS = [
    "chem" + "cad",
    "aspen" + "plus",
    "aspen" + "hysys",
    "hy" + "sys",
    "uni" + "sim",
    "pro/" + "ii",
    "dw" + "sim",
]
VENDOR_RE = re.compile(
    r"\b(?:" + "|".join(re.escape(tok) for tok in VENDOR_TOKENS) + r")\b",
    re.IGNORECASE,
)

META_SIGNPOST_RE = re.compile(
    r"\b(?:"
    r"this\s+section\s+(?:states|describes|explains|covers|presents|summarizes|outlines|shows)|"
    r"in\s+this\s+section|"
    r"this\s+tab\s+(?:states|describes|explains|covers|presents|shows)|"
    r"as\s+(?:discussed|noted|described|shown)\s+(?:above|below)"
    r")\b",
    re.IGNORECASE,
)

CHEM_WORD = (
    r"(?:carbon\s+monoxide|carbon\s+dioxide|hydrogen|methanol|water|"
    r"methane|steam|oxygen|nitrogen|syngas)"
)
WORD_EQ_RE = re.compile(
    rf"\b{CHEM_WORD}\s*\+\s*(?:\d+\s*)?{CHEM_WORD}\b",
    re.IGNORECASE,
)

INTERNAL_JARGON_RE = re.compile(
    r"(?:"
    r"Boundary\s+Coach|"
    r"RegimeDiagnostic|"
    r"Solver-truth-only|"
    r"Design-Spec\s+Pin|"
    r"\bDOF\s+(?:role|handle)\b|"
    r"Cause-and-Effect\s+Topology|"
    r"Matrix\s+Array|"
    r"3D:\s*0/3|"
    r"precomputed\s+3x3\s+studio|"
    r"Legacy\s+5-Input|"
    r"\bWebAssembly\b|"
    r"46-stream\s+studio|"
    r"coupled\s+Python\s+model"
    r")",
    re.IGNORECASE,
)


@dataclass
class Finding:
    severity: str  # "ERROR" or "WARN"
    rule: str
    file: str
    line: int
    snippet: str


def _blank_preserving_newlines(match: re.Match) -> str:
    return "\n" * match.group(0).count("\n")


def _extract_markdown_prose_lines(raw: str) -> List[Tuple[int, str]]:
    text = re.sub(r"```.*?```", _blank_preserving_newlines, raw, flags=re.S)
    text = re.sub(r"\$\$.*?\$\$", _blank_preserving_newlines, text, flags=re.S)
    lines: List[Tuple[int, str]] = []
    for idx, line in enumerate(text.splitlines(), start=1):
        # Strip inline code, inline math, and markdown link destinations.
        cleaned = re.sub(r"`[^`]+`", " ", line)
        cleaned = re.sub(r"\$[^$\n]+\$", " ", cleaned)
        cleaned = re.sub(r"\]\([^)]+\)", "]", cleaned)
        lines.append((idx, cleaned))
    return lines


def _extract_html_prose_lines(raw: str) -> List[Tuple[int, str]]:
    text = re.sub(r"<!--.*?-->", _blank_preserving_newlines, raw, flags=re.S)
    text = re.sub(
        r"<(script|style|svg|pre|code)\b[^>]*>.*?</\1>",
        _blank_preserving_newlines,
        text,
        flags=re.S | re.I,
    )
    text = re.sub(r"<[^>]+>", _blank_preserving_newlines, text)
    lines: List[Tuple[int, str]] = []
    for idx, line in enumerate(text.splitlines(), start=1):
        cleaned = html.unescape(line)
        cleaned = re.sub(r"\$[^$\n]+\$", " ", cleaned)
        lines.append((idx, cleaned))
    return lines


def _extract_term_notes_lines(path: Path) -> List[Tuple[int, str]]:
    """Extract string values from python/term_notes.py if present."""
    raw = path.read_text(encoding="utf-8")
    tree = ast.parse(raw, filename=str(path))
    lines: List[Tuple[int, str]] = []
    for node in ast.walk(tree):
        if isinstance(node, ast.Constant) and isinstance(node.value, str):
            # Skip short keys/identifiers; lint actual note prose strings.
            if len(node.value.split()) >= 5:
                cleaned = re.sub(r"\$[^$\n]+\$", " ", node.value)
                lines.append((getattr(node, "lineno", 1), cleaned))
    return lines


def _check_lines(
    rel_name: str,
    raw: str,
    prose_lines: List[Tuple[int, str]],
    is_html: bool = False,
) -> List[Finding]:
    findings: List[Finding] = []

    # 1. Hard ERROR: em-dashes anywhere in raw source.
    for idx, raw_line in enumerate(raw.splitlines(), start=1):
        if "\u2014" in raw_line:
            findings.append(
                Finding("ERROR", "em-dash", rel_name, idx, raw_line.strip()[:100])
            )

    # 2. Line-by-line prose checks.
    for idx, line in prose_lines:
        stripped = line.strip()
        if not stripped:
            continue

        # Hard ERROR: personal pronouns
        for m in PRONOUN_CI_RE.finditer(line):
            findings.append(
                Finding("ERROR", "personal-pronoun", rel_name, idx, f"{m.group(0)!r} in: {stripped[:90]}")
            )
        for m in PRONOUN_US_RE.finditer(line):
            findings.append(
                Finding("ERROR", "personal-pronoun", rel_name, idx, f"{m.group(0)!r} in: {stripped[:90]}")
            )
        for m in PRONOUN_I_RE.finditer(line):
            before = line[: m.start()]
            after = line[m.end() :]
            if ROMAN_I_BEFORE_RE.search(before) or ROMAN_I_AFTER_RE.search(after):
                continue
            findings.append(
                Finding("ERROR", "personal-pronoun", rel_name, idx, f"{m.group(0)!r} in: {stripped[:90]}")
            )

        # Hard ERROR: banned AI hype words
        for m in BANNED_HYPE_RE.finditer(line):
            if is_html and m.group(0).lower().startswith("highlight"):
                window = line[max(0, m.start() - 12) : min(len(line), m.end() + 24)]
                if UI_HIGHLIGHT_ALLOW_RE.search(window):
                    continue
            findings.append(
                Finding("ERROR", "banned-hype", rel_name, idx, f"{m.group(0)!r} in: {stripped[:90]}")
            )

        # Hard ERROR: simulator vendor names
        for m in VENDOR_RE.finditer(line):
            findings.append(
                Finding("ERROR", "vendor-name", rel_name, idx, f"{m.group(0)!r} in: {stripped[:90]}")
            )

        # Advisory WARN: meta-signposts
        for m in META_SIGNPOST_RE.finditer(line):
            findings.append(
                Finding("WARN", "meta-signpost", rel_name, idx, f"{m.group(0)!r} in: {stripped[:90]}")
            )

        # Advisory WARN: English word equations
        for m in WORD_EQ_RE.finditer(line):
            findings.append(
                Finding("WARN", "word-equation", rel_name, idx, f"{m.group(0)!r} in: {stripped[:90]}")
            )

        # Advisory WARN: internal UI / software-stack jargon
        for m in INTERNAL_JARGON_RE.finditer(line):
            findings.append(
                Finding("WARN", "internal-jargon", rel_name, idx, f"{m.group(0)!r} in: {stripped[:90]}")
            )

    return findings


def run_lint(root: Path = HERE) -> Tuple[List[Finding], List[Finding]]:
    all_findings: List[Finding] = []

    theory_path = root / "theory.md"
    if theory_path.exists():
        raw = theory_path.read_text(encoding="utf-8")
        all_findings.extend(
            _check_lines("theory.md", raw, _extract_markdown_prose_lines(raw), is_html=False)
        )

    tmpl_path = root / "template.html"
    if tmpl_path.exists():
        raw = tmpl_path.read_text(encoding="utf-8")
        all_findings.extend(
            _check_lines("template.html", raw, _extract_html_prose_lines(raw), is_html=True)
        )

    notes_path = root / "python" / "term_notes.py"
    if notes_path.exists():
        raw = notes_path.read_text(encoding="utf-8")
        all_findings.extend(
            _check_lines("python/term_notes.py", raw, _extract_term_notes_lines(notes_path), is_html=False)
        )

    errors = [f for f in all_findings if f.severity == "ERROR"]
    warnings = [f for f in all_findings if f.severity == "WARN"]
    return errors, warnings


def main(argv: List[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Lint methanol-synthesis-plant prose against WRITING_STYLE.md.")
    parser.add_argument(
        "--strict",
        action="store_true",
        help="Treat advisory warnings (meta-signposts, word equations, internal jargon) as failures.",
    )
    args = parser.parse_args(argv)

    errors, warnings = run_lint(HERE)
    for f in errors:
        print(f"ERROR [{f.rule}] {f.file}:{f.line}: {f.snippet}")
    for f in warnings:
        print(f"WARN  [{f.rule}] {f.file}:{f.line}: {f.snippet}")

    print(f"LINT SUMMARY: {len(errors)} error(s), {len(warnings)} warning(s)")
    if errors or (args.strict and warnings):
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())

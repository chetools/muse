#!/usr/bin/env python3
"""Demonstration that run_loop.py loads every prompt from tools/prompts/*.md."""
import sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent))
import run_loop

def main() -> int:
    files = sorted(run_loop.PROMPT_DIR.glob("*.md"))
    print(f"prompt directory: {run_loop.PROMPT_DIR}")
    print(f"prompt files found: {len(files)}")
    for f in files:
        print(f"  loaded {f.name}: {len(run_loop.load_prompt_text(f.name))} chars")
    persona = {"id": "demo", "name": "Demo Persona", "prior_knowledge": "PK",
               "reading_mode": "RM", "primary_skepticism": "PS", "success_criterion": "SC"}
    rendered = run_loop.reader_prompt(persona, "DEMO DRAFT")
    assert "Demo Persona" in rendered and "DEMO DRAFT" in rendered and "${" not in rendered
    assert "other_friction" in rendered and "stop_point" in rendered
    print("rendered blind_reader.md with persona and draft substituted; no unresolved placeholders")
    print(f"SPEC_AUDIT default: {run_loop.SPEC_AUDIT}")
    return 0

if __name__ == "__main__":
    sys.exit(main())

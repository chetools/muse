# Technical Writing Iterative Add-On (For Muse)

This add-on is integrated into the existing `writing-skills` package. It does **not** replace or modify the existing rules, register, notation exceptions, typography, citations, or subtraction policy. The existing package remains the sole rulebook authority.

## Contents, as installed in this package

- `references/iterative-loop.md` — Four-role stateless multi-perspective workflow and prompt templates (Blind Readers, Triage Editor, Fresh Writer, Final `ai-check.md` Pass, Regression Verifier).
- `invariants.example.json` — Starter invariants template linking the Fact Base, Explicit Exclusions, Baseline Knowledge Contract, and reader personas. Installed at the package root.
- `tools/run_loop.py` — Zero-dependency Python orchestrator that loads `SKILL.md` and `references/ai-check.md` verbatim, runs parallel isolated Blind Readers, maintains `decision_log.json`, and gates every edit through `tools/lint_prose.py` and `tools/check_draft.py`.

## Installation in this package

The three files are installed at the locations above, matching this package's layout (`references/` for loaded reference files, `tools/` for scripts). No existing file was overwritten. `SKILL.md` carries one optional line in its Use list pointing to `references/iterative-loop.md` and `tools/run_loop.py`; the package files and deterministic checkers remain authoritative.

## Running the Stateless Loop

Run from the package root (the directory holding `SKILL.md`):

```bash
export LLM_API_KEY="your-key"
export LLM_BASE_URL="https://openrouter.ai/api/v1"   # optional; defaults to OpenAI
export LLM_MODEL="anthropic/claude-sonnet-4"         # optional; defaults to gpt-4.1

python3 tools/run_loop.py \
  --draft your_draft.md \
  --invariants invariants.example.json \
  --rule-files SKILL.md references/ai-check.md \
  --check-cmds "python3 tools/lint_prose.py {draft} --strict" "python3 tools/check_draft.py {draft}" \
  --out-dir ./loop_out
```

## Check-command flags and exit codes (verified against this package)

- `tools/lint_prose.py <file.md|file.txt> [--strict]` — prints one line per flag and a trailing `N flags` summary. Exit 0 always, except: exit 1 under `--strict` when any flag is printed, and exit 1 on a failed `--selftest` fixture. The `--strict` flag in the example is therefore required for linting to gate the loop.
- `tools/check_draft.py <file.md> [--check baseline|strength|symbols|moves]` — prints one line per flag and a trailing `N flags` summary. Exit 0 always, except exit 2 on a usage error and exit 1 on a failed `--selftest` fixture. Because its exit code does not signal flags, `run_loop.py` also treats its printed flag lines as a gate failure, so both commands in the example gate out of the box. Its `strength-not-applicable` and `moves-not-applicable` lines (a check not run, for example where a draft has no abstract heading) are counted in its summary but are not flags, and `run_loop.py` excludes them from the gate.

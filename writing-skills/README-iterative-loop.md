# Writing-Skills Iterative Add-On (For Muse)

This add-on is integrated into the existing `writing-skills` package. It does **not** replace or modify the existing rules, register, notation, typography, citations, or subtraction policy. The existing package remains the sole rulebook authority.

## Contents, as installed in this package

- `references/iterative-loop.md` — Stateless multi-perspective workflow and prompt templates for the current loop: ledger extraction (step 1A) producing the commitments ledger, the risk-ranked sentence inventory, Blind Readers including a Skeptical Domain Peer, a Discovery Reader with no defect taxonomy, the Depth Pass (focused-in-context: the whole document and the ledger as evidence, one assigned passage), a Self-Consistency Reader checking every passage against the ledger, a Prosecution/Defence pair arguing whether the document does what it says it does, ledger-derived briefs rotating across ledger entries, candidate classes for findings that fit no existing class, two-track triage (verified defects apart from argued readings), a Triage Editor, a Fresh Writer, a Voice & Economy Critic, the Final `ai-check.md` Pass, a Final Prose Read, a Regression Verifier, and the convergence handoff that closes the run — with the invocation gauge that decides when the loop runs and when direct work is used instead.
- `invariants.example.json` — Starter invariants template linking the Fact Base, Explicit Exclusions, Baseline Knowledge Contract, and reader personas. Installed at the package root.
- `tools/run_loop.py` — Zero-dependency Python orchestrator that loads `SKILL.md` and `references/ai-check.md` verbatim, runs the loop's readers in isolated calls, maintains `decision_log.json`, writes `commitments_ledger.json` and `risk_inventory.json` at ledger extraction and `convergence_handoff.md` at the close, and gates every edit through `tools/lint_prose.py` and `tools/check_draft.py`.

## Fact-check holds

When Triage classifies an item `Held—Fact_Check` under the Fact-Check Escalation in `references/iterative-loop.md` — in a reader pass or in the Voice phase — the runner writes `fact_check_queue.json` and `decision_log.json` in the output directory and exits with code 3. That exit is a pause, not a failure and not convergence: the coordinator researches the held items online against primary sources, reports them to the user, corrects the fact base in the invariants file and every occurrence in the draft, and closes each item in `decision_log.json` under a closed status: `closed-corrected` (with verdict, source, and corrected statement), `retained-and-marked`, or `cut`. A claim retained after an inconclusive verdict is closed as `retained-and-marked`: the delivered document itself points out the unresolved concern at the point of the claim, the log records the retention ground and each mark's location and exact text, and the Regression Verifier checks every retained occurrence for its mark. Any other status, or a missing verdict, leaves the item unresolved. A re-run loads the existing `decision_log.json` rather than resetting it, and exits with code 3 again while any held item in it is still unresolved.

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

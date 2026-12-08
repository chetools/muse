# Editorial Loop

An opt-in companion skill to `writing-skills`. It reviews a document through blind readers, a triage gate, a fresh writer, and regression verification, in cycles that stop on a stated rule rather than on satisfaction.

Load it when a document meets the invocation gauge in `SKILL.md`: long or repeatedly revised, written for a wide audience range, externally sent with costly defects, able to fail in several independent ways, or already missed by a single-pass check. For anything smaller, work directly under `writing-skills`.

The six roles:

1. Blind Audience Reader
2. Rigor and Consistency Reader
3. Economy and Structure Reader
4. Triage Editor
5. Fresh Writer
6. Deterministic Gate and Regression Verifier

The full workflow, procedure, tiers, and stopping rule are in `SKILL.md`. Prompt text lives only in `tools/prompts/`; the runner is `tools/run_loop.py`.

Run from this directory:

```bash
export LLM_API_KEY=<your key>
python3 tools/run_loop.py \
  --draft your_draft.md \
  --invariants invariants.example.json \
  --rule-files <writing-skills SKILL.md and ai-check.md paths> \
  --check-cmds "python3 <writing-skills>/tools/lint_prose.py {draft} --strict" "python3 <writing-skills>/tools/check_draft.py {draft}" \
  --out-dir ./loop_out
```

Add `--spec-audit` to enable the opt-in `rule_inventory` / `self_descriptive` case-testing stages; they are off by default. A fact-check hold exits with code 3: the coordinator settles the held claims against primary sources, corrects the fact base and the draft, and re-runs.

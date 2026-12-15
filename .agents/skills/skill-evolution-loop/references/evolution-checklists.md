# Skill Evolution Loop - Triage Rubric, Trigger Audit & Morning Diff

## 1. Ledger Triage Rubric

| Status | Criteria | Action |
| --- | --- | --- |
| `PROMOTE` | `>= 2` independent incidents (or 1 verified P0/data-loss root cause) AND reproducible evidence pointer (commit SHA, test output, raw log) AND non-transient | Auto-apply immediately if additive T0 fix (0 deletions, 0 trigger/LOCKED edits, `< 15%` diff); otherwise stage for Morning Diff |
| `WATCH` | Single verified occurrence (not P0/data-loss) | Leave in Ledger with count `1/2`; do not add to `SKILL.md` yet |
| `QUARANTINE` | Lacks reproducible evidence pointer, or root cause is inferred rather than verified | Flag for human verification; never codify into skills or memories. If the same unresolved symptom appears `>= 2` times, tag `ESCALATE_FOR_INVESTIGATION` and hand off to `systems-dev-loop` or `discovery-loop` |
| `DROP` | Transient outage (Cloudflare 522, expired token, temporary rate limit) or already covered by an existing rule | Mark `DROPPED` with 1-line reason |

## 2. Frozen Trigger-Corpus Regression Check

Whenever an edit touches a skill's YAML `name` or `description`:

1. Test against 10-15 positive prompts that MUST trigger this skill.
2. Test against 5-10 neighbor prompts belonging to sibling skills (e.g., `discovery-loop` vs. `systems-dev-loop` vs. `browser-ux-audit-loop`).
3. Block auto-apply unless positive recall is `>= 95%` and sibling collision is `0%`. Always require human approval before finalizing a description edit.

## 3. Weekly Pruning & Contradiction Linter Checklist

- Flag any rule unreferenced for 30+ days unless tagged `[LOCKED]`.
- Flag any pair of `ALWAYS`/`NEVER` clauses targeting the same tool, file, or workflow across skills.
- Verify every `SKILL.md` stays concise and keeps all stop-gates and prohibitions inline (never buried in `references/`).

## 4. Consolidated Morning Diff Summary Template

```markdown
[OVERNIGHT_EVOLUTION_SUMMARY - <YYYY-MM-DD> EST]
SYNC_STATUS: CLEAN | SYNC_DRIFT (<skills>)
AUTO_APPLIED (low-blast-radius & T0-verified additive bug fixes — exempt from 72h cooldown):
- <skill/memory>: <1-line change + evidence pointer>
AWAITING_HUMAN_APPROVAL (deletions, description edits, >15% structural rewrite, or [LOCKED] only):
- <skill>: <proposed diff summary>
  - Proof non-transient: <2+ incident links or P0 evidence pointer>
  - Trigger check: <recall % / collision %>
ESCALATED_FOR_INVESTIGATION (repeated unresolved symptoms -> systems-dev-loop / discovery-loop):
- <symptom>: <occurrence count + target loop>
WATCH / QUARANTINED: <count + brief list>
```

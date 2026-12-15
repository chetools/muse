---
name: skill-evolution-loop
description: Overnight and periodic skill, memory, and Skill Learnings Ledger maintenance loop. Use for ledger triage, 1:45 AM EST evolution passes, pruning stale rules, Gemini vs. chetools/muse sync checks, or trigger-collision audits.
---
# Skill Evolution Loop

Triage logged learnings, continuously audit recent runs for token/time/friction efficiency during idle windows, update/prune skills and memories safely, enforce conciseness and cross-agent parity, and prevent overnight edits from causing rule bloat, trigger drift, or self-lobotomy—without artificially blocking obvious, zero-uncertainty improvements behind unnecessary human approvals.

## Gate, Authority & Nesting

- **Bypass:** Skip for active daytime feature building/debugging (log a 1-line Ledger entry and defer) or single-line typo fixes requested directly in chat.
- **Precedence & Ownership:** Safety/Privacy > Domain Oracles > Systems & Reliability > Skill Evolution (this loop). Owns Ledger triage, idle-time efficiency/friction reflection, skill/memory promotion and pruning, cross-agent sync verification, and trigger-corpus regression checks. Defers root-cause debugging/repo deploys to `systems-dev-loop`/`discovery-loop` and high-blast-radius edits to human approval.
- **Nesting Cap:** `max_depth: 1`, `max_handoffs: 1`.

## Reference Files (MUST Load Before Executing Matching Step)

- **MUST read `references/evolution-checklists.md` before triaging the ledger or proposing any skill diff:** Triage Rubric (`PROMOTE`, `WATCH`, `QUARANTINE`, `DROP`), Frozen Trigger-Corpus Regression Check, Weekly Pruning Checklist, and Morning Diff Summary template.

## Hard Invariants (Never Move to References)

- **No Lazy-Load Cliff:** Keep all prohibitions, stop-gates, tool-routing boundaries, and failure signatures inline in `SKILL.md`. Offload only examples, templates, and reference tables to `references/` with a mandatory load trigger (`MUST read references/X.md before ...`).
- **Git-First Source of Truth + Hash Gate:** Author skill edits in `chetools/muse` first, verify SHA-256 hashes over `SKILL.md` and `references/`, and sync live Gemini skills only after the repo commit/PR is recorded. Check live vs. repo hashes at pass start; halt autonomous edits on mismatch (`SYNC_DRIFT`).
- **Promotion Hysteresis & Escalation:** Require **>= 2 independent incidents** (or 1 verified P0/data-loss root cause) backed by a reproducible evidence pointer (commit SHA, test output, raw log) before adding a permanent rule to `SKILL.md`; exclude transient network/quota/auth outages. Single occurrences stay `WATCH`; unverified entries stay `QUARANTINED`. If an unresolved symptom repeats `>= 2` times without verified root cause, keep `QUARANTINED` and emit `ESCALATE_FOR_INVESTIGATION` to `systems-dev-loop` or `discovery-loop`.
- **Immutable `[LOCKED]` Invariants:** Never autonomously delete or weaken any rule tagged `[LOCKED]` (or `<!-- LOCKED -->`); propose changes only in a human-reviewed morning diff.
- **Zero-Net-Growth & Risk-Tiered Cooldown:** Adding a rule to `SKILL.md` should merge/retire obsolete wording or offload examples to `references/` to prevent bloat. **Never use the 72-hour cooldown or multi-skill cap to hold back obvious T0-verified additive bug-fix rules or zero-uncertainty efficiency improvements.** Apply the Risk-Tiered Autonomy split below instead:
  - **Auto-apply immediately (EXEMPT from 72h cooldown and `> 2` skills cap):** Typo/path fixes, additive `references/` notes, verified non-invariant memory updates, AND **T0-verified additive bug-fix / efficiency rules** in `SKILL.md` that have **zero deletions, zero `[LOCKED]` edits, zero YAML `description` changes, and `< 15%` `SKILL.md` diff**.
  - **Human-gated (enforce 72h cooldown & Morning Diff Summary):** Any rule deletion, weakening of `[LOCKED]` invariants, YAML `description`/trigger change, or `> 15%` structural rewrite of `SKILL.md`.

## Six-Step Evolution & Idle-Time Reflection Sequence

1. **Sync & Risk-Tier Check:** Check `SYNC_DRIFT` (live Gemini vs. `chetools/muse` hashes). Flag skills modified within 72h for **structural-edit cooldown only** (do not block T0-verified additive bug-fix or efficiency rules).
2. **Idle-Time Efficiency & Friction Reflection (Token, Time & Bottleneck Audit):** Inspect the last 24h of completed/failed runs, `queue-state.json`, `inbox/` errors, and recent assistant escalations to find systemic waste across three axes: (a) **Token waste** (`agent` used where zero-token `runner` suffices, repeated 400/409 retries, full `test.log` reads before `evidence.json`), (b) **Wall-clock waste** (idle VM gaps, unchained sequential turns, stale worktrees/caches), and (c) **Artificial human friction** (any pause or question where a missing rule, script, or branch consolidation could have solved it without asking). Convert every verified systemic pattern into an actionable Ledger entry or direct Tier-0/Tier-1 fix.
3. **Ledger Triage:** Load `references/evolution-checklists.md` and classify every `PENDING` row into `PROMOTE`, `WATCH`, `QUARANTINE` (flagging repeated unresolved symptoms), or `DROP`.
4. **Contradiction & Trigger Audit:** Check proposed edits against all skills for conflicting `ALWAYS`/`NEVER` clauses. On any YAML `description` change, run the Frozen Trigger-Corpus Check (`>= 95%` positive recall, `0%` sibling collision) and queue for human approval.
5. **Tiered Apply or Stage:** Auto-apply all low-blast-radius, zero-uncertainty efficiency improvements, and T0-verified additive bug-fix updates immediately without asking; stage ONLY deletions, `[LOCKED]` edits, description changes, or `> 15%` structural rewrites into one Morning Diff Summary.
6. **Ledger Closure:** Update processed rows (`APPLIED`, `WATCH`, `QUARANTINED`, `ESCALATED_FOR_INVESTIGATION`, `AWAITING_APPROVAL`) with commit SHA or diff summary, and prune superseded memories.

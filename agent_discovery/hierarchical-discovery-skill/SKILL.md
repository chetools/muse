---
name: hierarchical-discovery-skill
description: Multi-level engineering problem solver that co-designs testable subgoal trees (Simon/Douglas near-decomposability), calibrates independent graders before optimization (S0), runs selective clean-room Discovery Loops on stuck leaves, repairs colliding parent seams (Option 1 thin rule -> Option 2 merge), and verifies generalization on physically/temporally sealed unseen holdouts. Use for large, multi-stage engineering or software design problems where choosing the right subgoal seams and independent graders is half the battle. Skip for simple single-cause bugs.
---

# Hierarchical Discovery Skill

## Core Architecture Principle

Do not run a giant monolithic prompt as a multi-stage state machine. Split labor cleanly:

1. **Deterministic code harness (`orchestrator.py`)** owns state, stage transitions, total and per-branch agent budgets, wave caps (`<= 3` waves per loop), tool-call caps, Failure Ledger persistence (JSON), programmatic Blind Control isolation (physically omitting `prior_dead_ends`), and external sealed holdout evaluation.
2. **Five small single-role AI prompts (`prompts.py`)** own focused exploration: `ARCHITECT`, `ADVERSARIAL_TESTER`, `WORKER`, `SYNTHESIZER`, and `BLIND_AUDITOR`, each returning strict schema-validated JSON.
3. **Batched human checkpoints** occur only at stage boundaries (`GATE_1_TREE_SELECTION`, `GATE_2_GRADER_LOCK`, `GATE_3_FINAL_RELEASE`)—or may be auto-selected in hands-off mode when an objective structural criterion decides cleanly.

## Five-Stage Execution Protocol

### Stage 1: Competing Subgoal Trees and Seam Grading

1. Dispatch 2–5 isolated `ARCHITECT` agents with genuinely different Level-1 cut styles (for example: `by_sequential_stage`, `by_functional_subsystem`, `by_constraint_layer`).
2. Require every proposed tree to:
   - Place **Measurement / Grader Calibration (`S0`)** upstream of any optimization or search node.
   - Expand branches asymmetrically **only** where a node is too large to diagnose on failure, mixes distinct specialties, or mixes fast exact checks with slow/human checks. Stop splitting any branch as soon as a leaf can be solved cleanly and verified by one concrete grader.
   - Specify on every node: exact `Input -> Output` seam, independent exit grader, honest grader rating (`fast_exact | slow_expensive | rough_proxy | none`), and execution tag (`routine | discovery_loop | human_gate`).
   - Run a bottom-up cross-branch check flagging weak/missing graders or strong cross-branch coupling.
3. Never rely solely on an LLM to score another LLM's paper tree: check structural invariants deterministically (zero unflagged cycles, `S0` upstream of optimization, thin interfaces) and select via **Human Gate 1** or a cheap executable interface spike.

### Stage 2: Calibrate and Harden Graders First (`S0`)

Before any optimization begins:

1. Dispatch `ADVERSARIAL_TESTER` agents to feed deliberately broken edge cases into every automated grader and verify that every exploit scores `FAIL` (and valid boundary cases score `PASS`).
2. Where visual, subjective, or operability judgment is unavoidable, run a blind human review (scores hidden) and compile recurring catches downward into deterministic grader rules.
3. Enforce strict penalty hierarchy: **Hard Correctness -> Hard Readability/Operability -> Soft Quality Ranking** (every soft preference strictly subordinate to hard limits).
4. Lock the calibrated grader (**Human Gate 2**) and establish **physical or temporal holdout isolation**: keep unseen holdout test cases (and any benchmark generator scripts) outside the workers' accessible filesystem, or generate holdouts *after* workers exit. Never rely on prose instructions ("do not open the holdout folder") to enforce isolation.

### Stage 3: Hierarchical Leaf Execution (Selective Discovery Loops)

Tag every leaf in the selected tree:

- **`routine`:** Solve directly with standard deterministic math or code and verify against the leaf grader.
- **`human_gate`:** Emit 2–3 Pareto-diverse hard-feasible options for human selection.
- **`discovery_loop`:** Run a bounded Discovery Loop (1, 2, or at most 3 waves; stop immediately on Evidence Level 1):
  - Assemble every `WORKER` brief programmatically in three layers (`build_worker_prompt()`):
    - **Layer 1 (fixed rules):** Read-only/isolated scratch execution, bounded probe/tool cap, Evidence Levels 1–4 (`L1` full-scale verified end-state proof, `L2` partial direct observation, `L3` unexecuted analytical estimate, `L4` unverified guess), and four wall-hit fallback diagnostics (minimal test case, known-good comparison, temporary constraint flip, scale shift).
    - **Layer 2 (shared brief):** Solution-free objective, pinned hard limits, independent grader, and verified system facts from earlier waves (speculative stories stripped out).
    - **Layer 3 (worker-specific):** Assigned troubleshooting angle (`rules_grader`, `upstream_downstream`, `grouping_reframing`, `method_swap`, `outside_precedent`), control mode (`BLIND_CONTROL` for at least one worker per wave—`prior_dead_ends` physically omitted—vs. `INFORMED` with bare factual Failure Ledger), target slice, and concrete opening probe.
  - Never treat worker consensus as proof; verify every candidate patch deterministically with the locked grader.
  - Record all failed attempts in the permanent Failure Ledger (`{node_id, failed_action, measured_proof, system_conditions, STRUCTURAL | EPHEMERAL}`).
  - If Wave 3 ends without an `L1` pass, halt and escalate the verified constraint boundary to the engineer.

### Stage 4: Bottom-Up Parent Integration (`Option 1 -> Option 2`)

As verified leaf outputs roll up to each parent node, run the parent integration grader plus empirical seam checks (Ripple Test: perturb one child and check neighboring children; Swap Test: check whether swapping one child's internal method forces neighbor rewrites).

- **If PASS:** Promote to the next level up.
- **If FAIL despite all children passing locally:** Run a parent-level Discovery Loop in strict order:
  1. **Option 1 (try first — preserve the seam):** Test adding one thin interface constraint or priority rule across the seam so children remain independent.
  2. **Option 2 (fallback — delete the seam):** Only if Option 1 fails and two-way ping-pong persists, delete the broken seam, merge the colliding children into one combined subgoal, and run a Discovery Loop on the merged unit.

### Stage 5: Whole-System Sealed Holdout Verification and Release

1. Evaluate the assembled deterministic solution cold on the sealed unseen holdout suite plus repeatability checks (for example, 3-shuffle input-order byte-identity) with zero case-specific hardcoding.
2. Run `BLIND_AUDITOR` on **only** the hard limits, test metrics, and raw code diff (zero agent chat transcripts) to catch silent failures, edge-case crashes, or weakened hard limits.
3. Patch any blocking audit findings, re-verify all suites, retire superseded rules, and present the final packet at **Human Gate 3**.

## Companion Files

- `prompts.py`: Five single-role JSON-schema prompts and programmatic `build_worker_prompt()`.
- `orchestrator.py`: Reusable deterministic state machine implementing Stages 1–5.
- `test_smoke.py`: Runnable end-to-end smoke test verifying all invariants.

---
name: discovery-loop
description: Clean-room orthogonal subagent protocol (Mini: 2 lenses/1 wave; Full: 3-4 lenses/up to 3 waves) for stuck bugs, pre-commit design trade-offs, or compound multi-layer failures. Skip for routine single-cause fixes.
---
# Discovery Loop

Break stuck loops or evaluate high-stakes designs by stripping failed-path anchoring, running a blinded memory pre-check, fanning out clean-room orthogonal subagents against calibrated independent oracles, verifying findings empirically, and distilling durable results to authoritative sinks.

## Gate, Authority & Nesting

- **Bypass (Tier 0):** Skip for single-file reversible single-plane edits (no scoring/schema/security impact), routine single-cause defects (syntax/typo/missing package/readable stack trace), reactive bugs with zero primary reads yet (does not block proactive `FEASIBILITY_DESIGN`), ambiguous user goals, unreproducible noise, or explicit credential/billing/policy gates.
- **Precedence & Ownership:** Safety/Privacy > Domain Oracles > Discovery (this loop) / Systems & Reliability. Owns clean-room hypothesis generation, pre-commitment feasibility/pre-mortem analysis, and wall-breaking root-cause discovery. Defers patch authoring/testing/deploys to `systems-dev-loop` via a **Pinned Handoff Manifest** (`base_sha`, `repo_shas`, `touched_seams`, verified `T0` proof, `<= 3` typed `unverified_assumptions`).
- **Nesting Cap:** `max_depth: 1`, `max_handoffs: 1`. Never spawn another loop from inside a discovery wave.

## Reference Files (MUST Load Before Executing Matching Phase)

- **MUST read `references/wire-template-and-lenses.md` before Phase 1 dispatch:** `BASE_PACKET` + `LENS_DELTA` wire template, typed `unverified_assumptions`, 50/50 Clean-Slate + Pre-Mortem `UNPRIMED` prompt, Wall-Hit Reflex, and Lens Picker.
- **MUST read `references/synthesis-and-writeback.md` before Phase 2 synthesis:** Async Wave Barrier, Empirical-Over-Consensus Gate, Main-Thread Promotion Gate (One-Shot Rule), Typed Discovery-to-Fix Handoff, and L3 Write-Back Gate.

## Hard Invariants (Never Move to References)

- **Constraint Invariants Header:** Pin an immutable 3-line Constraint Invariants block (host RAM/`/tmp` caps per `agent-bridge-orchestrator`, cost/tier limits, latency, single-maintainer budget) to every wave; reject proposals violating or omitting an invariant.
- **Read-Only Exploration:** Keep subagents read-only on shared/locked resources. Any probe compiling code or writing `> 10 MB` must run sequentially in an isolated sandbox with `TMPDIR` off `/tmp` and a hard wall-clock kill switch.
- **Empirical Probe Over Consensus:** Subagent agreement is never `T0` proof; every converged finding must pass `>= 1` falsifiable empirical probe against the real runtime, file, or API before promotion.

## Trigger Sizing

- **Mini (2 subagents, 1 wave, no follow-ups):** Pre-commitment design/feasibility trade-offs, pre-sweep checks, or recurring performance drags (`Constraint & Premise Audit` `UNPRIMED` + 1 domain lens `PRIMED`).
- **Full (3–4 subagents, max 3 waves):** 2-strike stall (2 distinct fixes fail), zero-progress tripwire (3 consecutive tool turns with no new `T0`/`T1` state), opaque wall, forced manual step, or compound multi-layer failure.

## Phase 0–2 Flow

1. **Phase 0 (Pre-Flight):** Record `env_fingerprint`, `base_sha`/`repo_shas`, and the 3-line Constraint Invariants header. Triage top-3 relevant memories into `VERIFIED_REUSABLE` (test directly first), `STAMPED_DEAD_END` (re-testable if `env_fingerprint` differs), or `UNVERIFIED_LORE` (discard). Tag `ORACLE_MODE` (`LOCAL_SYNC` vs. `EXTERNAL_LOCKED`).
2. **Phase 1 (Clean-Room Dispatch):** Load `references/wire-template-and-lenses.md`. Strip troubleshooting narratives; inline `BASE_PACKET` if `<= 350 words`, else stage once to an absolute path. Keep `>= 1` `UNPRIMED` Control blind to prior dead ends.
3. **Phase 2 (Synthesis & Write-Back):** Load `references/synthesis-and-writeback.md`. Enforce the wave barrier, verify independent `T0` oracles empirically, route through `P1`–`P4`, emit the Pinned Handoff Manifest to `systems-dev-loop`, and persist only `T0`/`T1` findings via L3 Write-Back.

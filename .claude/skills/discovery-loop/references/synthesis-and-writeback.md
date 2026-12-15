# Discovery Loop - Synthesis, Priority Cascade & Write-Back

## Async Wave Barrier & Empirical-Over-Consensus Gate

- Buffer staggered subagent returns silently without mutating state until the wave completes (or a straggler stalls past an explicit threshold while `>= 1 VERIFIED_T0` or `>= 2 PARTIAL_T1` exist; tag stragglers `TIMED_OUT`). If a parallel primary snapshot arrives mid-wave, reconcile every subagent output against that newer primary data first, downgrading contradicted pre-snapshot claims to `STALE_T1`/`DEAD_END`.
- **Anti-Consensus Rule:** Multiple subagents agreeing on the same explanation is correlated model bias, not independent proof. Score waves on *disagreement surface area* and demote any `VERIFIED_T0` missing raw empirical proof to `T3` (and toy/mock, partial-invariant, or wrapper-return-code-only proofs to `T1`).
- Strip untyped or generic environment disclaimers from `unverified_assumptions` during synthesis; keep only concrete seam-specific assumptions.
- On `EXTERNAL_LOCKED` resources, coalesce top candidates into **1 serialized batch verification**. If two `T0`/`T1` findings contradict, run **1 deterministic discriminating probe** in the main thread before committing.

## 4-Branch Priority Cascade

1. **P1 (`T0` Select or Compose):** One or more auditable `VERIFIED_T0` results with no unresolved conflicts -> if `EXCLUSIVE_ALT` (`WALL_BREAK`), pick lowest operational fragility (deterministic data/CLI/analytical over UI/timing hacks; fewest locks); if `ADDITIVE_LAYER` or `AXIS_CONSTRAINT` (`COMPOUND_AUDIT` / `FEASIBILITY_DESIGN`), compose all non-conflicting `T0` findings into one unified multi-layer fix or composite blueprint (running 1 cross-layer seam check if layers share state). Emit the **Pinned Handoff Manifest** if handing off to `systems-dev-loop`. Execute and stop.
2. **P2 (Main-Thread Promotion Gate vs. Narrowing Wave):** No complete `T0` yet, and Wave `k` produced at least one strictly new verified `T0`/`T1` invariant, seam, or `failure_clues_and_discoveries` opening:
   - **Main-Thread Fast-Check (preferred over Wave `k+1` ONLY when all 4 hold):** (1) the `T1` lead names a single binary, independent `T0` oracle (never a wrapper exit code or static code read); (2) the probe is non-mutating and fits in 1 turn; (3) no other Wave `k` lens returned a conflicting `T1` or flagged a second hop; and (4) the probe is framed strictly as **falsification**.
   - **One-Shot Rule:** If the main-thread `T0` probe fails or returns ambiguous output, forbid further main-thread iteration; immediately dispatch Wave `k+1` with the failed probe appended as a cited invariant.
   - **Wave Cap:** Hard cap of **1 wave for Mini; max 3 waves for Full** (Wave 1 `3-4` -> Wave 2 `<= 2` -> Wave 3 `1-2`). Promote only verified `T0`/`T1` facts and failure clues into `DISCOVERED_INVARIANTS`.
3. **P3 (`T1`/`T2` Proposals Only):** Rank by fastest `falsification_or_batch_probe`. Run at most 2 bounded local probes sequentially (or 1 coalesced batch on `EXTERNAL_LOCKED`); if unresolved, fall through to P4.
4. **P4 (Hard Stop):** Never relax a `USER-STATED` invariant or `CONSTRAINT_INVARIANTS` cap silently. Escalate with the verified negative-knowledge boundary, all positive `failure_clues_and_discoveries`, and the narrowest user decision gate.

## Typed Discovery-to-Fix Handoff (Pinned Handoff Manifest)

When passing a `VERIFIED_T0` finding into `systems-dev-loop`, emit this exact compact block:

```markdown
[HANDOFF_MANIFEST]
base_sha: <40-hex commit SHA>
repo_shas: {<repo>: <sha>}
touched_seams: [<seam_class:hop>, ...]
composition: EXCLUSIVE_ALT | ADDITIVE_LAYER
state_mutating: true | false (artifact_format_version: <vN or N/A>)
rollout_order (if ADDITIVE_LAYER): 1. Dual-read / backward-compatible schema -> 2. Writer / client -> 3. Cleanup (separate approval window)
verified_invariants: [<cited T0 proofs>]
surviving_unverified_assumptions: [<0-3 typed items; zero silent drops allowed in Stage 3>]
env_fingerprint: <runtime/host/version>
```

## L3 Tiered Write-Back Gate

Persist only findings passing all 4 gates: (1) `T0`/`T1` empirical evidence floor, (2) atomic compression (1-3 bullets with trigger, verified mechanism/invariant/clue, `env_fingerprint`, proof; zero trial-and-error logs), (3) `STRUCTURAL` negatives + positive clues only (drop `EPHEMERAL`), and (4) supersession over append. Route by authority:

- Executable invariant / bug fix -> automated regression test in target repo.
- Structural system/tool boundary or workflow rule -> project docs/ledger or reusable skill (via `skill-evolution-loop` promotion rules).
- Cross-session principle or environment rule -> persistent memory (concise summary + pointer).

## Gotchas

- **Correlated Consensus Trap:** Three subagents agreeing without an empirical probe is still `T2`/`T3`, not `T0`.
- **Wrapper-Oracle Trap:** Wrapper booleans and exit codes lie in both directions. Always verify an independent end-state invariant.
- **Paper-Math Mirage:** Unexecuted asymptotic/FLOP/heuristic estimates are `T2`, not proof.
- **Discovery Loop Theater:** Do 1 primary read first for reactive bugs, default to a 2-lens Mini Discovery Loop for proactive checks, and reserve a Full Discovery Loop for genuine walls or compound failures.

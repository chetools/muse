# Discovery Loop - Subagent Wire Template & Lens Picker

## Payload Staging & Asymmetric Priming

- Inline `BASE_PACKET` if `<= 350 words`. If `> 350 words`, write the dead-end-free `BASE_PACKET` once to an absolute path in the shared workspace and pass each subagent a pointer stub + `LENS_DELTA` (0-cost bootstrap read exempt from the 2-check budget).
- Place `STAMPED_DEAD_END` items (exact failed action + error + `env_fingerprint`) or baseline assumptions inside `LENS_DELTA` for at most `N - 1` `PRIMED` subagents. Keep at least **1 `UNPRIMED` Control** completely blind.
- In `FEASIBILITY_DESIGN` mode, split the `UNPRIMED` Control prompt into two mandatory halves:
  1. **Clean-Slate Baseline (50%):** Minimal architecture derived strictly from hard invariants, ignoring the proposed design.
  2. **Bounded Pre-Mortem (50%):** Max 3 concrete failure scenarios, each citing a specific seam/invariant and a cheap pre-commit falsification test. Any scenario lacking a named seam or observable trigger is downgraded to `T3` and cannot block commitment.
- If a slow external snapshot/log fetch runs in parallel with Wave 1, stamp `BASE_PACKET` with `evidence_epoch: pre-snapshot` and put assumptions awaiting that fetch in `RELEASED ASSUMPTIONS`.

## Subagent Wire Template

```markdown
[BASE_PACKET - 100% blind to prior dead ends/narratives; share verbatim or via absolute workspace path]
MODE: WALL_BREAK | FEASIBILITY_DESIGN | COMPOUND_AUDIT
ORACLE_MODE: LOCAL_SYNC | EXTERNAL_LOCKED (evidence_epoch: <current | pre-snapshot>)
CONSTRAINT_INVARIANTS: <immutable 3-line cap: RAM/disk/tmp limits, cost/tier ceilings, latency/maintenance budget>
OBJECTIVE (mechanism- & solution-free): <Input -> Output, design decision, or system SLO invariants; zero mentions of failing method or presumed architecture>
DOMAIN ORACLE: <independent end-state invariant, conservation/constraint residual, formal proof check, or ground-truth state - NEVER a wrapper's self-reported True/rc==0 alone>
HARD INVARIANTS: [USER-STATED] <...> | [OBSERVED + raw citation] <...>
DISCOVERED_INVARIANTS (Wave 2+ only): <verified T0/T1 facts & failure clues promoted from prior waves; zero failed prose>
RELEASED ASSUMPTIONS: <assumptions explicitly authorized to break>
BUDGET & ISOLATION: Read-only on <locked resources>; no builds or >10 MB writes in parallel probes; scratch in ${TMPDIR:-/tmp}/probe_<lens>/ if needed. Max 2 substantive probe turns (0-cost pointer read excluded; batch local read-only inspections within a turn). Check 1 direct -> Check 2 either promotes T1/T2 via executable micro-benchmark/formal check OR runs 1 Wall-Hit/Boundary Reflex before returning DEAD_END or FEASIBLE/CLEAR -> hard exit.
WALL-HIT / BOUNDARY REFLEX (1 fast A/B or stress probe):
  (a) Minimal Ablation: strip to smallest failing unit or omit auxiliary state.
  (b) Known-Good Differential: diff against a working reference or let the oracle run the blocked step.
  (c) Constraint Flip: relax one soft assumption or invert step order.
  (d) Regime / Scale Shift: test boundary, degenerate, or realistic-N stress limits.
EVIDENCE TIERS (against calibrated DOMAIN ORACLE):
  T0 = Independent end-state verified empirically on realistic data/scale checking all USER-STATED invariants (WALL_BREAK); exact formal derivation/proof or realistic-N micro-benchmark within assigned axis (FEASIBILITY_DESIGN); or line-cited root cause reproduced/proven for assigned layer (COMPOUND_AUDIT). Wrapper-only exit codes, toy mocks, and subagent consensus cap at T1.
  T1 = Direct local artifact, schema, partial-invariant observation, or local benchmark with raw proof.
  T2 = Secondary source or unexecuted analytical/asymptotic/FLOP/heuristic estimate.
  T3 = Unverified inference or ungrounded pre-mortem scenario.
RETURN ONLY (<= 120 words prose for VERIFIED/PARTIAL; <= 75 words for DEAD_END/HYPOTHESIS; raw proof/fingerprint excluded; even a DEAD_END MUST extract positive clues exposed about the system):
  verdict: VERIFIED_T0 | PARTIAL_T1 | HYPOTHESIS_T2_T3 | DEAD_END
  composition: EXCLUSIVE_ALT | ADDITIVE_LAYER | AXIS_CONSTRAINT
  state_mutating: true | false (and artifact_format_version if schema/ZIP/key changes)
  mechanism_or_blocker: <1-2 sentences; note CLEAR_NO_FAULT if assigned layer is clean>
  failure_clues_and_discoveries: <positive clues, hidden invariants, boundary rules, or next-wave openings exposed even by a DEAD_END, or NONE>
  unverified_assumptions: <0 to 3 load-bearing items ONLY, formatted as {assumption | seam | falsification_probe | blast_radius_if_false}; omit generic environment disclaimers>
  negative_knowledge: <(failed_action, raw_error_or_proof, env_fingerprint, EPHEMERAL | STRUCTURAL) or NONE>
  repro_proof (VERIFIED/PARTIAL only): <command, derivation, or verbatim primary citation>
  falsification_or_batch_probe (PARTIAL/HYPOTHESIS/EXTERNAL_LOCKED): <single fastest falsification check or self-contained batchable remote probe spec>
  locks_and_side_effects (VERIFIED/PARTIAL only): <shared resources + rollback, or NONE>

[LENS_DELTA - unique per subagent]
LENS: <chosen lens> | CONTROL: <PRIMED | UNPRIMED>
PRIOR DEAD ENDS / BASELINE (PRIMED only; omit if UNPRIMED): <exact failed action + error + env_fingerprint, or current baseline assumptions>
SURFACE: <target files, math/algorithmic formulation, interface, or prior art>
FIRST PROBE: <single concrete Check 1>
```

## Domain-Agnostic Lens Picker

Always include **Constraint & Premise Audit** (instructed to challenge 1-2 `OBSERVED` invariants and oracle fidelity). Pick 1-3 others matching the mode/surface; keep high-variance web forensics out of fast local Wave 1 unless the boundary is opaque:

| Lens | Core Question |
| --- | --- |
| Representation / Formulation Shift | Can underlying data formats, coordinate/variable transforms, or problem reframing bypass the bottleneck or simplify the task? |
| Boundary / Contract Inversion | What interface, protocol, or contract exists one layer above or below the target boundary? |
| Substrate / Method Substitution | Can an alternative algorithm, solver, runtime, library, or OS primitive achieve the identical end-state? |
| Constraint & Premise Audit | Which `OBSERVED` constraint, assumption, or wrapper oracle is false, soft, miscalibrated, or reorderable? |
| Prior-Art & Reference Oracle Forensics | Has a sibling artifact, spec, issue tracker, or paper already solved this exact boundary? |

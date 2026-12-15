# Systems Development Loop - Composable Prompt Modules

Invoke these modules explicitly by tag or apply them at the matching stage.

## `[TRIAGE]` Plane and Escalation Router

```markdown
[TRIAGE]
SYSTEM: agent-bridge | best-take | wasm-pfd | parakeet-asr | multi
SYMPTOM: <1-2 sentences + exact error/log pointer>
RULES:
1. Check queue-state.json and active VM load first. If Agent Bridge is degraded, emit BRIDGE_FREEZE and prioritize Bridge repair before Product Plane dispatch (unless a live cutover requires the Bridge-independent escape hatch).
2. Perform 1 primary read (evidence.json, test.log, FAILURE-MODES.md, or Worker/D1 log) before forming a hypothesis. Never trust a wrapper boolean/exit code alone.
3. Classify into one route:
   - DIRECT_FIX (single-cause, clear stack trace -> [FIX-SPEC])
   - MINI_DISCOVERY (design/seam trade-off -> 2-lens discovery-loop)
   - FULL_DISCOVERY (2-strike stall, silent hang, or multi-hop bug -> 3-4 lens discovery-loop mapped to system hops)
   - INFRA_AGENT (requires live VM/Wrangler/D1 state unavailable via runner snapshot)
OUTPUT: Plane status, verified T0/T1 facts, chosen route, and next concrete action.
```

## `[SEAM-AUDIT]` Multi-Hop Contract and Failure-Mode Audit

```markdown
[SEAM-AUDIT]
SEAM_CLASS: CONTROL_JSON | STATE_CRYPTO_STORAGE | WASM_NUMERIC_UI | AUDIO_ML_PIPELINE
CHANGE_SCOPE: <files or feature being modified>
CHECKLIST:
1. Identify every hop boundary crossed and state the exact producer/consumer contract (schema, headers, crypto signature, SHA, ABI, sample rate, or file format).
2. Stress-test 5 failure modes at each crossed hop: (a) dropped/partial response or edge cache skew, (b) null/empty/malformed/NaN payload, (c) silent failure without explicit error surface, (d) state-machine or lock deadlock (worktree, D1 SQLITE_BUSY/UNIQUE, cooldown), (e) resource ceiling (Muse 7.8 GiB RAM, 512 MB /tmp, Worker 128 MB isolate, COOP/COEP/CORP WASM memory).
3. Define 1 wire-level contract fixture captured from the real boundary and 1 independent end-state oracle (never wrapper rc==0 alone).
```

## `[FIX-SPEC]` Test-First Authoring and Patch Brief

```markdown
[FIX-SPEC]
ROOT_CAUSE (T0/T1 verified): <exact mechanism + file/line citation>
HANDOFF_MANIFEST_CHECK: base_sha=<sha>, seam_drift=<NONE | RECHECKED>
ASSUMPTION_DISPOSITION: <every surviving unverified_assumption marked VERIFIED_T0 | CONVERTED_TO_TEST | ACCEPTED_RISK>
STATE_MUTATING: true | false (artifact_format_version: <vN or N/A>; dual-read verified: yes/no)
INVARIANTS_TO_PRESERVE: <e.g., queue-state <4.5 KB, BT1. keys, live hw-grading D1, ChemCAD parity>
STEPS:
1. Capture a wire-level contract fixture and write the minimal reproducing or fault-injection test FIRST; confirm it fails against current HEAD.
2. Implement the smallest clean fix without expanding scope or touching protected paths.
3. Verify locally in sandbox, assert set(patch_paths) <= set(target_paths), and prepare canonical manifest.json + changes.patch on a fresh work_branch and unused turn slot t0(N+1).
4. Dispatch via Muse runner (patch_apply + run_suite) and arm a single 12-15 min stall-check wakeup if needed.
```

## `[RED-TEAM]` Blind Subagent Diff Reviewer

```markdown
[RED-TEAM - BLIND SUBAGENT]
(Pass ONLY git diff, target seam card, and invariants; omit author rationale.)
AUDIT FOR:
1. Wrapper-oracle traps (code reports success without verifying persisted end-state).
2. Omissions and client-version skew (cached old JS/WASM hitting new Worker, new client hitting old Worker, D1 schema/BT1./ZIP backward compatibility).
3. Hidden VM/runtime regressions (/tmp writes, unbounded RAM/concurrency, git SSH hijack, unprotected paths, missing CORP/CORS headers).
4. Missing wire-level negative/fault-injection test coverage or silent drop of unverified_assumptions.
RETURN ONLY: APPROVE or BLOCK with <= 5 line-cited findings ranked by severity.
```

## `[DISTILL]` Post-Fix Closure and Write-Back

```markdown
[DISTILL]
INCIDENT_OR_FEATURE: <slug + verified commit SHA>
UPDATE ONLY AUTHORITATIVE SINKS (drop ephemeral trial-and-error):
1. Repo: Confirm regression/fault-injection test is merged and green in suites.yaml.
2. Ledger: Draft 3-line entry for FAILURE-MODES.md (Trigger, Verified Root Cause + env, Permanent Guard/Test).
3. Evolution Queue: If generalizable across sessions, log 1 entry with reproducible evidence pointer in Skill Learnings Ledger for skill-evolution-loop; otherwise emit NO_SKILL_CHANGE.
```

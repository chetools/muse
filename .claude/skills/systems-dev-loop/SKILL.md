---
name: systems-dev-loop
description: 'Engineering supervisor for multi-hop systems (Agent Bridge, Best Take, Teacher Audit, Rust-WASM PFD, Parakeet ASR): plane triage, seam audits, test-first fixes, blind diff reviews, live cutovers, and post-deploy canaries.'
---
# Systems Development Loop

Coordinate development, debugging, live cutovers, and staged rollout for multi-hop software systems so control-plane failures never tangle with product-plane iteration and every bug leaves a permanent automated guard. Delegates transport to `agent-bridge-orchestrator` and multi-lens escalation to `discovery-loop`.

## Gate, Authority & Nesting

- **Bypass:** Skip (Tier 0) for single-file, reversible edits with no schema, security, scoring, or cross-hop contract impact, or pure prose/decks/exploratory questions.
- **Precedence & Ownership:** Safety/Privacy > Domain Oracles > Systems & Reliability (this loop) > Exploration/Style. Owns multi-hop contract integrity, test-first fixes, blind diff review, isolated branch verification, live cutovers, and post-deploy canaries. Defers 2-strike stalls/trade-offs to `discovery-loop`, browser/mobile UX certification to `browser-ux-audit-loop`, and rubric/privacy gates to `cheme-assessment-loop`.
- **Nesting Cap:** `max_depth: 1`, `max_handoffs: 1`.

## Reference Files (MUST Load Before Executing Matching Stage)

- **MUST read `references/prompt-modules.md` before Stages 0, 3, or 6:** `[TRIAGE]`, `[SEAM-AUDIT]`, `[FIX-SPEC]`, `[RED-TEAM]`, `[DISTILL]`.
- **MUST read `references/seam-maps.md` before Stage 2 or 3:** Typed 4-class Seam Index (`CONTROL_JSON`, `STATE_CRYPTO_STORAGE`, `WASM_NUMERIC_UI`, `AUDIO_ML_PIPELINE`).
- **MUST read `references/cutover-playbook.md` before any repo split, domain/origin change, or D1/artifact schema migration:** Expand-Contract Read-Before-Write, Bridge-independent escape hatch, origin continuity, and bimodal classroom burst replay.

## Core Orchestration Sequence

1. **Stage 0 — Plane Triage & Concurrency Gate (Gemini Main):** Separate Control Plane (Agent Bridge) from Product Plane; inspect `queue-state.json` first. If Agent Bridge is degraded, freeze Product Plane dispatches and enter the Bridge-First Hotfix Lane (**Cutover Exception:** if a live cutover degrades both planes simultaneously, use the pre-staged Bridge-independent escape hatch in `references/cutover-playbook.md` to stabilize Product Plane first). Enforce `agent-bridge-orchestrator` strict heavy-solo VM concurrency caps (7.8 GiB RAM, 512 MB `/tmp` tmpfs; never mix heavy and light jobs).
2. **Stage 1 — Primary Evidence Capture & 3-Tier RCA Gate:** Pull raw primary state (`queue-state.json`, `evidence.json`, `forensic_bundle.json`/`crash.json`, failing `test.log` tail, `FAILURE-MODES.md`, or zero-token `runner` `snapshot`) before hypothesizing. Never trust a wrapper exit code alone. Diagnose and author fixes in Gemini from Tier 1 forensic bundles first; dispatch a time-boxed **read-only** Muse `agent` probe only when Tier 1 bundles lack signal for interactive/opaque VM faults (COM, Playwright hangs, live Wrangler/D1 state), keeping patch authoring and regression tests in Gemini.
3. **Stage 2 — Diagnostic Router & Seam-Drift Gate:**
   - Single-cause defect -> Stage 3 (`[FIX-SPEC]`).
   - Pre-commit design trade-off / cross-hop seam risk -> Mini Discovery Loop (2 subagents).
   - 2-strike stall, silent hang, or compound multi-hop failure -> Full Discovery Loop (3–4 subagents).
   - **Seam-Drift Gate:** On a `[HANDOFF_MANIFEST]` from `discovery-loop`, diff `base_sha..HEAD` against `touched_seams[]` + config/schema globs (`wrangler.toml`, `migrations/**`, `Cargo.toml`, `suites.yaml`); any overlap blocks authoring until a 1-turn seam re-check clears it.
4. **Stage 3 — Test-First Authoring, Assumption Disposition & Blind Red-Team:**
   - Capture a **wire-level contract fixture** from the failing boundary and write a minimal reproducing/fault-injection test FIRST (verify red on `HEAD`).
   - Mark every surviving `unverified_assumptions` item from Discovery as `VERIFIED_T0`, `CONVERTED_TO_TEST`, or `ACCEPTED_RISK` (zero silent drops).
   - For any schema, API, `BT1.` key, ZIP format, or WASM ABI change, verify bidirectional compatibility (old-client/new-Worker and new-client/old-Worker) before authoring writes.
   - Run 1 blind `[RED-TEAM]` subagent (diff + seam card + invariants only, no rationale) for control-plane, security, schema, or production-facing diffs.
5. **Stage 4 — Isolated Branch Verification:** Dispatch via `agent-bridge-orchestrator` using `execution_tier: runner` (`patch_apply` + `run_suite`) on a fresh detached worktree, fresh `work_branch`, and next unused turn slot `t0(N+1)`. Escalate to `agent` only when live Wrangler/D1/VM diagnostics cannot run in `suites.yaml`.
6. **Stage 5a — Human-Gated Merge & Burst Staging Check:** Verify green `evidence.json`, exact 40-hex `expected_head_sha`, green `main` gates, and (for classroom services) a **50+ concurrent burst-concurrency replay** against staging Worker/D1. Surface any `ACCEPTED_RISK` items in the approval card; merge/deploy via `merge_and_publish` or `[BRIDGE-APPROVE][<nonce>]`.
7. **Stage 5b — Post-Deploy Multi-Asset Canary & Rollback Matrix:** Immediately verify live endpoints (cache-busted and un-busted): HTML `COOP`+`COEP`, `.wasm`/Worker JS `CORP`+MIME, build-SHA parity across HTML/JS/WASM/Worker `/health`, live `OPTIONS`+synthetic `POST` CORS `Origin` echo, `5xx == 0` AND `unexpected 4xx == 0`, plus 1 synthetic end-to-end transaction. **Rollback:** If `state_mutating: true` and live writes occurred, forbid blind `git revert`; allow only rollback to `last_dual_read_sha` or forward-fix, backed by pre-deploy `wrangler d1 export`.
8. **Stage 6 — Post-Fix Distillation:** Update only 3 authoritative sinks: (1) green regression test in `suites.yaml`, (2) 3-line entry in `FAILURE-MODES.md`, and (3) Skill Learnings Ledger entry for `skill-evolution-loop` (only if generalizable).

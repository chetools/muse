---
name: system-genesis-loop
description: Day-0 greenfield bootstrap for new multi-boundary systems, apps, pipelines, or clean-sheet rewrites: substrate probing, universal invariants, chaos-tested walking skeleton, and topology pivot gate. Skip for existing repos (systems-dev-loop) or pure design trade-offs (discovery-loop).
---
# System Genesis Loop

Compress Day-0 to Day-3 greenfield trial-and-error by probing live platform physics, locking universal failure invariants, and chaos-testing a zero-feature walking skeleton before feature code exists.

## Gate, Authority & Nesting

- **Trigger / Bypass:** Run ONLY for brand-new creation (`HEAD` absent/empty) or authorized clean-sheet rewrites crossing `>= 2` runtime/platform seams, persistent/external state, or an independent verification oracle. Bypass immediately for existing repos (`systems-dev-loop`), pure pre-commit design trade-offs (`discovery-loop`), single-runtime reversible scripts/prototypes, or prose/decks.
- **Precedence & Ownership:** Safety/Privacy > Domain Oracles > Genesis gates (this loop) > Feature velocity. Owns Day-0 substrate probing (`SUBSTRATE_CARD.md`), initial seam contracts, zero-feature walking skeleton, synthetic chaos test, and `v0.1` handoff. Defers pre-start forks/pivots to `discovery-loop` and Day-1+ work to `systems-dev-loop`.
- **Nesting Cap:** `max_depth: 1`, `max_handoffs: 1`. Terminate cleanly at `v0.1` graduation.

## Reference File (MUST Load Before Stage 0 & Stage 2)

- **MUST read `references/archetype-probes.md` before Stage 0 probes and Stage 2 chaos checks:** Maps concrete probes, archetype-specific controls (never force async-queue controls onto single-node browser/WASM or numerical pipelines), `SUBSTRATE_CARD.md` template, and synthetic stress suites across (a) Async/Cloud Control Planes, (b) Browser/WASM/WebRTC Apps, and (c) Numerical/Data/ML Pipelines.

## Core Execution Sequence (Stages 0–2)

1. **Stage 0 — Empirical Substrate Cartography:** Never design on assumed docs or memory. Run 5-minute live falsification probes against every external boundary (quotas/cooldowns/drops, real RAM/VRAM/disk/`/tmp`/heap/concurrency caps, inherited env/auth bleed, deterministic-vs-LLM split). Emit a 1-page **`SUBSTRATE_CARD.md`** pinning the 3-line Constraint Invariants Header and measured hard limits.
2. **Stage 1 — Contract-First Invariants & Walking Skeleton:** Freeze boundary contracts against the **5 Universal Invariants**: (1) Live Substrate Bounds encoded as explicit config, (2) Seam Contract Determinism (versioned wire/ABI/unit schema + idempotency keys), (3) Independent T0 Oracle (never trust wrapper exit codes alone), (4) Bounded State & Fail-Loud Isolation (hard caps on growth + quarantine/hard-fail on malformed/NaN inputs), (5) Single-Read Observability & Deterministic Reset. Build a **zero-feature Walking Skeleton** (`noop`, `sleep`/`delay`, `fail_on_purpose` only) wired end-to-end across **real** boundaries (never mock-only) with the T0 oracle attached.
3. **Stage 2 — Synthetic Chaos & `v0.1` Graduation:** Run the archetype-matched stress suite from `references/archetype-probes.md` against the skeleton and fix every exposed substrate defect while small. Once green, emit the **Genesis Handoff Package** (`SUBSTRATE_CARD.md`, seeded `FAILURE-MODES.md`, green skeleton harness, initial `base_sha`) and hand off to `systems-dev-loop`.

## Topology Pivot Gate (Hard Tripwire)

- **Trigger:** Any single transport, storage, UI-automation, or runtime layer accumulates **`>= 3` substrate workarounds** (retries, sleeps, regex/header hacks, manual resets).
- **Action:** Freeze patching immediately and exit 1-way to `discovery-loop` (`FEASIBILITY_DESIGN`) with `SUBSTRATE_CARD.md` as its pinned Constraint Invariants Header.

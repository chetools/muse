# System Genesis Loop - Archetype Probe & Chaos Matrix

Load this reference during Stage 0 (Substrate Cartography), Stage 1 (Universal Invariants), and Stage 2 (Synthetic Chaos Stress-Test) to translate the 5 universal invariants into concrete, non-overfit checks for your target archetype.

## 1. Stage 0-2 Cross-Archetype Matrix

| Phase / Universal Invariant | (a) Async / Cloud Control Plane | (b) Browser / WASM / WebRTC App | (c) Numerical / Data / ML Pipeline |
| :--- | :--- | :--- | :--- |
| **Stage 0: Live Substrate Probes** | Live quotas, trigger cooldowns (fire 5 events in 10 s), RAM/disk/`/tmp` tmpfs caps, inherited git/SSH/auth config bleed, deterministic-vs-LLM boundary | Live hosting headers (`COOP`/`COEP`/`CORP`, `SharedArrayBuffer`), `.wasm`/Worker MIME types, real mobile Safari/Chrome camera/mic permissions, WASM heap ceiling | Reference oracle access, CPU/GPU/VRAM and RAM ceilings, FP32 vs. FP64 determinism, upstream data schema/unit conventions, disk/cache limits |
| **Stage 1.2: Seam Contract Determinism** | Versioned JSON envelopes, idempotency/dedup keys (e.g., unique `(task, turn)`), explicit schema rejection | Explicit JS-to-WASM ABI & memory ownership, WebRTC SDP/ICE state machine, build-SHA parity across HTML/JS/WASM/Worker | Explicit units, tensor/array shapes, dtypes, RNG seeds, and versioned input/output dataset schemas |
| **Stage 1.3: Independent T0 Oracle** | Real wire-level dispatch -> execution -> state-readback round-trip on staging | Real-browser end-to-end load, user action, and media/WASM output verification (not unit-mock only) | Analytical solution, conservation residual, external reference simulator, or pinned golden batch |
| **Stage 1.4: Bounded State & Fail-Loud** | Leases & stale-lock reaping, admission control (heavy-solo caps), poison-pill quarantine, state-file/thread compaction, dual-path lost-wakeup fallback | Main-thread frame budget, graceful device/permission denial UI, worker crash recovery, bounded ring buffers for audio/video/state | Hard-fail on `NaN`/`Inf`/non-convergence, bounded batch sizes and checkpoint retention, quarantine malformed rows |
| **Stage 1.5: Observability & Reset** | Single-read global state file (e.g., compact `queue-state.json`) + bridge-independent pause/drain/override command | Visible build SHA + console/telemetry health badge + single-command cache-busted deploy/rollback | Structured run manifest (config, seed, git SHA, metrics) + single-command clean repro run |
| **Stage 2: Synthetic Chaos Suite** | 10 rapid-fire `noop` dispatches; 2 concurrent heavy jobs; 1 malformed/poison payload; kill worker mid-flight | Empty WASM/WebRTC shell on live host; deny camera/mic permission; force worker crash; test desktop + mobile viewport | Identity/benchmark run on realistic-N; inject `NaN`/`Inf` and unit-mismatch inputs; push max-batch memory boundary |

## 2. Archetype Selection Rules

- **Hybrid systems:** If a project spans two archetypes (for example, a Rust-WASM teaching app backed by a Cloudflare Worker and D1), run only the specific rows from each relevant column that map to an actual seam in `SUBSTRATE_CARD.md`.
- **Single-column discipline:** Never import async-queue controls (leases, dead-letter queues, dual-path wakeups) into a pure browser/WASM or numerical pipeline unless an actual async queue seam exists.

## 3. Minimal `SUBSTRATE_CARD.md` Template

```markdown
# Substrate Card - <Project Name>

## Constraint Invariants Header (Immutable 3 Lines)
- Compute/Memory: <measured RAM, VRAM, disk, /tmp, or WASM heap caps>
- Platform/Quota: <measured cooldowns, rate limits, headers, permissions, or tier caps>
- Maintenance/SLO: <single-maintainer budget, target latency, deterministic-vs-LLM split>

## Verified Probe Results (Stage 0)
- [Boundary 1]: <probe run> -> <measured behavior / quirk>
- [Boundary 2]: <probe run> -> <measured behavior / quirk>

## Active Workaround Counter (Topology Pivot Tripwire: >= 3 freezes patching)
- <Layer / Primitive>: 0 workarounds
```

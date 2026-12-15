# Systems Development Loop - Typed Seam Class Index

Load only the seam card matching the system under change. Every hop uses a strict 4-column contract: `(Producer, Consumer, Hard Invariant, Independent T0 Probe)`.

## Seam Class Index

- **`CONTROL_JSON`:** Agent Bridge (Gemini Sandbox -> Drive Queue -> Apps Script Relay -> Cloudflare Worker/D1 -> Muse VM Runner/GitHub).
- **`STATE_CRYPTO_STORAGE`:** Best Take / Teacher Audit (Student Browser -> hw-grading Worker/D1 -> Signed ZIP -> Local Teacher Audit + Auto-Update CDN).
- **`WASM_NUMERIC_UI`:** Rust-WASM ChemE PFD & educational apps (ChemCAD Property Vault -> Rust core -> wasm-bindgen ABI -> Browser Canvas/SVG UI).
- **`AUDIO_ML_PIPELINE`:** BestTake Record & Parakeet ASR pipeline (Browser MediaRecorder -> Audio resampling -> Parakeet WASM / ASR post-processor -> Critique Worker).

---

## Card 1: `CONTROL_JSON` (Agent Bridge)

| Producer | Consumer | Hard Invariant | Independent T0 Probe |
| --- | --- | --- | --- |
| Gemini Sandbox | Drive Queue (`outbox/queue-state.json`) | `queue-state.json < 4.5 KB`; unused turn slot `t0(N+1)`; valid JSON schema | Parse serialized Drive file size and JSON keys directly |
| Drive Queue | Apps Script / Worker | Dropped HTTP retries cleanly; null/empty fields guarded; `.error.json` emitted on fault | Inject malformed/empty payload in test and assert explicit `.error.json` |
| Worker + D1 | Muse VM Poller/Runner | D1 `UNIQUE(task_slug, turn)` respected; fresh detached worktree; `/tmp < 512 MB` and `RAM < 7.8 GiB` | Inspect `evidence.json` + `git worktree list` + `df -h /tmp` |
| Muse VM Runner | GitHub / Pages | Exact 40-hex `expected_head_sha`; green `suites.yaml`; `set(patch_paths) <= set(target_paths)` | Compare remote `git rev-parse HEAD` and raw `test.log` exit/assertions |

## Card 2: `STATE_CRYPTO_STORAGE` (Best Take / Teacher Audit)

| Producer | Consumer | Hard Invariant | Independent T0 Probe |
| --- | --- | --- | --- |
| Student Browser (`best-take.pages.dev`) | `hw-grading` Worker + D1 | Exact CORS `Origin` echo; `BT1.` key backward compatibility; no `SQLITE_BUSY` under 50+ concurrent writes | Live `OPTIONS`+`POST` with `Origin` header + 50-client burst replay on staging |
| Student Browser | Signed ZIP (`submission.html` + `submission-fingerprint.bin`) | Cryptographic signature and fingerprint parity across old and new ZIP versions | Verify synthetic signed ZIP with Local Teacher Audit CLI/validator |
| `best-take-audit-updates.pages.dev` | Local Teacher Audit App | Valid signed update manifest; dual-read of legacy and current student ZIPs | Verify signature + parse both legacy and current fixture ZIPs |
| Old Origin (`chetools.github.io/...`) | New Origin (`best-take.pages.dev`) | Query-preserving redirect; `BT1.` import/paste-in recovery works without old `localStorage` | Follow redirect with query string + recover session via `BT1.` paste on fresh origin |

## Card 3: `WASM_NUMERIC_UI` (Rust-WASM ChemE PFD Pages)

| Producer | Consumer | Hard Invariant | Independent T0 Probe |
| --- | --- | --- | --- |
| ChemCAD Property Vault | Rust Core (`chemcad-python_rust`) | Property and mass/energy balance parity within documented tolerance; zero uncalibrated silent fallback | Run parity suite checking conservation residuals against ChemCAD reference CSV |
| Rust Core (`wasm32`) | JS UI (`wasm-bindgen` / `serde`) | No `NaN`/`Inf` silent JSON coercion; pinned JS-WASM ABI; non-blocking worker or `< 200 ms` main-thread solve | Feed extreme/degenerate boundary inputs; assert finite typed outputs and timing |
| Cloudflare Pages Host | Browser (`COOP`/`COEP`/`CORP`) | `COOP`/`COEP` on HTML, `application/wasm` + `CORP` on `.wasm`/JS; build-SHA parity across assets | Fetch HTML + `.wasm` live (busted + unbusted) and assert `window.crossOriginIsolated` |

## Card 4: `AUDIO_ML_PIPELINE` (BestTake Record & Parakeet ASR)

| Producer | Consumer | Hard Invariant | Independent T0 Probe |
| --- | --- | --- | --- |
| Browser Mic / Dual-Camera | Cut & Export / Resampler | Monotonic timestamps; `MediaRecorder` codec fallback; clean 48 kHz -> 16 kHz mono float32 conversion | Process fixed 60s reference WAV; assert sample rate, duration drift `< 1%`, no NaN |
| Parakeet WASM | ChemE Terminology Corrector | Confusable concept pairs never auto-rewritten; raw transcript + corrector diff preserved | Run Golden-Audio Canary WAV; assert domain WER and zero locklist rewrites |
| Muse VM Batch / ASR Runner | Output Artifacts | `TMPDIR` off 512 MB `/tmp` tmpfs; peak RSS `< 6.5 GiB`; deterministic JSON output | Monitor peak RSS and `/tmp` usage during full clip run |

## Gotchas

- **Debugging Product Over a Broken Bridge:** Always check `queue-state.json` first unless executing the pre-staged live-cutover escape hatch.
- **Skipping Wire-Level Fixtures:** Mocked unit tests hide D1 `SQLITE_BUSY`, `_headers` precedence, and CORS failures.
- **Over-Using Muse `agent` Tier:** Default to `runner` (`snapshot`, `patch_apply`, `run_suite`, `merge_and_publish`) to spend zero Muse LLM tokens.
- **Reusing Turn Slots or Dirty Worktrees:** Always increment to `t0(N+1)` and use fresh detached worktrees.

---
name: browser-ux-audit-loop
description: Client-side browser, mobile, WASM, and UX verification loop for Best Take, BestTake Record, and Rust-WASM PFD web apps (COOP/COEP/CORP isolation, WebKit WASM, camera/WebRTC/audio capture, responsive layouts).
---
# Browser & UX Audit Loop

Verify interactive browser apps against real runtime constraints—cross-origin isolation, WebKit WASM memory ceilings, mobile chrome insets, slow cold-start downloads, mid-session interruptions, and layout collisions—so headless green tests never hide broken classroom experiences.

## Gate, Authority & Nesting

- **Bypass:** Skip for pure backend Worker/D1 changes with zero HTML/CSS/JS/WASM/header/browser-API impact, or prose/typo fixes that do not alter layout, tap targets, or runtime scripts.
- **Precedence & Ownership:** Safety/Privacy > Domain Oracles > Systems & Reliability > Browser UX certification (this loop). Owns cross-engine verification, isolation/WASM startup, responsive/Canvas geometry, mid-session recovery, and real-device smoke gating. Defers patch authoring/deploys to `systems-dev-loop` and rubric scoring to `cheme-assessment-loop`.
- **Nesting Cap:** `max_depth: 1`, `max_handoffs: 1`.

## Reference Files (MUST Load Before Executing Matching Check)

- **MUST read `references/ux-audit-matrix.md` before layout, cold-start, chaos, or device-smoke checks:** 5-profile viewport matrix, DOM/Canvas geometry assertions, chaos scenarios, and Real-Device Smoke Checklist.

## Hard Invariants (Never Move to References)

- **Dual-Engine Isolation & Memory Budget:** Test both Chromium and **WebKit** on the live Cloudflare Pages preview/production URL (never `localhost` alone). Assert `window.crossOriginIsolated === true`, `typeof SharedArrayBuffer === 'function'`, zero `COEP`-blocked subresources (including Canvas iframes), a WebKit-safe WASM `maximum` memory ceiling, and a verified single-threaded fallback.
- **Synchronous Gesture & Honest Device Stop-Gate:** Verify `getUserMedia()` and `AudioContext.resume()` run synchronously inside a trusted click/pointer handler (no prior `await`), and test `MediaRecorder.isTypeSupported` fallbacks across Chromium and WebKit. **Hard Stop-Gate:** Any change touching WebRTC, dual-camera QR pairing, camera/mic capture, or Cut & Export muxing CANNOT be marked `PASS` from headless runs alone—emit `NEEDS_REAL_DEVICE_SMOKE` (real iOS Safari + Android Chrome).
- **Throttled Cold-Cache & Chaos:** Clear storage/cache and test under Slow 4G (`10 Mbps`, `100 ms` RTT) on the live preview URL. Fail if progress UI takes `> 1.5 s`, main-thread WASM init blocks `> 200 ms`, or mid-download abort throws an unhandled rejection. Inject permission denial, offline/online toggle during upload, and mid-session hard reload; assert zero lost recording/draft state.
- **Geometry + Mobile Insets + Visual Gate:** Never trust `toBeVisible()` alone. Check all 5 profiles (`390x844` expanded + `390x664` chrome-reduced), ban raw `100vh` shells (require `100dvh` + `100svh` fallback + `viewport-fit=cover` + `env(safe-area-inset-*)`), assert `>= 44x44px` tap targets, verify `getBoundingClientRect()` overlap/overflow + `elementFromPoint` hit targets + Canvas DPR parity, and visually inspect PNG screenshots.
- **Golden-Audio Seam Canary:** On releases touching BestTake Record, audio resampling, or Parakeet WASM, run a fixed 60 s prerecorded ChemE reference clip end-to-end (capture -> Parakeet WASM -> terminology corrector -> critique); fail if domain WER or rubric score drifts beyond tolerance.

## Four-Stage Audit Flow

1. **Stage 1:** Verify live `COOP`/`COEP`/`CORP`, isolation, `SharedArrayBuffer`, and WebKit WASM startup.
2. **Stage 2:** Run cleared-cache Slow 4G load + permission-denial, offline/online, and hard-reload chaos checks.
3. **Stage 3:** Load `references/ux-audit-matrix.md`; run 5-profile geometry/overlap/DPR/hit-target checks and inspect screenshots.
4. **Stage 4:** Run Golden-Audio Canary (if audio/ASR touched) and emit `PASS` or `NEEDS_REAL_DEVICE_SMOKE` with the device checklist.

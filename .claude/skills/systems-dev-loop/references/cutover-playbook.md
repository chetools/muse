# Systems Development Loop - Live Migration & Cutover Playbook

Use this playbook before any repository split (e.g., `chetools/muse` -> `chetools/best-take`), domain/origin migration (`best-take.pages.dev`), or live D1/artifact schema change (`BT1.` keys, signed ZIPs, Property Vault schemas).

## 1. Pre-Cutover Shadow & Escape-Hatch Gate

Before modifying any live DNS, Cloudflare Pages route, Worker `Origin` allowlist, or D1 table:

1. **Dual-Registration Shadow Gate (Control Plane):** Register the new repo/target in Agent Bridge *additively* alongside the existing repo and pass a full no-op Bridge round-trip (`snapshot` -> `run_suite` -> `merge_and_publish` dry-run).
2. **Pre-Stage Bridge-Independent Escape Hatch:** Record a 1-command rollback that works even if Agent Bridge degrades during cutover:
   - Exact previous Cloudflare Pages deployment ID for instant rollback.
   - Exact `wrangler rollback` command for the Worker.
   - Pre-deploy `wrangler d1 export` backup path logged in `evidence.json`.
3. **Origin-Migration Continuity Audit:** List all origin-bound browser state (`localStorage`, `IndexedDB`, CacheStorage, Service Workers). Verify that students landing on the new origin via a query-preserving redirect can recover active work (e.g., `BT1.` recovery key paste-in) with zero data loss.

## 2. Expand-Contract Read-Before-Write Sequence

Never bundle schema changes, new-format writers, and legacy cleanup in one deploy window:

- **Phase A (Expand - Dual Read):** Deploy Worker, Teacher Audit, and client code that reads *both* old and new D1 rows, `BT1.` keys, and signed ZIP versions while still writing the old format. Pass Stage 5b canary. Record this SHA as `last_dual_read_sha`.
- **Phase B (Burst-Verify & Switch Writer):** Run a **burst-concurrency replay** (50+ concurrent synthetic writes/uploads against staging Worker + D1 to mirror bimodal classroom submission spikes). Once green, enable new-format writers in a separate deploy. Pass Stage 5b Multi-Asset Canary.
- **Phase C (Contract - Cleanup):** Ban running cleanup in the same approval window as Phases A-B. Wait for an explicit soak window (or full semester boundary for student-held `BT1.` keys and signed ZIPs) before removing legacy readers or redirects.

## 3. Stage 5b Multi-Asset Live Canary Matrix

Check both cache-busted (`?canary=<nonce>`) and un-busted live URLs immediately after cutover:

- **Isolation & Sub-Asset Headers:** `COOP` + `COEP` on HTML; `application/wasm` + `Cross-Origin-Resource-Policy` (`CORP`) on `.wasm`, Web Workers, and ONNX/JS chunks.
- **Build-SHA Parity:** HTML, JS bundle, `.wasm`, and Worker `/health` all report the exact expected release SHA (catching stale edge/browser cache skew).
- **CORS & Auth Echo:** Live `OPTIONS` + synthetic `POST` with `Origin: https://<new-domain>` returns exact `Access-Control-Allow-Origin` echo.
- **Zero-Error End-to-End Transaction:** Assert `5xx == 0` AND `unexpected 4xx == 0` while completing one synthetic `BT1.` recovery + signed ZIP upload/read-back.

## 4. Asymmetric Rollback Matrix

| Scenario | Allowed Action | Forbidden Action |
| --- | --- | --- |
| `state_mutating: false` (static/header/UI bug) | Instant Pages deployment rollback or `wrangler rollback` | Leaving broken live deploy while debugging |
| `state_mutating: true`, zero live writes post-deploy | Rollback code to `last_dual_read_sha` | Blind `git revert` past dual-read |
| `state_mutating: true`, live writes already occurred | Rollback to `last_dual_read_sha` OR deploy forward-fix; restore D1 only from pre-deploy export if corruption proven | Blind `git revert` to pre-dual-read SHA (causes split-brain parser crashes) |

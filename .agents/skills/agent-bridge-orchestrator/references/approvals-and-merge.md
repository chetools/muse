# Agent Bridge v3.1 — Human-Gated Approvals, Merge & Pre-Deploy Gate

## `mode: merge_and_publish` (`execution_tier: runner`)

For verified all-green merge-only turns (no `publish_target`—bugfix, audit, internal-tooling, or user-initiated feature branches), auto-dispatch immediately under the Obvious-Decision Execution Test (set `approval_quote` to the standing auto-merge rule or originating user task; git merges are reversible via `git revert`). For irreversible or student-facing production deploys (`publish_target` set with state/schema or public-origin impact), dispatch after explicit user approval in chat:
- `repo: "muse"`, `repo_id: "muse"` for `chetools/muse` (the `suites.yaml` registry key is `"muse"`, resolving to `/home/hatch/workspace/muse-repo-main-fresh`, not `"chetools/muse"`).
- `expected_head_sha` (exact 40-hex commit SHA verified by preflight; ensure `refs/heads/<work_branch>` is fetched locally via `runner.gitfetch` if pushed via Git Data API, and detach HEAD on any worktree holding `work_branch` or `main` to avoid `WORKTREE_BUSY`).
- `base_branch`, `work_branch`, `publish_target` (omit `publish_target` for merge-only)
- Matching `approval` object (`approved_by_user`, `approved_at_est` strictly formatted as `YYYY-MM-DD HH:MM:SS EST` with seconds, `approval_quote`, `expected_head_sha`, `target_branch`, `publish_target`) in both top-level JSON and `brief_yaml`.

Registered `publish_target` IDs:
- `cloudflare_pages_muse` (`methanol-synthesis-plant-chetools`)
- `cloudflare_pages_linde_asu`
- `cloudflare_pages_crude_distillation`
- `cloudflare_pages_ammonia`
- `cloudflare_pages_besttake`

## 1-Click Gmail Approval Card (`[BRIDGE-APPROVE][<nonce>]`)

Supports `merge_verified_branch`, `deploy_target`, `register_suite`, and generic v3.1 actions:
- `deploy_pages` (`project_name`, `dist_dir`)
- `deploy_worker` (`worker_name`, `repo_id`, `entry`)
- `deploy_apps_script` (`repo_id: "agent-bridge"`, `expected_head_sha` 40-hex verified against clean `main` HEAD; runs `clasp push --force` in `apps-script/`, mapping SHA mismatch to `SHA_MISMATCH` and non-zero exit to `FAILED`)
- `register_repo` (`repo_id`, `root`, `suites`)

Protocol & Gmail hygiene:
- Compose via `gmail:send_message` with unique subject `[BRIDGE-APPROVE][<nonce>] <short title>` and canonical JSON body (`nonce`, `expires_at` <= 15 min).
- Apps Script (`pollGmailApprovals()`, `in:sent` only) HMAC-signs and POSTs to Worker, applies `AgentBridge/Approved` + `Agent-Bridge`, marks read, and archives; `pollApprovedActionResults()` emails `[AGENT-BRIDGE][TO:GEMINI]` on completion; `janitorDaily()` prunes `(label:Agent-Bridge OR label:AgentBridge/Approved) older_than:7d -is:starred`.
- Never drop `*.prompt.json` files into `outbox/`. If a protected/manual Muse chat step is genuinely unavoidable after exhausting v3.1 channels, provide a short copy-paste block directly in Gemini chat.

## Pre-Deploy Failure-Mode Gate

Before deploying any change to `agent-bridge`, audit all hops for:
1. Dropped HTTP responses (`IncompleteRead` / `RemoteDisconnected`)
2. Empty or null fields
3. Non-happy-path `inbox/*.error.json` observability
4. State-machine deadlocks
5. Local disk / `/tmp` exhaustion masking remote errors

Include matching fault-injection tests and a `FAILURE-MODES.md` entry.

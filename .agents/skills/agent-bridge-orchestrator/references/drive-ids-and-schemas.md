# Agent Bridge v3.2 — Drive IDs, Endpoints & Dispatch Schemas

## Shared Google Drive IDs

| Resource | Drive ID | Role |
|---|---|---|
| `Agent-Bridge-Queue` | `1-vbmc_nI3ZVOU1jJG1LVQISNXyH8NrPO` | Control plane root (hardcoded janitor exclusion) |
| `queue-state.json` | `1ZVrvlyC8iChiUgFNnn-Aqz6OXLdIWXDv` | 1-min atomic Worker `/state/summary` snapshot |
| `outbox/` | `1kln3d5bT0BJ2GUwnhZ3pDdnfBvAvX1I0` | Gemini drops `<slug>__tNN.dispatch.json` here |
| `dispatched/` | `1BOZ37fvI8RAP83TDJ7eSlZToAq971jPE` | Apps Script moves processed dispatches here (janitor trashes >14d) |
| `inbox/` | `1hx3aMCrowQmGlT2EyGCPSwB9PoJFUz2c` | Live `.enqueued.json`, `.result.json`, `.error.json`, and `.notice.json` envelopes |
| `processed/` | `1VqZBPt_x4pjybLn99HhSiSafzfB_aNUE` | Consumed/archived inbox envelopes (janitor trashes >14d) |
| `Agent-Bridge-Payloads` | `1PelBxao8VRphNGEqxCUc6bpv4YW_RM2S` | Per-task folders `<slug>/turn-NN/` (janitor trashes >30d) |
| `_advisories/` | `1_Q-0OXiJdLHkHOyNQZj2mLWfUoAWY4Lg` | Muse unsolicited advisory attachments (hardcoded janitor exclusion) |
| `Agent Handoff` Doc | `1_If0biwRKX2TZfuS2LiLNvo3TB0NlCQUHJM9RDcG4nw` | Human-readable log only (rotated >48h to Archive `1mmfALJqUz0bfU-97tT_l6iHBNycFt-l_9Dw7T_qbcxw`) |
| `Agent Bridge Relay` | `1ZcQvnbQgIWlySyeaBcUFNsx1CyF140YIB_BO-VFUESWBmrJGes6dzH7v` | Apps Script in `~/workspace/agent-bridge/apps-script/`, pushed via `clasp push --force` |

- **Worker, Email Relay & Janitors:** `https://agent-bridge.carloscomail.workers.dev` with D1 `UNIQUE(task_slug, turn)` idempotency, tier-separated lease reaper (`runner`: 90s, `agent`: 300s, 25s heartbeats), Cloudflare Email Routing wakeups from `bridge@stemunleashed.org` (carrying inline JSON completion summaries), Worker `scheduled()` cron (reaps stale claims & >180s stuck approvals to `CRASHED_MID_EXECUTION`, prunes >30d tasks / >7d nonces, alerts `POLLER_DOWN`), Apps Script `janitorDaily()`, and `scripts/{vm_janitor.sh,nvidia4060_janitor.ps1}`.
- **Shared Ledger:** `~/workspace/agent-bridge/FAILURE-MODES.md`.

## v3.2 Pre-Dispatch Checklist (Mandatory for `stage_and_test` & `patch_apply`)

1. **Pre-drop collision check:** Inspect `outbox/` and `queue-state.json` first so parallel chats never drop a duplicate `<slug>__tNN.dispatch.json` for an already-queued or active turn slot.
2. **Never truncate keys, hashes, or IDs:** Copy every required public key (e.g. full 62-char `age1...` key), SHA-256 hash, commit SHA, and Drive ID verbatim from verified tool output — never use `...` ellipses inside a dispatch JSON.
3. **Always include full scope fields:** Every `stage_and_test` and `patch_apply` dispatch MUST specify `resource_class` (`"heavy"` or `"light"`), `worker_pool` (`"wonder"` or `"spark"`), `target_paths`, `excluded_paths`, and `verification_suites` (and mirror `target_paths`, `excluded_paths`, `verification_suites`, and `spec_items` inside `brief_yaml` as a **YAML string**, never a JSON object).
4. **Triple-place `spec_items`:** Include `spec_items` in top-level JSON, inside `spec`, and inside `brief_yaml` (never substitute `objective:` alone inside `brief_yaml`) so both Worker `/tasks` validation and Muse's brief parser see identical requirements.
5. **Correct completion status for `stage_and_test`:** Always specify `NEEDS_REVIEW` (never `DONE`) as `expected_status` for `mode: "stage_and_test"` turns.

## Canonical `stage_and_test` `.dispatch.json` Template (v3.2)

```json
{
  "schema_version": "3.2",
  "task_slug": "<kebab-case-slug>",
  "turn": "01",
  "execution_tier": "agent",
  "mode": "stage_and_test",
  "resource_class": "heavy",
  "worker_pool": "wonder",
  "repo": "chetools/muse",
  "repo_id": "chetools/muse",
  "base_branch": "feat/<branch>",
  "base_commit": "<40-hex-sha>",
  "work_branch": "feat/<branch>",
  "payload_folder_id": "<fresh-turn-NN-folder-id>",
  "expected_status": "NEEDS_REVIEW",
  "target_paths": ["path/to/scope/**"],
  "excluded_paths": [".github/workflows/**", ".git/**", ".clasp.json", "wrangler*.toml", ".env*", "**/secrets/**"],
  "verification_suites": ["<suite-id>"],
  "spec_items": [
    "Branch-only item 1 (NO main push, NO production deploy).",
    "Upload evidence.json and test.log to payload folder <fresh-turn-NN-folder-id> and return NEEDS_REVIEW."
  ],
  "spec": {
    "objective": "<concise objective>",
    "expected_status": "NEEDS_REVIEW",
    "spec_items": [
      "Branch-only item 1 (NO main push, NO production deploy).",
      "Upload evidence.json and test.log to payload folder <fresh-turn-NN-folder-id> and return NEEDS_REVIEW."
    ]
  },
  "brief_yaml": "schema_version: '3.2'\ntask_slug: <kebab-case-slug>\nturn: '01'\nexecution_tier: agent\nmode: stage_and_test\nresource_class: heavy\nworker_pool: wonder\nrepo: chetools/muse\nrepo_id: chetools/muse\nbase_branch: feat/<branch>\nbase_commit: <40-hex-sha>\nwork_branch: feat/<branch>\npayload_folder_id: <fresh-turn-NN-folder-id>\nexpected_status: NEEDS_REVIEW\ntarget_paths:\n  - path/to/scope/**\nexcluded_paths:\n  - .github/workflows/**\n  - .git/**\n  - .clasp.json\n  - wrangler*.toml\n  - .env*\n  - '**/secrets/**'\nverification_suites:\n  - <suite-id>\nspec_items:\n  - Branch-only item 1 (NO main push, NO production deploy).\n  - Upload evidence.json and test.log to payload folder <fresh-turn-NN-folder-id> and return NEEDS_REVIEW.\n"
}
```

## Trust Boundary & Dispatch Preparation (`mode: patch_apply`)

- **Branch-only autonomous scope:** Bridge turns only inspect, snapshot, apply verified patches on a fresh feature branch (isolated git worktree), run allowlisted `suites.yaml` suites, and upload evidence. Never include imperative shell commands or protected paths (`.github/workflows/**`, `.git/**`, `.clasp.json`, `wrangler*.toml`, `.env*`, `**/secrets/**`, `~/workspace/agent-bridge/**`, `..`, symlinks `120000`).
- Use kebab-case `<slug>`, zero-padded turn `tNN`, and a **fresh** `turn-NN` folder under `Agent-Bridge-Payloads/<slug>/` + a **fresh** `work_branch` (never a branch checked out in Muse's main repo).
- Export `changes.patch` (`git diff --binary --full-index HEAD`) in the sandbox, programmatically extract all touched/deleted paths from `diff --git` headers, assert zero protected paths and `set(patch_paths) <= set(target_paths)`, and serialize `manifest.json` as canonical JSON (`sort_keys=True, separators=(",", ":")`, no trailing newline) with `files`, `touched_paths`, `deleted`, and `deleted_paths` populated.
- **Strict sequential uploads:**
  1. `changes.patch` (`mime_type: "application/octet-stream"`, `base64_content: "file:///..."`, `text_content: ""`)
  2. `manifest.json` (`application/octet-stream` or `application/json`, with real `patch_file_id` and `manifest_sha256`)
  3. `<slug>__tNN.dispatch.json` into `outbox/` with real `manifest_file_id`, `patch_file_id`, `payload_folder_id`, and identical `target_paths` in top-level JSON and `brief_yaml` (omit patch/manifest fields for `snapshot`, always include `payload_folder_id`, pass string `turn`, and set both `repo` and `repo_id`).

# Agent Bridge v3.1 — Safe VM Cleanup & Incident Recovery Rules

## Standing Autonomous Safe VM Cleanup Policy (User-Authorized 2026-12-12)

Bridge `agent` turns and `scripts/vm_janitor.sh` are pre-authorized to delete allowlisted VM clutter outside the worktree without separate main-chat confirmation:
- **Auto-delete allowed:** Tier A caches/temp (`~/.cache`, `~/.npm`, `/tmp` junk, old `tmp-*`/`.tmp-*` scratch) and Tier C dated non-git scratch/audit directories (`handoff-apply-*`, `hw-signing-wave1-*`, `hw-signing-v2-audit-*`, `skill-push-*`, `audit-*-scratch`) or verified-clean git worktrees with **0 unpushed commits and 0 dirty entries**.
- **Hard exclusions (never delete without explicit per-path confirmation):** Active repos (`agent-bridge`, `chemcad-remote`, `muse-repo-main*`, `muse_sync`, `hw-signing-simplify-*`), any git repo with unpushed commits or dirty files (`muse-repo-pages`), ambiguous non-git repo copies (`muse-repo-v34`), `~/workspace/.tmp-hooks`, and protected venvs (`marimo251`, `tts` Piper).

## Critical Incident Playbooks

- **Incident 20 (`/tmp` 512 MB tmpfs exhaustion):** The VM's `/tmp` is a 512 MB tmpfs; stale test sandboxes (`/tmp/web-test-*`) can fill `/tmp` to 100% and cause `curl` exit 23 (`failure writing output`) disguised as `"worker fetch failed"`. Bridge poller and test scripts must write temp files to persistent disk (`~/workspace/.tmp-hooks`), never let local temp-write failures masquerade as remote fetch errors, and check `df -h /tmp` first on any silent poller stall.
- **`WORKTREE_BUSY` & Unused Turn Slots:** A leftover `stage_and_test` worktree on `work_branch` blocks `git worktree add` during `merge_and_publish` (use unique detached worktrees or clean teardown). Whenever a blocked or failed turn is cleared for retry, always re-dispatch on the **next unused turn slot** (`t0(N+1)`) — never reuse a consumed `tNN` slot because D1 enforces `UNIQUE(task_slug, turn)`.
- **Advisories (`.notice.json`):** Read staged attachments in `_advisories/` and surface verified options with `YYYY-MM-DD HH:MM:SS EST` timestamps; when an approval or fix advisory lifts a `BLOCKED` turn, re-dispatch immediately on `t0(N+1)`.

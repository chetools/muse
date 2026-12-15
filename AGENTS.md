# chetools/muse: cross-tool agent protocol

Operational rules for all coding agents (Gemini Web, Antigravity, Agent Bridge / Muse)
working in `chetools/muse`. Repository-wide publishing, writing, UI, and notebook rules
remain governed by [CLAUDE.md](CLAUDE.md); where a project folder carries its own
instructions or `HANDOFF.md`, those project rules govern that folder.

## Single-directory ownership and swap protocol

`chetools/muse` is edited concurrently across independent project directories
(for example, `hw-signing-v2/audit-app/`, `hw-signing-v2/webapp/`, `hw-signing-v2/worker/`,
`methanol/`). To prevent merge conflicts and cross-tool interference:

1. **One active tool per directory.** Before editing any project directory, read its
   `<dir>/HANDOFF.md` and check the `Active:` header (`Gemini | Antigravity | Muse | Idle`).
   Do not edit a directory whose `HANDOFF.md` lists another tool as active unless the user
   explicitly hands off ownership.
2. **Claim at session start, release at session end.** Update `<dir>/HANDOFF.md` to set
   `Active: <YourTool>` when starting work (if making multi-turn edits) and return it to
   `Active: Idle` with a concise status update before finishing and pushing.
3. **Stay strictly inside your assigned directory.** Do not modify files outside the
   assigned `<dir>/` unless the user explicitly scopes an additional root file.

## Git discipline

- **Always work from `main`.** Sync before starting:
  ```bash
  git checkout main
  git pull --rebase origin main
  ```
  Never branch from or merge orphan branches. For fresh clones limited to one project,
  use sparse checkout:
  ```bash
  git clone --filter=blob:none --sparse https://github.com/chetools/muse.git
  cd muse
  git sparse-checkout set <dir>
  ```
- **Stage explicit paths only.** Never run `git add -A` or `git add .` from the repo root.
  Stage only the assigned directory (and any explicitly scoped root file):
  ```bash
  git add -- <dir>/
  git diff --cached --name-only
  ```
  Verify every staged path is within scope before committing.
- **Rebase before pushing, never force-push.** Run `git pull --rebase origin main`
  immediately before `git push origin main` so concurrent commits in other directories
  are preserved cleanly. Never force-push `main` or `gh-pages`.

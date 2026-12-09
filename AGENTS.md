# AGENTS.md — how agents work in chetools/muse

Instructions for any agent (Muse or other) working in this repository.
Read this file before touching the repository. `CLAUDE.md` in the same
directory carries the house rules for writing, pages and notebooks;
`README.md` carries the project list. This file carries the repository
workflow: where work happens, how it is pushed, and how pages reach
GitHub Pages. Where this file and `CLAUDE.md` overlap, both apply.

## 1. The repository at a glance

| Item | Value |
|---|---|
| Repository | `chetools/muse` (private) |
| Branches | Exactly two are used: `main` and `gh-pages`. No other branch is created for any task. |
| `main` | Source of record. One top-level folder per project: source, notebooks, build scripts, tests, project README. |
| `gh-pages` | Publication only. Built, static pages, one folder per published project. No source development happens here. |
| Published site | https://chetools.github.io/muse/ — served by GitHub Pages from the `gh-pages` branch, root path `/`, legacy build type, HTTPS enforced. |
| Root index | `gh-pages` root `index.html` links to every published page. A page that is not linked there is not considered published. |

Do not confuse this repository with:

- `chetools/muse_sync` — a separate private repository that synchronises
  Muse account customisation (skills, memory, configuration) between
  accounts. It is not this repository and its workflow does not apply here.
- `chetools/claude` — a separate repository whose house rules were the
  source for parts of `CLAUDE.md`. Do not push muse work there.

## 2. Layout: one folder per project

- Every project lives in its own top-level folder on `main`, named in
  kebab-case, for example `linde-asu/`, `steam-ejector/`,
  `methanol-synthesis-plant/`, `hw-signing-v2/`, `writing-skills/`.
- Never nest a project under a grouping directory. There is no `wasm/`,
  `apps/` or `projects/` parent folder.
- Each project folder is self-contained: its own README, its own
  requirements, its own build script and its own tests. Shared skills
  that live in this repository (for example `writing-skills/`, mirrored
  under `.claude/skills/`) are the exception and are treated as their
  own project folder.
- A new project gets: a new top-level folder on `main`, an entry in the
  Projects table in `README.md`, and — only when it is published — a
  folder of the same name on `gh-pages` plus a link in the `gh-pages`
  root `index.html`.
- Built deliverables are never committed on `main`. The `.gitignore`
  on `main` ignores `*.html` for this reason; already-tracked HTML
  files are the only exception. Raw or rights-ambiguous third-party
  data is never committed (`data/raw/` is ignored everywhere).
  Secrets and live tokens are never committed; only templates with
  placeholder values are published.

## 3. The core rule: one directory at a time

All development in this repository is scoped to one directory at a time.

- One task touches exactly one top-level project folder. That folder is
  the task's scope for reading, editing, staging, committing and pushing.
- A task that appears to need two folders is two tasks, done in
  sequence, each with its own refresh, commit and push. Shared-file
  work (root `README.md`, root `CLAUDE.md`, this file, the `gh-pages`
  root `index.html`) is its own task, scoped to that single file.
- Never stage, commit or push changes outside the current scope, even
  if the working tree contains them. Other directories in a local
  clone may be stale, dirty or carry another session's unpushed work;
  they are not yours to clean up, revert or include.
- Never `git add -A` and never `git add .` in this repository. Stage
  explicit paths inside the scope only.
- Never revert another session's or another account's work. If an
  in-scope file has changed under you, stop, re-read it, and work from
  the current version.
- One account works in one directory at a time. Parallel work by
  different accounts is safe only in different directories; the stamp
  guard in Section 5 enforces this for the scoped push tools.

This rule is not a preference. The scoped tools in Section 5 were built
for it (adopted 2026-11-14), after an unscoped push from a stale clone
reverted another project's published work. An unscoped push treats
every remote file that is absent locally as a deletion.

## 4. Standing clones — no fresh clone per task

Work happens in two long-lived, sparse clones, one per branch. On the
account that wrote this file they are:

- `~/workspace/muse-repo-main` — branch `main`
- `~/workspace/muse-repo-pages` — branch `gh-pages`

Another account uses the same arrangement under its own workspace.

- Never create a fresh clone, a worktree or a scratch copy of this
  repository for a task. If a standing clone appears broken, report
  that; do not work around it with a new clone.
- Both clones use cone-mode sparse checkout. The resting state has no
  project directory checked out beyond the root files. At task start,
  set the sparse checkout to the one directory in scope; at task end
  it may be left set to that directory.
- Absence of a file in a sparse working tree is not absence in the
  repository. Before calling a file, link or pointer stale or missing,
  verify with `git ls-files` or the GitHub API.
- A standing clone may be removed only after all three hold: its
  committed tree is verified present on GitHub (tree SHA looked up
  through the API), its working tree is clean, and any exception —
  an unlanded tree or dirty files — has first been preserved as a
  `git bundle` plus the dirty files under
  `~/workspace/preserved-clone-bundles-<date>/`.

## 5. Tooling: pushes go through the API, never SSH

The sandbox that hosts the agent cannot use SSH to GitHub. All reads
and pushes for this repository go through the GitHub REST API using
the stored `custom.github` credential, through three tools (on this
account in `~/workspace/custom-connectors/custom.legacy-github/bin/`;
another account uses its own connector installation of the same tools):

- `gh-pull-dir` — downloads only the scoped subtree from the current
  remote head, SHA-verifies every blob, and records the scope baseline.
- `gh-push` — pushes a local branch through the API (blobs, then tree,
  then commit, then ref update). It diffs the local tree against the
  remote head, uploads only new or changed blobs, and inherits the
  rest through `base_tree`. It ships the committed HEAD, not the
  working tree, so commit before pushing.
- `gh-push-chunked` — fallback for trees too large for one create-tree
  call. Use it only when `gh-push` fails on tree size.
- `gh-api` — raw API calls, for example to read the compare view, the
  Pages status, or a tree SHA.

Never ask the user to paste a token in chat, and never write a token
into this repository, a script or a log. A 401 or 403 is checked first
for a request built without the credential attached; only a request
that carried the credential and was still rejected is an auth failure.

### The stamp guard

`gh-pull-dir` records a baseline for the scope in the clone's
`.gh-scope-stamp.json` (kept untracked, never committed). A scoped
`gh-push` is refused when:

- the remote scope has moved since that baseline — another account has
  pushed to the same directory since your refresh, or
- the remote scope is non-empty and no baseline covers it.

On a refusal: re-run the refresh, re-apply your local changes on top
of the new remote version, and push again. `--ignore-stamp` is an
explicit override, used only when the reason for the refusal is known
and the overwrite is intended. A successful scoped push updates the
baseline, so consecutive pushes by the same account pass.

## 6. Development workflow on `main`, step by step

For a task scoped to directory `<dir>`:

1. **Refresh the scope from the remote head.**
   `gh-pull-dir --repo <standing main clone> --branch main --only <dir> --dest <standing main clone>`
   It refuses when a local in-scope file differs from the remote head;
   that refusal list is the staleness report. Re-run with `--force`
   only at task start, and only when the scope holds no unpushed work.
   Commit the refresh in the clone as a local alignment commit if it
   changed files.
2. **Check for other work in the scope.** Read `git status` for the
   scope only. If it carries uncommitted work that is not yours, build
   from the committed base and say so in the delivery report. Reserve
   version numbers in the first working message when the project uses
   numbered versions, so two sessions never build the same version.
3. **Edit, build and test inside the scope.** Follow the project's own
   README and build script. Builds fail loudly: an unfilled template
   placeholder, a missing input file or an unregistered module is a
   build failure, never a skipped substitution.
4. **Commit by explicit paths.** `git add <dir>/<path> ...` for the
   changed paths only, then commit. The commit message states what
   changed; a deletion or an elimination of a feature states its
   reason in the commit message.
5. **Push scoped.**
   `gh-push --repo <standing main clone> --branch main --only <dir>`
   An empty local scope is refused; `--allow-empty-scope` is passed
   only when an empty push is genuinely intended. Never push unscoped
   on this repository. Never force-push in normal operation.
6. **Verify the push.** Read the compare view
   (`GET /repos/chetools/muse/compare/<old>...<new>` through `gh-api`)
   and confirm it shows only in-scope files. Byte-verify the pushed
   files against the local build (`git hash-object` against the remote
   blob SHA). If the compare view shows a file outside the intended
   change set, restore it from the pre-push commit at once and report
   the incident.
7. **Report.** The delivery report names the directory, the commit,
   what was verified, and anything left unpushed in the scope.

Root files are the same workflow with the file as the scope, for
example `gh-push ... --only AGENTS.md`.

## 7. How web pages reach GitHub Pages

Publication is a separate task from development, with its own scope,
its own clone and its own pushes. Nothing is published by pushing to
`main` alone.

1. **Build the page from its `main` source.** In the project folder on
   `main`, run the project's build. The build output is a static site:
   typically a single self-contained `index.html` (a marimo WASM export
   or a hand-built Pyodide page, with its WebAssembly core inlined or
   as sibling files the build defines), plus any assets the build
   emits. Verify the build locally before publishing: the project's
   test battery, rendered screenshots at desktop and phone widths, and
   the visual checks in `CLAUDE.md`. A page is not published to fix it
   in place; fixes go back to the `main` source and are rebuilt.
2. **Refresh the publication scope.**
   `gh-pull-dir --repo <standing gh-pages clone> --branch gh-pages --only <dir> --dest <standing gh-pages clone>`
   For a first publication the remote scope is empty and this step
   records that fact instead of downloading files.
3. **Place the build output.** Copy the built files into
   `<dir>/` in the `gh-pages` clone — the folder name is exactly the
   project folder name on `main`. The folder must contain an
   `index.html` at its top level, so the page serves at
   `https://chetools.github.io/muse/<dir>/`.
4. **Update the root index on first publication.** Add one list item
   to the `gh-pages` root `index.html` linking to `<dir>/` with a
   one-line description of the page. This is a second scope; it is
   committed and pushed separately from the page folder (step 6).
5. **Commit by explicit paths** in the `gh-pages` clone, page folder
   first.
6. **Push scoped, twice if the index changed.**
   `gh-push --repo <standing gh-pages clone> --branch gh-pages --only <dir>`
   and, when the index was edited,
   `gh-push --repo <standing gh-pages clone> --branch gh-pages --only index.html`.
   Outside those scopes nothing on `gh-pages` can be changed or
   deleted by the push, however stale the clone is elsewhere.
7. **Verify by served bytes — an HTTP 200 is not verification.**
   - Read the compare view for each push; it shows only in-scope files.
   - Confirm the Pages build actually started and finished: query
     `GET /repos/chetools/muse/pages` and the latest Pages build
     through `gh-api`. If no build started, re-check before reporting
     the page as live.
   - Fetch the served page at `https://chetools.github.io/muse/<dir>/`
     and compare its bytes with the build output. Byte equality is the
     publication test. Pages caching can delay the new bytes; a
     mismatch minutes after a completed build is re-fetched once
     before it is reported as a failure.
8. **Report with the link.** Every report of a rebuilt or republished
   page puts the clickable page URL on its own labelled line. Never
   report a page as published without its link.

Notes that have cost time before:

- GitHub Pages serves this repository from the `gh-pages` branch root.
  There is no Actions workflow and no `/docs` folder involved; do not
  add one.
- A page folder renamed on `main` is renamed on `gh-pages` in the
  same publication task, and its index link is updated; the old
  `gh-pages` folder is removed in that task's scope, not left as a
  stale duplicate.
- Unpublishing is the reverse: remove the folder and its index link,
  each in its own scoped push, and verify the served URL returns 404.

## 8. Branch model

- All work is committed directly to `main`. No feature branch, topic
  branch or pull-request branch is created for any task, including
  shared-file and multi-track work.
- Concurrent tracks coordinate inside `main`: the interface or
  contract is drafted first, version numbers are reserved up front,
  and each track stays in its own directory (Section 3).
- Recoverability comes from frequent commits to `main` and from local
  backups, not from branches.
- `gh-pages` is touched only for publication (Section 7).
- History surgery — dropping or replacing a commit — is the sole
  exception to the no-force-push rule. It is done through `gh-api`
  directly (post a commit with explicit parents, then patch the ref
  with force), only at the user's explicit direction, and is reported
  as surgery, not as a normal push.

## 9. Kinds of project, and where each is delivered

- **WASM educational pages** (the majority): source on `main`,
  published on `gh-pages` as in Section 7. Calculations run in Python
  in the browser (Pyodide or marimo WASM); there is no JavaScript
  calculation fallback. Every non-default package a notebook needs is
  declared in its PEP 723 `# /// script` header.
- **Marimo notebooks for MoLab:** the notebook on `main` is
  self-contained (no repository-local imports). The pre-run read-only
  WASM export and the editable MoLab notebook are separate
  deliverables, each labelled by role. When MoLab work is ready, the
  report carries the MoLab link on its own labelled line.
- **Streamlit apps:** run from `main` on Streamlit Community Cloud.
  Repository `chetools/muse`, branch `main`, main file path set to
  the project's entry point (for example `couette/app.py`), with the
  project's `requirements.txt` beside the entry point and
  `.streamlit/config.toml` at the repository root. Run locally from
  the repository root so relative paths match Cloud.
- **Skills homed here:** `writing-skills/` is the canonical source of
  the writing skill; installed copies on each account are synced from
  it verbatim, and edits are made here, verified locally, then pushed
  — never edited only in an installed copy. The same applies to any
  skill folder added to this repository later.

## 10. Verification gates that apply to work in this repository

These restate, briefly, gates stated in full in `CLAUDE.md` and in the
project skills. A delivery that skips one has not passed.

- Every symbol is defined at or before its first use, with SI units
  where applicable, in prose, equations, captions, tables, figures
  and code shown to the user.
- Every citation is verified in two layers before delivery: each
  in-text key resolves to exactly one bibliography entry and every
  entry is cited; authors, year, title, journal and volume, pages or
  DOI are checked against the publisher or Crossref record.
- Every quantitative claim is checked at the state it describes
  against an equation of state or a published source, and again at
  process scale.
- Every page or document is inspected as rendered screenshots at
  desktop and phone widths before delivery — margins, overlaps,
  spacing, alignment, and a first-time-viewer check for the absurd,
  the confusing and the unnecessary. Code inspection alone is not
  verification.
- Every long tab carries a table of contents in a sticky side column
  on wide screens (a block above the text on phones only); the page
  header shares the body column's width and edges. Every panel and
  headed section carries a URL fragment identifier.
- A long-running step in a page or notebook shows a live progress
  indicator; on completion the indicator is removed and a brief
  completion line remains.
- Compliance with any of the above is never stated in the delivered
  page or document itself. The work shows it; the delivery report in
  chat is where verification is reported.

## 11. Quick checklist

Starting a task:

- [ ] Scope named: one directory, or one root file.
- [ ] Standing clone for the branch; sparse checkout set to the scope.
- [ ] Scope refreshed with `gh-pull-dir`; stamp baseline recorded.
- [ ] In-scope working tree checked for other sessions' work.

Finishing a task on `main`:

- [ ] Built and tested inside the scope; build failures were loud.
- [ ] Committed by explicit paths; no `git add -A`.
- [ ] Pushed with `gh-push --only <scope>`; never unscoped, never forced.
- [ ] Compare view shows only in-scope files; pushed bytes verified.

Publishing a page:

- [ ] Built and screenshot-verified from the `main` source.
- [ ] Build output placed in the same-named folder in the `gh-pages` clone.
- [ ] Root `index.html` link added on first publication (separate scope).
- [ ] Scoped pushes done; Pages build confirmed started and finished.
- [ ] Served bytes compared with the build output.
- [ ] Page URL reported on its own labelled line.

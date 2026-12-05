# ClickRec — Best Take fork

This is the Best Take fork of ClickRec, copied 2026-12-05 from
`chetools/antigravity` at commit `19819c2`. Upstream ClickRec is a
general clicker-based recording tool; this fork is the version
students use to record Best Take homework explanations.

The fork's one feature addition is in `src/keyframes/`: while a
recording runs, the compositor canvas is sampled at 2 Hz on the
recorder's active-time clock, each sample is scored for how much
writing it shows, and on stop the series is saved beside the
recording as `<recording>.keyframes.json` (toggle "Board keyframes
sidecar (Best Take)", default ON). The contract, and how the
ClickCut fork consumes the sidecar, are in
[`../KEYFRAMES-CONTRACT.md`](../KEYFRAMES-CONTRACT.md).

Sync policy: this fork diverges deliberately and is not pushed back
upstream. Upstream fixes are ported by hand, tests re-run, and the
port recorded here. Everything outside `src/keyframes/` and its
wiring in `src/App.tsx` / `src/components/RecordingPanel.tsx` is
unmodified upstream code.

Fork changes after the initial copy:

- 2026-12-05, recordings-folder control
  (`src/components/RecordingPanel.tsx`, `src/App.tsx`,
  `src/storage/storageSink.ts`): the folder control is now a
  standard path-selection widget — a "Choose folder…" button beside
  a read-only field showing the chosen folder's name (the File
  System Access API exposes only the name, never a full path), with
  a persistent hint giving the recommended location — a dedicated
  folder created inside Documents — and explaining that Chrome
  will not open system folders such as Downloads or Desktop
  themselves. The directory picker now starts in
  Documents (`startIn: 'documents'`, previously `'downloads'` —
  the blocklisted location itself, which made Chrome refuse the
  picker before the user could choose anything), and the
  blocked-folder error message states the cause and remedy plainly.
  No recording, storage-write, or keyframes behaviour changed.

- 2026-12-05, create-the-folder-first instruction
  (`src/components/RecordingPanel.tsx`, `src/App.tsx`): on the
  user's Windows machine Chrome's picker refuses Documents itself
  as a system folder, so creating the folder from inside the picker
  is not a reliable route through. The hint under the folder
  control and the blocked-folder error message now both give one
  concise instruction: create the folder first in Explorer/Finder
  (for example ClickRec Recordings inside Documents), then choose
  it here; Chrome blocks Documents, Downloads and Desktop
  themselves. The picker still starts in Documents.

- 2026-12-05, no-signal microphone warning (`src/App.tsx`,
  `src/components/ClickerPanel.tsx`, logic in the unit-tested
  `src/audio/noSignal.ts`): Windows lists the same hardware several
  times (physical endpoint plus "Default -" and "Communications -"
  aliases), and on the user's machine only the "Communications -"
  entry for their speakerphone delivers audio — the plain entry
  acquires but is silent. While the audio engine is live, the
  recording-mix analyser is sampled four times a second; ~3 s of
  continuous near-zero signal shows a warning beside the microphone
  selector advising the user to try the other entry naming the same
  device. The warning clears as soon as signal appears or the
  device changes. Device acquisition is unchanged.

- 2026-12-05, audio initialisation fixes (`src/App.tsx`, logic in
  the unit-tested `src/audio/audioReadiness.ts`): the audio engine
  previously started only when the clicker was armed, so choosing a
  microphone from a cold state left the Recording audio waveform on
  its idle line, and Start Recording could produce a video-only
  clip. Now choosing a microphone initialises the engine with that
  device when it is not yet running (a live switch when it is), and
  Start Recording initialises audio with the selected microphone
  before building the recording stream, refusing to start — with
  the reason shown — when the microphone cannot be opened.

- 2026-12-05, no-signal microphone warning removed (the warning
  described earlier in this file): the user found it unnecessary. The warning UI in
  `src/components/ClickerPanel.tsx`, the analyser-sampling interval
  and tracker wiring in `src/App.tsx`, and `src/audio/noSignal.ts`
  with its tests are deleted outright; no dead code remains. The
  audio initialisation fixes are unchanged.

- 2026-12-05, folder-name display field eliminated
  (`src/components/RecordingPanel.tsx`): at the user's direction
  the read-only field beside the "Choose folder…" button — the
  field that showed the chosen folder's name, added in the
  path-selection entry above — is removed. The button (including
  its Reconnect state), the "Storage: …" line, and the
  create-the-folder-first hint remain; the `directoryName` state
  still drives the reconnect prompt. The e2e storage test now
  asserts the field's absence instead of its empty-state text.

- 2026-12-05, combined Best Take app (this app): the Record panel
  and a new Cut & Export panel now live in one webapp, with a panel
  switch at the top of the page. Architecture: the editor was NOT
  re-implemented and the standalone ClickCut app is unchanged. The
  combined panel (`src/cutexport/`) reuses the standalone fork's
  pure modules by verbatim copy — `keyframes/series.ts`, `peaks.ts`,
  `pipeline.ts`, `novelty.ts`, `stills.ts` (with their tests) and
  `core/keyboardShortcuts.ts` — the same one-way, by-hand port the
  sync policy already prescribes for upstream fixes; the editor
  model (`src/cutexport/editor.ts`) mirrors the standalone rules
  (only detected markers cut, padded either side; manual markers
  neutral; D/Delete removes the selected marker, M adds one, both
  text-entry guarded). The standalone ClickCut app remains the
  single rendering pipeline for multi-interval cut exports (see
  deviations). New combined-app modules live in `src/combined/`:
  - Folder REQUIRED (`folderGate.ts`): recording cannot start
    without a granted recordings folder. A browser without the
    File System Access API (Safari, Firefox) is blocked before any
    recording with a plain explanation; a pending re-grant and a
    folder whose name does not match the open project's folder
    also block. There is no fallback to browser storage for a
    project in this app. (The standalone behaviour of the sink's
    OPFS/blob tiers is unchanged for the legacy per-clip paths.)
  - Crash-safe lifecycle (`lifecycle.ts`, `closeTake.ts`,
    `transcode.ts`): continuous (homework) takes are recorded to a
    WebM intermediate only — negotiation is WebM-only in this app
    (`negotiateWebmRecorderMime`) — named `<take-id>.partial.webm`
    under a stable id. On Stop the take is closed automatically:
    converted with mediabunny (the library the standalone export
    worker is built on; now a dependency of this app) to MP4 at
    the export preset (up to 1080p, constant 30 fps), verified by
    size and read-back duration, and only then marked closed in
    the manifest and handed to Cut & Export in-session. On launch,
    orphan intermediates (no matching closed MP4) are closed
    automatically by the same path and surfaced as recovered
    takes with Keep/Delete choices.
  - Project integrity (`project.ts`, `fsProjectStore.ts`): a
    versioned manifest `project.json` in the recordings folder
    lists takes by stable id, with the format (resolution, 30 fps,
    layout) locked at the first take; a later sitting whose setup
    differs produces a warning at Record. The manifest is
    autosaved after every take and edit. All manifest/project/
    sidecar writes are write-to-temporary-then-rename. Takes are
    found via the manifest; missing files are reported by name
    (`findMissingTakes`). A chunk-write failure during recording
    now stops the recording immediately with a visible error via
    RecorderEngine's new `onWriteError` option — recording never
    continues to nowhere.
  - Transfer (`bundle.ts`, `zip.ts`): "Save bundle for transfer"
    downloads one ZIP of the project folder (closed MP4s, keyframe
    sidecars, project file) whose `bundle-manifest.json` lists
    each file's size and CRC-32 checksum; "Open bundle" verifies
    every checksum before restoring and reports any missing or
    mismatched file by name. The ZIP writer is copied from the
    standalone fork's `export/scriptGenerator.ts`.
  Deviations, stated plainly:
  - The project lives in the granted recordings folder itself,
    not in a per-project subfolder inside it: the recorder's
    storage sink writes to the granted folder, and the folder
    guidance already requires a dedicated recordings folder. The
    unused `openProjectSubfolder` helper is retained in
    `fsProjectStore.ts` for a future subfolder move.
  - Folder identity for the mismatch check is the folder NAME —
    the File System Access API never exposes a path — so two
    different folders with the same name are indistinguishable.
  - Multi-interval cut rendering (an export whose kept intervals
    are disjoint) is not re-implemented in the combined panel:
    building a second renderer would create the divergent editor
    this design exists to avoid. The panel settles the cuts,
    derives final-timeline keyframes and stills, exports the
    zero-cut MP4 directly (already at preset), and directs the
    cut render to the standalone ClickCut export pipeline.
  - In-browser closing (WebCodecs/mediabunny) is covered by the
    production build, not by unit tests; the decision logic
    around it (gate, manifest, recovery, bundle, verification)
    is unit-tested with the conversion injected.

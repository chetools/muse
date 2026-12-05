# ClickCut — Best Take fork

This is the Best Take fork of ClickCut, copied 2026-12-05 from
`chetools/antigravity` at commit `19819c2`. Upstream ClickCut is a
general clicker-based trimming tool; this fork is the version
students use to cut Best Take homework recordings.

The fork's one feature addition is in `src/keyframes/` plus the
Board Keyframes panel (`src/components/KeyframesPanel.tsx`): when a
`.keyframes.json` sidecar from the ClickRec fork is loaded with a
take, the take's cuts are applied to the recorded writing-score
series, the fullest-board peaks are re-derived on the final
timeline, stills with genuinely new board content are extracted,
and `keyframes.json` plus `board_NNN_HHMMSS.jpg` stills are offered
as downloads. With no sidecar, the feature is absent. The contract
is in [`../KEYFRAMES-CONTRACT.md`](../KEYFRAMES-CONTRACT.md).

Sync policy: this fork diverges deliberately and is not pushed back
upstream. Upstream fixes are ported by hand, tests re-run, and the
port recorded here. Everything outside `src/keyframes/`, the panel,
and its wiring in `src/App.tsx` is unmodified upstream code.

Fork changes after the initial copy:

- 2026-12-05, streamlined loading controls (`src/App.tsx`,
  `src/components/TakesBin.tsx`): the three loading entry points —
  header "Open Takes", header "Open Folder", and the TAKES panel's
  "+ Add Files" — are consolidated into one header split control,
  "Add Takes": the main button opens the file picker and its
  chevron menu offers "Files…" and "Folder…", landing in exactly
  the ingest paths the old buttons used (folder ingest keeps the
  single-`.clickcut.json` auto-import). The TAKES panel keeps its
  title and count and loses its add button. The header's "Load
  JSON" / "Save JSON" buttons are renamed "Load Project" / "Save
  Project" (same handlers, same `.clickcut.json` format).

- 2026-12-05, manual markers are neutral; exclusions come from
  click detection only (`src/core/timeline.ts`):
  `buildSegmentsFromMarkers` now derives segments — and therefore
  kept intervals and the export — solely from 'auto' (detected)
  markers. A manually added marker is an annotation: it renders,
  can be moved and deleted, and survives re-detection, but it never
  creates, moves, or removes a segment boundary or exclusion
  (previously, adding a pin re-segmented the take and shaded an
  excluded band). A detected pin the user drags becomes 'manual'
  (user-owned, preserved across re-detection, as before) and
  likewise stops governing a boundary. Segment toggling by clicking
  a segment (userOverride) is unchanged, as is the click-padding
  applied around detected clicks. Scanner audit, same date: no
  change needed — the scanner already detects on the click's
  high-frequency character exactly as ClickRec's clicker does. Both
  run the audio through a 4th-order Butterworth high-pass filter
  (default cutoff 5 kHz; ClickCut's is `ButterworthHighPass4th` in
  `src/dsp/clickerDetector.ts`, ClickRec's the same class in its
  realtime clicker) and threshold on the filtered signal — ClickCut
  builds 5 ms envelope bins of the filtered audio (`hpPeak` /
  `hpEnergy`) and `detectClicksFromEnvelope` accepts a bin only
  when its peak clears a noise floor derived from the filtered
  baseline AND its crest factor (peak over local RMS of the
  filtered energy, ±50 ms context) clears the sensitivity-scaled
  threshold (11.5 at sensitivity 0 down to 4.3 at sensitivity 1),
  with a 225 ms refractory merge for double snaps. No broadband
  energy path exists in the scanner.

- 2026-12-05, Delete/Backspace deletes the selected pin, decided
  by a separable helper (`src/core/keyboardShortcuts.ts`, wiring in
  `src/App.tsx`): the shortcut deletes the same pin the Delete Pin
  button removes. The decision is unit-tested: it fires for Delete
  and Backspace whenever a pin is selected on the active take,
  except in a text-entry context (text-like input, textarea,
  select, contentEditable) or behind an open dialog. It is now
  evaluated before the general editable-target guard in the keydown
  handler, so Delete also works when focus sits on a non-text
  control such as a slider — under the previous guard (any INPUT
  blocked every shortcut) it silently did nothing there. The
  binding was already listed in the shortcuts help and remains so.

- 2026-12-05, folder ingest (`src/core/ingestPartition.ts` and its
  wiring in `src/App.tsx`): an "Open Folder" header button selects a
  whole folder (for example a ClickRec recordings folder) through a
  `webkitdirectory` input and feeds every file through the existing
  ingest path; a folder containing exactly one `.clickcut.json`
  project file has it applied via the existing project import
  (markers & order), while more than one is left for an explicit
  Load JSON. Dropping a folder now also works: the drop handler
  walks dropped directories recursively through the
  `webkitGetAsEntry()` entries API, falling back to the plain file
  list when that API is unavailable. File classification for all
  ingest paths lives in the shared, unit-tested
  `partitionIngestFiles` helper.

- 2026-12-05, Add Takes adapts automatically (`src/App.tsx`,
  `src/components/TakesBin.tsx`, `src/player/PreviewStage.tsx`):
  the split control from the streamlined-loading entry above is
  gone — the Files…/Folder… menu and the `webkitdirectory` folder
  input are removed, and with them the native folder-dialog route:
  a folder is now loaded by dropping it. One "Add Takes" button
  remains: clicking opens the multi-file picker, and the button is
  itself a drop target with the app's dashed-amber drag highlight
  (the window-wide drop keeps working as before). Entries-walk drop
  results now route through the folder ingest, so a dropped
  folder's single `.clickcut.json` project file is applied (markers
  & order) exactly as the removed Folder… route applied it. The
  empty-state wording in the TAKES panel and the preview stage now
  reads plainly: "Add Takes — select files, or drop files or a
  folder."

- 2026-12-05, D deletes the selected pin
  (`src/core/keyboardShortcuts.ts`, wiring in `src/App.tsx`, help
  in `src/components/ShortcutsModal.tsx`): D joins Delete/Backspace
  in the same unit-tested decision helper — same target (the pin
  the Delete Pin button removes) and same guards (inert in
  text-entry contexts and behind an open dialog) — with one extra
  guard: D does not fire while Ctrl/Meta/Alt is held, so browser
  chords keep their native meaning. D was verified unassigned
  elsewhere first (the letter bindings in use are J/K/L shuttle,
  M marker, T trim toggle, and Cmd/Ctrl+Z). M still places a
  marker, unchanged, and the shortcuts help now lists both
  "Delete / Backspace / D" and M.

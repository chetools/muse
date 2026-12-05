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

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

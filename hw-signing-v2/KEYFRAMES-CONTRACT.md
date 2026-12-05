# Best Take — Board Keyframes Contract

The data contract between the Best Take forks of ClickRec and
ClickCut in this directory, and the provenance of the fork. The
feature: while a student records board work, ClickRec measures how
much writing is on the board over time; after the student cuts the
recording in ClickCut, the fullest-board moments are re-derived on
the edited timeline and delivered as stills — a navigation guide for
the teacher reviewing the submission (for example, as a hover
filmstrip in the audit application). The stills are a guide, not
evidence: every still carries the final-video timestamp it came from,
and the audit application can regenerate the set from the video
itself whenever a submission needs checking.

## Provenance

- Forked 2026-12-05 from `chetools/antigravity`, local commit
  `19819c2` ("feat(clickrec): always-on waveform, pause/resume
  recording, and recorded-file duration repair"), apps `clickrec/`
  and `clickcut/` (React 19 + Vite + TypeScript, vitest).
- Copied source-only: no `node_modules/`, `dist/`, coverage, or
  screenshots; each app keeps its own `package-lock.json` and remains
  a self-contained app, as upstream requires.
- Reference algorithm: `extract_boards_v5.py` (Python/OpenCV,
  developed and verified on synthetic recordings in the
  board-frame-extractor work). The forks port its scoring, peak
  finding, and content-novelty rules; deviations are listed below.
- Nothing else in `hw-signing-v2/` was modified: the student webapp,
  the grading worker, and the audit application are untouched. Any
  audit-side use of the stills is future work, not part of this fork.

## Sync policy

This fork diverges for Best Take and is the version students use for
homework recordings. The upstream apps in `chetools/antigravity`
remain the general-purpose, clicker-based tools; they are **not**
modified by this work, and nothing here is pushed back upstream
automatically. Changes flow one way, deliberately: if an upstream fix
is wanted in the fork, it is ported by hand into the affected app,
the app's tests are re-run, and the port is recorded in that app's
`FORK.md`. The keyframes modules (`src/keyframes/` in each app) are
fork-only and have no upstream counterpart.

## The sidecar: `<recording>.keyframes.json`

Produced by ClickRec (Best Take fork) on recording stop, saved
alongside the recording through the same storage sink as the
recording itself (folder tier writes it into the chosen folder; the
blob tier offers it as a download). A settings toggle, "Board
keyframes sidecar (Best Take)", controls it and defaults to ON in
this fork.

```json
{
  "version": 1,
  "kind": "besttake-keyframes",
  "sourceFile": "clip-003.webm",
  "durationActiveSec": 843.25,
  "sampleRateHz": 2,
  "samples": [
    { "t": 0.5, "score": 0.42, "edge": 0.011, "persist": 0.0, "ink": 0.004 }
  ]
}
```

- `sourceFile` is the recording's filename; ClickCut matches a
  sidecar to a take by this name.
- `t` is seconds on the recording's **active-time clock** — the
  RecorderEngine's single clock, which excludes paused intervals and
  also feeds the REC timer, the markers, and the reported duration.
  The series and the recording therefore share a timebase exactly:
  sample times are media times in the recorded file.
- `durationActiveSec` is the same clock's value at stop.
- One sample every 0.5 s (`sampleRateHz: 2`), taken from the
  compositor canvas — the canvas whose stream is recorded — scaled
  to 320x176 greyscale.

### The score

Per sample, computed by `clickrec/src/keyframes/score.ts`:

- `edge`: edge density, the fraction of pixels whose gradient
  magnitude exceeds a fixed threshold.
- `persist`: the fraction of the current sample's edge pixels that
  were also edge pixels, within ±1 px, in the previous sample.
  Writing persists between samples; a person crossing does not.
- `ink`: thin-stroke density (see deviations), the fraction of
  pixels differing from their 9-px neighbourhood mean by more than
  25 grey levels, on the dark side for a light board and the light
  side for a dark board (board brightness = frame mean).
- `score = 100 * (0.25 * ink + 0.75 * persist * edge)`: the
  reference's 25/75 combination, with the persistence term entering
  as a density (persistent edges as a fraction of all pixels), as in
  the reference. On the first sample the persistent density is the
  edge density itself, again as in the reference.

## The post-cut pipeline (ClickCut fork)

Implemented as pure functions in `clickcut/src/keyframes/`, run from
the Board Keyframes panel, which appears for a take only when a
matching sidecar was loaded with it (file picker or drag-and-drop,
alongside the video). With no sidecar, the feature is absent and
nothing changes.

1. **Cuts from the edit.** ClickCut's model is segments with
   `excluded` flags on the take; `computeKeptIntervals` reduces them
   to kept intervals in source time, with the click-padding shaves
   already applied. The cuts are the complement of the kept
   intervals in `[0, duration]`. Both timelines are therefore the
   app's own: source time is take time, final time is the trimmed
   (master) timeline.
2. **`applyCutsToSeries(samples, cuts, guardSec = 1.0)`** expands
   each cut by the guard band on both sides (click timing is not
   frame-accurate), deletes samples inside, and re-timestamps
   survivors to final time. Each survivor carries its `sourceT`, so
   the final→source mapping is explicit for every sample.
3. **`findPeaks`** on the edited series: a peak is a local high, at
   or above half the series' 90th-percentile smoothed score,
   followed within ~6 s by a fall of at least 25% that is
   **sustained** for at least 5 s (the score does not return above
   90% of the peak) — a brief occlusion dip produces no peak. Peaks
   are at least 8 s apart; a series ending on a full board yields a
   final-plateau peak. Peaks are re-derived after the cut, never
   carried through it: a peak whose moment was cut does not appear,
   and the fullest surviving moment of that board takes its place.
4. **Stills and novelty.** For each peak, a still is captured from
   the source video at the peak's `sourceT` (native resolution,
   JPEG) and reduced to a 120x90 ink map. A peak is kept only if its
   ink is new against the previously **kept** peak: new-ink fraction
   ≥ 0.22 and Dice difference ≥ 0.30, after aligning the previous
   map by the best small integer shift (dx, dy in [-3..3], the shift
   of greatest overlap). The same board re-shown from another angle
   measures near zero on both and is rejected; a board erased and
   rewritten, or a view bringing in fresh material, passes both.
5. **Output.** The filmstrip panel shows the kept stills with their
   final-video timestamps. Downloads: each still as
   `board_NNN_HHMMSS.jpg` (numbered in kept order, named by final
   time), and `keyframes.json`:

```json
{
  "version": 1,
  "kind": "besttake-keyframes-final",
  "sourceFile": "clip-003.webm",
  "peaks": [
    { "file": "board_001_000107.jpg", "finalTimeSec": 67.0,
      "sourceTimeSec": 71.5, "score": 9.26, "novelty": 1.0, "dice": 1.0 }
  ]
}
```

## Deviations from the Python reference

The reference (`extract_boards_v5.py`) analyses a finished recording
with OpenCV; the forks run in a browser, at record time and in an
editor. The rules and thresholds are the reference's; these
mechanics differ:

- **No board detection, no perspective warp, in either fork.** The
  reference finds the board quadrilateral (temporal median, scored
  candidates) and scores only inside the warped board. ClickRec
  scores the full composited frame — in the Best Take setup the
  work view is framed on the board, and the series needs a signal
  that rises and falls with the writing, which the
  persistence-weighted score provides without detection. ClickCut
  compares full-frame ink maps for novelty. A board occupying a
  small part of the frame, or heavy edge-rich clutter in view, will
  weaken the series relative to the reference; the rectified
  `board_NNN_flat.jpg` stills the reference produces are likewise
  not produced here. Both are recorded as known limitations, not
  oversights.
- **Ink term.** The reference's ink is a morphological blackhat /
  tophat with a 21x21 element on the 480x360 warp. The forks
  approximate it with a difference from a 9-px box mean (on the
  320x176 sample in ClickRec; on the 120x90 ink map in ClickCut),
  threshold 25 grey levels, board polarity from the frame mean —
  the same construction in both forks.
- **Edges.** A gradient-magnitude threshold instead of Canny;
  persistence tolerance ±1 px instead of a 3x3 dilation (the same
  neighbourhood, stated the other way).
- **Alignment for novelty.** Exhaustive integer shifts in [-3..3]
  chosen by greatest overlap (smallest Dice difference), instead of
  phase correlation over ±8 px — at 120x90 the exhaustive search is
  cheap and equivalent in effect.
- **Smoothing window** in `findPeaks` spans ~2.5 s in total (the
  reference's window formula, 3 samples at its 2 s keyframe
  interval, spans a similar total width); a wider window smears a
  brief occlusion dip into a depression long enough to defeat the
  sustained-fall rule. A flat all-zero series yields no peaks (the
  reference's floor rule admits a tail peak there; the fork requires
  a positive floor).
- **Sampling source.** The reference samples decoded keyframes of a
  finished file; ClickRec samples the live compositor canvas at
  2 Hz on the active-time clock. No keyframe pass exists in the
  browser route, and none is needed: the frames are already there.

## Combined app addendum (2026-12-05)

The Best Take forks now also ship as ONE combined webapp — the
ClickRec fork app, which gained a Cut & Export panel beside its
Record panel. A continuous take passes from Record to Cut & Export
in-session (video, click markers, and the live 2 Hz score series),
so the post-cut pipeline in this contract now runs in two places:
the standalone ClickCut fork (unchanged) and the combined panel,
which carries verbatim copies of the same pure keyframes modules
(`clickrec/src/cutexport/keyframes/`). The copies are ports under
the one-way sync policy above: a fix to the pipeline is made in
the standalone fork first and ported by hand, with tests, to the
combined copy.

Combined-app lifecycle additions: homework takes are recorded to
a crash-safe WebM intermediate (`<take-id>.partial.webm`), closed
automatically to a verified MP4 on stop (and at the next launch
for orphans), and tracked by a versioned project manifest
(`project.json`, format locked at the first take) in the granted
recordings folder, which is now REQUIRED for recording in the
combined app. Transfer between laptops is a single ZIP bundle
with a per-file size/CRC-32 manifest, verified on open. Full
record: `clickrec/FORK.md`, entry "combined Best Take app".

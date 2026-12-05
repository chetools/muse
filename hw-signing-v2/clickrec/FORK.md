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

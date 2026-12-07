# Gesture Detector Feasibility Test

A standalone, detector-only web page. It answers one question: can a
thumbs-up gesture (start) and an open-palm gesture (stop) be detected
reliably enough, at desk distance (about 0.5 metres, m) to 4 m
(blackboard distance), on a 1080p camera, to control a gesture-controlled
video recorder?

The page records nothing. It holds no MediaRecorder, stores no video,
and makes no network requests at runtime: the MediaPipe Tasks Vision
runtime, its WebAssembly (WASM) fileset and both models are served from
this same directory.

## Files

- `index.html`, `style.css`, `app.js` — the page.
- `gates.mjs` — the pure gesture-acceptance logic (no document object
  model, no MediaPipe imports), shared by the page and the unit tests.
- `vendor/vision_bundle.mjs` and `vendor/wasm/` — the MediaPipe Tasks
  Vision bundle and its WASM fileset.
- `models/gesture_recognizer.task` — the gesture recogniser model.
- `models/pose_landmarker_lite.task` — the pose landmarker model, which
  supplies the shoulder reference line.

## Use

Serve this directory with any static file server and open `index.html`
in Google Chrome. Choose **Start camera** (1920 × 1080 pixels are
requested) or **Open video file** to analyse an existing clip. Set the
test distance (Desk, 2 m, 3 m, 4 m) before each trial; the distance is
stamped on every log entry.

The detector starts in the paused state. A thumbs up held at or above
shoulder height starts (the display changes to RECORDING); an open palm
held the same way stops (the display returns to PAUSED). The state
display is a full-screen overlay: its layer covers the whole viewport
in the state's colour, with the word PAUSED or RECORDING at the top,
in both window sizes. The overlay never intercepts pointer events,
and the control bar sits outside that layer, above it, so it is
always fully visible and clickable in both states.

## Gates

A gesture is accepted only if every gate holds continuously for the
gesture's hold time:

1. State — thumbs up counts only while paused; open palm only while
   recording. Any other category is a `wrong-state` rejection.
2. Score — the recogniser score is at least the threshold for the
   gesture: `minScoreStart` (default 0.50) for thumbs up, or
   `minScoreStop` (default 0.65) for open palm. The start threshold is
   lower because a false start is cheap, while a false stop is not.
3. Size — the hand bounding box is at least `minHandSize` of the frame
   width (default 0.04).
4. Shoulder — the wrist (hand landmark 0) is at or above the shoulder
   line plus `shoulderMargin`. The shoulder line is the mean vertical
   position of pose landmarks 11 and 12; when pose detection gives no
   result, the manual shoulder-line slider on the page supplies the
   line instead, and the page shows which source is in use.
5. Stillness — the wrist stays within `stillnessMax` of its position at
   the start of the hold (default 0.02 of frame width).

Hold times default to 500 milliseconds (ms) for start
(`startHoldMs`) and 750 ms for stop (`stopHoldMs`). After an accepted
gesture, samples are ignored for `lockoutMs` (default 3000 ms). Every
value can be changed in the Detector settings section of the page and
takes effect immediately. Rejections are counted once per distinct
episode (a continuing rejection with the same reason is not recounted
until the reason changes or clears).

If a stop was accepted in error, press **Flag false stop** while the
log is showing that trial; the flag is counted and entered in the log
with the current distance. The log, with the counters and the active
configuration, can be downloaded as a JavaScript Object Notation (JSON)
file, or cleared.

## Metrics

The page reports, live: frames per second (FPS); inference time in ms
for one frame of gesture recognition plus pose detection; the current
recognised category and its score; hand size as a percentage of frame
width; whether the wrist passes the shoulder gate; the shoulder
reference source; and a progress bar for a candidate gesture's hold.

A loading status line reports model-loading progress and is replaced by
a brief ready line when both models have loaded.

## Test hook

For automated checks, the page exposes `window.__gestureTest`:

- `ready` — a promise that resolves when both models have loaded.
- `runImage(img)` — classifies one image and returns a promise for an
  array of `{ category, score }`, best first.
- `getState()` — returns the detector state (`paused` or `recording`),
  the ready flag, the active configuration, the counters and the number
  of log entries.

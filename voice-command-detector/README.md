# Voice-command detector test

A detector-only page for measuring whether the spoken commands
“start recording” and “stop recording” can be detected and located
accurately enough to control a recorder in which the phrases never
reach a saved recording. The page saves no recording.

Open `index.html` in Chrome over a local server or a published page,
start the microphone and camera, start listening, and either speak or
use the trial script.

## How it works

- `gates.mjs` holds the shared logic: transcript normalisation,
  adjacent-phrase matching, a state gate (PAUSED / RECORDING) with a
  3 s lockout after an accepted command, an onset locator that scans
  20 ms RMS windows backwards through the audio buffer, and the
  cut-frame calculation.
- The page keeps a 6 s ring buffer of 16 kHz mono audio in memory and
  continuously overwrites it. Video frame times come from
  `requestVideoFrameCallback`, with a `requestAnimationFrame` fallback
  labelled as an estimate.
- On an accepted command the log reports the command, the detection
  time and latency, the buffer-relocated onset, the proposed cut time
  (onset − 0.150 s) and the proposed cut frame.
- Recognition uses the browser Web Speech API, final results only.
  In Chrome that engine sends audio to Google's speech service; it is
  a test trigger only. The buffer, onset and cut machinery is local.
- `window.__voiceTest.simulateTranscript(text)` feeds a transcript as
  if recognised, and `window.__voiceTest.getLog()` returns the log.
  The log can be downloaded as JSON; it holds timestamps and
  transcripts only.

## Trials

The trial button prompts five “start recording”, five
“stop recording”, then a passage containing the near misses
“start the recording” and “stop the recording” and a quoted command.
The page counts detections, misses and false alarms.

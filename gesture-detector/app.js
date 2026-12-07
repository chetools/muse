// app.js — page logic for the gesture detector feasibility test.
// Detection runs locally through MediaPipe Tasks Vision. This page
// records nothing: it holds no MediaRecorder and stores no video.

import {
  FilesetResolver,
  GestureRecognizer,
  PoseLandmarker,
} from './vendor/vision_bundle.mjs';
import { DEFAULT_CONFIG, createDetector } from './gates.mjs';

// Connections between the 21 hand landmarks, by landmark index, used to
// draw the hand skeleton on the overlay canvas.
const HAND_CONNECTIONS = [
  [0, 1], [1, 2], [2, 3], [3, 4],
  [0, 5], [5, 6], [6, 7], [7, 8],
  [5, 9], [9, 10], [10, 11], [11, 12],
  [9, 13], [13, 14], [14, 15], [15, 16],
  [13, 17], [17, 18], [18, 19], [19, 20],
  [0, 17],
];

const $ = (id) => document.getElementById(id);
const video = $('video');
const canvas = $('overlay');
const ctx = canvas.getContext('2d');
const statusEl = $('status');

const detector = createDetector({ ...DEFAULT_CONFIG });

// ---------------------------------------------------------------- state
const counters = {
  starts: 0,
  stops: 0,
  falseStops: 0,
  rejections: {}, // reason -> count of distinct rejection episodes
};
const entries = [];
let entrySeq = 0;
let prevRejection = null;

function currentDistance() {
  return $('distance').value;
}

function logEntry(type, extra) {
  const entry = {
    seq: ++entrySeq,
    wallTime: new Date().toISOString(),
    atMs: Math.round(performance.now()),
    type,
    distance: currentDistance(),
    state: detector.state,
    ...(extra || {}),
  };
  entries.push(entry);
  const li = document.createElement('li');
  li.textContent =
    `${entry.wallTime} — ${type}` +
    (entry.gesture ? ` — gesture ${entry.gesture}` : '') +
    (entry.reason ? ` — reason ${entry.reason}` : '') +
    ` — distance ${entry.distance} — state ${entry.state}`;
  $('logList').appendChild(li);
  return entry;
}

function renderCounters() {
  $('cStarts').textContent = String(counters.starts);
  $('cStops').textContent = String(counters.stops);
  $('cFalseStops').textContent = String(counters.falseStops);
  const parts = Object.entries(counters.rejections).map(
    ([reason, n]) => `${reason}: ${n}`,
  );
  $('cRejections').textContent = parts.length ? parts.join(', ') : 'none';
}

function renderStateOverlay() {
  const overlay = $('stateOverlay');
  const recording = detector.state === 'recording';
  overlay.classList.toggle('recording', recording);
  overlay.classList.toggle('paused', !recording);
  $('stateText').textContent = recording ? 'RECORDING' : 'PAUSED';
}

// ------------------------------------------------------------- settings
for (const key of Object.keys(DEFAULT_CONFIG)) {
  const input = $(`cfg-${key}`);
  if (!input) continue;
  input.value = String(DEFAULT_CONFIG[key]);
  input.addEventListener('input', () => {
    const value = Number.parseFloat(input.value);
    if (Number.isFinite(value)) detector.config[key] = value;
  });
}

// -------------------------------------------------------------- sources
let stream = null;

$('startCamera').addEventListener('click', async () => {
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      video: { width: { ideal: 1920 }, height: { ideal: 1080 } },
      audio: false,
    });
    video.removeAttribute('src');
    video.srcObject = stream;
    await video.play();
    logEntry('source', { source: 'camera' });
  } catch (err) {
    logEntry('source-error', { message: String(err) });
  }
});

$('videoFile').addEventListener('change', (event) => {
  const file = event.target.files && event.target.files[0];
  if (!file) return;
  if (stream) {
    for (const track of stream.getTracks()) track.stop();
    stream = null;
  }
  video.srcObject = null;
  video.src = URL.createObjectURL(file);
  video.loop = true;
  video.play().catch(() => {});
  logEntry('source', { source: 'video-file', fileName: file.name });
});

// ------------------------------------------------------- log controls
$('flagFalseStop').addEventListener('click', () => {
  counters.falseStops += 1;
  logEntry('false-stop-flag');
  renderCounters();
});

$('downloadLog').addEventListener('click', () => {
  const payload = {
    exportedAt: new Date().toISOString(),
    config: { ...detector.config },
    counters,
    entries,
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], {
    type: 'application/json',
  });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'gesture-detector-log.json';
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
});

$('clearLog').addEventListener('click', () => {
  entries.length = 0;
  entrySeq = 0;
  counters.starts = 0;
  counters.stops = 0;
  counters.falseStops = 0;
  counters.rejections = {};
  prevRejection = null;
  $('logList').innerHTML = '';
  renderCounters();
});

// -------------------------------------------------------------- models
let gestureVideo = null; // GestureRecognizer in VIDEO mode
let gestureImage = null; // GestureRecognizer in IMAGE mode, for runImage
let poseVideo = null; // PoseLandmarker in VIDEO mode
let readyResolve;
let readyReject;
const readyPromise = new Promise((resolve, reject) => {
  readyResolve = resolve;
  readyReject = reject;
});
let isReady = false;

async function initModels() {
  try {
    statusEl.textContent = 'Loading the vision runtime (WASM fileset)…';
    const fileset = await FilesetResolver.forVisionTasks('./vendor/wasm');

    statusEl.textContent = 'Loading the gesture recogniser model…';
    const gestureOptions = {
      baseOptions: {
        modelAssetPath: './models/gesture_recognizer.task',
        delegate: 'CPU',
      },
      numHands: 1,
    };
    gestureVideo = await GestureRecognizer.createFromOptions(fileset, {
      ...gestureOptions,
      runningMode: 'VIDEO',
    });
    gestureImage = await GestureRecognizer.createFromOptions(fileset, {
      ...gestureOptions,
      runningMode: 'IMAGE',
    });

    statusEl.textContent = 'Loading the pose landmarker model…';
    poseVideo = await PoseLandmarker.createFromOptions(fileset, {
      baseOptions: {
        modelAssetPath: './models/pose_landmarker_lite.task',
        delegate: 'CPU',
      },
      runningMode: 'VIDEO',
      numPoses: 1,
    });

    isReady = true;
    statusEl.textContent = 'Ready.';
    statusEl.classList.add('ready');
    readyResolve();
    requestAnimationFrame(loop);
  } catch (err) {
    statusEl.textContent = `Model loading failed: ${err}`;
    readyReject(err);
  }
}

// ------------------------------------------------------------ test hook
window.__gestureTest = {
  ready: readyPromise,
  async runImage(img) {
    await readyPromise;
    if (img && img.complete === false) {
      await new Promise((resolve) => {
        img.addEventListener('load', resolve, { once: true });
        img.addEventListener('error', resolve, { once: true });
      });
    }
    const result = gestureImage.recognize(img);
    const top = (result.gestures && result.gestures[0]) || [];
    return top.map((g) => ({ category: g.categoryName, score: g.score }));
  },
  getState() {
    return {
      state: detector.state,
      ready: isReady,
      config: { ...detector.config },
      counters: JSON.parse(JSON.stringify(counters)),
      logEntries: entries.length,
    };
  },
};

// --------------------------------------------------------- drawing aid
function drawOverlay(handLandmarks, poseLandmarks, shoulderY) {
  if (video.videoWidth) {
    if (canvas.width !== video.videoWidth) canvas.width = video.videoWidth;
    if (canvas.height !== video.videoHeight) canvas.height = video.videoHeight;
  }
  const w = canvas.width;
  const h = canvas.height;
  ctx.clearRect(0, 0, w, h);
  if (!w || !h) return;

  if (shoulderY !== null && shoulderY !== undefined) {
    ctx.strokeStyle = '#ffb300';
    ctx.lineWidth = Math.max(2, w / 640);
    ctx.beginPath();
    ctx.moveTo(0, shoulderY * h);
    ctx.lineTo(w, shoulderY * h);
    ctx.stroke();
  }

  if (poseLandmarks) {
    ctx.fillStyle = '#ffb300';
    for (const idx of [11, 12]) {
      const p = poseLandmarks[idx];
      if (p) {
        ctx.beginPath();
        ctx.arc(p.x * w, p.y * h, Math.max(3, w / 320), 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  if (handLandmarks) {
    ctx.strokeStyle = '#2ee66b';
    ctx.lineWidth = Math.max(2, w / 640);
    ctx.beginPath();
    for (const [a, b] of HAND_CONNECTIONS) {
      const pa = handLandmarks[a];
      const pb = handLandmarks[b];
      if (pa && pb) {
        ctx.moveTo(pa.x * w, pa.y * h);
        ctx.lineTo(pb.x * w, pb.y * h);
      }
    }
    ctx.stroke();
    ctx.fillStyle = '#2ee66b';
    for (const p of handLandmarks) {
      ctx.beginPath();
      ctx.arc(p.x * w, p.y * h, Math.max(2, w / 480), 0, Math.PI * 2);
      ctx.fill();
    }
  }
}

// ------------------------------------------------------------- main loop
let lastTimestamp = 0;
let lastVideoTime = -1;
let frameCount = 0;
let fpsWindowStart = performance.now();

function nextTimestamp() {
  const t = Math.floor(performance.now());
  lastTimestamp = t > lastTimestamp ? t : lastTimestamp + 1;
  return lastTimestamp;
}

function loop() {
  requestAnimationFrame(loop);
  if (!isReady || video.readyState < 2 || !video.videoWidth) return;
  if (video.currentTime === lastVideoTime && video.srcObject === null) return;
  lastVideoTime = video.currentTime;

  const timestamp = nextTimestamp();
  const inferStart = performance.now();

  let gestureResult = null;
  let poseResult = null;
  try {
    gestureResult = gestureVideo.recognizeForVideo(video, timestamp);
  } catch {
    gestureResult = null;
  }
  try {
    poseResult = poseVideo.detectForVideo(video, timestamp);
  } catch {
    poseResult = null;
  }
  const inferenceMs = performance.now() - inferStart;

  // Frames per second (FPS), over a rolling 500 ms window.
  frameCount += 1;
  const now = performance.now();
  if (now - fpsWindowStart >= 500) {
    $('mFps').textContent = String(
      Math.round((frameCount * 1000) / (now - fpsWindowStart)),
    );
    frameCount = 0;
    fpsWindowStart = now;
  }
  $('mInference').textContent = inferenceMs.toFixed(1);

  // Shoulder reference: pose landmarks 11 (left shoulder) and 12 (right
  // shoulder); the manual slider is the fallback when pose gives none.
  let shoulderY = null;
  let shoulderSource = 'Manual slider';
  let poseLandmarks = null;
  if (poseResult && poseResult.landmarks && poseResult.landmarks[0]) {
    poseLandmarks = poseResult.landmarks[0];
    const left = poseLandmarks[11];
    const right = poseLandmarks[12];
    if (left && right) {
      shoulderY = (left.y + right.y) / 2;
      shoulderSource = 'Pose landmarker';
    }
  }
  if (shoulderY === null) {
    shoulderY = Number.parseFloat($('shoulderSlider').value);
  }
  $('mShoulderSource').textContent = shoulderSource;

  // Build the detector sample from the first detected hand.
  let sample = null;
  let handLandmarks = null;
  const topGestures =
    gestureResult && gestureResult.gestures && gestureResult.gestures[0];
  const top = topGestures && topGestures[0];
  if (
    gestureResult &&
    gestureResult.landmarks &&
    gestureResult.landmarks[0] &&
    top
  ) {
    handLandmarks = gestureResult.landmarks[0];
    let minX = Infinity;
    let maxX = -Infinity;
    for (const p of handLandmarks) {
      if (p.x < minX) minX = p.x;
      if (p.x > maxX) maxX = p.x;
    }
    sample = {
      category: top.categoryName,
      score: top.score,
      handSize: maxX - minX,
      wrist: { x: handLandmarks[0].x, y: handLandmarks[0].y },
      shoulderY,
    };
  }

  // Metrics.
  $('mCategory').textContent = top ? top.categoryName : 'None';
  $('mScore').textContent = top ? top.score.toFixed(3) : '—';
  $('mHandSize').textContent = sample
    ? (sample.handSize * 100).toFixed(1)
    : '—';
  if (!sample) {
    $('mWrist').textContent = 'No hand detected';
  } else if (
    sample.wrist.y <= shoulderY + detector.config.shoulderMargin
  ) {
    $('mWrist').textContent = 'At or above the shoulder line — passes';
  } else {
    $('mWrist').textContent = 'Below the shoulder line — fails';
  }

  drawOverlay(handLandmarks, poseLandmarks, shoulderY);

  // Detector update and its consequences.
  const res = detector.update(sample, performance.now());

  $('candidateBar').style.width = res.candidate
    ? `${Math.round(res.candidate.progress * 100)}%`
    : '0%';

  if (res.event) {
    if (res.event.type === 'start') counters.starts += 1;
    if (res.event.type === 'stop') counters.stops += 1;
    logEntry(res.event.type, {
      gesture: sample ? sample.category : undefined,
      score: sample ? sample.score : undefined,
    });
    renderCounters();
  }

  if (res.rejection && res.rejection !== prevRejection) {
    counters.rejections[res.rejection] =
      (counters.rejections[res.rejection] || 0) + 1;
    logEntry('rejection', {
      reason: res.rejection,
      gesture: sample ? sample.category : undefined,
      score: sample ? sample.score : undefined,
    });
    renderCounters();
  }
  prevRejection = res.rejection;

  renderStateOverlay();
}

renderCounters();
renderStateOverlay();
initModels();

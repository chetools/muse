import { normalizeTranscript, matchCommand, CommandGate, locateOnset, cutFrameForOnset } from './gates.mjs';

const $ = (id) => document.getElementById(id);
const sessionStartMs = performance.now();
const nowMs = () => performance.now();
const elapsedSec = () => (nowMs() - sessionStartMs) / 1000;

const gate = new CommandGate({ lockoutMs: 3000 });
const log = [];

// ---- Audio ring buffer: 6 s at 16 kHz mono, memory only ----
const RATE = 16000;
const CAP = 6 * RATE;
const ring = new Float32Array(CAP);
let ringWrite = 0;
let ringWritten = 0;
let audioCtx = null;
let lastSpeechMs = 0;
let lastSpeechEndMs = 0;
let speechActive = false;

function pushSample(v) {
  ring[ringWrite] = v;
  ringWrite = (ringWrite + 1) % CAP;
  ringWritten++;
}
function linearBuffer() {
  const n = Math.min(ringWritten, CAP);
  const out = new Float32Array(n);
  const start = (ringWrite - n + CAP) % CAP;
  for (let i = 0; i < n; i++) out[i] = ring[(start + i) % CAP];
  return out;
}

// ---- Video frame timing ----
let frameCount = 0;
let frameTimes = []; // {index, tSec}
let fps = 30;
let frameSource = 'none';
function noteFrame(tSec) {
  frameTimes.push({ index: frameCount++, tSec });
  if (frameTimes.length > 900) frameTimes = frameTimes.slice(-900);
  const recent = frameTimes.filter((f) => tSec - f.tSec <= 2);
  if (recent.length > 5) {
    fps = Math.max(1, Math.round((recent.length - 1) / (tSec - recent[0].tSec)));
  }
  $('frame-status').textContent =
    `Video frames: ${frameCount} seen (${frameSource}). Frame rate: ${fps} fps.`;
}
function startFrameTiming(video) {
  if (typeof video.requestVideoFrameCallback === 'function') {
    frameSource = 'requestVideoFrameCallback';
    const cb = (_now, meta) => { noteFrame(meta.mediaTime ?? elapsedSec()); video.requestVideoFrameCallback(cb); };
    video.requestVideoFrameCallback(cb);
  } else {
    frameSource = 'rAF estimate';
    const tick = () => { noteFrame(elapsedSec()); requestAnimationFrame(tick); };
    requestAnimationFrame(tick);
  }
}

// ---- State display ----
function showState() {
  const word = gate.state === 'recording' ? 'RECORDING' : 'PAUSED';
  $('state-overlay').textContent = word;
  document.body.dataset.state = gate.state;
}

// ---- Command handling ----
function handleFinalTranscript(text, source) {
  const command = matchCommand(text);
  if (!command) return null;
  const detectedMs = nowMs();
  const result = gate.accept(command, detectedMs);

  const linear = linearBuffer();
  let onsetSec;
  let onsetSample = 0;
  if (linear.length > 0) {
    let endSample = linear.length;
    if (lastSpeechEndMs > 0) {
      const ago = Math.round(((detectedMs - lastSpeechEndMs) / 1000) * RATE);
      endSample = Math.max(0, linear.length - ago);
    }
    onsetSample = locateOnset(linear, RATE, endSample);
    const windowStartSec = elapsedSec() - linear.length / RATE;
    onsetSec = Math.max(0, windowStartSec + onsetSample / RATE);
  } else {
    onsetSec = elapsedSec();
  }
  const cutTimeSec = Math.max(0, onsetSec - 0.150);
  const cutFrame = cutFrameForOnset(onsetSec, 0.150, fps);
  let nearestCutFrame = cutFrame;
  let best = Infinity;
  for (const f of frameTimes) {
    const d = Math.abs(f.tSec - cutTimeSec);
    if (d < best) { best = d; nearestCutFrame = f.index; }
  }
  const detectionLatencyMs = lastSpeechEndMs > 0
    ? Math.max(0, Math.round(detectedMs - lastSpeechEndMs)) : 0;

  const entry = {
    type: 'command',
    command,
    transcript: normalizeTranscript(text),
    source,
    accepted: result.accepted,
    reason: result.reason,
    state: result.state,
    detectedAtMs: Math.round(detectedMs),
    detectionTimeSec: +elapsedSec().toFixed(3),
    detectionLatencyMs,
    onsetSample,
    bufferRelocatedOnsetSec: +onsetSec.toFixed(3),
    onsetSec: +onsetSec.toFixed(3),
    proposedCutTimeSec: +cutTimeSec.toFixed(3),
    cutTimeSec: +cutTimeSec.toFixed(3),
    fps,
    proposedCutFrame: cutFrame,
    cutFrame,
    nearestCutFrame,
    frame: nearestCutFrame,
  };
  if (result.accepted) {
    log.push(entry);
    renderEntry(entry);
    showState();
  }
  trialOnCommand(command, entry);
  return entry;
}

function renderEntry(entry) {
  const li = document.createElement('li');
  li.textContent =
    `${entry.command} — detected at ${entry.detectionTimeSec} s, ` +
    `detection latency ${entry.detectionLatencyMs} ms, ` +
    `buffer-relocated onset ${entry.bufferRelocatedOnsetSec} s, ` +
    `proposed cut ${entry.proposedCutTimeSec} s, ` +
    `proposed cut frame ${entry.proposedCutFrame} at ${entry.fps} fps ` +
    `(nearest frame ${entry.nearestCutFrame}). State: ${entry.state}.`;
  $('log').appendChild(li);
}

// ---- Trials ----
const trialSteps = [
  ...Array(5).fill('start'), ...Array(5).fill('stop'), 'passage',
];
let trialIndex = -1;
let detections = 0, misses = 0, falseAlarms = 0;

function trialCounts() {
  $('trial-counts').textContent =
    `Detections: ${detections} · Misses: ${misses} · False alarms: ${falseAlarms}`;
}
function prepareStep() {
  if (trialIndex < 0 || trialIndex >= trialSteps.length) {
    $('trial-prompt').textContent = '';
    $('trial-status').textContent = trialIndex >= trialSteps.length
      ? 'Trials complete.' : 'Trials not started. Free listening works before and after trials.';
    return;
  }
  const step = trialSteps[trialIndex];
  gate.lastAcceptedMs = -Infinity;
  if (step === 'start') gate.state = 'paused';
  if (step === 'stop') gate.state = 'recording';
  if (step === 'passage') gate.state = 'paused';
  showState();
  $('trial-status').textContent = `Trial ${trialIndex + 1} of ${trialSteps.length}.`;
  $('trial-prompt').textContent = step === 'passage'
    ? 'Read the passage below aloud.'
    : `Say: “${step} recording”`;
}
function trialAdvance(countMiss) {
  if (trialIndex < 0 || trialIndex >= trialSteps.length) return;
  if (countMiss && trialSteps[trialIndex] !== 'passage') misses++;
  trialIndex++;
  trialCounts();
  prepareStep();
}
function trialOnCommand(command, entry) {
  if (trialIndex < 0 || trialIndex >= trialSteps.length) return;
  const step = trialSteps[trialIndex];
  if (step === 'passage') {
    falseAlarms++;
    trialCounts();
    return;
  }
  if (command === step) {
    detections++;
    trialCounts();
    trialIndex++;
    prepareStep();
  } else {
    falseAlarms++;
    trialCounts();
  }
}
$('start-trials').addEventListener('click', () => {
  detections = 0; misses = 0; falseAlarms = 0;
  trialIndex = 0;
  trialCounts();
  prepareStep();
});
$('trial-advance').addEventListener('click', () => trialAdvance(true));

// ---- Devices ----
let stream = null;
$('start-devices').addEventListener('click', async () => {
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: true });
    const video = $('preview');
    video.srcObject = stream;
    startFrameTiming(video);
    const AC = window.AudioContext || window.webkitAudioContext;
    audioCtx = new AC({ sampleRate: RATE });
    const sourceNode = audioCtx.createMediaStreamSource(stream);
    const proc = audioCtx.createScriptProcessor(4096, 1, 1);
    const mute = audioCtx.createGain();
    mute.gain.value = 0;
    let frac = 0;
    const ratio = audioCtx.sampleRate / RATE;
    proc.onaudioprocess = (e) => {
      const data = e.inputBuffer.getChannelData(0);
      let sum = 0;
      for (let i = 0; i < data.length; i++) sum += data[i] * data[i];
      const rms = Math.sqrt(sum / data.length);
      const t = nowMs();
      if (rms > 0.02) { speechActive = true; lastSpeechMs = t; }
      else if (speechActive && t - lastSpeechMs > 250) {
        speechActive = false; lastSpeechEndMs = lastSpeechMs;
      }
      for (let i = 0; i < data.length; i++) {
        frac += 1;
        if (frac >= ratio) { frac -= ratio; pushSample(data[i]); }
      }
    };
    sourceNode.connect(proc); proc.connect(mute); mute.connect(audioCtx.destination);
    $('media-status').textContent = 'Microphone and camera are on. The audio buffer holds the last 6 seconds, in memory only.';
  } catch (err) {
    $('media-status').textContent = `Microphone and camera could not be started: ${err.message}`;
  }
});
$('stop-devices').addEventListener('click', () => {
  if (stream) stream.getTracks().forEach((t) => t.stop());
  stream = null;
  if (audioCtx) audioCtx.close();
  audioCtx = null;
  $('media-status').textContent = 'Microphone and camera are off.';
});

// ---- Recognition: final results only are passed to the gate ----
const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
let recognition = null;
let listening = false;
if (SR) {
  $('engine-status').textContent = 'Recognition engine: Web Speech API available. Listening is off.';
  recognition = new SR();
  recognition.continuous = true;
  recognition.interimResults = true;
  recognition.lang = 'en-US';
  recognition.onresult = (event) => {
    for (let i = event.resultIndex; i < event.results.length; i++) {
      const r = event.results[i];
      if (r.isFinal) handleFinalTranscript(r[0].transcript, 'speech');
    }
  };
  recognition.onend = () => { if (listening) { try { recognition.start(); } catch {} } };
  recognition.onerror = (e) => { $('engine-status').textContent = `Recognition engine: error (${e.error}).`; };
} else {
  $('engine-status').textContent = 'Recognition engine: Web Speech API is not available in this browser. Hand-fed transcripts still work.';
}
$('start-listening').addEventListener('click', () => {
  if (!recognition) return;
  listening = true;
  try { recognition.start(); } catch {}
  $('engine-status').textContent = 'Recognition engine: Web Speech API listening.';
});
$('stop-listening').addEventListener('click', () => {
  listening = false;
  if (recognition) recognition.stop();
  $('engine-status').textContent = 'Recognition engine: Web Speech API available. Listening is off.';
});

// ---- Hand-fed transcripts and harness hooks ----
$('simulate-btn').addEventListener('click', () => {
  handleFinalTranscript($('simulate-input').value, 'simulated');
});
window.__voiceTest = {
  simulateTranscript(text) { return handleFinalTranscript(text, 'simulated'); },
  getLog() { return JSON.parse(JSON.stringify(log)); },
};

// ---- Log download: timestamps and transcripts only ----
$('download-log').addEventListener('click', () => {
  const blob = new Blob([JSON.stringify(log, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'voice-command-results.json';
  a.click();
  URL.revokeObjectURL(a.href);
});
$('clear-log').addEventListener('click', () => {
  log.length = 0;
  $('log').innerHTML = '';
});

showState();

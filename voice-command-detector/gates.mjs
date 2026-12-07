// Shared logic for the voice-command detector test.
// Pure functions and a small state gate; no browser APIs here.

export function normalizeTranscript(text) {
  if (typeof text !== 'string') return '';
  return text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function matchCommand(text) {
  const words = normalizeTranscript(text).split(' ').filter(Boolean);
  let best = null;
  let bestIndex = Infinity;
  for (let i = 0; i + 1 < words.length; i++) {
    if (words[i + 1] !== 'recording') continue;
    const cmd = words[i] === 'start' ? 'start' : words[i] === 'stop' ? 'stop' : null;
    if (cmd && i < bestIndex) {
      best = cmd;
      bestIndex = i;
    }
  }
  return best;
}

export class CommandGate {
  constructor({ lockoutMs = 3000 } = {}) {
    this.lockoutMs = lockoutMs;
    this.state = 'paused';
    this.lastAcceptedMs = -Infinity;
  }

  accept(command, nowMs) {
    const now = typeof nowMs === 'number' ? nowMs : Date.now();
    if (command !== 'start' && command !== 'stop') {
      return { accepted: false, reason: 'unknown-command', state: this.state };
    }
    if (now - this.lastAcceptedMs < this.lockoutMs) {
      return { accepted: false, reason: 'lockout', state: this.state };
    }
    const wanted = command === 'start' ? 'paused' : 'recording';
    if (this.state !== wanted) {
      return { accepted: false, reason: 'wrong-state', state: this.state };
    }
    this.state = command === 'start' ? 'recording' : 'paused';
    this.lastAcceptedMs = now;
    return { accepted: true, reason: 'ok', state: this.state };
  }
}

export function locateOnset(samples, sampleRate, endSample) {
  const end = Math.max(0, Math.min(Math.floor(endSample), samples.length));
  if (end === 0 || !samples || samples.length === 0) return end;
  const win = Math.max(1, Math.round(0.02 * sampleRate));
  const nWin = Math.floor(samples.length / win);
  if (nWin === 0) return end;

  const rms = new Array(nWin);
  for (let w = 0; w < nWin; w++) {
    let sum = 0;
    const base = w * win;
    for (let i = 0; i < win; i++) {
      const v = samples[base + i];
      sum += v * v;
    }
    rms[w] = Math.sqrt(sum / win);
  }
  const sorted = [...rms].sort((a, b) => a - b);
  const median = nWin % 2 === 1
    ? sorted[(nWin - 1) / 2]
    : (sorted[nWin / 2 - 1] + sorted[nWin / 2]) / 2;
  const threshold = Math.max(4 * median, 0.01);

  // Last above-threshold window that ends at or before endSample.
  let lastAbove = -1;
  for (let w = Math.min(nWin - 1, Math.floor(end / win) - 1); w >= 0; w--) {
    if (rms[w] > threshold) { lastAbove = w; break; }
  }
  if (lastAbove === -1) {
    // endSample may fall inside the final window; check that window too.
    const w = Math.min(nWin - 1, Math.floor((end - 1) / win));
    if (w >= 0 && rms[w] > threshold) lastAbove = w;
    else return end;
  }

  // Walk backwards, tolerating gaps of at most 3 below-threshold windows.
  let onsetWin = lastAbove;
  let gap = 0;
  for (let w = lastAbove - 1; w >= 0; w--) {
    if (rms[w] > threshold) {
      onsetWin = w;
      gap = 0;
    } else {
      gap++;
      if (gap > 3) break;
    }
  }
  return onsetWin * win;
}

export function cutFrameForOnset(onsetSec, marginSec, fps) {
  return Math.max(0, Math.floor((onsetSec - marginSec) * fps));
}

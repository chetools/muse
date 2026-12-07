import { describe, expect, it } from 'vitest';
import {
  buildClickTemplate,
  extractFeaturesAt,
  findTransientEvents,
  matchClickTemplate,
} from './clickTemplate';
import { RealtimeClickerDetector } from './realtimeClicker';
import type { ClickTemplate } from '../types/clickrec';

const SR = 48000;

// Deterministic pseudo-noise so the suite never flakes on Math.random.
function makeNoise(seedStart: number): () => number {
  let state = seedStart >>> 0 || 1;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 0x100000000 - 0.5;
  };
}

/** A recorded-style clicker click: a short broadband noise burst with
 *  a fast decay — most of its energy above 3 kHz. */
function synthClick(
  pcm: Float32Array,
  atSec: number,
  amplitude = 0.8,
  seed = 7,
): void {
  const noise = makeNoise(seed);
  const start = Math.round(atSec * SR);
  const length = Math.round(0.04 * SR);
  const tau = 0.0025 * SR;
  for (let k = 0; k < length; k++) {
    const idx = start + k;
    if (idx < 0 || idx >= pcm.length) break;
    pcm[idx] += amplitude * Math.exp(-k / tau) * noise() * 2;
  }
}

/** A muffled click: the same burst low-passed hard (~800 Hz), so its
 *  spectrum is speech-like. */
function synthMuffledClick(
  pcm: Float32Array,
  atSec: number,
  amplitude = 0.8,
  seed = 11,
): void {
  const noise = makeNoise(seed);
  const start = Math.round(atSec * SR);
  const length = Math.round(0.06 * SR);
  const tau = 0.004 * SR;
  const alpha = 1 - Math.exp(-1 / (0.000212 * SR)); // ~800 Hz one-pole
  let lp = 0;
  let peak = 0;
  const raw: number[] = [];
  for (let k = 0; k < length; k++) {
    lp += alpha * (noise() * 2 - lp);
    const v = Math.exp(-k / tau) * lp;
    raw.push(v);
    peak = Math.max(peak, Math.abs(v));
  }
  const scale = peak > 1e-6 ? amplitude / peak : 0;
  for (let k = 0; k < length; k++) {
    const idx = start + k;
    if (idx < 0 || idx >= pcm.length) break;
    pcm[idx] += raw[k] * scale;
  }
}

/** Sustained voiced speech: a 120 Hz harmonic stack with a syllabic
 *  amplitude envelope, scaled to the requested peak. Low-frequency
 *  dominant, long duration, low crest — everything a click is not. */
function synthVoiced(
  pcm: Float32Array,
  startSec: number,
  durSec: number,
  peak: number,
): void {
  const start = Math.round(startSec * SR);
  const length = Math.round(durSec * SR);
  let rawPeak = 0;
  const raw = new Float32Array(length);
  for (let k = 0; k < length; k++) {
    const t = k / SR;
    // Syllabic envelope: ~3.5 syllables per second.
    const env = 0.55 + 0.45 * Math.sin(2 * Math.PI * 3.5 * t);
    let v = 0;
    for (let h = 1; h <= 40; h++) {
      v += (1 / h) * Math.sin(2 * Math.PI * 120 * h * t);
    }
    raw[k] = v * env;
    rawPeak = Math.max(rawPeak, Math.abs(raw[k]));
  }
  const scale = rawPeak > 1e-6 ? peak / rawPeak : 0;
  for (let k = 0; k < length; k++) {
    const idx = start + k;
    if (idx < 0 || idx >= pcm.length) break;
    pcm[idx] += raw[k] * scale;
  }
}

/** A loud plosive: a short burst of low-passed noise (~400 Hz) with a
 *  fast attack — the speech sound most likely to fool a level/crest
 *  detector — followed by a vowel. */
function synthPlosive(
  pcm: Float32Array,
  atSec: number,
  peak: number,
  seed = 23,
): void {
  const noise = makeNoise(seed);
  const start = Math.round(atSec * SR);
  const length = Math.round(0.09 * SR);
  const alpha = 1 - Math.exp(-1 / (0.0004 * SR)); // ~400 Hz one-pole
  let lp = 0;
  let rawPeak = 0;
  const raw: number[] = [];
  for (let k = 0; k < length; k++) {
    lp += alpha * (noise() * 2 - lp);
    const attack = Math.min(1, k / (0.004 * SR));
    const decay = Math.exp(-k / (0.03 * SR));
    const v = lp * attack * decay;
    raw.push(v);
    rawPeak = Math.max(rawPeak, Math.abs(v));
  }
  const scale = rawPeak > 1e-6 ? peak / rawPeak : 0;
  for (let k = 0; k < length; k++) {
    const idx = start + k;
    if (idx < 0 || idx >= pcm.length) break;
    pcm[idx] += raw[k] * scale;
  }
  synthVoiced(pcm, atSec + 0.09, 0.35, peak * 0.7);
}

function clickCapture(amplitude = 0.8): Float32Array {
  const pcm = new Float32Array(6 * SR);
  [0.9, 2.0, 3.1, 4.2, 5.3].forEach((t, i) =>
    synthClick(pcm, t, amplitude, 100 + i),
  );
  return pcm;
}

function speechCapture(peak = 0.5): Float32Array {
  const pcm = new Float32Array(4 * SR);
  synthVoiced(pcm, 0.2, 3.6, peak);
  synthPlosive(pcm, 1.4, peak * 1.1, 31);
  synthPlosive(pcm, 2.6, peak, 47);
  return pcm;
}

function calibratedTemplate(): ClickTemplate {
  const built = buildClickTemplate(clickCapture(), SR, speechCapture());
  if (!built.template) throw new Error('expected a template');
  return built.template;
}

function feedInChunks(
  detector: RealtimeClickerDetector,
  pcm: Float32Array,
): { timeSec: number }[] {
  const out: { timeSec: number }[] = [];
  for (let i = 0; i < pcm.length; i += 128) {
    out.push(...detector.processSamples(pcm.subarray(i, i + 128)));
  }
  return out;
}

describe('buildClickTemplate', () => {
  it('builds a template from five recorded clicks and proves speech separation', () => {
    const built = buildClickTemplate(clickCapture(), SR, speechCapture());
    expect(built.template).not.toBeNull();
    expect(built.clickFeatures.length).toBeGreaterThanOrEqual(4);
    expect(built.separationOk).toBe(true);
    expect(built.speechMatches).toBe(0);
    const t = built.template as ClickTemplate;
    expect(t.peakMedian).toBeGreaterThan(0.5);
    expect(t.peakFloor).toBeCloseTo(t.peakMedian * 0.45, 2);
    expect(t.highBandFractionMedian).toBeGreaterThan(0.6);
    expect(t.centroidMedianHz).toBeGreaterThan(4000);
  });

  it('refuses a template when the clicks are too quiet to separate from voice', () => {
    const built = buildClickTemplate(clickCapture(0.04), SR, speechCapture(0.6));
    expect(built.separationOk).toBe(false);
    expect(built.separationMessage).toMatch(/quiet/i);
  });

  it('refuses a template when muffled clicks are spectrally speech-like', () => {
    const clicks = new Float32Array(6 * SR);
    [0.9, 2.0, 3.1, 4.2, 5.3].forEach((t, i) =>
      synthMuffledClick(clicks, t, 0.85, 200 + i),
    );
    const built = buildClickTemplate(clicks, SR, speechCapture(0.7));
    expect(built.separationOk).toBe(false);
    expect(built.template).not.toBeNull(); // built, but never accepted
  });

  it('refuses when too few clicks are heard', () => {
    const pcm = new Float32Array(6 * SR);
    synthClick(pcm, 1.0, 0.8, 5);
    synthClick(pcm, 3.0, 0.8, 6);
    const built = buildClickTemplate(pcm, SR, speechCapture());
    expect(built.template).toBeNull();
    expect(built.separationOk).toBe(false);
    expect(built.separationMessage).toMatch(/Only 2/);
  });

  it('refuses when no speech sample was captured', () => {
    const built = buildClickTemplate(clickCapture(), SR, null);
    expect(built.template).not.toBeNull();
    expect(built.separationOk).toBe(false);
    expect(built.separationMessage).toMatch(/speech sample/i);
  });
});

describe('matchClickTemplate', () => {
  it('accepts a recorded-style click and rejects speech features', () => {
    const template = calibratedTemplate();
    const clicks = clickCapture();
    const clickIdx = findTransientEvents(clicks, SR)[0];
    const clickFeatures = extractFeaturesAt(clicks, SR, clickIdx);
    expect(matchClickTemplate(clickFeatures, template, 1).match).toBe(true);

    const speech = speechCapture();
    const speechIdx = findTransientEvents(speech, SR, { minPeak: 0.015 })[0];
    const speechFeatures = extractFeaturesAt(speech, SR, speechIdx);
    const verdict = matchClickTemplate(speechFeatures, template, 1);
    expect(verdict.match).toBe(false);
    expect(verdict.reasons.length).toBeGreaterThan(0);
  });
});

describe('RealtimeClickerDetector with a template', () => {
  function templatedDetector(): RealtimeClickerDetector {
    return new RealtimeClickerDetector({
      sampleRate: SR,
      cutoffHz: 3000,
      template: calibratedTemplate(),
    });
  }

  it('accepts recorded-style clicks at the calibrated level', () => {
    const pcm = new Float32Array(7 * SR);
    synthClick(pcm, 1.0, 0.8, 301);
    synthClick(pcm, 3.0, 0.75, 302);
    synthClick(pcm, 5.0, 0.85, 303);
    const detections = feedInChunks(templatedDetector(), pcm);
    expect(detections.length).toBe(3);
    expect(detections[0].timeSec).toBeGreaterThan(0.8);
    expect(detections[0].timeSec).toBeLessThan(1.3);
  });

  it('rejects sustained voiced harmonics', () => {
    const pcm = new Float32Array(4 * SR);
    synthVoiced(pcm, 0.2, 3.6, 0.5);
    expect(feedInChunks(templatedDetector(), pcm).length).toBe(0);
  });

  it('rejects loud plosives', () => {
    const pcm = new Float32Array(4 * SR);
    synthPlosive(pcm, 0.8, 0.85, 401);
    synthPlosive(pcm, 2.2, 0.9, 402);
    expect(feedInChunks(templatedDetector(), pcm).length).toBe(0);
  });

  it('rejects loud speech at the click\u2019s own peak level when the spectrum is speech', () => {
    const pcm = new Float32Array(4 * SR);
    synthVoiced(pcm, 0.2, 3.6, 0.85);
    synthPlosive(pcm, 1.8, 0.85, 501);
    expect(feedInChunks(templatedDetector(), pcm).length).toBe(0);
  });

  it('in a mixed stream, toggles only on the click', () => {
    const pcm = new Float32Array(6 * SR);
    synthVoiced(pcm, 0.2, 1.8, 0.6);
    synthClick(pcm, 3.0, 0.8, 601);
    synthVoiced(pcm, 3.6, 2.0, 0.6);
    synthPlosive(pcm, 4.4, 0.8, 602);
    const detections = feedInChunks(templatedDetector(), pcm);
    expect(detections.length).toBe(1);
    expect(detections[0].timeSec).toBeGreaterThan(2.8);
    expect(detections[0].timeSec).toBeLessThan(3.3);
  });

  it('rejects a click far below the calibrated level window', () => {
    const pcm = new Float32Array(4 * SR);
    synthClick(pcm, 1.5, 0.15, 701); // template floor is ~0.36
    expect(feedInChunks(templatedDetector(), pcm).length).toBe(0);
  });

  it('still detects after a strong-click calibration (low recommended sensitivity)', () => {
    // Regression: calibrateFromPcm recommends sensitivity 0.15 for
    // very clean clicks (best crest >> threshold). Applied through
    // updateConfig — the worklet path — the template must still
    // accept the clicks it was built from and reject speech. (A
    // tolerance bug once scaled the level ceiling down with the
    // sensitivity and rejected every real click.)
    const detector = new RealtimeClickerDetector({
      sampleRate: SR,
      cutoffHz: 5000,
      sensitivity: 0.55,
    });
    detector.updateConfig({
      cutoffHz: 7500,
      sensitivity: 0.15,
      baselineRms: 0.012,
      template: calibratedTemplate(),
    });
    const pcm = new Float32Array(7 * SR);
    synthClick(pcm, 1.0, 0.8, 801);
    synthVoiced(pcm, 2.0, 1.8, 0.7);
    synthClick(pcm, 4.5, 0.8, 802);
    synthPlosive(pcm, 5.8, 0.85, 803);
    const detections = feedInChunks(detector, pcm);
    expect(detections.length).toBe(2);
  });
});

describe('matchClickTemplate tolerance', () => {
  it('a narrow tolerance never lowers the level ceiling below the clicks\u2019 own level', () => {
    const template = calibratedTemplate();
    const clicks = clickCapture();
    const clickIdx = findTransientEvents(clicks, SR)[0];
    const clickFeatures = extractFeaturesAt(clicks, SR, clickIdx);
    expect(matchClickTemplate(clickFeatures, template, 0.4).match).toBe(true);
    expect(matchClickTemplate(clickFeatures, template, 2).match).toBe(true);
  });
});

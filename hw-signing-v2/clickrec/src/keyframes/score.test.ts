import { describe, expect, it } from 'vitest';
import {
  edgeScore,
  inkScore,
  persistenceScore,
  edgeMapFromGrey,
  scoreSample,
  SAMPLE_HEIGHT,
  SAMPLE_WIDTH,
} from './score';
import { buildSidecar, keyframesFilenameFor } from './sidecar';

const W = 64;
const H = 48;

function flatFrame(value = 200): Uint8Array {
  return new Uint8Array(W * H).fill(value);
}

/** Dark vertical strokes (4 px wide, every 16 px) on a light board. */
function strokeFrame(offset = 0): Uint8Array {
  const grey = flatFrame(230);
  for (let y = 4; y < H - 4; y++) {
    for (let x = 0; x < W; x++) {
      if ((x + offset) % 16 < 4) grey[y * W + x] = 30;
    }
  }
  return grey;
}

describe('scoreSample on synthetic frames', () => {
  it('scores a flat frame at ~0', () => {
    const flat = flatFrame();
    expect(edgeScore(flat, W, H)).toBe(0);
    expect(inkScore(flat, W, H)).toBe(0);
    const scored = scoreSample(flat, W, H, null);
    expect(scored.edge).toBe(0);
    expect(scored.ink).toBe(0);
    expect(scored.score).toBe(0);
  });

  it('scores a frame with strokes higher than a flat frame', () => {
    const strokes = strokeFrame();
    const scored = scoreSample(strokes, W, H, null);
    expect(scored.edge).toBeGreaterThan(0.05);
    expect(scored.ink).toBeGreaterThan(0.05);
    expect(scored.score).toBeGreaterThan(1);
  });

  it('gives persistence ~1 for an identical next frame', () => {
    const first = scoreSample(strokeFrame(), W, H, null);
    const second = scoreSample(strokeFrame(), W, H, first.edgeMap);
    expect(second.persist).toBeGreaterThan(0.99);
    // persistenceScore agrees when called directly
    const edges = edgeMapFromGrey(strokeFrame(), W, H);
    expect(persistenceScore(edges, edges, W, H)).toBe(1);
  });

  it('gives persistence ~0 for a completely changed frame', () => {
    const first = scoreSample(strokeFrame(0), W, H, null);
    // Strokes shifted by half a period: no edge pixel is within ±1 px
    // of a previous edge pixel.
    const second = scoreSample(strokeFrame(8), W, H, first.edgeMap);
    expect(second.persist).toBeLessThan(0.01);
  });

  it('detects light strokes on a dark board as ink', () => {
    const dark = flatFrame(30);
    for (let y = 4; y < H - 4; y++) {
      for (let x = 0; x < W; x++) {
        if (x % 16 < 4) dark[y * W + x] = 225;
      }
    }
    expect(inkScore(dark, W, H)).toBeGreaterThan(0.05);
  });
});

describe('sidecar serialisation', () => {
  it('builds the version-1 contract shape', () => {
    const sidecar = buildSidecar('clip-001.webm', 12.345678, [
      { t: 0.5, score: 1.234567, edge: 0.1, persist: 0.9, ink: 0.2 },
      { t: 1.0, score: 2, edge: 0.2, persist: 1, ink: 0.3 },
    ]);
    expect(sidecar.version).toBe(1);
    expect(sidecar.kind).toBe('besttake-keyframes');
    expect(sidecar.sourceFile).toBe('clip-001.webm');
    expect(sidecar.durationActiveSec).toBe(12.3457);
    expect(sidecar.sampleRateHz).toBe(2);
    expect(sidecar.samples).toHaveLength(2);
    expect(sidecar.samples[0]).toEqual({
      t: 0.5,
      score: 1.2346,
      edge: 0.1,
      persist: 0.9,
      ink: 0.2,
    });
    // JSON round-trip preserves the shape
    const parsed = JSON.parse(JSON.stringify(sidecar));
    expect(parsed).toEqual(sidecar);
  });

  it('derives the sidecar filename from the recording filename', () => {
    expect(keyframesFilenameFor('clip-003.webm')).toBe('clip-003.keyframes.json');
    expect(keyframesFilenameFor('clip-003.mp4')).toBe('clip-003.keyframes.json');
    expect(keyframesFilenameFor('noext')).toBe('noext.keyframes.json');
    expect(keyframesFilenameFor('')).toBe('recording.keyframes.json');
  });

  it('uses the production sample geometry constants', () => {
    expect(SAMPLE_WIDTH).toBe(320);
    expect(SAMPLE_HEIGHT).toBe(176);
  });
});

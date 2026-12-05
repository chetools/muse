import { describe, expect, it } from 'vitest';
import { applyCutsToSeries, type KeyframeSample } from './series';
import { findPeaks } from './peaks';

/**
 * Synthetic score series, 2 samples/s: board builds 0-30 s, plateau to
 * 40 s (with a 2 s occlusion dip at 35 s), erase at 40-42 s, low until
 * 60 s, builds again 60-90 s, plateau to the end at 100 s.
 */
function syntheticSeries(): KeyframeSample[] {
  const out: KeyframeSample[] = [];
  for (let t = 0; t <= 100; t += 0.5) {
    let score: number;
    if (t < 30) score = (t / 30) * 10;
    else if (t < 40) score = 10;
    else if (t < 42) score = 10 - ((t - 40) / 2) * 9;
    else if (t < 60) score = 1;
    else if (t < 90) score = 1 + ((t - 60) / 30) * 9;
    else score = 10;
    if (t >= 35 && t < 37) score = 2; // person crossing: brief occlusion
    out.push({ t, score, edge: 0.1, persist: 0.5, ink: 0.1 });
  }
  return out;
}

describe('findPeaks', () => {
  it('finds one peak per build-up/erase cycle plus the final plateau', () => {
    const { samples } = applyCutsToSeries(syntheticSeries(), [], 0);
    const peaks = findPeaks(samples);
    expect(peaks).toHaveLength(2);
    // First peak at the completion of the first board, before the erase.
    expect(peaks[0].t).toBeGreaterThanOrEqual(34);
    expect(peaks[0].t).toBeLessThanOrEqual(46);
    expect(peaks[0].score).toBeGreaterThan(8);
    // Second peak is the final plateau (series ends on a full board).
    expect(peaks[1].t).toBeGreaterThanOrEqual(86);
    expect(peaks[1].t).toBeLessThanOrEqual(100);
  });

  it('does not produce a peak at the 2 s occlusion dip', () => {
    const { samples } = applyCutsToSeries(syntheticSeries(), [], 0);
    const peaks = findPeaks(samples);
    // The dip at 35 s is inside the first plateau; the only peak in
    // that era is the genuine pre-erase one, and there are exactly 2.
    const dipPeaks = peaks.filter((p) => p.t >= 30 && p.t < 38);
    expect(dipPeaks).toHaveLength(0);
    expect(peaks).toHaveLength(2);
  });

  it('re-derives peaks on the edited timeline after a cut', () => {
    // Cut the whole first cycle (source 0-50, guard 0): the surviving
    // board's peak must appear at its FINAL time, with sourceT intact.
    const { samples } = applyCutsToSeries(
      syntheticSeries(),
      [{ startSec: 0, endSec: 50 }],
      0,
    );
    const peaks = findPeaks(samples);
    expect(peaks).toHaveLength(1);
    expect(peaks[0].sourceT).toBeGreaterThanOrEqual(86);
    expect(peaks[0].t).toBeCloseTo(peaks[0].sourceT - 50, 1);
  });

  it('returns nothing for an empty or flat series', () => {
    expect(findPeaks([])).toEqual([]);
    const flat = applyCutsToSeries(
      Array.from({ length: 40 }, (_, i) => ({
        t: i * 0.5,
        score: 0,
        edge: 0,
        persist: 0,
        ink: 0,
      })),
      [],
      0,
    );
    expect(findPeaks(flat.samples)).toEqual([]);
  });
});

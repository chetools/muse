import { describe, expect, it } from 'vitest';
import {
  applyCutsToSeries,
  cutsFromKeptIntervals,
  loadSeries,
  type KeyframeSample,
} from './series';

function makeSamples(durationSec: number, step = 0.5): KeyframeSample[] {
  const out: KeyframeSample[] = [];
  for (let t = 0; t <= durationSec; t += step) {
    out.push({ t, score: 1, edge: 0.1, persist: 0.5, ink: 0.1 });
  }
  return out;
}

describe('loadSeries', () => {
  const valid = {
    version: 1,
    kind: 'besttake-keyframes',
    sourceFile: 'clip-001.webm',
    durationActiveSec: 60,
    sampleRateHz: 2,
    samples: [{ t: 0, score: 0, edge: 0, persist: 0, ink: 0 }],
  };

  it('accepts a contract-valid sidecar, including as a JSON string', () => {
    const parsed = loadSeries(JSON.stringify(valid));
    expect(parsed.sourceFile).toBe('clip-001.webm');
    expect(parsed.samples).toHaveLength(1);
  });

  it('rejects wrong kind, wrong version, and malformed samples', () => {
    expect(() => loadSeries({ ...valid, kind: 'other' })).toThrow();
    expect(() => loadSeries({ ...valid, version: 2 })).toThrow();
    expect(() =>
      loadSeries({ ...valid, samples: [{ t: 0, score: 'x', edge: 0, persist: 0, ink: 0 }] }),
    ).toThrow();
    expect(() => loadSeries(null)).toThrow();
  });
});

describe('cutsFromKeptIntervals', () => {
  it('returns the complement of the kept intervals', () => {
    const cuts = cutsFromKeptIntervals(100, [
      { start: 10, end: 40 },
      { start: 55, end: 100 },
    ]);
    expect(cuts).toEqual([
      { startSec: 0, endSec: 10 },
      { startSec: 40, endSec: 55 },
    ]);
  });

  it('returns no cuts when everything is kept', () => {
    expect(cutsFromKeptIntervals(100, [{ start: 0, end: 100 }])).toEqual([]);
  });
});

describe('applyCutsToSeries', () => {
  it('removes samples inside a cut and re-timestamps survivors', () => {
    const { samples, mapping } = applyCutsToSeries(
      makeSamples(20),
      [{ startSec: 8, endSec: 12 }],
      0,
    );
    // [8,12) removed: source 12 -> final 8, source 20 -> final 16
    const at = (sourceT: number) => samples.find((s) => s.sourceT === sourceT);
    expect(at(8)).toBeUndefined();
    expect(at(11.5)).toBeUndefined();
    expect(at(7.5)?.t).toBe(7.5);
    expect(at(12)?.t).toBe(8);
    expect(at(20)?.t).toBe(16);
    expect(mapping.find((m) => m.sourceT === 12)).toEqual({ finalT: 8, sourceT: 12 });
    expect(mapping).toHaveLength(samples.length);
  });

  it('expands cuts by the guard band on both sides', () => {
    const { samples } = applyCutsToSeries(
      makeSamples(20),
      [{ startSec: 8, endSec: 12 }],
      1.0,
    );
    const at = (sourceT: number) => samples.find((s) => s.sourceT === sourceT);
    // Expanded cut is [7,13): source 7 and 12.5 are gone, 13 survives
    // at final time 13 - 6 = 7.
    expect(at(7)).toBeUndefined();
    expect(at(12.5)).toBeUndefined();
    expect(at(6.5)?.t).toBe(6.5);
    expect(at(13)?.t).toBe(7);
    expect(at(20)?.t).toBe(14);
  });

  it('is the identity when there are no cuts', () => {
    const { samples, mapping } = applyCutsToSeries(makeSamples(10), [], 1.0);
    expect(samples).toHaveLength(21);
    for (const m of mapping) expect(m.finalT).toBe(m.sourceT);
  });

  it('merges overlapping expanded cuts before re-timestamping', () => {
    const { samples } = applyCutsToSeries(
      makeSamples(30),
      [
        { startSec: 5, endSec: 8 },
        { startSec: 9, endSec: 11 },
      ],
      1.0,
    );
    // Expanded [4,9] and [8,12] merge to [4,12]: 8 s removed.
    const at = (sourceT: number) => samples.find((s) => s.sourceT === sourceT);
    expect(at(4)).toBeUndefined();
    expect(at(11.5)).toBeUndefined();
    expect(at(12)?.t).toBe(4);
    expect(at(30)?.t).toBe(22);
  });
});

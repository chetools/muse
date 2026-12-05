import { describe, expect, it } from 'vitest';
import {
  NoSignalTracker,
  peakDeviationFromTimeDomain,
} from './noSignal';

describe('peakDeviationFromTimeDomain', () => {
  it('is exactly 0 for digital silence', () => {
    expect(peakDeviationFromTimeDomain(new Uint8Array(512).fill(128))).toBe(0);
  });

  it('scales the largest deviation to 0..1', () => {
    const data = new Uint8Array(512).fill(128);
    data[100] = 255;
    expect(peakDeviationFromTimeDomain(data)).toBeCloseTo(127 / 128, 6);
    data[100] = 128;
    data[200] = 0;
    expect(peakDeviationFromTimeDomain(data)).toBe(1);
  });

  it('reports small noise as a small fraction', () => {
    const data = new Uint8Array(64).fill(128);
    data[3] = 130;
    expect(peakDeviationFromTimeDomain(data)).toBeCloseTo(2 / 128, 6);
  });
});

describe('NoSignalTracker', () => {
  it('warns only after ~3 s of continuous silence', () => {
    const tracker = new NoSignalTracker();
    expect(tracker.update(0, 0)).toBe(false);
    expect(tracker.update(0, 1000)).toBe(false);
    expect(tracker.update(0, 2999)).toBe(false);
    expect(tracker.update(0, 3000)).toBe(true);
    expect(tracker.update(0, 4500)).toBe(true);
  });

  it('treats levels at or below the threshold as silence', () => {
    const tracker = new NoSignalTracker();
    expect(tracker.update(0.01, 0)).toBe(false);
    expect(tracker.update(0.005, 3000)).toBe(true);
  });

  it('clears the warning as soon as signal appears, then needs a full silent stretch again', () => {
    const tracker = new NoSignalTracker();
    tracker.update(0, 0);
    expect(tracker.update(0, 3000)).toBe(true);
    expect(tracker.update(0.5, 3100)).toBe(false);
    expect(tracker.update(0, 3200)).toBe(false);
    expect(tracker.update(0, 6199)).toBe(false);
    expect(tracker.update(0, 6200)).toBe(true);
  });

  it('reset() clears a pending or active warning (device change)', () => {
    const tracker = new NoSignalTracker();
    tracker.update(0, 0);
    expect(tracker.update(0, 3000)).toBe(true);
    tracker.reset();
    expect(tracker.update(0, 3100)).toBe(false);
    expect(tracker.update(0, 6099)).toBe(false);
    expect(tracker.update(0, 6100)).toBe(true);
  });

  it('honours custom threshold and duration', () => {
    const tracker = new NoSignalTracker(0.1, 500);
    expect(tracker.update(0.05, 0)).toBe(false);
    expect(tracker.update(0.05, 500)).toBe(true);
    expect(tracker.update(0.2, 600)).toBe(false);
  });
});

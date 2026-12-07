import { describe, expect, it } from 'vitest';
import { MIN_SPAN_MS, MonitorSession } from './monitoring';

/** Drives a session through toggles at the given wall/active times. */
function drive(
  session: MonitorSession,
  acts: Array<{ wall: number; active: number; age?: number }>,
) {
  return acts.map((a) => session.toggle(a.wall, a.active, a.age ?? 0));
}

describe('MonitorSession phases', () => {
  it('walks listening -> recording -> paused -> recording, and finish returns to idle', () => {
    const s = new MonitorSession();
    expect(s.getPhase()).toBe('idle');
    s.start();
    expect(s.getPhase()).toBe('listening');
    const out = drive(s, [
      { wall: 1000, active: 0 },
      { wall: 5000, active: 4000 },
      { wall: 9000, active: 4000 },
      { wall: 13000, active: 8000 },
    ]);
    expect(out.map((o) => o.accepted)).toEqual([true, true, true, true]);
    expect(out.map((o) => o.phase)).toEqual(['recording', 'paused', 'recording', 'paused']);
    expect(s.hasMedia()).toBe(true);
    s.finish(8000);
    expect(s.getPhase()).toBe('idle');
  });

  it('refuses toggles while idle', () => {
    const s = new MonitorSession();
    const out = s.toggle(1000, 0, 0);
    expect(out.accepted).toBe(false);
    expect(out.reason).toBe('not-monitoring');
    expect(s.hasMedia()).toBe(false);
  });

  it('a session with no accepted click has no media and no ranges', () => {
    const s = new MonitorSession();
    s.start();
    s.finish(0);
    expect(s.hasMedia()).toBe(false);
    expect(s.keepRanges()).toEqual([]);
    expect(s.keptDurationSec()).toBe(0);
  });
});

describe('MonitorSession cooldown', () => {
  it('ignores a toggle inside the 1,750 ms cooldown and accepts one after it', () => {
    const s = new MonitorSession(1750);
    s.start();
    const first = s.toggle(10_000, 0, 0);
    expect(first.accepted).toBe(true);
    const tooSoon = s.toggle(10_000 + 1000, 1000, 0);
    expect(tooSoon.accepted).toBe(false);
    expect(tooSoon.reason).toBe('cooldown');
    expect(s.getPhase()).toBe('recording');
    const after = s.toggle(10_000 + 1800, 1800, 0);
    expect(after.accepted).toBe(true);
    expect(s.getPhase()).toBe('paused');
    expect(s.getAcceptedToggles()).toBe(2);
  });
});

describe('MonitorSession onset boundaries', () => {
  it('ends a paused span at the click onset: pause-effect time minus the detection age', () => {
    const s = new MonitorSession();
    s.start();
    // Click 1 starts recording at active 0. Click 2's onset was at
    // active 4,000 ms; the detection was delivered (and the pause
    // took effect) at active 4,060 ms.
    drive(s, [
      { wall: 1000, active: 0, age: 40 },
      { wall: 6000, active: 4060, age: 60 },
    ]);
    s.finish(4060);
    expect(s.segments()).toEqual([{ startMs: 0, endMs: 4000 }]);
    expect(s.keepRanges()).toEqual([{ startSec: 0, endSec: 4 }]);
  });

  it('resume spans start at the frozen active clock with no trim', () => {
    const s = new MonitorSession();
    s.start();
    drive(s, [
      { wall: 1000, active: 0 },
      { wall: 5000, active: 3000, age: 50 },
      { wall: 9000, active: 3000 },
      { wall: 14000, active: 7000, age: 50 },
    ]);
    s.finish(7000);
    // The active clock froze at 3,000 ms when the pause took effect,
    // so span 2 starts at 3,000 ms of media; the 50 ms click tail
    // [2,950, 3,000] is the gap between the two ranges.
    expect(s.keepRanges()).toEqual([
      { startSec: 0, endSec: 2.95 },
      { startSec: 3, endSec: 6.95 },
    ]);
    expect(s.keptDurationSec()).toBeCloseTo(6.9, 5);
  });

  it('finish while recording closes the open span with no trim', () => {
    const s = new MonitorSession();
    s.start();
    drive(s, [{ wall: 1000, active: 0 }]);
    s.finish(5200);
    expect(s.keepRanges()).toEqual([{ startSec: 0, endSec: 5.2 }]);
  });

  it('finish while paused adds nothing', () => {
    const s = new MonitorSession();
    s.start();
    drive(s, [
      { wall: 1000, active: 0 },
      { wall: 5000, active: 2000, age: 0 },
    ]);
    s.finish(2000);
    expect(s.keepRanges()).toEqual([{ startSec: 0, endSec: 2 }]);
  });
});

describe('MonitorSession sub-second spans', () => {
  it('merges a sub-second span into the previous segment; its media is still kept, click tails still cut', () => {
    const s = new MonitorSession();
    s.start();
    drive(s, [
      { wall: 1000, active: 0 },
      { wall: 6000, active: 4060, age: 60 }, // span 1 kept: [0, 4000]
      { wall: 8000, active: 4060 },
      { wall: 9900, active: 4660, age: 50 }, // span 2 kept: [4060, 4610] — 550 ms
      { wall: 12000, active: 4660 },
      { wall: 17000, active: 9000, age: 0 }, // span 3 kept: [4660, 9000]
    ]);
    s.finish(9000);
    const segs = s.segments();
    expect(segs).toEqual([
      { startMs: 0, endMs: 4610 },
      { startMs: 4660, endMs: 9000 },
    ]);
    // Media: span 2 is not lost; the click tails at 4,000 and 4,610
    // are still cut out of the ranges.
    expect(s.keepRanges()).toEqual([
      { startSec: 0, endSec: 4 },
      { startSec: 4.06, endSec: 4.61 },
      { startSec: 4.66, endSec: 9 },
    ]);
    expect(MIN_SPAN_MS).toBe(1000);
  });

  it('a lone sub-second span still forms the recording', () => {
    const s = new MonitorSession();
    s.start();
    drive(s, [{ wall: 1000, active: 0 }]);
    s.finish(600);
    expect(s.segments()).toEqual([{ startMs: 0, endMs: 600 }]);
    expect(s.keepRanges()).toEqual([{ startSec: 0, endSec: 0.6 }]);
  });
});

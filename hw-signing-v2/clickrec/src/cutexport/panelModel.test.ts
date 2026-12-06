import { describe, expect, it } from 'vitest';
import type { EditorMarker } from './editor';
import {
  buildSegmentPlan,
  insertTakeSegments,
  nextExportName,
  splitPlanSegmentAt,
  planDuration,
  planIsBlocked,
  removePlanSegment,
  replaceTakeSegments,
  singleUncutTake,
  type PanelTake,
} from './panelModel';

function take(id: string, overrides: Partial<PanelTake> = {}): PanelTake {
  return {
    id,
    title: `Take ${id}`,
    videoUrl: null,
    videoBlob: new Blob(['x'], { type: 'video/mp4' }),
    durationSec: 60,
    markers: [],
    closedFileName: `${id}.mp4`,
    ...overrides,
  };
}

const clickAt10: EditorMarker = { id: 'a1', timeSec: 10, source: 'auto' };

describe('buildSegmentPlan', () => {
  it('defaults to each take\u2019s kept intervals, in project order', () => {
    const plan = buildSegmentPlan([take('1', { markers: [clickAt10] }), take('2')]);
    expect(plan).toEqual([
      { takeId: '1', startSec: 0, endSec: 9 },
      { takeId: '1', startSec: 11, endSec: 60 },
      { takeId: '2', startSec: 0, endSec: 60 },
    ]);
  });

  it('uses an explicit part list as given, dropping empty parts', () => {
    const plan = buildSegmentPlan([take('1'), take('2')], [
      { takeId: '2', startSec: 5, endSec: 15 },
      { takeId: '1', startSec: 20, endSec: 20 },
      { takeId: '1', startSec: 0, endSec: 30 },
    ]);
    expect(plan).toEqual([
      { takeId: '2', startSec: 5, endSec: 15 },
      { takeId: '1', startSec: 0, endSec: 30 },
    ]);
  });
});

describe('insertTakeSegments', () => {
  it('inserts a take in the middle of the plan', () => {
    const plan = buildSegmentPlan([take('1'), take('3')]);
    const next = insertTakeSegments(plan, '2', [{ startSec: 0, endSec: 60 }], 1);
    expect(next.map((s) => s.takeId)).toEqual(['1', '2', '3']);
    // The original plan is untouched.
    expect(plan.map((s) => s.takeId)).toEqual(['1', '3']);
  });

  it('clamps the position to the ends of the plan', () => {
    const plan = buildSegmentPlan([take('1')]);
    expect(insertTakeSegments(plan, '2', [{ startSec: 0, endSec: 5 }], 99).map((s) => s.takeId)).toEqual(['1', '2']);
    expect(insertTakeSegments(plan, '2', [{ startSec: 0, endSec: 5 }], -3).map((s) => s.takeId)).toEqual(['2', '1']);
  });
});

describe('replaceTakeSegments and removePlanSegment', () => {
  it('replaces a take\u2019s parts where its first part was', () => {
    const plan = buildSegmentPlan([take('1'), take('2'), take('3')]);
    const next = replaceTakeSegments(plan, '2', [{ startSec: 4, endSec: 8 }]);
    expect(next).toEqual([
      { takeId: '1', startSec: 0, endSec: 60 },
      { takeId: '2', startSec: 4, endSec: 8 },
      { takeId: '3', startSec: 0, endSec: 60 },
    ]);
  });

  it('leaves the plan alone when the take has no part in it', () => {
    const plan = buildSegmentPlan([take('1')]);
    expect(replaceTakeSegments(plan, '9', [{ startSec: 0, endSec: 5 }])).toEqual(plan);
  });

  it('removes one part by position', () => {
    const plan = buildSegmentPlan([take('1'), take('2')]);
    expect(removePlanSegment(plan, 0).map((s) => s.takeId)).toEqual(['2']);
  });
});

describe('planDuration', () => {
  it('sums the part lengths', () => {
    expect(
      planDuration([
        { takeId: '1', startSec: 0, endSec: 9 },
        { takeId: '1', startSec: 11, endSec: 60 },
        { takeId: '2', startSec: 5, endSec: 15 },
      ]),
    ).toBe(68);
    expect(planDuration([])).toBe(0);
  });
});

describe('planIsBlocked', () => {
  it('is not blocked when every part\u2019s take is present', () => {
    const takes = [take('1'), take('2')];
    expect(planIsBlocked(buildSegmentPlan(takes), takes)).toEqual({
      blocked: false,
      missingTakeIds: [],
      blockedReason: null,
    });
  });

  it('blocks and names the missing take', () => {
    const takes = [take('1'), take('2', { missing: true })];
    const state = planIsBlocked(buildSegmentPlan(takes), takes);
    expect(state.blocked).toBe(true);
    expect(state.missingTakeIds).toEqual(['2']);
    expect(state.blockedReason).toBe(
      'Take 2 is missing. Choose the folder that has it (\u201COpen a different folder\u201D), or remove Take 2 in the Record panel, before exporting.',
    );
  });

  it('blocks when a part refers to a take that is not in the project', () => {
    const state = planIsBlocked([{ takeId: 'ghost', startSec: 0, endSec: 5 }], [take('1')]);
    expect(state.blocked).toBe(true);
    expect(state.missingTakeIds).toEqual(['ghost']);
  });

  it('does not block on a missing take that has no part in the plan', () => {
    const takes = [take('1'), take('2', { missing: true })];
    expect(planIsBlocked([{ takeId: '1', startSec: 0, endSec: 60 }], takes).blocked).toBe(false);
  });
});

describe('nextExportName', () => {
  it('gives the plain name first, then numbered repeats', () => {
    expect(nextExportName([], 'Homework')).toBe('Homework 1.mp4');
    expect(nextExportName(['Homework 1.mp4'], 'Homework')).toBe('Homework 2.mp4');
    expect(nextExportName(['Homework 1.mp4', 'Homework 2.mp4'], 'Homework')).toBe('Homework 3.mp4');
  });

  it('accepts a base that already ends in .mp4 and fills numbering gaps', () => {
    expect(nextExportName(['Homework 1.mp4', 'Homework 3.mp4'], 'Homework.mp4')).toBe('Homework 2.mp4');
  });

  it('does not overwrite a differently-cased existing name', () => {
    expect(nextExportName(['homework 1.MP4'], 'Homework')).toBe('Homework 2.mp4');
  });
});

describe('singleUncutTake', () => {
  it('returns the take for a one-part plan covering the whole take', () => {
    const t = take('1');
    expect(singleUncutTake(buildSegmentPlan([t]), [t])).toBe(t);
  });

  it('returns null when there are cuts, several takes, or the take is missing', () => {
    const cut = take('1', { markers: [clickAt10] });
    expect(singleUncutTake(buildSegmentPlan([cut]), [cut])).toBeNull();
    const a = take('1');
    const b = take('2');
    expect(singleUncutTake(buildSegmentPlan([a, b]), [a, b])).toBeNull();
    const missing = take('1', { missing: true });
    expect(singleUncutTake(buildSegmentPlan([missing]), [missing])).toBeNull();
  });
});

describe('splitPlanSegmentAt', () => {
  it('splits a part into two halves at the split point', () => {
    const plan = [
      { takeId: '1', startSec: 0, endSec: 58 },
      { takeId: '2', startSec: 0, endSec: 31 },
    ];
    expect(splitPlanSegmentAt(plan, 0, 30)).toEqual([
      { takeId: '1', startSec: 0, endSec: 30 },
      { takeId: '1', startSec: 30, endSec: 58 },
      { takeId: '2', startSec: 0, endSec: 31 },
    ]);
  });
  it('leaves the plan unchanged for a split point outside the part', () => {
    const plan = [{ takeId: '1', startSec: 0, endSec: 58 }];
    expect(splitPlanSegmentAt(plan, 0, 58)).toEqual(plan);
    expect(splitPlanSegmentAt(plan, 0, 0)).toEqual(plan);
    expect(splitPlanSegmentAt(plan, 5, 10)).toEqual(plan);
  });
});

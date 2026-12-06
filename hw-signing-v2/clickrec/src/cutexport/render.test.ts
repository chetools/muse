import { describe, expect, it } from 'vitest';
import { buildRenderJobs, buildSegmentPlan, type PanelTake } from './panelModel';

/**
 * render.ts itself is browser-only (WebCodecs) and is not imported
 * here. What can be tested without a browser is the pure mapping it
 * consumes: plan + takes -> the ordered jobs handed to
 * renderSegmentPlan, each carrying its take's blob and trim times.
 */

function take(id: string, overrides: Partial<PanelTake> = {}): PanelTake {
  return {
    id,
    title: `Take ${id}`,
    videoUrl: null,
    videoBlob: new Blob([id], { type: 'video/mp4' }),
    durationSec: 60,
    markers: [],
    closedFileName: `${id}.mp4`,
    ...overrides,
  };
}

describe('plan-to-render-jobs mapping', () => {
  it('maps each part to its take\u2019s blob with the part\u2019s trim times, in plan order', () => {
    const a = take('1');
    const b = take('2');
    const plan = buildSegmentPlan([a, b], [
      { takeId: '2', startSec: 5, endSec: 15 },
      { takeId: '1', startSec: 0, endSec: 30 },
    ]);
    const jobs = buildRenderJobs(plan, [a, b]);
    expect(jobs).toEqual([
      { takeId: '2', blob: b.videoBlob, startSec: 5, endSec: 15 },
      { takeId: '1', blob: a.videoBlob, startSec: 0, endSec: 30 },
    ]);
  });

  it('throws, naming the take, when a part\u2019s take is missing', () => {
    const missing = take('2', { missing: true, videoBlob: null });
    const plan = [{ takeId: '2', startSec: 0, endSec: 60 }];
    expect(() => buildRenderJobs(plan, [missing])).toThrow(/Take 2/);
  });

  it('throws when a part\u2019s take has no video in this session', () => {
    const noBlob = take('1', { videoBlob: null });
    const plan = [{ takeId: '1', startSec: 0, endSec: 60 }];
    expect(() => buildRenderJobs(plan, [noBlob])).toThrow(/Take 1/);
  });

  it('gives no jobs for an empty plan', () => {
    expect(buildRenderJobs([], [take('1')])).toEqual([]);
  });
});

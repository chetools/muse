/**
 * Pure project-edit model for the combined app's Cut & Export panel.
 *
 * The finished video is an ordered list of parts (segments). Each part
 * is a kept interval of one take: `{ takeId, startSec, endSec }`, with
 * the times in seconds within that take. By default the plan is, for
 * each take in project order, the intervals that take's markers keep
 * (see editor.ts). A caller may instead hold an explicit plan — that
 * is how a take recorded later can be placed in the middle of the
 * finished video, and how a take can be left out.
 *
 * Everything here is pure and unit-tested; the panel and the renderer
 * are thin shells over it.
 */

import {
  computeEditorKeptIntervals,
  type CutInterval,
  type EditorMarker,
} from './editor';

export interface PanelTake {
  id: string;
  title: string;
  /** Playable object URL for the take's closed MP4, or null when unavailable. */
  videoUrl: string | null;
  /** The take's video as a Blob/File, for export; null when unavailable. */
  videoBlob: Blob | null;
  durationSec: number;
  markers: EditorMarker[];
  /** True when the take is in the project but its file could not be found. */
  missing?: boolean;
  closedFileName: string;
}

/** One part of the finished video: a kept interval of one take. */
export interface PlanSegment {
  takeId: string;
  startSec: number;
  endSec: number;
}

/**
 * Builds the plan for the finished video. Without an explicit
 * `segments` list, the plan is every take's kept intervals, in project
 * order. With one, the list is used as given (copied, with empty or
 * backwards parts dropped).
 */
export function buildSegmentPlan(
  takes: readonly PanelTake[],
  segments?: readonly PlanSegment[],
): PlanSegment[] {
  if (segments) {
    return segments
      .filter((s) => s.endSec > s.startSec)
      .map((s) => ({ takeId: s.takeId, startSec: s.startSec, endSec: s.endSec }));
  }
  const plan: PlanSegment[] = [];
  for (const take of takes) {
    for (const kept of computeEditorKeptIntervals(take.durationSec, take.markers)) {
      plan.push({ takeId: take.id, startSec: kept.startSec, endSec: kept.endSec });
    }
  }
  return plan;
}

/**
 * Returns a new plan with a take's kept intervals inserted at
 * `atIndex` (a position in the plan's part list, clamped to its
 * ends). Parts already in the plan for that take are left in place;
 * this adds another appearance of the take.
 */
export function insertTakeSegments(
  plan: readonly PlanSegment[],
  takeId: string,
  keptIntervals: readonly CutInterval[],
  atIndex: number,
): PlanSegment[] {
  const inserted: PlanSegment[] = keptIntervals
    .filter((k) => k.endSec > k.startSec)
    .map((k) => ({ takeId, startSec: k.startSec, endSec: k.endSec }));
  const at = Math.max(0, Math.min(Math.trunc(atIndex), plan.length));
  return [...plan.slice(0, at), ...inserted, ...plan.slice(at)];
}

/**
 * Returns a new plan in which a take's parts are replaced by its
 * current kept intervals, placed where its first part was. A take
 * with no part in the plan is left out (the plan is unchanged apart
 * from the copy). Used when a take's markers are edited while an
 * explicit plan is being held.
 */
export function replaceTakeSegments(
  plan: readonly PlanSegment[],
  takeId: string,
  keptIntervals: readonly CutInterval[],
): PlanSegment[] {
  const firstIndex = plan.findIndex((s) => s.takeId === takeId);
  if (firstIndex === -1) return [...plan];
  const rest = plan.filter((s) => s.takeId !== takeId);
  return insertTakeSegments(rest, takeId, keptIntervals, firstIndex);
}

/** Returns a new plan with the part at `index` removed. */
export function removePlanSegment(
  plan: readonly PlanSegment[],
  index: number,
): PlanSegment[] {
  return plan.filter((_, i) => i !== index);
}

/** Total running time of the finished video, in seconds. */
export function planDuration(plan: readonly PlanSegment[]): number {
  return plan.reduce((sum, s) => sum + Math.max(0, s.endSec - s.startSec), 0);
}

export interface PlanBlockState {
  blocked: boolean;
  /** Ids of the takes the plan needs but cannot use, in plan order. */
  missingTakeIds: string[];
  /** Plain-words reason naming the missing take(s), or null when not blocked. */
  blockedReason: string | null;
}

/**
 * The plan is blocked when any part refers to a take that is missing
 * (its file could not be found) or is not in the project at all. A
 * blocked plan must never be rendered: that would silently produce a
 * shorter video than the student expects.
 */
export function planIsBlocked(
  plan: readonly PlanSegment[],
  takes: readonly PanelTake[],
): PlanBlockState {
  const byId = new Map(takes.map((t) => [t.id, t]));
  const missingTakeIds: string[] = [];
  const names: string[] = [];
  for (const segment of plan) {
    const take = byId.get(segment.takeId);
    if ((!take || take.missing) && !missingTakeIds.includes(segment.takeId)) {
      missingTakeIds.push(segment.takeId);
      names.push(take?.title ?? segment.takeId);
    }
  }
  if (missingTakeIds.length === 0) {
    return { blocked: false, missingTakeIds: [], blockedReason: null };
  }
  const list = names.join(' and ');
  return {
    blocked: true,
    missingTakeIds,
    blockedReason:
      `${list} is missing. Choose the folder that has it (\u201COpen a different folder\u201D), ` +
      `or remove ${list} in the Record panel, before exporting.`,
  };
}

/**
 * The next export file name for `base` (with or without a trailing
 * ".mp4") that does not overwrite an existing export: the plain name
 * first, then numbered repeats — "Homework.mp4", "Homework 2.mp4",
 * "Homework 3.mp4", and so on.
 */
export function nextExportName(existingNames: readonly string[], base: string): string {
  // Every export is numbered, starting at 1, so "the highest number
  // is the newest" holds for the first export too.
  const stem = (base.trim() || 'Homework').replace(/\.mp4$/i, '');
  const taken = new Set(existingNames.map((n) => n.toLowerCase()));
  for (let n = 1; ; n += 1) {
    const candidate = `${stem} ${n}.mp4`;
    if (!taken.has(candidate.toLowerCase())) return candidate;
  }
}

/** One render job: a take's blob plus the interval of it to render. */
export interface RenderJob {
  takeId: string;
  blob: Blob;
  startSec: number;
  endSec: number;
}

/**
 * Maps a plan to the render jobs the renderer runs, in plan order.
 * Throws, naming the take, when a part's take is missing, unknown, or
 * has no video available — the panel checks planIsBlocked first, so
 * reaching this throw means the take's video vanished mid-session.
 */
export function buildRenderJobs(
  plan: readonly PlanSegment[],
  takes: readonly PanelTake[],
): RenderJob[] {
  const byId = new Map(takes.map((t) => [t.id, t]));
  return plan.map((segment) => {
    const take = byId.get(segment.takeId);
    if (!take || take.missing || !take.videoBlob) {
      throw new Error(
        `The video for ${take?.title ?? segment.takeId} is not available, so the finished video cannot be made.`,
      );
    }
    return {
      takeId: take.id,
      blob: take.videoBlob,
      startSec: segment.startSec,
      endSec: segment.endSec,
    };
  });
}

/**
 * The fast path: when the plan is exactly one part covering one whole
 * take, that take's closed MP4 is already the finished video and can
 * be exported unchanged. Returns the take, or null when rendering is
 * needed.
 */
export function singleUncutTake(
  plan: readonly PlanSegment[],
  takes: readonly PanelTake[],
): PanelTake | null {
  if (plan.length !== 1) return null;
  const [segment] = plan;
  const take = takes.find((t) => t.id === segment.takeId);
  if (!take || take.missing || !take.videoBlob) return null;
  if (segment.startSec > 0 || segment.endSec < take.durationSec) return null;
  return take;
}

/**
 * Splits one part of the plan into two parts at `atSec` (a time inside
 * the part's take). This is how a student puts a new recording in the
 * middle of an existing part: split the part, then add the new take
 * after the first half. Returns the plan unchanged when the split
 * point is not strictly inside the part.
 */
export function splitPlanSegmentAt(
  plan: readonly PlanSegment[],
  segmentIndex: number,
  atSec: number,
): PlanSegment[] {
  const seg = plan[segmentIndex];
  if (!seg || atSec <= seg.startSec || atSec >= seg.endSec) return [...plan];
  return [
    ...plan.slice(0, segmentIndex),
    { takeId: seg.takeId, startSec: seg.startSec, endSec: atSec },
    { takeId: seg.takeId, startSec: atSec, endSec: seg.endSec },
    ...plan.slice(segmentIndex + 1),
  ];
}

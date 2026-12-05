/**
 * The in-session editor model for the combined app's Cut & Export
 * panel. It mirrors the standalone ClickCut fork's settled rules:
 *
 * - Only detected ('auto') markers govern cuts. A manual marker shows,
 *   moves and deletes, but excludes nothing.
 * - Each auto marker cuts a window of `padSec` either side of the
 *   click (click timing and detection latency are not frame-accurate).
 * - Kept intervals are the complement of the cut windows; the
 *   keyframes pipeline consumes cuts as the complement of the kept
 *   intervals, exactly as the standalone fork derives them.
 */

import type { CutInterval } from './keyframes/series';

export interface EditorMarker {
  id: string;
  timeSec: number;
  source: 'auto' | 'manual';
}

export const DEFAULT_CUT_PAD_SEC = 1.0;

/** Cut windows around the auto markers, merged and clipped to the take. */
export function computeCutIntervals(
  durationSec: number,
  markers: readonly EditorMarker[],
  padSec: number = DEFAULT_CUT_PAD_SEC,
): CutInterval[] {
  const windows = markers
    .filter((m) => m.source === 'auto')
    .map((m) => ({
      startSec: Math.max(0, m.timeSec - padSec),
      endSec: Math.min(Math.max(0, durationSec), m.timeSec + padSec),
    }))
    .filter((w) => w.endSec > w.startSec)
    .sort((a, b) => a.startSec - b.startSec);
  const merged: CutInterval[] = [];
  for (const w of windows) {
    const last = merged[merged.length - 1];
    if (last && w.startSec <= last.endSec) {
      last.endSec = Math.max(last.endSec, w.endSec);
    } else {
      merged.push({ ...w });
    }
  }
  return merged;
}

/** Kept intervals: the complement of the cut windows over the take. */
export function computeEditorKeptIntervals(
  durationSec: number,
  markers: readonly EditorMarker[],
  padSec: number = DEFAULT_CUT_PAD_SEC,
): CutInterval[] {
  const cuts = computeCutIntervals(durationSec, markers, padSec);
  const kept: CutInterval[] = [];
  let cursor = 0;
  for (const cut of cuts) {
    if (cut.startSec > cursor) kept.push({ startSec: cursor, endSec: cut.startSec });
    cursor = Math.max(cursor, cut.endSec);
  }
  if (cursor < durationSec) kept.push({ startSec: cursor, endSec: durationSec });
  return kept;
}

export function addManualMarker(
  markers: readonly EditorMarker[],
  id: string,
  timeSec: number,
): EditorMarker[] {
  return [...markers, { id, timeSec, source: 'manual' as const }].sort(
    (a, b) => a.timeSec - b.timeSec,
  );
}

export function deleteMarker(
  markers: readonly EditorMarker[],
  id: string,
): EditorMarker[] {
  return markers.filter((m) => m.id !== id);
}
